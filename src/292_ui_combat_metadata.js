"use strict";
/* ===================================================================================
   292_ui_combat_metadata.js — UI COMBAT METADATA (§12, Đội 5 vòng MASTER).
   IIFE, tự mount panel #cmbox vào #p-pose (sau #cs12box nếu có; fallback cuối
   #p-pose). Logic ở 291_combat_metadata.js (window.BVHAPP.COMBATMETA).

   Panel "Combat Metadata": bảng 12 clip với startup/active/recovery đo thật,
   nút đo lại, xem chi tiết 1 clip (hitbox / weapon trail / events / combo /
   cancel window / damage timing), nút tải JSON sidecar từng clip + tất cả.
   Ghi rõ: FBX/GLB KHÔNG chứa event tùy chỉnh — JSON sidecar đi kèm khi export.
   Mọi số đều procedural từ keyframe thật — KHÔNG phải AI.
   Nút to dùng được trên điện thoại; tránh ?. và ?? để chạy Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.COMBATMETA) return;
  const K = A.COMBATMETA;
  const log = A.log, status = A.status;
  const state = { all: null, detail: null };

  const host = $('p-pose');
  if (host.querySelector('#cmbox')) return;
  const box = document.createElement('div');
  box.id = 'cmbox';
  box.innerHTML =
    '<details class="sec" open><summary>Combat Metadata — PROCEDURAL (§12 · Đội 5)</summary><div>' +
    '<div class="note">Schema metadata chiến đấu cho 12 clip võ hiệp: <b>startup / active / recovery</b> đo thật từ keyframe ' +
    '(vận tốc tay kiếm, active = ≥ 50% cực đại), <b>root motion, hitbox, weapon trail, events, combo next, cancel window, damage timing</b>. ' +
    'Lưu dạng <b>JSON sidecar riêng kèm clip</b> — FBX/GLB <b>KHÔNG</b> tự hỗ trợ mọi event tùy chỉnh nên metadata không nhét vào FBX/GLB. ' +
    'Mọi số đều <b>PROCEDURAL</b> — KHÔNG phải AI (model: NOT CONNECTED).</div>' +
    '<div class="row"><button class="btn" id="cmMeasure">Đo metadata 12 clip</button>' +
    '<button class="btn sec" id="cmDownloadAll">Tải 12 JSON sidecar</button></div>' +
    '<div class="row"><label>Clip: <select id="cmClip"></select></label>' +
    '<button class="btn sec" id="cmDetail">Xem chi tiết</button>' +
    '<button class="btn sec" id="cmDownloadOne">Tải JSON clip này</button></div>' +
    '<div id="cmTable" style="font-size:12px">Chưa đo. Bấm "Đo metadata 12 clip".</div>' +
    '<pre id="cmDetailBox" style="font-size:11px;white-space:pre-wrap;max-height:320px;overflow:auto"></pre>' +
    '<div class="note" id="cmNote"></div>' +
    '</div></details>';
  const after = host.querySelector('#cs12box');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  function esc(s) { return A.esc(String(s == null ? '' : s)); }
  function download(name, text) {
    const blob = new Blob([text], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }
  function renderTable() {
    const all = state.all;
    const sel = $('cmClip');
    if (!all || !all.ok) { $('cmTable').textContent = 'Chưa đo hoặc đo lỗi.'; return; }
    sel.innerHTML = all.items.map(function (it) {
      return '<option value="' + esc(it.clipId) + '">' + esc(it.meta.clipName) + ' (' + esc(it.meta.clipNameVi) + ')</option>';
    }).join('');
    let html = '<table style="width:100%;border-collapse:collapse"><tr><th style="text-align:left">Clip</th><th>Startup</th><th>Active</th><th>Recovery</th><th>Hit</th><th>RootXZ</th></tr>';
    for (const it of all.items) {
      const m = it.meta;
      if (m.combat) {
        const p = m.phases;
        html += '<tr><td>' + esc(m.clipName) + '</td><td>' + p.startupFrames + 'f</td><td>' + p.activeFrames + 'f</td><td>' + p.recoveryFrames + 'f</td><td>f' + p.hitFrame + '</td><td>' + m.rootMotion.travelXZMm + ' mm</td></tr>';
      } else {
        html += '<tr><td>' + esc(m.clipName) + '</td><td colspan="4" style="color:var(--muted,#888)">không combat</td><td>' + m.rootMotion.travelXZMm + ' mm</td></tr>';
      }
    }
    html += '</table>';
    $('cmTable').innerHTML = html;
    $('cmNote').textContent = 'Đã đo ' + all.built + '/' + all.total + ' clip. 3 clip combat (Attack 01–03) có đủ pha + hitbox + combo; 9 clip còn lại chỉ có root motion + events hình tay. Xuất FBX/GLB: tải kèm file JSON sidecar cùng tên clip.';
  }
  $('cmMeasure').onclick = function () {
    try {
      state.all = K.buildAll();
      if (!state.all.ok) { $('cmTable').textContent = 'Đo lỗi: ' + (state.all.missing || []).join('; '); status('Combat Metadata: đo lỗi'); return; }
      renderTable();
      status('Combat Metadata: đã đo ' + state.all.built + '/12 clip');
      log('COMBATMETA: buildAll ' + state.all.built + '/12');
    } catch (e) { $('cmTable').textContent = 'Lỗi: ' + e.message; }
  };
  $('cmDetail').onclick = function () {
    if (!state.all || !state.all.ok) { $('cmDetailBox').textContent = 'Đo metadata trước đã.'; return; }
    const id = $('cmClip').value;
    const it = state.all.items.filter(function (x) { return x.clipId === id; })[0];
    if (!it) return;
    $('cmDetailBox').textContent = K.toSidecar(it.meta);
    state.detail = it.meta;
  };
  $('cmDownloadOne').onclick = function () {
    if (!state.all || !state.all.ok) { status('Đo metadata trước đã'); return; }
    const id = $('cmClip').value;
    const it = state.all.items.filter(function (x) { return x.clipId === id; })[0];
    if (!it) return;
    download(K.sidecarFilename(it.meta), K.toSidecar(it.meta));
    status('Đã tải ' + K.sidecarFilename(it.meta));
  };
  $('cmDownloadAll').onclick = function () {
    try {
      const ex = K.exportSidecars();
      if (!ex.ok) { status('Xuất sidecar lỗi'); return; }
      for (const f of ex.files) download(f.filename, f.json);
      status('Đã tải ' + ex.count + ' JSON sidecar (kèm FBX/GLB khi export — xem ghi chú)');
      log('COMBATMETA: ' + ex.note);
    } catch (e) { status('Lỗi tải sidecar: ' + e.message); }
  };
})();
