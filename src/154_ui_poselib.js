"use strict";
/* ===================================================================================
   154_ui_poselib.js — giao diện Thư viện Pose (Đội 4 · vòng AI AutoPosing +
   Animation Editing cho CaRong.html)
   IIFE, append panel #poselibbox vào #p-pose (tab Pose) lúc khởi tạo (KHÔNG sửa
   shell) — cùng pane với panel Cascadeur #czbox (100_ui_cascadeur.js).
   Đội tích hợp có thể gọi BVHAPP.mountPoseLibPanel(el) để gắn vào pane khác.
   Mọi thao tác sửa tư thế đi qua A.quickEdit (1 frame, có hoàn tác) như 100;
   lưu/tải thư viện qua adapter của CORE 117 (IndexedDB/localStorage/memory)
   + xuất/nhập file .pose.json / .poselib.json bằng A.dl / <input type=file>.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? (Chrome cũ).
   =================================================================================== */
(function () {
  var A = window.BVHAPP, S = A ? A.S : null;
  var $ = function (id) { return document.getElementById(id); };
  if (!A || !A.POSELIB) return; // 153 chưa nạp → không gắn gì, xem ghi chú tích hợp
  var K = A.POSELIB;
  var log = A.log, status = A.status;
  var esc = A.esc || function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };

  var lib = K.newLibrary();
  var storageName = '?';
  var loaded = false;
  var previewBackup = null; // {pose: POSE object đã chụp, frame, poseId} — để Khôi phục sau Xem trước
  var selectedId = null; // pose đang chọn (bấm vào tên pose) — dùng cho nút Tạo clip
  var filterCat = 'all';
  var searchQ = '';

  function frameK() { return A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0); }
  function needSc() { var sc = S.target; if (!sc) { status('Chưa có nhân vật — nhập GLB/FBX ở tab Nhập / Xuất trước.'); return null; } return sc; }
  function saveSoon() {
    K.saveLibrary(lib).then(function (r) {
      if (r.ok) { storageName = r.storage; refreshInfo(); }
      else status('Lưu thư viện lỗi: ' + r.error);
    });
  }
  function refreshInfo() {
    var el = $('plInfo');
    if (!el) return;
    var counts = { autopose: 0, hand: 0, custom: 0 };
    lib.poses.forEach(function (p) { if (counts[p.category] != null) counts[p.category]++; });
    el.textContent = 'Thư viện: ' + lib.poses.length + ' pose (' + counts.autopose + ' AutoPosing · ' +
      counts.hand + ' hình tay · ' + counts.custom + ' tự lưu) · lưu ở: ' + storageName +
      (loaded ? '' : ' · đang tải…');
  }
  function roleCount(p) { return p.joints ? Object.keys(p.joints).length : 0; }
  function catLabel(c) { return c === 'autopose' ? 'AutoPosing' : c === 'hand' ? 'Hình tay' : 'Tự lưu'; }

  function renderList() {
    var box = $('plList');
    if (!box) return;
    var items = K.libList(lib, {}).filter(function (p) {
      if (filterCat !== 'all' && p.category !== filterCat) return false;
      if (searchQ) {
        var q = searchQ.toLowerCase();
        if ((p.name + ' ' + (p.note || '')).toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    if (!items.length) {
      box.innerHTML = '<div class="note">Không có pose nào khớp. Thử xóa từ khóa tìm hoặc đổi bộ lọc.</div>';
      return;
    }
    var html = '';
    var sc = S.target;
    for (var i = 0; i < items.length; i++) {
      var p = items[i];
      var thumb = '';
      if (sc && typeof K.thumbnailSVG === 'function') {
        try {
          var th = K.thumbnailSVG(sc, p, { size: 72 });
          if (th.ok) thumb = '<span style="flex:0 0 72px">' + th.svg + '</span>';
        } catch (e) { thumb = ''; }
      }
      html += '<div class="row" data-pose="' + esc(p.id) + '">' + thumb +
        '<span style="flex:1;min-width:120px" data-act="select" title="Bấm để chọn pose này (dùng cho nút Tạo clip)"><b>' + (selectedId === p.id ? '▶ ' : '') + esc(p.name) + '</b> <span class="note">[' + catLabel(p.category) +
        (p.scope === 'hands' ? ' · chỉ tay' : '') + ' · ' + roleCount(p) + ' khớp' +
        (p.hands ? ' · tay ' + esc((p.hands.L || '') + '/' + (p.hands.R || '')) : '') + ']</span>' +
        (p.note ? '<br><span class="note">' + esc(p.note) + '</span>' : '') + '</span>' +
        '<button class="btn sec" data-act="apply">Áp dụng</button>' +
        '<button class="btn sec" data-act="blend">Trộn <span class="plBlendWLab"></span></button>' +
        '<button class="btn sec" data-act="mirror">Gương</button>' +
        '<button class="btn sec" data-act="preview">Xem trước</button>' +
        '<button class="btn sec" data-act="rename">Đổi tên</button>' +
        '<button class="btn sec" data-act="del">Xóa</button></div>';
    }
    box.innerHTML = html;
    refreshInfo();
  }

  /* ---------- áp dụng / xem trước lên nhân vật thật (qua A.quickEdit) ---------- */
  function applyPoseLive(pose, label) {
    var sc = needSc();
    if (!sc) return;
    if (!S.anim) { status('Chưa có clip — bấm "Tạo Idle" ở tab Pose hoặc nhập clip trước.'); return; }
    if (typeof A.quickEdit !== 'function') { status('Chưa có A.quickEdit — đội tích hợp xem ghi chú.'); return; }
    var joints = [];
    var R = (typeof SK !== 'undefined' && SK.roles) ? SK.roles(sc) : {};
    for (var role in (pose.joints || {})) if (R[role] != null) joints.push(R[role]);
    if (R.hips != null && joints.indexOf(R.hips) < 0) joints.push(R.hips);
    if (!joints.length) joints = sc.joints.slice();
    try {
      A.quickEdit(function (p) {
        var r = K.applyPose(sc, pose, { base: p });
        if (!r.ok) { status('Áp pose lỗi: ' + (r.errors || r.missing || []).join('; ')); return joints; }
        p.r = r.pose.r; p.t = r.pose.t;
        if (r.missingRoles && r.missingRoles.length) status(label + ' — thiếu khớp trên rig này: ' + r.missingRoles.join(', '));
        else status(label + ' (' + r.coverage + ')');
        return joints;
      }, label);
    } catch (e) { status('Áp pose lỗi: ' + e.message); log('POSELIB lỗi: ' + e.message); }
  }
  function previewPoseLive(pose) {
    var sc = needSc();
    if (!sc) return;
    if (!S.anim) { status('Chưa có clip — bấm "Tạo Idle" ở tab Pose hoặc nhập clip trước.'); return; }
    // Chụp tư thế hiện tại để khôi phục sau.
    try {
      var cur = (typeof POSE !== 'undefined' && POSE.sample) ? POSE.sample(sc, S.anim, frameK()) : null;
      if (!cur) { status('Không chụp được tư thế hiện tại để xem trước.'); return; }
      previewBackup = { pose: POSE.clone(cur), frame: frameK(), poseId: pose.id };
    } catch (e) { status('Không chụp được tư thế hiện tại: ' + e.message); return; }
    applyPoseLive(pose, 'Đang xem trước pose "' + pose.name + '" — bấm "Khôi phục" để trả lại tư thế cũ');
    var rb = $('plRestore');
    if (rb) rb.style.display = '';
    var out = $('plPreviewOut');
    if (out) {
      var pv = K.previewPose(sc, pose, {});
      out.textContent = pv.ok
        ? 'Xem trước: ' + pose.name + ' · ' + pv.appliedJoints.length + ' khớp đã áp · ' +
          (pv.missingRoles.length ? 'thiếu: ' + pv.missingRoles.join(', ') : 'đủ khớp trên rig này') +
          (pose.hands ? ' · tay L/R: ' + (pose.hands.L || '—') + ' / ' + (pose.hands.R || '—') : '')
        : 'Xem trước lỗi: ' + (pv.errors || pv.missing || []).join('; ');
    }
  }
  function restorePreview() {
    if (!previewBackup) { status('Không có bản xem trước để khôi phục.'); return; }
    var sc = needSc();
    if (!sc || !S.anim) { previewBackup = null; return; }
    var bak = previewBackup;
    try {
      A.quickEdit(function (p) {
        p.r = bak.pose.r.map(function (q) { return q.slice(); });
        p.t = bak.pose.t.map(function (v) { return v.slice(); });
        return sc.joints;
      }, 'Đã khôi phục tư thế trước khi xem trước');
    } catch (e) { status('Khôi phục lỗi: ' + e.message); }
    previewBackup = null;
    var rb = $('plRestore');
    if (rb) rb.style.display = 'none';
    var out = $('plPreviewOut');
    if (out) out.textContent = 'Đã khôi phục tư thế cũ.';
  }

  /* ---------- lưu pose hiện tại ---------- */
  function saveCurrentPose() {
    var sc = needSc();
    if (!sc) return;
    if (!S.anim) { status('Chưa có clip — bấm "Tạo Idle" ở tab Pose hoặc nhập clip trước.'); return; }
    var name = ($('plNewName').value || '').trim() || ('Pose ' + (lib.poses.length + 1));
    try {
      var cur = POSE.sample(sc, S.anim, frameK());
      var cap = K.capturePose(sc, cur, { name: name });
      if (!cap.ok) { status('Chụp pose lỗi: ' + (cap.missing || []).join('; ')); return; }
      var r = K.libAdd(lib, cap.pose);
      if (!r.ok) { status('Lưu pose lỗi: ' + (r.errors || []).join('; ')); return; }
      $('plNewName').value = '';
      saveSoon();
      renderList();
      status('Đã lưu pose "' + name + '" (' + cap.jointsCaptured + ' khớp) vào thư viện.');
      log('POSELIB: lưu pose ' + r.pose.id + ' "' + name + '"');
    } catch (e) { status('Lưu pose lỗi: ' + e.message); log('POSELIB lỗi: ' + e.message); }
  }

  /* ---------- xuất / nhập file ---------- */
  function exportLibraryFile() {
    var ex = K.exportLibrary(lib);
    if (!ex.ok) { status('Xuất thư viện lỗi: ' + (ex.errors || []).join('; ')); return; }
    if (typeof A.dl === 'function') {
      A.dl(ex.json, 'carong-poselib.json', 'application/json');
      status('Đã tải file carong-poselib.json (' + ex.bytes + ' byte, ' + ex.count + ' pose) — mở lại bằng nút "Nhập file" khi cần.');
    } else {
      var blob = new Blob([ex.json], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'carong-poselib.json';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      status('Đã tải file carong-poselib.json (' + ex.bytes + ' byte, ' + ex.count + ' pose).');
    }
  }
  function exportOneFile(pose) {
    var ser = K.serializePose(pose);
    if (!ser.ok) { status('Xuất pose lỗi: ' + (ser.errors || []).join('; ')); return; }
    var fn = 'pose-' + pose.id.replace(/[^A-Za-z0-9_-]+/g, '_') + '.json';
    if (typeof A.dl === 'function') { A.dl(ser.json, fn, 'application/json'); status('Đã tải file ' + fn + ' (' + ser.bytes + ' byte).'); }
    else {
      var blob = new Blob([ser.json], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = fn;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      status('Đã tải file ' + fn + ' (' + ser.bytes + ' byte).');
    }
  }

  /* ---------- gắn panel ---------- */
  function mountPoseLibPanel(host) {
    if (!host || host.querySelector('#poselibbox')) return { ok: false, error: 'đã gắn panel Pose Library hoặc host không hợp lệ' };
    var box = document.createElement('div');
    box.id = 'poselibbox';
    box.innerHTML =
      '<details class="sec" open><summary>Thư viện Pose — lưu / tải / xem trước tư thế (153/154)</summary><div>' +
      '<div class="note"><b>Thư viện pose thật:</b> lưu tư thế hiện tại thành pose JSON (góc khớp theo role, dùng được cho Mixamo/Tripo/CMU), áp lại lên nhân vật, xem trước rồi khôi phục, xuất/nhập file để không mất khi đóng trang. 15 pose mẫu có sẵn lần đầu mở: 5 AutoPosing (đứng/chạy/nhảy/chiến đấu/nhào lộn) + 10 hình tay (theo hand_forms.json). Pose "chỉ tay" chỉ đổi hình tay, giữ nguyên thân.<br>' +
      '<span id="plInfo">Đang tải thư viện…</span></div>' +
      '<h3>Lưu tư thế hiện tại</h3>' +
      '<div class="row"><input id="plNewName" type="text" placeholder="Tên pose, vd: Đấm thẳng phải" style="flex:1;min-width:120px">' +
      '<button class="btn" id="plSaveCur">Lưu pose hiện tại</button></div>' +
      '<div class="note">Lưu frame hiện tại của clip đang mở (góc khớp + vị trí hông). Muốn lưu cả hình tay thì tay phải đang ở hình đó trên nhân vật.</div>' +
      '<h3>Danh sách pose</h3>' +
      '<div class="row"><input id="plSearch" type="text" placeholder="Tìm pose…" style="flex:1;min-width:120px">' +
      '<select id="plFilter"><option value="all">Tất cả</option><option value="autopose">AutoPosing</option><option value="hand">Hình tay</option><option value="custom">Tự lưu</option></select></div>' +
      '<div class="row"><label>Trọng số trộn (nút "Trộn" mỗi pose)</label><input id="plBlendW" type="range" min="0" max="100" value="100" style="flex:1"><span id="plBlendWVal">100%</span></div>' +
      '<div class="note">Thumbnail là stick-figure SVG vẽ từ vị trí khớp thế giới thật của pose (đổi góc khớp là thumbnail đổi theo) — chưa phải ảnh chụp viewport 3D (xem báo cáo POSELIB-REPORT.md).</div>' +
      '<div class="btns"><button class="btn sec" id="plRestore" style="display:none">⟲ Khôi phục tư thế trước khi xem trước</button></div>' +
      '<div class="note" id="plPreviewOut">Chưa xem trước pose nào.</div>' +
      '<div id="plList"><div class="note">Đang tải…</div></div>' +
      '<h3>Xuất / Nhập file</h3>' +
      '<div class="btns"><button class="btn" id="plExport">Tải file thư viện (.poselib.json)</button>' +
      '<label class="file">Nhập file pose / thư viện (.json)<input type="file" id="plImport" accept=".json" hidden></label></div>' +
      '<div class="note">Xuất file để mang pose sang máy khác hoặc giữ lại khi xóa dữ liệu trình duyệt. Nhập được cả file 1 pose (.pose.json) lẫn cả thư viện (.poselib.json); pose trùng id sẽ bị bỏ qua.</div>' +
      '<h3>Clip từ pose / Đo loop (TIMELINE 103)</h3>' +
      '<div class="btns"><button class="btn" id="plToClip">Tạo clip từ pose đã chọn</button>' +
      '<button class="btn" id="plLoop">Đo loop clip hiện tại</button></div>' +
      '<div class="note" id="plClipOut">Chưa tạo clip nào. Bấm vào tên 1 pose để chọn, rồi bấm "Tạo clip từ pose đã chọn" (pose nhiều keyframe → clip nhiều key; pose 1 tư thế → clip 30 frame giữ nguyên tư thế). Đo loop báo cả before (tự nhiên) và after (sau blend cưỡng bức).</div>' +
      '<div class="btns"><button class="btn sec" id="plSelfCheck">Chạy tự kiểm Pose Library</button></div>' +
      '<div class="note" id="plSelfOut">Tự kiểm chạy POSELIB.selfCheck() — seed, validate, round-trip JSON, thêm/đổi tên/xóa, tìm kiếm.</div>' +
      '</div></details>';
    host.appendChild(box);

    $('plSaveCur').onclick = saveCurrentPose;
    $('plSearch').oninput = function () { searchQ = $('plSearch').value || ''; renderList(); };
    $('plFilter').onchange = function () { filterCat = $('plFilter').value || 'all'; renderList(); };
    $('plRestore').onclick = restorePreview;
    $('plBlendW').oninput = function () { $('plBlendWVal').textContent = $('plBlendW').value + '%'; };
    $('plToClip').onclick = function () {
      var pose = selectedId ? K.libGet(lib, selectedId) : null;
      if (!pose) { status('Chưa chọn pose — bấm vào tên 1 pose trong danh sách trước.'); return; }
      var sc = needSc();
      if (!sc) return;
      try {
        var r = K.toClip(sc, pose, { frames: (pose.keyframes && pose.keyframes.length) ? undefined : 30, fps: 30 });
        if (!r.ok) { status('Tạo clip lỗi: ' + (r.errors || r.missing || []).join('; ')); return; }
        if (typeof A.setAnim === 'function') A.setAnim(r.anim);
        $('plClipOut').textContent = 'Đã tạo clip "' + r.anim.name + '" (' + r.anim.n + ' frame, ' + r.keyframes + ' key-pose) qua ' + r.via + ' — đã mở clip này để phát.';
        status('Đã tạo clip từ pose "' + pose.name + '" (' + r.anim.n + 'f).');
        log('POSELIB: toClip ' + pose.id + ' → ' + r.anim.n + 'f');
      } catch (e) { status('Tạo clip lỗi: ' + e.message); }
    };
    $('plLoop').onclick = function () {
      var sc = needSc();
      if (!sc || !S.anim) { status('Chưa có clip để đo loop.'); return; }
      try {
        var r = K.loopCheck(sc, S.anim, {});
        if (!r.ok) { status('Đo loop lỗi: ' + (r.missing || []).join('; ')); return; }
        var fmt = function (x) { return x.worstDeg.toFixed(2) + '° / ' + (x.hipsMm == null ? '—' : x.hipsMm.toFixed(1)) + ' mm'; };
        $('plClipOut').textContent = 'Loop clip "' + S.anim.name + '": BEFORE (tự nhiên) ' + fmt(r.before) + ' — ' + (r.beforeOk ? 'ĐẠT (<2°/<10mm)' : 'CHƯA ĐẠT') +
          ' · AFTER (sau blend cưỡng bức) ' + fmt(r.after) + ' — ' + (r.afterOk ? 'ĐẠT' : 'CHƯA ĐẠT') + '. ' + r.note;
        status('Đo loop: before ' + fmt(r.before) + ' · after ' + fmt(r.after));
        log('POSELIB loop: before ' + fmt(r.before) + ' · after ' + fmt(r.after));
      } catch (e) { status('Đo loop lỗi: ' + e.message); }
    };
    $('plExport').onclick = exportLibraryFile;
    $('plSelfCheck').onclick = function () {
      try {
        var r = K.selfCheck();
        $('plSelfOut').textContent = 'Tự kiểm Pose Library: ' + r.pass + ' PASS / ' + r.fail + ' FAIL. ' +
          r.checks.filter(function (c) { return c.st === 'FAIL'; }).map(function (c) { return c.name + ': ' + c.value; }).join('; ');
        status('Tự kiểm Pose Library: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
        log('POSELIB selfCheck: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
      } catch (e) { $('plSelfOut').textContent = 'Tự kiểm lỗi: ' + e.message; }
    };
    $('plImport').onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var im = K.importLibrary(String(rd.result));
        if (!im.ok) { status('File lỗi: ' + (im.errors || []).join('; ')); return; }
        var mg = K.mergeLibrary(lib, im.library);
        if (!mg.ok) { status('Nhập lỗi: ' + mg.error); return; }
        saveSoon();
        renderList();
        status('Đã nhập file ' + f.name + ': thêm ' + mg.imported + ' pose, bỏ qua ' + mg.skipped + ' pose trùng id (tổng ' + mg.count + ').');
        log('POSELIB: nhập file ' + f.name + ' +' + mg.imported + ' pose');
      };
      rd.onerror = function () { status('Đọc file lỗi'); };
      rd.readAsText(f);
      e.target.value = '';
    };
    $('plList').onclick = function (e) {
      var b = e.target.closest ? e.target.closest('[data-act]') : null;
      if (!b) return;
      var row = b.parentNode;
      while (row && !row.getAttribute('data-pose')) row = row.parentNode;
      if (!row) return;
      var id = row.getAttribute('data-pose');
      var pose = K.libGet(lib, id);
      if (!pose) { status('Không tìm thấy pose.'); return; }
      var act = b.getAttribute('data-act');
      if (act === 'select') { selectedId = id; renderList(); status('Đã chọn pose "' + pose.name + '" — bấm "Tạo clip từ pose đã chọn" để dựng clip.'); return; }
      if (act === 'apply') { previewBackup = null; applyPoseLive(pose, 'Đã áp pose "' + pose.name + '"'); }
      else if (act === 'blend') {
        var sc2 = needSc();
        if (!sc2 || !S.anim) { status('Chưa có nhân vật/clip để trộn pose.'); return; }
        var w = (+$('plBlendW').value || 100) / 100;
        try {
          var cur2 = POSE.sample(sc2, S.anim, frameK());
          var br = K.blendPose(sc2, cur2, pose, w);
          if (!br.ok) { status('Trộn pose lỗi: ' + (br.errors || br.missing || []).join('; ')); return; }
          var js2 = sc2.joints.slice();
          A.quickEdit(function (pp) { pp.r = br.pose.r; pp.t = br.pose.t; return js2; }, 'Đã trộn pose "' + pose.name + '" ' + Math.round(w * 100) + '% vào tư thế hiện tại');
        } catch (e) { status('Trộn pose lỗi: ' + e.message); }
      }
      else if (act === 'mirror') {
        var sc3 = needSc();
        if (!sc3) return;
        try {
          var mr = K.mirrorPoseJson(sc3, pose, {});
          if (!mr.ok) { status('Lật gương lỗi: ' + (mr.errors || mr.missing || []).join('; ')); return; }
          var ar = K.libAdd(lib, mr.pose);
          if (!ar.ok) { status('Lưu pose gương lỗi: ' + (ar.errors || []).join('; ')); return; }
          saveSoon(); renderList();
          status('Đã thêm pose gương "' + mr.pose.name + '" vào thư viện — bấm "Áp dụng" để xem trên nhân vật.');
        } catch (e) { status('Lật gương lỗi: ' + e.message); }
      }
      else if (act === 'preview') { previewPoseLive(pose); }
      else if (act === 'rename') {
        var nn = window.prompt('Đổi tên pose "' + pose.name + '" thành:', pose.name);
        if (nn == null) return;
        var r = K.libRename(lib, id, nn);
        if (r.ok) { saveSoon(); renderList(); status('Đã đổi tên thành "' + r.newName + '".'); }
        else status('Đổi tên lỗi: ' + r.error);
      } else if (act === 'del') {
        if (!window.confirm('Xóa pose "' + pose.name + '" khỏi thư viện?')) return;
        var d = K.libRemove(lib, id);
        if (d.ok) { saveSoon(); renderList(); status('Đã xóa pose "' + pose.name + '".'); }
        else status('Xóa lỗi: ' + d.error);
      } else if (act === 'export') { exportOneFile(pose); }
    };

    // Mở thư viện đã lưu; chưa có thì seed 15 pose mẫu rồi lưu lại.
    K.openLibrary().then(function (r) {
      if (r.ok) {
        lib = r.library; loaded = true; storageName = r.storage;
        refreshInfo(); renderList();
        if (r.seeded) status('Thư viện pose: đã tạo 15 pose mẫu (5 AutoPosing + 10 hình tay), lưu ở ' + r.storage + '.');
        else status('Thư viện pose: đã tải ' + r.count + ' pose từ ' + r.storage + '.');
      } else {
        lib = K.newLibrary(); K.seedLibrary(lib); loaded = true; storageName = 'memory (tạm — lưu trữ lỗi)';
        refreshInfo(); renderList();
        status('Mở thư viện lỗi (' + (r.error || (r.errors || []).join('; ')) + ') — đã seed 15 pose mẫu trong RAM, xuất file để giữ lại.');
      }
    });
    return { ok: true, panel: 'poselibbox' };
  }

  /* ---------- gắn mặc định + expose cho đội tích hợp ---------- */
  A.mountPoseLibPanel = mountPoseLibPanel;
  A.poseLibApply = function (poseId) { var p = K.libGet(lib, poseId); if (p) applyPoseLive(p, 'Đã áp pose "' + p.name + '"'); return !!p; };
  A.poseLibPreview = function (poseId) { var p = K.libGet(lib, poseId); if (p) previewPoseLive(p); return !!p; };
  A.poseLibRestorePreview = restorePreview;
  A.poseLibGet = function () { return lib; };
  var host = $('p-pose');
  if (host) mountPoseLibPanel(host);
})();
