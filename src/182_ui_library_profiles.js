"use strict";
/* ===================================================================================
   182_ui_library_profiles.js — UI THƯ VIỆN MỞ RỘNG 8 CLIP + RETARGET PROFILES (Đội 181/182),
   tab Pose (#p-pose). IIFE, tự mount panel #lib181box vào #p-pose lúc khởi tạo
   (KHÔNG sửa shell, KHÔNG sửa CaRong.html). Logic ở 181_library_profiles.js
   (window.BVHAPP.LIBRARY181).

   Panel "Thư viện mở rộng + Retarget Profiles": sinh 8 clip mở rộng (phát
   từng clip, nhãn Loop/One-shot), xuất GLB 20 clip (12 clip 159 + 8 clip 181),
   tạo/lưu/nhân bản/so sánh/kiểm tra profile retarget (HumanIK / Rigify /
   Auto-Rig Pro), chạy batch retarget. Mọi clip đều ghi rõ PROCEDURAL
   (key-pose → IK Fix B → nội suy) — KHÔNG phải mocap, KHÔNG phải AI thật.
   Mọi tác vụ nặng (sinh clip, batch retarget) có thanh tiến độ + nút Hủy
   (AbortController). Phát clip qua A.setAnim + S.playing; clip one-shot dừng
   ở frame cuối bằng hook S.hooks (như 160). Nút to dùng được trên điện thoại;
   tránh ?. và ?? để chạy Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.LIBRARY181) return;
  const K = A.LIBRARY181;
  const log = A.log, status = A.status;
  const fmtMm = v => (v == null ? '—' : (+v).toFixed(1) + ' mm');
  const fmtDeg = v => (v == null ? '—' : (+v).toFixed(1) + '°');
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };

  const state = { built: null, table: null, currentId: null, oneShotHook: null,
    abort: null, profiles: [], selectedProfile: null, batchRunning: false };

  /* ---------- dựng panel ---------- */
  const host = $('p-pose');
  if (host.querySelector('#lib181box')) return;
  const box = document.createElement('div');
  box.id = 'lib181box';
  const rowsHtml = K.CLIPS.map(c =>
    '<div class="row" data-lib181="' + c.id + '" style="align-items:center">' +
    '<button class="btn" data-play="' + c.id + '" style="min-width:118px;text-align:left">' + c.num + ' · ' + A.esc(c.label) + '</button>' +
    '<span class="tag">' + (c.kind === 'loop' ? 'Loop' : 'One-shot') + '</span>' +
    '<span data-m="' + c.id + '" style="flex:1;font-size:12px;color:var(--muted,#888)">chưa sinh</span></div>').join('');
  box.innerHTML =
    '<details class="sec" open><summary>Thư viện mở rộng 8 clip + Retarget Profiles — PROCEDURAL (Đội 181/182)</summary><div>' +
    '<div class="note">8 clip mở rộng trên <b>1 Master Rig</b> (' + A.esc(K.RIG.file) + ', ' + K.RIG.joints + ' joints) — nối tiếp 12 clip của 159 thành <b>20 clip</b>. ' +
    'Sinh bằng <b>PROCEDURAL</b> (key-pose → IK Fix B → nội suy + crossfade; khóa chân bằng Fix B2 của 149, KHÔNG gọi solver 98) — <b>KHÔNG phải mocap, KHÔNG phải AI thật</b>. ' +
    'Stun/Knockback/GetUp/Turn/Crouch/Skill/Sword_Draw/Sheathe. Ngón tay là procedural-overlay (rig mitten không có xương ngón).</div>' +
    '<div class="row"><button class="btn" id="lib181Build">Sinh 8 clip mở rộng</button>' +
    '<button class="btn sec" id="lib181Export">Xuất GLB 20 clip</button></div>' +
    '<div class="row"><span id="lib181Prog" style="flex:1;font-size:12px">—</span>' +
    '<button class="btn sec" id="lib181Cancel" disabled>Hủy</button></div>' +
    '<div class="row"><b>Clip đang phát:</b> <span id="lib181Now">—</span></div>' +
    rowsHtml +
    '<div class="note" id="lib181Note">Chưa sinh clip. Bấm "Sinh 8 clip mở rộng" trên rig đang mở (khuyên dùng rig mẫu walk_mixamo.glb — 27 joints).</div>' +
    '<hr><div class="note"><b>Retarget Profiles</b> — profile = source skeleton + target skeleton + bone map theo vai trò + correction (orientation/length/height/proportion/root/foot/hand/spine/offset/scale). ' +
    'Đích <b>HumanIK / Rigify / Auto-Rig Pro</b> qua bảng mapping tên xương (profile) — KHÔNG cần engine mới; Rigify chỉ là module dựng rig riêng (80).</div>' +
    '<div class="row"><label>Đích <select id="lib181Target">' +
    '<option value="humanik">Autodesk HumanIK</option>' +
    '<option value="rigify">Blender Rigify</option>' +
    '<option value="auto-rig-pro">Auto-Rig Pro</option></select></label>' +
    '<button class="btn" id="lib181ProfCreate">Tạo profile từ rig đang mở</button></div>' +
    '<div class="row"><label>Profile đã lưu <select id="lib181ProfSel" style="min-width:180px"><option value="">— chưa có —</option></select></label>' +
    '<button class="btn sec" id="lib181ProfDup">Nhân bản</button>' +
    '<button class="btn sec" id="lib181ProfDel">Xóa</button></div>' +
    '<div class="row"><button class="btn sec" id="lib181ProfCompare">So sánh 2 profile</button>' +
    '<button class="btn sec" id="lib181ProfValidate">Kiểm tra profile</button>' +
    '<button class="btn sec" id="lib181ProfBatch">Batch retarget clip đang phát</button></div>' +
    '<div class="row"><span id="lib181BatchProg" style="flex:1;font-size:12px">—</span></div>' +
    '<div class="note" id="lib181ProfNote">Chưa có profile. Bấm "Tạo profile từ rig đang mở" — profile lấy roleMap từ rig nguồn đang mở + tên xương đích theo họ đã chọn.</div>' +
    '</div></details>';
  const after = host.querySelector('#cs12box') || host.querySelector('#apbox') || host.querySelector('#czbox');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  /* ---------- phát clip (như 160) ---------- */
  function stopOneShotHook() {
    if (state.oneShotHook && Array.isArray(S.hooks)) { const i = S.hooks.indexOf(state.oneShotHook); if (i >= 0) S.hooks.splice(i, 1); }
    state.oneShotHook = null;
  }
  function playClip(id) {
    const sc = needSc(); if (!sc || !state.built) return;
    const bc = state.built.clips.find(r => r.ok && r.def.id === id);
    if (!bc) { status('Chưa có clip ' + id + ' — bấm "Sinh 8 clip mở rộng" trước'); return; }
    stopOneShotHook();
    try {
      if (typeof A.setAnim === 'function') A.setAnim(bc.anim); else S.anim = bc.anim;
      S.frame = 0; S.playing = true;
      const bp = $('bPlay'); if (bp) bp.textContent = '❚❚';
      if (bc.def.kind === 'oneshot' && Array.isArray(S.hooks)) {
        const anim = bc.anim;
        const hook = f => { if (S.anim === anim && f >= anim.n - 1) { S.playing = false; const b = $('bPlay'); if (b) b.textContent = '▶'; stopOneShotHook(); } };
        state.oneShotHook = hook; S.hooks.push(hook);
      }
      state.currentId = id;
      $('lib181Now').textContent = bc.def.num + ' ' + bc.def.label + ' (' + bc.def.vi + ') · ' + bc.anim.n + 'f @ 30fps · ' + (bc.def.kind === 'loop' ? 'Loop' : 'One-shot');
    } catch (e) { status('Phát clip lỗi: ' + e.message); }
  }
  box.addEventListener('click', ev => {
    const b = ev.target.closest('[data-play]');
    if (b) playClip(b.getAttribute('data-play'));
  });

  /* ---------- sinh 8 clip (progress + hủy) ---------- */
  function setBusy(busy, label) {
    $('lib181Build').disabled = busy;
    $('lib181Export').disabled = busy;
    $('lib181Cancel').disabled = !busy;
    if (label != null) $('lib181Prog').textContent = label;
  }
  $('lib181Build').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    if (state.abort) return;
    const ctrl = new AbortController();
    state.abort = ctrl;
    setBusy(true, 'Đang sinh 8 clip mở rộng… 0/8');
    $('lib181Note').textContent = 'Đang sinh… (bấm Hủy để dừng)';
    // Chạy từng clip rồi nhường lượt vẽ (setTimeout) để thanh tiến độ cập nhật được.
    const built = { ok: false, built: 0, total: K.CLIPS.length, clips: [], cancelled: false, missing: [] };
    let i = 0;
    const step = () => {
      if (ctrl.signal.aborted) {
        built.cancelled = true;
        state.abort = null; setBusy(false, 'Đã hủy — sinh được ' + built.built + '/8 clip');
        $('lib181Note').textContent = 'Đã hủy giữa chừng. Các clip đã sinh vẫn phát được.';
        finishBuild(sc, built); return;
      }
      if (i >= K.CLIPS.length) {
        state.abort = null; setBusy(false, 'Xong — sinh ' + built.built + '/8 clip');
        finishBuild(sc, built); return;
      }
      const def = K.CLIPS[i]; i++;
      const r = K.buildClipDef(sc, def, {});
      built.clips.push(r);
      if (r.ok) built.built++;
      else built.missing.push(def.num + ' ' + def.label + ': ' + (r.missing || []).join('; '));
      $('lib181Prog').textContent = 'Đang sinh 8 clip mở rộng… ' + built.clips.length + '/8 (' + def.label + ')';
      setTimeout(step, 0);
    };
    setTimeout(step, 0);
  });
  $('lib181Cancel').addEventListener('click', () => {
    if (state.abort) { state.abort.abort(); $('lib181Prog').textContent = 'Đang hủy…'; }
  });
  function finishBuild(sc, built) {
    state.built = built;
    const table = K.measureAll(sc, built);
    state.table = table;
    const passN = table.filter(m => m.pass).length;
    for (const m of table) {
      const el = box.querySelector('[data-m="' + m.id + '"]');
      if (!el) continue;
      const foot = m.foot ? ('chìm ' + m.foot.maxSinkMm + ' mm · trượt-đứng ' + m.foot.stanceSlideMm + ' mm') : '—';
      el.textContent = (m.pass ? 'ĐẠT' : 'KHÔNG ĐẠT') + ' · ' + m.frames + 'f · ' + foot +
        ' · rootXZ ' + (m.root.ok ? m.root.travelXZMm : '—') + ' mm · pop ' + m.popMaxDeg + '°' +
        (m.warns.length ? ' · ⚠ ' + m.warns.join('; ') : '') + (m.pass ? '' : ' · ' + m.fails.join('; '));
    }
    $('lib181Note').textContent = 'Đã sinh ' + built.built + '/8 clip mở rộng (procedural): ĐẠT ' + passN + '/' + table.length +
      (built.cancelled ? ' (đã hủy giữa chừng)' : '') + (built.missing.length ? ' — lỗi: ' + built.missing.join('; ') : '');
    status('Đã sinh ' + built.built + '/8 clip mở rộng: ĐẠT ' + passN + '/' + table.length);
    log('LIBRARY181: sinh ' + built.built + '/8, ĐẠT ' + passN + '/' + table.length);
  }

  /* ---------- xuất GLB 20 clip ---------- */
  $('lib181Export').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    if (!A.CLIPSET12) { status('Cần module 159 (CLIPSET12) để có đủ 12 clip cũ'); return; }
    const old = A.CLIPSET12.buildAll(sc, {});
    const anims12 = old.clips.filter(r => r.ok).map(r => r.anim);
    let anims8 = [];
    if (state.built) anims8 = state.built.clips.filter(r => r.ok).map(r => r.anim);
    else { const b8 = K.buildAll(sc, {}); anims8 = b8.clips.filter(r => r.ok).map(r => r.anim); state.built = b8; }
    const anims = anims12.concat(anims8);
    if (anims.length < 20) { status('Chưa đủ 20 clip (' + anims.length + '/20) — sinh lại 8 clip mở rộng trước'); return; }
    try {
      const ex = K.exportLibraryGLB(sc, anims, {});
      if (!ex.ok) { status('Xuất GLB lỗi: ' + (ex.missing || []).join('; ')); return; }
      const v = K.verifyLibraryGLB(ex.bytes);
      $('lib181Note').textContent = 'Đã xuất GLB ' + (ex.byteLength / 1024).toFixed(0) + ' KB (' + anims.length + ' clip, ' + v.joints + ' joints). Nhập lại kiểm: ' + v.animCount + ' clip — ' + (v.ok ? 'đủ 20 ✓' : 'THIẾU: ' + v.missing.join(', '));
      if (typeof A.dl === 'function') A.dl(ex.bytes, ex.file, 'model/gltf-binary');
      status('Đã xuất GLB ' + (ex.byteLength / 1024).toFixed(0) + ' KB, nhập lại ' + v.animCount + '/20 clip');
    } catch (e) { status('Xuất GLB lỗi: ' + e.message); }
  });

  /* ---------- profiles ---------- */
  function refreshProfSel() {
    state.profiles = K.listProfiles();
    const sel = $('lib181ProfSel');
    const cur = sel.value;
    sel.innerHTML = state.profiles.length
      ? state.profiles.map(p => '<option value="' + A.esc(p.id) + '">' + A.esc(p.name) + ' (' + A.esc(p.targetKind) + ', ' + p.roles + ' vai trò)</option>').join('')
      : '<option value="">— chưa có —</option>';
    if (cur && state.profiles.some(p => p.id === cur)) sel.value = cur;
    state.selectedProfile = sel.value || null;
  }
  function profNote(t) { $('lib181ProfNote').textContent = t; }
  $('lib181ProfCreate').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const kind = $('lib181Target').value;
    const r = K.createProfile({ targetKind: kind, sourceSc: sc, sourceKind: sc.name || 'mixamo' });
    if (!r.ok) { profNote('Tạo profile lỗi: ' + (r.missing || []).join('; ')); return; }
    const sv = K.saveProfile(r.profile);
    if (!sv.ok) { profNote('Lưu profile lỗi: ' + (sv.missing || []).join('; ')); return; }
    refreshProfSel();
    $('lib181ProfSel').value = sv.id; state.selectedProfile = sv.id;
    profNote('Đã tạo + lưu profile "' + r.profile.name + '" (' + r.profile.targetKind + ') — ' +
      Object.keys(r.profile.roleMap).length + ' vai trò' +
      (r.warnings.length ? ' · ⚠ ' + r.warnings.join('; ') : '') +
      (sv.persisted ? ' · đã lưu localStorage.' : ' · chỉ lưu trong phiên (không có localStorage).'));
    status('Đã tạo profile ' + r.profile.name);
  });
  $('lib181ProfSel').addEventListener('change', () => { state.selectedProfile = $('lib181ProfSel').value || null; });
  $('lib181ProfDup').addEventListener('click', () => {
    if (!state.selectedProfile) { profNote('Chọn 1 profile đã lưu trước khi nhân bản.'); return; }
    const r = K.duplicateProfile(state.selectedProfile);
    if (!r.ok) { profNote('Nhân bản lỗi: ' + (r.missing || []).join('; ')); return; }
    refreshProfSel();
    $('lib181ProfSel').value = r.id; state.selectedProfile = r.id;
    profNote('Đã nhân bản thành "' + r.name + '" (id mới ' + r.id + ').');
  });
  $('lib181ProfDel').addEventListener('click', () => {
    if (!state.selectedProfile) { profNote('Chọn 1 profile đã lưu trước khi xóa.'); return; }
    const r = K.deleteProfile(state.selectedProfile);
    refreshProfSel();
    profNote(r.ok ? 'Đã xóa profile. Còn ' + r.count + ' profile trong kho.' : 'Không xóa được (profile không còn trong kho).');
  });
  $('lib181ProfCompare').addEventListener('click', () => {
    const list = K.listProfiles();
    if (list.length < 2) { profNote('Cần ≥ 2 profile đã lưu để so sánh (hiện có ' + list.length + ').'); return; }
    const a = K.loadProfile(list[0].id).profile, b = K.loadProfile(list[1].id).profile;
    const c = K.compareProfiles(a, b);
    if (!c.ok) { profNote('So sánh lỗi: ' + (c.missing || []).join('; ')); return; }
    const diffRows = c.rows.filter(r => r.status !== 'same').slice(0, 8)
      .map(r => r.role + ': ' + (r.sourceA || '—') + ' → ' + (r.sourceB || '—')).join('; ');
    profNote('So sánh "' + a.name + '" vs "' + b.name + '": ' + c.verdict +
      (c.rolesDiff ? ' · khác: ' + diffRows : '') +
      (c.correctionDiffs.length ? ' · correction khác: ' + c.correctionDiffs.map(d => d.key + ' ' + JSON.stringify(d.a) + '→' + JSON.stringify(d.b)).join('; ') : ''));
  });
  $('lib181ProfValidate').addEventListener('click', () => {
    if (!state.selectedProfile) { profNote('Chọn 1 profile đã lưu trước khi kiểm tra.'); return; }
    const lr = K.loadProfile(state.selectedProfile);
    if (!lr.ok) { profNote('Load profile lỗi: ' + (lr.missing || []).join('; ')); return; }
    const v = K.validateProfile(lr.profile);
    let t = 'Validate cấu trúc "' + lr.profile.name + '": ' + (v.ok ? 'OK' : 'LỖI') +
      ' · ' + v.stats.roles + ' vai trò, thiếu bắt buộc: ' + (v.stats.missingRequired.join(', ') || 'không');
    if (v.errors.length) t += ' · LỖI: ' + v.errors.join('; ');
    if (v.warnings.length) t += ' · ⚠ ' + v.warnings.join('; ');
    // Validate live nếu có clip đang phát + rig đích đang mở (retarget thật 1 clip mẫu).
    const sc = S.target;
    if (sc && S.anim && A.MOCAPX) {
      try {
        const live = K.validateProfileLive(lr.profile, sc, S.anim, sc, {});
        if (live.ok) t += ' · Live (retarget clip đang phát lên chính rig này): p95 ' + live.p95DirDeg + '° · vị trí TB ' + live.meanPosMm + ' mm · trượt chân ' + live.footSlideMaxRunMm + ' mm · verdict ' + live.verdict;
        else t += ' · Live lỗi: ' + (live.errors || []).join('; ');
      } catch (e) { t += ' · Live lỗi: ' + e.message; }
    } else t += ' · (Live: cần clip đang phát + rig đích để retarget thật.)';
    profNote(t);
  });
  $('lib181ProfBatch').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    if (state.batchRunning) { profNote('Batch đang chạy — đợi xong hoặc hủy ở lần chạy sau.'); return; }
    if (!S.anim) { profNote('Chưa có clip đang phát để batch retarget.'); return; }
    const list = K.listProfiles();
    if (!list.length) { profNote('Chưa có profile nào — tạo profile trước.'); return; }
    const ctrl = new AbortController();
    state.batchRunning = true;
    $('lib181BatchProg').textContent = 'Batch retarget: 0/' + list.length + ' profile…';
    const jobs = list.map(p => ({ profileId: p.id, srcSc: sc, anim: S.anim, tgtSc: sc, name: p.name }));
    // Chạy từng job rồi nhường lượt vẽ để progress + nút Hủy cập nhật được.
    const results = [];
    let i = 0;
    const step = () => {
      if (ctrl.signal.aborted) {
        state.batchRunning = false;
        $('lib181BatchProg').textContent = 'Batch đã hủy — xong ' + results.filter(r => r.ok).length + '/' + results.length + ' job.';
        profNote('Batch đã hủy giữa chừng (' + results.length + '/' + jobs.length + ' job).'); return;
      }
      if (i >= jobs.length) {
        state.batchRunning = false;
        const okN = results.filter(r => r.ok).length;
        $('lib181BatchProg').textContent = 'Batch xong: ' + okN + '/' + jobs.length + ' profile retarget OK.';
        profNote('Batch retarget ' + jobs.length + ' profile trên clip "' + (S.anim.name || '') + '": OK ' + okN + '/' + jobs.length +
          results.filter(r => !r.ok).map(r => ' · ' + r.name + ': ' + ((r.result.missing || []).join('; ') || 'lỗi')).join(''));
        return;
      }
      const job = jobs[i]; i++;
      let r;
      try { r = K.batchRetarget([job], {}); } catch (e) { r = { ok: false, results: [{ ok: false, result: { missing: [e.message] } }] }; }
      const one = r.results && r.results[0] ? r.results[0] : { ok: false, name: job.name, result: { missing: ['không có kết quả'] } };
      results.push(one);
      $('lib181BatchProg').textContent = 'Batch retarget: ' + results.length + '/' + jobs.length + ' profile (' + job.name + ' — ' + (one.ok ? 'OK' : 'LỖI') + ')…';
      setTimeout(step, 0);
    };
    setTimeout(step, 0);
  });

  refreshProfSel();
})();
