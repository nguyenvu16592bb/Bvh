"use strict";
/* 162_ui_video_import.js — giao diện tab "📥 Video Import Pro (§161)" (Đội 161/162)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 136_ui_videomocap.js).
   Mở rộng UI import của 136 (§22.2 — 1 file, 1 video) thành import pro:
   nhiều file + thư mục + URL + drag & drop video riêng, audio metadata,
   FPS preset + cờ GIỮ FPS GỐC, time-remap curve, stabilization translation-only.
   Mọi tính toán qua VIDEOIMPORT (161) → VIDEOMOCAP (135) → MOCAP2 (28).
   MediaPipe: batch chạy qua VIDEOIMPORT.batchImportVideos — gọi
   checkMediaPipe() trước; không mạng → nút chạy báo NOT CONNECTED, không chạy giả.
   CHO ĐỘI TÍCH HỢP: window.BVHAPP.VIDEOIMPORTUI = { mount(el), PANEL_ID,
   TAB_ID, TAB_LABEL, unmount } — mount(el) gắn pane vào 1 phần tử bất kỳ;
   nếu không gọi mount, module tự gắn tab vào #tabs như các tab khác.
   Loader CaRong: thêm 2 dòng vào NEW_MODULES trong build-carong.py
   (SAU 135/136 — 161 cần VIDEOMOCAP đã nạp):
     { file: "src/161_video_import.js", key: "VIDEOIMPORT", label: "Video Import Pro" },
     { file: "src/162_ui_video_import.js", key: null, label: "UI Video Import Pro" },
   (xem VIDEOIMPORT-REPORT.md § tích hợp). */
(() => {
  const A = window.BVHAPP; if (!A || !A.VIDEOIMPORT) return;
  const X = A.VIDEOIMPORT, VM = A.VIDEOMOCAP, S = A.S, $ = id => document.getElementById(id);
  const PANEL_ID = 'p-videoimport', TAB_ID = 'videoimport', TAB_LABEL = '📥 Video Import Pro';
  if ($(PANEL_ID)) return;

  function paneHTML() {
    return `
  <h3>📥 Video Import Pro (§161)</h3>
  <div class="note" style="border-left:3px solid #c60"><b>⚠ Giới hạn đọc được:</b> <span class="mono">&lt;video&gt;</span> trong trình duyệt <b>không đọc được fps gốc</b> — fps nguồn chỉ có từ ffprobe/Blender hoặc do user nhập tay; audio track cũng vậy (không đọc được → báo <b>NOT_AVAILABLE</b>, không bịa). <b>Không ghi đè video gốc, không xóa file nguồn.</b> Import URL chỉ tải khi user tick xác nhận quyền + host cho phép CORS.</div>

  <h3>1 · Multi-video + thư mục + kéo-thả</h3>
  <div class="row"><input type="file" id="viFiles" accept="video/*,.mkv,.avi" multiple style="flex:1">
    <input type="file" id="viFolder" accept="video/*,.mkv,.avi" webkitdirectory style="flex:1"></div>
  <div class="row"><div id="viDrop" style="flex:1;border:2px dashed var(--acc,#888);border-radius:6px;padding:14px;text-align:center;cursor:pointer">📥 Kéo-thả video vào đây (nhiều file cùng lúc)<br><span class="mono" style="font-size:11px">chỉ nhận video — GLB/FBX thả ở tab Import (37)</span></div></div>
  <div class="row"><button class="btn sec" id="viClearQueue">🗑 Xóa hàng đợi</button>
    <span class="mono" id="viQueueInfo" style="flex:1">hàng đợi trống</span></div>
  <div id="viQueueOut"></div>

  <h3>2 · Import video từ URL</h3>
  <div class="row"><input type="text" id="viUrl" placeholder="https://…/video.mp4 (link file trực tiếp)" style="flex:1">
    <button class="btn sec" id="viUrlCheck">🌐 Kiểm tra URL</button></div>
  <div class="row"><label><input type="checkbox" id="viUrlPerm"> Tôi có quyền dùng video này (video của tôi / giấy phép / chủ sở hữu cho phép)</label></div>
  <div class="row"><button class="btn" id="viUrlFetch" disabled>⬇ Tải + import URL</button>
    <span class="mono" id="viUrlStatus" style="flex:1">chưa kiểm tra URL</span></div>
  <div id="viUrlOut"></div>

  <h3>3 · Metadata (video + audio)</h3>
  <div class="row"><button class="btn sec" id="viProbeSel">📄 Đọc metadata file đã chọn</button>
    <span class="mono" id="viMetaInfo" style="flex:1">chưa chọn video</span></div>
  <div id="viMetaOut"></div>

  <h3>4 · FPS — preset + GIỮ FPS GỐC</h3>
  <div class="row"><label>FPS nguồn</label><input type="number" id="viSrcFps" value="" min="1" max="1000" step="0.01" placeholder="vd. 24 (ffprobe)" style="max-width:90px">
    <label>Preset đầu ra</label><select id="viFpsPreset"><option value="original" selected>original (giữ fps nguồn)</option><option value="24">24</option><option value="25">25</option><option value="30">30</option><option value="50">50</option><option value="60">60</option><option value="120">120</option><option value="240">240</option><option value="custom">custom…</option></select>
    <label>Custom</label><input type="number" id="viFpsCustom" value="30" min="1" max="1000" style="max-width:70px">
    <label><input type="checkbox" id="viKeepFps" checked> 🔒 GIỮ FPS GỐC</label></div>
  <div class="row"><span class="mono" id="viFpsInfo" style="flex:1">fps nguồn ? → fps đầu ra ? (chưa biết fps nguồn)</span>
    <button class="btn sec" id="viFpsApply">↔ Áp FPS lên clip hiện tại</button></div>
  <div id="viFpsOut"></div>

  <h3>5 · Time-remap curve</h3>
  <div class="row"><label>Mode</label><select id="viRemapMode"><option value="linear" selected>linear</option><option value="bezier">bezier (mượt)</option></select>
    <label>Điểm (t,v — cách nhau bằng dấu chấm phẩy)</label><input type="text" id="viRemapPts" value="0,0; 0.5,0.25; 1,1" style="flex:1"></div>
  <div class="row"><button class="btn sec" id="viRemapApply">⏱ Áp time-remap lên clip hiện tại</button>
    <span class="mono" id="viRemapInfo" style="flex:1">vd. 0,0; 0.5,0.25; 1,1 = nửa đầu chậm 0,5×, nửa sau nhanh 1,5×</span></div>
  <div id="viRemapOut"></div>

  <h3>6 · Stabilization (chống rung)</h3>
  <div class="note">Chỉ bù <b>dịch chuyển (translation)</b> từ 1 điểm theo dõi (block-matching trên frame xám — ghi rõ, không phải optical-flow dense). <b>Rotation / Scale: NOT IMPLEMENTED</b> — chưa làm được thì không claim.</div>
  <div class="row"><label>Điểm theo dõi (khớp MediaPipe)</label><select id="viStabJoint" style="flex:1">
    <option value="0" selected>0 — mũi (nose)</option><option value="11">11 — vai trái</option><option value="12">12 — vai phải</option><option value="23">23 — hông trái</option><option value="24">24 — hông phải</option></select>
    <label>Cửa sổ mượt (frame)</label><input type="number" id="viStabWin" value="5" min="3" max="31" step="2" style="max-width:70px">
    <button class="btn sec" id="viStabApply">〰 Chống rung take hiện tại (2D)</button></div>
  <div id="viStabOut"></div>

  <h3>7 · Batch chạy MediaPipe (nhiều video)</h3>
  <div class="row"><label>FPS lấy mẫu</label><select id="viBatchFps"><option>15</option><option selected>30</option></select>
    <label>Model</label><select id="viBatchModel"><option value="lite">lite (nhanh)</option><option value="full" selected>full</option></select>
    <button class="btn" id="viBatchRun" disabled>🎬 Chạy batch (cần MediaPipe)</button>
    <button class="btn sec" id="viMpCheck2">🌐 Kiểm tra MediaPipe</button></div>
  <div class="row"><div style="flex:1;background:#222;border-radius:4px;height:14px;overflow:hidden"><div id="viProgBar" style="height:100%;width:0%;background:var(--acc,#4a4)"></div></div>
    <span class="mono" id="viProgTxt">0%</span>
    <button class="btn sec" id="viCancel" style="display:none">■ Hủy</button></div>
  <div class="mono" id="viProgStep" style="white-space:pre-wrap"></div>
  <div id="viBatchOut"></div>

  <h3>8 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="viSelf">✓ Chạy tự kiểm (VIDEOIMPORT.selfCheck)</button></div>
  <div class="mono" id="viSelfOut" style="white-space:pre-wrap"></div>`;
  }

  /* ---- trạng thái phiên ---- */
  const queue = X.createImportQueue();
  let batchFiles = [];       // File[] thật cho batch MediaPipe
  let batchAbort = null;     // AbortController cho batch
  let currentVideoFile = null;
  let lastTake = null;       // take hiện tại (để chống rung 2D) — UI 136 giữ take riêng; ở đây lấy từ VIDEOMOCAPUI nếu có
  const out = (id, h) => { const el = $(id); if (el) el.innerHTML = h; };
  const esc = A.esc;
  const setProg = (pct, step) => {
    const bar = $('viProgBar'), txt = $('viProgTxt'), st = $('viProgStep');
    if (bar) bar.style.width = Math.round(pct * 100) + '%';
    if (txt) txt.textContent = Math.round(pct * 100) + '%';
    if (st && step !== undefined) st.textContent = step;
  };
  function refreshQueue() {
    const s = queue.summary();
    out('viQueueInfo', 'hàng đợi: ' + s.total + ' video · ' + s.ready + ' sẵn sàng · ' + s.error + ' lỗi · ' + s.done + ' xong');
    const rows = queue.list().map(it =>
      '<tr><td>' + esc(it.relativePath || it.name) + '</td><td>' + (it.sizeBytes / 1048576).toFixed(1) + ' MB</td><td>' + esc(it.status) + '</td><td>' + esc(it.error || (it.meta ? it.meta.width + '×' + it.meta.height + ' · ' + it.meta.durationSec + 's' : '')) + '</td></tr>').join('');
    out('viQueueOut', queue.list().length
      ? '<table><tr><th>File</th><th>Cỡ</th><th>Trạng thái</th><th>Metadata / lỗi</th></tr>' + rows + '</table>'
      : '');
  }
  function addFiles(fileList, sourceLabel) {
    const col = X.collectVideoFiles(fileList);
    const files = Array.from(fileList || []);
    files.forEach(f => {
      if (!X.collectVideoFiles([f]).ok) return;
      const it = queue.add(f);
      queue.setStatus(it.id, 'pending');
      batchFiles.push(f);
    });
    out('viQueueOut', (col.ok ? '' : 'Không nhận được video nào. ')
      + esc(col.note)
      + (col.rejected.length ? '<br>Loại: ' + col.rejected.map(r => esc(r.name) + ' (' + esc(r.reason) + ')').join('; ') : ''));
    if (files.length && files[0]) { currentVideoFile = files[0]; out('viMetaInfo', 'đã chọn: <b>' + esc(files[0].name) + '</b> (' + sourceLabel + ') — bấm "Đọc metadata".'); }
    refreshQueue();
  }
  function fpsSettingsFromUI() {
    const src = parseFloat($('viSrcFps').value) || null;
    const preset = $('viFpsPreset').value;
    return X.resolveFpsSettings(src, { preset: preset === 'original' ? 'original' : (preset === 'custom' ? 'custom' : +preset),
      customFps: +$('viFpsCustom').value, keepOriginalFps: $('viKeepFps').checked });
  }
  function refreshFpsInfo() {
    const st = fpsSettingsFromUI();
    out('viFpsInfo', st.ok
      ? 'fps nguồn ' + (st.sourceFps || '?') + ' → fps đầu ra <b>' + st.outputFps + '</b> · ' + esc(st.note)
      : 'FPS lỗi: ' + esc(st.error));
    return st;
  }
  function curClip() { return S.anim || null; }
  function needTarget() {
    if (!S.target) { out('viFpsOut', 'Chưa có rig đích — mở model ở tab 2 hoặc chờ nhân vật chuẩn tải xong.'); return null; }
    return S.target;
  }

  function bind(root) {
    /* ---- 1 · multi + folder + drop ---- */
    $('viFiles').addEventListener('change', e => { addFiles(e.target.files, 'chọn nhiều file'); e.target.value = ''; });
    $('viFolder').addEventListener('change', e => { addFiles(e.target.files, 'chọn thư mục'); e.target.value = ''; });
    const drop = $('viDrop');
    drop.addEventListener('click', () => $('viFiles').click());
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.style.borderColor = 'var(--acc)'; });
    drop.addEventListener('dragleave', () => { drop.style.borderColor = ''; });
    drop.addEventListener('drop', e => {
      e.preventDefault(); drop.style.borderColor = '';
      const files = e.dataTransfer && e.dataTransfer.files;
      if (!files || !files.length) { out('viQueueOut', 'Kéo-thả không có file.'); return; }
      addFiles(files, 'kéo-thả');
    });
    $('viClearQueue').onclick = () => { queue.clear(); batchFiles = []; currentVideoFile = null; refreshQueue(); out('viQueueOut', 'Đã xóa hàng đợi (file nguồn trên máy không bị xóa).'); };

    /* ---- 2 · URL ---- */
    $('viUrlCheck').onclick = async () => {
      const url = $('viUrl').value.trim();
      const v = X.validateUrlForImport(url);
      if (!v.ok) { out('viUrlOut', 'URL lỗi: ' + esc(v.error)); out('viUrlStatus', 'URL không hợp lệ'); return; }
      out('viUrlStatus', 'đang kiểm HEAD…');
      const r = await X.checkUrlReachable(url);
      out('viUrlStatus', r.reachable ? '✓ ' + esc(r.reason || '') : '✗ ' + esc(r.reason || r.error || 'không tới được'));
      $('viUrlFetch').disabled = !(r.reachable && $('viUrlPerm').checked);
      out('viUrlOut', '<b>' + esc(v.host) + '</b> · ' + esc(v.guidance)
        + (v.warns.length ? '<br>⚠ ' + v.warns.map(esc).join('<br>⚠ ') : '')
        + '<br>' + esc((X.urlImportPlan(url).steps.map(s => s.n + '. ' + s.label + ' — ' + s.detail).join('\n'))));
    };
    $('viUrlPerm').onchange = e => {
      const ok = $('viUrlStatus').textContent.indexOf('✓') === 0;
      $('viUrlFetch').disabled = !(ok && e.target.checked);
      if (!e.target.checked) out('viUrlOut', ($('viUrlOut').innerHTML || '') + '<br>⚠ Chưa tick xác nhận quyền — nút Tải đang khóa (không tự tải video của người khác).');
    };
    $('viUrlFetch').onclick = async () => {
      if (!$('viUrlPerm').checked) { out('viUrlOut', 'Chưa tick xác nhận quyền — không tải.'); return; }
      const url = $('viUrl').value.trim();
      out('viUrlStatus', 'đang tải…');
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        const name = (url.split('/').pop() || 'video-url').split('?')[0] || 'video-url.mp4';
        const f = new File([blob], name, { type: blob.type || 'video/mp4' });
        addFiles([f], 'URL: ' + url);
        out('viUrlStatus', '✓ đã tải ' + (blob.size / 1048576).toFixed(1) + ' MB — vào hàng đợi như file local.');
      } catch (e) {
        out('viUrlStatus', '✗ tải lỗi: ' + esc(e.message));
        out('viUrlOut', 'Không tải được từ URL này (thường do CORS — host chặn trình duyệt đọc cross-origin). Cách làm: tải file về máy bằng trình duyệt/tool rồi import local ở mục 1. ' + esc(X.URL_GUIDANCE));
      }
    };

    /* ---- 3 · metadata ---- */
    $('viProbeSel').onclick = () => {
      if (!currentVideoFile) { out('viMetaOut', 'Chưa chọn video — chọn file ở mục 1 trước.'); return; }
      const f = currentVideoFile;
      const v = VM.validateVideoFile(f.name, f.size);
      const url = URL.createObjectURL(f);
      const vid = document.createElement('video');
      vid.preload = 'metadata'; vid.muted = true; vid.src = url;
      vid.onloadedmetadata = () => {
        const r = X.probeVideoElementExtended(vid);
        URL.revokeObjectURL(url);
        if (!r.ok) { out('viMetaOut', 'Không đọc được metadata: ' + esc(r.error)); return; }
        const m = r.meta, a = r.audio;
        out('viMetaOut', 'File: <b>' + esc(f.name) + '</b> (' + v.sizeMB + ' MB)<br>'
          + 'Thời lượng <b>' + m.durationSec.toFixed(2) + ' s</b> · ' + m.width + '×' + m.height
          + ' · FPS gốc: <b>KHÔNG đọc được từ &lt;video&gt;</b> — nhập tay ở mục 4 (ffprobe) hoặc để preset original + nhập fps nguồn.<br>'
          + 'Audio: <b>' + a.status + '</b> — ' + esc(a.note)
          + (a.audioDurationSec != null ? '<br>Thời lượng audio: ' + a.audioDurationSec + ' s' : ''));
        out('viMetaInfo', 'đã đọc: ' + esc(f.name) + ' · ' + m.width + '×' + m.height + ' · ' + m.durationSec.toFixed(2) + 's · audio ' + a.status);
        const it = queue.list().find(x => x.name === f.name);
        if (it) queue.setStatus(it.id, 'ready', { meta: m });
        refreshQueue();
      };
      vid.onerror = () => { URL.revokeObjectURL(url); out('viMetaOut', 'Trình duyệt không giải mã được file này (codec không hỗ trợ) — thử MP4 (H.264) hoặc dùng ffprobe/Blender để đọc metadata.'); };
    };

    /* ---- 4 · FPS ---- */
    ['viSrcFps', 'viFpsPreset', 'viFpsCustom', 'viKeepFps'].forEach(id => {
      $(id).addEventListener('change', refreshFpsInfo);
      $(id).addEventListener('input', refreshFpsInfo);
    });
    $('viFpsApply').onclick = () => {
      const sc = needTarget(); if (!sc) return;
      const anim = curClip();
      if (!anim) { out('viFpsOut', 'Chưa có clip — chạy pipeline Video Mocap (136) trước.'); return; }
      const st = refreshFpsInfo();
      if (!st.ok) { out('viFpsOut', 'FPS lỗi: ' + esc(st.error)); return; }
      try {
        const r = X.applyFpsToClip(sc, anim, st);
        if (!r.ok) { out('viFpsOut', 'Áp FPS lỗi: ' + esc(r.error)); return; }
        out('viFpsOut', 'FPS: fps nguồn <b>' + (r.sourceFps || anim.fps) + '</b> → fps đầu ra <b>' + r.outputFps + '</b> · '
          + r.framesBefore + ' → ' + r.framesAfter + ' frame · ' + (r.resampled ? 'đã resample' : 'GIỮ NGUYÊN, không resample') + '.<br>' + esc(r.note)
          + '<br>Clip mới: <b>' + esc(r.anim.name || '') + '</b> — bấm "Áp clip" ở tab Video Mocap (136, mục 6) để xem trên nhân vật.');
        if (VM.pushUndo && S.anim) VM.pushUndo(S.anim, S.anim.name || 'clip-truoc');
        A.setAnim(r.anim);
      } catch (e) { out('viFpsOut', 'Áp FPS lỗi: ' + esc(e.message)); }
    };

    /* ---- 5 · time-remap ---- */
    $('viRemapApply').onclick = () => {
      const sc = needTarget(); if (!sc) return;
      const anim = curClip();
      if (!anim) { out('viRemapOut', 'Chưa có clip — chạy pipeline Video Mocap (136) trước.'); return; }
      const txt = $('viRemapPts').value.trim();
      const pts = txt.split(';').map(s => s.trim()).filter(Boolean).map(s => {
        const p = s.split(',').map(x => parseFloat(x.trim()));
        return { t: p[0], v: p[1] };
      });
      const cr = X.createTimeRemapCurve(pts, $('viRemapMode').value);
      if (!cr.ok) { out('viRemapOut', 'Curve lỗi: ' + esc(cr.error)); return; }
      try {
        const r = X.applyTimeRemapToClip(sc, anim, cr.curve, {});
        if (!r.ok) { out('viRemapOut', 'Time-remap lỗi: ' + esc(r.error)); return; }
        out('viRemapOut', 'Time-remap ' + esc(r.curve.mode) + ': ' + r.framesBefore + 'f → ' + r.framesAfter + 'f · tốc độ cục bộ '
          + r.minSpeed + '×–' + r.maxSpeed + '×.<br>' + esc(r.note));
        out('viRemapInfo', esc(cr.note));
        if (VM.pushUndo && S.anim) VM.pushUndo(S.anim, S.anim.name || 'clip-truoc');
        A.setAnim(r.anim);
      } catch (e) { out('viRemapOut', 'Time-remap lỗi: ' + esc(e.message)); }
    };

    /* ---- 6 · stabilization ---- */
    $('viStabApply').onclick = () => {
      // take hien tai: uu tien lay tu tab 136 qua VIDEOMOCAPUI.getTake()
      // (doi tich hop da expose o 136); fallback: take tu batch gan nhat
      // cua chinh 162. Chua co take thi huong dan ro, khong bia take.
      const tk = ((A.VIDEOMOCAPUI && A.VIDEOMOCAPUI.getTake) ? A.VIDEOMOCAPUI.getTake() : null) || lastTake;
      if (!tk) { out('viStabOut', 'Chưa có take — chạy "Video → Motion" ở tab Video Mocap (136, mục 3) hoặc batch ở mục 7 trước, rồi quay lại đây chống rung.'); return; }
      try {
        const r = X.stabilizeTake2D(tk, +$('viStabJoint').value, { smoothingWindow: +$('viStabWin').value });
        out('viStabOut', r.ok
          ? 'Chống rung translation-only xong: max shift ' + r.maxShift + ' · jitter điểm ' + r.jitterBefore + ' → ' + r.jitterAfter + '.<br>' + esc(r.note)
          : 'Chống rung lỗi: ' + esc(r.error));
      } catch (e) { out('viStabOut', 'Chống rung lỗi: ' + esc(e.message)); }
    };

    /* ---- 7 · batch MediaPipe ---- */
    $('viMpCheck2').onclick = async () => {
      out('viProgStep', 'đang kiểm MediaPipe…');
      try {
        const r = await VM.checkMediaPipe();
        out('viProgStep', r.reachable ? '✓ CDN + model đều 200 — có thể chạy batch' : '✗ MediaPipe NOT CONNECTED: ' + (r.reason || 'không tới được CDN'));
        $('viBatchRun').disabled = !r.reachable;
      } catch (e) { out('viProgStep', '✗ lỗi kiểm tra: ' + esc(e.message)); }
    };
    $('viBatchRun').onclick = async () => {
      if (!batchFiles.length) { out('viBatchOut', 'Hàng đợi trống — thêm video ở mục 1 trước.'); return; }
      $('viBatchRun').disabled = true;
      $('viCancel').style.display = '';
      batchAbort = new AbortController();
      setProg(0, 'Bắt đầu batch ' + batchFiles.length + ' video…');
      try {
        const r = await X.batchImportVideos(batchFiles,
          { fps: +$('viBatchFps').value, model: $('viBatchModel').value },
          p => setProg(p.file / p.files, 'File ' + p.file + '/' + p.files + ': ' + p.name + (p.done ? ' — xong' : ' — frame ' + (p.k || 0) + '/' + (p.n || '?'))),
          m => { const el = $('viProgStep'); if (el) el.textContent = m; });
        if (!r.ok) { out('viBatchOut', 'Batch không chạy: ' + esc(r.error)); return; }
        const first = r.results.find(x => x.ok && x.take);
        if (first) lastTake = first.take;
        out('viBatchOut', 'Batch xong: <b>' + r.done + '/' + r.results.length + '</b> video chạy được.'
          + r.results.map(x => '<br>· ' + esc(x.name) + ': ' + (x.ok ? x.take.n + 'f @ ' + x.take.fps + 'fps · tay ' + x.stats.handFrames + ' frame·tay · mặt ' + x.stats.faceFrames + ' frame' : 'LỖI: ' + esc(x.error || ''))).join(''));
        setProg(1, 'Batch xong: ' + r.done + '/' + r.results.length + ' video.');
      } catch (e) {
        out('viBatchOut', 'Batch lỗi: ' + esc(e.message));
      } finally {
        $('viBatchRun').disabled = false;
        $('viCancel').style.display = 'none';
        batchAbort = null;
      }
    };
    $('viCancel').onclick = () => { if (batchAbort) batchAbort.abort(); setProg(0, 'Đã hủy batch (video đang chạy dở dừng ở file hiện tại).'); out('viBatchOut', 'Đã hủy batch.'); };

    /* ---- 8 · tự kiểm ---- */
    $('viSelf').onclick = () => {
      try {
        const r = X.selfCheck();
        out('viSelfOut', r.checks.map(c => c.st + ' · ' + c.name + ' — ' + c.value).join('\n') + '\nTỔNG: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
      } catch (e) { out('viSelfOut', 'Lỗi selfCheck: ' + e.message); }
    };
    refreshQueue();
    refreshFpsInfo();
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
  A.VIDEOIMPORTUI = api;
  mount(null); // tự gắn tab mặc định như các tab khác (136_ui_videomocap.js)
})();
