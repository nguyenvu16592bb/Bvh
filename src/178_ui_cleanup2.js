"use strict";
/* ===================================================================================
   178_ui_cleanup2.js — UI panel "🧹 Cleanup v2 — An toàn" (Đội 177/178)
   CaRông / Video Mocap Studio. Mọi tính toán qua CLEANUP2 (177) → MOCAPEDIT (137)
   → MOCAPX (107) / FOOTLOCK (90) / CONSTRAINTS2 (94) / QAREPAIR (129).
   KHÔNG sửa shell: tạo tab + pane bằng JS (mẫu 138_ui_mocapedit.js).

   Tính năng (spec §7):
     · Filter an toàn: chọn miền (quaternion / Euler unwrap) + phương pháp
       (Kalman / One Euro / Savitzky-Golay / Gaussian) + slider strength.
     · Đề xuất sửa kèm strength + confidence từng cái (mới — 137/138 chưa có):
       bảng đề xuất có thanh confidence, slider strength riêng, checkbox Duyệt.
     · Undo/Redo cho cleanup qua session CLEANUP2 (nối CORE CommandManager
       117 khi có) — nút Hoàn tác / Làm lại + độ sâu stack.
     · Batch cleanup nhiều clip: progress % + ETA + nút Hủy (cancel token).
     · Bảng before/after chuẩn: tổng lỗi detectIssues + jitter + trượt chân.
     · Áp dụng clip: thử A.setAnim(anim), không có thì gán A.S.anim = anim.
       Sửa TRÊN BẢN SAO (session working copy) — không bao giờ ghi đè clip gốc
       (quy tắc 130_ui_qarepair.js:154).
     · Tác vụ nặng chạy từng bước có progress + ETA + Hủy (batchCleanup async).
     · Mobile 390px: chỉ dùng class .row/.btn/.btns/.note/.mono có sẵn của
       00_shell.css, không đặt chiều rộng cố định.

   CHO ĐỘI TÍCH HỢP (Đội 19):
     · Loader: thêm 2 mục vào NEW_MODULES trong CaRong.html (sau 157/158):
         { file: "src/177_cleanup2.js", key: "CLEANUP2", label: "Motion Cleanup v2 — An toàn (Đội 177)" },
         { file: "src/178_ui_cleanup2.js", key: null, label: "UI Motion Cleanup v2" }
       (177 phải nạp TRƯỚC 178; cả hai sau 137/138/129/117/107/94/90 vì 177
       tra cứu chúng lúc chạy.)
     · Panel tự gắn khi có sẵn: nếu trang có #tabs (bvh.html) → thêm tab
       "🧹 Cleanup v2"; nếu có #cleanup2Mount (CaRong) → mount vào đó.
       Nếu cả hai đều chưa có, Đội 19 gọi tay:
         CLEANUP2_UI.mount(document.getElementById('cleanup2Mount'), {})
     · API: window.CLEANUP2_UI = { mount(el, ctx), PANEL_ID: 'p-cleanup2',
       TAB_LABEL: '🧹 Cleanup v2', unmount() }
       ctx = { sc, anim } (mặc định lấy A.S.sc / A.S.anim của BVHAPP).
   =================================================================================== */
(function () {
  var A = (typeof window !== 'undefined' && window.BVHAPP) || null;
  var C2 = (typeof CLEANUP2 !== 'undefined') ? CLEANUP2 : (A && A.CLEANUP2) || null;
  if (!A || !C2) return;
  var PANEL_ID = 'p-cleanup2';
  var TAB_LABEL = '🧹 Cleanup v2';
  var $ = function (id) { return document.getElementById(id); };
  var ctx = {};
  var session = null;          // CLEANUP2 session (undo/redo) của clip đang mở
  var lastProposals = null;    // kết quả proposeCleanupRepairs gần nhất
  var lastResult = null;       // kết quả safeCleanup gần nhất
  var batchToken = null;       // cancel token của batch đang chạy

  /* DOI TICH HOP SUA 2026-12-06: S cua BVHAPP (12_ui.js:8) KHONG co field
     .sc — rig dich nam o S.target (setTarget). Ban cu chi doc A.S.sc nen
     getSc() luon null khi mount khong ctx -> openSession bao "chua co
     clip" du rig + clip da mo (probe trinh duyet phat hien). Fallback
     ve A.S.target; 138/168 co cung mau latent, ghi vao bao cao vong sau. */
  function getSc() { return (ctx.sc) || (A.S && (A.S.sc || A.S.target)) || null; }
  function getAnim() { return (ctx.anim) || (A.S && A.S.anim) || null; }
  function clipsOf(sc) { return (sc && sc.anims) || []; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function setHTML(id, html) { var el = $(id); if (el) el.innerHTML = html; }
  function setText(id, txt) { var el = $(id); if (el) el.textContent = txt; }

  /* Mở session mới cho clip đang chọn (working copy — gốc không đổi). */
  function openSession() {
    var sc = getSc(), anim = getAnim();
    if (!sc || !anim) { setText('c2Info', 'chưa có clip — mở 1 clip BVH/GLB/FBX trước'); return null; }
    try {
      session = C2.createCleanupSession(sc, anim, {});
      ctx.anim = session.current;
      setText('c2UndoInfo', 'session mới: ' + esc(anim.name || '') + ' · undo qua ' + esc(session.via) + ' · hash gốc ' + session.originalHash);
      refreshUndoButtons();
      return session;
    } catch (e) {
      setText('c2Info', 'mở session lỗi: ' + esc(e.message));
      return null;
    }
  }
  function currentAnim() { return session ? session.current : getAnim(); }
  function applyAnim(anim) {
    if (!anim) return;
    if (typeof A.setAnim === 'function') A.setAnim(anim);
    else if (A.S) A.S.anim = anim;
    ctx.anim = anim;
    refreshClipSelects();
  }
  function refreshUndoButtons() {
    if (!session) return;
    var d = session.depth();
    setText('c2UndoInfo', 'Undo ' + d.undo + ' · Redo ' + d.redo + ' · hash hiện tại ' + session.hash() + ' · qua ' + esc(session.via));
    var bu = $('c2Undo'), br = $('c2Redo');
    if (bu) bu.disabled = !session.canUndo();
    if (br) br.disabled = !session.canRedo();
  }
  function doUndo() {
    if (!session) return;
    var r = session.undo();
    if (!r.ok) { setText('c2UndoInfo', 'hoàn tác lỗi: ' + esc(r.error || '')); return; }
    applyAnim(session.current);
    setText('c2UndoInfo', 'đã hoàn tác "' + esc(r.label || '') + '" · hash ' + r.hash + ' · tổng lỗi hiện tại ' + session.currentIssues());
    refreshUndoButtons();
  }
  function doRedo() {
    if (!session) return;
    var r = session.redo();
    if (!r.ok) { setText('c2UndoInfo', 'làm lại lỗi: ' + esc(r.error || '')); return; }
    applyAnim(session.current);
    setText('c2UndoInfo', 'đã làm lại "' + esc(r.label || '') + '" · hash ' + r.hash + ' · tổng lỗi hiện tại ' + session.currentIssues());
    refreshUndoButtons();
  }
  function refreshClipSelects() {
    var sc = getSc(), anim = currentAnim();
    ['c2Clip'].forEach(function (id) {
      var sel = $(id);
      if (!sel) return;
      var cur = sel.value;
      sel.innerHTML = clipsOf(sc).map(function (a, i) {
        return '<option value="' + i + '"' + (anim && a === anim ? ' selected' : '') + '>' + esc(a.name || ('clip ' + i)) + ' (' + a.n + 'f @ ' + a.fps + 'fps)</option>';
      }).join('');
      if (cur) sel.value = cur;
    });
  }
  function clipFromSelect(id) {
    var sc = getSc(), sel = $(id);
    if (!sc || !sel) return null;
    return clipsOf(sc)[parseInt(sel.value, 10)] || getAnim();
  }

  /* Bảng before/after chuẩn: tổng lỗi + jitter + trượt + lún. */
  function baTable(title, before, after) {
    if (!before || !after) return '';
    var row = function (k, b, a, unit) {
      var d = (typeof b === 'number' && typeof a === 'number') ? (a - b) : null;
      var cls = d == null ? '' : (d < 0 ? ' style="color:green"' : (d > 0 ? ' style="color:red"' : ''));
      return '<div>· ' + k + ': <b>' + b + ' → ' + a + '</b>' + (unit || '') +
        (d == null ? '' : ' <span' + cls + '>(' + (d > 0 ? '+' : '') + d + ')</span>') + '</div>';
    };
    return '<div class="mono">' + esc(title) + '</div>' +
      row('Tổng lỗi detectIssues', before.issues, after.issues, ' lỗi') +
      row('Jitter trung bình', before.jitterMean, after.jitterMean, ' °/frame') +
      row('Trượt chân tệ nhất', before.slideWorstMm, after.slideWorstMm, ' mm') +
      '<div>· Lún sàn L/R: ' + esc(JSON.stringify(before.penMm)) + ' → ' + esc(JSON.stringify(after.penMm)) + '</div>';
  }
  function stepRows(steps) {
    if (!steps) return '';
    return steps.map(function (s) {
      return '<div class="mono">' + (s.kept ? '✓' : '✗') + ' ' + esc(s.step) + ': lỗi ' + s.issuesBefore + ' → ' + s.issuesAfter +
        ' · jitter ' + s.jitterBefore + ' → ' + s.jitterAfter + ' °/f · trượt ' + s.slideBeforeMm + ' → ' + s.slideAfterMm + ' mm' +
        (s.reverted ? ' — HOÀN LẠI (tăng lỗi)' : '') + (s.error ? ' — LỖI: ' + esc(s.error) : '') + '</div>';
    }).join('');
  }
  function confBar(c) {
    var pct = Math.round((c == null ? 0 : c) * 100);
    var col = pct >= 70 ? 'green' : (pct >= 40 ? 'orange' : 'red');
    return '<span style="color:' + col + '">▮'.repeat(Math.max(1, Math.round(pct / 10))) + '</span> ' + pct + '%';
  }

  function renderProposals(res) {
    if (!res || !res.ok) { setHTML('c2Proposals', '<div class="mono">không đo được đề xuất: ' + esc((res && res.missing || []).join('; ')) + '</div>'); return; }
    lastProposals = res;
    var html = '<div>Tổng lỗi hiện tại: <b>' + res.totalIssues + '</b> · ' + res.proposals.length + ' đề xuất (confidence tính từ số đo thật — xem CLEANUP2-REPORT.md §4)</div>';
    res.proposals.forEach(function (p, i) {
      html += '<div class="row" style="align-items:flex-start"><label style="flex:1">' +
        '<input type="checkbox" id="c2Appr' + i + '"' + (p.approved ? ' checked' : '') + '> <b>' + esc(p.label) + '</b><br>' +
        '<span class="mono">confidence ' + confBar(p.confidence) + ' · strength <span id="c2StrVal' + i + '">' + Math.round(p.strength * 100) + '%</span><br>' +
        esc(p.via || '') + (p.expected ? '<br>dự kiến: ' + esc(JSON.stringify(p.expected)) : '') + '</span></label>' +
        '<input type="range" id="c2Str' + i + '" min="0" max="100" value="' + Math.round(p.strength * 100) + '" style="width:110px">' +
        '</div>';
    });
    setHTML('c2Proposals', html);
    res.proposals.forEach(function (p, i) {
      var sl = $('c2Str' + i);
      if (sl) sl.addEventListener('input', function () {
        p.strength = parseInt(sl.value, 10) / 100;
        setText('c2StrVal' + i, sl.value + '%');
      });
      var cb = $('c2Appr' + i);
      if (cb) cb.addEventListener('change', function () { p.approved = cb.checked; p.status = cb.checked ? 'approved' : 'pending'; });
    });
  }

  function readOpts() {
    return {
      filter: ($('c2Filter') || {}).value || 'kalman',
      domain: ($('c2Domain') || {}).value || 'quat',
      strength: parseInt((($('c2Strength') || {}).value || '100'), 10) / 100,
      slideMethod: ($('c2Slide') || {}).value || 'hips-smooth',
      ground: $('c2Ground') ? $('c2Ground').checked : true,
      ikPins: $('c2IkPins') ? $('c2IkPins').checked : false,
      deflip: true, fillGaps: true, despike: true, spikes: true
    };
  }
  function progressHTML(p) {
    return '<div class="mono">' + esc(p.phase === 'clip' ? ('clip ' + p.done + '/' + p.total + ' — ' + (p.currentLabel || '')) : ('bước ' + p.stepIndex + '/' + p.stepsTotal + ' — ' + (p.step || ''))) +
      ' · ' + p.percent + '% · đã ' + (p.elapsedMs / 1000).toFixed(1) + 's · ETA ' + (p.etaMs == null ? '—' : (p.etaMs / 1000).toFixed(1) + 's') + '</div>' +
      '<div style="background:#8883;height:8px"><div style="background:#4a4;width:' + p.percent + '%;height:8px"></div></div>';
  }

  function doMeasure() {
    var sc = getSc(), anim = currentAnim();
    if (!sc || !anim) { setText('c2Info', 'chưa có clip'); return; }
    setText('c2Info', 'đang đo…');
    setTimeout(function () {
      try {
        var m = C2.measureStandard(sc, anim);
        if (!m.ok) { setText('c2Info', 'đo lỗi: ' + esc((m.missing || []).join('; '))); return; }
        setHTML('c2BeforeAfter', baTable('Đo hiện tại (' + esc(anim.name || '') + '):', m, m));
        var wrap = C2.checkEulerWrap(sc, anim);
        setText('c2Info', 'Euler wrap: ' + wrap.wraps + ' lần' + (wrap.hasWrap ? (' (tệ nhất ' + wrap.worstJump + '° @' + esc(wrap.worstJoint || '') + ' f' + wrap.worstFrame + ') — filter miền quat / Euler unwrap sẽ dùng') : ' (không có wrap)') +
          ' · jitter ' + m.jitterMean + ' °/frame · trượt ' + m.slideWorstMm + ' mm');
      } catch (e) { setText('c2Info', 'đo lỗi: ' + esc(e.message)); }
    }, 0);
  }
  function doPropose() {
    var sc = getSc(), anim = currentAnim();
    if (!sc || !anim) { setText('c2Info', 'chưa có clip'); return; }
    setText('c2Info', 'đang tính đề xuất (chạy trial trên bản sao)…');
    setTimeout(function () {
      try {
        var res = C2.proposeCleanupRepairs(sc, anim, readOpts());
        renderProposals(res);
        setText('c2Info', res.ok ? ('đã tính ' + res.proposals.length + ' đề xuất — tick Duyệt rồi bấm "Áp đề xuất đã duyệt"') : 'tính đề xuất lỗi');
      } catch (e) { setText('c2Info', 'tính đề xuất lỗi: ' + esc(e.message)); }
    }, 0);
  }
  function doApplyProposals() {
    var sc = getSc(), anim = currentAnim();
    if (!sc || !anim || !lastProposals) { setText('c2Info', 'chưa có đề xuất — bấm "Tính đề xuất" trước'); return; }
    if (!session) openSession();
    setText('c2Info', 'đang áp đề xuất đã duyệt (mỗi cái qua gate riêng)…');
    setTimeout(function () {
      try {
        var r = C2.applyProposals(sc, session.current, lastProposals.proposals, readOpts());
        if (r.ok) {
          session.commit('cleanup2: áp ' + r.applied.length + ' đề xuất', r.anim);
          applyAnim(session.current);
          setHTML('c2BeforeAfter', baTable('Áp đề xuất:', r.before, r.after));
          var msg = 'đã áp ' + r.applied.length + ' · hoàn lại ' + r.reverted.length + ' (tăng lỗi) · bỏ qua ' + r.skipped.length + ' · tổng lỗi ' + r.before.issues + ' → ' + r.after.issues;
          r.reverted.forEach(function (x) { msg += ' | hoàn lại ' + x.kind + ': ' + x.reason; });
          setText('c2Info', msg);
          refreshUndoButtons();
        } else setText('c2Info', 'áp đề xuất lỗi');
      } catch (e) { setText('c2Info', 'áp đề xuất lỗi: ' + esc(e.message)); }
    }, 0);
  }
  function doSafeCleanup() {
    var sc = getSc(), anim = currentAnim();
    if (!sc || !anim) { setText('c2Info', 'chưa có clip'); return; }
    if (!session) openSession();
    setText('c2Info', 'đang cleanup an toàn…');
    setHTML('c2Progress', '');
    var opts0 = readOpts();
    setTimeout(function () {
      try {
        var r = C2.safeCleanup(sc, session.current, Object.assign(opts0, {
          onProgress: function (p) { setHTML('c2Progress', progressHTML(p)); }
        }));
        lastResult = r;
        session.commit('cleanup2: ' + opts0.filter + '/' + opts0.domain + ' ' + r.verdict, r.anim);
        applyAnim(session.current);
        setHTML('c2BeforeAfter', baTable('Cleanup an toàn (' + r.verdict + '):', r.before, r.after) + stepRows(r.steps));
        setText('c2Info', 'xong ' + (r.elapsedMs / 1000).toFixed(1) + 's · verdict ' + r.verdict + ' · tổng lỗi ' + r.before.issues + ' → ' + r.after.issues +
          ' · jitter ' + r.before.jitterMean + ' → ' + r.after.jitterMean + ' °/frame · trượt ' + r.before.slideWorstMm + ' → ' + r.after.slideWorstMm + ' mm');
        setHTML('c2Progress', '');
        refreshUndoButtons();
      } catch (e) { setText('c2Info', 'cleanup lỗi: ' + esc(e.message)); setHTML('c2Progress', ''); }
    }, 0);
  }
  function doBatch() {
    var sc = getSc();
    if (!sc || !clipsOf(sc).length) { setText('c2Info', 'chưa có clip nào để batch'); return; }
    if (batchToken && !batchToken.cancelled) { setText('c2Info', 'batch đang chạy — bấm Hủy trước'); return; }
    batchToken = C2.createCancelToken();
    var jobs = clipsOf(sc).map(function (a) { return { sc: sc, anim: a, label: a.name }; });
    setText('c2Info', 'batch ' + jobs.length + ' clip…');
    var btn = $('c2BatchCancel');
    if (btn) btn.disabled = false;
    C2.batchCleanup(jobs, Object.assign(readOpts(), {
      signal: batchToken,
      onProgress: function (p) { setHTML('c2Progress', progressHTML(p)); }
    })).then(function (r) {
      var html = r.results.map(function (x) {
        return '<div class="mono">' + (x.kept ? '✓' : '✗') + ' ' + esc(x.label) + ': ' + x.verdict + ' · lỗi ' + x.before.issues + ' → ' + x.after.issues +
          ' · jitter ' + x.before.jitterMean + ' → ' + x.after.jitterMean + ' °/f · trượt ' + x.before.slideWorstMm + ' → ' + x.after.slideWorstMm + ' mm</div>';
      }).join('');
      setHTML('c2BeforeAfter', html);
      setText('c2Info', 'batch xong: ' + r.keptCount + '/' + r.done + ' clip giữ bản cleanup · ' + (r.elapsedMs / 1000).toFixed(1) + 's' + (r.cancelled ? ' · ĐÃ HỦY giữa chừng' : ''));
      setHTML('c2Progress', '');
      if (btn) btn.disabled = true;
      batchToken = null;
    }).catch(function (e) {
      setText('c2Info', 'batch lỗi: ' + esc(e.message));
      setHTML('c2Progress', '');
      if (btn) btn.disabled = true;
      batchToken = null;
    });
  }

  function buildPane() {
    var pane = document.createElement('div');
    pane.className = 'pane';
    pane.id = PANEL_ID;
    pane.innerHTML =
      '<h3>🧹 Motion Cleanup v2 — An toàn (Đội 177/178)</h3>' +
      '<div class="note">Cleanup an toàn lên 137: filter miền quaternion (miễn nhiễm Euler wrap) hoặc Euler đã unwrap; <b>mỗi bước chỉ giữ khi tổng lỗi không tăng</b> (gate detectIssues 12 loại); strength + confidence từng đề xuất; Undo/Redo qua CORE CommandManager; batch nhiều clip có progress + ETA + Hủy. <b>Không sửa clip gốc</b> — mọi sửa trên bản sao trong session, hoàn tác được.</div>' +

      '<h3>1 · Clip + Session (Undo/Redo)</h3>' +
      '<div class="row"><label>Clip</label><select id="c2Clip" style="flex:1"></select>' +
      '<button class="btn sec" id="c2Open">↻ Mở session</button></div>' +
      '<div class="row"><button class="btn sec" id="c2Undo">↩ Hoàn tác</button>' +
      '<button class="btn sec" id="c2Redo">↪ Làm lại</button></div>' +
      '<div class="mono" id="c2UndoInfo">chưa mở session</div>' +

      '<h3>2 · Filter an toàn</h3>' +
      '<div class="row"><label>Miền lọc</label><select id="c2Domain" style="flex:1">' +
      '<option value="quat" selected>Quaternion (chordal — miễn nhiễm wrap)</option>' +
      '<option value="euler">Euler đã unwrap (137 filterAnim)</option></select></div>' +
      '<div class="row"><label>Bộ lọc</label><select id="c2Filter" style="flex:1">' +
      '<option value="kalman" selected>Kalman</option>' +
      '<option value="oneeuro">One Euro</option>' +
      '<option value="savitzky-golay">Savitzky-Golay</option>' +
      '<option value="gaussian">Gaussian (σ=1,2)</option></select>' +
      '<label>Khử trượt</label><select id="c2Slide"><option value="hips-smooth" selected>Bù hông làm mượt (mới)</option><option value="hips">Neo chân + bù hông (107)</option><option value="footlock">Khóa chân IK (FOOTLOCK)</option><option value="none">Không khử trượt</option></select></div>' +
      '<div class="row"><label>Strength <span id="c2StrengthVal">100%</span></label>' +
      '<input type="range" id="c2Strength" min="0" max="100" value="100" style="flex:1"></div>' +
      '<div class="row"><label><input type="checkbox" id="c2Ground" checked> Chiếu xuống sàn</label>' +
      '<label><input type="checkbox" id="c2IkPins"> Ghim chân IK (FABRIK, ngưỡng thống nhất)</label></div>' +
      '<div class="row"><button class="btn" id="c2Measure">📏 Đo trước</button>' +
      '<button class="btn" id="c2Clean">🧹 Cleanup an toàn</button></div>' +

      '<h3>3 · Đề xuất sửa (strength + confidence từng cái)</h3>' +
      '<div class="row"><button class="btn sec" id="c2Propose">💡 Tính đề xuất</button>' +
      '<button class="btn sec" id="c2Apply">✅ Áp đề xuất đã duyệt</button></div>' +
      '<div id="c2Proposals"><div class="mono">chưa tính đề xuất</div></div>' +

      '<h3>4 · Batch cleanup (nhiều clip)</h3>' +
      '<div class="row"><button class="btn" id="c2Batch">📦 Batch tất cả clip</button>' +
      '<button class="btn sec" id="c2BatchCancel" disabled>✖ Hủy batch</button></div>' +
      '<div id="c2Progress"></div>' +

      '<h3>5 · Trước / Sau</h3>' +
      '<div id="c2BeforeAfter"><div class="mono">chưa đo</div></div>' +
      '<div class="mono" id="c2Info">sẵn sàng</div>';
    var on = function (id, ev, fn) { var el = pane.querySelector('#' + id); if (el) el.addEventListener(ev, fn); };
    on('c2Open', 'click', function () { session = null; openSession(); refreshClipSelects(); });
    on('c2Undo', 'click', doUndo);
    on('c2Redo', 'click', doRedo);
    on('c2Measure', 'click', doMeasure);
    on('c2Clean', 'click', doSafeCleanup);
    on('c2Propose', 'click', doPropose);
    on('c2Apply', 'click', doApplyProposals);
    on('c2Batch', 'click', doBatch);
    on('c2BatchCancel', 'click', function () { if (batchToken) batchToken.cancel(); setText('c2Info', 'đang hủy batch…'); });
    on('c2Strength', 'input', function () { var el = $('c2Strength'); setText('c2StrengthVal', (el ? el.value : '100') + '%'); });
    on('c2Clip', 'change', function () {
      var a = clipFromSelect('c2Clip');
      if (a) { session = null; ctx.anim = a; openSession(); }
    });
    return pane;
  }

  function mount(el, ctxIn) {
    ctx = ctxIn || {};
    var host = el || document.getElementById('cleanup2Mount');
    if (host) { host.appendChild(buildPane()); }
    else if (document.getElementById('tabs')) {
      /* Mau chuan nhu 168 (multicam): nut co dataset.t de handler tab
         chung cua 12_ui.js (data-t -> pane p-...) nhan; KHONG dung handler
         click rieng (ban cu khong co data-t nen tab khong mo duoc + de
         2 he tab danh nhau). Chen truoc nut help nhu cac tab khac. */
      var tabs = document.getElementById('tabs');
      var b = document.createElement('button');
      b.dataset.t = 'cleanup2'; b.textContent = TAB_LABEL;
      var helpBtn = tabs.querySelector('button[data-t="help"]');
      tabs.insertBefore(b, helpBtn || null);
      var host2 = document.getElementById('panes') || tabs.parentNode;
      host2.appendChild(buildPane());
    } else return { ok: false, error: 'không tìm thấy #cleanup2Mount hay #tabs để mount panel Cleanup v2' };
    refreshClipSelects();
    openSession();
    return { ok: true, panel: PANEL_ID };
  }
  function unmount() {
    var p = $(PANEL_ID);
    if (p && p.parentNode) p.parentNode.removeChild(p);
    session = null; lastProposals = null; lastResult = null;
    return { ok: true };
  }
  var UI = { mount: mount, unmount: unmount, PANEL_ID: PANEL_ID, TAB_LABEL: TAB_LABEL,
    getSession: function () { return session; }, getProposals: function () { return lastProposals; },
    getLastResult: function () { return lastResult; } };
  if (typeof window !== 'undefined') window.CLEANUP2_UI = UI;
  /* Tu gan tab/pane nhu 168 (mau multicam) — DOI TICH HOP SUA 2026-12-06:
     truoc day IIFE ket thuc o day ma KHONG goi mount() nen tab "Cleanup v2"
     + pane p-cleanup2 khong bao gio xuat hien du 177/178 da nap (probe
     trinh duyet that phat hien: 6/7 tab moi, thieu cleanup2). */
  try {
    if (document.getElementById('cleanup2Mount')) mount(document.getElementById('cleanup2Mount'), {});
    else if (document.getElementById('tabs')) mount(null, {});
  } catch (e) { /* Doi tich hop goi CLEANUP2_UI.mount tay */ }
})();
