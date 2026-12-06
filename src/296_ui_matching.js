"use strict";
/* ===================================================================================
   296_ui_matching.js — UI MOTION MATCHING & SEARCH (§13, Đội 5 vòng MASTER).
   IIFE, tự mount panel #mmbox vào #p-pose (sau #varbox nếu có; fallback cuối
   #p-pose). Logic ở 295_matching.js (window.BVHAPP.MATCHING).

   Panel "Motion Matching & Search": tìm kiếm text / pose clip hiện tại /
   clip tương tự / style / duration / speed / trajectory; hiển thị clip thật +
   điểm similarity đo được + lý do; nút kiểm duplicate + clustering.
   Ghi rõ: vector đặc trưng tính từ dữ liệu thật — KHÔNG phải embedding
   neural (chưa có model). Nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.MATCHING || !A.CLIPSET12) return;
  const K = A.MATCHING, CS = A.CLIPSET12;
  const log = A.log, status = A.status;

  const host = $('p-pose');
  if (host.querySelector('#mmbox')) return;
  const box = document.createElement('div');
  box.id = 'mmbox';
  const clipOpts = CS.CLIPS.map(function (c) {
    return '<option value="' + A.esc(c.id) + '">' + c.num + ' · ' + A.esc(c.label) + '</option>';
  }).join('');
  box.innerHTML =
    '<details class="sec" open><summary>Motion Matching &amp; Search — PROCEDURAL (§13 · Đội 5)</summary><div>' +
    '<div class="note">Tìm kiếm thư viện bằng <b>vector đặc trưng tính từ dữ liệu clip thật</b> (góc khớp + duration + root travel + vận tốc) — ' +
    '<b>KHÔNG phải embedding neural</b> (chưa có model — NOT CONNECTED). Kết quả luôn là clip/pose thật + điểm cosine đo được + lý do. ' +
    'Thư viện: 12 clip võ hiệp + pose library 153; 72 clip Hòa Thượng 2 chỉ index được dạng metadata (code/nhóm/frames) vì chưa có keyframe trong repo.</div>' +
    '<div class="row"><button class="btn" id="mmBuild">Xây index thư viện</button> <span id="mmIdxState">chưa xây</span></div>' +
    '<div class="row"><label>Text: <input id="mmText" value="chém ngang" style="width:150px"></label>' +
    '<button class="btn sec" id="mmSearchText">Tìm text</button></div>' +
    '<div class="row"><label>Pose của clip: <select id="mmPoseClip">' + clipOpts + '</select></label>' +
    '<button class="btn sec" id="mmSearchPose">Tìm theo pose</button>' +
    '<label>Clip tương tự: <select id="mmSimClip">' + clipOpts + '</select></label>' +
    '<button class="btn sec" id="mmSearchSim">Tìm tương tự</button></div>' +
    '<div class="row"><label>Style: <select id="mmStyle"><option value="combat">Combat / Võ hiệp</option><option value="locomotion">Locomotion / Di chuyển</option></select></label>' +
    '<button class="btn sec" id="mmSearchStyle">Tìm style</button>' +
    '<label>Duration ≈ <input id="mmDur" value="1.2" style="width:50px">s</label>' +
    '<button class="btn sec" id="mmSearchDur">Tìm duration</button></div>' +
    '<div class="row"><button class="btn sec" id="mmDup">Kiểm duplicate</button>' +
    '<button class="btn sec" id="mmCluster">Clustering k=3</button></div>' +
    '<div id="mmOut" style="font-size:12px">Chưa tìm kiếm.</div>' +
    '</div></details>';
  const after = host.querySelector('#varbox');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  function renderResults(title, results) {
    if (!results || !results.length) { $('mmOut').innerHTML = title + ': không có kết quả.'; return; }
    let html = '<b>' + A.esc(title) + '</b><table style="width:100%;border-collapse:collapse">' +
      '<tr><th style="text-align:left">Kết quả</th><th>Điểm</th><th style="text-align:left">Lý do</th></tr>';
    for (const r of results) {
      const e = r.entry;
      html += '<tr><td>' + A.esc(e.label) + (e.labelVi && e.labelVi !== e.label ? ' (' + A.esc(e.labelVi) + ')' : '') + ' <span style="color:var(--muted,#888)">[' + e.kind + ']</span></td>' +
        '<td>' + r.score + '</td><td style="font-size:11px">' + A.esc(r.reason) + '</td></tr>';
    }
    $('mmOut').innerHTML = html + '</table>';
  }
  $('mmBuild').onclick = function () {
    const r = K.buildIndex();
    $('mmIdxState').textContent = r.ok ? ('đã xây: ' + r.count + ' entry (' + r.clips + ' clip + ' + r.poses + ' pose)') : 'lỗi';
    status('Matching: index ' + r.count + ' entry');
    log('MATCHING buildIndex: ' + r.count + ' entry');
  };
  $('mmSearchText').onclick = function () {
    const r = K.search({ type: 'text', text: $('mmText').value }, 5);
    renderResults('Text "' + $('mmText').value + '"', r.ok ? r.results : []);
  };
  $('mmSearchPose').onclick = function () {
    if (!A.COMBATMETA) { $('mmOut').textContent = 'Cần COMBATMETA (291) để lấy pose clip.'; return; }
    const sm = A.COMBATMETA.sampleClipDef(CS.clipDef($('mmPoseClip').value), 30);
    if (!sm.ok) { $('mmOut').textContent = 'Lỗi lấy mẫu: ' + (sm.missing || []).join('; '); return; }
    const r = K.search({ type: 'pose', joints: meanPoseOf(sm.frames) }, 5);
    renderResults('Pose của ' + $('mmPoseClip').value + ' (pose trung bình clip)', r.ok ? r.results : []);
    function meanPoseOf(frames) {
      const joints = ['spine', 'chest', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R'];
      const out = {};
      for (const j of joints) {
        let sx = 0, sy = 0, sz = 0;
        for (const fr of frames) { const e = fr.joints[j] || [0, 0, 0]; sx += e[0]; sy += e[1]; sz += e[2]; }
        out[j] = [sx / frames.length, sy / frames.length, sz / frames.length];
      }
      return out;
    }
  };
  $('mmSearchSim').onclick = function () {
    const r = K.search({ type: 'clip', clipId: $('mmSimClip').value }, 5);
    renderResults('Clip tương tự ' + $('mmSimClip').value, r.ok ? r.results : []);
  };
  $('mmSearchStyle').onclick = function () {
    const r = K.search({ type: 'style', value: $('mmStyle').value }, 5);
    renderResults('Style ' + $('mmStyle').value, r.ok ? r.results : []);
  };
  $('mmSearchDur').onclick = function () {
    const r = K.search({ type: 'duration', value: +$('mmDur').value }, 5);
    renderResults('Duration ≈ ' + $('mmDur').value + 's', r.ok ? r.results : []);
  };
  $('mmDup').onclick = function () {
    const r = K.findDuplicates();
    $('mmOut').innerHTML = r.ok
      ? ('<b>Duplicate (cosine pose ≥ ' + r.threshold + '):</b> ' + (r.pairs.length ? r.pairs.map(function (p) { return A.esc(p.a) + ' ~ ' + A.esc(p.b) + ' (' + p.score + ')'; }).join('; ') : 'không có cặp trùng — 12 clip đều khác nhau'))
      : 'Lỗi: ' + (r.missing || []).join('; ');
  };
  $('mmCluster').onclick = function () {
    const r = K.cluster(3);
    $('mmOut').innerHTML = r.ok
      ? ('<b>Clustering k=3</b> (k-means xác định trên vector clip thật):<br>' + r.clusters.map(function (c) { return 'C' + c.id + ': ' + c.members.map(A.esc).join(', '); }).join('<br>'))
      : 'Lỗi: ' + (r.missing || []).join('; ');
  };
})();
