"use strict";
/* ===================================================================================
   158_ui_animedit_tools.js — UI panel "✂️ Sửa Animation" (Đội 6 · vòng AI
   AutoPosing + Animation Editing cho CaRong.html).
   Mọi tính toán qua ANIMEDIT (157) → TIMELINE (103) / POSE (10) / MOCAPX (107)
   / VIDMOCAPX (123). KHÔNG sửa shell: tạo tab + pane bằng JS (mẫu
   138_ui_mocapedit.js). Panel nằm tách khỏi viewport 3D (như 104/106).

   CHO ĐỘI TÍCH HỢP:
     · Loader: thêm 2 mục vào NEW_MODULES trong build-carong.py (sau entry 140),
       rồi chạy `python3 build-carong.py` (AUDIT-AUTOPOSE §8.2 — KHÔNG thêm thẻ
       static vào CaRong.html, build sẽ sinh lại):
         { file: "src/157_animedit_tools.js", key: "ANIMEDIT", label: "Animation Editing Tools" },
         { file: "src/158_ui_animedit_tools.js", key: null, label: "UI Animation Editing Tools" }
       (157 phải nạp TRƯỚC 158; cả hai sau 103_timeline.js / 107_mocap.js /
       123_video_mocap.js vì 157 tra cứu chúng lúc chạy.)
     · Panel tự gắn: nếu trang có #animeditMount (CaRong) → mount vào đó;
       nếu có #tabs (bvh.html) → thêm tab "✂️ Sửa Animation"; nếu cả hai đều
       chưa có, gọi tay: ANIMEDIT_UI.mount(document.getElementById('animeditMount'), {})
     · API: window.ANIMEDIT_UI = { mount(el, ctx), PANEL_ID: 'p-animedit',
       TAB_LABEL: '✂️ Sửa Animation', refresh(), undoStack, getLastResult(), unmount() }
       ctx = { sc, anim } (mặc định lấy A.S.target / A.S.anim của BVHAPP).
     · Áp dụng clip: A.setAnim(anim) (fallback gán A.S.anim); trước mỗi lần áp,
       gốc được ghi vào undo: ƯU TIÊN CORE.commands (A.CORE_APP.commands.execute
       với do/undo đổi clip — theo AUDIT-AUTOPOSE §6.1, không push trực tiếp
       A.U.undo khi Core có); nếu Core chưa nạp thì dùng undo stack của module
       (cap 50) + cầu nối legacy A.U.undo (như 104_ui_timeline.js).
       Clip gốc KHÔNG BAO GIỜ bị ghi đè: mọi phép sửa tạo bản sao mới
       (ANIMEDIT.applyEdit) — ghi rõ trong panel.
     · Mobile 390px: chỉ dùng class .row/.btn/.note/.mono có sẵn của
       00_shell.css, không đặt chiều rộng cố định; canvas cuộn ngang.
   =================================================================================== */
(function () {
  var A = (typeof window !== 'undefined' && window.BVHAPP) || null;
  var K = (typeof ANIMEDIT !== 'undefined') ? ANIMEDIT : (A && A.ANIMEDIT) || null;
  if (!A || !K) return;
  var PANEL_ID = 'p-animedit';
  var TAB_LABEL = '✂️ Sửa Animation';
  var $ = function (id) { return document.getElementById(id); };
  var ctx = {};
  var undoStack = K.createUndoStack(50);
  var originalClip = null; /* clip gốc đầu tiên thấy — nút “Về clip gốc” dùng */
  var lastBefore = null, lastAfter = null, lastResult = null;

  function getSc() { return (ctx.sc) || (A.S && A.S.target) || null; }
  function getAnim() { return (ctx.anim) || (A.S && A.S.anim) || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function setText(id, txt) { var el = $(id); if (el) el.textContent = txt; }
  function setHTML(id, html) { var el = $(id); if (el) el.innerHTML = html; }
  function num(id, def) { var el = $(id); if (!el) return def; var v = parseFloat(el.value); return isFinite(v) ? v : def; }
  function val(id, def) { var el = $(id); return el ? el.value : def; }
  function status(m) { if (A.status) A.status(m); }
  function log() { if (A.log) A.log.apply(A, arguments); }
  /* CORE.commands khi có (117_core.js qua 118_ui_core.js → A.CORE_APP.commands);
     null = chưa nạp → dùng stack module + legacy. */
  function coreCmds() { return (A.CORE_APP && A.CORE_APP.commands) || null; }
  function setAnimTo(anim) {
    if (typeof A.setAnim === 'function') A.setAnim(anim);
    else if (A.S) A.S.anim = anim;
    ctx.anim = anim;
  }

  /* ---------- áp clip mới (bản sao) + ghi undo ---------- */
  function applyAnim(anim, label) {
    if (!anim) return;
    var cur = getAnim();
    var cmds = coreCmds();
    if (cmds && cur) {
      /* Qua Core (AUDIT §6.1): do/undo đổi clip hiện tại; execute() gọi do() ngay. */
      try {
        cmds.execute({ label: 'animedit: ' + (label || 'sửa'),
          do: function () { setAnimTo(anim); },
          undo: function () { setAnimTo(cur); },
          redo: function () { setAnimTo(anim); } });
      } catch (e) { log('ANIMEDIT Core commands lỗi, dùng stack module:', e.message); undoStack.push(cur, label || 'trước sửa'); setAnimTo(anim); }
    } else {
      if (cur) {
        undoStack.push(cur, label || 'trước sửa');
        try { if (A.MOCAPX && A.MOCAPX.pushUndo) A.MOCAPX.pushUndo(cur, 'animedit: ' + (label || '')); } catch (e) { /* phụ */ }
        try {
          if (A.U && A.U.undo && typeof POSE !== 'undefined') {
            var snap = POSE.snapshot(cur, (getSc() || {}).joints || []);
            A.U.undo.push({ anim: cur, snap: snap });
            if (A.U.undo.length > 60) A.U.undo.shift();
            A.U.redo = []; A.U.ver++;
          }
        } catch (e) { /* phụ */ }
      }
      setAnimTo(anim);
    }
    refresh();
  }
  function doUndo() {
    var cmds = coreCmds();
    if (cmds && cmds.canUndo && cmds.canUndo()) {
      var r = cmds.undo();
      if (r.ok) { setText('aeUndoInfo', 'Đã hoàn tác (Core): ' + r.label); status('Đã hoàn tác: ' + r.label); refresh(); return; }
    }
    var cur = getAnim();
    var u = undoStack.undo(cur);
    if (!u.ok) { setText('aeUndoInfo', 'hết lịch sử hoàn tác'); return; }
    setAnimTo(u.anim);
    setText('aeUndoInfo', 'Đã hoàn tác: ' + u.label + ' · còn ' + u.depth + ' bước');
    status('Đã hoàn tác: ' + u.label); refresh();
  }
  function doRedo() {
    var cmds = coreCmds();
    if (cmds && cmds.canRedo && cmds.canRedo()) {
      var r = cmds.redo();
      if (r.ok) { setText('aeUndoInfo', 'Đã làm lại (Core): ' + r.label); status('Đã làm lại: ' + r.label); refresh(); return; }
    }
    var cur = getAnim();
    var r2 = undoStack.redo(cur);
    if (!r2.ok) { setText('aeUndoInfo', 'hết lịch sử làm lại'); return; }
    setAnimTo(r2.anim);
    setText('aeUndoInfo', 'Đã làm lại: ' + r2.label);
    status('Đã làm lại: ' + r2.label); refresh();
  }
  function backToOriginal() {
    if (!originalClip) { status('Chưa có clip gốc để quay lại'); return; }
    applyAnim(K ? originalClip : originalClip, 'về clip gốc');
    setText('aeUndoInfo', 'Đã quay về clip gốc: ' + originalClip.name);
    status('Đã quay về clip gốc (bản sao gốc, không ghi đè file)');
  }

  /* ---------- đọc lựa chọn chung ---------- */
  function readRange() {
    var a = getAnim();
    var n = a ? a.n : 0;
    var f0 = Math.max(0, Math.min(n - 1, Math.round(num('aeF0', 0))));
    var f1 = Math.max(f0, Math.min(n - 1, Math.round(num('aeF1', n - 1))));
    return { f0: f0, f1: f1, n: n };
  }
  function readSel() {
    var part = val('aePart', 'rightArm');
    var axis = val('aeAxis', 'x');
    return { part: part, axis: axis };
  }
  /* chạy 1 phép sửa qua ANIMEDIT.applyEdit (clone + undo-stack của module).
     Khi Core có: applyEdit KHÔNG push stack module (undo đi qua Core commands
     ở applyAnim) để khỏi ghi trùng 2 đường. Khi Core chưa có: applyAnim sẽ
     push 1 lần vào stack module — nên ở đây cũng truyền null để khỏi push
     trùng (trước đây mỗi lần sửa push 2 lần, depth hiển thị sai). */
  function runEdit(label, fn) {
    var sc = getSc(), a = getAnim();
    if (!sc || !a) { status('Chưa có rig / clip'); return null; }
    if (!originalClip) { originalClip = a; undoStack.setBase(a); }
    try {
      lastBefore = a;
      var res = K.applyEdit(sc, a, fn, label, null);
      lastAfter = res.anim; lastResult = res;
      applyAnim(res.anim, label);
      /* detail theo loại kết quả: range edit có inRangeErrDeg/outRangeMaxDeg;
         tween có endsDeltaDeg/interiorMaxDeltaDeg — trước đây dùng chung 1 mẫu
         nên status tween hiện "undefined°" (thấy trên ảnh trang đầy đủ). */
      var detail = '';
      if (res.measured) {
        var m = res.measured;
        if (typeof m.inRangeErrDeg === 'number') detail = ' · sai số trong dải ' + m.inRangeErrDeg + '° · ngoài dải ' + m.outRangeMaxDeg + '°';
        else if (typeof m.endsDeltaDeg === 'number') detail = ' · đầu mút lệch ' + m.endsDeltaDeg + '° · trong đoạn lệch tối đa ' + m.interiorMaxDeltaDeg + '°';
      }
      status(label + ' — xong' + detail);
      log('ANIMEDIT: ' + label + (detail || ''));
      drawGraph();
      return res;
    } catch (e) { log('ANIMEDIT lỗi:', e.message); status('Lỗi: ' + e.message); return null; }
  }

  /* ---------- ghost frames (vẽ vào VIEW.overlay.lines, mẫu 106) ---------- */
  var ghostAdded = [];
  function clearGhost() {
    var ov = A.VIEW && A.VIEW.overlay;
    if (ov && ghostAdded.length) {
      ov.lines = ov.lines.filter(function (l) { return ghostAdded.indexOf(l) < 0; });
    }
    ghostAdded = [];
  }
  function drawGhost() {
    clearGhost();
    var on = $('aeGhostOn');
    if (!on || !on.checked) return;
    var sc = getSc(), a = getAnim();
    var ov = A.VIEW && A.VIEW.overlay;
    if (!ov) { status('Viewport chưa sẵn sàng (cần VIEW.overlay) — bóng chưa vẽ được'); return; }
    if (!sc || !a) return;
    var f = Math.round((A.S && A.S.frame) || 0);
    try {
      var g = K.ghostFrames(sc, a, f, { before: num('aeGhostB', 2), after: num('aeGhostA', 2), step: num('aeGhostStep', 5) });
      var lines = K.ghostLines(sc, g.ghosts);
      lines.forEach(function (l) { ov.lines.push(l); ghostAdded.push(l); });
      status('Ghost frames: ' + g.count + ' bóng quanh frame ' + f + ' (' + g.via + ') — xanh = trước, cam = sau');
      log('ANIMEDIT ghost: ' + g.count + ' bóng @f' + f);
    } catch (e) { log('ANIMEDIT ghost lỗi:', e.message); status('Lỗi ghost: ' + e.message); }
  }

  /* ---------- đồ thị trước/sau (canvas 2D) ---------- */
  function drawGraph() {
    var cv = $('aeGraph'); if (!cv) return;
    var g = cv.getContext('2d'); if (!g) return;
    var sc = getSc();
    var W = cv.width = cv.clientWidth || 640, H = cv.height = 160;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#0d1117'; g.fillRect(0, 0, W, H);
    if (!sc || !lastBefore || !lastAfter) {
      g.fillStyle = '#8a93a6'; g.font = '12px sans-serif';
      g.fillText('Chưa có phép sửa nào — đồ thị trước/sau sẽ vẽ ở đây.', 10, 24);
      return;
    }
    var jName = val('aeGraphJoint', '');
    var j = sc.nodes.findIndex(function (n) { return n.name === jName; });
    if (j < 0) j = (K.resolveJoints(sc, readSel().part) || [])[0];
    if (j == null || j < 0) return;
    var axis = { x: 0, y: 1, z: 2 }[val('aeAxis', 'x')] || 0;
    var sB = K.eulerSeries(sc, lastBefore, j), sA = K.eulerSeries(sc, lastAfter, j);
    var n = Math.max(sB.length, sA.length);
    var lo = Infinity, hi = -Infinity;
    [sB, sA].forEach(function (s) { s.forEach(function (e) { lo = Math.min(lo, e[axis]); hi = Math.max(hi, e[axis]); }); });
    if (!isFinite(lo)) return;
    if (hi - lo < 1e-6) { hi = lo + 1; }
    var pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
    var X = function (k) { return 8 + (W - 16) * k / Math.max(1, n - 1); };
    var Y = function (v) { return H - 10 - (H - 20) * (v - lo) / (hi - lo); };
    var rg = readRange();
    g.fillStyle = 'rgba(74,144,226,0.12)';
    g.fillRect(X(rg.f0), 0, X(rg.f1) - X(rg.f0), H);
    g.strokeStyle = '#2a3140'; g.beginPath(); g.moveTo(0, Y(0)); g.lineTo(W, Y(0)); g.stroke();
    var line = function (s, color) {
      g.strokeStyle = color; g.lineWidth = 1.5; g.beginPath();
      s.forEach(function (e, k) { if (k === 0) g.moveTo(X(k), Y(e[axis])); else g.lineTo(X(k), Y(e[axis])); });
      g.stroke(); g.lineWidth = 1;
    };
    line(sB, '#8a93a6'); line(sA, '#f5a623');
    g.fillStyle = '#8a93a6'; g.font = '11px sans-serif';
    g.fillText('— trước (xám)   — sau (cam) · ' + sc.nodes[j].name + ' · trục ' + 'XYZ'[axis] + ' (°) · vùng tô = dải frame', 10, 26);
    g.fillText(hi.toFixed(1) + '°', 4, 12);
    g.fillText(lo.toFixed(1) + '°', 4, H - 4);
  }

  /* ---------- dựng panel ---------- */
  function panelHTML() {
    var parts = [['rightArm', 'Tay phải'], ['leftArm', 'Tay trái'], ['rightLeg', 'Chân phải'],
      ['leftLeg', 'Chân trái'], ['head', 'Đầu / cổ'], ['torso', 'Thân (hông + cột sống)'], ['all', 'Toàn thân']];
    var partOpts = parts.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === 'rightArm' ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('');
    return '' +
    '<style>#' + PANEL_ID + ' .aerow{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0}' +
    '#' + PANEL_ID + ' label{min-width:86px;color:var(--mut,#8a93a6)}' +
    '#' + PANEL_ID + ' input[type=number]{max-width:74px}' +
    '#' + PANEL_ID + ' select{max-width:170px}' +
    '#' + PANEL_ID + ' canvas{display:block;background:#0d1117;border:1px solid var(--line,#2a3140);border-radius:6px;width:100%}' +
    '#' + PANEL_ID + ' h4{margin:10px 0 2px;font-size:12.5px}' +
    '#' + PANEL_ID + ' .aesec{border-top:1px solid var(--line,#2a3140);padding-top:4px}' +
    '</style>' +
    '<div class="row"><b>✂️ Sửa Animation</b><span class="note">module 157/158 — Đội 6</span>' +
    '<span style="flex:1"></span><span class="mono" id="aeClipInfo">—</span></div>' +
    '<div class="note">Mọi phép sửa tạo <b>bản sao mới</b> — clip gốc <b>không bị ghi đè</b>. Có Hoàn tác / Làm lại ' +
    '(tối đa 50 bước). Clip sinh ra là procedural, ghi rõ.</div>' +
    '<div class="aerow"><button class="btn sec" id="aeUndo">↩ Hoàn tác</button>' +
    '<button class="btn sec" id="aeRedo">↪ Làm lại</button>' +
    '<button class="btn sec" id="aeOrig">Về clip gốc</button>' +
    '<span class="mono" id="aeUndoInfo"></span></div>' +

    '<div class="aesec"><h4>1 · Sửa nhiều frame cùng lúc</h4>' +
    '<div class="aerow"><label>Dải frame</label><input type="number" id="aeF0" value="0" min="0"> → ' +
    '<input type="number" id="aeF1" value="20" min="0"><span class="note" id="aeRangeInfo"></span></div>' +
    '<div class="aerow"><label>Bộ phận</label><select id="aePart">' + partOpts + '</select>' +
    '<label>Trục</label><select id="aeAxis"><option value="x" selected>X</option><option value="y">Y</option>' +
    '<option value="z">Z</option><option value="all">Cả 3 trục</option></select></div>' +
    '<div class="aerow"><label>Dời (độ)</label><input type="number" id="aeDeg" value="10" step="1">' +
    '<button class="btn" id="aeDoOffset">Áp offset cho dải frame</button></div>' +
    '<div class="aerow"><label>Scale biên độ</label><input type="number" id="aeFactor" value="1.5" step="0.1" min="0">' +
    '<button class="btn sec" id="aeDoScale">Scale biên độ (quanh tư thế nghỉ)</button></div>' +
    '<div class="aerow"><label>Đặt giá trị (°)</label><input type="number" id="aeSetVal" value="0" step="1">' +
    '<button class="btn sec" id="aeDoSet">Đặt giá trị cho dải frame</button></div></div>' +

    '<div class="aesec"><h4>2 · Thời gian &amp; tốc độ phát</h4>' +
    '<div class="aerow"><label>Retime ×</label><input type="number" id="aeRetime" value="1.5" step="0.1" min="0.1">' +
    '<button class="btn" id="aeDoRetime">Kéo giãn / nén thời gian</button>' +
    '<span class="mono" id="aeRetimeInfo"></span></div>' +
    '<div class="aerow"><label>Tốc độ phát</label><select id="aeSpeed"><option value="0.25">¼× (chậm)</option>' +
    '<option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2× (nhanh)</option></select>' +
    '<button class="btn sec" id="aeDoSpeed">Áp tốc độ phát</button>' +
    '<span class="mono" id="aeSpeedInfo"></span></div></div>' +

    '<div class="aesec"><h4>3 · Độ mượt (làm mượt clip)</h4>' +
    '<div class="aerow"><label>Bộ lọc</label><select id="aeFilter">' +
    '<option value="savitzky-golay" selected>Savitzky–Golay w5</option>' +
    '<option value="savitzky-golay-7">Savitzky–Golay w7</option>' +
    '<option value="one-euro">One Euro</option><option value="kalman">Kalman</option>' +
    '<option value="gaussian">Gaussian σ=1.5</option></select>' +
    '<button class="btn" id="aeDoSmooth">Làm mượt clip</button></div>' +
    '<div class="aerow"><span class="mono" id="aeSmoothInfo">Chưa làm mượt.</span></div></div>' +

    '<div class="aesec"><h4>4 · Sửa từng bộ phận độc lập</h4>' +
    '<div class="aerow"><span class="note">Các nút ở mục 1 đã chỉ sửa đúng bộ phận đã chọn. ' +
    'Nút dưới kiểm tra: sửa tay phải thì các khớp khác lệch tối đa bao nhiêu (phải = 0°).</span></div>' +
    '<div class="aerow"><button class="btn sec" id="aeCheckIso">Kiểm tra cô lập bộ phận</button>' +
    '<span class="mono" id="aeIsoInfo"></span></div></div>' +

    '<div class="aesec"><h4>5 · Tween Machine — sinh frame ở giữa 2 tư thế (§4C)</h4>' +
    '<div class="aerow"><label>Từ frame</label><input type="number" id="aeTwF0" value="0" min="0">' +
    '<label>đến frame</label><input type="number" id="aeTwF1" value="20" min="0">' +
    '<label>Easing</label><select id="aeTwMode"><option value="smooth" selected>Mượt (smoothstep)</option>' +
    '<option value="linear">Tuyến tính</option><option value="easeIn">Ease In</option>' +
    '<option value="easeOut">Ease Out</option></select></div>' +
    '<div class="aerow"><button class="btn" id="aeDoTween">Sinh frame giữa (procedural — slerp/lerp)</button>' +
    '<span class="mono" id="aeTweenInfo"></span></div>' +
    '<div class="aerow"><span class="note">Chỉ viết lại frame trong khoảng; 2 tư thế đầu mút giữ nguyên. ' +
    'Bộ phận áp dụng = bộ phận đã chọn ở mục 1.</span></div></div>' +

    '<div class="aesec"><h4>6 · Ghost Frames / Onion Skin (§4C)</h4>' +
    '<div class="aerow"><label><input type="checkbox" id="aeGhostOn"> Hiện bóng các frame trước/sau</label>' +
    '<label>Trước</label><input type="number" id="aeGhostB" value="2" min="0" max="4">' +
    '<label>Sau</label><input type="number" id="aeGhostA" value="2" min="0" max="4">' +
    '<label>Bước</label><input type="number" id="aeGhostStep" value="5" min="1" max="10">' +
    '<button class="btn sec" id="aeGhostApply">Vẽ lại bóng</button></div>' +
    '<div class="aerow"><span class="note">Xanh = frame trước, cam = frame sau (mờ dần theo khoảng cách). ' +
    'Vẽ vào viewport qua VIEW.overlay.lines — cần viewport sẵn sàng.</span></div></div>' +

    '<div class="aesec"><h4>Đồ thị trước / sau</h4>' +
    '<div class="aerow"><label>Khớp vẽ</label><select id="aeGraphJoint"></select>' +
    '<button class="btn sec" id="aeRedraw">Vẽ lại</button></div>' +
    '<canvas id="aeGraph" height="160"></canvas></div>' +
    '<div class="aerow"><span class="note" id="aeNote">—</span></div>';
  }

  function refresh() {
    var sc = getSc(), a = getAnim();
    setText('aeClipInfo', a ? (esc(a.name) + ' · ' + a.n + 'f @' + a.fps + 'fps · ' + (a.n / a.fps).toFixed(2) + ' s') : '— chưa có clip');
    var rg = readRange();
    setText('aeRangeInfo', a ? ('clip ' + a.n + ' frame · đang chọn ' + (rg.f1 - rg.f0 + 1) + ' frame') : '');
    var sel = $('aeGraphJoint');
    if (sel && sc) {
      var cur = sel.value;
      var js = K.resolveJoints(sc, readSel().part);
      sel.innerHTML = js.map(function (j) { return '<option value="' + esc(sc.nodes[j].name) + '">' + esc(sc.nodes[j].name) + '</option>'; }).join('');
      if (cur) sel.value = cur;
    }
    var cmds = coreCmds();
    if (cmds && cmds.depth) {
      var d = cmds.depth();
      setText('aeUndoInfo', 'Hoàn tác (Core): ' + d.undo + ' bước · Làm lại: ' + d.redo + ' bước');
    } else {
      setText('aeUndoInfo', 'Hoàn tác: ' + undoStack.depth + ' bước · Làm lại: ' + undoStack.redoDepth + ' bước');
    }
  }

  function bind() {
    $('aeUndo').onclick = doUndo;
    $('aeRedo').onclick = doRedo;
    $('aeOrig').onclick = backToOriginal;
    $('aeDoOffset').onclick = function () {
      var rg = readRange(), s = readSel();
      runEdit('Offset ' + s.part + ' ' + num('aeDeg', 10) + '° [' + rg.f0 + '–' + rg.f1 + ']',
        function (sc, a) { return K.rangeOffset(sc, a, { part: s.part, f0: rg.f0, f1: rg.f1, axis: s.axis, degrees: num('aeDeg', 10) }); });
    };
    $('aeDoScale').onclick = function () {
      var rg = readRange(), s = readSel();
      runEdit('Scale ' + s.part + ' ×' + num('aeFactor', 1.5) + ' [' + rg.f0 + '–' + rg.f1 + ']',
        function (sc, a) { return K.rangeScale(sc, a, { part: s.part, f0: rg.f0, f1: rg.f1, axis: s.axis, factor: num('aeFactor', 1.5) }); });
    };
    $('aeDoSet').onclick = function () {
      var rg = readRange(), s = readSel();
      runEdit('Đặt ' + s.part + ' = ' + num('aeSetVal', 0) + '° [' + rg.f0 + '–' + rg.f1 + ']',
        function (sc, a) { return K.rangeSet(sc, a, { part: s.part, f0: rg.f0, f1: rg.f1, axis: s.axis, value: num('aeSetVal', 0) }); });
    };
    $('aeDoRetime').onclick = function () {
      var sc = getSc(), a = getAnim();
      if (!sc || !a) { status('Chưa có rig / clip'); return; }
      if (!originalClip) { originalClip = a; undoStack.setBase(a); }
      var f = num('aeRetime', 1.5);
      try {
        lastBefore = a;
        var res = K.applyEdit(sc, a, function (s2, a2) { return K.retimeClip(s2, a2, f); }, 'Retime ×' + f, null);
        lastAfter = res.anim; lastResult = res;
        applyAnim(res.anim, 'Retime ×' + f);
        setText('aeRetimeInfo', res.nBefore + 'f → ' + res.nAfter + 'f · ' + res.durBeforeS + ' s → ' + res.durAfterS + ' s · lệch pha tối đa ' + res.phase.maxDeg + '°');
        status('Retime ×' + f + ': ' + res.nBefore + 'f → ' + res.nAfter + 'f, lệch pha tối đa ' + res.phase.maxDeg + '°');
        log('ANIMEDIT retime ×' + f + ': ' + JSON.stringify(res.phase));
        drawGraph();
      } catch (e) { log('ANIMEDIT lỗi:', e.message); status('Lỗi: ' + e.message); }
    };
    $('aeDoSpeed').onclick = function () {
      var a = getAnim();
      if (!a) { status('Chưa có clip'); return; }
      var sp = parseFloat(val('aeSpeed', '1')) || 1;
      var rows = K.playbackDurations(a, [1, sp]);
      var d1 = rows[0], d2 = rows[1];
      setText('aeSpeedInfo', '1×: ' + d1.durationMeasuredS + ' s · ' + sp + '×: ' + d2.durationMeasuredS + ' s (đo bằng tick transport)');
      var sel = $('speed');
      if (sel) { sel.value = String(sp); try { sel.dispatchEvent(new Event('change')); } catch (e) { /* cũ */ } }
      if (A.S) A.S.speed = sp;
      status('Tốc độ phát ' + sp + '× — thời lượng ' + d2.durationMeasuredS + ' s (gốc ' + d1.durationMeasuredS + ' s)');
      log('ANIMEDIT speed ' + sp + '×: ' + d2.durationMeasuredS + ' s vs 1× ' + d1.durationMeasuredS + ' s');
    };
    $('aeDoSmooth').onclick = function () {
      var sc = getSc(), a = getAnim();
      if (!sc || !a) { status('Chưa có rig / clip'); return; }
      if (!originalClip) { originalClip = a; undoStack.setBase(a); }
      var f = val('aeFilter', 'savitzky-golay');
      try {
        lastBefore = a;
        var res = K.applyEdit(sc, a, function (s2, a2) { return K.smoothClip(s2, a2, f, {}); }, 'Làm mượt ' + f, null);
        lastAfter = res.anim; lastResult = res;
        applyAnim(res.anim, 'Làm mượt ' + f);
        var warn = res.deltaPct < 0 ? ' — ⚠️ jitter TĂNG, cân nhắc hoàn tác' : '';
        setText('aeSmoothInfo', 'Jitter trước ' + res.before.meanDegPerFrame + ' °/frame → sau ' + res.after.meanDegPerFrame +
          ' °/frame (' + (res.deltaPct >= 0 ? 'giảm ' : 'tăng ') + Math.abs(res.deltaPct) + '%) · qua ' + res.via + warn);
        status('Làm mượt ' + f + ': jitter ' + res.before.meanDegPerFrame + ' → ' + res.after.meanDegPerFrame + ' °/frame' + warn);
        log('ANIMEDIT smooth ' + f + ': ' + JSON.stringify(res.before) + ' → ' + JSON.stringify(res.after));
        drawGraph();
      } catch (e) { log('ANIMEDIT lỗi:', e.message); status('Lỗi: ' + e.message); }
    };
    $('aeCheckIso').onclick = function () {
      var sc = getSc(), a = getAnim();
      if (!sc || !a || !lastBefore || !lastAfter) { status('Chưa có phép sửa nào để kiểm'); return; }
      var s = readSel();
      var js = K.resolveJoints(sc, s.part);
      var iso = K.verifyIsolation(sc, lastBefore, lastAfter, js);
      setText('aeIsoInfo', 'Bộ phận ' + s.part + ' (' + js.length + ' khớp) · khớp ngoài lệch tối đa ' + iso.maxDeg + '°' +
        (iso.pass ? ' — ✅ cô lập đúng' : ' — ❌ CÓ LỆCH, xem lại'));
      status('Kiểm cô lập: khớp ngoài ' + s.part + ' lệch tối đa ' + iso.maxDeg + '°');
      log('ANIMEDIT isolation ' + s.part + ': ' + JSON.stringify(iso));
    };
    $('aeRedraw').onclick = drawGraph;
    $('aeDoTween').onclick = function () {
      var s = readSel();
      var f0 = Math.round(num('aeTwF0', 0)), f1 = Math.round(num('aeTwF1', 20));
      var mode = val('aeTwMode', 'smooth');
      var res = runEdit('Tween ' + s.part + ' [' + f0 + '–' + f1 + '] ' + mode,
        function (sc, a) { return K.tweenRange(sc, a, { f0: f0, f1: f1, mode: mode, part: s.part }); });
      if (res) setText('aeTweenInfo', 'Đầu mút lệch ' + res.measured.endsDeltaDeg + '° · trong đoạn lệch tối đa ' +
        res.measured.interiorMaxDeltaDeg + '° · ' + res.joints + ' khớp');
    };
    $('aeGhostOn').onchange = drawGhost;
    $('aeGhostApply').onclick = drawGhost;
    $('aeGhostB').onchange = drawGhost;
    $('aeGhostA').onchange = drawGhost;
    $('aeGhostStep').onchange = drawGhost;
    $('aePart').onchange = refresh;
    $('aeAxis').onchange = drawGraph;
    $('aeF0').onchange = function () { refresh(); drawGraph(); };
    $('aeF1').onchange = function () { refresh(); drawGraph(); };
    $('aeGraphJoint').onchange = drawGraph;
    if (A.S && A.S.onAnim) A.S.onAnim.push(function () { refresh(); drawGraph(); });
  }

  /* ---------- mount ---------- */
  function mount(el, ctxIn) {
    if (ctxIn) ctx = ctxIn;
    var host = el;
    if (!host) host = document.getElementById('animeditMount');
    if (host) {
      var pane = document.createElement('div');
      pane.id = PANEL_ID;
      pane.innerHTML = panelHTML();
      host.appendChild(pane);
      bind(); refresh(); drawGraph();
      return pane;
    }
    var tabs = document.getElementById('tabs');
    if (tabs) {
      var btn = document.createElement('button');
      btn.setAttribute('data-t', 'animedit');
      btn.textContent = TAB_LABEL;
      var helpBtn = tabs.querySelector('button[data-t="help"]');
      tabs.insertBefore(btn, helpBtn || null);
      var panes = document.getElementById('panes') || tabs.parentNode;
      var pane2 = document.createElement('div');
      pane2.id = PANEL_ID;
      pane2.className = 'pane';
      pane2.innerHTML = panelHTML();
      panes.appendChild(pane2);
      /* tab chuyển như các tab sẵn có: bấm tab hiện pane, ẩn pane khác */
      /* LAYOUT-FIX 2026-12-06: KHÔNG đặt inline display trên .pane — class .on
         của hệ tab chung (12_ui.js + 00_shell.css:31 .pane.on) mới là công tắc
         hiển thị (xem 152_ui_autopose_fingers.js:68). Inline display:none đè
         class .on nên bấm tab khác pane vẫn ẩn (đầu độc toàn bộ hệ tab). */
      btn.addEventListener('click', function () {
        var bs = tabs.querySelectorAll('button');
        for (var k = 0; k < bs.length; k++) bs[k].classList.remove('on');
        btn.classList.add('on');
        refresh(); drawGraph();
      });
      bind(); refresh();
      return pane2;
    }
    var fallback = document.createElement('div');
    fallback.id = PANEL_ID;
    fallback.innerHTML = panelHTML();
    document.body.appendChild(fallback);
    bind(); refresh(); drawGraph();
    return fallback;
  }
  function unmount() {
    clearGhost();
    var el = document.getElementById(PANEL_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    var btn = document.querySelector('button[data-t="animedit"]');
    if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
  }

  /* Tự gắn khi nạp (sau 12_ui.js): #animeditMount ưu tiên, rồi #tabs. */
  try { mount(null, {}); } catch (e) { if (A.log) A.log('ANIMEDIT_UI mount lỗi:', e.message); }

  window.ANIMEDIT_UI = {
    mount: mount, unmount: unmount, PANEL_ID: PANEL_ID, TAB_LABEL: TAB_LABEL,
    refresh: refresh, drawGraph: drawGraph, drawGhost: drawGhost, clearGhost: clearGhost,
    undoStack: undoStack,
    getLastResult: function () { return lastResult; },
    getOriginal: function () { return originalClip; }
  };
})();
