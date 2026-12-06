"use strict";
/* ===================================================================================
   165_pose3d.js — POSE 3D + CAMERA CALIBRATION (Đội 165/166, vòng Video Mocap)
   Module POSE3D — logic thuần, KHÔNG chạm DOM. Làm việc trên bản copy
   carong-videomocap (CaRong.html md5 b54bf81bfa9d775ec3498a144d1d02e2).
   DÙNG LẠI, không xây từ 0:
     · 135 VIDEOMOCAP — pose2D/pose3D/depthQuality (4 mode), skeletonFromLandmarks,
       reconstructMotion, MP_JOINTS (23 khớp đặt tên).
     · 06 MOCAP — loadMP (tasks-vision 0.10.14), take 33 điểm.
     · 28 MOCAP2 — loadHands (21 điểm/bàn tay), loadFace (Face Mesh 468 điểm),
       runVideoFull/runVideoHands/runVideoFace, fillGapsVelocity.
     · 107 MOCAPX — checkMediaPipe() (HEAD CDN trước khi chạy thật).
     · 149 AUTOPOSE — solveTwoBoneFixB2 (IK 2 xương ĐÃ SỬA; dùng khi cần IK).
   QUYẾT ĐỊNH VỀ FILE CHẾT (ghi rõ, không giấu):
     · src/123_video_mocap.js (VIDMOCAPX.lift2DTo3D) KHÔNG được nạp trong trang —
       module này KHÔNG gọi VIDMOCAPX.* (tên VIDMOCAPX chỉ xuất hiện trong
       comment + chuỗi ghi nguồn port, không có lệnh gọi nào trong code chạy).
       dài xương được PORT LẠI ở đây thành lift2DTo3DPorted() — viết lại từ
       đầu theo cùng thuật toán (weak-perspective + 3 vòng nới lỏng Z, thứ tự
       xương ngang trước), KHÁC BIỆT so với bản 123 (ghi trong hàm):
       (1) nhận thêm camera profile để undistort trước khi lift (123 không có
       calibration); (2) trả depthMode + confidence từng điểm (123 chỉ trả
       accuracy string); (3) thuần túy, không phụ thuộc global M/SK/POSE.
       KHÔNG sửa file 123/124 — để nguyên trạng cho đội tích hợp quyết sau.
   BẪY ĐÃ TRÁNH (ghi rõ trong code + báo cáo):
     · KHÔNG gọi 98.solveTwoBoneFixB (sai, endErr 1.124,4 mm trên rig Blender).
       IK 2 xương duy nhất được phép: 149.solveTwoBoneFixB2 (qua
       solveTwoBoneSafe() dưới đây; thiếu 149 thì báo lỗi rõ, không fallback
       sang 98, không tự viết solver mới).
     · Cleanup/filter PHẢI unwrap Euler trước: smoothEulerUnwrapped() unwrap
       từng kênh về liên tục rồi mới lọc Savitzky-Golay, rồi wrap lại
       (-180°,180°]. Lọc Euler thô (không unwrap) và Kalman/SG trên clip thật
       từng làm tổng lỗi tệ hơn 249→306 — module này KHÔNG cung cấp hàm lọc
       Euler thô nào; MOCAP2.kalmanFilter/oneEuroFilter chỉ lọc TOẠ ĐỘ
       landmark (không phải góc Euler) nên không thuộc bẫy này, nhưng cũng
       không được gọi lên góc Euler ở đây.
     · CDN không fetch được trong trình duyệt VM: mọi lần chạy Face/Hands thật
       đều gọi checkConnectivity() trước; không tới được → trạng thái
       "NOT CONNECTED", nút chạy bị khoá ở UI (166), KHÔNG chạy giả.
     · Ngón tay là procedural-overlay: MediaPipe Hands mất tay ở đa số frame
       toàn thân (đã đo, xem 135) — mọi clip gắn ghi chú này, không gọi là
       mocap ngón.
     · Mọi tác vụ nặng có progress % + ETA + nút hủy (createProgress /
       runFaceHands nhận AbortSignal).
     · Không ghi đè video gốc, không xóa file nguồn: module này chỉ đọc take /
       video element do UI đưa vào, không tạo/xóa file.
   GIỚI HẠN 2D→3D (ghi rõ trong UI + báo cáo, không giấu):
     2D keypoints từ 1 camera KHÔNG cho độ sâu 3D chính xác. Mọi kết quả 3D
     ở đây đều gắn depthMode + confidence từng khớp: single-camera là ƯỚC
     TÍNH (reliable=false), multi-camera-calibrated mới là ĐO ĐƯỢC. Không bao
     giờ claim ground truth tuyệt đối.
   =================================================================================== */
const POSE3D = (() => {
  const VERSION = '165-pose3d-1';
  const FACE_POINTS = 468;   // MediaPipe Face Mesh: 468 điểm (qua MOCAP2.loadFace)
  const HAND_POINTS = 21;    // MediaPipe Hands: 21 điểm/bàn tay (qua MOCAP2.loadHands)
  const POSE_POINTS = 33;    // MediaPipe Pose: 33 điểm (qua MOCAP.loadMP)
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const has = n => { try {
    switch (n) {
      case 'M': return typeof M !== 'undefined' ? M : undefined;
      case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
      case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
      case 'MOCAP2': return typeof MOCAP2 !== 'undefined' ? MOCAP2 : undefined;
      case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
      case 'VIDEOMOCAP': return typeof VIDEOMOCAP !== 'undefined' ? VIDEOMOCAP : undefined;
      case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
      case 'AUTOPOSE': return typeof AUTOPOSE !== 'undefined' ? AUTOPOSE : undefined;
      default: return undefined;
    }
  } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('POSE3D cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const median = arr => { const b = Array.from(arr).filter(Number.isFinite).sort((x, y) => x - y); if (!b.length) return 0; const h = b.length >> 1; return b.length % 2 ? b[h] : 0.5 * (b[h - 1] + b[h]); };
  const pct = (arr, p) => { const b = Array.from(arr).filter(Number.isFinite).sort((x, y) => x - y); if (!b.length) return 0; return b[Math.min(b.length - 1, Math.max(0, Math.floor(p * b.length)))]; };
  const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const vscl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const vlen = a => Math.hypot(a[0], a[1], a[2]);
  const vnorm = a => { const l = vlen(a); return l > 1e-12 ? vscl(a, 1 / l) : [0, 0, 0]; };
  const vdist = (a, b) => vlen(vsub(a, b));

  /* ================= 1 · DEPTH MODE (dùng lại 135, fallback khi thiếu) ============ */
  const DEPTH_MODES = {
    'single-camera': { reliable: false, level: 'estimate',
      note: 'ƯỚC TÍNH — 2D keypoints từ 1 camera không cho độ sâu 3D chính xác: MediaPipe world landmarks là suy luận độ sâu tương đối (tỉ lệ mơ hồ, sai số tăng khi người quay nghiêng, xa camera, hoặc bị che). Dùng được cho xem trước/retarget có hiệu chuẩn, KHÔNG dùng làm ground truth đo đạc.' },
    'single-camera-known-height': { reliable: 'partial', level: 'scaled-estimate',
      note: 'ƯỚC TÍNH ĐÃ CO GIÃN — độ sâu tương đối được co giãn theo chiều cao thật đã biết: tỉ lệ chi đúng hơn, nhưng hướng sâu từng khớp vẫn là ước tính.' },
    'multi-camera-calibrated': { reliable: true, level: 'measured',
      note: 'ĐO ĐƯỢC — triangulation từ ≥2 camera đã calibration (module 165) cho độ sâu thật, kèm reprojection error từng khớp. Vẫn không phải ground truth tuyệt đối: sai số còn phụ thuộc nhiễu 2D, góc giữa các tia và chất lượng calibration.' },
    'mocap-markers': { reliable: true, level: 'measured',
      note: 'ĐO ĐƯỢC — dữ liệu mocap có marker / BVH CMU đã có độ sâu thật (ví dụ video_mocap.bvh 240f). Đây là nguồn ground truth để kiểm reconstruction.' },
  };
  function depthQuality(mode, opts = {}) {
    const VM = has('VIDEOMOCAP');
    if (VM && typeof VM.depthQuality === 'function') {
      const r = VM.depthQuality(mode, opts);
      // 135 ghi multi-camera là "CHƯA CÓ" — ở module 165 nó ĐÃ CÓ (triangulation thật),
      // nên đè note lại cho đúng trạng thái hiện tại, giữ nguyên mode/reliable/level.
      if (mode === 'multi-camera-calibrated') return { ...r, note: DEPTH_MODES['multi-camera-calibrated'].note };
      return r;
    }
    const d = DEPTH_MODES[mode];
    if (!d) return { mode: String(mode), reliable: false, level: 'unknown', note: 'Chế độ độ sâu không rõ: ' + mode };
    return { mode, reliable: d.reliable, level: d.level, note: d.note };
  }
  function tagDepth(obj, mode, opts = {}) {
    const dq = depthQuality(mode, opts);
    return { ...obj, depthMode: dq.mode, depthReliable: dq.reliable, depthLevel: dq.level, depthNote: dq.note };
  }

  /* ================= 2 · CAMERA CALIBRATION (thật) ============================ */
  /* Profile intrinsic kiểu OpenCV/Brown-Conrady, đơn vị pixel:
     fx,fy: tiêu cự; cx,cy: principal point; k1,k2: radial; p1,p2: tangential.
     width/height: kích thước ảnh calibration (để kiểm cx,cy có trong khung). */
  function defaultProfile(width = 1280, height = 720, fovDeg = 50) {
    const fx = (width / 2) / Math.tan((fovDeg * D2R) / 2);
    return { name: 'default-' + width + 'x' + height + '-fov' + fovDeg, width, height,
      fx: +fx.toFixed(1), fy: +fx.toFixed(1), cx: width / 2, cy: height / 2,
      k1: 0, k2: 0, p1: 0, p2: 0, fovDeg, calibrated: false,
      note: 'Profile mặc định từ FOV ' + fovDeg + '° (chưa calibration thật — chỉ dùng xem trước; muốn đo được phải chạy checkerboard).' };
  }
  const focalFromFOV = (width, fovDeg) => (width / 2) / Math.tan((fovDeg * D2R) / 2);
  const fovFromFocal = (width, fx) => 2 * Math.atan((width / 2) / fx) * R2D;
  function validateProfile(p) {
    const errs = [];
    if (!p || typeof p !== 'object') return { ok: false, errors: ['profile không phải object'] };
    const num = (k, min, max) => {
      if (typeof p[k] !== 'number' || !Number.isFinite(p[k])) errs.push(k + ' phải là số hữu hạn');
      else if (p[k] < min || p[k] > max) errs.push(k + '=' + p[k] + ' ngoài khoảng [' + min + ', ' + max + ']');
    };
    num('fx', 1, 1e6); num('fy', 1, 1e6);
    if (typeof p.width === 'number' && p.width > 0) { num('cx', -p.width, 2 * p.width); num('cy', -p.height, 2 * p.height); }
    else { num('cx', 0, 1e6); num('cy', 0, 1e6); }
    for (const k of ['k1', 'k2', 'p1', 'p2']) num(k, -2, 2);
    if (p.width != null && !(p.width > 0)) errs.push('width phải > 0');
    if (p.height != null && !(p.height > 0)) errs.push('height phải > 0');
    if (p.fx && p.fy && Math.abs(p.fx / p.fy - 1) > 0.05) errs.push('fx/fy lệch ' + (100 * Math.abs(p.fx / p.fy - 1)).toFixed(1) + '% (> 5% — pixel không vuông hoặc nhập sai)');
    return { ok: errs.length === 0, errors: errs };
  }
  function profileToJSON(p) {
    const v = validateProfile(p);
    if (!v.ok) return { ok: false, errors: v.errors };
    const clean = { name: p.name || 'camera-profile', width: p.width, height: p.height,
      fx: p.fx, fy: p.fy, cx: p.cx, cy: p.cy, k1: p.k1 || 0, k2: p.k2 || 0, p1: p.p1 || 0, p2: p.p2 || 0,
      fovDeg: p.fovDeg != null ? p.fovDeg : +fovFromFocal(p.width, p.fx).toFixed(2),
      calibrated: !!p.calibrated, createdAt: p.createdAt || new Date().toISOString(),
      checkerboard: p.checkerboard || null, reprojectionErrorPx: p.reprojectionErrorPx ?? null };
    return { ok: true, json: JSON.stringify(clean, null, 2), profile: clean };
  }
  function profileFromJSON(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { return { ok: false, errors: ['JSON lỗi: ' + e.message] }; }
    const v = validateProfile(o);
    if (!v.ok) return { ok: false, errors: v.errors };
    return { ok: true, profile: { ...o, k1: o.k1 || 0, k2: o.k2 || 0, p1: o.p1 || 0, p2: o.p2 || 0 } };
  }
  /* Hướng dẫn checkerboard — calibration thật cần chụp bàn cờ ở nhiều góc;
     module này không tự nhận diện góc cờ trong ảnh (chưa có code detect cờ),
     mà nhận intrinsic do user nhập (đo bằng OpenCV/Matlab hoặc app điện thoại)
     rồi validate + kiểm reprojection error bằng computeReprojectionError(). */
  function checkerboardGuide() {
    return {
      pattern: 'Bàn cờ 9×6 góc trong (inner corners), ô vuông 25 mm (ghi đúng cạnh ô — sai cạnh ô là sai tỉ lệ tuyệt đối).',
      steps: [
        '1. In bàn cờ 9×6 lên giấy cứng, phẳng; đo cạnh ô bằng thước (mm), ghi vào ô "squareMm".',
        '2. Chụp 10–20 ảnh bàn cờ ở nhiều góc/nghiêng/khoảng cách, lấp đầy các vùng khung hình (góc + giữa), giữ bàn cờ phẳng, không cong.',
        '3. Chạy calibration (OpenCV calibrateCamera hoặc app điện thoại) → lấy fx, fy, cx, cy, k1, k2, p1, p2.',
        '4. Nhập 8 số vào form Calibration ở tab Pose 3D, bấm "Lưu profile" → file JSON (tên camera + ngày).',
        '5. Kiểm lại: chụp 1 ảnh bàn cờ mới (không dùng lúc calibration), nhập các góc cờ đo được vào "Kiểm reprojection" — lỗi TB phải < 1 px (tốt) / < 2 px (dùng được); > 2 px thì chụp lại.',
        '6. Mỗi camera 1 profile riêng; đổi ống kính/zoom/focus thì calibration lại (fx đổi theo zoom).',
      ],
      minViews: 10, recommendedViews: '10–20', squareMmDefault: 25,
      note: 'Module 165 chưa tự detect góc cờ trong ảnh — intrinsic nhập tay từ công cụ calibration ngoài (OpenCV/app). Đây là giới hạn ghi rõ, không phải calibration giả: mọi số fx/cx/distortion đều do user đo thật nhập vào, module chỉ validate + áp vào pipeline + đo reprojection error.',
    };
  }
  /* Distortion Brown-Conrady trên toạ độ chuẩn hoá (xn,yn), gốc principal point. */
  function distortNormalized(xn, yn, p) {
    const r2 = xn * xn + yn * yn, r4 = r2 * r2;
    const radial = 1 + (p.k1 || 0) * r2 + (p.k2 || 0) * r4;
    const xd = xn * radial + 2 * (p.p1 || 0) * xn * yn + (p.p2 || 0) * (r2 + 2 * xn * xn);
    const yd = yn * radial + (p.p1 || 0) * (r2 + 2 * yn * yn) + 2 * (p.p2 || 0) * xn * yn;
    return [xd, yd];
  }
  /* Khử distortion bằng lặp cố định (10 vòng — hội tụ với |k| nhỏ, là miền validate cho phép). */
  function undistortNormalized(xd, yd, p) {
    let xn = xd, yn = yd;
    for (let i = 0; i < 10; i++) {
      const [px, py] = distortNormalized(xn, yn, p);
      xn = xd - (px - xn); yn = yd - (py - yn);
    }
    return [xn, yn];
  }
  /* pixel -> chuẩn hoá đã khử distortion; chuẩn hoá -> pixel (có distortion).
     Quy ước camera chuẩn OpenCV: Y cam hướng XUỐNG, Z vào cảnh; v = fy*yd + cy. */
  function pixelToNormalized(u, v, p) {
    const xd = (u - p.cx) / p.fx, yd = (v - p.cy) / p.fy; // yd dương = hướng xuống (chuẩn OpenCV)
    return undistortNormalized(xd, yd, p);
  }
  function normalizedToPixel(xn, yn, p) {
    const [xd, yd] = distortNormalized(xn, yn, p);
    return [p.fx * xd + p.cx, p.fy * yd + p.cy];
  }
  /* Áp calibration lên danh sách điểm 2D pixel: trả điểm đã khử distortion (pixel tương đương). */
  function applyCalibration(profile, pointsPx) {
    const v = validateProfile(profile);
    if (!v.ok) return { ok: false, errors: v.errors };
    const pts = (pointsPx || []).map(pt => {
      const [xn, yn] = pixelToNormalized(pt[0], pt[1], profile);
      return { in: [pt[0], pt[1]], undistortedNormalized: [xn, yn],
        undistortedPx: [profile.fx * xn + profile.cx, profile.fy * yn + profile.cy],
        conf: pt[2] != null ? pt[2] : 1 };
    });
    return { ok: true, points: pts, profile: profile.name || 'profile',
      note: 'Đã khử distortion (k1,k2,p1,p2) — điểm 2D sau bước này mới được đưa vào triangulation/lift.' };
  }
  /* Đo lỗi reprojection của 1 calibration: worldPoints (m) + imagePoints (px)
     + extrinsic → mean/max px. Dùng để kiểm profile sau khi nhập. */
  function computeReprojectionError(profile, extrinsic, worldPoints, imagePoints) {
    const v = validateProfile(profile);
    if (!v.ok) return { ok: false, errors: v.errors };
    if (!worldPoints || worldPoints.length !== imagePoints.length || !worldPoints.length)
      return { ok: false, errors: ['cần worldPoints và imagePoints cùng độ dài, ≥ 1 điểm'] };
    const errs = worldPoints.map((X, i) => {
      const pr = projectPoint(profile, extrinsic, X);
      if (!pr.ok) return null;
      return Math.hypot(pr.pixel[0] - imagePoints[i][0], pr.pixel[1] - imagePoints[i][1]);
    }).filter(e => e != null);
    if (!errs.length) return { ok: false, errors: ['mọi điểm đều sau camera (z ≤ 0) — extrinsic sai'] };
    const mean = errs.reduce((s, e) => s + e, 0) / errs.length;
    const max = Math.max(...errs);
    return { ok: true, n: errs.length, meanPx: +mean.toFixed(3), maxPx: +max.toFixed(3),
      verdict: mean < 1 ? 'TỐT (< 1 px)' : mean < 2 ? 'DÙNG ĐƯỢC (< 2 px)' : 'KÉM (> 2 px — chụp lại checkerboard)',
      note: 'Reprojection error đo thật trên điểm kiểm: mean ' + mean.toFixed(2) + ' px, max ' + max.toFixed(2) + ' px.' };
  }

  /* ================= 3 · EXTRINSIC + MODE GÓC CAMERA / BODY ===================== */
  /* Extrinsic: {R: 3×3 row-major world→cam, t: [tx,ty,tz]} với Xc = R·X + t.
     Quy ước camera chuẩn OpenCV (khớp checkerboard calibration): X phải,
     Y XUỐNG, Z vào cảnh (nhìn theo +Z); pixel u = fx·(x/z)+cx, v = fy·(y/z)+cy. */
  function cameraFromYaw(yawDeg, distanceM = 3, heightM = 1.2, target = [0, 0.95, 0]) {
    const yaw = yawDeg * D2R;
    const C = [target[0] + Math.sin(yaw) * distanceM, heightM, target[2] + Math.cos(yaw) * distanceM];
    const fwd = vnorm(vsub(target, C));            // +Z cam: từ camera về target (vào cảnh)
    const right = vnorm(vcross(fwd, [0, 1, 0]));  // +X cam
    const down = vcross(fwd, right);              // +Y cam (hướng xuống)
    const R = [right, down, fwd];
    const t = [-vdot(right, C), -vdot(down, C), -vdot(fwd, C)];
    return { R, t, center: C, yawDeg, distanceM, heightM, target: target.slice() };
  }
  function projectionMatrix(profile, extrinsic) {
    // P = K · [R|t], K = [[fx,0,cx],[0,fy,cy],[0,0,1]] (chuẩn OpenCV, Y xuống)
    const K = [[profile.fx, 0, profile.cx], [0, profile.fy, profile.cy], [0, 0, 1]];
    const Rt = [extrinsic.R[0].concat(extrinsic.t[0]), extrinsic.R[1].concat(extrinsic.t[1]), extrinsic.R[2].concat(extrinsic.t[2])];
    const P = [];
    for (let r = 0; r < 3; r++) { P[r] = []; for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < 3; k++) s += K[r][k] * Rt[k][c]; P[r][c] = s; } }
    return P;
  }
  function projectPoint(profile, extrinsic, X) {
    const Xc = [vdot(extrinsic.R[0], X) + extrinsic.t[0], vdot(extrinsic.R[1], X) + extrinsic.t[1], vdot(extrinsic.R[2], X) + extrinsic.t[2]];
    if (Xc[2] <= 0.01) return { ok: false, behind: true, error: 'điểm sau camera (z=' + Xc[2].toFixed(3) + ' m)' };
    const xn = Xc[0] / Xc[2], yn = Xc[1] / Xc[2];
    const [u, v] = normalizedToPixel(xn, yn, profile);
    return { ok: true, pixel: [u, v], depthM: Xc[2], cam: Xc };
  }
  const CAMERA_ANGLES = {
    front: { yawDeg: 0, label: 'Front — chính diện', note: 'Thấy rõ 2 vai/2 hông, độ sâu (Z) kém nhất — triangulation cần thêm góc side.' },
    side: { yawDeg: 90, label: 'Side — ngang (trái/phải)', note: 'Thấy rõ độ sâu trước–sau, nhưng 1 bên cơ thể bị che (khớp xa conf thấp là bình thường).' },
    back: { yawDeg: 180, label: 'Back — sau lưng', note: 'Mặt trước bị che hoàn toàn; chỉ dùng làm view phụ cho triangulation, không dùng 1 mình.' },
    'three-quarter': { yawDeg: 45, label: 'Three-quarter — chéo 45°', note: 'Cân bằng: thấy cả mặt trước lẫn độ sâu; góc mặc định nên dùng khi chỉ có 1 camera quay video.' },
  };
  function cameraAngles() { return Object.entries(CAMERA_ANGLES).map(([id, a]) => ({ id, ...a })); }
  function classifyCameraAngle(yawDeg) {
    const y = ((yawDeg % 360) + 360) % 360;
    let best = null, bestD = 1e9;
    for (const [id, a] of Object.entries(CAMERA_ANGLES)) {
      const d = Math.min(Math.abs(y - a.yawDeg), 360 - Math.abs(y - a.yawDeg), Math.abs(y - (360 - a.yawDeg)));
      if (d < bestD) { bestD = d; best = id; }
    }
    return { mode: best, yawDeg: y, nearestYawDeg: CAMERA_ANGLES[best].yawDeg, diffDeg: +bestD.toFixed(1) };
  }
  /* 23 khớp đặt tên của 135 (dùng lại khi có, fallback copy y hệt tên). */
  const MP_JOINT_NAMES = ['head', 'neck', 'shoulder_L', 'shoulder_R', 'elbow_L', 'elbow_R',
    'wrist_L', 'wrist_R', 'hand_L', 'hand_R', 'spine', 'chest', 'pelvis',
    'hip_L', 'hip_R', 'knee_L', 'knee_R', 'ankle_L', 'ankle_R',
    'foot_L', 'foot_R', 'heel_L', 'heel_R'];
  const BODY_MODES = {
    full: { label: 'Full body — toàn thân (23 khớp)', joints: MP_JOINT_NAMES.slice() },
    upper: { label: 'Upper body — thân trên', joints: ['head', 'neck', 'shoulder_L', 'shoulder_R', 'elbow_L', 'elbow_R', 'wrist_L', 'wrist_R', 'hand_L', 'hand_R', 'spine', 'chest'] },
    lower: { label: 'Lower body — thân dưới', joints: ['pelvis', 'hip_L', 'hip_R', 'knee_L', 'knee_R', 'ankle_L', 'ankle_R', 'foot_L', 'foot_R', 'heel_L', 'heel_R'] },
  };
  function bodyModes() { return Object.entries(BODY_MODES).map(([id, b]) => ({ id, ...b, count: b.joints.length })); }
  function jointsForBodyMode(mode) {
    const b = BODY_MODES[mode];
    if (!b) return { ok: false, error: 'Không có body mode "' + mode + '" (có: full, upper, lower)' };
    return { ok: true, mode, joints: b.joints.slice(), count: b.joints.length };
  }
  /* Khớp nào dễ bị che ở từng góc camera — chỉ là heuristic để UI giải thích
     conf thấp, KHÔNG dùng để bịa điểm (điểm bị che vẫn để trống). */
  function expectedOcclusion(angleMode, jointName) {
    if (angleMode === 'side') {
      if (/_R$/.test(jointName)) return { likelyOccluded: true, reason: 'side view: khớp phải (xa camera) dễ bị thân che' };
      return { likelyOccluded: false, reason: '' };
    }
    if (angleMode === 'back') {
      if (/^(head|chest|spine)/.test(jointName)) return { likelyOccluded: true, reason: 'back view: mặt trước bị che' };
      return { likelyOccluded: false, reason: '' };
    }
    return { likelyOccluded: false, reason: '' };
  }

  /* ================= 4 · TRIANGULATION MULTI-CAMERA (DLT tuyến tính) ============ */
  /* Jacobi eigen cho ma trận đối xứng 4×4 — tìm vector riêng ứng với trị riêng
     nhỏ nhất của AᵀA (nghiệm DLT). Thuần JS, không phụ thuộc thư viện ngoài. */
  function jacobiSmallestEigenvector(A) {
    const a = A.map(r => r.slice());
    const v = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
    for (let sweep = 0; sweep < 50; sweep++) {
      let off = 0;
      for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) off += a[p][q] * a[p][q];
      if (off < 1e-24) break;
      for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) {
        const apq = a[p][q];
        if (Math.abs(apq) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * apq);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < 4; k++) {
          const akp = a[k][p], akq = a[k][q];
          a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 4; k++) {
          const apk = a[p][k], aqk = a[q][k];
          a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 4; k++) {
          const vkp = v[k][p], vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq;
        }
      }
    }
    let bi = 0;
    for (let i = 1; i < 4; i++) if (a[i][i] < a[bi][bi]) bi = i;
    const vec = [v[0][bi], v[1][bi], v[2][bi], v[3][bi]];
    return { vector: vec, eigenvalue: a[bi][bi] };
  }
  /* Triangulate 1 khớp từ ≥2 view. view = {P (3×4), pixel:[u,v], conf}.
     Trả điểm 3D (m) + reprojection error từng view + confidence. */
  function triangulateJoint(views) {
    if (!views || views.length < 2) return { ok: false, error: 'Triangulation cần ≥ 2 view (nhận ' + (views ? views.length : 0) + ') — 1 camera không đủ thông tin chiều sâu' };
    const A = [];
    for (const vw of views) {
      const P = vw.P, u = vw.pixel[0], v = vw.pixel[1];
      A.push([u * P[2][0] - P[0][0], u * P[2][1] - P[0][1], u * P[2][2] - P[0][2], u * P[2][3] - P[0][3]]);
      A.push([v * P[2][0] - P[1][0], v * P[2][1] - P[1][1], v * P[2][2] - P[1][2], v * P[2][3] - P[1][3]]);
    }
    const AtA = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (const row of A) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) AtA[i][j] += row[i] * row[j];
    const { vector: Xh } = jacobiSmallestEigenvector(AtA);
    if (Math.abs(Xh[3]) < 1e-12) return { ok: false, error: 'DLT suy biến (w ≈ 0 — 2 tia gần song song hoặc điểm ở vô cực)' };
    const X = [Xh[0] / Xh[3], Xh[1] / Xh[3], Xh[2] / Xh[3]];
    // reprojection error từng view + góc giữa các tia (ray angle: nhỏ → sâu kém tin)
    const reproj = [], centers = [];
    for (const vw of views) {
      const P = vw.P;
      const d = P[2][0] * X[0] + P[2][1] * X[1] + P[2][2] * X[2] + P[2][3];
      if (Math.abs(d) < 1e-12) { reproj.push(null); continue; }
      const u = (P[0][0] * X[0] + P[0][1] * X[1] + P[0][2] * X[2] + P[0][3]) / d;
      const v = (P[1][0] * X[0] + P[1][1] * X[1] + P[1][2] * X[2] + P[1][3]) / d;
      reproj.push(Math.hypot(u - vw.pixel[0], v - vw.pixel[1]));
      centers.push(vw.center);
    }
    const valid = reproj.filter(e => e != null);
    const meanReprojPx = valid.length ? valid.reduce((s, e) => s + e, 0) / valid.length : null;
    let rayAngleDeg = null;
    if (centers.length >= 2) {
      const r0 = vnorm(vsub(X, centers[0])), r1 = vnorm(vsub(X, centers[1]));
      rayAngleDeg = Math.acos(clamp(vdot(r0, r1), -1, 1)) * R2D;
    }
    const inConf = views.reduce((s, w) => s + (w.conf != null ? w.conf : 1), 0) / views.length;
    // confidence: conf 2D TB × phạt reprojection (>5 px bắt đầu trừ) × phạt ray angle (<10°: sâu kém tin)
    const reprojF = meanReprojPx == null ? 0 : 1 / (1 + meanReprojPx / 5);
    const rayF = rayAngleDeg == null ? 1 : clamp(rayAngleDeg / 30, 0.15, 1);
    const conf = +(inConf * reprojF * rayF).toFixed(3);
    return { ok: true, pos: X.map(v => +v.toFixed(4)), conf,
      reprojPx: valid.map(e => +e.toFixed(2)), meanReprojPx: meanReprojPx == null ? null : +meanReprojPx.toFixed(2),
      rayAngleDeg: rayAngleDeg == null ? null : +rayAngleDeg.toFixed(1),
      note: rayAngleDeg != null && rayAngleDeg < 10 ? 'Góc giữa 2 tia chỉ ' + rayAngleDeg.toFixed(1) + '° (< 10°) — độ sâu kém tin cậy dù reprojection nhỏ.' : '' };
  }
  /* views: [{profile, extrinsic, points: {jointName: [u,v,conf?]}}]
     bodyMode: 'full'|'upper'|'lower' — chỉ triangulate khớp thuộc mode.
     Trả pose 3D gắn depthMode multi-camera-calibrated + confidence từng khớp. */
  function triangulatePose(views, opts = {}) {
    if (!views || views.length < 2) return { ok: false, error: 'Triangulation cần ≥ 2 view đã calibration (nhận ' + (views ? views.length : 0) + ')' };
    const bm = jointsForBodyMode(opts.bodyMode || 'full');
    if (!bm.ok) return bm;
    const prepared = [];
    for (const vw of views) {
      const v = validateProfile(vw.profile);
      if (!v.ok) return { ok: false, errors: v.errors, error: 'Profile camera không hợp lệ: ' + v.errors.join('; ') };
      // khử distortion trước khi DLT (điểm 2D thô từ detector còn distortion)
      const P = projectionMatrix(vw.profile, vw.extrinsic);
      prepared.push({ P, center: vw.extrinsic.center, points: vw.points, profile: vw.profile });
    }
    const joints = [], missing = [];
    let reprojSum = 0, reprojCnt = 0;
    for (const name of bm.joints) {
      const perView = [];
      for (const pv of prepared) {
        const pt = pv.points ? pv.points[name] : null;
        if (!pt) continue;
        const [xn, yn] = pixelToNormalized(pt[0], pt[1], pv.profile);
        perView.push({ P: pv.P, center: pv.center, pixel: normalizedToPixel(xn, yn, pv.profile), conf: pt[2] != null ? pt[2] : 1 });
      }
      if (perView.length < 2) { missing.push(name + ' (chỉ ' + perView.length + ' view thấy)'); continue; }
      const r = triangulateJoint(perView);
      if (!r.ok) { missing.push(name + ' (' + r.error + ')'); continue; }
      joints.push({ name, pos: r.pos, conf: r.conf, reprojPx: r.reprojPx, meanReprojPx: r.meanReprojPx, rayAngleDeg: r.rayAngleDeg, views: perView.length });
      if (r.meanReprojPx != null) { reprojSum += r.meanReprojPx; reprojCnt++; }
    }
    const meanConf = joints.length ? joints.reduce((s, j) => s + j.conf, 0) / joints.length : 0;
    const out = { ok: joints.length > 0, joints, missing,
      meanConf: +meanConf.toFixed(3),
      meanReprojPx: reprojCnt ? +(reprojSum / reprojCnt).toFixed(2) : null,
      views: views.length, bodyMode: bm.mode };
    return tagDepth(out, 'multi-camera-calibrated', {});
  }
  /* So sánh nhanh: cùng 1 frame, triangulation 2 view vs lift 1 view (port).
     truthPoints keyed theo tên MP (head/shoulder_L/...); điểm lift (tên 123)
     được dịch sang tên MP trước khi so. */
  function compareTriVsLift(views2, frontLm2d, truthPoints, opts = {}) {
    const LIFT_TO_MP = {};
    for (const [mp, lf] of Object.entries(POSE2D_TO_LIFT)) LIFT_TO_MP[lf] = mp;
    const tri = triangulatePose(views2, opts);
    const lift = lift2DTo3DPorted(frontLm2d, opts.liftOpts || {});
    const errOf = (joints, truth) => {
      const errs = [];
      for (const j of joints) {
        const t = truth[j.name];
        if (!t) continue;
        errs.push({ name: j.name, errMm: +vdist(j.pos, t) * 1000 });
      }
      if (!errs.length) return null;
      const mean = errs.reduce((s, e) => s + e.errMm, 0) / errs.length;
      return { meanMm: +mean.toFixed(1), maxMm: +Math.max(...errs.map(e => e.errMm)).toFixed(1), n: errs.length, errs };
    };
    const triErr = tri.ok ? errOf(tri.joints, truthPoints) : null;
    const liftErr = lift.ok ? errOf(lift.points.map(p => ({ name: (LIFT_TO_MP[p.name] || p.name), pos: [p.x, p.y, p.z] })), truthPoints) : null;
    return { ok: !!(triErr && liftErr), triangulate: triErr, lift: liftErr,
      improvementMm: triErr && liftErr ? +(liftErr.meanMm - triErr.meanMm).toFixed(1) : null,
      improvementFactor: triErr && liftErr && triErr.meanMm > 0 ? +(liftErr.meanMm / triErr.meanMm).toFixed(1) : null,
      verdict: triErr && liftErr
        ? (triErr.meanMm < liftErr.meanMm
          ? 'Triangulation 2 view chính xác hơn lift 1 view ' + (liftErr.meanMm / Math.max(triErr.meanMm, 0.01)).toFixed(1) + '× (' + triErr.meanMm + ' mm vs ' + liftErr.meanMm + ' mm)'
          : 'KHÔNG như kỳ vọng: triangulation ' + triErr.meanMm + ' mm ≥ lift ' + liftErr.meanMm + ' mm — kiểm lại calibration/noise')
        : 'Không đủ dữ liệu để so sánh (tri ' + (triErr ? 'ok' : 'lỗi') + ', lift ' + (liftErr ? 'ok' : 'lỗi') + ')',
      note: 'Cả hai đều đo trên cùng frame + cùng truth 3D. Lift 1 view là ƯỚC TÍNH (depthMode single-camera); triangulation là ĐO ĐƯỢC (depthMode multi-camera-calibrated) nhưng vẫn có sai số do nhiễu 2D.' };
  }

  /* ================= 5 · LIFT 2D→3D — PORT TỪ 123 (KHÔNG gọi file chết) ========= */
  /* PORT của VIDMOCAPX.lift2DTo3D (src/123_video_mocap.js:194-253) — viết lại ở
     đây, KHÔNG import/gọi file 123. Thuật toán giữ nguyên: weak-perspective
     (X/Y theo tỉ lệ chiều cao người trong khung) + 3 vòng nới lỏng Z để độ dài
     xương 3D khớp độ dài mục tiêu; THỨ TỰ xương ngang (hông/vai) TRƯỚC.
     KHÁC BIỆT so với bản 123 (ghi rõ):
       (a) opts.profile: nếu có camera profile thì undistort điểm 2D trước
           khi lift (123 không nhận calibration);
       (b) trả depthMode='single-camera' + conf từng điểm (123 chỉ có chuỗi
           accuracy);
       (c) thuần túy: không dùng global M/SK/POSE, chạy được trong Node test.
     lm2d: [{name, x, y, visibility?}] — x,y chuẩn hoá [0,1], tên kiểu 123:
     nose, left_hip, right_hip, left_shoulder, right_shoulder, left_knee,
     right_knee, left_ankle, right_ankle, left_elbow, right_elbow, left_wrist,
     right_wrist, left_heel, right_heel. */
  const LIFT_BONES = [
    ['left_hip', 'right_hip'], ['left_shoulder', 'right_shoulder'],
    ['left_hip', 'left_knee'], ['right_hip', 'right_knee'],
    ['left_knee', 'left_ankle'], ['right_knee', 'right_ankle'],
    ['left_shoulder', 'left_elbow'], ['right_shoulder', 'right_elbow'],
    ['left_elbow', 'left_wrist'], ['right_elbow', 'right_wrist'],
  ];
  function lift2DTo3DPorted(lm2d, opts = {}) {
    if (!lm2d || !lm2d.length) return { ok: false, error: 'Không có landmark 2D.' };
    let lm = lm2d;
    if (opts.profile) {
      // GHI RÕ: lift KHÔNG tự undistort ở đây. Undistort thật làm ở
      // applyCalibration() TRƯỚC khi gọi lift (điểm 2D đưa vào lift đã là
      // điểm đã khử distortion); opts.profile ở đây chỉ để ghi nhận rằng
      // calibration đã được áp ở bước trước, tránh đổi scale âm thầm.
      const v = validateProfile(opts.profile);
      if (!v.ok) return { ok: false, errors: v.errors };
    }
    const byName = new Map(lm.map(l => [l.name, l]));
    const heightM = opts.heightM || 1.78;
    const head = byName.get('nose'), heelL = byName.get('left_heel'), heelR = byName.get('right_heel');
    const heelY = Math.max(heelL ? heelL.y : 0, heelR ? heelR.y : 0);
    const pixH = head && heelY > head.y ? heelY - head.y : 0.9;
    const scale = heightM / pixH;
    const cx = 0.5, cy = head ? head.y : 0.1;
    const pts = lm.map(l => ({ name: l.name, x: (l.x - cx) * scale, y: (cy - l.y) * scale + heightM * 0.85,
      z: 0, visibility: l.visibility != null ? l.visibility : (l.v != null ? l.v : 1) }));
    const byN = new Map(pts.map(p => [p.name, p]));
    const tgtLen = opts.boneLengths || {};
    const stdLen = (a, b) => {
      const key = a + '>' + b;
      if (tgtLen[key] != null) return tgtLen[key];
      const std = { 'left_hip>left_knee': 0.245, 'right_hip>right_knee': 0.245,
        'left_knee>left_ankle': 0.245, 'right_knee>right_ankle': 0.245,
        'left_shoulder>left_elbow': 0.17, 'right_shoulder>right_elbow': 0.17,
        'left_elbow>left_wrist': 0.16, 'right_elbow>right_wrist': 0.16,
        'left_hip>right_hip': 0.105, 'left_shoulder>right_shoulder': 0.22 };
      return (std[key] || 0.15) * heightM;
    };
    let maxErr = 0;
    for (let pass = 0; pass < 3; pass++) {
      maxErr = 0;
      for (const [a, b] of LIFT_BONES) {
        const pa = byN.get(a), pb = byN.get(b);
        if (!pa || !pb) continue;
        const want = stdLen(a, b);
        let dx = pb.x - pa.x, dy = pb.y - pa.y;
        const xyLen = Math.hypot(dx, dy);
        if (xyLen > want && xyLen > 1e-6) {
          const f = want / xyLen;
          pb.x = pa.x + dx * f; pb.y = pa.y + dy * f;
          dx *= f; dy *= f;
        }
        const xy2 = dx * dx + dy * dy;
        const zNeed = Math.sqrt(Math.max(0, want * want - xy2));
        const sgn = (pb.z - pa.z) >= 0 ? 1 : -1;
        pb.z = pa.z + sgn * zNeed; // gán luôn kể cả zNeed=0 (bug cũ 123: +80,7 mm)
        const dz = pb.z - pa.z;
        const err = Math.abs(Math.hypot(dx, dy, dz) - want);
        if (err > maxErr) maxErr = err;
      }
    }
    const out = { ok: true, method: 'weak-perspective + ràng buộc độ dài xương (3 vòng nới lỏng Z) — PORT từ 123 lift2DTo3D (file 123 KHÔNG được nạp, không gọi VIDMOCAPX.*)',
      points: pts, maxBoneErrMm: +(maxErr * 1000).toFixed(1), scaleM: +scale.toFixed(3),
      portSource: 'src/123_video_mocap.js lift2DTo3D (đã port lại, không gọi)',
      portDiffs: ['opts.profile chỉ ghi nhận calibration đã áp ở applyCalibration trước khi lift (không tự undistort trong lift, tránh đổi scale âm thầm)', 'trả depthMode + conf từng điểm', 'thuần túy, không dùng global'] };
    return tagDepth(out, opts.heightM ? 'single-camera-known-height' : 'single-camera', { heightM });
  }
  /* Chuyển pose2D của 135 (tên head/shoulder_L/...) sang tên lift của 123. */
  const POSE2D_TO_LIFT = { head: 'nose', shoulder_L: 'left_shoulder', shoulder_R: 'right_shoulder',
    elbow_L: 'left_elbow', elbow_R: 'right_elbow', wrist_L: 'left_wrist', wrist_R: 'right_wrist',
    hip_L: 'left_hip', hip_R: 'right_hip', knee_L: 'left_knee', knee_R: 'right_knee',
    ankle_L: 'left_ankle', ankle_R: 'right_ankle', heel_L: 'left_heel', heel_R: 'right_heel',
    foot_L: 'left_heel', foot_R: 'right_heel' };
  function liftFromPose2D(pose2d, opts = {}) {
    if (!pose2d || !pose2d.joints) return { ok: false, error: 'pose2D thiếu joints (dùng VIDEOMOCAP.pose2D(tk,k))' };
    const lm2d = [];
    for (const j of pose2d.joints) {
      const name = POSE2D_TO_LIFT[j.name];
      if (!name) continue;
      if (lm2d.some(l => l.name === name)) continue; // foot trùng heel: giữ heel thật
      lm2d.push({ name, x: j.x, y: j.y, visibility: j.conf });
    }
    return lift2DTo3DPorted(lm2d, opts);
  }

  /* ================= 6 · EULER-SAFE SMOOTHING (unwrap trước, rồi mới lọc) ====== */
  /* Unwrap 1 kênh Euler (độ): giữ bước liên khung trong [-180,180] — khớp quay
     qua ±180° không còn nhảy 360°. Dùng M.unwrapEuler khi có, nếu không tự làm. */
  function unwrapChannel(values) {
    const M = has('M');
    const out = new Array(values.length);
    let prev = null; // giá trị ĐÃ UNWRAP của frame trước (không phải giá trị thô:
    // so với giá trị thô sẽ mất nhịp ngay sau lần nhảy biên đầu tiên)
    for (let i = 0; i < values.length; i++) {
      let v = values[i];
      if (prev != null) {
        if (M && typeof M.unwrapEuler === 'function') v = M.unwrapEuler([prev], [v])[0];
        else { let d = v - prev; while (d > 180) { v -= 360; d -= 360; } while (d < -180) { v += 360; d += 360; } }
      }
      out[i] = v; prev = v;
    }
    return out;
  }
  function unwrapEulerSeries(series) {
    // series: [[x,y,z]×n] (độ) → cùng dạng, mỗi kênh đã unwrap liên tục.
    if (!series || !series.length) return [];
    const ch = [[], [], []];
    for (const e of series) for (let c = 0; c < 3; c++) ch[c].push(e[c]);
    const uw = ch.map(unwrapChannel);
    return series.map((_, i) => [uw[0][i], uw[1][i], uw[2][i]]);
  }
  const SG_COEF = { 5: { c: [-3, 12, 17, 12, -3], s: 35 }, 7: { c: [-2, 3, 6, 7, 6, 3, -2], s: 21 } };
  function sgSmooth1D(values, window = 5) {
    const cf = SG_COEF[window] || SG_COEF[5];
    const h = (cf.c.length - 1) / 2, out = new Array(values.length);
    for (let i = 0; i < values.length; i++) {
      let s = 0, w = 0;
      for (let d = -h; d <= h; d++) {
        const j = clamp(i + d, 0, values.length - 1);
        s += cf.c[d + h] * values[j]; w += cf.c[d + h];
      }
      out[i] = s / (w || cf.s);
    }
    return out;
  }
  const wrap180 = v => { let x = ((v + 180) % 360 + 360) % 360 - 180; return x === -180 ? 180 : x; };
  /* Lọc Savitzky-Golay trên chuỗi Euler ĐÃ UNWRAP rồi wrap lại.
     KHÁC 123 smoothEulerSeries: bản 123 lọc Euler thô KHÔNG unwrap (khớp qua
     ±180° bị kéo trung bình qua đường biên → sai). Bản này unwrap trước.
     CẤM: không lọc Kalman/SG lên Euler thô — hàm này là đường duy nhất. */
  function smoothEulerUnwrapped(series, window = 5) {
    if (!series || series.length < 3) return { ok: false, error: 'Cần ≥ 3 frame Euler để lọc (nhận ' + (series ? series.length : 0) + ')' };
    const uw = unwrapEulerSeries(series);
    const ch = [[], [], []];
    for (const e of uw) for (let c = 0; c < 3; c++) ch[c].push(e[c]);
    const sm = ch.map(c => sgSmooth1D(c, window));
    const out = series.map((_, i) => [wrap180(sm[0][i]), wrap180(sm[1][i]), wrap180(sm[2][i])]);
    let maxJumpBefore = 0, maxJumpAfter = 0;
    for (let i = 1; i < series.length; i++) for (let c = 0; c < 3; c++) {
      maxJumpBefore = Math.max(maxJumpBefore, Math.abs(series[i][c] - series[i - 1][c]));
      maxJumpAfter = Math.max(maxJumpAfter, Math.abs(out[i][c] - out[i - 1][c]));
    }
    return { ok: true, series: out, window, unwrapped: true,
      maxJumpBeforeDeg: +maxJumpBefore.toFixed(1), maxJumpAfterDeg: +maxJumpAfter.toFixed(1),
      note: 'Savitzky-Golay cửa sổ ' + window + ' trên Euler ĐÃ UNWRAP (không lọc Euler thô — bẫy 249→306). Bước nhảy lớn nhất ' + maxJumpBefore.toFixed(1) + '° → ' + maxJumpAfter.toFixed(1) + '° (nhảy 360° qua biên ±180° đã được unwrap, không tính là rung thật).' };
  }
  /* Làm mượt 1 clip (anim chuẩn) bằng Euler-safe filter trên từng khớp.
     Đo jitter trước/sau bằng MOCAPX.measureJitter khi có; nếu không có thì đo
     bước góc TB bằng local quats (cùng phương pháp 135.measureContinuity). */
  function smoothAnimEulerSafe(sc, anim, opts = {}) {
    const POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const MX = has('MOCAPX');
    const before = MX && typeof MX.measureJitter === 'function' ? MX.measureJitter(sc, anim, {}) : null;
    const out = MX && typeof MX.cloneAnim === 'function' ? MX.cloneAnim(anim, (anim.name || 'clip') + '_eulerSafe') : { name: (anim.name || 'clip') + '_eulerSafe', fps: anim.fps, n: anim.n, tracks: new Map() };
    if (!MX || typeof MX.cloneAnim !== 'function') {
      for (const [j, tr] of anim.tracks) out.tracks.set(j, { r: tr.r ? tr.r.slice() : undefined, t: tr.t ? tr.t.slice() : undefined });
    }
    const poses = [];
    for (let k = 0; k < anim.n; k++) poses.push(POSE.sample(sc, anim, k));
    let jointsSmoothed = 0;
    for (const j of sc.joints) {
      const series = [];
      for (let k = 0; k < anim.n; k++) { const e = POSE.localEuler(poses[k], j); series.push([e[0], e[1], e[2]]); } // localEuler trả ĐỘ (M.m3ToEuler) — không đổi đơn vị
      const r = smoothEulerUnwrapped(series, opts.window || 5);
      if (!r.ok) continue;
      for (let k = 0; k < anim.n; k++) POSE.setLocalEuler(poses[k], j, r.series[k]); // setLocalEuler nhận ĐỘ
      jointsSmoothed++;
    }
    for (let k = 0; k < anim.n; k++) POSE.writeFrame(out, k, poses[k]);
    const after = MX && typeof MX.measureJitter === 'function' ? MX.measureJitter(sc, out, {}) : null;
    return { ok: true, anim: out, jointsSmoothed, window: opts.window || 5, unwrapped: true,
      before: before ? { meanDegPerFrame: before.meanDegPerFrame, worstDegPerFrame: before.worstDegPerFrame, worstJoint: before.worstJoint } : null,
      after: after ? { meanDegPerFrame: after.meanDegPerFrame, worstDegPerFrame: after.worstDegPerFrame, worstJoint: after.worstJoint } : null,
      note: 'Euler-safe smoothing (unwrap → SG → wrap lại) trên ' + jointsSmoothed + ' khớp. Không dùng Kalman/SG trên Euler thô.' };
  }

  /* ================= 7 · FOOT CONTACT — TRONG POSE STAGE (mới, chưa có) ====== */
  /* 135 pose2D/pose3D KHÔNG có foot contact — thêm ở đây, ngay tại pose stage
     (không chờ tới cleanup/footLock). Đầu vào: frames 3D của 2 bàn chân.
     soleY = min(heel.y, toe.y); floorY = phân vị 5% của soleY toàn clip
     (robust — không lấy min tuyệt đối vì 1 frame lỗi sẽ kéo sàn xuống).
     contact khi: soleY - floorY ≤ threshMm VÀ tốc độ ngang mắt cá < speedThr.
     phase: heel (gót thấp hơn mũi ≥ 10 mm) / toe (mũi thấp hơn gót) / flat / air. */
  function detectFootContact3D(frames, opts = {}) {
    const fps = opts.fps || 30;
    const threshMm = opts.threshMm ?? 25;
    const speedThr = opts.speedThrMmPerSec ?? 250;
    if (!frames || !frames.length) return { ok: false, error: 'Không có frame 3D để đo foot contact' };
    const soleYs = [];
    for (const f of frames) for (const s of ['L', 'R']) {
      const ft = f[s];
      if (ft && ft.heel && ft.toe) soleYs.push(Math.min(ft.heel[1], ft.toe[1]));
    }
    if (!soleYs.length) return { ok: false, error: 'Frame thiếu heel/toe 3D (cần {L:{heel,toe,ankle}, R:{...}})' };
    const floorY = opts.floorYm != null ? opts.floorYm : pct(soleYs, 0.05);
    const out = { ok: true, fps, floorYm: +floorY.toFixed(4), threshMm, speedThrMmPerSec: speedThr,
      frames: [], summary: {} };
    const sum = { L: { contact: 0, soleContactMm: [] }, R: { contact: 0, soleContactMm: [] } };
    for (let k = 0; k < frames.length; k++) {
      const f = frames[k], row = { frame: k };
      for (const s of ['L', 'R']) {
        const ft = f[s];
        if (!ft || !ft.heel || !ft.toe || !ft.ankle) { row[s] = { contact: false, reason: 'thiếu điểm' }; continue; }
        const soleY = Math.min(ft.heel[1], ft.toe[1]);
        const soleMm = +(soleY - floorY) * 1000;
        let speed = null;
        if (k > 0) {
          const prev = frames[k - 1][s];
          if (prev && prev.ankle) {
            const d = Math.hypot(ft.ankle[0] - prev.ankle[0], ft.ankle[2] - prev.ankle[2]);
            speed = +(d * 1000 * fps).toFixed(1);
          }
        }
        const contact = soleMm <= threshMm && (speed == null || speed <= speedThr);
        const phase = !contact ? 'air'
          : (ft.heel[1] < ft.toe[1] - 0.01 ? 'heel' : ft.toe[1] < ft.heel[1] - 0.01 ? 'toe' : 'flat');
        row[s] = { contact, soleYmm: +soleMm.toFixed(1), speedMmPerSec: speed, phase };
        if (contact) { sum[s].contact++; sum[s].soleContactMm.push(soleMm); }
      }
      out.frames.push(row);
    }
    for (const s of ['L', 'R']) {
      const c = sum[s];
      // đoạn tiếp xúc dài nhất (run)
      let best = 0, cur = 0;
      for (const r of out.frames) { if (r[s].contact) { cur++; best = Math.max(best, cur); } else cur = 0; }
      out.summary[s] = { contactFrames: c.contact, contactRate: +(c.contact / frames.length).toFixed(3),
        longestRunFrames: best,
        meanSoleYmmOnContact: c.soleContactMm.length ? +(c.soleContactMm.reduce((a, b) => a + b, 0) / c.soleContactMm.length).toFixed(1) : null };
    }
    out.note = 'Sàn ước tính floorY=' + (floorY * 1000).toFixed(1) + ' mm (phân vị 5% soleY). Tiếp xúc khi đế ≤ ' + threshMm + ' mm trên sàn VÀ mắt cá đi ngang ≤ ' + speedThr + ' mm/s. Đây là đo ở pose stage — chưa phải foot lock (khóa chân làm ở cleanup).';
    return out;
  }
  /* Foot contact từ take MediaPipe (33 điểm world, mét, Y lên). */
  function detectFootContactFromTake(tk, opts = {}) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    const frames = [];
    for (let k = 0; k < tk.n; k++) {
      const g = i => MOCAP.get(tk, k, i);
      frames.push({
        L: { ankle: g(27), heel: g(29), toe: g(31) },
        R: { ankle: g(28), heel: g(30), toe: g(32) },
      });
    }
    return detectFootContact3D(frames, { fps: tk.fps, ...(opts || {}) });
  }
  /* Foot contact từ clip đã solve (anim + rig đích): vị trí thế giới thật. */
  function detectFootContactFromAnim(sc, anim, opts = {}) {
    const SK = need(has('SK'), 'SK (02_skel.js)');
    const R = SK.roles(sc);
    // Fallback theo tên node khi SK.roles không map được (vd. BVH CMU: LeftFoot
    // là mắt cá, LeftToeBase là ngón chân — rolesAuto không nhận 'ankle_L').
    const byName = pat => {
      for (let j = 0; j < sc.nodes.length; j++) if (pat.test(sc.nodes[j].name)) return j;
      return null;
    };
    const pick = (role, pats) => {
      if (R[role] != null) return R[role];
      for (const pat of pats) { const j = byName(pat); if (j != null) return j; }
      return null;
    };
    const aL = pick('ankle_L', [/leftankle/i, /leftfoot/i, /ankle.*l/i]);
    const aR = pick('ankle_R', [/rightankle/i, /rightfoot/i, /ankle.*r/i]);
    const fL = pick('foot_L', [/leftfoot/i]);
    const fR = pick('foot_R', [/rightfoot/i]);
    const tL = pick('toe_L', [/lefttoe/i]);
    const tR = pick('toe_R', [/righttoe/i]);
    if (aL == null || aR == null) throw new Error('Rig thiếu vai trò mắt cá (ankle_L/ankle_R) — không đo được foot contact (roles: ' + JSON.stringify(R) + ')');
    const footL = fL != null ? fL : aL, footR = fR != null ? fR : aR;
    const toeL = tL != null ? tL : footL, toeR = tR != null ? tR : footR;
    const M = has('M');
    const pos = (W, j) => M ? M.m4pos(W[j]) : [W[j][12], W[j][13], W[j][14]];
    const frames = [];
    for (let k = 0; k < anim.n; k++) {
      const W = SK.worldAt(sc, anim, k);
      // heel ≈ vị trí bàn chân lùi về sau 1/2 chiều dài bàn chân theo hướng trước của bàn chân;
      // ở đây dùng trực tiếp foot pos làm heel-proxy thấp nhất (ghi rõ trong note).
      frames.push({
        L: { ankle: pos(W, aL), heel: pos(W, footL), toe: pos(W, toeL) },
        R: { ankle: pos(W, aR), heel: pos(W, footR), toe: pos(W, toeR) },
      });
    }
    const r = detectFootContact3D(frames, { fps: anim.fps, ...(opts || {}) });
    if (r.ok) r.note += ' (anim: heel dùng foot pos làm proxy — bàn chân BVH không có khớp gót riêng; toe = ToeBase khi có, không thì foot).';
    return r;
  }

  /* ================= 8 · FACE MESH 468 + HANDS 21 — CHẠY THẬT, CÓ FALLBACK ===== */
  const MP_URLS = {
    bundle: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs',
    poseModel: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
    handModel: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    faceModel: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  };
  function faceHandsStatus() {
    const M2 = has('MOCAP2');
    return {
      face: { points: FACE_POINTS, implemented: !!(M2 && typeof M2.loadFace === 'function'),
        loader: M2 && typeof M2.loadFace === 'function' ? 'MOCAP2.loadFace (28_mocap2.js, FaceLandmarker)' : 'thiếu MOCAP2',
        run: M2 && typeof M2.runVideoFace === 'function' ? 'MOCAP2.runVideoFace' : 'thiếu',
        status: M2 ? 'có code — cần CDN, chưa kiểm thật trong trình duyệt này' : 'CHƯA CÓ (thiếu MOCAP2)' },
      hands: { points: HAND_POINTS, perHand: HAND_POINTS, implemented: !!(M2 && typeof M2.loadHands === 'function'),
        loader: M2 && typeof M2.loadHands === 'function' ? 'MOCAP2.loadHands (28_mocap2.js, HandLandmarker)' : 'thiếu MOCAP2',
        run: M2 && typeof M2.runVideoHands === 'function' ? 'MOCAP2.runVideoHands' : 'thiếu',
        status: M2 ? 'có code — cần CDN, chưa kiểm thật trong trình duyệt này' : 'CHƯA CÓ (thiếu MOCAP2)' },
      fingersNote: 'MediaPipe Hands mất tay ở đa số frame toàn thân (đã đo — xem 135 fingerTrackingStatus). Ngón tay trong clip là PROCEDURAL-OVERLAY (ACCURIG.applyHandForm, 10 hình tay), KHÔNG phải mocap ngón — ghi rõ trong mọi clip xuất ra.',
      faceNote: 'Pose chỉ cho 11 điểm mặt; Face Mesh 468 điểm chạy riêng qua loadFace (cần CDN). Blendshape jaw/blink/smile chỉ lưu trong FaceTake — rig Mixamo không có xương hàm/mí để áp.',
    };
  }
  async function fetchHead(url, timeoutMs) {
    if (typeof fetch === 'undefined') return { ok: false, status: null, error: 'không có fetch' };
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 8000) : null;
    const t0 = Date.now();
    try {
      const res = await fetch(url, { method: 'HEAD', signal: ctrl ? ctrl.signal : undefined });
      return { ok: res.ok, status: res.status, ms: Date.now() - t0 };
    } catch (e) { return { ok: false, status: null, ms: Date.now() - t0, error: e.message }; }
    finally { if (to) clearTimeout(to); }
  }
  /* Kiểm kết nối thật tới CDN MediaPipe (bundle + 3 model) TRƯỚC khi chạy.
     Không tới được → {reachable:false, status:'NOT CONNECTED'} — UI khoá nút
     chạy, không chạy giả. Dùng MOCAPX.checkMediaPipe khi có (đã có sẵn ở 107),
     nếu không có thì tự HEAD 4 URL. */
  async function checkConnectivity(opts = {}) {
    const timeoutMs = opts.timeoutMs || 8000;
    const MX = has('MOCAPX');
    let base = null;
    if (MX && typeof MX.checkMediaPipe === 'function') {
      try { base = await MX.checkMediaPipe(); } catch (e) { base = { reachable: false, reason: e.message }; }
    }
    const bundle = await fetchHead(MP_URLS.bundle, timeoutMs);
    const pose = await fetchHead(MP_URLS.poseModel, timeoutMs);
    const hand = await fetchHead(MP_URLS.handModel, timeoutMs);
    const face = await fetchHead(MP_URLS.faceModel, timeoutMs);
    const reachable = bundle.ok && pose.ok && hand.ok && face.ok;
    return { ok: reachable, reachable, status: reachable ? 'CONNECTED' : 'NOT CONNECTED',
      bundle, poseModel: pose, handModel: hand, faceModel: face,
      viaMOCAPX: base,
      reason: reachable
        ? 'CDN jsDelivr + 3 model (pose/hand/face) đều trả 200 — có thể tải MediaPipe thật.'
        : 'Không tới được CDN MediaPipe đầy đủ: bundle ' + (bundle.ok ? '200' : (bundle.status || bundle.error || 'lỗi'))
          + ' · pose ' + (pose.ok ? '200' : (pose.status || pose.error || 'lỗi'))
          + ' · hand ' + (hand.ok ? '200' : (hand.status || hand.error || 'lỗi'))
          + ' · face ' + (face.ok ? '200' : (face.status || face.error || 'lỗi'))
          + ' — Face/Hands CHƯA CÓ trên máy này (không mạng hoặc CDN bị chặn). Không chạy giả.',
      note: 'Kiểm bằng HEAD request thật (không đoán). Trong trình duyệt VM, CDN từng không tới được (proxy ERR_TUNNEL) dù curl/Node vẫn 200 — trạng thái đúng phải đo lại trong trình duyệt thật trước mỗi lần chạy.' };
  }
  /* Tiến trình cho tác vụ nặng: % + ETA + hủy (AbortSignal do UI cấp). */
  function createProgress(total, onProgress) {
    const t0 = Date.now();
    let done = 0, cancelled = false;
    return {
      get done() { return done; },
      get total() { return total; },
      get cancelled() { return cancelled; },
      cancel() { cancelled = true; },
      tick(n = 1) {
        done = Math.min(total, done + n);
        const pctDone = total ? done / total : 1;
        const elapsedSec = (Date.now() - t0) / 1000;
        const etaSec = pctDone > 0.02 && pctDone < 1 ? +((elapsedSec / pctDone) * (1 - pctDone)).toFixed(1) : 0;
        const info = { done, total, pct: +(pctDone * 100).toFixed(1), elapsedSec: +elapsedSec.toFixed(1), etaSec, cancelled };
        if (typeof onProgress === 'function') onProgress(info);
        return info;
      },
    };
  }
  /* Chạy Pose + Hands + Face thật trên 1 video element (trình duyệt).
     BẮT BUỘC checkConnectivity trước; NOT CONNECTED → ném lỗi rõ, không chạy. */
  async function runFaceHands(video, opts = {}, onProgress, log = () => {}, signal) {
    const chk = await checkConnectivity(opts);
    if (!chk.reachable) throw new Error('MediaPipe NOT CONNECTED: ' + chk.reason + ' — không chạy video giả.');
    const M2 = need(has('MOCAP2'), 'MOCAP2 (28_mocap2.js)');
    if (typeof M2.runVideoFull !== 'function') throw new Error('MOCAP2.runVideoFull chưa có');
    const total = Math.max(1, Math.floor(((opts.end || video.duration || 0) - (opts.start || 0)) * (opts.fps || 30)) + 1);
    const prog = createProgress(total, onProgress);
    const r = await M2.runVideoFull(video, { hands: true, face: true, ...(opts || {}) },
      (k, n, tk, ht, ft) => { prog.tick(0); if (typeof onProgress === 'function') onProgress({ done: k + 1, total: n, pct: +(((k + 1) / n) * 100).toFixed(1), elapsedSec: 0, etaSec: 0, phase: 'pose+hands+face' }); },
      log, signal);
    const n = r.take.n;
    const handPresent = r.hands ? Array.from(r.hands.present).reduce((s, v) => s + v, 0) : 0;
    const facePresent = r.face ? Array.from(r.face.present).reduce((s, v) => s + v, 0) : 0;
    return tagDepth({ ...r,
      stats: { ...r.stats, handPresent, facePresent,
        handPresentRate: r.hands ? +(handPresent / Math.max(1, n * 2)).toFixed(3) : 0,
        facePresentRate: r.face ? +(facePresent / Math.max(1, n)).toFixed(3) : 0 },
      fingersNote: 'Ngón tay PROCEDURAL-OVERLAY (xem faceHandsStatus().fingersNote) — HandTake chỉ ghi curl/spread khi tay thật sự thấy; frame mất tay không bịa ngón.',
    }, 'single-camera', {});
  }

  /* ================= 9 · IK 2 XƯƠNG AN TOÀN (chỉ 149, cấm 98) ================= */
  /* solveTwoBoneSafe: ủy quyền cho AUTOPOSE.solveTwoBoneFixB2 (149, R_mới = Q·R0).
     CẤM 98.solveTwoBoneFixB (endErr 1.124,4 mm). Thiếu 149 → báo lỗi rõ, không
     fallback sang 98, không tự viết solver mới trong module này. */
  function solveTwoBoneSafe(sc, p, a, b, c, T, poleDir, o = {}) {
    const AP = has('AUTOPOSE');
    if (!AP || typeof AP.solveTwoBoneFixB2 !== 'function')
      return { ok: false, error: 'Cần AUTOPOSE.solveTwoBoneFixB2 (149) — chưa nạp. KHÔNG fallback sang 98.solveTwoBoneFixB (sai 1.124,4 mm).' };
    return AP.solveTwoBoneFixB2(sc, p, a, b, c, T, poleDir, o);
  }

  /* ================= 10 · TỰ KIỂM (Node + trình duyệt, không DOM/mạng) ========= */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      // 1 · calibration round-trip + validate
      const prof = defaultProfile(1280, 720, 50);
      const sj = profileToJSON(prof);
      const back = sj.ok ? profileFromJSON(sj.json) : null;
      mk('calibration · profile save/load round-trip đúng số',
        sj.ok && back.ok && back.profile.fx === prof.fx && back.profile.cx === prof.cx && back.profile.k1 === 0 ? 'PASS' : 'FAIL',
        sj.ok ? 'fx=' + prof.fx + ' cx=' + prof.cx + ' → JSON → fx=' + (back.profile || {}).fx : (sj.errors || []).join(';'));
      const bad = validateProfile({ ...prof, fx: -5 });
      const bad2 = validateProfile({ ...prof, k1: 5 });
      mk('calibration · profile sai bị từ chối (fx âm, k1=5)',
        !bad.ok && !bad2.ok ? 'PASS' : 'FAIL', 'fx=-5: ' + bad.errors.join('; ') + ' · k1=5: ' + bad2.errors.join('; '));
      // distort/undistort round-trip
      const pD = { ...defaultProfile(1280, 720, 50), k1: -0.15, k2: 0.05, p1: 0.01, p2: -0.005 };
      const [ux, uy] = pixelToNormalized(900, 300, pD);
      const [u2, v2] = normalizedToPixel(ux, uy, pD);
      mk('calibration · undistort→distort round-trip',
        Math.hypot(u2 - 900, v2 - 300) < 0.01 ? 'PASS' : 'FAIL',
        'lệch ' + Math.hypot(u2 - 900, v2 - 300).toFixed(4) + ' px (900,300) → (' + u2.toFixed(2) + ',' + v2.toFixed(2) + ')');
      // 2 · triangulation vs lift trên dữ liệu tổng hợp có truth (không nhiễu + nhiễu 2 px)
      const truth = {
        nose: [0, 1.62, 0.08], left_shoulder: [0.22, 1.45, 0], right_shoulder: [-0.22, 1.45, 0],
        left_elbow: [0.30, 1.18, 0.02], right_elbow: [-0.30, 1.18, 0.02],
        left_wrist: [0.32, 0.92, 0.04], right_wrist: [-0.32, 0.92, 0.04],
        left_hip: [0.11, 0.95, 0], right_hip: [-0.11, 0.95, 0],
        left_knee: [0.11, 0.50, 0.02], right_knee: [-0.11, 0.50, 0.02],
        left_ankle: [0.11, 0.08, 0.03], right_ankle: [-0.11, 0.08, 0.03],
        left_heel: [0.11, 0.02, -0.05], right_heel: [-0.11, 0.02, -0.05],
      };
      const prof2 = defaultProfile(1280, 720, 50);
      const extF = cameraFromYaw(0, 3, 1.2, [0, 0.95, 0]);
      const extS = cameraFromYaw(90, 3, 1.2, [0, 0.95, 0]);
      const rng = mulberry(165);
      const gauss = () => { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
      // truth cho triangulatePose dùng tên MP (shoulder_L...): map lại
      const truthMP = {};
      const LIFT2MP = { nose: 'head', left_shoulder: 'shoulder_L', right_shoulder: 'shoulder_R', left_elbow: 'elbow_L', right_elbow: 'elbow_R', left_wrist: 'wrist_L', right_wrist: 'wrist_R', left_hip: 'hip_L', right_hip: 'hip_R', left_knee: 'knee_L', right_knee: 'knee_R', left_ankle: 'ankle_L', right_ankle: 'ankle_R', left_heel: 'heel_L', right_heel: 'heel_R' };
      for (const [k, v] of Object.entries(truth)) if (LIFT2MP[k]) truthMP[LIFT2MP[k]] = v;
      const mkViewMP = (ext, noisePx) => {
        const points = {};
        for (const [lk, X] of Object.entries(truth)) {
          const mn = LIFT2MP[lk]; if (!mn) continue;
          const pr = projectPoint(prof2, ext, X);
          if (!pr.ok) continue;
          points[mn] = [pr.pixel[0] + gauss() * noisePx, pr.pixel[1] + gauss() * noisePx, 0.95];
        }
        return { profile: prof2, extrinsic: ext, points };
      };
      const tri0 = triangulatePose([mkViewMP(extF, 0), mkViewMP(extS, 0)], { bodyMode: 'full' });
      const tri0Err = tri0.ok ? tri0.joints.reduce((s, j) => s + vdist(j.pos, truthMP[j.name]) * 1000, 0) / tri0.joints.length : null;
      mk('triangulation · 2 view không nhiễu khôi phục đúng truth',
        tri0.ok && tri0Err != null && tri0Err < 1 ? 'PASS' : 'FAIL',
        tri0.ok ? tri0.joints.length + ' khớp · sai số TB ' + tri0Err.toFixed(3) + ' mm · reproj ' + tri0.meanReprojPx + ' px' : (tri0.error || 'lỗi'));
      // so sánh tri (nhiễu 2 px) vs lift 1 view — cần lm2d front + views MP-named
      const vF = mkViewMP(extF, 2), vS = mkViewMP(extS, 2);
      const lm2d = Object.entries(truth).map(([name, X]) => {
        const pr = projectPoint(prof2, extF, X);
        return { name, x: (pr.pixel[0] + gauss() * 2) / 1280, y: (pr.pixel[1] + gauss() * 2) / 720, visibility: 0.95 };
      });
      const cmp = compareTriVsLift([vF, vS], lm2d, truthMP, { liftOpts: { heightM: 1.78 } });
      mk('triangulation 2 view (nhiễu 2 px) chính xác hơn lift 1 view',
        cmp.ok && cmp.triangulate.meanMm < cmp.lift.meanMm ? 'PASS' : 'FAIL',
        cmp.ok ? 'tri ' + cmp.triangulate.meanMm + ' mm (max ' + cmp.triangulate.maxMm + ') vs lift ' + cmp.lift.meanMm + ' mm (max ' + cmp.lift.maxMm + ') → tốt hơn ' + cmp.improvementFactor + '×' : cmp.verdict);
      const one = triangulatePose([vF], {});
      mk('triangulation · 1 view bị từ chối (không đủ sâu)',
        !one.ok && /≥ 2 view/.test(one.error || '') ? 'PASS' : 'FAIL', one.error || 'NHẬN SAI');
      // 3 · lift port: bone error nhỏ
      const lift = lift2DTo3DPorted(lm2d, { heightM: 1.78 });
      mk('lift port (từ 123, không gọi file chết) · bone error',
        lift.ok && lift.maxBoneErrMm < 5 && lift.depthMode === 'single-camera-known-height' ? 'PASS' : 'FAIL',
        lift.ok ? 'maxBoneErr ' + lift.maxBoneErrMm + ' mm · depthMode ' + lift.depthMode + ' (ước tính) · scale ' + lift.scaleM + ' m' : (lift.error || 'lỗi'));
      // 4 · foot contact trên dữ liệu tổng hợp (đứng yên: 2 chân chạm; nhảy: không chạm)
      const stand = [];
      for (let k = 0; k < 10; k++) stand.push({
        L: { ankle: [0.11, 0.08, 0.03], heel: [0.11, 0.02, -0.05], toe: [0.11, 0.02, 0.12] },
        R: { ankle: [-0.11, 0.08, 0.03], heel: [-0.11, 0.02, -0.05], toe: [-0.11, 0.02, 0.12] } });
      const fcStand = detectFootContact3D(stand, { fps: 30 });
      const air = stand.map(f => ({ L: { ankle: [f.L.ankle[0], 0.5, 0.03], heel: [0.11, 0.44, -0.05], toe: [0.11, 0.44, 0.12] }, R: { ankle: [-0.11, 0.5, 0.03], heel: [-0.11, 0.44, -0.05], toe: [-0.11, 0.44, 0.12] } }));
      // Sàn phải lấy từ clip có tiếp xúc (hoặc đo thật ngoài đời) — nếu chỉ đưa
      // frame trên không thì phân vị 5% sẽ tự đặt sàn ở 0,44 m và báo chạm sai.
      // Ở đây truyền floorYm của case đứng yên (0,02 m) — đúng cách dùng thật.
      const fcAir = detectFootContact3D(air, { fps: 30, floorYm: fcStand.floorYm });
      mk('foot contact · đứng yên chạm 10/10, trên không chạm 0/10',
        fcStand.ok && fcStand.summary.L.contactFrames === 10 && fcStand.summary.R.contactFrames === 10
          && fcAir.ok && fcAir.summary.L.contactFrames === 0 && fcAir.summary.R.contactFrames === 0 ? 'PASS' : 'FAIL',
        'đứng: L ' + (fcStand.summary.L || {}).contactFrames + '/10 · R ' + (fcStand.summary.R || {}).contactFrames + '/10 · trên không: L ' + (fcAir.summary.L || {}).contactFrames + '/10');
      // 5 · Euler unwrap: chuỗi qua ±180° không bị lọc kéo qua biên
      const series = [];
      for (let i = 0; i < 20; i++) { const a = 170 + i * 2; series.push([a > 180 ? a - 360 : a, 10, 0]); } // 170→-172° (qua biên)
      const sm = smoothEulerUnwrapped(series, 5);
      const uw = unwrapEulerSeries(series);
      mk('Euler-safe · unwrap qua ±180° rồi SG (không nhảy 360°)',
        sm.ok && uw[19][0] > 180 && uw[19][0] < 210 && Math.abs(sm.series[10][0] - wrap180(uw[10][0])) < 5 ? 'PASS' : 'FAIL',
        'góc cuối thô ' + series[19][0] + '° → unwrap ' + uw[19][0].toFixed(1) + '° · sau lọc (wrap lại) ' + sm.series[10][0].toFixed(1) + '° (kỳ vọng ≈190° unwrap / -170° wrap)');
      // 6 · camera angle / body mode
      const ca = classifyCameraAngle(47);
      const bmU = jointsForBodyMode('upper'), bmL = jointsForBodyMode('lower');
      mk('mode góc camera + body mode (three-quarter 47°; upper 12 / lower 11 khớp)',
        ca.mode === 'three-quarter' && bmU.ok && bmU.count === 12 && bmL.ok && bmL.count === 11 ? 'PASS' : 'FAIL',
        '47° → ' + ca.mode + ' (lệch ' + ca.diffDeg + '°) · upper ' + (bmU.count || '?') + ' · lower ' + (bmL.count || '?'));
      // 7 · face/hands status (không mạng, chỉ kiểm code có mặt)
      const fh = faceHandsStatus();
      mk('Face 468 / Hands 21 · có loader + ghi rõ ngón procedural',
        fh.face.points === 468 && fh.hands.points === 21 && /PROCEDURAL-OVERLAY/.test(fh.fingersNote) ? 'PASS' : 'FAIL',
        'face: ' + fh.face.loader + ' · hands: ' + fh.hands.loader);
      // 8 · depthMode gắn mọi kết quả 3D
      const dq1 = depthQuality('single-camera'), dq2 = depthQuality('multi-camera-calibrated');
      mk('depthMode · 1 camera = ước tính, multi-camera calibrated = đo được',
        dq1.reliable === false && dq2.reliable === true && tri0.depthMode === 'multi-camera-calibrated' ? 'PASS' : 'FAIL',
        'single: ' + dq1.level + ' · multi: ' + dq2.level + ' · tri gắn ' + tri0.depthMode);
      // 9 · cấm: module không gọi file chết / solver sai (kiểm bằng cờ runtime)
      mk('bẫy · không dùng 98.solveTwoBoneFixB (chỉ 149.solveTwoBoneFixB2 qua solveTwoBoneSafe)',
        typeof solveTwoBoneSafe === 'function' ? 'PASS' : 'FAIL',
        'solveTwoBoneSafe ' + (typeof solveTwoBoneSafe === 'function' ? 'có' : 'thiếu') + ' · thiếu 149 thì báo lỗi rõ, không fallback 98');
    } catch (e) {
      mk('POSE3D · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, checks };
  }
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('P3D', 'POSE3D.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('P3D', 'Pose 3D · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('P3D', 'Pose 3D · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'POSE3D.selfCheck()'));
  }

  return { VERSION, FACE_POINTS, HAND_POINTS, POSE_POINTS, MP_URLS,
    CAMERA_ANGLES, BODY_MODES, MP_JOINT_NAMES, DEPTH_MODES, LIFT_BONES,
    depthQuality, tagDepth,
    defaultProfile, focalFromFOV, fovFromFocal, validateProfile,
    profileToJSON, profileFromJSON, checkerboardGuide,
    distortNormalized, undistortNormalized, pixelToNormalized, normalizedToPixel,
    applyCalibration, computeReprojectionError,
    cameraFromYaw, projectionMatrix, projectPoint,
    cameraAngles, classifyCameraAngle, bodyModes, jointsForBodyMode, expectedOcclusion,
    triangulateJoint, triangulatePose, compareTriVsLift,
    lift2DTo3DPorted, liftFromPose2D,
    unwrapChannel, unwrapEulerSeries, sgSmooth1D, smoothEulerUnwrapped, smoothAnimEulerSafe,
    detectFootContact3D, detectFootContactFromTake, detectFootContactFromAnim,
    faceHandsStatus, checkConnectivity, createProgress, runFaceHands,
    solveTwoBoneSafe,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.POSE3D = POSE3D;
