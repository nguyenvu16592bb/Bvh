"use strict";
/* 31_ui_viewport2.js — giao diện tab “Viewport 2” (Đội D, v7)
   Tạo tab + pane bằng JS, không sửa shell (mẫu 25_ui_bvhexport.js).
   Mọi điều khiển gọi VIEWPORT2 (30_viewport2.js); không đụng hành vi mặc định của viewport cũ.
   Nút chính min-height 40px để bấm được bằng chạm; các ô phụ đa viewport nằm trong .vp. */
(() => {
  const A = window.BVHAPP; if (!A || !A.VIEWPORT2) return;
  const S = A.S, V = A.VIEWPORT2, $ = id => document.getElementById(id);
  const TS = () => S.target, TI = () => S.targetItem;
  if ($('p-vp2')) return;
  const tabs = $('tabs'); if (!tabs) return;

  /* ---- CSS riêng (ô phụ + nhãn FPS + thư viện tư thế) ---- */
  const css = document.createElement('style'); css.textContent = `
#vp2strip{position:absolute;right:6px;bottom:6px;display:none;gap:6px;z-index:6}
.vp2thumb{width:108px;background:rgba(10,14,20,.85);border:1px solid var(--line);border-radius:6px;overflow:hidden;cursor:pointer}
.vp2thumb canvas{width:108px;height:81px;display:block}
.vp2thumb div{font-size:11px;text-align:center;padding:2px 0;color:#cfd6e2}
.vp2thumb:hover{border-color:var(--acc)}
#vp2fps{position:absolute;left:6px;top:6px;z-index:6;font:12px monospace;background:rgba(10,14,20,.8);color:#8affc1;padding:2px 6px;border-radius:4px;display:none}
.vp2poses{display:flex;flex-wrap:wrap;gap:8px}
.vp2pose{width:108px;text-align:center}
.vp2pose img{width:108px;height:81px;object-fit:cover;border:1px solid var(--line);border-radius:6px;cursor:pointer;display:block}
.vp2pose small{display:block;font-size:11px;margin-top:2px}
.vp2btn{min-height:40px}`;
  document.head.appendChild(css);

  const btn = document.createElement('button');
  btn.dataset.t = 'vp2'; btn.textContent = 'Viewport 2';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-vp2';
  pane.innerHTML = `
  <h3>Viewport 2 — mở rộng</h3>
  <div class="note">Mọi tính năng ở đây chỉ bật khi bạn mở — tắt là viewport trở về đúng như cũ. Đa viewport dùng ảnh thu nhỏ đồng bộ frame/clip (VIEW chỉ có 1 canvas GL — xem ghi chú cuối tab).</div>

  <h3>1 · Đa viewport &amp; camera</h3>
  <div class="row"><label>Bố cục</label>
    <button class="btn sec vp2btn" id="vp2Lay1">1 ô</button><button class="btn sec vp2btn" id="vp2Lay2">2 ô</button><button class="btn sec vp2btn" id="vp2Lay4">4 ô</button></div>
  <div class="row"><label>Ô phụ 1</label><select id="vp2Th0"><option value="right">Phải</option><option value="left">Trái</option><option value="front">Trước</option><option value="back">Sau</option><option value="top">Trên</option><option value="bottom">Dưới</option><option value="iso">Chéo ¾</option></select>
    <label>Ô phụ 2</label><select id="vp2Th1"><option value="top">Trên</option><option value="right">Phải</option><option value="left">Trái</option><option value="front">Trước</option><option value="back">Sau</option><option value="bottom">Dưới</option><option value="iso">Chéo ¾</option></select>
    <label>Ô phụ 3</label><select id="vp2Th2"><option value="back">Sau</option><option value="right">Phải</option><option value="left">Trái</option><option value="front">Trước</option><option value="top">Trên</option><option value="bottom">Dưới</option><option value="iso">Chéo ¾</option></select></div>
  <div class="row"><label>Góc nhanh</label>
    <button class="tbtn vp2btn" data-vp="front">Trước</button><button class="tbtn vp2btn" data-vp="back">Sau</button><button class="tbtn vp2btn" data-vp="left">Trái</button><button class="tbtn vp2btn" data-vp="right">Phải</button><button class="tbtn vp2btn" data-vp="top">Trên</button><button class="tbtn vp2btn" data-vp="bottom">Dưới</button><button class="tbtn vp2btn" data-vp="iso">Chéo ¾</button><button class="tbtn vp2btn" data-vp="ortho">Ortho</button></div>
  <div class="row"><button class="btn sec vp2btn" id="vp2TT">▶ Bàn xoay</button>
    <label>Tốc độ</label><input type="range" id="vp2TTSpd" min="5" max="120" step="5" value="30" style="flex:1"><span class="mono" id="vp2TTSpdV">30°/s</span></div>
  <div class="row"><input type="text" id="vp2CamName" placeholder="Tên góc camera…" style="flex:1">
    <button class="btn sec vp2btn" id="vp2CamSave">Lưu góc</button>
    <select id="vp2CamList" style="flex:1"></select>
    <button class="btn sec vp2btn" id="vp2CamLoad">Tải</button><button class="btn sec vp2btn" id="vp2CamDel">Xoá</button></div>

  <h3>2 · Hiển thị</h3>
  <div class="row"><label><input type="checkbox" id="vp2Xray"> X-quang (xuyên mesh thấy xương)</label>
    <label>Kiểu mesh</label><select id="vp2Mesh"><option value="texture">Texture</option><option value="solid">Màu trơn</option><option value="wire">Khung dây</option><option value="flat">Phẳng</option></select></div>
  <div class="row"><label>Heatmap weight</label><select id="vp2Heat" style="flex:1"><option value="">Tắt</option></select>
    <button class="btn sec vp2btn" id="vp2HeatSel">Xương đang chọn</button></div>
  <div class="row" id="vp2HeatLegend" style="display:none"><span class="mono">Weight 0 → 1:</span><span style="flex:1;height:10px;border-radius:3px;background:linear-gradient(90deg,#0d1238,#1a26cc,#00bfF2,#33e64d,#ffe61a,#ff261a)"></span><span class="mono">xanh → đỏ</span></div>
  <div class="row"><label>Lưới sàn</label><select id="vp2Grid"><option value="0">Mặc định (0,25 m)</option><option value="0.5">0,5 m</option><option value="1">1 m</option><option value="2">2 m</option></select>
    <label><input type="checkbox" id="vp2Ref"> Bóng người 1,7 m</label></div>

  <h3>3 · Motion trail &amp; đo</h3>
  <div class="row"><label><input type="checkbox" id="vp2Trail"> Đường đi (trail)</label>
    <label>Dài</label><input type="range" id="vp2TrailLen" min="4" max="120" step="4" value="24" style="flex:1"><span class="mono" id="vp2TrailLenV">24 frame</span>
    <label><input type="checkbox" id="vp2TrailLab" checked> Số frame</label></div>
  <div class="row"><button class="btn sec vp2btn" id="vp2TrailEdit">✋ Kéo trail để sửa khớp</button><span class="mono" id="vp2TrailEditInfo">Tắt mặc định — bật rồi kéo chấm trên đường đi, key mới ghi vào frame đó.</span></div>
  <div class="row"><select id="vp2M0" style="flex:1"></select><select id="vp2M1" style="flex:1"></select><select id="vp2M2" style="flex:1"></select></div>
  <div class="row"><button class="btn sec vp2btn" id="vp2Measure">Đo 2 khớp</button><button class="btn sec vp2btn" id="vp2Angle">Đo góc (3 khớp)</button><button class="btn sec vp2btn" id="vp2MeasureSel">Dùng xương đang chọn</button><button class="btn sec vp2btn" id="vp2MeasureClr">Xoá đo</button></div>
  <div class="note mono" id="vp2MeasureOut">Chưa đo.</div>

  <h3>4 · Hỗ trợ rig / animation</h3>
  <div class="row"><label><input type="checkbox" id="vp2Lim"> Giới hạn khớp (cung X/Y/Z)</label>
    <label><input type="checkbox" id="vp2Pole"> Tay nắm IK + đường cực</label></div>
  <div class="note mono" id="vp2LimOut">Chọn một xương để xem giới hạn của nó.</div>
  <div class="row"><label><input type="checkbox" id="vp2Com"> Trọng tâm + vùng chống đỡ</label>
    <label><input type="checkbox" id="vp2Foot"> Chân chạm đất</label></div>
  <div class="note mono" id="vp2ComOut">Chưa bật trọng tâm.</div>
  <div class="row"><label><input type="checkbox" id="vp2Onion"> Bóng ma mở rộng</label>
    <label>Số frame mỗi bên</label><input type="range" id="vp2OnionN" min="1" max="6" step="1" value="2" style="max-width:90px"><span class="mono" id="vp2OnionNV">2</span>
    <label>Mờ</label><input type="range" id="vp2OnionA" min="0.1" max="0.8" step="0.05" value="0.35" style="max-width:90px"><span class="mono" id="vp2OnionAV">0.35</span></div>

  <h3>5 · Thư viện tư thế</h3>
  <div class="row"><input type="text" id="vp2PoseName" placeholder="Tên tư thế…" style="flex:1"><button class="btn sec vp2btn" id="vp2PoseSave">Lưu tư thế + ảnh</button></div>
  <div class="vp2poses" id="vp2Poses"><div class="note">Chưa có tư thế nào.</div></div>

  <h3>6 · Chụp hàng loạt &amp; FPS</h3>
  <div class="row"><label>Góc</label>
    <label><input type="checkbox" class="vp2bv" value="front" checked> Trước</label><label><input type="checkbox" class="vp2bv" value="right" checked> Phải</label><label><input type="checkbox" class="vp2bv" value="top"> Trên</label><label><input type="checkbox" class="vp2bv" value="back"> Sau</label></div>
  <div class="row"><label>Frame (cách nhau bằng dấu phẩy, trống = frame hiện tại)</label><input type="text" id="vp2BFrames" placeholder="vd: 0,15,30" style="flex:1"></div>
  <div class="row"><label><input type="checkbox" id="vp2BSheet" checked> Ghép 1 ảnh có nhãn</label><label><input type="checkbox" id="vp2BDl"> Tải từng ảnh</label><label><input type="checkbox" id="vp2Fps"> Hiện FPS khi phát</label>
    <button class="btn vp2btn" id="vp2Batch">Chụp hàng loạt</button></div>
  <div class="note mono" id="vp2BatchOut"></div>

  <h3>Kiểm thử nhanh (cho đội test)</h3>
  <div class="row"><button class="btn vp2btn" id="vp2Self">Chạy tự kiểm VIEWPORT2</button></div>
  <div class="note mono" id="vp2SelfOut"></div>
  <div class="note">Giới hạn còn lại: (1) Đa viewport thật (nhiều ô GL vẽ cùng lúc) cần sửa <b>08_render.js</b> — xem hook tích hợp trong báo cáo đội D. (2) Heatmap “xương mạnh nhất từng đỉnh” cần sửa shader trong 08_render.js. (3) X-quang mạnh (alpha &lt; 0,35) cũng cần sửa shader. (4) Kéo trail chỉ sửa được khớp cuối chuỗi bằng vị trí thế giới — kéo khớp giữa có thể làm lệch tư thế.</div>`;
  tabs.parentNode.appendChild(pane);

  /* ---- dải ô phụ + FPS trong .vp ---- */
  const vp = document.querySelector('.vp');
  const strip = document.createElement('div'); strip.id = 'vp2strip';
  const thumbs = [];
  for (let i = 0; i < 3; i++) { const t = document.createElement('div'); t.className = 'vp2thumb'; t.style.display = 'none';
    const cv = document.createElement('canvas'); cv.width = 160; cv.height = 120;
    const lab = document.createElement('div'); lab.textContent = V.viewLabel(['right', 'top', 'back'][i]);
    t.appendChild(cv); t.appendChild(lab); strip.appendChild(t);
    t.onclick = () => { const v = $('vp2Th' + i).value; V.setViewPreset(v); V.refreshThumbs(true); };
    thumbs.push({ el: t, cv, lab }); }
  if (vp) vp.appendChild(strip);
  V.bindThumbs(thumbs);
  const fpsEl = document.createElement('div'); fpsEl.id = 'vp2fps'; fpsEl.textContent = 'FPS —';
  if (vp) vp.appendChild(fpsEl);

  const out = h => { $('vp2SelfOut').innerHTML = h; };
  const needTarget = () => { if (!TS()) { A.log('Viewport 2: chưa có rig đích'); return false; } return true; };

  /* ---- danh sách khớp cho các select ---- */
  function jointOpts(sel, keepVal) { const sc = TS(); if (!sc) { sel.innerHTML = ''; return; }
    const cur = keepVal ? sel.value : ''; sel.innerHTML = sc.joints.map(j => `<option value="${j}">${A.esc(sc.nodes[j].name)}</option>`).join('');
    if (cur !== '' && [...sel.options].some(o => o.value === cur)) sel.value = cur; }
  function refreshJoints() { jointOpts($('vp2Heat'), true); jointOpts($('vp2M0')); jointOpts($('vp2M1')); jointOpts($('vp2M2'));
    const sc = TS(); if (sc) { const R = SK.roles(sc);
      if (R.shoulder_L != null) $('vp2M0').value = R.shoulder_L; if (R.lowerarm_L != null) $('vp2M1').value = R.lowerarm_L; if (R.hand_L != null) $('vp2M2').value = R.hand_L; } }
  S.onTarget.push(() => { try { refreshJoints(); refreshCams(); renderPoses(); } catch (e) {} });

  /* ---- 1. layout / camera ---- */
  $('vp2Lay1').onclick = () => V.setLayout(1);
  $('vp2Lay2').onclick = () => V.setLayout(2);
  $('vp2Lay4').onclick = () => V.setLayout(4);
  for (let i = 0; i < 3; i++) $('vp2Th' + i).onchange = e => V.setLayoutView(i, e.target.value);
  pane.querySelectorAll('[data-vp]').forEach(b => b.onclick = () => V.setViewPreset(b.dataset.vp));
  $('vp2TTSpd').oninput = e => { $('vp2TTSpdV').textContent = e.target.value + '°/s'; if (V.state().turntable) V.turntable(true, +e.target.value); };
  $('vp2TT').onclick = e => { const r = V.turntable(!V.state().turntable, +$('vp2TTSpd').value);
    e.target.textContent = r.on ? '■ Dừng bàn xoay' : '▶ Bàn xoay'; };
  function refreshCams() { const list = V.listCameras(); $('vp2CamList').innerHTML = list.length ? list.map(n => `<option>${A.esc(n)}</option>`).join('') : '<option value="">(chưa có bookmark)</option>'; }
  $('vp2CamSave').onclick = () => { const r = V.saveCamera($('vp2CamName').value); if (r.ok) { refreshCams(); $('vp2CamList').value = r.name; $('vp2CamName').value = ''; A.log('Viewport 2: đã lưu góc "' + r.name + '"'); } else A.log('Viewport 2: ' + r.reason); };
  $('vp2CamLoad').onclick = () => { const r = V.loadCamera($('vp2CamList').value); if (!r.ok) A.log('Viewport 2: ' + r.reason); };
  $('vp2CamDel').onclick = () => { V.deleteCamera($('vp2CamList').value); refreshCams(); };

  /* ---- 2. hiển thị ---- */
  $('vp2Xray').onchange = e => V.setXray(e.target.checked);
  $('vp2Mesh').onchange = e => { const r = V.setMeshMode(e.target.value); if (!r.ok) A.log('Viewport 2: ' + r.reason); };
  $('vp2Heat').onchange = e => { const v = e.target.value; V.setHeatmap(v === '' ? null : +v); $('vp2HeatLegend').style.display = v === '' ? 'none' : 'flex'; };
  $('vp2HeatSel').onclick = () => { const j = A.U ? A.U.sel : null; if (j == null) { A.log('Viewport 2: chọn một xương trước (tab 6/8)'); return; }
    $('vp2Heat').value = String(j); V.setHeatmap(j); $('vp2HeatLegend').style.display = 'flex'; };
  $('vp2Grid').onchange = e => V.setGrid(+e.target.value);
  $('vp2Ref').onchange = e => V.setRefHuman(e.target.checked);

  /* ---- 3. trail & đo ---- */
  $('vp2Trail').onchange = e => V.setTrail(e.target.checked, +$('vp2TrailLen').value, $('vp2TrailLab').checked);
  $('vp2TrailLen').oninput = e => { $('vp2TrailLenV').textContent = e.target.value + ' frame'; V.setTrail($('vp2Trail').checked, +e.target.value, $('vp2TrailLab').checked); };
  $('vp2TrailLab').onchange = e => V.setTrail($('vp2Trail').checked, +$('vp2TrailLen').value, e.target.checked);
  $('vp2TrailEdit').onclick = e => { const on = !e.target.dataset.on; const r = V.setTrailEdit(on);
    e.target.dataset.on = r.on ? '1' : ''; e.target.textContent = r.on ? '■ Tắt kéo trail' : '✋ Kéo trail để sửa khớp';
    $('vp2TrailEditInfo').textContent = r.on ? 'Đang kéo được: chạm vào chấm trên đường đi rồi kéo — key mới ghi vào frame của chấm đó.' : 'Tắt mặc định — bật rồi kéo chấm trên đường đi, key mới ghi vào frame đó.';
    if (r.on) { $('vp2Trail').checked = true; } };
  const doMeasure = three => { if (!needTarget()) return; const a = +$('vp2M0').value, b = +$('vp2M1').value, c = three ? +$('vp2M2').value : null;
    const r = V.measure(a, b, c); const sc = TS();
    $('vp2MeasureOut').textContent = r.ok ? `${sc.nodes[a].name} → ${sc.nodes[b].name}: ${r.distMm.toFixed(0)} mm` + (r.angleDeg != null ? ` · góc tại ${sc.nodes[b].name}: ${r.angleDeg.toFixed(1)}°` : '') : 'Đo lỗi: ' + r.reason; };
  $('vp2Measure').onclick = () => doMeasure(false);
  $('vp2Angle').onclick = () => doMeasure(true);
  $('vp2MeasureSel').onclick = () => { const j = A.U ? A.U.sel : null; if (j == null) return; $('vp2M1').value = String(j); doMeasure(false); };
  $('vp2MeasureClr').onclick = () => { V.clearMeasure(); $('vp2MeasureOut').textContent = 'Chưa đo.'; };

  /* ---- 4. rig hỗ trợ ---- */
  $('vp2Lim').onchange = e => { V.setLimitCone(e.target.checked); syncLim(); };
  $('vp2Pole').onchange = e => V.setPoleLines(e.target.checked);
  $('vp2Com').onchange = e => { V.setCom(e.target.checked); syncCom(); };
  $('vp2Foot').onchange = e => V.setFootContact(e.target.checked);
  $('vp2Onion').onchange = e => V.setOnion(e.target.checked, +$('vp2OnionN').value, +$('vp2OnionA').value);
  $('vp2OnionN').oninput = e => { $('vp2OnionNV').textContent = e.target.value; V.setOnion($('vp2Onion').checked, +e.target.value, +$('vp2OnionA').value); };
  $('vp2OnionA').oninput = e => { $('vp2OnionAV').textContent = e.target.value; V.setOnion($('vp2Onion').checked, +$('vp2OnionN').value, +e.target.value); };
  function syncLim() { const j = A.U ? A.U.sel : null; const r = j != null ? V.getLimits(j) : null;
    $('vp2LimOut').textContent = r ? (r.ok ? `${r.name}: X ${r.limits[0]}°→${r.limits[1]}° · Y ${r.limits[2]}°→${r.limits[3]}° · Z ${r.limits[4]}°→${r.limits[5]}° (${r.source})` : r.name + ': ' + r.reason) : 'Chọn một xương để xem giới hạn của nó.'; }
  function syncCom() { const b = V.getBalance();
    $('vp2ComOut').textContent = b.ok ? `Trọng tâm cao ${(b.comMm[1]).toFixed(0)} mm · ${b.inside ? 'trong vùng chống đỡ ✓' : 'NGOÀI vùng chống đỡ ✗'} · biên ${b.marginMm != null ? b.marginMm.toFixed(0) + ' mm' : '—'} · ${b.supportPts} điểm chống đỡ` : 'Trọng tâm: ' + (b.reason || '—');
    const fc = V.footContactNow(); if (fc.L || fc.R) $('vp2ComOut').textContent += ` · Chân trái ${fc.L ? (fc.L.contact ? 'chạm ✓' : 'hở ' + fc.L.heightMm.toFixed(0) + ' mm') : '—'} · Chân phải ${fc.R ? (fc.R.contact ? 'chạm ✓' : 'hở ' + fc.R.heightMm.toFixed(0) + ' mm') : '—'}`; }
  S.hooks.push(() => { try { if ($('p-vp2').classList.contains('on')) { syncLim(); syncCom(); } } catch (e) {} });

  /* ---- 5. thư viện tư thế ---- */
  function renderPoses() { const list = V.listPoses(); const el = $('vp2Poses');
    if (!list.length) { el.innerHTML = '<div class="note">Chưa có tư thế nào.</div>'; return; }
    el.innerHTML = ''; for (const p of list) { const d = document.createElement('div'); d.className = 'vp2pose';
      d.innerHTML = `<img src="${p.img}" alt=""><small>${A.esc(p.name)}</small><button class="tbtn" data-a="del">✕</button>`;
      d.querySelector('img').onclick = () => { const r = V.applyPose(p.name); if (r.ok) A.log(`Viewport 2: đã áp tư thế "${p.name}" vào frame ${r.frame}`); else A.log('Viewport 2: ' + r.reason); };
      d.querySelector('[data-a="del"]').onclick = () => { V.deletePose(p.name); renderPoses(); };
      el.appendChild(d); } }
  $('vp2PoseSave').onclick = async e => { e.target.disabled = true; try { const r = await V.savePose($('vp2PoseName').value);
      if (r.ok) { $('vp2PoseName').value = ''; renderPoses(); A.log('Viewport 2: đã lưu tư thế "' + r.name + '"'); } else A.log('Viewport 2: ' + r.reason); }
    finally { e.target.disabled = false; } };

  /* ---- 6. chụp hàng loạt ---- */
  $('vp2Batch').onclick = async e => { e.target.disabled = true; $('vp2BatchOut').textContent = 'Đang chụp…';
    try { const views = [...pane.querySelectorAll('.vp2bv:checked')].map(c => c.value);
      const fr = $('vp2BFrames').value.split(',').map(s => s.trim()).filter(Boolean).map(Number).filter(n => !isNaN(n));
      const r = await V.captureBatch(views, fr.length ? fr : null, { sheet: $('vp2BSheet').checked, download: $('vp2BDl').checked });
      $('vp2BatchOut').textContent = r.ok ? `Đã chụp ${r.count} ảnh (${views.join('/')})${r.sheetUrl ? ' + 1 ảnh ghép — bấm Tải từng ảnh để lưu, hoặc mở ảnh ghép bên dưới.' : ''}` : 'Lỗi: ' + r.reason;
      if (r.sheetUrl) { const im = document.createElement('img'); im.src = r.sheetUrl; im.style.cssText = 'max-width:100%;margin-top:6px;border:1px solid var(--line);border-radius:6px'; $('vp2BatchOut').appendChild(im); } }
    catch (err) { $('vp2BatchOut').textContent = 'Lỗi: ' + err.message; }
    finally { e.target.disabled = false; } };

  $('vp2Fps').onchange = e => { fpsEl.style.display = e.target.checked ? '' : 'none'; if (e.target.checked) fpsEl.textContent = 'FPS ' + V.getFps(); };

  /* ---- tự kiểm ---- */
  $('vp2Self').onclick = () => { const r = V.selfCheck();
    out(`Tự kiểm VIEWPORT2: ${r.pass} PASS / ${r.rows.filter(x => x.status === 'FAIL').length} FAIL / ${r.rows.filter(x => x.status === 'WARN').length} WARN / ${r.rows.filter(x => x.status === 'INFO').length} INFO<br>` +
      r.rows.map(x => `<span class="st ${x.status}">${x.status}</span> ${A.esc(x.name)} — <span class="mono">${A.esc(x.value)}</span>${x.detail ? ` <span class="mono">${A.esc(x.detail)}</span>` : ''}`).join('<br>')); };

  refreshJoints(); refreshCams(); renderPoses();
})();
