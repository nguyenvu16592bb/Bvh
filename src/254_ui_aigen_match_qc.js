"use strict";
/* ===================================================================================
   254_ui_aigen_match_qc.js — UI MOTION MATCHING & SEARCH (§16) + QC (§19)
   + BẢN ĐẶC TẢ TAB §21 (Đội 8).
   IIFE, tự mount #mqbox vào #p-match + #qcbox vào #p-qastudio (Đội 9 tách tab theo TAB_SPEC cuối file;
   fallback #p-pose nếu shell cũ chưa có 2 pane này). Nút tab Motion Match tự thêm theo mẫu 108_ui_mocap.js.
   KHÔNG sửa CaRong.html, KHÔNG sửa loader, KHÔNG sửa module đội khác.
   Logic ở 253_aigen_match_qc.js (window.BVHAPP.AIGENMATCHQC).

   Panel Motion Matching: ô tìm kiếm ngôn ngữ tự nhiên, filter category +
   character type, kết quả kèm điểm similarity + nút Preview/Compare.
   Panel QC: 7 điểm riêng (không điểm tổng hợp), danh sách lỗi theo
   severity, workflow Generate → Preview → Analyze → Test → Repair →
   Retest → Approve → Export; nút Approve/Export bị KHÓA THẬT bằng
   thuộc tính disabled khi còn CRITICAL chưa xử lý (không phải chữ).
   Mọi clip đều ghi rõ PROCEDURAL. Similarity = metric hình học, không
   claim AI embedding.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!($('p-match') || $('p-qastudio') || $('p-pose')) || !A.AIGENMATCHQC) return;
  // Đội 9: thêm nút tab Motion Match (pane #p-match tĩnh trong CaRong.html) — mẫu 108/136/158.
  (function addMatchTab() {
    const tabs = document.getElementById('tabs');
    if (!tabs || tabs.querySelector('button[data-t="match"]')) return;
    const btn = document.createElement('button');
    btn.setAttribute('data-t', 'match'); btn.textContent = 'Motion Match';
    const helpBtn = tabs.querySelector('button[data-t="help"]');
    tabs.insertBefore(btn, helpBtn || null);
  })();
  const Q = A.AIGENMATCHQC;
  const log = A.log, status = A.status;
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };

  const state = {
    lib: Q.createLibrary(),
    built: null,           // kết quả CLIPSET12.buildAll
    searchResults: [],
    sampleAnim: null,      // clip mẫu đang dùng để match
    qc: null,              // kết quả runQC hiện tại
    wf: null,              // workflow hiện tại
    qcClipId: null,
    approved: false,
  };

  /* ---------- dựng panel ---------- */
  const host = $('p-match') || $('p-pose');
  if (host.querySelector('#mqbox')) return;
  const catOpts = [''].concat(Q.CATEGORIES).map(c =>
    '<option value="' + c + '">' + (c === '' ? '— Mọi category —' : c) + '</option>').join('');
  const charOpts = Q.CHARACTER_TYPES.map(c =>
    '<option value="' + c + '">' + c + '</option>').join('');

  const box = document.createElement('div');
  box.id = 'mqbox';
  box.innerHTML =
    '<details class="sec" open><summary>Motion Matching &amp; Search — PROCEDURAL (§16)</summary><div>' +
    '<div class="note">Tìm clip bằng <b>ngôn ngữ tự nhiên</b> (từ khóa → intent, dùng lại parsePrompt 113), ' +
    'ảnh pose (landmark MediaPipe 33 điểm do Đội 3/videomocap cung cấp — nút "Dùng landmark" chỉ bật khi có landmark), ' +
    'clip mẫu, skeleton pose, category, character type. ' +
    '<b>Similarity = metric hình học</b> (khoảng cách góc khớp + quỹ đạo hông + thời lượng — công thức trong 253), ' +
    '<b>KHÔNG embedding, KHÔNG model AI</b>. Mọi clip trong thư viện đều là <b>PROCEDURAL</b> trừ khi ghi rõ nguồn mocap.</div>' +
    '<div class="row"><input type="text" id="mqQuery" placeholder="vd: kiếm chém, đi bộ, nhảy múa…" style="flex:1;background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:7px;color:var(--txt)">' +
    '<button class="btn" id="mqSearch">Tìm</button></div>' +
    '<div class="row"><label>Category</label><select id="mqCat">' + catOpts + '</select>' +
    '<label>Character</label><select id="mqChar">' + charOpts + '</select>' +
    '<label>Kind</label><select id="mqKind"><option value="">— Mọi kind —</option><option value="loop">Loop</option><option value="oneshot">One-shot</option><option value="pose">Pose</option></select></div>' +
    '<div class="row"><button class="btn sec" id="mqBuildLib">Nạp 12 clip võ hiệp vào thư viện</button>' +
    '<button class="btn sec" id="mqUseCurrent">Dùng clip đang mở làm mẫu</button>' +
    '<button class="btn sec" id="mqUseLandmark" disabled>Dùng landmark ảnh pose (chờ Đội 3)</button></div>' +
    '<div class="row"><b>Thư viện:</b> <span id="mqLibState">chưa nạp — bấm "Nạp 12 clip võ hiệp"</span></div>' +
    '<div id="mqResults" style="font-size:12px;color:var(--muted,#888)">Chưa tìm kiếm.</div>' +
    '</div></details>';
  const after = host.querySelector('#cs12box');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  const qbox = document.createElement('div');
  qbox.id = 'qcbox';
  qbox.innerHTML =
    '<details class="sec" open><summary>Quality Control — 7 điểm riêng, KHÔNG điểm tổng hợp (§19)</summary><div>' +
    '<div class="note">QC gọi <b>QA engine đã có trong trang (123–134)</b> + đo riêng trong 253; ' +
    '<b>RigClaude 730 luật là Python — không có cầu nối JS→Python</b>, bảng map QC↔RigClaude hiện là <b>BẢN TẠM (chờ Đội 2 chốt QC-MAP-AIGEN.md)</b>. ' +
    '7 điểm riêng: <b>Skeleton / Pose / Motion / Physics / Contact / Retarget / Export</b> — ' +
    'mỗi điểm 0–100 + lỗi CRITICAL liệt kê riêng. <b>Không có điểm AI tổng hợp che lỗi.</b> ' +
    'Workflow: Generate → Preview → Analyze → Test → Repair → Retest → Approve → Export. ' +
    'Nút Approve/Export <b>bị khóa thật</b> khi còn CRITICAL chưa xử lý.</div>' +
    '<div class="row"><label>Clip QC</label><select id="qcClip" style="flex:1"></select>' +
    '<button class="btn" id="qcRun">Chạy QC</button></div>' +
    '<div class="row" id="qcSteps" style="font-size:12px;flex-wrap:wrap"></div>' +
    '<div id="qcScores" style="font-size:12px">Chưa chạy QC.</div>' +
    '<div id="qcIssues" style="font-size:12px"></div>' +
    '<div class="row"><button class="btn ok" id="qcApprove" disabled>Approve</button>' +
    '<button class="btn ok" id="qcExport" disabled>Export (cần Approve trước)</button>' +
    '<button class="btn sec" id="qcRetest">Chạy lại QC (Retest)</button></div>' +
    '<div class="row"><span id="qcGate" style="font-size:12px;color:var(--muted,#888)">Export đang khóa — chưa có kết quả QC.</span></div>' +
    '</div></details>';
  // Đội 9: #qcbox về tab QA Studio (#p-qastudio); fallback: ngay sau #mqbox như cũ.
  const qcHost = $('p-qastudio') || host;
  if (qcHost === host) box.parentNode.insertBefore(qbox, box.nextSibling);
  else qcHost.appendChild(qbox);

  /* ---------- helpers ---------- */
  const esc = s => A.esc ? A.esc(s) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  function scoreColor(s) { return s == null ? 'var(--muted,#888)' : s >= 80 ? '#4caf50' : s >= 60 ? '#ff9800' : '#f44336'; }
  function refreshLibState() {
    $('mqLibState').textContent = state.lib.entries.length + ' entry (' +
      state.lib.entries.filter(e => e.kind !== 'pose').length + ' clip + ' +
      state.lib.entries.filter(e => e.kind === 'pose').length + ' pose) — PROCEDURAL';
    const sel = $('qcClip');
    const cur = sel.value;
    sel.innerHTML = state.lib.entries.filter(e => e.anim).map(e =>
      '<option value="' + esc(e.id) + '">' + esc(e.name) + ' (' + esc(e.id) + ')</option>').join('');
    if (cur) sel.value = cur;
    const lmBtn = $('mqUseLandmark');
    if (lmBtn) {
      const hasLm = !!(window.BVHAPP && window.BVHAPP.VIDEOMOCAP && window.BVHAPP.VIDEOMOCAP.lastLandmarks);
      lmBtn.disabled = !hasLm;
      lmBtn.textContent = hasLm ? 'Dùng landmark ảnh pose (33 điểm MediaPipe)' : 'Dùng landmark ảnh pose (chờ Đội 3)';
    }
  }
  function renderResults(res) {
    const host2 = $('mqResults');
    if (!res.ok) { host2.innerHTML = '<span style="color:#f44336">Tìm kiếm lỗi: ' + esc((res.missing || []).join('; ')) + '</span>'; return; }
    if (!res.results.length) { host2.innerHTML = 'Không tìm thấy clip nào — thử từ khác (vd: kiếm chém, đi bộ, chạy, nhảy, võ thuật).'; return; }
    host2.innerHTML = '<div style="margin:4px 0">Tìm thấy <b>' + res.results.length + '</b> clip' +
      (res.matchedBy && res.matchedBy.length ? ' — khớp bằng: ' + esc(res.matchedBy.join(' · ')) : '') + '</div>' +
      res.results.map(r =>
        '<div class="row" style="align-items:center">' +
        '<button class="btn sec" data-mqplay="' + esc(r.id) + '" style="min-width:150px;text-align:left">' + esc(r.name) + '</button>' +
        '<span style="min-width:64px;color:' + scoreColor(r.score) + '"><b>' + r.score + '</b>/100</span>' +
        '<span style="flex:1">' + esc(r.vi || '') + ' · ' + esc((r.categories || []).join('/')) + ' · ' + esc(r.kind) + ' · ' + r.durationS + 's · ' + esc(r.scoreKind) + '</span>' +
        '<button class="btn sec" data-mqcompare="' + esc(r.id) + '">So sánh</button></div>').join('');
    host2.querySelectorAll('[data-mqplay]').forEach(b => { b.onclick = () => playEntry(b.getAttribute('data-mqplay')); });
    host2.querySelectorAll('[data-mqcompare]').forEach(b => { b.onclick = () => compareWithCurrent(b.getAttribute('data-mqcompare')); });
  }
  function playEntry(id) {
    const sc = needSc(); if (!sc) return;
    const e = state.lib.entries.find(x => x.id === id);
    if (!e || !e.anim) { status('Entry ' + id + ' chưa có clip để phát (pose tĩnh 153 chỉ áp tư thế)'); return; }
    try {
      if (typeof A.setAnim === 'function') A.setAnim(e.anim); else S.anim = e.anim;
      S.frame = 0; S.playing = true;
      status('Đang phát: ' + e.name + ' (PROCEDURAL, similarity ' + (state.searchResults.find(r => r.id === id) || {}).score + '/100)');
    } catch (err) { status('Không phát được clip: ' + err.message); }
  }
  function compareWithCurrent(id) {
    const sc = needSc(); if (!sc) return;
    const cur = S.anim;
    if (!cur) { status('Chưa có clip đang mở để so sánh — phát 1 clip trước'); return; }
    const e = state.lib.entries.find(x => x.id === id);
    if (!e || !e.anim) { status('Entry ' + id + ' chưa có clip để so'); return; }
    const md = Q.motionDistance(sc, cur, e.anim, { samples: 16 });
    if (!md.ok) { status('So sánh lỗi: ' + (md.missing || []).join('; ')); return; }
    status('So sánh "' + cur.name + '" vs "' + e.name + '": d=' + md.distance + '° · score ' + md.score + '/100 · pose TB ' + md.poseMeanDeg + '° · hông TB ' + md.rootMeanMm + ' mm · chênh thời lượng ' + (md.timeDiff * 100).toFixed(0) + '% — metric hình học, không embedding.');
    log('MATCHQC compare: ' + cur.name + ' vs ' + e.name + ' d=' + md.distance + ' score=' + md.score);
  }
  function runSearch() {
    const sc = needSc(); if (!sc) return;
    if (!state.lib.entries.length) { status('Thư viện trống — bấm "Nạp 12 clip võ hiệp" trước'); return; }
    const res = Q.searchLibrary(sc, state.lib, $('mqQuery').value, {
      category: $('mqCat').value || null,
      characterType: $('mqChar').value || null,
      kind: $('mqKind').value || null,
      sampleAnim: state.sampleAnim || null, samples: 8,
    });
    state.searchResults = res.results || [];
    renderResults(res);
    if (res.ok) status('Tìm "' + $('mqQuery').value + '": ' + res.returned + ' kết quả — ' + (res.matchedBy || []).join(' · '));
  }

  /* ---------- QC render + gate KHÓA THẬT ---------- */
  function renderQC() {
    const qc = state.qc;
    const scoresEl = $('qcScores'), issuesEl = $('qcIssues'), gateEl = $('qcGate');
    const apBtn = $('qcApprove'), exBtn = $('qcExport');
    if (!qc) { scoresEl.textContent = 'Chưa chạy QC.'; issuesEl.innerHTML = ''; return; }
    scoresEl.innerHTML = '<div style="margin:4px 0">Clip <b>' + esc(qc.clip) + '</b> · ' + qc.frames + 'f @' + qc.fps + 'fps · cao ' + qc.heightM + ' m · PROCEDURAL · ' +
      qc.scoredCount + '/7 điểm có số' + (qc.skipped.length ? ' · SKIP: ' + esc(qc.skipped.join(' | ')) : '') + '</div>' +
      Q.QC_SCORES.map(s => {
        const sc2 = qc.scores[s];
        return '<div class="row" style="align-items:center"><span style="min-width:90px"><b>' + s + '</b></span>' +
          '<span style="min-width:70px;color:' + scoreColor(sc2.score) + '"><b>' + (sc2.score == null ? 'SKIP' : sc2.score + '/100') + '</b></span>' +
          '<span style="min-width:52px">' + sc2.status + '</span>' +
          '<span style="flex:1">' + esc((sc2.checks || []).filter(c => c.status !== 'PASS').map(c => c.name + ': ' + c.value).join(' | ') || (sc2.note || '')) + '</span></div>';
      }).join('');
    const crit = qc.issues.filter(i => i.severity === 'CRITICAL');
    const warn = qc.issues.filter(i => i.severity === 'WARN');
    issuesEl.innerHTML =
      (crit.length ? '<div style="color:#f44336;margin:4px 0"><b>CRITICAL (' + crit.length + '):</b><ul>' +
        crit.map(i => '<li>' + esc(i.message) + (i.rigclaudeRule ? ' [' + esc(i.rigclaudeRule) + ']' : '') + ' <button class="btn sec" data-qcresolve="' + esc(i.id) + '">Đã xử lý</button></li>').join('') + '</ul></div>' : '<div style="color:#4caf50">Không có lỗi CRITICAL.</div>') +
      (warn.length ? '<div style="color:#ff9800;margin:4px 0"><b>WARN (' + warn.length + '):</b><ul>' +
        warn.map(i => '<li>' + esc(i.message) + (i.rigclaudeRule ? ' [' + esc(i.rigclaudeRule) + ']' : '') + '</li>').join('') + '</ul></div>' : '') +
      '<div style="color:var(--muted,#888)">Bảng map QC↔RigClaude: ' + esc(Q.QC_MAP_STATUS) + '</div>';
    issuesEl.querySelectorAll('[data-qcresolve]').forEach(b => {
      b.onclick = () => {
        Q.resolveIssue(qc, b.getAttribute('data-qcresolve'));
        renderQC(); renderWorkflow();
        status('Đã đánh dấu xử lý 1 lỗi — chạy lại QC (Retest) để xác nhận số đo thật trước khi Approve.');
      };
    });
    // KHÓA THẬT: disabled = true/false theo gate, không phải chữ.
    const gate = Q.exportAllowed(qc);
    const ap = qc.criticalCount === 0 && qc.failedScores.length === 0;
    apBtn.disabled = !ap || qc.approved;
    apBtn.textContent = qc.approved ? 'Đã Approve ✓' : 'Approve';
    exBtn.disabled = !gate.allowed;
    exBtn.textContent = gate.allowed ? 'Export (đã Approve)' : 'Export (đang khóa)';
    gateEl.textContent = gate.allowed ? 'Export ĐÃ MỞ — đã Approve, 0 CRITICAL.' :
      'Export đang KHÓA: ' + (gate.reason || qc.blockReason || 'chưa Approve') + '.';
    gateEl.style.color = gate.allowed ? '#4caf50' : '#f44336';
  }
  function renderWorkflow() {
    const wf = state.wf;
    const el = $('qcSteps');
    if (!wf) { el.textContent = 'Workflow chưa bắt đầu — chạy QC để vào bước Test.'; return; }
    el.innerHTML = wf.steps.map(s =>
      '<span style="padding:2px 6px;border:1px solid var(--line);border-radius:6px;' +
      (s.status === 'current' ? 'background:var(--panel2);font-weight:bold' : s.status === 'done' ? 'color:#4caf50' : 'color:var(--muted,#888)') + '">' +
      s.name + '</span>').join(' → ');
  }
  function runQCFlow() {
    const sc = needSc(); if (!sc) return;
    const id = $('qcClip').value;
    const e = state.lib.entries.find(x => x.id === id);
    if (!e || !e.anim) { status('Chọn clip có anim để chạy QC (nạp thư viện trước)'); return; }
    const wf = Q.createWorkflow(e.name, e.planId || null);
    state.wf = wf;
    Q.workflowStep(wf, 'Preview', 'clip ' + e.name + ' đã nạp');
    Q.workflowStep(wf, 'Analyze', 'đo riêng + QA engine');
    const qc = Q.runQC(sc, e.anim, { loop: e.kind === 'loop' });
    wf.qc = qc;
    state.qc = qc;
    state.qcClipId = id;
    Q.workflowStep(wf, 'Test', 'QC xong: ' + qc.criticalCount + ' CRITICAL, ' + qc.warnCount + ' WARN');
    const tl = Q.runTestlabStep(wf, {});
    if (!tl.ok) log('MATCHQC testlab: ' + (tl.missing || []).join('; '));
    renderQC(); renderWorkflow();
    status('QC "' + e.name + '": ' + qc.scoredCount + '/7 điểm · ' + qc.criticalCount + ' CRITICAL · ' + qc.warnCount + ' WARN' +
      (qc.criticalCount ? ' — Approve/Export ĐANG KHÓA.' : qc.failedScores.length ? ' — còn điểm FAIL, cần sửa + Retest.' : ' — đủ điều kiện Approve.'));
  }

  /* ---------- wiring ---------- */
  $('mqSearch').onclick = runSearch;
  $('mqQuery').addEventListener('keydown', ev => { if (ev.key === 'Enter') runSearch(); });
  $('mqCat').onchange = runSearch;
  $('mqChar').onchange = runSearch;
  $('mqKind').onchange = runSearch;
  $('mqBuildLib').onclick = () => {
    const sc = needSc(); if (!sc) return;
    if (!A.CLIPSET12) { status('Thiếu CLIPSET12 (159) — chưa nạp được 12 clip'); return; }
    const t0 = Date.now();
    const built = A.CLIPSET12.buildAll(sc, {});
    if (built.built < 12) { status('Chỉ sinh được ' + built.built + '/12 clip: ' + (built.missing || []).join('; ')); return; }
    state.built = built;
    state.lib = Q.indexClipset12(sc, built);
    // Nạp thêm pose tĩnh 153 làm nền (nếu POSELIB có thư viện sẵn).
    if (A.POSELIB && A.POSELIB.currentLibrary) {
      try { Q.importPoseLib(state.lib, A.POSELIB.currentLibrary()); } catch (err) { log('MATCHQC importPoseLib: ' + err.message); }
    }
    refreshLibState();
    status('Đã nạp ' + state.lib.entries.length + ' entry vào thư viện trong ' + (Date.now() - t0) + ' ms (12 clip PROCEDURAL + pose 153 nếu có).');
  };
  $('mqUseCurrent').onclick = () => {
    const cur = S.anim;
    if (!cur) { status('Chưa có clip đang mở'); return; }
    state.sampleAnim = cur;
    status('Đã đặt clip "' + cur.name + '" làm mẫu — tìm kiếm sẽ xếp hạng bằng motion similarity hình học.');
    runSearch();
  };
  $('mqUseLandmark').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const vm = window.BVHAPP && window.BVHAPP.VIDEOMOCAP;
    const lm = vm && vm.lastLandmarks;
    if (!lm) { status('Chưa có landmark — chụp/nhập ảnh pose qua videomocap (Đội 3) trước'); return; }
    const res = Q.matchByLandmarks(sc, state.lib, lm, {});
    if (!res.ok) { status('Match landmark lỗi: ' + (res.missing || []).join('; ')); return; }
    state.searchResults = res.results || [];
    renderResults({ ok: true, matchedBy: ['landmark 33 điểm MediaPipe (Đội 3)'], results: res.results });
    status('Match bằng landmark: ' + res.results.length + ' ứng viên (RMS 8 góc khớp).');
  };
  $('qcRun').onclick = runQCFlow;
  $('qcRetest').onclick = () => { if (!state.qc) { status('Chưa có QC để chạy lại'); return; } runQCFlow(); };
  $('qcApprove').onclick = () => {
    if (!state.qc) return;
    const ap = Q.approveQC(state.qc, {});
    if (!ap.ok) { status('Approve BỊ KHÓA: ' + ap.reason); renderQC(); return; }
    if (state.wf) Q.workflowStep(state.wf, 'Approve', 'user approve');
    renderQC(); renderWorkflow();
    status('Đã Approve — Export đã mở.');
  };
  $('qcExport').onclick = () => {
    const sc = needSc(); if (!sc) return;
    if (!state.qc) { status('Chưa có kết quả QC'); return; }
    const gate = Q.exportAllowed(state.qc);
    if (!gate.allowed) { status('Export BỊ KHÓA: ' + gate.reason); renderQC(); return; }
    const e = state.lib.entries.find(x => x.id === state.qcClipId);
    if (!e || !e.anim) { status('Không tìm thấy clip để xuất'); return; }
    const r = Q.batchExport(sc, state.lib, [e.id], 'glb', {});
    if (!r.ok) { status('Xuất lỗi: ' + (r.missing || []).join('; ')); return; }
    if (state.wf) Q.workflowStep(state.wf, 'Export', 'GLB ' + r.bytes + ' B');
    renderWorkflow();
    status('Đã xuất GLB "' + e.name + '" (' + r.bytes + ' B, ' + r.clips + ' clip) — QC đã Approve, 0 CRITICAL.');
  };

  refreshLibState();
  renderWorkflow();
  log('MATCHQC UI: panel #mqbox -> #' + host.id + ', #qcbox -> #' + qcHost.id + ' (Đội 9 tách tab theo TAB_SPEC).');
})();

/* ===================================================================================
   BẢN ĐẶC TẢ TAB §21 — MAP 18 TAB SPEC ↔ TAB/PANE ĐÃ CÓ TRONG CaRong.html
   (Đội 8, 2026-12-06 — đọc thật CaRong.html:114–117 + code mount của từng UI.
   Đội tích hợp dùng bản này để nối; module này KHÔNG sửa CaRong.html.)

   --- TAB/PANE ĐÃ CÓ TRONG CaRong.html (17 nút tab, 17 pane tĩnh) ---
   data-t        | nhãn nút thật                    | id pane tĩnh
   --------------|----------------------------------|----------------
   src           | 1 · Nguồn                        | #p-src
   rig           | 2 · Rig đích                     | #p-rig
   solve         | 3 · Giải & lọc                   | #p-solve
   exp           | 4 · Xuất                         | #p-exp
   test          | 5 · Kiểm thử                     | #p-test
   bone          | 6 · Xương                        | #p-bone
   skin          | 7 · Da & weight                  | #p-skin
   pose          | 8 · IK / FK                      | #p-pose
   def           | 9 · Định nghĩa · Hình · Remap    | #p-def
   adv           | 10 · Nâng cao · Auto-Rig         | #p-adv
   help          | Hướng dẫn                        | #p-help
   carongio      | ★ Nhập / Xuất                    | #p-carongio
   accurig       | AccuRIG                          | #p-accurig
   cascadeur     | Cascadeur                        | #p-cascadeur
   physics       | Vật lý                           | #p-physics
   ai            | AI Assistant                     | #p-ai
   qastudio      | QA Studio                        | #p-qastudio
   Ngoài ra còn pane ĐỘNG do UI tự tạo (không có trong CaRong.html):
   #p-mocapx (tab "🎥 Mocap & Retarget", 108_ui_mocap.js), #p-videomocap
   (tab "🎬 Video Mocap Studio", 136_ui_videomocap.js), #p-animedit (tab
   "✂️ Sửa Animation", 158_ui_animedit_tools.js), #p-qarepair (130,
   gắn trong #p-carongio), #p-qatest (128), #p-exportx (110).
   LƯU Ý MÂU THUẪN ĐÃ BIẾT (AUDIT §21): 4 panel AI/AutoPose/Clipset12 chen
   chung pane #p-pose — #aigenbox (114), AI Assistant (116), #apbox (150),
   #cs12box (160) — và tab "AI Assistant" mở #p-ai nhưng panel thật nằm
   ở #p-pose. Nay thêm 2 panel của vòng này (#mqbox + #qcbox, file này)
   cũng tạm chen #p-pose. Đội tích hợp tách theo bảng dưới.

   --- MAP 18 TAB SPEC ---
   #  | Tab spec (18)       | Trạng thái | Tab/pane ĐÃ CÓ (tên thật + id thật) | CHƯA CÓ → đề xuất (đội tích hợp)
   ---|---------------------|------------|-------------------------------------|----------------------------------
   1  | Character           | MỘT PHẦN   | "2 · Rig đích" #p-rig (rig đích) + "6 · Xương" #p-bone — có rig đích nhưng không có tab Character riêng | Tab mới data-t="character", pane mới #p-character; module UI nối vào: UI chọn/đổi nhân vật (dùng lại 139/140 mocapio + 48 chibi khi có). Không gộp vào #p-rig nữa.
   2  | Rig                 | ĐÃ CÓ      | "2 · Rig đích" #p-rig + "6 · Xương" #p-bone (tạo xương, đo mesh, rebind) | — (giữ nguyên)
   3  | AI Generate         | MỘT PHẦN   | Panel #aigenbox (114_ui_aigen.js:68) chen trong #p-pose — KHÔNG có tab riêng | Tab mới data-t="aigen", pane mới #p-aigen; dời #aigenbox + #aiprovbox (114:134) từ #p-pose sang #p-aigen (sửa 2 dòng mount trong 114, không sửa logic 113).
   4  | Text to Motion      | MỘT PHẦN   | Nằm trong #aigenbox (114: ô prompt → AIGEN.generateFromPrompt) trong #p-pose | Section riêng trong #p-aigen (pane #p-aigen-text nếu tách nhỏ hơn); logic 113 parsePrompt + 241_aigen_plan.js (Đội 2, Motion Plan schema) — UI nối plan vào, không viết lại parser.
   5  | Image to Motion     | CHƯA       | Chỉ có hàm trạng thái 98 imageToPoseStatus() — không có UI upload ảnh | Tab/section mới trong #p-aigen, pane đề xuất #p-aigen-image; module 243_aigen_image.js + 244_ui_aigen_image.js (Đội 2) — upload ảnh → MOCAP.loadMP (06) → pose → clip.
   6  | Video to Motion     | MỘT PHẦN   | Tab động "🎬 Video Mocap Studio" pane #p-videomocap (136_ui_videomocap.js:21, tự tạo tab + pane) — đã có, thuộc videomocap 135/161+ | Giữ #p-videomocap; vòng aigen chỉ nối interface: take MediaPipe → retargetV2 (107) → thư viện 253 (matchByClip). KHÔNG viết lại.
   7  | Auto Pose           | MỘT PHẦN   | Panel #apbox (150_ui_autopose.js:100) chen trong #p-pose — KHÔNG có tab riêng | Tab mới data-t="autopose", pane mới #p-autopose; dời #apbox + UI fingers (152) sang #p-autopose.
   8  | Auto Keyframe       | CHƯA       | Logic unbake RDP ở 155_animedit2.js; UI 156 mount vào #tlPro (timeline, 104) — không phải tab, không có phát hiện keyframe tự động | Tab/section mới trong #p-animedit (xem #10) hoặc pane mới #p-autokey; module Đội 2/đội keyframe: phát hiện keyframe (cực trị vận tốc/gia tốc) — đừng nhầm với unbake RDP đã có.
   9  | Inbetweening        | MỘT PHẦN   | Logic tweenRange/autoInterpolate 157; UI 158 pane động #p-animedit (tab "✂️ Sửa Animation") | Nối vào tab "✂️ Sửa Animation" #p-animedit đã có (158 tự tạo tab) — thêm section Inbetweening trong panel đó, không tạo tab mới.
   10 | Motion Editing      | MỘT PHẦN   | Tab động "✂️ Sửa Animation" #p-animedit (158) + UI 156 (gắn #tlPro timeline) | Giữ #p-animedit làm tab Motion Editing chính; dời UI 156 từ #tlPro sang #p-animedit nếu đội tích hợp quyết (hiện 156 gắn timeline — ghi rõ, không tự dời trong vòng này).
   11 | Motion Matching     | MỘT PHẦN   | Panel #mqbox (file này, 254) tạm chen trong #p-pose — KHÔNG có tab riêng | Tab mới data-t="match", pane mới #p-match; dời #mqbox từ #p-pose sang #p-match (sửa 1 chỗ mount trong file này: host = $('p-match')). Logic 253 không đổi.
   12 | Combat Generator    | MỘT PHẦN   | Panel #cs12box (160_ui_clipset12.js) chen trong #p-pose (12 clip võ hiệp) | Tab mới data-t="combat", pane mới #p-combat; dời #cs12box sang #p-combat; combo sequencer 2–10 hit + game events (249/250, đội khác) nối vào cùng pane.
   13 | Physics             | ĐÃ CÓ      | Tab "Vật lý" #p-physics (có sẵn #physicsMount + #crPhysStats) — nhưng UI secondary 112 mount vào #p-pose, chưa vào #physicsMount | Đội tích hợp: dời panel secondary (112_ui_secondary.js:56) từ #p-pose sang #physicsMount trong #p-physics; AutoPhysics orchestrator (đội khác, số hiệu chờ chốt — audit đề xuất 253 nhưng 253 đã dùng cho module này) nối vào #p-physics.
   14 | Retarget            | MỘT PHẦN   | Tab động "🎥 Mocap & Retarget" pane #p-mocapx (108_ui_mocap.js:15–21, tự tạo tab + pane; §6 Retargeting trong pane) — đã có | Giữ #p-mocapx; thư viện 253 gọi MOCAPX.retargetV2 qua interface, không tạo tab mới.
   15 | Animation Repair    | MỘT PHẦN   | Pane động #p-qarepair (130_ui_qarepair.js:195, gắn trong #p-carongio) + logic 129 | Đội tích hợp quyết: giữ #p-qarepair trong #p-carongio hoặc tách tab riêng data-t="repair" pane #p-repair; QC 254 nối repair qua QA.applyRepair (123), không viết engine sửa mới.
   16 | Batch Generator     | CHƯA       | Chỉ có buildAll (159) + simulateAll (76) — không có UI hàng đợi batch | Tab/section mới, pane đề xuất #p-batch; module 251_aigen_batch.js + 252_ui_aigen_batch.js (đội khác) — hàng đợi + hủy + báo cáo tổng hợp; batch export dùng lại 253.batchExport().
   17 | QA Testing          | ĐÃ CÓ      | Tab "QA Studio" #p-qastudio (mount #qaDashMount, 134) + tab "5 · Kiểm thử" #p-test + pane động #p-qatest (128) | Panel #qcbox (file này, 254) tạm chen #p-pose → đội tích hợp dời sang #p-qastudio (sửa 1 chỗ mount trong file này: qbox append vào #p-qastudio thay vì sau #mqbox). Testlab 201+ nối vào #p-qastudio qua interface TESTLAB.runAll.
   18 | Export              | ĐÃ CÓ      | Tab "4 · Xuất" #p-exp (nút bBvh/bGlb/bFbx/bAll) + tab "★ Nhập / Xuất" #p-carongio + pane động #p-exportx (110_ui_export.js) | Giữ nguyên; nút Export trong #qcbox (254) chỉ gọi lại nút tab 4 (clickExport) khi gate mở — không tự viết export mới.

   --- QUY TẮC NỐI CHO ĐỘI TÍCH HỢP (không sửa trong module này) ---
   a. Chỉ sửa CaRong.html (thêm nút tab + <div class="pane" id="p-...">) và
      1–2 dòng mount trong từng UI (đổi host từ $('p-pose') sang pane mới).
      Không sửa logic 113/123/153/159/253.
   b. Thứ tự tab mới đề xuất (chen trước nút "Hướng dẫn", theo mẫu 108/136/
      158 tự chèn tab trước helpBtn): AI Generate → Text/Image (section
      trong #p-aigen) → Auto Pose → Motion Matching → Combat → Batch →
      Repair (nếu tách) — giữ 17 tab cũ nguyên thứ tự.
   c. Pane mới nào cũng phải có id duy nhất, class "pane", và nút tab có
      data-t trùng id pane bỏ tiền tố "p-" (quy ước switchTab của shell).
   d. #p-ai (tab "AI Assistant") hiện TRỐNG nội dung thật (panel 116 nằm
      ở #p-pose): đội tích hợp dời panel 116 sang #p-ai cùng đợt tách tab.
   e. Loader: thêm 253 + 254 vào NEW_MODULES sau 160_ui_clipset12.js
      (logic trước, UI sau) — xem HOOK_SPEC trong 253.
   =================================================================================== */
