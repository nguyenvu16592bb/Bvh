"use strict";
/* ===================================================================================
   112_ui_secondary.js — giao diện tab 8 · Secondary Motion §12 (Đội 9)
   IIFE, append khối điều khiển mới vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   GHI RÕ trên UI: "Procedural (lò xo–giảm chấn) — không phải AI".
   Mọi thao tác nướng vào clip đi qua clipEdit (snapshot hoàn tác, mẫu
   91_ui_footlock.js). Hook phát lại chỉ VẼ overlay (đường neo→tip + điểm tip),
   không sửa pose.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? để chạy
   được Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.SECONDARY) return;
  const K = A.SECONDARY, TS = () => S.target;
  const log = A.log, status = A.status;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  function clipEdit(fn, label) {
    const sc = TS(); if (!sc || !S.anim) return status('Chưa có clip');
    try {
      const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('SECONDARY: ' + label);
    } catch (e) { log('SECONDARY lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  const fmtMm = v => (v == null ? '—' : (+v).toFixed(1) + ' mm');

  /* ---------- dựng khối điều khiển ---------- */
  const box = document.createElement('div');
  box.id = 'secbox';
  let rowsHtml = '';
  for (const id of K.TYPE_IDS) {
    const t = K.TYPES[id];
    rowsHtml +=
      '<div class="row"><label><input type="checkbox" id="secOn_' + id + '"> ' + t.label + '</label>' +
      '<span id="secMeas_' + id + '" class="note">chưa mô phỏng</span></div>' +
      '<div class="row"><label>k cứng</label><input id="secK_' + id + '" type="number" value="' + t.k + '" min="1" max="500" step="1" style="max-width:64px">' +
      '<label>c giảm chấn</label><input id="secC_' + id + '" type="number" value="' + t.c + '" min="0" max="100" step="0.5" style="max-width:64px">' +
      '<label>m khối lượng</label><input id="secM_' + id + '" type="number" value="' + t.m + '" min="0.01" max="5" step="0.05" style="max-width:64px">' +
      '<label>dài treo (m)</label><input id="secL_' + id + '" type="number" value="' + t.len + '" min="0.02" max="1.5" step="0.05" style="max-width:64px">' +
      '<label>engine</label><select id="secE_' + id + '" style="max-width:96px"><option value="spring"' + (t.engine === 'spring' ? ' selected' : '') + '>lò xo</option><option value="verlet"' + (t.engine === 'verlet' ? ' selected' : '') + '>Verlet+PBD</option></select></div>' +
      '<div class="row"><span class="note" id="secBones_' + id + '">xương phụ: chưa kiểm</span>' +
      '<button class="btn sec" id="secBake_' + id + '">Nướng vào xương phụ</button></div>';
  }
  box.innerHTML =
    '<details class="sec" open><summary>Secondary Motion — lò xo-giảm chấn (Procedural)</summary><div>' +
    '<div class="note"><b>Procedural (lò xo–giảm chấn) — không phải AI.</b> Mỗi loại phụ là 1 con lắc lò xo gắn vào xương neo: tip đi sau neo (follow-through / overlapping action), rung rồi tắt dần theo giảm chấn. ' +
    'Rig Mixamo/Tripo thường KHÔNG có xương phụ — khi đó chỉ xem trước dạng đường overlay trong viewport; nút "Nướng" sẽ báo rõ nếu không có xương để nướng.</div>' +
    rowsHtml +
    '<div class="btns"><button class="btn sec" id="secSimAll">Mô phỏng tất cả loại đang bật (clip hiện tại)</button>' +
    '<button class="btn sec" id="secStepTest">Đo đáp ứng bước (tắt dần)</button></div>' +
    '<div class="note" id="secOut">Chưa mô phỏng. Bật 1 loại rồi bấm "Mô phỏng" — kết quả đo: biên độ (mm), độ trễ (frame), tốc độ tip (m/s).</div>' +
    '<div class="note" id="secStepOut">Đáp ứng bước: neo nhảy +200 mm rồi đứng yên 2 s — đo vọt lố + thời gian tắt dần của từng loại.</div>' +
    '</div></details>';
  $('p-pose').appendChild(box);

  function readParams(id) {
    return { k: +$('secK_' + id).value, c: +$('secC_' + id).value, m: +$('secM_' + id).value, len: +$('secL_' + id).value };
  }
  function refreshBones() {
    const sc = TS(); if (!sc) return;
    const found = K.listSecondaryBones(sc);
    for (const id of K.TYPE_IDS) {
      const el = $('secBones_' + id);
      if (!el) continue;
      el.textContent = found[id].length ? ('xương phụ: ' + found[id].join(', ')) : 'xương phụ: không có — chỉ xem overlay';
    }
  }
  function showMeasure(id, meas) {
    const el = $('secMeas_' + id);
    if (el && meas) el.textContent = 'biên độ ' + fmtMm(meas.amplitudeMm) + ' · trễ ' + meas.lagFrames + ' frame · tip tối đa ' + meas.maxTipSpeedMs + ' m/s';
  }

  /* ---------- sự kiện ---------- */
  for (const id of K.TYPE_IDS) {
    (function (tid) {
      const on = $('secOn_' + tid);
      if (on) on.onchange = () => { const sc = needSc(); if (!sc) { on.checked = false; return; } K.setEnabled(sc, tid, on.checked); };
      const upd = () => { const sc = needSc(); if (!sc) return; const r = K.setParams(sc, tid, readParams(tid));
        if (r.ok) status(K.TYPES[tid].label + ': k=' + r.params.k + ' c=' + r.params.c + ' m=' + r.params.m + ' (ω=' + r.omega + ' rad/s, ζ=' + r.zeta + ')'); };
      ['secK_', 'secC_', 'secM_', 'secL_'].forEach(p => { const el = $(p + tid); if (el) el.onchange = upd; });
      const eng = $('secE_' + tid);
      if (eng) eng.onchange = () => { const sc = needSc(); if (!sc) return; K.setParams(sc, tid, { engine: eng.value }); status(K.TYPES[tid].label + ': engine = ' + (eng.value === 'verlet' ? 'Verlet Integration + PBD (chuỗi 4 hạt)' : 'lò xo–giảm chấn 1 điểm')); };
      const bake = $('secBake_' + tid);
      if (bake) bake.onclick = () => {
        const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
        clipEdit((s2, anim) => {
          const r = K.bakeToBones(s2, anim, tid, {});
          if (!r.ok) { status(K.TYPES[tid].label + ': ' + (r.missing || []).join('; ')); log('SECONDARY bake:', (r.missing || []).join('; ')); return; }
          status('Đã nướng ' + K.TYPES[tid].label + ': ' + r.frames + ' frame lên ' + r.bones.join(', ') + ' (lệch tối đa ' + r.maxDeflectDeg + '°)');
        }, 'Nướng secondary ' + K.TYPES[tid].label);
        refreshBones();
      };
    })(id);
  }
  $('secSimAll').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip để mô phỏng');
    const lines = [];
    for (const id of K.TYPE_IDS) {
      if (!K.st(sc).enabled[id]) continue;
      const r = K.simulate(sc, S.anim, id, {});
      if (!r.ok) { lines.push(K.TYPES[id].label + ': ' + (r.missing || []).join('; ')); continue; }
      showMeasure(id, r.measure);
      lines.push(K.TYPES[id].label + ': biên độ ' + fmtMm(r.measure.amplitudeMm) + ' · trễ ' + r.measure.lagFrames + ' frame (' + r.measure.lagMs + ' ms) · tip tối đa ' + r.measure.maxTipSpeedMs + ' m/s');
    }
    $('secOut').textContent = lines.length ? lines.join(' | ') : 'Chưa bật loại nào — tích chọn 1 loại ở trên rồi mô phỏng lại.';
    status('Đã mô phỏng secondary trên clip "' + S.anim.name + '" (' + S.anim.n + ' frame)');
    refreshBones();
  };
  $('secStepTest').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const lines = [];
    for (const id of K.TYPE_IDS) {
      if (!K.st(sc).enabled[id]) continue;
      const r = K.stepResponse(sc, id, {});
      if (!r.ok) continue;
      lines.push(K.TYPES[id].label + ' (lò xo): vọt lố ' + fmtMm(r.overshootMm) + ' · tắt sau ' + r.settleS.toFixed(2) + ' s · ζ=' + r.zeta + (r.settledInWindow ? '' : ' (chưa tắt hẳn trong 2 s)'));
      if (K.getParams(sc, id).engine === 'verlet') {
        const c = K.chainStepTest(sc, id, {});
        if (c.ok) lines.push(K.TYPES[id].label + ' (Verlet+PBD): vọt lố ' + fmtMm(c.overshootMm) + ' · tắt sau ' + c.settleS.toFixed(2) + ' s · sai số đoạn tối đa ' + c.maxSegErrMm.toFixed(2) + ' mm');
      }
    }
    $('secStepOut').textContent = lines.length ? lines.join(' | ') : 'Chưa bật loại nào — tích chọn 1 loại ở trên rồi đo lại.';
    status('Đã đo đáp ứng bước (neo nhảy +200 mm, giữ yên 2 s)');
  };

  /* ---------- hook phát lại: chỉ vẽ overlay ---------- */
  S.hooks.push(f => {
    try {
      const sc = TS(); if (!sc || !S.anim || !sc.secondary) return;
      const col = [1, 0.65, 0.2, 1];
      for (const id of K.TYPE_IDS) {
        if (!sc.secondary.enabled[id]) continue;
        const sim = sc.secondary.sim[id];
        if (!sim || !sim.tip || !sim.anchor) continue;
        const k = Math.max(0, Math.min(sim.frames - 1, Math.round(f)));
        const a = sim.anchor[k], t = sim.tip[k];
        if (!a || !t) continue;
        VIEW.overlay.lines.push([[a[0], a[1], a[2], col[0], col[1], col[2], col[3]], [t[0], t[1], t[2], col[0], col[1], col[2], col[3]]]);
        VIEW.overlay.points.push([t[0], t[1], t[2]]);
      }
    } catch (e) { /* overlay lỗi thì bỏ qua frame này, không chặn phát lại */ }
  });

  if (S.onTarget) S.onTarget.push(() => { refreshBones(); });
  refreshBones();
})();
