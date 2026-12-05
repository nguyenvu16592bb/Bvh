"use strict";
/* 136_ui_videomocap.js — giao diện tab "🎬 Video Mocap Studio (§22.2–22.7)" (Đội 17)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 108_ui_mocap.js).
   Mọi tính toán qua VIDEOMOCAP (135) → MOCAP/MOCAP2/SOLVE/MOCAPX/ACCURIG/EXPORTX.
   GIỚI HẠN 2D→3D hiện rõ ngay đầu pane: 2D keypoints không cho độ sâu 3D chính
   xác — 3D từ 1 camera chỉ là ước tính.
   MediaPipe: nút "Kiểm tra MediaPipe" chạy VIDEOMOCAP.checkMediaPipe() trước;
   chỉ khi reachable mới mở video/webcam — không mạng thì nút chạy ghi rõ "chưa có".
   Tay: ngón là procedural-overlay, ghi rõ trong pane.
   CHO ĐỘI TÍCH HỢP (Đội 19): window.BVHAPP.VIDEOMOCAPUI = { mount(el), PANEL_ID,
   TAB_ID, TAB_LABEL, unmount } — mount(el) gắn toàn bộ pane vào 1 phần tử bất kỳ
   (vd. #crFloatVideoMocap trong CaRong.html); nếu không gọi mount, module tự gắn
   tab vào #tabs như các tab khác. Loader CaRong: thêm 2 dòng vào NEW_MODULES
   trong build-carong.py:
     { file: "src/135_videomocap.js", key: "VIDEOMOCAP", label: "Video Mocap Studio" },
     { file: "src/136_ui_videomocap.js", key: null, label: "UI Video Mocap Studio" },
   (xem VIDEO-MOCAP-REPORT.md § tích hợp). */
(() => {
  const A = window.BVHAPP; if (!A || !A.VIDEOMOCAP) return;
  const X = A.VIDEOMOCAP, S = A.S, $ = id => document.getElementById(id);
  const PANEL_ID = 'p-videomocap', TAB_ID = 'videomocap', TAB_LABEL = '🎬 Video Mocap Studio';
  if ($(PANEL_ID)) return;

  function paneHTML() {
    return `
  <h3>🎬 Video Motion Capture Studio (§22.2–22.7)</h3>
  <div class="note" style="border-left:3px solid #c60"><b>⚠ Giới hạn 2D→3D:</b> 2D keypoints một mình <b>không cho độ sâu 3D chính xác</b>. 3D từ 1 camera chỉ là <b>ước tính</b> (tỉ lệ mơ hồ, sai số tăng khi quay nghiêng/xa camera). 3D chính xác cần camera calibration, nhiều camera, hoặc chiều cao thật đã biết. Mọi kết quả 3D ở đây đều gắn <span class="mono">depthMode</span> để biết mức tin cậy. <b>Ngón tay là procedural-overlay</b> (MediaPipe Hands mất tay ở đa số frame toàn thân) — không gọi là mocap ngón.</div>

  <h3>1 · Video Import (§22.2)</h3>
  <div class="row"><input type="file" id="vmVideoFile" accept="video/*,.mkv,.avi" style="flex:1">
    <button class="btn" id="vmVideoMeta">📄 Đọc metadata</button></div>
  <div class="row"><video id="vmVideoPreview" controls muted playsinline style="width:100%;max-height:220px;background:#000"></video></div>
  <div id="vmMetaOut"></div>
  <div class="row"><label>Trim start</label><input type="number" id="vmTrimS" value="0" min="0" style="max-width:80px">
    <label>end</label><input type="number" id="vmTrimE" value="" min="0" style="max-width:80px">
    <label>Tốc độ</label><select id="vmSpeed"><option value="0.25">0,25×</option><option value="0.5">0,5×</option><option value="1" selected>1×</option><option value="2">2×</option></select>
    <button class="btn sec" id="vmTrimApply">✂ Áp trim</button></div>
  <div class="row"><label>Xoay</label><select id="vmRotate"><option value="0" selected>0°</option><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select>
    <label>Crop (x,y,w,h 0..1)</label><input type="text" id="vmCrop" placeholder="vd. 0.1,0.1,0.8,0.8" style="flex:1">
    <button class="btn sec" id="vmTransformApply">↻ Áp transform</button></div>
  <div class="row"><button class="btn sec" id="vmFramePrev">◀ Frame trước</button>
    <button class="btn sec" id="vmFrameNext">Frame sau ▶</button>
    <span class="mono" id="vmFrameInfo">chưa có video</span></div>
  <div class="note">Chưa có (ghi rõ): <b>Background Removal</b>, <b>Video Stabilization</b>, <b>Multiple Camera Videos</b> — xem trạng thái ở mục 4. Image Sequence: chọn nhiều ảnh png/jpg (đang nhận ở input file video — đổi accept khi cần).</div>
  <div id="vmImportOut"></div>

  <h3>2 · AI Human Detection (§22.3)</h3>
  <div class="note">23 khớp đặt tên: Head, Neck, Shoulder, Elbow, Wrist, Hand, Spine, Chest, Pelvis, Hip, Knee, Ankle, Foot, Heel (mỗi bên) — từ 33 điểm MediaPipe Pose. Ngón tay: procedural-overlay. Mặt: 11 điểm Pose (không phải Face Mesh 468). Silhouette / nhiều người: chưa có.</div>
  <div class="btns"><button class="btn sec" id="vmDetect">🔍 Nhận diện trên take hiện tại</button>
    <button class="btn sec" id="vmDetectSynth">🧪 Take mẫu walk (procedural)</button></div>
  <div id="vmDetectOut"></div>

  <h3>3 · Pose Estimation Engine (§22.4)</h3>
  <div class="btns"><button class="btn sec" id="vmMpCheck">🌐 Kiểm tra MediaPipe (CDN)</button>
    <span class="mono" id="vmMpStatus" style="flex:1">chưa kiểm tra</span></div>
  <div id="vmBackendsOut"></div>
  <div class="row"><label>Depth mode</label><select id="vmDepthMode" style="flex:1">
    <option value="single-camera" selected>1 camera — ước tính</option>
    <option value="single-camera-known-height">1 camera + chiều cao thật — ước tính đã co giãn</option>
    <option value="multi-camera-calibrated">Nhiều camera đã calibration — đo được (CHƯA CÓ)</option>
    <option value="mocap-markers">Mocap marker / BVH CMU — đo được</option></select>
    <label>Chiều cao thật (m)</label><input type="number" id="vmHeightM" value="1.78" min="0.5" max="2.5" step="0.01" style="max-width:80px"></div>
  <div class="row"><input type="file" id="vmMpVideo" accept="video/*" style="flex:1">
    <button class="btn" id="vmVideoRun" disabled>🎬 Video → Motion</button>
    <button class="btn" id="vmCamRun" disabled>📷 Webcam → Motion</button>
    <button class="btn sec" id="vmCamStop">■ Dừng</button></div>
  <div class="row"><label>FPS lấy mẫu</label><select id="vmMpFps"><option>15</option><option selected>30</option></select>
    <label>Model</label><select id="vmMpModel"><option value="lite">lite (nhanh)</option><option value="full" selected>full</option></select></div>
  <div id="vmMpOut"></div>

  <h3>4 · Video → 3D Motion Pipeline — 13 bước (§22.5)</h3>
  <div class="btns"><button class="btn" id="vmPipeRun">⚙ Chạy pipeline từ take hiện tại</button>
    <button class="btn sec" id="vmPipeSynth">🧪 Pipeline từ take mẫu (procedural)</button></div>
  <div id="vmPipeSteps" class="mono" style="white-space:pre-wrap"></div>
  <div id="vmPipeOut"></div>

  <h3>5 · Skeleton Generation (§22.6 — phối hợp Đội 3 AccuRIG)</h3>
  <div class="row"><label>Profile</label><select id="vmProfile" style="flex:1">
    <option value="minimal">Minimal Humanoid Rig (17 khớp)</option>
    <option value="standard" selected>Standard Humanoid Rig (31 khớp — CMU)</option>
    <option value="advanced">Advanced Humanoid Rig (41+ khớp)</option>
    <option value="fullbody">Full Body Rig (65 khớp)</option>
    <option value="chibi">Chibi Character Rig</option></select>
    <button class="btn sec" id="vmGenSkel">🦴 Sinh skeleton (AccuRIG)</button></div>
  <div class="btns"><button class="btn sec" id="vmSkelFromTake">🦴 Skeleton từ landmarks frame 0</button>
    <button class="btn sec" id="vmValidateSkel">✓ Kiểm skeleton hiện tại</button></div>
  <div id="vmSkelOut"></div>

  <h3>6 · Motion Reconstruction (§22.7)</h3>
  <div class="row"><label>Clip</label><select id="vmClip" style="flex:1"></select></div>
  <div class="row"><label>Retiming FPS</label><input type="number" id="vmRetimeFps" value="60" min="1" max="240" style="max-width:80px">
    <button class="btn sec" id="vmRetime">↔ Đổi FPS</button>
    <button class="btn sec" id="vmLoop">🔁 Khép vòng (loop)</button>
    <button class="btn sec" id="vmSmooth">〰 Làm mượt</button></div>
  <div class="row"><label>Hình tay overlay</label><select id="vmHandForm"><option value="fist" selected>nắm đấm (fist)</option><option value="palm">chưởng (palm)</option><option value="point">chỉ (point)</option><option value="claw">trảo (claw)</option></select>
    <button class="btn sec" id="vmFingers">✋ Áp ngón procedural</button></div>
  <div class="btns"><button class="btn" id="vmApplyClip">✔ Áp clip vào nhân vật đang phát</button>
    <button class="btn sec" id="vmUndo">↩ Hoàn tác</button><span class="mono" id="vmUndoInfo"></span></div>
  <div id="vmReconOut"></div>

  <h3>7 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="vmSelf">✓ Chạy tự kiểm (VIDEOMOCAP.selfCheck)</button></div>
  <div class="mono" id="vmSelfOut" style="white-space:pre-wrap"></div>`;
  }

  /* ---- trạng thái phiên ---- */
  let take = null, takeSrc = '', lastPipe = null, lastClip = null, lastSc = null, camAbort = null;
  let videoMeta = null, videoFileName = '';
  const out = (id, h) => { const el = $(id); if (el) el.innerHTML = h; };
  const esc = A.esc;
  const needTarget = () => {
    if (!S.target) { out('vmSkelOut', 'Chưa có rig đích — mở model ở tab 2 hoặc chờ nhân vật chuẩn tải xong.'); return null; }
    return S.target;
  };
  const curClip = () => {
    const sel = $('vmClip'); if (!sel) return S.anim;
    const v = sel.value;
    if (v === '__current__') return S.anim;
    if (v === '__last__') return lastClip;
    return (S.clips || [])[+v] || S.anim;
  };
  function refreshClips() {
    const sel = $('vmClip'); if (!sel) return;
    sel.innerHTML = '<option value="__current__">Clip đang phát' + (S.anim ? ' (' + esc(S.anim.name || '') + ', ' + S.anim.n + 'f)' : '') + '</option>'
      + '<option value="__last__">Clip Video Mocap vừa chạy' + (lastClip ? ' (' + esc(lastClip.name || '') + ', ' + lastClip.n + 'f)' : '') + '</option>'
      + (S.clips || []).map((c, i) => '<option value="' + i + '">' + esc(c.name || ('clip ' + i)) + ' (' + c.n + 'f)</option>').join('');
  }
  function fmtSteps(p) {
    if (!p) return 'Chưa chạy pipeline.';
    return p.steps.map((s, i) => (i + 1) + '. [' + (s.status === 'done' ? '✓' : s.status === 'error' ? '✗' : s.status === 'running' ? '…' : '·') + '] '
      + s.label + (s.detail ? ' — ' + s.detail : '') + (s.error ? ' — LỖI: ' + s.error : '')).join('\n');
  }
  function depthOpts() {
    return { depthMode: $('vmDepthMode').value, heightM: parseFloat($('vmHeightM').value) || 1.78 };
  }

  function bind(root) {
    /* ---- 22.2 · import ---- */
    $('vmVideoFile').addEventListener('change', e => {
      const f = e.target.files[0]; if (!f) return;
      videoFileName = f.name;
      const v = X.validateVideoFile(f.name, f.size);
      const url = URL.createObjectURL(f);
      const vid = $('vmVideoPreview');
      vid.src = url;
      out('vmMetaOut', 'File: <b>' + esc(f.name) + '</b> (' + v.sizeMB + ' MB) · ' + esc(v.note)
        + (v.warns.length ? '<br>⚠ ' + esc(v.warns.join('; ')) : ''));
      vid.onloadedmetadata = () => {
        const r = X.probeVideoElement(vid);
        if (r.ok) {
          videoMeta = r.meta;
          out('vmMetaOut', 'File: <b>' + esc(f.name) + '</b> (' + v.sizeMB + ' MB)<br>'
            + 'Thời lượng <b>' + r.meta.durationSec.toFixed(2) + ' s</b> · ' + r.meta.width + '×' + r.meta.height
            + ' · FPS lấy mẫu mặc định 30 (ước tính ' + Math.round(r.meta.durationSec * 30) + ' frame)<br>' + esc(r.note));
          $('vmTrimE').value = Math.max(0, Math.round(r.meta.durationSec * 30) - 1);
          out('vmFrameInfo', 'frame 0 / ~' + Math.round(r.meta.durationSec * 30));
        } else out('vmMetaOut', 'Không đọc được metadata: ' + esc(r.error));
      };
    });
    $('vmVideoMeta').onclick = () => {
      const vid = $('vmVideoPreview');
      if (!vid.src) { out('vmMetaOut', 'Chưa chọn video.'); return; }
      const r = X.probeVideoElement(vid);
      out('vmMetaOut', r.ok ? JSON.stringify(r.meta, null, 1) : 'Không đọc được metadata: ' + esc(r.error));
    };
    $('vmTrimApply').onclick = () => {
      if (!videoMeta) { out('vmImportOut', 'Chưa có metadata video — chọn video trước.'); return; }
      const r = X.trimRange(videoMeta, +$('vmTrimS').value, $('vmTrimE').value === '' ? null : +$('vmTrimE').value);
      out('vmImportOut', r.ok ? 'Trim OK: frame ' + r.startFrame + '–' + r.endFrame + ' = ' + r.frames + ' frame (' + r.durationSec + ' s). ' + esc(r.note)
        : 'Trim lỗi: ' + esc(r.error));
    };
    $('vmTransformApply').onclick = () => {
      const cropTxt = $('vmCrop').value.trim();
      let crop = null;
      if (cropTxt) {
        const parts = cropTxt.split(',').map(s => parseFloat(s.trim()));
        if (parts.length !== 4 || parts.some(isNaN)) { out('vmImportOut', 'Crop phải là 4 số cách nhau bằng dấu phẩy (x,y,w,h).'); return; }
        crop = { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
      }
      const r = X.videoTransform({ rotationDeg: +$('vmRotate').value, crop });
      out('vmImportOut', r.ok ? 'Transform đã ghi: xoay ' + r.transform.rotationDeg + '°' + (crop ? ' · crop [' + crop.x + ',' + crop.y + ',' + crop.w + ',' + crop.h + ']' : '') + '. ' + esc(r.note)
        : 'Transform lỗi: ' + esc(r.error));
    };
    $('vmSpeed').onchange = e => { const vid = $('vmVideoPreview'); if (vid) vid.playbackRate = parseFloat(e.target.value); };
    const frameStep = dir => {
      const vid = $('vmVideoPreview');
      if (!vid || !vid.duration) { out('vmFrameInfo', 'chưa có video'); return; }
      const fps = 30, n = Math.round(vid.duration * fps);
      const k = Math.round(vid.currentTime * fps);
      const r = X.playbackNav(n, k, dir);
      if (r.ok) { vid.currentTime = r.frame / fps; out('vmFrameInfo', 'frame ' + r.frame + ' / ' + n + ' (' + r.timeSec + ' s)'); }
    };
    $('vmFramePrev').onclick = () => frameStep(-1);
    $('vmFrameNext').onclick = () => frameStep(1);

    /* ---- 22.3 · detection ---- */
    const showDetection = tk => {
      const d = X.detectFromTake(tk, {});
      const rows = d.perJoint.map(j => '<tr><td>' + esc(j.label) + '</td><td>' + (j.seenRate * 100).toFixed(0) + '%</td><td>' + j.meanVis + '</td></tr>').join('');
      out('vmDetectOut', 'Take <b>' + esc(tk.src || '') + '</b>: thấy người ' + d.seenFrames + '/' + d.frames + ' frame (' + (d.detectionRate * 100).toFixed(0)
        + '%) · visibility TB <b>' + d.meanVisibility + '</b> · frame bị che: ' + d.occludedFrames
        + '<table><tr><th>Khớp</th><th>Thấy</th><th>Vis TB</th></tr>' + rows + '</table>'
        + '<div class="note">Khớp kém nhất: ' + d.worstJoints.map(w => esc(w.name) + ' ' + w.meanVis).join(', ') + '.</div>');
    };
    $('vmDetect').onclick = () => {
      if (!take) { out('vmDetectOut', 'Chưa có take — chạy Video → Motion ở mục 3, hoặc bấm take mẫu.'); return; }
      showDetection(take);
    };
    $('vmDetectSynth').onclick = () => {
      const MOCAP = A.MOCAP; if (!MOCAP) { out('vmDetectOut', 'Thiếu module MOCAP (06).'); return; }
      take = MOCAP.synth('walk', { seed: 7 }); takeSrc = 'synth:walk (procedural)';
      showDetection(take);
      out('vmDetectOut', $('vmDetectOut').innerHTML + '<div class="note">Take mẫu procedural — chỉ để thử UI, không phải mocap thật.</div>');
    };

    /* ---- 22.4 · backends + MediaPipe ---- */
    const be = X.backends();
    out('vmBackendsOut', '<table><tr><th>Backend</th><th>Trạng thái</th><th>Ghi chú</th></tr>' + be.map(b =>
      '<tr><td>' + esc(b.label) + '</td><td><b>' + (b.implemented ? 'có thật' : 'chưa hỗ trợ') + '</b></td><td>' + esc(b.note) + '</td></tr>').join('') + '</table>');
    $('vmMpCheck').onclick = async () => {
      out('vmMpStatus', 'đang kiểm…');
      try {
        const r = await X.checkMediaPipe();
        out('vmMpStatus', r.reachable ? '✓ CDN + model đều 200 — có thể chạy MediaPipe' : '✗ ' + esc(r.reason || 'không tới được CDN'));
        $('vmVideoRun').disabled = !r.reachable;
        $('vmCamRun').disabled = !r.reachable;
      } catch (e) { out('vmMpStatus', '✗ lỗi kiểm tra: ' + esc(e.message)); }
    };
    $('vmMpVideo').addEventListener('change', e => {
      const f = e.target.files[0]; if (!f) return;
      const vid = $('vmVideoPreview');
      vid.src = URL.createObjectURL(f);
      out('vmMpOut', 'Đã nạp video <b>' + esc(f.name) + '</b> vào preview — bấm "Video → Motion" (cần MediaPipe reachable).');
    });
    $('vmVideoRun').onclick = async () => {
      const vid = $('vmVideoPreview');
      if (!vid.src) { out('vmMpOut', 'Chưa có video — chọn file video trước.'); return; }
      out('vmMpOut', 'Đang chạy MediaPipe trên video… (tua từng frame, có thể mất vài phút với video dài)');
      try {
        take = await X.videoToMotion(vid, { fps: +$('vmMpFps').value, model: $('vmMpModel').value },
          (k, n) => { if (k % 10 === 0) out('vmMpOut', 'Đang trích frame ' + k + '/' + n + '…'); },
          m => out('vmMpOut', esc(m)), null);
        takeSrc = 'video:' + videoFileName;
        const d = X.detectFromTake(take, {});
        out('vmMpOut', 'Xong: take ' + take.n + 'f @ ' + take.fps + 'fps · thấy người ' + (d.detectionRate * 100).toFixed(0) + '% · visibility TB ' + d.meanVisibility + '. Chạy pipeline ở mục 4.');
      } catch (e) { out('vmMpOut', 'Lỗi Video → Motion: ' + esc(e.message)); }
    };
    $('vmCamRun').onclick = async () => {
      out('vmMpOut', 'Đang mở webcam…');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        const vid = $('vmVideoPreview');
        vid.srcObject = stream; await vid.play();
        camAbort = new AbortController();
        take = await X.webcamMotion(vid, { fps: +$('vmMpFps').value, model: $('vmMpModel').value, seconds: 10 },
          (k, n) => { if (k % 10 === 0) out('vmMpOut', 'Đang ghi webcam frame ' + k + '/' + n + '…'); },
          m => out('vmMpOut', esc(m)), camAbort.signal);
        takeSrc = 'webcam';
        const d = X.detectFromTake(take, {});
        out('vmMpOut', 'Xong webcam: take ' + take.n + 'f · thấy người ' + (d.detectionRate * 100).toFixed(0) + '%. Chạy pipeline ở mục 4.');
        stream.getTracks().forEach(t => t.stop());
      } catch (e) { out('vmMpOut', 'Lỗi webcam: ' + esc(e.message)); }
    };
    $('vmCamStop').onclick = () => { if (camAbort) camAbort.abort(); const vid = $('vmVideoPreview'); if (vid.srcObject) vid.srcObject.getTracks().forEach(t => t.stop()); out('vmMpOut', 'Đã dừng webcam.'); };

    /* ---- 22.5 · pipeline ---- */
    const runPipe = async (tk, label) => {
      const sc = needTarget(); if (!sc) return;
      out('vmPipeSteps', 'Đang chạy pipeline 13 bước…');
      try {
        const r = X.runPipelineFromTake(tk, sc, { ...depthOpts() });
        lastPipe = r.pipeline;
        out('vmPipeSteps', fmtSteps(r.pipeline));
        if (!r.ok) { out('vmPipeOut', 'Pipeline DỪNG ở bước <b>' + esc(r.failedStep) + '</b>: ' + esc(r.error)); return; }
        lastClip = r.anim; lastSc = r.sc;
        const c = r.stages.cleanup, s = r.stages;
        out('vmPipeOut', 'Pipeline xong <b>' + r.pipeline.done + '/13</b>: clip <b>' + esc(r.anim.name) + '</b> ' + r.anim.n + 'f @ ' + r.anim.fps + 'fps'
          + '<br>Rung ' + c.jitterBefore + ' → ' + c.jitterAfter + ' °/frame · trượt max ' + c.slideBefore + ' → ' + c.slideAfter + ' mm'
          + '<br>Bước góc TB ' + s.preview.continuity.meanStepDegPerFrame + '°/frame · ' + s.preview.continuity.spikes + ' spike · depth: ' + s.pose3d.depthMode
          + '<br>Bấm "Áp clip vào nhân vật đang phát" ở mục 6 để xem trong viewport.');
        refreshClips();
      } catch (e) { out('vmPipeOut', 'Lỗi pipeline: ' + esc(e.message)); }
    };
    $('vmPipeRun').onclick = () => {
      if (!take) { out('vmPipeOut', 'Chưa có take — chạy Video/Webcam → Motion ở mục 3, hoặc bấm take mẫu.'); return; }
      runPipe(take, takeSrc);
    };
    $('vmPipeSynth').onclick = () => {
      const MOCAP = A.MOCAP; if (!MOCAP) { out('vmPipeOut', 'Thiếu module MOCAP (06).'); return; }
      take = MOCAP.synth('walk', { seed: 7 }); takeSrc = 'synth:walk (procedural)';
      out('vmPipeOut', 'Take mẫu procedural — kết quả chỉ để thử pipeline, không phải mocap thật.');
      runPipe(take, takeSrc);
    };

    /* ---- 22.6 · skeleton ---- */
    $('vmGenSkel').onclick = () => {
      const sc = needTarget(); if (!sc) return;
      const prof = $('vmProfile').value;
      try {
        const r = X.generateSkeleton(sc, prof, {});
        out('vmSkelOut', r.ok ? 'Sinh skeleton OK: <b>' + r.joints + ' xương</b> (' + esc(r.profile.label) + ') qua ' + esc(r.via) + '. ' + esc(r.note || '')
          : 'Không sinh được skeleton: ' + esc((r.missing || []).join('; ') || r.error || 'lỗi không rõ'));
      } catch (e) { out('vmSkelOut', 'Lỗi sinh skeleton: ' + esc(e.message)); }
    };
    $('vmSkelFromTake').onclick = () => {
      if (!take) { out('vmSkelOut', 'Chưa có take — chạy Video/Webcam → Motion hoặc take mẫu trước.'); return; }
      try {
        const r = X.skeletonFromLandmarks(take, 0, {});
        out('vmSkelOut', r.ok ? 'Skeleton từ landmarks frame 0: <b>' + r.joints + ' xương</b> · cao ước tính ' + r.heightM + ' m. ' + esc(r.note)
          : 'Lỗi: ' + esc(r.error || 'không rõ'));
      } catch (e) { out('vmSkelOut', 'Lỗi: ' + esc(e.message)); }
    };
    $('vmValidateSkel').onclick = () => {
      const sc = needTarget(); if (!sc) return;
      try {
        const r = X.validateSkeleton(sc);
        out('vmSkelOut', 'Skeleton: ' + r.detection.joints + ' xương · ' + r.detection.rolesMapped + '/' + r.detection.rolesTotal + ' vai trò · preset ' + esc(r.detection.preset)
          + ' · ' + (r.detection.usable ? 'đủ vai trò' : 'THIẾU: ' + esc(r.detection.missing.join(', '))) + '<br>' + esc(r.note));
      } catch (e) { out('vmSkelOut', 'Lỗi kiểm skeleton: ' + esc(e.message)); }
    };

    /* ---- 22.7 · reconstruction ---- */
    const withClip = fn => {
      const sc = needTarget(); if (!sc) return;
      const anim = curClip();
      if (!anim) { out('vmReconOut', 'Chưa có clip — chạy pipeline ở mục 4 trước.'); return; }
      try { fn(sc, anim); } catch (e) { out('vmReconOut', 'Lỗi: ' + esc(e.message)); }
    };
    $('vmRetime').onclick = () => withClip((sc, anim) => {
      const r = X.retimeClip(sc, anim, +$('vmRetimeFps').value);
      lastClip = r.anim;
      out('vmReconOut', 'Retiming: ' + r.framesBefore + ' → ' + r.framesAfter + ' frame @ ' + $('vmRetimeFps').value + ' fps.');
      refreshClips();
    });
    $('vmLoop').onclick = () => withClip((sc, anim) => {
      const r = X.loopClip(sc, anim, 10);
      lastClip = r.anim;
      out('vmReconOut', 'Loop: blend ' + r.blendFrames + ' frame · seam xoay tối đa ' + r.seamMaxDeg + '° (' + esc(r.seamWorstJoint || '') + ') · hông lệch ' + r.seamRootMm + ' mm.');
      refreshClips();
    });
    $('vmSmooth').onclick = () => withClip((sc, anim) => {
      const r = X.smoothClip(sc, anim, {});
      lastClip = r.anim;
      out('vmReconOut', 'Làm mượt: rung TB ' + r.before.meanDegPerFrame + ' → ' + r.after.meanDegPerFrame + ' °/frame · đổi tư thế tối đa ' + r.maxChangeDeg + '°.');
      refreshClips();
    });
    $('vmFingers').onclick = () => withClip((sc, anim) => {
      const r = X.applyFingerOverlay(sc, anim, { form: $('vmHandForm').value });
      lastClip = r.anim;
      out('vmReconOut', r.ok ? 'Áp ngón procedural: hình tay "' + esc(r.formL) + '" · ' + r.applied + ' xương ngón. ' + esc(r.note)
        : 'Không áp được ngón: ' + esc((r.missing || []).join('; ')));
      refreshClips();
    });
    $('vmApplyClip').onclick = () => {
      const anim = curClip();
      if (!anim) { out('vmReconOut', 'Chưa có clip để áp.'); return; }
      if (S.anim) X.pushUndo(S.anim, S.anim.name || 'clip-truoc');
      A.setAnim(anim);
      out('vmUndoInfo', 'đã lưu hoàn tác');
      out('vmReconOut', 'Đã áp clip <b>' + esc(anim.name || '') + '</b> (' + anim.n + 'f) vào nhân vật đang phát.');
    };
    $('vmUndo').onclick = () => {
      const u = X.popUndo();
      if (!u.ok) { out('vmReconOut', 'Không còn gì để hoàn tác.'); return; }
      A.setAnim(u.anim);
      out('vmReconOut', 'Đã hoàn tác về clip "' + esc(u.label) + '".');
    };
    $('vmSelf').onclick = () => {
      try {
        const r = X.selfCheck();
        out('vmSelfOut', r.checks.map(c => c.st + ' · ' + c.name + ' — ' + c.value).join('\n') + '\nTỔNG: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
      } catch (e) { out('vmSelfOut', 'Lỗi selfCheck: ' + e.message); }
    };
    refreshClips();
  }

  function mount(el) {
    const host = el || null;
    let pane;
    if (host) {
      pane = document.createElement('div');
      pane.className = 'pane'; pane.id = PANEL_ID;
      pane.innerHTML = paneHTML();
      host.appendChild(pane);
    } else {
      const tabs = $('tabs'); if (!tabs) return false;
      const btn = document.createElement('button');
      btn.dataset.t = TAB_ID; btn.textContent = TAB_LABEL;
      const helpBtn = tabs.querySelector('button[data-t="help"]');
      tabs.insertBefore(btn, helpBtn || null);
      pane = document.createElement('div');
      pane.className = 'pane'; pane.id = PANEL_ID;
      pane.innerHTML = paneHTML();
      tabs.parentNode.appendChild(pane);
    }
    bind(pane);
    return true;
  }
  function unmount() {
    const pane = $(PANEL_ID); if (pane) pane.remove();
    const tabs = $('tabs');
    if (tabs) { const b = tabs.querySelector('button[data-t="' + TAB_ID + '"]'); if (b) b.remove(); }
    return true;
  }

  const api = { mount, unmount, PANEL_ID, TAB_ID, TAB_LABEL };
  A.VIDEOMOCAPUI = api;
  mount(null); // tự gắn tab mặc định như các tab khác (108_ui_mocap.js)
})();
