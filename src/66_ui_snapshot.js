"use strict";
/* 66_ui_snapshot.js — Đội D (v8): giao diện tab "Snapshot"
   Mẫu theo 37_ui_import.js: IIFE chạy sau 12_ui.js, dùng A = window.BVHAPP,
   tự tạo tab + pane bằng JS, không sửa 00_shell.html.
   Mọi logic ở SNAPSHOT (65_snapshot.js); file này chỉ vẽ UI + gọi SNAPSHOT. */
(() => {
  const A = window.BVHAPP; if (!A || !A.SNAPSHOT) return;
  const S = A.S, SN = A.SNAPSHOT, $ = id => document.getElementById(id);
  if ($('p-snapshot')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;

  const btn = document.createElement('button');
  btn.dataset.t = 'snapshot'; btn.textContent = 'Snapshot';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-snapshot';
  pane.innerHTML = `
  <h3>Ảnh tham chiếu</h3>
  <div class="note">Mở ảnh PNG/JPG làm mẫu đối chiếu dáng (ví dụ ảnh tư thế thật). Ảnh hiện trong khung xem dưới đây và có thể đè lên viewport để so với nhân vật. Ảnh lớn tự thu nhỏ về tối đa 1024 px cạnh dài; ảnh không lưu vào trình duyệt, chỉ lưu độ mờ / tỉ lệ.</div>
  <label class="file" id="snPick" style="text-align:center;padding:16px;font-size:15px;min-height:44px">🖼️ Chọn ảnh tham chiếu…<input type="file" id="snFile" accept="image/png,image/jpeg,.png,.jpg,.jpeg" hidden></label>
  <div id="snDrop" style="margin-top:8px;padding:18px 10px;border:1px dashed #3a4150;border-radius:9px;background:#151922;color:var(--mut);text-align:center;cursor:pointer">…hoặc kéo-thả ảnh vào đây (máy tính)</div>
  <div class="note" id="snErr" style="display:none;border-color:#7a2e2e;background:#2a1717"></div>
  <div id="snPrevWrap" style="display:none;margin-top:10px">
    <div class="mono" id="snInfo" style="margin-bottom:6px"></div>
    <img id="snPrev" alt="Ảnh tham chiếu" style="max-width:100%;max-height:320px;border:1px solid var(--line);border-radius:9px;display:block">
  </div>
  <div class="row" style="margin-top:10px"><label><input type="checkbox" id="snOn"> Đè ảnh lên viewport</label>
    <label><input type="checkbox" id="snDrag"> Kéo được ảnh</label>
    <button class="btn sec" id="snFlip" style="min-height:44px">⇄ Lật ngang</button></div>
  <div class="rng"><label>Độ mờ <span id="snOpV"></span></label><input type="range" id="snOp" min="0" max="100" value="55"><span></span></div>
  <div class="rng"><label>Tỉ lệ <span id="snScV"></span></label><input type="range" id="snSc" min="10" max="300" value="80"><span></span></div>
  <div class="row"><button class="btn sec" id="snClear" style="min-height:44px">✕ Xoá ảnh tham chiếu</button></div>
  <h3>Snapshot trạng thái rig</h3>
  <div class="note">Lưu toàn bộ trạng thái rig hiện tại (xương + tư thế đang xem) ra file <span class="mono">.rigsnapshot.json</span>. Mở lại file đó trên cùng rig (hoặc rig khác có tên xương giống nhau) để khôi phục tư thế. Khớp theo <b>tên xương</b>: xương thiếu sẽ được liệt kê, không làm hỏng file.</div>
  <div class="row">
    <button class="btn" id="snSave" style="min-height:44px">💾 Lưu snapshot rig (.json)</button>
    <label class="btn sec" style="min-height:44px;display:inline-flex;align-items:center;justify-content:center">📂 Mở snapshot rig…<input type="file" id="snOpen" accept=".json,application/json" hidden></label>
  </div>
  <div class="row"><label><input type="checkbox" id="snRest" checked> Khôi phục cả vị trí xương lúc nghỉ (t/r/s)</label></div>
  <div class="note" id="snStatus">Chưa lưu / mở snapshot nào.</div>
  <div class="note" id="snNote">Ghi chú: "snapshot" ở đây là 2 việc — (1) ảnh tham chiếu đè lên viewport và (2) file trạng thái rig .rigsnapshot.json. Nếu bạn ý là loại snapshot khác, hãy nói rõ để vòng sau làm thêm.</div>`;
  tabs.parentNode.appendChild(pane);

  const showErr = msg => { const el = $('snErr'); el.style.display = ''; el.textContent = msg; };
  const hideErr = () => { $('snErr').style.display = 'none'; $('snErr').textContent = ''; };
  const setStatus = html => { $('snStatus').innerHTML = html; };
  const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  function syncControls() {
    const o = SN.getOverlay();
    $('snOn').checked = !!o.enabled; $('snDrag').checked = !!o.interactive;
    $('snOp').value = Math.round(o.opacity * 100); $('snOpV').textContent = Math.round(o.opacity * 100) + '%';
    $('snSc').value = Math.round(o.scale * 100); $('snScV').textContent = Math.round(o.scale * 100) + '%';
    $('snFlip').textContent = o.flip ? '⇄ Đã lật ngang (bấm để bỏ lật)' : '⇄ Lật ngang';
    if (o.url) { $('snPrevWrap').style.display = ''; $('snPrev').src = o.url;
      $('snInfo').textContent = `${o.name || 'Ảnh'} · ${o.origWidth}×${o.origHeight}${o.width !== o.origWidth ? ` → thu nhỏ ${o.width}×${o.height}` : ''}`;
    } else { $('snPrevWrap').style.display = 'none'; $('snPrev').removeAttribute('src'); $('snInfo').textContent = ''; }
  }
  async function runImage(file) {
    if (!file) return;
    hideErr();
    try {
      const info = await SN.readImageFile(file);
      SN.setOverlayImage(info); syncControls();
      A.log(`Ảnh tham chiếu: ${info.name} — ${info.origWidth}×${info.origHeight}${info.scaled ? ` → ${info.width}×${info.height}` : ''}`);
    } catch (e) { showErr(e.message); A.log('Ảnh tham chiếu lỗi:', e.message); }
    finally { $('snFile').value = ''; }
  }
  $('snFile').onchange = e => runImage(e.target.files[0]);
  const drop = $('snDrop');
  drop.addEventListener('click', () => $('snFile').click());
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.style.borderColor = 'var(--acc)'; });
  drop.addEventListener('dragleave', () => { drop.style.borderColor = ''; });
  drop.addEventListener('drop', e => { e.preventDefault(); drop.style.borderColor = '';
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) runImage(f); });
  $('snOn').onchange = () => { SN.setOverlayOpts({ enabled: $('snOn').checked }); syncControls(); };
  $('snDrag').onchange = () => { SN.setOverlayOpts({ interactive: $('snDrag').checked }); syncControls(); };
  $('snFlip').onclick = () => { const o = SN.getOverlay(); SN.setOverlayOpts({ flip: !o.flip }); syncControls(); };
  $('snOp').oninput = () => { SN.setOverlayOpts({ opacity: +$('snOp').value / 100 }); $('snOpV').textContent = $('snOp').value + '%'; };
  $('snSc').oninput = () => { SN.setOverlayOpts({ scale: +$('snSc').value / 100 }); $('snScV').textContent = $('snSc').value + '%'; };
  $('snClear').onclick = () => { SN.clearOverlayImage(); syncControls(); A.log('Đã xoá ảnh tham chiếu.'); };

  $('snSave').onclick = () => {
    hideErr();
    try {
      const r = SN.downloadState();
      setStatus(`Đã lưu <b>${esc(r.fileName)}</b> — rig <b>${esc(r.state.rigName)}</b> · ${r.state.joints.length} xương · ${Object.keys(r.state.pose).length} khớp có tư thế.`);
      A.log('Đã lưu snapshot rig: ' + r.fileName);
    } catch (e) { showErr(e.message); A.log('Lưu snapshot lỗi:', e.message); }
  };
  $('snOpen').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    hideErr();
    try {
      const rep = await SN.loadStateFile(f, { restoreRest: $('snRest').checked });
      const miss = rep.missingJoints.length ? `<br>⚠ Thiếu ${rep.missingJoints.length} xương (rig hiện tại có, snapshot không có): ${esc(rep.missingJoints.slice(0, 10).join(', '))}${rep.missingJoints.length > 10 ? '…' : ''}` : '<br>Không thiếu xương nào.';
      const extra = rep.extraJoints.length ? `<br>Đã bỏ qua ${rep.extraJoints.length} xương thừa (chỉ có trong snapshot, không có trên rig hiện tại).` : '';
      setStatus(`Đã khôi phục snapshot <b>${esc(f.name)}</b> (rig gốc: <b>${esc(rep.rigName)}</b>) — ${rep.applied} khớp có tư thế · ${rep.restoredRest} xương khớp tên.${miss}${extra}`);
    } catch (err) { showErr(err.message); setStatus('Mở snapshot lỗi: ' + esc(err.message)); A.log('Mở snapshot lỗi:', err.message); }
    finally { $('snOpen').value = ''; }
  };
  syncControls();
  SN.applyOverlay();
})();
