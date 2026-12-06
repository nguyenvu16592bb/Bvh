"use strict";
/* ===================================================================================
   300_ui_image_pose.js — UI IMAGE-TO-POSE (Đội 6), tab Pose (#p-pose).
   IIFE, tự mount panel #imgposebox vào #p-pose lúc khởi tạo (KHÔNG sửa shell,
   KHÔNG sửa CaRong.html). Logic ở 299_image_pose.js (window.BVHAPP.IMAGETOPOSE).

   Panel "Image-to-Pose": trạng thái estimator NOT_CONNECTED + kiểm tra kết nối
   thật; import PNG/JPG/WebP (đọc magic bytes thật); chọn pose trong thư viện
   cho từng ảnh (manual-library-match — KHÔNG bịa pose từ ảnh); chuỗi pose →
   clip procedural; chuyển động giữa 2 pose; Pose Editor AI (mirror/symmetry/
   complete/correct/vary/refine/constrain/transfer/blend); so sánh pose với
   animation hiện tại. Nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(function () {
  var A = window.BVHAPP, S = A ? A.S : null;
  var $ = function (id) { return document.getElementById(id); };
  if (!A || !A.IMAGETOPOSE || !$('p-pose')) return;
  var K = A.IMAGETOPOSE;
  var PL = A.POSELIB || null;
  var log = A.log, status = A.status;
  var esc = A.esc || function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };

  var state = { images: [], matched: [], lib: null, selPoseId: null, selPoseA: null, selPoseB: null, lastClip: null };

  function needSc() { var sc = S.target; if (!sc) { status('Chưa có nhân vật — nhập GLB/FBX ở tab Nhập / Xuất trước.'); return null; } return sc; }
  function needAnim() { var a = S.anim; if (!a) { status('Chưa có clip đang phát — sinh clip hoặc mở clip trước.'); return null; } return a; }
  function loadLib() {
    if (state.lib) return state.lib;
    var r = K.seedLibrary();
    if (!r.ok) { status('Thư viện pose chưa nạp: ' + (r.missing || []).join('; ')); return null; }
    state.lib = r;
    return r;
  }
  function poseOptions(selId) {
    var lib = loadLib(); if (!lib) return '<option value="">(chưa có thư viện)</option>';
    return lib.poses.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === selId ? ' selected' : '') + '>' + esc(p.name) + ' (' + esc(p.category || '') + ')</option>';
    }).join('');
  }
  function poseById(id) {
    var lib = loadLib(); if (!lib) return null;
    for (var i = 0; i < lib.poses.length; i++) if (lib.poses[i].id === id) return lib.poses[i];
    return null;
  }

  /* ---------- dựng panel ---------- */
  var host = $('p-pose');
  if (host.querySelector('#imgposebox')) return;
  var box = document.createElement('div');
  box.id = 'imgposebox';
  box.innerHTML =
    '<details class="sec" open><summary>Image-to-Pose — §5 (Đội 6)</summary><div>' +
    '<div class="note" id="ipStatus"><b>Pose estimation: NOT CONNECTED</b> — chưa có model AI nào được kết nối (MediaPipe CDN chưa verify được trên VM do proxy tunnel). Ảnh import vào chỉ để <b>user tự chọn pose trong thư viện</b> (manual match) hoặc nội suy procedural — <b>không bịa keypoint/pose từ ảnh</b>.</div>' +
    '<div class="row"><button class="btn" id="ipCheckConn">Kiểm tra kết nối (CDN + model)</button><span id="ipConnOut" style="flex:1;font-size:12px;color:var(--muted,#888)">Chưa kiểm.</span></div>' +
    '<h4>1 · Import ảnh (PNG / JPG / WebP)</h4>' +
    '<div class="row"><input type="file" id="ipFiles" accept=".png,.jpg,.jpeg,.webp" multiple style="flex:1">' +
    '<button class="btn sec" id="ipClear">Xóa danh sách</button></div>' +
    '<div class="note" id="ipImgList">Chưa import ảnh nào.</div>' +
    '<h4>2 · Khớp pose thủ công cho từng ảnh (từ thư viện pose thật)</h4>' +
    '<div class="row"><select id="ipPoseSel" style="flex:1"></select>' +
    '<button class="btn" id="ipMatch">Gán pose cho ảnh đang chọn</button></div>' +
    '<div class="note">Bảng khớp keypoint → xương (hướng dẫn thủ công): vai→upperarm, khuỷu→lowerarm, cổ tay→hand, hông→upperleg, gối→lowerleg, cổ chân→foot, mũi/tai/mắt→head. Góc cơ thể: khuỷu (vai–khuỷu–cổ tay), gối (hông–gối–cổ chân). <b>1 ảnh đơn không đủ thông tin chuyển động 3D</b> (không độ sâu tuyệt đối, không vận tốc) — chỉ cho tư thế tĩnh.</div>' +
    '<div class="note" id="ipMatchList">Chưa gán pose nào.</div>' +
    '<h4>3 · Chuỗi pose → animation (procedural)</h4>' +
    '<div class="row"><label>Frames/pose <input type="number" id="ipFpp" value="15" min="2" max="120" style="width:64px"></label>' +
    '<label>Giữ pose <input type="number" id="ipHold" value="0" min="0" max="120" style="width:64px"> f</label>' +
    '<label>FPS <input type="number" id="ipFps" value="30" min="1" max="120" style="width:64px"></label>' +
    '<button class="btn" id="ipBuildSeq">Tạo clip từ chuỗi pose</button></div>' +
    '<div class="row"><select id="ipPoseA" style="flex:1"></select><select id="ipPoseB" style="flex:1"></select>' +
    '<label>Frames <input type="number" id="ipBlendF" value="30" min="2" max="600" style="width:64px"></label>' +
    '<button class="btn" id="ipBlend">Chuyển động A → B</button></div>' +
    '<h4>4 · Pose Editor AI (procedural trên pose JSON)</h4>' +
    '<div class="row"><select id="ipEditPose" style="flex:1"></select>' +
    '<button class="btn sec" id="ipMirror">Gương</button>' +
    '<button class="btn sec" id="ipSym">Đối xứng?</button>' +
    '<button class="btn sec" id="ipComplete">Hoàn thiện</button>' +
    '<button class="btn sec" id="ipCorrect">Sửa (ROM)</button></div>' +
    '<div class="row"><label>Seed <input type="number" id="ipSeed" value="42" style="width:70px"></label>' +
    '<label>± <input type="number" id="ipAmt" value="5" min="1" max="30" style="width:56px">°</label>' +
    '<button class="btn sec" id="ipVary">Biến thể</button>' +
    '<button class="btn sec" id="ipRefine">Tinh chỉnh</button>' +
    '<button class="btn" id="ipApply">Áp pose lên frame hiện tại</button></div>' +
    '<h4>5 · So sánh pose với animation hiện tại</h4>' +
    '<div class="row"><select id="ipCmpPose" style="flex:1"></select>' +
    '<button class="btn" id="ipCompare">So sánh với clip đang phát</button>' +
    '<button class="btn sec" id="ipJumpBest">Nhảy tới frame giống nhất</button></div>' +
    '<div class="note" id="ipOut">Chưa chạy tác vụ nào. Mọi pose/clip ở đây đều ghi rõ procedural hoặc manual-library-match — không phải AI model thật.</div>' +
    '</div></details>';
  var after = host.querySelector('#poselibbox');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  function refreshPoseSelects() {
    var html = poseOptions(state.selPoseId);
    ['ipPoseSel', 'ipPoseA', 'ipPoseB', 'ipEditPose', 'ipCmpPose'].forEach(function (id) {
      var el = $(id); if (el) el.innerHTML = html;
    });
  }
  function renderImages() {
    var el = $('ipImgList');
    if (!state.images.length) { el.textContent = 'Chưa import ảnh nào.'; return; }
    el.innerHTML = state.images.map(function (im, i) {
      var m = state.matched[i];
      return '<div class="row"><span style="flex:1">' + (i + 1) + ' · ' + esc(im.file) + ' — ' + im.format.toUpperCase() + ' ' +
        (im.width ? im.width + '×' + im.height : '(chưa đọc được kích thước)') + ' · ' + (im.bytes / 1024).toFixed(1) + ' KB' +
        (m ? ' → pose: <b>' + esc(m.poseName) + '</b> (manual-library-match)' : ' → <i>chưa gán pose</i>') + '</span>' +
        '<button class="btn sec" data-selimg="' + i + '">Chọn</button></div>';
    }).join('');
    box.querySelectorAll('[data-selimg]').forEach(function (b) {
      b.onclick = function () { state.selImg = +b.getAttribute('data-selimg'); status('Đã chọn ảnh: ' + state.images[state.selImg].file); };
    });
  }
  function renderMatched() {
    var el = $('ipMatchList');
    if (!state.matched.length) { el.textContent = 'Chưa gán pose nào.'; return; }
    el.textContent = state.matched.map(function (m, i) { return (i + 1) + ' · ' + m.image + ' → ' + m.poseName + ' (manual-library-match)'; }).join('  ·  ');
  }
  function out(t) { $('ipOut').textContent = t; }

  /* ---------- events ---------- */
  $('ipCheckConn').onclick = function () {
    $('ipConnOut').textContent = 'Đang kiểm CDN + model (MOCAPX.checkMediaPipe)…';
    K.checkEstimatorAsync().then(function (r) {
      var txt = r.connected ? ('REACHABLE — ' + (r.reason || '')) : ('NOT CONNECTED — ' + r.reason);
      $('ipConnOut').textContent = txt;
      $('ipStatus').innerHTML = '<b>Pose estimation: ' + esc(r.status) + '</b> — ' + esc(r.reason) + '<br>Hướng dẫn: ' + esc(r.howTo.join(' '));
      out('Kiểm kết nối xong: ' + r.status + (r.asyncCheck ? ' · CDN: ' + (r.asyncCheck.ok ? 'tới được' : (r.asyncCheck.reason || 'không tới được')) : ' · không kiểm CDN được (thiếu MOCAPX)'));
      status('Image-to-Pose: ' + r.status);
      log('IMAGETOPOSE checkEstimator:', r.status);
    });
  };
  $('ipFiles').onchange = function (e) {
    var files = e.target.files;
    if (!files || !files.length) return;
    var pending = files.length;
    Array.prototype.forEach.call(files, function (f) {
      var rd = new FileReader();
      rd.onload = function () {
        var rec = K.importImageRecord(new Uint8Array(rd.result), f.name, {});
        if (rec.ok) { state.images.push(rec); state.matched.push(null); }
        else out('Import lỗi "' + f.name + '": ' + rec.error);
        if (--pending === 0) { renderImages(); status('Đã import ' + state.images.length + ' ảnh (PNG/JPG/WebP).'); }
      };
      rd.onerror = function () { if (--pending === 0) renderImages(); out('Đọc file lỗi: ' + f.name); };
      rd.readAsArrayBuffer(f);
    });
  };
  $('ipClear').onclick = function () { state.images = []; state.matched = []; state.selImg = null; renderImages(); renderMatched(); out('Đã xóa danh sách ảnh.'); };
  $('ipMatch').onclick = function () {
    if (state.selImg == null) { status('Chọn 1 ảnh trong danh sách trước (nút "Chọn").'); return; }
    var pose = poseById($('ipPoseSel').value);
    if (!pose) { status('Chọn 1 pose trong thư viện trước.'); return; }
    var m = K.matchImageManually(state.images[state.selImg], pose.id, state.lib);
    if (!m.ok) { status('Gán lỗi: ' + (m.error || '')); return; }
    state.matched[state.selImg] = m;
    renderImages(); renderMatched();
    out('Đã gán pose "' + m.poseName + '" cho ảnh "' + m.image + '" — method: manual-library-match (user tự chọn, KHÔNG phải model ước lượng).');
    status('Đã gán pose cho ảnh.');
  };
  $('ipBuildSeq').onclick = function () {
    var sc = needSc(); if (!sc) return;
    var list = [];
    state.matched.forEach(function (m) { if (m && m.pose) list.push(m); });
    if (!list.length) { status('Chưa gán pose cho ảnh nào — gán ít nhất 1 pose ở mục 2.'); return; }
    try {
      var r = K.poseToMotion(sc, list, { fps: +$('ipFps').value || 30, framesPerPose: +$('ipFpp').value || 15, holdFrames: +$('ipHold').value || 0, name: 'ImagePoseSeq_' + list.length + 'poses' });
      if (!r.ok) { status('Tạo clip lỗi: ' + (r.missing || []).join('; ')); return; }
      if (!sc.anims) sc.anims = [];
      sc.anims.push(r.anim);
      state.lastClip = r.anim;
      if (typeof A.setAnim === 'function') A.setAnim(r.anim);
      out('Đã tạo clip "' + r.name + '" — ' + r.frames + 'f @ ' + r.fps + 'fps từ ' + r.poses.length + ' pose đã match thủ công (' + r.poses.join(', ') + '). PROCEDURAL (nội suy smoothstep) — không phải mocap từ ảnh.');
      status('Đã tạo clip từ chuỗi pose.');
      log('IMAGETOPOSE poseToMotion:', r.name, r.frames + 'f');
    } catch (e) { log('IMAGETOPOSE lỗi tạo clip:', e.message); status('Lỗi: ' + e.message); }
  };
  $('ipBlend').onclick = function () {
    var sc = needSc(); if (!sc) return;
    var pa = poseById($('ipPoseA').value), pb = poseById($('ipPoseB').value);
    if (!pa || !pb) { status('Chọn đủ 2 pose A và B.'); return; }
    try {
      var r = K.motionBetweenPoses(sc, pa, pb, +$('ipBlendF').value || 30, 30, {});
      if (!r.ok) { status('Lỗi: ' + (r.missing || []).join('; ')); return; }
      if (!sc.anims) sc.anims = [];
      sc.anims.push(r.anim);
      state.lastClip = r.anim;
      if (typeof A.setAnim === 'function') A.setAnim(r.anim);
      out('Chuyển động "' + pa.name + '" → "' + pb.name + '": ' + r.frames + 'f — PROCEDURAL (nội suy smoothstep), không phải motion thật giữa 2 ảnh.');
      status('Đã tạo clip chuyển động A → B.');
    } catch (e) { log('IMAGETOPOSE lỗi blend:', e.message); status('Lỗi: ' + e.message); }
  };
  function editPose(fn, label) {
    var pose = poseById($('ipEditPose').value);
    if (!pose) { status('Chọn 1 pose để sửa.'); return null; }
    var r = fn(pose);
    if (!r || !r.ok) { out(label + ' lỗi: ' + ((r && (r.error || (r.missing || []).join('; '))) || 'không rõ')); return null; }
    return r;
  }
  $('ipMirror').onclick = function () {
    var sc = needSc();
    var r = editPose(function (p) { return K.mirrorPose(p, sc); }, 'Gương');
    if (r) { state.lastEditedPose = r.pose; out('Đã lật gương pose "' + (r.pose.name || '') + '" (' + r.via + '). Dùng nút "Áp pose" để xem lên nhân vật.'); }
  };
  $('ipSym').onclick = function () {
    var r = editPose(function (p) { return K.symmetryReport(p, needSc()); }, 'Đối xứng');
    if (r) out('Đối xứng: maxDelta ' + r.maxDeltaDeg + '° · mean ' + r.meanDeltaDeg + '° → ' + (r.symmetric ? 'ĐỐI XỨNG (≤5°)' : 'KHÔNG đối xứng') + '. Khớp lệch nhất: ' + JSON.stringify(r.perJoint) + '.');
  };
  $('ipComplete').onclick = function () {
    var r = editPose(function (p) { return K.completePose(p, {}); }, 'Hoàn thiện');
    if (r) { state.lastEditedPose = r.pose; out('Đã hoàn thiện pose: điền ' + r.filled.length + ' khớp (' + r.filled.join('; ') + ').'); }
  };
  $('ipCorrect').onclick = function () {
    var r = editPose(function (p) { return K.correctPose(p, { rom: true }); }, 'Sửa ROM');
    if (r) { state.lastEditedPose = r.pose; out('Đã sửa pose: ' + (r.corrections.length ? r.corrections.join('; ') : 'không khớp nào vượt ROM — pose đã đúng.') + ' (ROM heuristic, ghi rõ).'); }
  };
  $('ipVary').onclick = function () {
    var seed = +$('ipSeed').value || 0, amt = +$('ipAmt').value || 5;
    var r = editPose(function (p) { return K.varyPose(p, seed, amt); }, 'Biến thể');
    if (r) { state.lastEditedPose = r.pose; out('Biến thể pose (seed ' + seed + ', ±' + amt + '°) — cùng seed cho cùng kết quả, tái tạo được.'); }
  };
  $('ipRefine').onclick = function () {
    var r = editPose(function (p) { return K.refinePose(p, { deadband: 0.5 }); }, 'Tinh chỉnh');
    if (r) { state.lastEditedPose = r.pose; out('Đã tinh chỉnh pose: ' + r.changed + ' giá trị góc làm tròn/về 0 (deadband 0.5°).'); }
  };
  $('ipApply').onclick = function () {
    var sc = needSc(); if (!sc) return;
    var pose = state.lastEditedPose || poseById($('ipEditPose').value);
    if (!pose) { status('Chưa có pose để áp.'); return; }
    var anim = needAnim(); if (!anim) return;
    try {
      if (typeof A.quickEdit === 'function') {
        A.quickEdit(function (p) {
          var ap = PL ? PL.applyPose(sc, pose, {}) : null;
          if (ap && ap.ok) { p.r = ap.pose.r; p.t = ap.pose.t; }
          return sc.joints;
        }, 'Áp pose Image-to-Pose lên frame hiện tại');
        out('Đã áp pose lên frame hiện tại (qua A.quickEdit, có hoàn tác).');
      } else if (PL && typeof PL.applyPose === 'function') {
        var ap = PL.applyPose(sc, pose, {});
        if (!ap.ok) { out('Áp pose lỗi: ' + (ap.missing || []).join('; ')); return; }
        var POSE = A.POSE;
        var f = S.frame || 0;
        POSE.writeFrame(anim, Math.min(f, anim.n - 1), ap.pose, sc.joints);
        out('Đã áp pose lên frame ' + f + ' (ghi trực tiếp — KHÔNG qua quickEdit nên không có hoàn tác tự động; dùng Undo của tab Pose nếu cần).');
      } else { out('Không áp được: thiếu POSELIB.applyPose.'); return; }
      status('Đã áp pose lên nhân vật.');
    } catch (e) { log('IMAGETOPOSE lỗi áp pose:', e.message); status('Lỗi: ' + e.message); }
  };
  $('ipCompare').onclick = function () {
    var sc = needSc(); if (!sc) return;
    var anim = needAnim(); if (!anim) return;
    var pose = poseById($('ipCmpPose').value);
    if (!pose) { status('Chọn 1 pose để so.'); return; }
    try {
      var r = K.comparePoseToClip(pose, sc, anim, { step: 1 });
      if (!r.ok) { out('So sánh lỗi: ' + (r.missing || r.error || '')); return; }
      state.lastCompare = r;
      out('So pose "' + pose.name + '" với clip "' + r.clip + '" (' + r.scanned + ' frame): giống nhất f' + r.best.frame + ' (score ' + r.best.score + ', maxDelta ' + r.best.maxDeltaDeg + '°) · khác nhất f' + r.worst.frame + ' (score ' + r.worst.score + ').');
      status('So sánh xong — giống nhất frame ' + r.best.frame + '.');
    } catch (e) { log('IMAGETOPOSE lỗi so sánh:', e.message); status('Lỗi: ' + e.message); }
  };
  $('ipJumpBest').onclick = function () {
    if (!state.lastCompare) { status('Bấm "So sánh" trước.'); return; }
    S.frame = state.lastCompare.best.frame;
    var tc = $('tcode'); if (tc) tc.textContent = S.frame + ' / ' + (S.anim ? S.anim.n - 1 : 0);
    status('Đã nhảy tới frame ' + S.frame + ' (giống pose nhất).');
  };

  refreshPoseSelects();
  renderImages();
  window.BVHAPP.IMAGETOPOSEUI = { VERSION: K.VERSION, mountInfo: 'Panel #imgposebox trong pane #p-pose (sau #poselibbox nếu có). Global: window.BVHAPP.IMAGETOPOSEUI.' };
})();
