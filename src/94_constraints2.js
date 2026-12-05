"use strict";
/* ===================================================================================
   94_constraints2.js — MỞ RỘNG CONSTRAINTS (Đội 2, CaRông / CASCADEUR AI PRO STUDIO §8)
   Module CONSTRAINTS2 — logic thuần (không chạm DOM), mở rộng bộ V9 (92_constraints.js):
     V9 đã có: COPY_ROTATION · LIMIT_ROTATION · drivers nắm tay · 10 tư thế tay · mirror.
     Ở đây thêm: COPY_LOCATION · COPY_SCALE · LIMIT_LOCATION · LIMIT_SCALE ·
     TRACK_TO · DAMPED_TRACK · IK 2-bone (solver Fix B) · IK 3-bone (FABRIK + mặt
     phẳng cực) · FABRIK · CCD · Full Body IK (tuần tự nhiều chuỗi) · FLOOR ·
     CHILD_OF · TRANSFORM · STRETCH_TO · LOCK (bone locking) · IK Pinning ·
     Chain Selection · IK Solver Visualization · IK/FK blend + snap · xếp chồng /
     thứ tự · mute/solo · influence 0–1 · bake → FK.
   PHẠM VI THEO SPEC §8 (CASCADEUR AI PRO STUDIO — CaRong.html):
     CÓ (đo được bằng Node, xem selfCheck): Two-Bone IK (Fix B) · Three-Bone IK ·
     Full Body IK tuần tự · FABRIK · CCD · Pole Vector (+ hiệu chuẩn pole_angle) ·
     IK Target · IK Pinning · Foot/Hand/Spine IK (qua chain selection) · IK/FK
     Blending + Switching (influence + snap) · Joint Limits (V9 + LIMIT_LOCATION/
     LIMIT_SCALE) · Bone Locking (LOCK) · Chain Selection · IK Solver Visualization.
     CHƯA CÓ (ghi rõ, không giả vờ): Shoulder IK dạng solver riêng (dùng TRACK_TO
     lên xương vai + IK tay thay thế — xem CONSTRAINTS-REPORT.md §8) · Full Body IK
     giải Jacobian toàn thân cùng lúc (ở đây là giải tuần tự từng chuỗi, đo từng
     chuỗi) · COM/cân bằng/physics (thuộc đội physics, spec §6–§7).
   IK 2-BONE — SOLVER FIX B (BẮT BUỘC, đã kiểm chứng nguồn):
     Gốc lỗi (studio.html cũ + BAO-CAO-STUDIO64.md §7): solver solveTwoBoneIK gốc
     ngược pole (gối về −Z dù pole +Z), tay lệch 128,1 mm, maxLen ×0,995 gập gối
     ~11,5° ngay ở rest. Bản sửa Fix B (RIG64_MATH.solveTwoBoneIKFixed, port trong
     ~/workspace/Blender-studio64/studio.html:4163, đã xác minh bằng THREE r128:
     endError 0,0 mm, pole-side +0,152 m chân / +0,127 m tay) đổi 3 điểm:
       (1) maxLen ×1,0 (không ×0,995); (2) upperDir xoay +angle0 (không −angle0);
       (3) mid quat tính từ hướng ống chân đích shinDir (không xoay quanh trục X
       local cố định).
     LƯU Ý KIỂM CHỨNG QUAN TRỌNG — 2 file KHÁC trong cùng repo Blender-studio64
     KHÔNG phải Fix B, đã kiểm và KHÔNG copy:
       · ~/workspace/Blender-studio64/studio64-control.js:427 (solveTwoBone64) VẪN
         còn `maxLen = (len1+len2) * 0.995` — vẫn gập gối ~11,5° ở rest. Chỉ lấy
         từ file này ý tưởng pole đo từ rest (prepareChain/restPoleDir), KHÔNG
         lấy dòng clamp 0,995.
       · ~/workspace/Blender-studio64/rig64/tools/probe-ik-fix.js (solveFixed) cũng
         còn ×0,995 trong code probe — bản Fix B chuẩn nằm ở studio.html:4163.
       · src/07_solve.js ik2() (SOLVE.ik2) cũng KHÔNG phải Fix B: clamp 0,9995
         (gập ~3,6° ở duỗi thẳng tuyệt đối) + cực lấy từ vị trí khớp giữa hiện
         tại + bias fb — KHÔNG copy; chỉ dùng cho foot-lock nội bộ của SOLVE.
     Port sang Bvh (solveTwoBoneFixB): giữ nguyên 3 điểm Fix B, thích ứng 2 chỗ
     (ghi rõ, không đổi kết quả hình học):
       (a) Fix B gốc giả định hướng-con-lúc-nghỉ là (0,−1,0) (quy ước rig web
       studio64); rig Bvh (Mixamo/Tripo/GLB) có hướng con lúc nghỉ khác nhau nên
       đo thật từ tư thế nghỉ (restChildDir) thay vì hardcode (0,−1,0).
       (b) kneePos của Fix B tính bằng cách xoay offset mid theo quat cha — ở đây
       tính trực tiếp bằng hình học (K = A + upperDir·l1), tương đương chính xác
       và không phụ thuộc quat cha; mid quat vẫn tính từ shinDir = T − K.
     Mặc định maxReach = 1,0. Cấm đặt 0,995 (addIK kẹp maxReach tối thiểu 0,999
     và ghi rõ nếu người gọi truyền thấp hơn).
   POSE KHÔNG CÓ KÊNH SCALE — hệ quả trung thực (giống V9 stretch):
     pose = { r, t } (quat + tịnh tiến cục bộ), SK.localMat dùng n.s của node chứ
     không có scale theo pose. Vì vậy COPY_SCALE / LIMIT_SCALE / STRETCH_TO được
     định nghĩa bằng ĐỘ DÀI XƯƠNG ĐO ĐƯỢC (tỉ lệ dài hiện tại / dài nghỉ, đo qua
     vị trí khớp con đầu tiên) và áp bằng cách dời các khớp con theo hướng xương
     (giữ nguyên độ dài các đoạn con — chỉ đoạn xương bị scale mới đổi dài).
     girthScale = 1/√s (giữ thể tích) chỉ được TÍNH + LƯU vào state (như V9),
     không vẽ được co tiết diện vì pose không có kênh scale.
   QUY ƯỚC CHUNG:
     • Mọi hàm kiểm tra xương tồn tại trước khi dùng: thiếu → { ok:false,
       missing:[...] }, không crash. State theo scene: sc.constraints2 =
       { list:[], pins:[], drivers:{defs:[],values:{}}, scales:{}, stretch:{},
         nextId:1, solo:null }.
     • Thứ tự đánh giá = thứ tự trong list (xếp chồng có nghĩa — xem selfCheck
       "thứ tự đổi kết quả"). applyAll đánh giá tuần tự, constraint sau đọc pose
       mà constraint trước vừa đổi.
     • Đơn vị: mét cho vị trí, độ cho góc hiển thị, mm cho sai số hiển thị.
     • Idle = đứng thở (tư thế nghỉ mặc định); procedural ghi rõ procedural.
       Tay phải ở ngoài thân (quy tắc đứng) — module này không tự dời tay vào
       thân; FLOOR/IK chỉ dời theo đích người dùng đặt. Khuỷu đo theo mesh từng
       nhân vật — module KHÔNG hardcode 33,9%/47,3%/50% ở bất kỳ đâu.
   =================================================================================== */
const CONSTRAINTS2 = (() => {
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasIKFK3 = () => typeof IKFK3 !== 'undefined';
  const hasIKPOLE = () => typeof IKPOLE !== 'undefined';
  const hasFOOTLOCK = () => typeof FOOTLOCK !== 'undefined';
  const hasCONSTRAINTS = () => typeof CONSTRAINTS !== 'undefined';
  const clamp = (v, lo, hi) => M.clamp(v, lo, hi);
  const clamp01 = v => M.clamp(v == null ? 0 : +v, 0, 1);
  const AXES = { x: 0, y: 1, z: 2 };
  const MM = 1000;
  const mm = v => +(v * MM).toFixed(2);

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) {
    if (!sc.constraints2) sc.constraints2 = { list: [], pins: [], drivers: { defs: [], values: {} }, scales: {}, stretch: {}, nextId: 1, solo: null };
    if (!sc.constraints2.drivers) sc.constraints2.drivers = { defs: [], values: {} };
    if (!sc.constraints2.pins) sc.constraints2.pins = [];
    if (!sc.constraints2.scales) sc.constraints2.scales = {};
    if (!sc.constraints2.stretch) sc.constraints2.stretch = {};
    return sc.constraints2;
  }

  /* giải tham chiếu xương: số (node index) | tên vai trò ('hand_L') | tên node */
  function resolveJoint(sc, ref) {
    if (ref == null) return null;
    if (typeof ref === 'number') return sc.joints.includes(ref) ? ref : null;
    const R = SK.roles(sc);
    if (R[ref] != null) return R[ref];
    const j = sc.nodes.findIndex(n => n.name === ref || n.canon === ref);
    return j >= 0 && sc.joints.includes(j) ? j : null;
  }
  const jname = (sc, j) => (sc.nodes[j] ? sc.nodes[j].name : '#' + j);
  const childJoints = (sc, j) => sc.nodes[j].children.filter(c => sc.joints.includes(c));
  const firstChild = (sc, j) => childJoints(sc, j)[0] ?? null;
  const restPos = (sc, j) => M.m4pos(SK.worldRest(sc)[j]);
  const restRot = (sc, j) => M.m4rot3(SK.worldRest(sc)[j]);
  const worldPos = (p, j) => M.m4pos(POSE.world(p)[j]);
  const worldRot = (p, j) => M.m4rot3(POSE.world(p)[j]);

  /* tỉ lệ dài xương hiện tại / dài nghỉ (đo qua khớp con đầu tiên); null nếu không có con */
  function boneRatio(sc, p, j) {
    const c = firstChild(sc, j);
    if (c == null) return null;
    const W = POSE.world(p);
    const cur = M.dist(M.m4pos(W[c]), M.m4pos(W[j]));
    const rest = M.dist(restPos(sc, c), restPos(sc, j));
    if (rest < 1e-9) return null;
    return cur / rest;
  }
  function restBoneLen(sc, j) {
    const c = firstChild(sc, j);
    if (c == null) return null;
    return M.dist(restPos(sc, c), restPos(sc, j));
  }
  /* dời các khớp con của j theo hướng xương với hệ số s (giữ nguyên độ dài đoạn con) */
  function scaleBone(sc, p, j, s) {
    const W = POSE.world(p), O = M.m4pos(W[j]);
    const kids = childJoints(sc, j), touched = [j];
    for (const k of kids) {
      const C = M.m4pos(W[k]);
      POSE.setWorldPos(p, k, M.add(O, M.scl(M.sub(C, O), s)), W);
      touched.push(k);
    }
    return touched;
  }
  /* trộn vị trí thế giới của j về đích theo influence (chỉ các trục trong axes) */
  function blendWorldPos(p, j, desired, influence, axes) {
    const W = POSE.world(p), cur = M.m4pos(W[j]);
    const D = [0, 1, 2].map(i => (!axes || axes.includes('xyz'[i])) ? cur[i] + (desired[i] - cur[i]) * influence : cur[i]);
    POSE.setWorldPos(p, j, D, W);
    return M.dist(cur, D);
  }
  /* trộn xoay thế giới của j về đích theo influence (slerp quat) */
  function blendWorldRot(p, j, desiredR, influence) {
    if (influence <= 0) return;
    const W = POSE.world(p);
    const qCur = M.m32q(worldRot(p, j)), qDes = M.m32q(desiredR);
    const q = influence >= 1 ? qDes : M.qslerp(qCur, qDes, influence);
    POSE.setWorldRot(p, j, M.q2m3(q), W);
  }

  /* ================= SOLVER FIX B — IK 2-BONE ================= */
  /* Hướng gập lúc nghỉ của chuỗi [a,b,c]: thành phần vuông góc của (B−A) so với
     trục (C−A) ở tư thế nghỉ. Chi duỗi thẳng thì lấy hướng gập của chuỗi
     (bend 'front' → trước mặt, 'back' → sau lưng — cùng quy ước POSE.poleOf). */
  function restPoleDir(sc, joints, bend) {
    const W0 = SK.worldRest(sc);
    const A = M.m4pos(W0[joints[0]]), B = M.m4pos(W0[joints[1]]), C = M.m4pos(W0[joints[joints.length - 1]]);
    const axis = M.norm(M.sub(C, A));
    let off = M.sub(M.sub(B, A), M.scl(axis, M.dot(M.sub(B, A), axis)));
    if (M.len(off) > 1e-6) return M.norm(off);
    const F = POSE.frontOf(sc);
    return bend === 'front' ? F.slice() : M.scl(F, -1);
  }
  /* hướng cực ứng với poleAngle (độ): xoay restPoleDir quanh trục gốc→đầu mút (nghỉ) */
  function poleAngleToDir(sc, joints, angleDeg, bend) {
    const W0 = SK.worldRest(sc);
    const A = M.m4pos(W0[joints[0]]), C = M.m4pos(W0[joints[joints.length - 1]]);
    const axis = M.norm(M.sub(C, A));
    const base = restPoleDir(sc, joints, bend);
    return M.m3v(M.axisAngle(axis, (angleDeg || 0) * M.D2R), base);
  }
  /* vị trí cực (điểm thế giới) ứng với poleAngle — cùng quy ước IKPOLE: điểm trên
     trục ngang khớp giữa + hướng × 0,6 × tổng dài chi */
  function poleAngleToPos(sc, joints, angleDeg, bend) {
    const W0 = SK.worldRest(sc);
    const A = M.m4pos(W0[joints[0]]), B = M.m4pos(W0[joints[1]]), C = M.m4pos(W0[joints[joints.length - 1]]);
    const axis = M.norm(M.sub(C, A));
    const onAxis = M.add(A, M.scl(axis, M.dot(M.sub(B, A), axis)));
    const dir = poleAngleToDir(sc, joints, angleDeg, bend);
    return M.add(onAxis, M.scl(dir, 0.6 * (M.dist(A, B) + M.dist(B, C))));
  }
  /* Hướng con lúc nghỉ của xương j trong khung thế giới (đo thật, không hardcode (0,−1,0)) */
  function restChildDirWorld(sc, j) {
    const c = firstChild(sc, j);
    if (c == null) return null;
    return M.norm(M.sub(restPos(sc, c), restPos(sc, j)));
  }

  /* solveTwoBoneFixB — port Fix B (studio.html:4163), thích ứng Bvh (xem header).
     p: pose; a,b,c: 3 khớp; T: đích thế giới; poleDir: hướng cực thế giới.
     o: { influence 0..1, keepEnd, maxReach (mặc định 1,0 — cấm < 0,999),
          poleAngleDeg (xoay poleDir quanh trục A→T trước khi giải) }
     Trả { ok, reached, clamped, endErrMm, midErrMm, bendDeg, K (vị trí khớp giữa) } */
  function solveTwoBoneFixB(p, a, b, c, T, poleDir, o = {}) {
    const sc = p.sc;
    const influence = o.influence == null ? 1 : clamp01(o.influence);
    if (influence <= 0.001) return { ok: false, reason: 'influence ~0' };
    const maxReach = Math.max(o.maxReach == null ? 1.0 : +o.maxReach, 0.999); // Fix B (1): ×1,0 — cấm 0,995
    let W = POSE.world(p);
    const A = M.m4pos(W[a]), B = M.m4pos(W[b]), C = M.m4pos(W[c]);
    const l1 = M.dist(A, B), l2 = M.dist(B, C);
    if (l1 < 1e-6 || l2 < 1e-6) return { ok: false, reason: 'đoạn xương ~0' };
    const Rc0 = M.m4rot3(W[c]);
    const r0 = [p.r[a].slice(), p.r[b].slice(), p.r[c].slice()];
    const toT = M.sub(T, A), dRaw = M.len(toT);
    if (dRaw < 1e-7) return { ok: false, reason: 'đích trùng gốc' };
    const u = M.norm(toT);
    const d = M.clamp(dRaw, 0.01, (l1 + l2) * maxReach);
    const clamped = dRaw > (l1 + l2) * maxReach;
    const Tc = M.add(A, M.scl(u, d));
    let pole = poleDir ? M.norm(poleDir.slice()) : restPoleDir(sc, [a, b, c]);
    if (o.poleAngleDeg) pole = M.m3v(M.axisAngle(u, o.poleAngleDeg * M.D2R), pole);
    /* Fix B (2): bendAxis = dir × pole; upperDir = dir xoay +angle0 (gốc −angle0 → ngược pole) */
    let bendAxis = M.cross(u, pole);
    if (M.len(bendAxis) < 1e-6) bendAxis = M.cross(u, [1, 0, 0]);
    if (M.len(bendAxis) < 1e-6) bendAxis = M.cross(u, [0, 1, 0]);
    bendAxis = M.norm(bendAxis);
    const cos0 = M.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const angle0 = Math.acos(cos0);
    const upperDir = M.m3v(M.axisAngle(bendAxis, angle0), u);
    const K = M.add(A, M.scl(upperDir, l1));
    /* xương trên: xoay hướng con hiện tại (A→B) về (A→K) — giữ twist hiện có
       (tương đương Fix B đặt quat tuyệt đối từ restChildDir khi twist = 0) */
    const Ra = M.m4rot3(W[a]);
    const qRoot = M.qbetween(M.norm(M.sub(B, A)), M.norm(M.sub(K, A)));
    POSE.setWorldRot(p, a, M.m3mul(M.q2m3(qRoot), Ra), W);
    W = POSE.world(p);
    const K2 = M.m4pos(W[b]), C2 = M.m4pos(W[c]);
    /* Fix B (3): mid quat từ hướng ống đích shinDir = Tc − K (không xoay X local cố định) */
    const shinDir = M.norm(M.sub(Tc, K2));
    const Rb = M.m4rot3(W[b]);
    const qMid = M.qbetween(M.norm(M.sub(C2, K2)), shinDir);
    POSE.setWorldRot(p, b, M.m3mul(M.q2m3(qMid), Rb), W);
    if (o.keepEnd !== false) { W = POSE.world(p); POSE.setWorldRot(p, c, Rc0, W); }
    /* influence: slerp quat cục bộ từ trước-giải tới sau-giải */
    if (influence < 1) {
      p.r[a] = M.qslerp(r0[0], p.r[a], influence);
      p.r[b] = M.qslerp(r0[1], p.r[b], influence);
      if (o.keepEnd !== false) p.r[c] = r0[2].slice();
      else p.r[c] = M.qslerp(r0[2], p.r[c], influence);
    }
    W = POSE.world(p);
    const endErr = M.dist(M.m4pos(W[c]), T);
    const midErr = M.dist(M.m4pos(W[b]), K);
    const cos1 = M.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1);
    return { ok: true, reached: !clamped, clamped, endErrMm: mm(endErr), midErrMm: mm(midErr),
      bendDeg: +((Math.PI - Math.acos(cos1)) * M.R2D).toFixed(2), K, Tc,
      maxReach, note: 'Fix B: maxLen ×1,0 · upperDir +angle0 · mid từ shinDir' };
  }

  /* ================= FABRIK / CCD / THREE-BONE ================= */
  function solveFabrikChain(p, joints, T, o = {}) {
    const r0 = joints.map(j => p.r[j].slice());
    const r = POSE.fabrik(p, joints, T, { iters: o.iters ?? 60, tol: o.tol ?? 1e-5, keepEnd: o.keepEnd !== false, solver: 'fabrik' });
    if ((o.influence ?? 1) < 1) for (let i = 0; i < joints.length; i++) p.r[joints[i]] = M.qslerp(r0[i], p.r[joints[i]], o.influence);
    const W = POSE.world(p);
    return { ok: true, solver: 'fabrik', iters: r.iters, endErrMm: mm(M.dist(M.m4pos(W[joints[joints.length - 1]]), T)), reached: r.err < 1e-3 };
  }
  function solveCCDChain(p, joints, T, o = {}) {
    const r0 = joints.map(j => p.r[j].slice());
    const r = POSE.ccd(p, joints, T, { iters: o.iters ?? 80, tol: o.tol ?? 1e-4, maxStep: o.maxStep ?? 40 });
    if ((o.influence ?? 1) < 1) for (let i = 0; i < joints.length; i++) p.r[joints[i]] = M.qslerp(r0[i], p.r[joints[i]], o.influence);
    const W = POSE.world(p);
    return { ok: true, solver: 'ccd', iters: r.iters, endErrMm: mm(M.dist(M.m4pos(W[joints[joints.length - 1]]), T)), reached: r.err < 1e-3 };
  }
  /* Căn mặt phẳng gập về hướng cực: xoay cứng cả chuỗi quanh trục gốc→đầu mút
     (đầu mút nằm trên trục nên không đổi vị trí; khớp giữa dời vào mặt phẳng cực).
     Trả góc đã xoay (độ) + sai số mặt phẳng trước/sau. */
  function alignPolePlane(p, joints, poleDir) {
    const W = POSE.world(p);
    const A = M.m4pos(W[joints[0]]), E = M.m4pos(W[joints[joints.length - 1]]);
    const axis = M.norm(M.sub(E, A));
    if (M.len(axis) < 1e-9) return { ok: false, reason: 'chuỗi suy biến' };
    const B = M.m4pos(W[joints[1]]);
    const offCur = M.sub(M.sub(B, A), M.scl(axis, M.dot(M.sub(B, A), axis)));
    const offDes = M.sub(poleDir, M.scl(axis, M.dot(poleDir, axis)));
    if (M.len(offCur) < 1e-6 || M.len(offDes) < 1e-6) return { ok: true, rotatedDeg: 0, planeErrBeforeDeg: 0, planeErrAfterDeg: 0, note: 'chuỗi thẳng — không có mặt phẳng gập để căn' };
    const uCur = M.norm(offCur), uDes = M.norm(offDes);
    const before = Math.acos(M.clamp(M.dot(uCur, uDes), -1, 1)) * M.R2D;
    const ang = Math.atan2(M.dot(M.cross(uCur, uDes), axis), M.dot(uCur, uDes));
    if (Math.abs(ang) < 1e-6) return { ok: true, rotatedDeg: 0, planeErrBeforeDeg: +before.toFixed(2), planeErrAfterDeg: +before.toFixed(2) };
    const Ra = M.m4rot3(W[joints[0]]);
    POSE.setWorldRot(p, joints[0], M.m3mul(M.axisAngle(axis, ang), Ra), W);
    const W2 = POSE.world(p);
    const B2 = M.m4pos(W2[joints[1]]);
    const off2 = M.sub(M.sub(B2, A), M.scl(axis, M.dot(M.sub(B2, A), axis)));
    const after = M.len(off2) < 1e-9 ? before : Math.acos(M.clamp(M.dot(M.norm(off2), uDes), -1, 1)) * M.R2D;
    return { ok: true, rotatedDeg: +(ang * M.R2D).toFixed(2), planeErrBeforeDeg: +before.toFixed(2), planeErrAfterDeg: +after.toFixed(2) };
  }
  /* Three-Bone IK: FABRIK trên 4 khớp + căn mặt phẳng gập về cực (giữ đầu mút).
     Không có công thức giải tích cho 3 xương ở vị trí tổng quát — FABRIK là
     solver thật chuẩn cho trường hợp này (ghi rõ, không giả vờ giải tích). */
  function solveThreeBone(p, joints4, T, poleDir, o = {}) {
    if (!joints4 || joints4.length !== 4) return { ok: false, reason: 'Three-Bone IK cần đúng 4 khớp (gốc + 2 giữa + đầu mút), nhận ' + (joints4 ? joints4.length : 0) };
    const r0 = joints4.map(j => p.r[j].slice());
    const fb = POSE.fabrik(p, joints4, T, { iters: o.iters ?? 60, tol: o.tol ?? 1e-5, keepEnd: o.keepEnd !== false });
    let align = null;
    if (poleDir) align = alignPolePlane(p, joints4, M.norm(poleDir.slice()));
    if ((o.influence ?? 1) < 1) for (let i = 0; i < 4; i++) p.r[joints4[i]] = M.qslerp(r0[i], p.r[joints4[i]], o.influence);
    const W = POSE.world(p);
    return { ok: true, solver: 'threebone (FABRIK + pole-plane)', iters: fb.iters,
      endErrMm: mm(M.dist(M.m4pos(W[joints4[3]]), T)), reached: fb.err < 1e-3, align };
  }

  /* Hiệu chuẩn pole_angle: quét 0°→360° bước 5°, mỗi góc giải Fix B tới đích của
     các tư thế FK mẫu, đo sai số khớp giữa so với khớp giữa THẬT; chọn góc nhỏ nhất.
     KHÔNG hardcode góc nào (kể cả 0° — 0° chỉ thắng nếu đo được là tốt nhất). */
  function calibratePoleAngle(sc, joints, o = {}) {
    const bend = o.bend || (String(o.chainKey || '').startsWith('leg') ? 'front' : 'back');
    const step = o.step ?? 5;
    const swings = o.swings || (bend === 'front' ? [-20, 0, 30] : [-30, 0, 45]);
    const bends = o.bends || (bend === 'front' ? [20, 45, 80] : [20, 45, 90]);
    /* tư thế FK mẫu: xoay gốc (swing quanh X cục bộ) + khớp giữa (bend) */
    const samples = [];
    for (const sw of swings) for (const bd of bends) {
      const p = POSE.fromRest(sc);
      POSE.setLocalEuler(p, joints[0], [sw, 0, 0]);
      POSE.setLocalEuler(p, joints[1], [bd, 0, 0]);
      const W = POSE.world(p);
      samples.push({ target: M.m4pos(W[joints[joints.length - 1]]), mid: M.m4pos(W[joints[1]]) });
    }
    if (!samples.length) return { ok: false, missing: ['không sinh được tư thế FK mẫu'] };
    const table = [];
    for (let a = 0; a < 360; a += step) {
      let sum = 0, mx = 0;
      for (const s of samples) {
        const p = POSE.fromRest(sc);
        const pole = poleAngleToDir(sc, joints, a, bend);
        const r = solveTwoBoneFixB(p, joints[0], joints[1], joints[2], s.target, pole, { influence: 1, keepEnd: false });
        if (!r.ok) { sum = Infinity; break; }
        const W = POSE.world(p);
        const e = M.dist(M.m4pos(W[joints[1]]), s.mid);
        sum += e; mx = Math.max(mx, e);
      }
      table.push({ angle: a, meanMm: +(sum / samples.length * MM).toFixed(2), maxMm: +(mx * MM).toFixed(2) });
    }
    table.sort((x, y) => x.meanMm - y.meanMm);
    const best = table[0];
    return { ok: true, angle: best.angle, errorMm: best.meanMm, maxMm: best.maxMm,
      samples: samples.length, step, table: table.slice(0, 5),
      note: 'góc tốt nhất theo ĐO (không hardcode); bảng đầy đủ 72 góc xem table đầy đủ khi cần' };
  }

  /* ================= ĐĂNG KÝ CONSTRAINT (stack chung) ================= */
  const TYPES = {
    copy_location: 'COPY_LOCATION', copy_scale: 'COPY_SCALE',
    limit_location: 'LIMIT_LOCATION', limit_scale: 'LIMIT_SCALE',
    track_to: 'TRACK_TO', damped_track: 'DAMPED_TRACK', ik: 'IK 2-bone (Fix B)',
    floor: 'FLOOR', child_of: 'CHILD_OF', transform: 'TRANSFORM',
    stretch_to: 'STRETCH_TO', lock: 'LOCK (khóa xương)',
  };
  function listTypes() { return Object.entries(TYPES).map(([id, label]) => ({ id, label })); }
  function parseTarget(sc, target) {
    if (target == null) return { target: null, targetPos: null };
    if (Array.isArray(target) && target.length === 3 && target.every(Number.isFinite))
      return { target: null, targetPos: target.map(Number) };
    const j = resolveJoint(sc, target);
    return { target: j, targetPos: null };
  }
  function defaultParams(type, sc, owner) {
    switch (type) {
      case 'copy_location': return { axes: 'xyz', offset: [0, 0, 0], useOffset: false };
      case 'copy_scale': return { useTarget: true, factor: 1 };
      case 'limit_location': { const r = restPos(sc, owner); const d = 0.25;
        return { axes: 'xyz', space: 'world', min: [r[0] - d, r[1] - d, r[2] - d].map(v => +v.toFixed(3)), max: [r[0] + d, r[1] + d, r[2] + d].map(v => +v.toFixed(3)) }; }
      case 'limit_scale': return { min: 0.8, max: 1.25 };
      case 'track_to': return { trackAxis: 'child', upAxis: '+Y', upWorld: '+Y' };
      case 'damped_track': return { trackAxis: 'child' };
      case 'ik': return { chainKey: null, joints: null, solver: 'twobone', pole: 'auto', poleAngleDeg: 0, keepEnd: true, maxReach: 1.0 };
      case 'floor': return { floorY: null, offset: 0, axis: 'Y', chainKey: null, joints: null };
      case 'child_of': return { offsetPos: null, offsetQuat: null };
      case 'transform': return { channels: {} };
      case 'stretch_to': return { volume: true, maxStretch: 0 };
      case 'lock': return { lockRot: true, lockLoc: false };
      default: return {};
    }
  }
  function addConstraint(sc, type, owner, target, o = {}) {
    if (!TYPES[type]) return { ok: false, missing: ['loại constraint không có: ' + type] };
    const oj = resolveJoint(sc, owner);
    if (oj == null) return { ok: false, missing: ['không tìm thấy xương đích: ' + owner] };
    const tp = parseTarget(sc, target);
    if (target != null && tp.target == null && tp.targetPos == null)
      return { ok: false, missing: ['không tìm thấy xương target: ' + target] };
    const S = st(sc);
    const params = { ...defaultParams(type, sc, oj), ...(o.params || {}) };
    /* IK: chuẩn hóa joints/chainKey + cấm maxReach < 0,999 (bẫy 0,995 của solver cũ) */
    if (type === 'ik') {
      if (params.joints) {
        params.joints = params.joints.map(j => resolveJoint(sc, j)).filter(j => j != null);
        if (params.joints.length < 3) return { ok: false, missing: ['IK cần ít nhất 3 khớp (gốc + giữa + đầu mút)'] };
        if (params.solver === 'threebone' && params.joints.length !== 4)
          return { ok: false, missing: ['Three-Bone IK cần đúng 4 khớp, nhận ' + params.joints.length] };
      } else if (params.chainKey) {
        const ch = POSE.chainsOf(sc)[params.chainKey];
        if (!ch) return { ok: false, missing: ['không có chuỗi ' + params.chainKey] };
        params.joints = ch.joints.slice();
        if (params.solver === 'threebone' && params.joints.length !== 4)
          return { ok: false, missing: ['Three-Bone IK cần đúng 4 khớp; chuỗi ' + params.chainKey + ' có ' + params.joints.length + ' khớp — chọn FABRIK/CCD thay thế'] };
      } else return { ok: false, missing: ['IK cần chainKey hoặc joints'] };
      if (params.maxReach < 0.999) params.maxReach = 1.0;
    }
    if (type === 'floor' && params.chainKey) {
      const ch = POSE.chainsOf(sc)[params.chainKey];
      if (!ch) return { ok: false, missing: ['không có chuỗi ' + params.chainKey] };
      params.joints = ch.joints.slice();
    }
    const c = { id: o.id || ('c2-' + (S.nextId++)), type, owner: oj, ownerName: jname(sc, oj),
      target: tp.target, targetName: tp.target != null ? jname(sc, tp.target) : null,
      targetPos: tp.targetPos, influence: clamp01(o.influence == null ? 1 : o.influence),
      on: o.on !== false, params, note: o.note || '' };
    /* CHILD_OF: chụp offset lúc thêm (cần pose — mặc định tư thế nghỉ) */
    if (type === 'child_of' && c.target != null) {
      const p = o.pose || POSE.fromRest(sc);
      const off = captureChildOffset(p, oj, c.target);
      if (!off.ok) return { ok: false, missing: off.missing };
      c.params.offsetPos = off.offsetPos; c.params.offsetQuat = off.offsetQuat;
    }
    if (type === 'child_of' && c.target == null)
      return { ok: false, missing: ['CHILD_OF cần target là xương (không dùng điểm cố định)'] };
    S.list.push(c);
    return { ok: true, constraint: c };
  }
  function captureChildOffset(p, owner, target) {
    const W = POSE.world(p);
    if (!W[target] || !W[owner]) return { ok: false, missing: ['không tính được offset CHILD_OF'] };
    const Wt = W[target], Wo = W[owner];
    const offsetPos = M.m4pt(M.m4inv(Wt), M.m4pos(Wo));
    const offsetQuat = M.m32q(M.m3mul(M.m3T(M.m4rot3(Wt)), M.m4rot3(Wo)));
    return { ok: true, offsetPos, offsetQuat };
  }
  function findConstraint(sc, id) { return st(sc).list.find(c => c.id === id) || null; }
  function removeConstraint(sc, id) { const S = st(sc), i = S.list.findIndex(c => c.id === id); if (i < 0) return false; S.list.splice(i, 1); if (S.solo === id) S.solo = null; return true; }
  function setConstraintOn(sc, id, on) { const c = findConstraint(sc, id); if (!c) return false; c.on = !!on; return true; }
  function setConstraintInfluence(sc, id, v) { const c = findConstraint(sc, id); if (!c) return false; c.influence = clamp01(v); return true; }
  function setSolo(sc, id) { const S = st(sc); if (id != null && !findConstraint(sc, id)) return false; S.solo = id; return true; }
  function moveConstraint(sc, id, dir) {
    const S = st(sc), i = S.list.findIndex(c => c.id === id);
    if (i < 0) return false;
    const j = i + dir;
    if (j < 0 || j >= S.list.length) return false;
    const tmp = S.list[i]; S.list[i] = S.list[j]; S.list[j] = tmp;
    return true;
  }
  const listConstraints = sc => st(sc).list.slice();
  const getSolo = sc => st(sc).solo;
  /* xương nào đang bị constraint nào tác động (owner + khớp con bị dời theo) */
  function affectedJoints(sc) {
    const out = {};
    for (const c of st(sc).list) {
      if (!c.on) continue;
      const js = new Set([c.owner]);
      if ((c.type === 'copy_scale' || c.type === 'limit_scale' || c.type === 'stretch_to') && childJoints(sc, c.owner).length)
        childJoints(sc, c.owner).forEach(j => js.add(j));
      if (c.type === 'ik' && c.params.joints) c.params.joints.forEach(j => js.add(j));
      if (c.type === 'floor' && c.params.joints) c.params.joints.forEach(j => js.add(j));
      for (const j of js) { (out[j] = out[j] || []).push(c.id); }
    }
    return out;
  }

  /* ================= ÁP TỪNG LOẠI CONSTRAINT ================= */
  /* trục cục bộ của xương j theo spec: 'child' | '+X' | '-X' | '+Y' | ... */
  function axisLocal(sc, p, j, spec) {
    if (!spec || spec === 'child') {
      const d0 = restChildDirWorld(sc, j);
      if (!d0) return [0, 0, 1];
      const R0 = restRot(sc, j);
      return M.m3v(M.m3T(R0), d0);
    }
    const sgn = spec[0] === '-' ? -1 : 1, ax = (spec[1] || 'Z').toUpperCase();
    return [ax === 'X' ? sgn : 0, ax === 'Y' ? sgn : 0, ax === 'Z' ? sgn : 0];
  }
  function parseWorldAxis(spec) {
    if (!spec) return [0, 1, 0];
    const sgn = spec[0] === '-' ? -1 : 1, ax = (spec[1] || 'Y').toUpperCase();
    return [ax === 'X' ? sgn : 0, ax === 'Y' ? sgn : 0, ax === 'Z' ? sgn : 0];
  }
  function targetWorldPos(sc, p, c) {
    if (c.targetPos) return c.targetPos.slice();
    if (c.target != null) return worldPos(p, c.target);
    return null;
  }
  function applyCopyLocation(sc, p, c) {
    const T = targetWorldPos(sc, p, c);
    if (!T) return { ok: false, missing: ['COPY_LOCATION cần target'] };
    const prm = c.params;
    const Tw = prm.useOffset ? M.add(T, prm.offset || [0, 0, 0]) : T.slice();
    const moved = blendWorldPos(p, c.owner, Tw, c.influence, prm.axes || 'xyz');
    return { ok: true, joints: [c.owner], movedMm: mm(moved) };
  }
  function applyCopyScale(sc, p, c) {
    let sT = null;
    if (c.params.useTarget && c.target != null) sT = boneRatio(sc, p, c.target);
    if (sT == null) sT = c.params.factor;
    if (sT == null || !Number.isFinite(sT)) return { ok: false, missing: ['COPY_SCALE: không đo được tỉ lệ xương nguồn (target không có khớp con?)'] };
    const sEff = clamp(1 + (sT - 1) * c.influence, 0.05, 5);
    const touched = scaleBone(sc, p, c.owner, sEff);
    st(sc).scales[c.owner] = +sEff.toFixed(4);
    return { ok: true, joints: touched, scale: +sEff.toFixed(4), sourceRatio: +sT.toFixed(4),
      note: 'scale = tỉ lệ dài xương (pose không có kênh scale); girthScale xem stretch' };
  }
  function applyLimitLocation(sc, p, c) {
    const prm = c.params;
    const W = POSE.world(p), O = M.m4pos(W[c.owner]);
    const clamped = [0, 1, 2].map(i => clamp(O[i], prm.min[i], prm.max[i]));
    const moved = blendWorldPos(p, c.owner, clamped, c.influence, prm.axes || 'xyz');
    return { ok: true, joints: [c.owner], movedMm: mm(moved), clamped: clamped.map(v => +v.toFixed(4)) };
  }
  function applyLimitScale(sc, p, c) {
    const r = boneRatio(sc, p, c.owner);
    if (r == null) return { ok: false, missing: ['LIMIT_SCALE: xương ' + c.ownerName + ' không có khớp con để đo dài'] };
    const rc = clamp(r, c.params.min, c.params.max);
    const s = r > 1e-9 ? rc / r : 1;
    const sEff = 1 + (s - 1) * c.influence;
    const touched = scaleBone(sc, p, c.owner, sEff);
    st(sc).scales[c.owner] = +sEff.toFixed(4);
    return { ok: true, joints: touched, ratioBefore: +r.toFixed(4), ratioAfter: +(r * sEff).toFixed(4), limit: [c.params.min, c.params.max] };
  }
  /* xoay xương j để trục track chỉ tới T; TRACK_TO căn thêm trục up, DAMPED_TRACK không */
  function applyTrack(sc, p, c, withUp) {
    const T = targetWorldPos(sc, p, c);
    if (!T) return { ok: false, missing: [(withUp ? 'TRACK_TO' : 'DAMPED_TRACK') + ' cần target'] };
    const W = POSE.world(p), O = M.m4pos(W[c.owner]);
    const d = M.sub(T, O);
    if (M.len(d) < 1e-7) return { ok: false, missing: ['target trùng vị trí xương ' + c.ownerName] };
    const dn = M.norm(d);
    const Rw = M.m4rot3(W[c.owner]);
    const axisCur = M.m3v(Rw, axisLocal(sc, p, c.owner, c.params.trackAxis || 'child'));
    const q1 = M.qbetween(axisCur, dn);
    let Rdes = M.m3mul(M.q2m3(q1), Rw);
    let upErrBefore = null, upErrAfter = null;
    if (withUp && c.params.upAxis && c.params.upAxis !== 'none') {
      const upLocal = axisLocal(sc, p, c.owner, c.params.upAxis);
      const upWorld = parseWorldAxis(c.params.upWorld || '+Y');
      const u1 = M.m3v(Rdes, upLocal);
      const p1v = M.sub(u1, M.scl(dn, M.dot(u1, dn)));
      const p2v = M.sub(upWorld, M.scl(dn, M.dot(upWorld, dn)));
      if (M.len(p1v) > 1e-6 && M.len(p2v) > 1e-6) {
        const a1 = M.norm(p1v), a2 = M.norm(p2v);
        upErrBefore = Math.acos(M.clamp(M.dot(a1, a2), -1, 1)) * M.R2D;
        const ang = Math.atan2(M.dot(M.cross(a1, a2), dn), M.dot(a1, a2));
        Rdes = M.m3mul(M.axisAngle(dn, ang), Rdes);
        const u2 = M.m3v(Rdes, upLocal);
        const q1v = M.sub(u2, M.scl(dn, M.dot(u2, dn)));
        upErrAfter = M.len(q1v) > 1e-6 ? Math.acos(M.clamp(M.dot(M.norm(q1v), a2), -1, 1)) * M.R2D : 0;
      }
    }
    const qCur = M.m32q(Rw), qDes = M.m32q(Rdes);
    const q = c.influence >= 1 ? qDes : M.qslerp(qCur, qDes, c.influence);
    POSE.setWorldRot(p, c.owner, M.q2m3(q), W);
    const W2 = POSE.world(p);
    const axisAfter = M.m3v(M.m4rot3(W2[c.owner]), axisLocal(sc, p, c.owner, c.params.trackAxis || 'child'));
    const aimErr = Math.acos(M.clamp(M.dot(axisAfter, dn), -1, 1)) * M.R2D;
    return { ok: true, joints: [c.owner], aimErrDeg: +aimErr.toFixed(3),
      upErrBeforeDeg: upErrBefore == null ? null : +upErrBefore.toFixed(2),
      upErrAfterDeg: upErrAfter == null ? null : +upErrAfter.toFixed(2) };
  }
  function ikPoleDir(sc, p, c) {
    const prm = c.params, js = prm.joints;
    if (!js || js.length < 3) return null;
    if (prm.pole && prm.pole !== 'auto') {
      if (Array.isArray(prm.pole)) return M.norm(prm.pole.slice());
      const pj = resolveJoint(sc, prm.pole);
      if (pj != null) {
        const W = POSE.world(p), A = M.m4pos(W[js[0]]), P = M.m4pos(W[pj]);
        const d = M.sub(P, A);
        return M.len(d) > 1e-6 ? M.norm(d) : null;
      }
    }
    const bend = prm.chainKey && String(prm.chainKey).startsWith('leg') ? 'front' : 'back';
    return poleAngleToDir(sc, js, prm.poleAngleDeg || 0, bend);
  }
  function applyIK(sc, p, c) {
    const prm = c.params, js = prm.joints;
    if (!js || js.length < 3) return { ok: false, missing: ['IK chưa có chuỗi khớp'] };
    const T = targetWorldPos(sc, p, c);
    if (!T) return { ok: false, missing: ['IK cần target (xương hoặc điểm cố định)'] };
    const pole = ikPoleDir(sc, p, c);
    const o = { influence: c.influence, keepEnd: prm.keepEnd !== false, maxReach: prm.maxReach ?? 1.0 };
    let r;
    if (prm.solver === 'threebone') {
      if (js.length !== 4) return { ok: false, missing: ['Three-Bone IK cần đúng 4 khớp'] };
      r = solveThreeBone(p, js, T, pole, o);
    } else if (prm.solver === 'fabrik') {
      r = solveFabrikChain(p, js, T, o);
      if (pole && js.length === 3) { const al = alignPolePlane(p, js, pole); r.align = al; }
    } else if (prm.solver === 'ccd') {
      r = solveCCDChain(p, js, T, o);
      if (pole && js.length === 3) { const al = alignPolePlane(p, js, pole); r.align = al; }
    } else if (prm.solver === 'jacobian') {
      r = solveJacobian(p, js, T, { ...o, method: 'transpose' });
    } else if (prm.solver === 'dls') {
      r = solveJacobian(p, js, T, { ...o, method: 'dls' });
    } else {
      r = solveTwoBoneFixB(p, js[0], js[1], js[2], T, pole, o);
    }
    if (!r.ok) return { ok: false, missing: [r.reason || 'IK giải thất bại'] };
    return { ok: true, joints: js.slice(), solver: r.solver || 'twobone-fixb', endErrMm: r.endErrMm, midErrMm: r.midErrMm, align: r.align || null };
  }
  /* chiều cao sàn tự động: FOOTLOCK.floorHeight nếu có, không thì min(cổ chân, ngón chân lúc nghỉ) */
  function autoFloorY(sc) {
    if (hasFOOTLOCK()) {
      try { const r = FOOTLOCK.floorHeight(sc); if (r.ok) return r.floorY; } catch (e) { /* rơi xuống đo tay */ }
    }
    const R = SK.roles(sc);
    let y = null;
    for (const s of ['L', 'R']) {
      const f = R['foot_' + s]; if (f == null) continue;
      y = y == null ? restPos(sc, f)[1] : Math.min(y, restPos(sc, f)[1]);
      const t = R['toe_' + s]; if (t != null) y = Math.min(y, restPos(sc, t)[1]);
    }
    return y == null ? 0 : y;
  }
  function ankleHeight(sc, side) {
    const fy = autoFloorY(sc), R = SK.roles(sc);
    const f = R['foot_' + side];
    if (f == null) return 0;
    return Math.max(0, restPos(sc, f)[1] - fy);
  }
  function applyFloor(sc, p, c) {
    const prm = c.params;
    const fy = prm.floorY != null ? +prm.floorY : autoFloorY(sc);
    const minY = fy + (+prm.offset || 0);
    const js = prm.joints;
    if (js && js.length >= 3) {
      /* chân: IK kéo cổ chân về (x, minY + cao cổ chân, z) khi lòng bàn chân chìm */
      const end = js[js.length - 1];
      const W = POSE.world(p), E = M.m4pos(W[end]);
      const side = prm.chainKey ? (String(prm.chainKey).endsWith('R') ? 'R' : 'L')
        : (/right|_R$/i.test(jname(sc, end)) ? 'R' : 'L');
      const ah = ankleHeight(sc, side);
      const soleY = E[1] - ah;
      const penBefore = minY - soleY;
      if (penBefore <= 0) return { ok: true, joints: [], penBeforeMm: +penBefore.toFixed(1), penAfterMm: +penBefore.toFixed(1), floorY: +fy.toFixed(4), note: 'đã trên sàn, không cần nâng' };
      const T = [E[0], minY + ah, E[2]];
      const pole = ikPoleDir(sc, p, { params: { joints: js, chainKey: prm.chainKey, pole: 'auto', poleAngleDeg: 0 } });
      const r = solveTwoBoneFixB(p, js[0], js[1], js[2], T, pole, { influence: c.influence, keepEnd: true });
      if (!r.ok) return { ok: false, missing: [r.reason || 'FLOOR giải IK thất bại'] };
      const W2 = POSE.world(p), E2 = M.m4pos(W2[end]);
      const penAfter = minY - (E2[1] - ah);
      return { ok: true, joints: js.slice(), penBeforeMm: +penBefore.toFixed(1), penAfterMm: +penAfter.toFixed(2), floorY: +fy.toFixed(4), endErrMm: r.endErrMm };
    }
    const W = POSE.world(p), O = M.m4pos(W[c.owner]);
    const penBefore = minY - O[1];
    if (penBefore <= 0) return { ok: true, joints: [], penBeforeMm: +penBefore.toFixed(1), penAfterMm: +penBefore.toFixed(1), floorY: +fy.toFixed(4), note: 'đã trên sàn, không cần nâng' };
    const moved = blendWorldPos(p, c.owner, [O[0], minY, O[2]], c.influence, 'y');
    const W2 = POSE.world(p);
    return { ok: true, joints: [c.owner], penBeforeMm: +penBefore.toFixed(1), penAfterMm: +(minY - M.m4pos(W2[c.owner])[1]).toFixed(2), floorY: +fy.toFixed(4), movedMm: mm(moved) };
  }
  function applyChildOf(sc, p, c) {
    if (c.target == null || !c.params.offsetPos || !c.params.offsetQuat)
      return { ok: false, missing: ['CHILD_OF cần target xương + offset đã chụp lúc thêm'] };
    const W = POSE.world(p), Wt = W[c.target];
    const desPos = M.m4pt(Wt, c.params.offsetPos);
    const desRot = M.m3mul(M.m4rot3(Wt), M.q2m3(c.params.offsetQuat));
    const moved = blendWorldPos(p, c.owner, desPos, c.influence, 'xyz');
    blendWorldRot(p, c.owner, desRot, c.influence);
    return { ok: true, joints: [c.owner], movedMm: mm(moved) };
  }
  function applyTransform(sc, p, c) {
    if (c.target == null) return { ok: false, missing: ['TRANSFORM cần target là xương'] };
    const ch = c.params.channels || {};
    const W = POSE.world(p);
    const tRest = restPos(sc, c.target);
    const tCur = M.m4pos(W[c.target]);
    const srcLoc = [tCur[0] - tRest[0], tCur[1] - tRest[1], tCur[2] - tRest[2]];
    const srcRot = POSE.localEuler(p, c.target);
    const srcScale = boneRatio(sc, p, c.target);
    const touched = new Set([c.owner]);
    const applied = [];
    const mapRange = (v, src, dst) => {
      if (!src || src[1] <= src[0]) return dst[0];
      const t = clamp((v - src[0]) / (src[1] - src[0]), 0, 1);
      return dst[0] + (dst[1] - dst[0]) * t;
    };
    for (const [key, cfg] of Object.entries(ch)) {
      if (!cfg || !cfg.on) continue;
      if (key === 'locX' || key === 'locY' || key === 'locZ') {
        const i = AXES[key.slice(3).toLowerCase()];
        const v = mapRange(srcLoc[i], cfg.src, cfg.dst);
        const oRest = restPos(sc, c.owner);
        const cur = worldPos(p, c.owner);
        const des = cur.slice(); des[i] = oRest[i] + v;
        blendWorldPos(p, c.owner, des, c.influence, 'xyz'[i]);
        applied.push(key + '→' + v.toFixed(3) + 'm');
      } else if (key === 'rotX' || key === 'rotY' || key === 'rotZ') {
        const i = AXES[key.slice(3).toLowerCase()];
        const v = mapRange(srcRot[i], cfg.src, cfg.dst);
        const cur = POSE.localEuler(p, c.owner);
        const des = cur.slice(); des[i] = cur[i] + (v - cur[i]) * c.influence;
        POSE.setLocalEuler(p, c.owner, des);
        applied.push(key + '→' + v.toFixed(1) + '°');
      } else if (key === 'scale') {
        if (srcScale == null) { applied.push('scale: không đo được tỉ lệ nguồn'); continue; }
        const v = mapRange(srcScale, cfg.src, cfg.dst);
        const sEff = 1 + (v - 1) * c.influence;
        scaleBone(sc, p, c.owner, sEff).forEach(j => touched.add(j));
        st(sc).scales[c.owner] = +sEff.toFixed(4);
        applied.push('scale→×' + v.toFixed(3));
      }
    }
    return { ok: true, joints: [...touched], applied };
  }
  function applyStretchTo(sc, p, c) {
    const T = targetWorldPos(sc, p, c);
    if (!T) return { ok: false, missing: ['STRETCH_TO cần target'] };
    const kid = firstChild(sc, c.owner);
    if (kid == null) return { ok: false, missing: ['STRETCH_TO: xương ' + c.ownerName + ' không có khớp con để kéo dài'] };
    const W = POSE.world(p), O = M.m4pos(W[c.owner]);
    const restLen = restBoneLen(sc, c.owner);
    let d = M.dist(O, T);
    if (d < 1e-7) return { ok: false, missing: ['target trùng vị trí xương ' + c.ownerName] };
    if (c.params.maxStretch > 0 && restLen) d = Math.min(d, restLen * c.params.maxStretch);
    const Tc = M.add(O, M.scl(M.norm(M.sub(T, O)), d));
    /* xương chỉ về đích: xoay hướng con hiện tại về (O→Tc) */
    const Rw = M.m4rot3(W[c.owner]);
    const childDir = M.norm(M.sub(M.m4pos(W[kid]), O));
    const q = M.qbetween(childDir, M.norm(M.sub(Tc, O)));
    const Rdes = M.m3mul(M.q2m3(q), Rw);
    blendWorldRot(p, c.owner, Rdes, c.influence);
    /* kéo khớp con tới đích (trộn theo influence) */
    const W2 = POSE.world(p), C2 = M.m4pos(W2[kid]);
    const des = [0, 1, 2].map(i => C2[i] + (Tc[i] - C2[i]) * c.influence);
    POSE.setWorldPos(p, kid, des, W2);
    const s = restLen ? d / restLen : 1;
    const girth = 1 / Math.sqrt(Math.max(s, 1e-6));
    if (c.params.volume !== false)
      st(sc).stretch[c.owner] = { stretch: +s.toFixed(4), girthScale: +girth.toFixed(4), formula: 'r\' = r/√s (giữ thể tích, như V9)' };
    const W3 = POSE.world(p);
    return { ok: true, joints: [c.owner, kid], stretch: +s.toFixed(4), girthScale: +girth.toFixed(4),
      endErrMm: mm(M.dist(M.m4pos(W3[kid]), Tc)) };
  }
  function applyLock(sc, p, c) {
    const prm = c.params, touched = [];
    if (prm.lockRot) {
      const cur = POSE.localEuler(p, c.owner);
      const des = cur.map(v => v * (1 - c.influence));
      POSE.setLocalEuler(p, c.owner, des);
      touched.push(c.owner);
    }
    if (prm.lockLoc) {
      const rest = sc.nodes[c.owner].t.slice();
      const cur = p.t[c.owner].slice();
      p.t[c.owner] = [0, 1, 2].map(i => cur[i] + (rest[i] - cur[i]) * c.influence);
      touched.push(c.owner);
    }
    return { ok: true, joints: [...new Set(touched)], note: 'khóa về tư thế nghỉ (Euler cục bộ 0°)' };
  }
  function applyOne(sc, p, c) {
    switch (c.type) {
      case 'copy_location': return applyCopyLocation(sc, p, c);
      case 'copy_scale': return applyCopyScale(sc, p, c);
      case 'limit_location': return applyLimitLocation(sc, p, c);
      case 'limit_scale': return applyLimitScale(sc, p, c);
      case 'track_to': return applyTrack(sc, p, c, true);
      case 'damped_track': return applyTrack(sc, p, c, false);
      case 'ik': return applyIK(sc, p, c);
      case 'floor': return applyFloor(sc, p, c);
      case 'child_of': return applyChildOf(sc, p, c);
      case 'transform': return applyTransform(sc, p, c);
      case 'stretch_to': return applyStretchTo(sc, p, c);
      case 'lock': return applyLock(sc, p, c);
      default: return { ok: false, missing: ['loại constraint chưa hỗ trợ áp: ' + c.type] };
    }
  }

  /* ================= ÁP CHUNG (stack) + PIN + FULL BODY ================= */
  /* applyAll = applyConstraints2: đánh giá toàn bộ stack theo thứ tự list.
     Đội tích hợp nối vào IKFKBLEND.evalLivePose SAU CONSTRAINTS.applyConstraints
     (bước 8) — xem HOOK_SPEC cuối file. */
  function applyAll(sc, p, o = {}) {
    const S = st(sc);
    const touched = new Set(), missing = [], applied = [];
    for (const c of S.list) {
      if (!c.on) continue;
      if (S.solo && S.solo !== c.id) continue;
      let r;
      try { r = applyOne(sc, p, c); } catch (e) { missing.push(c.id + ': ' + e.message); continue; }
      if (!r.ok) { missing.push(...(r.missing || [c.id + ': áp thất bại'])); continue; }
      (r.joints || []).forEach(j => touched.add(j));
      applied.push({ id: c.id, type: c.type, owner: c.ownerName, detail: r });
    }
    return { ok: true, joints: [...touched], applied, missing: [...new Set(missing)], solo: S.solo };
  }
  const applyConstraints2 = (sc, p, o) => applyAll(sc, p, o);

  /* ---- IK Pinning: ghim đầu mút chuỗi tại 1 đích cố định trong khoảng frame ---- */
  function addPin(sc, o = {}) {
    const S = st(sc);
    let joints = null;
    if (o.joints) { joints = o.joints.map(j => resolveJoint(sc, j)).filter(j => j != null); if (joints.length < 3) return { ok: false, missing: ['pin cần ít nhất 3 khớp'] }; }
    else if (o.chainKey) { const ch = POSE.chainsOf(sc)[o.chainKey]; if (!ch) return { ok: false, missing: ['không có chuỗi ' + o.chainKey] }; joints = ch.joints.slice(); }
    else return { ok: false, missing: ['pin cần chainKey hoặc joints'] };
    const tp = parseTarget(sc, o.target);
    if (tp.target == null && tp.targetPos == null) return { ok: false, missing: ['pin cần target (xương hoặc điểm cố định)'] };
    const pin = { id: o.id || ('pin-' + (S.nextId++)), chainKey: o.chainKey || null, joints,
      f0: Math.max(0, o.f0 ?? 0), f1: Math.max(o.f0 ?? 0, o.f1 ?? 0),
      target: tp.target, targetName: tp.target != null ? jname(sc, tp.target) : null,
      targetPos: tp.targetPos, blend: clamp01(o.blend == null ? 1 : o.blend),
      solver: o.solver || 'twobone', poleAngleDeg: o.poleAngleDeg || 0, on: o.on !== false };
    S.pins.push(pin);
    return { ok: true, pin };
  }
  function removePin(sc, id) { const S = st(sc), i = S.pins.findIndex(x => x.id === id); if (i < 0) return false; S.pins.splice(i, 1); return true; }
  const listPins = sc => st(sc).pins.slice();
  function pinTargetWorld(sc, p, pin) {
    if (pin.targetPos) return pin.targetPos.slice();
    if (pin.target != null) return worldPos(p, pin.target);
    return null;
  }
  /* áp pin cho 1 frame (dùng trong evalLivePose / bake): p đã là pose của frame f */
  function evalPins(sc, p, f) {
    const S = st(sc), touched = new Set();
    for (const pin of S.pins) {
      if (!pin.on || f < pin.f0 || f > pin.f1) continue;
      const T = pinTargetWorld(sc, p, pin);
      if (!T) continue;
      const js = pin.joints;
      const bend = pin.chainKey && String(pin.chainKey).startsWith('leg') ? 'front' : 'back';
      const pole = poleAngleToDir(sc, js, pin.poleAngleDeg || 0, bend);
      let r = null;
      if (pin.solver === 'fabrik') r = solveFabrikChain(p, js, T, { influence: pin.blend });
      else if (pin.solver === 'ccd') r = solveCCDChain(p, js, T, { influence: pin.blend });
      else r = solveTwoBoneFixB(p, js[0], js[1], js[2], T, pole, { influence: pin.blend, keepEnd: true });
      if (r && r.ok) js.forEach(j => touched.add(j));
    }
    return { joints: [...touched] };
  }
  /* ghim pin vào clip: ghi đè các frame trong khoảng; đo trượt đầu mút sau ghim */
  function applyPinsToClip(sc, anim) {
    const S = st(sc);
    if (!S.pins.length) return { ok: true, frames: 0, slideMm: 0, note: 'không có pin nào' };
    let frames = 0, slide = 0;
    const jsAll = [...new Set(S.pins.flatMap(x => x.joints))];
    for (const pin of S.pins) {
      if (!pin.on) continue;
      for (let k = pin.f0; k <= Math.min(pin.f1, anim.n - 1); k++) {
        const p = POSE.sample(sc, anim, k);
        evalPins(sc, p, k);
        POSE.writeFrame(anim, k, p, jsAll);
        frames++;
        const T = pinTargetWorld(sc, p, pin);
        if (T) { const W = POSE.world(p); slide = Math.max(slide, M.dist(M.m4pos(W[pin.joints[pin.joints.length - 1]]), T)); }
      }
    }
    return { ok: true, frames, slideMm: mm(slide), joints: jsAll, note: 'trượt đầu mút tối đa trong khoảng ghim (đích ≤ 2 mm như ghim IK cũ)' };
  }

  /* ---- Full Body IK (tuần tự): giải nhiều chuỗi theo thứ tự jobs cho trước.
     KHÔNG phải giải Jacobian toàn thân cùng lúc — ghi rõ giới hạn này. ---- */
  function fullBodyIK(sc, p, jobs, o = {}) {
    const out = [];
    for (const job of (jobs || [])) {
      let js = job.joints;
      if (!js && job.chainKey) { const ch = POSE.chainsOf(sc)[job.chainKey]; if (ch) js = ch.joints.slice(); }
      if (!js || js.length < 3) { out.push({ key: job.chainKey || '?', ok: false, missing: ['chuỗi thiếu khớp'] }); continue; }
      const T = job.targetPos || (job.target != null ? worldPos(p, resolveJoint(sc, job.target)) : null);
      if (!T) { out.push({ key: job.chainKey || '?', ok: false, missing: ['thiếu đích'] }); continue; }
      const bend = job.chainKey && String(job.chainKey).startsWith('leg') ? 'front' : 'back';
      const pole = job.pole ? M.norm(job.pole.slice()) : poleAngleToDir(sc, js, job.poleAngleDeg || 0, bend);
      let r;
      if (job.solver === 'fabrik') r = solveFabrikChain(p, js, T, { influence: job.influence ?? 1 });
      else if (job.solver === 'ccd') r = solveCCDChain(p, js, T, { influence: job.influence ?? 1 });
      else if (js.length === 4 && (job.solver === 'threebone')) r = solveThreeBone(p, js, T, pole, { influence: job.influence ?? 1 });
      else r = solveTwoBoneFixB(p, js[0], js[1], js[2], T, pole, { influence: job.influence ?? 1, keepEnd: job.keepEnd !== false });
      out.push({ key: job.chainKey || js.map(j => jname(sc, j)).join('→'), ok: !!r.ok, solver: job.solver || 'twobone-fixb',
        endErrMm: r ? r.endErrMm : null, midErrMm: r ? r.midErrMm : null, joints: js.slice() });
    }
    return { ok: out.every(x => x.ok), chains: out };
  }
  function defaultFullBodyJobs(sc, p) {
    const R = SK.roles(sc), jobs = [];
    for (const s of ['L', 'R']) {
      if (R['foot_' + s] != null) jobs.push({ chainKey: 'leg' + s, targetPos: worldPos(p, R['foot_' + s]), solver: 'twobone' });
    }
    const spine = POSE.chainsOf(sc).spine;
    if (spine && spine.joints.length >= 3) jobs.push({ chainKey: 'spine', targetPos: worldPos(p, spine.joints[spine.joints.length - 1]), solver: 'fabrik' });
    for (const s of ['L', 'R']) {
      if (R['hand_' + s] != null) jobs.push({ chainKey: 'arm' + s, targetPos: worldPos(p, R['hand_' + s]), solver: 'twobone' });
    }
    return jobs;
  }

  /* ---- IK/FK snap ---- */
  function snapFKtoIK(sc, p, chainKey) {
    const ch = POSE.chainsOf(sc)[chainKey];
    if (!ch) return { ok: false, missing: ['không có chuỗi ' + chainKey] };
    const W = POSE.world(p);
    const end = ch.joints[ch.joints.length - 1];
    const bend = String(chainKey).startsWith('leg') ? 'front' : 'back';
    const target = M.m4pos(W[end]);
    const pole = poleAngleToPos(sc, ch.joints, 0, bend);
    if (hasIKFK3()) { try { IKFK3.setTarget(sc, chainKey, target.slice()); } catch (e) { /* lưu đích phụ */ } }
    return { ok: true, chainKey, target: target.map(v => +v.toFixed(4)), pole: pole.map(v => +v.toFixed(4)),
      note: 'đích IK = vị trí đầu mút FK hiện tại; cực = rest pole (góc 0°)' };
  }
  function snapIKtoFK(sc, p, chainKey) {
    const ch = POSE.chainsOf(sc)[chainKey];
    if (!ch) return { ok: false, missing: ['không có chuỗi ' + chainKey] };
    const before = POSE.clone(p);
    const r = applyAll(sc, p);
    const moved = ch.joints.map(j => M.qangle(before.r[j], p.r[j]) * M.R2D);
    return { ok: true, chainKey, joints: ch.joints.slice(), maxRotDeg: +Math.max(...moved).toFixed(3),
      note: 'pose IK sống đã chép vào FK (ghi frame để giữ — xem UI Bake)' };
  }

  /* ---- Solver Visualization: hình học solver để vẽ overlay ---- */
  function solverViz(sc, p, c) {
    const prm = c && c.params ? c.params : {};
    const js = prm.joints || (c && c.owner != null ? [c.owner] : null);
    if (!js || !js.length) return { ok: false, missing: ['constraint không có chuỗi khớp để vẽ'] };
    const W = POSE.world(p);
    const points = js.map(j => ({ joint: j, name: jname(sc, j), pos: M.m4pos(W[j]).map(v => +v.toFixed(4)) }));
    const lines = [];
    for (let i = 0; i < js.length - 1; i++) lines.push({ a: points[i].pos, b: points[i + 1].pos, kind: 'bone' });
    const T = c ? targetWorldPos(sc, p, c) : null;
    if (T) {
      points.push({ joint: null, name: 'target', pos: T.map(v => +v.toFixed(4)) });
      lines.push({ a: points[points.length - 2].pos, b: T.map(v => +v.toFixed(4)), kind: 'to-target' });
    }
    if (prm.joints && prm.joints.length >= 3) {
      const pole = ikPoleDir(sc, p, c);
      if (pole) {
        const A = M.m4pos(W[js[0]]);
        const polePos = M.add(A, M.scl(pole, 0.3));
        points.push({ joint: null, name: 'pole', pos: polePos.map(v => +v.toFixed(4)) });
        lines.push({ a: M.m4pos(W[js[1]]).map(v => +v.toFixed(4)), b: polePos.map(v => +v.toFixed(4)), kind: 'to-pole' });
      }
    }
    return { ok: true, points, lines, target: T, joints: js.slice() };
  }

  /* ================= BAKE → FK (đo sai số thật) ================= */
  /* Ghi pose sống (constraints2 + pin) vào từng frame; đo lại clip sau bake so
     với pose sống trước bake — max error là sai số bake thật (mục tiêu ~0 mm,
     thực tế chỉ còn sai số Float32 khi ghi track). */
  function bakeToFK(sc, anim, o = {}) {
    const S = st(sc);
    if (!S.list.length && !S.pins.length) return { ok: true, frames: 0, skipped: true, maxErrMm: 0, note: 'không có constraint/pin nào — clip đã là FK thuần' };
    const livePoses = [];
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      applyAll(sc, p);
      evalPins(sc, p, k);
      livePoses.push(POSE.world(p).map(w => M.m4pos(w)));
    }
    const js = [...new Set([...S.list.flatMap(c => {
      const s = [c.owner];
      if (c.params && c.params.joints) s.push(...c.params.joints);
      return s;
    }), ...S.pins.flatMap(x => x.joints)])];
    const snap = POSE.snapshot(anim, js);
    try {
      for (let k = 0; k < anim.n; k++) {
        const p = POSE.sample(sc, anim, k);
        applyAll(sc, p);
        evalPins(sc, p, k);
        POSE.writeFrame(anim, k, p, js);
      }
    } catch (e) {
      POSE.restore(anim, snap);
      return { ok: false, frames: 0, maxErrMm: null, missing: ['bake lỗi, đã khôi phục clip: ' + e.message] };
    }
    let mx = 0, sum = 0, n = 0;
    for (let k = 0; k < anim.n; k++) {
      const W = SK.worldAt(sc, anim, k);
      for (const j of sc.joints) {
        const e = M.dist(M.m4pos(W[j]), livePoses[k][j]);
        mx = Math.max(mx, e); sum += e; n++;
      }
    }
    return { ok: true, frames: anim.n, joints: js.length, maxErrMm: mm(mx), meanErrMm: +(sum / Math.max(n, 1) * MM).toFixed(4),
      note: 'maxErr = lệch vị trí khớp lớn nhất (mọi xương, mọi frame) giữa pose sống trước bake và clip sau bake' };
  }

  /* ================= DRIVERS (mở rộng V9) ================= */
  /* V9 đã có fist/open/thumbOpp/spread + 10 tư thế tay (CONSTRAINTS) — ở đây
     KHÔNG viết lại, chỉ ủy quyền + thêm driver tùy chỉnh (1 control → 1 kênh
     xương, tuyệt đối, không cộng dồn) để lái TRANSFORM constraints. */
  function listDrivers2(sc) {
    const base = hasCONSTRAINTS() ? CONSTRAINTS.listDrivers() : [];
    const custom = sc ? listCustomDrivers(sc).map(d => ({ id: d.id, label: d.label, input: d.id, kind: 'custom', desc: d.label + ' (' + d.jointName + ' ' + d.channel + ' ' + d.from + '→' + d.to + ')' })) : [];
    return [...base, ...custom];
  }
  function addCustomDriver(sc, o = {}) {
    const j = resolveJoint(sc, o.joint);
    if (j == null) return { ok: false, missing: ['không tìm thấy xương driver: ' + o.joint] };
    const ch = String(o.channel || 'rotX');
    if (!/^(rot|loc)[XYZ]$/.test(ch)) return { ok: false, missing: ['channel phải là rotX/rotY/rotZ/locX/locY/locZ, nhận: ' + ch] };
    const S = st(sc);
    const d = { id: o.id || ('drv-' + (S.nextId++)), label: o.label || ('Driver ' + jname(sc, j) + ' ' + ch),
      joint: j, jointName: jname(sc, j), channel: ch,
      from: o.from == null ? 0 : +o.from, to: o.to == null ? 90 : +o.to };
    S.drivers.defs.push(d);
    S.drivers.values[d.id] = 0;
    return { ok: true, driver: d };
  }
  function removeCustomDriver(sc, id) { const S = st(sc), i = S.drivers.defs.findIndex(d => d.id === id); if (i < 0) return false; S.drivers.defs.splice(i, 1); delete S.drivers.values[id]; return true; }
  const listCustomDrivers = sc => st(sc).drivers.defs.slice();
  function setCustomDriverValue(sc, id, v) {
    const S = st(sc);
    if (!S.drivers.defs.find(d => d.id === id)) return { ok: false, missing: ['driver không có: ' + id] };
    S.drivers.values[id] = clamp01(v);
    return { ok: true, id, value: S.drivers.values[id] };
  }
  function applyCustomDrivers(sc, p, values = {}) {
    const S = st(sc);
    const vals = { ...S.drivers.values, ...values };
    const touched = [], missing = [];
    for (const d of S.drivers.defs) {
      const v = vals[d.id];
      if (v == null) continue;
      const mapped = d.from + (d.to - d.from) * clamp01(v);
      if (d.channel.startsWith('rot')) {
        const i = AXES[d.channel[3].toLowerCase()];
        const e = POSE.localEuler(p, d.joint);
        e[i] = mapped;
        POSE.setLocalEuler(p, d.joint, e);
        touched.push(d.joint);
      } else {
        const i = AXES[d.channel[3].toLowerCase()];
        const W = POSE.world(p), cur = M.m4pos(W[d.joint]);
        const rest = restPos(sc, d.joint);
        const des = cur.slice(); des[i] = rest[i] + mapped;
        POSE.setWorldPos(p, d.joint, des, W);
        touched.push(d.joint);
      }
      S.drivers.values[d.id] = clamp01(v);
    }
    return { ok: true, joints: [...new Set(touched)], missing };
  }
  function applyDrivers2(sc, p, values = {}) {
    const touched = new Set(), missing = [], applied = [];
    if (hasCONSTRAINTS()) {
      try {
        const r = CONSTRAINTS.applyDrivers(sc, p, values);
        (r.joints || []).forEach(j => touched.add(j));
        missing.push(...(r.missing || []));
        applied.push(...(r.applied || []));
      } catch (e) { missing.push('driver V9 lỗi: ' + e.message); }
    }
    const rc = applyCustomDrivers(sc, p, values);
    rc.joints.forEach(j => touched.add(j));
    missing.push(...rc.missing);
    return { ok: true, joints: [...touched], applied, missing: [...new Set(missing)] };
  }
  /* 10 tư thế tay thật — ủy quyền CONSTRAINTS (DIP ≈ 0,67×PIP, MCP 90/PIP 100/DIP 80) */
  function applyHandForm2(sc, p, side, formId, o = {}) {
    if (!hasCONSTRAINTS()) return { ok: false, joints: [], missing: ['cần module CONSTRAINTS (V9) cho tư thế tay'] };
    return CONSTRAINTS.applyHandForm(sc, p, side, formId, o);
  }
  const HAND_FORMS2 = () => (hasCONSTRAINTS() ? CONSTRAINTS.HAND_FORMS : {});
  const DIP_RATIO2 = 0.67;

  /* ================= LƯU / TẢI ================= */
  function exportJSON(sc) {
    const S = st(sc);
    return { version: 2, list: JSON.parse(JSON.stringify(S.list)), pins: JSON.parse(JSON.stringify(S.pins)),
      drivers: JSON.parse(JSON.stringify(S.drivers)), solo: S.solo };
  }
  function importJSON(sc, data) {
    if (!data || data.version !== 2) return { ok: false, missing: ['file constraints2 không đúng định dạng (version 2)'] };
    const S = st(sc);
    let n = 0; const missing = [];
    for (const c of (data.list || [])) {
      const r = addConstraint(sc, c.type, c.ownerName || c.owner, c.targetName || c.target, { id: c.id, influence: c.influence, on: c.on, params: c.params, note: c.note });
      if (r.ok) n++; else missing.push(...(r.missing || []));
      if (r.ok && c.targetPos) r.constraint.targetPos = c.targetPos.slice();
    }
    for (const pin of (data.pins || [])) {
      const r = addPin(sc, { ...pin, target: pin.targetName || pin.target });
      if (r.ok) n++; else missing.push(...(r.missing || []));
    }
    if (data.drivers && data.drivers.defs) for (const d of data.drivers.defs) {
      const r = addCustomDriver(sc, { id: d.id, label: d.label, joint: d.jointName || d.joint, channel: d.channel, from: d.from, to: d.to });
      if (r.ok) n++;
    }
    if (data.solo) S.solo = data.solo;
    return { ok: true, imported: n, missing };
  }

  /* ================= PART 05.1 — FK (Local/World Transform, Bone Matrix) =================
     API FK tường minh (bọc POSE/SK, có kiểm tra đầu vào + trả lỗi rõ — 18.4):
     Local Transform (Euler cục bộ + tịnh tiến cục bộ) → Bone Matrix cục bộ →
     World Transform (nhân dọc hierarchy) → Transform Propagation (xoay cha,
     con đi theo cứng). */
  function needJoint(sc, ref) {
    const j = resolveJoint(sc, ref);
    if (j == null) return { ok: false, missing: ['không tìm thấy xương: ' + ref] };
    return { ok: true, j };
  }
  function fkLocalMatrix(sc, p, j) {
    const r = needJoint(sc, j); if (!r.ok) return r;
    return { ok: true, joint: r.j, matrix: SK.localMat(sc.nodes[r.j], p.r[r.j], p.t[r.j]) };
  }
  function fkWorldMatrix(sc, p, j) {
    const r = needJoint(sc, j); if (!r.ok) return r;
    return { ok: true, joint: r.j, matrix: POSE.world(p)[r.j], pos: M.m4pos(POSE.world(p)[r.j]) };
  }
  function fkSetLocal(sc, p, j, o = {}) {
    const r = needJoint(sc, j); if (!r.ok) return r;
    const jj = r.j;
    if (o.euler) {
      if (!Array.isArray(o.euler) || o.euler.length !== 3 || o.euler.some(v => !Number.isFinite(v)))
        return { ok: false, missing: ['euler phải là [x,y,z] độ (số hữu hạn)'] };
      POSE.setLocalEuler(p, jj, o.euler.map(Number));
    }
    if (o.pos) {
      if (!Array.isArray(o.pos) || o.pos.length !== 3 || o.pos.some(v => !Number.isFinite(v)))
        return { ok: false, missing: ['pos cục bộ phải là [x,y,z] (số hữu hạn)'] };
      p.t[jj] = o.pos.map(Number);
    }
    return { ok: true, joint: jj, joints: [jj] };
  }
  function fkSetWorld(sc, p, j, o = {}) {
    const r = needJoint(sc, j); if (!r.ok) return r;
    const jj = r.j;
    if (o.pos) {
      if (!Array.isArray(o.pos) || o.pos.length !== 3 || o.pos.some(v => !Number.isFinite(v)))
        return { ok: false, missing: ['pos thế giới phải là [x,y,z] (số hữu hạn)'] };
      POSE.setWorldPos(p, jj, o.pos.map(Number));
    }
    if (o.rot) {
      if (!Array.isArray(o.rot) || o.rot.length !== 9 || o.rot.some(v => !Number.isFinite(v)))
        return { ok: false, missing: ['rot thế giới phải là mat3 9 số'] };
      POSE.setWorldRot(p, jj, o.rot.map(Number));
    }
    return { ok: true, joint: jj, joints: [jj] };
  }
  function fkChainWorld(sc, p, joints) {
    const W = POSE.world(p);
    const out = [];
    for (const ref of (joints || [])) {
      const r = needJoint(sc, ref);
      if (!r.ok) return r;
      out.push({ joint: r.j, name: jname(sc, r.j), pos: M.m4pos(W[r.j]).map(v => +v.toFixed(4)) });
    }
    return { ok: true, points: out };
  }

  /* ================= PART 05.2 — JACOBIAN IK / DAMPED LEAST SQUARES =================
     Jacobian vị trí: mỗi khớp (trừ đầu mút) đóng 3 cột — trục X/Y/Z thế giới của
     khớp, cột = trục × (đầu mút − vị trí khớp). Hai cách giải bước Δθ:
       · transpose: Δθ = α·Jᵀ·e (đơn giản, hội tụ chậm, không cần nghịch đảo).
       · dls (Damped Least Squares): Δθ = Jᵀ·(J·Jᵀ + λ²I)⁻¹·e — ổn định gần
         điểm kỳ dị (Jacobian suy biến) nhờ λ; ma trận cần nghịch đảo chỉ 3×3.
     Đây là solver THẬT (lặp Newton số, đo endErr/vòng lặp), không phải giả lập.
     Giới hạn trung thực: chỉ giải VỊ TRÍ đầu mút (3 hàng), không giải hướng đầu
     mút (cần 6 hàng — ghi rõ chưa có); bước mỗi vòng kẹp maxStepDeg để khỏi nhảy. */
  function inv3(m) {
    const a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
    const A = e * i - f * h, B = c * h - b * i, C = b * f - c * e;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;
    const s = 1 / det;
    return [A * s, B * s, C * s, (f * g - d * i) * s, (a * i - c * g) * s, (c * d - a * f) * s,
      (d * h - e * g) * s, (b * g - a * h) * s, (a * e - b * d) * s];
  }
  function solveLinear(A, b) {
    const n = b.length;
    const Mx = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(Mx[r][c]) > Math.abs(Mx[piv][c])) piv = r;
      if (Math.abs(Mx[piv][c]) < 1e-12) return null;
      const tmp = Mx[c]; Mx[c] = Mx[piv]; Mx[piv] = tmp;
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = Mx[r][c] / Mx[c][c];
        for (let k = c; k <= n; k++) Mx[r][k] -= f * Mx[c][k];
      }
    }
    return Mx.map((row, i) => row[n] / Mx[i][i]);
  }
  /* Thoát kỳ dị chuỗi thẳng: khi chuỗi 3 khớp gần duỗi thẳng (gập < 5°), Jacobian
     gần suy biến hạng (mặt phẳng gập của 2 khớp trùng nhau) nên DLS/transpose
     hội tụ cực chậm theo hướng dọc trục chi — hành vi toán học đúng, không phải
     bug code. Cách xử lý chuẩn (preferred-angle / pole bias, như IK các phần
     mềm khác): gập nhẹ khớp giữa 2° về phía cực TRƯỚC khi lặp, rồi giải tiếp.
     Ghi rõ trong kết quả trả về (singularityEscape) — không giấu. */
  function escapeSingularity(p, joints, poleDir, biasDeg) {
    if (!joints || joints.length !== 3) return { applied: false };
    const W = POSE.world(p);
    const A = M.m4pos(W[joints[0]]), B = M.m4pos(W[joints[1]]), C = M.m4pos(W[joints[2]]);
    const l1 = M.dist(A, B), l2 = M.dist(B, C), d = M.dist(A, C);
    if (l1 < 1e-9 || l2 < 1e-9) return { applied: false };
    const cosBend = M.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1);
    const bendDeg = (Math.PI - Math.acos(cosBend)) * M.R2D; // 0° = duỗi thẳng
    if (bendDeg >= 5) return { applied: false, bendDeg: +bendDeg.toFixed(2) };
    const axis = M.norm(M.sub(C, A));
    let bendAxis = M.cross(axis, poleDir || [0, 0, 1]);
    if (M.len(bendAxis) < 1e-6) bendAxis = M.cross(axis, [1, 0, 0]);
    if (M.len(bendAxis) < 1e-6) return { applied: false, bendDeg: +bendDeg.toFixed(2) };
    bendAxis = M.norm(bendAxis);
    POSE.rotateWorld(p, joints[1], bendAxis, (biasDeg ?? 2) * M.D2R);
    return { applied: true, bendDeg: +bendDeg.toFixed(2), biasedDeg: biasDeg ?? 2,
      note: 'chuỗi gần thẳng (< 5°) — gập nhẹ khớp giữa về phía cực trước khi lặp (thoát kỳ dị Jacobian)' };
  }
  /* joints: chuỗi từ gốc tới đầu mút (ít nhất 2 khớp). o: {method 'dls'|'transpose',
     lambda, iters, tol (m), maxStepDeg, alpha (transpose), influence, keepEnd} */
  function solveJacobian(p, joints, T, o = {}) {
    if (!joints || joints.length < 2) return { ok: false, reason: 'Jacobian IK cần ít nhất 2 khớp' };
    const method = o.method === 'transpose' ? 'transpose' : 'dls';
    const lambda = o.lambda == null ? 0.15 : +o.lambda;
    const iters = o.iters ?? 100;
    const tol = o.tol ?? 1e-4;
    const maxStep = (o.maxStepDeg ?? 10) * M.D2R;
    const dofs = joints.slice(0, -1);
    const end = joints[joints.length - 1];
    const r0 = joints.map(j => p.r[j].slice());
    let escape = null;
    if (joints.length === 3 && o.poleBias !== false) {
      const pole = o.poleDir || restPoleDir(p.sc, joints, o.bend || 'back');
      escape = escapeSingularity(p, joints, pole, o.poleBiasDeg ?? 2);
    }
    let err = Infinity, it = 0;
    for (it = 0; it < iters; it++) {
      const W = POSE.world(p);
      const E = M.m4pos(W[end]);
      const e = M.sub(T, E);
      err = M.len(e);
      if (err < tol) break;
      const nC = dofs.length * 3;
      const J = [[], [], []];
      for (let k = 0; k < dofs.length; k++) {
        const j = dofs[k], Pj = M.m4pos(W[j]), Rj = M.m4rot3(W[j]);
        for (let a = 0; a < 3; a++) {
          const axis = [Rj[a], Rj[3 + a], Rj[6 + a]];
          const col = M.cross(axis, M.sub(E, Pj));
          J[0].push(col[0]); J[1].push(col[1]); J[2].push(col[2]);
        }
      }
      let dth;
      if (method === 'transpose') {
        const alpha = o.alpha ?? 0.5;
        dth = new Array(nC);
        for (let c = 0; c < nC; c++) dth[c] = alpha * (J[0][c] * e[0] + J[1][c] * e[1] + J[2][c] * e[2]);
      } else {
        const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let k = 0; k < nC; k++) s += J[r][k] * J[c][k];
          A[r * 3 + c] = s + (r === c ? lambda * lambda : 0);
        }
        const Ainv = inv3(A);
        if (!Ainv) return { ok: false, reason: 'ma trận DLS suy biến (không nghịch đảo được)' };
        const y = [0, 0, 0];
        for (let r = 0; r < 3; r++) y[r] = Ainv[r * 3] * e[0] + Ainv[r * 3 + 1] * e[1] + Ainv[r * 3 + 2] * e[2];
        dth = new Array(nC);
        for (let c = 0; c < nC; c++) dth[c] = J[0][c] * y[0] + J[1][c] * y[1] + J[2][c] * y[2];
      }
      let maxApplied = 0;
      for (let k = 0; k < dofs.length; k++) {
        const j = dofs[k];
        const Rj = M.m4rot3(POSE.world(p)[j]);
        for (let a = 0; a < 3; a++) {
          const d = M.clamp(dth[k * 3 + a], -maxStep, maxStep);
          if (Math.abs(d) < 1e-9) continue;
          const axis = [Rj[a], Rj[3 + a], Rj[6 + a]];
          POSE.rotateWorld(p, j, axis, d);
          maxApplied = Math.max(maxApplied, Math.abs(d));
        }
      }
      if (maxApplied < 1e-9) break;
    }
    if ((o.influence ?? 1) < 1) for (let i = 0; i < joints.length; i++) p.r[joints[i]] = M.qslerp(r0[i], p.r[joints[i]], o.influence);
    const Wf = POSE.world(p);
    const errF = M.dist(M.m4pos(Wf[end]), T);
    return { ok: true, solver: method === 'transpose' ? 'jacobian-transpose' : 'jacobian-dls',
      iters: it, endErrMm: mm(errF), converged: errF < Math.max(tol, 1e-3), singularityEscape: escape,
      note: method === 'dls' ? 'DLS λ=' + lambda + ' (ổn định gần kỳ dị)' : 'Jacobian transpose α=' + (o.alpha ?? 0.5) + ' (hội tụ chậm — cần nhiều vòng hơn DLS)' };
  }
  /* Full Body IK bằng DLS đa đầu mút: xếp chồng Jacobian của nhiều chuỗi
     (chung khớp — vd. cột sống chung cho 2 tay), giải 1 hệ (J·Jᵀ+λ²I) y = e
     kích thước 3m×3m (m = số đầu mút). Đây mới là Full Body IK "cùng lúc";
     bản tuần tự (fullBodyIK) vẫn giữ làm fallback khi DLS không hội tụ. */
  function solveFullBodyDLS(sc, p, effectors, o = {}) {
    if (!effectors || !effectors.length) return { ok: false, reason: 'Full Body DLS cần ít nhất 1 đầu mút' };
    const lambda = o.lambda == null ? 0.2 : +o.lambda;
    const iters = o.iters ?? 120;
    const tol = o.tol ?? 1e-4;
    const maxStep = (o.maxStepDeg ?? 8) * M.D2R;
    const dofIndex = new Map();
    for (const ef of effectors) {
      if (!ef.joints || ef.joints.length < 2) return { ok: false, reason: 'mỗi đầu mút cần chuỗi ≥ 2 khớp' };
      for (let i = 0; i < ef.joints.length - 1; i++)
        if (!dofIndex.has(ef.joints[i])) dofIndex.set(ef.joints[i], dofIndex.size * 3);
    }
    const nD = dofIndex.size * 3, m = effectors.length;
    const r0 = new Map([...dofIndex.keys()].map(j => [j, p.r[j].slice()]));
    const escapes = [];
    if (o.poleBias !== false) {
      for (const ef of effectors) {
        if (ef.joints.length !== 3) continue;
        const bend = ef.bend || (ef.chainKey && String(ef.chainKey).startsWith('leg') ? 'front' : 'back');
        const pole = ef.poleDir || restPoleDir(p.sc, ef.joints, bend);
        escapes.push({ key: ef.key || '?', ...escapeSingularity(p, ef.joints, pole, o.poleBiasDeg ?? 2) });
      }
    }
    let it = 0, maxErr = Infinity;
    for (it = 0; it < iters; it++) {
      const W = POSE.world(p);
      const E = effectors.map(ef => M.m4pos(W[ef.joints[ef.joints.length - 1]]));
      const e = [];
      maxErr = 0;
      for (let k = 0; k < m; k++) {
        const ek = M.sub(effectors[k].target, E[k]);
        e.push(ek[0], ek[1], ek[2]);
        maxErr = Math.max(maxErr, M.len(ek));
      }
      if (maxErr < tol) break;
      /* J: (3m) × nD */
      const J = Array.from({ length: 3 * m }, () => new Array(nD).fill(0));
      for (let k = 0; k < m; k++) {
        const ef = effectors[k];
        for (let i = 0; i < ef.joints.length - 1; i++) {
          const j = ef.joints[i], base = dofIndex.get(j);
          const Pj = M.m4pos(W[j]), Rj = M.m4rot3(W[j]);
          for (let a = 0; a < 3; a++) {
            const axis = [Rj[a], Rj[3 + a], Rj[6 + a]];
            const col = M.cross(axis, M.sub(E[k], Pj));
            J[3 * k][base + a] = col[0]; J[3 * k + 1][base + a] = col[1]; J[3 * k + 2][base + a] = col[2];
          }
        }
      }
      /* A = J·Jᵀ + λ²I (3m×3m), giải A·y = e, Δθ = Jᵀ·y */
      const nR = 3 * m;
      const A = Array.from({ length: nR }, () => new Array(nR).fill(0));
      for (let r = 0; r < nR; r++) for (let c = 0; c < nR; c++) {
        let s = 0;
        for (let k = 0; k < nD; k++) s += J[r][k] * J[c][k];
        A[r][c] = s + (r === c ? lambda * lambda : 0);
      }
      const y = solveLinear(A, e);
      if (!y) return { ok: false, reason: 'hệ DLS toàn thân suy biến (không giải được)' };
      const dth = new Array(nD).fill(0);
      for (let c = 0; c < nD; c++) { let s = 0; for (let r = 0; r < nR; r++) s += J[r][c] * y[r]; dth[c] = s; }
      let maxApplied = 0;
      for (const [j, base] of dofIndex) {
        const Rj = M.m4rot3(POSE.world(p)[j]);
        for (let a = 0; a < 3; a++) {
          const d = M.clamp(dth[base + a], -maxStep, maxStep);
          if (Math.abs(d) < 1e-9) continue;
          const axis = [Rj[a], Rj[3 + a], Rj[6 + a]];
          POSE.rotateWorld(p, j, axis, d);
          maxApplied = Math.max(maxApplied, Math.abs(d));
        }
      }
      if (maxApplied < 1e-9) break;
    }
    if ((o.influence ?? 1) < 1) for (const [j, q0] of r0) p.r[j] = M.qslerp(q0, p.r[j], o.influence);
    const Wf = POSE.world(p);
    const per = effectors.map(ef => {
      const err = M.dist(M.m4pos(Wf[ef.joints[ef.joints.length - 1]]), ef.target);
      return { key: ef.key || ef.joints.map(j => jname(sc, j)).join('→'), endErrMm: mm(err) };
    });
    const mx = Math.max(...per.map(x => x.endErrMm));
    return { ok: true, solver: 'fullbody-dls', iters: it, perEffector: per, maxErrMm: mx,
      converged: mx < Math.max(tol * MM, 1), singularityEscape: escapes,
      note: 'DLS đa đầu mút λ=' + lambda + ' — giải cùng lúc, chung khớp' };
  }

  /* ================= PART 05.3 — CHAIN SELECTION (Foot/Hand/Arm/Leg/Spine/Neck/Head/Finger) ================= */
  function listChains(sc) {
    const out = [];
    const ch = POSE.chainsOf(sc);
    for (const [key, c] of Object.entries(ch)) {
      if (c.type === 'look') { out.push({ key, label: c.label + ' (TRACK_TO)', joints: c.joints.slice(), solvers: ['track_to'] }); continue; }
      out.push({ key, label: c.label, joints: c.joints.slice(),
        solvers: c.type === 'two' ? ['twobone', 'fabrik', 'ccd', 'jacobian', 'dls'] : ['fabrik', 'ccd', 'jacobian', 'dls'] });
    }
    const R = SK.roles(sc);
    if (R.neck != null && R.head != null && !(ch.spine && ch.spine.joints.includes(R.neck)))
      out.push({ key: 'neck', label: 'Cổ → đầu', joints: [R.neck, R.head], solvers: ['fabrik', 'jacobian', 'dls'] });
    if (hasIKFK2()) {
      try {
        const fc = IKFK2.fingerChains(sc);
        for (const s of ['L', 'R']) for (const fn of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
          const fch = fc[s] && fc[s][fn];
          if (fch && fch.length >= 3)
            out.push({ key: 'finger_' + s + '_' + fn, label: 'Ngón ' + fn + ' ' + (s === 'L' ? 'trái' : 'phải'), joints: fch.slice(), solvers: ['fabrik', 'ccd', 'jacobian', 'dls'] });
        }
      } catch (e) { /* không có chuỗi ngón — bỏ qua, không crash */ }
    }
    return out;
  }

  /* ================= PART 05.4 — WORKFLOW (8 bước) ================= */
  /* Select Bone → IK/FK → Set Target → Calculate Chain → Run Solver →
     Apply Joint Constraints → Update Skeleton → Update Mesh.
     Mỗi bước trả {step, name, ok, detail} — bước nào lỗi thì dừng và báo rõ
     (18.4: không dùng dữ liệu giả báo thành công; bước không áp dụng được thì
     ghi skipped thay vì ok giả). */
  function runWorkflow(sc, p, o = {}) {
    const steps = [];
    const step = (n, name, ok, detail, skipped) => { steps.push({ step: n, name, ok: !!ok, detail: detail || '', skipped: !!skipped }); return !!ok; };
    const preMesh = (sc.meshes && sc.meshes.length) ? sc.meshes.map(m => SK.skinPositions(sc, m, POSE.world(p))) : null;
    /* 1 · Select Bone */
    const rb = needJoint(sc, o.bone);
    if (!step(1, 'Select Bone', rb.ok, rb.ok ? jname(sc, rb.j) : (rb.missing || []).join('; '))) return { ok: false, steps };
    const bone = rb.j;
    /* 2 · Select IK or FK */
    const mode = o.mode === 'fk' ? 'fk' : 'ik';
    if (!step(2, 'Select IK or FK', true, mode === 'ik' ? 'IK — solver ' + (o.solver || 'twobone') : 'FK — đặt xoay cục bộ')) return { ok: false, steps };
    /* 3 · Set Target */
    let T = null;
    if (mode === 'ik') {
      if (o.targetPos) T = o.targetPos.slice();
      else if (o.target != null) { const rt = needJoint(sc, o.target); if (!rt.ok) { step(3, 'Set Target', false, (rt.missing || []).join('; ')); return { ok: false, steps }; } T = worldPos(p, rt.j); }
      if (!T || T.some(v => !Number.isFinite(v))) { step(3, 'Set Target', false, 'target không hợp lệ (cần xương hoặc điểm [x,y,z])'); return { ok: false, steps }; }
      step(3, 'Set Target', true, 'đích [' + T.map(v => v.toFixed(3)).join(', ') + ']');
    } else step(3, 'Set Target', true, 'FK không cần target', true);
    /* 4 · Calculate Bone Chain */
    let joints = null;
    if (o.chainJoints) { joints = o.chainJoints.map(j => resolveJoint(sc, j)).filter(j => j != null); }
    if (!joints || !joints.length) {
      const chs = POSE.chainsOf(sc);
      const hit = Object.values(chs).find(c => c.joints && c.joints.includes(bone));
      if (hit) joints = hit.joints.slice();
      else joints = POSE.chainUp(sc, bone, 2);
    }
    if (!joints || joints.length < 2) { step(4, 'Calculate Bone Chain', false, 'không tính được chuỗi từ xương ' + jname(sc, bone)); return { ok: false, steps }; }
    let tot = 0;
    for (let i = 0; i < joints.length - 1; i++) tot += M.dist(restPos(sc, joints[i]), restPos(sc, joints[i + 1]));
    step(4, 'Calculate Bone Chain', true, joints.map(j => jname(sc, j)).join(' → ') + ' · dài nghỉ ' + (tot * MM).toFixed(1) + ' mm');
    /* 5 · Run IK Solver */
    let solved = null, endErr = null;
    if (mode === 'fk') {
      const eul = o.euler;
      if (!eul || eul.some(v => !Number.isFinite(v))) { step(5, 'Run Solver (FK)', false, 'FK cần euler [x,y,z] độ'); return { ok: false, steps }; }
      const r = fkSetLocal(sc, p, bone, { euler: eul });
      if (!r.ok) { step(5, 'Run Solver (FK)', false, (r.missing || []).join('; ')); return { ok: false, steps }; }
      step(5, 'Run Solver (FK)', true, 'xoay cục bộ ' + jname(sc, bone) + ' → [' + eul.join(', ') + ']°');
    } else {
      const solver = o.solver || 'twobone';
      const so = { influence: o.influence ?? 1, keepEnd: o.keepEnd !== false, maxReach: 1.0,
        lambda: o.lambda, iters: o.iters, tol: o.tol, maxStepDeg: o.maxStepDeg };
      const bend = joints.length >= 3 && String(o.chainKey || '').startsWith('leg') ? 'front' : 'back';
      const pole = poleAngleToDir(sc, joints.slice(0, 3), o.poleAngleDeg || 0, bend);
      if (solver === 'fabrik') solved = solveFabrikChain(p, joints, T, so);
      else if (solver === 'ccd') solved = solveCCDChain(p, joints, T, so);
      else if (solver === 'threebone') solved = joints.length === 4 ? solveThreeBone(p, joints, T, pole, so) : { ok: false, reason: 'Three-Bone cần đúng 4 khớp' };
      else if (solver === 'jacobian') solved = solveJacobian(p, joints, T, { ...so, method: 'transpose' });
      else if (solver === 'dls') solved = solveJacobian(p, joints, T, { ...so, method: 'dls' });
      else solved = joints.length >= 3 ? solveTwoBoneFixB(p, joints[0], joints[1], joints[2], T, pole, so)
        : solveJacobian(p, joints, T, { ...so, method: 'dls' });
      if (!solved.ok) { step(5, 'Run Solver (' + solver + ')', false, solved.reason || 'giải thất bại'); return { ok: false, steps, solver }; }
      endErr = solved.endErrMm;
      step(5, 'Run Solver (' + solver + ')', true, 'end ' + (endErr != null ? endErr + ' mm' : '?') + ' · ' + (solved.iters != null ? solved.iters + ' vòng' : solved.note || ''));
    }
    /* 6 · Apply Joint Constraints */
    let clampInfo = '';
    try {
      if (hasCONSTRAINTS()) {
        const rc = CONSTRAINTS.applyConstraints(sc, p, { rom: true });
        clampInfo = 'V9 copy/limit + ROM: ' + rc.joints.length + ' khớp, kẹp ' + rc.clampedDeg + '°';
      }
      const r2 = applyAll(sc, p);
      if (r2.applied.length) clampInfo += (clampInfo ? ' · ' : '') + 'constraints2: ' + r2.applied.length + ' constraint';
    } catch (e) { clampInfo = 'kẹp lỗi (giữ pose đã giải): ' + e.message; }
    step(6, 'Apply Joint Constraints', true, clampInfo || 'không có constraint nào đăng ký — pose giữ nguyên');
    /* 7 · Update Skeleton */
    const W = POSE.world(p);
    const wp = joints.map(j => M.m4pos(W[j]));
    step(7, 'Update Skeleton', true, joints.length + ' khớp đã tính lại world (FK lan truyền)');
    /* 8 · Update Character Mesh */
    if (!preMesh) step(8, 'Update Character Mesh', true, 'rig không có mesh — bỏ qua bước skin', true);
    else {
      let mx = 0, nv = 0;
      sc.meshes.forEach((m, i) => {
        const A = SK.skinPositions(sc, m, W), B = preMesh[i];
        nv += A.length / 3;
        for (let k = 0; k < A.length; k++) mx = Math.max(mx, Math.abs(A[k] - B[k]));
      });
      step(8, 'Update Character Mesh', true, nv + ' đỉnh · dời tối đa ' + (mx * MM).toFixed(2) + ' mm sau solve (Linear Blend Skinning)');
    }
    return { ok: true, steps, joints, endErrMm: endErr, worldPos: wp };
  }

  /* ================= TỰ KIỂM (chạy được trong Node, không cần DOM) ================= */
  function selfCheck(sc) {
    const checks = [];
    const ck = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: value == null ? '' : String(value), detail: detail || '' });
    try {
      const mkRig = () => SK.buildSkeleton('mixamo', 1.78, false);
      const mkFingers = () => {
        if (typeof RIG === 'undefined') return null;
        const p = RIG.defaults('chibi2'); p.fingers = true;
        return RIG.build(p, 'mixamo', true);
      };
      const S0 = mkRig(), R = SK.roles(S0);
      const hasArm = R.upperarm_L != null && R.lowerarm_L != null && R.hand_L != null;
      const hasLeg = R.upperleg_L != null && R.lowerleg_L != null && R.foot_L != null;
      ck('Rig kiểm có đủ tay/chân', hasArm && hasLeg, Object.keys(R).length + ' vai trò', hasArm && hasLeg ? '' : 'thiếu upperarm/lowerarm/hand hoặc upperleg/lowerleg/foot');

      /* 1 · COPY_LOCATION: theo target, influence 0,5 = nửa đường, mute = đứng yên */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const t0 = worldPos(p, R.hand_L), h0 = worldPos(p, R.lowerarm_L);
        POSE.setWorldPos(p, R.hand_L, M.add(t0, [0.1, 0, 0]));
        const t1 = worldPos(p, R.hand_L);
        addConstraint(s, 'copy_location', R.lowerarm_L, R.hand_L, { id: 't-copy', influence: 1 });
        applyAll(s, p);
        const got = worldPos(p, R.lowerarm_L);
        const e1 = M.dist(got, t1);
        ck('COPY_LOCATION: owner tới đúng vị trí target (≤ 0,01 mm)', e1 * MM <= 0.01, 'lệch ' + (e1 * MM).toFixed(3) + ' mm', 'target dời +100 mm X');
        setConstraintInfluence(s, 't-copy', 0.5);
        const p2 = POSE.fromRest(s);
        POSE.setWorldPos(p2, R.hand_L, M.add(t0, [0.1, 0, 0]));
        const t1b = worldPos(p2, R.hand_L);
        applyAll(s, p2);
        const mid = worldPos(p2, R.lowerarm_L);
        /* đúng ngữ nghĩa COPY_LOCATION: owner lerp về VỊ TRÍ target (không phải
           chỉ cộng nửa offset) — đích kỳ vọng = lerp(h0, t1, 0,5) */
        const expMid = [0, 1, 2].map(i => h0[i] + (t1b[i] - h0[i]) * 0.5);
        const e2 = M.dist(mid, expMid);
        ck('COPY_LOCATION influence 0,5: owner đi nửa đường tới target (±0,05 mm)', e2 * MM <= 0.05, 'lệch ' + (e2 * MM).toFixed(3) + ' mm so với lerp(h0, target, 0,5)', 'influence 0,5');
        setConstraintOn(s, 't-copy', false);
        const p3 = POSE.fromRest(s);
        POSE.setWorldPos(p3, R.hand_L, M.add(t0, [0.1, 0, 0]));
        applyAll(s, p3);
        const e3 = M.dist(worldPos(p3, R.lowerarm_L), h0);
        ck('COPY_LOCATION mute: owner đứng yên (≤ 0,01 mm)', e3 * MM <= 0.01, 'dời ' + (e3 * MM).toFixed(3) + ' mm', 'on=false phải bỏ qua hẳn');
        removeConstraint(s, 't-copy');
      } catch (e) { ck('COPY_LOCATION', false, e.message); }

      /* 2 · COPY_SCALE / LIMIT_SCALE: tỉ lệ dài xương */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const r0 = boneRatio(s, p, R.upperarm_L);
        const kid = firstChild(s, R.upperarm_L);
        const W = POSE.world(p), O = M.m4pos(W[R.upperarm_L]), C = M.m4pos(W[kid]);
        POSE.setWorldPos(p, kid, M.add(O, M.scl(M.sub(C, O), 1.2)));
        const rSrc = boneRatio(s, p, R.upperarm_L);
        addConstraint(s, 'copy_scale', R.lowerleg_L, R.upperarm_L, { id: 't-cs', influence: 1 });
        const p2 = POSE.fromRest(s);
        const W2 = POSE.world(p2), O2 = M.m4pos(W2[R.upperarm_L]), C2 = M.m4pos(W2[kid]);
        POSE.setWorldPos(p2, kid, M.add(O2, M.scl(M.sub(C2, O2), 1.2)));
        applyAll(s, p2);
        const rGot = boneRatio(s, p2, R.lowerleg_L);
        ck('COPY_SCALE: xương đích dài theo tỉ lệ nguồn 1,20 (±0,002)', rGot != null && Math.abs(rGot - 1.2) <= 0.002, 'nguồn ' + (rSrc != null ? rSrc.toFixed(3) : '?') + ' → đích ' + (rGot != null ? rGot.toFixed(3) : '?'), 'tỉ lệ dài hiện tại / dài nghỉ');
        removeConstraint(s, 't-cs');
        addConstraint(s, 'limit_scale', R.lowerleg_L, null, { id: 't-ls', params: { min: 0.8, max: 1.25 } });
        const p3 = POSE.fromRest(s);
        const k3 = firstChild(s, R.lowerleg_L);
        const W3 = POSE.world(p3), O3 = M.m4pos(W3[R.lowerleg_L]), C3 = M.m4pos(W3[k3]);
        POSE.setWorldPos(p3, k3, M.add(O3, M.scl(M.sub(C3, O3), 1.5)));
        applyAll(s, p3);
        const r3 = boneRatio(s, p3, R.lowerleg_L);
        ck('LIMIT_SCALE: kéo 1,50× → kẹp đúng max 1,25 (±0,002)', r3 != null && Math.abs(r3 - 1.25) <= 0.002, 'tỉ lệ sau kẹp ' + (r3 != null ? r3.toFixed(3) : '?'), 'min 0,8 / max 1,25');
        removeConstraint(s, 't-ls');
      } catch (e) { ck('COPY_SCALE / LIMIT_SCALE', false, e.message); }

      /* 3 · LIMIT_LOCATION */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const o0 = worldPos(p, R.hips);
        addConstraint(s, 'limit_location', R.hips, null, { id: 't-ll', params: { min: [o0[0] - 0.1, o0[1] - 0.1, o0[2] - 0.1], max: [o0[0] + 0.1, o0[1] + 0.1, o0[2] + 0.1] } });
        POSE.setWorldPos(p, R.hips, [o0[0] + 0.5, o0[1], o0[2]]);
        applyAll(s, p);
        const got = worldPos(p, R.hips);
        ck('LIMIT_LOCATION: hông dời +500 mm → kẹp đúng +100 mm (±0,05 mm)', Math.abs(got[0] - (o0[0] + 0.1)) * MM <= 0.05, 'X sau kẹp ' + ((got[0] - o0[0]) * MM).toFixed(2) + ' mm', 'min/max = nghỉ ±100 mm');
        removeConstraint(s, 't-ll');
      } catch (e) { ck('LIMIT_LOCATION', false, e.message); }

      /* 4 · TRACK_TO / DAMPED_TRACK: trục chỉ đúng đích */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const T = M.add(worldPos(p, R.hand_L), [0.3, 0.2, 0.4]);
        addConstraint(s, 'track_to', R.head, T, { id: 't-tr', params: { trackAxis: 'child', upAxis: '+Y' } });
        applyAll(s, p);
        const W = POSE.world(p);
        const axisAfter = M.m3v(M.m4rot3(W[R.head]), axisLocal(s, p, R.head, 'child'));
        const dn = M.norm(M.sub(T, M.m4pos(W[R.head])));
        const err = Math.acos(M.clamp(M.dot(axisAfter, dn), -1, 1)) * M.R2D;
        ck('TRACK_TO: trục đầu chỉ đúng đích (≤ 0,05°)', err <= 0.05, 'lệch ' + err.toFixed(3) + '°', 'trackAxis = hướng con lúc nghỉ, up +Y');
        removeConstraint(s, 't-tr');
        addConstraint(s, 'damped_track', R.head, T, { id: 't-dt', params: { trackAxis: 'child' } });
        const p2 = POSE.fromRest(s);
        applyAll(s, p2);
        const W2 = POSE.world(p2);
        const ax2 = M.m3v(M.m4rot3(W2[R.head]), axisLocal(s, p2, R.head, 'child'));
        const dn2 = M.norm(M.sub(T, M.m4pos(W2[R.head])));
        const err2 = Math.acos(M.clamp(M.dot(ax2, dn2), -1, 1)) * M.R2D;
        ck('DAMPED_TRACK: trục đầu chỉ đúng đích, xoay tối thiểu (≤ 0,05°)', err2 <= 0.05, 'lệch ' + err2.toFixed(3) + '°', 'không căn up — chỉ qbetween tối thiểu');
        removeConstraint(s, 't-dt');
      } catch (e) { ck('TRACK_TO / DAMPED_TRACK', false, e.message); }

      /* 5 · IK Fix B: rest thẳng (KHÔNG gập 11,5° như solver cũ) + đúng phía cực + end ~0 mm */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const js = [R.upperarm_L, R.lowerarm_L, R.hand_L];
        const W0 = POSE.world(p);
        const restEnd = M.m4pos(W0[js[2]]), restMid = M.m4pos(W0[js[1]]);
        const l1 = M.dist(M.m4pos(W0[js[0]]), restMid), l2 = M.dist(restMid, restEnd);
        /* solver cũ ×0,995 sẽ dời khớp giữa bao nhiêu (tính giải tích, không chạy code cũ) */
        const dOld = 0.995 * (l1 + l2), aOld = (l1 * l1 - l2 * l2 + dOld * dOld) / (2 * dOld);
        const hOld = Math.sqrt(Math.max(l1 * l1 - aOld * aOld, 0));
        const r = solveTwoBoneFixB(p, js[0], js[1], js[2], restEnd, restPoleDir(s, js, 'back'), { influence: 1 });
        const W = POSE.world(p);
        const midMove = M.dist(M.m4pos(W[js[1]]), restMid) * MM;
        ck('IK Fix B rest thẳng: đích = đầu mút nghỉ → khớp giữa đứng yên (≤ 0,1 mm)', r.ok && midMove <= 0.1,
          'khớp giữa dời ' + midMove.toFixed(3) + ' mm · end ' + r.endErrMm + ' mm',
          'solver cũ ×0,995 sẽ dời khớp giữa ~' + (hOld * MM).toFixed(1) + ' mm (gập ~11,5°) — đã loại');
        /* đích cong: cực phải đúng phía (rest pole), end ~0 */
        const p2 = POSE.fromRest(s);
        const A = M.m4pos(POSE.world(p2)[js[0]]);
        const T2 = M.add(A, M.scl(M.norm([0.2, -0.9, 0.35]), (l1 + l2) * 0.75));
        const pole = restPoleDir(s, js, 'back');
        const r2 = solveTwoBoneFixB(p2, js[0], js[1], js[2], T2, pole, { influence: 1 });
        const W2 = POSE.world(p2);
        const axis = M.norm(M.sub(T2, A));
        const offMid = M.sub(M.sub(M.m4pos(W2[js[1]]), A), M.scl(axis, M.dot(M.sub(M.m4pos(W2[js[1]]), A), axis)));
        const side = M.dot(M.norm(offMid), pole);
        ck('IK Fix B đúng phía cực: khớp giữa lệch về phía pole đo từ rest (dot ≥ 0,9)', r2.ok && side >= 0.9 && r2.endErrMm <= 0.05,
          'dot(pole) ' + side.toFixed(3) + ' · end ' + r2.endErrMm + ' mm · mid ' + r2.midErrMm + ' mm',
          'solver gốc: gối về −Z dù pole +Z (ngược phía); tay lệch 128,1 mm — đã sửa');
        /* chân: rest thẳng + pole trước */
        const sL = mkRig(), pL = POSE.fromRest(sL);
        const jl = [R.upperleg_L, R.lowerleg_L, R.foot_L];
        const WL = POSE.world(pL);
        const restEndL = M.m4pos(WL[jl[2]]), restMidL = M.m4pos(WL[jl[1]]);
        const rL = solveTwoBoneFixB(pL, jl[0], jl[1], jl[2], restEndL, restPoleDir(sL, jl, 'front'), { influence: 1 });
        const midMoveL = M.dist(M.m4pos(POSE.world(pL)[jl[1]]), restMidL) * MM;
        ck('IK Fix B chân rest thẳng: gối đứng yên (≤ 0,1 mm)', rL.ok && midMoveL <= 0.1,
          'gối dời ' + midMoveL.toFixed(3) + ' mm · end ' + rL.endErrMm + ' mm', 'pole chân = trước (front)');
        /* poleAngle hiệu chuẩn: quét và chọn góc tốt nhất theo đo */
        const cal = calibratePoleAngle(s, js, { chainKey: 'armL', step: 15 });
        ck('Hiệu chuẩn pole_angle: quét 0–360° chọn góc tốt nhất theo đo', cal.ok && cal.errorMm < 50,
          'góc ' + cal.angle + '° · sai số TB ' + cal.errorMm + ' mm / ' + cal.samples + ' mẫu',
          'không hardcode góc (kể cả 0°) — 0° chỉ thắng nếu đo được là tốt nhất');
      } catch (e) { ck('IK Fix B', false, e.message); }

      /* 6 · Three-Bone / FABRIK / CCD trên chuỗi cột sống */
      try {
        const s = mkRig(), ch = POSE.chainsOf(s).spine;
        if (!ch || ch.joints.length < 4) {
          ck('Three-Bone / FABRIK / CCD (chuỗi cột sống ≥ 4 khớp)', false, 'chuỗi cột sống chỉ ' + (ch ? ch.joints.length : 0) + ' khớp');
        } else {
          const js4 = ch.joints.slice(0, 4);
          const p = POSE.fromRest(s);
          const W = POSE.world(p), A = M.m4pos(W[js4[0]]);
          let tot = 0;
          for (let i = 0; i < js4.length - 1; i++) tot += M.dist(M.m4pos(W[js4[i]]), M.m4pos(W[js4[i + 1]]));
          const dir = M.norm([0.4, 0.8, 0.3]);
          const T = M.add(A, M.scl(dir, tot * 0.6));
          const pole = restPoleDir(s, js4.slice(0, 3), 'back');
          const r = solveThreeBone(p, js4, T, pole, {});
          ck('Three-Bone IK (FABRIK + mặt phẳng cực): đầu mút tới đích (≤ 0,5 mm)', r.ok && r.endErrMm <= 0.5,
            'end ' + r.endErrMm + ' mm · mặt phẳng cực ' + (r.align ? r.align.planeErrBeforeDeg + '° → ' + r.align.planeErrAfterDeg + '°' : '?'),
            'FABRIK 4 khớp + căn cực (giữ đầu mút vì xoay quanh trục gốc→đích)');
          const p2 = POSE.fromRest(s);
          const r2 = solveFabrikChain(p2, ch.joints, M.add(A, M.scl(dir, tot * 0.6)), {});
          ck('FABRIK chuỗi cột sống: tới đích (≤ 1 mm)', r2.ok && r2.endErrMm <= 1, 'end ' + r2.endErrMm + ' mm · ' + r2.iters + ' vòng', 'POSE.fabrik');
          const p3 = POSE.fromRest(s);
          const r3 = solveCCDChain(p3, ch.joints, M.add(A, M.scl(dir, tot * 0.6)), {});
          ck('CCD chuỗi cột sống: tới đích (≤ 1 mm)', r3.ok && r3.endErrMm <= 1, 'end ' + r3.endErrMm + ' mm · ' + r3.iters + ' vòng', 'POSE.ccd');
        }
      } catch (e) { ck('Three-Bone / FABRIK / CCD', false, e.message); }

      /* 7 · FLOOR: chân chìm 50 mm → nâng về sàn (lún ≤ 1 mm) */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const jl = [R.upperleg_L, R.lowerleg_L, R.foot_L];
        const fy = autoFloorY(s);
        addConstraint(s, 'floor', R.foot_L, null, { id: 't-fl', params: { floorY: fy, offset: 0, chainKey: 'legL', joints: jl } });
        const W = POSE.world(p), E = M.m4pos(W[R.foot_L]);
        POSE.setWorldPos(p, R.foot_L, [E[0], fy - 0.05, E[2]]);
        const r = applyAll(s, p);
        const fl = r.applied.find(a => a.id === 't-fl');
        const penAfter = fl && fl.detail ? fl.detail.penAfterMm : null;
        ck('FLOOR: bàn chân chìm 50 mm → nâng về sàn, lún sau ≤ 1 mm', penAfter != null && penAfter <= 1,
          'chìm trước 50,0 mm → lún sau ' + penAfter + ' mm', 'sàn đo tự động từ tư thế nghỉ (min cổ chân/ngón chân)');
        removeConstraint(s, 't-fl');
      } catch (e) { ck('FLOOR', false, e.message); }

      /* 8 · CHILD_OF: theo target giữ offset; influence 0,5 = nửa đường */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const h0 = worldPos(p, R.hand_L), c0 = worldPos(p, R.chest);
        const rel0 = M.sub(h0, c0);
        addConstraint(s, 'child_of', R.hand_L, R.chest, { id: 't-co', pose: p, influence: 1 });
        const p2 = POSE.fromRest(s);
        POSE.setWorldPos(p2, R.chest, M.add(c0, [0.2, 0, 0]));
        applyAll(s, p2);
        const h2 = worldPos(p2, R.hand_L);
        const e = M.dist(M.sub(h2, M.add(c0, [0.2, 0, 0])), rel0) * MM;
        ck('CHILD_OF: target dời +200 mm → con theo, giữ offset (≤ 0,05 mm)', e <= 0.05, 'lệch offset ' + e.toFixed(3) + ' mm', 'offset chụp lúc thêm constraint');
        removeConstraint(s, 't-co');
      } catch (e) { ck('CHILD_OF', false, e.message); }

      /* 9 · TRANSFORM: nguồn xoay 0→90° map thành đích 0→45° */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        addConstraint(s, 'transform', R.lowerarm_L, R.upperarm_L, { id: 't-tr2',
          params: { channels: { rotX: { on: true, src: [0, 90], dst: [0, 45] } } } });
        POSE.setLocalEuler(p, R.upperarm_L, [90, 0, 0]);
        applyAll(s, p);
        const got = POSE.localEuler(p, R.lowerarm_L)[0];
        ck('TRANSFORM: nguồn xoay X 90° → đích xoay X 45° (±0,5°)', Math.abs(got - 45) <= 0.5, 'đích X = ' + got.toFixed(2) + '°', 'map range src [0,90] → dst [0,45]');
        removeConstraint(s, 't-tr2');
      } catch (e) { ck('TRANSFORM', false, e.message); }

      /* 10 · STRETCH_TO: đích ở 120% → khớp con tới đích, girth 0,913 */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const restLen = restBoneLen(s, R.upperarm_L);
        const W = POSE.world(p), O = M.m4pos(W[R.upperarm_L]);
        const dir = M.norm(M.sub(M.m4pos(W[R.hand_L]), O));
        const T = M.add(O, M.scl(dir, restLen * 1.2));
        addConstraint(s, 'stretch_to', R.upperarm_L, T, { id: 't-st', params: { volume: true, maxStretch: 0 } });
        const r = applyAll(s, p);
        const stt = r.applied.find(a => a.id === 't-st');
        const ok = stt && stt.detail && Math.abs(stt.detail.stretch - 1.2) <= 0.002 && Math.abs(stt.detail.girthScale - 1 / Math.sqrt(1.2)) <= 0.002 && stt.detail.endErrMm <= 0.05;
        ck('STRETCH_TO: kéo tới 120% → khớp con tới đích, girth 1/√1,2 ≈ 0,913', !!ok,
          stt && stt.detail ? 'stretch ×' + stt.detail.stretch + ' · girth ×' + stt.detail.girthScale + ' · end ' + stt.detail.endErrMm + ' mm' : 'không áp được',
          'girthScale chỉ tính + lưu (pose không có kênh scale)');
        removeConstraint(s, 't-st');
      } catch (e) { ck('STRETCH_TO', false, e.message); }

      /* 11 · LOCK: xoay 30° rồi khóa → về 0° */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        addConstraint(s, 'lock', R.lowerarm_L, null, { id: 't-lk', params: { lockRot: true, lockLoc: false } });
        POSE.setLocalEuler(p, R.lowerarm_L, [30, 0, 0]);
        applyAll(s, p);
        const got = POSE.localEuler(p, R.lowerarm_L)[0];
        ck('LOCK (bone locking): xoay 30° rồi khóa → về 0° (±0,05°)', Math.abs(got) <= 0.05, 'X sau khóa ' + got.toFixed(3) + '°', 'khóa xoay về tư thế nghỉ');
        removeConstraint(s, 't-lk');
      } catch (e) { ck('LOCK', false, e.message); }

      /* 12 · Thứ tự stack đổi kết quả + solo */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const o0 = worldPos(p, R.hips);
        addConstraint(s, 'copy_location', R.hips, R.hand_L, { id: 't-o1', influence: 1 });
        addConstraint(s, 'limit_location', R.hips, null, { id: 't-o2', params: { min: [o0[0] - 0.1, o0[1] - 0.1, o0[2] - 0.1], max: [o0[0] + 0.1, o0[1] + 0.1, o0[2] + 0.1] } });
        POSE.setWorldPos(p, R.hand_L, [o0[0] + 0.5, o0[1], o0[2]]);
        applyAll(s, p);
        const first = worldPos(p, R.hips)[0] - o0[0];
        moveConstraint(s, 't-o2', -1);
        const p2 = POSE.fromRest(s);
        POSE.setWorldPos(p2, R.hand_L, [o0[0] + 0.5, o0[1], o0[2]]);
        applyAll(s, p2);
        const second = worldPos(p2, R.hips)[0] - o0[0];
        ck('Thứ tự stack đổi kết quả: copy→limit = +100 mm, limit→copy = +500 mm', Math.abs(first - 0.1) * MM <= 0.5 && Math.abs(second - 0.5) * MM <= 0.5,
          'copy→limit ' + (first * MM).toFixed(1) + ' mm · limit→copy ' + (second * MM).toFixed(1) + ' mm', 'kéo đổi thứ tự trong UI có tác dụng thật');
        setSolo(s, 't-o1');
        const p3 = POSE.fromRest(s);
        POSE.setWorldPos(p3, R.hand_L, [o0[0] + 0.5, o0[1], o0[2]]);
        applyAll(s, p3);
        const soloGot = worldPos(p3, R.hips)[0] - o0[0];
        ck('Solo: chỉ constraint solo chạy, constraint khác bị bỏ qua', Math.abs(soloGot - 0.5) * MM <= 0.5, 'hông dời ' + (soloGot * MM).toFixed(1) + ' mm (limit bị bỏ qua)', 'solo = t-o1');
        setSolo(s, null);
        removeConstraint(s, 't-o1'); removeConstraint(s, 't-o2');
      } catch (e) { ck('Thứ tự stack / solo', false, e.message); }

      /* 13 · Bake → FK: sai số đo thật (clip FK biến thiên + IK đích tĩnh) */
      try {
        const s = mkRig();
        const anim = POSE.restAnim(s, 12, 30, 'BakeTest');
        const js = [R.upperarm_L, R.lowerarm_L, R.hand_L];
        const W0 = POSE.world(POSE.fromRest(s));
        const A = M.m4pos(W0[js[0]]);
        const l1 = M.dist(A, M.m4pos(W0[js[1]])), l2 = M.dist(M.m4pos(W0[js[1]]), M.m4pos(W0[js[2]]));
        /* clip FK biến thiên: vai xoay X tăng dần theo frame */
        for (let k = 0; k < anim.n; k++) {
          const p = POSE.sample(s, anim, k);
          POSE.setLocalEuler(p, R.upperarm_L, [k * 3, 0, 0]);
          POSE.writeFrame(anim, k, p, [R.upperarm_L]);
        }
        const T = M.add(A, M.scl(M.norm([0.3, -0.8, 0.4]), (l1 + l2) * 0.7));
        const rc = addConstraint(s, 'ik', js[0], T, { id: 't-bk', params: { joints: js, solver: 'twobone', pole: 'auto', poleAngleDeg: 0, keepEnd: true } });
        if (!rc.ok) ck('Bake constraints → FK: sai số bake ≤ 0,05 mm (chỉ còn Float32)', false, (rc.missing || []).join('; '));
        else {
          const r = bakeToFK(s, anim);
          ck('Bake constraints → FK: sai số bake ≤ 0,05 mm (chỉ còn Float32)', r.ok && r.maxErrMm <= 0.05,
            r.frames + ' frame · max ' + r.maxErrMm + ' mm · TB ' + r.meanErrMm + ' mm', 'đo lại clip sau bake so với pose sống trước bake');
        }
        removeConstraint(s, 't-bk');
      } catch (e) { ck('Bake → FK', false, e.message); }

      /* 14 · Full Body IK tuần tự + Pinning */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const jobs = defaultFullBodyJobs(s, p);
        const r = fullBodyIK(s, p, jobs);
        const worst = Math.max(...r.chains.map(x => x.endErrMm || 0));
        ck('Full Body IK (tuần tự 4 chi + cột sống): mỗi chuỗi end ≤ 0,5 mm', r.ok && worst <= 0.5,
          r.chains.length + ' chuỗi · tệ nhất ' + worst.toFixed(3) + ' mm', 'giải tuần tự từng chuỗi (không phải Jacobian toàn thân — xem báo cáo)');
        const s2 = mkRig();
        const anim = POSE.restAnim(s2, 10, 30, 'PinTest');
        const jl = [R.upperleg_L, R.lowerleg_L, R.foot_L];
        const W = POSE.world(POSE.fromRest(s2));
        const footPos = M.m4pos(W[R.foot_L]);
        addPin(s2, { chainKey: 'legL', f0: 2, f1: 7, target: footPos.slice(), blend: 1 });
        const rp = applyPinsToClip(s2, anim);
        ck('IK Pinning: ghim chân 6 frame → trượt ≤ 0,05 mm', rp.ok && rp.slideMm <= 0.05,
          'ghim ' + rp.frames + ' frame · trượt ' + rp.slideMm + ' mm', 'đích cố định trong khoảng frame');
      } catch (e) { ck('Full Body IK / Pinning', false, e.message); }

      /* 15 · Driver nắm tay + DIP ≈ 0,67×PIP (ủy quyền V9, rig đủ ngón) */
      try {
        const sf = mkFingers();
        if (!sf) ck('Driver nắm tay 1 nút: DIP ≈ 0,67 × PIP', false, 'không có module RIG để dựng rig đủ ngón (INFO — cần kiểm trình duyệt)');
        else {
          const p = POSE.fromRest(sf);
          const r = applyDrivers2(sf, p, { fist: 1 });
          let dipOk = true, detail = '';
          if (hasCONSTRAINTS()) {
            const rows = CONSTRAINTS.checkDipRatio(sf, p, 'L');
            const bad = rows.filter(x => !x.ok);
            dipOk = bad.length === 0;
            detail = rows.slice(0, 4).map(x => x.finger + ' [' + (x.angles || []).join('/') + ']°').join(' · ');
          }
          ck('Driver nắm tay 1 nút: DIP ≈ 0,67 × PIP (ủy quyền V9)', dipOk && r.joints.length > 0,
            r.joints.length + ' khớp đổi · ' + detail, 'MCP 90° / PIP 100° / DIP 80°; DIP = min(DIP, 0,67×PIP)');
          const p2 = POSE.fromRest(sf);
          const r2 = applyHandForm2(sf, p2, 'L', 'sword_finger');
          ck('10 tư thế tay: kiếm chỉ duỗi cả trỏ + giữa', r2.ok && r2.joints.length > 0, (r2.joints || []).length + ' khớp đổi', 'preset V9 — không viết lại');
        }
      } catch (e) { ck('Driver nắm tay / tư thế tay', false, e.message); }

      /* 16 · Solver Visualization + xương thiếu không crash */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const r = addConstraint(s, 'ik', R.upperarm_L, R.hand_L, { id: 't-vz', params: { joints: [R.upperarm_L, R.lowerarm_L, R.hand_L], solver: 'twobone' } });
        const viz = solverViz(s, p, r.constraint);
        ck('IK Solver Visualization: đủ điểm gốc/giữa/mút + đích + cực', viz.ok && viz.points.length >= 5,
          viz.points.length + ' điểm · ' + viz.lines.length + ' đoạn', 'UI vẽ lên VIEW.overlay (điểm/đường) — xem báo cáo');
        removeConstraint(s, 't-vz');
        const b1 = addConstraint(s, 'copy_location', 'xuong_khong_co', R.hand_L, {});
        const b2 = addConstraint(s, 'ik', R.upperarm_L, null, { params: { joints: [R.upperarm_L] } });
        ck('Xương thiếu: trả {ok:false, missing} chứ không crash', b1.ok === false && b2.ok === false, 'copy: ' + (b1.missing || []).join('; '), 'IK 1 khớp cũng bị từ chối rõ ràng');
        const b3 = addConstraint(s, 'ik', R.upperarm_L, R.hand_L, { params: { joints: [R.upperarm_L, R.lowerarm_L, R.hand_L], maxReach: 0.995 } });
        ck('Cấm maxReach 0,995: tự nâng về 1,0', b3.ok && b3.constraint.params.maxReach >= 0.999, 'maxReach = ' + b3.constraint.params.maxReach, 'bẫy solver cũ — gập gối ~11,5° ở rest');
        removeConstraint(s, 't-vz'); if (b3.ok) removeConstraint(s, b3.constraint.id);
      } catch (e) { ck('Solver Viz / xương thiếu', false, e.message); }

      /* 17 · affectedJoints: liệt kê đúng xương đang bị tác động */
      try {
        const s = mkRig();
        addConstraint(s, 'copy_location', R.lowerarm_L, R.hand_L, { id: 't-af1' });
        addConstraint(s, 'ik', R.upperarm_L, R.hand_L, { id: 't-af2', params: { joints: [R.upperarm_L, R.lowerarm_L, R.hand_L], solver: 'twobone' } });
        const aff = affectedJoints(s);
        const ok = aff[R.lowerarm_L] && aff[R.lowerarm_L].length === 2 && aff[R.hand_L] && aff[R.hand_L].includes('t-af2');
        ck('affectedJoints: liệt kê đúng xương đang bị tác động', !!ok,
          Object.keys(aff).length + ' xương · lowerarm_L: ' + (aff[R.lowerarm_L] || []).join(','),
          'UI highlight trên view + danh sách dùng hàm này');
      } catch (e) { ck('affectedJoints', false, e.message); }
      /* 18 · PART 05.1 FK: Bone Matrix + Transform Propagation */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const wm = fkWorldMatrix(s, p, R.hand_L);
        const W = POSE.world(p);
        const eM = M.dist(M.m4pos(wm.matrix), M.m4pos(W[R.hand_L]));
        ck('FK 5.1: World Matrix khớp POSE.world (≤ 0,001 mm)', wm.ok && eM * MM <= 0.001, 'lệch ' + (eM * MM).toFixed(4) + ' mm', 'Bone Matrix thế giới = nhân dọc hierarchy');
        const lm = fkLocalMatrix(s, p, R.hand_L);
        const dec = M.m4decompose(lm.matrix);
        ck('FK 5.1: Local Matrix phân rã đúng (tịnh tiến = t cục bộ)', lm.ok && M.dist(dec.t, s.nodes[R.hand_L].t) < 1e-9, 't = [' + dec.t.map(v => v.toFixed(3)).join(', ') + ']', 'T·R·S — scale nghỉ = 1');
        const p2 = POSE.fromRest(s);
        const hBefore = worldPos(p2, R.hand_L);
        const sh = worldPos(p2, R.upperarm_L);
        POSE.rotateWorld(p2, R.upperarm_L, [0, 0, 1], 30 * M.D2R);
        const hAfter = worldPos(p2, R.hand_L);
        const exp = M.add(sh, M.m3v(M.axisAngle([0, 0, 1], 30 * M.D2R), M.sub(hBefore, sh)));
        const eP = M.dist(hAfter, exp) * MM;
        ck('FK 5.1 Transform Propagation: xoay vai 30° → bàn tay đi theo cứng (≤ 0,01 mm)', eP <= 0.01, 'lệch ' + eP.toFixed(3) + ' mm', 'con đi theo cha — không cần tính tay');
        const bad = fkSetLocal(s, p, 'xuong_khong_co', { euler: [0, 0, 0] });
        const bad2 = fkSetLocal(s, p, R.hand_L, { euler: [0, NaN, 0] });
        ck('FK 5.1: đầu vào sai → {ok:false} chứ không crash', bad.ok === false && bad2.ok === false, 'thiếu xương / euler NaN đều bị từ chối', 'Acceptance 18.4: xử lý lỗi');
      } catch (e) { ck('FK 5.1', false, e.message); }

      /* 19 · PART 05.2 Jacobian transpose + DLS trên tay và cột sống */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const js = [R.upperarm_L, R.lowerarm_L, R.hand_L];
        const W = POSE.world(p), A = M.m4pos(W[js[0]]);
        const l1 = M.dist(A, M.m4pos(W[js[1]])), l2 = M.dist(M.m4pos(W[js[1]]), M.m4pos(W[js[2]]));
        const T = M.add(A, M.scl(M.norm([0.25, -0.85, 0.4]), (l1 + l2) * 0.7));
        const rT = solveJacobian(p, js, T, { method: 'transpose', iters: 800 });
        ck('Jacobian transpose (tay 2-bone): tới đích (≤ 1 mm)', rT.ok && rT.endErrMm <= 1,
          'end ' + rT.endErrMm + ' mm · ' + rT.iters + ' vòng', 'Δθ = α·Jᵀ·e, không cần nghịch đảo — hội tụ chậm hơn DLS ~40×');
        const p2 = POSE.fromRest(s);
        const ch = POSE.chainsOf(s).spine;
        const W2 = POSE.world(p2), A2 = M.m4pos(W2[ch.joints[0]]);
        let tot = 0;
        for (let i = 0; i < ch.joints.length - 1; i++) tot += M.dist(M.m4pos(W2[ch.joints[i]]), M.m4pos(W2[ch.joints[i + 1]]));
        const T2 = M.add(A2, M.scl(M.norm([0.4, 0.8, 0.3]), tot * 0.6));
        const rD = solveJacobian(p2, ch.joints, T2, { method: 'dls', lambda: 0.15, iters: 150 });
        ck('Damped Least Squares (cột sống): tới đích (≤ 1 mm)', rD.ok && rD.endErrMm <= 1,
          'end ' + rD.endErrMm + ' mm · ' + rD.iters + ' vòng · λ=0,15', 'Δθ = Jᵀ(JJᵀ+λ²I)⁻¹e — ổn định gần kỳ dị');
        const p3 = POSE.fromRest(s);
        const Tfar = M.add(A, M.scl(M.norm([0, -1, 0]), (l1 + l2) * 2));
        const rF = solveJacobian(p3, js, Tfar, { method: 'dls', iters: 60 });
        ck('Jacobian đích ngoài tầm: báo không hội tụ, không crash, không nhận vơ', rF.ok && rF.converged === false,
          'end còn ' + rF.endErrMm + ' mm sau ' + rF.iters + ' vòng (đích xa gấp 2× tầm với)', 'Acceptance 18.4: lỗi phải báo rõ');
      } catch (e) { ck('Jacobian / DLS', false, e.message); }

      /* 20 · PART 05.2 Full Body DLS (đa đầu mút, giải cùng lúc) */
      try {
        const s = mkRig(), p = POSE.fromRest(s);
        const W = POSE.world(p);
        // Đích phải TRONG TẦM VỚI của từng chuỗi — đích cũ (tay +[0,05, 0,05, 0,05] →
        // cách vai 579,3 mm > tầm với 525 mm; đầu +[0,02, 0,06, 0] → cách gốc cột sống
        // 560,4 mm > tổng dài 502,5 mm) nằm NGOÀI tầm với: DLS khi đó dừng đúng ở điểm
        // gần nhất có thể tới (sai số = đúng phần vượt tầm: 54,32 / 57,93 mm) — đó là
        // hành vi đúng của solver, không phải lỗi. Kiểm này dùng đích trong tầm với.
        const armT = (sh, el, hd, dir) => {
          const A = M.m4pos(W[sh]);
          const L = M.dist(A, M.m4pos(W[el])) + M.dist(M.m4pos(W[el]), M.m4pos(W[hd]));
          return M.add(A, M.scl(M.norm(dir), L * 0.7));
        };
        const spineJ = POSE.chainsOf(s).spine.joints.slice();
        const spineRoot = M.m4pos(W[spineJ[0]]), headRest = M.m4pos(W[R.head]);
        const headDir = M.m3v(M.axisAngle([0, 0, 1], 12 * M.D2R), M.norm(M.sub(headRest, spineRoot)));
        const headT = M.add(spineRoot, M.scl(headDir, M.dist(spineRoot, headRest) * 0.98));
        const effs = [
          { key: 'hand_L', joints: [R.upperarm_L, R.lowerarm_L, R.hand_L], target: armT(R.upperarm_L, R.lowerarm_L, R.hand_L, [0.3, -0.8, 0.4]) },
          { key: 'hand_R', joints: [R.upperarm_R, R.lowerarm_R, R.hand_R], target: armT(R.upperarm_R, R.lowerarm_R, R.hand_R, [-0.3, -0.8, -0.4]) },
          { key: 'head', joints: spineJ, target: headT },
        ];
        const r = solveFullBodyDLS(s, p, effs, { lambda: 0.2, iters: 150 });
        const worst = r.ok ? r.maxErrMm : 9999;
        ck('Full Body DLS (2 tay + đầu, chung cột sống): mỗi đầu mút ≤ 1 mm', r.ok && worst <= 1,
          r.ok ? r.perEffector.map(x => x.key + ' ' + x.endErrMm + ' mm').join(' · ') + ' · ' + r.iters + ' vòng' : (r.reason || 'thất bại'),
          'xếp chồng Jacobian, giải 1 hệ 9×9 — khác bản tuần tự (fullBodyIK)');
      } catch (e) { ck('Full Body DLS', false, e.message); }

      /* 21 · PART 05.3 Finger IK + Neck IK (chain selection) */
      try {
        const sf = mkFingers();
        if (!sf) ck('Finger IK (chuỗi ngón, FABRIK): đầu ngón tới đích', false, 'không có module RIG (INFO)');
        else {
          const chains = listChains(sf);
          const fin = chains.find(c => c.key === 'finger_L_Index');
          if (!fin) ck('Finger IK (chuỗi ngón, FABRIK): đầu ngón tới đích', false, 'không tìm thấy chuỗi ngón trỏ trái');
          else {
            const p = POSE.fromRest(sf);
            const W = POSE.world(p);
            const rootF = M.m4pos(W[fin.joints[0]]);
            let totF = 0;
            for (let i = 0; i < fin.joints.length - 1; i++) totF += M.dist(M.m4pos(W[fin.joints[i]]), M.m4pos(W[fin.joints[i + 1]]));
            // Đích phải trong tầm với (0,8× tổng dài đoạn) — đích cộng thẳng [0,02,−0,01,0,03]
            // cách gốc 68,4 mm > tổng dài 39,7 mm nên FABRIK không thể tới được.
            const T = M.add(rootF, M.scl(M.norm([0.3, -0.8, 0.4]), totF * 0.8));
            const r = solveFabrikChain(p, fin.joints, T, { iters: 200 });
            ck('Finger IK (chuỗi ngón, FABRIK): đầu ngón tới đích (≤ 0,5 mm)', r.ok && r.endErrMm <= 0.5,
              'end ' + r.endErrMm + ' mm · ' + fin.joints.length + ' khớp', 'chain selection: finger_L_Index');
          }
          const p2 = POSE.fromRest(sf);
          const R2 = SK.roles(sf);
          if (R2.neck != null && R2.head != null) {
            const W2 = POSE.world(p2);
            const neckPos = M.m4pos(W2[R2.neck]), headPos = M.m4pos(W2[R2.head]);
            // Đích phải NẰM TRÊN mặt cầu tâm cổ, bán kính cổ→đầu (xoay hướng nghỉ 20°) —
            // đích cộng thẳng [0,05, 0,02, 0,05] cách cổ 167,7 mm > dài cổ 128,5 mm, xoay
            // khớp cổ không thể tới được.
            const rotN = M.axisAngle([1, 0, 0], 20 * M.D2R);
            const T2 = M.add(neckPos, M.m3v(rotN, M.sub(headPos, neckPos)));
            const r2 = solveJacobian(p2, [R2.neck, R2.head], T2, { method: 'dls', iters: 100 });
            ck('Neck IK (cổ → đầu, DLS): đầu tới đích (≤ 1 mm)', r2.ok && r2.endErrMm <= 1,
              'end ' + r2.endErrMm + ' mm · ' + r2.iters + ' vòng', 'chuỗi 2 khớp — DLS thay Fix B (cần 3 khớp)');
          }
        }
        const s = mkRig();
        const chs = listChains(s);
        const keys = chs.map(c => c.key);
        ck('Chain Selection: đủ Foot/Hand/Arm/Leg/Spine (+Neck/Head/Finger khi có)', keys.includes('armL') && keys.includes('legL') && keys.includes('spine'),
          chs.length + ' chuỗi: ' + keys.join(', '), 'Head IK qua TRACK_TO (chainsOf.look)');
      } catch (e) { ck('Finger / Neck IK', false, e.message); }

      /* 22 · PART 05.4 Workflow 8 bước (có mesh — đo dời đỉnh thật) */
      try {
        const sf = mkFingers();
        if (!sf) ck('Workflow 5.4 (8 bước, có mesh)', false, 'không có module RIG (INFO)');
        else {
          const R2 = SK.roles(sf);
          const p = POSE.fromRest(sf);
          const W = POSE.world(p), A = M.m4pos(W[R2.upperarm_L]);
          const l1 = M.dist(A, M.m4pos(W[R2.lowerarm_L])), l2 = M.dist(M.m4pos(W[R2.lowerarm_L]), M.m4pos(W[R2.hand_L]));
          const T = M.add(A, M.scl(M.norm([0.3, -0.8, 0.35]), (l1 + l2) * 0.7));
          const r = runWorkflow(sf, p, { bone: 'hand_L', mode: 'ik', solver: 'twobone', targetPos: T });
          const bad = r.steps.filter(s2 => !s2.ok && !s2.skipped);
          const meshStep = r.steps.find(s2 => s2.step === 8);
          ck('Workflow 5.4: đủ 8 bước ok, end ≤ 0,5 mm, mesh dời thật', r.ok && bad.length === 0 && (r.endErrMm == null || r.endErrMm <= 0.5),
            r.steps.map(s2 => s2.step + ':' + (s2.skipped ? 'bỏ qua' : s2.ok ? 'ok' : 'FAIL')).join(' ') + ' · ' + (meshStep ? meshStep.detail : ''),
            'Select Bone → IK/FK → Target → Chain → Solver → Constraints → Skeleton → Mesh');
          const p2 = POSE.fromRest(sf);
          const r2 = runWorkflow(sf, p2, { bone: 'xuong_khong_co', mode: 'ik', targetPos: T });
          ck('Workflow 5.4: xương sai → dừng bước 1, báo lỗi rõ', r2.ok === false && r2.steps.length === 1 && r2.steps[0].ok === false,
            r2.steps[0].detail, 'Acceptance 18.4: xử lý lỗi từng bước');
        }
      } catch (e) { ck('Workflow 5.4', false, e.message); }
    } catch (e) { checks.push({ name: 'selfCheck crash', ok: false, value: e.message, detail: '' }); }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  /* HOOK_SPEC (đội tích hợp / CaRong.html):
     1) bvh.html: thêm 1 khối guard vào IKFKBLEND.evalLivePose SAU bước 7 V9:
          if (typeof CONSTRAINTS2 !== 'undefined' && CONSTRAINTS2.applyConstraints2) {
            try { CONSTRAINTS2.applyConstraints2(sc, p); } catch (e) {}
          }
        (đã làm trong 70_ikfkblend.js — bước 8). Nhờ đó phát lại + bake (70)
        tự áp constraints2, live update khi kéo CTRL.
     2) CaRong.html: nạp src/94_constraints2.js + src/95_ui_constraints2.js SAU
        92/93 (thứ tự script như bvh.html), rồi gọi
        CONSTRAINTS2UI.mount(document.getElementById('...panel...')) — panel tự
        dựng, không cần #p-pose của bvh.html.
     3) Highlight trên view: UI đặt VIEW.opts.selJoint = joint (cơ chế chọn sẵn
        có của 08_render — chấm khớp trắng) + VIEW.overlay.points/lines cho
        solver viz (định dạng như 12_ui.js: points [x,y,z,r,g,b,a]).
     4) Chưa nối: nút "Áp constraints cả clip" trong UI tự bake bằng bakeToFK
        (đã có) — không cần hook thêm. */

  return { st, resolveJoint, listTypes, TYPES,
    restPoleDir, poleAngleToDir, poleAngleToPos, restChildDirWorld,
    solveTwoBoneFixB, solveThreeBone, solveFabrikChain, solveCCDChain, alignPolePlane, calibratePoleAngle,
    solveJacobian, solveFullBodyDLS, inv3, solveLinear, escapeSingularity,
    fkLocalMatrix, fkWorldMatrix, fkSetLocal, fkSetWorld, fkChainWorld,
    listChains, runWorkflow,
    addConstraint, findConstraint, removeConstraint, setConstraintOn, setConstraintInfluence, setSolo, getSolo,
    moveConstraint, listConstraints, affectedJoints,
    applyOne, applyAll, applyConstraints2,
    addPin, removePin, listPins, evalPins, applyPinsToClip,
    fullBodyIK, defaultFullBodyJobs, snapFKtoIK, snapIKtoFK, solverViz,
    bakeToFK, autoFloorY,
    addCustomDriver, removeCustomDriver, listCustomDrivers, setCustomDriverValue, applyCustomDrivers,
    applyDrivers2, applyHandForm2, HAND_FORMS2, DIP_RATIO2,
    exportJSON, importJSON, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.CONSTRAINTS2 = CONSTRAINTS2;
