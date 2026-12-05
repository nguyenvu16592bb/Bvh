"use strict";
/* ===================================================================================
   150_ui_autopose.js — giao diện AutoPosing (Đội 2), tab Pose (#p-pose)
   IIFE, append panel #apbox vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   Mọi thao tác sửa tư thế đi qua A.quickEdit (1 frame, có hoàn tác).
   Tạo clip: K.buildPoseClip + sc.anims.push + A.setAnim (mẫu 104_ui_timeline.js).
   GHI RÕ: mọi tư thế/clip sinh ra là PROCEDURAL (key-pose → IK Fix B → nội
   suy mượt) — KHÔNG phải AI model thật, KHÔNG phải mocap. AI thật: 6 adapter,
   0 đã kết nối — nút gọi AI thật luôn báo "chưa kết nối", không giả vờ gọi API.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? để chạy
   được Chrome cũ.
   Mount point: pane #p-pose (sau panel #czbox của Cascadeur nếu có).
   Global: window.BVHAPP.AUTOPOSE (logic 149_autopose.js).
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.AUTOPOSE) return;
  const K = A.AUTOPOSE, TS = () => S.target;
  const log = A.log, status = A.status, val = id => { const e = $(id); return e ? +e.value : 0; };
  const txt = id => { const e = $(id); return e ? e.value : ''; };
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const fmtMm = v => (v == null ? '—' : (+v).toFixed(1) + ' mm');
  const fmtDeg = v => (v == null ? '—' : (+v).toFixed(1) + '°');
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const showRes = (r, okMsg) => {
    if (!r) return;
    if (r.ok === false) { status('Thiếu: ' + (r.missing || []).join(' · ')); log('AUTOPOSE thiếu:', (r.missing || []).join('; ')); return; }
    if (r.missing && r.missing.length) status(okMsg + ' — thiếu: ' + r.missing.join(' · '));
    else status(okMsg);
  };
  const poseBtns = K.POSE_IDS.map(id => '<button class="btn sec" data-ap="' + id + '">' + A.esc(K.POSES[id].label) + '</button>').join('');
  const partOpts = K.PART_IDS.map(id => '<option value="' + id + '">' + A.esc(K.PARTS[id].label) + '</option>').join('');
  const dragOpts = Object.keys(K.DRAG_POINTS).map(id => '<option value="' + id + '">' + A.esc(K.DRAG_POINTS[id].label) + '</option>').join('');
  const clipOpts = K.POSE_IDS.map(id => '<option value="' + id + '">' + A.esc(K.POSES[id].label) + '</option>').join('');

  const box = document.createElement('div');
  box.id = 'apbox';
  box.innerHTML =
    '<details class="sec" open><summary>AutoPosing (procedural) — 5 tư thế + chỉnh từng bộ phận</summary><div>' +
    '<div class="note"><b>AutoPosing (procedural):</b> ' + A.esc(K.PROCEDURAL_NOTE) + '</div>' +
    '<div class="row"><b>Trạng thái AI thật:</b> <span id="apAIStatus">—</span></div>' +
    '<div class="note" id="apAINote">' + A.esc(K.NO_AI_KEY_NOTE) + '</div>' +
    /* [1] 5 tư thế */
    '<div class="row"><b>1 · Tư thế (5)</b></div>' +
    '<div class="row">' + poseBtns + '</div>' +
    '<div class="note" id="apPoseOut">Bấm 1 tư thế để áp lên nhân vật (frame hiện tại). ĐỨNG = đứng thở, tay buông tự nhiên — KHÔNG đứng tấn.</div>' +
    /* [2] Chỉnh từng bộ phận */
    '<div class="row"><b>2 · Chỉnh từng bộ phận</b> <span class="note">chỉ sửa bộ phận đã chọn — khớp ngoài bộ phận lệch ≈ 0°</span></div>' +
    '<div class="row"><select id="apPart">' + partOpts + '</select>' +
    ' X <input id="apPX" type="number" value="0" step="5" style="width:64px">°' +
    ' Y <input id="apPY" type="number" value="0" step="5" style="width:64px">°' +
    ' Z <input id="apPZ" type="number" value="0" step="5" style="width:64px">°</div>' +
    '<div class="row"><select id="apPMode"><option value="set">Đặt góc tuyệt đối</option><option value="delta">Cộng thêm (delta)</option></select>' +
    ' Trọng số <input id="apPW" type="range" min="0" max="100" value="100" style="width:110px"> <span id="apPWv">100%</span>' +
    ' <button class="btn" id="apPartGo">Áp dụng cho bộ phận</button></div>' +
    '<div class="note" id="apPartOut">—</div>' +
    /* [3] §4A — kéo điểm + tự chỉnh */
    '<div class="row"><b>3 · §4A — Kéo điểm + tự chỉnh theo tư thế</b></div>' +
    '<div class="row"><select id="apDragPoint">' + dragOpts + '</select>' +
    ' dX <input id="apDX" type="number" value="100" step="10" style="width:64px">mm' +
    ' dY <input id="apDY" type="number" value="0" step="10" style="width:64px">mm' +
    ' dZ <input id="apDZ" type="number" value="0" step="10" style="width:64px">mm' +
    ' <label><input id="apAutoPole" type="checkbox" checked> Pole tự hiệu chuẩn</label>' +
    ' <button class="btn" id="apDragGo">Kéo điểm (IK Fix B)</button></div>' +
    '<div class="note" id="apDragOut">Kéo 1 điểm tay/chân/hông tới đích — IK Fix B giải phần còn lại, pole quét 0°→360° (không hardcode góc).</div>' +
    '<div class="row"><select id="apAdj">' +
    '<option value="spine">Cột sống</option><option value="headNeck">Đầu + cổ</option>' +
    '<option value="shoulderHip">Vai + hông (xoay ngược)</option>' +
    '<option value="elbowL">Khuỷu trái</option><option value="elbowR">Khuỷu phải</option>' +
    '<option value="kneeL">Gối trái</option><option value="kneeR">Gối phải</option>' +
    '<option value="footL">Bàn chân trái</option><option value="footR">Bàn chân phải</option></select>' +
    ' Góc <input id="apAdjAng" type="number" value="15" step="5" style="width:64px">°' +
    ' <button class="btn" id="apAdjGo">Chỉnh</button></div>' +
    '<div class="row"><button class="btn sec" id="apLevelHead">Cân bằng đầu</button>' +
    ' <button class="btn sec" id="apFlatFoot">Phẳng bàn chân</button>' +
    ' <button class="btn sec" id="apAutoCorrect">Tự chỉnh theo tư thế</button></div>' +
    '<div class="note" id="apAdjOut">—</div>' +
    /* [4] Chế độ */
    '<div class="row"><b>4 · Chế độ: AutoPosing ↔ Thủ công</b> <span id="apModeNow">—</span></div>' +
    '<div class="row"><button class="btn" id="apToManual">Chuyển sang Thủ công</button>' +
    ' <button class="btn" id="apToAuto">Chuyển về AutoPosing</button>' +
    ' <button class="btn sec" id="apRoundTrip">Đo round-trip</button></div>' +
    '<div class="note" id="apModeOut">Chuyển chế độ GIỮ NGUYÊN pose hiện tại (không mất pose). Áp lại tư thế là hành động riêng — dùng nút ở mục 1.</div>' +
    /* [5] Clip */
    '<div class="row"><b>5 · Sinh clip từ tư thế</b></div>' +
    '<div class="row"><select id="apClipPose">' + clipOpts + '</select>' +
    ' <label><input id="apClipLoop" type="checkbox"> Lặp (loop)</label>' +
    ' <button class="btn" id="apClipGo">Tạo clip</button></div>' +
    '<div class="note" id="apClipOut">Clip mang meta.procedural = true — không phải mocap. Loop báo cả trước/sau khép vòng.</div>' +
    /* [6] Lưu pose (bộ nhớ) + cầu nối sang Pose Library (153) */
    '<div class="row"><b>6 · Lưu pose mẫu (bộ nhớ) / Pose Library</b></div>' +
    '<div class="row"><input id="apSaveName" type="text" placeholder="Tên pose…" style="width:150px">' +
    ' <button class="btn sec" id="apSaveGo">Lưu pose hiện tại</button>' +
    ' <select id="apSaved"></select> <button class="btn sec" id="apSavedGo">Áp pose đã lưu</button></div>' +
    '<div class="row"><button class="btn" id="apSaveLibGo">💾 Lưu tư thế AutoPosing vào Pose Library</button></div>' +
    '<div class="note" id="apSaveOut">Pose lưu chỉ trong bộ nhớ trang (chưa ghi project — đội tích hợp nối CORE.projects sau). Nút "Lưu vào Pose Library" dùng cầu nối duy nhất 149→153 (capturePose, xem K.toPoseLib): lưu tư thế AutoPosing đang chọn vào thư viện pose chung của tab Pose Library.</div>' +
    '</div></details>';
  const cz = $('czbox');
  if (cz && cz.parentNode) cz.parentNode.insertBefore(box, cz.nextSibling);
  else $('p-pose').appendChild(box);

  /* ---------- trạng thái AI ---------- */
  function refreshAI() {
    const st = K.aiStatus();
    if (st.ok && st.adapters && st.adapters.length) {
      $('apAIStatus').textContent = st.total + ' adapter · ' + st.connected + ' đã kết nối';
      $('apAINote').textContent = st.adapters.map(a => a.label + ': ' + a.statusVi).join(' · ') + '. ' + K.NO_AI_KEY_NOTE;
    } else if (st.ok) {
      // 113 chưa nạp (loader động chậm) — hiện rõ lý do thay vì "0 adapter"
      $('apAIStatus').textContent = st.text || (st.total + ' adapter · ' + st.connected + ' đã kết nối');
      $('apAINote').textContent = K.NO_AI_KEY_NOTE;
    } else $('apAIStatus').textContent = 'không đo được: ' + (st.missing || []).join('; ');
  }
  refreshAI();
  const refreshMode = () => { const m = K.getMode(); $('apModeNow').textContent = 'Chế độ: ' + (m.mode === 'autopose' ? 'AutoPosing' : 'Thủ công') + (m.poseId ? ' · tư thế: ' + K.POSES[m.poseId].label : ''); refreshAI(); };
  refreshMode();
  $('apPW').oninput = () => { $('apPWv').textContent = $('apPW').value + '%'; };

  /* ---------- [1] 5 tư thế ---------- */
  $('apbox').addEventListener('click', ev => {
    const b = ev.target.closest ? ev.target.closest('[data-ap]') : null; if (!b) return;
    const sc = needSc(); if (!sc) return;
    const id = b.getAttribute('data-ap');
    A.quickEdit(p => {
      const r = K.applyPose(sc, id, {});
      if (!r.ok) { $('apPoseOut').textContent = 'Không áp được: ' + (r.missing || []).join('; '); return sc.joints; }
      p.r = r.pose.r.map(q => q.slice()); p.t = r.pose.t.map(v => v.slice()); // chép pose mới vào frame hiện tại
      const m = r.measurements, bal = m.balance;
      $('apPoseOut').textContent = r.label + ' → ' + r.repPreset + (r.repHipsPitch ? ' (hông xoay ' + r.repHipsPitch + '°)' : '') +
        ' · đế L ' + fmtMm(m.soleL) + ' / R ' + fmtMm(m.soleR) + ' · lún ' + fmtMm(m.maxSinkMm) +
        ' · thăng bằng: ' + (r.airborne ? 'đang bay (không đo margin tĩnh)' : (bal ? (bal.support + ' · margin ' + fmtMm(bal.marginMm) + (bal.inside ? ' · trong' : ' · NGOÀI')) : '—')) +
        ' · IK Fix B chân: ' + (r.ik ? (r.ik.maxEndErrMm == null ? '—' : fmtMm(r.ik.maxEndErrMm)) : 'bỏ qua (bay)') +
        (r.groundDroppedMm ? ' · hạ hông ' + fmtMm(r.groundDroppedMm) + ' (rest hông cao hơn chân)' : '') +
        (r.groundOk === false ? ' · CẢNH BÁO: không hạ hông được — chân không chạm sàn (xem số đo đế/IK)' : '') +
        (m.limits && !m.limits.ok ? ' · CẢNH BÁO giới hạn khớp: ' + m.limits.violations.length + ' vi phạm' : '') +
        (r.note ? ' · ' + r.note : '');
      refreshMode();
      return sc.joints;
    }, 'AutoPosing: ' + K.POSES[id].label);
  });

  /* ---------- [2] Chỉnh từng bộ phận ---------- */
  $('apPartGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const part = $('apPart').value;
    const e = [val('apPX'), val('apPY'), val('apPZ')];
    const w = val('apPW') / 100, mode = $('apPMode').value;
    // SK là const toàn cục của 02 (global lexical) — KHÔNG phải window.SK
    // (window.SK luôn undefined trong trình duyệt → mặt nạ rỗng → nút không làm gì)
    const R = (typeof SK !== 'undefined' && SK.roles) ? SK.roles(sc) : {};
    const em = {};
    for (const role of K.PARTS[part].roles) if (R[role] != null) em[role] = e;
    if (!Object.keys(em).length) return status('Bộ phận ' + K.PARTS[part].label + ' không có khớp nào trên rig này');
    A.quickEdit(p => {
      const r = K.applyPartEuler(sc, p, part, em, { mode, weight: w });
      if (!r.ok) { $('apPartOut').textContent = 'Không chỉnh được: ' + (r.missing || []).join('; '); return sc.joints; }
      $('apPartOut').textContent = K.PARTS[part].label + ' ' + (mode === 'set' ? 'đặt' : 'cộng') + ' [' + e.join(', ') + ']° (trọng số ' + Math.round(w * 100) + '%)' +
        ' · khớp ngoài bộ phận lệch tối đa ' + fmtDeg(r.maxOutsideDriftDeg) + (r.worstOutsideJoint ? ' (' + r.worstOutsideJoint + ')' : '') +
        ' · hông trôi ' + fmtMm(r.hipsDriftMm) + (r.missing.length ? ' · thiếu: ' + r.missing.join(', ') : '');
      return r.applied.map(a => a.joint);
    }, 'AutoPosing chỉnh ' + K.PARTS[part].label);
  };

  /* ---------- [3] §4A kéo điểm ---------- */
  $('apDragGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const point = $('apDragPoint').value;
    const d = [val('apDX') / 1000, val('apDY') / 1000, val('apDZ') / 1000];
    const autoPole = $('apAutoPole').checked;
    A.quickEdit(p => {
      const R = SK.roles(sc);
      let cur = null;
      if (point === 'hips') { if (R.hips == null) { $('apDragOut').textContent = 'Không có hông'; return sc.joints; } cur = M.m4pos(POSE.world(p)[R.hips]); }
      else {
        const roleMap = { hand_L: 'hand_L', hand_R: 'hand_R', foot_L: 'foot_L', foot_R: 'foot_R' };
        const j = R[roleMap[point]];
        if (j == null) { $('apDragOut').textContent = 'Không có khớp ' + roleMap[point] + ' trên rig này'; return sc.joints; }
        cur = M.m4pos(POSE.world(p)[j]);
      }
      const target = [cur[0] + d[0], cur[1] + d[1], cur[2] + d[2]];
      const r = K.dragPoint(sc, p, point, target, { autoPole });
      if (!r.ok) { $('apDragOut').textContent = 'Không kéo được: ' + (r.missing || []).join('; '); return sc.joints; }
      $('apDragOut').textContent = r.note + ' · khớp ngoài chuỗi lệch tối đa ' + fmtDeg(r.maxOutsideDriftDeg) + ' · hông trôi ' + fmtMm(r.hipsDriftMm);
      if (point === 'hips') return sc.joints;
      const pj = K.partJoints(sc, K.DRAG_POINTS[point].part);
      return pj.ok ? pj.joints : sc.joints;
    }, 'AutoPosing kéo ' + K.DRAG_POINTS[point].label);
  };
  $('apAdjGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const kind = $('apAdj').value, ang = val('apAdjAng');
    A.quickEdit(p => {
      let r;
      if (kind === 'spine') r = K.adjustSpine(sc, p, [ang, 0, 0], {});
      else if (kind === 'headNeck') r = K.adjustHeadNeck(sc, p, [ang, 0, 0], {});
      else if (kind === 'shoulderHip') r = K.adjustShoulderHip(sc, p, ang, {});
      else if (kind === 'elbowL') r = K.adjustElbow(sc, p, 'L', ang, {});
      else if (kind === 'elbowR') r = K.adjustElbow(sc, p, 'R', ang, {});
      else if (kind === 'kneeL') r = K.adjustKnee(sc, p, 'L', ang, {});
      else if (kind === 'kneeR') r = K.adjustKnee(sc, p, 'R', ang, {});
      else if (kind === 'footL') r = K.adjustFoot(sc, p, 'L', [ang, 0, 0], {});
      else if (kind === 'footR') r = K.adjustFoot(sc, p, 'R', [ang, 0, 0], {});
      if (!r || !r.ok) { $('apAdjOut').textContent = 'Không chỉnh được: ' + ((r && r.missing) || []).join('; '); return sc.joints; }
      $('apAdjOut').textContent = (r.label || kind) + ' ' + ang + '° · khớp ngoài bộ phận lệch tối đa ' + fmtDeg(r.maxOutsideDriftDeg) + ' · hông trôi ' + fmtMm(r.hipsDriftMm);
      return (r.applied || []).map(a => a.joint);
    }, 'AutoPosing tự chỉnh ' + kind);
  };
  $('apLevelHead').onclick = () => {
    const sc = needSc(); if (!sc) return;
    A.quickEdit(p => { const r = K.autoLevelHead(sc, p, {});
      $('apAdjOut').textContent = r.ok ? r.note : 'Không cân bằng được đầu: ' + (r.missing || []).join('; ');
      return sc.joints; }, 'AutoPosing cân bằng đầu');
  };
  $('apFlatFoot').onclick = () => {
    const sc = needSc(); if (!sc) return;
    A.quickEdit(p => { const l = K.autoFlatFoot(sc, p, 'L', {}), r2 = K.autoFlatFoot(sc, p, 'R', {});
      $('apAdjOut').textContent = (l.ok ? l.note : (l.missing || []).join('; ')) + ' · ' + (r2.ok ? r2.note : (r2.missing || []).join('; '));
      return sc.joints; }, 'AutoPosing phẳng bàn chân');
  };
  $('apAutoCorrect').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const m = K.getMode();
    A.quickEdit(p => { const r = K.autoCorrectPose(sc, p, m.poseId || 'chien_dau', {});
      $('apAdjOut').textContent = r.ok ? r.note : 'Tự chỉnh chưa xong hết: ' + r.steps.map(s => s.step + ' ' + (s.ok ? 'OK' : 'FAIL')).join(' · ');
      return sc.joints; }, 'AutoPosing tự chỉnh theo tư thế');
  };

  /* ---------- [4] Chế độ ---------- */
  function curPose() {
    const sc = needSc(); if (!sc) return null;
    return S.anim ? POSE.sample(sc, S.anim, frameK()) : POSE.fromRest(sc);
  }
  $('apToManual').onclick = () => {
    const p = curPose(); if (!p) return;
    const r = K.enterManual(TS(), p); refreshMode();
    $('apModeOut').textContent = r.note + ' Chế độ hiện tại: Thủ công.';
    status('AutoPosing: đã chuyển sang Thủ công (giữ pose)');
  };
  $('apToAuto').onclick = () => {
    const p = curPose(); if (!p) return;
    const r = K.enterAuto(TS(), p); refreshMode();
    $('apModeOut').textContent = r.note + ' Chế độ hiện tại: AutoPosing.';
    status('AutoPosing: đã chuyển về AutoPosing (giữ pose)');
  };
  $('apRoundTrip').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const m = K.getMode();
    const r = K.roundTrip(sc, m.poseId || 'dung', {});
    if (!r.ok) { $('apModeOut').textContent = 'Không đo được: ' + (r.missing || []).join('; '); return; }
    $('apModeOut').textContent = r.note + (r.pass ? ' — ĐẠT (≈ 0°).' : ' — CHƯA ĐẠT.');
    refreshMode();
  };

  /* ---------- [5] Clip ---------- */
  $('apClipGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const id = $('apClipPose').value, loop = $('apClipLoop').checked;
    try {
      const r = K.buildPoseClip(sc, id, { loop });
      if (!r.ok) { $('apClipOut').textContent = 'Không tạo được clip: ' + (r.missing || []).join('; '); return; }
      sc.anims.push(r.anim);
      if (A.setAnim) A.setAnim(r.anim);
      let loopTxt = 'không lặp';
      if (r.loop) loopTxt = 'loop: trước ' + fmtDeg(r.loop.before.worstDeg) + '/' + fmtMm(r.loop.before.hipsMm) + ' → sau ' + fmtDeg(r.loop.after.worstDeg) + '/' + fmtMm(r.loop.after.hipsMm) + ' (blend ' + r.loop.blendFrames + 'f)';
      $('apClipOut').textContent = 'Đã tạo clip "' + r.anim.name + '" (' + r.frames + 'f @' + r.fps + 'fps, ' + r.durationS + 's) — procedural, không phải mocap · ' + loopTxt;
      status('AutoPosing: đã tạo clip ' + r.anim.name);
      log('AUTOPOSE clip:', r.anim.name, r.frames + 'f', loopTxt);
    } catch (e) { $('apClipOut').textContent = 'Lỗi tạo clip: ' + e.message; log('AUTOPOSE lỗi clip:', e.message); }
  };

  /* ---------- [6] Lưu pose ---------- */
  function refreshSaved() {
    const sel = $('apSaved');
    const list = K.listSavedPoses();
    sel.innerHTML = list.map(s => '<option value="' + s.id + '">' + A.esc(s.name) + '</option>').join('') || '<option value="">(chưa có pose lưu)</option>';
  }
  refreshSaved();
  $('apSaveGo').onclick = () => {
    const p = curPose(); if (!p) return;
    const r = K.savePose(TS(), p, txt('apSaveName').trim());
    if (!r.ok) { $('apSaveOut').textContent = 'Không lưu được: ' + (r.missing || []).join('; '); return; }
    refreshSaved(); $('apSaveName').value = '';
    $('apSaveOut').textContent = r.note + ' — "' + r.name + '" (id ' + r.id + ')';
  };
  $('apSavedGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const id = $('apSaved').value; if (!id) return status('Chưa có pose lưu');
    A.quickEdit(p => {
      const r = K.applySavedPose(sc, id);
      if (!r.ok) { $('apSaveOut').textContent = 'Không áp được: ' + (r.missing || []).join('; '); return sc.joints; }
      p.r = r.pose.r.map(q => q.slice()); p.t = r.pose.t.map(v => v.slice()); // chép pose đã lưu vào frame hiện tại
      $('apSaveOut').textContent = 'Đã áp pose đã lưu "' + r.name + '".';
      return sc.joints;
    }, 'AutoPosing áp pose đã lưu');
  };
  /* Cầu nối 149→153 (Đội 9): lưu tư thế AutoPosing ĐANG CHỌN vào thư viện
     pose chung của 154 (qua A.poseLibGet) — không tự giữ thư viện riêng. */
  $('apSaveLibGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const m = K.getMode();
    if (!m.poseId) { $('apSaveOut').textContent = 'Chưa có tư thế AutoPosing nào — bấm 1 tư thế ở mục 1 trước.'; return; }
    const PL = A.POSELIB;
    if (!PL || typeof K.toPoseLib !== 'function') { $('apSaveOut').textContent = 'Pose Library (153) chưa nạp — chưa lưu được vào thư viện.'; return; }
    const lib = (typeof A.poseLibGet === 'function') ? A.poseLibGet() : null;
    let r;
    try { r = K.toPoseLib(sc, m.poseId, { name: txt('apSaveName').trim() || undefined, lib: lib }); }
    catch (e) { $('apSaveOut').textContent = 'Lưu vào Pose Library lỗi: ' + e.message; return; }
    if (!r.ok) { $('apSaveOut').textContent = 'Không lưu được vào Pose Library: ' + ((r.missing || r.errors || []).join('; ')); return; }
    $('apSaveName').value = '';
    if (lib) {
      $('apSaveOut').textContent = 'Đã lưu "' + r.poseJson.name + '" vào Pose Library (' + r.jointsCaptured + ' khớp, áp lại lệch ' + (r.roundTrip.maxDeg == null ? '—' : r.roundTrip.maxDeg + '°') + ') — đang ghi bộ nhớ…';
      try {
        const sv = PL.saveLibrary(lib);
        if (sv && sv.then) sv.then(svR => { $('apSaveOut').textContent = 'Đã lưu "' + r.poseJson.name + '" vào Pose Library (' + r.jointsCaptured + ' khớp, áp lại lệch ' + (r.roundTrip.maxDeg == null ? '—' : r.roundTrip.maxDeg + '°') + ')' + (svR.ok ? ' · đã ghi ' + svR.storage + '.' : ' · CHƯA ghi được bộ nhớ (' + (svR.error || '') + ') — pose vẫn có trong thư viện trang này.'); });
      } catch (e) { $('apSaveOut').textContent = 'Đã lưu "' + r.poseJson.name + '" vào Pose Library (trong trang) — ghi bộ nhớ lỗi: ' + e.message; }
    } else {
      $('apSaveOut').textContent = 'Đã chụp pose "' + r.poseJson.name + '" (' + r.jointsCaptured + ' khớp, áp lại lệch ' + (r.roundTrip.maxDeg == null ? '—' : r.roundTrip.maxDeg + '°') + ') nhưng panel Pose Library (154) chưa nạp nên chưa có thư viện chung để thêm vào — nạp 154 rồi bấm lại.';
    }
    log('AUTOPOSE → POSELIB:', r.poseJson.id, r.poseJson.name, 'round-trip ' + (r.roundTrip.maxDeg == null ? '—' : r.roundTrip.maxDeg + '°'));
  };
})();
