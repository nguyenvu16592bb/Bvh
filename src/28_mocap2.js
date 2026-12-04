"use strict";
/* ===================================================================================
   28_mocap2.js — MOCAP VIDEO MỞ RỘNG (Đội C, v7): tay · mặt/đầu · chất lượng tracking ·
   cắt video · hàng loạt · hiệu chuẩn tỉ lệ · T/A-pose · khoá chân v2 · mocap → BVH ·
   khung xương đè lên video · động tác mẫu mới.
   Module MOCAP2 — logic thuần, KHÔNG chạm DOM (trừ batchVideos/recordLive cần tạo
   <video>, và các điểm nối có guard typeof). Không đổi hành vi mặc định của MOCAP cũ:
   mọi hàm chỉ chạy khi người dùng bật / gọi trực tiếp.

   DỮ LIỆU TRUNG GIAN CHUẨN (đội tích hợp / đội test dùng chung):
   · HandTake { n, fps, w: Float32Array(n·2·21·3) (toạ độ trang: X=x, Y=−y, Z=−z như
       MOCAP), img: Float32Array(n·2·21·2) (0..1), conf: Float32Array(n·2),
       present: Uint8Array(n·2), curl: Float32Array(n·2·5·3) (ngón Thumb,Index,Middle,
       Ring,Pinky × 3 đốt, 0 = duỗi, 1 = gập hết), spread: Float32Array(n·2),
       palm: Float32Array(n·2·3), dir: Float32Array(n·2·3) }
     Lấy 1 frame: handAt(ht, k, 'L'|'R') → { present, conf, curl:{Thumb:[..],…},
       spread, palm, dir, pts:[[x,y,z]×21], img:[[x,y]×21] }.
   · FaceTake { n, fps, euler: Float32Array(n·3) [pitch, yaw, roll] độ (không gian
       camera MediaPipe), jaw/blinkL/blinkR/smile: Float32Array(n) (blendshape 0..1),
       nose: Float32Array(n·2) (vị trí mũi trong ảnh 0..1), conf, present }.
   · Mọi clip xuất ra đều là anim/take chuẩn như SOLVE.solve trả về ({ name, fps, n,
       tracks: Map<j, {r: Float32Array, t?}> }) nên BVH.write / BVHEXPORT dùng được.
   =================================================================================== */
const MOCAP2 = (() => {
  const MP_VER = (typeof MOCAP !== 'undefined' && MOCAP.MP_VER) || '0.10.14';
  const VERSION = '7.0-c';
  const MODELS = {
    hand: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  };
  const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  /* chuỗi điểm MediaPipe Hands: [cổ tay, đốt1, đốt2, đốt3, đầu ngón] */
  const HAND_FINGERS = { Thumb: [0, 1, 2, 3, 4], Index: [0, 5, 6, 7, 8], Middle: [0, 9, 10, 11, 12], Ring: [0, 13, 14, 15, 16], Pinky: [0, 17, 18, 19, 20] };
  const HAND_CONNECT = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [0, 9], [9, 10], [10, 11], [11, 12],
    [0, 13], [13, 14], [14, 15], [15, 16], [0, 17], [17, 18], [18, 19], [19, 20], [5, 9], [9, 13], [13, 17]];
  const KINDS2 = ['idle', 'bow', 'punch', 'dance', 'sit', 'climb', 'meditate', 'run'];
  const KIND_LABEL = { idle: 'Idle (đứng thở)', bow: 'Cúi chào', punch: 'Đấm', dance: 'Nhảy múa', sit: 'Ngồi', climb: 'Leo', meditate: 'Ngồi thiền', run: 'Run (chạy)' };

  const clamp01 = v => Math.max(0, Math.min(1, v));
  const need = (g, name) => { if (typeof g === 'undefined') throw new Error('MOCAP2 cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const hasIKFK2 = () => (typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.IKFK2) || (typeof IKFK2 !== 'undefined' && IKFK2);
  const getIKFK2 = () => hasIKFK2() ? ((typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.IKFK2) || IKFK2) : null;
  const hasBVHEXPORT = () => (typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.BVHEXPORT) || (typeof BVHEXPORT !== 'undefined' && BVHEXPORT);
  const getBVHEXPORT = () => hasBVHEXPORT() ? ((typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.BVHEXPORT) || BVHEXPORT) : null;

  /* ================= 1 · TAY — MediaPipe Hands (21 điểm/bàn tay) ================= */
  /* góc gập tại khớp b: 180° (thẳng) → curl 0; ~30° (gập hết) → curl 1 */
  function jointCurl(a, b, c) {
    const u = M.sub(a, b), v = M.sub(c, b);
    if (M.len(u) < 1e-9 || M.len(v) < 1e-9) return 0;
    const ang = Math.acos(M.clamp(M.dot(M.norm(u), M.norm(v)), -1, 1)) * M.R2D;
    return clamp01((180 - ang) / 150);
  }
  /* pts21: [[x,y,z]×21] theo toạ độ trang (X=x, Y=−y, Z=−z); img21: [[x,y]×21] 0..1 */
  function handFrameFromPoints(pts21, img21) {
    const P = i => pts21[i];
    const curl = {};
    for (const f of FINGERS) { const ch = HAND_FINGERS[f];
      curl[f] = [jointCurl(P(ch[0]), P(ch[1]), P(ch[2])), jointCurl(P(ch[1]), P(ch[2]), P(ch[3])), jointCurl(P(ch[2]), P(ch[3]), P(ch[4]))]; }
    const wrist = P(0), idxM = P(5), pkyM = P(17), midM = P(9);
    const palm = M.norm(M.cross(M.sub(idxM, wrist), M.sub(pkyM, wrist)));
    const dir = M.norm(M.sub(midM, wrist));
    const spreadAng = Math.acos(M.clamp(M.dot(M.norm(M.sub(idxM, wrist)), M.norm(M.sub(pkyM, wrist))), -1, 1)) * M.R2D;
    return { curl, spread: clamp01((spreadAng - 12) / 45), palm, dir, pts: pts21, img: img21 || null };
  }
  const newHandTake = (n, fps) => ({ n, fps, w: new Float32Array(n * 2 * 21 * 3), img: new Float32Array(n * 2 * 21 * 2),
    conf: new Float32Array(n * 2), present: new Uint8Array(n * 2), curl: new Float32Array(n * 2 * 5 * 3),
    spread: new Float32Array(n * 2), palm: new Float32Array(n * 2 * 3), dir: new Float32Array(n * 2 * 3) });
  const sideIdx = s => (s === 'L' ? 0 : 1);
  /* ghi 1 bàn tay vào HandTake. lm: {world:[[x,y,z]×21], image:[[x,y]×21], score} */
  function storeHand(ht, k, side, lm) {
    const s = sideIdx(side), o = (k * 2 + s);
    if (!lm || !lm.world || !lm.world.length) { ht.present[o] = 0; ht.conf[o] = 0; return false; }
    const pts = lm.world.map(p => [p[0], -p[1], -p[2]]);
    const fr = handFrameFromPoints(pts, lm.image || null);
    for (let i = 0; i < 21; i++) { ht.w.set(pts[i], (o * 21 + i) * 3);
      if (lm.image && lm.image[i]) ht.img.set(lm.image[i], (o * 21 + i) * 2); }
    FINGERS.forEach((f, fi) => ht.curl.set(fr.curl[f], (o * 5 + fi) * 3));
    ht.spread[o] = fr.spread; ht.palm.set(fr.palm, o * 3); ht.dir.set(fr.dir, o * 3);
    ht.conf[o] = lm.score ?? 1; ht.present[o] = 1; return true;
  }
  function handAt(ht, k, side) {
    const s = sideIdx(side), o = (k * 2 + s);
    const curl = {}; FINGERS.forEach((f, fi) => { curl[f] = Array.from(ht.curl.subarray((o * 5 + fi) * 3, (o * 5 + fi) * 3 + 3)); });
    const pts = [], img = [];
    for (let i = 0; i < 21; i++) { pts.push(Array.from(ht.w.subarray((o * 21 + i) * 3, (o * 21 + i) * 3 + 3))); img.push(Array.from(ht.img.subarray((o * 21 + i) * 2, (o * 21 + i) * 2 + 2))); }
    return { present: !!ht.present[o], conf: ht.conf[o], curl, spread: ht.spread[o],
      palm: Array.from(ht.palm.subarray(o * 3, o * 3 + 3)), dir: Array.from(ht.dir.subarray(o * 3, o * 3 + 3)), pts, img };
  }
  /* độ gập trung bình 1 ngón (0..1) — đầu vào chuẩn cho IKFK2.setFingerCurl */
  const fingerCurlMean = fr => f => (fr.curl[f][0] + fr.curl[f][1] + fr.curl[f][2]) / 3;

  let handLandmarker = null, handKey = '';
  // Timestamp cho detectForVideo PHẢI tăng đơn điệu trong suốt vòng đời mỗi landmarker
  // (MediaPipe VIDEO mode từ chối timestamp quay lui — lỗi INVALID_ARGUMENT "Packet timestamp
  // mismatch"). Bộ đếm cục bộ `let ts = 1` mỗi lần gọi sẽ reset về 1 → lần chạy video thứ 2
  // (đoạn 2 của video dài, video tiếp theo trong hàng loạt, chạy lại video cũ) luôn lỗi.
  // Dùng 1 bộ đếm chung tăng nghiêm ngặt theo performance.now(): mọi lần gọi đều tiếp nối.
  let _tsLast = 0;
  const nextTs = () => { const now = performance.now(); _tsLast = Math.max(_tsLast + 1, now); return _tsLast; };
  async function loadHands(opts = {}, log = () => {}) {
    const key = (opts.delegate || 'GPU') + (opts.numHands || 2);
    if (handLandmarker && handKey === key) return handLandmarker;
    log('Tải MediaPipe tasks-vision ' + MP_VER + ' (HandLandmarker)…');
    const vision = await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/wasm`);
    try {
      handLandmarker = await vision.HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: MODELS.hand, delegate: opts.delegate || 'GPU' },
        runningMode: 'VIDEO', numHands: opts.numHands || 2, minHandDetectionConfidence: opts.minDetection ?? 0.5,
        minHandPresenceConfidence: opts.minPresence ?? 0.5, minTrackingConfidence: opts.minTracking ?? 0.5 });
    } catch (e) { if ((opts.delegate || 'GPU') === 'GPU') { log('Hands GPU lỗi, chuyển sang CPU: ' + e.message); return loadHands({ ...opts, delegate: 'CPU' }, log); } throw e; }
    handKey = key; return handLandmarker;
  }
  /* trích 2 tay ở 1 frame video (timestamp ms). Trả {L, R} dạng handFrameFromPoints + score */
  function detectHandsAt(video, tsMs) {
    if (!handLandmarker) throw new Error('Chưa tải HandLandmarker — gọi loadHands() trước');
    const res = handLandmarker.detectForVideo(video, tsMs);
    const out = { L: null, R: null };
    (res.handLandmarks || []).forEach((lm, i) => {
      const wlm = (res.handWorldLandmarks || [])[i] || lm;
      const label = (res.handedness || [])[i]?.[0]?.categoryName || '';
      const score = (res.handedness || [])[i]?.[0]?.score ?? 1;
      const side = label === 'Left' ? 'L' : label === 'Right' ? 'R' : null;
      const rec = { world: wlm.map(p => [p.x, p.y, p.z]), image: lm.map(p => [p.x, p.y]), score };
      if (side) { if (!out[side]) out[side] = rec; }
      else if (!out.L) out.L = rec; else if (!out.R) out.R = rec;
    });
    return out;
  }

  /* ================= 2 · MẶT/ĐẦU — FaceLandmarker (ma trận đầu + blendshape) ================= */
  /* ma trận 4×4 cột-major của MediaPipe → [pitch, yaw, roll] độ (không gian camera) */
  function headEulerFromMatrix(d) {
    // m3 hàng-major từ cột-major: m[r][c] = d[c*4+r]
    const m3 = [d[0], d[4], d[8], d[1], d[5], d[9], d[2], d[6], d[10]];
    const e = M.m3ToEuler(m3, 'YXZ'); // [yaw, pitch, roll]
    return [e[1], e[0], e[2]];
  }
  const blendValue = (cats, name) => { const c = (cats || []).find(x => x.categoryName === name); return c ? c.score : 0; };
  const newFaceTake = (n, fps) => ({ n, fps, euler: new Float32Array(n * 3), jaw: new Float32Array(n),
    blinkL: new Float32Array(n), blinkR: new Float32Array(n), smile: new Float32Array(n),
    nose: new Float32Array(n * 2), conf: new Float32Array(n), present: new Uint8Array(n) });
  function storeFace(ft, k, res) {
    const fm = res && res.facialTransformationMatrixes && res.facialTransformationMatrixes[0];
    const fl = res && res.faceLandmarks && res.faceLandmarks[0];
    if (!fm) { ft.present[k] = 0; ft.conf[k] = 0; return false; }
    ft.euler.set(headEulerFromMatrix(fm.data || fm), k * 3);
    const cats = (res.faceBlendshapes && res.faceBlendshapes[0] && res.faceBlendshapes[0].categories) || [];
    ft.jaw[k] = blendValue(cats, 'jawOpen');
    ft.blinkL[k] = blendValue(cats, 'eyeBlinkLeft'); ft.blinkR[k] = blendValue(cats, 'eyeBlinkRight');
    ft.smile[k] = Math.max(blendValue(cats, 'mouthSmileLeft'), blendValue(cats, 'mouthSmileRight'));
    if (fl && fl[1]) ft.nose.set([fl[1].x, fl[1].y], k * 2); // điểm 1 ≈ sống mũi
    ft.conf[k] = 1; ft.present[k] = 1; return true;
  }
  function faceAt(ft, k) {
    return { present: !!ft.present[k], conf: ft.conf[k], euler: Array.from(ft.euler.subarray(k * 3, k * 3 + 3)),
      jaw: ft.jaw[k], blinkL: ft.blinkL[k], blinkR: ft.blinkR[k], smile: ft.smile[k],
      nose: Array.from(ft.nose.subarray(k * 2, k * 2 + 2)) };
  }
  let faceLandmarker = null, faceKey = '';
  async function loadFace(opts = {}, log = () => {}) {
    const key = opts.delegate || 'GPU';
    if (faceLandmarker && faceKey === key) return faceLandmarker;
    log('Tải MediaPipe tasks-vision ' + MP_VER + ' (FaceLandmarker)…');
    const vision = await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/wasm`);
    try {
      faceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: MODELS.face, delegate: opts.delegate || 'GPU' },
        runningMode: 'VIDEO', numFaces: 1, minFaceDetectionConfidence: opts.minDetection ?? 0.5,
        minFacePresenceConfidence: opts.minPresence ?? 0.5, minTrackingConfidence: opts.minTracking ?? 0.5,
        outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
    } catch (e) { if ((opts.delegate || 'GPU') === 'GPU') { log('Face GPU lỗi, chuyển sang CPU: ' + e.message); return loadFace({ ...opts, delegate: 'CPU' }, log); } throw e; }
    faceKey = key; return faceLandmarker;
  }
  function detectFaceAt(video, tsMs) {
    if (!faceLandmarker) throw new Error('Chưa tải FaceLandmarker — gọi loadFace() trước');
    return faceLandmarker.detectForVideo(video, tsMs);
  }

  /* ================= chạy video: Pose + Tay + Mặt trong 1 lần tua ================= */
  function storePose(tk, k, res) { // bản sao logic MOCAP.storeResult (không được export)
    if (!res || !res.worldLandmarks || !res.worldLandmarks.length) return false;
    const wl = res.worldLandmarks[0], il = res.landmarks[0];
    for (let i = 0; i < 33; i++) { const a = wl[i], b = il[i];
      MOCAP.set(tk, k, i, [a.x, -a.y, -a.z]); tk.img[(k * 33 + i) * 2] = b.x; tk.img[(k * 33 + i) * 2 + 1] = b.y;
      tk.vis[k * 33 + i] = Math.min(a.visibility ?? b.visibility ?? 1, (a.presence ?? 1)); }
    tk.ok[k] = 1; return true;
  }
  /* opts: {fps, start, end, model, delegate, customModel, hands=true, face=true, numHands}
     Trả {take, hands: HandTake|null, face: FaceTake|null, stats:{poseOk, handFrames, faceFrames}} */
  async function runVideoFull(video, opts = {}, onFrame, log = () => {}, signal) {
    need(MOCAP, 'MOCAP'); need(M, 'M');
    const lm = await MOCAP.loadMP(opts.model || 'full', opts.delegate || 'GPU', log, opts.customModel);
    let hl = null, fl = null;
    if (opts.hands !== false) { try { hl = await loadHands(opts, log); } catch (e) { log('Không tải được HandLandmarker (chỉ chạy Pose): ' + e.message); } }
    if (opts.face !== false) { try { fl = await loadFace(opts, log); } catch (e) { log('Không tải được FaceLandmarker (chỉ chạy Pose): ' + e.message); } }
    const fps = opts.fps || 30, t0 = opts.start || 0, t1 = Math.min(opts.end || video.duration, video.duration);
    const n = Math.max(1, Math.floor((t1 - t0) * fps) + 1);
    const tk = MOCAP.newTake(n, fps, 'video+'); tk.aspect = video.videoWidth / video.videoHeight;
    const ht = hl ? newHandTake(n, fps) : null, ft = fl ? newFaceTake(n, fps) : null;
    const stats = { poseOk: 0, handFrames: 0, faceFrames: 0 };
    const seek = t => new Promise(r => { const h = () => { video.removeEventListener('seeked', h); r(); }; video.addEventListener('seeked', h); video.currentTime = t; });
    for (let k = 0; k < n; k++) {
      if (signal && signal.aborted) throw new Error('Đã dừng');
      await seek(t0 + k / fps);
      const res = lm.detectForVideo(video, nextTs());
      if (storePose(tk, k, res)) stats.poseOk++;
      if (hl) { try { const hd = detectHandsAt(video, nextTs());
          for (const s of ['L', 'R']) if (hd[s] && storeHand(ht, k, s, hd[s])) stats.handFrames++; } catch (e) { /* 1 frame lỗi tay không dừng cả video */ } }
      if (fl) { try { if (storeFace(ft, k, detectFaceAt(video, nextTs()))) stats.faceFrames++; } catch (e) {} }
      onFrame && onFrame(k, n, tk, ht, ft);
      if (k % 4 === 0) await new Promise(r => setTimeout(r, 0));
    }
    return { take: tk, hands: ht, face: ft, stats };
  }
  /* chỉ tay, hoặc chỉ mặt — dùng chung vòng tua, không chạy Pose */
  async function runVideoHands(video, opts = {}, onFrame, log = () => {}, signal) {
    await loadHands(opts, log);
    const fps = opts.fps || 30, t0 = opts.start || 0, t1 = Math.min(opts.end || video.duration, video.duration);
    const n = Math.max(1, Math.floor((t1 - t0) * fps) + 1), ht = newHandTake(n, fps);
    let found = 0;
    const seek = t => new Promise(r => { const h = () => { video.removeEventListener('seeked', h); r(); }; video.addEventListener('seeked', h); video.currentTime = t; });
    for (let k = 0; k < n; k++) { if (signal && signal.aborted) throw new Error('Đã dừng');
      await seek(t0 + k / fps); const hd = detectHandsAt(video, nextTs());
      for (const s of ['L', 'R']) if (hd[s] && storeHand(ht, k, s, hd[s])) found++;
      onFrame && onFrame(k, n, ht); if (k % 4 === 0) await new Promise(r => setTimeout(r, 0)); }
    return { hands: ht, found };
  }
  async function runVideoFace(video, opts = {}, onFrame, log = () => {}, signal) {
    await loadFace(opts, log);
    const fps = opts.fps || 30, t0 = opts.start || 0, t1 = Math.min(opts.end || video.duration, video.duration);
    const n = Math.max(1, Math.floor((t1 - t0) * fps) + 1), ft = newFaceTake(n, fps);
    let found = 0;
    const seek = t => new Promise(r => { const h = () => { video.removeEventListener('seeked', h); r(); }; video.addEventListener('seeked', h); video.currentTime = t; });
    for (let k = 0; k < n; k++) { if (signal && signal.aborted) throw new Error('Đã dừng');
      await seek(t0 + k / fps); if (storeFace(ft, k, detectFaceAt(video, nextTs()))) found++;
      onFrame && onFrame(k, n, ft); if (k % 4 === 0) await new Promise(r => setTimeout(r, 0)); }
    return { face: ft, found };
  }
  /* ghi live từ camera: rAF, gom frame vào take đã cấp phát trước; trả {take, hands, face, frames} */
  async function recordLive(video, opts = {}, onFrame, log = () => {}, signal) {
    need(MOCAP, 'MOCAP');
    const lm = await MOCAP.loadMP(opts.model || 'full', opts.delegate || 'GPU', log, opts.customModel);
    let hl = null, fl = null;
    if (opts.hands !== false) { try { hl = await loadHands(opts, log); } catch (e) { log('Live: không tải Hands: ' + e.message); } }
    if (opts.face !== false) { try { fl = await loadFace(opts, log); } catch (e) { log('Live: không tải Face: ' + e.message); } }
    const fps = opts.fps || 30, n = Math.max(1, Math.round((opts.seconds || 6) * fps));
    const tk = MOCAP.newTake(n, fps, 'live'); tk.aspect = video.videoWidth / video.videoHeight;
    const ht = hl ? newHandTake(n, fps) : null, ft = fl ? newFaceTake(n, fps) : null;
    const start = performance.now(); let k = 0;
    while (k < n) {
      if (signal && signal.aborted) break;
      await new Promise(r => requestAnimationFrame(r));
      const t = (performance.now() - start) / 1000, want = Math.floor(t * fps);
      if (want < k) continue;
      const res = lm.detectForVideo(video, nextTs());
      while (k <= want && k < n) {
        storePose(tk, k, res);
        if (hl) { try { const hd = detectHandsAt(video, nextTs()); for (const s of ['L', 'R']) if (hd[s]) storeHand(ht, k, s, hd[s]); } catch (e) {} }
        if (fl) { try { storeFace(ft, k, detectFaceAt(video, nextTs())); } catch (e) {} }
        k++;
      }
      onFrame && onFrame(k - 1, n, tk, ht, ft);
    }
    tk.n = k; if (ht) ht.n = k; if (ft) ft.n = k;
    return { take: tk, hands: ht, face: ft, frames: k };
  }

  /* ================= 3 · CHẤT LƯỢNG TRACKING ================= */
  const jointConfidence = (tk, k, i) => tk.vis[k * 33 + i];
  function weakJoints(tk, k, thr = 0.5) {
    const out = [];
    for (let i = 0; i < 33; i++) { const v = tk.vis[k * 33 + i]; if (v < thr) out.push({ i, vis: +v.toFixed(2) }); }
    return out;
  }
  /* màu theo độ tin cậy (dùng cho overlay): xanh lá → vàng → đỏ */
  const confColor = v => v >= 0.7 ? [0.3, 0.9, 0.5, 1] : v >= 0.4 ? [1, 0.8, 0.3, 1] : [1, 0.35, 0.3, 1];
  /* Nội suy đoạn mất theo VẬN TỐC (Hermite): giữ đà chuyển động thay vì đường thẳng phẳng.
     good(k,i): frame có điểm tốt. Trả {filled, gaps}. */
  function fillGapsVelocity(tk, o = {}) {
    const thr = o.visThr ?? 0.35, maxGap = o.maxGap ?? Math.round(tk.fps * 2);
    const stats = { filled: 0, gaps: 0 };
    for (let i = 0; i < 33; i++) {
      const good = k => tk.ok[k] && tk.vis[k * 33 + i] >= thr;
      let k = 0;
      while (k < tk.n) {
        if (good(k)) { k++; continue; }
        let e = k; while (e < tk.n && !good(e)) e++;
        const gap = e - k;
        if (gap <= maxGap && k > 0 && e < tk.n) {
          stats.gaps++;
          for (let q = k; q < e; q++) {
            const u = (q - k + 1) / (gap + 1); // 0 tại frame tốt trước (k−1), 1 tại frame tốt sau (e)
            for (let c = 0; c < 3; c++) {
              const p0 = tk.w[(k - 1) * 33 * 3 + i * 3 + c], p1 = tk.w[e * 33 * 3 + i * 3 + c];
              // vận tốc đầu/cuối (hiệu hữu hạn, kẹp để không bắn quá xa)
              const v0 = k >= 2 ? (p0 - tk.w[(k - 2) * 33 * 3 + i * 3 + c]) : 0;
              const v1 = e + 1 < tk.n ? (tk.w[(e + 1) * 33 * 3 + i * 3 + c] - p1) : 0;
              const m0 = M.clamp(v0 * (gap + 1), -(p1 - p0) * 2 - 0.05, (p1 - p0) * 2 + 0.05);
              const m1 = M.clamp(v1 * (gap + 1), -(p1 - p0) * 2 - 0.05, (p1 - p0) * 2 + 0.05);
              const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u, h01 = -2 * u ** 3 + 3 * u ** 2, h11 = u ** 3 - u ** 2;
              tk.w[(q * 33 + i) * 3 + c] = h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
            }
            for (let c = 0; c < 2; c++) { const a = tk.img[((k - 1) * 33 + i) * 2 + c], b = tk.img[(e * 33 + i) * 2 + c]; tk.img[(q * 33 + i) * 2 + c] = a + (b - a) * u; }
            stats.filled++;
          }
        } else { // đoạn mất quá dài / ở đầu-cuối: giữ frame gần nhất
          for (let q = k; q < e; q++) { const src = k > 0 ? k - 1 : e;
            for (let c = 0; c < 3; c++) tk.w[(q * 33 + i) * 3 + c] = tk.w[(src * 33 + i) * 3 + c]; stats.filled++; }
        }
        k = e;
      }
    }
    return stats;
  }
  /* One-Euro độc lập (thuận + nghịch, không trễ pha) — dùng cho take bất kỳ */
  function oneEuroFilter(tk, o = {}) {
    const fmin = o.minCutoff ?? 1.5, beta = o.beta ?? 0.4, dcut = o.dcut ?? 1.0, dt = 1 / tk.fps;
    const alpha = fc => { const r = 2 * Math.PI * fc * dt; return r / (r + 1); };
    const euro = x => { const y = new Float64Array(x.length); let px = x[0], dx = 0;
      for (let k = 0; k < x.length; k++) { const d = k ? (x[k] - x[k - 1]) / dt : 0; dx = dx + alpha(dcut) * (d - dx); const a = alpha(fmin + beta * Math.abs(dx)); px = k ? px + a * (x[k] - px) : x[k]; y[k] = px; } return y; };
    for (let i = 0; i < 33; i++) for (let c = 0; c < 3; c++) { const x = Float64Array.from({ length: tk.n }, (_, k) => tk.w[(k * 33 + i) * 3 + c]);
      const f = euro(x), b = euro(x.slice().reverse()).reverse(); for (let k = 0; k < tk.n; k++) tk.w[(k * 33 + i) * 3 + c] = 0.5 * (f[k] + b[k]); }
    return { method: 'euro', minCutoff: fmin, beta };
  }
  /* Kalman vận tốc không đổi, mỗi toạ độ độc lập (thuận + nghịch, lấy trung bình) */
  function kalmanFilter(tk, o = {}) {
    const q = o.q ?? 0.001, r = o.r ?? 0.01, dt = 1 / tk.fps;
    const run = x => { const y = new Float64Array(x.length); let px = x[0], pv = 0, P = [[1, 0], [0, 1]];
      for (let k = 0; k < x.length; k++) {
        const pxp = px + pv * dt, pvp = pv;
        const Pp = [[P[0][0] + 2 * dt * P[0][1] + dt * dt * P[1][1] + q, P[0][1] + dt * P[1][1]], [P[0][1] + dt * P[1][1], P[1][1] + q]];
        const S = Pp[0][0] + r, K0 = Pp[0][0] / S, K1 = Pp[1][0] / S, res = x[k] - pxp;
        px = pxp + K0 * res; pv = pvp + K1 * res;
        P = [[(1 - K0) * Pp[0][0], (1 - K0) * Pp[0][1]], [-K1 * Pp[0][0] + Pp[1][0], -K1 * Pp[0][1] + Pp[1][1]]];
        y[k] = px; }
      return y; };
    for (let i = 0; i < 33; i++) for (let c = 0; c < 3; c++) { const x = Float64Array.from({ length: tk.n }, (_, k) => tk.w[(k * 33 + i) * 3 + c]);
      const f = run(x), b = run(x.slice().reverse()).reverse(); for (let k = 0; k < tk.n; k++) tk.w[(k * 33 + i) * 3 + c] = 0.5 * (f[k] + b[k]); }
    return { method: 'kalman', q, r };
  }
  /* Loại điểm nhảy bất thường: |x − trung vị ±h| > thr (m) → thay bằng nội suy 2 bên */
  function despike(tk, o = {}) {
    const thr = o.jumpThr ?? 0.12, h = o.win ?? 2, stats = { removed: 0 };
    for (let i = 0; i < 33; i++) for (let c = 0; c < 3; c++) {
      const x = Float64Array.from({ length: tk.n }, (_, k) => tk.w[(k * 33 + i) * 3 + c]);
      for (let k = 0; k < tk.n; k++) { const win = [];
        for (let q = Math.max(0, k - h); q <= Math.min(tk.n - 1, k + h); q++) if (q !== k) win.push(x[q]);
        const md = M.median(win);
        if (Math.abs(x[k] - md) > thr) { const a = k > 0 ? x[k - 1] : md, b = k + 1 < tk.n ? x[k + 1] : md;
          tk.w[(k * 33 + i) * 3 + c] = 0.5 * (a + b); stats.removed++; } } }
    return stats;
  }
  /* bộ chọn làm mượt: 'legacy' (MOCAP.clean) | 'euro' | 'kalman' | 'none' */
  function smooth(tk, method = 'legacy', o = {}) {
    if (method === 'euro') return oneEuroFilter(tk, o);
    if (method === 'kalman') return kalmanFilter(tk, o);
    if (method === 'none') return { method: 'none' };
    return { method: 'legacy', ...(typeof MOCAP !== 'undefined' ? MOCAP.clean(tk, o) : {}) };
  }
  /* đo độ rung còn lại (gia tốc bậc 2 trung bình, m/frame²) — dùng để so sánh bộ lọc */
  function jitter(tk) {
    let s = 0, n = 0;
    for (let i = 0; i < 33; i++) for (let c = 0; c < 3; c++) for (let k = 1; k < tk.n - 1; k++) {
      const a = tk.w[((k + 1) * 33 + i) * 3 + c] - 2 * tk.w[(k * 33 + i) * 3 + c] + tk.w[((k - 1) * 33 + i) * 3 + c];
      s += Math.abs(a); n++; }
    return n ? s / n : 0;
  }

  /* ================= 4 · VIDEO: cắt · tốc độ · bước frame · hàng loạt ================= */
  function trimTake(tk, f0, f1) {
    need(MOCAP, 'MOCAP');
    f0 = M.clamp(Math.round(f0), 0, tk.n - 1); f1 = M.clamp(Math.round(f1), f0, tk.n - 1);
    const n = f1 - f0 + 1, out = MOCAP.newTake(n, tk.fps, tk.src + '[trim]');
    out.w.set(tk.w.subarray(f0 * 33 * 3, (f1 + 1) * 33 * 3)); out.img.set(tk.img.subarray(f0 * 33 * 2, (f1 + 1) * 33 * 2));
    out.vis.set(tk.vis.subarray(f0 * 33, (f1 + 1) * 33)); out.ok.set(tk.ok.subarray(f0, f1 + 1)); out.aspect = tk.aspect;
    if (tk.truth) out.truth = { joints: tk.truth.joints.slice(f0, f1 + 1), hips: tk.truth.hips.slice(f0, f1 + 1) };
    return out;
  }
  const trimByTime = (tk, t0, t1) => trimTake(tk, Math.floor(t0 * tk.fps), Math.ceil(t1 * tk.fps) - 1);
  /* cắt HandTake / FaceTake theo cùng khoảng frame (đồng bộ timeline với Pose) */
  function trimHandTake(ht, f0, f1) {
    if (!ht) return null;
    f0 = M.clamp(Math.round(f0), 0, ht.n - 1); f1 = M.clamp(Math.round(f1), f0, ht.n - 1);
    const n = f1 - f0 + 1, out = newHandTake(n, ht.fps);
    out.w.set(ht.w.subarray(f0 * 2 * 21 * 3, (f1 + 1) * 2 * 21 * 3)); out.img.set(ht.img.subarray(f0 * 2 * 21 * 2, (f1 + 1) * 2 * 21 * 2));
    out.conf.set(ht.conf.subarray(f0 * 2, (f1 + 1) * 2)); out.present.set(ht.present.subarray(f0, f1 + 1));
    out.curl.set(ht.curl.subarray(f0 * 2 * 5 * 3, (f1 + 1) * 2 * 5 * 3)); out.spread.set(ht.spread.subarray(f0 * 2, (f1 + 1) * 2));
    out.palm.set(ht.palm.subarray(f0 * 2 * 3, (f1 + 1) * 2 * 3)); out.dir.set(ht.dir.subarray(f0 * 2 * 3, (f1 + 1) * 2 * 3));
    return out;
  }
  function trimFaceTake(ft, f0, f1) {
    if (!ft) return null;
    f0 = M.clamp(Math.round(f0), 0, ft.n - 1); f1 = M.clamp(Math.round(f1), f0, ft.n - 1);
    const n = f1 - f0 + 1, out = newFaceTake(n, ft.fps);
    out.euler.set(ft.euler.subarray(f0 * 3, (f1 + 1) * 3));
    for (const key of ['jaw', 'blinkL', 'blinkR', 'smile', 'conf']) out[key].set(ft[key].subarray(f0, f1 + 1));
    out.nose.set(ft.nose.subarray(f0 * 2, (f1 + 1) * 2)); out.present.set(ft.present.subarray(f0, f1 + 1));
    return out;
  }
  /* đổi fps của take: factor > 1 = nhanh hơn (ít frame hơn). Dùng SOLVE.resample. */
  function changeSpeed(tk, factor) {
    need(SOLVE, 'SOLVE');
    return SOLVE.resample(tk, tk.fps * M.clamp(factor, 0.25, 2));
  }
  /* nội suy tuyến tính 1 mảng phẳng n0×ch → n1×ch */
  function resampleFlat(src, n0, n1, ch) {
    const out = new Float32Array(n1 * ch);
    for (let k = 0; k < n1; k++) { const t = k * (n0 - 1) / Math.max(1, n1 - 1), i = Math.min(Math.floor(t), n0 - 1), j = Math.min(i + 1, n0 - 1), u = t - i;
      for (let c = 0; c < ch; c++) out[k * ch + c] = src[i * ch + c] * (1 - u) + src[j * ch + c] * u; }
    return out;
  }
  /* resample HandTake / FaceTake về fps đích (đồng bộ timeline với clip đã giải) */
  function resampleHandTake(ht, fps) {
    if (!ht || ht.fps === fps) return ht;
    const n1 = Math.max(2, Math.round((ht.n - 1) * fps / ht.fps) + 1), out = newHandTake(n1, fps);
    out.w = resampleFlat(ht.w, ht.n, n1, 2 * 21 * 3); out.img = resampleFlat(ht.img, ht.n, n1, 2 * 21 * 2);
    out.conf = resampleFlat(ht.conf, ht.n, n1, 2); out.curl = resampleFlat(ht.curl, ht.n, n1, 2 * 5 * 3);
    out.spread = resampleFlat(ht.spread, ht.n, n1, 2); out.palm = resampleFlat(ht.palm, ht.n, n1, 2 * 3); out.dir = resampleFlat(ht.dir, ht.n, n1, 2 * 3);
    for (let k = 0; k < n1; k++) { const s = Math.round(k * (ht.n - 1) / Math.max(1, n1 - 1)); out.present[k * 2] = ht.present[s * 2]; out.present[k * 2 + 1] = ht.present[s * 2 + 1]; }
    return out;
  }
  function resampleFaceTake(ft, fps) {
    if (!ft || ft.fps === fps) return ft;
    const n1 = Math.max(2, Math.round((ft.n - 1) * fps / ft.fps) + 1), out = newFaceTake(n1, fps);
    out.euler = resampleFlat(ft.euler, ft.n, n1, 3); out.nose = resampleFlat(ft.nose, ft.n, n1, 2);
    for (const key of ['jaw', 'blinkL', 'blinkR', 'smile', 'conf']) out[key] = resampleFlat(ft[key], ft.n, n1, 1);
    for (let k = 0; k < n1; k++) { const s = Math.round(k * (ft.n - 1) / Math.max(1, n1 - 1)); out.present[k] = ft.present[s]; }
    return out;
  }
  /* bước 1 frame: kẹp frame hiện tại vào [0, n-1] */
  const stepFrame = (k, d, n) => M.clamp(Math.round(k) + d, 0, n - 1);
  /* hàng loạt: chạy tuần tự từng file video → mỗi file 1 take (+ tay/mặt). files: File[] */
  async function batchVideos(files, opts = {}, onProgress, log = () => {}) {
    if (typeof document === 'undefined') throw new Error('batchVideos cần DOM (tạo thẻ <video>)');
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
        v.src = URL.createObjectURL(f);
        await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('Không đọc được video ' + f.name)); });
        const r = await runVideoFull(v, opts, (k, n) => onProgress && onProgress({ file: i, files: files.length, name: f.name, k, n }), log);
        URL.revokeObjectURL(v.src);
        out.push({ name: f.name, ok: true, ...r });
        log(`Hàng loạt ${i + 1}/${files.length}: ${f.name} — ${r.take.n} frame, tay ${r.stats.handFrames} frame·tay, mặt ${r.stats.faceFrames} frame`);
      } catch (e) { out.push({ name: f.name, ok: false, error: e.message }); log(`Hàng loạt ${f.name} LỖI: ${e.message}`); }
      onProgress && onProgress({ file: i + 1, files: files.length, name: f.name, done: true });
    }
    return out;
  }

  /* ================= 5 · RETARGET NÂNG CAO ================= */
  /* đo người trong video (toạ độ world của MediaPipe = mét): trung vị qua các frame tốt */
  function calibrate(tk, o = {}) {
    const L = MOCAP.LM;
    const med = arr => M.median(arr);
    const take = (fn) => { const v = []; for (let k = 0; k < tk.n; k++) if (tk.ok[k]) { const x = fn(k); if (Number.isFinite(x)) v.push(x); } return v.length ? med(v) : 0; };
    const shoulderW = take(k => M.dist(MOCAP.get(tk, k, L.shL), MOCAP.get(tk, k, L.shR)));
    const hipW = take(k => M.dist(MOCAP.get(tk, k, L.hipL), MOCAP.get(tk, k, L.hipR)));
    const torso = take(k => M.dist(M.mid(MOCAP.get(tk, k, L.shL), MOCAP.get(tk, k, L.shR)), M.mid(MOCAP.get(tk, k, L.hipL), MOCAP.get(tk, k, L.hipR))));
    const legL = take(k => (M.dist(MOCAP.get(tk, k, L.hipL), MOCAP.get(tk, k, L.anL)) + M.dist(MOCAP.get(tk, k, L.hipR), MOCAP.get(tk, k, L.anR))) / 2);
    const armL = take(k => (M.dist(MOCAP.get(tk, k, L.shL), MOCAP.get(tk, k, L.wrL)) + M.dist(MOCAP.get(tk, k, L.shR), MOCAP.get(tk, k, L.wrR))) / 2);
    const headLen = take(k => M.dist(M.mid(MOCAP.get(tk, k, L.shL), MOCAP.get(tk, k, L.shR)), MOCAP.get(tk, k, L.nose))) * 1.15;
    const heightM = torso + legL + headLen;
    const rigH = o.rigH || (o.sc ? SK.height(o.sc).h : null);
    return { heightM: +heightM.toFixed(3), torso: +torso.toFixed(3), leg: +legL.toFixed(3), arm: +armL.toFixed(3),
      head: +headLen.toFixed(3), shoulderW: +shoulderW.toFixed(3), hipW: +hipW.toFixed(3),
      ratios: { torso: +(torso / heightM).toFixed(3), leg: +(legL / heightM).toFixed(3), arm: +(armL / heightM).toFixed(3) },
      scaleToRig: rigH ? +(rigH / heightM).toFixed(4) : null, rigH: rigH ? +rigH.toFixed(3) : null, framesUsed: tk.ok.reduce((s, v) => s + v, 0) };
  }
  /* yaw để người nhìn +Z tại frame k (cùng công thức SOLVE.solve faceFront) */
  function restYaw(tk, k = 0) {
    const L = MOCAP.LM, lat = M.sub(MOCAP.get(tk, k, L.hipL), MOCAP.get(tk, k, L.hipR));
    const fwd = M.cross([lat[0], 0, lat[2]], [0, 1, 0]);
    return Math.atan2(fwd[0], fwd[2]);
  }
  /* tự phát hiện tư thế nghỉ: frame ít cử động nhất + tay buông thấp nhất (quét toàn take) */
  function detectRestPose(tk, o = {}) {
    const L = MOCAP.LM;
    const speed = k => { let s = 0; for (let i = 0; i < 33; i++) { const a = MOCAP.get(tk, Math.max(0, k - 1), i), b = MOCAP.get(tk, Math.min(tk.n - 1, k + 1), i); s += M.dist(a, b); } return s; };
    const armAngle = k => { // góc tay so với phương thẳng đứng xuống (0° = buông thõng)
      const down = [0, -1, 0]; let s = 0;
      for (const [sh, wr] of [[L.shL, L.wrL], [L.shR, L.wrR]]) { const d = M.norm(M.sub(MOCAP.get(tk, k, wr), MOCAP.get(tk, k, sh)));
        s += Math.acos(M.clamp(M.dot(d, down), -1, 1)) * M.R2D; }
      return s / 2; };
    let best = 0, bs = Infinity;
    for (let k = 0; k < tk.n; k++) { if (!tk.ok[k]) continue; const s = speed(k) + armAngle(k) * 0.002; if (s < bs) { bs = s; best = k; } }
    const ang = armAngle(best);
    const kind = ang < 20 ? 'rest' : ang < 55 ? 'A' : ang < 100 ? 'T' : 'rest';
    return { frame: best, time: +(best / tk.fps).toFixed(2), kind, armAngleDeg: +ang.toFixed(1), yaw: +restYaw(tk, best).toFixed(3) };
  }
  /* pha lăn bàn chân trong 1 đoạn chạm đất [k0,k1]: 0 = gót chạm → 1 = nhón mũi */
  const footRollPhase = (k, k0, k1) => M.clamp((k - k0) / Math.max(1, k1 - k0), 0, 1);
  /* khoá chân v2: lăn gót→mũi trong đoạn chạm đất (xoay cổ chân + ngón chân theo pha).
     Dùng POSE trực tiếp; nếu IKFK2 có sẵn thì phần ngón chân gọi IKFK2.toeFlex (guard).
     sol: kết quả SOLVE.solve (cần sol.contact). Trả {applied, frames, usedIKFK2, missing}. */
  function footLockV2(sc, anim, sol, o = {}) {
    need(POSE, 'POSE');
    const R = SK.roles(sc);
    if (!sol || !sol.contact) throw new Error('footLockV2 cần sol của SOLVE.solve (sol.contact)');
    const ikfk = getIKFK2();
    const heelPitch = o.heelPitch ?? -12, toePitch = o.toePitch ?? 28, toeMax = o.toeMax ?? 30, toeAt = o.toeAt ?? 0.7;
    const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F));
    let applied = 0, frames = 0; const missing = [];
    for (const s of ['L', 'R']) {
      const foot = R['foot_' + s], toe = R['toe_' + s];
      if (foot == null) { missing.push('bàn chân ' + s); continue; }
      const C = sol.contact[s]; let k = 0;
      while (k < anim.n) {
        if (!C[k]) { k++; continue; }
        let e = k; while (e + 1 < anim.n && C[e + 1]) e++;
        for (let q = k; q <= e; q++) {
          const ph = footRollPhase(q, k, e);
          const pitch = heelPitch + (toePitch - heelPitch) * M.smooth01(ph);
          const p = POSE.sample(sc, anim, q);
          POSE.rotateWorld(p, foot, lat, pitch * M.D2R);
          if (ph > toeAt && toe != null) {
            const td = (ph - toeAt) / (1 - toeAt) * toeMax;
            if (ikfk && ikfk.toeFlex) { try { ikfk.toeFlex(p, s, td); } catch (err) { POSE.rotateWorld(p, toe, lat, td * M.D2R); } }
            else POSE.rotateWorld(p, toe, lat, td * M.D2R);
          }
          POSE.writeFrame(anim, q, p, [foot, ...(toe != null ? [toe] : [])]);
          applied++;
        }
        frames += e - k + 1; k = e + 1;
      }
    }
    return { applied, frames, usedIKFK2: !!ikfk, missing };
  }
  /* áp dữ liệu tay lên clip: gập ngón qua IKFK2.setFingerCurl (nếu có), không thì chỉ
     xoay hướng bàn tay theo dir đo được. rig Mixamo không có xương ngón → fingersApplied=0,
     chỉ lưu hướng bàn tay (handOriented). Trả {frames, fingersApplied, handOriented, usedIKFK2, missing}. */
  function applyHandsToClip(sc, anim, hands, o = {}) {
    need(POSE, 'POSE');
    if (!hands) return { frames: 0, fingersApplied: 0, handOriented: 0, usedIKFK2: false, missing: ['không có dữ liệu tay'] };
    const R = SK.roles(sc), ikfk = getIKFK2();
    let frames = 0, fingersApplied = 0, handOriented = 0; const missing = [];
    const n = Math.min(anim.n, hands.n);
    for (let k = 0; k < n; k++) {
      const p = POSE.sample(sc, anim, k); let touched = false;
      for (const s of ['L', 'R']) {
        const fr = handAt(hands, k, s), hand = R['hand_' + s];
        if (!fr.present || hand == null) continue;
        if (ikfk && ikfk.setFingerCurl) {
          for (const f of FINGERS) {
            const r = ikfk.setFingerCurl(p, s, f, fingerCurlMean(fr)(f), { spread: fr.spread });
            if (r && r.joints && r.joints.length) fingersApplied += r.joints.length;
            else if (r && r.missing && r.missing.length && k === 0) missing.push(...r.missing);
          }
          touched = true;
        } else {
          // không có IKFK2: chỉ xoay bàn tay để hướng dir đo được (không gập đốt ngón)
          const W = POSE.world(p), cur = M.norm(M.sub(M.m4pos(W[hand]), M.m4pos(W[R['lowerarm_' + s]] || W[hand])));
          const q = M.qbetween(cur, fr.dir);
          if (M.len(M.sub(fr.dir, cur)) > 1e-3) { POSE.rotateWorld(p, hand, [q[0], q[1], q[2]], 2 * Math.acos(M.clamp(q[3], -1, 1))); handOriented++; touched = true; }
        }
      }
      if (touched) { POSE.writeFrame(anim, k, p); frames++; }
    }
    return { frames, fingersApplied, handOriented, usedIKFK2: !!ikfk, missing: [...new Set(missing)] };
  }
  /* áp hướng đầu lên clip: euler [pitch, yaw, roll] độ → cổ/đầu (kẹp giới hạn cổ).
     jawOpen/blink chỉ ghi lại trong FaceTake (rig Mixamo không có xương hàm/mí để áp). */
  function applyHeadToClip(sc, anim, face, o = {}) {
    need(POSE, 'POSE');
    if (!face) return { frames: 0, usedIKFK2: false, missing: ['không có dữ liệu mặt'] };
    const R = SK.roles(sc), ikfk = getIKFK2();
    const lim = o.limits || { pitch: [-35, 35], yaw: [-60, 60], roll: [-30, 30] };
    const flipYaw = o.flipYaw ? -1 : 1;
    let frames = 0; const missing = [];
    if (R.head == null) missing.push('đầu (head)');
    const n = Math.min(anim.n, face.n);
    for (let k = 0; k < n; k++) {
      const f = faceAt(face, k);
      if (!f.present || R.head == null) continue;
      const pitch = M.clamp(f.euler[0], lim.pitch[0], lim.pitch[1]);
      const yaw = M.clamp(f.euler[1] * flipYaw, lim.yaw[0], lim.yaw[1]);
      const roll = M.clamp(f.euler[2], lim.roll[0], lim.roll[1]);
      const p = POSE.sample(sc, anim, k);
      if (ikfk && ikfk.neckBend) { try { ikfk.neckBend(p, { bend: pitch, side: roll, twist: yaw }); } catch (e) { /* rơi xuống POSE */ } }
      else {
        const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F));
        for (const j of [R.neck, R.head].filter(j => j != null)) {
          if (yaw) POSE.rotateWorld(p, j, [0, 1, 0], yaw * 0.5 * M.D2R);
          if (roll) POSE.rotateWorld(p, j, F, roll * 0.5 * M.D2R);
          if (pitch) POSE.rotateWorld(p, j, lat, pitch * 0.5 * M.D2R);
        }
      }
      POSE.writeFrame(anim, k, p, [R.neck, R.head].filter(j => j != null));
      frames++;
    }
    return { frames, usedIKFK2: !!ikfk, missing, note: 'jawOpen/blink chỉ lưu trong FaceTake (rig không có xương hàm/mí)' };
  }
  /* Mocap → BVH: dùng BVHEXPORT.exportOne nếu Đội A đã có (guard), chưa có thì BVH.write */
  function mocapToBVH(sc, anim, o = {}) {
    need(BVH, 'BVH');
    const bx = getBVHEXPORT();
    if (bx && bx.exportOne) {
      try { const r = bx.exportOne(sc, anim, o);
        return { text: r.text, via: 'bvhexport', meta: r.meta, verify: r.verify || null }; } catch (e) { /* rơi xuống BVH.write */ }
    }
    const scale = o.scale ?? 100;
    return { text: BVH.write(sc, anim, { scale, nameOf: o.nameOf }), via: 'bvh.write', meta: { scale, frames: anim.n, fps: anim.fps } };
  }

  /* ================= 6 · XEM TRỰC TIẾP: dữ liệu overlay ================= */
  /* tay 3D trong hệ rig (đặt quanh hông như tick() ở 12_ui): place={hip:[x,y,z], scale, yaw} */
  function overlayHands3D(hands, k, place) {
    const out = { points: [], lines: [] };
    if (!hands || k < 0 || k >= hands.n || !place) return out;
    const Ry = M.axisAngle([0, 1, 0], -(place.yaw || 0));
    const P = (s, i) => { const fr = handAt(hands, k, s); if (!fr.present) return null;
      return M.add(place.hip, M.scl(M.m3v(Ry, fr.pts[i]), place.scale || 1)); };
    for (const s of ['L', 'R']) {
      const fr = handAt(hands, k, s); if (!fr.present) continue;
      for (let i = 0; i < 21; i++) { const p = P(s, i); const c = confColor(fr.conf); out.points.push([...p, ...c]); }
      for (const [a, b] of HAND_CONNECT) { const pa = P(s, a), pb = P(s, b); if (pa && pb) out.lines.push([[...pa, 0.4, 0.9, 1, 0.9], [...pb, 0.4, 0.9, 1, 0.9]]); }
    }
    return out;
  }
  /* tay 2D trên video: toạ độ ảnh 0..1 + confidence từng bàn tay */
  function overlayHands2D(hands, k) {
    const out = { points: [], lines: [] };
    if (!hands || k < 0 || k >= hands.n) return out;
    for (const s of ['L', 'R']) { const fr = handAt(hands, k, s); if (!fr.present) continue;
      for (let i = 0; i < 21; i++) out.points.push({ x: fr.img[i][0], y: fr.img[i][1], conf: fr.conf });
      for (const [a, b] of HAND_CONNECT) out.lines.push([{ x: fr.img[a][0], y: fr.img[a][1] }, { x: fr.img[b][0], y: fr.img[b][1] }]); }
    return out;
  }
  /* mũi tên hướng đầu trên video: từ vị trí mũi, dx/dy theo yaw/pitch */
  function headArrow(face, k) {
    if (!face || k < 0 || k >= face.n) return null;
    const f = faceAt(face, k); if (!f.present) return null;
    return { x: f.nose[0], y: f.nose[1], dx: -Math.sin(f.euler[1] * M.D2R) * 0.12, dy: -Math.sin(f.euler[0] * M.D2R) * 0.12,
      yaw: +f.euler[1].toFixed(1), pitch: +f.euler[0].toFixed(1), jaw: +f.jaw.toFixed(2), blinkL: +f.blinkL.toFixed(2), blinkR: +f.blinkR.toFixed(2) };
  }

  /* ================= 6b · ĐỘNG TÁC MẪU MỚI (cùng cấu trúc tk của MOCAP.synth) ================= */
  function synth2(kind = 'bow', o = {}) {
    need(MOCAP, 'MOCAP'); need(SK, 'SK');
    if (!KINDS2.includes(kind)) throw new Error('Mẫu mới không có: ' + kind + ' (có: ' + KINDS2.join(', ') + ')');
    const fps = o.fps || 30, dur = o.dur || ({ idle: 3.0, bow: 2.4, punch: 2.0, dance: 3.2, sit: 2.4, climb: 3.0, meditate: 3.0, run: 1.8 }[kind] || 2.4);
    const n = Math.round(dur * fps) + 1;
    const sc = SK.buildSkeleton('mixamo_plain', 1.78, false); const idx = {}; sc.nodes.forEach((nd, i) => idx[nd.canon] = i);
    const tk = MOCAP.newTake(n, fps, 'synth2:' + kind); const truth = { joints: [], hips: [] };
    const rng = mulberry(o.seed || 7);
    const gauss = () => { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const noise = o.noise ?? 0.006, depthNoise = o.depthNoise ?? 0.015;
    const rx = d => M.qaxis([1, 0, 0], d * M.D2R), ry = d => M.qaxis([0, 1, 0], d * M.D2R), rz = d => M.qaxis([0, 0, 1], d * M.D2R);
    for (let k = 0; k < n; k++) {
      const t = k / fps, ph = (t / dur) % 1, w = 2 * Math.PI * ph;
      const R = {}; let hipOff = [0, 0, 0];
      R.LeftArm = M.qmul(rz(-70), rx(0)); R.RightArm = rz(70); R.LeftForeArm = ry(-15); R.RightForeArm = ry(15);
      const env = Math.sin(Math.PI * Math.min(1, ph * 1.15)); // lên rồi xuống (0→1→0)
      const br = Math.sin(2 * Math.PI * 0.3 * t); // nhịp thở ~0.3 Hz
      if (kind === 'idle') { // đứng thở: ngực nhấp nhẹ, dồn trọng tâm, đầu nhìn quanh
        R.Spine = rx(2 * br); R.Head = M.qmul(ry(15 * Math.sin(2 * Math.PI * 0.12 * t)), rx(3 * br));
        R.Hips = rz(3 * Math.sin(2 * Math.PI * 0.1 * t));
        hipOff = [0.012 * Math.sin(2 * Math.PI * 0.1 * t), 0.004 * br, 0]; }
      else if (kind === 'run') { // chạy: chu kỳ 0.6 s, pha bay, nghiêng thân, tay vung mạnh
        const cyc = (t / 0.6) % 1, w2 = 2 * Math.PI * cyc, s = Math.sin(w2);
        R.LeftUpLeg = rx(-50 * s); R.RightUpLeg = rx(50 * s);
        R.LeftLeg = rx(Math.max(0, 65 * Math.sin(w2 + 1.0))); R.RightLeg = rx(Math.max(0, 65 * Math.sin(w2 + 1.0 + Math.PI)));
        R.LeftArm = M.qmul(rx(40 * s), R.LeftArm); R.RightArm = M.qmul(rx(-40 * s), R.RightArm);
        R.LeftForeArm = ry(-35); R.RightForeArm = ry(35); R.Spine = rx(12); R.Hips = ry(-6 * s);
        hipOff = [0, 0.10 * Math.pow(Math.max(0, s), 1.5), 0]; }
      else if (kind === 'meditate') { // ngồi thiền: xếp bằng, gần như bất động, thở chậm
        R.LeftUpLeg = M.qmul(rx(-75), rz(18)); R.RightUpLeg = M.qmul(rx(-75), rz(-18));
        R.LeftLeg = rx(115); R.RightLeg = rx(115); R.LeftFoot = rx(-10); R.RightFoot = rx(-10);
        R.LeftArm = M.qmul(rx(-35), R.LeftArm); R.RightArm = M.qmul(rx(-35), R.RightArm);
        R.LeftForeArm = M.qmul(rx(-55), ry(-10)); R.RightForeArm = M.qmul(rx(-55), ry(10));
        R.Spine = rx(3 + 1.5 * br); R.Head = rx(6);
        hipOff = [0, -0.42 + 0.003 * br, 0.03]; }
      else if (kind === 'bow') { const d = env;
        R.Spine = rx(38 * d); R.Head = rx(18 * d); R.LeftArm = M.qmul(rx(-25 * d), R.LeftArm); R.RightArm = M.qmul(rx(-25 * d), R.RightArm);
        hipOff = [0, -0.03 * d, 0.02 * d]; }
      else if (kind === 'punch') { const s = Math.sin(w * 2); const punch = Math.max(0, s);
        R.RightArm = M.qmul(rx(-88 * punch), rz(70 - 55 * punch)); R.RightForeArm = ry(15 - 12 * punch);
        R.LeftArm = M.qmul(rx(-30 * Math.max(0, -s)), R.LeftArm); R.Spine = ry(-14 * punch + 8 * Math.max(0, -s)); R.Hips = ry(8 * punch);
        R.LeftUpLeg = rx(-8 * punch); R.RightUpLeg = rx(8 * punch); hipOff = [0, -0.01 * punch, 0.02 * punch]; }
      else if (kind === 'dance') { const s = Math.sin(w * 2);
        R.LeftArm = M.qmul(rx(-70 * Math.max(0, s)), M.qmul(rz(-70 - 30 * Math.max(0, s)), rx(0)));
        R.RightArm = M.qmul(rx(-70 * Math.max(0, -s)), rz(70 + 30 * Math.max(0, -s)));
        R.Spine = rz(10 * s); R.Hips = rz(-8 * s); R.Head = rz(-6 * s);
        R.LeftUpLeg = rx(-18 * Math.max(0, s)); R.RightUpLeg = rx(-18 * Math.max(0, -s));
        R.LeftLeg = rx(22 * Math.max(0, s)); R.RightLeg = rx(22 * Math.max(0, -s));
        hipOff = [0, -0.02 + 0.03 * Math.abs(s), 0]; }
      else if (kind === 'sit') { const d = env;
        R.LeftUpLeg = rx(-88 * d); R.RightUpLeg = rx(-88 * d); R.LeftLeg = rx(105 * d); R.RightLeg = rx(105 * d);
        R.LeftFoot = rx(-18 * d); R.RightFoot = rx(-18 * d); R.Spine = rx(22 * d);
        R.LeftArm = M.qmul(rx(-45 * d), R.LeftArm); R.RightArm = M.qmul(rx(-45 * d), R.RightArm);
        hipOff = [0, -0.40 * d, 0.04 * d]; }
      else if (kind === 'climb') { const s = Math.sin(w * 2);
        R.LeftArm = M.qmul(rx(-120 * Math.max(0, s)), rz(-70)); R.RightArm = M.qmul(rx(-120 * Math.max(0, -s)), rz(70));
        R.LeftForeArm = ry(-40 * Math.max(0, s)); R.RightForeArm = ry(40 * Math.max(0, -s));
        R.LeftUpLeg = rx(-55 * Math.max(0, s)); R.RightUpLeg = rx(-55 * Math.max(0, -s));
        R.LeftLeg = rx(70 * Math.max(0, s)); R.RightLeg = rx(70 * Math.max(0, -s));
        R.Spine = rx(8 * Math.abs(s)); hipOff = [0, 0.02 * Math.abs(s) + 0.05 * ph, 0]; }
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
      const pts = new Array(33);
      pts[0] = hv([0, 0.06, 0.11]); pts[1] = hv([0.015, 0.09, 0.095]); pts[2] = hv([0.03, 0.09, 0.09]); pts[3] = hv([0.045, 0.09, 0.08]);
      pts[4] = hv([-0.015, 0.09, 0.095]); pts[5] = hv([-0.03, 0.09, 0.09]); pts[6] = hv([-0.045, 0.09, 0.08]); pts[7] = hv([0.075, 0.08, 0.0]); pts[8] = hv([-0.075, 0.08, 0.0]);
      pts[9] = hv([0.025, 0.02, 0.095]); pts[10] = hv([-0.025, 0.02, 0.095]);
      pts[11] = p('LeftArm'); pts[12] = p('RightArm'); pts[13] = p('LeftForeArm'); pts[14] = p('RightForeArm'); pts[15] = p('LeftHand'); pts[16] = p('RightHand');
      pts[17] = hL.pinky; pts[18] = hR.pinky; pts[19] = hL.idx; pts[20] = hR.idx; pts[21] = hL.thumb; pts[22] = hR.thumb;
      pts[23] = p('LeftUpLeg'); pts[24] = p('RightUpLeg'); pts[25] = p('LeftLeg'); pts[26] = p('RightLeg'); pts[27] = p('LeftFoot'); pts[28] = p('RightFoot');
      pts[29] = heL; pts[30] = heR; pts[31] = toL; pts[32] = toR;
      const hm = M.mid(pts[23], pts[24]); const cam = [0, 1.0, 3.6], fpx = 1.2;
      for (let i = 0; i < 33; i++) { const q = M.sub(pts[i], hm);
        MOCAP.set(tk, k, i, [q[0] + gauss() * noise, q[1] + gauss() * noise, q[2] + gauss() * depthNoise]);
        const rel = M.sub(pts[i], cam);
        tk.img[(k * 33 + i) * 2] = 0.5 + fpx * (-rel[0]) / (-rel[2]) / tk.aspect * -1; tk.img[(k * 33 + i) * 2 + 1] = 0.5 - fpx * rel[1] / (-rel[2]);
        tk.vis[k * 33 + i] = 0.95; }
      tk.ok[k] = 1;
    }
    tk.truth = truth; tk.truthScene = sc;
    tk.state = stateOfKind(kind); // chữ ký trạng thái của mẫu (mục 8)
    try { tk.signature = stateFeatures(tk); } catch (e) { tk.signature = null; }
    return tk;
  }
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ================= 8 · TRẠNG THÁI: Idle / Walk / Run / Attack + nâng cao =================
     Chữ ký = các số đo từ take (Pose 33 điểm). Lưu ý: toạ độ world của MediaPipe lấy
     gốc ở giữa hông nên hông gần như đứng yên trong take — tốc độ hông / nhún / dồn
     trọng tâm đo từ ẢNH (img) với tỉ lệ m/px suy từ độ dài thân; góc khớp đo từ world.
     Phân loại là heuristic theo ngưỡng (không phải mô hình học máy) — ghi rõ độ tin
     cậy kèm theo, đội test hiệu chỉnh ngưỡng bằng clip thật. */
  const STATES = ['idle', 'walk', 'run', 'attack', 'jump', 'squat', 'kick', 'turn', 'bow', 'dance', 'sit', 'climb', 'meditate', 'wave'];
  const STATE_LABEL = { idle: 'Idle (đứng thở)', walk: 'Walk (đi bộ)', run: 'Run (chạy)', attack: 'Attack (ra đòn)', jump: 'Nhảy', squat: 'Ngồi xổm', kick: 'Đá', turn: 'Xoay người', bow: 'Cúi chào', dance: 'Nhảy múa', sit: 'Ngồi', climb: 'Leo', meditate: 'Ngồi thiền', wave: 'Vẫy tay' };
  const KIND_TO_STATE = { walk: 'walk', squat: 'squat', jump: 'jump', wave: 'wave', kick: 'kick', turn: 'turn',
    bow: 'bow', punch: 'attack', dance: 'dance', sit: 'sit', climb: 'climb', idle: 'idle', run: 'run', meditate: 'meditate' };
  const stateOfKind = kind => KIND_TO_STATE[kind] || 'idle';

  /* đo chữ ký chuyển động trên take (o: {k0, k1} giới hạn đoạn). Trả số đo đã làm tròn. */
  function stateFeatures(tk, o = {}) {
    const L = MOCAP.LM, k0 = o.k0 ?? 0, k1 = Math.min(o.k1 ?? tk.n - 1, tk.n - 1);
    const n = Math.max(2, k1 - k0 + 1), dur = (n - 1) / tk.fps;
    const G = (k, i) => MOCAP.get(tk, k, i);
    const img = (k, i) => [tk.img[(k * 33 + i) * 2], tk.img[(k * 33 + i) * 2 + 1]];
    const mid2 = (k, a, b) => M.mid(G(k, a), G(k, b));
    const wrap180 = d => { while (d > 180) d -= 360; while (d < -180) d += 360; return d; };
    const stat = a => { const s = a.slice().sort((x, y) => x - y); const mean = a.reduce((x, y) => x + y, 0) / (a.length || 1);
      const sd = Math.sqrt(a.reduce((x, y) => x + (y - mean) ** 2, 0) / (a.length || 1));
      return { mean, std: sd, min: s[0] ?? 0, max: s[s.length - 1] ?? 0, p5: s[Math.floor(s.length * 0.05)] ?? 0, p95: s[Math.floor(s.length * 0.95)] ?? 0 }; };
    const angAt = (a, b, c) => { const u = M.norm(M.sub(a, b)), v = M.norm(M.sub(c, b)); return Math.acos(M.clamp(M.dot(u, v), -1, 1)) * M.R2D; };
    const yawOf = (a, b) => Math.atan2(a[0] - b[0], a[2] - b[2]) * M.R2D;
    const lat0 = M.norm(M.sub(G(k0, L.hipL), G(k0, L.hipR)));
    const fwd0 = M.norm(M.cross([lat0[0], 0, lat0[2]], [0, 1, 0]));
    const up = [0, 1, 0];
    const S2 = { hipImgX: [], hipImgY: [], shoY: [], torsoLen: [], torsoPxY: [], torsoBend: [], twist: [], shoYaw: [], headYaw: [], kneeL: [], kneeR: [],
      armL: [], armR: [], legL: [], legR: [], ankL: [], ankR: [], wristSpd: [], footSpd: [], wristUp: [], footPitch: [] };
    let prevWr = null, prevAn = null;
    for (let k = k0; k <= k1; k++) {
      const hip = mid2(k, L.hipL, L.hipR), sho = mid2(k, L.shL, L.shR);
      const hipI = [(img(k, L.hipL)[0] + img(k, L.hipR)[0]) / 2, (img(k, L.hipL)[1] + img(k, L.hipR)[1]) / 2];
      const shoI = [(img(k, L.shL)[0] + img(k, L.shR)[0]) / 2, (img(k, L.shL)[1] + img(k, L.shR)[1]) / 2];
      S2.hipImgX.push(hipI[0]); S2.hipImgY.push(hipI[1]); S2.shoY.push(sho[1]); S2.torsoLen.push(M.dist(sho, hip));
      S2.torsoPxY.push(Math.abs(shoI[1] - hipI[1]));
      const tv = M.norm(M.sub(sho, hip));
      S2.torsoBend.push(Math.acos(M.clamp(M.dot(tv, up), -1, 1)) * M.R2D);
      // yaw từ hướng NHÌN (forward = ngang hông/vai × lên) — ổn định, không lật ±180° như đường vai ngang
      const fwdOf = (a, b) => { const lat = M.sub(G(k, a), G(k, b)); return M.norm(M.cross([lat[0], 0, lat[2]], [0, 1, 0])); };
      const yawV = v => Math.atan2(v[0], v[2]) * M.R2D;
      const sy = yawV(fwdOf(L.shL, L.shR)), hy = yawV(fwdOf(L.hipL, L.hipR));
      S2.shoYaw.push(sy); S2.twist.push(wrap180(sy - hy));
      const hd = M.sub(G(k, L.nose), M.mid(G(k, L.earL), G(k, L.earR)));
      S2.headYaw.push(Math.atan2(hd[0], hd[2]) * M.R2D);
      S2.kneeL.push(angAt(G(k, L.hipL), G(k, L.knL), G(k, L.anL))); S2.kneeR.push(angAt(G(k, L.hipR), G(k, L.knR), G(k, L.anR)));
      const swing = (a, b) => { const d = M.norm(M.sub(G(k, b), G(k, a))); return Math.atan2(M.dot(d, fwd0), -M.dot(d, up)) * M.R2D; };
      S2.armL.push(swing(L.shL, L.wrL)); S2.armR.push(swing(L.shR, L.wrR));
      S2.legL.push(swing(L.hipL, L.anL)); S2.legR.push(swing(L.hipR, L.anR));
      S2.ankL.push(G(k, L.anL)[1]); S2.ankR.push(G(k, L.anR)[1]);
      const wr = M.mid(G(k, L.wrL), G(k, L.wrR)), an = M.mid(G(k, L.anL), G(k, L.anR));
      if (prevWr) { S2.wristSpd.push(M.dist(wr, prevWr) * tk.fps); S2.footSpd.push(M.dist(an, prevAn) * tk.fps); }
      prevWr = wr; prevAn = an;
      S2.wristUp.push((G(k, L.wrL)[1] > G(k, L.shL)[1] || G(k, L.wrR)[1] > G(k, L.shR)[1]) ? 1 : 0);
      const fp = [];
      for (const [he, to] of [[L.heelL, L.toeL], [L.heelR, L.toeR]]) { const d = M.sub(G(k, to), G(k, he));
        fp.push(Math.atan2(d[1], Math.hypot(d[0], d[2])) * M.R2D); }
      S2.footPitch.push(Math.max(...fp));
    }
    const st = {}; for (const key in S2) st[key] = stat(S2[key]);
    // tỉ lệ ảnh: m trên 1 đơn vị y-ảnh (từ độ dài thân); x-ảnh nhân thêm aspect
    const scaleY = st.torsoLen.mean / Math.max(st.torsoPxY.mean, 1e-6);
    const scaleX = scaleY * (tk.aspect || 16 / 9);
    // tốc độ hông (m/s) + nhún/dồn trọng tâm (mm) từ ảnh
    let hipSpd = 0; for (let i = 1; i < n; i++) hipSpd += Math.hypot((S2.hipImgX[i] - S2.hipImgX[i - 1]) * scaleX, (S2.hipImgY[i] - S2.hipImgY[i - 1]) * scaleY) * tk.fps;
    hipSpd /= Math.max(1, n - 1);
    const ma = (a, w) => a.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(a.length - 1, i + w); j++) { s += a[j]; c++; } return s / c; });
    const detrendAmp = (a, w) => { const m = ma(a, w), r = a.map((v, i) => v - m[i]).sort((x, y) => x - y);
      return (r[Math.floor(r.length * 0.95)] - r[Math.floor(r.length * 0.05)]) / 2; };
    const hipBobMm = detrendAmp(S2.hipImgY, Math.max(1, Math.round(tk.fps))) * scaleY * 1000;
    const hipShiftMm = (st.hipImgX.p95 - st.hipImgX.p5) * scaleX * 1000;
    const breathAmpMm = detrendAmp(S2.shoY, Math.max(1, Math.round(tk.fps))) * 1000;
    // mặt đất + pha bay: bay = cả 2 cổ chân cao hơn mặt đất 0.10 m (đi bộ dạng con lắc
    // cũng nhấc ~0.08 m ở 2 đầu bước nên ngưỡng 0.05 m nhận nhầm thành bay)
    const ankMin = S2.ankL.map((v, i) => Math.min(v, S2.ankR[i])).sort((a, b) => a - b);
    const ground = ankMin[Math.floor(ankMin.length * 0.05)] ?? 0;
    let flight = 0, flightEvents = 0, inFlight = false, maxFlight = 0, curFlight = 0;
    for (let i = 0; i < n; i++) { const air = Math.min(S2.ankL[i], S2.ankR[i]) > ground + 0.10;
      if (air) { flight++; curFlight++; if (!inFlight) { flightEvents++; inFlight = true; } maxFlight = Math.max(maxFlight, curFlight); }
      else { inFlight = false; curFlight = 0; } }
    // nhịp bước: đỉnh của TỔNG chiều cao 2 cổ chân (mỗi bước 1 đỉnh) — tránh đếm trùng khi 1 chân có 2 bướu.
    // Tín hiệu phẳng (đứng yên) chỉ có nhiễu → yêu cầu biên độ ≥ 3 cm và đỉnh cách nhau ≥ 0.25 s.
    const sm = a => a.map((_, i) => (a[Math.max(0, i - 1)] + a[i] + a[Math.min(a.length - 1, i + 1)]) / 3);
    const aSum = sm(S2.ankL.map((v, i) => v + S2.ankR[i])), aLo = Math.min(...aSum), aHi = Math.max(...aSum);
    let peaks = 0, lastPk = -1e9;
    if (aHi - aLo >= 0.03) for (let i = 1; i < aSum.length - 1; i++)
      if (aSum[i] > aSum[i - 1] && aSum[i] >= aSum[i + 1] && aSum[i] > aLo + 0.3 * (aHi - aLo) && (i - lastPk) / tk.fps >= 0.25) { peaks++; lastPk = i; }
    const cadence = dur > 0 ? peaks / dur : 0;
    // tương quan tay–chân CÙNG BÊN (ngược pha khi đi/chạy: tay trái vung ngược chân trái,
    // cùng pha với chân đối bên — sinh lý đi bộ). corr < -0.3 = ngược pha đúng.
    const corr = (a, b) => { const ma2 = a.reduce((x, y) => x + y, 0) / a.length, mb = b.reduce((x, y) => x + y, 0) / b.length;
      let cov = 0, va = 0, vb = 0; for (let i = 0; i < a.length; i++) { cov += (a[i] - ma2) * (b[i] - mb); va += (a[i] - ma2) ** 2; vb += (b[i] - mb) ** 2; }
      return cov / Math.sqrt(va * vb + 1e-12); };
    const armLegCorr = corr(S2.armL, S2.legL);
    const armLegPhase = armLegCorr < -0.3 ? 180 : armLegCorr > 0.3 ? 0 : 90;
    // góc xoay vai: làm mượt yaw (cửa sổ 0.25 s) rồi MỞ GÓI và lấy KHOẢNG biến thiên.
    // Cộng dồn |Δyaw| từng frame sẽ tích nhiễu MediaPipe (±3°/frame) thành hàng trăm độ.
    const maSm = (a, w) => a.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(a.length - 1, i + w); j++) { s += a[j]; c++; } return s / c; });
    const yW = Math.max(1, Math.round(tk.fps * 0.25));
    const syS = maSm(S2.shoYaw, yW); let unw = [syS[0]], acc = 0;
    for (let i = 1; i < syS.length; i++) { acc += wrap180(syS[i] - syS[i - 1]); unw.push(syS[0] + acc); }
    const shoulderYawRange = Math.max(...unw) - Math.min(...unw);
    // xoắn thân và quay đầu: cũng lấy khoảng của chuỗi đã làm mượt (tránh nhiễu phóng đại)
    const twS = maSm(S2.twist, Math.max(1, Math.round(tk.fps * 0.15)));
    const twistRange = Math.max(...twS) - Math.min(...twS);
    const hdS = maSm(S2.headYaw, yW);
    const headYawRange = Math.max(...hdS) - Math.min(...hdS);
    // 3 pha của đòn: tốc độ cổ tay tăng → đỉnh → giảm
    const wSpd = S2.wristSpd, wPeak = Math.max(...wSpd, 0), pkI = wSpd.indexOf(wPeak);
    const q = Math.max(1, Math.floor(wSpd.length / 4));
    const vStart = wSpd.slice(0, q).reduce((a, b) => a + b, 0) / q, vEnd = wSpd.slice(-q).reduce((a, b) => a + b, 0) / q;
    const attackPhases = (vStart < 0.5 * wPeak && vEnd < 0.5 * wPeak && pkI > 0 && pkI < wSpd.length - 1) ? 'đủ 3 pha' : 'thiếu pha';
    // số đỉnh tốc độ cổ tay (đòn thật chỉ 1–2 đỉnh; múa/nhảy nhịp lặp có nhiều đỉnh)
    const wSm = wSpd.map((_, i) => (wSpd[Math.max(0, i - 1)] + wSpd[i] + wSpd[Math.min(wSpd.length - 1, i + 1)]) / 3);
    let wristPeakCount = 0, lastWp = -1e9;
    for (let i = 1; i < wSm.length - 1; i++)
      if (wSm[i] > wSm[i - 1] && wSm[i] >= wSm[i + 1] && wSm[i] > 0.5 * wPeak && (i - lastWp) / tk.fps >= 0.3) { wristPeakCount++; lastWp = i; }
    const ankAll = S2.ankL.concat(S2.ankR).sort((a, b) => a - b);
    const kickHeightM = Math.max(...S2.ankL, ...S2.ankR) - (ankAll[Math.floor(ankAll.length * 0.05)] ?? 0);
    const r2 = v => +v.toFixed(3);
    return { state: null, dur: +dur.toFixed(2), frames: n,
      hipSpeed: r2(hipSpd), hipBobMm: +hipBobMm.toFixed(1), hipShiftMm: +hipShiftMm.toFixed(1), breathAmpMm: +breathAmpMm.toFixed(1),
      cadence: +cadence.toFixed(2), flightFrac: r2(flight / n), flightEvents, flightTimeMax: +(maxFlight / tk.fps).toFixed(2),
      kneeMin: +Math.min(st.kneeL.min, st.kneeR.min).toFixed(1), kneeMean: +((st.kneeL.mean + st.kneeR.mean) / 2).toFixed(1),
      torsoBendMean: +st.torsoBend.mean.toFixed(1), torsoBendMax: +st.torsoBend.max.toFixed(1), torsoBendEnd: +S2.torsoBend[n - 1].toFixed(1),
      torsoLeanMean: +st.torsoBend.mean.toFixed(1), twistRange: +twistRange.toFixed(1),
      armSwingAmp: +Math.max(st.armL.max - st.armL.min, st.armR.max - st.armR.min).toFixed(1),
      legSwingAmp: +Math.max(st.legL.max - st.legL.min, st.legR.max - st.legR.min).toFixed(1),
      armLegCorr: +armLegCorr.toFixed(2), armLegPhase,
      wristSpeedMax: +Math.max(...wSpd, 0).toFixed(2), footSpeedMax: +Math.max(...S2.footSpd, 0).toFixed(2),
      shoulderYawRange: +shoulderYawRange.toFixed(0), headYawRange: +headYawRange.toFixed(1),
      wristAboveShoulderFrac: r2(S2.wristUp.reduce((a, b) => a + b, 0) / n),
      footPitchRange: +(st.footPitch.max - st.footPitch.min).toFixed(1),
      hipDropM: +((st.shoY.p95 - st.shoY.p5)).toFixed(3), kickHeightM: +kickHeightM.toFixed(2),
      attackPhases, wristPeakCount, stillness: +((st.wristSpd.mean + st.footSpd.mean) / 2).toFixed(3) };
  }
  /* điểm khớp từng trạng thái (0..1) theo chữ ký */
  function stateScores(f) {
    const c = v => M.clamp(v, 0, 1);
    const noBend = c(1 - f.torsoBendMean / 20); // trạng thái đứng thẳng không được gập thân nhiều
    const s = {};
    s.idle = (0.5 * c(1 - f.hipSpeed / 0.4) + 0.3 * c(1 - f.cadence / 1.5) + 0.2 * c(1 - f.armSwingAmp / 30)) * (0.3 + 0.7 * noBend);
    s.walk = 0.15 * c(f.hipSpeed / 1.0) + 0.3 * c(1 - Math.abs(f.cadence - 1.8) / 1.2) + 0.2 * c(1 - f.flightFrac / 0.05) + 0.35 * (f.armLegCorr < -0.3 ? 1 : f.armLegCorr < 0 ? 0.5 : 0);
    s.run = 0.4 * c(f.flightFrac / 0.15) + 0.3 * c(f.cadence / 2.5) + 0.15 * c(f.hipSpeed / 1.5) + 0.15 * c(f.torsoLeanMean / 10);
    // đòn: tốc độ cổ tay ĐỈNH cao gấp nhiều lần tốc độ TRUNG BÌNH (nhọn, không đều);
    // múa nhịp đều nên tỉ lệ đỉnh/trung bình thấp hơn dù tay cũng vung nhanh.
    const spike = f.wristSpeedMax / Math.max(f.stillness, 0.05);
    s.attack = (0.4 * c(f.wristSpeedMax / 3) + 0.3 * c(f.twistRange / 30) + 0.3 * c(f.armSwingAmp / 60)) * (0.5 + 0.5 * c((spike - 1.5) / 2));
    s.jump = 0.5 * c(f.flightFrac / 0.25) + 0.3 * (f.flightEvents <= 2 ? 1 : 0.4) + 0.2 * c(f.hipBobMm / 100);
    s.squat = 0.5 * c((140 - f.kneeMin) / 60) + 0.3 * c(f.hipDropM / 0.2) + 0.2 * c(1 - f.cadence / 1);
    s.kick = 0.5 * c(f.footSpeedMax / 3) + 0.3 * c(f.kickHeightM / 0.4) + 0.2 * c(1 - f.flightFrac / 0.1);
    s.turn = c(f.shoulderYawRange / 300);
    s.bow = 0.6 * c(f.torsoBendMean / 25) + 0.4 * c(1 - f.hipSpeed / 0.4);
    s.dance = 0.3 * c(f.wristAboveShoulderFrac / 0.4) + 0.25 * c(f.hipBobMm / 30) + 0.25 * c(f.armSwingAmp / 60) + 0.2 * c(f.cadence / 2);
    s.sit = 0.4 * c((130 - f.kneeMean) / 60) + 0.3 * c(f.hipDropM / 0.25) + 0.3 * c(1 - f.hipSpeed / 0.4);
    s.climb = 0.4 * c(f.wristAboveShoulderFrac / 0.4) + 0.25 * c(f.legSwingAmp / 50) + 0.2 * c(f.cadence / 1.5) + 0.15 * c(f.armSwingAmp / 60);
    s.meditate = (0.5 * c((130 - f.kneeMean) / 60) + 0.3 * c(1 - f.hipSpeed / 0.15) + 0.2 * c(f.breathAmpMm / 3)) * (0.3 + 0.7 * noBend);
    s.wave = (0.7 * c(f.wristAboveShoulderFrac / 0.3) + 0.3 * c(1 - f.hipSpeed / 0.4)) * (0.3 + 0.7 * noBend);
    return s;
  }
  /* phân loại trạng thái của take (hoặc 1 đoạn k0..k1) */
  function detectState(tk, o = {}) {
    const f = stateFeatures(tk, o);
    const scores = stateScores(f);
    const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    const [state, confidence] = sorted[0];
    return { state, label: STATE_LABEL[state], confidence: +confidence.toFixed(2), margin: +(sorted[0][1] - sorted[1][1]).toFixed(2), scores, features: f };
  }
  /* nhận diện theo cửa sổ trượt → timeline trạng thái [{t0, t1, state, conf}] */
  function detectStateWindows(tk, winSec = 2, stepSec = 1) {
    const win = Math.max(2, Math.round(winSec * tk.fps)), step = Math.max(1, Math.round(stepSec * tk.fps));
    const raw = [];
    for (let k0 = 0; k0 + win <= tk.n; k0 += step) { const d = detectState(tk, { k0, k1: k0 + win - 1 });
      raw.push({ t0: +(k0 / tk.fps).toFixed(2), t1: +((k0 + win) / tk.fps).toFixed(2), state: d.state, conf: d.confidence }); }
    if (!raw.length) { const d = detectState(tk); return [{ t0: 0, t1: +(tk.n / tk.fps).toFixed(2), state: d.state, conf: d.confidence }]; }
    const out = [raw[0]];
    for (let i = 1; i < raw.length; i++) { const last = out[out.length - 1];
      if (raw[i].state === last.state) { last.t1 = raw[i].t1; last.conf = +((last.conf + raw[i].conf) / 2).toFixed(2); }
      else out.push(raw[i]); }
    return out;
  }
  /* chất lượng theo từng trạng thái — hàng [tên, giá trị, PASS/WARN/FAIL/INFO, chi tiết].
     sc/anim null → chỉ đo trên take; có anim → thêm hàng "giữ đặc trưng sau retarget". */
  function animFeatures(sc, anim) {
    if (!sc || !anim) return null;
    const R = SK.roles(sc);
    if (R.foot_L == null || R.foot_R == null || R.upperarm_L == null) return null;
    const n = anim.n, fps = anim.fps, shoY = [], feet = [];
    for (let k = 0; k < n; k++) { const W = SK.worldAt(sc, anim, k);
      shoY.push((M.m4pos(W[R.upperarm_L])[1] + M.m4pos(W[R.upperarm_R])[1]) / 2);
      feet.push(Math.min(M.m4pos(W[R.foot_L])[1], M.m4pos(W[R.foot_R])[1])); }
    const ground = Math.min(...feet);
    let flight = 0; for (let k = 0; k < n; k++) if (feet[k] > ground + 0.10) flight++;
    const w = Math.max(1, Math.round(fps * 2));
    const ma = shoY.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) { s += shoY[j]; c++; } return s / c; });
    const res = shoY.map((v, i) => v - ma[i]).sort((a, b) => a - b);
    const breath = (res[Math.floor(res.length * 0.95)] - res[Math.floor(res.length * 0.05)]) / 2 * 1000;
    return { flightFrac: flight / n, breathAmpMm: +breath.toFixed(1) };
  }
  function stateQuality(sc, tk, anim, sol, state) {
    if (!tk) throw new Error('stateQuality cần take');
    const det = state || detectState(tk).state;
    const f = stateFeatures(tk);
    const rows = [];
    const row = (name, value, status, detail) => rows.push([name, value, status, detail]);
    const st3 = (v, pass, warn) => v >= pass ? 'PASS' : v >= warn ? 'WARN' : 'FAIL';
    row('Trạng thái nhận diện', STATE_LABEL[det] || det, 'INFO', 'chữ ký: tốc độ hông ' + f.hipSpeed.toFixed(2) + ' m/s · nhịp ' + f.cadence.toFixed(1) + ' bước/s · bay ' + (f.flightFrac * 100).toFixed(0) + '%');
    if (det === 'idle') {
      row('Idle · nhịp thở (biên độ vai, mm)', f.breathAmpMm.toFixed(1), st3(f.breathAmpMm, 3, 1.5), 'dao động vai theo nhịp thở ~0.3 Hz');
      row('Idle · dồn trọng tâm (mm)', f.hipShiftMm.toFixed(0), st3(f.hipShiftMm, 12, 6), 'hông lắc trái/phải khi đứng');
      row('Idle · đầu nhìn quanh (°)', f.headYawRange.toFixed(0), st3(f.headYawRange, 10, 5), 'góc quay đầu');
      if (sc && anim) { const af = animFeatures(sc, anim);
        if (af) row('Idle · giữ nhịp thở sau retarget (%)', (100 * af.breathAmpMm / Math.max(f.breathAmpMm, 0.1)).toFixed(0), af.breathAmpMm >= f.breathAmpMm * 0.7 ? 'PASS' : af.breathAmpMm >= f.breathAmpMm * 0.4 ? 'WARN' : 'FAIL', 'thở trong anim ' + af.breathAmpMm.toFixed(1) + ' mm so với video ' + f.breathAmpMm.toFixed(1) + ' mm'); }
    } else if (det === 'walk') {
      row('Walk · lăn bàn chân gót→mũi (°)', f.footPitchRange.toFixed(0), st3(f.footPitchRange, 20, 10), 'góc mũi/gót theo bước');
      row('Walk · tay–chân ngược pha', 'r=' + f.armLegCorr.toFixed(2) + ' (~' + f.armLegPhase + '°)', f.armLegCorr < -0.3 ? 'PASS' : f.armLegCorr < 0 ? 'WARN' : 'FAIL', 'tay trái vung ngược chân trái (cùng bên), cùng pha với chân phải');
      row('Walk · hông nhún (mm)', f.hipBobMm.toFixed(0), st3(f.hipBobMm, 10, 5), 'dao động cao hông theo bước');
    } else if (det === 'run') {
      row('Run · pha bay (%)', (f.flightFrac * 100).toFixed(0), st3(f.flightFrac * 100, 8, 4), 'cả 2 chân rời đất');
      row('Run · nghiêng thân (°)', f.torsoLeanMean.toFixed(1), f.torsoLeanMean >= 5 && f.torsoLeanMean <= 25 ? 'PASS' : f.torsoLeanMean >= 2 ? 'WARN' : 'FAIL', 'nghiêng về trước khi chạy');
      row('Run · nhịp bước (/s)', f.cadence.toFixed(1), f.cadence >= 2 && f.cadence <= 4 ? 'PASS' : 'WARN', 'bước/s');
      if (sc && anim) { const af = animFeatures(sc, anim);
        if (af) row('Run · giữ pha bay sau retarget (%)', (100 * af.flightFrac / Math.max(f.flightFrac, 0.01)).toFixed(0), af.flightFrac >= f.flightFrac * 0.8 ? 'PASS' : af.flightFrac >= f.flightFrac * 0.5 ? 'WARN' : 'FAIL', 'bay trong anim ' + (af.flightFrac * 100).toFixed(0) + '% so với video ' + (f.flightFrac * 100).toFixed(0) + '%'); }
    } else if (det === 'attack') {
      row('Attack · tốc độ cổ tay tối đa (m/s)', f.wristSpeedMax.toFixed(1), st3(f.wristSpeedMax, 2, 1.2), 'đỉnh tốc độ lúc ra đòn');
      row('Attack · xoay hông/vai (°)', f.twistRange.toFixed(0), st3(f.twistRange, 20, 10), 'lấy đà → ra đòn');
      row('Attack · 3 pha (lấy đà→đòn→thu)', f.attackPhases, f.attackPhases === 'đủ 3 pha' ? 'PASS' : 'WARN', 'tốc độ cổ tay tăng → đỉnh → giảm');
    } else if (det === 'jump') {
      row('Nhảy · thời gian bay dài nhất (s)', f.flightTimeMax.toFixed(2), f.flightTimeMax >= 0.15 ? 'PASS' : 'WARN', '1 lần bay');
      row('Nhảy · số lần bay', String(f.flightEvents), f.flightEvents >= 1 && f.flightEvents <= 3 ? 'PASS' : 'WARN', 'nhảy đơn');
    } else if (det === 'squat') {
      row('Ngồi xổm · độ sâu hạ hông (mm)', (f.hipDropM * 1000).toFixed(0), st3(f.hipDropM * 1000, 150, 80), 'hạ trọng tâm');
      row('Ngồi xổm · gập gối tối đa (°)', (180 - f.kneeMin).toFixed(0), f.kneeMin <= 110 ? 'PASS' : f.kneeMin <= 130 ? 'WARN' : 'FAIL', 'góc gối nhỏ nhất');
    } else if (det === 'kick') {
      row('Đá · tốc độ bàn chân tối đa (m/s)', f.footSpeedMax.toFixed(1), st3(f.footSpeedMax, 2.5, 1.5), 'chân đá vung nhanh');
      row('Đá · độ cao chân đá (m)', f.kickHeightM.toFixed(2), st3(f.kickHeightM, 0.3, 0.15), 'cổ chân đá cao hơn lúc đứng');
    } else if (det === 'turn') {
      row('Xoay người · tổng góc xoay vai (°)', f.shoulderYawRange.toFixed(0), f.shoulderYawRange >= 300 ? 'PASS' : f.shoulderYawRange >= 150 ? 'WARN' : 'FAIL', 'xoay đủ vòng');
    } else if (det === 'bow') {
      row('Cúi chào · gập thân tối đa (°)', f.torsoBendMax.toFixed(0), st3(f.torsoBendMax, 25, 15), 'cúi sâu');
      row('Cúi chào · trở về thẳng', f.torsoBendEnd.toFixed(0) + '°', f.torsoBendEnd < 10 ? 'PASS' : 'WARN', 'góc thân ở frame cuối');
    } else if (det === 'dance') {
      row('Nhảy múa · nhún theo nhịp (mm)', f.hipBobMm.toFixed(0), st3(f.hipBobMm, 15, 8), 'hông nhún');
      row('Nhảy múa · vung tay (°)', f.armSwingAmp.toFixed(0), st3(f.armSwingAmp, 40, 20), 'tay lên/xuống theo nhịp');
    } else if (det === 'sit') {
      row('Ngồi · gập gối trung bình (°)', (180 - f.kneeMean).toFixed(0), f.kneeMean <= 120 ? 'PASS' : 'WARN', 'ngồi gập gối');
      row('Ngồi · đứng yên', f.hipSpeed.toFixed(2) + ' m/s', f.hipSpeed < 0.2 ? 'PASS' : 'WARN', 'ít di chuyển hông');
    } else if (det === 'climb') {
      row('Leo · tay với cao (%)', (f.wristAboveShoulderFrac * 100).toFixed(0), st3(f.wristAboveShoulderFrac * 100, 30, 15), 'cổ tay cao hơn vai');
      row('Leo · nhịp tay/chân xen kẽ (/s)', f.cadence.toFixed(1), f.cadence >= 1 ? 'PASS' : 'WARN', 'leo từng nhịp');
    } else if (det === 'meditate') {
      row('Ngồi thiền · đứng yên', f.hipSpeed.toFixed(2) + ' m/s', f.hipSpeed < 0.15 ? 'PASS' : 'WARN', 'gần như bất động');
      row('Ngồi thiền · nhịp thở (mm)', f.breathAmpMm.toFixed(1), st3(f.breathAmpMm, 2, 1), 'thở chậm đều');
      row('Ngồi thiền · xếp bằng (gập gối °)', (180 - f.kneeMean).toFixed(0), f.kneeMean <= 120 ? 'PASS' : 'WARN', 'chân xếp bằng');
    } else { // wave
      row('Vẫy tay · tay giơ cao (%)', (f.wristAboveShoulderFrac * 100).toFixed(0), st3(f.wristAboveShoulderFrac * 100, 40, 20), 'cổ tay cao hơn vai');
    }
    return rows;
  }
  /* tuỳ chọn giải theo trạng thái — giữ đặc trưng thay vì lọc sạch:
     · Run: khoá chân chỉ áp trong frame chạm đất (lift>0 không khoá — SOLVE.solve đã
       làm vậy qua sol.contact + lift), jump detection bật, làm mượt xoay ≤0.5.
     · Idle: tắt khoá chân (chân đứng yên sẵn, khoá chỉ thêm rung), làm mượt ≤0.25;
       dao động thở ~0.3 Hz đi qua được bộ lọc One-Euro (low-pass, fmin 1.5 Hz) và
       Gauss σ nhỏ — KHÔNG dùng Hampel mạnh lên ngực.
     · Attack: làm mượt ≤0.5 để cú đòn không bị cùn. */
  function stateAwareSolveOpts(state, base = {}) {
    const cap = (v, m) => Math.min(v ?? 0.75, m);
    const out = { opts: { ...base }, notes: [] };
    if (state === 'run') {
      out.opts = { ...base, jump: true, footLock: true, root: base.root || 'feet', smoothSigma: cap(base.smoothSigma, 0.5) };
      out.notes.push('Run: giữ pha bay — khoá chân chỉ trong frame chạm đất, jump detection bật, làm mượt xoay ≤0.5.');
    } else if (state === 'idle') {
      out.opts = { ...base, jump: false, footLock: false, smoothSigma: cap(base.smoothSigma, 0.25) };
      out.notes.push('Idle: giữ nhịp thở — tắt khoá chân, làm mượt ≤0.25 (dao động thở ~0.3 Hz qua được low-pass).');
    } else if (state === 'attack') {
      out.opts = { ...base, jump: true, footLock: true, smoothSigma: cap(base.smoothSigma, 0.5) };
      out.notes.push('Attack: giữ cú đòn sắc — làm mượt xoay ≤0.5, không lọc mạnh đoạn tăng tốc.');
    } else if (state === 'walk') {
      out.opts = { ...base, jump: true, footLock: true };
      out.notes.push('Walk: khoá chân + lăn gót→mũi (footLockV2) theo pha chạm đất.');
    } else {
      out.notes.push('Trạng thái ' + state + ': dùng tuỳ chọn giải mặc định.');
    }
    return out;
  }
  /* giải có nhận biết trạng thái: tự detect nếu không truyền state */
  function solveWithState(sc, tk, state, baseOpts = {}) {
    need(SOLVE, 'SOLVE');
    const det = state ? { state, confidence: null, features: stateFeatures(tk) } : detectState(tk);
    const { opts, notes } = stateAwareSolveOpts(det.state, baseOpts);
    const sol = SOLVE.solve(sc, tk, { ...opts, name: baseOpts.name || ('Mocap_' + det.state) });
    return { sol, state: det.state, confidence: det.confidence, features: det.features, notes, opts };
  }
  /* hàng test đề xuất theo từng trạng thái (nhóm O) — đội test thêm vào 11_tests.js */
  function stateTestRows() {
    const R = (state, name, detail) => ({ group: 'O', name: '[' + STATE_LABEL[state] + '] ' + name, value: '(đề xuất)', status: 'INFO', detail });
    return [
      R('idle', 'detectState(mẫu idle) = idle', 'mẫu synth2 idle, confidence ≥ 0.6'),
      R('idle', 'giữ nhịp thở sau retarget ≥ 70%', 'animFeatures().breathAmpMm so với take'),
      R('idle', 'dồn trọng tâm ≥ 20 mm', 'hipShiftMm trên take'),
      R('walk', 'detectState(mẫu walk) = walk', 'mẫu MOCAP.synth walk'),
      R('walk', 'tay–chân ngược pha (r < -0.3)', 'armLegCorr trên take'),
      R('walk', 'lăn bàn chân gót→mũi ≥ 20°', 'footPitchRange trên take'),
      R('run', 'detectState(mẫu run) = run', 'mẫu synth2 run, pha bay > 8%'),
      R('run', 'giữ pha bay sau retarget ≥ 80%', 'animFeatures().flightFrac so với take'),
      R('run', 'nghiêng thân 5–25°', 'torsoLeanMean trên take'),
      R('attack', 'detectState(mẫu punch) = attack', 'mẫu synth2 punch'),
      R('attack', 'đủ 3 pha lấy đà → đòn → thu', 'attackPhases trên take'),
      R('attack', 'tốc độ cổ tay tối đa ≥ 2 m/s', 'wristSpeedMax trên take'),
      R('jump', 'thời gian bay ≥ 0.15 s', 'mẫu MOCAP.synth jump'),
      R('squat', 'độ sâu hạ hông ≥ 150 mm', 'mẫu MOCAP.synth squat'),
      R('kick', 'độ cao chân đá ≥ 0.3 m', 'mẫu MOCAP.synth kick'),
      R('turn', 'tổng góc xoay vai ≥ 300°', 'mẫu MOCAP.synth turn'),
      R('bow', 'gập thân tối đa ≥ 25° rồi trở về thẳng', 'mẫu synth2 bow'),
      R('dance', 'nhún theo nhịp ≥ 15 mm', 'mẫu synth2 dance'),
      R('sit', 'gập gối trung bình ≥ 60°', 'mẫu synth2 sit'),
      R('climb', 'tay với cao ≥ 30% frame', 'mẫu synth2 climb'),
      R('meditate', 'gần như bất động + thở ≥ 2 mm', 'mẫu synth2 meditate'),
      R('wave', 'tay giơ cao ≥ 40% frame', 'mẫu MOCAP.synth wave'),
      R('idle', 'detectStateWindows chia đúng đoạn', 'video nối idle→walk→run: timeline 3 đoạn'),
      R('walk', 'nối đoạn: giật ở chỗ nối < 2× nền', 'seamJerk trên video dài > 20 s'),
    ];
  }

  /* ================= 9 · VIDEO DÀI > 20 s: xử lý theo đoạn (chunk) =================
     Mỗi đoạn = chunkSec giây + chồng lấn overlapSec ở 2 biên (mặc định 5 s / 0.5 s).
     Nối: chỉ giữ phần lõi của mỗi đoạn, vùng chồng lấn pha trộn smoothstep giữa đuôi
     đoạn trước và đầu đoạn sau → không giật ở chỗ nối. Bộ nhớ: take của từng đoạn
     được giải phóng sau khi gộp (trừ khi opts.keepChunks), chỉ giữ take tổng + clip
     từng đoạn (clip do UI tạo trong onChunk). Take tổng là Float32Array gọn
     (~0.7 MB cho 60 s @ 30 fps) — RAM nặng nằm ở giải mã video + detector, không
     phải ở take. */
  function chunkBounds(duration, chunkSec = 5, overlapSec = 0.5) {
    const N = Math.max(1, Math.ceil(duration / chunkSec)), out = [];
    for (let i = 0; i < N; i++) out.push({ index: i, t0: Math.max(0, i * chunkSec - overlapSec), t1: Math.min(duration, (i + 1) * chunkSec + overlapSec) });
    return out;
  }
  /* gộp mảng phẳng theo frame: master[f0..f1] ← chunk[cL0..]; vùng chồng lấn pha blend */
  function mergeFlat(mArr, cArr, ch, f0, f1, cL0, blendN, blend) {
    if (blendN > 0 && blend) {
      for (let j = 0; j < blendN; j++) { const f = f0 - blendN + j, lf = cL0 - blendN + j;
        if (f < 0 || lf < 0 || lf * ch + ch > cArr.length) continue;
        const w = M.smooth01((j + 1) / (blendN + 1));
        for (let c = 0; c < ch; c++) { const mi = f * ch + c, ci = lf * ch + c; mArr[mi] = mArr[mi] * (1 - w) + cArr[ci] * w; } }
    }
    for (let f = f0; f <= f1; f++) { const lf = cL0 + (f - f0);
      if (lf < 0 || lf * ch + ch > cArr.length) continue;
      for (let c = 0; c < ch; c++) mArr[f * ch + c] = cArr[lf * ch + c]; }
  }
  function createStitcher(fps, totalSec, chunkSec, overlapSec) {
    need(MOCAP, 'MOCAP');
    const nTotal = Math.max(2, Math.round(totalSec * fps) + 1);
    const master = MOCAP.newTake(nTotal, fps, 'long');
    let mHands = null, mFace = null;
    const seams = []; let framesDone = 0;
    function append(chunk, i) {
      const coreT0 = i === 0 ? 0 : i * chunkSec;
      const coreT1 = Math.min((i + 1) * chunkSec, totalSec);
      const f0 = Math.round(coreT0 * fps), f1 = Math.min(nTotal - 1, Math.round(coreT1 * fps));
      const blendN = i === 0 ? 0 : Math.round(overlapSec * fps);
      const tk = chunk.take; if (!tk) throw new Error('Chunk thiếu take');
      const cL0 = Math.round((coreT0 - chunk.t0) * fps);
      mergeFlat(master.w, tk.w, 33 * 3, f0, f1, cL0, blendN, true);
      mergeFlat(master.img, tk.img, 33 * 2, f0, f1, cL0, blendN, true);
      mergeFlat(master.vis, tk.vis, 33, f0, f1, cL0, blendN, true);
      mergeFlat(master.ok, tk.ok, 1, f0, f1, cL0, 0, false);
      master.aspect = tk.aspect;
      if (chunk.hands) { if (!mHands) mHands = newHandTake(nTotal, fps);
        mergeFlat(mHands.w, chunk.hands.w, 2 * 21 * 3, f0, f1, cL0, blendN, true);
        mergeFlat(mHands.img, chunk.hands.img, 2 * 21 * 2, f0, f1, cL0, blendN, true);
        mergeFlat(mHands.conf, chunk.hands.conf, 2, f0, f1, cL0, blendN, true);
        mergeFlat(mHands.curl, chunk.hands.curl, 2 * 5 * 3, f0, f1, cL0, blendN, true);
        mergeFlat(mHands.spread, chunk.hands.spread, 2, f0, f1, cL0, blendN, true);
        mergeFlat(mHands.palm, chunk.hands.palm, 2 * 3, f0, f1, cL0, blendN, true);
        mergeFlat(mHands.dir, chunk.hands.dir, 2 * 3, f0, f1, cL0, blendN, true);
        mergeFlat(mHands.present, chunk.hands.present, 2, f0, f1, cL0, 0, false); }
      if (chunk.face) { if (!mFace) mFace = newFaceTake(nTotal, fps);
        mergeFlat(mFace.euler, chunk.face.euler, 3, f0, f1, cL0, blendN, true);
        mergeFlat(mFace.nose, chunk.face.nose, 2, f0, f1, cL0, blendN, true);
        for (const key of ['jaw', 'blinkL', 'blinkR', 'smile', 'conf']) mergeFlat(mFace[key], chunk.face[key], 1, f0, f1, cL0, blendN, true);
        mergeFlat(mFace.present, chunk.face.present, 1, f0, f1, cL0, 0, false); }
      if (i > 0 && f0 > 0) { // đo giật ở chỗ nối sau khi pha trộn
        let jump = 0; for (let j = 0; j < 33; j++) jump = Math.max(jump, M.dist(MOCAP.get(master, f0, j), MOCAP.get(master, f0 - 1, j)));
        seams.push({ frame: f0, time: +(f0 / fps).toFixed(2), jumpMm: +(jump * 1000).toFixed(1) });
      }
      framesDone = Math.max(framesDone, f1 + 1);
    }
    function finish() {
      const jumps = [];
      for (let f = 1; f < framesDone; f++) { let m = 0; for (let j = 0; j < 33; j++) m = Math.max(m, M.dist(MOCAP.get(master, f, j), MOCAP.get(master, f - 1, j))); jumps.push(m * 1000); }
      const base = jumps.length ? M.median(jumps) : 0;
      const localBase = f => { const w = Math.max(1, Math.round(fps)), lo = Math.max(0, f - 1 - w), hi = Math.min(jumps.length - 1, f - 1 + w);
        const seg = jumps.slice(lo, hi + 1); return seg.length ? M.median(seg) : base; };
      const ss = seams.map(s => { const lb = localBase(s.frame);
        return { ...s, baselineMm: +lb.toFixed(1), globalBaselineMm: +base.toFixed(1), ratio: lb > 0 ? +(s.jumpMm / lb).toFixed(2) : 1,
          status: s.jumpMm < Math.max(lb * 2, 5) ? 'PASS' : s.jumpMm < Math.max(lb * 4, 15) ? 'WARN' : 'FAIL' }; });
      master.n = framesDone;
      if (mHands) mHands.n = framesDone; if (mFace) mFace.n = framesDone;
      return { take: master, hands: mHands, face: mFace, seams: ss, framesDone, baselineMm: +base.toFixed(1) };
    }
    return { nTotal, append, finish, get framesDone() { return framesDone; } };
  }
  /* đo độ giật ở các frame nối trên 1 take đã xong (độc lập với stitcher) */
  // Độ giật ở chỗ nối so với BASELINE CỤC BỘ (±1 s quanh chỗ nối): video thật có đoạn nhanh
  // (đá, xoay) xen đoạn chậm — baseline toàn cục (trung vị cả take) nhận nhầm chuyển động
  // nhanh thật thành lỗi nối (vd. đoạn đá 4–6 s: mọi frame đều nhảy 400–780 mm).
  function seamJerk(take, seamFrames) {
    const jumps = [];
    for (let f = 1; f < take.n; f++) { let m = 0; for (let j = 0; j < 33; j++) m = Math.max(m, M.dist(MOCAP.get(take, f, j), MOCAP.get(take, f - 1, j))); jumps.push(m * 1000); }
    const base = jumps.length ? M.median(jumps) : 0;
    const localBase = f => { const w = Math.max(1, Math.round(take.fps)), lo = Math.max(0, f - 1 - w), hi = Math.min(jumps.length - 1, f - 1 + w);
      const seg = jumps.slice(lo, hi + 1); return seg.length ? M.median(seg) : base; };
    return (seamFrames || []).map(f => { const s = f > 0 && f < take.n ? jumps[f - 1] : 0; const lb = localBase(f);
      return { frame: f, time: +(f / take.fps).toFixed(2), jumpMm: +s.toFixed(1), baselineMm: +lb.toFixed(1), globalBaselineMm: +base.toFixed(1),
        ratio: lb > 0 ? +(s / lb).toFixed(2) : 1, status: s < Math.max(lb * 2, 5) ? 'PASS' : s < Math.max(lb * 4, 15) ? 'WARN' : 'FAIL' }; });
  }
  /* Xử lý video dài theo đoạn. opts: {chunkSec=5, overlapSec=0.5, fps, model, delegate,
     customModel, hands, face, onChunk(chunk,i,N) (awaited — UI giải clip từng đoạn ở đây),
     keepChunks=false}. onProgress({chunk, chunks, pct, step, etaSec, framesDone, totalFrames}).
     Hủy (signal.aborted): ném lỗi có .partial = {chunksDone, take, seams} — các đoạn
     đã xong vẫn giữ được (clip đã thêm qua onChunk + take đã gộp tới đó). */
  async function processLongVideo(video, opts = {}, onProgress, log = () => {}, signal) {
    const D = video.duration;
    if (!D || !isFinite(D) || D <= 0) throw new Error('Video chưa có thời lượng (metadata chưa tải)');
    const fps = opts.fps || 30, chunkSec = opts.chunkSec || 5, overlapSec = opts.overlapSec ?? 0.5;
    const bounds = chunkBounds(D, chunkSec, overlapSec), N = bounds.length;
    const tStart = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const elapsed = () => ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart) / 1000;
    const stitcher = createStitcher(fps, D, chunkSec, overlapSec);
    let poseOk = 0, handFrames = 0, faceFrames = 0;
    const chunksMeta = [];
    const progress = (chunk, pct, step) => onProgress && onProgress({ chunk, chunks: N, pct: +pct.toFixed(3), step,
      etaSec: pct > 0.01 ? +((elapsed() * (1 - pct) / pct).toFixed(1)) : null, framesDone: stitcher.framesDone, totalFrames: stitcher.nTotal });
    for (let i = 0; i < N; i++) {
      if (signal && signal.aborted) { const fin = stitcher.finish();
        const err = new Error('Đã dừng ở đoạn ' + (i + 1) + '/' + N + ' (giữ lại ' + i + ' đoạn đã xong)');
        err.partial = { chunksDone: i, take: fin.take, hands: fin.hands, face: fin.face, seams: fin.seams }; throw err; }
      const { t0, t1 } = bounds[i];
      progress(i, i / N, 'Đang phân tích đoạn ' + (i + 1) + '/' + N + ' (' + t0.toFixed(1) + '–' + t1.toFixed(1) + ' s)');
      let r;
      try {
        r = await runVideoFull(video, { ...opts, start: t0, end: t1 },
          (k, n) => progress(i, (i + (k + 1) / n) / N, 'Đoạn ' + (i + 1) + '/' + N + ' — frame ' + (k + 1) + '/' + n), log, signal);
      } catch (e) { // hủy giữa đoạn: giữ lại các đoạn đã xong (phần take của đoạn đang dở thì bỏ)
        if (signal && signal.aborted) { const fin0 = stitcher.finish();
          const err = new Error('Đã dừng ở đoạn ' + (i + 1) + '/' + N + ' (giữ lại ' + i + ' đoạn đã xong)');
          err.partial = { chunksDone: i, take: fin0.take, hands: fin0.hands, face: fin0.face, seams: fin0.seams }; throw err; }
        throw e; }
      poseOk += r.stats.poseOk; handFrames += r.stats.handFrames; faceFrames += r.stats.faceFrames;
      const chunkRec = { take: r.take, hands: r.hands, face: r.face, t0, t1, index: i };
      if (opts.onChunk) { try { await opts.onChunk(chunkRec, i, N); } catch (e) { log('onChunk đoạn ' + (i + 1) + ' lỗi: ' + e.message); } }
      stitcher.append(chunkRec, i);
      chunksMeta.push({ index: i, t0: +t0.toFixed(2), t1: +t1.toFixed(2), frames: r.take.n, poseOk: r.stats.poseOk });
      if (!opts.keepChunks) { chunkRec.take = null; chunkRec.hands = null; chunkRec.face = null; } // giải phóng đoạn
      progress(i + 1, (i + 1) / N, 'Xong đoạn ' + (i + 1) + '/' + N);
      log('Video dài: xong đoạn ' + (i + 1) + '/' + N + ' (' + r.take.n + ' frame, Pose thấy ' + r.stats.poseOk + ')');
    }
    const fin = stitcher.finish();
    const seconds = elapsed(), totalFrames = fin.take.n;
    // ĐẾM TRÊN TAKE ĐÃ GỘP (không cộng dồn theo đoạn: frame chồng lấn xuất hiện ở 2 đoạn
    // nên cộng dồn cho poseOkFrac > 1 — lỗi đã gặp: 471/392 = 1.202)
    let okCount = 0; for (let k = 0; k < fin.take.n; k++) okCount += fin.take.ok[k] ? 1 : 0;
    let handOk = 0, faceOk = 0;
    if (fin.hands) for (let k = 0; k < fin.hands.n; k++) if (fin.hands.present[k * 2] || fin.hands.present[k * 2 + 1]) handOk++;
    if (fin.face) for (let k = 0; k < fin.face.n; k++) if (fin.face.present[k]) faceOk++;
    const bytes = fin.take.w.byteLength + fin.take.img.byteLength + fin.take.vis.byteLength + fin.take.ok.byteLength
      + (fin.hands ? fin.hands.w.byteLength + fin.hands.img.byteLength + fin.hands.curl.byteLength : 0)
      + (fin.face ? fin.face.euler.byteLength : 0);
    return { take: fin.take, hands: fin.hands, face: fin.face, seams: fin.seams, chunks: chunksMeta,
      stats: { totalFrames, extractedFrames: okCount, framesPerSec: +(totalFrames / Math.max(seconds, 0.01)).toFixed(2),
        seconds: +seconds.toFixed(1), chunks: N, chunkSec, overlapSec, estRamMB: +(bytes / 1048576 + 0.5).toFixed(2),
        poseOkFrac: +(okCount / Math.max(totalFrames, 1)).toFixed(3), handFrames: handOk, faceFrames: faceOk } };
  }

  /* ================= 7 · TỰ KIỂM (cho đội test) ================= */
  function selfCheck() {
    const out = [];
    const chk = (name, value, status, detail = '') => out.push({ name, value, status, detail });
    try { // tay: bàn tay mở (các đốt thẳng hàng) → curl ≈ 0; nắm (gập 90°) → curl cao
      // bàn tay mở: 5 ngón thẳng theo +Y từ cổ tay (cổ tay ở giữa, x=0.06)
      const mkOpen = () => { const p = [[0.06, 0, 0]]; for (let f = 0; f < 5; f++) for (let j = 1; j <= 4; j++) p.push([0.03 * f, 0.05 * j, 0]); return p; };
      // nắm đấm: mỗi đốt gập ~90° (vuông góc với đốt trước)
      const mkFist = () => { const p = [[0, 0, 0]]; for (let f = 0; f < 5; f++) p.push([0.03 * f, 0.05, 0], [0.03 * f, 0.03, -0.05], [0.03 * f, -0.02, -0.03], [0.03 * f, -0.04, -0.08]); return p; };
      const fo = handFrameFromPoints(mkOpen()), ff = handFrameFromPoints(mkFist());
      const meanCurl = fr => FINGERS.reduce((s, f) => s + fr.curl[f].reduce((a, b) => a + b, 0) / 3, 0) / 5;
      chk('tay: bàn tay mở → curl TB', +meanCurl(fo).toFixed(3), meanCurl(fo) < 0.15 ? 'PASS' : 'FAIL', 'kỳ vọng < 0.15');
      chk('tay: nắm đấm → curl TB', +meanCurl(ff).toFixed(3), meanCurl(ff) > 0.5 ? 'PASS' : 'FAIL', 'kỳ vọng > 0.5');
    } catch (e) { chk('tay: curl', 0, 'FAIL', e.message); }
    try { // đầu: ma trận đơn vị → 0°; xoay Y 30° → yaw 30°
      const e0 = headEulerFromMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      chk('đầu: ma trận đơn vị → euler', e0.map(v => +v.toFixed(1)).join(','), Math.max(...e0.map(Math.abs)) < 0.5 ? 'PASS' : 'FAIL', 'kỳ vọng 0,0,0');
      const c = Math.cos(30 * M.D2R), s = Math.sin(30 * M.D2R);
      const e1 = headEulerFromMatrix([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); // cột-major của Ry(30°)
      chk('đầu: xoay Y 30° → yaw', +e1[1].toFixed(1), Math.abs(Math.abs(e1[1]) - 30) < 1 ? 'PASS' : 'FAIL', 'kỳ vọng ±30');
    } catch (e) { chk('đầu: euler', 0, 'FAIL', e.message); }
    try { // despike: 1 điểm nhảy 0.5 m trong chuỗi phẳng → bị gỡ
      const tk = MOCAP.newTake(11, 30, 'test'); for (let k = 0; k < 11; k++) { MOCAP.set(tk, k, 15, [0.1 * k, 1, 0]); tk.ok[k] = 1; tk.vis[k * 33 + 15] = 1; }
      MOCAP.set(tk, 5, 15, [0.5 + 0.5, 1, 0]);
      const r = despike(tk, { jumpThr: 0.12 });
      const after = MOCAP.get(tk, 5, 15)[0];
      chk('lọc: despike gỡ điểm nhảy', r.removed, r.removed >= 1 && Math.abs(after - 0.5) < 0.05 ? 'PASS' : 'FAIL', 'sau lọc x(5)=' + after.toFixed(3) + ' (kỳ vọng ~0.5)');
    } catch (e) { chk('lọc: despike', 0, 'FAIL', e.message); }
    try { // nội suy vận tốc: đường parabol, mất 3 frame giữa → sai số < nội suy tuyến tính
      const mk = () => { const tk = MOCAP.newTake(11, 30, 'test');
        for (let k = 0; k < 11; k++) { MOCAP.set(tk, k, 15, [0.01 * k * k, 1, 0]); tk.ok[k] = 1; tk.vis[k * 33 + 15] = 1; } return tk; };
      const truth = k => 0.01 * k * k;
      const a = mk(), b = mk();
      for (const q of [4, 5, 6]) { a.ok[q] = 0; a.vis[q * 33 + 15] = 0; b.ok[q] = 0; b.vis[q * 33 + 15] = 0; }
      fillGapsVelocity(a, { maxGap: 10 });
      MOCAP.clean(b, { smooth: false }); // tuyến tính (clean có lấp tuyến tính)
      const err = tk => Math.max(...[4, 5, 6].map(q => Math.abs(MOCAP.get(tk, q, 15)[0] - truth(q))));
      chk('nội suy: sai số Hermite vs tuyến tính', +err(a).toFixed(4) + ' vs ' + +err(b).toFixed(4), err(a) <= err(b) ? 'PASS' : 'FAIL', 'parabol, mất frame 4–6');
    } catch (e) { chk('nội suy: vận tốc', 0, 'FAIL', e.message); }
    try { // làm mượt giảm rung: nhiễu sin tần số cao → jitter giảm sau euro
      const tk = MOCAP.newTake(61, 30, 'test');
      for (let k = 0; k < 61; k++) { MOCAP.set(tk, k, 15, [0.5 + 0.02 * Math.sin(k * 1.7), 1, 0]); tk.ok[k] = 1; tk.vis[k * 33 + 15] = 1; }
      const j0 = jitter(tk); oneEuroFilter(tk, { minCutoff: 1.0, beta: 0.3 }); const j1 = jitter(tk);
      chk('làm mượt: jitter trước → sau (One Euro)', +j0.toFixed(5) + ' → ' + +j1.toFixed(5), j1 < j0 * 0.8 ? 'PASS' : 'FAIL', 'kỳ vọng giảm ≥ 20%');
    } catch (e) { chk('làm mượt: jitter', 0, 'FAIL', e.message); }
    if (typeof MOCAP !== 'undefined' && typeof SK !== 'undefined') {
      try { // hiệu chuẩn trên mẫu walk (rig 1.78 m) → chiều cao đo được ~1.6–2.0 m
        const tk = MOCAP.synth('walk', { seed: 11 });
        const c = calibrate(tk, { rigH: 1.78 });
        chk('hiệu chuẩn: chiều cao mẫu walk', c.heightM + ' m', c.heightM > 1.5 && c.heightM < 2.1 ? 'PASS' : 'FAIL', 'scale về rig 1.78 m = ' + c.scaleToRig);
      } catch (e) { chk('hiệu chuẩn', 0, 'FAIL', e.message); }
      try { // synth2: 5 mẫu đều có frame + thấy người
        for (const kind of KINDS2) { const tk = synth2(kind, { seed: 3 });
          const ok = tk.ok.reduce((s, v) => s + v, 0);
          chk('mẫu mới: ' + kind, tk.n + ' frame, thấy ' + ok + '/' + tk.n, tk.n > 10 && ok === tk.n ? 'PASS' : 'FAIL', KIND_LABEL[kind]); }
      } catch (e) { chk('mẫu mới: synth2', 0, 'FAIL', e.message); }
      try { // trim + stepFrame
        const tk = MOCAP.synth('walk', { seed: 5 });
        const tr = trimTake(tk, 10, 29);
        chk('cắt: trimTake 10..29', tr.n + ' frame', tr.n === 20 ? 'PASS' : 'FAIL', '');
        chk('bước frame: stepFrame', stepFrame(0, -1, tr.n) + '/' + stepFrame(tr.n - 1, 1, tr.n), stepFrame(0, -1, tr.n) === 0 && stepFrame(tr.n - 1, 1, tr.n) === tr.n - 1 ? 'PASS' : 'FAIL', 'kẹp 2 đầu');
      } catch (e) { chk('cắt/bước frame', 0, 'FAIL', e.message); }
      try { // trạng thái: phân loại đúng trên mẫu (walk có sẵn + synth2 mới)
        const dw = MOCAP.synth('walk', { seed: 11 });
        const dd = detectState(dw);
        chk('trạng thái: mẫu walk → walk', dd.state + ' (' + dd.confidence.toFixed(2) + ')', dd.state === 'walk' ? 'PASS' : 'FAIL', 'điểm walk=' + dd.scores.walk.toFixed(2));
        for (const [kind, want] of [['idle', 'idle'], ['run', 'run'], ['punch', 'attack'], ['bow', 'bow'], ['meditate', 'meditate'], ['dance', 'dance'], ['climb', 'climb']]) {
          const tk = synth2(kind, { seed: 3 }); const d = detectState(tk);
          chk('trạng thái: ' + kind + ' → ' + want, d.state + ' (' + d.confidence.toFixed(2) + ')', d.state === want ? 'PASS' : 'FAIL', 'điểm ' + want + '=' + (d.scores[want] ?? 0).toFixed(2));
        }
      } catch (e) { chk('trạng thái: detectState', 0, 'FAIL', e.message); }
      try { // nối đoạn: cắt mẫu walk thành 2 chunk chồng 0.5 s rồi nối lại
        const tk = MOCAP.synth('walk', { seed: 5 }); const fps = tk.fps, D = tk.n / fps;
        const st = createStitcher(fps, D, 1.0, 0.5);
        const c0 = trimTake(tk, 0, Math.round(1.5 * fps)), c1 = trimTake(tk, Math.round(0.5 * fps), tk.n - 1);
        st.append({ take: c0, hands: null, face: null, t0: 0, t1: 1.5 }, 0);
        st.append({ take: c1, hands: null, face: null, t0: 0.5, t1: D }, 1);
        const fin = st.finish();
        chk('nối đoạn: số frame sau nối', fin.take.n + ' (gốc ' + tk.n + ')', Math.abs(fin.take.n - tk.n) <= 2 ? 'PASS' : 'FAIL', 'chunk 1.0 s + chồng 0.5 s');
        const sj = fin.seams[0];
        chk('nối đoạn: giật ở chỗ nối', sj ? sj.jumpMm + ' mm (nền ' + sj.baselineMm + ' mm) ' + sj.status : 'không có seam', sj && sj.status !== 'FAIL' ? 'PASS' : 'FAIL', 'ngưỡng PASS < 2× nền');
      } catch (e) { chk('nối đoạn: stitcher', 0, 'FAIL', e.message); }
      try { // chất lượng theo trạng thái: walk phải có tay–chân ngược pha, run giữ pha bay
        const tk = MOCAP.synth('walk', { seed: 11 }); const rows = stateQuality(null, tk, null, null, 'walk');
        const ph = rows.find(r => r[0].includes('tay'));
        chk('chất lượng walk: tay–chân ngược pha', ph ? ph[1] + ' ' + ph[2] : 'không có hàng', ph && ph[2] !== 'FAIL' ? 'PASS' : 'FAIL', 'r kỳ vọng < -0.3');
        const tr = synth2('run', { seed: 3 }); const rr = stateQuality(null, tr, null, null, 'run');
        const fl = rr.find(r => r[0].includes('pha bay'));
        chk('chất lượng run: pha bay', fl ? fl[1] + ' ' + fl[2] : 'không có hàng', fl && fl[2] !== 'FAIL' ? 'PASS' : 'FAIL', 'pha bay kỳ vọng ≥ 8%');
      } catch (e) { chk('chất lượng theo trạng thái', 0, 'FAIL', e.message); }
    } else { chk('hiệu chuẩn/synth2/trim', 0, 'SKIP', 'cần MOCAP + SK (chạy trong trang)'); }
    const pass = out.filter(c => c.status === 'PASS').length, fail = out.filter(c => c.status === 'FAIL').length;
    return { checks: out, pass, fail, skip: out.filter(c => c.status === 'SKIP').length, total: out.length };
  }

  return { VERSION, MP_VER, MODELS, FINGERS, HAND_FINGERS, HAND_CONNECT, KINDS2, KIND_LABEL,
    handFrameFromPoints, newHandTake, storeHand, handAt, fingerCurlMean,
    loadHands, detectHandsAt, headEulerFromMatrix, blendValue, newFaceTake, storeFace, faceAt, loadFace, detectFaceAt,
    runVideoFull, runVideoHands, runVideoFace, recordLive,
    jointConfidence, weakJoints, confColor, fillGapsVelocity, oneEuroFilter, kalmanFilter, despike, smooth, jitter,
    trimTake, trimByTime, trimHandTake, trimFaceTake, changeSpeed, resampleHandTake, resampleFaceTake, stepFrame, batchVideos,
    calibrate, restYaw, detectRestPose, footRollPhase, footLockV2, applyHandsToClip, applyHeadToClip, mocapToBVH,
    overlayHands3D, overlayHands2D, headArrow, synth2,
    STATES, STATE_LABEL, stateOfKind, stateFeatures, stateScores, detectState, detectStateWindows,
    stateQuality, animFeatures, stateAwareSolveOpts, solveWithState, stateTestRows,
    chunkBounds, createStitcher, seamJerk, processLongVideo,
    selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MOCAP2 = MOCAP2;
