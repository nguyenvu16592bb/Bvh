"use strict";
/* ===================================================================================
   155_animedit2.js — ANIMATION EDITING CORE 2: Loop + Unbaking + Layers (Đội 5)
   Vòng AI AutoPosing + Animation Editing cho CaRong.html. Lõi toán, KHÔNG DOM.

   DÙNG LẠI, KHÔNG VIẾT LẠI:
   - TIMELINE (103): loopError / makeLoop (khép vòng crossfade), extractKeys /
     applyKeys / evalKeys (nội suy key thưa), createLayer / evalLayerPose /
     bakeLayers (layer additive/override + mask), cloneAnim.
   - POSE (10_pose.js): sample / writeFrame / fromRest / restAnim / rotateWorld.
   - M (01_math.js): quat (qmul/qconj/qslerp/qangle/qnorm), SK.roles/worldAt.
   MỚI Ở ĐÂY (155 bổ sung trên 103, không thay thế):
   (1) Loop: đo chi tiết (worst/mean độ, top-5 khớp lệch nhất, hông mm, trôi
       root XZ) + closeLoop 2 chế độ — 'blend' (y hệt 103 makeLoop) và
       'blend+snap' (blend rồi khớp frame cuối = frame 0 đúng tuyệt đối) +
       rootMode 'keep' (giữ nguyên vị trí hông — clip đi bộ có root motion thật
       thì khép vị trí hông = kéo nhân vật lùi lại, phải báo rõ, không giấu).
   (2) Unbaking: Ramer–Douglas–Peucker trên rotation-vector (log quat, đơn vị
       radian = góc lệch) + vị trí (m) → key pose thưa tại nơi chuyển động đổi
       hướng/đổi tốc; rebuild qua TIMELINE.applyKeys; đo sai số tái tạo thật
       (độ + mm vị trí world) trên toàn clip. Mode 'linear' cho sai số bị chặn
       bởi ngưỡng RDP theo cấu trúc; mode 'auto' (SQUAD/Catmull-Rom) mượt hơn
       nhưng có overshoot — đo cả hai, báo cả hai.
   (3) Layers: LayerStack quản lý (thêm/xoá/sắp xếp/bật-tắt/trọng số) trên
       TIMELINE.evalLayerPose + verifyLayerMath đo thật 3 phép trộn (additive
       w=1 / tắt layer / w=0.5) so với kết quả cộng dồn tính độc lập.
   Mọi clip sinh ở đây là procedural, ghi rõ — không dùng AI model thật.
   =================================================================================== */
const ANIMEDIT2 = (() => {
  const TL = (typeof TIMELINE !== 'undefined') ? TIMELINE : null;
  const needTL = () => { if (!TL) throw new Error('Cần module TIMELINE (103_timeline.js) nạp trước 155'); return TL; };
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const clamp01 = x => Math.max(0, Math.min(1, x));

  /* ---------- quat: rotation-vector (log) — |v| = góc xoay (rad) ---------- */
  const qlogVec = q => {
    const s = Math.hypot(q[0], q[1], q[2]);
    if (s < 1e-12) return [0, 0, 0];
    const a = 2 * Math.acos(Math.max(-1, Math.min(1, q[3]))) / s; // ×2 so với log thường → |v| = góc
    return [q[0] * a, q[1] * a, q[2] * a];
  };
  /* sửa dấu quat dọc track (q và -q là cùng 1 xoay) để log không nhảy vọt */
  const continuousQuats = (tr, n) => {
    const qs = [];
    for (let k = 0; k < n; k++) qs.push([tr.r[k * 4], tr.r[k * 4 + 1], tr.r[k * 4 + 2], tr.r[k * 4 + 3]]);
    for (let k = 1; k < n; k++) {
      let d = 0; for (let c = 0; c < 4; c++) d += qs[k][c] * qs[k - 1][c];
      if (d < 0) qs[k] = qs[k].map(v => -v);
    }
    return qs;
  };
  const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const vlen = a => Math.hypot(a[0], a[1], a[2]);
  const vdist = (a, b) => vlen(vsub(a, b));
  /* khoảng cách điểm p tới đoạn ab (3D) */
  const distToSeg = (p, a, b) => {
    const ab = vsub(b, a), ap = vsub(p, a), d2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    if (d2 < 1e-18) return vdist(p, a);
    const t = clamp01((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / d2);
    return vdist(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]);
  };
  /* RDP cho kênh xoay: khoảng cách = góc lệch (rad) giữa quat gốc và quat slerp
     nội suy trên đoạn — ĐÚNG metric mà rebuild dùng (evalQuatKeys linear =
     qslerp), nên sai số rebuild mode linear bị chặn bởi tol theo cấu trúc.
     (RDP trên log-space tương đối frame 0 KHÔNG chặn được: log méo khi góc
     xoay lớn — đo thật: tol 0.5° vẫn cho maxErr 15° trên walk mixamo.) */
  function rdpKeepQuat(qs, tolRad) {
    const n = qs.length, keep = new Set([0, n - 1]);
    if (n <= 2) return keep;
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      if (b - a < 2) continue;
      let worst = -1, wi = -1;
      for (let i = a + 1; i < b; i++) {
        const d = M.qangle(qs[i], M.qslerp(qs[a], qs[b], (i - a) / (b - a)));
        if (d > worst) { worst = d; wi = i; }
      }
      if (worst > tolRad) { keep.add(wi); stack.push([a, wi]); stack.push([wi, b]); }
    }
    return keep;
  }
  /* Ramer–Douglas–Peucker (Euclid, cho kênh vị trí/scale): trả Set chỉ số được giữ */
  function rdpKeep(pts, tol) {
    const n = pts.length, keep = new Set([0, n - 1]);
    if (n <= 2) return keep;
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      if (b - a < 2) continue;
      let worst = -1, wi = -1;
      for (let i = a + 1; i < b; i++) { const d = distToSeg(pts[i], pts[a], pts[b]); if (d > worst) { worst = d; wi = i; } }
      if (worst > tol) { keep.add(wi); stack.push([a, wi]); stack.push([wi, b]); }
    }
    return keep;
  }

  /* Đơn vị của scene: BVH Tripo/video-exported dùng cm, GLB/FBX/CMU dùng m.
     Phát hiện qua chiều cao hông frame 0 (> 10 ⇒ cm). mmScale nhân với các
     số "mm" thô (dist_đơn-vị × 1000) để ra mm thật: cm ⇒ ×0.01, m ⇒ ×1. */
  function unitOf(sc, anim) {
    const R = SK.roles(sc);
    let hipY = null;
    if (R.hips != null && anim) {
      const W = SK.worldAt(sc, anim, 0);
      hipY = Math.abs(M.m4pos(W[R.hips])[1]);
    }
    if (hipY != null && hipY > 10) return { unit: 'cm', mmScale: 0.01, hipY: +hipY.toFixed(2) };
    return { unit: 'm', mmScale: 1, hipY: hipY == null ? null : +hipY.toFixed(3) };
  }

  /* ================= (1) LOOP ================= */
  /* Đo chi tiết sai số khép vòng: frame đầu vs frame cuối (mối nối vòng lặp). */
  function loopErrorFull(sc, anim) {
    if (!anim || anim.n < 2) return null;
    const p0 = POSE.sample(sc, anim, 0), p1 = POSE.sample(sc, anim, anim.n - 1);
    const perJoint = [];
    for (const j of sc.joints) {
      const d = M.qangle(p0.r[j], p1.r[j]) * R2D;
      perJoint.push({ j, name: sc.nodes[j].name, deg: d });
    }
    perJoint.sort((a, b) => b.deg - a.deg);
    const worst = perJoint[0];
    const meanDeg = perJoint.reduce((s, x) => s + x.deg, 0) / perJoint.length;
    const R = SK.roles(sc);
    let hipsMm = null, rootXzMm = null;
    if (R.hips != null) {
      const W0 = SK.worldAt(sc, anim, 0), W1 = SK.worldAt(sc, anim, anim.n - 1);
      const a = M.m4pos(W0[R.hips]), b = M.m4pos(W1[R.hips]);
      hipsMm = M.dist(a, b) * 1000;
      rootXzMm = Math.hypot(a[0] - b[0], a[2] - b[2]) * 1000; // trôi ngang (root motion thật)
    }
    const ok = worst.deg < 2 && (hipsMm == null || hipsMm < 10);
    return { frames: anim.n, fps: anim.fps, worstDeg: worst.deg, worstJoint: worst.name,
      meanDeg, topJoints: perJoint.slice(0, 5).map(x => ({ name: x.name, deg: +x.deg.toFixed(2) })),
      hipsMm: hipsMm == null ? null : +hipsMm.toFixed(1),
      rootXzMm: rootXzMm == null ? null : +rootXzMm.toFixed(1), ok };
  }
  /* Khép vòng trên bản sao (không sửa clip gốc). mode:
       'blend'      = TIMELINE.makeLoop (crossfade smoothstep blend frame cuối → frame 0)
       'blend+snap' = blend rồi gán frame cuối = frame 0 đúng tuyệt đối (mối nối 0°)
     rootMode: 'blend' (trộn cả vị trí hông, như 103) | 'keep' (giữ nguyên vị trí
       hông — clip có root motion thật thì khép hông = dịch chuyển nhân vật, nên
       để nguyên và báo hipsMm tồn dư thật). */
  function closeLoop(sc, anim, opts = {}) {
    const tl = needTL();
    const blend = Math.max(2, Math.min(opts.blend || 12, Math.floor(anim.n / 2)));
    const mode = opts.mode || 'blend+snap';
    const rootMode = opts.rootMode || 'blend';
    const out = tl.cloneAnim(anim, anim.name + ' [loop]');
    const before = loopErrorFull(sc, out);
    const R = SK.roles(sc);
    if (rootMode === 'keep' && R.hips != null) {
      // giữ lại track vị trí hông gốc, trộn xong thì khôi phục
      const trH = out.tracks.get(R.hips);
      const savedT = trH && trH.t ? Float32Array.from(trH.t) : null;
      tl.makeLoop(sc, out, blend);
      if (savedT && out.tracks.get(R.hips)) out.tracks.get(R.hips).t.set(savedT);
    } else {
      tl.makeLoop(sc, out, blend);
    }
    if (mode === 'blend+snap') {
      const p0 = POSE.sample(sc, out, 0);
      POSE.writeFrame(out, out.n - 1, p0, sc.joints);
      if (rootMode === 'keep' && R.hips != null) {
        // snap xong vẫn giữ vị trí hông gốc ở frame cuối
        const trH = out.tracks.get(R.hips), tr0 = anim.tracks.get(R.hips);
        if (trH && trH.t && tr0 && tr0.t) trH.t.set(tr0.t.subarray((anim.n - 1) * 3, anim.n * 3), (out.n - 1) * 3);
      }
    }
    const after = loopErrorFull(sc, out);
    return { anim: out, before, after, blend, mode, rootMode };
  }
  /* bảng đo loop cho nhiều clip (trước/sau, chế độ blend+snap, rootMode blend) */
  function loopReport(sc, anims, opts = {}) {
    return anims.map(a => {
      const r = closeLoop(sc, a, opts);
      return { name: a.name, frames: a.n, fps: a.fps,
        beforeDeg: +r.before.worstDeg.toFixed(2), beforeHipsMm: r.before.hipsMm,
        afterDeg: +r.after.worstDeg.toFixed(2), afterHipsMm: r.after.hipsMm,
        beforeWorstJoint: r.before.worstJoint, blend: r.blend, mode: r.mode, rootMode: r.rootMode };
    });
  }

  /* ================= (2) UNBAKING ================= */
  /* Gỡ bake 1 kênh (r hoặc t) của 1 khớp → key thưa (RDP). Kênh xoay dùng
     metric slerp (unbakeTrackRot); kênh vị trí/scale dùng RDP Euclid. */
  function unbakeTrack(anim, j, ch, opts = {}) {
    if (ch === 'r') return unbakeTrackRot(anim, j, opts);
    const tr = anim.tracks.get(j);
    if (!tr || (ch === 't' ? !tr.t : !tr.s)) return null;
    const n = anim.n;
    const mode = opts.mode || 'linear';
    let pts, tol;
    {
      const tolMm = ch === 't'
        ? (opts.posTolMm != null ? opts.posTolMm : 1)
        : (opts.scaleTol != null ? opts.scaleTol * 1000 : 1);
      tol = tolMm / 1000;
      pts = [];
      const arr = ch === 't' ? tr.t : tr.s;
      for (let k = 0; k < n; k++) pts.push([arr[k * 3], arr[k * 3 + 1], arr[k * 3 + 2]]);
    }
    const keep = rdpKeep(pts, tol);
    const getV = k => ch === 'r'
      ? [tr.r[k * 4], tr.r[k * 4 + 1], tr.r[k * 4 + 2], tr.r[k * 4 + 3]]
      : ch === 't' ? [tr.t[k * 3], tr.t[k * 3 + 1], tr.t[k * 3 + 2]]
      : [tr.s[k * 3], tr.s[k * 3 + 1], tr.s[k * 3 + 2]];
    const keys = [...keep].sort((a, b) => a - b).map(f => ({ f, v: getV(f), mode, inT: null, outT: null }));
    return { j, ch, keys, kept: keys.length, total: n };
  }
  /* Gỡ bake 1 kênh xoay: dùng RDP theo metric slerp (xem rdpKeepQuat). */
  function unbakeTrackRot(anim, j, opts = {}) {
    const tr = anim.tracks.get(j);
    if (!tr || !tr.r) return null;
    const n = anim.n;
    const mode = opts.mode || 'linear';
    const tolDeg = opts.rotTolDeg != null ? opts.rotTolDeg : 0.5;
    const qs = continuousQuats(tr, n);
    const keep = rdpKeepQuat(qs, tolDeg * D2R);
    const keys = [...keep].sort((a, b) => a - b).map(f => ({
      f, v: [tr.r[f * 4], tr.r[f * 4 + 1], tr.r[f * 4 + 2], tr.r[f * 4 + 3]],
      mode, inT: null, outT: null }));
    return { j, ch: 'r', keys, kept: keys.length, total: n };
  }
  /* Gỡ bake toàn clip → tập key thưa + thống kê. */
  function unbakeAnim(sc, anim, opts = {}) {
    const tl = needTL();
    const tracks = [];
    let keptKeys = 0, origKeys = 0;
    const perJoint = [];
    for (const j of sc.joints) {
      const tr = anim.tracks.get(j);
      if (!tr) continue;
      let jk = 0, jt = 0;
      if (tr.r) { const t = unbakeTrack(anim, j, 'r', opts); if (t && t.keys.length) { tracks.push(t); jk = t.kept; } jt += anim.n; }
      if (tr.t) { const t = unbakeTrack(anim, j, 't', opts); if (t && t.keys.length) { tracks.push(t); jk += t.kept; } jt += anim.n; }
      if (opts.includeScale && tr.s) { const t = unbakeTrack(anim, j, 's', opts); if (t && t.keys.length) { tracks.push(t); jk += t.kept; jt += anim.n; } }
      keptKeys += jk; origKeys += jt;
      perJoint.push({ j, name: sc.nodes[j].name, kept: jk, total: jt });
    }
    // gắn tangents Catmull-Rom khi mode auto (SQUAD) để rebuild mượt
    const finalTracks = (opts.mode === 'auto')
      ? tracks.map(t => ({ ...t, keys: tl.autoTangents(t.keys) }))
      : tracks;
    return { tracks: finalTracks, mode: opts.mode || 'linear',
      rotTolDeg: opts.rotTolDeg != null ? opts.rotTolDeg : 0.5,
      posTolMm: opts.posTolMm != null ? opts.posTolMm : 1,
      keptKeys, origKeys, retentionPct: origKeys ? +(100 * keptKeys / origKeys).toFixed(1) : 0,
      perJoint };
  }
  /* Rebuild clip dày từ key thưa (qua TIMELINE.applyKeys — nội suy đúng mode key). */
  function rebuildFromKeys(sc, templateAnim, sparse, name) {
    const tl = needTL();
    const out = tl.cloneAnim(templateAnim, name || (templateAnim.name + ' [unbaked]'));
    for (const t of sparse.tracks) tl.applyKeys(out, sc, t);
    return out;
  }
  /* Sai số tái tạo: so frame-by-frame clip gốc vs clip rebuild (toàn clip,
     mọi khớp): góc lệch quat + lệch vị trí world (mm). */
  function rebuildError(sc, orig, rebuilt) {
    let maxDeg = 0, sumDeg = 0, cntDeg = 0, worstFrame = -1, worstJoint = null;
    let maxMm = 0, sumMm = 0, cntMm = 0, worstMmFrame = -1, worstMmJoint = null;
    let maxRootMm = 0;
    const R = SK.roles(sc);
    for (let k = 0; k < orig.n; k++) {
      const pA = POSE.sample(sc, orig, k), pB = POSE.sample(sc, rebuilt, k);
      for (const j of sc.joints) {
        const d = M.qangle(pA.r[j], pB.r[j]) * R2D;
        sumDeg += d; cntDeg++;
        if (d > maxDeg) { maxDeg = d; worstFrame = k; worstJoint = sc.nodes[j].name; }
      }
      const W0 = SK.worldAt(sc, orig, k), W1 = SK.worldAt(sc, rebuilt, k);
      for (const j of sc.joints) {
        const d = M.dist(M.m4pos(W0[j]), M.m4pos(W1[j])) * 1000;
        sumMm += d; cntMm++;
        if (d > maxMm) { maxMm = d; worstMmFrame = k; worstMmJoint = sc.nodes[j].name; }
        if (j === R.hips) maxRootMm = Math.max(maxRootMm, d);
      }
    }
    return { maxDeg: +maxDeg.toFixed(3), meanDeg: +(sumDeg / Math.max(1, cntDeg)).toFixed(3),
      worstFrame, worstJoint,
      maxMm: +maxMm.toFixed(2), meanMm: +(sumMm / Math.max(1, cntMm)).toFixed(3),
      worstMmFrame, worstMmJoint, maxRootMm: +maxRootMm.toFixed(2) };
  }
  /* một lần chạy: unbake + rebuild + đo sai số thật. */
  function unbakeReport(sc, anim, opts = {}) {
    const sparse = unbakeAnim(sc, anim, opts);
    const rebuilt = rebuildFromKeys(sc, anim, sparse);
    const err = rebuildError(sc, anim, rebuilt);
    return { name: anim.name, frames: anim.n, mode: sparse.mode,
      rotTolDeg: sparse.rotTolDeg, posTolMm: sparse.posTolMm,
      keptKeys: sparse.keptKeys, origKeys: sparse.origKeys, retentionPct: sparse.retentionPct,
      tracks: sparse.tracks.length, err, sparse, rebuilt };
  }

  /* ================= (3) LAYERS ================= */
  function createStack(sc, baseAnim, name) {
    return { name: name || ((baseAnim ? baseAnim.name : 'Clip') + ' layers'),
      base: baseAnim, layers: [], sc: sc || null };
  }
  function addLayer(stack, opts = {}) {
    const tl = needTL();
    const L = tl.createLayer(opts.name || ('Layer ' + (stack.layers.length + 1)),
      opts.mode || 'additive', opts.weight != null ? opts.weight : 1, opts.mask || 'all');
    L.anim = opts.anim || null;
    L.on = opts.on !== false;
    stack.layers.push(L);
    return L;
  }
  function removeLayer(stack, nameOrIdx) {
    const i = typeof nameOrIdx === 'number' ? nameOrIdx : stack.layers.findIndex(l => l.name === nameOrIdx);
    if (i < 0 || i >= stack.layers.length) return false;
    stack.layers.splice(i, 1); return true;
  }
  function setLayerWeight(stack, nameOrIdx, w) {
    const L = typeof nameOrIdx === 'number' ? stack.layers[nameOrIdx] : stack.layers.find(l => l.name === nameOrIdx);
    if (!L) return false;
    L.weight = Math.max(0, Math.min(1, +w)); return true;
  }
  function toggleLayer(stack, nameOrIdx, on) {
    const L = typeof nameOrIdx === 'number' ? stack.layers[nameOrIdx] : stack.layers.find(l => l.name === nameOrIdx);
    if (!L) return false;
    L.on = on != null ? !!on : !L.on; return L.on;
  }
  function moveLayer(stack, fromIdx, toIdx) {
    if (fromIdx < 0 || fromIdx >= stack.layers.length || toIdx < 0 || toIdx >= stack.layers.length) return false;
    const [L] = stack.layers.splice(fromIdx, 1);
    stack.layers.splice(toIdx, 0, L); return true;
  }
  const listLayers = stack => stack.layers.map((l, i) => ({
    i, name: l.name, mode: l.mode, weight: l.weight, mask: l.mask, on: l.on,
    anim: l.anim ? l.anim.name : null, frames: l.anim ? l.anim.n : 0 }));
  function evalStackPose(sc, stack, f) {
    const tl = needTL();
    return tl.evalLayerPose(sc, stack.base, stack.layers, f);
  }
  function bakeStack(sc, stack, name) {
    const tl = needTL();
    return tl.bakeLayers(sc, stack.base, stack.layers, name || (stack.name + ' [baked]'));
  }
  /* Tạo clip additive tổng hợp: tư thế nghỉ + xoay 1 khớp thêm `deg` quanh `axis`
     (procedural, dùng để kiểm toán trộn — không phải motion thật). */
  function makeAdditiveProbe(sc, baseAnim, jointName, deg, axis) {
    const R = SK.roles(sc);
    const j = R[jointName];
    if (j == null) throw new Error('Không có khớp role ' + jointName);
    const anim = POSE.restAnim(sc, baseAnim.n, baseAnim.fps, 'Additive probe ' + jointName + ' +' + deg + '°');
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      POSE.rotateWorld(p, j, axis || [1, 0, 0], deg * D2R);
      POSE.writeFrame(anim, k, p, [j]);
    }
    return { anim, joint: j, jointName, deg };
  }
  /* Đo thật 3 phép trộn trên 1 frame giữa clip (đo trên toàn clip thì lấy max):
     (a) base + additive w=1  == base ∘ delta (sai số ≈ 0)
     (b) layer tắt          == base đúng (sai số 0)
     (c) base + additive w=0.5 == base ∘ delta nửa góc
     Kết quả kỳ vọng tính ĐỘC LẬP bằng M.qmul/qslerp (không qua evalLayerPose). */
  function verifyLayerMath(sc, baseAnim, opts = {}) {
    const tl = needTL();
    const jointName = opts.jointName || 'upperarm_L';
    const deg = opts.deg != null ? opts.deg : 30;
    const probe = makeAdditiveProbe(sc, baseAnim, jointName, deg, opts.axis);
    const rest = POSE.fromRest(sc);
    const stack = createStack(sc, baseAnim, 'verify');
    const L = addLayer(stack, { name: 'Probe additive', mode: 'additive', weight: 1, mask: 'all', anim: probe.anim });
    const frames = opts.frames || [Math.floor(baseAnim.n / 2)];
    const meas = (fn) => {
      let maxDeg = 0, maxMm = 0;
      for (const f of frames) {
        const got = fn(f), exp = fn.expected(f);
        for (const j of sc.joints) maxDeg = Math.max(maxDeg, M.qangle(got.r[j], exp.r[j]) * R2D);
        const Wg = POSE.world(got), We = POSE.world(exp);
        for (const j of sc.joints) maxMm = Math.max(maxMm, M.dist(M.m4pos(Wg[j]), M.m4pos(We[j])) * 1000);
      }
      return { maxDeg: +maxDeg.toFixed(4), maxMm: +maxMm.toFixed(3) };
    };
    const deltaAt = (f) => {
      const lp = POSE.sample(sc, probe.anim, f);
      return M.qmul(lp.r[probe.joint], M.qconj(rest.r[probe.joint]));
    };
    const expectedWith = (w) => (f) => {
      const base = POSE.sample(sc, baseAnim, f);
      const dq = deltaAt(f);
      const dqW = M.qslerp([0, 0, 0, 1], dq, w);
      base.r[probe.joint] = M.qmul(dqW, base.r[probe.joint]);
      const lp = POSE.sample(sc, probe.anim, f);
      const dt = M.sub(lp.t[probe.joint], rest.t[probe.joint]);
      base.t[probe.joint] = M.add(base.t[probe.joint], M.scl(dt, w));
      return base;
    };
    // (a) w = 1
    L.weight = 1; L.on = true;
    const fA = (f) => evalStackPose(sc, stack, f);
    fA.expected = expectedWith(1);
    const a = meas(fA);
    // (c) w = 0.5
    L.weight = 0.5;
    const fC = (f) => evalStackPose(sc, stack, f);
    fC.expected = expectedWith(0.5);
    const c = meas(fC);
    // (b) tắt layer
    L.on = false;
    const fB = (f) => evalStackPose(sc, stack, f);
    fB.expected = (f) => POSE.sample(sc, baseAnim, f);
    const b = meas(fB);
    // bonus: override w=1, mask all → pose bằng đúng pose của layer tại mọi khớp
    const stackO = createStack(sc, baseAnim, 'verify-override');
    const LO = addLayer(stackO, { name: 'Probe override', mode: 'override', weight: 1, mask: 'all', anim: probe.anim });
    void LO;
    const fO = (f) => tl.evalLayerPose(sc, baseAnim, stackO.layers, f);
    fO.expected = (f) => POSE.sample(sc, probe.anim, f);
    const o = meas(fO);
    return { joint: probe.jointName, deg, frames,
      additiveW1: a, additiveOff: b, additiveW05: c, overrideW1: o };
  }

  /* ================= (4) §4C — BỔ SUNG SPEC (Ghost/Pose/Mirror/Offset/Interval) ===
     Đối chiếu 103–106 + 10_pose + 24_bvhexport (xem ANIMEDIT2-REPORT.md §8):
     - Ghost/Onion Skin: ĐÃ CÓ ở TRAJ.ghostFrames/ghostLines (105) — 155 chỉ bọc
       lại thành onionSkin() để UI gọi một chỗ, không viết lại.
     - Pose Copy/Paste: ĐÃ CÓ POSE.copyPose/pastePose (10) + nút ở 13_ui_rig.js —
       155 thêm bản theo frame (copyPoseFrame/pastePoseFrame) để dán sang frame khác.
     - Mirror Animation/Pose: ĐÃ CÓ BVHEXPORT.mirrorAnim (24) + POSE.mirrorPose —
       155 dùng lại (fallback tự viết bằng mirrorPose nếu BVHEXPORT chưa nạp).
     - Frame Offset, Interval Edit (warp trong đoạn): CHƯA CÓ — viết mới ở đây.
     - Animation Tracks/Cycles: ĐÃ CÓ TIMELINE.listClips + BVHEXPORT.detectLoop —
       155 bọc detectCycle(). Mọi clip sinh ở đây là procedural, ghi rõ. */
  let _poseClipboard = null;
  function copyPoseFrame(sc, anim, f) {
    _poseClipboard = POSE.copyPose(POSE.sample(sc, anim, f));
    return { frame: Math.round(f), joints: Object.keys(_poseClipboard).length };
  }
  function pastePoseFrame(sc, anim, f) {
    if (!_poseClipboard) throw new Error('Chưa chép tư thế nào (copyPoseFrame trước)');
    const p = POSE.fromRest(sc);
    POSE.pastePose(p, _poseClipboard);
    POSE.writeFrame(anim, Math.max(0, Math.min(anim.n - 1, Math.round(f))), p, sc.joints);
    return { frame: Math.round(f), joints: Object.keys(_poseClipboard).length };
  }
  const poseClipboardInfo = () => _poseClipboard ? { joints: Object.keys(_poseClipboard).length } : null;
  /* Gương toàn clip (trái ↔ phải): dùng lại BVHEXPORT.mirrorAnim (24) khi có. */
  function mirrorAnim(sc, anim, name) {
    const BV = (typeof BVHEXPORT !== 'undefined') ? BVHEXPORT : null;
    if (BV && BV.mirrorAnim) {
      const out = BV.mirrorAnim(sc, anim);
      out.name = name || (anim.name + ' [mirror]');
      return out;
    }
    const out = { name: name || (anim.name + ' [mirror]'), fps: anim.fps, n: anim.n, tracks: new Map() };
    for (let k = 0; k < anim.n; k++) POSE.writeFrame(out, k, POSE.mirrorPose(POSE.sample(sc, anim, k)), sc.joints);
    return out;
  }
  /* Dời toàn clip theo frame: mode 'wrap' (mặc định — xoay vòng, giữ loop) hoặc
     'hold' (kẹp ở 2 đầu). Trả clip mới, không sửa gốc. */
  function offsetAnim(sc, anim, shift, mode) {
    const n = anim.n;
    const s = Math.round(shift || 0);
    const out = { name: anim.name + ' [offset ' + (s >= 0 ? '+' : '') + s + 'f]', fps: anim.fps, n, tracks: new Map() };
    for (let k = 0; k < n; k++) {
      let src = k - s;
      if (mode === 'hold') src = Math.max(0, Math.min(n - 1, src));
      else src = ((src % n) + n) % n;
      POSE.writeFrame(out, k, POSE.sample(sc, anim, src), sc.joints);
    }
    return out;
  }
  /* Warp thời gian trong đoạn [f0,f1] (giữ nguyên n và 2 đầu đoạn):
     nguồn(u) = a + (b-a)·u^(1/factor), u = (k-a)/(b-a).
     factor > 1: nguồn chạy nhanh ở đầu đoạn, chậm dần về cuối; factor < 1:
     ngược lại. factor = 1: không đổi. Trả clip mới, không sửa gốc. */
  function warpInterval(sc, anim, f0, f1, factor, name) {
    if (!(factor > 0)) throw new Error('factor warp phải > 0');
    const a = Math.max(0, Math.min(anim.n - 1, Math.floor(f0)));
    const b = Math.max(a, Math.min(anim.n - 1, Math.floor(f1)));
    const out = { name: name || (anim.name + ' [warp ' + a + '-' + b + ' ×' + factor + ']'), fps: anim.fps, n: anim.n, tracks: new Map() };
    for (let k = 0; k < anim.n; k++) {
      let src = k;
      if (k > a && k < b) src = a + (b - a) * Math.pow((k - a) / (b - a), 1 / factor);
      POSE.writeFrame(out, k, POSE.sample(sc, anim, src), sc.joints);
    }
    return out;
  }
  /* Onion skin / ghost frames: dùng lại TRAJ (105). Trả {ghosts, lines}. */
  function onionSkin(sc, anim, f, opts) {
    const TR = (typeof TRAJ !== 'undefined') ? TRAJ : null;
    if (!TR || !TR.ghostFrames) throw new Error('Cần module TRAJ (105_traj.js) nạp trước để vẽ ghost frame');
    const ghosts = TR.ghostFrames(sc, anim, f, opts || { before: 2, after: 2, step: 5 });
    return { ghosts, lines: TR.ghostLines ? TR.ghostLines(sc, ghosts) : [] };
  }
  /* Tìm chu kỳ lặp: dùng lại BVHEXPORT.detectLoop (24) khi có. */
  function detectCycle(sc, anim) {
    const BV = (typeof BVHEXPORT !== 'undefined') ? BVHEXPORT : null;
    if (BV && BV.detectLoop) return BV.detectLoop(sc, anim);
    return null;
  }

  return { qlogVec, rdpKeep, rdpKeepQuat, unitOf,
    loopErrorFull, closeLoop, loopReport,
    unbakeTrack, unbakeTrackRot, unbakeAnim, rebuildFromKeys, rebuildError, unbakeReport,
    createStack, addLayer, removeLayer, setLayerWeight, toggleLayer, moveLayer,
    listLayers, evalStackPose, bakeStack, makeAdditiveProbe, verifyLayerMath,
    copyPoseFrame, pastePoseFrame, poseClipboardInfo, mirrorAnim, offsetAnim,
    warpInterval, onionSkin, detectCycle };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.ANIMEDIT2 = ANIMEDIT2;
