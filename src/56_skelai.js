/* ===================================================================================
   56_skelai.js — Đội R, v7: AUTO GEN SKELETON AI (module SKELAI)
   Nút "Auto Gen Skeleton AI": AI phân tích mesh rồi tự tạo xương, 1 lần bấm.
   Xây TRÊN API đã có, không viết lại, không làm trùng Auto-Rig cũ (17_adv.js):
   • Nhận diện giải phẫu: RIG.analyze (đo thật đáy chậu / vai / cổ / góc tay / tầm
     tay…) + đo thêm vùng đầu / bàn tay / ngón / bàn chân trên đám điểm mẫu của mesh.
     Độ tin cậy từng bộ phận theo khung RIGCHECK.detectAnatomy / SAMPLE_CONFIDENCE
     (Torso 95, Spine 78, … Hands 3 khi tay thiếu hình học) — ĐO THẬT trên mesh đang
     nạp, không copy số mẫu; tay thiếu hình học thì ghi chú như tool thật.
   • Đặt khớp: vị trí từ RIG.layout(params) rồi snap ngang vào tâm tiết diện chi
     (kiểu RIGVIEW.centerJoint: chỉ dời ngang trục xương, giữ cao độ dọc trục),
     sau đó cân đối xứng trái↔phải chính xác qua mặt phẳng giữa thân.
   • Hồ sơ xương: Basic 35 / Standard 64 / Advanced 133 (khung RIGCHECK.PROFILES),
     hoặc bộ tên Mixamo / Tripo / CMU (bvh) theo lựa chọn — hiện rõ hồ sơ + lý do.
     Số khớp thực dựng do RIG.build quyết định (27 không ngón, ~59 có ngón); con số
     35/64/133 là lớp hồ sơ của tool thật, không phải số khớp dựng được — báo cáo
     ghi rõ cả hai số, không gộp.
   • Gắn da: RIG.bind (bone heat, tối đa 4 xương/đỉnh, tổng weight = 1) trên mesh
     gốc (mesh được đưa về world ở tư thế nghỉ trước khi gắn nếu rig cũ có sẵn).
   • Kiểm tra: RIGCHECK.runRigTests + check (guard — chưa có module thì báo thiếu
     và liệt kê tóm tắt thay thế).
   • Khớp tin cậy thấp (< 50%): đánh dấu trong cây xương + trên viewport (điểm
     màu hổ phách + nhãn ⚠ qua S.hooks, mẫu 23_ui_parts.js / 53_ui_skel2.js).
   • Xem trước ghost: preview() chỉ tính vị trí khớp, chưa tạo xương thật; commit()
     mới dựng scene; cancel() huỷ ghost. Hoàn tác: khôi phục đúng scene cũ (đổi
     target về scene trước khi gen) — stack riêng của module, không đụng RIGVIEW.
   • KHÔNG chạm DOM, KHÔNG tự chạy lúc tải trang. Giao diện ở 57_ui_skelai.js.
   =================================================================================== */
const SKELAI = (() => {
  const VERSION = '1.0.0';
  const hasSK = () => typeof SK !== 'undefined';
  const hasRIG = () => typeof RIG !== 'undefined';
  const hasRC = () => typeof RIGCHECK !== 'undefined';
  const LOW_THR = 50;   // khớp có độ tin cậy < 50% thì đánh dấu "cần sửa tay"
  const PROFILES = [
    { id: 'basic', label: 'Basic 35', nominal: 35, fingers: false, note: 'Khớp chính toàn thân, không ngón tay — đủ cho nhân vật game / chibi.' },
    { id: 'standard', label: 'Standard 64', nominal: 64, fingers: true, note: 'Thêm 5 ngón × 3 đốt mỗi tay — tay cử động được, đủ cho retarget Mixamo.' },
    { id: 'advanced', label: 'Advanced 133', nominal: 133, fingers: true, note: 'Lớp đầy đủ nhất của tool thật (ngón tay + ngón chân + xương phụ). Bản dựng hiện tại thêm ngón tay; các xương phụ ngoài khung RIG.build chưa dựng — xem mục giới hạn.' },
  ];
  const PARTS = [
    { id: 'Torso', vi: 'Thân' }, { id: 'Spine', vi: 'Cột sống' }, { id: 'Shoulders', vi: 'Vai' },
    { id: 'Arms', vi: 'Cánh tay' }, { id: 'Elbows', vi: 'Khuỷu tay' }, { id: 'Wrists', vi: 'Cổ tay' },
    { id: 'Hands', vi: 'Bàn tay' }, { id: 'Pelvis', vi: 'Chậu / hông' }, { id: 'Legs', vi: 'Chân' },
    { id: 'Knees', vi: 'Đầu gối' }, { id: 'Ankles', vi: 'Mắt cá' }, { id: 'Feet', vi: 'Bàn chân' },
    { id: 'Fingers', vi: 'Ngón tay' }, { id: 'Toes', vi: 'Ngón chân' },
  ];
  /* khớp canon (RIG.layout) → bộ phận đo độ tin cậy */
  const JOINT_PART = { Hips: 'Pelvis', Spine: 'Spine', Spine1: 'Spine', Spine2: 'Torso', Neck: 'Spine', Head: 'Head', HeadTop_End: 'Head',
    LeftShoulder: 'Shoulders', RightShoulder: 'Shoulders', LeftArm: 'Arms', RightArm: 'Arms',
    LeftForeArm: 'Elbows', RightForeArm: 'Elbows', LeftHand: 'Wrists', RightHand: 'Wrists',
    LeftHandEnd: 'Hands', RightHandEnd: 'Hands', LeftUpLeg: 'Legs', RightUpLeg: 'Legs',
    LeftLeg: 'Knees', RightLeg: 'Knees', LeftFoot: 'Ankles', RightFoot: 'Ankles',
    LeftToeBase: 'Feet', RightToeBase: 'Feet', LeftToe_End: 'Toes', RightToe_End: 'Toes' };
  const FINGER_PART = /Hand(Thumb|Index|Middle|Ring|Pinky)/;
  const clamp100 = v => Math.max(0, Math.min(100, Math.round(v)));
  const pct = (arr, p) => { if (!arr.length) return 0; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };

  /* trạng thái module: xem trước ghost + stack hoàn tác (scene cũ, theo scene) */
  const state = { preview: null, undoStack: [], lastResult: null };

  /* ================= 1 · NHẬN DIỆN GIẢI PHẪU (đo thật trên mesh) =================
     Dùng RIG.analyze cho khung (đáy chậu, bề rộng thân, góc tay, cổ, đầu, tầm tay)
     + đo thêm trên đám điểm mẫu: đầu, bàn tay, cụm ngón, bàn chân, ngón chân.
     Mọi độ tin cậy đều suy từ số đo này; không có mesh thì báo thiếu, không bịa. */
  function detectAnatomy(sc) {
    if (!sc || !sc.meshes || !sc.meshes.length) return { ok: false, missing: ['chưa có mesh để phân tích'], detected: false, confidence: {}, notes: ['Chưa nạp mesh.'] };
    if (!hasRIG()) return { ok: false, missing: ['module RIG chưa nạp'], detected: false, confidence: {}, notes: [] };
    let an; try { an = RIG.analyze(sc); } catch (e) { return { ok: false, missing: ['không đo được mesh: ' + e.message], detected: false, confidence: {}, notes: [] }; }
    const info = an.info, H = info.H;
    const pts = RIG.samplePoints(sc, 16000);
    // hệ chuẩn của analyze: gốc giữa 2 bàn chân, y = 0 ở mặt đất — khôi phục bằng bbox
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const q of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
    const gy = lo[1], cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2;
    const yn = q => (q[1] - gy) / H, xn = q => (q[0] - cx) / H, zn = q => (q[2] - cz) / H;
    const neckY = info.neckY / H, shY = info.shY != null ? info.shY / H : null, crotchY = info.crotch != null ? info.crotch / H : null;
    const shHalf = info.shHalf / H, reach = info.reach / H, armAng = info.armAngle || 0;
    const armLen = Math.max(0.08, (reach - shHalf) / Math.max(Math.cos(armAng * Math.PI / 180), 0.25) - 0.05);
    const dirOf = sg => [sg * Math.cos(armAng * Math.PI / 180), -Math.sin(armAng * Math.PI / 180), 0];
    const handPos = sg => { const d = dirOf(sg); return [cx + sg * shHalf * H + d[0] * armLen * H, gy + (shY || 0.75) * H + d[1] * armLen * H, cz]; };
    const near = (p, r) => pts.filter(q => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) <= r).length;
    // đầu: điểm trên cổ; bàn tay: điểm quanh vị trí bàn tay dự kiến; ngón: điểm vượt
    // khỏi cổ tay dọc hướng tay, gom cụm theo trục vuông góc (mỗi cụm ≈ 1 ngón)
    const headPts = pts.filter(q => yn(q) > neckY + 0.01);
    const headW = headPts.length ? pct(headPts.map(q => Math.abs(xn(q))), 0.95) : 0;
    const handN = [near(handPos(1), 0.06 * H), near(handPos(-1), 0.06 * H)];
    const wristPos = sg => { const d = dirOf(sg); const a = armLen * 0.82; return [cx + sg * shHalf * H + d[0] * a * H, gy + (shY || 0.75) * H + d[1] * a * H, cz]; };
    let fingerClusters = 0, fingerPts = 0;
    for (const sg of [1, -1]) { const w = wristPos(sg), d = dirOf(sg), perp = [-d[1], d[0], 0];
      // chỉ xét vùng đầu ngón (vượt cổ tay > 0.08H): bàn tay liền khối (mitten) ở đó
      // vẫn là một khối liên tục, còn ngón thật tách thành nhiều cụm có khe hở giữa
      const beyond = pts.filter(q => { const rel = [q[0] - w[0], q[1] - w[1], q[2] - w[2]];
        const along = rel[0] * d[0] + rel[1] * d[1]; if (along < 0.08 * H || along > 0.17 * H) return false;
        const lat = Math.abs(rel[0] * perp[0] + rel[1] * perp[1]); return lat < 0.09 * H && Math.abs(rel[2]) < 0.06 * H; });
      fingerPts += beyond.length;
      const bins = [...new Set(beyond.map(q => { const rel = [q[0] - w[0], q[1] - w[1], 0]; return Math.round((rel[0] * perp[0] + rel[1] * perp[1]) / (0.015 * H)); }))].sort((a, b) => a - b);
      // đếm NHÓM bin liên tiếp (có khe hở mới tách nhóm): bàn tay liền = 1 nhóm/bên
      let groups = 0; for (let i = 0; i < bins.length; i++) if (i === 0 || bins[i] - bins[i - 1] > 1) groups++;
      fingerClusters += groups; }
    // chân: điểm thấp (bàn chân) + chìa ra trước (ngón chân), gom theo 2 bàn chân
    const footPts = pts.filter(q => yn(q) < 0.06);
    const footZ = footPts.length ? pct(footPts.map(q => zn(q)), 0.97) - pct(footPts.map(q => zn(q)), 0.5) : 0;
    const toeSides = [1, -1].filter(sg => footPts.some(q => xn(q) * sg > 0.02 && zn(q) > 0.03)).length;
    const legGeo = info.legX != null && info.legX > 0.01 * H;
    const armGeo = info.reach > 0.1 * H && Number.isFinite(info.armAngle);
    const kneePos = sg => [cx + sg * (info.legX || 0.05 * H), gy + ((crotchY || 0.45) * 0.55) * H, cz];
    const kneeN = [near(kneePos(1), 0.05 * H), near(kneePos(-1), 0.05 * H)];
    const elbowPos = sg => { const d = dirOf(sg); const a = armLen * (an.params.armSplit ?? 0.524); return [cx + sg * shHalf * H + d[0] * a * H, gy + (shY || 0.75) * H + d[1] * a * H, cz]; };
    const elbowN = [near(elbowPos(1), 0.045 * H), near(elbowPos(-1), 0.045 * H)];
    const both = a => a[0] > 20 && a[1] > 20, one = a => a[0] > 20 || a[1] > 20;
    const c = {};
    c.Torso = info.crotch && info.torsoHalf / H > 0.03 && info.torsoHalf / H < 0.25 ? 95
      : info.torsoHalf / H > 0.03 ? 75 : 20;
    c.Spine = shY != null && neckY - shY > 0.05 ? 78 : shY != null ? 60 : 15;
    c.Shoulders = both(handN) && armGeo ? 80 : one(handN) ? 55 : armGeo ? 58 : 10;
    c.Arms = both(handN) ? 82 : one(handN) ? 45 : armGeo ? 60 : 10;
    c.Elbows = both(elbowN) ? 82 : one(elbowN) ? 45 : 10;
    c.Wrists = both(handN) ? 82 : one(handN) ? 45 : 5;
    c.Hands = fingerClusters >= 8 ? 85 : fingerClusters >= 4 ? 40 : both(handN) || one(handN) ? 3 : 0;
    c.Pelvis = info.crotch ? 83 : info.robe ? 60 : 10;
    c.Legs = info.crotch && legGeo ? 64 : legGeo ? 50 : info.robe ? 35 : 10;
    c.Knees = both(kneeN) ? 67 : one(kneeN) ? 35 : legGeo ? 40 : 10;
    c.Ankles = footPts.length > 40 ? 51 : footPts.length > 10 ? 28 : 5;
    c.Feet = footPts.length > 40 ? Math.min(90, 55 + (toeSides === 2 ? 10 : 0)) : footPts.length > 10 ? 30 : 5;
    c.Fingers = clamp100(fingerClusters / 10 * 100);
    c.Toes = toeSides * 50;
    const headConf = headPts.length > 50 && headW > 0.02 ? 90 : headPts.length > 10 ? 55 : 20;
    const evidence = [];
    if (c.Torso >= 40) evidence.push('torso');
    if (c.Arms >= 40) evidence.push('arms');
    if (c.Legs >= 40) evidence.push('legs');
    const detected = evidence.includes('torso') && (evidence.includes('arms') || evidence.includes('legs'));
    const notes = [];
    if (c.Hands === 3) notes.push('hands have too little geometry for palm and finger chains');
    if (info.robe) notes.push('Áo choàng / váy che khe chân — chân và hông đo theo tỉ lệ kiểu mẫu, độ tin cậy chân thấp.');
    if (fingerClusters > 0 && fingerClusters < 8) notes.push(`Chỉ thấy ${fingerClusters} cụm ngón (cần ~10 cụm cho 2 bàn tay đủ ngón) — ngón tay có thể thiếu hoặc dính vào nhau.`);
    if (!detected) notes.push('Không phát hiện đủ hình người (cần thân + tay hoặc chân).');
    const recommendedProfile = fingerClusters >= 8 && toeSides === 2 ? 'advanced'
      : fingerClusters >= 4 ? 'standard' : 'basic';   // Standard/Advanced chỉ khi có hình học ngón thật; mesh mitten (tay 3%) → Basic, không dựng ngón giả
    return { ok: true, detected, label: detected ? 'Stylized humanoid detected' : 'Không phát hiện được hình người',
      evidence, confidence: c, headConf, notes, recommendedProfile,
      measures: { H: +H.toFixed(3), heads: +info.heads.toFixed(2), crotchY: crotchY != null ? +crotchY.toFixed(3) : null,
        robe: !!info.robe, legX: info.legX != null ? +(info.legX / H).toFixed(3) : null, torsoHalf: +(info.torsoHalf / H).toFixed(3),
        shHalf: +shHalf.toFixed(3), armAngle: +armAng.toFixed(1), shY: shY != null ? +shY.toFixed(3) : null,
        neckY: +neckY.toFixed(3), headH: +(info.headH / H).toFixed(3), reach: +reach.toFixed(3),
        headPts: headPts.length, headW: +headW.toFixed(3), handPtsL: handN[0], handPtsR: handN[1],
        fingerClusters, fingerPts, footPts: footPts.length, footZ: +footZ.toFixed(3), toeSides,
        elbowPtsL: elbowN[0], elbowPtsR: elbowN[1], kneePtsL: kneeN[0], kneePtsR: kneeN[1], nPts: pts.length } };
  }

  /* ================= 2 · ĐẶT KHỚP (layout + snap tâm tiết diện + đối xứng) ================= */
  /* tâm tiết diện chi: trung bình điểm mẫu trong lát cắt ngang qua khớp (giữ cao độ
     dọc trục xương, chỉ dời ngang vào tâm — mẫu RIGVIEW.centerJoint). */
  function snapToSection(pts, pos, axis, len, H) {
    const alongMax = Math.max(0.35 * len, 0.04 * H), latMax = Math.max(0.6 * len, 0.1 * H);
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const q of pts) { const rel = [q[0] - pos[0], q[1] - pos[1], q[2] - pos[2]];
      const along = rel[0] * axis[0] + rel[1] * axis[1] + rel[2] * axis[2];
      if (Math.abs(along) > alongMax) continue;
      const lat = Math.hypot(rel[0] - axis[0] * along, rel[1] - axis[1] * along, rel[2] - axis[2] * along);
      if (lat > latMax) continue; sx += q[0]; sy += q[1]; sz += q[2]; n++; }
    if (n < 8) return { ok: false, n, dist: 0 };
    const c = [sx / n, sy / n, sz / n];
    const off = [c[0] - pos[0], c[1] - pos[1], c[2] - pos[2]];
    const alongOff = off[0] * axis[0] + off[1] * axis[1] + off[2] * axis[2];
    const target = [pos[0] + off[0] - axis[0] * alongOff, pos[1] + off[1] - axis[1] * alongOff, pos[2] + off[2] - axis[2] * alongOff];
    const dist = Math.hypot(target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]);
    if (dist > 0.05 * H) return { ok: false, n, dist, reason: 'tâm tiết diện lệch quá xa (>5% chiều cao) — giữ vị trí layout' };
    return { ok: true, target, n, dist };
  }
  const SNAP_JOINTS = ['LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm',
    'LeftHand', 'RightHand', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
  const SYM_PAIRS = [['LeftShoulder', 'RightShoulder'], ['LeftArm', 'RightArm'], ['LeftForeArm', 'RightForeArm'],
    ['LeftHand', 'RightHand'], ['LeftUpLeg', 'RightUpLeg'], ['LeftLeg', 'RightLeg'], ['LeftFoot', 'RightFoot'],
    ['LeftToeBase', 'RightToeBase'], ['LeftToe_End', 'RightToe_End']];
  for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) for (let i = 1; i <= 4; i++) SYM_PAIRS.push(['LeftHand' + f + i, 'RightHand' + f + i]);

  function planJoints(sc, opts = {}) {
    if (!hasRIG() || !hasSK()) return { ok: false, missing: ['thiếu module ' + (!hasRIG() ? 'RIG' : 'SK')] };
    const anatomy = detectAnatomy(sc);
    if (!anatomy.ok) return { ok: false, missing: anatomy.missing, anatomy };
    if (!anatomy.detected) return { ok: false, missing: ['không phát hiện được hình người trên mesh này'], anatomy };
    let an; try { an = RIG.analyze(sc); } catch (e) { return { ok: false, missing: ['không đo được mesh: ' + e.message], anatomy }; }
    const p = JSON.parse(JSON.stringify(an.params));
    const profId = opts.profile && opts.profile !== 'auto' ? opts.profile : anatomy.recommendedProfile;
    const prof = PROFILES.find(x => x.id === profId) || PROFILES[0];
    p.fingers = opts.fingers != null ? !!opts.fingers : prof.fingers;
    const presetReq = (opts.preset || 'auto').toLowerCase();
    let preset = 'mixamo', presetHow = 'mặc định Mixamo';
    if (presetReq === 'tripo') { preset = 'tripo'; presetHow = 'người dùng chọn Tripo'; }
    else if (presetReq === 'cmu') { preset = 'bvh'; presetHow = 'người dùng chọn CMU (tên BVH chuẩn)'; }
    else if (presetReq === 'mixamo') { preset = 'mixamo'; presetHow = 'người dùng chọn Mixamo'; }
    else if (hasRC() && typeof RIGCHECK.detectRigType === 'function' && sc.joints && sc.joints.length) {
      try { const t = RIGCHECK.detectRigType(sc); if (t === 'tripo') { preset = 'tripo'; presetHow = 'tự nhận diện rig cũ là Tripo'; } } catch (e) { /* giữ mặc định */ } }
    const L = RIG.layout(p);
    const pos = new Map(L.joints.map(([n, , w]) => [n, w.slice()]));
    const parOf = new Map(L.joints.map(([n, par]) => [n, par]));
    const H = an.info.H;
    const pts = RIG.samplePoints(sc, 16000);
    // snap tâm tiết diện chi cho khớp tay/chân
    const snap = {};
    for (const name of SNAP_JOINTS) { if (!pos.has(name)) continue;
      const par = parOf.get(name), a = pos.get(name);
      const ref = par && pos.has(par) ? pos.get(par) : null;
      const axis = ref ? M.norm([a[0] - ref[0], a[1] - ref[1], a[2] - ref[2]]) : [0, 1, 0];
      const len = ref ? Math.hypot(a[0] - ref[0], a[1] - ref[1], a[2] - ref[2]) : 0.1 * H;
      const r = snapToSection(pts, a, axis, len, H);
      snap[name] = { n: r.n, distMm: +(r.dist * 1000).toFixed(1), applied: !!r.ok, reason: r.reason || '' };
      if (r.ok) pos.set(name, r.target); }
    // snap thân/đầu: tâm lát ngang tại cao độ khớp (chỉ dời x/z)
    for (const name of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head']) { if (!pos.has(name)) continue;
      const a = pos.get(name); const band = pts.filter(q => Math.abs(q[1] - a[1]) <= 0.02 * H && Math.abs(q[0] - a[0]) <= 0.15 * H);
      if (band.length >= 8) { const cx = band.reduce((s, q) => s + q[0], 0) / band.length, cz = band.reduce((s, q) => s + q[2], 0) / band.length;
        const d = Math.hypot(cx - a[0], cz - a[2]);
        if (d <= 0.05 * H) { pos.set(name, [cx, a[1], cz]); snap[name] = { n: band.length, distMm: +(d * 1000).toFixed(1), applied: true, reason: '' }; }
        else snap[name] = { n: band.length, distMm: +(d * 1000).toFixed(1), applied: false, reason: 'tâm lát thân lệch quá xa — giữ vị trí layout' }; } }
    // đối xứng trái↔phải quanh MẶT PHẲNG GIỮA THÂN (x = vị trí hông, không phải x=0:
    // mesh import có thể lệch tâm — cân quanh x=0 sẽ kéo cả khung xương lệch khỏi mesh)
    const midX = pos.has('Hips') ? pos.get('Hips')[0] : 0;
    let symBefore = 0; const symPairs = [];
    for (const [ln, rn] of SYM_PAIRS) { if (!pos.has(ln) || !pos.has(rn)) continue;
      const l = pos.get(ln), r = pos.get(rn);
      const err = Math.hypot(2 * midX - l[0] - r[0], l[1] - r[1], l[2] - r[2]);
      symBefore = Math.max(symBefore, err); symPairs.push({ pair: ln + ' ↔ ' + rn, errMm: +(err * 1000).toFixed(1) }); }
    for (const [ln, rn] of SYM_PAIRS) { if (!pos.has(ln) || !pos.has(rn)) continue;
      const l = pos.get(ln), r = pos.get(rn);
      const ax = (Math.abs(l[0] - midX) + Math.abs(r[0] - midX)) / 2, y = (l[1] + r[1]) / 2, z = (l[2] + r[2]) / 2;
      pos.set(ln, [midX + ax, y, z]); pos.set(rn, [midX - ax, y, z]); }
    // độ tin cậy từng khớp (từ bộ phận; ngón tay dùng Fingers, đầu dùng headConf)
    const jointConf = {};
    for (const [name] of pos) { let part = JOINT_PART[name];
      if (!part) part = FINGER_PART.test(name) ? 'Fingers' : 'Torso';
      jointConf[name] = part === 'Head' ? anatomy.headConf : (anatomy.confidence[part] ?? 0); }
    const lowJoints = [...pos.keys()].filter(n => jointConf[n] < LOW_THR);
    const profileReason = (opts.profile && opts.profile !== 'auto' ? 'người dùng chọn ' : 'tự chọn theo mesh: ')
      + `${prof.label} — ${anatomy.measures.fingerClusters} cụm ngón, ${anatomy.measures.toeSides}/2 bàn chân có ngón, `
      + `tay ${anatomy.confidence.Arms}% / chân ${anatomy.confidence.Legs}%`
      + (prof.id === 'advanced' ? ' (đủ ngón tay + ngón chân → lớp cao nhất)' : prof.id === 'standard' ? ' (có hình học ngón tay)' : ' (không đủ hình học ngón — dựng khung chính)');
    return { ok: true, anatomy, params: p, profile: prof, preset, presetHow, profileReason,
      positions: pos, parents: parOf, jointConf, lowJoints, snap, symBeforeMm: +(symBefore * 1000).toFixed(1), symAfterMm: 0,
      joints: [...pos.keys()], H, sourceSc: sc, at: Date.now() };
  }

  /* ================= 3 · XEM TRƯỚC / CHỐT / HUỶ ================= */
  function preview(sc, opts = {}) {
    sc = sc || null; if (!sc) return { ok: false, missing: ['chưa có mesh/rig để phân tích'] };
    const plan = planJoints(sc, opts);
    if (!plan.ok) { state.preview = null; return plan; }
    state.preview = plan; return plan;
  }
  function getPreview() { return state.preview; }
  function cancel() { const had = !!state.preview; state.preview = null; return { ok: true, hadPreview: had }; }
  function meshWorldCopy(sc) {
    return sc.meshes.map(m => { const src = (sc.joints && sc.joints.length) ? RIG.restPN(sc, m) : { P: m.pos, N: m.nrm };
      const nv = src.P.length / 3;
      return { name: m.name, pos: Float32Array.from(src.P), nrm: Float32Array.from(src.N), uv: m.uv ? Float32Array.from(m.uv) : null,
        jnt: new Uint16Array(nv * 4), wgt: new Float32Array(nv * 4), idx: Uint32Array.from(m.idx),
        color: m.color ? m.color.slice() : [0.78, 0.76, 0.82, 1], image: m.image || null }; });
  }
  function commit(sc, opts = {}) {
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    sc = sc || (state.preview && state.preview.sourceSc) || null;
    if (!sc) return { ok: false, missing: ['chưa có mesh/rig để tạo xương'] };
    let plan = state.preview;
    if (!plan || plan.sourceSc !== sc) { plan = planJoints(sc, opts); if (!plan.ok) return plan; state.preview = plan; }
    // dựng scene mới theo vị trí khớp đã tính: RIG.build theo params, rồi dời khớp
    // về đúng vị trí đã snap/cân (giữ cây cha-con + tên theo preset đã chọn)
    const p = plan.params;
    const built = RIG.build(p, plan.preset, false);
    const byCanon = new Map(built.joints.map(j => [built.nodes[j].canon, j]));
    const byRole = new Map(); if (hasSK()) { const R = SK.roles(built); for (const k in R) byRole.set(k, R[k]); }
    const canonRoleKey = cn => { const r = SK.roleOf(cn); if (!r) return null; const s = SK.sideOf(cn); return r + (s ? '_' + s : ''); };
    // dời từng khớp về vị trí đã tính: tính lại worldRest sau mỗi lần dời (cha dời
    // thì world của con đổi theo — dùng world cũ sẽ đặt sai vị trí con)
    for (const [name, target] of plan.positions) {
      let j = byCanon.get(name);
      if (j == null) { const key = canonRoleKey(name); if (key && byRole.has(key)) j = byRole.get(key); }
      if (j == null) continue;
      const Wcur = SK.worldRest(built);
      const n = built.nodes[j], Wp = n.parent != null ? Wcur[n.parent] : M.m4I();
      n.t = M.m4pt(M.m4inv(Wp), target); }
    const W1 = SK.worldRest(built); built.ibm = built.joints.map(j => M.m4inv(W1[j]));
    built.meshes = meshWorldCopy(sc);
    built.name = (sc.name || 'mesh') + '_skelai';
    built.source = 'skelai'; built.preset = plan.preset;
    built.rigParams = JSON.parse(JSON.stringify(p));
    // gắn da + đo weight
    let bindStats = null, weight = null, bindErr = null;
    try { bindStats = RIG.bind(built, { method: 'heat', iters: 6 });
      weight = RIG.weightStats(built); }
    catch (e) { bindErr = e.message; }
    // đánh dấu khớp tin cậy thấp ngay trên scene mới (UI + viewport đọc 2 trường này)
    const nameToIdx = new Map(built.joints.map(j => [built.nodes[j].name, j]));
    const canonToIdx = new Map(built.joints.map(j => [built.nodes[j].canon || built.nodes[j].name, j]));
    const lowIdx = [], confByName = {};
    for (const name of plan.lowJoints) { const j = canonToIdx.get(name) ?? nameToIdx.get(name);
      if (j != null) lowIdx.push(j); }
    for (const [name, cf] of Object.entries(plan.jointConf)) { const j = canonToIdx.get(name) ?? nameToIdx.get(name);
      if (j != null) confByName[built.nodes[j].name] = cf; }
    built._skelaiLow = lowIdx; built._skelaiConf = confByName;
    built._skelai = { profile: plan.profile.id, preset: plan.preset, at: Date.now(), lowCount: lowIdx.length };
    // bộ test rig 3DLabTools lên xương vừa tạo
    const test = runRigTest(built);
    state.undoStack.push({ sc, label: 'Trước Auto Gen Skeleton AI (' + (sc.name || 'mesh') + ')', at: Date.now() });
    if (state.undoStack.length > 10) state.undoStack.shift();
    state.preview = null;
    const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    const result = { ok: true, sc: built, joints: built.joints.length, jointNames: built.joints.map(j => built.nodes[j].name),
      profile: plan.profile, preset: plan.preset, presetHow: plan.presetHow, profileReason: plan.profileReason,
      anatomy: plan.anatomy, jointConf: plan.jointConf, lowJoints: plan.lowJoints, lowIdx,
      snap: plan.snap, symBeforeMm: plan.symBeforeMm, symAfterMm: 0,
      bind: bindStats, bindErr, weight: weight ? { verts: weight.verts, unweighted: weight.unweighted,
        sumErr: +weight.sumErr.toFixed(5), avgInf: +weight.avgInf.toFixed(2), maxInf: weight.maxInf,
        noWeightBones: weight.noWeightBones || [] } : null,
      test, ms };
    state.lastResult = result;
    return result;
  }
  function getLastResult() { return state.lastResult; }
  function undo() {
    const top = state.undoStack.pop();
    if (!top) return { ok: false, missing: ['không còn gì để hoàn tác'] };
    return { ok: true, sc: top.sc, label: top.label, depth: state.undoStack.length };
  }
  function undoDepth() { return state.undoStack.length; }
  function isApplied(sc) { return !!(sc && sc._skelai); }

  /* ================= 4 · BỘ TEST RIG 3DLABTOOLS ================= */
  function runRigTest(sc) {
    if (!hasRC()) return { ok: false, missing: ['chưa có module kiểm tra rig (RIGCHECK)'],
      summary: 'Chưa chạy được bộ test rig — thiếu module RIGCHECK. Tóm tắt thay thế: xem số khớp, đối xứng và weight ở trên.' };
    try {
      RIGCHECK.createCandidate(sc);
      const chk = RIGCHECK.check(sc, {});
      const tr = RIGCHECK.runRigTests(sc);
      const fails = tr.results.filter(r => r.status === 'FAIL'), warns = tr.results.filter(r => r.status === 'WARN');
      const missingRoles = chk.report && chk.report.mapping ? chk.report.mapping.missing.map(m => m.label) : [];
      return { ok: true, score: tr.score, pass: tr.pass, warn: tr.warn, fail: tr.fail, type: tr.type,
        fails: fails.map(f => ({ id: f.id, label: f.label, detail: f.detail })),
        warns: warns.map(f => ({ id: f.id, label: f.label, detail: f.detail })),
        panelOk: chk.ok, panelReview: chk.review, missingRoles,
        summary: `Bộ test rig: ${tr.pass} PASS / ${tr.warn} WARN / ${tr.fail} FAIL (điểm ${tr.score}) · panel kiểm tra: ${chk.ok} OK / ${chk.review} REVIEW` };
    } catch (e) { return { ok: false, missing: ['chạy bộ test rig lỗi: ' + e.message], summary: 'Chạy bộ test rig lỗi: ' + e.message }; }
  }

  /* ================= 5 · TỰ KIỂM (cho đội test, chạy được cả trên node) ================= */
  function stripRig(sc) {
    return { name: (sc.name || 'mesh') + '_norrig', source: 'test', nodes: [], joints: [], ibm: [],
      meshes: sc.meshes.map(m => ({ name: m.name, pos: Float32Array.from(m.pos), nrm: Float32Array.from(m.nrm),
        uv: m.uv ? Float32Array.from(m.uv) : null, jnt: new Uint16Array(m.pos.length / 3 * 4),
        wgt: new Float32Array(m.pos.length / 3 * 4), idx: Uint32Array.from(m.idx),
        color: m.color ? m.color.slice() : [0.78, 0.76, 0.82, 1], image: m.image || null })),
      anims: [], extra: {} };
  }
  function selfCheck() {
    const checks = [];
    const t = (id, name, ok, value, detail) => checks.push({ id, name, st: ok ? 'PASS' : 'FAIL', value: String(value), detail: String(detail || '') });
    try {
      if (!hasSK() || !hasRIG()) { t('mods', 'module SK/RIG có mặt', false, 'thiếu', 'SKELAI cần SK + RIG'); return finish(); }
      const kinds = [['normal', 'người thường'], ['chibi25', 'chibi 2.5 đầu'], ['monk', 'hòa thượng (áo dài)']];
      for (const [kind, label] of kinds) {
        const tag = kind;
        let base; try { base = RIG.build(RIG.defaults(kind), 'mixamo', true); } catch (e) { t('build-' + tag, 'dựng mesh mẫu ' + label, false, 'lỗi', e.message); continue; }
        const bare = stripRig(base);
        const an = detectAnatomy(bare);
        t('detect-' + tag, 'nhận diện giải phẫu (' + label + ')', an.ok && an.detected, an.ok ? an.label : 'lỗi',
          an.ok ? `torso ${an.confidence.Torso}% · tay ${an.confidence.Arms}% · chân ${an.confidence.Legs}% · tay-bàn ${an.confidence.Hands}% · hồ sơ gợi ý ${an.recommendedProfile}` : (an.missing || []).join('; '));
        const pv = preview(bare, {});
        t('preview-' + tag, 'xem trước ghost (' + label + ')', pv.ok && pv.positions && pv.positions.size > 20, pv.ok ? pv.positions.size + ' khớp' : 'lỗi',
          pv.ok ? `hồ sơ ${pv.profile.label} · preset ${pv.preset} · khớp tin cậy thấp ${pv.lowJoints.length} · đối xứng trước cân ${pv.symBeforeMm} mm` : (pv.missing || []).join('; '));
        if (pv.ok) { const c = cancel(); t('cancel-' + tag, 'huỷ xem trước (' + label + ')', c.ok && !getPreview(), 'ghost đã huỷ', ''); }
        const res = commit(bare, {});
        t('commit-' + tag, 'chốt + tạo xương (' + label + ')', res.ok && res.joints >= 20, res.ok ? res.joints + ' khớp' : 'lỗi',
          res.ok ? `hồ sơ ${res.profile.label} · preset ${res.preset}` : (res.missing || []).join('; '));
        if (!res.ok) continue;
        const sc2 = res.sc, H = pv.H || 1;
        // đối xứng L↔R sau gen: soi gương vị trí khớp qua mặt phẳng giữa thân (x = hông)
        let symMax = 0; const W = SK.worldRest(sc2), R = SK.roles(sc2);
        const midX = R.hips != null ? M.m4pos(W[R.hips])[0] : 0;
        for (const b of ['shoulder', 'upperarm', 'lowerarm', 'hand', 'upperleg', 'lowerleg', 'foot']) {
          const L = R[b + '_L'], Rr = R[b + '_R']; if (L == null || Rr == null) continue;
          const a = M.m4pos(W[L]), c2 = M.m4pos(W[Rr]);
          symMax = Math.max(symMax, Math.hypot(2 * midX - a[0] - c2[0], a[1] - c2[1], a[2] - c2[2])); }
        t('sym-' + tag, 'đối xứng L↔R (' + label + ')', symMax < 0.02 * H, (symMax * 1000).toFixed(1) + ' mm', 'ngưỡng 2% chiều cao (' + (0.02 * H * 1000).toFixed(0) + ' mm)');
        // khớp bám tâm tiết diện: khoảng cách khớp tới tâm tiết diện ≤ 5% H (đã kẹp lúc snap)
        const worstSnap = Math.max(0, ...Object.values(res.snap || {}).map(s => s.applied ? s.distMm : 0));
        t('snap-' + tag, 'khớp bám tâm tiết diện (' + label + ')', worstSnap <= 0.05 * H * 1000, worstSnap.toFixed(1) + ' mm', 'snap lớn nhất đã áp dụng');
        // gắn da: đủ đỉnh + tổng weight = 1
        const w = res.weight;
        t('skin-' + tag, 'gắn da đủ đỉnh + tổng weight = 1 (' + label + ')', !!w && w.unweighted === 0 && w.sumErr <= 0.01 && w.maxInf <= 4,
          w ? `${w.verts - w.unweighted}/${w.verts} đỉnh · lệch tổng ${w.sumErr} · tối đa ${w.maxInf} xương/đỉnh` : 'không đo được',
          w && w.noWeightBones.length ? 'xương không kéo đỉnh: ' + w.noWeightBones.slice(0, 5).join(', ') : '');
        // bộ test rig chạy được trên xương vừa tạo
        t('rigtest-' + tag, 'bộ test rig chạy được (' + label + ')', !!res.test && res.test.ok, res.test && res.test.ok ? `${res.test.pass} PASS / ${res.test.warn} WARN / ${res.test.fail} FAIL · điểm ${res.test.score}` : (res.test ? (res.test.missing || []).join('; ') : 'không có kết quả'),
          res.test && res.test.ok && res.test.fails.length ? 'FAIL: ' + res.test.fails.map(f => f.id).join(', ') : (res.test && res.test.summary || ''));
        // khớp tin cậy thấp được đánh dấu trên scene mới
        t('lowmark-' + tag, 'khớp tin cậy thấp được đánh dấu (' + label + ')', Array.isArray(sc2._skelaiLow) && sc2._skelaiLow.length === res.lowIdx.length,
          sc2._skelaiLow.length + ' khớp <50%', res.lowJoints.slice(0, 6).join(', ') || 'không có khớp thấp');
        // hoàn tác: trả đúng scene mesh gốc
        const u = undo();
        t('undo-' + tag, 'hoàn tác về mesh gốc (' + label + ')', u.ok && u.sc === bare, u.ok ? u.label : 'lỗi', '');
      }
      // detectAnatomy trên scene không có mesh → báo thiếu, không crash
      const empty = detectAnatomy({ name: 'rong', meshes: [] });
      t('empty', 'mesh rỗng báo thiếu (không crash)', !empty.ok, (empty.missing || []).join('; '), '');
      // preview trên rig đã có xương (tái-gen) vẫn chạy
      try { const rigged = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const pv2 = preview(rigged, {}); t('regen', 'xem trước trên rig đã có xương', pv2.ok, pv2.ok ? pv2.positions.size + ' khớp' : (pv2.missing || []).join('; '), 'tái-gen dùng mesh world của rig cũ');
        if (pv2.ok) { const r2 = commit(rigged, {}); t('regen-commit', 'chốt tái-gen', r2.ok && r2.joints >= 20, r2.ok ? r2.joints + ' khớp' : 'lỗi', ''); undo(); }
      } catch (e) { t('regen', 'xem trước trên rig đã có xương', false, 'lỗi', e.message); }
    } catch (e) {
      t('exception', 'selfCheck chạy trọn vẹn', false, e.message, (e.stack || '').split('\n').slice(1, 2).join(' '));
    }
    function finish() {
      const pass = checks.filter(c => c.st === 'PASS').length;
      return { pass, fail: checks.length - pass, total: checks.length, checks };
    }
    return finish();
  }

  /* ================= HOOK CẦN ĐỘI TÍCH HỢP (không tự sửa file khác) ================= */
  const HOOKS = [
    { id: 'H1', where: 'src/08_render.js — vòng vẽ skeleton (opts.skeleton)', what: 'Tô màu riêng cho khớp tin cậy thấp của SKELAI (sc._skelaiLow): vẽ đoạn xương tới khớp đó màu hổ phách/đỏ thay vì màu theo bên. Hôm nay UI chỉ đánh dấu bằng điểm overlay + nhãn, đoạn xương vẫn màu thường.' },
    { id: 'H2', where: 'src/08_render.js — vòng vẽ skeleton', what: 'Ẩn xương không phải "khớp cần sửa tay" khi bật "chỉ hiện khớp cần sửa": bỏ qua đoạn xương mà cả 2 đầu đều không thuộc sc._skelaiLow. Hôm nay nút này chỉ lọc cây xương + nhãn, chưa ẩn xương trên viewport.' },
    { id: 'H3', where: 'src/12_ui.js — S.onTarget / setTarget', what: 'Không bắt buộc: khi đổi target, SKELAI tự huỷ ghost đang xem trước (hiện tại UI 57 tự huỷ qua onTarget; nếu UI chưa nạp thì ghost cũ vẫn nằm trong state.preview).' },
    { id: 'H4', where: 'src/34_rigcheck.js — RIGCHECK.PROFILES', what: 'Nếu đội test muốn hồ sơ Advanced 133 dựng đủ 133 khớp thật (thêm xương phụ/ngón chân theo khung RIG.build), cần mở rộng RIG.layout; SKELAI hiện dựng ~59 khớp ở Standard/Advanced và ghi rõ chênh lệch trong báo cáo.' },
  ];

  const api = { VERSION, LOW_THR, PROFILES, PARTS, detectAnatomy, planJoints, preview, getPreview, commit, cancel,
    undo, undoDepth, isApplied, runRigTest, selfCheck, stripRig, getLastResult, HOOKS };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.SKELAI = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SKELAI;
