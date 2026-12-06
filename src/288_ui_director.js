"use strict";
/* ===================================================================================
   288_ui_director.js — UI ANIMATION DIRECTOR (§17 MASTER — Đội 4, vòng aistudio)
   IIFE, tự mount panel #directorBox vào #aiMount trong pane #p-ai lúc khởi tạo
   (KHÔNG sửa shell, KHÔNG sửa CaRong.html). Logic ở 287_director.js
   (window.BVHAPP.DIRECTOR).

   Panel "Animation Director": nhập mô tả cảnh → phân tích 12 bước → bảng giai
   đoạn (clip thật + timing + transition) → ghép sequence từ clip đã bake →
   phát sequence → xuất JSON sequence. Mọi chỗ ghi rõ PROCEDURAL + NOT
   CONNECTED; giai đoạn không có clip thì ghi rõ "generator chưa sẵn sàng",
   không bịa clip. Nút to dùng được trên điện thoại; tránh ?. và ?? để chạy
   Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('aiMount') || !A.DIRECTOR) return;
  const K = A.DIRECTOR;
  const log = A.log, status = A.status;
  const esc = A.esc || (s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'));

  const state = { plan: null, built: null, animsById: null, validation: null };
  const host = $('aiMount');
  if (host.querySelector('#directorBox')) return;
  const box = document.createElement('div');
  box.id = 'directorBox';
  box.innerHTML =
    '<details class="sec" open><summary>Animation Director — cảnh → sequence (PROCEDURAL, §17)</summary><div>' +
    '<div class="note"><b>Chưa có model AI nào được kết nối</b> — Director chạy bằng prompt interpreter + library thật (12 clip võ hiệp 159, Pose Library 153, AIGEN 113). ' +
    'Generator vòng aigen (241+) chưa giao file nên giai đoạn nào không có clip trong library sẽ ghi rõ <b>generator chưa sẵn sàng</b>, không bịa clip. ' +
    'Sequence xuất ra là dữ liệu thật (clip + timing + transition đã tính), không phải mô tả chữ.</div>' +
    '<div class="row"><textarea id="drScene" rows="3" style="flex:1" placeholder="Mô tả 1 cảnh, VD: chibi võ hiệp chạy đến trước đối thủ, rút kiếm, 3 nhát chém, nhảy lùi, về tư thế thủ"></textarea></div>' +
    '<div class="row"><button class="btn" id="drPlan">Phân tích cảnh (12 bước)</button>' +
    '<button class="btn sec" id="drBuild">Ghép sequence từ clip thật</button>' +
    '<button class="btn sec" id="drPlay">Phát sequence</button>' +
    '<button class="btn sec" id="drExport">Xuất JSON sequence</button></div>' +
    '<div class="note" id="drNote">Chưa phân tích. Bấm "Phân tích cảnh" để xem bảng giai đoạn. "Ghép sequence" cần rig đang mở + 12 clip đã sinh (tab Pose → "Sinh 12 clip").</div>' +
    '<div id="drTable" style="overflow-x:auto"></div>' +
    '<div class="note" id="drValid">Chưa kiểm vật lý/tiếp xúc — cần anim thật (sau khi ghép sequence).</div>' +
    '</div></details>';
  host.appendChild(box);

  function phaseRow(p) {
    const clips = p.clips.length ? p.clips.map(c => esc(c.clipId) + ' (' + c.source + ', ' + c.frames + 'f)').join(' + ') : '—';
    const warn = p.status === 'generator-chua-san-sang' ? ' <b style="color:#c60">generator chưa sẵn sàng</b>' : (p.status === 'khong-nhan-dien-duoc' ? ' <b style="color:#c60">không nhận diện được</b>' : '');
    return '<tr><td>' + (p.index + 1) + '</td><td>' + esc(p.label) + '</td><td>' + esc(p.sourceText) + '</td><td>' + clips + warn + '</td>' +
      '<td>' + p.durationFrames + 'f (' + p.durationS + 's)' + (p.estimated ? ' *ước lượng' : '') + '</td></tr>';
  }
  function renderPlan(plan) {
    const rows = plan.phases.map(phaseRow).join('');
    const place = plan.sequence.placement.map(p =>
      '<tr><td>' + esc(p.clipId || 'placeholder') + '</td><td>' + esc(p.phaseKind) + '</td><td>' + p.startFrame + '–' + p.endFrame + '</td><td>' + p.startS + '–' + p.endS + 's</td><td>' + p.transitionInFrames + 'f</td></tr>').join('');
    const cams = plan.camera.shots.map(s => esc(s.shot) + ' @' + s.phaseKind).join(' · ');
    $('drTable').innerHTML =
      '<table class="tbl"><thead><tr><th>#</th><th>Giai đoạn</th><th>Mô tả</th><th>Clip (nguồn)</th><th>Thời lượng</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="note">Tổng: <b>' + plan.sequence.totalFrames + ' frame (' + plan.sequence.totalS + ' s @ ' + plan.sequence.fps + ' fps)</b> · ' +
      'Keyframe chính: ' + plan.keyframes.length + ' · Transition: ' + plan.transitions.length + ' crossfade · ' +
      'Camera: ' + esc(cams) + ' · Layer: base [' + plan.sequence.layers.base.join(', ') + '] / upper [' + plan.sequence.layers.upper.join(', ') + ']</div>' +
      '<table class="tbl"><thead><tr><th>Clip</th><th>Giai đoạn</th><th>Frame</th><th>Giây</th><th>Crossfade vào</th></tr></thead><tbody>' + place + '</tbody></table>';
    $('drNote').textContent = 'Đã phân tích: ' + plan.phases.length + ' giai đoạn, ' + plan.sequence.totalFrames + ' frame. ' +
      (plan.phases.some(p => p.status === 'generator-chua-san-sang') ? 'Có giai đoạn chờ generator (rút kiếm) — sequence vẫn ghép được, slot đó là placeholder ước lượng.' : 'Mọi giai đoạn đều có clip thật.');
  }
  function needSc() { const sc = S.target; if (!sc) { status('Chưa có rig — mở file GLB/BVH trước'); return null; } return sc; }
  function buildAnimsById(sc) {
    if (!A.CLIPSET12 || typeof A.CLIPSET12.buildAll !== 'function') return { ok: false, missing: ['thiếu CLIPSET12 (159) để sinh 12 clip thật'] };
    const r = A.CLIPSET12.buildAll(sc);
    if (!r.ok) return { ok: false, missing: ['sinh 12 clip lỗi: ' + (r.missing || []).join('; ')] };
    const map = new Map();
    r.clips.forEach(c => map.set(c.def.id, c.anim));
    return { ok: true, map, built: r.built };
  }

  $('drScene').value = K.SAMPLE_SCENE;
  $('drPlan').onclick = () => {
    try {
      const text = $('drScene').value.trim();
      if (!text) { status('Nhập mô tả cảnh trước'); return; }
      state.plan = K.planScene(text);
      state.built = null; state.validation = null;
      renderPlan(state.plan);
      $('drValid').textContent = 'Chưa kiểm vật lý/tiếp xúc — cần anim thật (sau khi ghép sequence).';
      log('Director: plan ' + state.plan.phases.length + ' giai đoạn, ' + state.plan.sequence.totalFrames + 'f');
    } catch (e) { status('Phân tích lỗi: ' + e.message); }
  };
  $('drBuild').onclick = () => {
    try {
      if (!state.plan) { status('Phân tích cảnh trước (nút "Phân tích cảnh")'); return; }
      const sc = needSc(); if (!sc) return;
      const b = buildAnimsById(sc);
      if (!b.ok) { status('Ghép lỗi: ' + b.missing.join('; ')); return; }
      state.animsById = b.map;
      const r = K.buildSequence(sc, state.plan, b.map);
      if (!r.ok) { status('Ghép lỗi: ' + r.missing.join('; ')); return; }
      state.built = r;
      const v = K.validateSequence(sc, state.plan, b.map);
      state.validation = v;
      const phys = v.physics.filter(p => p.balance && p.balance.minZmpMm != null).length;
      $('drValid').innerHTML = 'Đã ghép sequence: <b>' + r.frames + ' frame</b> (placement tính ' + r.expectedFrames + 'f — ' + (r.framesMatch ? 'khớp' : 'LỆCH, xem ghi chú') + '). ' +
        'Kiểm vật lý/tiếp xúc: ' + phys + '/' + v.physics.length + ' clip đo được cân bằng ZMP; chi tiết xem console (DIRECTOR.validateSequence). ' + (r.note ? esc(r.note) : '');
      $('drNote').textContent = 'Sequence đã ghép từ ' + b.built + ' clip thật (Clipset12). Bấm "Phát sequence" để xem, "Xuất JSON" để tải.';
      log('Director: buildSequence ' + r.frames + 'f, match=' + r.framesMatch);
    } catch (e) { status('Ghép lỗi: ' + e.message); }
  };
  $('drPlay').onclick = () => {
    try {
      if (!state.built || !state.built.anim) { status('Chưa có sequence đã ghép — bấm "Ghép sequence" trước'); return; }
      const anim = state.built.anim;
      if (typeof A.setAnim === 'function') A.setAnim(anim); else S.anim = anim;
      S.frame = 0; S.playing = true;
      const b = $('bPlay'); if (b) b.textContent = '⏸';
      status('Đang phát sequence Director (' + anim.n + ' frame)');
    } catch (e) { status('Phát lỗi: ' + e.message); }
  };
  $('drExport').onclick = () => {
    try {
      if (!state.plan) { status('Phân tích cảnh trước'); return; }
      const ex = K.exportSequence(state.plan, { validation: state.validation, baked: state.built });
      const file = 'director-sequence.json';
      if (typeof A.dl === 'function') A.dl(ex.json, file, 'application/json');
      else { const blob = new Blob([ex.json], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file; document.body.appendChild(a); a.click(); a.remove(); }
      status('Đã xuất ' + file + ' (' + ex.bytes + ' byte, procedural, NOT CONNECTED)');
    } catch (e) { status('Xuất lỗi: ' + e.message); }
  };
  window.BVHAPP.DIRECTORUI = { boxId: 'directorBox', mountInfo: 'Panel #directorBox trong #aiMount (pane #p-ai). Global: window.BVHAPP.DIRECTORUI.' };
})();
