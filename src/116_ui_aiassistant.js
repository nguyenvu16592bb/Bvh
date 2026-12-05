"use strict";
/* ===================================================================================
   116_ui_aiassistant.js — giao diện tab 8 · AI Assistant §16 (Đội 9)
   IIFE, append khối #asstbox vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   GHI RÕ trên UI: trợ lý local (không phải AI — Text LLM chưa kết nối).
   Lệnh sửa clip đi qua clipEdit snapshot (hoàn tác, mẫu 91_ui_footlock.js);
   chế độ "Chỉ đo thử" gọi execute với apply=false (module tự snapshot/restore).
   Lệnh tạo clip mới: onNewClip đưa clip vào S.clips + setAnim (mẫu 114).
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? để chạy
   được Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.AI_ASSISTANT) return;
  const K = A.AI_ASSISTANT, TS = () => S.target;
  const log = A.log, status = A.status;
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  function addClipToApp(sc, anim) {
    if (!sc.anims) sc.anims = [];
    if (sc.anims.indexOf(anim) < 0) sc.anims.push(anim);
    if (!S.clips) S.clips = [];
    let found = false;
    for (let i = 0; i < S.clips.length; i++) if (S.clips[i] === anim || S.clips[i].name === anim.name) found = true;
    if (!found) S.clips.push(anim);
    if (A.renderClips) A.renderClips();
    if (A.setAnim) A.setAnim(anim); else S.anim = anim;
    if (A.enable) A.enable();
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /* ---------- dựng khối ---------- */
  const box = document.createElement('div');
  box.id = 'asstbox';
  let quickHtml = '';
  const SAMPLES = [
    'Analyze my character rig', "Fix the character's balance", 'Make this jump more realistic',
    'Remove foot sliding', 'Improve the sword attack', 'Make the landing feel heavier',
    'Generate a 30-frame idle animation', 'Create a 4-direction running animation',
    'Retarget this animation to another character', 'Optimize the skeleton for game animation',
  ];
  for (const s of SAMPLES) quickHtml += '<button class="btn sec" data-cmd="' + esc(s) + '">' + esc(s) + '</button>';
  box.innerHTML =
    '<details class="sec" open><summary>AI Assistant — trợ lý local (không phải AI)</summary><div>' +
    '<div class="note"><b>Trợ lý local (không phải AI).</b> Nhận lệnh text, thực thi bằng thuật toán local thật (rig check, balance, physics, foot-lock, procedural generator). ' +
    'Text LLM hiện <b>chưa kết nối</b> nên tôi chỉ hiểu lệnh theo từ khóa — lệnh nào chưa làm được thật, tôi sẽ nói rõ "chưa làm được".</div>' +
    '<div class="row"><input id="asstInput" type="text" placeholder="Nhập lệnh... (VD: Remove foot sliding)" style="flex:1;min-width:160px">' +
    '<button class="btn sec" id="asstSend">Gửi</button></div>' +
    '<div class="row"><label><input type="checkbox" id="asstDry"> Chỉ đo thử (không ghi vào clip)</label></div>' +
    '<div class="btns">' + quickHtml + '</div>' +
    '<div class="note" id="asstOut" style="white-space:pre-wrap;max-height:220px;overflow:auto">Chưa có lệnh. Bấm 1 lệnh mẫu ở trên hoặc nhập lệnh rồi bấm Gửi.</div>' +
    '</div></details>';
  $('p-pose').appendChild(box);

  function runCommand(text) {
    const sc = needSc(); if (!sc) { $('asstOut').textContent = 'Chưa có rig — import nhân vật trước.'; return; }
    const dry = $('asstDry').checked;
    const doExec = () => {
      const dstSc = (S.animSrc && S.animSrc !== sc) ? S.animSrc : null;
      const r = K.execute(sc, S.anim, text, { apply: !dry, dstSc: dstSc,
        onNewClip: (anim) => { addClipToApp(sc, anim); } });
      $('asstOut').textContent = '› ' + text + '\n' + r.answer;
      status(r.ok ? 'Assistant: xong — ' + r.intent : 'Assistant: ' + (r.answer || '').split('\n')[0]);
      log('ASSISTANT [' + r.intent + ']:', (r.answer || '').split('\n')[0]);
    };
    if (dry) { doExec(); return; }
    // Ghi thật vào clip cũ → chụp snapshot hoàn tác trước (trừ lệnh chỉ đọc/tạo mới:
    // execute tự quyết; snapshot ở đây chụp clip hiện tại nếu có — lệnh tạo clip
    // mới không sửa clip cũ nên snapshot thừa nhưng vô hại).
    try {
      if (S.anim) {
        const snap = POSE.snapshot(S.anim, sc.joints);
        doExec();
        A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      } else doExec();
    } catch (e) { log('ASSISTANT lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  $('asstSend').onclick = () => { const t = $('asstInput').value || ''; if (!t.trim()) return status('Nhập lệnh trước'); runCommand(t); };
  $('asstInput').onkeydown = e => { if (e.key === 'Enter') $('asstSend').onclick(); };
  const btns = box.querySelectorAll('[data-cmd]');
  for (let i = 0; i < btns.length; i++) {
    btns[i].onclick = () => { $('asstInput').value = btns[i].getAttribute('data-cmd'); runCommand(btns[i].getAttribute('data-cmd')); };
  }
})();
