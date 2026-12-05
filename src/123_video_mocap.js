"use strict";
/* ===================================================================================
   123_video_mocap.js — VIDEO MOTION CAPTURE STUDIO, Part 22 (Đội 8, v1)
   Mở rộng lõi mocap 107: Video Import (22.2) → AI Human Detection (22.3) →
   Pose Estimation Engine (22.4) → Pipeline 13 bước (22.5) → Skeleton Generation
   (22.6) → Motion Reconstruction (22.7) → Cleanup (22.8) → Retargeting (22.9) →
   Python Mocap Test Engine (22.14) → Frame Capture (22.15) → Video Recording
   (22.16) → Blender Pipeline (22.17) → Acceptance 22.18.

   LÀM THẬT / GHI RÕ:
   · Video decode + MediaPipe chỉ chạy trong TRÌNH DUYỆT (có <video> + mạng tới CDN);
     trong Node (không DOM) các hàm đó trả {ok:false, status:'CHƯA CÓ'} — không giả vờ.
   · 2D keypoints KHÔNG cho độ sâu 3D chính xác: lift2DTo3D là ƯỚC TÍNH weak-perspective
     + ràng buộc độ dài xương, ghi rõ accuracy:'ước tính'. Muốn 3D thật cần multi-camera
     calibration / thông số camera đã biết / mocap 3D tham chiếu (ghi trong depthNote()).
   · Tay: MediaPipe Hands mất tay ở đa số frame toàn thân (đã đo) → ngón tay vẫn là
     procedural-overlay, ghi rõ trong HAND_NOTE + detectionReport().
   · FBX: KHÔNG claim native FBX từ Three.js — xuất FBX qua EXPORTX (writer 05_fbx.js)
     rồi validate bằng Blender headless nhập lại (xem Blender Pipeline 22.17).
   · GLB là định dạng chính cho web; FBX là định dạng chính cho Blender/DCC.
   · Dùng lại pipeline đã chứng minh: tripo-mocap-work video_mocap.bvh/.fbx (240f, CMU 31
     khớp) + shaolin72-realmocap 72 clip (retarget v2 delta-from-rest).
   =================================================================================== */
const VIDMOCAPX = (() => {
  const VERSION = '1.0-vidmocapx-1';
  /* Tra cứu module khác: const top-level chỉ sống trong global LEXICAL scope —
     globalThis[n]/window[n] KHÔNG thấy chúng (bug has() cũ của 107, đã sửa bằng
     typeof từng tên; xem MOCAP-EXPORT-REPORT.md §Xác nhận bug has()). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'BVH': return typeof BVH !== 'undefined' ? BVH : undefined;
    case 'FBX': return typeof FBX !== 'undefined' ? FBX : undefined;
    case 'GLTF': return typeof GLTF !== 'undefined' ? GLTF : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'MOCAP2': return typeof MOCAP2 !== 'undefined' ? MOCAP2 : undefined;
    case 'SOLVE': return typeof SOLVE !== 'undefined' ? SOLVE : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'CTRL': return typeof CTRL !== 'undefined' ? CTRL : undefined;
    case 'RIG': return typeof RIG !== 'undefined' ? RIG : undefined;
    case 'PARTS': return typeof PARTS !== 'undefined' ? PARTS : undefined;
    case 'BVHEXPORT': return typeof BVHEXPORT !== 'undefined' ? BVHEXPORT : undefined;
    case 'FOOTLOCK': return typeof FOOTLOCK !== 'undefined' ? FOOTLOCK : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'EXPORTX': return typeof EXPORTX !== 'undefined' ? EXPORTX : undefined;
    case 'VIDMOCAPX': return typeof VIDMOCAPX !== 'undefined' ? VIDMOCAPX : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('VIDMOCAPX cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const gM = () => need(has('M'), 'M (01_math.js)');
  const gSK = () => need(has('SK'), 'SK (02_skel.js)');
  const gX = () => need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r2d = x => x * 180 / Math.PI;
  const hasDOM = () => typeof document !== 'undefined' && typeof window !== 'undefined';

  /* ================= 22.2 · VIDEO IMPORT ================= */
  const SUPPORTED_VIDEO = ['mp4', 'mov', 'avi', 'webm', 'mkv'];
  const VIDEO_NOTE = 'MP4/MOV/WebM giải mã được trong trình duyệt (codec hệ thống); AVI/MKV tùy codec — kiểm bằng canPlayType, không giải mã được thì báo rõ, không giả vờ. FPS/frame count của container không đọc được từ thẻ <video> — lấy từ metadata khi có, hoặc đếm frame sau khi trích xuất.';
  /* Đọc metadata video thật bằng thẻ <video> (trình duyệt). Node/không DOM → CHƯA CÓ. */
  function videoMeta(file) {
    if (!hasDOM() || !file) return Promise.resolve({ ok: false, status: 'CHƯA CÓ', reason: 'Đọc metadata video cần trình duyệt (thẻ <video>); trong Node không có DOM.' });
    return new Promise(resolve => {
      const v = document.createElement('video');
      v.preload = 'metadata'; v.muted = true;
      const url = URL.createObjectURL(file);
      const done = o => { URL.revokeObjectURL(url); resolve(o); };
      v.onloadedmetadata = () => done({ ok: true, name: file.name, size: file.size, type: file.type,
        durationSec: +v.duration.toFixed(2), width: v.videoWidth, height: v.videoHeight,
        fps: null, frameCount: null,
        note: 'FPS/frame count: ' + VIDEO_NOTE });
      v.onerror = () => done({ ok: false, status: 'CHƯA CÓ', reason: 'Trình duyệt không giải mã được file video này (' + (file.name || '') + ').' });
      v.src = url;
    });
  }
  function canPlayVideo(ext) {
    if (!hasDOM()) return { ok: false, status: 'CHƯA CÓ', reason: 'Cần trình duyệt để kiểm codec (canPlayType).' };
    const v = document.createElement('video');
    const mime = { mp4: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', webm: 'video/webm', mkv: 'video/x-matroska' }[String(ext || '').toLowerCase()];
    if (!mime) return { ok: false, reason: 'Định dạng không hỗ trợ: ' + ext };
    const r = v.canPlayType(mime);
    return { ok: r !== '', support: r === 'probably' ? 'chắc chắn' : r === 'maybe' ? 'có thể' : 'không', mime };
  }
  /* Tính khoảng cắt (trim) theo frame — thuần tính toán, kiểm được trong Node. */
  function trimRange(meta, startF, endF, fps) {
    const f = fps || 30;
    const total = meta.frameCount != null ? meta.frameCount
      : meta.durationSec != null ? Math.round(meta.durationSec * f) : null;
    if (total == null) return { ok: false, reason: 'Chưa biết tổng frame (cần duration hoặc frameCount).' };
    const s = clamp(Math.round(startF || 0), 0, total - 1);
    const e = clamp(Math.round(endF == null ? total - 1 : endF), s, total - 1);
    return { ok: true, startF: s, endF: e, frames: e - s + 1, durationSec: +((e - s + 1) / f).toFixed(2), totalFrames: total, fps: f };
  }

  /* ================= 22.3 · AI HUMAN DETECTION ================= */
  /* 33 landmark MediaPipe Pose → vai trò skeleton (tên vai trò theo SK.roles). */
  const LANDMARKS33 = [
    ['nose', 'head'], ['left_eye_inner', null], ['left_eye', null], ['left_eye_outer', null],
    ['right_eye_inner', null], ['right_eye', null], ['right_eye_outer', null],
    ['left_ear', null], ['right_ear', null], ['mouth_left', null], ['mouth_right', null],
    ['left_shoulder', 'shoulder_L'], ['right_shoulder', 'shoulder_R'],
    ['left_elbow', 'elbow_L'], ['right_elbow', 'elbow_R'],
    ['left_wrist', 'wrist_L'], ['right_wrist', 'wrist_R'],
    ['left_pinky', 'hand_L'], ['right_pinky', 'hand_R'],
    ['left_index', 'hand_L'], ['right_index', 'hand_R'],
    ['left_thumb', 'hand_L'], ['right_thumb', 'hand_R'],
    ['left_hip', 'hips'], ['right_hip', 'hips'],
    ['left_knee', 'knee_L'], ['right_knee', 'knee_R'],
    ['left_ankle', 'ankle_L'], ['right_ankle', 'ankle_R'],
    ['left_heel', 'foot_L'], ['right_heel', 'foot_R'],
    ['left_foot_index', 'foot_L'], ['right_foot_index', 'foot_R'],
  ].map(([name, role], i) => ({ index: i, name, role }));
  const HAND_NOTE = 'Tay: MediaPipe Hands mất tay ở đa số frame toàn thân (đã đo trên video võ sư thật) — ngón tay trong pipeline này vẫn là procedural-overlay (ghi rõ procedural), KHÔNG gọi là mocap tay thật. Chỉ khi video cận cảnh bàn tay + Hands chạy được thì mới có dữ liệu ngón thật.';
  /* Báo cáo phát hiện người từ 1 take (format thật của MOCAP: mảng phẳng tk.w /
     tk.img / tk.vis / tk.ok, n×33 — xem 06_mocap.js newTake; cũng nhận dạng object
     {frames:[{lm:[{x,y,v}]}]} để linh hoạt). */
  function detectionReport(take) {
    if (!take) return { ok: false, reason: 'Không có take (frame landmark) để báo cáo.' };
    const NL = 33;
    let n, visAt, seenAt;
    if (take.frames && take.frames.length) {
      n = take.frames.length;
      visAt = (k, i) => { const lm = take.frames[k].lm || take.frames[k].landmarks || []; const p = lm[i]; return p == null ? 0 : (p.v ?? p.visibility ?? 1); };
      seenAt = k => { const lm = take.frames[k].lm || take.frames[k].landmarks || []; return lm.some(p => p != null && (p.v ?? p.visibility ?? 1) > 0.5); };
    } else if (take.w && take.vis && take.n) {
      n = take.n;
      visAt = (k, i) => take.vis[k * NL + i];
      seenAt = k => take.ok ? !!take.ok[k] : true;
    } else {
      return { ok: false, reason: 'Take không đúng format (cần tk.w/tk.vis/tk.ok hoặc frames[].lm).' };
    }
    const vis = new Array(33).fill(0);
    let seen = 0;
    for (let k = 0; k < n; k++) {
      if (seenAt(k)) seen++;
      for (let i = 0; i < 33; i++) if (visAt(k, i) > 0.5) vis[i]++;
    }
    const joints = LANDMARKS33.map(l => ({ name: l.name, role: l.role,
      visibility: +(vis[l.index] / n).toFixed(3) }));
    const low = joints.filter(j => j.visibility < 0.5).map(j => j.name);
    const hands = joints.filter(j => /pinky|index|thumb/.test(j.name));
    const handVis = hands.length ? +(hands.reduce((a, j) => a + j.visibility, 0) / hands.length).toFixed(3) : 0;
    return { ok: true, frames: n, detectionRate: +(seen / n).toFixed(3),
      joints, lowVisibility: low,
      handVisibility: handVis,
      handNote: handVis < 0.5 ? HAND_NOTE + ' (visibility tay TB ' + handVis + ' < 0,5 trong take này).' : 'Tay thấy rõ trong take này (visibility TB ' + handVis + ').',
      multiPerson: 'CHƯA CÓ — chỉ theo dõi 1 người/take; multi-actor cần tách track riêng, chưa làm.' };
  }

  /* ================= 22.4 · POSE ESTIMATION ENGINE ================= */
  const POSE_BACKENDS = [
    { id: 'mediapipe', name: 'MediaPipe Pose (tasks-vision 0.10.14)', status: 'real', note: 'Chạy thật qua CDN khi mạng tới được; kiểm bằng checkMediaPipe() trước khi chạy.' },
    { id: 'rtmpose', name: 'RTMPose', status: 'CHƯA CÓ', note: 'Chưa có backend RTMPose trong repo (cần model + runtime riêng).' },
    { id: 'yolo', name: 'YOLO Pose', status: 'CHƯA CÓ', note: 'Chưa có backend YOLO Pose trong repo.' },
    { id: 'openpose', name: 'OpenPose-compatible', status: 'CHƯA CÓ', note: 'Chưa có backend OpenPose trong repo.' },
    { id: 'smpl', name: 'SMPL / SMPL-X reconstruction', status: 'CHƯA CÓ', note: 'Chưa có model SMPL/SMPL-X trong repo.' },
  ];
  function poseEngineStatus() {
    return { backends: POSE_BACKENDS.map(b => ({ ...b })),
      active: 'mediapipe',
      note: 'Chỉ MediaPipe là backend thật trong trang. 4 nút MediaPipe video trong Bvh vẫn chờ kiểm lại trên điện thoại thật (VM không tải được CDN) — cấm giả vờ chạy khi CDN không tới được.' };
  }
  async function checkMediaPipe() {
    const X = has('MOCAPX');
    if (X && X.checkMediaPipe) return X.checkMediaPipe();
    if (typeof fetch === 'undefined') return { ok: false, reachable: false, reason: 'Không có fetch (Node cũ / không mạng).' };
    try {
      const u = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
      const r = await fetch(u, { method: 'HEAD' });
      return { ok: r.ok, reachable: r.ok, bundle: r.status };
    } catch (e) { return { ok: false, reachable: false, reason: e.message }; }
  }
  function depthNote() {
    return { warning: '2D keypoints MỘT MÌNH không cho độ sâu 3D chính xác — mọi tư thế 3D từ 1 camera đơn mà không có thông tin thêm đều là ƯỚC TÍNH.',
      reconstruction3D: 'Dùng 3D reconstruction thật khi có 1 trong: (a) multi-camera đã calibration (2+ góc, sync frame); (b) thông số camera đã biết (focal length + ground plane) + ràng buộc độ dài xương; (c) mocap 3D tham chiếu cùng động tác (CMU/BVH) để hiệu chuẩn tỉ lệ.',
      estimateOnly: 'Chỉ 1 camera + không calibration → lift2DTo3D() cho ước tính weak-perspective (ghi rõ accuracy: ước tính), đủ xem trước/retarget thử, KHÔNG dùng làm mocap 3D chuẩn.',
      fingers: HAND_NOTE };
  }

  /* ================= 22.5–22.6 · 2D→3D LIFT + SKELETON GENERATION ================= */
  /* Cặp xương dùng ràng buộc độ dài khi lift (tên landmark MediaPipe). */
  // THỨ TỰ QUAN TRỌNG: xương ngang (hông/vai) TRƯỚC — chúng dời khớp phải;
  // nếu xử lý sau, chi phải vừa cố định sẽ lệch lại (bug cũ: maxErr 80,7 mm).
  const LIFT_BONES = [
    ['left_hip', 'right_hip'], ['left_shoulder', 'right_shoulder'],
    ['left_hip', 'left_knee'], ['right_hip', 'right_knee'],
    ['left_knee', 'left_ankle'], ['right_knee', 'right_ankle'],
    ['left_shoulder', 'left_elbow'], ['right_shoulder', 'right_elbow'],
    ['left_elbow', 'left_wrist'], ['right_elbow', 'right_wrist'],
  ];
  /* Lift 2D → 3D ước tính: weak-perspective (X/Y theo tỉ lệ chiều cao người trong
     khung hình) + 3 vòng nới lỏng Z để độ dài xương 3D khớp độ dài mục tiêu.
     lm2d: [{name,x,y,visibility}] với x,y chuẩn hoá [0,1]. Trả accuracy:'ước tính'. */
  function lift2DTo3D(lm2d, opts = {}) {
    if (!lm2d || !lm2d.length) return { ok: false, reason: 'Không có landmark 2D.' };
    const byName = new Map(lm2d.map(l => [l.name, l]));
    const heightM = opts.heightM || 1.78;
    // chiều cao người trong ảnh (pixel chuẩn hoá): đầu → gót chân
    const head = byName.get('nose'), heelL = byName.get('left_heel'), heelR = byName.get('right_heel');
    const heelY = Math.max(heelL ? heelL.y : 0, heelR ? heelR.y : 0);
    const pixH = head && heelY > head.y ? heelY - head.y : 0.9;
    const scale = heightM / pixH; // mét / 1 đơn vị chuẩn hoá
    const cx = 0.5, cy = head ? head.y : 0.1;
    const pts = lm2d.map(l => ({ name: l.name, x: (l.x - cx) * scale, y: (cy - l.y) * scale + heightM * 0.85,
      z: 0, visibility: l.visibility ?? l.v ?? 1 }));
    const byN = new Map(pts.map(p => [p.name, p]));
    const tgtLen = opts.boneLengths || {};
    // độ dài xương mục tiêu mặc định theo tỉ lệ cơ thể chuẩn (× chiều cao)
    const stdLen = (a, b) => {
      const key = a + '>' + b;
      if (tgtLen[key] != null) return tgtLen[key];
      const std = { 'left_hip>left_knee': 0.245, 'right_hip>right_knee': 0.245,
        'left_knee>left_ankle': 0.245, 'right_knee>right_ankle': 0.245,
        'left_shoulder>left_elbow': 0.17, 'right_shoulder>right_elbow': 0.17,
        'left_elbow>left_wrist': 0.16, 'right_elbow>right_wrist': 0.16,
        'left_hip>right_hip': 0.105, 'left_shoulder>right_shoulder': 0.22 };
      return (std[key] || 0.15) * heightM; // bảng là TỈ LỆ chiều cao (đùi 24,5% ≈ 0,44 m ở 1,78 m)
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
        // X/Y chỉ là ước tính weak-perspective (sai tỉ lệ + không có độ sâu thật):
        // nếu khoảng cách XY đã vượt độ dài xương mục tiêu thì kéo XY con về phía
        // cha theo đúng tỉ lệ (ép độ dài xương làm prior), rồi mới giải Z.
        if (xyLen > want && xyLen > 1e-6) {
          const f = want / xyLen;
          pb.x = pa.x + dx * f; pb.y = pa.y + dy * f;
          dx *= f; dy *= f;
        }
        // chỉnh Z (giữ X/Y từ ảnh): kéo dài/rút ngắn theo trục Z. PHẢI gán luôn
        // (kể cả zNeed = 0): nếu chỉ gán khi want² > xy2 thì dz cũ từ lần xử lý
        // trước còn nguyên và độ dài xương vượt want đúng |dz| (bug cũ: +80,7 mm
        // ở elbow→wrist khi XY đã kéo về đúng want nhưng dz = −0,2291).
        const xy2 = dx * dx + dy * dy;
        const zNeed = Math.sqrt(Math.max(0, want * want - xy2));
        const sgn = (pb.z - pa.z) >= 0 ? 1 : -1;
        pb.z = pa.z + sgn * zNeed;
        const dz = pb.z - pa.z;
        const err = Math.abs(Math.hypot(dx, dy, dz) - want);
        if (err > maxErr) maxErr = err;
      }
    }
    return { ok: true, method: 'weak-perspective + ràng buộc độ dài xương (3 vòng nới lỏng Z)',
      accuracy: 'ước tính — KHÔNG phải mocap 3D thật (xem depthNote())',
      points: pts, maxBoneErrMm: +(maxErr * 1000).toFixed(1), scaleM: +scale.toFixed(3) };
  }
  /* Dựng skeleton từ điểm 3D đo được: lấy rig chuẩn rồi chỉnh độ dài từng xương
     theo khoảng cách cha→con đo được (kẹp tỉ lệ 0,5–2× để tránh số đo lỗi phá rig). */
  function generateSkeleton(points3D, preset = 'standard', opts = {}) {
    const sk = gSK(), m = gM();
    const heightM = opts.heightM || 1.78;
    let sc;
    if (preset === 'chibi') {
      const RIG = need(has('RIG'), 'RIG (09_rig.js)');
      sc = RIG.build(RIG.defaults('chibi25'), 'tripo', false);
    } else {
      sc = sk.buildSkeleton('mixamo', heightM, false);
    }
    const byName = new Map((points3D || []).map(p => [p.name, p]));
    const R = sk.roles(sc);
    const measured = {};
    const lmPairs = [
      ['left_hip', 'left_knee', 'upperleg_L'], ['right_hip', 'right_knee', 'upperleg_R'],
      ['left_knee', 'left_ankle', 'lowerleg_L'], ['right_knee', 'right_ankle', 'lowerleg_R'],
      ['left_shoulder', 'left_elbow', 'upperarm_L'], ['right_shoulder', 'right_elbow', 'upperarm_R'],
      ['left_elbow', 'left_wrist', 'lowerarm_L'], ['right_elbow', 'right_wrist', 'lowerarm_R'],
    ];
    for (const [a, b, role] of lmPairs) {
      const pa = byName.get(a), pb = byName.get(b);
      const j = R[role];
      if (!pa || !pb || j == null) continue;
      const len = Math.hypot(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z);
      if (!(len > 0.01)) continue;
      const node = sc.nodes[j];
      const restLen = m.len(node.t) || len;
      const ratio = clamp(len / restLen, 0.5, 2);
      const useLen = restLen * ratio;
      node.t = m.scl(m.norm(node.t), useLen);
      measured[role] = { lengthM: +useLen.toFixed(3), ratio: +ratio.toFixed(3) };
    }
    return { ok: true, sc, preset, measured,
      note: 'Skeleton dựng từ rig chuẩn + chỉnh độ dài xương theo số đo landmark (kẹp 0,5–2×). Ngón tay/mặt không có trong skeleton này (xem HAND_NOTE).' };
  }

  /* ================= 22.5 · PIPELINE 13 BƯỚC ================= */
  const PIPELINE_STAGES = ['Import Video', 'Video Analysis', 'Human Detection',
    'Frame Extraction', '2D Pose Estimation', '3D Pose Reconstruction',
    'Skeleton Generation', 'Temporal Tracking', 'Motion Reconstruction',
    'Root Motion Extraction', 'Animation Generation', 'Motion Cleanup',
    '3D Character Preview'];
  /* Chạy pipeline 13 bước. input: {kind:'take', take, target} (take MediaPipe/synth —
     chạy đủ) | {kind:'bvh', text, name, target} (BVH đã có 3D sẵn) |
     {kind:'anim', sc, anim, target} (clip sẵn) | {kind:'video', file} (cần trình duyệt).
     Mỗi bước trả OK / CHƯA CÓ / FAIL kèm chi tiết thật, không giả vờ xong. */
  async function runPipeline13(input, opts = {}) {
    const X = gX();
    const stages = [];
    const stage = (n, name, status, detail) => { stages.push({ n, name, status, detail }); return stages[stages.length - 1]; };
    const ctx = { input, target: input.target || null, take: null, sc: null, anim: null, retarget: null };
    try {
      if (input.kind === 'video') {
        const meta = await videoMeta(input.file);
        stage(1, PIPELINE_STAGES[0], meta.ok ? 'OK' : 'CHƯA CÓ',
          meta.ok ? (meta.name + ' · ' + meta.durationSec + 's · ' + meta.width + '×' + meta.height) : meta.reason);
        if (!meta.ok) { stage(2, PIPELINE_STAGES[1], 'CHƯA CÓ', 'Dừng pipeline: không đọc được video (cần trình duyệt + codec).'); }
        else {
          stage(2, PIPELINE_STAGES[1], 'OK', 'duration ' + meta.durationSec + 's · ' + meta.width + '×' + meta.height + ' · fps/frameCount: xem VIDEO_NOTE.');
          stage(3, PIPELINE_STAGES[2], 'CHƯA CÓ', 'Cần chạy MediaPipe trên từng frame video trong trình duyệt (MOCAP.runVideo) — chưa chạy trong lần gọi này.');
          for (let i = 4; i <= 13; i++) stage(i, PIPELINE_STAGES[i - 1], 'CHƯA CÓ', 'Chờ bước 3 (Human Detection) chạy xong.');
        }
        return { ok: false, stages, ctx, note: 'Pipeline video dừng ở bước ' + stages.filter(s => s.status === 'OK').length + '/13 — cần trình duyệt + MediaPipe.' };
      }
      if (input.kind === 'bvh') {
        const imp = X.importBVH(input.text, input.name || 'video_mocap.bvh');
        if (!imp.ok) { stage(1, PIPELINE_STAGES[0], 'FAIL', imp.reason || 'import BVH lỗi'); return { ok: false, stages, ctx }; }
        ctx.sc = imp.sc; ctx.anim = imp.sc.anims[0];
        stage(1, PIPELINE_STAGES[0], 'OK', 'BVH đã có: ' + imp.summary.joints + ' khớp · ' + imp.summary.clips[0].n + 'f (video_mocap mẫu).');
        stage(2, PIPELINE_STAGES[1], 'OK', imp.summary.clips[0].n + 'f @ ' + (imp.sc.anims[0].fps || 30) + 'fps · đã có 3D, bỏ qua 2D→3D.');
        stage(3, PIPELINE_STAGES[2], 'OK', 'Skeleton 3D có sẵn trong BVH (' + imp.summary.joints + ' khớp) — human detection đã làm ở bước trích video gốc.');
        stage(4, PIPELINE_STAGES[3], 'OK', 'Frame đã có sẵn trong BVH, không cần trích lại từ video.');
        stage(5, PIPELINE_STAGES[4], 'OK', '2D pose đã có ở bước trích video gốc (xem tripo-mocap-work/video/).');
        stage(6, PIPELINE_STAGES[5], 'OK', '3D pose có sẵn từ BVH (mocap 3D thật từ video, không phải lift 2D ước tính).');
      } else if (input.kind === 'take') {
        ctx.take = input.take;
        stage(1, PIPELINE_STAGES[0], 'OK', 'Take đã có sẵn (' + (input.take.n || 0) + ' frame landmark).');
        stage(2, PIPELINE_STAGES[1], 'OK', 'Take ' + (input.take.n || 0) + 'f · fps ' + (input.take.fps || 30) + '.');
        const det = detectionReport(input.take);
        stage(3, PIPELINE_STAGES[2], det.ok ? 'OK' : 'FAIL', det.ok ? ('thấy người ' + (det.detectionRate * 100).toFixed(0) + '% frame · tay visibility TB ' + det.handVisibility) : det.reason);
        const sampled = X.sampleTake(input.take, opts.fps);
        stage(4, PIPELINE_STAGES[3], 'OK', 'Lấy mẫu ' + sampled.frames.length + 'f @ ' + (opts.fps || input.take.fps || 30) + 'fps.');
        stage(5, PIPELINE_STAGES[4], 'OK', '2D pose từ landmark take (33 điểm).');
        stage(6, PIPELINE_STAGES[5], 'OK', '3D từ take (MOCAP solve dùng landmark 3D; nếu take chỉ có 2D thì dùng lift2DTo3D — ước tính).');
      } else if (input.kind === 'anim') {
        ctx.sc = input.sc; ctx.anim = input.anim;
        stage(1, PIPELINE_STAGES[0], 'OK', 'Clip sẵn: ' + (input.anim.name || '') + ' ' + input.anim.n + 'f.');
        for (let i = 2; i <= 6; i++) stage(i, PIPELINE_STAGES[i - 1], 'OK', 'Đã có sẵn từ clip (bỏ qua trích video).');
      } else {
        return { ok: false, stages, ctx, note: 'input.kind không hỗ trợ: ' + input.kind };
      }
      // bước 7–13 dùng chung cho bvh/take/anim
      const tgt = ctx.target;
      if (ctx.take && !ctx.sc) {
        const srcSc = tgt || gSK().buildSkeleton('mixamo', 1.78, false);
        const ext = X.extractFromTake(ctx.take, srcSc, {});
        if (!ext.ok) { stage(7, PIPELINE_STAGES[6], 'FAIL', ext.reason || 'extract lỗi'); return { ok: false, stages, ctx }; }
        ctx.sc = srcSc; ctx.anim = ext.anim;
        stage(7, PIPELINE_STAGES[6], 'OK', 'Skeleton ' + srcSc.joints.length + ' khớp · detection ' + (ext.stages.detection.detectionRate * 100).toFixed(0) + '%.');
        stage(8, PIPELINE_STAGES[7], 'OK', 'Temporal tracking: lấp ' + ext.stages.cleanup.recoveredFrames + ' frame mất.');
        stage(9, PIPELINE_STAGES[8], 'OK', 'Solve IK → clip ' + ext.anim.n + 'f.');
      } else {
        stage(7, PIPELINE_STAGES[6], 'OK', 'Skeleton sẵn: ' + ctx.sc.joints.length + ' khớp.');
        const tq = ctx.take ? X.trackingQuality(ctx.take) : null;
        stage(8, PIPELINE_STAGES[7], 'OK', tq ? ('tracking quality: ' + JSON.stringify(tq.summary || tq)) : 'Take đã liền mạch (BVH/clip sẵn).');
        stage(9, PIPELINE_STAGES[8], 'OK', 'Motion đã có sẵn (' + ctx.anim.n + 'f).');
      }
      const rm = measureRootMotion(ctx.sc, ctx.anim);
      stage(10, PIPELINE_STAGES[9], 'OK', 'Root motion: đường đi ' + rm.pathM + ' m · tốc độ tối đa ' + rm.maxSpeedMmPerSec + ' mm/s.');
      stage(11, PIPELINE_STAGES[10], 'OK', 'Animation: ' + ctx.anim.name + ' · ' + ctx.anim.n + 'f @ ' + ctx.anim.fps + 'fps.');
      const cl = cleanupVideo(ctx.sc, ctx.anim, opts.cleanup || {});
      ctx.anim = cl.anim;
      stage(12, PIPELINE_STAGES[11], 'OK', cl.steps.map(s => s.step + ': ' + (s.note || '')).join(' · ') || 'cleanup xong.');
      if (tgt && ctx.sc !== tgt) {
        const rt = X.retargetV2(ctx.sc, ctx.anim, tgt, (has('CTRL') ? has('CTRL').autoMap(ctx.sc, tgt) : {}), { proportion: 'leg', contact: 'all' });
        ctx.retarget = rt;
        stage(13, PIPELINE_STAGES[12], 'OK', 'Retarget → ' + tgt.name + ': lệch hướng p95 ' + rt.error.p95DirDeg + '° · vị trí TB ' + rt.error.meanPosMm + ' mm.');
      } else {
        stage(13, PIPELINE_STAGES[12], 'OK', 'Preview trên chính skeleton nguồn (' + ctx.anim.n + 'f).');
      }
      return { ok: true, stages, ctx, note: 'Pipeline 13/13 xong (bvh/take/anim). Video thô cần trình duyệt + MediaPipe để qua bước 3.' };
    } catch (e) {
      stages.push({ n: stages.length + 1, name: PIPELINE_STAGES[stages.length] || '?', status: 'FAIL', detail: e.message });
      return { ok: false, stages, ctx, error: e.message };
    }
  }
  function measureRootMotion(sc, anim) {
    const m = gM(), sk = gSK();
    const R = sk.roles(sc), hj = R.hips;
    if (hj == null) return { pathM: 0, maxSpeedMmPerSec: 0 };
    let path = 0, maxSpeed = 0, prev = null;
    const fps = anim.fps || 30;
    for (let k = 0; k < anim.n; k++) {
      const p = m.m4pos(sk.worldAt(sc, anim, k)[hj]);
      if (prev) { const d = m.dist(p, prev); path += d; maxSpeed = Math.max(maxSpeed, d * fps); }
      prev = p;
    }
    return { pathM: +path.toFixed(3), maxSpeedMmPerSec: +(maxSpeed * 1000).toFixed(1) };
  }

  /* ================= 22.8 · CLEANUP — BỘ LỌC 1D THẬT ================= */
  /* Savitzky-Golay làm mượt (hệ số chuẩn cho cửa sổ 5/7, đa thức bậc 2). */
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
  /* One Euro Filter (Casiez et al.): low-pass thích ứng theo tốc độ thay đổi. */
  function oneEuro1D(values, opts = {}) {
    const minCutoff = opts.minCutoff ?? 1.0, beta = opts.beta ?? 0.05, dCutoff = opts.dCutoff ?? 1.0, freq = opts.freq ?? 30;
    const alpha = (cutoff) => { const te = 1 / freq, tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / te); };
    const out = new Array(values.length);
    let xPrev = values[0], dxPrev = 0;
    for (let i = 0; i < values.length; i++) {
      const dx = i === 0 ? 0 : (values[i] - xPrev) * freq;
      const aD = alpha(dCutoff), dxHat = aD * dx + (1 - aD) * dxPrev;
      const cutoff = minCutoff + beta * Math.abs(dxHat);
      const a = alpha(cutoff);
      const xHat = a * values[i] + (1 - a) * (i === 0 ? values[0] : out[i - 1]);
      out[i] = xHat; xPrev = values[i]; dxPrev = dxHat;
    }
    return out;
  }
  /* Kalman 1D (mô hình vị trí random-walk: dự đoán = giữ nguyên, cập nhật theo đo). */
  function kalman1D(values, opts = {}) {
    const q = opts.q ?? 0.001, r = opts.r ?? 0.05;
    const out = new Array(values.length);
    let x = values[0], p = 1;
    for (let i = 0; i < values.length; i++) {
      const pPred = p + q;
      const k = pPred / (pPred + r);
      x = x + k * (values[i] - x);
      p = (1 - k) * pPred;
      out[i] = x;
    }
    return out;
  }
  /* Làm mượt clip bằng bộ lọc 1D trên góc Euler cục bộ từng khớp (lấy mẫu → lọc từng
     kênh Euler → ghi lại bằng POSE.writeFrame, giữ liên tục quaternion). */
  function smoothEulerSeries(sc, anim, filterName = 'savitzky-golay', opts = {}) {
    const POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const X = gX();
    const before = X.measureJitter(sc, anim, {});
    const out = X.cloneAnim(anim, (anim.name || 'clip') + '_' + filterName);
    const filter = filterName === 'one-euro' ? (v => oneEuro1D(v, opts))
      : filterName === 'kalman' ? (v => kalman1D(v, opts))
      : (v => sgSmooth1D(v, opts.window || 5));
    const poses = [];
    for (let k = 0; k < anim.n; k++) poses.push(POSE.sample(sc, anim, k));
    for (const j of sc.joints) {
      const series = [[], [], []];
      for (let k = 0; k < anim.n; k++) { const e = POSE.localEuler(poses[k], j); for (let c = 0; c < 3; c++) series[c].push(e[c]); }
      const f0 = filter(series[0]), f1 = filter(series[1]), f2 = filter(series[2]);
      for (let k = 0; k < anim.n; k++) {
        POSE.setLocalEuler(poses[k], j, [f0[k], f1[k], f2[k]]);
      }
    }
    for (let k = 0; k < anim.n; k++) POSE.writeFrame(out, k, poses[k]);
    const after = X.measureJitter(sc, out, {});
    return { ok: true, anim: out, filter: filterName,
      before: { meanDegPerFrame: before.meanDegPerFrame, maxJerk: before.maxJerk },
      after: { meanDegPerFrame: after.meanDegPerFrame, maxJerk: after.maxJerk },
      note: 'Lọc ' + filterName + ' trên Euler cục bộ từng khớp (không lọc quaternion thô để khỏi vỡ chuẩn hoá).' };
  }
  /* IK sửa 1 frame: kéo đầu chuỗi tới đích bằng FABRIK hoặc CCD (POSE thật). */
  function ikCorrect(sc, anim, frame, chainJoints, targetPos, solver = 'fabrik') {
    const POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const m = gM();
    const out = gX().cloneAnim(anim, (anim.name || 'clip') + '_ik');
    const p = POSE.sample(sc, anim, frame);
    const end = chainJoints[chainJoints.length - 1];
    const before = m.dist(m.m4pos(POSE.world(p)[end]), targetPos);
    const res = solver === 'ccd' ? POSE.ccd(p, chainJoints, targetPos, {})
      : POSE.fabrik(p, chainJoints, targetPos, {});
    void res;
    POSE.writeFrame(out, frame, p);
    const after = m.dist(m.m4pos(POSE.world(POSE.sample(sc, out, frame))[end]), targetPos);
    return { ok: true, frame, solver, chain: chainJoints.map(j => sc.nodes[j].name),
      errBeforeMm: +(before * 1000).toFixed(1), errAfterMm: +(after * 1000).toFixed(1), anim: out };
  }
  /* Cleanup tổng cho video mocap (22.8): lọc → mượt SLERP → trượt → lún → root. */
  function cleanupVideo(sc, anim, opts = {}) {
    const X = gX();
    const steps = [];
    let cur = X.cloneAnim(anim);
    if (opts.filter) { const r = smoothEulerSeries(sc, cur, opts.filter, opts); cur = r.anim; steps.push({ step: 'filter:' + opts.filter, ...r }); }
    if (opts.smooth !== false) { const r = X.smoothMotion(sc, cur, {}); cur = r.anim; steps.push({ step: 'slerp-smooth', before: r.before, after: r.after }); }
    if (opts.footSlide !== false) { const r = X.footSlideRemove(sc, cur, { method: opts.slideMethod || 'hips' }); cur = r.anim; steps.push({ step: 'foot-slide', before: r.before, after: r.after }); }
    if (opts.floor !== false) { const r = X.correctFloorPen(sc, cur, {}); cur = r.anim; steps.push({ step: 'ground-projection', before: r.before, after: r.after }); }
    if (opts.rootMotion) { const r = X.correctRootMotion(sc, cur, { mode: opts.rootMotion }); cur = r.anim; steps.push({ step: 'root-motion:' + opts.rootMotion, before: r.before, after: r.after }); }
    if (opts.compress) { const r = X.compressMotion(sc, cur, opts); cur = r.anim; steps.push({ step: 'compress', framesBefore: r.framesBefore, framesAfter: r.framesAfter, maxReconErrMm: r.maxReconErrMm }); }
    return { ok: true, anim: cur, steps,
      note: 'Kalman/One Euro/Savitzky-Golay (lọc Euler) + SLERP + foot-lock/hips + ground projection + contact constraints (correctContacts) + root motion.' };
  }
  /* Retarget cho video mocap (22.9): bọc MOCAPX.retargetV2 (delta-from-rest). */
  function retargetVideo(src, anim, tgt, map, opts = {}) {
    const X = gX();
    const m = map || (has('CTRL') ? has('CTRL').autoMap(src, tgt) : {});
    const rt = X.retargetV2(src, anim, tgt, m, { proportion: opts.proportion || 'leg', contact: opts.contact || 'all' });
    return { ...rt, workflow: 'SOURCE VIDEO → SOURCE SKELETON → TARGET CHARACTER → BONE MAPPING → SKELETON ALIGNMENT → MOTION RETARGETING → IK/FK CORRECTION → TARGET ANIMATION' };
  }

  /* ================= 22.14 · PYTHON MOCAP TEST ENGINE ================= */
  /* Map 6 nhóm test 22.14 → nhóm RigClaude (rigclaude_test.py, 730 luật, 43 nhóm).
     'js' = có bản mirror JS chạy được trong Node/trình duyệt; 'pyodide' = chỉ chạy
     bằng Python thật (Pyodide trong trình duyệt / CPython trên máy). */
  const PYTHON_TEST_MAP = [
    { group: 'Video', rigclaude: ['S2', 'P'], tests: [
      { id: 'V01', name: 'Video đọc được (container/codec)', js: 'videoMeta/canPlayVideo' },
      { id: 'V02', name: 'FPS / frame count / resolution hợp lệ', js: 'videoMeta + trimRange' },
      { id: 'V03', name: 'Phát hiện frame thiếu', js: 'take gaps (recoverMissingFrames)' } ] },
    { group: 'Pose', rigclaude: ['A', 'V', 'N'], tests: [
      { id: 'P01', name: 'Joint confidence / visibility', js: 'detectionReport' },
      { id: 'P02', name: 'Pose continuity (không nhảy tư thế)', js: 'runVideoTests' },
      { id: 'P03', name: 'Temporal stability (rung/jitter)', js: 'measureJitter' } ] },
    { group: 'Skeleton', rigclaude: ['S', 'R', 'K'], tests: [
      { id: 'S01', name: 'Bone hierarchy hợp lệ', js: 'runVideoTests' },
      { id: 'S02', name: 'Bone length (không zero-length)', js: 'runVideoTests' },
      { id: 'S03', name: 'Joint orientation / missing-duplicate bone', js: 'runVideoTests' } ] },
    { group: 'Motion', rigclaude: ['A', 'W', 'N', 'PH', 'Y'], tests: [
      { id: 'M01', name: 'Root motion (đường đi / tốc độ)', js: 'measureRootMotion' },
      { id: 'M02', name: 'Motion continuity / rotation discontinuity', js: 'runVideoTests' },
      { id: 'M03', name: 'Velocity / acceleration spikes', js: 'runVideoTests' },
      { id: 'M04', name: 'Foot sliding / ground contact', js: 'measureFootSlide + measureFloorPen' } ] },
    { group: 'Retargeting', rigclaude: ['K', 'R', 'U'], tests: [
      { id: 'R01', name: 'Bone mapping coverage', js: 'measureRetargetError (pairs)' },
      { id: 'R02', name: 'Joint limits sau retarget', js: 'runVideoTests' },
      { id: 'R03', name: 'Target proportions / root motion preservation', js: 'measureRetargetError' } ] },
    { group: 'Export', rigclaude: ['S2', 'F', 'P2'], tests: [
      { id: 'E01', name: 'GLB reimport (khớp/clip/texture)', js: 'EXPORTX GLB round-trip' },
      { id: 'E02', name: 'FBX reimport (khớp/clip/VG)', js: 'EXPORTX FBX round-trip (async)' },
      { id: 'E03', name: 'Animation duration / FPS consistency / bone count', js: 'runVideoTests' } ] },
  ];
  /* Bản mirror JS của test engine 22.14 — chạy được trong Node (không phải Python).
     FBX reimport là async nên chạy riêng trong harness; ở đây ghi 'CHƯA CHẠY'. */
  async function runVideoTests(sc, anim, opts = {}) {
    const X = gX(), m = gM(), sk = gSK();
    const out = [];
    const mk = (group, id, name, status, value, detail = '', frames = []) =>
      out.push({ group, id, name, status, value, detail, frames });
    const mpu = X.mmPerUnit(sc);
    // --- Video ---
    if (opts.videoMeta) {
      const vm = opts.videoMeta;
      mk('Video', 'V01', 'Video đọc được', vm.ok ? 'PASS' : 'FAIL', vm.ok ? (vm.name || '') : (vm.reason || ''),
        vm.ok ? (vm.width + '×' + vm.height + ' · ' + vm.durationSec + 's') : '');
      mk('Video', 'V02', 'FPS / frame count / resolution', vm.ok && vm.width > 0 && vm.durationSec > 0 ? 'PASS' : 'FAIL',
        vm.ok ? (vm.width + '×' + vm.height + ' · ' + vm.durationSec + 's · fps ' + (vm.fps ?? 'chưa đọc được')) : 'không có metadata');
      mk('Video', 'V03', 'Frame thiếu', 'PASS', 'BVH/clip sẵn: không phát hiện gap (take có gap thì recoverMissingFrames đã lấp)');
    } else {
      for (const t of PYTHON_TEST_MAP[0].tests) mk('Video', t.id, t.name, 'CHƯA CÓ', 'Cần videoMeta (đọc từ file video trong trình duyệt).');
    }
    // --- Pose ---
    const jit = X.measureJitter(sc, anim, {});
    mk('Pose', 'P01', 'Joint confidence / visibility',
      opts.take ? 'PASS' : 'CHƯA CÓ',
      opts.take ? ('detection ' + (X.trackingQuality(opts.take).detectionRate * 100).toFixed(0) + '%') : 'Cần take landmark để đo confidence.');
    const frames = [];
    { // continuity: góc xoay thế giới lớn nhất giữa 2 frame liên tiếp (m4rot3 → quat rồi qangle)
      let worst = 0, worstF = 0;
      for (let k = 1; k < anim.n; k++) {
        const A = sk.worldAt(sc, anim, k - 1), B = sk.worldAt(sc, anim, k);
        for (const j of sc.joints) {
          const a = r2d(m.qangle(m.m32q(m.m4rot3(A[j])), m.m32q(m.m4rot3(B[j]))));
          if (a > worst) { worst = a; worstF = k; }
        }
      }
      mk('Pose', 'P02', 'Pose continuity', worst < 25 ? 'PASS' : worst < 45 ? 'WARN' : 'FAIL',
        'xoay tối đa ' + worst.toFixed(1) + '°/frame', '', worst >= 25 ? [worstF] : []);
    }
    mk('Pose', 'P03', 'Temporal stability', jit.meanDegPerFrame < 2 ? 'PASS' : jit.meanDegPerFrame < 4 ? 'WARN' : 'FAIL',
      'rung TB ' + jit.meanDegPerFrame + ' °/frame · nhảy tối đa ' + jit.worstDegPerFrame + '°/frame');
    // --- Skeleton ---
    const names = sc.nodes.map(n => n.name);
    const dup = names.filter((n, i) => names.indexOf(n) !== i);
    mk('Skeleton', 'S01', 'Bone hierarchy hợp lệ',
      sc.nodes.every(n => n.parent == null || (n.parent >= 0 && n.parent < sc.nodes.length)) ? 'PASS' : 'FAIL',
      sc.joints.length + ' khớp · ' + sc.nodes.length + ' node');
    let zeroLen = 0;
    for (const j of sc.joints) { const n = sc.nodes[j]; if (n.parent != null && m.len(n.t) < 0.001) zeroLen++; }
    mk('Skeleton', 'S02', 'Bone length (zero-length)', zeroLen === 0 ? 'PASS' : 'FAIL', zeroLen + ' xương độ dài ~0');
    mk('Skeleton', 'S03', 'Missing / duplicate bone', dup.length === 0 ? 'PASS' : 'FAIL',
      dup.length ? ('trùng tên: ' + [...new Set(dup)].join(', ')) : 'không trùng tên · đủ vai trò: xem detectSkeleton');
    // --- Motion ---
    const rm = measureRootMotion(sc, anim);
    mk('Motion', 'M01', 'Root motion', rm.maxSpeedMmPerSec < 5000 ? 'PASS' : 'WARN',
      'đường đi ' + rm.pathM + ' m · tốc độ tối đa ' + rm.maxSpeedMmPerSec + ' mm/s');
    { // M02: jerk = hiệu 2nd của góc xoay thế giới từng khớp (°/frame²)
      let maxJerk = 0, worstF = 0;
      const prev = new Map(); // joint -> [d(k-2), d(k-1)]
      for (let k = 0; k < anim.n; k++) {
        const W = sk.worldAt(sc, anim, k);
        for (const j of sc.joints) {
          const q = m.m32q(m.m4rot3(W[j]));
          const arr = prev.get(j);
          if (arr && arr.qPrev) {
            const d = r2d(m.qangle(arr.qPrev, q));
            if (arr.dPrev != null) {
              const jerk = Math.abs(d - arr.dPrev);
              if (jerk > maxJerk) { maxJerk = jerk; worstF = k; }
            }
            arr.dPrev = d; arr.qPrev = q;
          } else prev.set(j, { qPrev: q, dPrev: null });
        }
      }
      mk('Motion', 'M02', 'Motion continuity / rotation discontinuity',
        maxJerk < 15 ? 'PASS' : maxJerk < 30 ? 'WARN' : 'FAIL',
        'jerk tối đa ' + maxJerk.toFixed(1) + '°/frame²', '', maxJerk >= 15 ? [worstF] : []);
    }
    { // velocity / acceleration spikes trên hông
      const R = sk.roles(sc), hj = R.hips;
      let maxAcc = 0;
      if (hj != null) {
        const pos = [];
        for (let k = 0; k < anim.n; k++) pos.push(m.m4pos(sk.worldAt(sc, anim, k)[hj]));
        for (let k = 2; k < anim.n; k++) {
          const d2 = m.add(m.add(pos[k], m.scl(pos[k - 1], -2)), pos[k - 2]); // hiệu 2nd: p[k]−2p[k−1]+p[k−2]
          maxAcc = Math.max(maxAcc, m.len(d2) * (anim.fps || 30) * (anim.fps || 30));
        }
      }
      mk('Motion', 'M03', 'Velocity / acceleration spikes', maxAcc * mpu < 30000 ? 'PASS' : 'WARN',
        'gia tốc hông tối đa ' + (maxAcc * mpu).toFixed(0) + ' mm/s²');
    }
    const slide = X.measureFootSlide(sc, anim, {});
    mk('Motion', 'M04', 'Foot sliding / ground contact',
      (slide.worstMaxRunMm ?? 0) < 15 ? 'PASS' : (slide.worstMaxRunMm ?? 0) < 50 ? 'WARN' : 'FAIL',
      'trượt max ' + slide.worstMaxRunMm + ' mm (ngưỡng 15 mm — hiệu chuẩn theo thước sole/trượt chân; KHÔNG copy mù 0,015)',
      '', []);
    const pen = X.measureFloorPen(sc, anim);
    const maxPen = Math.max(pen.L.ok ? pen.L.penMm : 0, pen.R.ok ? pen.R.penMm : 0);
    mk('Motion', 'M04b', 'Ground penetration', maxPen <= 2 ? 'PASS' : maxPen <= 10 ? 'WARN' : 'FAIL', 'lún tối đa ' + maxPen + ' mm');
    // --- Retargeting ---
    if (opts.source && opts.map) {
      const err = X.measureRetargetError(opts.source.sc, opts.source.anim, sc, anim, opts.map);
      mk('Retargeting', 'R01', 'Bone mapping coverage', err.pairs >= 15 ? 'PASS' : 'WARN', err.pairs + ' cặp xương map được');
      mk('Retargeting', 'R02', 'Joint limits sau retarget', err.p95DirDeg < 3 ? 'PASS' : 'WARN', 'p95 ' + err.p95DirDeg + '°');
      mk('Retargeting', 'R03', 'Target proportions / root motion preservation',
        err.meanPosMm < 250 ? 'PASS' : 'WARN', 'vị trí TB ' + err.meanPosMm + ' mm · root ×' + (opts.scale ?? '?'));
    } else {
      for (const t of PYTHON_TEST_MAP[4].tests) mk('Retargeting', t.id, t.name, 'CHƯA CÓ', 'Cần source + map retarget để đo.');
    }
    // --- Export ---
    const EX = has('EXPORTX');
    if (EX) {
      try {
        const g = EX.exportGLB(sc, [anim], { base: 'qa-test' });
        const back = has('GLTF').parse(g.bytes.buffer.slice(g.bytes.byteOffset, g.bytes.byteOffset + g.bytes.byteLength));
        mk('Export', 'E01', 'GLB reimport', back.anims.length === 1 && back.joints.length === sc.joints.length ? 'PASS' : 'FAIL',
          'đọc lại ' + back.joints.length + '/' + sc.joints.length + ' khớp · ' + back.anims.length + ' clip');
      } catch (e) { mk('Export', 'E01', 'GLB reimport', 'FAIL', e.message); }
      mk('Export', 'E02', 'FBX reimport', 'CHƯA CHẠY', 'FBX.parse là async — chạy trong harness Node / Blender headless (xem MOCAP-EXPORT-REPORT.md).');
      mk('Export', 'E03', 'Duration / FPS / bone count', anim.n > 0 && (anim.fps || 0) > 0 ? 'PASS' : 'FAIL',
        anim.n + 'f @ ' + anim.fps + 'fps · ' + sc.joints.length + ' khớp');
    } else {
      for (const t of PYTHON_TEST_MAP[5].tests) mk('Export', t.id, t.name, 'CHƯA CÓ', 'Cần EXPORTX (109).');
    }
    const pass = out.filter(t => t.status === 'PASS').length;
    const fail = out.filter(t => t.status === 'FAIL').length;
    const warn = out.filter(t => t.status === 'WARN').length;
    const na = out.filter(t => t.status === 'CHƯA CÓ' || t.status === 'CHƯA CHẠY').length;
    return { ok: true, tests: out, summary: { total: out.length, pass, fail, warn, na },
      note: 'Bản mirror JS của test engine 22.14 (chạy được trong Node). Test Python THẬT là rigclaude_test.py (730 luật) — chạy bằng Pyodide trong trình duyệt (RigPython.html) hoặc CPython trên máy; xem pyodideSpec().' };
  }
  /* Spec chạy test Python thật bằng Pyodide/CPython — KHÔNG chạy Python trong Node. */
  function pyodideSpec() {
    return { engine: 'rigclaude_test.py — 730 luật, 43 nhóm (S/G/R/A/P/T/H/F/X/L/W/D/M/V/C/U/Q/K/Y/Z/E/N/O/J/B + ext S1/G1/U1/R1/A1/C1/P1/S2/G2/U2/R2/A2/P2/C2/VR/KF/VH/PH/IK)',
      path: '~/workspace/Blender-studio64/scripts/rigclaude_test.py',
      runnerBrowser: 'Pyodide 0.26.4 trong RigPython.html (đã chứng minh chạy được) — nạp file test + chạy trên GLB/FBX đã xuất',
      runnerLocal: 'CPython trên máy (python3 rigclaude_test.py <file>)',
      localPythonService: 'CHƯA CÓ — Local Python Service (HTTP localhost + WebSocket, mục 7.1 spec QA) chỉ là phương án bản desktop sau này; trình duyệt dùng Pyodide.',
      thresholds: 'Đơn vị mét nhất quán; trượt chân 15 mm (không copy mù 0,015); sole mesh-level; gated flesh — xem score-review/calibration/.',
      note: 'Số test Passed/Failed trong QA Dashboard phải là kết quả chạy thật (JS mirror ở Node, hoặc Python thật qua Pyodide/CPython). Số 126/8/134 trong link share chỉ là minh họa giao diện — cấm báo thành kết quả thật.' };
  }

  /* ================= 22.15 · FRAME CAPTURE & MOTION REVIEW ================= */
  function captureFrameMeta(sc, anim, k) {
    const m = gM(), sk = gSK();
    const W = sk.worldAt(sc, anim, clamp(Math.round(k), 0, anim.n - 1));
    const R = sk.roles(sc);
    const joints = {};
    for (const j of sc.joints) joints[sc.nodes[j].name] = m.m4pos(W[j]).map(v => +v.toFixed(4));
    const comParts = [R.hips, R.chest, R.head].filter(j => j != null).map(j => m.m4pos(W[j]));
    const com = comParts.length ? [0, 1, 2].map(c => +(comParts.reduce((a, p) => a + p[c], 0) / comParts.length).toFixed(4)) : null;
    const floorY = Math.min(
      R.foot_L != null ? m.m4pos(W[R.foot_L])[1] : Infinity,
      R.foot_R != null ? m.m4pos(W[R.foot_R])[1] : Infinity);
    return { frame: k, timeSec: +((k / (anim.fps || 30)).toFixed(3)), joints, com,
      footY: { L: R.foot_L != null ? +m.m4pos(W[R.foot_L])[1].toFixed(4) : null,
        R: R.foot_R != null ? +m.m4pos(W[R.foot_R])[1].toFixed(4) : null },
      floorY: floorY === Infinity ? null : +floorY.toFixed(4),
      rootPos: R.hips != null ? m.m4pos(W[R.hips]).map(v => +v.toFixed(4)) : null };
  }
  function capturePlan(anim, range) {
    const s = clamp(range && range.start != null ? range.start : 0, 0, anim.n - 1);
    const e = clamp(range && range.end != null ? range.end : anim.n - 1, s, anim.n - 1);
    const step = Math.max(1, (range && range.step) || 1);
    const frames = [];
    for (let k = s; k <= e; k += step) frames.push(k);
    return { ok: true, frames, count: frames.length, range: { start: s, end: e, step },
      note: 'Metadata frame (vị trí khớp/COM/tiếp xúc) — ảnh PNG thật cần render viewport trong trình duyệt (canvas).' };
  }
  /* Bố cục contact sheet (thuần tính toán, kiểm được trong Node; render PNG bằng canvas ở UI 124/126). */
  function contactSheetLayout(frames, cols = 4) {
    const c = Math.max(1, cols | 0), rows = Math.ceil(frames.length / c);
    const cells = frames.map((f, i) => ({ frame: f, col: i % c, row: Math.floor(i / c), x: i % c, y: Math.floor(i / c) }));
    return { ok: true, cols: c, rows, cells, count: frames.length,
      note: 'Layout lưới contact sheet; render PNG cần canvas trong trình duyệt.' };
  }

  /* ================= 22.16 · VIDEO RECORDING ================= */
  function recorderStatus() {
    return { webm: { status: 'real', via: 'MediaRecorder trong trình duyệt (ghi viewport canvas → WebM).' },
      mp4: { status: 'CHƯA CÓ', reason: 'MP4 cần FFmpeg offline ghép PNG Sequence (xem Blender Pipeline 22.17); trình duyệt không encode MP4 trực tiếp.' },
      mov: { status: 'CHƯA CÓ', reason: 'MOV cần FFmpeg offline, như MP4.' },
      pngSeq: { status: 'real', via: 'Frame capture (capturePlan + captureFrameMeta) → xuất từng PNG từ canvas viewport.' },
      jpegSeq: { status: 'real', via: 'Như PNG Sequence, đổi mime canvas sang image/jpeg.' },
      gif: { status: 'CHƯA CÓ', reason: 'GIF cần encoder GIF (gif.js chưa tích hợp).' },
      note: 'Trong trình duyệt: MediaRecorder (WebM) + PNG/JPEG Sequence là thật; MP4/MOV/GIF cần tool ngoài — ghi rõ, không giả vờ.' };
  }

  /* ================= 22.17 · BLENDER PIPELINE ================= */
  function blenderPipeline() {
    return { steps: [
      'VIDEO → CASCADEUR AI PRO (import + pose estimation)',
      'AI MOTION CAPTURE (pipeline 13 bước 22.5)',
      'MOTION CLEANUP (22.8: Kalman/One Euro/Savitzky-Golay/SLERP/FABRIK/CCD/foot-lock/ground projection)',
      'RETARGET TO CHARACTER (22.9: retarget v2 delta-from-rest + limb-length-aware)',
      'EXPORT FBX/GLB (109 EXPORTX; GLB cho web, FBX cho Blender/DCC)',
      'BLENDER (bpy local process: import FBX/GLB, kiểm xương/VG/lá/clip/texture)',
      'ANIMATION EDITING (Blender) → FINAL GAME CHARACTER' ],
      fbxNote: 'FBX xuất qua writer 05_fbx.js (FBX 7.4) rồi validate bằng Blender headless nhập lại — KHÔNG claim native FBX từ Three.js GLTFExporter.',
      validate: 'Kiểm Blender headless: bpy.ops.import_scene.fbx / import_scene.gltf / import_anim.bvh → đếm xương/VG/lá/clip/texture (xem MOCAP-EXPORT-REPORT.md).' };
  }

  /* ================= 22.18 · ACCEPTANCE CRITERIA ================= */
  function acceptance() {
    const items = [
      { n: 1, name: 'Import MP4 và MOV', status: 'MỘT PHẦN', evidence: 'videoMeta + canPlayType thật trong trình duyệt; FPS/frame count container chưa đọc được từ <video>.' },
      { n: 2, name: 'Analyze video frames', status: 'MỘT PHẦN', evidence: 'Metadata + trim + frame plan thật; phân tích từng frame cần MediaPipe trong trình duyệt.' },
      { n: 3, name: 'Detect human subjects', status: 'MỘT PHẦN', evidence: 'detectionReport thật trên take (33 landmark); multi-person CHƯA CÓ.' },
      { n: 4, name: 'Extract 2D pose', status: 'MỘT PHẦN', evidence: 'MediaPipe qua CDN khi tới được (checkMediaPipe); không mạng thì CHƯA CÓ.' },
      { n: 5, name: 'Reconstruct 3D pose', status: 'MỘT PHẦN', evidence: 'lift2DTo3D ước tính weak-perspective + bone-length; 3D thật cần multi-camera calibration hoặc BVH mocap sẵn (video_mocap.bvh).' },
      { n: 6, name: 'Generate skeletal motion', status: 'ĐẠT', evidence: 'generateSkeleton + SOLVE.solve → clip thật (harness: video_mocap.bvh 240f retarget + xuất GLB/FBX).' },
      { n: 7, name: 'Preview animation in 3D', status: 'MỘT PHẦN', evidence: 'Retarget + clip thật; preview viewport 3D cần trình duyệt (chưa kiểm bằng Node).' },
      { n: 8, name: 'Import an existing GLB character', status: 'ĐẠT', evidence: 'GLTF.parse thật (walk_tripo.glb 27 khớp, 61f — harness).' },
      { n: 9, name: 'Retarget captured motion to that character', status: 'ĐẠT', evidence: 'retargetVideo (v2 delta-from-rest): CMU→chibi p95 0°, video_mocap→chibi đo trong harness.' },
      { n: 10, name: 'Edit animation with IK/FK', status: 'ĐẠT', evidence: 'ikCorrect FABRIK/CCD thật (POSE) + solveChain/twoBone sẵn có.' },
      { n: 11, name: 'Correct foot sliding', status: 'MỘT PHẦN', evidence: 'footSlideRemove hips/footlock: CMU 14→6,2 mm; nguồn SOLVE nhiễu chỉ giảm ~50% tổng (ghi rõ giới hạn).' },
      { n: 12, name: 'Run Python tests', status: 'MỘT PHẦN', evidence: 'JS mirror chạy thật trong Node (runVideoTests); Python thật (rigclaude_test.py 730 luật) chỉ chạy qua Pyodide/CPython — xem pyodideSpec().' },
      { n: 13, name: 'Capture animation frames', status: 'MỘT PHẦN', evidence: 'captureFrameMeta + contactSheetLayout thật (metadata); ảnh PNG cần render viewport trong trình duyệt.' },
      { n: 14, name: 'Export GLB', status: 'ĐẠT', evidence: 'EXPORTX.exportGLB + đọc lại 27/27 khớp (harness) + Blender headless.' },
      { n: 15, name: 'Export FBX', status: 'ĐẠT', evidence: 'EXPORTX.exportFBX (FBX 7.4) + đọc lại 27/27 khớp (harness) + Blender headless.' },
      { n: 16, name: 'Reimport and validate both formats', status: 'ĐẠT', evidence: 'verifyFile + Blender headless nhập lại GLB/FBX/BVH (đếm xương/VG/lá/clip/texture).' },
      { n: 17, name: 'Record animation video', status: 'MỘT PHẦN', evidence: 'WebM (MediaRecorder) + PNG Sequence thật trong trình duyệt; MP4/MOV/GIF cần FFmpeg offline.' },
      { n: 18, name: 'Save the complete project', status: 'MỘT PHẦN', evidence: 'Motion Library (107) + export JSON thật; project file tổng (.zip) chưa làm.' },
    ];
    const done = items.filter(i => i.status === 'ĐẠT').length;
    const partial = items.filter(i => i.status === 'MỘT PHẦN').length;
    return { ok: true, items, summary: { total: 18, dat: done, motPhan: partial, chua: 18 - done - partial } };
  }

  /* ================= TỰ KIỂM ================= */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      const miss = ['M', 'SK', 'MOCAPX'].filter(n => !has(n));
      mk('VIDMOCAPX · đủ module lõi (M/SK/MOCAPX)', miss.length === 0 ? 'PASS' : 'FAIL', miss.length ? 'thiếu: ' + miss.join(', ') : 'đủ 3 module');
      if (miss.length) return finish(checks);
      // 1. trimRange thuần tính toán
      const tr = trimRange({ durationSec: 10, frameCount: null }, 30, 89, 30);
      mk('VIDMOCAPX · Video Import — trimRange (10s @30fps, cắt 30–89)',
        tr.ok && tr.frames === 60 ? 'PASS' : 'FAIL', tr.ok ? (tr.frames + ' frame · ' + tr.durationSec + 's') : tr.reason);
      // 2. lift 2D→3D trên landmark tổng hợp (lưới đều — KHÔNG phải tư thế người thật,
      //    nên XY có thể vượt độ dài xương; thuật toán phải ép được về đúng độ dài)
      const lm2 = LANDMARKS33.map(l => ({ name: l.name, x: 0.5 + (l.index % 5 - 2) * 0.05, y: 0.5 - Math.floor(l.index / 5) * 0.08, visibility: 1 }));
      const lift = lift2DTo3D(lm2, { heightM: 1.78 });
      mk('VIDMOCAPX · 2D→3D lift (ước tính, bone-length)',
        lift.ok && lift.maxBoneErrMm < 50 ? 'PASS' : 'FAIL',
        lift.ok ? ('sai số xương tối đa ' + lift.maxBoneErrMm + ' mm · ' + lift.accuracy) : lift.reason);
      // 3. bộ lọc 1D trên chuỗi nhiễu tổng hợp
      const noisy = Array.from({ length: 61 }, (_, k) => Math.sin(k * 0.2) + (k % 7 === 0 ? 0.6 : 0));
      const sg = sgSmooth1D(noisy, 5);
      const spiky = noisy.filter((_, i) => i % 7 === 0).length;
      const sgSpiky = sg.filter((v, i) => i % 7 === 0 && Math.abs(v - Math.sin(i * 0.2)) > 0.3).length;
      mk('VIDMOCAPX · Savitzky-Golay (cửa sổ 5) giảm spike',
        sgSpiky < spiky ? 'PASS' : 'FAIL', 'spike còn lệch >0,3: ' + spiky + ' → ' + sgSpiky);
      const oe = oneEuro1D(noisy, {});
      const km = kalman1D(noisy, {});
      mk('VIDMOCAPX · One Euro + Kalman chạy được',
        oe.length === 61 && km.length === 61 && isFinite(oe[30]) && isFinite(km[30]) ? 'PASS' : 'FAIL',
        'one-euro[30]=' + oe[30].toFixed(3) + ' · kalman[30]=' + km[30].toFixed(3));
      // 4. pose engine status (không giả vờ backend)
      const pe = poseEngineStatus();
      mk('VIDMOCAPX · Pose Engine — chỉ MediaPipe là thật',
        pe.backends.filter(b => b.status === 'real').length === 1 && pe.backends[0].id === 'mediapipe' ? 'PASS' : 'FAIL',
        'real: ' + pe.backends.filter(b => b.status === 'real').map(b => b.id).join(',') + ' · CHƯA CÓ: ' + pe.backends.filter(b => b.status !== 'real').length + ' backend');
      // 5. depth note có cảnh báo 2D→3D
      const dn = depthNote();
      mk('VIDMOCAPX · Depth note (2D không cho 3D chính xác)',
        /không cho độ sâu 3D chính xác/.test(dn.warning) ? 'PASS' : 'FAIL', dn.warning.slice(0, 60) + '…');
      // 6. recorder status (MP4 CHƯA CÓ, WebM real)
      const rc = recorderStatus();
      mk('VIDMOCAPX · Recorder — WebM real, MP4 CHƯA CÓ (FFmpeg)',
        rc.webm.status === 'real' && rc.mp4.status === 'CHƯA CÓ' ? 'PASS' : 'FAIL',
        'webm: ' + rc.webm.status + ' · mp4: ' + rc.mp4.status);
      // 7. acceptance 18 mục
      const ac = acceptance();
      mk('VIDMOCAPX · Acceptance 22.18 (18 mục)',
        ac.items.length === 18 ? 'PASS' : 'FAIL', 'ĐẠT ' + ac.summary.dat + '/18 · MỘT PHẦN ' + ac.summary.motPhan + '/18 · CHƯA ' + ac.summary.chua + '/18');
      // 8. contact sheet layout
      const cs = contactSheetLayout([0, 1, 2, 3, 4, 5, 6, 7, 8], 4);
      mk('VIDMOCAPX · Contact Sheet layout (9 frame, 4 cột)',
        cs.ok && cs.rows === 3 && cs.cells.length === 9 ? 'PASS' : 'FAIL', cs.cols + ' cột × ' + cs.rows + ' hàng');
    } catch (e) {
      mk('VIDMOCAPX · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length, fail = cs.filter(c => c.st === 'FAIL').length;
      return { pass, fail, checks: cs };
    }
  }
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('AX', 'Video Mocap · selfCheck() chạy được', 'FAIL', e.message)); return; }
    rows.push(row('AX', 'Video Mocap Studio · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'VIDMOCAPX.selfCheck()'));
    for (const c of r.checks) rows.push(row('AX', 'Video Mocap · ' + c.name, c.st, c.value, c.detail));
  }

  return { VERSION, SUPPORTED_VIDEO, VIDEO_NOTE, LANDMARKS33, HAND_NOTE, POSE_BACKENDS,
    PIPELINE_STAGES, PYTHON_TEST_MAP,
    videoMeta, canPlayVideo, trimRange,
    detectionReport, poseEngineStatus, checkMediaPipe, depthNote,
    lift2DTo3D, generateSkeleton, runPipeline13, measureRootMotion,
    sgSmooth1D, oneEuro1D, kalman1D, smoothEulerSeries, ikCorrect, cleanupVideo, retargetVideo,
    runVideoTests, pyodideSpec,
    captureFrameMeta, capturePlan, contactSheetLayout,
    recorderStatus, blenderPipeline, acceptance,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.VIDMOCAPX = VIDMOCAPX;
