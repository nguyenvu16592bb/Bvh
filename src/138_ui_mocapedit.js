"use strict";
/* ===================================================================================
   138_ui_mocapedit.js — UI panel "🧹 Mocap Cleanup & Multi-Person" (22.8–22.10)
   Đội 18, CaRông / CASCADEUR AI PRO STUDIO. Mọi tính toán qua MOCAPEDIT (137) →
   MOCAPX (107) → CTRL.retarget (14) / FOOTLOCK (90) / CONSTRAINTS2 (94).
   KHÔNG sửa shell: tạo tab + pane bằng JS (mẫu 108_ui_mocap.js).

   CHO ĐỘI TÍCH HỢP (Đội 19):
     · Loader: thêm 2 mục vào NEW_MODULES trong CaRong.html (sau 122):
         { file: "src/137_mocapedit.js", key: "MOCAPEDIT", label: "Mocap Cleanup & Multi-Person" },
         { file: "src/138_ui_mocapedit.js", key: null, label: "UI Mocap Cleanup & Multi-Person" }
       (137 phải nạp TRƯỚC 138; cả hai sau 107_mocap.js / 94_constraints2.js /
       90_footlock.js / 76_mocapsim.js vì 137 tra cứu chúng lúc chạy.)
     · Panel tự gắn khi có sẵn: nếu trang có #tabs (bvh.html) → thêm tab
       "🧹 Mocap Cleanup"; nếu có #mocapeditMount (CaRong) → mount vào đó.
       Nếu cả hai đều chưa có, Đội 19 gọi tay:
         MOCAPEDIT_UI.mount(document.getElementById('mocapeditMount'), {})
     · API: window.MOCAPEDIT_UI = { mount(el, ctx), PANEL_ID: 'p-mocapedit',
       TAB_LABEL: '🧹 Mocap Cleanup', unmount() }
       ctx = { sc, anim } (mặc định lấy A.S.sc / A.S.anim của BVHAPP).
     · Áp dụng clip: thử A.setAnim(anim), không có thì gán A.S.anim = anim.
     · Mobile 390px: chỉ dùng class .row/.btn/.btns/.note/.mono có sẵn của
       00_shell.css, không đặt chiều rộng cố định.
     · Giới hạn ghi rõ trong panel: 2D→3D chỉ là ước tính; ngón tay procedural;
       MediaPipe video → motion ở tab "🎥 Mocap & Retarget" (108), panel này
       không chạy lại pose estimation.
   =================================================================================== */
(function () {
  var A = (typeof window !== 'undefined' && window.BVHAPP) || null;
  var ME = (typeof MOCAPEDIT !== 'undefined') ? MOCAPEDIT : (A && A.MOCAPEDIT) || null;
  if (!A || !ME) return;
  var PANEL_ID = 'p-mocapedit';
  var TAB_LABEL = '🧹 Mocap Cleanup';
  var $ = function (id) { return document.getElementById(id); };
  var ctx = {};
  var undoStack = [];
  var lastClean = null, lastRetarget = null, lastActors = null, lastTrack = null;

  function getSc() { return (ctx.sc) || (A.S && A.S.sc) || null; }
  function getAnim() { return (ctx.anim) || (A.S && A.S.anim) || null; }
  function clipsOf(sc) { return (sc && sc.anims) || []; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function setHTML(id, html) { var el = $(id); if (el) el.innerHTML = html; }
  function setText(id, txt) { var el = $(id); if (el) el.textContent = txt; }
  function applyAnim(anim) {
    if (!anim) return;
    undoStack.push(getAnim());
    try {
      if (A.MOCAPX && A.MOCAPX.pushUndo) A.MOCAPX.pushUndo(getAnim(), 'mocapedit-truoc-ap');
    } catch (e) { /* undo của MOCAPX là phụ — stack local vẫn có */ }
    if (typeof A.setAnim === 'function') A.setAnim(anim);
    else if (A.S) A.S.anim = anim;
    ctx.anim = anim;
    refreshClipSelects();
  }
  function doUndo() {
    var prev = undoStack.pop();
    if (A.MOCAPX && A.MOCAPX.popUndo) { try { var u = A.MOCAPX.popUndo(); if (u && u.anim) prev = u.anim; } catch (e) { /* dùng stack local */ } }
    if (!prev) { setText('meUndoInfo', 'hết lịch sử hoàn tác'); return; }
    if (typeof A.setAnim === 'function') A.setAnim(prev); else if (A.S) A.S.anim = prev;
    ctx.anim = prev;
    setText('meUndoInfo', 'đã hoàn tác về clip "' + esc(prev.name || '') + '"');
    refreshClipSelects();
  }
  function refreshClipSelects() {
    var sc = getSc(), anim = getAnim();
    ['meClip', 'meSrcClip'].forEach(function (id) {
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
    var a = clipsOf(sc)[parseInt(sel.value, 10)];
    return a || getAnim();
  }
  function issueRows(det) {
    if (!det || !det.ok) return '<div class="mono">không đo được: ' + esc((det && det.missing || []).join('; ')) + '</div>';
    var rows = '';
    var order = ['missingJoints', 'badJointPositions', 'jumps', 'flips', 'badBoneRotation', 'foot', 'rootMotion', 'orientation', 'missingFrames', 'occlusion'];
    var labels = { missingJoints: 'Khớp thiếu', badJointPositions: 'Vị trí khớp sai', jumps: 'Nhảy khớp đột ngột', flips: 'Lật skeleton', badBoneRotation: 'Xoay xương sai', foot: 'Chân (trượt/lơ lửng/lún)', rootMotion: 'Root motion bất ổn', orientation: 'Hướng thân sai', missingFrames: 'Frame thiếu/đông cứng', occlusion: 'Occlusion' };
    order.forEach(function (k) {
      var d = det.detectors[k];
      if (!d) return;
      var n = d.total != null ? d.total : d.count;
      rows += '<div>· ' + labels[k] + ': <b>' + n + '</b>' + (d.unavailable ? ' <span class="mono">(' + esc(d.unavailable) + ')</span>' : '') + '</div>';
      (d.issues || []).slice(0, 3).forEach(function (it) {
        rows += '<div class="mono">    ' + esc(it.severity) + ' ' + esc(it.joint || '') + (it.frame != null ? ' @f' + it.frame : '') + ' — ' + esc(it.detail || '') + '</div>';
      });
    });
    return rows;
  }

  function buildPane() {
    var pane = document.createElement('div');
    pane.className = 'pane';
    pane.id = PANEL_ID;
    pane.innerHTML =
      '<h3>🧹 Video Motion Cleanup · Retargeting · Multi-Person (§22.8–22.10)</h3>' +
      '<div class="note">Làm sạch motion từ video (12 loại lỗi, đo trước/sau bằng mm/độ) → retarget delta-from-rest sang nhân vật đích → tách nhiều actor. ' +
      '<b>2D keypoints không cho độ sâu 3D chính xác</b> — pose 3D từ video đơn là ước tính (cần model tái tạo 3D / camera calibration / thêm góc camera mới chắc). ' +
      'Ngón tay là procedural-overlay (MediaPipe Hands mất tay ở đa số frame toàn thân). Video → Motion (MediaPipe) ở tab "🎥 Mocap &amp; Retarget". <b>Idle = đứng thở.</b></div>' +

      '<h3>1 · Video Motion Cleanup — 22.8</h3>' +
      '<div class="row"><label>Clip</label><select id="meClip" style="flex:1"></select>' +
      '<button class="btn sec" id="meRefresh">↻ Nạp lại danh sách</button></div>' +
      '<div class="row"><label>Bộ lọc</label><select id="meFilter" style="flex:1">' +
      '<option value="kalman" selected>Kalman Filter (mặc định)</option>' +
      '<option value="oneeuro">One Euro Filter</option>' +
      '<option value="savitzky-golay">Savitzky-Golay Filter</option>' +
      '<option value="none">Không lọc xoay (chỉ despike + chân + sàn)</option></select>' +
      '<label>Khử trượt</label><select id="meSlide"><option value="hips" selected>Neo chân + bù hông</option><option value="footlock">Khóa chân IK (FOOTLOCK)</option></select></div>' +
      '<div class="row"><label><input type="checkbox" id="meIkPins"> Ghim chân IK theo đoạn chạm (CONSTRAINTS2 pin)</label>' +
      '<label><input type="checkbox" id="meGround" checked> Chiếu xuống sàn</label></div>' +
      '<div class="btns"><button class="btn sec" id="meDetect">🔍 Phát hiện 12 loại lỗi</button>' +
      '<button class="btn" id="meCleanup">✨ Làm sạch (detect → sửa → đo lại)</button>' +
      '<button class="btn sec" id="meApplyClean">✔ Áp dụng clip đã sạch</button>' +
      '<button class="btn sec" id="meUndo">↩ Hoàn tác</button><span class="mono" id="meUndoInfo"></span></div>' +
      '<div id="meDetectOut"></div><div id="meCleanOut"></div>' +

      '<h3>2 · Motion Retargeting — 22.9 (delta-from-rest, lõi CTRL.retarget)</h3>' +
      '<div class="note">Lõi quay là CTRL.retarget (14) — delta-from-rest, cấm công thức rest⁻¹ @ src_world (sai 77–161° ở xương con). Xương đích giữ độ dài nghỉ; chỉ root motion co giãn theo tỉ lệ chân/hông.</div>' +
      '<div class="row"><label>Clip nguồn</label><select id="meSrcClip" style="flex:1"></select>' +
      '<label>Đích</label><span class="mono" id="meTgtName">nhân vật đang mở</span></div>' +
      '<div class="row"><label>Root motion</label><select id="meRoot"><option value="keep" selected>Giữ nguyên</option><option value="inplace">Tại chỗ (in-place)</option><option value="none">Bỏ root motion</option></select>' +
      '<label>Tỉ lệ</label><select id="meProp"><option value="leg" selected>Chân (leg)</option><option value="hip">Hông (hip)</option><option value="none">Không co giãn</option></select>' +
      '<label>Tiếp xúc</label><select id="meContact"><option value="foot" selected>Chân</option><option value="all">Chân + tay</option><option value="none">Không giữ</option></select></div>' +
      '<div class="row"><label>Map tay (JSON {"TênXươngĐích":"TênXươngNguồn"})</label>' +
      '<input type="text" id="meManualMap" placeholder="để trống = tự động" style="flex:1"></div>' +
      '<div class="btns"><button class="btn sec" id="meAlign">📐 Căn khung + bảng map</button>' +
      '<button class="btn" id="meRetarget">🎯 Retarget + đo kiểm</button>' +
      '<button class="btn sec" id="meApplyRt">✔ Áp dụng clip retarget</button></div>' +
      '<div id="meAlignOut"></div><div id="meRtOut"></div>' +

      '<h3>3 · Multi-Person — 22.10</h3>' +
      '<div class="note">Chưa có video nhiều người thật trong dự án nên phần này <b>chưa kiểm được với dữ liệu thật</b>. Nhập detections JSON dạng [{"frame":0,"persons":[{"centroid":[x,y,z]}]}] để thử gán ID; mỗi actor retarget riêng rồi xuất BVH + manifest. Interaction Tracking / Hand-Body Contact / Partner Motion / Group Animation: <b>chưa có</b>.</div>' +
      '<div class="row"><textarea id="meDetections" rows="3" style="flex:1" placeholder=\'[{"frame":0,"persons":[{"centroid":[0.3,1,0]},{"centroid":[-0.4,1,0.5]}]}]\'></textarea></div>' +
      '<div class="btns"><button class="btn sec" id="meTrack">👥 Gán ID actor</button>' +
      '<button class="btn sec" id="meSync">⏱ Timeline đồng bộ</button>' +
      '<button class="btn sec" id="meExportMulti">⬇ Xuất BVH từng actor + manifest</button></div>' +
      '<div id="meMultiOut"></div>';
    return pane;
  }

  function wire(pane) {
    refreshClipSelects();
    var sc0 = getSc();
    if (sc0) setText('meTgtName', sc0.name || 'nhân vật đang mở');
    $('meRefresh').onclick = function () { refreshClipSelects(); var sc = getSc(); if (sc) setText('meTgtName', sc.name || 'nhân vật đang mở'); };
    $('meDetect').onclick = function () {
      var sc = getSc(), anim = clipFromSelect('meClip');
      if (!sc || !anim) { setHTML('meDetectOut', '<div class="mono">chưa có scene/clip</div>'); return; }
      try {
        var det = ME.detectIssues(sc, anim, {});
        setHTML('meDetectOut', '<div class="mono">Clip "' + esc(anim.name) + '" — ' + anim.n + 'f @ ' + anim.fps + 'fps — <b>' + det.totalIssues + ' lỗi</b> · jitter ' +
          det.summary.jitterMeanDegPerFrame + ' °/frame (tệ nhất ' + det.summary.jitterWorstDegPerFrame + '°) · trượt tệ nhất ' +
          det.summary.footSlideWorstMaxRunMm + ' mm</div>' + issueRows(det));
      } catch (e) { setHTML('meDetectOut', '<div class="mono">lỗi: ' + esc(e.message) + '</div>'); }
    };
    $('meCleanup').onclick = function () {
      var sc = getSc(), anim = clipFromSelect('meClip');
      if (!sc || !anim) { setHTML('meCleanOut', '<div class="mono">chưa có scene/clip</div>'); return; }
      try {
        var r = ME.cleanupPipeline(sc, anim, {
          filter: $('meFilter').value, slideMethod: $('meSlide').value,
          ikPins: $('meIkPins').checked, ground: $('meGround').checked });
        lastClean = r;
        var b = r.before.summary, a = r.after.summary;
        setHTML('meCleanOut', '<div class="mono">Làm sạch xong — lỗi: <b>' + r.before.totalIssues + ' → ' + r.after.totalIssues + '</b> · ' +
          'jitter trung bình ' + b.jitterMeanDegPerFrame + ' → ' + a.jitterMeanDegPerFrame + ' °/frame · ' +
          'trượt tệ nhất ' + b.footSlideWorstMaxRunMm + ' → ' + a.footSlideWorstMaxRunMm + ' mm · ' +
          'bước: ' + r.steps.map(function (s) { return s.step; }).join(' → ') + '</div>' + issueRows(r.after));
      } catch (e) { setHTML('meCleanOut', '<div class="mono">lỗi: ' + esc(e.message) + '</div>'); }
    };
    $('meApplyClean').onclick = function () {
      if (!lastClean) { setText('meUndoInfo', 'chưa chạy làm sạch'); return; }
      applyAnim(lastClean.anim);
      setText('meUndoInfo', 'đã áp clip đã sạch "' + esc(lastClean.anim.name) + '"');
    };
    $('meUndo').onclick = doUndo;
    $('meAlign').onclick = function () {
      var sc = getSc(), anim = clipFromSelect('meSrcClip');
      if (!sc || !anim) { setHTML('meAlignOut', '<div class="mono">chưa có scene/clip nguồn</div>'); return; }
      try {
        var bm = ME.buildBoneMap(sc, sc, null);
        var al = ME.alignSkeletons(sc, sc, bm.map);
        setHTML('meAlignOut', '<div class="mono">Map: ' + bm.mapped + '/' + bm.total + ' xương' +
          (bm.missing.length ? ' · thiếu: ' + esc(bm.missing.join(', ')) : '') + '<br>' +
          'Góc hướng nhìn nguồn↔đích: ' + al.frontAngleDeg + '° · tỉ lệ chân ' + al.legRatio + ' · tay ' + al.armRatio + ' · hông ' + al.hipRatio +
          ' · scale root ' + al.scale + '</div>');
      } catch (e) { setHTML('meAlignOut', '<div class="mono">lỗi: ' + esc(e.message) + '</div>'); }
    };
    $('meRetarget').onclick = function () {
      var sc = getSc(), srcAnim = clipFromSelect('meSrcClip');
      if (!sc || !srcAnim) { setHTML('meRtOut', '<div class="mono">chưa có scene/clip nguồn</div>'); return; }
      var manual = null;
      try { var t = $('meManualMap').value.trim(); if (t) manual = JSON.parse(t); } catch (e) { setHTML('meRtOut', '<div class="mono">map tay JSON lỗi: ' + esc(e.message) + '</div>'); return; }
      try {
        var r = ME.retargetPipeline(sc, srcAnim, sc, {
          manualMap: manual, root: $('meRoot').value, proportion: $('meProp').value, contact: $('meContact').value });
        lastRetarget = r;
        if (!r.ok) { setHTML('meRtOut', '<div class="mono">retarget lỗi: ' + esc((r.missing || []).join('; ')) + '</div>'); return; }
        var d = r.retarget.delta, e2 = r.retarget.error;
        setHTML('meRtOut', '<div class="mono">Retarget xong: "' + esc(r.anim.name) + '" ' + r.anim.n + 'f · ' +
          'map ' + r.map.mapped + '/' + r.map.total + ' · delta-fidelity p95 ' + (d ? d.p95Deg : '?') + '° (' + (d ? d.verdict : '?') + ') · ' +
          'hướng xương p95 ' + (e2 ? e2.p95DirDeg : '?') + '° (' + (e2 ? e2.verdict : '?') + ') · ' +
          'trượt chân sau retarget ' + (r.footSlideAfter ? r.footSlideAfter.worstMaxRunMm : '?') + ' mm</div>');
      } catch (e) { setHTML('meRtOut', '<div class="mono">lỗi: ' + esc(e.message) + '</div>'); }
    };
    $('meApplyRt').onclick = function () {
      if (!lastRetarget) { setText('meUndoInfo', 'chưa chạy retarget'); return; }
      applyAnim(lastRetarget.anim);
      setText('meUndoInfo', 'đã áp clip retarget "' + esc(lastRetarget.anim.name) + '"');
    };
    $('meTrack').onclick = function () {
      var dets;
      try { dets = JSON.parse($('meDetections').value); } catch (e) { setHTML('meMultiOut', '<div class="mono">detections JSON lỗi: ' + esc(e.message) + '</div>'); return; }
      try {
        lastTrack = ME.trackActors(dets, {});
        setHTML('meMultiOut', '<div class="mono">Track xong: <b>' + lastTrack.count + ' actor</b> / ' + lastTrack.frames + ' frame — ' +
          lastTrack.actors.map(function (a) { return a.label + ' (' + a.frames.length + 'f)'; }).join(', ') +
          '<br>' + esc(lastTrack.note) + '</div>');
      } catch (e) { setHTML('meMultiOut', '<div class="mono">lỗi: ' + esc(e.message) + '</div>'); }
    };
    $('meSync').onclick = function () {
      if (!lastTrack || !lastRetarget) { setHTML('meMultiOut', '<div class="mono">cần track actor trước và có ít nhất 1 clip retarget (mỗi actor 1 clip)</div>'); return; }
      try {
        var actorAnims = lastTrack.actors.map(function (a) { return { actorId: a.id, label: a.label, anim: lastRetarget.anim }; });
        var tl = ME.syncTimeline(actorAnims, {});
        setHTML('meMultiOut', '<div class="mono">Timeline đồng bộ: ' + tl.frameEnd + ' frame @ ' + tl.fps + ' fps (' + tl.durationSec + ' s) — ' +
          tl.actors.map(function (a) { return a.label + ' offset ' + a.offset + 'f'; }).join(', ') + '</div>');
      } catch (e) { setHTML('meMultiOut', '<div class="mono">lỗi: ' + esc(e.message) + '</div>'); }
    };
    $('meExportMulti').onclick = function () {
      if (!lastTrack || !lastRetarget) { setHTML('meMultiOut', '<div class="mono">cần track actor trước và có ít nhất 1 clip retarget</div>'); return; }
      try {
        var sc = getSc();
        var actorAnims = lastTrack.actors.map(function (a) { return { actorId: a.id, label: a.label, anim: lastRetarget.anim }; });
        var ex = ME.exportActorsMulti(sc, actorAnims, {});
        if (!ex.ok) { setHTML('meMultiOut', '<div class="mono">xuất lỗi: ' + esc((ex.missing || []).join('; ')) + '</div>'); return; }
        var blob = new Blob([JSON.stringify(ex.manifest, null, 2)], { type: 'application/json' });
        var aEl = document.createElement('a');
        aEl.href = URL.createObjectURL(blob);
        aEl.download = 'multiperson-manifest.json';
        aEl.click();
        setTimeout(function () { URL.revokeObjectURL(aEl.href); }, 5000);
        setHTML('meMultiOut', '<div class="mono">Đã xuất ' + ex.files.length + ' BVH actor + manifest (đã tải multiperson-manifest.json). ' +
          'Mỗi BVH tải riêng từ tab Xuất Pro (110) sau khi áp clip của actor đó.</div>');
      } catch (e) { setHTML('meMultiOut', '<div class="mono">lỗi: ' + esc(e.message) + '</div>'); }
    };
  }

  function mount(el, ctxIn) {
    if (ctxIn) ctx = ctxIn;
    if ($(PANEL_ID)) return $(PANEL_ID);
    var pane = buildPane();
    if (el) { el.appendChild(pane); }
    else {
      var tabs = $('tabs');
      if (tabs) {
        var btn = document.createElement('button');
        btn.dataset.t = 'mocapedit';
        btn.textContent = TAB_LABEL;
        var helpBtn = tabs.querySelector('button[data-t="help"]');
        tabs.insertBefore(btn, helpBtn || null);
        var host = $('panes') || tabs.parentNode;
        host.appendChild(pane);
      } else return null;
    }
    try { wire(pane); } catch (e) { if (A.log) A.log('MocapEdit UI wire lỗi: ' + e.message); }
    return pane;
  }
  function unmount() {
    var p = $(PANEL_ID);
    if (p) p.remove();
    var btn = document.querySelector('button[data-t="mocapedit"]');
    if (btn) btn.remove();
  }

  /* Tự gắn: #mocapeditMount (CaRong — Đội 19 đặt) ưu tiên, rồi #tabs (bvh.html). */
  var UI = { mount: mount, unmount: unmount, PANEL_ID: PANEL_ID, TAB_LABEL: TAB_LABEL,
    INTEGRATION: { loaderEntry137: { file: 'src/137_mocapedit.js', key: 'MOCAPEDIT' },
      loaderEntry138: { file: 'src/138_ui_mocapedit.js', key: null } } };
  if (typeof window !== 'undefined') window.MOCAPEDIT_UI = UI;
  try {
    if (document.getElementById('mocapeditMount')) mount(document.getElementById('mocapeditMount'), {});
    else if (document.getElementById('tabs')) mount(null, {});
  } catch (e) { /* Đội 19 gọi mount tay */ }
})();
