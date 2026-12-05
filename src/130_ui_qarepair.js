"use strict";
/* ===================================================================================
   130_ui_qarepair.js — giao diện Auto Repair (Phase 14) + Retest (Phase 15)
   Đội 15 · CASCADEUR AI PRO STUDIO (CaRong.html).
   Tạo tab + pane bằng JS, không sửa shell (mẫu 120_ui_analyzer.js).
   Mọi nút gọi QAREPAIR (129_qarepair.js) trên clip đang mở (S.target/S.anim).
   LUỒNG BẮT BUỘC (spec §3): Phát hiện lỗi → Đề xuất → DUYỆT → Tạo bản sửa
   (bản sao, gốc nguyên vẹn) → Chạy lại test + So sánh → chỉ khi verdict
   keep/neutral mới hiện nút "Giữ bản sửa" → commitRepair qua CORE.commands
   (clipCommand, undo được). Không có nút nào ghi đè gốc lặng lẽ.
   Nút min-height 40px để bấm được bằng chạm; mobile 390px không tràn ngang.
   Chrome cũ: không dùng ?. / ?? / Array.at.
   TÍCH HỢP (Đội 16): nạp src/129_qarepair.js rồi src/130_ui_qarepair.js
   (sau 122_ui_perf.js); tab data-t="qarepair", pane id="p-qarepair".
   API: window.BVHAPP.QAREPAIR_UI = { mount, mountQARepairPanel, runDetection,
   applyApproved, runRetest } — mountQARepairPanel(el) gắn panel #qarepairbox
   vào element bất kỳ (cho Đội 16 dùng trong workspace QA).
   =================================================================================== */
(function () {
  var A = window.BVHAPP;
  if (!A || !A.QAREPAIR) return;
  var S = A.S, K = A.QAREPAIR, $ = function (id) { return document.getElementById(id); };
  var TS = function () { return S.target; };
  var esc = function (s) { return A.esc ? A.esc(String(s)) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
  var log = A.log, status = A.status;
  var frameK = function () { return A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame || 0, S.anim.n - 1)) : 0); };
  var lastDetection = null, lastRepaired = null, lastRetest = null, lastPipeline = null;

  function coreCommands() {
    if (A.CORE_APP && A.CORE_APP.commands) return A.CORE_APP.commands;
    return null;
  }
  function needClip() {
    var sc = TS();
    if (!sc || !S.anim) { status('Chưa có clip — nhập GLB/FBX/BVH có animation trước'); return null; }
    return { sc: sc, anim: S.anim };
  }
  function out(html) { var el = $('qaOut'); if (el) el.innerHTML = html; }
  function note(html) { var el = $('qaNote'); if (el) el.innerHTML = html; }

  function renderDetection(det) {
    if (!det || !det.ok) { out('<div class="note">Phát hiện lỗi thất bại: ' + esc((det && det.missing || []).join('; ')) + '</div>'); return; }
    var h = '<div class="note">Clip <b>' + esc(det.clip) + '</b> · ' + det.frames + ' frame @ ' + det.fps + ' fps · chiều cao ' + det.heightM + ' m · <b>' + det.fail + ' FAIL / ' + det.warn + ' WARN / ' + det.info + ' INFO</b></div>';
    h += '<table class="qa-tbl"><tr><th>Lỗi</th><th>Mức</th><th>Giá trị</th><th>Frame</th><th>Đề xuất sửa</th></tr>';
    for (var i = 0; i < det.errors.length; i++) {
      var e = det.errors[i];
      var fr = e.frames && e.frames.length ? (e.frames.length > 8 ? e.frames.slice(0, 8).join(',') + '…(' + e.frames.length + ')' : e.frames.join(',')) : '—';
      h += '<tr><td><b>' + esc(e.type) + '</b><br><span style="color:var(--mut)">' + esc(e.detail) + '</span></td>' +
        '<td class="' + (e.severity === 'FAIL' ? 'qa-err' : e.severity === 'WARN' ? 'qa-warn' : 'qa-info') + '">' + e.severity + '</td>' +
        '<td>' + (e.value == null ? '—' : e.value + ' ' + (e.unit || '')) + '</td><td>' + fr + '</td>' +
        '<td>' + esc(e.repairKind) + '</td></tr>';
    }
    out(h + '</table>');
  }
  function renderProposals(list) {
    var h = '<h3>2 · Đề xuất sửa — chờ bạn duyệt</h3>';
    if (!list || !list.length) { h += '<div class="note">Không có đề xuất nào (clip không có lỗi FAIL/WARN, hoặc chỉ có lỗi INFO).</div>'; }
    else {
      h += '<table class="qa-tbl"><tr><th></th><th>Loại sửa</th><th>Thuật toán (dùng lại)</th><th>Trạng thái</th></tr>';
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        h += '<tr><td>' + (p.supported ? '<input type="checkbox" class="qa-appr" data-id="' + p.id + '"' + (p.approved ? ' checked' : '') + '>' : '—') + '</td>' +
          '<td><b>' + esc(p.kindLabel) + '</b><br><span style="color:var(--mut)">' + esc(p.errorType) + ' · ' + p.severity + ' · trước: ' + (p.before.value == null ? '—' : p.before.value + ' ' + (p.before.unit || '')) + '</span></td>' +
          '<td>' + esc(p.algorithm) + '<br><span style="color:var(--mut)">' + esc(p.via) + '</span></td>' +
          '<td class="' + (p.status === 'approved' ? 'qa-ok' : p.status === 'unsupported' ? 'qa-warn' : '') + '">' + esc(p.status) + '</td></tr>';
      }
      h += '</table><div class="note">Tick chọn đề xuất rồi bấm "Duyệt đã chọn". Loại ghi <b>unsupported</b> (Repair Skeleton / Repair Skin Deformation) là CHƯA CÓ — không duyệt, không áp được.</div>';
    }
    var el = $('qaProps'); if (el) el.innerHTML = h;
  }
  function renderRetest(rt) {
    if (!rt || !rt.ok) { note('Chạy lại test thất bại.'); return; }
    var c = rt.comparison;
    var h = '<h3>4 · So sánh trước / sau (Retest — Phase 15)</h3>' +
      '<div class="note">Test trước: <b>' + rt.before.pass + ' PASS / ' + rt.before.fail + ' FAIL / ' + rt.before.warn + ' WARN</b> (' + rt.before.total + ' hàng, engine ' + esc(rt.before.engine) + ')<br>' +
      'Test sau: <b>' + rt.after.pass + ' PASS / ' + rt.after.fail + ' FAIL / ' + rt.after.warn + ' WARN</b><br>' +
      'Chênh: PASS ' + (c.deltaPass >= 0 ? '+' : '') + c.deltaPass + ' · FAIL ' + (c.deltaFail >= 0 ? '+' : '') + c.deltaFail + ' · verdict: <b>' + c.verdict + '</b><br>' +
      esc(c.recommendation) + '</div>';
    if (c.improvedRows.length) h += '<div class="note">Cải thiện: ' + esc(c.improvedRows.join(' · ')) + '</div>';
    if (c.regressedRows.length) h += '<div class="note qa-err">Tụt hạng: ' + esc(c.regressedRows.join(' · ')) + '</div>';
    var keepBtn = $('qaKeep');
    if (keepBtn) keepBtn.style.display = (c.verdict === 'keep' || c.verdict === 'neutral') ? '' : 'none';
    note(h);
  }

  function runDetection() {
    var c = needClip(); if (!c) return;
    lastPipeline = K.runPipeline(c.sc, c.anim, { jitterMethod: ($('qaJitterMethod') || {}).value || 'savgol' });
    if (!lastPipeline.ok) { out('<div class="note">Pipeline lỗi: ' + esc((lastPipeline.missing || []).join('; ')) + '</div>'); return; }
    lastDetection = lastPipeline.detection;
    renderDetection(lastDetection);
    renderProposals(lastPipeline.proposals);
    lastRepaired = null; lastRetest = null;
    var keepBtn = $('qaKeep'); if (keepBtn) keepBtn.style.display = 'none';
    status('QA Repair: phát hiện ' + lastDetection.fail + ' FAIL / ' + lastDetection.warn + ' WARN — chờ bạn duyệt đề xuất');
    log('QA Repair detect: ' + lastDetection.errors.length + ' lỗi trên clip "' + c.anim.name + '"');
  }
  function approveSelected() {
    var boxes = document.querySelectorAll('.qa-appr');
    var n = 0;
    for (var i = 0; i < boxes.length; i++) {
      if (!boxes[i].checked) continue;
      var r = K.approveProposal(boxes[i].getAttribute('data-id'));
      if (r.ok) n++;
    }
    if (lastPipeline) renderProposals(lastPipeline.proposals);
    status(n ? ('Đã duyệt ' + n + ' đề xuất — bấm "Tạo bản sửa (bản sao)" để sửa') : 'Chưa tick đề xuất nào để duyệt');
  }
  function applyApproved() {
    var c = needClip(); if (!c) return;
    var r = K.applyApproved(c.sc, c.anim, { jitterMethod: ($('qaJitterMethod') || {}).value || 'savgol' });
    if (!r.ok) { note('<div class="note qa-err">' + esc(r.error || 'không áp được') + '</div>'); return; }
    lastRepaired = r.repaired;
    lastRetest = r.retest;
    var h = '<div class="note">Đã sửa <b>' + r.applied.length + ' / ' + (r.applied.length + r.skipped.length) + '</b> đề xuất trên <b>BẢN SAO</b> "' + esc(r.repaired.name) + '" — clip gốc "' + esc(c.anim.name) + '" chưa đụng tới.<br>';
    for (var i = 0; i < r.applied.length; i++) h += '· ' + esc(r.applied[i].kind) + ': ' + esc(JSON.stringify(r.applied[i].report).slice(0, 220)) + '<br>';
    for (var j = 0; j < r.skipped.length; j++) h += '· <span class="qa-warn">bỏ qua ' + esc(r.skipped[j].kind) + ': ' + esc(r.skipped[j].error) + '</span><br>';
    note(h + '</div>');
    renderRetest(r.retest);
    status('QA Repair: bản sao đã sửa xong — xem so sánh trước/sau rồi quyết giữ hay bỏ');
  }
  function keepRepaired() {
    var c = needClip(); if (!c || !lastRepaired) { status('Chưa có bản sửa để giữ'); return; }
    if (!lastRetest || !lastRetest.comparison || (lastRetest.comparison.verdict !== 'keep' && lastRetest.comparison.verdict !== 'neutral')) {
      status('Retest chưa đạt keep/neutral — không giữ bản sửa'); return;
    }
    var r = K.commitRepair(c.anim, lastRepaired, { commands: coreCommands(), label: 'QA Repair: ' + lastRepaired.name });
    if (r.ok) {
      note('<div class="note qa-ok">Đã giữ bản sửa vào clip gốc (qua ' + esc(r.via || '') + ', undo được — bấm "Hoàn tác" để trả lại gốc).</div>');
      status('QA Repair: đã giữ bản sửa — hoàn tác được');
      log('QA Repair commit: "' + lastRepaired.name + '" via ' + (r.via || '?'));
    } else status('Giữ bản sửa lỗi: ' + (r.error || '?'));
  }
  function undoRepair() {
    var r = K.undoLast(coreCommands());
    status(r.ok ? ('Đã hoàn tác: ' + (r.label || '')) : ('Hoàn tác lỗi: ' + (r.error || '?')));
    if (r.ok) note('<div class="note">Đã hoàn tác — clip về trạng thái trước lần sửa gần nhất.</div>');
  }
  function runSelfCheck() {
    var c = needClip();
    var r = c ? K.selfCheck(c.sc, { anim: c.anim }) : K.selfCheck(null, {});
    var h = '<div class="note">Tự kiểm QAREPAIR: <b>' + r.pass + ' PASS / ' + r.fail + ' FAIL / ' + r.info + ' INFO</b></div><table class="qa-tbl">';
    for (var i = 0; i < r.checks.length; i++) h += '<tr><td class="' + (r.checks[i].st === 'PASS' ? 'qa-ok' : r.checks[i].st === 'FAIL' ? 'qa-err' : 'qa-info') + '">' + r.checks[i].st + '</td><td>' + esc(r.checks[i].name) + '<br><span style="color:var(--mut)">' + esc(r.checks[i].value) + (r.checks[i].detail ? ' · ' + esc(r.checks[i].detail) : '') + '</span></td></tr>';
    out(h + '</table>');
    status('QA Repair tự kiểm: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
  }

  function mountQARepairPanel(host) {
    if (!host || host.querySelector('#qarepairbox')) return { ok: false, error: 'đã gắn panel QA Repair hoặc host không hợp lệ' };
    var box = document.createElement('div');
    box.id = 'qarepairbox';
    box.innerHTML =
      '<details class="sec" open><summary>QA Auto Repair + Retest — Phase 14/15 (SPEC-QA-REPAIR §3)</summary><div>' +
      '<div class="note"><b>Không ghi đè animation gốc:</b> mọi sửa chạy trên bản sao, phải DUYỆT trước khi áp, giữ bản sửa chỉ qua CommandManager (undo được). Test trước/sau chạy bằng engine JS tại chỗ (SOLVE.quality + detector QA); engine Python RigClaude 730 luật cắm qua <span class="mono">registerTestEngine()</span> khi Đội 14 / cầu Pyodide sẵn sàng — xem QA-REPAIR-REPORT.md.</div>' +
      '<h3>1 · Phát hiện lỗi + đề xuất</h3>' +
      '<div class="row"><label>Lọc jitter</label><select id="qaJitterMethod"><option value="savgol" selected>Savitzky–Golay w5</option><option value="kalman">Kalman</option><option value="gaussian">Gaussian-slerp</option></select>' +
      '<button class="btn qa-btn" id="qaDetect">🔍 Phát hiện lỗi + đề xuất</button></div>' +
      '<div id="qaOut"><div class="note">Chưa chạy — bấm "Phát hiện lỗi + đề xuất" trên clip đang mở.</div></div>' +
      '<div id="qaProps"></div>' +
      '<h3>3 · Duyệt + sửa (bản sao)</h3>' +
      '<div class="btns"><button class="btn qa-btn" id="qaApprove">✓ Duyệt đã chọn</button>' +
      '<button class="btn qa-btn" id="qaApply">🛠 Tạo bản sửa (bản sao)</button>' +
      '<button class="btn qa-btn" id="qaKeep" style="display:none">⬇ Giữ bản sửa (ghi vào clip, undo được)</button>' +
      '<button class="btn sec qa-btn" id="qaUndo">⟲ Hoàn tác</button></div>' +
      '<div class="note" id="qaNote">Chưa có bản sửa. Nút "Giữ bản sửa" chỉ hiện khi retest verdict keep/neutral.</div>' +
      '<h3>12 loại Auto Repair — trạng thái thật</h3>' +
      '<div class="note" id="qaKinds"></div>' +
      '<div class="btns"><button class="btn sec qa-btn" id="qaSelf">Chạy tự kiểm QAREPAIR</button></div>' +
      '</div></details>';
    host.appendChild(box);
    $('qaDetect').onclick = runDetection;
    $('qaApprove').onclick = approveSelected;
    $('qaApply').onclick = applyApproved;
    $('qaKeep').onclick = keepRepaired;
    $('qaUndo').onclick = undoRepair;
    $('qaSelf').onclick = runSelfCheck;
    var kinds = K.REPAIR_KINDS.map(function (k) {
      return (k.supported ? '<span class="qa-ok">✓ ' : '<span class="qa-warn">✗ ') + esc(k.label) + '</span> — ' + esc(k.algorithm) + ' <span style="color:var(--mut)">(' + esc(k.via) + ')</span>';
    }).join('<br>');
    var ke = $('qaKinds'); if (ke) ke.innerHTML = kinds;
    return { ok: true };
  }

  function mount() {
    if ($('p-qarepair')) return false;
    var tabs = $('tabs'); if (!tabs) return false;
    var css = document.createElement('style');
    css.textContent = '#p-qarepair .row{flex-wrap:wrap}\n#p-qarepair select{min-width:0}\n.qa-btn{min-height:40px}\n.qa-tbl{width:100%;border-collapse:collapse;font:12px var(--mono)}\n.qa-tbl td,.qa-tbl th{border-bottom:1px solid var(--line);padding:3px 6px;text-align:left;vertical-align:top}\n.qa-tbl th{color:var(--mut)}\n.qa-err{color:#ff7b7b;font-weight:700}\n.qa-warn{color:#ffb02e;font-weight:700}\n.qa-info{color:#7db8ff}\n.qa-ok{color:#5fce7d;font-weight:700}\n@media (max-width:480px){.qa-tbl{font-size:11px}}';
    document.head.appendChild(css);
    var btn = document.createElement('button');
    btn.dataset.t = 'qarepair'; btn.textContent = 'QA Repair';
    var helpBtn = tabs.querySelector('button[data-t="help"]');
    tabs.insertBefore(btn, helpBtn || null);
    var pane = document.createElement('div');
    pane.className = 'pane'; pane.id = 'p-qarepair';
    pane.innerHTML = '<h3>QA Auto Repair + Retest — Phase 14/15 · Đội 15</h3>';
    tabs.parentNode.appendChild(pane);
    mountQARepairPanel(pane);
    return true;
  }

  if (document.getElementById('p-carongio')) mountQARepairPanel(document.getElementById('p-carongio'));
  else mount();
  window.BVHAPP.QAREPAIR_UI = { mount: mount, mountQARepairPanel: mountQARepairPanel, runDetection: runDetection, applyApproved: applyApproved, runRetest: applyApproved };
})();
