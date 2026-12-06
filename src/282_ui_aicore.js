"use strict";
/* ===================================================================================
   282_ui_aicore.js — UI AI Core / Copilot (Đội 2 — vòng MASTER)
   IIFE, append khối #aicorebox vào #aiMount trong pane #p-ai (KHÔNG sửa shell).
   Hiển thị ĐÚNG dữ liệu project thật do AICORE (281) đọc: xương, gốc, chiều dài,
   tỉ lệ, clips, FPS, lỗi đo được. Mọi chỗ chưa có dữ liệu ghi 'chưa có dữ liệu'.
   GHI RÕ trên UI: Copilot local (không phải AI — model NOT CONNECTED).
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-ai') || !A.AICORE) return;
  const K = A.AICORE;
  const log = A.log, status = A.status;
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function fmtCtx(ctx) {
    const p = ctx.project, c = ctx.current, pr = ctx.proportions;
    const L = [];
    L.push('Nhân vật: ' + p.characterName + ' · ' + p.boneCount + ' xương / ' + p.nodeCount + ' nút · ' + (p.meshCount != null ? p.meshCount + ' mesh' : 'mesh: chưa có dữ liệu'));
    L.push('Gốc (root bone): ' + (p.rootBone || 'chưa có dữ liệu') + ' · sâu nhất ' + p.maxDepth + ' tầng · xương mồ côi: ' + (ctx.bones.filter(b => !b.parent).length - (p.rootBone ? 1 : 0)) + ' · trùng tên: ' + (p.dupNames.length ? p.dupNames.join(', ') : 'không'));
    L.push('Chiều cao: ' + (p.heightM != null ? p.heightM + ' m' : 'chưa có dữ liệu') + ' · chiều dài xương đo được: ' + p.boneLengthsKnown + '/' + p.boneCount);
    L.push('Tỉ lệ cơ thể: chân ' + (pr.legMm != null ? pr.legMm + ' mm' : 'chưa có dữ liệu') + ' · tay ' + (pr.armMm != null ? pr.armMm + ' mm' : 'chưa có dữ liệu') + ' · thân ' + (pr.torsoMm != null ? pr.torsoMm + ' mm' : 'chưa có dữ liệu') + (pr.ratios.legOverHeight != null ? ' · chân/cao = ' + pr.ratios.legOverHeight : ''));
    L.push('IK/FK: ' + ctx.ikfk.detail);
    L.push('Clips (' + ctx.clips.length + '): ' + (ctx.clips.length ? ctx.clips.map(x => x.name + ' ' + (x.frames != null ? x.frames + 'f' : '?') + ' @' + (x.fps != null ? x.fps : '?') + 'fps').join(' · ') : 'chưa có dữ liệu'));
    L.push('Clip đang sửa: ' + c.name + (c.frames != null ? ' · ' + c.frames + 'f @' + c.fps + 'fps · ' + c.durationS + 's' : '') + (c.keyframes != null ? ' · ' + c.keyframes + ' keyframes' : ' · keyframes: chưa có dữ liệu'));
    L.push('Lỗi đo được trong scene: ' + (ctx.errors.length ? ctx.errors.length + ' — ' + ctx.errors.map(e => '[' + e.severity + '] ' + e.detail).join(' | ') : 'không đo được lỗi nào'));
    if (ctx.missing.length) L.push('Thiếu dữ liệu: ' + ctx.missing.join(' | '));
    L.push('Engine đã nạp: ' + Object.keys(ctx.engines).filter(k => ctx.engines[k]).join(', ') + (ctx.engines.director ? '' : ' · Director: chưa có (287/288 — Đội 4)'));
    return L.join('\n');
  }

  const box = document.createElement('div');
  box.id = 'aicorebox';
  const asst = K.listAssistants();
  let asstOpts = '';
  asst.forEach(a => { asstOpts += '<option value="' + esc(a.id) + '">' + esc(a.name) + ' — ' + esc(a.status) + '</option>'; });
  box.innerHTML =
    '<details class="sec" open><summary>AI Core / Copilot — đọc dữ liệu project thật (§2.1–2.2)</summary><div>' +
    '<div class="note"><b>Copilot local (không phải AI).</b> Model AI hiện <b>NOT CONNECTED</b> — Copilot chỉ đọc dữ liệu project thật + prompt interpreter + procedural synthesis. Mọi con số dưới đây lấy từ scene đang mở; chỗ nào chưa có dữ liệu sẽ ghi rõ, không bịa.</div>' +
    '<div class="row"><button class="btn" id="aicRead">Đọc context project</button>' +
    '<button class="btn sec" id="aicSuggest">Đề xuất sửa (từ lỗi đo thật)</button></div>' +
    '<div class="note" id="aicCtx" style="white-space:pre-wrap;max-height:240px;overflow:auto">Chưa đọc context. Bấm "Đọc context project" — cần mở rig/clip trước.</div>' +
    '<div class="row"><select id="aicAsst" style="flex:1;min-width:160px">' + asstOpts + '</select></div>' +
    '<div class="row"><input id="aicInput" type="text" placeholder="Hỏi Copilot... (VD: phân tích rig / lập kế hoạch idle / có lỗi gì?)" style="flex:1;min-width:160px">' +
    '<button class="btn" id="aicSend">Gửi</button></div>' +
    '<div class="row"><input id="aicGoal" type="text" placeholder="Mục tiêu animation: idle / walk / run / jump / attack / cân bằng / sửa lỗi" style="flex:1;min-width:160px">' +
    '<button class="btn sec" id="aicPlan">Lập kế hoạch</button></div>' +
    '<div class="note" id="aicOut" style="white-space:pre-wrap;max-height:260px;overflow:auto">Chưa có câu trả lời. Gõ "help" để xem lệnh làm được.</div>' +
    '</div></details>';
  const mount = $('aiMount') || $('p-ai');
  mount.appendChild(box);

  let lastCtx = null;
  function curCtx() { const sc = needSc(); if (!sc) return null; lastCtx = K.readProjectContext(sc, S.anim, { frame: S.frame }); return lastCtx; }
  $('aicRead').onclick = () => {
    const ctx = curCtx(); if (!ctx) { $('aicCtx').textContent = 'Chưa có rig — import nhân vật trước.'; return; }
    $('aicCtx').textContent = fmtCtx(ctx);
    status('Copilot đã đọc context: ' + ctx.project.boneCount + ' xương · ' + ctx.clips.length + ' clip · ' + ctx.errors.length + ' lỗi đo được');
    if (log) log('AICORE readContext: ' + ctx.project.boneCount + ' bones, root=' + (ctx.project.rootBone || '?') + ', clips=' + ctx.clips.length);
  };
  $('aicSuggest').onclick = () => {
    const ctx = curCtx(); if (!ctx) { $('aicOut').textContent = 'Chưa có rig — import nhân vật trước.'; return; }
    const s = K.suggestFixes(ctx);
    $('aicOut').textContent = s.suggestions.length
      ? 'Đề xuất sửa (' + s.suggestions.length + ', từ số đo thật):\n' + s.suggestions.map((x, i) => (i + 1) + '. [' + x.severity + '] ' + x.issue + '\n   → ' + x.fix + (x.engine ? ' [' + x.engine + ']' : '')).join('\n')
      : s.note;
  };
  function runChat() {
    const sc = needSc(); if (!sc) { $('aicOut').textContent = 'Chưa có rig — import nhân vật trước.'; return; }
    const text = $('aicInput').value || '';
    const asstId = $('aicAsst').value;
    if (asstId === 'director') {
      const r = K.chat('director ' + text, sc, S.anim, { frame: S.frame });
      $('aicOut').textContent = r.answer; return;
    }
    const r = K.chat(text, sc, S.anim, { frame: S.frame });
    $('aicOut').textContent = r.answer + '\n— via: ' + r.via + ' · model: ' + r.model;
  }
  $('aicSend').onclick = runChat;
  $('aicInput').addEventListener('keydown', e => { if (e.key === 'Enter') runChat(); });
  $('aicPlan').onclick = () => {
    const ctx = curCtx(); if (!ctx) { $('aicOut').textContent = 'Chưa có rig — import nhân vật trước.'; return; }
    const goal = $('aicGoal').value || '';
    const plan = K.planAnimation(ctx, goal);
    if (!plan.ok) { $('aicOut').textContent = plan.error; return; }
    $('aicOut').textContent = 'Kế hoạch: ' + plan.goal + ' (dựa trên ' + plan.contextUsed.bones + ' xương, gốc ' + (plan.contextUsed.rootBone || 'chưa có dữ liệu') +
      ', clip ' + plan.contextUsed.currentClip + ' ' + (plan.contextUsed.frames || '') + 'f @' + plan.contextUsed.fps + 'fps):\n' +
      plan.steps.map(s => s.n + '. ' + s.action + ' [' + s.engine + ']').join('\n') +
      (plan.warnings.length ? '\nLưu ý: ' + plan.warnings.join(' | ') : '');
  };
  if (log) log('AICORE UI mounted (#aicorebox trong #p-ai)');
})();
