"use strict";
/* 62_ui_draco.js — Đội B (v8): giao diện tab “Draco” (nhập file GLB nén Draco)
   Mẫu theo 37_ui_import.js: IIFE chạy sau 12_ui.js, dùng A = window.BVHAPP,
   tạo tab + pane bằng JS, không sửa 00_shell.html.
   Luồng: chọn/kéo-thả .glb → DRACO.parseAsync (giải mã, có tiến trình + Hủy)
   → IMPORT.importFile trên buffer đã giải nén (cài làm rig đích qua đúng luồng
   hiện có). File không nén Draco thì bỏ qua bước giải mã, nhập thẳng.
   Mọi logic giải mã ở DRACO (61_draco.js); file này chỉ vẽ UI + gọi DRACO/IMPORT. */
(() => {
  const A = window.BVHAPP; if (!A || !A.DRACO) return;
  const S = A.S, DR = A.DRACO, $ = id => document.getElementById(id);
  if ($('p-draco')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;
  const IM = A.IMPORT || null;

  const btn = document.createElement('button');
  btn.dataset.t = 'draco'; btn.textContent = 'Draco';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-draco';
  pane.innerHTML = `
  <h3>Nhập file Draco (.glb nén KHR_draco_mesh_compression)</h3>
  <div class="note">File .glb xuất từ Tripo / Blender / gltfpack thường nén Draco để nhẹ hơn — trang tự giải mã rồi mới nhập làm rig đích như file thường. <b>Giải mã chạy bằng JS thuần</b> (không cần file .wasm); model lớn có thể mất vài chục giây, cứ để trang chạy, có nút Hủy.</div>
  <div class="row"><span class="mono" id="drStatus">Bộ giải mã Draco: chưa nạp — sẽ tự nạp khi nhập file.</span><button class="btn sec" id="drCheck">Kiểm tra bộ giải mã</button></div>
  <label class="file" id="drPick" style="text-align:center;padding:16px;font-size:15px">📂 Chọn file .glb (Draco)…<input type="file" id="drFile" accept=".glb" hidden></label>
  <div id="drDrop" style="margin-top:8px;padding:18px 10px;border:1px dashed #3a4150;border-radius:9px;background:#151922;color:var(--mut);text-align:center;cursor:pointer">…hoặc kéo-thả file .glb vào đây (máy tính)</div>
  <div class="prog"><i id="drProg"></i></div>
  <div class="row"><span class="mono" id="drStep">Chưa nhập file.</span><span class="mono" id="drEta"></span><button class="btn sec" id="drCancel" style="display:none">Hủy</button></div>
  <div class="note" id="drErr" style="display:none;border-color:#7a2e2e;background:#2a1717"></div>
  <div id="drOut"></div>
  <h3>Kết quả giải mã</h3>
  <div id="drStats"><div class="note">Chưa giải mã file nào.</div></div>
  <div class="row"><button class="btn sec" id="drTest">Chạy test nhóm AK (Draco)</button></div>
  <div id="drTestOut"></div>
  <div class="note">Chưa hỗ trợ: file nén <b>Meshopt</b> (EXT_meshopt_decoder) — gặp file này trang sẽ báo rõ “chưa hỗ trợ”, hãy xuất lại không nén Meshopt. Morph target nén Draco cũng chưa hỗ trợ. File .wasm giải mã nhanh là tuỳ chọn, không bắt buộc.</div>`;
  tabs.parentNode.appendChild(pane);

  let ctrl = null, busy = false;
  const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const showErr = msg => { const el = $('drErr'); el.style.display = ''; el.textContent = msg; };
  const hideErr = () => { $('drErr').style.display = 'none'; $('drErr').textContent = ''; };
  const setProg = (p, label, eta) => { $('drProg').style.width = (p || 0) + '%';
    if (label) $('drStep').textContent = label;
    $('drEta').textContent = eta != null ? ('còn ~' + eta + ' s') : ''; };
  const setStatus = () => { const st = DR.status(); $('drStatus').textContent = 'Bộ giải mã Draco: ' + (st.loaded ? 'sẵn sàng (' + st.decoder + ').' : st.note); };

  $('drCheck').onclick = async () => {
    $('drStatus').textContent = 'Bộ giải mã Draco: đang khởi tạo…';
    const t0 = performance.now();
    try { await DR.ensureDecoder(); setStatus(); A.log('Draco: bộ giải mã sẵn sàng sau ' + Math.round(performance.now() - t0) + ' ms'); }
    catch (e) { $('drStatus').textContent = 'Bộ giải mã Draco: lỗi — ' + e.message; }
  };

  function renderStats(r, file, importOut) {
    const s = importOut;
    $('drStats').innerHTML = `<div class="kv">
      <b>File</b><span>${esc(file.name)} · ${(file.size / 1048576).toFixed(2)} MB</span>
      <b>Nén Draco</b><span>${r.decoded ? 'có — đã giải mã ' + r.primitives + ' primitive' : 'không — nhập thẳng như file thường'}</span>
      <b>Giải mã</b><span>${r.decoded ? r.verts + ' đỉnh · ' + r.tris + ' tam giác · ' + r.decodeMs + ' ms (khởi tạo decoder ' + r.initMs + ' ms, tổng ' + r.totalMs + ' ms)' : '—'}</span>
      ${s ? `<b>Rig đích</b><span>${s.joints} xương / ${s.nodes} node · ${fmtInt(s.verts)} đỉnh · ${s.clips.length} clip · loại ${esc(s.rigType.label)}</span>
      <b>Cảnh báo</b><span>${s.warns.length ? s.warns.map(w => esc(w)).join('<br>') : 'không có'}</span>` : ''}
      </div>` + (r.decoded ? '<div class="note">Buffer GLB đã giải nén không còn extension Draco — đã đưa vào đúng parser GLB hiện có của trang.</div>' : '');
    if (s) $('drOut').innerHTML = '';
  }

  async function run(file) {
    if (!file || busy) return;
    if (!/\.glb$/i.test(file.name || '')) { showErr('Tab này chỉ nhận file .glb — file "' + file.name + '" có đuôi không hỗ trợ. File .fbx nhập ở tab “Nhập file”.'); return; }
    busy = true; hideErr(); $('drOut').innerHTML = ''; $('drStats').innerHTML = '<div class="note">Đang xử lý…</div>';
    ctrl = new AbortController(); $('drCancel').style.display = '';
    setProg(0, 'Đọc file ' + file.name + '…', null); A.status('Nhập Draco ' + file.name + '…');
    try {
      let buf;
      try { buf = await file.arrayBuffer(); }
      catch (e) { throw new Error('Không đọc được file "' + file.name + '": ' + e.message); }
      if (ctrl.signal.aborted) throw Object.assign(new Error('Đã hủy giải mã Draco — rig cũ giữ nguyên, không có rig dở nào được cài.'), { code: 'ABORTED' });
      // Giai đoạn 1/2: giải mã Draco (0–50% thanh tiến trình)
      setProg(2, 'Đang kiểm tra nén Draco…', null);
      const r = await DR.parseAsync(buf, { signal: ctrl.signal,
        onProgress: p => setProg(Math.round(p.pct / 2), '1/2 Giải mã Draco: ' + p.label, p.eta == null ? null : Math.round(p.eta)) });
      setStatus();
      if (!r.decoded) A.log('Draco: ' + file.name + ' không nén Draco — nhập thẳng.');
      else A.log('Draco: ' + file.name + ' — ' + r.note);
      // Giai đoạn 2/2: cài làm rig đích qua IMPORT (50–100%)
      let out = null;
      if (IM && typeof IM.importFile === 'function') {
        const decodedFile = new File([r.buffer], file.name, { type: 'model/gltf-binary' });
        out = await IM.importFile(decodedFile, { signal: ctrl.signal,
          onProgress: p => setProg(50 + Math.round(p.pct / 2), '2/2 Nhập rig: ' + p.label, p.eta) });
        setProg(100, 'Đã nhập xong ' + file.name, null); A.status('Đã nhập ' + file.name);
      } else {
        setProg(r.decoded ? 50 : 100, r.decoded ? 'Đã giải mã xong (chưa cài làm rig — thiếu module IMPORT).' : 'Xong.', null);
        if (r.decoded && A.dl) {
          const b = document.createElement('button'); b.className = 'btn sec'; b.textContent = 'Tải GLB đã giải mã';
          b.onclick = () => A.dl(new Uint8Array(r.buffer), file.name.replace(/\.glb$/i, '') + '_decoded.glb');
          $('drOut').appendChild(b);
        }
      }
      renderStats(r, file, out);
      if (out && out.warns.length) A.log('Nhập Draco: cảnh báo — ' + out.warns.join(' | '));
    } catch (e) {
      setProg(0, e.code === 'ABORTED' ? 'Đã hủy.' : 'Lỗi nhập file.', null);
      A.status(e.code === 'ABORTED' ? 'Đã hủy nhập Draco' : 'Lỗi nhập file Draco');
      showErr(e.message); A.log('Nhập Draco lỗi:', e.message);
    } finally { busy = false; ctrl = null; $('drCancel').style.display = 'none'; $('drFile').value = ''; }
  }
  $('drFile').onchange = e => run(e.target.files[0]);
  const drop = $('drDrop');
  drop.addEventListener('click', () => $('drFile').click());
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.style.borderColor = 'var(--acc)'; });
  drop.addEventListener('dragleave', () => { drop.style.borderColor = ''; });
  drop.addEventListener('drop', e => { e.preventDefault(); drop.style.borderColor = '';
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) run(f); });
  $('drCancel').onclick = () => { if (ctrl) ctrl.abort(); };
  $('drTest').onclick = async () => {
    $('drTestOut').innerHTML = '<div class="note">Đang chạy test nhóm AK…</div>';
    try {
      const rows = [];
      const row = (g, n, s, v, d) => ({ group: g, name: n, status: s, value: String(v), detail: d || '' });
      await DR.runTests(rows, row);
      const p = rows.filter(r => r.status === 'PASS').length, f = rows.filter(r => r.status === 'FAIL').length, w = rows.filter(r => r.status === 'WARN').length;
      $('drTestOut').innerHTML = '<div class="note">Nhóm AK: <b>' + p + ' PASS / ' + w + ' WARN / ' + f + ' FAIL</b> / ' + rows.length + ' hàng.</div>'
        + rows.map(r => '<div class="note" style="border-color:' + (r.status === 'PASS' ? '#2e5d43' : r.status === 'WARN' ? '#6b5a1e' : '#7a2e2e') + '">' + (r.status === 'PASS' ? '✓' : r.status === 'WARN' ? '⚠' : '✗') + ' <b>' + esc(r.name) + '</b><br><span class="mono">' + esc(r.value) + '</span>' + (r.detail ? '<br>' + esc(r.detail) : '') + '</div>').join('');
      A.log('Test Draco AK: ' + p + ' PASS / ' + w + ' WARN / ' + f + ' FAIL');
    } catch (e) { $('drTestOut').innerHTML = '<div class="note">Chạy test lỗi: ' + esc(e.message) + '</div>'; }
  };
})();
