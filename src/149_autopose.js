"use strict";
/* ===================================================================================
   149_autopose.js — AI AUTOPOSING CORE cho CaRong.html (Đội 2)
   "AI tạo tư thế" ở đây = PROCEDURAL (key-pose → IK Fix B → nội suy mượt),
   KHÔNG phải AI model thật, KHÔNG phải mocap. Không có API key AI nào
   (user đã quyết không tạo Meta Model API key); mọi chỗ gọi AI thật đều qua
   AIPROVIDER (113) / CASCADEUR.AIProvider (98) và báo "chưa kết nối".

   Dùng lại (không viết lại):
   - 98_cascadeur.js: PRESETS (27 preset, :1333), applyPreset (:1402),
     groundPose (:1361), HAND_FORMS (:1189), balanceOf/comOf/supportPolygon,
     interpolatePoses, correctPose, validateJointLimits, buildClip (:1659,
     loopBlendSec 0,25 s), AIProvider. RIÊNG solveTwoBoneFixB (:441) KHÔNG
     dùng trực tiếp — nó bỏ qua R0 lúc nghỉ nên sai trên rig Blender (monk);
     149 có solveTwoBoneFixB2 (R_mới = Q · R0) thay thế (xem § "IK 2-bone ĐÃ SỬA").
   - 103_timeline.js: createClip, loopError/makeLoop (:344/362 — ngưỡng ok
     <2° / <10 mm; LUÔN báo cả before/after vì loop 0° có thể chỉ là
     key đầu = key cuối + blend cưỡng bức).
   - 107_mocap.js: MOCAPX.retargetV2 (:876, khuyên dùng) — fallback
     CASCADEUR.retargetClip (98:382). Gốc: CTRL.retarget (14).
   - 90_footlock.js: footState / measurePenetration / floorHeight.
   - 117_core.js: (chưa nối) pose lưu ở đây chỉ trong bộ nhớ; nối vào
     CORE.projects (p.poses[]) là việc của đội tích hợp — xem PANEL_SPEC.

   5 tư thế: ĐỨNG (đứng thở thẳng, tay buông tự nhiên — KHÔNG đứng tấn),
   CHẠY, NHẢY, CHIẾN ĐẤU, NHÀO LỘN (lộn nhào trước: key-pose cuộn người +
   xoay hông 0°→90°→180°→270°→360° quanh trục ngang thế giới).
   Mỗi tư thế: bộ key-pose đầy đủ khớp + IK Fix B cho chân trụ + kiểm
   thăng bằng (COM trên diện tích đỡ, FLOOR_Z, chân chạm sàn) + nội suy mượt.
   Đơn vị: mét cho vị trí, độ cho góc, mm cho sai số hiển thị (như module 98).
   Trạng thái theo module: state = { mode, poseId, autoPose, manualPose }.
   =================================================================================== */
const AUTOPOSE = (() => {
  const has = n => typeof window !== 'undefined' ? !!window[n] : (typeof globalThis !== 'undefined' && !!globalThis[n]);
  const getG = n => (typeof window !== 'undefined' && window[n]) || (typeof globalThis !== 'undefined' ? globalThis[n] : undefined);
  const hasCZ = () => typeof CASCADEUR !== 'undefined';
  const hasFOOTLOCK = () => typeof FOOTLOCK !== 'undefined';
  const hasTIMELINE = () => typeof TIMELINE !== 'undefined';
  const hasMOCAPX = () => typeof MOCAPX !== 'undefined';
  const hasCTRL = () => typeof CTRL !== 'undefined';
  const hasAIPROVIDER = () => typeof AIPROVIDER !== 'undefined';
  /* 113 đăng ký cả 2 chỗ: const toàn cục AIPROVIDER + window.BVHAPP.AI_PROVIDER.
     Trong trình duyệt, loader động + headless-shell chậm có thể làm 113 chạy muộn
     so với lúc 149 đọc — lúc đó chỉ còn handle BVHAPP.AI_PROVIDER. Kiểm cả 2. */
  const getAIPROVIDER = () => {
    if (typeof AIPROVIDER !== 'undefined') return AIPROVIDER;
    try { if (typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.AI_PROVIDER) return window.BVHAPP.AI_PROVIDER; } catch (e) {}
    return null;
  };
  const MM = 1000, mm = v => +(v * MM).toFixed(1), D2R = M.D2R, R2D = M.R2D;
  const clamp = M.clamp;

  const PROCEDURAL_NOTE = 'AutoPosing (procedural): tạo tư thế bằng bảng key-pose → IK Fix B → nội suy mượt. KHÔNG phải AI model thật, KHÔNG phải mocap, KHÔNG gọi API nào.';
  const NO_AI_KEY_NOTE = 'Chưa có API key AI — user đã quyết không tạo Meta Model API key; Claude API key vẫn đang chờ. 6 adapter AI thật đều ở trạng thái "chưa kết nối / chưa hỗ trợ".';

  /* ---------------- 5 tư thế (key-pose dùng lại preset của Đội 4) ----------------
     keys: [{ preset (98 PRESETS), at: 0..1, mirror?, hipsPitch? (độ, xoay hông
     quanh trục X thế giới — dùng cho nhào lộn) }].
     repKey: chỉ số key đại diện để đo tĩnh (đo thăng bằng / chạm sàn).
     support: 'double' = 2 chân trụ (đo margin COM) | 'airborne' = đang bay
     (không đo margin tĩnh, chỉ đo đế chân cao bao nhiêu + không lún). */
  const POSES = {
    dung: { id: 'dung', label: 'ĐỨNG — đứng thở', kind: 'static', support: 'double', durationS: 1,
      basePreset: 'idle_breath', repKey: 0,
      desc: 'Đứng thẳng thở, tay buông tự nhiên — KHÔNG đứng tấn, không hạ trọng tâm.',
      keys: [{ preset: 'idle_breath', at: 0 }] },
    chay: { id: 'chay', label: 'CHẠY — giữa sải', kind: 'cycle', support: 'airborne', durationS: 0.8, loop: true,
      basePreset: 'run_mid', repKey: 0,
      desc: 'Giữa sải chạy — chân sau rời đất (airborne đúng thiết kế, như preset run_mid).',
      keys: [{ preset: 'run_mid', at: 0 }, { preset: 'run_mid', at: 0.5, mirror: true }, { preset: 'run_mid', at: 1 }] },
    nhay: { id: 'nhay', label: 'NHẢY', kind: 'sequence', support: 'airborne', durationS: 1.5, loop: false,
      basePreset: 'jump_air', repKey: 2,
      desc: 'Nhảy: đứng thở → chùng gối lấy đà → trên không → tiếp đất → đứng thở.',
      keys: [{ preset: 'idle_breath', at: 0 }, { preset: 'jump_crouch', at: 0.2 }, { preset: 'jump_air', at: 0.45 },
             { preset: 'jump_air', at: 0.65 }, { preset: 'landing', at: 0.8 }, { preset: 'idle_breath', at: 1 }] },
    chien_dau: { id: 'chien_dau', label: 'CHIẾN ĐẤU — thế thủ', kind: 'sequence', support: 'double', durationS: 1, loop: false,
      basePreset: 'guard', repKey: 0,
      desc: 'Thế thủ Thiếu Lâm (gối hơi chùng, tay thủ trước ngực) → đấm thẳng phải → về thế thủ.',
      keys: [{ preset: 'guard', at: 0 }, { preset: 'punch_R', at: 0.5 }, { preset: 'guard', at: 1 }] },
    nhao_lon: { id: 'nhao_lon', label: 'NHÀO LỘN — lộn nhào trước', kind: 'sequence', support: 'airborne', durationS: 1.2, loop: false,
      basePreset: 'roll_ball', repKey: 2,
      desc: 'Lộn nhào trước (procedural): chùng gối → cuộn người, hông xoay 0°→90°→180°→270°→360° quanh trục ngang → tiếp đất. Các key giữa đang bay.',
      keys: [{ preset: 'jump_crouch', at: 0, hipsPitch: 0 }, { preset: 'roll_ball', at: 0.25, hipsPitch: 90 },
             { preset: 'roll_ball', at: 0.5, hipsPitch: 180 }, { preset: 'roll_ball', at: 0.75, hipsPitch: 270 },
             { preset: 'landing', at: 1, hipsPitch: 360 }] },
  };
  const POSE_IDS = Object.keys(POSES);

  /* ---------------- bộ phận (mặt nạ khớp) ----------------
     roles: vai trò SK.roles; chain: chuỗi 2-bone cho IK Fix B trong bộ phận;
     fingersFrom: tay thì cộng thêm các khớp ngón (con cháu của hand). */
  const PARTS = {
    armL: { label: 'Tay trái', roles: ['shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L'], chain: ['upperarm_L', 'lowerarm_L', 'hand_L'], fingersFrom: 'hand_L' },
    armR: { label: 'Tay phải', roles: ['shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R'], chain: ['upperarm_R', 'lowerarm_R', 'hand_R'], fingersFrom: 'hand_R' },
    legL: { label: 'Chân trái', roles: ['upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L'], chain: ['upperleg_L', 'lowerleg_L', 'foot_L'] },
    legR: { label: 'Chân phải', roles: ['upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'], chain: ['upperleg_R', 'lowerleg_R', 'foot_R'] },
    head: { label: 'Đầu', roles: ['neck', 'head'] },
    torso: { label: 'Thân', roles: ['spine', 'chest'] },
  };
  const PART_IDS = Object.keys(PARTS);

  /* trạng thái chế độ: chuyển AutoPosing ↔ thủ công GIỮ NGUYÊN pose hiện tại
     (chỉ đổi mode + chụp snapshot); áp lại pose là hành động riêng (applyPose). */
  const state = { mode: 'autopose', poseId: null, autoPose: null, manualPose: null };
  const savedPoses = []; // chỉ trong bộ nhớ (chưa nối CORE.projects — xem PANEL_SPEC)

  /* ---------------- tiện ích đo ----------------
     Rig có thể dùng đơn vị khác mét (BVH Tripo dùng cm): hipHeight (tổng dài
     đùi + cẳng, theo đơn vị rig) ~0,9 = mét, ~90 = cm, ~900 = mm. Mọi hàm đo
     của 98/90 trả mm giả định mét — nhân với unitScale để ra mm thật. */
  function unitScale(sc) {
    try {
      if (hasCZ()) { const h = CASCADEUR.hipHeight(sc); if (h > 50) return 0.001; if (h > 5) return 0.01; }
    } catch (e) {}
    return 1;
  }
  const toMm = (sc, vUnits) => +(vUnits * MM * unitScale(sc)).toFixed(1);
  function poseDiff(pA, pB) {
    const sc = pA.sc; let maxDeg = 0, worst = '', worstJ = -1;
    for (const j of sc.joints) {
      const d = M.qangle(pA.r[j], pB.r[j]) * R2D;
      if (d > maxDeg) { maxDeg = d; worstJ = j; worst = sc.nodes[j].name; }
    }
    const R = SK.roles(sc); let hipsMm = null;
    if (R.hips != null) hipsMm = +toMm(sc, M.dist(pA.t[R.hips], pB.t[R.hips])).toFixed(3);
    return { maxDeg: +maxDeg.toFixed(4), worstJoint: worst, worstIndex: worstJ, hipsMm };
  }
  /* đo loop: max qangle frame 0 vs frame cuối + khoảng cách hông 3D (mm).
     Cùng định nghĩa với TIMELINE.loopError (103:344); ok < 2° và < 10 mm. */
  function loopError(sc, anim) {
    if (!anim || anim.n < 2) return { ok: false, missing: ['clip < 2 frame'] };
    const p0 = POSE.sample(sc, anim, 0), p1 = POSE.sample(sc, anim, anim.n - 1);
    const d = poseDiff(p0, p1);
    return { ok: d.maxDeg < 2 && (d.hipsMm == null || d.hipsMm < 10),
      worstDeg: d.maxDeg, worstJoint: d.worstJoint, hipsMm: d.hipsMm };
  }
  /* Gập cục bộ (°) — đo đúng cả khi lộn ngược: cột sống/cổ = độ lớn vector
     Euler cục bộ so với nghỉ; chi = góc giữa 2 đoạn xương (jointFlexDeg 98).
     (validateJointLimits của 98 đo lean thân so với trục đứng — khi lộn ngược
     180° nó báo spine 146,7° dù gập cục bộ chỉ 45° < giới hạn 60°.) */
  function localFlexOf(sc, p) {
    const out = [];
    if (!hasCZ()) return out;
    const R = SK.roles(sc), JL = CASCADEUR.JOINT_LIMITS;
    for (const role of ['spine', 'chest', 'neck', 'head']) {
      const j = R[role]; if (j == null || !JL[role]) continue;
      const e = POSE.localEuler(p, j);
      const flex = Math.hypot(e[0], e[1], e[2]);
      out.push({ joint: role, flexDeg: +flex.toFixed(1), limitFlexDeg: JL[role].flex, ok: flex <= JL[role].flex + 0.5 });
    }
    for (const [u, l, e2] of [['upperleg_L', 'lowerleg_L', 'foot_L'], ['upperleg_R', 'lowerleg_R', 'foot_R'],
      ['upperarm_L', 'lowerarm_L', 'hand_L'], ['upperarm_R', 'lowerarm_R', 'hand_R']]) {
      const v = CASCADEUR.jointFlexDeg(sc, p, u, l, e2);
      if (v == null) continue;
      const lim = JL[l] || { flex: 150 };
      out.push({ joint: l, flexDeg: v, limitFlexDeg: lim.flex, ok: v <= lim.flex + 0.5 });
    }
    return out;
  }
  /* đo 1 pose: thăng bằng + đế chân + lún sàn + giới hạn khớp (không sửa pose).
     Mọi số mm đều quy về mm thật qua unitScale (rig cm/mm). */
  function measurePose(sc, p) {
    const out = { balance: null, soleL: null, soleR: null, maxSinkMm: null, limits: null, unitScale: unitScale(sc) };
    if (hasCZ()) { try { const b = CASCADEUR.balanceOf(sc, p); if (b.ok) out.balance = { marginMm: b.marginMm == null ? null : +(b.marginMm * out.unitScale).toFixed(1), inside: b.inside, support: b.support, comHeightMm: b.comHeightMm == null ? null : +(b.comHeightMm * out.unitScale).toFixed(1), floorYMm: b.floorYMm == null ? null : +(b.floorYMm * out.unitScale).toFixed(1) }; } catch (e) {} }
    if (hasFOOTLOCK()) {
      try { for (const s of ['L', 'R']) { const fs = FOOTLOCK.footState(sc, p, s); if (fs.ok) out['sole' + s] = +(fs.soleHeightMm * out.unitScale).toFixed(1); } } catch (e) {}
      try { const pen = FOOTLOCK.measurePenetration(sc, p); if (pen.ok) out.maxSinkMm = +(pen.maxMm * out.unitScale).toFixed(1); } catch (e) {}
    }
    if (hasCZ()) { try { const lim = CASCADEUR.validateJointLimits(sc, p); out.limits = { ok: lim.ok, violations: lim.violations || [] }; } catch (e) {} }
    try { const lf = localFlexOf(sc, p); out.limitsLocal = { ok: lf.every(c => c.ok), checks: lf }; } catch (e) {}
    return out;
  }
  /* IK Fix B cho 2 chân trụ: đưa cổ chân về neo sàn [x, floorY + ankleH, z]
     (giữ hướng bàn chân). Trả endErrMm từng chân — Fix B ≤ 1 mm là đạt. */
  function solveLegsToFloor(sc, p) {
    const res = { legs: {}, maxEndErrMm: null };
    if (!hasCZ() || !hasFOOTLOCK()) return Object.assign(res, { ok: false, missing: ['thiếu CASCADEUR/FOOTLOCK'] });
    const R = SK.roles(sc);
    let fy = null;
    try { const f = FOOTLOCK.floorHeight(sc); if (f.ok) fy = f.floorY; } catch (e) {}
    if (fy == null) return Object.assign(res, { ok: false, missing: ['không đo được sàn'] });
    const W = POSE.world(p);
    let mx = 0, n = 0;
    for (const s of ['L', 'R']) {
      const u = R['upperleg_' + s], l = R['lowerleg_' + s], f = R['foot_' + s];
      if (u == null || l == null || f == null) { res.legs[s] = { ok: false, missing: ['thiếu xương chân ' + s] }; continue; }
      let ankleH = 0;
      try { const fs = FOOTLOCK.footState(sc, p, s); if (fs.ok) ankleH = M.m4pos(W[f])[1] - fs.soleY; } catch (e) {}
      const A = M.m4pos(W[f]);
      const T = [A[0], fy + ankleH, A[2]];
      const pole = POSE.frontOf ? POSE.frontOf(sc) : [0, 0, 1];
      const r = solveTwoBoneFixB2(sc, p, u, l, f, T, pole, { keepEnd: true });
      res.legs[s] = { ok: r.ok, endErrMm: r.ok ? +toMm(sc, r.endErrMm / MM).toFixed(2) : null, bendDeg: r.ok ? +r.bendDeg.toFixed(1) : null };
      if (r.ok) { mx = Math.max(mx, r.endErrMm * unitScale(sc)); n++; }
    }
    res.maxEndErrMm = n ? +mx.toFixed(2) : null;
    res.ok = n > 0;
    return res;
  }
  /* Hạ hông để chân chạm sàn — chỉ dùng cho key đứng (không bay).
     Một số rig có rest hông cao bất thường so với độ dài chân (vd monk
     hoathuong2 trong app: rest hông ~1,78 m nhưng chân chỉ ~0,66 m, nên pose
     từ rest đã bay ~1,12 m; clip Walk của app bù bằng track hông, còn pose
     từ rest thì không — IK Fix B chân không với tới sàn được). Cách sửa:
     hạ hông đúng bằng chiều cao đế chân thấp nhất (dịch cứng toàn thân,
     giữ nguyên góc khớp — như clip tự làm), rồi IK Fix B tinh chỉnh.
     Trả droppedMm (mm thật, 0 nếu rest đã đúng). */
  function groundKey(sc, p) {
    const res = { ok: false, droppedMm: 0, ik: null };
    if (!hasFOOTLOCK()) return Object.assign(res, { missing: ['thiếu FOOTLOCK (90)'] });
    const R = SK.roles(sc);
    if (R.hips == null) return Object.assign(res, { missing: ['không có hông'] });
    let minSoleRaw = null;
    try {
      for (const s of ['L', 'R']) {
        const fs = FOOTLOCK.footState(sc, p, s);
        if (fs.ok && fs.soleHeightMm != null) minSoleRaw = minSoleRaw == null ? fs.soleHeightMm : Math.min(minSoleRaw, fs.soleHeightMm);
      }
    } catch (e) {}
    if (minSoleRaw == null) return Object.assign(res, { missing: ['không đo được đế chân'] });
    const s = unitScale(sc);
    if (minSoleRaw * s > 2) {
      // Hạ hông theo TRỤC Y THẾ GIỚI (không phải p.t[hips][1] — với rig có
      // chuỗi cha xoay (vd monk hoathuong2: local Y của hông ≈ world Z) thì
      // sửa local Y chỉ đẩy hông ngang, không hạ được). Đổi want qua ma trận
      // nghịch của cha (cùng cách dragPoint kéo hông theo Y).
      const dropUnits = minSoleRaw / 1000;
      const W = POSE.world(p), n = sc.nodes[R.hips];
      const Wp = n.parent != null ? W[n.parent] : M.m4I();
      const want = M.m4pos(W[R.hips]); want[1] -= dropUnits;
      p.t[R.hips] = M.m4pt(M.m4inv(Wp), want);
      res.droppedMm = +(minSoleRaw * s).toFixed(1);
    }
    res.ik = solveLegsToFloor(sc, p);
    res.ok = res.ik.ok && (res.ik.maxEndErrMm == null || res.ik.maxEndErrMm <= 1);
    return res;
  }
  /* ---------------- IK 2-bone ĐÃ SỬA (Fix B đúng) ----------------
     Solver Fix B của 98 (solveTwoBoneFixB :441) đặt world rotation của khớp
     = qbetween(hướng-nghỉ, hướng-đích) — tức BỎ QUA world rotation lúc nghỉ
     R0 của khớp. Đúng chỉ khi R0 ≈ identity (rig Mixamo/CMU: giữ chân tại
     chỗ endErr 0 mm). Với rig Blender (monk hoathuong2: R0 của đùi ≈ xoay
     180° quanh Z) thì sai hẳn: Fix B giữ chân tại chỗ cũng báo endErr
     1124 mm, chân bay lên 1,12 m (đo thật trên assets/hoathuong2.glb).
     Bản sửa (chỉ trong module này, KHÔNG sửa 98): R_mới = Q · R0 — với khớp
     gốc Q · R0_lúc-nghỉ; với khớp giữa Q · R_hiện_tại (sau khi xoay gốc).
     Kiểm: mannequin vẫn 0 mm (không hồi quy), monk về ~0 mm. */
  function restChildDir2(sc, a, b) {
    const W0 = SK.worldRest(sc);
    const d = M.sub(M.m4pos(W0[b]), M.m4pos(W0[a]));
    return M.len(d) > 1e-9 ? M.norm(d) : [0, -1, 0];
  }
  function solveTwoBoneFixB2(sc, p, a, b, c, T, poleDir, o = {}) {
    const W = POSE.world(p);
    const A = M.m4pos(W[a]), B = M.m4pos(W[b]), C = M.m4pos(W[c]);
    const l1 = M.dist(A, B), l2 = M.dist(B, C);
    if (l1 < 1e-6 || l2 < 1e-6) return { ok: false, missing: ['đoạn xương ~0'] };
    const maxLen = (l1 + l2) * (o.maxReach != null ? o.maxReach : 1.0); // Fix B (1): ×1,0
    const toT = M.sub(T, A), distRaw = M.len(toT);
    const dist = clamp(distRaw, 0.01, maxLen);
    const clamped = distRaw > maxLen;
    const dir = M.norm(toT);
    let pole = poleDir ? M.norm(poleDir.slice()) : [0, 0, 1];
    if (o.poleAngleDeg) pole = M.m3v(M.axisAngle(dir, o.poleAngleDeg * D2R), pole);
    const cos0 = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    const angle0 = Math.acos(cos0);
    const cos1 = clamp((l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2), -1, 1);
    let bendAxis = M.cross(dir, pole);
    if (M.len(bendAxis) < 1e-4) bendAxis = [1, 0, 0]; else bendAxis = M.norm(bendAxis);
    const upperDir = M.m3v(M.axisAngle(bendAxis, angle0), dir); // Fix B (2): +angle0
    // root: R_mới = Q · R0 (R0 = world rotation LÚC NGHỈ — 98 thiếu · R0).
    // LƯU Ý: phải dùng R0 lúc nghỉ (SK.worldRest), KHÔNG phải rotation hiện
    // tại (oldRootWQ): ở tư thế guard, rotation hiện tại đã xoay xa rest nên
    // Q · R_hiện_tại sai 346 mm trên mannequin (đo thật, bản trước).
    const rootChildDir = o.restChildDirRoot || restChildDir2(sc, a, b);
    const oldRootWQ = M.m32q(M.m4rot3(W[a])); // chỉ dùng cho midOffLocal dưới
    const R0a = M.m4rot3(SK.worldRest(sc)[a]);
    const qRootWorld = M.qmul(M.qbetween(rootChildDir, upperDir), M.m32q(R0a));
    POSE.setWorldRot(p, a, M.q2m3(qRootWorld), W);
    // mid: kneePos tính đúng khung — offset mid ở local của root (quat thế
    // giới CŨ) rồi xoay bằng quat thế giới MỚI; shinDir = đích − kneePos
    const W2 = POSE.world(p);
    const midOffLocal = M.m3v(M.m3T(M.q2m3(oldRootWQ)), M.sub(B, A));
    const kneePos = M.add(A, M.m3v(M.q2m3(qRootWorld), midOffLocal));
    const shinDir = M.norm(M.sub(T, kneePos));
    // mid: R_mới = Q · R0 (R0 lúc nghỉ của khớp giữa — như 98 + · R0)
    const midChildDir = o.restChildDirMid || restChildDir2(sc, b, c);
    const R0b = M.m4rot3(SK.worldRest(sc)[b]);
    const qMidWorld = M.qmul(M.qbetween(midChildDir, shinDir), M.m32q(R0b));
    POSE.setWorldRot(p, b, M.q2m3(qMidWorld), W2); // Fix B (3): shinDir
    if (o.keepEnd !== false) { const W3 = POSE.world(p); POSE.setWorldRot(p, c, M.m4rot3(W[c]), W3); }
    const W4 = POSE.world(p);
    const endErrMm = mm(M.dist(M.m4pos(W4[c]), T));
    const bendDeg = +((Math.PI - Math.acos(cos1)) * R2D).toFixed(2);
    return { ok: true, endErrMm, midPos: M.m4pos(W4[b]).map(v => +v.toFixed(4)), kneePos: kneePos.map(v => +v.toFixed(4)),
      bendDeg, clamped, distMm: mm(distRaw), reachMm: mm(l1 + l2), maxLenMm: mm(maxLen) };
  }
  /* cực mặc định của 1 chuỗi (như poleRefDir 98 — đo thật từ rest) */
  function poleRefDir2(sc, joints, bend) {
    const W0 = SK.worldRest(sc), [a, b, c] = joints;
    const A = M.m4pos(W0[a]), B = M.m4pos(W0[b]), C = M.m4pos(W0[c]);
    const u = M.norm(M.sub(C, A)), L = M.dist(A, B) + M.dist(B, C);
    let d = M.sub(M.sub(B, A), M.scl(u, M.dot(M.sub(B, A), u)));
    if (M.len(d) < 0.02 * L) { const F = POSE.frontOf(sc); d = bend === 'front' ? F : M.scl(F, -1); }
    const axisPt = M.add(A, M.scl(u, M.dot(M.sub(B, A), u)));
    return { u, dir: M.norm(d), L, A, B, C, axisPt };
  }
  function poleAngleToPole2(sc, joints, bend, angleDeg) {
    const ref = poleRefDir2(sc, joints, bend);
    const dir = M.m3v(M.axisAngle(ref.u, angleDeg * D2R), ref.dir);
    return M.add(ref.axisPt, M.scl(dir, ref.L * 0.6));
  }
  /* tư thế FK mẫu cho hiệu chuẩn pole (như samplePosesFixB 98) */
  function samplePosesFixB2(sc, key) {
    const chains = POSE.chainsOf(sc), ch = chains[key];
    if (!ch || ch.type !== 'two') return { ok: false, missing: ['không có chuỗi 2-bone: ' + key] };
    const ref = poleRefDir2(sc, ch.joints, ch.bend);
    const isLeg = key.indexOf('leg') === 0;
    const bends = isLeg ? [0, 30, 60, 90] : [0, 30, 60, 90, 120];
    const swings = isLeg ? [-20, 0, 30] : [-30, 0, 45];
    const F = POSE.frontOf(sc), hinge = M.norm(M.cross(ref.u, ref.dir));
    const [root, mid] = ch.joints, samples = [];
    const mk = (label, swing, bend, side) => {
      const p = POSE.fromRest(sc);
      if (swing) POSE.rotateWorld(p, root, hinge, swing * D2R);
      if (side) POSE.rotateWorld(p, root, F, side * D2R);
      if (bend) POSE.rotateWorld(p, mid, hinge, -bend * D2R);
      samples.push({ label, pose: p, swing, bend, side });
    };
    for (const swing of swings) for (const bend of bends) mk('vung ' + swing + '° + gập ' + bend + '°', swing, bend, 0);
    for (const side of [20, -20]) mk('dạng ' + side + '° + gập 60°', 0, 60, side);
    return { ok: true, key, samples, joints: ch.joints.slice(), bend: ch.bend };
  }
  /* hiệu chuẩn pole_angle bằng solver Fix B ĐÃ SỬA: quét 0°→360°, không hardcode */
  function calibratePole2(sc, key, o = {}) {
    const sp = samplePosesFixB2(sc, key);
    if (!sp.ok) return sp;
    const step = clamp(Math.round(o.step || 5) || 5, 1, 45);
    const ref = poleRefDir2(sc, sp.joints, sp.bend);
    const table = [];
    for (let ang = 0; ang < 360; ang += step) {
      const poleDir = M.m3v(M.axisAngle(ref.u, ang * D2R), ref.dir);
      let sum = 0, max = 0;
      for (const s of sp.samples) {
        const W = POSE.world(s.pose), T = M.m4pos(W[sp.joints[2]]), trueMid = M.m4pos(W[sp.joints[1]]);
        const p2 = POSE.fromRest(sc);
        solveTwoBoneFixB2(sc, p2, sp.joints[0], sp.joints[1], sp.joints[2], T, poleDir, { keepEnd: false });
        const e = M.dist(M.m4pos(POSE.world(p2)[sp.joints[1]]), trueMid) * MM;
        sum += e; if (e > max) max = e;
      }
      table.push({ angle: ang, errorMm: +(sum / sp.samples.length).toFixed(2), maxMm: +max.toFixed(2) });
    }
    let best = table[0];
    for (const r of table) if (r.errorMm < best.errorMm - 1e-9 || (Math.abs(r.errorMm - best.errorMm) <= 1e-9 && r.maxMm < best.maxMm)) best = r;
    return { ok: true, key, angle: best.angle, errorMm: best.errorMm, maxMm: best.maxMm, step, samples: sp.samples.length, table };
  }
  /* kéo 1 điểm → IK Fix B ĐÃ SỬA giải phần còn lại (như dragSolve 98) */
  function dragSolve2(sc, p, key, target, o = {}) {
    const chains = POSE.chainsOf(sc);
    const ch = chains[key];
    if (!ch || ch.type !== 'two') return { ok: false, missing: ['không có chuỗi 2-bone: ' + key] };
    const [a, b, c] = ch.joints;
    let pole = o.pole || null;
    if (!pole && typeof IKPOLE !== 'undefined') { try { pole = IKPOLE.getPole(sc, key) || IKPOLE.defaultPolePos(sc, key, p); } catch (e) {} }
    if (!pole) { try { pole = POSE.poleOf(POSE.world(p), ch, sc); } catch (e) {} }
    const poleDir = pole ? M.norm(M.sub(pole, M.m4pos(POSE.world(p)[a]))) : null;
    const r = solveTwoBoneFixB2(sc, p, a, b, c, target, poleDir, o);
    if (!r.ok) return r;
    return { ok: true, key, endErrMm: r.endErrMm, midPos: r.midPos, bendDeg: r.bendDeg,
      clamped: r.clamped, target: target.map(v => +v.toFixed(4)), pole: pole ? pole.map(v => +v.toFixed(4)) : null,
      joints: ch.joints.slice(), names: ch.joints.map(j => sc.nodes[j].name) };
  }

  /* ---------------- key-pose ---------------- */
  function buildKeyPoses(sc, poseId, o = {}) {
    const def = POSES[poseId];
    if (!def) return { ok: false, missing: ['không có tư thế: ' + poseId] };
    if (!hasCZ()) return { ok: false, missing: ['CASCADEUR (98) chưa nạp'] };
    const R = SK.roles(sc);
    const s = unitScale(sc);
    const keys = [];
    for (const k of def.keys) {
      let p = POSE.fromRest(sc);
      let ap;
      if (s === 1) {
        ap = CASCADEUR.applyPreset(sc, p, k.preset, { angleScale: o.angleScale, yawDeg: o.yawDeg });
      } else {
        // Rig đơn vị cm/mm: hips preset tính bằng mét bị áp nguyên đơn vị rig
        // (vd −0,06 m thành −0,06 đơn vị = −0,6 mm thật) — áp preset KHÔNG ground,
        // nhân phần hips lên 1/s, rồi groundPose lại với giới hạn mm thật.
        ap = CASCADEUR.applyPreset(sc, p, k.preset, { angleScale: o.angleScale, yawDeg: o.yawDeg, ground: false });
        if (R.hips != null) {
          const restT = sc.nodes[R.hips].t, d = M.sub(p.t[R.hips], restT);
          p.t[R.hips] = [restT[0] + d[0] / s, restT[1] + d[1] / s, restT[2] + d[2] / s];
        }
        const pr = CASCADEUR.PRESETS[k.preset];
        if (!pr.airborne) { try { ap.ground = CASCADEUR.groundPose(sc, p, { maxCorrectionMm: 30 / s }); } catch (e) { ap.ground = { ok: false, missing: [e.message] }; } }
      }
      if (!ap.ok) return { ok: false, missing: ['preset "' + k.preset + '": ' + (ap.missing || []).join('; ')] };
      if (k.mirror) { const m = CASCADEUR.mirrorPoseSafe(p); if (!m.ok) return { ok: false, missing: ['không lật gương được key "' + k.preset + '": ' + (m.missing || []).join('; ')] }; p = m.pose; }
      // key đứng: hạ hông cho chân chạm sàn (rest hông cao bất thường thì hạ
      // nhiều — vd monk hoathuong2 hạ ~1120 mm); key bay / lộn thì bỏ qua.
      let ground = null;
      const pr = CASCADEUR.PRESETS[k.preset];
      const airborneKey = (pr && pr.airborne) || (k.hipsPitch != null && k.hipsPitch % 360 !== 0);
      if (!airborneKey) {
        ground = groundKey(sc, p);
        // Không hạ được (chân không với tới sàn — vd preset đặt chân sai trục
        // trên rig lạ) thì BÁO chứ không fail cả key: pose vẫn trả về kèm số
        // đo (đế bay bao nhiêu, IK bao nhiêu) để user thấy, thay vì giấu lỗi
        // bằng "Không áp được". stanceOk/balanceOk sẽ là false.
      }
      if (k.hipsPitch != null && k.hipsPitch % 360 !== 0 && R.hips != null) {
        try { POSE.rotateWorld(p, R.hips, [1, 0, 0], k.hipsPitch * D2R); } catch (e) { return { ok: false, missing: ['không xoay hông key "' + k.preset + '": ' + e.message] }; }
      }
      keys.push({ pose: p, at: k.at, preset: k.preset, mirror: !!k.mirror, hipsPitch: k.hipsPitch != null ? k.hipsPitch : 0, applied: ap, ground });
    }
    return { ok: true, poseId, keys };
  }
  /* key đại diện của tư thế có đang bay không (preset airborne, hoặc hông đã xoay) */
  function repIsAirborne(def) {
    const k = def.keys[def.repKey];
    if (!k) return false;
    if (hasCZ() && CASCADEUR.PRESETS[k.preset] && CASCADEUR.PRESETS[k.preset].airborne) return true;
    return (k.hipsPitch != null && k.hipsPitch % 360 !== 0);
  }

  /* ---------------- áp 1 tư thế + đo ---------------- */
  function applyPose(sc, poseId, o = {}) {
    const def = POSES[poseId];
    if (!def) return { ok: false, missing: ['không có tư thế: ' + poseId] };
    const bk = buildKeyPoses(sc, poseId, o);
    if (!bk.ok) return bk;
    const rep = bk.keys[def.repKey];
    const p = POSE.clone(rep.pose);
    const airborne = repIsAirborne(def);
    let ik = null, corrected = null;
    if (!airborne) {
      // chân trụ: IK Fix B đưa cổ chân về neo sàn, rồi sửa thăng bằng (giữ chân)
      ik = solveLegsToFloor(sc, p);
      if (hasCZ()) { try { corrected = CASCADEUR.correctPose(sc, p, o); } catch (e) { corrected = { ok: false, missing: [e.message] }; } }
      // correctPose (98) tự gọi shiftHipsKeepFeet dùng Fix B cũ — trên rig
      // Blender có thể làm chân lệch lại; neo chân lại bằng Fix B ĐÃ SỬA.
      // Trên rig thường đây là no-op (chân đã ở sàn, endErr ~0).
      ik = solveLegsToFloor(sc, p);
    }
    const m = measurePose(sc, p);
    state.poseId = poseId;
    state.autoPose = POSE.clone(p);
    const stanceOk = airborne ? null : (m.soleL != null && m.soleR != null && m.soleL >= -1 && m.soleL <= 2 && m.soleR >= -1 && m.soleR <= 2 && (m.maxSinkMm == null || m.maxSinkMm <= 1));
    const balOk = airborne ? null : (m.balance && m.balance.marginMm != null ? m.balance.marginMm > 0 : null);
    return { ok: true, procedural: true, poseId, label: def.label, kind: def.kind, support: def.support,
      airborne, pose: p, repKey: def.repKey, repPreset: rep.preset, repHipsPitch: rep.hipsPitch,
      groundDroppedMm: rep.ground ? rep.ground.droppedMm : 0,
      groundOk: rep.ground ? rep.ground.ok : null,
      keys: bk.keys.map(k => ({ preset: k.preset, at: k.at, mirror: k.mirror, hipsPitch: k.hipsPitch, coverage: k.applied.coverage, droppedMm: k.ground ? k.ground.droppedMm : null })),
      ik, corrected, measurements: m, stanceOk, balanceOk: balOk,
      note: def.desc };
  }

  /* ---------------- sinh clip từ key-pose ---------------- */
  function buildPoseClip(sc, poseId, o = {}) {
    const def = POSES[poseId];
    if (!def) return { ok: false, missing: ['không có tư thế: ' + poseId] };
    const bk = buildKeyPoses(sc, poseId, o);
    if (!bk.ok) return bk;
    const fps = o.fps || 30;
    const durS = o.durationS != null ? o.durationS : def.durationS;
    const n = Math.max(2, Math.round(durS * fps) + 1);
    const name = 'AutoPose_' + poseId;
    let anim;
    if (hasTIMELINE()) { try { anim = TIMELINE.createClip(sc, name, n, fps); } catch (e) { anim = POSE.restAnim(sc, n, fps, name); } }
    else anim = POSE.restAnim(sc, n, fps, name);
    anim.meta = { procedural: true, generator: 'autopose-149', pose: poseId,
      source: 'procedural — không phải AI, không phải mocap', keys: bk.keys.map(k => k.preset) };
    const atF = bk.keys.map(k => ({ pose: k.pose, at: Math.round(k.at * (n - 1)) }));
    atF.sort((a, b) => a.at - b.at);
    for (let k = 0; k < n; k++) {
      let i = 0;
      while (i < atF.length - 2 && k > atF[i + 1].at) i++;
      const A = atF[i], B = atF[Math.min(i + 1, atF.length - 1)];
      const span = Math.max(1, B.at - A.at);
      const t = M.smooth01(clamp((k - A.at) / span, 0, 1));
      const p = CASCADEUR.interpolatePoses(A.pose, B.pose, t);
      POSE.writeFrame(anim, k, p);
    }
    // mẫu 3 frame: đầu / giữa / cuối — đo thăng bằng + đế chân (không sửa clip)
    const samples = [];
    for (const k of [0, Math.floor(n / 2), n - 1]) samples.push({ frame: k, m: measurePose(sc, POSE.sample(sc, anim, k)) });
    let loop = null;
    const wantLoop = o.loop != null ? o.loop : !!def.loop;
    if (wantLoop) {
      const before = loopError(sc, anim);
      const blend = clamp(Math.round((o.loopBlendSec != null ? o.loopBlendSec : 0.25) * fps), 2, Math.floor(n / 3));
      if (hasTIMELINE()) { try { TIMELINE.makeLoop(sc, anim, blend); } catch (e) { SOLVE.makeLoop(anim.tracks, n, blend); } }
      else SOLVE.makeLoop(anim.tracks, n, blend);
      const after = loopError(sc, anim);
      loop = { before, after, blendFrames: blend,
        note: 'loop 0°/0 mm (nếu có) là do key đầu = key cuối + blend cưỡng bức — phải đọc cả before.' };
    }
    return { ok: true, procedural: true, anim, poseId, label: def.label, frames: n, fps,
      durationS: +((n - 1) / fps).toFixed(2), keys: atF.length, samples, loop };
  }

  /* ---------------- chỉnh từng bộ phận ---------------- */
  function partJoints(sc, partId) {
    const def = PARTS[partId];
    if (!def) return { ok: false, missing: ['không có bộ phận: ' + partId] };
    const R = SK.roles(sc);
    const joints = [], missing = [];
    for (const role of def.roles) { const j = R[role]; if (j == null) missing.push(role); else joints.push(j); }
    if (def.fingersFrom && R[def.fingersFrom] != null) {
      // các khớp ngón = khớp con cháu của bàn tay
      const stack = [R[def.fingersFrom]];
      while (stack.length) {
        const cur = stack.pop();
        for (const c of (sc.nodes[cur].children || [])) {
          stack.push(c);
          if (sc.joints.indexOf(c) >= 0 && joints.indexOf(c) < 0) joints.push(c);
        }
      }
    }
    return { ok: true, part: partId, label: def.label, joints, missingRoles: missing };
  }
  function outsideDrift(sc, before, after, maskSet) {
    const R = SK.roles(sc); let maxDeg = 0, worst = '';
    for (const j of sc.joints) {
      if (maskSet.has(j) || j === R.hips) continue;
      const d = M.qangle(before.r[j], after.r[j]) * R2D;
      if (d > maxDeg) { maxDeg = d; worst = sc.nodes[j].name; }
    }
    let hipsMm = null;
    if (R.hips != null) hipsMm = +mm(M.dist(before.t[R.hips], after.t[R.hips])).toFixed(3);
    return { maxDeg: +maxDeg.toFixed(4), worstJoint: worst, hipsMm };
  }
  /* Chỉnh 1 bộ phận bằng Euler cục bộ (set: tuyệt đối như preset; delta: cộng
     thêm). Chỉ chạm khớp trong mặt nạ — các khớp ngoài mặt nạ phải lệch ≈ 0°. */
  function applyPartEuler(sc, pose, partId, eulerMap, o = {}) {
    const pj = partJoints(sc, partId);
    if (!pj.ok) return pj;
    const mask = new Set(pj.joints);
    const R = SK.roles(sc);
    const before = POSE.clone(pose);
    const weight = o.weight != null ? clamp(o.weight, 0, 1) : 1;
    const mode = o.mode || 'set';
    const applied = [], missing = [];
    for (const role in eulerMap) {
      const j = R[role];
      if (j == null) { missing.push(role); continue; }
      if (!mask.has(j)) { missing.push(role + ' (không thuộc ' + PARTS[partId].label + ')'); continue; }
      const e = eulerMap[role];
      const restQ = sc.nodes[j].r;
      let target;
      if (mode === 'delta') target = M.qmul(before.r[j], M.m32q(M.eulerToM3('XYZ', e)));
      else target = M.qmul(restQ, M.m32q(M.eulerToM3('XYZ', e)));
      pose.r[j] = M.qslerp(before.r[j], target, weight);
      applied.push({ role, joint: j, name: sc.nodes[j].name });
    }
    const drift = outsideDrift(sc, before, pose, mask);
    return { ok: true, part: partId, label: PARTS[partId].label, mode, weight, applied, missing,
      maxOutsideDriftDeg: drift.maxDeg, worstOutsideJoint: drift.worstJoint, hipsDriftMm: drift.hipsMm,
      note: 'chỉ sửa khớp trong mặt nạ ' + PARTS[partId].label + ' — khớp ngoài lệch tối đa ' + drift.maxDeg + '° (phải ≈ 0°).' };
  }
  /* Kéo đầu mút 1 bộ phận (tay/chân) tới đích thế giới bằng IK Fix B — chỉ
     giải chuỗi 2-bone trong bộ phận, không chạm khớp ngoài. */
  function movePartEnd(sc, pose, partId, target, o = {}) {
    const def = PARTS[partId];
    if (!def || !def.chain) return { ok: false, missing: ['bộ phận "' + partId + '" không có chuỗi 2-bone (chỉ tay/chân kéo được bằng IK)'] };
    const pj = partJoints(sc, partId);
    if (!pj.ok) return pj;
    if (!hasCZ()) return { ok: false, missing: ['CASCADEUR (98) chưa nạp'] };
    const R = SK.roles(sc);
    const ch = def.chain.map(r => R[r]);
    if (ch.some(j => j == null)) return { ok: false, missing: ['thiếu xương chuỗi ' + partId + ': ' + def.chain.filter(r => R[r] == null).join(', ')] };
    const before = POSE.clone(pose);
    const pole = o.pole || (POSE.frontOf ? POSE.frontOf(sc) : [0, 0, 1]);
    const r = solveTwoBoneFixB2(sc, pose, ch[0], ch[1], ch[2], target, pole, { keepEnd: true });
    if (!r.ok) return { ok: false, missing: ['Fix B thất bại: ' + (r.missing || []).join('; ')] };
    const drift = outsideDrift(sc, before, pose, new Set(ch));
    return { ok: true, part: partId, label: def.label, endErrMm: +(r.endErrMm * unitScale(sc)).toFixed(2), bendDeg: +r.bendDeg.toFixed(1),
      target: target.map(v => +v.toFixed(4)), maxOutsideDriftDeg: drift.maxDeg, worstOutsideJoint: drift.worstJoint,
      hipsDriftMm: drift.hipsMm };
  }

  /* ---------------- chuyển chế độ AutoPosing ↔ thủ công ---------------- */
  function getMode() { return { mode: state.mode, poseId: state.poseId }; }
  function enterManual(sc, pose) {
    state.manualPose = POSE.clone(pose);
    state.mode = 'manual';
    return { ok: true, mode: 'manual', poseId: state.poseId, note: 'Đã chuyển sang điều khiển thủ công — pose hiện tại giữ nguyên, không mất pose.' };
  }
  function enterAuto(sc, pose) {
    state.autoPose = POSE.clone(pose);
    state.mode = 'autopose';
    return { ok: true, mode: 'autopose', poseId: state.poseId, note: 'Đã chuyển về AutoPosing — pose hiện tại giữ nguyên (áp lại tư thế là hành động riêng, dùng nút tư thế).' };
  }
  /* Round-trip: áp pose AutoPosing → sang thủ công → về AutoPosing → đo lệch.
     Đo 2 lớp: (a) snapshot mode-switch (clone chính xác — phải = 0);
     (b) qua frame clip (writeFrame Float32 → sample lại — lệch làm tròn ~0). */
  function roundTrip(sc, poseId, o = {}) {
    const a = applyPose(sc, poseId, o);
    if (!a.ok) return a;
    const p0 = a.pose;
    enterManual(sc, p0);
    enterAuto(sc, p0);
    const dMode = poseDiff(p0, state.autoPose);
    let dClip = null;
    try {
      const tmp = hasTIMELINE() ? TIMELINE.createClip(sc, '__ap_roundtrip', 2, 30) : POSE.restAnim(sc, 2, 30, '__ap_roundtrip');
      POSE.writeFrame(tmp, 0, p0);
      POSE.writeFrame(tmp, 1, p0);
      dClip = poseDiff(p0, POSE.sample(sc, tmp, 0));
    } catch (e) { dClip = { maxDeg: null, worstJoint: '', hipsMm: null, error: e.message }; }
    return { ok: true, poseId, label: a.label, modeSwitch: dMode, clipRoundTrip: dClip,
      pass: dMode.maxDeg < 0.01 && (dClip.maxDeg == null || dClip.maxDeg < 0.01),
      note: 'chuyển chế độ giữ pose: lệch khớp lớn nhất ' + dMode.maxDeg + '° (mode-switch) / ' + (dClip.maxDeg == null ? '—' : dClip.maxDeg + '°') + ' (qua frame clip).' };
  }
  /* Round-trip có sửa tay ở chế độ thủ công: sửa xong chuyển qua lại, sửa phải
     còn nguyên, các khớp khác lệch 0. */
  function roundTripWithEdit(sc, poseId, o = {}) {
    const a = applyPose(sc, poseId, o);
    if (!a.ok) return a;
    const p0 = a.pose;
    const pBefore = POSE.clone(p0); // chụp TRƯỚC khi sửa tay (p0 === a.pose, cùng object)
    enterManual(sc, p0);
    const edit = applyPartEuler(sc, p0, 'armR', { upperarm_R: [10, 0, 0] }, { mode: 'delta', weight: 1 });
    if (!edit.ok) return edit;
    const pEdited = POSE.clone(p0);
    enterAuto(sc, p0);
    const d = poseDiff(pEdited, state.autoPose);
    const R = SK.roles(sc);
    const editedDeg = R.upperarm_R != null ? +(M.qangle(pBefore.r[R.upperarm_R], p0.r[R.upperarm_R]) * R2D).toFixed(2) : null;
    return { ok: true, poseId, label: a.label, edit,
      editedJointDeg: editedDeg,
      afterSwitchMaxDeg: d.maxDeg, afterSwitchWorst: d.worstJoint,
      pass: edit.maxOutsideDriftDeg < 0.01 && d.maxDeg < 0.01,
      note: 'sửa tay phải +10° ở chế độ thủ công, chuyển qua lại: sửa còn ' + editedDeg + '°, các khớp khác lệch tối đa ' + d.maxDeg + '°.' };
  }

  /* Cầu nối DUY NHẤT 149 → Pose Library 153 (Đội 9 tích hợp, 2026-12-06):
     output native của 149 là POSE {r,t} (quat theo chỉ số khớp) — KHÔNG đi
     thẳng vào POSELIB.fromAutoPose() (chỉ nhận {joints} role-Euler hoặc
     {bones} tên-xương-Euler). Đường duy nhất: capturePose(sc, pose) của 153
     (chụp POSE {r,t} → pose JSON role-Euler, làm tròn 0,001°) rồi libAdd vào
     thư viện. KHÔNG viết exporter mỏng {r,t}→{joints} trong 149 (quat→Euler
     mất chính xác + trùng logic đã có trong capturePose). fromAutoPose() vẫn
     giữ nguyên cho input dạng preset/{joints}/{bones} bên ngoài — không phải
     đường của 149. */
  const getPOSELIB = () => {
    if (typeof POSELIB !== 'undefined') return POSELIB;
    try { if (typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.POSELIB) return window.BVHAPP.POSELIB; } catch (e) {}
    return null;
  };
  function toPoseLib(sc, poseId, o = {}) {
    const PL = getPOSELIB();
    if (!PL) return { ok: false, missing: ['POSELIB (153) chưa nạp — chưa nối được Pose Library'] };
    const a = applyPose(sc, poseId, o);
    if (!a.ok) return a;
    const cap = PL.capturePose(sc, a.pose, { name: o.name || a.label, category: 'autopose', source: 'autopose-149' });
    if (!cap.ok) return cap;
    let libAdded = null;
    if (o.lib) { libAdded = PL.libAdd(o.lib, cap.pose); if (!libAdded.ok) return { ok: false, errors: libAdded.errors, poseJson: cap.pose }; }
    // kiểm round-trip: áp lại pose JSON lên nhân vật, đo lệch so với POSE gốc.
    let rt = null;
    try {
      const back = PL.applyPose(sc, cap.pose, {});
      if (back.ok) { const d = poseDiff(a.pose, back.pose); rt = { maxDeg: d.maxDeg, worstJoint: d.worstJoint, hipsMm: d.hipsMm }; }
      else rt = { maxDeg: null, worstJoint: '', hipsMm: null, error: (back.errors || back.missing || []).join('; ') };
    } catch (e) { rt = { maxDeg: null, worstJoint: '', hipsMm: null, error: e.message }; }
    const pass = rt.maxDeg != null && rt.maxDeg < 0.01;
    return { ok: true, poseId, label: a.label, poseJson: cap.pose, jointsCaptured: cap.jointsCaptured,
      libAdded: libAdded ? { id: libAdded.pose.id, count: libAdded.count } : null,
      roundTrip: rt, pass,
      note: '149 → capturePose() → Pose Library; áp lại lệch khớp lớn nhất ' + (rt.maxDeg == null ? '—' : rt.maxDeg + '°') + (pass ? ' (≈ 0° — ĐẠT).' : ' — CHƯA ĐẠT (< 0,01°).') };
  }

  /* ---------------- chuyển tư thế mượt (nội suy) ---------------- */
  function transitionPoses(sc, poseA, poseB, o = {}) {
    if (!hasCZ()) return { ok: false, missing: ['CASCADEUR (98) chưa nạp'] };
    const frames = o.frames || 30, fps = o.fps || 30;
    const name = o.name || 'AutoPose_transition';
    const anim = hasTIMELINE() ? TIMELINE.createClip(sc, name, frames, fps) : POSE.restAnim(sc, frames, fps, name);
    anim.meta = { procedural: true, generator: 'autopose-149', source: 'procedural — không phải AI, không phải mocap' };
    for (let k = 0; k < frames; k++) {
      const t = M.smooth01(frames === 1 ? 1 : k / (frames - 1));
      POSE.writeFrame(anim, k, CASCADEUR.interpolatePoses(poseA, poseB, t));
    }
    let maxPop = 0, popFrame = -1, popJoint = '';
    for (let k = 1; k < frames; k++) {
      const d = poseDiff(POSE.sample(sc, anim, k - 1), POSE.sample(sc, anim, k));
      if (d.maxDeg > maxPop) { maxPop = d.maxDeg; popFrame = k; popJoint = d.worstJoint; }
    }
    return { ok: true, anim, frames, fps, maxPopDeg: +maxPop.toFixed(3), popFrame, popJoint,
      note: 'nội suy slerp + smoothstep ' + frames + 'f — nhảy góc lớn nhất/frame ' + maxPop.toFixed(2) + '° (ngưỡng pop 20° của module 98).' };
  }

  /* ======================================================================
     §4A — ĐIỀU KHIỂN BẰNG ĐIỂM CHÍNH + TỰ CHỈNH THEO TƯ THẾ (spec bổ sung)
     Dùng lại code Đội 4 Cascadeur (98): dragSolve (:510), calibratePoleAngleFixB
     (:528, quét 0°→360° — KHÔNG hardcode góc pole), poleAngleToPole/poleRefDir,
     shiftHipsKeepFeet (:93), poleErrorFixB. Tất cả procedural, đo được.
     - Kéo 1 điểm (tay/chân/hông): IK Fix B giải phần còn lại; pole tự hiệu
       chuẩn khi o.autoPole (mặc định bật cho tay/chân).
     - Tự chỉnh theo tư thế: cột sống, vai+hông (xoay ngược nhau), đầu+cổ,
       khuỷu, gối, bàn chân — mỗi cái là chỉnh 1 bộ phận (mặt nạ § trên) +
       đo lệch ngoài bộ phận; cộng 2 bước tự động: cân bằng đầu (đầu giữ
       ngang khi thân ngả) và phẳng bàn chân (đế chạm sàn khi ống chân nghiêng).
     ====================================================================== */
  const DRAG_POINTS = {
    hand_L: { label: 'Tay trái', chain: 'armL', part: 'armL' },
    hand_R: { label: 'Tay phải', chain: 'armR', part: 'armR' },
    foot_L: { label: 'Chân trái', chain: 'legL', part: 'legL' },
    foot_R: { label: 'Chân phải', chain: 'legR', part: 'legR' },
    hips: { label: 'Hông', chain: null, part: null },
  };
  function calibratePole(sc, chainKey, o = {}) {
    if (!hasCZ()) return { ok: false, missing: ['CASCADEUR (98) chưa nạp'] };
    const r = calibratePole2(sc, chainKey, { step: o.step || 10 });
    if (!r.ok) return r;
    const s = unitScale(sc);
    return Object.assign({}, r, { errorMm: +(r.errorMm * s).toFixed(2), maxMm: +(r.maxMm * s).toFixed(2),
      table: r.table.map(t => ({ angle: t.angle, errorMm: +(t.errorMm * s).toFixed(2), maxMm: +(t.maxMm * s).toFixed(2) })) });
  }
  /* Dịch hông giữ chân (như shiftHipsKeepFeet 98:93 nhưng dùng Fix B ĐÃ SỬA —
     bản 98 giải chân bằng solveTwoBoneFixB nên sai 1108 mm trên monk). */
  function shiftHipsKeepFeet2(sc, p, dx, dz, o = {}) {
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['không có hông (hips)'] };
    const W = POSE.world(p);
    const ankles = {};
    for (const s of ['L', 'R']) { const f = R['foot_' + s]; if (f != null) ankles[s] = M.m4pos(W[f]); }
    const cur = M.m4pos(W[R.hips]);
    POSE.setWorldPos(p, R.hips, [cur[0] + dx, cur[1], cur[2] + dz]);
    const pole = POSE.frontOf ? POSE.frontOf(sc) : [0, 0, 1];
    let maxErr = 0, solved = 0;
    for (const s of ['L', 'R']) {
      if (ankles[s] == null || R['upperleg_' + s] == null || R['lowerleg_' + s] == null || R['foot_' + s] == null) continue;
      const r = solveTwoBoneFixB2(sc, p, R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s], ankles[s], pole, { keepEnd: true });
      if (r.ok) { solved++; maxErr = Math.max(maxErr, r.endErrMm); }
    }
    const after = M.m4pos(POSE.world(p)[R.hips]);
    return { ok: true, movedMm: +mm(Math.hypot(after[0] - cur[0], after[2] - cur[2])).toFixed(1), maxFootErrMm: +maxErr.toFixed(1), feetSolved: solved };
  }
  /* Kéo 1 điểm tới đích thế giới [x,y,z] (m). Tay/chân: dragSolve Fix B (+ pole
     tự hiệu chuẩn khi o.autoPole). Hông: shiftHipsKeepFeet (XZ) + hạ/nâng Y rồi
     Fix B đưa chân về neo sàn. Trả endErrMm + lệch ngoài chuỗi (≈ 0°). */
  function dragPoint(sc, pose, point, target, o = {}) {
    const dp = DRAG_POINTS[point];
    if (!dp) return { ok: false, missing: ['không có điểm kéo: ' + point + ' (tay/chân trái/phải, hông)'] };
    if (!hasCZ()) return { ok: false, missing: ['CASCADEUR (98) chưa nạp'] };
    const before = POSE.clone(pose);
    if (point === 'hips') {
      const R = SK.roles(sc);
      if (R.hips == null) return { ok: false, missing: ['không có hông (hips)'] };
      const W = POSE.world(pose), cur = M.m4pos(W[R.hips]);
      const dx = target[0] - cur[0], dz = target[2] - cur[2], dy = target[1] - cur[1];
      const sh = shiftHipsKeepFeet2(sc, pose, dx, dz, o);
      if (!sh.ok) return sh;
      const s = unitScale(sc);
      let yAppliedMm = 0;
      if (Math.abs(dy) > 0.001) {
        // hạ/nâng hông theo Y rồi Fix B đưa chân về neo sàn cũ
        const W2 = POSE.world(pose), n = sc.nodes[R.hips];
        const Wp = n.parent != null ? W2[n.parent] : M.m4I();
        const want = M.m4pos(W2[R.hips]); want[1] = target[1];
        pose.t[R.hips] = M.m4pt(M.m4inv(Wp), want);
        yAppliedMm = toMm(sc, dy);
        const ik = solveLegsToFloor(sc, pose);
        return { ok: true, point, label: dp.label, movedMm: +(sh.movedMm * s).toFixed(1), yAppliedMm: +yAppliedMm.toFixed(1),
          maxFootErrMm: ik.ok ? ik.maxEndErrMm : +(sh.maxFootErrMm * s).toFixed(1), feetSolved: ik.ok ? 2 : sh.feetSolved,
          note: 'kéo hông: dịch XZ ' + (sh.movedMm * s).toFixed(1) + ' mm (giữ chân) + Y ' + yAppliedMm.toFixed(1) + ' mm, chân về neo sàn sai số ' + (ik.ok ? ik.maxEndErrMm : (sh.maxFootErrMm * s).toFixed(1)) + ' mm.' };
      }
      return { ok: true, point, label: dp.label, movedMm: +(sh.movedMm * s).toFixed(1), yAppliedMm: 0,
        maxFootErrMm: +(sh.maxFootErrMm * s).toFixed(1), feetSolved: sh.feetSolved,
        note: 'kéo hông: dịch ' + (sh.movedMm * s).toFixed(1) + ' mm, chân về neo sàn sai số ' + (sh.maxFootErrMm * s).toFixed(1) + ' mm.' };
    }
    let poleAngle = null, poleErrorMm = null, polePos = null;
    const opt = Object.assign({}, o);
    if (o.autoPole !== false) {
      const cal = calibratePole2(sc, dp.chain, { step: o.poleStep || 10 });
      if (cal.ok) {
        poleAngle = cal.angle; poleErrorMm = cal.errorMm;
        try {
          const chains = POSE.chainsOf(sc), ch = chains[dp.chain];
          if (ch) { polePos = poleAngleToPole2(sc, ch.joints, ch.bend, cal.angle); opt.pole = polePos; }
        } catch (e) {}
      }
    }
    const r = dragSolve2(sc, pose, dp.chain, target, opt);
    if (!r.ok) return Object.assign({ point, label: dp.label, poleAngle, poleErrorMm }, r);
    const pj = partJoints(sc, dp.part);
    const drift = pj.ok ? outsideDrift(sc, before, pose, new Set(pj.joints)) : { maxDeg: null, worstJoint: '', hipsMm: null };
    const s = unitScale(sc);
    return { ok: true, point, label: dp.label, chain: dp.chain, endErrMm: +(r.endErrMm * s).toFixed(2),
      bendDeg: +r.bendDeg.toFixed(1), clamped: r.clamped, poleAngle, poleErrorMm: poleErrorMm == null ? null : +(poleErrorMm * s).toFixed(2),
      pole: polePos ? polePos.map(v => +v.toFixed(3)) : r.pole,
      maxOutsideDriftDeg: drift.maxDeg, worstOutsideJoint: drift.worstJoint, hipsDriftMm: drift.hipsMm,
      note: 'kéo ' + dp.label + ' tới đích: sai số đầu mút ' + r.endErrMm + ' mm · pole tự hiệu chuẩn ' + (poleAngle == null ? '—' : poleAngle + '° (sai số khớp giữa TB ' + poleErrorMm + ' mm)') + ' · khớp ngoài chuỗi lệch ' + drift.maxDeg + '°.' };
  }
  /* --- tự chỉnh từng bộ phận theo tư thế (bọc applyPartEuler, đặt tên rõ) --- */
  function adjustSpine(sc, pose, euler, o = {}) {
    return applyPartEuler(sc, pose, 'torso', { spine: euler, chest: euler }, Object.assign({ mode: 'set' }, o));
  }
  function adjustHeadNeck(sc, pose, euler, o = {}) {
    return applyPartEuler(sc, pose, 'head', { neck: euler, head: euler }, Object.assign({ mode: 'set' }, o));
  }
  /* Vai + hông xoay ngược nhau (đi/chạy/đấm: vai xoay một chiều, hông ngược lại).
     chest yaw = +yawDeg, hips yaw = −yawDeg (delta, giữ nguyên các góc khác). */
  function adjustShoulderHip(sc, pose, yawDeg, o = {}) {
    const R = SK.roles(sc);
    if (R.chest == null || R.hips == null) return { ok: false, missing: ['thiếu chest/hips'] };
    const before = POSE.clone(pose);
    const w = o.weight != null ? clamp(o.weight, 0, 1) : 1;
    const dqC = M.qaxis([0, 1, 0], yawDeg * D2R), dqH = M.qaxis([0, 1, 0], -yawDeg * D2R);
    pose.r[R.chest] = M.qslerp(before.r[R.chest], M.qmul(before.r[R.chest], dqC), w);
    pose.r[R.hips] = M.qslerp(before.r[R.hips], M.qmul(before.r[R.hips], dqH), w);
    const mask = new Set([R.chest, R.hips]);
    const drift = outsideDrift(sc, before, pose, mask);
    return { ok: true, part: 'shoulderHip', label: 'Vai + hông', yawDeg, weight: w,
      applied: [{ role: 'chest', joint: R.chest }, { role: 'hips', joint: R.hips }], missing: [],
      maxOutsideDriftDeg: drift.maxDeg, worstOutsideJoint: drift.worstJoint, hipsDriftMm: drift.hipsMm,
      note: 'vai xoay +' + yawDeg + '°, hông xoay −' + yawDeg + '° (ngược nhau) — khớp khác lệch ' + drift.maxDeg + '°.' };
  }
  /* Khuỷu: flexDeg > 0 = gập (lowerarm X −θ, theo quy ước preset 98). */
  function adjustElbow(sc, pose, side, flexDeg, o = {}) {
    const part = side === 'L' ? 'armL' : 'armR';
    return applyPartEuler(sc, pose, part, { ['lowerarm_' + side]: [-flexDeg, 0, 0] }, Object.assign({ mode: 'set' }, o));
  }
  /* Gối: flexDeg > 0 = gập (lowerleg X +θ, theo quy ước preset 98). */
  function adjustKnee(sc, pose, side, flexDeg, o = {}) {
    const part = side === 'L' ? 'legL' : 'legR';
    return applyPartEuler(sc, pose, part, { ['lowerleg_' + side]: [flexDeg, 0, 0] }, Object.assign({ mode: 'set' }, o));
  }
  /* Bàn chân: đặt Euler tuyệt đối (độ, XYZ) cho foot — vd [-15,0,0] phẳng sàn
     khi ống chân nghiêng (xem autoFlatFoot để tự tính góc). */
  function adjustFoot(sc, pose, side, euler, o = {}) {
    const part = side === 'L' ? 'legL' : 'legR';
    return applyPartEuler(sc, pose, part, { ['foot_' + side]: euler }, Object.assign({ mode: 'set' }, o));
  }
  /* Cân bằng đầu: đo pitch của đầu bằng vector up/forward của đầu (không phụ
     thuộc rest orientation của rig — Euler thế giới tuyệt đối sai với rig
     Mixamo vì rest đã xoay). pitch = atan2(up·forward, up·Y): 0 = đầu thẳng,
     + = ngả trước. Xoay ngược cổ + đầu (chia đôi) quanh trục ngang qua tai
     (lateral = norm(cross(Y, forward)) — trục ngang thế giới vuông góc hướng
     nhìn). Trả pitch trước/sau (độ). */
  function headPitchDeg(sc, p) {
    const R = SK.roles(sc);
    const W = POSE.world(p), rot = M.m4rot3(W[R.head]);
    const up = M.m3v(rot, [0, 1, 0]), fwd = M.m3v(rot, [0, 0, 1]);
    // hướng nhìn ngang (chiếu forward xuống mặt đất); đầu lộn ngược thì fallback +Z
    let fwdH = [fwd[0], 0, fwd[2]];
    if (M.len(fwdH) < 1e-6) fwdH = [0, 0, 1]; else fwdH = M.norm(fwdH);
    // up = cos(pitch)·Y + sin(pitch)·facing → pitch = atan2(up·facing, up·Y)
    return Math.atan2(M.dot(up, fwdH), M.dot(up, [0, 1, 0])) * R2D;
  }
  function autoLevelHead(sc, pose, o = {}) {
    const R = SK.roles(sc);
    if (R.head == null || R.neck == null) return { ok: false, missing: ['thiếu neck/head'] };
    const before = headPitchDeg(sc, pose);
    const w = o.weight != null ? clamp(o.weight, 0, 1) : 1;
    const corr = -before * w;
    for (const j of [R.neck, R.head]) {
      try {
        const W = POSE.world(pose), rot = M.m4rot3(W[R.head]);
        const fwd = M.m3v(rot, [0, 0, 1]);
        const lateral = M.norm(M.cross([0, 1, 0], fwd));
        if (M.len(lateral) < 1e-6) continue;
        POSE.rotateWorld(pose, j, lateral, (corr / 2) * D2R);
      } catch (e) { return { ok: false, missing: ['không xoay được đầu: ' + e.message] }; }
    }
    const after = headPitchDeg(sc, pose);
    return { ok: true, headPitchBeforeDeg: +before.toFixed(2), headPitchAfterDeg: +after.toFixed(2),
      appliedDeg: +(corr).toFixed(2), weight: w,
      note: 'đầu nghiêng ' + before.toFixed(1) + '° → ' + after.toFixed(1) + '° (cân bằng đầu, cổ + đầu chia đôi góc sửa).' };
  }
  /* Phẳng bàn chân: dùng FOOTLOCK.floorClamp (nâng cổ chân bằng IK chân +
     ngóc bàn chân khi mũi còn lún). Trả cao độ mũi/đế trước/sau (mm). */
  function autoFlatFoot(sc, pose, side, o = {}) {
    if (!hasFOOTLOCK()) return { ok: false, missing: ['FOOTLOCK (90) chưa nạp'] };
    const s = unitScale(sc);
    const read = () => {
      try { const fs = FOOTLOCK.footState(sc, pose, side); if (fs.ok) return { soleHeightMm: +(fs.soleHeightMm * s).toFixed(1), toeHeightMm: fs.toeY == null ? null : +(mm(fs.toeY - fs.floorY) * s).toFixed(1) }; } catch (e) {}
      return {};
    };
    const before = read();
    let clamped = null;
    try { const r = FOOTLOCK.floorClamp(sc, pose, { floor: true }); if (r.ok) clamped = r; } catch (e) { return { ok: false, missing: ['floorClamp lỗi: ' + e.message] }; }
    const after = read();
    return { ok: true, side, before, after, clamped: clamped ? clamped.clamped : [],
      maxPenBeforeMm: clamped ? +(clamped.maxPenBeforeMm * s).toFixed(1) : null, maxPenAfterMm: clamped ? +(clamped.maxPenAfterMm * s).toFixed(1) : null,
      note: 'bàn chân ' + (side === 'L' ? 'trái' : 'phải') + ': mũi ' + before.toeHeightMm + ' → ' + after.toeHeightMm + ' mm, đế ' + before.soleHeightMm + ' → ' + after.soleHeightMm + ' mm (so sàn).' };
  }
  /* Tự chỉnh theo tư thế: (1) cân bằng đầu, (2) phẳng bàn chân (chỉ khi đứng/
     trụ — airborne thì bỏ qua), (3) sửa thăng bằng COM (correctPose, giữ chân).
     Trả từng bước + đo lại cuối. */
  function autoCorrectPose(sc, pose, poseId, o = {}) {
    const def = POSES[poseId] || null;
    const steps = [];
    const head = autoLevelHead(sc, pose, o);
    steps.push({ step: '1 cân bằng đầu', ok: head.ok, detail: head.ok ? head.note : (head.missing || []).join('; ') });
    let feet = null;
    const airborne = def ? repIsAirborne(def) : false;
    if (!airborne && hasFOOTLOCK()) {
      const fL = autoFlatFoot(sc, pose, 'L', o), fR = autoFlatFoot(sc, pose, 'R', o);
      feet = { L: fL, R: fR };
      steps.push({ step: '2 phẳng bàn chân', ok: fL.ok && fR.ok,
        detail: (fL.ok ? fL.note : (fL.missing || []).join('; ')) + ' · ' + (fR.ok ? fR.note : (fR.missing || []).join('; ')) });
    } else steps.push({ step: '2 phẳng bàn chân', ok: true, detail: 'bỏ qua — tư thế đang bay (airborne), không có chân trụ' });
    let bal = null;
    if (hasCZ()) {
      try { bal = CASCADEUR.correctPose(sc, pose, o); } catch (e) { bal = { ok: false, missing: [e.message] }; }
      // như applyPose: neo chân lại bằng Fix B ĐÃ SỬA sau khi correctPose
      // (98 tự gọi shiftHipsKeepFeet dùng Fix B cũ) — chỉ khi đứng/trụ.
      if (!airborne) { try { solveLegsToFloor(sc, pose); } catch (e) {} }
      steps.push({ step: '3 sửa thăng bằng COM', ok: !!bal && bal.ok !== false,
        detail: bal ? ('hip-shift ' + (bal.shiftedMm || 0) + ' mm · margin ' + bal.marginBeforeMm + ' → ' + bal.marginAfterMm + ' mm · lún ' + bal.penBeforeMm + ' → ' + bal.penAfterMm + ' mm') : 'không sửa được' });
    } else steps.push({ step: '3 sửa thăng bằng COM', ok: false, detail: 'thiếu CASCADEUR (98)' });
    const m = measurePose(sc, pose);
    return { ok: steps.every(s => s.ok), poseId, steps, head, feet, balance: bal, measurements: m,
      note: 'tự chỉnh theo tư thế "' + (def ? def.label : poseId) + '": ' + steps.map(s => s.step + ' — ' + s.detail).join(' | ') };
  }

  /* ---------------- trạng thái AI thật (6 adapter, 0 kết nối) ---------------- */
  function aiStatus() {
    const ap = getAIPROVIDER();
    if (ap) {
      const list = ap.listAdapters();
      return { ok: true, engine: 'AIPROVIDER (113_aigen.js)', total: list.length,
        connected: ap.connectedCount(), adapters: list,
        text: list.length + ' adapter · ' + ap.connectedCount() + ' đã kết nối — ' + NO_AI_KEY_NOTE };
    }
    if (hasCZ()) {
      const s = CASCADEUR.AIProvider.status();
      return { ok: true, engine: 'CASCADEUR.AIProvider (98)', total: 0, connected: 0, adapters: [],
        text: 'AIPROVIDER (113) chưa nạp trong trang — dùng CASCADEUR.AIProvider: ' + s.state + ' — ' + s.reason, detail: s };
    }
    return { ok: false, missing: ['không có AIPROVIDER (113) hay CASCADEUR.AIProvider (98)'] };
  }
  function aiRequest(id, payload) {
    const ap = getAIPROVIDER();
    if (ap) return ap.request(id, payload);
    return { ok: false, id, error: 'AI chưa kết nối — dùng bản procedural thay thế (ghi rõ procedural).', fallback: 'AUTOPOSE.applyPose / buildPoseClip (procedural local).' };
  }

  /* ---------------- retarget clip AutoPose sang rig khác ---------------- */
  function retargetPoseClip(srcSc, anim, dstSc, o = {}) {
    if (!srcSc || !anim || !dstSc) return { ok: false, missing: ['thiếu scene nguồn / clip nguồn / rig đích'] };
    if (hasMOCAPX() && hasCTRL()) {
      try {
        const map = CTRL.autoMap(srcSc, dstSc);
        const r = MOCAPX.retargetV2(srcSc, anim, dstSc, map, { proportion: 'leg', contact: 'all', root: 'keep' });
        return { ok: true, method: 'MOCAPX.retargetV2 (107)', anim: r.anim, error: r.error, steps: r.steps, mapUsed: r.mapUsed };
      } catch (e) { return { ok: false, missing: ['MOCAPX.retargetV2 lỗi: ' + e.message] }; }
    }
    if (hasCZ()) {
      const r = CASCADEUR.retargetClip(srcSc, anim, dstSc, { mode: 'py' });
      if (!r.ok) return r;
      return { ok: true, method: 'CASCADEUR.retargetClip (98)', anim: r.anim,
        error: { meanWorldErrDeg: r.meanWorldErrDeg, maxWorldErrDeg: r.maxWorldErrDeg, meanEndPosMm: r.meanEndPosMm, maxEndPosMm: r.maxEndPosMm },
        steps: { hipScale: r.hipScale, footBefore: r.footBefore, footAfter: r.footAfter } };
    }
    return { ok: false, missing: ['không có MOCAPX (107) hay CASCADEUR (98) để retarget'] };
  }

  /* ---------------- lưu pose (chỉ bộ nhớ) ---------------- */
  function savePose(sc, pose, name) {
    const id = 'ap_' + Date.now().toString(36) + '_' + savedPoses.length;
    const rec = { id, name: name || ('Tư thế ' + (savedPoses.length + 1)), poseId: state.poseId,
      r: pose.r.map(q => q.slice()), t: pose.t.map(v => v.slice()), joints: sc.joints.length };
    savedPoses.push(rec);
    return { ok: true, id, name: rec.name, note: 'Đã lưu vào bộ nhớ (chưa ghi CORE.projects — đội tích hợp nối sau, xem PANEL_SPEC).' };
  }
  function listSavedPoses() { return savedPoses.map(s => ({ id: s.id, name: s.name, poseId: s.poseId, joints: s.joints })); }
  function applySavedPose(sc, id) {
    const rec = savedPoses.find(s => s.id === id);
    if (!rec) return { ok: false, missing: ['không có pose đã lưu: ' + id] };
    if (rec.r.length !== sc.nodes.length) return { ok: false, missing: ['pose lưu cho rig khác (' + rec.r.length + ' node ≠ ' + sc.nodes.length + ')'] };
    const p = POSE.fromRest(sc);
    p.r = rec.r.map(q => q.slice()); p.t = rec.t.map(v => v.slice());
    state.poseId = rec.poseId; state.autoPose = POSE.clone(p);
    return { ok: true, id, name: rec.name, pose: p };
  }

  /* ---------------- self-check ---------------- */
  function selfCheck(sc) {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    if (!sc || !sc.nodes) { row('Có rig để kiểm', false, 'sc null'); return { pass: 0, fail: 1, checks }; }
    row('Đủ 5 tư thế AutoPosing', POSE_IDS.length === 5, POSE_IDS.join(', '));
    row('CASCADEUR (98) đã nạp', hasCZ(), hasCZ() ? 'PRESETS ' + Object.keys(CASCADEUR.PRESETS).length + ' preset' : 'thiếu 98');
    row('FOOTLOCK (90) đã nạp', hasFOOTLOCK(), hasFOOTLOCK() ? 'floor/pen sẵn sàng' : 'thiếu 90');
    for (const id of POSE_IDS) {
      const a = applyPose(sc, id, {});
      if (!a.ok) { row('Áp tư thế ' + POSES[id].label, false, (a.missing || []).join('; ')); continue; }
      const m = a.measurements;
      if (a.airborne) row('Áp tư thế ' + POSES[id].label + ' (bay)', true,
        'đế L ' + m.soleL + ' mm / R ' + m.soleR + ' mm · lún ' + m.maxSinkMm + ' mm · IK ' + (a.ik ? 'bỏ qua (bay)' : '—'),
        'không đo margin tĩnh khi đang bay');
      else row('Áp tư thế ' + POSES[id].label + ' (trụ)', a.stanceOk && a.balanceOk,
        'đế L ' + m.soleL + ' mm / R ' + m.soleR + ' mm · lún ' + m.maxSinkMm + ' mm · margin ' + (m.balance ? m.balance.marginMm : '—') + ' mm · IK Fix B ' + (a.ik ? a.ik.maxEndErrMm : '—') + ' mm',
        a.stanceOk && a.balanceOk ? '' : 'chân/margin chưa đạt');
    }
    const pg = applyPose(sc, 'chien_dau', {});
    if (pg.ok) {
      const pe = applyPartEuler(sc, POSE.clone(pg.pose), 'armR', { upperarm_R: [30, 0, 0] }, { mode: 'delta', weight: 1 });
      row('Chỉnh 1 tay: khớp ngoài tay lệch ≈ 0°', pe.ok && pe.maxOutsideDriftDeg < 0.01,
        'ngoài tay lệch tối đa ' + (pe.ok ? pe.maxOutsideDriftDeg : '—') + '° · hông trôi ' + (pe.ok ? pe.hipsDriftMm : '—') + ' mm');
    } else row('Chỉnh 1 tay (cần thế thủ)', false, 'không áp được thế thủ');
    const rt = roundTrip(sc, 'dung', {});
    row('Round-trip AutoPosing ↔ thủ công ≈ 0°', rt.ok && rt.pass,
      rt.ok ? ('mode-switch ' + rt.modeSwitch.maxDeg + '° · qua clip ' + (rt.clipRoundTrip.maxDeg == null ? '—' : rt.clipRoundTrip.maxDeg + '°')) : (rt.missing || []).join('; '));
    const aD = applyPose(sc, 'dung', {}), aC = applyPose(sc, 'chien_dau', {});
    if (aD.ok && aC.ok) {
      const tr = transitionPoses(sc, aD.pose, aC.pose, { frames: 30 });
      row('Chuyển ĐỨNG → CHIẾN ĐẤU 30f: pop < 20°', tr.ok && tr.maxPopDeg < 20,
        tr.ok ? ('pop lớn nhất ' + tr.maxPopDeg + '° @f' + tr.popFrame + ' (' + tr.popJoint + ')') : (tr.missing || []).join('; '));
    } else row('Chuyển tư thế (cần ĐỨNG + CHIẾN ĐẤU)', false, 'không áp được 2 tư thế');
    const cl = buildPoseClip(sc, 'chay', { loop: true });
    if (cl.ok && cl.loop) row('Clip CHẠY loop: báo before/after, after < 2°/<10 mm', cl.loop.after.ok,
      'trước ' + cl.loop.before.worstDeg + '°/' + cl.loop.before.hipsMm + ' mm → sau ' + cl.loop.after.worstDeg + '°/' + cl.loop.after.hipsMm + ' mm (blend ' + cl.loop.blendFrames + 'f)');
    else row('Clip CHẠY loop', false, cl.ok ? 'không đo được loop' : (cl.missing || []).join('; '));
    /* --- §4A: kéo điểm + tự chỉnh --- */
    const pg2 = applyPose(sc, 'chien_dau', {});
    if (pg2.ok) {
      const R = SK.roles(sc);
      const W = POSE.world(pg2.pose), E = M.m4pos(W[R.hand_R]);
      const dg = dragPoint(sc, POSE.clone(pg2.pose), 'hand_R', [E[0] + 0.1, E[1], E[2]], { autoPole: true, poleStep: 30 });
      row('§4A kéo tay phải +100 mm (pole tự hiệu chuẩn): endErr ≤ 1 mm, ngoài chuỗi ≈ 0°',
        dg.ok && dg.endErrMm <= 1 && dg.maxOutsideDriftDeg < 0.01,
        dg.ok ? ('endErr ' + dg.endErrMm + ' mm · pole ' + dg.poleAngle + '° (sai số khớp giữa TB ' + dg.poleErrorMm + ' mm) · ngoài chuỗi ' + dg.maxOutsideDriftDeg + '°') : (dg.missing || []).join('; '));
      const cal = calibratePole(sc, 'armR', { step: 30 });
      row('§4A hiệu chuẩn pole tay phải (quét 0°→360°, không hardcode)', cal.ok,
        cal.ok ? ('góc tốt nhất ' + cal.angle + '° · sai số TB ' + cal.errorMm + ' mm · tối đa ' + cal.maxMm + ' mm · ' + cal.samples + ' tư thế mẫu') : (cal.missing || []).join('; '));
      const W2 = POSE.world(pg2.pose), H = M.m4pos(W2[R.hips]);
      const dh = dragPoint(sc, POSE.clone(pg2.pose), 'hips', [H[0] + 0.05, H[1], H[2]], {});
      row('§4A kéo hông +50 mm X (giữ chân)', dh.ok && dh.maxFootErrMm <= 1,
        dh.ok ? ('dịch ' + dh.movedMm + ' mm · chân về neo sai số ' + dh.maxFootErrMm + ' mm') : (dh.missing || []).join('; '));
      const lh = autoLevelHead(sc, POSE.clone(pg2.pose), {});
      row('§4A cân bằng đầu (thế thủ, thân ngả +8°)', lh.ok && Math.abs(lh.headPitchAfterDeg) < Math.abs(lh.headPitchBeforeDeg),
        lh.ok ? ('đầu ' + lh.headPitchBeforeDeg + '° → ' + lh.headPitchAfterDeg + '°') : (lh.missing || []).join('; '));
      const ac = autoCorrectPose(sc, POSE.clone(pg2.pose), 'chien_dau', {});
      row('§4A tự chỉnh theo tư thế (thế thủ)', ac.ok,
        ac.steps.map(s => s.step + ': ' + (s.ok ? 'OK' : 'FAIL')).join(' · '));
      const el = adjustElbow(sc, POSE.clone(pg2.pose), 'R', 90, {});
      row('§4A chỉnh khuỷu phải 90°: ngoài tay phải ≈ 0°', el.ok && el.maxOutsideDriftDeg < 0.01,
        el.ok ? ('ngoài tay lệch ' + el.maxOutsideDriftDeg + '°') : (el.missing || []).join('; '));
      const kn = adjustKnee(sc, POSE.clone(pg2.pose), 'L', 45, {});
      row('§4A chỉnh gối trái 45°: ngoài chân trái ≈ 0°', kn.ok && kn.maxOutsideDriftDeg < 0.01,
        kn.ok ? ('ngoài chân lệch ' + kn.maxOutsideDriftDeg + '°') : (kn.missing || []).join('; '));
      const sp = adjustSpine(sc, POSE.clone(pg2.pose), [15, 0, 0], {});
      row('§4A chỉnh cột sống +15°: ngoài thân ≈ 0°', sp.ok && sp.maxOutsideDriftDeg < 0.01,
        sp.ok ? ('ngoài thân lệch ' + sp.maxOutsideDriftDeg + '°') : (sp.missing || []).join('; '));
      const sh = adjustShoulderHip(sc, POSE.clone(pg2.pose), 15, {});
      row('§4A vai+hông xoay ngược 15°: khớp khác ≈ 0°', sh.ok && sh.maxOutsideDriftDeg < 0.01,
        sh.ok ? ('khớp khác lệch ' + sh.maxOutsideDriftDeg + '°') : (sh.missing || []).join('; '));
    } else {
      row('§4A (cần thế thủ)', false, 'không áp được thế thủ');
    }
    const pl = applyPose(sc, 'nhay', {});
    if (pl.ok) {
      const land = buildKeyPoses(sc, 'nhay', {});
      if (land.ok) {
        const pL = POSE.clone(land.keys[4].pose); // landing
        const ff = autoFlatFoot(sc, pL, 'L', {});
        row('§4A phẳng bàn chân trái (tiếp đất)', ff.ok && (ff.after.toeHeightMm == null || ff.after.toeHeightMm >= -1),
          ff.ok ? ('mũi ' + ff.before.toeHeightMm + ' → ' + ff.after.toeHeightMm + ' mm · đế ' + ff.before.soleHeightMm + ' → ' + ff.after.soleHeightMm + ' mm · lún ' + ff.maxPenBeforeMm + ' → ' + ff.maxPenAfterMm + ' mm') : (ff.missing || []).join('; '));
      } else row('§4A phẳng bàn chân (cần key landing)', false, (land.missing || []).join('; '));
    } else row('§4A phẳng bàn chân (cần NHẢY)', false, 'không áp được NHẢY');
    const ai = aiStatus();
    row('AI thật: 6 adapter, 0 đã kết nối', ai.ok && ai.total === 6 && ai.connected === 0,
      ai.ok ? ai.text : (ai.missing || []).join('; '));
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { pass, fail, checks };
  }

  const HOOK_SPEC = [
    'AUTOPOSE.applyPose(sc, poseId) — áp 1 trong 5 tư thế (dung/chay/nhay/chien_dau/nhao_lon), trả pose + đo thăng bằng/chạm sàn/IK Fix B.',
    'AUTOPOSE.buildPoseClip(sc, poseId, {fps, loop}) — sinh clip procedural từ key-pose (loop báo cả before/after).',
    'AUTOPOSE.applyPartEuler(sc, pose, part, eulerMap, {mode, weight}) — chỉnh 1 bộ phận, khớp ngoài lệch ≈ 0°.',
    'AUTOPOSE.movePartEnd(sc, pose, part, target) — kéo đầu mút tay/chân bằng IK Fix B trong bộ phận.',
    'AUTOPOSE.enterManual(sc, pose) / enterAuto(sc, pose) — chuyển chế độ GIỮ pose; roundTrip() đo lệch.',
    'AUTOPOSE.transitionPoses(sc, poseA, poseB, {frames}) — nội suy mượt, đo pop/frame.',
    'AUTOPOSE.toPoseLib(sc, poseId, {name, lib}) — CẦU NỐI DUY NHẤT 149→153 (Đội 9): applyPose → POSELIB.capturePose(sc, pose) → libAdd (nếu có lib) → áp lại đo round-trip (≈ 0°). KHÔNG dùng fromAutoPose() cho output 149 (nó chỉ nhận {joints}/{bones} Euler).',
    'AUTOPOSE.aiStatus() — 6 adapter AI thật, 0 đã kết nối (AIPROVIDER 113); aiRequest() luôn từ chối trung thực.',
    'AUTOPOSE.retargetPoseClip(srcSc, anim, dstSc) — MOCAPX.retargetV2 (107) ưu tiên, fallback CASCADEUR.retargetClip (98).',
    '§4A AUTOPOSE.dragPoint(sc, pose, point, target, {autoPole, poleStep}) — kéo 1 điểm tay/chân/hông (hand_L/hand_R/foot_L/foot_R/hips), IK Fix B + pole tự hiệu chuẩn (calibratePoleAngleFixB 98:528).',
    '§4A AUTOPOSE.calibratePole(sc, chainKey, {step}) — hiệu chuẩn pole_angle 1 chuỗi (armL/armR/legL/legR), quét 0°→360°, không hardcode.',
    '§4A AUTOPOSE.adjustSpine/adjustHeadNeck/adjustShoulderHip/adjustElbow/adjustKnee/adjustFoot — tự chỉnh cột sống, vai+hông (xoay ngược), đầu+cổ, khuỷu, gối, bàn chân theo tư thế.',
    '§4A AUTOPOSE.autoLevelHead(sc, pose) — cân bằng đầu (đầu giữ ngang khi thân ngả); autoFlatFoot(sc, pose, side) — phẳng bàn chân (FOOTLOCK.floorClamp); autoCorrectPose(sc, pose, poseId) — chạy cả 3 bước + sửa thăng bằng COM.',
  ];
  const PANEL_SPEC = 'UI 150_ui_autopose.js tự mount panel #apbox vào pane #p-pose (sau #czbox nếu có; fallback: cuối #p-pose). Global: window.BVHAPP.AUTOPOSE. Tích hợp (đội tích hợp làm, KHÔNG sửa file này): thêm 2 entry vào NEW_MODULES trong build-carong.py sau entry 140 — { file: "src/149_autopose.js", key: "AUTOPOSE", label: "AI AutoPosing Core (procedural — Đội 2)" } và { file: "src/150_ui_autopose.js", key: null, label: "UI AutoPosing (tab Pose — Đội 2)" } — rồi chạy python3 build-carong.py; KHÔNG thêm thẻ <script> tĩnh (build-carong.py gỡ thẻ static 94+). Nối sau (không bắt buộc vòng này): pose lưu (savePose/listSavedPoses) vào CORE.projects p.poses[] + nút Lưu/Mở project; nối nút "Áp dụng" của UI vào TIMELINE.createClip/sc.anims (hiện UI đã tự tạo clip + push sc.anims).';

  return { VERSION: '1.0-autopose', PROCEDURAL_NOTE, NO_AI_KEY_NOTE,
    POSES, POSE_IDS, PARTS, PART_IDS, DRAG_POINTS, state,
    applyPose, buildKeyPoses, buildPoseClip, measurePose, solveLegsToFloor, groundKey, loopError, poseDiff,
    solveTwoBoneFixB2, dragSolve2, calibratePole2, poleAngleToPole2, shiftHipsKeepFeet2,
    localFlexOf,
    partJoints, applyPartEuler, movePartEnd,
    getMode, enterManual, enterAuto, roundTrip, roundTripWithEdit, transitionPoses, toPoseLib,
    aiStatus, aiRequest, retargetPoseClip,
    savePose, listSavedPoses, applySavedPose,
    // §4A — điều khiển bằng điểm + tự chỉnh theo tư thế
    calibratePole, dragPoint, adjustSpine, adjustHeadNeck, adjustShoulderHip,
    adjustElbow, adjustKnee, adjustFoot, autoLevelHead, autoFlatFoot, autoCorrectPose,
    headPitchDeg, unitScale,
    selfCheck, HOOK_SPEC, PANEL_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AUTOPOSE = AUTOPOSE;
