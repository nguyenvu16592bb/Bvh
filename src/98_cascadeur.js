"use strict";
/* ===================================================================================
   98_cascadeur.js — CHẾ ĐỘ CASCADEUR cho CaRông.html ("CASCADEUR AI PRO STUDIO")
   Module lõi (logic thuần, không chạm DOM — UI ở 100_ui_cascadeur.js):
   - Part 07 PHYSICS (làm chắc TRƯỚC, theo Part 20 #10–13): COM đúng công thức
     COM = Σ(mᵢ·pᵢ)/Σmᵢ (§7.1), Balance Solver (§7.2: Standing/Walking/Running/
     Jumping/Falling/Landing, Support Polygon, COM Projection, Balance Margin,
     Dynamic Stability), Momentum Analyzer (§7.3), Physics Correction (§7.4:
     phát hiện đúng 8 loại lỗi), Physics Visualization (§7.5: dữ liệu vẽ COM/
     trail/vector/tiếp xúc/polygon/trajectory — đội tích hợp vẽ qua VIEW.overlay).
   - Part 06 AI AUTO POSE (sau physics): Pose Pipeline đủ các khâu trong plan
     (Input → Understand Intent → Generate → Map To Skeleton → Solve IK →
     Validate Joint Limits → Analyze Balance → Correct → Preview → Save),
     Pose Library 12 tư thế, Text-to-Pose bằng BẢNG prompt→tư thế (procedural,
     KHÔNG phải AI — ghi rõ), Image/Video-to-Pose chỉ qua MediaPipe thật.
   - Part 10 AI MOTION: Text To Motion bằng procedural theo bảng key-pose +
     physics (ghi rõ PROCEDURAL); AI Provider tách adapter độc lập
     (CASCADEUR.AIProvider) — chưa có key thì báo "chưa hỗ trợ / chưa kết nối",
     KHÔNG giả lập AI, không gọi API nào.
   - §14 RETARGETING: retarget v2 (delta-from-rest + limb-length-aware,
     parent-before-child; công thức rest⁻¹ @ src_world CẤM dùng — xem
     bvh_to_fbx_mocap.py:116-126: q_local = q_parent_world⁻¹ · q_world rồi
     trừ rest q_rest⁻¹ · q_local; port three.js thêm ParRestW⁻¹).
   - §8 IK: solver Fix B (studio.html solveTwoBoneIK: maxLen ×1.0 (gốc ×0.995
     gập gối ~11,5° ở rest); upperDir xoay +angle0 (gốc −angle0 lật khớp giữa
     ngược pole); mid quat tính từ hướng ống chân đích shinDir (gốc xoay quanh
     trục X local cố định → lệch đầu mút 128 mm). POSE.twoBone của trang dùng
     hình học K tương đương — module này cài solver Fix B độc lập + ĐO đối
     chiếu cả hai, số nào thắng thì dùng số đó.
   - §12 Secondary motion (lag + spring), §9 Timeline/Player logic (tách khỏi
     viewport), key-pose → clip (crossfade, loop 0,0 mm đo được).
   Trạng thái theo scene: sc.cascadeur = { poles, player, aiProvider, ... }.
   Đơn vị: mét cho vị trí, độ cho góc, mm cho sai số hiển thị.
   Mọi clip sinh ra đều mang anim.meta.procedural = true — CẤM ghi là mocap.
   =================================================================================== */
const CASCADEUR = (() => {
  const has = n => typeof window !== 'undefined' ? !!window[n] : (typeof globalThis !== 'undefined' && !!globalThis[n]);
  const getG = n => (typeof window !== 'undefined' && window[n]) || (typeof globalThis !== 'undefined' ? globalThis[n] : undefined);
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasSOLVE = () => typeof SOLVE !== 'undefined';
  const hasFOOTLOCK = () => typeof FOOTLOCK !== 'undefined';
  const hasIKPOLE = () => typeof IKPOLE !== 'undefined';
  const MM = 1000, mm = v => +(v * MM).toFixed(1), GRAV = 9.81;
  const D2R = M.D2R, R2D = M.R2D;
  const clamp = M.clamp;

  /* ---------------- tham số mặc định (mọi hiệu ứng đều chỉnh + đo được) ---------------- */
  const PARAMS = {
    retargetMode: 'py',        // 'py' (port bvh_to_fbx_mocap.py, mặc định) | 'local' (giữ góc khớp)
    moveRoot: true,            // chuyển root motion (hips × hipScale)
    contactPreserve: true,     // giữ tiếp xúc chân/tay sau retarget (foot-lock + FLOOR)
    floorOn: true,
    balanceMaxShiftMm: 150,    // hip-shift tối đa khi sửa thăng bằng
    balanceMarginWarnMm: 0,    // margin < 0 = mất thăng bằng (đứng 2 chân)
    slideWarnMm: 20,           // trượt chân / frame khi tiếp xúc (mm)
    slideRunWarnMm: 0.02,      // trượt / chiều cao (tỉ lệ, như SOLVE.quality)
    popWarnDeg: 20,            // nhảy góc 1 frame (°) = pop
    spinWarnDegS: 1200,        // tốc độ xoay (°/s) = xoay đột ngột
    floatMinMm: 30,            // chân cao hơn sàn mà không bay = lơ lửng
    floatMinFrames: 5,
    secondaryLagFrames: 3,     // secondary motion: trễ (frame)
    secondaryAmp: 0.6,         // biên độ theo (0..1)
    secondarySmoothSigma: 1.0, // làm mượt secondary (σ frame)
    loopBlendSec: 0.25,        // pha nối vòng lặp (giây)
    handTransitionFrames: 5,   // tay đổi hình trong đòn: 3–8 frame
    ikMaxReach: 1.0,           // Fix B (1): maxLen ×1.0 — KHÔNG ×0.995
  };
  const params = () => JSON.parse(JSON.stringify(PARAMS));
  function setParam(k, v) { if (!(k in PARAMS)) return { ok: false, missing: ['không có tham số: ' + k] }; PARAMS[k] = v; return { ok: true, key: k, value: v }; }

  /* ---------------- tiện ích chung ---------------- */
  const qFullLocal = (sc, j) => { const n = sc.nodes[j]; return n.preRot ? M.qmul(M.m32q(n.preRot), n.r) : n.r.slice(); }; // Q⁰ = Rpre·r⁰
  const qFromFullLocal = (sc, j, Q) => { const n = sc.nodes[j]; return n.preRot ? M.qmul(M.qconj(M.m32q(n.preRot)), Q) : Q.slice(); };
  /* world quat + vị trí của mọi node từ pose (hoặc anim ở frame k) */
  function worldOf(sc, pose, anim, k) {
    const W = pose ? POSE.world(pose) : SK.worldAt(sc, anim, k);
    return { W, rot: W.map(m => M.m4rot3(m)), pos: W.map(m => M.m4pos(m)) };
  }
  /* đặt hông về vị trí thế giới mong muốn (đổi t cục bộ qua ma trận nghịch đảo của cha) */
  function setHipsWorld(p, sc, want) {
    const R = SK.roles(sc); if (R.hips == null) return { ok: false, missing: ['không có hông (hips)'] };
    const W = POSE.world(p), n = sc.nodes[R.hips];
    const Wp = n.parent != null ? W[n.parent] : M.m4I();
    p.t[R.hips] = M.m4pt(M.m4inv(Wp), want);
    return { ok: true, hips: R.hips };
  }
  const hipsWorldPos = (sc, p) => { const R = SK.roles(sc); if (R.hips == null) return null; return M.m4pos(POSE.world(p)[R.hips]); };
  /* Dịch hông GIỮ CHÂN ĐỨNG YÊN (sửa thăng bằng đúng cách): ghi vị trí cổ
     chân, dịch hông, rồi IK Fix B đưa chân về neo cũ (giữ hướng bàn chân).
     Bản cũ dùng setHipsWorld trần: cả người + cả chân cùng dịch → COM và
     polygon dịch cùng nhau → margin KHÔNG đổi (đo thật: −272 → −272 mm) và
     chân trượt thêm. Trả movedMm (hông dịch được thật) + maxFootErrMm. */
  function shiftHipsKeepFeet(sc, p, dx, dz, o = {}) {
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['không có hông (hips)'] };
    const W = POSE.world(p);
    const ankles = {};
    for (const s of ['L', 'R']) { const f = R['foot_' + s]; if (f != null) ankles[s] = M.m4pos(W[f]); }
    const cur = hipsWorldPos(sc, p);
    setHipsWorld(p, sc, [cur[0] + dx, cur[1], cur[2] + dz]);
    const pole = POSE.frontOf ? POSE.frontOf(sc) : [0, 0, 1];
    let maxErr = 0, solved = 0;
    for (const s of ['L', 'R']) {
      if (ankles[s] == null || R['upperleg_' + s] == null || R['lowerleg_' + s] == null || R['foot_' + s] == null) continue;
      const r = solveTwoBoneFixB(p, R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s], ankles[s], pole, { keepEnd: true });
      if (r.ok) { solved++; maxErr = Math.max(maxErr, r.endErrMm); }
    }
    const after = hipsWorldPos(sc, p);
    return { ok: true, movedMm: +mm(Math.hypot(after[0] - cur[0], after[2] - cur[2])).toFixed(1), maxFootErrMm: +maxErr.toFixed(1), feetSolved: solved };
  }
  /* chiều cao hông = tổng dài 2 đoạn chân (thigh+shin, trung bình 2 chân) — bền với
     BVH (rest không phải T-pose) và đổi đơn vị (cm→m tự quy qua tỉ lệ chân) */
  function hipHeight(sc) {
    const R = SK.roles(sc), W0 = SK.worldRest(sc), pos = j => M.m4pos(W0[j]);
    const legs = [];
    for (const s of ['L', 'R']) { const u = R['upperleg_' + s], l = R['lowerleg_' + s], f = R['foot_' + s];
      if (u != null && l != null && f != null) legs.push(M.dist(pos(u), pos(l)) + M.dist(pos(l), pos(f))); }
    if (legs.length) return legs.reduce((a, b) => a + b, 0) / legs.length;
    if (R.hips != null) return Math.max(0.01, pos(R.hips)[1]);
    return 1.0;
  }
  function limbLens(sc) {
    const R = SK.roles(sc), W0 = SK.worldRest(sc), pos = j => M.m4pos(W0[j]);
    const out = {};
    for (const [key, u, l, e] of [['armL', 'upperarm_L', 'lowerarm_L', 'hand_L'], ['armR', 'upperarm_R', 'lowerarm_R', 'hand_R'],
      ['legL', 'upperleg_L', 'lowerleg_L', 'foot_L'], ['legR', 'upperleg_R', 'lowerleg_R', 'foot_R']]) {
      if (R[u] != null && R[l] != null && R[e] != null)
        out[key] = { l1: M.dist(pos(R[u]), pos(R[l])), l2: M.dist(pos(R[l]), pos(R[e])), total: M.dist(pos(R[u]), pos(R[l])) + M.dist(pos(R[l]), pos(R[e])) };
    }
    return out;
  }

  /* ======================================================================
     §14 RETARGETING v2 — parent-before-child + delta-from-rest +
     limb-length-aware (port bvh_to_fbx_mocap.py:116-126 + studio64 §10)
     - mode 'py' (mặc định): Q_local_dst = ParRestW⁻¹ · ParW⁻¹ · SrcW
       (ParW = quat thế giới của cha ĐÍCH ĐÃ RETARGET trong frame này).
     - mode 'local': Q_dst = Q⁰_dst · (Q⁰_src)⁻¹ · Q_src (giữ góc khớp so
       với chính rest của nó; dùng khi rest 2 rig khác nhau nhiều).
     - Chỉ copy ROTATION, không copy vị trí xương con (limb-length-aware);
       hips × hipScale (tỉ lệ tổng dài chân — vừa đổi tỉ lệ vừa đổi đơn vị).
     ====================================================================== */
  function captureRest(sc) {
    const W0 = SK.worldRest(sc);
    return { sc, order: SK.order(sc), restW: W0.map(m => M.m4rot3(m)), restPos: W0.map(m => M.m4pos(m)),
      restLocalQ: sc.nodes.map((_, j) => qFullLocal(sc, j)), hipHeight: hipHeight(sc), limbs: limbLens(sc), roles: SK.roles(sc) };
  }
  const CMU_ALIAS = { lhipjoint: 'upperleg_L', rhipjoint: 'upperleg_R', leftupleg: 'upperleg_L', rightupleg: 'upperleg_R',
    leftleg: 'lowerleg_L', rightleg: 'lowerleg_R', leftfoot: 'foot_L', rightfoot: 'foot_R',
    lefttoebase: 'toe_L', righttoebase: 'toe_R', leftshoulder: 'shoulder_L', rightshoulder: 'shoulder_R',
    leftarm: 'upperarm_L', rightarm: 'upperarm_R', leftforearm: 'lowerarm_L', rightforearm: 'lowerarm_R',
    lefthand: 'hand_L', righthand: 'hand_R', lowerback: 'spine', spine1: 'chest', neck1: 'neck' };
  const normName = n => String(n || '').split(':').pop().split('|').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
  /* map xương nguồn → đích: (1) theo vai trò (SK.roles cả 2 rig — bền nhất,
     kể cả CMU LHipJoint/LeftUpLeg hay Mixamo mixamorig:), (2) theo tên chuẩn
     hoá + bảng alias CMU, (3) còn lại ghi vào unmapped (không đoán mò). */
  function buildBoneMap(srcSc, dstSc, opts = {}) {
    const Rs = SK.roles(srcSc), Rd = SK.roles(dstSc);
    const mapped = [], usedSrc = new Set(), usedDst = new Set();
    const push = (s, d, how) => { if (s == null || d == null || usedSrc.has(s) || usedDst.has(d)) return;
      mapped.push({ src: s, dst: d, how, srcName: srcSc.nodes[s].name, dstName: dstSc.nodes[d].name }); usedSrc.add(s); usedDst.add(d); };
    for (const k in Rs) if (k in Rd) push(Rs[k], Rd[k], 'role');
    if (opts.names !== false) {
      const dstByName = new Map();
      dstSc.joints.forEach(j => { const n = normName(dstSc.nodes[j].name); if (!dstByName.has(n)) dstByName.set(n, j); });
      const dstByRoleKey = new Map();
      for (const k in Rd) dstByRoleKey.set(k, Rd[k]);
      srcSc.joints.forEach(s => {
        if (usedSrc.has(s)) return;
        const nm = normName(srcSc.nodes[s].name);
        if (dstByName.has(nm)) push(s, dstByName.get(nm), 'name');
        else { const al = CMU_ALIAS[nm]; if (al && dstByRoleKey.has(al)) push(s, dstByRoleKey.get(al), 'alias-cmu'); }
      });
    }
    const unmappedSrc = srcSc.joints.filter(j => !usedSrc.has(j)).map(j => srcSc.nodes[j].name);
    const unmappedDst = dstSc.joints.filter(j => !usedDst.has(j)).map(j => dstSc.nodes[j].name);
    return { mapped, unmappedSrc, unmappedDst, srcRoles: Object.keys(Rs).length, dstRoles: Object.keys(Rd).length };
  }
  /* retarget 1 frame: srcPose = pose nguồn ở frame này (đã POSE.sample);
     dstPose = pose đích (bắt đầu từ rest, ghi đè xương đã map). */
  function retargetPoseFrame(srcSc, srcPose, dstSc, dstPose, srcRest, dstRest, boneMap, opts = {}) {
    const mode = opts.mode || PARAMS.retargetMode;
    const sw = worldOf(srcSc, srcPose);
    const byDst = new Map(boneMap.mapped.map(m => [m.dst, m]));
    // world đích xây dần theo thứ tự cha-trước-con (ParW = cha ĐÃ retarget)
    const Wd = new Array(dstSc.nodes.length);
    const order = dstRest.order;
    let applied = 0; const skipped = [];
    for (const j of order) {
      const n = dstSc.nodes[j];
      const parentW = n.parent != null ? Wd[n.parent] : M.m4I();
      const m = byDst.get(j);
      let q = dstPose.r[j];
      if (m) {
        const qSrcW = M.m32q(sw.rot[m.src]);
        if (mode === 'local') {
          const Qs = srcPose.r[m.src] != null ? (srcSc.nodes[m.src].preRot ? M.qmul(M.m32q(srcSc.nodes[m.src].preRot), srcPose.r[m.src]) : srcPose.r[m.src].slice()) : srcRest.restLocalQ[m.src];
          const Qdst = M.qmul(dstRest.restLocalQ[j], M.qmul(M.qconj(srcRest.restLocalQ[m.src]), Qs));
          q = qFromFullLocal(dstSc, j, Qdst);
        } else {
          const qParW = n.parent != null ? M.m32q(M.m4rot3(parentW)) : [0, 0, 0, 1];
          const qParRestW = n.parent != null ? M.m32q(dstRest.restW[n.parent]) : [0, 0, 0, 1];
          const Q = M.qmul(M.qconj(qParRestW), M.qmul(M.qconj(qParW), qSrcW));
          q = qFromFullLocal(dstSc, j, Q);
        }
        dstPose.r[j] = M.qnorm(q); applied++;
      }
      Wd[j] = M.m4mul(parentW, SK.localMat(n, dstPose.r[j], dstPose.t[j]));
    }
    // root motion: hips nguồn × hipScale (tỉ lệ chân = đổi tỉ lệ + đổi đơn vị)
    let hipScale = 1;
    if (opts.moveRoot !== false && srcRest.hipHeight > 0.01 && dstRest.hipHeight > 0.01) {
      hipScale = dstRest.hipHeight / srcRest.hipHeight;
      const hipsDst = SK.roles(dstSc).hips;
      if (hipsDst != null) {
        const srcHips = sw.pos[SK.roles(srcSc).hips];
        if (srcHips) { const want = M.scl(srcHips, hipScale); setHipsWorld(dstPose, dstSc, want); }
      }
    }
    return { ok: true, mode, applied, skipped, hipScale: +hipScale.toFixed(4) };
  }
  /* sai số retarget: 2 chỉ số RIÊNG (studio64 §10) — worldErrDeg (hướng thế
     giới src/dst) + basisErrDeg (góc khớp so với chính rest của nó);
     endPosErrMm: lệch vị trí đầu cuối (đã × hipScale), giới hạn bởi
     |len_src − len_dst| khi tỉ lệ chi khác nhau. */
  function measureRetargetError(srcSc, srcPose, dstSc, dstPose, boneMap, srcRest, dstRest, opts = {}) {
    const sw = worldOf(srcSc, srcPose), dw = worldOf(dstSc, dstPose);
    const hipScale = (srcRest.hipHeight > 0.01 && dstRest.hipHeight > 0.01) ? dstRest.hipHeight / srcRest.hipHeight : 1;
    const perBone = []; let sumW = 0, maxW = 0, sumB = 0, maxB = 0, nB = 0;
    const endPos = [];
    for (const m of boneMap.mapped) {
      const qSrcW = M.m32q(sw.rot[m.src]), qDstW = M.m32q(dw.rot[m.dst]);
      const wErr = M.qangle(qSrcW, qDstW) * R2D;
      const Qsrc = srcSc.nodes[m.src].preRot ? M.qmul(M.m32q(srcSc.nodes[m.src].preRot), srcPose.r[m.src]) : srcPose.r[m.src];
      const Qdst = dstSc.nodes[m.dst].preRot ? M.qmul(M.m32q(dstSc.nodes[m.dst].preRot), dstPose.r[m.dst]) : dstPose.r[m.dst];
      const bSrc = M.qmul(M.qconj(srcRest.restLocalQ[m.src]), Qsrc);
      const bDst = M.qmul(M.qconj(dstRest.restLocalQ[m.dst]), Qdst);
      const bErr = M.qangle(bSrc, bDst) * R2D;
      perBone.push({ bone: m.dstName, worldErrDeg: +wErr.toFixed(3), basisErrDeg: +bErr.toFixed(3), how: m.how });
      sumW += wErr; sumB += bErr; maxW = Math.max(maxW, wErr); maxB = Math.max(maxB, bErr); nB++;
      // đầu cuối: so vectơ tương đối (con − cha), nguồn × hipScale — KHÔNG so
      // vị trí tuyệt đối đã scale (bản cũ phụ thuộc gốc tọa độ → 177–307 mm giả).
      const scKids = srcSc.nodes[m.src].children.filter(c => srcSc.joints.includes(c));
      const dcKids = dstSc.nodes[m.dst].children.filter(c => dstSc.joints.includes(c));
      if (scKids.length && dcKids.length) {
        const a = M.scl(M.sub(sw.pos[scKids[0]], sw.pos[m.src]), hipScale), b = M.sub(dw.pos[dcKids[0]], dw.pos[m.dst]);
        endPos.push({ bone: m.dstName, errMm: mm(M.dist(a, b)) });
      }
    }
    const meanEnd = endPos.length ? endPos.reduce((a, e) => a + e.errMm, 0) / endPos.length : null;
    const maxEnd = endPos.length ? Math.max(...endPos.map(e => e.errMm)) : null;
    return { ok: true, bones: nB, hipScale: +hipScale.toFixed(4),
      meanWorldErrDeg: nB ? +(sumW / nB).toFixed(4) : null, maxWorldErrDeg: +maxW.toFixed(4),
      meanBasisErrDeg: nB ? +(sumB / nB).toFixed(4) : null, maxBasisErrDeg: +maxB.toFixed(4),
      meanEndPosMm: meanEnd == null ? null : +meanEnd.toFixed(1), maxEndPosMm: maxEnd,
      perBone, endPos };
  }
  /* trượt chân khi tiếp xúc + chìm sàn của 1 anim trên rig (mm) */
  function footMetrics(sc, anim, o = {}) {
    const R = SK.roles(sc), n = anim.n, H = SK.height(sc).h || 1.7;
    let floorY = null;
    try { if (hasFOOTLOCK()) { const f = FOOTLOCK.floorHeight(sc); if (f.ok) floorY = f.floorY; } } catch (e) {}
    if (floorY == null) { try { const pr = SOLVE.prepare(sc); floorY = pr.ground0; } catch (e) { floorY = 0; } }
    const ankleH = {};
    for (const s of ['L', 'R']) { const f = R['foot_' + s]; if (f != null) { const W0 = SK.worldRest(sc); ankleH[s] = Math.max(0, M.m4pos(W0[f])[1] - floorY); } }
    // đế = cổ chân − ankleH; mũi = khớp toe THÔ (như FOOTLOCK toeMm) — xem
    // ghi chú ở supportPolygon. Chìm = max(chìm đế, chìm mũi).
    const soleY = (k, s) => { const W = SK.worldAt(sc, anim, k), f = R['foot_' + s]; if (f == null) return null; return M.m4pos(W[f])[1] - (ankleH[s] || 0); };
    const toeY = (k, s) => { const W = SK.worldAt(sc, anim, k), tj = R['toe_' + s]; if (tj == null) return null; return M.m4pos(W[tj])[1]; };
    const posXZ = (k, s) => { const W = SK.worldAt(sc, anim, k), f = R['foot_' + s]; if (f == null) return null; const p = M.m4pos(W[f]); return [p[0], p[2]]; };
    const inContact = (k, s) => { const y = soleY(k, s); if (y == null) return false;
      if (y - floorY < 0.005 * H) return true;
      const t = toeY(k, s); return t != null && t - floorY < 0.005 * H; };
    let maxSinkMm = 0, maxSlideMm = 0, maxStanceSlideMm = 0;
    const slideRun = { L: 0, R: 0 }, stanceRun = { L: 0, R: 0 };
    for (const s of ['L', 'R']) {
      let run = 0, srun = 0;
      for (let k = 0; k < n; k++) { const y = soleY(k, s); if (y == null) continue;
        maxSinkMm = Math.max(maxSinkMm, (floorY - y) * MM);
        const t = toeY(k, s); if (t != null) maxSinkMm = Math.max(maxSinkMm, (floorY - t) * MM);
        if (k > 0) { const a = posXZ(k, s), b = posXZ(k - 1, s);
          const contact = inContact(k, s) && inContact(k - 1, s);
          if (contact && a && b) { const d = Math.hypot(a[0] - b[0], a[1] - b[1]) * MM; run += d; maxSlideMm = Math.max(maxSlideMm, run); }
          else run = 0;
          // trượt khi ĐỨNG (stance): đế chạm + tốc độ ngang < 0,5 m/s — loại
          // chân đang bước/lunge (tốc độ cao là chuyển động thật, không phải lỗi)
          if (contact && a && b) { const sp = Math.hypot(a[0] - b[0], a[1] - b[1]) / (1 / (anim.fps || 30));
            if (sp < 0.5) { const d = Math.hypot(a[0] - b[0], a[1] - b[1]) * MM; srun += d; maxStanceSlideMm = Math.max(maxStanceSlideMm, srun); }
            else srun = 0; }
          else srun = 0; } }
      slideRun[s] = run; stanceRun[s] = srun;
    }
    return { floorYMm: mm(floorY), maxSinkMm: +maxSinkMm.toFixed(1), maxSlideMm: +maxSlideMm.toFixed(1), stanceSlideMm: +maxStanceSlideMm.toFixed(1), heightM: +H.toFixed(3) };
  }
  /* Khóa chân tiếp xúc khử trượt (giữ contact sau retarget / physics-fix).
     FOOTLOCK.applyToClip KHÔNG làm việc này nếu chưa lockFoot trước — nó chỉ
     FLOOR-clamp (đo thật: sink 10,2→0 mm nhưng slide 88,2 mm không đổi).
     Cách làm: mỗi chân, tìm đoạn tiếp xúc (đế < 5 mm + tốc độ cổ chân
     < 0,5 m/s, ≥ 3 frame), neo cổ chân (XZ) tại trung vị 3 frame đầu đoạn,
     IK Fix B sửa chân về neo (giữ hướng bàn chân, cổ chân không chìm sàn).
     CHỈ áp khi clip DI CHUYỂN (hông dịch ≥ 0,2 m) — clip đi tại chỗ trượt
     chân là đặc tính nguồn (cần root mode 'feet' của SOLVE, không neo). */
  /* Tìm đoạn tiếp xúc + neo cổ chân (XZ) của 1 clip — dùng cho foot-lock.
     Neo lấy từ TRUNG VỊ 3 frame đầu đoạn tiếp xúc (đế < 5 mm + tốc độ cổ
     chân < 0,5 m/s, ≥ 3 frame). Tách riêng để physics-fix lấy neo từ clip
     GỐC rồi khóa clip đã sửa về đúng neo đó (chân không được dịch theo sửa). */
  function detectContactAnchors(sc, anim, o = {}) {
    const R = SK.roles(sc), n = anim.n, fps = anim.fps || 30;
    if (R.hips == null || R.foot_L == null || R.foot_R == null) return { ok: false, missing: ['thiếu hông/chân'] };
    let floorY = 0;
    try { if (hasFOOTLOCK()) { const f = FOOTLOCK.floorHeight(sc); if (f.ok) floorY = f.floorY; } } catch (e) {}
    const W0 = SK.worldRest(sc);
    const ankleH = {};
    for (const s of ['L', 'R']) ankleH[s] = Math.max(0, M.m4pos(W0[R['foot_' + s]])[1] - floorY);
    const hipsXZ = [], ankle = { L: [], R: [] }, sole = { L: [], R: [] }, toeHgt = { L: [], R: [] };
    for (let k = 0; k < n; k++) {
      const W = SK.worldAt(sc, anim, k);
      const hp = M.m4pos(W[R.hips]); hipsXZ.push([hp[0], hp[2]]);
      for (const s of ['L', 'R']) { const a = M.m4pos(W[R['foot_' + s]]);
        ankle[s].push(a);
        sole[s].push(a[1] - ankleH[s] - floorY);
        const tj = R['toe_' + s];
        toeHgt[s].push(tj != null ? M.m4pos(W[tj])[1] - floorY : Infinity); }
    }
    let hipsTravel = 0;
    for (let k = 1; k < n; k++) hipsTravel = Math.max(hipsTravel, Math.hypot(hipsXZ[k][0] - hipsXZ[0][0], hipsXZ[k][1] - hipsXZ[0][1]));
    const runs = { L: [], R: [] };
    for (const s of ['L', 'R']) {
      const contact = [];
      for (let k = 0; k < n; k++) {
        const kp = Math.max(0, k - 1), kn = Math.min(n - 1, k + 1);
        const dt = (kn - kp) / fps || 1 / fps;
        const sp = Math.hypot(ankle[s][kn][0] - ankle[s][kp][0], ankle[s][kn][2] - ankle[s][kp][2]) / dt;
        // tiếp xúc = đế chạm (sole < 5 mm) HOẶC mũi chạm (toe thô < 5 mm —
        // push-off: cổ chân lên nhưng mũi vẫn chạm sàn)
        contact.push((sole[s][k] < 0.005 || toeHgt[s][k] < 0.005) && sp < 0.5);
      }
      let k = 0;
      while (k < n) {
        if (!contact[k]) { k++; continue; }
        let j = k; while (j < n && contact[j]) j++;
        if (j - k >= 3) {
          const m = Math.min(3, j - k);
          let ax = 0, az = 0;
          for (let q = k; q < k + m; q++) { ax += ankle[s][q][0]; az += ankle[s][q][2]; }
          runs[s].push({ from: k, to: j - 1, anchor: [+((ax / m).toFixed(4)), +((az / m).toFixed(4))] });
        }
        k = j;
      }
    }
    return { ok: true, traveling: hipsTravel >= 0.2, hipsTravelMm: +mm(hipsTravel).toFixed(1), runs, floorY, ankleH, frames: n };
  }
  function lockFeetToClip(sc, anim, o = {}) {
    const R = SK.roles(sc), n = anim.n;
    if (R.hips == null || R.foot_L == null || R.foot_R == null) return { ok: false, missing: ['thiếu hông/chân'] };
    // Neo mặc định lấy từ chính clip; physics-fix truyền anchors của clip GỐC.
    const anch = o.anchors || detectContactAnchors(sc, o.anchorAnim || anim, o);
    if (!anch.ok) return anch;
    const apply = anch.traveling || o.force === true;
    const pole = POSE.frontOf ? POSE.frontOf(sc) : [0, 0, 1];
    let framesLocked = 0, applied = 0;
    if (apply) {
      for (const s of ['L', 'R']) {
        for (const run of anch.runs[s]) {
          for (let q = run.from; q <= run.to; q++) {
            const p = POSE.sample(sc, anim, q); p.sc = sc;
            const W = POSE.world(p), curA = M.m4pos(W[R['foot_' + s]]);
            const T = [run.anchor[0], Math.max(curA[1], anch.floorY + anch.ankleH[s]), run.anchor[1]];
            const r = solveTwoBoneFixB(p, R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s], T, pole, { keepEnd: true });
            if (r.ok) { POSE.writeFrame(anim, q, p); applied++; }
            framesLocked++;
          }
        }
      }
    }
    return { ok: true, traveling: anch.traveling, hipsTravelMm: anch.hipsTravelMm,
      runs: anch.runs, framesLocked, applied,
      note: apply ? 'đã neo ' + applied + ' frame trong ' + framesLocked + ' frame tiếp xúc'
        : 'clip đi tại chỗ (hông dịch ' + anch.hipsTravelMm + ' mm < 200 mm) — không neo, trượt là đặc tính nguồn' };
  }
  /* retarget cả clip nguồn → rig đích. Trả anim đích + số đo đầy đủ. */
  function retargetClip(srcSc, srcAnim, dstSc, opts = {}) {
    if (!srcSc || !srcAnim || !dstSc) return { ok: false, missing: ['thiếu scene nguồn / clip nguồn / rig đích'] };
    const mode = opts.mode || PARAMS.retargetMode;
    const srcRest = captureRest(srcSc), dstRest = captureRest(dstSc);
    const boneMap = buildBoneMap(srcSc, dstSc, opts);
    if (!boneMap.mapped.length) return { ok: false, missing: ['không map được xương nào (tên/vai trò không khớp)'], map: boneMap };
    const fps = opts.fps || srcAnim.fps || 30;
    const f0 = opts.f0 || 0, f1 = opts.f1 != null ? Math.min(opts.f1, srcAnim.n - 1) : srcAnim.n - 1;
    const n = Math.max(2, f1 - f0 + 1);
    const anim = POSE.restAnim(dstSc, n, fps, (opts.name || 'Retarget_' + srcAnim.name));
    anim.meta = { procedural: false, retarget: true, retargetMode: mode, source: srcAnim.name, sourceScene: srcSc.name };
    let sumW = 0, maxW = 0, sumB = 0, maxB = 0, cnt = 0, sumEnd = 0, maxEnd = 0, cntEnd = 0;
    const every = Math.max(1, opts.measureEvery || 1);
    for (let k = 0; k < n; k++) {
      const sk = f0 + k;
      const sp = POSE.sample(srcSc, srcAnim, sk);
      const dp = POSE.fromRest(dstSc);
      retargetPoseFrame(srcSc, sp, dstSc, dp, srcRest, dstRest, boneMap, { mode, moveRoot: opts.moveRoot !== false });
      POSE.writeFrame(anim, k, dp);
      if (k % every === 0) { const e = measureRetargetError(srcSc, sp, dstSc, dp, boneMap, srcRest, dstRest);
        sumW += e.meanWorldErrDeg || 0; maxW = Math.max(maxW, e.maxWorldErrDeg); sumB += e.meanBasisErrDeg || 0; maxB = Math.max(maxB, e.maxBasisErrDeg); cnt++;
        if (e.meanEndPosMm != null) { sumEnd += e.meanEndPosMm; maxEnd = Math.max(maxEnd, e.maxEndPosMm || 0); cntEnd++; } }
    }
    const footBefore = footMetrics(dstSc, anim);
    let footAfter = null, contact = null;
    if (opts.contactPreserve !== false && PARAMS.contactPreserve) {
      try {
        contact = lockFeetToClip(dstSc, anim, { force: opts.contactPreserve === 'force' });
        if (hasFOOTLOCK()) { try { FOOTLOCK.applyToClip(dstSc, anim, {}); } catch (e) {} } // FLOOR-clamp chìm sàn
        footAfter = footMetrics(dstSc, anim);
      }
      catch (e) { contact = { ok: false, error: e.message }; }
    }
    return { ok: true, anim, map: boneMap, mode,
      meanWorldErrDeg: cnt ? +(sumW / cnt).toFixed(4) : null, maxWorldErrDeg: +maxW.toFixed(4),
      meanBasisErrDeg: cnt ? +(sumB / cnt).toFixed(4) : null, maxBasisErrDeg: +maxB.toFixed(4),
      meanEndPosMm: cntEnd ? +(sumEnd / cntEnd).toFixed(1) : null, maxEndPosMm: +maxEnd.toFixed(1),
      hipScale: +(dstRest.hipHeight / srcRest.hipHeight).toFixed(4),
      srcHipHeightM: +srcRest.hipHeight.toFixed(4), dstHipHeightM: +dstRest.hipHeight.toFixed(4),
      footBefore, footAfter, contact,
      frames: n, fps };
  }

  /* ======================================================================
     §8 IK — SOLVER FIX B (port studio.html solveTwoBoneIK, đã xác minh bằng
     THREE r128 thật: endError 0,0 mm; pole-side +0,152/+0,127 m).
     3 điểm khác solver gốc: (1) maxLen ×1.0 (gốc ×0.995 → gối gập ~11,5° ở
     rest); (2) upperDir xoay +angle0 (gốc −angle0 → khớp giữa ngược pole);
     (3) mid quat từ hướng ống chân đích shinDir (gốc xoay quanh trục X local
     cố định → lệch đầu mút 128 mm). Hướng con lúc nghỉ đo thật từ rest
     (không giả định (0,−1,0) — rig web −Y, Mixamo/GLB +Y).
     poleDir là HƯỚNG (vector đơn vị), không phải điểm; poleAngleDeg xoay
     pole quanh trục root→target sau khi đã hiệu chuẩn.
     ====================================================================== */
  function restChildDir(sc, a, b) {
    const W0 = SK.worldRest(sc);
    const d = M.sub(M.m4pos(W0[b]), M.m4pos(W0[a]));
    return M.len(d) > 1e-9 ? M.norm(d) : [0, -1, 0];
  }
  function solveTwoBoneFixB(p, a, b, c, T, poleDir, o = {}) {
    const sc = p.sc;
    const W = POSE.world(p);
    const A = M.m4pos(W[a]), B = M.m4pos(W[b]), C = M.m4pos(W[c]);
    const l1 = M.dist(A, B), l2 = M.dist(B, C);
    if (l1 < 1e-6 || l2 < 1e-6) return { ok: false, missing: ['đoạn xương ~0'] };
    const maxLen = (l1 + l2) * (o.maxReach != null ? o.maxReach : PARAMS.ikMaxReach); // Fix B (1): ×1.0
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
    // root: xoay hướng-con-lúc-nghỉ về upperDir (khung thế giới)
    const rootChildDir = o.restChildDirRoot || restChildDir(sc, a, b);
    const oldRootWQ = M.m32q(M.m4rot3(W[a]));
    const qRootWorld = M.qbetween(rootChildDir, upperDir);
    POSE.setWorldRot(p, a, M.q2m3(qRootWorld), W);
    // mid: kneePos tính đúng khung — offset mid ở local của root (quat thế
    // giới CŨ) rồi xoay bằng quat thế giới MỚI; shinDir = đích − kneePos
    const W2 = POSE.world(p);
    const midOffLocal = M.m3v(M.m3T(M.q2m3(oldRootWQ)), M.sub(B, A));
    const kneePos = M.add(A, M.m3v(M.q2m3(qRootWorld), midOffLocal));
    const shinDir = M.norm(M.sub(T, kneePos));
    const midChildDir = o.restChildDirMid || restChildDir(sc, b, c);
    const qMidWorld = M.qbetween(midChildDir, shinDir); // Fix B (3): shinDir
    POSE.setWorldRot(p, b, M.q2m3(qMidWorld), W2);
    if (o.keepEnd !== false) { const W3 = POSE.world(p); POSE.setWorldRot(p, c, M.m4rot3(W[c]), W3); }
    const W4 = POSE.world(p);
    const endErrMm = mm(M.dist(M.m4pos(W4[c]), T));
    const bendDeg = +((Math.PI - Math.acos(cos1)) * R2D).toFixed(2);
    return { ok: true, endErrMm, midPos: M.m4pos(W4[b]).map(v => +v.toFixed(4)), kneePos: kneePos.map(v => +v.toFixed(4)),
      bendDeg, clamped, distMm: mm(distRaw), reachMm: mm(l1 + l2), maxLenMm: mm(maxLen) };
  }
  /* so sánh solver Fix B với POSE.twoBone của trang trên cùng đích/cực —
     trả sai số đầu mút + vị trí khớp giữa của cả hai (số nào thắng thì rõ). */
  function compareSolvers(sc, p0, a, b, c, T, pole, o = {}) {
    const pA = POSE.clone(p0), pB = POSE.clone(p0);
    const poleDir = pole ? M.norm(M.sub(pole, M.m4pos(POSE.world(p0)[a]))) : null;
    const rB = solveTwoBoneFixB(pA, a, b, c, T, poleDir, o);
    let rP = null;
    try { const rr = POSE.twoBone(pB, a, b, c, T, pole || null, { keepEnd: o.keepEnd !== false, maxReach: o.maxReach != null ? o.maxReach : 0.99999 });
      const W = POSE.world(pB); rP = { ok: true, endErrMm: mm(rr.err), midPos: M.m4pos(W[b]).map(v => +v.toFixed(4)) };
    } catch (e) { rP = { ok: false, missing: [e.message] }; }
    const midDiffMm = (rB.ok && rP.ok) ? mm(M.dist(rB.midPos, rP.midPos)) : null;
    return { fixB: rB, poseTwoBone: rP, midDiffMm, agree: midDiffMm != null && midDiffMm < 1 };
  }
  /* cực mặc định của 1 chuỗi: hướng gập lúc nghỉ (đo thật), đặt trên trục
     gốc→đầu mút ngang khớp giữa + hướng × 0,6 × tổng dài (như IKPOLE). */
  function poleRefDir(sc, joints, bend) {
    const W0 = SK.worldRest(sc), [a, b, c] = joints;
    const A = M.m4pos(W0[a]), B = M.m4pos(W0[b]), C = M.m4pos(W0[c]);
    const u = M.norm(M.sub(C, A)), L = M.dist(A, B) + M.dist(B, C);
    let d = M.sub(M.sub(B, A), M.scl(u, M.dot(M.sub(B, A), u)));
    if (M.len(d) < 0.02 * L) { const F = POSE.frontOf(sc); d = bend === 'front' ? F : M.scl(F, -1); }
    const axisPt = M.add(A, M.scl(u, M.dot(M.sub(B, A), u)));
    return { u, dir: M.norm(d), L, A, B, C, axisPt };
  }
  function poleAngleToPole(sc, joints, bend, angleDeg) {
    const ref = poleRefDir(sc, joints, bend);
    const dir = M.m3v(M.axisAngle(ref.u, angleDeg * D2R), ref.dir);
    return M.add(ref.axisPt, M.scl(dir, ref.L * 0.6));
  }
  /* kéo 1 điểm (tay/chân/hông) → IK Fix B giải phần còn lại.
     key: 'armL'|'armR'|'legL'|'legR'; target: [x,y,z] thế giới (m).
     Trả sai số đầu mút (mm), góc gập khuỷu/gối (°), vị trí khớp giữa. */
  function dragSolve(sc, p, key, target, o = {}) {
    const chains = POSE.chainsOf(sc);
    const ch = chains[key];
    if (!ch || ch.type !== 'two') return { ok: false, missing: ['không có chuỗi 2-bone: ' + key] };
    const [a, b, c] = ch.joints;
    let pole = o.pole || null;
    if (!pole && hasIKPOLE()) { try { pole = IKPOLE.getPole(sc, key) || IKPOLE.defaultPolePos(sc, key, p); } catch (e) {} }
    if (!pole) { try { pole = POSE.poleOf(POSE.world(p), ch, sc); } catch (e) {} }
    const poleDir = pole ? M.norm(M.sub(pole, M.m4pos(POSE.world(p)[a]))) : null;
    const r = solveTwoBoneFixB(p, a, b, c, target, poleDir, o);
    if (!r.ok) return r;
    return { ok: true, key, endErrMm: r.endErrMm, midPos: r.midPos, bendDeg: r.bendDeg,
      clamped: r.clamped, target: target.map(v => +v.toFixed(4)), pole: pole ? pole.map(v => +v.toFixed(4)) : null,
      joints: ch.joints.slice(), names: ch.joints.map(j => sc.nodes[j].name) };
  }
  /* hiệu chuẩn pole_angle cho 1 chuỗi bằng solver Fix B: quét 0°→360° (bước
     o.step, mặc định 5°), mỗi góc giải tới đích của các tư thế FK mẫu rồi đo
     sai số khớp giữa so với khớp giữa THẬT; chọn góc sai số TB nhỏ nhất.
     KHÔNG hardcode góc nào. */
  function samplePosesFixB(sc, key) {
    const chains = POSE.chainsOf(sc), ch = chains[key];
    if (!ch || ch.type !== 'two') return { ok: false, missing: ['không có chuỗi 2-bone: ' + key] };
    const ref = poleRefDir(sc, ch.joints, ch.bend);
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
  function calibratePoleAngleFixB(sc, key, o = {}) {
    const sp = samplePosesFixB(sc, key);
    if (!sp.ok) return sp;
    const step = clamp(Math.round(o.step || 5) || 5, 1, 45);
    const ref = poleRefDir(sc, sp.joints, sp.bend);
    const table = [];
    for (let ang = 0; ang < 360; ang += step) {
      const poleDir = M.m3v(M.axisAngle(ref.u, ang * D2R), ref.dir);
      let sum = 0, max = 0;
      for (const s of sp.samples) {
        const W = POSE.world(s.pose), T = M.m4pos(W[sp.joints[2]]), trueMid = M.m4pos(W[sp.joints[1]]);
        const p2 = POSE.fromRest(sc);
        solveTwoBoneFixB(p2, sp.joints[0], sp.joints[1], sp.joints[2], T, poleDir, { keepEnd: false });
        const e = M.dist(M.m4pos(POSE.world(p2)[sp.joints[1]]), trueMid) * MM;
        sum += e; if (e > max) max = e;
      }
      table.push({ angle: ang, errorMm: +(sum / sp.samples.length).toFixed(2), maxMm: +max.toFixed(2) });
    }
    let best = table[0];
    for (const r of table) if (r.errorMm < best.errorMm - 1e-9 || (Math.abs(r.errorMm - best.errorMm) <= 1e-9 && r.maxMm < best.maxMm)) best = r;
    return { ok: true, key, angle: best.angle, errorMm: best.errorMm, maxMm: best.maxMm, step, samples: sp.samples.length, table };
  }
  function poleErrorFixB(sc, key, p) {
    const chains = POSE.chainsOf(sc), ch = chains[key];
    if (!ch || ch.type !== 'two') return { ok: false, missing: ['không có chuỗi 2-bone: ' + key] };
    p = p || POSE.fromRest(sc);
    const W = POSE.world(p);
    const A = M.m4pos(W[ch.joints[0]]), trueMid = M.m4pos(W[ch.joints[1]]), T = M.m4pos(W[ch.joints[2]]);
    const pole = (hasIKPOLE() ? (IKPOLE.getPole(sc, key) || null) : null) || POSE.poleOf(W, ch, sc);
    const poleDir = M.norm(M.sub(pole, A));
    const p2 = POSE.fromRest(sc);
    const r = solveTwoBoneFixB(p2, ch.joints[0], ch.joints[1], ch.joints[2], T, poleDir, { keepEnd: false });
    if (!r.ok) return r;
    return { ok: true, key, errorMm: mm(M.dist(r.midPos, trueMid)), endErrMm: r.endErrMm, mid: trueMid.map(v => +v.toFixed(4)), solvedMid: r.midPos };
  }

  /* ======================================================================
     PART 07 — PHYSICS (module cốt lõi, làm chắc TRƯỚC — Part 20 #10–13)
     7.1 COM = Σ(mᵢ·pᵢ)/Σmᵢ — khối lượng đoạn theo bảng phân bố Dempster
     (tỉ lệ khối lượng cơ thể người chuẩn; dùng làm trọng số, không cần cân
     nặng thật vì COM chỉ phụ thuộc tỉ lệ). pᵢ = điểm giữa đoạn xương.
     7.2 Balance Solver: Standing/Walking/Running/Jumping/Falling/Landing;
     Support Polygon (bao lồi các góc đế giày đang tiếp xúc), COM Projection,
     Balance Margin (khoảng cách có dấu từ hình chiếu COM tới mép polygon,
     âm = ngoài), Dynamic Stability (XCOM = COM + v/ω₀, ω₀=√(g/h)).
     7.3 Momentum Analyzer: Linear/Angular Momentum, vận tốc, gia tốc, quán tính.
     7.4 Physics Correction: phát hiện đúng 8 loại lỗi trong plan.
     7.5 Visualization: dữ liệu vẽ (COM/trail/vector/tiếp xúc/polygon/
     trajectory) cho đội tích hợp vẽ qua VIEW.overlay.
     ====================================================================== */
  const SEGMENT_MASS = { // Dempster (1955) — tỉ lệ khối lượng đoạn / tổng khối lượng cơ thể
    head: 0.069, trunk: 0.430, upperarm: 0.027, forearm: 0.016, hand: 0.006,
    thigh: 0.100, shank: 0.046, foot: 0.0145 };
  const SEGMENTS = [ // [key, roleA, roleB, massKey, side?]
    ['head', 'neck', 'head', 'head'], ['trunk', 'hips', 'chest', 'trunk'],
    ['upperarm_L', 'upperarm_L', 'lowerarm_L', 'upperarm'], ['forearm_L', 'lowerarm_L', 'hand_L', 'forearm'],
    ['hand_L', 'hand_L', null, 'hand'], ['upperarm_R', 'upperarm_R', 'lowerarm_R', 'upperarm'],
    ['forearm_R', 'lowerarm_R', 'hand_R', 'forearm'], ['hand_R', 'hand_R', null, 'hand'],
    ['thigh_L', 'upperleg_L', 'lowerleg_L', 'thigh'], ['shank_L', 'lowerleg_L', 'foot_L', 'shank'],
    ['foot_L', 'foot_L', 'toe_L', 'foot'], ['thigh_R', 'upperleg_R', 'lowerleg_R', 'thigh'],
    ['shank_R', 'lowerleg_R', 'foot_R', 'shank'], ['foot_R', 'foot_R', 'toe_R', 'foot'] ];
  /* COM của 1 tư thế: Σ(mᵢ·pᵢ)/Σmᵢ. Trả COM + từng đoạn (để vẽ/gỡ lỗi). */
  function comOf(sc, p) {
    const R = SK.roles(sc), W = POSE.world(p), pos = j => M.m4pos(W[j]);
    const H = (SK.height(sc).h || 1.7);
    let sx = 0, sy = 0, sz = 0, sm = 0; const parts = {};
    for (const [key, ra, rb, mk] of SEGMENTS) {
      const ja = R[ra]; if (ja == null) continue;
      let mid;
      if (rb != null && R[rb] != null) mid = M.mid(pos(ja), pos(R[rb]));
      else { // đầu mút (bàn tay/bàn chân): kéo dài theo hướng đoạn cha
        const pa = pos(ja); let dir = [0, 0, 1];
        if (key.indexOf('hand') === 0) { const f = R[key === 'hand_L' ? 'lowerarm_L' : 'lowerarm_R']; if (f != null) dir = M.norm(M.sub(pa, pos(f))); mid = M.add(pa, M.scl(dir, 0.05 * H)); }
        else { const F = POSE.frontOf(sc); mid = M.add(pa, M.scl(F, 0.05 * H)); }
      }
      const m = SEGMENT_MASS[mk];
      parts[key] = { p: mid.map(v => +v.toFixed(4)), m };
      sx += m * mid[0]; sy += m * mid[1]; sz += m * mid[2]; sm += m;
    }
    if (sm <= 0) return { ok: false, missing: ['không đủ xương để tính COM'] };
    const com = [sx / sm, sy / sm, sz / sm];
    return { ok: true, com: com.map(v => +v.toFixed(4)), massCovered: +sm.toFixed(3), heightM: +H.toFixed(3), parts };
  }
  /* quỹ đạo COM của cả clip (mỗi frame) — dùng cho momentum + jump arc */
  function comTrajectory(sc, anim) {
    const out = [];
    for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); const c = comOf(sc, p); out.push(c.ok ? c.com : null); }
    return out;
  }
  /* bao lồi 2D (monotone chain) cho support polygon */
  function hull2D(pts) {
    const P = pts.map(p => [p[0], p[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const p of P) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }
  function pointSegDist2D(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    let t = L2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0; t = clamp(t, 0, 1);
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  }
  function pointInPoly2D(px, pz, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
      if (((zi > pz) !== (zj > pz)) && (px < (xj - xi) * (pz - zi) / (zj - zi) + xi)) inside = !inside;
    }
    return inside;
  }
  /* khoảng cách có dấu từ điểm tới polygon (m): + trong, − ngoài */
  function signedDistToPoly(px, pz, poly) {
    if (!poly || poly.length < 3) return null;
    let d = Infinity;
    for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; d = Math.min(d, pointSegDist2D(px, pz, a[0], a[1], b[0], b[1])); }
    return pointInPoly2D(px, pz, poly) ? d : -d;
  }
  /* support polygon từ các bàn chân đang tiếp xúc (đế giày < 15 mm).
     Nếu không chân nào chạm (đang nhảy/rơi) → dùng cả 2 chân, support='none'. */
  function supportPolygon(sc, p, o = {}) {
    const R = SK.roles(sc), W = POSE.world(p), pos = j => M.m4pos(W[j]);
    const H = SK.height(sc).h || 1.7, F = POSE.frontOf(sc);
    let floorY = o.floorY != null ? o.floorY : null; // ghi đè sàn (clip có sàn thật khác sàn rest — VD rig BVH bind pose không đứng)
    if (floorY == null) { try { if (hasFOOTLOCK()) { const f = FOOTLOCK.floorHeight(sc); if (f.ok) floorY = f.floorY; } } catch (e) {} }
    if (floorY == null) floorY = Math.min(...['L', 'R'].map(s => R['foot_' + s] != null ? pos(R['foot_' + s])[1] : Infinity).filter(Number.isFinite));
    const corners = [], contact = [];
    // chiều cao cổ chân lúc nghỉ (đo thật: cổ chân − sàn) — KHÔNG dùng 0,09×H
    // mặc định (sai ~50 mm trên mannequin, làm sai phân loại tiếp xúc).
    const W0 = SK.worldRest(sc);
    const ankleH = {};
    for (const s of ['L', 'R']) { const fj = R['foot_' + s];
      ankleH[s] = fj != null ? Math.max(0, M.m4pos(W0[fj])[1] - floorY) : 0.05 * H; }
    for (const s of ['L', 'R']) {
      const fj = R['foot_' + s]; if (fj == null) continue;
      const A = pos(fj);
      const toeJ = R['toe_' + s];
      const T = toeJ != null ? pos(toeJ) : M.add(A, M.scl(F, 0.12 * H));
      const fwd = M.norm([T[0] - A[0], 0, T[2] - A[2]]);
      const fwdOk = M.len(fwd) > 1e-6 ? fwd : F;
      const lat = M.norm(M.cross([0, 1, 0], fwdOk));
      const heel = M.add(A, M.scl(fwdOk, -0.05 * H)), hw = 0.04 * H;
      // Đế chân (ankle-based) + MŨI (khớp toe thô, không trừ offset): lúc
      // nhón gót đẩy người (push-off) cổ chân lên 50–100 mm nhưng MŨI vẫn
      // chạm sàn — chỉ đo cổ chân thì nhận nhầm là "bay" (walk 52/61 frame
      // 'none', kéo theo Falling/JumpArc giả). Ngược lại, trừ offset 44,8 mm
      // khỏi khớp toe khi chân nghiêng là SAI (khớp toe chúi xuống vẫn tính
      // là đế) — khớp toe đo THÔ như FOOTLOCK.measurePenetration (toeMm).
      const toeY = toeJ != null ? M.m4pos(W[toeJ])[1] : null;
      const soleY = A[1] - ankleH[s];
      const isContact = (soleY - floorY < 0.015) || (toeY != null && toeY - floorY < 0.015);
      if (isContact) contact.push(s);
      const cs = [[heel[0] - lat[0] * hw, heel[2] - lat[2] * hw], [heel[0] + lat[0] * hw, heel[2] + lat[2] * hw],
        [T[0] - lat[0] * hw, T[2] - lat[2] * hw], [T[0] + lat[0] * hw, T[2] + lat[2] * hw]];
      corners.push({ side: s, contact: isContact, corners: cs, soleHeightMm: mm(soleY - floorY), toeHeightMm: toeY == null ? null : mm(toeY - floorY) });
    }
    const use = corners.filter(c => c.contact);
    const src = use.length ? use : corners;
    const pts = src.flatMap(c => c.corners);
    const poly = pts.length >= 3 ? hull2D(pts) : null;
    return { ok: true, poly, feet: corners, contact, support: contact.length === 2 ? 'double' : contact.length === 1 ? 'single' : 'none', floorYMm: mm(floorY) };
  }
  /* thăng bằng 1 tư thế: COM projection vs support polygon */
  function balanceOf(sc, p, o = {}) {
    const c = comOf(sc, p);
    if (!c.ok) return c;
    const sp = supportPolygon(sc, p, o);
    const gx = c.com[0], gz = c.com[2];
    // 'none' = đang bay: margin tĩnh vô nghĩa → null, KHÔNG ghi inside=true
    // (bản cũ dùng polygon 2 bàn chân làm phông → margin giả).
    const marginM = sp.support === 'none' ? null : (sp.poly ? signedDistToPoly(gx, gz, sp.poly) : null);
    let centroid = null;
    if (sp.poly) { let x = 0, z = 0; for (const q of sp.poly) { x += q[0]; z += q[1]; } centroid = [x / sp.poly.length, z / sp.poly.length]; }
    return { ok: true, com: c.com, comHeightMm: mm(c.com[1]), comGround: [+gx.toFixed(4), +gz.toFixed(4)],
      marginMm: marginM == null ? null : mm(marginM), inside: marginM == null ? null : marginM > 0,
      support: sp.support, contact: sp.contact, feet: sp.feet, centroid: centroid ? centroid.map(v => +v.toFixed(4)) : null,
      poly: sp.poly, floorYMm: sp.floorYMm, massCovered: c.massCovered };
  }
  /* Balance Solver theo trạng thái (§7.2): Standing/Walking/Running/Jumping/
     Falling/Landing. Trạng thái suy từ tiếp xúc + vận tốc COM.
     Dynamic Stability: XCOM = COM + v/ω₀ (ω₀ = √(g/h_com)); margin động =
     khoảng cách XCOM tới polygon (đi/chạy được phép COM ngoài polygon nếu
     XCOM còn trong hoặc đang hướng về chân trụ tiếp theo). */
  function dynamicStabilityOf(sc, anim, k, comHist) {
    const n = anim.n, fps = anim.fps || 30;
    const p = POSE.sample(sc, anim, k);
    const bal = balanceOf(sc, p);
    if (!bal.ok) return bal;
    const com = comHist[k];
    const kp = clamp(k - 1, 0, n - 1), kn = clamp(k + 1, 0, n - 1);
    const dt = (kn - kp) / fps || 1 / fps;
    const vel = comHist[kp] && comHist[kn] ? [(comHist[kn][0] - comHist[kp][0]) / dt, (comHist[kn][1] - comHist[kp][1]) / dt, (comHist[kn][2] - comHist[kp][2]) / dt] : [0, 0, 0];
    const speed = Math.hypot(vel[0], vel[2]);
    const hCom = Math.max(0.3, com[1] - (bal.floorYMm / MM));
    const omega0 = Math.sqrt(GRAV / hCom);
    const xcom = [com[0] + vel[0] / omega0, com[2] + vel[2] / omega0];
    const xcomMarginMm = bal.poly ? mm(signedDistToPoly(xcom[0], xcom[1], bal.poly)) : null;
    const airborne = bal.support === 'none';
    let state = 'Standing';
    if (airborne) state = vel[1] > 0.2 ? 'Jumping' : 'Falling';
    else if (speed > 2.5) state = 'Running';
    else if (speed > 0.4) state = 'Walking';
    else if (bal.contact.length === 1 && speed > 0.1) state = 'Walking';
    // Landing = vừa chạm đất sau khi bay (frame trước airborne)
    let prevAir = false;
    if (k > 0) { const pb = balanceOf(sc, POSE.sample(sc, anim, k - 1)); prevAir = pb.ok && pb.support === 'none'; }
    if (!airborne && prevAir) state = 'Landing';
    return { ok: true, frame: k, state, support: bal.support, contact: bal.contact,
      marginMm: bal.marginMm, xcomMarginMm, xcom: xcom.map(v => +v.toFixed(4)),
      comVelMps: vel.map(v => +v.toFixed(3)), speedMps: +speed.toFixed(3),
      omega0: +omega0.toFixed(3), inside: bal.inside,
      dynamicallyStable: state === 'Standing' ? !!bal.inside : (xcomMarginMm != null ? xcomMarginMm > -50 : false) };
  }
  /* Momentum Analyzer (§7.3): vận tốc/gia tốc COM, động lượng tuyến tính
     (theo tỉ lệ khối lượng — không cần cân nặng thật) + động lượng góc
     quanh COM từ các đầu chi (tay/chân/đầu). */
  function momentumOf(sc, anim, k, comHist) {
    const n = anim.n, fps = anim.fps || 30;
    const kp = clamp(k - 1, 0, n - 1), kn = clamp(k + 1, 0, n - 1);
    const dt = (kn - kp) / fps || 1 / fps;
    const com = comHist[k], comP = comHist[kp], comN = comHist[kn];
    if (!com || !comP || !comN) return { ok: false, missing: ['thiếu quỹ đạo COM'] };
    const vel = [(comN[0] - comP[0]) / dt, (comN[1] - comP[1]) / dt, (comN[2] - comP[2]) / dt];
    const acc = [(comN[0] - 2 * com[0] + comP[0]) / (dt * dt), (comN[1] - 2 * com[1] + comP[1]) / (dt * dt), (comN[2] - 2 * com[2] + comP[2]) / (dt * dt)];
    const R = SK.roles(sc);
    const ends = [['hand_L', 'hand', 0.006], ['hand_R', 'hand', 0.006], ['foot_L', 'foot', 0.0145], ['foot_R', 'foot', 0.0145], ['head', 'head', 0.069]];
    let Lx = 0, Ly = 0, Lz = 0;
    for (const [role, , m] of ends) {
      const j = R[role]; if (j == null) continue;
      const pp = M.m4pos(SK.worldAt(sc, anim, kp)[j]), pn = M.m4pos(SK.worldAt(sc, anim, kn)[j]), pc = M.m4pos(SK.worldAt(sc, anim, k)[j]);
      const v = M.scl(M.sub(pn, pp), 1 / dt);
      const r = M.sub(pc, com);
      const cr = M.cross(r, v);
      Lx += m * cr[0]; Ly += m * cr[1]; Lz += m * cr[2];
    }
    const angMom = Math.hypot(Lx, Ly, Lz);
    return { ok: true, frame: k, velMps: vel.map(v => +v.toFixed(3)), speedMps: +Math.hypot(vel[0], vel[1], vel[2]).toFixed(3),
      vertVelMps: +vel[1].toFixed(3), accMps2: acc.map(v => +v.toFixed(2)), vertAccMps2: +acc[1].toFixed(2),
      linMomentum: vel.map(v => +v.toFixed(3)), angMomentum: +angMom.toFixed(4),
      angMomentumVec: [+Lx.toFixed(4), +Ly.toFixed(4), +Lz.toFixed(4)] };
  }
  /* Jump/Landing/Fall: đoạn bay, vận tốc chạm đất, độ gập gối khi đáp */
  function jumpLandingOf(sc, anim, comHist) {
    const n = anim.n, fps = anim.fps || 30;
    const air = [];
    for (let k = 0; k < n; k++) { const b = balanceOf(sc, POSE.sample(sc, anim, k)); air.push(b.ok && b.support === 'none'); }
    const segments = [];
    let k = 0;
    while (k < n) {
      if (!air[k]) { k++; continue; }
      let e = k; while (e + 1 < n && air[e + 1]) e++;
      segments.push({ start: k, end: e, frames: e - k + 1, durS: +((e - k + 1) / fps).toFixed(2) });
      k = e + 1;
    }
    const landings = segments.map(s => {
      const lk = Math.min(s.end + 1, n - 1);
      const m = momentumOf(sc, anim, lk, comHist);
      // độ gập gối tại frame đáp: góc đùi–cẳng
      const p = POSE.sample(sc, anim, lk), W = POSE.world(p), R = SK.roles(sc);
      let kneeFlexDeg = null;
      if (R.upperleg_L != null && R.lowerleg_L != null && R.foot_L != null) {
        const A = M.m4pos(W[R.upperleg_L]), B = M.m4pos(W[R.lowerleg_L]), C = M.m4pos(W[R.foot_L]);
        kneeFlexDeg = +(Math.acos(clamp(M.dot(M.norm(M.sub(B, A)), M.norm(M.sub(C, B))), -1, 1)) * R2D).toFixed(1);
      }
      // độ hạ hông 10 frame sau đáp (crouch)
      const hip0 = hipsWorldPos(sc, POSE.sample(sc, anim, lk));
      const hip1 = hipsWorldPos(sc, POSE.sample(sc, anim, Math.min(lk + 10, n - 1)));
      const crouchMm = (hip0 && hip1) ? mm(hip0[1] - hip1[1]) : null;
      return { airStart: s.start, airEnd: s.end, landingFrame: lk, impactVertVelMps: m.ok ? m.vertVelMps : null,
        kneeFlexAtLandingDeg: kneeFlexDeg, crouchNext10fMm: crouchMm };
    });
    return { ok: true, airSegments: segments, landings, airFrames: air.filter(Boolean).length };
  }

  /* ---------------- §7.4 Physics Correction — phát hiện đúng 8 loại (plan) ----------------
     Mỗi lỗi: {type, frames:[...], worstFrame, worstValue, unit, detail}.
     Ngưỡng đo được, ghi trong PARAMS; không lỗi nào "đoán mò" — đều có số. */
  function detectIssues(sc, anim, o = {}) {
    const P = Object.assign({}, PARAMS, o);
    const n = anim.n, fps = anim.fps || 30;
    const comHist = comTrajectory(sc, anim);
    const issues = [];
    const add = (type, frames, worstFrame, worstValue, unit, detail) => {
      if (frames.length) issues.push({ type, count: frames.length, frames, worstFrame, worstValue, unit, detail });
    };
    const R = SK.roles(sc);
    const soleH = [], contact = [];
    for (let k = 0; k < n; k++) { const b = balanceOf(sc, POSE.sample(sc, anim, k));
      soleH.push(b.ok ? b.feet : null); contact.push(b.ok ? b.contact : []); }
    // 1. Body Floating — chân cao hơn sàn ≥ floatMinMm, ≥ floatMinFrames liên tục,
    //    mà COM không bay lên/xuống theo đạn đạo (|v_y| < 0.5 m/s)
    {
      const frames = [];
      for (let k = 0; k < n; k++) {
        const b = balanceOf(sc, POSE.sample(sc, anim, k));
        if (!b.ok || b.support !== 'none') continue;
        const m = momentumOf(sc, anim, k, comHist);
        const minSole = Math.min(...b.feet.map(f => f.soleHeightMm));
        if (minSole > P.floatMinMm && m.ok && Math.abs(m.vertVelMps) < 0.5) frames.push(k);
      }
      let run = [], worst = -1, worstF = -1;
      const runs = [];
      for (const k of frames) { if (run.length && k !== run[run.length - 1] + 1) { runs.push(run); run = []; } run.push(k); }
      if (run.length) runs.push(run);
      const bad = runs.filter(r => r.length >= P.floatMinFrames).flat();
      if (bad.length) { for (const k of bad) { const b = balanceOf(sc, POSE.sample(sc, anim, k)); const v = Math.min(...b.feet.map(f => f.soleHeightMm)); if (v > worst) { worst = v; worstF = k; } }
        add('Body Floating', bad, worstF, +worst.toFixed(1), 'mm', 'chân lơ lửng trên sàn mà COM không theo đạn đạo (không phải nhảy)'); }
    }
    // 2. Foot Sliding — chân tiếp xúc trượt ngang > slideWarnMm/frame, hoặc 1 lần chạm trượt > 2% H
    {
      const frames = []; let worst = 0, worstF = -1;
      const fm = footMetrics(sc, anim);
      for (let k = 1; k < n; k++) for (const s of ['L', 'R']) {
        const fj = R['foot_' + s]; if (fj == null) continue;
        const W0 = SK.worldAt(sc, anim, k - 1), W1 = SK.worldAt(sc, anim, k);
        const a = M.m4pos(W0[fj]), b = M.m4pos(W1[fj]);
        const c0 = contact[k - 1].includes(s), c1 = contact[k].includes(s);
        const d = Math.hypot(b[0] - a[0], b[2] - a[2]) * MM;
        if (c0 && c1 && d > P.slideWarnMm) { frames.push(k); if (d > worst) { worst = d; worstF = k; } }
      }
      add('Foot Sliding', [...new Set(frames)], worstF, +worst.toFixed(1), 'mm/frame', 'trượt dài nhất 1 lần chạm: ' + fm.maxSlideMm + ' mm (ngưỡng ' + (P.slideRunWarnMm * fm.heightM * MM).toFixed(0) + ' mm)');
    }
    // 3. Unnatural Falling — đang rơi mà gia tốc dọc lệch g quá 3 m/s² (không đạn đạo)
    {
      const frames = []; let worst = 0, worstF = -1;
      for (let k = 1; k < n - 1; k++) { const b = balanceOf(sc, POSE.sample(sc, anim, k));
        if (!b.ok || b.support !== 'none') continue;
        const m = momentumOf(sc, anim, k, comHist);
        if (!m.ok) continue;
        const dev = Math.abs(m.vertAccMps2 - (-GRAV));
        if (dev > 3) { frames.push(k); if (dev > worst) { worst = dev; worstF = k; } } }
      add('Unnatural Falling', frames, worstF, +worst.toFixed(2), 'm/s² lệch g', 'rơi không theo gia tốc trọng trường −9,81 m/s²');
    }
    // 4. Incorrect Landing — đáp đất: gối gần thẳng (< 10° gập) + không hạ hông 10 frame sau
    {
      const jl = jumpLandingOf(sc, anim, comHist);
      const frames = []; let worst = null, worstF = -1;
      for (const L of jl.landings) {
        if (L.kneeFlexAtLandingDeg != null && L.kneeFlexAtLandingDeg < 10 && (L.crouchNext10fMm == null || L.crouchNext10fMm < 20)) {
          frames.push(L.landingFrame); if (worst == null || L.kneeFlexAtLandingDeg < worst) { worst = L.kneeFlexAtLandingDeg; worstF = L.landingFrame; } }
      }
      add('Incorrect Landing', frames, worstF, worst, '° gập gối lúc đáp', 'đáp bằng chân thẳng, không gập gối/hạ hông giảm chấn');
    }
    // 5. Sudden Rotation — tốc độ xoay khớp > 1200°/s (ngưỡng SOLVE.quality)
    {
      const frames = []; let worst = 0, worstF = -1, worstJ = '';
      for (let k = 1; k < n; k++) for (const j of sc.joints) {
        const tr = anim.tracks.get(j); if (!tr || !tr.r) continue;
        const a = Array.from(tr.r.subarray(k * 4, k * 4 + 4)), b = Array.from(tr.r.subarray((k - 1) * 4, k * 4));
        const v = M.qangle(a, b) * R2D * fps;
        if (v > P.spinWarnDegS) { frames.push(k); if (v > worst) { worst = v; worstF = k; worstJ = sc.nodes[j].name; } }
      }
      add('Sudden Rotation', [...new Set(frames)], worstF, Math.round(worst), '°/s', 'lớn nhất: ' + worstJ);
    }
    // 6. Unstable Pose — margin < 0 khi đứng 2 chân (COM ngoài polygon)
    {
      const frames = []; let worst = 0, worstF = -1;
      for (let k = 0; k < n; k++) { const b = balanceOf(sc, POSE.sample(sc, anim, k));
        if (!b.ok || b.support !== 'double' || b.marginMm == null) continue;
        if (b.marginMm < P.balanceMarginWarnMm) { frames.push(k); if (b.marginMm < worst) { worst = b.marginMm; worstF = k; } } }
      add('Unstable Pose', frames, worstF, +worst.toFixed(1), 'mm margin', 'COM ngoài đa giác chân trụ khi đứng 2 chân');
    }
    // 7. Incorrect Weight Transfer — lúc chân mới chạm đất, COM không dồn về chân trụ mới
    {
      const frames = []; let worst = 0, worstF = -1;
      for (let k = 1; k < n; k++) for (const s of ['L', 'R']) {
        if (contact[k].includes(s) && !contact[k - 1].includes(s)) {
          const b = balanceOf(sc, POSE.sample(sc, anim, k));
          if (!b.ok || b.marginMm == null) continue;
          // COM còn nằm ngoài polygon về phía chân cũ (margin âm sâu) ngay lúc đổi chân
          if (b.marginMm < -50) { frames.push(k); if (-b.marginMm > worst) { worst = -b.marginMm; worstF = k; } }
        }
      }
      add('Incorrect Weight Transfer', [...new Set(frames)], worstF, +worst.toFixed(1), 'mm ngoài polygon', 'đổi chân trụ mà trọng tâm chưa chuyển sang chân mới');
    }
    // 8. Unnatural Jump Arc — quỹ đạo COM lúc bay lệch parabol (fit bậc 2, dư > 20 mm)
    {
      const jl = jumpLandingOf(sc, anim, comHist);
      const frames = []; let worst = 0, worstF = -1;
      for (const s of jl.airSegments) {
        if (s.frames < 5) continue;
        const xs = [], ys = [];
        for (let k = s.start; k <= s.end; k++) { xs.push(k - s.start); ys.push(comHist[k][1]); } // t lấy từ 0: fit không bị ill-conditioned (bản cũ t = số frame tuyệt đối → dư 3,4e6 mm giả)
        const yRange = Math.max(...ys) - Math.min(...ys);
        if (yRange < 0.05) continue; // bay mà COM gần như không đổi cao = không phải nhảy thật
        // fit y = a·t² + b·t + c (bình phương tối thiểu, t = frame từ đầu đoạn bay)
        const n3 = xs.length; let Sx = 0, Sx2 = 0, Sx3 = 0, Sx4 = 0, Sy = 0, Sxy = 0, Sx2y = 0;
        for (let i = 0; i < n3; i++) { const x = xs[i], y = ys[i]; Sx += x; Sx2 += x * x; Sx3 += x * x * x; Sx4 += x * x * x * x; Sy += y; Sxy += x * y; Sx2y += x * x * y; }
        // giải hệ 3×3 bằng Cramer (đủ cho fit parabol)
        const det = (a, b, c, d, e, f, g, h, i) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
        const D = det(n3, Sx, Sx2, Sx, Sx2, Sx3, Sx2, Sx3, Sx4);
        let resid = 0;
        if (Math.abs(D) > 1e-9) {
          const a = det(Sy, Sx, Sx2, Sxy, Sx2, Sx3, Sx2y, Sx3, Sx4) / D;
          const bb = det(n3, Sy, Sx2, Sx, Sxy, Sx3, Sx2, Sx2y, Sx4) / D;
          const cc = det(n3, Sx, Sy, Sx, Sx2, Sxy, Sx2, Sx3, Sx2y) / D;
          // parabol đạn đạo thật: a ≈ −g/2·(1/fps)² ≈ −0,0054 m/frame² @30fps, a < 0.
          // a dương hoặc |a| lệch > 10× là fit vỡ (đoạn bay quá ngắn/dẹt) → bỏ qua, không báo số vô lý.
          const aExp = -GRAV / 2 / (fps * fps);
          if (a >= 0 || Math.abs(a / aExp) > 10 || Math.abs(a / aExp) < 0.1) continue;
          for (let i = 0; i < n3; i++) { const pred = a * xs[i] * xs[i] + bb * xs[i] + cc; resid = Math.max(resid, Math.abs(ys[i] - pred) * MM); }
          if (resid > 20) { for (let k = s.start; k <= s.end; k++) frames.push(k); if (resid > worst) { worst = resid; worstF = Math.round((s.start + s.end) / 2); } }
        }
      }
      add('Unnatural Jump Arc', [...new Set(frames)], worstF, +worst.toFixed(1), 'mm lệch parabol', 'quỹ đạo COM lúc bay không theo parabol đạn đạo');
    }
    return { ok: true, issues, comHist, totalFrames: n, fps,
      counts: Object.fromEntries(issues.map(i => [i.type, i.count])) };
  }
  /* ---------------- §7 AUTO PHYSICS — phân tích từng frame, đúng 10 bước spec ----------------
     (1) tỉ lệ cơ thể → (2) COM → (3) tiếp xúc sàn → (4) momentum →
     (5) chuyển động không tự nhiên → (6) vấn đề thăng bằng → (7) sửa tư thế →
     (8) chuyển tiếp believable → (9) giữ ý đồ animation → (10) so sánh trước/sau.
     Mỗi bước đều có số đo + hiển thị được (trả về theo frame + tổng hợp). */
  function analyzeClip(sc, anim, o = {}) {
    const P = Object.assign({}, PARAMS, o);
    const n = anim.n, fps = anim.fps || 30;
    const det = detectIssues(sc, anim, P);
    const comHist = det.comHist;
    const frames = [];
    let balFail = 0, contactFrames = 0;
    for (let k = 0; k < n; k++) {
      const p = POSE.sample(sc, anim, k);
      const bal = balanceOf(sc, p);
      const mom = momentumOf(sc, anim, k, comHist);
      const dyn = dynamicStabilityOf(sc, anim, k, comHist);
      const fl = hasFOOTLOCK() ? FOOTLOCK.measurePenetration(sc, p) : { ok: false };
      if (bal.ok && bal.support === 'double' && bal.marginMm != null && bal.marginMm < 0) balFail++;
      if (bal.ok && bal.support !== 'none') contactFrames++;
      frames.push({ frame: k, timeS: +(k / fps).toFixed(3),
        step1_proportions: { hipHeightM: +hipHeight(sc).toFixed(3), limbs: limbLens(sc) },
        step2_com: bal.ok ? { com: bal.com, heightMm: bal.comHeightMm } : null,
        step3_contact: bal.ok ? { support: bal.support, contact: bal.contact, soleMm: bal.feet ? bal.feet.map(f => f.soleHeightMm) : null, floorYMm: bal.floorYMm } : null,
        step4_momentum: mom.ok ? { speedMps: mom.speedMps, vertVelMps: mom.vertVelMps, vertAccMps2: mom.vertAccMps2, angMomentum: mom.angMomentum } : null,
        step5_unnatural: det.issues.filter(i => ['Sudden Rotation', 'Unnatural Falling', 'Unnatural Jump Arc'].includes(i.type) && i.frames.includes(k)).map(i => i.type),
        step6_balance: dyn.ok ? { state: dyn.state, marginMm: dyn.marginMm, xcomMarginMm: dyn.xcomMarginMm, stable: dyn.dynamicallyStable } : null,
        step7_correction: null, // điền ở applyPhysicsCorrections
        step8_transition: null,
        step9_intent: null,
        step10_compare: null,
        penMm: fl.ok ? fl.maxMm : null });
    }
    const fm = footMetrics(sc, anim);
    const popMax = (() => { let m = 0; for (let k = 1; k < n; k++) for (const j of sc.joints) { const tr = anim.tracks.get(j); if (!tr || !tr.r) continue;
      m = Math.max(m, M.qangle(Array.from(tr.r.subarray(k * 4, k * 4 + 4)), Array.from(tr.r.subarray((k - 1) * 4, k * 4))) * R2D); } return +m.toFixed(2); })();
    return { ok: true, frames, issues: det.issues, counts: det.counts,
      summary: { frames: n, fps, durationS: +((n - 1) / fps).toFixed(2),
        balanceFailFrames: balFail, contactFrames, maxSinkMm: fm.maxSinkMm, maxSlideMm: fm.maxSlideMm,
        popMaxDeg: popMax, issueTypes: det.issues.length,
        worstIssues: det.issues.map(i => i.type + ' ×' + i.count + ' (tệ nhất ' + i.worstValue + ' ' + i.unit + ' @f' + i.worstFrame + ')') } };
  }
  /* Ground Projection (sửa "Body Floating" — thuật toán sửa QA #8): hạ hông
     theo Y để đế thấp nhất chạm sàn, chỉ khi bay NHẸ (đế thấp nhất 5–100 mm
     trên sàn) và COM gần như không bay lên/xuống (|v_y| < 0,5 m/s). Nhảy thật
     (đế > 100 mm hoặc đang bay lên/xuống nhanh) KHÔNG hạ — giữ nguyên.
     Hạ hông là tịnh tiến gốc: chân dịch xuống cùng lượng, góc khớp không đổi
     nên không gãy chân; chân đang vung vẫn ở trên không. Trả clip mới. */
  function groundProject(sc, anim, o = {}) {
    const P = Object.assign({}, PARAMS, o);
    const R = SK.roles(sc), n = anim.n;
    if (R.hips == null || R.foot_L == null || R.foot_R == null) return { ok: false, missing: ['thiếu hông/chân'] };
    const comHist = comTrajectory(sc, anim);
    const fps = anim.fps || 30;
    const out = POSE.restAnim(sc, n, fps, anim.name + '_ground');
    out.meta = Object.assign({}, anim.meta || {}, { procedural: anim.meta ? !!anim.meta.procedural : false, groundProjected: true });
    let framesProjected = 0, maxDropMm = 0, totalDropMm = 0;
    for (let k = 0; k < n; k++) {
      const p = POSE.sample(sc, anim, k);
      const bal = balanceOf(sc, p);
      let dropMm = 0;
      if (bal.ok && bal.support === 'none' && bal.feet && bal.feet.length) {
        const minSole = Math.min(...bal.feet.map(f => f.soleHeightMm));
        const kp = Math.max(0, k - 1), kn = Math.min(n - 1, k + 1);
        const dt = (kn - kp) / fps || 1 / fps;
        const vy = comHist[kp] && comHist[kn] ? Math.abs((comHist[kn][1] - comHist[kp][1]) / dt) : 0;
        if (minSole > 5 && minSole <= 100 && vy < 0.5) {
          dropMm = minSole;
          p.t[R.hips] = [p.t[R.hips][0], p.t[R.hips][1] - dropMm / MM, p.t[R.hips][2]];
          framesProjected++; maxDropMm = Math.max(maxDropMm, dropMm); totalDropMm += dropMm;
        }
      }
      POSE.writeFrame(out, k, p);
    }
    return { ok: true, anim: out, framesProjected, maxDropMm: +maxDropMm.toFixed(1),
      meanDropMm: framesProjected ? +(totalDropMm / framesProjected).toFixed(1) : 0 };
  }
  function applyPhysicsCorrections(sc, anim, analysis, o = {}) {
    const P = Object.assign({}, PARAMS, o);
    const n = anim.n;
    const out = POSE.restAnim(sc, n, anim.fps, anim.name + '_physfix');
    out.meta = Object.assign({}, anim.meta || {}, { procedural: anim.meta ? !!anim.meta.procedural : false, physicsCorrected: true });
    // Neo chân lấy từ clip GỐC (trước mọi sửa) — sau khi làm mượt, khóa chân
    // đã sửa về đúng neo gốc: chân trụ không được dịch theo hip-shift/smooth.
    const origAnchors = (() => { try { return detectContactAnchors(sc, anim, {}); } catch (e) { return { ok: false, error: e.message }; } })();
    const applied = { hipShiftFrames: 0, hipShiftMaxMm: 0, floorClampedFrames: 0, smoothedJoints: 0, groundProjectedFrames: 0, groundMaxDropMm: 0 };
    for (let k = 0; k < n; k++) {
      const p = POSE.sample(sc, anim, k);
      const fr = analysis.frames[k];
      let shiftMm = 0;
      if (fr.step6_balance && fr.step6_balance.state === 'Standing' && fr.step6_balance.marginMm != null && fr.step6_balance.marginMm < 0) {
        const bal = balanceOf(sc, p);
        if (bal.ok && bal.centroid) {
          const dx = bal.centroid[0] - bal.com[0], dz = bal.centroid[1] - bal.com[2];
          const len = Math.hypot(dx, dz) * MM;
          const use = Math.min(len, P.balanceMaxShiftMm) / MM;
          if (use > 0.001) {
            const r = shiftHipsKeepFeet(sc, p, dx / (len / MM || 1) * use, dz / (len / MM || 1) * use);
            if (r.ok) { shiftMm = r.movedMm; applied.hipShiftFrames++; applied.hipShiftMaxMm = Math.max(applied.hipShiftMaxMm, shiftMm); }
          }
        }
      }
      if (hasFOOTLOCK()) {
        try { const r = FOOTLOCK.floorClamp(sc, p, { floor: true });
          if (r.ok && r.clamped && r.clamped.length) applied.floorClampedFrames++; } catch (e) {}
      }
      fr.step7_correction = { hipShiftMm: +shiftMm.toFixed(1), floorClamped: applied.floorClampedFrames > 0 };
      POSE.writeFrame(out, k, p);
    }
    // (b2) ground projection: hạ hông cho chân bay nhẹ chạm sàn (walk nguồn
    // bay 22–97 mm cả clip — FLOOR clamp chỉ sửa chân CHÌM, không sửa chân BAY)
    let gp = null;
    try { gp = groundProject(sc, out, {}); if (gp.ok) { out.tracks = gp.anim.tracks; applied.groundProjectedFrames = gp.framesProjected; applied.groundMaxDropMm = gp.maxDropMm; } } catch (e) { gp = { ok: false, error: e.message }; }
    // (c) làm mượt Gauss σ=1 khử pop/xoay đột ngột, RỒI (d) khóa chân về neo
    // GỐC (force — neo là vị trí chân gốc, không phải đặc tính nguồn) + FLOOR.
    // Thứ tự này bắt buộc: smooth và hip-shift đều dịch chân; khóa cuối cùng
    // mới giữ chân trụ đứng yên (bản cũ khóa trước smooth → trượt tăng:
    // punch 144,7 → 210,2 mm, sword 1117 → 2008 mm).
    if (P.physicsSmoothSigma !== false) {
      const sigma = P.physicsSmoothSigma || 1.0;
      try { SOLVE.gaussTracks(out.tracks, n, sigma); applied.smoothedJoints = sc.joints.length; } catch (e) {}
    }
    let slideNote = null;
    try { slideNote = lockFeetToClip(sc, out, { anchors: origAnchors.ok ? origAnchors : null, force: true }); } catch (e) { slideNote = { ok: false, error: e.message }; }
    if (hasFOOTLOCK()) { try { FOOTLOCK.applyToClip(sc, out, {}); } catch (e) {} }
    // (8) chuyển tiếp believable: đo pop trước/sau; (9) giữ ý đồ: lệch khớp TB
    const before = analysis.summary;
    const afterA = analyzeClip(sc, out, P);
    const after = afterA.summary;
    let intentDeg = 0, intentN = 0;
    for (const j of sc.joints) { const t0 = anim.tracks.get(j), t1 = out.tracks.get(j); if (!t0 || !t0.r || !t1 || !t1.r) continue;
      for (let k = 0; k < n; k += Math.max(1, Math.floor(n / 20))) { intentDeg += M.qangle(Array.from(t0.r.subarray(k * 4, k * 4 + 4)), Array.from(t1.r.subarray(k * 4, k * 4 + 4))) * R2D; intentN++; } }
    const intentMeanDeg = intentN ? +(intentDeg / intentN).toFixed(2) : null;
    const beforeAfter = [
      { metric: 'Trượt chân tối đa (mm)', before: before.maxSlideMm, after: after.maxSlideMm },
      { metric: 'Chìm sàn tối đa (mm)', before: before.maxSinkMm, after: after.maxSinkMm },
      { metric: 'Frame mất thăng bằng', before: before.balanceFailFrames, after: after.balanceFailFrames },
      { metric: 'Pop lớn nhất (°/frame)', before: before.popMaxDeg, after: after.popMaxDeg },
      { metric: 'Số loại lỗi physics', before: before.issueTypes, after: after.issueTypes },
      { metric: 'Lệch khớp TB do sửa (°) — giữ ý đồ', before: '—', after: intentMeanDeg } ];
    return { ok: true, anim: out, applied, slideNote, beforeAfter, intentMeanDeg,
      beforeSummary: before, afterSummary: after, afterIssues: afterA.issues };
  }
  /* ---------------- §7.5 Physics Visualization — dữ liệu vẽ ----------------
     Đội tích hợp vẽ: COM = VIEW.overlay.big (đỏ), trail = lines (cam),
     support polygon = lines (xanh lá), vector trọng lực/vận tốc = lines,
     tiếp xúc chân = points (xanh lá khi chạm). Không vẽ trực tiếp ở đây. */
  function vizData(sc, anim, k, comHist) {
    const p = POSE.sample(sc, anim, k);
    const bal = balanceOf(sc, p);
    const mom = momentumOf(sc, anim, k, comHist || comTrajectory(sc, anim));
    const dyn = dynamicStabilityOf(sc, anim, k, comHist || comTrajectory(sc, anim));
    const out = { frame: k, com: bal.ok ? bal.com : null, comGround: bal.ok ? bal.comGround : null,
      marginMm: bal.ok ? bal.marginMm : null, support: bal.ok ? bal.support : null, contact: bal.ok ? bal.contact : [],
      poly: bal.ok ? bal.poly : null, state: dyn.ok ? dyn.state : null, xcom: dyn.ok ? dyn.xcom : null,
      xcomMarginMm: dyn.ok ? dyn.xcomMarginMm : null,
      velMps: mom.ok ? mom.velMps : null, accMps2: mom.ok ? mom.accMps2 : null,
      gravityVec: bal.ok ? [bal.com[0], bal.com[1], bal.com[2], bal.com[0], bal.com[1] - 0.3, bal.com[2]] : null,
      trail: null, overlays: null };
    // trail COM ±15 frame + overlay theo đúng định dạng VIEW.overlay
    const hist = comHist || comTrajectory(sc, anim);
    const trail = [];
    for (let q = Math.max(0, k - 15); q <= Math.min(anim.n - 1, k + 15); q++) if (hist[q]) trail.push(hist[q]);
    out.trail = trail;
    const ov = { lines: [], handles: [], big: [], points: [] };
    if (bal.ok && bal.com) ov.big.push([...bal.com, 1, 0.2, 0.2, 1]);
    if (dyn.ok && dyn.xcom) ov.handles.push([dyn.xcom[0], bal.com[1], dyn.xcom[1], 1, 0.8, 0.2, 1]);
    if (bal.ok && bal.poly) for (let i = 0; i < bal.poly.length; i++) { const a = bal.poly[i], b = bal.poly[(i + 1) % bal.poly.length];
      ov.lines.push([[a[0], (bal.floorYMm / MM) + 0.002, a[1], 0.2, 1, 0.4, 0.8], [b[0], (bal.floorYMm / MM) + 0.002, b[1], 0.2, 1, 0.4, 0.8]]); }
    if (mom.ok && bal.ok) { const c = bal.com, v = mom.velMps;
      ov.lines.push([[c[0], c[1], c[2], 0.3, 0.8, 1, 0.8], [c[0] + v[0] * 0.3, c[1] + v[1] * 0.3, c[2] + v[2] * 0.3, 0.3, 0.8, 1, 0.8]]); }
    if (bal.ok) { const R = SK.roles(sc), W = POSE.world(p);
      for (const s of bal.contact) { const fj = R['foot_' + s]; if (fj == null) continue;
        const a = M.m4pos(W[fj]); ov.points.push([a[0], (bal.floorYMm / MM), a[2], 0.2, 1, 0.4, 1]); } }
    out.overlays = ov;
    return out;
  }

  /* ======================================================================
     PART 06 — AI AUTO POSE (sau physics — Part 20 #14)
     Pose Pipeline đủ các khâu trong plan:
     1 Input Prompt → 2 Understand Intent → 3 Generate Pose → 4 Map To
     Skeleton → 5 Solve IK → 6 Validate Joint Limits → 7 Analyze Balance →
     8 Correct Pose → 9 Preview → 10 Save Pose.
     Text-to-Pose = BẢNG prompt→tư thế (procedural, ghi rõ — KHÔNG phải AI).
     Image/Video-to-Pose chỉ qua MediaPipe thật (MOCAP/MOCAP2); không có
     ảnh/video thì trả {ok:false, reason:'chưa có'} — không bịa tư thế.
     ====================================================================== */
  /* Giới hạn khớp (° gập, theo AAOS + hand_forms.json ROM) — để validate */
  const JOINT_LIMITS = {
    upperleg_L: { flex: 120, ext: 20 }, upperleg_R: { flex: 120, ext: 20 },
    lowerleg_L: { flex: 150, ext: 0 }, lowerleg_R: { flex: 150, ext: 0 },
    upperarm_L: { flex: 180, ext: 60 }, upperarm_R: { flex: 180, ext: 60 },
    lowerarm_L: { flex: 150, ext: 0 }, lowerarm_R: { flex: 150, ext: 0 },
    spine: { flex: 60, ext: 25 }, chest: { flex: 40, ext: 20 },
    neck: { flex: 60, ext: 70 }, head: { flex: 60, ext: 70 },
    foot_L: { flex: 50, ext: 30 }, foot_R: { flex: 50, ext: 30 },
    hand_L: { flex: 80, ext: 70 }, hand_R: { flex: 80, ext: 70 } };
  /* góc gập của 1 khớp 3 điểm (độ): góc giữa 2 đoạn xương — 0 = thẳng, >0 = gập */
  function jointFlexDeg(sc, p, uRole, lRole, eRole) {
    const R = SK.roles(sc), W = POSE.world(p);
    if (R[uRole] == null || R[lRole] == null || R[eRole] == null) return null;
    const A = M.m4pos(W[R[uRole]]), B = M.m4pos(W[R[lRole]]), C = M.m4pos(W[R[eRole]]);
    return +(Math.acos(clamp(M.dot(M.norm(M.sub(B, A)), M.norm(M.sub(C, B))), -1, 1)) * R2D).toFixed(1);
  }
  function validateJointLimits(sc, p) {
    const checks = [];
    const pairs = [['upperleg_L', 'lowerleg_L', 'foot_L'], ['upperleg_R', 'lowerleg_R', 'foot_R'],
      ['upperarm_L', 'lowerarm_L', 'hand_L'], ['upperarm_R', 'lowerarm_R', 'hand_R']];
    for (const [u, l, e] of pairs) {
      const v = jointFlexDeg(sc, p, u, l, e);
      if (v == null) continue;
      const lim = JOINT_LIMITS[l] || { flex: 150, ext: 0 };
      checks.push({ joint: l, flexDeg: v, limitFlexDeg: lim.flex, ok: v <= lim.flex + 0.5 && v >= -lim.ext - 0.5,
        detail: v > lim.flex ? 'gập quá giới hạn ' + lim.flex + '°' : v < -lim.ext ? 'duỗi ngược quá ' + lim.ext + '°' : 'trong giới hạn' });
    }
    // cột sống / cổ: góc nghiêng so với trục đứng
    const R = SK.roles(sc), W = POSE.world(p);
    if (R.hips != null && R.chest != null) {
      const up = M.norm(M.sub(M.m4pos(W[R.chest]), M.m4pos(W[R.hips])));
      const lean = +(Math.acos(clamp(up[1], -1, 1)) * R2D).toFixed(1);
      checks.push({ joint: 'spine', flexDeg: lean, limitFlexDeg: 60, ok: lean <= 60, detail: 'nghiêng thân ' + lean + '° so với trục đứng' });
    }
    return { ok: checks.every(c => c.ok), checks, violations: checks.filter(c => !c.ok) };
  }
  /* ---------------- 10 HÌNH TAY (hand_forms.json — AAOS/Buchholz) ----------------
     [MCP, PIP, DIP] độ; DIP ≈ 0,67×PIP (Buchholz); ngón cái {cmc_opp, mcp, ip}. */
  const HAND_FORMS = {
    fist: { label: 'Nắm đấm', index: [80, 95, 70], middle: [85, 100, 70], ring: [85, 100, 75], little: [90, 105, 75], thumb: { cmc_opp: 40, mcp: 30, ip: 40 }, spread: 0, tipPalmMm: 5 },
    palm_strike: { label: 'Chưởng mở / chưởng đánh', index: [0, 5, 0], middle: [0, 5, 0], ring: [0, 5, 0], little: [5, 10, 5], thumb: { cmc_opp: 30, mcp: 10, ip: 10 }, spread: 8, tipPalmMm: 90 },
    buddha_palm: { label: 'Phật chưởng', index: [0, 5, 0], middle: [0, 5, 0], ring: [0, 5, 0], little: [0, 5, 0], thumb: { cmc_opp: 20, mcp: 10, ip: 10 }, spread: 3, tipPalmMm: 90 },
    sword_finger: { label: 'Kiếm chỉ', index: [0, 0, 0], middle: [0, 0, 0], ring: [85, 100, 70], little: [90, 105, 75], thumb: { cmc_opp: 35, mcp: 20, ip: 25 }, spread: 12, tipPalmMm: 90 },
    tiger_claw: { label: 'Hổ trảo', index: [45, 60, 35], middle: [45, 60, 35], ring: [45, 60, 35], little: [50, 65, 40], thumb: { cmc_opp: 45, mcp: 20, ip: 30 }, spread: 18, tipPalmMm: 42 },
    eagle_claw: { label: 'Ưng trảo', index: [70, 90, 60], middle: [70, 90, 60], ring: [70, 90, 60], little: [75, 95, 65], thumb: { cmc_opp: 45, mcp: 35, ip: 55 }, spread: 8, tipPalmMm: 25 },
    dragon_claw: { label: 'Long trảo', index: [55, 75, 45], middle: [55, 75, 45], ring: [55, 75, 45], little: [60, 80, 50], thumb: { cmc_opp: 40, mcp: 25, ip: 35 }, spread: 12, tipPalmMm: 33 },
    crane_beak: { label: 'Hạc chủy / móc tay', index: [60, 90, 70], middle: [60, 90, 70], ring: [60, 90, 70], little: [65, 95, 75], thumb: { cmc_opp: 50, mcp: 45, ip: 60 }, spread: 0, tipPalmMm: 19 },
    rest_open: { label: 'Tay xòe thả lỏng', index: [5, 10, 5], middle: [5, 10, 5], ring: [5, 10, 5], little: [5, 10, 5], thumb: { cmc_opp: 30, mcp: 5, ip: 10 }, spread: 10, tipPalmMm: 88 },
    guard: { label: 'Tay thủ', index: [30, 45, 25], middle: [30, 45, 25], ring: [30, 45, 25], little: [35, 50, 30], thumb: { cmc_opp: 35, mcp: 20, ip: 25 }, spread: 5, tipPalmMm: 58 } };
  const FINGER_SEG_MM = { index: [43.0, 23.1, 15.8], middle: [47.7, 25.7, 17.5], ring: [44.4, 23.9, 16.3], little: [35.8, 19.3, 13.2] }; // Buchholz, tỉ lệ theo ngón giữa
  /* đo hình tay trên chuỗi ngón ẢO (FK phẳng): đầu ngón–lòng bàn tay (mm),
     tỉ lệ DIP/PIP, kiểm ROM. Rig không có xương ngón vẫn đo được số này. */
  function handFormMeasure(formId) {
    const f = HAND_FORMS[formId];
    if (!f) return { ok: false, missing: ['không có hình tay: ' + formId] };
    let worstRatioErr = 0; const fingers = {};
    for (const name of ['index', 'middle', 'ring', 'little']) {
      const [mcp, pip, dip] = f[name];
      const ratio = pip > 0 ? dip / pip : 0;
      worstRatioErr = Math.max(worstRatioErr, Math.abs(ratio - 0.67));
      // FK phẳng: gốc MCP tại (0,0), ngón dọc +Y, gập về +X (lòng bàn tay
      // nằm trong mặt phẳng y ≤ 0, dày ~30,7 mm → nửa dày 15,35 mm).
      const seg = FINGER_SEG_MM[name];
      let ang = (mcp) * D2R, x = 0, y = 0;
      const steps = [[mcp, seg[0]], [pip, seg[1]], [dip, seg[2]]];
      let a = Math.PI / 2; // hướng ngón ban đầu (+Y)
      for (const [flex, len] of steps) { a -= flex * D2R; x += Math.cos(a) * len; y += Math.sin(a) * len; }
      // đầu ngón–lòng bàn tay = khoảng cách đầu ngón tới TẤM lòng bàn tay
      // (hình chữ nhật x∈[−15,35, +15,35], y∈[−99,6, 0] mm, MCP tại gốc) —
      // bản cũ dùng |x| (sai: rest_open ra 16,8 mm thay vì 88,7 mm).
      const dx = Math.max(0, Math.abs(x) - 15.35), dy = y > 0 ? y : (y < -99.6 ? -99.6 - y : 0);
      fingers[name] = { tipMm: [+x.toFixed(1), +y.toFixed(1)], tipPalmMm: +Math.hypot(dx, dy).toFixed(1), dipPipRatio: +ratio.toFixed(2) };
    }
    const tipMid = fingers.middle.tipPalmMm;
    const romOk = ['index', 'middle', 'ring', 'little'].every(n => f[n][0] <= 90 && f[n][1] <= 100 && f[n][2] <= 80)
      && f.thumb.mcp <= 60 && f.thumb.ip <= 88;
    return { ok: true, form: formId, label: f.label,
      tipPalmMm: tipMid, targetMm: f.tipPalmMm, errMm: +(tipMid - f.tipPalmMm).toFixed(1),
      dipPipMeanRatio: +(['index', 'middle', 'ring', 'little'].reduce((s, k) => s + fingers[k].dipPipRatio, 0) / 4).toFixed(2),
      dipPipWorstErr: +worstRatioErr.toFixed(2), withinRom: romOk, fingers };
  }
  /* tìm xương ngón của rig (nếu có): tên chứa index/middle/ring/pinky/thumb,
     sắp theo chuỗi cha→con, mỗi ngón tối đa 3 đốt. */
  function fingerBones(sc, side) {
    const names = { index: /index/i, middle: /middle/i, ring: /ring/i, pinky: /pinky|little/i, thumb: /thumb/i };
    const out = {};
    for (const [finger, pat] of Object.entries(names)) {
      const js = sc.joints.filter(j => pat.test(sc.nodes[j].name) && SK.sideOf(sc.nodes[j].name) === side);
      js.sort((a, b) => SK.order(sc).indexOf(a) - SK.order(sc).indexOf(b));
      if (js.length) out[finger] = js.slice(0, 3);
    }
    return out;
  }
  /* áp hình tay lên rig: nếu có xương ngón thì xoay từng đốt quanh trục gập
     (trục = pháp tuyến lòng bàn tay × hướng ngón, đo từ tư thế hiện tại);
     nếu không có xương ngón → trả đo ảo + ghi rõ (không bịa xương). */
  function applyHandForm(p, sc, side, formId, blend = 1) {
    const f = HAND_FORMS[formId];
    if (!f) return { ok: false, missing: ['không có hình tay: ' + formId] };
    const fb = fingerBones(sc, side);
    const measured = handFormMeasure(formId);
    if (!Object.keys(fb).length) return { ok: false, missing: ['rig không có xương ngón (' + side + ') — hình tay chỉ đo được trên chuỗi ngón ảo'],
      virtual: measured, appliedJoints: 0 };
    const R = SK.roles(sc), W = POSE.world(p);
    const handJ = R['hand_' + side];
    const wrist = M.m4pos(W[handJ]);
    // pháp tuyến lòng bàn tay ≈ pháp tuyến mặt phẳng (cổ tay, MCP trỏ, MCP út)
    let palmN = [0, 0, 1];
    const idxJ = fb.index && fb.index[0], pkyJ = fb.pinky && fb.pinky[0];
    if (idxJ != null && pkyJ != null) {
      const n = M.cross(M.sub(M.m4pos(W[idxJ]), wrist), M.sub(M.m4pos(W[pkyJ]), wrist));
      if (M.len(n) > 1e-9) palmN = M.norm(n);
    }
    let applied = 0;
    for (const [finger, joints] of Object.entries(fb)) {
      const angles = finger === 'thumb' ? [f.thumb.mcp, f.thumb.ip, 0] : f[finger];
      if (!angles) continue;
      joints.forEach((j, seg) => {
        const ang = (angles[seg] || 0) * blend;
        if (Math.abs(ang) < 1e-6) return;
        const Wj = POSE.world(p), dir = M.norm(M.sub(M.m4pos(Wj[j]), wrist));
        const axis = M.norm(M.cross(palmN, dir));
        if (M.len(axis) < 1e-6) return;
        POSE.rotateWorld(p, j, axis, -ang * D2R);
        applied++;
      });
    }
    return { ok: true, form: formId, label: f.label, side, appliedJoints: applied, virtual: measured };
  }
  /* tay đổi hình trong đòn 3–8 frame (mở khi vung, khép lúc tiếp xúc):
     nội suy góc hình tay A→B trong nFrames (smoothstep). Trả bảng góc/frame. */
  function handMorph(formA, formB, nFrames) {
    const a = HAND_FORMS[formA], b = HAND_FORMS[formB];
    if (!a || !b) return { ok: false, missing: ['hình tay không có: ' + (!a ? formA : formB)] };
    const n = clamp(Math.round(nFrames || PARAMS.handTransitionFrames), 3, 8);
    const frames = [];
    for (let k = 0; k <= n; k++) {
      const t = M.smooth01(k / n), row = { frame: k, t: +t.toFixed(3) };
      for (const name of ['index', 'middle', 'ring', 'little'])
        row[name] = a[name].map((v, i) => +(v + (b[name][i] - v) * t).toFixed(1));
      row.thumb = { cmc_opp: +(a.thumb.cmc_opp + (b.thumb.cmc_opp - a.thumb.cmc_opp) * t).toFixed(1),
        mcp: +(a.thumb.mcp + (b.thumb.mcp - a.thumb.mcp) * t).toFixed(1), ip: +(a.thumb.ip + (b.thumb.ip - a.thumb.ip) * t).toFixed(1) };
      row.spread = +(a.spread + (b.spread - a.spread) * t).toFixed(1);
      frames.push(row);
    }
    return { ok: true, from: formA, to: formB, frames: n, table: frames };
  }
  /* tiếp xúc chân/tay: chân = đế giày so với sàn (mm); tay = khoảng cách
     bàn tay tới thân (đoạn hông→ngực + bán kính thân 0,14×H). */
  function footContactOf(sc, p, side) {
    const R = SK.roles(sc), W = POSE.world(p);
    if (R['foot_' + side] == null) return { ok: false, missing: ['không có bàn chân ' + side] };
    let floorY = 0;
    try { if (hasFOOTLOCK()) { const f = FOOTLOCK.floorHeight(sc); if (f.ok) floorY = f.floorY; } } catch (e) {}
    const ankle = M.m4pos(W[R['foot_' + side]]);
    // chiều cao cổ chân đo thật lúc nghỉ (cổ chân − sàn), không dùng 0,09×H;
    // đế = cổ chân; mũi = khớp toe THÔ (FOOTLOCK toeMm) — xem supportPolygon
    const W0 = SK.worldRest(sc);
    const ankleH = Math.max(0, M.m4pos(W0[R['foot_' + side]])[1] - floorY);
    let soleMm = mm(ankle[1] - ankleH - floorY);
    const tj = R['toe_' + side];
    if (tj != null) soleMm = Math.min(soleMm, mm(M.m4pos(W[tj])[1] - floorY));
    return { ok: true, side, soleHeightMm: +soleMm.toFixed(1), contact: soleMm < 5, floorYMm: mm(floorY) };
  }
  function handContactOf(sc, p, side) {
    const R = SK.roles(sc), W = POSE.world(p), H = SK.height(sc).h || 1.7;
    if (R['hand_' + side] == null || R.hips == null || R.chest == null) return { ok: false, missing: ['thiếu xương tay/thân'] };
    const hp = M.m4pos(W[R.hand_L ? R['hand_' + side] : R['hand_' + side]]);
    const A = M.m4pos(W[R.hips]), B = M.m4pos(W[R.chest]);
    const ab = M.sub(B, A), t = clamp(M.dot(M.sub(hp, A), ab) / Math.max(M.dot(ab, ab), 1e-9), 0, 1);
    const closest = M.add(A, M.scl(ab, t));
    const dMm = mm(M.dist(hp, closest) - 0.14 * H);
    return { ok: true, side, distToTorsoMm: +dMm.toFixed(1), contact: dMm < 30, note: 'tay chạm/xuyên thân khi dist < 0 mm (tay ngoài thân khi > 0)' };
  }

  /* ---------------- POSE LIBRARY (§6.4) + PRESETS ----------------
     Góc Euler cục bộ (độ, thứ tự XYZ) so với tư thế nghỉ — dữ liệu, không
     hardcode theo từng rig: áp qua SK.roles nên mọi rig Mixamo/Tripo/CMU
     đều dùng được. Quy ước trên mannequin (nghỉ = identity): chân đưa
     trước = upperleg X −θ, gập gối = lowerleg X +θ, tay buông = Z ∓78°,
     tay đưa trước = Y ∓90°, vung tay = X ∓θ, gập khuỷu = lowerarm X −θ,
     ngả thân trước = spine/chest X +θ. */
  const PRESETS = {
    idle_breath: { label: 'Idle — đứng thở', joints: { upperarm_L: [0, 0, -78], upperarm_R: [0, 0, 78], lowerarm_L: [-8, 0, 0], lowerarm_R: [-8, 0, 0] }, hips: [0, 0, 0], hands: { L: 'rest_open', R: 'rest_open' }, note: 'ĐỨNG THỞ — không đứng tấn, không hạ trọng tâm, tay buông tự nhiên.' },
    guard: { label: 'Thế thủ', joints: { spine: [8, 0, 0], upperarm_L: [0, -20, -55], lowerarm_L: [-55, 0, 0], upperarm_R: [0, 20, -50], lowerarm_R: [-70, 0, 0], upperleg_L: [-25, 0, 0], upperleg_R: [-25, 0, 0], lowerleg_L: [40, 0, 0], lowerleg_R: [40, 0, 0], foot_L: [-15, 0, 0], foot_R: [-15, 0, 0] }, hips: [0, -0.06, 0], hands: { L: 'guard', R: 'guard' }, note: 'Thế thủ Thiếu Lâm: gối hơi chùng, tay thủ trước ngực. Bàn chân xoay −15° để phẳng sàn (ống chân nghiêng +15°).' },
    walk_contact_L: { label: 'Đi — chạm đất chân trái', joints: { upperarm_L: [20, 0, -75], upperarm_R: [-20, 0, 75], upperleg_L: [-15, 0, 0], lowerleg_L: [15, 0, 0], foot_L: [0, 0, 0], upperleg_R: [20, 0, 0], lowerleg_R: [10, 0, 0], foot_R: [35, 0, 0] }, hips: [0, -0.01, 0], hands: { L: 'rest_open', R: 'rest_open' } },
    walk_passing: { label: 'Đi — chân lướt qua', joints: { upperarm_L: [5, 0, -75], upperarm_R: [-5, 0, 75], upperleg_L: [-5, 0, 0], lowerleg_L: [10, 0, 0], foot_L: [-5, 0, 0], upperleg_R: [10, 0, 0], lowerleg_R: [45, 0, 0], foot_R: [20, 0, 0] }, hips: [0, -0.01, 0], hands: { L: 'rest_open', R: 'rest_open' } },
    run_mid: { label: 'Chạy — giữa sải', joints: { spine: [12, 0, 0], upperarm_L: [-25, 0, -60], lowerarm_L: [-80, 0, 0], upperarm_R: [25, 0, 60], lowerarm_R: [-80, 0, 0], upperleg_L: [-45, 0, 0], lowerleg_L: [40, 0, 0], upperleg_R: [30, 0, 0], lowerleg_R: [70, 0, 0] }, hips: [0, 0.02, 0], hands: { L: 'fist', R: 'fist' }, airborne: true, note: 'Giữa sải chạy — chân sau rời đất (airborne đúng thiết kế).' },
    sprint_mid: { label: 'Chạy nhanh — giữa sải', joints: { spine: [18, 0, 0], upperarm_L: [-35, 0, -55], lowerarm_L: [-90, 0, 0], upperarm_R: [35, 0, 55], lowerarm_R: [-90, 0, 0], upperleg_L: [-60, 0, 0], lowerleg_L: [45, 0, 0], upperleg_R: [40, 0, 0], lowerleg_R: [80, 0, 0] }, hips: [0, 0.03, 0], hands: { L: 'fist', R: 'fist' }, airborne: true },
    jump_crouch: { label: 'Nhảy — lấy đà (chùng gối)', joints: { spine: [20, 0, 0], upperarm_L: [25, 0, -60], upperarm_R: [25, 0, 60], upperleg_L: [-55, 0, 0], upperleg_R: [-55, 0, 0], lowerleg_L: [95, 0, 0], lowerleg_R: [95, 0, 0], foot_L: [-40, 0, 0], foot_R: [-40, 0, 0] }, hips: [0, -0.30, 0], hands: { L: 'fist', R: 'fist' }, note: 'Chùng gối lấy đà: bàn chân −40° để phẳng sàn (ống chân nghiêng +40°); hông −0,30 m đo theo cổ chân thật (chân nghỉ nghiêng 3,3°).' },
    jump_air: { label: 'Nhảy — trên không', joints: { upperarm_L: [0, 0, 140], upperarm_R: [0, 0, -140], upperleg_L: [-30, 0, 0], lowerleg_L: [50, 0, 0], upperleg_R: [-20, 0, 0], lowerleg_R: [60, 0, 0] }, hips: [0, 0.25, 0], hands: { L: 'rest_open', R: 'rest_open' }, airborne: true, note: 'Trên không — không chân nào chạm đất (airborne đúng thiết kế).' },
    landing: { label: 'Tiếp đất', joints: { spine: [25, 0, 0], upperarm_L: [-20, 0, -60], upperarm_R: [-20, 0, 60], lowerarm_L: [-20, 0, 0], lowerarm_R: [-20, 0, 0], upperleg_L: [-60, 0, 0], upperleg_R: [-60, 0, 0], lowerleg_L: [100, 0, 0], lowerleg_R: [100, 0, 0], foot_L: [-40, 0, 0], foot_R: [-40, 0, 0] }, hips: [0, -0.34, 0], hands: { L: 'rest_open', R: 'rest_open' }, note: 'Tiếp đất: gập gối sâu + hạ hông giảm chấn; bàn chân −40° phẳng sàn.' },
    fall_pose: { label: 'Ngã — tư thế rơi', joints: { spine: [35, 0, 0], neck: [-20, 0, 0], upperarm_L: [0, 0, 100], upperarm_R: [0, 0, -100], upperleg_L: [-10, 0, 0], upperleg_R: [5, 0, 0], lowerleg_L: [15, 0, 0], lowerleg_R: [10, 0, 0], foot_L: [-5, 0, 0], foot_R: [-15, 0, 0] }, hips: [0, -0.01, 0], hands: { L: 'rest_open', R: 'rest_open' } },
    sword_R: { label: 'Kiếm — chém phải', joints: { spine: [10, -25, 0], chest: [0, -15, 0], upperarm_R: [-20, 30, -120], lowerarm_R: [-15, 0, 0], upperarm_L: [25, 0, -60], lowerarm_L: [-40, 0, 0], upperleg_R: [-70, 0, 0], lowerleg_R: [70, 0, 0], upperleg_L: [42, 0, 0], lowerleg_L: [20, 0, 0], foot_L: [20, 0, 0] }, hips: [0, -0.28, 0.05], hands: { L: 'guard', R: 'fist' }, note: 'Tay phải nắm chuôi kiếm (fist); tay trái thủ. Lunge sâu: chân trước gập 70°, chân sau duỗi 42° + gót nhấc.' },
    punch_R: { label: 'Đấm thẳng phải', joints: { spine: [5, -20, 0], upperarm_R: [0, 85, 15], lowerarm_R: [-5, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-70, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [10, 0, 0], lowerleg_L: [15, 0, 0], foot_R: [-10, 0, 0] }, hips: [0, -0.02, 0.03], hands: { L: 'guard', R: 'fist' } },
    palm_R: { label: 'Chưởng phải', joints: { spine: [5, -15, 0], upperarm_R: [0, 80, 10], lowerarm_R: [-10, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [10, 0, 0], lowerleg_L: [15, 0, 0], foot_R: [-10, 0, 0] }, hips: [0, -0.02, 0.03], hands: { L: 'guard', R: 'palm_strike' }, note: 'Cổ tay ngửa 20–30° (xem hand_forms palm_strike).' },
    kick_R: { label: 'Đá phải', joints: { spine: [-5, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperarm_R: [20, 0, 60], lowerarm_R: [-30, 0, 0], upperleg_R: [-75, 0, 0], lowerleg_R: [10, 0, 0], foot_R: [20, 0, 0], upperleg_L: [5, 0, 0], lowerleg_L: [5, 0, 0], foot_L: [-10, 0, 0] }, hips: [0, 0, 0], hands: { L: 'guard', R: 'fist' }, note: 'Chân đá KHÔNG khóa sàn — chỉ chân trụ mới khóa (giới hạn FOOTLOCK).' },
    bow: { label: 'Cúi chào', joints: { spine: [30, 0, 0], chest: [15, 0, 0], neck: [10, 0, 0], upperarm_L: [0, 0, -78], upperarm_R: [0, 0, 78] }, hips: [0, 0, 0], hands: { L: 'buddha_palm', R: 'buddha_palm' } },
    block: { label: 'Đỡ (block)', joints: { spine: [5, 0, 0], upperarm_L: [-30, -30, -45], lowerarm_L: [-90, 0, 0], upperarm_R: [-30, 30, 45], lowerarm_R: [-90, 0, 0], upperleg_L: [-12, 0, 0], upperleg_R: [-12, 0, 0], lowerleg_L: [20, 0, 0], lowerleg_R: [20, 0, 0], foot_L: [-8, 0, 0], foot_R: [-8, 0, 0] }, hips: [0, -0.02, 0], hands: { L: 'guard', R: 'guard' } },
    parry_R: { label: 'Gạt đỡ phải (parry)', joints: { spine: [5, -10, 0], upperarm_R: [-20, 60, 20], lowerarm_R: [-100, 0, 0], upperarm_L: [15, -20, -55], lowerarm_L: [-50, 0, 0], upperleg_L: [10, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [15, 0, 0], foot_L: [-25, 0, 0], foot_R: [15, 0, 0] }, hips: [0, -0.02, -0.03], hands: { L: 'guard', R: 'guard' } },
    hit_flinch: { label: 'Trúng đòn (hit)', joints: { spine: [-15, 0, 0], neck: [-15, 0, 0], upperarm_L: [-40, 0, -40], lowerarm_L: [-90, 0, 0], upperarm_R: [-40, 0, 40], lowerarm_R: [-90, 0, 0] }, hips: [0, -0.01, -0.02], hands: { L: 'guard', R: 'guard' } },
    death_lie: { label: 'Ngã xuống / chết (nằm)', joints: { spine: [-75, 0, 0], chest: [-10, 0, 0], upperarm_L: [0, 0, -85], upperarm_R: [0, 0, 85], upperleg_L: [-88, 0, 0], upperleg_R: [-88, 0, 0], lowerleg_L: [2, 0, 0], lowerleg_R: [2, 0, 0] }, hips: [0, -0.80, 0], hands: { L: 'rest_open', R: 'rest_open' }, note: 'Nằm ngửa — hông hạ 0,80 m, thân ngả −75°, chân duỗi ngang (không phải đứng).' },
    victory: { label: 'Chiến thắng', joints: { spine: [-8, 0, 0], neck: [-5, 0, 0], upperarm_L: [0, 0, 140], lowerarm_L: [-10, 0, 0], upperarm_R: [0, 0, -140], lowerarm_R: [-10, 0, 0], foot_L: [30, 0, 0], foot_R: [30, 0, 0] }, hips: [0, 0.05, 0], hands: { L: 'rest_open', R: 'rest_open' }, note: 'Nhón gót ăn mừng (foot +30° — mũi chân chạm sàn).' },
    dance_1: { label: 'Múa 1', joints: { spine: [5, 15, 0], upperarm_L: [0, 0, 120], upperarm_R: [0, -40, 60], lowerarm_R: [-30, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [10, 0, 0], lowerleg_L: [20, 0, 0], foot_L: [-5, 0, 0], foot_R: [-10, 0, 0] }, hips: [0.05, -0.03, 0], hands: { L: 'rest_open', R: 'rest_open' } },
    dance_2: { label: 'Múa 2', joints: { spine: [5, -15, 0], upperarm_L: [0, 40, -60], lowerarm_L: [-30, 0, 0], upperarm_R: [0, 0, -120], upperleg_L: [10, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_R: [20, 0, 0], foot_L: [-10, 0, 0], foot_R: [-5, 0, 0] }, hips: [-0.05, -0.03, 0], hands: { L: 'rest_open', R: 'rest_open' } },
    swim_reach: { label: 'Bơi — với tay', joints: { spine: [40, 0, 0], upperarm_L: [0, -60, 60], upperarm_R: [0, 60, -60], upperleg_L: [-35, 0, 0], upperleg_R: [-20, 0, 0], lowerleg_L: [50, 0, 0], lowerleg_R: [40, 0, 0] }, hips: [0, -0.1, 0], hands: { L: 'palm_strike', R: 'palm_strike' }, note: 'Tư thế bơi sải trên cạn (mô phỏng) — không có nước thật.' },
    climb_reach: { label: 'Leo — với tay', joints: { spine: [5, 0, 0], upperarm_L: [0, 0, 150], upperarm_R: [0, 0, -150], upperleg_L: [-50, 0, 0], lowerleg_L: [60, 0, 0], upperleg_R: [0, 0, 0], lowerleg_R: [10, 0, 0], foot_R: [-10, 0, 0] }, hips: [0, -0.01, 0], hands: { L: 'eagle_claw', R: 'eagle_claw' }, note: 'Tay bám kiểu ưng trảo (móc).' },
    dodge_L: { label: 'Né trái', joints: { spine: [5, 0, -12], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperarm_R: [-10, 20, 55], lowerarm_R: [-60, 0, 0], upperleg_L: [-12, 0, -15], upperleg_R: [-12, 0, 15], lowerleg_L: [20, 0, 0], lowerleg_R: [20, 0, 0], foot_L: [-8, 0, 0], foot_R: [-8, 0, 0] }, hips: [0.15, -0.03, 0], hands: { L: 'guard', R: 'guard' } },
    roll_ball: { label: 'Lộn — cuộn người', joints: { spine: [45, 0, 0], upperarm_L: [-40, 0, -40], lowerarm_L: [-100, 0, 0], upperarm_R: [-40, 0, 40], lowerarm_R: [-100, 0, 0], upperleg_L: [-70, 0, 0], upperleg_R: [-70, 0, 0], lowerleg_L: [100, 0, 0], lowerleg_R: [100, 0, 0], foot_L: [-30, 0, 0], foot_R: [-30, 0, 0] }, hips: [0, -0.35, 0], hands: { L: 'fist', R: 'fist' } },
    meditate: { label: 'Ngồi thiền', joints: { spine: [5, 0, 0], upperarm_L: [0, 0, -60], lowerarm_L: [-40, 0, 0], upperarm_R: [0, 0, 60], lowerarm_R: [-40, 0, 0], upperleg_L: [-75, 0, -25], upperleg_R: [-75, 0, 25], lowerleg_L: [149, 0, 0], lowerleg_R: [149, 0, 0] }, hips: [0, -0.68, 0], hands: { L: 'buddha_palm', R: 'buddha_palm' }, note: 'Ngồi xếp bằng — hông hạ 0,68 m, gối gập 149° (giới hạn 150°).' } };
  /* đặt chân chạm sàn sau khi áp preset: dịch hông theo Y để đế thấp nhất
     (= min đế gót/mũi 2 chân) chạm sàn; chỉ hiệu chỉnh nhỏ (≤30 mm mặc định)
     — lệch lớn hơn là góc preset sai, phải sửa góc, không giấu bằng dịch hông. */
  function groundPose(sc, p, o = {}) {
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['không có hông'] };
    let floorY = 0;
    try { if (hasFOOTLOCK()) { const f = FOOTLOCK.floorHeight(sc); if (f.ok) floorY = f.floorY; } } catch (e) {}
    const W = POSE.world(p), W0 = SK.worldRest(sc), H = SK.height(sc).h || 1.7;
    let minSole = Infinity;
    for (const s of ['L', 'R']) {
      const f = R['foot_' + s]; if (f == null) continue;
      // CHỈ đế cổ chân — mũi chúi xuống sàn là lỗi XOAY BÀN CHÂN (sửa bằng
      // foot X trong preset), không phải lỗi chiều cao hông: lấy cả mũi thì
      // groundPose nâng hông oan 20–50 mm và làm chân bay khỏi sàn.
      const ankleH = Math.max(0, M.m4pos(W0[f])[1] - floorY);
      const A = M.m4pos(W[f]);
      minSole = Math.min(minSole, A[1] - ankleH - floorY);
    }
    if (!isFinite(minSole)) return { ok: false, missing: ['không đo được đế chân'] };
    const maxCorr = o.maxCorrectionMm != null ? o.maxCorrectionMm / 1000 : 0.03;
    const shift = -minSole;
    if (Math.abs(shift) > maxCorr) return { ok: false, shiftMm: +mm(shift).toFixed(1), missing: ['độ lệch sàn ' + mm(shift).toFixed(0) + ' mm vượt giới hạn ±' + (maxCorr * 1000) + ' mm — cần sửa góc preset'] };
    p.t[R.hips] = [p.t[R.hips][0], p.t[R.hips][1] + shift, p.t[R.hips][2]];
    return { ok: true, shiftMm: +mm(shift).toFixed(1) };
  }
  /* Pose Library §6.4 — 12 mục chuẩn của plan */
  const POSE_LIBRARY = [
    { id: 'idle', label: 'Idle', preset: 'idle_breath', kind: 'pose' },
    { id: 'walk', label: 'Walk', preset: 'walk_contact_L', kind: 'pose' },
    { id: 'run', label: 'Run', preset: 'run_mid', kind: 'pose' },
    { id: 'jump', label: 'Jump', preset: 'jump_air', kind: 'pose' },
    { id: 'fall', label: 'Fall', preset: 'fall_pose', kind: 'pose' },
    { id: 'landing', label: 'Landing', preset: 'landing', kind: 'pose' },
    { id: 'attack', label: 'Attack', preset: 'punch_R', kind: 'pose' },
    { id: 'defense', label: 'Defense', preset: 'block', kind: 'pose' },
    { id: 'sword', label: 'Sword', preset: 'sword_R', kind: 'pose' },
    { id: 'martial', label: 'Martial Arts', preset: 'guard', kind: 'pose' },
    { id: 'death', label: 'Death', preset: 'death_lie', kind: 'pose' },
    { id: 'victory', label: 'Victory', preset: 'victory', kind: 'pose' } ];
  /* áp preset lên pose (angleScale: nhân hệ số cường độ; yawDeg: xoay cả người) */
  function applyPreset(sc, p, presetId, o = {}) {
    const pr = PRESETS[presetId];
    if (!pr) return { ok: false, missing: ['không có preset: ' + presetId] };
    const R = SK.roles(sc), scale = o.angleScale != null ? o.angleScale : 1;
    const appliedJoints = [], missingRoles = [];
    for (const [role, e] of Object.entries(pr.joints)) {
      const j = R[role];
      if (j == null) { missingRoles.push(role); continue; }
      POSE.setLocalEuler(p, j, e.map(v => v * scale));
      appliedJoints.push(j);
    }
    if (pr.hips) { const cur = p.t[R.hips]; if (cur) p.t[R.hips] = [cur[0] + pr.hips[0], cur[1] + pr.hips[1], cur[2] + pr.hips[2]]; }
    if (o.yawDeg) { const qy = M.qaxis([0, 1, 0], o.yawDeg * D2R); p.r[R.hips] = M.qmul(qy, p.r[R.hips]); }
    // chân chạm sàn (trừ preset airborne) — hiệu chỉnh nhỏ, lệch lớn thì báo
    let ground = null;
    if (!pr.airborne && o.ground !== false) { try { ground = groundPose(sc, p, o); } catch (e) { ground = { ok: false, missing: [e.message] }; } }
    const handRes = {};
    if (pr.hands) for (const s of ['L', 'R']) if (pr.hands[s]) { try { handRes[s] = applyHandForm(p, sc, s, pr.hands[s]); } catch (e) { handRes[s] = { ok: false, missing: [e.message] }; } }
    return { ok: true, preset: presetId, label: pr.label, appliedJoints, missingRoles, handRes, ground,
      note: pr.note || '', coverage: appliedJoints.length + '/' + Object.keys(pr.joints).length + ' khớp' };
  }
  /* ---------------- TEXT-TO-POSE (§5): bảng prompt→tư thế (procedural) ---------------- */
  const PROMPTS = [
    { keys: ['natural idle', 'idle', 'stand', 'standing', 'dung', 'dung yen', 'tho'], preset: 'idle_breath', motion: 'idle', label: 'Natural Idle — đứng thở' },
    { keys: ['running', 'run', 'sprint', 'chay', 'chay nhanh'], preset: 'run_mid', motion: 'run', label: 'Running' },
    { keys: ['walking', 'walk', 'di bo', 'di'], preset: 'walk_contact_L', motion: 'walk', label: 'Walk' },
    { keys: ['jumping', 'jump', 'nhay', 'nhay len'], preset: 'jump_air', motion: 'jump', label: 'Jumping' },
    { keys: ['sword attack', 'sword', 'kiem', 'chem kiem', 'attack sword'], preset: 'sword_R', motion: 'sword_attack', label: 'Sword Attack' },
    { keys: ['martial arts fighting', 'martial arts', 'fighting', 'fight', 'vo', 'vo thuat', 'danh nhau', 'the thu'], preset: 'guard', motion: 'martial_arts', label: 'Martial Arts Fighting' },
    { keys: ['landing', 'land', 'dap', 'tiep dat', 'dap dat'], preset: 'landing', motion: 'landing', label: 'Landing' },
    { keys: ['falling pose', 'falling', 'fall', 'nga', 'roi', 'te nga'], preset: 'fall_pose', motion: 'fall', label: 'Realistic Falling Pose' },
    { keys: ['punch', 'dam', 'dấm', 'punching'], preset: 'punch_R', motion: 'punch', label: 'Punch' },
    { keys: ['kick', 'da ', 'da chan', 'kicking'], preset: 'kick_R', motion: 'kick', label: 'Kick' },
    { keys: ['palm strike', 'palm', 'chuong', 'danh chuong'], preset: 'palm_R', motion: 'palm_strike', label: 'Palm Strike' },
    { keys: ['bow', 'cui', 'chao', 'cui chao'], preset: 'bow', motion: null, label: 'Bow' },
    { keys: ['block', 'do ', 'chan don', 'blocking'], preset: 'block', motion: 'block', label: 'Block' },
    { keys: ['parry', 'gat', 'gat do'], preset: 'parry_R', motion: 'parry', label: 'Parry' },
    { keys: ['dodge', 'ne', 'ne tranh'], preset: 'dodge_L', motion: 'dodge', label: 'Dodge' },
    { keys: ['roll', 'lon', 'lon nguoi'], preset: 'roll_ball', motion: 'roll', label: 'Roll' },
    { keys: ['victory', 'win', 'thang', 'chien thang'], preset: 'victory', motion: 'victory', label: 'Victory' },
    { keys: ['death', 'die', 'chet', 'nga xuong', 'nam xuong'], preset: 'death_lie', motion: 'death', label: 'Death' },
    { keys: ['hit', 'trung don', 'bi danh'], preset: 'hit_flinch', motion: 'hit', label: 'Hit Reaction' },
    { keys: ['dance', 'mua', 'nhay mua'], preset: 'dance_1', motion: 'dance', label: 'Dance' },
    { keys: ['swimming', 'swim', 'boi', 'boi loi'], preset: 'swim_reach', motion: 'swimming', label: 'Swimming' },
    { keys: ['climbing', 'climb', 'leo', 'leo nui'], preset: 'climb_reach', motion: 'climbing', label: 'Climbing' },
    { keys: ['meditate', 'thien', 'ngoi thien'], preset: 'meditate', motion: null, label: 'Meditate' } ];
  function matchPrompt(text) {
    const t = String(text || '').toLowerCase().replace(/[.,!?;:"'()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return { ok: false, missing: ['prompt trống'] };
    let best = null, bestScore = 0;
    for (const pr of PROMPTS) {
      let s = 0;
      for (const k of pr.keys) if (t.includes(k)) s += k.split(' ').length + 1;
      if (s > bestScore) { bestScore = s; best = pr; }
    }
    if (!best) return { ok: false, missing: ['không khớp prompt mẫu nào'], suggestions: PROMPTS.slice(0, 7).map(p => p.label) };
    const alts = PROMPTS.filter(p => p !== best).slice(0, 3).map(p => p.label);
    return { ok: true, entry: best, score: bestScore, normalized: t, alternatives: alts };
  }
  /* Text-to-Pose: trả pose trên tư thế nghỉ + số đo (procedural — KHÔNG phải AI) */
  function textToPose(text, sc, o = {}) {
    const m = matchPrompt(text);
    if (!m.ok) return Object.assign({ procedural: true, engine: 'prompt-table (procedural — không phải AI)' }, m);
    const p = POSE.fromRest(sc);
    const applied = applyPreset(sc, p, m.entry.preset, o);
    const bal = balanceOf(sc, p);
    const lim = validateJointLimits(sc, p);
    return { ok: true, procedural: true, engine: 'prompt-table (procedural — không phải AI)',
      prompt: text, normalized: m.normalized, matched: m.entry.label, preset: m.entry.preset, motion: m.entry.motion,
      score: m.score, alternatives: m.alternatives, pose: p, applied,
      balance: bal.ok ? { marginMm: bal.marginMm, support: bal.support, inside: bal.inside } : null,
      jointLimits: lim };
  }
  /* Image/Video-to-Pose: CHỈ khi có ảnh/video thật + MediaPipe (MOCAP/MOCAP2).
     Không có thì trả {ok:false, reason:'chưa có'} — không bịa tư thế. */
  function imageToPoseStatus() {
    const hasMP = (typeof MOCAP !== 'undefined' && MOCAP.loadMP) || (typeof MOCAP2 !== 'undefined' && MOCAP2.loadMP);
    return { ok: !!hasMP, engine: 'MediaPipe Pose Landmarker (local, qua MOCAP/MOCAP2)',
      available: !!hasMP, reason: hasMP ? 'sẵn sàng — cần ảnh/video thật để chạy' : 'chưa có MediaPipe trong trang này',
      note: 'Image/Video-to-Pose chạy bằng MediaPipe thật trên ảnh/video user đưa; không có ảnh/video thì không tạo tư thế.' };
  }
  /* gương / nội suy / đối xứng */
  function mirrorPoseSafe(p) {
    try { if (typeof RIG === 'undefined' || !RIG.mirrorMap) return { ok: false, missing: ['RIG.mirrorMap chưa nạp (module 09_rig.js)'] };
      return { ok: true, pose: POSE.mirrorPose(p) }; } catch (e) { return { ok: false, missing: [e.message] }; }
  }
  function interpolatePoses(pA, pB, t) {
    const p = POSE.clone(pA);
    for (const j of p.sc.joints) p.r[j] = M.qslerp(pA.r[j], pB.r[j], t);
    for (const j of p.sc.nodes.keys()) p.t[j] = M.lerp3(pA.t[j], pB.t[j], t);
    return p;
  }
  function symmetryOf(sc, p) {
    const m = mirrorPoseSafe(p);
    if (!m.ok) return m;
    const W = POSE.world(p), Wm = POSE.world(m.pose);
    const R = SK.roles(sc);
    let sum = 0, n = 0, worst = 0, worstJ = '';
    for (const [l, r] of [['upperarm_L', 'upperarm_R'], ['lowerarm_L', 'lowerarm_R'], ['upperleg_L', 'upperleg_R'], ['lowerleg_L', 'lowerleg_R']]) {
      if (R[l] == null || R[r] == null) continue;
      const a = M.qangle(M.m32q(M.m4rot3(W[R[l]])), M.m32q(M.m4rot3(Wm[R[r]]))) * R2D;
      sum += a; n++; if (a > worst) { worst = a; worstJ = l + '↔' + r; }
    }
    return { ok: true, meanAsymDeg: n ? +(sum / n).toFixed(2) : null, maxAsymDeg: +worst.toFixed(2), worstJoint: worstJ, joints: n,
      symmetric: worst < 5 };
  }
  /* sửa tư thế: hip-shift về centroid polygon (≤ maxShiftMm) + FLOOR clamp */
  function correctPose(sc, p, o = {}) {
    const P = Object.assign({}, PARAMS, o);
    const before = balanceOf(sc, p);
    const penBefore = hasFOOTLOCK() ? FOOTLOCK.measurePenetration(sc, p) : { ok: false };
    let shiftMm = 0, footErrMm = null;
    if (before.ok && before.marginMm != null && before.marginMm < 0 && before.centroid) {
      const dx = before.centroid[0] - before.com[0], dz = before.centroid[1] - before.com[2];
      const lenMm = Math.hypot(dx, dz) * MM;
      const useMm = Math.min(lenMm, P.balanceMaxShiftMm);
      if (useMm > 0.5) {
        const r = shiftHipsKeepFeet(sc, p, dx / (lenMm / MM || 1) * (useMm / MM), dz / (lenMm / MM || 1) * (useMm / MM));
        if (r.ok) { shiftMm = r.movedMm; footErrMm = r.maxFootErrMm; }
      }
    }
    let penAfter = null, clamped = 0;
    if (hasFOOTLOCK()) { try { const r = FOOTLOCK.floorClamp(sc, p, { floor: true }); if (r.ok) { penAfter = r.maxPenAfterMm; clamped = (r.clamped || []).length; } } catch (e) {} }
    const after = balanceOf(sc, p);
    return { ok: true, shiftedMm: shiftMm, footErrMm,
      marginBeforeMm: before.ok ? before.marginMm : null, marginAfterMm: after.ok ? after.marginMm : null,
      penBeforeMm: penBefore.ok ? penBefore.maxMm : null, penAfterMm: penAfter,
      floorClampedJoints: clamped, insideAfter: after.ok ? after.inside : null };
  }
  /* ---------------- POSE PIPELINE (§6.5) — chạy đủ các khâu, trả từng bước ---------------- */
  function runPosePipeline(sc, prompt, o = {}) {
    const stages = [];
    const stage = (step, name, ok, detail, data) => stages.push({ step, name, ok: !!ok, detail: String(detail == null ? '' : detail), data: data || null });
    // 1. Input Prompt
    const text = String(prompt || '').trim();
    stage(1, 'Input Prompt', !!text, text ? 'prompt: "' + text + '"' : 'prompt trống');
    if (!text) return { ok: false, stages, reason: 'prompt trống' };
    // 2. Understand Intent
    const m = matchPrompt(text);
    stage(2, 'Understand Intent', m.ok, m.ok ? 'khớp "' + m.entry.label + '" (điểm ' + m.score + ') · procedural, không phải AI' : 'không khớp prompt mẫu nào', m.ok ? { matched: m.entry.label, alternatives: m.alternatives } : { suggestions: m.suggestions });
    if (!m.ok) return { ok: false, stages, reason: m.missing.join('; ') };
    // 3. Generate Pose
    const p = POSE.fromRest(sc);
    const applied = applyPreset(sc, p, m.entry.preset, o);
    stage(3, 'Generate Pose', applied.ok, 'preset "' + applied.label + '" · phủ ' + applied.coverage + (applied.missingRoles.length ? ' · thiếu vai trò: ' + applied.missingRoles.join(', ') : ''), applied);
    // 4. Map To Skeleton
    const R = SK.roles(sc);
    const need = ['hips', 'spine', 'chest', 'neck', 'head', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'hand_L', 'hand_R', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'foot_L', 'foot_R'];
    const missing = need.filter(r => R[r] == null);
    stage(4, 'Map To Skeleton', missing.length === 0, 'map ' + (need.length - missing.length) + '/' + need.length + ' vai trò' + (missing.length ? ' · thiếu: ' + missing.join(', ') : ''), { mapped: need.length - missing.length, total: need.length, missing });
    // 5. Solve IK — chân về sàn (FLOOR + IK chân), tay giữ nguyên preset
    let ikRes = { ok: true, detail: 'preset đã đặt trực tiếp bằng FK (Euler cục bộ); IK chỉ chạy cho chân về sàn' };
    if (hasFOOTLOCK()) { try { const r = FOOTLOCK.floorClamp(sc, p, { floor: true }); ikRes = { ok: r.ok, detail: 'FLOOR clamp: lún trước ' + r.maxPenBeforeMm + ' mm → sau ' + r.maxPenAfterMm + ' mm' }; } catch (e) { ikRes = { ok: false, detail: e.message }; } }
    stage(5, 'Solve IK', ikRes.ok, ikRes.detail, ikRes);
    // 6. Validate Joint Limits
    const lim = validateJointLimits(sc, p);
    stage(6, 'Validate Joint Limits', lim.ok, lim.ok ? 'mọi khớp trong giới hạn' : 'vi phạm: ' + lim.violations.map(v => v.joint + ' ' + v.flexDeg + '° > ' + v.limitFlexDeg + '°').join('; '), lim);
    // 7. Analyze Balance
    const bal = balanceOf(sc, p);
    stage(7, 'Analyze Balance', bal.ok, bal.ok ? ('COM cao ' + bal.comHeightMm + ' mm · margin ' + bal.marginMm + ' mm · ' + bal.support + (bal.inside ? ' (trong polygon)' : ' (NGOÀI polygon)')) : 'không tính được COM', bal.ok ? { marginMm: bal.marginMm, support: bal.support, inside: bal.inside } : null);
    // 8. Correct Pose
    const corr = correctPose(sc, p, o);
    stage(8, 'Correct Pose', true, 'hip-shift ' + corr.shiftedMm + ' mm · margin ' + corr.marginBeforeMm + ' → ' + corr.marginAfterMm + ' mm · lún ' + corr.penBeforeMm + ' → ' + corr.penAfterMm + ' mm', corr);
    // 9. Preview
    const sym = symmetryOf(sc, p);
    const bal2 = balanceOf(sc, p);
    stage(9, 'Preview', true, 'xem trước tư thế: margin ' + (bal2.ok ? bal2.marginMm : '—') + ' mm · đối xứng ' + (sym.ok ? sym.maxAsymDeg + '° lệch lớn nhất' : 'không đo được (thiếu RIG)') + ' · tay ngoài thân: ' + (handContactOf(sc, p, 'L').ok ? handContactOf(sc, p, 'L').distToTorsoMm + ' mm (L)' : '—'), { balance: bal2.ok ? { marginMm: bal2.marginMm, inside: bal2.inside } : null, symmetry: sym });
    // 10. Save Pose
    let saved = null;
    if (o.saveToAnim && o.saveToAnim.anim && o.saveToAnim.frame != null) {
      try { POSE.writeFrame(o.saveToAnim.anim, o.saveToAnim.frame, p); saved = { anim: o.saveToAnim.anim.name, frame: o.saveToAnim.frame }; }
      catch (e) { saved = { error: e.message }; }
    }
    stage(10, 'Save Pose', true, saved ? 'đã ghi vào clip "' + saved.anim + '" frame ' + saved.frame : 'giữ trong bộ nhớ (chưa ghi clip — đội tích hợp nối nút Lưu)', saved);
    const allOk = stages.every(s => s.ok);
    return { ok: allOk, procedural: true, engine: 'prompt-table + physics (procedural — không phải AI)',
      prompt: text, matched: m.entry.label, preset: m.entry.preset, pose: p, stages,
      measurements: { marginMm: bal2.ok ? bal2.marginMm : null, inside: bal2.ok ? bal2.inside : null,
        jointLimitsOk: lim.ok, shiftMm: corr.shiftedMm } };
  }

  /* ======================================================================
     PART 10 — AI MOTION GENERATION (sau Pose — Part 20 #15)
     Text To Motion bằng PROCEDURAL: prompt → bảng key-pose → keyframe →
     physics validation → cleanup → preview → export (anim). GHI RÕ
     PROCEDURAL trên mọi đầu ra. Tham số §10.1: Character Type, Motion Type,
     Duration, FPS, Intensity, Speed, Direction, Root Motion, Contact, Style.
     AI Provider tách adapter độc lập (§10.4) — chưa có key thì báo rõ.
     ====================================================================== */
  const MOTION_TYPES = [
    { id: 'idle', label: 'Idle', cat: 'Locomotion', durationS: 2, loop: true, keys: [{ preset: 'idle_breath', at: 0 }, { preset: 'idle_breath', at: 1 }] },
    { id: 'walk', label: 'Walk', cat: 'Locomotion', durationS: 1, loop: true, keys: [{ preset: 'walk_contact_L', at: 0 }, { preset: 'walk_passing', at: 0.25 }, { preset: 'walk_contact_L', at: 0.5, mirror: true }, { preset: 'walk_passing', at: 0.75, mirror: true }, { preset: 'walk_contact_L', at: 1 }] },
    { id: 'run', label: 'Run', cat: 'Locomotion', durationS: 0.8, loop: true, keys: [{ preset: 'run_mid', at: 0 }, { preset: 'run_mid', at: 0.5, mirror: true }, { preset: 'run_mid', at: 1 }] },
    { id: 'sprint', label: 'Sprint', cat: 'Locomotion', durationS: 0.7, loop: true, keys: [{ preset: 'sprint_mid', at: 0 }, { preset: 'sprint_mid', at: 0.5, mirror: true }, { preset: 'sprint_mid', at: 1 }] },
    { id: 'jump', label: 'Jump', cat: 'Locomotion', durationS: 1.5, loop: false, keys: [{ preset: 'idle_breath', at: 0 }, { preset: 'jump_crouch', at: 0.2 }, { preset: 'jump_air', at: 0.45 }, { preset: 'jump_air', at: 0.65 }, { preset: 'landing', at: 0.8 }, { preset: 'idle_breath', at: 1 }] },
    { id: 'double_jump', label: 'Double Jump', cat: 'Locomotion', durationS: 2, loop: false, keys: [{ preset: 'jump_crouch', at: 0 }, { preset: 'jump_air', at: 0.2 }, { preset: 'jump_crouch', at: 0.45 }, { preset: 'jump_air', at: 0.65 }, { preset: 'landing', at: 0.85 }, { preset: 'idle_breath', at: 1 }] },
    { id: 'fall', label: 'Fall', cat: 'Locomotion', durationS: 1.2, loop: false, keys: [{ preset: 'idle_breath', at: 0 }, { preset: 'fall_pose', at: 0.4 }, { preset: 'death_lie', at: 1 }] },
    { id: 'landing', label: 'Landing', cat: 'Locomotion', durationS: 1, loop: false, keys: [{ preset: 'jump_air', at: 0 }, { preset: 'landing', at: 0.4 }, { preset: 'idle_breath', at: 1 }] },
    { id: 'dodge', label: 'Dodge', cat: 'Combat', durationS: 0.8, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'dodge_L', at: 0.4 }, { preset: 'guard', at: 1 }] },
    { id: 'roll', label: 'Roll', cat: 'Combat', durationS: 1.2, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'roll_ball', at: 0.35 }, { preset: 'jump_crouch', at: 0.7 }, { preset: 'guard', at: 1 }] },
    { id: 'punch', label: 'Punch', cat: 'Combat', durationS: 1, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'guard', at: 0.2 }, { preset: 'punch_R', at: 0.45 }, { preset: 'guard', at: 1 }] },
    { id: 'kick', label: 'Kick', cat: 'Combat', durationS: 1.2, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'guard', at: 0.2 }, { preset: 'kick_R', at: 0.5 }, { preset: 'guard', at: 1 }] },
    { id: 'sword_attack', label: 'Sword Attack', cat: 'Combat', durationS: 1.4, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'sword_R', at: 0.15 }, { preset: 'guard', at: 0.6 }, { preset: 'sword_R', at: 0.75 }, { preset: 'guard', at: 1 }] },
    { id: 'combo', label: 'Combo Attack', cat: 'Combat', durationS: 2, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'punch_R', at: 0.2 }, { preset: 'punch_R', at: 0.35, mirror: true }, { preset: 'kick_R', at: 0.6 }, { preset: 'sword_R', at: 0.8 }, { preset: 'guard', at: 1 }] },
    { id: 'block', label: 'Block', cat: 'Combat', durationS: 1, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'block', at: 0.35 }, { preset: 'block', at: 0.65 }, { preset: 'guard', at: 1 }] },
    { id: 'parry', label: 'Parry', cat: 'Combat', durationS: 1, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'parry_R', at: 0.4 }, { preset: 'guard', at: 1 }] },
    { id: 'death', label: 'Death', cat: 'Character Actions', durationS: 1.5, loop: false, keys: [{ preset: 'hit_flinch', at: 0 }, { preset: 'fall_pose', at: 0.4 }, { preset: 'death_lie', at: 1 }] },
    { id: 'hit', label: 'Hit Reaction', cat: 'Combat', durationS: 0.8, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'hit_flinch', at: 0.3 }, { preset: 'guard', at: 1 }] },
    { id: 'victory', label: 'Victory', cat: 'Character Actions', durationS: 2, loop: false, keys: [{ preset: 'idle_breath', at: 0 }, { preset: 'victory', at: 0.4 }, { preset: 'victory', at: 0.8 }, { preset: 'idle_breath', at: 1 }] },
    { id: 'martial_arts', label: 'Martial Arts', cat: 'Combat', durationS: 2.5, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'palm_R', at: 0.2 }, { preset: 'kick_R', at: 0.45 }, { preset: 'sword_R', at: 0.7 }, { preset: 'guard', at: 1 }] },
    { id: 'dance', label: 'Dance', cat: 'Character Actions', durationS: 2, loop: true, keys: [{ preset: 'dance_1', at: 0 }, { preset: 'dance_2', at: 0.5 }, { preset: 'dance_1', at: 1 }] },
    { id: 'swimming', label: 'Swimming', cat: 'Character Actions', durationS: 2, loop: true, keys: [{ preset: 'swim_reach', at: 0 }, { preset: 'swim_reach', at: 0.5, mirror: true }, { preset: 'swim_reach', at: 1 }] },
    { id: 'climbing', label: 'Climbing', cat: 'Character Actions', durationS: 2, loop: true, keys: [{ preset: 'climb_reach', at: 0 }, { preset: 'climb_reach', at: 0.5, mirror: true }, { preset: 'climb_reach', at: 1 }] },
    { id: 'palm_strike', label: 'Palm Strike', cat: 'Combat', durationS: 1, loop: false, keys: [{ preset: 'guard', at: 0 }, { preset: 'palm_R', at: 0.45 }, { preset: 'guard', at: 1 }] } ];
  /* AI Provider — adapter độc lập (§10.4). Chưa có key thật → báo rõ
     "chưa hỗ trợ / chưa kết nối". KHÔNG giả lập AI, không gọi API nào. */
  const AIProvider = {
    name: 'none',
    status() {
      return { connected: false, provider: null,
        state: 'chưa hỗ trợ / chưa kết nối',
        reason: 'Chưa có API key AI — user đã quyết không tạo Meta Model API key; Claude API key vẫn đang chờ. Mọi tính năng "AI" hiện chạy bằng procedural local (bảng prompt→tư thế + physics), ghi rõ PROCEDURAL.',
        capabilities: { textToMotion: false, textToPose: false, imageToPose: 'mediapipe-local', videoToMotion: 'mediapipe-local' } };
    },
    generate() { return { ok: false, reason: 'AI chưa kết nối — dùng generateMotion() procedural thay thế.', provider: null }; },
    textToPose() { return { ok: false, reason: 'AI chưa kết nối — dùng textToPose() procedural thay thế.', provider: null }; }
  };
  /* key-pose → clip: nội suy slerp + smoothstep, crossfade nối đoạn,
     loop đo được (loopErrDeg + hipDriftMm). Clip mang meta.procedural. */
  function buildClip(sc, keys, opts = {}) {
    if (!keys || keys.length < 2) return { ok: false, missing: ['cần ≥ 2 key pose'] };
    const fps = opts.fps || 30;
    const durS = opts.durationS || 1;
    const n = Math.max(2, Math.round(durS * fps) + 1);
    const poses = [];
    for (const k of keys) {
      let p = null;
      if (k.pose) p = POSE.clone(k.pose);
      else if (k.preset) { p = POSE.fromRest(sc); const r = applyPreset(sc, p, k.preset, { angleScale: opts.intensity, yawDeg: opts.directionDeg });
        if (!r.ok) return r;
        if (k.mirror) { const m = mirrorPoseSafe(p); if (m.ok) p = m.pose; else return { ok: false, missing: ['không lật gương được key "' + k.preset + '": ' + m.missing.join('; ')] }; } }
      else return { ok: false, missing: ['key pose thiếu pose/preset'] };
      poses.push({ pose: p, at: Math.round((k.at != null ? k.at : 0) * (n - 1)) });
    }
    poses.sort((a, b) => a.at - b.at);
    const anim = POSE.restAnim(sc, n, fps, opts.name || 'Cascadeur_' + (opts.motionType || 'Motion'));
    anim.meta = { procedural: true, generator: 'cascadeur-prompt-table', motionType: opts.motionType || null,
      source: 'procedural — không phải AI, không phải mocap', keys: keys.map(k => k.preset || 'pose') };
    for (let k = 0; k < n; k++) {
      let i = 0;
      while (i < poses.length - 2 && k > poses[i + 1].at) i++;
      const A = poses[i], B = poses[Math.min(i + 1, poses.length - 1)];
      const span = Math.max(1, B.at - A.at);
      const t = M.smooth01(clamp((k - A.at) / span, 0, 1));
      const p = interpolatePoses(A.pose, B.pose, t);
      POSE.writeFrame(anim, k, p);
    }
    let loopErrDeg = null, hipDriftMm = null;
    if (opts.loop) {
      const m = Math.min(Math.max(2, Math.round((opts.loopBlendSec != null ? opts.loopBlendSec : PARAMS.loopBlendSec) * fps)), Math.floor(n / 3));
      SOLVE.makeLoop(anim.tracks, n, m);
      let mx = 0;
      for (const j of sc.joints) { const tr = anim.tracks.get(j); if (!tr || !tr.r) continue;
        mx = Math.max(mx, M.qangle(Array.from(tr.r.subarray(0, 4)), Array.from(tr.r.subarray((n - 1) * 4, n * 4))) * R2D); }
      loopErrDeg = +mx.toFixed(2);
      const h0 = hipsWorldPos(sc, POSE.sample(sc, anim, 0)), h1 = hipsWorldPos(sc, POSE.sample(sc, anim, n - 1));
      hipDriftMm = (h0 && h1) ? mm(M.dist(h0, h1)) : null;
    }
    return { ok: true, anim, frames: n, fps, durationS: +((n - 1) / fps).toFixed(2),
      loop: !!opts.loop, loopErrDeg, hipDriftMm, keys: poses.length };
  }
  /* crossfade 2 clip (nối đoạn): chồng fadeFrames frame cuối A với đầu B */
  function crossfadeClips(sc, animA, animB, fadeFrames) {
    const fade = clamp(Math.round(fadeFrames || 8), 1, Math.min(animA.n, animB.n) - 1);
    const n = animA.n + animB.n - fade, fps = animA.fps;
    const out = POSE.restAnim(sc, n, fps, animA.name + '_x_' + animB.name);
    out.meta = { procedural: true, generator: 'cascadeur-crossfade', source: 'procedural' };
    for (let k = 0; k < n; k++) {
      let p;
      if (k < animA.n - fade) p = POSE.sample(sc, animA, k);
      else if (k >= animA.n) p = POSE.sample(sc, animB, k - animA.n + fade);
      else { const t = M.smooth01((k - (animA.n - fade)) / fade);
        p = interpolatePoses(POSE.sample(sc, animA, k), POSE.sample(sc, animB, k - animA.n + fade), t); }
      POSE.writeFrame(out, k, p);
    }
    // pop tại mối nối: lệch góc lớn nhất trong vùng fade
    let popDeg = 0;
    for (let k = Math.max(1, animA.n - fade); k < Math.min(n - 1, animA.n + 1); k++)
      for (const j of sc.joints) { const tr = out.tracks.get(j); if (!tr || !tr.r) continue;
        popDeg = Math.max(popDeg, M.qangle(Array.from(tr.r.subarray(k * 4, k * 4 + 4)), Array.from(tr.r.subarray((k - 1) * 4, k * 4))) * R2D); }
    return { ok: true, anim: out, frames: n, fadeFrames: fade, popAtJointDeg: +popDeg.toFixed(2) };
  }
  /* Text To Motion (§10.3): prompt → intent → key-pose → keyframe →
     trajectory → physics validation → cleanup → preview → export (anim). */
  function generateMotion(sc, input, o = {}) {
    const stages = [];
    const stage = (name, ok, detail, data) => stages.push({ name, ok: !!ok, detail: String(detail == null ? '' : detail), data: data || null });
    const fps = o.fps || 30;
    const text = String(input || '').trim();
    stage('Text Prompt', !!text, text ? '"' + text + '"' : 'trống');
    if (!text) return { ok: false, procedural: true, stages, reason: 'prompt trống' };
    // Intent Analysis (procedural — bảng từ khoá)
    const m = matchPrompt(text);
    const typeId = (o.motionType) || (m.ok && m.entry.motion) || null;
    const type = MOTION_TYPES.find(t => t.id === typeId);
    stage('AI Intent Analysis (procedural)', !!type, type ? 'khớp loại "' + type.label + '" (' + type.cat + ') · bảng prompt→motion, KHÔNG phải AI' : 'không khớp loại motion nào (gợi ý: ' + MOTION_TYPES.slice(0, 5).map(t => t.label).join(', ') + ')', type ? { type: type.id } : null);
    if (!type) return { ok: false, procedural: true, stages, reason: 'không khớp loại motion nào', suggestions: MOTION_TYPES.map(t => t.label) };
    // Motion Generation — key-pose sequence
    const durS = o.durationS || type.durationS;
    const intensity = o.intensity != null ? o.intensity : 1;
    const keys = type.keys.map(k => ({ preset: k.preset, at: k.at, mirror: k.mirror || false }));
    stage('Motion Generation', true, keys.length + ' key pose · ' + durS + ' s @ ' + fps + ' fps · intensity ' + intensity + ' · style ' + (o.style || 'normal'), { keys: keys.map(k => k.preset) });
    // Skeleton Mapping
    const R = SK.roles(sc);
    const need = ['hips', 'spine', 'chest', 'neck', 'head', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'hand_L', 'hand_R', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'foot_L', 'foot_R'];
    const missing = need.filter(r => R[r] == null);
    stage('Skeleton Mapping', missing.length === 0, 'map ' + (need.length - missing.length) + '/' + need.length + ' vai trò' + (missing.length ? ' · thiếu: ' + missing.join(', ') : ''), { missing });
    // Pose Sequence + Keyframe Generation
    const bc = buildClip(sc, keys, { fps, durationS: durS, loop: type.loop, name: 'CZ_' + type.id, motionType: type.id,
      intensity, directionDeg: o.directionDeg || 0 });
    if (!bc.ok) { stage('Pose Sequence', false, bc.missing.join('; ')); return { ok: false, procedural: true, stages, reason: bc.missing.join('; ') }; }
    stage('Pose Sequence', true, bc.frames + ' frame · loopErr ' + (bc.loopErrDeg == null ? '— (không loop)' : bc.loopErrDeg + '°') + ' · hipDrift ' + (bc.hipDriftMm == null ? '—' : bc.hipDriftMm + ' mm'), { frames: bc.frames });
    stage('Keyframe Generation', true, bc.frames + ' keyframe đã ghi (slerp + smoothstep giữa key pose)', { frames: bc.frames });
    // Trajectory Analysis
    const comHist = comTrajectory(sc, bc.anim);
    let comTravelMm = 0;
    for (let k = 1; k < comHist.length; k++) if (comHist[k] && comHist[k - 1]) comTravelMm += M.dist(comHist[k], comHist[k - 1]) * MM;
    const rootMotion = o.rootMotion || 'feet';
    stage('Trajectory Analysis', true, 'COM di chuyển ' + Math.round(comTravelMm) + ' mm · rootMotion=' + rootMotion + (rootMotion === 'inplace' ? ' (tại chỗ — hips không dịch ngang)' : ''), { comTravelMm: Math.round(comTravelMm) });
    // Physics Validation
    const analysis = analyzeClip(sc, bc.anim, { contact: o.contact !== false });
    stage('Physics Validation', true, analysis.summary.issueTypes + ' loại lỗi · mất thăng bằng ' + analysis.summary.balanceFailFrames + ' frame · trượt tối đa ' + analysis.summary.maxSlideMm + ' mm · chìm tối đa ' + analysis.summary.maxSinkMm + ' mm · pop ' + analysis.summary.popMaxDeg + '°', analysis.summary);
    // Animation Cleanup
    const fixed = applyPhysicsCorrections(sc, bc.anim, analysis, {});
    const bb = fixed.beforeAfter.map(r => r.metric + ': ' + r.before + ' → ' + r.after).join(' · ');
    stage('Animation Cleanup', true, 'sửa physics: hip-shift ' + fixed.applied.hipShiftFrames + ' frame (tối đa ' + fixed.applied.hipShiftMaxMm + ' mm) · FLOOR ' + fixed.applied.floorClampedFrames + ' frame · làm mượt σ=1 · ' + bb, fixed.beforeAfter);
    // Final Preview + Export
    const finalA = analyzeClip(sc, fixed.anim, {});
    stage('Final Preview', true, 'sau sửa: mất thăng bằng ' + finalA.summary.balanceFailFrames + ' frame · trượt ' + finalA.summary.maxSlideMm + ' mm · chìm ' + finalA.summary.maxSinkMm + ' mm · pop ' + finalA.summary.popMaxDeg + '°', finalA.summary);
    stage('Export', true, 'anim "' + fixed.anim.name + '" sẵn sàng xuất qua module BVH/GLB/FBX của trang (24/82_bvhexport, GLB, FBX) — PROCEDURAL, không phải mocap', { name: fixed.anim.name });
    return { ok: true, procedural: true, engine: 'prompt-table + physics (procedural — KHÔNG phải AI, KHÔNG phải mocap)',
      type: type.id, label: type.label, anim: fixed.anim, rawAnim: bc.anim, stages,
      analysis, fixed, report: { frames: bc.frames, fps, durationS: durS, loop: type.loop,
        loopErrDeg: bc.loopErrDeg, hipDriftMm: bc.hipDriftMm, beforeAfter: fixed.beforeAfter } };
  }
  /* ---------------- §12 SECONDARY MOTION: lag + spring ----------------
     Chuỗi phụ (tóc/áo/tay áo/cánh tay sau) đi trễ lagFrames frame theo chuỗi
     chính, biên độ amp, làm mượt σ. Đo: góc trễ đỉnh (°) từng khớp. */
  function secondaryLag(sc, anim, joints, o = {}) {
    const lag = clamp(Math.round(o.lagFrames != null ? o.lagFrames : PARAMS.secondaryLagFrames), 0, 30);
    const amp = clamp(o.amp != null ? o.amp : PARAMS.secondaryAmp, 0, 1);
    const n = anim.n;
    const out = POSE.restAnim(sc, n, anim.fps, anim.name + '_secondary');
    out.meta = Object.assign({}, anim.meta || {}, { secondary: true, lagFrames: lag, amp });
    let peakLagDeg = 0; const perJoint = {};
    for (const j of joints) {
      const tr = anim.tracks.get(j); if (!tr || !tr.r) continue;
      const T = POSE.ensureTrack(out, sc, j, !!tr.t);
      let pk = 0;
      for (let k = 0; k < n; k++) {
        const a = Array.from(tr.r.subarray(k * 4, k * 4 + 4));
        const b = Array.from(tr.r.subarray(Math.max(0, k - lag) * 4, Math.max(0, k - lag) * 4 + 4));
        const q = M.qslerp(a, b, amp);
        T.r.set(q, k * 4);
        pk = Math.max(pk, M.qangle(a, q) * R2D);
      }
      if (tr.t) T.t.set(tr.t);
      perJoint[sc.nodes[j].name] = +pk.toFixed(2);
      peakLagDeg = Math.max(peakLagDeg, pk);
    }
    // các khớp còn lại giữ nguyên
    for (const j of sc.joints) { if (joints.includes(j)) continue; const tr = anim.tracks.get(j); if (!tr) continue;
      const T = POSE.ensureTrack(out, sc, j, !!tr.t); if (tr.r) T.r.set(tr.r); if (tr.t) T.t.set(tr.t); }
    if (o.smoothSigma != null || PARAMS.secondarySmoothSigma) { try { SOLVE.gaussTracks(out.tracks, n, o.smoothSigma != null ? o.smoothSigma : PARAMS.secondarySmoothSigma); } catch (e) {} }
    return { ok: true, anim: out, lagFrames: lag, amp, peakLagDeg: +peakLagDeg.toFixed(2), perJoint };
  }
  /* ---------------- §9 TIMELINE / PLAYER (logic thuần, tách khỏi viewport) ----------------
     Player giữ con trỏ frame riêng; UI (100) vẽ thanh phát trong panel aside
     và đồng bộ S.frame của trang. Không chạm DOM, không rAF ở đây. */
  function createPlayer(anim, o = {}) {
    const pl = { anim, frame: 0, playing: false, speed: o.speed || 1, loop: o.loop !== false,
      fps: (anim && anim.fps) || 30,
      get n() { return this.anim ? this.anim.n : 0; },
      get timeS() { return this.frame / this.fps; },
      get durationS() { return this.n ? (this.n - 1) / this.fps : 0; },
      fmt() { const f = Math.round(this.frame); return 'f' + f + ' / ' + (this.n - 1) + ' · ' + (f / this.fps).toFixed(2) + 's / ' + this.durationS.toFixed(2) + 's'; },
      play() { this.playing = true; return this; },
      pause() { this.playing = false; return this; },
      toggle() { this.playing = !this.playing; return this.playing; },
      seek(f) { this.frame = clamp(f, 0, Math.max(0, this.n - 1)); return this.frame; },
      setSpeed(s) { this.speed = clamp(s, 0.1, 4); return this.speed; },
      setAnim(a) { this.anim = a; this.fps = (a && a.fps) || 30; this.frame = 0; this.playing = false; return this; },
      step(dtMs) { if (!this.playing || !this.anim) return this.frame;
        this.frame += (dtMs / 1000) * this.fps * this.speed;
        if (this.frame > this.n - 1) { if (this.loop) this.frame = this.frame % this.n; else { this.frame = this.n - 1; this.playing = false; } }
        return this.frame; },
      frameInt() { return Math.round(this.frame); }
    };
    return pl;
  }
  /* ---------------- TỰ KIỂM (Node + trình duyệt) ---------------- */
  function selfCheck(sc) {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    if (!sc || !sc.nodes) { row('Có rig để kiểm', false, 'sc null'); return { pass: 0, fail: 1, checks }; }
    try {
      const R = SK.roles(sc);
      // Fix B (1): rest không gập gối — giải tới đúng đầu mút lúc nghỉ
      const p0 = POSE.fromRest(sc), W0 = POSE.world(p0);
      const leg = ['upperleg_L', 'lowerleg_L', 'foot_L'].map(r => R[r]);
      if (leg.every(j => j != null)) {
        // (1) rest không gập gối — gối của solver phải khớp gối NGHỈ (±1,5°),
        // không phải ≤1° tuyệt đối: chân mannequin nghỉ đã gập ~3,2° thật
        // (gối z +5 mm, bàn chân z −20 mm so với trục thẳng).
        const restBend = jointFlexDeg(sc, p0, 'upperleg_L', 'lowerleg_L', 'foot_L');
        const T = M.m4pos(W0[leg[2]]);
        const p1 = POSE.clone(p0);
        const r = solveTwoBoneFixB(p1, leg[0], leg[1], leg[2], T, [0, 0, 1], { keepEnd: false });
        row('Fix B (1) maxLen ×1.0: giải về đích nghỉ, gối khớp gối nghỉ ±1,5°', r.ok && Math.abs(r.bendDeg - restBend) <= 1.5, 'gập ' + (r.ok ? r.bendDeg : '—') + '° (nghỉ ' + restBend + '°) · endErr ' + (r.ok ? r.endErrMm : '—') + ' mm', 'solver gốc ×0.995 gập ~11,5° ngay ở rest');
        // Fix B (2): pole +Z (trước) → gối về +Z, không về −Z
        const p2 = POSE.clone(p0);
        const r2 = solveTwoBoneFixB(p2, leg[0], leg[1], leg[2], T, [0, 0, 1], { keepEnd: false });
        const kneeZ = r2.ok ? r2.midPos[2] - M.m4pos(W0[leg[0]])[2] : 0;
        row('Fix B (2) pole +Z: gối về phía +Z (trước)', r2.ok && kneeZ > 0, 'gối lệch Z ' + (kneeZ * MM).toFixed(1) + ' mm', 'solver gốc gối về −Z dù pole +Z');
        // Fix B (3): kéo tay 100 mm — từ tư thế THỦ (khuỷu gập ~70°), thử 6
        // hướng trục, chỉ tính hướng VỚI TỚI ĐƯỢC (đích ≤ 95% tầm tay).
        // Kéo dọc trục tay thẳng T-pose là đích ngoài tầm (625 mm > 525 mm)
        // — cả 2 solver đều kẹp, không phải lỗi solver; kéo +Z từ thế thủ
        // cũng ngoài tầm (tay thủ đã gần duỗi hết về trước).
        const arm = ['upperarm_R', 'lowerarm_R', 'hand_R'].map(r => R[r]);
        if (arm.every(j => j != null)) {
          const pg = POSE.fromRest(sc); applyPreset(sc, pg, 'guard', {});
          const Wg = POSE.world(pg), E = M.m4pos(Wg[arm[2]]), A0 = M.m4pos(Wg[arm[0]]);
          const reach = M.dist(A0, M.m4pos(Wg[arm[1]])) + M.dist(M.m4pos(Wg[arm[1]]), E);
          let worstB = 0, worstP = 0, tested = 0, dirs = '';
          for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            const T3 = [E[0] + d[0] * 0.1, E[1] + d[1] * 0.1, E[2] + d[2] * 0.1];
            if (M.dist(A0, T3) > reach * 0.95) continue;
            const cmp = compareSolvers(sc, pg, arm[0], arm[1], arm[2], T3, M.add(E, [0, 0, 0.2]));
            if (cmp.fixB.ok) worstB = Math.max(worstB, cmp.fixB.endErrMm);
            if (cmp.poseTwoBone.ok) worstP = Math.max(worstP, cmp.poseTwoBone.endErrMm);
            tested++; dirs += (dirs ? ',' : '') + (d[0] ? (d[0] > 0 ? '+X' : '−X') : d[1] ? (d[1] > 0 ? '+Y' : '−Y') : (d[2] > 0 ? '+Z' : '−Z'));
          }
          row('Fix B (3) kéo tay 100 mm từ thế thủ (hướng với tới được): endErr ≤ 1 mm', tested > 0 && worstB <= 1 && worstP <= 1,
            'thử ' + tested + ' hướng (' + dirs + ') · FixB tệ nhất ' + worstB + ' mm · POSE.twoBone tệ nhất ' + worstP + ' mm',
            'solver gốc lệch đầu mút 128 mm do xoay quanh trục X local cố định');
          // dragSolve qua API công khai — kéo ngang +X (hướng với tới được)
          const p3 = POSE.clone(pg);
          const d = dragSolve(sc, p3, 'armR', [E[0] + 0.1, E[1], E[2]], {});
          row('dragSolve tay phải 100 mm (+X): endErr ≤ 1 mm', d.ok && d.endErrMm <= 1, d.ok ? ('endErr ' + d.endErrMm + ' mm · khuỷu gập ' + d.bendDeg + '°') : (d.missing || []).join('; '));
        }
      }
      // COM + thăng bằng ở rest
      const bal = balanceOf(sc, POSE.fromRest(sc));
      row('COM rest: cao ~55% chiều cao', bal.ok && bal.comHeightMm > 0.45 * (SK.height(sc).h * MM) && bal.comHeightMm < 0.65 * (SK.height(sc).h * MM),
        bal.ok ? ('COM cao ' + bal.comHeightMm + ' mm / cao ' + (SK.height(sc).h * MM).toFixed(0) + ' mm') : 'không tính được');
      row('Thăng bằng rest: COM trong polygon, đứng 2 chân', bal.ok && bal.inside && bal.support === 'double',
        bal.ok ? ('margin ' + bal.marginMm + ' mm · ' + bal.support) : 'không tính được');
      // Hình tay: FK ảo
      const hf = handFormMeasure('fist');
      row('Hình tay nắm đấm (FK ảo): đầu ngón–lòng bàn tay ~5 mm (tấm lòng bàn tay)', hf.ok && Math.abs(hf.tipPalmMm - 5) <= 10,
        hf.ok ? ('tip–palm ' + hf.tipPalmMm + ' mm (chuẩn ' + hf.targetMm + ' mm) · DIP/PIP TB ' + hf.dipPipMeanRatio + ' (chuẩn ~0,67)') : 'không đo được');
      const hm = handMorph('rest_open', 'fist', 5);
      row('Tay đổi hình 5 frame (3–8 frame): đủ bảng nội suy', hm.ok && hm.table.length === 6, hm.ok ? (hm.frames + ' frame chuyển · ' + hm.table.length + ' mốc góc') : (hm.missing || []).join('; '));
      // Text-to-pose
      const tp = textToPose('sword attack', sc, {});
      row('Text-to-Pose "sword attack" → preset kiếm (procedural)', tp.ok && tp.preset === 'sword_R', tp.ok ? ('khớp "' + tp.matched + '" · margin ' + (tp.balance ? tp.balance.marginMm : '—') + ' mm') : (tp.missing || []).join('; '));
      const tp2 = textToPose('xyzzy không có', sc, {});
      row('Prompt lạ: trả {ok:false} + gợi ý (không bịa tư thế)', tp2.ok === false && Array.isArray(tp2.suggestions), tp2.ok ? 'đáng lẽ phải từ chối' : ('gợi ý: ' + (tp2.suggestions || []).slice(0, 3).join(', ')));
      // buildClip loop
      const bc = buildClip(sc, [{ preset: 'walk_contact_L', at: 0 }, { preset: 'walk_passing', at: 0.5 }, { preset: 'walk_contact_L', at: 1 }], { fps: 30, durationS: 1, loop: true, name: 'CZ_test_walk' });
      row('Key-pose → clip loop 1 s: loopErr ≤ 5° + hipDrift ≤ 5 mm', bc.ok && bc.loopErrDeg <= 5 && (bc.hipDriftMm == null || bc.hipDriftMm <= 5),
        bc.ok ? ('loopErr ' + bc.loopErrDeg + '° · hipDrift ' + bc.hipDriftMm + ' mm · ' + bc.frames + 'f') : (bc.missing || []).join('; '));
      // Player
      const pl = createPlayer(bc.ok ? bc.anim : null, {});
      pl.play(); pl.step(1000 / 30);
      row('Player: step 1 frame @30fps + fmt frame/time', pl.frameInt() === 1 && /f1 \/ \d+ · 0\.03s/.test(pl.fmt()), pl.fmt());
      // AI Provider báo chưa kết nối (không giả lập)
      const st = AIProvider.status();
      row('AI Provider: báo "chưa hỗ trợ / chưa kết nối" (không giả lập AI)', st.connected === false && /chưa/.test(st.state), st.state);
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', ok: false, value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    return { pass: checks.filter(c => c.ok).length, fail: checks.filter(c => !c.ok).length, checks };
  }

  const HOOK_SPEC = [
    '1) Mount: 100_ui_cascadeur.js append box #czbox vào #p-pose (tab 8 · IK/FK) lúc khởi tạo — KHÔNG sửa shell; document.title = "CASCADEUR AI PRO STUDIO — CaRông.html".',
    '2) Thanh phát RIÊNG: transport trong #czbox (play/dừng, tua frame, tốc độ, frame/time) — TÁCH KHỎI viewport; điều khiển S.frame/S.playing qua CASCADEUR.createPlayer (không dùng #bPlay/#scrub).',
    '3) COM/balance live: UI 100 đẩy 1 hook vào S.hooks — mỗi frame tính CASCADEUR.vizData(sc, S.anim, f) rồi vẽ VIEW.overlay (COM = big đỏ, XCOM = handles vàng, polygon = lines xanh lá, vector vận tốc = lines xanh dương, tiếp xúc chân = points xanh lá).',
    '4) QuickEdit/Undo: mọi thao tác sửa tư thế qua A.quickEdit (1 frame, có hoàn tác) hoặc clipEdit qua POSE.snapshot (cả clip, mẫu 55_ui_ikfk3.js/91_ui_footlock.js) — CASCADEUR không tự ghi clip khi chưa được gọi.',
    '5) Nạp file: chạy python3 build.py — glob đã bao 98 + 100 (xem build.py: sắp xếp theo số hiệu, 98 trước 100); KHÔNG sửa thứ tự tay trong bvh.html.',
    '6) Retarget: nguồn = S.animSrc (scene animation đã import, chọn clip ở #sAnimClip) → đích = S.target hiện tại; UI 100 gọi CASCADEUR.retargetClip(srcSc, srcAnim, dstSc).',
    '7) Xuất clip procedural: dùng A.setAnim(anim) rồi xuất bằng module BVH/GLB/FBX sẵn có của trang; anim.meta.procedural = true luôn được giữ.',
  ].join('\n');
  const PANEL_SPEC = 'Panel #czbox trong #p-pose: [1] Text-to-Pose (input #czPrompt + nút #czPoseGo + #czPoseOut) · [2] Motion Generator (select #czMotion + tham số duration/fps/intensity/speed/direction/rootMotion/contact/style + #czGenGo + #czGenStages) · [3] Auto Physics (nút #czPhysGo phân tích 10 bước + #czPhysTable + nút #czPhysFix + #czPhysCompare) · [4] Retarget v2 (select mode #czRetMode + #czRetGo + #czRetOut) · [5] IK Fix B kéo điểm (#czDragKey + XYZ + #czDragGo + #czDragOut + #czCalibGo) · [6] Hình tay (#czHandForm + #czHandGo + #czHandOut) · [7] Timeline riêng (#czPlay #czPrev #czNext #czScrub #czTcode #czSpeed #czLoop) · [8] Pose Library (12 nút preset #czLib) · [9] Trạng thái AI (#czAIStatus — luôn "chưa hỗ trợ / chưa kết nối" khi chưa có key).';

  /* ======================================================================
     PART 22 — VIDEO MOTION CAPTURE (22.6 / 22.7 / 22.9).
     DÙNG LẠI pipeline mocap đã có (tripo-mocap-work video_mocap 240f,
     shaolin72-realmocap 72 clip, retarget v2) — không xây lại từ 0.
     22.6 Skeleton Generation: đo xương thật từ vị trí khớp 3D (CMU 31 /
     MediaPipe 33) → spec rig + bảng độ dài; 22.7 Motion Reconstruction:
     Sampling/Interpolation/Retiming/Smoothing/Compression/Looping/
     Segmentation + Root Motion; 22.9 Retargeting Engine: bảng map xương +
     8 bước có số đo (map → alignment → length norm → orientation →
     root motion → IK/FK → contact → preview). 2D keypoints một mình KHÔNG
     cho độ sâu 3D chính xác — ghi rõ trong báo cáo + UI.
     ====================================================================== */
  const ROLE_PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
    shoulder_L: 'chest', upperarm_L: 'shoulder_L', lowerarm_L: 'upperarm_L', hand_L: 'lowerarm_L',
    shoulder_R: 'chest', upperarm_R: 'shoulder_R', lowerarm_R: 'upperarm_R', hand_R: 'lowerarm_R',
    upperleg_L: 'hips', lowerleg_L: 'upperleg_L', foot_L: 'lowerleg_L', toe_L: 'foot_L',
    upperleg_R: 'hips', lowerleg_R: 'upperleg_R', foot_R: 'lowerleg_R', toe_R: 'foot_R' };
  const MOCAP_LEVELS = {
    minimal: ['hips', 'spine', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L',
      'shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L',
      'upperleg_R', 'lowerleg_R', 'foot_R'],
    standard: ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L',
      'shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L',
      'upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'],
    advanced: ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L',
      'shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L',
      'upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R', 'thumb_L', 'index1_L', 'thumb_R', 'index1_R'] };
  /* alias tên khớp → role chuẩn (CMU + MediaPipe + generic). Chuẩn hoá:
     thường hoá tên về chữ thường, bỏ ký tự không phải chữ/số. */
  const MOCAP_ALIAS = {
    hips: ['hips'], spine: ['lowerback', 'spine'], chest: ['spine1', 'chest'],
    neck: ['neck'], head: ['neck1', 'head', 'nose'],
    shoulder_L: ['leftshoulder'], shoulder_R: ['rightshoulder'],
    upperarm_L: ['leftarm'], upperarm_R: ['rightarm'],
    lowerarm_L: ['leftforearm', 'leftelbow'], lowerarm_R: ['rightforearm', 'rightelbow'],
    hand_L: ['lefthand', 'leftwrist'], hand_R: ['righthand', 'rightwrist'],
    thumb_L: ['lthumb', 'leftthumb'], thumb_R: ['rthumb', 'rightthumb'],
    index1_L: ['lefthandindex1', 'leftindex'], index1_R: ['righthandindex1', 'rightindex'],
    upperleg_L: ['lhipjoint', 'leftupleg', 'lefthip'], upperleg_R: ['rhipjoint', 'rightupleg', 'righthip'],
    lowerleg_L: ['leftleg', 'leftknee'], lowerleg_R: ['rightleg', 'rightknee'],
    foot_L: ['leftfoot', 'leftankle', 'leftheel'], foot_R: ['rightfoot', 'rightankle', 'rightheel'],
    toe_L: ['lefttoebase', 'leftfootindex'], toe_R: ['righttoebase', 'rightfootindex'] };
  function normKey(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function v3mid(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; }
  function v3lerp(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  /* 22.6a — đo độ dài xương thật từ rest pose của 1 scene (BVH/GLB/mannequin). */
  function measureBoneLengths(sc) {
    if (!sc) return { ok: false, missing: ['thiếu scene'] };
    const R = SK.roles(sc), W0 = SK.worldRest(sc);
    let heightMm = null;
    try { heightMm = +(SK.height(sc).h * MM).toFixed(1); } catch (e) {}
    if (heightMm == null) { let mx = 0; for (const j of sc.joints) mx = Math.max(mx, M.m4pos(W0[j])[1]); heightMm = +(mx * MM).toFixed(1); }
    const bones = [];
    for (const role in ROLE_PARENT) {
      const j = R[role], pj = R[ROLE_PARENT[role]];
      if (j == null || pj == null) continue;
      const lenMm = +(M.dist(M.m4pos(W0[j]), M.m4pos(W0[pj])) * MM).toFixed(1);
      bones.push({ role, parentRole: ROLE_PARENT[role], lengthMm: lenMm, ratioOfHeight: heightMm ? +(lenMm / heightMm).toFixed(4) : null });
    }
    const pick = r => { const b = bones.find(x => x.role === r); return b ? b.lengthMm : null; };
    /* độ dài ĐOẠN = khoảng cách khớp đầu đoạn → khớp cuối đoạn (không phải
       độ dài "xương" theo cha trực tiếp: đùi = upperleg→lowerleg, cẳng chân
       = lowerleg→foot, cẳng tay = lowerarm→hand, bàn chân = foot→toe). */
    return { ok: true, heightMm, bones, count: bones.length,
      limbs: { thighMm: pick('lowerleg_L'), shinMm: pick('foot_L'), upperarmMm: pick('lowerarm_L'), forearmMm: pick('hand_L'), footMm: pick('toe_L') } };
  }

  /* 22.6b — Skeleton Generation: từ vị trí khớp 3D đo được (CMU 31 /
     MediaPipe 33 / landmarks bất kỳ) dựng spec rig: khớp + cha + độ dài
     xương đo thật. level: minimal (17) / standard (21) / advanced (25) /
     chibi (minimal + tỉ lệ đầu to). Trả spec + missing + warnings; KHÔNG
     tự bịa khớp thiếu (ghi rõ missing). MediaPipe: hips/chest/spine/neck
     là trung điểm đo được; head từ nose là ƯỚC LƯỢNG (ghi warnings). */
  function skeletonFromLandmarks(landmarks, opts = {}) {
    if (!landmarks || !landmarks.length) return { ok: false, missing: ['không có landmark nào'] };
    const level = opts.level || 'standard';
    const roles = level === 'chibi' ? MOCAP_LEVELS.minimal : (MOCAP_LEVELS[level] || MOCAP_LEVELS.standard);
    const byKey = new Map();
    for (const lm of landmarks) { const k = normKey(lm.name); if (k && lm.pos) byKey.set(k, lm.pos.slice()); }
    const found = {}, warnings = [], missing = [];
    const find = role => {
      for (const al of (MOCAP_ALIAS[role] || [role])) if (byKey.has(al)) return { pos: byKey.get(al), via: al };
      return null;
    };
    // trung điểm (MediaPipe): hips, chest, spine, neck
    const mid2 = (a, b) => (a && b) ? v3mid(a, b) : null;
    const hipL = find('upperleg_L'), hipR = find('upperleg_R');
    const shoL = find('shoulder_L'), shoR = find('shoulder_R');
    const hipsMid = mid2(hipL && hipL.pos, hipR && hipR.pos);
    const shoMid = mid2(shoL && shoL.pos, shoR && shoR.pos);
    const nose = find('head');
    if (hipsMid) found.hips = { pos: hipsMid, via: 'mid(L/R hip)' };
    if (shoMid) found.chest = { pos: shoMid, via: 'mid(L/R shoulder)' };
    if (hipsMid && shoMid) found.spine = { pos: v3lerp(hipsMid, shoMid, 0.33), via: 'lerp(hips→shoulders, 0.33)' };
    if (shoMid && nose) found.neck = { pos: v3lerp(shoMid, nose.pos, 0.5), via: 'mid(shoulderMid, nose)' };
    if (nose) { found.head = { pos: nose.pos, via: 'nose (ƯỚC LƯỢNG: head = nose, không có đỉnh đầu)' }; warnings.push('head từ nose là ước lượng — MediaPipe không có đỉnh đầu'); }
    for (const role of roles) {
      if (found[role]) continue;
      const f = find(role);
      if (f) found[role] = f; else missing.push(role);
    }
    const joints = [];
    for (const role of roles) {
      if (!found[role]) continue;
      const parent = ROLE_PARENT[role] || null;
      const parentPos = parent && found[parent] ? found[parent].pos : null;
      joints.push({ role, parent, restPos: found[role].pos.slice(), via: found[role].via,
        lengthMm: parentPos ? +(M.dist(found[role].pos, parentPos) * MM).toFixed(1) : null });
    }
    let heightMm = null;
    if (found.hips && found.head) heightMm = +(M.dist(found.hips.pos, found.head.pos) * MM / 0.38).toFixed(1); // hông→đầu ≈ 38% chiều cao (mannequin 0,36, CMU 0,42) — ƯỚC LƯỢNG ±15%
    if (heightMm != null) warnings.push('heightMm là ước lượng ±15% (hông→đầu / 0,38 — rest pose không đứng thẳng nên không chính xác)');
    if (level === 'chibi') {
      const targetH = opts.targetHeightMm || 1000;
      if (heightMm) { const s = targetH / heightMm; for (const j of joints) if (j.lengthMm != null) j.lengthMm = +(j.lengthMm * s).toFixed(1); heightMm = targetH; }
      warnings.push('chibi: tỉ lệ đầu to — chiều cao đích ' + (opts.targetHeightMm || 1000) + ' mm, khớp rút theo tỉ lệ');
    }
    return { ok: joints.length > 0, level, joints, count: joints.length, missing, warnings,
      heightMm, boneLengths: joints.filter(j => j.lengthMm != null).map(j => ({ role: j.role, lengthMm: j.lengthMm })) };
  }

  /* 22.7 helpers: copy clip, pop tối đa, sample theo thời gian thực. */
  function copyAnim(sc, anim, suffix) {
    const out = POSE.restAnim(sc, anim.n, anim.fps, anim.name + (suffix || '_copy'));
    out.meta = Object.assign({}, anim.meta || {});
    for (let k = 0; k < anim.n; k++) POSE.writeFrame(out, k, POSE.sample(sc, anim, k));
    return out;
  }
  function popMaxDeg(sc, anim) {
    let mx = 0, frame = -1, joint = null;
    for (let k = 1; k < anim.n; k++) {
      const p0 = POSE.sample(sc, anim, k - 1), p1 = POSE.sample(sc, anim, k);
      for (let j = 0; j < sc.nodes.length; j++) {
        if (!p0.r[j] || !p1.r[j]) continue;
        const d = M.qangle(p0.r[j], p1.r[j]) * 180 / Math.PI;
        if (d > mx) { mx = d; frame = k; joint = sc.nodes[j].name; }
      }
    }
    return { popMaxDeg: +mx.toFixed(2), frame, joint };
  }
  /* 22.7a — Resample: đổi fps bằng slerp nội suy (POSE.sample đã nội suy). */
  function resampleClip(sc, anim, targetFps) {
    if (!anim || !targetFps || targetFps <= 0) return { ok: false, missing: ['fps đích không hợp lệ'] };
    const n2 = Math.max(2, Math.round(anim.n * targetFps / anim.fps));
    const out = POSE.restAnim(sc, n2, targetFps, anim.name + '_res' + targetFps);
    out.meta = Object.assign({}, anim.meta || {}, { resampled: true });
    for (let k = 0; k < n2; k++) POSE.writeFrame(out, k, POSE.sample(sc, anim, k * (anim.n - 1) / (n2 - 1)));
    return { ok: true, anim: out, inFrames: anim.n, outFrames: n2, inFps: anim.fps, outFps: targetFps,
      durationS: +((n2 - 1) / targetFps).toFixed(3) };
  }
  /* 22.7b — Retime: factor > 1 = chậm lại (thêm frame), < 1 = nhanh lên. */
  function retimeClip(sc, anim, factor) {
    if (!anim || !factor || factor <= 0) return { ok: false, missing: ['factor không hợp lệ'] };
    const n2 = Math.max(2, Math.round(anim.n * factor));
    const out = POSE.restAnim(sc, n2, anim.fps, anim.name + '_ret' + factor);
    out.meta = Object.assign({}, anim.meta || {}, { retimed: true, retimeFactor: factor });
    for (let k = 0; k < n2; k++) POSE.writeFrame(out, k, POSE.sample(sc, anim, k / factor));
    return { ok: true, anim: out, factor, inFrames: anim.n, outFrames: n2,
      durationS: +((n2 - 1) / anim.fps).toFixed(3), inDurationS: +((anim.n - 1) / anim.fps).toFixed(3) };
  }
  /* 22.7c — Smooth: Gauss σ trên tracks (SOLVE.gaussTracks) — khử jitter. */
  function smoothClip(sc, anim, o = {}) {
    const sigma = o.sigma != null ? o.sigma : PARAMS.secondarySmoothSigma;
    if (sigma <= 0) return { ok: false, missing: ['sigma phải > 0'] };
    const before = popMaxDeg(sc, anim);
    const out = copyAnim(sc, anim, '_smooth');
    SOLVE.gaussTracks(out.tracks, out.n, sigma);
    const after = popMaxDeg(sc, out);
    return { ok: true, anim: out, sigma, popBeforeDeg: before.popMaxDeg, popAfterDeg: after.popMaxDeg,
      popFrame: after.frame, popJoint: after.joint };
  }
  /* 22.7d — Compress: bỏ frame mà nội suy slerp giữa 2 frame giữ vẫn lệch
     ≤ maxErrDeg (xoay) và ≤ 2 mm (tịnh tiến hông). Trả clip thưa + sai số đo thật. */
  function compressClip(sc, anim, maxErrDeg) {
    const thr = maxErrDeg != null ? maxErrDeg : 0.5;
    const kept = [0];
    let maxErr = 0, dropped = 0;
    for (let k = 1; k < anim.n - 1; k++) {
      const last = kept[kept.length - 1], nxt = k + 1;
      const u = (k - last) / (nxt - last);
      const pi = interpolatePoses(POSE.sample(sc, anim, last), POSE.sample(sc, anim, nxt), u);
      const pk = POSE.sample(sc, anim, k);
      let err = 0, terr = 0;
      for (let j = 0; j < sc.nodes.length; j++) {
        if (pi.r[j] && pk.r[j]) err = Math.max(err, M.qangle(pi.r[j], pk.r[j]) * 180 / Math.PI);
        if (pi.t[j] && pk.t[j]) terr = Math.max(terr, M.dist(pi.t[j], pk.t[j]) * MM);
      }
      if (err <= thr && terr <= 2) { dropped++; maxErr = Math.max(maxErr, err); }
      else kept.push(k);
    }
    kept.push(anim.n - 1);
    const out = POSE.restAnim(sc, kept.length, anim.fps, anim.name + '_comp');
    out.meta = Object.assign({}, anim.meta || {}, { compressed: true, compressMaxErrDeg: thr });
    kept.forEach((kf, i) => POSE.writeFrame(out, i, POSE.sample(sc, anim, kf)));
    return { ok: true, anim: out, maxErrDeg: thr, inFrames: anim.n, outFrames: kept.length,
      dropped, keptFrames: kept, maxAchievedErrDeg: +maxErr.toFixed(3) };
  }
  /* 22.7e — Loop: SOLVE.makeLoop + đo loopErr (frame 0 vs frame cuối). */
  function loopClip(sc, anim, o = {}) {
    const blendFrames = o.blendFrames != null ? o.blendFrames : Math.round((PARAMS.loopBlendSec || 0.25) * anim.fps);
    const out = copyAnim(sc, anim, '_loop');
    SOLVE.makeLoop(out.tracks, out.n, blendFrames);
    const p0 = POSE.sample(sc, out, 0), p1 = POSE.sample(sc, out, out.n - 1);
    let loopErr = 0, joint = null;
    for (let j = 0; j < sc.nodes.length; j++) {
      if (!p0.r[j] || !p1.r[j]) continue;
      const d = M.qangle(p0.r[j], p1.r[j]) * 180 / Math.PI;
      if (d > loopErr) { loopErr = d; joint = sc.nodes[j].name; }
    }
    const R = SK.roles(sc);
    let hipDriftMm = null;
    if (R.hips != null) {
      const W0 = SK.worldAt(sc, out, 0), W1 = SK.worldAt(sc, out, out.n - 1);
      const a = M.m4pos(W0[R.hips]), b = M.m4pos(W1[R.hips]);
      hipDriftMm = +(Math.hypot(b[0] - a[0], b[2] - a[2]) * MM).toFixed(1);
    }
    return { ok: true, anim: out, blendFrames, loopErrDeg: +loopErr.toFixed(3), loopJoint: joint, hipDriftMm };
  }
  /* 22.7f — Segment: cắt clip theo trạng thái tiếp xúc (double/single/none).
     Sàn = min (cổ chân / ngón chân) TRÊN TOÀN CLIP — không dùng sàn rest
     (rig BVH/CMU bind pose không đứng: sàn rest thấp hơn sàn thật ~0,7 m
     → cả clip bị nhận là 'none'). */
  function segmentClip(sc, anim, o = {}) {
    const minFrames = o.minFrames != null ? o.minFrames : 3;
    const R = SK.roles(sc);
    let clipFloor = null;
    if (R.foot_L != null || R.foot_R != null) {
      for (let k = 0; k < anim.n; k++) {
        const W = SK.worldAt(sc, anim, k);
        for (const s of ['L', 'R']) {
          if (R['foot_' + s] != null) clipFloor = clipFloor == null ? M.m4pos(W[R['foot_' + s]])[1] : Math.min(clipFloor, M.m4pos(W[R['foot_' + s]])[1]);
          if (R['toe_' + s] != null) clipFloor = clipFloor == null ? M.m4pos(W[R['toe_' + s]])[1] : Math.min(clipFloor, M.m4pos(W[R['toe_' + s]])[1]);
        }
      }
    }
    const states = [];
    for (let k = 0; k < anim.n; k++) { const b = balanceOf(sc, POSE.sample(sc, anim, k), clipFloor != null ? { floorY: clipFloor } : {}); states.push(b.ok ? b.support : 'unknown'); }
    const segments = [];
    let start = 0;
    for (let k = 1; k <= anim.n; k++) {
      if (k === anim.n || states[k] !== states[start]) {
        const len = k - start;
        if (len >= minFrames) segments.push({ name: states[start] + '_' + (segments.length + 1), state: states[start], f0: start, f1: k - 1, frames: len });
        start = k;
      }
    }
    return { ok: true, segments, count: segments.length, frames: anim.n };
  }
  /* 22.7g — Root Motion: quỹ đạo hông (tổng quãng, tịnh tiến ròng, tốc độ, bob). */
  function extractRootMotion(sc, anim, o = {}) {
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['không có hông'] };
    const fps = anim.fps || 30;
    const pts = [];
    for (let k = 0; k < anim.n; k++) pts.push(M.m4pos(SK.worldAt(sc, anim, k)[R.hips]));
    let travel = 0, maxSpeed = 0;
    for (let k = 1; k < pts.length; k++) {
      const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]);
      travel += d; maxSpeed = Math.max(maxSpeed, d * fps);
    }
    const ys = pts.map(p => p[1]);
    const durS = (anim.n - 1) / fps;
    return { ok: true, totalTravelMm: +(travel * MM).toFixed(1),
      netMm: +(Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][2] - pts[0][2]) * MM).toFixed(1),
      meanSpeedMmS: durS ? +(travel * MM / durS).toFixed(1) : 0, maxSpeedMmS: +(maxSpeed * MM).toFixed(1),
      bobMm: +((Math.max(...ys) - Math.min(...ys)) * MM).toFixed(1),
      startMm: pts[0].map(v => +(v * MM).toFixed(1)), endMm: pts[pts.length - 1].map(v => +(v * MM).toFixed(1)) };
  }
  /* 22.7 — Motion Reconstruction pipeline: Sampling → Smoothing → Retiming →
     Compression → Looping → Segmentation (+ Root Motion). Mỗi bước đo được;
     bước nào tham số = đồng nhất thì ghi "bỏ qua" chứ không giả vờ chạy. */
  function reconstructMotion(sc, anim, opts = {}) {
    if (!sc || !anim) return { ok: false, missing: ['thiếu scene/clip'] };
    const stages = [];
    let cur = anim;
    const targetFps = opts.targetFps != null ? opts.targetFps : anim.fps;
    if (targetFps !== anim.fps) { const r = resampleClip(sc, cur, targetFps); stages.push({ stage: '1 sampling', ok: r.ok, inFrames: r.inFrames, outFrames: r.outFrames, detail: anim.fps + ' → ' + targetFps + ' fps (slerp)' }); if (r.ok) cur = r.anim; }
    else stages.push({ stage: '1 sampling', ok: true, inFrames: anim.n, outFrames: anim.n, detail: 'bỏ qua — fps giữ ' + anim.fps });
    const sigma = opts.sigma != null ? opts.sigma : 1.0;
    if (sigma > 0) { const s = smoothClip(sc, cur, { sigma }); stages.push({ stage: '2 smoothing', ok: s.ok, inFrames: cur.n, outFrames: cur.n, maxErrDeg: s.popAfterDeg, detail: 'Gauss σ=' + sigma + ', pop ' + s.popBeforeDeg + '° → ' + s.popAfterDeg + '° @f' + s.popFrame }); if (s.ok) cur = s.anim; }
    else stages.push({ stage: '2 smoothing', ok: true, inFrames: cur.n, outFrames: cur.n, detail: 'bỏ qua — sigma=0' });
    const factor = opts.retimeFactor != null ? opts.retimeFactor : 1;
    if (factor !== 1) { const r = retimeClip(sc, cur, factor); stages.push({ stage: '3 retiming', ok: r.ok, inFrames: r.inFrames, outFrames: r.outFrames, detail: '×' + factor + ', ' + r.inDurationS + 's → ' + r.durationS + 's' }); if (r.ok) cur = r.anim; }
    else stages.push({ stage: '3 retiming', ok: true, inFrames: cur.n, outFrames: cur.n, detail: 'bỏ qua — factor=1' });
    const cThr = opts.compressMaxErrDeg != null ? opts.compressMaxErrDeg : 0.5;
    if (opts.compress !== false) { const c = compressClip(sc, cur, cThr); stages.push({ stage: '4 compression', ok: c.ok, inFrames: c.inFrames, outFrames: c.outFrames, maxErrDeg: c.maxAchievedErrDeg, detail: 'bỏ ' + c.dropped + ' frame, ngưỡng ' + cThr + '°, lệch tối đa ' + c.maxAchievedErrDeg + '°' }); if (c.ok) cur = c.anim; }
    else stages.push({ stage: '4 compression', ok: true, inFrames: cur.n, outFrames: cur.n, detail: 'bỏ qua — compress=false' });
    if (opts.loop) { const l = loopClip(sc, cur, {}); stages.push({ stage: '5 looping', ok: l.ok, inFrames: cur.n, outFrames: cur.n, maxErrDeg: l.loopErrDeg, detail: 'blend ' + l.blendFrames + 'f, loopErr ' + l.loopErrDeg + '° (' + l.loopJoint + '), hipDrift ' + l.hipDriftMm + ' mm' }); if (l.ok) cur = l.anim; }
    else stages.push({ stage: '5 looping', ok: true, inFrames: cur.n, outFrames: cur.n, detail: 'bỏ qua — loop=false' });
    const seg = segmentClip(sc, cur, {});
    stages.push({ stage: '6 segmentation', ok: seg.ok, inFrames: cur.n, outFrames: cur.n, detail: seg.count + ' đoạn: ' + seg.segments.map(s => s.name + ' f' + s.f0 + '–f' + s.f1).join(', ') });
    const root = extractRootMotion(sc, cur, {});
    stages.push({ stage: '7 root motion', ok: root.ok, inFrames: cur.n, outFrames: cur.n, detail: 'quãng ' + root.totalTravelMm + ' mm, tốc độ TB ' + root.meanSpeedMmS + ' mm/s, bob ' + root.bobMm + ' mm' });
    return { ok: true, anim: cur, stages, segments: seg.segments, rootMotion: root,
      inFrames: anim.n, outFrames: cur.n };
  }

  /* 22.9a — Bone Mapping Table cho UI (đội 8): từng cặp xương nguồn→đích,
     cách map, độ dài 2 bên + tỉ lệ, góc lệch rest (độ). */
  function boneMappingTable(srcSc, dstSc, opts = {}) {
    const map = buildBoneMap(srcSc, dstSc, opts);
    const srcLens = measureBoneLengths(srcSc), dstLens = measureBoneLengths(dstSc);
    const srcRest = captureRest(srcSc), dstRest = captureRest(dstSc);
    const Rs = SK.roles(srcSc), Rd = SK.roles(dstSc);
    const roleOfSrc = {}; for (const k in Rs) roleOfSrc[Rs[k]] = k;
    const rows = map.mapped.map(m => {
      const role = roleOfSrc[m.src] || null;
      const sl = role ? (srcLens.bones.find(b => b.role === role) || {}).lengthMm : null;
      const dl = role ? (dstLens.bones.find(b => b.role === role) || {}).lengthMm : null;
      let restAngleDeg = null;
      if (srcRest.restW && dstRest.restW && srcRest.restW[m.src] && dstRest.restW[m.dst]) {
        const qs = M.m32q(M.m4rot3(srcRest.restW[m.src])), qd = M.m32q(M.m4rot3(dstRest.restW[m.dst]));
        restAngleDeg = +(M.qangle(qs, qd) * 180 / Math.PI).toFixed(2);
      }
      return { src: m.srcName, dst: m.dstName, role, method: m.how,
        srcLenMm: sl, dstLenMm: dl, lenRatio: (sl && dl) ? +(dl / sl).toFixed(3) : null, restAngleDeg };
    });
    const restAngles = rows.map(r => r.restAngleDeg).filter(v => v != null);
    return { ok: true, rows, mapped: rows.length, unmappedSrc: map.unmappedSrc, unmappedDst: map.unmappedDst,
      srcRoles: map.srcRoles, dstRoles: map.dstRoles,
      meanRestAngleDeg: restAngles.length ? +(restAngles.reduce((a, b) => a + b, 0) / restAngles.length).toFixed(2) : null,
      maxRestAngleDeg: restAngles.length ? +Math.max(...restAngles).toFixed(2) : null };
  }
  /* 22.9 — Motion Retargeting Engine: 8 bước có số đo (map → alignment →
     length norm → orientation → root motion → IK/FK → contact → preview).
     Lõi là retargetClip (v2); hàm này chỉ bọc thêm bảng đo từng bước. */
  function retargetMotion22(srcSc, srcAnim, dstSc, opts = {}) {
    if (!srcSc || !srcAnim || !dstSc) return { ok: false, missing: ['thiếu scene nguồn / clip nguồn / rig đích'] };
    const stages = [];
    const table = boneMappingTable(srcSc, dstSc, opts);
    stages.push({ stage: '1 bone mapping', ok: table.ok, detail: table.mapped + ' cặp map (role/name/alias), chưa map nguồn: ' + table.unmappedSrc.length + ', đích: ' + table.unmappedDst.length,
      mapped: table.mapped, unmappedSrc: table.unmappedSrc, unmappedDst: table.unmappedDst });
    stages.push({ stage: '2 skeleton alignment', ok: table.ok, detail: 'góc lệch rest TB ' + table.meanRestAngleDeg + '°, tối đa ' + table.maxRestAngleDeg + '° (rest 2 rig khác nhau là bình thường — mode py giữ hướng thế giới)',
      meanRestAngleDeg: table.meanRestAngleDeg, maxRestAngleDeg: table.maxRestAngleDeg });
    const srcLens = measureBoneLengths(srcSc), dstLens = measureBoneLengths(dstSc);
    const rt = retargetClip(srcSc, srcAnim, dstSc, opts);
    if (!rt.ok) { stages.push({ stage: '3 length normalization', ok: false, detail: 'retarget thất bại: ' + (rt.missing || []).join('; ') }); return { ok: false, stages, missing: rt.missing }; }
    const limbRatio = {};
    for (const k of ['thighMm', 'shinMm', 'upperarmMm', 'forearmMm']) {
      if (srcLens.limbs[k] && dstLens.limbs[k]) limbRatio[k] = +(dstLens.limbs[k] / srcLens.limbs[k]).toFixed(3);
    }
    stages.push({ stage: '3 length normalization', ok: true, detail: 'hipScale ' + rt.hipScale + ' (chân nguồn ' + rt.srcHipHeightM + ' m → đích ' + rt.dstHipHeightM + ' m), tỉ lệ chi: ' + JSON.stringify(limbRatio),
      hipScale: rt.hipScale, limbRatio });
    stages.push({ stage: '4 orientation correction', ok: true, detail: 'mode ' + rt.mode + ': worldErr TB ' + rt.meanWorldErrDeg + '° / tối đa ' + rt.maxWorldErrDeg + '°, basisErr TB ' + rt.meanBasisErrDeg + '° / tối đa ' + rt.maxBasisErrDeg + '°, endPos TB ' + rt.meanEndPosMm + ' mm / tối đa ' + rt.maxEndPosMm + ' mm',
      meanWorldErrDeg: rt.meanWorldErrDeg, maxWorldErrDeg: rt.maxWorldErrDeg, meanBasisErrDeg: rt.meanBasisErrDeg, maxBasisErrDeg: rt.maxBasisErrDeg, meanEndPosMm: rt.meanEndPosMm, maxEndPosMm: rt.maxEndPosMm });
    const srcRoot = extractRootMotion(srcSc, srcAnim, {}), dstRoot = extractRootMotion(dstSc, rt.anim, {});
    stages.push({ stage: '5 root motion transfer', ok: srcRoot.ok && dstRoot.ok, detail: 'hông nguồn quãng ' + srcRoot.totalTravelMm + ' mm → đích ' + dstRoot.totalTravelMm + ' mm (tỉ lệ ' + (srcRoot.totalTravelMm ? +(dstRoot.totalTravelMm / srcRoot.totalTravelMm).toFixed(3) : '—') + '; lệch tuyệt đối ' + Math.abs(dstRoot.totalTravelMm - srcRoot.totalTravelMm * rt.hipScale).toFixed(1) + ' mm so với ×hipScale — do FLOOR clamp/khóa chân điều chỉnh hông, không phải sai tỉ lệ), bob nguồn ' + srcRoot.bobMm + ' mm → đích ' + dstRoot.bobMm + ' mm',
      srcTravelMm: srcRoot.totalTravelMm, dstTravelMm: dstRoot.totalTravelMm });
    const fb = rt.footBefore, fa = rt.footAfter;
    stages.push({ stage: '6 IK/FK correction', ok: true, detail: 'Fix B + foot-lock: slide ' + (fb ? fb.maxSlideMm : '—') + ' → ' + (fa ? fa.maxSlideMm : '—') + ' mm; ' + (rt.contact && rt.contact.ok ? (rt.contact.note || ('đã neo ' + rt.contact.applied + '/' + rt.contact.framesLocked + ' frame')) : ('không neo — ' + (rt.contact && rt.contact.note ? rt.contact.note : (rt.contact && rt.contact.error) || 'in-place'))),
      slideBeforeMm: fb ? fb.maxSlideMm : null, slideAfterMm: fa ? fa.maxSlideMm : null });
    stages.push({ stage: '7 contact preservation', ok: true, detail: 'sink ' + (fb ? fb.maxSinkMm : '—') + ' → ' + (fa ? fa.maxSinkMm : '—') + ' mm (FLOOR clamp), slide ' + (fb ? fb.maxSlideMm : '—') + ' → ' + (fa ? fa.maxSlideMm : '—') + ' mm',
      sinkBeforeMm: fb ? fb.maxSinkMm : null, sinkAfterMm: fa ? fa.maxSinkMm : null });
    const prev = [];
    for (const k of [0, Math.floor(rt.anim.n / 2), rt.anim.n - 1]) {
      const p = POSE.sample(dstSc, rt.anim, k), b = balanceOf(dstSc, p), c = comOf(dstSc, p);
      prev.push({ frame: k, comHeightMm: c.ok ? +(c.com[1] * MM).toFixed(0) : null, support: b.support, marginMm: b.marginMm });
    }
    stages.push({ stage: '8 preview', ok: true, detail: '3 frame mẫu: ' + prev.map(x => 'f' + x.frame + ' COM ' + x.comHeightMm + ' mm / ' + x.support + ' / margin ' + x.marginMm + ' mm').join(' · '), frames: prev });
    return { ok: true, anim: rt.anim, stages, map: rt.map, mode: rt.mode, hipScale: rt.hipScale,
      meanWorldErrDeg: rt.meanWorldErrDeg, maxWorldErrDeg: rt.maxWorldErrDeg,
      meanBasisErrDeg: rt.meanBasisErrDeg, maxBasisErrDeg: rt.maxBasisErrDeg,
      meanEndPosMm: rt.meanEndPosMm, maxEndPosMm: rt.maxEndPosMm, footBefore: fb, footAfter: fa, contact: rt.contact,
      frames: rt.frames, fps: rt.fps };
  }

  return { VERSION: '1.0-cascadeur', PARAMS, params, setParam,
    // §14 retarget
    captureRest, buildBoneMap, retargetPoseFrame, measureRetargetError, retargetClip, detectContactAnchors, lockFeetToClip, footMetrics, hipHeight, limbLens,
    // §8 IK Fix B
    solveTwoBoneFixB, compareSolvers, dragSolve, calibratePoleAngleFixB, poleErrorFixB, poleRefDir, poleAngleToPole, samplePosesFixB,
    // §07 physics
    SEGMENT_MASS, comOf, comTrajectory, supportPolygon, balanceOf, dynamicStabilityOf, momentumOf, jumpLandingOf,
    detectIssues, analyzeClip, applyPhysicsCorrections, groundProject, vizData,
    // §06 pose + §05 hand
    JOINT_LIMITS, jointFlexDeg, validateJointLimits, HAND_FORMS, handFormMeasure, fingerBones, applyHandForm, handMorph,
    footContactOf, handContactOf, PRESETS, POSE_LIBRARY, applyPreset, groundPose, PROMPTS, matchPrompt, textToPose, imageToPoseStatus,
    mirrorPoseSafe, interpolatePoses, symmetryOf, correctPose, shiftHipsKeepFeet, runPosePipeline,
    // §10 motion
    MOTION_TYPES, AIProvider, buildClip, crossfadeClips, generateMotion,
    // §12 secondary + §9 player
    secondaryLag, createPlayer, selfCheck, HOOK_SPEC, PANEL_SPEC,
    // Part 22 video mocap (22.6 / 22.7 / 22.9)
    ROLE_PARENT, MOCAP_LEVELS, measureBoneLengths, skeletonFromLandmarks,
    copyAnim, popMaxDeg, resampleClip, retimeClip, smoothClip, compressClip, loopClip, segmentClip, extractRootMotion, reconstructMotion,
    boneMappingTable, retargetMotion22 };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.CASCADEUR = CASCADEUR;
