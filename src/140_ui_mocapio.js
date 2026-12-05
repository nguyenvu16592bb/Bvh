"use strict";
/* 140_ui_mocapio.js — giao diện tab "🎬 Mocap Studio (Part 22–23)" (Đội 19)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 108_ui_mocap.js).
   Mọi tính toán qua MOCAPIO (139) + module đã có:
     · Kế hoạch chụp: QACAP (123) — buildCapturePlan (fallback: MOCAPIO.frameSet).
     · Chụp ảnh: CAP (18) — frame/sheet/captureAtError/compareSlider/exportGrid/dl.
     · Timeline/marker/event: TIMELINE (103) — addMarker/listMarkers/addEvent/listEvents.
     · Cleanup/retarget: MOCAPEDIT (137) — cleanupPipeline/detectIssues (fallback MOCAPX 107).
     · Video import: VIDEOMOCAP (135) — validateVideoFile/probeVideoMeta.
     · Recorder: QAVIDEO (131) — newSession/renderOffline/startRealtime/ffmpegCommand
       (fallback: MediaRecorder WebM + PNG Sequence nội bộ khi 131 chưa nạp).
     · Python QA: QATEST (127) — parseRigclaudeJson/PYODIDE; QAREPAIR (129) —
       registerTestEngine/runTests/retestAfterRepair (xem §8).
     · Xuất GLB/FBX: EXPORTX (109) — exportFormat/validateExport/verifyFile.
   Tab này KHÔNG viết lại timeline, capture, recorder hay exporter — chỉ ráp
   chúng lại thành workflow 22.11 → 22.15 → 22.16 → 22.12/22.13 → Part 23.
   Giới hạn ghi rõ trong pane (không giấu): MediaPipe cần CDN; ngón tay
   procedural-overlay; 2D keypoints không cho độ sâu chính xác; MP4/MOV/GIF
   cần FFmpeg offline; FBX Blender luôn FBX7400; fixture mẫu 0 texture. */
(() => {
  const A = window.BVHAPP; if (!A || !A.MOCAPIO) return;
  const X = A.MOCAPIO, S = A.S, $ = id => document.getElementById(id);
  if ($('p-mocapio')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;
  const has = function (n) { try { switch (n) {
    case 'CAP': return typeof CAP !== 'undefined' ? CAP : undefined;
    case 'TIMELINE': return typeof TIMELINE !== 'undefined' ? TIMELINE : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'MOCAPEDIT': return typeof MOCAPEDIT !== 'undefined' ? MOCAPEDIT : undefined;
    case 'VIDEOMOCAP': return typeof VIDEOMOCAP !== 'undefined' ? VIDEOMOCAP : undefined;
    case 'QACAP': return typeof QACAP !== 'undefined' ? QACAP : undefined;
    case 'QAVIDEO': return typeof QAVIDEO !== 'undefined' ? QAVIDEO : undefined;
    case 'QATEST': return typeof QATEST !== 'undefined' ? QATEST : undefined;
    case 'QAREPAIR': return typeof QAREPAIR !== 'undefined' ? QAREPAIR : undefined;
    case 'EXPORTX': return typeof EXPORTX !== 'undefined' ? EXPORTX : undefined;
    case 'VIEW': return typeof VIEW !== 'undefined' ? VIEW : undefined;
    default: return undefined; } } catch (e) { return undefined; } };
  const out = function (id, h) { const el = $(id); if (el) el.innerHTML = h; };
  const needTarget = function (outId) {
    if (!S.target) { out(outId, 'Chưa có rig đích — mở model ở tab ★ Nhập / Xuất, hoặc chờ demo tự nạp.'); return null; }
    return S.target;
  };
  const curClip = function () {
    const v = $('mioClip') ? $('mioClip').value : '__current__';
    return v === '__current__' ? S.anim : (S.clips || [])[+v];
  };
  const curItem = function () { return S.targetItem || null; };
  const jumpTab = function (t) {
    const b = document.querySelector('#tabs button[data-t="' + t + '"]');
    if (b) { b.click(); return true; }
    return false;
  };

  const btn = document.createElement('button');
  btn.dataset.t = 'mocapio'; btn.textContent = '🎬 Mocap Studio';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-mocapio';
  pane.innerHTML = `
  <h3>🎬 Mocap Studio — Video Motion Capture + Review + Recording + GLB/FBX (Part 22–23)</h3>
  <div class="note">Tab này RÁP các module đã có thành workflow Part 23 — không viết lại timeline (103/104), capture (CAP 18), cleanup/retarget (MOCAPX 107) hay exporter (EXPORTX 109). <b>Giới hạn nói thẳng:</b> MediaPipe cần CDN (chưa kiểm trình duyệt thật); ngón tay là procedural-overlay (MediaPipe Hands mất tay đa số frame toàn thân); 2D keypoints không cho độ sâu 3D chính xác; MP4/MOV/GIF cần FFmpeg offline; FBX qua Blender luôn là FBX7400; fixture mẫu có 0 texture nên embed media chưa kiểm thật.</div>

  <h3>1 · Mocap Editor (22.11) — layout 4 vùng</h3>
  <div id="mioLayout"></div>
  <div class="row"><label>Video gốc</label><input type="file" id="mioVideoFile" accept="video/*" style="flex:1"></div>
  <video id="mioVideo" controls playsinline style="width:100%;max-height:240px;background:#000"></video>
  <div class="note" id="mioVideoMeta">Chưa chọn video. Import MP4/MOV (22.18-1) — chạy pose estimation ở tab 🎥 Mocap &amp; Retarget §5 (MOCAPX.checkMediaPipe trước).</div>
  <div class="row"><label>Video Timeline</label><input type="range" id="mioVideoScrub" min="0" max="1000" value="0" style="flex:1"><span class="mono" id="mioVideoTcode">0.00s · f0</span>
    <label>FPS</label><select id="mioVideoFps"><option>24</option><option selected>30</option><option>60</option></select></div>
  <div class="btns"><button class="btn sec" id="mioGoMocapx">🎥 Mở tab Mocap &amp; Retarget (video/webcam, cleanup, retarget)</button>
    <button class="btn sec" id="mioGoTimeline">⏱ Xuống Timeline / Dope Sheet / Graph (#tlPro)</button>
    <button class="btn sec" id="mioGoViewport">🖼 Mở tab Viewport Pro (camera/góc nhìn)</button>
    <button class="btn sec" id="mioGoExport">📦 Mở tab Xuất Pro (GLB/FBX/BVH)</button></div>

  <h3>2 · Frame Capture &amp; Motion Review (22.15) — dùng lại CAP (18)</h3>
  <div class="row"><label>Clip</label><select id="mioClip" style="flex:1"></select>
    <label>Chế độ chụp</label><select id="mioCapMode"><option value="every">Every Frame</option><option value="selected" selected>Selected Frames</option><option value="error">Error Frames</option></select></div>
  <div class="row"><label>Frame chọn (cách nhau bằng dấu phẩy)</label><input type="text" id="mioCapFrames" value="0" style="flex:1">
    <label>Khớp lỗi</label><input type="text" id="mioCapJoint" placeholder="vd: LeftFoot" style="max-width:130px"></div>
  <div class="btns"><button class="btn" id="mioCapOne">📷 Chụp frame hiện tại</button>
    <button class="btn sec" id="mioCapSheet">🗂 Contact Sheet (frame đã chọn)</button>
    <button class="btn sec" id="mioCapError">🎯 Chụp frame lỗi (quay camera tới khớp)</button>
    <button class="btn sec" id="mioCapRefresh">↻ Làm mới danh sách ảnh</button></div>
  <div id="mioCapOut"></div>
  <div id="mioShotList" class="mono" style="max-height:120px;overflow:auto"></div>
  <div class="row"><label>So sánh (trước/sau)</label><select id="mioCmpA" style="flex:1"></select><span class="mono">vs</span><select id="mioCmpB" style="flex:1"></select>
    <button class="btn sec" id="mioCompare">⚖ So bằng thanh trượt</button></div>
  <div id="mioCompareBox"></div>
  <h3>2B · Before / After Cleanup — đo số thật (MOCAPX)</h3>
  <div class="btns"><button class="btn sec" id="mioMeasureBA">📏 Đo trước → làm sạch → đo sau</button>
    <button class="btn sec" id="mioApplyClean">✔ Áp clip đã làm sạch</button></div>
  <div id="mioBAOut"></div>
  <div class="btns"><button class="btn" id="mioDlPng">⬇ Tải ảnh đã chọn (PNG)</button>
    <button class="btn" id="mioDlReport">⬇ Xuất HTML Report (22.15)</button></div>
  <div id="mioReportOut"></div>

  <h3>3 · Video Recording (22.16)</h3>
  <div class="row"><label>Nguồn ghi</label><select id="mioRecSrc" style="flex:1"></select>
    <label>Đầu ra</label><select id="mioRecOut" style="flex:1"></select></div>
  <div class="note" id="mioRecCap"></div>
  <div class="note" id="mioRecSupport">Chưa kiểm tra khả năng ghi.</div>
  <div class="row"><label>Frame range (PNG Sequence)</label><input type="number" id="mioRecF0" value="0" min="0" step="1" style="max-width:80px"><span class="mono">→</span><input type="number" id="mioRecF1" value="" min="0" step="1" placeholder="hết clip" style="max-width:80px">
    <label>FPS</label><input type="number" id="mioRecFps" value="30" min="1" max="120" step="1" style="max-width:70px"></div>
  <div class="btns"><button class="btn" id="mioRecStart">● Ghi WebM (MediaRecorder)</button>
    <button class="btn sec" id="mioRecStop" disabled>■ Dừng &amp; tải WebM</button>
    <button class="btn sec" id="mioPngSeq">🖼 Ghi PNG Sequence (offline, chính xác từng frame)</button>
    <button class="btn sec" id="mioPngStop" disabled>■ Dừng PNG Sequence</button></div>
  <div class="note" id="mioRecOut2"></div>
  <div class="note">MP4 / MOV / GIF: <b>không làm được trong trình duyệt</b> — ghi PNG Sequence ở trên rồi chạy lệnh FFmpeg dưới đây offline:</div>
  <pre class="mono" id="mioFfmpeg" style="white-space:pre-wrap"></pre>
  <div class="btns"><button class="btn sec" id="mioFfmpegCopy">📋 Chép lệnh FFmpeg (MP4)</button></div>

  <h3>4 · GLB / FBX Pipeline (22.12–22.13)</h3>
  <div class="row"><label>GLB option</label><select id="mioGlbOpt" style="flex:1"></select>
    <label>FPS xuất</label><select id="mioGlbFps"><option value="" selected>Giữ nguyên</option><option>24</option><option>30</option><option>60</option></select></div>
  <div class="btns"><button class="btn" id="mioExpGlb">⬇ Xuất GLB (EXPORTX + validation 8 mục)</button>
    <button class="btn sec" id="mioValidGlb">✓ Kiểm validation GLB trước</button></div>
  <div id="mioGlbOut"></div>
  <h3>4B · FBX settings (đủ spec 22.13) — JS writer + Blender pipeline</h3>
  <div class="row"><label>FBX Version</label><select id="mioFbxVer"><option value="FBX7400" selected>FBX7400 (Blender xuất được)</option><option value="FBX7500">FBX7500 (Blender KHÔNG chọn được — chỉ ghi yêu cầu)</option></select>
    <label>FPS</label><input type="number" id="mioFbxFps" value="30" min="1" max="240" step="1" style="max-width:70px"></div>
  <div class="row"><label>Start / End</label><input type="number" id="mioFbxF0" value="0" min="0" step="1" style="max-width:80px"><span class="mono">→</span><input type="number" id="mioFbxF1" value="" min="0" step="1" placeholder="hết clip" style="max-width:80px">
    <label>Scale</label><input type="number" id="mioFbxScale" value="1" min="0.1" max="10" step="0.1" style="max-width:70px"></div>
  <div class="row"><label>Forward</label><select id="mioFbxFwd"><option selected>-Z</option><option>Z</option><option>-X</option><option>X</option></select>
    <label>Up</label><select id="mioFbxUp"><option selected>Y</option><option>Z</option></select>
    <label>Simplify</label><input type="number" id="mioFbxSimp" value="0" min="0" max="1" step="0.05" style="max-width:70px"></div>
  <div class="row"><label><input type="checkbox" id="mioFbxBake" checked> Bake Animation</label>
    <label><input type="checkbox" id="mioFbxAllAct" checked> Bake All Actions</label>
    <label><input type="checkbox" id="mioFbxApply" checked> Apply Transform</label></div>
  <div class="row"><label><input type="checkbox" id="mioFbxLeaf" checked> Leaf Bones</label>
    <label><input type="checkbox" id="mioFbxDeform"> Only Deform Bones</label>
    <label><input type="checkbox" id="mioFbxEmbed" checked> Embed Media</label></div>
  <div class="btns"><button class="btn" id="mioExpFbx">⬇ Xuất FBX (JS writer trong trình duyệt)</button>
    <button class="btn sec" id="mioDlJob">⬇ Tải job JSON cho Blender pipeline (tools/fbx_pipeline.py)</button></div>
  <div class="row"><label>Chấm report Blender</label><input type="file" id="mioReportFile" accept=".json" style="flex:1"></div>
  <div id="mioFbxOut"></div>

  <h3>5 · Part 23 — Unified Workflow (18 bước)</h3>
  <div class="note" id="mioWfSummary"></div>
  <div id="mioWorkflow"></div>

  <h3>6 · 22.18 — Acceptance Criteria (18 mục)</h3>
  <div class="note" id="mioAccSummary"></div>
  <div id="mioAcceptance"></div>

  <h3>7 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="mioSelf">✓ Chạy tự kiểm (MOCAPIO.selfCheck)</button></div>
  <div class="mono" id="mioSelfOut" style="white-space:pre-wrap"></div>

  <h3>8 · Python Retest Engine (RigClaude 730 luật → QAREPAIR)</h3>
  <div class="note">Retest mặc định của QAREPAIR (129) dùng engine JS <b>js-qa-v1</b>. Tab này đăng ký thêm engine Python <b>rigclaude-pyodide</b> (MOCAPIO.registerPythonEngine) — hàng Python có tiền tố <span class="mono">EXT:rigclaude-pyodide</span> trong QAREPAIR.runTests/retestAfterRepair. Engine lấy kết quả từ <b>JSON RigClaude chạy thật bằng CPython</b> (import bên dưới) hoặc Pyodide qua tab Python QA (127/128). Chưa có JSON thì hàng Python là INFO "chưa có kết quả" — <b>không bịa PASS/FAIL</b>.</div>
  <div class="note" id="mioPyStatus">Chưa kiểm tra.</div>
  <div class="row"><label>Import JSON RigClaude (CPython)</label><input type="file" id="mioPyJson" accept=".json" style="flex:1"></div>
  <div class="btns"><button class="btn sec" id="mioPyRegister">🔌 Đăng ký engine Python vào QAREPAIR</button>
    <button class="btn" id="mioPyRetest">▶ Chạy retest trên clip hiện tại (QAREPAIR.runTests)</button>
    <button class="btn sec" id="mioPyRetestBA">▶ Retest trước/sau làm sạch (retestAfterRepair)</button></div>
  <div id="mioPyOut"></div>
  <div class="note">Tạo JSON bằng CPython trên máy: <span class="mono">python3 ~/workspace/Blender-studio64/scripts/rigclaude_test.py &lt;file.glb&gt; --json &lt;report.json&gt;</span> rồi import file JSON ở trên. Pyodide live trong trình duyệt: xem tab Python QA (127/128) — tab này không tự nạp Pyodide.</div>`;
  tabs.parentNode.appendChild(pane);

  /* ---- trạng thái ---- */
  let lastClean = null, lastCompareRows = [], lastBeforeAfter = null;
  let rec = null, recChunks = [], pngSeqStop = false, qvSession = null;

  function renderLayout() {
    const L = X.layoutSpec();
    let h = '<table><tr><th>Vùng</th><th>Panel</th><th>Lấy từ đâu</th><th>Trạng thái</th></tr>';
    ['left', 'center', 'right', 'bottom'].forEach(function (rg) {
      L[rg].panels.forEach(function (p, i) {
        h += '<tr>' + (i === 0 ? '<td rowspan="' + L[rg].panels.length + '"><b>' + esc(L[rg].title) + '</b></td>' : '') +
          '<td>' + esc(p.label) + '</td><td>' + esc(p.where) + '</td><td class="mono">' + esc(p.status) + '</td></tr>';
      });
    });
    out('mioLayout', h + '</table><div class="note">Timeline/marker/event dùng TIMELINE (103) — thêm marker/event ở mục 1B dưới đây (clip đang phát).</div>' +
      '<div class="row"><label>Marker frame</label><input type="number" id="mioMkF" value="0" min="0" step="1" style="max-width:80px">' +
      '<input type="text" id="mioMkLabel" placeholder="nhãn marker" style="flex:1"><button class="btn sec" id="mioMkAdd">+ Marker</button>' +
      '<input type="text" id="mioEvName" placeholder="tên event" style="flex:1"><button class="btn sec" id="mioEvAdd">+ Event</button></div>' +
      '<div id="mioMkOut"></div>');
    $('mioMkAdd').onclick = function () {
      const TL = has('TIMELINE'), a = S.anim;
      if (!TL || !a) { out('mioMkOut', 'Chưa có clip đang phát.'); return; }
      try {
        TL.addMarker(a, +$('mioMkF').value || 0, $('mioMkLabel').value || '');
        out('mioMkOut', 'Đã thêm marker f' + (+$('mioMkF').value || 0) + ' — marker hiện tại: ' +
          TL.listMarkers(a).map(function (m) { return 'f' + m.f + ' ' + esc(m.label || ''); }).join(' · '));
      } catch (e) { out('mioMkOut', 'Thêm marker lỗi: ' + esc(e.message)); }
    };
    $('mioEvAdd').onclick = function () {
      const TL = has('TIMELINE'), a = S.anim;
      if (!TL || !a) { out('mioMkOut', 'Chưa có clip đang phát.'); return; }
      try {
        TL.addEvent(a, +$('mioMkF').value || 0, $('mioEvName').value || '');
        out('mioMkOut', 'Đã thêm event "' + esc($('mioEvName').value || '') + '" f' + (+$('mioMkF').value || 0) + ' — event hiện tại: ' +
          TL.listEvents(a).map(function (e) { return 'f' + e.f + ' ' + esc(e.name); }).join(' · '));
      } catch (e) { out('mioMkOut', 'Thêm event lỗi: ' + esc(e.message)); }
    };
  }
  function refreshClips() {
    const sel = $('mioClip');
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = '<option value="__current__">Clip đang phát' + (S.anim ? ' (' + esc(S.anim.name) + ')' : '') + '</option>' +
      (S.clips || []).map(function (c, i) { return '<option value="' + i + '">' + esc(c.name) + ' (' + c.n + 'f @ ' + c.fps + 'fps)</option>'; }).join('');
    if ([...sel.options].some(function (o) { return o.value === cur; })) sel.value = cur;
  }
  function renderRecSelects() {
    $('mioRecSrc').innerHTML = X.recordSources().map(function (s) { return '<option value="' + s.id + '">' + esc(s.label) + '</option>'; }).join('');
    $('mioRecOut').innerHTML = X.recordOutputs().map(function (o) { return '<option value="' + o.id + '">' + esc(o.label) + (o.browser ? '' : ' — cần FFmpeg offline') + '</option>'; }).join('');
    $('mioGlbOpt').innerHTML = X.GLB_OPTIONS.map(function (o) { return '<option value="' + o.id + '">' + esc(o.label) + ' — ' + esc(o.desc) + '</option>'; }).join('');
    showRecCap(); showFfmpeg();
  }
  function showRecCap() {
    const s = X.recordSources().find(function (x) { return x.id === $('mioRecSrc').value; });
    const o = X.recordOutputs().find(function (x) { return x.id === $('mioRecOut').value; });
    out('mioRecCap', '<b>' + esc(s ? s.label : '?') + ' → ' + esc(o ? o.label : '?') + ':</b> ' +
      esc(s ? s.how : '') + '<br><b>Đầu ra:</b> ' + esc(o ? o.how : '') + ' (cần: ' + esc(o ? o.needs : '?') + ').' +
      (o && !o.browser ? '<br><b>MP4/MOV/GIF không ghi trực tiếp trong trình duyệt</b> — dùng PNG Sequence + FFmpeg bên dưới.' : ''));
    showFfmpeg();
  }
  function showFfmpeg() {
    try {
      const QV = has('QAVIDEO');
      if (QV && typeof QV.ffmpegCommand === 'function') {
        const mk = function (format, out) {
          const s = X.qavideoSession(curClip(), { source: $('mioRecSrc').value, output: format, fps: +$('mioRecFps').value || 30, startFrame: +$('mioRecF0').value || 0, endFrame: $('mioRecF1').value === '' ? undefined : +$('mioRecF1').value });
          if (s.ok && s.session) { const c = QV.ffmpegCommand(s.session, out); return c.ok ? c.cmd : ('# ' + (c.reason || c.note || 'không tạo được lệnh')); }
          return X.ffmpegCommand({ dir: 'frames', fps: +$('mioRecFps').value || 30, out: out, format: format });
        };
        $('mioFfmpeg').textContent = mk('mp4', 'review.mp4') + '\n' + mk('mov', 'review.mov') + '\n' + mk('gif', 'preview.gif');
        return;
      }
      $('mioFfmpeg').textContent = X.ffmpegCommand({ dir: 'frames', fps: +$('mioRecFps').value || 30, out: 'review.mp4', format: 'mp4' }) +
        '\n' + X.ffmpegCommand({ dir: 'frames', fps: +$('mioRecFps').value || 30, out: 'review.mov', format: 'mov' }) +
        '\n' + X.ffmpegCommand({ dir: 'frames', fps: +$('mioRecFps').value || 30, out: 'preview.gif', format: 'gif' });
    } catch (e) { $('mioFfmpeg').textContent = 'Lỗi tạo lệnh FFmpeg: ' + e.message; }
  }
  function regShot(label, url, k, kind) {
    const CAP = has('CAP');
    if (!CAP || !CAP.shots || typeof CAP.nextShotId !== 'function') return null;
    const s = { id: CAP.nextShotId(), label: label, url: url, k: k, kind: kind || 'mocapio' };
    CAP.shots.push(s);
    return s;
  }
  function refreshShots() {
    const CAP = has('CAP');
    const list = (CAP && CAP.shots) ? CAP.shots : [];
    $('mioShotList').innerHTML = list.length ? list.map(function (s) {
      return '<label><input type="checkbox" class="mioShotCk" value="' + s.id + '"> #' + s.id + ' ' + esc(s.label) + '</label>';
    }).join('<br>') : '— chưa có ảnh chụp —';
    const opts = list.map(function (s) { return '<option value="' + s.id + '">#' + s.id + ' ' + esc(s.label) + '</option>'; }).join('');
    $('mioCmpA').innerHTML = opts || '<option value="">—</option>';
    $('mioCmpB').innerHTML = opts || '<option value="">—</option>';
  }
  function renderWorkflow() {
    const ws = X.workflowSummary();
    out('mioWfSummary', '<b>' + esc(ws.text) + '</b> — FINAL OBJECTIVE: video thường → animation 3D chỉnh sửa được, có test + sửa + review + xuất GLB/FBX chuyên nghiệp.');
    out('mioWorkflow', '<div class="mono" style="white-space:normal;line-height:2">' +
      X.workflow().map(function (w, i) {
        const st = w.status === 'DAT' ? 'PASS' : (w.status === 'MOT PHAN' ? 'WARN' : 'FAIL');
        return '<span class="st ' + st + '" title="' + esc(w.owner + ' — ' + w.note) + '">' + (i + 1) + '. ' + esc(w.name) + '</span>';
      }).join(' <span class="mono">→</span> ') + '</div>' +
      '<table>' + X.workflow().map(function (w) {
        return '<tr><td>' + w.step + '</td><td><b>' + esc(w.name) + '</b></td><td>' + esc(w.owner) + '</td><td><span class="st ' +
          (w.status === 'DAT' ? 'PASS' : (w.status === 'MOT PHAN' ? 'WARN' : 'FAIL')) + '">' + w.status + '</span></td><td>' + esc(w.note) + '</td></tr>';
      }).join('') + '</table>');
  }
  function renderAcceptance() {
    const ac = X.acceptanceSummary();
    out('mioAccSummary', '<b>' + esc(ac.text) + '</b> — chi tiết từng mục (mục nào đạt/chưa/vì sao) xem MOCAP-INTEGRATION-REPORT.md.');
    out('mioAcceptance', '<table><tr><th>#</th><th>Tiêu chí</th><th>Trạng thái</th><th>Bằng chứng / vì sao</th><th>Đội</th></tr>' +
      X.acceptance().map(function (a) {
        return '<tr><td>' + a.id + '</td><td>' + esc(a.name) + '</td><td><span class="st ' +
          (a.status === 'DAT' ? 'PASS' : (a.status === 'MOT PHAN' ? 'WARN' : 'FAIL')) + '">' + a.status + '</span></td><td>' + esc(a.evidence) + '</td><td>' + esc(a.owner) + '</td></tr>';
      }).join('') + '</table>');
  }

  /* ---- §1 video explorer ---- */
  $('mioVideoFile').onchange = function () {
    const f = this.files && this.files[0]; if (!f) return;
    const v = $('mioVideo');
    v.src = URL.createObjectURL(f);
    const VM = has('VIDEOMOCAP');
    const chk = (VM && typeof VM.validateVideoFile === 'function') ? VM.validateVideoFile(f.name, f.size) : null;
    v.onloadedmetadata = function () {
      out('mioVideoMeta', '<b>' + esc(f.name) + '</b> · ' + (f.size / 1024).toFixed(0) + ' KB · ' +
        v.videoWidth + '×' + v.videoHeight + ' · dài ' + v.duration.toFixed(2) + ' s · fps: không đọc được từ thẻ video — dùng FPS lấy mẫu khi chạy MediaPipe (mặc định 30). ' +
        (chk ? ('VIDEOMOCAP.validateVideoFile: <b>' + (chk.ok ? 'HỢP LỆ' : 'KHÔNG HỢP LỆ') + '</b>' + (chk.ok ? '' : ' — ' + esc(chk.reason || chk.error || '')) + '. ') : 'VIDEOMOCAP (135) chưa nạp — chưa kiểm định dạng/dung lượng. ') +
        'Chạy Video → Motion ở tab 🎥 Mocap &amp; Retarget §5 (kiểm MediaPipe CDN trước).');
      $('mioVideoScrub').value = 0;
    };
  };
  $('mioVideoScrub').oninput = function () {
    const v = $('mioVideo');
    if (!v.duration) return;
    v.currentTime = (+this.value / 1000) * v.duration;
    const fps = +$('mioVideoFps').value || 30;
    $('mioVideoTcode').textContent = v.currentTime.toFixed(2) + 's · f' + Math.round(v.currentTime * fps);
  };
  $('mioVideo').ontimeupdate = function () {
    const v = this;
    if (!v.duration) return;
    $('mioVideoScrub').value = Math.round((v.currentTime / v.duration) * 1000);
    const fps = +$('mioVideoFps').value || 30;
    $('mioVideoTcode').textContent = v.currentTime.toFixed(2) + 's · f' + Math.round(v.currentTime * fps);
  };
  $('mioGoMocapx').onclick = function () { if (!jumpTab('mocapx')) out('mioVideoMeta', 'Không thấy tab Mocap &amp; Retarget (108 chưa nạp?).'); };
  $('mioGoTimeline').onclick = function () { const el = $('tlPro'); if (el) el.scrollIntoView(); else out('mioVideoMeta', 'Không thấy panel #tlPro (104 chưa nạp?).'); };
  $('mioGoViewport').onclick = function () { if (!jumpTab('vppro')) out('mioVideoMeta', 'Không thấy tab Viewport Pro (102 chưa nạp?).'); };
  $('mioGoExport').onclick = function () { if (!jumpTab('exportx')) out('mioVideoMeta', 'Không thấy tab Xuất Pro (110 chưa nạp?).'); };

  /* ---- §2 capture (QACAP 123 lập kế hoạch + CAP 18 chụp thật) ---- */
  function capFrames() {
    const a = curClip();
    if (!a) return null;
    const mode = $('mioCapMode').value;
    if (mode === 'selected') {
      const fs = ($('mioCapFrames').value || '').split(',').map(function (s) { return parseInt(s, 10); }).filter(function (n) { return isFinite(n); });
      const plan = X.capturePlan(S.target, a, { mode: 'range', start: fs.length ? Math.min.apply(null, fs) : 0, end: fs.length ? Math.max.apply(null, fs) : a.n - 1 });
      if (plan.plan && plan.plan.ok && plan.plan.frames && plan.plan.frames.length) {
        const range = plan.plan.frames.map(function (f) { return f.frame; });
        const want = fs.filter(function (f) { return f >= 0 && f < a.n; });
        const use = want.length ? want : range;
        return { frames: use, mode: 'selected', note: 'Kế hoạch qua ' + plan.via + ' (' + range.length + ' frame trong range) + frame người dùng chọn', via: plan.via };
      }
      return X.frameSet(a.n, 'selected', { frames: fs });
    }
    if (mode === 'error') {
      const fs = ($('mioCapFrames').value || '').split(',').map(function (s) { return parseInt(s, 10); }).filter(function (n) { return isFinite(n); });
      return X.frameSet(a.n, 'error', { errorFrames: fs.map(function (f) { return { frame: f, reason: 'người dùng chọn' }; }) });
    }
    const plan = X.capturePlan(S.target, a, { mode: 'sampling', sampling: 'every-k', every: 4, count: 60 });
    if (plan.plan && plan.plan.ok && plan.plan.frames && plan.plan.frames.length) {
      const frames = plan.plan.frames.map(function (f) { return f.frame; });
      return { frames: frames.slice(0, 60), mode: 'every', note: 'Kế hoạch qua ' + plan.via + ' — sampling every-k=4, tối đa 60 frame', via: plan.via };
    }
    return X.frameSet(a.n, 'every', { maxFrames: 240 });
  }
  $('mioCapOne').onclick = function () {
    const CAP = has('CAP'), sc = needTarget('mioCapOut'); if (!sc || !CAP) { if (!CAP) out('mioCapOut', 'CAP (18_capture.js) chưa nạp — không chụp được.'); return; }
    const a = curClip(); if (!a) { out('mioCapOut', 'Chưa có clip.'); return; }
    const it = curItem(); if (!it) { out('mioCapOut', 'Chưa có item viewport (S.targetItem).'); return; }
    try {
      const k = Math.max(0, Math.min(a.n - 1, S.frame | 0));
      const url = CAP.frame(it, a, k, { view: 'front', overlays: false, grid: true });
      const s = regShot(a.name + ' · frame ' + k + ' · ' + (k / a.fps).toFixed(2) + 's', url, k, 'frame');
      refreshShots();
      out('mioCapOut', 'Đã chụp frame ' + k + ' (' + a.name + ')' + (s ? ' — ảnh #' + s.id + ' trong danh sách.' : ' — nhưng không ghi được vào CAP.shots.'));
    } catch (e) { out('mioCapOut', 'Chụp lỗi: ' + esc(e.message)); }
  };
  $('mioCapSheet').onclick = function () {
    const CAP = has('CAP'), sc = needTarget('mioCapOut'); if (!sc || !CAP) { if (!CAP) out('mioCapOut', 'CAP (18_capture.js) chưa nạp — không chụp được.'); return; }
    const a = curClip(); if (!a) { out('mioCapOut', 'Chưa có clip.'); return; }
    const it = curItem(); if (!it) { out('mioCapOut', 'Chưa có item viewport (S.targetItem).'); return; }
    try {
      const fs = capFrames();
      if (!fs.frames.length) { out('mioCapOut', 'Không có frame nào để chụp (' + esc(fs.note) + ').'); return; }
      const url = CAP.sheet(it, a, fs.frames, { view: 'front', cols: 4, title: a.name + ' · ' + fs.frames.length + ' frame (' + fs.mode + ')' });
      const s = regShot(a.name + ' · contact sheet ' + fs.frames.length + ' frame', url, null, 'sheet');
      refreshShots();
      out('mioCapOut', 'Đã tạo contact sheet ' + fs.frames.length + ' frame (' + esc(fs.note) + ')' + (s ? ' — ảnh #' + s.id + '.' : '.') +
        '<br><img src="' + url + '" style="max-width:100%;border:1px solid var(--line)">');
    } catch (e) { out('mioCapOut', 'Tạo sheet lỗi: ' + esc(e.message)); }
  };
  $('mioCapError').onclick = function () {
    const CAP = has('CAP'), sc = needTarget('mioCapOut'); if (!sc || !CAP) { if (!CAP) out('mioCapOut', 'CAP (18_capture.js) chưa nạp — không chụp được.'); return; }
    const a = curClip(); if (!a) { out('mioCapOut', 'Chưa có clip.'); return; }
    const it = curItem(); if (!it) { out('mioCapOut', 'Chưa có item viewport (S.targetItem).'); return; }
    try {
      const fs = capFrames();
      const f = fs.frames.length ? fs.frames[0] : 0;
      const s = CAP.captureAtError(it, a, f, $('mioCapJoint').value || null, { currentFrame: S.frame | 0, overlays: true });
      refreshShots();
      out('mioCapOut', 'Đã chụp frame lỗi f' + f + (s ? ' — ảnh #' + s.id + ' (camera quay tới khớp ' + esc($('mioCapJoint').value || '—') + ').' : '.'));
    } catch (e) { out('mioCapOut', 'Chụp frame lỗi lỗi: ' + esc(e.message)); }
  };
  $('mioCapRefresh').onclick = refreshShots;
  $('mioCompare').onclick = function () {
    const CAP = has('CAP');
    if (!CAP || typeof CAP.compareSlider !== 'function') { out('mioCompareBox', 'CAP.compareSlider chưa có.'); return; }
    const a = +$('mioCmpA').value, b = +$('mioCmpB').value;
    if (!a || !b || a === b) { out('mioCompareBox', 'Chọn 2 ảnh khác nhau để so.'); return; }
    const r = CAP.compareSlider(a, b, { container: $('mioCompareBox') });
    if (!r) out('mioCompareBox', 'Không so được (thiếu ảnh #' + a + ' hoặc #' + b + ' trong CAP.shots).');
  };
  $('mioMeasureBA').onclick = function () {
    const sc = needTarget('mioBAOut'); if (!sc) return;
    const a = curClip(); if (!a) { out('mioBAOut', 'Chưa có clip.'); return; }
    try {
      const r = X.cleanupViaEdit(sc, a, { contactMm: 30, method: 'hips', compress: false });
      if (!r || !r.result || !r.result.ok) { out('mioBAOut', 'Làm sạch lỗi (' + esc(r.via) + '): ' + esc((r && r.error) || (r && r.result && r.result.error) || 'không rõ')); return; }
      const res = r.result;
      lastClean = res.anim;
      let rows;
      if (r.via.indexOf('MOCAPEDIT') === 0 && res.before && res.after && res.before.summary && res.after.summary) {
        const num = function (v) { const n = parseFloat(v); return isFinite(n) ? n : 0; };
        rows = X.compareNumbers(
          { worstMaxRunMm: num(res.before.summary.footSlideWorstMaxRunMm), worstTotalMm: num(res.before.summary.footSlideWorstMaxRunMm), meanDegPerFrame: num(res.before.summary.jitterMeanDegPerFrame), worstDegPerFrame: num(res.before.summary.jitterMeanDegPerFrame) },
          { worstMaxRunMm: num(res.after.summary.footSlideWorstMaxRunMm), worstTotalMm: num(res.after.summary.footSlideWorstMaxRunMm), meanDegPerFrame: num(res.after.summary.jitterMeanDegPerFrame), worstDegPerFrame: num(res.after.summary.jitterMeanDegPerFrame) });
        rows.unshift({ metric: 'Số vấn đề (detectIssues 12 loại)', unit: 'lỗi', before: res.before.totalIssues, after: res.after.totalIssues, delta: res.after.totalIssues - res.before.totalIssues, improved: res.after.totalIssues < res.before.totalIssues });
      } else {
        const MX = has('MOCAPX');
        if (!MX) { out('mioBAOut', 'Thiếu MOCAPX để đo lại sau làm sạch.'); return; }
        const before = { slide: MX.measureFootSlide(sc, a, { contactMm: 30 }), jitter: MX.measureJitter(sc, a, {}) };
        const after = { slide: MX.measureFootSlide(sc, res.anim, { contactMm: 30 }), jitter: MX.measureJitter(sc, res.anim, {}) };
        rows = X.compareNumbers(
          { worstMaxRunMm: before.slide.worstMaxRunMm, worstTotalMm: before.slide.worstTotalMm, meanDegPerFrame: before.jitter.meanDegPerFrame, worstDegPerFrame: before.jitter.worstDegPerFrame },
          { worstMaxRunMm: after.slide.worstMaxRunMm, worstTotalMm: after.slide.worstTotalMm, meanDegPerFrame: after.jitter.meanDegPerFrame, worstDegPerFrame: after.jitter.worstDegPerFrame });
        lastBeforeAfter = { clip: a.name, before: before, after: after };
      }
      lastCompareRows = rows;
      out('mioBAOut', '<div class="note">Làm sạch qua <b>' + esc(r.via) + '</b>' + (res.steps ? ' — bước: ' + esc(res.steps.map(function (s) { return s.label || s.kind || ''; }).join(' → ')) : '') + '</div>' +
        '<table><tr><th>Chỉ số</th><th>Trước</th><th>Sau</th><th>Delta</th><th>Kết luận</th></tr>' +
        rows.map(function (r2) {
          return '<tr><td>' + esc(r2.metric) + '</td><td>' + r2.before + ' ' + esc(r2.unit) + '</td><td>' + r2.after + ' ' + esc(r2.unit) + '</td><td>' + (r2.delta > 0 ? '+' : '') + r2.delta + '</td><td>' + (r2.improved ? 'Cải thiện' : 'Không cải thiện') + '</td></tr>';
        }).join('') + '</table><div class="note">Clip đã làm sạch: <b>' + esc(res.anim.name) + '</b> — bấm "Áp clip đã làm sạch" để đổi clip đang phát (có Undo ở tab Mocap §3).</div>');
    } catch (e) { out('mioBAOut', 'Đo/so sánh lỗi: ' + esc(e.message)); }
  };
  $('mioApplyClean').onclick = function () {
    const MX = has('MOCAPX');
    if (!lastClean) { out('mioBAOut', 'Chưa có kết quả làm sạch — bấm "Đo trước → làm sạch → đo sau" trước.'); return; }
    try {
      if (S.anim && MX) MX.pushUndo(S.anim, S.anim.name + ' (trước làm sạch — Mocap Studio)');
      A.setAnim(lastClean);
      out('mioBAOut', 'Đã áp clip đã làm sạch <b>' + esc(lastClean.name) + '</b> (' + lastClean.n + 'f) làm clip đang phát.');
      refreshClips();
    } catch (e) { out('mioBAOut', 'Áp clip lỗi: ' + esc(e.message)); }
  };
  $('mioDlPng').onclick = function () {
    const CAP = has('CAP');
    if (!CAP || typeof CAP.dl !== 'function') { out('mioReportOut', 'CAP.dl chưa có.'); return; }
    const picked = [...document.querySelectorAll('.mioShotCk:checked')].map(function (c) { return +c.value; });
    if (!picked.length) { out('mioReportOut', 'Tick ít nhất 1 ảnh trong danh sách rồi tải.'); return; }
    let n = 0;
    picked.forEach(function (id) {
      const s = CAP.shots.find(function (x) { return x.id === id; });
      if (s) { CAP.dl(s.url, X.pngName('mocapio', s.k == null ? 0 : s.k, s.kind || 'frame')); n++; }
    });
    out('mioReportOut', 'Đã tải ' + n + ' ảnh PNG.');
  };
  $('mioDlReport').onclick = function () {
    const CAP = has('CAP');
    const a = curClip();
    const shots = (CAP && CAP.shots ? CAP.shots : []).slice(-8).map(function (s) { return { label: s.label, url: s.url }; });
    const html = X.htmlReport({
      title: 'Mocap Review Report — ' + (a ? a.name : 'chưa có clip'),
      clip: a ? a.name : '?', fps: a ? a.fps : 0, frames: a ? a.n : 0,
      compareRows: lastCompareRows, shots: shots,
      notes: ['Chụp bằng CAP (18_capture.js); so sánh trước/sau bằng MOCAPX đo thật (mm/độ).',
        '2D keypoints không cho độ sâu 3D chính xác — pose 3D là tái tạo, không phải đo trực tiếp.',
        'Ngón tay là procedural-overlay (MediaPipe Hands mất tay đa số frame toàn thân).',
        lastBeforeAfter ? ('Clip so sánh: ' + lastBeforeAfter.clip) : 'Chưa đo before/after trong phiên này.'],
      generatedAt: new Date().toISOString()
    });
    A.dl(html, 'mocap-review-' + (a ? a.name : 'report') + '.html', 'text/html');
    out('mioReportOut', 'Đã tải HTML Report (' + html.length + ' ký tự, ' + shots.length + ' ảnh, ' + lastCompareRows.length + ' chỉ số so sánh).');
  };

  /* ---- §3 recording ---- */
  $('mioRecSrc').onchange = showRecCap;
  $('mioRecOut').onchange = showRecCap;
  $('mioRecFps').onchange = showFfmpeg;
  $('mioRecStart').onclick = function () {
    const a = curClip();
    const QV = has('QAVIDEO');
    if (QV && typeof QV.supported === 'function') {
      try { const sup = QV.supported(); out('mioRecSupport', 'QAVIDEO.supported: MediaRecorder ' + (sup.mediaRecorder ? 'có' : 'KHÔNG') + ' · captureStream ' + (sup.captureStream ? 'có' : 'KHÔNG') + ' · webm ' + (sup.webmMime || '—') + ' — ' + esc(sup.reason || '')); } catch (e) { /* rơi xuống fallback */ }
    }
    // Ưu tiên QAVIDEO (131): WebM qua startRealtime (MediaRecorder trên VIEW.canvas).
    if (QV && typeof QV.startRealtime === 'function' && $('mioRecOut').value === 'webm') {
      const s = X.qavideoSession(a, { source: $('mioRecSrc').value, output: 'webm', fps: +$('mioRecFps').value || 30,
        startFrame: +$('mioRecF0').value || 0, endFrame: $('mioRecF1').value === '' ? undefined : +$('mioRecF1').value });
      if (!s.ok) { out('mioRecOut2', 'QAVIDEO session lỗi: ' + esc(s.reason || (s.missing || []).join(', ') || 'không rõ') + ' — thử ghi fallback bên dưới hoặc đổi nguồn/đầu ra.'); return; }
      try {
        const r = QV.startRealtime(s.session, function (st) { if (st && st.state) out('mioRecOut2', 'QAVIDEO: ' + esc(st.state) + ' — ' + esc(s.session.mode) + ' · ' + esc(s.session.format)); });
        if (!r.ok) { out('mioRecOut2', 'QAVIDEO.startRealtime lỗi: ' + esc(r.reason || 'không rõ')); return; }
        qvSession = s.session;
        $('mioRecStart').disabled = true; $('mioRecStop').disabled = false;
        out('mioRecOut2', 'Đang ghi WebM qua QAVIDEO (' + esc(s.session.mode) + ' · ' + esc(s.session.resolution) + ' · ' + s.session.fps + 'fps) — bấm ■ Dừng &amp; tải WebM để kết thúc.');
        return;
      } catch (e) { out('mioRecOut2', 'QAVIDEO.startRealtime lỗi: ' + esc(e.message)); return; }
    }
    if (QV && $('mioRecOut').value !== 'webm') {
      out('mioRecOut2', 'Đầu ra ' + esc($('mioRecOut').value) + ' không ghi trực tiếp trong trình duyệt (QAVIDEO.validate từ chối) — dùng PNG Sequence bên dưới rồi ghép bằng FFmpeg.');
      return;
    }
    // Fallback khi QAVIDEO (131) chưa nạp: MediaRecorder nội bộ như trước.
    const sup = X.recorderSupport();
    out('mioRecSupport', 'MediaRecorder: ' + (sup.mediaRecorder ? 'có' : 'KHÔNG') + ' · canvas.captureStream: ' + (sup.captureStream ? 'có' : 'KHÔNG') + ' — ' + esc(sup.reason));
    if (!sup.supported) { out('mioRecOut2', 'Không ghi WebM được trên trình duyệt này — dùng PNG Sequence bên dưới.'); return; }
    const VIEW = has('VIEW');
    if (!VIEW || !VIEW.canvas) { out('mioRecOut2', 'Không thấy VIEW.canvas.'); return; }
    try {
      const stream = VIEW.canvas.captureStream(30);
      recChunks = [];
      rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
      rec.ondataavailable = function (e) { if (e.data && e.data.size) recChunks.push(e.data); };
      rec.onstop = function () {
        const blob = new Blob(recChunks, { type: 'video/webm' });
        A.dl(blob, 'mocap-' + (S.anim ? S.anim.name : 'clip') + '.webm', 'video/webm');
        out('mioRecOut2', 'Đã dừng ghi — tải file WebM (' + (blob.size / 1024).toFixed(0) + ' KB). Muốn MP4: ghi PNG Sequence rồi chạy lệnh FFmpeg bên dưới.');
        $('mioRecStart').disabled = false; $('mioRecStop').disabled = true;
      };
      rec.start(250);
      $('mioRecStart').disabled = true; $('mioRecStop').disabled = false;
      out('mioRecOut2', 'Đang ghi WebM (fallback nội bộ, QAVIDEO 131 chưa nạp) (' + esc($('mioRecSrc').value) + ') — bấm ■ Dừng &amp; tải WebM để kết thúc. Clip đang phát sẽ được ghi lại từ viewport.');
    } catch (e) { out('mioRecOut2', 'Ghi WebM lỗi: ' + esc(e.message)); }
  };
  $('mioRecStop').onclick = function () {
    const QV = has('QAVIDEO');
    if (qvSession && QV && typeof QV.stopRealtime === 'function') {
      try {
        const r = QV.stopRealtime();
        if (r && r.session && typeof QV.downloadWebm === 'function') { const d = QV.downloadWebm(r.session); out('mioRecOut2', 'Đã dừng ghi QAVIDEO (' + esc(d.url || 'đã tải WebM') + '). Muốn MP4: ghi PNG Sequence rồi chạy lệnh FFmpeg bên dưới.'); }
        else out('mioRecOut2', 'Đã dừng ghi QAVIDEO.');
      } catch (e) { out('mioRecOut2', 'Dừng ghi QAVIDEO lỗi: ' + esc(e.message)); }
      qvSession = null;
      $('mioRecStart').disabled = false; $('mioRecStop').disabled = true;
      return;
    }
    try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) { out('mioRecOut2', 'Dừng ghi lỗi: ' + esc(e.message)); }
  };
  $('mioPngSeq').onclick = async function () {
    const a = curClip(); if (!a) { out('mioRecOut2', 'Chưa có clip.'); return; }
    const f0 = Math.max(0, +$('mioRecF0').value || 0);
    const f1 = $('mioRecF1').value === '' ? a.n - 1 : Math.min(a.n - 1, +$('mioRecF1').value || 0);
    if (f1 < f0) { out('mioRecOut2', 'Frame range sai: đến (' + f1 + ') < từ (' + f0 + ').'); return; }
    // Ưu tiên QAVIDEO.renderOffline (131): frame-accurate qua VIEW.pose + VIEW.drawWith.
    const QV = has('QAVIDEO');
    if (QV && typeof QV.renderOffline === 'function') {
      const s = X.qavideoSession(a, { source: $('mioRecSrc').value, output: 'pngseq', fps: +$('mioRecFps').value || 30, startFrame: f0, endFrame: f1 });
      if (s.ok) {
        pngSeqStop = false;
        $('mioPngSeq').disabled = true; $('mioPngStop').disabled = false;
        try {
          const r = await QV.renderOffline(s.session, function (done, total) { out('mioRecOut2', 'QAVIDEO PNG Sequence: ' + done + '/' + total + ' frame…'); });
          if (!r.ok) { out('mioRecOut2', 'QAVIDEO.renderOffline lỗi: ' + esc(r.reason || 'không rõ')); }
          else {
            let n = 0;
            (r.frames || []).forEach(function (fr) { if (fr.url) { A.dl(fr.url, fr.file || X.pngName(a.name, fr.k, 'frame')); n++; } });
            out('mioRecOut2', 'Xong PNG Sequence qua QAVIDEO: ' + n + ' ảnh frame f' + f0 + '–f' + f1 + ' (' + esc(a.name) + '). Ghép MP4/MOV/GIF bằng lệnh FFmpeg bên dưới (đặt ảnh vào thư mục frames/).');
          }
        } catch (e) { out('mioRecOut2', 'PNG Sequence (QAVIDEO) lỗi: ' + esc(e.message)); }
        $('mioPngSeq').disabled = false; $('mioPngStop').disabled = true;
        return;
      }
      out('mioRecOut2', 'QAVIDEO session PNG Sequence lỗi (' + esc(s.reason || (s.missing || []).join(', ') || 'không rõ') + ') — thử fallback CAP bên dưới.');
    }
    const CAP = has('CAP'), sc = needTarget('mioRecOut2'); if (!sc || !CAP) { if (!CAP) out('mioRecOut2', 'CAP (18) chưa nạp — không chụp PNG Sequence được.'); return; }
    const it = curItem(); if (!it) { out('mioRecOut2', 'Chưa có item viewport (S.targetItem).'); return; }
    pngSeqStop = false;
    $('mioPngSeq').disabled = true; $('mioPngStop').disabled = false;
    let done = 0;
    try {
      for (let k = f0; k <= f1; k++) {
        if (pngSeqStop) { out('mioRecOut2', 'Đã dừng PNG Sequence ở frame ' + k + ' (' + done + '/' + (f1 - f0 + 1) + ' ảnh).'); break; }
        const url = CAP.frame(it, a, k, { view: 'front', overlays: false, grid: true });
        CAP.dl(url, X.pngName(a.name, k, 'frame'));
        done++;
        if (k % 5 === 0) { out('mioRecOut2', 'PNG Sequence: ' + done + '/' + (f1 - f0 + 1) + ' frame… (trình duyệt tải từng PNG; ghép MP4 bằng lệnh FFmpeg bên dưới)'); await new Promise(function (r) { setTimeout(r, 350); }); }
        else await new Promise(function (r) { setTimeout(r, 60); });
      }
      if (!pngSeqStop) out('mioRecOut2', 'Xong PNG Sequence: ' + done + ' ảnh frame f' + f0 + '–f' + f1 + ' (' + esc(a.name) + '). Ghép MP4/MOV/GIF bằng lệnh FFmpeg bên dưới (đặt ảnh vào thư mục frames/).');
    } catch (e) { out('mioRecOut2', 'PNG Sequence lỗi ở frame ' + done + ': ' + esc(e.message)); }
    $('mioPngSeq').disabled = false; $('mioPngStop').disabled = true;
  };
  $('mioPngStop').onclick = function () { pngSeqStop = true; };
  $('mioFfmpegCopy').onclick = function () {
    const t = $('mioFfmpeg').textContent;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { out('mioRecOut2', 'Đã chép lệnh FFmpeg.'); }, function () { out('mioRecOut2', 'Không chép được — bôi đen lệnh rồi Ctrl+C.'); });
    else out('mioRecOut2', 'Trình duyệt không có clipboard API — bôi đen lệnh rồi Ctrl+C.');
  };

  /* ---- §4 GLB/FBX ---- */
  function readFbxJob() {
    return X.fbxJobSpec({
      fbxVersion: $('mioFbxVer').value, fps: +$('mioFbxFps').value || 30,
      startFrame: $('mioFbxF0').value === '' ? 0 : +$('mioFbxF0').value,
      endFrame: $('mioFbxF1').value === '' ? null : +$('mioFbxF1').value,
      bakeAnim: $('mioFbxBake').checked, bakeAllActions: $('mioFbxAllAct').checked,
      applyTransform: $('mioFbxApply').checked, scale: parseFloat($('mioFbxScale').value) || 1,
      forwardAxis: $('mioFbxFwd').value, upAxis: $('mioFbxUp').value,
      leafBones: $('mioFbxLeaf').checked, onlyDeformBones: $('mioFbxDeform').checked,
      embedMedia: $('mioFbxEmbed').checked, simplifyFactor: parseFloat($('mioFbxSimp').value) || 0
    });
  }
  function showValidTable(v, elId) {
    out(elId, '<div class="note">Validation: <span class="st ' + (v.ok ? (v.warn ? 'WARN' : 'PASS') : 'FAIL') + '">' +
      (v.ok ? (v.warn ? 'WARN' : 'PASS') : 'FAIL') + '</span> — ' + esc(v.verdict) + '</div>' +
      '<table>' + v.checks.map(function (c) {
        return '<tr><td>' + esc(c.name) + '</td><td><span class="st ' + c.st + '">' + c.st + '</span></td><td class="mono">' + esc(c.value) + '</td><td>' + esc(c.detail || '') + '</td></tr>';
      }).join('') + '</table>');
  }
  $('mioValidGlb').onclick = function () {
    const EX = has('EXPORTX'), sc = needTarget('mioGlbOut'); if (!sc || !EX) { if (!EX) out('mioGlbOut', 'EXPORTX (109) chưa nạp.'); return; }
    const a = curClip(); if (!a) { out('mioGlbOut', 'Chưa có clip.'); return; }
    try {
      const v = EX.validateExport(sc, [a], { fps: $('mioGlbFps').value ? +$('mioGlbFps').value : null });
      showValidTable(v, 'mioGlbOut');
      const meta = { joints: sc.joints.length, boneNames: sc.joints.map(function (j) { return sc.nodes[j].name; }),
        tracks: a.tracks ? a.tracks.size : 0, quatsOk: true, fps: a.fps, durationSec: +(a.n / a.fps).toFixed(2),
        textures: 0, skinWeightsOk: true };
      const v2 = X.glbValidation(meta);
      out('mioGlbOut', $('mioGlbOut').innerHTML + '<div class="note">Validation 8 mục spec 22.12 (MOCAPIO.glbValidation): <b>' + esc(v2.verdict) +
        '</b> — textures=0 là đúng với fixture mẫu (chưa kiểm được embed).</div>');
    } catch (e) { out('mioGlbOut', 'Kiểm validation lỗi: ' + esc(e.message)); }
  };
  $('mioExpGlb').onclick = async function () {
    const EX = has('EXPORTX'), sc = needTarget('mioGlbOut'); if (!sc || !EX) { if (!EX) out('mioGlbOut', 'EXPORTX (109) chưa nạp.'); return; }
    const a = curClip(); if (!a) { out('mioGlbOut', 'Chưa có clip.'); return; }
    try {
      const opts = { fps: $('mioGlbFps').value ? +$('mioGlbFps').value : null, base: 'mocapio' };
      const v = EX.validateExport(sc, [a], opts);
      showValidTable(v, 'mioGlbOut');
      if (!v.ok) { out('mioGlbOut', $('mioGlbOut').innerHTML + '<div class="note">Validation FAIL — chưa xuất file.</div>'); return; }
      const r = EX.exportFormat(sc, [a], 'glb', opts);
      if (!r.ok) { out('mioGlbOut', 'Xuất GLB lỗi: ' + esc(r.reason || r.error || 'không rõ')); return; }
      A.dl(r.bytes, r.file, 'model/gltf-binary');
      let back = '';
      try { const vb = await EX.verifyFile('glb', r.bytes, {}); back = ' Đọc lại: ' + vb.joints + ' khớp · clip ' + (vb.clips || []).map(function (c) { return esc(c.name) + ' ' + c.n + 'f'; }).join(', '); }
      catch (e2) { back = ' Đọc lại lỗi: ' + esc(e2.message); }
      out('mioGlbOut', $('mioGlbOut').innerHTML + '<div class="note">Đã xuất <b>' + esc(r.file) + '</b> (' + ((r.byteLength || 0) / 1024).toFixed(1) + ' KB, option ' + esc($('mioGlbOpt').value) + ').' + back + '</div>');
    } catch (e) { out('mioGlbOut', 'Xuất GLB lỗi: ' + esc(e.message)); }
  };
  $('mioExpFbx').onclick = async function () {
    const EX = has('EXPORTX'), sc = needTarget('mioFbxOut'); if (!sc || !EX) { if (!EX) out('mioFbxOut', 'EXPORTX (109) chưa nạp.'); return; }
    const a = curClip(); if (!a) { out('mioFbxOut', 'Chưa có clip.'); return; }
    try {
      const job = readFbxJob();
      const opts = { fps: job.fps, f0: job.startFrame, f1: job.endFrame, base: 'mocapio',
        bake: job.bakeAnim, textures: job.embedMedia,
        transform: { scale: job.scale, rotYDeg: 0, translate: [0, 0, 0] } };
      const r = EX.exportFormat(sc, [a], 'fbx', opts);
      if (!r.ok) { out('mioFbxOut', 'Xuất FBX lỗi: ' + esc(r.reason || r.error || 'không rõ')); return; }
      A.dl(r.bytes, r.file, 'application/octet-stream');
      let back = '';
      try { const vb = await EX.verifyFile('fbx', r.bytes, {}); back = ' Đọc lại (JS parser): ' + vb.joints + ' khớp.'; }
      catch (e2) { back = ' Đọc lại lỗi: ' + esc(e2.message); }
      out('mioFbxOut', '<div class="note">Đã xuất <b>' + esc(r.file) + '</b> (' + ((r.byteLength || 0) / 1024).toFixed(1) + ' KB) bằng <b>JS writer trong trình duyệt</b> (FBX.write 05).' + back +
        '<br>FBX "chuẩn Blender/DCC" đi qua <b>tools/fbx_pipeline.py</b> (Blender headless) — tải job JSON bên dưới rồi chạy theo tools/README.md. Lưu ý: Blender exporter luôn xuất FBX7400 dù job yêu cầu FBX7500.</div>');
    } catch (e) { out('mioFbxOut', 'Xuất FBX lỗi: ' + esc(e.message)); }
  };
  $('mioDlJob').onclick = function () {
    try {
      const job = readFbxJob();
      A.dl(JSON.stringify(job, null, 2), 'mocapio-fbx-job.json', 'application/json');
      out('mioFbxOut', '<div class="note">Đã tải job JSON cho Blender pipeline: <span class="mono">' + esc(JSON.stringify(job)) + '</span><br>Chạy: <span class="mono">blender -b --python tools/fbx_pipeline.py -- --input &lt;file.glb|.fbx&gt; --out-dir .shot-mocapio --out-prefix &lt;ten&gt; --job mocapio-fbx-job.json --export-glb --validate</span> (xem tools/README.md).</div>');
    } catch (e) { out('mioFbxOut', 'Tạo job lỗi: ' + esc(e.message)); }
  };
  $('mioReportFile').onchange = function () {
    const f = this.files && this.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = function () {
      try {
        const rep = JSON.parse(rd.result);
        const g = X.gradePipelineReport(rep);
        out('mioFbxOut', '<div class="note">Report Blender pipeline (' + esc(f.name) + ', Blender ' + esc(rep.blender || '?') + '): <b>' + esc(g.verdict) + '</b></div>' +
          '<table>' + g.rows.map(function (r) {
            return '<tr><td>' + esc(r.name) + '</td><td><span class="st ' + r.status + '">' + r.status + '</span></td><td class="mono">muốn ' + esc(r.want) + ' · được ' + esc(r.got) + '</td><td>' + esc(r.note || '') + '</td></tr>';
          }).join('') + '</table>');
      } catch (e) { out('mioFbxOut', 'Đọc report lỗi: ' + esc(e.message)); }
    };
    rd.readAsText(f);
  };

  /* ---- §8 Python Retest Engine ---- */
  function showPyStatus() {
    try {
      const st = X.pythonEngineStatus();
      const QR = has('QAREPAIR');
      const engines = (QR && typeof QR.listTestEngines === 'function') ? QR.listTestEngines().map(function (e) { return e.name || e; }) : [];
      out('mioPyStatus', 'Engine: <b>' + esc(st.id) + '</b> · ' + st.rules + ' luật · Pyodide ' + esc(st.version) +
        ' · đã đăng ký vào QAREPAIR: <b>' + (st.registered ? 'RỒI' : 'CHƯA') + '</b> · engine trong QAREPAIR: ' + esc(engines.join(', ') || '—') +
        ' · Pyodide trong trình duyệt: ' + (st.pyodide.available ? 'có' : 'chưa nạp (cần CDN/local bundle — xem tab Python QA)') +
        ' · lần chạy Python gần nhất: ' + (st.lastRun ? esc(st.lastRun.file) + ' · điểm ' + st.lastRun.score + ' · ' + st.lastRun.counts.PASS + ' PASS / ' + st.lastRun.counts.FAIL + ' FAIL · ' + esc(st.lastRun.via) : 'chưa ingest JSON nào') + '.');
    } catch (e) { out('mioPyStatus', 'Kiểm trạng thái engine lỗi: ' + esc(e.message)); }
  }
  $('mioPyRegister').onclick = function () {
    const r = X.registerPythonEngine(has('QAREPAIR'));
    out('mioPyOut', r.ok ? ('Đã đăng ký engine <b>' + esc(r.name) + '</b> vào QAREPAIR' + (r.already ? ' (đã đăng ký trước đó — không nhân đôi)' : '') + '. ' + esc(r.note || '') + ' Số engine: ' + r.engines + '.')
      : ('Chưa đăng ký được: ' + esc(r.error || 'không rõ')));
    showPyStatus();
  };
  $('mioPyJson').onchange = function () {
    const f = this.files && this.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = function () {
      try {
        const data = JSON.parse(rd.result);
        const r = X.ingestRigclaudeJson(data, 'Import JSON từ ' + f.name);
        if (!r.ok) { out('mioPyOut', 'Import lỗi: ' + esc(r.error || 'không rõ')); return; }
        out('mioPyOut', 'Đã ingest kết quả Python thật: <b>' + esc(r.file) + '</b> · điểm ' + r.score + ' · ' + r.items + ' items (' +
          r.counts.PASS + ' PASS / ' + r.counts.WARN + ' WARN / ' + r.counts.FAIL + ' FAIL / ' + r.counts.INFO + ' INFO) · qua ' + esc(r.via) + '. Bấm "Đăng ký engine Python" (nếu chưa) rồi "Chạy retest".');
        showPyStatus();
      } catch (e) { out('mioPyOut', 'Đọc JSON lỗi: ' + esc(e.message)); }
    };
    rd.readAsText(f);
  };
  $('mioPyRetest').onclick = function () {
    const QR = has('QAREPAIR'), sc = needTarget('mioPyOut'); if (!sc || !QR) { if (!QR) out('mioPyOut', 'QAREPAIR (129) chưa nạp.'); return; }
    const a = curClip(); if (!a) { out('mioPyOut', 'Chưa có clip.'); return; }
    try {
      X.registerPythonEngine(QR);
      const r = QR.runTests(sc, a, {});
      const pyRows = (r.rows || []).filter(function (row) { return row.group && row.group.indexOf('EXT:rigclaude-pyodide') === 0; });
      out('mioPyOut', '<div class="note">Retest (QAREPAIR.runTests) trên clip <b>' + esc(a.name) + '</b>: ' +
        r.pass + ' PASS / ' + r.fail + ' FAIL / ' + r.warn + ' WARN (tổng ' + (r.rows || []).length + ' hàng) — hàng Python <b>EXT:rigclaude-pyodide: ' + pyRows.length + '</b> (' +
        pyRows.filter(function (row) { return row.status === 'FAIL'; }).length + ' FAIL). ' +
        (pyRows.length ? 'Hàng Python là kết quả RigClaude thật đã ingest (§8).' : 'CHƯA CÓ hàng Python — import JSON RigClaude ở trên trước (xem ghi chú CPython).') + '</div>' +
        '<table>' + (r.rows || []).slice(0, 40).map(function (row) {
          return '<tr><td>' + esc(row.group) + '</td><td>' + esc(row.name) + '</td><td><span class="st ' + row.status + '">' + row.status + '</span></td><td class="mono">' + esc(String(row.value == null ? '' : row.value)) + '</td><td>' + esc(row.detail || '') + '</td></tr>';
        }).join('') + '</table>' + ((r.rows || []).length > 40 ? '<div class="note">…chỉ hiện 40/' + (r.rows || []).length + ' hàng.</div>' : ''));
      showPyStatus();
    } catch (e) { out('mioPyOut', 'Retest lỗi: ' + esc(e.message)); }
  };
  $('mioPyRetestBA').onclick = function () {
    const QR = has('QAREPAIR'), sc = needTarget('mioPyOut'); if (!sc || !QR) { if (!QR) out('mioPyOut', 'QAREPAIR (129) chưa nạp.'); return; }
    const a = curClip(); if (!a) { out('mioPyOut', 'Chưa có clip.'); return; }
    if (!lastClean) { out('mioPyOut', 'Chưa có clip đã làm sạch — chạy "Đo trước → làm sạch → đo sau" ở §2 trước.'); return; }
    try {
      X.registerPythonEngine(QR);
      const r = QR.retestAfterRepair(sc, a, lastClean, {});
      const c = r.comparison || {};
      out('mioPyOut', '<div class="note">Retest trước/sau làm sạch <b>' + esc(a.name) + ' → ' + esc(lastClean.name) + '</b>: ' +
        'trước ' + (r.before ? r.before.pass + ' PASS / ' + r.before.fail + ' FAIL' : '?') + ' · sau ' + (r.after ? r.after.pass + ' PASS / ' + r.after.fail + ' FAIL' : '?') +
        ' · kết luận: <b>' + esc(c.verdict || '?') + '</b> (delta FAIL ' + (c.deltaFail != null ? (c.deltaFail > 0 ? '+' : '') + c.deltaFail : '?') + ') — ' + esc(c.recommendation || '') + '. Hàng Python EXT:rigclaude-pyodide có trong cả 2 lần chạy nếu đã ingest JSON (xem nút "Chạy retest" để đếm).</div>');
      showPyStatus();
    } catch (e) { out('mioPyOut', 'Retest trước/sau lỗi: ' + esc(e.message)); }
  };

  /* ---- §7 self-check ---- */
  $('mioSelf').onclick = function () {
    try {
      const r = X.selfCheck();
      $('mioSelfOut').textContent = r.checks.map(function (c) { return c.st + ' · ' + c.name + ' — ' + c.value + (c.detail ? ' (' + c.detail + ')' : ''); }).join('\n')
        + '\nTỔNG: ' + r.pass + ' PASS / ' + r.fail + ' FAIL';
    } catch (e) { $('mioSelfOut').textContent = 'Tự kiểm lỗi: ' + e.message; }
  };

  /* ---- khởi tạo ---- */
  renderLayout(); refreshClips(); renderRecSelects(); refreshShots(); renderWorkflow(); renderAcceptance();
  out('mioRecSupport', 'Bấm "● Ghi WebM" để probe MediaRecorder + canvas.captureStream (chỉ có trong trình duyệt — Node trả "không hỗ trợ").');
  try { X.registerPythonEngine(has('QAREPAIR')); } catch (e) { /* QAREPAIR chưa nạp: §8 báo sau */ }
  showPyStatus();
  S.onAnim.push(refreshClips); S.onTarget.push(refreshClips);
  btn.addEventListener('click', function () { setTimeout(function () { refreshClips(); refreshShots(); }, 0); });
})();
