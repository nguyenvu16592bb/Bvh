"use strict";
/* ===================================================================================
   298_ui_style_transfer.js — UI STYLE TRANSFER (§15, Đội 5 vòng MASTER).
   IIFE, tự mount panel #stbox vào #p-pose (sau #mmbox nếu có; fallback cuối
   #p-pose). Logic ở 297_style_transfer.js (window.BVHAPP.STYLETX).

   Panel "Style Transfer": chọn clip nguồn + 1 trong 15 style + chỉnh 9
   control (exaggeration, joint flexibility, body weight, timing, spacing,
   acceleration, energy, silhouette, secondary motion); nút chuyển style +
   bảng verifyPreserved đo thật (root motion chênh mm, frame tiếp xúc,
   cosine pose tại key frame). Mọi chuyển đổi đều PROCEDURAL trên curve thật —
   KHÔNG phải model style-transfer (NOT CONNECTED). Nút to dùng được trên
   điện thoại; tránh ?. và ??.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.STYLETX || !A.CLIPSET12) return;
  const K = A.STYLETX, CS = A.CLIPSET12;
  const log = A.log, status = A.status;
  const state = { source: null, keys: null, last: null };

  const host = $('p-pose');
  if (host.querySelector('#stbox')) return;
  const box = document.createElement('div');
  box.id = 'stbox';
  const clipOpts = CS.CLIPS.map(function (c) {
    return '<option value="' + A.esc(c.id) + '">' + c.num + ' · ' + A.esc(c.label) + '</option>';
  }).join('');
  const styleOpts = K.STYLE_IDS.map(function (s) {
    return '<option value="' + A.esc(s) + '">' + A.esc(K.STYLES[s].label) + ' — ' + A.esc(K.STYLES[s].vi) + '</option>';
  }).join('');
  const CTRLS = [
    ['exaggeration', 'Exaggeration', 0, 1, 0.05],
    ['jointFlexibility', 'Joint flexibility', 0, 1, 0.05],
    ['bodyWeight', 'Body weight', 0, 1, 0.05],
    ['timing', 'Timing', -1, 1, 0.1],
    ['spacing', 'Spacing', -1, 1, 0.1],
    ['acceleration', 'Acceleration', -1, 1, 0.1],
    ['energy', 'Energy', 0, 1, 0.05],
    ['silhouette', 'Silhouette', 0, 1, 0.05],
    ['secondaryMotion', 'Secondary motion', 0, 1, 0.05],
  ];
  let slidersHtml = '';
  for (const c of CTRLS) {
    slidersHtml += '<div class="row"><label style="flex:1">' + c[1] + ': <span id="st' + c[0] + 'V">—</span>' +
      '<input type="range" id="st' + c[0] + '" min="' + c[2] + '" max="' + c[3] + '" step="' + c[4] + '" value="0" style="width:100%"></label></div>';
  }
  box.innerHTML =
    '<details class="sec" open><summary>Style Transfer — PROCEDURAL (§15 · Đội 5)</summary><div>' +
    '<div class="note">Chuyển style bằng <b>tham số procedural trên curve thật</b> — KHÔNG phải model style-transfer (NOT CONNECTED). ' +
    'Bảo toàn action / timing / root motion / contact / key pose quan trọng: key frame, hông và bàn chân không đổi; kiểm chứng bằng bảng đo sau mỗi lần chuyển.</div>' +
    '<div class="row"><label>Clip nguồn: <select id="stClip">' + clipOpts + '</select></label>' +
    '<button class="btn sec" id="stLoad">Nạp clip nguồn</button> <span id="stSrcState">chưa nạp</span></div>' +
    '<div class="row"><label>Style: <select id="stStyle">' + styleOpts + '</select></label>' +
    '<button class="btn sec" id="stPreset">Nạp preset style</button></div>' +
    slidersHtml +
    '<div class="row"><button class="btn" id="stApply">Chuyển style</button></div>' +
    '<div id="stOut" style="font-size:12px">Chưa chuyển style.</div>' +
    '</div></details>';
  const after = host.querySelector('#mmbox');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  for (const c of CTRLS) {
    $( 'st' + c[0]).oninput = function () { $('st' + c[0] + 'V').textContent = $('st' + c[0]).value; };
  }
  function loadPreset() {
    const id = $('stStyle').value;
    const ctrls = K.normalizeControls(id, null);
    for (const c of CTRLS) {
      $('st' + c[0]).value = ctrls[c[0]];
      $('st' + c[0] + 'V').textContent = ctrls[c[0]];
    }
  }
  $('stPreset').onclick = loadPreset;
  $('stStyle').onchange = loadPreset;
  loadPreset();
  $('stLoad').onclick = function () {
    const r = K.sourceTrackFromClip($('stClip').value);
    if (!r.ok) { $('stSrcState').textContent = 'lỗi: ' + (r.missing || []).join('; '); return; }
    state.source = r.track; state.keys = r.keys;
    $('stSrcState').textContent = 'đã nạp: ' + r.track.clipId + ' · ' + r.track.n + 'f · keys [' + r.keys.join(',') + ']';
    status('Style Transfer: đã nạp clip nguồn ' + r.track.clipId);
  };
  $('stApply').onclick = function () {
    if (!state.source) { $('stOut').textContent = 'Nạp clip nguồn trước đã.'; return; }
    const overrides = {};
    for (const c of CTRLS) overrides[c[0]] = +$('st' + c[0]).value;
    const r = K.applyStyle(state.source, $('stStyle').value, overrides, state.keys);
    if (!r.ok) { $('stOut').textContent = 'Lỗi: ' + (r.missing || []).join('; '); return; }
    const v = K.verifyPreserved(state.source, r.track, state.keys);
    state.last = r;
    let html = 'Style <b>' + A.esc(r.manifest.styleLabel) + '</b> → ' + r.track.n + 'f · key cosine thấp nhất <b>' + v.minKeyCosine + '</b> · root chênh <b>' + v.rootTravelDiffMm + ' mm</b><br>';
    html += '<table style="width:100%;border-collapse:collapse"><tr><th style="text-align:left">Kiểm bảo toàn</th><th>Kết quả</th><th style="text-align:left">Giá trị đo</th></tr>';
    for (const c of v.checks) {
      html += '<tr><td>' + A.esc(c.name) + '</td><td>' + (c.ok ? 'PASS' : 'FAIL') + '</td><td style="font-size:11px">' + A.esc(c.value) + '</td></tr>';
    }
    $('stOut').innerHTML = html + '</table>' + (v.ok ? 'Giữ đúng hành động gốc.' : 'CẢNH BÁO: có check FAIL — xem bảng.');
    status('Style Transfer: ' + r.manifest.styleLabel + ' — ' + (v.ok ? 'bảo toàn OK' : 'có FAIL'));
    log('STYLETX ' + r.manifest.styleLabel + ': verify ' + v.pass + '/' + (v.pass + v.fail));
  };
})();
