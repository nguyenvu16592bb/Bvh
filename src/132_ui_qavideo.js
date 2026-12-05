"use strict";
/* ===================================================================================
   132_ui_qavideo.js — giao dien Video Recorder §4 / QA Phase 16 (Doi 16)
   IIFE, mount vao #qaVideoMount trong tab QA Studio (#p-qastudio). KHONG sua shell.
   GHI RO tren UI: format nao lam duoc trong trinh duyet (WebM, PNG/JPEG Sequence),
   format nao can FFmpeg offline (MP4, MOV), GIF chua co, motion blur + audio chua co.
   Nut quay realtime chi chay khi co MediaRecorder; nut render offline chay tung
   frame dung so frame (frame-accurate) qua VIEW.pose + snapshot.
   Nhan tieng Viet, nut to dung duoc tren dien thoai; tranh ?. va ?? (Chrome cu).
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('qaVideoMount') || !A.QAVIDEO) return;
  const K = A.QAVIDEO;
  const log = A.log, status = A.status;
  const curClip = () => (S.anim ? S.anim : (S.clips && S.clips.length ? S.clips[0] : null));
  const optHtml = (obj, sel) => Object.keys(obj).map(k => '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + (obj[k].label || obj[k]) + '</option>').join('');

  const box = document.createElement('div');
  box.id = 'qavbox';
  box.innerHTML =
    '<details class="sec" open><summary>Video Recorder — Phase 16 (§4)</summary><div>' +
    '<div class="note"><b>Lam duoc trong trinh duyet:</b> WebM (MediaRecorder, quay realtime) · PNG Sequence · JPEG Sequence (render offline frame-accurate). ' +
    '<b>Can FFmpeg offline:</b> MP4, MOV (module sinh lenh FFmpeg day du, chay trong thu muc PNG Sequence). <b>Chua co:</b> GIF (chua co bo ma hoa) · Motion Blur · Audio Track (app khong co audio) · chon thu muc dich (chi tai ve Downloads).</div>' +
    '<div class="row"><label>Che do quay (15)</label><select id="qavMode" style="flex:1">' + K.MODE_IDS.map(m => '<option value="' + m + '">' + K.MODES[m].label + '</option>').join('') + '</select></div>' +
    '<div class="note" id="qavModeNote">' + K.MODES.viewport.note + '</div>' +
    '<div class="row"><label>Dinh dang</label><select id="qavFmt">' + K.FORMAT_IDS.map(f => '<option value="' + f + '">' + K.FORMATS[f].label + (K.FORMATS[f].inBrowser ? '' : ' — can FFmpeg/khong co') + '</option>').join('') + '</select>' +
    '<label>Do phan giai</label><select id="qavRes">' + K.RES_IDS.map(r => '<option value="' + r + '">' + r + ' (' + K.RESOLUTIONS[r][0] + '×' + K.RESOLUTIONS[r][1] + ')</option>').join('') + '</select></div>' +
    '<div class="row"><label>FPS</label><select id="qavFps"><option value="24">24</option><option value="30" selected>30</option><option value="60">60</option><option value="custom">Custom…</option></select>' +
    '<input id="qavFpsCustom" type="number" value="30" min="1" max="120" step="1" style="max-width:64px" title="FPS custom 1..120">' +
    '<label>Chat luong</label><select id="qavQuality">' + K.QUALITY_IDS.map(q => '<option value="' + q + '"' + (q === 'high' ? ' selected' : '') + '>' + K.QUALITIES[q].label + ' (dpr ' + K.QUALITIES[q].dpr + ')</option>').join('') + '</select></div>' +
    '<div class="row"><label>Start Frame</label><input id="qavStart" type="number" value="0" min="0" step="1" style="max-width:72px">' +
    '<label>End Frame</label><input id="qavEnd" type="number" value="0" min="0" step="1" style="max-width:72px">' +
    '<button class="btn sec" id="qavAll">Toan bo clip</button><span class="note" id="qavClipInfo">Chua co clip.</span></div>' +
    '<div class="row"><label>Camera</label><select id="qavCam">' + K.CAM_IDS.map(c => '<option value="' + c + '">' + K.CAMERAS[c] + '</option>').join('') + '</select>' +
    '<label>Nen</label><select id="qavBg">' + Object.keys(K.BACKGROUNDS).map(b => '<option value="' + b + '">' + K.BACKGROUNDS[b] + '</option>').join('') + '</select></div>' +
    '<div class="row"><label><input type="checkbox" id="qavAA" checked> Anti-Aliasing</label><span class="note">Canvas da bat antialias luc tao — tuy chon chi ghi nhan.</span></div>' +
    '<div class="row"><span class="note">Motion Blur: <b>chua co</b> · Audio Track: <b>chua co</b> · Output Directory: <b>Downloads mac dinh</b>.</span></div>' +
    '<div class="row"><label>Before clip</label><select id="qavBefore" style="flex:1"></select><label>After clip</label><select id="qavAfter" style="flex:1"></select></div>' +
    '<div class="btns">' +
    '<button class="btn" id="qavRec">● Quay realtime (WebM)</button>' +
    '<button class="btn sec" id="qavStop">■ Dung + tai WebM</button>' +
    '<button class="btn sec" id="qavOffline">Render offline PNG Sequence</button>' +
    '<button class="btn sec" id="qavSide">Render cap Before/After (2-up PNG)</button>' +
    '</div>' +
    '<div class="row"><button class="btn sec" id="qavDlSeq">Tai PNG Sequence (tung file)</button>' +
    '<button class="btn sec" id="qavDlMan">Tai manifest JSON</button>' +
    '<button class="btn sec" id="qavFfmpeg">Sao chep lenh FFmpeg (MP4)</button></div>' +
    '<div class="note" id="qavProg">Chua quay/render.</div>' +
    '<div class="note" id="qavFfmpegOut">Lenh FFmpeg se hien o day sau khi co session.</div>' +
    '<div class="note" id="qavSup"></div>' +
    '<div class="btns"><button class="btn sec" id="qavSelf">Chay tu kiem QAVIDEO</button></div>' +
    '<div class="note" id="qavSelfOut">Tu kiem chay trong Node/VM (khong can trinh duyet) — ket qua that tu selfCheck().</div>' +
    '</div></details>';
  $('qaVideoMount').appendChild(box);

  let session = null;
  function readOpts() {
    const clip = curClip();
    const fpsSel = $('qavFps').value;
    const fps = fpsSel === 'custom' ? (+$('qavFpsCustom').value || 30) : +fpsSel;
    const before = $('qavBefore').value, after = $('qavAfter').value;
    return { clip, mode: $('qavMode').value, format: $('qavFmt').value, resolution: $('qavRes').value,
      fps, startFrame: +$('qavStart').value || 0, endFrame: +$('qavEnd').value || 0,
      camera: $('qavCam').value, background: $('qavBg').value, quality: $('qavQuality').value,
      antialias: $('qavAA').checked,
      beforeClip: before ? (S.clips.filter(c => c.name === before)[0] || null) : null,
      afterClip: after ? (S.clips.filter(c => c.name === after)[0] || null) : null };
  }
  function refreshClipInfo() {
    const clip = curClip();
    if (!clip) { $('qavClipInfo').textContent = 'Chua co clip — nhap GLB/FBX hoac tao clip truoc.'; return; }
    $('qavClipInfo').textContent = clip.name + ' · ' + clip.n + 'f @ ' + clip.fps + 'fps';
    $('qavEnd').value = clip.n - 1;
    const opts = S.clips.map(c => '<option value="' + c.name + '">' + c.name + ' (' + c.n + 'f)</option>').join('');
    $('qavBefore').innerHTML = opts; $('qavAfter').innerHTML = opts;
    if (S.clips.length > 1) $('qavAfter').selectedIndex = 1;
  }
  function showSession(s) {
    session = s;
    $('qavProg').textContent = 'Session #' + s.id + ' · ' + s.clipName + ' · ' + K.MODES[s.mode].label + ' · ' + s.format + ' ' + s.resolution + ' @ ' + s.fps + 'fps · frame ' + s.startFrame + '–' + s.endFrame + ' (' + K.frameCount(s) + 'f, ' + K.durationS(s) + 's) · trang thai: ' + s.status;
    if (s.warnings.length) $('qavProg').textContent += ' | Canh bao: ' + s.warnings.join(' | ');
    const ff = K.ffmpegCommand(s);
    $('qavFfmpegOut').textContent = 'FFmpeg (chay offline): ' + ff.cmd + ' — ' + ff.note;
  }
  function makeSessionOrWarn() {
    const r = K.createSession(readOpts());
    if (!r.ok) { status('Video Recorder: ' + r.missing.join('; ')); log('QAVIDEO session loi:', r.missing.join('; ')); return null; }
    showSession(r.session);
    return r.session;
  }

  $('qavMode').onchange = function () { $('qavModeNote').textContent = K.MODES[$('qavMode').value].note; };
  $('qavAll').onclick = function () { const c = curClip(); if (!c) return status('Chua co clip'); $('qavStart').value = 0; $('qavEnd').value = c.n - 1; status('Da chon toan bo clip (' + c.n + ' frame)'); };
  $('qavRec').onclick = function () {
    const s = makeSessionOrWarn(); if (!s) return;
    if (s.format !== 'webm') return status('Quay realtime chi xuat WebM — doi Dinh dang sang WebM, hoac dung "Render offline PNG Sequence" roi ghep FFmpeg.');
    const r = K.startRealtime(s, function (st) { status('Da dung quay WebM — bam "Dung + tai WebM" de tai file.'); });
    if (!r.ok) return status('Khong quay duoc: ' + r.reason);
    status('Dang quay realtime WebM (' + r.mime + ') — phat animation roi bam Dung.');
    log('QAVIDEO: dang quay realtime, mime=' + r.mime);
  };
  $('qavStop').onclick = function () {
    const r = K.stopRealtime();
    if (!r.ok) return status(r.reason);
    const d = K.downloadWebm(r.session);
    status(d.ok ? ('Da tai WebM (' + (d.bytes / 1024).toFixed(0) + ' KB) — neu file 0 KB thi viewport khong ve gi trong luc quay, kiem lai clip.') : ('Dung quay xong nhung ' + d.reason));
  };
  $('qavOffline').onclick = function () {
    const s = makeSessionOrWarn(); if (!s) return;
    if (s.format === 'webm') return status('Render offline khong xuat WebM — chon PNG Sequence hoac JPEG Sequence.');
    status('Dang render offline ' + K.frameCount(s) + ' frame (frame-accurate)…');
    K.renderOffline(s, function (done, total, k) {
      $('qavProg').textContent = 'Dang render ' + done + '/' + total + ' (frame ' + k + ')…';
    }).then(function (r) {
      if (!r.ok) return status('Render loi o frame ' + r.atFrame + ': ' + r.reason + ' (da render ' + r.rendered + ' frame)');
      showSession(s);
      status('Render xong ' + r.frames + ' frame PNG Sequence — bam "Tai PNG Sequence" hoac "Tai manifest JSON", dung lenh FFmpeg de ghep MP4.');
      log('QAVIDEO offline xong: ' + r.frames + ' frame, clip=' + s.clipName);
    });
  };
  $('qavSide').onclick = function () {
    const s = makeSessionOrWarn(); if (!s) return;
    const bc = s.beforeClip, ac = s.afterClip;
    if (!bc || !ac) return status('Side-by-Side can 2 clip: chon Before clip va After clip (2 clip khac nhau trong Animation Library).');
    if (bc === ac) return status('Before va After dang la cung 1 clip — chon 2 clip khac nhau.');
    const k = Math.min(s.startFrame, bc.n - 1, ac.n - 1);
    /* Render 2 frame: tam doi S.anim sang tung clip roi snapshot. Dung VIEW.pose truc tiep. */
    const cur = { item: S.targetItem, anim: S.anim };
    function shotOf(clip) {
      try { VIEW.pose(cur.item, clip, k); VIEW.draw(); return { ok: true, url: VIEW.snapshot() }; }
      catch (e) { return { ok: false, reason: e.message }; }
    }
    const a = shotOf(bc), b = shotOf(ac);
    try { if (cur.anim) VIEW.pose(cur.item, cur.anim, Math.min(S.frame, cur.anim.n - 1)); VIEW.draw(); } catch (e) { /* khoi phuc view */ }
    if (!a.ok) return status('Khong chup duoc Before: ' + a.reason);
    if (!b.ok) return status('Khong chup duoc After: ' + b.reason);
    K.composeSideBySide(a.url, b.url, 'Before: ' + bc.name + ' f' + k, 'After: ' + ac.name + ' f' + k).then(function (r) {
      if (!r.ok) return status(r.reason);
      A.dl(r.url, 'sidebyside_' + bc.name + '_vs_' + ac.name + '_f' + k + '.png', 'image/png');
      status('Da tai anh 2-up Before/After frame ' + k + ' (' + r.width + '×' + r.height + ').');
    });
  };
  $('qavDlSeq').onclick = function () {
    if (!session || !session.frames.length) return status('Chua co frame nao — render offline truoc.');
    let i = 0;
    const next = function () {
      if (i >= session.frames.length) { status('Da tai ' + session.frames.length + ' file PNG Sequence (ten frame_0001.png…).'); return; }
      const f = session.frames[i++];
      A.dl(f.url, f.file, 'image/png');
      setTimeout(next, 120);
    };
    next();
  };
  $('qavDlMan').onclick = function () {
    if (!session) return status('Chua co session — tao session truoc (bam Quay hoac Render).');
    A.dl(JSON.stringify(K.exportManifest(session), null, 2), 'qavideo_manifest_session' + session.id + '.json', 'application/json');
    status('Da tai manifest JSON session #' + session.id + '.');
  };
  $('qavFfmpeg').onclick = function () {
    if (!session) return status('Chua co session — tao session truoc.');
    const ff = K.ffmpegCommand(session);
    const done = function (t) { $('qavFfmpegOut').textContent = 'FFmpeg (chay offline): ' + ff.cmd + ' — ' + ff.note; status(t); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ff.cmd).then(function () { done('Da sao chep lenh FFmpeg vao clipboard.'); }, function () { done('Khong sao chep duoc — lenh hien o duoi, copy tay.'); });
    else done('Trinh duyet khong co clipboard API — lenh hien o duoi, copy tay.');
  };
  $('qavSelf').onclick = function () {
    const r = K.selfCheck();
    $('qavSelfOut').textContent = 'QAVIDEO.selfCheck: ' + r.pass + ' PASS / ' + r.fail + ' FAIL / ' + r.total + ' — ' + r.checks.filter(c => !c.ok).map(c => c.name).join('; ');
    status('QAVIDEO selfCheck: ' + r.pass + '/' + r.total + ' PASS');
    log('QAVIDEO selfCheck', JSON.stringify(r));
  };

  const sup = K.supported();
  $('qavSup').textContent = sup.inBrowser
    ? ('MediaRecorder: ' + (sup.mediaRecorder ? 'co (' + (sup.webmMime || 'webm mac dinh') + ')' : 'KHONG CO — chi render PNG/JPEG Sequence') + ' · captureStream: ' + (sup.captureStream ? 'co' : 'khong co') + (sup.reason ? ' · ' + sup.reason : ''))
    : 'Chay ngoai trinh duyet? ' + sup.reason;
  if (S.onTarget) S.onTarget.push(refreshClipInfo);
  if (S.onAnim) S.onAnim.push(refreshClipInfo);
  refreshClipInfo();
})();
