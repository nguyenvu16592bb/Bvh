"use strict";
/* ===================================================================================
   168_ui_multicam.js — UI panel "🎥 Multi-Video & Multi-Camera" (22.10 mở rộng)
   Đội 168, CaRông / CASCADEUR AI PRO STUDIO. Mọi tính toán qua MULTICAM (167) →
   MOCAPEDIT (137) / VIDEOMOCAP (135) / MOCAPX (107). KHÔNG sửa shell: tạo tab +
   pane bằng JS (mẫu 138_ui_mocapedit.js).

   CHO ĐỘI TÍCH HỢP (Đội tích hợp nối loader sau):
     · Loader: thêm 2 mục vào NEW_MODULES trong build-carong.py / CaRong.html
       (sau 137/138):
         { file: "src/167_multicam.js", key: "MULTICAM", label: "Multi-Video & Multi-Camera (Part 22 — Doi 167)" },
         { file: "src/168_ui_multicam.js", key: null, label: "UI Multi-Video & Multi-Camera" }
       (167 phải nạp TRƯỚC 168; cả hai sau 135_videomocap.js / 137_mocapedit.js
       vì 167 tra cứu chúng lúc chạy.)
     · Panel tự gắn khi có sẵn: nếu trang có #tabs (bvh.html) → thêm tab
       "🎥 Multi-Video & Multi-Camera"; nếu có #multicamMount (CaRong) → mount
       vào đó. Nếu cả hai đều chưa có, gọi tay:
         MULTICAM_UI.mount(document.getElementById('multicamMount'), {})
     · API: window.MULTICAM_UI = { mount(el, ctx), PANEL_ID: 'p-multicam',
       TAB_LABEL: '🎥 Multi-Video & Multi-Camera', unmount() }
       ctx = { sc, anim, detections, videos, cameras, actors3D, views }
       (mặc định lấy A.S.sc / A.S.anim của BVHAPP; videos/cameras/detections
       lấy từ ctx nếu đội tích hợp cấp, nếu không panel bắt đầu trống và user
       thêm bằng form trong panel).
     · Mobile 390px: chỉ dùng class .row/.btn/.btns/.note/.mono có sẵn của
       00_shell.css, không đặt chiều rộng cố định.
     · Tác vụ nặng (đo sync, fusion nhiều frame, re-ID dài) chạy async theo
       chunk qua MULTICAM.runChunked + AbortController: có thanh progress %,
       ETA và nút Hủy. Không ghi đè video gốc (panel chỉ đọc metadata file).
     · Giới hạn ghi rõ trong panel: 2D→3D chỉ là ước tính; fusion cần ≥2 view
       đã calibration sơ bộ; re-ID có thể đổi ID khi mất dấu lâu; contact
       marker chỉ là proximity, KHÔNG phải tiếp xúc thật; MediaPipe cần CDN —
       nút kiểm tra báo NOT CONNECTED khi không tới được.
   =================================================================================== */
(function () {
  var A = (typeof window !== 'undefined' && window.BVHAPP) || null;
  var MC = (typeof MULTICAM !== 'undefined') ? MULTICAM : (A && A.MULTICAM) || null;
  if (!A || !MC) return;
  var PANEL_ID = 'p-multicam';
  var TAB_LABEL = '🎥 Multi-Video & Multi-Camera';
  var $ = function (id) { return document.getElementById(id); };
  var ctx = {};
  var registry = MC.createVideoRegistry();
  var cameras = [];
  var camSwitch = null;
  var lastSync = null, lastFusion = null, lastReid = null, lastMarkers = null, lastGroup = null;
  var abortCtrl = null;

  function getSc() { return (ctx.sc) || (A.S && A.S.sc) || null; }
  function getAnim() { return (ctx.anim) || (A.S && A.S.anim) || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function setHTML(id, html) { var el = $(id); if (el) el.innerHTML = html; }
  function setText(id, txt) { var el = $(id); if (el) el.textContent = txt; }
  function val(id) { var el = $(id); return el ? el.value : ''; }
  function num(id, dflt) { var v = parseFloat(val(id)); return Number.isFinite(v) ? v : dflt; }
  function showProgress(pct, etaMs, label) {
    setText('mcProgTxt', (label || 'Đang chạy…') + ' ' + pct.toFixed(0) + '% · ETA ' + Math.max(0, Math.round(etaMs / 1000)) + ' s');
    var bar = $('mcProgBar'); if (bar) bar.style.width = Math.min(100, pct) + '%';
    var cancel = $('mcCancel'); if (cancel) cancel.style.display = '';
  }
  function hideProgress(msg) {
    setText('mcProgTxt', msg || 'Xong.');
    var bar = $('mcProgBar'); if (bar) bar.style.width = '0%';
    var cancel = $('mcCancel'); if (cancel) cancel.style.display = 'none';
    abortCtrl = null;
  }
  function downloadText(name, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'text/plain' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    } catch (e) { if (A.log) A.log('Tải file lỗi: ' + e.message); }
  }

  function videoRows() {
    var list = Array.from(registry.values());
    if (!list.length) return '<div class="note">Chưa có video nào — thêm video bằng form dưới (chỉ đọc metadata, không ghi đè file gốc).</div>';
    return '<table class="mono"><tr><th>ID</th><th>fps</th><th>frame</th><th>offset ms</th><th>timecode bắt đầu</th></tr>' +
      list.map(function (v) { return '<tr><td>' + esc(v.id) + '</td><td>' + v.fps + '</td><td>' + (v.frameCount != null ? v.frameCount : '—') + '</td><td>' + v.startOffsetMs + '</td><td>' + esc(v.startTimecode || '—') + '</td></tr>'; }).join('') + '</table>';
  }
  function cameraRows() {
    if (!cameras.length) return '<div class="note">Chưa có camera nào — thêm camera bằng form dưới (vị trí + hướng + fov; CHƯA calibration thật).</div>';
    return cameras.map(function (c) {
      var ang = MC.cameraAngleMode(c);
      var active = camSwitch && camSwitch.activeId === c.id;
      return '<div class="row"><button class="btn" data-cam="' + esc(c.id) + '">' + (active ? '● ' : '○ ') + esc(c.label) + '</button>' +
        '<span class="mono">' + esc(c.id) + ' · ' + ang.mode + ' ' + ang.azimuthDeg + '° · fov ' + c.fovDeg + '° · pos [' + c.position.map(function (x) { return x.toFixed(1); }).join(', ') + ']</span></div>';
    }).join('');
  }

  function buildPane() {
    var d = document.createElement('div');
    d.id = PANEL_ID; d.className = 'pane';
    d.innerHTML =
      '<h3>🎥 Multi-Video &amp; Multi-Camera <span class="mono">167/168</span></h3>' +
      '<div class="note">Sync nhiều video (start/audio/timecode/frame) · chuyển camera · fusion 2+ view thành pose 3D · re-ID thay greedy centroid · multi-actor + contact marker (proximity-only). ' +
      'Giới hạn: 2D keypoints 1 camera KHÔNG cho độ sâu 3D chính xác; fusion cần ≥2 view; re-ID có thể đổi ID khi mất dấu lâu; marker tiếp cận KHÔNG phải tiếp xúc thật.</div>' +
      '<div class="row"><button class="btn" id="mcCheckMP">Kiểm tra MediaPipe</button><span class="mono" id="mcMPStatus">chưa kiểm — bấm để kiểm CDN trước khi chạy pose thật.</span></div>' +
      '<h4>1 · Video &amp; Sync</h4>' +
      '<div id="mcVideoList">' + videoRows() + '</div>' +
      '<div class="row"><input id="mcVidId" placeholder="id video (vd. camA)" size="10"><input id="mcVidFps" placeholder="fps" size="5" value="30"><input id="mcVidFrames" placeholder="số frame" size="8"><input id="mcVidOff" placeholder="offset ms" size="8" value="0"><input id="mcVidTc" placeholder="timecode HH:MM:SS:FF" size="14"><button class="btn" id="mcAddVid">+ Thêm video</button></div>' +
      '<div class="btns"><button class="btn" id="mcTimeline">Timeline chung</button><button class="btn" id="mcSyncPose">Đo sync bằng pose</button><button class="btn" id="mcSyncFrame">Đo sync bằng marker</button></div>' +
      '<div class="mono" id="mcSyncOut">Chưa đo sync. Đo bằng pose cần 2 track pose (ctx.tracks hoặc detections đã chạy MediaPipe); đo bằng marker cần số frame marker từng video.</div>' +
      '<h4>2 · Camera &amp; Fusion</h4>' +
      '<div id="mcCamList">' + cameraRows() + '</div>' +
      '<div class="row"><input id="mcCamId" placeholder="id camera" size="10"><input id="mcCamX" placeholder="x" size="4" value="0"><input id="mcCamY" placeholder="y" size="4" value="1.6"><input id="mcCamZ" placeholder="z" size="4" value="3"><input id="mcCamFov" placeholder="fov°" size="5" value="50"><button class="btn" id="mcAddCam">+ Thêm camera</button></div>' +
      '<div class="btns"><button class="btn" id="mcFuse">Fusion frame hiện tại</button><button class="btn" id="mcFuseAll">Fusion tất cả frame (có progress)</button></div>' +
      '<div class="mono" id="mcFuseOut">Chưa fusion. Cần ≥2 view cùng frame (ctx.views: [{cam, joints:{tên:{u,v,conf}}}]) — pose 2D do MediaPipe thật cung cấp.</div>' +
      '<h4>3 · Re-ID &amp; Multi-Actor</h4>' +
      '<div class="btns"><button class="btn" id="mcReid">Chạy Re-ID</button><button class="btn" id="mcMarkers">Contact markers</button><button class="btn" id="mcExport">Xuất BVH nhiều actor + manifest</button></div>' +
      '<div class="mono" id="mcReidOut">Chưa chạy. Re-ID cần ctx.detections (định dạng 137: [{frame, persons:[{centroid, appearance?, height?}]}]); contact marker cần ctx.actors3D.</div>' +
      '<h4>4 · Tương tác (Interaction)</h4>' +
      '<div class="mono" id="mcInteractOut">Đang tải báo cáo tương tác…</div>' +
      '<h4>Tiến trình</h4>' +
      '<div class="row"><div style="flex:1;background:#8883;height:10px"><div id="mcProgBar" style="width:0%;height:10px;background:#4a4"></div></div><button class="btn" id="mcCancel" style="display:none">Hủy</button></div>' +
      '<div class="mono" id="mcProgTxt">Sẵn sàng.</div>';
    return d;
  }

  function refreshInteract() {
    var r = MC.interactionReport();
    setHTML('mcInteractOut', '<b>Interaction: ' + (r.available ? 'CÓ' : 'CHƯA CÓ') + '</b> — ' + esc(r.reason) +
      '<br>Đã làm: ' + r.implemented.map(esc).join(' · ') +
      '<br>NOT IMPLEMENTED: ' + r.notImplemented.map(function (x) { return esc(x.item) + ' (' + esc(x.why) + ')'; }).join(' · '));
  }

  function wire(pane) {
    refreshInteract();
    if (ctx.videos) (ctx.videos || []).forEach(function (v) { MC.registerVideo(registry, v); });
    if (ctx.cameras) (ctx.cameras || []).forEach(function (c) { var r = MC.registerCamera(c); if (r.ok) cameras.push(r.camera); });
    camSwitch = MC.createCameraSwitch(cameras);
    setHTML('mcVideoList', videoRows());
    setHTML('mcCamList', cameraRows());

    $('mcCheckMP').onclick = async function () {
      setText('mcMPStatus', 'Đang kiểm CDN MediaPipe…');
      try { var r = await MC.checkMediaPipe();
        setText('mcMPStatus', r.ok ? 'MediaPipe: KẾT NỐI ĐƯỢC — ' + (r.reason || '') : 'MediaPipe: NOT CONNECTED — ' + (r.reason || 'không tới được CDN'));
      } catch (e) { setText('mcMPStatus', 'MediaPipe: NOT CONNECTED — ' + e.message); }
    };
    $('mcAddVid').onclick = function () {
      var r = MC.registerVideo(registry, { id: val('mcVidId'), fps: num('mcVidFps', 30),
        frameCount: val('mcVidFrames') ? parseInt(val('mcVidFrames'), 10) : null,
        startOffsetMs: num('mcVidOff', 0), startTimecode: val('mcVidTc') || null });
      if (!r.ok) { setText('mcSyncOut', 'Thêm video lỗi: ' + r.error); return; }
      setHTML('mcVideoList', videoRows());
      setText('mcSyncOut', 'Đã thêm video "' + r.video.id + '" @ ' + r.video.fps + ' fps.');
    };
    $('mcTimeline').onclick = function () {
      var tl = MC.computeCommonTimeline(registry, {});
      if (!tl.ok) { setText('mcSyncOut', 'Timeline lỗi: ' + (tl.missing || tl.error)); return; }
      lastSync = tl;
      setText('mcSyncOut', 'Timeline chung @ ' + tl.fps + ' fps · 0–' + tl.frameEnd + ' frame (' + tl.durationSec + ' s) · ref ' + tl.refId + '\n' +
        tl.videos.map(function (v) { return v.id + ': offset ' + v.offsetMs + ' ms (' + v.offsetFrames + 'f) · drift ' + v.driftMs + ' ms' + (v.driftWarn ? ' ⚠ > 1 frame' : ''); }).join('\n'));
    };
    $('mcSyncPose').onclick = async function () {
      var tracks = ctx.tracks;
      if (!tracks || tracks.length < 2) { setText('mcSyncOut', 'Đo sync bằng pose cần 2 track pose (ctx.tracks: [{fps, positions:[[x,y,z]…]}]) — chạy MediaPipe trên 2 video trước, hoặc dùng harness Node để đo trên dữ liệu tổng hợp/BVH thật.'); return; }
      abortCtrl = new AbortController();
      showProgress(0, 0, 'Đo sync pose…');
      try { var r = MC.measureOffsetByPose(tracks[0], tracks[1], { fps: tracks[0].fps || 30 });
        showProgress(100, 0, 'Đo xong');
        setText('mcSyncOut', r.ok ? 'Sync pose: lag ' + r.lagFrames + ' frame = ' + r.lagMs + ' ms · peak ' + r.peak + ' · second ' + r.secondPeak + ' · ' + (r.ambiguous ? '⚠ MƠ HỒ — kiểm lại tín hiệu' : 'rõ ràng') : 'Đo sync lỗi: ' + r.error);
      } catch (e) { setText('mcSyncOut', 'Đo sync lỗi: ' + e.message); }
      hideProgress();
    };
    $('mcSyncFrame').onclick = function () {
      var mk = ctx.markers;
      if (!mk || mk.length < 2) { setText('mcSyncOut', 'Đo sync bằng marker cần ctx.markers: [[frame…], [frame…]] (vd. frame vỗ tay từng video).'); return; }
      var r = MC.measureOffsetByFrame(mk[0], mk[1], { fps: num('mcVidFps', 30) });
      setText('mcSyncOut', r.ok ? 'Sync marker: lag ' + r.lagFrames + ' frame = ' + r.lagMs + ' ms · ' + r.matched + ' cặp · spread ' + r.spreadFrames + ' frame' : 'Đo sync lỗi: ' + r.error);
    };
    $('mcAddCam').onclick = function () {
      var r = MC.registerCamera({ id: val('mcCamId'), position: [num('mcCamX', 0), num('mcCamY', 1.6), num('mcCamZ', 3)], fovDeg: num('mcCamFov', 50) });
      if (!r.ok) { setText('mcFuseOut', 'Thêm camera lỗi: ' + r.error); return; }
      cameras.push(r.camera); camSwitch = MC.createCameraSwitch(cameras);
      setHTML('mcCamList', cameraRows()); wireCamButtons();
      setText('mcFuseOut', 'Đã thêm camera "' + r.camera.id + '" (' + MC.cameraAngleMode(r.camera).mode + ').');
    };
    function wireCamButtons() {
      Array.prototype.forEach.call(pane.querySelectorAll('[data-cam]'), function (b) {
        b.onclick = function () { var r = camSwitch.switchTo(b.getAttribute('data-cam'));
          if (r.ok) { setHTML('mcCamList', cameraRows()); wireCamButtons(); setText('mcFuseOut', 'Camera đang xem: ' + r.activeId); } };
      });
    }
    wireCamButtons();
    $('mcFuse').onclick = function () {
      var views = ctx.views;
      if (!views || views.length < 2) { setText('mcFuseOut', 'Fusion cần ≥2 view cùng frame (ctx.views). Chưa có view nào — chạy MediaPipe trên ≥2 camera trước, hoặc xem harness Node (fusion đo thật trên dữ liệu tổng hợp).'); return; }
      var r = MC.fusePose(views, null, {});
      if (!r.ok) { setText('mcFuseOut', 'Fusion lỗi: ' + r.reason); return; }
      lastFusion = r;
      setText('mcFuseOut', r.note + ' · reproj TB ' + r.meanReprojErr + ' · conf TB ' + r.fusedConfMean + '\n' +
        Object.keys(r.joints).map(function (n) { var j = r.joints[n];
          return n + ': ' + (j.pos ? '[' + j.pos.map(function (x) { return x.toFixed(3); }).join(', ') + '] conf ' + j.conf + ' · reproj ' + j.reprojErrMean : 'KHÔNG CÓ ĐỘ SÂU (' + j.reason + ')'); }).join('\n'));
    };
    $('mcFuseAll').onclick = async function () {
      var frames = ctx.frames;
      if (!frames || !frames.length) { setText('mcFuseOut', 'Fusion tất cả frame cần ctx.frames: [{frame, views:[{cam, joints}]}].'); return; }
      abortCtrl = new AbortController();
      var r = await MC.fuseFrames(frames, null, { signal: abortCtrl.signal, onProgress: function (p) { showProgress(p.pct, p.etaMs, 'Fusion…'); } });
      if (!r.ok) { hideProgress('Đã hủy fusion ở ' + r.done + '/' + r.total + ' frame.'); setText('mcFuseOut', 'Fusion đã hủy ở frame ' + r.done + '/' + r.total + ' — kết quả dở không dùng.'); return; }
      hideProgress('Fusion xong ' + r.count + ' frame.');
      var fused = r.frames.filter(function (f) { return f.fused.ok; }).length;
      setText('mcFuseOut', 'Fusion xong ' + r.count + ' frame · ' + fused + ' frame fusion được, ' + (r.count - fused) + ' frame lỗi (thiếu view).');
    };
    $('mcCancel').onclick = function () { if (abortCtrl) abortCtrl.abort(); };
    $('mcReid').onclick = async function () {
      var dets = ctx.detections;
      if (!dets || !dets.length) { setText('mcReidOut', 'Re-ID cần ctx.detections (định dạng 137). Chưa có — chạy detector đa người trước, hoặc xem harness Node (re-ID đo thật trên clip tổng hợp 2 actor).'); return; }
      abortCtrl = new AbortController();
      var r = await MC.runChunked(dets, function (d) { return d; }, { signal: abortCtrl.signal, onProgress: function (p) { showProgress(p.pct, p.etaMs, 'Re-ID…'); } });
      if (!r.ok) { hideProgress('Đã hủy Re-ID.'); return; }
      var reid = MC.reidTrackActors(dets, {});
      lastReid = reid; hideProgress('Re-ID xong.');
      setText('mcReidOut', reid.note + '\n' + reid.actors.map(function (a) { return a.label + ': ' + a.frames.length + ' frame'; }).join('\n') +
        (reid.events.length ? '\nSự kiện: ' + reid.events.slice(0, 10).map(function (e) { return e.type + ' f' + e.frame + ' actor ' + e.actorId; }).join(' · ') : '\nKhông có sự kiện mất dấu/nhận lại.'));
    };
    $('mcMarkers').onclick = function () {
      var a3 = ctx.actors3D;
      if (!a3 || a3.length < 2) { setText('mcReidOut', 'Contact marker cần ≥2 actor 3D (ctx.actors3D).'); return; }
      var r = MC.contactMarkers(a3, { thresholdM: 0.15 });
      lastMarkers = r;
      setText('mcReidOut', r.note + '\n' + r.markers.slice(0, 20).map(function (m) {
        return 'f' + m.frame + ': actor ' + m.actorA + ' ' + m.jointA + ' ↔ actor ' + m.actorB + ' ' + m.jointB + ' · ' + (m.distM * 1000).toFixed(0) + ' mm · ' + m.type; }).join('\n'));
    };
    $('mcExport').onclick = function () {
      var sc = getSc(), anims = ctx.actorAnims;
      if (!sc || !anims || !anims.length) { setText('mcReidOut', 'Xuất multi-actor cần nhân vật đang mở (sc) + ctx.actorAnims ([{actorId, label, anim}]).'); return; }
      var r = MC.exportGroupBVH(sc, anims, {});
      if (!r.ok) { setText('mcReidOut', 'Xuất lỗi: ' + (r.missing || r.error)); return; }
      lastGroup = r;
      r.files.forEach(function (f) { downloadText(f.file, f.text, 'text/plain'); });
      downloadText('multicam-manifest.json', JSON.stringify(r.manifest, null, 2), 'application/json');
      setText('mcReidOut', 'Đã xuất ' + r.files.length + ' file BVH + manifest (format ' + r.manifest.format + ') · qua ' + r.via + ' · fps ' + r.manifest.fps + ' · ' + r.manifest.frames + ' frame.');
    };
  }

  function mount(el, c) {
    ctx = c || {};
    var host = null;
    if (el) host = el;
    else if (document.getElementById('multicamMount')) host = document.getElementById('multicamMount');
    else {
      var tabs = document.getElementById('tabs');
      if (tabs) {
        var btn = document.createElement('button');
        btn.dataset.t = 'multicam';
        btn.textContent = TAB_LABEL;
        var helpBtn = tabs.querySelector('button[data-t="help"]');
        tabs.insertBefore(btn, helpBtn || null);
        host = $('panes') || tabs.parentNode;
      } else return null;
    }
    var pane = buildPane();
    host.appendChild(pane);
    try { wire(pane); } catch (e) { if (A.log) A.log('MultiCam UI wire lỗi: ' + e.message); }
    return pane;
  }
  function unmount() {
    var p = $(PANEL_ID);
    if (p) p.remove();
    var btn = document.querySelector('button[data-t="multicam"]');
    if (btn) btn.remove();
  }

  var UI = { mount: mount, unmount: unmount, PANEL_ID: PANEL_ID, TAB_LABEL: TAB_LABEL,
    INTEGRATION: { loaderEntry167: { file: 'src/167_multicam.js', key: 'MULTICAM' },
      loaderEntry168: { file: 'src/168_ui_multicam.js', key: null } } };
  if (typeof window !== 'undefined') window.MULTICAM_UI = UI;
  try {
    if (document.getElementById('multicamMount')) mount(document.getElementById('multicamMount'), {});
    else if (document.getElementById('tabs')) mount(null, {});
  } catch (e) { /* Đội tích hợp gọi mount tay */ }
})();
