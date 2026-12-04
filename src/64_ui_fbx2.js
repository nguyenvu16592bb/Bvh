"use strict";
/* 64_ui_fbx2.js — Đội C (v8): giao diện tab "FBX nâng cao"
   Mẫu theo 37_ui_import.js: IIFE chạy sau 12_ui.js, dùng A = window.BVHAPP,
   tạo tab + pane bằng JS, không sửa 00_shell.html.
   Mọi logic ở FBX2 (63_fbx2.js); file này chỉ vẽ UI + gọi FBX2.
   • Chọn file .fbx (cả nhị phân lẫn ASCII) + kéo-thả; bảng tổ hợp file vừa nhập
     (mesh/xương/da/clip + loại tổ hợp bằng tiếng Việt); cảnh báo nhập trùng file.
   • Danh sách lịch sử import (chỉ lưu thông tin — tên, dung lượng, thời gian,
     loại tổ hợp; KHÔNG lưu file, muốn nhập lại thì chọn lại file đó).
   • File ASCII: đọc được cấu trúc + phân loại ngay; để hiện rig 3D trong trang
     cần bước nối INTEGRATION-C.md (a) — pane báo rõ điều này, không giả vờ đã xong. */
(() => {
  const A = window.BVHAPP; if (!A || !A.FBX2) return;
  const S = A.S, F2 = A.FBX2, $ = id => document.getElementById(id);
  if ($('p-fbx2')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;

  const btn = document.createElement('button');
  btn.dataset.t = 'fbx2'; btn.textContent = 'FBX nâng cao';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-fbx2';
  pane.innerHTML = `
  <h3>FBX nâng cao — tổ hợp file + lịch sử nhập</h3>
  <div class="note">Đọc được cả <b>FBX nhị phân</b> lẫn <b>FBX dạng văn bản (ASCII)</b> — file ASCII trước đây bị báo "chưa hỗ trợ". Bảng dưới cho biết file vừa nhập có gì (mesh / xương / da / clip) để khỏi phải đoán. <b>Giới hạn ${F2.MAX_MB} MB</b>; file nặng hơn bị từ chối ngay, không đọc dở.</div>
  <label class="file" id="fxPick" style="text-align:center;padding:16px;font-size:15px;min-height:44px">📂 Chọn file .fbx…<input type="file" id="fxFile" accept=".fbx" hidden></label>
  <div id="fxDrop" style="margin-top:8px;padding:18px 10px;border:1px dashed #3a4150;border-radius:9px;background:#151922;color:var(--mut);text-align:center;cursor:pointer">…hoặc kéo-thả file .fbx vào đây (máy tính)</div>
  <div class="row"><span class="mono" id="fxStep">Chưa nhập file.</span></div>
  <div class="note" id="fxDup" style="display:none;border-color:#7a6a2e;background:#2a2417"></div>
  <div class="note" id="fxErr" style="display:none;border-color:#7a2e2e;background:#2a1717"></div>
  <div id="fxOut"></div>
  <h3>Lịch sử nhập</h3>
  <div class="note">Lịch sử chỉ lưu <b>thông tin</b> (tên, dung lượng, thời gian, loại tổ hợp, kết quả) — <b>không lưu file</b>. Muốn nhập lại 1 file, bấm "Chọn lại file" rồi chọn đúng file đó trên máy/điện thoại.</div>
  <div id="fxHist"><div class="note">Chưa nhập file nào.</div></div>
  <div class="row"><button class="btn sec" id="fxClearHist" style="min-height:44px;font-size:15px">Xoá hết lịch sử</button></div>`;
  tabs.parentNode.appendChild(pane);

  let busy = false, pending = null;
  const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fmtMB = b => (b / 1048576).toFixed(2) + ' MB';
  const showErr = msg => { const el = $('fxErr'); el.style.display = ''; el.textContent = msg; };
  const hideErr = () => { $('fxErr').style.display = 'none'; $('fxErr').textContent = ''; };
  const hideDup = () => { $('fxDup').style.display = 'none'; $('fxDup').innerHTML = ''; pending = null; };

  function renderCombo(info, fileName, fileSize, hash, extraNote) {
    $('fxOut').innerHTML = `<div class="kv">
      <b>File</b><span>${esc(fileName)}${fileSize != null ? ' · ' + fmtMB(fileSize) : ''}<br><span class="mono">hash ${esc(hash || '—')}</span></span>
      <b>Loại tổ hợp</b><span>${esc(info.kindVi || info.kind || '—')}</span>
      <b>Mesh</b><span>${info.mesh} mesh · ${fmtInt(info.verts)} đỉnh · ${fmtInt(info.tris)} tam giác</span>
      <b>Xương</b><span>${info.joints} xương</span>
      <b>Da (skin)</b><span>${info.skinned ? 'có' : 'không'}${info.skinnedMeshes != null ? ' · ' + info.skinnedMeshes + ' mesh có da' : ''}</span>
      <b>Clip</b><span>${info.clips} clip</span></div>`
      + (extraNote ? `<div class="note">${extraNote}</div>` : '');
  }
  function renderHistory() {
    const list = F2.listHistory();
    if (!list.length) { $('fxHist').innerHTML = '<div class="note">Chưa nhập file nào.</div>'; return; }
    $('fxHist').innerHTML = '<table><tr><th>Thời gian</th><th>File</th><th>Loại tổ hợp</th><th>Mesh / Xương / Clip</th><th>Kết quả</th><th></th></tr>' + list.map((e, i) =>
      `<tr><td class="mono">${esc(e.timeVi)}</td><td>${esc(e.name)}<br><span class="mono">${fmtMB(e.size)}</span></td>` +
      `<td>${esc(e.kindVi || e.kind || '—')}</td><td class="mono">${e.mesh} / ${e.joints} / ${e.clips}</td>` +
      `<td>${e.result === 'ok' ? 'đọc được' : 'lỗi: ' + esc((e.error || '').slice(0, 60))}</td>` +
      `<td><button class="btn sec" data-fx-repick="${i}" style="min-height:40px">Chọn lại file</button> <button class="btn sec" data-fx-del="${i}" style="min-height:40px">Xoá</button></td></tr>`).join('') + '</table>';
    $('fxHist').querySelectorAll('[data-fx-del]').forEach(b => b.onclick = () => { F2.removeHistory(+b.dataset.fxDel); renderHistory(); });
    $('fxHist').querySelectorAll('[data-fx-repick]').forEach(b => b.onclick = () => { $('fxFile').click(); });
  }

  async function run(file, force) {
    if (!file || busy) return;
    busy = true; hideErr(); hideDup(); $('fxOut').innerHTML = '';
    $('fxStep').textContent = 'Đang đọc ' + file.name + '…';
    try {
      F2.checkSize(file.size);
      const buf = await file.arrayBuffer();
      const hash = F2.hashBuffer(buf);
      if (!force) {
        const dup = F2.findDuplicate(file.name, file.size, hash);
        if (dup) {
          pending = { file, buf, hash };
          const el = $('fxDup');
          el.style.display = '';
          el.innerHTML = `File này đã nhập lúc <b>${esc(dup.timeVi)}</b> (${esc(dup.kindVi || dup.kind || '')}${dup.mesh != null ? ` · ${dup.mesh} mesh · ${dup.joints} xương · ${dup.clips} clip` : ''}) — nhập lại? ` +
            `<button class="btn sec" id="fxDupYes" style="min-height:40px">Nhập lại</button> <button class="btn sec" id="fxDupNo" style="min-height:40px">Thôi</button>`;
          $('fxDupYes').onclick = () => { const f = pending ? pending.file : file; hideDup(); run(f, true); };
          $('fxDupNo').onclick = () => { hideDup(); $('fxStep').textContent = 'Đã thôi nhập ' + file.name + ' (file cũ giữ nguyên).'; };
          $('fxStep').textContent = 'File đã nhập trước đây — chờ chọn.';
          busy = false; return;
        }
      }
      const fmt = F2.detectFormat(buf);
      let info, extraNote = '';
      if (fmt === 'ascii') {
        const tree = F2.parseAscii(buf);
        info = F2.describeTree(tree);
        extraNote = 'File FBX dạng văn bản (ASCII) — đã đọc được cấu trúc + phân loại ở trên. Để hiện rig 3D trong trang, cần bước nối trong INTEGRATION-C.md (mục a: FBX.parse gọi FBX2.parseAsciiTree); vòng này chưa nối nên chưa cài làm rig đích.';
        $('fxStep').textContent = 'Đã đọc ASCII ' + file.name;
      } else if (fmt === 'binary') {
        if (typeof FBX === 'undefined' || typeof FBX.parse !== 'function') throw new Error('Trang chưa nạp module FBX (05_fbx.js) — tải lại trang rồi nhập lại.');
        const sc = await FBX.parse(buf);
        info = F2.classify(sc);
        extraNote = 'File FBX nhị phân — đã đọc được bằng FBX.parse. Muốn cài làm rig đích, dùng tab "Nhập file" (IMPORT).';
        $('fxStep').textContent = 'Đã đọc ' + file.name;
      } else {
        throw new Error(`Không nhận ra định dạng FBX của "${file.name}" — file không bắt đầu bằng "Kaydara FBX Binary" và không chứa khối "FBXHeaderExtension" (có thể là file .glb hoặc file đã bị cắt dở).`);
      }
      F2.addHistory({ name: file.name, size: file.size, hash, kind: info.kind, mesh: info.mesh, joints: info.joints, verts: info.verts, tris: info.tris, skinned: info.skinned, clips: info.clips, result: 'ok' });
      renderCombo(info, file.name, file.size, hash, extraNote);
      renderHistory();
      if (A.log) A.log(`FBX nâng cao: ${file.name} — ${info.kindVi} (${info.mesh} mesh · ${info.joints} xương · ${info.clips} clip)`);
    } catch (e) {
      $('fxStep').textContent = 'Lỗi nhập file.';
      showErr(e.message);
      if (A.log) A.log('FBX nâng cao lỗi:', e.message);
      try { F2.addHistory({ name: file.name, size: file.size, hash: '', kind: '', kindVi: 'Lỗi đọc file', mesh: 0, joints: 0, verts: 0, tris: 0, skinned: false, clips: 0, result: 'error', error: e.message }); renderHistory(); } catch (e2) { /* lịch sử lỗi thì thôi */ }
    } finally { busy = false; $('fxFile').value = ''; }
  }
  $('fxFile').onchange = e => run(e.target.files[0], false);
  $('fxPick').addEventListener('click', () => { /* label mở sẵn input ẩn */ });
  const drop = $('fxDrop');
  drop.addEventListener('click', () => $('fxFile').click());
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.style.borderColor = 'var(--acc)'; });
  drop.addEventListener('dragleave', () => { drop.style.borderColor = ''; });
  drop.addEventListener('drop', e => { e.preventDefault(); drop.style.borderColor = '';
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) run(f, false); });
  $('fxClearHist').onclick = () => { F2.clearHistory(); renderHistory(); };
  renderHistory();
})();
