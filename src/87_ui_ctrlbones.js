"use strict";
/* ===================================================================================
   87_ui_ctrlbones.js — giao diện Xương CTRL + Bone Layers (Đội B, v9)
   IIFE, append khối #cbbox vào pane tab 8 (#p-pose, cạnh khối IK/FK/CTRL2) lúc khởi
   tạo (KHÔNG sửa shell). Mọi sửa tư thế đi qua A.begin/commit/cancel (hoàn tác +
   phạm vi frame/mềm/cả clip theo #pRange/#pRad) — trừ bật/tắt layer, màu, hình
   (chỉ đổi state hiển thị, không ghi clip). Hình CTRL vẽ lên viewport qua S.hooks
   → VIEW.overlay (lines/handles, cùng cơ chế với hook CTRL2) + nhãn tên 2D.
   Kéo trực tiếp hình CTRL: đăng ký A.TOOLS.ctrl (dùng CTRLBONES.pick/moveCtrl),
   bật bằng VIEW.setTool từ nút trong panel — không cần sửa file cũ (xem
   CTRLBONES.HOOK_SPEC mục 2 nếu muốn thêm nút chế độ vào #modes + phím tắt).
   Nút chạy lâu: tạo CTRL chạy theo từng nhóm có thanh tiến trình % + bước +
   thời gian chạy/ETA + nút hủy (runSteps bên dưới).
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.CTRLBONES) return;
  const K = A.CTRLBONES, TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status, val = id => +$(id).value;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const hitR = e => e.pointerType === 'touch' ? 30 : 16;
  const CB = { selId: null, lastFrame: -1 };

  /* ---------- công cụ kéo CTRL trên viewport (TOOLS.ctrl) ---------- */
  function makeCtrlTool() {
    return {
      down(x, y, e) {
        const sc = TS(), it = TI();
        if (!sc || !it || !it.W) return false;
        if (!K.st(sc).visible) return false;
        const c = K.pick(sc, it.W, x, y, hitR(e), VIEW.projector(), it.offset || [0, 0, 0]);
        if (!c) return false;
        K.select(sc, c.id); CB.selId = c.id; renderList();
        if (A.select) A.select(c.joint);
        try {
          const tx = A.begin();
          const W = POSE.world(tx.pose0);
          this.d = { ctrl: c, start: c.pos.slice(), plane0: VIEW.onPlane(x, y, c.pos), W0: W };
          return true;
        } catch (err) { log(err.message); return false; }
      },
      move(x, y) {
        const d = this.d, tx = A.U.tx;
        if (!d || !tx) return;
        const sc = TS();
        const P = M.add(d.start, M.sub(VIEW.onPlane(x, y, d.start), d.plane0));
        const p = POSE.clone(tx.pose0);
        const res = K.moveCtrl(sc, p, d.ctrl.id, P);
        if (!res.ok) { $('cbHint').textContent = 'Không kéo được: ' + (res.missing || []).join('; '); return; }
        if (A.post) A.post(p, res.joints);
        POSE.writeFrame(tx.anim, tx.k, p, res.joints);
        d.p = p; d.js = res.joints;
        K.update(sc, POSE.world(p), (TI() || {}).offset || [0, 0, 0]);
        $('cbHint').textContent = d.ctrl.label + ': đã dời' + (res.errMm >= 0 ? ' · sai số ' + res.errMm.toFixed(1) + ' mm' : '');
      },
      up(x, y, e, cancelled) {
        const d = this.d; this.d = null;
        if (!A.U.tx) return;
        if (cancelled || !d || !d.p) { A.cancel(); $('cbHint').textContent = 'Đã hủy kéo CTRL'; return; }
        A.commit(d.p, d.js);
        $('cbHint').textContent = 'Đã kéo ' + d.ctrl.label + ' (đã ghi frame ' + frameK() + ')';
      },
    };
  }
  if (A.TOOLS) A.TOOLS.ctrl = makeCtrlTool();

  /* ---------- dựng khối điều khiển ---------- */
  const box = document.createElement('div');
  box.id = 'cbbox';
  const shapeOpts = K.shapeNames().map(s => `<option value="${s}">${K.shapeLabel(s)}</option>`).join('');
  const shapeRows = [['master', 'Master'], ['hips', 'Hông'], ['spine', 'Lưng'], ['chest', 'Ngực'], ['neck', 'Cổ'], ['head', 'Đầu'],
    ['shoulder', 'Vai (2 bên)'], ['hand', 'Bàn tay (2 bên)'], ['foot', 'Bàn chân (2 bên)'], ['toe', 'Ngón chân (2 bên)'],
    ['pole', 'Cực khuỷu/gối'], ['finger', 'Ngón tay']].map(([r, lb]) =>
    `<div class="row"><label>${lb}</label><select id="cbShape_${r}" style="flex:1">${shapeOpts}</select></div>`).join('');
  box.innerHTML = `
  <details class="sec" open><summary>Xương CTRL · bật/tắt &amp; bone layers</summary><div>
    <div class="row"><label><input type="checkbox" id="cbShow"> Hiện xương CTRL</label>
      <button class="btn sec" id="cbBuild">Tạo xương CTRL</button>
      <button class="btn sec" id="cbClear">Xoá xương CTRL</button></div>
    <div class="row" id="cbLayers">
      <label><input type="checkbox" id="cbLayDeform" checked> Deform (xương thật)</label>
      <label><input type="checkbox" id="cbLayCtrl" checked> CTRL</label>
      <label><input type="checkbox" id="cbLayPole" checked> Pole (cực)</label></div>
    <div class="row"><label><input type="checkbox" id="cbLock"> Khóa xương deform (không chọn được bằng chuột)</label>
      <label><input type="checkbox" id="cbHide"> Ẩn xương deform (không vẽ khung xương)</label></div>
    <div class="row"><button class="btn sec" id="cbDragMode">✥ Bật chế độ kéo CTRL</button>
      <button class="btn sec" id="cbViewMode">👁 Về chế độ xem</button></div>
    <div class="note" id="cbHint">Chạm hình CTRL trong viewport để chọn, kéo để dời xương tương ứng (bàn tay/chân giải IK 2 xương, cực giải lại chuỗi, cột sống FABRIK). Khóa/ẩn xương deform có hiệu lực ngay trong chế độ kéo CTRL; ẩn khung xương deform trong mọi chế độ cần đội tích hợp (xem CTRLBONES.HOOK_SPEC mục 4).</div>
    <div id="cbProg" style="display:none;margin-top:6px">
      <div class="row"><span class="mono" id="cbProgLabel" style="flex:1">…</span><button class="btn sec" id="cbProgCancel">Hủy</button></div>
      <div style="height:10px;background:#222a38;border-radius:5px;overflow:hidden"><div id="cbProgBar" style="height:100%;width:0%;background:#4aa3ff"></div></div>
      <div class="mono" id="cbProgText" style="font-size:11px">0%</div></div>
  </div></details>
  <details class="sec" open><summary>Màu theo bên</summary><div>
    <div class="row"><label>Trái (xanh dương)</label><input id="cbColL" type="color" value="#40b3ff">
      <label>Phải (đỏ)</label><input id="cbColR" type="color" value="#ff734d">
      <label>Giữa (vàng)</label><input id="cbColC" type="color" value="#ffd940">
      <button class="btn sec" id="cbColReset">Mặc định</button></div>
    <div class="note">Đổi màu là đổi cho mọi CTRL cùng bên (trái/phải/giữa), áp ngay lên viewport.</div>
  </div></details>
  <details class="sec"><summary>Hình CTRL theo vai trò</summary><div>
    ${shapeRows}
    <div class="note">Đổi hình là đổi cho mọi CTRL cùng vai trò (vd. chọn “Ghim” cho Cực thì cả 4 cực khuỷu/gối đổi theo) và nhớ cho lần tạo sau.</div>
  </div></details>
  <details class="sec" open><summary>Danh sách CTRL</summary><div>
    <table class="iktab" id="cbList"></table>
    <div class="btns"><button class="btn sec" id="cbSelf">Chạy tự kiểm (CTRLBONES.selfCheck)</button>
      <button class="btn sec" id="cbExport">Xuất .json</button>
      <label class="btn sec" style="cursor:pointer">Nhập .json<input type="file" id="cbImport" accept=".json" hidden></label></div>
    <div class="note" id="cbOut">Chưa tạo xương CTRL — bấm “Tạo xương CTRL” (tạo theo nhóm: thân → tay/chân → cực → ngón tay).</div>
  </div></details>`;
  $('p-pose').appendChild(box);
  const out = h => { $('cbOut').innerHTML = h; };

  /* ---------- chạy theo bước có tiến trình % + ETA + hủy ---------- */
  function runSteps(title, steps, done) {
    const prog = $('cbProg'), bar = $('cbProgBar'), lab = $('cbProgLabel'), txt = $('cbProgText');
    let i = 0, cancelled = false; const t0 = performance.now();
    prog.style.display = 'block';
    $('cbProgCancel').onclick = () => { cancelled = true; };
    const step = () => {
      if (cancelled) { prog.style.display = 'none'; status(title + ': đã hủy ở bước ' + i + '/' + steps.length); if (done) done({ cancelled: true }); return; }
      if (i >= steps.length) { prog.style.display = 'none'; if (done) done({ cancelled: false }); return; }
      const st = steps[i];
      lab.textContent = title + ' — ' + st.label + ' (' + (i + 1) + '/' + steps.length + ')';
      try { st.run(); } catch (e) { log(title + ' lỗi bước ' + st.label + ':', e.message); }
      i++;
      const el = (performance.now() - t0) / 1000, avg = el / Math.max(i, 1), eta = avg * (steps.length - i);
      const pct = Math.round(i / steps.length * 100);
      bar.style.width = pct + '%';
      txt.textContent = pct + '% · đã chạy ' + el.toFixed(1) + ' s · còn ~' + eta.toFixed(1) + ' s';
      setTimeout(step, 0);
    };
    step();
  }

  /* ---------- làm mới panel ---------- */
  function refreshAll() {
    const sc = TS();
    if (!sc) { $('cbList').innerHTML = ''; return; }
    const s = K.st(sc);
    $('cbShow').checked = s.visible;
    $('cbLayDeform').checked = s.layers.deform !== false;
    $('cbLayCtrl').checked = s.layers.ctrl !== false;
    $('cbLayPole').checked = s.layers.pole !== false;
    $('cbLock').checked = !!s.locked;
    $('cbHide').checked = !!s.hideDeform;
    $('cbColL').value = K.hex(s.colors.L); $('cbColR').value = K.hex(s.colors.R); $('cbColC').value = K.hex(s.colors.C);
    for (const r of ['master', 'hips', 'spine', 'chest', 'neck', 'head', 'shoulder', 'hand', 'foot', 'toe', 'pole', 'finger']) {
      const el = $('cbShape_' + r); if (!el) continue;
      const cur = s.shapes[r] || (s.nodes.find(n => n.role === r || n.role.indexOf(r + '_') === 0 || (r === 'pole' && n.kind === 'pole') || (r === 'finger' && n.kind === 'finger')) || {}).shape;
      if (cur) el.value = cur;
    }
    renderList();
  }
  function renderList() {
    const sc = TS();
    if (!sc) { $('cbList').innerHTML = ''; return; }
    const cs = K.list(sc);
    const vis = K.visibleCtrls(sc).length;
    $('cbList').innerHTML = '<tr><th></th><th>CTRL</th><th>Loại</th><th>Hình</th><th>Lớp</th></tr>' + cs.map(c =>
      `<tr data-cbid="${c.id}" style="${CB.selId === c.id ? 'background:#2a3140' : ''}"><td><span style="color:${K.hex(c.color)}">■</span></td><td>${A.esc(c.label)}</td><td>${K.KIND_VI[c.kind] || c.kind}</td><td>${K.shapeLabel(c.shape)}</td><td>${K.LAYER_VI[c.layer] || c.layer}</td></tr>`).join('')
      || '<tr><td colspan="5">Chưa có xương CTRL.</td></tr>';
    if (cs.length) $('cbOut').innerHTML = cs.length + ' xương CTRL · đang hiện ' + vis + ' · ' + K.describe(sc).fingerCount + ' ngón tay có xương · thiếu: ' + (K.describe(sc).missingRoles.join('; ') || 'không');
  }
  $('cbList').addEventListener('click', e => {
    const tr = e.target.closest('[data-cbid]'); if (!tr) return;
    const sc = TS(); CB.selId = +tr.dataset.cbid;
    const c = K.getCtrl(sc, CB.selId);
    if (c) { K.select(sc, c.id); if (A.select) A.select(c.joint); status('Chọn CTRL: ' + c.label + ' → xương ' + sc.nodes[c.joint].name); }
    renderList();
  });

  /* ---------- bật/tắt · layer · khóa/ẩn ---------- */
  $('cbShow').onchange = () => { const sc = needSc(); if (!sc) return; K.setVisible(sc, $('cbShow').checked); status($('cbShow').checked ? 'Đã hiện xương CTRL' : 'Đã ẩn xương CTRL (pose gốc không đổi)'); };
  $('cbLayDeform').onchange = () => { const sc = needSc(); if (!sc) return; K.setLayer(sc, 'deform', $('cbLayDeform').checked); renderList(); };
  $('cbLayCtrl').onchange = () => { const sc = needSc(); if (!sc) return; K.setLayer(sc, 'ctrl', $('cbLayCtrl').checked); renderList(); };
  $('cbLayPole').onchange = () => { const sc = needSc(); if (!sc) return; K.setLayer(sc, 'pole', $('cbLayPole').checked); renderList(); };
  $('cbLock').onchange = () => { const sc = needSc(); if (!sc) return; K.setDeformLocked(sc, $('cbLock').checked); status($('cbLock').checked ? 'Đã khóa xương deform (không chọn được bằng chuột khi CTRL đang bật)' : 'Đã mở khóa xương deform'); };
  $('cbHide').onchange = () => { const sc = needSc(); if (!sc) return; K.setDeformHidden(sc, $('cbHide').checked); status($('cbHide').checked ? 'Đã ẩn xương deform (cần đội tích hợp để ẩn trong mọi chế độ — xem ghi chú)' : 'Đã hiện lại xương deform'); };

  /* ---------- màu theo bên ---------- */
  const colChange = side => { const sc = needSc(); if (!sc) return; const r = K.setColor(sc, side, $('cbCol' + side).value); if (r.ok) renderList(); };
  $('cbColL').onchange = () => colChange('L');
  $('cbColR').onchange = () => colChange('R');
  $('cbColC').onchange = () => colChange('C');
  $('cbColReset').onclick = () => { const sc = needSc(); if (!sc) return; K.resetColors(sc); refreshAll(); status('Màu CTRL về mặc định (trái xanh / phải đỏ / giữa vàng)'); };

  /* ---------- hình theo vai trò ---------- */
  for (const r of ['master', 'hips', 'spine', 'chest', 'neck', 'head', 'shoulder', 'hand', 'foot', 'toe', 'pole', 'finger']) {
    $('cbShape_' + r).onchange = () => { const sc = needSc(); if (!sc) return;
      const res = K.setShapeForRole(sc, r, $('cbShape_' + r).value);
      if (res.ok) { renderList(); status('Hình ' + r + ': ' + K.shapeLabel(res.shape) + ' (' + res.changed + ' CTRL đổi theo)'); }
      else status('Hình không có: ' + $('cbShape_' + r).value); };
  }

  /* ---------- tạo / xoá (theo nhóm, có tiến trình + hủy) ---------- */
  $('cbBuild').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const rebuild = K.list(sc).length > 0;
    if (rebuild) K.clear(sc);
    const groups = [['core', 'Thân (master/hông/lưng/ngực/cổ/đầu)'], ['limbs', 'Tay/chân (vai/bàn tay/bàn chân/ngón chân)'], ['poles', 'Cực khuỷu/gối'], ['fingers', 'Ngón tay']];
    let created = 0; const missing = [];
    const steps = groups.map(([g, lb]) => ({ label: lb, run: () => {
      const r = K.buildGroups(sc, [g], {});
      created += r.created || 0;
      if (r.missing) missing.push.apply(missing, r.missing);
    } }));
    runSteps('Tạo xương CTRL', steps, res => {
      if (res.cancelled) { refreshAll(); return; }
      K.setVisible(sc, true);
      $('cbShow').checked = true;
      refreshAll();
      out('<b>Đã tạo ' + created + ' xương CTRL</b> (tổng ' + K.list(sc).length + ')' + (missing.length ? '<br>Thiếu (không tạo, rig không có xương đó): ' + A.esc(missing.join('; ')) : '<br>Không thiếu vai trò nào.'));
      status('Đã tạo ' + created + ' xương CTRL' + (missing.length ? ' · thiếu ' + missing.length : ''));
      log('CTRLBONES build: +' + created + ' CTRL, thiếu ' + missing.length);
    });
  };
  $('cbClear').onclick = () => { const sc = needSc(); if (!sc) return; const r = K.clear(sc); CB.selId = null; refreshAll(); out('Đã xoá ' + r.cleared + ' xương CTRL.'); status('Đã xoá xương CTRL'); };

  /* ---------- chế độ kéo CTRL ---------- */
  $('cbDragMode').onclick = () => {
    const sc = needSc(); if (!sc) return;
    if (!K.list(sc).length) return status('Chưa có xương CTRL — bấm “Tạo xương CTRL” trước');
    if (!K.st(sc).visible) { K.setVisible(sc, true); $('cbShow').checked = true; }
    if (A.TOOLS && A.TOOLS.ctrl) VIEW.setTool(A.TOOLS.ctrl);
    $('cbHint').textContent = 'Chế độ kéo CTRL: chạm hình CTRL để chọn, kéo để dời xương tương ứng. Bấm “👁 Về chế độ xem” để thoát.';
    status('Chế độ kéo CTRL: chạm hình CTRL trong viewport');
  };
  $('cbViewMode').onclick = () => { if (A.setMode) A.setMode('view'); else if (A.TOOLS) VIEW.setTool(A.TOOLS.view); $('cbHint').textContent = 'Đã về chế độ xem.'; };

  /* ---------- tự kiểm · xuất / nhập ---------- */
  $('cbSelf').onclick = () => {
    const sc = needSc(); if (!sc) return;
    runSteps('Tự kiểm CTRLBONES', [{ label: 'chạy selfCheck', run: () => { CB._self = K.selfCheck(sc); } }], () => {
      const r = CB._self; if (!r) return;
      out('<b>Tự kiểm CTRLBONES: ' + r.pass + '/' + r.total + ' PASS</b><br>' + r.checks.map(c => `<span class="${c.ok ? 'ok' : 'bad'}">${c.ok ? 'PASS' : 'FAIL'}</span> ${A.esc(c.name)} <i>${A.esc(c.detail)}</i>`).join('<br>'));
      status('Tự kiểm xương CTRL: ' + r.pass + '/' + r.total + ' PASS');
      log('CTRLBONES selfCheck', r.pass + '/' + r.total);
    });
  };
  $('cbExport').onclick = () => { const sc = needSc(); if (!sc) return; A.dl(new TextEncoder().encode(JSON.stringify(K.exportJSON(sc), null, 1)), (sc.name || 'rig') + '_ctrlbones.json', 'application/json'); };
  $('cbImport').onchange = async e => {
    const f = e.target.files[0], sc = TS(); if (!f || !sc) return;
    try { const r = K.importJSON(sc, JSON.parse(await f.text()));
      if (r.ok) { refreshAll(); out('Đã nhập xương CTRL: ' + r.imported + ' CTRL' + (r.missing.length ? ' · thiếu: ' + A.esc(r.missing.join('; ')) : '')); status('Đã nhập xương CTRL'); }
      else status('File không phải ctrlbones'); }
    catch (err) { log('Nhập ctrlbones lỗi:', err.message); }
  };

  /* ---------- vẽ CTRL lên viewport: hook overlay + nhãn 2D ---------- */
  const vp = document.querySelector('.vp'); const labs = {};
  S.hooks.push(f => {
    const sc = TS(), it = TI();
    if (!sc || !it || !it.W || it.sc !== sc) { for (const k in labs) labs[k].style.display = 'none'; return; }
    if (f !== CB.lastFrame) CB.lastFrame = f;
    try { K.update(sc, it.W, it.offset || [0, 0, 0]); } catch (e) { /* update lỗi thì vẫn vẽ vị trí cũ */ }
    if (!K.st(sc).visible) { for (const k in labs) labs[k].style.display = 'none'; return; }
    const ov = K.overlay(sc, it.W, it.offset || [0, 0, 0]);
    for (const l of ov.lines) VIEW.overlay.lines.push(l);
    for (const h of ov.handles) VIEW.overlay.handles.push(h);
    const seen = new Set();
    for (const lb of ov.labels) {
      seen.add(lb.id); let d = labs[lb.id];
      if (!d) { d = document.createElement('div'); d.className = 'ptlab'; d.style.fontSize = '11px'; if (vp) vp.appendChild(d); labs[lb.id] = d; }
      d.textContent = lb.name; const q = VIEW.project(lb.pos);
      d.style.display = q.vis ? '' : 'none'; d.style.left = q.x + 'px'; d.style.top = (q.y - 14) + 'px';
    }
    for (const k in labs) if (!seen.has(+k)) labs[k].style.display = 'none';
  });
  S.onTarget.push(() => { try { CB.selId = null; CB._self = null; refreshAll(); } catch (e) { A.log('Xương CTRL lỗi: ' + e.message); } });
  if (TS()) refreshAll();
})();
