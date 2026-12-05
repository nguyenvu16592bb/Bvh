"use strict";
/* ===================================================================================
   27_ui_ikfk2.js — giao diện tab 8 · IK / FK mở rộng (Đội B, v7)
   IIFE, append các khối điều khiển mới vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   Mọi thao tác sửa tư thế đi qua A.quickEdit (hoàn tác + phạm vi frame/mềm/cả clip
   theo #pRange/#pRad sẵn có) hoặc clipEdit (cả clip, tự chụp snapshot để hoàn tác).
   Lớp IK sống riêng của IKFK2 được vẽ thêm qua S.hooks (sau hook của tab 8).
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.IKFK2) return;
  const K = A.IKFK2, TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status, val = id => +$(id).value;
  const setVal = (id, v) => { $(id).value = v; $(id + 'N') && ($(id + 'N').value = v); };
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; try { A.ensureAnim(); } catch (e) { status('Chưa có rig để tạo clip'); return null; } return S.anim ? sc : null; };
  /* thao tác cả clip có hoàn tác */
  function clipEdit(fn, label) {
    const sc = TS(); if (!sc || !S.anim) return status('Chưa có clip');
    try { const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('IKFK2: ' + label);
    } catch (e) { log('IKFK2 lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  const selPos = () => { const sc = TS(); if (A.U.sel == null) { status('Chọn một xương trong viewport hoặc danh sách xương trước'); return null; }
    const p = POSE.sample(sc, S.anim, frameK()), W = POSE.world(p); return M.m4pos(W[A.U.sel]); };
  const showRes = (r, okMsg) => {
    if (!r) return;
    if (r.ok === false) { status('Thiếu xương: ' + (r.missing || []).join(' · ')); log('IKFK2 thiếu xương:', (r.missing || []).join('; ')); return; }
    if (r.missing && r.missing.length) status(okMsg + ' — thiếu: ' + r.missing.join(' · '));
    else status(okMsg);
  };

  /* ---------- dựng khối điều khiển ---------- */
  const box = document.createElement('div');
  box.id = 'k2box';
  box.innerHTML = `
  <details class="sec" open><summary>Ngón tay · IK / FK</summary><div>
    <div class="note" id="k2FAvail">—</div>
    <div class="row"><label>Bên</label><select id="k2FSide"><option value="L">Trái</option><option value="R">Phải</option><option value="both" selected>Cả hai</option></select>
    <label>Ngón</label><select id="k2FFinger"><option value="all">Tất cả</option><option>Thumb</option><option>Index</option><option>Middle</option><option>Ring</option><option>Pinky</option></select></div>
    <div class="rng k2" data-r="k2FCurl|Gập ngón (%)|0|100|1|0"></div>
    <div class="rng k2" data-r="k2FSpread|Xoè ngón (%)|0|100|1|0"></div>
    <div class="btns"><button class="btn sec" id="k2FApply">Áp gập / xoè (frame này)</button></div>
    <div class="btns"><button class="btn sec" id="k2FP_fist">✊ Nắm đấm</button><button class="btn sec" id="k2FP_pray">🙏 Chắp tay</button><button class="btn sec" id="k2FP_point">☝️ Chỉ tay</button><button class="btn sec" id="k2FP_sword">⚔️ Cầm kiếm</button><button class="btn sec" id="k2FP_ok">👌 OK</button><button class="btn sec" id="k2FP_straight">🖐️ Duỗi thẳng</button></div>
    <div class="row"><label>Giới hạn gập đốt (°) gốc/giữa/ngọn</label><input id="k2FMax0" type="number" value="90" min="0" max="180" style="max-width:64px"><input id="k2FMax1" type="number" value="100" min="0" max="180" style="max-width:64px"><input id="k2FMax2" type="number" value="70" min="0" max="180" style="max-width:64px"><button class="btn sec" id="k2FSetMax">Đặt giới hạn</button></div>
    <div class="row"><label>IK ngón tới</label><select id="k2FIKTgt"><option value="sel">Xương đang chọn</option><option value="mid">Điểm giữa 2 bàn tay</option><option value="xyz">Toạ độ nhập</option></select>
    <input id="k2FTX" type="number" step="0.01" placeholder="X" style="max-width:70px"><input id="k2FTY" type="number" step="0.01" placeholder="Y" style="max-width:70px"><input id="k2FTZ" type="number" step="0.01" placeholder="Z" style="max-width:70px"></div>
    <div class="row"><label>Bộ giải</label><select id="k2FIKSolver"><option value="ccd">CCD</option><option value="twoBone">2 xương + đốt cuối theo</option><option value="fabrik">FABRIK</option></select>
    <button class="btn sec" id="k2FIK">IK ngón tới đích</button><button class="btn sec" id="k2FMirror">Gương ngón L ↔ R</button></div>
  </div></details>
  <details class="sec" open><summary>Chân · ngón chân &amp; lăn bàn chân</summary><div>
    <div class="row"><label>Bên</label><select id="k2LSide"><option value="L">Trái</option><option value="R">Phải</option><option value="both">Cả hai</option></select>
    <label>Bộ giải IK chân</label><select id="k2LSolver"><option value="twoBone">2 xương (mặc định)</option><option value="fabrik">FABRIK</option><option value="ccd">CCD</option></select></div>
    <div class="rng k2" data-r="k2Toe|Gập ngón chân (°)|-40|60|1|0"></div>
    <div class="rng k2" data-r="k2Phase|Pha lăn gót → mũi (%)|0|100|1|50"></div>
    <div class="row"><label>Nhấc gót tối đa (m)</label><input id="k2Lift" type="number" step="0.01" value="0.04" min="0" max="0.2" style="max-width:70px"></div>
    <div class="btns"><button class="btn sec" id="k2ToeApply">Gập ngón chân</button><button class="btn sec" id="k2RollApply">Lăn gót → mũi (pha)</button><button class="btn sec" id="k2ToePivot">Nhón quanh mũi</button><button class="btn sec" id="k2HeelPivot">Xoay quanh gót</button></div>
    <div class="btns"><button class="btn sec" id="k2LegIK">IK chân tới xương chọn</button></div>
  </div></details>
  <details class="sec" open><summary>Thân · cột sống</summary><div>
    <div class="rng k2" data-r="k2SpBend|Gập thân (°)|-15|40|1|0"></div>
    <div class="rng k2" data-r="k2SpSide|Nghiêng thân (°)|-25|25|1|0"></div>
    <div class="rng k2" data-r="k2SpTwist|Xoắn thân (°)|-30|30|1|0"></div>
    <div class="btns"><button class="btn sec" id="k2SpApply">Gập / nghiêng / xoắn thân</button><button class="btn sec" id="k2SpIK">IK thân: kéo ngực tới xương chọn</button></div>
    <div class="rng k2" data-r="k2ChestAmp|Xoay ngực ngược chân (±°)|0|30|1|15"></div>
    <div class="btns"><button class="btn sec" id="k2ChestGo">Xoay ngực ngược chân (cả clip)</button></div>
  </div></details>
  <details class="sec" open><summary>Cổ &amp; đầu · nhìn theo</summary><div>
    <div class="row"><label>Điểm nhìn X/Y/Z</label><input id="k2NX" type="number" step="0.05" placeholder="X" style="max-width:70px"><input id="k2NY" type="number" step="0.05" placeholder="Y" style="max-width:70px"><input id="k2NZ" type="number" step="0.05" placeholder="Z" style="max-width:70px"></div>
    <div class="rng k2" data-r="k2LookW|Độ nhìn theo (%)|0|100|1|100"></div>
    <div class="btns"><button class="btn sec" id="k2LookSel">Nhìn tới xương chọn</button><button class="btn sec" id="k2LookXYZ">Nhìn tới toạ độ</button></div>
    <div class="rng k2" data-r="k2NeckBend|Gập cổ (°)|-30|30|1|0"></div>
    <div class="rng k2" data-r="k2NeckSide|Nghiêng cổ (°)|-45|45|1|0"></div>
    <div class="rng k2" data-r="k2NeckTwist|Xoay cổ (°)|-60|60|1|0"></div>
    <div class="btns"><button class="btn sec" id="k2NeckApply">Xoay cổ / đầu</button></div>
    <div class="row"><label>Giới hạn cổ (°) gập/nghiêng/xoay</label><input id="k2NLB0" type="number" value="-30" style="max-width:56px"><input id="k2NLB1" type="number" value="30" style="max-width:56px"><input id="k2NLS0" type="number" value="-45" style="max-width:56px"><input id="k2NLS1" type="number" value="45" style="max-width:56px"><input id="k2NLT0" type="number" value="-60" style="max-width:56px"><input id="k2NLT1" type="number" value="60" style="max-width:56px"><button class="btn sec" id="k2NeckLim">Đặt giới hạn cổ</button></div>
  </div></details>
  <details class="sec" open><summary>Cực · giới hạn khớp · trộn FK ↔ IK · lớp sống</summary><div>
    <div class="row"><label>Chuỗi</label><select id="k2Chain" style="flex:1"></select></div>
    <div class="rng k2" data-r="k2Blend|Trộn FK ↔ IK (%)|0|100|1|100"></div>
    <div class="row"><label>Cực X/Y/Z</label><input id="k2PX" type="number" step="0.01" placeholder="X" style="max-width:70px"><input id="k2PY" type="number" step="0.01" placeholder="Y" style="max-width:70px"><input id="k2PZ" type="number" step="0.01" placeholder="Z" style="max-width:70px">
    <button class="btn sec" id="k2PoleSet">Đặt cực</button><button class="btn sec" id="k2PoleDef">Cực mặc định</button></div>
    <div class="row"><label>Giới hạn xương chọn (°) X/Y/Z min–max</label></div>
    <div class="row"><input id="k2LX0" type="number" value="-30" style="max-width:56px"><input id="k2LX1" type="number" value="45" style="max-width:56px"><input id="k2LY0" type="number" value="-35" style="max-width:56px"><input id="k2LY1" type="number" value="35" style="max-width:56px"><input id="k2LZ0" type="number" value="-30" style="max-width:56px"><input id="k2LZ1" type="number" value="30" style="max-width:56px"></div>
    <div class="btns"><button class="btn sec" id="k2LimSet">Đặt giới hạn xương chọn (+ đối xứng)</button><button class="btn sec" id="k2LimFree">Bỏ giới hạn xương chọn</button><button class="btn sec" id="k2LimClip">Kẹp cả clip vào giới hạn</button></div>
    <div class="row"><label>Chuỗi sống</label><select id="k2LiveChain" style="flex:1"></select><button class="btn sec" id="k2LiveAdd">+ Ghim chuỗi</button></div>
    <table class="iktab" id="k2LiveTable"></table>
    <div class="btns"><button class="btn sec" id="k2LiveBake">Nướng lớp IKFK2 → FK (cả clip)</button><button class="btn sec" id="k2LivePush">Đưa vào bảng IK tab 8</button><button class="btn sec" id="k2LiveOff">Tắt hết chuỗi sống</button></div>
    <div class="note" id="k2Out">Trộn FK↔IK và ghim chuỗi sống áp cho chuỗi đang chọn ở trên. Chuỗi sống giữ đích trong không gian thế giới suốt clip, nướng thành FK khi xuất file.</div>
  </div></details>`;
  $('p-pose').appendChild(box);

  /* thanh trượt có ô số (theo mẫu .rng ở 13_ui_rig.js, tự đổi vì khối này thêm sau khi 13 chạy) */
  box.querySelectorAll('.rng.k2[data-r]').forEach(el => { const [id, label, mn, mx, st, v] = el.dataset.r.split('|');
    el.innerHTML = `<span>${label}</span><input type="range" id="${id}" min="${mn}" max="${mx}" step="${st}" value="${v}"><input type="number" id="${id}N" min="${mn}" max="${mx}" step="${st}" value="${v}">`;
    const r = $(id), n = $(id + 'N'); r.addEventListener('input', () => { n.value = r.value; }); n.addEventListener('change', () => { r.value = n.value; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); }); });

  /* ---------- 1 · ngón tay ---------- */
  $('k2FApply').onclick = () => { const sc = needAnim(); if (!sc) return; const side = $('k2FSide').value, fn = $('k2FFinger').value, c = val('k2FCurl') / 100, sp = val('k2FSpread') / 100;
    A.quickEdit(p => { let r; if (fn === 'all') { r = { ok: true, joints: [] }; const fc = K.fingerChains(sc); const names = [...new Set([...Object.keys(fc.L), ...Object.keys(fc.R)])];
        for (const f of names) { const rr = K.setFingerCurl(p, side, f, c, { spread: sp }); r.joints.push(...rr.joints); r.missing = (r.missing || []).concat(rr.missing || []); } }
      else r = K.setFingerCurl(p, side, fn, c, { spread: sp }); showRes(r, `Ngón ${fn === 'all' ? 'tất cả' : fn}: gập ${(c * 100).toFixed(0)}% · xoè ${(sp * 100).toFixed(0)}%`); return r.joints.length ? r.joints : sc.joints; }, 'Gập/xoè ngón'); };
  for (const name of ['fist', 'pray', 'point', 'sword', 'ok', 'straight'])
    $('k2FP_' + name).onclick = () => { const sc = needAnim(); if (!sc) return; const side = $('k2FSide').value;
      A.quickEdit(p => { const r = K.fingerPreset(p, side, name); showRes(r, 'Tư thế ngón: ' + (K.PRESETS[name].label || name)); return r.joints.length ? r.joints : sc.joints; }, 'Ngón: ' + name); };
  $('k2FSetMax').onclick = () => { const sc = needSc(); if (!sc) return; const side = $('k2FSide').value, fn = $('k2FFinger').value;
    const mx = [val('k2FMax0'), val('k2FMax1'), val('k2FMax2')]; K.setFingerLimits(sc, side, fn, mx); status(`Giới hạn gập đốt ${fn === 'all' ? 'mọi ngón' : fn}: ${mx.join('° / ')}°`); };
  const fingerTarget = () => { const sc = TS(), t = $('k2FIKTgt').value;
    if (t === 'sel') return selPos();
    if (t === 'mid') { const R = SK.roles(sc); if (R.hand_L == null || R.hand_R == null) { status('Cần cả 2 bàn tay để lấy điểm giữa'); return null; }
      const p = POSE.sample(sc, S.anim, frameK()), W = POSE.world(p); return M.lerp3(M.m4pos(W[R.hand_L]), M.m4pos(W[R.hand_R]), 0.5); }
    if (t === 'xyz') { const v = [val('k2FTX'), val('k2FTY'), val('k2FTZ')]; if (v.some(x => !Number.isFinite(x))) { status('Nhập đủ toạ độ X/Y/Z cho đích IK ngón'); return null; } return v; }
    return [val('k2FTX'), val('k2FTY'), val('k2FTZ')]; };
  $('k2FIK').onclick = () => { const sc = needAnim(); if (!sc) return; const side = $('k2FSide').value, fn = $('k2FFinger').value; if (fn === 'all') return status('Chọn 1 ngón để IK (không IK cả bàn cùng lúc)');
    const T = fingerTarget(); if (!T) return; const solver = $('k2FIKSolver').value;
    A.quickEdit(p => { const r = K.fingerIK(p, side, fn, T, { solver }); showRes(r, `IK ngón ${fn}: sai số ${r.err != null ? (r.err * 1000).toFixed(1) + ' mm' : '—'}`); return r.joints || sc.joints; }, 'IK ngón ' + fn); };
  $('k2FMirror').onclick = () => { const sc = needAnim(); if (!sc) return; const from = $('k2FSide').value === 'R' ? 'R' : 'L';
    A.quickEdit(p => { const r = K.mirrorFingers(p, from); showRes(r, `Đã gương ngón ${from === 'L' ? 'trái → phải' : 'phải → trái'}`); return r.joints.length ? r.joints : sc.joints; }, 'Gương ngón'); };

  /* ---------- 2 · chân ---------- */
  const legSides = () => $('k2LSide').value === 'both' ? ['L', 'R'] : [$('k2LSide').value];
  $('k2ToeApply').onclick = () => { const sc = needAnim(); if (!sc) return; const deg = val('k2Toe');
    A.quickEdit(p => { const js = [], miss = []; for (const s of legSides()) { const r = K.toeFlex(p, s, deg); js.push(...(r.joints || [])); miss.push(...(r.missing || [])); }
      showRes({ ok: js.length > 0, missing: miss }, `Gập ngón chân ${deg}°`); return js.length ? js : sc.joints; }, 'Gập ngón chân'); };
  $('k2RollApply').onclick = () => { const sc = needAnim(); if (!sc) return; const ph = val('k2Phase') / 100, lift = val('k2Lift'), solver = $('k2LSolver').value;
    A.quickEdit(p => { const js = [], miss = []; for (const s of legSides()) { const r = K.footRoll(p, s, ph, { lift, solver }); js.push(...(r.joints || [])); miss.push(...(r.missing || [])); }
      showRes({ ok: js.length > 0, missing: miss }, `Lăn bàn chân pha ${(ph * 100).toFixed(0)}%`); return js.length ? js : sc.joints; }, 'Lăn bàn chân'); };
  const pivotGo = point => { const sc = needAnim(); if (!sc) return; const deg = point === 'toe' ? 25 : -15;
    A.quickEdit(p => { const js = [], miss = []; for (const s of legSides()) { const r = K.footPivot(p, s, deg, { point, solver: $('k2LSolver').value }); js.push(...(r.joints || [])); miss.push(...(r.missing || [])); }
      showRes({ ok: js.length > 0, missing: miss }, point === 'toe' ? 'Nhón quanh mũi 25°' : 'Xoay quanh gót −15°'); return js.length ? js : sc.joints; }, point === 'toe' ? 'Nhón quanh mũi' : 'Xoay quanh gót'); };
  $('k2ToePivot').onclick = () => pivotGo('toe');
  $('k2HeelPivot').onclick = () => pivotGo('heel');
  $('k2LegIK').onclick = () => { const sc = needAnim(); if (!sc) return; const T = selPos(); if (!T) return;
    A.quickEdit(p => { const js = [], miss = []; for (const s of legSides()) { const r = K.legIK(p, s, T, { solver: $('k2LSolver').value }); js.push(...(r.joints || [])); miss.push(...(r.missing || [])); }
      showRes({ ok: js.length > 0, missing: miss }, 'IK chân tới xương chọn'); return js.length ? js : sc.joints; }, 'IK chân'); };

  /* ---------- 3 · thân ---------- */
  $('k2SpApply').onclick = () => { const sc = needAnim(); if (!sc) return;
    A.quickEdit(p => { const r = K.spineBend(p, { bend: val('k2SpBend'), side: val('k2SpSide'), twist: val('k2SpTwist') }); showRes(r, 'Đã gập/nghiêng/xoắn thân'); return r.joints || sc.joints; }, 'Gập thân'); };
  $('k2SpIK').onclick = () => { const sc = needAnim(); if (!sc) return; const T = selPos(); if (!T) return;
    A.quickEdit(p => { const r = K.spineIK(p, T, {}); showRes(r, `IK thân: sai số ${r.err != null ? (r.err * 1000).toFixed(1) + ' mm' : '—'}`); return r.joints || sc.joints; }, 'IK thân'); };
  $('k2ChestGo').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    clipEdit((s2, anim) => { const r = K.chestCounter(s2, anim, { amp: val('k2ChestAmp') }); showRes(r, `Xoay ngực ngược chân cả clip (${anim.n} frame, xoắn tối đa ${r.maxTwist != null ? r.maxTwist.toFixed(1) : '—'}°)`); }, 'Xoay ngực ngược chân'); };

  /* ---------- 4 · cổ / đầu ---------- */
  $('k2LookSel').onclick = () => { const sc = needAnim(); if (!sc) return; const T = selPos(); if (!T) return; $('k2NX').value = T[0].toFixed(2); $('k2NY').value = T[1].toFixed(2); $('k2NZ').value = T[2].toFixed(2);
    A.quickEdit(p => { const r = K.neckLookAt(p, T, { weight: val('k2LookW') / 100 }); showRes(r, 'Đầu nhìn theo xương chọn'); return r.joints || sc.joints; }, 'Nhìn theo'); };
  $('k2LookXYZ').onclick = () => { const sc = needAnim(); if (!sc) return; const T = [val('k2NX'), val('k2NY'), val('k2NZ')];
    A.quickEdit(p => { const r = K.neckLookAt(p, T, { weight: val('k2LookW') / 100 }); showRes(r, 'Đầu nhìn theo toạ độ'); return r.joints || sc.joints; }, 'Nhìn theo'); };
  $('k2NeckApply').onclick = () => { const sc = needAnim(); if (!sc) return;
    A.quickEdit(p => { const r = K.neckBend(p, { bend: val('k2NeckBend'), side: val('k2NeckSide'), twist: val('k2NeckTwist') }); showRes(r, 'Đã xoay cổ / đầu'); return r.joints || sc.joints; }, 'Xoay cổ'); };
  $('k2NeckLim').onclick = () => { const sc = needSc(); if (!sc) return;
    const r = K.setNeckLimits(sc, { bend: [val('k2NLB0'), val('k2NLB1')], side: [val('k2NLS0'), val('k2NLS1')], twist: [val('k2NLT0'), val('k2NLT1')] });
    status(`Giới hạn cổ: gập ${r.lim.bend.join('…')}° · nghiêng ${r.lim.side.join('…')}° · xoay ${r.lim.twist.join('…')}°`); };

  /* ---------- 5 · cực · giới hạn · trộn · lớp sống ---------- */
  function refreshChains() { const sc = TS(); if (!sc) return; const ch = K.chains(sc);
    const opts = Object.values(ch).map(c => `<option value="${c.key}">${A.esc(c.label)}</option>`).join('');
    $('k2Chain').innerHTML = opts; $('k2LiveChain').innerHTML = opts; renderLive(); }
  function renderLive() { const sc = TS(); const t = $('k2LiveTable'); if (!sc) { t.innerHTML = ''; return; }
    const live = K.liveList(sc);
    if (!live.length) { t.innerHTML = '<tr><td class="mono">Chưa ghim chuỗi sống nào</td></tr>'; return; }
    t.innerHTML = '<tr><th>IK</th><th>Chuỗi sống</th><th>FK ↔ IK</th><th></th></tr>' + live.map((c, i) => `<tr><td><input type="checkbox" data-i="${i}" data-k="on" ${c.on ? 'checked' : ''}></td><td>${A.esc(c.label)}</td><td><input type="range" min="0" max="1" step="0.05" value="${c.blend}" data-i="${i}" data-k="blend"></td><td><button class="tbtn" data-i="${i}" data-k="del">✕</button></td></tr>`).join(''); }
  $('k2LiveTable').addEventListener('input', e => { const i = e.target.dataset.i; if (i == null) return; const c = K.liveList(TS())[+i]; if (e.target.dataset.k === 'blend') c.blend = +e.target.value; });
  $('k2LiveTable').addEventListener('change', e => { const i = e.target.dataset.i; if (i == null) return; const c = K.liveList(TS())[+i]; if (e.target.dataset.k === 'on') c.on = e.target.checked; });
  $('k2LiveTable').addEventListener('click', e => { const i = e.target.dataset.i; if (i == null || e.target.dataset.k !== 'del') return; K.liveRemove(TS(), K.liveList(TS())[+i].key); renderLive(); });
  $('k2Blend').addEventListener('input', () => { const sc = TS(); if (!sc) return; K.setBlend(sc, $('k2Chain').value, val('k2Blend') / 100); });
  $('k2PoleSet').onclick = () => { const sc = TS(); if (!sc) return; const key = $('k2Chain').value; const p = [val('k2PX'), val('k2PY'), val('k2PZ')];
    const s = K.st(sc); s.poles[key] = p; const live = K.liveList(sc).find(c => c.key === key); if (live) live.pole = p.slice(); status(`Đã đặt cực cho ${key}`); };
  $('k2PoleDef').onclick = () => { const sc = needAnim(); if (!sc) return; const key = $('k2Chain').value;
    const p = POSE.sample(sc, S.anim, frameK()); const pole = K.defaultPole(sc, p, key); if (!pole) return status('Chuỗi này không có cực mặc định');
    $('k2PX').value = pole[0].toFixed(3); $('k2PY').value = pole[1].toFixed(3); $('k2PZ').value = pole[2].toFixed(3); K.st(sc).poles[key] = pole.slice();
    const live = K.liveList(sc).find(c => c.key === key); if (live) live.pole = pole.slice(); status('Đã đặt cực mặc định cho ' + key); };
  $('k2LimSet').onclick = () => { const sc = needSc(); if (!sc || A.U.sel == null) return status('Chọn một xương trước');
    const lim = [val('k2LX0'), val('k2LX1'), val('k2LY0'), val('k2LY1'), val('k2LZ0'), val('k2LZ1')];
    const r = K.setJointLimit(sc, A.U.sel, lim, { mirror: true });
    if (r.ok) status(`Giới hạn ${sc.nodes[A.U.sel].name} (+ đối xứng): X ${lim[0]}…${lim[1]}° · Y ${lim[2]}…${lim[3]}° · Z ${lim[4]}…${lim[5]}°`); else showRes(r, ''); };
  $('k2LimFree').onclick = () => { const sc = needSc(); if (!sc || A.U.sel == null) return status('Chọn một xương trước');
    K.freeJointLimit(sc, A.U.sel, { mirror: true }); status('Đã bỏ giới hạn ' + sc.nodes[A.U.sel].name + ' (+ đối xứng)'); };
  $('k2LimClip').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    clipEdit((s2, anim) => { const n = K.clampClip(s2, anim); status(`Đã kẹp cả clip vào giới hạn (${n} lượt kẹp xương)`); }, 'Kẹp clip vào giới hạn'); };
  $('k2LiveAdd').onclick = () => { const sc = needSc(); if (!sc) return; const key = $('k2LiveChain').value;
    const s = K.st(sc); const r = K.liveAdd(sc, key, { blend: val('k2Blend') / 100, pole: s.poles[key] || null });
    if (!r.ok) { showRes(r, ''); return; }
    // ghim đích tại vị trí đầu mút hiện tại
    const p = POSE.sample(sc, S.anim, frameK()), W = POSE.world(p), end = r.entry.joints[r.entry.joints.length - 1];
    r.entry.target = r.entry.type === 'look' ? M.add(M.m4pos(W[end]), M.scl(POSE.frontOf(sc), 0.3)) : M.m4pos(W[end]);
    if (!r.entry.pole) r.entry.pole = K.defaultPole(sc, p, key);
    renderLive(); status('Đã ghim chuỗi sống: ' + r.entry.label); };
  $('k2LiveBake').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    clipEdit((s2, anim) => { const n = K.bakeLive(s2, anim); for (const c of K.liveList(s2)) c.on = false; renderLive(); status(`Đã nướng lớp IKFK2 vào ${n} frame`); }, 'Nướng IKFK2'); };
  $('k2LivePush').onclick = () => { const sc = needSc(); if (!sc) return; const r = K.pushLiveToApp(sc); showRes(r, `Đã đưa ${r.added} chuỗi vào bảng IK tab 8 (mở lại tab 8 để thấy bảng)`); };
  $('k2LiveOff').onclick = () => { const sc = needSc(); if (!sc) return; for (const c of K.liveList(sc)) c.on = false; renderLive(); status('Đã tắt hết chuỗi sống IKFK2'); };

  /* ---------- móc theo frame: áp lớp sống + vẽ cực ---------- */
  S.hooks.push(f => {
    const sc = TS(), it = TI(); if (!sc || !it || it.sc !== sc) return;
    const live = K.liveOn(sc);
    /* V9 (đội C): chuỗi IKPOLE đang bật cũng cần vòng này chạy (mặc định bật) — nếu không, pole IK chỉ chạy khi có chuỗi sống IKFK2 */
    const poleOn = (typeof IKPOLE !== 'undefined' && IKPOLE.chainKeys) ? IKPOLE.chainKeys(sc).filter(k => IKPOLE.isEnabled(sc, k)) : [];
    if ((!live.length && !poleOn.length) || !S.anim) return;
    try { let p = POSE.evalLayer(sc, S.anim, f, (A.U && A.U.layer) || []); p = K.evalLive(sc, S.anim, f, p);
      /* V9 (đội C, IKPOLE.HOOK_SPEC 3): giải IK 2-bone theo cực cho chuỗi đang bật (force:true; chưa đặt đích thì đích = đầu mút hiện tại nên gần như giữ nguyên tư thế) */
      for (const key of poleOn) { try { IKPOLE.solveChain(sc, p, key, { force: true }); } catch (e) { /* chuỗi lỗi thì giữ pose đã giải */ } }
      /* V9 (đội F): constraints (copy/limit) sau evalLayer + evalLive, trước khi vẽ */
      if (typeof CONSTRAINTS !== 'undefined' && CONSTRAINTS.applyConstraints) { try { CONSTRAINTS.applyConstraints(sc, p); } catch (e) { /* constraints lỗi thì giữ pose đã giải */ } }
      VIEW.poseW(it, POSE.world(p));
      const W = POSE.world(p);
      for (const c of live) { if (!c.target) continue; VIEW.overlay.handles.push([...c.target, 0.3, 0.95, 1, 1]);
        const end = M.m4pos(W[c.joints[c.joints.length - 1]]); VIEW.overlay.lines.push([[...end, 0.3, 0.95, 1, 0.6], [...c.target, 0.3, 0.95, 1, 0.6]]);
        if (c.pole) { VIEW.overlay.handles.push([...c.pole, 0.78, 0.5, 1, 1]); const mid = M.m4pos(W[c.joints[Math.min(1, c.joints.length - 1)]]); VIEW.overlay.lines.push([[...mid, 0.78, 0.5, 1, 0.5], [...c.pole, 0.78, 0.5, 1, 0.5]]); } }
    } catch (e) { /* hook lỗi 1 lần sẽ bị tắt tiếng ở vòng lặp chính — chỉ ghi log */ log('IKFK2 hook:', e.message); }
  });
  /* ---------- cập nhật khi đổi rig ---------- */
  function refreshAvail() { const sc = TS(); if (!sc) return;
    const d = K.describe(sc), lines = K.missingLines(sc);
    $('k2FAvail').innerHTML = (d.fingerCount ? `Ngón: trái ${d.fingers.L.join(', ') || '—'} · phải ${d.fingers.R.join(', ') || '—'}` : 'Rig này KHÔNG có xương ngón tay') +
      (d.toe.L && d.toe.R ? ' · có ngón chân' : ' · KHÔNG có ngón chân') +
      (lines.length ? '<br>' + lines.map(A.esc).join('<br>') : '');
    refreshChains(); }
  S.onTarget.push(() => { try { refreshAvail(); } catch (e) { log('IKFK2 lỗi: ' + e.message); } });
  if (TS()) refreshAvail();
})();
