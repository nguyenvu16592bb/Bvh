"use strict";
/* 37_ui_import.js — Đội G: giao diện tab “Nhập file” (GLB / FBX)
   Mẫu theo 25_ui_bvhexport.js / 35_ui_rigcheck.js: IIFE chạy sau 12_ui.js, dùng
   A = window.BVHAPP, tạo tab + pane bằng JS, không sửa 00_shell.html.
   Mọi logic nhập ở IMPORT (36_import.js); file này chỉ vẽ UI + gọi IMPORT. */
(() => {
  const A = window.BVHAPP; if (!A || !A.IMPORT) return;
  const S = A.S, IM = A.IMPORT, $ = id => document.getElementById(id);
  if ($('p-import')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;

  const btn = document.createElement('button');
  btn.dataset.t = 'import'; btn.textContent = 'Nhập file';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-import';
  pane.innerHTML = `
  <h3>Nhập nhân vật / mẫu (.glb · .fbx)</h3>
  <div class="note">Nhập file nhân vật đã rig (Mixamo, Tripo, Blender…) làm rig đích — dùng được ngay cho mocap, retarget và xuất BVH / GLB / FBX như nhân vật mẫu. <b>Giới hạn ${IM.MAX_MB} MB</b> trên điện thoại; file nặng hơn sẽ bị từ chối ngay, không đọc dở.</div>
  <label class="file" id="imPick" style="text-align:center;padding:16px;font-size:15px">📂 Chọn file .glb / .fbx…<input type="file" id="imFile" accept=".glb,.fbx" hidden></label>
  <div id="imDrop" style="margin-top:8px;padding:18px 10px;border:1px dashed #3a4150;border-radius:9px;background:#151922;color:var(--mut);text-align:center;cursor:pointer">…hoặc kéo-thả file vào đây (máy tính)</div>
  <div class="prog"><i id="imProg"></i></div>
  <div class="row"><span class="mono" id="imStep">Chưa nhập file.</span><span class="mono" id="imEta"></span><button class="btn sec" id="imCancel" style="display:none">Hủy</button></div>
  <div class="note" id="imErr" style="display:none;border-color:#7a2e2e;background:#2a1717"></div>
  <div id="imOut"></div>
  <h3>Clip nhúng trong file</h3>
  <div id="imClips"><div class="note">Chưa nhập file.</div></div>
  <h3>Kiểm tra rig (3DLabTools)</h3>
  <div id="imRig"><div class="note">Chưa nhập file.</div></div>
  <div class="row"><button class="btn sec" id="imReRig">Chạy lại kiểm tra rig (rig hiện tại)</button><button class="btn sec" id="imSelf">Tự kiểm tra (mẫu trong trang)</button></div>
  <!-- Đội MÔ PHỎNG MOCAP (v8): mở panel mô phỏng, dùng rig vừa nhập làm đích -->
  <div class="row"><button class="btn" id="imMocapSim">🎭 Mô phỏng mocap từ FBX nguồn (lấy rig này làm đích)</button></div>
  <div id="imSelfOut"></div>
  <details class="sec"><summary>Cây xương</summary><div><div id="imTree" class="mono" style="max-height:260px;overflow:auto;white-space:pre-wrap">Chưa nhập file.</div></div></details>`;
  tabs.parentNode.appendChild(pane);

  let ctrl = null, busy = false;
  const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const showErr = msg => { const el = $('imErr'); el.style.display = ''; el.textContent = msg; };
  const hideErr = () => { $('imErr').style.display = 'none'; $('imErr').textContent = ''; };
  const setProg = (p, label, eta) => { $('imProg').style.width = (p || 0) + '%';
    if (label) $('imStep').textContent = label;
    $('imEta').textContent = eta != null ? ('còn ~' + eta + ' s') : ''; };

  function renderResult(r) {
    const s = r;
    $('imOut').innerHTML = `<div class="kv">
      <b>File</b><span>${esc(s.fileName)}${s.fileSize != null ? ' · ' + (s.fileSize / 1048576).toFixed(2) + ' MB' : ''}</span>
      <b>Loại rig</b><span>${esc(s.rigType.label)} <span class="mono">(${esc(s.rigType.via)})</span><br><span class="mono">${esc(s.rigType.evidence.join(' · '))}</span></span>
      <b>Xương</b><span>${s.joints} xương / ${s.nodes} node${s.height != null ? ' · cao ' + s.height + ' m' : ''}</span>
      <b>Mesh</b><span>${s.meshes} mesh · ${fmtInt(s.verts)} đỉnh · ${fmtInt(s.tris)} tam giác · ${s.textures} texture</span>
      <b>Vai trò nhận ra</b><span>${s.rolesFound}/21${s.rolesMissing.length ? ' · thiếu: ' + esc(s.rolesMissing.join(', ')) : ' · đủ'}</span>
      <b>Cảnh báo</b><span>${s.warns.length ? s.warns.map(w => esc(w)).join('<br>') : 'không có'}</span></div>`;
    $('imClips').innerHTML = s.clips.length
      ? '<table><tr><th>Clip</th><th>Thời lượng</th><th>Frame</th><th>Track</th></tr>' + s.clips.map(c =>
          `<tr><td>${esc(c.name)}</td><td class="mono">${c.dur} s</td><td class="mono">${c.frames} @ ${c.fps} fps</td><td class="mono">${c.tracks}</td></tr>`).join('') + '</table>'
      : '<div class="note">File không có clip animation nhúng.</div>';
    $('imRig').innerHTML = s.rigtest
      ? `<div class="score"><div>Điểm<b>${s.rigtest.score}</b></div><div>PASS<b style="color:var(--pass)">${s.rigtest.pass}</b></div><div>WARN<b style="color:var(--warn)">${s.rigtest.warn}</b></div><div>FAIL<b style="color:var(--fail)">${s.rigtest.fail}</b></div><div>Loại<b>${esc(s.rigtest.type)}</b></div></div>`
        + (s.rigtest.fails.length ? '<div class="note">FAIL: ' + s.rigtest.fails.map(f => esc(f.id + ' — ' + f.label + (f.value ? ' (' + f.value + ')' : ''))).join('<br>') + '</div>' : '<div class="note">Không có mục FAIL.</div>')
      : `<div class="note">${esc(s.rigtestNote || 'Chưa có module kiểm tra rig.')}</div>`;
    $('imTree').textContent = (s.tree || []).map(r => '  '.repeat(r.depth) + (r.isJoint ? '🦴 ' : '○ ') + r.name + (r.role ? '  [' + r.role + ']' : '')).join('\n') || '—';
  }

  async function run(file) {
    if (!file || busy) return;
    busy = true; hideErr(); $('imOut').innerHTML = ''; $('imClips').innerHTML = ''; $('imRig').innerHTML = ''; $('imTree').textContent = '…';
    ctrl = new AbortController(); $('imCancel').style.display = '';
    setProg(0, 'Đọc file ' + file.name + '…', null); A.status('Nhập ' + file.name + '…');
    try {
      const r = await IM.importFile(file, { signal: ctrl.signal,
        onProgress: p => setProg(p.pct, p.label + '… ' + p.pct + '%', p.eta) });
      if (r.unrigged) {
        // v8 Đội A: file chưa rig — summary của IMPORT2 không khớp dạng
        // renderResult (clips là tên, không có rolesFound/rigType) nên không
        // gọi renderResult; chuyển sang tab "File chưa rig" để xem + rig.
        setProg(100, 'File chưa rig — mở tab "File chưa rig" để rig bằng AI', null);
        A.status('File chưa rig — cần rig bằng AI');
        $('imOut').innerHTML = '<div class="note">File này chưa có xương — đã hiện mesh lên viewport và chuyển sang tab <b>“📦 File chưa rig”</b> để xem tóm tắt và rig bằng Auto Gen Skeleton AI.</div>';
        const tab2 = document.querySelector('button[data-t="import2"]');
        if (tab2) tab2.click();
        if (A.IMPORT2UI) A.IMPORT2UI.showUnriggedResult(r);
        return;
      }
      setProg(100, 'Đã nhập xong ' + file.name, null); A.status('Đã nhập ' + file.name);
      renderResult(r);
      if (r.warns.length) A.log('Nhập: cảnh báo — ' + r.warns.join(' | '));
    } catch (e) {
      setProg(0, e.code === 'ABORTED' ? 'Đã hủy.' : 'Lỗi nhập file.', null);
      A.status(e.code === 'ABORTED' ? 'Đã hủy nhập' : 'Lỗi nhập file');
      showErr(e.message); A.log('Nhập lỗi:', e.message);
    } finally { busy = false; ctrl = null; $('imCancel').style.display = 'none'; $('imFile').value = ''; }
  }
  $('imFile').onchange = e => run(e.target.files[0]);
  $('imPick').addEventListener('click', () => { /* label mở sẵn input ẩn */ });
  const drop = $('imDrop');
  drop.addEventListener('click', () => $('imFile').click());
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.style.borderColor = 'var(--acc)'; });
  drop.addEventListener('dragleave', () => { drop.style.borderColor = ''; });
  drop.addEventListener('drop', e => { e.preventDefault(); drop.style.borderColor = '';
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) run(f); });
  $('imCancel').onclick = () => { if (ctrl) ctrl.abort(); };
  $('imReRig').onclick = () => {
    const RC = A.RIGCHECK, sc = S.target;
    if (!RC || typeof RC.runRigTests !== 'function') { $('imRig').innerHTML = '<div class="note">Chưa có module kiểm tra rig (RIGCHECK).</div>'; return; }
    if (!sc) { $('imRig').innerHTML = '<div class="note">Chưa có rig đích.</div>'; return; }
    try { const tr = RC.runRigTests(sc);
      $('imRig').innerHTML = `<div class="score"><div>Điểm<b>${tr.score}</b></div><div>PASS<b style="color:var(--pass)">${tr.pass}</b></div><div>WARN<b style="color:var(--warn)">${tr.warn}</b></div><div>FAIL<b style="color:var(--fail)">${tr.fail}</b></div><div>Loại<b>${esc(tr.type)}</b></div></div>`;
      A.log(`Kiểm tra rig lại: ${tr.score} điểm (${tr.pass} PASS / ${tr.warn} WARN / ${tr.fail} FAIL)`);
    } catch (e) { $('imRig').innerHTML = '<div class="note">Chạy kiểm tra rig lỗi: ' + esc(e.message) + '</div>'; }
  };
  $('imSelf').onclick = async () => {
    $('imSelfOut').innerHTML = '<div class="note">Đang tự kiểm tra bằng mẫu hòa thượng nhúng sẵn trong trang…</div>';
    try {
      const r = await IM.selfCheck();
      const m = r.monk || {};
      $('imSelfOut').innerHTML = m.error
        ? '<div class="note">Mẫu hòa thượng lỗi: ' + esc(m.error) + '</div>'
        : `<div class="note">Mẫu hòa thượng: ${m.joints} xương · ${fmtInt(m.verts)} đỉnh · ${m.clips.length} clip (${esc(m.clips.map(c => c.name).join(', '))}) · loại ${esc(m.rigType.label)}${m.rigtest ? ` · test rig ${m.rigtest.score} điểm (${m.rigtest.pass}/${m.rigtest.warn}/${m.rigtest.fail})` : ' · ' + esc(m.rigtestNote || '')}</div>`
        + `<div class="note">File hỏng cố ý: ${r.badFile.ok ? 'đã báo lỗi đúng — “' + esc(r.badFile.message) + '”' : 'KHÔNG báo lỗi (BUG)'}</div>`;
      A.log('Tự kiểm tra import: ' + (m.error || 'mẫu OK, file hỏng đã báo lỗi đúng'));
    } catch (e) { $('imSelfOut').innerHTML = '<div class="note">Tự kiểm tra lỗi: ' + esc(e.message) + '</div>'; }
  };
  /* Đội MÔ PHỎNG MOCAP (v8): mở panel mô phỏng (rig vừa nhập làm đích) */
  $('imMocapSim').onclick = () => { if (A.MOCAPSIMUI) A.MOCAPSIMUI.openPanel(); };
})();
