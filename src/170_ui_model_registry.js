"use strict";
/* 170_ui_model_registry.js — giao diện tab "🧠 Model Registry (§19)" (Đội 169/170)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 136_ui_videomocap.js).
   Mọi tính toán qua MODELREGISTRY (169) → MOCAPX.checkMediaPipe (107) /
   MOCAP.loadMP (06). KHÔNG gọi VIDMOCAPX.* (file 123/124 chết), không gọi
   98.solveTwoBoneFixB.

   TRẠNG THÁI NOT CONNECTED CHUẨN:
     · Backend chưa check PASS → badge "○ NOT CONNECTED", nút "▶ Chạy inference",
       "Nạp model", "Đặt active" đều disabled (mẫu 136:225).
     · Dưới mỗi backend NOT CONNECTED hiện hướng dẫn cấu hình đầy đủ (model URL,
       cách nạp, yêu cầu) — lấy từ MODELREGISTRY.setupGuide().
     · Không mạng → lỗi rõ, không chạy giả (giữ quy tắc 135).
   Queue/progress/cancel: mọi tác vụ nặng (kiểm tra tất cả, nạp model,
   benchmark video) chạy qua registry queue, hiện progress %, bước, ETA, nút hủy.
   Benchmark: chỉ hiện số khi inference thật đã chạy; chưa có số đo thì ghi rõ
   "chưa có số đo — không bịa số".

   CHO ĐỘI TÍCH HỢP: window.BVHAPP.MODELREGISTRYUI = { mount(el), PANEL_ID,
   TAB_ID, TAB_LABEL, unmount } — mount(el) gắn pane vào 1 phần tử bất kỳ;
   nếu không gọi mount, module tự gắn tab vào #tabs như các tab khác.
   Loader CaRong: thêm 2 dòng vào NEW_MODULES trong build-carong.py:
     { file: "src/169_model_registry.js", key: "MODELREGISTRY", label: "Model Registry (§19 — Doi 169/170)" },
     { file: "src/170_ui_model_registry.js", key: null, label: "UI Model Registry" },
   (xem MODELREGISTRY-REPORT.md § tích hợp). */
(() => {
  const A = window.BVHAPP; if (!A || !A.MODELREGISTRY) return;
  const R = A.MODELREGISTRY, S = A.S, $ = id => document.getElementById(id);
  const PANEL_ID = 'p-modelregistry', TAB_ID = 'modelregistry', TAB_LABEL = '🧠 Model Registry (§19)';
  if ($(PANEL_ID)) return;

  function paneHTML() {
    return `
  <h3>🧠 Model Registry (§19) — AI Model Architecture</h3>
  <div class="note" style="border-left:3px solid #c60"><b>⚠ Không giả lập AI:</b> một backend chỉ hiện <b>CONNECTED</b> khi check của nó đã PASS trong phiên này. Chưa kiểm tra / check lỗi / chưa cấu hình → <b>NOT CONNECTED</b>, nút chạy bị khóa. Backend chưa có code inference (RTMPose / YOLO / OpenPose / SMPL / MoveNet) thì <b>không bao giờ CONNECTED</b> — kể cả khi model URL HEAD trả 200 (URL tới được chưa phải là "đã nối model"). Không mạng → lỗi rõ, không chạy giả. Benchmark chỉ có số khi inference thật đã chạy.</div>

  <h3>1 · Backends</h3>
  <div class="row"><span class="mono" id="mrMemLine" style="flex:1">đang đọc bộ nhớ…</span>
    <button class="btn sec" id="mrMemRefresh">↻ Đọc lại bộ nhớ</button></div>
  <div id="mrBackendsOut"></div>
  <div id="mrGuideOut"></div>

  <h3>2 · Cấu hình backend đang chọn</h3>
  <div class="row"><label>Backend</label><select id="mrSelBackend" style="flex:1"></select>
    <label>Model</label><select id="mrSelModel"><option value="lite">lite</option><option value="full" selected>full</option><option value="heavy">heavy</option></select>
    <label>Compute</label><select id="mrSelDelegate"><option value="auto" selected>Auto (GPU → CPU)</option><option value="GPU">GPU</option><option value="CPU">CPU</option></select></div>
  <div class="row"><label>Model URL (backend chưa nối)</label><input type="text" id="mrModelUrl" placeholder="dán URL checkpoint .onnx / .task …" style="flex:1">
    <button class="btn sec" id="mrSaveUrl">💾 Lưu URL</button></div>
  <div class="row"><label>Batch size</label><input type="number" id="mrBatch" value="8" min="1" max="64" style="max-width:70px">
    <label>Retry</label><input type="number" id="mrRetry" value="2" min="0" max="5" style="max-width:60px">
    <label>Backoff (ms)</label><input type="number" id="mrBackoff" value="500" min="0" max="10000" step="100" style="max-width:80px">
    <button class="btn sec" id="mrSaveCfg">💾 Lưu cấu hình</button></div>
  <div class="btns"><button class="btn" id="mrCheckOne">🌐 Kiểm tra backend này</button>
    <button class="btn" id="mrLoadModel" disabled>⬇ Nạp model</button>
    <button class="btn sec" id="mrSetActive" disabled>★ Đặt active</button>
    <button class="btn sec" id="mrCheckAll">🌐 Kiểm tra tất cả (queue)</button></div>
  <div id="mrCfgOut"></div>

  <h3>3 · Chạy inference (chỉ khi CONNECTED)</h3>
  <div class="row"><input type="file" id="mrVideoFile" accept="video/*" style="flex:1">
    <button class="btn" id="mrRunVideo" disabled>▶ Video → Motion (MediaPipe)</button>
    <button class="btn sec" id="mrBenchVideo" disabled>⏱ Benchmark trên video này</button></div>
  <div class="note">Inference chạy qua queue (mục 4) với progress % + bước + ETA + nút hủy. Video chỉ đọc để suy luận — <b>không ghi đè video gốc, không xóa file nguồn</b>. Cần video preview ở tab Video Mocap (§22) hoặc chọn file ở trên.</div>
  <div id="mrRunOut"></div>

  <h3>4 · Hàng đợi inference (queue + progress + cancel)</h3>
  <div class="btns"><button class="btn sec" id="mrCancelAll">■ Hủy tất cả job đang chạy/chờ</button>
    <button class="btn sec" id="mrClearJobs">🗑 Xóa job đã xong</button>
    <button class="btn sec" id="mrRefreshJobs">↻ Làm mới danh sách</button></div>
  <div id="mrJobsOut"></div>

  <h3>5 · Benchmark (chỉ số đo thật)</h3>
  <div class="btns"><button class="btn sec" id="mrBenchRefresh">↻ Làm mới benchmark</button></div>
  <div id="mrBenchOut"></div>

  <h3>6 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="mrSelf">✓ Chạy tự kiểm (MODELREGISTRY.selfCheck)</button></div>
  <div class="mono" id="mrSelfOut" style="white-space:pre-wrap"></div>`;
  }

  /* ---- trạng thái phiên ---- */
  let selBackend = 'mediapipe';
  let benchVideoFile = null;
  const out = (id, h) => { const el = $(id); if (el) el.innerHTML = h; };
  const esc = A.esc;
  const fmtEta = ms => {
    if (ms == null) return '—';
    if (ms < 1000) return ms + ' ms';
    if (ms < 60000) return (ms / 1000).toFixed(1) + ' s';
    return Math.floor(ms / 60000) + ' ph ' + Math.round((ms % 60000) / 1000) + ' s';
  };
  const badge = st => {
    if (st === 'connected') return '<b style="color:#080">● CONNECTED</b>';
    if (st === 'checking') return '<b style="color:#a60">… CHECKING</b>';
    if (st === 'error') return '<b style="color:#c00">✗ ERROR</b>';
    return '<b style="color:#888">○ NOT CONNECTED</b>';
  };

  function refreshMemory() {
    const m = R.memoryStatus();
    out('mrMemLine', m.supported
      ? 'Bộ nhớ (' + esc(m.source) + '): <b>' + m.usedMB + ' MB</b>' + (m.totalMB != null ? ' / ' + m.totalMB + ' MB' : '')
        + (m.deviceMemoryGB ? ' · RAM thiết bị ~' + m.deviceMemoryGB + ' GB' : '')
        + (m.hardwareConcurrency ? ' · ' + m.hardwareConcurrency + ' CPU' : '')
      : 'Bộ nhớ: <b>không đo được</b> — ' + esc(m.note));
  }

  function refreshBackends() {
    const list = R.listBackends();
    out('mrBackendsOut', '<table><tr><th>Backend</th><th>Provider / Version</th><th>Trạng thái</th><th>Compute</th><th>Model</th></tr>' + list.map(b => {
      const cfg = b.config || {};
      return '<tr><td><b>' + esc(b.label) + '</b>' + (b.active ? ' ★' : '') + '<br><span class="mono" style="font-size:11px">' + esc(b.id) + '</span></td>'
        + '<td>' + esc(b.provider) + '<br>' + esc(b.version) + '</td>'
        + '<td>' + badge(b.status) + '<br><span style="font-size:11px">' + esc(b.loadState === 'loaded' ? 'model đã nạp' : b.loadState === 'loading' ? 'đang nạp…' : b.loadState === 'failed' ? 'nạp lỗi' : 'model chưa nạp') + '</span>'
        + (b.modelSizeMB != null ? '<br><span style="font-size:11px">model ~' + b.modelSizeMB + ' MB (đo thật)</span>' : '') + '</td>'
        + '<td>' + esc(cfg.delegate || 'auto') + '</td>'
        + '<td>' + esc(cfg.model || '—') + '</td></tr>';
    }).join('') + '</table>'
      + '<div class="note">Backend active: <b>' + esc((list.find(b => b.active) || {}).label || 'chưa có') + '</b> (chỉ backend CONNECTED mới được đặt active).</div>');
    const sel = $('mrSelBackend');
    if (sel) {
      const cur = sel.value || selBackend;
      sel.innerHTML = list.map(b => '<option value="' + esc(b.id) + '"' + (b.id === cur ? ' selected' : '') + '>' + esc(b.label) + (b.connected ? ' ●' : ' ○') + '</option>').join('');
      selBackend = cur;
    }
    refreshGuide();
    refreshRunButtons();
  }

  function refreshGuide() {
    const g = R.setupGuide(selBackend);
    if (!g.ok) { out('mrGuideOut', 'Không có backend "' + esc(selBackend) + '".'); return; }
    let h = '<div class="note"><b>Hướng dẫn cấu hình — ' + esc(g.label) + '</b> (' + esc(g.provider) + ' ' + esc(g.version) + ') — trạng thái: ' + badge(g.status) + '<br>'
      + esc(g.note || '') + '<br>';
    if (g.modelUrl) h += 'Model URL: <span class="mono">' + esc(g.modelUrl) + '</span><br>';
    if (g.bundleUrl) h += 'Bundle URL: <span class="mono">' + esc(g.bundleUrl) + '</span><br>';
    if (g.docsUrl) h += 'Tài liệu chính thức: <span class="mono">' + esc(g.docsUrl) + '</span><br>';
    h += 'Yêu cầu:<ul>' + g.requirements.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>'
      + 'Các bước:<ol>' + g.steps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>';
    if (g.runBlockedReason) h += '<b>⛔ Chưa chạy được:</b> ' + esc(g.runBlockedReason);
    h += '</div>';
    out('mrGuideOut', h);
    const urlInput = $('mrModelUrl');
    if (urlInput) urlInput.value = g.modelUrl || '';
    const modelSel = $('mrSelModel');
    if (modelSel && selBackend === 'mediapipe') {
      const cfg = R.getConfig(selBackend);
      if (cfg.ok) modelSel.value = cfg.config.model || 'full';
    }
  }

  function refreshRunButtons() {
    const st = R.backendStatus(selBackend);
    const canRun = !!(st.ok && st.connected && st.implemented);
    const canLoad = canRun && selBackend === 'mediapipe';
    const setDis = (id, dis) => { const el = $(id); if (el) el.disabled = dis; };
    setDis('mrLoadModel', !canLoad || (st.ok && st.loadState === 'loaded'));
    setDis('mrSetActive', !canRun);
    setDis('mrRunVideo', !(canRun && selBackend === 'mediapipe'));
    setDis('mrBenchVideo', !(canRun && selBackend === 'mediapipe'));
    const loadBtn = $('mrLoadModel');
    if (loadBtn) loadBtn.textContent = (st.ok && st.loadState === 'loaded') ? '✓ Model đã nạp' : '⬇ Nạp model';
  }

  function jobRow(j) {
    const bar = '<div style="background:#ddd;height:10px;border-radius:5px;overflow:hidden"><div style="width:' + Math.min(100, j.percent) + '%;height:10px;background:' + (j.status === 'error' ? '#c00' : j.status === 'cancelled' ? '#888' : '#280') + '"></div></div>';
    const cancelBtn = (j.status === 'queued' || j.status === 'running')
      ? ' <button class="btn sec" data-mr-cancel="' + esc(j.id) + '">✕ Hủy job</button>' : '';
    return '<div style="border:1px solid #ccc;border-radius:6px;padding:6px;margin:4px 0">'
      + '<b>' + esc(j.label) + '</b> <span class="mono">[' + esc(j.id) + ']</span> — <b>' + esc(j.status) + '</b>'
      + '<br>' + bar
      + '<span class="mono">' + j.percent + '% · ' + j.done + '/' + j.total + ' · bước: ' + esc(j.step || '') + ' · ETA: ' + fmtEta(j.etaMs) + ' · đã chạy: ' + fmtEta(j.elapsedMs) + '</span>'
      + (j.error ? '<br><span style="color:#c00">' + esc(j.error) + '</span>' : '')
      + (j.errors ? '<br><span style="color:#c60">' + j.errors + ' item lỗi</span>' : '')
      + '<br>' + cancelBtn + '</div>';
  }
  function refreshJobs() {
    const jobs = R.listJobs();
    if (!jobs.length) { out('mrJobsOut', 'Chưa có job nào. Job kiểm tra / nạp model / benchmark sẽ hiện ở đây với progress % + bước + ETA + nút hủy.'); return; }
    out('mrJobsOut', jobs.map(jobRow).join(''));
    const host = $('mrJobsOut');
    if (host) host.querySelectorAll('[data-mr-cancel]').forEach(btn => {
      btn.onclick = () => { R.cancelJob(btn.getAttribute('data-mr-cancel')); refreshJobs(); };
    });
  }
  function refreshBench() {
    const all = R.benchmarkAll();
    const rows = all.map(b => {
      if (!b.summary) return '<tr><td>' + esc(b.backendId) + '</td><td colspan="4">chưa có số đo — benchmark chỉ có số khi inference thật đã chạy (không bịa số).</td></tr>';
      const s = b.summary;
      return '<tr><td><b>' + esc(b.backendId) + '</b> (' + b.runs + ' lần đo)</td>'
        + '<td>' + s.meanMsPerFrame + ' ms/frame</td><td>' + s.medianMsPerFrame + ' ms/frame</td>'
        + '<td>' + s.p95MsPerFrame + ' ms/frame (p95)</td><td>' + s.meanFps + ' fps · ' + s.totalFrames + ' frame · ' + s.totalMs + ' ms</td></tr>';
    }).join('');
    out('mrBenchOut', '<table><tr><th>Backend</th><th>TB ms/frame</th><th>Median</th><th>p95</th><th>FPS / tổng</th></tr>' + rows + '</table>'
      + '<div class="note">Số đo đo bằng performance.now() quanh lần inference thật (MODELREGISTRY.runBenchmark / recordInference). Chưa chạy thật thì không có số.</div>');
  }

  function bind(root) {
    refreshMemory();
    refreshBackends();
    refreshJobs();
    refreshBench();

    $('mrMemRefresh').onclick = refreshMemory;
    $('mrSelBackend').onchange = e => { selBackend = e.target.value; refreshBackends(); };
    $('mrSaveUrl').onclick = () => {
      const url = $('mrModelUrl').value.trim();
      if (!url) { out('mrCfgOut', 'Chưa nhập Model URL.'); return; }
      if (!/^https?:\/\//.test(url)) { out('mrCfgOut', 'Model URL phải bắt đầu bằng http:// hoặc https:// — không nhận đường dẫn local.'); return; }
      const r = R.setConfig(selBackend, { modelUrl: url });
      out('mrCfgOut', r.ok ? 'Đã lưu Model URL cho <b>' + esc(selBackend) + '</b>. Bấm "Kiểm tra" để HEAD URL đó — lưu ý: URL tới được vẫn NOT CONNECTED nếu backend chưa có code inference.'
        : 'Lỗi lưu URL: ' + esc((r.errors || [r.error]).join('; ')));
      refreshBackends();
    };
    $('mrSaveCfg').onclick = () => {
      const patch = { model: $('mrSelModel').value, delegate: $('mrSelDelegate').value,
        batchSize: +$('mrBatch').value, maxRetries: +$('mrRetry').value, retryBackoffMs: +$('mrBackoff').value };
      const r = R.setConfig(selBackend, patch);
      out('mrCfgOut', r.ok ? 'Đã lưu cấu hình cho <b>' + esc(selBackend) + '</b>.' + (selBackend === 'mediapipe' ? ' Delegate hiệu lực: ' + esc(R.resolveDelegate(selBackend).effective) + ' (auto = thử GPU, lỗi rớt CPU).' : '')
        : 'Lỗi cấu hình: ' + esc((r.errors || [r.error]).join('; ')));
      refreshBackends();
    };
    $('mrCheckOne').onclick = async () => {
      out('mrCfgOut', 'Đang kiểm tra <b>' + esc(selBackend) + '</b>…');
      const r = await R.checkBackend(selBackend);
      out('mrCfgOut', r.ok
        ? (r.connected ? '✓ <b>' + esc(selBackend) + '</b> CONNECTED — ' + esc(r.reason || '') : '○ <b>' + esc(selBackend) + '</b> NOT CONNECTED — ' + esc(r.reason || ''))
        : 'Lỗi kiểm tra: ' + esc(r.error || 'không rõ'));
      refreshBackends();
    };
    $('mrLoadModel').onclick = async () => {
      out('mrCfgOut', 'Đang nạp model <b>' + esc(selBackend) + '</b>… (tải từ CDN, có thể mất vài chục giây lần đầu)');
      const r = await R.loadModel(selBackend, m => out('mrCfgOut', esc(m)));
      out('mrCfgOut', r.ok ? '✓ Model đã nạp (' + esc(selBackend) + ', delegate ' + esc(r.delegateUsed || '?') + '). ' + esc(r.fallbackNote || '')
        : '✗ Nạp model lỗi: ' + esc(r.error || 'không rõ'));
      refreshBackends();
    };
    $('mrSetActive').onclick = () => {
      const r = R.setActive(selBackend);
      out('mrCfgOut', r.ok ? '★ Backend active: <b>' + esc(selBackend) + '</b>.' : 'Không đặt active được: ' + esc(r.error || 'không rõ'));
      refreshBackends();
    };
    /* Kiểm tra tất cả qua queue: mỗi backend là 1 item, có progress + cancel. */
    $('mrCheckAll').onclick = async () => {
      const ids = R.listBackends().map(b => b.id);
      const enq = R.enqueue({ backendId: 'mediapipe', label: 'Kiểm tra tất cả backend (' + ids.length + ')',
        items: ids,
        infer: async (id) => { const r = await R.checkBackend(id); return { id, status: r.status, connected: !!r.connected }; },
        onProgress: () => refreshJobs() });
      if (!enq.ok) { out('mrCfgOut', 'Không enqueue được: ' + esc(enq.error)); return; }
      out('mrCfgOut', 'Đã đưa job kiểm tra tất cả vào queue — xem tiến độ ở mục 4 (có nút hủy).');
      await enq.promise;
      refreshBackends(); refreshJobs();
      out('mrCfgOut', 'Kiểm tra tất cả xong — xem bảng backend ở mục 1.');
    };

    $('mrVideoFile').addEventListener('change', e => {
      const f = e.target.files[0]; if (!f) return;
      benchVideoFile = f;
      out('mrRunOut', 'Đã chọn video <b>' + esc(f.name) + '</b> (' + (f.size / 1048576).toFixed(1) + ' MB) — chỉ đọc để suy luận, không ghi đè file gốc.');
    });
    const getVideoEl = () => {
      const vid = $('vmVideoPreview');
      if (vid && vid.src) return vid;
      return null;
    };
    /* Chạy inference thật qua VIDEOMOCAP.videoToMotion (135) + MOCAP.loadMP (06),
       đo thời gian thật và ghi benchmark. Nút đã disabled khi chưa CONNECTED. */
    $('mrRunVideo').onclick = async () => {
      const X = A.VIDEOMOCAP;
      if (!X || typeof X.videoToMotion !== 'function') { out('mrRunOut', 'Thiếu VIDEOMOCAP.videoToMotion (135 chưa nạp) — không chạy được inference.'); return; }
      const vid = getVideoEl();
      if (!vid) { out('mrRunOut', 'Chưa có video — chọn file video ở trên, hoặc nạp video ở tab Video Mocap rồi quay lại.'); return; }
      out('mrRunOut', 'Đang chạy MediaPipe trên video… (tua từng frame, có thể mất vài phút với video dài)');
      const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      try {
        const take = await X.videoToMotion(vid, { fps: 30, model: (R.getConfig('mediapipe').config || {}).model || 'full' },
          (k, n) => { if (k % 10 === 0) out('mrRunOut', 'Đang trích frame ' + k + '/' + n + '…'); },
          m => out('mrRunOut', esc(m)), null);
        const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        R.recordInference('mediapipe', { ms: t1 - t0, frames: take.n, label: 'videoToMotion' });
        const d = X.detectFromTake(take, {});
        out('mrRunOut', 'Xong: take ' + take.n + 'f @ ' + take.fps + 'fps · thấy người ' + (d.detectionRate * 100).toFixed(0) + '% · thời gian thật ' + ((t1 - t0) / 1000).toFixed(1) + ' s (' + ((t1 - t0) / take.n).toFixed(1) + ' ms/frame) — đã ghi benchmark ở mục 5. Chạy pipeline ở tab Video Mocap mục 4.');
        refreshBench();
      } catch (e) { out('mrRunOut', 'Lỗi Video → Motion: ' + esc(e.message)); }
    };
    $('mrBenchVideo').onclick = async () => {
      const X = A.VIDEOMOCAP;
      if (!X || typeof X.videoToMotion !== 'function') { out('mrRunOut', 'Thiếu VIDEOMOCAP.videoToMotion (135 chưa nạp) — không benchmark được.'); return; }
      const vid = getVideoEl();
      if (!vid) { out('mrRunOut', 'Chưa có video — chọn file video ở trên, hoặc nạp video ở tab Video Mocap rồi quay lại.'); return; }
      out('mrRunOut', 'Đang benchmark MediaPipe trên video (đo thời gian thật từng lần chạy)…');
      const enq = R.enqueue({ backendId: 'mediapipe', label: 'Benchmark MediaPipe trên video',
        total: 1,
        run: async (job, signal, report) => {
          report(0, 'đang chạy inference trên video…');
          const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
          const take = await X.videoToMotion(vid, { fps: 30, model: (R.getConfig('mediapipe').config || {}).model || 'full' },
            (k, n) => report(0, 'đang trích frame ' + k + '/' + n),
            () => {}, signal);
          const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
          R.recordInference('mediapipe', { ms: t1 - t0, frames: take.n, label: 'benchmark-video' });
          report(1, 'xong: ' + take.n + ' frame trong ' + ((t1 - t0) / 1000).toFixed(1) + ' s');
          return { frames: take.n, ms: t1 - t0 };
        },
        onProgress: () => { refreshJobs(); refreshBench(); } });
      if (!enq.ok) { out('mrRunOut', 'Không enqueue được benchmark: ' + esc(enq.error)); return; }
      const done = await enq.promise;
      out('mrRunOut', done.job.status === 'done'
        ? 'Benchmark xong: ' + done.results.frames + ' frame trong ' + (done.results.ms / 1000).toFixed(1) + ' s (' + (done.results.ms / done.results.frames).toFixed(1) + ' ms/frame) — xem mục 5.'
        : 'Benchmark kết thúc với trạng thái ' + done.job.status + (done.job.error ? ': ' + done.job.error : ''));
      refreshJobs(); refreshBench();
    };

    $('mrCancelAll').onclick = () => { const r = R.cancelAll(); out('mrJobsOut', 'Đã hủy ' + r.cancelled + ' job.'); refreshJobs(); };
    $('mrClearJobs').onclick = () => { const r = R.clearFinished(); refreshJobs(); out('mrJobsOut', $('mrJobsOut').innerHTML + '<div class="note">Đã xóa ' + r.cleared + ' job đã xong.</div>'); };
    $('mrRefreshJobs').onclick = refreshJobs;
    $('mrBenchRefresh').onclick = refreshBench;
    $('mrSelf').onclick = () => {
      try {
        const r = R.selfCheck();
        out('mrSelfOut', r.checks.map(c => c.st + ' · ' + c.name + ' — ' + c.value).join('\n') + '\nTỔNG: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
      } catch (e) { out('mrSelfOut', 'Lỗi selfCheck: ' + e.message); }
    };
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
  A.MODELREGISTRYUI = api;
  mount(null); // tự gắn tab mặc định như các tab khác (136_ui_videomocap.js)
})();
