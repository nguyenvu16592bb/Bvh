"use strict";
/* ===================================================================================
   93_ui_constraints.js — giao diện tab 8 · Constraints + Drivers + Tay (Đội F, v9)
   IIFE, append khối điều khiển vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   Mọi thao tác sửa tư thế đi qua A.quickEdit (hoàn tác + phạm vi frame theo
   #pRange/#pRad sẵn có) hoặc clipEdit (cả clip, tự chụp snapshot).
   Tiền tố id: v9c*. Nhãn tiếng Việt, dùng được trên điện thoại, tương thích
   Chrome cũ (không dùng optional chaining / toán tử mới trong HTML inline).
   CHƯA NỐI PHÁT LẠI: constraint chỉ áp khi bấm nút / kéo thanh trượt (frame hiện
   tại). Đội tích hợp cần gọi CONSTRAINTS.applyConstraints(sc, p) sau
   POSE.evalLayer trong tick() — xem INTEGRATION-NEEDED trong báo cáo Đội F.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.CONSTRAINTS) return;
  const K = A.CONSTRAINTS, TS = () => S.target;
  const log = A.log, status = A.status;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; try { A.ensureAnim(); } catch (e) { status('Chưa có rig để tạo clip'); return null; } return S.anim ? sc : null; };
  const esc = s => A.esc ? A.esc(s) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const showRes = (r, okMsg) => {
    if (!r) return;
    if (r.ok === false) { status('Thiếu xương: ' + (r.missing || []).join(' · ')); log('CONSTRAINTS thiếu xương:', (r.missing || []).join('; ')); return; }
    if (r.missing && r.missing.length) status(okMsg + ' — thiếu: ' + r.missing.join(' · '));
    else status(okMsg);
  };
  /* thao tác cả clip có hoàn tác (mẫu 27_ui_ikfk2.js clipEdit) */
  function clipEdit(fn, label) {
    const sc = TS(); if (!sc || !S.anim) return status('Chưa có clip');
    try {
      const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('CONSTRAINTS: ' + label);
    } catch (e) { log('CONSTRAINTS lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  const qedit = (fn, label) => { if (!needAnim()) return; try { A.quickEdit(fn, label); } catch (e) { log('CONSTRAINTS lỗi:', e.message); status('Lỗi: ' + e.message); } };

  /* ---------- dựng khối điều khiển ---------- */
  const box = document.createElement('div');
  box.id = 'v9cbox';
  box.innerHTML = `
  <details class="sec" open><summary>Constraints + Drivers + Tay (v9 · Đội F)</summary><div>
    <div class="note">Constraint sống (COPY_ROTATION / LIMIT_ROTATION) + driver nắm tay 1 nút + 10 tư thế tay thật. Constraint áp khi bấm nút / kéo thanh trượt ở frame này — chưa tự áp lúc phát lại (đội tích hợp sẽ nối sau, xem báo cáo).</div>

    <div class="note" style="font-weight:bold">COPY_ROTATION — xương xoắn / vai theo thân…</div>
    <div class="row"><label>Đích (xoay theo)</label><select id="v9cCopyTgt"></select>
    <label>Nguồn</label><select id="v9cCopySrc"></select></div>
    <div class="row"><label>Ảnh hưởng (%)</label><input id="v9cCopyInf" type="range" min="0" max="100" value="100" style="flex:1"><span id="v9cCopyInfN">100%</span></div>
    <div class="row"><label>Trục</label><label><input type="checkbox" id="v9cCopyX" checked> X</label><label><input type="checkbox" id="v9cCopyY" checked> Y</label><label><input type="checkbox" id="v9cCopyZ" checked> Z</label>
    <button class="btn sec" id="v9cCopyAdd">+ Thêm COPY_ROTATION</button></div>
    <div class="row"><label>Bản lề mẫu</label><button class="btn sec" id="v9cCopySpine">Cột sống cong theo đoạn trên</button></div>
    <div id="v9cCopyList" class="note">—</div>

    <div class="note" style="font-weight:bold">LIMIT_ROTATION — bản lề 1 trục (khuỷu / gối chỉ gập 1 chiều)</div>
    <div class="row"><label>Khớp</label><select id="v9cLimJoint"></select>
    <label>Trục</label><select id="v9cLimAxis"><option value="x">X (gập)</option><option value="y">Y (xoắn)</option><option value="z">Z (nghiêng)</option></select></div>
    <div class="row"><label>Min (°)</label><input id="v9cLimMin" type="number" value="-5" step="1" style="max-width:70px">
    <label>Max (°)</label><input id="v9cLimMax" type="number" value="150" step="1" style="max-width:70px">
    <button class="btn sec" id="v9cLimAdd">+ Thêm LIMIT_ROTATION</button></div>
    <div class="row"><button class="btn sec" id="v9cHinge">+ Bản lề khuỷu + gối (mẫu ROM)</button>
    <button class="btn sec" id="v9cApplyLim">Kẹp frame này vào giới hạn</button></div>
    <div id="v9cLimList" class="note">—</div>

    <div class="note" style="font-weight:bold">Bảng ROM thống nhất (POSEX + IKFK2 + tay thật)</div>
    <div class="row"><button class="btn sec" id="v9cRomShow">Xem bảng ROM + chỗ lệch cũ</button>
    <button class="btn sec" id="v9cRomClamp">Kẹp frame này vào ROM</button></div>
    <div id="v9cRomOut" class="note">—</div>

    <div class="note" style="font-weight:bold">Driver — 1 nút → nhiều xương</div>
    <div class="row"><label>Bên</label><select id="v9cSide"><option value="L">Trái</option><option value="R">Phải</option><option value="both" selected>Cả hai</option></select></div>
    <div class="row"><label>Nắm tay 1 nút (%)</label><input id="v9cFist" type="range" min="0" max="100" value="0" style="flex:1"><span id="v9cFistN">0%</span></div>
    <div class="row"><label>Mở tay (%)</label><input id="v9cOpen" type="range" min="0" max="100" value="0" style="flex:1"><span id="v9cOpenN">0%</span></div>
    <div class="row"><label>Ngón cái đối diện (%)</label><input id="v9cOpp" type="range" min="0" max="100" value="0" style="flex:1"><span id="v9cOppN">0%</span></div>
    <div class="row"><label>Xoè ngón (%)</label><input id="v9cSpread" type="range" min="0" max="100" value="0" style="flex:1"><span id="v9cSpreadN">0%</span></div>
    <div class="btns"><button class="btn sec" id="v9cDrvApply">Áp driver (frame này)</button>
    <button class="btn sec" id="v9cDrvClip">Áp driver cả clip</button></div>
    <div class="row"><label>Co giãn giữ thể tích</label><button class="btn sec" id="v9cStretch">Kéo dài tay trái 120%</button><span id="v9cStretchOut" class="note">—</span></div>

    <div class="note" style="font-weight:bold">Gương (Mirror) — dùng RIG.mirrorMap</div>
    <div class="btns"><button class="btn sec" id="v9cMirAll">Gương cả tư thế L ↔ R</button>
    <button class="btn sec" id="v9cMirL2R">Chép trái → phải</button>
    <button class="btn sec" id="v9cMirR2L">Chép phải → trái</button>
    <button class="btn sec" id="v9cSymCheck">Kiểm tra đối xứng (mm)</button></div>
    <div id="v9cSymOut" class="note">—</div>

    <div class="note" style="font-weight:bold">Tư thế tay nhanh — theo tay người thật (hand_forms.json)</div>
    <div class="note">Đã ép quy tắc <b>DIP ≈ 0,67 × PIP</b> khi áp preset (DIP = min(DIP gốc, 0,67 × PIP) — vd. nắm đấm trỏ DIP 70° → 64°). Ngón cái gác ngang mặt trước đốt giữa trỏ–giữa, không bọc trong nắm.</div>
    <div class="btns" id="v9cHandBtns"></div>
    <div class="btns"><button class="btn sec" id="v9cHandClip">Áp tư thế tay cả clip</button>
    <button class="btn sec" id="v9cDipCheck">Kiểm tra DIP ≈ 0,67 × PIP</button></div>
    <div id="v9cHandOut" class="note">—</div>
  </div></details>`;
  $('p-pose').appendChild(box);

  /* ---------- danh sách khớp cho select ---------- */
  function fillJointSelects() {
    const sc = TS(); if (!sc) return;
    const opts = sc.joints.map(j => {
      const R = SK.roles(sc), role = Object.keys(R).find(r => R[r] === j);
      return '<option value="' + j + '">' + esc(sc.nodes[j].name) + (role ? ' (' + role + ')' : '') + '</option>';
    }).join('');
    for (const id of ['v9cCopyTgt', 'v9cCopySrc', 'v9cLimJoint']) { const el = $(id); if (el) el.innerHTML = opts; }
    const R = SK.roles(sc);
    if (R.chest != null) $('v9cCopyTgt').value = String(R.chest);
    if (R.spine != null) $('v9cCopySrc').value = String(R.spine);
    if (R.lowerarm_L != null) $('v9cLimJoint').value = String(R.lowerarm_L);
  }
  const FORM_ORDER = ['fist', 'palm_strike', 'buddha_palm', 'sword_finger', 'tiger_claw', 'eagle_claw', 'dragon_claw', 'crane_beak', 'rest_open', 'guard'];
  function buildHandButtons() {
    const wrap = $('v9cHandBtns'); if (!wrap) return;
    wrap.innerHTML = '';
    for (const id of FORM_ORDER) {
      const f = K.HAND_FORMS[id]; if (!f) continue;
      const b = document.createElement('button');
      b.className = 'btn sec'; b.textContent = f.label; b.dataset.form = id;
      b.onclick = () => applyHandForm(id, false);
      wrap.appendChild(b);
    }
  }
  let curForm = 'fist';
  function applyHandForm(id, wholeClip) {
    const sc = needSc(); if (!sc) return;
    curForm = id;
    const side = $('v9cSide').value;
    const run = p => { const r = K.applyHandForm(sc, p, side, id); showRes(r, 'Đã áp tư thế tay: ' + (K.HAND_FORMS[id] ? K.HAND_FORMS[id].label : id)); return r.joints; };
    if (wholeClip) {
      clipEdit((sc2, anim) => {
        for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc2, anim, k); const r = K.applyHandForm(sc2, p, side, id); POSE.writeFrame(anim, k, p, r.joints); }
      }, 'Đã áp tư thế tay ' + id + ' cả clip (' + S.anim.n + ' frame)');
    } else qedit(run, 'Đã áp tư thế tay: ' + (K.HAND_FORMS[id] ? K.HAND_FORMS[id].label : id));
    const sc2 = TS();
    if (sc2 && S.anim) {
      const p = POSE.sample(sc2, S.anim, frameK());
      const rows = K.checkDipRatio(sc2, p, side === 'both' ? 'both' : side);
      const bad = rows.filter(r => !r.ok);
      $('v9cHandOut').innerHTML = 'Đã áp <b>' + esc(K.HAND_FORMS[id].label) + '</b> (' + esc(side === 'both' ? 'cả hai tay' : side === 'L' ? 'tay trái' : 'tay phải') + ') — DIP đã ép = 0,67 × PIP. Kiểm DIP: ' + (bad.length ? bad.map(r => r.finger + ' ' + r.side + (r.missing ? ': không đo được (thiếu xương)' : ' thừa ' + r.excessDeg + '°')).join('; ') : 'đạt hết (DIP ≤ 0,67 × PIP + 2°)') + '.<br><span style="color:var(--muted,#888)">' + esc(K.HAND_FORMS[id].note || '') + '</span>';
    }
  }

  /* ---------- render danh sách constraint ---------- */
  function renderLists() {
    const sc = TS(); if (!sc) return;
    const cps = K.listCopyRotations(sc);
    $('v9cCopyList').innerHTML = cps.length ? cps.map(c =>
      '<div class="row"><span>' + esc(c.targetName) + ' ← ' + esc(c.sourceName) + ' · ' + Math.round(c.influence * 100) + '% · trục ' + esc(c.axes.toUpperCase()) + ' · ' + (c.on ? 'BẬT' : 'TẮT') + '</span>' +
      '<button class="btn sec" data-v9c-tog="copy:' + c.id + '">' + (c.on ? 'Tắt' : 'Bật') + '</button>' +
      '<button class="btn sec" data-v9c-del="copy:' + c.id + '">Xoá</button></div>').join('') : 'Chưa có COPY_ROTATION nào.';
    const lms = K.listLimitRotations(sc);
    $('v9cLimList').innerHTML = lms.length ? lms.map(c =>
      '<div class="row"><span>' + esc(c.jointName) + ' · trục ' + esc(c.axis.toUpperCase()) + ' [' + c.min + '°, ' + c.max + '°] · ' + (c.on ? 'BẬT' : 'TẮT') + '</span>' +
      '<button class="btn sec" data-v9c-tog="limit:' + c.id + '">' + (c.on ? 'Tắt' : 'Bật') + '</button>' +
      '<button class="btn sec" data-v9c-del="limit:' + c.id + '">Xoá</button></div>').join('') : 'Chưa có LIMIT_ROTATION nào.';
  }
  box.addEventListener('click', ev => {
    const t = ev.target.closest('[data-v9c-tog],[data-v9c-del]'); if (!t) return;
    const sc = needSc(); if (!sc) return;
    const kind = (t.dataset.v9cTog || t.dataset.v9cDel || '').split(':');
    const id = kind[1];
    if (t.dataset.v9cTog) {
      if (kind[0] === 'copy') { const c = K.listCopyRotations(sc).find(x => x.id === id); K.setCopyRotationOn(sc, id, !(c && c.on)); }
      else { const c = K.listLimitRotations(sc).find(x => x.id === id); K.setLimitRotationOn(sc, id, !(c && c.on)); }
      status('Đã đổi bật/tắt constraint ' + id);
    } else {
      if (kind[0] === 'copy') K.removeCopyRotation(sc, id); else K.removeLimitRotation(sc, id);
      status('Đã xoá constraint ' + id);
    }
    renderLists();
  });

  /* ---------- COPY_ROTATION ---------- */
  $('v9cCopyInf').addEventListener('input', () => { $('v9cCopyInfN').textContent = $('v9cCopyInf').value + '%'; });
  $('v9cCopyAdd').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const axes = ($('v9cCopyX').checked ? 'x' : '') + ($('v9cCopyY').checked ? 'y' : '') + ($('v9cCopyZ').checked ? 'z' : '');
    const r = K.addCopyRotation(sc, +$('v9cCopyTgt').value, +$('v9cCopySrc').value, (+$('v9cCopyInf').value) / 100, axes || 'xyz');
    showRes(r, r.ok ? 'Đã thêm COPY_ROTATION: ' + r.constraint.targetName + ' ← ' + r.constraint.sourceName : '');
    renderLists();
  };
  $('v9cCopySpine').onclick = () => {
    const sc = needSc(); if (!sc) return;
    if (!A.RIGIFY || !A.RIGIFY.generateRig) return status('Cần module RIGIFY (chưa nạp) để sinh COPY_ROTATION cột sống');
    // Lấy descriptor COPY_ROT từ RIGIFY rồi đăng ký thành constraint sống ở đây
    const R = SK.roles(sc), sp = A.IKFK2 && A.IKFK2.spineJoints ? A.IKFK2.spineJoints(sc) : null;
    if (!sp || sp.length < 2) return status('Rig này không nhận ra chuỗi cột sống');
    let n = 0;
    for (let i = 1; i < sp.length; i++) { const r = K.addCopyRotation(sc, sp[i], sp[i - 1], 1 / sp.length, 'xyz', { note: 'cột sống cong theo đoạn trên (từ RIGIFY.generateRig)' }); if (r.ok) n++; }
    status(n ? 'Đã thêm ' + n + ' COPY_ROTATION cột sống (ảnh hưởng 1/' + sp.length + ' mỗi đoạn)' : 'Không thêm được COPY_ROTATION cột sống');
    renderLists();
  };

  /* ---------- LIMIT_ROTATION ---------- */
  $('v9cLimAdd').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const r = K.addLimitRotation(sc, +$('v9cLimJoint').value, $('v9cLimAxis').value, +$('v9cLimMin').value, +$('v9cLimMax').value);
    showRes(r, r.ok ? 'Đã thêm LIMIT_ROTATION: ' + r.constraint.jointName + ' trục ' + r.constraint.axis.toUpperCase() + ' [' + r.constraint.min + '°, ' + r.constraint.max + '°]' : '');
    renderLists();
  };
  $('v9cHinge').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const r = K.addHingeDefaults(sc);
    showRes(r, 'Đã thêm ' + r.added.length + ' bản lề khuỷu + gối từ ROM thống nhất');
    renderLists();
  };
  $('v9cApplyLim').onclick = () => qedit(p => {
    const sc = TS(), r = K.applyConstraints(sc, p, { rom: false });
    status('Đã kẹp constraint: ' + r.joints.length + ' khớp đổi · đã kẹp ' + r.clampedDeg + '°' + (r.missing.length ? ' · thiếu: ' + r.missing.join(' · ') : ''));
    return r.joints;
  }, 'Đã áp constraint (COPY + LIMIT) frame này');

  /* ---------- ROM ---------- */
  $('v9cRomShow').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const rom = K.unifiedROM(sc);
    const rows = Object.entries(rom.table).map(([k, v]) => '<div class="row"><span>' + esc(k) + '</span><span class="mono">[' + v.join(', ') + ']</span></div>').join('');
    const diffs = rom.diffs.length ? rom.diffs.map(d =>
      '<div>• <b>' + esc(d.joint) + ' · ' + esc(d.field) + '</b>: POSEX ' + JSON.stringify(d.posex) + ' vs IKFK2 ' + JSON.stringify(d.ikfk2) + (d.real ? ' vs thật ' + JSON.stringify(d.real) : '') + ' → chọn ' + JSON.stringify(d.chosen) + ' — ' + esc(d.reason) + '</div>').join('') : 'Không lệch.';
    const fingers = Object.entries(rom.finger).map(([k, v]) => esc(k) + ' [' + v.join(', ') + ']').join(' · ');
    $('v9cRomOut').innerHTML = '<b>Bảng ROM thống nhất</b> [X gập, Y xoắn, Z nghiêng] (độ):<br>' + rows +
      '<br><b>Ngón tay</b> [MCP, PIP, DIP]: ' + fingers +
      '<br><br><b>Chỗ 2 bảng cũ lệch nhau (đã chọn phía chặt hơn):</b><br>' + diffs +
      '<br><span style="color:var(--muted,#888)">Quy tắc: ' + esc(rom.rule) + '</span>';
    status('Đã hiện bảng ROM thống nhất (' + rom.diffs.length + ' chỗ lệch cũ)');
  };
  $('v9cRomClamp').onclick = () => qedit(p => {
    const sc = TS(), r = K.clampToROM(sc, p);
    status('Đã kẹp vào ROM thống nhất: ' + r.joints + ' khớp · ' + r.deg + '°');
    return sc.joints;
  }, 'Đã kẹp frame này vào ROM thống nhất');

  /* ---------- DRIVER ---------- */
  const drvIds = ['Fist', 'Open', 'Opp', 'Spread'];
  const drvKeys = { Fist: 'fist', Open: 'open', Opp: 'thumbOpp', Spread: 'spread' };
  for (const k of drvIds) $('v9c' + k).addEventListener('input', () => { $('v9c' + k + 'N').textContent = $('v9c' + k).value + '%'; });
  const drvValues = () => { const o = {}; for (const k of drvIds) o[drvKeys[k]] = (+$('v9c' + k).value) / 100; return o; };
  $('v9cDrvApply').onclick = () => qedit(p => {
    const sc = TS(), r = K.applyDrivers(sc, p, drvValues());
    showRes(r, 'Đã áp driver: ' + r.applied.map(a => a.driver + ' ' + Math.round(a.value * 100) + '%').join(' · '));
    return r.joints;
  }, 'Đã áp driver frame này');
  $('v9cDrvClip').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    const vals = drvValues();
    clipEdit((sc2, anim) => {
      for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc2, anim, k); const r = K.applyDrivers(sc2, p, vals); POSE.writeFrame(anim, k, p, r.joints); }
    }, 'Đã áp driver cả clip (' + S.anim.n + ' frame)');
  };
  $('v9cStretch').onclick = () => {
    const sc = needSc(); if (!sc) return;
    if (!A.IKFK3 || !A.IKFK3.descOf) return status('Cần module IKFK3 (chưa nạp) để co giãn chi');
    qedit(p => {
      const d = A.IKFK3.descOf(sc, 'armL');
      if (!d) { status('Rig này không có chuỗi tay trái (armL)'); return []; }
      const W = POSE.world(p), root = M.m4pos(W[d.joints[0]]);
      const dir = M.norm(M.sub(M.m4pos(W[d.joints[d.joints.length - 1]]), root));
      const rest = A.IKFK3.restLen(sc, d);
      const T = M.add(root, M.scl(dir, rest * 1.2));
      const r = K.stretchVolumePreserving(p, 'armL', T, {});
      $('v9cStretchOut').textContent = r.ok ? ('dài ×' + r.stretch + ' · tiết diện co ×' + r.girthScale + ' (r\' = r/√s, thể tích không đổi)') : ('thiếu: ' + (r.missing || []).join('; '));
      showRes(r, r.ok ? 'Tay trái dài 120%, tiết diện co ×' + r.girthScale : '');
      return d.joints;
    }, 'Đã kéo dài tay trái 120% (giữ thể tích)');
  };

  /* ---------- MIRROR ---------- */
  $('v9cMirAll').onclick = () => qedit(p => {
    const sc = TS(), r = K.mirrorPose(sc, p);
    return r.joints;
  }, 'Đã gương cả tư thế L ↔ R');
  $('v9cMirL2R').onclick = () => qedit(p => {
    const sc = TS(), r = K.mirrorSide(sc, p, 'L');
    return r.joints;
  }, 'Đã chép bên trái sang phải');
  $('v9cMirR2L').onclick = () => qedit(p => {
    const sc = TS(), r = K.mirrorSide(sc, p, 'R');
    return r.joints;
  }, 'Đã chép bên phải sang trái');
  $('v9cSymCheck').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    const p = POSE.sample(sc, S.anim, frameK());
    const r = K.checkSymmetry(sc, p);
    $('v9cSymOut').innerHTML = 'Sai số đối xứng frame ' + frameK() + ': tối đa <b>' + r.maxErrMm + ' mm</b> (khớp ' + esc(r.worstJoint) + ') · trung bình ' + r.meanErrMm + ' mm / ' + r.joints + ' khớp. 0 mm = đối xứng hoàn hảo.';
    status('Đối xứng: lệch tối đa ' + r.maxErrMm + ' mm');
  };

  /* ---------- TƯ THẾ TAY ---------- */
  $('v9cHandClip').onclick = () => applyHandForm(curForm, true);
  $('v9cDipCheck').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    const p = POSE.sample(sc, S.anim, frameK());
    const side = $('v9cSide').value;
    const rows = K.checkDipRatio(sc, p, side === 'both' ? 'both' : side);
    const bad = rows.filter(r => !r.ok);
    $('v9cHandOut').innerHTML = rows.map(r => r.ok === false && r.missing ? (esc(r.finger + ' ' + r.side) + ': không đo được') :
      (esc(r.finger + ' ' + r.side) + ': [' + r.angles.join('/') + ']° · DIP đích ' + r.dipTarget + '° ' + (r.ok ? '✓' : '✗ ' + (r.excessDeg != null ? 'thừa ' + r.excessDeg + '°' : 'không đo được')))).join('<br>') +
      '<br><b>' + (bad.length ? bad.length + ' ngón vi phạm DIP ≈ 0,67 × PIP — áp lại preset để ép.' : 'Đạt hết: DIP ≤ 0,67 × PIP + 2° trên mọi ngón đo được.') + '</b>';
    status(bad.length ? bad.length + ' ngón vi phạm quy tắc DIP' : 'DIP đạt quy tắc 0,67 × PIP');
  };

  /* ---------- khởi tạo / đổi rig ---------- */
  function refresh() {
    fillJointSelects();
    buildHandButtons();
    renderLists();
    const sc = TS();
    if (sc) {
      try {
        const rom = K.unifiedROM(sc);
        $('v9cRomOut').innerHTML = 'ROM thống nhất đã nạp: ' + Object.keys(rom.table).length + ' vai trò khớp + 5 ngón · <b>' + rom.diffs.length + ' chỗ 2 bảng cũ lệch nhau</b> — bấm “Xem bảng ROM” để xem chi tiết.';
      } catch (e) { /* để nút Xem bảng báo lỗi */ }
    }
  }
  if (S.onTarget) S.onTarget.push(refresh);
  refresh();
})();
