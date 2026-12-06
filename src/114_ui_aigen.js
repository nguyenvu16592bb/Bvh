"use strict";
/* ===================================================================================
   114_ui_aigen.js — giao diện tab 8 · AI Animation Generator §11 / Part 10 (Đội 9)
   IIFE, append 2 khối vào #p-aigen lúc khởi tạo (FIX-BLOCKER: dời từ #p-pose sang
   #p-aigen theo TAB_SPEC §21 trong 254; KHÔNG sửa shell, KHÔNG sửa logic):
   - #aigenbox: Procedural Generator (ghi rõ "Procedural Generator — không phải AI"),
     chọn loại + prompt + frame/fps + physics/cleanup, nút tạo + xem trước.
   - #aiprovbox: trạng thái 6 AI Provider adapter (Part 10.4) — tất cả đều
     "Chưa kết nối / Chưa hỗ trợ" khi chưa có key; không có chỗ nhập key.
   Sửa clip cũ (physics/cleanup/foot-slide) qua clipEdit snapshot (hoàn tác,
   mẫu 91_ui_footlock.js). Clip mới sinh: xóa bằng nút xóa clip sẵn có của trang.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? để chạy
   được Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.AIGEN) return;
  const K = A.AIGEN, TS = () => S.target;
  const log = A.log, status = A.status;
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  function clipEdit(fn, label) {
    const sc = TS(); if (!sc || !S.anim) return status('Chưa có clip');
    try {
      const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('AIGEN: ' + label);
    } catch (e) { log('AIGEN lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  function addClipToApp(sc, anim) {
    if (!sc.anims) sc.anims = [];
    if (sc.anims.indexOf(anim) < 0) sc.anims.push(anim);
    if (!S.clips) S.clips = [];
    let entry = null;
    for (let i = 0; i < S.clips.length; i++) if (S.clips[i] === anim || S.clips[i].name === anim.name) entry = S.clips[i];
    if (!entry) { entry = anim; S.clips.push(entry); }
    if (A.renderClips) A.renderClips();
    if (A.setAnim) A.setAnim(entry); else S.anim = entry;
    if (A.enable) A.enable();
  }

  /* ---------- khối Generator ---------- */
  const types = K.listTypes();
  let optsHtml = '';
  for (const t of types) {
    optsHtml += '<option value="' + t.id + '"' + (t.status === 'chưa có' ? ' disabled' : '') + '>' + t.label + (t.status === 'chưa có' ? ' — CHƯA CÓ' : ' (' + t.frames + 'f' + (t.loop ? ', loop' : '') + ')') + '</option>';
  }
  const box = document.createElement('div');
  box.id = 'aigenbox';
  box.innerHTML =
    '<details class="sec" open><summary>AI Animation Generator — Procedural (Part 10)</summary><div>' +
    '<div class="note"><b>Procedural Generator (không phải AI).</b> Tạo clip từ bảng tư thế + nội suy keyframe + physics correction + cleanup, chạy local. ' +
    'Model AI thật (Motion Generation Model) hiện <b>chưa kết nối</b> — xem trạng thái ở khối AI Provider bên dưới. ' +
    'Idle = đứng thở. Clip sinh ra là in-place (không root motion tịnh tiến); hướng chạy = yaw hông.</div>' +
    '<div class="row"><label>Loại chuyển động</label><select id="agType" style="flex:1;min-width:160px">' + optsHtml + '</select></div>' +
    '<div class="row"><label>Prompt (VD: "sword attack, 30 frames")</label><input id="agPrompt" type="text" placeholder="idle / walk / run / jump / punch / kick / sword attack / martial arts / dance..." style="flex:1;min-width:160px"></div>' +
    '<div class="row"><label>Số frame</label><input id="agFrames" type="number" value="60" min="8" max="600" step="1" style="max-width:70px">' +
    '<label>FPS</label><input id="agFps" type="number" value="30" min="10" max="120" step="1" style="max-width:60px">' +
    '<label>Yaw hông (°)</label><input id="agYaw" type="number" value="0" min="-180" max="180" step="15" style="max-width:64px"></div>' +
    '<div class="row"><label><input type="checkbox" id="agPhysics" checked> Physics correction (COM + chống lún sàn)</label>' +
    '<label><input type="checkbox" id="agCleanup"> Cleanup (despike + làm mượt)</label></div>' +
    '<div class="btns"><button class="btn sec" id="agGen">Tạo animation (Procedural)</button>' +
    '<button class="btn sec" id="agGenPrompt">Tạo từ prompt</button></div>' +
    '<div class="note" id="agOut">Chưa tạo. 21/23 loại có bảng tư thế; Swimming và Climbing ghi rõ "CHƯA CÓ" — chọn sẽ báo, không tạo clip giả.</div>' +
    '<div class="btns"><button class="btn sec" id="agPhysClip">Physics correction (clip hiện tại)</button>' +
    '<button class="btn sec" id="agCleanClip">Cleanup (clip hiện tại)</button>' +
    '<button class="btn sec" id="agSlideClip">Khử trượt chân (clip hiện tại)</button></div>' +
    '<div class="note" id="agClipOut">Sửa clip hiện tại (có hoàn tác): physics correction dùng RIGIFY + FOOTLOCK; cleanup despike Hampel + làm mượt; khử trượt chân khóa chân trụ theo đoạn tiếp xúc.</div>' +
    '</div></details>';
  $('p-aigen').appendChild(box);

  function doGenerate(type, frames, fps, yaw) {
    const sc = needSc(); if (!sc) return;
    const r = K.generate(sc, type, { frames: frames, fps: fps, yawDeg: yaw, physics: $('agPhysics').checked, cleanup: $('agCleanup').checked });
    if (!r.ok) { $('agOut').textContent = 'Không tạo được: ' + (r.missing || []).join('; '); status('AIGEN: ' + (r.missing || []).join('; ')); log('AIGEN:', (r.missing || []).join('; ')); return; }
    addClipToApp(sc, r.anim);
    let txt = 'Đã tạo "' + r.name + '": ' + r.frames + ' frame @ ' + r.fps + ' fps · ' + r.keyframes + ' key · via=' + r.via + ' (procedural, không phải AI).';
    if (r.physics && r.physics.ok) txt += ' Physics: lún ' + r.physics.maxPenBeforeMm + ' → ' + r.physics.maxPenAfterMm + ' mm; sửa ' + r.physics.correctedFrames + '/' + r.frames + ' frame.';
    if (r.cleanup && r.cleanup.ok) txt += ' Cleanup: bỏ ' + r.cleanup.spikesRemoved + ' gai.';
    if (r.missingRoles && r.missingRoles.length) txt += ' Thiếu vai trò (giữ tư thế nghỉ): ' + r.missingRoles.join(', ') + '.';
    $('agOut').textContent = txt;
    status('Đã tạo clip "' + r.name + '" (Procedural)');
    log('AIGEN tạo clip:', r.name, r.frames + 'f', 'via=' + r.via);
  }
  $('agGen').onclick = () => doGenerate($('agType').value, +$('agFrames').value || 60, +$('agFps').value || 30, +$('agYaw').value || 0);
  $('agGenPrompt').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const text = $('agPrompt').value || '';
    const parsed = K.parsePrompt(text);
    if (!parsed.ok) { $('agOut').textContent = parsed.note; status('AIGEN: ' + parsed.note); return; }
    if (!K.TABLES[parsed.type] || !K.TABLES[parsed.type].keys) { $('agOut').textContent = parsed.note; status('AIGEN: loại "' + parsed.type + '" chưa có bảng tư thế'); return; }
    doGenerate(parsed.type, parsed.frames || +$('agFrames').value || 60, parsed.fps || 30, +$('agYaw').value || 0);
  };
  $('agType').onchange = () => {
    const t = K.TABLES[$('agType').value];
    if (t) $('agFrames').value = t.frames;
  };
  $('agPhysClip').onclick = () => {
    clipEdit((s2, anim) => {
      const r = K.physicsCorrect(s2, anim, {});
      $('agClipOut').textContent = r.ok ? r.note : 'Không sửa được: ' + (r.missing || []).join('; ');
    }, 'Physics correction (clip hiện tại)');
  };
  $('agCleanClip').onclick = () => {
    clipEdit((s2, anim) => {
      const r = K.cleanup(s2, anim, {});
      $('agClipOut').textContent = r.ok ? r.note : 'Không sửa được: ' + (r.missing || []).join('; ');
    }, 'Cleanup (clip hiện tại)');
  };
  $('agSlideClip').onclick = () => {
    clipEdit((s2, anim) => {
      const r = K.removeFootSlide(s2, anim, {});
      $('agClipOut').textContent = r.ok ? r.note : 'Không sửa được: ' + (r.missing || []).join('; ');
    }, 'Khử trượt chân (clip hiện tại)');
  };

  /* ---------- khối AI Provider (Part 10.4) ---------- */
  const provBox = document.createElement('div');
  provBox.id = 'aiprovbox';
  let provHtml = '';
  if (A.AI_PROVIDER) {
    const list = A.AI_PROVIDER.listAdapters();
    for (const a of list) {
      provHtml += '<div class="row"><b>' + a.label + '</b><span class="note">' + a.kind + '</span>' +
        '<span style="color:' + (a.status === 'connected' ? 'green' : 'orange') + '">' + a.statusVi + '</span></div>' +
        '<div class="note">' + a.detail + '</div>';
    }
  } else provHtml = '<div class="note">Chưa nạp module AI Provider (113_aigen.js).</div>';
  provBox.innerHTML =
    '<details class="sec"><summary>AI Provider — trạng thái adapter (Part 10.4)</summary><div>' +
    '<div class="note"><b>HIỆN KHÔNG CÓ key AI nào</b> (user đã quyết không tạo Meta Model API key; Claude API key vẫn đang chờ). ' +
    'Mọi adapter AI thật đều báo "Chưa kết nối / Chưa hỗ trợ" — không giả vờ gọi API, không có chỗ nhập key trong trang này.</div>' +
    provHtml +
    '<div class="note" id="aiprovOut">Fallback: mọi yêu cầu AI đều đi qua Procedural Generator local (ghi rõ procedural) cho tới khi adapter được kết nối bằng key thật qua connector flow.</div>' +
    '</div></details>';
  $('p-aigen').appendChild(provBox);
})();
