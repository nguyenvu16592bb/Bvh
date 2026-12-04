"use strict";
/* ===================================================================================
   06_mocap.js — lấy 33 điểm khớp từ video bằng MediaPipe Pose Landmarker (chạy trong trình duyệt),
   làm sạch (lấp khoảng mất, lọc ngoại lai Hampel, One-Euro hai chiều), và bộ tạo chuyển động mẫu
   (có đáp án chuẩn) để thử và kiểm thử khi chưa có video.
   Hệ toạ độ trong trang: Y lên, nhân vật nhìn +Z, bên TRÁI nhân vật = +X (chuẩn glTF).
   MediaPipe world: x phải-ảnh, y xuống, z xa camera, gốc ở giữa hông → X = x, Y = −y, Z = −z.
   =================================================================================== */
const MOCAP = (() => {
  const LM = { nose: 0, eyeL_in: 1, eyeL: 2, eyeL_out: 3, eyeR_in: 4, eyeR: 5, eyeR_out: 6, earL: 7, earR: 8, mouthL: 9, mouthR: 10,
    shL: 11, shR: 12, elL: 13, elR: 14, wrL: 15, wrR: 16, pinkyL: 17, pinkyR: 18, indexL: 19, indexR: 20, thumbL: 21, thumbR: 22,
    hipL: 23, hipR: 24, knL: 25, knR: 26, anL: 27, anR: 28, heelL: 29, heelR: 30, toeL: 31, toeR: 32 };
  const NL = 33;
  const MIRROR = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];
  const CONNECT = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31],
    [28, 30], [30, 32], [28, 32], [15, 17], [15, 19], [17, 19], [15, 21], [16, 18], [16, 20], [18, 20], [16, 22], [0, 7], [0, 8], [9, 10]];
  const newTake = (n, fps, src = '') => ({ n, fps, src, w: new Float32Array(n * NL * 3), img: new Float32Array(n * NL * 2), vis: new Float32Array(n * NL), aspect: 16 / 9, ok: new Uint8Array(n) });
  const get = (tk, k, i) => [tk.w[(k * NL + i) * 3], tk.w[(k * NL + i) * 3 + 1], tk.w[(k * NL + i) * 3 + 2]];
  const set = (tk, k, i, p) => { tk.w[(k * NL + i) * 3] = p[0]; tk.w[(k * NL + i) * 3 + 1] = p[1]; tk.w[(k * NL + i) * 3 + 2] = p[2]; };

  /* ---------------- MediaPipe ---------------- */
  const MP_VER = '0.10.14';
  const MODELS = { lite: 'pose_landmarker_lite', full: 'pose_landmarker_full', heavy: 'pose_landmarker_heavy' };
  let landmarker = null, landmarkerKey = '';
  let _mpTs = 0; function nextMpTs() { const n = performance.now(); _mpTs = Math.max(_mpTs + 1, n); return _mpTs; } // v7 tích hợp: timestamp tăng đơn điệu chung cho mọi lần gọi detectForVideo — ts cục bộ bắt đầu lại từ 1 làm lần chạy video thứ 2 lỗi INVALID_ARGUMENT (kỳ vọng >5.495.001 µs, nhận 1.000 µs)
  async function loadMP(model = 'full', delegate = 'GPU', log = () => {}, customModel = null) {
    const key = model + delegate + (customModel ? customModel.name : '');
    if (landmarker && landmarkerKey === key) return landmarker;
    log(`Tải MediaPipe tasks-vision ${MP_VER} từ jsDelivr…`);
    const vision = await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/wasm`);
    const base = customModel ? { modelAssetBuffer: new Uint8Array(await customModel.arrayBuffer()) }
      : { modelAssetPath: `https://storage.googleapis.com/mediapipe-models/pose_landmarker/${MODELS[model]}/float16/1/${MODELS[model]}.task` };
    log(`Tạo PoseLandmarker (${customModel ? customModel.name : MODELS[model]}, ${delegate})…`);
    try { landmarker = await vision.PoseLandmarker.createFromOptions(fileset, { baseOptions: { ...base, delegate }, runningMode: 'VIDEO', numPoses: 1,
      minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 }); }
    catch (e) { if (delegate === 'GPU') { log('GPU lỗi, chuyển sang CPU: ' + e.message); return loadMP(model, 'CPU', log, customModel); } throw e; }
    landmarkerKey = key; return landmarker;
  }
  function storeResult(tk, k, res) {
    if (!res || !res.worldLandmarks || !res.worldLandmarks.length) return false;
    const wl = res.worldLandmarks[0], il = res.landmarks[0];
    for (let i = 0; i < NL; i++) { const a = wl[i], b = il[i]; set(tk, k, i, [a.x, -a.y, -a.z]); tk.img[(k * NL + i) * 2] = b.x; tk.img[(k * NL + i) * 2 + 1] = b.y;
      tk.vis[k * NL + i] = Math.min(a.visibility ?? b.visibility ?? 1, (a.presence ?? 1)); }
    tk.ok[k] = 1; return true;
  }
  /* Video tệp: tua từng frame (seek) theo fps lấy mẫu → không bỏ sót frame, kết quả lặp lại được */
  async function runVideo(video, opts, onFrame, log, signal) {
    const lm = await loadMP(opts.model, opts.delegate, log, opts.customModel);
    const fps = opts.fps || 30, t0 = opts.start || 0, t1 = Math.min(opts.end || video.duration, video.duration);
    const n = Math.max(1, Math.floor((t1 - t0) * fps) + 1); const tk = newTake(n, fps, 'video'); tk.aspect = video.videoWidth / video.videoHeight;
    const seek = t => new Promise(r => { const h = () => { video.removeEventListener('seeked', h); r(); }; video.addEventListener('seeked', h); video.currentTime = t; });
    for (let k = 0; k < n; k++) { if (signal && signal.aborted) throw new Error('Đã dừng');
      await seek(t0 + k / fps); const res = lm.detectForVideo(video, nextMpTs());
      storeResult(tk, k, res); onFrame && onFrame(k, n, tk); if (k % 4 === 0) await new Promise(r => setTimeout(r, 0)); }
    return tk;
  }
  /* Webcam trực tiếp: ghi trong `seconds` giây */
  async function runCamera(video, opts, onFrame, log, signal) {
    const lm = await loadMP(opts.model, opts.delegate, log, opts.customModel);
    const fps = opts.fps || 30, n = Math.round(opts.seconds * fps), tk = newTake(n, fps, 'camera'); tk.aspect = video.videoWidth / video.videoHeight;
    const start = performance.now(); let k = 0;
    while (k < n) { if (signal && signal.aborted) break; await new Promise(r => requestAnimationFrame(r));
      const t = (performance.now() - start) / 1000; const want = Math.floor(t * fps); if (want < k) continue;
      const res = lm.detectForVideo(video, nextMpTs()); while (k <= want && k < n) { storeResult(tk, k, res); k++; } onFrame && onFrame(k - 1, n, tk); }
    tk.n = k; return tk;
  }

  /* ---------------- làm sạch ---------------- */
  function mirror(tk) { const w = tk.w.slice(), im = tk.img.slice(), v = tk.vis.slice();
    for (let k = 0; k < tk.n; k++) for (let i = 0; i < NL; i++) { const j = MIRROR[i];
      tk.w[(k * NL + i) * 3] = -w[(k * NL + j) * 3]; tk.w[(k * NL + i) * 3 + 1] = w[(k * NL + j) * 3 + 1]; tk.w[(k * NL + i) * 3 + 2] = w[(k * NL + j) * 3 + 2];
      tk.img[(k * NL + i) * 2] = 1 - im[(k * NL + j) * 2]; tk.img[(k * NL + i) * 2 + 1] = im[(k * NL + j) * 2 + 1]; tk.vis[k * NL + i] = v[k * NL + j]; } }
  /* 1) điểm mờ (visibility < thr) hoặc frame không thấy người → nội suy tuyến tính theo thời gian; 2) Hampel; 3) One-Euro thuận + nghịch */
  function clean(tk, o = {}) {
    const thr = o.visThr ?? 0.35, maxGap = o.maxGap ?? Math.round(tk.fps * 1.0), stats = { filled: 0, outliers: 0, lost: 0 };
    for (let i = 0; i < NL; i++) {
      const good = k => tk.ok[k] && tk.vis[k * NL + i] >= thr;
      let last = -1;
      for (let k = 0; k <= tk.n; k++) { if (k < tk.n && !good(k)) continue;
        const gap = k - last - 1; if (gap > 0) { stats.filled += gap; for (let q = last + 1; q < k; q++) {
          for (let c = 0; c < 3; c++) { const a = last >= 0 ? tk.w[(last * NL + i) * 3 + c] : (k < tk.n ? tk.w[(k * NL + i) * 3 + c] : 0), b = k < tk.n ? tk.w[(k * NL + i) * 3 + c] : a;
            const u = (last >= 0 && k < tk.n) ? (q - last) / (k - last) : 0; tk.w[(q * NL + i) * 3 + c] = gap > maxGap && last >= 0 ? a : a + (b - a) * u; }
          for (let c = 0; c < 2; c++) { const a = last >= 0 ? tk.img[(last * NL + i) * 2 + c] : (k < tk.n ? tk.img[(k * NL + i) * 2 + c] : 0.5), b = k < tk.n ? tk.img[(k * NL + i) * 2 + c] : a;
            const u = (last >= 0 && k < tk.n) ? (q - last) / (k - last) : 0; tk.img[(q * NL + i) * 2 + c] = a + (b - a) * u; } } }
        last = k; }
    }
    for (let k = 0; k < tk.n; k++) if (!tk.ok[k]) stats.lost++;
    // Hampel: cửa sổ ±h, ngoại lai nếu |x − median| > 3·1.4826·MAD → thay bằng median
    const h = o.hampelWin ?? 3;
    if (h > 0) for (let i = 0; i < NL; i++) for (let c = 0; c < 3; c++) { const x = Float64Array.from({ length: tk.n }, (_, k) => tk.w[(k * NL + i) * 3 + c]);
      for (let k = 0; k < tk.n; k++) { const win = []; for (let q = Math.max(0, k - h); q <= Math.min(tk.n - 1, k + h); q++) win.push(x[q]);
        const md = M.median(win), mad = M.median(win.map(v => Math.abs(v - md))) * 1.4826;
        if (Math.abs(x[k] - md) > 3 * Math.max(mad, 0.004)) { tk.w[(k * NL + i) * 3 + c] = md; stats.outliers++; } } }
    // One-Euro: f_c = f_min + β·|ẋ| ; chạy thuận rồi nghịch, lấy trung bình (không trễ pha)
    const fmin = o.minCutoff ?? 1.5, beta = o.beta ?? 0.4, dcut = 1.0, dt = 1 / tk.fps;
    const alpha = fc => { const r = 2 * Math.PI * fc * dt; return r / (r + 1); };
    const euro = x => { const y = new Float64Array(x.length); let px = x[0], dx = 0;
      for (let k = 0; k < x.length; k++) { const d = k ? (x[k] - x[k - 1]) / dt : 0; dx = dx + alpha(dcut) * (d - dx); const a = alpha(fmin + beta * Math.abs(dx)); px = k ? px + a * (x[k] - px) : x[k]; y[k] = px; } return y; };
    if (o.smooth !== false) for (let i = 0; i < NL; i++) for (let c = 0; c < 3; c++) { const x = Float64Array.from({ length: tk.n }, (_, k) => tk.w[(k * NL + i) * 3 + c]);
      const f = euro(x), b = euro(x.slice().reverse()).reverse(); for (let k = 0; k < tk.n; k++) tk.w[(k * NL + i) * 3 + c] = 0.5 * (f[k] + b[k]); }
    if (o.smooth !== false) for (let i = 0; i < NL; i++) for (let c = 0; c < 2; c++) { const x = Float64Array.from({ length: tk.n }, (_, k) => tk.img[(k * NL + i) * 2 + c]);
      const f = euro(x), b = euro(x.slice().reverse()).reverse(); for (let k = 0; k < tk.n; k++) tk.img[(k * NL + i) * 2 + c] = 0.5 * (f[k] + b[k]); }
    return stats;
  }
  /* Xuất / nhập điểm khớp dạng JSON (để chỉnh lại mà không phải chạy video lại) */
  const toJSON = tk => JSON.stringify({ format: 'bvh.html-landmarks', version: 1, fps: tk.fps, n: tk.n, aspect: tk.aspect, src: tk.src,
    w: Array.from(tk.w, v => +v.toFixed(5)), img: Array.from(tk.img, v => +v.toFixed(5)), vis: Array.from(tk.vis, v => +v.toFixed(3)), ok: Array.from(tk.ok) });
  const fromJSON = s => { const o = JSON.parse(s); if (o.format !== 'bvh.html-landmarks') throw new Error('Không phải file điểm khớp của bvh.html');
    const tk = newTake(o.n, o.fps, o.src || 'json'); tk.w.set(o.w); tk.img.set(o.img); tk.vis.set(o.vis); tk.ok.set(o.ok); tk.aspect = o.aspect || 16 / 9; return tk; };

  /* ---------------- chuyển động mẫu có đáp án ----------------
     Dựng trên khung xương chuẩn bằng FK, rồi suy ra 33 điểm như MediaPipe (gốc giữa hông) + nhiễu + mất điểm. */
  function synth(kind = 'walk', o = {}) {
    const fps = o.fps || 30, dur = o.dur || ({ walk: 2.0, jump: 2.0, wave: 2.4, kick: 2.0, squat: 2.4, turn: 3.0 }[kind] || 2), n = Math.round(dur * fps) + 1;
    const sc = SK.buildSkeleton('mixamo_plain', 1.78, false); const idx = {}; sc.nodes.forEach((nd, i) => idx[nd.canon] = i);
    const tk = newTake(n, fps, 'synth:' + kind); const truth = { joints: [], hips: [] }; const rng = mulberry(o.seed || 7);
    const gauss = () => { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const noise = o.noise ?? 0.006, depthNoise = o.depthNoise ?? 0.015;
    for (let k = 0; k < n; k++) {
      const t = k / fps, ph = (t / (kind === 'walk' ? 1.0 : dur)) % 1, w = 2 * Math.PI * ph;
      const R = {}; let hipOff = [0, 0, 0];
      const rx = (deg) => M.qaxis([1, 0, 0], deg * M.D2R), ry = deg => M.qaxis([0, 1, 0], deg * M.D2R), rz = deg => M.qaxis([0, 0, 1], deg * M.D2R);
      // tay buông (hạ 70° từ chữ T): tay trái (+X) xoay quanh +Z âm
      R.LeftArm = M.qmul(rz(-70), rx(0)); R.RightArm = rz(70); R.LeftForeArm = ry(-15); R.RightForeArm = ry(15);
      if (kind === 'walk') { const s = Math.sin(w);
        R.LeftUpLeg = rx(-25 * s); R.RightUpLeg = rx(25 * s); R.LeftLeg = rx(Math.max(0, 35 * Math.sin(w + 1.2))); R.RightLeg = rx(Math.max(0, 35 * Math.sin(w + 1.2 + Math.PI)));
        R.LeftArm = M.qmul(rx(20 * s), R.LeftArm); R.RightArm = M.qmul(rx(-20 * s), R.RightArm); R.Spine = ry(6 * s); R.Hips = ry(-5 * s);
        hipOff = [0, -0.02 + 0.02 * Math.cos(2 * w), 0]; }
      else if (kind === 'squat' || kind === 'jump') { const d = kind === 'squat' ? 0.5 - 0.5 * Math.cos(w) : Math.max(0, Math.sin(Math.min(1, t / 1.0) * Math.PI));
        R.LeftUpLeg = rx(-90 * d); R.RightUpLeg = rx(-90 * d); R.LeftLeg = rx(110 * d); R.RightLeg = rx(110 * d); R.LeftFoot = rx(-20 * d); R.RightFoot = rx(-20 * d); R.Spine = rx(25 * d);
        R.LeftArm = M.qmul(rx(-60 * d), R.LeftArm); R.RightArm = M.qmul(rx(-60 * d), R.RightArm);
        const drop = 0.42 * (1 - Math.cos(90 * d * M.D2R)) * 0.9; hipOff = [0, -drop, 0.05 * d];
        if (kind === 'jump' && t > 1.0 && t < 1.5) { const u = (t - 1.0) / 0.5; hipOff = [0, 0.35 * Math.sin(Math.PI * u), 0]; R.LeftUpLeg = rx(-10); R.RightUpLeg = rx(-10); R.LeftLeg = rx(15); R.RightLeg = rx(15); R.Spine = rx(0); R.LeftFoot = rx(20); R.RightFoot = rx(20); } }
      else if (kind === 'wave') { R.RightArm = M.qmul(rz(-60), rx(-10)); R.RightForeArm = M.qmul(ry(60 + 30 * Math.sin(w * 3)), rz(0)); R.Head = ry(10 * Math.sin(w)); R.Spine = rz(4 * Math.sin(w)); }
      else if (kind === 'kick') { const u = Math.max(0, Math.sin(Math.PI * Math.min(1, t / 1.2)));
        R.RightUpLeg = rx(-80 * u); R.RightLeg = rx(60 * (1 - u) * u * 4 > 60 ? 60 : 60 * (1 - u) * u * 4); R.Spine = rx(-15 * u); R.LeftArm = M.qmul(rx(-40 * u), R.LeftArm); R.RightArm = M.qmul(rx(40 * u), R.RightArm); }
      else if (kind === 'turn') { R.Hips = ry(360 * ph); }
      const ov = new Map(); for (const nm in R) ov.set(idx[nm], { r: Float32Array.from(R[nm]) });
      const an = { n: 1, fps, tracks: new Map(Array.from(ov, ([i, v]) => [i, v])) };
      const hipsT = M.add(sc.nodes[idx.Hips].t, hipOff); an.tracks.set(idx.Hips, Object.assign(an.tracks.get(idx.Hips) || {}, { t: Float32Array.from(hipsT) }));
      if (!an.tracks.get(idx.Hips).r) an.tracks.get(idx.Hips).r = Float32Array.from([0, 0, 0, 1]);
      const W = SK.worldAt(sc, an, 0); const p = nm => M.m4pos(W[idx[nm]]); const Rw = nm => M.m4rot3(W[idx[nm]]);
      truth.joints.push(sc.joints.map(j => M.m4pos(W[j]))); truth.hips.push(p('Hips'));
      const hd = Rw('Head'), hv = v => M.add(p('Head'), M.m3v(hd, v));
      const fl = s => { const F = Rw(s + 'Foot'); return [M.add(p(s + 'Foot'), M.m3v(F, [0, -0.07, -0.06])), p(s + 'Toe_End')]; };
      const hand = (s, sgn) => { const H = Rw(s + 'Hand'); return { idx: M.add(p(s + 'Hand'), M.m3v(H, [0.09 * sgn, 0, 0.03])), pinky: M.add(p(s + 'Hand'), M.m3v(H, [0.08 * sgn, 0, -0.03])), thumb: M.add(p(s + 'Hand'), M.m3v(H, [0.04 * sgn, -0.01, 0.05])) }; };
      const hL = hand('Left', 1), hR = hand('Right', -1), [heL, toL] = fl('Left'), [heR, toR] = fl('Right');
      const pts = new Array(NL);
      pts[0] = hv([0, 0.06, 0.11]); pts[1] = hv([0.015, 0.09, 0.095]); pts[2] = hv([0.03, 0.09, 0.09]); pts[3] = hv([0.045, 0.09, 0.08]);
      pts[4] = hv([-0.015, 0.09, 0.095]); pts[5] = hv([-0.03, 0.09, 0.09]); pts[6] = hv([-0.045, 0.09, 0.08]); pts[7] = hv([0.075, 0.08, 0.0]); pts[8] = hv([-0.075, 0.08, 0.0]);
      pts[9] = hv([0.025, 0.02, 0.095]); pts[10] = hv([-0.025, 0.02, 0.095]);
      pts[11] = p('LeftArm'); pts[12] = p('RightArm'); pts[13] = p('LeftForeArm'); pts[14] = p('RightForeArm'); pts[15] = p('LeftHand'); pts[16] = p('RightHand');
      pts[17] = hL.pinky; pts[18] = hR.pinky; pts[19] = hL.idx; pts[20] = hR.idx; pts[21] = hL.thumb; pts[22] = hR.thumb;
      pts[23] = p('LeftUpLeg'); pts[24] = p('RightUpLeg'); pts[25] = p('LeftLeg'); pts[26] = p('RightLeg'); pts[27] = p('LeftFoot'); pts[28] = p('RightFoot');
      pts[29] = heL; pts[30] = heR; pts[31] = toL; pts[32] = toR;
      const hm = M.mid(pts[23], pts[24]); const cam = [0, 1.0, 3.6], fpx = 1.2;
      for (let i = 0; i < NL; i++) { const q = M.sub(pts[i], hm);
        set(tk, k, i, [q[0] + gauss() * noise, q[1] + gauss() * noise, q[2] + gauss() * depthNoise]);
        const rel = M.sub(pts[i], cam); const x = 0.5 + fpx * (-rel[0]) / (-rel[2]) / tk.aspect * -1, y = 0.5 - fpx * rel[1] / (-rel[2]);
        tk.img[(k * NL + i) * 2] = x; tk.img[(k * NL + i) * 2 + 1] = y; tk.vis[k * NL + i] = 0.95; }
      // mất điểm ngẫu nhiên (như bị che) + vài frame nhiễu đột biến
      if (rng() < (o.dropRate ?? 0.03)) { const i = 13 + Math.floor(rng() * 4); tk.vis[k * NL + i] = 0.1; }
      if (rng() < (o.spikeRate ?? 0.02)) { const i = Math.floor(rng() * NL); const q = get(tk, k, i); set(tk, k, i, M.add(q, [0.2, 0.15, -0.1])); }
      tk.ok[k] = 1;
    }
    tk.truth = truth; tk.truthScene = sc;
    return tk;
  }
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  return { LM, NL, CONNECT, MIRROR, newTake, get, set, loadMP, runVideo, runCamera, mirror, clean, toJSON, fromJSON, synth, MP_VER };
})();
