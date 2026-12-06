"use strict";
/* ===================================================================================
   34_rigcheck.js — KIỂM TRA RIG KIỂU 3DLABTOOLS (Đội F2)
   HAI BỀ MẶT RIÊNG, KHÔNG NHẦM LẪN:
   (A) PANEL "Kiểm tra Rig" — theo đúng trạng thái của tool thật 3DLabTools:
       KHÔNG có nhãn FAIL, KHÔNG có trường tư thế nghỉ T/A trong panel này.
       Trạng thái dùng: REVIEW / CHƯA CHẠY / CHƯA KIỂM TRA / Đang chờ / Hoàn thành.
       Vấn đề có mức Critical / High / Medium / Low; vấn đề High (và Critical)
       chưa giải quyết thì chặn Retarget/Export; REVIEW cần xác nhận bằng tay.
   (B) BỘ TEST "Bộ test Rig 3DLabTools" — bộ test riêng của trang, giữ ngữ nghĩa
       PASS / WARN / FAIL của bộ test trong trang; ĐƯỢC kiểm tư thế nghỉ T/A,
       đếm khớp, tên xương riêng theo từng loại rig (Mixamo / Tripo).
   • Cấu trúc mở rộng: CHECKS (panel) và RIGTESTS (bộ test) đều là mảng dữ liệu
     [{id, label, level/kinds, run(sc, ctx) -> {...}}]; thêm mục mới chỉ cần push
     1 phần tử (xem addCheck / addRigTest ở cuối file).
   • KHÔNG chạm DOM, KHÔNG sửa file khác. Giao diện ở 35_ui_rigcheck.js.
   • Không gán con số của user vào đâu trong tính năng này.
   =================================================================================== */
const RIGCHECK = (() => {
  const hasSK = typeof SK !== 'undefined', hasRIG = typeof RIG !== 'undefined';
  const A = () => (typeof window !== 'undefined' && window.BVHAPP) || null;
  const SEV_VI = { CRITICAL: 'Nghiêm trọng', HIGH: 'Cao', MEDIUM: 'Trung bình', LOW: 'Thấp' };
  const SEV_ORDER = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

  /* ================= tiện ích đo chung ================= */
  const jnames = sc => sc.joints.map(j => sc.nodes[j].name);
  const worldPos = sc => { const W = SK.worldRest(sc); return sc.nodes.map((_, i) => M.m4pos(W[i])); };
  const jointSet = sc => new Set(sc.joints);
  const jointAncestor = (sc, j) => { const js = jointSet(sc); let p = sc.nodes[j].parent;
    while (p != null && !js.has(p)) p = sc.nodes[p].parent; return p; };
  const jointChain = (sc, j) => { const out = []; let c = j, guard = 0;
    while (c != null && guard++ < 1000) { out.push(c); c = jointAncestor(sc, c); } return out; };
  const chainHasRole = (sc, roles, childRole, ancRole) => {
    if (roles[childRole] == null || roles[ancRole] == null) return null;
    return jointChain(sc, roles[childRole]).includes(roles[ancRole]);
  };
  const V3 = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  };
  const fmtMm = (m, H) => `${(m * 1000).toFixed(1)} mm (${(m / Math.max(H, 1e-6) * 100).toFixed(1)}% chiều cao)`;
  const fingerJoints = sc => sc.joints.filter(j => /thumb|index|middle|ring|pinky|finger/i.test(sc.nodes[j].name));
  const endJoints = sc => sc.joints.filter(j => /(_end|end$|top_end)/i.test(sc.nodes[j].name));

  /* ================= 23 VAI TRÒ NGƯỜI BẮT BUỘC (tool thật) =================
     Tool yêu cầu 23 vai trò nhưng chỉ liệt kê rõ 20 tên; 3 vai trò còn lại tool
     không hiện tên nên KHÔNG tự bịa tên — hiển thị "Chưa xác định tên" và không
     tính chúng vào vấn đề (không đo được thì không kết luận). */
  const ROLE23 = [
    { id: 'root', label: 'root', vi: 'Gốc (root)', sk: 'root' },
    { id: 'head', label: 'head', vi: 'Đầu', sk: 'head' },
    { id: 'hips', label: 'Hips', vi: 'Hông', sk: 'hips' },
    { id: 'spine', label: 'Spine', vi: 'Cột sống', sk: 'spine' },
    { id: 'chest', label: 'Chest', vi: 'Ngực', sk: 'chest' },
    { id: 'neck', label: 'Neck', vi: 'Cổ', sk: 'neck' },
    { id: 'shoulder_L', label: 'LeftShoulder', vi: 'Vai trái', sk: 'shoulder_L' },
    { id: 'upperarm_L', label: 'LeftUpperArm', vi: 'Cánh tay trái', sk: 'upperarm_L' },
    { id: 'lowerarm_L', label: 'LeftLowerArm', vi: 'Cẳng tay trái', sk: 'lowerarm_L' },
    { id: 'hand_L', label: 'LeftHand', vi: 'Bàn tay trái', sk: 'hand_L' },
    { id: 'shoulder_R', label: 'RightShoulder', vi: 'Vai phải', sk: 'shoulder_R' },
    { id: 'upperarm_R', label: 'RightUpperArm', vi: 'Cánh tay phải', sk: 'upperarm_R' },
    { id: 'lowerarm_R', label: 'RightLowerArm', vi: 'Cẳng tay phải', sk: 'lowerarm_R' },
    { id: 'hand_R', label: 'RightHand', vi: 'Bàn tay phải', sk: 'hand_R' },
    { id: 'upperleg_L', label: 'LeftUpperLeg', vi: 'Đùi trái', sk: 'upperleg_L' },
    { id: 'lowerleg_L', label: 'LeftLowerLeg', vi: 'Cẳng chân trái', sk: 'lowerleg_L' },
    { id: 'foot_L', label: 'LeftFoot', vi: 'Bàn chân trái', sk: 'foot_L' },
    { id: 'upperleg_R', label: 'RightUpperLeg', vi: 'Đùi phải', sk: 'upperleg_R' },
    { id: 'lowerleg_R', label: 'RightLowerLeg', vi: 'Cẳng chân phải', sk: 'lowerleg_R' },
    { id: 'foot_R', label: 'RightFoot', vi: 'Bàn chân phải', sk: 'foot_R' },
  ];
  const UNKNOWN_ROLE_COUNT = 3;   // 23 - 20 tên đã xác minh
  const CORE_SK = ['hips', 'spine', 'head', 'upperarm_L', 'lowerarm_L', 'hand_L', 'upperarm_R', 'lowerarm_R', 'hand_R',
    'upperleg_L', 'lowerleg_L', 'foot_L', 'upperleg_R', 'lowerleg_R', 'foot_R'];
  const AUX_SK = ['chest', 'neck', 'shoulder_L', 'shoulder_R'];
  const ALL_SK = [...CORE_SK, ...AUX_SK];
  const SKIN_CHECK_IDS = ['skin_bound', 'skin_unweighted', 'skin_sum', 'skin_maxinf', 'skin_dead_bones', 'mesh_present', 'ibm'];
  const TEST_SKIN_IDS = ['t_skin_bound', 't_skin_unweighted', 't_skin_sum', 't_skin_maxinf', 't_tripo_skin'];
  const PROFILES = [
    { id: 'basic', label: 'Basic', bones: 35 },
    { id: 'standard', label: 'Standard', bones: 64 },
    { id: 'advanced', label: 'Advanced', bones: 133 },
  ];
  /* Mức mẫu đo trên nhân vật Dungeon Human của tool thật — dùng làm cột "Mẫu chuẩn"
     khi đo trên rig thật; cột "Đo trên rig" tính bằng cách đo ở detectAnatomy(). */
  const SAMPLE_CONFIDENCE = { Torso: 95, Spine: 78, Shoulders: 58, Arms: 82, Elbows: 82, Wrists: 82, Hands: 3, Pelvis: 83, Legs: 64, Knees: 67, Ankles: 51, Feet: 55, Fingers: 0, Toes: 0 };

  /* Nút gốc của cây: ưu tiên nút bọc ngoài không phải xương (vd. "Armature"), nếu
     không có thì lấy xương gốc (thường là Hips). */
  function rootNode(sc) {
    const js = jointSet(sc);
    for (let i = 0; i < sc.nodes.length; i++) if (sc.nodes[i].parent == null && !js.has(i)) return i;
    for (const j of sc.joints) if (sc.nodes[j].parent == null) return j;
    return sc.joints.length ? sc.joints[0] : 0;
  }
  /* Ánh xạ ngữ nghĩa 23 vai trò: vai trò nào đã khớp (kèm tên xương), vai trò nào Missing. */
  function semanticMapping(sc) {
    const roles = hasSK ? SK.roles(sc) : {};
    const rn = rootNode(sc);
    const matched = [], missing = [];
    for (const r of ROLE23) {
      let bone = null;
      if (r.sk === 'root') bone = sc.nodes[rn] ? sc.nodes[rn].name : null;
      else if (roles[r.sk] != null) bone = sc.nodes[roles[r.sk]].name;
      if (bone) matched.push({ ...r, bone, note: 'Matched by normalized humanoid semantic aliases.' });
      else missing.push({ ...r, bone: null });
    }
    const unknown = Array.from({ length: UNKNOWN_ROLE_COUNT }, (_, i) => ({ id: 'unknown_' + (i + 1), label: '(chưa xác định tên)', vi: 'Vai trò chưa xác định tên (tool không hiện tên)', sk: null, bone: null }));
    return { matched, missing, unknown, total: 23, matchedCount: matched.length,
      status: missing.length ? 'REVIEW' : 'Hoàn thành',
      summary: `${matched.length}/23 vai trò đã khớp${missing.length ? ' · thiếu: ' + missing.map(m => m.label).join(', ') : ''} · ${UNKNOWN_ROLE_COUNT} vai trò tool không hiện tên nên chưa đo được` };
  }

  /* ================= BÁO CÁO RIG (panel — không nhãn FAIL, không T/A) ================= */
  function report(sc) {
    if (!sc || !sc.nodes) throw new Error('Chưa có rig để báo cáo');
    const H = hasSK ? (SK.height(sc).h || 1) : 1;
    const P = hasSK ? worldPos(sc) : sc.nodes.map(n => n.t || [0, 0, 0]);
    const roles = hasSK ? SK.roles(sc) : {};
    const names = sc.nodes.map(n => n.name);
    let depth = 0; const roots = [], orphans = [], cycles = [];
    sc.nodes.forEach((n, i) => {
      if (n.parent == null) roots.push(i);
      else if (n.parent < 0 || n.parent >= sc.nodes.length || n.parent === i) orphans.push(i);
      let d = 0, c = i; const path = new Set();
      while (c != null && d < 1000) { if (path.has(c)) { cycles.push(i); break; } path.add(c); const p = sc.nodes[c].parent; if (p == null || p < 0 || p >= sc.nodes.length) break; c = p; d++; }
      depth = Math.max(depth, d);
    });
    /* đối xứng trái/phải: soi gương vị trí xương qua mặt phẳng dọc qua hông */
    let symmetry = { pairs: 0, maxMm: 0, meanMm: 0, worst: null, detail: 'không đủ cặp vai trò trái/phải để đo' };
    if (roles.hips != null) {
      let lat = [1, 0, 0];
      for (const [a, b] of [['upperleg_L', 'upperleg_R'], ['upperarm_L', 'upperarm_R']]) {
        if (roles[a] != null && roles[b] != null) { const d = V3.sub(P[roles[a]], P[roles[b]]); d[1] = 0; if (V3.len(d) > 1e-6) { lat = V3.norm(d); break; } } }
      const hp = P[roles.hips], errs = [];
      for (const base of ['shoulder', 'upperarm', 'lowerarm', 'hand', 'upperleg', 'lowerleg', 'foot', 'toe']) {
        const L = roles[base + '_L'], Rr = roles[base + '_R']; if (L == null || Rr == null) continue;
        const dl = V3.dot(V3.sub(P[L], hp), lat), mir = [P[L][0] - 2 * dl * lat[0], P[L][1] - 2 * dl * lat[1], P[L][2] - 2 * dl * lat[2]];
        errs.push({ role: base, err: V3.len(V3.sub(mir, P[Rr])) });
      }
      if (errs.length) { const mx = errs.reduce((a, b) => a.err > b.err ? a : b);
        symmetry = { pairs: errs.length, maxMm: +(mx.err * 1000).toFixed(1), meanMm: +((errs.reduce((s, e) => s + e.err, 0) / errs.length) * 1000).toFixed(1),
          worst: mx.role, detail: `${errs.length} cặp, lệch lớn nhất ${fmtMm(mx.err, H)} ở ${mx.role}` }; }
    }
    let skin = { meshes: sc.meshes.length, verts: 0, bound: false, skinnedMeshes: 0, unweighted: 0, sumErr: 0, maxInf: 0, deadBones: [] };
    for (const m of sc.meshes) { const nv = m.pos.length / 3; let any = false;
      if (m.wgt && m.jnt) for (let v = 0; v < nv; v++) { let s = 0; for (let c = 0; c < 4; c++) s += m.wgt[v * 4 + c]; if (s > 0.01) { any = true; break; } }
      if (any) skin.skinnedMeshes++; }
    if (hasRIG) { try { const ws = RIG.weightStats(sc);
        skin = { ...skin, verts: ws.verts, bound: ws.verts > 0 && ws.unweighted < ws.verts, unweighted: ws.unweighted,
          sumErr: ws.sumErr, maxInf: ws.maxInf, deadBones: ws.noWeightBones || [] }; } catch (e) { skin.error = e.message; } }
    else skin.error = 'không có module RIG để đo skin';
    const counts = new Map(); for (const n of names) counts.set(n, (counts.get(n) || 0) + 1);
    const dup = [...counts.entries()].filter(([, c]) => c > 1).map(([n]) => n);
    const weird = names.filter(n => !n || n.length > 64 || n !== n.trim() || /[^\p{L}\p{N}_:\-. ]/u.test(n));
    const mapping = semanticMapping(sc);
    return { joints: sc.joints.length, nodes: sc.nodes.length, depth, roots: roots.map(i => names[i]), orphans: orphans.map(i => names[i]),
      cycles: cycles.map(i => names[i]), roles, mapping, symmetry, skin, names: { dup, weird }, height: +H.toFixed(3),
      source: sc.source === 'builtin' ? 'candidate' : 'imported',
      targetReady: mapping.missing.length === 0, fingers: fingerJoints(sc).length, ends: endJoints(sc).length };
  }
  /* Hàng cây phân cấp cho giao diện (tên, độ sâu, vai trò đã khớp nếu có). */
  function treeRows(sc) {
    const mapping = semanticMapping(sc); const byBone = new Map(mapping.matched.map(m => [m.bone, m.label]));
    const rows = []; const walk = (i, d) => { const n = sc.nodes[i];
      rows.push({ name: n.name, depth: d, role: byBone.get(n.name) || null, isJoint: jointSet(sc).has(i) });
      for (const c of n.children || []) walk(c, d + 1); };
    sc.nodes.forEach((n, i) => { if (n.parent == null) walk(i, 0); });
    /* nút mồ côi (chuỗi cha hỏng) không về được gốc thì liệt kê thêm ở cuối */
    const seen = new Set(rows.map(r => r.name));
    sc.nodes.forEach(n => { if (!seen.has(n.name)) rows.push({ name: n.name, depth: 0, role: byBone.get(n.name) || null, isJoint: false, orphan: true }); });
    return rows;
  }

  /* ================= PHÁT HIỆN GIẢI PHẪU + ĐỘ TIN CẬY TỪNG BỘ PHẬN =================
     Cách đo (ghi trong báo cáo + hiện trong panel): kết hợp (1) vai trò đã nhận diện
     được bằng SK.roles và (2) hình học mesh qua RIG.analyze (đo đáy chậu, bề rộng
     thân, góc tay, tầm tay...). Không có mesh thì chỉ dùng (1). Tay: nếu có vai trò
     bàn tay nhưng không có xương ngón nào thì độ tin cậy chỉ 3% kèm ghi chú
     "hands have too little geometry for palm and finger chains" (như tool thật). */
  function detectAnatomy(sc) {
    const roles = hasSK ? SK.roles(sc) : {};
    let info = null;
    if (hasRIG) { try { info = RIG.analyze(sc).info; } catch (e) { info = null; } }
    const H = hasSK ? (SK.height(sc).h || 1) : 1;
    const both = (a, b) => roles[a] != null && roles[b] != null;
    const one = (a, b) => roles[a] != null || roles[b] != null;
    const fingers = fingerJoints(sc).length;
    const toes = (roles.toe_L != null ? 1 : 0) + (roles.toe_R != null ? 1 : 0);
    const armGeo = info && info.reach > 0.1 * H && Number.isFinite(info.armAngle);
    const legGeo = info && info.legX != null && info.legX > 0.01 * H;
    const c = {};
    c.Torso = info && info.crotch && info.torsoHalf / H > 0.03 && info.torsoHalf / H < 0.25 ? 95
      : info && info.torsoHalf / H > 0.03 ? 75 : both('hips', 'spine') ? 70 : 20;
    c.Spine = both('spine', 'chest') ? 78 : roles.spine != null ? 60 : info && info.shY != null ? 55 : 15;
    c.Shoulders = both('shoulder_L', 'shoulder_R') ? 80 : one('shoulder_L', 'shoulder_R') ? 55 : armGeo ? 58 : 10;
    c.Arms = both('upperarm_L', 'upperarm_R') ? 82 : one('upperarm_L', 'upperarm_R') ? 45 : armGeo ? 60 : 10;
    c.Elbows = both('lowerarm_L', 'lowerarm_R') ? 82 : one('lowerarm_L', 'lowerarm_R') ? 45 : 10;
    c.Wrists = both('hand_L', 'hand_R') ? 82 : one('hand_L', 'hand_R') ? 45 : 5;
    c.Hands = fingers > 0 ? Math.min(95, Math.round(fingers / 15 * 100)) : one('hand_L', 'hand_R') ? 3 : 0;
    c.Pelvis = roles.hips != null ? 83 : info && info.crotch ? 60 : 10;
    c.Legs = both('upperleg_L', 'upperleg_R') ? 64 : one('upperleg_L', 'upperleg_R') ? 35 : legGeo ? 50 : 10;
    c.Knees = both('lowerleg_L', 'lowerleg_R') ? 67 : one('lowerleg_L', 'lowerleg_R') ? 35 : 10;
    c.Ankles = both('foot_L', 'foot_R') ? 51 : one('foot_L', 'foot_R') ? 28 : 5;
    c.Feet = both('foot_L', 'foot_R') ? Math.min(90, 55 + (toes === 2 ? 10 : 0)) : one('foot_L', 'foot_R') ? 30 : 5;
    c.Fingers = fingers > 0 ? Math.min(100, Math.round(fingers / 15 * 100)) : 0;
    c.Toes = toes * 50;
    const evidence = [];
    if (c.Torso >= 40) evidence.push('torso');
    if (c.Arms >= 40) evidence.push('arms');
    if (c.Legs >= 40) evidence.push('legs');
    const detected = evidence.includes('torso') && (evidence.includes('arms') || evidence.includes('legs'));
    const notes = [];
    if (c.Hands === 3) notes.push('hands have too little geometry for palm and finger chains');
    if (!detected) notes.push('Không phát hiện đủ hình người (cần thân + tay hoặc chân).');
    return { detected, label: detected ? 'Stylized humanoid detected' : 'Không phát hiện được hình người',
      evidence, confidence: c, notes,
      recommendedProfile: detected && fingers >= 10 && toes === 2 ? 'Standard 64' : 'Basic 35' };
  }

  /* ================= (A) PANEL — DANH SÁCH KIỂM TRA (mảng dữ liệu) =================
     level = mức nghiêm trọng cao nhất mục này có thể đưa ra (CRITICAL/HIGH/MEDIUM/LOW).
     run(sc, ctx) -> {status: 'OK'|'REVIEW', detail, fix, issues: [{title, severity, detail, impact, fix, joint}]}.
     Panel KHÔNG dùng nhãn FAIL và KHÔNG đo tư thế nghỉ T/A (theo spec tool thật). */
  const issue = (checkId, title, severity, detail, impact, fix, joint = null) => ({ checkId, title, severity, detail, impact, fix, joint });
  const MAP_TITLE = 'Ánh xạ ngữ nghĩa cần được xem xét';
  const MAP_DETAIL = 'Required humanoid role is missing (source missing; target missing).';
  const MAP_IMPACT = 'Các vai trò đích chưa xác định có thể làm giảm độ phủ hoạt ảnh.';
  const CHECKS = [
    { id: 'hierarchy', label: 'Cây xương liền mạch (không mồ côi, không vòng lặp)', level: 'CRITICAL',
      run(sc) { const r = report(sc);
        if (r.cycles.length) return { status: 'REVIEW', detail: `vòng lặp cha-con ở: ${r.cycles.slice(0, 5).join(', ')}`,
          fix: 'Mở file gốc trong phần mềm 3D, gỡ vòng lặp cha-con rồi nhập lại.',
          issues: r.cycles.slice(0, 5).map(n => issue('hierarchy', 'Cây xương có vòng lặp cha-con', 'CRITICAL', `Xương ${n} nằm trong vòng lặp cha-con.`, 'Bộ xương không duyệt được, retarget sẽ treo hoặc sai.', 'Mở file gốc trong phần mềm 3D, gỡ vòng lặp cha-con rồi nhập lại.', n)) };
        if (r.orphans.length) return { status: 'REVIEW', detail: `${r.orphans.length} xương cha trỏ sai: ${r.orphans.slice(0, 5).join(', ')}`,
          fix: 'Nhập lại file gốc; nếu tự dựng, vào tab 6 kiểm tra cha của từng xương.',
          issues: r.orphans.slice(0, 5).map(n => issue('hierarchy', 'Xương mồ côi (cha trỏ sai)', 'CRITICAL', `Xương ${n} có cha trỏ tới nút không tồn tại.`, 'Xương này không nối vào cây nên motion không tới được.', 'Nhập lại file gốc; nếu tự dựng, vào tab 6 kiểm tra cha của từng xương.', n)) };
        return { status: 'OK', detail: `${r.joints} xương, ${r.roots.length} gốc (${r.roots.slice(0, 3).join(', ') || '—'}), sâu nhất ${r.depth} tầng`, fix: '', issues: [] }; } },
    { id: 'joint_count', label: 'Số xương đủ cho nhân vật toàn thân', level: 'HIGH',
      run(sc) { const n = sc.joints.length;
        if (n < 8) return { status: 'REVIEW', detail: `chỉ ${n} xương — không đủ dựng nhân vật toàn thân`,
          fix: 'Vào tab 6 dựng lại xương theo tỉ lệ (kiểu người thường / chibi).',
          issues: [issue('joint_count', 'Quá ít xương cho nhân vật toàn thân', 'HIGH', `Rig chỉ có ${n} xương.`, 'Không đủ khớp để map 23 vai trò người.', 'Vào tab 6 dựng lại xương theo tỉ lệ (kiểu người thường / chibi).')] };
        if (n < 15 || n > 120) return { status: 'REVIEW', detail: `${n} xương (thường 21–65 xương cho nhân vật toàn thân)`,
          fix: n < 15 ? 'Thiếu xương có thể do rig chỉ có thân trên — kiểm tra lại file gốc.' : 'Nhiều xương có thể gồm ngón tay/phụ kiện — xem cây xương để chắc không có xương thừa.',
          issues: [issue('joint_count', 'Số xương ngoài khoảng thường gặp', 'MEDIUM', `Rig có ${n} xương (thường 21–65).`, 'Có thể thiếu khớp hoặc thừa khớp phụ.', n < 15 ? 'Kiểm tra lại file gốc — rig có thể chỉ có thân trên.' : 'Xem cây xương để chắc không có xương thừa.')] };
        return { status: 'OK', detail: `${n} xương`, fix: '', issues: [] }; } },
    { id: 'root', label: 'Xương gốc root (hông nằm ở gốc cây)', level: 'HIGH',
      run(sc) { const roles = hasSK ? SK.roles(sc) : {};
        const hipsOk = roles.hips != null && (sc.nodes[roles.hips].parent == null || !jointSet(sc).has(sc.nodes[roles.hips].parent));
        if (!hipsOk) return { status: 'REVIEW', detail: `hông (${roles.hips != null ? sc.nodes[roles.hips].name : '?'}) không nằm ở gốc cây`,
          fix: 'Vào tab 6, đặt lại cha của hông về gốc (hoặc về nút Armature/root).',
          issues: [issue('root', 'Hông không nằm ở gốc cây', 'HIGH', 'Cha của hông là xương khác, không phải gốc.', 'Root motion và tư thế gốc sẽ lệch khi retarget.', 'Vào tab 6, đặt lại cha của hông về gốc (hoặc về nút Armature/root).')] };
        return { status: 'OK', detail: `hông ở gốc cây`, fix: '', issues: [] }; } },
    { id: 'mapping', label: 'Ánh xạ ngữ nghĩa 23 vai trò người', level: 'HIGH',
      run(sc) { const m = semanticMapping(sc);
        if (m.missing.length) return { status: 'REVIEW', detail: m.summary, fix: 'Vào tab 9 sửa định nghĩa vai trò, hoặc vào tab 6 thêm xương còn thiếu.',
          issues: m.missing.map(x => issue('mapping', MAP_TITLE, 'HIGH', MAP_DETAIL, MAP_IMPACT,
            `Vai trò ${x.label} (${x.vi}) đang Missing — vào tab 9 sửa định nghĩa vai trò, hoặc vào tab 6 thêm xương ${x.label}.`, x.label)) };
        return { status: 'OK', detail: m.summary, fix: '', issues: [] }; } },
    { id: 'spine_chain', label: 'Chuỗi cột sống liền nhau (hông → cột sống → ngực → cổ → đầu)', level: 'HIGH',
      run(sc) { const roles = hasSK ? SK.roles(sc) : {};
        const links = [['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck']];
        const bad = links.filter(([c, a]) => chainHasRole(sc, roles, c, a) === false);
        if (bad.length) return { status: 'REVIEW', detail: `chuỗi cột sống đứt ở: ${bad.map(([c]) => c).join(', ')}`,
          fix: 'Vào tab 6 kiểm tra cha của từng xương cột sống — con phải nối thẳng lên cha đúng của nó.',
          issues: bad.map(([c]) => issue('spine_chain', 'Chuỗi cột sống đứt', 'HIGH', `Vai trò ${c} không nối lên cha đúng trong cây xương.`, 'Cột sống gãy khúc khi retarget.', 'Vào tab 6 kiểm tra cha của từng xương cột sống.', c)) };
        return { status: 'OK', detail: 'hông → cột sống → ngực → cổ → đầu liền nhau', fix: '', issues: [] }; } },
    { id: 'limb_chain', label: 'Chuỗi tay/chân liền nhau (vai → tay, hông → chân)', level: 'HIGH',
      run(sc) { const roles = hasSK ? SK.roles(sc) : {};
        const links = [['lowerarm_L', 'upperarm_L'], ['hand_L', 'lowerarm_L'], ['lowerarm_R', 'upperarm_R'], ['hand_R', 'lowerarm_R'],
          ['lowerleg_L', 'upperleg_L'], ['foot_L', 'lowerleg_L'], ['lowerleg_R', 'upperleg_R'], ['foot_R', 'lowerleg_R']];
        const bad = links.filter(([c, a]) => chainHasRole(sc, roles, c, a) === false);
        if (bad.length) return { status: 'REVIEW', detail: `chuỗi chi đứt ở: ${bad.map(([c]) => c).join(', ')}`,
          fix: 'Vào tab 6 kiểm tra cha của xương tay/chân — cẳng tay phải là con của cánh tay, bàn chân là con của cẳng chân.',
          issues: bad.map(([c]) => issue('limb_chain', 'Chuỗi tay/chân đứt', 'HIGH', `Vai trò ${c} không nối lên cha đúng trong cây xương.`, 'Tay/chân gãy khúc khi retarget.', 'Vào tab 6 kiểm tra cha của xương tay/chân.', c)) };
        return { status: 'OK', detail: '8 chuỗi tay/chân đều liền nhau', fix: '', issues: [] }; } },
    { id: 'names_dup', label: 'Tên xương không trùng nhau', level: 'HIGH',
      run(sc) { const r = report(sc);
        if (r.names.dup.length) return { status: 'REVIEW', detail: `trùng tên ${r.names.dup.length} xương: ${r.names.dup.slice(0, 5).join(', ')}`,
          fix: 'Đổi tên các xương trùng trong phần mềm 3D (hoặc tab 9 đổi tên) rồi nhập lại.',
          issues: r.names.dup.slice(0, 5).map(n => issue('names_dup', 'Tên xương trùng nhau', 'HIGH', `Xương ${n} xuất hiện nhiều lần.`, 'File xuất sẽ ghi đè / mất xương.', 'Đổi tên các xương trùng trong phần mềm 3D rồi nhập lại.', n)) };
        return { status: 'OK', detail: `${r.nodes} nút, không trùng tên`, fix: '', issues: [] }; } },
    { id: 'names_weird', label: 'Tên xương sạch (không ký tự lạ, không quá dài)', level: 'LOW',
      run(sc) { const r = report(sc);
        const empty = sc.nodes.filter(n => !n.name).length;
        if (empty) return { status: 'REVIEW', detail: `${empty} xương không có tên`, fix: 'Đặt tên cho mọi xương trong phần mềm 3D rồi nhập lại.',
          issues: [issue('names_weird', 'Xương không có tên', 'HIGH', `${empty} xương không có tên.`, 'Không map được vai trò cho xương không tên.', 'Đặt tên cho mọi xương trong phần mềm 3D rồi nhập lại.')] };
        if (r.names.weird.length) return { status: 'REVIEW', detail: `${r.names.weird.length} tên lạ/dài: ${r.names.weird.slice(0, 5).join(', ')}`,
          fix: 'Đổi tên xương chỉ dùng chữ/số/_/- (tên dài quá 64 ký tự nên rút ngắn) trong phần mềm 3D rồi nhập lại.',
          issues: r.names.weird.slice(0, 5).map(n => issue('names_weird', 'Tên xương lạ hoặc quá dài', 'LOW', `Tên "${n}" có ký tự lạ hoặc dài quá 64 ký tự.`, 'Một số phần mềm đọc tên này có thể lỗi.', 'Đổi tên xương chỉ dùng chữ/số/_/- trong phần mềm 3D rồi nhập lại.', n)) };
        return { status: 'OK', detail: 'tên xương sạch', fix: '', issues: [] }; } },
    { id: 'bone_length', label: 'Xương không có độ dài bằng 0', level: 'HIGH',
      run(sc) { if (!hasSK) return { status: 'REVIEW', detail: 'không đo được (thiếu module SK)', fix: '', issues: [] };
        const P = worldPos(sc); const zero = [], tiny = [];
        for (const j of sc.joints) { const p = sc.nodes[j].parent; if (p == null || p < 0 || p >= sc.nodes.length) continue;
          const d = V3.len(V3.sub(P[j], P[p]));
          if (d < 0.0005) zero.push(sc.nodes[j].name); else if (d < 0.002) tiny.push(sc.nodes[j].name); }
        if (zero.length) return { status: 'REVIEW', detail: `${zero.length} xương dài ~0: ${zero.slice(0, 5).join(', ')}`,
          fix: 'Xoá hoặc dời các xương dài 0 trong phần mềm 3D (hoặc tab 6), rồi nhập lại.',
          issues: zero.slice(0, 5).map(n => issue('bone_length', 'Xương có độ dài bằng 0', 'HIGH', `Xương ${n} dài ~0.`, 'Xương này không tạo được hướng, motion sẽ giật.', 'Xoá hoặc dời xương trong phần mềm 3D rồi nhập lại.', n)) };
        if (tiny.length) return { status: 'REVIEW', detail: `${tiny.length} xương rất ngắn (<2 mm): ${tiny.slice(0, 5).join(', ')}`,
          fix: 'Kiểm tra lại các xương này — có thể là xương phụ đặt trùng vị trí.',
          issues: tiny.slice(0, 5).map(n => issue('bone_length', 'Xương rất ngắn (<2 mm)', 'MEDIUM', `Xương ${n} dài dưới 2 mm.`, 'Có thể là xương phụ đặt trùng vị trí.', 'Kiểm tra lại xương này trong phần mềm 3D.', n)) };
        return { status: 'OK', detail: 'mọi xương đều có độ dài > 2 mm', fix: '', issues: [] }; } },
    { id: 'symmetry', label: 'Đối xứng trái/phải của xương', level: 'HIGH',
      run(sc) { const r = report(sc); const H = r.height;
        if (!r.symmetry.pairs) return { status: 'REVIEW', detail: r.symmetry.detail, fix: 'Cần đủ vai trò trái/phải (xem mục vai trò) mới đo được đối xứng.', issues: [] };
        const maxPct = r.symmetry.maxMm / 1000 / H * 100;
        if (maxPct > 5) return { status: 'REVIEW', detail: `lệch đối xứng lớn nhất ${fmtMm(r.symmetry.maxMm / 1000, H)} ở ${r.symmetry.worst}`,
          fix: 'Vào tab 6 căn lại xương 2 bên cho đối xứng.',
          issues: [issue('symmetry', 'Xương lệch đối xứng nhiều', 'HIGH', `Lệch lớn nhất ${fmtMm(r.symmetry.maxMm / 1000, H)} ở ${r.symmetry.worst}.`, 'Nhân vật lệch hẳn một bên khi cử động.', 'Vào tab 6 căn lại xương 2 bên cho đối xứng.', r.symmetry.worst)] };
        if (maxPct > 2) return { status: 'REVIEW', detail: `lệch đối xứng lớn nhất ${fmtMm(r.symmetry.maxMm / 1000, H)} ở ${r.symmetry.worst} (trung bình ${r.symmetry.meanMm} mm)`,
          fix: 'Vào tab 6 chỉnh nhẹ vị trí xương bên lệch cho cân với bên kia.',
          issues: [issue('symmetry', 'Xương lệch đối xứng nhẹ', 'MEDIUM', `Lệch lớn nhất ${fmtMm(r.symmetry.maxMm / 1000, H)} ở ${r.symmetry.worst}.`, 'Có thể thấy lệch nhẹ khi soi gương.', 'Vào tab 6 chỉnh nhẹ vị trí xương bên lệch.', r.symmetry.worst)] };
        return { status: 'OK', detail: r.symmetry.detail + `; trung bình ${r.symmetry.meanMm} mm`, fix: '', issues: [] }; } },
    { id: 'head_ratio', label: 'Tỉ lệ đầu / chiều cao hợp lý', level: 'LOW',
      run(sc) { if (!hasSK) return { status: 'REVIEW', detail: 'không đo được (thiếu module SK)', fix: '', issues: [] };
        const roles = SK.roles(sc); if (roles.head == null || roles.neck == null) return { status: 'REVIEW', detail: 'không đo được (thiếu đầu/cổ)', fix: 'Sửa xong mục vai trò rồi chạy lại.', issues: [] };
        const P = worldPos(sc); const H = SK.height(sc).h || 1;
        const top = sc.nodes[roles.head].children.find(c => sc.joints.includes(c));
        const headH = top != null ? V3.len(V3.sub(P[top], P[roles.head])) : V3.len(V3.sub(P[roles.head], P[roles.neck]));
        const ratio = headH / H;
        if (ratio > 0.5 || ratio < 0.05) return { status: 'REVIEW', detail: `đầu cao ${(ratio * 100).toFixed(0)}% chiều cao — ngoài khoảng thường gặp (5–50%)`,
          fix: 'Kiểm tra lại: đầu có thể gồm cả mũ/tóc, hoặc xương đầu đặt sai. Vào tab 6 đo lại tỉ lệ đầu.',
          issues: [issue('head_ratio', 'Tỉ lệ đầu ngoài khoảng thường gặp', 'LOW', `Đầu cao ${(ratio * 100).toFixed(0)}% chiều cao.`, 'Có thể đầu gồm mũ/tóc, hoặc xương đầu đặt sai.', 'Vào tab 6 đo lại tỉ lệ đầu.')] };
        return { status: 'OK', detail: `đầu cao ${(ratio * 100).toFixed(1)}% chiều cao`, fix: '', issues: [] }; } },
    { id: 'scale_height', label: 'Chiều cao + tỉ lệ nút (scale) bình thường', level: 'LOW',
      run(sc) { const H = hasSK ? (SK.height(sc).h || 0) : 0;
        const scaled = sc.nodes.filter(n => n.s && (Math.abs(n.s[0] - 1) > 1e-6 || Math.abs(n.s[1] - 1) > 1e-6 || Math.abs(n.s[2] - 1) > 1e-6));
        if (H > 0 && (H < 0.3 || H > 2.5)) return { status: 'REVIEW', detail: `chiều cao ${H.toFixed(2)} m — ngoài khoảng thường gặp (0,3–2,5 m), có thể sai đơn vị (cm/inch)`,
          fix: 'Kiểm tra đơn vị file gốc; khi xuất BVH có thể chọn lại đơn vị ở tab 4.',
          issues: [issue('scale_height', 'Chiều cao ngoài khoảng thường gặp', 'LOW', `Cao ${H.toFixed(2)} m.`, 'Có thể sai đơn vị (cm/inch).', 'Kiểm tra đơn vị file gốc.')] };
        if (scaled.length) return { status: 'REVIEW', detail: `${scaled.length} nút có scale khác 1: ${scaled.slice(0, 5).map(n => n.name).join(', ')}`,
          fix: 'Bake scale về 1 trong phần mềm 3D (Apply Scale) rồi nhập lại.',
          issues: scaled.slice(0, 5).map(n => issue('scale_height', 'Nút có scale khác 1', 'LOW', `Nút ${n.name} có scale khác 1.`, 'Scale lạ có thể làm lệch tư thế.', 'Bake scale về 1 trong phần mềm 3D rồi nhập lại.', n.name)) };
        return { status: 'OK', detail: `cao ${H.toFixed(2)} m, mọi nút scale = 1`, fix: '', issues: [] }; } },
    { id: 'skin_bound', label: 'Mesh đã gắn da (có skin indices/weights/bind)', level: 'HIGH',
      run(sc) { if (!sc.meshes.length) return { status: 'REVIEW', detail: 'không có mesh — chỉ có xương (xuất BVH vẫn được, GLB/FBX sẽ không có hình)',
          fix: 'Nếu cần hình: nhập lại file có mesh, hoặc vào tab 7 gắn da cho mesh ma-nơ-canh.',
          issues: [issue('skin_bound', 'Không có mesh', 'LOW', 'Rig chỉ có xương, không có mesh.', 'Xuất GLB/FBX sẽ không có hình.', 'Nhập file có mesh, hoặc vào tab 6 dựng xương kèm mesh ma-nơ-canh.')] };
        let anyW = false, total = 0;
        for (const m of sc.meshes) { const nv = m.pos.length / 3; total += nv;
          if (m.wgt && m.jnt) for (let v = 0; v < nv; v++) { let s = 0; for (let c = 0; c < 4; c++) s += m.wgt[v * 4 + c]; if (s > 0.01) { anyW = true; break; } } if (anyW) break; }
        if (!anyW) return { status: 'REVIEW', detail: `${sc.meshes.length} mesh (${total} đỉnh) chưa gắn da`,
          fix: 'Vào tab 7 bấm “Gắn da” (bone heat) rồi chạy lại kiểm tra.',
          issues: [issue('skin_bound', 'Mesh chưa gắn da', 'HIGH', `${sc.meshes.length} mesh (${total} đỉnh) chưa có weight.`, 'Xuất GLB/FBX ra nhân vật sẽ đứng yên, không cử động theo xương.', 'Vào tab 7 bấm “Gắn da” (bone heat) rồi chạy lại kiểm tra.')] };
        return { status: 'OK', detail: `${sc.meshes.length} mesh, ${total} đỉnh đã có weight`, fix: '', issues: [] }; } },
    { id: 'skin_unweighted', label: 'Không còn đỉnh chưa gắn da', level: 'HIGH',
      run(sc) { if (!hasRIG) return { status: 'REVIEW', detail: 'không đo được (thiếu module RIG)', fix: '', issues: [] };
        let r; try { r = RIG.weightStats(sc); } catch (e) { return { status: 'REVIEW', detail: 'không đo được: ' + e.message, fix: '', issues: [] }; }
        if (!r.verts) return { status: 'REVIEW', detail: 'không có đỉnh mesh để đo', fix: 'Xem mục “Mesh đã gắn da”.', issues: [] };
        const pct = r.unweighted / r.verts * 100;
        if (pct > 5) return { status: 'REVIEW', detail: `${r.unweighted}/${r.verts} đỉnh (${pct.toFixed(1)}%) chưa gắn da (tổng weight < 0,5)`,
          fix: 'Vào tab 7 bấm “Gắn da” lại hoặc dùng cọ vẽ weight cho vùng chưa gắn.',
          issues: [issue('skin_unweighted', 'Nhiều đỉnh chưa gắn da', 'HIGH', `${r.unweighted}/${r.verts} đỉnh (${pct.toFixed(1)}%) chưa gắn da.`, 'Các đỉnh này sẽ đứng yên khi cử động.', 'Vào tab 7 bấm “Gắn da” lại hoặc dùng cọ vẽ weight.')] };
        if (r.unweighted > 0) return { status: 'REVIEW', detail: `${r.unweighted}/${r.verts} đỉnh (${pct.toFixed(1)}%) chưa gắn da`,
          fix: 'Vào tab 7 dùng cọ vẽ weight dặm các đỉnh còn thiếu.',
          issues: [issue('skin_unweighted', 'Còn đỉnh chưa gắn da', 'MEDIUM', `${r.unweighted}/${r.verts} đỉnh chưa gắn da.`, 'Các đỉnh này sẽ đứng yên khi cử động.', 'Vào tab 7 dùng cọ vẽ weight dặm các đỉnh còn thiếu.')] };
        return { status: 'OK', detail: `${r.verts} đỉnh đều đã gắn da`, fix: '', issues: [] }; } },
    { id: 'skin_sum', label: 'Tổng weight mỗi đỉnh = 1', level: 'HIGH',
      run(sc) { if (!hasRIG) return { status: 'REVIEW', detail: 'không đo được (thiếu module RIG)', fix: '', issues: [] };
        let r; try { r = RIG.weightStats(sc); } catch (e) { return { status: 'REVIEW', detail: 'không đo được: ' + e.message, fix: '', issues: [] }; }
        if (!r.verts) return { status: 'REVIEW', detail: 'không có đỉnh mesh để đo', fix: 'Xem mục “Mesh đã gắn da”.', issues: [] };
        if (r.sumErr > 0.05) return { status: 'REVIEW', detail: `tổng weight lệch tối đa ${r.sumErr.toFixed(3)} (phải = 1)`,
          fix: 'Vào tab 7 bấm “Chuẩn hoá weight”.',
          issues: [issue('skin_sum', 'Tổng weight lệch nhiều', 'HIGH', `Tổng weight lệch tối đa ${r.sumErr.toFixed(3)}.`, 'Mesh sẽ co/giãn sai khi cử động.', 'Vào tab 7 bấm “Chuẩn hoá weight”.')] };
        if (r.sumErr > 0.01) return { status: 'REVIEW', detail: `tổng weight lệch tối đa ${r.sumErr.toFixed(3)}`,
          fix: 'Vào tab 7 bấm “Chuẩn hoá weight”.',
          issues: [issue('skin_sum', 'Tổng weight lệch nhẹ', 'MEDIUM', `Tổng weight lệch tối đa ${r.sumErr.toFixed(3)}.`, 'Có thể thấy mesh phồng/xẹp nhẹ.', 'Vào tab 7 bấm “Chuẩn hoá weight”.')] };
        return { status: 'OK', detail: `tổng weight lệch tối đa ${r.sumErr.toFixed(4)}`, fix: '', issues: [] }; } },
    { id: 'skin_maxinf', label: 'Mỗi đỉnh chịu tối đa 4 xương', level: 'HIGH',
      run(sc) { if (!hasRIG) return { status: 'REVIEW', detail: 'không đo được (thiếu module RIG)', fix: '', issues: [] };
        let r; try { r = RIG.weightStats(sc); } catch (e) { return { status: 'REVIEW', detail: 'không đo được: ' + e.message, fix: '', issues: [] }; }
        if (r.maxInf > 4) return { status: 'REVIEW', detail: `có đỉnh chịu ${r.maxInf} xương — GLB/FBX chỉ chứa tối đa 4`,
          fix: 'Vào tab 7 gắn lại da với “tối đa 4 xương/đỉnh”.',
          issues: [issue('skin_maxinf', 'Đỉnh chịu quá 4 xương', 'HIGH', `Có đỉnh chịu ${r.maxInf} xương.`, 'Weight thừa sẽ bị cắt khi xuất GLB/FBX.', 'Vào tab 7 gắn lại da với “tối đa 4 xương/đỉnh”.')] };
        return { status: 'OK', detail: `tối đa ${r.maxInf} xương/đỉnh (trung bình ${r.avgInf.toFixed(2)})`, fix: '', issues: [] }; } },
    { id: 'skin_dead_bones', label: 'Không có xương biến dạng nào “chết” (không kéo đỉnh nào)', level: 'LOW',
      run(sc) { if (!hasRIG) return { status: 'REVIEW', detail: 'không đo được (thiếu module RIG)', fix: '', issues: [] };
        let r; try { r = RIG.weightStats(sc); } catch (e) { return { status: 'REVIEW', detail: 'không đo được: ' + e.message, fix: '', issues: [] }; }
        if (r.noWeightBones && r.noWeightBones.length) return { status: 'REVIEW', detail: `${r.noWeightBones.length} xương không kéo đỉnh nào: ${r.noWeightBones.slice(0, 5).join(', ')}`,
          fix: 'Xoá xương thừa, hoặc vào tab 7 gắn lại da để xương này có weight.',
          issues: r.noWeightBones.slice(0, 5).map(n => issue('skin_dead_bones', 'Xương không kéo đỉnh nào', 'LOW', `Xương ${n} không có weight.`, 'Xương thừa làm nặng file, motion trên xương này không thấy trên mesh.', 'Xoá xương thừa, hoặc vào tab 7 gắn lại da.', n)) };
        return { status: 'OK', detail: 'mọi xương biến dạng đều kéo đỉnh', fix: '', issues: [] }; } },
    { id: 'ibm', label: 'Ma trận bind (IBM) đủ cho mọi xương', level: 'HIGH',
      run(sc) { if (!sc.joints.length) return { status: 'REVIEW', detail: 'không có xương nào', fix: 'Vào tab 6 dựng xương.',
          issues: [issue('ibm', 'Không có xương nào', 'HIGH', 'Rig không có xương.', 'Không có gì để kiểm tra.', 'Vào tab 6 dựng xương.')] };
        if (!sc.ibm || sc.ibm.length !== sc.joints.length) return { status: 'REVIEW',
          detail: sc.ibm ? `chỉ ${sc.ibm.length}/${sc.joints.length} ma trận bind` : 'thiếu ma trận bind (IBM)',
          fix: 'Nhập lại file gốc; nếu tự dựng xương, tab 6 sẽ tự tạo IBM khi dựng.',
          issues: [issue('ibm', 'Thiếu ma trận bind (IBM)', sc.meshes.length ? 'HIGH' : 'MEDIUM', sc.ibm ? `Chỉ ${sc.ibm.length}/${sc.joints.length} ma trận bind.` : 'Thiếu ma trận bind.', 'Skin sẽ đặt sai vị trí khi cử động.', 'Nhập lại file gốc.')] };
        for (let k = 0; k < sc.ibm.length; k++) { const m = sc.ibm[k];
          if (!m || m.length !== 16 || !Array.from(m).every(Number.isFinite)) return { status: 'REVIEW', detail: `ma trận bind của xương ${sc.nodes[sc.joints[k]].name} hỏng (NaN/thiếu số)`, fix: 'Nhập lại file gốc.',
            issues: [issue('ibm', 'Ma trận bind hỏng', 'HIGH', `Ma trận bind của xương ${sc.nodes[sc.joints[k]].name} có NaN/thiếu số.`, 'Skin sẽ biến dạng sai.', 'Nhập lại file gốc.', sc.nodes[sc.joints[k]].name)] }; }
        return { status: 'OK', detail: `${sc.ibm.length}/${sc.joints.length} ma trận bind hợp lệ`, fix: '', issues: [] }; } },
    { id: 'mesh_present', label: 'Có mesh để xuất GLB/FBX', level: 'LOW',
      run(sc) { if (!sc.meshes.length) return { status: 'REVIEW', detail: 'rig chỉ có xương, không có mesh — xuất BVH vẫn được, GLB/FBX sẽ không có hình',
          fix: 'Nhập file có mesh, hoặc vào tab 6 dựng xương kèm mesh ma-nơ-canh.',
          issues: [issue('mesh_present', 'Không có mesh', 'LOW', 'Rig chỉ có xương, không có mesh.', 'Xuất GLB/FBX sẽ không có hình.', 'Nhập file có mesh, hoặc vào tab 6 dựng xương kèm mesh ma-nơ-canh.')] };
        const tris = sc.meshes.reduce((s, m) => s + (m.idx ? m.idx.length / 3 : 0), 0);
        return { status: 'OK', detail: `${sc.meshes.length} mesh, ${tris} tam giác`, fix: '', issues: [] }; } },
  ];
  function addCheck(def) {
    if (!def || !def.id || !def.label || typeof def.run !== 'function') throw new Error('addCheck cần {id, label, run}');
    if (CHECKS.some(c => c.id === def.id)) throw new Error('Đã có mục kiểm tra id "' + def.id + '"');
    CHECKS.push({ id: def.id, label: def.label, level: SEV_ORDER.includes(def.level) ? def.level : 'MEDIUM', run: def.run });
    return CHECKS.length;
  }

  /* ================= TRẠNG THÁI PANEL: ứng viên + kiểm tra + cổng ================= */
  const state = { candidate: null, ran: false, sc: null, results: [], issues: [], reviewConfirmed: false, at: 0,
    testRun: null, blockedHandler: null };
  function createCandidate(sc, profileOverride) {
    if (!sc) throw new Error('Chưa có rig để tạo ứng viên');
    const anatomy = detectAnatomy(sc);
    const profile = profileOverride || anatomy.recommendedProfile;
    state.candidate = { sc, profile, anatomy, at: Date.now() };
    state.ran = false; state.sc = null; state.results = []; state.issues = []; state.reviewConfirmed = false;
    return state.candidate;
  }
  function getCandidate() { return state.candidate; }
  /* Chất lượng bộ xương: CHƯA KIỂM TRA (chưa có ứng viên) / CHƯA CHẠY (có ứng viên,
     chưa chạy kiểm tra) / REVIEW hoặc Hoàn thành (đã chạy). */
  function qualityState() {
    if (!state.candidate) return { state: 'CHƯA KIỂM TRA', note: 'Chỉ kiểm được sau khi tạo bộ xương ứng viên.' };
    if (!state.ran) return { state: 'CHƯA CHẠY', note: 'Đã có bộ xương ứng viên — bấm “Chạy kiểm tra chất lượng”.' };
    const c = countSev(state.issues);
    if (state.issues.length) return { state: 'REVIEW', note: `${c.CRITICAL} Nghiêm trọng · ${c.HIGH} Cao · ${c.MEDIUM} Trung bình · ${c.LOW} Thấp`, counts: c };
    return { state: 'Hoàn thành', note: 'Không còn vấn đề nào.', counts: c };
  }
  function countSev(issues) { const c = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    for (const i of issues) if (c[i.severity] != null) c[i.severity]++; return c; }
  function check(sc, ctx = {}) {
    if (!sc) throw new Error('Chưa có rig để kiểm tra (sc null)');
    if (!state.candidate) throw new Error('CHƯA KIỂM TRA — chưa có bộ xương ứng viên. Tạo bộ xương ứng viên trước rồi mới chạy kiểm tra.');
    if (state.candidate.sc !== sc) throw new Error('Rig đã đổi sau khi tạo ứng viên — tạo lại bộ xương ứng viên cho rig mới.');
    const results = CHECKS.map(c => {
      try { const r = c.run(sc, ctx) || {};
        return { id: c.id, label: c.label, level: c.level, status: r.status === 'OK' ? 'OK' : 'REVIEW',
          detail: String(r.detail || ''), fix: String(r.fix || ''), issues: Array.isArray(r.issues) ? r.issues : [] }; }
      catch (e) { return { id: c.id, label: c.label, level: c.level, status: 'REVIEW',
        detail: 'không đo được: ' + e.message, fix: 'Chạy lại kiểm tra; nếu vẫn lỗi, báo cho đội tích hợp kèm tên mục này.', issues: [] }; }
    });
    let rep = null; try { rep = report(sc); } catch (e) { rep = { error: e.message }; }
    state.ran = true; state.sc = sc; state.results = results;
    state.issues = results.reduce((a, r) => a.concat(r.issues), []);
    state.reviewConfirmed = false; state.at = Date.now();
    return { results, report: rep, counts: countSev(state.issues),
      ok: results.filter(r => r.status === 'OK').length, review: results.filter(r => r.status === 'REVIEW').length };
  }
  function resetGate() { state.candidate = null; state.ran = false; state.sc = null; state.results = []; state.issues = [];
    state.reviewConfirmed = false; state.testRun = null; }
  /* Độ phủ mapping nguồn → đích (khi đã có motion nguồn). */
  function mappingCoverage(sc, src) {
    const dst = hasSK ? SK.roles(sc) : {};
    let srcRoles = null, srcName = '';
    if (src && src.nodes && src.joints) { srcRoles = hasSK ? SK.roles(src) : {}; srcName = src.name || 'motion nguồn'; }
    else if (src && typeof src === 'object') { srcRoles = src.roles || src; srcName = src.name || 'motion nguồn'; }
    if (!srcRoles) return { srcName: '', mapped: [], missingHigh: [], missingMed: [], extra: [], summary: 'chưa có motion nguồn' };
    const mapped = [], missingHigh = [], missingMed = [], extra = [];
    for (const r of ALL_SK) { const inSrc = srcRoles[r] != null, inDst = dst[r] != null;
      if (inSrc && inDst) mapped.push(r);
      else if (inSrc && !inDst) (CORE_SK.includes(r) ? missingHigh : missingMed).push(r); }
    for (const r of Object.keys(srcRoles)) if (!ALL_SK.includes(r) && !(r in dst)) extra.push(r);
    const miss = [...missingHigh, ...missingMed];
    const summary = `map được ${mapped.length}/${ALL_SK.length} vai trò` +
      (miss.length ? ` · thiếu: ${miss.join(', ')}` : ' · đủ vai trò') +
      (extra.length ? ` · thừa ở nguồn (sẽ bỏ khi retarget): ${extra.slice(0, 5).join(', ')}` : '');
    return { srcName, mapped, missingHigh, missingMed, extra, summary };
  }
  /* Quy trình 5 bước + trạng thái tổng. */
  function workflowStatus() {
    const a = A(); const S = a ? a.S : null;
    const target = S ? S.target : null;
    const mapping = target ? semanticMapping(target) : null;
    const cand = state.candidate && state.candidate.sc === target ? state.candidate : null;
    const steps = [
      { n: 1, name: 'Character', state: target ? 'Hoàn thành' : 'Đang chờ', note: target ? target.name : 'chưa nạp nhân vật' },
      { n: 2, name: 'Rig', state: mapping && mapping.missing.length === 0 ? 'Hoàn thành' : 'Đang chờ',
        note: mapping ? `${mapping.matchedCount}/23 vai trò đã khớp` : 'chưa có rig' },
      { n: 3, name: 'Animation', state: S && S.anim ? 'Hoàn thành' : 'Đang chờ', note: S && S.anim ? S.anim.name : 'chưa có clip' },
      { n: 4, name: 'Retarget', state: S && S.sol ? 'Hoàn thành' : 'Đang chờ', note: S && S.sol ? 'đã giải xong' : 'chưa giải' },
      { n: 5, name: 'Export', state: S && S.exported ? 'Hoàn thành' : 'Đang chờ', note: S && S.exported ? 'đã xuất' : 'chưa xuất' },
    ];
    let overall = '', overallVi = '';
    if (target && mapping && mapping.missing.length) { overall = 'RIGGED_NEEDS_MAPPING'; overallVi = 'Đã rig nhưng cần map vai trò — còn vai trò chưa khớp, phải map xong mới retarget/export.'; }
    else if (target && mapping) { overall = 'RIGGED_MAPPED'; overallVi = 'Đã rig và map đủ vai trò — sẵn sàng Retarget/Export.'; }
    else { overall = 'NO_CHARACTER'; overallVi = 'Chưa nạp nhân vật.'; }
    return { steps, overall, overallVi, candidate: cand ? cand.profile : null };
  }

  /* ================= CỔNG VALIDATION (panel + bộ test gộp) =================
     Chặn khi còn vấn đề Critical/High chưa giải quyết (kể cả từ bộ test: mục FAIL
     của bộ test tính là High). REVIEW (Medium/Low, hoặc WARN của bộ test) thì cần
     người xác nhận bằng tay. Chưa chạy kiểm tra lần nào thì xuất chạy như cũ. */
  function testIssuesForGate() {
    const t = state.testRun; if (!t || !t.results) return [];
    const a = A();
    if (a && a.S && a.S.target && t.sc && a.S.target !== t.sc) return [];
    return t.results.filter(r => r.status !== 'PASS').map(r => ({
      checkId: r.id, title: r.label, severity: r.status === 'FAIL' ? 'HIGH' : 'MEDIUM',
      detail: r.detail, impact: r.status === 'FAIL' ? 'Lỗi bộ test mức High — chặn Retarget/Export cho tới khi sửa.' : 'Cảnh báo bộ test — cần xác nhận bằng tay.',
      fix: r.fix || '', joint: r.joint || null, source: 'test' }));
  }
  function gate(format) {
    const skipSkin = format === 'bvh' || format === 'retarget';
    const a = A();
    const panelIssues = state.ran ? state.issues.filter(i => !(skipSkin && SKIN_CHECK_IDS.includes(i.checkId))) : [];
    const tIssues = testIssuesForGate().filter(i => !(skipSkin && TEST_SKIN_IDS.includes(i.checkId)));
    if (!state.ran && !state.testRun) return { ok: true, ran: false, blocking: [], reviews: [], needsConfirm: false, note: 'chưa chạy kiểm tra — xuất chạy như cũ' };
    if (a && a.S && a.S.target && state.ran && state.sc && a.S.target !== state.sc) return { ok: true, ran: false, blocking: [], reviews: [], needsConfirm: false, note: 'rig đã đổi sau lần kiểm tra — chạy lại kiểm tra' };
    const all = [...panelIssues, ...tIssues];
    const blocking = all.filter(i => i.severity === 'CRITICAL' || i.severity === 'HIGH');
    const reviews = all.filter(i => i.severity === 'MEDIUM' || i.severity === 'LOW');
    if (blocking.length) return { ok: false, ran: true, blocking, reviews, needsConfirm: false, note: `${blocking.length} vấn đề mức Cao/Nghiêm trọng — phải sửa xong mới được tiếp tục` };
    if (reviews.length && !state.reviewConfirmed) return { ok: false, ran: true, blocking: [], reviews, needsConfirm: true, note: `${reviews.length} mục REVIEW — cần xác nhận bằng tay mới được tiếp tục` };
    return { ok: true, ran: true, blocking: [], reviews, needsConfirm: false, note: 'đạt cổng kiểm tra' };
  }
  function guard(format) {
    const g = gate(format);
    if (g.ok) return true;
    notifyBlocked(g);
    return false;
  }
  /* Báo cho người dùng khi cổng chặn (chuyển tab + ghi log qua handler của UI,
     nếu không có handler thì alert). Chống lặp khi cả capture listener và onclick
     cùng chặn 1 cú click. */
  let lastNotify = 0, lastSig = '';
  function notifyBlocked(g) {
    const sig = g.blocking.map(b => b.checkId).join(',') + '|confirm:' + g.needsConfirm;
    const now = Date.now();
    if (sig === lastSig && now - lastNotify < 1500) return;
    lastSig = sig; lastNotify = now;
    if (state.blockedHandler) { try { state.blockedHandler(g); } catch (e) { /* UI lỗi thì vẫn chặn */ } }
    else if (typeof window !== 'undefined' && window.alert) {
      window.alert('Chưa tiếp tục được — kiểm tra rig còn vấn đề:\n' + g.blocking.map(f => '• [' + SEV_VI[f.severity] + '] ' + f.title + ': ' + f.detail).join('\n') +
        (g.needsConfirm ? '\n\nCó mục REVIEW — mở tab “Kiểm tra Rig” và bấm “Tôi đã xem kết quả, cho tiếp tục”.' : ''));
    }
  }
  function confirmReview() { if (!state.ran && !state.testRun) return false; state.reviewConfirmed = true; return true; }
  function setBlockedHandler(fn) { state.blockedHandler = fn; }
  function getState() { const c = countSev(state.issues); const t = state.testRun;
    return { ran: state.ran, at: state.at, reviewConfirmed: state.reviewConfirmed, candidate: state.candidate ? state.candidate.profile : null,
      quality: qualityState().state, panelIssues: c,
      test: t ? { type: t.type, score: t.score, pass: t.pass, warn: t.warn, fail: t.fail } : null }; }
  const EXPORT_BUTTONS = [['bBvh', 'bvh'], ['bGlb', 'glb'], ['bFbx', 'fbx'], ['bAll', 'all'], ['bxExportOne', 'bvh'], ['bxExportAll', 'bvh'], ['bSolve', 'retarget']];
  function installGate() {
    if (typeof document === 'undefined') return { wrapped: [], missing: EXPORT_BUTTONS.map(x => x[0]) };
    const wrapped = [], missing = [];
    for (const [id, fmt] of EXPORT_BUTTONS) {
      const btn = document.getElementById(id);
      if (!btn) { missing.push(id); continue; }
      if (!btn._rigGateWrapped) {
        const orig = btn.onclick;
        btn.onclick = ev => { if (!guard(fmt)) { if (ev) ev.preventDefault(); return false; } return orig ? orig.call(btn, ev) : undefined; };
        btn._rigGateWrapped = true;
      }
      wrapped.push(id);
      if (!btn._rigGateCapture) { btn._rigGateCapture = true;
        /* Capture chạy trước onclick ở cùng nút: chặn tại đây VÀ báo cho người dùng
           (onclick sẽ không chạy tới sau stopImmediatePropagation). */
        btn.addEventListener('click', ev => { const g = gate(fmt);
          if (!g.ok) { ev.preventDefault(); ev.stopImmediatePropagation(); notifyBlocked(g); } }, true); }
    }
    return { wrapped, missing };
  }

  /* ================= (B) BỘ TEST RIG — MIXAMO / TRIPO =================
     Ngữ nghĩa bộ test trong trang: PASS / WARN / FAIL (khác panel). Bộ test ĐƯỢC
     kiểm tư thế nghỉ T/A, đếm khớp, tên xương riêng theo từng loại rig. */
  /* Phân loại rig — LƯU Ý THẬT: cả 2 file mẫu trong trang (hoathuong2.glb và
     walk_tripo.glb) đều dùng tên mixamorig: và đều có nút Armature, nên KHÔNG
     phân biệt được bằng tiền tố tên. Luật phân loại thực tế dùng trong trang:
     Tripo = có nút Armature + 21–33 khớp + không có xương ngón tay (khớp đúng
     preset Tripo của trang và file walk_tripo.glb); Mixamo = tên mixamorig: +
     33/65 khớp và/hoặc có ngón tay; tên trơn không tiền tố (Hips, Spine...) =
     kiểu Tripo. File Mixamo không ngón tay mở qua Blender (thêm Armature) có
     thể bị nhận là Tripo — tab test cho chọn lại loại rig bằng tay. */
  function detectRigType(sc) {
    const names = jnames(sc);
    const hasPrefix = names.some(n => n.indexOf('mixamorig:') === 0);
    const hasArmature = sc.nodes.some(n => n.name === 'Armature' && n.parent == null);
    const fingers = fingerJoints(sc).length;
    const n = sc.joints.length;
    if (hasArmature && n >= 21 && n <= 33 && fingers === 0) return 'tripo';
    if (hasPrefix) return 'mixamo';
    if (!hasPrefix && hasSK && Object.keys(SK.roles(sc)).length >= 10) return 'tripo';
    return 'unknown';
  }
  const RIG_TYPE_VI = { mixamo: 'Mixamo', tripo: 'Tripo', unknown: 'Không xác định' };
  /* Góc tay (vai -> bàn tay) so với hướng xuống — dùng cho bộ test (không dùng ở panel). */
  function armAngle(sc) {
    if (!hasSK) return null;
    const roles = SK.roles(sc); if (roles.head == null || roles.hips == null) return null;
    const P = worldPos(sc);
    const down = V3.norm(V3.sub(P[roles.hips], P[roles.head]));
    const angs = [];
    for (const s of ['L', 'R']) {
      const sh = roles['shoulder_' + s] != null ? roles['shoulder_' + s] : roles['upperarm_' + s], hd = roles['hand_' + s];
      if (sh != null && hd != null) { const arm = V3.norm(V3.sub(P[hd], P[sh])); angs.push(Math.acos(Math.max(-1, Math.min(1, V3.dot(arm, down)))) * 180 / Math.PI); }
    }
    if (!angs.length) return null;
    const a = angs.reduce((x, y) => x + y, 0) / angs.length;
    return { deg: +a.toFixed(1), kind: a >= 65 ? 'T' : a >= 30 ? 'A' : 'khác', left: angs[0] != null ? +angs[0].toFixed(1) : null, right: angs[1] != null ? +angs[1].toFixed(1) : null };
  }
  /* Root motion: độ dịch chuyển ngang lớn nhất của Hips trong các clip của rig. */
  function rootMotion(sc) {
    if (!sc.anims || !sc.anims.length) return { clips: 0, maxM: 0, detail: 'rig không có clip nào' };
    const roles = hasSK ? SK.roles(sc) : {}; if (roles.hips == null) return { clips: sc.anims.length, maxM: 0, detail: 'không nhận diện được Hips' };
    let maxM = 0, best = '';
    for (const an of sc.anims) { const tr = an.tracks && an.tracks.get(roles.hips);
      if (!tr || !tr.t || tr.t.length < 3) continue;
      let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      for (let i = 0; i < tr.t.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], tr.t[i + k]); mx[k] = Math.max(mx[k], tr.t[i + k]); }
      const d = Math.hypot(mx[0] - mn[0], mx[2] - mn[2]);
      if (d > maxM) { maxM = d; best = an.name; } }
    return { clips: sc.anims.length, maxM, detail: maxM > 0.005 ? `clip "${best}" dịch chuyển ${maxM.toFixed(2)} m` : 'các clip gần như đứng yên tại chỗ' };
  }
  const tRes = (status, value, detail, fix, joint = null) => ({ status, value: String(value), detail, fix, joint });
  /* Đội J (v8): map vai trò SK (khóa roles) → tên khớp canon (vd "LeftArm") để
     giao diện biết hàng test lỗi gắn với khớp nào mà xoay camera tới + tô sáng.
     CHỈ thêm trường joint vào kết quả — không đổi điểm số, ngưỡng hay logic kiểm. */
  const ROLE_TO_CANON = { root: 'Hips', head: 'Head', hips: 'Hips', spine: 'Spine', chest: 'Spine1', neck: 'Neck',
    shoulder_L: 'LeftShoulder', upperarm_L: 'LeftArm', lowerarm_L: 'LeftForeArm', hand_L: 'LeftHand',
    shoulder_R: 'RightShoulder', upperarm_R: 'RightArm', lowerarm_R: 'RightForeArm', hand_R: 'RightHand',
    upperleg_L: 'LeftUpLeg', lowerleg_L: 'LeftLeg', foot_L: 'LeftFoot', toe_L: 'LeftToeBase',
    upperleg_R: 'RightUpLeg', lowerleg_R: 'RightLeg', foot_R: 'RightFoot', toe_R: 'RightToeBase' };
  const roleCanon = sk => ROLE_TO_CANON[sk] || null;
  const RIGTESTS = [
    /* ---- chung cho cả 2 loại ---- */
    { id: 't_hierarchy', label: 'Cây xương liền mạch', kinds: ['both'],
      run(sc) { const r = report(sc);
        if (r.cycles.length) return tRes('FAIL', r.cycles.length + ' vòng lặp', 'vòng lặp cha-con ở: ' + r.cycles.slice(0, 5).join(', '), 'Mở file gốc trong phần mềm 3D, gỡ vòng lặp cha-con rồi nhập lại.', r.cycles[0]);
        if (r.orphans.length) return tRes('FAIL', r.orphans.length + ' xương mồ côi', 'xương cha trỏ sai: ' + r.orphans.slice(0, 5).join(', '), 'Nhập lại file gốc; nếu tự dựng, vào tab 6 kiểm tra cha của từng xương.', r.orphans[0]);
        return tRes('PASS', `${r.joints} xương, sâu ${r.depth} tầng`, 'cây xương liền mạch, không mồ côi, không vòng lặp', ''); } },
    { id: 't_root', label: 'Xương gốc root', kinds: ['both'],
      run(sc) { const roles = hasSK ? SK.roles(sc) : {};
        const ok = roles.hips != null && (sc.nodes[roles.hips].parent == null || !jointSet(sc).has(sc.nodes[roles.hips].parent));
        return ok ? tRes('PASS', 'hông ở gốc cây', 'hông nằm ở gốc cây xương', '')
          : tRes('FAIL', 'hông không ở gốc', 'cha của hông là xương khác', 'Vào tab 6, đặt lại cha của hông về gốc (hoặc về nút Armature/root).', 'Hips'); } },
    { id: 't_roles23', label: 'Đủ 23 vai trò người', kinds: ['both'],
      run(sc) { const m = semanticMapping(sc);
        if (!m.missing.length) return tRes('PASS', '20/23 vai trò đã khớp', m.summary, '');
        const coreMiss = m.missing.filter(x => x.sk === 'root' || CORE_SK.includes(x.sk));
        return tRes(coreMiss.length ? 'FAIL' : 'WARN', `${m.matchedCount}/23 vai trò`, m.summary,
          'Vào tab 9 sửa định nghĩa vai trò, hoặc vào tab 6 thêm xương còn thiếu.',
          coreMiss.length ? roleCanon(coreMiss[0].sk) : (m.missing.length ? roleCanon(m.missing[0].sk) : null)); } },
    { id: 't_chains', label: 'Chuỗi cột sống + tay/chân liền nhau', kinds: ['both'],
      run(sc) { const roles = hasSK ? SK.roles(sc) : {};
        const links = [['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'],
          ['lowerarm_L', 'upperarm_L'], ['hand_L', 'lowerarm_L'], ['lowerarm_R', 'upperarm_R'], ['hand_R', 'lowerarm_R'],
          ['lowerleg_L', 'upperleg_L'], ['foot_L', 'lowerleg_L'], ['lowerleg_R', 'upperleg_R'], ['foot_R', 'lowerleg_R']];
        const bad = links.filter(([c, a]) => chainHasRole(sc, roles, c, a) === false);
        const miss = links.filter(([c, a]) => chainHasRole(sc, roles, c, a) == null);
        if (bad.length) return tRes('FAIL', bad.length + ' chuỗi đứt', 'chuỗi đứt ở: ' + bad.map(([c]) => c).join(', '), 'Vào tab 6 kiểm tra cha của từng xương trong chuỗi.', roleCanon(bad[0][0]));
        if (miss.length) return tRes('WARN', 'thiếu vai trò nên chưa đo hết chuỗi', 'chưa đo được: ' + miss.map(([c]) => c).join(', '), 'Sửa xong mục vai trò rồi chạy lại bộ test.', roleCanon(miss[0][0]));
        return tRes('PASS', '12 chuỗi liền nhau', 'cột sống + 8 chuỗi tay/chân đều liền nhau', ''); } },
    { id: 't_names_dup', label: 'Tên xương không trùng nhau', kinds: ['both'],
      run(sc) { const r = report(sc);
        return r.names.dup.length ? tRes('FAIL', r.names.dup.length + ' tên trùng', 'trùng tên: ' + r.names.dup.slice(0, 5).join(', '), 'Đổi tên các xương trùng trong phần mềm 3D rồi nhập lại.', r.names.dup[0])
          : tRes('PASS', 'không trùng tên', r.nodes + ' nút, không trùng tên', ''); } },
    { id: 't_names_weird', label: 'Tên xương sạch', kinds: ['both'],
      run(sc) { const r = report(sc);
        if (sc.nodes.some(n => !n.name)) return tRes('FAIL', 'có xương không tên', 'xương không có tên', 'Đặt tên cho mọi xương trong phần mềm 3D rồi nhập lại.');
        return r.names.weird.length ? tRes('WARN', r.names.weird.length + ' tên lạ/dài', 'tên lạ/dài: ' + r.names.weird.slice(0, 5).join(', '), 'Đổi tên xương chỉ dùng chữ/số/_/- trong phần mềm 3D rồi nhập lại.', r.names.weird[0])
          : tRes('PASS', 'tên sạch', 'tên xương sạch', ''); } },
    { id: 't_bone_length', label: 'Xương không dài bằng 0', kinds: ['both'],
      run(sc) { if (!hasSK) return tRes('WARN', 'không đo được', 'thiếu module SK', '');
        const P = worldPos(sc); const zero = [], tiny = [];
        for (const j of sc.joints) { const p = sc.nodes[j].parent; if (p == null || p < 0 || p >= sc.nodes.length) continue;
          const d = V3.len(V3.sub(P[j], P[p]));
          if (d < 0.0005) zero.push(sc.nodes[j].name); else if (d < 0.002) tiny.push(sc.nodes[j].name); }
        if (zero.length) return tRes('FAIL', zero.length + ' xương dài 0', 'xương dài ~0: ' + zero.slice(0, 5).join(', '), 'Xoá hoặc dời các xương dài 0 trong phần mềm 3D rồi nhập lại.', zero[0]);
        if (tiny.length) return tRes('WARN', tiny.length + ' xương rất ngắn', 'xương <2 mm: ' + tiny.slice(0, 5).join(', '), 'Kiểm tra lại các xương này.', tiny[0]);
        return tRes('PASS', 'mọi xương dài > 2 mm', 'mọi xương đều có độ dài > 2 mm', ''); } },
    { id: 't_symmetry', label: 'Đối xứng trái/phải', kinds: ['both'],
      run(sc) { const r = report(sc); const H = r.height;
        if (!r.symmetry.pairs) return tRes('WARN', 'không đo được', r.symmetry.detail, 'Cần đủ vai trò trái/phải mới đo được đối xứng.');
        const maxPct = r.symmetry.maxMm / 1000 / H * 100;
        if (maxPct > 5) return tRes('FAIL', `lệch ${r.symmetry.maxMm} mm`, r.symmetry.detail, 'Vào tab 6 căn lại xương 2 bên cho đối xứng.');
        if (maxPct > 2) return tRes('WARN', `lệch ${r.symmetry.maxMm} mm`, r.symmetry.detail + `; trung bình ${r.symmetry.meanMm} mm`, 'Vào tab 6 chỉnh nhẹ vị trí xương bên lệch.');
        return tRes('PASS', `lệch lớn nhất ${r.symmetry.meanMm} mm`, r.symmetry.detail, ''); } },
    { id: 't_skin_bound', label: 'Mesh đã gắn da', kinds: ['both'],
      run(sc) { const r = report(sc);
        if (!sc.meshes.length) return tRes('WARN', 'không có mesh', 'rig chỉ có xương, không có mesh', 'Nhập file có mesh, hoặc vào tab 6 dựng xương kèm mesh ma-nơ-canh.');
        return r.skin.skinnedMeshes ? tRes('PASS', `${r.skin.skinnedMeshes}/${sc.meshes.length} mesh có skin`, 'mesh đã có weight', '')
          : tRes('FAIL', 'mesh chưa gắn da', sc.meshes.length + ' mesh chưa có weight', 'Vào tab 7 bấm “Gắn da” (bone heat).'); } },
    { id: 't_skin_unweighted', label: 'Đỉnh chưa gắn da', kinds: ['both'],
      run(sc) { if (!hasRIG) return tRes('WARN', 'không đo được', 'thiếu module RIG', '');
        let r; try { r = RIG.weightStats(sc); } catch (e) { return tRes('WARN', 'không đo được', e.message, ''); }
        if (!r.verts) return tRes('WARN', 'không có đỉnh', 'không có đỉnh mesh để đo', '');
        const pct = r.unweighted / r.verts * 100;
        if (pct > 5) return tRes('FAIL', `${pct.toFixed(1)}% đỉnh chưa gắn`, `${r.unweighted}/${r.verts} đỉnh chưa gắn da`, 'Vào tab 7 bấm “Gắn da” lại hoặc dùng cọ vẽ weight.');
        if (r.unweighted > 0) return tRes('WARN', `${r.unweighted} đỉnh chưa gắn`, `${r.unweighted}/${r.verts} đỉnh chưa gắn da`, 'Vào tab 7 dùng cọ vẽ weight dặm các đỉnh còn thiếu.');
        return tRes('PASS', '0 đỉnh chưa gắn', r.verts + ' đỉnh đều đã gắn da', ''); } },
    { id: 't_skin_sum', label: 'Tổng weight mỗi đỉnh = 1', kinds: ['both'],
      run(sc) { if (!hasRIG) return tRes('WARN', 'không đo được', 'thiếu module RIG', '');
        let r; try { r = RIG.weightStats(sc); } catch (e) { return tRes('WARN', 'không đo được', e.message, ''); }
        if (!r.verts) return tRes('WARN', 'không có đỉnh', 'không có đỉnh mesh để đo', '');
        if (r.sumErr > 0.05) return tRes('FAIL', 'lệch ' + r.sumErr.toFixed(3), 'tổng weight lệch tối đa ' + r.sumErr.toFixed(3), 'Vào tab 7 bấm “Chuẩn hoá weight”.');
        if (r.sumErr > 0.01) return tRes('WARN', 'lệch ' + r.sumErr.toFixed(3), 'tổng weight lệch tối đa ' + r.sumErr.toFixed(3), 'Vào tab 7 bấm “Chuẩn hoá weight”.');
        return tRes('PASS', 'lệch ' + r.sumErr.toFixed(4), 'tổng weight lệch tối đa ' + r.sumErr.toFixed(4), ''); } },
    { id: 't_skin_maxinf', label: 'Mỗi đỉnh tối đa 4 xương', kinds: ['both'],
      run(sc) { if (!hasRIG) return tRes('WARN', 'không đo được', 'thiếu module RIG', '');
        let r; try { r = RIG.weightStats(sc); } catch (e) { return tRes('WARN', 'không đo được', e.message, ''); }
        return r.maxInf > 4 ? tRes('FAIL', 'tối đa ' + r.maxInf + ' xương/đỉnh', 'có đỉnh chịu ' + r.maxInf + ' xương', 'Vào tab 7 gắn lại da với “tối đa 4 xương/đỉnh”.')
          : tRes('PASS', `tối đa ${r.maxInf} xương/đỉnh`, `trung bình ${r.avgInf.toFixed(2)} xương/đỉnh`, ''); } },
    { id: 't_ibm', label: 'Ma trận bind (IBM) đủ', kinds: ['both'],
      run(sc) { if (!sc.joints.length) return tRes('FAIL', 'không có xương', 'rig không có xương', 'Vào tab 6 dựng xương.');
        if (!sc.ibm || sc.ibm.length !== sc.joints.length) return tRes(sc.meshes.length ? 'FAIL' : 'WARN', 'thiếu IBM', sc.ibm ? `chỉ ${sc.ibm.length}/${sc.joints.length} ma trận bind` : 'thiếu ma trận bind', 'Nhập lại file gốc.');
        for (let k = 0; k < sc.ibm.length; k++) { const m = sc.ibm[k];
          if (!m || m.length !== 16 || !Array.from(m).every(Number.isFinite)) return tRes('FAIL', 'IBM hỏng', 'ma trận bind của xương ' + sc.nodes[sc.joints[k]].name + ' hỏng', 'Nhập lại file gốc.', sc.nodes[sc.joints[k]].name); }
        return tRes('PASS', `${sc.ibm.length}/${sc.joints.length} IBM`, 'ma trận bind hợp lệ', ''); } },
    /* ---- riêng Mixamo ---- */
    { id: 'm_names', label: 'Tên xương Mixamo (mixamorig:*)', kinds: ['mixamo'],
      run(sc) { const names = jnames(sc); const withPre = names.filter(n => n.indexOf('mixamorig:') === 0).length;
        if (withPre === names.length) return tRes('PASS', `${withPre}/${names.length} xương có tiền tố`, 'mọi xương đều có tiền tố mixamorig:', '');
        if (withPre === 0) return tRes('FAIL', 'không có tiền tố mixamorig:', 'không xương nào có tiền tố mixamorig:', 'Đổi tên xương theo chuẩn Mixamo (thêm tiền tố mixamorig:) hoặc chọn loại rig Tripo.');
        return tRes('WARN', `${withPre}/${names.length} xương có tiền tố`, 'một số xương thiếu tiền tố mixamorig:', 'Đổi tên các xương còn thiếu cho đủ tiền tố mixamorig:.'); } },
    { id: 'm_count', label: 'Số khớp theo chuẩn Mixamo (21 / 33 / 41 / 65)', kinds: ['mixamo'],
      run(sc) { const n = sc.joints.length; const std = [21, 33, 41, 65];
        let best = std[0], bd = 1e9; for (const s of std) if (Math.abs(n - s) < bd) { bd = Math.abs(n - s); best = s; }
        const label = best === 21 ? 'Mixamo tối giản (không ngón tay)' : best === 33 ? 'Mixamo chuẩn' : best === 41 ? 'Mixamo có ngón tay (trỏ + cái)' : 'Mixamo đầy đủ (có ngón tay)';
        if (bd <= 3) return tRes('PASS', `${n} khớp — chuẩn ${best}`, `khớp chuẩn Mixamo ${best} (${label})`, '');
        if (bd <= 6) return tRes('WARN', `${n} khớp — gần chuẩn ${best}`, `gần chuẩn Mixamo ${best} (lệch ${bd} khớp)`, 'Kiểm tra cây xương xem thừa/thiếu khớp nào so với chuẩn Mixamo.');
        return tRes('FAIL', `${n} khớp — không khớp chuẩn nào`, `không khớp chuẩn Mixamo 21/33/41/65 (gần nhất ${best}, lệch ${bd} khớp)`, 'Kiểm tra lại file gốc — có thể rig không phải Mixamo, hoặc bị mất/thừa xương.'); } },
    { id: 'm_spine', label: 'Chuỗi Hips → Spine → Chest → Neck → Head', kinds: ['mixamo'],
      run(sc) { const roles = hasSK ? SK.roles(sc) : {};
        const links = [['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck']];
        const bad = links.filter(([c, a]) => chainHasRole(sc, roles, c, a) === false);
        if (bad.length) return tRes('FAIL', 'chuỗi đứt', 'chuỗi cột sống đứt ở: ' + bad.map(([c]) => c).join(', '), 'Vào tab 6 kiểm tra cha của từng xương cột sống.', roleCanon(bad[0][0]));
        if (links.some(([c, a]) => chainHasRole(sc, roles, c, a) == null)) return tRes('WARN', 'thiếu vai trò', 'thiếu vai trò nên chưa đo hết chuỗi', 'Sửa xong mục vai trò rồi chạy lại bộ test.', roleCanon(links.find(([c, a]) => chainHasRole(sc, roles, c, a) == null)[0]));
        return tRes('PASS', 'chuỗi liền nhau', 'Hips → Spine → Chest → Neck → Head liền nhau', ''); } },
    { id: 'm_arms', label: 'Chuỗi tay Mixamo (vai – cánh tay – cẳng tay – bàn tay)', kinds: ['mixamo'],
      run(sc) { const roles = hasSK ? SK.roles(sc) : {};
        const links = [['shoulder_L', 'spine'], ['upperarm_L', 'shoulder_L'], ['lowerarm_L', 'upperarm_L'], ['hand_L', 'lowerarm_L'],
          ['shoulder_R', 'spine'], ['upperarm_R', 'shoulder_R'], ['lowerarm_R', 'upperarm_R'], ['hand_R', 'lowerarm_R']];
        const bad = links.filter(([c, a]) => chainHasRole(sc, roles, c, a) === false);
        if (bad.length) return tRes('FAIL', 'chuỗi tay đứt', 'chuỗi tay đứt ở: ' + bad.map(([c]) => c).join(', '), 'Vào tab 6 kiểm tra cha của xương tay.', roleCanon(bad[0][0]));
        if (links.some(([c, a]) => chainHasRole(sc, roles, c, a) == null)) return tRes('WARN', 'thiếu vai trò tay', 'thiếu vai trò nên chưa đo hết chuỗi tay', 'Sửa xong mục vai trò rồi chạy lại bộ test.', roleCanon(links.find(([c, a]) => chainHasRole(sc, roles, c, a) == null)[0]));
        return tRes('PASS', '2 chuỗi tay liền nhau', 'vai – cánh tay – cẳng tay – bàn tay đủ 2 bên', ''); } },
    { id: 'm_legs', label: 'Chuỗi chân Mixamo (hông – đùi – cẳng chân – bàn chân – ngón chân)', kinds: ['mixamo'],
      run(sc) { const roles = hasSK ? SK.roles(sc) : {};
        const links = [['upperleg_L', 'hips'], ['lowerleg_L', 'upperleg_L'], ['foot_L', 'lowerleg_L'], ['toe_L', 'foot_L'],
          ['upperleg_R', 'hips'], ['lowerleg_R', 'upperleg_R'], ['foot_R', 'lowerleg_R'], ['toe_R', 'foot_R']];
        const bad = links.filter(([c, a]) => chainHasRole(sc, roles, c, a) === false);
        if (bad.length) return tRes('FAIL', 'chuỗi chân đứt', 'chuỗi chân đứt ở: ' + bad.map(([c]) => c).join(', '), 'Vào tab 6 kiểm tra cha của xương chân.', roleCanon(bad[0][0]));
        if (links.some(([c, a]) => chainHasRole(sc, roles, c, a) == null)) return tRes('WARN', 'thiếu vai trò chân', 'thiếu vai trò nên chưa đo hết chuỗi chân (ngón chân có thể không có)', 'Sửa xong mục vai trò rồi chạy lại bộ test.', roleCanon(links.find(([c, a]) => chainHasRole(sc, roles, c, a) == null)[0]));
        return tRes('PASS', '2 chuỗi chân liền nhau', 'hông – đùi – cẳng chân – bàn chân – ngón chân đủ 2 bên', ''); } },
    { id: 'm_fingers', label: 'Ngón tay Mixamo (có / không có)', kinds: ['mixamo'],
      run(sc) { const f = fingerJoints(sc);
        const bySide = { L: f.filter(j => /left/i.test(sc.nodes[j].name)).length, R: f.filter(j => /right/i.test(sc.nodes[j].name)).length };
        if (f.length >= 15) return tRes('PASS', f.length + ' xương ngón tay', `đủ ngón tay (trái ${bySide.L}, phải ${bySide.R})`, '');
        if (f.length > 0) return tRes('WARN', f.length + ' xương ngón tay (chưa đủ)', `chỉ có ${f.length} xương ngón tay (trái ${bySide.L}, phải ${bySide.R}) — tay sẽ cứng khi nắm`, 'Muốn đủ ngón: rig lại với ngón tay đầy đủ (5 ngón × 3 đốt mỗi bên) trong phần mềm 3D.');
        return tRes('WARN', 'không có ngón tay', 'rig Mixamo không có xương ngón tay — bàn tay sẽ cứng', 'Muốn có ngón tay: rig lại với ngón tay trong phần mềm 3D, hoặc chấp nhận tay cứng.'); } },
    { id: 'm_rootmotion', label: 'Root motion (Hips dịch chuyển theo clip)', kinds: ['mixamo'],
      run(sc) { const rm = rootMotion(sc);
        if (!rm.clips) return tRes('WARN', 'chưa có clip', rm.detail, 'Giải video ở tab 3 hoặc mở clip mẫu để kiểm root motion.', 'Hips');
        if (rm.maxM > 0.005) return tRes('PASS', rm.detail, 'clip có root motion', '');
        return tRes('WARN', 'không có root motion', rm.detail + ' — nhân vật đứng yên tại chỗ trong mọi clip', 'Nếu clip cần di chuyển (đi/chạy) mà Hips không dịch chuyển thì kiểm tra lại track Hips trong file gốc.', 'Hips'); } },
    { id: 'm_rest', label: 'Tư thế nghỉ Mixamo (T-pose / A-pose)', kinds: ['mixamo'],
      run(sc) { const a = armAngle(sc);
        if (!a) return tRes('WARN', 'không đo được góc tay', 'thiếu vai hoặc bàn tay nên không đo được tư thế nghỉ', 'Sửa xong mục vai trò rồi chạy lại bộ test.');
        if (a.kind === 'T' || a.kind === 'A') return tRes('PASS', `${a.kind}-pose (${a.deg}°)`, `góc tay trung bình ${a.deg}° (trái ${a.left}° / phải ${a.right}°)`, '');
        return tRes('WARN', `tay buông xuôi (${a.deg}°)`, `góc tay trung bình ${a.deg}° — không phải T/A`, 'Xoay tay về T-pose (0° hạ) hoặc A-pose (~45°) trong phần mềm 3D rồi nhập lại.'); } },
    /* ---- riêng Tripo ---- */
    { id: 'tr_names', label: 'Tên xương kiểu Tripo (không tiền tố mixamorig:)', kinds: ['tripo'],
      run(sc) { const names = jnames(sc); const withPre = names.filter(n => n.indexOf('mixamorig:') === 0).length;
        if (withPre === 0) return tRes('PASS', 'tên kiểu Tripo', 'mọi xương đều không có tiền tố mixamorig:', '');
        const hasArmature = sc.nodes.some(n => n.name === 'Armature' && n.parent == null);
        if (hasArmature) return tRes('WARN', 'tên vẫn dùng mixamorig:', `${withPre}/${names.length} xương còn tiền tố mixamorig: (file Tripo xuất qua Mixamo)`, 'Khi chuyển sang tên Tripo thuần: bỏ tiền tố mixamorig:, giữ nút Armature làm gốc.');
        return tRes('FAIL', 'tên không phải kiểu Tripo', withPre + '/' + names.length + ' xương có tiền tố mixamorig:', 'Đổi tên xương sang kiểu Tripo (bỏ tiền tố mixamorig:) hoặc chọn loại rig Mixamo.'); } },
    { id: 'tr_structure', label: 'Cấu trúc Tripo (nút Armature + số khớp)', kinds: ['tripo'],
      run(sc) { const hasArmature = sc.nodes.some(n => n.name === 'Armature' && n.parent == null);
        const n = sc.joints.length, fingers = fingerJoints(sc).length;
        const notes = [];
        if (!hasArmature) notes.push('không có nút Armature làm gốc');
        if (n < 21 || n > 33) notes.push(`${n} khớp (Tripo thường 21–33 khớp)`);
        if (fingers > 0) notes.push(`có ${fingers} xương ngón tay (Tripo chuẩn không có ngón tay)`);
        if (!notes.length) return tRes('PASS', `Armature + ${n} khớp, không ngón tay`, 'đúng cấu trúc Tripo trong trang', '');
        return tRes('WARN', notes.join('; '), 'cấu trúc khác Tripo chuẩn: ' + notes.join('; '), 'Rig Tripo chuẩn: nút Armature làm gốc, 21–33 khớp, không có xương ngón tay.'); } },
    { id: 'tr_roles', label: 'Khớp thừa / thiếu so với 23 vai trò', kinds: ['tripo'],
      run(sc) { const m = semanticMapping(sc);
        const mappedNames = new Set(m.matched.map(x => x.bone));
        const extra = jnames(sc).filter(nm => !mappedNames.has(nm) && !/(_end|end$|top_end)/i.test(nm) && !/thumb|index|middle|ring|pinky|finger/i.test(nm));
        const ends = endJoints(sc).length;
        if (!m.missing.length && !extra.length) return tRes('PASS', 'đủ vai trò, không thừa khớp', m.summary, '');
        if (m.missing.length) { const coreMiss = m.missing.filter(x => x.sk === 'root' || CORE_SK.includes(x.sk));
          return tRes(coreMiss.length ? 'FAIL' : 'WARN', `${m.matchedCount}/23 vai trò` + (extra.length ? ` · thừa ${extra.length} khớp` : ''), m.summary + (extra.length ? ` · khớp thừa (không thuộc 23 vai trò): ${extra.slice(0, 5).join(', ')}` : ''), 'Vào tab 9 sửa định nghĩa vai trò, hoặc vào tab 6 thêm xương còn thiếu.',
            coreMiss.length ? roleCanon(coreMiss[0].sk) : roleCanon(m.missing[0].sk)); }
        return tRes('WARN', `thừa ${extra.length} khớp (+ ${ends} khớp End)`, `khớp thừa không thuộc 23 vai trò: ${extra.slice(0, 5).join(', ')}`, 'Khớp End/toe là bình thường — chỉ cần chắc chúng không phải xương thừa vô dụng.'); } },
    { id: 'tr_skin', label: 'Skin binding Tripo', kinds: ['tripo'],
      run(sc) { if (!sc.meshes.length) return tRes('WARN', 'không có mesh', 'rig chỉ có xương, không có mesh', 'Nhập file Tripo có mesh để kiểm skin.');
        if (!hasRIG) return tRes('WARN', 'không đo được', 'thiếu module RIG', '');
        let r; try { r = RIG.weightStats(sc); } catch (e) { return tRes('WARN', 'không đo được', e.message, ''); }
        if (!r.verts || r.unweighted >= r.verts) return tRes('FAIL', 'mesh chưa gắn da', 'mesh Tripo chưa có weight', 'Gắn da lại cho mesh Tripo (tab 7, bone heat).');
        if (r.maxInf > 4) return tRes('FAIL', 'đỉnh chịu quá 4 xương', `có đỉnh chịu ${r.maxInf} xương`, 'Gắn lại da với “tối đa 4 xương/đỉnh”.');
        if (r.sumErr > 0.05) return tRes('FAIL', 'tổng weight lệch ' + r.sumErr.toFixed(3), 'tổng weight lệch tối đa ' + r.sumErr.toFixed(3), 'Vào tab 7 bấm “Chuẩn hoá weight”.');
        if (r.unweighted > 0 || r.sumErr > 0.01) return tRes('WARN', `${r.unweighted} đỉnh chưa gắn, lệch ${r.sumErr.toFixed(3)}`, `${r.unweighted}/${r.verts} đỉnh chưa gắn da; tổng weight lệch ${r.sumErr.toFixed(3)}`, 'Vào tab 7 dặm weight / chuẩn hoá weight.');
        return tRes('PASS', `${r.verts} đỉnh đã gắn da`, 'skin binding Tripo tốt', ''); } },
    { id: 'tr_rest', label: 'Tư thế nghỉ Tripo', kinds: ['tripo'],
      run(sc) { const a = armAngle(sc);
        if (!a) return tRes('WARN', 'không đo được góc tay', 'thiếu vai hoặc bàn tay nên không đo được tư thế nghỉ', 'Sửa xong mục vai trò rồi chạy lại bộ test.');
        if (a.kind === 'T' || a.kind === 'A') return tRes('PASS', `${a.kind}-pose (${a.deg}°)`, `góc tay trung bình ${a.deg}° (trái ${a.left}° / phải ${a.right}°)`, '');
        return tRes('WARN', `tay buông xuôi (${a.deg}°)`, `góc tay trung bình ${a.deg}° — không phải T/A`, 'Xoay tay về T/A-pose trong phần mềm 3D rồi nhập lại.'); } },
  ];
  function addRigTest(def) {
    if (!def || !def.id || !def.label || typeof def.run !== 'function') throw new Error('addRigTest cần {id, label, run}');
    if (RIGTESTS.some(c => c.id === def.id)) throw new Error('Đã có mục test id "' + def.id + '"');
    RIGTESTS.push({ id: def.id, label: def.label, kinds: Array.isArray(def.kinds) && def.kinds.length ? def.kinds : ['both'], run: def.run });
    return RIGTESTS.length;
  }
  function runRigTests(sc, typeOverride) {
    if (!sc) throw new Error('Chưa có rig để chạy bộ test (sc null)');
    const type = typeOverride && typeOverride !== 'auto' ? typeOverride : detectRigType(sc);
    const list = RIGTESTS.filter(t => t.kinds.includes('both') || t.kinds.includes(type));
    const results = list.map(t => {
      try { const r = t.run(sc) || {};
        return { id: t.id, label: t.label, kinds: t.kinds,
          status: ['PASS', 'WARN', 'FAIL'].includes(r.status) ? r.status : 'WARN',
          value: String(r.value || ''), detail: String(r.detail || ''), fix: String(r.fix || ''), joint: r.joint || null }; }
      catch (e) { return { id: t.id, label: t.label, kinds: t.kinds, status: 'WARN', value: 'không đo được', detail: e.message, fix: 'Chạy lại bộ test.', joint: null }; }
    });
    const pass = results.filter(r => r.status === 'PASS').length, warn = results.filter(r => r.status === 'WARN').length, fail = results.filter(r => r.status === 'FAIL').length;
    const score = results.length ? Math.round(100 * (pass + warn * 0.5) / results.length) : 0;
    state.testRun = { sc, type, results, pass, warn, fail, score, at: Date.now() };
    state.reviewConfirmed = false;
    return state.testRun;
  }
  function getTestRun() { return state.testRun; }
  /* Bảng đối chiếu vai trò Tripo ↔ Mixamo + độ phủ từng loại. */
  function compareCoverage(scMixamo, scTripo) {
    const mA = scMixamo ? semanticMapping(scMixamo) : null;
    const mB = scTripo ? semanticMapping(scTripo) : null;
    const boneOf = m => { const o = {}; if (m) for (const x of m.matched) o[x.id] = x.bone; return o; };
    const aBones = boneOf(mA), bBones = boneOf(mB);
    const rows = ROLE23.map(r => { const a = aBones[r.id] || null, b = bBones[r.id] || null;
      return { id: r.id, label: r.label, vi: r.vi, mixamo: a, tripo: b,
        status: a && b ? 'both' : a ? 'mixamo-only' : b ? 'tripo-only' : 'neither' }; });
    const onlyMixamo = rows.filter(r => r.status === 'mixamo-only').map(r => r.label);
    const onlyTripo = rows.filter(r => r.status === 'tripo-only').map(r => r.label);
    const neither = rows.filter(r => r.status === 'neither').map(r => r.label);
    return { rows, onlyMixamo, onlyTripo, neither,
      coverage: { mixamo: mA ? `${mA.matchedCount}/23` : '—', tripo: mB ? `${mB.matchedCount}/23` : '—' },
      mixamoCount: mA ? mA.matchedCount : 0, tripoCount: mB ? mB.matchedCount : 0 };
  }
  /* Gợi ý map tên xương khi chuyển Tripo ↔ Mixamo (theo tên chuẩn CANON). */
  function nameMapSuggestions() {
    if (!hasSK) return [];
    return SK.CANON.map(([canon]) => ({ role: canon, mixamo: 'mixamorig:' + canon, tripo: canon,
      note: canon === 'Hips' ? 'Tripo giữ nút Armature làm gốc, Hips là con của Armature.' : '' }));
  }

  /* ================= TỰ KIỂM (cho đội test / chạy node) ================= */
  function selfCheck() {
    const out = { presets: {}, broken: null, rigtests: {} };
    if (hasSK) for (const p of ['mixamo', 'tripo', 'unreal', 'bvh']) {
      try { const sc = SK.buildSkeleton(p, 1.78, true); createCandidate(sc); const r = check(sc, {});
        out.presets[p] = { pass: r.ok, review: r.review, counts: r.counts,
          type: detectRigType(sc) }; }
      catch (e) { out.presets[p] = { error: e.message }; }
    }
    try {
      const sc = SK.buildSkeleton('mixamo', 1.78, true);
      const handL = sc.nodes.findIndex(n => n.name === 'mixamorig:LeftHand');
      if (handL >= 0) sc.nodes[handL].name = 'mixamorig:LeftHandX';
      sc.nodes[sc.joints[3]].name = sc.nodes[sc.joints[2]].name;
      for (const m of sc.meshes) m.wgt = new Float32Array(m.wgt.length);
      createCandidate(sc); const r = check(sc, {});
      const g = gate('glb'), gBvh = gate('bvh');
      out.broken = { pass: r.ok, review: r.review, counts: r.counts,
        gateGlbOk: g.ok, gateBvhOk: gBvh.ok, gateGlbBlocking: g.blocking.map(f => f.checkId + ':' + f.severity) };
      const tr = runRigTests(sc, 'mixamo');
      out.broken.rigtest = { type: tr.type, score: tr.score, pass: tr.pass, warn: tr.warn, fail: tr.fail,
        fails: tr.results.filter(x => x.status === 'FAIL').map(x => x.id) };
      resetGate();
    } catch (e) { out.broken = { error: e.message }; }
    if (hasSK) for (const p of ['mixamo', 'tripo']) {
      try { const sc = SK.buildSkeleton(p, 1.78, true); const tr = runRigTests(sc);
        out.rigtests[p] = { type: tr.type, score: tr.score, pass: tr.pass, warn: tr.warn, fail: tr.fail,
          fails: tr.results.filter(x => x.status === 'FAIL').map(x => x.id),
          warns: tr.results.filter(x => x.status === 'WARN').map(x => x.id) }; }
      catch (e) { out.rigtests[p] = { error: e.message }; }
    }
    resetGate();
    return out;
  }

  try { const a = A(); if (a && a.S && Array.isArray(a.S.onTarget)) a.S.onTarget.push(() => resetGate()); } catch (e) { /* chưa có BVHAPP: UI sẽ gọi resetGate() */ }

  const api = { CHECKS, RIGTESTS, ROLE23, UNKNOWN_ROLE_COUNT, CORE_SK, AUX_SK, PROFILES, SAMPLE_CONFIDENCE,
    SEV_VI, SKIN_CHECK_IDS, TEST_SKIN_IDS, semanticMapping, report, treeRows, detectAnatomy,
    createCandidate, getCandidate, qualityState, check, resetGate, mappingCoverage, workflowStatus,
    gate, guard, confirmReview, setBlockedHandler, getState, installGate, EXPORT_BUTTONS,
    detectRigType, RIG_TYPE_VI, armAngle, rootMotion, runRigTests, getTestRun, addCheck, addRigTest,
    compareCoverage, nameMapSuggestions, selfCheck };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.RIGCHECK = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RIGCHECK;
