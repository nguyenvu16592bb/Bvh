"use strict";
/* ===================================================================================
   244_ui_aigen_image.js — giao diện Image-to-Animation §4 (vòng CASCADEUR AI)
   IIFE, append khối #aigenimgbox vào #p-aigen lúc khởi tạo (Đội 9 tách tab; fallback #p-pose):
   - Upload 1..n ảnh pose tham chiếu (file input, xem trước trên canvas).
   - Người dùng ĐÁNH DẤU landmark thủ công: chọn khớp trong danh sách rồi click
     lên ảnh (tọa độ click → landmark chuẩn hóa 0..1) — KHÔNG có AI phân tích ảnh.
   - Chọn góc nhìn (front/side/back/three-quarter/action/martial arts/sword/jump/
     run/dance) + hướng chuyển động + pose bổ sung (start/end) vì 1 ảnh đơn KHÔNG
     đủ thông tin 3D (ghi rõ ngay trên panel).
   - Nút: Dựng pose từ landmark → So khớp thư viện pose 153 → Ghép sequence →
     motion → Áp pose lên rig (frame 0, có hoàn tác).
   - Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!($('p-aigen') || $('p-pose')) || !A.AIGENIMAGE) return;
  const K = A.AIGENIMAGE, TS = () => S.target;
  const log = A.log, status = A.status;
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };

  const state = {
    images: [], // {name, dataUrl, w, h, view, label, landmarks:{}}
    cur: 0, curJoint: 'shoulder_L', scale: 1,
  };
  const VIEWS = K.VIEW_IDS;

  let optsHtml = '';
  VIEWS.forEach(v => { optsHtml += '<option value="' + v + '">' + (K.VIEW_VI[v] || v) + '</option>'; });
  let jointHtml = '';
  K.LANDMARKS.forEach(j => { jointHtml += '<option value="' + j + '">' + (K.LANDMARK_VI[j] || j) + '</option>'; });

  const box = document.createElement('div');
  box.id = 'aigenimgbox';
  box.innerHTML =
    '<details class="sec" open><summary>Image-to-Animation — Landmark thủ công (Procedural, §4)</summary><div>' +
    '<div class="note"><b>KHÔNG có model AI ảnh nào kết nối.</b> Bạn upload ảnh pose tham chiếu rồi ' +
    '<b>đánh dấu khớp thủ công</b> (click từng khớp trên ảnh) — hệ thống dựng pose từ landmark bạn đánh dấu ' +
    'và so khớp với pose library 153 (procedural, ghi rõ điểm số).<br>' +
    '<b>1 ảnh đơn KHÔNG đủ thông tin 3D:</b> góc xoay theo chiều sâu là ước lượng theo góc nhìn bạn chọn, ' +
    'không phải đo thật. Muốn motion 3D đúng hơn: chụp thêm ảnh góc khác, hoặc chỉ định rõ hướng chuyển động ' +
    'và pose bắt đầu/kết thúc bên dưới. Tay/ngón không có trong 17 landmark (chỉ tới cổ tay).</div>' +
    '<div class="row"><label>Ảnh pose tham chiếu</label><input id="agimFile" type="file" accept="image/*" multiple style="flex:1;min-width:160px"></div>' +
    '<div class="row"><label>Góc nhìn ảnh</label><select id="agimView" style="flex:1;min-width:160px">' + optsHtml + '</select></div>' +
    '<div class="row"><label>Hướng chuyển động</label><select id="agimDir" style="flex:1;min-width:120px">' +
    '<option value="forward">Về phía trước</option><option value="back">Lùi lại</option>' +
    '<option value="left">Sang trái</option><option value="right">Sang phải</option><option value="up">Lên cao</option>' +
    '<option value="inplace">Tại chỗ</option></select>' +
    '<label>Pose bổ sung</label><select id="agimExtra" style="flex:1;min-width:120px">' +
    '<option value="">Không</option><option value="start-idle">Start: đứng thở</option>' +
    '<option value="start-combat">Start: tư thế chiến đấu</option><option value="end-combat">End: tư thế chiến đấu</option>' +
    '<option value="both-combat">Start + End: chiến đấu</option></select></div>' +
    '<div class="row"><label>Ảnh đang xem</label><select id="agimImgSel" style="flex:1;min-width:120px"><option value="">(chưa có ảnh)</option></select>' +
    '<label>Khớp đang đánh dấu</label><select id="agimJoint" style="flex:1;min-width:120px">' + jointHtml + '</select></div>' +
    '<canvas id="agimCanvas" width="360" height="360" style="width:100%;max-width:420px;border:1px solid #888;display:block;margin:4px 0;touch-action:manipulation"></canvas>' +
    '<div class="note" id="agimMarked">Chưa đánh dấu khớp nào. Chọn khớp rồi click lên ảnh — click xong tự chuyển sang khớp tiếp theo.</div>' +
    '<div class="btns"><button class="btn sec" id="agimBuild">1 · Dựng pose từ landmark</button>' +
    '<button class="btn sec" id="agimMatch">2 · So khớp thư viện pose</button>' +
    '<button class="btn sec" id="agimSeq">3 · Ghép sequence → motion</button>' +
    '<button class="btn sec" id="agimApply">Áp pose lên rig (frame 0)</button>' +
    '<button class="btn sec" id="agimClear">Xóa landmark ảnh này</button></div>' +
    '<div class="note" id="agimOut">Chưa dựng pose. Cần ≥ 8 landmark (gồm đủ 4 vai/hông) mới dựng được.</div>' +
    '</div></details>';
  ($('p-aigen') || $('p-pose')).appendChild(box);

  const cv = $('agimCanvas'), ctx = cv.getContext('2d');
  function curImg() { return state.images[state.cur] || null; }
  function drawCanvas() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    const img = curImg();
    if (!img) { ctx.fillStyle = '#888'; ctx.font = '14px sans-serif'; ctx.fillText('Chưa có ảnh — bấm chọn file ảnh ở trên.', 10, 30); return; }
    if (img.el) {
      const s = Math.min(cv.width / img.el.width, cv.height / img.el.height);
      const dw = img.el.width * s, dh = img.el.height * s, ox = (cv.width - dw) / 2, oy = (cv.height - dh) / 2;
      img._draw = { s, dw, dh, ox, oy };
      ctx.drawImage(img.el, ox, oy, dw, dh);
    }
    const lm = img.landmarks;
    Object.keys(lm).forEach(name => {
      const p = lm[name];
      const x = p.x * cv.width, y = p.y * cv.height;
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fillStyle = '#e33'; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.fillText(name, x + 8, y - 6);
    });
    refreshMarked();
  }
  function refreshMarked() {
    const img = curImg();
    if (!img) { $('agimMarked').textContent = 'Chưa có ảnh.'; return; }
    const n = Object.keys(img.landmarks).length;
    $('agimMarked').textContent = 'Ảnh "' + img.name + '": đã đánh dấu ' + n + '/17 khớp' +
      (n ? ' (' + Object.keys(img.landmarks).join(', ') + ')' : '') + '. Khớp đang chọn: ' + (K.LANDMARK_VI[state.curJoint] || state.curJoint) + '.';
  }
  function refreshImgSel() {
    const sel = $('agimImgSel');
    sel.innerHTML = state.images.map((im, i) => '<option value="' + i + '"' + (i === state.cur ? ' selected' : '') + '>' + (i + 1) + '. ' + im.name + '</option>').join('') || '<option value="">(chưa có ảnh)</option>';
  }
  $('agimFile').addEventListener('change', ev => {
    const files = ev.target.files;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const rd = new FileReader();
      rd.onload = e => {
        const im = new Image();
        im.onload = () => {
          state.images.push({ name: f.name, dataUrl: e.target.result, el: im, w: im.width, h: im.height,
            view: $('agimView').value, label: f.name.replace(/\.[^.]+$/, ''), landmarks: {} });
          state.cur = state.images.length - 1;
          refreshImgSel(); drawCanvas();
          status('Đã nạp ảnh "' + f.name + '" — đánh dấu khớp để dựng pose.');
        };
        im.src = e.target.result;
      };
      rd.readAsDataURL(f);
    }
    ev.target.value = '';
  });
  $('agimView').addEventListener('change', () => { const im = curImg(); if (im) im.view = $('agimView').value; });
  $('agimImgSel').addEventListener('change', ev => { state.cur = +ev.target.value || 0; drawCanvas(); });
  $('agimJoint').addEventListener('change', ev => { state.curJoint = ev.target.value; refreshMarked(); });
  cv.addEventListener('click', ev => {
    const img = curImg();
    if (!img) { status('Chưa có ảnh để đánh dấu.'); return; }
    const r = cv.getBoundingClientRect();
    const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
    img.landmarks[state.curJoint] = { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    // Tự chuyển sang khớp tiếp theo chưa đánh dấu.
    const idx = K.LANDMARKS.indexOf(state.curJoint);
    for (let k = 1; k <= K.LANDMARKS.length; k++) {
      const nx = K.LANDMARKS[(idx + k) % K.LANDMARKS.length];
      if (!img.landmarks[nx]) { state.curJoint = nx; $('agimJoint').value = nx; break; }
    }
    drawCanvas();
  });
  $('agimClear').addEventListener('click', () => {
    const img = curImg(); if (!img) return;
    img.landmarks = {}; drawCanvas(); $('agimOut').textContent = 'Đã xóa landmark của ảnh "' + img.name + '".';
  });

  let lastPose = null, lastSeq = null;
  $('agimBuild').addEventListener('click', () => {
    const img = curImg();
    if (!img) { $('agimOut').textContent = 'Chưa có ảnh.'; return; }
    const r = K.poseFromLandmarks(img.landmarks, { view: img.view });
    if (!r.ok) { $('agimOut').textContent = 'Không dựng được pose: ' + (r.missing || []).join('; '); status('AIGENIMAGE: không dựng được pose.'); return; }
    lastPose = r.pose;
    const a = r.angles;
    $('agimOut').textContent = 'Đã dựng pose từ ' + r.presentCount + '/17 landmark (' + (K.VIEW_VI[r.view] || r.view) + ', procedural — không phải AI). ' +
      'Khuỷu gập ' + a.elbowFlex_L + '°/' + a.elbowFlex_R + '° · gối gập ' + a.kneeFlex_L + '°/' + a.kneeFlex_R + '° · thân nghiêng ' + a.spineLean + '°. ' +
      'CẢNH BÁO: ' + r.warnings[0];
    status('Đã dựng pose từ ảnh (landmark thủ công).');
    log('AIGENIMAGE build:', r.note);
  });
  $('agimMatch').addEventListener('click', () => {
    if (!lastPose) { $('agimOut').textContent = 'Chưa có pose — bấm "Dựng pose từ landmark" trước.'; return; }
    const m = K.matchPoseLibrary(lastPose, {});
    if (!m.ok) { $('agimOut').textContent = 'Không so khớp được với thư viện.'; return; }
    const top = m.ranked.slice(0, 3).map(x => x.label + ' ' + x.score + '/100 (lệch ' + x.meanDeg + '°)').join(' · ');
    $('agimOut').textContent = 'So khớp thư viện pose (procedural — góc khớp + khoảng cách): ' + top + '. ' + m.note;
    status('Pose gần nhất: ' + (m.best ? m.best.label + ' ' + m.best.score + '/100' : '—'));
  });
  $('agimSeq').addEventListener('click', () => {
    if (!state.images.length) { $('agimOut').textContent = 'Chưa có ảnh nào.'; return; }
    const imgs = state.images.map(im => ({ label: im.label, view: im.view, landmarks: im.landmarks, frames: 30 }));
    const extra = $('agimExtra').value;
    if (extra === 'start-idle' || extra === 'both-combat') imgs.unshift({ label: 'Start', view: 'front', landmarks: K.SAMPLE_STAND, frames: 15 });
    if (extra === 'end-combat' || extra === 'both-combat') imgs.push({ label: 'End', view: 'front', landmarks: K.SAMPLE_STAND, frames: 15 });
    const dir = $('agimDir').value;
    const r = K.imageToMotion(imgs, { fps: 30, transitionFrames: 12, loop: false });
    if (!r.ok) { $('agimOut').textContent = 'Không ghép được sequence: ' + (r.missing || []).join('; '); return; }
    lastSeq = r;
    $('agimOut').textContent = 'Sequence: ' + r.totalFrames + ' frame @ ' + r.fps + ' fps, ' + r.transitions.length + ' transition, ' +
      'hướng chuyển động: ' + dir + ' (ghi chú, không đo từ ảnh). Style từng key: ' +
      r.styleMatches.map(s => s.label + '→' + (s.best ? s.best.label : '—')).join('; ') + '. ' + r.completion.note +
      ' (Procedural từ landmark thủ công — không phải AI phân tích ảnh.)';
    status('Đã ghép sequence ' + r.totalFrames + ' frame từ ' + imgs.length + ' ảnh.');
  });
  $('agimApply').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    if (!lastPose) { $('agimOut').textContent = 'Chưa có pose — bấm "Dựng pose từ landmark" trước.'; return; }
    if (!S.anim) { $('agimOut').textContent = 'Chưa có clip đang mở để áp pose.'; return; }
    try {
      const snap = POSE.snapshot(S.anim, sc.joints);
      const p = POSE.fromRest(sc);
      const R = SK.roles(sc);
      Object.keys(lastPose.joints).forEach(role => {
        const j = R[role]; if (j == null) return;
        POSE.setLocalEuler(p, j, lastPose.joints[role]);
      });
      if (R.hips != null) { const t = sc.nodes[R.hips].t.slice(); p.t[R.hips] = [t[0] + lastPose.hips[0], t[1] + lastPose.hips[1], t[2] + lastPose.hips[2]]; }
      POSE.writeFrame(S.anim, 0, p, sc.joints);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status('Đã áp pose từ ảnh lên frame 0 (có hoàn tác).');
      log('AIGENIMAGE: áp pose lên frame 0.');
    } catch (e) { log('AIGENIMAGE lỗi áp pose:', e.message); status('Lỗi: ' + e.message); }
  });

  drawCanvas();
})();
