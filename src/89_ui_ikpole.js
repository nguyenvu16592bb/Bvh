"use strict";
/* ===================================================================================
   89_ui_ikpole.js — giao diện tab 8 · IK + Pole (Đội C, v9)
   IIFE, append panel "IK + Pole" vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   - Chọn chi (tay L/R, chân L/R), bật/tắt IK từng chi, thanh trượt pole_angle.
   - Hiệu chuẩn tự động: chạy từng góc theo lô (setTimeout) để không chặn UI,
     có thanh tiến trình % + bước + ETA + nút hủy; xong áp góc tốt nhất.
   - Sai số pole hiện tại bằng số (mm + độ lệch góc khớp giữa), góc tốt nhất
     đã hiệu chuẩn, bảng sai số theo góc (tốt nhất + 3 tệ nhất).
   - Kéo pole trên viewport: cài IKPOLE.createPoleTool qua VIEW.setTool khi bật
     nút, thả chuột thì giải lại chuỗi 1 lần (A.quickEdit) rồi trả lại tool cũ
     (xem IKPOLE.HOOK_SPEC mục 2 — mode riêng trong 13_ui_rig.js thuộc đội
     tích hợp). Mọi sửa tư thế đều qua A.quickEdit (hoàn tác + phạm vi frame).
   Nhãn tiếng Việt, nút đủ lớn cho điện thoại, tương thích Chrome cũ (không
   dùng cú pháp mới hơn các file UI đã có).
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.IKPOLE) return;
  const K = A.IKPOLE, TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status, val = id => +$(id).value;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; try { A.ensureAnim(); } catch (e) { status('Chưa có rig để tạo clip'); return null; } return S.anim ? sc : null; };
  const curPose = () => { const sc = TS(); if (!sc) return null; return S.anim ? POSE.sample(sc, S.anim, frameK()) : POSE.fromRest(sc); };
  const fmtMm = e => (e * 1000).toFixed(1) + ' mm';
  const fmtDeg = d => (d == null ? '—' : d.toFixed(1) + '°');

  /* ---------- dựng panel ---------- */
  const box = document.createElement('div');
  box.id = 'ipbox';
  box.innerHTML = `
  <details class="sec" open><summary>IK + Pole (hiệu chuẩn pole_angle · kéo cực)</summary><div>
    <div class="note">IK 2-bone cho 4 chi (dùng lại POSE.twoBone). Pole_angle đo theo nhân vật đang nạp — không dùng số cứng của rig khác. Kéo cực trực tiếp trên viewport bằng nút bên dưới (chấm to màu theo chi).</div>
    <div class="row"><label>Chi</label><select id="ipChain" style="flex:1;min-width:140px"></select>
    <label><input type="checkbox" id="ipOn" checked> Bật IK chi này</label></div>
    <div class="row"><label>Pole angle (°)</label><input type="range" id="ipAngle" min="0" max="359" step="1" value="0" style="flex:1;min-width:120px"><input type="number" id="ipAngleN" min="0" max="359" step="1" value="0" style="max-width:64px"></div>
    <div class="row"><label>Bước quét</label><select id="ipCalStep"><option value="5">5° (72 góc)</option><option value="10">10° (36 góc, nhanh)</option></select>
    <button class="btn sec" id="ipCalBtn" style="min-height:44px">Hiệu chuẩn tự động</button><button class="btn sec" id="ipCalCancel" style="min-height:44px;display:none">Huỷ</button></div>
    <div id="ipProgWrap" style="display:none;margin:6px 0"><div style="height:10px;background:#222a35;border-radius:5px;overflow:hidden"><div id="ipProgFill" style="height:100%;width:0%;background:#4da3ff"></div></div>
    <div class="note" id="ipProgTxt">—</div></div>
    <div class="note" id="ipErr">Chưa đo sai số pole.</div>
    <div class="note" id="ipBest">Chưa hiệu chuẩn chi này.</div>
    <div class="note" id="ipPoleXYZ">Cực: —</div>
    <div class="btns"><button class="btn sec" id="ipApply" style="min-height:44px">Áp IK với cực này (frame này)</button><button class="btn sec" id="ipReset" style="min-height:44px">Đặt lại pole mặc định</button></div>
    <div class="btns"><button class="btn sec" id="ipDragBtn" style="min-height:44px">Kéo pole trên viewport: TẮT</button></div>
    <div class="note" id="ipTable">Bảng sai số theo góc sẽ hiện sau khi hiệu chuẩn (góc tốt nhất + 3 góc tệ nhất).</div>
    <div class="note" id="ipOut">Mẹo: hiệu chuẩn xong bấm “Áp IK với cực này” để xem khuỷu/gối vào đúng chỗ ở frame hiện tại. Cực lưu theo chuỗi và đồng bộ sang IKFK2/IKFK3.</div>
  </div></details>`;
  $('p-pose').appendChild(box);

  /* ---------- trạng thái hiệu chuẩn đang chạy ---------- */
  let calRun = null;   // {cancelled:boolean}
  let dragOn = false, dragTool = null;

  const chainOpts = () => { const sc = TS(); if (!sc) return ''; return K.describe(sc).map(d => `<option value="${d.key}"${d.ok ? '' : ' disabled'}>${A.esc(d.label)}${d.ok ? '' : ' (thiếu xương)'}</option>`).join(''); };
  const selKey = () => { const sc = TS(), v = $('ipChain').value; return (sc && v && K.descOf(sc, v)) ? v : 'armL'; };

  function refreshChains() { const sc = TS(); if (!sc) return; const cur = $('ipChain').value; $('ipChain').innerHTML = chainOpts(); if (cur && K.descOf(sc, cur)) $('ipChain').value = cur; refreshAll(); }
  function refreshAll() { const sc = TS(); if (!sc) return; const key = selKey();
    $('ipOn').checked = K.isEnabled(sc, key);
    const ang = K.getPoleAngle(sc, key);
    $('ipAngle').value = ang == null ? 0 : ang; $('ipAngleN').value = ang == null ? 0 : ang;
    refreshPoleXYZ(); refreshError(); refreshBest(); }
  function refreshPoleXYZ() { const sc = TS(); if (!sc) return; const key = selKey();
    const h = K.poleHandleInfo(sc, curPose(), key);
    $('ipPoleXYZ').textContent = h ? `Cực ${h.label}: (${h.pole.map(v => v.toFixed(3)).join(', ')})${h.angle != null ? ' · pole_angle ' + h.angle + '°' : ''}` : 'Cực: chuỗi này không có cực.'; }
  function refreshError() { const sc = TS(); if (!sc) return; const key = selKey();
    const p = curPose(); if (!p) { $('ipErr').textContent = 'Chưa có tư thế để đo.'; return; }
    const r = K.poleError(sc, key, p);
    if (!r.ok) { $('ipErr').textContent = 'Sai số pole: ' + (r.missing || []).join(' · '); return; }
    $('ipErr').textContent = `Sai số pole hiện tại (${K.describe(sc).find(d => d.key === key).label}): ${r.errorMm.toFixed(1)} mm · lệch góc khớp giữa ${fmtDeg(r.angleDeg)} · đầu mút lệch ${r.endErrMm.toFixed(2)} mm`; }
  function refreshBest() { const sc = TS(); if (!sc) return; const key = selKey();
    const c = K.getCalibrated(sc, key);
    if (!c) { $('ipBest').textContent = 'Chưa hiệu chuẩn chi này — bấm “Hiệu chuẩn tự động”.'; $('ipTable').textContent = 'Bảng sai số theo góc sẽ hiện sau khi hiệu chuẩn (góc tốt nhất + 3 góc tệ nhất).'; return; }
    $('ipBest').textContent = `Góc tốt nhất đã hiệu chuẩn: ${c.angle}° · sai số trung bình ${c.errorMm.toFixed(1)} mm · tệ nhất trên mẫu ${c.maxMm.toFixed(1)} mm (quét bước ${c.step}°, ${c.samples} tư thế mẫu)`;
    renderTable(c); }
  function renderTable(c) { if (!c || !c.table || !c.table.length) return;
    const best = [...c.table].sort((a, b) => a.errorMm - b.errorMm)[0];
    const worst = [...c.table].sort((a, b) => b.errorMm - a.errorMm).slice(0, 3);
    $('ipTable').innerHTML = `Bảng sai số theo góc (trung bình trên ${c.samples} tư thế mẫu):<br>` +
      `<b>Tốt nhất: ${best.angle}° → ${best.errorMm.toFixed(1)} mm</b> (tệ nhất trên mẫu ${best.maxMm.toFixed(1)} mm)<br>` +
      worst.map(w => `Tệ: ${w.angle}° → ${w.errorMm.toFixed(1)} mm`).join('<br>'); }

  /* ---------- chọn chi / bật tắt / trượt góc ---------- */
  $('ipChain').addEventListener('change', refreshAll);
  $('ipOn').addEventListener('change', () => { const sc = needSc(); if (!sc) return; const key = selKey();
    const r = K.setEnabled(sc, key, $('ipOn').checked); if (r.ok) status(`IK ${key}: ${r.enabled ? 'BẬT' : 'TẮT'}`); refreshError(); });
  const onAngleInput = () => { const sc = needSc(); if (!sc) return; const key = selKey(), a = val('ipAngleN');
    $('ipAngle').value = a;
    const r = K.setPoleAngle(sc, key, a);
    if (r.ok) { refreshPoleXYZ(); refreshError(); } };
  $('ipAngle').addEventListener('input', () => { $('ipAngleN').value = $('ipAngle').value; onAngleInput(); });
  $('ipAngleN').addEventListener('change', () => { $('ipAngle').value = $('ipAngleN').value; onAngleInput(); });

  /* ---------- hiệu chuẩn tự động (chạy theo lô, có tiến trình + huỷ) ---------- */
  $('ipCalBtn').onclick = () => {
    const sc = needSc(); if (!sc) return;
    if (calRun) return status('Đang hiệu chuẩn — bấm “Huỷ” để dừng rồi chạy lại');
    const key = selKey(), step = val('ipCalStep') || 5;
    const prep = K.samplePoses(sc, key);
    if (!prep.ok) { status('Thiếu xương: ' + (prep.missing || []).join(' · ')); log('IKPOLE hiệu chuẩn thiếu xương:', (prep.missing || []).join('; ')); return; }
    const angles = K.calibrationAngles(step), total = angles.length;
    const table = [];
    calRun = { cancelled: false };
    const t0 = performance.now();
    $('ipCalBtn').style.display = 'none'; $('ipCalCancel').style.display = '';
    $('ipProgWrap').style.display = 'block'; $('ipProgFill').style.width = '0%';
    $('ipProgTxt').textContent = `Đang quét ${total} góc (bước ${step}°)…`;
    status(`Đang hiệu chuẩn pole ${key} (${total} góc)…`);
    const chunk = () => {
      if (!calRun) return;
      if (calRun.cancelled) { calRun = null; $('ipCalBtn').style.display = ''; $('ipCalCancel').style.display = 'none'; $('ipProgWrap').style.display = 'none'; status('Đã huỷ hiệu chuẩn (cực giữ nguyên như trước khi chạy)'); return; }
      const t1 = performance.now();
      for (let i = 0; i < 6 && table.length < total; i++) {
        const r = K.scoreAngle(sc, key, angles[table.length], prep.samples);
        if (!r.ok) { calRun = null; $('ipCalBtn').style.display = ''; $('ipCalCancel').style.display = 'none'; $('ipProgWrap').style.display = 'none'; status('Hiệu chuẩn lỗi: ' + (r.missing || []).join(' · ')); return; }
        table.push({ angle: r.angle, errorMm: r.errorMm, maxMm: r.maxMm });
      }
      const done = table.length, pct = Math.round(done / total * 100);
      const el = (performance.now() - t0) / 1000, eta = done ? el / done * (total - done) : 0;
      $('ipProgFill').style.width = pct + '%';
      $('ipProgTxt').textContent = `Góc ${done}/${total} · ${pct}% · đã ${el.toFixed(1)} s · còn ~${eta.toFixed(1)} s`;
      if (done < total) { setTimeout(chunk, 0); return; }
      // xong: chọn góc tốt nhất (sai số TB nhỏ nhất, hoà thì max nhỏ nhất), áp + lưu
      let best = table[0];
      for (const r of table) if (r.errorMm < best.errorMm - 1e-9 || (Math.abs(r.errorMm - best.errorMm) <= 1e-9 && r.maxMm < best.maxMm)) best = r;
      K.st(sc).calibrated[key] = { ok: true, key, angle: best.angle, errorMm: best.errorMm, maxMm: best.maxMm, step, samples: prep.samples.length, table, at: Date.now() };
      K.setPoleAngle(sc, key, best.angle);
      calRun = null;
      $('ipCalBtn').style.display = ''; $('ipCalCancel').style.display = 'none'; $('ipProgWrap').style.display = 'none';
      refreshAll();
      status(`Hiệu chuẩn xong ${key}: góc tốt nhất ${best.angle}° · sai số TB ${best.errorMm.toFixed(1)} mm`);
      log(`IKPOLE hiệu chuẩn ${key}: ${best.angle}° · TB ${best.errorMm} mm · max ${best.maxMm} mm · bước ${step}°`);
    };
    setTimeout(chunk, 0);
  };
  $('ipCalCancel').onclick = () => { if (calRun) calRun.cancelled = true; };

  /* ---------- áp IK / đặt lại / kéo pole ---------- */
  $('ipApply').onclick = () => { const sc = needAnim(); if (!sc) return; const key = selKey();
    if (typeof A.quickEdit !== 'function') return status('Chưa có quickEdit để áp IK');
    A.quickEdit(p => { const r = K.solveChain(sc, p, key, { force: true });
      if (!r.ok) { status('Thiếu xương: ' + (r.missing || []).join(' · ')); return sc.joints; }
      if (!r.applied) { status(r.reason || 'IK chi này đang tắt'); return sc.joints; }
      status(`Đã giải IK ${key} với cực hiện tại: sai số đầu mút ${r.errMm} mm · khớp giữa (${r.midPos.map(v => v.toFixed(3)).join(', ')})`);
      return r.joints; }, 'IK + Pole: giải ' + key); refreshError(); };
  $('ipReset').onclick = () => { const sc = needSc(); if (!sc) return; const key = selKey();
    const r = K.resetPole(sc, key, curPose());
    if (r.ok) { status(`Đã đặt lại cực ${key} về mặc định`); refreshAll(); }
    else status('Thiếu xương: ' + (r.missing || []).join(' · ')); };
  const restoreTool = () => {
    dragOn = false; dragTool = null;
    $('ipDragBtn').textContent = 'Kéo pole trên viewport: TẮT';
    try { if (A.TOOLS && A.U && A.TOOLS[A.U.mode]) A.VIEW.setTool(A.TOOLS[A.U.mode]); else A.VIEW.setTool(null); } catch (e) { try { A.VIEW.setTool(null); } catch (err) {} }
  };
  $('ipDragBtn').onclick = () => { const sc = needSc(); if (!sc) return;
    if (dragOn) { restoreTool(); status('Đã tắt kéo pole'); return; }
    if (typeof A.VIEW === 'undefined' || !A.VIEW.setTool) return status('Viewport chưa sẵn sàng để kéo pole');
    const tool = K.createPoleTool(sc, {
      getPose: () => curPose(),
      project: () => (typeof VIEW !== 'undefined' && VIEW.projector ? VIEW.projector() : A.VIEW.projector()),
      onPlane: (x, y, ref) => A.VIEW.onPlane(x, y, ref),
      onPoleChange: () => { refreshPoleXYZ(); refreshError(); },
      onDone: (key, pole, cancelled) => {
        if (!cancelled && pole) {
          if (typeof A.quickEdit === 'function' && S.anim) {
            A.quickEdit(p => { const r = K.solveChain(sc, p, key, { force: true }); return (r.ok && r.applied) ? r.joints : sc.joints; }, 'Kéo pole ' + key);
          }
          status(cancelled ? 'Đã huỷ kéo pole (cực về chỗ cũ)' : `Đã kéo cực ${key} tới (${pole.map(v => v.toFixed(3)).join(', ')})`);
        }
        restoreTool(); refreshAll();
      },
    });
    dragTool = tool; dragOn = true;
    A.VIEW.setTool(tool);
    $('ipDragBtn').textContent = 'Kéo pole trên viewport: BẬT (chạm chấm màu để kéo)';
    status('Đang kéo pole: chạm vào chấm màu của chi rồi kéo; thả ra để giải lại IK'); };

  /* ---------- móc theo frame: vẽ cực + đích ---------- */
  S.hooks.push(f => {
    const sc = TS(), it = TI(); if (!sc || !it || it.sc !== sc) return;
    try { const p = S.anim ? POSE.sample(sc, S.anim, f) : POSE.fromRest(sc);
      const ov = K.overlayData(sc, p);
      for (const l of ov.lines) VIEW.overlay.lines.push(l);
      for (const h of ov.handles) VIEW.overlay.handles.push(h);
      for (const b of ov.big) VIEW.overlay.big.push(b);
    } catch (e) { log('IKPOLE hook:', e.message); }
  });

  /* ---------- cập nhật khi đổi rig ---------- */
  S.onTarget.push(() => { try { if (dragOn) restoreTool(); refreshChains(); } catch (e) { log('IKPOLE lỗi: ' + e.message); } });
  if (TS()) refreshChains();
})();
