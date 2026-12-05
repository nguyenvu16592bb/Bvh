"use strict";
/* ===================================================================================
   139_mocapio.js — MOCAP STUDIO LOGIC (Đội 19, Part 22.11 / 22.15 / 22.16 /
   22.12–22.13 + Part 23) — logic thuần, KHÔNG chạm DOM (chạy được cả Node).
   Đăng ký: window.BVHAPP.MOCAPIO.

   DÙNG LẠI, không viết lại (đọc API của họ, không nhân đôi engine):
     · 123_qacapture.js (QACAP, Đội 13) — buildCapturePlan / samplingFrames /
       contactSheetLayout / compareFrameMeta / makeMetadata / submitToTestSuite.
       Chụp PNG thật vẫn qua CAP.frame/CAP.sheet (18) + VIEW.snapshot (124 UI).
     · 131_qavideo.js (QAVIDEO, Đội 16) — supported / newSession / renderOffline
       (PNG Sequence frame-accurate) / startRealtime / stopRealtime /
       downloadWebm / ffmpegCommand / exportManifest. 140 gọi thẳng QAVIDEO.
     · 135_videomocap.js (VIDEOMOCAP, Đội 17) — validateVideoFile / probeVideoMeta /
       pipelineSteps / runPipelineFromTake / pose2D / pose3D / depthQuality /
       generateSkeleton / checkMediaPipe.
     · 137_mocapedit.js (MOCAPEDIT, Đội 18) — detectIssues (12 loại lỗi 22.8) /
       cleanupPipeline (detect → sửa → đo lại) / retargetPipeline / trackActors.
     · 127_qatest.js (QATEST, Đội 14) — runJsTests / parseRigclaudeJson /
       PYODIDE bridge (0.26.4) / QA_GROUP_MAP (15 nhóm → 44 nhóm RigClaude).
     · 129_qarepair.js (QAREPAIR, Đội 15) — registerTestEngine / listTestEngines /
       runTests / retestAfterRepair / compareTests. 139 ĐĂNG KÝ engine Python
       'rigclaude-pyodide' vào đây (xem mục Python Retest Engine cuối file).
     · 18_capture.js (CAP) — chụp frame / contact sheet / captureAtError /
       captureMultiAngle / captureSequence / compareSlider / exportGrid /
       captureWithOverlay / visualTest (xuất → đọc lại → so bóng IoU).
     · 65_snapshot.js (SNAPSHOT) — ảnh tham chiếu overlay + snapshot rig JSON.
     · 103_timeline.js (TIMELINE) — clip/marker/event/layer (addMarker,
       listMarkers, addEvent, listEvents, clipInfo, createClip).
     · 104_ui_timeline.js — panel #tlPro (Timeline/Dope/Graph) có sẵn.
     · 107_mocap.js (MOCAPX) — import motion, detectSkeleton, cleanupAll
       (đo trượt/rung mm/độ), extractFromTake, compareClips, suggestMap,
       retargetV2/previewRetarget, checkMediaPipe, videoToMotion, selfCheck.
     · 108_ui_mocap.js — tab "🎥 Mocap & Retarget" (video/webcam, cleanup,
       library, retarget UI) — 140 chỉ NHẢY TỚI các mục đó, không viết lại.
     · 109_export.js (EXPORTX) — exportFBX/exportGLB/exportGLTF/exportBVH,
       prepareAnims, validateExport (7 nhóm §14.3), verifyFile, exportUSD
       (trả CHƯA CÓ — không giả vờ), blenderCompatibility.
     · 110_ui_export.js — tab "📦 Xuất Pro" (UI xuất + validation + lịch sử).
     · 06_mocap.js (MOCAP) — MediaPipe Pose Landmarker 0.10.14 (33 điểm),
       runVideo/runCamera, clean, synth (procedural — ghi rõ, không gọi mocap).
     · 101/102_viewport.js (VIEWPORTPRO) — viewport/camera/gizmo/screenshot.
   MỚI trong file này (chỉ phần chưa ai làm):
     · 22.11: mô hình layout 4 vùng của Mocap Editor (mô tả + trỏ tới panel có sẵn).
     · 22.15: chọn frame chụp (every/selected/error), bố cục contact sheet,
       so sánh số (before/after cleanup/retarget), build HTML report (chuỗi thuần).
     · 22.16: ma trận nguồn ghi (10) × đầu ra (5) + khả năng thật trong trình
       duyệt + map sang QAVIDEO mode/format (QAVIDEO mới là recorder thật).
     · 22.12–22.13: options GLB, settings FBX đầy đủ, fbxJobSpec() — JSON job
       cho tools/fbx_pipeline.py (Blender headless), chấm report nhập lại.
     · Python Retest Engine: đăng ký 'rigclaude-pyodide' vào
       QAREPAIR.registerTestEngine + ingest JSON RigClaude chạy thật bằng CPython.
     · Part 23: sơ đồ workflow 18 bước + trạng thái từng bước (đội nào, xong/chưa).
     · 22.18: 18 tiêu chí chấp nhận + trạng thái thật từng mục.
   LƯU Ý THỜI ĐIỂM: lúc Đội 19 bắt đầu, ls src/ chỉ tới 122 (123–138 chưa có).
   Trong lúc làm, các Đội 12–18 về đủ 123–138 — 139/140 đã cập nhật để DÙNG LẠI
   QACAP (123) / QAVIDEO (131) / VIDEOMOCAP (135) / MOCAPEDIT (137) /
   QATEST (127) / QAREPAIR (129) thay vì tự viết lại.
   GIỚI HẠN NÓI THẲNG (không giấu):
     · MediaPipe cần CDN (jsDelivr + Google storage): chưa kiểm chứng chạy thật
       trong trình duyệt ở vòng này — checkMediaPipe() báo reachable trước khi mở.
     · Ngón tay: MediaPipe Hands mất tay ở đa số frame toàn thân (đã đo) — ngón
       vẫn là procedural-overlay, ghi rõ.
     · 2D keypoints không cho độ sâu 3D chính xác — ghi rõ trong UI + báo cáo.
     · FBX version: Blender exporter luôn xuất FBX7400, không chọn được qua API.
     · Texture embedding: fixture mẫu có 0 texture nên chưa kiểm thật.
   =================================================================================== */
const MOCAPIO = (() => {
  const VERSION = '19.0-mocapio-1';

  /* Tra cứu module khác: các module khai báo bằng `const` top-level trong classic
     script nên chỉ sống trong global LEXICAL scope — globalThis[n] KHÔNG thấy chúng.
     Dùng typeof từng tên (an toàn cả khi binding chưa có / đang TDZ nhờ try/catch). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'CAP': return typeof CAP !== 'undefined' ? CAP : undefined;
    case 'SNAPSHOT': return typeof SNAPSHOT !== 'undefined' ? SNAPSHOT : undefined;
    case 'TIMELINE': return typeof TIMELINE !== 'undefined' ? TIMELINE : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'MOCAPEDIT': return typeof MOCAPEDIT !== 'undefined' ? MOCAPEDIT : undefined;
    case 'VIDEOMOCAP': return typeof VIDEOMOCAP !== 'undefined' ? VIDEOMOCAP : undefined;
    case 'QACAP': return typeof QACAP !== 'undefined' ? QACAP : undefined;
    case 'QAVIDEO': return typeof QAVIDEO !== 'undefined' ? QAVIDEO : undefined;
    case 'QATEST': return typeof QATEST !== 'undefined' ? QATEST : undefined;
    case 'QAREPAIR': return typeof QAREPAIR !== 'undefined' ? QAREPAIR : undefined;
    case 'QADASH': return typeof QADASH !== 'undefined' ? QADASH : undefined;
    case 'EXPORTX': return typeof EXPORTX !== 'undefined' ? EXPORTX : undefined;
    case 'VIEWPORTPRO': return typeof VIEWPORTPRO !== 'undefined' ? VIEWPORTPRO : undefined;
    case 'VIEW': return typeof VIEW !== 'undefined' ? VIEW : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('MOCAPIO cần ' + name + ' (chưa nạp trong trang)'); return g; };

  /* ================= 22.11 — MOCAP EDITOR LAYOUT (4 vùng) =================
     Mô hình layout thuần: mỗi panel trỏ tới nơi CÓ SẴN (tab/pane/module) hoặc
     "140" (panel mới của Đội 19). UI 140 vẽ từ bảng này — không hard-code 2 lần. */
  const LAYOUT = {
    left: { title: 'Left — Explorer & Library', panels: [
      { id: 'video-explorer', label: 'Video Explorer', where: '140 §1 (input video + danh sách take)', status: '140-mới' },
      { id: 'metadata', label: 'Metadata (video/clip)', where: '108 §1 mxImportOut + 140 §1 (đọc từ MOCAPX.importAny summary)', status: 'dùng-lại-108' },
      { id: 'actor-list', label: 'Actor List', where: '140 §1 (1 actor MediaPipe numPoses=1; multi-actor CHƯA CÓ — xem 22.10)', status: '140-mới-giới-hạn' },
      { id: 'skeleton-list', label: 'Skeleton List', where: 'Cột trái #crSkelTree + 108 §2 detectSkeleton', status: 'dùng-lại' },
      { id: 'motion-library', label: 'Motion Library', where: '108 §4 (MOCAPX.saveClip/listClips) + cột trái #crAnimLib', status: 'dùng-lại-108' } ] },
    center: { title: 'Center — Viewport', panels: [
      { id: 'original-video', label: 'Original Video', where: '140 §1 <video> + 108 §5 (video → motion)', status: '140-mới' },
      { id: 'character-viewport', label: '3D Character Viewport', where: 'Viewport chính (08_render.js + 101/102 Viewport Pro)', status: 'dùng-lại' },
      { id: 'skeleton-overlay', label: 'Skeleton Overlay', where: 'CAP.captureWithOverlay + VIEW.overlay (102 bật/tắt)', status: 'dùng-lại' },
      { id: 'motion-preview', label: 'Motion Preview', where: 'Phát clip (12_ui.js bPlay + 108 §6 xem trước retarget)', status: 'dùng-lại' },
      { id: 'camera-view', label: 'Camera View', where: '102 Viewport Pro (Perspective/Ortho/3D, Focus, góc trước/bên/trên)', status: 'dùng-lại' } ] },
    right: { title: 'Right — Settings', panels: [
      { id: 'ai-pose-settings', label: 'AI Pose Settings', where: '108 §5 (model lite/full, FPS lấy mẫu, delegate GPU→CPU) + MOCAPX.checkMediaPipe', status: 'dùng-lại-108' },
      { id: 'motion-settings', label: 'Motion Settings', where: '108 §3B (FPS lấy mẫu, nội suy) + 140 §4 (FPS xuất)', status: 'dùng-lại-108' },
      { id: 'bone-mapping', label: 'Bone Mapping', where: '108 §6 (MOCAPX.suggestMap — tự động + xem bảng)', status: 'dùng-lại-108' },
      { id: 'retarget-settings', label: 'Retargeting Settings', where: '108 §6 (tỉ lệ chi / root / giữ tiếp xúc / lật gương)', status: 'dùng-lại-108' },
      { id: 'cleanup-settings', label: 'Cleanup Settings', where: '137 cleanupPipeline (detect → sửa → đo lại) + 108 §3 (ngưỡng chạm mm, nén keyframe)', status: 'dùng-lại-137' } ] },
    bottom: { title: 'Bottom — Timelines', panels: [
      { id: 'video-timeline', label: 'Video Timeline', where: '140 §1 (thanh tua video + frame hiện tại / tổng frame)', status: '140-mới' },
      { id: 'motion-timeline', label: 'Motion Timeline', where: '103/104 TIMELINE (panel #tlPro + strip #carongTimeline)', status: 'dùng-lại-103' },
      { id: 'keyframe-timeline', label: 'Keyframe Timeline', where: '104 Dope Sheet (#crDope + #tlPro Dope)', status: 'dùng-lại-104' },
      { id: 'frame-markers', label: 'Frame Markers', where: 'TIMELINE.addMarker/listMarkers (103) — 140 thêm/xoá marker', status: 'dùng-lại-103' },
      { id: 'motion-events', label: 'Motion Events', where: 'TIMELINE.addEvent/listEvents (103) — 140 thêm/liệt kê event', status: 'dùng-lại-103' } ] }
  };
  function layoutSpec() { return LAYOUT; }
  function regions() { return Object.keys(LAYOUT); }
  function panelsOf(region) {
    if (!LAYOUT[region]) throw new Error('Vùng layout không có: ' + region + ' (chỉ có left/center/right/bottom)');
    return LAYOUT[region].panels.slice();
  }

  /* ================= 22.15 — FRAME CAPTURE & MOTION REVIEW =================
     Chỉ viết phần CHỌN frame + SO SÁNH số + REPORT HTML. Chụp ảnh dùng CAP (18):
     CAP.frame(it, anim, k), CAP.sheet(it, anim, frames), CAP.captureAtError(...),
     CAP.captureMultiAngle(...), CAP.captureSequence(...), CAP.compareSlider(a, b). */
  const CAPTURE_MODES = [
    { id: 'every', label: 'Capture Every Frame', desc: 'Mọi frame trong range (cẩn thận: clip dài = nhiều ảnh)' },
    { id: 'selected', label: 'Capture Selected Frames', desc: 'Chỉ frame người dùng tick/chọn' },
    { id: 'error', label: 'Capture Error Frames', desc: 'Chỉ frame lỗi (từ Python test / MOCAPX đo trượt/rung)' }
  ];
  /* Chọn frame để chụp: thuần, chạy được Node. n = tổng frame clip.
     every: mọi frame (giới hạn maxFrames để không nổ bộ nhớ);
     selected: danh sách frame cho sẵn (lọc trùng + ngoài range);
     error: danh sách frame lỗi cho sẵn (kèm lý do từng frame). */
  function frameSet(n, mode, opts) {
    opts = opts || {};
    n = Math.max(0, Math.floor(n) || 0);
    if (mode === 'every') {
      const max = opts.maxFrames || 240;
      const step = n > max ? Math.ceil(n / max) : 1;
      const out = [];
      for (let k = 0; k < n; k += step) out.push(k);
      return { mode: 'every', frames: out, step: step, note: n > max ? ('lấy mẫu mỗi ' + step + ' frame để ≤ ' + max + ' ảnh') : 'đủ mọi frame' };
    }
    if (mode === 'selected') {
      const list = (opts.frames || []).map(function (f) { return Math.floor(f); })
        .filter(function (f) { return f >= 0 && f < n; });
      const uniq = [];
      list.forEach(function (f) { if (uniq.indexOf(f) < 0) uniq.push(f); });
      return { mode: 'selected', frames: uniq.sort(function (a, b) { return a - b; }), step: 1, note: uniq.length + ' frame đã chọn' };
    }
    if (mode === 'error') {
      const seen = {};
      const list = [];
      (opts.errorFrames || []).forEach(function (e) {
        if (!e || e.frame < 0 || e.frame >= n || seen[e.frame]) return;
        seen[e.frame] = true;
        list.push(e);
      });
      list.sort(function (a, b) { return a.frame - b.frame; });
      return { mode: 'error', frames: list.map(function (e) { return e.frame; }), errors: list, step: 1,
        note: list.length + ' frame lỗi' };
    }
    throw new Error('Chế độ chụp không có: ' + mode + ' (chỉ every/selected/error)');
  }
  /* Bố cục contact sheet: thuần. Trả số cột/dòng + vị trí từng ô. */
  function contactSheetLayout(count, cols) {
    cols = Math.max(1, Math.floor(cols) || 4);
    count = Math.max(0, Math.floor(count) || 0);
    const rows = Math.ceil(count / cols);
    const cells = [];
    for (let i = 0; i < count; i++) cells.push({ i: i, col: i % cols, row: Math.floor(i / cols) });
    return { cols: cols, rows: rows, cells: cells };
  }
  function pngName(clipName, frame, kind) {
    const safe = String(clipName || 'clip').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'clip';
    return safe + '_f' + String(frame).padStart(4, '0') + '_' + (kind || 'frame') + '.png';
  }
  /* So sánh số trước/sau (cleanup hoặc retarget): nhận 2 object dạng kết quả
     MOCAPX.compareClips / measureFootSlide / measureJitter — chỉ tính toán,
     không tự bịa số. Trả bảng delta có dấu + đơn vị. */
  function compareNumbers(before, after) {
    const num = function (o, k) { return (o && typeof o[k] === 'number') ? o[k] : null; };
    const rows = [];
    const pairs = [
      ['meanDeg', 'Lệch xoay TB', '°'], ['maxDeg', 'Lệch xoay tối đa', '°'],
      ['meanRootMm', 'Lệch hông TB', 'mm'], ['maxRootMm', 'Lệch hông tối đa', 'mm'],
      ['worstMaxRunMm', 'Trượt chân tối đa', 'mm'], ['worstTotalMm', 'Trượt chân tổng', 'mm'],
      ['meanDegPerFrame', 'Rung TB', '°/frame'], ['worstDegPerFrame', 'Rung tệ nhất', '°/frame']
    ];
    pairs.forEach(function (p) {
      const b = num(before, p[0]), a = num(after, p[0]);
      if (b == null || a == null) return;
      rows.push({ metric: p[1], unit: p[2], before: b, after: a,
        delta: +(a - b).toFixed(3), improved: a < b });
    });
    return rows;
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  /* Build HTML report (chuỗi thuần — chạy được Node, UI chỉ việc tải về).
     data: {title, clip, fps, frames, compareRows, shots:[{label,url}], notes[], generatedAt} */
  function htmlReport(data) {
    data = data || {};
    const rows = (data.compareRows || []).map(function (r) {
      return '<tr><td>' + escHtml(r.metric) + '</td><td>' + r.before + ' ' + escHtml(r.unit) +
        '</td><td>' + r.after + ' ' + escHtml(r.unit) + '</td><td>' + (r.delta > 0 ? '+' : '') + r.delta +
        ' ' + escHtml(r.unit) + '</td><td>' + (r.improved ? 'Cải thiện' : 'Không cải thiện') + '</td></tr>';
    }).join('');
    const shots = (data.shots || []).map(function (s) {
      return '<figure><img src="' + escHtml(s.url) + '" alt="' + escHtml(s.label) +
        '"><figcaption>' + escHtml(s.label) + '</figcaption></figure>';
    }).join('');
    const notes = (data.notes || []).map(function (n) { return '<li>' + escHtml(n) + '</li>'; }).join('');
    return '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>' +
      escHtml(data.title || 'Mocap Review Report') +
      '</title><style>body{font-family:sans-serif;max-width:900px;margin:20px auto;padding:0 12px}' +
      'table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 8px;text-align:left}' +
      'figure{display:inline-block;margin:8px;vertical-align:top}img{max-width:280px;border:1px solid #999}' +
      'figcaption{font-size:12px}</style></head><body><h1>' + escHtml(data.title || 'Mocap Review Report') +
      '</h1><p>Clip: <b>' + escHtml(data.clip || '?') + '</b> · ' + (data.frames || 0) + ' frame @ ' +
      (data.fps || 0) + ' fps · Tạo lúc: ' + escHtml(data.generatedAt || new Date().toISOString()) + '</p>' +
      (rows ? '<h2>So sánh trước / sau</h2><table><tr><th>Chỉ số</th><th>Trước</th><th>Sau</th><th>Delta</th><th>Kết luận</th></tr>' + rows + '</table>' : '') +
      (shots ? '<h2>Ảnh frame</h2>' + shots : '') +
      (notes ? '<h2>Ghi chú</h2><ul>' + notes + '</ul>' : '') +
      '<p><i>CASCADEUR AI PRO STUDIO — CaRong · Đội 19 (Part 22.15). Ảnh chụp bằng CAP (18_capture.js).</i></p></body></html>';
  }

  /* ================= 22.16 — VIDEO RECORDING ================= */
  const RECORD_SOURCES = [
    { id: 'original', label: 'Original Video', how: 'Quay lại thẻ <video> gốc (MediaRecorder trên video.captureStream nếu trình duyệt hỗ trợ, nếu không ghi PNG sequence từng frame video)' },
    { id: 'character', label: '3D Character', how: 'MediaRecorder trên canvas viewport (VIEW.canvas.captureStream)' },
    { id: 'skeleton', label: 'Skeleton', how: 'Như Character nhưng chỉ vẽ xương overlay (CAP.captureWithOverlay / VIEW overlay)' },
    { id: 'side-by-side', label: 'Side-by-Side Video', how: 'Ghép 2 canvas (video gốc + viewport) vào 1 canvas rồi MediaRecorder — cần cả 2 nguồn cùng chạy' },
    { id: 'original-preview', label: 'Original + 3D Preview', how: 'Như Side-by-Side, bố cục video trên + preview dưới' },
    { id: 'trajectory', label: 'Motion Trajectory', how: 'Viewport + đường quỹ đạo TRAJ overlay rồi MediaRecorder' },
    { id: 'physics', label: 'Physics Visualization', how: 'Viewport + COM/balance overlay (98 CASCADEUR) rồi MediaRecorder' },
    { id: 'before-after', label: 'Before / After', how: '2 lần quay (trước + sau cleanup/retarget) rồi ghép — hoặc PNG sequence 2 bộ + FFmpeg ghép' },
    { id: 'full', label: 'Full Animation', how: 'Quay toàn bộ clip từ frame 0 tới hết (offline: bước từng frame + PNG sequence cho chính xác từng frame)' },
    { id: 'range', label: 'Frame Range', how: 'Quay đúng frame range đã chọn (offline PNG sequence chính xác nhất)' }
  ];
  const RECORD_OUTPUTS = [
    { id: 'webm', label: 'WebM', browser: true, how: 'MediaRecorder (vp8/vp9) — LÀM ĐƯỢC trong trình duyệt', needs: 'MediaRecorder + canvas.captureStream' },
    { id: 'pngseq', label: 'PNG Sequence', browser: true, how: 'CAP.frame từng frame → tải về từng PNG (hoặc 1 file .zip do trình duyệt không ghi thư mục) — LÀM ĐƯỢC trong trình duyệt', needs: 'CAP.frame (18)' },
    { id: 'mp4', label: 'MP4', browser: false, how: 'CẦN FFmpeg offline: ghép PNG Sequence → MP4 (xem ffmpegCommand)', needs: 'FFmpeg offline' },
    { id: 'mov', label: 'MOV', browser: false, how: 'CẦN FFmpeg offline: ghép PNG Sequence → MOV (xem ffmpegCommand)', needs: 'FFmpeg offline' },
    { id: 'gif', label: 'GIF Preview', browser: false, how: 'CẦN FFmpeg offline (hoặc thư viện gif.js chưa có trong repo) — ghi rõ CHƯA CÓ trong trình duyệt', needs: 'FFmpeg offline' }
  ];
  function recordSources() { return RECORD_SOURCES.slice(); }
  function recordOutputs() { return RECORD_OUTPUTS.slice(); }
  /* Probe khả năng ghi trong môi trường hiện tại — an toàn cả Node (trả
     supported=false + lý do, không ném lỗi). */
  function recorderSupport() {
    const out = { mediaRecorder: false, captureStream: false, canvas: false, supported: false, reason: '' };
    try {
      out.mediaRecorder = (typeof MediaRecorder !== 'undefined') &&
        typeof MediaRecorder.isTypeSupported === 'function' &&
        (MediaRecorder.isTypeSupported('video/webm') || MediaRecorder.isTypeSupported('video/webm;codecs=vp8'));
      const cv = (typeof document !== 'undefined') ? document.querySelector('canvas') : null;
      out.canvas = !!cv;
      out.captureStream = !!(cv && typeof cv.captureStream === 'function');
      out.supported = out.mediaRecorder && out.captureStream;
      out.reason = out.supported ? 'MediaRecorder WebM + canvas.captureStream đều có — ghi WebM được.'
        : (!out.mediaRecorder ? 'Trình duyệt này không có MediaRecorder WebM (hoặc Node — không ghi được video).'
          : 'Canvas chưa có captureStream — chỉ ghi được PNG Sequence.');
    } catch (e) { out.reason = 'Probe lỗi: ' + e.message; }
    return out;
  }
  /* Lệnh FFmpeg chính xác để ghép PNG Sequence → MP4/MOV/GIF offline. */
  function ffmpegCommand(opts) {
    opts = opts || {};
    const dir = opts.dir || 'frames';
    const fps = Math.max(1, Math.floor(opts.fps) || 30);
    const out = opts.out || 'review.mp4';
    const fmt = (opts.format || 'mp4').toLowerCase();
    const pat = dir.replace(/\/$/, '') + '/frame_%04d.png';
    if (fmt === 'mp4') return 'ffmpeg -framerate ' + fps + ' -i "' + pat + '" -c:v libx264 -pix_fmt yuv420p -crf 18 "' + out + '"';
    if (fmt === 'mov') return 'ffmpeg -framerate ' + fps + ' -i "' + pat + '" -c:v prores_ks -pix_fmt yuv422p10le "' + out + '"';
    if (fmt === 'gif') return 'ffmpeg -framerate ' + fps + ' -i "' + pat + '" -vf "fps=' + fps + ',scale=640:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse" "' + out + '"';
    throw new Error('Định dạng FFmpeg không có: ' + fmt + ' (chỉ mp4/mov/gif)');
  }

  /* ================= 22.12 — GLB IMPORT/EXPORT (định dạng chính cho web) ================= */
  const GLB_OPTIONS = [
    { id: 'single', label: 'Single GLB', desc: '1 file: mesh + skeleton + skinning + animation', fn: 'EXPORTX.exportGLB' },
    { id: 'anim-only', label: 'Animation-Only GLB', desc: 'Chỉ animation (không mesh) — qua EXPORTX.prepareAnims + GLTF.write', fn: 'EXPORTX.exportGLB' },
    { id: 'char-anim', label: 'Character + Animation GLB', desc: 'Mesh + rig + clip (mặc định của exportGLB)', fn: 'EXPORTX.exportGLB' },
    { id: 'multi', label: 'Multiple Animation Clips', desc: 'Nhiều clip trong 1 GLB (exportFormat / exportClips)', fn: 'EXPORTX.exportClips' },
    { id: 'selected', label: 'Selected Character / Skeleton / Animation', desc: 'Chỉ clip/xương đã chọn (exportSelectedAnims / exportSelectedBones)', fn: 'EXPORTX.exportSelectedAnims' },
    { id: 'range', label: 'Frame Range', desc: 'Cắt f0–f1 qua prepareAnims (sliceAnim)', fn: 'EXPORTX.prepareAnims' },
    { id: 'fps', label: 'Custom FPS', desc: 'Đổi fps qua prepareAnims (resampleAnim)', fn: 'EXPORTX.prepareAnims' }
  ];
  /* Validation GLB 8 mục (spec 22.12) trên 1 meta object thuần:
     {joints, boneNames[], tracks, quatsOk, fps, durationSec, textures, skinWeightsOk}
     Trả từng check PASS/FAIL/WARN — không tự bịa số khi thiếu dữ liệu. */
  function glbValidation(meta) {
    meta = meta || {};
    const checks = [];
    const mk = function (id, name, st, value, detail) {
      checks.push({ id: id, name: name, st: st, value: String(value), detail: detail || '' });
    };
    const joints = meta.joints || 0;
    mk('hierarchy', 'Skeleton Hierarchy', joints > 0 ? 'PASS' : 'FAIL', joints + ' xương',
      joints > 0 ? '' : 'Không có xương — file rỗng hoặc import lỗi.');
    const dup = (meta.boneNames || []).filter(function (n, i, a) { return a.indexOf(n) !== i; });
    mk('bone-names', 'Bone Names', dup.length ? 'FAIL' : 'PASS',
      (meta.boneNames || []).length + ' tên' + (dup.length ? ' · trùng: ' + dup.slice(0, 3).join(', ') : ''),
      dup.length ? 'Tên xương trùng — retarget/import sẽ nhầm khớp.' : '');
    mk('skin-weights', 'Skin Weights', meta.skinWeightsOk === true ? 'PASS' : (meta.skinWeightsOk === false ? 'FAIL' : 'WARN'),
      meta.skinWeightsOk == null ? 'không có dữ liệu đo' : (meta.skinWeightsOk ? 'đủ VG theo xương' : 'thiếu VG'),
      meta.skinWeightsOk == null ? 'Chưa đo VG (cần rig + mesh thật).' : '');
    mk('channels', 'Animation Channels', (meta.tracks || 0) > 0 ? 'PASS' : 'FAIL', (meta.tracks || 0) + ' track',
      (meta.tracks || 0) > 0 ? '' : 'Clip không có track — animation rỗng.');
    mk('quaternion', 'Quaternion Rotation', meta.quatsOk === true ? 'PASS' : (meta.quatsOk === false ? 'FAIL' : 'WARN'),
      meta.quatsOk == null ? 'không có dữ liệu đo' : (meta.quatsOk ? 'chuẩn hoá' : 'lệch chuẩn'),
      meta.quatsOk == null ? 'Chưa kiểm chuẩn hoá quaternion.' : '');
    mk('fps', 'Frame Rate', meta.fps ? 'PASS' : 'FAIL', (meta.fps || 0) + ' fps', meta.fps ? '' : 'Không rõ fps.');
    mk('duration', 'Animation Duration', (meta.durationSec || 0) > 0 ? 'PASS' : 'FAIL',
      (meta.durationSec || 0) + ' s', (meta.durationSec || 0) > 0 ? '' : 'Clip dài 0 s.');
    mk('textures', 'Texture Embedding', (meta.textures || 0) > 0 ? 'PASS' : 'WARN',
      (meta.textures || 0) + ' texture', (meta.textures || 0) > 0 ? '' : 'Không có texture nhúng (đúng với fixture mẫu 0 texture — chưa kiểm được embed).');
    const fail = checks.filter(function (c) { return c.st === 'FAIL'; }).length;
    const warn = checks.filter(function (c) { return c.st === 'WARN'; }).length;
    return { ok: fail === 0, fail: fail, warn: warn, checks: checks,
      verdict: fail ? 'FAIL — sửa ' + fail + ' mục trước khi xuất' : (warn ? 'WARN — xuất được, xem ghi chú' : 'PASS — đủ 8 mục') };
  }

  /* ================= 22.13 — FBX (định dạng chính cho Blender/DCC) =================
     Settings đầy đủ theo spec. fbxJobSpec() sinh JSON job cho tools/fbx_pipeline.py
     (Blender headless) — CÙNG 1 nguồn thật với UI, không 2 bộ settings lệch nhau.
     LƯU Ý: export FBX trong trình duyệt (EXPORTX.exportFBX → FBX.write 05_fbx.js)
     là writer JS của repo; FBX "chuẩn Blender/DCC" đi qua Blender pipeline. */
  const FBX_DEFAULTS = { fbxVersion: 'FBX7400', fps: 30, startFrame: 0, endFrame: null,
    bakeAnim: true, bakeAllActions: true, applyTransform: true, scale: 1.0,
    forwardAxis: '-Z', upAxis: 'Y', leafBones: true, onlyDeformBones: false,
    embedMedia: true, simplifyFactor: 0.0 };
  function fbxDefaults() { const o = {}; for (const k in FBX_DEFAULTS) o[k] = FBX_DEFAULTS[k]; return o; }
  function fbxJobSpec(opts) {
    opts = opts || {};
    const job = fbxDefaults();
    const nums = ['fps', 'startFrame', 'endFrame', 'scale', 'simplifyFactor'];
    nums.forEach(function (k) {
      if (opts[k] != null && opts[k] !== '' && isFinite(+opts[k])) job[k] = +opts[k];
    });
    ['bakeAnim', 'bakeAllActions', 'applyTransform', 'leafBones', 'onlyDeformBones', 'embedMedia'].forEach(function (k) {
      if (typeof opts[k] === 'boolean') job[k] = opts[k];
    });
    if (opts.fbxVersion) job.fbxVersion = String(opts.fbxVersion);
    if (opts.forwardAxis) job.forwardAxis = String(opts.forwardAxis);
    if (opts.upAxis) job.upAxis = String(opts.upAxis);
    if (job.endFrame != null && job.startFrame != null && job.endFrame < job.startFrame)
      throw new Error('FBX job: endFrame (' + job.endFrame + ') < startFrame (' + job.startFrame + ')');
    if (job.fps < 1 || job.fps > 240) throw new Error('FBX job: fps ngoài 1–240: ' + job.fps);
    return job;
  }
  /* Chấm report JSON của tools/fbx_pipeline.py (đọc lại bằng Blender headless):
     report = {sourceCounts, fbxReimport, glbReimport, validate:[{name,want,got,status}]} */
  function gradePipelineReport(report) {
    if (!report || !Array.isArray(report.validate))
      return { ok: false, pass: 0, fail: 0, rows: [], verdict: 'Report không có bảng validate — chưa chạy tools/fbx_pipeline.py --validate' };
    const rows = report.validate;
    const pass = rows.filter(function (r) { return r.status === 'PASS'; }).length;
    return { ok: pass === rows.length, pass: pass, fail: rows.length - pass, rows: rows,
      verdict: pass + '/' + rows.length + ' PASS' + (pass === rows.length ? ' — GLB + FBX nhập lại đúng số đếm' : ' — xem row FAIL') };
  }

  /* ================= PART 23 — UNIFIED WORKFLOW (18 bước) =================
     status: DAT = có file + kiểm thật; MOT PHAN = có code nhưng chưa kiểm đủ /
     còn giới hạn; CHUA = chưa có. owner = đội đã làm (theo báo cáo các đội). */
  const WORKFLOW = [
    { step: 1, name: 'VIDEO INPUT', owner: 'Đội 8 (107/108 §5)', status: 'MOT PHAN', modules: '108 §5, MOCAP.runVideo', note: 'Nhập MP4/MOV + webcam; cần MediaPipe CDN, chưa kiểm trình duyệt thật.' },
    { step: 2, name: 'AI MOTION CAPTURE', owner: 'Đội 8 (06 + 107)', status: 'MOT PHAN', modules: 'MOCAP.loadMP/runVideo, MOCAPX.videoToMotion', note: 'MediaPipe 33 điểm; ngón tay procedural-overlay (Hands mất tay đa số frame).' },
    { step: 3, name: '3D POSE RECONSTRUCTION', owner: 'Đội 8 (06 + 07)', status: 'MOT PHAN', modules: 'MOCAP worldLandmarks, SOLVE.solve', note: '2D keypoints không cho độ sâu chính xác — cần model 3D/camera calibration khi có.' },
    { step: 4, name: 'SKELETON ENGINE', owner: 'Đội 2/3/4 + AccuRIG (02/52/96)', status: 'DAT', modules: 'SK, 96_accurig, 52_skel2', note: 'Skeleton viewer + hierarchy + humanoid rig có file, PASS Node.' },
    { step: 5, name: 'MOTION GENERATION', owner: 'Đội 9/11 (113/114 + 98)', status: 'MOT PHAN', modules: 'AIGEN (procedural, ghi rõ), CASCADEUR', note: 'Text-to-motion là bảng procedural, không phải AI thật (chưa có API key).' },
    { step: 6, name: 'CHARACTER RETARGET', owner: 'Đội 8 (107 retargetV2)', status: 'MOT PHAN', modules: 'MOCAPX.retargetV2/previewRetarget, CTRL.retarget', note: 'Delta-from-rest + limb-length-aware; bug has() P0 đã fix; chưa kiểm trình duyệt thật.' },
    { step: 7, name: 'IK/FK SOLVER', owner: 'Đội 2 (92/93/94)', status: 'DAT', modules: 'CONSTRAINTS2.selfCheck 32/32', note: 'Fix B, FABRIK, CCD, FBIK tuần tự, pinning, blend+snap, bake.' },
    { step: 8, name: 'PHYSICS CORRECTION', owner: 'Đội 8/9 (98 + 111)', status: 'MOT PHAN', modules: 'CASCADEUR (COM/balance), SECONDARY 21/0/1', note: '98 đã hết cụt (node --check PASS); COM/balance chưa kiểm trình duyệt thật.' },
    { step: 9, name: 'ANIMATION EDITOR', owner: 'Đội 7 (103/104)', status: 'DAT', modules: 'TIMELINE.createClip, #tlPro Dope/Graph', note: 'Timeline/keyframe/dope/graph/layer có file, PASS Node.' },
    { step: 10, name: 'FRAME CAPTURE SYSTEM', owner: 'Đội 13 (123) + Đội 19 (139/140)', status: 'DAT', modules: 'QACAP.buildCapturePlan, CAP.frame/sheet/captureAtError, MOCAPIO.frameSet/htmlReport', note: 'Kế hoạch chụp (QACAP) + chụp/contact sheet/so sánh/report HTML; dùng lại QACAP + CAP.' },
    { step: 11, name: 'PYTHON QA TESTS', owner: 'Đội 14 (127) + Đội 19', status: 'MOT PHAN', modules: 'QATEST.runJsTests/parseRigclaudeJson/PYODIDE, rigclaude_test.py (CPython)', note: 'Bộ 730 luật là engine chấm điểm; CPython chạy thật 1 clip (walk_tripo: điểm 84, 651 items); Pyodide trong trình duyệt chưa chạy thử.' },
    { step: 12, name: 'AI ERROR DETECTION', owner: 'Đội 10 (119) + 42', status: 'MOT PHAN', modules: 'ANALYZER, AIFIX', note: 'Phát hiện lỗi theo luật đo; "AI" ở đây là luật + đo, không gọi model ngoài.' },
    { step: 13, name: 'AUTO REPAIR', owner: 'Đội 15 (129) + Đội 18 (137)', status: 'MOT PHAN', modules: 'QAREPAIR.applyRepair, MOCAPEDIT.cleanupPipeline', note: 'Khử trượt/rung có đo mm/độ trước/sau + Undo; detect 12 loại lỗi (137); chưa đủ 12 thuật toán sửa.' },
    { step: 14, name: 'RETEST', owner: 'Đội 15 (129) + Đội 19', status: 'MOT PHAN', modules: 'QAREPAIR.retestAfterRepair, MOCAPIO.registerPythonEngine', note: 'Retest JS (js-qa-v1) + engine Python rigclaude-pyodide đã đăng ký (hàng Python từ JSON CPython thật); retest live bằng Pyodide trong trình duyệt chưa thử.' },
    { step: 15, name: 'VIDEO RECORDING', owner: 'Đội 16 (131) + Đội 19', status: 'MOT PHAN', modules: 'QAVIDEO.startRealtime/renderOffline/ffmpegCommand, MOCAPIO.qavideoSession', note: 'WebM + PNG/JPEG Sequence làm được trong trình duyệt (QAVIDEO); MP4/MOV/GIF cần FFmpeg offline; chưa quay thật trong trình duyệt.' },
    { step: 16, name: 'EXPORT GLB', owner: 'Đội 8 (109/110)', status: 'DAT', modules: 'EXPORTX.exportGLB, verifyFile', note: 'GLB xuất + đọc lại; Blender reimport 16/16 PASS (walk_tripo, 5.1.2).' },
    { step: 17, name: 'EXPORT FBX', owner: 'Đội 8 + Đội 19 tools', status: 'MOT PHAN', modules: 'EXPORTX.exportFBX (JS), tools/fbx_pipeline.py (Blender)', note: 'Blender pipeline 16/16 PASS ×2 (5.1.2 + 5.3.0); FBX7500 không chọn được (luôn 7400).' },
    { step: 18, name: 'BLENDER / GAME ENGINE', owner: 'Đội 8 + Đội 19 tools', status: 'MOT PHAN', modules: 'tools/fbx_pipeline.py --validate, EXPORTX.blenderCompatibility', note: 'Nhập lại FBX/GLB bằng Blender headless đã đo; chưa kiểm mở file trong Blender GUI / Unity / Unreal.' }
  ];
  function workflow() { return WORKFLOW.map(function (w) { const o = {}; for (const k in w) o[k] = w[k]; return o; }); }
  function workflowSummary() {
    const c = { DAT: 0, 'MOT PHAN': 0, CHUA: 0 };
    WORKFLOW.forEach(function (w) { c[w.status] = (c[w.status] || 0) + 1; });
    return { total: WORKFLOW.length, done: c.DAT, partial: c['MOT PHAN'], missing: c.CHUA,
      text: c.DAT + ' DAT / ' + c['MOT PHAN'] + ' MỘT PHẦN / ' + c.CHUA + ' CHƯA (trên ' + WORKFLOW.length + ' bước)' };
  }
  function workflowDiagramText() {
    return WORKFLOW.map(function (w) { return w.name; }).join(' → ');
  }

  /* ================= 22.18 — ACCEPTANCE CRITERIA (18 mục) ================= */
  const ACCEPTANCE = [
    { id: 1, name: 'Import MP4 và MOV', status: 'MOT PHAN', evidence: '108 §5 input video/* + MOCAP.runVideo; cần MediaPipe CDN — chưa kiểm trình duyệt thật.', owner: 'Đội 8' },
    { id: 2, name: 'Analyze video frames', status: 'MOT PHAN', evidence: 'MOCAP.runVideo tua từng frame theo fps lấy mẫu; chưa chạy video thật trong trình duyệt.', owner: 'Đội 8' },
    { id: 3, name: 'Detect human subjects', status: 'MOT PHAN', evidence: 'MediaPipe PoseLandmarker numPoses=1 (1 actor); multi-actor CHƯA CÓ.', owner: 'Đội 8' },
    { id: 4, name: 'Extract 2D pose', status: 'MOT PHAN', evidence: '33 landmarks 2D (MOCAP.storeResult) khi CDN tải được; chưa kiểm thật.', owner: 'Đội 8' },
    { id: 5, name: 'Reconstruct 3D pose', status: 'MOT PHAN', evidence: 'worldLandmarks → SOLVE.solve; 2D keypoints không cho độ sâu chính xác (ghi rõ).', owner: 'Đội 8' },
    { id: 6, name: 'Generate skeletal motion', status: 'MOT PHAN', evidence: 'MOCAPX.extractFromTake + SOLVE.solve chạy thật trên take procedural (ghi rõ); take video thật chờ CDN.', owner: 'Đội 8' },
    { id: 7, name: 'Preview animation in 3D', status: 'DAT', evidence: 'Viewport + phát clip (demo Walk tự nạp); 108 §6 xem trước retarget có đo sai số.', owner: 'Đội 5/8' },
    { id: 8, name: 'Import an existing GLB character', status: 'DAT', evidence: 'Parser 03_gltf.js; fixture F2 walk_tripo.glb + F5 tripo CMU GLB (10 clip) đã đo bằng Blender.', owner: 'Đội 5' },
    { id: 9, name: 'Retarget captured motion to that character', status: 'MOT PHAN', evidence: 'MOCAPX retargetV2 delta-from-rest + limb-length-aware; bug has() P0 đã fix; chưa kiểm trình duyệt thật.', owner: 'Đội 8' },
    { id: 10, name: 'Edit animation with IK/FK', status: 'DAT', evidence: '94 CONSTRAINTS2 selfCheck 32/32 + 103/104 timeline/keyframe; 92/93 constraints V9.', owner: 'Đội 2/7' },
    { id: 11, name: 'Correct foot sliding', status: 'MOT PHAN', evidence: 'MOCAPX.cleanupAll đo trượt mm trước/sau (108 §3); chưa kiểm trình duyệt thật.', owner: 'Đội 8' },
    { id: 12, name: 'Run Python tests', status: 'MOT PHAN', evidence: 'QATEST (127): runJsTests + parseRigclaudeJson + PYODIDE bridge 0.26.4; CPython chạy thật rigclaude_test.py trên walk_tripo.glb: điểm 84, 651 items (353 PASS/48 WARN/29 FAIL/221 INFO); Pyodide live trong trình duyệt chưa thử.', owner: 'Đội 14/19' },
    { id: 13, name: 'Capture animation frames', status: 'DAT', evidence: 'CAP.frame/sheet/captureAtError/captureSequence (18) + MOCAPIO.frameSet; 140 UI chụp + tải PNG.', owner: 'Đội 19' },
    { id: 14, name: 'Export GLB', status: 'DAT', evidence: 'EXPORTX.exportGLB + validateExport 8 mục; Blender reimport 16/16 PASS (5.1.2).', owner: 'Đội 8/19' },
    { id: 15, name: 'Export FBX', status: 'MOT PHAN', evidence: 'EXPORTX.exportFBX (JS writer) + tools/fbx_pipeline.py (Blender, FBX7400, 16/16 ×2); FBX7500 không chọn được.', owner: 'Đội 8/19' },
    { id: 16, name: 'Reimport and validate both formats', status: 'DAT', evidence: 'Blender headless --validate 16/16 PASS ×2 (5.1.2 GLB nguồn + 5.3.0 FBX nguồn); EXPORTX.verifyFile.', owner: 'Đội 19' },
    { id: 17, name: 'Record animation video', status: 'MOT PHAN', evidence: 'QAVIDEO (131): MediaRecorder WebM + PNG/JPEG Sequence + ffmpegCommand; 140 map nguồn/đầu ra sang QAVIDEO session; MP4/MOV/GIF cần FFmpeg offline; chưa quay thật trong trình duyệt.', owner: 'Đội 16/19' },
    { id: 18, name: 'Save the complete project', status: 'CHUA', evidence: 'Lưu project hiện chỉ là mô tả .json (tên rig + danh sách clip) — chưa lưu mesh/rig/clip; cần vòng project save đầy đủ.', owner: 'Đội 5' }
  ];
  function acceptance() { return ACCEPTANCE.map(function (a) { const o = {}; for (const k in a) o[k] = a[k]; return o; }); }
  function acceptanceSummary() {
    const c = { DAT: 0, 'MOT PHAN': 0, CHUA: 0 };
    ACCEPTANCE.forEach(function (a) { c[a.status] = (c[a.status] || 0) + 1; });
    return { total: ACCEPTANCE.length, done: c.DAT, partial: c['MOT PHAN'], missing: c.CHUA,
      text: c.DAT + ' ĐẠT / ' + c['MOT PHAN'] + ' MỘT PHẦN / ' + c.CHUA + ' CHƯA (trên ' + ACCEPTANCE.length + ' tiêu chí)' };
  }

  /* MediaPipe: chỉ báo trạng thái thật qua MOCAPX (107), không tự đoán. */
  function mpStatus() {
    const X = has('MOCAPX');
    if (X && typeof X.mpStatus === 'function') return X.mpStatus();
    return { implemented: false, version: null, loader: 'thiếu', video: 'thiếu', camera: 'thiếu',
      note: 'MOCAPX (107) chưa nạp — không kiểm được MediaPipe.' };
  }

  /* ================= DÙNG LẠI 123 / 127 / 129 / 131 / 135 / 137 ================= */
  const REUSE_MAP = [
    { key: 'QACAP', file: '123_qacapture.js', team: 'Đội 13', use: 'buildCapturePlan/samplingFrames/contactSheetLayout/imageDiff', fns: ['buildCapturePlan', 'samplingFrames', 'contactSheetLayout', 'imageDiff'] },
    { key: 'QAVIDEO', file: '131_qavideo.js', team: 'Đội 16', use: 'supported/newSession/renderOffline/startRealtime/ffmpegCommand', fns: ['supported', 'newSession', 'renderOffline', 'startRealtime', 'stopRealtime', 'downloadWebm', 'ffmpegCommand'] },
    { key: 'VIDEOMOCAP', file: '135_videomocap.js', team: 'Đội 17', use: 'validateVideoFile/runPipelineFromTake/pose3D/depthQuality', fns: ['validateVideoFile', 'probeVideoMeta', 'runPipelineFromTake', 'checkMediaPipe', 'pose3D'] },
    { key: 'MOCAPEDIT', file: '137_mocapedit.js', team: 'Đội 18', use: 'detectIssues/cleanupPipeline/retargetPipeline/trackActors', fns: ['detectIssues', 'cleanupPipeline', 'retargetPipeline', 'trackActors'] },
    { key: 'QATEST', file: '127_qatest.js', team: 'Đội 14', use: 'runJsTests/parseRigclaudeJson/PYODIDE', fns: ['runJsTests', 'parseRigclaudeJson', 'PYODIDE', 'selfCheck'] },
    { key: 'QAREPAIR', file: '129_qarepair.js', team: 'Đội 15', use: 'registerTestEngine/runTests/retestAfterRepair', fns: ['registerTestEngine', 'listTestEngines', 'runTests', 'retestAfterRepair'] }
  ];
  function reuseStatus() {
    return REUSE_MAP.map(function (m) {
      const mod = has(m.key);
      const fns = {};
      m.fns.forEach(function (fn) { fns[fn] = !!(mod && mod[fn] !== undefined); }); // hàm hoặc object (PYODIDE) đều tính là có
      const have = m.fns.filter(function (fn) { return fns[fn]; }).length;
      return { key: m.key, file: m.file, team: m.team, use: m.use, present: !!mod,
        fns: fns, status: !mod ? 'THIEU' : (have === m.fns.length ? 'DU' : 'THIEU-' + (m.fns.length - have) + '-HAM') };
    });
  }
  /* Kế hoạch chụp: ưu tiên QACAP.buildCapturePlan (123); thiếu thì dùng frameSet nội bộ. */
  function capturePlan(sc, anim, opts) {
    const QC = has('QACAP');
    if (QC && typeof QC.buildCapturePlan === 'function') {
      try { const p = QC.buildCapturePlan(sc, anim, opts || {}); return { via: 'QACAP.buildCapturePlan (123)', plan: p }; }
      catch (e) { return { via: 'QACAP.buildCapturePlan (123) — LỖI, fallback frameSet', error: e.message, plan: null }; }
    }
    const fs = frameSet(anim ? anim.n : 0, (opts && opts.mode) || 'selected', opts || {});
    return { via: 'MOCAPIO.frameSet (QACAP 123 chưa nạp)', plan: { ok: true, frames: fs.frames.map(function (f) { return { frame: f }; }), totalShots: fs.frames.length } };
  }
  /* Map nguồn/đầu ra 22.16 của 139 sang QAVIDEO mode/format (131) + newSession. */
  const REC_MODE_MAP = { character: 'character', skeleton: 'skeleton', 'side-by-side': 'sidebyside', 'original-preview': 'sidebyside', trajectory: 'trajectory', physics: 'physics', 'before-after': 'before', full: 'entire', range: 'range' };
  const REC_FORMAT_MAP = { webm: 'webm', pngseq: 'pngseq', mp4: 'mp4', mov: 'mov', gif: 'gif' };
  function qavideoSession(clip, opts) {
    opts = opts || {};
    const QV = has('QAVIDEO');
    if (!QV) return { ok: false, via: 'QAVIDEO (131) chưa nạp', reason: 'QAVIDEO chưa nạp — dùng MediaRecorder/PNG Sequence nội bộ ở 140 (fallback).' };
    const mode = REC_MODE_MAP[opts.source] || null;
    if (!mode) return { ok: false, via: 'QAVIDEO (131)', reason: 'Nguồn "' + opts.source + '" không có mode QAVIDEO (Original Video quay thẻ <video>, không qua viewport canvas).' };
    const format = REC_FORMAT_MAP[opts.output] || 'webm';
    const r = QV.newSession({ clip: clip, mode: mode, format: format, resolution: '1080p',
      fps: opts.fps || 30, startFrame: opts.startFrame || 0,
      endFrame: (opts.endFrame != null ? opts.endFrame : (clip ? clip.n - 1 : 0)),
      camera: 'current', background: 'current', quality: 'high' });
    if (!r.ok) return { ok: false, via: 'QAVIDEO.newSession (131)', missing: r.missing, session: r.session };
    return { ok: true, via: 'QAVIDEO.newSession (131)', session: r.session, mode: mode, format: format };
  }
  /* Cleanup: ưu tiên MOCAPEDIT.cleanupPipeline (137); thiếu thì MOCAPX.cleanupAll (107). */
  function cleanupViaEdit(sc, anim, opts) {
    const ME = has('MOCAPEDIT');
    if (ME && typeof ME.cleanupPipeline === 'function') {
      try { const r = ME.cleanupPipeline(sc, anim, opts || {}); return { via: 'MOCAPEDIT.cleanupPipeline (137)', result: r }; }
      catch (e) { return { via: 'MOCAPEDIT.cleanupPipeline (137) — LỖI', ok: false, error: e.message }; }
    }
    const MX = has('MOCAPX');
    if (MX && typeof MX.cleanupAll === 'function') {
      try { const r = MX.cleanupAll(sc, anim, opts || {}); return { via: 'MOCAPX.cleanupAll (107)', result: r }; }
      catch (e) { return { via: 'MOCAPX.cleanupAll (107) — LỖI', ok: false, error: e.message }; }
    }
    return { via: 'không có', ok: false, error: 'Thiếu cả MOCAPEDIT (137) lẫn MOCAPX (107) — không làm sạch được.' };
  }

  /* ================= PYTHON RETEST ENGINE (RigClaude 730 luật) =================
     Bối cảnh: retest mặc định của QAREPAIR (129) dùng engine JS 'js-qa-v1'
     (SOLVE.quality + detector nội bộ). Đội 15 mở cổng registerTestEngine(name, fn)
     với fn(sc, anim) → {rows:[{group,name,value,status,detail}], pass, fail, warn};
     runTests() gọi mọi engine thêm và gắn tiền tố 'EXT:' + name.
     Engine Python ở đây KHÔNG chạy Python đồng bộ trong fn (Pyodide/CPython là
     bất đồng bộ / ngoài trình duyệt) — fn trả hàng từ KẾT QUẢ PYTHON THẬT đã
     ingest (JSON của rigclaude_test.py chạy bằng CPython, hoặc Pyodide qua
     QATEST.PYODIDE). Chưa có kết quả cho clip thì trả đúng 1 hàng INFO, không
     bịa PASS/FAIL. Đăng ký 1 lần duy nhất (guard). */
  const PY_ENGINE = { id: 'rigclaude-pyodide', version: '0.26.4', rules: 730,
    source: '~/workspace/Blender-studio64/scripts/rigclaude_test.py',
    cpython: 'python3 rigclaude_test.py <file.glb> --json <report.json> [--fbx <file.fbx>]' };
  let pyRegistered = false;
  let lastPyRun = null; // {file, score, counts, items, at, via}
  function parseRigclaudeReport(data) {
    const QT = has('QATEST');
    if (QT && typeof QT.parseRigclaudeJson === 'function') {
      try { return QT.parseRigclaudeJson(data); } catch (e) { /* rơi xuống parser nội bộ */ }
    }
    const rep = Array.isArray(data) ? data[0] : data;
    if (!rep || !Array.isArray(rep.items)) return { ok: false, error: 'JSON không phải báo cáo RigClaude (thiếu items)' };
    const counts = { PASS: 0, WARN: 0, FAIL: 0, INFO: 0 };
    const items = rep.items.map(function (it) {
      if (counts[it.status] != null) counts[it.status]++;
      return { id: it.id, group: it.group, name: it.name, status: it.status,
        value: String(it.value == null ? '' : it.value), detail: it.detail || '', clip: it.clip || '' };
    });
    return { ok: true, file: rep.file || '', score: rep.score, counts: counts, items: items };
  }
  function ingestRigclaudeJson(data, via) {
    const p = parseRigclaudeReport(data);
    if (!p.ok) return p;
    lastPyRun = { file: p.file || '', score: p.score, counts: p.counts, items: p.items,
      at: new Date().toISOString(), via: via || 'CPython rigclaude_test.py' };
    return { ok: true, file: lastPyRun.file, score: lastPyRun.score, counts: lastPyRun.counts,
      items: lastPyRun.items.length, via: lastPyRun.via };
  }
  function pythonRetestRows(sc, anim) {
    const name = anim ? (anim.name || '') : '';
    const run = lastPyRun;
    if (!run) return { rows: [{ group: 'PY', name: 'RigClaude Python (730 luật)', value: 'chưa có kết quả',
      status: 'INFO', detail: 'Chưa ingest JSON RigClaude cho clip này — chạy CPython: ' + PY_ENGINE.cpython + ' rồi import JSON ở tab Mocap Studio §8 (hoặc chạy Pyodide ở tab Python QA).' }],
      pass: 0, fail: 0, warn: 0 };
    const items = run.items.filter(function (it) { return !it.clip || !name || it.clip === name || run.file === name; });
    const use = items.length ? items : run.items;
    const rows = use.map(function (it) {
      return { group: 'PY:' + (it.group || '?'), name: (it.id || '') + ' — ' + (it.name || ''),
        value: it.value, status: it.status, detail: (it.detail || '') + (items.length ? '' : ' (không khớp tên clip — dùng toàn bộ report ' + run.file + ')') };
    });
    let pass = 0, fail = 0, warn = 0;
    rows.forEach(function (r) { if (r.status === 'PASS') pass++; else if (r.status === 'FAIL') fail++; else if (r.status === 'WARN') warn++; });
    return { rows: rows, pass: pass, fail: fail, warn: warn,
      note: 'Từ lần chạy Python thật: ' + run.file + ' · điểm ' + run.score + ' · ' + run.via + ' · ' + run.at };
  }
  function registerPythonEngine(QAREPAIR) {
    const QR = QAREPAIR || has('QAREPAIR');
    if (!QR || typeof QR.registerTestEngine !== 'function')
      return { ok: false, error: 'QAREPAIR (129) chưa nạp — chưa đăng ký được engine Python.' };
    if (pyRegistered) return { ok: true, name: PY_ENGINE.id, already: true, note: 'Đã đăng ký trước đó (chỉ đăng ký 1 lần).' };
    const r = QR.registerTestEngine(PY_ENGINE.id, function (sc, anim) { return pythonRetestRows(sc, anim); });
    if (r && r.ok) pyRegistered = true;
    return { ok: !!(r && r.ok), name: PY_ENGINE.id, engines: r ? r.engines : 0,
      note: 'Engine Python đã cắm vào QAREPAIR.runTests/retestAfterRepair — hàng Python có tiền tố EXT:rigclaude-pyodide.' };
  }
  function pythonEngineStatus() {
    const QT = has('QATEST');
    const py = { available: false, loaded: false, version: '0.26.4', note: '' };
    if (QT && QT.PYODIDE && typeof QT.PYODIDE.status === 'function') {
      try { const s = QT.PYODIDE.status(); py.available = !!s.available; py.loaded = !!s.loaded; py.note = s.note || ''; }
      catch (e) { py.note = 'PYODIDE.status lỗi: ' + e.message; }
    } else py.note = 'QATEST (127) chưa nạp — không kiểm được Pyodide.';
    return { id: PY_ENGINE.id, rules: PY_ENGINE.rules, version: PY_ENGINE.version,
      registered: pyRegistered, pyodide: py, lastRun: lastPyRun ? { file: lastPyRun.file, score: lastPyRun.score, counts: lastPyRun.counts, at: lastPyRun.at, via: lastPyRun.via } : null };
  }

  /* ================= SELF-CHECK (theo mẫu 107/109) ================= */
  function selfCheck() {
    const checks = [];
    const row = function (name, st, value, detail) {
      checks.push({ name: name, st: st, value: String(value), detail: detail || '' });
    };
    try { row('22.11 · layout 4 vùng đủ panel', regions().length === 4 ? 'PASS' : 'FAIL', regions().join(','),
      'left ' + panelsOf('left').length + ' · center ' + panelsOf('center').length + ' · right ' + panelsOf('right').length + ' · bottom ' + panelsOf('bottom').length + ' panel'); }
    catch (e) { row('22.11 · layout 4 vùng', 'FAIL', e.message); }
    try {
      const fs = frameSet(48, 'every', {});
      row('22.15 · frameSet every 48f', fs.frames.length === 48 ? 'PASS' : 'FAIL', fs.frames.length + ' frame');
      const er = frameSet(48, 'error', { errorFrames: [{ frame: 5, reason: 'trượt' }, { frame: 5, reason: 'trùng' }, { frame: 60, reason: 'ngoài range' }] });
      row('22.15 · frameSet error lọc trùng/ngoài range', er.frames.length === 1 && er.frames[0] === 5 ? 'PASS' : 'FAIL', er.frames.join(','));
      const cs = contactSheetLayout(10, 4);
      row('22.15 · contactSheet 10 ô / 4 cột', cs.rows === 3 && cs.cells.length === 10 ? 'PASS' : 'FAIL', cs.cols + ' cột × ' + cs.rows + ' dòng');
      const cn = compareNumbers({ meanDeg: 10, worstMaxRunMm: 40 }, { meanDeg: 4, worstMaxRunMm: 12 });
      row('22.15 · compareNumbers delta', cn.length === 2 && cn[0].delta === -6 && cn[0].improved ? 'PASS' : 'FAIL', cn.length + ' chỉ số');
      const html = htmlReport({ title: 'T', clip: 'Walk', fps: 30, frames: 48, compareRows: cn, notes: ['n1'] });
      row('22.15 · htmlReport chứa bảng + ghi chú', html.indexOf('<table>') >= 0 && html.indexOf('n1') >= 0 ? 'PASS' : 'FAIL', html.length + ' ký tự');
    } catch (e) { row('22.15 · frame/review', 'FAIL', e.message); }
    try {
      row('22.16 · 10 nguồn ghi + 5 đầu ra', RECORD_SOURCES.length === 10 && RECORD_OUTPUTS.length === 5 ? 'PASS' : 'FAIL',
        RECORD_SOURCES.length + ' nguồn · ' + RECORD_OUTPUTS.length + ' đầu ra');
      const ff = ffmpegCommand({ dir: 'frames', fps: 30, out: 'review.mp4', format: 'mp4' });
      row('22.16 · ffmpegCommand MP4', ff.indexOf('libx264') >= 0 && ff.indexOf('frame_%04d.png') >= 0 ? 'PASS' : 'FAIL', ff);
      const sup = recorderSupport();
      row('22.16 · recorderSupport không ném lỗi (Node)', 'PASS', 'supported=' + sup.supported + ' — ' + sup.reason);
    } catch (e) { row('22.16 · recording', 'FAIL', e.message); }
    try {
      const v = glbValidation({ joints: 27, boneNames: ['Hips', 'Spine'], tracks: 27, quatsOk: true, fps: 30, durationSec: 1.6, textures: 0, skinWeightsOk: true });
      row('22.12 · glbValidation 8 mục', v.checks.length === 8 && v.fail === 0 ? 'PASS' : 'FAIL', v.verdict);
      const job = fbxJobSpec({ fps: 60, leafBones: false });
      row('22.13 · fbxJobSpec mặc định + ghi đè', job.fps === 60 && job.leafBones === false && job.fbxVersion === 'FBX7400' ? 'PASS' : 'FAIL', JSON.stringify(job).slice(0, 80));
      let threw = false;
      try { fbxJobSpec({ startFrame: 10, endFrame: 5 }); } catch (e2) { threw = true; }
      row('22.13 · fbxJobSpec từ chối end < start', threw ? 'PASS' : 'FAIL', threw ? 'ném lỗi đúng' : 'không ném lỗi');
      const g = gradePipelineReport({ validate: [{ name: 'a', status: 'PASS' }, { name: 'b', status: 'FAIL' }] });
      row('22.13 · gradePipelineReport đếm PASS/FAIL', g.pass === 1 && g.fail === 1 && !g.ok ? 'PASS' : 'FAIL', g.verdict);
    } catch (e) { row('22.12–22.13 · GLB/FBX', 'FAIL', e.message); }
    try {
      const ws = workflowSummary();
      row('Part 23 · workflow 18 bước', ws.total === 18 ? 'PASS' : 'FAIL', ws.text);
      const ac = acceptanceSummary();
      row('22.18 · 18 tiêu chí chấp nhận', ac.total === 18 ? 'PASS' : 'FAIL', ac.text);
      row('22.18 · tiêu chí 18 = CHƯA (project save)', ACCEPTANCE[17].status === 'CHUA' ? 'PASS' : 'FAIL', ACCEPTANCE[17].name + ' — ' + ACCEPTANCE[17].status);
    } catch (e) { row('Part 23 / 22.18', 'FAIL', e.message); }
    try {
      const mp = mpStatus();
      row('MediaPipe · mpStatus báo trạng thái thật', 'PASS', mp.implemented ? ('có MOCAP ' + (mp.version || '?')) : 'MOCAPX chưa nạp / chưa có');
    } catch (e) { row('MediaPipe · mpStatus', 'FAIL', e.message); }
    try {
      const rs = reuseStatus();
      rs.forEach(function (m) {
        row('Dùng lại · ' + m.key + ' (' + m.file + ', ' + m.team + ')', m.status === 'DU' ? 'PASS' : 'FAIL', m.status, m.use);
      });
    } catch (e) { row('Dùng lại · reuseStatus', 'FAIL', e.message); }
    // Save/restore lastPyRun + pyRegistered: selfCheck không được làm bẩn
    // lần ingest/đăng ký thật của phiên làm việc.
    const savedRun = lastPyRun, savedReg = pyRegistered;
    pyRegistered = false;
    try {
      // Đăng ký engine Python lên stub QAREPAIR + ingest report tổng hợp, rồi
      // gọi fn như QAREPAIR.runTests sẽ gọi — kiểm đúng cổng registerTestEngine.
      let captured = null;
      const stub = { registerTestEngine: function (name, fn) { captured = { name: name, fn: fn }; return { ok: true, name: name, engines: 1 }; } };
      const ing = ingestRigclaudeJson([{ file: 'walk_tripo.glb', score: 84, items: [
        { id: 'S.valid', group: 'S', name: 'Cấu trúc glTF', status: 'PASS', value: '0 lỗi', detail: '', clip: 'Mocap' },
        { id: 'A.slide', group: 'A', name: 'Trượt chân', status: 'FAIL', value: '14.79%', detail: '', clip: 'Mocap' } ] }], 'selfCheck tổng hợp');
      row('Python engine · ingest report tổng hợp', ing.ok && ing.counts.FAIL === 1 ? 'PASS' : 'FAIL', ing.ok ? ('điểm ' + ing.score + ' · ' + ing.counts.PASS + ' PASS / ' + ing.counts.FAIL + ' FAIL') : (ing.error || '?'));
      const reg = registerPythonEngine(stub);
      row('Python engine · registerTestEngine("rigclaude-pyodide")', reg.ok && captured && captured.name === 'rigclaude-pyodide' ? 'PASS' : 'FAIL', reg.ok ? reg.name : (reg.error || '?'));
      const pr = captured ? captured.fn(null, { name: 'Mocap' }) : null;
      row('Python engine · fn(sc, anim) trả hàng Python thật', pr && pr.rows.length === 2 && pr.fail === 1 ? 'PASS' : 'FAIL', pr ? (pr.rows.length + ' hàng · ' + pr.fail + ' FAIL') : 'không gọi được fn');
      const pr2 = captured ? captured.fn(null, { name: 'ClipKhac' }) : null;
      row('Python engine · clip không khớp dùng toàn bộ report (ghi rõ)', pr2 && pr2.rows.length === 2 ? 'PASS' : 'FAIL', pr2 ? (pr2.rows.length + ' hàng') : '?');
      const reg2 = registerPythonEngine(stub);
      row('Python engine · đăng ký lần 2 không nhân đôi', reg2.ok && reg2.already === true ? 'PASS' : 'FAIL', reg2.already ? 'already=true' : 'đăng ký lại');
      lastPyRun = savedRun; pyRegistered = savedReg;
    } catch (e) { try { lastPyRun = savedRun; pyRegistered = savedReg; } catch (e2) { /* bỏ qua */ } row('Python engine · register/ingest', 'FAIL', e.message); }
    const pass = checks.filter(function (c) { return c.st === 'PASS'; }).length;
    return { checks: checks, pass: pass, fail: checks.length - pass };
  }
  function runTests(rows, row) {
    const r = selfCheck();
    r.checks.forEach(function (c) { rows.push(row('MOCAPIO', c.name, c.st, c.value, c.detail)); });
    rows.push(row('MOCAPIO', 'Mocap Studio (22.11/22.15/22.16/22.12–22.13/Part 23) · TỔNG',
      r.fail ? 'FAIL' : 'PASS', r.pass + ' PASS / ' + r.fail + ' FAIL', 'MOCAPIO.selfCheck()'));
  }

  return { VERSION, layoutSpec, regions, panelsOf,
    CAPTURE_MODES: CAPTURE_MODES, frameSet, contactSheetLayout, pngName, compareNumbers, htmlReport,
    recordSources, recordOutputs, recorderSupport, ffmpegCommand,
    GLB_OPTIONS: GLB_OPTIONS, glbValidation,
    fbxDefaults, fbxJobSpec, gradePipelineReport,
    workflow, workflowSummary, workflowDiagramText,
    acceptance, acceptanceSummary, mpStatus,
    reuseStatus, capturePlan, qavideoSession, cleanupViaEdit,
    PY_ENGINE: PY_ENGINE, ingestRigclaudeJson, pythonRetestRows,
    registerPythonEngine, pythonEngineStatus,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MOCAPIO = MOCAPIO;
