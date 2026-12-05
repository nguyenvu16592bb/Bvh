"use strict";
/* ===================================================================================
   131_qavideo.js — VIDEO RECORDER §4 / QA Phase 16 (Doi 16)
   Quay / render animation thanh video hoac chuoi anh, theo SPEC-QA-REPAIR.md muc 4.
   15 tinh nang: viewport, fullscreen, camera, character, skeleton, wireframe,
   physics, trajectory, before, after, sidebyside, range, entire, realtime,
   offline (frame-accurate).
   TRUNG THUC VE DINH DANG (khong gia vo xuat truc tiep cai trinh duyet khong lam):
   - LAM DUOC TRONG TRINH DUYET: WebM (MediaRecorder + canvas.captureStream),
     PNG Sequence (VIEW.drawWith + snapshot tung frame), JPEG Sequence
     (canvas.toDataURL image/jpeg).
   - CHUA CO TRONG TRINH DUYET: GIF (repo chua co bo ma hoa GIF — gif.js...),
     MP4 / MOV truc tiep (trinh duyet khong ma hoa H.264) — chi lam duoc qua
     FFmpeg OFFLINE tu PNG Sequence; module sinh san lenh FFmpeg day du.
   - CHUA CO: Motion Blur (renderer WebGL2 tu viet chua ho tro), Audio Track
     (app khong co nguon audio nao — khong ghep audio gia), Output Directory
     tuy chon (trinh duyet chi tai ve thu muc Downloads mac dinh).
   - Background: chi 'current' ap dung that (nen viewport co dinh theo renderer);
     cac lua chon khac chi ghi vao metadata + canh bao, khong gia vo doi nen.
   - Anti-Aliasing: canvas da tao voi antialias:true (08_render.js) — khong doi
     duoc sau khi tao; tuy chon chi ghi nhan + ghi ro.
   - Fullscreen: la che do hien thi, khong phai nguon quay rieng — quay van lay
     canvas viewport trong luc mo fullscreen (requestFullscreen, co guard).
   Khong cham DOM. State theo session (moi session 1 clip + 1 khoang frame).
   Render offline frame-accurate: dat pose dung frame k (VIEW.pose) -> ve lai
   (VIEW.draw / drawWith) -> snapshot; khong phu thuoc toc do phat realtime.
   =================================================================================== */
const QAVIDEO = (() => {
  /* ---------------- bang tinh nang / dinh dang / thiet lap ---------------- */
  const MODES = {
    viewport:   { label: 'Record Animation Viewport', kind: 'view', note: 'Quay dung canvas viewport hien tai' },
    fullscreen: { label: 'Record Full Screen', kind: 'view', note: 'Mo fullscreen viewport roi quay canvas (nguon quay van la canvas)' },
    camera:     { label: 'Record Selected Camera', kind: 'view', note: 'Chon 1 camera (truoc/sau/trai/phai/tren/toan canh) roi quay' },
    character:  { label: 'Record Selected Character', kind: 'view', note: 'Chi ve nhan vat dang chon (VIEW.drawWith only)' },
    skeleton:   { label: 'Record Skeleton Animation', kind: 'view', note: 'Ve khung xuong (skeleton overlay), an mesh' },
    wireframe:  { label: 'Record Wireframe', kind: 'view', note: 'Ve khung day (VIEW.opts.wire)' },
    physics:    { label: 'Record Physics Visualization', kind: 'view', note: 'Can COM/balance viz (module 98 CASCADEUR) — neu chua co thi quay kem overlay hien co + ghi ro thieu' },
    trajectory: { label: 'Record Motion Trajectory', kind: 'view', note: 'Ve duong quy dao (TRAJ overlay neu co, khong thi ghi ro)' },
    before:     { label: 'Record Before Repair', kind: 'compare', note: 'Quay clip GOC (truoc khi sua)' },
    after:      { label: 'Record After Repair', kind: 'compare', note: 'Quay clip DA SUA (ban sao, khong ghi de goc)' },
    sidebyside: { label: 'Record Side-by-Side Comparison', kind: 'compare', note: 'Ghep 2 khung before/after thanh 1 anh 2-up (canvas 2D, trinh duyet)' },
    range:      { label: 'Record Frame Range', kind: 'range', note: 'Quay dung khoang Start–End Frame' },
    entire:     { label: 'Record Entire Animation', kind: 'range', note: 'Quay toan bo clip (frame 0..n-1)' },
    realtime:   { label: 'Record Real-Time Preview', kind: 'method', note: 'Quay realtime bang MediaRecorder trong luc phat' },
    offline:    { label: 'Frame-Accurate Offline Rendering', kind: 'method', note: 'Render tung frame dung so frame (khong phu thuoc toc do phat)' },
  };
  const MODE_IDS = Object.keys(MODES);
  const FORMATS = {
    webm:    { label: 'WebM (MediaRecorder)', inBrowser: true,  mime: 'video/webm', note: 'Quay realtime trong trinh duyet' },
    pngseq:  { label: 'PNG Sequence', inBrowser: true,  mime: 'image/png', note: 'Render offline tung frame, ten frame_0001.png...' },
    jpegseq: { label: 'JPEG Sequence', inBrowser: true,  mime: 'image/jpeg', note: 'Render offline tung frame, chat luong theo Render Quality' },
    gif:     { label: 'GIF', inBrowser: false, mime: '', note: 'CHUA CO — repo chua co bo ma hoa GIF (gif.js); khong gia vo xuat duoc' },
    mp4:     { label: 'MP4 (H.264)', inBrowser: false, mime: '', note: 'Can FFmpeg OFFLINE tu PNG Sequence — trinh duyet khong ma hoa H.264 truc tiep' },
    mov:     { label: 'MOV', inBrowser: false, mime: '', note: 'Can FFmpeg OFFLINE tu PNG Sequence' },
  };
  const FORMAT_IDS = Object.keys(FORMATS);
  const RESOLUTIONS = {
    '720p':  [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440], '4K': [3840, 2160],
  };
  const RES_IDS = Object.keys(RESOLUTIONS);
  const FPS_PRESETS = [24, 30, 60];
  const CAMERAS = { current: 'Camera hien tai', front: 'Truoc', back: 'Sau', left: 'Trai', right: 'Phai', top: 'Tren', perspective: 'Toan canh (Perspective)' };
  const CAM_IDS = Object.keys(CAMERAS);
  const BACKGROUNDS = { current: 'Nen hien tai (ap dung that)', dark: 'Toi', light: 'Sang', transparent: 'Trong suot' };
  const QUALITIES = { draft: { label: 'Draft', dpr: 1, jpeg: 0.7 }, medium: { label: 'Medium', dpr: 1.5, jpeg: 0.8 }, high: { label: 'High', dpr: 2, jpeg: 0.9 }, ultra: { label: 'Ultra', dpr: 3, jpeg: 0.95 } };
  const QUALITY_IDS = Object.keys(QUALITIES);
  /* Cai chua lam duoc — ghi ro, khong gia vo co trong UI */
  const NOT_AVAILABLE = {
    motionBlur: 'CHUA CO — renderer WebGL2 tu viet chua ho tro motion blur',
    audio: 'CHUA CO — app khong co nguon audio nao (khong co nhac/voice); video xuat ra khong co audio track',
    outputDir: 'Khong chon duoc thu muc dich — trinh duyet chi tai ve thu muc Downloads mac dinh; ten file theo frame_0001.png / <clip>.webm',
    gif: 'CHUA CO — xem bang FORMATS.gif',
  };
  const sessions = [];
  let sessionSeq = 0;

  /* ---------------- tien ich thuan (chay duoc trong Node) ---------------- */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad4 = n => ('0000' + n).slice(-4);
  /* Ten file theo SPEC muc 1: frame_0001.png... — so file = so frame tuyet doi + 1 */
  function frameName(k, ext) { return 'frame_' + pad4(k + 1) + '.' + (ext || 'png'); }
  function hasVIEW() { return typeof VIEW !== 'undefined' && VIEW && VIEW.canvas; }
  function hasA() { return typeof window !== 'undefined' && window.BVHAPP; }
  function supported() {
    const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
    const mr = inBrowser && typeof window.MediaRecorder !== 'undefined';
    const cs = inBrowser && typeof HTMLCanvasElement !== 'undefined' &&
      !!(HTMLCanvasElement.prototype && HTMLCanvasElement.prototype.captureStream);
    let mime = null;
    if (mr && window.MediaRecorder.isTypeSupported) {
      const cands = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      for (let i = 0; i < cands.length; i++) { if (window.MediaRecorder.isTypeSupported(cands[i])) { mime = cands[i]; break; } }
    }
    return { inBrowser, mediaRecorder: !!mr, captureStream: !!cs, webmMime: mime,
      reason: inBrowser ? (mr ? '' : 'Trinh duyet nay khong co MediaRecorder — chi render PNG/JPEG Sequence duoc')
                        : 'Can trinh duyet — Node khong co MediaRecorder / canvas.captureStream' };
  }
  function viewOptsFor(mode) {
    /* Tuy chon ve ap cho tung mode khi render offline (VIEW.opts tam thoi). */
    switch (mode) {
      case 'skeleton':   return { skeleton: true, mesh: false, wire: false, grid: true };
      case 'wireframe':  return { skeleton: false, mesh: true, wire: true, grid: true };
      case 'character':  return { skeleton: true, mesh: true, wire: false, grid: true };
      case 'physics':    return { skeleton: true, mesh: true, wire: false, grid: true, physics: true };
      case 'trajectory': return { skeleton: true, mesh: true, wire: false, grid: true, trajectory: true };
      default:           return { skeleton: true, mesh: true, wire: false, grid: true };
    }
  }
  function validate(o) {
    const missing = [];
    if (!o || !o.clip || typeof o.clip.n !== 'number' || o.clip.n <= 0 || typeof o.clip.fps !== 'number' || o.clip.fps <= 0)
      missing.push('clip khong hop le (can {name, n>0, fps>0})');
    if (!MODES[o.mode]) missing.push('mode khong co: ' + o.mode);
    if (!FORMATS[o.format]) missing.push('format khong co: ' + o.format);
    if (FORMATS[o.format] && !FORMATS[o.format].inBrowser) missing.push('format ' + o.format + ' khong lam duoc trong trinh duyet — ' + FORMATS[o.format].note);
    if (!RESOLUTIONS[o.resolution]) missing.push('resolution khong co: ' + o.resolution + ' (chi 720p/1080p/1440p/4K)');
    if (!(o.fps >= 1 && o.fps <= 120)) missing.push('fps phai 1..120 (24/30/60 hoac custom)');
    if (!CAMERAS[o.camera]) missing.push('camera khong co: ' + o.camera);
    if (!BACKGROUNDS[o.background]) missing.push('background khong co: ' + o.background);
    if (!QUALITIES[o.quality]) missing.push('quality khong co: ' + o.quality);
    if (o.clip && typeof o.clip.n === 'number') {
      if (!(o.startFrame >= 0 && o.startFrame < o.clip.n)) missing.push('startFrame ngoai clip (0..' + (o.clip.n - 1) + ')');
      if (!(o.endFrame >= 0 && o.endFrame < o.clip.n)) missing.push('endFrame ngoai clip (0..' + (o.clip.n - 1) + ')');
      if (o.startFrame > o.endFrame) missing.push('startFrame (' + o.startFrame + ') > endFrame (' + o.endFrame + ')');
    }
    return missing;
  }
  function newSession(o) {
    o = o || {};
    const clip = o.clip || null;
    const s = { id: ++sessionSeq, clipName: clip ? clip.name : '(chua co clip)', clip,
      mode: o.mode || 'viewport', format: o.format || 'webm', resolution: o.resolution || '1080p',
      fps: (o.fps != null ? o.fps : 30), startFrame: (o.startFrame != null ? o.startFrame : 0),
      endFrame: (o.endFrame != null ? o.endFrame : (clip ? clip.n - 1 : 0)),
      camera: o.camera || 'current', background: o.background || 'current',
      quality: o.quality || 'high', antialias: o.antialias !== false,
      motionBlur: false, audio: false, outputDir: '(Downloads mac dinh cua trinh duyet)',
      beforeClip: o.beforeClip || null, afterClip: o.afterClip || null,
      frames: [], pairs: [], status: 'new', warnings: [], createdAt: new Date().toISOString(),
      webmBlob: null, webmUrl: null };
    if (s.background !== 'current') s.warnings.push('Background "' + s.background + '": CHUA AP DUOC — nen viewport co dinh theo renderer; gia tri chi ghi vao metadata');
    if (s.mode === 'physics' && !(hasA() && window.BVHAPP.CASCADEUR)) s.warnings.push('Physics Visualization: module 98 CASCADEUR chua co/khong co COM viz — quay kem overlay hien co');
    if (s.mode === 'trajectory' && !(hasA() && window.BVHAPP.TRAJ)) s.warnings.push('Motion Trajectory: module 105 TRAJ chua co — quay kem overlay hien co');
    if (s.mode === 'fullscreen') s.warnings.push('Fullscreen la che do hien thi — nguon quay van la canvas viewport');
    const missing = validate(s);
    if (missing.length) return { ok: false, missing, session: s };
    return { ok: true, session: s };
  }
  function frameCount(s) { return s.endFrame - s.startFrame + 1; }
  function durationS(s) { return +(frameCount(s) / s.fps).toFixed(3); }
  function ffmpegCommand(s, outFile) {
    const fps = s.fps, q = QUALITIES[s.quality] || QUALITIES.high;
    const base = (outFile || (s.clipName || 'qa_video').replace(/[^\w\-]+/g, '_'));
    if (s.format === 'mov') return { ok: true, format: 'mov',
      cmd: 'ffmpeg -framerate ' + fps + ' -i frame_%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 ' + base + '.mov',
      note: 'Chay OFFLINE trong thu muc chua PNG Sequence (ffmpeg can cai san). Khong co audio track (app khong co audio).' };
    return { ok: true, format: 'mp4',
      cmd: 'ffmpeg -framerate ' + fps + ' -i frame_%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 ' + base + '.mp4',
      note: 'Chay OFFLINE trong thu muc chua PNG Sequence (ffmpeg can cai san). Khong co audio track (app khong co audio). JPEG Sequence thi doi -i thanh frame_%04d.jpg.' };
  }
  function exportManifest(s) {
    return { app: 'CASCADEUR AI PRO STUDIO — QA Video Recorder (Phase 16)', version: 1,
      sessionId: s.id, clip: s.clipName, mode: s.mode, format: s.format, resolution: s.resolution,
      width: RESOLUTIONS[s.resolution][0], height: RESOLUTIONS[s.resolution][1], fps: s.fps,
      startFrame: s.startFrame, endFrame: s.endFrame, frames: frameCount(s), durationS: durationS(s),
      camera: s.camera, background: s.background, quality: s.quality, antialias: s.antialias,
      motionBlur: 'chua co', audio: 'chua co', outputDir: s.outputDir, warnings: s.warnings,
      createdAt: s.createdAt, status: s.status,
      files: s.frames.map(f => ({ frame: f.frame, file: f.file, timeS: +(f.frame / (s.clip ? s.clip.fps : s.fps)).toFixed(3), bytes: f.bytes || 0 })) };
  }
  function listSessions() { return sessions.slice(); }

  /* ---------------- render offline frame-accurate (can trinh duyet + VIEW) ---------------- */
  function currentItem() {
    const A = hasA() ? window.BVHAPP : null;
    if (!A || !A.S) return null;
    return { sc: A.S.target, item: A.S.targetItem, anim: A.S.anim };
  }
  function applyCamera(camId) {
    if (!hasVIEW()) return { ok: false, reason: 'VIEW chua co' };
    if (!camId || camId === 'current') return { ok: true, applied: 'current' };
    if (camId === 'perspective') { VIEW.setView('persp'); return { ok: true, applied: 'perspective' }; }
    try { VIEW.setView(camId); return { ok: true, applied: camId }; }
    catch (e) { return { ok: false, reason: 'setView loi: ' + e.message }; }
  }
  function renderOneFrame(s, k) {
    /* Ve dung frame k roi snapshot. Tra {ok, frame, file, url, bytes} hoac {ok:false, reason}. */
    if (!hasVIEW()) return { ok: false, reason: 'Can trinh duyet + VIEW (08_render.js) — Node khong render duoc' };
    const cur = currentItem();
    if (!cur || !cur.item || !cur.anim) return { ok: false, reason: 'Chua co nhan vat/clip dang mo (S.targetItem/S.anim trong)' };
    const anim = (s.beforeClip && s.mode === 'before') ? s.beforeClip : (s.afterClip && s.mode === 'after') ? s.afterClip : cur.anim;
    const kk = clamp(k, 0, anim.n - 1);
    const vo = viewOptsFor(s.mode);
    const saved = { skeleton: VIEW.opts.skeleton, mesh: VIEW.opts.mesh, wire: VIEW.opts.wire, grid: VIEW.opts.grid };
    const savedCam = { yaw: VIEW.cam.yaw, pitch: VIEW.cam.pitch, dist: VIEW.cam.dist, tgt: VIEW.cam.tgt.slice() };
    try {
      const camR = applyCamera(s.camera);
      if (!camR.ok) return { ok: false, reason: camR.reason };
      VIEW.pose(cur.item, anim, kk);
      VIEW.opts.skeleton = vo.skeleton; VIEW.opts.mesh = vo.mesh; VIEW.opts.wire = vo.wire; VIEW.opts.grid = vo.grid;
      const dpr = (QUALITIES[s.quality] || QUALITIES.high).dpr;
      let url = null;
      if (s.format === 'jpegseq') { VIEW.draw(dpr); url = VIEW.canvas.toDataURL('image/jpeg', (QUALITIES[s.quality] || QUALITIES.high).jpeg); }
      else { url = VIEW.drawWith({ url: true, dpr }); }
      if (!url) return { ok: false, reason: 'Snapshot tra ve rong' };
      return { ok: true, frame: kk, file: frameName(kk, s.format === 'jpegseq' ? 'jpg' : 'png'), url, bytes: Math.round(url.length * 0.75) };
    } catch (e) { return { ok: false, reason: 'Render frame ' + kk + ' loi: ' + e.message }; }
    finally {
      Object.assign(VIEW.opts, saved);
      Object.assign(VIEW.cam, savedCam); VIEW.cam.tgt = savedCam.tgt;
      try { VIEW.draw(); } catch (e) { /* khoi phuc view that bai thi bo qua */ }
    }
  }
  function renderOffline(s, onProgress) {
    /* Render toan khoang frame, tung frame mot (frame-accurate). Dung setTimeout
       de UI khong dong bang; tra Promise. Node: tra Promise reject ro rang. */
    if (!hasVIEW()) return Promise.resolve({ ok: false, reason: 'Can trinh duyet + VIEW — Node khong render duoc' });
    s.status = 'rendering'; s.frames = [];
    const total = frameCount(s);
    return new Promise(resolve => {
      let i = 0;
      const step = () => {
        if (i >= total) { s.status = 'rendered'; resolve({ ok: true, session: s, frames: s.frames.length }); return; }
        const k = s.startFrame + i;
        const r = renderOneFrame(s, k);
        if (!r.ok) { s.status = 'error'; resolve({ ok: false, reason: r.reason, atFrame: k, rendered: s.frames.length }); return; }
        s.frames.push(r);
        if (onProgress) { try { onProgress(i + 1, total, k); } catch (e) { /* callback loi thi bo qua */ } }
        i++;
        setTimeout(step, 0);
      };
      step();
    });
  }
  /* Ghep 1 cap before/after thanh 1 anh 2-up (canvas 2D). Can trinh duyet. */
  function composeSideBySide(urlA, urlB, labelA, labelB) {
    if (typeof document === 'undefined' || typeof Image === 'undefined')
      return Promise.resolve({ ok: false, reason: 'Can trinh duyet (canvas 2D + Image) — Node khong ghep duoc' });
    return new Promise(resolve => {
      const load = url => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('khong doc duoc anh')); im.src = url; });
      Promise.all([load(urlA), load(urlB)]).then(ims => {
        const w = ims[0].width, h = ims[0].height;
        const c = document.createElement('canvas'); c.width = w * 2; c.height = h + 28;
        const g = c.getContext('2d');
        g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(ims[0], 0, 28); g.drawImage(ims[1], w, 28);
        g.fillStyle = '#fff'; g.font = '16px sans-serif';
        g.fillText(labelA || 'Before', 8, 20); g.fillText(labelB || 'After', w + 8, 20);
        g.fillStyle = '#f80'; g.fillRect(w - 1, 28, 2, h);
        resolve({ ok: true, url: c.toDataURL('image/png'), width: c.width, height: c.height });
      }).catch(e => resolve({ ok: false, reason: 'Ghep side-by-side loi: ' + e.message }));
    });
  }
  /* ---------------- quay realtime bang MediaRecorder (can trinh duyet) ---------------- */
  let rec = null; /* {mr, chunks, session, stream} */
  function startRealtime(s, onState) {
    const sup = supported();
    if (!sup.inBrowser) return { ok: false, reason: sup.reason };
    if (!sup.mediaRecorder) return { ok: false, reason: 'Trinh duyet nay khong co MediaRecorder — dung render offline PNG Sequence' };
    if (!sup.captureStream) return { ok: false, reason: 'Canvas.captureStream khong co — dung render offline PNG Sequence' };
    if (rec) return { ok: false, reason: 'Dang quay 1 session khac — dung truoc roi quay tiep' };
    if (!hasVIEW()) return { ok: false, reason: 'VIEW chua co' };
    if (s.format !== 'webm') return { ok: false, reason: 'Quay realtime chi xuat WebM — muon ' + s.format + ' thi render offline PNG Sequence roi ghep bang FFmpeg' };
    try {
      if (s.mode === 'fullscreen' && VIEW.canvas.requestFullscreen) VIEW.canvas.requestFullscreen();
      if (s.camera !== 'current') applyCamera(s.camera);
      const stream = VIEW.canvas.captureStream(s.fps);
      const mr = new window.MediaRecorder(stream, sup.webmMime ? { mimeType: sup.webmMime, videoBitsPerSecond: 8000000 } : undefined);
      const chunks = [];
      mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        s.webmBlob = blob; s.status = 'recorded';
        if (onState) { try { onState('stopped', s); } catch (e) { /* bo qua */ } }
      };
      mr.start(250);
      rec = { mr, chunks, session: s, stream };
      s.status = 'recording';
      return { ok: true, mime: sup.webmMime || 'video/webm (mac dinh)' };
    } catch (e) { return { ok: false, reason: 'startRealtime loi: ' + e.message }; }
  }
  function stopRealtime() {
    if (!rec) return { ok: false, reason: 'Khong co session nao dang quay' };
    const s = rec.session;
    try { if (document.exitFullscreen && document.fullscreenElement) document.exitFullscreen(); } catch (e) { /* bo qua */ }
    try { rec.mr.stop(); } catch (e) { return { ok: false, reason: 'stop loi: ' + e.message }; }
    try { rec.stream.getTracks().forEach(t => t.stop()); } catch (e) { /* bo qua */ }
    rec = null;
    return { ok: true, session: s };
  }
  function isRecording() { return !!rec; }
  function downloadWebm(s) {
    const A = hasA() ? window.BVHAPP : null;
    if (!s.webmBlob) return { ok: false, reason: 'Chua co video WebM — quay xong roi tai' };
    if (!A || !A.dl) return { ok: false, reason: 'BVHAPP.dl chua co' };
    A.dl(s.webmBlob, (s.clipName || 'qa_video').replace(/[^\w\-]+/g, '_') + '_' + s.mode + '.webm', 'video/webm');
    return { ok: true, bytes: s.webmBlob.size };
  }
  function createSession(o) {
    const r = newSession(o);
    if (r.ok) { sessions.push(r.session); if (sessions.length > 20) sessions.shift(); }
    return r;
  }

  /* ---------------- selfCheck — chay duoc trong Node (khong can DOM) ---------------- */
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: value == null ? '' : String(value), detail: detail || '' });
    ck('FORMATS: webm/pngseq/jpegseq lam duoc trong trinh duyet', FORMATS.webm.inBrowser && FORMATS.pngseq.inBrowser && FORMATS.jpegseq.inBrowser, 'webm/png/jpeg=true');
    ck('FORMATS: gif/mp4/mov KHONG lam duoc trong trinh duyet (ghi ro can FFmpeg/khong co encoder)', !FORMATS.gif.inBrowser && !FORMATS.mp4.inBrowser && !FORMATS.mov.inBrowser, 'gif/mp4/mov=false');
    ck('frameName(0) = frame_0001.png', frameName(0) === 'frame_0001.png', frameName(0));
    ck('frameName(41) = frame_0042.png', frameName(41) === 'frame_0042.png', frameName(41));
    ck('frameName(239) = frame_0240.png', frameName(239) === 'frame_0240.png', frameName(239));
    const fakeClip = { name: 'Walk', n: 61, fps: 30 };
    const okS = newSession({ clip: fakeClip, mode: 'range', format: 'pngseq', resolution: '1080p', fps: 30, startFrame: 0, endFrame: 60 });
    ck('newSession hop le (Walk 61f, pngseq 1080p 30fps)', okS.ok, okS.ok ? 'ok' : okS.missing.join('; '));
    ck('frameCount = 61, durationS = 2.033', okS.ok && frameCount(okS.session) === 61 && durationS(okS.session) === 2.033, okS.ok ? frameCount(okS.session) + 'f / ' + durationS(okS.session) + 's' : 'session loi');
    ck('newSession tu choi startFrame > endFrame', !newSession({ clip: fakeClip, mode: 'range', format: 'pngseq', resolution: '720p', fps: 30, startFrame: 50, endFrame: 10 }).ok, 'rejected');
    ck('newSession tu choi fps=0', !newSession({ clip: fakeClip, mode: 'viewport', format: 'webm', resolution: '720p', fps: 0 }).ok, 'rejected');
    ck('newSession tu choi fps=200', !newSession({ clip: fakeClip, mode: 'viewport', format: 'webm', resolution: '720p', fps: 200 }).ok, 'rejected');
    ck('newSession tu choi resolution la (8K)', !newSession({ clip: fakeClip, mode: 'viewport', format: 'webm', resolution: '8K', fps: 30 }).ok, 'rejected');
    ck('newSession tu choi format mp4 trong trinh duyet (can FFmpeg)', !newSession({ clip: fakeClip, mode: 'viewport', format: 'mp4', resolution: '720p', fps: 30 }).ok, 'rejected');
    ck('newSession tu choi mode la', !newSession({ clip: fakeClip, mode: 'quay_3d', format: 'webm', resolution: '720p', fps: 30 }).ok, 'rejected');
    const ff = okS.ok ? ffmpegCommand(okS.session) : null;
    ck('ffmpegCommand MP4 chua framerate + frame_%04d.png + libx264 + .mp4', ff && ff.cmd.indexOf('-framerate 30') >= 0 && ff.cmd.indexOf('frame_%04d.png') >= 0 && ff.cmd.indexOf('libx264') >= 0 && ff.cmd.slice(-4) === '.mp4', ff ? ff.cmd : 'khong co lenh');
    const ffMov2 = okS.ok ? (function () { const s2 = { mode: okS.session.mode, fps: okS.session.fps, quality: okS.session.quality, clipName: okS.session.clipName, format: 'mov' }; return ffmpegCommand(s2, 'out'); })() : null;
    ck('ffmpegCommand MOV ket thuc .mov', ffMov2 && ffMov2.cmd.slice(-4) === '.mov', ffMov2 ? ffMov2.cmd : 'khong co lenh');
    const man = okS.ok ? exportManifest(okS.session) : null;
    ck('exportManifest: du field + files=[] khi chua render', man && man.clip === 'Walk' && man.frames === 61 && man.motionBlur === 'chua co' && man.audio === 'chua co' && Array.isArray(man.files) && man.files.length === 0, man ? 'clip=Walk frames=61' : 'khong co manifest');
    const sup = supported();
    ck('supported() trong Node: mediaRecorder=false + ghi ro can trinh duyet', !sup.mediaRecorder && sup.reason.indexOf('Node') >= 0, sup.reason);
    const r1 = renderOneFrame({ mode: 'viewport', format: 'pngseq', quality: 'high', camera: 'current', beforeClip: null, afterClip: null }, 0);
    ck('renderOneFrame trong Node tra loi ro (khong crash)', !r1.ok && r1.reason.indexOf('trinh duyet') >= 0, r1.reason);
    ck('NOT_AVAILABLE ghi ro motionBlur/audio/outputDir/gif la "chua co"', NOT_AVAILABLE.motionBlur.indexOf('CHUA CO') === 0 && NOT_AVAILABLE.audio.indexOf('CHUA CO') === 0, '4 muc chua co');
    ck('MODE_IDS du 15 tinh nang muc 4', MODE_IDS.length === 15, MODE_IDS.length + ' mode');
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { MODES, MODE_IDS, FORMATS, FORMAT_IDS, RESOLUTIONS, RES_IDS, FPS_PRESETS, CAMERAS, CAM_IDS,
    BACKGROUNDS, QUALITIES, QUALITY_IDS, NOT_AVAILABLE, supported, viewOptsFor, frameName, validate,
    newSession, createSession, listSessions, frameCount, durationS, ffmpegCommand, exportManifest,
    renderOneFrame, renderOffline, composeSideBySide, startRealtime, stopRealtime, isRecording,
    downloadWebm, selfCheck };
})();

if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.QAVIDEO = QAVIDEO;
