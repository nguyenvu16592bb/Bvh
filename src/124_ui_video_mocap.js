"use strict";
/* 124_ui_video_mocap.js — giao diện tab "🎬 Video Mocap Studio (§22)" (Đội 8, v1)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 83_ui_bvhexport.js / 108).
   Mọi tính toán qua VIDMOCAPX (123) → MOCAPX (107) / EXPORTX (109).
   Video decode + MediaPipe chỉ chạy trong trình duyệt: nút kiểm tra MediaPipe chạy
   trước; không mạng thì các nút video ghi rõ "chưa có". 2D→3D là ước tính (ghi rõ).
   Ngón tay procedural-overlay (ghi rõ). */
(() => {
  const A = window.BVHAPP; if (!A || !A.VIDMOCAPX) return;
  const V = A.VIDMOCAPX, X = A.MOCAPX, S = A.S, $ = id => document.getElementById(id);
  if ($('p-vidmocap')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const btn = document.createElement('button');
  btn.dataset.t = 'vidmocap'; btn.textContent = '🎬 Video Mocap';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-vidmocap';
  pane.innerHTML = `
  <h3>🎬 Video Motion Capture Studio (§22)</h3>
  <div class="note">Video → Motion → Character Animation. GLB là định dạng chính cho web; FBX là định dạng chính cho Blender/DCC. <b>2D keypoints không cho độ sâu 3D chính xác</b> — lift 2D→3D chỉ là ước tính (ghi rõ); 3D thật cần multi-camera calibration hoặc BVH mocap sẵn (video_mocap.bvh 240f). Ngón tay là procedural-overlay (MediaPipe Hands mất tay ở đa số frame toàn thân).</div>

  <h3>1 · Video Import (§22.2)</h3>
  <div class="row"><input type="file" id="vmFile" accept=".mp4,.mov,.avi,.webm,.mkv" style="flex:1">
    <button class="btn" id="vmMeta">📄 Đọc metadata</button></div>
  <div class="row"><label>Trim frame</label><input type="number" id="vmTrimS" value="0" min="0" style="max-width:70px"><span class="mono">→</span>
    <input type="number" id="vmTrimE" value="" min="0" style="max-width:70px"><label>FPS</label>
    <input type="number" id="vmFps" value="30" min="1" max="120" style="max-width:60px">
    <button class="btn sec" id="vmTrim">✂ Tính khoảng cắt</button></div>
  <div id="vmMetaOut"></div>

  <h3>2 · Pose Estimation Engine (§22.4)</h3>
  <div class="btns"><button class="btn sec" id="vmMpCheck">📡 Kiểm tra MediaPipe (CDN)</button>
    <button class="btn sec" id="vmBackends">🧩 Liệt kê backend</button></div>
  <div id="vmMpOut"></div>
  <div class="note" id="vmDepthNote"></div>

  <h3>3 · Pipeline 13 bước (§22.5)</h3>
  <div class="row"><label>Nguồn</label><select id="vmPipeSrc"><option value="take-walk">Take mẫu walk (procedural)</option><option value="take-jump">Take mẫu jump (procedural)</option><option value="anim">Clip đang phát</option><option value="bvh">File BVH upload</option></select>
    <input type="file" id="vmBvhFile" accept=".bvh" style="flex:1;display:none"></div>
  <div class="btns"><button class="btn" id="vmRunPipe">▶ Chạy pipeline 13 bước</button></div>
  <div id="vmPipeOut"></div>

  <h3>4 · Skeleton Generation (§22.6)</h3>
  <div class="row"><label>Preset</label><select id="vmPreset"><option value="standard">Standard</option><option value="minimal">Minimal</option><option value="advanced">Advanced</option><option value="chibi">Chibi</option></select>
    <button class="btn sec" id="vmGenSkel">🦴 Dựng skeleton từ take mẫu</button></div>
  <div id="vmSkelOut"></div>

  <h3>5 · Cleanup (§22.8)</h3>
  <div class="row"><label>Bộ lọc</label><select id="vmFilter"><option value="savitzky-golay">Savitzky-Golay</option><option value="one-euro">One Euro</option><option value="kalman">Kalman</option><option value="">Không lọc 1D (chỉ SLERP)</option></select>
    <label><input type="checkbox" id="vmDoCompress"> Nén keyframe</label></div>
  <div class="btns"><button class="btn" id="vmCleanup">✨ Cleanup clip đang phát</button>
    <button class="btn sec" id="vmApplyClean">✔ Áp dụng</button>
    <button class="btn sec" id="vmUndo">↩ Hoàn tác</button><span class="mono" id="vmUndoInfo"></span></div>
  <div id="vmCleanOut"></div>

  <h3>6 · Retargeting (§22.9)</h3>
  <div class="row"><label>Nhân vật đích</label><select id="vmTarget"><option value="chibi">Chibi Tripo (0,99 m)</option><option value="normal">Mixamo chuẩn (1,78 m)</option></select>
    <button class="btn sec" id="vmRetarget">🎯 Retarget clip đang phát</button></div>
  <div id="vmRetargetOut"></div>

  <h3>7 · Python Mocap Test Engine (§22.14)</h3>
  <div class="btns"><button class="btn sec" id="vmRunTests">🧪 Chạy test (bản mirror JS)</button>
    <button class="btn sec" id="vmPySpec">🐍 Spec chạy Python thật (Pyodide/CPython)</button></div>
  <div id="vmTestsOut"></div>

  <h3>8 · Frame Capture &amp; Recording (§22.15–22.16)</h3>
  <div class="row"><label>Frame</label><input type="number" id="vmCapS" value="0" min="0" style="max-width:70px"><span class="mono">→</span>
    <input type="number" id="vmCapE" value="60" min="0" style="max-width:70px"><label>Bước</label>
    <input type="number" id="vmCapStep" value="10" min="1" style="max-width:60px">
    <button class="btn sec" id="vmCapture">📸 Capture plan</button>
    <button class="btn sec" id="vmRecorder">⏺ Trạng thái ghi hình</button></div>
  <div id="vmCapOut"></div>

  <h3>9 · Acceptance 22.18</h3>
  <div class="btns"><button class="btn sec" id="vmAccept">✅ Xem 18 tiêu chí</button></div>
  <div id="vmAcceptOut"></div>

  <h3>10 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="vmSelfCheck">🧪 Tự kiểm VIDMOCAPX</button></div>
  <div id="vmSelfOut"></div>`;
  tabs.parentNode.insertBefore(pane, tabs.nextSibling);

  const esc = A.esc || (s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;'));
  const out = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
  const show = (id, o) => out(id, '<pre class="mono" style="white-space:pre-wrap">' + esc(typeof o === 'string' ? o : JSON.stringify(o, null, 1)) + '</pre>');
  let lastClean = null, lastMeta = null;

  const curClip = () => (S.anim && S.anim.n > 1) ? S.anim : (S.clips && S.clips[0]) || null;
  const curScene = () => S.target || null;

  $('vmMeta').onclick = async () => {
    const f = $('vmFile').files[0];
    if (!f) { out('vmMetaOut', 'Chưa chọn file video.'); return; }
    const r = await V.videoMeta(f);
    lastMeta = r.ok ? r : null;
    show('vmMetaOut', r);
  };
  $('vmTrim').onclick = () => {
    if (!lastMeta) { out('vmMetaOut', 'Đọc metadata trước (mục 1).'); return; }
    show('vmMetaOut', V.trimRange(lastMeta, +$('vmTrimS').value, $('vmTrimE').value === '' ? null : +$('vmTrimE').value, +$('vmFps').value));
  };
  $('vmMpCheck').onclick = async () => {
    out('vmMpOut', 'Đang kiểm CDN MediaPipe…');
    try { const r = await V.checkMediaPipe(); show('vmMpOut', r); }
    catch (e) { show('vmMpOut', { ok: false, reason: e.message }); }
  };
  $('vmBackends').onclick = () => {
    const st = V.poseEngineStatus();
    out('vmMpOut', st.backends.map(b => '· ' + b.name + ' — ' + b.status + ' (' + b.note + ')').join('<br>') + '<br><span class="mono">' + esc(st.note) + '</span>');
    const dn = V.depthNote();
    out('vmDepthNote', '<b>⚠ ' + esc(dn.warning) + '</b><br>' + esc(dn.reconstruction3D) + '<br>' + esc(dn.estimateOnly));
  };
  $('vmPipeSrc').onchange = () => { $('vmBvhFile').style.display = $('vmPipeSrc').value === 'bvh' ? '' : 'none'; };
  $('vmRunPipe').onclick = async () => {
    const kind = $('vmPipeSrc').value;
    out('vmPipeOut', 'Đang chạy pipeline…');
    try {
      let input;
      if (kind === 'take-walk' || kind === 'take-jump') {
        const tk = A.MOCAP.synth(kind === 'take-walk' ? 'walk' : 'jump', { seed: 5 });
        input = { kind: 'take', take: tk };
      } else if (kind === 'anim') {
        const a = curClip(); if (!a) { out('vmPipeOut', 'Không có clip đang phát.'); return; }
        input = { kind: 'anim', sc: curScene(), anim: a };
      } else {
        const f = $('vmBvhFile').files[0]; if (!f) { out('vmPipeOut', 'Chưa chọn file BVH.'); return; }
        input = { kind: 'bvh', text: await f.text(), name: f.name };
      }
      const r = await V.runPipeline13(input, {});
      out('vmPipeOut', r.stages.map(s => (s.status === 'OK' ? '✅' : s.status === 'CHƯA CÓ' ? '⏳' : '❌') + ' ' + s.n + '. ' + esc(s.name) + ' — ' + esc(s.detail)).join('<br>') +
        '<br><b>' + esc(r.note || '') + '</b>');
    } catch (e) { show('vmPipeOut', { ok: false, error: e.message }); }
  };
  $('vmGenSkel').onclick = () => {
    try {
      const tk = A.MOCAP.synth('walk', { seed: 5 });
      const k = Math.min(10, tk.n - 1), NL = A.MOCAP.NL || 33;
      const lm = V.LANDMARKS33.map((l, i) => ({ name: l.name,
        x: tk.img[(k * NL + i) * 2], y: tk.img[(k * NL + i) * 2 + 1], visibility: tk.vis[k * NL + i] }));
      const lift = V.lift2DTo3D(lm, { heightM: 1.78 });
      const gen = V.generateSkeleton(lift.points, $('vmPreset').value, { heightM: 1.78 });
      show('vmSkelOut', { lift: { maxBoneErrMm: lift.maxBoneErrMm, accuracy: lift.accuracy }, measured: gen.measured, note: gen.note });
    } catch (e) { show('vmSkelOut', { ok: false, error: e.message }); }
  };
  $('vmCleanup').onclick = () => {
    const a = curClip(), sc = curScene();
    if (!a || !sc) { out('vmCleanOut', 'Cần clip + nhân vật đích đang phát.'); return; }
    try {
      X.pushUndo(a, 'vm-clean');
      const r = V.cleanupVideo(sc, a, { filter: $('vmFilter').value || undefined, compress: $('vmDoCompress').checked });
      lastClean = r.anim;
      out('vmCleanOut', r.steps.map(s => '· ' + esc(s.step) + ' — ' + esc(JSON.stringify(s.before || s.framesBefore || '') + ' → ' + JSON.stringify(s.after || s.framesAfter || ''))).join('<br>') +
        '<br><span class="mono">Bấm “Áp dụng” để đổi clip đang phát (có Undo).</span>');
      $('vmUndoInfo').textContent = 'undo: ' + X.listUndo().length + ' mục';
    } catch (e) { show('vmCleanOut', { ok: false, error: e.message }); }
  };
  $('vmApplyClean').onclick = () => { if (lastClean) { A.setAnim(lastClean); out('vmCleanOut', 'Đã áp dụng clip đã cleanup.'); } };
  $('vmUndo').onclick = () => { const u = X.popUndo(); if (u.ok) { A.setAnim(u.anim); $('vmUndoInfo').textContent = 'undo: ' + u.depth + ' mục'; } };
  $('vmRetarget').onclick = () => {
    const a = curClip(), sc = curScene();
    if (!a || !sc) { out('vmRetargetOut', 'Cần clip + nhân vật nguồn đang phát.'); return; }
    try {
      const tgt = A.RIG.build(A.RIG.defaults($('vmTarget').value === 'chibi' ? 'chibi25' : 'normal'), 'tripo', false);
      const r = V.retargetVideo(sc, a, tgt, null, {});
      X.pushUndo(a, 'vm-retarget');
      A.setAnim(r.anim);
      show('vmRetargetOut', { error: r.error, workflow: r.workflow });
    } catch (e) { show('vmRetargetOut', { ok: false, error: e.message }); }
  };
  $('vmRunTests').onclick = async () => {
    const a = curClip(), sc = curScene();
    if (!a || !sc) { out('vmTestsOut', 'Cần clip + nhân vật đang phát.'); return; }
    out('vmTestsOut', 'Đang chạy test (mirror JS)…');
    try {
      const r = await V.runVideoTests(sc, a, {});
      out('vmTestsOut', '<b>' + r.summary.pass + ' PASS / ' + r.summary.fail + ' FAIL / ' + r.summary.warn + ' WARN / ' + r.summary.na + ' CHƯA CÓ</b><br>' +
        r.tests.map(t => (t.status === 'PASS' ? '✅' : t.status === 'FAIL' ? '❌' : t.status === 'WARN' ? '⚠' : '⏳') + ' [' + t.group + '] ' + t.id + ' ' + esc(t.name) + ' — ' + esc(t.value)).join('<br>') +
        '<br><span class="mono">' + esc(r.note) + '</span>');
    } catch (e) { show('vmTestsOut', { ok: false, error: e.message }); }
  };
  $('vmPySpec').onclick = () => show('vmTestsOut', V.pyodideSpec());
  $('vmCapture').onclick = () => {
    const a = curClip(), sc = curScene();
    if (!a || !sc) { out('vmCapOut', 'Cần clip + nhân vật đang phát.'); return; }
    const plan = V.capturePlan(a, { start: +$('vmCapS').value, end: +$('vmCapE').value, step: +$('vmCapStep').value });
    const sheet = V.contactSheetLayout(plan.frames, 4);
    show('vmCapOut', { plan, contactSheet: { cols: sheet.cols, rows: sheet.rows, cells: sheet.cells.length }, note: plan.note });
  };
  $('vmRecorder').onclick = () => show('vmCapOut', V.recorderStatus());
  $('vmAccept').onclick = () => {
    const r = V.acceptance();
    out('vmAcceptOut', '<b>ĐẠT ' + r.summary.dat + '/18 · MỘT PHẦN ' + r.summary.motPhan + '/18 · CHƯA ' + r.summary.chua + '/18</b><br>' +
      r.items.map(i => (i.status === 'ĐẠT' ? '✅' : '⏳') + ' (' + i.n + ') ' + esc(i.name) + ' — ' + esc(i.evidence)).join('<br>'));
  };
  $('vmSelfCheck').onclick = () => {
    const rows = [];
    const row = (g, n, st, v, d) => { rows.push({ g, n, st, v, d }); return { g, n, st, v, d }; };
    V.runTests(rows, row);
    out('vmSelfOut', rows.map(r => (r.st === 'PASS' ? '✅' : '❌') + ' ' + esc(r.n) + ' — ' + esc(r.v)).join('<br>'));
  };
})();
