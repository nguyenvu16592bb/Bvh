"use strict";
/* ===================================================================================
   285_rig_assistant.js — Đội 3: AI AUTO RIGGING ASSISTANT (CASCADEUR AI STUDIO §6)
   MASTER SPEC §6 — phần MỚI: Skeleton Detection + Rig Assistant + Rig Quality
   Analysis + CỬA DUYỆT BẮT BUỘC propose → preview → approve → apply.
   • AI THẬT: CHƯA KẾT NỐI (user đã quyết không tạo key). Mọi "AI" ở đây =
     đo lường thật trên skeleton/mesh hiện có + đề xuất procedural có căn cứ
     đo, ghi rõ `via: 'procedural'`, `ai: 'NOT CONNECTED'`. Phần nào chưa đo
     được ghi 'chưa đo được', KHÔNG bịa số.
   • DÙNG LẠI, KHÔNG VIẾT LẠI ENGINE:
     - SK (02_skel): roles / worldRest / height / buildSkeleton.
     - RIGCHECK (34): report / semanticMapping / detectAnatomy / runRigTests.
     - SKELAI (56): detectAnatomy (mesh) / measurePlacement (tay–thân, trục chân).
     - ACCURIG (96): analyzeCharacter + ROM người thật (MCP 90°/PIP 100°/DIP 80°).
     - IK/FK v9 (70–93): IKPOLE (88, pole vector), CTRLBONES (86, control rig),
       IKFKBLEND (70, IK/FK blend), FOOTLOCK (90), CONSTRAINTS (92, limits/ROM).
     - RigClaude 730 luật (bộ đóng băng 718 + 12 luật IK): chỉ dùng làm nền đối
       chiếu — mỗi phát hiện quality ghi rõ luật áp dụng (GEN_R_* rig/skin,
       GEN_K_* retarget, GEN_S_* cấu trúc, GEN_3A_* retarget check); luật nào
       không áp dụng được thì ghi null, không bịa mã luật.
   • CỬA DUYỆT (P0): AI chỉ ĐỀ XUẤT + hiển thị preview (before/after từng bone).
     User DUYỆT TỪNG NHÓM thay đổi trước khi áp dụng. apply() BỊ CHẶN khi còn
     nhóm chưa duyệt (trả {ok:false, blocked:[...]} + ghi log). Mọi thay đổi
     áp lên BẢN SAO/version mới của scene (tên + '_rigassist_vN'), bản gốc
     nguyên vẹn. Có Undo (khôi phục đúng scene gốc đã đưa vào).
   • KHÔNG chạm DOM. Giao diện ở src/286_ui_rig_assistant.js. Chạy được trên
     Node (selfCheck) — module thiếu thì check cần nó trả SKIP có lý do.
   =================================================================================== */
const RIGASSIST = (() => {
  const VERSION = '1.0.0';
  const AI_STATUS = 'NOT CONNECTED';
  const VIA = 'procedural';

  const hasM = () => typeof M !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const hasRIG = () => typeof RIG !== 'undefined';
  const hasRC = () => typeof RIGCHECK !== 'undefined';
  const hasSKELAI = () => typeof SKELAI !== 'undefined';
  const hasACCURIG = () => typeof ACCURIG !== 'undefined';
  const hasCTRL = () => typeof CTRLBONES !== 'undefined';
  const hasPOLE = () => typeof IKPOLE !== 'undefined';
  const hasIKFK = () => typeof IKFKBLEND !== 'undefined';
  const hasFOOT = () => typeof FOOTLOCK !== 'undefined';
  const hasCON = () => typeof CONSTRAINTS !== 'undefined';

  const r1 = v => Math.round(v * 10) / 10;
  const r3 = v => Math.round(v * 1000) / 1000;
  const mm = v => +(v * 1000).toFixed(1);
  const nowIso = () => new Date().toISOString();
  let planSeq = 0;

  const V3 = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    scl: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    len: a => Math.hypot(a[0], a[1], a[2]),
    dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    angleDeg: (a, b) => { const la = V3.len(a), lb = V3.len(b); if (!la || !lb) return null;
      const c = Math.max(-1, Math.min(1, V3.dot(a, b) / (la * lb))); return Math.acos(c) * 180 / Math.PI; },
  };

  /* ============ trạng thái module: stack hoàn tác + plan cuối ============ */
  const state = { undoStack: [], lastPlan: null, lastResult: null };

  /* ================= 15 BỘ PHẬN NHẬN DẠNG (§6a) =================
     Mỗi bộ phận: vai trò SK tương ứng (trái/phải) + bằng chứng mesh (khi có).
     Confidence suy từ ĐO THẬT, không copy số mẫu. Xương là căn cứ chính
     (đủ vai trò → 80, 1 bên → 45, không bên nào → 0); mesh chỉ xác nhận
     (rõ ≥70 → nâng 90) hoặc gợi ý khi thiếu xương — không kéo điểm xương
     xuống. Ngón tay: đếm xương ngón thật; có vai trò tay nhưng 0 xương
     ngón → 3 (quy ước RIGCHECK: 'hands have too little geometry for palm
     and finger chains'); ngón chân theo vai trò toe_L/toe_R. */
  const PARTS = [
    { id: 'head', vi: 'Đầu', roles: ['head'], meshKey: null },
    { id: 'neck', vi: 'Cổ', roles: ['neck'], meshKey: null },
    { id: 'shoulders', vi: 'Vai', roles: ['shoulder_L', 'shoulder_R'], meshKey: 'Shoulders' },
    { id: 'arms', vi: 'Cánh tay', roles: ['upperarm_L', 'upperarm_R'], meshKey: 'Arms' },
    { id: 'elbows', vi: 'Khuỷu tay', roles: ['lowerarm_L', 'lowerarm_R'], meshKey: 'Elbows' },
    { id: 'wrists', vi: 'Cổ tay', roles: ['hand_L', 'hand_R'], meshKey: 'Wrists' },
    { id: 'hands', vi: 'Bàn tay', roles: ['hand_L', 'hand_R'], meshKey: 'Hands' },
    { id: 'fingers', vi: 'Ngón tay', roles: [], meshKey: 'Fingers' },
    { id: 'spine', vi: 'Cột sống', roles: ['spine', 'chest'], meshKey: 'Spine' },
    { id: 'hips', vi: 'Hông', roles: ['hips'], meshKey: 'Pelvis' },
    { id: 'legs', vi: 'Chân', roles: ['upperleg_L', 'upperleg_R'], meshKey: 'Legs' },
    { id: 'knees', vi: 'Đầu gối', roles: ['lowerleg_L', 'lowerleg_R'], meshKey: 'Knees' },
    { id: 'ankles', vi: 'Cổ chân', roles: ['foot_L', 'foot_R'], meshKey: 'Ankles' },
    { id: 'feet', vi: 'Bàn chân', roles: ['foot_L', 'foot_R'], meshKey: 'Feet' },
    { id: 'toes', vi: 'Ngón chân', roles: ['toe_L', 'toe_R'], meshKey: 'Toes' },
  ];
  const FINGER_RE = /thumb|index|middle|ring|pinky|finger/i;
  const fingerJoints = sc => (sc.joints || []).filter(j => FINGER_RE.test(sc.nodes[j].name));

  /* Bằng chứng mesh (khi có module đo mesh): hợp nhất SKELAI + RIGCHECK.
     Trả {conf: {PartId: 0..100}, source: 'skelai'|'rigcheck'|null, notes: []}. */
  function meshEvidence(sc) {
    const out = { conf: {}, source: null, notes: [] };
    if (!sc || !sc.meshes || !sc.meshes.length) { out.notes.push('chưa có mesh — chỉ nhận dạng trên skeleton'); return out; }
    if (hasSKELAI()) { try { const d = SKELAI.detectAnatomy(sc);
        if (d && d.confidence) { out.conf = d.confidence; out.source = 'skelai';
          if (d.notes) out.notes.push(...d.notes); return out; } } catch (e) { out.notes.push('SKELAI.detectAnatomy lỗi: ' + e.message); } }
    if (hasRC()) { try { const d = RIGCHECK.detectAnatomy(sc);
        if (d && d.confidence) { out.conf = d.confidence; out.source = 'rigcheck';
          if (d.notes) out.notes.push(...d.notes); return out; } } catch (e) { out.notes.push('RIGCHECK.detectAnatomy lỗi: ' + e.message); } }
    out.notes.push('có mesh nhưng không có module đo mesh (SKELAI/RIGCHECK chưa nạp) — chưa đo được bằng chứng mesh');
    return out;
  }

  /* (a) SKELETON DETECTION — nhận dạng 15 bộ phận trên skeleton + mesh hiện có. */
  /* Confidence suy từ ĐO THẬT, không copy số mẫu. Nguyên tắc (ghi trong báo
     cáo + hiện trong panel):
       - XƯƠNG LÀ CĂN CỨ CHÍNH (rigging cần xương thật): đủ vai trò → 80,
         1 bên → 45, không bên nào → 0.
       - MESH CHỈ XÁC NHẬN, KHÔNG KÉO XUỐNG: mesh rõ (≥70) → nâng lên 90;
         mesh mờ (<40, vd. áo dài che chân) → giữ nguyên điểm xương + ghi chú
         'mesh không rõ — tin xương'. Mesh không bao giờ biến bộ phận đủ xương
         thành 'partial'. Chỉ khi THIẾU XƯƠNG thì mesh mới gợi ý có hình học
         (≥70 → 50, 40–69 → 25) kèm ghi chú 'cần thêm xương'.
       - Ngón tay: đếm xương ngón thật; có vai trò tay nhưng 0 xương ngón → 3
         (quy ước RIGCHECK: 'hands have too little geometry for palm and
         finger chains'); mesh không tạo ra xương ngón nên không blend khi
         0 xương. Bàn tay mitten (0 xương ngón) → Hands tối đa 3. */
  function detect(sc) {
    if (!sc || !sc.nodes) return { ok: false, via: VIA, ai: AI_STATUS, missing: ['chưa có rig để nhận dạng'], parts: [], undetected: PARTS.map(p => p.id) };
    const roles = hasSK() ? SK.roles(sc) : {};
    const mesh = meshEvidence(sc);
    const fingers = fingerJoints(sc);
    const toes = (roles.toe_L != null ? 1 : 0) + (roles.toe_R != null ? 1 : 0);
    const meshConf = k => (k && mesh.conf[k] != null && Number.isFinite(mesh.conf[k])) ? mesh.conf[k] : null;
    const parts = [];
    for (const p of PARTS) {
      const bones = [];
      for (const r of p.roles) if (roles[r] != null) bones.push(sc.nodes[roles[r]].name);
      let conf = 0, basis = 'skeleton', note = '';
      const mc = meshConf(p.meshKey);
      if (p.id === 'fingers') {
        if (fingers.length >= 10) { conf = Math.min(95, Math.round(fingers.length / 15 * 100)); note = fingers.length + ' xương ngón đo được'; }
        else if (fingers.length > 0) { conf = Math.round(fingers.length / 15 * 100); note = 'chỉ ' + fingers.length + ' xương ngón đo được (thiếu so với 15 đốt chuẩn 5 ngón × 3)'; }
        else if (roles.hand_L != null || roles.hand_R != null) { conf = 3; note = 'hands have too little geometry for palm and finger chains (có bàn tay, không có xương ngón)'; }
        else { conf = 0; note = 'không nhận dạng được — không có xương ngón, không có bàn tay'; }
        if (fingers.length > 0 && mc != null) { basis = 'skeleton+mesh'; if (mc >= 70) conf = Math.min(95, conf + 10); else if (mc < 40) note += ' · mesh không rõ ngón (bàn tay mitten trên mesh) — tin xương'; }
      } else if (p.id === 'toes') {
        conf = toes === 2 ? 90 : toes === 1 ? 45 : 0;
        note = toes === 2 ? 'đủ 2 ngón chân (trái + phải)' : toes === 1 ? 'chỉ 1 bên có ngón chân' : 'không nhận dạng được — không có xương ngón chân';
        if (mc != null) { basis = 'skeleton+mesh'; if (toes === 2 && mc >= 70) conf = 95; }
      } else if (p.id === 'head') {
        conf = roles.head != null ? 85 : 0;
        note = roles.head != null ? 'xương ' + sc.nodes[roles.head].name : 'không nhận dạng được — không có xương đầu';
        if (hasRIG() && sc.meshes && sc.meshes.length) { try { const an = RIG.analyze(sc);
            if (an && an.info && an.info.headH) { if (conf) conf = 90; basis = 'skeleton+mesh'; note += ' · chiều cao đầu đo trên mesh ' + r3(an.info.headH) + ' m'; } } catch (e) { /* giữ nguyên skeleton-only */ } }
      } else {
        const n = p.roles.length, hit = bones.length;
        if (n === 1) conf = hit ? 80 : 0;
        else if (n === 2) conf = hit === 2 ? 80 : hit === 1 ? 45 : 0;
        if (mc != null) {
          basis = 'skeleton+mesh';
          if (conf >= 80 && mc >= 70) conf = 90;
          else if (conf >= 80 && mc < 40) note = (hit ? 'xương: ' + bones.join(', ') : '') + ' · mesh không rõ bộ phận này (vd. áo dài che chân) — tin xương';
          else if (conf === 0 && mc >= 70) { conf = 50; note = 'có hình học trên mesh nhưng thiếu xương — cần thêm xương cho bộ phận này'; }
          else if (conf === 0 && mc >= 40) { conf = 25; note = 'hình học mesh mờ, thiếu xương — cần thêm xương'; }
        }
        if (!note) note = hit ? 'xương: ' + bones.join(', ') : 'không nhận dạng được — không khớp vai trò ' + p.roles.join(' / ');
        if (p.id === 'hands' && fingers.length === 0 && hit) { conf = Math.min(conf, 3); note = 'có bàn tay nhưng 0 xương ngón — bàn tay mitten, chưa đo được lòng/ngón tay'; }
      }
      parts.push({ id: p.id, vi: p.vi, status: conf >= 70 ? 'found' : conf > 0 ? 'partial' : 'missing',
        confidence: conf, bones, basis, note });
    }
    const undetected = parts.filter(p => p.status === 'missing').map(p => p.id);
    const found = parts.filter(p => p.status === 'found').length;
    const detected = found >= 8 && parts.find(p => p.id === 'hips').status !== 'missing'
      && (parts.find(p => p.id === 'arms').status !== 'missing' || parts.find(p => p.id === 'legs').status !== 'missing');
    return { ok: true, via: VIA, ai: AI_STATUS, detected, foundCount: found, totalParts: PARTS.length,
      meshPresent: !!(sc.meshes && sc.meshes.length), skeletonPresent: (sc.joints || []).length > 0,
      bones: (sc.joints || []).length, parts, undetected,
      notes: [...mesh.notes, ...(undetected.length ? ['Không nhận dạng được: ' + undetected.join(', ') + ' — không bịa vị trí cho các bộ phận này.'] : [])],
      summary: found + '/' + PARTS.length + ' bộ phận nhận dạng được · ' + undetected.length + ' bộ phận không nhận dạng được' };
  }

  /* ================= ĐO CHUNG CHO PROPOSE / QUALITY ================= */
  /* Vị trí world từng nút — TỰ TÍNH an toàn (không dùng SK.worldRest trực
     tiếp): rig hỏng có cha trỏ sai/vòng lặp thì coi cha đó như gốc thay vì
     ném lỗi, để quality analysis vẫn đo được và báo FAIL thay vì crash. */
  function worldPos(sc) {
    if (hasM() && hasSK()) {
      try { const W = SK.worldRest(sc); return sc.nodes.map((_, i) => M.m4pos(W[i])); } catch (e) { /* rơi xuống bản tự tính */ }
      const out = [];
      for (let i = 0; i < sc.nodes.length; i++) {
        const chain = []; let c = i, guard = 0; const seen = new Set();
        while (c != null && c >= 0 && c < sc.nodes.length && !seen.has(c) && guard++ < 1000) {
          seen.add(c); chain.push(c); c = sc.nodes[c].parent; }
        let m = M.m4I();
        for (let k = chain.length - 1; k >= 0; k--) { const n = sc.nodes[chain[k]];
          m = M.m4mul(m, M.m4trs(n.t || [0, 0, 0], n.r || [0, 0, 0, 1], n.s || [1, 1, 1])); }
        out.push(M.m4pos(m));
      }
      return out;
    }
    return sc.nodes.map(n => n.t || [0, 0, 0]);
  }
  function jointChild(sc, j) {
    const js = new Set(sc.joints);
    return (sc.nodes[j].children || []).find(c => c != null && c >= 0 && c < sc.nodes.length && js.has(c)) ?? null;
  }
  function jointAncestor(sc, j) {
    const js = new Set(sc.joints);
    let p = sc.nodes[j] ? sc.nodes[j].parent : null, guard = 0;
    while (p != null && p >= 0 && p < sc.nodes.length && !js.has(p) && guard++ < 1000) p = sc.nodes[p].parent;
    return (p != null && p >= 0 && p < sc.nodes.length) ? p : null;
  }
  function boneLen(sc, P, j) { const c = jointChild(sc, j); return c == null ? null : V3.dist(P[j], P[c]); }
  function heightOf(sc) { if (hasSK()) { try { return SK.height(sc).h || null; } catch (e) { return null; } } return null; }

  /* Đặt lại vị trí world của 1 xương trên bản sao (giữ nguyên rotation/scale):
     local t mới = inv(world cha) * target. Cần M + SK.worldRest. */
  function setWorldPos(sc, j, target) {
    if (!hasM() || !hasSK()) return { ok: false, missing: ['cần module M + SK để đổi vị trí world'] };
    const W = SK.worldRest(sc);
    const p = sc.nodes[j].parent;
    const pw = p == null ? M.m4I() : W[p];
    const local = M.m4pt(M.m4inv(pw), target);
    sc.nodes[j].t = [r3(local[0]), r3(local[1]), r3(local[2])];
    return { ok: true };
  }
  /* Mặt phẳng gương qua hông: trục ngang từ cặp vai trò trái/phải đầu tiên có đủ. */
  function mirrorPlane(sc, roles, P) {
    if (roles.hips == null) return null;
    const hp = P[roles.hips];
    for (const [a, b] of [['upperarm_L', 'upperarm_R'], ['upperleg_L', 'upperleg_R'], ['shoulder_L', 'shoulder_R']]) {
      if (roles[a] != null && roles[b] != null) {
        const d = V3.sub(P[roles[a]], P[roles[b]]); d[1] = 0;
        if (V3.len(d) > 1e-6) return { hips: hp, lat: V3.norm(d) };
      }
    }
    return null;
  }

  /* ================= (c) RIG QUALITY ANALYSIS =================
     Đối chiếu RigClaude 730 luật (bộ đóng băng 718 + 12 luật IK). Mỗi phát
     hiện ghi rõ luật áp dụng; không áp dụng được thì rigclaude: null. */
  const RIGCLAUDE_MAP = {
    hierarchy: 'GEN_S_node_loop / GEN_K_hierarchy',
    root: 'GEN_S_rig_structure',
    naming_dup: 'GEN_S_schema_duplicate_elements',
    bone_zero: 'GEN_R (xương dài 0)',
    bone_proportion: 'GEN_R_bonelen / GEN_L_leg_bonelen',
    alignment: 'GEN_A_strain (khớp gập quá đà so với LBS)',
    missing_role: 'GEN_R_humanoid / GEN_K_missing_core',
    chain: 'GEN_R_humanoid_chain',
    skin_unweighted: 'GEN_R_unweighted',
    skin_sum: 'GEN_R_weights_non_normalized / GEN_S_ACCESSOR_WEIGHTS_NON_NORMALIZED',
    skin_dead: 'GEN_R_bone_coverage',
    skin_maxinf: 'GEN_R_joints_index_duplicate',
    retarget: 'GEN_K_retarget_ready / GEN_3A_retarget_check',
    symmetry: 'GEN_R_sym_influence',
  };
  const EXPECTED_PARENT = {
    spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
    shoulder_L: 'chest', shoulder_R: 'chest',
    upperarm_L: 'shoulder_L', upperarm_R: 'shoulder_R',
    lowerarm_L: 'upperarm_L', lowerarm_R: 'upperarm_R',
    hand_L: 'lowerarm_L', hand_R: 'lowerarm_R',
    upperleg_L: 'hips', upperleg_R: 'hips',
    lowerleg_L: 'upperleg_L', lowerleg_R: 'upperleg_R',
    foot_L: 'lowerleg_L', foot_R: 'lowerleg_R',
    toe_L: 'foot_L', toe_R: 'foot_R',
  };
  function analyzeQuality(sc) {
    if (!sc || !sc.nodes) return { ok: false, via: VIA, ai: AI_STATUS, missing: ['chưa có rig để phân tích'], findings: [] };
    const findings = [];
    const F = (id, group, severity, title, detail, opts = {}) =>
      findings.push({ id, group, severity, title, detail, measured: opts.measured !== false, rigclaude: opts.rigclaude || null, value: opts.value ?? null, bone: opts.bone || null });
    const roles = hasSK() ? SK.roles(sc) : {};
    const P = worldPos(sc);
    const H = heightOf(sc);
    const names = sc.nodes.map(n => n.name);
    /* --- hierarchy: mồ côi / vòng lặp / nhiều gốc / trùng tên --- */
    let roots = [], orphans = [], cycles = [], depth = 0;
    sc.nodes.forEach((n, i) => {
      if (n.parent == null) roots.push(i);
      else if (n.parent < 0 || n.parent >= sc.nodes.length || n.parent === i) orphans.push(i);
      let d = 0, c = i; const path = new Set();
      while (c != null && d < 1000) { if (path.has(c)) { cycles.push(i); break; } path.add(c);
        const p = sc.nodes[c].parent; if (p == null || p < 0 || p >= sc.nodes.length) break; c = p; d++; }
      depth = Math.max(depth, d);
    });
    if (cycles.length) F('q-cycle', 'hierarchy', 'FAIL', 'Cây xương có vòng lặp cha-con',
      'Vòng lặp ở: ' + [...new Set(cycles.map(i => names[i]))].slice(0, 5).join(', '), { rigclaude: RIGCLAUDE_MAP.hierarchy, value: cycles.length });
    else F('q-cycle', 'hierarchy', 'PASS', 'Cây xương không có vòng lặp', 'đã duyệt ' + sc.nodes.length + ' nút, sâu nhất ' + depth + ' tầng', { rigclaude: RIGCLAUDE_MAP.hierarchy });
    if (orphans.length) F('q-orphan', 'hierarchy', 'FAIL', 'Xương mồ côi (cha trỏ sai)',
      orphans.map(i => names[i]).slice(0, 5).join(', ') + (orphans.length > 5 ? ' (+' + (orphans.length - 5) + ')' : ''), { rigclaude: RIGCLAUDE_MAP.hierarchy, value: orphans.length });
    else F('q-orphan', 'hierarchy', 'PASS', 'Không có xương mồ côi', 'mọi xương đều nối vào cây', { rigclaude: RIGCLAUDE_MAP.hierarchy });
    if (roots.length > 1) F('q-roots', 'hierarchy', 'WARN', 'Nhiều nút gốc',
      roots.length + ' gốc: ' + roots.map(i => names[i]).join(', ') + ' — rig chuẩn chỉ có 1 gốc (Root/Armature)', { rigclaude: RIGCLAUDE_MAP.root, value: roots.length });
    const dup = [...names.reduce((m, n) => m.set(n, (m.get(n) || 0) + 1), new Map()).entries()].filter(([, c]) => c > 1).map(([n]) => n);
    if (dup.length) F('q-dup', 'hierarchy', 'FAIL', 'Tên xương trùng nhau', dup.slice(0, 5).join(', '), { rigclaude: RIGCLAUDE_MAP.naming_dup, value: dup.length });
    /* --- root bone --- */
    const hipsIdx = roles.hips;
    const hipsAtRoot = hipsIdx != null && (sc.nodes[hipsIdx].parent == null || !new Set(sc.joints).has(sc.nodes[hipsIdx].parent));
    if (hipsIdx == null) F('q-root', 'hierarchy', 'FAIL', 'Thiếu xương hông (hips)', 'không xác định được hông — retarget/root motion không làm được', { rigclaude: RIGCLAUDE_MAP.missing_role });
    else if (!hipsAtRoot) F('q-root', 'hierarchy', 'WARN', 'Hông không nằm ở gốc cây', 'cha của hông là ' + names[sc.nodes[hipsIdx].parent], { rigclaude: RIGCLAUDE_MAP.root, bone: names[hipsIdx] });
    else F('q-root', 'hierarchy', 'PASS', 'Hông nằm ở gốc cây', 'root motion + retarget dùng được', { rigclaude: RIGCLAUDE_MAP.root });
    /* --- bone direction / length --- */
    let zeroBones = [], longBones = [];
    for (const j of sc.joints) {
      const L = boneLen(sc, P, j);
      if (L == null) continue;
      if (L < 0.0001) zeroBones.push(names[j]);
      else if (H && L > 0.45 * H) longBones.push({ bone: names[j], lenMm: mm(L), pctH: r1(L / H * 100) });
    }
    if (zeroBones.length) F('q-bonelen0', 'bone', 'FAIL', 'Xương dài ~0', zeroBones.slice(0, 5).join(', '), { rigclaude: RIGCLAUDE_MAP.bone_zero, value: zeroBones.length });
    else F('q-bonelen0', 'bone', 'PASS', 'Không có xương dài 0', 'đã đo ' + sc.joints.length + ' xương', { rigclaude: RIGCLAUDE_MAP.bone_zero });
    if (longBones.length) F('q-bonelen', 'bone', 'WARN', 'Xương dài bất thường (> 45% chiều cao)', longBones.map(b => b.bone + ' ' + b.lenMm + ' mm (' + b.pctH + '% H)').join('; '), { rigclaude: RIGCLAUDE_MAP.bone_proportion });
    /* --- joint alignment: góc gập tại khớp giữa chuỗi --- */
    let kink = [];
    for (const j of sc.joints) {
      const p = jointAncestor(sc, j), c = jointChild(sc, j);
      if (p == null || c == null) continue;
      const a = V3.angleDeg(V3.sub(P[j], P[p]), V3.sub(P[c], P[j]));
      if (a != null && a > 50) kink.push({ bone: names[j], deg: r1(a) });
    }
    if (kink.length) F('q-align', 'bone', 'WARN', 'Khớp gập lệch trục > 50° ở tư thế nghỉ',
      kink.slice(0, 5).map(k => k.bone + ' ' + k.deg + '°').join('; ') + ' — kiểm lại vị trí khớp (có thể do tư thế nghỉ không phải T/A-pose)', { rigclaude: RIGCLAUDE_MAP.alignment });
    else F('q-align', 'bone', 'PASS', 'Trục khớp thẳng ở tư thế nghỉ', 'không khớp nào gập > 50°', { rigclaude: RIGCLAUDE_MAP.alignment });
    /* --- missing / incorrect parent (theo 23 vai trò RIGCHECK) --- */
    let missingRoles = [], wrongParent = [];
    if (hasRC()) { try { const m = RIGCHECK.semanticMapping(sc); missingRoles = m.missing.map(x => x.label); } catch (e) { missingRoles = null; } }
    if (missingRoles == null) { missingRoles = Object.keys(EXPECTED_PARENT).filter(r => roles[r] == null); }
    for (const [role, exp] of Object.entries(EXPECTED_PARENT)) {
      if (roles[role] == null || roles[exp] == null) continue;
      const anc = jointAncestor(sc, roles[role]);
      if (anc !== roles[exp]) wrongParent.push({ bone: names[roles[role]], role, expected: names[roles[exp]], actual: anc == null ? '(gốc)' : names[anc] });
    }
    if (missingRoles.length) F('q-missing', 'hierarchy', 'FAIL', 'Thiếu vai trò humanoid bắt buộc',
      missingRoles.join(', '), { rigclaude: RIGCLAUDE_MAP.missing_role, value: missingRoles.length });
    else F('q-missing', 'hierarchy', 'PASS', 'Đủ 20/20 vai trò humanoid đã xác minh', '23 vai trò theo RIGCHECK (3 vai trò tool không hiện tên — chưa đo được)', { rigclaude: RIGCLAUDE_MAP.missing_role });
    if (wrongParent.length) F('q-parent', 'hierarchy', 'WARN', 'Cha của xương sai so với chuỗi chuẩn',
      wrongParent.slice(0, 5).map(w => w.bone + ': cha đo được ' + w.actual + ', chuẩn ' + w.expected).join('; '), { rigclaude: RIGCLAUDE_MAP.chain });
    else F('q-parent', 'hierarchy', 'PASS', 'Chuỗi cha-con đúng chuẩn', 'Hips→Spine→…→tay/chân đúng thứ tự', { rigclaude: RIGCLAUDE_MAP.chain });
    /* --- skinning quality (đo thật khi có RIG.weightStats) --- */
    let skinMeasured = false;
    if (hasRIG()) { try { const ws = RIG.weightStats(sc); skinMeasured = true;
        if (ws.verts === 0) F('q-skin', 'skin', 'WARN', 'Mesh chưa skin (0 đỉnh có weight)', 'chưa đo được chất lượng skin — cần gắn da trước', { rigclaude: RIGCLAUDE_MAP.skin_unweighted, measured: true });
        else {
          if (ws.unweighted > 0) F('q-skin-unweighted', 'skin', 'FAIL', 'Đỉnh không có weight', ws.unweighted + '/' + ws.verts + ' đỉnh đứng yên khi mesh chuyển động', { rigclaude: RIGCLAUDE_MAP.skin_unweighted, value: ws.unweighted });
          else F('q-skin-unweighted', 'skin', 'PASS', 'Mọi đỉnh đều có weight', ws.verts + ' đỉnh', { rigclaude: RIGCLAUDE_MAP.skin_unweighted });
          if (ws.sumErr > 0.01) F('q-skin-sum', 'skin', 'WARN', 'Tổng weight/đỉnh lệch khỏi 1', 'sai số ' + r3(ws.sumErr), { rigclaude: RIGCLAUDE_MAP.skin_sum, value: ws.sumErr });
          if ((ws.noWeightBones || []).length) F('q-skin-dead', 'skin', 'WARN', 'Xương chết (không skin vào đỉnh nào)', ws.noWeightBones.slice(0, 5).join(', '), { rigclaude: RIGCLAUDE_MAP.skin_dead, value: ws.noWeightBones.length });
          if (ws.maxInf > 4) F('q-skin-maxinf', 'skin', 'WARN', 'Đỉnh có hơn 4 influence', 'tối đa ' + ws.maxInf + ' — engine game thường chỉ nhận 4', { rigclaude: RIGCLAUDE_MAP.skin_maxinf, value: ws.maxInf });
        }
      } catch (e) { F('q-skin', 'skin', 'INFO', 'Chưa đo được skinning', 'RIG.weightStats lỗi: ' + e.message, { measured: false, rigclaude: null }); } }
    if (!skinMeasured) F('q-skin', 'skin', 'INFO', 'Chưa đo được skinning', 'thiếu module RIG — không bịa số weight', { measured: false, rigclaude: null });
    /* --- symmetry (đo thật khi có RIGCHECK.report) --- */
    if (hasRC()) { try { const rep = RIGCHECK.report(sc);
        if (rep.symmetry && rep.symmetry.pairs) {
          if (rep.symmetry.maxMm > 5) F('q-sym', 'bone', 'WARN', 'Lệch đối xứng trái/phải ' + rep.symmetry.maxMm + ' mm', rep.symmetry.detail, { rigclaude: RIGCLAUDE_MAP.symmetry, value: rep.symmetry.maxMm });
          else F('q-sym', 'bone', 'PASS', 'Đối xứng trái/phải tốt', rep.symmetry.detail, { rigclaude: RIGCLAUDE_MAP.symmetry, value: rep.symmetry.maxMm });
        } else F('q-sym', 'bone', 'INFO', 'Chưa đo được đối xứng', rep.symmetry ? rep.symmetry.detail : 'không đủ cặp vai trò', { measured: false, rigclaude: null });
      } catch (e) { F('q-sym', 'bone', 'INFO', 'Chưa đo được đối xứng', e.message, { measured: false, rigclaude: null }); } }
    else F('q-sym', 'bone', 'INFO', 'Chưa đo được đối xứng', 'thiếu module RIGCHECK', { measured: false, rigclaude: null });
    /* --- retarget compatibility --- */
    const coreRoles = ['hips', 'spine', 'head', 'upperarm_L', 'lowerarm_L', 'hand_L', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'upperleg_R', 'lowerleg_R', 'foot_R'];
    const coreMissing = coreRoles.filter(r => roles[r] == null);
    const cov = Math.round((coreRoles.length - coreMissing.length) / coreRoles.length * 100);
    if (coreMissing.length) F('q-retarget', 'retarget', 'FAIL', 'Chưa sẵn sàng retarget (' + cov + '% phủ vai trò lõi)',
      'thiếu: ' + coreMissing.join(', '), { rigclaude: RIGCLAUDE_MAP.retarget, value: cov });
    else F('q-retarget', 'retarget', 'PASS', 'Sẵn sàng retarget (' + cov + '% phủ vai trò lõi)', 'đủ 15 vai trò lõi; ngón tay/toes là phần mở rộng, không bắt buộc', { rigclaude: RIGCLAUDE_MAP.retarget, value: cov });
    const nFail = findings.filter(f => f.severity === 'FAIL').length;
    const nWarn = findings.filter(f => f.severity === 'WARN').length;
    const nPass = findings.filter(f => f.severity === 'PASS').length;
    return { ok: true, via: VIA, ai: AI_STATUS, rigclaude: '730 luật (bộ đóng băng 718 + 12 luật IK) — đối chiếu nhóm R/K/S/3A, xem từng phát hiện',
      bones: sc.joints.length, heightM: H != null ? r3(H) : null, findings,
      summary: nPass + ' PASS / ' + nWarn + ' WARN / ' + nFail + ' FAIL · ' + findings.filter(f => f.severity === 'INFO').length + ' INFO (chưa đo được)' };
  }

  /* ================= (b) RIG ASSISTANT — PROPOSE =================
     Đề xuất theo nhóm thay đổi. Mỗi change: {kind, joint(idx), bone, before,
     after, detail, measured, rigclaude, applyMode: data|engine|manual}.
     - data: đổi trực tiếp trên bản sao (đổi tên, đổi cha, thêm Root, cờ
       deform, metadata limits, gương, snap vị trí đã đo).
     - engine: gọi engine đã có trên bản sao (IKPOLE.setPole, CTRLBONES.build,
       CONSTRAINTS.addLimitRotation, IKFKBLEND.setBlend).
     - manual: không tự áp được — ghi rõ cách làm tay, apply() chỉ liệt kê. */
  const ROM = { // giới hạn xoay (độ) theo ROM người thật — ACCURIG §(7)
    elbow: { label: 'Khuỷu tay (cẳng tay)', min: 0, max: 145 },
    knee: { label: 'Đầu gối (cẳng chân)', min: 0, max: 140 },
    shoulder: { label: 'Vai (cánh tay)', min: -170, max: 170 },
    hip: { label: 'Hông (đùi)', min: -120, max: 120 },
    mcp: { label: 'Ngón MCP', min: 0, max: 90 },
    pip: { label: 'Ngón PIP', min: 0, max: 100 },
    dip: { label: 'Ngón DIP (≈0,67×PIP)', min: 0, max: 80 },
  };
  let changeSeq = 0;
  const mkChange = (group, kind, joint, bone, before, after, detail, o = {}) =>
    ({ id: 'C' + (++changeSeq), group, kind, joint: joint ?? null, bone, before, after, detail,
      measured: o.measured !== false, rigclaude: o.rigclaude || null, applyMode: o.applyMode || 'data', status: 'proposed' });
  const GROUP_DEFS = [
    { id: 'naming', label: 'Đặt tên xương (naming)', vi: 'Chuẩn hoá tên theo canon Mixamo/SK' },
    { id: 'hierarchy', label: 'Phân cấp (hierarchy)', vi: 'Sửa cha sai / mồ côi / vòng lặp' },
    { id: 'root', label: 'Xương gốc (root bone)', vi: 'Đảm bảo 1 gốc Root/Armature, hông ở gốc' },
    { id: 'placement', label: 'Vị trí khớp (bone placement)', vi: 'Snap khớp theo đo mesh (tay khỏi thân, gối thẳng trục)' },
    { id: 'orientation', label: 'Hướng khớp (orientation)', vi: 'Đo góc lệch trục — sửa tay, không tự xoay' },
    { id: 'ik', label: 'IK setup', vi: 'Chuỗi IK tay/chân + foot lock (IK/FK v9)' },
    { id: 'fk', label: 'FK setup', vi: 'Chuỗi FK + blend IK/FK (IK/FK v9)' },
    { id: 'pole', label: 'Pole vector', vi: 'Cực khuỷu/gối (IKPOLE 88)' },
    { id: 'control', label: 'Control rig', vi: 'CTRL bones (86) — control rig v6 EL4CTEO' },
    { id: 'deform', label: 'Deform rig', vi: 'Đánh dấu xương deform / xương phụ' },
    { id: 'weight', label: 'Gợi ý weight', vi: 'Xương chết / đỉnh chưa weight — vẽ lại tay' },
    { id: 'limits', label: 'Joint limits', vi: 'ROM người thật (khuỷu 145° / gối 140° / ngón 90-100-80°)' },
    { id: 'mirror', label: 'Mirror rig', vi: 'Gương trái↔phải theo đo đối xứng' },
    { id: 'validation', label: 'Validation', vi: 'Kiểm lại bằng RIGCHECK + RigClaude (chỉ báo cáo, không đổi rig)', infoOnly: true },
  ];

  function propose(sc, opts = {}) {
    if (!sc || !sc.nodes) return { ok: false, via: VIA, ai: AI_STATUS, missing: ['chưa có rig để đề xuất'], plan: null };
    const roles = hasSK() ? SK.roles(sc) : {};
    const P = worldPos(sc);
    const H = heightOf(sc);
    const names = sc.nodes.map(n => n.name);
    const q = analyzeQuality(sc);
    const groups = GROUP_DEFS.map(g => ({ ...g, changes: [], note: '' }));
    const G = id => groups.find(g => g.id === id);
    const log = [];
    const note = m => log.push({ t: nowIso(), msg: m });

    /* --- naming: trùng tên / khoảng trắng / tên quá dài --- */
    const seen = new Map();
    sc.nodes.forEach((n, i) => {
      if (seen.has(n.name)) G('naming').changes.push(mkChange('naming', 'rename', i, n.name, n.name, n.name + '#' + (seen.get(n.name) + 1),
        'Tên trùng với xương #' + seen.get(n.name) + ' — đổi tên để phân biệt', { rigclaude: RIGCLAUDE_MAP.naming_dup }));
      seen.set(n.name, (seen.get(n.name) || 0) + 1);
      if (n.name !== n.name.trim() || n.name.length > 64) G('naming').changes.push(mkChange('naming', 'rename', i, n.name, n.name, n.name.trim().slice(0, 64),
        'Tên có khoảng trắng thừa / quá dài — chuẩn hoá', { rigclaude: RIGCLAUDE_MAP.naming_dup }));
    });
    if (!G('naming').changes.length) G('naming').note = 'Tên xương đã chuẩn — không đề xuất đổi tên.';

    /* --- hierarchy: cha sai so với chuỗi chuẩn / mồ côi --- */
    for (const [role, exp] of Object.entries(EXPECTED_PARENT)) {
      if (roles[role] == null || roles[exp] == null) continue;
      const anc = jointAncestor(sc, roles[role]);
      if (anc !== roles[exp]) {
        const boneIdx = roles[role], targetIdx = roles[exp];
        // tránh tạo vòng lặp: đích không được là con cháu của xương
        let cyc = false, c = targetIdx, guard = 0;
        while (c != null && guard++ < 1000) { if (c === boneIdx) { cyc = true; break; } c = sc.nodes[c].parent; }
        if (cyc) G('hierarchy').changes.push(mkChange('hierarchy', 'reparent', boneIdx, names[boneIdx], names[anc] ?? '(gốc)', names[targetIdx],
          'Cha sai nhưng đổi cha sẽ tạo vòng lặp — CẦN SỬA TAY trong phần mềm 3D', { applyMode: 'manual', rigclaude: RIGCLAUDE_MAP.chain }));
        else G('hierarchy').changes.push(mkChange('hierarchy', 'reparent', boneIdx, names[boneIdx], names[anc] ?? '(gốc)', names[targetIdx],
          'Cha đo được sai chuỗi chuẩn ' + role + ' ← ' + exp, { rigclaude: RIGCLAUDE_MAP.chain }));
      }
    }
    const qOrphan = q.findings.find(f => f.id === 'q-orphan' && f.severity === 'FAIL');
    if (qOrphan) G('hierarchy').changes.push(mkChange('hierarchy', 'reparent', null, '(mồ côi)', 'cha trỏ sai', 'Root',
      qOrphan.detail + ' — gắn tạm về gốc, kiểm lại tay', { applyMode: 'manual', rigclaude: RIGCLAUDE_MAP.hierarchy }));
    if (!G('hierarchy').changes.length) G('hierarchy').note = 'Phân cấp đã đúng chuỗi chuẩn — không đề xuất đổi cha.';

    /* --- root bone --- */
    const hipsIdx = roles.hips;
    const hasWrapper = sc.nodes.some((n, i) => n.parent == null && !(sc.joints || []).includes(i) && /^(root|armature)$/i.test(n.name));
    const hipsAtRoot = hipsIdx != null && (sc.nodes[hipsIdx].parent == null || !new Set(sc.joints).has(sc.nodes[hipsIdx].parent));
    if (hipsIdx != null && !hipsAtRoot && !hasWrapper) G('root').changes.push(mkChange('root', 'add-root', null, '(gốc mới)', '(chưa có)', 'Root',
      'Thêm nút Root bọc ngoài, hông về làm con của Root — giữ nguyên vị trí world', { rigclaude: RIGCLAUDE_MAP.root }));
    else if (hipsIdx != null && !hipsAtRoot && hasWrapper) G('root').changes.push(mkChange('root', 'reparent', hipsIdx, names[hipsIdx], names[sc.nodes[hipsIdx].parent], '(nút gốc)',
      'Đưa hông về trực thuộc nút gốc đã có', { rigclaude: RIGCLAUDE_MAP.root }));
    else if (hipsIdx == null) G('root').note = 'Chưa đo được hông — không đề xuất root bone.';
    else G('root').note = 'Đã có gốc đúng — hông ở gốc cây.';

    /* --- placement: đo mesh thật qua SKELAI.measurePlacement --- */
    let placementMeasured = false;
    if (hasSKELAI() && sc.meshes && sc.meshes.length && roles.hips != null && roles.neck != null) {
      try {
        // measurePlacement cần tên canon (Hips/Neck/LeftHand...) — map từ vai trò
        const canonPos = new Map();
        const canonOf = { hips: 'Hips', neck: 'Neck', spine: 'Spine', head: 'Head',
          shoulder_L: 'LeftShoulder', shoulder_R: 'RightShoulder', upperarm_L: 'LeftArm', upperarm_R: 'RightArm',
          lowerarm_L: 'LeftForeArm', lowerarm_R: 'RightForeArm', hand_L: 'LeftHand', hand_R: 'RightHand',
          upperleg_L: 'LeftUpLeg', upperleg_R: 'RightUpLeg', lowerleg_L: 'LeftLeg', lowerleg_R: 'RightLeg',
          foot_L: 'LeftFoot', foot_R: 'RightFoot', toe_L: 'LeftToeBase', toe_R: 'RightToeBase' };
        for (const [role, cn] of Object.entries(canonOf)) if (roles[role] != null) canonPos.set(cn, P[roles[role]]);
        const mp = SKELAI.measurePlacement(sc, canonPos);
        placementMeasured = true;
        const an = hasRIG() ? RIG.analyze(sc).info : null;
        const capR = an ? an.torsoHalf + 0.01 : null;
        const hipsW = P[roles.hips], neckW = P[roles.neck];
        for (const hb of mp.handBody || []) {
          if (hb.clearanceMm < 10) {
            const side = hb.side, handRole = side === 'L' ? 'hand_L' : 'hand_R';
            const j = roles[handRole]; if (j == null || capR == null) continue;
            const p = P[j];
            // điểm gần nhất trên trục hông–cổ + hướng xuyên tâm → đẩy ra khỏi capsule tới clearance 12 mm
            const ab = V3.sub(neckW, hipsW), t = Math.max(0, Math.min(1, V3.dot(V3.sub(p, hipsW), ab) / Math.max(V3.dot(ab, ab), 1e-9)));
            const closest = V3.add(hipsW, V3.scl(ab, t));
            const radial = V3.sub(p, closest), rl = V3.len(radial);
            const dir = rl > 1e-6 ? V3.scl(radial, 1 / rl) : [1, 0, 0];
            const target = V3.add(closest, V3.scl(dir, capR + 0.012));
            G('placement').changes.push(mkChange('placement', 'snap', j, names[j],
              'clearance ' + r1(hb.clearanceMm) + ' mm', 'clearance 12,0 mm',
              'Bàn tay ' + (side === 'L' ? 'trái' : 'phải') + ' trong/sát capsule thân — đẩy ra khỏi thân theo đo mesh', { rigclaude: 'GEN_A_penetration' }));
            G('placement').changes[G('placement').changes.length - 1].targetWorld = target;
          }
        }
        for (const la of mp.legAxis || []) {
          const legRole = la.side === 'L' ? 'lowerleg_L' : 'lowerleg_R';
          const upRole = la.side === 'L' ? 'upperleg_L' : 'upperleg_R';
          const ftRole = la.side === 'L' ? 'foot_L' : 'foot_R';
          if (la.kneeDevMm > 15 && roles[legRole] != null && roles[upRole] != null && roles[ftRole] != null) {
            const h = P[roles[upRole]], a = P[roles[ftRole]], k = P[roles[legRole]];
            const ab = V3.sub(a, h), t = Math.max(0, Math.min(1, V3.dot(V3.sub(k, h), ab) / Math.max(V3.dot(ab, ab), 1e-9)));
            const onLine = V3.add(h, V3.scl(ab, t));
            const target = [onLine[0], onLine[1], onLine[2] + 0.0075]; // gối chệch trước 7,5 mm (quy ước SKELAI v8)
            G('placement').changes.push(mkChange('placement', 'snap', roles[legRole], names[roles[legRole]],
              'lệch trục ' + r1(la.kneeDevMm) + ' mm', 'lệch trục ~7,5 mm (chệch trước)',
              'Gối ' + (la.side === 'L' ? 'trái' : 'phải') + ' lệch khỏi đường hông–cổ chân — đưa về trục chân', { rigclaude: 'GEN_L_leg_bonelen' }));
            G('placement').changes[G('placement').changes.length - 1].targetWorld = target;
          }
          if (la.ankleDxMm > 15 && roles[ftRole] != null && roles[legRole] != null) {
            const target = P[roles[ftRole]].slice(); target[0] = P[roles[legRole]][0];
            G('placement').changes.push(mkChange('placement', 'snap', roles[ftRole], names[roles[ftRole]],
              'cổ chân lệch khỏi gối ' + r1(la.ankleDxMm) + ' mm', 'cổ chân thẳng dưới gối',
              'Cổ chân ' + (la.side === 'L' ? 'trái' : 'phải') + ' lệch ngang khỏi gối — căn lại theo gối', { rigclaude: 'GEN_L_leg_bonelen' }));
            G('placement').changes[G('placement').changes.length - 1].targetWorld = target;
          }
          if (la.footFwdDeg != null && Math.abs(la.footFwdDeg) > 30) G('placement').changes.push(mkChange('placement', 'rotate-foot', roles[ftRole], names[roles[ftRole]],
            'bàn chân xoay ' + r1(la.footFwdDeg) + '° khỏi +Z', 'bàn chân hướng +Z',
            'Bàn chân xoay quá 30° — CẦN XOAY TAY trong tab Rig (không tự xoay)', { applyMode: 'manual', rigclaude: 'GEN_G_facing' }));
        }
        for (const n of mp.notes || []) note('placement đo mesh: ' + n);
      } catch (e) { note('placement: SKELAI.measurePlacement lỗi — ' + e.message); }
    }
    if (!placementMeasured) G('placement').note = 'Chưa đo được vị trí khớp theo mesh (cần mesh + module SKELAI + đủ vai trò Hips/Neck) — không bịa vị trí snap.';
    else if (!G('placement').changes.length) G('placement').note = 'Vị trí khớp đã đạt theo đo mesh (tay ngoài thân ≥ 10 mm, gối lệch ≤ 15 mm) — không đề xuất snap.';

    /* --- orientation: đo góc gập tại khớp, chỉ ghi nhận — sửa tay --- */
    for (const j of sc.joints) {
      const p = jointAncestor(sc, j), c = jointChild(sc, j);
      if (p == null || c == null) continue;
      const a = V3.angleDeg(V3.sub(P[j], P[p]), V3.sub(P[c], P[j]));
      if (a != null && a > 50) G('orientation').changes.push(mkChange('orientation', 'rotate-joint', j, names[j],
        'góc gập ' + r1(a) + '°', 'cần kiểm tra tay',
        'Khớp gập lệch trục > 50° ở tư thế nghỉ — đo được góc, KHÔNG tự xoay (cần xem tư thế nghỉ có phải T/A-pose không)', { applyMode: 'manual', rigclaude: RIGCLAUDE_MAP.alignment }));
    }
    if (!G('orientation').changes.length) G('orientation').note = 'Không khớp nào gập > 50° ở tư thế nghỉ — không đề xuất xoay.';

    /* --- IK / FK / pole (IK/FK v9: module 70–93) --- */
    const chains = hasPOLE() && IKPOLE.CHAINS ? IKPOLE.CHAINS.slice() : ['arm_L', 'arm_R', 'leg_L', 'leg_R'];
    const chainRoles = { arm_L: ['upperarm_L', 'lowerarm_L', 'hand_L'], arm_R: ['upperarm_R', 'lowerarm_R', 'hand_R'], leg_L: ['upperleg_L', 'lowerleg_L', 'foot_L'], leg_R: ['upperleg_R', 'lowerleg_R', 'foot_R'] };
    for (const key of chains) {
      const rs = chainRoles[key] || [];
      if (!rs.every(r => roles[r] != null)) continue;
      const label = key.startsWith('arm') ? 'tay ' + (key.endsWith('_L') ? 'trái' : 'phải') : 'chân ' + (key.endsWith('_L') ? 'trái' : 'phải');
      G('ik').changes.push(mkChange('ik', 'ik-chain', roles[rs[0]], names[roles[rs[0]]], 'chưa có IK', 'IK 2-bone + foot lock',
        'Thiết lập chuỗi IK ' + label + ' (' + rs.map(r => names[roles[r]]).join(' → ') + ') bằng IK/FK v9', { applyMode: 'engine', rigclaude: 'GEN_3A_retarget_check' }));
      G('ik').changes[G('ik').changes.length - 1].chain = key;
      G('fk').changes.push(mkChange('fk', 'fk-chain', roles[rs[0]], names[roles[rs[0]]], 'chưa có FK', 'FK chain + blend IK/FK',
        'Thiết lập chuỗi FK ' + label + ' + blend IK/FK (70_ikfkblend)', { applyMode: 'engine', rigclaude: 'GEN_3A_retarget_check' }));
      G('fk').changes[G('fk').changes.length - 1].chain = key;
      // pole vector: đo thật qua IKPOLE.defaultPole, fallback ghi chưa đo được
      let pole = null, poleHow = '';
      if (hasPOLE()) { try { const d = IKPOLE.defaultPole(sc, key); if (d && d.pole) { pole = d.pole; poleHow = d.how || 'mặc định'; } } catch (e) { pole = null; } }
      if (pole) {
        G('pole').changes.push(mkChange('pole', 'pole-target', roles[rs[1]], names[roles[rs[1]]], 'chưa có pole', 'pole [' + pole.map(v => r3(v)).join(', ') + ']',
          'Cực ' + label + ' đo bằng IKPOLE.defaultPole (' + poleHow + ')', { applyMode: 'engine', rigclaude: 'GEN_3A_retarget_check' }));
        G('pole').changes[G('pole').changes.length - 1].chain = key;
        G('pole').changes[G('pole').changes.length - 1].targetWorld = pole;
      } else G('pole').changes.push(mkChange('pole', 'pole-target', roles[rs[1]], names[roles[rs[1]]], 'chưa có pole', 'chưa đo được cực',
        'Không tính được cực cho chuỗi ' + label + ' (chi suy biến lúc nghỉ hoặc thiếu IKPOLE) — CẦN ĐẶT TAY', { applyMode: 'manual', measured: false, rigclaude: 'GEN_3A_retarget_check' }));
    }
    if (hasFOOT()) { try { const fh = FOOTLOCK.floorHeight(sc);
        if (fh && fh.ok) note('footlock: sàn đo được y=' + r3(fh.floorY) + ' m — bật Foot Lock ở panel 90/91 khi cần khóa chân trụ');
      } catch (e) { note('footlock: không đo được sàn — ' + e.message); } }
    if (!G('ik').changes.length) { G('ik').note = 'Không đủ chuỗi tay/chân để thiết lập IK — kiểm lại vai trò xương.'; G('fk').note = G('ik').note; G('pole').note = G('ik').note; }

    /* --- control rig: CTRLBONES.build (control rig v6 EL4CTEO, module 86) --- */
    if (hasCTRL()) G('control').changes.push(mkChange('control', 'build-ctrl', null, '(toàn rig)', 'chưa có CTRL', 'CTRL bones theo vai trò',
      'Dựng control rig bằng CTRLBONES.build (86) — CTRL là node ảo, không lọt vào file xuất', { applyMode: 'engine', rigclaude: 'GEN_3A_retarget_check' }));
    else G('control').note = 'Chưa nạp CTRLBONES (86) — không dựng được control rig, không bịa CTRL.';

    /* --- deform rig: đánh dấu deform / phụ --- */
    for (const j of sc.joints) {
      const nm = names[j];
      const isEnd = /(_end|end$|top_end)/i.test(nm);
      G('deform').changes.push(mkChange('deform', 'set-deform', j, nm, 'deform: chưa ghi', 'deform: ' + (isEnd ? 'false (xương lá)' : 'true'),
        isEnd ? 'Xương lá ' + nm + ' không deform mesh' : 'Xương deform ' + nm, { rigclaude: 'GEN_R_bone_coverage' }));
    }
    if (hasWrapper) G('deform').note = 'Nút gốc bọc ngoài không phải xương deform.';

    /* --- weight: gợi ý từ đo thật, sửa tay --- */
    if (hasRIG()) { try { const ws = RIG.weightStats(sc);
        if (ws.verts === 0) G('weight').note = 'Mesh chưa skin (0 đỉnh có weight) — cần gắn da trước (ACCURIG heat/nearest), chưa đo được gợi ý weight.';
        else {
          for (const b of ws.noWeightBones || []) G('weight').changes.push(mkChange('weight', 'repaint', null, b, 'weight = 0 trên mọi đỉnh', 'cần vẽ lại weight',
            'Xương chết ' + b + ' — vẽ lại weight tay (weight painting) cho xương này', { applyMode: 'manual', rigclaude: RIGCLAUDE_MAP.skin_dead }));
          if (ws.unweighted > 0) G('weight').changes.push(mkChange('weight', 'repaint', null, '(đỉnh chưa weight)', ws.unweighted + ' đỉnh chưa weight', 'cần gán weight',
            ws.unweighted + '/' + ws.verts + ' đỉnh không có weight — gán weight gần xương nhất rồi chuẩn hoá', { applyMode: 'manual', rigclaude: RIGCLAUDE_MAP.skin_unweighted }));
          if (!G('weight').changes.length) G('weight').note = 'Weight đã phủ đủ (' + ws.verts + ' đỉnh, 0 xương chết) — không đề xuất vẽ lại.';
        }
      } catch (e) { G('weight').note = 'Chưa đo được weight: ' + e.message; } }
    else G('weight').note = 'Chưa đo được weight (thiếu module RIG) — không bịa gợi ý.';

    /* --- joint limits: ROM người thật --- */
    const limitFor = j => {
      const nm = names[j];
      if (/fore.?arm/i.test(nm)) return ROM.elbow;
      if (/^.*leg$/i.test(nm) && !/upleg/i.test(nm)) return ROM.knee;
      if (/arm/i.test(nm) && !/fore/i.test(nm)) return ROM.shoulder;
      if (/upleg/i.test(nm)) return ROM.hip;
      if (/thumb|index|middle|ring|pinky/i.test(nm)) {
        if (/1$|_01|mcp/i.test(nm)) return ROM.mcp;
        if (/2$|_02|pip/i.test(nm)) return ROM.pip;
        return ROM.dip;
      }
      return null;
    };
    for (const j of sc.joints) { const rom = limitFor(j); if (!rom) continue;
      G('limits').changes.push(mkChange('limits', 'set-limit', j, names[j], 'chưa có limit', rom.min + '°…' + rom.max + '°',
        rom.label + ' theo ROM người thật (ACCURIG)', { applyMode: 'engine', rigclaude: 'GEN_X_bone' })); }
    if (!G('limits').changes.length) G('limits').note = 'Không khớp nào map được ROM — kiểm lại tên xương.';

    /* --- mirror: đo đối xứng thật qua RIGCHECK.report --- */
    let symMeasured = false;
    if (hasRC()) { try { const rep = RIGCHECK.report(sc);
        if (rep.symmetry && rep.symmetry.pairs) { symMeasured = true;
          if (rep.symmetry.maxMm > 5) {
            for (const base of ['shoulder', 'upperarm', 'lowerarm', 'hand', 'upperleg', 'lowerleg', 'foot', 'toe']) {
              const L = roles[base + '_L'], Rr = roles[base + '_R'];
              if (L == null || Rr == null) continue;
              G('mirror').changes.push(mkChange('mirror', 'mirror-bone', Rr, names[Rr], 'lệch gương (max ' + rep.symmetry.maxMm + ' mm)', 'gương của ' + names[L],
                'Gương xương phải theo trái qua mặt phẳng giữa thân (đo đối xứng thật)', { rigclaude: RIGCLAUDE_MAP.symmetry }));
            }
          } else G('mirror').note = 'Đối xứng đã tốt (lệch lớn nhất ' + rep.symmetry.maxMm + ' mm ≤ 5 mm) — không đề xuất mirror.';
        }
      } catch (e) { G('mirror').note = 'Chưa đo được đối xứng: ' + e.message; } }
    if (!symMeasured && !G('mirror').note) G('mirror').note = 'Chưa đo được đối xứng (thiếu RIGCHECK hoặc không đủ cặp vai trò) — không bịa mirror.';

    /* --- validation: chỉ chạy kiểm, không đổi rig --- */
    if (hasRC()) { try { const r = RIGCHECK.check ? RIGCHECK.check(sc, {}) : null;
        G('validation').note = r ? ('RIGCHECK: ' + (r.ok ? 'ĐẠT' : 'CẦN XEM LẠI') + ' · ' + (r.counts ? JSON.stringify(r.counts) : '')) : 'RIGCHECK.check không có — dùng analyzeQuality.';
      } catch (e) { G('validation').note = 'RIGCHECK.check lỗi: ' + e.message; } }
    else G('validation').note = 'Thiếu RIGCHECK — validation dùng analyzeQuality của module này.';
    G('validation').note += ' · Quality: ' + q.summary;

    const totalChanges = groups.reduce((s, g) => s + g.changes.length, 0);
    const plan = { id: 'RA-' + (++planSeq) + '-' + Date.now().toString(36), version: 1, status: 'proposed',
      createdAt: nowIso(), via: VIA, ai: AI_STATUS, source: { name: sc.name || null, bones: sc.joints.length, mesh: !!(sc.meshes && sc.meshes.length), heightM: H != null ? r3(H) : null },
      groups, approvals: {}, log, qualityBefore: q,
      summary: totalChanges + ' thay đổi đề xuất trong ' + groups.filter(g => g.changes.length).length + ' nhóm · ' +
        groups.reduce((s, g) => s + g.changes.filter(c => c.applyMode === 'manual').length, 0) + ' thay đổi cần làm tay' };
    state.lastPlan = plan;
    return { ok: true, via: VIA, ai: AI_STATUS, plan };
  }

  /* ================= (d) PREVIEW — before/after, không đổi rig ================= */
  function preview(plan, sc) {
    if (!plan) return { ok: false, missing: ['chưa có plan để xem trước'] };
    if (!sc || !sc.nodes) return { ok: false, missing: ['chưa có rig để xem trước'] };
    const names = sc.nodes.map(n => n.name);
    const P = worldPos(sc);
    const groups = plan.groups.map(g => ({ id: g.id, label: g.label, infoOnly: !!g.infoOnly, approved: !!plan.approvals[g.id], note: g.note || '',
      changes: g.changes.map(c => ({ ...c, beforeLive: c.joint != null ? describeBone(sc, names, P, c.joint) : c.before })) }));
    if (plan.status === 'proposed') { plan.status = 'previewed'; plan.log.push({ t: nowIso(), msg: 'preview: đã xem trước ' + groups.reduce((s, g) => s + g.changes.length, 0) + ' thay đổi (chưa đổi rig)' }); }
    return { ok: true, via: VIA, ai: AI_STATUS, planId: plan.id, status: plan.status, groups,
      summary: plan.summary + ' · Trạng thái: ' + plan.status + ' — chưa áp dụng, rig gốc nguyên vẹn' };
  }
  function describeBone(sc, names, P, j) {
    const n = sc.nodes[j];
    return names[j] + ' · cha: ' + (n.parent == null ? '(gốc)' : names[n.parent]) + ' · world: [' + P[j].map(v => r3(v)).join(', ') + ']';
  }

  /* ================= (d) GATE — duyệt từng nhóm ================= */
  function approveGroup(plan, groupId) {
    if (!plan) return { ok: false, missing: ['chưa có plan'] };
    const g = plan.groups.find(x => x.id === groupId);
    if (!g) return { ok: false, missing: ['không có nhóm: ' + groupId] };
    plan.approvals[groupId] = true;
    plan.log.push({ t: nowIso(), msg: 'approve: đã duyệt nhóm ' + g.label });
    if (plan.groups.filter(x => !x.infoOnly).every(x => plan.approvals[x.id])) plan.status = 'approved';
    return { ok: true, group: groupId, status: plan.status, approvedCount: Object.keys(plan.approvals).filter(k => plan.approvals[k]).length };
  }
  function rejectGroup(plan, groupId) {
    if (!plan) return { ok: false, missing: ['chưa có plan'] };
    const g = plan.groups.find(x => x.id === groupId);
    if (!g) return { ok: false, missing: ['không có nhóm: ' + groupId] };
    plan.approvals[groupId] = false;
    if (plan.status === 'approved') plan.status = 'previewed';
    plan.log.push({ t: nowIso(), msg: 'reject: đã bỏ duyệt nhóm ' + g.label + ' — nhóm này sẽ KHÔNG được áp dụng' });
    return { ok: true, group: groupId, status: plan.status };
  }
  function approveAll(plan) {
    if (!plan) return { ok: false, missing: ['chưa có plan'] };
    for (const g of plan.groups) if (!g.infoOnly) plan.approvals[g.id] = true;
    plan.status = 'approved';
    plan.log.push({ t: nowIso(), msg: 'approve: đã duyệt TẤT CẢ nhóm thay đổi' });
    return { ok: true, status: plan.status };
  }
  function resetApprovals(plan) {
    if (!plan) return { ok: false, missing: ['chưa có plan'] };
    plan.approvals = {};
    if (plan.status === 'approved') plan.status = 'previewed';
    plan.log.push({ t: nowIso(), msg: 'gate: đã huỷ toàn bộ duyệt — nút Áp dụng khoá lại' });
    return { ok: true, status: plan.status };
  }

  /* ================= (d) APPLY — chỉ lên BẢN SAO, có gate ================= */
  function cloneScene(sc) {
    const seen = new WeakMap();
    const clone = v => {
      if (v == null || typeof v !== 'object') return v;
      if (seen.has(v)) return seen.get(v);
      if (ArrayBuffer.isView(v)) { const c = new v.constructor(v); seen.set(v, c); return c; }
      if (v instanceof ArrayBuffer) { const c = v.slice(0); seen.set(v, c); return c; }
      if (Array.isArray(v)) { const c = []; seen.set(v, c); for (let i = 0; i < v.length; i++) c[i] = clone(v[i]); return c; }
      if (v instanceof Date) return new Date(v.getTime());
      const c = {}; seen.set(v, c);
      for (const k of Object.keys(v)) { const val = v[k]; if (typeof val === 'function') continue; c[k] = clone(val); }
      return c;
    };
    return clone(sc);
  }
  function apply(plan, sc, opts = {}) {
    if (!plan) return { ok: false, blocked: ['no-plan'], reason: 'chưa có plan để áp dụng' };
    if (!sc || !sc.nodes) return { ok: false, blocked: ['no-scene'], reason: 'chưa có rig để áp dụng' };
    if (plan.status === 'applied') return { ok: false, blocked: ['already-applied'], reason: 'plan ' + plan.id + ' đã áp dụng ở version ' + plan.appliedVersion + ' — tạo plan mới hoặc Undo rồi đề xuất lại' };
    const changeGroups = plan.groups.filter(g => !g.infoOnly);
    const unapproved = changeGroups.filter(g => !plan.approvals[g.id]).map(g => g.id);
    const approvedCount = changeGroups.filter(g => plan.approvals[g.id]).length;
    if (approvedCount === 0) {
      plan.log.push({ t: nowIso(), msg: 'GATE CHẶN apply: chưa duyệt nhóm nào — từ chối áp dụng' });
      return { ok: false, blocked: changeGroups.map(g => g.id), reason: 'GATE: chưa duyệt nhóm thay đổi nào — tick duyệt từng nhóm trước khi Áp dụng (nút Áp dụng bị khoá cho tới lúc đó)' };
    }
    if (unapproved.length && !opts.allowPartial) {
      plan.log.push({ t: nowIso(), msg: 'GATE CHẶN apply: còn ' + unapproved.length + ' nhóm chưa duyệt (' + unapproved.join(', ') + ')' });
      return { ok: false, blocked: unapproved, reason: 'GATE: còn nhóm chưa duyệt: ' + unapproved.join(', ') + ' — duyệt hết các nhóm (hoặc dùng allowPartial để chỉ áp nhóm đã duyệt)' };
    }
    const sc2 = cloneScene(sc);
    const names2 = sc2.nodes.map(n => n.name);
    const P2 = worldPos(sc2);
    const applied = [], manual = [], skipped = [], errors = [];
    const doGroup = g => {
      for (const c of g.changes) {
        try {
          if (c.applyMode === 'manual') { manual.push({ ...c, reason: 'cần làm tay — xem detail' }); continue; }
          const r = applyChange(sc2, c, P2);
          if (r.ok) applied.push({ ...c, result: r.note || '' });
          else if (r.manual) manual.push({ ...c, reason: r.reason });
          else errors.push({ ...c, error: r.error || r.reason || 'không áp được' });
        } catch (e) { errors.push({ ...c, error: e.message }); }
      }
    };
    for (const g of changeGroups) {
      if (plan.approvals[g.id]) doGroup(g);
      else skipped.push({ group: g.id, label: g.label, changes: g.changes.length });
    }
    const version = state.undoStack.length + 1;
    sc2.name = (sc.name || 'rig') + '_rigassist_v' + version;
    sc2.rigAssist = { planId: plan.id, version, appliedAt: nowIso(), applied: applied.map(c => c.id),
      manualPending: manual.map(c => ({ id: c.id, group: c.group, bone: c.bone, detail: c.detail })),
      skippedGroups: skipped.map(s => s.group), errors: errors.map(e => ({ id: e.id, error: e.error })) };
    const qAfter = analyzeQuality(sc2);
    plan.status = 'applied';
    plan.appliedVersion = version;
    plan.log.push({ t: nowIso(), msg: 'apply: đã áp ' + applied.length + ' thay đổi lên BẢN SAO ' + sc2.name + ' · ' + manual.length + ' cần làm tay · ' + skipped.length + ' nhóm bỏ qua · rig gốc nguyên vẹn' });
    state.undoStack.push({ planId: plan.id, version, name: sc2.name, before: sc, after: sc2, at: nowIso() });
    state.lastResult = { planId: plan.id, version, scene: sc2 };
    return { ok: true, via: VIA, ai: AI_STATUS, version, scene: sc2, originalUnchanged: sc.name !== sc2.name,
      applied: applied.map(c => c.id), manual, skipped, errors,
      qualityBefore: plan.qualityBefore ? plan.qualityBefore.summary : null, qualityAfter: qAfter.summary,
      note: 'Bản gốc "' + (sc.name || 'rig') + '" NGUYÊN VẸN — mọi thay đổi chỉ có trên bản sao ' + sc2.name + '. Undo để quay về bản gốc.' };
  }
  function applyChange(sc2, c, P2) {
    const names = sc2.nodes.map(n => n.name);
    switch (c.kind) {
      case 'rename': {
        if (c.joint == null) return { ok: false, manual: true, reason: 'không xác định được xương' };
        sc2.nodes[c.joint].name = c.after; return { ok: true, note: 'đổi tên → ' + c.after }; }
      case 'reparent': {
        if (c.joint == null) return { ok: false, manual: true, reason: 'không xác định được xương' };
        const targetIdx = sc2.nodes.findIndex(n => n.name === c.after);
        if (targetIdx < 0) return { ok: false, manual: true, reason: 'không tìm thấy cha đích ' + c.after };
        const oldP = sc2.nodes[c.joint].parent;
        if (oldP != null) { const sib = sc2.nodes[oldP].children || []; sc2.nodes[oldP].children = sib.filter(x => x !== c.joint); }
        sc2.nodes[c.joint].parent = targetIdx;
        if (!sc2.nodes[targetIdx].children) sc2.nodes[targetIdx].children = [];
        if (!sc2.nodes[targetIdx].children.includes(c.joint)) sc2.nodes[targetIdx].children.push(c.joint);
        return { ok: true, note: 'cha: ' + (oldP == null ? '(gốc)' : names[oldP]) + ' → ' + c.after }; }
      case 'add-root': {
        const oldRoots = sc2.nodes.map((n, i) => i).filter(i => sc2.nodes[i].parent == null);
        const idx = sc2.nodes.length;
        sc2.nodes.push({ name: 'Root', parent: null, children: oldRoots.slice(), t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
        for (const r of oldRoots) sc2.nodes[r].parent = idx;
        return { ok: true, note: 'đã thêm nút Root bọc ' + oldRoots.length + ' gốc cũ' }; }
      case 'snap': {
        if (c.joint == null || !c.targetWorld) return { ok: false, manual: true, reason: 'thiếu vị trí đích đã đo' };
        const r = setWorldPos(sc2, c.joint, c.targetWorld);
        return r.ok ? { ok: true, note: 'snap về [' + c.targetWorld.map(v => r3(v)).join(', ') + ']' } : { ok: false, manual: true, reason: r.missing.join('; ') }; }
      case 'set-deform': {
        if (c.joint == null) return { ok: false, manual: true, reason: 'không xác định được xương' };
        sc2.nodes[c.joint].deform = c.after.indexOf('true') >= 0;
        return { ok: true, note: 'deform=' + sc2.nodes[c.joint].deform }; }
      case 'set-limit': {
        if (!sc2.jointLimits) sc2.jointLimits = {};
        const m = /(-?\d+)°…(-?\d+)°/.exec(c.after);
        sc2.jointLimits[c.bone] = m ? { min: +m[1], max: +m[2] } : { raw: c.after };
        let engine = '';
        if (hasCON()) { try {
            if (typeof CONSTRAINTS.addLimitRotation === 'function') {
              const r = CONSTRAINTS.addLimitRotation(sc2, c.bone, 'x', sc2.jointLimits[c.bone].min, sc2.jointLimits[c.bone].max);
              if (r && r.ok) engine = ' + CONSTRAINTS.addLimitRotation';
            } else if (typeof CONSTRAINTS.addHingeDefaults === 'function') {
              const r = CONSTRAINTS.addHingeDefaults(sc2, {});
              if (r && r.ok) engine = ' + CONSTRAINTS.addHingeDefaults';
            }
          } catch (e) { engine = ' (CONSTRAINTS lỗi: ' + e.message + ' — chỉ lưu metadata)'; } }
        return { ok: true, note: 'limit ' + c.after + ' lưu vào jointLimits' + engine }; }
      case 'ik-chain': {
        if (!sc2.rigAssist) sc2.rigAssist = {};
        if (!sc2.rigAssist.setup) sc2.rigAssist.setup = {};
        if (!sc2.rigAssist.setup.ikChains) sc2.rigAssist.setup.ikChains = [];
        sc2.rigAssist.setup.ikChains.push({ chain: c.chain, bone: c.bone });
        let engine = '';
        if (hasPOLE() && typeof IKPOLE.setEnabled === 'function') { try { const r = IKPOLE.setEnabled(sc2, c.chain, true); if (r && r.ok) engine = ' + IKPOLE.setEnabled'; } catch (e) { /* giữ descriptor */ } }
        return { ok: true, note: 'chuỗi IK ' + c.chain + ' ghi vào rigAssist.setup' + engine }; }
      case 'fk-chain': {
        if (!sc2.rigAssist) sc2.rigAssist = {};
        if (!sc2.rigAssist.setup) sc2.rigAssist.setup = {};
        if (!sc2.rigAssist.setup.fkChains) sc2.rigAssist.setup.fkChains = [];
        sc2.rigAssist.setup.fkChains.push({ chain: c.chain, bone: c.bone });
        let engine = '';
        if (hasIKFK() && typeof IKFKBLEND.setBlend === 'function') { try { const r = IKFKBLEND.setBlend(sc2, c.chain, 0); if (r && (r.ok !== false)) engine = ' + IKFKBLEND.setBlend(FK)'; } catch (e) { /* giữ descriptor */ } }
        return { ok: true, note: 'chuỗi FK ' + c.chain + ' ghi vào rigAssist.setup' + engine }; }
      case 'pole-target': {
        if (!c.targetWorld) return { ok: false, manual: true, reason: 'chưa đo được cực' };
        if (hasPOLE() && typeof IKPOLE.setPole === 'function') {
          try { const r = IKPOLE.setPole(sc2, c.chain, c.targetWorld);
            if (r && r.ok) return { ok: true, note: 'pole ' + c.chain + ' = [' + c.targetWorld.map(v => r3(v)).join(', ') + '] (IKPOLE.setPole)' };
          } catch (e) { return { ok: false, manual: true, reason: 'IKPOLE.setPole lỗi: ' + e.message }; }
        }
        if (!sc2.rigAssist) sc2.rigAssist = {};
        if (!sc2.rigAssist.setup) sc2.rigAssist.setup = {};
        if (!sc2.rigAssist.setup.poles) sc2.rigAssist.setup.poles = {};
        sc2.rigAssist.setup.poles[c.chain] = c.targetWorld;
        return { ok: true, note: 'pole ' + c.chain + ' lưu vào rigAssist.setup (IKPOLE chưa nạp)' }; }
      case 'build-ctrl': {
        if (hasCTRL() && typeof CTRLBONES.build === 'function') {
          try { const r = CTRLBONES.build(sc2, {});
            if (r && r.ok !== false) return { ok: true, note: 'CTRLBONES.build: ' + (r.created ?? r.total ?? '?') + ' CTRL đã dựng' };
            return { ok: false, manual: true, reason: 'CTRLBONES.build báo không dựng được: ' + JSON.stringify(r && r.missing) };
          } catch (e) { return { ok: false, manual: true, reason: 'CTRLBONES.build lỗi: ' + e.message }; }
        }
        return { ok: false, manual: true, reason: 'thiếu CTRLBONES (86)' }; }
      case 'mirror-bone': {
        if (c.joint == null || !hasSK() || !hasM()) return { ok: false, manual: true, reason: 'cần SK + M để gương vị trí world' };
        const roles = SK.roles(sc2);
        const W = SK.worldRest(sc2);
        const P = sc2.nodes.map((_, i) => M.m4pos(W[i]));
        const plane = mirrorPlane(sc2, roles, P);
        if (!plane) return { ok: false, manual: true, reason: 'không xác định được mặt phẳng gương (thiếu hông/cặp vai trò)' };
        // xương trái tương ứng: đổi _R→_L trong tên role — tìm qua roles
        const rightRole = Object.keys(roles).find(k => roles[k] === c.joint);
        if (!rightRole || !/_R$/.test(rightRole)) return { ok: false, manual: true, reason: 'không xác định được vai trò phải của ' + c.bone };
        const leftRole = rightRole.replace(/_R$/, '_L');
        if (roles[leftRole] == null) return { ok: false, manual: true, reason: 'không có xương trái tương ứng (' + leftRole + ')' };
        const lp = P[roles[leftRole]];
        const d = V3.dot(V3.sub(lp, plane.hips), plane.lat);
        const target = V3.sub(lp, V3.scl(plane.lat, 2 * d));
        const r = setWorldPos(sc2, c.joint, target);
        return r.ok ? { ok: true, note: 'gương về [' + target.map(v => r3(v)).join(', ') + ']' } : { ok: false, manual: true, reason: (r.missing || []).join('; ') }; }
      default:
        return { ok: false, manual: true, reason: 'loại thay đổi chưa hỗ trợ tự áp: ' + c.kind };
    }
  }

  /* ================= UNDO ================= */
  function undo() {
    const s = state.undoStack.pop();
    if (!s) return { ok: false, missing: ['không có version nào để hoàn tác'] };
    state.lastResult = null;
    return { ok: true, version: s.version, restored: s.before, name: s.before && s.before.name,
      note: 'Đã hoàn tác version ' + s.version + ' (' + s.name + ') — quay về rig gốc "' + (s.before && s.before.name) + '". Bản sao ' + s.name + ' vẫn còn trong bộ nhớ nếu cần xem lại.' };
  }
  function undoDepth() { return state.undoStack.length; }
  function getVersions() { return state.undoStack.map(s => ({ planId: s.planId, version: s.version, name: s.name, at: s.at })); }

  /* ================= TỰ KIỂM (Node) ================= */
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value, detail) => checks.push({ name, st: ok ? 'PASS' : 'FAIL', value: value || '', detail: detail || '' });
    const hasAnySK = hasSK();
    ck('Module nạp (VERSION ' + VERSION + ', via=' + VIA + ', ai=' + AI_STATUS + ')', true, VERSION);
    ck('Quy tắc trung thực: chưa có model AI nào kết nối', AI_STATUS === 'NOT CONNECTED', AI_STATUS);
    if (!hasAnySK) { ck('Cần module SK để tự kiểm rig thật', false, 'SK chưa nạp — các check sau SKIP'); return finish(checks); }
    let sc;
    try { sc = SK.buildSkeleton('mixamo', 1.78, true); ck('Rig mẫu SK.buildSkeleton(mixamo)', !!sc, (sc.joints || []).length + ' xương'); }
    catch (e) { ck('Rig mẫu SK.buildSkeleton(mixamo)', false, e.message); return finish(checks); }
    // 1 · detection: đủ 15 bộ phận, fingers/toes ghi rõ thiếu (mannequin không có ngón)
    const d = detect(sc);
    ck('Detection liệt kê đủ 15 bộ phận', d.parts.length === 15, d.parts.length + '/15');
    ck('Detection: head/neck/spine/hips/arms/legs found', ['head', 'neck', 'spine', 'hips', 'arms', 'legs'].every(id => d.parts.find(p => p.id === id).status === 'found'),
      d.parts.filter(p => p.status === 'found').map(p => p.id).join(','));
    const fing = d.parts.find(p => p.id === 'fingers');
    ck('Detection KHÔNG bịa ngón tay (mannequin 0 xương ngón → partial 3% theo quy ước RIGCHECK)', fing.status === 'partial' && fing.confidence === 3, 'fingers=' + fing.status + '/' + fing.confidence + ' · ' + fing.note);
    ck('Detection ghi rõ bộ phận không nhận dạng được (rig chỉ có thân trên)', (() => {
      const mini = SK.newScene('mini'); mini.joints = [];
      const add = (name, parent) => { const i = mini.nodes.length; mini.nodes.push({ name, parent, children: [], t: [0, 1, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }); if (parent != null) mini.nodes[parent].children.push(i); mini.joints.push(i); return i; };
      const hips = add('Hips', null); add('Spine', hips); add('Head', mini.nodes.length - 1);
      const dm = detect(mini);
      return dm.undetected.includes('arms') && dm.undetected.includes('legs') && dm.parts.find(p => p.id === 'arms').confidence === 0;
    })(), 'mini rig: arms/legs missing, confidence 0');
    // 2 · quality analysis chạy được + đối chiếu RigClaude
    const q = analyzeQuality(sc);
    ck('Quality analysis chạy được', q.ok && q.findings.length > 0, q.summary);
    ck('Quality: mỗi phát hiện đo được đều ghi luật RigClaude', q.findings.filter(f => f.measured).every(f => f.rigclaude), q.findings.filter(f => f.measured && f.rigclaude).length + '/' + q.findings.filter(f => f.measured).length + ' có luật');
    ck('Quality: retarget PASS trên rig mixamo chuẩn', q.findings.find(f => f.id === 'q-retarget').severity === 'PASS', q.findings.find(f => f.id === 'q-retarget').detail);
    // 3 · propose + preview (không đổi rig)
    const pr = propose(sc, {});
    ck('Propose tạo plan', pr.ok && pr.plan, pr.plan ? pr.plan.summary : (pr.missing || []).join(';'));
    const plan = pr.plan;
    const beforeNames = sc.nodes.map(n => n.name).join('|');
    const pv = preview(plan, sc);
    ck('Preview chạy, không đổi rig', pv.ok && sc.nodes.map(n => n.name).join('|') === beforeNames, pv.groups.reduce((s, g) => s + g.changes.length, 0) + ' thay đổi xem trước');
    ck('Preview có before/after từng change', pv.groups.every(g => g.changes.every(c => c.before !== undefined && c.after !== undefined)), 'ok');
    // 4 · GATE ÂM TÍNH: apply khi chưa duyệt phải bị từ chối + log rõ
    const denied = apply(plan, sc, {});
    ck('GATE ÂM TÍNH: apply khi chưa duyệt bị từ chối', denied.ok === false && denied.blocked && denied.blocked.length > 0, denied.reason);
    ck('GATE ÂM TÍNH: rig gốc không bị đổi sau lần apply bị chặn', sc.nodes.map(n => n.name).join('|') === beforeNames, 'ok');
    ck('GATE ÂM TÍNH: log ghi rõ lần chặn', plan.log.some(l => /CHẶN/.test(l.msg)), plan.log[plan.log.length - 1].msg);
    // 5 · duyệt từng nhóm → apply lên BẢN SAO, gốc nguyên vẹn
    const ap1 = approveGroup(plan, 'naming');
    ck('Duyệt 1 nhóm (naming) chưa mở gate', ap1.ok && plan.status !== 'approved', 'status=' + plan.status);
    const denied2 = apply(plan, sc, {});
    ck('GATE: duyệt 1 nhóm vẫn bị chặn (còn nhóm chưa duyệt)', denied2.ok === false, 'blocked: ' + (denied2.blocked || []).join(','));
    approveAll(plan);
    ck('Duyệt tất cả nhóm → status approved', plan.status === 'approved', plan.status);
    const applied = apply(plan, sc, {});
    ck('Apply sau khi duyệt: OK', applied.ok === true, applied.ok ? ('version ' + applied.version + ' · ' + applied.applied.length + ' thay đổi') : applied.reason);
    if (applied.ok) {
      ck('Apply tạo BẢN SAO, tên mới', applied.scene.name !== sc.name && /_rigassist_v\d+$/.test(applied.scene.name), applied.scene.name);
      ck('Apply KHÔNG đổi rig gốc', sc.nodes.map(n => n.name).join('|') === beforeNames && sc.name.indexOf('_rigassist') < 0, 'gốc: ' + sc.name);
      ck('Apply trả quality before/after', !!applied.qualityAfter, applied.qualityAfter);
      const un = undo();
      ck('Undo khôi phục đúng rig gốc', un.ok && un.restored === sc, 'version ' + (un.version ?? '?'));
      ck('Undo stack rỗng sau khi hoàn tác', undoDepth() === 0, 'depth=' + undoDepth());
    }
    // 6 · rig hỏng: quality bắt được orphan + sai cha + thiếu vai trò
    const broken = cloneScene(sc);
    broken.nodes[broken.nodes.length - 1].parent = 9999; // mồ côi
    const qb = analyzeQuality(broken);
    ck('Quality bắt xương mồ côi trên rig hỏng', qb.findings.some(f => f.id === 'q-orphan' && f.severity === 'FAIL'), 'ok');
    const broken2 = cloneScene(sc);
    const handIdx = broken2.nodes.findIndex(n => /LeftHand$/.test(n.name));
    if (handIdx >= 0) broken2.nodes[handIdx].parent = broken2.nodes.findIndex(n => /Hips$/.test(n.name));
    const qb2 = analyzeQuality(broken2);
    ck('Quality bắt cha sai (tay gắn thẳng vào hông)', qb2.findings.some(f => f.id === 'q-parent' && f.severity === 'WARN'), 'ok');
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length;
      return { pass, fail: cs.length - pass, total: cs.length, checks: cs };
    }
  }

  const api = { VERSION, AI_STATUS, VIA, PARTS, RIGCLAUDE_MAP, ROM, GROUP_DEFS,
    detect, analyzeQuality, qualityReport: analyzeQuality, propose, preview,
    approveGroup, rejectGroup, approveAll, resetApprovals, apply, undo, undoDepth, getVersions, selfCheck };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.RIGASSIST = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RIGASSIST;
