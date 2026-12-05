"use strict";
/* 110_ui_export.js — giao diện tab "📦 Xuất Pro (§15 + Part 14)" (Đội 8, v8)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 83_ui_bvhexport.js).
   Mọi xuất qua EXPORTX (109) → FBX/GLTF/BVH writer đã có. USD: nút TẮT kèm lý do
   "CHƯA CÓ" — không giả vờ xuất được. Xuất không đổi clip/rig gốc nên không cần Undo.
   Validation (§14.3) chạy trước mỗi lần xuất và báo rõ PASS/WARN/FAIL. */
(() => {
  const A = window.BVHAPP; if (!A || !A.EXPORTX) return;
  const X = A.EXPORTX, S = A.S, $ = id => document.getElementById(id);
  if ($('p-exportx')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const btn = document.createElement('button');
  btn.dataset.t = 'exportx'; btn.textContent = '📦 Xuất Pro';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-exportx';
  pane.innerHTML = `
  <h3>📦 Professional Export (§15 + Part 14)</h3>
  <div class="note">Xuất FBX / GLB / glTF / BVH / Animation JSON / Skeleton / Motion Data thật bằng writer đã có của trang, kèm cài đặt đầy đủ (FPS, frame range, tên, root motion, bake, apply transform, texture) và kiểm validation trước khi xuất. <b>USD là stretch — CHƯA CÓ writer, nút dưới đây tắt kèm lý do.</b> Xuất không đổi rig/clip gốc.</div>

  <h3>1 · Đích (Target) — định dạng nào phục vụ app nào</h3>
  <div class="row"><label>App đích</label><select id="exTarget" style="flex:1">
    <option value="blender" selected>Blender</option><option value="unity">Unity</option>
    <option value="unreal">Unreal Engine</option><option value="threejs">Three.js</option>
    <option value="godot">Godot</option><option value="pixijs">PixiJS (2D)</option></select></div>
  <div class="note" id="exTargetNote"></div>

  <h3>2 · Export Settings (§14.2)</h3>
  <div class="row"><label>FPS</label><select id="exFps"><option value="" selected>Giữ nguyên</option><option>24</option><option>30</option><option>60</option><option>120</option></select>
    <label>Frame range</label><input type="number" id="exF0" min="0" step="1" placeholder="từ" style="max-width:80px"><span class="mono">→</span><input type="number" id="exF1" min="0" step="1" placeholder="đến" style="max-width:80px"><span class="mono">trống = hết clip</span></div>
  <div class="row"><label>Tên animation</label><input type="text" id="exName" placeholder="để trống = giữ tên clip" style="flex:1">
    <label>Tên file gốc</label><input type="text" id="exBase" value="export" style="max-width:120px"></div>
  <div class="row"><label>Root Motion</label><select id="exRoot"><option value="keep" selected>Giữ nguyên</option><option value="inplace">Tại chỗ (giữ cao độ)</option><option value="none">Bỏ root motion</option></select>
    <label><input type="checkbox" id="exBake"> Bake Animation</label>
    <label><input type="checkbox" id="exTextures" checked> Kèm Materials/Textures</label></div>
  <div class="row"><label>Apply Transform</label><label>Scale</label><input type="number" id="exScale" value="1" min="0.1" max="10" step="0.1" style="max-width:70px">
    <label>Xoay Y</label><input type="number" id="exRotY" value="0" step="15" style="max-width:70px"><span class="mono">°</span>
    <label>Tịnh tiến</label><input type="text" id="exTranslate" value="0,0,0" placeholder="x,y,z" style="max-width:110px"></div>
  <div class="row"><label>Clip</label><select id="exClip" style="flex:1"></select></div>

  <h3>3 · Export Validation (§14.3) + Tương thích Blender (§13.2)</h3>
  <div class="btns"><button class="btn sec" id="exValidate">✓ Kiểm validation trước khi xuất</button>
    <button class="btn sec" id="exCompat">🧩 Kiểm tương thích Blender pipeline</button></div>
  <div id="exValidOut"></div>

  <h3>4 · Xuất 1 clip</h3>
  <div class="btns"><button class="btn" data-ex="fbx">⬇ FBX</button>
    <button class="btn" data-ex="glb">⬇ GLB</button>
    <button class="btn" data-ex="gltf">⬇ glTF (JSON + .bin)</button>
    <button class="btn" data-ex="bvh">⬇ BVH</button>
    <button class="btn" data-ex="animjson">⬇ Animation JSON</button>
    <button class="btn" data-ex="skeleton">⬇ Skeleton Data</button>
    <button class="btn" data-ex="motion">⬇ Motion Data (JSON)</button>
    <button class="btn" data-ex="motioncsv">⬇ Motion Data (CSV)</button>
    <button class="btn" data-ex="rootmotion">⬇ Root Motion (JSON)</button>
    <button class="btn sec" id="exUsd" disabled title="Chưa có writer USD trong repo">⬇ USD — CHƯA CÓ</button></div>
  <div id="exOut"></div>
  <div id="exVerifyOut"></div>

  <h3>5 · Xuất nhiều clip: riêng từng file / nối Full Sequence</h3>
  <div id="exClipList" class="mono" style="max-height:140px;overflow:auto"></div>
  <div class="row"><label>Định dạng</label><select id="exBatchFmt"><option value="fbx">FBX</option><option value="glb">GLB</option><option value="bvh" selected>BVH</option><option value="animjson">Animation JSON</option></select>
    <button class="btn" id="exBatchOne">⬇ Xuất riêng từng clip</button>
    <button class="btn" id="exBatchSeq">⬇ Nối Full Sequence</button></div>
  <div id="exBatchOut"></div>

  <h3>6 · Export Selected Bones / Selected Animations (§15)</h3>
  <div class="row"><label>Xương chọn</label><input type="text" id="exBones" placeholder="vd: Hips, LeftArm, LeftForeArm" style="flex:1">
    <label>Định dạng</label><select id="exBoneFmt"><option value="bvh" selected>BVH (chỉ ghi xương chọn)</option><option value="glb">GLB (xương khác về nghỉ)</option><option value="fbx">FBX (xương khác về nghỉ)</option><option value="animjson">Animation JSON</option></select>
    <button class="btn sec" id="exBoneGo">⬇ Xuất xương đã chọn</button></div>
  <div class="row"><label>Clip chọn (tên, cách nhau bằng dấu phẩy)</label><input type="text" id="exAnims" placeholder="vd: Walk, Run" style="flex:1">
    <button class="btn sec" id="exAnimGo">⬇ Xuất clip đã chọn</button></div>
  <div id="exSelOut"></div>

  <h3>7 · Lịch sử xuất (phiên này — chỉ metadata, không lưu nội dung file)</h3>
  <div id="exHist"><div class="note">Chưa xuất file nào trong phiên này.</div></div>
  <div class="row"><button class="btn sec" id="exClearHist">🗑 Xoá lịch sử</button></div>

  <h3>8 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="exSelf">✓ Chạy tự kiểm (EXPORTX.selfCheck)</button></div>
  <div class="mono" id="exSelfOut" style="white-space:pre-wrap"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ---- trạng thái ---- */
  const out = (id, h) => { $(id).innerHTML = h; };
  const esc = A.esc;
  const needClip = () => {
    if (!S.target) { out('exOut', 'Chưa có rig đích — mở model ở tab 2 hoặc chờ nhân vật chuẩn tải xong.'); return null; }
    const v = $('exClip').value;
    const a = v === '__current__' ? S.anim : (S.clips || [])[+v];
    if (!a) { out('exOut', 'Chưa có clip — giải video ở tab 3 hoặc chọn clip mẫu.'); return null; }
    return a;
  };
  function readOpts() {
    const tr = ($('exTranslate').value || '0,0,0').split(',').map(s => parseFloat(s) || 0);
    return {
      fps: $('exFps').value ? +$('exFps').value : null,
      f0: $('exF0').value === '' ? null : Math.max(0, +$('exF0').value | 0),
      f1: $('exF1').value === '' ? null : Math.max(0, +$('exF1').value | 0),
      name: $('exName').value || null, base: $('exBase').value || 'export',
      rootMotion: $('exRoot').value, bake: $('exBake').checked,
      textures: $('exTextures').checked,
      transform: { scale: parseFloat($('exScale').value) || 1, rotYDeg: parseFloat($('exRotY').value) || 0, translate: tr },
    };
  }
  function showTarget() {
    const t = X.TARGETS[$('exTarget').value];
    $('exTargetNote').innerHTML = '<b>' + esc(t.label) + '</b> nhận: ' + t.formats.map(f => esc((X.FORMATS[f] || {}).label || f)).join(' · ') + '. ' + esc(t.note);
  }
  function showValid(v) {
    out('exValidOut', `<div class="note">Validation: <span class="st ${v.ok ? (v.warn ? 'WARN' : 'PASS') : 'FAIL'}">${v.ok ? (v.warn ? 'WARN' : 'PASS') : 'FAIL'}</span> — ${esc(v.verdict)}</div>` +
      '<table>' + v.checks.map(c => `<tr><td>${esc(c.name)}</td><td><span class="st ${c.st}">${c.st}</span></td><td class="mono">${esc(c.value)}</td><td>${esc(c.detail || '')}</td></tr>`).join('') + '</table>');
  }
  function showVerify(v, file) {
    if (!v) { $('exVerifyOut').innerHTML = ''; return; }
    out('exVerifyOut', `<div class="note">Đọc lại ${file ? '“' + esc(file) + '”' : 'file vừa xuất'}: khớp ${v.joints} · ` +
      (v.clips ? 'clip ' + (Array.isArray(v.clips) ? v.clips.map(c => esc(c.name || '') + ' ' + c.n + 'f').join(', ') : v.clips) + ' · ' : '') +
      (v.meshes != null ? 'mesh ' + v.meshes + ' · ' : '') +
      (v.textures != null ? 'texture ' + v.textures : '') + '</div>');
  }
  function renderHist() {
    const h = X.listHistory();
    $('exHist').innerHTML = h.length ? h.map(e => `<div class="clip"><span class="mono" style="flex:1;white-space:normal;word-break:break-all">${esc(e.file)}</span><button class="tbtn" data-del="${e.id}" title="Xoá">✕</button></div><div class="note" style="margin:2px 0 6px">${esc(e.format)} · ${esc(e.clip || '')} · ${(e.bytes / 1024).toFixed(1)} KB · ${new Date(e.time).toLocaleString('vi-VN')}</div>`).join('')
      : '<div class="note">Chưa xuất file nào trong phiên này.</div>';
  }
  function dlResult(r, fileOverride) {
    const file = fileOverride || r.file;
    if (r.format === 'gltf') { A.dl(r.json, r.file, 'application/json'); A.dl(r.bin, r.fileBin, 'application/octet-stream'); }
    else if (r.bytes) A.dl(r.bytes, file, (X.FORMATS[r.format] || {}).mime || 'application/octet-stream');
    else if (r.text) A.dl(r.text, file, (X.FORMATS[r.format] || {}).mime || 'text/plain');
    else return false;
    X.addHistory({ file, format: r.format, clip: (r.meta && r.meta.clips && r.meta.clips[0] && r.meta.clips[0].name) || '', bytes: r.byteLength || (r.text ? r.text.length : 0) });
    renderHist();
    return true;
  }
  async function doExport(format) {
    const anim = needClip(); if (!anim) return;
    const opts = readOpts();
    try {
      const v = X.validateExport(S.target, [anim], opts);
      showValid(v);
      if (!v.ok) { out('exOut', 'Validation FAIL — sửa lỗi ở bảng trên rồi xuất lại. File chưa được xuất.'); return; }
      const r = X.exportFormat(S.target, [anim], format, opts);
      if (!r.ok) { out('exOut', 'Xuất lỗi: ' + esc(r.reason || r.error || 'không rõ')); return; }
      dlResult(r);
      out('exOut', `Đã xuất <b>${esc(r.file)}</b>${r.format === 'gltf' ? ' + <b>' + esc(r.fileBin) + '</b>' : ''} — ${((r.byteLength || 0) / 1024).toFixed(1)} KB.` +
        (r.meta && r.meta.applied && r.meta.applied.length ? ' Đã áp: ' + esc(r.meta.applied.join('; ')) + '.' : ''));
      try {
        const back = await X.verifyFile(format === 'animjson' ? 'animjson' : format, r.bytes || r.text || r.json, {});
        showVerify(back, r.file);
      } catch (e) { $('exVerifyOut').innerHTML = '<div class="note">Đọc lại lỗi: ' + esc(e.message) + '</div>'; }
      A.log(`Xuất Pro ${format} ${r.file}`);
    } catch (e) { out('exOut', 'Xuất lỗi: ' + esc(e.message)); }
  }

  $('exTarget').onchange = showTarget;
  $('exUsd').onclick = () => {
    const u = X.exportUSD();
    out('exOut', `<div class="note">USD: <b>${u.status}</b> — ${esc(u.reason)}</div>`);
  };
  pane.querySelectorAll('[data-ex]').forEach(b => { b.onclick = () => doExport(b.dataset.ex); });
  $('exValidate').onclick = () => {
    const anim = needClip(); if (!anim) return;
    try { showValid(X.validateExport(S.target, [anim], readOpts())); }
    catch (e) { out('exValidOut', 'Kiểm lỗi: ' + esc(e.message)); }
  };
  $('exCompat').onclick = () => {
    const anim = needClip(); if (!anim) return;
    try {
      const c = X.blenderCompatibility(S.target, [anim], readOpts());
      out('exValidOut', '<table>' + c.items.map(i => `<tr><td>${esc(i.k)}</td><td>${esc(i.v)}</td><td><span class="st ${i.st}">${i.st}</span></td></tr>`).join('') + '</table>' +
        `<div class="note">${esc(c.pipeline)}</div>`);
    } catch (e) { out('exValidOut', 'Kiểm lỗi: ' + esc(e.message)); }
  };
  $('exBatchOne').onclick = async () => {
    if (!S.target) { out('exBatchOut', 'Chưa có rig đích.'); return; }
    const picked = [...document.querySelectorAll('.exClipCk:checked')].map(c => (S.clips || []).find(x => x.name === c.value)).filter(Boolean);
    if (!picked.length) { out('exBatchOut', 'Chưa tick clip nào.'); return; }
    const fmt = $('exBatchFmt').value, opts = readOpts();
    $('exBatchOne').disabled = true;
    let ok = 0; const fails = [];
    for (const c of picked) {
      try {
        const r = X.exportFormat(S.target, [c], fmt, opts);
        if (!r.ok) { fails.push(c.name + ': ' + (r.reason || r.error || '')); continue; }
        dlResult(r); ok++;
        await new Promise(res => setTimeout(res, 350));
      } catch (e) { fails.push(c.name + ': ' + e.message); }
    }
    $('exBatchOne').disabled = false;
    out('exBatchOut', `<div class="note">Đã xuất riêng ${ok}/${picked.length} clip (${fmt}).${fails.length ? ' Lỗi: ' + esc(fails.join('; ')) : ''}</div>`);
  };
  $('exBatchSeq').onclick = () => {
    if (!S.target) { out('exBatchOut', 'Chưa có rig đích.'); return; }
    const picked = [...document.querySelectorAll('.exClipCk:checked')].map(c => (S.clips || []).find(x => x.name === c.value)).filter(Boolean);
    if (picked.length < 2) { out('exBatchOut', 'Nối sequence cần tick ít nhất 2 clip.'); return; }
    const fmt = $('exBatchFmt').value, opts = readOpts();
    try {
      const r = X.exportSequence(S.target, picked, fmt, opts);
      if (!r.ok) { out('exBatchOut', 'Nối sequence lỗi: ' + esc(r.reason || r.error || '')); return; }
      dlResult(r);
      out('exBatchOut', `<div class="note">Đã xuất Full Sequence <b>${esc(r.file)}</b>: ${r.sequence.clips.map(esc).join(' + ')} = ${r.sequence.totalFrames} frame · nối lệch tối đa ${r.sequence.seamMaxDeg}°. ${esc(r.sequence.note)}</div>`);
    } catch (e) { out('exBatchOut', 'Nối sequence lỗi: ' + esc(e.message)); }
  };
  $('exBoneGo').onclick = () => {
    const anim = needClip(); if (!anim) return;
    const names = $('exBones').value.split(',').map(s => s.trim()).filter(Boolean);
    if (!names.length) { out('exSelOut', 'Nhập tên xương, cách nhau bằng dấu phẩy (vd: Hips, LeftArm).'); return; }
    try {
      const r = X.exportSelectedBones(S.target, anim, names, $('exBoneFmt').value, readOpts());
      if (!r.ok) { out('exSelOut', 'Xuất lỗi: ' + esc(r.reason || r.error || '')); return; }
      dlResult(r);
      out('exSelOut', `<div class="note">Đã xuất <b>${esc(r.file)}</b> — ${esc(r.note)}</div>`);
    } catch (e) { out('exSelOut', 'Xuất lỗi: ' + esc(e.message)); }
  };
  $('exAnimGo').onclick = () => {
    if (!S.target) { out('exSelOut', 'Chưa có rig đích.'); return; }
    const names = $('exAnims').value.split(',').map(s => s.trim()).filter(Boolean);
    if (!names.length) { out('exSelOut', 'Nhập tên clip, cách nhau bằng dấu phẩy.'); return; }
    try {
      const fmt = $('exBatchFmt').value;
      const r = X.exportSelectedAnims(S.target, names, fmt, readOpts());
      if (fmt === 'bvh') {
        let ok = 0;
        for (const one of r.results || []) { if (one.ok) { A.dl(one.text, one.file, 'text/plain'); ok++; } }
        out('exSelOut', `<div class="note">Đã xuất ${ok}/${(r.results || []).length} clip đã chọn (BVH).${r.missing && r.missing.length ? ' Không thấy clip: ' + esc(r.missing.join(', ')) : ''}</div>`);
      } else {
        if (!r.ok) { out('exSelOut', 'Xuất lỗi: ' + esc(r.reason || r.error || '')); return; }
        dlResult(r);
        out('exSelOut', `<div class="note">Đã xuất <b>${esc(r.file)}</b> với ${(r.meta && r.meta.clips ? r.meta.clips.length : 0)} clip đã chọn.${r.missing && r.missing.length ? ' Không thấy clip: ' + esc(r.missing.join(', ')) : ''}</div>`);
      }
    } catch (e) { out('exSelOut', 'Xuất lỗi: ' + esc(e.message)); }
  };
  $('exHist').onclick = e => {
    const delB = e.target.closest('[data-del]');
    if (delB) { X.removeHistory(+delB.dataset.del); renderHist(); }
  };
  $('exClearHist').onclick = () => { X.clearHistory(); renderHist(); };
  $('exSelf').onclick = () => {
    try {
      const r = X.selfCheck();
      $('exSelfOut').textContent = r.checks.map(c => `${c.st} · ${c.name} — ${c.value}${c.detail ? ' (' + c.detail + ')' : ''}`).join('\n')
        + `\nTỔNG: ${r.pass} PASS / ${r.fail} FAIL`;
    } catch (e) { $('exSelfOut').textContent = 'Tự kiểm lỗi: ' + e.message; }
  };

  function refreshClips() {
    const sel = $('exClip'), cur = sel.value;
    sel.innerHTML = `<option value="__current__">Clip đang phát${S.anim ? ' (' + esc(S.anim.name) + ')' : ''}</option>` +
      (S.clips || []).map((c, i) => `<option value="${i}">${esc(c.name)} (${c.n}f @ ${c.fps} fps)</option>`).join('');
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    $('exClipList').innerHTML = (S.clips || []).map(c =>
      `<label><input type="checkbox" class="exClipCk" value="${esc(c.name)}" checked> ${esc(c.name)} (${c.n}f @ ${c.fps} fps)</label>`).join('<br>') || '— chưa có clip —';
  }
  S.onAnim.push(refreshClips); S.onTarget.push(refreshClips);
  btn.addEventListener('click', () => setTimeout(refreshClips, 0));
  showTarget(); refreshClips(); renderHist();
})();
