"use strict";
/* ===================================================================================
   290_ui_motion_profile.js — UI CHARACTER MOTION PROFILE (§21 MASTER — Đội 4)
   IIFE, tự mount panel #profileBox vào #aiMount trong pane #p-ai lúc khởi tạo
   (KHÔNG sửa shell, KHÔNG sửa CaRong.html). Logic ở 289_motion_profile.js
   (window.BVHAPP.MOTIONPROFILE).

   Panel "Character Motion Profile": đo profile từ rig đang mở (chiều cao, tỉ
   lệ, xương, tốc độ đi/chạy, chiều cao nhảy, tốc độ đòn — giá trị nào chưa đo
   được ghi "chưa đo"), so sánh 2 nhân vật, learning store (duyệt clip →
   ghi nhớ motion style → đề xuất kèm nguồn). Learning store lưu localStorage
   (key carong-motionprofile-learning-v1) + xuất JSON; append-only, không bao
   giờ sửa clip đã duyệt. Nút to dùng được trên điện thoại; tránh ?. và ??
   để chạy Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('aiMount') || !A.MOTIONPROFILE) return;
  const K = A.MOTIONPROFILE;
  const log = A.log, status = A.status;
  const esc = A.esc || (s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'));
  const STORE_KEY = 'carong-motionprofile-learning-v1';

  const state = { profiles: {}, store: null, currentId: null };
  try {
    const raw = window.localStorage ? window.localStorage.getItem(STORE_KEY) : null;
    if (raw) { const p = K.parseStore(raw); if (p.ok) state.store = p.store; }
  } catch (e) { /* localStorage không có/không đọc được — dùng store memory */ }
  if (!state.store) state.store = K.newStore();
  function saveStore() {
    try { if (window.localStorage) window.localStorage.setItem(STORE_KEY, K.serializeStore(state.store).json); } catch (e) { /* bỏ qua — store memory vẫn giữ */ }
  }

  const host = $('aiMount');
  if (host.querySelector('#profileBox')) return;
  const box = document.createElement('div');
  box.id = 'profileBox';
  box.innerHTML =
    '<details class="sec" open><summary>Character Motion Profile — đo từ rig/clip thật (PROCEDURAL, §21)</summary><div>' +
    '<div class="note"><b>PROCEDURAL — Không có model AI thật (NOT CONNECTED).</b> Profile đo từ rig/clip của chính nhân vật đó (chiều cao, tỉ lệ, xương, tốc độ, chiều cao nhảy, tốc độ đòn). ' +
    'Giá trị nào chưa đo được ghi <b>chưa đo</b> — cân nặng luôn chưa đo được từ rig (cần user nhập). ' +
    '<b>"AI Learning"</b> = lưu trữ + đối chiếu tham số đã duyệt (append-only) — không huấn luyện neural, không ghi đè clip gốc. Store lưu localStorage + xuất JSON.</div>' +
    '<div class="row"><button class="btn" id="mpMeasure">Đo profile nhân vật hiện tại</button>' +
    '<button class="btn sec" id="mpSamples">Đo 2 rig mẫu (Mixamo GLB + Tripo BVH)</button>' +
    '<button class="btn sec" id="mpExport">Xuất profile JSON</button></div>' +
    '<div class="row"><input type="text" id="mpClipId" placeholder="clip đã duyệt, VD: attack01" style="flex:1">' +
    '<input type="text" id="mpIntent" placeholder="intent, VD: attack" style="flex:1">' +
    '<button class="btn sec" id="mpApprove">Duyệt clip → học</button>' +
    '<button class="btn sec" id="mpSuggest">Đề xuất theo intent</button></div>' +
    '<div class="note" id="mpNote">Chưa đo. Mở file GLB/BVH rồi bấm "Đo profile nhân vật hiện tại" (khuyên dùng rig mẫu walk_mixamo.glb — 27 joints).</div>' +
    '<div id="mpTable" style="overflow-x:auto"></div>' +
    '<div class="note" id="mpLearn">Learning store: ' + state.store.approvals.length + ' approval, ' + Object.keys(state.store.profiles).length + ' profile đã đăng ký.</div>' +
    '</div></details>';
  host.appendChild(box);

  function fmtVal(v) {
    if (!v) return '—';
    if (v.measured) return '<b>' + esc(String(v.value)) + '</b>' + (v.unit ? ' ' + esc(v.unit) : '') + ' <span style="color:var(--muted,#888)">(' + esc(v.source) + (v.estimated ? ' — ước lượng' : '') + ')</span>';
    return '<b style="color:#c60">chưa đo</b> <span style="color:var(--muted,#888)">(' + esc(v.reason || '') + ')</span>';
  }
  function renderProfile(p) {
    const b = p.body, m = p.motion, s = p.style, sk = p.skeleton;
    const clipRows = m.perClip.map(c => '<tr><td>' + esc(c.clipId) + '</td><td>' + c.frames + 'f</td><td>' + c.durationS + 's</td><td>' + (c.travelMm == null ? '—' : c.travelMm + ' mm') + '</td><td>' + (c.hipsYMaxMm == null ? '—' : c.hipsYMaxMm + ' mm') + '</td></tr>').join('');
    $('mpTable').innerHTML =
      '<table class="tbl"><thead><tr><th>Trường</th><th>Giá trị (nguồn)</th></tr></thead><tbody>' +
      '<tr><td>Tên / loại</td><td><b>' + esc(p.name) + '</b> · ' + esc(p.kind) + ' · id ' + esc(p.id) + '</td></tr>' +
      '<tr><td>Số xương / khớp ngón</td><td><b>' + sk.boneCount + '</b> xương · ' + sk.fingerBones + ' xương ngón · cột sống ' + sk.spineCount + ' · ngón chân: ' + (sk.hasToe ? 'có' : 'không') + ' · HeadTop_End: ' + (sk.hasHeadTopEnd ? 'có' : 'không') + '<br><span style="color:var(--muted,#888)">Skeleton profile gần nhất: ' + esc(sk.skeletonProfileRef ? sk.skeletonProfileRef.label + ' (lệch ' + sk.skeletonProfileRef.diffBones + ' xương)' : '—') + '</span></td></tr>' +
      '<tr><td>Chiều cao</td><td>' + fmtVal(b.height) + '</td></tr>' +
      '<tr><td>Chiều cao hông</td><td>' + fmtVal(b.hipHeight) + '</td></tr>' +
      '<tr><td>Dài chân / tay / thân / đầu</td><td>' + fmtVal(b.legLength) + '<br>' + fmtVal(b.armLength) + '<br>' + fmtVal(b.torsoLength) + '<br>' + fmtVal(b.headHeight) + '</td></tr>' +
      '<tr><td>Tỉ lệ cơ thể</td><td>' + fmtVal(b.proportions) + '</td></tr>' +
      '<tr><td>Tốc độ đi</td><td>' + fmtVal(m.walkSpeed) + '</td></tr>' +
      '<tr><td>Tốc độ chạy</td><td>' + fmtVal(m.runSpeed) + '</td></tr>' +
      '<tr><td>Chiều cao nhảy</td><td>' + fmtVal(m.jumpHeight) + '</td></tr>' +
      '<tr><td>Tốc độ đòn</td><td>' + fmtVal(m.attackSpeed) + '</td></tr>' +
      '<tr><td>Movement style</td><td>' + fmtVal(s.movementStyle) + '</td></tr>' +
      '<tr><td>Combat style / vũ khí</td><td>' + fmtVal(s.combatStyle) + '<br>' + fmtVal(s.weaponType) + '</td></tr>' +
      '<tr><td>Exaggeration</td><td>' + fmtVal(s.exaggeration) + '</td></tr>' +
      '<tr><td>Cân nặng</td><td>' + fmtVal(s.weight) + '</td></tr>' +
      '</tbody></table>' +
      '<div class="note">Clip đã đo (' + m.perClip.length + '):</div>' +
      '<table class="tbl"><thead><tr><th>Clip</th><th>Frame</th><th>Thời lượng</th><th>Root travel</th><th>Hips Y max</th></tr></thead><tbody>' + clipRows + '</tbody></table>' +
      '<div class="note">' + esc(m.note) + '</div>';
    $('mpNote').textContent = 'Đã đo profile "' + p.name + '" (' + p.id + ') lúc ' + p.measuredAt + '. Đã đăng ký vào learning store.';
  }
  function registerCurrent(p) {
    state.profiles[p.id] = p;
    state.currentId = p.id;
    K.registerProfile(state.store, p);
    saveStore();
    $('mpLearn').textContent = 'Learning store: ' + state.store.approvals.length + ' approval, ' + Object.keys(state.store.profiles).length + ' profile đã đăng ký.';
  }
  function needSc() { const sc = S.target; if (!sc) { status('Chưa có rig — mở file GLB/BVH trước'); return null; } return sc; }
  function clipsOf(sc) {
    if (A.CLIPSET12 && typeof A.CLIPSET12.buildAll === 'function') {
      const r = A.CLIPSET12.buildAll(sc);
      if (r.ok) return r.clips;
    }
    return (sc.anims || []).map(a => ({ id: a.name, anim: a }));
  }

  $('mpMeasure').onclick = () => {
    try {
      const sc = needSc(); if (!sc) return;
      const clips = clipsOf(sc);
      const p = K.buildProfile(sc, { name: (sc.name || 'character'), sourceFile: (S.targetItem && S.targetItem.name) || null, clips });
      if (!p.ok) { status('Đo lỗi: ' + (p.missing || []).join('; ')); return; }
      registerCurrent(p);
      renderProfile(p);
      log('MotionProfile: ' + p.id + ' cao ' + (p.body.height.measured ? p.body.height.value + ' m' : 'chưa đo') + ', ' + p.skeleton.boneCount + ' xương');
    } catch (e) { status('Đo lỗi: ' + e.message); }
  };
  $('mpSamples').onclick = () => {
    try {
      if (typeof fetch !== 'function') { status('Trình duyệt này không có fetch — mở rig mẫu bằng tay rồi bấm "Đo profile"'); return; }
      status('Đang tải 2 rig mẫu (samples/walk_mixamo.glb + walk_tripo.bvh)…');
      Promise.all([
        fetch('samples/walk_mixamo.glb').then(r => r.arrayBuffer()).then(buf => ({ sc: GLTF.parse(new Uint8Array(buf).buffer), name: 'walk_mixamo' })),
        fetch('samples/walk_tripo.bvh').then(r => r.text()).then(txt => ({ sc: BVH.parse(txt), name: 'walk_tripo' })),
      ]).then(pair => {
        const profs = pair.map(x => {
          const clips = x.sc.anims ? x.sc.anims.map(a => ({ id: a.name, anim: a })) : [];
          const p = K.buildProfile(x.sc, { name: x.name, sourceFile: 'samples/' + x.name, clips });
          if (p.ok) registerCurrent(p);
          return p;
        });
        const cmp = K.compareProfiles(profs[0], profs[1]);
        if (profs[0].ok) renderProfile(profs[0]);
        $('mpNote').textContent = 'So sánh 2 rig mẫu: ' + cmp.summary + ' Chi tiết: ' + cmp.diffs.map(d => d.label + ' ' + (d.a == null ? '?' : d.a) + ' → ' + (d.b == null ? '?' : d.b) + ' ' + d.unit).join(' · ');
        log('MotionProfile samples: ' + cmp.summary);
      }).catch(e => status('Tải rig mẫu lỗi: ' + e.message + ' (mở bằng tay rồi bấm "Đo profile")'));
    } catch (e) { status('Đo mẫu lỗi: ' + e.message); }
  };
  $('mpExport').onclick = () => {
    try {
      if (!state.currentId || !state.profiles[state.currentId]) { status('Chưa có profile — đo trước'); return; }
      const p = state.profiles[state.currentId];
      const json = JSON.stringify(p, null, 2);
      const file = 'motion-profile-' + p.id + '.json';
      if (typeof A.dl === 'function') A.dl(json, file, 'application/json');
      else { const blob = new Blob([json], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file; document.body.appendChild(a); a.click(); a.remove(); }
      status('Đã xuất ' + file + ' (' + json.length + ' byte)');
    } catch (e) { status('Xuất lỗi: ' + e.message); }
  };
  $('mpApprove').onclick = () => {
    try {
      if (!state.currentId) { status('Đo profile trước (cần profile đã đăng ký)'); return; }
      const clipId = $('mpClipId').value.trim(), intent = $('mpIntent').value.trim();
      if (!clipId) { status('Nhập clipId đã duyệt (VD: attack01)'); return; }
      const r = K.recordApproval(state.store, state.currentId, { clipId, intent: intent || null, params: {}, source: 'user duyệt trong studio (tab AI)' });
      if (!r.ok) { status('Duyệt lỗi: ' + (r.missing || []).join('; ')); return; }
      saveStore();
      $('mpLearn').textContent = 'Learning store: ' + state.store.approvals.length + ' approval, ' + Object.keys(state.store.profiles).length + ' profile đã đăng ký. Vừa ghi approval ' + r.approvalId + ' cho ' + state.currentId + ' (clip ' + clipId + ') — clip gốc không bị sửa.';
      status('Đã ghi approval (append-only) — clip gốc không bị sửa');
    } catch (e) { status('Duyệt lỗi: ' + e.message); }
  };
  $('mpSuggest').onclick = () => {
    try {
      if (!state.currentId) { status('Đo profile trước'); return; }
      const intent = $('mpIntent').value.trim() || null;
      const r = K.suggest(state.store, state.currentId, intent);
      if (!r.ok) { status('Đề xuất lỗi: ' + (r.missing || []).join('; ')); return; }
      if (!r.suggestions.length) { $('mpLearn').textContent = r.note || 'Chưa có đề xuất.'; return; }
      $('mpLearn').innerHTML = 'Đề xuất cho <b>' + esc(state.currentId) + '</b> (intent: ' + esc(intent || '—') + ')' + (r.crossCharacter ? ' — <b>KHÁC nhân vật, chỉ tham khảo</b>' : '') + ':<br>' +
        r.suggestions.map(s => '· ' + esc(s.clipId) + ' — nguồn: ' + esc(s.source) + ' — ' + esc(s.note)).join('<br>');
    } catch (e) { status('Đề xuất lỗi: ' + e.message); }
  };
  window.BVHAPP.MOTIONPROFILEUI = { boxId: 'profileBox', storeKey: STORE_KEY, mountInfo: 'Panel #profileBox trong #aiMount (pane #p-ai). Global: window.BVHAPP.MOTIONPROFILEUI.' };
})();
