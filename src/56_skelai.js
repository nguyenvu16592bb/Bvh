"use strict";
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
   v8 (đội F): snap tay loại điểm capsule thân + ngưỡng 3% H; đẩy tay ra khỏi thân
   (clearance ≥ 10 mm, ghi pushedMm; đẩy > 5% H → hạ tin cậy); thẳng trục chân
   (gối lên đường hông–cổ chân, chệch trước 7,5 mm; cổ chân dưới gối; bàn chân +Z);
   áo dài không snap chân theo mặt áo, bàn chân ở mép áo; hiệu chuẩn chibi (≤ 6,5
   đầu: vai/tay từ số đo thật); kiểm gương soi bên tốt khi snap lệch gấp > 2 lần;
   API đo chung SKELAI.measurePlacement + cổng chốt commit(sc, {forceLow}) + res.jointErrors.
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
  function snapToSection(pts, pos, axis, len, H, opts = {}) {
    const maxDist = opts.maxDist != null ? opts.maxDist : 0.05 * H;
    const cap = opts.excludeCapsule || null;
    const alongMax = Math.max(0.35 * len, 0.04 * H), latMax = Math.max(0.6 * len, 0.1 * H);
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const q of pts) { const rel = [q[0] - pos[0], q[1] - pos[1], q[2] - pos[2]];
      const along = rel[0] * axis[0] + rel[1] * axis[1] + rel[2] * axis[2];
      if (Math.abs(along) > alongMax) continue;
      const lat = Math.hypot(rel[0] - axis[0] * along, rel[1] - axis[1] * along, rel[2] - axis[2] * along);
      if (lat > latMax) continue;
      if (cap && segDist(q, cap.a, cap.b) < cap.r) continue;   // v8: điểm thân/áo trong capsule → bỏ khỏi tâm lát
      sx += q[0]; sy += q[1]; sz += q[2]; n++; }
    if (n < 8) return { ok: false, n, dist: 0 };
    const c = [sx / n, sy / n, sz / n];
    const off = [c[0] - pos[0], c[1] - pos[1], c[2] - pos[2]];
    const alongOff = off[0] * axis[0] + off[1] * axis[1] + off[2] * axis[2];
    const target = [pos[0] + off[0] - axis[0] * alongOff, pos[1] + off[1] - axis[1] * alongOff, pos[2] + off[2] - axis[2] * alongOff];
    const dist = Math.hypot(target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]);
    if (dist > maxDist) return { ok: false, n, dist, reason: 'tâm tiết diện lệch quá xa (>' + (maxDist / H * 100).toFixed(0) + '% chiều cao) — giữ vị trí layout' };
    return { ok: true, target, n, dist };
  }
  /* khoảng cách điểm–đoạn thẳng (dùng chung: snap loại capsule, đẩy tay, measurePlacement) */
  const segDist = (p, a, b) => { const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / ((ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2]) || 1e-12)));
    return Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t), p[2] - (a[2] + ab[2] * t)); };
  const segClosest = (p, a, b) => { const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / ((ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2]) || 1e-12)));
    return [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]; };
  /* khớp tay/cẳng tay: snap ngưỡng 3% H + loại điểm capsule thân; khớp chân: áo dài thì không snap */
  const HAND_SNAP = ['LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand'];
  const LEG_JOINTS = ['LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
  /* tập chặn cổng chốt: khớp tay/chân tin cậy < 50% mà user chưa xác nhận → chặn commit */
  const BLOCK_PARTS = new Set(['Shoulders', 'Arms', 'Elbows', 'Wrists', 'Hands', 'Pelvis', 'Legs', 'Knees', 'Ankles', 'Feet']);
  function blockingLow(plan, forceLow) {
    const force = new Set((forceLow || []).map(String));
    const blocked = [], warned = [];
    for (const [name, conf] of Object.entries(plan.jointConf || {})) {
      if (conf >= LOW_THR || force.has(name)) continue;
      let part = JOINT_PART[name];
      if (!part) part = FINGER_PART.test(name) ? 'Fingers' : 'Torso';
      (BLOCK_PARTS.has(part) ? blocked : warned).push({ name, conf, part });
    }
    return { blocked, warned };
  }
  const SNAP_JOINTS = ['LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm',
    'LeftHand', 'RightHand', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
  const SYM_PAIRS = [['LeftShoulder', 'RightShoulder'], ['LeftArm', 'RightArm'], ['LeftForeArm', 'RightForeArm'],
    ['LeftHand', 'RightHand'], ['LeftUpLeg', 'RightUpLeg'], ['LeftLeg', 'RightLeg'], ['LeftFoot', 'RightFoot'],
    ['LeftToeBase', 'RightToeBase'], ['LeftToe_End', 'RightToe_End']];
  for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) for (let i = 1; i <= 4; i++) SYM_PAIRS.push(['LeftHand' + f + i, 'RightHand' + f + i]);

  /* ================= 2a · ĐO VỊ TRÍ KHỚP (API chung, hợp đồng cố định đội F/H/I) =================
     SKELAI.measurePlacement(sc, positions): positions = Map tên canon → [x,y,z] (world, cùng
     hệ với mesh của sc). Trả {ok, H, handBody, legAxis, jointSurface, notes}.
     Capsule thân: trục Hips→Neck (lấy từ positions), bán kính torsoHalf đo từ mesh + 10 mm.
     Ngưỡng: tay clearance OK ≥ 10 mm (FAIL < 0 = trong capsule, WARN 0–10 mm);
     gối lệch đường hông–cổ chân OK ≤ 15 mm (FAIL > 25 mm, WARN 15–25 mm);
     cổ chân |Δx| vs gối OK ≤ 15 mm (FAIL > 25 mm, WARN 15–25 mm);
     bàn chân hướng trước trong ±30° so với +Z; gối không lùi sau đường thẳng quá 5 mm.
     Mọi khoảng cách mm, H mét. Trả SỐ THÔ (không làm tròn) để đo độc lập khớp ≤ 0,1 mm. */
  function measurePlacement(sc, positions) {
    const empty = { ok: false, H: 0, handBody: [], legAxis: [], jointSurface: [], notes: [] };
    if (!sc || !sc.meshes || !sc.meshes.length) return { ...empty, notes: ['chưa có mesh để đo'] };
    if (!hasRIG()) return { ...empty, notes: ['thiếu module RIG'] };
    const pos = positions instanceof Map ? positions : new Map(Object.entries(positions || {}));
    const hips = pos.get('Hips'), neck = pos.get('Neck');
    if (!hips || !neck) return { ...empty, notes: ['thiếu vị trí Hips/Neck trong positions'] };
    let an; try { an = RIG.analyze(sc); } catch (e) { return { ...empty, notes: ['không đo được mesh: ' + e.message] }; }
    const H = an.info.H, capR = an.info.torsoHalf + 0.01;
    const pts = RIG.samplePoints(sc, 16000);
    const notes = [];
    const handBody = [];
    for (const [side, hand, tip] of [['L', 'LeftHand', 'LeftHandEnd'], ['R', 'RightHand', 'RightHandEnd']]) {
      for (const jn of [hand, tip]) { const p = pos.get(jn); if (!p) continue;
        const clearanceMm = (segDist(p, hips, neck) - capR) * 1000;
        handBody.push({ side, joint: jn, clearanceMm, inside: clearanceMm < 0 });
        if (clearanceMm < 0) notes.push(jn + ' trong capsule thân (clearance ' + clearanceMm.toFixed(1) + ' mm)');
        else if (clearanceMm < 10) notes.push(jn + ' sát thân (clearance ' + clearanceMm.toFixed(1) + ' mm < 10 mm)'); } }
    const legAxis = [];
    for (const [side, hipN, kneeN, ankN, toeN] of [['L', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase'], ['R', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']]) {
      const h = pos.get(hipN), k = pos.get(kneeN), a = pos.get(ankN), t = pos.get(toeN);
      if (!h || !k || !a) continue;
      const dx = a[0] - h[0], dy = a[1] - h[1], L2 = dx * dx + dy * dy;
      const tt = L2 > 0 ? ((k[0] - h[0]) * dx + (k[1] - h[1]) * dy) / L2 : 0;
      const px = h[0] + tt * dx, py = h[1] + tt * dy;
      const dev = Math.hypot(k[0] - px, k[1] - py);
      const zLine = h[2] + tt * (a[2] - h[2]);
      const ankleDxMm = Math.abs(a[0] - k[0]) * 1000;
      let footFwdDeg = null;
      if (t) footFwdDeg = Math.atan2(t[0] - a[0], t[2] - a[2]) * 180 / Math.PI;
      const e = { side, kneeDevMm: dev * 1000, kneeDevDeg: Math.atan2(dev, Math.max(M.dist(h, a), 1e-6)) * 180 / Math.PI,
        ankleDxMm, footFwdDeg, kneeFwdMm: (k[2] - zLine) * 1000 };
      legAxis.push(e);
      if (e.kneeDevMm > 25) notes.push('gối ' + side + ' lệch trục chân ' + e.kneeDevMm.toFixed(1) + ' mm (> 25 mm)');
      else if (e.kneeDevMm > 15) notes.push('gối ' + side + ' lệch trục chân ' + e.kneeDevMm.toFixed(1) + ' mm (15–25 mm)');
      if (e.ankleDxMm > 25) notes.push('cổ chân ' + side + ' lệch khỏi gối ' + e.ankleDxMm.toFixed(1) + ' mm (> 25 mm)');
      else if (e.ankleDxMm > 15) notes.push('cổ chân ' + side + ' lệch khỏi gối ' + e.ankleDxMm.toFixed(1) + ' mm (15–25 mm)');
      if (e.kneeFwdMm < -5) notes.push('gối ' + side + ' lùi sau đường hông–cổ chân ' + (-e.kneeFwdMm).toFixed(1) + ' mm (> 5 mm)');
      if (footFwdDeg != null && Math.abs(footFwdDeg) > 30) notes.push('bàn chân ' + side + ' xoay ' + footFwdDeg.toFixed(1) + '° khỏi +Z (> 30°)');
    }
    /* khoảng cách từng khớp tới mặt mesh (điểm mẫu gần nhất, lưới ô 2% H, mở rộng tới 5 ô) */
    const jointSurface = [];
    const cell = 0.02 * H, grid = new Map();
    const gkey = (x, y, z) => Math.floor(x / cell) + ',' + Math.floor(y / cell) + ',' + Math.floor(z / cell);
    pts.forEach((q, i) => { const k = gkey(q[0], q[1], q[2]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
    for (const [n, p] of pos) {
      const g = [Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell)];
      let best = Infinity;
      for (let R = 1; R <= 5 && !Number.isFinite(best); R++) {
        for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) for (let dz = -R; dz <= R; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== R) continue;
          const L = grid.get((g[0] + dx) + ',' + (g[1] + dy) + ',' + (g[2] + dz)); if (!L) continue;
          for (const i of L) best = Math.min(best, M.dist(p, pts[i])); }
      }
      jointSurface.push({ name: n, distMm: Number.isFinite(best) ? best * 1000 : null });
    }
    return { ok: true, H, handBody, legAxis, jointSurface, notes };
  }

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
    /* v8 (đội F) · HIỆU CHUẨN CHIBI: khi số đầu đo được ≤ 6,5 (đầu ≥ ~15% H) thì suy tỉ lệ
       từ đầu đo được + H, không dùng template người thường: vai lấy đúng shHalf đo thật;
       độ dài tay từ reach đo được nhưng kẹp để cổ tay không thể chui vào capsule thân
       (|x tay| ≥ torsoHalf + 15 mm ở cao độ tay). Chân áo dài xử lý sau layout (mục 4). */
    if (an.info.heads <= 6.5) {
      p.sh = an.info.shHalf / an.info.H; p.shK = 1;
      const ca = Math.cos((an.info.armAngle || 0) * Math.PI / 180);
      const needArm = (an.info.torsoHalf + 0.015 - an.info.shHalf) / Math.max(ca, 0.25);
      if (needArm > p.arm * an.info.H) p.arm = needArm / an.info.H;
    }
    const L = RIG.layout(p);
    const pos = new Map(L.joints.map(([n, , w]) => [n, w.slice()]));
    const parOf = new Map(L.joints.map(([n, par]) => [n, par]));
    const H = an.info.H;
    const pts = RIG.samplePoints(sc, 16000);
    // snap tâm tiết diện chi cho khớp tay/chân
    // v8: áo dài (robe) thì KHÔNG snap khớp chân theo mặt áo (áo là hình nón rỗng, gối
    // ước lượng nằm trong lòng áo cách mặt vải > 60 mm) — giữ trục chân template từ hông;
    // tay/cẳng tay snap ngưỡng 3% H + loại điểm trong capsule thân khỏi tâm lát.
    const robe = !!anatomy.measures.robe;
    const capEx = (pos.has('Hips') && pos.has('Neck')) ? { a: pos.get('Hips'), b: pos.get('Neck'), r: an.info.torsoHalf + 0.01 } : null;
    const snap = {};
    for (const name of SNAP_JOINTS) { if (!pos.has(name)) continue;
      if (robe && LEG_JOINTS.includes(name)) { snap[name] = { n: 0, distMm: 0, applied: false, reason: 'áo dài che chân — giữ trục chân template từ hông, không snap theo mặt áo' }; continue; }
      const par = parOf.get(name), a = pos.get(name);
      const ref = par && pos.has(par) ? pos.get(par) : null;
      const axis = ref ? M.norm([a[0] - ref[0], a[1] - ref[1], a[2] - ref[2]]) : [0, 1, 0];
      const len = ref ? Math.hypot(a[0] - ref[0], a[1] - ref[1], a[2] - ref[2]) : 0.1 * H;
      const r = HAND_SNAP.includes(name)
        ? snapToSection(pts, a, axis, len, H, { maxDist: 0.03 * H, excludeCapsule: capEx })
        : snapToSection(pts, a, axis, len, H);
      snap[name] = { n: r.n, distMm: +(r.dist * 1000).toFixed(1), applied: !!r.ok, reason: r.reason || '' };
      if (r.ok) pos.set(name, r.target); }
    // v8 · KIỂM GƯƠNG: một bên snap lệch gấp > 2 lần bên kia (chênh > 2 mm) thì suy lại
    // bên lỗi bằng cách soi gương bên tốt, thay vì trung bình cả hai về phía lỗi.
    // (Áp dụng cả khi một bên bị từ chối snap còn bên kia snap tin cậy.)
    { const midL = pos.has('Hips') ? pos.get('Hips')[0] : 0;
      for (const [ln, rn] of SYM_PAIRS) {
        if (!snap[ln] || !snap[rn] || !pos.has(ln) || !pos.has(rn)) continue;
        if ((snap[ln].reason || '').startsWith('áo dài') || (snap[rn].reason || '').startsWith('áo dài')) continue;
        const dL = snap[ln].distMm, dR = snap[rn].distMm;
        let bad = null, good = null;
        if (snap[ln].applied && snap[rn].applied && dL > 2 * dR && dL - dR > 2) { bad = ln; good = rn; }
        else if (snap[ln].applied && snap[rn].applied && dR > 2 * dL && dR - dL > 2) { bad = rn; good = ln; }
        else if (snap[ln].applied && !snap[rn].applied && dR > 2 * dL && dR - dL > 2) { bad = rn; good = ln; }
        else if (snap[rn].applied && !snap[ln].applied && dL > 2 * dR && dL - dR > 2) { bad = ln; good = rn; }
        if (!bad) continue;
        const g = pos.get(good);
        pos.set(bad, [2 * midL - g[0], g[1], g[2]]);
        snap[bad] = { n: snap[good].n, distMm: snap[good].distMm, applied: true, reason: '', mirroredFrom: good };
      } }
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
    /* v8 · ĐẨY TAY RA KHỎI THÂN: sau snap + cân đối xứng, bàn tay/cổ tay nào còn cách
       capsule thân < 10 mm thì dời CHỈ khớp tay (không dời cả cánh tay) ra ngoài theo
       phương ngang xa tâm thân cho tới clearance ≥ 10 mm; ghi snap[name].pushedMm.
       Đẩy > 5% H thì khớp đó bị hạ tin cậy (hiệu chỉnh quá lớn, không đáng tin). */
    const overPushed = new Set();
    { const hipsP = pos.get('Hips'), neckP = pos.get('Neck');
      if (hipsP && neckP) { const capR = an.info.torsoHalf + 0.01;
        for (const side of ['Left', 'Right']) {
          const hand = side + 'Hand', tip = side + 'HandEnd';
          const hp = pos.get(hand); if (!hp) continue;
          const d = segDist(hp, hipsP, neckP);
          if (d - capR >= 0.01) continue;
          const c = segClosest(hp, hipsP, neckP);
          let dir = [hp[0] - c[0], 0, hp[2] - c[2]];
          const dl = Math.hypot(dir[0], dir[2]);
          if (dl < 1e-6) dir = [side === 'Left' ? 1 : -1, 0, 0]; else dir = [dir[0] / dl, 0, dir[2] / dl];
          const need = capR + 0.0105 - d;   // đích clearance 10,5 mm (10 mm yêu cầu + 0,5 mm dự phòng sai số hình học khi trục thân nghiêng)
          pos.set(hand, [hp[0] + dir[0] * need, hp[1], hp[2] + dir[2] * need]);
          snap[hand] = { ...(snap[hand] || { n: 0, distMm: 0, applied: false, reason: '' }), pushedMm: +(need * 1000).toFixed(1) };
          if (pos.has(tip)) { const tp = pos.get(tip);
            pos.set(tip, [tp[0] + dir[0] * need, tp[1], tp[2] + dir[2] * need]);
            snap[tip] = { ...(snap[tip] || { n: 0, distMm: 0, applied: false, reason: '' }), pushedMm: +(need * 1000).toFixed(1) }; }
          if (need > 0.05 * H) { overPushed.add(hand); if (pos.has(tip)) overPushed.add(tip); }
        } } }
    /* v8 · THẲNG TRỤC CHÂN (mỗi chân): gối về đúng đường hông–cổ chân trên mặt phẳng
       chính diện (x–y), giữ cao độ y, z gối = z đường thẳng + 7,5 mm (gối hơi hướng
       về trước 5–10 mm, không bao giờ lùi sau quá 5 mm); cổ chân thẳng dưới gối
       (|Δx| ≤ 15 mm); bàn chân hướng về trước (+Z), ngón trước cổ chân, x = x cổ chân.
       Áo dài: chân giữ trục template từ hông; bàn chân đặt ở cao độ mép áo
       (điểm mesh thấp nhất + 1% H), x trong biên áo, ngón hướng +Z. */
    { const meshMinY = pts.reduce((m, q) => Math.min(m, q[1]), Infinity);
      const robeHalfAt = y => { const xs = pts.filter(q => Math.abs(q[1] - y) <= 0.02 * H).map(q => Math.abs(q[0] - midX));
        if (xs.length < 8) return Infinity; xs.sort((a, b) => a - b); return xs[Math.min(xs.length - 1, Math.floor(0.95 * (xs.length - 1)))]; };
      const straightLeg = (hipN, kneeN, ankN, toeN, toeEndN) => {
        const h = pos.get(hipN), k = pos.get(kneeN), a = pos.get(ankN);
        if (!h || !k || !a) return;
        // 1) gối lên đường hông–cổ chân (x–y), giữ y; 2) cổ chân về dưới gối; 3) gối lên lại đường mới
        const projX = (hip, ank, y) => { const t = (hip[1] - y) / ((hip[1] - ank[1]) || 1e-9); return hip[0] + t * (ank[0] - hip[0]); };
        const projZ = (hip, ank, y) => { const t = (hip[1] - y) / ((hip[1] - ank[1]) || 1e-9); return hip[2] + t * (ank[2] - hip[2]); };
        let kx = projX(h, a, k[1]);
        pos.set(kneeN, [kx, k[1], k[2]]);
        const a2 = pos.get(ankN); pos.set(ankN, [kx, a2[1], a2[2]]);
        const k2 = pos.get(kneeN), a3 = pos.get(ankN);
        kx = projX(h, a3, k2[1]);
        let ax = a3[0];
        if (Math.abs(ax - kx) > 0.015 * H) ax = kx;   // cổ chân thẳng dưới gối (|Δx| ≤ 15 mm, thực tế về 0)
        const kz = projZ(h, [ax, a3[1], a3[2]], k2[1]) + 0.0075;   // gối chệch trước 7,5 mm
        pos.set(kneeN, [kx, k2[1], kz]);
        pos.set(ankN, [ax, a3[1], a3[2]]);
        // bàn chân: ngón hướng +Z, x = x cổ chân; giữ độ dài bàn chân đo được (nếu có)
        const foot = pos.get(ankN);
        for (const tn of [toeN, toeEndN]) { if (!pos.has(tn)) continue;
          const t0 = pos.get(tn);
          const fl = Math.max(Math.hypot(t0[0] - foot[0], t0[2] - foot[2]), 0.05 * H);
          pos.set(tn, [foot[0], t0[1], foot[2] + fl]); }
      };
      for (const [hipN, kneeN, ankN, toeN, toeEndN] of
        [['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'LeftToe_End'], ['RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase', 'RightToe_End']]) {
        straightLeg(hipN, kneeN, ankN, toeN, toeEndN);
        if (robe) { // bàn chân ở cao độ mép áo, x trong biên áo
          const foot = pos.get(ankN); if (!foot) continue;
          const hemY = meshMinY + 0.01 * H;
          const half = robeHalfAt(hemY);
          let fx = foot[0];
          if (Number.isFinite(half)) fx = Math.max(midX - half + 0.01, Math.min(midX + half - 0.01, fx));
          pos.set(ankN, [fx, hemY, foot[2]]);
          for (const tn of [toeN, toeEndN]) { if (!pos.has(tn)) continue;
            const t0 = pos.get(tn); pos.set(tn, [fx, meshMinY + 0.005 * H, t0[2]]); }
          snap[ankN] = { ...(snap[ankN] || { n: 0, distMm: 0, applied: false, reason: '' }),
            reason: (snap[ankN] && snap[ankN].reason ? snap[ankN].reason + '; ' : '') + 'bàn chân áo dài đặt ở mép áo (y=' + (hemY * 1000).toFixed(0) + ' mm)' };
        }
      } }
    // độ tin cậy từng khớp (từ bộ phận; ngón tay dùng Fingers, đầu dùng headConf)
    const jointConf = {};
    for (const [name] of pos) { let part = JOINT_PART[name];
      if (!part) part = FINGER_PART.test(name) ? 'Fingers' : 'Torso';
      jointConf[name] = part === 'Head' ? anatomy.headConf : (anatomy.confidence[part] ?? 0); }
    // v8: khớp tay bị đẩy > 5% H thì hạ tin cậy (không tin một hiệu chỉnh quá lớn)
    for (const n of overPushed) if (jointConf[n] != null) jointConf[n] = Math.min(jointConf[n], 25);
    const lowJoints = [...pos.keys()].filter(n => jointConf[n] < LOW_THR);
    const profileReason = (opts.profile && opts.profile !== 'auto' ? 'người dùng chọn ' : 'tự chọn theo mesh: ')
      + `${prof.label} — ${anatomy.measures.fingerClusters} cụm ngón, ${anatomy.measures.toeSides}/2 bàn chân có ngón, `
      + `tay ${anatomy.confidence.Arms}% / chân ${anatomy.confidence.Legs}%`
      + (prof.id === 'advanced' ? ' (đủ ngón tay + ngón chân → lớp cao nhất)' : prof.id === 'standard' ? ' (có hình học ngón tay)' : ' (không đủ hình học ngón — dựng khung chính)');
    // v8: placement = đo lại vị trí đã tính bằng API đo chung; gate = khớp chặn cổng chốt
    const gate = { blockedBy: blockingLow({ jointConf }, []).blocked.map(b => b.name) };
    if (overPushed.size) { for (const n of overPushed) anatomy.notes.push(n + ' bị đẩy ra khỏi thân > 5% H — tin cậy hạ xuống ≤ 25% (hiệu chỉnh quá lớn)'); }
    const placement = measurePlacement(sc, pos);
    return { ok: true, anatomy, params: p, profile: prof, preset, presetHow, profileReason,
      positions: pos, parents: parOf, jointConf, lowJoints, snap, symBeforeMm: +(symBefore * 1000).toFixed(1), symAfterMm: 0,
      symDetail: symPairs, gate, placement,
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
    /* v8 · CỔNG CHỐT (hợp đồng cố định với đội G): khớp tay/chân tin cậy < 50% mà user
       chưa xác nhận từng khớp (opts.forceLow = mảng tên canon) → CHẶN: trả
       {ok:false, blocked:true, lowJoints:[{name, conf, part}], warnJoints, missing},
       KHÔNG đẩy undo stack, KHÔNG tạo scene, KHÔNG xóa preview (user xác nhận rồi
       chốt lại cùng preview). Khớp thấp ngoài tập chặn (ngón, ngón chân, đầu, cột
       sống) chỉ cảnh báo. */
    { const { blocked, warned } = blockingLow(plan, opts.forceLow);
      if (blocked.length) return { ok: false, blocked: true, lowJoints: blocked, warnJoints: warned,
        missing: ['Chốt xương AI bị chặn: ' + blocked.length + ' khớp tay/chân tin cậy <50% — xác nhận từng khớp ở tab Skeleton AI rồi chốt lại'] }; }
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
    // v8: báo cáo sai số sau chốt = measurePlacement trên vị trí worldRest của scene vừa dựng
    let jointErrors = null;
    try { const Wj = SK.worldRest(built); const pm = new Map();
      for (const j of built.joints) pm.set(built.nodes[j].canon || built.nodes[j].name, M.m4pos(Wj[j]));
      jointErrors = measurePlacement(built, pm);
    } catch (e) { jointErrors = { ok: false, H: plan.H || 0, handBody: [], legAxis: [], jointSurface: [], notes: ['không đo được sai số sau chốt: ' + e.message] }; }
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
      test, ms, jointErrors };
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
        // v8: đo vị trí đã tính bằng API đo chung (tay–thân, trục chân, hướng bàn chân)
        if (pv.ok) { const mp = measurePlacement(bare, pv.positions);
          const badHand = (mp.handBody || []).filter(e => e.clearanceMm < 0);
          const badLeg = (mp.legAxis || []).filter(e => e.kneeDevMm > 15 || e.ankleDxMm > 15 || e.kneeFwdMm < -5 || (e.footFwdDeg != null && Math.abs(e.footFwdDeg) > 30));
          t('measure-' + tag, 'đo vị trí khớp: tay ngoài thân, trục chân thẳng (' + label + ')', mp.ok && !badHand.length && !badLeg.length,
            mp.ok ? `tay ${Math.min(...mp.handBody.map(e => e.clearanceMm)).toFixed(1)} mm · gối lệch tối đa ${Math.max(...mp.legAxis.map(e => e.kneeDevMm)).toFixed(1)} mm · cổ chân |Δx| tối đa ${Math.max(...mp.legAxis.map(e => e.ankleDxMm)).toFixed(1)} mm · bàn chân ${mp.legAxis.map(e => e.footFwdDeg.toFixed(1)).join('/')}°` : 'lỗi đo',
            mp.ok ? (mp.notes || []).join('; ') : (mp.notes || []).join('; ')); }
        // v8: cổng chốt — commit không forceLow phải chặn khi còn khớp tay/chân < 50%, preview còn nguyên
        { const g0 = commit(bare, {});
          const expectBlocked = pv.ok && pv.gate && pv.gate.blockedBy.length > 0;
          const kept = !!getPreview();
          t('gate-' + tag, 'cổng chốt chặn khi còn khớp tay/chân < 50% (' + label + ')',
            expectBlocked ? (g0.ok === false && g0.blocked === true && kept) : !!g0.ok,
            expectBlocked ? `blocked · ${((g0.lowJoints || []).map(j => j.name).join(', '))} · preview ${kept ? 'còn' : 'MẤT'}` : 'không có khớp chặn → chốt thẳng',
            expectBlocked ? '' : (g0.ok ? '' : (g0.missing || []).join('; ')));
          if (!expectBlocked && g0.ok) { try { undo(); } catch (e) { /* bỏ qua */ } } }
        const res = commit(bare, { forceLow: pv.ok ? pv.lowJoints : [] });
        t('commit-' + tag, 'xác nhận khớp thấp rồi chốt + tạo xương (' + label + ')', res.ok && res.joints >= 20, res.ok ? res.joints + ' khớp' : 'lỗi',
          res.ok ? `hồ sơ ${res.profile.label} · preset ${res.preset} · jointErrors ${res.jointErrors && res.jointErrors.ok ? 'ok' : 'thiếu'}` : (res.missing || []).join('; '));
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
        if (pv2.ok) { const r2 = commit(rigged, { forceLow: pv2.lowJoints }); t('regen-commit', 'chốt tái-gen (xác nhận khớp thấp)', r2.ok && r2.joints >= 20, r2.ok ? r2.joints + ' khớp' : 'lỗi', ''); undo(); }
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

  const api = { VERSION, LOW_THR, PROFILES, PARTS, detectAnatomy, planJoints, measurePlacement, preview, getPreview, commit, cancel,
    undo, undoDepth, isApplied, runRigTest, selfCheck, stripRig, getLastResult, HOOKS };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.SKELAI = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SKELAI;
