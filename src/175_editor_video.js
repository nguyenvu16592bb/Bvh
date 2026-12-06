"use strict";
/* ===================================================================================
   175_editor_video.js — MOTION EDITOR: VIDEO OVERLAY + 14-TAB UI (§11 + §20)
   Đội 175/176 — vòng Video Mocap Studio (CaRong.html).
   Logic thuần + DOM có guard (chạy được Node để test, trừ phần chạm DOM/video).

   DÙNG LẠI (không viết lại, không sửa file gốc):
     - 103 TIMELINE: extractKeys/listMarkers (dope/graph data), createTransport
     - 104 TIMELINE_UI: PXF=7 — KHÔNG đổi; zoom ở đây chỉ áp cho mini-timeline
       của editor (xem § zoom), dope/graph gốc giữ nguyên hành vi.
     - 101 VIEWPORTPRO: ghostFrames/onion (mẫu overlay), SHORTCUTS (kiểm kê)
     - 65 SNAPSHOT: setOverlayImage/applyOverlay — mẫu lớp <img> phủ #gl
       (video overlay dưới đây làm theo đúng mẫu đó, với <video> thay <img>)
     - 131 QAVIDEO: composeSideBySide (ghep before/after), CAMERAS
     - 117 CORE: createCommands (mẫu) + EVENT_NAMES (không emit vì không có
       instance bus toàn cục nào trong trang — grep createBus: 0 lần dùng
       ngoài 117; ghi rõ, không tự bịa bus)
   BẪY (AUDIT-VIDEOMOCAP.md §4 — đã đọc):
     #1 KHÔNG gọi VIDMOCAPX.* (123/124 chết, không được nạp)
     #2 KHÔNG gọi 98.solveTwoBoneFixB (sai); module này không giải IK
     #3 Không giả lập AI — video overlay chỉ là ảnh tham chiếu, không claim
       detect/tracking; mọi nhãn "AI" đều không dùng cho thứ procedural
     #7 KHÔNG thêm panel full-height vào .cr-bottom; pane của 176 đi theo
       luồng tab/pane thường trong aside (như 136/138/158)
     #8 Không thêm CDN mới
   Mọi tác vụ nặng (đọc metadata video, ghép side-by-side) có progress + hủy
   qua AbortController (xem runSteps/loadVideoFile).
   Loader cho đội tích hợp (KHÔNG sửa CaRong.html bằng tay):
     { file: "src/175_editor_video.js", key: "EDITORVIDEO", label: "Motion Editor — Video Overlay + 14-tab UI (logic)" },
     { file: "src/176_ui_editor_video.js", key: null, label: "UI Motion Editor" },
   =================================================================================== */
const EDITORVIDEO = (() => {
  const VERSION = '1.0.0';
  const PANEL_ID = 'p-editorvideo', TAB_ID = 'editorvideo', TAB_LABEL = '🎬 Motion Editor';
  const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
  const A = () => (typeof window !== 'undefined' && window.BVHAPP) || null;
  const TL = () => (typeof TIMELINE !== 'undefined' && TIMELINE) ? TIMELINE : (A() && A().TIMELINE) || null;
  const QV = () => (typeof QAVIDEO !== 'undefined' && QAVIDEO) ? QAVIDEO : (A() && A().QAVIDEO) || null;
  const hasDoc = () => typeof document !== 'undefined' && document;

  /* ================= 14 TAB SPEC (§20) =================
     Gom/đổi tên theo 14 tab spec — KHÔNG phá 19 tab hiện có, KHÔNG đổi ID
     tab cũ: 14 tab spec là LỚP ĐIỀU HƯỚNG trong pane mới (176), mỗi tab map
     tới 1 tab đã có (bấm → mở đúng tab đó) hoặc tới pane này (chỉ
     Animation Editor là nhà mới). 'co' = đã có tab thật, 'moi' = chỉ có
     trong pane này. */
  const SPEC_TABS = [
    { id: 'home',            label: 'Home',             vi: 'Trang chính',        target: 'help',         status: 'co',  note: 'Tab Hướng dẫn hiện có' },
    { id: 'video-import',    label: 'Video Import',     vi: 'Nhập video',        target: 'videomocap',   status: 'co',  note: 'Tab 🎬 Video Mocap Studio (§22.2)' },
    { id: 'ai-analysis',     label: 'AI Analysis',      vi: 'Phân tích AI',      target: 'videomocap',   status: 'co',  note: 'Tab 🎬 Video Mocap Studio (§22.3) — "AI" ở đây là MediaPipe thật + luật, không giả lập' },
    { id: 'pose-tracking',   label: 'Pose Tracking',    vi: 'Theo dõi tư thế',   target: 'videomocap',   status: 'co',  note: 'Tab 🎬 Video Mocap Studio (§22.4)' },
    { id: 'reconstruction',  label: '3D Reconstruction', vi: 'Tái tạo 3D',       target: 'videomocap',   status: 'co',  note: 'Tab 🎬 Video Mocap Studio (§22.6–22.7) — 1 camera chỉ là ước tính, gắn depthMode' },
    { id: 'motion-capture',  label: 'Motion Capture',   vi: 'Thu chuyển động',   target: 'mocapx',       status: 'co',  note: 'Tab 🎥 Mocap & Retarget (108)' },
    { id: 'motion-cleanup',  label: 'Motion Cleanup',   vi: 'Làm sạch motion',   target: 'mocapedit',    status: 'co',  note: 'Tab 🧹 Mocap Cleanup (138)' },
    { id: 'retarget',        label: 'Retarget',         vi: 'Chuyển rig',        target: 'mocapx',       status: 'co',  note: 'Tab 🎥 Mocap & Retarget — retargetV2 delta-from-rest (107)' },
    { id: 'animation-editor', label: 'Animation Editor', vi: 'Sửa animation',    target: 'editorvideo',  status: 'moi', note: 'NHÀ MỚI — pane này (video overlay + split-view + timeline zoom)' },
    { id: 'physics',         label: 'Physics',          vi: 'Vật lý',            target: 'physics',      status: 'co',  note: 'Tab Vật lý hiện có (phân tích gần đúng, không phải mô phỏng thật)' },
    { id: 'frame-capture',   label: 'Frame Capture',    vi: 'Chụp frame',        target: 'qacap',        status: 'co',  note: 'Tab QA Capture (124_ui_qacapture)' },
    { id: 'python-qa',       label: 'Python QA',        vi: 'Kiểm Python QA',    target: 'qatest',       status: 'co',  note: 'Tab Python QA (128_ui_qatest)' },
    { id: 'video-render',    label: 'Video Render',     vi: 'Xuất video',        target: 'qastudio',     status: 'co',  note: 'QA Video Recorder (132) mount trong tab QA Studio — không có tab riêng' },
    { id: 'export',          label: 'Export',           vi: 'Xuất file',         target: 'exportx',      status: 'co',  note: 'Tab 📦 Xuất Pro (110)' },
  ];
  /* ID tab đã biết — chụp nhanh 2026-12-06: 17 nút tĩnh trong #tabs của
     CaRong.html + 41 data-t động do các UI module tự thêm (grep toàn src/
     theo 3 mẫu: gán dataset.t bằng literal, setAttribute data-t bằng
     literal, hoặc dùng biến TAB_ID thì đọc giá trị const). Ghi chú: audit ghi "19 tab" là SAI/thiếu —
     đếm thật ở trình duyệt mới là chuẩn (xem EDITORUI-REPORT.md).
     'qa' + 'vidmocap' là module chết (không được nạp) nhưng vẫn liệt kê
     để kiểm trùng ID. 'accurig' trùng cả tĩnh + động (97).
     Các vòng song song đang viết thêm tab (162 videoimport, 166 pose3d,
     168 multicam, 170 modelregistry, 180 projectsave — đã gộp vào đây
     ngày 2026-12-06; đội tích hợp đối chiếu lại khi merge). */
  const STATIC_TAB_IDS = ['src', 'rig', 'solve', 'exp', 'test', 'bone', 'skin', 'pose', 'def', 'adv',
    'help', 'carongio', 'accurig', 'cascadeur', 'physics', 'ai', 'qastudio'];
  const DYNAMIC_TAB_IDS = ['vppro', 'mocapx', 'exportx', 'analyzer', 'perf', 'qa', 'qacap', 'vidmocap',
    'qax', 'qadebug', 'qatest', 'qarepair', 'videomocap', 'mocapedit', 'mocapio', 'autoposefingers',
    'bvh', 'vp2', 'rigcheck', 'rigtest', 'import', 'aifix', 'skel2', 'skelai', 'import2', 'draco',
    'fbx2', 'snapshot', 'autogenmesh', 'weapons', 'mocapsim', 'armature', 'rigify', 'bvhx2',
    'riglearn', 'animedit',
    'videoimport', 'pose3d', 'multicam', 'modelregistry', 'projectsave'];
  const KNOWN_TAB_IDS = STATIC_TAB_IDS.concat(DYNAMIC_TAB_IDS);
  const KNOWN_PANEL_IDS = ['p-src', 'p-rig', 'p-solve', 'p-exp', 'p-test', 'p-bone', 'p-skin', 'p-pose',
    'p-def', 'p-adv', 'p-help', 'p-carongio', 'p-accurig', 'p-cascadeur', 'p-physics', 'p-ai',
    'p-qastudio', 'p-videomocap', 'p-mocapedit', 'p-animedit', 'p-mocapio', 'p-vppro', 'p-mocapx'];
  const specTabs = () => SPEC_TABS.map(t => ({ ...t }));
  const specTab = id => SPEC_TABS.find(t => t.id === id) || null;
  /* tab hiện có trong trang (đọc thật từ DOM khi có, nếu không thì dùng
     danh sách đã biết). Trả {ok, target, exists, isNewHome}. */
  function resolveSpecTab(id) {
    const t = specTab(id);
    if (!t) return { ok: false, error: 'không có tab spec: ' + id };
    let exists = null;
    if (hasDoc()) {
      const b = document.querySelector('#tabs button[data-t="' + t.target + '"]');
      exists = !!b;
    } else exists = KNOWN_TAB_IDS.indexOf(t.target) >= 0 || t.target === TAB_ID;
    return { ok: true, id: t.id, label: t.label, target: t.target, exists: exists, isNewHome: t.target === TAB_ID };
  }
  function validateSpecTabs() {
    const errs = [];
    if (SPEC_TABS.length !== 14) errs.push('SPEC_TABS phải đủ 14, đang có ' + SPEC_TABS.length);
    const ids = SPEC_TABS.map(t => t.id);
    if (new Set(ids).size !== ids.length) errs.push('SPEC_TABS trùng id');
    for (const t of SPEC_TABS) {
      if (t.target !== TAB_ID && KNOWN_TAB_IDS.indexOf(t.target) < 0)
        errs.push('tab spec "' + t.id + '" map tới tab không có trong danh sách đã biết: ' + t.target);
    }
    if (KNOWN_TAB_IDS.indexOf(TAB_ID) >= 0) errs.push('TAB_ID "' + TAB_ID + '" TRÙNG tab cũ');
    if (KNOWN_PANEL_IDS.indexOf(PANEL_ID) >= 0) errs.push('PANEL_ID "' + PANEL_ID + '" TRÙNG panel cũ');
    return { ok: errs.length === 0, errors: errs, total: SPEC_TABS.length,
      mapped: SPEC_TABS.filter(t => t.status === 'co').length, newHome: SPEC_TABS.filter(t => t.status === 'moi').length };
  }

  /* ================= VIDEO OVERLAY (§11) =================
     Mẫu SNAPSHOT.setOverlayImage (65): lớp phủ nằm trong .vp, chèn ngay sau
     canvas #gl, position:absolute, pointer-events:none, z-index 0 — chỉ khác
     là <video> thay <img>. Video CHỈ ĐỂ ĐỐI CHIẾU: không sửa clip, không ghi
     đè file gốc (đọc qua URL.createObjectURL, không upload). */
  const VIDEO_EXT = /\.(mp4|mov|webm|mkv|avi|m4v)$/i;
  const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;
  function validateVideoFile(name, size, type) {
    const n = String(name || '');
    const typeOk = type ? String(type).indexOf('video/') === 0 : false;
    if (!VIDEO_EXT.test(n) && !typeOk)
      return { ok: false, error: 'File "' + n + '" không phải video (cần .mp4/.mov/.webm/.mkv/.avi).' };
    if (size != null && size > MAX_VIDEO_BYTES)
      return { ok: false, error: 'Video quá lớn (> 2 GB) — cắt ngắn trước khi đối chiếu.' };
    const warns = [];
    if (/\.(mkv|avi)$/i.test(n)) warns.push('MKV/AVI có thể không phát được trong trình duyệt (codec) — nên dùng MP4/WebM.');
    return { ok: true, name: n, sizeMB: size != null ? +(size / 1048576).toFixed(1) : null, warns: warns,
      note: 'Video chỉ đọc để đối chiếu — file gốc không bị ghi đè.' };
  }
  function createOverlayState() {
    return { enabled: false, src: null, name: '', opacity: 0.55, scale: 0.8, flip: false,
      x: 50, y: 50, sync: 'video-follows-clip', offsetFrames: 0, videoFps: 30, clipFps: 30,
      videoW: 0, videoH: 0, durationSec: 0 };
  }
  /* đổi opts có clamp + báo lỗi từng field (thuần — test được Node) */
  function setOverlayOpts(st, o) {
    o = o || {};
    const errs = [];
    if (typeof o.opacity === 'number') st.opacity = clampN(o.opacity, 0, 1); else if (o.opacity !== undefined) errs.push('opacity phải là số');
    if (typeof o.scale === 'number') st.scale = clampN(o.scale, 0.1, 3); else if (o.scale !== undefined) errs.push('scale phải là số');
    if (typeof o.flip === 'boolean') st.flip = o.flip; else if (o.flip !== undefined) errs.push('flip phải là boolean');
    if (typeof o.enabled === 'boolean') st.enabled = o.enabled; else if (o.enabled !== undefined) errs.push('enabled phải là boolean');
    if (typeof o.x === 'number') st.x = clampN(o.x, 0, 100); else if (o.x !== undefined) errs.push('x phải là số');
    if (typeof o.y === 'number') st.y = clampN(o.y, 0, 100); else if (o.y !== undefined) errs.push('y phải là số');
    if (typeof o.sync === 'string') {
      if (['video-follows-clip', 'clip-follows-video', 'off'].indexOf(o.sync) >= 0) st.sync = o.sync;
      else errs.push('sync phải là video-follows-clip/clip-follows-video/off');
    }
    if (typeof o.offsetFrames === 'number') st.offsetFrames = Math.round(clampN(o.offsetFrames, -10000, 10000));
    else if (o.offsetFrames !== undefined) errs.push('offsetFrames phải là số');
    if (typeof o.videoFps === 'number' && o.videoFps > 0) st.videoFps = o.videoFps; else if (o.videoFps !== undefined) errs.push('videoFps phải > 0');
    if (typeof o.clipFps === 'number' && o.clipFps > 0) st.clipFps = o.clipFps; else if (o.clipFps !== undefined) errs.push('clipFps phải > 0');
    return { ok: errs.length === 0, errors: errs, state: st };
  }
  /* frame clip -> giây trong video (cộng offset); giây video -> frame clip */
  function frameToVideoTime(frame, videoFps, offsetFrames) {
    const f = Math.max(0, Math.round(frame) + (offsetFrames || 0));
    return f / (videoFps > 0 ? videoFps : 30);
  }
  function videoTimeToFrame(t, clipFps, offsetFrames) {
    return Math.max(0, Math.round(t * (clipFps > 0 ? clipFps : 30)) - (offsetFrames || 0));
  }
  const clampFrame = (f, n) => Math.max(0, Math.min((n || 1) - 1, Math.round(f)));
  /* hình học lớp phủ — đúng công thức SNAPSHOT.applyOverlay: rộng =
     scale*100% viewport, tâm ở (x%, y%), translate(-50%,-50%) */
  function overlayGeometry(st) {
    return { leftPct: st.x, topPct: st.y, widthPct: st.scale * 100,
      aspect: (st.videoW && st.videoH) ? +(st.videoW / st.videoH).toFixed(3) : null,
      transform: 'translate(-50%,-50%) scaleX(' + (st.flip ? -1 : 1) + ')', opacity: st.opacity };
  }
  /* ---- DOM: lớp <video> phủ viewport (guard Node) ---- */
  let videoEl = null, videoUrl = null;
  function ensureVideoEl() {
    if (videoEl) return videoEl;
    if (!hasDoc()) return null;
    const cv = document.getElementById('gl');
    if (!cv || !cv.parentNode) return null;
    const el = document.createElement('video');
    el.id = 'edVideoOverlay';
    el.muted = true; el.playsInline = true; el.loop = true; el.preload = 'metadata';
    el.setAttribute('aria-label', 'Video tham chiếu (overlay — chỉ để đối chiếu, không sửa clip)');
    el.style.cssText = 'position:absolute;display:none;max-width:none;pointer-events:none;user-select:none;z-index:0;background:#000';
    cv.parentNode.insertBefore(el, cv.nextSibling);
    videoEl = el;
    return el;
  }
  function applyVideoOverlay(st) {
    const el = ensureVideoEl();
    if (!el) return { ok: false, reason: 'Không có document/viewport (Node) hoặc chưa có canvas #gl' };
    const g = overlayGeometry(st);
    if (st.src && el.getAttribute('data-src') !== st.src) { el.src = st.src; el.setAttribute('data-src', st.src); }
    el.style.display = st.enabled && st.src ? '' : 'none';
    el.style.opacity = String(g.opacity);
    el.style.left = g.leftPct + '%'; el.style.top = g.topPct + '%';
    el.style.width = g.widthPct + '%'; el.style.height = 'auto';
    el.style.transform = g.transform;
    return { ok: true, geometry: g };
  }
  function getVideoEl() { return videoEl; }
  function clearVideoOverlay(st) {
    if (videoUrl) { try { URL.revokeObjectURL(videoUrl); } catch (e) {} videoUrl = null; }
    if (st) { st.src = null; st.name = ''; st.enabled = false; st.videoW = 0; st.videoH = 0; st.durationSec = 0; }
    if (videoEl) { try { videoEl.removeAttribute('src'); videoEl.load(); } catch (e) {} videoEl.style.display = 'none'; }
    return { ok: true };
  }
  /* Đọc file video: progress (0→1) + hủy qua AbortSignal. Chỉ đọc metadata,
     không decode toàn bộ video (nhanh, không nặng). */
  function loadVideoFile(file, onProgress, signal) {
    return new Promise(function (resolve) {
      if (!hasDoc() || typeof URL === 'undefined' || !URL.createObjectURL) {
        resolve({ ok: false, reason: 'Cần trình duyệt — Node không đọc file video' }); return;
      }
      if (!file) { resolve({ ok: false, reason: 'Chưa chọn file video.' }); return; }
      const v = validateVideoFile(file.name, file.size, file.type);
      if (!v.ok) { resolve({ ok: false, reason: v.error }); return; }
      if (signal && signal.aborted) { resolve({ ok: false, cancelled: true }); return; }
      const url = URL.createObjectURL(file);
      const vid = document.createElement('video');
      vid.preload = 'metadata'; vid.muted = true; vid.playsInline = true;
      let done = false;
      const finish = function (r) {
        if (done) return; done = true;
        try { vid.removeAttribute('src'); vid.load(); } catch (e) {}
        resolve(r);
      };
      const onAbort = function () { try { URL.revokeObjectURL(url); } catch (e) {} finish({ ok: false, cancelled: true }); };
      if (signal && signal.addEventListener) signal.addEventListener('abort', onAbort, { once: true });
      if (onProgress) { try { onProgress(0, 1, 'Đang đọc metadata…'); } catch (e) {} }
      vid.onloadedmetadata = function () {
        const meta = { durationSec: vid.duration || 0, width: vid.videoWidth || 0, height: vid.videoHeight || 0 };
        if (onProgress) { try { onProgress(1, 1, 'Đã đọc metadata'); } catch (e) {} }
        finish({ ok: true, url: url, name: file.name, size: file.size, meta: meta,
          warns: v.warns, note: 'URL.createObjectURL — file gốc không bị ghi đè, chỉ đọc.' });
      };
      vid.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (e) {}
        finish({ ok: false, reason: 'Không đọc được video (codec không hỗ trợ hoặc file hỏng).' });
      };
      vid.src = url;
    });
  }
  /* Chụp 1 frame video hiện tại thành data URL PNG (để ghép side-by-side). */
  function captureVideoFrame(el) {
    if (!hasDoc()) return { ok: false, reason: 'Cần trình duyệt (canvas 2D) — Node không chụp được frame video' };
    const v = el || videoEl;
    if (!v || !v.videoWidth || v.readyState < 2)
      return { ok: false, reason: 'Video chưa sẵn sàng (chưa có metadata/frame).' };
    try {
      const c = document.createElement('canvas');
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      return { ok: true, url: c.toDataURL('image/png'), width: c.width, height: c.height, timeSec: v.currentTime };
    } catch (e) { return { ok: false, reason: 'Chụp frame video lỗi: ' + e.message }; }
  }
  /* Đồng bộ: đặt currentTime của video theo frame clip (chỉ tua khi lệch
     hơn nửa frame để tránh giật). */
  function syncVideoToClip(el, frame, st) {
    const v = el || videoEl;
    if (!v || !v.duration) return { ok: false, reason: 'Chưa có video overlay' };
    const t = frameToVideoTime(frame, st.videoFps, st.offsetFrames);
    const target = clampN(t, 0, Math.max(0, v.duration - 0.001));
    if (Math.abs(v.currentTime - target) > 1 / (2 * (st.videoFps || 30))) {
      try { v.currentTime = target; } catch (e) { return { ok: false, reason: 'Không tua được video: ' + e.message }; }
    }
    return { ok: true, frame: Math.round(frame), timeSec: +target.toFixed(3) };
  }
  function syncClipToVideo(el, st) {
    const v = el || videoEl;
    if (!v || !isFinite(v.currentTime)) return { ok: false, reason: 'Chưa có video overlay' };
    return { ok: true, frame: videoTimeToFrame(v.currentTime, st.clipFps, st.offsetFrames), timeSec: +v.currentTime.toFixed(3) };
  }
  /* Hook tua video theo clip mỗi tick (đăng ký 1 lần vào S.hooks như 104). */
  let _syncHook = null;
  function installSyncHook(getState) {
    const a = A();
    if (!a || !a.S || !Array.isArray(a.S.hooks)) return { ok: false, reason: 'Chưa có S.hooks (trang chưa nạp xong 12_ui.js)' };
    if (_syncHook) return { ok: false, reason: 'Hook đồng bộ video đã gắn rồi' };
    _syncHook = function (f) {
      try {
        const st = getState ? getState() : null;
        if (!st || !st.enabled || st.sync !== 'video-follows-clip' || !videoEl || !videoEl.src) return;
        if (a.S.playing) syncVideoToClip(videoEl, f, st);
      } catch (e) { /* hook không được làm hỏng tick chính */ }
    };
    a.S.hooks.push(_syncHook);
    return { ok: true };
  }
  function uninstallSyncHook() {
    const a = A();
    if (!_syncHook || !a || !a.S || !Array.isArray(a.S.hooks)) return { ok: false, reason: 'Chưa gắn hook' };
    const i = a.S.hooks.indexOf(_syncHook);
    if (i >= 0) a.S.hooks.splice(i, 1);
    _syncHook = null;
    return { ok: true };
  }

  /* ================= SPLIT-VIEW / SIDE-BY-SIDE (§11) =================
     Split-view trực tiếp trong editor: nửa trái = video tham chiếu, nửa phải
     = viewport 3D (canvas hiện có, không vẽ lại). Divider kéo được.
     Side-by-side tĩnh: frame video hiện tại + snapshot viewport, ghép bằng
     QAVIDEO.composeSideBySide (131) — dùng lại, không viết lại canvas 2-up. */
  function createSplitState() {
    return { mode: 'none', split: 0.5, orientation: 'vertical', left: 'video', right: '3d' };
  }
  function setSplitMode(st, mode) {
    if (['none', 'overlay', 'split'].indexOf(mode) < 0) return { ok: false, error: 'mode phải là none/overlay/split' };
    st.mode = mode; return { ok: true, mode: mode };
  }
  function setSplit(st, v) {
    st.split = clampN(+v, 0.1, 0.9);
    return { ok: true, split: st.split };
  }
  /* hình học split (thuần): video chiếm split*100% bề rộng viewport */
  function splitGeometry(st, vw, vh) {
    const s = clampN(st.split, 0.1, 0.9);
    const vx = Math.round(vw * s);
    return { split: s, video: { left: 0, top: 0, width: vx, height: vh },
      dividerX: vx, three: { left: vx, top: 0, width: vw - vx, height: vh } };
  }
  let dividerEl = null;
  function ensureDividerEl() {
    if (dividerEl) return dividerEl;
    if (!hasDoc()) return null;
    const cv = document.getElementById('gl');
    if (!cv || !cv.parentNode) return null;
    const el = document.createElement('div');
    el.id = 'edSplitDivider';
    el.title = 'Kéo để đổi tỉ lệ split-view';
    el.style.cssText = 'position:absolute;top:0;bottom:0;width:6px;margin-left:-3px;background:#f80;opacity:.85;cursor:ew-resize;display:none;z-index:2';
    cv.parentNode.insertBefore(el, cv.nextSibling);
    dividerEl = el;
    return el;
  }
  /* Áp split-view lên DOM: overlay = video căn giữa (như SNAPSHOT);
     split = video ép vào nửa trái + divider hiện. Trả {ok:false} ở Node. */
  function applySplitView(ovSt, spSt) {
    if (!hasDoc()) return { ok: false, reason: 'Cần trình duyệt — Node không áp split-view' };
    const el = ensureVideoEl();
    const dv = ensureDividerEl();
    if (!el || !dv) return { ok: false, reason: 'Không tìm thấy viewport (.vp / #gl)' };
    const vp = el.parentNode;
    const vw = (vp && vp.clientWidth) || 800, vh = (vp && vp.clientHeight) || 600;
    if (spSt.mode === 'split' && ovSt.src) {
      const g = splitGeometry(spSt, vw, vh);
      el.style.display = '';
      el.style.left = '0'; el.style.top = '0';
      el.style.width = g.video.width + 'px'; el.style.height = g.video.height + 'px';
      el.style.transform = 'none'; el.style.objectFit = 'contain';
      el.style.opacity = String(ovSt.opacity);
      dv.style.display = '';
      dv.style.left = g.dividerX + 'px';
      return { ok: true, mode: 'split', geometry: g };
    }
    dv.style.display = 'none';
    return applyVideoOverlay(ovSt);
  }
  /* Ghép ảnh so sánh: frame video + snapshot viewport (VIEW.drawWith).
     Dùng lại QAVIDEO.composeSideBySide; hủy được giữa chừng qua signal
     (race — bản thân compose không có abort nên hủy chỉ ngăn nhận kết quả). */
  function composeEditorSideBySide(urlVideo, urlViewport, labelA, labelB, signal) {
    const qv = QV();
    if (!qv || typeof qv.composeSideBySide !== 'function')
      return Promise.resolve({ ok: false, reason: 'Chưa có QAVIDEO.composeSideBySide (cần src/131_qavideo.js).' });
    if (signal && signal.aborted) return Promise.resolve({ ok: false, cancelled: true });
    const p = qv.composeSideBySide(urlVideo, urlViewport, labelA, labelB);
    if (!signal) return p;
    return Promise.race([
      p,
      new Promise(function (res) { signal.addEventListener('abort', function () { res({ ok: false, cancelled: true }); }, { once: true }); }),
    ]);
  }
  function viewportSnapshot() {
    const a = A();
    if (!a || !a.VIEW) return { ok: false, reason: 'Chưa có VIEW (08_render.js).' };
    try {
      const url = a.VIEW.drawWith ? a.VIEW.drawWith({ url: true, dpr: 1 }) : a.VIEW.snapshot();
      if (!url || url.indexOf('data:image/png') !== 0)
        return { ok: false, reason: 'Canvas không trả về PNG (WebGL context có thể đã mất).' };
      return { ok: true, url: url };
    } catch (e) { return { ok: false, reason: 'Chụp viewport lỗi: ' + e.message }; }
  }

  /* ================= RESIZABLE / DOCKABLE PANEL (§20) =================
     Docked = pane nằm trong luồng tab/pane thường của aside (như 136).
     Undocked = pane dời vào 1 div fixed kiểu .cr-float (đã có sẵn trong
     CaRong.html:43-45) — KHÔNG thêm panel full-height vào .cr-bottom.
     GIỚI HẠN (ghi rõ): khi docked, bề rộng pane bị cột aside (400px trong
     grid 250px/1fr/400px) chặn — resize chỉ có hiệu lực đầy đủ khi undocked;
     chiều cao docked là auto theo nội dung (không ép full-height). */
  const PANEL_LS_KEY = 'bvh-editorvideo-panel-v1';
  function createPanelState() {
    return { width: 400, height: 0, docked: true, minW: 320, maxW: 900, minH: 200, maxH: 1200 };
  }
  function resizePanel(st, dw, dh) {
    st.width = clampN(st.width + (dw || 0), st.minW, st.maxW);
    if (dh) st.height = clampN((st.height || 400) + dh, st.minH, st.maxH);
    return { width: st.width, height: st.height, docked: st.docked };
  }
  function dockPanel(st) { st.docked = true; return { docked: true }; }
  function undockPanel(st) { st.docked = false; return { docked: false }; }
  function savePanelState(st) {
    try {
      if (typeof localStorage === 'undefined') return { ok: false, reason: 'không có localStorage (Node)' };
      localStorage.setItem(PANEL_LS_KEY, JSON.stringify({ width: st.width, height: st.height, docked: st.docked }));
      return { ok: true };
    } catch (e) { return { ok: false, reason: e.message }; }
  }
  function loadPanelState(st) {
    try {
      if (typeof localStorage === 'undefined') return { ok: false, reason: 'không có localStorage (Node)' };
      const raw = localStorage.getItem(PANEL_LS_KEY);
      if (!raw) return { ok: false, reason: 'chưa lưu trạng thái panel' };
      const s = JSON.parse(raw);
      if (typeof s.width === 'number') st.width = clampN(s.width, st.minW, st.maxW);
      if (typeof s.height === 'number') st.height = clampN(s.height, st.minH, st.maxH);
      if (typeof s.docked === 'boolean') st.docked = s.docked;
      return { ok: true, state: st };
    } catch (e) { return { ok: false, reason: e.message }; }
  }
  /* DOM: kéo-resize mép panel + dock/undock (guard Node). */
  let _floatWrap = null, _origParent = null, _origNext = null;
  function floatPanel(paneEl, st) {
    if (!hasDoc()) return { ok: false, reason: 'Cần trình duyệt — Node không dock/undock' };
    if (!paneEl) return { ok: false, reason: 'Chưa có pane editor' };
    if (!_floatWrap) {
      const w = document.createElement('div');
      w.id = 'edFloat';
      w.style.cssText = 'position:fixed;right:420px;top:64px;width:400px;max-height:62vh;overflow:auto;background:var(--panel,#141821);border:1px solid var(--line,#2a3140);border-radius:10px;z-index:20;display:none;box-shadow:0 8px 30px rgba(0,0,0,.5);padding:10px 12px 16px';
      document.body.appendChild(w);
      _floatWrap = w;
    }
    if (paneEl.parentNode !== _floatWrap) {
      _origParent = paneEl.parentNode; _origNext = paneEl.nextSibling;
      _floatWrap.appendChild(paneEl);
    }
    _floatWrap.style.display = 'block';
    _floatWrap.style.width = (st ? st.width : 400) + 'px';
    paneEl.style.display = 'block';
    return { ok: true, docked: false };
  }
  function dockPanelEl(paneEl) {
    if (!hasDoc()) return { ok: false, reason: 'Cần trình duyệt — Node không dock/undock' };
    if (!paneEl) return { ok: false, reason: 'Chưa có pane editor' };
    if (_origParent) {
      if (_origNext && _origNext.parentNode === _origParent) _origParent.insertBefore(paneEl, _origNext);
      else _origParent.appendChild(paneEl);
    }
    if (_floatWrap) _floatWrap.style.display = 'none';
    paneEl.style.display = '';
    return { ok: true, docked: true };
  }
  /* Kéo-resize: handle là 1 div góc dưới-phải của pane; kéo đổi width/height
     qua resizePanel (đã clamp). Khi docked, bề rộng thực tế vẫn bị cột aside
     chặn (giới hạn đã ghi ở đầu mục). */
  function makePanelResizable(paneEl, handleEl, st, onResize) {
    if (!hasDoc() || !paneEl || !handleEl || !st) return { ok: false, reason: 'Cần trình duyệt + pane + handle + state' };
    let drag = null;
    handleEl.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      try { handleEl.setPointerCapture(e.pointerId); } catch (err) {}
      drag = { px: e.clientX, py: e.clientY, w: st.width, h: st.height || paneEl.offsetHeight || 400 };
    });
    handleEl.addEventListener('pointermove', function (e) {
      if (!drag) return;
      const dw = e.clientX - drag.px, dh = e.clientY - drag.py;
      const r = resizePanel({ width: drag.w, height: drag.h, minW: st.minW, maxW: st.maxW, minH: st.minH, maxH: st.maxH, docked: st.docked }, dw, dh);
      st.width = r.width; st.height = r.height;
      paneEl.style.width = r.width + 'px';
      if (!st.docked) paneEl.style.height = r.height + 'px';
      if (typeof onResize === 'function') { try { onResize(r); } catch (err) {} }
    });
    const end = function () { if (drag) { drag = null; savePanelState(st); } };
    handleEl.addEventListener('pointerup', end);
    handleEl.addEventListener('pointercancel', end);
    return { ok: true };
  }

  /* ================= SHORTCUT TẬP TRUNG (§20) =================
     Kiểm kê phím tắt rải rác (grep document keydown toàn src/, 2026-12-06):
     12_ui.js Space/←/→ · 13_ui_rig.js Ctrl+Z/Y, v/r/g/t/b/p/h/c, f, m, k,
     Delete, 1–6, [ ] · 29_ui_mocap2.js , . · 33_ui_rigview.js (chỉ khi
     RV.active) Ctrl+Z/Y, Delete · 43_ui_aifix.js (chỉ khi p-aifix mở)
     Ctrl+Z · 85_ui_rigify_learn.js (chỉ khi p-riglearn mở) g, 2–8, d, u ·
     101_viewport.js (chỉ khi installShortcuts(true) — mặc định TẮT, bật bằng
     checkbox vppKeys ở 102) w/e/r, f, o, g, 1–7 · 116 Enter trong ô nhập.
     Phím tắt MỚI chỉ chạy khi pane editor đang mở (trừ ? mở bảng trợ giúp
     và Esc đóng) — handler cũ KHÔNG bị gỡ, KHÔNG bị sửa. */
  const EXISTING_SHORTCUTS = [
    { key: 'space', source: '12_ui.js', when: 'luôn', action: 'Phát/dừng' },
    { key: 'arrowleft', source: '12_ui.js', when: 'luôn', action: 'Frame −1' },
    { key: 'arrowright', source: '12_ui.js', when: 'luôn', action: 'Frame +1' },
    { key: 'ctrl+z', source: '13_ui_rig.js (+33 rigview, +43 aifix)', when: 'luôn / theo pane', action: 'Hoàn tác' },
    { key: 'ctrl+y', source: '13_ui_rig.js (+33 rigview)', when: 'luôn / khi rigview', action: 'Làm lại' },
    { key: 'v', source: '13_ui_rig.js', when: 'luôn', action: 'Mode Xem' },
    { key: 'r', source: '13_ui_rig.js (+101 gizmo scale khi bật)', when: 'luôn', action: 'Mode FK / gizmo scale' },
    { key: 'g', source: '13_ui_rig.js (+101 lưới khi bật, +85 generate khi p-riglearn mở)', when: 'luôn / theo pane', action: 'Mode IK / lưới / generate' },
    { key: 't', source: '13_ui_rig.js', when: 'luôn', action: 'Mode Gốc' },
    { key: 'b', source: '13_ui_rig.js', when: 'luôn', action: 'Mode Khớp' },
    { key: 'p', source: '13_ui_rig.js', when: 'luôn', action: 'Mode Cọ' },
    { key: 'h', source: '13_ui_rig.js', when: 'luôn', action: 'Mode Hình' },
    { key: 'c', source: '13_ui_rig.js', when: 'luôn', action: 'Mode CTRL' },
    { key: 'f', source: '13_ui_rig.js (+101 focus khi bật)', when: 'luôn', action: 'Focus xương chọn' },
    { key: 'm', source: '13_ui_rig.js', when: 'luôn', action: 'Gương tư thế' },
    { key: 'k', source: '13_ui_rig.js', when: 'luôn', action: 'Key tất cả' },
    { key: 'delete', source: '13_ui_rig.js (+33 xóa xương khi rigview)', when: 'luôn / khi rigview', action: 'Reset xương / xóa xương' },
    { key: 'backspace', source: '13_ui_rig.js (+33)', when: 'luôn / khi rigview', action: 'Reset xương / xóa xương' },
    { key: '1', source: '13_ui_rig.js (+101 góc khi bật)', when: 'luôn', action: 'Góc Trước' },
    { key: '2', source: '13_ui_rig.js (+101, +85 mục học khi p-riglearn mở)', when: 'luôn / theo pane', action: 'Góc Sau' },
    { key: '3', source: '13_ui_rig.js (+101)', when: 'luôn', action: 'Góc Trái' },
    { key: '4', source: '13_ui_rig.js (+101)', when: 'luôn', action: 'Góc Phải' },
    { key: '5', source: '13_ui_rig.js (+101)', when: 'luôn', action: 'Góc Trên' },
    { key: '6', source: '13_ui_rig.js (+101 góc Dưới)', when: 'luôn', action: 'Góc Phải→Dưới' },
    { key: '7', source: '101_viewport.js', when: 'chỉ khi installShortcuts(true)', action: 'Góc 3D (persp)' },
    { key: '[', source: '13_ui_rig.js', when: 'chỉ khi paint mode', action: 'Cọ nhỏ lại' },
    { key: ']', source: '13_ui_rig.js', when: 'chỉ khi paint mode', action: 'Cọ to ra' },
    { key: ',', source: '29_ui_mocap2.js', when: 'luôn', action: 'Frame −1 (step)' },
    { key: '.', source: '29_ui_mocap2.js', when: 'luôn', action: 'Frame +1 (step)' },
    { key: 'w', source: '101_viewport.js', when: 'chỉ khi installShortcuts(true)', action: 'Gizmo move' },
    { key: 'e', source: '101_viewport.js', when: 'chỉ khi installShortcuts(true)', action: 'Gizmo rotate' },
    { key: 'o', source: '101_viewport.js', when: 'chỉ khi installShortcuts(true)', action: 'Đổi Perspective/Ortho' },
    { key: '8', source: '85_ui_rigify_learn.js', when: 'chỉ khi p-riglearn mở', action: 'Mở mục học 8' },
    { key: 'd', source: '85_ui_rigify_learn.js', when: 'chỉ khi p-riglearn mở', action: 'Đánh dấu mục xong' },
    { key: 'u', source: '85_ui_rigify_learn.js', when: 'chỉ khi p-riglearn mở', action: 'Hoàn tác meta-rig' },
    { key: 'enter', source: '116_ui_aiassistant.js', when: 'chỉ trong ô nhập asstInput', action: 'Gửi lệnh AI Assistant' },
  ];
  const SHORTCUTS = [
    { key: '?', action: 'help', label: 'Mở/đóng bảng phím tắt', when: 'mọi lúc (trừ khi đang gõ trong ô nhập)' },
    { key: 'x', action: 'toggle-overlay', label: 'Bật/tắt video overlay', when: 'khi pane Motion Editor mở' },
    { key: 'i', action: 'toggle-split', label: 'Bật/tắt split-view (video | 3D)', when: 'khi pane Motion Editor mở' },
    { key: 'j', action: 'prev-frame', label: 'Frame trước (đồng bộ video)', when: 'khi pane Motion Editor mở' },
    { key: 'l', action: 'next-frame', label: 'Frame sau (đồng bộ video)', when: 'khi pane Motion Editor mở' },
    { key: 's', action: 'capture-side-by-side', label: 'Chụp ảnh so sánh video ↔ 3D', when: 'khi pane Motion Editor mở' },
    { key: '=', action: 'zoom-in', label: 'Timeline zoom +', when: 'khi pane Motion Editor mở' },
    { key: '-', action: 'zoom-out', label: 'Timeline zoom −', when: 'khi pane Motion Editor mở' },
    { key: '0', action: 'zoom-fit', label: 'Timeline zoom vừa khung', when: 'khi pane Motion Editor mở' },
    { key: 'n', action: 'toggle-dock', label: 'Dock / undock panel (n = "nổi")', when: 'khi pane Motion Editor mở' },
  ];
  /* Chuẩn hóa phím: ctrl/meta→ctrl, alt→alt, shift chỉ tính khi key dài
     > 1 ký tự (Escape/Delete/Arrow…); phím 1 ký tự lấy lowercase nên '?' =
     Shift+/ vẫn là '?', 'X' = 'x'. Ctrl+Shift+Z chuẩn hóa thành 'ctrl+z'
     (đủ để phát hiện đụng — xem findCollisions). */
  function normalizeKeyEvent(e) {
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('ctrl');
    if (e.altKey) parts.push('alt');
    const k = String(e.key || '').toLowerCase();
    if (e.shiftKey && k.length > 1) parts.push('shift');
    if (k === ' ') parts.push('space');
    else if (k) parts.push(k);
    return parts.join('+');
  }
  function lookupShortcut(normKey) {
    return SHORTCUTS.find(s => s.key === normKey) || null;
  }
  function findCollisions() {
    const old = {};
    for (const s of EXISTING_SHORTCUTS) old[s.key] = s;
    const hits = [];
    for (const s of SHORTCUTS) {
      if (old[s.key]) hits.push({ key: s.key, action: s.action, collidesWith: old[s.key].source + ' — ' + old[s.key].action });
    }
    return hits;
  }
  /* Gắn 1 listener keydown duy nhất cho editor (không gỡ handler cũ).
     '?' + Escape chạy mọi lúc; phím còn lại chỉ khi pane editor mở. */
  let _shortHandler = null;
  function installShortcuts(onAction) {
    if (!hasDoc()) return { ok: false, reason: 'Cần trình duyệt — Node không gắn phím tắt' };
    if (_shortHandler) return { ok: false, reason: 'Phím tắt editor đã gắn rồi' };
    _shortHandler = function (ev) {
      const t = ev.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const k = normalizeKeyEvent(ev);
      if (k === 'escape') { if (typeof onAction === 'function') onAction('close-help', ev); return; }
      if (k === '?') { if (typeof onAction === 'function') onAction('help', ev); return; }
      const pane = document.getElementById(PANEL_ID);
      if (!pane || pane.classList.contains('on') === false) return;
      const hit = lookupShortcut(k);
      if (!hit) return;
      if (ev.preventDefault) ev.preventDefault();
      if (typeof onAction === 'function') onAction(hit.action, ev);
    };
    document.addEventListener('keydown', _shortHandler);
    return { ok: true, installed: true };
  }
  function uninstallShortcuts() {
    if (!hasDoc() || !_shortHandler) return { ok: false, reason: 'Chưa gắn phím tắt editor' };
    document.removeEventListener('keydown', _shortHandler);
    _shortHandler = null;
    return { ok: true };
  }
  function helpOverlayHTML() {
    const rows = (list) => list.map(s =>
      '<tr><td class="mono">' + s.key + '</td><td>' + s.action + '</td><td>' + (s.source || s.when || '') + '</td></tr>').join('');
    return '<table><tr><th>Phím</th><th>Tác dụng</th><th>Ở đâu / khi nào</th></tr>'
      + '<tr><td colspan="3"><b>Phím tắt MỚI (Motion Editor — 175/176)</b></td></tr>' + rows(SHORTCUTS)
      + '<tr><td colspan="3"><b>Phím tắt ĐÃ CÓ (giữ nguyên — không sửa handler cũ)</b></td></tr>' + rows(EXISTING_SHORTCUTS)
      + '</table><div class="note">Phím tắt mới chỉ chạy khi pane 🎬 Motion Editor đang mở (trừ ? và Esc). '
      + 'Phím Space / ← / → / Ctrl+Z / Ctrl+Y và các phím mode (v/r/g/t/b/p/h/c/f/m/k) là của trang cũ, không đổi.</div>';
  }

  /* ================= TIMELINE ZOOM (§11 — mở rộng 104, chỉ thêm) =================
     104 dùng PXF=7 cố định trong dope/graph — module này KHÔNG sửa 104.
     Zoom ở đây áp cho MINI-TIMELINE trong pane editor (176): thước frame +
     markers + key của khớp đang chọn + playhead; click để tua (S.frame),
     lăn chuột / nút +/− / phím = − 0 để zoom. */
  function createZoomState(pxPerFrame) {
    return { pxPerFrame: clampN(pxPerFrame || 7, 2, 40), min: 2, max: 40, fit: 7 };
  }
  function zoomIn(st) { st.pxPerFrame = clampN(st.pxPerFrame * 1.25, st.min, st.max); return st.pxPerFrame; }
  function zoomOut(st) { st.pxPerFrame = clampN(st.pxPerFrame / 1.25, st.min, st.max); return st.pxPerFrame; }
  function zoomFit(st, frames, viewWidth) {
    if (!(frames > 0) || !(viewWidth > 0)) return st.pxPerFrame;
    st.pxPerFrame = clampN(viewWidth / frames, st.min, st.max);
    return st.pxPerFrame;
  }
  function zoomTo(st, v) { st.pxPerFrame = clampN(+v || st.fit, st.min, st.max); return st.pxPerFrame; }
  const frameToX = (f, st, x0) => (x0 || 0) + f * st.pxPerFrame;
  const xToFrame = (x, st, x0) => Math.max(0, Math.round((x - (x0 || 0)) / st.pxPerFrame));
  const visibleFrames = (st, viewWidth) => Math.max(1, Math.floor(viewWidth / st.pxPerFrame));
  const zoomLabel = st => st.pxPerFrame.toFixed(1) + ' px/frame (' + Math.round(st.pxPerFrame / 7 * 100) + '% so với mặc định 7)';
  /* dữ liệu vẽ mini-timeline: markers + key của khớp/kênh đang chọn */
  function miniTimelineData(anim, joint, ch) {
    if (!anim || typeof anim.n !== 'number') return null;
    const tl = TL();
    const markers = tl ? tl.listMarkers(anim) : (anim.markers || []).slice();
    let keys = [];
    if (tl && joint != null) {
      try { keys = tl.extractKeys(anim, joint, ch || 'r', (ch || 'r') === 'r' ? 1 : 0.0005).keys; }
      catch (e) { keys = []; }
    }
    return { frames: anim.n, fps: anim.fps || 30, name: anim.name || '', markers: markers, keys: keys };
  }

  /* ================= TIẾN TRÌNH + HỦY (tác vụ nặng) ================= */
  function runSteps(steps, onProgress, signal) {
    const total = steps.length;
    let done = 0;
    const next = function (i) {
      if (signal && signal.aborted) return Promise.resolve({ ok: false, cancelled: true, done: done, total: total });
      if (i >= total) return Promise.resolve({ ok: true, done: done, total: total });
      const s = steps[i];
      if (onProgress) { try { onProgress(i, total, s.label); } catch (e) {} }
      return Promise.resolve().then(function () { return s.fn(); }).then(function (r) {
        if (r && r.ok === false)
          return { ok: false, error: r.error || r.reason || ('bước "' + s.label + '" lỗi'), done: done, total: total, failedStep: s.label };
        done = i + 1;
        if (onProgress) { try { onProgress(done, total, s.label); } catch (e) {} }
        return next(i + 1);
      });
    };
    return next(0);
  }

  /* ================= UNDO RIÊNG CHO TRẠNG THÁI EDITOR =================
     Snapshot JSON của {overlay, split, zoom, panel} — KHÔNG đụng undo clip
     của trang (A.U.undo / CORE CommandManager vẫn giữ cho sửa clip ở 104).
     Dùng CORE.createCommands làm mẫu tham chiếu nhưng tự cài đặt tối giản
     (tránh phụ thuộc instance CommandManager của app). */
  function createEditorUndo(limit) {
    const stack = [], redoStack = [];
    const max = limit || 50;
    const snap = s => JSON.parse(JSON.stringify(s));
    return {
      push: function (label, state) {
        stack.push({ label: label, state: snap(state) });
        if (stack.length > max) stack.shift();
        redoStack.length = 0;
        return { ok: true, depth: stack.length };
      },
      undo: function (current) {
        const s = stack.pop();
        if (!s) return { ok: false, error: 'không còn gì để hoàn tác' };
        redoStack.push({ label: s.label, state: snap(current) });
        return { ok: true, label: s.label, state: s.state, depth: stack.length };
      },
      redo: function (current) {
        const s = redoStack.pop();
        if (!s) return { ok: false, error: 'không còn gì để làm lại' };
        stack.push({ label: s.label, state: snap(current) });
        return { ok: true, label: s.label, state: s.state };
      },
      depth: function () { return { undo: stack.length, redo: redoStack.length }; },
      clear: function () { stack.length = 0; redoStack.length = 0; return { ok: true }; },
    };
  }

  /* ================= TỰ KIỂM ================= */
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value, detail) => checks.push({ name: name, ok: !!ok, value: value == null ? '' : String(value), detail: detail || '' });
    const v = validateSpecTabs();
    ck('SPEC_TABS: đủ 14 tab spec, id duy nhất', SPEC_TABS.length === 14 && new Set(SPEC_TABS.map(t => t.id)).size === 14, SPEC_TABS.length + ' tab');
    ck('SPEC_TABS: mọi target đều là tab đã biết hoặc editorvideo', v.ok, v.ok ? '14/14 map đúng' : v.errors.join('; '));
    ck('TAB_ID editorvideo không trùng tab cũ (' + KNOWN_TAB_IDS.length + ' id đã biết)', KNOWN_TAB_IDS.indexOf(TAB_ID) < 0, TAB_ID);
    ck('PANEL_ID p-editorvideo không trùng panel cũ', KNOWN_PANEL_IDS.indexOf(PANEL_ID) < 0, PANEL_ID);
    const col = findCollisions();
    ck('Shortcut mới: 10 phím, không đụng phím tắt cũ', col.length === 0 && SHORTCUTS.length === 10, SHORTCUTS.length + ' phím · đụng ' + col.length, col.map(c => c.key + '↔' + c.collidesWith).join('; ') || 'không đụng');
    ck('normalizeKeyEvent: ? → ?, ctrl+z → ctrl+z, space → space',
      normalizeKeyEvent({ key: '?' }) === '?' && normalizeKeyEvent({ key: 'z', ctrlKey: true }) === 'ctrl+z' && normalizeKeyEvent({ key: ' ' }) === 'space',
      normalizeKeyEvent({ key: '?' }) + ' / ' + normalizeKeyEvent({ key: 'z', ctrlKey: true }));
    ck('frameToVideoTime(30f @30fps, offset 0) = 1.00s; videoTimeToFrame(1.0s @30fps) = 30f',
      frameToVideoTime(30, 30, 0) === 1 && videoTimeToFrame(1.0, 30, 0) === 30, '1.00s / 30f');
    ck('frameToVideoTime có offset: frame 30 + offset −10 @30fps = 0.667s',
      Math.abs(frameToVideoTime(30, 30, -10) - 20 / 30) < 1e-9, frameToVideoTime(30, 30, -10).toFixed(3) + 's');
    const g = overlayGeometry({ x: 50, y: 50, scale: 0.8, flip: true, opacity: 0.55, videoW: 1280, videoH: 720 });
    ck('overlayGeometry: scale 0.8 → rộng 80%, flip → scaleX(-1), aspect 1280/720',
      g.widthPct === 80 && g.transform.indexOf('scaleX(-1)') >= 0 && g.aspect === 1.778, 'w=' + g.widthPct + '% aspect=' + g.aspect);
    const sg = splitGeometry({ split: 0.5 }, 1280, 900);
    ck('splitGeometry(0.5, 1280×900): video 640×900, divider x=640',
      sg.video.width === 640 && sg.dividerX === 640 && sg.three.width === 640, 'video ' + sg.video.width + 'px');
    const zs = createZoomState(7);
    const xr = frameToX(xToFrame(100, zs, 40), zs, 40);
    ck('zoom: frameToX(xToFrame(100)) sai ≤ nửa px/frame do làm tròn frame nguyên',
      Math.abs(xr - 100) <= zs.pxPerFrame / 2, 'x=' + xr + ' (sai ' + Math.abs(xr - 100) + 'px ≤ 3.5px)');
    ck('zoom: zoomIn tăng px/frame, zoomOut giảm, zoomFit vừa khung',
      (function () { const z = createZoomState(7); const a = zoomIn(z); const b = zoomOut(z); const c = zoomFit(z, 60, 600); return a > 7 && b <= a && Math.abs(c - 10) < 0.01; })(), 'in/out/fit OK');
    ck('resizePanel: width 400 +1000 → kẹp maxW 900',
      (function () { const p = createPanelState(); return resizePanel(p, 1000, 0).width === 900; })(), '900px');
    ck('dock/undock: chuyển trạng thái docked true→false→true',
      (function () { const p = createPanelState(); undockPanel(p); const a = p.docked === false; dockPanel(p); return a && p.docked === true; })(), 'dock/undock OK');
    const eu = createEditorUndo();
    const stA = { overlay: { opacity: 0.5 }, split: { mode: 'none' } };
    const stB = { overlay: { opacity: 0.8 }, split: { mode: 'none' } };
    const stC = { overlay: { opacity: 0.8 }, split: { mode: 'split' } };
    eu.push('doi opacity', stA); eu.push('bat split', stB); // push TRƯỚC mỗi lần đổi (như 176 dùng)
    const u = eu.undo(stC), r = eu.redo(u.state);
    ck('editorUndo: push trước-mỗi-đổi → undo về state trước đổi 2 → redo về state sau đổi 2',
      u.ok && u.state.overlay.opacity === 0.8 && u.state.split.mode === 'none' && r.ok && r.state.split.mode === 'split', 'undo/redo OK');
    const vv = validateVideoFile('vo.mp4', 12345678, 'video/mp4');
    const vb = validateVideoFile('anh.txt', 100, 'text/plain');
    const vm = validateVideoFile('vo.mkv', 1000, 'video/x-matroska');
    ck('validateVideoFile: mp4 OK, .txt từ chối, .mkv OK + cảnh báo codec',
      vv.ok && !vb.ok && vm.ok && vm.warns.length === 1, 'mp4 ok / txt reject / mkv warn');
    const vsnap = viewportSnapshot();
    ck('viewportSnapshot trong Node trả {ok:false} rõ ràng (không crash, không ảnh giả)',
      !vsnap.ok && /VIEW/.test(vsnap.reason), vsnap.reason);
    ck('miniTimelineData(null) = null; anim giả 61f → frames 61, markers []',
      miniTimelineData(null) === null && (function () { const d = miniTimelineData({ n: 61, fps: 30, name: 'Walk', markers: [] }, null, 'r'); return d && d.frames === 61 && d.markers.length === 0; })(), '61f');
    ck('setOverlayOpts: opacity 2 → kẹp 1; sync lạ → báo lỗi, không đổi sync',
      (function () { const s = createOverlayState(); const r = setOverlayOpts(s, { opacity: 2, sync: 'la' }); return s.opacity === 1 && r.errors.length === 1 && s.sync === 'video-follows-clip'; })(), 'kẹp + báo lỗi');
    const pass = checks.filter(c => c.ok).length;
    return { pass: pass, fail: checks.length - pass, total: checks.length, checks: checks };
  }

  return { VERSION: VERSION, PANEL_ID: PANEL_ID, TAB_ID: TAB_ID, TAB_LABEL: TAB_LABEL,
    SPEC_TABS: SPEC_TABS, STATIC_TAB_IDS: STATIC_TAB_IDS, DYNAMIC_TAB_IDS: DYNAMIC_TAB_IDS,
    KNOWN_TAB_IDS: KNOWN_TAB_IDS, KNOWN_PANEL_IDS: KNOWN_PANEL_IDS,
    specTabs: specTabs, specTab: specTab, resolveSpecTab: resolveSpecTab, validateSpecTabs: validateSpecTabs,
    validateVideoFile: validateVideoFile, createOverlayState: createOverlayState, setOverlayOpts: setOverlayOpts,
    frameToVideoTime: frameToVideoTime, videoTimeToFrame: videoTimeToFrame, clampFrame: clampFrame,
    overlayGeometry: overlayGeometry, ensureVideoEl: ensureVideoEl, applyVideoOverlay: applyVideoOverlay,
    getVideoEl: getVideoEl, clearVideoOverlay: clearVideoOverlay, loadVideoFile: loadVideoFile,
    captureVideoFrame: captureVideoFrame, syncVideoToClip: syncVideoToClip, syncClipToVideo: syncClipToVideo,
    installSyncHook: installSyncHook, uninstallSyncHook: uninstallSyncHook,
    createSplitState: createSplitState, setSplitMode: setSplitMode, setSplit: setSplit,
    splitGeometry: splitGeometry, ensureDividerEl: ensureDividerEl, applySplitView: applySplitView,
    composeEditorSideBySide: composeEditorSideBySide, viewportSnapshot: viewportSnapshot,
    PANEL_LS_KEY: PANEL_LS_KEY, createPanelState: createPanelState, resizePanel: resizePanel,
    dockPanel: dockPanel, undockPanel: undockPanel, savePanelState: savePanelState, loadPanelState: loadPanelState,
    floatPanel: floatPanel, dockPanelEl: dockPanelEl, makePanelResizable: makePanelResizable,
    EXISTING_SHORTCUTS: EXISTING_SHORTCUTS, SHORTCUTS: SHORTCUTS,
    normalizeKeyEvent: normalizeKeyEvent, lookupShortcut: lookupShortcut, findCollisions: findCollisions,
    installShortcuts: installShortcuts, uninstallShortcuts: uninstallShortcuts, helpOverlayHTML: helpOverlayHTML,
    createZoomState: createZoomState, zoomIn: zoomIn, zoomOut: zoomOut, zoomFit: zoomFit, zoomTo: zoomTo,
    frameToX: frameToX, xToFrame: xToFrame, visibleFrames: visibleFrames, zoomLabel: zoomLabel,
    miniTimelineData: miniTimelineData, runSteps: runSteps, createEditorUndo: createEditorUndo,
    selfCheck: selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.EDITORVIDEO = EDITORVIDEO;
if (typeof module !== 'undefined' && module.exports) module.exports = EDITORVIDEO;
