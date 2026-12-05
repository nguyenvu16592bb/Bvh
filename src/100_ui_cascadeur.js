"use strict";
/* ===================================================================================
   100_ui_cascadeur.js — giao diện chế độ Cascadeur (Đội 4), tab 8 · IK/FK (#p-pose)
   IIFE, append panel #czbox vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   Mọi thao tác sửa tư thế đi qua A.quickEdit (1 frame, có hoàn tác) hoặc clipEdit
   (cả clip, tự chụp snapshot để hoàn tác — mẫu 91_ui_footlock.js / 55_ui_ikfk3.js).
   Tên trang: CASCADEUR AI PRO STUDIO — CaRông.html (document.title, có guard).
   GHI RÕ: mọi clip sinh ra là PROCEDURAL (bảng prompt→tư thế + physics), KHÔNG
   phải AI, KHÔNG phải mocap. AI Provider chưa có key → luôn báo
   "chưa hỗ trợ / chưa kết nối", không giả vờ gọi API.
   Timeline RIÊNG của Cascadeur (#czPlay … #czLoop) TÁCH KHỎI viewport 3D — điều
   khiển cùng trạng thái phát (S.playing/S.frame) nhưng nút nằm trong panel aside.
   Hook phát lại: mỗi frame vẽ COM + XCOM + support polygon + vectơ vận tốc
   (K.vizData) khi bật #czComShow; đồng bộ scrub/timecode của timeline riêng.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? để chạy
   được Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.CASCADEUR) return;
  const K = A.CASCADEUR, TS = () => S.target;
  const log = A.log, status = A.status, val = id => { const e = $(id); return e ? +e.value : 0; };
  const txt = id => { const e = $(id); return e ? e.value : ''; };
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const fmtMm = v => (v == null ? '—' : (+v).toFixed(1) + ' mm');
  const fmtDeg = v => (v == null ? '—' : (+v).toFixed(1) + '°');
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { if (!S.anim) { status('Chưa có clip'); return null; } return S.anim; };
  try { document.title = 'CASCADEUR AI PRO STUDIO — CaRông.html'; } catch (e) {}
  function clipEdit(fn, label) {
    const sc = TS(); if (!sc || !S.anim) return status('Chưa có clip');
    try {
      const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('CASCADEUR: ' + label);
    } catch (e) { log('CASCADEUR lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  const showRes = (r, okMsg) => {
    if (!r) return;
    if (r.ok === false) { status('Thiếu: ' + (r.missing || []).join(' · ')); log('CASCADEUR thiếu:', (r.missing || []).join('; ')); return; }
    if (r.missing && r.missing.length) status(okMsg + ' — thiếu: ' + r.missing.join(' · '));
    else status(okMsg);
  };

  /* ---------- dựng panel ---------- */
  const motionOpts = K.MOTION_TYPES.map(t => '<option value="' + t.id + '">' + A.esc(t.label) + '</option>').join('');
  const handOpts = Object.keys(K.HAND_FORMS).map(f => '<option value="' + f + '">' + A.esc(K.HAND_FORMS[f].label) + '</option>').join('');
  const libBtns = K.POSE_LIBRARY.map(p => '<button class="btn sec" data-lib="' + p.id + '">' + A.esc(p.label) + '</button>').join('');
  const box = document.createElement('div');
  box.id = 'czbox';
  box.innerHTML =
    '<details class="sec" open><summary>Cascadeur — AI-assisted animation (PROCEDURAL)</summary><div>' +
    '<div class="note">Chế độ Cascadeur: tạo dáng + animate hành động nhanh, không cần chỉnh từng khớp. ' +
    'Mọi clip sinh ra là <b>PROCEDURAL</b> (bảng prompt→tư thế + physics) — <b>KHÔNG phải AI, KHÔNG phải mocap</b>. ' +
    'Idle = đứng thở, tay ngoài thân. Retarget dùng v2 (delta-from-rest), IK dùng solver Fix B.</div>' +
    '<div class="row"><b>Trạng thái AI:</b> <span id="czAIStatus">—</span></div>' +
    '<div class="note" id="czAINote">Chưa có key AI — adapter báo "chưa hỗ trợ / chưa kết nối", không giả vờ gọi API.</div>' +
    /* [7] Timeline riêng */
    '<div class="row"><b>Timeline riêng (Cascadeur)</b></div>' +
    '<div class="row"><button class="btn" id="czPlay">▶ Phát</button>' +
    '<button class="btn sec" id="czPrev">◀ Frame</button>' +
    '<button class="btn sec" id="czNext">Frame ▶</button>' +
    '<span id="czTcode">—</span></div>' +
    '<div class="row"><input id="czScrub" type="range" min="0" max="0" value="0" step="1" style="flex:1;min-width:120px">' +
    '<label>Tốc độ <select id="czSpeed"><option value="0.25">0,25×</option><option value="0.5">0,5×</option><option value="1" selected>1×</option><option value="1.5">1,5×</option><option value="2">2×</option></select></label>' +
    '<label><input type="checkbox" id="czLoop" checked> Lặp</label></div>' +
    '<div class="row"><label><input type="checkbox" id="czComShow" checked> Hiện COM + polygon + vận tốc (overlay)</label></div>' +
    /* [8] Pose Library */
    '<div class="row"><b>Pose Library (12)</b></div>' +
    '<div class="btns" id="czLib">' + libBtns + '</div>' +
    '<div class="note" id="czLibOut">Chưa áp preset. Idle = đứng thở (không đứng tấn).</div>' +
    /* [1] Text-to-Pose */
    '<div class="row"><b>Text-to-Pose (bảng prompt→tư thế, procedural)</b></div>' +
    '<div class="row"><input id="czPrompt" type="text" placeholder="vd: sword attack / running / natural idle" style="flex:1;min-width:140px">' +
    '<button class="btn" id="czPoseGo">Tạo dáng</button></div>' +
    '<div class="row"><button class="btn sec" id="czMirror">Lật gương</button>' +
    '<button class="btn sec" id="czSym">Đo đối xứng</button>' +
    '<button class="btn sec" id="czCorrect">Sửa tư thế (giới hạn + thăng bằng)</button></div>' +
    '<div class="note" id="czPoseOut">Chưa tạo dáng. Prompt lạ sẽ bị từ chối + gợi ý, không bịa tư thế.</div>' +
    /* [2] Motion Generator */
    '<div class="row"><b>Motion Generator (procedural — KHÔNG phải AI)</b></div>' +
    '<div class="row"><select id="czMotion" style="flex:1;min-width:140px">' + motionOpts + '</select>' +
    '<input id="czMotionText" type="text" placeholder="prompt (vd: sword attack)" style="flex:1;min-width:120px"></div>' +
    '<div class="row"><label>Dài (s) <input id="czDur" type="number" value="2" min="0.5" max="10" step="0.5" style="max-width:60px"></label>' +
    '<label>FPS <input id="czFps" type="number" value="30" min="12" max="60" step="1" style="max-width:55px"></label>' +
    '<label>Cường độ <input id="czInt" type="number" value="1" min="0.2" max="2" step="0.1" style="max-width:55px"></label>' +
    '<label>Tốc độ <input id="czSpd" type="number" value="1" min="0.2" max="2" step="0.1" style="max-width:55px"></label></div>' +
    '<div class="row"><label>Hướng (°) <input id="czDir" type="number" value="0" min="-180" max="180" step="15" style="max-width:60px"></label>' +
    '<label>Root <select id="czRoot"><option value="feet">feet (di chuyển)</option><option value="inplace">inplace (tại chỗ)</option></select></label>' +
    '<label><input type="checkbox" id="czContact" checked> Giữ tiếp xúc chân</label>' +
    '<label>Style <input id="czStyle" type="text" value="normal" style="max-width:70px"></label></div>' +
    '<div class="btns"><button class="btn" id="czGenGo">Tạo motion (procedural)</button></div>' +
    '<div class="note" id="czGenStages">Chưa tạo motion.</div>' +
    /* [3] Auto Physics */
    '<div class="row"><b>Auto Physics — phân tích 10 bước / frame</b></div>' +
    '<div class="btns"><button class="btn" id="czPhysGo">Phân tích clip hiện tại</button>' +
    '<button class="btn sec" id="czPhysFix">Sửa physics (có hoàn tác)</button></div>' +
    '<div class="note" id="czPhysTable">Chưa phân tích.</div>' +
    '<div class="note" id="czPhysCompare">Chưa sửa.</div>' +
    /* [4] Retarget v2 */
    '<div class="row"><b>Retarget v2 (delta-from-rest + limb-length-aware)</b></div>' +
    '<div class="row"><label>Mode <select id="czRetMode"><option value="py">py (khớp world)</option><option value="local">local</option></select></label>' +
    '<button class="btn" id="czRetGo">Retarget clip nguồn → rig đích</button></div>' +
    '<div class="note" id="czRetOut">Nguồn = clip đã import (S.animSrc) hoặc clip hiện tại; đích = rig hiện tại. Công thức rest⁻¹ @ src_world CẤM dùng (sai 77–161° ở xương con).</div>' +
    /* [5] IK Fix B */
    '<div class="row"><b>IK Fix B — kéo 1 điểm</b></div>' +
    '<div class="row"><label>Chuỗi <select id="czDragKey"><option value="armR">armR</option><option value="armL">armL</option><option value="legR">legR</option><option value="legL">legL</option></select></label>' +
    '<label>X <input id="czDragX" type="number" step="0.05" placeholder="m" style="max-width:65px"></label>' +
    '<label>Y <input id="czDragY" type="number" step="0.05" placeholder="m" style="max-width:65px"></label>' +
    '<label>Z <input id="czDragZ" type="number" step="0.05" placeholder="m" style="max-width:65px"></label></div>' +
    '<div class="btns"><button class="btn sec" id="czDragEnd">Đích = đầu mút hiện tại +100 mm trước</button>' +
    '<button class="btn" id="czDragGo">Kéo (Fix B)</button>' +
    '<button class="btn sec" id="czCalibGo">Hiệu chuẩn pole</button></div>' +
    '<div class="note" id="czDragOut">Chưa kéo. Solver gốc CẤM dùng (gối về −Z dù pole +Z, tay lệch 128 mm).</div>' +
    /* [6] Hình tay */
    '<div class="row"><b>Hình tay (10 hình — Buchholz, DIP ≈ 0,67×PIP)</b></div>' +
    '<div class="row"><select id="czHandForm" style="flex:1;min-width:120px">' + handOpts + '</select>' +
    '<select id="czHandSide"><option value="R">Tay phải</option><option value="L">Tay trái</option></select>' +
    '<button class="btn" id="czHandGo">Áp hình tay</button></div>' +
    '<div class="note" id="czHandOut">Rig không có xương ngón thì chỉ đo được trên chuỗi ngón ảo (ghi rõ, không bịa xương).</div>' +
    '</div></details>';
  $('p-pose').appendChild(box);

  /* ---------- [9] trạng thái AI ---------- */
  function refreshAI() {
    try {
      const st = K.AIProvider.status();
      $('czAIStatus').textContent = st.state + ' — ' + (st.reason || '');
      $('czAINote').textContent = 'Adapter độc lập (10.4): ' + (st.reason || '') + ' Không giả lập AI, không bịa key.';
    } catch (e) { $('czAIStatus').textContent = 'chưa hỗ trợ / chưa kết nối'; }
  }
  refreshAI();

  /* ---------- [7] timeline riêng ---------- */
  function syncTransport() {
    const n = S.anim ? S.anim.n : 0;
    const sc = $('czScrub'); if (sc) { sc.max = Math.max(0, n - 1); }
    const tc = $('czTcode');
    if (tc) {
      if (!S.anim) tc.textContent = '—';
      else { const f = Math.min(S.frame, n - 1); tc.textContent = 'f' + Math.round(f) + ' / ' + (n - 1) + ' · ' + (f / S.anim.fps).toFixed(2) + 's / ' + ((n - 1) / S.anim.fps).toFixed(2) + 's'; }
    }
    const pb = $('czPlay'); if (pb) pb.textContent = S.playing ? '❚❚ Dừng' : '▶ Phát';
    if (sc && S.anim) { const f = Math.min(S.frame, S.anim.n - 1); if (Math.abs(+sc.value - f) > 0.5) sc.value = Math.round(f); }
  }
  $('czPlay').onclick = () => { S.playing = !S.playing; syncTransport(); };
  $('czPrev').onclick = () => { S.playing = false; S.frame = Math.max(0, Math.round(S.frame) - 1); syncTransport(); };
  $('czNext').onclick = () => { S.playing = false; S.frame = Math.min((S.anim ? S.anim.n : 1) - 1, Math.round(S.frame) + 1); syncTransport(); };
  $('czScrub').oninput = () => { S.frame = +$('czScrub').value; S.playing = false; syncTransport(); };
  $('czSpeed').onchange = () => { const sp = $('speed'); if (sp) sp.value = $('czSpeed').value; };

  /* ---------- [8] Pose Library ---------- */
  $('czLib').addEventListener('click', ev => {
    const b = ev.target.closest ? ev.target.closest('[data-lib]') : null; if (!b) return;
    const sc = needSc(); if (!sc) return;
    const entry = K.POSE_LIBRARY.find(p => p.id === b.getAttribute('data-lib')); if (!entry) return;
    A.quickEdit(p => {
      const r = K.applyPreset(sc, p, entry.preset, {});
      const bal = K.balanceOf(sc, p);
      const g = r.ground && r.ground.ok ? (' · chân chạm sàn (dịch hông ' + r.ground.shiftMm + ' mm)') :
        (r.ground && !r.ground.ok ? (' · CHƯA chạm sàn: ' + (r.ground.missing || []).join('; ')) : '');
      $('czLibOut').textContent = entry.label + ' → ' + r.label + ' · ' + r.coverage +
        ' · thăng bằng: ' + (bal.ok ? (bal.support + ' · margin ' + fmtMm(bal.marginMm) + (bal.inside == null ? ' (đang bay — margin tĩnh vô nghĩa)' : bal.inside ? ' · trong' : ' · NGOÀI')) : 'không đo được') + g +
        (r.note ? ' · ' + r.note : '');
      return r.appliedJoints.length ? r.appliedJoints : sc.joints;
    }, 'Cascadeur preset: ' + entry.label);
  });

  /* ---------- [1] Text-to-Pose ---------- */
  $('czPoseGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const q = txt('czPrompt').trim(); if (!q) return status('Nhập prompt trước (vd: sword attack)');
    A.quickEdit(p => {
      const r = K.textToPose(q, sc, {});
      if (!r.ok) { $('czPoseOut').textContent = 'Không khớp prompt "' + q + '" — gợi ý: ' + (r.suggestions || []).slice(0, 5).join(', '); return sc.joints; }
      $('czPoseOut').textContent = '"' + q + '" → ' + r.label + ' (procedural, bảng prompt→tư thế) · thăng bằng: ' +
        (r.balance && r.balance.ok ? r.balance.support + ' · margin ' + fmtMm(r.balance.marginMm) : '—') +
        (r.balance && r.balance.ok && r.balance.inside === false ? ' · CẢNH BÁO: COM ngoài polygon' : '');
      return r.appliedJoints && r.appliedJoints.length ? r.appliedJoints : sc.joints;
    }, 'Cascadeur Text-to-Pose');
  };
  $('czMirror').onclick = () => { const sc = needSc(); if (!sc) return;
    A.quickEdit(p => { const r = K.mirrorPoseSafe(p, sc); $('czPoseOut').textContent = r.ok ? 'Đã lật gương tư thế (trái ↔ phải).' : 'Không lật được: ' + (r.missing || []).join('; '); return sc.joints; }, 'Cascadeur lật gương'); };
  $('czSym').onclick = () => { const sc = needSc(); if (!sc) return;
    const p = S.anim ? POSE.sample(sc, S.anim, frameK()) : POSE.fromRest(sc);
    const r = K.symmetryOf(sc, p);
    $('czPoseOut').textContent = r.ok ? 'Đối xứng: lệch trái/phải TB ' + r.meanDeg.toFixed(1) + '° · lớn nhất ' + r.maxDeg.toFixed(1) + '° (' + r.worst + ')' : 'Không đo được: ' + (r.missing || []).join('; '); };
  $('czCorrect').onclick = () => { const sc = needSc(); if (!sc) return;
    A.quickEdit(p => { const r = K.correctPose(sc, p, {}); $('czPoseOut').textContent = r.ok ? 'Đã sửa: ' + r.fixed.join('; ') + (r.balance ? ' · margin sau sửa ' + fmtMm(r.balance.marginMm) : '') : 'Không sửa được: ' + (r.missing || []).join('; '); return sc.joints; }, 'Cascadeur sửa tư thế'); };

  /* ---------- [2] Motion Generator ---------- */
  $('czGenGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const typeId = $('czMotion').value;
    const type = K.MOTION_TYPES.find(t => t.id === typeId);
    const prompt = txt('czMotionText').trim() || (type ? type.label : 'idle');
    const opts = { motionType: typeId, durationS: val('czDur'), fps: val('czFps'), intensity: val('czInt'),
      speed: val('czSpd'), directionDeg: val('czDir'), rootMotion: $('czRoot').value, contact: $('czContact').checked, style: txt('czStyle').trim() || 'normal' };
    try {
      const r = K.generateMotion(sc, prompt, opts);
      if (!r.ok) { $('czGenStages').textContent = 'Không tạo được: ' + (r.reason || '') + ' — ' + (r.suggestions || []).slice(0, 5).join(', '); return; }
      A.setAnim(r.anim);
      const rows = r.stages.map(s => (s.ok ? '✓' : '✗') + ' ' + s.name + ': ' + s.detail).join('\n');
      $('czGenStages').textContent = 'PROCEDURAL — ' + r.label + ' · ' + r.report.frames + ' frame @ ' + r.report.fps + ' fps · ' + r.report.durationS + ' s · loopErr ' + fmtDeg(r.report.loopErrDeg) + ' · hipDrift ' + fmtMm(r.report.hipDriftMm) + '\n' + rows;
      status('Đã tạo motion procedural: ' + r.label + ' (' + r.report.frames + ' frame)');
    } catch (e) { log('CASCADEUR lỗi tạo motion:', e.message); status('Lỗi: ' + e.message); }
  };

  /* ---------- [3] Auto Physics ---------- */
  let lastAnalysis = null;
  $('czPhysGo').onclick = () => {
    const sc = needSc(); const anim = needAnim(); if (!sc || !anim) return;
    try {
      const a = K.analyzeClip(sc, anim, { contact: true });
      lastAnalysis = a;
      const s = a.summary;
      const stepRows = a.frames.length ? a.frames[Math.min(frameK(), a.frames.length - 1)] : null;
      $('czPhysTable').textContent = 'Clip "' + anim.name + '" · ' + anim.n + ' frame @ ' + anim.fps + ' fps\n' +
        '10 bước/frame: tỉ lệ → COM → tiếp xúc → momentum → lỗi không tự nhiên → thăng bằng → sửa → chuyển tiếp → giữ ý đồ → trước/sau.\n' +
        'Tổng: ' + s.issueTypes + ' loại lỗi · mất thăng bằng ' + s.balanceFailFrames + ' frame · trượt tối đa ' + fmtMm(s.maxSlideMm) + ' · chìm tối đa ' + fmtMm(s.maxSinkMm) + ' · pop tối đa ' + fmtDeg(s.popMaxDeg) + '\n' +
        'Lỗi: ' + (s.issues.length ? s.issues.map(i => i.type + ' ×' + i.count + ' (tệ nhất f' + i.worstFrame + ': ' + i.worstValue + ')').join(' · ') : 'không có') +
        (stepRows ? '\nFrame ' + frameK() + ': trạng thái ' + (stepRows.step6_balance ? stepRows.step6_balance.state : '—') + ' · margin ' + fmtMm(stepRows.step6_balance ? stepRows.step6_balance.marginMm : null) + ' · XCOM ' + fmtMm(stepRows.step6_balance ? stepRows.step6_balance.xcomMarginMm : null) : '');
      status('Đã phân tích physics: ' + s.issueTypes + ' loại lỗi');
    } catch (e) { log('CASCADEUR lỗi physics:', e.message); status('Lỗi: ' + e.message); }
  };
  $('czPhysFix').onclick = () => {
    const sc = needSc(); const anim = needAnim(); if (!sc || !anim) return;
    if (!lastAnalysis) { $('czPhysCompare').textContent = 'Chạy "Phân tích clip" trước rồi mới sửa.'; return; }
    clipEdit((sc2, anim2) => {
      const r = K.applyPhysicsCorrections(sc2, anim2, lastAnalysis, {});
      $('czPhysCompare').textContent = 'Đã sửa physics (có hoàn tác):\n' +
        r.beforeAfter.map(x => '· ' + x.metric + ': ' + x.before + ' → ' + x.after).join('\n') +
        '\nGhi chú trượt: ' + (r.slideNote && r.slideNote.note ? r.slideNote.note : '—');
      lastAnalysis = K.analyzeClip(sc2, anim2, { contact: true });
    }, 'Cascadeur sửa physics');
  };

  /* ---------- [4] Retarget v2 ---------- */
  $('czRetGo').onclick = () => {
    const dst = needSc(); if (!dst) return;
    const srcSc = S.animSrc || dst;
    const srcAnim = S.anim;
    if (!srcAnim) return status('Chưa có clip nguồn');
    const mode = $('czRetMode').value;
    try {
      const t0 = Date.now();
      const r = K.retargetClip(srcSc, srcAnim, dst, { mode });
      if (!r.ok) { $('czRetOut').textContent = 'Retarget lỗi: ' + (r.missing || []).join('; '); return; }
      A.setAnim(r.anim);
      $('czRetOut').textContent = 'Retarget v2 (' + mode + ') xong trong ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s · map ' + r.map.mapped.length + '/' + (r.map.mapped.length + r.map.unmappedSrc.length) + ' xương · ' +
        'worldErr TB ' + r.meanWorldErrDeg + '° / tối đa ' + r.maxWorldErrDeg + '° · basisErr TB ' + r.meanBasisErrDeg + '° / tối đa ' + r.maxBasisErrDeg + '° · đầu cuối TB ' + r.meanEndPosMm + ' mm / tối đa ' + r.maxEndPosMm + ' mm · hipScale ' + r.hipScale + '\n' +
        'Chân: chìm ' + fmtMm(r.footBefore.maxSinkMm) + ' → ' + fmtMm(r.footAfter ? r.footAfter.maxSinkMm : null) + ' · trượt ' + fmtMm(r.footBefore.maxSlideMm) + ' → ' + fmtMm(r.footAfter ? r.footAfter.maxSlideMm : null) +
        (r.contact && r.contact.note ? ' · ' + r.contact.note : '') +
        (r.map.unmappedSrc.length ? '\nKhông map (nguồn): ' + r.map.unmappedSrc.join(', ') : '');
      status('Retarget v2 xong: ' + r.anim.name);
    } catch (e) { log('CASCADEUR lỗi retarget:', e.message); status('Lỗi: ' + e.message); }
  };

  /* ---------- [5] IK Fix B ---------- */
  $('czDragEnd').onclick = () => {
    const sc = needSc(); if (!sc) return;
    try {
      const p = S.anim ? POSE.sample(sc, S.anim, frameK()) : POSE.fromRest(sc);
      const chains = POSE.chainsOf(sc), ch = chains[$('czDragKey').value];
      if (!ch) return status('Không có chuỗi ' + $('czDragKey').value);
      const W = POSE.world(p), E = M.m4pos(W[ch.joints[2]]);
      $('czDragX').value = E[0].toFixed(2); $('czDragY').value = E[1].toFixed(2); $('czDragZ').value = (E[2] + 0.1).toFixed(2);
      status('Đích = đầu mút +100 mm về trước (+Z)');
    } catch (e) { status('Lỗi: ' + e.message); }
  };
  $('czDragGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const T = [val('czDragX'), val('czDragY'), val('czDragZ')];
    if (T.some(v => !isFinite(v))) return status('Nhập đủ X/Y/Z (m)');
    A.quickEdit(p => {
      const r = K.dragSolve(sc, p, $('czDragKey').value, T, {});
      if (!r.ok) { $('czDragOut').textContent = 'Kéo lỗi: ' + (r.missing || []).join('; '); return sc.joints; }
      $('czDragOut').textContent = 'Kéo ' + $('czDragKey').value + ' → (' + T.map(v => v.toFixed(2)).join(', ') + '): endErr ' + fmtMm(r.endErrMm) + ' · khớp giữa gập ' + fmtDeg(r.bendDeg) + (r.clamped ? ' · ĐÃ KẸP TẦM (đích ngoài tầm với)' : '');
      return r.joints;
    }, 'Cascadeur kéo IK Fix B');
  };
  $('czCalibGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    try {
      const r = K.calibratePoleAngleFixB(sc, $('czDragKey').value, { stepDeg: 10 });
      $('czDragOut').textContent = r.ok ? 'Hiệu chuẩn pole ' + $('czDragKey').value + ': góc tốt nhất ' + r.bestDeg + '° · sai số TB ' + fmtMm(r.bestMeanMm) + ' / tối đa ' + fmtMm(r.bestMaxMm) + ' (quét 0–360° bước 10°, KHÔNG hardcode 0°)' : 'Hiệu chuẩn lỗi: ' + (r.missing || []).join('; ');
    } catch (e) { status('Lỗi: ' + e.message); }
  };

  /* ---------- [6] Hình tay ---------- */
  $('czHandGo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const form = $('czHandForm').value, side = $('czHandSide').value;
    A.quickEdit(p => {
      const r = K.applyHandForm(p, sc, side, form, 1);
      const m = r.virtual || K.handFormMeasure(form);
      $('czHandOut').textContent = (r.ok ? 'Đã áp "' + r.label + '" tay ' + side + ' (' + r.appliedJoints + ' khớp). ' : 'Rig không có xương ngón — chỉ đo ảo. ') +
        'Đo ảo: đầu ngón–lòng bàn tay ' + m.tipPalmMm + ' mm (chuẩn ' + m.targetMm + ' mm) · DIP/PIP TB ' + m.dipPipMeanRatio + ' (chuẩn ~0,67) · trong ROM: ' + (m.withinRom ? 'có' : 'KHÔNG');
      return r.ok && r.appliedJoints ? sc.joints : sc.joints;
    }, 'Cascadeur hình tay');
  };

  /* ---------- hook phát lại: overlay COM + đồng bộ timeline riêng ---------- */
  let comHistCache = null, comHistAnim = null;
  S.hooks.push(f => {
    try {
      syncTransport();
      if (!S.anim || !TS()) return;
      if (!$('czLoop').checked && S.playing && S.frame >= S.anim.n - 1) { S.playing = false; syncTransport(); }
      if (!$('czComShow').checked) return;
      const sc = TS();
      if (comHistAnim !== S.anim) { comHistCache = null; comHistAnim = S.anim; }
      if (!comHistCache) { try { comHistCache = K.comTrajectory(sc, S.anim); } catch (e) { comHistCache = null; } }
      const v = K.vizData(sc, S.anim, Math.round(f), comHistCache);
      if (v.overlays) {
        const ov = v.overlays;
        if (ov.points) for (const pt of ov.points) VIEW.overlay.points.push(pt);
        if (ov.lines) for (const ln of ov.lines) VIEW.overlay.lines.push(ln);
        if (ov.big) for (const b of ov.big) VIEW.overlay.big.push(b);
        if (ov.handles) for (const h of ov.handles) VIEW.overlay.handles.push(h);
      }
    } catch (e) { /* overlay là hiển thị phụ — không làm sập khung hình */ }
  });
  S.onTarget.push(() => { try { syncTransport(); refreshAI(); } catch (e) { log('CASCADEUR lỗi: ' + e.message); } });
  S.onAnim.push(() => { try { comHistAnim = null; syncTransport(); } catch (e) { log('CASCADEUR lỗi: ' + e.message); } });
  syncTransport();

  /* API cho đội tích hợp: mount lại panel (nếu shell nạp lại), id panel, spec */
  A.CASCADEUR_UI = { panelId: 'czbox', paneId: 'p-pose', spec: K.PANEL_SPEC,
    remount: () => { const old = $('czbox'); if (old) old.remove(); /* nạp lại file 100 để dựng lại panel */ } };
})();
