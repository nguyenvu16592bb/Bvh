"use strict";
/* 286_ui_rig_assistant.js — Đội 3: giao diện tab "RigAssist" cho CaRông.html
   (CASCADEUR AI STUDIO §6 — Auto Rigging Assistant).
   Mẫu theo 97_ui_accurig.js: IIFE chạy sau 12_ui.js, dùng A = window.BVHAPP,
   tạo tab + pane bằng JS, không sửa 00_shell.html. Mọi logic ở RIGASSIST (285);
   file này chỉ vẽ UI + gọi RIGASSIST + hiện số đo thật.
   Panel mount: RIGASSIST_PANEL_ID = 'p-rigassist', tab 'RigAssist'.
   CỬA DUYỆT BẮT BUỘC: nút "Áp dụng" bị DISABLED cho tới khi user tick duyệt
   TỪNG NHÓM thay đổi. Apply chỉ chạy trên bản sao (tên + '_rigassist_vN'),
   rig gốc nguyên vẹn; có nút Hoàn tác. Mọi đề xuất ghi rõ procedural —
   KHÔNG có model AI thật nào kết nối (NOT CONNECTED). */
(() => {
  const A = window.BVHAPP; if (!A || !A.RIGASSIST) return;
  const S = A.S, RA = A.RIGASSIST, $ = id => document.getElementById(id);
  if ($('p-rigassist')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc || (s => String(s).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c])));

  const btn = document.createElement('button');
  btn.dataset.t = 'rigassist'; btn.textContent = 'RigAssist';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-rigassist';
  pane.innerHTML = `
  <h3>Rig Assistant — AI Auto Rigging (§6, procedural)</h3>
  <div class="note">Trợ lý rig tự động: nhận dạng skeleton trên mesh + skeleton hiện có → đề xuất
  bone placement / naming / hierarchy / root / IK / FK / pole / control / deform / weight / limits / mirror → xem trước
  before/after → <b>bạn duyệt từng nhóm</b> → mới áp lên <b>bản sao</b> (rig gốc nguyên vẹn, có Undo).
  <b>Chưa có model AI nào kết nối (NOT CONNECTED)</b> — mọi đề xuất là đo lường thật + procedural, phần nào chưa đo được ghi rõ
  'chưa đo được', không bịa số. Dùng lại IK/FK v9 (70–93), control rig v6, RigClaude 730 luật làm nền kiểm tra.</div>
  <div class="row"><span class="mono" id="raTarget">Chưa có rig đích — mở GLB/FBX ở tab Nhập file, hoặc bấm Rig mẫu.</span></div>
  <div class="btns">
    <button class="btn sec" id="raSample">Rig mẫu (Mixamo)</button>
    <button class="btn big" id="raDetect">1 · Nhận dạng skeleton</button>
    <button class="btn sec" id="raQuality">Kiểm chất lượng rig</button>
    <button class="btn sec" id="raPropose">2 · Đề xuất rig</button>
    <button class="btn sec" id="raPreview">3 · Xem trước (before/after)</button>
  </div>
  <div class="row"><span class="mono" id="raStep">Chưa nhận dạng. Bấm "Nhận dạng skeleton" để đo rig hiện tại.</span></div>
  <div class="note" id="raErr" style="display:none;border-color:#7a2e2e;background:#2a1717"></div>
  <h3>Nhận dạng skeleton (15 bộ phận)</h3>
  <div id="raDetectOut"><div class="note">Chưa nhận dạng.</div></div>
  <h3>Chất lượng rig (đối chiếu RigClaude 730 luật)</h3>
  <div id="raQualityOut"><div class="note">Chưa kiểm.</div></div>
  <h3>Đề xuất rig — duyệt từng nhóm trước khi áp dụng</h3>
  <div id="raPlanOut"><div class="note">Chưa có plan. Bấm "Đề xuất rig" để AI đề xuất theo số đo thật.</div></div>
  <div class="btns">
    <button class="btn sec" id="raApproveAll">Duyệt tất cả nhóm</button>
    <button class="btn sec" id="raResetAppr">Huỷ duyệt</button>
    <button class="btn big" id="raApply" disabled>4 · Áp dụng lên bản sao (đang khoá — cần duyệt hết các nhóm)</button>
    <button class="btn sec" id="raUndo">↶ Hoàn tác (về rig gốc)</button>
  </div>
  <div class="row"><span class="mono" id="raApplyOut">Nút Áp dụng bị khoá cho tới khi bạn tick duyệt từng nhóm thay đổi.</span></div>
  <div id="raLog"></div>`;
  document.body.appendChild(pane);

  let plan = null, lastDetect = null, lastQuality = null;
  const target = () => S.target;
  function showErr(msg) { const e = $('raErr'); if (!msg) { e.style.display = 'none'; e.textContent = ''; return; } e.style.display = ''; e.textContent = msg; }
  function setStep(msg) { $('raStep').textContent = msg; }
  function refreshTarget() {
    const sc = target();
    $('raTarget').textContent = sc ? ('Rig đích: ' + (sc.name || '(chưa đặt tên)') + ' · ' + sc.joints.length + ' xương · ' + (sc.meshes ? sc.meshes.length : 0) + ' mesh') : 'Chưa có rig đích — mở GLB/FBX ở tab Nhập file, hoặc bấm Rig mẫu.';
  }
  function confBadge(c) { return c >= 70 ? '✓' : c > 0 ? '~' : '✗'; }
  function renderDetect(d) {
    lastDetect = d;
    if (!d.ok) { $('raDetectOut').innerHTML = '<div class="note">Nhận dạng lỗi: ' + esc((d.missing || []).join('; ')) + '</div>'; return; }
    const rows = d.parts.map(p => '<tr><td>' + esc(p.vi) + '</td><td>' + confBadge(p.confidence) + ' ' + p.confidence + '%</td><td>' + esc(p.status) + '</td><td>' + esc(p.bones.join(', ') || '—') + '</td><td>' + esc(p.note) + '</td></tr>').join('');
    $('raDetectOut').innerHTML = '<div class="note">' + esc(d.summary) + ' · via: ' + esc(d.via) + ' · AI: ' + esc(d.ai) + '</div>'
      + '<table><tr><th>Bộ phận</th><th>Confidence</th><th>Trạng thái</th><th>Xương</th><th>Bằng chứng / ghi chú</th></tr>' + rows + '</table>'
      + (d.notes.length ? '<div class="note">' + d.notes.map(esc).join('<br>') + '</div>' : '');
  }
  function renderQuality(q) {
    lastQuality = q;
    if (!q.ok) { $('raQualityOut').innerHTML = '<div class="note">Kiểm lỗi: ' + esc((q.missing || []).join('; ')) + '</div>'; return; }
    const rows = q.findings.map(f => '<tr><td>' + esc(f.severity) + '</td><td>' + esc(f.title) + '</td><td>' + esc(f.detail) + '</td><td>' + esc(f.rigclaude || 'chưa đối chiếu được') + '</td></tr>').join('');
    $('raQualityOut').innerHTML = '<div class="note">' + esc(q.summary) + '<br>' + esc(q.rigclaude) + '</div>'
      + '<table><tr><th>Mức</th><th>Phát hiện</th><th>Chi tiết (đo thật)</th><th>Luật RigClaude</th></tr>' + rows + '</table>';
  }
  function renderPlan() {
    if (!plan) { $('raPlanOut').innerHTML = '<div class="note">Chưa có plan. Bấm "Đề xuất rig".</div>'; syncApplyBtn(); return; }
    const html = plan.groups.map(g => {
      const approved = !!plan.approvals[g.id];
      const ch = g.changes.map(c => '<tr><td>' + esc(c.bone || '') + '</td><td>' + esc(c.kind) + '</td><td>' + esc(String(c.before)) + '</td><td>' + esc(String(c.after)) + '</td><td>' + esc(c.detail) + '</td><td>' + esc(c.applyMode) + '</td><td>' + esc(c.rigclaude || '—') + '</td></tr>').join('');
      return '<div class="row" style="align-items:flex-start"><label style="min-width:220px"><input type="checkbox" data-ra-group="' + esc(g.id) + '"' + (approved ? ' checked' : '') + (g.infoOnly ? ' disabled' : '') + '> <b>' + esc(g.label) + '</b>' + (g.infoOnly ? ' (chỉ báo cáo — không đổi rig)' : '') + '</label>'
        + '<span class="mono">' + g.changes.length + ' thay đổi' + (g.note ? ' · ' + esc(g.note) : '') + '</span></div>'
        + (ch ? '<table><tr><th>Xương</th><th>Loại</th><th>Trước</th><th>Sau</th><th>Lý do (đo thật)</th><th>Áp dụng</th><th>Luật</th></tr>' + ch + '</table>' : '');
    }).join('');
    $('raPlanOut').innerHTML = '<div class="note">Plan ' + esc(plan.id) + ' · ' + esc(plan.summary) + ' · Trạng thái: <b>' + esc(plan.status) + '</b> · via: ' + esc(plan.via) + ' · AI: ' + esc(plan.ai) + '</div>' + html
      + '<div class="note">Tick duyệt từng nhóm (checkbox) — nhóm nào chưa tick sẽ KHÔNG được áp dụng. Thay đổi "manual" cần làm tay, apply() chỉ liệt kê, không tự sửa.</div>';
    pane.querySelectorAll('[data-ra-group]').forEach(cb => {
      cb.onchange = () => {
        const gid = cb.dataset.raGroup;
        if (cb.checked) RA.approveGroup(plan, gid); else RA.rejectGroup(plan, gid);
        setStep('Đã ' + (cb.checked ? 'duyệt' : 'bỏ duyệt') + ' nhóm ' + gid + ' · trạng thái plan: ' + plan.status);
        syncApplyBtn();
      };
    });
    syncApplyBtn();
  }
  function syncApplyBtn() {
    const b = $('raApply');
    if (!plan) { b.disabled = true; b.textContent = '4 · Áp dụng lên bản sao (đang khoá — cần duyệt hết các nhóm)'; return; }
    const changeGroups = plan.groups.filter(g => !g.infoOnly);
    const missing = changeGroups.filter(g => !plan.approvals[g.id]);
    if (plan.status === 'applied') { b.disabled = true; b.textContent = 'Đã áp dụng (version ' + plan.appliedVersion + ') — tạo plan mới để sửa tiếp'; return; }
    if (!missing.length && changeGroups.length) { b.disabled = false; b.textContent = '4 · Áp dụng lên bản sao (' + changeGroups.length + ' nhóm đã duyệt)'; }
    else { b.disabled = true; b.textContent = '4 · Áp dụng lên bản sao (đang khoá — còn ' + missing.length + ' nhóm chưa duyệt: ' + missing.map(g => g.label).join(', ') + ')'; }
  }
  function logLine(msg) {
    const el = $('raLog');
    el.innerHTML = '<div class="note">' + esc(new Date().toLocaleTimeString()) + ' — ' + esc(msg) + '</div>' + el.innerHTML;
    if (A.log) A.log('RigAssist: ' + msg);
  }

  $('raSample').onclick = async () => {
    try { showErr(''); if (typeof A.setTarget === 'function') { await A.setTarget(SK.buildSkeleton('mixamo', 1.78, true)); refreshTarget(); setStep('Đã nạp rig mẫu Mixamo — bấm "Nhận dạng skeleton".'); } else setStep('Không có A.setTarget — nạp rig mẫu ở tab chính trước.'); }
    catch (e) { showErr('Nạp rig mẫu lỗi: ' + e.message); }
  };
  $('raDetect').onclick = () => {
    try { showErr(''); const sc = target(); if (!sc) return showErr('Chưa có rig đích.'); renderDetect(RA.detect(sc)); setStep('Nhận dạng xong: ' + (lastDetect ? lastDetect.summary : '')); refreshTarget(); }
    catch (e) { showErr('Nhận dạng lỗi: ' + e.message); }
  };
  $('raQuality').onclick = () => {
    try { showErr(''); const sc = target(); if (!sc) return showErr('Chưa có rig đích.'); renderQuality(RA.analyzeQuality(sc)); setStep('Kiểm chất lượng xong: ' + (lastQuality ? lastQuality.summary : '')); }
    catch (e) { showErr('Kiểm chất lượng lỗi: ' + e.message); }
  };
  $('raPropose').onclick = () => {
    try { showErr(''); const sc = target(); if (!sc) return showErr('Chưa có rig đích.');
      const r = RA.propose(sc, {});
      if (!r.ok) return showErr('Đề xuất lỗi: ' + (r.missing || []).join('; '));
      plan = r.plan; renderPlan(); setStep('Đã đề xuất: ' + plan.summary + ' — xem trước rồi tick duyệt từng nhóm.');
      logLine('Đề xuất plan ' + plan.id + ': ' + plan.summary);
    } catch (e) { showErr('Đề xuất lỗi: ' + e.message); }
  };
  $('raPreview').onclick = () => {
    try { showErr(''); const sc = target(); if (!sc || !plan) return showErr('Cần rig đích + plan (bấm "Đề xuất rig" trước).');
      const pv = RA.preview(plan, sc); if (!pv.ok) return showErr('Xem trước lỗi: ' + (pv.missing || []).join('; '));
      renderPlan(); setStep('Đã xem trước: ' + pv.summary); logLine('Xem trước plan ' + plan.id + ' (chưa đổi rig).');
    } catch (e) { showErr('Xem trước lỗi: ' + e.message); }
  };
  $('raApproveAll').onclick = () => { if (!plan) return showErr('Chưa có plan.'); RA.approveAll(plan); renderPlan(); setStep('Đã duyệt tất cả nhóm — nút Áp dụng đã mở.'); };
  $('raResetAppr').onclick = () => { if (!plan) return showErr('Chưa có plan.'); RA.resetApprovals(plan); renderPlan(); setStep('Đã huỷ toàn bộ duyệt — nút Áp dụng khoá lại.'); };
  $('raApply').onclick = async () => {
    try { showErr(''); const sc = target(); if (!sc || !plan) return showErr('Cần rig đích + plan.');
      const r = RA.apply(plan, sc, {});
      if (!r.ok) { $('raApplyOut').textContent = 'GATE CHẶN: ' + r.reason + ' (nhóm chưa duyệt: ' + (r.blocked || []).join(', ') + ')'; logLine('GATE CHẶN apply: ' + r.reason); return; }
      $('raApplyOut').textContent = 'Đã áp ' + r.applied.length + ' thay đổi lên bản sao "' + r.scene.name + '" · ' + r.manual.length + ' thay đổi cần làm tay · rig gốc "' + (sc.name || '') + '" nguyên vẹn. Quality: ' + r.qualityBefore + ' → ' + r.qualityAfter;
      setStep('Áp dụng xong: bản sao ' + r.scene.name + ' — rig gốc nguyên vẹn.');
      logLine('Áp dụng plan ' + plan.id + ' → ' + r.scene.name + ' (' + r.applied.length + ' thay đổi, ' + r.manual.length + ' làm tay).');
      if (typeof A.setTarget === 'function') { try { await A.setTarget(r.scene); refreshTarget(); } catch (e) { /* giữ target cũ */ } }
      renderPlan();
    } catch (e) { showErr('Áp dụng lỗi: ' + e.message); }
  };
  $('raUndo').onclick = () => {
    try { showErr(''); const r = RA.undo(); if (!r.ok) return showErr('Hoàn tác: ' + (r.missing || []).join('; '));
      $('raApplyOut').textContent = r.note; setStep('Hoàn tác xong — đã về rig gốc.');
      logLine(r.note);
      if (typeof A.setTarget === 'function' && r.restored) { A.setTarget(r.restored).then(refreshTarget).catch(() => {}); }
      plan = null; renderPlan();
    } catch (e) { showErr('Hoàn tác lỗi: ' + e.message); }
  };

  refreshTarget();
})();
