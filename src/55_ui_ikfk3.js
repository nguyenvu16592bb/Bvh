"use strict";
/* ===================================================================================
   55_ui_ikfk3.js — giao diện tab 8 · IK / FK mở rộng tiếp (Đội Q, v7)
   IIFE, append khối điều khiển mới vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   Mọi thao tác sửa tư thế đi qua A.quickEdit (hoàn tác + phạm vi frame/mềm/cả clip
   theo #pRange/#pRad sẵn có) hoặc clipEdit (cả clip, tự chụp snapshot để hoàn tác).
   Vẽ tay cầm cực + đích IK đã lưu qua S.hooks (sau hook của tab IKFK2).
   Kéo pole trực tiếp trên viewport CHƯA có hook (xem IKFK3.HOOK_SPEC mục 2) — panel
   này sửa pole bằng số; cực lưu được theo chuỗi (IKFK3.setPole / exportPoles).
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.IKFK3) return;
  const K = A.IKFK3, TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status, val = id => +$(id).value;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; try { A.ensureAnim(); } catch (e) { status('Chưa có rig để tạo clip'); return null; } return S.anim ? sc : null; };
  function clipEdit(fn, label) {
    const sc = TS(); if (!sc || !S.anim) return status('Chưa có clip');
    try { const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('IKFK3: ' + label);
    } catch (e) { log('IKFK3 lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  const showRes = (r, okMsg) => {
    if (!r) return;
    if (r.ok === false) { status('Thiếu xương: ' + (r.missing || []).join(' · ')); log('IKFK3 thiếu xương:', (r.missing || []).join('; ')); return; }
    if (r.missing && r.missing.length) status(okMsg + ' — thiếu: ' + r.missing.join(' · '));
    else status(okMsg);
  };
  const selPos = () => { const sc = TS(); if (A.U.sel == null) { status('Chọn một xương trong viewport hoặc danh sách xương trước'); return null; }
    const p = POSE.sample(sc, S.anim, frameK()), W = POSE.world(p); return M.m4pos(W[A.U.sel]); };
  const xyz = (px, py, pz) => { const v = [val(px), val(py), val(pz)]; if (v.some(x => !Number.isFinite(x))) { status('Nhập đủ toạ độ X/Y/Z'); return null; } return v; };
  const fmtMm = e => (e * 1000).toFixed(1) + ' mm';
  const chainOpts = () => { const sc = TS(); if (!sc) return ''; return Object.values(K.chains(sc)).map(c => `<option value="${c.key}">${A.esc(c.label)}</option>`).join(''); };

  /* ---------- dựng khối điều khiển ---------- */
  const box = document.createElement('div');
  box.id = 'k3box';
  box.innerHTML = `
  <details class="sec" open><summary>IK toàn thân · nhiều chuỗi cùng lúc</summary><div>
    <div class="note">Đích từng chuỗi lấy từ ô X/Y/Z bên dưới hoặc nút “Đích = xương chọn”. Tay/chân ưu tiên cao, đầu/hông thấp; hông tự cân bằng về trọng tâm đỡ. Cột sống giải sau tay rồi tay giải lại để giữ đích.</div>
    <div class="row"><label>Chuỗi</label><select id="k3FBChain" style="flex:1;min-width:140px"></select>
    <label>Ưu tiên</label><input id="k3FBPrio" type="number" value="3" min="1" max="5" style="max-width:56px"></div>
    <div class="row"><label>Đích X/Y/Z</label><input id="k3FBX" type="number" step="0.01" placeholder="X" style="max-width:70px"><input id="k3FBY" type="number" step="0.01" placeholder="Y" style="max-width:70px"><input id="k3FBZ" type="number" step="0.01" placeholder="Z" style="max-width:70px">
    <button class="btn sec" id="k3FBSel">Đích = xương chọn</button><button class="btn sec" id="k3FBSet">Đặt đích</button></div>
    <div class="btns"><button class="btn sec" id="k3FBGo">Giải toàn thân (frame này)</button><button class="btn sec" id="k3FBClip">Giải toàn thân (cả clip)</button><button class="btn sec" id="k3FBClear">Xoá hết đích</button></div>
    <div class="row"><label>2 tay về 1 điểm</label><input id="k3MCX" type="number" step="0.01" placeholder="X" style="max-width:70px"><input id="k3MCY" type="number" step="0.01" placeholder="Y" style="max-width:70px"><input id="k3MCZ" type="number" step="0.01" placeholder="Z" style="max-width:70px"></div>
    <div class="btns"><button class="btn sec" id="k3MCGo">2 tay + cột sống về điểm chung</button><button class="btn sec" id="k3MCSel">Điểm chung = xương chọn</button></div>
    <div class="note" id="k3FBOut">Chưa đặt đích nào. Mẹo: chọn chuỗi armL → “Đích = xương chọn” (chọn bàn tay đối diện), làm tương tự armR/legL/legR rồi bấm “Giải toàn thân”.</div>
  </div></details>
  <details class="sec" open><summary>IK co giãn · IK mềm</summary><div>
    <div class="row"><label>Chuỗi</label><select id="k3STChain" style="flex:1;min-width:140px"></select>
    <label>Đích X/Y/Z</label><input id="k3STX" type="number" step="0.01" placeholder="X" style="max-width:70px"><input id="k3STY" type="number" step="0.01" placeholder="Y" style="max-width:70px"><input id="k3STZ" type="number" step="0.01" placeholder="Z" style="max-width:70px"></div>
    <div class="rng k3" data-r="k3Stretch|Giãn tối đa (%)|100|150|1|130"></div>
    <div class="rng k3" data-r="k3Soft|Vùng mềm (% độ dài chi)|0|30|1|10"></div>
    <div class="btns"><button class="btn sec" id="k3STSel">Đích = xương chọn</button><button class="btn sec" id="k3StretchGo">Co giãn tới đích</button><button class="btn sec" id="k3SoftGo">IK mềm tới đích</button></div>
    <div class="note" id="k3STOut">Co giãn: đích vượt tầm thì chi dài ra tới giới hạn (mặc định 130%), về trong tầm thì về độ dài nghỉ. IK mềm: gần tầm với thì mềm dần, không pop.</div>
  </div></details>
  <details class="sec" open><summary>Khớp IK ↔ FK (snap) · tay nắm xoay được</summary><div>
    <div class="row"><label>Chuỗi snap</label><select id="k3SNChain" style="flex:1;min-width:140px"></select></div>
    <div class="btns"><button class="btn sec" id="k3SnapIKFK">FK ← IK (snap chuỗi)</button><button class="btn sec" id="k3SnapFKIK">IK ← FK (snap chuỗi)</button></div>
    <div class="btns"><button class="btn sec" id="k3SnapAllIKFK">FK ← IK (toàn rig)</button><button class="btn sec" id="k3SnapAllFKIK">IK ← FK (toàn rig)</button></div>
    <div class="row"><label>Tay nắm</label><select id="k3GRSide"><option value="L">Trái</option><option value="R">Phải</option></select>
    <label>Đích X/Y/Z</label><input id="k3GRX" type="number" step="0.01" placeholder="X" style="max-width:70px"><input id="k3GRY" type="number" step="0.01" placeholder="Y" style="max-width:70px"><input id="k3GRZ" type="number" step="0.01" placeholder="Z" style="max-width:70px"></div>
    <div class="row"><label>Xoay nắm (°) yaw/pitch/roll</label><input id="k3GRYaw" type="number" value="0" step="5" style="max-width:64px"><input id="k3GRPitch" type="number" value="0" step="5" style="max-width:64px"><input id="k3GRRoll" type="number" value="0" step="5" style="max-width:64px">
    <label>Preset tay</label><select id="k3GRPreset"><option value="">— không —</option><option value="sword">Cầm kiếm</option><option value="fist">Nắm đấm</option><option value="open">Bàn tay mở</option><option value="cup">Cầm chén</option><option value="staff">Cầm gậy</option><option value="pinch">Kẹp</option></select></div>
    <div class="btns"><button class="btn sec" id="k3GRSel">Đích = xương chọn</button><button class="btn sec" id="k3GRGo">Xoay tay nắm tới đích</button></div>
    <div class="note" id="k3GROut">Xoay nắm: bàn tay xoay theo hướng đã nhập, cổ tay theo trong giới hạn ±30° (kẹp xoắn). Preset tay áp sau khi xoay nắm.</div>
  </div></details>
  <details class="sec" open><summary>Độ pha IK/FK có keyframe · ghim IK theo thời gian</summary><div>
    <div class="row"><label>Chuỗi</label><select id="k3BLChain" style="flex:1;min-width:140px"></select>
    <label>Frame</label><input id="k3BLFrame" type="number" value="0" min="0" style="max-width:64px">
    <label>Blend IK (%)</label><input id="k3BLVal" type="number" value="100" min="0" max="100" style="max-width:64px"></div>
    <div class="btns"><button class="btn sec" id="k3BLAdd">+ Thêm key blend</button><button class="btn sec" id="k3BLDel">Xoá key ở frame</button><button class="btn sec" id="k3BLFrameNow">Frame = frame hiện tại</button></div>
    <div class="note" id="k3BLKeys">Chưa có key blend nào.</div>
    <div class="btns"><button class="btn sec" id="k3BLApply">Áp blend keys (cả clip)</button></div>
    <div class="row"><label>Ghim chuỗi</label><select id="k3PNChain" style="flex:1;min-width:140px"></select>
    <label>Từ frame</label><input id="k3PNF0" type="number" value="10" min="0" style="max-width:64px">
    <label>đến</label><input id="k3PNF1" type="number" value="40" min="0" style="max-width:64px"></div>
    <div class="row"><label>Đích ghim X/Y/Z</label><input id="k3PNX" type="number" step="0.01" placeholder="X" style="max-width:70px"><input id="k3PNY" type="number" step="0.01" placeholder="Y" style="max-width:70px"><input id="k3PNZ" type="number" step="0.01" placeholder="Z" style="max-width:70px">
    <button class="btn sec" id="k3PNSel">Đích = vị trí hiện tại</button></div>
    <div class="btns"><button class="btn sec" id="k3PNAdd">+ Ghim IK</button><button class="btn sec" id="k3PNApply">Áp ghim (cả clip)</button><button class="btn sec" id="k3PNClear">Xoá hết ghim</button></div>
    <div class="note" id="k3PNList">Chưa có ghim IK nào. Trong khoảng ghim, đích IK cố định (vd. tay giữ tay vịn) trong khi thân di chuyển; hết khoảng thì IK thả ra theo clip.</div>
  </div></details>
  <details class="sec" open><summary>Pole vector khuỷu / gối</summary><div>
    <div class="note">Kéo trực tiếp điểm cực trên viewport CHƯA có hook (cần đội tích hợp — xem ghi chú cuối panel). Tạm sửa pole bằng số bên dưới; cực lưu được theo chuỗi.</div>
    <div class="row"><label>Chuỗi</label><select id="k3POChain" style="flex:1;min-width:140px"></select></div>
    <div class="row"><label>Cực X/Y/Z</label><input id="k3POX" type="number" step="0.01" placeholder="X" style="max-width:70px"><input id="k3POY" type="number" step="0.01" placeholder="Y" style="max-width:70px"><input id="k3POZ" type="number" step="0.01" placeholder="Z" style="max-width:70px">
    <button class="btn sec" id="k3POSet">Đặt cực</button><button class="btn sec" id="k3PODef">Cực mặc định</button></div>
    <div class="row"><label>Dịch cực</label><input id="k3PODX" type="number" step="0.01" value="0.05" style="max-width:64px"><input id="k3PODY" type="number" step="0.01" value="0" style="max-width:64px"><input id="k3PODZ" type="number" step="0.01" value="0" style="max-width:64px">
    <button class="btn sec" id="k3PONudge">Dịch cực</button><button class="btn sec" id="k3POApply">Giải chuỗi với cực này</button></div>
    <div class="btns"><button class="btn sec" id="k3POExport">Xuất cực (JSON)</button><button class="btn sec" id="k3POImportBtn">Nhập cực (JSON)</button><input type="file" id="k3POImport" accept=".json" style="display:none"></div>
    <div class="note" id="k3POOut">—</div>
  </div></details>
  <details class="sec" open><summary>Thông số solver · auto-IK theo chuỗi · tự kiểm</summary><div>
    <div class="row"><label>FABRIK: lần lặp</label><input id="k3FIters" type="number" value="30" min="1" max="200" style="max-width:64px">
    <label>sai số</label><input id="k3FTol" type="number" step="0.0001" value="0.0001" min="0.000001" style="max-width:80px"></div>
    <div class="row"><label>CCD: lần lặp</label><input id="k3CIters" type="number" value="40" min="1" max="200" style="max-width:64px">
    <label>sai số</label><input id="k3CTol" type="number" step="0.0001" value="0.0001" min="0.000001" style="max-width:80px"></div>
    <div class="row"><label>TwoBone: sai số cho phép (m)</label><input id="k3TTol" type="number" step="0.0005" value="0.001" min="0.000001" style="max-width:80px">
    <button class="btn sec" id="k3SolverSet">Áp thông số solver</button></div>
    <div class="note" id="k3SolverOut">Lần giải gần nhất: —</div>
    <div class="row"><label>Auto-IK chuỗi</label><select id="k3AUChain" style="flex:1;min-width:140px"></select>
    <label><input type="checkbox" id="k3AUOn"> Bật auto-IK</label></div>
    <div class="btns"><button class="btn sec" id="k3AUSet">Đặt auto-IK chuỗi</button><button class="btn sec" id="k3AUClip">Nướng auto-IK (cả clip)</button></div>
    <div class="note" id="k3AUOut">Auto-IK tắt mặc định cho mọi chuỗi. Chuỗi bật + đã có đích (snap FK→IK hoặc “Đặt đích”) thì IK tự giải khi đổi tư thế; chuỗi tắt giữ FK.</div>
    <div class="btns"><button class="btn sec" id="k3SelfCheck">Chạy tự kiểm IKFK3 (rig đang nạp)</button></div>
    <div class="note" id="k3Out">Tự kiểm chạy trên rig đang nạp (hòa thượng / chibi): IK toàn thân, co giãn, snap ±1°, tay nắm xoay, nhiều chuỗi, soft IK, blend keyframe, ghim, pole, solver, auto-IK.</div>
  </div></details>
  <details class="sec"><summary>Hook cần đội tích hợp thêm</summary><div>
    <div class="note" id="k3HookSpec">—</div>
  </div></details>`;
  $('p-pose').appendChild(box);

  /* thanh trượt có ô số (theo mẫu .rng ở 13_ui_rig.js) */
  box.querySelectorAll('.rng.k3[data-r]').forEach(el => { const [id, label, mn, mx, st, v] = el.dataset.r.split('|');
    el.innerHTML = `<span>${label}</span><input type="range" id="${id}" min="${mn}" max="${mx}" step="${st}" value="${v}"><input type="number" id="${id}N" min="${mn}" max="${mx}" step="${st}" value="${v}">`;
    const r = $(id), n = $(id + 'N'); r.addEventListener('input', () => { n.value = r.value; }); n.addEventListener('change', () => { r.value = n.value; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); }); });

  function refreshChains() { const sc = TS(); if (!sc) return;
    const opts = chainOpts();
    for (const id of ['k3FBChain', 'k3STChain', 'k3SNChain', 'k3BLChain', 'k3PNChain', 'k3POChain', 'k3AUChain']) $(id).innerHTML = opts;
    $('k3HookSpec').textContent = K.HOOK_SPEC;
    renderBlendKeys(); renderPins(); refreshSolverOut(); }
  function refreshSolverOut() { const sc = TS(); if (!sc) return; const ls = K.getLastSolve(sc);
    $('k3SolverOut').textContent = ls ? `Lần giải gần nhất: ${ls.solver} · ${ls.iters} lần lặp · sai số còn lại ${fmtMm(ls.err)} · ngưỡng ${ls.tol} m` : 'Lần giải gần nhất: —'; }
  function renderBlendKeys() { const sc = TS(); if (!sc) return; const key = $('k3BLChain').value;
    const keys = K.getBlendKeys(sc, key);
    $('k3BLKeys').innerHTML = keys.length ? `Key blend ${A.esc(key)}: ` + keys.map(k => `f${k.f} = ${(k.blend * 100).toFixed(0)}% IK`).join(' · ') + `<br>Blend tại frame hiện tại (${frameK()}): ${(K.getBlendAt(sc, key, frameK()) * 100).toFixed(0)}% IK` : 'Chưa có key blend nào cho chuỗi này.'; }
  function renderPins() { const sc = TS(); if (!sc) return; const all = K.listPins(sc);
    const rows = Object.entries(all).flatMap(([k, ps]) => ps.map((p, i) => `${A.esc(k)} #${i}: f${p.f0}–f${p.f1} @ (${p.target.map(v => v.toFixed(2)).join(', ')})`));
    $('k3PNList').innerHTML = rows.length ? rows.join('<br>') : 'Chưa có ghim IK nào. Trong khoảng ghim, đích IK cố định (vd. tay giữ tay vịn) trong khi thân di chuyển; hết khoảng thì IK thả ra theo clip.'; }
  function renderFBOut() { const sc = TS(); if (!sc) return; const S = K.st(sc);
    const rows = Object.entries(S.targets).map(([k, t]) => `${A.esc(k)}: (${t.map(v => v.toFixed(2)).join(', ')})`);
    $('k3FBOut').innerHTML = rows.length ? 'Đích đã đặt:<br>' + rows.join('<br>') : 'Chưa đặt đích nào. Mẹo: chọn chuỗi armL → “Đích = xương chọn” (chọn bàn tay đối diện), làm tương tự armR/legL/legR rồi bấm “Giải toàn thân”.'; }

  /* ---------- 1 + 5 · IK toàn thân / nhiều chuỗi ---------- */
  $('k3FBSel').onclick = () => { const T = selPos(); if (!T) return; $('k3FBX').value = T[0].toFixed(3); $('k3FBY').value = T[1].toFixed(3); $('k3FBZ').value = T[2].toFixed(3); };
  $('k3FBSet').onclick = () => { const sc = needSc(); if (!sc) return; const T = xyz('k3FBX', 'k3FBY', 'k3FBZ'); if (!T) return;
    const r = K.setTarget(sc, $('k3FBChain').value, T); showRes(r, `Đã đặt đích ${$('k3FBChain').value}`); renderFBOut(); };
  $('k3FBClear').onclick = () => { const sc = needSc(); if (!sc) return; K.st(sc).targets = {}; renderFBOut(); status('Đã xoá hết đích IK toàn thân'); };
  const fbJobs = () => { const sc = TS(); return Object.entries(K.st(sc).targets).map(([key, target]) => ({ key, target, priority: key.startsWith('arm') || key.startsWith('leg') ? 3 : key.startsWith('spine') ? 2 : 1 })); };
  $('k3FBGo').onclick = () => { const sc = needAnim(); if (!sc) return; const jobs = fbJobs(); if (!jobs.length) return status('Chưa đặt đích nào — đặt đích cho ít nhất 1 chuỗi trước');
    A.quickEdit(p => { const r = K.fullBodyIK(p, jobs, {}); showRes(r, `IK toàn thân: sai số lớn nhất ${fmtMm(r.maxErr)}${r.hipShift != null ? ' · hông dịch ' + fmtMm(r.hipShift) : ''}`); refreshSolverOut(); return r.joints || sc.joints; }, 'IK toàn thân'); };
  $('k3FBClip').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip'); const jobs = fbJobs(); if (!jobs.length) return status('Chưa đặt đích nào');
    clipEdit((s2, anim) => { let worst = 0; for (let k = 0; k < anim.n; k++) { const p = POSE.sample(s2, anim, k); const r = K.fullBodyIK(p, jobs, {}); worst = Math.max(worst, r.maxErr || 0); POSE.writeFrame(anim, k, p, r.joints || s2.joints); }
      status(`IK toàn thân cả clip (${anim.n} frame, sai số lớn nhất ${fmtMm(worst)})`); }, 'IK toàn thân cả clip'); };
  $('k3MCSel').onclick = () => { const T = selPos(); if (!T) return; $('k3MCX').value = T[0].toFixed(3); $('k3MCY').value = T[1].toFixed(3); $('k3MCZ').value = T[2].toFixed(3); };
  $('k3MCGo').onclick = () => { const sc = needAnim(); if (!sc) return; const T = xyz('k3MCX', 'k3MCY', 'k3MCZ'); if (!T) return;
    A.quickEdit(p => { const sc2 = p.sc, jobs = [{ key: 'armL', target: T, priority: 3 }, { key: 'armR', target: T, priority: 3 }];
        const R = SK.roles(sc2);
        if (R.chest != null) { const W = POSE.world(p); const F = POSE.frontOf(sc2); jobs.push({ key: 'spine2', target: M.add(M.m4pos(W[R.chest]), M.scl(F, 0.1)), priority: 2 }); }
        const r = K.multiChainIK(p, jobs, {}); showRes(r, `2 tay + cột sống về điểm chung: sai số lớn nhất ${fmtMm(r.maxErr)}`); refreshSolverOut(); return r.joints || sc.joints; }, '2 tay + cột sống về điểm chung'); };

  /* ---------- 2 + 6 · co giãn / mềm ---------- */
  $('k3STSel').onclick = () => { const T = selPos(); if (!T) return; $('k3STX').value = T[0].toFixed(3); $('k3STY').value = T[1].toFixed(3); $('k3STZ').value = T[2].toFixed(3); };
  const stTarget = () => xyz('k3STX', 'k3STY', 'k3STZ');
  $('k3StretchGo').onclick = () => { const sc = needAnim(); if (!sc) return; const T = stTarget(); if (!T) return; const key = $('k3STChain').value, mx = val('k3Stretch') / 100;
    A.quickEdit(p => { const r = K.stretchIK(p, key, T, { maxStretch: mx }); if (r.ok) $('k3STOut').textContent = `Co giãn ${key}: dài nghỉ ${fmtMm(r.restLen)} → dài thế giới ${fmtMm(r.worldLen)} (hệ số ${r.stretch}×, tối đa ${mx}×) · sai số ${fmtMm(r.err)}`;
      showRes(r, r.ok ? `Co giãn ${key}: hệ số ${r.stretch}× · sai số ${fmtMm(r.err)}` : ''); refreshSolverOut(); return r.joints || sc.joints; }, 'IK co giãn'); };
  $('k3SoftGo').onclick = () => { const sc = needAnim(); if (!sc) return; const T = stTarget(); if (!T) return; const key = $('k3STChain').value, soft = val('k3Soft') / 100;
    A.quickEdit(p => { const r = K.softIK(p, key, T, { soft }); if (r.ok) $('k3STOut').textContent = `IK mềm ${key}: ${r.inSoft ? 'đang trong vùng mềm' : 'ngoài vùng mềm'} · đích hiệu dụng cách gốc ${fmtMm(r.deff)} / tầm ${fmtMm(r.restLen)} · sai số ${fmtMm(r.err)}`;
      showRes(r, r.ok ? `IK mềm ${key}: sai số ${fmtMm(r.err)}${r.inSoft ? ' (trong vùng mềm)' : ''}` : ''); refreshSolverOut(); return r.joints || sc.joints; }, 'IK mềm'); };

  /* ---------- 3 · snap ---------- */
  $('k3SnapIKFK').onclick = () => { const sc = needAnim(); if (!sc) return; const key = $('k3SNChain').value;
    A.quickEdit(p => { const r = K.snapIKtoFK(p, key); showRes(r, `FK đã khớp IK (${key}) — góc đã lưu vào kho FK của chuỗi`); return r.joints || sc.joints; }, 'Snap FK ← IK'); };
  $('k3SnapFKIK').onclick = () => { const sc = needAnim(); if (!sc) return; const key = $('k3SNChain').value;
    A.quickEdit(p => { const r = K.snapFKtoIK(p, key); showRes(r, `Đích IK đã đặt tại đầu mút FK (${key}): (${r.target.map(v => v.toFixed(2)).join(', ')})`); renderFBOut(); return r.joints || sc.joints; }, 'Snap IK ← FK'); };
  $('k3SnapAllIKFK').onclick = () => { const sc = needAnim(); if (!sc) return;
    A.quickEdit(p => { const r = K.snapIKtoFKAll(p); showRes(r, `FK đã khớp IK toàn rig (${r.chains.length} chuỗi)`); return sc.joints; }, 'Snap FK ← IK toàn rig'); };
  $('k3SnapAllFKIK').onclick = () => { const sc = needAnim(); if (!sc) return;
    A.quickEdit(p => { const r = K.snapFKtoIKAll(p); showRes(r, `Đích IK đã đặt tại đầu mút FK toàn rig (${r.chains.length} chuỗi)`); renderFBOut(); return sc.joints; }, 'Snap IK ← FK toàn rig'); };

  /* ---------- 4 · tay nắm xoay được ---------- */
  $('k3GRSel').onclick = () => { const T = selPos(); if (!T) return; $('k3GRX').value = T[0].toFixed(3); $('k3GRY').value = T[1].toFixed(3); $('k3GRZ').value = T[2].toFixed(3); };
  $('k3GRGo').onclick = () => { const sc = needAnim(); if (!sc) return; const T = xyz('k3GRX', 'k3GRY', 'k3GRZ'); if (!T) return;
    const side = $('k3GRSide').value, preset = $('k3GRPreset').value || null;
    A.quickEdit(p => { const r = K.rotatableGrip(p, side, T, [val('k3GRYaw'), val('k3GRPitch'), val('k3GRRoll')], { preset });
      if (r.ok) $('k3GROut').textContent = `Tay nắm ${side}: sai số ${fmtMm(r.err)} · xoắn cổ tay ${r.twistDeg != null ? r.twistDeg.toFixed(1) : '—'}° (giới hạn ±${r.maxWristTwist}°)${r.preset ? ' · preset ' + r.preset.name + ': ' + r.preset.joints + ' khớp ngón' + (r.preset.missing.length ? ' · thiếu: ' + r.preset.missing.join('; ') : '') : ''}`;
      showRes(r, r.ok ? `Tay nắm ${side} xoay tới đích: sai số ${fmtMm(r.err)}` : ''); refreshSolverOut(); return r.joints || sc.joints; }, 'Tay nắm xoay được'); };

  /* ---------- 7 · blend keyframe ---------- */
  $('k3BLFrameNow').onclick = () => { $('k3BLFrame').value = frameK(); renderBlendKeys(); };
  $('k3BLChain').addEventListener('change', renderBlendKeys);
  $('k3BLAdd').onclick = () => { const sc = needSc(); if (!sc) return; const key = $('k3BLChain').value;
    const r = K.setBlendKey(sc, S.anim, key, val('k3BLFrame'), val('k3BLVal') / 100); showRes(r, `Key blend ${key}: f${r.frame} = ${val('k3BLVal')}% IK`); renderBlendKeys(); };
  $('k3BLDel').onclick = () => { const sc = needSc(); if (!sc) return; const r = K.removeBlendKey(sc, $('k3BLChain').value, val('k3BLFrame')); showRes(r, 'Đã xoá key blend'); renderBlendKeys(); };
  $('k3BLApply').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    clipEdit((s2, anim) => { const jobs = Object.keys(K.st(s2).blendKeys).map(k => ({ key: k, target: K.getTarget(s2, k) })).filter(j => j.target);
      const r = K.applyBlendKeys(s2, anim, jobs); showRes(r, `Đã áp blend keys cả clip (${r.frames} frame, chuỗi: ${r.chains.join(', ')})`); }, 'Áp blend keys'); };

  /* ---------- 8 · ghim IK ---------- */
  $('k3PNSel').onclick = () => { const sc = needAnim(); if (!sc) return; const key = $('k3PNChain').value;
    const p = POSE.sample(sc, S.anim, frameK()), d = K.descOf(sc, key); if (!d) return status('Không có chuỗi: ' + key);
    const W = POSE.world(p), T = M.m4pos(W[d.joints[d.joints.length - 1]]);
    $('k3PNX').value = T[0].toFixed(3); $('k3PNY').value = T[1].toFixed(3); $('k3PNZ').value = T[2].toFixed(3); status(`Đích ghim = vị trí đầu mút ${key} hiện tại`); };
  $('k3PNAdd').onclick = () => { const sc = needSc(); if (!sc) return; const T = xyz('k3PNX', 'k3PNY', 'k3PNZ'); if (!T) return;
    const r = K.pinIK(sc, $('k3PNChain').value, val('k3PNF0'), val('k3PNF1'), T); showRes(r, `Đã ghim ${$('k3PNChain').value} f${r.pin.f0}–f${r.pin.f1}`); renderPins(); };
  $('k3PNApply').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    clipEdit((s2, anim) => { const r = K.applyPins(s2, anim); showRes(r, `Đã áp ghim IK: ${r.frames} frame trong khoảng ghim (${(r.chains || []).join(', ')})`); }, 'Áp ghim IK'); };
  $('k3PNClear').onclick = () => { const sc = needSc(); if (!sc) return; K.clearPins(sc); renderPins(); status('Đã xoá hết ghim IK'); };

  /* ---------- 9 · pole vector ---------- */
  $('k3POChain').addEventListener('change', () => { const sc = TS(); if (!sc) return; const key = $('k3POChain').value;
    const p = POSE.sample(sc, S.anim, frameK()), r = K.poleOrDefault(sc, p, key);
    if (r.pole) { $('k3POX').value = r.pole[0].toFixed(3); $('k3POY').value = r.pole[1].toFixed(3); $('k3POZ').value = r.pole[2].toFixed(3); $('k3POOut').textContent = `Cực ${key}: ${r.how}.`; }
    else $('k3POOut').textContent = 'Chuỗi này không có cực: ' + r.how; });
  $('k3POSet').onclick = () => { const sc = needSc(); if (!sc) return; const T = xyz('k3POX', 'k3POY', 'k3POZ'); if (!T) return;
    const r = K.setPole(sc, $('k3POChain').value, T); showRes(r, `Đã đặt cực ${$('k3POChain').value} (lưu theo chuỗi)`); };
  $('k3PODef').onclick = () => { const sc = needAnim(); if (!sc) return; const key = $('k3POChain').value;
    const p = POSE.sample(sc, S.anim, frameK()); const r = K.poleOrDefault(sc, p, key);
    if (!r.pole) return status('Chuỗi này không có cực mặc định');
    $('k3POX').value = r.pole[0].toFixed(3); $('k3POY').value = r.pole[1].toFixed(3); $('k3POZ').value = r.pole[2].toFixed(3);
    K.setPole(sc, key, r.pole); $('k3POOut').textContent = `Cực ${key}: ${r.how} — đã lưu.`; };
  $('k3PONudge').onclick = () => { const sc = needSc(); if (!sc) return;
    const r = K.nudgePole(sc, $('k3POChain').value, [val('k3PODX'), val('k3PODY'), val('k3PODZ')]);
    if (r.ok) { $('k3POX').value = r.pole[0].toFixed(3); $('k3POY').value = r.pole[1].toFixed(3); $('k3POZ').value = r.pole[2].toFixed(3); }
    showRes(r, 'Đã dịch cực'); };
  $('k3POApply').onclick = () => { const sc = needAnim(); if (!sc) return; const key = $('k3POChain').value;
    const T = K.getTarget(sc, key);
    A.quickEdit(p => { const d = K.descOf(sc, key); if (!d) return sc.joints;
      const tgt = T || M.m4pos(POSE.world(p)[d.joints[d.joints.length - 1]]);
      const r = K.solveOne(p, d, tgt, K.getPole(sc, key), {}); showRes(r, `Đã giải ${key} với cực đã lưu: sai số ${fmtMm(r.err)}`); refreshSolverOut(); return r.joints; }, 'Giải với cực đã lưu'); };
  $('k3POExport').onclick = () => { const sc = needSc(); if (!sc) return;
    A.dl(new Blob([K.exportPoles(sc)], { type: 'application/json' }), (sc.name || 'rig') + '_pole_ikfk3.json'); status('Đã xuất cực IKFK3 (JSON)'); };
  $('k3POImportBtn').onclick = () => $('k3POImport').click();
  $('k3POImport').onchange = async e => { const f = e.target.files[0]; if (!f) return; const sc = needSc(); if (!sc) return;
    const r = K.importPoles(sc, await f.text()); showRes(r, `Đã nhập cực: ${r.applied} chuỗi`); e.target.value = ''; };

  /* ---------- 10 · solver params + auto-IK + tự kiểm ---------- */
  $('k3SolverSet').onclick = () => { const sc = needSc(); if (!sc) return;
    K.setSolverParams(sc, 'fabrik', { iters: val('k3FIters'), tol: val('k3FTol') });
    K.setSolverParams(sc, 'ccd', { iters: val('k3CIters'), tol: val('k3CTol') });
    K.setSolverParams(sc, 'twoBone', { tol: val('k3TTol') });
    status(`Solver: FABRIK ${val('k3FIters')} lần / ${val('k3FTol')} · CCD ${val('k3CIters')} lần / ${val('k3CTol')} · TwoBone ngưỡng ${val('k3TTol')} m`); };
  $('k3AUChain').addEventListener('change', () => { const sc = TS(); if (!sc) return; $('k3AUOn').checked = K.isAutoIK(sc, $('k3AUChain').value); });
  $('k3AUSet').onclick = () => { const sc = needSc(); if (!sc) return; const key = $('k3AUChain').value, on = $('k3AUOn').checked;
    const r = K.setAutoIK(sc, key, on); showRes(r, `Auto-IK ${key}: ${on ? 'BẬT' : 'TẮT'}${on ? ' (cần có đích: snap FK→IK hoặc “Đặt đích”)' : ''}`); $('k3AUOut').textContent = `Auto-IK đang bật: ${K.autoIKKeys(sc).join(', ') || 'không có chuỗi nào'}.`; };
  $('k3AUClip').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    clipEdit((s2, anim) => { const r = K.applyAutoIKToClip(s2, anim); showRes(r, `Đã nướng auto-IK cả clip (${r.frames} frame, chuỗi: ${(r.chains || []).join(', ')})`); }, 'Nướng auto-IK'); };
  $('k3SelfCheck').onclick = () => { const sc = needSc(); if (!sc) return;
    $('k3Out').textContent = 'Đang chạy tự kiểm IKFK3…';
    setTimeout(() => { try { const r = K.selfCheck(sc);
        $('k3Out').innerHTML = `<b>Tự kiểm IKFK3: ${r.pass} PASS / ${r.fail} FAIL / ${r.info} INFO</b><br>` +
          r.checks.map(c => `<span class="${c.st === 'PASS' ? 'ok' : c.st === 'FAIL' ? 'bad' : ''}">${c.st}</span> ${A.esc(c.name)} — ${A.esc(c.value)}${c.detail ? ' <i>' + A.esc(c.detail) + '</i>' : ''}`).join('<br>');
        status(`Tự kiểm IKFK3: ${r.pass} PASS / ${r.fail} FAIL`); log(`IKFK3 selfCheck: ${r.pass} PASS / ${r.fail} FAIL`);
      } catch (e) { $('k3Out').textContent = 'Tự kiểm lỗi: ' + e.message; } }, 30); };

  /* ---------- móc theo frame: vẽ cực + đích IK đã lưu ---------- */
  S.hooks.push(f => {
    const sc = TS(), it = TI(); if (!sc || !it || it.sc !== sc || !S.anim) return;
    try { const p = POSE.sample(sc, S.anim, f), W = POSE.world(p);
      const S3 = K.st(sc);
      for (const [key, T] of Object.entries(S3.targets)) { const d = K.descOf(sc, key); if (!d) continue;
        VIEW.overlay.handles.push([...T, 0.2, 0.9, 0.4, 1]);
        const end = M.m4pos(W[d.joints[d.joints.length - 1]]); VIEW.overlay.lines.push([[...end, 0.2, 0.9, 0.4, 0.6], [...T, 0.2, 0.9, 0.4, 0.6]]); }
      for (const key of Object.keys(S3.poles)) { const h = K.poleHandleInfo(sc, p, key); if (!h) continue;
        VIEW.overlay.handles.push([...h.pole, 1, 0.55, 0.15, 1]);
        VIEW.overlay.lines.push([[...h.mid, 1, 0.55, 0.15, 0.5], [...h.pole, 1, 0.55, 0.15, 0.5]]); }
    } catch (e) { log('IKFK3 hook:', e.message); }
  });

  /* ---------- cập nhật khi đổi rig ---------- */
  S.onTarget.push(() => { try { refreshChains(); renderFBOut(); } catch (e) { log('IKFK3 lỗi: ' + e.message); } });
  if (TS()) { refreshChains(); renderFBOut(); }
})();
