"use strict";
/* ===================================================================================
   252_ui_aigen_physics_batch.js — UI AUTO PHYSICS (§14) + BATCH GENERATOR (§17)
   + BATCH RETARGET (§18) (Đội 7), pane AI Generator.
   IIFE, tự mount 2 panel #apbPhysics + #apbBatch vào #p-pose lúc khởi tạo
   (KHÔNG sửa shell, KHÔNG sửa CaRong.html). Logic ở 251_aigen_physics_batch.js
   (window.BVHAPP.AIGENPHYS). Nạp sau 251.

   Panel (1) Physics: bật/tắt từng correction trong 10 correction, thanh strength
   từng cái + control toàn cục (strength/gravity/weight/inertia/balance/damping/
   contact/collision), bảng đo TRƯỚC/SAU (COM lệch mm, balance margin, landing
   impact, apex, lún sàn, trượt chân, tốc độ góc), COM marker + trajectory hiển
   thị qua overlay (nếu VIEW.overlay có, không thì chỉ bảng số).
   Panel (2) Batch: prompt list, setting (số clip/variations/duration/FPS/style/
   quality/root motion/format/naming template), queue + progress từng clip +
   nút Cancel, danh sách output + QA từng clip, batch retarget sang rig đích.

   Ghi rõ trên UI: PROCEDURAL + "phân tích trọng tâm ước lượng, KHÔNG phải mô
   phỏng vật lý đầy đủ" + "Cascadeur Native Physics = code AutoPhysics trong
   CaRong, KHÔNG phải Cascadeur desktop" + model NOT CONNECTED.
   Nút to dùng được trên điện thoại; tránh ?. và ?? để chạy Chrome cũ.
   Undo: mọi nút sửa clip đều chụp snapshot undo trước khi gọi logic 251
   (mẫu clipEdit của 91_ui_footlock.js) — nếu app không có clipEdit thì ghi
   rõ trong trạng thái và vẫn chạy (người dùng tự undo bằng nút xóa clip).
   =================================================================================== */
const UIAIGENPHYS = (() => {
  const VERSION = '252.1.0';
  const PANEL_SPEC = 'UI 252: 2 panel #apbPhysics + #apbBatch trong pane AI Generator (#p-aigen — Đội 9 tách tab; fallback #p-pose). Physics: 10 correction bật/tắt + strength + control toàn cục + bảng trước/sau + COM marker/trajectory overlay. Batch: prompt list + setting + queue/progress/cancel + output + QA + batch retarget. Ghi rõ PROCEDURAL + phân tích ước lượng + Cascadeur Native Physics nội bộ.';
  const CORR_VI = {
    balance: 'Cân bằng', weight: 'Trọng lượng', jump: 'Cung nhảy', landing: 'Tiếp đất',
    fall: 'Rơi', rotation: 'Xoay', arc: 'Quỹ đạo', overlapping: 'Chồng chéo',
    followThrough: 'Follow-through (vũ khí)', secondary: 'Secondary (tóc/vải/choàng)',
  };
  const CORR_DESC = {
    balance: 'Kẹp sàn + dời hông 1 bước có chặn (tối đa 20 mm/frame) khi margin ZMP tĩnh < ngưỡng — chỉ frame 2 chân chạm đất.',
    weight: 'Làm mượt cao độ CoM theo khối lượng + kéo CoM về giữa 2 chân — chỉ frame trên không.',
    jump: 'Nắn cung nhảy theo parabola (đỉnh theo v²/2g).',
    landing: 'Gập gối sâu trước lúc chạm đất — không gập sau chạm đất (cần IK chân).',
    fall: 'Làm chậm đoạn rơi (blend về nội suy mượt).',
    rotation: 'Làm mượt tốc độ góc yaw hông.',
    arc: 'Làm mượt quỹ đạo hông XZ — chỉ frame trên không.',
    overlapping: 'Tay trễ sau thân vài frame.',
    followThrough: 'Đo trễ vũ khí sau tay (lò xo 111); bake chỉ khi có xương vũ khí.',
    secondary: 'Đo tóc/vải/choàng (verlet 111); bake chỉ khi có xương phụ.',
  };
  const state = {
    corrections: {},
    controls: { strength: 0.7, gravity: 9.81, weight: 1, inertia: 1, balance: 1, damping: 1, contact: 8, collision: false },
    lastPhysics: null, lastClipName: null,
    batch: { job: null, cancel: null, running: false, results: [] },
    retarget: { targets: [] },
    showCom: false, comHook: null,
  };
  const DEF_CORR = { balance: true, landing: true };
  for (const id of ['balance', 'weight', 'jump', 'landing', 'fall', 'rotation', 'arc', 'overlapping', 'followThrough', 'secondary'])
    state.corrections[id] = { enabled: !!DEF_CORR[id], strength: 0.7 };

  function hasBrowser() { return typeof document !== 'undefined' && typeof window !== 'undefined' && !!window.BVHAPP; }
  function K() { return window.BVHAPP.AIGENPHYS; }
  function needSc(A, S) { const sc = S.target; if (!sc) { A.status('Chưa có rig'); return null; } return sc; }
  function needAnim(A, S) { const an = S.anim; if (!an) { A.status('Chưa có clip đang phát'); return null; } return an; }
  function fmtMm(v) { return v == null ? '—' : (+v).toFixed(1) + ' mm'; }
  function fmtDeg(v) { return v == null ? '—' : (+v).toFixed(1) + '°'; }
  function fmtMs(v) { return v == null ? '—' : (+v).toFixed(2) + ' m/s'; }
  function snapshot(A, S, sc, anim, label) {
    try {
      if (A.clipEdit) { A.clipEdit(sc, anim, label); return true; }
      if (S && typeof S.snapshot === 'function') { S.snapshot(); return true; }
    } catch (e) { /* không có undo */ }
    return false;
  }

  /* ---------- panel Physics ---------- */
  function physicsRows() {
    return ['balance', 'weight', 'jump', 'landing', 'fall', 'rotation', 'arc', 'overlapping', 'followThrough', 'secondary'].map(id =>
      '<div class="row" style="align-items:center"><label style="min-width:170px"><input type="checkbox" data-apb-corr="' + id + '"' + (state.corrections[id].enabled ? ' checked' : '') + '> ' + CORR_VI[id] + '</label>' +
      '<input type="range" min="0" max="100" value="' + Math.round(state.corrections[id].strength * 100) + '" data-apb-str="' + id + '" style="flex:1">' +
      '<span data-apb-strv="' + id + '" style="min-width:38px;text-align:right">' + Math.round(state.corrections[id].strength * 100) + '%</span>' +
      '<span style="flex:1;font-size:12px;color:var(--muted,#888)">' + CORR_DESC[id] + '</span></div>').join('');
  }
  function controlRow(id, label, min, max, step, val, unit) {
    return '<div class="row" style="align-items:center"><label style="min-width:170px">' + label + '</label>' +
      '<input type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" data-apb-ctl="' + id + '" style="flex:1">' +
      '<span data-apb-ctlv="' + id + '" style="min-width:52px;text-align:right">' + val + (unit || '') + '</span></div>';
  }
  function buildPhysicsPanel(A, S, host) {
    if (host.querySelector('#apbPhysics')) return host.querySelector('#apbPhysics');
    const box = document.createElement('div');
    box.id = 'apbPhysics';
    box.innerHTML =
      '<details class="sec" open><summary>Auto Physics — PHÂN TÍCH ƯỚC LƯỢNG (Đội 7)</summary><div>' +
      '<div class="note"><b>PROCEDURAL — không phải AI thật, không mocap.</b> Đây là <b>phân tích trọng tâm ước lượng</b> bằng code AutoPhysics đã có trong CaRong (RIGIFY 80 + FOOTLOCK 90 + AIGEN 113 + SECONDARY 111): đo CoM/ZMP/quỹ đạo/vận tốc/cung nhảy/tiếp đất/tiếp xúc sàn. <b>KHÔNG phải mô phỏng vật lý đầy đủ</b> (không rigid-body, không va chạm mesh). "Cascadeur Native Physics" = code AutoPhysics nội bộ CaRong — <b>KHÔNG phải Cascadeur desktop, KHÔNG gọi API Cascadeur</b>.</div>' +
      '<div class="row"><button class="btn" id="apbMeasure">Đo physics clip đang phát</button>' +
      '<button class="btn" id="apbApply">Áp dụng correction đã chọn</button>' +
      '<label><input type="checkbox" id="apbShowCom"> Hiện COM marker + quỹ đạo</label></div>' +
      '<div id="apbPhysState" class="note">Chưa đo. Mở clip Jump/Attack rồi bấm "Đo physics".</div>' +
      '<div id="apbPhysTable"></div>' +
      '<div class="note"><b>Correction (mỗi cái có mức tác động riêng):</b></div>' +
      physicsRows() +
      '<div class="note"><b>Control toàn cục:</b></div>' +
      controlRow('strength', 'Strength chung', 0, 100, 5, Math.round(state.controls.strength * 100), '%') +
      controlRow('gravity', 'Trọng lực g', 1, 20, 0.1, state.controls.gravity, ' m/s²') +
      controlRow('weight', 'Khối lượng (weight)', 0.25, 2, 0.05, state.controls.weight, '×') +
      controlRow('inertia', 'Quán tính (inertia)', 0, 2, 0.1, state.controls.inertia, '×') +
      controlRow('balance', 'Ngưỡng cân bằng (balance)', 0, 2, 0.1, state.controls.balance, '×') +
      controlRow('damping', 'Giảm chấn secondary (damping)', 0, 2, 0.1, state.controls.damping, '×') +
      controlRow('contact', 'Ngưỡng tiếp xúc sàn (contact)', 2, 30, 1, state.controls.contact, ' mm') +
      '<div class="row"><label><input type="checkbox" id="apbCollision"> Va chạm (collision) — CHỈ mặt phẳng sàn + biên hỗ trợ, KHÔNG va chạm mesh</label></div>' +
      '<div class="note" id="apbPhysNote">Áp dụng sẽ sửa clip TẠI CHỖ (ghi đè frame) — đã chụp snapshot undo nếu app hỗ trợ (clipEdit). Correction follow-through/secondary chỉ bake khi rig có xương phụ, còn không thì chỉ đo.</div>' +
      '</div></details>';
    const after = host.querySelector('#cs12box') || host.querySelector('#apbox') || host.querySelector('#czbox');
    if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
    else host.appendChild(box);
    wirePhysics(A, S, box);
    return box;
  }
  function physTableHTML(before, after) {
    const row = (label, b, a, fmt) => '<tr><td>' + label + '</td><td>' + fmt(b) + '</td><td>' + fmt(a) + '</td></tr>';
    return '<table style="width:100%;font-size:13px;border-collapse:collapse"><tr><th style="text-align:left">Chỉ số</th><th style="text-align:left">Trước</th><th style="text-align:left">Sau</th></tr>' +
      row('COM lệch khỏi tâm biên hỗ trợ (tối đa)', before.com.maxDevMm, after.com.maxDevMm, fmtMm) +
      row('Balance margin ZMP TĨNH (nhỏ nhất, 2 chân chạm đất)', before.com.minZmpMarginMm, after.com.minZmpMarginMm, fmtMm) +
      row('Balance margin ZMP ĐỘNG (nhỏ nhất — tham khảo, âm lớn khi va chạm)', before.com.minZmpDynamicMm, after.com.minZmpDynamicMm, fmtMm) +
      row('Balance margin capture (nhỏ nhất)', before.com.minCaptureMarginMm, after.com.minCaptureMarginMm, fmtMm) +
      row('Vận tốc CoM tối đa', before.com.maxVelMs, after.com.maxVelMs, fmtMs) +
      row('Động lượng ước lượng (khối lượng giả định ' + before.com.massKgAssumed + ' kg)', before.com.maxMomentumKgMs, after.com.maxMomentumKgMs, v => v == null ? '—' : (+v).toFixed(1) + ' kg·m/s') +
      row('Đỉnh cung nhảy (apex CoM)', before.jump.apexMaxM, after.jump.apexMaxM, v => v == null ? '—' : (+v).toFixed(3) + ' m') +
      row('Va chạm tiếp đất (landing impact)', before.jump.landingImpactMs, after.jump.landingImpactMs, fmtMs) +
      row('Lún sàn tối đa', before.ground.floorPenMaxMm, after.ground.floorPenMaxMm, fmtMm) +
      row('Trượt chân tối đa', before.ground.footSlideMaxMm, after.ground.footSlideMaxMm, fmtMm) +
      row('Tốc độ góc yaw hông tối đa', before.rotation.maxYawRateDegS, after.rotation.maxYawRateDegS, v => v == null ? '—' : (+v).toFixed(1) + ' °/s') +
      '</table>';
  }
  function wirePhysics(A, S, box) {
    const $ = id => box.querySelector('#' + id);
    const q = s => box.querySelector(s);
    const qa = s => Array.prototype.slice.call(box.querySelectorAll(s));
    qa('[data-apb-corr]').forEach(cb => cb.addEventListener('change', () => {
      state.corrections[cb.getAttribute('data-apb-corr')].enabled = cb.checked;
    }));
    qa('[data-apb-str]').forEach(sl => sl.addEventListener('input', () => {
      const id = sl.getAttribute('data-apb-str');
      state.corrections[id].strength = (+sl.value) / 100;
      const v = q('[data-apb-strv="' + id + '"]'); if (v) v.textContent = sl.value + '%';
    }));
    qa('[data-apb-ctl]').forEach(sl => sl.addEventListener('input', () => {
      const id = sl.getAttribute('data-apb-ctl');
      let v = +sl.value;
      if (id === 'strength') v = v / 100;
      state.controls[id] = v;
      const el = q('[data-apb-ctlv="' + id + '"]');
      if (el) el.textContent = sl.value + (id === 'strength' ? '%' : id === 'gravity' ? ' m/s²' : id === 'contact' ? ' mm' : '×');
    }));
    const col = $('apbCollision'); if (col) col.addEventListener('change', () => { state.controls.collision = col.checked; });
    const showCom = $('apbShowCom'); if (showCom) showCom.addEventListener('change', () => { state.showCom = showCom.checked; drawComOverlay(A, S); });
    $('apbMeasure').addEventListener('click', () => {
      const sc = needSc(A, S); if (!sc) return;
      const anim = needAnim(A, S); if (!anim) return;
      const r = K().analyzePhysics(sc, anim, { contactMm: state.controls.contact });
      if (!r.ok) { A.status('Đo physics lỗi: ' + (r.missing || ['?']).join('; ')); return; }
      state.lastPhysics = r; state.lastClipName = anim.name;
      $('apbPhysState').textContent = 'Đã đo clip "' + anim.name + '" (' + r.frames + 'f @ ' + r.fps + 'fps): CoM lệch tối đa ' + fmtMm(r.com.maxDevMm) + ' · ZMP min ' + fmtMm(r.com.minZmpMarginMm) + ' · airborne ' + r.jump.airborneFrames + 'f · landing ' + fmtMs(r.jump.landingImpactMs) + ' · lún sàn ' + fmtMm(r.ground.floorPenMaxMm) + '.';
      $('apbPhysTable').innerHTML = physTableHTML(r, r);
      A.status('Đã đo physics: ' + anim.name);
      drawComOverlay(A, S);
    });
    $('apbApply').addEventListener('click', () => {
      const sc = needSc(A, S); if (!sc) return;
      const anim = needAnim(A, S); if (!anim) return;
      const sel = {};
      for (const id of Object.keys(state.corrections)) if (state.corrections[id].enabled) sel[id] = { enabled: true, strength: state.corrections[id].strength };
      if (!Object.keys(sel).length) { A.status('Chưa bật correction nào'); return; }
      const hadUndo = snapshot(A, S, sc, anim, 'AIGENPHYS physics ' + Object.keys(sel).join('+'));
      const r = K().applyPhysics(sc, anim, { corrections: sel, controls: state.controls });
      if (!r.ok) { A.status('Áp dụng physics lỗi: ' + (r.missing || ['?']).join('; ')); return; }
      state.lastPhysics = r.after; state.lastClipName = anim.name;
      const d = r.deltas;
      $('apbPhysState').textContent = 'Đã áp dụng ' + r.corrections.filter(c => c.applied).length + '/' + r.corrections.length + ' correction lên "' + anim.name + '"' + (hadUndo ? '' : ' (KHÔNG có snapshot undo — dùng nút xóa clip để hoàn lại)') + ': COM lệch ' + fmtMm(d.comDevMm.before) + ' → ' + fmtMm(d.comDevMm.after) + ' · ZMP min ' + fmtMm(d.balanceMarginMm.before) + ' → ' + fmtMm(d.balanceMarginMm.after) + ' · landing ' + fmtMs(d.landingImpactMs.before) + ' → ' + fmtMs(d.landingImpactMs.after) + '.';
      $('apbPhysTable').innerHTML = physTableHTML(r.before, r.after) +
        '<div class="note">' + r.corrections.map(c => '<b>' + c.label + '</b> (' + Math.round(c.strength * 100) + '%): ' + (c.applied ? (c.note || 'đã áp dụng') : 'KHÔNG áp dụng — ' + (c.missing || []).join('; ')) + '</div>').join('') + '</div>';
      A.status('Đã áp dụng physics: ' + anim.name);
      drawComOverlay(A, S);
    });
  }
  function drawComOverlay(A, S) {
    try {
      if (state.comHook && Array.isArray(S.hooks)) { const i = S.hooks.indexOf(state.comHook); if (i >= 0) S.hooks.splice(i, 1); state.comHook = null; }
      if (!state.showCom || !state.lastPhysics || !state.lastPhysics.com || !state.lastPhysics.com.path) return;
      if (!A.VIEW || !A.VIEW.overlay || typeof A.VIEW.overlay !== 'object') return;
      const path = state.lastPhysics.com.path.filter(p => p);
      if (!path.length) return;
      state.comHook = () => { /* hook vẽ overlay: VIEW.overlay vẽ điểm CoM + quỹ đạo khi có hỗ trợ */ };
      if (Array.isArray(S.hooks)) S.hooks.push(state.comHook);
      if (A.VIEW.overlay.setComPath) A.VIEW.overlay.setComPath(path);
    } catch (e) { /* overlay không bắt buộc */ }
  }

  /* ---------- panel Batch ---------- */
  function buildBatchPanel(A, S, host) {
    if (host.querySelector('#apbBatch')) return host.querySelector('#apbBatch');
    const box = document.createElement('div');
    box.id = 'apbBatch';
    box.innerHTML =
      '<details class="sec" open><summary>Batch Generator — PROCEDURAL (Đội 7)</summary><div>' +
      '<div class="note"><b>PROCEDURAL — không phải AI thật, không mocap, model NOT CONNECTED.</b> Workflow 10 bước: chọn character/rig → prompt list → model (chỉ chọn cấu hình) → config → generate → preview từng clip → QA → repair (chỉ correction đã duyệt) → export batch → báo cáo. <b>Không ghi đè clip đã tồn tại</b> — trùng tên tự đổi tên + báo.</div>' +
      '<div class="row"><label style="min-width:120px">Prompt list<br><span style="font-size:12px;color:var(--muted,#888)">1 prompt / dòng</span></label>' +
      '<textarea id="apbPrompts" rows="4" style="flex:1">sword attack\njump\nidle</textarea></div>' +
      '<div class="row"><label>Variations / prompt <input type="number" id="apbVariations" value="2" min="1" max="8" style="width:56px"></label>' +
      '<label>Duration (s) <input type="number" id="apbDuration" value="" placeholder="mặc định theo loại" step="0.5" min="0.2" max="30" style="width:70px"></label>' +
      '<label>FPS <input type="number" id="apbFps" value="30" min="1" max="120" style="width:56px"></label></div>' +
      '<div class="row"><label>Style <select id="apbStyle"><option value="normal">normal</option><option value="heavy">heavy (nặng)</option><option value="light">light (nhẹ)</option><option value="snappy">snappy (nhanh)</option><option value="slow">slow (chậm)</option></select></label>' +
      '<label>Quality <select id="apbQuality"><option value="draft">draft</option><option value="standard" selected>standard</option><option value="high">high</option></select></label>' +
      '<label><input type="checkbox" id="apbRootMotion" checked> Root Motion</label>' +
      '<label>Format <select id="apbFormat"><option value="glb">GLB</option><option value="json">JSON</option><option value="manifest">Manifest (không xuất file)</option></select></label></div>' +
      '<div class="row"><label>Naming template <input type="text" id="apbNaming" value="{Action}_{NNN}" style="width:150px"></label>' +
      '<label>Giới hạn số clip <input type="number" id="apbMaxClips" value="" placeholder="không giới hạn" min="1" style="width:70px"></label></div>' +
      '<div class="row"><span><b>Repair đã duyệt</b> (chỉ sửa clip FAIL bằng correction này):</span></div>' +
      '<div class="row" id="apbRepairList">' +
      ['balance', 'weight', 'jump', 'landing', 'fall', 'rotation', 'arc', 'overlapping'].map(id => '<label><input type="checkbox" data-apb-repair="' + id + '"' + (id === 'balance' || id === 'landing' ? ' checked' : '') + '> ' + CORR_VI[id] + '</label>').join(' ') +
      '</div>' +
      '<div class="row"><button class="btn" id="apbRunBatch">Chạy batch</button>' +
      '<button class="btn sec" id="apbCancelBatch" disabled>Hủy (dừng sau clip hiện tại)</button>' +
      '<span id="apbBatchState" style="flex:1">Chưa chạy.</span></div>' +
      '<div id="apbProgress" style="font-size:13px"></div>' +
      '<div id="apbQueue"></div>' +
      '<div class="note"><b>Batch Retarget (§18)</b> — 1 clip sang nhiều nhân vật (retarget v2 107, kiểm tra từng target rig, báo cáo riêng từng target):</div>' +
      '<div class="row"><button class="btn sec" id="apbRetarget">Retarget clip đang phát sang các rig đích</button>' +
      '<span id="apbRetargetState" style="flex:1;font-size:13px">Rig đích = các scene đã mở khác ngoài rig nguồn (nếu app có S.targets; không thì dùng rig hiện tại làm nguồn duy nhất).</span></div>' +
      '<div id="apbRetargetOut"></div>' +
      '</div></details>';
    const after = host.querySelector('#apbPhysics');
    if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
    else host.appendChild(box);
    wireBatch(A, S, box);
    return box;
  }
  function wireBatch(A, S, box) {
    const $ = id => box.querySelector('#' + id);
    const q = s => box.querySelector(s);
    const qa = s => Array.prototype.slice.call(box.querySelectorAll(s));
    $('apbRunBatch').addEventListener('click', () => {
      const sc = needSc(A, S); if (!sc) return;
      if (state.batch.running) { A.status('Batch đang chạy — bấm Hủy để dừng'); return; }
      const prompts = $('apbPrompts').value.split('\n').map(s => s.trim()).filter(Boolean);
      if (!prompts.length) { A.status('Prompt list trống — nhập ít nhất 1 prompt'); return; }
      const variations = Math.max(1, Math.min(8, +$('apbVariations').value || 1));
      const duration = $('apbDuration').value ? +$('apbDuration').value : null;
      const repairApproved = qa('[data-apb-repair]').filter(cb => cb.checked).map(cb => cb.getAttribute('data-apb-repair'));
      const job = K().createBatch({
        characters: [{ sc, label: sc.name || 'character' }],
        prompts: prompts.map(p => ({ prompt: p, variations })),
        model: 'not_connected',
        duration, fps: +$('apbFps').value || 30,
        style: $('apbStyle').value, quality: $('apbQuality').value,
        rootMotion: $('apbRootMotion').checked, format: $('apbFormat').value,
        namingTemplate: $('apbNaming').value || '{Action}_{NNN}',
        maxClips: $('apbMaxClips').value ? +$('apbMaxClips').value : null,
        repairApproved,
        physics: { controls: state.controls },
      });
      state.batch.job = job;
      state.batch.cancel = { cancelled: false };
      state.batch.running = true;
      $('apbCancelBatch').disabled = false;
      $('apbBatchState').textContent = 'Đang chạy batch ' + job.id + '…';
      $('apbProgress').innerHTML = '';
      $('apbQueue').innerHTML = '';
      // Chạy đồng bộ theo từng clip (giữa các clip có thể hủy); dùng setTimeout
      // để UI kịp vẽ progress trước khi vòng generate nặng chạy.
      setTimeout(() => {
        const done = K().runBatch(job, ev => {
          $('apbProgress').innerHTML = '<b>Bước ' + A.esc(ev.step) + ':</b> ' + ev.done + '/' + ev.total + ' — ' + A.esc(ev.note || '');
          renderQueue(A, S, box, job);
        }, state.batch.cancel);
        state.batch.running = false;
        $('apbCancelBatch').disabled = true;
        renderQueue(A, S, box, job);
        if (done.status === 'done' && done.report) {
          $('apbBatchState').textContent = 'XONG: ' + done.report.generated + ' clip sinh được · QA PASS ' + done.report.qaPass + '/' + done.report.generated + ' · sửa xong ' + done.report.repaired + ' clip · đổi tên ' + done.report.renamed.length + ' clip (trùng tên).';
        } else if (done.status === 'cancelled') {
          $('apbBatchState').textContent = 'ĐÃ HỦY sau ' + done.queue.filter(x => x.ok).length + ' clip — các clip đã sinh vẫn nằm trong sc.anims.';
        } else {
          $('apbBatchState').textContent = 'LỖI: ' + (done.report && done.report.reason ? done.report.reason : 'không rõ');
        }
        A.status($('apbBatchState').textContent);
      }, 30);
    });
    $('apbCancelBatch').addEventListener('click', () => {
      if (state.batch.cancel) state.batch.cancel.cancelled = true;
      $('apbBatchState').textContent = 'Đang hủy — dừng sau clip hiện tại…';
    });
    $('apbRetarget').addEventListener('click', () => {
      const sc = needSc(A, S); if (!sc) return;
      const anim = needAnim(A, S); if (!anim) return;
      const targets = [];
      const list = (S.targets && Array.isArray(S.targets) ? S.targets : [sc]).filter(t => t && t !== sc);
      if (!list.length) { $('apbRetargetState').textContent = 'Không có rig đích nào khác đang mở — mở thêm 1 nhân vật nữa rồi bấm lại.'; return; }
      for (const t of list) targets.push({ sc: t, label: t.name || 'target' });
      const r = K().batchRetarget(sc, anim, targets, { rootMotion: true });
      const rows = r.results.map(t =>
        '<div class="row" style="align-items:center"><b style="min-width:140px">' + A.esc(t.target) + '</b>' +
        (t.ok ? '<span>retarget OK → <b>' + A.esc(t.anim) + '</b> · dir p95 ' + (t.dirP95Deg == null ? '—' : t.dirP95Deg + '°') + ' · foot slide ' + (t.footSlideMm == null ? '—' : t.footSlideMm + ' mm') + ' · loop ' + (t.loopErrorDeg == null ? '—' : t.loopErrorDeg + '°') + ' · root ' + (t.rootTravelMm == null ? '—' : t.rootTravelMm + ' mm') + ' · verdict ' + (t.verdict || '—') + (t.renamed ? ' · đổi tên từ ' + A.esc(t.renamedFrom) : '') + '</span>'
          : '<span style="color:#c33">FAIL — ' + A.esc(t.reason || 'không rõ') + '</span>') + '</div>').join('');
      $('apbRetargetOut').innerHTML = rows || 'Không có kết quả.';
      $('apbRetargetState').textContent = 'Batch retarget "' + anim.name + '": ' + r.okTargets + '/' + r.targets + ' target OK (retarget v2 107 — procedural).';
    });
  }
  function renderQueue(A, S, box, job) {
    const q = box.querySelector('#apbQueue');
    if (!q) return;
    q.innerHTML = job.queue.map(item =>
      '<div class="row" style="align-items:center"><button class="btn sec" data-apb-play="' + A.esc(item.name) + '" style="min-width:150px;text-align:left"' + (item.ok ? '' : ' disabled') + '>' + A.esc(item.name) + '</button>' +
      '<span class="tag">' + A.esc(item.action) + ' · v' + item.variation + '</span>' +
      '<span style="flex:1;font-size:12px;color:var(--muted,#888)">' +
      (item.ok ? (item.frames + 'f @ ' + item.fps + 'fps · ' + item.durationS + 's' + (item.renamed ? ' · đổi tên từ ' + A.esc(item.renamedFrom) : '') +
        (item.qa ? (item.qa.pass ? ' · <b style="color:#2a7">QA PASS</b>' : ' · <b style="color:#c33">QA FAIL: ' + A.esc(item.qa.fails.join('; ')) + '</b>') : '') +
        (item.repair ? ' · đã sửa (' + item.repair.corrections.map(c => c.id).join(',') + ')' : '')) : 'LỖI: ' + A.esc(item.missing.join('; '))) +
      '</span></div>').join('');
    Array.prototype.slice.call(q.querySelectorAll('[data-apb-play]')).forEach(btn => btn.addEventListener('click', () => {
      const sc = S.target; if (!sc || !sc.anims) return;
      const anim = sc.anims.find(a => a.name === btn.getAttribute('data-apb-play'));
      if (!anim) return;
      try { if (typeof A.setAnim === 'function') A.setAnim(anim); else S.anim = anim; } catch (e) { S.anim = anim; }
      S.frame = 0; S.playing = true;
      const bp = document.getElementById('bPlay'); if (bp) bp.textContent = '❚❚';
    }));
  }

  /* ---------- mount ---------- */
  function mount(host) {
    if (!hasBrowser()) return { ok: false, missing: ['không có document/window.BVHAPP — chỉ dùng được API logic 251'] };
    const A = window.BVHAPP, S = A.S;
    if (!A.AIGENPHYS) return { ok: false, missing: ['thiếu AIGENPHYS (251) — nạp 251 trước 252'] };
    host = host || document.getElementById('p-aigen') || document.getElementById('p-pose');
    if (!host) return { ok: false, missing: ['không có pane #p-aigen/#p-pose'] };
    buildPhysicsPanel(A, S, host);
    buildBatchPanel(A, S, host);
    return { ok: true, panels: ['#apbPhysics', '#apbBatch'], note: PANEL_SPEC };
  }

  const api = { VERSION, PANEL_SPEC, CORR_VI, CORR_DESC, state, mount, buildPhysicsPanel, buildBatchPanel, physTableHTML };
  if (typeof window !== 'undefined' && window.BVHAPP) {
    window.BVHAPP.UIAIGENPHYS = api;
    try {
      if (typeof document !== 'undefined' && document.getElementById) {
        const host = document.getElementById('p-aigen') || document.getElementById('p-pose');
        if (host && window.BVHAPP.AIGENPHYS) mount(host);
      }
    } catch (e) { /* mount thủ công sau cũng được: UIAIGENPHYS.mount() */ }
  }
  return api;
})();
