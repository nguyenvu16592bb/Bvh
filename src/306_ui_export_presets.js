"use strict";
/* 306_ui_export_presets.js — giao diện tab "📦 Preset Xuất (§22)" (Đội 7, vòng MASTER)
   IIFE, tạo tab + pane bằng JS, không sửa shell/CSS layout (mẫu 110_ui_export.js).
   Mọi xuất qua EXPORTPRESET (305) → EXPORTX (109) → writer đã có. Preset/format
   NOT SUPPORTED hiển thị nút TẮT kèm lý do — không giả vờ xuất được.
   Validation preset chạy trước mỗi lần xuất; file xuất kèm JSON motion metadata
   khi preset yêu cầu; lịch sử chỉ lưu metadata phiên này. */
(() => {
  const A = window.BVHAPP; if (!A || !A.EXPORTPRESET || !A.EXPORTX) return;
  const P = A.EXPORTPRESET, X = A.EXPORTX, S = A.S, $ = id => document.getElementById(id);
  if ($('p-exportpreset')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const btn = document.createElement('button');
  btn.dataset.t = 'exportpreset'; btn.textContent = '📦 Preset Xuất';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const presets = P.listPresets();
  const sup = presets.filter(p => p.supported), unsup = presets.filter(p => !p.supported);
  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-exportpreset';
  pane.innerHTML = `
  <h3>📦 Export Presets (§22) — Blender / Three.js / Unity / Unreal / Generic</h3>
  <div class="note">Lớp preset mỏng trên lõi export đã có (109): mỗi preset = bộ tham số + validation riêng (skeleton, hierarchy, clip, duration, FPS, root motion, skinning, texture, material, scale, axis, playback). Xuất kèm JSON motion metadata khi preset yêu cầu. <b>Format/preset nào backend chưa hỗ trợ thì ghi NOT SUPPORTED, nút tắt kèm lý do — không claim.</b></div>

  <h3>1 · Preset</h3>
  <div class="row"><label>Preset đích</label><select id="xpPreset" style="flex:1">
    ${sup.map(p => `<option value="${p.id}">${p.label} — ${p.formats.join('/').toUpperCase()}</option>`).join('')}
  </select></div>
  <div class="note" id="xpPresetNote"></div>
  <div class="row"><label>Định dạng</label><select id="xpFormat" style="flex:1"></select>
    <label><input type="checkbox" id="xpMeta" checked> Kèm JSON motion metadata</label></div>

  <h3>2 · Tham số preset (ghi đè mặc định của preset)</h3>
  <div class="row"><label>FPS</label><select id="xpFps"><option value="" selected>Giữ fps clip</option><option>24</option><option>30</option><option>60</option></select>
    <label>Root Motion</label><select id="xpRoot"><option value="keep" selected>Giữ nguyên</option><option value="inplace">Tại chỗ (giữ cao độ)</option><option value="none">Bỏ root motion</option></select>
    <label><input type="checkbox" id="xpBake"> Bake Animation</label>
    <label><input type="checkbox" id="xpTextures" checked> Kèm Materials/Textures</label></div>
  <div class="row"><label>Scale</label><input type="number" id="xpScale" value="1" min="0.01" max="100" step="0.1" style="max-width:70px">
    <label>Tên file gốc</label><input type="text" id="xpBase" value="export" style="max-width:120px">
    <label>Clip</label><select id="xpClip" style="flex:1"></select></div>
  <div class="row"><label>Tên animation</label><input type="text" id="xpName" placeholder="để trống = giữ tên clip" style="flex:1"></div>

  <h3>3 · Validation preset + trạng thái FPS/FBX (T17)</h3>
  <div class="btns"><button class="btn sec" id="xpValidate">✓ Kiểm validation preset trước khi xuất</button></div>
  <div id="xpValidOut"></div>
  <div id="xpFpsFix" class="note"></div>

  <h3>4 · Xuất theo preset</h3>
  <div class="btns"><button class="btn" id="xpGo">⬇ Xuất theo preset</button>
    <button class="btn sec" id="xpVerify">↻ Đọc lại file vừa xuất</button></div>
  <div id="xpOut"></div>
  <div id="xpVerifyOut"></div>

  <h3>5 · Format chưa hỗ trợ (NOT SUPPORTED — không xuất được)</h3>
  <div id="xpUnsup"></div>

  <h3>6 · Lịch sử xuất preset (phiên này — chỉ metadata)</h3>
  <div id="xpHist"><div class="note">Chưa xuất file nào trong phiên này.</div></div>
  <div class="row"><button class="btn sec" id="xpClearHist">🗑 Xoá lịch sử</button></div>

  <h3>7 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="xpSelf">✓ Chạy tự kiểm (EXPORTPRESET.selfCheck)</button></div>
  <div class="mono" id="xpSelfOut" style="white-space:pre-wrap"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ---- trạng thái ---- */
  const out = (id, h) => { $(id).innerHTML = h; };
  const esc = A.esc;
  let lastResult = null;
  function showPreset() {
    const p = P.getPreset($('xpPreset').value);
    $('xpPresetNote').innerHTML = '<b>' + esc(p.label) + '</b> — ' + esc(p.note) +
      '<br>Định dạng: ' + p.formats.map(f => esc((X.FORMATS[f] || {}).label || f)).join(' · ') +
      ' · Đơn vị: ' + esc(p.rules.unit) + ' · Trục: ' + esc(p.rules.axis) +
      ' · Tối đa ' + p.rules.maxDurationSec + ' s/clip.';
    $('xpFormat').innerHTML = p.formats.map(f => `<option value="${f}">${esc((X.FORMATS[f] || {}).label || f)}</option>`).join('');
    $('xpBake').checked = !!p.defaults.bake;
    const f = P.fpsFixStatus();
    $('xpFpsFix').innerHTML = 'FPS/FBX (T17): <b>' + esc(f.status) + '</b> — ' + esc(f.note);
  }
  function showUnsup() {
    out('xpUnsup', '<table>' + unsup.map(p =>
      `<tr><td><b>${esc(p.label)}</b></td><td><span class="st FAIL">NOT SUPPORTED</span></td><td>${esc(p.note)}</td></tr>`).join('') + '</table>');
  }
  function showValid(v) {
    out('xpValidOut', `<div class="note">Validation preset <b>${esc(v.preset)}</b>: <span class="st ${v.ok ? (v.warn ? 'WARN' : 'PASS') : 'FAIL'}">${v.ok ? (v.warn ? 'WARN' : 'PASS') : 'FAIL'}</span> — ${esc(v.verdict)}</div>` +
      '<table>' + v.checks.map(c => `<tr><td>${esc(c.name)}</td><td><span class="st ${c.st}">${c.st}</span></td><td class="mono">${esc(c.value)}</td><td>${esc(c.detail || '')}</td></tr>`).join('') + '</table>');
  }
  function renderHist() {
    const h = P.listHistory();
    $('xpHist').innerHTML = h.length ? h.map(e => `<div class="clip"><span class="mono" style="flex:1;white-space:normal;word-break:break-all">${esc(e.file)}</span></div><div class="note" style="margin:2px 0 6px">${esc(e.presetLabel || e.preset || '')} · ${esc(e.format)} · ${esc(e.clip || '')} · ${(e.bytes / 1024).toFixed(1)} KB · ${new Date(e.time).toLocaleString('vi-VN')}</div>`).join('')
      : '<div class="note">Chưa xuất file nào trong phiên này.</div>';
  }
  function refreshClips() {
    const sel = $('xpClip');
    const cur = sel.value;
    const clips = (S.clips || []);
    sel.innerHTML = '<option value="__current__">Clip hiện tại' + (S.anim ? ' (' + esc(S.anim.name) + ')' : '') + '</option>' +
      clips.map((c, i) => `<option value="${i}">${esc(c.name)} — ${c.n}f @ ${c.fps}fps</option>`).join('');
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
  }
  function needClip() {
    if (!S.target) { out('xpOut', 'Chưa có rig đích — mở model ở tab 2 hoặc chờ nhân vật chuẩn tải xong.'); return null; }
    const v = $('xpClip').value;
    const a = v === '__current__' ? S.anim : (S.clips || [])[+v];
    if (!a) { out('xpOut', 'Chưa có clip — giải video ở tab 3 hoặc chọn clip mẫu.'); return null; }
    return a;
  }
  function readOpts() {
    return {
      format: $('xpFormat').value,
      fps: $('xpFps').value ? +$('xpFps').value : null,
      rootMotion: $('xpRoot').value, bake: $('xpBake').checked,
      textures: $('xpTextures').checked, base: $('xpBase').value || 'export',
      name: $('xpName').value || null, metadataJson: $('xpMeta').checked,
      transform: { scale: parseFloat($('xpScale').value) || 1, rotYDeg: 0, translate: [0, 0, 0] },
    };
  }
  function dlResult(r) {
    if (r.format === 'gltf') { A.dl(r.json, r.file, 'application/json'); A.dl(r.bin, r.fileBin, 'application/octet-stream'); }
    else if (r.bytes) A.dl(r.bytes, r.file, (X.FORMATS[r.format] || {}).mime || 'application/octet-stream');
    else if (r.text) A.dl(r.text, r.file, (X.FORMATS[r.format] || {}).mime || 'text/plain');
    else return false;
    if (r.metadata) A.dl(r.metadata.text, r.metadata.file, 'application/json');
    P.addHistory({ file: r.file, format: r.format, preset: r.preset, presetLabel: r.presetLabel,
      clip: (r.meta && r.meta.clips && r.meta.clips[0] && r.meta.clips[0].name) || '',
      bytes: r.byteLength || (r.text ? r.text.length : 0) });
    renderHist();
    return true;
  }
  async function doExport() {
    const anim = needClip(); if (!anim) return;
    const pid = $('xpPreset').value, opts = readOpts();
    try {
      const r = P.exportWithPreset(S.target, [anim], pid, opts);
      lastResult = r.ok ? r : null;
      if (!r.ok) {
        if (r.validation) showValid(r.validation);
        out('xpOut', 'Xuất lỗi: ' + esc(r.reason || r.error || 'không rõ'));
        return;
      }
      if (r.validation) showValid(r.validation);
      dlResult(r);
      out('xpOut', `Đã xuất <b>${esc(r.file)}</b>${r.format === 'gltf' ? ' + <b>' + esc(r.fileBin) + '</b>' : ''} — ${((r.byteLength || 0) / 1024).toFixed(1)} KB · preset <b>${esc(r.presetLabel)}</b>.` +
        (r.metadata ? ` Kèm metadata: <b>${esc(r.metadata.file)}</b> (${(r.metadata.byteLength / 1024).toFixed(1)} KB).` : ''));
      A.log(`Xuất preset ${pid} ${r.format} ${r.file}`);
    } catch (e) { out('xpOut', 'Xuất lỗi: ' + esc(e.message)); }
  }
  async function doVerify() {
    if (!lastResult) { out('xpVerifyOut', 'Chưa có file vừa xuất trong phiên này — xuất trước rồi đọc lại.'); return; }
    const r = lastResult;
    try {
      const back = await X.verifyFile(r.format, r.bytes || r.text || r.json, {});
      out('xpVerifyOut', `<div class="note">Đọc lại “${esc(r.file)}”: khớp ${back.joints} · ` +
        (back.clips ? 'clip ' + (Array.isArray(back.clips) ? back.clips.map(c => esc(c.name || '') + ' ' + c.n + 'f').join(', ') : back.clips) + ' · ' : '') +
        (back.meshes != null ? 'mesh ' + back.meshes + ' · ' : '') +
        (back.textures != null ? 'texture ' + back.textures : '') + '</div>');
    } catch (e) { out('xpVerifyOut', '<div class="note">Đọc lại lỗi: ' + esc(e.message) + '</div>'); }
  }

  $('xpPreset').onchange = showPreset;
  $('xpValidate').onclick = () => {
    const anim = needClip(); if (!anim) return;
    try { showValid(P.validatePreset(S.target, [anim], $('xpPreset').value, readOpts())); }
    catch (e) { out('xpValidOut', 'Kiểm lỗi: ' + esc(e.message)); }
  };
  $('xpGo').onclick = doExport;
  $('xpVerify').onclick = doVerify;
  $('xpClearHist').onclick = () => { P.clearHistory(); renderHist(); };
  $('xpSelf').onclick = () => {
    try {
      const r = P.selfCheck();
      $('xpSelfOut').textContent = r.pass + ' PASS / ' + r.fail + ' FAIL\n' +
        r.checks.map(c => '[' + c.st + '] ' + c.name + ' — ' + c.value).join('\n');
    } catch (e) { $('xpSelfOut').textContent = 'Tự kiểm lỗi: ' + e.message; }
  };
  // Làm mới danh sách clip mỗi khi mở tab (clip có thể đổi ở tab khác)
  btn.addEventListener('click', () => setTimeout(refreshClips, 0));
  showPreset();
  showUnsup();
  refreshClips();
})();
