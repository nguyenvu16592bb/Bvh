"use strict";
/* ===================================================================================
   299_image_pose.js — IMAGE-TO-POSE (§5 · Đội 6 · vòng MASTER Cascadeur AI Studio)
   Import ảnh (PNG/JPG/WebP) → nhận dạng tư thế → 2D keypoints → ước lượng 3D pose
   → chuyển sang skeleton → pose keyframe → chuỗi pose từ nhiều ảnh → animation
   giữa 2 ảnh → so sánh pose với animation hiện tại + Pose Editor AI.

   QUY TẮC TRUNG THỰC (bắt buộc, kế thừa SPEC + AUDIT-AISTUDIO §5):
   - HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI. MediaPipe PoseLandmarker CDN không
     verify được trên VM do proxy tunnel (xem MOCAPX.checkMediaPipe 107:925).
   - estimateFromImage() LUÔN trả { ok:false, status:'NOT_CONNECTED' } + hướng dẫn
     kết nối — KHÔNG giả lập keypoint, KHÔNG bịa pose từ ảnh khi chưa có model.
   - Mọi chức năng chạy được dùng DỮ LIỆU THẬT: pose library 153/154 (27 preset +
     10 hình tay), clip thật 159/160, khớp xương thủ công có hướng dẫn (bảng
     KEYPOINTS_33 + MAP_2D_TO_ROLE dưới đây). Mọi pose từ ảnh đều ghi rõ
     method: 'manual-library-match' (user tự chọn pose trong thư viện cho ảnh)
     hoặc 'procedural' (nội suy giữa 2 pose).
   - GIỚI HẠN GHI RÕ: 1 ảnh đơn KHÔNG cho đủ thông tin chuyển động 3D đầy đủ —
     không có độ sâu tuyệt đối, khớp bị che khuất, không có vận tốc/gia tốc.
     Ảnh chỉ cho tư thế TĨNH; chuyển động giữa các ảnh là NỘI SUY PROCEDURAL,
     không phải motion capture thật.

   NỐI VÒNG VIDEOMOCAP 161+ Ở MỨC INTERFACE (pose estimation): vòng đó chưa nối
   loader nên khi model chưa có, module này dùng pose matching từ pose library
   153/154 + khớp xương thủ công. Khi 161+ / 107 MOCAPX live, checkEstimator()
   sẽ đọc trạng thái thật từ VIDEOMOCAP.mpStatus()/MOCAPX.checkMediaPipe().

   Không chạm DOM. Gắn window.BVHAPP.IMAGETOPOSE khi có. UI ở 300.
   =================================================================================== */
const IMAGETOPOSE = (() => {
  /* Truy cập module khác bằng bare identifier (typeof-guard): các module nạp bằng
     <script> classic / vm context đều khai báo const ở global lexical env nên
     window[n]/globalThis[n] KHÔNG thấy chúng — bắt buộc dùng typeof trực tiếp. */
  const _PL = () => (typeof POSELIB !== 'undefined' ? POSELIB : undefined);
  const _POSE = () => (typeof POSE !== 'undefined' ? POSE : undefined);
  const _SK = () => (typeof SK !== 'undefined' ? SK : undefined);
  const _MX = () => (typeof MOCAPX !== 'undefined' ? MOCAPX : undefined);
  const _VM = () => (typeof VIDEOMOCAP !== 'undefined' ? VIDEOMOCAP : undefined);
  const hasPL = () => !!_PL();
  const hasPOSE = () => !!_POSE();
  const hasSK = () => !!_SK();
  const hasMX = () => !!_MX();
  const hasVM = () => !!_VM();

  const VERSION = '1.0-imagetopose';
  const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

  const LIMITS = [
    '1 ảnh đơn KHÔNG cho đủ thông tin chuyển động 3D đầy đủ: không có độ sâu tuyệt đối (1 khớp 2D có vô số vị trí 3D), khớp bị che khuất không đo được, không có vận tốc/gia tốc.',
    'Ảnh chỉ cho tư thế TĨNH tại 1 thời điểm. Chuyển động giữa 2 ảnh là NỘI SUY PROCEDURAL (blend pose), không phải motion capture thật.',
    'Ước lượng 3D từ 2D luôn có sai số độ sâu (đặc biệt tay/chân hướng về camera); cần ≥2 góc camera hoặc video mới giảm sai số — xem MULTICAM 167/168 (videomocap, chưa nối loader).',
    'Ngón tay từ ảnh toàn thân không đo được (MediaPipe Hands mất tay ở đa số frame toàn thân — đã đo, AUDIT §4); hình tay là procedural-overlay, ghi rõ.',
    'Pose từ ảnh KHÔNG tự khớp xương: cần khớp xương thủ công (bảng MAP_2D_TO_ROLE) hoặc pose matching từ thư viện, user duyệt trước khi áp.'
  ];

  /* ---- MediaPipe Pose Landmarker: 33 điểm chuẩn (thứ tự gốc của model) ---- */
  const KEYPOINTS_33 = [
    { i: 0, name: 'nose', label: 'Mũi', role: 'head' },
    { i: 1, name: 'left_eye_inner', label: 'Mắt trái (trong)', role: 'head' },
    { i: 2, name: 'left_eye', label: 'Mắt trái', role: 'head' },
    { i: 3, name: 'left_eye_outer', label: 'Mắt trái (ngoài)', role: 'head' },
    { i: 4, name: 'right_eye_inner', label: 'Mắt phải (trong)', role: 'head' },
    { i: 5, name: 'right_eye', label: 'Mắt phải', role: 'head' },
    { i: 6, name: 'right_eye_outer', label: 'Mắt phải (ngoài)', role: 'head' },
    { i: 7, name: 'left_ear', label: 'Tai trái', role: 'head' },
    { i: 8, name: 'right_ear', label: 'Tai phải', role: 'head' },
    { i: 9, name: 'mouth_left', label: 'Mép trái', role: 'head' },
    { i: 10, name: 'mouth_right', label: 'Mép phải', role: 'head' },
    { i: 11, name: 'left_shoulder', label: 'Vai trái', role: 'upperarm_L' },
    { i: 12, name: 'right_shoulder', label: 'Vai phải', role: 'upperarm_R' },
    { i: 13, name: 'left_elbow', label: 'Khuỷu trái', role: 'lowerarm_L' },
    { i: 14, name: 'right_elbow', label: 'Khuỷu phải', role: 'lowerarm_R' },
    { i: 15, name: 'left_wrist', label: 'Cổ tay trái', role: 'hand_L' },
    { i: 16, name: 'right_wrist', label: 'Cổ tay phải', role: 'hand_R' },
    { i: 17, name: 'left_pinky', label: 'Út trái', role: 'hand_L' },
    { i: 18, name: 'right_pinky', label: 'Út phải', role: 'hand_R' },
    { i: 19, name: 'left_index', label: 'Trỏ trái', role: 'hand_L' },
    { i: 20, name: 'right_index', label: 'Trỏ phải', role: 'hand_R' },
    { i: 21, name: 'left_thumb', label: 'Cái trái', role: 'hand_L' },
    { i: 22, name: 'right_thumb', label: 'Cái phải', role: 'hand_R' },
    { i: 23, name: 'left_hip', label: 'Hông trái', role: 'upperleg_L' },
    { i: 24, name: 'right_hip', label: 'Hông phải', role: 'upperleg_R' },
    { i: 25, name: 'left_knee', label: 'Gối trái', role: 'lowerleg_L' },
    { i: 26, name: 'right_knee', label: 'Gối phải', role: 'lowerleg_R' },
    { i: 27, name: 'left_ankle', label: 'Cổ chân trái', role: 'foot_L' },
    { i: 28, name: 'right_ankle', label: 'Cổ chân phải', role: 'foot_R' },
    { i: 29, name: 'left_heel', label: 'Gót trái', role: 'foot_L' },
    { i: 30, name: 'right_heel', label: 'Gót phải', role: 'foot_R' },
    { i: 31, name: 'left_foot_index', label: 'Ngón chân trái', role: 'toe_L' },
    { i: 32, name: 'right_foot_index', label: 'Ngón chân phải', role: 'toe_R' }
  ];
  /* Khớp xương thủ công: keypoint 2D → vai trò xương trong schema pose 153.
     Góc cơ thể suy ra từ keypoint: vai–khuỷu–cổ tay (góc khuỷu), hông–gối–cổ chân
     (góc gối), vai trái–vai phải (hướng thân), hông trái–hông phải (hướng hông),
     tai/mũi (hướng nhìn). Hướng dẫn: user tự gán từng keypoint khi model chưa có. */
  const MAP_2D_TO_ROLE = {};
  KEYPOINTS_33.forEach(function (k) { MAP_2D_TO_ROLE[k.name] = k.role; });
  const BODY_ANGLES = [
    { id: 'elbow_L', label: 'Góc khuỷu trái', a: 'left_shoulder', b: 'left_elbow', c: 'left_wrist' },
    { id: 'elbow_R', label: 'Góc khuỷu phải', a: 'right_shoulder', b: 'right_elbow', c: 'right_wrist' },
    { id: 'knee_L', label: 'Góc gối trái', a: 'left_hip', b: 'left_knee', c: 'left_ankle' },
    { id: 'knee_R', label: 'Góc gối phải', a: 'right_hip', b: 'right_knee', c: 'right_ankle' },
    { id: 'shoulder_L', label: 'Góc vai trái (thân–cánh tay)', a: 'left_hip', b: 'left_shoulder', c: 'left_elbow' },
    { id: 'shoulder_R', label: 'Góc vai phải (thân–cánh tay)', a: 'right_hip', b: 'right_shoulder', c: 'right_elbow' },
    { id: 'hip_L', label: 'Góc hông trái (thân–đùi)', a: 'left_shoulder', b: 'left_hip', c: 'left_knee' },
    { id: 'hip_R', label: 'Góc hông phải (thân–đùi)', a: 'right_shoulder', b: 'right_hip', c: 'right_knee' }
  ];
  const GAZE_POINTS = ['nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear'];

  /* ================= 1 · TRẠNG THÁI ESTIMATOR (KHÔNG BỊA) ================= */
  function checkEstimator() {
    const out = { connected: false, status: 'NOT_CONNECTED', backend: 'mediapipe-pose-landmarker',
      version: 'tasks-vision 0.10.14', cdn: CDN, modelUrl: MODEL_URL, checkedAt: new Date().toISOString(),
      reason: '', howTo: [], videomocap: null };
    // Đọc trạng thái thật từ vòng videomocap nếu đã live (161+ chưa nối loader → thường vắng).
    try {
      if (hasVM() && typeof _VM().mpStatus === 'function') {
        const s = _VM().mpStatus();
        out.videomocap = { implemented: !!s.implemented, version: s.version || null, note: s.note || '' };
      }
    } catch (e) { out.videomocap = { implemented: false, note: 'lỗi đọc VIDEOMOCAP.mpStatus: ' + e.message }; }
    const landmarkerLoaded = (typeof window !== 'undefined' && (window.PoseLandmarker || (window.FilesetResolver && window.PoseLandmarker))) ||
      (typeof globalThis !== 'undefined' && !!globalThis.PoseLandmarker);
    if (landmarkerLoaded) {
      out.connected = true; out.status = 'CONNECTED (chưa verify chạy thật)';
      out.reason = 'PoseLandmarker đã nạp trong trang — cần chạy thử trên 1 ảnh thật để xác nhận (GPU delegate có thể rớt về CPU).';
      out.howTo = ['Bấm "Kiểm tra kết nối" để gọi MOCAPX.checkMediaPipe() kiểm CDN + model thật.'];
      return out;
    }
    out.reason = 'Chưa có model ước lượng tư thế nào được kết nối. MediaPipe PoseLandmarker CDN chưa verify được trên VM do proxy tunnel (MOCAPX.checkMediaPipe 107:925) — cần kiểm trên điện thoại user (mở trang này bằng mạng thật). Các backend khác (RTMPose/YOLO/OpenPose/SMPL) chỉ có adapter interface, chưa tải model (VIDEOMOCAP 135 NOT_IMPLEMENTED).';
    out.howTo = [
      '1. Mở trang này trên điện thoại (mạng thật, không qua proxy VM).',
      '2. Bấm "Kiểm tra kết nối" — gọi MOCAPX.checkMediaPipe() kiểm CDN jsDelivr + file model .task (trả 200 mới tính là tới được).',
      '3. Nếu CDN tới được: tải PoseLandmarker qua VIDEOMOCAP/MOCAPX rồi chạy estimate trên ảnh thật.',
      '4. Tới lúc đó mới bật estimateFromImage(); trước đó mọi pose từ ảnh đều là manual-library-match (user tự chọn pose trong thư viện) hoặc procedural.'
    ];
    return out;
  }
  async function checkEstimatorAsync() {
    const base = checkEstimator();
    const MX = hasMX() ? _MX() : null;
    if (!MX || typeof MX.checkMediaPipe !== 'function') {
      base.asyncCheck = { ok: false, reason: 'MOCAPX.checkMediaPipe chưa có (thiếu 107_mocap.js) — không kiểm CDN được.' };
      return base;
    }
    try {
      const r = await MX.checkMediaPipe();
      base.asyncCheck = r;
      if (r.ok) {
        base.connected = true; base.status = 'REACHABLE (CDN + model trả 200 — chưa chạy inference thật)';
        base.reason = r.reason || 'CDN + model đều tới được; lần chạy đầu tiên trong trình duyệt vẫn cần kiểm thật.';
      } else { base.reason = r.reason || base.reason; }
    } catch (e) { base.asyncCheck = { ok: false, reason: 'lỗi kiểm CDN: ' + e.message }; }
    return base;
  }

  /* ================= 2 · IMPORT ẢNH (đọc magic bytes thật) ================= */
  function _u16be(b, o) { return (b[o] << 8) | b[o + 1]; }
  function _u32be(b, o) { return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]; }
  function _u24le(b, o) { return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); }
  function _ascii(b, o, n) { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i] || 0); return s; }
  function _jpegSize(b) {
    // Quét segment JPEG tìm SOF0 (0xC0) / SOF2 (0xC2): height(2) + width(2).
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xFF) return null;
      const marker = b[o + 1];
      if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { o += 2; continue; }
      const len = _u16be(b, o + 2);
      if (len < 2 || o + 2 + len > b.length) return null;
      if (marker === 0xC0 || marker === 0xC2) return { width: _u16be(b, o + 7), height: _u16be(b, o + 5) };
      o += 2 + len;
    }
    return null;
  }
  function _webpSize(b) {
    const fourcc = _ascii(b, 12, 4);
    if (fourcc === 'VP8X') return { width: _u24le(b, 24) + 1, height: _u24le(b, 27) + 1 };
    if (fourcc === 'VP8L') {
      const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { width: (v & 0x3FFF) + 1, height: ((v >> 14) & 0x3FFF) + 1 };
    }
    if (fourcc === 'VP8 ') {
      const w = b[26] | ((b[27] & 0x3F) << 8), h = b[28] | ((b[29] & 0x3F) << 8);
      return { width: w, height: h };
    }
    return null;
  }
  function validateImageBytes(bytes, filename) {
    const name = filename || 'image';
    if (!bytes || bytes.length == null || bytes.length < 12) return { ok: false, file: name, error: 'file rỗng hoặc quá ngắn (< 12 byte) — không phải ảnh' };
    const b = bytes;
    let format = null, size = null;
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) {
      format = 'png';
      if (_ascii(b, 12, 4) === 'IHDR') size = { width: _u32be(b, 16), height: _u32be(b, 20) };
    } else if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) {
      format = 'jpeg'; size = _jpegSize(b);
    } else if (_ascii(b, 0, 4) === 'RIFF' && _ascii(b, 8, 4) === 'WEBP') {
      format = 'webp'; size = _webpSize(b);
    }
    if (!format) return { ok: false, file: name, error: 'không phải PNG/JPG/WebP (magic bytes không khớp) — chỉ nhận PNG, JPG, WebP' };
    return { ok: true, file: name, format: format, bytes: b.length,
      width: size ? size.width : null, height: size ? size.height : null,
      note: size ? '' : 'đọc được định dạng nhưng chưa giải được kích thước từ header (ảnh vẫn import được, xem trước bằng <img>)' };
  }
  function importImageRecord(bytes, filename, opts) {
    opts = opts || {};
    const v = validateImageBytes(bytes, filename);
    if (!v.ok) return v;
    return { ok: true, id: 'img_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1e6).toString(36),
      file: v.file, format: v.format, bytes: v.bytes, width: v.width, height: v.height,
      note: opts.note || '', pose: null, estimate: { status: 'NOT_CONNECTED', note: 'chưa ước lượng — model chưa kết nối' } };
  }

  /* ================= 3 · ESTIMATE (CỔNG CHẶN — KHÔNG BỊA KEYPOINT) ================= */
  function estimateFromImage(image) {
    const st = checkEstimator();
    return { ok: false, status: 'NOT_CONNECTED', image: image ? (image.file || image.id || '?') : '?',
      error: 'Pose estimation CHƯA KẾT NỐI — không có model nào để ước lượng keypoint từ ảnh.',
      reason: st.reason, howTo: st.howTo,
      note: 'Không trả keypoint giả. Dùng matchImageManually() để tự chọn pose trong thư viện cho ảnh, hoặc chờ model kết nối rồi chạy lại.' };
  }
  function estimateFromKeypoints2D(points) {
    // Nhận keypoint 2D ĐÃ CÓ (do model thật hoặc user nhập tay) → tính góc cơ thể.
    // points: [{name, x, y, conf}] — tọa độ ảnh chuẩn hoá 0..1 hoặc pixel (ghi rõ).
    // KHÔNG tự sinh keypoint: thiếu điểm nào thì góc đó = null + ghi rõ.
    if (!Array.isArray(points) || !points.length) return { ok: false, error: 'không có keypoint 2D nào — cần model thật hoặc nhập tay' };
    const byName = {};
    points.forEach(function (p) { if (p && p.name) byName[p.name] = p; });
    const ang = function (a, b, c) {
      const A = byName[a], B = byName[b], C = byName[c];
      if (!A || !B || !C) return null;
      const v1 = [A.x - B.x, A.y - B.y], v2 = [C.x - B.x, C.y - B.y];
      const d1 = Math.hypot(v1[0], v1[1]), d2 = Math.hypot(v2[0], v2[1]);
      if (d1 < 1e-9 || d2 < 1e-9) return null;
      const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (d1 * d2)));
      return +(Math.acos(cos) * 180 / Math.PI).toFixed(1);
    };
    const angles = {};
    BODY_ANGLES.forEach(function (def) { angles[def.id] = ang(def.a, def.b, def.c); });
    const gaze = (function () {
      const nose = byName.nose, le = byName.left_eye, re = byName.right_eye;
      if (!nose || !le || !re) return null;
      const midEye = { x: (le.x + re.x) / 2, y: (le.y + re.y) / 2 };
      return { dx: +(nose.x - midEye.x).toFixed(3), dy: +(nose.y - midEye.y).toFixed(3),
        note: 'hướng nhìn 2D (mũi so với trung điểm 2 mắt) — không có độ sâu 3D' };
    })();
    const present = points.filter(function (p) { return p && p.conf !== 0; }).length;
    return { ok: true, via: 'keypoints-2d-given', keypointsPresent: present + '/' + KEYPOINTS_33.length,
      angles: angles, gaze: gaze, roles: MAP_2D_TO_ROLE,
      note: 'Góc tính từ keypoint 2D ĐÃ CÓ (model thật hoặc nhập tay). Đây là góc PHẲNG trên ảnh — không phải góc khớp 3D; chuyển sang skeleton cần khớp xương thủ công + user duyệt.' };
  }

  /* ================= 4 · POSE MATCHING TỪ THƯ VIỆN (dữ liệu thật) ================= */
  function _eulerCompare(a, b) {
    const roles = {};
    for (const k in (a.joints || {})) roles[k] = 1;
    for (const k in (b.joints || {})) roles[k] = 1;
    let max = 0, sum = 0, n = 0; const perJoint = {};
    for (const role in roles) {
      const ea = (a.joints || {})[role] || [0, 0, 0], eb = (b.joints || {})[role] || [0, 0, 0];
      let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(ea[c] - eb[c]));
      perJoint[role] = +d.toFixed(2); max = Math.max(max, d); sum += d; n++;
    }
    let hipsMm = 0;
    const ha = a.hips || [0, 0, 0], hb = b.hips || [0, 0, 0];
    for (let c = 0; c < 3; c++) hipsMm = Math.max(hipsMm, Math.abs(ha[c] - hb[c]) * 1000);
    return { ok: true, method: 'euler', maxDeltaDeg: +max.toFixed(2), meanDeltaDeg: n ? +(sum / n).toFixed(2) : 0,
      hipsDeltaMm: +hipsMm.toFixed(1), perJoint: perJoint, jointsCompared: n };
  }
  function comparePosePair(a, b, sc) {
    if (!a || !b) return { ok: false, missing: ['thiếu pose để so'] };
    if (hasPL() && typeof _PL().comparePoses === 'function') {
      try { return _PL().comparePoses(a, b, sc || null); } catch (e) { /* rớt về euler */ }
    }
    return _eulerCompare(a, b);
  }
  function _scoreOf(cmp) {
    if (!cmp || !cmp.ok) return 0;
    const s = 100 - (cmp.meanDeltaDeg || 0) * 1.5 - (cmp.maxDeltaDeg || 0) * 0.3 - (cmp.hipsDeltaMm || 0) * 0.02;
    return Math.max(0, Math.min(100, +s.toFixed(1)));
  }
  function seedLibrary() {
    if (!hasPL() || typeof _PL().newLibrary !== 'function' || typeof _PL().seedLibrary !== 'function')
      return { ok: false, missing: ['POSELIB.newLibrary/seedLibrary chưa có (thiếu 153_poselib.js)'] };
    const lib = _PL().newLibrary();
    const r = _PL().seedLibrary(lib);
    if (r && r.ok === false) return r;
    return { ok: true, library: lib, poses: lib.poses };
  }
  function matchPoseToLibrary(pose, lib, opts) {
    opts = opts || {};
    if (!pose) return { ok: false, missing: ['thiếu pose để khớp'] };
    const libObj = lib || seedLibrary();
    const poses = (libObj && libObj.poses) || (libObj && libObj.library && libObj.library.poses) || [];
    if (!poses.length) return { ok: false, missing: ['thư viện pose rỗng — nạp POSELIB 153 trước'] };
    const ranked = poses.map(function (p) {
      const cmp = comparePosePair(pose, p, opts.sc || null);
      return { id: p.id, name: p.name, category: p.category || '', score: _scoreOf(cmp),
        maxDeltaDeg: cmp.maxDeltaDeg, meanDeltaDeg: cmp.meanDeltaDeg, hipsDeltaMm: cmp.hipsDeltaMm };
    }).sort(function (a, b) { return b.score - a.score; });
    const top = ranked.slice(0, opts.topN || 5);
    return { ok: true, method: 'pose-library-match (POSELIB.comparePoses)', via: 'library',
      total: poses.length, ranked: top, best: top[0] || null,
      note: 'Khớp bằng so sánh Euler từng khớp với pose thật trong thư viện (153). Đây là pose GẦN NHẤT trong thư viện, không phải pose ước lượng từ ảnh.' };
  }
  function matchImageManually(image, poseId, lib, opts) {
    opts = opts || {};
    const libObj = lib || seedLibrary();
    const poses = (libObj && libObj.poses) || (libObj && libObj.library && libObj.library.poses) || [];
    const pose = poses.find(function (p) { return p.id === poseId; });
    if (!pose) return { ok: false, error: 'không có pose "' + poseId + '" trong thư viện (' + poses.length + ' pose)' };
    return { ok: true, method: 'manual-library-match', image: image ? (image.file || image.id) : '?',
      poseId: pose.id, poseName: pose.name, pose: pose,
      note: 'User TỰ CHỌN pose "' + pose.name + '" trong thư viện cho ảnh này — KHÔNG phải model ước lượng từ ảnh. Ghi rõ method để không ai nhầm thành AI pose.' };
  }
  function captureFramePose(sc, anim, frame) {
    if (!hasPOSE() || !hasSK() || !hasPL()) return { ok: false, missing: ['cần POSE + SK + POSELIB để chụp pose ở frame'] };
    if (!sc || !anim || !anim.n) return { ok: false, missing: ['không có rig/clip'] };
    const f = Math.max(0, Math.min(anim.n - 1, Math.round(frame || 0)));
    try {
      const p = _POSE().sample(sc, anim, f);
      const cap = _PL().capturePose(sc, p, {});
      if (!cap || cap.ok === false) return { ok: false, missing: cap && cap.missing ? cap.missing : ['capturePose lỗi'] };
      return { ok: true, frame: f, clip: anim.name || '', pose: cap.pose || cap };
    } catch (e) { return { ok: false, error: 'captureFramePose lỗi: ' + e.message }; }
  }
  function matchFrameToLibrary(sc, anim, frame, lib, opts) {
    const cap = captureFramePose(sc, anim, frame);
    if (!cap.ok) return cap;
    const m = matchPoseToLibrary(cap.pose, lib, opts);
    m.frame = cap.frame; m.clip = cap.clip;
    return m;
  }
  function comparePoseToClip(pose, sc, anim, opts) {
    opts = opts || {};
    if (!pose) return { ok: false, missing: ['thiếu pose để so'] };
    if (!sc || !anim || !anim.n) return { ok: false, missing: ['không có rig/clip'] };
    if (!hasPOSE() || !hasPL()) return { ok: false, missing: ['cần POSE + POSELIB để so pose với clip'] };
    const step = Math.max(1, Math.round(opts.step || 1));
    const rows = [];
    for (let f = 0; f < anim.n; f += step) {
      const cap = captureFramePose(sc, anim, f);
      if (!cap.ok) continue;
      const cmp = comparePosePair(pose, cap.pose, sc);
      rows.push({ frame: f, t: +(f / anim.fps).toFixed(3), score: _scoreOf(cmp),
        maxDeltaDeg: cmp.maxDeltaDeg, meanDeltaDeg: cmp.meanDeltaDeg, hipsDeltaMm: cmp.hipsDeltaMm });
    }
    if (!rows.length) return { ok: false, error: 'không so được frame nào' };
    const best = rows.slice().sort(function (a, b) { return b.score - a.score; })[0];
    const worst = rows.slice().sort(function (a, b) { return a.score - b.score; })[0];
    return { ok: true, clip: anim.name || '', frames: anim.n, scanned: rows.length, step: step,
      best: best, worst: worst, rows: rows,
      note: 'So pose với từng frame clip thật (chụp pose ở frame → comparePoses). Score = 100 − mean×1.5 − max×0.3 − hips×0.02 (công thức nội bộ, ghi rõ).' };
  }

  /* ================= 5 · POSE EDITOR AI (procedural trên pose JSON) ================= */
  const ROM = { // ROM người thật (độ, Euler XYZ cục bộ so với tư thế nghỉ) — heuristic, ghi rõ khi áp.
    spine: [[-30, 40], [-40, 40], [-30, 30]], chest: [[-20, 30], [-30, 30], [-25, 25]],
    neck: [[-40, 30], [-70, 70], [-40, 40]], head: [[-40, 30], [-70, 70], [-40, 40]],
    upperarm_L: [[-170, 60], [-90, 90], [-170, 170]], upperarm_R: [[-170, 60], [-90, 90], [-170, 170]],
    lowerarm_L: [[-145, 5], [-90, 90], [-10, 10]], lowerarm_R: [[-145, 5], [-90, 90], [-10, 10]],
    hand_L: [[-70, 80], [-30, 30], [-30, 30]], hand_R: [[-70, 80], [-30, 30], [-30, 30]],
    upperleg_L: [[-120, 30], [-45, 45], [-40, 40]], upperleg_R: [[-120, 30], [-45, 45], [-40, 40]],
    lowerleg_L: [[0, 140], [-10, 10], [-10, 10]], lowerleg_R: [[0, 140], [-10, 10], [-10, 10]],
    foot_L: [[-50, 40], [-20, 20], [-20, 20]], foot_R: [[-50, 40], [-20, 20], [-20, 20]],
    toe_L: [[-60, 30], [-10, 10], [-10, 10]], toe_R: [[-60, 30], [-10, 10], [-10, 10]]
  };
  const MIRROR_PAIR = { upperarm_L: 'upperarm_R', upperarm_R: 'upperarm_L', lowerarm_L: 'lowerarm_R', lowerarm_R: 'lowerarm_L',
    hand_L: 'hand_R', hand_R: 'hand_L', upperleg_L: 'upperleg_R', upperleg_R: 'upperleg_L',
    lowerleg_L: 'lowerleg_R', lowerleg_R: 'lowerleg_L', foot_L: 'foot_R', foot_R: 'foot_L', toe_L: 'toe_R', toe_R: 'toe_L' };
  const ALL_ROLES = ['hips', 'spine', 'chest', 'neck', 'head', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R',
    'hand_L', 'hand_R', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'foot_L', 'foot_R', 'toe_L', 'toe_R'];
  function _clonePose(p) { return JSON.parse(JSON.stringify(p)); }
  function _wrap180(v) { let x = v % 360; if (x > 180) x -= 360; if (x < -180) x += 360; return x; }
  function mirrorPose(pose, sc) {
    if (!pose) return { ok: false, missing: ['thiếu pose'] };
    if (sc && hasPL() && typeof _PL().mirrorPoseJson === 'function') {
      try { const r = _PL().mirrorPoseJson(sc, pose, {}); if (r.ok) return { ok: true, pose: r.pose, via: 'POSELIB.mirrorPoseJson' }; } catch (e) { /* fallback dưới */ }
    }
    const p = _clonePose(pose); const j = p.joints || {};
    const out = {};
    Object.keys(j).forEach(function (role) {
      const mirror = MIRROR_PAIR[role];
      const e = j[role];
      if (mirror) out[mirror] = [e[0], -e[1], -e[2]];
      else out[role] = [e[0], -e[1], -e[2]];
    });
    p.joints = out;
    if (p.hips) p.hips = [p.hips[0], p.hips[1], -p.hips[2]];
    if (p.hipsRot) p.hipsRot = [p.hipsRot[0], -p.hipsRot[1], -p.hipsRot[2]];
    if (p.hands) p.hands = { L: p.hands.R || p.hands.L, R: p.hands.L || p.hands.R };
    return { ok: true, pose: p, via: 'mirror-fallback (đổi L/R + lật Y/Z)' };
  }
  function symmetryReport(pose, sc) {
    if (!pose) return { ok: false, missing: ['thiếu pose'] };
    const m = mirrorPose(pose, sc);
    if (!m.ok) return m;
    const cmp = comparePosePair(pose, m.pose, null);
    return { ok: true, method: 'pose vs mirror(pose) — comparePoses',
      maxDeltaDeg: cmp.maxDeltaDeg, meanDeltaDeg: cmp.meanDeltaDeg, perJoint: cmp.perJoint || {},
      symmetric: (cmp.maxDeltaDeg || 0) <= 5,
      note: 'Pose đối xứng khi maxDelta ≤ 5° so với bản mirror. Lệch lớn = tay/chân 2 bên không đối xứng (hoặc pose vốn bất đối xứng như vung kiếm — đọc kèm ngữ cảnh).' };
  }
  function completePose(pose, opts) {
    opts = opts || {};
    if (!pose) return { ok: false, missing: ['thiếu pose'] };
    const p = _clonePose(pose); p.joints = p.joints || {};
    const filled = [];
    ALL_ROLES.forEach(function (role) {
      if (role === 'hips' || p.joints[role]) return;
      const mirror = MIRROR_PAIR[role];
      if (mirror && p.joints[mirror]) {
        const e = p.joints[mirror]; p.joints[role] = [e[0], -e[1], -e[2]]; filled.push(role + ' (mirror từ ' + mirror + ')');
      } else { p.joints[role] = [0, 0, 0]; filled.push(role + ' (về tư thế nghỉ 0°)'); }
    });
    if (!p.hands) p.hands = { L: 'rest_open', R: 'rest_open' };
    return { ok: true, pose: p, filled: filled, via: 'procedural-completion',
      note: 'Hoàn thiện khớp thiếu: ưu tiên mirror từ bên đối diện, còn lại về tư thế nghỉ. Không bịa góc — khớp điền đều ghi rõ nguồn.' };
  }
  function correctPose(pose, opts) {
    opts = opts || {};
    if (!pose) return { ok: false, missing: ['thiếu pose'] };
    const p = _clonePose(pose); p.joints = p.joints || {};
    const corrections = [];
    Object.keys(p.joints).forEach(function (role) {
      const e = p.joints[role];
      for (let c = 0; c < 3; c++) {
        const w = _wrap180(e[c]);
        if (w !== e[c]) { corrections.push(role + '[' + c + ']: ' + e[c] + '° → wrap ' + w + '°'); e[c] = w; }
        if (opts.rom) {
          const lim = ROM[role];
          if (lim) {
            const cl = Math.max(lim[c][0], Math.min(lim[c][1], e[c]));
            if (cl !== e[c]) { corrections.push(role + '[' + c + ']: ' + e[c] + '° → kẹp ROM [' + lim[c][0] + ',' + lim[c][1] + '] = ' + cl + '°'); e[c] = cl; }
          }
        }
      }
    });
    return { ok: true, pose: p, corrections: corrections, romApplied: !!opts.rom,
      note: 'Correction: wrap góc về [-180,180] luôn; kẹp ROM người thật chỉ khi rom:true (bảng ROM heuristic — xem ROM trong code, không phải đo y khoa).' };
  }
  function blendPoses(a, b, t, sc) {
    if (!a || !b) return { ok: false, missing: ['thiếu 2 pose để nội suy'] };
    t = Math.max(0, Math.min(1, t == null ? 0.5 : t));
    if (sc && hasPL() && typeof _PL().blendPosePair === 'function') {
      try { const r = _PL().blendPosePair(sc, a, b, t); if (r.ok) return { ok: true, pose: r.pose, t: t, via: 'POSELIB.blendPosePair' }; } catch (e) { /* fallback */ }
    }
    const pa = _clonePose(a), pb = _clonePose(b);
    const out = _clonePose(a); out.joints = out.joints || {};
    const roles = {};
    Object.keys(pa.joints || {}).forEach(function (k) { roles[k] = 1; });
    Object.keys(pb.joints || {}).forEach(function (k) { roles[k] = 1; });
    Object.keys(roles).forEach(function (role) {
      const ea = (pa.joints || {})[role] || [0, 0, 0], eb = (pb.joints || {})[role] || [0, 0, 0];
      out.joints[role] = [0, 1, 2].map(function (c) {
        let d = _wrap180(eb[c] - ea[c]); return +((ea[c] + d * t)).toFixed(3);
      });
    });
    const ha = pa.hips || [0, 0, 0], hb = pb.hips || [0, 0, 0];
    out.hips = [0, 1, 2].map(function (c) { return +((ha[c] + (hb[c] - ha[c]) * t)).toFixed(4); });
    return { ok: true, pose: out, t: t, via: 'blend-fallback (lerp Euler shortest-path)' };
  }
  function _rng(seed) { let a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function varyPose(pose, seed, amountDeg) {
    if (!pose) return { ok: false, missing: ['thiếu pose'] };
    seed = seed == null ? 1 : (seed >>> 0);
    amountDeg = amountDeg == null ? 5 : amountDeg;
    const rnd = _rng(seed);
    const p = _clonePose(pose); p.joints = p.joints || {};
    Object.keys(p.joints).forEach(function (role) {
      for (let c = 0; c < 3; c++) p.joints[role][c] = +_wrap180(p.joints[role][c] + (rnd() * 2 - 1) * amountDeg).toFixed(2);
    });
    return { ok: true, pose: p, seed: seed, amountDeg: amountDeg, via: 'procedural-variation (mulberry32, tái tạo được từ seed)',
      note: 'Biến thể seeded: cùng seed + cùng pose gốc → cùng kết quả. Không phải AI sáng tạo — là nhiễu có kiểm soát trong ±' + amountDeg + '°.' };
  }
  function refinePose(pose, opts) {
    opts = opts || {};
    const deadband = opts.deadband == null ? 0.5 : opts.deadband;
    if (!pose) return { ok: false, missing: ['thiếu pose'] };
    const p = _clonePose(pose); p.joints = p.joints || {};
    let changed = 0;
    Object.keys(p.joints).forEach(function (role) {
      for (let c = 0; c < 3; c++) {
        const v = p.joints[role][c];
        const r = Math.abs(v) < deadband ? 0 : +v.toFixed(1);
        if (r !== v) changed++;
        p.joints[role][c] = r;
      }
    });
    return { ok: true, pose: p, changed: changed, deadband: deadband, via: 'procedural-refinement',
      note: 'Refinement: làm tròn 0.1° + đưa góc nhỏ hơn deadband về 0 (khử nhiễu tay).' };
  }
  function constrainPose(pose, opts) {
    opts = opts || {};
    if (!pose) return { ok: false, missing: ['thiếu pose'] };
    const p = _clonePose(pose); p.joints = p.joints || {};
    const applied = [];
    if (opts.minHipsY != null) {
      p.hips = p.hips || [0, 0, 0];
      if (p.hips[1] < opts.minHipsY) { applied.push('hips.y: ' + p.hips[1] + ' → kẹp sàn ' + opts.minHipsY); p.hips[1] = opts.minHipsY; }
    }
    if (opts.lockFeet) {
      ['foot_L', 'foot_R'].forEach(function (r) { if (p.joints[r]) { p.joints[r] = [0, 0, 0]; applied.push(r + ' về 0° (khóa bàn chân)'); } });
    }
    const corr = correctPose(p, { rom: !!opts.rom });
    return { ok: true, pose: corr.pose, applied: applied.concat(corr.corrections), via: 'procedural-constraints',
      note: 'Constraints: kẹp hông theo sàn + khóa bàn chân + (tùy chọn) ROM. Không mô phỏng vật lý thật.' };
  }
  function transferPose(pose, targetSc) {
    if (!pose) return { ok: false, missing: ['thiếu pose'] };
    if (!targetSc || !hasSK()) return { ok: true, pose: _clonePose(pose), mapped: Object.keys(pose.joints || {}), unmapped: [],
      note: 'Transfer không có rig đích: pose giữ nguyên theo ROLE (schema 153 dùng được cho Mixamo/Tripo/CMU qua SK.roles). Đưa rig đích vào để kiểm role thiếu.' };
    const R = _SK().roles(targetSc);
    const mapped = [], unmapped = [];
    Object.keys(pose.joints || {}).forEach(function (role) { if (R[role] != null) mapped.push(role); else unmapped.push(role); });
    return { ok: true, pose: _clonePose(pose), mapped: mapped, unmapped: unmapped,
      note: 'Transfer theo ROLE (không đổi góc): role nào rig đích không có thì liệt kê ở unmapped — khớp đó giữ tư thế nghỉ khi áp.' };
  }

  /* ================= 6 · POSE → MOTION (chuỗi pose / 2 ảnh) ================= */
  function _smooth(u) { return u * u * (3 - 2 * u); }
  function motionBetweenPoses(sc, poseA, poseB, frames, fps, opts) {
    opts = opts || {};
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE (10) + SK (02)'] };
    if (!poseA || !poseB) return { ok: false, missing: ['thiếu 2 pose'] };
    frames = Math.max(2, Math.round(frames || 30)); fps = fps || 30;
    const POSE = _POSE(), SK = _SK();
    const name = opts.name || 'PoseBlend_' + (poseA.name || 'A') + '_to_' + (poseB.name || 'B');
    const anim = POSE.restAnim(sc, frames, fps, name);
    const R = SK.roles(sc);
    const jointsAll = sc.joints;
    for (let k = 0; k < frames; k++) {
      const u = _smooth(frames === 1 ? 0 : k / (frames - 1));
      const b = blendPoses(poseA, poseB, u, sc);
      if (!b.ok) return b;
      const p = POSE.fromRest(sc);
      Object.keys(b.pose.joints || {}).forEach(function (role) {
        const j = R[role]; if (j == null) return;
        POSE.setLocalEuler(p, j, b.pose.joints[role]);
      });
      if (R.hips != null && b.pose.hips) {
        const restHip = sc.nodes[R.hips].t.slice();
        p.t[R.hips] = [restHip[0] + b.pose.hips[0], restHip[1] + b.pose.hips[1], restHip[2] + b.pose.hips[2]];
      }
      POSE.writeFrame(anim, k, p, jointsAll);
    }
    return { ok: true, via: 'procedural', anim: anim, name: name, frames: frames, fps: fps,
      from: poseA.name || poseA.id || '?', to: poseB.name || poseB.id || '?',
      note: 'Chuyển động giữa 2 pose = NỘI SUY PROCEDURAL (smoothstep) — không phải motion capture, không có thông tin vận tốc thật từ ảnh.' };
  }
  function poseToMotion(sc, poseList, opts) {
    opts = opts || {};
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE (10) + SK (02)'] };
    if (!Array.isArray(poseList) || poseList.length < 1) return { ok: false, missing: ['cần ≥ 1 pose (mỗi ảnh = 1 pose đã match thủ công)'] };
    const fps = opts.fps || 30;
    const framesPerPose = Math.max(2, Math.round(opts.framesPerPose || 15));
    const holdFrames = Math.max(0, Math.round(opts.holdFrames || 0));
    const poses = poseList.map(function (it) { return it.pose || it; });
    const names = poseList.map(function (it) { return (it.pose || it).name || (it.pose || it).id || '?'; });
    const total = poses.length * framesPerPose + Math.max(0, poses.length - 1) * holdFrames;
    const POSE = _POSE(), SK = _SK();
    const name = opts.name || ('PoseSeq_' + poses.length + 'poses');
    const anim = POSE.restAnim(sc, total, fps, name);
    const R = SK.roles(sc);
    const jointsAll = sc.joints;
    const writePoseFrame = function (k, pose) {
      const p = POSE.fromRest(sc);
      Object.keys(pose.joints || {}).forEach(function (role) {
        const j = R[role]; if (j == null) return;
        POSE.setLocalEuler(p, j, pose.joints[role]);
      });
      if (R.hips != null && pose.hips) {
        const restHip = sc.nodes[R.hips].t.slice();
        p.t[R.hips] = [restHip[0] + pose.hips[0], restHip[1] + pose.hips[1], restHip[2] + pose.hips[2]];
      }
      POSE.writeFrame(anim, k, p, jointsAll);
    };
    let k = 0;
    for (let i = 0; i < poses.length; i++) {
      if (i === 0) {
        for (let h = 0; h < framesPerPose; h++) writePoseFrame(k++, poses[0]);
      } else {
        for (let h = 0; h < framesPerPose; h++) {
          const u = _smooth(h / framesPerPose);
          const b = blendPoses(poses[i - 1], poses[i], u, sc);
          writePoseFrame(k++, b.pose);
        }
        for (let h = 0; h < holdFrames; h++) writePoseFrame(k++, poses[i]);
      }
    }
    return { ok: true, via: 'procedural', anim: anim, name: name, frames: total, fps: fps,
      poses: names, framesPerPose: framesPerPose, holdFrames: holdFrames,
      note: 'Animation từ bộ ảnh tham chiếu = chuỗi pose đã match THỦ CÔNG (mỗi ảnh 1 pose thư viện) + nội suy smoothstep giữa các pose. Ghi rõ procedural — không phải mocap từ ảnh.' };
  }

  /* ================= 7 · SELF-CHECK (Node, không DOM) ================= */
  function selfCheck() {
    const checks = [];
    const ck = function (name, ok, value, detail) { checks.push({ name: name, st: ok ? 'PASS' : 'FAIL', value: value, detail: detail || '' }); };
    const st = checkEstimator();
    ck('estimator mặc định NOT_CONNECTED (chưa có model)', st.status === 'NOT_CONNECTED' && st.connected === false, st.status, st.reason.slice(0, 80));
    ck('estimateFromImage chặn + không trả keypoint', (function () { const r = estimateFromImage({ file: 'test.png' }); return !r.ok && r.status === 'NOT_CONNECTED' && !r.keypoints; })(), 'NOT_CONNECTED, no keypoints');
    ck('LIMITS ghi rõ 1 ảnh thiếu thông tin 3D', LIMITS.join(' ').indexOf('KHÔNG cho đủ thông tin chuyển động 3D') >= 0, LIMITS.length + ' giới hạn đã ghi');
    // PNG tổng hợp tối thiểu: signature + IHDR (w=320,h=240)
    const png = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, 64, 0, 0, 0, 240, 8, 2, 0, 0, 0]);
    const vp = validateImageBytes(png, 'synth.png');
    ck('validate PNG tổng hợp (320×240)', vp.ok && vp.format === 'png' && vp.width === 320 && vp.height === 240, vp.format + ' ' + vp.width + '×' + vp.height);
    // JPEG tổng hợp: SOI + APP0 + SOF0 (w=160,h=120)
    const jpg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xFF, 0xC0, 0, 17, 8, 0, 120, 0, 160, 3, 1, 34, 0, 2, 17, 1, 3, 17, 1]);
    const vj = validateImageBytes(jpg, 'synth.jpg');
    ck('validate JPEG tổng hợp (160×120)', vj.ok && vj.format === 'jpeg' && vj.width === 160 && vj.height === 120, vj.format + ' ' + vj.width + '×' + vj.height);
    // WebP tổng hợp: RIFF + WEBP + VP8X (w=64,h=48)
    const webp = new Uint8Array([82, 73, 70, 70, 30, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 88, 10, 0, 0, 0, 0, 0, 0, 0, 63, 0, 0, 47, 0, 0]);
    const vw = validateImageBytes(webp, 'synth.webp');
    ck('validate WebP tổng hợp (64×48)', vw.ok && vw.format === 'webp' && vw.width === 64 && vw.height === 48, vw.format + ' ' + vw.width + '×' + vw.height);
    const bad = validateImageBytes(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 'bad.bin');
    ck('validate file rác → từ chối', !bad.ok, bad.error || '');
    const lib = seedLibrary();
    const seedPose = (lib.ok && lib.poses && lib.poses[0]) ? lib.poses[0] :
      { id: 'fallback-stand', name: 'Đứng thở', joints: { upperarm_L: [0, 0, -78], upperarm_R: [0, 0, 78] }, hips: [0, 0, 0] };
    ck('thư viện pose có dữ liệu thật', !!seedPose.joints, lib.ok ? (lib.poses.length + ' pose seed') : 'fallback pose nội bộ (POSELIB chưa nạp)');
    const mir = mirrorPose(seedPose);
    ck('mirrorPose chạy được', mir.ok && !!mir.pose, mir.via || '');
    const sym = symmetryReport(seedPose);
    ck('symmetryReport chạy được', sym.ok && typeof sym.maxDeltaDeg === 'number', 'maxDelta=' + sym.maxDeltaDeg + '°');
    const comp = completePose({ id: 'x', joints: { upperarm_L: [0, 0, -78] } });
    ck('completePose điền khớp thiếu', comp.ok && comp.pose.joints.upperarm_R && comp.filled.length > 0, comp.filled.length + ' khớp điền');
    const v1 = varyPose(seedPose, 42, 5), v2 = varyPose(seedPose, 42, 5);
    ck('varyPose seeded tái tạo được', JSON.stringify(v1.pose) === JSON.stringify(v2.pose), 'seed 42, ±5°');
    const bl = blendPoses(seedPose, seedPose, 0.5);
    ck('blendPoses pose với chính nó = không đổi', bl.ok && JSON.stringify(bl.pose.joints) === JSON.stringify(seedPose.joints), 't=0.5');
    const kp = estimateFromKeypoints2D([{ name: 'left_shoulder', x: 0.4, y: 0.3, conf: 1 }, { name: 'left_elbow', x: 0.35, y: 0.5, conf: 1 }, { name: 'left_wrist', x: 0.4, y: 0.7, conf: 1 }, { name: 'left_hip', x: 0.42, y: 0.6, conf: 1 }]);
    ck('góc khuỷu từ keypoint 2D cho trước', kp.ok && typeof kp.angles.elbow_L === 'number' && kp.angles.knee_L === null, 'elbow_L=' + kp.angles.elbow_L + '°, knee_L=null (thiếu điểm)');
    const m = matchPoseToLibrary(seedPose, lib.ok ? lib : null, { topN: 3 });
    ck('matchPoseToLibrary: pose seed khớp chính nó hạng 1', m.ok && m.best && m.best.id === seedPose.id && m.best.score === 100, 'best=' + (m.best && m.best.id) + ' score=' + (m.best && m.best.score));
    const pass = checks.filter(function (c) { return c.st === 'PASS'; }).length;
    return { pass: pass, fail: checks.length - pass, total: checks.length, checks: checks };
  }

  const api = { VERSION: VERSION, CDN: CDN, MODEL_URL: MODEL_URL, LIMITS: LIMITS,
    KEYPOINTS_33: KEYPOINTS_33, MAP_2D_TO_ROLE: MAP_2D_TO_ROLE, BODY_ANGLES: BODY_ANGLES, GAZE_POINTS: GAZE_POINTS,
    checkEstimator: checkEstimator, checkEstimatorAsync: checkEstimatorAsync,
    validateImageBytes: validateImageBytes, importImageRecord: importImageRecord,
    estimateFromImage: estimateFromImage, estimateFromKeypoints2D: estimateFromKeypoints2D,
    seedLibrary: seedLibrary, matchPoseToLibrary: matchPoseToLibrary, matchImageManually: matchImageManually,
    captureFramePose: captureFramePose, matchFrameToLibrary: matchFrameToLibrary, comparePoseToClip: comparePoseToClip,
    mirrorPose: mirrorPose, symmetryReport: symmetryReport, completePose: completePose,
    correctPose: correctPose, blendPoses: blendPoses, varyPose: varyPose, refinePose: refinePose,
    constrainPose: constrainPose, transferPose: transferPose,
    motionBetweenPoses: motionBetweenPoses, poseToMotion: poseToMotion,
    selfCheck: selfCheck };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.IMAGETOPOSE = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = IMAGETOPOSE;
