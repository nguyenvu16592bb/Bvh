"use strict";
/* 102_ui_viewport.js — giao diện tab "Viewport Pro" (§3, Đội 6)
   Tạo tab + pane bằng JS, không sửa shell (mẫu 31_ui_viewport2.js).
   Mọi điều khiển gọi VIEWPORTPRO (101_viewport.js); không đụng hành vi mặc
   định của viewport cũ. Nút min-height 40px để bấm được bằng chạm; các hàng
   flex-wrap nên mobile 390px không tràn ngang (kiểm bằng CSS, không có
   width cố định > 100%).
   Đa viewport: nút 2/4 ô gọi VIEWPORTPRO.setLayout → ô phụ là ảnh đồng bộ
   của VIEWPORT2; panel ghi rõ đa viewport GL thật "chưa có". */
(() => {
  const A = window.BVHAPP; if (!A || !A.VIEWPORTPRO) return;
  const S = A.S, V = A.VIEWPORTPRO, $ = id => document.getElementById(id);
  const TS = () => S.target;
  if ($('p-vppro')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const css = document.createElement('style'); css.textContent = `
#vpproSafe .vppro-frame{box-shadow:0 0 0 9999px rgba(0,0,0,.18)}
.vpprobtn{min-height:40px}
.vpproseg{display:flex;flex-wrap:wrap;gap:6px}
.vpproseg button.on{outline:2px solid var(--acc);outline-offset:-2px}
#p-vppro .row{flex-wrap:wrap}
#p-vppro select,#p-vppro input[type=text]{min-width:0}`;
  document.head.appendChild(css);

  const btn = document.createElement('button');
  btn.dataset.t = 'vppro'; btn.textContent = 'Viewport Pro';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-vppro';
  pane.innerHTML = `
  <h3>Viewport Pro — §3 Cascadeur AI Pro Studio</h3>
  <div class="note">Xây trên viewport đã có (08_render.js + Viewport 2). Gizmo kéo trực tiếp trên viewport: chọn 1 xương (chạm khớp ở chế độ Xem, hoặc chọn trong danh sách xương) rồi kéo tay nắm. Gizmo chỉ sửa keyframe của clip đang mở — chưa có clip thì bấm "Tạo clip nghỉ 60f" (Idle = đứng thở).</div>

  <h3>1 · Camera</h3>
  <div class="row"><label>Chiếu</label>
    <button class="btn sec vpprobtn" id="vppProjP">Perspective</button><button class="btn sec vpprobtn" id="vppProjO">Orthographic</button>
    <label>Bố cục</label><button class="btn sec vpprobtn" id="vppLay1">1 ô</button><button class="btn sec vpprobtn" id="vppLay2">2 ô</button><button class="btn sec vpprobtn" id="vppLay4">4 ô</button></div>
  <div class="note mono" id="vppLayOut">1 ô — đa viewport GL thật chưa có: 2/4 ô dùng ảnh thu nhỏ đồng bộ của Viewport 2 (xem tab Viewport 2).</div>
  <div class="row"><label>Góc nhanh</label>
    <button class="tbtn vpprobtn" data-vp="front">Trước (1)</button><button class="tbtn vpprobtn" data-vp="back">Sau (2)</button><button class="tbtn vpprobtn" data-vp="left">Trái (3)</button><button class="tbtn vpprobtn" data-vp="right">Phải (4)</button><button class="tbtn vpprobtn" data-vp="top">Trên (5)</button><button class="tbtn vpprobtn" data-vp="bottom">Dưới (6)</button><button class="tbtn vpprobtn" data-vp="persp">3D (7)</button></div>
  <div class="row"><button class="btn vpprobtn" id="vppFocus">◎ Focus xương chọn (F)</button><button class="btn sec vpprobtn" id="vppFocusAll">Toàn cảnh (Shift+F)</button>
    <button class="btn sec vpprobtn" id="vppZoomIn">Zoom +</button><button class="btn sec vpprobtn" id="vppZoomOut">Zoom −</button>
    <label><input type="checkbox" id="vppKeys"> Phím tắt (W/E/R, F, 1–7, O, G)</label></div>

  <h3>2 · Transform Gizmo</h3>
  <div class="row"><label>Chế độ</label><div class="vpproseg" id="vppGizMode">
    <button class="tbtn vpprobtn on" data-m="move">⇱ Move (W)</button><button class="tbtn vpprobtn" data-m="rotate">↻ Rotate (E)</button><button class="tbtn vpprobtn" data-m="scale">⤢ Scale (R)</button></div>
    <label>Không gian</label><div class="vpproseg" id="vppGizSpace">
    <button class="tbtn vpprobtn on" data-s="global">Global</button><button class="tbtn vpprobtn" data-s="local">Local</button></div></div>
  <div class="row"><label><input type="checkbox" id="vppGizOn" checked> Hiện gizmo</label>
    <button class="btn sec vpprobtn" id="vppRestClip">Tạo clip nghỉ 60f (Idle — đứng thở)</button></div>
  <div class="note mono" id="vppGizOut">Chưa chọn xương.</div>

  <h3>3 · Snap</h3>
  <div class="row"><label><input type="checkbox" id="vppSnapG" checked> Snap to Grid</label>
    <label>Bước</label><select id="vppSnapStep"><option value="0.01">1 cm</option><option value="0.05">5 cm</option><option value="0.1" selected>10 cm</option><option value="0.25">25 cm</option><option value="0.5">50 cm</option><option value="1">1 m</option></select>
    <label><input type="checkbox" id="vppSnapS"> Snap to Surface (mesh)</label>
    <label>Trong</label><select id="vppSnapDist"><option value="10">10 mm</option><option value="50" selected>50 mm</option><option value="100">100 mm</option></select></div>
  <div class="note mono" id="vppSnapOut">Snap lưới 10 cm · snap mặt tắt.</div>

  <h3>4 · Hiển thị</h3>
  <div class="row"><label><input type="checkbox" id="vppGrid" checked> Grid Floor</label>
    <label><input type="checkbox" id="vppGround" checked> Ground Plane (khung 5×5 m)</label>
    <label><input type="checkbox" id="vppAxis"> World Axis</label>
    <label><input type="checkbox" id="vppSkel" checked> Skeleton Overlay</label></div>
  <div class="row"><label><input type="checkbox" id="vppNames"> Bone Names</label>
    <label><input type="checkbox" id="vppJoints" checked> Joint Visualization (chấm khớp)</label>
    <label>Kiểu mesh</label><select id="vppShade"><option value="texture">Material Preview (texture)</option><option value="solid">Solid (màu trơn)</option><option value="wire">Wireframe</option><option value="flat">Phẳng</option></select></div>
  <div class="row"><label><input type="checkbox" id="vppXray"> X-Ray (xuyên mesh)</label>
    <label>Mờ mesh</label><input type="range" id="vppXrayA" min="0.05" max="0.9" step="0.05" value="0.35" style="flex:1"><span class="mono" id="vppXrayAV">0.35</span></div>

  <h3>5 · Quỹ đạo · Bóng ma · Onion Skinning</h3>
  <div class="row"><label><input type="checkbox" id="vppTraj"> Motion Trajectory</label>
    <label>Khớp</label><select id="vppTrajJ" style="flex:1"><option value="">(xương đang chọn)</option></select>
    <label>Dài</label><input type="range" id="vppTrajLen" min="4" max="120" step="4" value="24" style="max-width:110px"><span class="mono" id="vppTrajLenV">24f</span>
    <label><input type="checkbox" id="vppTrajLab"> Số frame</label></div>
  <div class="note mono" id="vppTrajOut">Quỹ đạo tô màu theo vận tốc (xanh chậm → đỏ nhanh).</div>
  <div class="row"><label><input type="checkbox" id="vppGhost"> Ghost Frames (quá khứ)</label>
    <label>Số khung</label><input type="range" id="vppGhostN" min="1" max="6" step="1" value="2" style="max-width:90px"><span class="mono" id="vppGhostNV">2</span>
    <label>Cách</label><input type="range" id="vppGhostS" min="1" max="30" step="1" value="5" style="max-width:90px"><span class="mono" id="vppGhostSV">5f</span>
    <label>Mờ</label><input type="range" id="vppGhostA" min="0.1" max="0.8" step="0.05" value="0.3" style="max-width:90px"><span class="mono" id="vppGhostAV">0.30</span></div>
  <div class="row"><label><input type="checkbox" id="vppOnion"> Onion Skinning (2 phía)</label>
    <label>Số khung mỗi bên</label><input type="range" id="vppOnionN" min="1" max="6" step="1" value="2" style="max-width:90px"><span class="mono" id="vppOnionNV">2</span>
    <label>Cách</label><input type="range" id="vppOnionS" min="1" max="30" step="1" value="5" style="max-width:90px"><span class="mono" id="vppOnionSV">5f</span></div>
  <div class="note">Ghost = khung xương cam ở frame quá khứ; Onion = đỏ quá khứ + xanh lá tương lai. Cả hai chỉ vẽ khung xương — bóng ma mesh mờ chưa có (cần thêm lượt vẽ trong 08_render.js).</div>

  <h3>6 · Safe Frame &amp; Screenshot</h3>
  <div class="row"><label><input type="checkbox" id="vppSafe"> Camera Safe Frame</label>
    <label>Tỉ lệ</label><select id="vppSafeP"><option value="16:9">16:9</option><option value="4:3">4:3</option><option value="1:1">1:1</option><option value="9:16">9:16</option><option value="21:9">21:9</option></select>
    <button class="btn vpprobtn" id="vppShot">📷 Chụp viewport (PNG)</button>
    <label>Tỉ lệ điểm ảnh</label><select id="vppShotS"><option value="1">1×</option><option value="2">2×</option><option value="3">3×</option></select></div>
  <div class="note mono" id="vppShotOut">Chưa chụp.</div>

  <h3>7 · Scene Hierarchy (Phase 01 — panel trái)</h3>
  <div class="row"><input type="text" id="vppTreeQ" placeholder="Lọc xương…" style="flex:1"><button class="btn sec vpprobtn" id="vppTreeRef">↻ Làm mới cây</button></div>
  <div class="mono" id="vppScene" style="max-height:260px;overflow:auto;white-space:pre-wrap;border:1px solid var(--line);border-radius:6px;padding:6px">Chưa có rig.</div>
  <div class="note">Bấm 1 dòng xương = chọn xương đó + focus. Ẩn/hiện item bằng nút 👁. Cây sửa xương (đổi tên/cân lại) ở tab Skeleton 2 — không làm lại ở đây.</div>

  <h3>8 · Inspector (Phase 01 — panel phải)</h3>
  <div class="row"><button class="btn sec vpprobtn" id="vppInspRef">↻ Xem xương đang chọn</button><button class="btn sec vpprobtn" id="vppInspFocus">◎ Focus xương này</button></div>
  <div class="note mono" id="vppInspOut">Chưa chọn xương.</div>

  <h3>9 · Import nhân vật &amp; Project (Phase 01)</h3>
  <div class="row"><button class="btn vpprobtn" id="vppAnalyze">🔍 Phân tích nhân vật đang mở</button>
    <button class="btn sec vpprobtn" id="vppStateCopy">⧉ Copy viewport state (JSON)</button></div>
  <div class="note mono" id="vppAnalyzeOut" style="white-space:pre-wrap">Chưa phân tích.</div>
  <div class="note">Renderer: WebGL2 tự viết (08_render.js) — <b>chưa có three.js</b> trong repo này (xem rendererInfo). Project Save/Load do Đội 10 làm — viewport chỉ cung cấp get/applyViewportState (JSON) qua nút Copy ở trên.</div>

  <h3>Kiểm thử nhanh (cho đội test)</h3>
  <div class="row"><button class="btn vpprobtn" id="vppSelf">Chạy tự kiểm VIEWPORTPRO</button></div>
  <div class="note mono" id="vppSelfOut"></div>
  <div class="note">Giới hạn còn lại: (1) Đa viewport GL thật chưa có — 2/4 ô là ảnh thu nhỏ đồng bộ (VIEWPORT2), cần sửa 08_render.js mới vẽ được nhiều ô GL cùng lúc. (2) Ground plane đặc chưa có — chỉ có khung + lưới. (3) Ghost/Onion chỉ vẽ khung xương, chưa có bóng ma mesh. (4) Gizmo cần clip đang mở; chưa có clip thì tạo clip nghỉ 60f. (5) Snap to Surface cần RIGVIEW (32_rigview.js) và mesh đích.</div>`;
  tabs.parentNode.appendChild(pane);

  const seg = (id, attr, fn) => { const box = $(id); if (!box) return;
    box.querySelectorAll('button').forEach(b => b.onclick = () => { box.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset[attr]); }); };
  const needTarget = () => { if (!TS()) { A.log('Viewport Pro: chưa có rig đích'); return false; } return true; };

  /* ---- 1. camera ---- */
  $('vppProjP').onclick = () => { V.setProjection('persp'); A.status('Viewport Pro: Perspective'); };
  $('vppProjO').onclick = () => { V.setProjection('ortho'); A.status('Viewport Pro: Orthographic'); };
  const lay = n => { const r = V.setLayout(n); $('vppLayOut').textContent = r.ok ? (n + ' ô — ' + r.note) : ('Lỗi: ' + (r.reason || '')); };
  $('vppLay1').onclick = () => lay(1);
  $('vppLay2').onclick = () => lay(2);
  $('vppLay4').onclick = () => lay(4);
  pane.querySelectorAll('[data-vp]').forEach(b => b.onclick = () => { const r = V.setViewPreset(b.dataset.vp); if (!r.ok) A.log('Viewport Pro: ' + r.reason); });
  $('vppFocus').onclick = () => { const r = V.focusSelected(); $('vppGizOut').textContent = r.ok ? 'Focus: ' + r.name : 'Focus lỗi: ' + r.reason; if (!r.ok) A.log('Viewport Pro: ' + r.reason); };
  $('vppFocusAll').onclick = () => V.focusAll();
  $('vppZoomIn').onclick = () => V.zoom(0.8);
  $('vppZoomOut').onclick = () => V.zoom(1.25);
  $('vppKeys').onchange = e => { V.installShortcuts(e.target.checked); A.status('Viewport Pro: phím tắt ' + (e.target.checked ? 'bật' : 'tắt')); };

  /* ---- 2. gizmo ---- */
  seg('vppGizMode', 'm', m => { V.setGizmoMode(m); syncGizmo(); });
  seg('vppGizSpace', 's', s => { V.setGizmoSpace(s); syncGizmo(); });
  $('vppGizOn').onchange = e => V.setGizmoEnabled(e.target.checked);
  $('vppRestClip').onclick = () => { const r = V.createRestClip();
    if (r.ok) { A.log('Viewport Pro: ' + r.note); A.status('Đã tạo ' + r.name + ' (' + r.n + 'f)'); }
    else { A.log('Viewport Pro: ' + r.reason); A.status(r.reason); } };
  function syncGizmo() { const g = V.gizmoAxesNow();
    $('vppGizOut').textContent = g ? ('Gizmo ' + V.state().gizmo.mode + ' · ' + V.state().gizmo.space + ' · xương: ' + g.sc.nodes[g.j].name + ' · trục dài ' + g.len.toFixed(2) + ' m') : 'Chưa chọn xương — chạm 1 khớp ở chế độ Xem, hoặc chọn trong danh sách xương.'; }
  S.onTarget.push(() => { try { syncGizmo(); refreshTrajJoints(); } catch (e) {} });

  /* ---- 3. snap ---- */
  const syncSnap = () => { const s = V.state().snap;
    $('vppSnapOut').textContent = 'Snap lưới ' + (s.grid ? 'bật · bước ' + (s.step * 100).toFixed(0) + ' cm' : 'tắt') + ' · snap mặt ' + (s.surface ? 'bật · trong ' + (s.maxDist * 1000).toFixed(0) + ' mm' : 'tắt'); };
  $('vppSnapG').onchange = e => { V.setSnapGrid(e.target.checked, +$('vppSnapStep').value); syncSnap(); };
  $('vppSnapStep').onchange = e => { V.setSnapGrid($('vppSnapG').checked, +e.target.value); syncSnap(); };
  $('vppSnapS').onchange = e => { const r = V.setSnapSurface(e.target.checked, +$('vppSnapDist').value); if (r.warn) A.log('Viewport Pro: ' + r.warn); syncSnap(); };
  $('vppSnapDist').onchange = e => { V.setSnapSurface($('vppSnapS').checked, +e.target.value); syncSnap(); };

  /* ---- 4. hiển thị ---- */
  $('vppGrid').onchange = e => V.setGrid(e.target.checked);
  $('vppGround').onchange = e => { const r = V.setGroundPlane(e.target.checked); if (r.note && e.target.checked) A.log('Viewport Pro: ' + r.note); };
  $('vppAxis').onchange = e => V.setWorldAxis(e.target.checked);
  $('vppSkel').onchange = e => V.setSkeleton(e.target.checked);
  $('vppNames').onchange = e => V.setBoneNames(e.target.checked);
  $('vppJoints').onchange = e => V.setJointViz(e.target.checked);
  $('vppShade').onchange = e => { const r = V.setShading(e.target.value); if (!r.ok) A.log('Viewport Pro: ' + r.reason); };
  $('vppXray').onchange = e => V.setXray(e.target.checked, +$('vppXrayA').value);
  $('vppXrayA').oninput = e => { $('vppXrayAV').textContent = (+e.target.value).toFixed(2); if ($('vppXray').checked) V.setXray(true, +e.target.value); };

  /* ---- 5. quỹ đạo / bóng ma / onion ---- */
  function refreshTrajJoints() { const sc = TS(); const sel = $('vppTrajJ'); if (!sc) { sel.innerHTML = '<option value="">(xương đang chọn)</option>'; return; }
    const cur = sel.value; sel.innerHTML = '<option value="">(xương đang chọn)</option>' + sc.joints.map(j => `<option value="${j}">${A.esc(sc.nodes[j].name)}</option>`).join('');
    if (cur !== '' && [...sel.options].some(o => o.value === cur)) sel.value = cur; }
  const syncTraj = () => { const t = V.trajectoryNow();
    $('vppTrajOut').textContent = t.ok ? ('Quỹ đạo ' + t.name + ': ' + t.frames + ' frame (#' + t.from + '–#' + t.to + ') · bước dài nhất ' + t.maxStepMm.toFixed(1) + ' mm') : ('Quỹ đạo: ' + t.reason); };
  $('vppTraj').onchange = e => { V.setTrajectory(e.target.checked, $('vppTrajJ').value === '' ? null : +$('vppTrajJ').value, +$('vppTrajLen').value, $('vppTrajLab').checked); syncTraj(); };
  $('vppTrajJ').onchange = e => { V.setTrajectory($('vppTraj').checked, e.target.value === '' ? null : +e.target.value, +$('vppTrajLen').value, $('vppTrajLab').checked); syncTraj(); };
  $('vppTrajLen').oninput = e => { $('vppTrajLenV').textContent = e.target.value + 'f'; V.setTrajectory($('vppTraj').checked, $('vppTrajJ').value === '' ? null : +$('vppTrajJ').value, +e.target.value, $('vppTrajLab').checked); };
  $('vppTrajLab').onchange = e => V.setTrajectory($('vppTraj').checked, $('vppTrajJ').value === '' ? null : +$('vppTrajJ').value, +$('vppTrajLen').value, e.target.checked);
  const ghostSync = () => V.setGhost($('vppGhost').checked, +$('vppGhostN').value, +$('vppGhostS').value, +$('vppGhostA').value, 'past');
  $('vppGhost').onchange = ghostSync;
  $('vppGhostN').oninput = e => { $('vppGhostNV').textContent = e.target.value; ghostSync(); };
  $('vppGhostS').oninput = e => { $('vppGhostSV').textContent = e.target.value + 'f'; ghostSync(); };
  $('vppGhostA').oninput = e => { $('vppGhostAV').textContent = (+e.target.value).toFixed(2); ghostSync(); };
  const onionSync = () => V.setOnion($('vppOnion').checked, +$('vppOnionN').value, +$('vppOnionS').value, 0.35);
  $('vppOnion').onchange = onionSync;
  $('vppOnionN').oninput = e => { $('vppOnionNV').textContent = e.target.value; onionSync(); };
  $('vppOnionS').oninput = e => { $('vppOnionSV').textContent = e.target.value + 'f'; onionSync(); };

  /* ---- 6. safe frame & screenshot ---- */
  $('vppSafe').onchange = e => { const r = V.setSafeFrame(e.target.checked, $('vppSafeP').value); if (r.note) A.log('Viewport Pro: ' + r.note); };
  $('vppSafeP').onchange = e => V.setSafeFrame($('vppSafe').checked, e.target.value);
  $('vppShot').onclick = () => { if (!needTarget()) return;
    const r = V.screenshot({ download: true, scale: +$('vppShotS').value });
    $('vppShotOut').textContent = r.ok ? ('Đã chụp ' + r.name + ' (' + (r.bytes || 0) + ' ký tự dataURL' + (r.downloaded ? ', đã tải xuống' : '') + ')') : ('Chụp lỗi: ' + r.reason);
    if (!r.ok) A.log('Viewport Pro: ' + r.reason); };

  /* ---- 7. scene hierarchy ---- */
  function renderSceneTree() { const tree = V.buildSceneTree(); const q = ($('vppTreeQ').value || '').toLowerCase();
    if (!tree.length) { $('vppScene').innerHTML = 'Chưa có rig.'; return; }
    const lines = [];
    const walk = (nodes, depth) => { for (const n of nodes) { if (q && n.name.toLowerCase().indexOf(q) === -1 && !n.children.some(c => c.name.toLowerCase().indexOf(q) !== -1)) continue;
        lines.push(`<div data-j="${n.j}" style="padding-left:${depth * 14}px;cursor:pointer">${'· '.repeat(0)}${A.esc(n.name)}${n.role ? ' <span style="color:#8a97a8">(' + A.esc(n.role) + ')</span>' : ''}</div>`);
        walk(n.children, depth + 1); } };
    for (const it of tree) { lines.push(`<div><b>${A.esc(it.label)}</b> · ${it.jointCount} xương · ${it.meshes.length} mesh ${it.active ? '· <span style="color:#8affc1">đang chọn</span>' : ''} <button class="tbtn" data-vis="${it.index}">${it.visible ? '👁' : '🚫'}</button></div>`);
      for (const m of it.meshes) lines.push(`<div style="padding-left:14px;color:#9fb3c8">mesh #${m.index}: ${m.verts} đỉnh · ${m.tris} tam giác${m.textured ? ' · có texture' : ''}</div>`);
      walk(it.joints, 1); }
    $('vppScene').innerHTML = lines.join('') || 'Không tìm thấy xương nào.';
    $('vppScene').querySelectorAll('[data-j]').forEach(d => d.onclick = () => { const r = V.selectJoint(+d.dataset.j, { focus: false }); if (r.ok) { syncInsp(); syncGizmo(); } }); }
  $('vppScene').addEventListener('click', e => { const b = e.target.closest('[data-vis]'); if (!b) return;
    const r = V.toggleItemVisible(+b.dataset.vis); if (r.ok) renderSceneTree(); });
  $('vppTreeQ').addEventListener('input', renderSceneTree);
  $('vppTreeRef').onclick = renderSceneTree;
  S.onTarget.push(() => { try { renderSceneTree(); syncInsp(); } catch (e) {} });

  /* ---- 8. inspector ---- */
  function syncInsp() { const r = V.inspectJoint();
    $('vppInspOut').textContent = r.ok ? (`${r.name} · vai trò ${r.role || '—'}${r.side ? ' (' + r.side + ')' : ''} · sâu ${r.depth}\nCha: ${r.parent || '—'} · Con: ${r.children.length ? r.children.join(', ') : '—'}\nVị trí thế giới: [${r.worldPos.join(', ')}] m (${r.worldPosMm.join(', ')} mm)\nEuler cục bộ: [${r.localEulerDeg.join('°, ')}°] · Dài xương: ${r.boneLenMm == null ? '— (gốc)' : r.boneLenMm + ' mm'}` + (r.limits ? `\nGiới hạn: X ${r.limits.deg[0]}°→${r.limits.deg[1]}° · Y ${r.limits.deg[2]}°→${r.limits.deg[3]}° · Z ${r.limits.deg[4]}°→${r.limits.deg[5]}° (${r.limits.source})` : '')) : ('Inspector: ' + r.reason); }
  $('vppInspRef').onclick = syncInsp;
  $('vppInspFocus').onclick = () => { const r = V.focusSelected(); if (!r.ok) A.log('Viewport Pro: ' + r.reason); };

  /* ---- 9. import analysis + project state ---- */
  $('vppAnalyze').onclick = () => { const rep = V.analyzeCharacter();
    $('vppAnalyzeOut').textContent = rep.ok ? V.importReportText(rep) : ('Phân tích lỗi: ' + rep.reason);
    if (rep.ok) A.log('Viewport Pro: phân tích ' + rep.name + ' — verdict ' + rep.verdict + ' · ' + rep.warnings.length + ' cảnh báo'); };
  $('vppStateCopy').onclick = async () => { const st = V.getViewportState();
    const txt = JSON.stringify(st, null, 2);
    try { await navigator.clipboard.writeText(txt); A.status('Viewport Pro: đã copy viewport state (Đội 10 dùng khi lưu project)'); }
    catch (e) { const w = window.open('', '_blank'); if (w) { w.document.write('<pre>' + A.esc(txt) + '</pre>'); w.document.close(); } else A.log('Viewport Pro: không copy được clipboard — state: ' + txt.slice(0, 200)); } };

  /* ---- tự kiểm ---- */
  $('vppSelf').onclick = () => { const r = V.selfCheck();
    $('vppSelfOut').innerHTML = `Tự kiểm VIEWPORTPRO: ${r.pass} PASS / ${r.rows.filter(x => x.status === 'FAIL').length} FAIL / ${r.rows.filter(x => x.status === 'INFO').length} INFO<br>` +
      r.rows.map(x => `<span class="st ${x.status}">${x.status}</span> ${A.esc(x.name)} — <span class="mono">${A.esc(x.value)}</span>${x.detail ? ` <span class="mono">${A.esc(x.detail)}</span>` : ''}`).join('<br>'); };

  /* kích hoạt gizmo tool + cập nhật trạng thái ban đầu */
  try { V.mount({}); } catch (e) { A.log('Viewport Pro mount lỗi: ' + e.message); }
  refreshTrajJoints(); syncGizmo(); syncSnap(); renderSceneTree(); syncInsp();
})();
