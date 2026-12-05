"use strict";
/* ===================================================================================
   135_videomocap.js — VIDEO MOTION CAPTURE STUDIO CORE (Part 22.2–22.7) — Đội 17
   Module VIDEOMOCAP — logic thuần, KHÔNG chạm DOM. DÙNG LẠI pipeline đã chứng
   minh trong dự án, không xây từ 0:
     · ~/workspace/tripo-mocap-work/video/ — video võ sư thật 1280×720, 24 fps,
       240/240 frame trích; MediaPipe pose_landmarker_full (Python Tasks 1.2.3);
       solve CMU-31 → video_mocap.bvh (240f, kênh ZXY, mét) + .fbx; retarget v2
       đã viết lại vì công thức tham khảo sai 77–161° ở xương con.
     · ~/workspace/shaolin72-realmocap/ — 72 clip mocap thật (CMU + video),
       retarget v2 delta-from-rest + limb-length-aware (retarget_pipeline.py):
       Ds = Ls_rest⁻¹ @ Ls(f); Dt = Q @ Ds @ Q⁻¹; Lt = Lt_rest @ Dt.
       CẤM công thức rest⁻¹ @ src_world.
   Trong trang, module này CHỈ bọc các module đã có:
     · MOCAP (06) — MediaPipe Pose Landmarker 33 điểm (loadMP/runVideo/runCamera),
       clean (Hampel + One-Euro), synth take mẫu.
     · MOCAP2 (28) — tay (Hands 21 điểm/ngón), mặt (Face Mesh), lọc One-Euro/
       Kalman, fillGapsVelocity, footLockV2, mocapToBVH, trim/changeSpeed.
     · SOLVE (07) — solve take 33 điểm → anim (IK 2 xương), quality(), resample.
     · MOCAPX (107) — cleanup có đo (khử trượt/rung/mượt/nén), retarget v2
       (CTRL.retarget delta-from-rest), checkMediaPipe, trackingQuality.
     · ACCURIG (96, Đội 3) — skeleton generator: buildRig/autoRig/
       buildSceneFromJoints, applyHandForm (ngón procedural).
     · BVH (04) / GLTF (03) / FBX (05) — parse/write; EXPORTX (109) — xuất
       GLB/FBX/BVH + validateExport.
   GIỚI HẠN 2D→3D (ghi rõ trong UI + báo cáo, không giấu):
     2D keypoints một mình KHÔNG cho độ sâu 3D chính xác. MediaPipe world
     landmarks là ƯỚC TÍNH độ sâu từ 1 camera (tỉ lệ mơ hồ, sai số tăng khi
     người quay nghiêng/xa camera). 3D chính xác cần: camera calibration,
     nhiều camera, hoặc chiều cao thật đã biết (đo theo tỉ lệ). Mọi hàm 3D ở
     đây đều gắn depthMode + ghi rõ mức tin cậy.
   TAY: MediaPipe Hands mất tay ở đa số frame toàn thân (đã đo) — ngón tay
   vẫn là procedural-overlay (ACCURIG.applyHandForm / MOCAP2.applyHandsToClip),
   ghi rõ, không gọi là mocap ngón.
   MediaPipe: 4 nút MediaPipe Bvh vẫn chờ kiểm điện thoại thật vì VM không tải
   được CDN — nút UI phải gọi checkMediaPipe() trước; không mạng → "chưa có".
   "Chưa có" (ghi rõ, cấm giả vờ): Background Removal, Video Stabilization,
   Multiple Camera, Multiple Person Detection/Tracking, Silhouette,
   RTMPose/YOLO/OpenPose/SMPL (chỉ có adapter interface, chưa kết nối).
   =================================================================================== */
const VIDEOMOCAP = (() => {
  const VERSION = '22.2-videomocap-1';
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'BVH': return typeof BVH !== 'undefined' ? BVH : undefined;
    case 'GLTF': return typeof GLTF !== 'undefined' ? GLTF : undefined;
    case 'FBX': return typeof FBX !== 'undefined' ? FBX : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'MOCAP2': return typeof MOCAP2 !== 'undefined' ? MOCAP2 : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'SOLVE': return typeof SOLVE !== 'undefined' ? SOLVE : undefined;
    case 'CTRL': return typeof CTRL !== 'undefined' ? CTRL : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'RIG': return typeof RIG !== 'undefined' ? RIG : undefined;
    case 'ACCURIG': return typeof ACCURIG !== 'undefined' ? ACCURIG : undefined;
    case 'EXPORTX': return typeof EXPORTX !== 'undefined' ? EXPORTX : undefined;
    case 'BVHEXPORT': return typeof BVHEXPORT !== 'undefined' ? BVHEXPORT : undefined;
    case 'FOOTLOCK': return typeof FOOTLOCK !== 'undefined' ? FOOTLOCK : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('VIDEOMOCAP cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const gM = () => need(has('M'), 'M (01_math.js)');
  const gSK = () => need(has('SK'), 'SK (02_skel.js)');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r2d = x => x * 180 / Math.PI;
  const mid3 = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const lerp3 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];

  /* ================= 22.2 · VIDEO IMPORT ================= */
  const VIDEO_EXTS = ['mp4', 'mov', 'avi', 'webm', 'mkv'];
  const VIDEO_MIMES = { mp4: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', webm: 'video/webm', mkv: 'video/x-matroska' };
  const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB — video dài/4K nặng hơn thì user tự cắt trước
  const IMAGE_SEQ_EXTS = ['png', 'jpg', 'jpeg', 'webp'];
  function extOf(name) { const m = String(name || '').match(/\.([^.]+)$/); return m ? m[1].toLowerCase() : ''; }
  function validateVideoFile(name, sizeBytes) {
    const ext = extOf(name);
    const supported = VIDEO_EXTS.includes(ext);
    return { ok: supported, name: name || '', ext,
      mime: VIDEO_MIMES[ext] || null, sizeBytes: sizeBytes || 0,
      sizeMB: sizeBytes ? +(sizeBytes / 1048576).toFixed(1) : 0,
      supported,
      note: supported
        ? (ext === 'avi' || ext === 'mkv'
          ? 'Trình duyệt có thể không giải mã được ' + ext.toUpperCase() + ' trực tiếp (tuỳ codec) — nên dùng MP4/MOV/WebM để xem trước trong trang; AVI/MKV vẫn nhận metadata qua ffprobe/Blender khi có.'
          : 'Định dạng hỗ trợ xem trước trực tiếp trong trình duyệt.')
        : 'Đuôi .' + (ext || '?') + ' không hỗ trợ — chỉ nhận ' + VIDEO_EXTS.map(e => e.toUpperCase()).join(', ') + '.',
      tooBig: sizeBytes ? sizeBytes > MAX_VIDEO_BYTES : false,
      warns: sizeBytes && sizeBytes > MAX_VIDEO_BYTES ? ['File > 500 MB — nên cắt ngắn trước khi import (giới hạn session trình duyệt).'] : [] };
  }
  function validateImageSequence(names) {
    const list = (names || []).filter(n => IMAGE_SEQ_EXTS.includes(extOf(n))).sort();
    return { ok: list.length >= 2, frames: list.length, first: list[0] || null, last: list[list.length - 1] || null,
      note: list.length >= 2 ? 'Image Sequence ' + list.length + ' frame — nạp thành video ảo theo thứ tự tên file.'
        : 'Cần ≥ 2 ảnh (png/jpg/webp) cùng thư mục để làm Image Sequence.' };
  }
  /* meta: {durationSec, width, height, fps} — fps có thể null (video VFR/không đọc được). */
  function probeVideoMeta(meta) {
    const d = meta || {};
    const fps = d.fps && d.fps > 0 ? d.fps : null;
    const frameCount = fps && d.durationSec ? Math.round(d.durationSec * fps) : null;
    const checks = [];
    if (!d.durationSec || d.durationSec <= 0) checks.push({ k: 'duration', st: 'FAIL', v: 'không đọc được thời lượng' });
    else checks.push({ k: 'duration', st: 'PASS', v: (+d.durationSec).toFixed(2) + ' s' });
    if (!d.width || !d.height) checks.push({ k: 'resolution', st: 'FAIL', v: 'không đọc được độ phân giải' });
    else checks.push({ k: 'resolution', st: 'PASS', v: d.width + '×' + d.height + (d.width < 640 ? ' (thấp — pose kém chính xác)' : '') });
    if (!fps) checks.push({ k: 'fps', st: 'WARN', v: 'không đọc được FPS — dùng 30 mặc định, frame count chỉ là ước tính' });
    else checks.push({ k: 'fps', st: 'PASS', v: String(fps) + ' fps' });
    return { ok: checks.every(c => c.st !== 'FAIL'), durationSec: d.durationSec || 0,
      width: d.width || 0, height: d.height || 0, fps: fps || 30, fpsDetected: !!fps,
      aspect: d.width && d.height ? +(d.width / d.height).toFixed(3) : null,
      frameCount, frameCountEstimated: !fps, checks };
  }
  function trimRange(meta, startFrame, endFrame) {
    const n = meta.frameCount;
    const s = Math.max(0, Math.floor(startFrame || 0));
    const e = Math.min(n != null ? n - 1 : Infinity, Math.floor(endFrame == null ? (n != null ? n - 1 : 0) : endFrame));
    if (n != null && (s < 0 || e >= n || s > e)) return { ok: false, error: 'Start/End frame ngoài khoảng 0–' + (n - 1) + ' (nhận ' + s + '–' + e + ')' };
    if (s > e) return { ok: false, error: 'Start frame (' + s + ') > End frame (' + e + ')' };
    const frames = e - s + 1;
    return { ok: true, startFrame: s, endFrame: e, frames,
      durationSec: +((frames / (meta.fps || 30))).toFixed(3),
      note: 'Cắt ' + frames + ' frame (' + s + '–' + e + ') — không sửa file gốc, chỉ giới hạn frame chạy pose.' };
  }
  const frameAtTime = (tSec, fps) => Math.floor(tSec * fps);
  const timeAtFrame = (k, fps) => k / fps;
  function playbackNav(n, k, dir) {
    if (n <= 0) return { ok: false, error: 'không có frame' };
    const next = dir > 0 ? Math.min(n - 1, k + 1) : Math.max(0, k - 1);
    return { ok: true, frame: next, atStart: next === 0, atEnd: next === n - 1, timeSec: +(next / 30).toFixed(3) };
  }
  /* Transform xem trước (chỉ ghi lại + tính toạ độ — cắt/xoay pixel thật cần
     canvas ở trình duyệt, UI vẽ lên <canvas> theo record này). */
  function videoTransform(opts = {}) {
    const tr = { rotationDeg: ((opts.rotationDeg || 0) % 360 + 360) % 360,
      crop: opts.crop || null, // {x,y,w,h} theo tỉ lệ 0..1 trên khung gốc
      flipH: !!opts.flipH, flipV: !!opts.flipV };
    if (tr.crop) {
      const c = tr.crop;
      if (!(c.x >= 0 && c.y >= 0 && c.w > 0 && c.h > 0 && c.x + c.w <= 1.001 && c.y + c.h <= 1.001))
        return { ok: false, error: 'Crop ngoài khung 0..1 (x=' + c.x + ', y=' + c.y + ', w=' + c.w + ', h=' + c.h + ')' };
    }
    return { ok: true, transform: tr,
      note: 'Record transform xem trước — áp lên canvas preview ở UI; pose estimation chạy trên frame ĐÃ transform (xoay/crop đổi toạ độ keypoint).' };
  }
  /* Áp transform lên 1 điểm 2D chuẩn hoá [x,y] (0..1, gốc trái-trên). */
  function applyTransformToPoint(p, tr) {
    let [x, y] = p;
    if (tr.crop) { x = tr.crop.x + x * tr.crop.w; y = tr.crop.y + y * tr.crop.h; }
    if (tr.flipH) x = 1 - x;
    if (tr.flipV) y = 1 - y;
    const r = ((tr.rotationDeg || 0) % 360 + 360) % 360;
    if (r === 90) [x, y] = [1 - y, x];
    else if (r === 180) [x, y] = [1 - x, 1 - y];
    else if (r === 270) [x, y] = [y, 1 - x];
    else if (r !== 0) return { ok: false, error: 'Chỉ hỗ trợ xoay 0/90/180/270° (nhận ' + r + '°)' };
    return { ok: true, point: [x, y] };
  }
  /* Trình duyệt: đọc metadata thật từ <video>. Node: không có DOM → báo rõ. */
  function probeVideoElement(video) {
    if (typeof document === 'undefined' || !video) return { ok: false, error: 'Không có <video> trong môi trường này (Node) — metadata chỉ đọc được ở trình duyệt.' };
    if (!video.videoWidth || !video.duration) return { ok: false, error: 'Video chưa nạp metadata (videoWidth/duration = 0) — chờ sự kiện loadedmetadata.' };
    return { ok: true, meta: probeVideoMeta({ durationSec: video.duration, width: video.videoWidth, height: video.videoHeight, fps: null }),
      note: 'FPS không đọc được từ <video> — pipeline dùng fps lấy mẫu do user chọn (mặc định 30); frame count là ước tính.' };
  }
  /* ---- các tính năng CHƯA CÓ — trạng thái thật, không giả vờ ---- */
  const NOT_IMPLEMENTED = {
    backgroundRemoval: 'Background Removal — CHƯA CÓ: chưa nối MediaPipe Image Segmenter / Selfie Segmentation; video có nền phức tạp vẫn chạy pose trực tiếp, độ tin cậy có thể giảm.',
    stabilization: 'Video Stabilization — CHƯA CÓ: chưa có bù rung camera (optical-flow/gyro); video rung mạnh sẽ làm rung pose — nên chống rung trước khi import.',
    multiCamera: 'Multiple Camera Videos — CHƯA CÓ: chưa đồng bộ nhiều góc quay, chưa triangulation đa camera; mỗi video chạy độc lập 1 camera.',
    multiPerson: 'Multiple Person Detection/Tracking — CHƯA CÓ: MOCAP.loadMP dùng numPoses=1 (chỉ 1 người/frame); video nhiều người chỉ lấy người rõ nhất, không gán Actor ID.',
    silhouette: 'Human Silhouette — CHƯA CÓ: chưa có segmentation mask; silhouette cần model segmentation riêng (chưa nối).',
    faceMesh468: 'Facial Landmarks đầy đủ (468 điểm) — CHƯA ĐẦY ĐỦ: Pose chỉ cho 10 điểm mặt (mũi/mắt/tai/miệng); Face Mesh 468 điểm có code (MOCAP2.loadFace) nhưng cần CDN + chạy riêng, chưa kiểm thật.',
    fingerMocap: 'Finger Tracking mocap thật — CHƯA CÓ: MediaPipe Hands mất tay ở đa số frame toàn thân (đã đo); ngón tay là procedural-overlay (ACCURIG.applyHandForm / MOCAP2.applyHandsToClip), ghi rõ trong clip.',
    rtmpose: 'RTMPose backend — CHƯA HỖ TRỢ: chỉ có adapter interface (backends()), chưa tải model, chưa nối.',
    yolo: 'YOLO Pose backend — CHƯA HỖ TRỢ: chỉ có adapter interface, chưa tải model, chưa nối.',
    openpose: 'OpenPose-compatible backend — CHƯA HỖ TRỢ: chỉ có adapter interface, chưa tải model, chưa nối.',
    smpl: 'SMPL/SMPL-X reconstruction — CHƯA HỖ TRỢ: chỉ có adapter interface, chưa có model SMPL, chưa nối.',
  };
  function notImplementedStatus(key) {
    if (key) return { key, supported: false, reason: NOT_IMPLEMENTED[key] || 'không rõ mục' };
    return Object.entries(NOT_IMPLEMENTED).map(([k, reason]) => ({ key: k, supported: false, reason }));
  }

  /* ================= 22.3 · AI HUMAN DETECTION ================= */
  /* 33 điểm MediaPipe → tên khớp dùng trong studio (đủ Head/Neck/Shoulder/Elbow/
     Wrist/Hand/Spine/Chest/Pelvis/Hip/Knee/Ankle/Foot; ngón tay xem fingerStatus). */
  const MP_JOINTS = [
    { name: 'head', lm: 0, label: 'Head (mũi)', group: 'head' },
    { name: 'neck', lm: null, label: 'Neck (giữa 2 vai → ngực)', group: 'head', derived: 'mid-shoulder' },
    { name: 'shoulder_L', lm: 11, label: 'Left Shoulder', group: 'arm' },
    { name: 'shoulder_R', lm: 12, label: 'Right Shoulder', group: 'arm' },
    { name: 'elbow_L', lm: 13, label: 'Left Elbow', group: 'arm' },
    { name: 'elbow_R', lm: 14, label: 'Right Elbow', group: 'arm' },
    { name: 'wrist_L', lm: 15, label: 'Left Wrist', group: 'arm' },
    { name: 'wrist_R', lm: 16, label: 'Right Wrist', group: 'arm' },
    { name: 'hand_L', lm: 19, label: 'Left Hand (ngón trỏ)', group: 'hand' },
    { name: 'hand_R', lm: 20, label: 'Right Hand (ngón trỏ)', group: 'hand' },
    { name: 'spine', lm: null, label: 'Spine (giữa vai–hông)', group: 'torso', derived: 'mid-shoulder-hip' },
    { name: 'chest', lm: null, label: 'Chest (giữa 2 vai)', group: 'torso', derived: 'mid-shoulder' },
    { name: 'pelvis', lm: null, label: 'Pelvis (giữa 2 hông)', group: 'torso', derived: 'mid-hip' },
    { name: 'hip_L', lm: 23, label: 'Left Hip', group: 'leg' },
    { name: 'hip_R', lm: 24, label: 'Right Hip', group: 'leg' },
    { name: 'knee_L', lm: 25, label: 'Left Knee', group: 'leg' },
    { name: 'knee_R', lm: 26, label: 'Right Knee', group: 'leg' },
    { name: 'ankle_L', lm: 27, label: 'Left Ankle', group: 'leg' },
    { name: 'ankle_R', lm: 28, label: 'Right Ankle', group: 'leg' },
    { name: 'foot_L', lm: 31, label: 'Left Foot (ngón chân)', group: 'leg' },
    { name: 'foot_R', lm: 32, label: 'Right Foot (ngón chân)', group: 'leg' },
    { name: 'heel_L', lm: 29, label: 'Left Heel', group: 'leg' },
    { name: 'heel_R', lm: 30, label: 'Right Heel', group: 'leg' },
  ];
  function jointTable() { return MP_JOINTS.map(j => ({ ...j })); }
  function lmPos(tk, k, i) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    return MOCAP.get(tk, k, i);
  }
  function derivedPos(tk, k, kind) {
    if (kind === 'mid-shoulder') return mid3(lmPos(tk, k, 11), lmPos(tk, k, 12));
    if (kind === 'mid-hip') return mid3(lmPos(tk, k, 23), lmPos(tk, k, 24));
    if (kind === 'mid-shoulder-hip') return mid3(mid3(lmPos(tk, k, 11), lmPos(tk, k, 12)), mid3(lmPos(tk, k, 23), lmPos(tk, k, 24)));
    return null;
  }
  function jointPos(tk, k, j) {
    if (j.lm != null) return lmPos(tk, k, j.lm);
    return derivedPos(tk, k, j.derived);
  }
  function jointVis(tk, k, j) {
    const MOCAP = has('MOCAP');
    if (!MOCAP) return 0;
    if (j.lm != null) return tk.vis[k * MOCAP.NL + j.lm];
    const pair = j.derived === 'mid-hip' ? [23, 24] : [11, 12];
    return (tk.vis[k * MOCAP.NL + pair[0]] + tk.vis[k * MOCAP.NL + pair[1]]) / 2;
  }
  /* Phát hiện người theo take: tỉ lệ frame thấy người, visibility TB, khớp bị
     che (vis < ngưỡng), body visibility. Ngưỡng che mặc định 0,5. */
  function detectFromTake(tk, opts = {}) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    const thr = opts.occlusionThr ?? 0.5;
    let seen = 0, visSum = 0, visCnt = 0;
    const perJoint = MP_JOINTS.map(j => ({ name: j.name, label: j.label, seen: 0, visSum: 0 }));
    const occluded = [];
    for (let k = 0; k < tk.n; k++) {
      if (tk.ok[k]) seen++;
      MP_JOINTS.forEach((j, ji) => {
        const v = jointVis(tk, k, j);
        visSum += v; visCnt++;
        perJoint[ji].visSum += v;
        if (tk.ok[k] && v >= thr) perJoint[ji].seen++;
        if (tk.ok[k] && v < thr) occluded.push({ frame: k, joint: j.name, vis: +v.toFixed(2) });
      });
    }
    const perJointOut = perJoint.map(p => ({ name: p.name, label: p.label,
      seenRate: +(p.seen / Math.max(1, tk.n)).toFixed(3), meanVis: +(p.visSum / Math.max(1, tk.n)).toFixed(3) }));
    const worst = perJointOut.slice().sort((a, b) => a.meanVis - b.meanVis).slice(0, 5);
    return { ok: true, frames: tk.n, fps: tk.fps, seenFrames: seen,
      detectionRate: +(seen / Math.max(1, tk.n)).toFixed(3),
      meanVisibility: +(visSum / Math.max(1, visCnt)).toFixed(3),
      bodyVisibility: +(visSum / Math.max(1, visCnt)).toFixed(3),
      occlusionThr: thr, occludedFrames: occluded.length,
      occludedSample: occluded.slice(0, 10),
      perJoint: perJointOut, worstJoints: worst,
      note: 'Body visibility = visibility trung bình 23 khớp đặt tên; khớp vis < ' + thr + ' tính là bị che/khuất ở frame đó.' };
  }
  function jointConfidence(tk, k) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    if (k < 0 || k >= tk.n) throw new Error('Frame ' + k + ' ngoài khoảng 0–' + (tk.n - 1));
    const joints = MP_JOINTS.map(j => ({ name: j.name, label: j.label,
      conf: +jointVis(tk, k, j).toFixed(3), pos: jointPos(tk, k, j).map(v => +v.toFixed(4)) }));
    const mean = joints.reduce((s, j) => s + j.conf, 0) / joints.length;
    return { ok: true, frame: k, detected: !!tk.ok[k], meanConf: +mean.toFixed(3), joints,
      lowConf: joints.filter(j => j.conf < 0.5).map(j => j.name) };
  }
  /* Hướng cơ thể: yaw từ đường vai (trái→phải) + đường hông; nghiêng thân (°). */
  function bodyOrientation(tk, k) {
    const m = gM();
    const shL = lmPos(tk, k, 11), shR = lmPos(tk, k, 12);
    const hipL = lmPos(tk, k, 23), hipR = lmPos(tk, k, 24);
    const shDir = m.norm(m.sub(shR, shL));
    const hipDir = m.norm(m.sub(hipR, hipL));
    const yawFrom = d => Math.atan2(d[0], d[2]) * 180 / Math.PI; // 0° = nhìn +Z
    const chest = mid3(shL, shR), pelvis = mid3(hipL, hipR);
    const up = m.norm(m.sub(chest, pelvis));
    const leanDeg = +r2d(Math.acos(clamp(up[1], -1, 1))).toFixed(1);
    return { ok: true, frame: k,
      yawShoulderDeg: +yawFrom(shDir).toFixed(1), yawHipDeg: +yawFrom(hipDir).toFixed(1),
      yawDeg: +((yawFrom(shDir) + yawFrom(hipDir)) / 2).toFixed(1),
      leanDeg, note: 'Yaw 0° = nhân vật nhìn +Z (chuẩn glTF của trang); lean = góc nghiêng thân so với trục đứng.' };
  }
  function fingerTrackingStatus() {
    const M2 = has('MOCAP2');
    return { supported: false, implemented: !!(M2 && typeof M2.loadHands === 'function'),
      loader: M2 && typeof M2.loadHands === 'function' ? 'MOCAP2.loadHands (28_mocap2.js, MediaPipe Hands 21 điểm/ngón)' : 'thiếu MOCAP2',
      fingers: M2 ? M2.FINGERS : ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'],
      reason: 'MediaPipe Hands mất tay ở đa số frame toàn thân (đã đo) — ngón tay trong pipeline này là procedural-overlay (ACCURIG.applyHandForm: 10 hình tay; MOCAP2.applyHandsToClip khi có hand take riêng), ghi rõ trong clip, KHÔNG gọi là mocap ngón.',
      overlay: 'ACCURIG.applyHandForm(sc, side, formName) — 10 hình tay (nắm đấm, chưởng, chỉ, trảo...)' };
  }
  function facialLandmarksStatus() {
    const M2 = has('MOCAP2');
    return { supported: 'partial', posePoints: 11,
      points: ['nose', 'eyeL_in', 'eyeL', 'eyeL_out', 'eyeR_in', 'eyeR', 'eyeR_out', 'earL', 'earR', 'mouthL', 'mouthR'],
      faceMesh468: !!(M2 && typeof M2.loadFace === 'function'),
      loader: M2 && typeof M2.loadFace === 'function' ? 'MOCAP2.loadFace (Face Mesh, cần CDN)' : 'thiếu MOCAP2',
      reason: NOT_IMPLEMENTED.faceMesh468 };
  }
  function silhouetteStatus() { return { supported: false, reason: NOT_IMPLEMENTED.silhouette }; }
  function multiActorStatus() { return { supported: false, reason: NOT_IMPLEMENTED.multiPerson }; }

  /* ================= 22.4 · POSE ESTIMATION ENGINE ================= */
  /* Backend registry — chỉ MediaPipe có code thật; còn lại là adapter interface
     (tên + trạng thái + ghi chú), CHƯA kết nối model. */
  const BACKENDS = [
    { id: 'mediapipe', label: 'MediaPipe Pose Landmarker', version: '0.10.14 (tasks-vision)',
      via: 'MOCAP.loadMP (06_mocap.js) — CDN jsDelivr + model Google Storage',
      implemented: true, status: 'available-when-online',
      note: '33 điểm, world landmarks (m) + image landmarks; GPU delegate rớt về CPU khi lỗi. Cần kiểm checkMediaPipe() trước mỗi lần chạy.' },
    { id: 'rtmpose', label: 'RTMPose', via: null, implemented: false, status: 'chưa hỗ trợ',
      note: NOT_IMPLEMENTED.rtmpose },
    { id: 'yolo', label: 'YOLO Pose', via: null, implemented: false, status: 'chưa hỗ trợ',
      note: NOT_IMPLEMENTED.yolo },
    { id: 'openpose', label: 'OpenPose-compatible', via: null, implemented: false, status: 'chưa hỗ trợ',
      note: NOT_IMPLEMENTED.openpose },
    { id: 'smpl', label: 'SMPL / SMPL-X reconstruction', via: null, implemented: false, status: 'chưa hỗ trợ',
      note: NOT_IMPLEMENTED.smpl },
  ];
  function backends() { return BACKENDS.map(b => ({ ...b })); }
  function backendStatus(id) {
    const b = BACKENDS.find(x => x.id === id);
    if (!b) return { ok: false, error: 'Không có backend "' + id + '" (có: ' + BACKENDS.map(x => x.id).join(', ') + ')' };
    return { ok: true, ...b };
  }
  async function checkMediaPipe() {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.checkMediaPipe();
  }
  function mpStatus() {
    const MX = has('MOCAPX');
    if (!MX) return { ok: false, implemented: false, reason: 'thiếu MOCAPX (107_mocap.js)' };
    return { ok: true, ...MX.mpStatus() };
  }
  /* 2D pose: toạ độ ảnh chuẩn hoá (x,y 0..1) + confidence từng khớp. */
  function pose2D(tk, k) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    if (k < 0 || k >= tk.n) throw new Error('Frame ' + k + ' ngoài khoảng 0–' + (tk.n - 1));
    const joints = MP_JOINTS.map(j => {
      const idx = j.lm != null ? j.lm : (j.derived === 'mid-hip' ? 23 : 11);
      const x = tk.img[(k * MOCAP.NL + idx) * 2], y = tk.img[(k * MOCAP.NL + idx) * 2 + 1];
      return { name: j.name, label: j.label, x: +x.toFixed(4), y: +y.toFixed(4), conf: +jointVis(tk, k, j).toFixed(3) };
    });
    return { ok: true, frame: k, detected: !!tk.ok[k], space: 'image-normalized (x,y 0..1, gốc trái-trên)',
      depthMode: 'none — 2D không có độ sâu', joints };
  }
  /* 3D pose: world landmarks (m, hệ studio Y lên) + ghi rõ depthMode. */
  function pose3D(tk, k, opts = {}) {
    if (k < 0 || k >= tk.n) throw new Error('Frame ' + k + ' ngoài khoảng 0–' + (tk.n - 1));
    const joints = MP_JOINTS.map(j => ({ name: j.name, label: j.label,
      pos: jointPos(tk, k, j).map(v => +v.toFixed(4)), conf: +jointVis(tk, k, j).toFixed(3) }));
    const dq = depthQuality(opts.depthMode || 'single-camera', opts);
    return { ok: true, frame: k, detected: !!tk.ok[k], space: 'world (m, Y lên, nhân vật nhìn +Z)',
      depthMode: dq.mode, depthReliable: dq.reliable, depthNote: dq.note, joints };
  }
  /* Đánh giá độ tin cậy độ sâu theo cách thu thập — dùng cho UI + báo cáo. */
  function depthQuality(mode, opts = {}) {
    if (mode === 'single-camera') return { mode: 'single-camera', reliable: false, level: 'estimate',
      note: 'ƯỚC TÍNH — 2D keypoints từ 1 camera không cho độ sâu 3D chính xác: MediaPipe world landmarks là suy luận độ sâu tương đối (tỉ lệ mơ hồ, sai số tăng khi người quay nghiêng, xa camera, hoặc bị che). Dùng được cho xem trước/retarget có hiệu chuẩn, KHÔNG dùng làm ground truth đo đạc.' };
    if (mode === 'single-camera-known-height') return { mode: 'single-camera-known-height', reliable: 'partial', level: 'scaled-estimate',
      note: 'ƯỚC TÍNH ĐÃ CO GIÃN — độ sâu tương đối được co giãn theo chiều cao thật đã biết (' + (opts.heightM || '?') + ' m): tỉ lệ chi đúng hơn, nhưng hướng sâu từng khớp vẫn là ước tính.' };
    if (mode === 'multi-camera-calibrated') return { mode: 'multi-camera-calibrated', reliable: true, level: 'measured',
      note: 'ĐO ĐƯỢC — triangulation từ ≥2 camera đã calibration cho độ sâu thật. CHƯA CÓ trong studio (xem multiCameraStatus) — mục này chỉ là đích thiết kế.' };
    if (mode === 'mocap-markers') return { mode: 'mocap-markers', reliable: true, level: 'measured',
      note: 'ĐO ĐƯỢC — dữ liệu mocap có marker / BVH CMU đã có độ sâu thật (ví dụ video_mocap.bvh 240f). Đây là nguồn ground truth để kiểm reconstruction.' };
    return { mode: String(mode), reliable: false, level: 'unknown', note: 'Chế độ độ sâu không rõ: ' + mode };
  }
  /* Đo tính liên tục tư thế trên 1 clip (22.14 Pose Tests): bước góc cục bộ
     (°/frame) + số spike cô lập — đo trên xoay CỤC BỘ của khớp (local quats),
     cùng phương pháp với pipeline gốc tripo solve_clip.py (stats "smoothness"
     + "angular_spike_count"). Hai nhóm riêng:
     · major — khớp chính (bỏ khớp lá/end site + ngón tay/cái): so được với số
       hiệu chuẩn video thật (tripo video_mocap: bước TB 2,03°/frame).
     · finger — ngón tay/cái: nhiễu nguồn đã biết (LThumb lật 88,67° @ f98
       trong video_mocap.bvh) — báo riêng, không trộn vào verdict.
     Spike CÔ LẬP (định nghĩa tripo solve_clip.py:769-786): bước > 600°/s mà
     2 frame kề đều < 200°/s (nhảy 1 frame rồi về — lỗi detector). Đổi ra
     °/frame theo fps của clip (600/fps và 200/fps). Bước nhanh KÉO DÀI (đấm/
     đá nhanh nhiều frame liền) KHÔNG tính là spike.
     Khớp lá (end site) bỏ hẳn: không có track xoay cục bộ riêng. */
  function measureContinuity(sc, anim, opts = {}) {
    const m = gM();
    const fps = anim.fps || 30;
    const fastDeg = 600 / fps, slowDeg = 200 / fps;
    const childSet = new Set();
    for (const n of sc.nodes) if (n.parent != null) childSet.add(n.parent);
    const isLeaf = j => !childSet.has(j);
    const isFinger = j => /thumb|finger|index1/i.test(sc.nodes[j].name);
    const acc = { all: { steps: [], worst: 0, worstJoint: null, worstFrame: 0 },
      major: { steps: [], worst: 0, worstJoint: null, worstFrame: 0 },
      finger: { steps: [], worst: 0, worstJoint: null, worstFrame: 0 } };
    const perJointSteps = new Map(); // j -> [a1..a(n-1)] để đếm spike cô lập
    for (const [j, tr] of anim.tracks) {
      if (!tr.r || isLeaf(j)) continue;
      const arr = [];
      for (let k = 1; k < anim.n; k++) {
        const a = r2d(m.qangle(Array.from(tr.r.subarray((k - 1) * 4, k * 4)), Array.from(tr.r.subarray(k * 4, (k + 1) * 4))));
        arr.push(a);
        const grp = isFinger(j) ? acc.finger : acc.major;
        grp.steps.push(a); acc.all.steps.push(a);
        if (a > grp.worst) { grp.worst = a; grp.worstJoint = sc.nodes[j].name; grp.worstFrame = k; }
        if (a > acc.all.worst) { acc.all.worst = a; acc.all.worstJoint = sc.nodes[j].name; acc.all.worstFrame = k; }
      }
      perJointSteps.set(j, arr);
    }
    const stat = (grp, fingerFlag) => {
      const s = grp.steps.slice().sort((a, b) => a - b);
      const med = s.length ? s[Math.floor(s.length / 2)] : 0;
      const mean = s.length ? s.reduce((x, y) => x + y, 0) / s.length : 0;
      let spikes = 0;
      for (const [j, arr] of perJointSteps) {
        if (fingerFlag == null) { /* all */ }
        else if (!!fingerFlag !== isFinger(j)) continue;
        for (let i = 1; i < arr.length - 1; i++) {
          if (arr[i] > fastDeg && arr[i - 1] < slowDeg && arr[i + 1] < slowDeg) spikes++;
        }
      }
      return { mean: +mean.toFixed(3), median: +med.toFixed(3),
        max: +grp.worst.toFixed(2), worstJoint: grp.worstJoint, worstFrame: grp.worstFrame, spikes };
    };
    const A = stat(acc.all, null), MJ = stat(acc.major, false), FG = stat(acc.finger, true);
    return { ok: true, frames: anim.n, fps,
      spikeDef: 'cô lập: bước > ' + fastDeg.toFixed(1) + '°/frame (600°/s) mà 2 frame kề < ' + slowDeg.toFixed(1) + '°/frame (200°/s) — theo tripo solve_clip.py',
      meanStepDegPerFrame: A.mean, medianStepDegPerFrame: A.median,
      maxStepDegPerFrame: A.max, worstJoint: A.worstJoint, worstFrame: A.worstFrame, spikes: A.spikes,
      majorMeanStepDegPerFrame: MJ.mean, majorMedianStepDegPerFrame: MJ.median,
      majorMaxStepDegPerFrame: MJ.max, majorWorstJoint: MJ.worstJoint, majorWorstFrame: MJ.worstFrame,
      majorSpikes: MJ.spikes,
      fingerMeanStepDegPerFrame: FG.mean, fingerMaxStepDegPerFrame: FG.max,
      fingerWorstJoint: FG.worstJoint, fingerWorstFrame: FG.worstFrame, fingerSpikes: FG.spikes,
      verdict: MJ.spikes === 0 ? 'ổn định (0 spike cô lập ở khớp chính)' : 'khớp chính có ' + MJ.spikes + ' spike cô lập',
      note: 'Bước góc TB khớp chính so với video thật đã hiệu chuẩn: 1,7–2,7°/frame (tripo video_mocap: 2,03 — đo cùng phương pháp local quats). Ngón tay/cái báo riêng (nhiễu nguồn).' };
  }
  /* Occlusion Recovery: lấp khoảng mất bằng MOCAP.clean (nội suy + Hampel +
     One-Euro) rồi lấp theo vận tốc bằng MOCAP2.fillGapsVelocity nếu có. */
  function occlusionRecovery(tk, opts = {}) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    const before = MX.trackingQuality(tk);
    const stats = MOCAP.clean(tk, { maxGap: opts.maxGap, ...(opts.clean || {}) });
    const M2 = has('MOCAP2');
    let velFilled = 0;
    if (M2 && typeof M2.fillGapsVelocity === 'function') {
      try { const r = M2.fillGapsVelocity(tk, opts.maxGapVel ?? 5); velFilled = r.filled || r || 0; } catch (e) { velFilled = 0; }
    }
    const after = MX.trackingQuality(tk);
    return { ok: true, take: tk, stats,
      before: { detectionRate: before.detectionRate, lostFrames: before.lostFrames, longestGap: before.longestGapFrames },
      after: { detectionRate: after.detectionRate, lostFrames: after.lostFrames, longestGap: after.longestGapFrames },
      recoveredFrames: stats.filled, outliersRemoved: stats.outliers, velocityFilled: velFilled,
      note: 'Lấp ' + stats.filled + ' frame mất điểm (nội suy tuyến tính) + khử ' + stats.outliers + ' ngoại lai (Hampel) + lấp theo vận tốc ' + velFilled + ' điểm (MOCAP2). Khoảng mất dài hơn maxGap vẫn trống — ghi rõ, không bịa pose.' };
  }
  /* Pose Stabilization + Motion Smoothing: clean take rồi làm mượt clip. */
  function stabilizeTake(tk, opts = {}) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    const before = (() => { try { const MX = has('MOCAPX'); return MX ? MX.trackingQuality(tk) : null; } catch (e) { return null; } })();
    const stats = MOCAP.clean(tk, opts);
    return { ok: true, take: tk, stats, before, note: 'Hampel khử ngoại lai + One-Euro 2 chiều (MOCAP.clean) — làm ổn định pose theo thời gian.' };
  }
  function smoothClip(sc, anim, opts = {}) {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.smoothMotion(sc, anim, opts);
  }
  /* 3D Reconstruction: take 33 điểm → solve IK → anim + gắn depthMode. */
  function reconstruct3D(tk, sc, opts = {}) {
    const SOLVE = need(has('SOLVE'), 'SOLVE (07_solve.js)');
    const dq = depthQuality(opts.depthMode || 'single-camera', opts);
    const sol = SOLVE.solve(sc, tk, opts.solve || {});
    const anim = sol.anim;
    anim.name = opts.name || ('videomocap_' + (tk.src || 'take').replace(/[^a-z0-9]+/gi, '_'));
    let quality = null;
    try { quality = SOLVE.quality(sc, anim, sol); } catch (e) { quality = null; }
    return { ok: true, anim, take: tk, solve: sol, quality,
      depthMode: dq.mode, depthReliable: dq.reliable, depthNote: dq.note,
      contact: sol.contact ? { L: sol.contact.L.filter(Boolean).length, R: sol.contact.R.filter(Boolean).length } : null,
      note: 'Solve IK 2 xương từ 33 world landmarks → clip ' + anim.n + 'f @ ' + anim.fps + 'fps. Độ sâu: ' + dq.level + ' (' + dq.mode + ').' };
  }

  /* ================= 22.5 · VIDEO TO 3D MOTION PIPELINE (13 bước) ================= */
  const PIPELINE_STEPS = [
    { id: 'import_video', label: 'IMPORT VIDEO', desc: 'Nhận file video / image sequence / webcam; đọc metadata, FPS, frame count.' },
    { id: 'video_analysis', label: 'VIDEO ANALYSIS', desc: 'Cổng người thật (presence, tỉ lệ hông, nghiêng vai/hông) + tỉ lệ frame thấy người.' },
    { id: 'human_detection', label: 'HUMAN DETECTION', desc: 'Nhận diện 23 khớp đặt tên + visibility/occlusion từng khớp.' },
    { id: 'frame_extraction', label: 'FRAME EXTRACTION', desc: 'Trích frame theo FPS lấy mẫu + trim start/end.' },
    { id: 'pose_2d', label: '2D POSE ESTIMATION', desc: 'Keypoints 2D (image landmarks) + confidence từng khớp.' },
    { id: 'pose_3d', label: '3D POSE RECONSTRUCTION', desc: 'World landmarks 3D + ghi rõ depthMode (ước tính từ 1 camera).' },
    { id: 'skeleton_generation', label: 'SKELETON GENERATION', desc: 'Sinh skeleton từ AccuRIG (Đội 3) hoặc từ landmarks frame 0.' },
    { id: 'temporal_tracking', label: 'TEMPORAL TRACKING', desc: 'Lấp frame mất, khử ngoại lai, ổn định pose theo thời gian.' },
    { id: 'motion_reconstruction', label: 'MOTION RECONSTRUCTION', desc: 'Solve IK → quaternion animation + đo chất lượng.' },
    { id: 'root_motion', label: 'ROOT MOTION EXTRACTION', desc: 'Đo đường đi hông (root motion) + tốc độ tối đa.' },
    { id: 'animation_generation', label: 'ANIMATION GENERATION', desc: 'Đặt tên clip, FPS, frame range; kiểm quaternion đơn vị.' },
    { id: 'motion_cleanup', label: 'MOTION CLEANUP', desc: 'Khử rung → làm mượt → khử trượt chân → chống lún sàn (đo trước/sau).' },
    { id: 'character_preview', label: '3D CHARACTER PREVIEW', desc: 'Tóm tắt clip + chất lượng để xem trước trên nhân vật 3D (viewport trình duyệt).' },
  ];
  function pipelineSteps() { return PIPELINE_STEPS.map(s => ({ ...s })); }
  function createPipeline(sourceName) {
    return { id: 'vm-pipe-' + Date.now().toString(36), source: sourceName || 'video',
      createdAt: new Date().toISOString(),
      steps: PIPELINE_STEPS.map(s => ({ id: s.id, label: s.label, status: 'pending', detail: '', error: null })),
      done: 0, failed: 0 };
  }
  function setStep(p, stepId, status, detail, error) {
    const st = p.steps.find(s => s.id === stepId);
    if (!st) throw new Error('Không có bước pipeline "' + stepId + '"');
    st.status = status; st.detail = detail || ''; st.error = error || null;
    p.done = p.steps.filter(s => s.status === 'done').length;
    p.failed = p.steps.filter(s => s.status === 'error').length;
    return st;
  }
  function stepStatus(p, stepId) {
    const st = p.steps.find(s => s.id === stepId);
    return st ? { id: st.id, label: st.label, status: st.status, detail: st.detail, error: st.error } : null;
  }
  /* Chạy đủ 13 bước từ 1 take MediaPipe + 1 rig đích. Mỗi bước try/catch riêng:
     bước lỗi ghi status 'error' + lý do, pipeline dừng ở bước đó (không bịa tiếp). */
  function runPipelineFromTake(tk, sc, opts = {}) {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    const p = createPipeline(tk.src || 'take');
    const stages = {};
    let tk2 = tk, skelSc = sc, cleanAnim = null, reconAnim = null;
    const fail = (id, e) => { setStep(p, id, 'error', '', e.message || String(e)); return { ok: false, pipeline: p, stages, error: e.message || String(e), failedStep: id }; };
    try {
      // 1 · IMPORT VIDEO
      const meta = probeVideoMeta({ durationSec: tk.n / tk.fps, width: 0, height: 0, fps: tk.fps });
      stages.import = { frames: tk.n, fps: tk.fps, src: tk.src };
      setStep(p, 'import_video', 'done', tk.n + ' frame @ ' + tk.fps + ' fps (' + (tk.src || 'take') + ')');
      // 2 · VIDEO ANALYSIS
      const tq = MX.trackingQuality(tk);
      stages.analysis = tq;
      if (tq.detectionRate < 0.5) return fail('video_analysis', new Error('Chỉ thấy người ' + (tq.detectionRate * 100).toFixed(0) + '% frame (< 50%) — video không đủ rõ để mocap'));
      setStep(p, 'video_analysis', 'done', 'thấy người ' + tq.seenFrames + '/' + tq.frames + ' frame (' + (tq.detectionRate * 100).toFixed(0) + '%) · visibility TB ' + tq.meanVisibility);
      // 3 · HUMAN DETECTION
      const det = detectFromTake(tk, opts);
      stages.detection = det;
      setStep(p, 'human_detection', 'done', '23 khớp đặt tên · visibility TB ' + det.meanVisibility + ' · khớp kém nhất: ' + (det.worstJoints[0] ? det.worstJoints[0].name + ' ' + det.worstJoints[0].meanVis : '?'));
      // 4 · FRAME EXTRACTION
      tk2 = MX.sampleTake(tk, opts.fps || tk.fps);
      stages.extraction = { fromFps: tk.fps, toFps: tk2.fps, fromFrames: tk.n, toFrames: tk2.n };
      setStep(p, 'frame_extraction', 'done', tk.n + 'f @ ' + tk.fps + 'fps → ' + tk2.n + 'f @ ' + tk2.fps + 'fps');
      // 5 · 2D POSE
      const p2 = pose2D(tk2, 0);
      stages.pose2d = { frame0MeanConf: +p2.joints.reduce((s, j) => s + j.conf, 0) / p2.joints.length };
      setStep(p, 'pose_2d', 'done', '23 khớp 2D frame 0 · conf TB ' + stages.pose2d.frame0MeanConf.toFixed(2));
      // 6 · 3D POSE
      const p3 = pose3D(tk2, 0, opts);
      stages.pose3d = { depthMode: p3.depthMode, depthReliable: p3.depthReliable };
      setStep(p, 'pose_3d', 'done', '23 khớp 3D frame 0 · depth: ' + p3.depthMode + ' (' + (p3.depthReliable === true ? 'đo được' : p3.depthReliable === 'partial' ? 'ước tính đã co giãn' : 'ước tính') + ')');
      // 7 · SKELETON GENERATION (phối hợp Đội 3 — AccuRIG)
      let skelNote = '';
      if (sc && sc.meshes && sc.meshes.length && !(sc.joints || []).length) {
        const g = generateSkeleton(sc, opts.profile || 'standard', opts);
        if (!g.ok) return fail('skeleton_generation', new Error(g.missing ? g.missing.join('; ') : 'không sinh được skeleton'));
        skelSc = g.sc; skelNote = 'AccuRIG.buildRig: ' + g.joints + ' xương (' + g.profile.label + ')';
      } else if (sc && (sc.joints || []).length) {
        const d = MX.detectSkeleton(sc);
        skelNote = 'Rig đích có sẵn: ' + d.joints + ' xương · ' + d.rolesMapped + '/' + d.rolesTotal + ' vai trò · ' + d.preset;
      } else {
        const g = skeletonFromLandmarks(tk2, 0, opts);
        if (!g.ok) return fail('skeleton_generation', new Error(g.error || 'không sinh skeleton từ landmarks'));
        skelSc = g.sc; skelNote = 'Skeleton từ landmarks frame 0: ' + g.joints + ' xương (không mesh — chỉ khung xương)';
      }
      stages.skeleton = { note: skelNote, joints: skelSc.joints.length };
      setStep(p, 'skeleton_generation', 'done', skelNote);
      // 8 · TEMPORAL TRACKING
      const rec = occlusionRecovery(tk2, opts);
      stages.temporal = { recoveredFrames: rec.recoveredFrames, outliersRemoved: rec.outliersRemoved, detectionRateAfter: rec.after.detectionRate };
      setStep(p, 'temporal_tracking', 'done', 'lấp ' + rec.recoveredFrames + ' frame mất · khử ' + rec.outliersRemoved + ' ngoại lai · detection sau: ' + (rec.after.detectionRate * 100).toFixed(0) + '%');
      // 9 · MOTION RECONSTRUCTION
      const recon = reconstruct3D(tk2, skelSc, opts);
      reconAnim = recon.anim;
      stages.reconstruction = { frames: recon.anim.n, fps: recon.anim.fps, depthMode: recon.depthMode,
        contactL: recon.contact ? recon.contact.L : null, contactR: recon.contact ? recon.contact.R : null };
      setStep(p, 'motion_reconstruction', 'done', 'clip ' + recon.anim.n + 'f @ ' + recon.anim.fps + 'fps · tiếp xúc chân L/R: ' + stages.reconstruction.contactL + '/' + stages.reconstruction.contactR + ' frame');
      // 10 · ROOT MOTION
      const root = extractRootMotion(skelSc, recon.anim);
      stages.rootMotion = root;
      setStep(p, 'root_motion', 'done', 'hông đi ' + root.pathMm + ' mm · tốc độ tối đa ' + root.maxSpeedMmPerSec + ' mm/s · trôi XZ ' + root.driftMm + ' mm');
      // 11 · ANIMATION GENERATION
      const qc = quaternionCheck(recon.anim);
      stages.animation = { name: recon.anim.name, fps: recon.anim.fps, n: recon.anim.n, quatOk: qc.ok, quatChecked: qc.checked };
      if (!qc.ok) return fail('animation_generation', new Error('Quaternion không đơn vị ở ' + qc.bad + ' keyframe — clip lỗi, không tạo animation'));
      setStep(p, 'animation_generation', 'done', 'clip "' + recon.anim.name + '" ' + recon.anim.n + 'f @ ' + recon.anim.fps + 'fps · quaternion đơn vị ' + qc.checked + '/' + qc.checked);
      // 12 · MOTION CLEANUP
      const clean = MX.cleanupAll(skelSc, recon.anim, { dejitter: true, smooth: true, footSlide: true, floor: true, compress: !!opts.compress });
      cleanAnim = clean.anim;
      stages.cleanup = { jitterBefore: clean.jitterBefore ? clean.jitterBefore.meanDegPerFrame : null,
        jitterAfter: clean.jitterAfter ? clean.jitterAfter.meanDegPerFrame : null,
        slideBefore: clean.slideBefore ? clean.slideBefore.worstMaxRunMm : null,
        slideAfter: clean.slideAfter ? clean.slideAfter.worstMaxRunMm : null,
        compressed: clean.compressed };
      setStep(p, 'motion_cleanup', 'done', 'rung ' + stages.cleanup.jitterBefore + ' → ' + stages.cleanup.jitterAfter + ' °/frame · trượt max ' + stages.cleanup.slideBefore + ' → ' + stages.cleanup.slideAfter + ' mm');
      // 13 · CHARACTER PREVIEW
      const cont = measureContinuity(skelSc, clean.anim, {});
      stages.preview = { continuity: cont, summary: summarizeClip(skelSc, clean.anim) };
      setStep(p, 'character_preview', 'done', 'xem trước: ' + clean.anim.n + 'f · bước góc TB khớp chính ' + cont.majorMeanStepDegPerFrame + '°/frame · ' + cont.majorSpikes + ' spike · ngón tệ nhất ' + cont.fingerWorstJoint + ' ' + cont.fingerMaxStepDegPerFrame + '° — mở viewport trình duyệt để xem nhân vật 3D');
    } catch (e) {
      const cur = p.steps.find(s => s.status === 'running' || s.status === 'pending');
      return fail(cur ? cur.id : 'import_video', e);
    }
    return { ok: true, pipeline: p, stages, take: tk2, sc: skelSc,
      anim: cleanAnim, rawAnim: reconAnim,
      note: 'Pipeline 13 bước xong: ' + p.done + '/13 done, ' + p.failed + ' lỗi. Clip cuối đã cleanup: "' + (cleanAnim ? cleanAnim.name : '?') + '" ' + (cleanAnim ? cleanAnim.n : 0) + 'f.' };
  }

  /* ================= 22.6 · SKELETON GENERATION (phối hợp Đội 3 — AccuRIG) ================= */
  /* Profile skeleton: map sang ACCURIG PROFILES/PRESETS + RIG.defaults.
     minimal = 17 khớp chính (không ngón, không ngón chân); standard = CMU-31;
     advanced = 41+ (thêm ngón procedural sau); fullbody = 65 khớp RIG.layout;
     chibi = tỉ lệ chibi (đầu to, chân ngắn). */
  const SKELETON_PROFILES = [
    { id: 'minimal', label: 'Minimal Humanoid Rig (17 khớp)', joints: 17, accurigPreset: 'humanoid', rigProfile: 'mixamo41',
      note: 'Chỉ khớp chính: hông/cột sống/ngực/cổ/đầu/vai/tay/cẳng tay/bàn tay/đùi/cẳng chân/bàn chân. Không ngón tay, không ngón chân.' },
    { id: 'standard', label: 'Standard Humanoid Rig (31 khớp — CMU)', joints: 31, accurigPreset: 'humanoid', rigProfile: 'mixamo64',
      note: 'Chuẩn pipeline đã chứng minh: CMU 31 khớp (video_mocap.bvh) — đủ cho retarget + cleanup.' },
    { id: 'advanced', label: 'Advanced Humanoid Rig (41+ khớp)', joints: 41, accurigPreset: 'humanoid', rigProfile: 'mixamo64',
      note: 'Standard + ngón tay procedural (ACCURIG.applyHandForm, 10 hình tay) + ngón chân. Ngón là overlay, không phải mocap.' },
    { id: 'fullbody', label: 'Full Body Rig (65 khớp)', joints: 65, accurigPreset: 'humanoid', rigProfile: 'mixamo64',
      note: 'Đầy đủ layout RIG (65 khớp incl. ngón 5×4 + HeadTop_End). Chỉ dùng khi mesh đích cần đủ ngón.' },
    { id: 'chibi', label: 'Chibi Character Rig', joints: 31, accurigPreset: 'chibi', rigProfile: 'mixamo64',
      note: 'Tỉ lệ chibi đo theo mesh đích (đầu ≥ 25% H, chân ngắn) — xem ACCURIG PRESETS.chibi.' },
  ];
  function skeletonProfiles() { return SKELETON_PROFILES.map(p => ({ ...p })); }
  function skeletonProfile(id) {
    const p = SKELETON_PROFILES.find(x => x.id === id);
    if (!p) return { ok: false, error: 'Không có profile "' + id + '" (có: ' + SKELETON_PROFILES.map(x => x.id).join(', ') + ')' };
    return { ok: true, ...p };
  }
  /* Sinh rig từ mesh chưa rig — ỦY QUYỀN hoàn toàn cho AccuRIG (Đội 3).
     Không tự viết lại thuật toán đo khớp. */
  function generateSkeleton(sc, profileId, opts = {}) {
    const AC = need(has('ACCURIG'), 'ACCURIG (96_accurig.js, Đội 3)');
    const prof = skeletonProfile(profileId || 'standard');
    if (!prof.ok) return prof;
    const r = AC.buildRig(sc, { profile: prof.rigProfile, preset: opts.preset || 'mixamo',
      rigPreset: prof.accurigPreset, root: opts.root !== false, chestName: true });
    if (!r.ok) return { ok: false, missing: r.missing || ['không sinh được rig'], blocked: r.blocked,
      lowJoints: r.lowJoints || [], profile: prof };
    return { ok: true, sc: r.sc, joints: r.joints, profile: prof, via: 'ACCURIG.buildRig (Đội 3)',
      measured: r.measured, jointConf: r.jointConf || {},
      note: 'Rig ' + r.joints + ' xương (' + prof.label + ') — đo khớp từ mesh thật (ACCURIG), không tham số bịa.' };
  }
  function autoRigSkeleton(sc, opts = {}) {
    const AC = need(has('ACCURIG'), 'ACCURIG (96_accurig.js, Đội 3)');
    const r = AC.autoRig(sc, opts);
    return { ...r, via: 'ACCURIG.autoRig (Đội 3: analyze → buildRig → autoSkin → validate)' };
  }
  /* Sinh skeleton CHỈ TỪ landmarks 3D (frame k của take) — dùng khi chưa có mesh.
     Khớp: Hips/Spine/Chest/Neck/Head + vai/tay/cẳng tay/bàn tay + đùi/cẳng chân/
     bàn chân/ngón chân mỗi bên = 21 khớp (minimal+). Ngón tay: procedural sau. */
  function skeletonFromLandmarks(tk, frame, opts = {}) {
    const AC = need(has('ACCURIG'), 'ACCURIG (96_accurig.js, Đội 3)');
    const k = clamp(frame || 0, 0, tk.n - 1);
    const P = i => lmPos(tk, k, i);
    const pelvis = mid3(P(23), P(24));
    const chest = mid3(P(11), P(12));
    const spine = mid3(pelvis, chest);
    const neck = lerp3(chest, P(0), 0.72);
    const head = P(0);
    const J = [];
    const add = (n, par, pos) => J.push([n, par, pos]);
    add('Hips', null, pelvis);
    add('Spine', 'Hips', spine);
    add('Spine2', 'Spine', chest); // buildSceneFromJoints đổi Spine2 → 'Chest'
    add('Neck', 'Spine2', neck);
    add('Head', 'Neck', head);
    for (const s of [{ p: 'Left', sh: 11, el: 13, wr: 15 }, { p: 'Right', sh: 12, el: 14, wr: 16 }]) {
      add(s.p + 'Shoulder', 'Spine2', P(s.sh));
      add(s.p + 'Arm', s.p + 'Shoulder', P(s.el));
      add(s.p + 'ForeArm', s.p + 'Arm', P(s.wr));
      add(s.p + 'Hand', s.p + 'ForeArm', P(s.wr)); // bàn tay tại cổ tay (ngón procedural sau)
    }
    for (const s of [{ p: 'Left', hip: 23, kn: 25, an: 27, toe: 31 }, { p: 'Right', hip: 24, kn: 26, an: 28, toe: 32 }]) {
      add(s.p + 'UpLeg', 'Hips', P(s.hip));
      add(s.p + 'Leg', s.p + 'UpLeg', P(s.kn));
      add(s.p + 'Foot', s.p + 'Leg', P(s.an));
      add(s.p + 'ToeBase', s.p + 'Foot', P(s.toe));
    }
    const sc = AC.buildSceneFromJoints(J, [], { preset: opts.preset || 'mixamo', rigPreset: 'humanoid',
      root: true, chestName: true, name: 'videomocap_skeleton_f' + k });
    sc.source = 'videomocap-landmarks';
    const H = gSK().height(sc);
    return { ok: true, sc, joints: sc.joints.length, frame: k,
      heightM: +H.h.toFixed(3),
      note: 'Skeleton ' + sc.joints.length + ' xương từ landmarks frame ' + k + ' (cao ước tính ' + H.h.toFixed(2) + ' m — landmarks MediaPipe đã là mét tương đối, chưa co giãn theo chiều cao thật). Ngón tay procedural sau (ACCURIG.applyHandForm).' };
  }
  function validateSkeleton(sc) {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    const det = MX.detectSkeleton(sc);
    const AC = has('ACCURIG');
    let rigCheck = null;
    if (AC && typeof AC.validateRig === 'function') {
      try { rigCheck = AC.validateRig(sc); } catch (e) { rigCheck = { ok: false, error: e.message }; }
    }
    return { ok: det.usable, detection: det, accurig: rigCheck,
      note: det.usable ? 'Skeleton đủ vai trò để retarget/cleanup.' : 'Thiếu vai trò: ' + det.missing.join(', ') + ' — retarget sẽ bỏ qua phần thiếu, không bịa xương.' };
  }

  /* ================= 22.7 · MOTION RECONSTRUCTION ================= */
  function summarizeClip(sc, anim) {
    const m = gM(), sk = gSK();
    const R = sk.roles(sc);
    const hj = R.hips;
    let pathMm = 0, driftMm = 0;
    if (hj != null && anim.n > 1) {
      let prev = null, first = null, last = null;
      for (let k = 0; k < anim.n; k++) {
        const p = m.m4pos(sk.worldAt(sc, anim, k)[hj]);
        if (!first) first = p;
        last = p;
        if (prev) pathMm += m.dist(p, prev) * 1000;
        prev = p;
      }
      driftMm = Math.hypot(last[0] - first[0], last[2] - first[2]) * 1000;
    }
    return { name: anim.name, fps: anim.fps, n: anim.n, durSec: +(anim.n / anim.fps).toFixed(2),
      joints: sc.joints.length, tracks: anim.tracks.size,
      rootPathMm: +pathMm.toFixed(1), rootDriftMmXZ: +driftMm.toFixed(1) };
  }
  /* Root motion: đường đi hông (mm), tốc độ tối đa (mm/s), trôi XZ đầu→cuối. */
  function extractRootMotion(sc, anim) {
    const m = gM(), sk = gSK();
    const R = sk.roles(sc), hj = R.hips;
    if (hj == null) return { ok: false, error: 'Không tìm thấy hông (hips) nên không đo được root motion' };
    let path = 0, maxSpeed = 0, first = null, last = null, prev = null;
    const samples = [];
    for (let k = 0; k < anim.n; k++) {
      const p = m.m4pos(sk.worldAt(sc, anim, k)[hj]);
      samples.push(p);
      if (!first) first = p;
      last = p;
      if (prev) { const d = m.dist(p, prev); path += d; maxSpeed = Math.max(maxSpeed, d * anim.fps); }
      prev = p;
    }
    return { ok: true, pathMm: +(path * 1000).toFixed(1), maxSpeedMmPerSec: +(maxSpeed * 1000).toFixed(1),
      driftMm: +(Math.hypot(last[0] - first[0], last[2] - first[2]) * 1000).toFixed(1),
      startYmm: +(first[1] * 1000).toFixed(1), endYmm: +(last[1] * 1000).toFixed(1),
      note: 'Root motion = đường đi hông thế giới (XZ+Y). Trôi XZ = độ lệch đầu→cuối — clip loop tốt thì drift ≈ 0.' };
  }
  /* Kiểm quaternion đơn vị trên mọi track xoay. */
  function quaternionCheck(anim) {
    let checked = 0, bad = 0, worstDev = 0, worstAt = null;
    for (const [j, tr] of anim.tracks) {
      if (!tr.r) continue;
      for (let k = 0; k < anim.n; k++) {
        const q = tr.r.subarray(k * 4, k * 4 + 4);
        const n = Math.hypot(q[0], q[1], q[2], q[3]);
        const dev = Math.abs(n - 1);
        checked++;
        if (dev > worstDev) { worstDev = dev; worstAt = { joint: j, frame: k }; }
        if (dev > 1e-3) bad++;
      }
    }
    return { ok: bad === 0, checked, bad, worstDev: +worstDev.toFixed(5), worstAt,
      note: bad === 0 ? 'Mọi quaternion xoay đều đơn vị (lệch tối đa ' + worstDev.toFixed(5) + ').' : bad + '/' + checked + ' quaternion lệch > 1e-3 — clip lỗi.' };
  }
  function reconstructMotion(tk, sc, opts = {}) {
    const recon = reconstruct3D(tk, sc, opts);
    const cont = measureContinuity(sc, recon.anim, {});
    const qc = quaternionCheck(recon.anim);
    return { ...recon, continuity: cont, quat: qc,
      note: recon.note + ' Bước góc TB khớp chính ' + cont.majorMeanStepDegPerFrame + '°/frame, ' + cont.majorSpikes + ' spike; ngón tệ nhất ' + cont.fingerWorstJoint + ' ' + cont.fingerMaxStepDegPerFrame + '°; quaternion ' + (qc.ok ? 'đơn vị' : 'LỖI ' + qc.bad + ' keyframe') + '.' };
  }
  /* So reconstruction với clip gốc (cùng rig): lệch xoay TB/tối đa (°) + hông (mm). */
  function measureReconstruction(sc, animA, animB, opts = {}) {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.compareClips(sc, animA, animB, opts);
  }
  function retimeClip(sc, anim, fps) {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.resampleClip(sc, anim, fps);
  }
  function interpolateClip(sc, anim, opts = {}) {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.interpolateFrames(sc, anim, opts);
  }
  function compressClip(sc, anim, opts = {}) {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.compressMotion(sc, anim, opts);
  }
  /* Loop: blend m frame cuối về frame đầu (slerp xoay + lerp tịnh tiến), đo seam. */
  function loopClip(sc, anim, blendFrames) {
    const m = gM();
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    const n = anim.n;
    const mb = clamp(blendFrames ?? Math.min(10, Math.floor(n / 6)), 1, Math.max(1, Math.floor(n / 3)));
    const out = MX.cloneAnim(anim, (anim.name || 'clip') + '_loop');
    for (const [, tr] of out.tracks) {
      if (tr.r) {
        const q0 = Array.from(tr.r.subarray(0, 4));
        for (let i = 0; i < mb; i++) {
          const k = n - mb + i, u = (i + 1) / (mb + 1);
          const qk = Array.from(tr.r.subarray(k * 4, k * 4 + 4));
          tr.r.set(m.qslerp(qk, q0, u), k * 4);
        }
      }
      if (tr.t) {
        const t0 = Array.from(tr.t.subarray(0, 3));
        for (let i = 0; i < mb; i++) {
          const k = n - mb + i, u = (i + 1) / (mb + 1);
          for (let c = 0; c < 3; c++) tr.t[k * 3 + c] = tr.t[k * 3 + c] * (1 - u) + t0[c] * u;
        }
      }
    }
    // đo seam: lệch xoay thế giới frame cuối vs frame đầu + lệch hông
    const sk = gSK();
    const W0 = sk.worldAt(sc, out, 0), W1 = sk.worldAt(sc, out, n - 1);
    let worst = 0, worstJoint = null;
    for (const j of sc.joints) {
      const a = r2d(m.qangle(m.m32q(m.m4rot3(W0[j])), m.m32q(m.m4rot3(W1[j]))));
      if (a > worst) { worst = a; worstJoint = sc.nodes[j].name; }
    }
    const R = sk.roles(sc), hj = R.hips;
    const seamRootMm = hj != null ? m.dist(m.m4pos(W0[hj]), m.m4pos(W1[hj])) * 1000 : null;
    return { ok: true, anim: out, blendFrames: mb, seamMaxDeg: +worst.toFixed(2), seamWorstJoint: worstJoint,
      seamRootMm: seamRootMm == null ? null : +seamRootMm.toFixed(1),
      note: 'Blend ' + mb + ' frame cuối về frame đầu — seam xoay tối đa ' + worst.toFixed(2) + '°' + (seamRootMm != null ? ', hông lệch ' + seamRootMm.toFixed(1) + ' mm' : '') + '.' };
  }
  /* Segmentation: cắt clip thành các đoạn [start,end] (frame), giữ nguyên track. */
  function segmentClip(sc, anim, ranges) {
    if (!Array.isArray(ranges) || !ranges.length) return { ok: false, error: 'Cần danh sách đoạn [{start,end,name}]' };
    const segs = [];
    for (const r of ranges) {
      const s = Math.max(0, Math.floor(r.start || 0)), e = Math.min(anim.n - 1, Math.floor(r.end == null ? anim.n - 1 : r.end));
      if (s > e) return { ok: false, error: 'Đoạn "' + (r.name || '?') + '" start ' + s + ' > end ' + e };
      const n = e - s + 1;
      const out = { name: (r.name || anim.name || 'clip') + '_seg' + segs.length, fps: anim.fps, n, tracks: new Map() };
      for (const [j, tr] of anim.tracks) {
        const nt = {};
        if (tr.r) { nt.r = new Float32Array(n * 4); nt.r.set(tr.r.subarray(s * 4, (e + 1) * 4)); }
        if (tr.t) { nt.t = new Float32Array(n * 3); nt.t.set(tr.t.subarray(s * 3, (e + 1) * 3)); }
        if (tr.s) { nt.s = new Float32Array(n * 3); nt.s.set(tr.s.subarray(s * 3, (e + 1) * 3)); }
        out.tracks.set(j, nt);
      }
      segs.push({ name: out.name, start: s, end: e, frames: n, anim: out });
    }
    return { ok: true, segments: segs, total: segs.length,
      note: 'Cắt ' + segs.length + ' đoạn từ clip ' + anim.n + 'f — không sửa clip gốc.' };
  }
  /* Ngón tay procedural-overlay lên clip đã có (ghi rõ trong tên clip).
     Tên hình tay nhận cả thường + HOA (ACCURIG HAND_FORMS dùng khóa HOA:
     FIST/PALM/SWORD1/CLAW/REST/HOOK). */
  const HAND_FORM_ALIASES = { fist: 'FIST', palm: 'PALM', point: 'SWORD1', sword: 'SWORD1',
    claw: 'CLAW', rest: 'REST', hook: 'HOOK',
    FIST: 'FIST', PALM: 'PALM', SWORD1: 'SWORD1', CLAW: 'CLAW', REST: 'REST', HOOK: 'HOOK' };
  function applyFingerOverlay(sc, anim, opts = {}) {
    const AC = need(has('ACCURIG'), 'ACCURIG (96_accurig.js, Đội 3)');
    const formL = HAND_FORM_ALIASES[opts.formL || opts.form || 'fist'] || 'FIST';
    const formR = HAND_FORM_ALIASES[opts.formR || opts.form || 'fist'] || 'FIST';
    const out = { ...(need(has('MOCAPX'), 'MOCAPX (107_mocap.js)').cloneAnim(anim)) };
    out.name = (anim.name || 'clip') + '_fingers_' + formL + '_' + formR;
    const rL = AC.applyHandForm(sc, 'Left', formL);
    const rR = AC.applyHandForm(sc, 'Right', formR);
    const applied = (rL.applied || []).length + (rR.applied || []).length;
    return { ok: rL.ok && rR.ok, anim: out, formL, formR, applied,
      missing: [...(rL.missing || []), ...(rR.missing || [])],
      warns: applied === 0 ? ['Rig không có xương ngón — overlay không áp được khớp nào (cần rig có xương ngón, vd. mixamo64/ACCURIG). Hình tay đặt ở rest pose của scene, không có track ngón theo frame.'] : [],
      note: 'Ngón tay PROCEDURAL-OVERLAY (hình tay "' + formL + '" / "' + formR + '"), KHÔNG phải mocap ngón — MediaPipe Hands mất tay ở đa số frame toàn thân. Hình tay đặt ở rest pose của scene (tĩnh), không có track ngón theo từng frame.' };
  }
  /* Video → Motion thật qua MediaPipe (bọc MOCAPX.videoToMotion / webcamMotion).
     BẮT BUỘC kiểm checkMediaPipe() trước — không mạng thì ném lỗi rõ, không chạy giả. */
  async function videoToMotion(video, opts, onFrame, log, signal) {
    const chk = await checkMediaPipe();
    if (!chk.reachable) throw new Error('MediaPipe CHƯA CÓ trên máy này: ' + (chk.reason || 'không tới được CDN') + ' — không chạy video giả.');
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.videoToMotion(video, opts, onFrame, log, signal);
  }
  async function webcamMotion(video, opts, onFrame, log, signal) {
    const chk = await checkMediaPipe();
    if (!chk.reachable) throw new Error('MediaPipe CHƯA CÓ trên máy này: ' + (chk.reason || 'không tới được CDN') + ' — không chạy webcam giả.');
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.webcamMotion(video, opts, onFrame, log, signal);
  }

  /* ================= UNDO (§18.4) — dùng lại stack MOCAPX ================= */
  function pushUndo(anim, label) {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.pushUndo(anim, label);
  }
  function popUndo() {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    return MX.popUndo();
  }

  /* ================= TỰ KIỂM (Node + trình duyệt, không DOM) ================= */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      const needAll = ['M', 'SK', 'BVH', 'MOCAP', 'MOCAP2', 'SOLVE', 'POSE', 'CTRL', 'RIG', 'ACCURIG', 'MOCAPX'];
      const miss = needAll.filter(n => !has(n));
      mk('VIDEOMOCAP · đủ module lõi', miss.length === 0 ? 'PASS' : 'FAIL',
        miss.length ? 'thiếu: ' + miss.join(', ') : 'đủ ' + needAll.length + ' module');
      if (miss.length) return finish(checks);
      const RIG = has('RIG'), MOCAP = has('MOCAP');
      const sc = RIG.build(RIG.defaults('normal'), 'mixamo', false);
      // 22.2 · validate + probe + trim + nav + transform
      const v1 = validateVideoFile('vo_su.mp4', 2823036);
      const v2 = validateVideoFile('clip.xyz', 100);
      const v3 = validateVideoFile('phim.mkv', 100);
      mk('22.2 · validateVideoFile (mp4 ok / xyz từ chối / mkv cảnh báo codec)',
        v1.ok && !v2.ok && v3.ok && /không giải mã/.test(v3.note) ? 'PASS' : 'FAIL',
        'mp4 ' + (v1.ok ? 'ok' : 'loi') + ' · xyz ' + (v2.ok ? 'NHAN SAI' : 'tu choi') + ' · mkv: ' + v3.note.slice(0, 40) + '…');
      const meta = probeVideoMeta({ durationSec: 10.03, width: 1280, height: 720, fps: 24 });
      mk('22.2 · probeVideoMeta (video thật 10,03 s / 1280×720 / 24 fps → 240 frame)',
        meta.frameCount === 241 || meta.frameCount === 240 ? 'PASS' : 'FAIL',
        'frameCount ' + meta.frameCount + ' (10,03×24 = 240,72 → ' + meta.frameCount + ') · aspect ' + meta.aspect);
      const tr = trimRange(meta, 0, 239);
      const trBad = trimRange(meta, 200, 50);
      mk('22.2 · trimRange (0–239 ok / 200–50 từ chối)',
        tr.ok && tr.frames === 240 && !trBad.ok ? 'PASS' : 'FAIL',
        'trim 0–239 = ' + (tr.ok ? tr.frames + ' frame · ' + tr.durationSec + ' s' : 'loi') + ' · ngược: ' + (trBad.error || 'NHAN SAI'));
      const nav = playbackNav(240, 0, 1);
      const trf = videoTransform({ rotationDeg: 90, crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } });
      const pt = trf.ok ? applyTransformToPoint([0.5, 0.5], trf.transform) : null;
      mk('22.2 · playbackNav + videoTransform (xoay 90° + crop)',
        nav.ok && nav.frame === 1 && trf.ok && pt.ok ? 'PASS' : 'FAIL',
        'nav 0→' + (nav.ok ? nav.frame : '?') + ' · điểm giữa sau transform: [' + (pt ? pt.point.map(v => v.toFixed(2)).join(', ') : '?') + ']');
      const ni = notImplementedStatus();
      mk('22.2/22.3 · "chưa có" ghi rõ (bg removal / stabilization / multi-cam / multi-person / RTMPose / SMPL)',
        ni.length >= 10 && ni.every(x => !x.supported && x.reason) ? 'PASS' : 'FAIL',
        ni.length + ' mục chưa có, đều có lý do');
      // 22.3 · detection trên take synth
      const tk = MOCAP.synth('walk', { seed: 7 });
      const det = detectFromTake(tk, {});
      mk('22.3 · detectFromTake (take synth walk)',
        det.detectionRate > 0.9 && det.perJoint.length === 23 ? 'PASS' : 'FAIL',
        'thấy người ' + (det.detectionRate * 100).toFixed(0) + '% · visibility TB ' + det.meanVisibility + ' · 23 khớp · kém nhất ' + det.worstJoints[0].name + ' ' + det.worstJoints[0].meanVis);
      const jc = jointConfidence(tk, 0);
      const ori = bodyOrientation(tk, 0);
      mk('22.3 · jointConfidence + bodyOrientation (frame 0)',
        jc.ok && jc.joints.length === 23 && ori.ok && Math.abs(ori.yawDeg) < 180 ? 'PASS' : 'FAIL',
        'conf TB ' + jc.meanConf + ' · yaw ' + ori.yawDeg + '° · lean ' + ori.leanDeg + '°');
      const fg = fingerTrackingStatus();
      const fc = facialLandmarksStatus();
      mk('22.3 · ngón procedural + mặt 11 điểm (ghi rõ giới hạn)',
        !fg.supported && fc.supported === 'partial' && fc.posePoints === 11 ? 'PASS' : 'FAIL',
        'ngón: ' + (fg.supported ? 'CO MOCAP — SAI' : 'procedural-overlay') + ' · mặt Pose: ' + fc.posePoints + ' điểm · Face Mesh 468: ' + (fc.faceMesh468 ? 'có code, cần CDN' : 'không có'));
      // 22.4 · backends + pose 2D/3D + depth
      const be = backends();
      const mpOnly = be.filter(b => b.implemented).map(b => b.id).join(',');
      mk('22.4 · backends (chỉ MediaPipe thật, 4 backend kia "chưa hỗ trợ")',
        mpOnly === 'mediapipe' && be.filter(b => !b.implemented).length === 4 ? 'PASS' : 'FAIL',
        'thật: ' + mpOnly + ' · chưa hỗ trợ: ' + be.filter(b => !b.implemented).map(b => b.id).join(', '));
      const p2 = pose2D(tk, 0), p3 = pose3D(tk, 0, {});
      mk('22.4 · pose2D/pose3D + depthMode single-camera = ước tính',
        p2.ok && p2.joints.length === 23 && p3.ok && p3.depthMode === 'single-camera' && p3.depthReliable === false ? 'PASS' : 'FAIL',
        '2D ' + p2.joints.length + ' khớp · 3D depth: ' + p3.depthMode + ' (reliable=' + p3.depthReliable + ')');
      const dq = depthQuality('multi-camera-calibrated');
      mk('22.4 · depthQuality (multi-camera = đo được, nhưng CHƯA CÓ)',
        dq.reliable === true && /CHƯA CÓ/.test(dq.note) ? 'PASS' : 'FAIL', dq.level + ' · ' + dq.note.slice(0, 50) + '…');
      // 22.5 · pipeline 13 bước từ take synth
      const pipe = runPipelineFromTake(tk, sc, {});
      const allDone = pipe.ok && pipe.pipeline.steps.every(s => s.status === 'done');
      mk('22.5 · Pipeline 13 bước (take synth → rig Mixamo)',
        allDone && pipe.anim && pipe.anim.n > 0 ? 'PASS' : 'FAIL',
        pipe.ok ? pipe.pipeline.done + '/13 done · clip ' + pipe.anim.n + 'f · rung ' + pipe.stages.cleanup.jitterBefore + ' → ' + pipe.stages.cleanup.jitterAfter + ' °/frame · trượt ' + pipe.stages.cleanup.slideBefore + ' → ' + pipe.stages.cleanup.slideAfter + ' mm'
          : 'LỖI bước ' + pipe.failedStep + ': ' + pipe.error);
      // 22.6 · skeleton từ landmarks + validate
      const skel = skeletonFromLandmarks(tk, 0, {});
      const val = skel.ok ? validateSkeleton(skel.sc) : null;
      mk('22.6 · skeletonFromLandmarks (21 khớp từ 3D landmarks frame 0)',
        skel.ok && skel.joints === 21 && val && val.detection.joints === 21 ? 'PASS' : 'FAIL',
        skel.ok ? skel.joints + ' xương · cao ước tính ' + skel.heightM + ' m · validate: ' + (val.detection.rolesMapped + '/' + val.detection.rolesTotal + ' vai trò') : (skel.error || 'loi'));
      const profs = skeletonProfiles();
      mk('22.6 · skeletonProfiles (5 profile: minimal/standard/advanced/fullbody/chibi)',
        profs.length === 5 && profs.find(p => p.id === 'standard').joints === 31 ? 'PASS' : 'FAIL',
        profs.map(p => p.id + ':' + p.joints).join(', '));
      // 22.7 · reconstruction / root / quat / loop / segment
      const recon = reconstructMotion(tk, sc, {});
      mk('22.7 · reconstructMotion (solve → clip + continuity + quat)',
        recon.ok && recon.anim.n > 0 && recon.quat.ok ? 'PASS' : 'FAIL',
        'clip ' + recon.anim.n + 'f · bước góc TB khớp chính ' + recon.continuity.majorMeanStepDegPerFrame + '°/frame · ' + recon.continuity.majorSpikes + ' spike · quat ' + (recon.quat.ok ? 'đơn vị' : 'LOI'));
      const root = extractRootMotion(sc, recon.anim);
      const cmpSelf = measureReconstruction(sc, recon.anim, recon.anim, {});
      mk('22.7 · extractRootMotion + measureReconstruction (clip vs chính nó = 0°)',
        root.ok && cmpSelf.maxDeg === 0 ? 'PASS' : 'FAIL',
        'hông đi ' + root.pathMm + ' mm · tốc độ tối đa ' + root.maxSpeedMmPerSec + ' mm/s · so chính nó: max ' + cmpSelf.maxDeg + '°');
      const loop = loopClip(sc, recon.anim, 10);
      const seg = segmentClip(sc, recon.anim, [{ start: 0, end: 9, name: 'a' }, { start: 10, end: 19, name: 'b' }]);
      mk('22.7 · loopClip + segmentClip',
        loop.ok && loop.seamMaxDeg < 5 && seg.ok && seg.segments.length === 2 && seg.segments[0].frames === 10 ? 'PASS' : 'FAIL',
        'loop seam ' + loop.seamMaxDeg + '° (hông ' + loop.seamRootMm + ' mm) · cắt 2 đoạn 10f/10f');
      const rt = retimeClip(sc, recon.anim, 60);
      mk('22.7 · retimeClip (30 → 60 fps)',
        rt.ok && rt.framesAfter === Math.round((recon.anim.n - 1) * 2) + 1 ? 'PASS' : 'FAIL',
        rt.framesBefore + ' → ' + rt.framesAfter + ' frame @ 60 fps');
      // ngón procedural: rig Mixamo mặc định (27 xương) KHÔNG có xương ngón nên
      // overlay áp 0 khớp — đúng hành vi (báo warn). Kiểm thật trên rig có ngón:
      // landmark skeleton + addChain 5 ngón × 3 khớp × 2 tay (ACCURIG).
      const skelF = skeletonFromLandmarks(tk, 0, {});
      let fo = null, foNote = '';
      if (skelF.ok) {
        const AC = has('ACCURIG');
        for (const side of ['Left', 'Right']) {
          for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
            AC.addChain(skelF.sc, { parentCanon: side + 'Hand', base: side + 'Hand' + f,
              n: 3, len: 0.08, dir: [side === 'Left' ? 0.3 : -0.3, -0.3, 1] });
          }
        }
        fo = applyFingerOverlay(skelF.sc, recon.anim, { form: 'fist' });
        foNote = 'rig có ngón: ' + skelF.sc.joints.length + ' xương';
      }
      const foMix = applyFingerOverlay(sc, recon.anim, { form: 'fist' });
      mk('22.7 · applyFingerOverlay (procedural, ghi rõ không phải mocap)',
        fo && fo.ok && /fingers_FIST/i.test(fo.anim.name) && /PROCEDURAL/.test(fo.note) && fo.applied === 30
          && foMix.applied === 0 && foMix.warns.length > 0 ? 'PASS' : 'FAIL',
        fo ? 'clip "' + fo.anim.name + '" · ' + fo.applied + ' khớp ngón áp hình tay (' + foNote + ') · rig Mixamo 27 xương không ngón: áp 0 + warn đúng' : 'không dựng được rig ngón');
    } catch (e) {
      mk('VIDEOMOCAP · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length, fail = cs.filter(c => c.st === 'FAIL').length;
      return { pass, fail, checks: cs };
    }
  }
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('VM', 'VIDEOMOCAP.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('VM', 'Video Mocap · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('VM', 'Video Mocap · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'VIDEOMOCAP.selfCheck()'));
  }

  return { VERSION, VIDEO_EXTS, VIDEO_MIMES, IMAGE_SEQ_EXTS, MAX_VIDEO_BYTES,
    PIPELINE_STEPS, MP_JOINTS, BACKENDS, SKELETON_PROFILES, NOT_IMPLEMENTED,
    validateVideoFile, validateImageSequence, probeVideoMeta, probeVideoElement,
    trimRange, frameAtTime, timeAtFrame, playbackNav, videoTransform, applyTransformToPoint,
    notImplementedStatus,
    jointTable, detectFromTake, jointConfidence, bodyOrientation,
    fingerTrackingStatus, facialLandmarksStatus, silhouetteStatus, multiActorStatus,
    backends, backendStatus, checkMediaPipe, mpStatus,
    pose2D, pose3D, depthQuality, measureContinuity, occlusionRecovery, stabilizeTake,
    smoothClip, reconstruct3D,
    pipelineSteps, createPipeline, setStep, stepStatus, runPipelineFromTake,
    skeletonProfiles, skeletonProfile, generateSkeleton, autoRigSkeleton,
    skeletonFromLandmarks, validateSkeleton,
    summarizeClip, extractRootMotion, quaternionCheck, reconstructMotion,
    measureReconstruction, retimeClip, interpolateClip, compressClip,
    loopClip, segmentClip, applyFingerOverlay,
    videoToMotion, webcamMotion,
    pushUndo, popUndo,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.VIDEOMOCAP = VIDEOMOCAP;
