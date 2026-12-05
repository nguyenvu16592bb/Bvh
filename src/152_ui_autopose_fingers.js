"use strict";
/* 152_ui_autopose_fingers.js — giao diện tab "✋ Ngón tay (AI)" (Đội 3)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 140_ui_mocapio.js).
   Mọi tính toán qua AUTOPOSEFINGERS (151) + module đã có:
     · Áp hình / đo: AF.applyForm / AF.measureForm / AF.detectRig / AF.handScale.
     · Sửa 1 frame: A.quickEdit (13_ui_rig.js) — có undo qua commit().
     · Bake nhiều frame: CORE.commands.clipCommand (117) khi có, không thì
       ghi trực tiếp bằng POSE.writeFrame + ghi rõ trong pane.
     · Tay theo tư thế toàn thân: AF.autoFormForPreset (PRESETS 98).
     · Chạm đích/mặt phẳng §4H: AF.reachToPoint / AF.reachToPlane (Fix B 98).
   GHI RÕ TRONG PANE (không giấu):
     · "AI" ở đây là PROCEDURAL (bảng góc mục tiêu → FK → nội suy), KHÔNG có
       AI model thật, KHÔNG có API key, KHÔNG có nút giả.
     · Ngón tay mocap/video là procedural-overlay (MediaPipe Hands mất tay ở
       đa số frame toàn thân; CMU = 0 thông tin ngón).
     · Rig 41 xương: DIP không có xương — báo rõ, không áp dụng; rig 33 xương
       (demo hoathuong2): chỉ chỉnh được ngón trỏ.
   GHI CHÚ TÍCH HỢP (đội tích hợp): module 151/152 CHƯA đăng ký vào NEW_MODULES
   trong build-carong.py (task cấm sửa loader/build) — thêm 2 entry sau entry
   140 ('151_autopose_fingers.js' key AUTOPOSEFINGERS, '152_ui_autopose_fingers.js'
   key UI_AUTOPOSEFINGERS) rồi chạy python3 build-carong.py; loader sẽ đếm 51/51.
   Thứ tự nạp: 151 sau 98_cascadeur.js (cần CASCADEUR.HAND_FORMS) và sau
   10_pose.js/02_skel.js; 152 sau 151. */
(() => {
  const A = window.BVHAPP; if (!A || !A.AUTOPOSEFINGERS) return;
  const X = A.AUTOPOSEFINGERS, S = A.S, $ = id => document.getElementById(id);
  if ($('p-autoposefingers')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;
  const needTarget = function (outId) {
    if (!S.target) { out(outId, 'Chưa có rig đích — mở model ở tab ★ Nhập / Xuất, hoặc chờ demo tự nạp.'); return null; }
    return S.target;
  };
  const out = function (id, h) { const el = $(id); if (el) el.innerHTML = h; };
  const curFrame = function () { return S.anim ? Math.max(0, Math.min(S.anim.n - 1, Math.round(S.frame))) : 0; };
  const curClip = function () { return S.anim || null; };
  const fmtDeg = function (v) { return (v == null ? '—' : (+v).toFixed(1) + '°'); };
  const fmtMm = function (v) { return (v == null ? '—' : (+v).toFixed(1) + ' mm'); };
  const formOptions = function () {
    return X.formIds().map(id => { const f = X.formOf(id); return '<option value="' + id + '">' + esc(f.label) + '</option>'; }).join('');
  };
  const intentOptions = function () {
    return Object.entries(X.INTENTS).map(([id, it]) => '<option value="' + id + '">' + esc(it.label) + '</option>').join('');
  };
  const presetOptions = function () {
    if (typeof CASCADEUR === 'undefined' || !CASCADEUR.PRESETS) return '<option value="">(CASCADEUR 98 chưa nạp)</option>';
    return Object.entries(CASCADEUR.PRESETS).map(([id, pr]) =>
      '<option value="' + id + '">' + esc(pr.label) + (pr.hands ? ' — tay ' + (pr.hands.L || '?') + '/' + (pr.hands.R || '?') : '') + '</option>').join('');
  };
  // Bake nhiều frame qua CORE.commands.clipCommand khi có (undo được), không thì ghi trực tiếp.
  const bakeClip = function (label, anim, joints, mutateFn) {
    const CORE = A.CORE;
    if (CORE && CORE.commands && typeof CORE.commands.clipCommand === 'function') {
      const r = CORE.commands.clipCommand(label, anim, joints, mutateFn);
      return r && r.ok !== false ? { ok: true, via: 'CORE.commands.clipCommand (undo được)' } : { ok: false, error: (r && r.error) || 'clipCommand lỗi' };
    }
    try { mutateFn(anim); return { ok: true, via: 'ghi trực tiếp POSE.writeFrame (CORE 117 chưa nạp — KHÔNG undo được, xem ghi chú)' }; }
    catch (e) { return { ok: false, error: e.message }; }
  };

  const tab = document.createElement('button');
  tab.textContent = '✋ Ngón tay (AI)';
  tab.dataset.t = 'autoposefingers';
  tabs.appendChild(tab);
  const pane = document.createElement('section');
  pane.id = 'p-autoposefingers';
  pane.className = 'pane';
  /* Đội 9 (2026-12-06): KHÔNG đặt pane.style.display='none' ở đây — class
     .on của hệ tab chung (12_ui.js:15-16 + 00_shell.css:31 .pane.on) mới là
     công tắc hiển thị. Inline display:none đè class .on nên bấm tab bao nhiêu
     lần pane cũng không hiện (lỗi phát hiện khi kiểm trình duyệt vòng tích hợp). */
  tabs.parentNode.appendChild(pane);
  pane.innerHTML =
    '<h2>✋ AI AutoPosing Fingers + Cử chỉ bàn tay <span style="font-weight:normal;font-size:12px">(151/152 — Đội 3)</span></h2>' +
    '<div class="note" style="border:1px solid #b96;padding:6px 8px;margin:6px 0"><b>“AI” ở đây là PROCEDURAL — không phải AI model thật.</b> ' +
    'Chọn ý định / hình tay → tự đặt góc các khớp ngón theo bảng góc mục tiêu hand_forms.json (AAOS/Buchholz, 10 hình tay) → FK + nội suy smoothstep. ' +
    'KHÔNG có API key, KHÔNG gọi model nào. Ngón tay mocap/video cũng là <b>procedural-overlay</b> (MediaPipe Hands mất tay ở đa số frame toàn thân; CMU = 0 thông tin ngón) — ghi rõ, không gọi là mocap ngón.</div>' +
    '<div class="row"><button id="afRig">Kiểm tra rig (xương ngón)</button><span id="afRigOut" style="margin-left:6px"></span></div>' +
    '<div id="afRigDetail" style="margin:4px 0"></div>' +
    '<h3>1 · Ý định cử chỉ → hình tay (procedural)</h3>' +
    '<div class="row"><select id="afIntent">' + intentOptions() + '</select>' +
    '<button id="afIntentGo">Áp 2 tay (frame hiện tại)</button>' +
    '<button id="afIntentL">Chỉ tay trái</button><button id="afIntentR">Chỉ tay phải</button></div>' +
    '<div id="afIntentOut" style="margin:4px 0"></div>' +
    '<h3>2 · Hình tay từng bên + tự động theo tư thế toàn thân</h3>' +
    '<div class="row">Tay trái <select id="afFormL">' + formOptions() + '</select>' +
    'Tay phải <select id="afFormR">' + formOptions() + '</select>' +
    '<button id="afFormGo">Áp 2 tay</button></div>' +
    '<div class="row">Preset toàn thân <select id="afPreset">' + presetOptions() + '</select>' +
    '<button id="afPresetGo">Lấy tay theo preset này</button></div>' +
    '<div id="afFormOut" style="margin:4px 0"></div>' +
    '<h3>3 · Chỉnh từng ngón / từng đốt (frame hiện tại)</h3>' +
    '<div class="row">Tay <select id="afSide"><option value="L">Trái</option><option value="R" selected>Phải</option></select>' +
    'Ngón <select id="afFinger"><option value="index">Trỏ</option><option value="middle">Giữa</option><option value="ring">Áp út</option><option value="pinky">Út</option><option value="thumb">Cái</option></select>' +
    'Khớp <select id="afJoint"><option value="0">MCP (gốc)</option><option value="1">PIP (giữa)</option><option value="2">DIP (ngọn)</option></select></div>' +
    '<div class="row">Góc mục tiêu (°) <input id="afAngle" type="number" value="45" min="0" max="100" step="1" style="width:64px">' +
    '<label><input id="afCouple" type="checkbox" checked> Khóa DIP = 0,67 × PIP</label>' +
    '<button id="afJointGo">Áp khớp này</button></div>' +
    '<div class="row">Đối ngón cái CMC (°) <input id="afOpp" type="number" value="40" min="0" max="61" step="1" style="width:64px">' +
    '<button id="afOppGo">Áp đối ngón</button></div>' +
    '<div id="afJointOut" style="margin:4px 0"></div>' +
    '<h3>4 · Chuyển hình tay trong đòn (mở khi vung → khép lúc tiếp xúc, 3–8 frame)</h3>' +
    '<div class="row">Từ <select id="afMorphA">' + formOptions() + '</select> sang <select id="afMorphB">' + formOptions() + '</select>' +
    'trong <input id="afMorphN" type="number" value="5" min="3" max="8" step="1" style="width:48px"> frame, bắt đầu frame ' +
    '<input id="afMorphF0" type="number" value="0" min="0" step="1" style="width:56px">' +
    '<button id="afMorphGo">Bake lên clip</button><button id="afMorphPrev">Xem trước (áp hình đích ở frame hiện tại)</button></div>' +
    '<div id="afMorphOut" style="margin:4px 0"></div>' +
    '<h3>5 · Đo hình tay hiện tại (so với bảng chuẩn)</h3>' +
    '<div class="row"><select id="afMeasureForm">' + formOptions() + '</select>' +
    '<button id="afMeasureGo">Đo 2 tay</button></div>' +
    '<div id="afMeasureOut" style="margin:4px 0"></div>' +
    '<h3>6 · Tay chạm điểm / mặt phẳng (§4H — procedural, không va chạm mesh)</h3>' +
    '<div class="row">Đích X/Y/Z (m) <input id="afTx" type="number" value="0.3" step="0.05" style="width:64px"><input id="afTy" type="number" value="1.2" step="0.05" style="width:64px"><input id="afTz" type="number" value="0.4" step="0.05" style="width:64px">' +
    'Tay <select id="afReachSide"><option value="R" selected>Phải</option><option value="L">Trái</option></select>' +
    'Hình <select id="afReachForm">' + formOptions() + '</select>' +
    '<button id="afReachGo">Đưa tay tới điểm</button></div>' +
    '<div class="row">Mặt phẳng (tường): điểm <input id="afPx" type="number" value="0.4" step="0.05" style="width:64px"><input id="afPy" type="number" value="1.2" step="0.05" style="width:64px"><input id="afPz" type="number" value="0" step="0.05" style="width:64px">' +
    'pháp tuyến <input id="afNx" type="number" value="1" step="1" style="width:44px"><input id="afNy" type="number" value="0" step="1" style="width:44px"><input id="afNz" type="number" value="0" step="1" style="width:44px">' +
    '<button id="afPlaneGo">Chạm mặt phẳng</button></div>' +
    '<div id="afReachOut" style="margin:4px 0"></div>' +
    '<div class="note">Giới hạn nói thẳng: rig 41 xương (Mixamo) chỉ có MCP+PIP — DIP báo “không có xương, không áp dụng”; rig demo 33 xương chỉ có ngón trỏ; ' +
    'góc mục tiêu là TUYỆT ĐỐI (áp 2 lần cho cùng kết quả); khớp nào có độ cong nghỉ lệch nhiều khỏi mặt phẳng gập (vd trỏ trái file Lệnh Hồ Sung) sẽ còn lệch vài chục độ — xem bảng đo mục 5, đó là giới hạn bind pose, không phải lỗi thuật toán. ' +
    'Chi tiết đo thật: AUTOPOSE-FINGERS-REPORT.md.</div>';

  const applyToFrame = function (label, fn) {
    const sc = needTarget('afFormOut'); if (!sc) return;
    if (typeof A.quickEdit !== 'function') { out('afFormOut', 'Thiếu A.quickEdit (13_ui_rig.js) — không sửa được frame.'); return; }
    try {
      A.quickEdit(p => {
        const r = fn(p, sc);
        if (!r.ok) { out('afFormOut', 'Lỗi: ' + (r.missing || []).join('; ')); return sc.joints; }
        return r.joints || sc.joints;
      }, label);
    } catch (e) { out('afFormOut', 'Lỗi: ' + e.message); }
  };
  const jointsOfHand = function (sc, side) {
    const js = [];
    const ch = X.fingerChains(sc, side);
    for (const v of Object.values(ch)) for (const j of v) js.push(j);
    const R = (typeof SK !== 'undefined' && SK.roles) ? SK.roles(sc) : {};
    if (R['hand_' + side] != null) js.push(R['hand_' + side]);
    return js;
  };

  $('afRig').onclick = () => {
    const sc = needTarget('afRigDetail'); if (!sc) return;
    const d = X.detectRig(sc);
    if (!d.ok) { out('afRigDetail', 'Lỗi: ' + (d.missing || []).join('; ')); return; }
    $('afRigOut').textContent = d.joints + ' xương · ' + d.cls;
    let h = '<table><tr><th>Tay</th><th>Trỏ</th><th>Giữa</th><th>Áp út</th><th>Út</th><th>Cái</th><th>Loại</th></tr>';
    for (const s of ['L', 'R']) {
      const sd = d.sides[s];
      h += '<tr><td>' + (s === 'L' ? 'Trái' : 'Phải') + '</td>';
      for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
        const p = sd.per[f];
        h += '<td style="' + (p.bones === 0 ? 'color:#c00' : p.bones < 3 ? 'color:#b80' : '') + '">' + p.bones + ' xương' + (p.missing.length ? '<br><small>' + esc(p.missing.join('; ')) + '</small>' : '') + '</td>';
      }
      h += '<td>' + esc(sd.cls) + '</td></tr>';
    }
    h += '</table>';
    const hsL = X.handScale(sc, 'L'), hsR = X.handScale(sc, 'R');
    h += '<div>Tay dài: trái ' + (hsL.ok ? hsL.handLenMm + ' mm (×' + hsL.scale + ')' : '—') + ' · phải ' + (hsR.ok ? hsR.handLenMm + ' mm (×' + hsR.scale + ')' : '—') + ' (người thật 180 mm; góc ° chuyển thẳng, mm × hệ số).</div>';
    out('afRigDetail', h);
  };

  $('afIntentGo').onclick = () => {
    const it = X.intentOf($('afIntent').value); if (!it) return;
    applyToFrame('AutoPose ý định: ' + it.label, (p, sc2) => {
      const js = [];
      for (const side of ['L', 'R']) { const r = X.applyForm(p, sc2, side, it.form, { reset: true }); if (r.ok) js.push(...jointsOfHand(sc2, side)); }
      return { ok: true, joints: js };
    });
    out('afIntentOut', '<b>' + esc(it.label) + '</b> → hình <b>' + esc(X.formOf(it.form).label) + '</b> (procedural). ' + esc(it.note));
  };
  const applyIntentOne = function (side) {
    const it = X.intentOf($('afIntent').value); if (!it) return;
    applyToFrame('AutoPose ý định: ' + it.label + ' (' + side + ')', (p, sc2) => {
      const r = X.applyForm(p, sc2, side, it.form, { reset: true });
      if (!r.ok) return r;
      return { ok: true, joints: jointsOfHand(sc2, side) };
    });
    out('afIntentOut', '<b>' + esc(it.label) + '</b> → tay ' + (side === 'L' ? 'trái' : 'phải') + ': hình <b>' + esc(X.formOf(it.form).label) + '</b>.');
  };
  $('afIntentL').onclick = () => applyIntentOne('L');
  $('afIntentR').onclick = () => applyIntentOne('R');

  $('afFormGo').onclick = () => {
    const fL = $('afFormL').value, fR = $('afFormR').value;
    applyToFrame('AutoPose hình tay', (p, sc2) => {
      const js = [];
      const rL = X.applyForm(p, sc2, 'L', fL, { reset: true });
      const rR = X.applyForm(p, sc2, 'R', fR, { reset: true });
      if (!rL.ok && !rR.ok) return { ok: false, missing: (rL.missing || []).concat(rR.missing || []) };
      if (rL.ok) js.push(...jointsOfHand(sc2, 'L'));
      if (rR.ok) js.push(...jointsOfHand(sc2, 'R'));
      return { ok: true, joints: js };
    });
    out('afFormOut', 'Đã áp: trái <b>' + esc(X.formOf(fL).label) + '</b> · phải <b>' + esc(X.formOf(fR).label) + '</b> (frame ' + curFrame() + ').');
  };
  $('afPresetGo').onclick = () => {
    const pid = $('afPreset').value; if (!pid) return;
    const pr = X.autoFormForPreset(pid);
    if (!pr.ok) { out('afFormOut', 'Lỗi: ' + (pr.missing || []).join('; ')); return; }
    applyToFrame('AutoPose tay theo preset ' + pid, (p, sc2) => {
      const js = [];
      for (const side of ['L', 'R']) {
        const fid = pr.hands[side]; if (!fid) continue;
        const r = X.applyForm(p, sc2, side, fid, { reset: true });
        if (r.ok) js.push(...jointsOfHand(sc2, side));
      }
      return { ok: true, joints: js };
    });
    out('afFormOut', 'Preset <b>' + esc(pr.label) + '</b> → tay trái <b>' + esc(pr.hands.L ? X.formOf(pr.hands.L).label : '—') + '</b> · tay phải <b>' + esc(pr.hands.R ? X.formOf(pr.hands.R).label : '—') + '</b>.');
  };

  $('afJointGo').onclick = () => {
    const side = $('afSide').value, finger = $('afFinger').value, joint = +$('afJoint').value;
    const ang = +$('afAngle').value;
    const couple = $('afCouple').checked;
    applyToFrame('Chỉnh ngón ' + finger + ' khớp ' + joint, (p, sc2) => {
      const r = X.setFingerJoint(p, sc2, side, finger, joint, ang, { coupleDip: couple });
      if (!r.ok) return r;
      return { ok: true, joints: jointsOfHand(sc2, side) };
    });
    const scJ = needTarget('afJointOut'); if (!scJ) return;
    const m = X.measureFinger(POSE.sample(scJ, curClip(), curFrame()), scJ, side, finger);
    out('afJointOut', 'Đã đặt ' + esc(finger) + ' khớp ' + ['MCP', 'PIP', 'DIP'][joint] + ' = ' + ang + '° (' + (side === 'L' ? 'trái' : 'phải') + ').' +
      (m.ok ? ' Đo lại: ' + m.angles.map((a, i) => m.names[i] + ' ' + a + '°').join(' · ') + '.' : '') +
      (couple ? ' DIP khóa = 0,67 × PIP.' : ' DIP KHÔNG khóa (trái Buchholz).'));
  };
  $('afOppGo').onclick = () => {
    const side = $('afSide').value, deg = +$('afOpp').value;
    applyToFrame('Đối ngón cái ' + side, (p, sc2) => {
      const r = X.setThumbOpposition(p, sc2, side, deg, {});
      if (!r.ok) return r;
      return { ok: true, joints: jointsOfHand(sc2, side) };
    });
    out('afJointOut', 'Đã áp đối ngón cái ' + (side === 'L' ? 'trái' : 'phải') + ' = ' + deg + '° (CMC, tối đa 61°).');
  };

  $('afMorphGo').onclick = () => {
    const sc = needTarget('afMorphOut'); if (!sc) return;
    const anim = curClip(); if (!anim) { out('afMorphOut', 'Chưa có clip — mở clip ở Timeline trước.'); return; }
    const formA = $('afMorphA').value, formB = $('afMorphB').value;
    const n = Math.max(3, Math.min(8, +$('afMorphN').value || 5));
    const f0 = Math.max(0, +$('afMorphF0').value || 0);
    const sides = ['L', 'R'];
    const joints = [];
    for (const s of sides) joints.push(...jointsOfHand(sc, s));
    const res = bakeClip('AutoPose chuyển hình tay ' + formA + '→' + formB, anim, joints, (an) => {
      for (const s of sides) {
        const r = X.bakeHandTransition(sc, an, s, formA, formB, f0, f0 + n, { fps: anim.fps || 30 });
        if (!r.ok) throw new Error((r.missing || []).join('; '));
      }
    });
    out('afMorphOut', res.ok ? ('Đã bake chuyển hình <b>' + esc(X.formOf(formA).label) + ' → ' + esc(X.formOf(formB).label) + '</b> trong ' + n + ' frame (f' + f0 + '–f' + (f0 + n) + ', 2 tay). ' + esc(res.via) + '.')
      : ('Bake lỗi: ' + esc(res.error || 'không rõ')));
  };
  $('afMorphPrev').onclick = () => {
    const formB = $('afMorphB').value;
    applyToFrame('Xem trước hình tay ' + formB, (p, sc2) => {
      const js = [];
      for (const side of ['L', 'R']) { const r = X.applyForm(p, sc2, side, formB, { reset: true }); if (r.ok) js.push(...jointsOfHand(sc2, side)); }
      return { ok: true, joints: js };
    });
    out('afMorphOut', 'Xem trước hình đích <b>' + esc(X.formOf(formB).label) + '</b> ở frame hiện tại (chưa bake).');
  };

  $('afMeasureGo').onclick = () => {
    const sc = needTarget('afMeasureOut'); if (!sc) return;
    const formId = $('afMeasureForm').value;
    const anim = curClip();
    const p = POSE.sample(sc, anim, curFrame());
    let h = '<table><tr><th>Tay / Ngón</th><th>MCP đạt / mục tiêu</th><th>PIP đạt / mục tiêu</th><th>DIP đạt / mục tiêu</th><th>DIP/PIP</th><th>Tip–mặt MCP (mm)</th></tr>';
    for (const side of ['L', 'R']) {
      const m = X.measureForm(p, sc, side, formId);
      if (!m.ok) { h += '<tr><td>' + (side === 'L' ? 'Trái' : 'Phải') + '</td><td colspan="5">Lỗi: ' + esc((m.missing || []).join('; ')) + '</td></tr>'; continue; }
      for (const f of ['index', 'middle', 'ring', 'pinky']) {
        const fg = m.fingers[f];
        if (!fg || fg.missing) { h += '<tr><td>' + (side === 'L' ? 'Trái' : 'Phải') + ' · ' + esc(f) + '</td><td colspan="5" style="color:#c00">không có xương — không áp dụng</td></tr>'; continue; }
        const cell = (i) => fg.angles[i] != null ? fmtDeg(fg.angles[i]) + ' / ' + fmtDeg(fg.target[i]) : '—';
        h += '<tr><td>' + (side === 'L' ? 'Trái' : 'Phải') + ' · ' + esc(f) + '</td><td>' + cell(0) + '</td><td>' + cell(1) + '</td><td>' + cell(2) + '</td><td>' + (fg.dipPipRatio != null ? fg.dipPipRatio + ' (chuẩn 0,67)' : '—') + '</td><td>' + fmtMm(fg.tipPlaneMm) + ' (mặt lòng bàn tay ≈ ' + fmtMm(fg.tipSurfaceMm) + ')</td></tr>';
      }
      const th = m.thumb;
      h += '<tr><td>' + (side === 'L' ? 'Trái' : 'Phải') + ' · <b>Cái</b></td><td colspan="5">' +
        (th.missing ? '<span style="color:#c00">không có xương cái — không áp dụng</span>'
          : ('MCP ' + fmtDeg(th.angles[0]) + ' / ' + fmtDeg(th.target[0]) + ' · IP ' + fmtDeg(th.angles[1]) + ' / ' + fmtDeg(th.target[1]) +
            ' · đầu cái tới đốt giữa trỏ–giữa: ' + fmtMm(th.tipGapMm) + ' (' + esc(th.tipGapWhere || '') + ') → <b>' + esc(th.verdict) + '</b>')) + '</td></tr>';
      h += '<tr><td colspan="6">Lệch lớn nhất: <b>' + fmtDeg(m.worstErrDeg) + '</b> · DIP/PIP TB: <b>' + m.dipPipMeanRatio + '</b> (chuẩn 0,67, lệch ' + m.dipPipErr + ') · tip–palm mục tiêu JSON: ' + m.tipPalmTargetMm + ' mm thật (' + m.tipPalmTargetChibiMm + ' mm theo tỉ lệ tay rig ×' + m.scale + ').</td></tr>';
    }
    h += '</table>';
    out('afMeasureOut', h);
  };

  $('afReachGo').onclick = () => {
    const sc = needTarget('afReachOut'); if (!sc) return;
    const side = $('afReachSide').value;
    const T = [+$('afTx').value, +$('afTy').value, +$('afTz').value];
    if (T.some(v => !isFinite(v))) { out('afReachOut', 'Nhập đủ X/Y/Z (m).'); return; }
    applyToFrame('AutoPose tay chạm điểm', (p, sc2) => {
      const r = X.reachToPoint(p, sc2, side, T, $('afReachForm').value, {});
      if (!r.ok) return r;
      $('afReachOut').textContent = 'Đích (' + T.join(', ') + ') m · đầu ngón giữa còn cách đích ' + r.gapMm + ' mm (' + r.verdict + ') · IK qua ' + r.ik.via + (r.ik.endErrMm != null ? ' · endErr ' + r.ik.endErrMm + ' mm' : '') + '. ' + r.note;
      return { ok: true, joints: jointsOfHand(sc2, side) };
    });
  };
  $('afPlaneGo').onclick = () => {
    const sc = needTarget('afReachOut'); if (!sc) return;
    const side = $('afReachSide').value;
    const P0 = [+$('afPx').value, +$('afPy').value, +$('afPz').value];
    const N = [+$('afNx').value, +$('afNy').value, +$('afNz').value];
    if (P0.some(v => !isFinite(v)) || N.some(v => !isFinite(v))) { out('afReachOut', 'Nhập đủ điểm + pháp tuyến.'); return; }
    applyToFrame('AutoPose tay chạm mặt phẳng', (p, sc2) => {
      const r = X.reachToPlane(p, sc2, side, P0, N, $('afReachForm').value, {});
      if (!r.ok) return r;
      $('afReachOut').textContent = 'Mặt phẳng qua (' + P0.join(', ') + ') · trước khi chạm, đầu ngón cách mặt ' + r.distToPlaneBeforeMm + ' mm · sau IK còn cách đích ' + r.gapMm + ' mm (' + r.verdict + '). ' + r.note;
      return { ok: true, joints: jointsOfHand(sc2, side) };
    });
  };
})();
