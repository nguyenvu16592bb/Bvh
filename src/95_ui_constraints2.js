"use strict";
/* ===================================================================================
   95_ui_constraints2.js — giao diện tab 8 · Constraints 2 + IK/FK Solver Engine
   (Đội 2, v10 — CASCADEUR AI PRO STUDIO §8 / MASTER PLAN Part 05)
   IIFE, mount được 2 cách:
     1) bvh.html: tự gắn vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
     2) CaRong.html: gọi window.BVHAPP.CONSTRAINTS2UI.mount(container) với
        container bất kỳ (CaRong.html chưa có #p-pose).
   Mọi thao tác sửa tư thế đi qua A.quickEdit (hoàn tác + phạm vi frame theo
   #pRange/#pRad) hoặc clipEdit (cả clip, tự chụp snapshot) — mẫu 93_ui_constraints.js.
   Kéo thanh trượt (influence / driver nắm tay) xem trực tiếp frame này (preview
   không ghi undo); thả ra mới ghi undo 1 lần — tránh spam lịch sử hoàn tác.
   Tiền tố id: v10c2*. Nhãn tiếng Việt, dùng được trên điện thoại (390px, .row
   flex-wrap), tương thích Chrome cũ (không optional chaining / ?? / spread).
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  const K = () => A.CONSTRAINTS2 || null;
  const log = A.log, status = A.status;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; try { A.ensureAnim(); } catch (e) { status('Chưa có rig để tạo clip'); return null; } return S.anim ? sc : null; };
  const esc = s => A.esc ? A.esc(s) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const qedit = (fn, label) => { if (!needAnim()) return; try { A.quickEdit(fn, label); } catch (e) { log('CONSTRAINTS2 lỗi:', e.message); status('Lỗi: ' + e.message); } };
  function clipEdit(fn, label) {
    const sc = S.target; if (!sc || !S.anim) return status('Chưa có clip');
    try {
      const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('CONSTRAINTS2: ' + label);
    } catch (e) { log('CONSTRAINTS2 lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  /* preview trực tiếp khi kéo slider: áp lên frame hiện tại, không ghi undo */
  function preview(fn) {
    const sc = needSc(); if (!sc || !S.anim) return;
    try {
      const p = POSE.sample(sc, S.anim, frameK());
      const r = fn(sc, p);
      const js = (r && r.joints && r.joints.length) ? r.joints : sc.joints;
      POSE.writeFrame(S.anim, frameK(), p, js);
      if (A.tick) A.tick();
    } catch (e) { log('CONSTRAINTS2 preview lỗi:', e.message); }
  }
  const fmt3 = v => (v == null ? '—' : '[' + v.map(x => (typeof x === 'number' ? x.toFixed(3) : x)).join(', ') + ']');
  const numVal = (id, def) => { const el = $(id); if (!el) return def; const v = parseFloat(el.value); return isNaN(v) ? def : v; };

  function mount(container) {
    if (!container || !K()) return false;
    if (container.querySelector('#v10c2box')) return true;
    const box = document.createElement('div');
    box.id = 'v10c2box';
    box.innerHTML = `
  <details class="sec" open><summary>Constraints 2 + IK/FK Solver Engine (v10 · Đội 2 — CASCADEUR §8 / Part 05)</summary><div>
    <div class="note">12 loại constraint (COPY/TRACK/IK/FLOOR/CHILD_OF/TRANSFORM/STRETCH/LOCK) + solver Fix B / FABRIK / CCD / Three-Bone / Jacobian / DLS + Full Body IK + Workflow 8 bước. Constraint áp khi bấm nút / kéo thanh trượt ở frame này; đã nối phát lại ở bước 8 của <span class="mono">evalLivePose</span> (70_ikfkblend.js).</div>

    <div class="note" style="font-weight:bold">Thêm constraint — xếp chồng theo thứ tự thêm (kéo ↑/↓ đổi thứ tự, kết quả đổi theo)</div>
    <div class="row"><label>Loại</label><select id="v10c2Type"></select>
    <label>Xương owner</label><select id="v10c2Owner"></select></div>
    <div class="row"><label>Target</label><select id="v10c2Target"></select>
    <label><input type="checkbox" id="v10c2UsePos"> Điểm cố định</label></div>
    <div class="row" id="v10c2PosRow" style="display:none"><label>Đích XYZ (m)</label>
      <input id="v10c2TX" type="number" step="0.01" value="0" style="max-width:70px">
      <input id="v10c2TY" type="number" step="0.01" value="0" style="max-width:70px">
      <input id="v10c2TZ" type="number" step="0.01" value="0" style="max-width:70px">
      <button class="btn sec" id="v10c2TakePos">Lấy vị trí đầu mút hiện tại</button></div>
    <div class="row"><label>Ảnh hưởng (%)</label><input id="v10c2Inf" type="range" min="0" max="100" value="100" style="flex:1"><span id="v10c2InfN">100%</span></div>
    <div class="row" id="v10c2ChainRow" style="display:none"><label>Chuỗi IK</label><select id="v10c2Chain"></select>
    <label>Solver</label><select id="v10c2Solver">
      <option value="twobone">Two-Bone (Fix B)</option><option value="fabrik">FABRIK</option>
      <option value="ccd">CCD</option><option value="threebone">Three-Bone</option>
      <option value="jacobian">Jacobian transpose</option><option value="dls">Damped Least Squares</option>
    </select></div>
    <div class="row" id="v10c2PoleRow" style="display:none"><label>Góc cực (°)</label><input id="v10c2Pole" type="number" value="0" step="5" style="max-width:70px">
    <button class="btn sec" id="v10c2CalPole">Hiệu chuẩn cực (quét 0–360°)</button><span id="v10c2PoleOut" class="note">—</span></div>
    <div class="row" id="v10c2AxesRow"><label>Trục</label><label><input type="checkbox" id="v10c2AxX" checked> X</label><label><input type="checkbox" id="v10c2AxY" checked> Y</label><label><input type="checkbox" id="v10c2AxZ" checked> Z</label>
    <label>Offset (m)</label><input id="v10c2OffX" type="number" step="0.01" value="0" style="max-width:60px"><input id="v10c2OffY" type="number" step="0.01" value="0" style="max-width:60px"><input id="v10c2OffZ" type="number" step="0.01" value="0" style="max-width:60px"></div>
    <div class="row" id="v10c2LimitRow" style="display:none"><label>Min</label><input id="v10c2Min" type="number" step="0.05" value="0.8" style="max-width:70px">
    <label>Max</label><input id="v10c2Max" type="number" step="0.05" value="1.25" style="max-width:70px">
    <label>Min XYZ (m)</label><input id="v10c2MinX" type="number" step="0.05" value="-0.25" style="max-width:60px"><input id="v10c2MinY" type="number" step="0.05" value="-0.25" style="max-width:60px"><input id="v10c2MinZ" type="number" step="0.05" value="-0.25" style="max-width:60px">
    <label>Max XYZ (m)</label><input id="v10c2MaxX" type="number" step="0.05" value="0.25" style="max-width:60px"><input id="v10c2MaxY" type="number" step="0.05" value="0.25" style="max-width:60px"><input id="v10c2MaxZ" type="number" step="0.05" value="0.25" style="max-width:60px"></div>
    <div class="row" id="v10c2TrRow" style="display:none"><label>Kênh</label><select id="v10c2TrCh"><option value="rotX">rotX</option><option value="rotY">rotY</option><option value="rotZ">rotZ</option></select>
    <label>Nguồn (°)</label><input id="v10c2TrSrc0" type="number" value="0" step="5" style="max-width:60px"><input id="v10c2TrSrc1" type="number" value="90" step="5" style="max-width:60px">
    <label>Đích (°)</label><input id="v10c2TrDst0" type="number" value="0" step="5" style="max-width:60px"><input id="v10c2TrDst1" type="number" value="45" step="5" style="max-width:60px"></div>
    <div class="row"><button class="btn sec" id="v10c2Add">+ Thêm constraint</button>
    <button class="btn sec" id="v10c2Apply">Áp constraints frame này</button>
    <button class="btn sec" id="v10c2ClearSolo">Bỏ solo</button></div>
    <div id="v10c2List" class="note">—</div>

    <div class="note" style="font-weight:bold">Xương đang bị tác động — bấm tên xương để highlight trên view</div>
    <div id="v10c2Affected" class="note">—</div>

    <div class="note" style="font-weight:bold">IK / FK — solver trực tiếp (không lưu constraint) + snap + ghim</div>
    <div class="row"><label>Chuỗi</label><select id="v10c2IkChain"></select>
    <label>Đích XYZ (m)</label><input id="v10c2IkTX" type="number" step="0.01" value="0" style="max-width:70px"><input id="v10c2IkTY" type="number" step="0.01" value="0" style="max-width:70px"><input id="v10c2IkTZ" type="number" step="0.01" value="0" style="max-width:70px">
    <button class="btn sec" id="v10c2IkTake">Lấy đầu mút</button></div>
    <div class="row"><label>Solver</label><select id="v10c2IkSolver">
      <option value="twobone">Two-Bone (Fix B)</option><option value="fabrik">FABRIK</option>
      <option value="ccd">CCD</option><option value="threebone">Three-Bone</option>
      <option value="jacobian">Jacobian transpose</option><option value="dls">DLS</option>
    </select>
    <button class="btn sec" id="v10c2IkSolve">Giải IK frame này</button>
    <label><input type="checkbox" id="v10c2Viz"> Hiện hình học solver (overlay)</label></div>
    <div class="row"><button class="btn sec" id="v10c2SnapFK2IK">Snap FK → IK (lưu đích)</button>
    <button class="btn sec" id="v10c2SnapIK2FK">Snap IK → FK</button>
    <button class="btn sec" id="v10c2FullBody">Full Body IK (tuần tự)</button>
    <button class="btn sec" id="v10c2FullBodyDLS">Full Body DLS (cùng lúc)</button></div>
    <div id="v10c2IkOut" class="note">—</div>
    <div class="row"><label>Ghim IK — chuỗi</label><select id="v10c2PinChain"></select>
    <label>Frame</label><input id="v10c2PinF0" type="number" value="0" step="1" style="max-width:60px"><input id="v10c2PinF1" type="number" value="10" step="1" style="max-width:60px">
    <button class="btn sec" id="v10c2PinAdd">+ Ghim đầu mút tại đây</button></div>
    <div class="row"><button class="btn sec" id="v10c2PinClip">Áp ghim cả clip (đo trượt)</button></div>
    <div id="v10c2PinList" class="note">—</div>

    <div class="note" style="font-weight:bold">FLOOR — chống lún sàn</div>
    <div class="row"><button class="btn sec" id="v10c2FloorAuto">Tính mặt sàn tự động</button><span id="v10c2FloorOut" class="note">—</span>
    <button class="btn sec" id="v10c2FloorAdd">+ FLOOR 2 chân</button></div>

    <div class="note" style="font-weight:bold">Driver — nắm tay 1 nút + driver tùy chỉnh (lái TRANSFORM)</div>
    <div class="row"><label>Bên</label><select id="v10c2Side"><option value="L">Trái</option><option value="R">Phải</option><option value="both" selected>Cả hai</option></select></div>
    <div class="row"><label>Nắm tay 1 nút (%)</label><input id="v10c2Fist" type="range" min="0" max="100" value="0" style="flex:1"><span id="v10c2FistN">0%</span></div>
    <div class="row"><label>Xương driver</label><select id="v10c2DrvJoint"></select>
    <label>Kênh</label><select id="v10c2DrvCh"><option value="rotX">rotX</option><option value="rotY">rotY</option><option value="rotZ">rotZ</option><option value="locX">locX</option><option value="locY">locY</option><option value="locZ">locZ</option></select>
    <label>Từ</label><input id="v10c2DrvFrom" type="number" value="0" step="5" style="max-width:60px"><label>Đến</label><input id="v10c2DrvTo" type="number" value="90" step="5" style="max-width:60px">
    <button class="btn sec" id="v10c2DrvAdd">+ Thêm driver</button></div>
    <div id="v10c2DrvList" class="note">—</div>
    <div id="v10c2HandWrap"></div>

    <div class="note" style="font-weight:bold">Bake constraints → FK + kiểm thử</div>
    <div class="row"><button class="btn sec" id="v10c2BakeClip">Bake cả clip → FK (đo sai số)</button>
    <button class="btn sec" id="v10c2SelfCheck">Chạy self-check (45 kiểm)</button></div>
    <div id="v10c2BakeOut" class="note">—</div>

    <div class="note" style="font-weight:bold">Workflow 5.4 — 8 bước: Chọn xương → IK/FK → Đặt đích → Tính chuỗi → Chạy solver → Áp giới hạn khớp → Cập nhật skeleton → Cập nhật mesh</div>
    <div class="row"><label>Xương</label><select id="v10c2WfBone"></select>
    <label>Chế độ</label><select id="v10c2WfMode"><option value="ik">IK</option><option value="fk">FK</option></select>
    <label>Solver</label><select id="v10c2WfSolver"><option value="twobone">Two-Bone (Fix B)</option><option value="fabrik">FABRIK</option><option value="ccd">CCD</option><option value="threebone">Three-Bone</option><option value="jacobian">Jacobian</option><option value="dls">DLS</option></select></div>
    <div class="row"><label>Đích XYZ (m)</label><input id="v10c2WfTX" type="number" step="0.01" value="0" style="max-width:70px"><input id="v10c2WfTY" type="number" step="0.01" value="0" style="max-width:70px"><input id="v10c2WfTZ" type="number" step="0.01" value="0" style="max-width:70px">
    <button class="btn sec" id="v10c2WfTake">Lấy đầu mút</button>
    <button class="btn sec" id="v10c2WfRun">Chạy Workflow</button></div>
    <div id="v10c2WfOut" class="note">—</div>

    <div class="note" style="font-weight:bold">Xuất / nhập JSON (phiên bản 2)</div>
    <div class="row"><button class="btn sec" id="v10c2Export">Xuất JSON</button>
    <button class="btn sec" id="v10c2Import">Nhập JSON</button></div>
    <textarea id="v10c2Json" rows="3" style="width:100%;box-sizing:border-box" placeholder="JSON constraints…"></textarea>
  </div></details>`;
    container.appendChild(box);

    /* ---------- danh sách khớp / chuỗi ---------- */
    function jointOptions() {
      const sc = S.target; if (!sc) return '';
      const R = SK.roles(sc);
      return sc.joints.map(j => {
        const role = Object.keys(R).find(r => R[r] === j);
        return '<option value="' + j + '">' + esc(sc.nodes[j].name) + (role ? ' (' + role + ')' : '') + '</option>';
      }).join('');
    }
    function chainOptions() {
      const sc = S.target; if (!sc || !K().listChains) return '';
      try {
        return K().listChains(sc).map(c => '<option value="' + esc(c.key) + '">' + esc(c.label || c.key) + ' (' + c.joints.length + ' khớp)</option>').join('');
      } catch (e) { return ''; }
    }
    function fillSelects() {
      const jo = jointOptions();
      for (const id of ['v10c2Owner', 'v10c2Target', 'v10c2DrvJoint', 'v10c2WfBone']) { const el = $(id); if (el) el.innerHTML = jo; }
      const co = chainOptions();
      for (const id of ['v10c2Chain', 'v10c2IkChain', 'v10c2PinChain']) { const el = $(id); if (el) el.innerHTML = co; }
      const sc = S.target;
      if (sc) {
        const R = SK.roles(sc);
        if (R.hand_L != null) $('v10c2Owner').value = String(R.hand_L);
        if (R.hand_R != null) $('v10c2Target').value = String(R.hand_R);
        if (R.upperarm_L != null) $('v10c2DrvJoint').value = String(R.upperarm_L);
        if (R.hand_L != null) $('v10c2WfBone').value = String(R.hand_L);
      }
    }
    function fillTypes() {
      const el = $('v10c2Type'); if (!el) return;
      el.innerHTML = K().listTypes().map(t => '<option value="' + esc(t.id) + '">' + esc(t.label) + '</option>').join('');
    }
    function onTypeChange() {
      const t = $('v10c2Type').value;
      $('v10c2ChainRow').style.display = (t === 'ik' || t === 'floor') ? '' : 'none';
      $('v10c2PoleRow').style.display = (t === 'ik') ? '' : 'none';
      $('v10c2AxesRow').style.display = (t === 'copy_location' || t === 'copy_scale') ? '' : 'none';
      $('v10c2LimitRow').style.display = (t === 'limit_location' || t === 'limit_scale') ? '' : 'none';
      $('v10c2TrRow').style.display = (t === 'transform') ? '' : 'none';
      $('v10c2UsePos').disabled = (t === 'child_of');
      if (t === 'child_of') { $('v10c2UsePos').checked = false; $('v10c2PosRow').style.display = 'none'; }
    }

    /* ---------- render danh sách ---------- */
    function renderList() {
      const sc = S.target; if (!sc) return;
      const list = K().listConstraints(sc);
      const solo = K().getSolo(sc);
      $('v10c2List').innerHTML = list.length ? list.map((c, i) =>
        '<div class="row"><span>#' + (i + 1) + ' <b>' + esc(c.type.toUpperCase()) + '</b> ' + esc(c.ownerName) +
        (c.targetName ? ' ← ' + esc(c.targetName) : (c.targetPos ? ' ← ' + fmt3(c.targetPos) : '')) +
        (c.params && c.params.solver ? ' · ' + esc(c.params.solver) : '') +
        (c.on ? '' : ' · TẮT') + (solo === c.id ? ' · SOLO' : '') + '</span></div>' +
        '<div class="row"><label>Ảnh hưởng</label><input type="range" min="0" max="100" value="' + Math.round(c.influence * 100) + '" data-v10c2-inf="' + c.id + '" style="flex:1"><span data-v10c2-infn="' + c.id + '">' + Math.round(c.influence * 100) + '%</span>' +
        '<button class="btn sec" data-v10c2-tog="' + c.id + '">' + (c.on ? 'Tắt' : 'Bật') + '</button>' +
        '<button class="btn sec" data-v10c2-solo="' + c.id + '">' + (solo === c.id ? 'Bỏ solo' : 'Solo') + '</button>' +
        '<button class="btn sec" data-v10c2-up="' + c.id + '">↑</button>' +
        '<button class="btn sec" data-v10c2-down="' + c.id + '">↓</button>' +
        '<button class="btn sec" data-v10c2-del="' + c.id + '">Xoá</button></div>').join('')
        : 'Chưa có constraint nào — thêm ở form trên.';
      const aff = K().affectedJoints(sc);
      const keys = Object.keys(aff);
      $('v10c2Affected').innerHTML = keys.length ? keys.map(j =>
        '<button class="btn sec" data-v10c2-joint="' + j + '">' + esc(sc.nodes[j].name) + '</button> <span class="note">← ' + aff[j].map(id => { const cc = list.find(x => x.id === id); return cc ? esc(cc.type.toUpperCase()) : esc(id); }).join(', ') + '</span><br>').join('')
        : 'Chưa có xương nào bị tác động.';
      const pins = K().listPins(sc);
      $('v10c2PinList').innerHTML = pins.length ? pins.map(pn =>
        '<div class="row"><span>Ghim <b>' + esc(pn.chainKey || pn.joints.map(j => sc.nodes[j].name).join('→')) + '</b> frame ' + pn.f0 + '–' + pn.f1 +
        ' · đích ' + (pn.targetName ? esc(pn.targetName) : fmt3(pn.targetPos)) + ' · ' + (pn.on ? 'BẬT' : 'TẮT') + '</span>' +
        '<button class="btn sec" data-v10c2-pindel="' + pn.id + '">Xoá</button></div>').join('') : 'Chưa có pin nào.';
      const drvs = K().listCustomDrivers(sc);
      $('v10c2DrvList').innerHTML = drvs.length ? drvs.map(d =>
        '<div class="row"><span>' + esc(d.label) + '</span><input type="range" min="0" max="100" value="0" data-v10c2-drv="' + d.id + '" style="flex:1"><span data-v10c2-drvn="' + d.id + '">0%</span>' +
        '<button class="btn sec" data-v10c2-drvdel="' + d.id + '">Xoá</button></div>').join('') : 'Chưa có driver tùy chỉnh — V9 đã có nắm/mở/đối diện/xoè (dùng chung).';
    }
    function buildHandButtons() {
      const wrap = $('v10c2HandWrap'); if (!wrap) return;
      if ($('v9cbox')) { wrap.innerHTML = ''; return; } /* V9 đã có nút tư thế tay — không nhân đôi */
      const forms = K().HAND_FORMS2 ? K().HAND_FORMS2() : {};
      const ids = Object.keys(forms);
      if (!ids.length) { wrap.innerHTML = ''; return; }
      wrap.innerHTML = '<div class="note" style="font-weight:bold">Tư thế tay nhanh — theo tay người thật (DIP ≈ 0,67 × PIP)</div><div class="btns">' +
        ids.map(id => '<button class="btn sec" data-v10c2-form="' + esc(id) + '">' + esc(forms[id].label || id) + '</button>').join('') + '</div>';
    }
    function refresh() {
      fillTypes(); fillSelects(); onTypeChange(); buildHandButtons(); renderList();
    }
    if (S.onTarget) S.onTarget.push(refresh);

    /* ---------- sự kiện form thêm ---------- */
    $('v10c2Type').addEventListener('change', onTypeChange);
    $('v10c2UsePos').addEventListener('change', () => { $('v10c2PosRow').style.display = $('v10c2UsePos').checked ? '' : 'none'; });
    $('v10c2Inf').addEventListener('input', () => { $('v10c2InfN').textContent = $('v10c2Inf').value + '%'; });
    $('v10c2TakePos').onclick = () => {
      const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
      const p = POSE.sample(sc, S.anim, frameK());
      const W = POSE.world(p), j = +$('v10c2Owner').value;
      const pos = M.m4pos(W[j]);
      $('v10c2TX').value = pos[0].toFixed(3); $('v10c2TY').value = pos[1].toFixed(3); $('v10c2TZ').value = pos[2].toFixed(3);
      status('Đã lấy vị trí hiện tại của ' + sc.nodes[j].name);
    };
    $('v10c2CalPole').onclick = () => {
      const sc = needSc(); if (!sc) return;
      const chainKey = $('v10c2Chain').value;
      const ch = POSE.chainsOf(sc)[chainKey];
      if (!ch) return status('Không có chuỗi ' + chainKey);
      const r = K().calibratePoleAngle(sc, ch.joints.slice(0, 3), { chainKey });
      $('v10c2PoleOut').innerHTML = r.ok ? ('Góc tốt nhất: <b>' + r.angle + '°</b> · sai số TB ' + r.errorMm + ' mm · tối đa ' + r.maxMm + ' mm / ' + r.samples + ' mẫu') : ('Lỗi: ' + (r.missing || []).join('; '));
      if (r.ok) $('v10c2Pole').value = String(r.angle);
      status(r.ok ? 'Hiệu chuẩn cực xong: ' + r.angle + '°' : 'Hiệu chuẩn cực lỗi');
    };
    $('v10c2Add').onclick = () => {
      const sc = needSc(); if (!sc) return;
      const type = $('v10c2Type').value;
      const owner = +$('v10c2Owner').value;
      const target = $('v10c2UsePos').checked ? [numVal('v10c2TX', 0), numVal('v10c2TY', 0), numVal('v10c2TZ', 0)] : (+$('v10c2Target').value);
      const params = {};
      if (type === 'copy_location') {
        params.axes = ($('v10c2AxX').checked ? 'x' : '') + ($('v10c2AxY').checked ? 'y' : '') + ($('v10c2AxZ').checked ? 'z' : '') || 'xyz';
        params.offset = [numVal('v10c2OffX', 0), numVal('v10c2OffY', 0), numVal('v10c2OffZ', 0)];
      }
      if (type === 'copy_scale') params.factor = numVal('v10c2Max', 1);
      if (type === 'limit_scale') { params.min = numVal('v10c2Min', 0.8); params.max = numVal('v10c2Max', 1.25); }
      if (type === 'limit_location') {
        params.min = [numVal('v10c2MinX', -0.25), numVal('v10c2MinY', -0.25), numVal('v10c2MinZ', -0.25)];
        params.max = [numVal('v10c2MaxX', 0.25), numVal('v10c2MaxY', 0.25), numVal('v10c2MaxZ', 0.25)];
      }
      if (type === 'ik' || type === 'floor') params.chainKey = $('v10c2Chain').value;
      if (type === 'ik') { params.solver = $('v10c2Solver').value; params.poleAngleDeg = numVal('v10c2Pole', 0); }
      if (type === 'transform') {
        const ch = $('v10c2TrCh').value;
        params.channels = {};
        params.channels[ch] = { on: true, src: [numVal('v10c2TrSrc0', 0), numVal('v10c2TrSrc1', 90)], dst: [numVal('v10c2TrDst0', 0), numVal('v10c2TrDst1', 45)] };
      }
      const r = K().addConstraint(sc, type, owner, target, { influence: (+$('v10c2Inf').value) / 100, params });
      if (!r.ok) { status('Không thêm được: ' + (r.missing || []).join('; ')); log('CONSTRAINTS2 thêm lỗi:', (r.missing || []).join('; ')); return; }
      status('Đã thêm ' + type.toUpperCase() + ': ' + r.constraint.ownerName + (r.constraint.targetName ? ' ← ' + r.constraint.targetName : ''));
      renderList();
    };
    $('v10c2Apply').onclick = () => qedit(p => {
      const sc = S.target, r = K().applyConstraints2(sc, p);
      status('Đã áp constraints: ' + ((r && r.joints) ? r.joints.length : 0) + ' khớp đổi' + (r && r.missing && r.missing.length ? ' · thiếu: ' + r.missing.join(' · ') : ''));
      return (r && r.joints) || sc.joints;
    }, 'Đã áp constraints 2 frame này');
    $('v10c2ClearSolo').onclick = () => { const sc = needSc(); if (!sc) return; K().setSolo(sc, null); status('Đã bỏ solo'); renderList(); };

    /* ---------- danh sách: toggle / solo / reorder / delete / influence ---------- */
    box.addEventListener('click', ev => {
      const sc = S.target; if (!sc) return;
      const t = ev.target.closest('[data-v10c2-tog],[data-v10c2-del],[data-v10c2-solo],[data-v10c2-up],[data-v10c2-down],[data-v10c2-pindel],[data-v10c2-drvdel],[data-v10c2-joint],[data-v10c2-form]');
      if (!t) return;
      if (t.dataset.v10c2Tog) { const c = K().listConstraints(sc).find(x => x.id === t.dataset.v10c2Tog); K().setConstraintOn(sc, t.dataset.v10c2Tog, !(c && c.on)); status('Đã đổi bật/tắt ' + t.dataset.v10c2Tog); }
      else if (t.dataset.v10c2Del) { K().removeConstraint(sc, t.dataset.v10c2Del); status('Đã xoá constraint'); }
      else if (t.dataset.v10c2Solo) { const cur = K().getSolo(sc); K().setSolo(sc, cur === t.dataset.v10c2Solo ? null : t.dataset.v10c2Solo); status(cur === t.dataset.v10c2Solo ? 'Đã bỏ solo' : 'Solo: chỉ chạy constraint này'); }
      else if (t.dataset.v10c2Up) { K().moveConstraint(sc, t.dataset.v10c2Up, -1); status('Đã dời constraint lên (thứ tự đổi → kết quả đổi)'); }
      else if (t.dataset.v10c2Down) { K().moveConstraint(sc, t.dataset.v10c2Down, 1); status('Đã dời constraint xuống (thứ tự đổi → kết quả đổi)'); }
      else if (t.dataset.v10c2Pindel) { K().removePin(sc, t.dataset.v10c2Pindel); status('Đã xoá pin'); }
      else if (t.dataset.v10c2Drvdel) { K().removeCustomDriver(sc, t.dataset.v10c2Drvdel); status('Đã xoá driver'); }
      else if (t.dataset.v10c2Joint) {
        const j = +t.dataset.v10c2Joint;
        if (A.VIEW && A.VIEW.opts) { A.VIEW.opts.selJoint = j; if (A.tick) A.tick(); }
        const c = K().listConstraints(sc).find(x => x.type === 'ik' && x.params && x.params.joints && x.params.joints.indexOf(j) >= 0);
        if (c && S.anim) { const p = POSE.sample(sc, S.anim, frameK()); drawViz(sc, p, c); }
        status('Đã chọn xương ' + sc.nodes[j].name + ' trên view');
      }
      else if (t.dataset.v10c2Form) { applyHandForm(t.dataset.v10c2Form); }
      renderList();
    });
    box.addEventListener('input', ev => {
      const t = ev.target;
      if (t.dataset && t.dataset.v10c2Inf) {
        const id = t.dataset.v10c2Inf;
        const lbl = box.querySelector('[data-v10c2-infn="' + id + '"]'); if (lbl) lbl.textContent = t.value + '%';
        preview((sc, p) => { K().setConstraintInfluence(sc, id, (+t.value) / 100); return K().applyConstraints2(sc, p); });
      }
      if (t.dataset && t.dataset.v10c2Drv) {
        const id = t.dataset.v10c2Drv;
        const lbl = box.querySelector('[data-v10c2-drvn="' + id + '"]'); if (lbl) lbl.textContent = t.value + '%';
        preview((sc, p) => { K().setCustomDriverValue(sc, id, (+t.value) / 100); return K().applyCustomDrivers(sc, p); });
      }
    });
    box.addEventListener('change', ev => {
      const t = ev.target;
      if (t.dataset && t.dataset.v10c2Inf) qedit(p => { const sc = S.target; return (K().applyConstraints2(sc, p).joints) || sc.joints; }, 'Đổi ảnh hưởng constraint');
      if (t.dataset && t.dataset.v10c2Drv) qedit(p => { const sc = S.target; return (K().applyCustomDrivers(sc, p).joints) || sc.joints; }, 'Đổi driver tùy chỉnh');
    });

    /* ---------- overlay hình học solver ---------- */
    function drawViz(sc, p, c) {
      if (!$('v10c2Viz') || !$('v10c2Viz').checked) return;
      if (!A.VIEW || !A.VIEW.overlay) return;
      try {
        const r = K().solverViz(sc, p, c);
        if (!r.ok) return;
        const pts = [], lns = [];
        for (const pt of r.points) pts.push([pt.pos[0], pt.pos[1], pt.pos[2], 1, 1, 1, 1]);
        const tp = r.points[r.points.length - 1];
        if (tp && tp.name === 'target') pts[pts.length - 1] = [tp.pos[0], tp.pos[1], tp.pos[2], 1, 0.2, 0.2, 1];
        for (const ln of r.lines) lns.push([ln.a[0], ln.a[1], ln.a[2], ln.b[0], ln.b[1], ln.b[2], 0.2, 0.8, 1, 1]);
        A.VIEW.overlay.points = pts; A.VIEW.overlay.lines = lns;
        if (A.tick) A.tick();
      } catch (e) { log('CONSTRAINTS2 viz lỗi:', e.message); }
    }

    /* ---------- IK trực tiếp ---------- */
    function ikTarget() { return [numVal('v10c2IkTX', 0), numVal('v10c2IkTY', 0), numVal('v10c2IkTZ', 0)]; }
    $('v10c2IkTake').onclick = () => {
      const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
      const ch = POSE.chainsOf(sc)[$('v10c2IkChain').value];
      if (!ch) return status('Không có chuỗi');
      const p = POSE.sample(sc, S.anim, frameK());
      const pos = M.m4pos(POSE.world(p)[ch.joints[ch.joints.length - 1]]);
      $('v10c2IkTX').value = pos[0].toFixed(3); $('v10c2IkTY').value = pos[1].toFixed(3); $('v10c2IkTZ').value = pos[2].toFixed(3);
    };
    $('v10c2IkSolve').onclick = () => {
      const sc = needSc(); if (!sc) return;
      const ch = POSE.chainsOf(sc)[$('v10c2IkChain').value];
      if (!ch || ch.joints.length < 3) return status('Chuỗi cần ít nhất 3 khớp');
      const T = ikTarget(), solver = $('v10c2IkSolver').value;
      qedit(p => {
        const js = ch.joints.slice();
        const bend = $('v10c2IkChain').value.indexOf('leg') === 0 ? 'front' : 'back';
        const pole = K().poleAngleToDir ? K().poleAngleToDir(sc, js, numVal('v10c2Pole', 0), bend) : null;
        let r = null;
        if (solver === 'fabrik') r = K().solveFabrikChain(p, js, T, {});
        else if (solver === 'ccd') r = K().solveCCDChain(p, js, T, {});
        else if (solver === 'threebone') r = K().solveThreeBone(p, js.slice(0, 4), T, pole, {});
        else if (solver === 'jacobian') r = K().solveJacobian(p, js, T, { method: 'transpose', iters: 800 });
        else if (solver === 'dls') r = K().solveJacobian(p, js, T, { method: 'dls', iters: 150 });
        else r = K().solveTwoBoneFixB(p, js[0], js[1], js[2], T, pole, {});
        $('v10c2IkOut').innerHTML = r && r.ok ? ('Solver <b>' + esc(r.solver || solver) + '</b>: sai số đầu mút <b>' + r.endErrMm + ' mm</b>' + (r.iters != null ? ' · ' + r.iters + ' vòng' : '') + (r.converged === false ? ' · <b>chưa hội tụ</b> (đích ngoài tầm với?)' : '')) : ('Lỗi: ' + ((r && r.reason) || 'không giải được'));
        status(r && r.ok ? 'IK xong: sai số ' + r.endErrMm + ' mm' : 'IK lỗi');
        return js;
      }, 'Giải IK trực tiếp (' + solver + ')');
    };
    $('v10c2SnapFK2IK').onclick = () => {
      const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
      const p = POSE.sample(sc, S.anim, frameK());
      const r = K().snapFKtoIK(sc, p, $('v10c2IkChain').value);
      $('v10c2IkOut').innerHTML = r.ok ? ('Snap FK → IK: đích ' + fmt3(r.target) + ' · cực ' + fmt3(r.pole)) : ('Lỗi: ' + (r.missing || []).join('; '));
      status(r.ok ? 'Đã lưu đích IK = đầu mút FK hiện tại' : 'Snap lỗi');
    };
    $('v10c2SnapIK2FK').onclick = () => qedit(p => {
      const sc = S.target, r = K().snapIKtoFK(sc, p, $('v10c2IkChain').value);
      $('v10c2IkOut').innerHTML = r.ok ? ('Snap IK → FK: xoay tối đa ' + r.maxRotDeg + '° trên chuỗi ' + esc(r.chainKey)) : ('Lỗi: ' + (r.missing || []).join('; '));
      return (r && r.joints) || sc.joints;
    }, 'Snap IK → FK');
    $('v10c2FullBody').onclick = () => qedit(p => {
      const sc = S.target, jobs = K().defaultFullBodyJobs(sc, p);
      const r = K().fullBodyIK(sc, p, jobs, {});
      $('v10c2IkOut').innerHTML = r.chains.map(c => esc(c.key) + ': ' + (c.ok ? c.endErrMm + ' mm (' + esc(c.solver) + ')' : 'lỗi')).join('<br>');
      status(r.ok ? 'Full Body IK (tuần tự) xong' : 'Full Body IK có chuỗi lỗi');
      return sc.joints;
    }, 'Full Body IK tuần tự');
    $('v10c2FullBodyDLS').onclick = () => qedit(p => {
      const sc = S.target;
      const W = POSE.world(p), R = SK.roles(sc);
      const effs = [];
      for (const s of ['L', 'R']) {
        if (R['hand_' + s] == null) continue;
        const js = [R['upperarm_' + s], R['lowerarm_' + s], R['hand_' + s]];
        const A0 = M.m4pos(W[js[0]]);
        const L0 = M.dist(A0, M.m4pos(W[js[1]])) + M.dist(M.m4pos(W[js[1]]), M.m4pos(W[js[2]]));
        effs.push({ key: 'hand_' + s, joints: js, target: M.add(A0, M.scl(M.norm([s === 'L' ? 0.3 : -0.3, -0.8, 0.4]), L0 * 0.7)) });
      }
      const spine = POSE.chainsOf(sc).spine;
      if (spine && spine.joints.length >= 3 && R.head != null) {
        const root = M.m4pos(W[spine.joints[0]]);
        const hd = M.m4pos(W[R.head]);
        effs.push({ key: 'head', joints: spine.joints.slice(), target: M.add(root, M.scl(M.norm(M.sub(hd, root)), M.dist(root, hd) * 0.98)) });
      }
      const r = K().solveFullBodyDLS(sc, p, effs, { lambda: 0.2, iters: 150 });
      $('v10c2IkOut').innerHTML = r.ok ? r.perEffector.map(x => esc(x.key) + ': ' + x.endErrMm + ' mm').join('<br>') + '<br>' + r.iters + ' vòng · DLS đa đầu mút cùng lúc' : ('Lỗi: ' + (r.reason || 'không giải được'));
      status(r.ok ? 'Full Body DLS xong: tệ nhất ' + r.maxErrMm + ' mm' : 'Full Body DLS lỗi');
      return sc.joints;
    }, 'Full Body DLS');

    /* ---------- ghim IK ---------- */
    $('v10c2PinAdd').onclick = () => {
      const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
      const ch = POSE.chainsOf(sc)[$('v10c2PinChain').value];
      if (!ch) return status('Không có chuỗi');
      const p = POSE.sample(sc, S.anim, frameK());
      const T = M.m4pos(POSE.world(p)[ch.joints[ch.joints.length - 1]]);
      const r = K().addPin(sc, { chainKey: $('v10c2PinChain').value, target: T, f0: +$('v10c2PinF0').value, f1: +$('v10c2PinF1').value });
      if (!r.ok) return status('Không ghim được: ' + (r.missing || []).join('; '));
      status('Đã ghim ' + r.pin.chainKey + ' frame ' + r.pin.f0 + '–' + r.pin.f1 + ' tại ' + fmt3(T));
      renderList();
    };
    $('v10c2PinClip').onclick = () => {
      const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
      clipEdit((sc2, anim) => {
        const r = K().applyPinsToClip(sc2, anim);
        $('v10c2PinList').innerHTML = 'Đã ghim ' + r.frames + ' frame · trượt đầu mút tối đa <b>' + r.slideMm + ' mm</b> (mục tiêu ≤ 2 mm)';
      }, 'Đã áp ghim IK cả clip');
      renderList();
    };

    /* ---------- FLOOR ---------- */
    $('v10c2FloorAuto').onclick = () => {
      const sc = needSc(); if (!sc) return;
      const r = K().autoFloorY(sc);
      $('v10c2FloorOut').innerHTML = r.ok ? ('Mặt sàn tự động: <b>Y = ' + r.floorY + ' m</b> (' + esc(r.source || '') + ')') : ('Lỗi: ' + (r.missing || []).join('; '));
      status(r.ok ? 'Mặt sàn Y = ' + r.floorY + ' m' : 'Không tính được mặt sàn');
    };
    $('v10c2FloorAdd').onclick = () => {
      const sc = needSc(); if (!sc) return;
      const fy = K().autoFloorY(sc);
      let n = 0;
      for (const ck of ['legL', 'legR']) {
        const r = K().addConstraint(sc, 'floor', POSE.chainsOf(sc)[ck] ? POSE.chainsOf(sc)[ck].joints[POSE.chainsOf(sc)[ck].joints.length - 1] : 'foot_L', null, { params: { chainKey: ck, floorY: fy.ok ? fy.floorY : null } });
        if (r.ok) n++;
      }
      status(n ? 'Đã thêm ' + n + ' FLOOR (2 chân)' : 'Không thêm được FLOOR');
      renderList();
    };

    /* ---------- DRIVER ---------- */
    $('v10c2Fist').addEventListener('input', () => {
      $('v10c2FistN').textContent = $('v10c2Fist').value + '%';
      preview((sc, p) => K().applyDrivers2(sc, p, { fist: (+$('v10c2Fist').value) / 100, side: $('v10c2Side').value }));
    });
    $('v10c2Fist').addEventListener('change', () => qedit(p => {
      const sc = S.target, r = K().applyDrivers2(sc, p, { fist: (+$('v10c2Fist').value) / 100, side: $('v10c2Side').value });
      status('Đã áp nắm tay ' + $('v10c2Fist').value + '%');
      return (r && r.joints) || sc.joints;
    }, 'Nắm tay 1 nút'));
    $('v10c2DrvAdd').onclick = () => {
      const sc = needSc(); if (!sc) return;
      const r = K().addCustomDriver(sc, { joint: +$('v10c2DrvJoint').value, channel: $('v10c2DrvCh').value, from: +$('v10c2DrvFrom').value, to: +$('v10c2DrvTo').value });
      if (!r.ok) return status('Không thêm được driver: ' + (r.missing || []).join('; '));
      status('Đã thêm driver: ' + r.driver.label);
      renderList();
    };
    function applyHandForm(id) {
      const sc = needSc(); if (!sc) return;
      qedit(p => {
        const r = K().applyHandForm2(sc, p, $('v10c2Side').value, id);
        status('Đã áp tư thế tay: ' + id);
        return (r && r.joints) || sc.joints;
      }, 'Tư thế tay ' + id);
    }

    /* ---------- BAKE + SELF-CHECK ---------- */
    $('v10c2BakeClip').onclick = () => {
      const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
      clipEdit((sc2, anim) => {
        const r = K().bakeToFK(sc2, anim, {});
        $('v10c2BakeOut').innerHTML = r.ok ? ('Bake xong: ' + r.frames + ' frame · ' + r.joints + ' khớp · sai số tối đa <b>' + r.maxErrMm + ' mm</b> · TB ' + r.meanErrMm + ' mm (mục tiêu ~0 mm — chỉ còn Float32)') : ('Bake lỗi: ' + (r.missing || []).join('; '));
        status(r.ok ? 'Bake xong, sai số tối đa ' + r.maxErrMm + ' mm' : 'Bake lỗi');
      }, 'Bake constraints → FK cả clip');
    };
    $('v10c2SelfCheck').onclick = () => {
      const sc = needSc(); if (!sc) return;
      let s;
      try { s = K().selfCheck(sc); } catch (e) { $('v10c2BakeOut').innerHTML = 'selfCheck lỗi: ' + esc(e.message); return; }
      const fails = s.checks.filter(c => !c.ok);
      $('v10c2BakeOut').innerHTML = '<b>Self-check: ' + s.pass + ' PASS / ' + s.fail + ' FAIL / ' + s.total + ' kiểm</b>' +
        (fails.length ? '<br>' + fails.map(c => '✗ ' + esc(c.name) + ' — ' + esc(c.value || '')) : '<br>Đạt hết.');
      status('Self-check: ' + s.pass + '/' + s.total + ' PASS');
    };

    /* ---------- WORKFLOW 5.4 ---------- */
    $('v10c2WfTake').onclick = () => {
      const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
      const p = POSE.sample(sc, S.anim, frameK());
      const W = POSE.world(p), j = +$('v10c2WfBone').value;
      const pos = M.m4pos(W[j]);
      $('v10c2WfTX').value = pos[0].toFixed(3); $('v10c2WfTY').value = pos[1].toFixed(3); $('v10c2WfTZ').value = pos[2].toFixed(3);
    };
    $('v10c2WfRun').onclick = () => {
      const sc = needSc(); if (!sc) return;
      const o = { bone: +$('v10c2WfBone').value, mode: $('v10c2WfMode').value, solver: $('v10c2WfSolver').value,
        targetPos: [numVal('v10c2WfTX', 0), numVal('v10c2WfTY', 0), numVal('v10c2WfTZ', 0)] };
      qedit(p => {
        const r = K().runWorkflow(sc, p, o);
        $('v10c2WfOut').innerHTML = '<b>Workflow: ' + (r.ok ? 'OK' : 'DỪNG Ở BƯỚC LỖI') + '</b><br>' +
          r.steps.map(s2 => (s2.ok ? '✓' : '✗') + ' Bước ' + s2.step + ': ' + esc(s2.detail || '') + (s2.skipped ? ' (bỏ qua)' : '')).join('<br>') +
          (r.endErrMm != null ? '<br>Sai số đầu mút: ' + r.endErrMm + ' mm' : '');
        status(r.ok ? 'Workflow xong' : 'Workflow dừng ở bước lỗi');
        return sc.joints;
      }, 'Chạy Workflow 5.4');
    };

    /* ---------- JSON ---------- */
    $('v10c2Export').onclick = () => {
      const sc = needSc(); if (!sc) return;
      $('v10c2Json').value = JSON.stringify(K().exportJSON(sc), null, 1);
      status('Đã xuất JSON constraints (phiên bản 2)');
    };
    $('v10c2Import').onclick = () => {
      const sc = needSc(); if (!sc) return;
      let data;
      try { data = JSON.parse($('v10c2Json').value); } catch (e) { return status('JSON lỗi: ' + e.message); }
      const r = K().importJSON(sc, data);
      status(r.ok ? 'Đã nhập ' + r.imported + ' constraint' : 'Nhập lỗi: ' + (r.missing || []).join('; '));
      renderList();
    };

    refresh();
    return true;
  }

  A.CONSTRAINTS2UI = { mount };
  /* LAYOUT-FIX 2026-12-06 (carong-layout): KHÔNG tự mount vào #p-pose ở đây.
     CaRong mount DUY NHẤT qua finishLoader → mount(#constraints2Mount) trong
     #p-pose. Tự mount + finishLoader mount = 2 bản #v10c2box (panel Constraints
     hiện 2 lần). Đường tự mount này chỉ dành cho bvh.html (xem chú thích đầu file). */
})();
