"use strict";
/* ===================================================================================
   161_video_import.js — VIDEO IMPORT PRO (Đội 161/162, vòng Video Mocap Studio)
   Module VIDEOIMPORT — logic thuần, KHÔNG chạm DOM (trừ các hàm có guard
   typeof document / <video> riêng, ghi rõ trong tên + chú thích).

   DÙNG LẠI (không viết lại):
     · VIDEOMOCAP (135) — validateVideoFile / probeVideoMeta / probeVideoElement /
       trimRange / playbackNav / videoTransform / retimeClip / interpolateClip.
     · MOCAP2 (28) — batchVideos (batch nhiều video qua MediaPipe, UI 162 nối vào).
     · MOCAPX (107) — resampleClip / cloneAnim / checkMediaPipe.
   CẤM: không gọi hàm solveTwoBoneFixB của 98 — sai; không gọi VIDMOCAPX.* — file 123/124
   chết, không được nạp; không giả lập AI; không tự ý tải video của người khác.

   PHẠM VI MỚI CỦA MODULE NÀY (§2 spec, audit §3):
     1. Multi-video import + import thư mục (collectVideoFiles — nhận mảng
        File-like, lọc theo đuôi 135, gom theo thư mục webkitRelativePath).
     2. Import video từ URL — CHỈ kiểm tra + hướng dẫn, KHÔNG tự tải body video
        khi chưa có xác nhận quyền của user (validateUrlForImport /
        checkUrlReachable / urlImportPlan).
     3. Metadata audio — probeAudioMeta / probeAudioFromFfprobe: chỉ báo những
        gì nguồn đọc được; không đọc được → status NOT_AVAILABLE, KHÔNG bịa.
     4. FPS preset 24/25/30/50/60/120/240/custom/original + cờ GIỮ FPS GỐC:
        resolveFpsSettings lưu fps nguồn RIÊNG với fps animation đầu ra;
        applyFpsToClip KHÔNG resample khi cờ giữ bật (135 hiện resample mà
        không giữ cờ — luồng mới sửa điểm này).
     5. Time-remap curve: data model linear/bezier + applyTimeRemapToClip
        (nền retimeClip/interpolateClip của 135 — lấy mẫu bằng POSE.sample,
        slerp xoay + lerp tịnh tiến như MOCAPX.resampleClip).
     6. Stabilization translation-only từ điểm theo dõi (block-matching đơn
        giản trên frame xám — ghi rõ là template matching, KHÔNG phải
        optical-flow dense); rotation/scale → NOT_IMPLEMENTED, không claim.
     7. Drag & drop video: logic nhận file thả (collectDropFiles) — UI 162
        gắn sự kiện; drag-drop GLB/FBX cũ ở 37 không nhận video.
     8. Progress % + bước + ETA + hủy cho mọi tác vụ nặng (createProgress /
        runBatchSequential); KHÔNG ghi đè video gốc, không xóa file nguồn.

   GIỚI HẠN (ghi rõ, không giấu):
     · <video> trong trình duyệt KHÔNG đọc được fps gốc, codec chi tiết hay
       audio track đầy đủ — fps gốc chỉ có từ ffprobe/Blender (Node) hoặc do
       user nhập tay; audio duration chỉ báo khi trình duyệt/source cho số liệu.
     · Stabilization chỉ bù DỊCH CHUYỂN (translation); xoay/scale chưa làm.
     · URL import phụ thuộc CORS + quyền của host; trình duyệt thường chặn
       fetch cross-origin không có CORS — khi đó chỉ còn cách user tải file
       về rồi import local (ghi rõ trong plan, không vòng vo).
   =================================================================================== */
const VIDEOIMPORT = (() => {
  const VERSION = '161-video-import-1';

  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'MOCAP2': return typeof MOCAP2 !== 'undefined' ? MOCAP2 : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'VIDEOMOCAP': return typeof VIDEOMOCAP !== 'undefined' ? VIDEOMOCAP : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'SOLVE': return typeof SOLVE !== 'undefined' ? SOLVE : undefined;
    case 'RIG': return typeof RIG !== 'undefined' ? RIG : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('VIDEOIMPORT cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const clamp01 = v => clamp(v, 0, 1);
  const r3 = x => +x.toFixed(3);

  /* ================= 1 · FPS PRESET + CỜ GIỮ FPS GỐC ================= */
  const FPS_PRESETS = [24, 25, 30, 50, 60, 120, 240];
  function fpsPresets() { return FPS_PRESETS.slice(); }
  /* preset: 'original' | 24 | 25 | 30 | 50 | 60 | 120 | 240 | 'custom'.
     keepOriginalFps=true → output = source, bất kể preset (cờ thắng preset).
     Trả cả sourceFps và outputFps RIÊNG — UI hiển thị cả hai. */
  function resolveFpsSettings(sourceFps, opts = {}) {
    const src = sourceFps && sourceFps > 0 ? +sourceFps : null;
    const keep = !!opts.keepOriginalFps;
    const preset = opts.preset === undefined ? 'original' : opts.preset;
    let outputFps, resampleNeeded = false, note = '';
    if (keep || preset === 'original') {
      outputFps = src;
      note = keep
        ? 'GIỮ FPS GỐC: fps animation đầu ra = fps nguồn (' + (src || '?') + ' fps) — không resample.'
        : 'Preset "original": fps animation đầu ra = fps nguồn (' + (src || '?') + ' fps) — không resample.';
    } else if (preset === 'custom') {
      const c = +opts.customFps;
      if (!c || c <= 0 || c > 1000) return { ok: false, error: 'FPS custom không hợp lệ: ' + opts.customFps + ' (cần 1–1000)' };
      outputFps = c;
      resampleNeeded = src ? c !== src : true;
      note = 'FPS custom ' + c + ' fps' + (src ? ' (nguồn ' + src + ' fps — ' + (resampleNeeded ? 'sẽ resample' : 'trùng fps nguồn, không resample') + ')' : ' (chưa biết fps nguồn)') + '.';
    } else {
      const p = +preset;
      if (!FPS_PRESETS.includes(p)) return { ok: false, error: 'FPS preset không có: ' + preset + ' (có: ' + FPS_PRESETS.join(', ') + ' / custom / original)' };
      outputFps = p;
      resampleNeeded = src ? p !== src : true;
      note = 'Preset ' + p + ' fps' + (src ? ' (nguồn ' + src + ' fps — ' + (resampleNeeded ? 'sẽ resample' : 'trùng fps nguồn, không resample') + ')' : ' (chưa biết fps nguồn)') + '.';
    }
    if (outputFps == null) return { ok: false, error: 'Không xác định được fps đầu ra — chưa biết fps nguồn và preset là original/giữ gốc. Nhập fps nguồn hoặc chọn preset số.' };
    return { ok: true, sourceFps: src, outputFps, keepOriginalFps: keep, preset: String(preset),
      customFps: preset === 'custom' ? +opts.customFps : null,
      resampleNeeded, note };
  }
  /* Áp fps settings lên 1 clip đã solve. Giữ gốc → clone nguyên, KHÔNG resample.
     Resample → VIDEOMOCAP.retimeClip (nền MOCAPX.resampleClip, slerp/lerp). */
  function applyFpsToClip(sc, anim, settings) {
    const st = settings && settings.ok !== false ? settings : resolveFpsSettings(anim.fps, settings || {});
    if (!st.ok) return st;
    const MX = has('MOCAPX');
    const clone = a => {
      if (MX && typeof MX.cloneAnim === 'function') return MX.cloneAnim(a);
      const out = { name: a.name, fps: a.fps, n: a.n, tracks: new Map() };
      for (const [j, tr] of a.tracks) { const nt = {}; if (tr.r) nt.r = tr.r.slice(); if (tr.t) nt.t = tr.t.slice(); if (tr.s) nt.s = tr.s.slice(); out.tracks.set(j, nt); }
      return out;
    };
    if (!st.resampleNeeded || st.outputFps === anim.fps) {
      return { ok: true, anim: clone(anim), sourceFps: st.sourceFps, outputFps: anim.fps,
        resampled: false, framesBefore: anim.n, framesAfter: anim.n,
        note: 'GIỮ FPS GỐC — clip giữ nguyên ' + anim.n + 'f @ ' + anim.fps + ' fps, không resample.' };
    }
    const VM = need(has('VIDEOMOCAP'), 'VIDEOMOCAP (135_videomocap.js)');
    const r = VM.retimeClip(sc, anim, st.outputFps);
    if (!r.ok) return { ok: false, error: r.error || 'retimeClip lỗi' };
    return { ok: true, anim: r.anim, sourceFps: st.sourceFps, outputFps: st.outputFps,
      resampled: true, framesBefore: r.framesBefore, framesAfter: r.framesAfter,
      note: 'Resample ' + r.framesBefore + 'f @ ' + anim.fps + ' fps → ' + r.framesAfter + 'f @ ' + st.outputFps + ' fps (nguồn ' + (st.sourceFps || anim.fps) + ' fps).' };
  }

  /* ================= 2 · MULTI-VIDEO + THƯ MỤC + DRAG & DROP ================= */
  function extOf(name) { const m = String(name || '').match(/\.([^.]+)$/); return m ? m[1].toLowerCase() : ''; }
  function isVideoName(name) {
    const VM = has('VIDEOMOCAP');
    if (VM && VM.VIDEO_EXTS) return VM.VIDEO_EXTS.includes(extOf(name));
    return ['mp4', 'mov', 'avi', 'webm', 'mkv'].includes(extOf(name));
  }
  /* entries: mảng File-like {name, size, type?, webkitRelativePath?} — từ
     <input multiple>, <input webkitdirectory> hay DataTransfer.files.
     KHÔNG đọc nội dung file ở đây, chỉ lọc + gom nhóm (nhẹ, chạy ngay). */
  function collectVideoFiles(entries) {
    const list = Array.from(entries || []);
    const accepted = [], rejected = [];
    const folders = {};
    for (const f of list) {
      const name = f.name || '';
      const rel = f.webkitRelativePath || name;
      const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
      const rec = { name, sizeBytes: f.size || 0, type: f.type || '', relativePath: rel, folder };
      if (!isVideoName(name)) { rejected.push({ ...rec, reason: 'đuôi .' + (extOf(name) || '?') + ' không phải video hỗ trợ' }); continue; }
      const VM = has('VIDEOMOCAP');
      if (VM) { const v = VM.validateVideoFile(name, f.size || 0);
        if (!v.ok) { rejected.push({ ...rec, reason: v.note }); continue; }
        rec.sizeMB = v.sizeMB; rec.mime = v.mime; rec.tooBig = v.tooBig; rec.warns = v.warns;
      }
      accepted.push(rec);
      folders[folder || '(gốc)'] = (folders[folder || '(gốc)'] || 0) + 1;
    }
    // trùng tên (cùng thư mục) → báo, giữ cả hai nhưng đánh dấu để user quyết.
    const seen = {}, dups = [];
    for (const a of accepted) { const k = a.relativePath; if (seen[k]) dups.push(k); seen[k] = true; }
    return { ok: accepted.length > 0, accepted, rejected,
      count: accepted.length, rejectedCount: rejected.length,
      folders, totalBytes: accepted.reduce((s, a) => s + a.sizeBytes, 0),
      duplicates: dups,
      note: accepted.length
        ? 'Nhận ' + accepted.length + ' video (' + Object.keys(folders).length + ' thư mục)' + (rejected.length ? ' · bỏ ' + rejected.length + ' file không phải video' : '') + (dups.length ? ' · TRÙNG TÊN: ' + dups.join(', ') : '')
        : 'Không nhận được video nào — chỉ nhận ' + (has('VIDEOMOCAP') ? has('VIDEOMOCAP').VIDEO_EXTS.map(e => e.toUpperCase()).join(', ') : 'MP4, MOV, AVI, WEBM, MKV') + '.' };
  }
  /* FileList từ sự kiện drop — cùng đường collectVideoFiles, tách riêng để UI
     gắn đúng (drop khác input ở chỗ không có webkitdirectory, chỉ file lẻ). */
  function collectDropFiles(dataTransferFiles) {
    const r = collectVideoFiles(dataTransferFiles);
    return { ...r, source: 'drag-drop',
      note: (r.note || '') + (r.count ? ' (kéo-thả vào panel import video)' : ' — kéo-thả chỉ nhận video, GLB/FBX thả ở tab Import (37).') };
  }
  /* Gom theo thư mục (webkitdirectory): trả {folder: [file,...]} — để UI chạy
     batch theo thư mục, đặt tên clip theo tên thư mục + tên file. */
  function groupByFolder(collected) {
    const groups = {};
    for (const a of (collected.accepted || [])) { const f = a.folder || '(gốc)'; (groups[f] = groups[f] || []).push(a); }
    return groups;
  }

  /* ================= 3 · IMPORT VIDEO TỪ URL (chỉ kiểm tra + hướng dẫn) ================= */
  const URL_GUIDANCE = 'Import URL: trình duyệt chỉ tải được video khi (1) user xác nhận có quyền dùng video đó (video của chính user, hoặc giấy phép/CC0, hoặc link do chủ sở hữu chia sẻ), và (2) host cho phép CORS (Access-Control-Allow-Origin) hoặc cùng origin. Nếu host chặn CORS, trình duyệt KHÔNG tải được — cách làm là tải file về máy rồi import local. Module này KHÔNG tự tải body video khi chưa có xác nhận quyền.';
  function parseUrl(raw) {
    // Trình duyệt luôn có URL; Node vm sandbox của harness có thể không có —
    // fallback parse tay (chỉ http/https) để logic kiểm tra chạy được ở cả hai.
    if (typeof URL !== 'undefined') { try { const u = new URL(raw); return { protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, href: u.href }; } catch (e) { return null; } }
    const m = String(raw).match(/^(https?):\/\/([^/?#]+)(\/[^?#]*)?/i);
    if (!m) return null;
    return { protocol: m[1].toLowerCase() + ':', hostname: m[2], pathname: m[3] || '/', href: raw };
  }
  function validateUrlForImport(urlStr) {
    const raw = String(urlStr || '').trim();
    if (!raw) return { ok: false, error: 'Chưa nhập URL.' };
    const u = parseUrl(raw);
    if (!u) return { ok: false, error: 'URL không hợp lệ: ' + raw };
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'Chỉ nhận URL http/https (nhận ' + u.protocol + ')' };
    const ext = extOf(u.pathname);
    const looksVideo = isVideoName(u.pathname) || /youtube\.com|youtu\.be|vimeo\.com|drive\.google\.com|dropbox\.com/i.test(u.hostname);
    return { ok: true, url: u.href, host: u.hostname, ext: ext || null,
      looksVideo,
      needsPermission: true,
      warns: [
        !looksVideo ? 'URL không có đuôi video rõ ràng — có thể là trang xem, không phải file video trực tiếp.' : null,
        /youtube\.com|youtu\.be|vimeo\.com/i.test(u.hostname) ? 'YouTube/Vimeo: KHÔNG tải trực tiếp được từ trình duyệt (cần tool tải riêng + quyền của chủ video) — chỉ import được khi có link file video trực tiếp (.mp4/.webm).' : null,
        /drive\.google\.com/i.test(u.hostname) ? 'Google Drive: cần link "tải trực tiếp" (uc?export=download) + file được chia sẻ công khai; link xem thường bị chặn CORS.' : null,
      ].filter(Boolean),
      guidance: URL_GUIDANCE };
  }
  /* Kiểm tra khả dụng bằng HEAD (không tải body). fetchFn inject được để test
     trong Node; timeout qua AbortController khi có. Trả reachable + status. */
  async function checkUrlReachable(urlStr, fetchFn, timeoutMs) {
    const v = validateUrlForImport(urlStr);
    if (!v.ok) return { ok: false, reachable: false, error: v.error };
    const fetchImpl = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) return { ok: false, reachable: false, error: 'Môi trường này không có fetch — không kiểm được URL.' };
    const to = timeoutMs || 8000;
    let ctrl = null, timer = null;
    try {
      if (typeof AbortController !== 'undefined') { ctrl = new AbortController(); timer = setTimeout(() => ctrl.abort(), to); }
      const res = await fetchImpl(v.url, { method: 'HEAD', signal: ctrl ? ctrl.signal : undefined });
      const ct = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') : null;
      const len = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : null;
      return { ok: res.ok, reachable: res.ok, status: res.status, contentType: ct,
        contentLength: len ? +len : null,
        reason: res.ok ? 'URL trả HTTP ' + res.status + (ct ? ' (' + ct + ')' : '') + ' — có thể tải (cần xác nhận quyền trước khi tải).'
          : 'URL trả HTTP ' + res.status + ' — không tải được video từ URL này.' };
    } catch (e) {
      return { ok: false, reachable: false, error: 'Không tới được URL: ' + (e && e.message ? e.message : String(e)),
        reason: 'Không tới được URL (mạng/CORS/host chặn) — thử tải file về máy rồi import local.' };
    } finally { if (timer) clearTimeout(timer); }
  }
  /* Kế hoạch import URL — UI hiện từng bước + checkbox quyền; KHÔNG tự tải. */
  function urlImportPlan(urlStr) {
    const v = validateUrlForImport(urlStr);
    if (!v.ok) return { ok: false, error: v.error };
    return { ok: true, url: v.url, host: v.host,
      steps: [
        { n: 1, label: 'Xác nhận quyền', detail: 'Tick "Tôi có quyền dùng video này" (video của user / giấy phép / chủ sở hữu cho phép). Chưa tick thì nút Tải bị khóa.' },
        { n: 2, label: 'Kiểm tra URL (HEAD)', detail: 'Gọi checkUrlReachable — chỉ kiểm header, không tải body. HTTP 200 + content-type video/* mới đi tiếp.' },
        { n: 3, label: 'Tải về (fetch → blob)', detail: 'Chỉ chạy sau bước 1+2. Nếu CORS chặn → báo rõ + hướng dẫn tải tay rồi import local.' },
        { n: 4, label: 'Import như file local', detail: 'Blob → validateVideoFile + probeVideoElement như file chọn từ máy. Không ghi đè gì, chỉ đọc.' },
      ],
      warns: v.warns, guidance: URL_GUIDANCE,
      note: 'Module này không tự tải video của người khác. Mọi lần tải đều cần user tick xác nhận quyền + bấm nút.' };
  }

  /* ================= 4 · METADATA AUDIO ================= */
  /* info: những gì nguồn cho — thiếu trường nào thì trường đó NOT_AVAILABLE.
     Nguồn trình duyệt: video.audioTracks (ít trình duyệt có), mozHasAudio,
     webkitAudioDecodedByteCount; nguồn ffprobe: xem probeAudioFromFfprobe.
     KHÔNG bịa duration/codec khi không đọc được. */
  function probeAudioMeta(info) {
    const d = info || {};
    const hasTrack = d.hasAudioTrack === true || (typeof d.audioStreamCount === 'number' && d.audioStreamCount > 0)
      || (typeof d.audioTracksLength === 'number' && d.audioTracksLength > 0);
    const noTrack = d.hasAudioTrack === false || d.audioStreamCount === 0 || d.audioTracksLength === 0;
    const dur = typeof d.audioDurationSec === 'number' && d.audioDurationSec > 0 ? +d.audioDurationSec.toFixed(3) : null;
    const status = noTrack ? 'NO_TRACK' : (hasTrack ? 'AVAILABLE' : 'NOT_AVAILABLE');
    return { ok: true, hasAudioTrack: hasTrack, audioStreamCount: d.audioStreamCount ?? null,
      audioDurationSec: dur, channels: d.channels ?? null, sampleRateHz: d.sampleRateHz ?? null,
      codec: d.codec ?? null, status,
      note: status === 'AVAILABLE'
        ? 'Có audio track' + (dur != null ? ' · dài ' + dur + ' s' : ' · thời lượng audio KHÔNG đọc được (NOT_AVAILABLE)') + (d.codec ? ' · codec ' + d.codec : ' · codec KHÔNG đọc được')
        : status === 'NO_TRACK'
          ? 'Video KHÔNG có audio track (im lặng) — mocap không cần audio, chỉ dùng hình ảnh.'
          : 'KHÔNG ĐỌC ĐƯỢC audio track từ nguồn này (<video> trong trình duyệt không cho biết chắc video có audio hay không) — status NOT_AVAILABLE, không kết luận có/không. Dùng ffprobe (Node) để đọc chắc.' };
  }
  /* Đọc metadata video + audio từ JSON ffprobe (ffprobe -show_streams -show_format).
     Dùng cho harness Node + tool ngoài; trình duyệt không chạy ffprobe. */
  function probeVideoFromFfprobe(ff) {
    if (!ff || !Array.isArray(ff.streams)) return { ok: false, error: 'JSON ffprobe không có streams[]' };
    const v = ff.streams.find(s => s.codec_type === 'video');
    const a = ff.streams.find(s => s.codec_type === 'audio');
    if (!v) return { ok: false, error: 'ffprobe không thấy video stream' };
    const rate = s => { const r = String(s || ''); const m = r.match(/^(\d+)\/(\d+)$/);
      return m && +m[2] > 0 ? (+m[1] / +m[2]) : null; };
    const fps = rate(v.r_frame_rate) || rate(v.avg_frame_rate) || null;
    const durationSec = +(ff.format && ff.format.duration ? +ff.format.duration : (v.duration ? +v.duration : 0));
    const frameCount = v.nb_frames ? +v.nb_frames : (fps && durationSec ? Math.round(durationSec * fps) : null);
    const audio = probeAudioMeta({
      hasAudioTrack: !!a, audioStreamCount: a ? 1 : 0,
      audioDurationSec: a && a.duration ? +a.duration : (a ? durationSec : null),
      channels: a ? (a.channels ?? null) : null,
      sampleRateHz: a && a.sample_rate ? +a.sample_rate : null,
      codec: a ? (a.codec_name || null) : null });
    return { ok: true, durationSec, width: v.width || 0, height: v.height || 0,
      fps, fpsDetected: !!fps, frameCount, frameCountEstimated: !v.nb_frames,
      videoCodec: v.codec_name || null,
      audio,
      note: 'ffprobe: ' + (v.width || '?') + '×' + (v.height || '?') + ' · ' + (fps ? fps + ' fps' : 'fps KHÔNG đọc được') + ' · ' + durationSec + ' s · ' + (a ? 'có audio (' + (a.codec_name || '?') + ')' : 'không có audio track') + '.' };
  }
  /* Trình duyệt: đọc metadata thật từ <video> + audio (những gì đọc được). */
  function probeVideoElementExtended(video) {
    if (typeof document === 'undefined' || !video) return { ok: false, error: 'Không có <video> trong môi trường này (Node) — metadata chỉ đọc được ở trình duyệt.' };
    const VM = need(has('VIDEOMOCAP'), 'VIDEOMOCAP (135_videomocap.js)');
    const base = VM.probeVideoElement(video);
    if (!base.ok) return base;
    let audioInfo = {};
    try {
      if (video.audioTracks && video.audioTracks.length) audioInfo = { hasAudioTrack: true, audioTracksLength: video.audioTracks.length };
      else if (typeof video.mozHasAudio !== 'undefined') audioInfo = { hasAudioTrack: !!video.mozHasAudio };
      else if (typeof video.webkitAudioDecodedByteCount === 'number') audioInfo = { hasAudioTrack: video.webkitAudioDecodedByteCount > 0 };
    } catch (e) { audioInfo = {}; }
    const audio = probeAudioMeta(audioInfo);
    return { ok: true, meta: { ...base.meta, fpsDetected: false, fpsSource: 'browser-<video> (không đọc được fps gốc — cần ffprobe hoặc user nhập tay)' }, audio, note: base.note + ' Audio: ' + audio.note };
  }

  /* ================= 5 · TIME-REMAP CURVE ================= */
  /* Curve: {mode:'linear'|'bezier', points:[{t:0..1, v:0..1}, ...]} — t = thời gian
     đầu vào chuẩn hoá, v = thời gian đầu ra chuẩn hoá. BẮT BUỘC đơn điệu tăng
     (không tua ngược), bắt đầu (0,0) và kết thúc (1,1) — thiếu thì tự chèn. */
  function createTimeRemapCurve(points, mode) {
    const m = mode === 'bezier' ? 'bezier' : 'linear';
    const raw = Array.isArray(points) ? points.slice() : [];
    if (!raw.length) return { ok: false, error: 'Curve cần ít nhất 1 điểm (vd. [{t:0,v:0},{t:1,v:1}])' };
    const pts = raw.map(p => ({ t: +p.t, v: +p.v }))
      .filter(p => Number.isFinite(p.t) && Number.isFinite(p.v));
    if (pts.length !== raw.length) return { ok: false, error: 'Điểm curve có t/v không phải số.' };
    pts.sort((a, b) => a.t - b.t);
    for (const p of pts) if (p.t < 0 || p.t > 1 || p.v < 0 || p.v > 1)
      return { ok: false, error: 'Điểm curve phải nằm trong [0,1] (nhận t=' + p.t + ', v=' + p.v + ')' };
    for (let i = 1; i < pts.length; i++) if (pts[i].t <= pts[i - 1].t)
      return { ok: false, error: 't phải tăng nghiêm ngặt (điểm ' + i + ': t=' + pts[i].t + ' <= ' + pts[i - 1].t + ')' };
    for (let i = 1; i < pts.length; i++) if (pts[i].v < pts[i - 1].v)
      return { ok: false, error: 'Curve phải đơn điệu tăng (không tua ngược): v giảm ở điểm ' + i };
    if (pts[0].t !== 0 || pts[0].v !== 0) pts.unshift({ t: 0, v: 0 });
    if (pts[pts.length - 1].t !== 1 || pts[pts.length - 1].v !== 1) pts.push({ t: 1, v: 1 });
    // hệ số dốc từng đoạn (tốc độ phát lại cục bộ): >1 = nhanh, <1 = chậm.
    const segments = [];
    for (let i = 1; i < pts.length; i++) {
      const dt = pts[i].t - pts[i - 1].t, dv = pts[i].v - pts[i - 1].v;
      segments.push({ from: pts[i - 1], to: pts[i], speed: dt > 0 ? +(dv / dt).toFixed(3) : null });
    }
    return { ok: true, curve: { mode: m, points: pts, segments },
      note: 'Curve ' + m + ' ' + pts.length + ' điểm · tốc độ đoạn: ' + segments.map(s => s.speed + '×').join(', ') + ' (1× = tốc độ gốc).' };
  }
  function sampleTimeRemap(curve, u) {
    const pts = curve.points;
    u = clamp01(u);
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    let i = 1;
    while (i < pts.length - 1 && pts[i].t < u) i++;
    const a = pts[i - 1], b = pts[i];
    const s = (u - a.t) / (b.t - a.t);
    if (curve.mode === 'linear' || b.t === a.t) return a.v + (b.v - a.v) * s;
    // bezier: control points tại 1/3 và 2/3 đoạn theo x, y theo đầu/cuối
    // → đường cong mượt qua 2 điểm; giải x(s) bằng chia đôi (đơn điệu theo x).
    const cx1 = a.t + (b.t - a.t) / 3, cx2 = a.t + 2 * (b.t - a.t) / 3;
    const cy1 = a.v, cy2 = b.v;
    const bx = t => { const mt = 1 - t; return mt * mt * mt * a.t + 3 * mt * mt * t * cx1 + 3 * mt * t * t * cx2 + t * t * t * b.t; };
    const by = t => { const mt = 1 - t; return mt * mt * mt * a.v + 3 * mt * mt * t * cy1 + 3 * mt * t * t * cy2 + t * t * t * b.v; };
    let lo = 0, hi = 1;
    for (let it = 0; it < 24; it++) { const mid = (lo + hi) / 2; if (bx(mid) < u) lo = mid; else hi = mid; }
    return by((lo + hi) / 2);
  }
  /* Áp time-remap lên clip: lấy mẫu lại theo thời gian đã remap (POSE.sample =
     slerp xoay + lerp tịnh tiến — cùng nền với MOCAPX.resampleClip).
     framesOut mặc định = frames gốc (chỉ đổi PHÂN BỐ thời gian, không đổi độ dài). */
  function applyTimeRemapToClip(sc, anim, curveInput, opts = {}) {
    const cr = curveInput && curveInput.ok !== undefined ? curveInput : createTimeRemapCurve(curveInput && curveInput.points ? curveInput.points : curveInput, curveInput && curveInput.mode);
    if (!cr.ok) return cr;
    const curve = cr.curve;
    const POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const nOut = Math.max(2, opts.framesOut || anim.n);
    const MX = has('MOCAPX');
    const out = MX && typeof MX.cloneAnim === 'function'
      ? MX.cloneAnim(anim, (anim.name || 'clip') + '_remap')
      : { name: (anim.name || 'clip') + '_remap', fps: anim.fps, n: nOut, tracks: new Map() };
    out.fps = anim.fps; out.n = nOut;
    if (MX && typeof MX.cloneAnim === 'function') { out.tracks = new Map(); }
    const joints = sc.joints;
    for (let k = 0; k < nOut; k++) {
      const u = nOut > 1 ? k / (nOut - 1) : 0;
      const uSrc = sampleTimeRemap(curve, u);
      const fSrc = uSrc * (anim.n - 1);
      POSE.writeFrame(out, k, POSE.sample(sc, anim, fSrc), joints);
    }
    out.name = (anim.name || 'clip') + '_remap';
    const speeds = curve.segments.map(s => s.speed);
    return { ok: true, anim: out, curve, framesBefore: anim.n, framesAfter: nOut,
      minSpeed: Math.min(...speeds), maxSpeed: Math.max(...speeds),
      note: 'Time-remap ' + curve.mode + ': ' + anim.n + 'f → ' + nOut + 'f, tốc độ cục bộ ' + Math.min(...speeds) + '×–' + Math.max(...speeds) + '×. Clip gốc không đổi.' };
  }

  /* ================= 6 · STABILIZATION (translation-only) ================= */
  const STAB_NOT_IMPLEMENTED = {
    rotation: 'Rotation stabilization — NOT IMPLEMENTED: chưa ước tính góc xoay camera (cần ≥2 điểm theo dõi + giải xoay). Chỉ bù dịch chuyển.',
    scale: 'Scale stabilization — NOT IMPLEMENTED: chưa ước tính zoom/scale (cần ≥2 điểm theo dõi + tỉ lệ khoảng cách). Chỉ bù dịch chuyển.',
    gyro: 'Gyro-based stabilization — NOT IMPLEMENTED: không đọc cảm biến con quay của camera; chỉ dùng điểm ảnh theo dõi.',
  };
  function stabilizationStatus() {
    return { translation: { supported: true, method: 'block-matching (template matching SAD) trên frame xám — theo dõi 1 điểm, bù dịch chuyển; ghi rõ KHÔNG phải optical-flow dense' },
      rotation: { supported: false, reason: STAB_NOT_IMPLEMENTED.rotation },
      scale: { supported: false, reason: STAB_NOT_IMPLEMENTED.scale },
      gyro: { supported: false, reason: STAB_NOT_IMPLEMENTED.gyro } };
  }
  /* Block matching: tìm vị trí khớp mẫu (halfWin) nhất quanh (px,py) trong
     bán kính search (pixel). Trả {x, y, sad, conf} — conf = 1 - sad/sadWorst. */
  function blockMatchShift(prev, curr, w, h, px, py, searchRadius, halfWin) {
    const R = searchRadius == null ? 8 : searchRadius, HW = halfWin == null ? 5 : halfWin;
    const x0 = clamp(Math.round(px) - HW, 0, w - 1), x1 = clamp(Math.round(px) + HW, 0, w - 1);
    const y0 = clamp(Math.round(py) - HW, 0, h - 1), y1 = clamp(Math.round(py) + HW, 0, h - 1);
    if (x1 - x0 < 2 || y1 - y0 < 2) return { ok: false, error: 'Điểm theo dõi quá gần biên frame' };
    const sadAt = (dx, dy) => { let s = 0, n = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const cx = x + dx, cy = y + dy;
        if (cx < 0 || cx >= w || cy < 0 || cy >= h) continue;
        s += Math.abs(prev[y * w + x] - curr[cy * w + cx]); n++; }
      return n ? s / n : Infinity; };
    let best = { dx: 0, dy: 0, sad: sadAt(0, 0) };
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx === 0 && dy === 0) continue;
      const s = sadAt(dx, dy);
      if (s < best.sad) best = { dx, dy, sad: s };
    }
    const worst = 255; // SAD trung bình tối đa có thể (0..255)
    return { ok: true, dx: best.dx, dy: best.dy, x: px + best.dx, y: py + best.dy,
      sad: +best.sad.toFixed(2), conf: +clamp01(1 - best.sad / worst).toFixed(3) };
  }
  /* Theo dõi 1 điểm qua nhiều frame xám. frames: [{data:Uint8Array|Array, w, h}]. */
  function trackPoint(frames, start, opts = {}) {
    if (!Array.isArray(frames) || frames.length < 2) return { ok: false, error: 'Cần ≥ 2 frame xám để theo dõi điểm' };
    const R = opts.searchRadius ?? 8, HW = opts.halfWin ?? 5;
    let p = { x: start.x, y: start.y };
    const points = [{ x: p.x, y: p.y, conf: 1 }], confs = [1];
    let lost = 0;
    for (let k = 1; k < frames.length; k++) {
      const a = frames[k - 1], b = frames[k];
      if (!a || !b || a.w !== b.w || a.h !== b.h) return { ok: false, error: 'Frame ' + k + ' khác kích thước frame trước' };
      const r = blockMatchShift(a.data, b.data, a.w, a.h, p.x, p.y, R, HW);
      if (!r.ok) return { ok: false, error: 'Frame ' + k + ': ' + r.error };
      p = { x: r.x, y: r.y };
      points.push({ x: r3(r.x), y: r3(r.y), conf: r.conf });
      confs.push(r.conf);
      if (r.conf < (opts.minConf ?? 0.3)) lost++;
    }
    return { ok: true, points, meanConf: +r3(confs.reduce((s, c) => s + c, 0) / confs.length),
      lostFrames: lost, note: 'Theo dõi block-matching ' + frames.length + ' frame · conf TB ' + r3(confs.reduce((s, c) => s + c, 0) / confs.length) + ' · mất dấu ' + lost + ' frame (conf < ' + (opts.minConf ?? 0.3) + ').' };
  }
  /* Từ quỹ đạo điểm theo dõi → offset bù rung từng frame (chuẩn hoá 0..1).
     offset[k] = smoothed[k] − raw[k]: trừ rung tần số cao, giữ chuyển động
     có chủ ý (pan chậm). smoothing = cửa sổ trung bình trượt (frame, lẻ). */
  function computeStabilizationOffsets(points, opts = {}) {
    if (!Array.isArray(points) || points.length < 3) return { ok: false, error: 'Cần ≥ 3 điểm quỹ đạo để tính offset chống rung' };
    const win = opts.smoothingWindow ?? 5;
    const half = Math.floor(win / 2);
    const smooth = points.map((_, k) => {
      let sx = 0, sy = 0, n = 0;
      for (let q = Math.max(0, k - half); q <= Math.min(points.length - 1, k + half); q++) { sx += points[q].x; sy += points[q].y; n++; }
      return { x: sx / n, y: sy / n };
    });
    const offsets = points.map((p, k) => ({ dx: r3(smooth[k].x - p.x), dy: r3(smooth[k].y - p.y) }));
    const rms = arr => Math.sqrt(arr.reduce((s, o) => s + o.dx * o.dx + o.dy * o.dy, 0) / arr.length);
    const rawJitter = rms(points.map((p, k) => k ? { dx: p.x - points[k - 1].x, dy: p.y - points[k - 1].y } : { dx: 0, dy: 0 }));
    const corJitter = rms(points.map((p, k) => { const c = { x: p.x + offsets[k].dx, y: p.y + offsets[k].dy };
      const pc = k ? { x: points[k - 1].x + offsets[k - 1].dx, y: points[k - 1].y + offsets[k - 1].dy } : c;
      return { dx: c.x - pc.x, dy: c.y - pc.y }; }));
    const maxShift = Math.max(...offsets.map(o => Math.hypot(o.dx, o.dy)));
    return { ok: true, offsets, maxShift: r3(maxShift),
      meanShift: r3(offsets.reduce((s, o) => s + Math.hypot(o.dx, o.dy), 0) / offsets.length),
      jitterBefore: r3(rawJitter), jitterAfter: r3(corJitter),
      note: 'Translation-only: bù dịch chuyển từng frame (max ' + r3(maxShift) + ' đơn vị chuẩn hoá) · jitter điểm ' + r3(rawJitter) + ' → ' + r3(corJitter) + '. Xoay/scale KHÔNG bù (NOT IMPLEMENTED).' };
  }
  function applyOffsetsToPoints(points, offsets) {
    if (points.length !== offsets.length) return { ok: false, error: 'Số điểm (' + points.length + ') khác số offset (' + offsets.length + ')' };
    return { ok: true, points: points.map((p, k) => ({ x: r3(p.x + offsets[k].dx), y: r3(p.y + offsets[k].dy), conf: p.conf })) };
  }
  /* Chống rung trên take MediaPipe: lấy toạ độ ảnh (img 0..1) của 1 khớp làm
     điểm theo dõi, bù rung cho TOÀN BỘ 33 khớp (img). Sửa tại chỗ như
     VIDEOMOCAP.occlusionRecovery (ghi rõ trong note + trả stats). */
  function stabilizeTake2D(tk, jointIdx, opts = {}) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    const ji = jointIdx == null ? 0 : jointIdx;
    if (ji < 0 || ji >= 33) return { ok: false, error: 'jointIdx phải 0–32 (nhận ' + ji + ')' };
    const pts = [];
    for (let k = 0; k < tk.n; k++) pts.push({ x: tk.img[(k * 33 + ji) * 2], y: tk.img[(k * 33 + ji) * 2 + 1], conf: tk.vis[k * 33 + ji] });
    const off = computeStabilizationOffsets(pts, opts);
    if (!off.ok) return off;
    for (let k = 0; k < tk.n; k++) for (let i = 0; i < 33; i++) {
      tk.img[(k * 33 + i) * 2] = clamp01(tk.img[(k * 33 + i) * 2] + off.offsets[k].dx);
      tk.img[(k * 33 + i) * 2 + 1] = clamp01(tk.img[(k * 33 + i) * 2 + 1] + off.offsets[k].dy);
    }
    return { ok: true, take: tk, jointIdx: ji, offsets: off.offsets,
      maxShift: off.maxShift, meanShift: off.meanShift,
      jitterBefore: off.jitterBefore, jitterAfter: off.jitterAfter,
      note: 'Chống rung translation-only trên take: bù toạ độ ảnh 2D theo khớp ' + ji + ' · jitter ' + off.jitterBefore + ' → ' + off.jitterAfter + '. Toạ độ world 3D (tk.w) KHÔNG đổi — chống rung này chỉ ổn định khung hình/điểm 2D, pose 3D chạy sau trên frame đã ổn định trong trình duyệt.' };
  }

  /* ================= 7 · IMPORT QUEUE + PROGRESS/HỦY ================= */
  function createImportQueue() {
    const items = [];
    let seq = 0;
    return {
      add(fileLike, meta) {
        const id = 'viq-' + (++seq);
        const it = { id, name: fileLike.name || '', sizeBytes: fileLike.size || 0,
          relativePath: fileLike.webkitRelativePath || fileLike.name || '',
          status: 'pending', meta: meta || null, fpsSettings: null, error: null, progress: 0 };
        items.push(it); return it;
      },
      remove(id) { const i = items.findIndex(x => x.id === id); if (i >= 0) items.splice(i, 1); return i >= 0; },
      clear() { items.length = 0; },
      list() { return items.map(x => ({ ...x })); },
      get(id) { return items.find(x => x.id === id) || null; },
      setStatus(id, status, extra) { const it = items.find(x => x.id === id); if (!it) return false;
        it.status = status; if (extra) Object.assign(it, extra); return true; },
      summary() { const c = s => items.filter(x => x.status === s).length;
        return { total: items.length, pending: c('pending'), probing: c('probing'), ready: c('ready'), running: c('running'), done: c('done'), error: c('error') }; },
    };
  }
  /* Tiến trình cho tác vụ nặng: % + bước hiện tại + ETA (từ tốc độ đã chạy) + hủy. */
  function createProgress(total, label) {
    const t0 = Date.now();
    const st = { total: Math.max(1, total || 1), done: 0, label: label || 'đang chạy',
      step: '', cancelled: false, startedAt: t0 };
    return {
      state: st,
      update(done, step) {
        st.done = clamp(done, 0, st.total); if (step !== undefined) st.step = step;
        const pct = st.done / st.total;
        const el = Date.now() - t0;
        const etaMs = st.done > 0 && pct < 1 ? Math.round(el * (1 - pct) / pct) : 0;
        return { pct: +pct.toFixed(3), percent: Math.round(pct * 100), done: st.done, total: st.total,
          step: st.step, elapsedMs: el, etaMs, etaSec: +(etaMs / 1000).toFixed(1), cancelled: st.cancelled };
      },
      cancel() { st.cancelled = true; return true; },
      get cancelled() { return st.cancelled; },
    };
  }
  /* Chạy tuần tự từng item; worker(item, i, progress) có thể ném lỗi → ghi
     vào kết quả, không dừng cả batch. signal (AbortSignal) → dừng giữa chừng. */
  async function runBatchSequential(items, worker, opts = {}) {
    const onProgress = opts.onProgress || (() => {});
    const prog = createProgress(items.length, opts.label || 'batch');
    const results = [];
    for (let i = 0; i < items.length; i++) {
      if (prog.cancelled || (opts.signal && opts.signal.aborted)) {
        results.push({ item: items[i], ok: false, error: 'Đã hủy', cancelled: true });
        onProgress(prog.update(i, 'Đã hủy ở item ' + (i + 1) + '/' + items.length));
        break;
      }
      const p = prog.update(i, 'Item ' + (i + 1) + '/' + items.length);
      onProgress(p);
      try { const r = await worker(items[i], i, prog);
        results.push({ item: items[i], ok: true, result: r });
      } catch (e) { results.push({ item: items[i], ok: false, error: e.message || String(e) }); }
      onProgress(prog.update(i + 1, 'Xong item ' + (i + 1) + '/' + items.length));
    }
    return { ok: true, results, done: results.filter(r => r.ok).length,
      failed: results.filter(r => !r.ok).length, cancelled: prog.cancelled,
      progress: prog };
  }
  /* Batch nhiều video qua MediaPipe — ỦY QUYỀN MOCAP2.batchVideos, nhưng BẮT
     BUỘC checkMediaPipe() trước (CDN lỗi trong VM → báo NOT CONNECTED, không
     chạy giả). files: File[] thật (cần DOM). */
  async function batchImportVideos(files, opts = {}, onProgress, log) {
    const VM = need(has('VIDEOMOCAP'), 'VIDEOMOCAP (135_videomocap.js)');
    const chk = await VM.checkMediaPipe();
    if (!chk.reachable) return { ok: false, error: 'MediaPipe NOT CONNECTED: ' + (chk.reason || 'không tới được CDN') + ' — không chạy batch giả. Kiểm mạng/CDN rồi thử lại.', results: [] };
    const M2 = need(has('MOCAP2'), 'MOCAP2 (28_mocap2.js)');
    const results = await M2.batchVideos(files, opts, onProgress, log || (() => {}));
    return { ok: true, results, done: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length };
  }

  /* ================= TỰ KIỂM (Node + trình duyệt, không DOM) ================= */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      const needAll = ['M', 'SK', 'MOCAP', 'SOLVE', 'POSE', 'RIG', 'MOCAPX', 'VIDEOMOCAP'];
      const miss = needAll.filter(n => !has(n));
      mk('VIDEOIMPORT · đủ module lõi', miss.length === 0 ? 'PASS' : 'FAIL',
        miss.length ? 'thiếu: ' + miss.join(', ') : 'đủ ' + needAll.length + ' module');
      if (miss.length) return finish(checks);
      // FPS presets + cờ giữ gốc
      const all = fpsPresets();
      mk('161 · FPS presets đủ 24/25/30/50/60/120/240',
        JSON.stringify(all) === JSON.stringify([24, 25, 30, 50, 60, 120, 240]) ? 'PASS' : 'FAIL', all.join(', '));
      const keep = resolveFpsSettings(24, { preset: 60, keepOriginalFps: true });
      const res = resolveFpsSettings(24, { preset: 60 });
      const orig = resolveFpsSettings(30, { preset: 'original' });
      const bad = resolveFpsSettings(24, { preset: 999 });
      mk('161 · cờ GIỮ FPS GỐC thắng preset (24 giữ, không resample)',
        keep.ok && keep.outputFps === 24 && !keep.resampleNeeded && res.ok && res.outputFps === 60 && res.resampleNeeded
          && orig.ok && orig.outputFps === 30 && !bad.ok ? 'PASS' : 'FAIL',
        'giữ: ' + (keep.ok ? keep.outputFps + 'fps resample=' + keep.resampleNeeded : 'loi')
          + ' · preset60: ' + (res.ok ? res.outputFps + 'fps resample=' + res.resampleNeeded : 'loi')
          + ' · original: ' + (orig.ok ? orig.outputFps + 'fps' : 'loi') + ' · preset 999 từ chối: ' + (!bad.ok ? 'đúng' : 'SAI'));
      // multi-video + thư mục (fake File-like, không cần DOM)
      const col = collectVideoFiles([
        { name: 'vo1.mp4', size: 1000, webkitRelativePath: 'vo-thuat/vo1.mp4' },
        { name: 'vo2.webm', size: 2000, webkitRelativePath: 'vo-thuat/vo2.webm' },
        { name: 'anh.png', size: 500, webkitRelativePath: 'vo-thuat/anh.png' },
        { name: 'vo1.mp4', size: 1000, webkitRelativePath: 'vo-thuat/vo1.mp4' },
      ]);
      mk('161 · multi-video + thư mục (3 video nhận — gồm 1 trùng tên, 1 png loại, trùng tên báo)',
        col.ok && col.count === 3 && col.rejectedCount === 1 && col.duplicates.length === 1
          && col.folders['vo-thuat'] === 3 ? 'PASS' : 'FAIL',
        'nhận ' + col.count + ' · loại ' + col.rejectedCount + ' · trùng ' + col.duplicates.length + ' · thư mục vo-thuat: ' + (col.folders['vo-thuat'] || 0));
      const drop = collectDropFiles([{ name: 'keo.mp4', size: 10 }]);
      mk('161 · drag & drop nhận video (source=drag-drop)',
        drop.ok && drop.source === 'drag-drop' && drop.count === 1 ? 'PASS' : 'FAIL', drop.note.slice(0, 60) + '…');
      // URL: chỉ kiểm tra, không tải
      const uOk = validateUrlForImport('https://example.com/video/vo-su.mp4');
      const uBad = validateUrlForImport('ftp://example.com/v.mp4');
      const uYt = validateUrlForImport('https://www.youtube.com/watch?v=abc');
      const plan = urlImportPlan('https://example.com/video/vo-su.mp4');
      mk('161 · URL validate (mp4 ok / ftp từ chối / YouTube cảnh báo + plan 4 bước, cần quyền)',
        uOk.ok && uOk.needsPermission && !uBad.ok && uYt.ok && uYt.warns.length > 0
          && plan.ok && plan.steps.length === 4 ? 'PASS' : 'FAIL',
        'mp4: ' + (uOk.ok ? 'ok, cần quyền' : 'loi') + ' · ftp: ' + (uBad.ok ? 'NHAN SAI' : 'từ chối')
          + ' · YouTube cảnh báo: ' + uYt.warns.length + ' · plan: ' + plan.steps.length + ' bước');
      // audio: không bịa
      const aNone = probeAudioMeta({});
      const aYes = probeAudioMeta({ hasAudioTrack: true, audioDurationSec: 10.5, codec: 'aac', channels: 2, sampleRateHz: 44100 });
      const aNo = probeAudioMeta({ hasAudioTrack: false });
      mk('161 · audio metadata (không đọc được → NOT_AVAILABLE, không bịa)',
        aNone.status === 'NOT_AVAILABLE' && aYes.status === 'AVAILABLE' && aYes.audioDurationSec === 10.5
          && aNo.status === 'NO_TRACK' ? 'PASS' : 'FAIL',
        'trống: ' + aNone.status + ' · có track: ' + aYes.status + ' ' + aYes.audioDurationSec + 's aac · không track: ' + aNo.status);
      // ffprobe parse
      const ff = probeVideoFromFfprobe({ streams: [
        { codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, r_frame_rate: '24/1', avg_frame_rate: '24/1', nb_frames: '240', duration: '10.0' },
        { codec_type: 'audio', codec_name: 'aac', channels: 2, sample_rate: '44100', duration: '10.0' } ],
        format: { duration: '10.0' } });
      mk('161 · probe ffprobe (1280×720 24fps 240f + audio aac)',
        ff.ok && ff.fps === 24 && ff.frameCount === 240 && ff.audio.status === 'AVAILABLE' ? 'PASS' : 'FAIL',
        ff.ok ? ff.width + '×' + ff.height + ' · ' + ff.fps + 'fps · ' + ff.frameCount + 'f · audio ' + ff.audio.codec : ff.error);
      // time-remap trên clip thật (synth walk → solve)
      const RIG = has('RIG'), MOCAP = has('MOCAP'), SOLVE = has('SOLVE');
      const sc = RIG.build(RIG.defaults('normal'), 'mixamo', false);
      const tk = MOCAP.synth('walk', { seed: 7 });
      const anim = SOLVE.solve(sc, tk, {}).anim;
      const stKeep = resolveFpsSettings(30, { preset: 60, keepOriginalFps: true });
      const fk = applyFpsToClip(sc, anim, stKeep);
      const stRes = resolveFpsSettings(30, { preset: 60 });
      const fr = applyFpsToClip(sc, anim, stRes);
      mk('161 · applyFpsToClip (giữ gốc: 0 resample; preset 60: 30→60fps đúng số frame)',
        fk.ok && !fk.resampled && fk.framesAfter === anim.n
          && fr.ok && fr.resampled && fr.framesAfter === Math.round((anim.n - 1) * 2) + 1 ? 'PASS' : 'FAIL',
        'giữ: ' + fk.framesAfter + 'f resample=' + fk.resampled + ' · 60fps: ' + fr.framesBefore + ' → ' + fr.framesAfter + 'f');
      const crId = createTimeRemapCurve([{ t: 0, v: 0 }, { t: 1, v: 1 }], 'linear');
      const crSlow = createTimeRemapCurve([{ t: 0, v: 0 }, { t: 0.5, v: 0.25 }, { t: 1, v: 1 }], 'linear');
      const crBad = createTimeRemapCurve([{ t: 0, v: 0 }, { t: 0.5, v: 0.8 }, { t: 1, v: 0.5 }], 'linear');
      const crBez = createTimeRemapCurve([{ t: 0, v: 0 }, { t: 1, v: 1 }], 'bezier');
      mk('161 · time-remap curve (identity / chậm nửa đầu 0.5× / tua ngược từ chối / bezier)',
        crId.ok && Math.abs(sampleTimeRemap(crId.curve, 0.5) - 0.5) < 1e-9
          && crSlow.ok && Math.abs(sampleTimeRemap(crSlow.curve, 0.5) - 0.25) < 1e-9
          && !crBad.ok && crBez.ok && Math.abs(sampleTimeRemap(crBez.curve, 0.5) - 0.5) < 0.05 ? 'PASS' : 'FAIL',
        'identity(0.5)=' + (crId.ok ? sampleTimeRemap(crId.curve, 0.5) : '?')
          + ' · slow(0.5)=' + (crSlow.ok ? sampleTimeRemap(crSlow.curve, 0.5) : '?')
          + ' · ngược: ' + (!crBad.ok ? 'từ chối' : 'NHAN SAI')
          + ' · bezier(0.5)=' + (crBez.ok ? sampleTimeRemap(crBez.curve, 0.5).toFixed(3) : '?'));
      const rm = applyTimeRemapToClip(sc, anim, crSlow.curve, {});
      const rmBad = applyTimeRemapToClip(sc, anim, [{ t: 0, v: 0 }, { t: 1, v: 0.2 }, { t: 0.5, v: 0.9 }], {});
      mk('161 · applyTimeRemapToClip (giữ số frame, đổi phân bố thời gian; curve lỗi từ chối)',
        rm.ok && rm.anim.n === anim.n && rm.minSpeed === 0.5 && rm.maxSpeed === 1.5 && !rmBad.ok ? 'PASS' : 'FAIL',
        rm.ok ? rm.framesBefore + 'f → ' + rm.framesAfter + 'f · tốc độ ' + rm.minSpeed + '×–' + rm.maxSpeed + '×' : rm.error);
      // stabilization: block matching trên frame synth (chấm sáng dịch 3px)
      const W = 32, H = 32;
      const mkFrame = dx => { const d = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d[y * W + x] = (x - 10 - dx) * (x - 10 - dx) + (y - 16) * (y - 16) < 25 ? 200 : 20;
        return { data: d, w: W, h: H }; };
      const f0 = mkFrame(0), f1 = mkFrame(3);
      const bm = blockMatchShift(f0.data, f1.data, W, H, 10, 16, 8, 5);
      const tr = trackPoint([f0, f1, mkFrame(5)], { x: 10, y: 16 }, {});
      const noisy = [];
      for (let k = 0; k < 21; k++) noisy.push({ x: 0.5 + (k % 2 ? 0.004 : -0.004), y: 0.5, conf: 1 });
      const off = computeStabilizationOffsets(noisy, { smoothingWindow: 5 });
      const stab = stabilizationStatus();
      mk('161 · stabilization translation-only (block-match tìm đúng +3px; jitter rung giảm; xoay/scale NOT_IMPLEMENTED)',
        bm.ok && bm.dx === 3 && tr.ok && Math.abs(tr.points[2].x - 15) < 1.5
          && off.ok && off.jitterAfter < off.jitterBefore && !stab.rotation.supported && !stab.scale.supported ? 'PASS' : 'FAIL',
        'block-match dx=' + (bm.ok ? bm.dx : '?') + ' (đúng +3) · track f2 x=' + (tr.ok ? tr.points[2].x : '?')
          + ' · jitter ' + (off.ok ? off.jitterBefore + ' → ' + off.jitterAfter : '?')
          + ' · xoay/scale: NOT_IMPLEMENTED');
      // stabilizeTake2D trên take synth (khớp 0 = mũi)
      const tk2 = MOCAP.synth('walk', { seed: 7 });
      const st2 = stabilizeTake2D(tk2, 0, { smoothingWindow: 5 });
      mk('161 · stabilizeTake2D (bù img 2D, không đổi world 3D)',
        st2.ok && st2.offsets.length === tk2.n ? 'PASS' : 'FAIL',
        st2.ok ? tk2.n + ' offset · maxShift ' + st2.maxShift + ' · jitter ' + st2.jitterBefore + ' → ' + st2.jitterAfter : st2.error);
      // progress + batch + queue
      const q = createImportQueue();
      q.add({ name: 'a.mp4', size: 1 }); q.add({ name: 'b.mp4', size: 2 });
      const qs = q.summary();
      const pg = createProgress(4, 'test');
      const p1 = pg.update(1, 'bước 1');
      mk('161 · queue + progress (2 pending; 1/4 = 25% + ETA số)',
        qs.total === 2 && qs.pending === 2 && p1.percent === 25 && Number.isFinite(p1.etaMs) ? 'PASS' : 'FAIL',
        'queue ' + qs.total + ' · progress ' + p1.percent + '% · ETA ' + p1.etaSec + 's');
    } catch (e) {
      mk('VIDEOIMPORT · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length, fail = cs.filter(c => c.st === 'FAIL').length;
      return { pass, fail, checks: cs };
    }
  }
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('VI', 'VIDEOIMPORT.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('VI', 'Video Import Pro · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('VI', 'Video Import Pro · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'VIDEOIMPORT.selfCheck()'));
  }

  return { VERSION, FPS_PRESETS,
    fpsPresets, resolveFpsSettings, applyFpsToClip,
    collectVideoFiles, collectDropFiles, groupByFolder,
    validateUrlForImport, checkUrlReachable, urlImportPlan, URL_GUIDANCE, parseUrl,
    probeAudioMeta, probeVideoFromFfprobe, probeVideoElementExtended,
    createTimeRemapCurve, sampleTimeRemap, applyTimeRemapToClip,
    stabilizationStatus, blockMatchShift, trackPoint,
    computeStabilizationOffsets, applyOffsetsToPoints, stabilizeTake2D,
    createImportQueue, createProgress, runBatchSequential, batchImportVideos,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.VIDEOIMPORT = VIDEOIMPORT;
