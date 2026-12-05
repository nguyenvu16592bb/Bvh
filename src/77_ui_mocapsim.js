"use strict";
/* ===================================================================================
   77_ui_mocapsim.js — giao diện tab "🎭 Mô phỏng mocap" (Đội MÔ PHỎNG MOCAP, v8)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 75_ui_weapons.js).
   Mọi logic ở MOCAPSIM (76_mocapsim.js); file này chỉ vẽ UI + gọi MOCAPSIM.
   Nút mở panel này được thêm vào 3 tab: Nhập file (37), Mocap (29), Vũ khí (75)
   — các nút đó chỉ gọi MOCAPSIMUI.openPanel() (tab tự hiện khi bấm).
   Mọi nút chỉ chạy khi người dùng bấm; không tự chạy lúc tải trang.
   =================================================================================== */
(() => {
  const A = window.BVHAPP; if (!A || !A.MOCAPSIM) return;
  const S = A.S, MS = A.MOCAPSIM, $ = id => document.getElementById(id);
  if ($('p-mocapsim')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc, TS = () => S.target;
  const out = h => { const el = $('msOut'); if (el) el.innerHTML = h; };
  const outEsc = t => out('<div class="mono" style="white-space:pre-wrap">' + esc(t) + '</div>');

  const btn = document.createElement('button');
  btn.dataset.t = 'mocapsim'; btn.textContent = '🎭 Mô phỏng mocap';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-mocapsim';
  pane.innerHTML = `
  <h3>🎭 Mô phỏng mocap — từ file FBX / BVH nguồn lên nhân vật đích</h3>
  <div class="note">Nhân vật đích là rig đang nhập trong trang (nhân vật mẫu hòa thượng hoặc file đã nhập ở tab "Nhập file"). Chọn 1 file FBX hoặc BVH khác làm nguồn động tác → trang retarget từng clip nguồn sang xương đích (map theo 23 vai trò, công thức cha-trước-con của CTRL.retarget) → xem trước trên viewport → chỉnh → xuất BVH / GLB / FBX bằng đúng đường xuất đã có. <b>Không kéo giãn nhân vật đích</b> — chỉ co giãn root motion theo tỉ lệ hông.</div>

  <h3>1 · File FBX / BVH nguồn</h3>
  <div class="row"><label class="file" id="msPick" style="text-align:center;padding:12px;font-size:14px">📂 Chọn file FBX / BVH nguồn…<input type="file" id="msFile" accept=".fbx,.bvh" hidden></label></div>
  <div class="btns"><button class="btn sec" id="msSampleSynth">🚶 Mẫu: Đi bộ (tạo sẵn — chạy ngay)</button>
    <button class="btn sec" id="msSampleBvh">🚶 Mẫu: walk_tripo.bvh</button></div>
  <div class="note">Mẫu "Đi bộ (tạo sẵn)" dựng bằng thủ tục nên luôn chạy được, không cần file. Mẫu "walk_tripo.bvh" là file mẫu duy nhất có trong <span class="mono">samples/</span> của trang. Các file mẫu .fbx/.glb cũ chưa được đưa lên kho nên đã gỡ khỏi trang — muốn dùng file FBX của mình thì bấm "Chọn file FBX / BVH nguồn…" ở trên. File nguồn khác tên xương / khác số xương / khác tư thế nghỉ / khác fps đều mô phỏng được qua map vai trò.</div>
  <div id="msSrcOut"><div class="note">Chưa nạp file nguồn.</div></div>

  <h3>2 · Chọn clip nguồn</h3>
  <div class="row"><select id="msClip" style="flex:1"><option value="">— chưa có nguồn —</option></select>
    <button class="btn sec" id="msAll">Chọn tất cả</button></div>
  <div id="msClipList" class="mono" style="max-height:120px;overflow:auto"></div>
  <div class="row"><span class="mono" id="msBatchProg"></span></div>

  <h3>3 · Chỉnh sau mô phỏng</h3>
  <div class="row"><label>Tốc độ phát</label><input type="range" id="msSpeed" min="25" max="200" step="5" value="100" style="flex:1"><span class="mono" id="msSpeedV">1,00×</span></div>
  <div class="row"><label>Tỉ lệ biên độ</label><input type="range" id="msAmp" min="10" max="150" step="5" value="100" style="flex:1"><span class="mono" id="msAmpV">100%</span></div>
  <div class="row"><label><input type="checkbox" id="msFootLock" checked> Khóa chân (chân chạm đất)</label>
    <label><input type="checkbox" id="msChibi" checked> Hiệu chuẩn chibi</label>
    <label><input type="checkbox" id="msMirror"> Lật gương</label></div>
  <div class="row"><label>Nâng/hạ hông (mm)</label><input type="number" id="msHip" value="0" step="1" style="max-width:80px">
    <label>Làm mượt nối vòng (frame)</label><input type="number" id="msLoop" value="4" min="0" max="30" step="1" style="max-width:64px"></div>
  <div class="row"><label>Cắt clip frame</label><input type="number" id="msTrim0" value="0" min="0" style="max-width:80px"><span class="mono">→</span><input type="number" id="msTrim1" value="" min="0" style="max-width:80px"><span class="mono">(để trống = tới cuối)</span></div>
  <div class="row"><label>Root motion</label><select id="msRoot" style="flex:1">
    <option value="auto" selected>Tự động (theo tỉ lệ hông)</option><option value="inplace">Đứng tại chỗ (giữ X/Z)</option><option value="none">Không root motion</option></select></div>
  <div class="btns"><button class="btn ok" id="msGo">🎭 Mô phỏng clip đã chọn</button>
    <button class="btn" id="msGoAll">🎭🎭 Mô phỏng hàng loạt (clip đã tick)</button></div>

  <h3>4 · Xem trước so sánh nguồn ↔ đích</h3>
  <div class="btns"><button class="btn sec" id="msCmpSrc">👁 Xem nguồn</button>
    <button class="btn sec" id="msCmpTgt">👁 Xem đích (kết quả mô phỏng)</button>
    <button class="btn sec" id="msApply">▶ Áp kết quả lên viewport</button></div>
  <div class="note">"Xem nguồn" đổi tạm viewport sang rig nguồn với clip gốc; "Xem đích" khôi phục nhân vật đích + clip đã mô phỏng. Chuyển đổi bằng 1 nút bấm (không mở 2 viewport cùng lúc — viewport của trang chỉ hiện 1 rig đích).</div>

  <h3>5 · Bảng map vai trò + độ tin cậy</h3>
  <div id="msMapOut"><div class="note">Chưa mô phỏng.</div></div>

  <h3>6 · Số đo sau mô phỏng</h3>
  <div id="msMeasureOut"><div class="note">Chưa mô phỏng.</div></div>

  <h3>7 · Mô phỏng động tác cầm vũ khí</h3>
  <div class="btns"><button class="btn" id="msWeaponGo">⚔️ Mô phỏng clip cầm vũ khí từ nguồn</button></div>
  <div class="note">Chỉ dùng khi FBX nguồn có vũ khí (mesh ăn weight tay / tên vũ khí). Nguồn không có vũ khí thì báo rõ, không bịa vũ khí. Vũ khí nguồn gắn theo tay đích qua hệ vũ khí đã có (WEAPONS.attach).</div>
  <div id="msWeaponOut"></div>

  <h3>8 · Xuất kết quả (đường xuất đã có của trang)</h3>
  <div class="btns"><button class="btn" id="msExpBvh">⬇ Xuất BVH</button>
    <button class="btn" id="msExpGlb">⬇ Xuất GLB</button>
    <button class="btn" id="msExpFbx">⬇ Xuất FBX</button></div>
  <div class="note">BVH/GLB kiểm parse lại được trước khi tải. FBX xuất bằng FBX.write của trang (không kèm mesh).</div>

  <h3>9 · Lịch sử mô phỏng</h3>
  <div class="btns"><button class="btn sec" id="msHistRefresh">↻ Làm mới lịch sử</button>
    <button class="btn sec" id="msHistClear">🗑 Xóa lịch sử</button></div>
  <div id="msHistOut"><div class="note">Chưa có lịch sử.</div></div>

  <h3>10 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="msSelf">✓ Chạy tự kiểm (MOCAPSIM.selfCheck)</button>
    <button class="btn sec" id="msSelfBrowser">✓ Chạy tự kiểm file thật (hòa thượng + mẫu BVH + mẫu tạo sẵn)</button></div>
  <div class="mono" id="msOut" style="white-space:pre-wrap"></div>`;
  tabs.parentNode.appendChild(pane);

  const settings = () => ({
    speed: (+$('msSpeed').value || 100) / 100,
    amplitude: (+$('msAmp').value || 100) / 100,
    footLock: $('msFootLock').checked,
    hipLiftMm: +$('msHip').value || 0,
    loopSmooth: +$('msLoop').value || 0,
    trimStart: +$('msTrim0').value || 0,
    trimEnd: $('msTrim1').value === '' ? null : +$('msTrim1').value,
    mirror: $('msMirror').checked,
    chibi: $('msChibi').checked,
    root: $('msRoot').value,
  });
  const needTarget = () => { if (!TS()) { outEsc('Chưa có nhân vật đích — nạp nhân vật mẫu hoặc nhập file ở tab "Nhập file" trước.'); return false; } return true; };

  function renderSource(r) {
    if (!r || !r.ok) { $('msSrcOut').innerHTML = '<div class="note">Nạp nguồn lỗi: ' + esc((r && r.missing || ['?']).join('; ')) + '</div>'; return; }
    $('msSrcOut').innerHTML = `<div class="kv">
      <b>File nguồn</b><span>${esc(r.fileName)} · ${r.joints} xương · cao ${r.height != null ? r.height + ' m' : '?'}</span>
      <b>Vai trò nhận ra</b><span>${r.rolesFound}/21</span>
      <b>Clip</b><span>${r.clips.length ? r.clips.map(c => esc(c.name) + ' (' + c.frames + 'f @ ' + c.fps + ' fps)').join('<br>') : 'không có clip'}</span></div>`;
    const sel = $('msClip');
    sel.innerHTML = r.clips.map(c => `<option value="${esc(c.name)}">${esc(c.name)} (${c.frames}f)</option>`).join('') || '<option value="">— không có clip —</option>';
    $('msClipList').innerHTML = r.clips.map(c =>
      `<label><input type="checkbox" class="msClipCk" value="${esc(c.name)}" checked> ${esc(c.name)} (${c.frames}f @ ${c.fps} fps)</label>`).join('<br>') || '—';
  }
  function renderMap(roleMap) {
    $('msMapOut').innerHTML = '<div class="note">Map được <b>' + roleMap.mapped + '/' + roleMap.total + ' vai trò</b> · độ tin cậy trung bình <b>' + roleMap.confMean + '</b> (1,0 = theo vai trò · 0,7 = theo tên · 0 = không map được).</div>'
      + '<table><tr><th>Vai trò</th><th>Nguồn</th><th>Đích</th><th>Độ tin cậy</th></tr>'
      + roleMap.rows.map(r => `<tr><td>${esc(r.vi)}</td><td class="mono">${esc(r.src || '—')}</td><td class="mono">${esc(r.tgt || '—')}</td><td class="mono">${r.conf.toFixed(1)} · ${esc(r.status)}</td></tr>`).join('') + '</table>';
  }
  function renderMeasure(res) {
    const m = res.measures, f = m.foot, s = m.seam;
    const footLine = f.after
      ? `Chân chạm đất: trước ${f.before.minYmm} mm → sau ${f.after.minYmm} mm (nâng hông tối đa ${f.maxLiftMm} mm) · frame chìm dưới đất ${f.after.belowGroundFrames} (tệ nhất ${f.after.belowGroundMaxMm} mm)`
      : `Chân chạm đất: thấp nhất ${f.minYmm} mm so với mặt đất · frame chìm dưới đất ${f.belowGroundFrames}`;
    const penLine = m.pen.ok
      ? `Tay xuyên thân: khoảng trống nhỏ nhất ${m.pen.minClearMm} mm · mẫu tay dưới mặt thân ${m.pen.pctBelow0}% (${m.pen.framesBelow0}/${m.pen.samples})`
      : `Tay xuyên thân: không đo được — ${(m.pen.missing || []).join('; ')}`;
    const srcFoot = m.sourceFoot ? `nguồn thấp nhất ${m.sourceFoot.minYmm} mm` : '—';
    $('msMeasureOut').innerHTML = `<div class="mono" style="white-space:pre-wrap">${esc(
      `Clip "${res.clipName}" → "${res.targetName}": ${res.frames} frame @ ${res.fps} fps (${res.dur} s) · tỉ lệ hông ${res.scale.toFixed(2)}\n`
      + footLine + ` (nguồn: ${srcFoot})\n`
      + `Nối vòng: lệch đầu–cuối tối đa ${s.maxMm} mm · trung bình ${s.meanMm} mm · ${s.maxDeg}°` + (m.seamBeforeLoop ? ` (trước làm mượt ${m.seamBeforeLoop.maxMm} mm)` : '') + `\n`
      + penLine + `\n`
      + `Hiệu chuẩn chibi: ${res.steps.chibi.applied ? 'đã áp preset ' + res.steps.chibi.preset + ' (spineCap ' + res.steps.chibi.spineCap + '° · headLag ' + res.steps.chibi.headLag + ')' : 'không áp (' + (res.steps.chibi.reason || '?') + ')'}`)}</div>`;
  }
  function renderHistory() {
    const h = MS.listHistory();
    $('msHistOut').innerHTML = h.length
      ? '<table><tr><th>Thời gian</th><th>Nguồn → Đích · Clip</th><th>Chân / Nối vòng</th><th></th></tr>' + h.map(e =>
          `<tr><td class="mono">${esc((e.time || '').slice(0, 19).replace('T', ' '))}</td><td>${esc(e.source)} → ${esc(e.target)}<br><b>${esc(e.clip)}</b> · ${e.frames} frame</td><td class="mono">${e.footMinMm != null ? e.footMinMm + ' mm' : '?'} · ${e.seamMaxMm} mm</td><td><button class="btn sec" data-mshist="${esc(e.id)}">Mở lại</button></td></tr>`).join('') + '</table>'
      : '<div class="note">Chưa có lịch sử.</div>';
    $('msHistOut').querySelectorAll('[data-mshist]').forEach(b => b.onclick = () => {
      if (!needTarget()) return;
      const r = MS.rerunHistory(b.dataset.mshist, TS());
      if (!r.ok) return outEsc('Không mở lại được: ' + (r.missing || []).join('; '));
      renderMap(r.roleMap); renderMeasure(r); MS.applyToViewport();
      outEsc(`Đã mở lại "${r.clipName}" từ lịch sử (${r.frames} frame).`);
    });
  }

  /* ---------- 1 · nạp nguồn ---------- */
  $('msFile').onchange = async e => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    outEsc('Đang nạp nguồn ' + f.name + '…');
    try { renderSource(await MS.loadSourceFile(f)); A.log('Mô phỏng mocap: đã nạp nguồn ' + f.name); }
    catch (err) { outEsc('Nạp nguồn lỗi: ' + err.message); }
    e.target.value = '';
  };
  const loadSample = async url => {
    outEsc('Đang tải mẫu ' + url + '…');
    try { renderSource(await MS.loadSourceSample(url)); A.log('Mô phỏng mocap: đã nạp mẫu ' + url); }
    catch (e) { outEsc('Tải mẫu lỗi: ' + e.message + ' — hãy bấm "Chọn file FBX / BVH nguồn…" ở trên và chọn file trên máy của bạn, hoặc dùng mẫu "Đi bộ (tạo sẵn)".'); }
  };
  const loadSynth = () => {
    outEsc('Đang dựng mẫu Đi bộ (tạo sẵn)…');
    try { renderSource(MS.loadSynthSample()); A.log('Mô phỏng mocap: đã nạp mẫu tạo sẵn'); }
    catch (e) { outEsc('Dựng mẫu lỗi: ' + e.message); }
  };
  $('msSampleSynth').onclick = loadSynth;
  $('msSampleBvh').onclick = () => loadSample('samples/walk_tripo.bvh');

  /* ---------- 2–3 · mô phỏng ---------- */
  $('msAll').onclick = () => { document.querySelectorAll('.msClipCk').forEach(c => { c.checked = true; }); };
  $('msGo').onclick = () => {
    if (!needTarget() || !MS.source()) return outEsc(MS.source() ? '' : 'Chưa nạp file FBX / BVH nguồn.');
    const clip = $('msClip').value; if (!clip) return outEsc('Chưa chọn clip nguồn.');
    try {
      const r = MS.simulate(clip, TS(), settings());
      if (!r.ok) return outEsc('Mô phỏng lỗi: ' + (r.missing || []).join('; '));
      renderMap(r.roleMap); renderMeasure(r); renderHistory(); MS.applyToViewport();
      outEsc(`Đã mô phỏng "${r.clipName}" → ${r.targetName} (${r.frames} frame) · map ${r.roleMap.mapped}/${r.roleMap.total} · xem trên viewport, chỉnh tiếp ở mục 3 rồi xuất ở mục 8.`);
    } catch (e) { outEsc('Mô phỏng lỗi: ' + e.message); }
  };
  $('msGoAll').onclick = async () => {
    if (!needTarget() || !MS.source()) return outEsc(MS.source() ? '' : 'Chưa nạp file FBX / BVH nguồn.');
    const names = [...document.querySelectorAll('.msClipCk')].filter(c => c.checked).map(c => c.value);
    if (!names.length) return outEsc('Chưa tick clip nào.');
    $('msBatchProg').textContent = 'Đang mô phỏng 0/' + names.length + '…';
    const out2 = await MS.simulateAll(names, TS(), settings(), p => { $('msBatchProg').textContent = `Đang mô phỏng ${p.i}/${p.total} · ${p.clip}… ${p.pct}%`; });
    const okN = out2.filter(r => r.ok).length;
    $('msBatchProg').textContent = `Xong ${okN}/${out2.length} clip.`;
    const lastOk = [...out2].reverse().find(r => r.ok);
    if (lastOk) { renderMap(lastOk.roleMap); renderMeasure(lastOk); MS.applyToViewport(); }
    renderHistory();
    outEsc(out2.map(r => r.ok ? `✓ ${r.clipName}: ${r.frames} frame · map ${r.roleMap.mapped}/${r.roleMap.total} · chân ${r.measures.foot.after ? r.measures.foot.after.minYmm : r.measures.foot.minYmm} mm · nối vòng ${r.measures.seam.maxMm} mm` : `✗ ${r.clipName}: ${(r.missing || []).join('; ')}`).join('\n'));
  };

  /* ---------- 4 · so sánh ---------- */
  // BUG 2: showSource/showTarget la async (await setTarget ben trong) nen
  // handler phai await moi doc duoc ket qua that; khong await thi r.ok
  // undefined va thong bao hien sai, du viec doi rig van chay ngam.
  $('msCmpSrc').onclick = async () => {
    const r = await MS.showSource($('msClip').value || undefined);
    outEsc(r.ok ? `Đang xem NGUỒN: clip "${r.clip}" trên rig nguồn.` : 'Không xem được nguồn: ' + (r.missing || []).join('; '));
  };
  $('msCmpTgt').onclick = async () => {
    const r = await MS.showTarget();
    outEsc(r.ok ? 'Đang xem ĐÍCH: nhân vật đích + clip đã mô phỏng.' : 'Không xem được đích: ' + (r.missing || []).join('; '));
  };
  $('msApply').onclick = () => {
    const r = MS.applyToViewport();
    outEsc(r.ok ? `Đã áp clip "${r.clip}" (${r.frames} frame) lên viewport.` : 'Chưa áp được: ' + (r.missing || []).join('; '));
  };

  /* ---------- 7 · vũ khí ---------- */
  $('msWeaponGo').onclick = () => {
    if (!needTarget() || !MS.source()) return outEsc(MS.source() ? '' : 'Chưa nạp file FBX / BVH nguồn.');
    const clip = $('msClip').value; if (!clip) return outEsc('Chưa chọn clip nguồn.');
    try {
      const r = MS.simulateWeapon(clip, TS(), settings());
      if (!r.ok) { $('msWeaponOut').innerHTML = '<div class="note">' + esc((r.missing || []).join('; ')) + '</div>'; return outEsc('Mô phỏng vũ khí: ' + (r.missing || []).join('; ')); }
      renderMap(r.roleMap); renderMeasure(r); renderHistory(); MS.applyToViewport();
      $('msWeaponOut').innerHTML = '<div class="note">Vũ khí nguồn: <b>' + esc(r.weapon.type) + '</b> (mesh ' + esc(r.weapon.mesh || '?') + ' · ' + (r.weapon.verts || '?') + ' đỉnh · ' + Math.round((r.weapon.score || 0) * 100) + '% đỉnh ăn weight tay) → đã gắn <b>' + esc(r.weapon.attached || r.weapon.type) + '</b> lên tay đích.</div>';
      outEsc(`Đã mô phỏng "${r.clipName}" kèm vũ khí ${r.weapon.type} (${r.frames} frame).`);
    } catch (e) { outEsc('Mô phỏng vũ khí lỗi: ' + e.message); }
  };

  /* ---------- 8 · xuất ---------- */
  const dl = (data, name, type) => A.dl(data, name, type);
  $('msExpBvh').onclick = () => {
    const sc = TS(), anim = S.anim;
    if (!sc || !anim) return outEsc('Chưa có clip mô phỏng — mô phỏng 1 clip trước rồi xuất.');
    try {
      const r = MS.exportBVH(sc, anim);
      if (!r.ok) return outEsc('Xuất BVH lỗi: ' + (r.missing || []).join('; '));
      dl(new TextEncoder().encode(r.text), (sc.name || 'nhanvat') + '_' + anim.name + '.bvh', 'text/plain');
      outEsc(`Đã xuất BVH: ${(r.bytes / 1024).toFixed(1)} KB · kiểm parse lại: ${r.verify.ok ? r.verify.frames + ' frame / ' + r.verify.joints + ' khớp' : 'LỖI ' + r.verify.error}`);
    } catch (e) { outEsc('Xuất BVH lỗi: ' + e.message); }
  };
  $('msExpGlb').onclick = () => {
    const sc = TS(), anim = S.anim;
    if (!sc || !anim) return outEsc('Chưa có clip mô phỏng — mô phỏng 1 clip trước rồi xuất.');
    try {
      const r = MS.exportGLB(sc, anim);
      if (!r.ok) return outEsc('Xuất GLB lỗi: ' + (r.missing || []).join('; '));
      dl(r.bytes, (sc.name || 'nhanvat') + '_' + anim.name + '.glb', 'model/gltf-binary');
      outEsc(`Đã xuất GLB: ${(r.byteLength / 1024).toFixed(1)} KB · kiểm parse lại: ${r.verify.ok ? r.verify.joints + ' khớp / ' + r.verify.clips + ' clip' : 'LỖI ' + r.verify.error}`);
    } catch (e) { outEsc('Xuất GLB lỗi: ' + e.message); }
  };
  $('msExpFbx').onclick = () => {
    const sc = TS(), anim = S.anim;
    if (!sc || !anim) return outEsc('Chưa có clip mô phỏng — mô phỏng 1 clip trước rồi xuất.');
    try {
      const r = MS.exportFBX(sc, anim);
      if (!r.ok) return outEsc('Xuất FBX lỗi: ' + (r.missing || []).join('; '));
      dl(r.bytes, (sc.name || 'nhanvat') + '_' + anim.name + '.fbx', 'application/octet-stream');
      outEsc(`Đã xuất FBX: ${(r.byteLength / 1024).toFixed(1)} KB. ${r.note}`);
    } catch (e) { outEsc('Xuất FBX lỗi: ' + e.message); }
  };

  /* ---------- 9–10 · lịch sử + tự kiểm ---------- */
  $('msHistRefresh').onclick = renderHistory;
  $('msHistClear').onclick = () => { MS.clearHistory(); renderHistory(); outEsc('Đã xóa lịch sử mô phỏng.'); };
  $('msSelf').onclick = () => {
    try {
      const r = MS.selfCheck();
      outEsc(`Tự kiểm mô phỏng mocap: ${r.pass} PASS / ${r.fail} FAIL / ${r.info} INFO.\n` + r.checks.map(c => `${c.st} · ${c.name} — ${c.value}`).join('\n'));
    } catch (e) { outEsc('Tự kiểm lỗi: ' + e.message); }
  };
  $('msSelfBrowser').onclick = async () => {
    outEsc('Đang tự kiểm bằng file thật (hòa thượng + mẫu BVH + mẫu tạo sẵn)…');
    try {
      const r = await MS.selfCheckBrowser();
      outEsc(`Tự kiểm file thật: ${r.pass} PASS / ${r.fail} FAIL / ${r.info} INFO.\n` + r.checks.map(c => `${c.st} · ${c.name} — ${c.value}`).join('\n'));
    } catch (e) { outEsc('Tự kiểm file thật lỗi: ' + e.message); }
  };

  /* ---------- slider ---------- */
  $('msSpeed').oninput = () => { $('msSpeedV').textContent = (+$('msSpeed').value / 100).toFixed(2).replace('.', ',') + '×'; };
  $('msAmp').oninput = () => { $('msAmpV').textContent = $('msAmp').value + '%'; };

  if (A.onTarget) A.onTarget.push(() => renderHistory());
  else if (S.onTarget) S.onTarget.push(() => renderHistory());
  renderHistory();

  function openPanel() { const t = document.querySelector('button[data-t="mocapsim"]'); if (t) t.click(); }
  A.MOCAPSIMUI = { openPanel };
  A.log('Mô phỏng mocap UI sẵn sàng (tab "🎭 Mô phỏng mocap").');
})();
