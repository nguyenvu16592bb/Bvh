"use strict";
/* ===================================================================================
   160_ui_clipset12.js — UI BỘ 12 CLIP VÕ HIỆP (Đội 7), tab Pose (#p-pose).
   IIFE, tự mount panel #cs12box vào #p-pose lúc khởi tạo (KHÔNG sửa shell,
   KHÔNG sửa CaRong.html). Logic ở 159_clipset12.js (window.BVHAPP.CLIPSET12).

   Panel "12 Clip Võ Hiệp": danh sách 12 clip (phát từng clip, nhãn
   Loop/One-shot), bật/tắt Root Motion, trạng thái Foot Lock, nút gắn kiếm
   (prop WEAPONS 74), nút xuất GLB 12 clip. Mọi clip đều ghi rõ PROCEDURAL
   (key-pose → IK Fix B → nội suy) — KHÔNG phải mocap, KHÔNG phải AI thật.
   Phát clip qua A.setAnim + S.playing; clip one-shot dừng ở frame cuối bằng
   hook S.hooks (app transport mặc định lặp lại — xem ghi chú trong code).
   Nút to dùng được trên điện thoại; tránh ?. và ?? để chạy Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.CLIPSET12) return;
  const K = A.CLIPSET12;
  const log = A.log, status = A.status;
  const fmtMm = v => (v == null ? '—' : (+v).toFixed(1) + ' mm');
  const fmtDeg = v => (v == null ? '—' : (+v).toFixed(1) + '°');
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };

  const state = { built: null, table: null, currentId: null, rootMotion: true, sword: false, oneShotHook: null };

  /* ---------- dựng panel ---------- */
  const host = $('p-pose');
  if (host.querySelector('#cs12box')) return;
  const box = document.createElement('div');
  box.id = 'cs12box';
  const rowsHtml = K.CLIPS.map(c =>
    '<div class="row" data-cs12="' + c.id + '" style="align-items:center">' +
    '<button class="btn" data-play="' + c.id + '" style="min-width:118px;text-align:left">' + c.num + ' · ' + A.esc(c.label) + '</button>' +
    '<span class="tag">' + (c.kind === 'loop' ? 'Loop' : 'One-shot') + '</span>' +
    '<span data-m="' + c.id + '" style="flex:1;font-size:12px;color:var(--muted,#888)">chưa sinh</span></div>').join('');
  box.innerHTML =
    '<details class="sec" open><summary>12 Clip Võ Hiệp — PROCEDURAL (Đội 7)</summary><div>' +
    '<div class="note">Bộ 12 clip võ hiệp trên <b>1 Master Rig</b> (' + A.esc(K.RIG.file) + ', ' + K.RIG.joints + ' joints). ' +
    'Sinh bằng <b>PROCEDURAL</b> (key-pose → IK Fix B → nội suy + crossfade) — <b>KHÔNG phải mocap, KHÔNG phải AI thật</b>. ' +
    'Idle = đứng thở, KHÔNG đứng tấn. Tay đổi hình trong đòn (mở khi vung, khép lúc tiếp xúc, 3–8 frame).</div>' +
    '<div class="row"><button class="btn" id="cs12Build">Sinh 12 clip</button>' +
    '<button class="btn sec" id="cs12Sword">Gắn kiếm (tay phải)</button>' +
    '<button class="btn sec" id="cs12Export">Xuất GLB 12 clip</button></div>' +
    '<div class="row"><label><input type="checkbox" id="cs12Root" checked> Root Motion (bật = giữ dịch hông XZ; tắt = khóa tại chỗ)</label></div>' +
    '<div class="row"><label><input type="checkbox" id="cs12FootLock" checked> Foot Lock — kiểm tra chống trượt chân (đo + kẹp sàn)</label> <span id="cs12FootLockState">—</span></div>' +
    '<div class="row"><b>Clip đang phát:</b> <span id="cs12Now">—</span></div>' +
    rowsHtml +
    '<div class="note" id="cs12Note">Chưa sinh clip. Bấm "Sinh 12 clip" trên rig đang mở (khuyên dùng rig mẫu walk_mixamo.glb — 27 joints).</div>' +
    '</div></details>';
  const after = host.querySelector('#apbox') || host.querySelector('#czbox');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  /* ---------- helpers ---------- */
  function animForPlay(builtClip) {
    const sc = S.target;
    if (!state.rootMotion) { const r = K.applyRootMotionMode(sc, builtClip.anim, false); return r.ok ? r.anim : builtClip.anim; }
    return builtClip.anim;
  }
  function stopOneShotHook() {
    if (state.oneShotHook && Array.isArray(S.hooks)) { const i = S.hooks.indexOf(state.oneShotHook); if (i >= 0) S.hooks.splice(i, 1); }
    state.oneShotHook = null;
  }
  function playClip(id) {
    const sc = needSc(); if (!sc || !state.built) return;
    const bc = state.built.clips.find(r => r.ok && r.def.id === id);
    if (!bc) { status('Chưa có clip ' + id + ' — bấm "Sinh 12 clip" trước'); return; }
    stopOneShotHook();
    const anim = animForPlay(bc);
    try {
      if (typeof A.setAnim === 'function') A.setAnim(anim); else S.anim = anim;
      S.frame = 0; S.playing = true;
      const bp = $('bPlay'); if (bp) bp.textContent = '❚❚';
      // App transport mặc định lặp lại mọi clip (12_ui.js:195: frame > n-1 → frame = 0).
      // Clip one-shot dừng ở frame cuối bằng hook này (tự gỡ khi phát clip khác).
      if (bc.def.kind === 'oneshot' && Array.isArray(S.hooks)) {
        const hook = f => { if (S.anim === anim && f >= anim.n - 1) { S.playing = false; const b = $('bPlay'); if (b) b.textContent = '▶'; stopOneShotHook(); } };
        state.oneShotHook = hook; S.hooks.push(hook);
      }
      state.currentId = id;
      $('cs12Now').textContent = bc.def.num + ' ' + bc.def.label + ' (' + bc.def.vi + ') · ' + anim.n + 'f @ ' + anim.fps + 'fps · ' + (bc.def.kind === 'loop' ? 'Loop' : 'One-shot') + (state.rootMotion ? ' · Root Motion BẬT' : ' · Root Motion TẮT (tại chỗ)');
      const m = state.table ? state.table.find(t => t.id === id) : null;
      if (m && m.foot) $('cs12FootLockState').textContent = 'Foot Lock: trượt-đứng ' + fmtMm(m.foot.stanceSlideMm) + ' · chìm ' + fmtMm(m.foot.maxSinkMm) + (m.pass ? ' · ĐẠT' : ' · KHÔNG ĐẠT: ' + m.fails.join('; '));
      status('Đang phát: ' + bc.def.num + ' ' + bc.def.label);
    } catch (e) { log('CLIPSET12 lỗi phát clip:', e.message); status('Lỗi: ' + e.message); }
  }
  function renderTable() {
    if (!state.table) return;
    for (const m of state.table) {
      const el = box.querySelector('[data-m="' + m.id + '"]'); if (!el) continue;
      const loop = m.kind === 'loop' ? ('loop ' + fmtDeg(m.loopAfter ? m.loopAfter.worstDeg : null) + '/' + fmtMm(m.loopAfter ? m.loopAfter.hipsMm : null)) : 'one-shot';
      const foot = m.foot ? ('trượt-đứng ' + fmtMm(m.foot.stanceSlideMm) + ' · chìm ' + fmtMm(m.foot.maxSinkMm) + ' · mesh ' + fmtMm(m.meshMinMm)) : 'không đo được chân';
      el.textContent = m.frames + 'f · ' + loop + ' · ' + foot + ' · ' + (m.pass ? '✓ ĐẠT' : '✗ ' + m.fails.join('; ')) + (m.warns.length ? ' · ⚠ ' + m.warns.join('; ') : '');
      const row = box.querySelector('[data-cs12="' + m.id + '"]');
      if (row) row.style.outline = m.pass ? '' : '1px solid #c33';
    }
  }

  /* ---------- events ---------- */
  box.querySelectorAll('[data-play]').forEach(b => { b.onclick = () => playClip(b.getAttribute('data-play')); });
  $('cs12Build').onclick = () => {
    const sc = needSc(); if (!sc) return;
    try {
      const t0 = Date.now();
      const built = K.buildAll(sc, {});
      state.built = built;
      if (built.built < 12) { $('cs12Note').textContent = 'Chỉ sinh được ' + built.built + '/12 clip: ' + (built.missing || []).join('; '); status('Sinh clip chưa đủ 12'); return; }
      const table = K.measureAll(sc, built);
      state.table = table;
      renderTable();
      const passN = table.filter(m => m.pass).length;
      $('cs12Note').textContent = 'PROCEDURAL — sinh xong 12/' + built.built + ' clip trên 1 rig (' + sc.joints.length + ' joints) trong ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s · ĐẠT ' + passN + '/12 (ngưỡng: loop < 2°/10 mm, chìm ≤ 5 mm, trượt-đứng ≤ 20 mm, pop ≤ 60°/frame). ' +
        'Clip Loop: 01 Idle, 02 Walk, 03 Run, 04 Sprint, 06 Jump Loop. One-shot: 05 Jump Start, 07 Jump Land, 08–10 Attack, 11 Hit React, 12 Death. ' +
        'Rig mẫu không có xương ngón nên lịch tay chỉ ghi + đo ảo (xem báo cáo CLIPSET12-REPORT.md).';
      status('Đã sinh 12 clip võ hiệp (procedural): ĐẠT ' + passN + '/12');
      log('CLIPSET12: sinh 12 clip, ĐẠT ' + passN + '/12');
    } catch (e) { log('CLIPSET12 lỗi sinh clip:', e.message); status('Lỗi: ' + e.message); }
  };
  $('cs12Sword').onclick = () => {
    const sc = needSc(); if (!sc) return;
    try {
      const r = K.attachSword(sc, {});
      if (!r.ok) { status('Chưa gắn được kiếm: ' + (r.missing || []).join('; ')); return; }
      state.sword = true;
      $('cs12Note').textContent = 'Đã gắn kiếm (WEAPONS 74, prop dựng bằng code — lưỡi thép + chuôi gỗ, dài ' + (r.lenM != null ? r.lenM.toFixed(2) : '—') + ' m) vào tay phải. Kiếm là prop runtime, không nằm trong GLB xuất. Tay phải giữ fist (nắm chuôi) trong mọi đòn chém.';
      status('Đã gắn kiếm vào tay phải');
    } catch (e) { log('CLIPSET12 lỗi gắn kiếm:', e.message); status('Lỗi: ' + e.message); }
  };
  $('cs12Export').onclick = () => {
    const sc = needSc(); if (!sc || !state.built) { status('Sinh 12 clip trước rồi mới xuất'); return; }
    try {
      const anims = state.built.clips.filter(r => r.ok).map(r => r.anim);
      const ex = K.exportClipsetGLB(sc, anims, {});
      if (!ex.ok) { status('Xuất lỗi: ' + (ex.missing || []).join('; ')); return; }
      const v = K.verifyGLBBytes(ex.bytes);
      $('cs12Note').textContent = 'Đã xuất GLB ' + (ex.byteLength / 1024).toFixed(0) + ' KB (' + ex.clips + ' clip, ' + (ex.meta ? ex.meta.joints : '?') + ' joints — chỉ deform bones + animation đã bake). Nhập lại kiểm: ' + v.animCount + ' clip' + (v.ok ? ' — đủ 12 ✓' : ' — THIẾU: ' + v.missing.join(', ')) + '.';
      if (typeof A.dl === 'function') A.dl(ex.bytes, ex.file, 'model/gltf-binary');
      else { const blob = new Blob([ex.bytes], { type: 'model/gltf-binary' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = ex.file; document.body.appendChild(a); a.click(); a.remove(); }
      status('Đã xuất GLB 12 clip' + (v.ok ? ' (nhập lại đủ 12)' : ' — nhập lại thiếu clip!'));
    } catch (e) { log('CLIPSET12 lỗi xuất GLB:', e.message); status('Lỗi: ' + e.message); }
  };
  $('cs12Root').onchange = e => {
    state.rootMotion = !!e.target.checked;
    status('Root Motion ' + (state.rootMotion ? 'BẬT (giữ dịch hông XZ)' : 'TẮT (khóa hông tại chỗ)'));
    if (state.currentId) playClip(state.currentId);
  };
  $('cs12FootLock').onchange = e => {
    $('cs12FootLockState').textContent = e.target.checked ? 'Foot Lock BẬT — đo trượt-đứng + kẹp sàn khi sinh clip' : 'Foot Lock TẮT — chỉ hiển thị số đo đã có, không kẹp sàn khi sinh clip mới';
  };

  const PANEL_SPEC = K.PANEL_SPEC;
  window.BVHAPP.CLIPSET12UI = { VERSION: K.VERSION, PANEL_SPEC, playClip,
    mountInfo: 'Panel #cs12box trong pane #p-pose (sau #czbox/#apbox nếu có). Global: window.BVHAPP.CLIPSET12UI. Tích hợp: thêm entry src/160_ui_clipset12.js vào NEW_MODULES trong build-carong.py (sau 159), chạy python3 build-carong.py.' };
})();
