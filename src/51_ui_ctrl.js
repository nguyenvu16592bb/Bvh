"use strict";
/* ===================================================================================
   51_ui_ctrl.js — giao diện Control Rig mở rộng (Đội O, v7)
   IIFE, append khối #c2box vào pane tab 8 (#p-pose, cạnh khối IK/FK) lúc khởi tạo
   (KHÔNG sửa shell). Mọi sửa tư thế đi qua A.quickEdit (hoàn tác + phạm vi
   frame/mềm/cả clip theo #pRange/#pRad) — trừ các thanh trượt tư thế: chúng áp
   TUYỆT ĐỐI từ 1 tư thế nền đã chụp (xem C2.base bên dưới) để kéo nhiều thanh
   trượt cùng lúc vẫn cho cùng 1 tư thế; hoàn tác bằng 1 snapshot đẩy vào A.U.undo
   lúc bắt đầu kéo. Hình control vẽ lên viewport qua S.hooks → VIEW.overlay
   (lines/handles, cùng cơ chế với hook tab 8) + nhãn tên 2D trong .vp (cùng
   cơ chế với 23_ui_parts). Kéo trực tiếp hình control trên viewport CHƯA có:
   cần đội tích hợp thêm TOOLS.ctrl (ghi rõ trong báo cáo Đội O).
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.CTRL2) return;
  const K = A.CTRL2, TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status, val = id => +$(id).value;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const C2 = { vals: {}, base: null, baseFrame: -1, lastFrame: -1, selId: null };

  /* ---------- dựng khối điều khiển ---------- */
  const box = document.createElement('div');
  box.id = 'c2box';
  const sliderRows = K.SLIDERS.map(d => `<div class="row"><label>${d.label}</label><input type="range" id="c2sl_${d.key}" min="${d.min}" max="${d.max}" step="1" value="${d.def}" style="flex:1"><span class="mono" id="c2slv_${d.key}">${d.def}°</span></div>`).join('');
  box.innerHTML = `
  <details class="sec" open><summary>Control rig · vùng &amp; chế độ</summary><div>
    <div class="row" id="c2Regs">${K.REGIONS.map(r => `<label><input type="checkbox" data-c2reg="${r}" checked> ${K.REGION_VI[r]}</label>`).join(' ')}</div>
    <div class="row"><label><input type="checkbox" id="c2ShowAll" checked> Hiện control</label>
      <label>Chế độ</label><select id="c2Mode"><option value="fk">FK</option><option value="ik">IK</option><option value="rig" selected>Rig (tất cả)</option></select>
      <label>Không gian</label><select id="c2Space"><option value="local">Cục bộ</option><option value="world">Thế giới</option><option value="parent">Cha</option></select></div>
    <div class="row"><label>Xoay khớp đang chọn trong không gian trên (°)</label>
      <input id="c2RX" type="number" value="0" step="5" style="max-width:60px"><input id="c2RY" type="number" value="0" step="5" style="max-width:60px"><input id="c2RZ" type="number" value="0" step="5" style="max-width:60px">
      <button class="btn sec" id="c2RotApply">Xoay</button></div>
    <div class="note">Màu control theo bộ phận (PARTS.COL). Control chỉ hiện khi: vùng bật + đang ở chế độ phù hợp (FK/IK/Rig).</div>
  </div></details>
  <details class="sec" open><summary>🤖 Auto Gen Controls AI</summary><div>
    <div class="btns"><button class="btn" id="c2AutoGen">🤖 Auto Gen Controls AI</button>
      <button class="btn sec" id="c2AutoUndo">↩ Hoàn tác auto gen</button>
      <button class="btn sec" id="c2AutoSelf">Tự kiểm Auto Gen</button></div>
    <div class="note" id="c2AutoOut">AI phân tích rig (SK.roles + PARTS.classify + RIGCHECK.detectRigType) rồi tạo toàn bộ control trong 1 lần bấm: master, hông/ngực/đầu, tay/chân FK+IK, bàn tay/bàn chân, ngón tay (ngón thiếu báo rõ), control chuyển FK/IK + không gian từng chuỗi, 7 thanh trượt tư thế. Không tự chạy lúc tải trang.</div>
  </div></details>
  <details class="sec" open><summary>Tạo control cho khớp / chuỗi</summary><div>
    <div class="row"><label>Khớp</label><select id="c2Joint" style="flex:1"></select></div>
    <div class="row"><label>Chuỗi</label><select id="c2Chain"><option value="">— chọn chuỗi —</option></select>
      <button class="btn sec" id="c2ChainAdd">Tạo control chuỗi</button></div>
    <div class="row"><label>Tên</label><input id="c2Name" type="text" placeholder="để trống = tên khớp" style="flex:1">
      <label>Hình</label><select id="c2Shape">${K.SHAPES.map(s => `<option value="${s}">${K.SHAPE_VI[s]}</option>`).join('')}</select></div>
    <div class="row"><label>Màu</label><input id="c2Color" type="color" value="#ffcc40">
      <label>Vùng</label><select id="c2Region">${K.REGIONS.map(r => `<option value="${r}">${K.REGION_VI[r]}</option>`).join('')}</select>
      <label>Cỡ (m)</label><input id="c2Size" type="number" step="0.01" min="0.01" max="0.5" value="0.1" style="max-width:70px"></div>
    <div class="btns"><button class="btn sec" id="c2Add">+ Tạo control khớp</button><button class="btn sec" id="c2Preset">Tạo bộ control chuẩn</button><button class="btn sec" id="c2Clear">Xoá hết control</button></div>
    <div class="btns"><button class="btn sec" id="c2Rename">Đổi tên control đã chọn</button><button class="btn sec" id="c2Del">Xoá control đã chọn</button><button class="btn sec" id="c2ShowToggle">Ẩn/hiện control đã chọn</button></div>
    <table class="iktab" id="c2List"></table>
  </div></details>
  <details class="sec" open><summary>Thanh trượt tư thế hay dùng</summary><div>
    ${sliderRows}
    <div class="btns"><button class="btn sec" id="c2SlReset">Về 0 hết các thanh trượt</button></div>
    <div class="note">Kéo là tư thế đổi theo (áp tuyệt đối từ tư thế lúc bắt đầu kéo; đổi frame thì thanh trượt về 0). Mỗi thanh trượt gán cho 1–3 khớp (xem CTRL2.SLIDERS).</div>
  </div></details>
  <details class="sec" open><summary>FK / IK &amp; ghim</summary><div>
    <div class="row"><label>Chuỗi</label><select id="c2FKChain"></select>
      <label>Blend FK↔IK</label><input type="range" id="c2FKBlend" min="0" max="100" step="5" value="100" style="flex:1"><span class="mono" id="c2FKBlendV">100%</span></div>
    <div class="btns"><button class="btn sec" id="c2FKApply">Đặt blend FK↔IK</button></div>
    <div class="row" id="c2Pins">${['armL', 'armR', 'legL', 'legR'].map(k => `<label><input type="checkbox" data-c2pin="${k}"> Ghim ${k}</label>`).join(' ')}</div>
    <div class="note">Ghim: tay/chân giữ nguyên vị trí thế giới khi hông dời (control tổng). Blend 0 = FK hẳn, 1 = IK hẳn (qua IKFK2.setBlend).</div>
  </div></details>
  <details class="sec" open><summary>Pose blend · 1 thanh trượt = cả tư thế</summary><div>
    <div class="row"><label>Tư thế A</label><select id="c2PoseA" style="flex:1"></select><label>B</label><select id="c2PoseB" style="flex:1"></select></div>
    <div class="row"><label>Trộn A ↔ B</label><input type="range" id="c2Blend" min="0" max="100" step="1" value="0" style="flex:1"><span class="mono" id="c2BlendV">0% (A)</span></div>
    <div class="row"><label>Lưu tư thế frame này</label><input id="c2PoseName" type="text" placeholder="vd. Cúi chào" style="flex:1"><button class="btn sec" id="c2PoseSave">Lưu tư thế</button></div>
    <div class="btns"><button class="btn sec" id="c2BlendApply">Áp trộn (frame này)</button><button class="btn sec" id="c2BlendDel">Xoá tư thế A</button></div>
  </div></details>
  <details class="sec" open><summary>Control tổng · hông / ngực / đầu</summary><div>
    <div class="row"><label>Master dời (m) X/Y/Z</label>
      <input id="c2MX" type="number" step="0.05" value="0" style="max-width:70px"><input id="c2MY" type="number" step="0.05" value="0" style="max-width:70px"><input id="c2MZ" type="number" step="0.05" value="0" style="max-width:70px">
      <button class="btn sec" id="c2MasterMove">Dời cả người</button></div>
    <div class="row"><label>Master xoay Y (°)</label><input type="range" id="c2MR" min="-180" max="180" step="5" value="0" style="flex:1"><span class="mono" id="c2MRV">0°</span></div>
    <div class="row"><label>Hông cúi/nghiêng/xoay (°)</label>
      <input id="c2HipB" type="number" value="0" step="5" style="max-width:60px"><input id="c2HipS" type="number" value="0" step="5" style="max-width:60px"><input id="c2HipT" type="number" value="0" step="5" style="max-width:60px">
      <button class="btn sec" id="c2HipApply">Xoay hông</button></div>
    <div class="row"><label>Ngực cúi/nghiêng/xoay (°)</label>
      <input id="c2ChB" type="number" value="0" step="5" style="max-width:60px"><input id="c2ChS" type="number" value="0" step="5" style="max-width:60px"><input id="c2ChT" type="number" value="0" step="5" style="max-width:60px">
      <button class="btn sec" id="c2ChestApply">Xoay ngực</button></div>
    <div class="row"><label>Đầu cúi/xoay (°)</label>
      <input id="c2HdB" type="number" value="0" step="5" style="max-width:60px"><input id="c2HdT" type="number" value="0" step="5" style="max-width:60px">
      <button class="btn sec" id="c2HeadApply">Xoay đầu</button></div>
  </div></details>
  <details class="sec"><summary>Gương · Lưu / tải · Tự kiểm</summary><div>
    <div class="btns"><button class="btn sec" id="c2MirCtrl">Gương control đã chọn L↔R</button><button class="btn sec" id="c2MirL">Gương trái → phải</button><button class="btn sec" id="c2MirR">Gương phải → trái</button><button class="btn sec" id="c2MirAll">Gương cả tư thế</button></div>
    <div class="btns"><button class="btn sec" id="c2Save">Lưu control (máy này)</button><button class="btn sec" id="c2Load">Tải control đã lưu</button><button class="btn sec" id="c2Export">Xuất .json</button>
      <label class="btn sec" style="cursor:pointer">Nhập .json<input type="file" id="c2Import" accept=".json" hidden></label></div>
    <div class="btns"><button class="btn sec" id="c2Self">Chạy tự kiểm (CTRL2.selfCheck)</button></div>
    <div class="note" id="c2Out">Control rig (CTRL2) sẵn sàng — chưa có control nào thì bấm “Tạo bộ control chuẩn”.</div>
  </div></details>`;
  $('p-pose').appendChild(box);
  const out = h => { $('c2Out').innerHTML = h; };
  const showRes = (r, okMsg) => { if (!r) return; if (r.ok === false) { status('Thiếu: ' + (r.missing || []).join(' · ')); log('CTRL2:', (r.missing || []).join('; ')); return; } status(okMsg); };

  /* ---------- Auto Gen Controls AI ---------- */
  function autoReportHTML(rep) {
    const rows = rep.created.map(c => `<tr><td>${A.esc(c.name)}</td><td>${c.chainKey ? 'chuỗi ' + A.esc(c.chainKey) : A.esc((TS().nodes[c.joint] || {}).name || '')}</td><td>${K.SHAPE_VI[c.shape] || c.shape}</td><td><span style="color:${c.color}">■</span> ${c.color}</td><td>${c.confidence}%</td></tr>`).join('');
    const miss = rep.missing.map(m => `<li>${A.esc(m.what)} — ${A.esc(m.reason)}</li>`).join('');
    const unc = rep.uncertain.map(u => `<li>${A.esc(u.name)} (${u.confidence}%) — ${A.esc(u.reason)}</li>`).join('');
    const low = rep.lowConf.map(l => `<li>${A.esc(l.name)} (${l.confidence}%) — ${A.esc(l.how)}</li>`).join('');
    return `<b>Auto Gen: ${rep.createdCount} control mới (${rep.ms} ms) · loại rig: ${A.esc(rep.rigTypeVi)} · đã có sẵn: ${rep.skipped.length}</b>
    <table class="iktab"><tr><th>Control</th><th>Khớp / chuỗi</th><th>Hình</th><th>Màu</th><th>Tin cậy</th></tr>${rows}</table>
    <b>Thanh trượt tư thế (${rep.sliders.length}):</b> ${rep.sliders.map(s => A.esc(s.label)).join(' · ')}<br>
    <b>FK/IK + không gian:</b> ${Object.keys(rep.fkik).map(k => k + ' blend ' + rep.fkik[k] + ' · space ' + rep.spaces[k]).join(' · ')}
    ${miss ? `<br><b>Ngón / khớp thiếu (không tạo):</b><ul>${miss}</ul>` : '<br>Không thiếu ngón/khớp nào.'}
    ${unc ? `<b>Khớp không chắc — sửa tay:</b><ul>${unc}</ul>` : '<br>Không có khớp không chắc.'}
    ${low ? `<b>Control tin cậy thấp (&lt;80%):</b><ul>${low}</ul>` : ''}`;
  }
  $('c2AutoGen').onclick = () => { const sc = needSc(); if (!sc) return;
    try { const rep = K.autoGen(sc); renderList(); refreshPoses();
      $('c2AutoOut').innerHTML = autoReportHTML(rep);
      status(`Auto Gen: ${rep.createdCount} control mới · thiếu ${rep.missing.length} · không chắc ${rep.uncertain.length}`);
      log(`CTRL2 Auto Gen: +${rep.createdCount} control, rig ${rep.rigType}, thiếu ${rep.missing.length}, không chắc ${rep.uncertain.length}`); }
    catch (e) { log('Auto Gen lỗi:', e.message); status('Auto Gen lỗi: ' + e.message); } };
  $('c2AutoUndo').onclick = () => { const sc = needSc(); if (!sc) return;
    const r = K.undoAutoGen(sc); showRes(r, r.ok ? `Đã hoàn tác auto gen: khôi phục ${r.restored} control` : '');
    renderList(); refreshPoses(); if (r.ok) $('c2AutoOut').innerHTML = 'Đã hoàn tác auto gen — bộ control về như trước khi AI tạo.'; };
  $('c2AutoSelf').onclick = () => { try { const sc = A.monkScene(); const r = K.autoGenSelfCheck(sc);
      $('c2AutoOut').innerHTML = `<b>Tự kiểm Auto Gen: ${r.pass}/${r.total} PASS</b><br>` + r.checks.map(c => `<span class="${c.ok ? 'ok' : 'bad'}">${c.ok ? 'PASS' : 'FAIL'}</span> ${A.esc(c.name)} <i>${A.esc(c.detail)}</i>`).join('<br>');
      status(`Tự kiểm Auto Gen: ${r.pass}/${r.total} PASS`); log('CTRL2 autoGenSelfCheck', r.pass + '/' + r.total); }
    catch (e) { log('Auto Gen tự kiểm lỗi:', e.message); } };

  /* ---------- danh sách khớp / chuỗi / control ---------- */
  function refreshJoints() { const sc = TS(); if (!sc) return;
    $('c2Joint').innerHTML = sc.joints.map(j => `<option value="${j}">${A.esc(sc.nodes[j].name.replace(/^.*[:|]/, ''))} (${K.REGION_VI[K.regionOf(sc, j)]})</option>`).join('');
    const ch = K.chains(sc);
    const opts = Object.entries(ch).map(([k, c]) => `<option value="${k}">${A.esc(c.label || k)} (${c.joints.length} khớp)</option>`).join('');
    $('c2Chain').innerHTML = '<option value="">— chọn chuỗi —</option>' + opts;
    $('c2FKChain').innerHTML = opts;
    refreshPoses(); renderList(); }
  function refreshPoses() { const sc = TS(); if (!sc) return; const names = K.listPoses(sc);
    const opts = names.length ? names.map(n => `<option>${A.esc(n)}</option>`).join('') : '<option value="">— chưa lưu tư thế —</option>';
    $('c2PoseA').innerHTML = opts; $('c2PoseB').innerHTML = opts; }
  function renderList() { const sc = TS(); if (!sc) { $('c2List').innerHTML = ''; return; }
    const cs = K.listControls(sc);
    $('c2List').innerHTML = '<tr><th></th><th>Control</th><th>Hình</th><th>Vùng</th><th>Hiện</th></tr>' + cs.map(c =>
      `<tr data-c2id="${c.id}" style="${C2.selId === c.id ? 'background:#2a3140' : ''}"><td><span style="color:${K.hex(c.color)}">■</span></td><td>${A.esc(c.name)} <small>(${c.kind === 'chain' ? 'chuỗi ' + (c.chainKey || '') : c.kind === 'master' ? 'tổng' : c.kind === 'switch' ? 'chuyển ' + (c.switchType === 'fkik' ? 'FK↔IK' : 'không gian') + ' ' + (c.chainKey || '') : 'khớp'})</small></td><td>${K.SHAPE_VI[c.shape] || c.shape}</td><td>${K.REGION_VI[c.region]}</td><td>${c.visible ? '✓' : '—'}</td></tr>`).join('') || '<tr><td colspan="5">Chưa có control.</td></tr>'; }
  $('c2List').addEventListener('click', e => { const tr = e.target.closest('[data-c2id]'); if (!tr) return; C2.selId = +tr.dataset.c2id; const c = K.getControl(TS(), C2.selId); if (c) { A.select && A.select(c.joint); $('c2Name').value = c.name; $('c2Shape').value = c.shape; $('c2Region').value = c.region; $('c2Color').value = K.hex(c.color); $('c2Size').value = c.size; } renderList(); });

  /* ---------- vùng / chế độ / không gian ---------- */
  $('c2Regs').addEventListener('change', e => { const r = e.target.dataset.c2reg; if (!r) return; K.setRegionVisible(TS(), r, e.target.checked); });
  $('c2ShowAll').onchange = () => { const sc = TS(); if (sc) K.st(sc).showAll = $('c2ShowAll').checked; };
  $('c2Mode').onchange = () => { const r = K.setMode(TS(), $('c2Mode').value); showRes(r, 'Chế độ control: ' + K.MODE_VI[$('c2Mode').value]); };
  $('c2Space').onchange = () => { const r = K.switchSpace(TS(), $('c2Space').value); showRes(r, 'Không gian control: ' + K.SPACE_VI[$('c2Space').value]); };
  $('c2RotApply').onclick = () => { const sc = TS(); if (!sc || A.U.sel == null) return status('Chọn một khớp trong viewport trước');
    A.quickEdit(p => { K.applySpaceRot(p, A.U.sel, [val('c2RX'), val('c2RY'), val('c2RZ')]); return [A.U.sel]; }, `Xoay ${sc.nodes[A.U.sel].name} theo không gian ${K.getSpace(sc)}`); };

  /* ---------- tạo / sửa control ---------- */
  function curColor() { try { return K.unhex($('c2Color').value); } catch (e) { return [1, 0.8, 0.25]; } }
  $('c2Add').onclick = () => { const sc = needSc(); if (!sc) return; const j = +$('c2Joint').value;
    const r = K.createControl(sc, { joint: j, name: $('c2Name').value.trim() || undefined, shape: $('c2Shape').value, color: curColor(), region: $('c2Region').value, size: +$('c2Size').value });
    showRes(r, r.ok ? `Đã tạo control “${r.control.name}” (${K.SHAPE_VI[r.control.shape]} · ${K.REGION_VI[r.control.region]})` : ''); if (r.ok) { C2.selId = r.control.id; renderList(); } };
  $('c2ChainAdd').onclick = () => { const sc = needSc(); if (!sc || !$('c2Chain').value) return status('Chọn một chuỗi trước');
    const r = K.createChainControl(sc, $('c2Chain').value, { name: $('c2Name').value.trim() || undefined, shape: $('c2Shape').value, color: curColor(), region: $('c2Region').value, size: +$('c2Size').value });
    showRes(r, r.ok ? `Đã tạo control chuỗi “${r.control.name}”` : ''); if (r.ok) { C2.selId = r.control.id; renderList(); } };
  $('c2Preset').onclick = () => { const sc = needSc(); if (!sc) return; const r = K.presetControls(sc); renderList(); status(`Đã tạo bộ control chuẩn: ${r.created} control mới (tổng ${K.listControls(sc).length})`); log('CTRL2: bộ chuẩn +' + r.created); };
  $('c2Clear').onclick = () => { const sc = needSc(); if (!sc) return; K.clearControls(sc); C2.selId = null; renderList(); status('Đã xoá hết control'); };
  $('c2Rename').onclick = () => { const sc = needSc(); if (!sc || C2.selId == null) return status('Chọn một control trong bảng trước');
    const r = K.renameControl(sc, C2.selId, $('c2Name').value.trim()); showRes(r, r.ok ? 'Đã đổi tên control' : ''); renderList(); };
  $('c2Del').onclick = () => { const sc = needSc(); if (!sc || C2.selId == null) return status('Chọn một control trong bảng trước');
    K.removeControl(sc, C2.selId); C2.selId = null; renderList(); status('Đã xoá control'); };
  $('c2ShowToggle').onclick = () => { const sc = needSc(); if (!sc || C2.selId == null) return status('Chọn một control trong bảng trước');
    const c = K.getControl(sc, C2.selId); K.setVisible(sc, C2.selId, !c.visible); renderList(); };
  $('c2Shape').onchange = () => { if (C2.selId != null) { K.setShape(TS(), C2.selId, $('c2Shape').value); renderList(); } };
  $('c2Region').onchange = () => { if (C2.selId != null) { K.setRegion(TS(), C2.selId, $('c2Region').value); renderList(); } };
  $('c2Color').onchange = () => { if (C2.selId != null) { K.setColor(TS(), C2.selId, curColor()); renderList(); } };
  $('c2Size').onchange = () => { if (C2.selId != null) { K.setSize(TS(), C2.selId, +$('c2Size').value); } };

  /* ---------- thanh trượt tư thế (áp tuyệt đối từ tư thế nền) ---------- */
  function sliderVals() { const o = {}; for (const d of K.SLIDERS) o[d.key] = +$('c2sl_' + d.key).value; return o; }
  function resetSliderUI() { for (const d of K.SLIDERS) { $('c2sl_' + d.key).value = d.def; $('c2slv_' + d.key).textContent = d.def + '°'; } C2.vals = {}; C2.base = null; if (TS()) K.resetSliders(TS()); }
  function ensureBase() { const sc = TS(); if (!sc || !S.anim) return null;
    if (!C2.base || C2.baseFrame !== frameK()) { C2.base = POSE.sample(sc, S.anim, frameK()); C2.baseFrame = frameK();
      A.U.undo.push({ anim: S.anim, snap: POSE.snapshot(S.anim, sc.joints) }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; }
    return sc; }
  function applySliderUI() { const sc = ensureBase(); if (!sc) return status('Chưa có clip');
    const vals = sliderVals(), p = POSE.clone(C2.base), js = K.applySliders(p, vals);
    POSE.writeFrame(S.anim, frameK(), p, js.length ? js : sc.joints);
    K.st(sc).sliders = vals; }
  for (const d of K.SLIDERS) { $('c2sl_' + d.key).addEventListener('input', () => { $('c2slv_' + d.key).textContent = $('c2sl_' + d.key).value + '°'; applySliderUI(); }); }
  $('c2SlReset').onclick = () => { resetSliderUI(); if (C2.base && S.anim) { POSE.writeFrame(S.anim, frameK(), POSE.clone(C2.base), TS().joints); } status('Thanh trượt về 0 (tư thế lúc bắt đầu kéo)'); };

  /* ---------- FK/IK & ghim ---------- */
  $('c2FKBlend').addEventListener('input', () => { $('c2FKBlendV').textContent = $('c2FKBlend').value + '%'; });
  $('c2FKApply').onclick = () => { const sc = needSc(); if (!sc || !$('c2FKChain').value) return status('Chọn một chuỗi trước');
    const r = K.setFKIK(sc, $('c2FKChain').value, +$('c2FKBlend').value / 100);
    showRes(r, `Chuỗi ${$('c2FKChain').value}: blend FK↔IK = ${$('c2FKBlend').value}%`); };
  $('c2Pins').addEventListener('change', e => { const k = e.target.dataset.c2pin; if (!k) return; const sc = needSc(); if (!sc) return;
    const p = S.anim ? POSE.sample(sc, S.anim, frameK()) : null;
    const r = K.setPin(sc, k, e.target.checked, p);
    showRes(r, r.pinned ? `Đã ghim ${k} tại vị trí hiện tại` : `Đã bỏ ghim ${k}`); });

  /* ---------- pose blend ---------- */
  $('c2Blend').addEventListener('input', () => { $('c2BlendV').textContent = $('c2Blend').value + '% (' + ($('c2Blend').value < 50 ? 'gần A' : 'gần B') + ')'; });
  $('c2PoseSave').onclick = () => { const sc = needSc(); if (!sc) return; try { A.ensureAnim(); } catch (e) { return status('Chưa có rig để tạo clip'); }
    const r = K.savePose(sc, S.anim, frameK(), $('c2PoseName').value.trim() || undefined);
    showRes(r, r.ok ? `Đã lưu tư thế “${r.name}” (frame ${frameK()})` : ''); refreshPoses(); };
  $('c2BlendApply').onclick = () => { const sc = needSc(); if (!sc) return; const A0 = K.getPose(sc, $('c2PoseA').value), B0 = K.getPose(sc, $('c2PoseB').value);
    if (!A0 || !B0) return status('Lưu 2 tư thế trước (A và B)');
    const t = +$('c2Blend').value / 100;
    A.quickEdit(p => { K.blendPose(p, A0, B0, t); return sc.joints; }, `Đã trộn tư thế ${Math.round(t * 100)}%`); };
  $('c2BlendDel').onclick = () => { const sc = needSc(); if (!sc || !$('c2PoseA').value) return; K.deletePose(sc, $('c2PoseA').value); refreshPoses(); status('Đã xoá tư thế'); };

  /* ---------- master / hông / ngực / đầu ---------- */
  $('c2MR').addEventListener('input', () => { $('c2MRV').textContent = $('c2MR').value + '°'; });
  $('c2MasterMove').onclick = () => { const sc = needSc(); if (!sc) return;
    A.quickEdit(p => { const r = K.setMaster(p, { move: [val('c2MX'), val('c2MY'), val('c2MZ')] }); return r.joints; }, 'Master: dời cả người'); };
  $('c2MR').addEventListener('change', () => { const sc = needSc(); if (!sc || !+$('c2MR').value) return;
    A.quickEdit(p => { const r = K.setMaster(p, { rotY: +$('c2MR').value }); return r.joints; }, 'Master: xoay cả người ' + $('c2MR').value + '°'); $('c2MR').value = 0; $('c2MRV').textContent = '0°'; });
  $('c2HipApply').onclick = () => { needSc(); A.quickEdit(p => K.hipsControl(p, { bend: val('c2HipB'), side: val('c2HipS'), twist: val('c2HipT') }).joints, 'Đã xoay hông'); };
  $('c2ChestApply').onclick = () => { needSc(); A.quickEdit(p => K.chestControl(p, { bend: val('c2ChB'), side: val('c2ChS'), twist: val('c2ChT') }).joints, 'Đã xoay ngực'); };
  $('c2HeadApply').onclick = () => { needSc(); A.quickEdit(p => K.headControl(p, { bend: val('c2HdB'), twist: val('c2HdT') }).joints, 'Đã xoay đầu'); };

  /* ---------- gương / lưu / tải / tự kiểm ---------- */
  $('c2MirCtrl').onclick = () => { const sc = needSc(); if (!sc || C2.selId == null) return status('Chọn một control trong bảng trước');
    A.quickEdit(p => K.mirrorControl(p, C2.selId).joints, 'Đã gương control sang bên kia'); };
  $('c2MirL').onclick = () => { needSc(); A.quickEdit(p => K.mirrorSide(p, 'L').joints, 'Đã gương trái → phải'); };
  $('c2MirR').onclick = () => { needSc(); A.quickEdit(p => K.mirrorSide(p, 'R').joints, 'Đã gương phải → trái'); };
  $('c2MirAll').onclick = () => { needSc(); A.quickEdit(p => K.mirrorPoseAll(p).joints, 'Đã gương cả tư thế'); };
  $('c2Save').onclick = () => { const sc = needSc(); if (!sc) return; const r = K.saveLocal(sc); showRes(r, 'Đã lưu control vào máy này'); };
  $('c2Load').onclick = () => { const sc = needSc(); if (!sc) return; const r = K.loadLocal(sc); showRes(r, r.ok ? `Đã tải control: ${r.imported} control` : ''); renderList(); refreshPoses(); };
  $('c2Export').onclick = () => { const sc = needSc(); if (!sc) return; A.dl(new TextEncoder().encode(JSON.stringify(K.exportJSON(sc), null, 1)), (sc.name || 'rig') + '_control_rig.json', 'application/json'); };
  $('c2Import').onchange = async e => { const f = e.target.files[0], sc = TS(); if (!f || !sc) return;
    try { const r = K.importJSON(sc, JSON.parse(await f.text())); showRes(r, `Đã nhập control: ${r.imported} control${r.missing.length ? ', không thấy khớp: ' + r.missing.join(', ') : ''}`); renderList(); refreshPoses(); }
    catch (err) { log('Control rig lỗi:', err.message); } };
  $('c2Self').onclick = () => { const sc = needSc(); if (!sc) return; const r = K.selfCheck(sc); renderList();
    out(`<b>Tự kiểm CTRL2: ${r.pass}/${r.total} PASS</b><br>` + r.checks.map(c => `<span class="${c.ok ? 'ok' : 'bad'}">${c.ok ? 'PASS' : 'FAIL'}</span> ${A.esc(c.name)} <i>${A.esc(c.detail)}</i>`).join('<br>'));
    status(`Tự kiểm control rig: ${r.pass}/${r.total} PASS`); log('CTRL2 selfCheck', r.pass + '/' + r.total); };

  /* ---------- vẽ control lên viewport: hook overlay + nhãn 2D ---------- */
  const vp = document.querySelector('.vp'); const labs = {};
  S.hooks.push(f => {
    const sc = TS(), it = TI(); if (!sc || !it || !it.W || it.sc !== sc) { for (const k in labs) labs[k].style.display = 'none'; return; }
    // đổi frame → thanh trượt về 0 (tư thế nền chỉ đúng cho 1 frame)
    if (f !== C2.lastFrame) { if (C2.lastFrame >= 0 && C2.base) resetSliderUI(); C2.lastFrame = f; }
    if (!K.st(sc).showAll) { for (const k in labs) labs[k].style.display = 'none'; return; }
    const ov = K.overlay(sc, it.W, it.offset || [0, 0, 0]);
    for (const l of ov.lines) VIEW.overlay.lines.push(l);
    for (const h of ov.handles) VIEW.overlay.handles.push(h);
    const seen = new Set();
    for (const lb of ov.labels) { seen.add(lb.id); let d = labs[lb.id];
      if (!d) { d = document.createElement('div'); d.className = 'ptlab'; d.style.fontSize = '11px'; vp.appendChild(d); labs[lb.id] = d; }
      d.textContent = lb.name; const q = VIEW.project(lb.pos); // lb.pos đã cộng it.offset trong CTRL2.overlay
      d.style.display = q.vis ? '' : 'none'; d.style.left = q.x + 'px'; d.style.top = (q.y - 14) + 'px'; }
    for (const k in labs) if (!seen.has(+k)) labs[k].style.display = 'none';
  });
  S.onTarget.push(() => { try { C2.selId = null; C2.base = null; resetSliderUI(); refreshJoints(); } catch (e) { A.log('Control rig lỗi: ' + e.message); } });
  S.onAnim.push(() => { try { refreshPoses(); } catch (e) {} });
  if (TS()) refreshJoints();
})();
