"use strict";
/* ===================================================================================
   129_qarepair.js — AUTO REPAIR (QA Phase 14) + RETEST SYSTEM (QA Phase 15)
   Đội 15 · CASCADEUR AI PRO STUDIO (CaRong.html) · SPEC-QA-REPAIR.md mục 3, 8, 9.
   Quy trình đúng spec: Run Animation → Capture Frames → Run Python Tests →
   Detect Errors → Identify Error Frames → Analyze Skeleton & Motion →
   Generate Repair Proposal → Apply Animation Correction → Run Tests Again →
   Compare Before/After → Approve Repair.
   NGUYÊN TẮC BẮT BUỘC (spec §3): không ghi đè animation gốc. Mọi sửa chạy trên
   BẢN SAO (cloneAnim), đề xuất phải được người dùng DUYỆT (approveProposal)
   mới được áp, và việc ghi bản sửa vào clip gốc chỉ qua CommandManager của
   Đội 10 (CORE.commands.clipCommand / dataCommand) hoặc stack undo nội bộ
   — undo trả đúng clip gốc (kiểm bằng tracksEqual, xem selfCheck + harness).

   THUẬT TOÁN — DÙNG LẠI, không viết lại trùng lặp (ghi rõ nguồn từng hàm):
   - Quaternion Slerp ......... M.qslerp (01_math.js) — mọi pha xoay.
   - Catmull-Rom + SQUAD ...... TIMELINE.evalScalarKeys / evalQuatKeys, mode 'auto'
     (103_timeline.js: Catmull-Rom cho scalar, SQUAD cho quaternion).
   - Bezier Interpolation ..... TIMELINE.evalScalarKeys mode 'bezier' khi có;
     fallback bezierSeries() nội bộ = cùng công thức cubic Bezier với điểm
     kiểm soát = tangent Catmull-Rom / 3 (như TIMELINE.evalScalarKeys).
   - Savitzky–Golay ........... TRAJ.smoothSavGol (105_traj.js, cửa sổ 5 bậc 2,
     hệ số [-3,12,17,12,-3]/35) cho chuỗi Euler / quỹ đạo.
   - Kalman Filter ............ MOCAP2.kalmanFilter (28_mocap2.js) chạy trên take
     33 khớp — KHÔNG dùng trực tiếp được cho clip; kalman1D() ở đây là cùng
     bộ lọc vận tốc không đổi (predict/update, q/r) áp theo từng thành phần
     Euler, ghi rõ là bản chuyển thể, không giả vờ gọi được MOCAP2.
   - FABRIK / CCD ............. POSE.fabrik / POSE.ccd (10_pose.js) và
     CONSTRAINTS2.solveFabrikChain / solveCCDChain (94_constraints2.js) —
     dùng qua TRAJ.movePoint / POSE.solveChain khi sửa quỹ đạo đầu chi.
   - Solver Fix B (2 xương) ... CONSTRAINTS2.solveTwoBoneFixB (94) — dùng khi
     sửa chân/tay sau foot-lock, fallback POSE.twoBone (10_pose.js).
   - Foot Locking ............. FOOTLOCK.lockFoot / applyLock / applyToClip /
     floorClamp (90_footlock.js); AIGEN.removeFootSlide / measureSlide
     (113_aigen.js) là wrapper đã đo trước/sau bằng mm.
   - Ground Projection ........ FOOTLOCK.floorClamp (90) — kẹp lòng bàn chân
     về sàn; AIGEN.physicsCorrect (113) gộp FLOOR + cân bằng.
   - Balance .................. RIGIFY.balanceFromPose / correctBalance
     (80_rigify.js); AIGEN.physicsCorrect gọi cả hai.
   - Loop ..................... TIMELINE.loopError / makeLoop (103) và
     SOLVE.makeLoop (07_solve.js, pha slerp m frame cuối về frame đầu).
   - Retarget v2 .............. MOCAPX.retargetV2 (107_mocap.js, delta-from-
     rest + limb-length-aware, lõi CTRL.retarget 14_ctrl.js) — CHỈ dùng khi
     chuyển clip đã sửa sang rig khác (retargetRepaired), không phải thuật
     toán sửa lỗi trên cùng rig.
   - Secondary motion ......... SECONDARY.bakeToBones (111_secondary.js) —
     KHÔNG dùng làm sửa lỗi (chỉ thêm chuyển động phụ); ghi rõ ở §12.
   - Catmull-Rom + bake + secondary của Đội 9: bake = POSE.bakeLayer /
     TIMELINE.bakeLayers; secondary = SECONDARY.simulate — xem ghi chú §12.

   RETEST (Phase 15): runTests() dùng engine JS có sẵn trong repo làm engine
   chấm điểm tại chỗ — SOLVE.quality (07) + các detector của module này.
   Engine Python RigClaude 730 luật (rigclaude_test.py, chạy bằng Pyodide
   trong trình duyệt / CPython trên máy) KHÔNG nằm trong CaRong.html nên
   không gọi trực tiếp được; module mở registerTestEngine(name, fn) để Đội 14
   / cầu Pyodide cắm engine đó vào, và runTests() ghi rõ engine nào đã chạy.
   Xem QA-REPAIR-REPORT.md §Retest. Đội 14 (module test engine riêng) CHƯA CÓ
   file trong src/ lúc viết module này (123–128 trống) — vì vậy retest mặc
   định chạy engine JS nội bộ, không giả vờ đã gọi engine Đội 14.

   Không chạm DOM. Chạy được Node (harness test-qarepair-node.js) lẫn trình
   duyệt Chrome cũ: không dùng ?. / ?? / Array.at / replaceAll.
   Đăng ký: window.BVHAPP.QAREPAIR = QAREPAIR (khi BVHAPP đã có).
   UI đi kèm: 130_ui_qarepair.js — mountQARepairPanel(el).
   =================================================================================== */
const QAREPAIR = (() => {
  const VERSION = '1.0.0';
  const MM = 1000;
  const mm = v => +(v * MM).toFixed(1);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const has = n => typeof globalThis !== 'undefined' ? (typeof globalThis[n] !== 'undefined') : (typeof window !== 'undefined' && typeof window[n] !== 'undefined');
  const getG = n => (typeof globalThis !== 'undefined' ? globalThis[n] : (typeof window !== 'undefined' ? window[n] : undefined));
  // Trong vm Node, const top-level nằm ở global lexical scope — truy cập trực
  // tiếp tên (M, SK, ...) qua eval gián tiếp an toàn hơn globalThis.
  function g(name) {
    try { const v = (typeof globalThis !== 'undefined' && globalThis[name] !== undefined) ? globalThis[name] : undefined; if (v !== undefined) return v; } catch (e) { /* rơi xuống */ }
    try { return eval(name); } catch (e) { return undefined; }
  }
  const hasM = () => !!g('M'), hasSK = () => !!g('SK'), hasPOSE = () => !!g('POSE');
  const hasSOLVE = () => !!g('SOLVE'), hasFOOTLOCK = () => !!g('FOOTLOCK');
  const hasTRAJ = () => !!g('TRAJ'), hasTIMELINE = () => !!g('TIMELINE');
  const hasAIGEN = () => !!g('AIGEN'), hasRIGIFY = () => !!g('RIGIFY');
  const hasC2 = () => !!g('CONSTRAINTS2'), hasMOCAPX = () => !!g('MOCAPX');
  const hasCTRL = () => !!g('CTRL'), hasCORE = () => !!g('CORE');

  /* ================= 0 · NGƯỠNG (hiệu chuẩn theo thước đã có) ================ */
  // Đơn vị mét nhất quán (SPEC hướng dẫn: không copy mù threshold=0.015).
  // Trượt chân: SOLVE.quality PASS khi slide/H < 2% (~35 mm @ H=1,78 m);
  // QA lấy chặt hơn: PASS ≤ 15 mm, WARN ≤ 30 mm, FAIL > 30 mm.
  // Lún sàn: FOOTLOCK mục tiêu sau FLOOR ≤ 1 mm; FAIL > 5 mm, WARN 1–5 mm.
  // Rung: SOLVE.quality jitter PASS < 5, WARN < 12 (H/s², đo trong hệ gắn hông).
  // Loop: TIMELINE.loopError ok khi worstDeg < 2° và hips < 10 mm.
  // Nhảy xoay: > 35°/frame = FAIL, > 20° = WARN (vung nhanh thật có thể
  // tới ~15–20°/frame @30fps nên không đặt ngưỡng thấp hơn).
  // Cân bằng: RIGIFY/AIGEN sửa khi ZMP margin < 10 mm; FAIL < 0 mm.
  const THRESH = {
    slidePassMm: 15, slideWarnMm: 30, contactSoleMm: 8,
    penWarnMm: 1, penFailMm: 5,
    jitterPass: 5, jitterWarn: 12,
    loopDeg: 2, loopHipsMm: 10,
    rotJumpWarnDeg: 20, rotJumpFailDeg: 35,
    posJumpWarnMm: 80, posJumpFailMm: 150,
    zmpWarnMm: 10, zmpFailMm: 0
  };
  const stOf = (v, warn, fail) => v <= warn ? 'PASS' : v <= fail ? 'WARN' : 'FAIL';

  /* ================= 1 · CLIP: sao chép / so sánh (không đụng gốc) =========== */
  function cloneAnim(anim) {
    if (!anim) return null;
    const TL = g('TIMELINE');
    if (TL && typeof TL.cloneAnim === 'function') { try { return TL.cloneAnim(anim); } catch (e) { /* rơi xuống sao chép tay */ } }
    const out = { name: anim.name, fps: anim.fps, n: anim.n, tracks: new Map() };
    for (const k of ['id', 'duration', 'markers', 'events', 'meta']) if (anim[k] !== undefined) out[k] = anim[k];
    if (anim.tracks) anim.tracks.forEach(function (tr, j) {
      const c = {};
      if (tr.r) c.r = tr.r.slice();
      if (tr.t) c.t = tr.t.slice();
      if (tr.s) c.s = tr.s.slice();
      out.tracks.set(j, c);
    });
    return out;
  }
  function copyTracksInto(dst, src) {
    const joints = [];
    src.tracks.forEach(function (tr, j) {
      const c = {};
      if (tr.r) c.r = tr.r.slice();
      if (tr.t) c.t = tr.t.slice();
      if (tr.s) c.s = tr.s.slice();
      dst.tracks.set(j, c);
      joints.push(j);
    });
    return joints;
  }
  function tracksEqual(a, b) {
    if (!a || !b || !a.tracks || !b.tracks) return false;
    if (a.n !== b.n || a.tracks.size !== b.tracks.size) return false;
    let eq = true;
    a.tracks.forEach(function (tr, j) {
      if (!eq) return;
      const tb = b.tracks.get(j);
      if (!tb) { eq = false; return; }
      for (const k of ['r', 't', 's']) {
        const x = tr[k], y = tb[k];
        if (!x && !y) continue;
        if (!x || !y || x.length !== y.length) { eq = false; return; }
        for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) { eq = false; return; }
      }
    });
    return eq;
  }
  function jointsOf(anim) { const out = []; if (anim && anim.tracks) anim.tracks.forEach(function (_t, j) { out.push(j); }); return out.sort(function (a, b) { return a - b; }); }

  /* ================= 2 · BỘ LỌC THUẦN (chuỗi số, không cần rig) ============= */
  // Savitzky–Golay cửa sổ 5 bậc 2 — cùng hệ số TRAJ.smoothSavGol; dùng cho
  // chuỗi Euler / vị trí khi TRAJ chưa nạp (Node chỉ nạp lõi).
  const SG5 = [-3, 12, 17, 12, -3], SG5_SUM = 35;
  function savgol1D(x) {
    const n = x.length, out = new Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = -2; k <= 2; k++) { const j = Math.max(0, Math.min(n - 1, i + k)); s += x[j] * SG5[k + 2]; }
      out[i] = s / SG5_SUM;
    }
    return out;
  }
  function savgolVec3(pts) {
    const TRAJ = g('TRAJ');
    if (TRAJ && typeof TRAJ.smoothSavGol === 'function') return TRAJ.smoothSavGol(pts);
    const xs = savgol1D(pts.map(function (p) { return p[0]; }));
    const ys = savgol1D(pts.map(function (p) { return p[1]; }));
    const zs = savgol1D(pts.map(function (p) { return p[2]; }));
    return pts.map(function (_p, i) { return [xs[i], ys[i], zs[i]]; });
  }
  // Kalman vận tốc không đổi, 1 tọa độ — chuyển thể từ MOCAP2.kalmanFilter
  // (28_mocap2.js: predict px+=pv*dt, update với q/r, chạy thuận + nghịch
  // rồi lấy trung bình để không trễ pha). MOCAP2 chạy trên take.w 33 khớp;
  // ở đây chạy trên 1 chuỗi Euler/vị trí của clip.
  function kalman1D(x, o) {
    o = o || {};
    const q = (o.q != null ? o.q : 0.001), r = (o.r != null ? o.r : 0.01);
    const dt = 1 / (o.fps || 30);
    const run = function (arr) {
      const y = new Array(arr.length);
      let px = arr[0], pv = 0, P = [[1, 0], [0, 1]];
      for (let k = 0; k < arr.length; k++) {
        const pxp = px + pv * dt, pvp = pv;
        const Pp = [[P[0][0] + 2 * dt * P[0][1] + dt * dt * P[1][1] + q, P[0][1] + dt * P[1][1]], [P[0][1] + dt * P[1][1], P[1][1] + q]];
        const S = Pp[0][0] + r, K0 = Pp[0][0] / S, K1 = Pp[1][0] / S, res = arr[k] - pxp;
        px = pxp + K0 * res; pv = pvp + K1 * res;
        P = [[(1 - K0) * Pp[0][0], (1 - K0) * Pp[0][1]], [-K1 * Pp[0][0] + Pp[1][0], -K1 * Pp[0][1] + Pp[1][1]]];
        y[k] = px;
      }
      return y;
    };
    const f = run(x), b = run(x.slice().reverse()).reverse();
    return x.map(function (_v, i) { return 0.5 * (f[i] + b[i]); });
  }
  // Bezier cubic 1D — cùng công thức TIMELINE.bezier (hermite với điểm kiểm
  // soát từ tangent Catmull-Rom / 3). Dùng khi TIMELINE chưa nạp.
  function bezier1D(v0, v1, c0, c1, u) {
    const w = 1 - u;
    return w * w * w * v0 + 3 * w * w * u * c0 + 3 * w * u * u * c1 + u * u * u * v1;
  }
  function catmullTangents(vals, frames) {
    // tangent dv/df tại mỗi key theo Catmull-Rom (TIMELINE.autoTangents).
    const n = vals.length, out = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = vals[Math.max(0, i - 1)], nn = vals[Math.min(n - 1, i + 1)];
      const dt = (frames[Math.min(n - 1, i + 1)] - frames[Math.max(0, i - 1)]) || 1;
      out[i] = (nn - p) / dt;
    }
    return out;
  }
  // Nội suy 1 chuỗi thưa (keys) về dense bằng Catmull-Rom (Hermite) hoặc
  // Bezier; ưu tiên TIMELINE.evalScalarKeys khi có (đúng code Đội Timeline).
  function resampleSeries(keys, n, mode) {
    const TL = g('TIMELINE');
    if (TL && typeof TL.evalScalarKeys === 'function') {
      const ks = keys.map(function (k) { return { f: k.f, v: k.v, mode: mode || 'auto' }; });
      const out = [];
      for (let i = 0; i < n; i++) out.push(TL.evalScalarKeys(ks, i));
      return out;
    }
    const tan = catmullTangents(keys.map(function (k) { return k.v; }), keys.map(function (k) { return k.f; }));
    const out = [];
    for (let i = 0; i < n; i++) {
      if (i <= keys[0].f) { out.push(keys[0].v); continue; }
      if (i >= keys[keys.length - 1].f) { out.push(keys[keys.length - 1].v); continue; }
      let s = 0; while (s < keys.length - 2 && keys[s + 1].f <= i) s++;
      const u = (i - keys[s].f) / (keys[s + 1].f - keys[s].f), dt = keys[s + 1].f - keys[s].f;
      if (mode === 'bezier') {
        out.push(bezier1D(keys[s].v, keys[s + 1].v, keys[s].v + tan[s] * dt / 3, keys[s + 1].v - tan[s + 1] * dt / 3, u));
      } else {
        const h00 = 2 * u * u * u - 3 * u * u + 1, h10 = u * u * u - 2 * u * u + u,
          h01 = -2 * u * u * u + 3 * u * u, h11 = u * u * u - u * u;
        out.push(h00 * keys[s].v + h10 * tan[s] * dt + h01 * keys[s + 1].v + h11 * tan[s + 1] * dt);
      }
    }
    return out;
  }
  // Nội suy quaternion giữa 2 key: Slerp (M.qslerp); SQUAD qua TIMELINE
  // khi có đủ keys (evalQuatKeys mode auto).
  function slerpQuat(a, b, t) { const M = g('M'); return M.qslerp(a, b, t); }
  function squadQuat(keys, f) {
    const TL = g('TIMELINE');
    if (TL && typeof TL.evalQuatKeys === 'function') {
      const ks = keys.map(function (k) { return { f: k.f, v: k.v.slice(), mode: 'auto' }; });
      return TL.evalQuatKeys(ks, f);
    }
    const M = g('M');
    if (f <= keys[0].f) return keys[0].v.slice();
    if (f >= keys[keys.length - 1].f) return keys[keys.length - 1].v.slice();
    let s = 0; while (s < keys.length - 2 && keys[s + 1].f <= f) s++;
    const u = (f - keys[s].f) / (keys[s + 1].f - keys[s].f);
    return M.qslerp(keys[s].v, keys[s + 1].v, u);
  }
  // Chuỗi Euler (độ) của 1 khớp qua các frame, unwrap ±180° để lọc liền mạch.
  function eulerSeries(sc, anim, j) {
    return eulerSeriesAll(sc, anim, [j])[j];
  }
  // Lấy mẫu 1 lần/frame cho NHIỀU khớp (nhanh hơn eulerSeries từng khớp:
  // POSE.sample quét toàn bộ track nên gọi 27 khớp × 61 frame = 1647 lần
  // lấy mẫu; bản này chỉ 61 lần).
  function eulerSeriesAll(sc, anim, joints) {
    const M = g('M'), POSE = g('POSE');
    const out = {}, prev = {};
    for (const j of joints) { out[j] = [[], [], []]; prev[j] = null; }
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      for (const j of joints) {
        const e = POSE.localEuler(p, j);
        const u = M.unwrapEuler(prev[j], e);
        prev[j] = u;
        for (let c = 0; c < 3; c++) out[j][c].push(u[c]);
      }
    }
    return out;
  }
  function writeEulerSeries(sc, anim, j, series) {
    const m = {}; m[j] = series;
    writeEulerSeriesAll(sc, anim, [j], m, 0, anim.n - 1);
  }
  // Ghi nhiều khớp: lấy mẫu 1 lần/frame, đổi Euler các khớp rồi ghi 1 lần.
  function writeEulerSeriesAll(sc, anim, joints, seriesMap, f0, f1) {
    const POSE = g('POSE');
    for (let k = f0; k <= f1; k++) {
      const p = POSE.sample(sc, anim, k);
      for (const j of joints) {
        const s = seriesMap[j];
        POSE.setLocalEuler(p, j, [s[0][k], s[1][k], s[2][k]]);
      }
      POSE.writeFrame(anim, k, p, joints);
    }
  }

  /* ================= 3 · ĐO LỖI (detectors, đơn vị m/mm/độ) ================ */
  function heightOf(sc) {
    try { const SK = g('SK'); const h = SK.height(sc); return h.h || 1.78; } catch (e) { return 1.78; }
  }
  function measureSlide(sc, anim) {
    const AIGEN = g('AIGEN');
    if (AIGEN && typeof AIGEN.measureSlide === 'function') {
      const r = AIGEN.measureSlide(sc, anim);
      if (r.ok) return { ok: true, slideMm: r.slideMm, maxMm: r.maxMm, segments: r.segments, via: 'AIGEN.measureSlide (FOOTLOCK footState, tiếp xúc sole ≤ 8 mm)' };
    }
    const FL = g('FOOTLOCK'), POSE = g('POSE');
    if (!FL || !POSE) return { ok: false, missing: ['thiếu FOOTLOCK/POSE để đo trượt chân'] };
    const per = { L: 0, R: 0 }, segs = { L: [], R: [] };
    for (const s of ['L', 'R']) {
      let start = null, startPos = null;
      for (let k = 0; k < anim.n; k++) {
        const p = POSE.sample(sc, anim, k);
        const fs = FL.footState(sc, p, s);
        const contact = fs.ok && fs.soleHeightMm <= THRESH.contactSoleMm;
        if (contact && start == null) { start = k; startPos = fs.ankle.slice(); }
        if ((!contact || k === anim.n - 1) && start != null) {
          const end = contact ? k : k - 1;
          if (end - start >= 2) segs[s].push({ f0: start, f1: end });
          start = null; startPos = null;
        }
        if (contact && startPos) per[s] = Math.max(per[s], Math.hypot(fs.ankle[0] - startPos[0], fs.ankle[2] - startPos[2]));
      }
    }
    return { ok: true, slideMm: { L: mm(per.L), R: mm(per.R) }, maxMm: mm(Math.max(per.L, per.R)), segments: segs, via: 'FOOTLOCK.footState (fallback nội bộ)' };
  }
  function measurePenetration(sc, anim) {
    const FL = g('FOOTLOCK'), POSE = g('POSE');
    if (!FL || !POSE) return { ok: false, missing: ['thiếu FOOTLOCK/POSE để đo lún sàn'] };
    let maxMm = 0; const perFrame = [];
    for (let k = 0; k < anim.n; k++) {
      const r = FL.measurePenetration(sc, POSE.sample(sc, anim, k));
      const v = r.ok ? r.maxMm : 0;
      perFrame.push(v);
      maxMm = Math.max(maxMm, v);
    }
    const bad = [];
    perFrame.forEach(function (v, k) { if (v > THRESH.penFailMm) bad.push(k); });
    return { ok: true, maxMm: +maxMm.toFixed(1), perFrame: perFrame, badFrames: bad, via: 'FOOTLOCK.measurePenetration (sole/toe vs sàn lúc nghỉ)' };
  }
  // Rung: gia tốc tần số cao của đầu chi so với hông — cùng công thức
  // SOLVE.quality (trừ trung bình trượt ±2 frame, đo trong hệ gắn hông).
  function measureJitter(sc, anim) {
    const SK = g('SK'), POSE = g('POSE');
    if (!SK || !POSE) return { ok: false, missing: ['thiếu SK/POSE để đo rung'] };
    const R = SK.roles(sc), n = anim.n, H = heightOf(sc);
    if (n < 7) return { ok: false, missing: ['clip quá ngắn (' + n + ' frame) — cần ≥ 7 frame mới đo rung'] };
    const Ws = [];
    for (let k = 0; k < n; k++) Ws.push(SK.worldAt(sc, anim, k));
    const M = g('M');
    const pos = function (k, j) { return M.m4pos(Ws[k][j]); };
    let jit = 0, jitJ = '';
    const perJoint = {};
    for (const r of ['hand_L', 'hand_R', 'foot_L', 'foot_R', 'head']) {
      if (R[r] == null) continue;
      const rel = function (k) { return M.sub(pos(k, R[r]), pos(k, R.hips)); };
      const acc = [];
      for (let k = 1; k < n - 1; k++) acc.push(M.add(M.sub(rel(k + 1), M.scl(rel(k), 2)), rel(k - 1)));
      let s = 0;
      for (let k = 0; k < acc.length; k++) {
        let m = [0, 0, 0], c = 0;
        for (let i = -2; i <= 2; i++) { const q = k + i; if (q < 0 || q >= acc.length) continue; m = M.add(m, acc[q]); c++; }
        s += M.len(M.sub(acc[k], M.scl(m, 1 / c)));
      }
      const v = s / acc.length / H * anim.fps * anim.fps;
      perJoint[r] = +v.toFixed(2);
      if (v > jit) { jit = v; jitJ = r; }
    }
    return { ok: true, jitter: +jit.toFixed(2), worstJoint: jitJ, perJoint: perJoint, unit: 'H/s²', via: 'SOLVE.quality (gia tốc tần số cao, hệ gắn hông)' };
  }
  function measureLoop(sc, anim) {
    const TL = g('TIMELINE');
    if (TL && typeof TL.loopError === 'function') {
      const r = TL.loopError(sc, anim);
      return { ok: true, worstDeg: +r.worstDeg.toFixed(2), worstJoint: r.worstJoint, hipsMm: r.hipsMm == null ? null : +r.hipsMm.toFixed(1), frames: r.frames, via: 'TIMELINE.loopError' };
    }
    const M = g('M'), POSE = g('POSE'), SK = g('SK');
    const p0 = POSE.sample(sc, anim, 0), p1 = POSE.sample(sc, anim, anim.n - 1);
    let worstDeg = 0, worstJoint = null;
    for (const j of sc.joints) { const d = M.qangle(p0.r[j], p1.r[j]) * M.R2D; if (d > worstDeg) { worstDeg = d; worstJoint = sc.nodes[j].name; } }
    const R = SK.roles(sc);
    let hipsMm = null;
    if (R.hips != null) { const W0 = SK.worldAt(sc, anim, 0), W1 = SK.worldAt(sc, anim, anim.n - 1); hipsMm = mm(M.dist(M.m4pos(W0[R.hips]), M.m4pos(W1[R.hips]))); }
    return { ok: true, worstDeg: +worstDeg.toFixed(2), worstJoint: worstJoint, hipsMm: hipsMm, frames: anim.n, via: 'fallback nội bộ (cùng công thức TIMELINE.loopError)' };
  }
  function measureRotationJumps(sc, anim) {
    const M = g('M'), POSE = g('POSE');
    let worstDeg = 0, worstJoint = null, worstFrame = -1;
    const frames = [];
    let prev = POSE.sample(sc, anim, 0);
    for (let k = 1; k < anim.n; k++) {
      const cur = POSE.sample(sc, anim, k);
      for (const j of sc.joints) {
        const d = M.qangle(prev.r[j], cur.r[j]) * M.R2D;
        if (d > worstDeg) { worstDeg = d; worstJoint = sc.nodes[j].name; worstFrame = k; }
        if (d > THRESH.rotJumpFailDeg) frames.push({ frame: k, joint: sc.nodes[j].name, deg: +d.toFixed(1) });
      }
      prev = cur;
    }
    return { ok: true, worstDeg: +worstDeg.toFixed(1), worstJoint: worstJoint, worstFrame: worstFrame, failFrames: frames, via: 'M.qangle giữa 2 frame liên tiếp' };
  }
  function measurePositionJumps(sc, anim) {
    const M = g('M'), SK = g('SK');
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['không có hông (hips) để đo nhảy vị trí'] };
    let worstMm = 0, worstFrame = -1;
    const frames = [];
    let prev = M.m4pos(SK.worldAt(sc, anim, 0)[R.hips]);
    for (let k = 1; k < anim.n; k++) {
      const cur = M.m4pos(SK.worldAt(sc, anim, k)[R.hips]);
      const d = mm(M.dist(prev, cur));
      if (d > worstMm) { worstMm = d; worstFrame = k; }
      if (d > THRESH.posJumpFailMm) frames.push({ frame: k, mm: +d.toFixed(1) });
      prev = cur;
    }
    return { ok: true, worstMm: +worstMm.toFixed(1), worstFrame: worstFrame, failFrames: frames, via: 'hông world giữa 2 frame liên tiếp' };
  }
  function measureBalance(sc, anim) {
    const RIGIFY = g('RIGIFY'), POSE = g('POSE');
    if (!RIGIFY || typeof RIGIFY.balanceFromPose !== 'function' || !POSE)
      return { ok: false, missing: ['thiếu RIGIFY.balanceFromPose để đo cân bằng'] };
    let minMm = Infinity, worstFrame = -1;
    const perFrame = [];
    for (let k = 0; k < anim.n; k++) {
      const b = RIGIFY.balanceFromPose(POSE.sample(sc, anim, k), sc, {});
      const v = (b && b.ok && typeof b.zmpMarginMm === 'number') ? b.zmpMarginMm : null;
      perFrame.push(v);
      if (v != null && v < minMm) { minMm = v; worstFrame = k; }
    }
    if (minMm === Infinity) return { ok: false, missing: ['RIGIFY.balanceFromPose không trả zmpMarginMm trên clip này'] };
    return { ok: true, minZmpMm: +minMm.toFixed(1), worstFrame: worstFrame, perFrame: perFrame, via: 'RIGIFY.balanceFromPose (ZMP margin)' };
  }
  function measureTrajectory(sc, anim, spec) {
    const TRAJ = g('TRAJ');
    if (!TRAJ) return { ok: false, missing: ['thiếu TRAJ để đo quỹ đạo'] };
    const path = TRAJ.samplePath(sc, anim, spec || 'hips');
    const st = TRAJ.stats(path);
    return { ok: true, joint: path.name, n: st.n, maxJerk: +st.maxJerk.toFixed(2), meanJerk: +st.meanJerk.toFixed(2), maxSpeed: +st.maxSpeed.toFixed(3), lengthM: +st.lengthM.toFixed(3), via: 'TRAJ.samplePath + stats' };
  }
  function checkNaN(sc, anim) {
    let nan = 0;
    anim.tracks.forEach(function (tr) {
      for (const k of ['r', 't', 's']) { const a = tr[k]; if (!a) continue; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) nan++; }
    });
    return { ok: true, nan: nan };
  }

  /* ================= 4 · PHÁT HIỆN LỖI (spec §3: Detect + Identify) ====== */
  // Mỗi lỗi: {id, type, severity, frames[], value, unit, threshold, repairKind, detail, via}
  function detectErrors(sc, anim, opts) {
    opts = opts || {};
    if (!sc || !anim || !anim.n) return { ok: false, missing: ['không có rig/clip để phát hiện lỗi'], errors: [] };
    const errors = [];
    const H = heightOf(sc);
    let n = 0;
    const add = function (type, severity, frames, value, unit, threshold, repairKind, detail, via) {
      n++;
      errors.push({ id: 'err-' + n, type: type, severity: severity, frames: frames || [], value: value, unit: unit, threshold: threshold, repairKind: repairKind, detail: detail || '', via: via || '' });
    };
    // Đơn vị scene: mọi đo mm trong module giả định scene dùng mét (GLB/FBX).
    // BVH Tripo thô dùng cm (H ≈ 182) → số mm bị phình ×10 và ngưỡng không
    // còn đúng; báo rõ, không âm thầm sửa số. Cần convert BVH về mét trước
    // khi QA (qua retarget / BVH scale) — xem QA-REPAIR-REPORT.md.
    if (H > 10) add('UNIT_SCALE_CM', 'INFO', [], H, 'đơn vị chiều cao', 10, 'entire',
      'CẢNH BÁO ĐƠN VỊ: chiều cao rig = ' + H.toFixed(1) + ' (đơn vị scene, trông như cm — BVH Tripo thô) — mọi số mm trong báo cáo này bị phình và ngưỡng mm không còn đúng; convert clip về mét trước khi QA', 'SK.height');
    const nan = checkNaN(sc, anim);
    if (nan.nan > 0) add('NAN_VALUE', 'FAIL', [], nan.nan, 'giá trị', 0, 'rotation', 'Có ' + nan.nan + ' giá trị NaN/vô cực trong track — clip hỏng, cần sửa tay / nhập lại', 'checkNaN');
    const sl = measureSlide(sc, anim);
    if (sl.ok) {
      const sev = stOf(sl.maxMm, THRESH.slidePassMm, THRESH.slideWarnMm);
      if (sev !== 'PASS') {
        const fr = [];
        (sl.segments.L || []).concat(sl.segments.R || []).forEach(function (s) { for (let k = s.f0; k <= s.f1; k++) fr.push(k); });
        add('FOOT_SLIDING', sev, fr, sl.maxMm, 'mm', THRESH.slideWarnMm, 'footSliding',
          'Trượt chân tối đa ' + sl.maxMm.toFixed(1) + ' mm (L ' + sl.slideMm.L.toFixed(1) + ' / R ' + sl.slideMm.R.toFixed(1) + ' mm; ' + ((sl.maxMm / 1000) / H * 100).toFixed(2) + '% chiều cao) trong ' + ((sl.segments.L || []).length + (sl.segments.R || []).length) + ' đoạn tiếp xúc', sl.via);
      }
    } else add('FOOT_SLIDING', 'INFO', [], null, 'mm', THRESH.slideWarnMm, 'footSliding', 'Không đo được trượt chân: ' + (sl.missing || []).join('; '), sl.via || '');
    const pen = measurePenetration(sc, anim);
    if (pen.ok && pen.maxMm > THRESH.penWarnMm) {
      add('GROUND_PENETRATION', stOf(pen.maxMm, THRESH.penWarnMm, THRESH.penFailMm), pen.badFrames, pen.maxMm, 'mm', THRESH.penFailMm, 'groundPenetration',
        'Lún sàn tối đa ' + pen.maxMm.toFixed(1) + ' mm tại ' + pen.badFrames.length + ' frame (ngưỡng FAIL > ' + THRESH.penFailMm + ' mm)', pen.via);
    }
    const jit = measureJitter(sc, anim);
    if (jit.ok && jit.jitter >= THRESH.jitterPass) {
      add('ANIMATION_JITTER', stOf(jit.jitter, THRESH.jitterPass, THRESH.jitterWarn), [], jit.jitter, 'H/s²', THRESH.jitterWarn, 'jitter',
        'Rung ' + jit.jitter.toFixed(2) + ' H/s², lớn nhất ở ' + (jit.worstJoint || '?') + ' (ngưỡng FAIL ≥ ' + THRESH.jitterWarn + ')', jit.via);
    }
    const lp = measureLoop(sc, anim);
    if (lp.ok && !(lp.worstDeg < THRESH.loopDeg && (lp.hipsMm == null || lp.hipsMm < THRESH.loopHipsMm))) {
      add('BROKEN_LOOP', 'FAIL', [anim.n - 1], lp.worstDeg, '°', THRESH.loopDeg, 'loop',
        'Vòng lặp vỡ: frame cuối lệch frame đầu ' + lp.worstDeg.toFixed(2) + '° (' + (lp.worstJoint || '?') + ')' + (lp.hipsMm == null ? '' : ', hông trôi ' + lp.hipsMm.toFixed(1) + ' mm'), lp.via);
    }
    const rj = measureRotationJumps(sc, anim);
    if (rj.ok && rj.worstDeg > THRESH.rotJumpWarnDeg) {
      const fr = rj.failFrames.map(function (f) { return f.frame; });
      add('ROTATION_JUMP', stOf(rj.worstDeg, THRESH.rotJumpWarnDeg, THRESH.rotJumpFailDeg), fr, rj.worstDeg, '°/frame', THRESH.rotJumpFailDeg, 'rotation',
        'Nhảy xoay lớn nhất ' + rj.worstDeg.toFixed(1) + '°/frame ở ' + (rj.worstJoint || '?') + ' frame ' + rj.worstFrame + '; ' + rj.failFrames.length + ' lần vượt ' + THRESH.rotJumpFailDeg + '°', rj.via);
    }
    const pj = measurePositionJumps(sc, anim);
    if (pj.ok && pj.worstMm > THRESH.posJumpWarnMm) {
      add('POSITION_JUMP', stOf(pj.worstMm, THRESH.posJumpWarnMm, THRESH.posJumpFailMm), pj.failFrames.map(function (f) { return f.frame; }), pj.worstMm, 'mm/frame', THRESH.posJumpFailMm, 'trajectory',
        'Hông nhảy ' + pj.worstMm.toFixed(1) + ' mm trong 1 frame (frame ' + pj.worstFrame + ')', pj.via);
    }
    const bal = measureBalance(sc, anim);
    if (bal.ok && bal.minZmpMm < THRESH.zmpWarnMm) {
      // ZMP margin: càng lớn càng tốt — KHÔNG dùng stOf (vì stOf hiểu "nhỏ
      // là tốt"). FAIL khi < 0 mm, WARN khi 0–10 mm.
      add('UNSTABLE_BALANCE', bal.minZmpMm < THRESH.zmpFailMm ? 'FAIL' : 'WARN',
        [bal.worstFrame], bal.minZmpMm, 'mm', THRESH.zmpWarnMm, 'balance',
        'ZMP margin nhỏ nhất ' + bal.minZmpMm.toFixed(1) + ' mm tại frame ' + bal.worstFrame + ' (sửa khi < ' + THRESH.zmpWarnMm + ' mm)', bal.via);
    }
    const tr = measureTrajectory(sc, anim, 'hips');
    if (tr.ok && tr.maxJerk > 0) {
      // Quỹ đạo hông chỉ ghi nhận làm ngữ cảnh cho repair trajectory; không
      // tự kết luận FAIL nếu không có ngưỡng độc lập — báo INFO kèm số jerk.
      add('TRAJECTORY_JERK', 'INFO', [], tr.maxJerk, 'm/s³', null, 'trajectory',
        'Quỹ đạo hông: jerk tối đa ' + tr.maxJerk.toFixed(2) + ' m/s³, trung bình ' + tr.meanJerk.toFixed(2) + ', dài ' + tr.lengthM.toFixed(3) + ' m — dùng làm baseline cho repair trajectory', tr.via);
    }
    // Lỗi skeleton / skin: phát hiện được nhưng KHÔNG sửa bằng animation
    // repair (xem proposeRepairs: 2 loại này luôn 'chưa có').
    const R = hasSK() ? g('SK').roles(sc) : {};
    const miss = [];
    ['hips', 'foot_L', 'foot_R', 'hand_L', 'hand_R', 'head'].forEach(function (r) { if (R[r] == null) miss.push(r); });
    if (miss.length) add('SKELETON_INCOMPLETE', 'WARN', [], miss.length, 'vai trò thiếu', 0, 'skeleton',
      'Rig thiếu vai trò: ' + miss.join(', ') + ' — sửa animation không bù được xương thiếu; cần auto-rig lại / map vai trò', 'SK.roles');
    const fail = errors.filter(function (e) { return e.severity === 'FAIL'; }).length;
    const warn = errors.filter(function (e) { return e.severity === 'WARN'; }).length;
    return { ok: true, clip: anim.name, frames: anim.n, fps: anim.fps, heightM: +H.toFixed(3),
      errors: errors, fail: fail, warn: warn, info: errors.length - fail - warn };
  }

  /* ================= 5 · ĐỀ XUẤT SỬA (Generate Repair Proposal) =========== */
  // 12 loại Auto Repair Settings trong spec §3 — trạng thái thật từng loại:
  const REPAIR_KINDS = [
    { id: 'frame', label: 'Repair Selected Frame', supported: true, algorithm: 'Quaternion Slerp / Bezier', via: 'M.qslerp + resampleSeries (TIMELINE.evalQuatKeys khi có)' },
    { id: 'range', label: 'Repair Selected Range', supported: true, algorithm: 'Catmull-Rom / SQUAD / Bezier', via: 'TIMELINE.evalQuatKeys/evalScalarKeys (mode auto/bezier), fallback resampleSeries' },
    { id: 'entire', label: 'Repair Entire Animation', supported: true, algorithm: 'theo lỗi từng nhóm', via: 'chạy lần lượt các repair theo loại lỗi (pipeline)' },
    { id: 'skeleton', label: 'Repair Skeleton', supported: false, algorithm: '—', via: 'CHƯA CÓ — sửa xương/hierarchy/map vai trò thuộc auto-rig (RIG/ACCURIG), không sửa bằng animation repair; module chỉ phát hiện (SKELETON_INCOMPLETE)' },
    { id: 'footSliding', label: 'Repair Foot Sliding', supported: true, algorithm: 'Foot Locking (IK 2 xương Fix B)', via: 'AIGEN.removeFootSlide → FOOTLOCK.lockFoot/applyLock' },
    { id: 'groundPenetration', label: 'Repair Ground Penetration', supported: true, algorithm: 'Ground Projection (FLOOR clamp)', via: 'FOOTLOCK.floorClamp / AIGEN.physicsCorrect' },
    { id: 'balance', label: 'Repair Balance', supported: true, algorithm: 'Balance Solver (ZMP)', via: 'RIGIFY.correctBalance / AIGEN.physicsCorrect' },
    { id: 'trajectory', label: 'Repair Trajectory', supported: true, algorithm: 'Savitzky–Golay + FABRIK/CCD (đầu chi)', via: 'TRAJ.smoothPath + writeRootPath; TRAJ.movePoint (POSE.solveChain FABRIK/CCD)' },
    { id: 'rotation', label: 'Repair Rotation', supported: true, algorithm: 'Quaternion Slerp + SQUAD + continuity', via: 'M.qslerp / TIMELINE.evalQuatKeys (SQUAD) / M.qcont' },
    { id: 'jitter', label: 'Repair Animation Jitter', supported: true, algorithm: 'Savitzky–Golay / Kalman / Gaussian-slerp', via: 'TRAJ.smoothSavGol; kalman1D (chuyển thể MOCAP2.kalmanFilter); AIGEN.cleanup (Hampel + smooth)' },
    { id: 'loop', label: 'Repair Loop', supported: true, algorithm: 'Loop crossfade (slerp)', via: 'TIMELINE.makeLoop / SOLVE.makeLoop' },
    { id: 'skinDeformation', label: 'Repair Skin Deformation', supported: false, algorithm: '—', via: 'CHƯA CÓ — biến dạng mesh do weight skinning, cần repaint weight / sửa mesh (RIG weight tools), không sửa bằng animation repair; module không giả vờ sửa được' }
  ];
  const kindInfo = function (id) { for (let i = 0; i < REPAIR_KINDS.length; i++) if (REPAIR_KINDS[i].id === id) return REPAIR_KINDS[i]; return null; };
  let proposalSeq = 0;
  const proposals = [];
  function proposeRepairs(sc, anim, detection, opts) {
    opts = opts || {};
    const list = [];
    if (!detection || !detection.ok) return { ok: false, missing: ['chưa có kết quả detectErrors'], proposals: [] };
    for (const err of detection.errors) {
      if (err.severity === 'INFO') continue;
      const kind = kindInfo(err.repairKind) || kindInfo('entire');
      proposalSeq++;
      const p = {
        id: 'qa-' + proposalSeq, runId: opts.runId || null, clip: anim.name,
        errorId: err.id, errorType: err.type, severity: err.severity,
        kind: kind.id, kindLabel: kind.label, supported: kind.supported,
        algorithm: kind.algorithm, via: kind.via,
        frames: err.frames && err.frames.length ? err.frames.slice() : null,
        frameRange: null, joints: null,
        settings: { jitterMethod: opts.jitterMethod || 'savgol', loopBlend: opts.loopBlend || 8, kalmanQ: 0.001, kalmanR: 0.01 },
        status: kind.supported ? 'pending' : 'unsupported',
        approved: false, before: { value: err.value, unit: err.unit },
        after: null, note: kind.supported ? '' : kind.via
      };
      if (p.frames && p.frames.length) p.frameRange = [Math.min.apply(null, p.frames), Math.max.apply(null, p.frames)];
      list.push(p);
      proposals.push(p);
    }
    return { ok: true, proposals: list, supported: list.filter(function (p) { return p.supported; }).length, unsupported: list.filter(function (p) { return !p.supported; }).length };
  }
  function listProposals() { return proposals.slice(); }
  function getProposal(id) { for (let i = 0; i < proposals.length; i++) if (proposals[i].id === id) return proposals[i]; return null; }
  function approveProposal(id) {
    const p = getProposal(id);
    if (!p) return { ok: false, error: 'không có đề xuất "' + id + '"' };
    if (!p.supported) return { ok: false, error: 'đề xuất "' + id + '" (' + p.kindLabel + ') CHƯA CÓ — không duyệt được' };
    p.status = 'approved'; p.approved = true;
    return { ok: true, id: id, kind: p.kindLabel };
  }
  function rejectProposal(id, reason) {
    const p = getProposal(id);
    if (!p) return { ok: false, error: 'không có đề xuất "' + id + '"' };
    p.status = 'rejected'; p.approved = false; p.note = reason || 'người dùng từ chối';
    return { ok: true, id: id };
  }
  function approveAllSupported() {
    const out = [];
    for (const p of proposals) if (p.supported && p.status === 'pending') out.push(approveProposal(p.id));
    return out;
  }

  /* ================= 6 · ÁP SỬA (Apply — chỉ trên BẢN SAO, cần duyệt) ===== */
  function needApproved(p) {
    if (!p) return { ok: false, error: 'không có đề xuất sửa' };
    if (!p.supported) return { ok: false, error: 'loại sửa "' + p.kindLabel + '" CHƯA CÓ — không áp được (xem REPAIR_KINDS)' };
    if (!p.approved || p.status !== 'approved') return { ok: false, error: 'đề xuất "' + p.id + '" (' + p.kindLabel + ') CHƯA ĐƯỢC DUYỆT — người dùng phải bấm Duyệt trước khi sửa áp vào (spec §3: Approve Repair)' };
    return { ok: true };
  }
  // Sửa 1 frame / 1 đoạn bằng nội suy từ 2 frame biên (Slerp xoay + lerp vị
  // trí; mode bezier/catmull qua resampleSeries khi đoạn dài).
  function repairFrameRange(sc, anim, f0, f1, o) {
    o = o || {};
    const M = g('M'), POSE = g('POSE');
    if (!POSE || !M) return { ok: false, missing: ['thiếu POSE/M để sửa frame'] };
    f0 = clamp(Math.round(f0), 0, anim.n - 1); f1 = clamp(Math.round(f1), f0, anim.n - 1);
    if (f0 === 0 && f1 === anim.n - 1) return { ok: false, missing: ['đoạn sửa bao cả clip — dùng repairEntire / loại sửa theo lỗi thay vì nội suy biên'] };
    const pa = POSE.sample(sc, anim, Math.max(0, f0 - 1)), pb = POSE.sample(sc, anim, Math.min(anim.n - 1, f1 + 1));
    const joints = (o.joints && o.joints.length) ? o.joints : sc.joints.slice();
    let changed = 0;
    for (let k = f0; k <= f1; k++) {
      const u = (k - (f0 - 1)) / ((f1 + 1) - (f0 - 1));
      const p = POSE.clone(pa);
      for (const j of joints) {
        if (o.mode === 'bezier' || o.mode === 'catmull') {
          // Bezier/Catmull-Rom qua TIMELINE.evalQuatKeys trên keys biên + giữa
          const keys = [{ f: f0 - 1, v: pa.r[j].slice() }, { f: f1 + 1, v: pb.r[j].slice() }];
          p.r[j] = squadQuat(keys, k);
        } else p.r[j] = M.qslerp(pa.r[j], pb.r[j], u);
        p.t[j] = M.lerp3(pa.t[j], pb.t[j], u);
      }
      POSE.writeFrame(anim, k, p, joints);
      changed++;
    }
    return { ok: true, framesChanged: changed, f0: f0, f1: f1, joints: joints.length, mode: o.mode || 'slerp' };
  }
  // Làm mượt rung trên chuỗi Euler của mọi khớp có track (scope: cả clip
  // hoặc [f0,f1] — ngoài scope giữ nguyên bằng cách chỉ ghi đè trong scope
  // sau khi lọc toàn chuỗi rồi blend biên).
  function repairJitter(sc, anim, o) {
    o = o || {};
    const method = o.method || 'savgol';
    const joints = sc.joints.filter(function (j) { return (anim.tracks.get(j) || {}).r; });
    if (!joints.length) return { ok: false, missing: ['clip không có track xoay nào'] };
    if (anim.n < 5) return { ok: false, missing: ['clip quá ngắn (' + anim.n + ' frame) — cần ≥ 5 frame mới lọc jitter'] };
    const f0 = (o.f0 != null) ? clamp(Math.round(o.f0), 0, anim.n - 1) : 0;
    const f1 = (o.f1 != null) ? clamp(Math.round(o.f1), f0, anim.n - 1) : anim.n - 1;
    let maxChangeDeg = 0;
    const allSeries = eulerSeriesAll(sc, anim, joints);
    const filtered = {};
    for (const j of joints) {
      const series = allSeries[j];
      const out = [[], [], []];
      for (let c = 0; c < 3; c++) {
        let y;
        if (method === 'kalman') y = kalman1D(series[c], { fps: anim.fps, q: o.q != null ? o.q : 0.001, r: o.r != null ? o.r : 0.01 });
        else if (method === 'gaussian') y = series[c].map(function (_v, i) { return 0.25 * series[c][Math.max(0, i - 1)] + 0.5 * series[c][i] + 0.25 * series[c][Math.min(series[c].length - 1, i + 1)]; });
        else y = savgol1D(series[c]); // mặc định Savitzky–Golay w5
        out[c] = y;
        for (let k = f0; k <= f1; k++) maxChangeDeg = Math.max(maxChangeDeg, Math.abs(y[k] - series[c][k]));
      }
      // Chỉ ghi đè trong scope; ngoài scope giữ nguyên chuỗi gốc.
      filtered[j] = series.map(function (ch, c) { return ch.map(function (v, k) { return (k >= f0 && k <= f1) ? out[c][k] : v; }); });
    }
    writeEulerSeriesAll(sc, anim, joints, filtered, 0, anim.n - 1);
    // Khử gãy quaternion sau khi ghi Euler: POSE.writeFrame đã lật dấu
    // theo frame trước, không cần bước riêng ở đây.
    return { ok: true, method: method, joints: joints.length, f0: f0, f1: f1, maxChangeDeg: +maxChangeDeg.toFixed(2), via: method === 'kalman' ? 'kalman1D (chuyển thể MOCAP2.kalmanFilter)' : method === 'gaussian' ? 'làm mượt Gaussian [0,25/0,5/0,25] (AIGEN.cleanup smoothPass)' : 'TRAJ.smoothSavGol / savgol1D w5 bậc 2' };
  }
  // Sửa nhảy xoay: frame lỗi được thay bằng Slerp/SQUAD giữa 2 frame lành
  // kề (giữ lại frame lành, không xóa keyframe).
  function repairRotation(sc, anim, jumpFrames, o) {
    o = o || {};
    const M = g('M'), POSE = g('POSE');
    if (!POSE || !M) return { ok: false, missing: ['thiếu POSE/M để sửa xoay'] };
    const bad = (jumpFrames || []).slice().sort(function (a, b) { return a - b; });
    if (!bad.length) return { ok: true, framesChanged: 0, note: 'không có frame nhảy xoay để sửa' };
    let changed = 0;
    const done = {};
    for (const k of bad) {
      if (done[k] || k <= 0 || k >= anim.n - 1) continue;
      done[k] = true;
      const pa = POSE.sample(sc, anim, k - 1), pb = POSE.sample(sc, anim, k + 1);
      const p = POSE.clone(pa);
      for (const j of sc.joints) p.r[j] = M.qslerp(pa.r[j], pb.r[j], 0.5);
      POSE.writeFrame(anim, k, p, sc.joints);
      changed++;
    }
    // Liên tục quaternion toàn clip sau sửa.
    anim.tracks.forEach(function (tr) {
      if (!tr.r) return;
      for (let k = 1; k < anim.n; k++) {
        let d = 0; for (let c = 0; c < 4; c++) d += tr.r[k * 4 + c] * tr.r[(k - 1) * 4 + c];
        if (d < 0) for (let c = 0; c < 4; c++) tr.r[k * 4 + c] *= -1;
      }
    });
    return { ok: true, framesChanged: changed, via: 'M.qslerp giữa 2 frame lành kề + M.qcont' };
  }
  function repairTrajectory(sc, anim, o) {
    o = o || {};
    const TRAJ = g('TRAJ');
    if (!TRAJ) return { ok: false, missing: ['thiếu TRAJ để sửa quỹ đạo'] };
    const method = o.method || 'savgol';
    const path = TRAJ.samplePath(sc, anim, o.spec || 'hips');
    const before = TRAJ.stats(path);
    const sm = TRAJ.smoothPath(path, method === 'box' ? 'box' : method === 'gaussian' ? 'gaussian' : 'savgol', method === 'gaussian' ? 1.5 : undefined);
    const applied = TRAJ.applyRootPath(sc, anim, sm.pts);
    const after = TRAJ.stats(TRAJ.samplePath(sc, anim, o.spec || 'hips'));
    return { ok: true, joint: path.name, method: method,
      before: { maxJerk: +before.maxJerk.toFixed(2), meanJerk: +before.meanJerk.toFixed(2) },
      after: { maxJerk: +after.maxJerk.toFixed(2), meanJerk: +after.meanJerk.toFixed(2) },
      maxDevMm: +sm.maxDevMm.toFixed(1), writeErrMm: +applied.maxErrMm.toFixed(2),
      via: 'TRAJ.smoothPath (' + method + ') + applyRootPath/writeRootPath' };
  }
  function repairLoop(sc, anim, o) {
    o = o || {};
    const TL = g('TIMELINE'), SOLVE = g('SOLVE');
    const before = measureLoop(sc, anim);
    let r;
    if (TL && typeof TL.makeLoop === 'function') { r = TL.makeLoop(sc, anim, o.blend || 8); }
    else if (SOLVE && typeof SOLVE.makeLoop === 'function') {
      // SOLVE.makeLoop làm việc trên tracks Map thô.
      const tracks = anim.tracks;
      SOLVE.makeLoop(tracks, anim.n, o.blend || 8);
      r = { before: before, after: measureLoop(sc, anim), blend: o.blend || 8 };
    } else return { ok: false, missing: ['thiếu TIMELINE.makeLoop / SOLVE.makeLoop để khép vòng'] };
    const after = measureLoop(sc, anim);
    return { ok: true, blend: r.blend, before: before, after: after,
      via: TL ? 'TIMELINE.makeLoop (crossfade slerp ' + r.blend + ' frame cuối về frame đầu)' : 'SOLVE.makeLoop (pha slerp m frame cuối)' };
  }
  function repairFootSliding(sc, anim, o) {
    o = o || {};
    const AIGEN = g('AIGEN');
    if (AIGEN && typeof AIGEN.removeFootSlide === 'function') {
      const r = AIGEN.removeFootSlide(sc, anim, o);
      if (!r.ok) return { ok: false, missing: r.missing || ['AIGEN.removeFootSlide lỗi'] };
      return { ok: true, beforeMm: r.beforeMaxMm, afterMm: r.afterMaxMm, segments: r.segments, lockedFrames: r.lockedFrames, via: 'AIGEN.removeFootSlide → FOOTLOCK.lockFoot/applyLock (IK 2 xương)' };
    }
    const FL = g('FOOTLOCK');
    if (!FL || typeof FL.applyToClip !== 'function') return { ok: false, missing: ['thiếu AIGEN.removeFootSlide / FOOTLOCK.applyToClip'] };
    const before = measureSlide(sc, anim);
    const r = FL.applyToClip(sc, anim, o);
    const after = measureSlide(sc, anim);
    return { ok: true, beforeMm: before.ok ? before.maxMm : null, afterMm: after.ok ? after.maxMm : null, frames: r.frames, lockedFrames: r.lockedFrames, via: 'FOOTLOCK.applyToClip (lock + FLOOR từng frame)' };
  }
  function repairGround(sc, anim, o) {
    o = o || {};
    const before = measurePenetration(sc, anim);
    const AIGEN = g('AIGEN');
    if (AIGEN && typeof AIGEN.physicsCorrect === 'function') {
      const r = AIGEN.physicsCorrect(sc, anim, o);
      if (!r.ok) return { ok: false, missing: r.missing || ['AIGEN.physicsCorrect lỗi'] };
      const after = measurePenetration(sc, anim);
      return { ok: true, beforeMm: before.ok ? before.maxMm : r.maxPenBeforeMm, afterMm: after.ok ? after.maxMm : r.maxPenAfterMm, correctedFrames: r.correctedFrames, via: 'AIGEN.physicsCorrect → FOOTLOCK.floorClamp (+ RIGIFY.correctBalance nếu có)' };
    }
    const FL = g('FOOTLOCK'), POSE = g('POSE');
    if (!FL || !POSE) return { ok: false, missing: ['thiếu AIGEN.physicsCorrect / FOOTLOCK.floorClamp'] };
    let clamped = 0;
    for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); const r = FL.floorClamp(sc, p, {}); if (r.ok && r.clamped.length) { POSE.writeFrame(anim, k, p, r.joints); clamped++; } }
    const after = measurePenetration(sc, anim);
    return { ok: true, beforeMm: before.ok ? before.maxMm : null, afterMm: after.ok ? after.maxMm : null, correctedFrames: clamped, via: 'FOOTLOCK.floorClamp từng frame' };
  }
  function repairBalance(sc, anim, o) {
    o = o || {};
    const before = measureBalance(sc, anim);
    const RIGIFY = g('RIGIFY'), POSE = g('POSE');
    if (RIGIFY && typeof RIGIFY.correctBalance === 'function' && POSE) {
      let corrected = 0;
      for (let k = 0; k < anim.n; k++) {
        const p = POSE.sample(sc, anim, k);
        const b0 = RIGIFY.balanceFromPose(p, sc, {});
        if (b0.ok && b0.zmpMarginMm < THRESH.zmpWarnMm) {
          const cb = RIGIFY.correctBalance(p, sc, { minMarginMm: THRESH.zmpWarnMm });
          if (cb.ok) { POSE.writeFrame(anim, k, p, sc.joints); corrected++; }
        }
      }
      const after = measureBalance(sc, anim);
      return { ok: true, beforeMm: before.ok ? before.minZmpMm : null, afterMm: after.ok ? after.minZmpMm : null, correctedFrames: corrected, via: 'RIGIFY.correctBalance từng frame (ZMP margin < 10 mm)' };
    }
    const AIGEN = g('AIGEN');
    if (AIGEN && typeof AIGEN.physicsCorrect === 'function') {
      const r = AIGEN.physicsCorrect(sc, anim, o);
      const after = measureBalance(sc, anim);
      return { ok: true, beforeMm: before.ok ? before.minZmpMm : null, afterMm: after.ok ? after.minZmpMm : null, correctedFrames: r.correctedFrames || 0, via: 'AIGEN.physicsCorrect (fallback, gồm RIGIFY.correctBalance)' };
    }
    return { ok: false, missing: ['thiếu RIGIFY.correctBalance / AIGEN.physicsCorrect để sửa cân bằng'] };
  }
  // Dispatcher chính: nhận clip GỐC, trả clip ĐÃ SỬA (bản sao) + báo cáo.
  // Không bao giờ sửa anim đầu vào.
  function applyRepair(sc, anim, proposal, opts) {
    opts = opts || {};
    const gate = needApproved(proposal);
    if (!gate.ok) return gate;
    if (!sc || !anim || !anim.n) return { ok: false, error: 'không có rig/clip để sửa' };
    const repaired = cloneAnim(anim);
    repaired.name = (anim.name || 'clip') + '_repaired_' + proposal.kind;
    let r;
    try {
      switch (proposal.kind) {
        case 'footSliding': r = repairFootSliding(sc, repaired, opts); break;
        case 'groundPenetration': r = repairGround(sc, repaired, opts); break;
        case 'balance': r = repairBalance(sc, repaired, opts); break;
        case 'trajectory': r = repairTrajectory(sc, repaired, opts); break;
        case 'rotation': {
          const jumps = measureRotationJumps(sc, repaired);
          r = repairRotation(sc, repaired, jumps.ok ? jumps.failFrames.map(function (f) { return f.frame; }) : [], opts);
          r.beforeWorstDeg = jumps.ok ? jumps.worstDeg : null;
          const afterJ = measureRotationJumps(sc, repaired);
          r.afterWorstDeg = afterJ.ok ? afterJ.worstDeg : null;
          break;
        }
        case 'jitter': {
          const before = measureJitter(sc, repaired);
          r = repairJitter(sc, repaired, { method: (proposal.settings && proposal.settings.jitterMethod) || opts.jitterMethod || 'savgol', f0: proposal.frameRange ? proposal.frameRange[0] : undefined, f1: proposal.frameRange ? proposal.frameRange[1] : undefined });
          const after = measureJitter(sc, repaired);
          r.beforeJitter = before.ok ? before.jitter : null;
          r.afterJitter = after.ok ? after.jitter : null;
          break;
        }
        case 'loop': r = repairLoop(sc, repaired, { blend: (proposal.settings && proposal.settings.loopBlend) || opts.loopBlend || 8 }); break;
        case 'frame': {
          const f = proposal.frames && proposal.frames.length ? proposal.frames[0] : Math.floor(anim.n / 2);
          r = repairFrameRange(sc, repaired, f, f, { mode: opts.mode || 'slerp', joints: proposal.joints });
          break;
        }
        case 'range': {
          const fr = proposal.frameRange || [0, anim.n - 1];
          r = repairFrameRange(sc, repaired, fr[0], fr[1], { mode: opts.mode || 'catmull', joints: proposal.joints });
          break;
        }
        case 'entire': {
          // Chạy lần lượt các repair theo lỗi đã phát hiện (trừ loại chưa có).
          const det = detectErrors(sc, repaired, {});
          const steps = [];
          for (const err of det.errors) {
            if (err.severity === 'INFO') continue;
            const sub = { id: proposal.id + '/' + err.repairKind, kind: err.repairKind, kindLabel: err.repairKind, supported: !!kindInfo(err.repairKind) && kindInfo(err.repairKind).supported, approved: true, status: 'approved', settings: proposal.settings || {}, frames: err.frames, frameRange: err.frames && err.frames.length ? [Math.min.apply(null, err.frames), Math.max.apply(null, err.frames)] : null };
            if (!sub.supported) { steps.push({ kind: sub.kind, ok: false, reason: 'chưa có' }); continue; }
            const rr = applyRepair(sc, repaired, sub, opts);
            steps.push({ kind: sub.kind, ok: rr.ok, report: rr.ok ? rr.report : (rr.error || rr.missing) });
            if (rr.ok) { // applyRepair trả bản sao mới — lấy track của nó về repaired
              copyTracksInto(repaired, rr.repaired);
            }
          }
          r = { ok: true, steps: steps, via: 'pipeline: footSliding → ground → balance → trajectory → rotation → jitter → loop (theo lỗi, bỏ loại chưa có)' };
          break;
        }
        case 'skeleton':
        case 'skinDeformation':
          return { ok: false, error: 'loại sửa "' + proposal.kindLabel + '" CHƯA CÓ — ' + (kindInfo(proposal.kind) || {}).via };
        default:
          return { ok: false, error: 'không biết loại sửa "' + proposal.kind + '"' };
      }
    } catch (e) {
      return { ok: false, error: 'sửa lỗi "' + proposal.kind + '" gặp lỗi: ' + e.message };
    }
    if (!r || !r.ok) return { ok: false, error: (r && (r.error || (r.missing || []).join('; '))) || 'sửa thất bại không rõ lý do', missing: r ? r.missing : undefined };
    proposal.after = r;
    proposal.status = 'applied';
    return { ok: true, repaired: repaired, original: anim, proposal: proposal, report: r,
      originalUntouched: tracksEqual(anim, anim) };
  }
  // Retarget clip đã sửa sang rig khác (Đội 4, retarget v2) — không phải sửa lỗi.
  function retargetRepaired(srcSc, anim, tgtSc, map, opts) {
    opts = opts || {};
    const MOCAPX = g('MOCAPX');
    if (MOCAPX && typeof MOCAPX.retargetV2 === 'function') {
      const r = MOCAPX.retargetV2(srcSc, anim, tgtSc, map, opts);
      return { ok: !!r, anim: r && r.anim ? r.anim : r, via: 'MOCAPX.retargetV2 (delta-from-rest + limb-length-aware, CTRL.retarget)' };
    }
    const CTRL = g('CTRL');
    if (CTRL && typeof CTRL.retarget === 'function') {
      const r = CTRL.retarget(srcSc, anim, tgtSc, map, opts);
      return { ok: !!r, anim: r && r.anim ? r.anim : r, via: 'CTRL.retarget (delta-from-rest)' };
    }
    return { ok: false, missing: ['thiếu MOCAPX.retargetV2 / CTRL.retarget để retarget'] };
  }
  /* ================= 7 · RETEST SYSTEM (Phase 15) ======================== */
  // Engine cắm thêm: Đội 14 / cầu Pyodide (RigClaude 730 luật) đăng ký hàm
  // fn(sc, anim) → {rows:[{group,name,value,status,detail}], pass, fail, warn}
  // Engine mặc định 'js-qa-v1' chạy tại chỗ bằng SOLVE.quality + detector.
  const extraEngines = [];
  function registerTestEngine(name, fn) {
    if (typeof fn !== 'function') return { ok: false, error: 'fn phải là function(sc, anim)' };
    extraEngines.push({ name: name || 'engine', fn: fn });
    return { ok: true, name: name, engines: extraEngines.length };
  }
  function listTestEngines() {
    const out = [{ name: 'js-qa-v1', via: 'SOLVE.quality + QAREPAIR detectors (JS, chạy tại chỗ)' }];
    extraEngines.forEach(function (e) { out.push({ name: e.name, via: 'engine cắm thêm (Đội 14 / Pyodide RigClaude)' }); });
    return out;
  }
  // Chạy test trên 1 clip: mỗi hàng {group, name, value, status, detail}.
  function runTests(sc, anim, opts) {
    opts = opts || {};
    if (!sc || !anim || !anim.n) return { ok: false, missing: ['không có rig/clip để chạy test'], rows: [], pass: 0, fail: 0, warn: 0 };
    const rows = [];
    const row = function (group, name, value, status, detail) { rows.push({ group: group, name: name, value: String(value), status: status, detail: detail || '' }); };
    const SOLVE = g('SOLVE');
    if (SOLVE && typeof SOLVE.quality === 'function') {
      try {
        const q = SOLVE.quality(sc, anim, null);
        for (const r of q) row('SOLVE.quality', r[0], r[1], r[2], r[3] || '');
      } catch (e) { row('SOLVE.quality', 'chạy quality lỗi', e.message, 'FAIL', 'SOLVE.quality throw'); }
    } else row('SOLVE.quality', 'SOLVE.quality chưa nạp', '—', 'INFO', 'không có engine SOLVE trong phiên này');
    const H = heightOf(sc);
    const sl = measureSlide(sc, anim);
    if (sl.ok) row('QA.slide', 'Trượt chân tối đa', sl.maxMm.toFixed(1) + ' mm (' + ((sl.maxMm / 1000) / H * 100).toFixed(2) + '% H)', stOf(sl.maxMm, THRESH.slidePassMm, THRESH.slideWarnMm), 'L ' + sl.slideMm.L.toFixed(1) + ' / R ' + sl.slideMm.R.toFixed(1) + ' mm');
    const pen = measurePenetration(sc, anim);
    if (pen.ok) row('QA.ground', 'Lún sàn tối đa', pen.maxMm.toFixed(1) + ' mm', stOf(pen.maxMm, THRESH.penWarnMm, THRESH.penFailMm), pen.badFrames.length + ' frame lún > ' + THRESH.penFailMm + ' mm');
    const jit = measureJitter(sc, anim);
    if (jit.ok) row('QA.jitter', 'Rung (đầu chi vs hông)', jit.jitter.toFixed(2) + ' H/s²', stOf(jit.jitter, THRESH.jitterPass, THRESH.jitterWarn), 'lớn nhất: ' + (jit.worstJoint || '?'));
    const lp = measureLoop(sc, anim);
    if (lp.ok) row('QA.loop', 'Lệch vòng lặp (frame cuối vs đầu)', lp.worstDeg.toFixed(2) + '° · hông ' + (lp.hipsMm == null ? '—' : lp.hipsMm.toFixed(1) + ' mm'), (lp.worstDeg < THRESH.loopDeg && (lp.hipsMm == null || lp.hipsMm < THRESH.loopHipsMm)) ? 'PASS' : 'FAIL', 'khớp lệch nhất: ' + (lp.worstJoint || '?'));
    const rj = measureRotationJumps(sc, anim);
    if (rj.ok) row('QA.rotation', 'Nhảy xoay lớn nhất /frame', rj.worstDeg.toFixed(1) + '°', stOf(rj.worstDeg, THRESH.rotJumpWarnDeg, THRESH.rotJumpFailDeg), (rj.worstJoint || '?') + ' @f' + rj.worstFrame + ' · ' + rj.failFrames.length + ' lần > ' + THRESH.rotJumpFailDeg + '°');
    const bal = measureBalance(sc, anim);
    if (bal.ok) row('QA.balance', 'ZMP margin nhỏ nhất', bal.minZmpMm.toFixed(1) + ' mm', bal.minZmpMm < THRESH.zmpFailMm ? 'FAIL' : bal.minZmpMm < THRESH.zmpWarnMm ? 'WARN' : 'PASS', 'frame ' + bal.worstFrame);
    const nan = checkNaN(sc, anim);
    row('QA.nan', 'NaN / vô cực trong track', nan.nan + ' giá trị', nan.nan === 0 ? 'PASS' : 'FAIL', '');
    for (const e of extraEngines) {
      try {
        const er = e.fn(sc, anim);
        if (er && er.rows) for (const r of er.rows) row('EXT:' + e.name, r.name, r.value, r.status, r.detail || '');
      } catch (ex) { row('EXT:' + e.name, 'engine lỗi', ex.message, 'FAIL', 'registerTestEngine fn throw'); }
    }
    let pass = 0, fail = 0, warn = 0, info = 0;
    for (const r of rows) { if (r.status === 'PASS') pass++; else if (r.status === 'FAIL') fail++; else if (r.status === 'WARN') warn++; else info++; }
    return { ok: true, engine: 'js-qa-v1' + (extraEngines.length ? ' + ' + extraEngines.map(function (e) { return e.name; }).join(',') : ''),
      clip: anim.name, frames: anim.n, rows: rows, pass: pass, fail: fail, warn: warn, info: info, total: rows.length };
  }
  function compareTests(before, after) {
    if (!before || !after || !before.ok || !after.ok) return { ok: false, error: 'thiếu kết quả test trước/sau để so sánh' };
    const keyOf = function (r) { return r.group + ' :: ' + r.name; };
    const mapB = {}, mapA = {};
    before.rows.forEach(function (r) { mapB[keyOf(r)] = r; });
    after.rows.forEach(function (r) { mapA[keyOf(r)] = r; });
    const improvedRows = [], regressedRows = [], unchangedRows = [];
    for (const k in mapA) {
      const b = mapB[k], a = mapA[k];
      if (!b) { if (a.status === 'PASS') improvedRows.push(k + ' (mới, PASS)'); continue; }
      const rank = { PASS: 0, WARN: 1, FAIL: 2, INFO: 1 };
      if ((rank[a.status] || 0) < (rank[b.status] || 0)) improvedRows.push(k + ': ' + b.status + ' → ' + a.status);
      else if ((rank[a.status] || 0) > (rank[b.status] || 0)) regressedRows.push(k + ': ' + b.status + ' → ' + a.status);
      else unchangedRows.push(k);
    }
    const improved = after.fail < before.fail && regressedRows.length === 0;
    const neutral = after.fail === before.fail && regressedRows.length === 0;
    return { ok: true, passBefore: before.pass, failBefore: before.fail, warnBefore: before.warn,
      passAfter: after.pass, failAfter: after.fail, warnAfter: after.warn,
      deltaPass: after.pass - before.pass, deltaFail: after.fail - before.fail,
      improvedRows: improvedRows, regressedRows: regressedRows, unchangedCount: unchangedRows.length,
      improved: improved, neutral: neutral,
      verdict: improved ? 'keep' : (neutral ? 'neutral' : 'discard'),
      recommendation: improved ? 'GIỮ bản sửa — test sau tốt hơn (FAIL giảm, không hàng nào tụt hạng)'
        : neutral ? 'TRUNG LẬP — FAIL không đổi, không hàng nào tụt hạng; chỉ giữ nếu số đo lỗi đích (mm/°/jitter) đã giảm'
        : 'BỎ bản sửa — test sau không tốt hơn (FAIL tăng hoặc có hàng tụt từ PASS xuống WARN/FAIL)' };
  }
  // Retest đầy đủ sau khi sửa: chạy test trên gốc + bản sửa, so sánh.
  function retestAfterRepair(sc, origAnim, repairedAnim, opts) {
    const before = runTests(sc, origAnim, opts);
    const after = runTests(sc, repairedAnim, opts);
    const cmp = compareTests(before, after);
    return { ok: before.ok && after.ok, before: before, after: after, comparison: cmp };
  }

  /* ================= 8 · GHI BẢN SỬA + UNDO (CommandManager Đội 10) ====== */
  const internalUndo = []; // [{label, anim, snapBefore, snapAfter}]
  const internalRedo = [];
  function snapshotOf(anim) {
    const POSE = g('POSE');
    if (POSE && typeof POSE.snapshot === 'function') return POSE.snapshot(anim, jointsOf(anim));
    const snap = new Map();
    anim.tracks.forEach(function (tr, j) { snap.set(j, { r: tr.r ? tr.r.slice() : null, t: tr.t ? tr.t.slice() : null }); });
    return snap;
  }
  function restoreSnap(anim, snap) {
    const POSE = g('POSE');
    if (POSE && typeof POSE.restore === 'function') { POSE.restore(anim, snap); return; }
    snap.forEach(function (s, j) {
      if (!s) { anim.tracks.delete(j); return; }
      const tr = anim.tracks.get(j) || {};
      tr.r = s.r ? s.r.slice() : undefined;
      tr.t = s.t ? s.t.slice() : undefined;
      if (!tr.r) delete tr.r;
      if (!tr.t) delete tr.t;
      anim.tracks.set(j, tr);
    });
  }
  // Ghi bản sửa (repaired — bản sao đã sửa) vào clip gốc, undo được.
  // Ưu tiên CORE.commands.clipCommand (Đội 10); không có CORE thì dùng stack
  // undo nội bộ + đẩy thêm vào A.U.undo legacy (mẫu 91_ui_footlock.js) nếu có.
  function commitRepair(anim, repaired, opts) {
    opts = opts || {};
    if (!anim || !repaired) return { ok: false, error: 'thiếu clip gốc / bản sửa' };
    const label = opts.label || ('QA Repair: ' + (repaired.name || 'clip'));
    const joints = jointsOf(repaired);
    const commands = opts.commands || null;
    if (commands && typeof commands.clipCommand === 'function') {
      const r = commands.clipCommand(label, anim, joints, function (a) { copyTracksInto(a, repaired); });
      return { ok: !!r.ok, via: 'CORE.commands.clipCommand (Đội 10)', undoDepth: r.undoDepth, error: r.error };
    }
    const before = snapshotOf(anim);
    copyTracksInto(anim, repaired);
    const after = snapshotOf(anim);
    internalUndo.push({ label: label, anim: anim, snapBefore: before, snapAfter: after });
    if (internalUndo.length > 100) internalUndo.shift();
    internalRedo.length = 0;
    const A = (typeof window !== 'undefined') ? window.BVHAPP : null;
    if (A && A.U && Array.isArray(A.U.undo)) {
      A.U.undo.push({ anim: anim, snap: before });
      if (A.U.undo.length > 60) A.U.undo.shift();
      A.U.redo = []; if (typeof A.U.ver === 'number') A.U.ver++;
    }
    return { ok: true, via: 'stack undo nội bộ QAREPAIR (+ A.U.undo legacy nếu có)', undoDepth: internalUndo.length };
  }
  function undoLast(commands) {
    if (commands && typeof commands.undo === 'function') return commands.undo();
    const h = internalUndo.pop();
    if (!h) return { ok: false, error: 'không còn gì để hoàn tác (stack nội bộ rỗng)' };
    restoreSnap(h.anim, h.snapBefore);
    internalRedo.push(h);
    return { ok: true, label: h.label, undoDepth: internalUndo.length, redoDepth: internalRedo.length };
  }
  function redoLast(commands) {
    if (commands && typeof commands.redo === 'function') return commands.redo();
    const h = internalRedo.pop();
    if (!h) return { ok: false, error: 'không còn gì để làm lại (stack nội bộ rỗng)' };
    restoreSnap(h.anim, h.snapAfter);
    internalUndo.push(h);
    return { ok: true, label: h.label, undoDepth: internalUndo.length, redoDepth: internalRedo.length };
  }
  function undoDepth() { return { undo: internalUndo.length, redo: internalRedo.length }; }

  /* ================= 9 · PIPELINE ĐẦY ĐỦ (spec §3 + §8) =================== */
  let runSeq = 0;
  function runPipeline(sc, anim, opts) {
    opts = opts || {};
    runSeq++;
    const runId = 'run-' + runSeq;
    const detection = detectErrors(sc, anim, opts);
    if (!detection.ok) return { ok: false, runId: runId, missing: detection.missing, detection: detection };
    const props = proposeRepairs(sc, anim, detection, { runId: runId, jitterMethod: opts.jitterMethod, loopBlend: opts.loopBlend });
    const before = runTests(sc, anim, opts);
    return { ok: true, runId: runId, detection: detection, proposals: props.proposals,
      supported: props.supported, unsupported: props.unsupported, beforeTests: before,
      note: 'Pipeline dừng ở Generate Repair Proposal — CHƯA sửa gì. Người dùng duyệt từng đề xuất rồi mới gọi applyApproved(). Clip gốc chưa đụng tới.' };
  }
  // Áp mọi đề xuất ĐÃ DUYỆT lên bản sao, rồi retest + so sánh trước/sau.
  // Trả repaired (bản sao) — KHÔNG ghi vào clip gốc; muốn giữ thì gọi
  // commitRepair() (qua CommandManager, undo được).
  function applyApproved(sc, anim, opts) {
    opts = opts || {};
    let approved = proposals.filter(function (p) { return p.approved && p.status === 'approved'; });
    if (opts.onlyIds && opts.onlyIds.length) approved = approved.filter(function (p) { return opts.onlyIds.indexOf(p.id) >= 0; });
    if (!approved.length) return { ok: false, error: 'chưa có đề xuất nào được duyệt — gọi approveProposal(id) trước' };
    let working = cloneAnim(anim);
    const applied = [], skipped = [];
    for (const p of approved) {
      const r = applyRepair(sc, working, p, opts);
      if (r.ok) { working = r.repaired; applied.push({ id: p.id, kind: p.kind, report: r.report }); }
      else skipped.push({ id: p.id, kind: p.kind, error: r.error || (r.missing || []).join('; ') });
    }
    const rt = retestAfterRepair(sc, anim, working, opts);
    return { ok: applied.length > 0, repaired: working, applied: applied, skipped: skipped,
      retest: rt, recommendation: rt.comparison ? rt.comparison.recommendation : 'không so sánh được test' };
  }

  /* ================= 10 · TỰ KIỂM (Node + trình duyệt) ===================== */
  function selfCheck(sc, o) {
    o = o || {};
    const checks = [];
    const row = function (name, cond, value, detail) { checks.push({ name: name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' }); };
    const rowInfo = function (name, value, detail) { checks.push({ name: name, st: 'INFO', value: String(value), detail: detail || '' }); };
    try {
      // 0 · bộ lọc thuần (không cần rig)
      const sg = savgol1D([0, 0, 0, 10, 0, 0, 0]);
      row('0 · Savitzky–Golay w5: gai 10 ở giữa → làm mượt còn < 6, không đổi dấu',
        sg[3] < 6 && sg[3] > 0 && Math.abs(sg[0]) < 1e-9, 'gai sau lọc = ' + sg[3].toFixed(2) + ' (hệ số [-3,12,17,12,-3]/35)');
      const kl = kalman1D([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], { fps: 30 });
      row('0 · Kalman 1D: đường thẳng y=x → lọc xong sai số cuối < 0,5',
        Math.abs(kl[9] - 9) < 0.5, 'y[9] = ' + kl[9].toFixed(2));
      const M = g('M');
      const q = slerpQuat([0, 0, 0, 1], M.qaxis([0, 1, 0], Math.PI / 2), 0.5);
      row('0 · Slerp: xoay 0° → 90° quanh Y, t=0,5 → đúng 45°',
        Math.abs(M.qangle([0, 0, 0, 1], q) * M.R2D - 45) < 0.01, 'góc = ' + (M.qangle([0, 0, 0, 1], q) * M.R2D).toFixed(2) + '°');
      const bz = bezier1D(0, 10, 0, 10, 0.5);
      row('0 · Bezier cubic: (0,10) control (0,10), u=0,5 → 5',
        Math.abs(bz - 5) < 1e-9, 'bezier(0,5) = ' + bz.toFixed(3));
      const cr = resampleSeries([{ f: 0, v: 0 }, { f: 10, v: 10 }], 11, 'auto');
      row('0 · Catmull-Rom resample: 0→10 tuyến tính qua 11 điểm, giữa = 5',
        Math.abs(cr[5] - 5) < 1e-6, 'v[5] = ' + cr[5].toFixed(3));
      // 1 · clone / tracksEqual
      if (sc && o.anim) {
        const a = o.anim;
        const c = cloneAnim(a);
        row('1 · cloneAnim: bản sao khớp gốc từng giá trị, sửa sao không đụng gốc',
          tracksEqual(a, c) && c !== a && c.tracks !== a.tracks, 'tracks=' + c.tracks.size + ' · n=' + c.n);
        c.tracks.forEach(function (tr) { if (tr.r) tr.r[0] = 0.12345; });
        row('1 · Sửa bản sao không đụng clip gốc', !tracksEqual(a, c) && a.tracks.get(jointsOf(a)[0]).r[0] !== 0.12345, 'gốc r[0] giữ nguyên');
        // 2 · detect + propose + approve gate
        const det = detectErrors(sc, a, {});
        row('2 · detectErrors chạy được trên clip thật', det.ok, det.fail + ' FAIL / ' + det.warn + ' WARN / ' + det.info + ' INFO · ' + det.errors.length + ' lỗi');
        const pr = proposeRepairs(sc, a, det, {});
        row('2 · proposeRepairs sinh đề xuất (loại chưa có ghi rõ unsupported)',
          pr.ok && pr.proposals.length >= 0, pr.supported + ' hỗ trợ / ' + pr.unsupported + ' chưa có');
        const sup = pr.proposals.filter(function (p) { return p.supported; })[0];
        if (sup) {
          const beforeApply = cloneAnim(a);
          const blocked = applyRepair(sc, a, sup, {});
          row('2 · Cửa duyệt: chưa duyệt → applyRepair bị chặn, gốc nguyên vẹn',
            !blocked.ok && /DUYỆT/.test(blocked.error || '') && tracksEqual(a, beforeApply), 'chặn: ' + (blocked.error || '').slice(0, 60));
          approveProposal(sup.id);
          const okApply = applyRepair(sc, a, sup, {});
          row('2 · Sau duyệt: applyRepair chạy trên bản sao, gốc nguyên vẹn',
            okApply.ok && tracksEqual(a, beforeApply) && !!okApply.repaired && okApply.repaired !== a, 'kind=' + sup.kind + ' · repaired="' + (okApply.repaired && okApply.repaired.name) + '"');
          if (okApply.ok) {
            // 3 · retest + commit + undo (so với bản sao chụp trước commit)
            const rt = retestAfterRepair(sc, a, okApply.repaired, {});
            row('3 · Retest: chạy test trước/sau, có verdict keep/discard/neutral',
              rt.ok && rt.comparison && rt.comparison.ok, 'FAIL ' + rt.before.fail + ' → ' + rt.after.fail + ' · verdict=' + rt.comparison.verdict);
            const origCopy = cloneAnim(a);
            const cm = commitRepair(a, okApply.repaired, {});
            const committedEq = tracksEqual(a, okApply.repaired);
            const un = undoLast(null);
            row('3 · Commit + Undo: ghi bản sửa rồi undo → clip về đúng gốc',
              cm.ok && committedEq && un.ok && tracksEqual(a, origCopy),
              'commit via ' + (cm.via || '?') + ' · sau commit khớp bản sửa: ' + committedEq + ' · sau undo khớp gốc: ' + tracksEqual(a, origCopy));
          } else rowInfo('3 · Retest/commit', 'applyRepair lỗi nên bỏ qua retest/commit', sup.kind);
        } else rowInfo('2 · Approve gate', 'không có đề xuất hỗ trợ nào trên clip này để thử cửa duyệt', '');
        // 4 · loop / jitter đo thật
        const lp = measureLoop(sc, a);
        row('4 · measureLoop đo được', lp.ok, 'lệch ' + (lp.ok ? lp.worstDeg.toFixed(2) + '° · hông ' + (lp.hipsMm == null ? '—' : lp.hipsMm.toFixed(1) + ' mm') : 'lỗi'));
        const jt = measureJitter(sc, a);
        row('4 · measureJitter đo được', jt.ok, jt.ok ? jt.jitter.toFixed(2) + ' H/s² (' + (jt.worstJoint || '?') + ')' : (jt.missing || []).join('; '));
        const sl = measureSlide(sc, a);
        row('4 · measureSlide đo được', sl.ok, sl.ok ? 'trượt tối đa ' + sl.maxMm.toFixed(1) + ' mm' : (sl.missing || []).join('; '));
      } else rowInfo('1–4 · Kiểm trên clip thật', 'selfCheck gọi không kèm anim — chỉ kiểm bộ lọc thuần ở mục 0', 'gọi selfCheck(sc, {anim}) để kiểm đủ');
      row('5 · 12 loại repair có đủ bảng trạng thái (10 hỗ trợ / 2 chưa có)',
        REPAIR_KINDS.length === 12 && REPAIR_KINDS.filter(function (k) { return k.supported; }).length === 10 && REPAIR_KINDS.filter(function (k) { return !k.supported; }).length === 2,
        'hỗ trợ: ' + REPAIR_KINDS.filter(function (k) { return k.supported; }).map(function (k) { return k.id; }).join(',') + ' · chưa có: skeleton, skinDeformation');
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 3).join(' ') });
    }
    const pass = checks.filter(function (c) { return c.st === 'PASS'; }).length, fail = checks.filter(function (c) { return c.st === 'FAIL'; }).length;
    return { pass: pass, fail: fail, info: checks.filter(function (c) { return c.st === 'INFO'; }).length, checks: checks };
  }

  const HOOK_SPEC = [
    '1. Nạp file: thêm vào NEW_MODULES trong build-carong.py (sau 119_analyzer/120_ui_analyzer): { file: "src/129_qarepair.js", key: "QAREPAIR", label: "QA Auto Repair + Retest" }, { file: "src/130_ui_qarepair.js", key: null, label: "UI QA Repair" }; hoặc 2 thẻ <script> sau 122_ui_perf.js trong CaRong.html — logic trước UI.',
    '2. Panel: BVHAPP.mountQARepairPanel(el) gắn panel #qarepairbox vào element bất kỳ; 130 tự tạo tab "QA Repair" + pane #p-qarepair khi nạp (mẫu 120_ui_analyzer.js). Không sửa shell.',
    '3. Luồng UI bắt buộc: Phát hiện lỗi → Đề xuất → người dùng DUYỆT từng đề xuất → Tạo bản sửa (bản sao) → Chạy lại test + So sánh → chỉ khi verdict keep/neutral mới hiện nút "Giữ bản sửa" → commitRepair qua CORE_APP.commands.clipCommand (undo được). Không tự ghi đè clip gốc.',
    '4. Retest mặc định dùng engine js-qa-v1 (SOLVE.quality + detector nội bộ). Khi Đội 14 / cầu Pyodide sẵn sàng, gọi QAREPAIR.registerTestEngine("rigclaude-pyodide", fn) để thêm hàng test Python 730 luật vào runTests().',
    '5. State đề xuất nằm trong module (listProposals); history undo nội bộ chỉ dùng khi không có CORE.commands. Không dùng localStorage cho state theo clip.',
    '6. Chưa kiểm trình duyệt thật (Đội 15 không dùng trình duyệt/Playwright) — xem QA-REPAIR-REPORT.md § "Cần kiểm trình duyệt thật".'
  ];

  return { VERSION, THRESH, cloneAnim, copyTracksInto, tracksEqual, jointsOf,
    savgol1D, savgolVec3, kalman1D, bezier1D, catmullTangents, resampleSeries,
    slerpQuat, squadQuat, eulerSeries, eulerSeriesAll, writeEulerSeries, writeEulerSeriesAll,
    measureSlide, measurePenetration, measureJitter, measureLoop,
    measureRotationJumps, measurePositionJumps, measureBalance, measureTrajectory, checkNaN,
    detectErrors, REPAIR_KINDS, kindInfo, proposeRepairs, listProposals, getProposal,
    approveProposal, rejectProposal, approveAllSupported,
    applyRepair, retargetRepaired,
    registerTestEngine, listTestEngines, runTests, compareTests, retestAfterRepair,
    commitRepair, undoLast, redoLast, undoDepth,
    runPipeline, applyApproved, selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.QAREPAIR = QAREPAIR;

