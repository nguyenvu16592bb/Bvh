"use strict";
/* ===================================================================================
   169_model_registry.js — MODEL REGISTRY (§19) — Đội 169/170
   Module MODELREGISTRY — logic thuần, KHÔNG chạm DOM. Registry thật, thay thế
   được model, KHÔNG khóa 1 nhà cung cấp.

   DÙNG LẠI (không viết lại):
     · 135 backends()/backendStatus() (src/135_videomocap.js:310-316) — 5 backend,
       chỉ MediaPipe implemented. Registry này BAO 5 id đó + MoveNet, giữ nguyên
       kết luận "chỉ MediaPipe có code thật".
     · 107 checkMediaPipe()/mpStatus() (src/107_mocap.js:910-940) — fetch HEAD
       CDN jsDelivr + Google Storage, trả reachable + reason. Mọi lần "check"
       MediaPipe ở đây đều ỦY QUYỀN cho MOCAPX.checkMediaPipe(), không tự HEAD
       lại bundle/model (chỉ HEAD thêm 1 lần để lấy content-length khi cần đo
       dung lượng model — có thì ghi, không có thì null, không bịa).
     · 06 loadMP(model, delegate, log, customModel) — GPU rớt về CPU khi lỗi.
     · 136:225 — mẫu disable nút chạy khi backend chưa reachable.

   QUY TẮC CHỐNG GIẢ LẬP AI (bắt buộc, giữ quy tắc 135):
     · Một backend chỉ được báo CONNECTED khi check của nó đã PASS trong phiên
       này (status.lastCheckedAt + checkPassed). Chưa check / check FAIL /
       chưa cấu hình → NOT CONNECTED, nút chạy bị disable ở UI (170).
     · Backend chưa có code inference (implemented:false) thì KHÔNG BAO GIỜ
       thành CONNECTED — kể cả khi model URL của nó HEAD trả 200 (URL tới được
       chưa phải là "đã nối model"). Trạng thái đó ghi rõ lý do + hướng dẫn.
     · Không mạng → lỗi rõ (reason từ checkMediaPipe), không chạy giả.
     · Benchmark CHỈ có số khi inference thật đã chạy: benchmarkSummary() trả
       null khi 0 lần chạy thật; recordInference() chỉ nhận số đo ms thật do
       caller đo bằng performance.now()/Date.now() quanh lần chạy thật.
     · CẤM: không gọi 98.solveTwoBoneFixB (sai); không gọi VIDMOCAPX.* (file
       123/124 chết, không được nạp); không ghi đè video gốc, không xóa file
       nguồn (module này không chạm file hệ thống nào).
   CDN trong trình duyệt VM: fetch có thể lỗi qua proxy tunnel (curl vẫn 200)
   — check trả về đúng lỗi đó, ghi rõ "cần kiểm trên điện thoại thật".
   =================================================================================== */
const MODELREGISTRY = (() => {
  const VERSION = '19.0-modelregistry-1';
  const STATUS = {
    CONNECTED: 'connected',
    NOT_CONNECTED: 'not-connected',
    CHECKING: 'checking',
    ERROR: 'error',
    UNKNOWN: 'unknown',
  };
  const STATUS_LABEL = {
    connected: 'CONNECTED',
    'not-connected': 'NOT CONNECTED',
    checking: 'CHECKING…',
    error: 'ERROR',
    unknown: 'UNKNOWN',
  };
  const has = n => { try { switch (n) {
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'VIDEOMOCAP': return typeof VIDEOMOCAP !== 'undefined' ? VIDEOMOCAP : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const nowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const isoNow = () => new Date().toISOString();
  const clone = o => JSON.parse(JSON.stringify(o));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ================= 19.1 · ĐỊNH NGHĨA BACKEND ================= */
  /* modelUrl: URL file model để HEAD kiểm tra (null = user phải nhập URL thật
     của checkpoint trước khi check có ý nghĩa — không bịa URL checkpoint).
     docsUrl: trang chính thức để lấy model / đọc hướng dẫn (URL repo đã biết). */
  function defaultBackends() {
    return [
      {
        id: 'mediapipe', label: 'MediaPipe Pose Landmarker', provider: 'Google MediaPipe',
        version: '0.10.14 (tasks-vision)', kind: 'pose-3d',
        implemented: true, via: 'MOCAP.loadMP (06_mocap.js) + MOCAPX.checkMediaPipe (107_mocap.js)',
        bundleUrl: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs',
        modelUrl: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
        modelVariants: {
          lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
          full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
          heavy: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task',
        },
        docsUrl: 'https://developers.google.com/mediapipe/solutions/vision/pose_landmarker',
        keypoints: 33, output: 'world landmarks (m) + image landmarks (0..1)',
        requirements: ['Mạng tới CDN jsDelivr + Google Storage (kiểm bằng checkMediaPipe trước mỗi lần chạy)',
          'Trình duyệt hỗ trợ WebAssembly + WebGL (GPU delegate) hoặc CPU fallback'],
        setupSteps: [
          '1. Bấm "Kiểm tra" — registry gọi MOCAPX.checkMediaPipe() (HEAD bundle jsDelivr + model Google Storage).',
          '2. Cả 2 trả 200 → CONNECTED (CDN reachable). Chưa nạp model: loadState = not-loaded.',
          '3. Bấm "Nạp model" — gọi MOCAP.loadMP(model, delegate): GPU lỗi thì tự rớt về CPU (06_mocap.js:37).',
          '4. Nạp xong → loadState = loaded, mới được bấm "Chạy inference".',
        ],
        config: { model: 'full', delegate: 'auto', numPoses: 1, minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5, batchSize: 8, maxRetries: 2, retryBackoffMs: 500 },
        note: 'Backend duy nhất có code thật trong trang: 33 điểm, world landmarks (m). GPU delegate rớt về CPU khi lỗi.',
      },
      {
        id: 'rtmpose', label: 'RTMPose', provider: 'OpenMMLab / MMPose',
        version: 'rtmpose-m (MMPose)', kind: 'pose-2d',
        implemented: false, via: null,
        bundleUrl: null, modelUrl: null,
        docsUrl: 'https://github.com/open-mmlab/mmpose',
        keypoints: 17, output: 'keypoints 2D COCO 17 điểm (cần lift 2D→3D riêng, xem 165/166)',
        requirements: ['Checkpoint RTMPose dạng ONNX (export từ MMPose) + ONNX Runtime Web, hoặc chạy MMPose bằng Python ngoài trang',
          'URL checkpoint do user cung cấp (registry không bịa URL checkpoint)'],
        setupSteps: [
          '1. Tải/export checkpoint rtmpose-m ONNX từ MMPose model zoo (xem docsUrl).',
          '2. Đặt file .onnx lên host HTTPS của user, dán URL vào ô "Model URL" ở tab Registry.',
          '3. Bấm "Kiểm tra" — registry HEAD URL đó; 200 chỉ chứng minh file tới được, backend vẫn NOT CONNECTED vì chưa có code inference.',
          '4. Cần viết adapter mới (nạp ONNX Runtime Web + map 17 keypoints → 23 khớp studio) rồi đăng ký implemented=true — việc của vòng sau, không làm ở đây.',
        ],
        config: { model: 'rtmpose-m', delegate: 'auto', batchSize: 8, maxRetries: 2, retryBackoffMs: 500 },
        note: 'CHƯA HỖ TRỢ: chỉ có adapter interface (135 NOT_IMPLEMENTED.rtmpose), chưa tải model, chưa nối.',
      },
      {
        id: 'yolo', label: 'YOLO Pose', provider: 'Ultralytics',
        version: 'yolov8n-pose / yolo11n-pose', kind: 'pose-2d',
        implemented: false, via: null,
        bundleUrl: null, modelUrl: null,
        docsUrl: 'https://github.com/ultralytics/ultralytics',
        keypoints: 17, output: 'keypoints 2D COCO 17 điểm + bounding box (cần lift 2D→3D riêng)',
        requirements: ['Model YOLO-Pose dạng ONNX (export từ Ultralytics) + ONNX Runtime Web, hoặc chạy Ultralytics Python ngoài trang',
          'URL model do user cung cấp'],
        setupSteps: [
          '1. Export yolov8n-pose.pt → .onnx bằng Ultralytics (xem docsUrl).',
          '2. Đặt file .onnx lên host HTTPS, dán URL vào ô "Model URL".',
          '3. Bấm "Kiểm tra" — HEAD 200 chỉ chứng minh file tới được; backend vẫn NOT CONNECTED vì chưa có code inference.',
          '4. Cần viết adapter mới (ONNX Runtime Web + NMS + map keypoints) — việc của vòng sau.',
        ],
        config: { model: 'yolov8n-pose', delegate: 'auto', batchSize: 8, maxRetries: 2, retryBackoffMs: 500 },
        note: 'CHƯA HỖ TRỢ: chỉ có adapter interface (135 NOT_IMPLEMENTED.yolo), chưa tải model, chưa nối.',
      },
      {
        id: 'openpose', label: 'OpenPose-compatible', provider: 'CMU Perceptual Computing Lab',
        version: '1.7.0', kind: 'pose-2d',
        implemented: false, via: null,
        bundleUrl: null, modelUrl: null,
        docsUrl: 'https://github.com/CMU-Perceptual-Computing-Lab/openpose',
        keypoints: 25, output: 'keypoints 2D BODY_25 (cần lift 2D→3D riêng)',
        requirements: ['OpenPose là binary native (C++/CUDA) — KHÔNG chạy trong trình duyệt tĩnh; cần server hoặc chạy offline rồi import keypoints',
          'Model BODY_25 tải từ repo OpenPose'],
        setupSteps: [
          '1. Cài OpenPose trên máy có GPU (theo docsUrl) hoặc dùng service Python ngoài trang (xem 183/184).',
          '2. Chạy OpenPose trên video → xuất JSON keypoints BODY_25.',
          '3. Import JSON đó vào studio (đội import) — không có đường "nạp model OpenPose trong trang".',
          '4. Backend này trong registry chỉ để ghi trạng thái + hướng dẫn, không có nút "Nạp model".',
        ],
        config: { model: 'BODY_25', delegate: 'auto', batchSize: 8, maxRetries: 2, retryBackoffMs: 500 },
        note: 'CHƯA HỖ TRỢ: chỉ có adapter interface (135 NOT_IMPLEMENTED.openpose), chưa tải model, chưa nối.',
      },
      {
        id: 'smpl', label: 'SMPL / SMPL-X reconstruction', provider: 'MPI (SMPL-X)',
        version: 'SMPL 1.1 / SMPL-X', kind: 'mesh-3d',
        implemented: false, via: null,
        bundleUrl: null, modelUrl: null,
        docsUrl: 'https://smpl.is.tue.mpg.de',
        keypoints: null, output: 'tham số thân (pose + shape) → mesh 3D có khớp, không phải keypoints',
        requirements: ['File model SMPL/SMPL-X (cần đăng ký + đồng ý license trên smpl.is.tue.mpg.de)',
          'Engine ước tính SMPL từ ảnh/video (chạy Python ngoài trang) — không có bản trình duyệt'],
        setupSteps: [
          '1. Đăng ký lấy file model SMPL/SMPL-X trên smpl.is.tue.mpg.de (cần đồng ý license).',
          '2. Chạy engine SMPL (Python, ngoài trang) trên video → xuất tham số pose/shape.',
          '3. Import tham số đó vào studio (đội import) — không có đường nạp model SMPL trong trang.',
          '4. Backend này trong registry chỉ để ghi trạng thái + hướng dẫn.',
        ],
        config: { model: 'SMPL-X', delegate: 'auto', batchSize: 4, maxRetries: 2, retryBackoffMs: 500 },
        note: 'CHƯA HỖ TRỢ: chỉ có adapter interface (135 NOT_IMPLEMENTED.smpl), chưa có model SMPL, chưa nối.',
      },
      {
        id: 'movenet', label: 'MoveNet (SinglePose)', provider: 'Google / TensorFlow Hub',
        version: 'SinglePose Lightning / Thunder', kind: 'pose-2d',
        implemented: false, via: null,
        bundleUrl: null,
        modelUrl: 'https://tfhub.dev/google/movenet/singlepose/lightning/4',
        docsUrl: 'https://tfhub.dev/google/movenet/singlepose/lightning/4',
        keypoints: 17, output: 'keypoints 2D COCO 17 điểm (cần lift 2D→3D riêng)',
        requirements: ['TensorFlow.js + model MoveNet từ TF Hub (URL đã có sẵn ở modelUrl)',
          'Trình duyệt hỗ trợ WebGL (TFJS backend)'],
        setupSteps: [
          '1. Bấm "Kiểm tra" — registry HEAD modelUrl (TF Hub); 200 chỉ chứng minh trang model tới được.',
          '2. Backend vẫn NOT CONNECTED vì chưa có code inference (chưa nối TFJS + chưa map 17 keypoints).',
          '3. Cần viết adapter mới (TFJS + MoveNet detector + map keypoints) — việc của vòng sau.',
        ],
        config: { model: 'lightning', delegate: 'auto', batchSize: 8, maxRetries: 2, retryBackoffMs: 500 },
        note: 'CHƯA HỖ TRỢ: backend bổ sung của registry (không có trong 135) — có URL TF Hub thật nhưng chưa nối code inference.',
      },
    ];
  }

  /* ================= 19.2 · REGISTRY STATE ================= */
  const _defs = new Map();      // id -> def (bản sao riêng của registry)
  const _status = new Map();    // id -> {status, connected, checkPassed, reason, lastCheckedAt, detail, loadState, modelSizeMB}
  let _activeId = null;
  const _bench = new Map();     // id -> [{ms, frames, msPerFrame, fps, label, at}] — CHỈ số đo thật
  const PERSIST_KEY = 'carong_modelregistry_v1';

  function _freshStatus(id) {
    return { backendId: id, status: STATUS.NOT_CONNECTED, connected: false, checkPassed: false,
      reason: 'Chưa kiểm tra — bấm "Kiểm tra" để xác minh backend trước khi chạy.',
      lastCheckedAt: null, detail: null, loadState: 'not-loaded', modelSizeMB: null };
  }
  function _init() {
    for (const d of defaultBackends()) { _defs.set(d.id, clone(d)); _status.set(d.id, _freshStatus(d.id)); }
    _activeId = 'mediapipe';
    loadPersistedConfig();
  }
  function validateBackendDef(def) {
    const errors = [];
    if (!def || typeof def !== 'object') return { ok: false, errors: ['def phải là object'] };
    if (!def.id || typeof def.id !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/.test(def.id)) errors.push('id thiếu hoặc sai định dạng (chỉ a-z 0-9 _ -)');
    if (!def.label || typeof def.label !== 'string') errors.push('label thiếu');
    if (!def.provider || typeof def.provider !== 'string') errors.push('provider thiếu');
    if (!def.version || typeof def.version !== 'string') errors.push('version thiếu');
    if (typeof def.implemented !== 'boolean') errors.push('implemented phải là boolean');
    if (def.modelUrl != null && typeof def.modelUrl !== 'string') errors.push('modelUrl phải là string hoặc null');
    if (!Array.isArray(def.setupSteps) || !def.setupSteps.length) errors.push('setupSteps thiếu (backend phải có hướng dẫn cấu hình)');
    if (!def.config || typeof def.config !== 'object') errors.push('config thiếu');
    return { ok: errors.length === 0, errors };
  }
  function registerBackend(def) {
    const v = validateBackendDef(def);
    if (!v.ok) return { ok: false, errors: v.errors };
    if (_defs.has(def.id)) return { ok: false, errors: ['backend "' + def.id + '" đã tồn tại — dùng unregisterBackend trước hoặc setConfig để sửa'] };
    _defs.set(def.id, clone(def));
    _status.set(def.id, _freshStatus(def.id));
    return { ok: true, id: def.id };
  }
  function unregisterBackend(id) {
    if (!_defs.has(id)) return { ok: false, error: 'Không có backend "' + id + '"' };
    if (id === _activeId) _activeId = null;
    _defs.delete(id); _status.delete(id); _bench.delete(id);
    return { ok: true, id };
  }
  function getBackend(id) {
    const d = _defs.get(id);
    return d ? clone(d) : null;
  }
  function listBackends() {
    return [..._defs.values()].map(d => {
      const st = _status.get(d.id) || _freshStatus(d.id);
      return { ...clone(d), status: st.status, statusLabel: STATUS_LABEL[st.status],
        connected: st.connected, checkPassed: st.checkPassed, reason: st.reason,
        lastCheckedAt: st.lastCheckedAt, loadState: st.loadState, modelSizeMB: st.modelSizeMB,
        active: d.id === _activeId };
    });
  }
  function backendStatus(id) {
    const d = _defs.get(id);
    if (!d) return { ok: false, error: 'Không có backend "' + id + '" (có: ' + [..._defs.keys()].join(', ') + ')' };
    const st = _status.get(id) || _freshStatus(id);
    return { ok: true, ...clone(d), status: st.status, statusLabel: STATUS_LABEL[st.status],
      connected: st.connected, checkPassed: st.checkPassed, reason: st.reason,
      lastCheckedAt: st.lastCheckedAt, detail: st.detail, loadState: st.loadState,
      modelSizeMB: st.modelSizeMB, active: id === _activeId };
  }
  function setupGuide(id) {
    const d = _defs.get(id);
    if (!d) return { ok: false, error: 'Không có backend "' + id + '"' };
    const st = _status.get(id);
    return { ok: true, id: d.id, label: d.label, provider: d.provider, version: d.version,
      implemented: d.implemented, status: st.status, statusLabel: STATUS_LABEL[st.status],
      modelUrl: d.modelUrl, bundleUrl: d.bundleUrl, docsUrl: d.docsUrl,
      requirements: d.requirements.slice(), steps: d.setupSteps.slice(),
      note: d.note,
      canRun: st.connected && d.implemented,
      runBlockedReason: !d.implemented ? 'Backend chưa có code inference trong trang — xem hướng dẫn bên dưới.'
        : !st.connected ? 'Backend chưa CONNECTED — bấm "Kiểm tra" và chờ check PASS trước khi chạy.'
        : null };
  }

  /* ================= 19.3 · CONFIG + GPU/CPU ================= */
  const DELEGATES = ['auto', 'GPU', 'CPU'];
  const MP_MODELS = ['lite', 'full', 'heavy'];
  function setConfig(id, patch) {
    const d = _defs.get(id);
    if (!d) return { ok: false, error: 'Không có backend "' + id + '"' };
    if (!patch || typeof patch !== 'object') return { ok: false, error: 'patch phải là object' };
    const errors = [];
    if (patch.delegate !== undefined && !DELEGATES.includes(patch.delegate)) errors.push('delegate chỉ nhận auto/GPU/CPU (nhận "' + patch.delegate + '")');
    if (patch.model !== undefined && id === 'mediapipe' && !MP_MODELS.includes(patch.model)) errors.push('model MediaPipe chỉ nhận lite/full/heavy (nhận "' + patch.model + '")');
    if (patch.batchSize !== undefined && !(Number.isInteger(patch.batchSize) && patch.batchSize >= 1 && patch.batchSize <= 64)) errors.push('batchSize phải là số nguyên 1–64');
    if (patch.maxRetries !== undefined && !(Number.isInteger(patch.maxRetries) && patch.maxRetries >= 0 && patch.maxRetries <= 5)) errors.push('maxRetries phải là số nguyên 0–5');
    if (patch.retryBackoffMs !== undefined && !(patch.retryBackoffMs >= 0 && patch.retryBackoffMs <= 10000)) errors.push('retryBackoffMs phải 0–10000 ms');
    if (patch.modelUrl !== undefined && patch.modelUrl !== null && typeof patch.modelUrl !== 'string') errors.push('modelUrl phải là string hoặc null');
    if (errors.length) return { ok: false, errors };
    Object.assign(d.config, patch);
    if (patch.modelUrl !== undefined) d.modelUrl = patch.modelUrl;
    // Đổi config làm mất hiệu lực check cũ: model/URL đổi thì check cũ không còn đúng nữa.
    if (patch.model !== undefined || patch.modelUrl !== undefined || patch.delegate !== undefined) {
      const st = _status.get(id);
      if (st && st.checkPassed) { st.checkPassed = false; st.connected = false; st.status = STATUS.NOT_CONNECTED;
        st.reason = 'Config vừa đổi (model/URL/delegate) — check cũ hết hiệu lực, cần kiểm tra lại.'; st.loadState = 'not-loaded'; }
    }
    persistConfig();
    return { ok: true, id, config: clone(d.config), modelUrl: d.modelUrl };
  }
  function getConfig(id) {
    const d = _defs.get(id);
    if (!d) return { ok: false, error: 'Không có backend "' + id + '"' };
    return { ok: true, id, config: clone(d.config), modelUrl: d.modelUrl };
  }
  function setCompute(id, opts) { return setConfig(id, opts || {}); }
  /* delegate hiệu lực: 'auto' → thử GPU trước, loadMP tự rớt về CPU khi lỗi
     (06_mocap.js:37) — registry ghi rõ fallback này, không tự đoán GPU có hay không. */
  function resolveDelegate(id) {
    const d = _defs.get(id);
    if (!d) return { ok: false, error: 'Không có backend "' + id + '"' };
    const want = d.config.delegate || 'auto';
    return { ok: true, id, requested: want, effective: want === 'auto' ? 'GPU' : want,
      fallback: want === 'auto' || want === 'GPU' ? 'CPU (loadMP tự rớt về CPU khi GPU lỗi — 06_mocap.js:37)' : null,
      note: want === 'auto' ? 'auto = thử GPU trước, lỗi thì CPU.' : 'Ép dùng ' + want + (want === 'GPU' ? ' (lỗi thì loadMP vẫn rớt về CPU).' : '.') };
  }
  function setActive(id) {
    const d = _defs.get(id);
    if (!d) return { ok: false, error: 'Không có backend "' + id + '"' };
    const st = _status.get(id);
    if (!st.connected) return { ok: false, error: 'Backend "' + id + '" đang ' + STATUS_LABEL[st.status] + ' — chỉ backend CONNECTED mới được đặt active. ' + (st.reason || '') };
    _activeId = id;
    persistConfig();
    return { ok: true, activeId: id };
  }
  function getActive() {
    if (!_activeId) return { ok: false, error: 'Chưa có backend active (chưa backend nào CONNECTED)' };
    return backendStatus(_activeId);
  }
  function persistConfig() {
    try {
      if (typeof localStorage === 'undefined') return false;
      const saved = {};
      for (const [id, d] of _defs) saved[id] = { config: d.config, modelUrl: d.modelUrl };
      localStorage.setItem(PERSIST_KEY, JSON.stringify({ activeId: _activeId, backends: saved }));
      return true;
    } catch (e) { return false; }
  }
  function loadPersistedConfig() {
    try {
      if (typeof localStorage === 'undefined') return false;
      const raw = localStorage.getItem(PERSIST_KEY);
      if (!raw) return false;
      const o = JSON.parse(raw);
      for (const [id, s] of Object.entries(o.backends || {})) {
        const d = _defs.get(id);
        if (d && s) { Object.assign(d.config, s.config || {}); if (s.modelUrl !== undefined) d.modelUrl = s.modelUrl; }
      }
      if (o.activeId && _defs.has(o.activeId)) _activeId = o.activeId;
      return true;
    } catch (e) { return false; }
  }

  /* ================= 19.4 · MEMORY MONITORING ================= */
  function memoryStatus() {
    const out = { supported: false, source: null, usedMB: null, totalMB: null,
      deviceMemoryGB: null, hardwareConcurrency: null, note: '' };
    try {
      if (typeof navigator !== 'undefined' && navigator) {
        if (navigator.deviceMemory) out.deviceMemoryGB = navigator.deviceMemory;
        if (navigator.hardwareConcurrency) out.hardwareConcurrency = navigator.hardwareConcurrency;
      }
    } catch (e) { /* bỏ qua */ }
    try {
      if (typeof performance !== 'undefined' && performance.memory) {
        const pm = performance.memory;
        out.supported = true; out.source = 'performance.memory (Chrome)';
        out.usedMB = +(pm.usedJSHeapSize / 1048576).toFixed(1);
        out.totalMB = +(pm.jsHeapSizeLimit / 1048576).toFixed(1);
        out.note = 'Heap JS hiện tại / giới hạn heap của tab trình duyệt.';
        return out;
      }
    } catch (e) { /* rớt xuống Node */ }
    try {
      if (typeof process !== 'undefined' && process.memoryUsage) {
        const mu = process.memoryUsage();
        out.supported = true; out.source = 'process.memoryUsage (Node)';
        out.usedMB = +(mu.heapUsed / 1048576).toFixed(1);
        out.totalMB = +(mu.rss / 1048576).toFixed(1);
        out.note = 'heapUsed / RSS của tiến trình Node (không phải giới hạn GPU/VRAM).';
        return out;
      }
    } catch (e) { /* không đo được */ }
    out.note = 'Môi trường này không cho đọc bộ nhớ (không có performance.memory, không có process.memoryUsage) — memory monitoring không khả dụng, không bịa số.';
    return out;
  }
  /* Dung lượng model ước tính: CHỈ lấy từ content-length đo được lúc check
     (modelSizeMB) hoặc config.modelSizeMB do user nhập. Không có → null. */
  function estimateMemory(id) {
    const d = _defs.get(id);
    if (!d) return { ok: false, error: 'Không có backend "' + id + '"' };
    const st = _status.get(id);
    const sizeMB = st.modelSizeMB != null ? st.modelSizeMB
      : (typeof d.config.modelSizeMB === 'number' ? d.config.modelSizeMB : null);
    const mem = memoryStatus();
    return { ok: true, id, modelSizeMB: sizeMB,
      measured: st.modelSizeMB != null,
      device: mem,
      note: sizeMB == null
        ? 'Chưa đo được dung lượng model (check chưa trả content-length) — không bịa số MB.'
        : (st.modelSizeMB != null ? 'Dung lượng đo thật từ header content-length lúc check HEAD.' : 'Dung lượng do user nhập trong config.') };
  }

  /* ================= 19.5 · CHECK BACKEND (trạng thái thật) ================= */
  async function fetchHead(url, timeoutMs) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 8000) : null;
    try {
      const res = await fetch(url, { method: 'HEAD', signal: ctrl ? ctrl.signal : undefined });
      let contentLengthMB = null;
      try {
        const cl = res.headers && res.headers.get ? res.headers.get('content-length') : null;
        if (cl) contentLengthMB = +(parseInt(cl, 10) / 1048576).toFixed(2);
      } catch (e) { /* header không đọc được */ }
      return { ok: res.ok, status: res.status, contentLengthMB };
    } finally { if (to) clearTimeout(to); }
  }
  async function checkBackend(id) {
    const d = _defs.get(id);
    if (!d) return { ok: false, error: 'Không có backend "' + id + '" (có: ' + [..._defs.keys()].join(', ') + ')' };
    const st = _status.get(id);
    st.status = STATUS.CHECKING; st.reason = 'Đang kiểm tra…'; st.lastCheckedAt = isoNow();
    // MediaPipe: ỦY QUYỀN cho MOCAPX.checkMediaPipe() (107:925) — không tự HEAD lại bundle/model.
    if (id === 'mediapipe') {
      const MX = has('MOCAPX');
      if (!MX || typeof MX.checkMediaPipe !== 'function') {
        st.status = STATUS.ERROR; st.connected = false; st.checkPassed = false;
        st.reason = 'Thiếu MOCAPX.checkMediaPipe (107_mocap.js chưa nạp) — không kiểm được MediaPipe.';
        return { ok: true, ...clone(st), backendId: id };
      }
      let r;
      try { r = await MX.checkMediaPipe(); }
      catch (e) {
        st.status = STATUS.ERROR; st.connected = false; st.checkPassed = false;
        st.reason = 'Lỗi khi kiểm MediaPipe: ' + e.message;
        return { ok: true, ...clone(st), backendId: id };
      }
      st.detail = r;
      if (r.reachable) {
        st.status = STATUS.CONNECTED; st.connected = true; st.checkPassed = true;
        st.reason = 'CDN + model đều trả 200 — có thể tải MediaPipe. Lưu ý: đây mới là "tới được CDN", model chưa nạp (loadState=not-loaded) cho tới khi bấm "Nạp model".';
        // Đo thêm dung lượng model bằng 1 HEAD (chỉ để lấy content-length; lỗi thì bỏ qua, không đổi kết quả check).
        try {
          const variant = (d.config.model || 'full');
          const url = (d.modelVariants && d.modelVariants[variant]) || d.modelUrl;
          if (url && typeof fetch === 'function') {
            const h = await fetchHead(url, 8000);
            if (h.contentLengthMB != null) st.modelSizeMB = h.contentLengthMB;
          }
        } catch (e) { /* dung lượng không đo được → giữ null */ }
      } else {
        st.status = STATUS.NOT_CONNECTED; st.connected = false; st.checkPassed = false;
        st.reason = r.reason || 'Không tới được CDN MediaPipe.';
        st.note = 'Không mạng / CDN bị chặn (trình duyệt VM hay lỗi qua proxy tunnel — curl vẫn 200; cần kiểm trên điện thoại thật).';
      }
      st.lastCheckedAt = isoNow();
      return { ok: true, ...clone(st), backendId: id };
    }
    // Backend chưa implemented: KHÔNG BAO GIỜ CONNECTED (kể cả khi model URL HEAD 200).
    if (!d.implemented) {
      if (d.modelUrl && typeof fetch === 'function') {
        try {
          const h = await fetchHead(d.modelUrl, 8000);
          if (h.ok) {
            if (h.contentLengthMB != null) st.modelSizeMB = h.contentLengthMB;
            st.status = STATUS.NOT_CONNECTED; st.connected = false; st.checkPassed = false;
            st.reason = 'Model URL trả HTTP ' + h.status + ' (tới được file) nhưng backend CHƯA CÓ code inference trong trang — vẫn NOT CONNECTED. Cần viết adapter mới (xem hướng dẫn).';
          } else {
            st.status = STATUS.NOT_CONNECTED; st.connected = false; st.checkPassed = false;
            st.reason = 'Model URL trả HTTP ' + h.status + ' — chưa tải được file model.';
          }
        } catch (e) {
          st.status = STATUS.NOT_CONNECTED; st.connected = false; st.checkPassed = false;
          st.reason = 'Không tới được model URL: ' + e.message + ' — backend chưa cấu hình xong / không mạng.';
        }
      } else {
        st.status = STATUS.NOT_CONNECTED; st.connected = false; st.checkPassed = false;
        st.reason = d.id === 'openpose' || d.id === 'smpl'
          ? 'Backend chạy ngoài trang (binary/server Python) — không có model để nạp trong trình duyệt. Xem hướng dẫn cấu hình.'
          : 'Chưa cấu hình Model URL — dán URL checkpoint (.onnx) rồi bấm "Kiểm tra" lại. Backend vẫn NOT CONNECTED vì chưa có code inference.';
      }
      st.lastCheckedAt = isoNow();
      return { ok: true, ...clone(st), backendId: id };
    }
    // Backend implemented nhưng không phải MediaPipe (đội sau đăng ký thêm):
    // check = HEAD modelUrl nếu có; không có URL → NOT CONNECTED.
    if (!d.modelUrl) {
      st.status = STATUS.NOT_CONNECTED; st.connected = false; st.checkPassed = false;
      st.reason = 'Backend đã implemented nhưng chưa cấu hình Model URL.';
    } else if (typeof fetch === 'undefined') {
      st.status = STATUS.ERROR; st.connected = false; st.checkPassed = false;
      st.reason = 'Môi trường này không có fetch — không kiểm được mạng.';
    } else {
      try {
        const h = await fetchHead(d.modelUrl, 8000);
        if (h.ok) {
          st.status = STATUS.CONNECTED; st.connected = true; st.checkPassed = true;
          st.reason = 'Model URL trả HTTP ' + h.status + '.';
          if (h.contentLengthMB != null) st.modelSizeMB = h.contentLengthMB;
        } else {
          st.status = STATUS.NOT_CONNECTED; st.connected = false; st.checkPassed = false;
          st.reason = 'Model URL trả HTTP ' + h.status + '.';
        }
      } catch (e) {
        st.status = STATUS.NOT_CONNECTED; st.connected = false; st.checkPassed = false;
        st.reason = 'Không tới được model URL: ' + e.message;
      }
    }
    st.lastCheckedAt = isoNow();
    return { ok: true, ...clone(st), backendId: id };
  }
  async function checkAll() {
    const out = [];
    for (const id of [..._defs.keys()]) out.push(await checkBackend(id));
    return out;
  }
  /* Nạp model thật (chỉ backend implemented có loader). MediaPipe → MOCAP.loadMP.
     Trả loadState loaded/failed + delegate hiệu lực (GPU rớt CPU ghi rõ). */
  async function loadModel(id, log) {
    const d = _defs.get(id);
    if (!d) return { ok: false, error: 'Không có backend "' + id + '"' };
    const st = _status.get(id);
    if (!d.implemented) return { ok: false, error: 'Backend "' + id + '" chưa có code inference — không nạp được. Xem hướng dẫn cấu hình.' };
    if (!st.connected) return { ok: false, error: 'Backend "' + id + '" chưa CONNECTED — kiểm tra trước khi nạp. ' + (st.reason || '') };
    if (id === 'mediapipe') {
      const MOCAP = has('MOCAP');
      if (!MOCAP || typeof MOCAP.loadMP !== 'function') return { ok: false, error: 'Thiếu MOCAP.loadMP (06_mocap.js chưa nạp).' };
      const res = resolveDelegate(id);
      const want = res.effective;
      st.loadState = 'loading';
      try {
        const lm = await MOCAP.loadMP(d.config.model || 'full', want, log || (() => {}), null);
        st.loadState = 'loaded';
        return { ok: true, id, loadState: 'loaded', delegateRequested: res.requested,
          delegateUsed: want, fallbackNote: res.fallback,
          note: 'Model đã nạp trong phiên này (landmarker giữ trong MOCAP). GPU lỗi thì loadMP đã tự rớt về CPU.' };
      } catch (e) {
        st.loadState = 'failed';
        return { ok: false, error: 'Nạp model MediaPipe lỗi: ' + e.message, loadState: 'failed' };
      }
    }
    return { ok: false, error: 'Backend "' + id + '" implemented nhưng chưa có loader trong registry — cần nối loader riêng.' };
  }

  /* ================= 19.6 · RETRY ================= */
  const RETRYABLE_RE = /fetch|network|timeout|timed out|abort|429|50[0-9]|ECONN|ENOTFOUND|EAI_AGAIN/i;
  function isRetryableError(e) {
    if (!e) return false;
    if (e && e.name === 'AbortError') return false; // hủy thì không retry
    return RETRYABLE_RE.test(e.message || String(e));
  }
  async function withRetry(fn, opts) {
    const o = opts || {};
    const retries = o.retries != null ? o.retries : 2;
    const backoffMs = o.backoffMs != null ? o.backoffMs : 500;
    const signal = o.signal || null;
    let lastErr = null;
    for (let attempt = 1; attempt <= retries + 1; attempt++) {
      if (signal && signal.aborted) throw new Error('Đã hủy (abort) — không retry');
      try {
        const value = await fn(attempt);
        return { ok: true, value, attempts: attempt };
      } catch (e) {
        lastErr = e;
        if (signal && signal.aborted) throw new Error('Đã hủy (abort) — không retry');
        if (attempt > retries || !isRetryableError(e)) {
          return { ok: false, error: e.message || String(e), attempts: attempt, retryable: isRetryableError(e) };
        }
        await sleep(backoffMs * attempt);
      }
    }
    return { ok: false, error: lastErr ? (lastErr.message || String(lastErr)) : 'lỗi không rõ', attempts: retries + 1 };
  }

  /* ================= 19.7 · QUEUE + PROGRESS + CANCEL ================= */
  const _jobs = new Map();   // jobId -> job
  const _queue = [];         // jobId theo thứ tự vào
  let _processing = false;
  let _jobSeq = 0;
  function _snapshot(job) {
    return { id: job.id, backendId: job.backendId, label: job.label,
      status: job.status, done: job.done, total: job.total,
      percent: job.total > 0 ? +((job.done / job.total) * 100).toFixed(1) : 0,
      step: job.step, etaMs: job.etaMs, elapsedMs: job.startedAt ? Math.round(nowMs() - job.startedAt) : 0,
      attempts: job.attempts, errors: job.errors.length, error: job.error || null,
      createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt };
  }
  function _updateProgress(job) {
    if (job.total > 0 && job.done > 0 && job.startedAt) {
      const elapsed = nowMs() - job.startedAt;
      const rate = job.done / elapsed; // item/ms đo thật
      job.etaMs = rate > 0 ? Math.round((job.total - job.done) / rate) : null;
    } else job.etaMs = null;
    if (typeof job.onProgress === 'function') {
      try { job.onProgress(_snapshot(job)); } catch (e) { /* callback UI lỗi thì không làm chết job */ }
    }
  }
  /* jobSpec: {backendId, label, total?, items?, infer?, run?, batchSize?, retries?,
     backoffMs?, onProgress?}
     · infer(item, idx, signal) — chạy 1 item, trả kết quả (batch inference).
     · run(job, signal, report) — job tự chạy, tự gọi report(done, step).
     Chỉ 1 trong 2: infer (batch theo items) hoặc run (tự do). */
  function enqueue(jobSpec) {
    const spec = jobSpec || {};
    const d = _defs.get(spec.backendId);
    if (!d) return { ok: false, error: 'Không có backend "' + (spec.backendId || '?') + '"' };
    if (typeof spec.infer !== 'function' && typeof spec.run !== 'function')
      return { ok: false, error: 'Job cần infer(item, idx, signal) hoặc run(job, signal, report)' };
    if (spec.infer && !Array.isArray(spec.items))
      return { ok: false, error: 'Job dạng infer cần items là array' };
    const id = 'job-' + (++_jobSeq) + '-' + Date.now().toString(36);
    const job = {
      id, backendId: spec.backendId, label: spec.label || ('job ' + id),
      status: 'queued', total: spec.infer ? spec.items.length : (spec.total || 0),
      done: 0, step: 'đang chờ trong hàng đợi', etaMs: null,
      items: spec.items || null, infer: spec.infer || null, run: spec.run || null,
      batchSize: spec.batchSize || d.config.batchSize || 8,
      retries: spec.retries != null ? spec.retries : (d.config.maxRetries || 0),
      backoffMs: spec.backoffMs != null ? spec.backoffMs : (d.config.retryBackoffMs || 500),
      onProgress: spec.onProgress || null,
      controller: typeof AbortController !== 'undefined' ? new AbortController() : null,
      results: [], errors: [], attempts: 0,
      error: null, createdAt: isoNow(), startedAt: null, finishedAt: null,
      _resolve: null, _reject: null,
    };
    job.promise = new Promise((res, rej) => { job._resolve = res; job._reject = rej; });
    _jobs.set(id, job);
    _queue.push(id);
    _processQueue();
    return { ok: true, job: _snapshot(job), promise: job.promise };
  }
  async function _processQueue() {
    if (_processing) return;
    _processing = true;
    try {
      while (_queue.length) {
        const id = _queue.shift();
        const job = _jobs.get(id);
        if (!job || job.status === 'cancelled') continue;
        await _runJob(job);
      }
    } finally { _processing = false; }
  }
  async function _runJob(job) {
    const signal = job.controller ? job.controller.signal : null;
    job.status = 'running';
    job.startedAt = nowMs();
    job.step = 'đang chạy';
    _updateProgress(job);
    try {
      if (job.run) {
        const report = (done, step) => { job.done = done; if (step) job.step = step; _updateProgress(job); };
        const out = await job.run(job, signal, report);
        job.results = out !== undefined ? out : job.results;
      } else {
        const items = job.items;
        for (let i = 0; i < items.length; i++) {
          if (signal && signal.aborted) { job.status = 'cancelled'; job.step = 'đã hủy ở item ' + i + '/' + items.length; break; }
          job.step = 'item ' + (i + 1) + '/' + items.length + ' (batch ' + (Math.floor(i / job.batchSize) + 1) + '/' + Math.ceil(items.length / job.batchSize) + ')';
          const r = await withRetry(() => job.infer(items[i], i, signal),
            { retries: job.retries, backoffMs: job.backoffMs, signal });
          job.attempts += r.attempts || 1;
          if (r.ok) job.results.push(r.value);
          else job.errors.push({ index: i, error: r.error, attempts: r.attempts });
          job.done = i + 1;
          _updateProgress(job);
          if (i % job.batchSize === job.batchSize - 1) await sleep(0); // nhường event loop giữa các batch
        }
        if (job.status !== 'cancelled') {
          if (job.errors.length && job.results.length === 0) { job.status = 'error'; job.error = 'Tất cả ' + items.length + ' item đều lỗi (xem job.errors).'; }
          else { job.status = 'done'; job.step = job.errors.length ? ('xong, ' + job.errors.length + ' item lỗi') : 'xong'; }
        }
      }
      if (job.status === 'running') { job.status = 'done'; job.step = 'xong'; }
    } catch (e) {
      if (signal && signal.aborted) { job.status = 'cancelled'; job.step = 'đã hủy'; }
      else { job.status = 'error'; job.error = e.message || String(e); }
    }
    job.finishedAt = isoNow();
    _updateProgress(job);
    if (job._resolve) job._resolve({ job: _snapshot(job), results: job.results, errors: job.errors });
  }
  function cancelJob(id) {
    const job = _jobs.get(id);
    if (!job) return { ok: false, error: 'Không có job "' + id + '"' };
    if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled')
      return { ok: false, error: 'Job "' + id + '" đã ' + job.status + ' — không hủy được nữa' };
    if (job.controller) job.controller.abort();
    job.status = 'cancelled';
    job.step = 'đã hủy bởi user';
    job.finishedAt = isoNow();
    const qi = _queue.indexOf(id);
    if (qi >= 0) _queue.splice(qi, 1);
    if (job._resolve) job._resolve({ job: _snapshot(job), results: job.results, errors: job.errors, cancelled: true });
    return { ok: true, id, status: 'cancelled' };
  }
  function cancelAll() {
    const ids = [..._jobs.keys()].filter(id => { const j = _jobs.get(id); return j.status === 'queued' || j.status === 'running'; });
    const out = ids.map(id => cancelJob(id));
    return { ok: true, cancelled: out.filter(r => r.ok).length, ids };
  }
  function getJob(id) {
    const job = _jobs.get(id);
    return job ? _snapshot(job) : null;
  }
  function listJobs() { return [..._jobs.values()].map(_snapshot); }
  function clearFinished() {
    let n = 0;
    for (const [id, j] of [..._jobs]) {
      if (j.status === 'done' || j.status === 'error' || j.status === 'cancelled') { _jobs.delete(id); n++; }
    }
    return { ok: true, cleared: n, remaining: _jobs.size };
  }
  /* Batch inference qua queue: backend PHẢI CONNECTED mới được chạy.
     infer(item, idx, signal) là hàm inference thật do caller cung cấp
     (ví dụ gọi landmarker.detectForVideo từng frame). */
  async function runBatchInference(backendId, items, inferFn, opts) {
    const o = opts || {};
    const st = _status.get(backendId);
    if (!st) return { ok: false, error: 'Không có backend "' + backendId + '"' };
    if (!st.connected) return { ok: false, error: 'Backend "' + backendId + '" đang ' + STATUS_LABEL[st.status] + ' — không chạy inference. ' + (st.reason || '') };
    if (!Array.isArray(items) || !items.length) return { ok: false, error: 'items phải là array không rỗng' };
    if (typeof inferFn !== 'function') return { ok: false, error: 'inferFn phải là function(item, idx, signal)' };
    const enq = enqueue({ backendId, label: o.label || ('batch inference ' + backendId + ' (' + items.length + ' item)'),
      items, infer: inferFn, batchSize: o.batchSize, retries: o.retries, backoffMs: o.backoffMs,
      onProgress: o.onProgress });
    if (!enq.ok) return enq;
    const done = await enq.promise;
    return { ok: done.job.status === 'done', job: done.job, results: done.results, errors: done.errors,
      note: done.job.status === 'done' ? 'Batch xong: ' + done.results.length + '/' + items.length + ' item thành công.'
        : 'Batch kết thúc với trạng thái ' + done.job.status + '.' };
  }

  /* ================= 19.8 · BENCHMARK (chỉ số đo thật) ================= */
  function _stats(values) {
    if (!values.length) return null;
    const s = values.slice().sort((a, b) => a - b);
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    const med = s[Math.floor(s.length / 2)];
    const p95 = s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
    return { mean: +mean.toFixed(3), median: +med.toFixed(3), p95: +p95.toFixed(3),
      min: +s[0].toFixed(3), max: +s[s.length - 1].toFixed(3) };
  }
  /* Ghi 1 lần đo thật: ms = thời gian đo được quanh lần inference thật,
     frames = số frame đã suy luận trong lần đó. Không nhận số bịa (ms phải
     hữu hạn > 0, frames nguyên > 0) — nhưng registry không thể phân biệt
     "đo thật" với "số gõ tay": caller (170/UI + pipeline) PHẢI đo bằng
     performance.now() quanh lần chạy thật, xem runBenchmark(). */
  function recordInference(backendId, m) {
    if (!_defs.has(backendId)) return { ok: false, error: 'Không có backend "' + backendId + '"' };
    const ms = m && m.ms, frames = m && m.frames;
    if (!(typeof ms === 'number' && isFinite(ms) && ms > 0)) return { ok: false, error: 'recordInference cần ms đo thật (> 0, hữu hạn)' };
    if (!(Number.isInteger(frames) && frames > 0)) return { ok: false, error: 'recordInference cần frames nguyên > 0' };
    const runs = _bench.get(backendId) || [];
    runs.push({ ms: +ms.toFixed(2), frames, msPerFrame: +(ms / frames).toFixed(3),
      fps: +(frames / (ms / 1000)).toFixed(2), label: (m && m.label) || '', at: isoNow() });
    if (runs.length > 50) runs.shift();
    _bench.set(backendId, runs);
    return { ok: true, backendId, runs: runs.length };
  }
  function benchmarkSummary(backendId) {
    if (!_defs.has(backendId)) return { ok: false, error: 'Không có backend "' + backendId + '"' };
    const runs = _bench.get(backendId) || [];
    if (!runs.length) return { ok: true, backendId, runs: 0, summary: null,
      note: 'Chưa có số đo benchmark — benchmark chỉ có số khi inference thật đã chạy (recordInference/runBenchmark). Không bịa số.' };
    const perFrame = runs.map(r => r.msPerFrame);
    const fps = runs.map(r => r.fps);
    const stF = _stats(perFrame), stFps = _stats(fps);
    return { ok: true, backendId, runs: runs.length,
      summary: { meanMsPerFrame: stF.mean, medianMsPerFrame: stF.median, p95MsPerFrame: stF.p95,
        minMsPerFrame: stF.min, maxMsPerFrame: stF.max,
        meanFps: stFps.mean, medianFps: stFps.median,
        totalMs: +runs.reduce((a, r) => a + r.ms, 0).toFixed(1),
        totalFrames: runs.reduce((a, r) => a + r.frames, 0),
        firstAt: runs[0].at, lastAt: runs[runs.length - 1].at },
      note: 'Số đo từ ' + runs.length + ' lần inference thật đã chạy (ms đo bằng performance.now()/Date.now. quanh lần chạy).' };
  }
  function benchmarkAll() {
    return [..._defs.keys()].map(id => benchmarkSummary(id));
  }
  /* Chạy benchmark thật: đo từng item bằng nowMs() quanh inferFn thật.
     Yêu cầu backend CONNECTED. Không có inferFn thật thì không chạy. */
  async function runBenchmark(backendId, items, inferFn, opts) {
    const o = opts || {};
    const st = _status.get(backendId);
    if (!st) return { ok: false, error: 'Không có backend "' + backendId + '"' };
    if (!st.connected) return { ok: false, error: 'Backend "' + backendId + '" đang ' + STATUS_LABEL[st.status] + ' — không benchmark được. ' + (st.reason || '') };
    if (!Array.isArray(items) || !items.length) return { ok: false, error: 'items phải là array không rỗng' };
    if (typeof inferFn !== 'function') return { ok: false, error: 'inferFn phải là function(item, idx, signal) chạy inference thật' };
    const t0 = nowMs();
    let doneFrames = 0;
    const errors = [];
    for (let i = 0; i < items.length; i++) {
      const s0 = nowMs();
      try { await inferFn(items[i], i, null); doneFrames++; }
      catch (e) { errors.push({ index: i, error: e.message || String(e) }); }
      const s1 = nowMs();
      // Chỉ ghi item thành công (item lỗi không tạo số đo benchmark).
      if (!errors.some(er => er.index === i)) recordInference(backendId, { ms: s1 - s0, frames: 1, label: o.label || 'benchmark item' });
    }
    const totalMs = nowMs() - t0;
    const summary = benchmarkSummary(backendId);
    return { ok: errors.length < items.length, backendId, items: items.length, doneFrames,
      errors, totalMs: +totalMs.toFixed(1), summary: summary.summary,
      note: 'Benchmark đo thật: mỗi item đo bằng performance.now() quanh inferFn; ' + doneFrames + '/' + items.length + ' item thành công.' };
  }

  /* ================= 19.9 · TỰ KIỂM ================= */
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value, detail) => checks.push({ name, st: ok ? 'PASS' : 'FAIL', value, detail: detail || '' });
    ck('registry defaults', _defs.size >= 6, _defs.size + ' backend',
      'mediapipe + rtmpose + yolo + openpose + smpl + movenet');
    const mp = _defs.get('mediapipe');
    ck('mediapipe implemented', !!(mp && mp.implemented), mp ? 'implemented=true, via ' + mp.via : 'thiếu',
      'backend thật duy nhất (06 loadMP + 107 checkMediaPipe)');
    const others = [..._defs.values()].filter(d => d.id !== 'mediapipe');
    ck('backend khác NOT CONNECTED mặc định', others.every(d => !_status.get(d.id).connected),
      others.length + ' backend chưa connected',
      'rtmpose/yolo/openpose/smpl/movenet: implemented=false → không bao giờ connected khi chưa có adapter');
    ck('135 backend ids được bao', ['mediapipe', 'rtmpose', 'yolo', 'openpose', 'smpl'].every(id => _defs.has(id)),
      '5/5 id của 135 backends() có trong registry', 'registry là superset của 135');
    let valid = 0;
    for (const d of _defs.values()) if (validateBackendDef(d).ok) valid++;
    ck('mọi backend def hợp lệ', valid === _defs.size, valid + '/' + _defs.size + ' def hợp lệ',
      'validateBackendDef: id/label/provider/version/implemented/setupSteps/config');
    ck('mọi backend có hướng dẫn cấu hình', [..._defs.values()].every(d => d.setupSteps && d.setupSteps.length >= 3),
      [..._defs.values()].map(d => d.id + ':' + d.setupSteps.length + ' bước').join(', '), '');
    ck('benchmark trống khi chưa chạy thật', [..._defs.keys()].every(id => benchmarkSummary(id).summary === null),
      '0 lần đo ở mọi backend → summary null', 'không bịa số benchmark');
    ck('queue rỗng ban đầu', _jobs.size === 0 && _queue.length === 0, '0 job', '');
    ck('GPU/CPU resolve', resolveDelegate('mediapipe').ok && resolveDelegate('mediapipe').effective === 'GPU',
      'auto → GPU, fallback CPU', 'loadMP tự rớt CPU khi GPU lỗi (06:37)');
    ck('memoryStatus có trả lời', (() => { const m = memoryStatus(); return m.supported ? (m.usedMB > 0) : m.note.length > 0; })(),
      JSON.stringify(memoryStatus()).slice(0, 120), 'Node: process.memoryUsage; trình duyệt: performance.memory');
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  _init();

  return { VERSION, STATUS, STATUS_LABEL,
    registerBackend, unregisterBackend, getBackend, listBackends, backendStatus, setupGuide,
    validateBackendDef,
    setConfig, getConfig, setCompute, resolveDelegate, setActive, getActive,
    memoryStatus, estimateMemory,
    checkBackend, checkAll, loadModel,
    withRetry, isRetryableError,
    enqueue, cancelJob, cancelAll, getJob, listJobs, clearFinished, runBatchInference,
    recordInference, benchmarkSummary, benchmarkAll, runBenchmark,
    persistConfig, loadPersistedConfig,
    selfCheck,
    INTEGRATION: { panel: 'p-modelregistry', tabLabel: '🧠 Model Registry (§19)',
      loaderEntry: { file: 'src/169_model_registry.js', key: 'MODELREGISTRY', uiFile: 'src/170_ui_model_registry.js' },
      mount: 'MODELREGISTRY_UI.mount(containerEl) — xem 170_ui_model_registry.js' } };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MODELREGISTRY = MODELREGISTRY;
