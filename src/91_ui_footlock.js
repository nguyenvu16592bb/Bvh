"use strict";
/* ===================================================================================
   91_ui_footlock.js — giao diện tab 8 · Foot-lock + Floor + bù hông (Đội E, v9)
   IIFE, append khối điều khiển mới vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   Mọi thao tác sửa tư thế đi qua A.quickEdit (1 frame, có hoàn tác) hoặc clipEdit
   (cả clip, tự chụp snapshot để hoàn tác — mẫu 55_ui_ikfk3.js).
   Hook phát lại: mỗi frame áp FOOTLOCK.applyToPose (foot-lock rồi FLOOR) lên
   pose đã qua POSE.evalLayer + IKFK2.evalLive, rồi VIEW.poseW; vẽ mốc khóa
   (chấm xanh lá) + cập nhật sai số trượt chân (mm).
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? để chạy
   được Chrome cũ.
   GIỚI HẠN (theo audit shaolin72-realmocap, hiện rõ trong panel): chân đá
   KHÔNG khóa sàn được khi hông→đích dài hơn chân (audit: 0,684 m > 0,469 m);
   chân trụ khóa giữ ≤ 30,1 mm (Blender v6), mục tiêu trong trang ≤ 2 mm.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.FOOTLOCK) return;
  const K = A.FOOTLOCK, TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status, val = id => +$(id).value;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const fmtMm = v => (v == null ? '—' : (+v).toFixed(1) + ' mm');
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  function clipEdit(fn, label) {
    const sc = TS(); if (!sc || !S.anim) return status('Chưa có clip');
    try {
      const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('FOOTLOCK: ' + label);
    } catch (e) { log('FOOTLOCK lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  const showRes = (r, okMsg) => {
    if (!r) return;
    if (r.ok === false) { status('Thiếu xương: ' + (r.missing || []).join(' · ')); log('FOOTLOCK thiếu xương:', (r.missing || []).join('; ')); return; }
    if (r.missing && r.missing.length) status(okMsg + ' — thiếu: ' + r.missing.join(' · '));
    else status(okMsg);
  };
  const curPose = () => { const sc = TS(); if (!sc) return null; return S.anim ? POSE.sample(sc, S.anim, frameK()) : POSE.fromRest(sc); };

  /* ---------- dựng khối điều khiển ---------- */
  const box = document.createElement('div');
  box.id = 'flbox';
  box.innerHTML =
    '<details class="sec" open><summary>Foot-lock + Floor</summary><div>' +
    '<div class="note">Chân trụ khóa trên sàn khi đổi tư thế; chân không được lún dưới sàn; hạ trọng tâm thì hông tự bù. ' +
    'Giới hạn (audit shaolin): chân đá KHÔNG khóa sàn được khi hông→đích dài hơn chân (0,684 m &gt; 0,469 m); ' +
    'khóa chân trụ giữ ≤ 30,1 mm (mục tiêu trong trang: trượt ≤ 2 mm, lún sau FLOOR ≤ 1 mm).</div>' +
    '<div class="row"><label><input type="checkbox" id="flFloorOn" checked> FLOOR (chân không lún sàn)</label>' +
    '<span id="flFloorY">Sàn: —</span><button class="btn sec" id="flFloorMeasure">Đo lại sàn</button></div>' +
    '<div class="row"><label><input type="checkbox" id="flLockL"> Khóa chân trái</label>' +
    '<span id="flSlideL">Trượt: —</span>' +
    '<button class="btn sec" id="flLockBtnL">Khóa tại frame này</button>' +
    '<button class="btn sec" id="flUnlockBtnL">Mở khóa</button></div>' +
    '<div class="row"><label><input type="checkbox" id="flLockR"> Khóa chân phải</label>' +
    '<span id="flSlideR">Trượt: —</span>' +
    '<button class="btn sec" id="flLockBtnR">Khóa tại frame này</button>' +
    '<button class="btn sec" id="flUnlockBtnR">Mở khóa</button></div>' +
    '<div class="row"><label>Chân nhấc lên quá (mm) thì tạm thả khóa</label>' +
    '<input id="flLiftMm" type="number" value="50" min="0" max="500" step="5" style="max-width:70px"></div>' +
    '<div class="row"><label>Hạ trọng tâm (mm)</label>' +
    '<input id="flCrouch" type="range" min="0" max="150" step="5" value="60" style="flex:1;min-width:120px">' +
    '<span id="flCrouchVal">60 mm</span>' +
    '<button class="btn sec" id="flCrouchGo">Hạ trọng tâm (bù hông)</button></div>' +
    '<div class="note" id="flCrouchOut">Hạ hông trong khi chân trụ vẫn khóa — hông mới tính từ vị trí chân khóa + độ dài chân.</div>' +
    '<div class="btns"><button class="btn sec" id="flBakeClip">Khóa chân + chống lún (cả clip)</button></div>' +
    '<div class="note" id="flBakeOut">Nướng foot-lock + FLOOR vào cả clip (có hoàn tác).</div>' +
    '<div class="row"><label>Chân đá tới đích X/Y/Z (m)</label>' +
    '<input id="flKickX" type="number" step="0.01" placeholder="X" style="max-width:70px">' +
    '<input id="flKickY" type="number" step="0.01" placeholder="Y" style="max-width:70px">' +
    '<input id="flKickZ" type="number" step="0.01" placeholder="Z" style="max-width:70px">' +
    '<select id="flKickSide" style="max-width:90px"><option value="L">Chân trái</option><option value="R">Chân phải</option></select></div>' +
    '<div class="btns"><button class="btn sec" id="flKickSel">Đích = xương chọn</button>' +
    '<button class="btn sec" id="flKickGo">Kiểm tra chân đá tới đích</button></div>' +
    '<div class="note" id="flKickOut">Chưa kiểm tra. Chân đá vượt tầm thì KHÔNG khóa sàn được — chỉ báo giới hạn, không cố giải.</div>' +
    '</div></details>';
  $('p-pose').appendChild(box);

  /* ---------- làm mới hiển thị ---------- */
  function refresh() {
    const sc = TS(); if (!sc) return;
    try {
      const fh = K.floorHeight(sc);
      $('flFloorY').textContent = fh.ok ? ('Sàn: ' + fh.floorYMm.toFixed(1) + ' mm (' + fh.method + ')') : 'Sàn: chưa đo được';
      const stt = K.getState(sc);
      $('flFloorOn').checked = stt.floorOn;
      $('flLockL').checked = stt.lockOn.L;
      $('flLockR').checked = stt.lockOn.R;
      $('flLiftMm').value = stt.liftMm;
      updateSlides(sc, curPose());
    } catch (e) { log('FOOTLOCK refresh:', e.message); }
  }
  function updateSlides(sc, p) {
    if (!sc || !p) return;
    for (const s of ['L', 'R']) {
      const el = $('flSlide' + s);
      if (!el) continue;
      if (!K.isLocked(sc, s)) { el.textContent = 'Trượt: — (chưa khóa)'; continue; }
      const r = K.slideError(sc, p, s);
      if (!r.ok) { el.textContent = 'Trượt: —'; continue; }
      el.textContent = 'Trượt: ' + fmtMm(r.slideMm) + (r.lifted ? ' · đang nhấc lên (tạm thả)' : '');
    }
  }

  /* ---------- FLOOR ---------- */
  $('flFloorOn').onchange = () => { const sc = needSc(); if (!sc) return; K.setFloorOn(sc, $('flFloorOn').checked); status($('flFloorOn').checked ? 'Đã bật FLOOR' : 'Đã tắt FLOOR (chân có thể lún sàn)'); };
  $('flFloorMeasure').onclick = () => { const sc = needSc(); if (!sc) return; const r = K.floorHeight(sc); showRes(r, r.ok ? ('Sàn y = ' + r.floorYMm.toFixed(1) + ' mm (' + r.method + ')') : ''); refresh(); };
  $('flLiftMm').onchange = () => { const sc = needSc(); if (!sc) return; const r = K.setLiftMm(sc, val('flLiftMm')); status('Ngưỡng nhấc chân: ' + r.liftMm + ' mm'); };

  /* ---------- foot-lock từng chân ---------- */
  function lockHere(side) {
    const sc = needSc(); if (!sc) return;
    const r = K.lockFoot(sc, side, null, curPose());
    showRes(r, r.ok ? ('Đã khóa chân ' + (side === 'L' ? 'trái' : 'phải') + ' tại frame ' + frameK() + (r.pinned ? ' (đã ghim IK theo khoảng frame)' : ' (chưa ghim IKFK3 — chỉ khóa lúc chỉnh/phát qua hook)')) : '');
    refresh();
  }
  function unlockHere(side) {
    const sc = needSc(); if (!sc) return;
    const r = K.unlockFoot(sc, side);
    showRes(r, 'Đã mở khóa chân ' + (side === 'L' ? 'trái' : 'phải') + (r.removedPins ? (' (đã gỡ ' + r.removedPins + ' ghim IK)') : ''));
    refresh();
  }
  $('flLockBtnL').onclick = () => lockHere('L');
  $('flLockBtnR').onclick = () => lockHere('R');
  $('flUnlockBtnL').onclick = () => unlockHere('L');
  $('flUnlockBtnR').onclick = () => unlockHere('R');
  $('flLockL').onchange = () => { const sc = needSc(); if (!sc) return;
    if ($('flLockL').checked && !K.isLocked(sc, 'L')) { lockHere('L'); return; }
    K.setLockEnabled(sc, 'L', $('flLockL').checked); status($('flLockL').checked ? 'Đã bật khóa chân trái' : 'Đã tắt khóa chân trái'); refresh(); };
  $('flLockR').onchange = () => { const sc = needSc(); if (!sc) return;
    if ($('flLockR').checked && !K.isLocked(sc, 'R')) { lockHere('R'); return; }
    K.setLockEnabled(sc, 'R', $('flLockR').checked); status($('flLockR').checked ? 'Đã bật khóa chân phải' : 'Đã tắt khóa chân phải'); refresh(); };

  /* ---------- bù hông khi hạ trọng tâm ---------- */
  $('flCrouch').oninput = () => { $('flCrouchVal').textContent = $('flCrouch').value + ' mm'; };
  $('flCrouchGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    if (!A.quickEdit) return status('Chưa có A.quickEdit — cần đội tích hợp nối');
    const drop = val('flCrouch');
    let out = null;
    A.quickEdit(p => {
      const r = K.crouchCompensate(p, sc, drop, {});
      out = r;
      if (!r.ok) { status('Thiếu: ' + (r.missing || []).join(' · ')); return []; }
      return r.joints;
    }, 'Hạ trọng tâm ' + drop + ' mm (bù hông)');
    if (out && out.ok) {
      $('flCrouchOut').textContent = 'Hạ được ' + out.dropMm.toFixed(1) + ' / ' + out.dropAskedMm.toFixed(1) + ' mm' +
        (out.reachable ? '' : ' — ĐÃ CHẠM GIỚI HẠN TẦM CHÂN (tối đa ' + out.maxDropMm.toFixed(1) + ' mm)') +
        ' · trượt chân trụ ' + fmtMm(out.slideMm) + ' · hông y = ' + out.hipYMm.toFixed(1) + ' mm';
      status(out.reachable ? ('Đã hạ trọng tâm ' + out.dropMm.toFixed(1) + ' mm') : ('Chỉ hạ được ' + out.dropMm.toFixed(1) + ' mm — chạm giới hạn tầm chân'));
      refresh();
    }
  };

  /* ---------- nướng cả clip ---------- */
  $('flBakeClip').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    clipEdit((s2, anim) => {
      const r = K.applyToClip(s2, anim, {});
      $('flBakeOut').textContent = 'Đã nướng ' + r.frames + ' frame: ' + r.lockedFrames + ' frame khóa chân, ' +
        r.clampedFrames + ' frame chống lún · trượt lớn nhất ' + fmtMm(r.maxSlideMm) +
        ' · lún trước ' + fmtMm(r.maxPenBeforeMm) + ' → sau ' + fmtMm(r.maxPenAfterMm);
      showRes(r, 'Đã nướng foot-lock + FLOOR vào ' + r.frames + ' frame');
    }, 'Nướng foot-lock + FLOOR');
  };

  /* ---------- kiểm tra giới hạn chân đá ---------- */
  $('flKickSel').onclick = () => {
    const sc = TS(); if (!sc || A.U.sel == null) return status('Chọn một xương trong viewport hoặc danh sách xương trước');
    const p = curPose(); if (!p) return;
    const W = POSE.world(p), pos = M.m4pos(W[A.U.sel]);
    $('flKickX').value = pos[0].toFixed(3); $('flKickY').value = pos[1].toFixed(3); $('flKickZ').value = pos[2].toFixed(3);
    status('Đích = vị trí xương chọn');
  };
  $('flKickGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const x = val('flKickX'), y = val('flKickY'), z = val('flKickZ');
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return status('Nhập đủ toạ độ X/Y/Z của đích');
    const side = $('flKickSide').value;
    const r = K.kickReachable(sc, [x, y, z], side, curPose());
    if (!r.ok && r.reason) {
      $('flKickOut').textContent = '⚠ VƯỢT TẦM CHÂN — không khóa sàn được: hông→đích ' + r.distMm.toFixed(1) + ' mm, ' +
        'chân dài tối đa ' + r.maxReachMm.toFixed(1) + ' mm, thiếu ' + r.needMm.toFixed(1) + ' mm. ' +
        'Chân đá dùng FK/IK tay lái đích di động, không khóa sàn.';
      status('Chân đá vượt tầm chân — không khóa sàn được');
    } else if (r.ok) {
      $('flKickOut').textContent = 'Tới được: hông→đích ' + r.distMm.toFixed(1) + ' mm / tầm chân tối đa ' +
        r.maxReachMm.toFixed(1) + ' mm. Lưu ý: chân đá KHÔNG khóa sàn — chỉ chân trụ mới khóa.';
      status('Chân đá tới được đích');
    } else {
      showRes(r, '');
    }
    log('FOOTLOCK kick:', JSON.stringify(r));
  };

  /* ---------- móc theo frame: áp foot-lock + FLOOR lúc phát + vẽ mốc khóa ---------- */
  let lastShownFrame = -1;
  S.hooks.push(f => {
    const sc = TS(), it = TI(); if (!sc || !it || it.sc !== sc) return;
    const stt = K.getState(sc);
    const anyLock = stt.lockOn.L || stt.lockOn.R;
    if (!stt.floorOn && !anyLock) return;
    if (!S.anim) return;
    try {
      let p = POSE.evalLayer(sc, S.anim, f, (A.U && A.U.layer) || []);
      if (typeof IKFK2 !== 'undefined' && IKFK2.evalLive) p = IKFK2.evalLive(sc, S.anim, f, p);
      /* V9 TÍCH HỢP (đội C, IKPOLE.HOOK_SPEC 3): IK pole 2-bone cho chuỗi đang bật, trước foot-lock để chân khóa vẫn thắng */
      if (typeof IKPOLE !== 'undefined' && IKPOLE.chainKeys) { try { for (const key of IKPOLE.chainKeys(sc)) if (IKPOLE.isEnabled(sc, key)) IKPOLE.solveChain(sc, p, key, { force: true }); } catch (e) { /* pole lỗi thì giữ pose đã giải */ } }
      K.applyToPose(p, sc, f, {});
      /* V9 TÍCH HỢP (đội F): constraints (copy/limit) sau cùng, trước khi vẽ */
      if (typeof CONSTRAINTS !== 'undefined' && CONSTRAINTS.applyConstraints) { try { CONSTRAINTS.applyConstraints(sc, p); } catch (e) { /* constraints lỗi thì giữ pose đã giải */ } }
      VIEW.poseW(it, POSE.world(p));
      const W = POSE.world(p), R = SK.roles(sc);
      for (const s of ['L', 'R']) {
        const lock = stt.locked[s];
        if (!stt.lockOn[s] || !lock) continue;
        VIEW.overlay.handles.push([lock.pos[0], lock.pos[1], lock.pos[2], 0.2, 1, 0.4, 1]);
        const fj = R['foot_' + s];
        if (fj != null) { const a = M.m4pos(W[fj]); VIEW.overlay.lines.push([[a[0], a[1], a[2], 0.2, 1, 0.4, 0.6], [lock.pos[0], lock.pos[1], lock.pos[2], 0.2, 1, 0.4, 0.6]]); }
      }
      const fk = Math.round(f);
      if (fk !== lastShownFrame) { lastShownFrame = fk; updateSlides(sc, p); }
    } catch (e) { log('FOOTLOCK hook:', e.message); }
  });

  /* ---------- cập nhật khi đổi rig ---------- */
  S.onTarget.push(() => { try { refresh(); } catch (e) { log('FOOTLOCK lỗi: ' + e.message); } });
  refresh();
})();
