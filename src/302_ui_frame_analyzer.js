"use strict";
/* ===================================================================================
   302_ui_frame_analyzer.js — UI FRAME ANALYZER (Đội 6), tab QA Studio (#p-qastudio).
   IIFE, tự mount panel #frameanbox vào #p-qastudio lúc khởi tạo (KHÔNG sửa shell,
   KHÔNG sửa CaRong.html). Logic ở 301_frame_analyzer.js (window.BVHAPP.FRAMEANALYZER).

   Panel "Frame Analyzer": chọn clip → bảng kiểm tra từng frame (frame/timestamp/
   root/COM/foot contact/velocity/pose similarity/flags) → danh sách frame lỗi
   (bấm để nhảy tới frame) → so sánh 2 frame / với clip tham chiếu → báo cáo
   frame → frame repair theo flow có giai đoạn: phân tích → đề xuất → xem trước
   → áp dụng → chạy lại test → hoàn tác → commit clip mới (không ghi đè gốc).
   Nối testlab 201+ ở mức interface (TESTLAB.fire sau sửa). Nút to dùng được
   trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(function () {
  var A = window.BVHAPP, S = A ? A.S : null;
  var $ = function (id) { return document.getElementById(id); };
  if (!A || !A.FRAMEANALYZER || !$('p-qastudio')) return;
  var K = A.FRAMEANALYZER;
  var log = A.log, status = A.status;
  var esc = A.esc || function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };

  var state = { analysis: null, session: null, clipName: null };

  function needSc() { var sc = S.target; if (!sc) { status('Chưa có nhân vật — nhập GLB/FBX ở tab Nhập / Xuất trước.'); return null; } return sc; }
  function clipOptions() {
    var sc = S.target;
    if (!sc || !(sc.anims || []).length) return '<option value="">(chưa có clip)</option>';
    return sc.anims.map(function (a, i) {
      return '<option value="' + i + '"' + (S.anim === a ? ' selected' : '') + '>' + esc(a.name || ('clip ' + i)) + ' — ' + a.n + 'f @ ' + a.fps + 'fps</option>';
    }).join('');
  }
  function selClip() {
    var sc = S.target; if (!sc || !(sc.anims || []).length) return null;
    var el = $('faClip'); var i = el ? +el.value : 0;
    return sc.anims[i] || sc.anims[0];
  }
  function jumpToFrame(f) {
    var anim = selClip(); if (!anim) return;
    if (typeof A.setAnim === 'function') A.setAnim(anim, true);
    S.frame = Math.max(0, Math.min(anim.n - 1, f));
    var tc = $('tcode'); if (tc) tc.textContent = S.frame + ' / ' + (anim.n - 1);
    status('Frame ' + S.frame + ' / ' + (anim.n - 1) + ' — clip "' + (anim.name || '') + '".');
  }

  /* ---------- dựng panel ---------- */
  var host = $('p-qastudio');
  if (host.querySelector('#frameanbox')) return;
  var box = document.createElement('div');
  box.id = 'frameanbox';
  box.innerHTML =
    '<details class="sec" open><summary>Frame Analyzer — §18 (Đội 6)</summary><div>' +
    '<div class="note">Bảng kiểm tra từng frame + phát hiện frame lỗi + sửa frame theo flow có giai đoạn. Đo bằng nền QA đã có: <b>QA.captureFrames (123) + QAREPAIR.detectErrors/measure* (129) + QATEST (127)</b> — module này chỉ gom về 1 bảng, không viết lại engine. Ngưỡng: pop fail &gt; 60°/frame, warn &gt; 25° · chìm sàn fail &gt; 5 mm · trượt-đứng pass ≤ 20 mm.</div>' +
    '<div class="row"><select id="faClip" style="flex:1"></select>' +
    '<button class="btn" id="faRefreshClips">↻ Clip</button>' +
    '<button class="btn" id="faAnalyze">Phân tích clip</button></div>' +
    '<div class="note" id="faSummary">Chưa phân tích clip nào.</div>' +
    '<div id="faBadList" style="max-height:220px;overflow:auto;font-size:12px"></div>' +
    '<div class="row"><label>Frame A <input type="number" id="faFA" value="0" min="0" style="width:64px"></label>' +
    '<label>Frame B <input type="number" id="faFB" value="10" min="0" style="width:64px"></label>' +
    '<button class="btn sec" id="faCompare">So sánh 2 frame</button>' +
    '<button class="btn sec" id="faReport">Báo cáo frame</button></div>' +
    '<div class="note" id="faCmpOut">Chưa so sánh frame nào.</div>' +
    '<pre id="faReportOut" style="max-height:260px;overflow:auto;font-size:11px;white-space:pre-wrap;display:none"></pre>' +
    '<h4>Frame Repair — flow có giai đoạn (sửa trên bản sao, duyệt mới áp)</h4>' +
    '<div class="row"><label>Frame <input type="number" id="faRepFrame" value="" placeholder="vd. 10" style="width:80px"></label>' +
    '<button class="btn" id="faStepAnalyze">1 · Phân tích</button>' +
    '<button class="btn" id="faStepSuggest">2 · Đề xuất sửa</button></div>' +
    '<div class="note" id="faProposals">Chưa có đề xuất sửa.</div>' +
    '<div class="row"><select id="faPropSel" style="flex:1"></select>' +
    '<button class="btn sec" id="faStepPreview">3 · Xem trước</button>' +
    '<button class="btn" id="faStepApply">4 · Áp dụng + chạy lại test</button></div>' +
    '<div class="note" id="faPreviewOut">Chưa xem trước đề xuất nào.</div>' +
    '<div class="row"><button class="btn sec" id="faStepRevert">5 · Hoàn tác (về gốc)</button>' +
    '<button class="btn" id="faStepCommit">6 · Commit clip mới</button>' +
    '<button class="btn sec" id="faTestlab">Chạy Test Lab</button></div>' +
    '<div class="note" id="faRepairOut">Chưa sửa frame nào. Commit tạo clip mới "<i>tên_gốc</i>_framefixed" — <b>không ghi đè clip gốc</b>.</div>' +
    '</div></details>';
  var anchor = host.querySelector('#qaDashMount');
  if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor);
  else host.appendChild(box);

  function refreshClips() { var el = $('faClip'); if (el) el.innerHTML = clipOptions(); }
  function renderBadList(a) {
    var el = $('faBadList');
    if (!a.badFrames.length) { el.innerHTML = '<div class="note">Không frame nào bị cờ — clip sạch theo ngưỡng hiện tại.</div>'; return; }
    var rows = a.badFrames.slice(0, 60).map(function (bf) {
      var r = a.rows[bf.frame];
      return '<div class="row" style="border-left:3px solid ' + (bf.severity === 'FAIL' ? '#c33' : bf.severity === 'WARN' ? '#c90' : '#888') + ';padding-left:6px">' +
        '<button class="btn sec" data-jump="' + bf.frame + '" style="min-width:64px">f' + bf.frame + '</button>' +
        '<span style="flex:1"><b>' + bf.severity + '</b> · ' + esc(bf.types.join(', ')) + ' · ' + esc(JSON.stringify(bf.values)) +
        ' · t=' + r.t + 's · vel=' + r.rootVelMs + ' m/s · sim=' + (r.simToPrev ? r.simToPrev.maxDeltaDeg + '°' : '—') + '</span></div>';
    }).join('');
    el.innerHTML = rows + (a.badFrames.length > 60 ? '<div class="note">…còn ' + (a.badFrames.length - 60) + ' frame lỗi nữa (xem báo cáo frame).</div>' : '');
    el.querySelectorAll('[data-jump]').forEach(function (b) { b.onclick = function () { jumpToFrame(+b.getAttribute('data-jump')); }; });
  }

  /* ---------- events ---------- */
  $('faRefreshClips').onclick = function () { refreshClips(); status('Đã tải lại danh sách clip.'); };
  $('faClip').onchange = function () { state.analysis = null; $('faSummary').textContent = 'Đã chọn clip khác — bấm "Phân tích clip".'; };
  $('faAnalyze').onclick = function () {
    var sc = needSc(); if (!sc) return;
    var anim = selClip(); if (!anim) { status('Chưa có clip — sinh clip hoặc mở clip trước.'); return; }
    try {
      var a = K.analyzeClip(sc, anim, {});
      if (!a.ok) { status('Phân tích lỗi: ' + (a.missing || []).join('; ')); return; }
      state.analysis = a; state.clipName = a.clip;
      $('faSummary').textContent = 'Clip "' + a.clip + '" — ' + a.frames + 'f @ ' + a.fps + 'fps · frame lỗi: ' + a.summary.badFrameCount +
        ' (' + a.summary.failFrames + ' FAIL / ' + a.summary.warnFrames + ' WARN) · pop tệ nhất ' + a.summary.worstPopDeg + '° @ f' + a.summary.worstPopFrame +
        ' (' + (a.summary.worstPopJoint || '?') + ') · chìm sàn tối đa ' + a.summary.maxPenMm + ' mm @ f' + a.summary.penFrame +
        ' · trượt/frame tối đa ' + a.summary.maxSlideMmPerFrame + ' mm @ f' + a.summary.slideFrame +
        (a.summary.detection ? ' · QAREPAIR: ' + a.summary.detection.fail + ' FAIL / ' + a.summary.detection.warn + ' WARN' : '');
      renderBadList(a);
      status('Đã phân tích "' + a.clip + '": ' + a.summary.badFrameCount + ' frame lỗi.');
      log('FRAMEANALYZER analyzeClip:', a.clip, a.summary.badFrameCount + ' bad frames');
    } catch (e) { log('FRAMEANALYZER lỗi phân tích:', e.message); status('Lỗi: ' + e.message); }
  };
  $('faCompare').onclick = function () {
    var sc = needSc(); if (!sc) return;
    var anim = selClip(); if (!anim) return;
    var fA = +$('faFA').value || 0, fB = +$('faFB').value || 0;
    try {
      var r = K.compareFrames(sc, anim, fA, fB, {});
      if (!r.ok) { $('faCmpOut').textContent = 'So sánh lỗi: ' + (r.missing || r.error || ''); return; }
      $('faCmpOut').textContent = 'So f' + r.frameA + ' (t=' + r.tA + 's) vs f' + r.frameB + ' (t=' + r.tB + 's): score ' + r.score +
        ' · maxDelta ' + r.maxDeltaDeg + '° · meanDelta ' + r.meanDeltaDeg + '° · hips ' + (r.hipsDeltaMm != null ? r.hipsDeltaMm + ' mm' : '—') + '.';
      status('So sánh 2 frame xong.');
    } catch (e) { log('FRAMEANALYZER lỗi so sánh:', e.message); status('Lỗi: ' + e.message); }
  };
  $('faReport').onclick = function () {
    var sc = needSc(); if (!sc) return;
    var anim = selClip(); if (!anim) return;
    try {
      var r = K.frameReport(sc, anim, { topBad: 30 });
      if (!r.ok) { $('faCmpOut').textContent = 'Báo cáo lỗi: ' + (r.missing || []).join('; '); return; }
      var pre = $('faReportOut');
      pre.style.display = 'block'; pre.textContent = r.text;
      $('faCmpOut').textContent = 'Đã tạo báo cáo frame cho "' + r.clip + '" (' + r.summary.badFrameCount + ' frame lỗi).';
      status('Đã tạo báo cáo frame.');
    } catch (e) { log('FRAMEANALYZER lỗi báo cáo:', e.message); status('Lỗi: ' + e.message); }
  };
  $('faStepAnalyze').onclick = function () {
    var sc = needSc(); if (!sc) return;
    var anim = selClip(); if (!anim) return;
    try {
      var s = K.startRepairSession(sc, anim, { frame: $('faRepFrame').value === '' ? null : +$('faRepFrame').value });
      if (!s.ok) { $('faRepairOut').textContent = 'Mở session lỗi: ' + (s.missing || []).join('; '); return; }
      state.session = s.session;
      var a = K.analyzeSession(state.session);
      if (!a.ok) { $('faRepairOut').textContent = 'Phân tích session lỗi: ' + (a.missing || a.error || ''); return; }
      $('faRepairOut').textContent = 'Session ' + state.session.id + ' — clip "' + state.session.clip + '": ' + a.summary.badFrameCount +
        ' frame lỗi (' + a.summary.failFrames + ' FAIL). Bản sao làm việc: "' + state.session.workAnim.name + '" — clip gốc chưa đổi.';
      $('faProposals').textContent = 'Đã phân tích — bấm "2 · Đề xuất sửa".';
      status('Đã phân tích session sửa frame.');
    } catch (e) { log('FRAMEANALYZER lỗi session:', e.message); status('Lỗi: ' + e.message); }
  };
  $('faStepSuggest').onclick = function () {
    if (!state.session) { status('Bấm "1 · Phân tích" trước.'); return; }
    try {
      var r = K.suggestRepairs(state.session, {});
      if (!r.ok) { $('faProposals').textContent = 'Đề xuất lỗi: ' + (r.missing || r.error || ''); return; }
      var sel = $('faPropSel');
      sel.innerHTML = r.proposals.map(function (p) {
        return '<option value="' + esc(p.id) + '">' + esc(p.id) + ' · ' + esc(p.kindLabel) + ' · ' + esc(p.errorType) + ' · ' + esc(p.status) + (p.supported ? '' : ' (CHƯA CÓ)') + '</option>';
      }).join('') || '<option value="">(không có đề xuất)</option>';
      $('faProposals').textContent = 'Đề xuất: ' + r.proposals.length + ' (' + r.supported + ' có engine / ' + r.unsupported + ' chưa có). Chọn 1 đề xuất rồi "Xem trước" — chưa áp gì cả.';
      status('Đã có ' + r.proposals.length + ' đề xuất sửa.');
    } catch (e) { log('FRAMEANALYZER lỗi đề xuất:', e.message); status('Lỗi: ' + e.message); }
  };
  $('faStepPreview').onclick = function () {
    if (!state.session) { status('Bấm "1 · Phân tích" trước.'); return; }
    var pid = $('faPropSel').value; if (!pid) { status('Chọn 1 đề xuất trước.'); return; }
    try {
      var r = K.previewRepair(state.session, pid);
      if (!r.ok) { $('faPreviewOut').textContent = 'Xem trước lỗi: ' + (r.error || ''); return; }
      var pv = r.preview;
      $('faPreviewOut').textContent = 'Xem trước "' + pid + '" (' + pv.proposal.kindLabel + '): frame lỗi ' + pv.beforeBad + ' → ' + pv.afterBad +
        ' · pop tệ nhất ' + (pv.before ? pv.before.worstPopDeg : '?') + '° → ' + (pv.after ? pv.after.worstPopDeg : '?') + '° · chìm sàn ' +
        (pv.before ? pv.before.maxPenMm : '?') + ' → ' + (pv.after ? pv.after.maxPenMm : '?') + ' mm. Clip làm việc CHƯA đổi — xem xong mới quyết áp.';
      status('Đã xem trước đề xuất.');
    } catch (e) { log('FRAMEANALYZER lỗi xem trước:', e.message); status('Lỗi: ' + e.message); }
  };
  $('faStepApply').onclick = function () {
    if (!state.session) { status('Bấm "1 · Phân tích" trước.'); return; }
    var pid = $('faPropSel').value; if (!pid) { status('Chọn 1 đề xuất trước.'); return; }
    try {
      var r = K.applyRepairStaged(state.session, pid);
      if (!r.ok) { $('faRepairOut').textContent = 'Áp sửa lỗi: ' + (r.error || ''); return; }
      var rt = r.retest;
      $('faRepairOut').textContent = 'Đã áp "' + pid + '" lên bản sao làm việc. Chạy lại test: ' +
        (rt && rt.before && rt.after ? ('trước ' + rt.before.pass + ' PASS/' + rt.before.fail + ' FAIL → sau ' + rt.after.pass + ' PASS/' + rt.after.fail + ' FAIL') : 'không chạy được retest') +
        '. Clip gốc vẫn nguyên — bấm "6 · Commit" để xuất clip mới, hoặc "5 · Hoàn tác" để về gốc.';
      status('Đã áp sửa + chạy lại test.');
    } catch (e) { log('FRAMEANALYZER lỗi áp sửa:', e.message); status('Lỗi: ' + e.message); }
  };
  $('faStepRevert').onclick = function () {
    if (!state.session) { status('Chưa có session sửa.'); return; }
    var r = K.revertRepair(state.session);
    $('faRepairOut').textContent = r.ok ? 'Đã hoàn tác — bản sao làm việc về đúng clip gốc.' : 'Hoàn tác lỗi: ' + (r.error || '');
    $('faPreviewOut').textContent = 'Chưa xem trước đề xuất nào.';
    status('Đã hoàn tác.');
  };
  $('faStepCommit').onclick = function () {
    if (!state.session) { status('Chưa có session sửa.'); return; }
    var sc = needSc(); if (!sc) return;
    try {
      var r = K.commitSession(state.session, {});
      if (!r.ok) { $('faRepairOut').textContent = 'Commit lỗi: ' + (r.error || ''); return; }
      if (!sc.anims) sc.anims = [];
      sc.anims.push(r.anim);
      refreshClips();
      $('faRepairOut').textContent = 'Đã commit clip mới "' + r.name + '" (' + r.anim.n + 'f) — clip gốc không bị ghi đè. Đã sửa ' + r.applied.length + ' đề xuất.' +
        (r.testlabFired ? ' Đã gọi TESTLAB.fire("After Repair").' : ' Test Lab chưa live nên chưa gọi fire.');
      status('Đã commit clip đã sửa frame.');
      log('FRAMEANALYZER commit:', r.name);
    } catch (e) { log('FRAMEANALYZER lỗi commit:', e.message); status('Lỗi: ' + e.message); }
  };
  $('faTestlab').onclick = function () {
    var TL = A.TESTLAB;
    if (!TL || typeof TL.fire !== 'function') { status('Test Lab (201) chưa live — chưa nối loader ở vòng này.'); return; }
    try { var r = TL.fire('After Repair'); status('Đã gọi TESTLAB.fire("After Repair").'); log('FRAMEANALYZER TESTLAB.fire:', JSON.stringify(r)); }
    catch (e) { status('Gọi Test Lab lỗi: ' + e.message); }
  };

  refreshClips();
  window.BVHAPP.FRAMEANALYZERUI = { VERSION: K.VERSION, mountInfo: 'Panel #frameanbox trong pane #p-qastudio (trước #qaDashMount). Global: window.BVHAPP.FRAMEANALYZERUI.' };
})();
