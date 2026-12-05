"use strict";
/* ===================================================================================
   105_traj.js — MOTION TRAJECTORY EDITOR (§10) · lõi toán, KHÔNG DOM
   Quỹ đạo = vị trí thế giới của 1 khớp (hoặc trọng tâm COM) qua các frame của clip,
   lấy bằng SK.worldAt (xem 02_skel.js) — đo thật trên clip, không giả lập.

   • samplePath(sc, anim, spec): spec = chỉ số khớp | tên khớp | vai trò ('hips',
     'hand_L', 'foot_R', 'head', ...) | 'com' (trọng tâm POSEX.com).
   • Vận tốc / gia tốc / jerk: sai phân hữu hạn theo fps thật của clip.
   • Smoothing: box (trung bình trượt), gaussian (σ theo frame), savgol (Savitzky–
     Golay cửa sổ 5, bậc 2) — đo jerk trước/sau để chứng minh hiệu quả.
   • Arc correction: khớp vòng tròn qua 3 điểm (đầu/giữa/cuối đoạn), kéo điểm trong
     đoạn về phía cung — sửa cung chuyển động cho tự nhiên, đo độ lệch trước/sau.
   • Prediction: ngoại suy vận tốc + gia tốc không đổi N frame; đo sai số bằng cách
     giữ lại N frame cuối làm ground truth.
   • Compare: resample 2 quỹ đạo về cùng số điểm, báo max/mean/RMS (mm).
   • Constraints: sàn (y >= floorY), hộp giới hạn — áp lên quỹ đạo root.
   • Editing: movePoint — root (hông) ghi trực tiếp track t; đầu chi (tay/chân/đầu)
     giải lại IK chuỗi (POSE.solveChain, giữ pole) rồi ghi frame; báo residual mm.
   • writeRootPath: ghi quỹ đạo hông đã sửa trở lại clip. pathToLineData: dữ liệu
     cho THREE.Line (vị trí + màu theo tốc độ) để đội tích hợp vẽ vào viewport.
   =================================================================================== */
const TRAJ = (() => {
  const ROLES = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'shoulder_R',
    'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'hand_L', 'hand_R',
    'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'foot_L', 'foot_R', 'toe_L', 'toe_R'];

  function resolveJoint(sc, spec) {
    if (spec == null) throw new Error('Chưa chọn khớp');
    if (typeof spec === 'number') { if (spec < 0 || spec >= sc.nodes.length) throw new Error('Chỉ số khớp ngoài phạm vi: ' + spec); return spec; }
    if (spec === 'com') return 'com';
    const R = SK.roles(sc);
    if (R[spec] != null) return R[spec];
    const i = sc.joints.find(j => sc.nodes[j].name === spec);
    if (i != null) return i;
    const ni = sc.nodes.findIndex(n => n.name === spec);
    if (ni >= 0) return ni;
    throw new Error('Không tìm thấy khớp/vai trò: ' + spec);
  }
  const labelOf = (sc, spec) => spec === 'com' ? 'COM (trọng tâm)' : sc.nodes[resolveJoint(sc, spec)].name;

  /* ---------- lấy quỹ đạo ---------- */
  function samplePath(sc, anim, spec) {
    const j = resolveJoint(sc, spec);
    const pts = [];
    for (let k = 0; k < anim.n; k++) {
      if (j === 'com') {
        const W = SK.worldAt(sc, anim, k);
        const c = (typeof POSEX !== 'undefined' && POSEX.com) ? POSEX.com(sc, W) : null;
        pts.push(c || [0, 0, 0]);
      } else {
        pts.push(M.m4pos(SK.worldAt(sc, anim, k)[j]));
      }
    }
    return { joint: j, name: labelOf(sc, spec), spec, fps: anim.fps, n: anim.n, pts };
  }

  /* ---------- đạo hàm ---------- */
  function derivatives(pts, fps) {
    const n = pts.length, dt = 1 / fps;
    const vel = [], acc = [], jerk = [];
    const vAt = i => {
      if (i <= 0) return M.scl(M.sub(pts[1], pts[0]), 1 / dt);
      if (i >= n - 1) return M.scl(M.sub(pts[n - 1], pts[n - 2]), 1 / dt);
      return M.scl(M.sub(pts[i + 1], pts[i - 1]), 1 / (2 * dt));
    };
    for (let i = 0; i < n; i++) vel.push(vAt(i));
    const aAt = i => {
      if (i <= 0) return M.scl(M.sub(vel[1], vel[0]), 1 / dt);
      if (i >= n - 1) return M.scl(M.sub(vel[n - 1], vel[n - 2]), 1 / dt);
      return M.scl(M.sub(vel[i + 1], vel[i - 1]), 1 / (2 * dt));
    };
    for (let i = 0; i < n; i++) acc.push(aAt(i));
    const jAt = i => {
      if (i <= 0) return M.scl(M.sub(acc[1], acc[0]), 1 / dt);
      if (i >= n - 1) return M.scl(M.sub(acc[n - 1], acc[n - 2]), 1 / dt);
      return M.scl(M.sub(acc[i + 1], acc[i - 1]), 1 / (2 * dt));
    };
    for (let i = 0; i < n; i++) jerk.push(jAt(i));
    return { vel, acc, jerk };
  }
  const mag = v => M.len(v);
  function stats(path) {
    const { pts, fps } = path;
    const d = derivatives(pts, fps);
    const speed = d.vel.map(mag), accM = d.acc.map(mag), jerkM = d.jerk.map(mag);
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += M.dist(pts[i], pts[i - 1]);
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p[c]); mx[c] = Math.max(mx[c], p[c]); }
    const mean = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
    const max = a => Math.max(...a);
    return { n: pts.length, fps, duration: pts.length / fps, lengthM: length,
      maxSpeed: max(speed), meanSpeed: mean(speed),
      maxAcc: max(accM), meanAcc: mean(accM),
      maxJerk: max(jerkM), meanJerk: mean(jerkM),
      bboxMin: mn, bboxMax: mx, size: mx.map((v, i) => v - mn[i]) };
  }

  /* ---------- smoothing ---------- */
  function smoothBox(pts, w = 3) {
    const h = Math.max(0, Math.floor(w / 2)), n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      let s = [0, 0, 0], c = 0;
      for (let k = Math.max(0, i - h); k <= Math.min(n - 1, i + h); k++) { s = M.add(s, pts[k]); c++; }
      out.push(M.scl(s, 1 / c));
    }
    return out;
  }
  function smoothGaussian(pts, sigma = 1.5) {
    const r = Math.max(1, Math.ceil(sigma * 3)), n = pts.length;
    const w = []; let ws = 0;
    for (let k = -r; k <= r; k++) { const v = Math.exp(-(k * k) / (2 * sigma * sigma)); w.push(v); ws += v; }
    const out = [];
    for (let i = 0; i < n; i++) {
      let s = [0, 0, 0];
      for (let k = -r; k <= r; k++) {
        const j = Math.max(0, Math.min(n - 1, i + k));
        s = M.add(s, M.scl(pts[j], w[k + r] / ws));
      }
      out.push(s);
    }
    return out;
  }
  /* Savitzky–Golay, cửa sổ 5, bậc 2 (hệ số làm mượt [-3, 12, 17, 12, -3]/35) */
  function smoothSavGol(pts) {
    const C = [-3, 12, 17, 12, -3], S = 35, n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      let s = [0, 0, 0];
      for (let k = -2; k <= 2; k++) {
        const j = Math.max(0, Math.min(n - 1, i + k));
        s = M.add(s, M.scl(pts[j], C[k + 2] / S));
      }
      out.push(s);
    }
    return out;
  }
  function smoothPath(path, method = 'gaussian', param) {
    const before = stats(path);
    let pts;
    if (method === 'box') pts = smoothBox(path.pts, param ?? 5);
    else if (method === 'savgol') pts = smoothSavGol(path.pts);
    else pts = smoothGaussian(path.pts, param ?? 1.5);
    const after = stats({ ...path, pts });
    const maxDev = Math.max(...path.pts.map((p, i) => M.dist(p, pts[i]))) * 1000;
    return { ...path, pts, method, param,
      before: { maxJerk: before.maxJerk, meanJerk: before.meanJerk },
      after: { maxJerk: after.maxJerk, meanJerk: after.meanJerk },
      jerkReductionPct: before.maxJerk > 0 ? (1 - after.maxJerk / before.maxJerk) * 100 : 0,
      meanJerkReductionPct: before.meanJerk > 0 ? (1 - after.meanJerk / before.meanJerk) * 100 : 0,
      maxDevMm: maxDev };
  }

  /* ---------- arc correction: khớp vòng tròn qua 3 điểm ---------- */
  function fitCircle3(a, b, c) {
    // tâm vòng tròn qua 3 điểm (trong mặt phẳng của chúng)
    const ab = M.sub(b, a), ac = M.sub(c, a);
    const n = M.cross(ab, ac);
    if (M.len(n) < 1e-12) return null; // thẳng hàng — không có cung
    const n2 = M.dot(n, n);
    // tâm = a + (|ab|²·(n×ac) + |ac|²·(ab×n)) / (2|n|²)  — công thức circumcenter
    const ab2 = M.dot(ab, ab), ac2 = M.dot(ac, ac);
    const term1 = M.scl(M.cross(n, ac), ab2), term2 = M.scl(M.cross(ab, n), ac2);
    const center = M.add(a, M.scl(M.add(term1, term2), 1 / (2 * n2)));
    const radius = M.dist(center, a);
    return { center, radius, normal: M.norm(n) };
  }
  function arcCorrect(path, f0, f1, weight = 0.7) {
    f0 = Math.max(0, Math.min(path.n - 1, Math.round(f0)));
    f1 = Math.max(f0 + 2, Math.min(path.n - 1, Math.round(f1)));
    const mid = Math.floor((f0 + f1) / 2);
    const circ = fitCircle3(path.pts[f0], path.pts[mid], path.pts[f1]);
    const before = stats(path);
    if (!circ) return { ...path, arc: null, note: 'Đoạn thẳng hàng — không có cung để sửa' };
    const pts = path.pts.map(p => p.slice());
    let maxDevBefore = 0, maxDevAfter = 0, sumDevBefore = 0, sumDevAfter = 0, cntDev = 0;
    // feather: lực kéo → 0 ở 2 đầu đoạn để không tạo gãy khúc (jerk tăng) ở biên
    const feather = Math.max(1, (f1 - f0) * 0.25);
    for (let k = f0 + 1; k < f1; k++) {
      const p = path.pts[k];
      // chiếu p LÊN VÒNG TRÒN trong 3D: bỏ cả thành phần ngoài mặt phẳng cung
      // (giữ lại thành phần đó thì độ lệch không bao giờ xuống dưới khoảng cách
      // ngoài mặt phẳng — đường tay đi bộ 3D không phẳng; weight quyết định mức flatten)
      const rel = M.sub(p, circ.center);
      const alongN = M.dot(rel, circ.normal);
      const inPlane = M.sub(rel, M.scl(circ.normal, alongN));
      const L = M.len(inPlane);
      if (L < 1e-9) continue;
      const onCircle = M.add(circ.center, M.scl(inPlane, circ.radius / L));
      const devBefore = M.dist(p, onCircle);
      maxDevBefore = Math.max(maxDevBefore, devBefore);
      sumDevBefore += devBefore; cntDev++;
      const edge = Math.min((k - f0) / feather, (f1 - k) / feather);
      const wk = weight * M.smooth01(edge);
      pts[k] = M.lerp3(p, onCircle, wk);
      const devAfter = M.dist(pts[k], onCircle);
      maxDevAfter = Math.max(maxDevAfter, devAfter);
      sumDevAfter += devAfter;
    }
    const after = stats({ ...path, pts });
    return { ...path, pts, arc: { center: circ.center, radius: circ.radius, f0, f1, weight },
      maxDevBeforeMm: maxDevBefore * 1000, maxDevAfterMm: maxDevAfter * 1000,
      meanDevBeforeMm: cntDev ? sumDevBefore / cntDev * 1000 : 0,
      meanDevAfterMm: cntDev ? sumDevAfter / cntDev * 1000 : 0,
      meanDevReductionPct: sumDevBefore > 0 ? (1 - sumDevAfter / sumDevBefore) * 100 : 0,
      jerkBefore: before.maxJerk, jerkAfter: after.maxJerk,
      jerkReductionPct: before.maxJerk > 0 ? (1 - after.maxJerk / before.maxJerk) * 100 : 0 };
  }

  /* ---------- prediction ---------- */
  function predict(pts, fps, nPred, mode = 'accel') {
    const n = pts.length, dt = 1 / fps;
    if (n < 3) throw new Error('Cần ít nhất 3 điểm để dự đoán');
    const v = M.scl(M.sub(pts[n - 1], pts[n - 2]), 1 / dt);
    const vPrev = M.scl(M.sub(pts[n - 2], pts[n - 3]), 1 / dt);
    const a = M.scl(M.sub(v, vPrev), 1 / dt);
    const out = [];
    for (let i = 1; i <= nPred; i++) {
      const t = i * dt;
      out.push(mode === 'linear'
        ? M.add(pts[n - 1], M.scl(v, t))
        : M.add(M.add(pts[n - 1], M.scl(v, t)), M.scl(a, 0.5 * t * t)));
    }
    return out;
  }
  /* giữ lại nTest frame cuối làm ground truth, dự đoán từ phần còn lại, đo sai số */
  function predictionError(path, nTest = 10, mode = 'accel') {
    const n = path.n;
    if (nTest < 2 || nTest >= n - 3) throw new Error('nTest phải từ 2 đến n-4');
    const train = path.pts.slice(0, n - nTest);
    const pred = predict(train, path.fps, nTest, mode);
    const truth = path.pts.slice(n - nTest);
    const errs = pred.map((p, i) => M.dist(p, truth[i]) * 1000);
    return { mode, nTest, horizonS: nTest / path.fps,
      maxErrMm: Math.max(...errs), meanErrMm: errs.reduce((s, v) => s + v, 0) / errs.length,
      finalErrMm: errs[errs.length - 1] };
  }

  /* ---------- compare 2 quỹ đạo ---------- */
  function resamplePath(pts, n) {
    if (n < 2) throw new Error('resample cần n >= 2');
    if (pts.length === n) return pts.map(p => p.slice());
    const out = [];
    for (let i = 0; i < n; i++) {
      const f = i * (pts.length - 1) / (n - 1), k0 = Math.floor(f), k1 = Math.min(k0 + 1, pts.length - 1), u = f - k0;
      out.push(M.lerp3(pts[k0], pts[k1], u));
    }
    return out;
  }
  /* so sánh 2 quỹ đạo. opts.align: null = tuyệt đối; 'start' = trừ điểm đầu
     (so hình dáng, bỏ vị trí/gốc khác nhau); 'centroid' = trừ trọng tâm đường.
     opts.normalize: true = co mỗi đường về độ dài 1 m rồi mới so (bỏ chênh đơn vị
     vd. Mixamo m vs BVH cm) — khi đó meanMm/maxMm là mm trên 1 m đường (permille
     độ dài), kèm trường normalized=true. Cần align+normalize khi 2 clip khác hệ
     đơn vị/gốc, nếu không con số tuyệt đối vô nghĩa. */
  function comparePaths(a, b, opts = {}) {
    let pa = a.pts, pb = b.pts;
    if (opts.align === 'start') {
      const oa = pa[0], ob = pb[0];
      pa = pa.map(p => M.sub(p, oa)); pb = pb.map(p => M.sub(p, ob));
    } else if (opts.align === 'centroid') {
      const cen = ps => M.scl(ps.reduce((s, p) => M.add(s, p), [0, 0, 0]), 1 / ps.length);
      const ca = cen(pa), cb = cen(pb);
      pa = pa.map(p => M.sub(p, ca)); pb = pb.map(p => M.sub(p, cb));
    }
    if (opts.normalize) {
      const plen = ps => { let L = 0; for (let i = 1; i < ps.length; i++) L += M.dist(ps[i], ps[i - 1]); return L; };
      const la = plen(pa) || 1, lb = plen(pb) || 1;
      pa = pa.map(p => M.scl(p, 1 / la)); pb = pb.map(p => M.scl(p, 1 / lb));
    }
    const n = Math.max(a.n, b.n);
    const ra = resamplePath(pa, n), rb = resamplePath(pb, n);
    const errs = ra.map((p, i) => M.dist(p, rb[i]) * 1000);
    const mean = errs.reduce((s, v) => s + v, 0) / errs.length;
    const rms = Math.sqrt(errs.reduce((s, v) => s + v * v, 0) / errs.length);
    let worst = 0, worstF = 0;
    errs.forEach((e, i) => { if (e > worst) { worst = e; worstF = i; } });
    return { n, align: opts.align || null, normalized: !!opts.normalize, meanMm: mean, rmsMm: rms, maxMm: worst, worstFrame: worstF, perFrameMm: errs };
  }

  /* ---------- constraints ---------- */
  function constrainPath(path, opts = {}) {
    const floorY = opts.floorY, box = opts.box; // box: {min:[x,y,z], max:[x,y,z]}
    let fixed = 0;
    const pts = path.pts.map(p => {
      let q = p.slice(), ch = false;
      if (floorY != null && q[1] < floorY) { q[1] = floorY; ch = true; }
      if (box) for (let c = 0; c < 3; c++) {
        if (q[c] < box.min[c]) { q[c] = box.min[c]; ch = true; }
        if (q[c] > box.max[c]) { q[c] = box.max[c]; ch = true; }
      }
      if (ch) fixed++;
      return q;
    });
    return { ...path, pts, fixedFrames: fixed };
  }

  /* ---------- ghi quỹ đạo root (hông) trở lại clip ---------- */
  function writeRootPath(sc, anim, pts) {
    const R = SK.roles(sc), j = R.hips;
    if (j == null) throw new Error('Không tìm thấy hông (hips) để ghi quỹ đạo root');
    const tr = POSE.ensureTrack(anim, sc, j, true);
    const par = sc.nodes[j].parent;
    for (let k = 0; k < anim.n; k++) {
      const W = SK.worldAt(sc, anim, k);
      const Wp = par != null ? W[par] : M.m4I();
      tr.t.set(M.m4pt(M.m4inv(Wp), pts[Math.min(k, pts.length - 1)]), k * 3);
    }
    return anim.n;
  }
  /* ghi quỹ đạo đã làm mượt / sửa cung / ràng buộc của root vào clip, báo sai số */
  function applyRootPath(sc, anim, newPts) {
    const before = samplePath(sc, anim, 'hips');
    writeRootPath(sc, anim, newPts);
    const after = samplePath(sc, anim, 'hips');
    const errs = before.pts.map((p, i) => M.dist(p, after.pts[i]) * 1000);
    return { frames: anim.n, maxErrMm: Math.max(...errs), meanErrMm: errs.reduce((s, v) => s + v, 0) / errs.length };
  }

  /* ---------- chỉnh 1 điểm quỹ đạo (kéo điểm trên đường) ---------- */
  function chainForJoint(sc, j) {
    const chains = (typeof POSE !== 'undefined' && POSE.chainsOf) ? POSE.chainsOf(sc) : {};
    for (const key of Object.keys(chains)) {
      const ch = chains[key];
      if (ch.joints[ch.joints.length - 1] === j) return ch;
    }
    return null;
  }
  function movePoint(sc, anim, spec, frame, newPos, opts = {}) {
    const j = resolveJoint(sc, spec);
    const k = Math.max(0, Math.min(anim.n - 1, Math.round(frame)));
    const R = SK.roles(sc);
    const p = POSE.sample(sc, anim, k);
    if (j === R.hips) {
      POSE.setWorldPos(p, j, newPos);
      POSE.writeFrame(anim, k, p, [j]);
      const W = SK.worldAt(sc, anim, k);
      return { joint: j, frame: k, mode: 'root', errMm: M.dist(M.m4pos(W[j]), newPos) * 1000 };
    }
    const ch = chainForJoint(sc, j);
    if (!ch) throw new Error('Khớp ' + sc.nodes[j].name + ' không phải đầu chuỗi IK (tay/chân/đầu) và không phải hông — chưa kéo được trực tiếp');
    const W = POSE.world(p);
    const pole = (typeof POSE.poleOf === 'function') ? POSE.poleOf(W, ch, sc) : null;
    const r = POSE.solveChain(p, ch, newPos, pole, { keepEnd: opts.keepEnd !== false, solver: opts.solver });
    POSE.writeFrame(anim, k, p, ch.joints);
    const W2 = SK.worldAt(sc, anim, k);
    return { joint: j, frame: k, mode: 'ik:' + (ch.type || 'chain'), errMm: M.dist(M.m4pos(W2[j]), newPos) * 1000, solverErrMm: (r.err || 0) * 1000 };
  }

  /* ---------- ghost frame / onion skin (9.3) ---------- */
  /* tư thế các frame quanh f: before/after frame ghost, cách nhau step frame */
  function ghostFrames(sc, anim, f, o = {}) {
    const before = o.before ?? 2, after = o.after ?? 2, step = o.step ?? 5;
    const out = [];
    for (let d = -before; d <= after; d++) {
      if (d === 0) continue;
      const k = f + d * step;
      if (k < 0 || k >= anim.n) continue;
      const W = SK.worldAt(sc, anim, k);
      out.push({ frame: k, offset: d, pos: W.map(m => M.m4pos(m)) });
    }
    return out;
  }
  /* dữ liệu vẽ ghost skeleton vào VIEW.overlay.lines: mỗi xương = 1 đoạn,
     màu xanh = frame trước, cam = frame sau, alpha mờ dần theo |offset| */
  function ghostLines(sc, ghosts) {
    const lines = [];
    for (const g of ghosts) {
      const a = Math.max(0.08, 0.45 / Math.abs(g.offset));
      for (const j of sc.joints) {
        const p = sc.nodes[j].parent;
        if (p == null) continue;
        const c = g.offset < 0 ? [0.4, 0.6, 1, a] : [1, 0.6, 0.4, a];
        lines.push([[...g.pos[p], ...c], [...g.pos[j], ...c]]);
      }
    }
    return lines;
  }

  /* ---------- dữ liệu vẽ ---------- */
  function pathToLineData(path) {
    const d = derivatives(path.pts, path.fps);
    const speed = d.vel.map(mag);
    const maxS = Math.max(...speed, 1e-9);
    const positions = new Float32Array(path.n * 3);
    const colors = new Float32Array(path.n * 3);
    for (let i = 0; i < path.n; i++) {
      positions.set(path.pts[i], i * 3);
      // xanh (chậm) → vàng → đỏ (nhanh)
      const t = speed[i] / maxS;
      const r = Math.min(1, t * 2), g = Math.min(1, 2 - t * 2), b = 0.15;
      colors.set([r, g, b], i * 3);
    }
    return { positions, colors, speed, maxSpeed: maxS, count: path.n };
  }
  /* đồ thị vận tốc/gia tốc dạng mảng [frame, value] để UI vẽ canvas 2D */
  function seriesForGraph(path) {
    const d = derivatives(path.pts, path.fps);
    return {
      speed: d.vel.map((v, i) => [i, mag(v)]),
      accel: d.acc.map((v, i) => [i, mag(v)]),
      jerk: d.jerk.map((v, i) => [i, mag(v)]),
      speedVec: d.vel, accVec: d.acc
    };
  }

  return { ROLES, resolveJoint, labelOf, samplePath, derivatives, stats,
    smoothBox, smoothGaussian, smoothSavGol, smoothPath,
    fitCircle3, arcCorrect, predict, predictionError,
    resamplePath, comparePaths, constrainPath,
    writeRootPath, applyRootPath, chainForJoint, movePoint,
    ghostFrames, ghostLines,
    pathToLineData, seriesForGraph };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.TRAJ = TRAJ;
