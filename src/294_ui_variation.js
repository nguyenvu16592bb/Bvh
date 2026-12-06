"use strict";
/* ===================================================================================
   294_ui_variation.js — UI VARIATION GENERATOR (§14, Đội 5 vòng MASTER).
   IIFE, tự mount panel #varbox vào #p-pose (sau #cmbox nếu có; fallback cuối
   #p-pose). Logic ở 293_variation.js (window.BVHAPP.VARIATION).

   Panel "Variation Generator": chọn clip nguồn (12 clip võ hiệp), chỉnh 12
   chiều biến thể (speed/timing/pose/intensity/attack/height/direction/
   root motion/loop/proportion/style/combo), nhập seed + prompt, sinh 1 biến
   thể hoặc batch 5/10/20/50/100; nút "Tái tạo" kiểm reproduce(seed) có cho
   đúng hash lần 1 không. Mọi biến thể đều PROCEDURAL trên clip thật — KHÔNG
   phải AI. Nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.VARIATION || !A.CLIPSET12) return;
  const K = A.VARIATION, CS = A.CLIPSET12;
  const log = A.log, status = A.status;
  const state = { source: null, last: null, batch: null };

  const host = $('p-pose');
  if (host.querySelector('#varbox')) return;
  const box = document.createElement('div');
  box.id = 'varbox';
  const clipOpts = CS.CLIPS.map(function (c) {
    return '<option value="' + A.esc(c.id) + '">' + c.num + ' · ' + A.esc(c.label) + '</option>';
  }).join('');
  const styleOpts = Object.keys(K.STYLE_PRESETS).map(function (s) {
    return '<option value="' + A.esc(s) + '">' + A.esc(K.STYLE_PRESETS[s].label) + '</option>';
  }).join('');
  function slider(id, label, min, max, step, val) {
    return '<div class="row"><label style="flex:1">' + label + ': <span id="' + id + 'V">' + val + '</span>' +
      '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" style="width:100%"></label></div>';
  }
  box.innerHTML =
    '<details class="sec" open><summary>Variation Generator — PROCEDURAL (§14 · Đội 5)</summary><div>' +
    '<div class="note">Tạo biến thể từ 1 chuyển động gốc bằng <b>PROCEDURAL parameter variation</b> trên clip thật — KHÔNG phải AI (model: NOT CONNECTED). ' +
    'Mỗi biến thể có <b>seed + model version + prompt + thông số + hash kết quả</b> để tái tạo đúng bằng nút "Tái tạo".</div>' +
    '<div class="row"><label>Clip nguồn: <select id="varClip">' + clipOpts + '</select></label>' +
    '<button class="btn sec" id="varLoad">Nạp clip nguồn</button> <span id="varSrcState">chưa nạp</span></div>' +
    slider('varSpeed', 'Tốc độ (×)', 0.5, 2, 0.05, 1) +
    slider('varTiming', 'Timing', -1, 1, 0.1, 0) +
    slider('varPose', 'Pose (lệch góc)', 0, 1, 0.1, 0) +
    slider('varIntensity', 'Cường độ', -1, 1, 0.1, 0) +
    slider('varAttack', 'Đòn đánh', -1, 1, 0.1, 0) +
    slider('varHeight', 'Chiều cao hông', -1, 1, 0.1, 0) +
    slider('varDirection', 'Hướng (°)', -180, 180, 5, 0) +
    slider('varRoot', 'Root motion (×)', 0, 2, 0.1, 1) +
    slider('varProportion', 'Tỉ lệ tay/chân', -1, 1, 0.1, 0) +
    '<div class="row"><label>Style preset: <select id="varStyle">' + styleOpts + '</select></label>' +
    '<label>Combo: <select id="varCombo"><option value="1">1 clip</option><option value="2">2 clip</option><option value="3">3 clip</option></select></label>' +
    '<label><input type="checkbox" id="varLoop"> Loop</label></div>' +
    '<div class="row"><label>Seed: <input id="varSeed" value="seed-1" style="width:110px"></label>' +
    '<label>Prompt: <input id="varPrompt" value="" placeholder="mô tả biến thể" style="flex:1"></label></div>' +
    '<div class="row"><button class="btn" id="varGen">Sinh 1 biến thể</button>' +
    '<button class="btn sec" id="varRepro">Tái tạo (kiểm hash)</button>' +
    '<label>Batch: <select id="varBatchN"><option>5</option><option>10</option><option>20</option><option>50</option><option>100</option></select></label>' +
    '<button class="btn sec" id="varBatch">Chạy batch</button></div>' +
    '<div id="varOut" style="font-size:12px">Chưa sinh biến thể.</div>' +
    '<pre id="varManifest" style="font-size:11px;white-space:pre-wrap;max-height:260px;overflow:auto"></pre>' +
    '</div></details>';
  const after = host.querySelector('#cmbox');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  ['varSpeed', 'varTiming', 'varPose', 'varIntensity', 'varAttack', 'varHeight', 'varDirection', 'varRoot', 'varProportion'].forEach(function (id) {
    $(id).oninput = function () { $(id + 'V').textContent = $(id).value; };
  });
  function readParams() {
    return {
      speed: +$('varSpeed').value, timing: +$('varTiming').value, pose: +$('varPose').value,
      intensity: +$('varIntensity').value, attack: +$('varAttack').value, height: +$('varHeight').value,
      direction: +$('varDirection').value, rootMotion: +$('varRoot').value, proportion: +$('varProportion').value,
      style: $('varStyle').value, combo: +$('varCombo').value, loop: $('varLoop').checked ? 1 : 0,
    };
  }
  $('varLoad').onclick = function () {
    const r = K.sourceTrackFromClip($('varClip').value);
    if (!r.ok) { $('varSrcState').textContent = 'lỗi: ' + (r.missing || []).join('; '); return; }
    state.source = r.track;
    $('varSrcState').textContent = 'đã nạp: ' + r.track.clipId + ' · ' + r.track.n + 'f @ ' + r.track.fps + 'fps';
    status('Variation: đã nạp clip nguồn ' + r.track.clipId);
  };
  $('varGen').onclick = function () {
    if (!state.source) { $('varOut').textContent = 'Nạp clip nguồn trước đã.'; return; }
    const r = K.generate(state.source, readParams(), $('varSeed').value, $('varPrompt').value);
    if (!r.ok) { $('varOut').textContent = 'Lỗi: ' + (r.missing || []).join('; '); return; }
    state.last = r;
    $('varOut').innerHTML = 'Biến thể: <b>' + r.track.n + 'f</b> (gốc ' + state.source.frames.length + 'f) · hash <b>' + r.manifest.outputHash + '</b> · seed ' + A.esc(r.manifest.seed) + ' · model ' + r.manifest.modelVersion;
    $('varManifest').textContent = JSON.stringify(r.manifest, null, 2);
    status('Variation: đã sinh biến thể hash ' + r.manifest.outputHash);
  };
  $('varRepro').onclick = function () {
    if (!state.last || !state.source) { $('varOut').textContent = 'Sinh 1 biến thể trước đã.'; return; }
    const rep = K.reproduce(state.last.manifest, state.source);
    $('varOut').innerHTML = rep.ok
      ? (rep.match ? '<b>REPRODUCE KHỚP</b> — hash ' + rep.hash + ' = lần 1 (tái tạo được)' : '<b>REPRODUCE LỆCH</b> — hash ' + rep.hash + ' ≠ ' + rep.expectedHash)
      : 'Lỗi tái tạo: ' + (rep.missing || []).join('; ');
    log('VARIATION reproduce: ' + (rep.ok && rep.match ? 'KHỚP ' + rep.hash : 'LỆCH'));
  };
  $('varBatch').onclick = function () {
    if (!state.source) { $('varOut').textContent = 'Nạp clip nguồn trước đã.'; return; }
    const n = +$('varBatchN').value;
    const t0 = Date.now();
    const b = K.batch(state.source, n, $('varSeed').value + '-batch', $('varPrompt').value);
    if (!b.ok) { $('varOut').textContent = 'Lỗi batch: ' + (b.missing || []).join('; '); return; }
    state.batch = b;
    const rows = b.items.slice(0, 10).map(function (it) {
      return '<tr><td>' + it.index + '</td><td>' + A.esc(it.seed) + '</td><td>' + it.track.n + 'f</td><td>' + it.manifest.outputHash + '</td></tr>';
    }).join('');
    $('varOut').innerHTML = 'Batch <b>' + b.count + '</b> biến thể · ' + b.distinctHashes + ' hash khác nhau · ' + (Date.now() - t0) + ' ms' +
      (b.count > 10 ? ' (hiện 10 dòng đầu)' : '') +
      '<table style="width:100%;border-collapse:collapse"><tr><th>#</th><th>Seed</th><th>Frame</th><th>Hash</th></tr>' + rows + '</table>';
    $('varManifest').textContent = b.note;
    status('Variation: batch ' + b.count + ' xong, ' + b.distinctHashes + ' hash khác nhau');
  };
})();
