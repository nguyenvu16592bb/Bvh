"use strict";
/* ===================================================================================
   246_ui_aigen_poseplus.js — giao diện Auto Pose+ (§6) + Auto Keyframe (§7)
   + Inbetweening (§8), tab Pose (#p-pose). IIFE, append panel #pkbox vào
   #p-pose lúc khởi tạo (KHÔNG sửa shell), sau #apbox/#poselibbox nếu có.
   Global: window.BVHAPP.POSEPLUS (logic 245_aigen_poseplus.js).
   GHI RÕ: mọi pose/keyframe/inbetween sinh ra là PROCEDURAL (key-pose → IK
   Fix B → nội suy, seed tái lập được) — KHÔNG phải AI model thật, KHÔNG phải
   mocap. AI thật: 6 adapter, 0 đã kết nối.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? để chạy
   được Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.POSEPLUS) return;
  const K = A.POSEPLUS, AP = A.AUTOPOSE, TS = () => S.target;
  const log = A.log, status = A.status;
  const val = id => { const e = $(id); return e ? +e.value : 0; };
  const txt = id => { const e = $(id); return e ? e.value : ''; };
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const fmtMm = v => (v == null ? '—' : (+v).toFixed(1) + ' mm');
  const fmtDeg = v => (v == null ? '—' : (+v).toFixed(2) + '°');
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const showRes = (r, okMsg) => {
    if (!r) return;
    if (r.ok === false) { status('Thiếu: ' + (r.missing || r.errors || []).join(' · ')); log('POSEPLUS thiếu:', (r.missing || r.errors || []).join('; ')); return; }
    if (r.missing && r.missing.length) status(okMsg + ' — thiếu: ' + r.missing.join(' · '));
    else status(okMsg);
  };
  /* Áp 1 pose {r,t} lên frame hiện tại qua A.quickEdit (có hoàn tác, mẫu 150). */
  const applyPoseToFrame = (sc, pose, label) => {
    if (!A.quickEdit) { status('Chưa có A.quickEdit — không áp được pose lên frame'); return; }
    A.quickEdit(p => {
      for (let j = 0; j < sc.nodes.length; j++) { p.r[j] = pose.r[j].slice(); p.t[j] = pose.t[j].slice(); }
      return sc.joints;
    }, label || 'Áp pose (Pose+)');
  };
  /* Pose gốc hiện tại: frame hiện tại của clip đang mở, fallback thế thủ. */
  const currentPose = sc => {
    const POSEG = (typeof POSE !== 'undefined') ? POSE : null;
    if (S.anim && POSEG) { try { return POSEG.sample(sc, S.anim, frameK()); } catch (e) {} }
    if (AP) { const r = AP.applyPose(sc, 'chien_dau', {}); if (r.ok) return r.pose; }
    return null;
  };

  const poseOpts = AP ? AP.POSE_IDS.map(id => '<option value="' + id + '">' + A.esc(AP.POSES[id].label) + '</option>').join('') : '';
  const modeOpts = K.MODE_IDS.map(id => '<option value="' + id + '">' + A.esc(K.INBETWEEN_MODES[id].label) + ' — ' + A.esc(K.INBETWEEN_MODES[id].use) + '</option>').join('');
  const formOpts = (A.AUTOPOSEFINGERS && A.AUTOPOSEFINGERS.formIds ? A.AUTOPOSEFINGERS.formIds() : [])
    .map(id => '<option value="' + id + '">' + A.esc(id) + '</option>').join('');

  /* bộ nhớ UI: biến thể vừa sinh + keyframe vừa phát hiện + inbetween vừa tạo */
  let variants = [];
  let detKeys = [];
  let lastIb = null;

  const box = document.createElement('div');
  box.id = 'pkbox';
  box.innerHTML =
    '<details class="sec" open><summary>Pose+ · Keyframe · Inbetweening (procedural) — §6/§7/§8</summary><div>' +
    '<div class="note"><b>Pose+ (procedural):</b> ' + A.esc(K.PROCEDURAL_NOTE) + '</div>' +
    '<div class="note">' + A.esc(K.NO_AI_KEY_NOTE) + '</div>' +
    /* [1] Pose tools */
    '<div class="row"><b>1 · Pose Tools (§6)</b> <span class="note">biến thể / ngẫu nhiên / gương / trộn / chấm điểm / lịch sử</span></div>' +
    '<div class="row">Tư thế gốc <select id="pkBasePose">' + poseOpts + '</select>' +
    ' Số biến thể <input id="pkCount" type="number" value="4" min="1" max="12" style="width:56px">' +
    ' Seed <input id="pkSeed" type="text" value="42" style="width:70px">' +
    ' Biên độ <input id="pkAmp" type="number" value="10" min="0" max="45" step="1" style="width:56px">°</div>' +
    '<div class="row">Hình tay <select id="pkHandForm"><option value="">(giữ nguyên)</option>' + formOpts + '<option value="random">ngẫu nhiên (seeded)</option></select>' +
    ' <label><input id="pkMirror" type="checkbox"> Gương 50% biến thể</label></div>' +
    '<div class="row"><button class="btn" id="pkGenVar">Sinh biến thể</button>' +
    ' <button class="btn sec" id="pkRandom">Ngẫu nhiên (seeded)</button>' +
    ' <button class="btn sec" id="pkMirrorCur">Gương pose hiện tại</button>' +
    ' <button class="btn sec" id="pkScoreCur">Chấm pose hiện tại</button></div>' +
    '<div class="row"><select id="pkVarSel" style="max-width:220px"></select>' +
    ' <button class="btn" id="pkApplyVar">Áp biến thể lên frame</button>' +
    ' <button class="btn sec" id="pkSaveHist">Lưu vào lịch sử</button></div>' +
    '<div class="note" id="pkVarOut">Chưa sinh biến thể — cùng seed ra cùng pose, khác seed ra khác pose (đo bằng góc khớp).</div>' +
    '<div class="row">Trộn A <select id="pkBlendA">' + poseOpts + '</select> → B <select id="pkBlendB">' + poseOpts + '</select>' +
    ' w <input id="pkBlendW" type="range" min="0" max="100" value="50" style="width:110px"> <span id="pkBlendWv">50%</span>' +
    ' <button class="btn sec" id="pkBlendGo">Trộn + áp</button></div>' +
    '<div class="row">Lịch sử <select id="pkHistSel" style="max-width:220px"></select>' +
    ' <button class="btn sec" id="pkHistApply">Khôi phục</button>' +
    ' <button class="btn sec" id="pkHistRefresh">Tải lại</button></div>' +
    '<div class="note" id="pkScoreOut">—</div>' +
    /* [2] Keyframe */
    '<div class="row"><b>2 · Auto Keyframe (§7)</b> <span class="note">tự phát hiện key từ motion — không phải RDP rút gọn</span></div>' +
    '<div class="row">Clip <select id="pkClipSel" style="max-width:240px"></select>' +
    ' <button class="btn sec" id="pkClipRefresh">Tải lại clip</button></div>' +
    '<div class="row"><button class="btn" id="pkDetect">Phát hiện keyframe</button>' +
    ' Ngưỡng lật hướng <input id="pkDirThr" type="number" value="55" min="10" max="170" step="5" style="width:56px">°' +
    ' Khoảng tối thiểu <input id="pkMinGap" type="number" value="3" min="1" max="10" style="width:48px">f</div>' +
    '<div class="row"><select id="pkKeySel" style="max-width:240px"></select>' +
    ' <button class="btn sec" id="pkKeyPoses">Lấy key pose từ clip</button></div>' +
    '<div class="note" id="pkKeyOut">Chưa phát hiện keyframe.</div>' +
    '<div class="row">Tối ưu keyframe: ngưỡng rebuild <input id="pkRotTol" type="number" value="0.5" min="0.1" max="2" step="0.1" style="width:56px">°' +
    ' <button class="btn" id="pkOptimize">Tối ưu (giữ key quan trọng)</button></div>' +
    '<div class="note" id="pkOptOut">Tối ưu bỏ key thừa NHƯNG giữ start/end/contact/impact — đo sai số rebuild thật.</div>' +
    /* [3] Inbetweening */
    '<div class="row"><b>3 · Inbetweening (§8)</b> <span class="note">Pose A→B / keyframe→keyframe / multi-pose</span></div>' +
    '<div class="row">A <select id="pkIbA">' + poseOpts + '</select> → B <select id="pkIbB">' + poseOpts + '</select></div>' +
    '<div class="row">Mode <select id="pkIbMode">' + modeOpts + '</select>' +
    ' <button class="btn sec" id="pkIbSuggest">Gợi ý mode</button></div>' +
    '<div class="row">Số frame <input id="pkIbFrames" type="number" value="30" min="2" max="120" style="width:56px">' +
    ' <label><input id="pkIbContact" type="checkbox" checked> Giữ tiếp xúc chân</label></div>' +
    '<div class="row"><button class="btn" id="pkIbGo">Tạo inbetween (xem trước)</button>' +
    ' <button class="btn sec" id="pkIbApply">Đưa vào clip</button>' +
    ' <button class="btn sec" id="pkIbKeys">Inbetween 2 key trong clip</button></div>' +
    '<div class="note" id="pkIbOut">Chưa tạo inbetween — xem trước đo đầu mút + chân giữ/tụt bao nhiêu mm trước khi đưa vào clip.</div>' +
    '</div></details>';
  const apbox = $('apbox'), plbox = $('poselibbox');
  if (plbox && plbox.parentNode === $('p-pose')) $('p-pose').insertBefore(box, plbox.nextSibling);
  else if (apbox && apbox.parentNode === $('p-pose')) $('p-pose').insertBefore(box, apbox.nextSibling);
  else $('p-pose').appendChild(box);

  const refreshVarSel = () => {
    const sel = $('pkVarSel');
    sel.innerHTML = variants.map((v, i) => '<option value="' + i + '">Biến thể #' + (i + 1) + ' (seed ' + A.esc(String(v.seed)) + ')' + (v.score ? ' — ' + v.score.score + 'đ' : '') + '</option>').join('');
  };
  const refreshHistSel = () => {
    const sel = $('pkHistSel');
    const hs = K.listHistory();
    sel.innerHTML = hs.map(h => '<option value="' + h.id + '">' + A.esc(h.name) + (h.score != null ? ' — ' + h.score + 'đ' : '') + '</option>').join('') || '<option value="">(trống)</option>';
  };
  const refreshClipSel = () => {
    const sc = TS();
    const sel = $('pkClipSel');
    if (!sc) { sel.innerHTML = '<option value="">(chưa có rig)</option>'; return; }
    const anims = sc.anims || [];
    sel.innerHTML = anims.map((a, i) => '<option value="' + i + '">' + A.esc(a.name || ('Clip ' + (i + 1))) + ' — ' + a.n + 'f</option>').join('') || '<option value="">(chưa có clip)</option>';
  };
  const basePoseOf = id => {
    const sc = needSc(); if (!sc || !AP) return null;
    const r = AP.applyPose(sc, id, {});
    return r.ok ? r.pose : null;
  };
  const varOut = r => {
    if (!r.ok) { $('pkVarOut').textContent = 'Thiếu: ' + (r.missing || []).join('; '); return; }
    variants = r.variants;
    refreshVarSel();
    const lines = r.variants.map((v, i) => '#' + (i + 1) + (v.mirrored ? ' (gương)' : '') + (v.handForm ? ' tay ' + v.handForm : '') + (v.score ? ' — ' + v.score.score + 'đ (' + v.score.grade + ')' : ''));
    $('pkVarOut').textContent = 'Đã sinh ' + r.count + ' biến thể (seed ' + r.seed + ', biên độ ' + r.amplitudeDeg + '°): ' + lines.join(' · ');
  };

  $('pkBlendW').addEventListener('input', () => { $('pkBlendWv').textContent = $('pkBlendW').value + '%'; });
  $('pkGenVar').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const base = basePoseOf(txt('pkBasePose')); if (!base) { status('Không áp được tư thế gốc'); return; }
    const r = K.variations(sc, base, { count: val('pkCount'), seed: txt('pkSeed') || '42',
      amplitudeDeg: val('pkAmp'), mirrorChance: $('pkMirror').checked ? 0.5 : 0,
      handForm: txt('pkHandForm') || null });
    showRes(r, 'Đã sinh ' + (r.ok ? r.count : 0) + ' biến thể');
    if (r.ok) varOut(r);
  });
  $('pkRandom').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const base = basePoseOf(txt('pkBasePose')); if (!base) { status('Không áp được tư thế gốc'); return; }
    const r = K.randomizePose(sc, base, txt('pkSeed') || '42', { amplitudeDeg: val('pkAmp'), handForm: txt('pkHandForm') || null });
    showRes(r, 'Pose ngẫu nhiên (seed ' + (txt('pkSeed') || '42') + ')');
    if (r.ok) { variants = [{ seed: r.seed, pose: r.pose, score: r.score, handForm: r.handForm, mirrored: r.mirrored }]; refreshVarSel(); $('pkVarOut').textContent = 'Pose ngẫu nhiên seeded — cùng seed ra cùng pose' + (r.score ? ' · ' + r.score.score + 'đ (' + r.score.grade + ')' : ''); }
  });
  $('pkMirrorCur').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const cur = currentPose(sc); if (!cur) { status('Không lấy được pose hiện tại'); return; }
    const r = K.mirrorPose(sc, cur, {});
    showRes(r, 'Đã gương pose hiện tại (lệch TB ' + (r.ok ? r.meanDeg : '—') + '°)');
    if (r.ok) applyPoseToFrame(sc, r.pose, 'Gương pose (Pose+)');
  });
  $('pkScoreCur').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const cur = currentPose(sc); if (!cur) { status('Không lấy được pose hiện tại'); return; }
    const r = K.scorePose(sc, cur, {});
    if (!r.ok) { showRes(r, ''); return; }
    const ps = r.parts;
    $('pkScoreOut').textContent = 'Điểm pose hiện tại: ' + r.score + '/100 (' + r.grade + ') — ' +
      Object.keys(ps).map(k => k + ' ' + ps[k].score + 'đ').join(' · ') + '. Thang theo phép đo 149/151 (không bịa).';
    status('Pose hiện tại: ' + r.score + '/100 (' + r.grade + ')');
  });
  $('pkApplyVar').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const i = +($('pkVarSel').value || 0);
    if (!variants[i]) { status('Chưa có biến thể để áp'); return; }
    applyPoseToFrame(sc, variants[i].pose, 'Áp biến thể Pose+ #' + (i + 1));
    status('Đã áp biến thể #' + (i + 1) + ' lên frame hiện tại');
  });
  $('pkSaveHist').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const i = +($('pkVarSel').value || 0);
    const pose = variants[i] ? variants[i].pose : currentPose(sc);
    if (!pose) { status('Không có pose để lưu'); return; }
    const r = K.addHistory(sc, pose, { name: variants[i] ? 'Biến thể #' + (i + 1) : 'Pose hiện tại', source: 'poseplus-ui', seed: variants[i] ? variants[i].seed : null });
    showRes(r, 'Đã lưu vào lịch sử (' + (r.ok ? r.count : 0) + ' pose)');
    if (r.ok) refreshHistSel();
  });
  $('pkBlendGo').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const a = basePoseOf(txt('pkBlendA')), b = basePoseOf(txt('pkBlendB'));
    if (!a || !b) { status('Không áp được 2 tư thế trộn'); return; }
    const w = val('pkBlendW') / 100;
    const r = K.blendPoses(sc, a, b, w, {});
    showRes(r, 'Đã trộn w=' + w + ' (gần A ' + (r.ok ? r.simToA.meanDeg : '—') + '° · gần B ' + (r.ok ? r.simToB.meanDeg : '—') + '°)');
    if (r.ok) applyPoseToFrame(sc, r.pose, 'Trộn pose (Pose+)');
  });
  $('pkHistApply').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const id = txt('pkHistSel'); if (!id) { status('Lịch sử trống'); return; }
    const r = K.restoreHistory(sc, id);
    showRes(r, 'Đã khôi phục "' + (r.ok ? r.name : '') + '"');
    if (r.ok) applyPoseToFrame(sc, r.pose, 'Khôi phục pose (Pose+)');
  });
  $('pkHistRefresh').addEventListener('click', refreshHistSel);

  $('pkClipRefresh').addEventListener('click', refreshClipSel);
  $('pkDetect').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const anim = (sc.anims || [])[+($('pkClipSel').value || 0)];
    if (!anim) { status('Chưa có clip để phát hiện keyframe'); return; }
    const r = K.detectKeyframes(sc, anim, { dirThrDeg: val('pkDirThr'), minGap: val('pkMinGap') });
    showRes(r, 'Phát hiện ' + (r.ok ? r.count : 0) + ' keyframe');
    if (r.ok) {
      detKeys = r.keys;
      $('pkKeySel').innerHTML = detKeys.map(k => '<option value="' + k.f + '">f' + k.f + ' — ' + k.type + ' (' + k.score + 'đ)</option>').join('');
      $('pkKeyOut').textContent = 'Clip "' + anim.name + '" (' + anim.n + 'f): ' + r.count + ' key — ' +
        Object.keys(r.byType).map(t => t + ' ' + r.byType[t]).join(', ') + '. Ngưỡng: peak ≥ ' + r.thresholds.peakThrDeg + '°/f, lật hướng ≥ ' + r.thresholds.dirThrDeg + '°, tiếp xúc ≤ 2 mm.';
    }
  });
  $('pkKeyPoses').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const anim = (sc.anims || [])[+($('pkClipSel').value || 0)];
    if (!anim) { status('Chưa có clip'); return; }
    const r = K.keyPosesFromAnim(sc, anim, {});
    showRes(r, 'Đã lấy ' + (r.ok ? r.count : 0) + ' key pose từ clip');
    if (r.ok) { variants = r.keys.map(k => ({ seed: 'clip@f' + k.frame, pose: k.pose, score: null })); refreshVarSel(); $('pkVarOut').textContent = 'Key pose từ clip: ' + r.keys.map(k => 'f' + k.frame + ' (' + k.type + ')').join(' · ') + ' — đã đưa vào danh sách biến thể để áp.'; }
  });
  $('pkOptimize').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const anim = (sc.anims || [])[+($('pkClipSel').value || 0)];
    if (!anim) { status('Chưa có clip để tối ưu'); return; }
    const r = K.optimizeKeyframes(sc, anim, { rotTolDeg: val('pkRotTol') });
    if (!r.ok) { showRes(r, ''); return; }
    $('pkOptOut').textContent = 'Tối ưu "' + anim.name + '": giữ ' + r.kept.keptKeys + '/' + r.kept.origKeys + ' key (giảm ' + r.kept.reductionPct + '%) · rebuild max ' + r.err.maxDeg + '° / TB ' + r.err.meanDeg + '° / vị trí max ' + r.err.maxMm + ' mm (ngưỡng ' + r.rotTolDeg + '°) — ' + (r.withinTol ? 'ĐẠT' : 'VƯỢT NGƯỠNG') + ' · ép giữ ' + r.forcedFrames.length + ' key (' + r.keepTypes.join('/') + '). Baseline không ép giữ: ' + r.baseline.keptKeys + ' key, max ' + r.baseline.maxDeg + '°.';
    status('Tối ưu keyframe: giảm ' + r.kept.reductionPct + '%, rebuild max ' + r.err.maxDeg + '°');
  });

  $('pkIbSuggest').addEventListener('click', () => {
    const mt = prompt('Loại chuyển động (walk/run/attack/idle/jump…)?', 'walk');
    const sk = prompt('Loại đoạn (transition/cycle/impact/contact…)?', 'transition');
    const s = K.chooseMode(mt || 'walk', sk || 'transition');
    $('pkIbMode').value = s.mode;
    $('pkIbOut').textContent = 'Gợi ý mode: ' + s.mode + ' (' + K.INBETWEEN_MODES[s.mode].label + ') — ' + s.reason;
  });
  $('pkIbGo').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const a = basePoseOf(txt('pkIbA')), b = basePoseOf(txt('pkIbB'));
    if (!a || !b) { status('Không áp được 2 tư thế A/B'); return; }
    const r = K.inbetween(sc, a, b, { mode: txt('pkIbMode'), frames: val('pkIbFrames'), preserveContact: $('pkIbContact').checked });
    if (!r.ok) { showRes(r, ''); return; }
    lastIb = r.anim;
    $('pkIbOut').textContent = 'Xem trước inbetween ' + r.mode + ' (' + r.frames + 'f): đầu mút lệch ' + r.endsExact.startMaxDeg + '°/' + r.endsExact.endMaxDeg + '°' +
      (r.contactKept && r.contactKept.maxDriftMm != null ? ' · chân giữa đoạn trôi ' + r.contactKept.maxDriftMm + ' mm' : '') +
      (r.contactKept && r.contactKept.note ? ' · ' + r.contactKept.note : '') +
      (r.velocityContinuity ? ' · nhảy gia tốc tại biên ' + r.velocityContinuity.maxAccelJumpDeg + '°/frame²' : '') + '. Bấm "Đưa vào clip" để lưu.';
    status('Inbetween ' + r.mode + ' xong — xem trước ở trên');
  });
  $('pkIbApply').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    if (!lastIb) { status('Chưa có inbetween để đưa vào clip — bấm "Tạo inbetween" trước'); return; }
    sc.anims = sc.anims || [];
    sc.anims.push(lastIb);
    if (A.setAnim) A.setAnim(lastIb);
    status('Đã đưa inbetween "' + lastIb.name + '" (' + lastIb.n + 'f) vào clip');
  });
  $('pkIbKeys').addEventListener('click', () => {
    const sc = needSc(); if (!sc) return;
    const anim = (sc.anims || [])[+($('pkClipSel').value || 0)];
    if (!anim) { status('Chưa có clip — chọn clip ở mục 2'); return; }
    if (detKeys.length < 2) { status('Cần ≥ 2 keyframe đã phát hiện — bấm "Phát hiện keyframe" ở mục 2 trước'); return; }
    const f0 = detKeys[0].f, f1 = detKeys[detKeys.length - 1].f;
    const r = K.inbetweenKeys(sc, anim, f0, f1, { mode: txt('pkIbMode'), preserveContact: $('pkIbContact').checked });
    if (!r.ok) { showRes(r, ''); return; }
    sc.anims.push(r.anim);
    if (A.setAnim) A.setAnim(r.anim);
    $('pkIbOut').textContent = 'Inbetween keyframe f' + f0 + '→f' + f1 + ' mode ' + r.mode + ': đầu mút lệch ' + r.measured.endsDeltaDeg + '° (phải = 0°) · nội thất đổi tối đa ' + r.measured.interiorMaxDeltaDeg + '° · chân trôi ' + r.measured.maxFootDriftMm + ' mm. Đã đưa vào clip "' + r.anim.name + '".';
    status('Inbetween keyframe xong: ' + r.anim.name);
  });

  refreshHistSel();
  refreshClipSel();
})();
