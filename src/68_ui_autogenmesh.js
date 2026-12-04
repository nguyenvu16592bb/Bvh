"use strict";
/* ===================================================================================
   68_ui_autogenmesh.js — giao diện "🧩 Auto Gen Mesh" (Đội K, v8)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 57_ui_skelai.js).
   - "Phân tích mesh": AUTOGENMESH.analyzeMesh (số mesh/verts/tris, đỉnh trùng,
     tam giác suy biến, đỉnh không dùng/không weight, weight rò) — chạy ngay.
   - "Xem trước mesh mới": chạy AUTOGENMESH.preview (async, có thanh tiến
     trình % / bước / thời gian + nút Huỷ) — chỉ tính mesh mới, chưa thay mesh gốc.
     Hiện bảng trước/sau + vùng đi lại lưới (vùng nào không xác định được thì
     ghi rõ, không bịa). Nút "Hiện mesh mới / gốc" đổi mesh hiển thị trên
     viewport (VIEW.refresh) + chụp ảnh trước/sau bằng CAP.frame để đối chiếu.
   - "Áp dụng mesh mới": AUTOGENMESH.apply (thay sc.meshes, giữ bản gốc để undo).
   - "Hoàn tác": AUTOGENMESH.undo (khôi phục đúng mảng gốc).
   - "Kiểm lại bằng bộ test rig": AUTOGENMESH.retest — điểm baseline được chụp
     lúc bấm "Xem trước" (trên mesh gốc), sau khi áp dụng thì chạy lại và hiện
     điểm trước/sau. Chưa áp dụng thì điểm hiện tại = điểm gốc (ghi rõ).
   - Vùng lỗi lấy từ kết quả test rig: nút "Lấy vùng lỗi từ bộ test rig" chạy
     RIGCHECK.runRigTests rồi đưa vào preview (genMesh KHÔNG tự chạy test lén).
     Không có kết quả test thì preview vẫn chạy, vùng lỗi ghi "không có test".
   - Mọi nút dài đều có tiến trình % / bước / thời gian + nút Huỷ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP; if (!A || !A.AUTOGENMESH) return;
  const S = A.S, K = A.AUTOGENMESH, $ = id => document.getElementById(id);
  if ($('p-autogenmesh')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc, TS = () => S.target, TI = () => S.targetItem;
  const need = () => { if (!TS()) { out('Chưa có mesh/rig — nạp nhân vật / mở file GLB/FBX trước.'); return false; } return true; };
  const out = h => { const el = $('agOut'); if (el) el.innerHTML = h; };
  const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  let cancelFlag = false;        // nút Huỷ đặt true; genMesh kiểm tra giữa các chunk
  let running = false;
  let baselineTest = null;       // điểm test rig trên mesh gốc (chụp lúc xem trước)
  let baselineInfo = '';
  let lastAnalysis = null;       // kết quả analyzeMesh gần nhất
  let lastTestResults = null;    // kết quả runRigTests gần nhất (đưa vào preview)
  let shots = { before: null, after: null };
  let showingNew = false;        // viewport đang hiện mesh mới?

  const btn = document.createElement('button');
  btn.dataset.t = 'autogenmesh'; btn.textContent = '🧩 Auto Gen Mesh';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-autogenmesh';
  pane.innerHTML = `
  <h3>🧩 Auto Gen Mesh — làm lại mesh sau khi chạy bộ test rig</h3>
  <div class="note">Sau khi chạy bộ test rig, tự làm lại mesh nhân vật: làm sạch topology (gộp đỉnh trùng, xoá tam giác suy biến / đỉnh không dùng), giảm lưới về target tris do bạn chọn (edge-collapse có cổng lệch tối đa 10 mm, mesh &lt; 200 tris không giảm), đi lại lưới ở vùng test báo lỗi (vùng weight rò được <b>bảo vệ khi giảm + làm mượt nhẹ</b>). <b>Giữ nguyên xương + weight + clip</b> — chỉ thay mesh; có xem trước trước/sau + hoàn tác. Vùng xuyên / biến dạng: bộ test hiện tại <b>không xác định được vị trí đỉnh</b> nên sẽ ghi rõ là không xác định được, không bịa vùng.</div>
  <div class="row"><span class="mono" id="agRig">—</span></div>

  <h3>1 · Phân tích mesh hiện tại</h3>
  <div class="row"><button class="btn" id="agAnalyze">🔍 Phân tích mesh</button>
    <button class="btn sec" id="agGetTests">🧪 Lấy vùng lỗi từ bộ test rig</button><span class="mono" id="agTestSrc"></span></div>
  <div id="agAnalysis"></div>

  <h3>2 · Cài đặt gen mesh</h3>
  <div class="row"><label>Target tris</label><select id="agTarget" style="flex:1">
    <option value="100" selected>100% — chỉ làm sạch, không giảm lưới</option>
    <option value="75">75% số tris hiện tại</option>
    <option value="50">50% số tris hiện tại</option>
    <option value="25">25% số tris hiện tại</option>
    <option value="custom">Nhập số tris…</option></select>
    <input id="agTargetN" type="number" min="1" placeholder="số tris" style="width:110px;display:none"></div>
  <div class="row"><label><input type="checkbox" id="agProtect" checked> Bảo vệ vùng lỗi khi giảm lưới (không collapse cạnh trong vùng lỗi)</label></div>
  <div class="row"><label><input type="checkbox" id="agSmooth" checked> Làm mượt Laplacian chỉ trong vùng lỗi</label>
    <label>Sức mạnh</label><select id="agStrength"><option value="0.15">0,15 · nhẹ</option><option value="0.3" selected>0,3 · mặc định</option><option value="0.5">0,5 · mạnh</option></select>
    <label>Số vòng</label><select id="agRounds"><option value="1">1</option><option value="2" selected>2</option><option value="3">3</option></select></div>
  <div class="note">Cổng lệch: sau mỗi chunk 200 cạnh, đỉnh mới lệch khỏi mặt gốc quá 10 mm (p95 &gt; 3 mm) thì hoàn lại chunk đó và dừng giảm — giữ lưới tới trước chunk đó. Mesh &lt; 200 tris không bao giờ giảm.</div>

  <h3>3 · Xem trước → áp dụng → hoàn tác</h3>
  <div class="btns"><button class="btn" id="agPreview">🧩 Xem trước mesh mới</button>
    <button class="btn ok" id="agApply" disabled>✓ Áp dụng mesh mới</button>
    <button class="btn sec" id="agUndo">↩ Hoàn tác (<span id="agUndoN">0</span>)</button></div>
  <div class="row" style="margin-top:6px"><div style="flex:1;background:#222;border-radius:6px;overflow:hidden;height:18px"><div id="agProg" style="height:100%;width:0%;background:#4a90d9"></div></div>
    <span class="mono" id="agProgT">—</span><button class="btn sec" id="agCancel" disabled>✕ Huỷ</button></div>
  <div class="row"><button class="btn sec" id="agShowOld" disabled>◀ Hiện mesh gốc</button>
    <button class="btn sec" id="agShowNew" disabled>Hiện mesh mới ▶</button>
    <button class="btn sec" id="agShots">📷 Chụp ảnh trước/sau</button><span class="mono" id="agShotOut"></span></div>
  <div id="agReport"></div>
  <div id="agShotsBox" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"></div>

  <h3>4 · Kiểm lại bằng bộ test rig</h3>
  <div class="row"><button class="btn sec" id="agRetest">🔍 Kiểm lại bằng bộ test rig</button><span class="mono" id="agTestOut"></span></div>
  <div id="agTest"></div>
  <div class="note">Điểm "trước" được chụp lúc bấm “Xem trước mesh mới” (trên mesh gốc). Bấm “Kiểm lại” sau khi áp dụng để so điểm trước/sau. Nếu chưa áp dụng thì điểm hiện tại = điểm gốc (ghi rõ trong bảng).</div>

  <h3>Kiểm thử nhanh (AUTOGENMESH.selfCheck)</h3>
  <div class="row"><button class="btn sec" id="agSelf">Chạy tự kiểm</button><span class="mono" id="agSelfOut"></span></div>
  <div id="agOut" style="margin-top:8px"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ================= tiến trình ================= */
  let progT0 = 0;
  function progStart() { progT0 = Date.now(); cancelFlag = false; running = true;
    $('agCancel').disabled = false; $('agProg').style.width = '2%'; $('agProgT').textContent = 'đang chạy… 0,0 s'; }
  function progSet(f, label) { const el = $('agProg'); if (el) el.style.width = Math.max(2, Math.min(100, f * 100)) + '%';
    $('agProgT').textContent = label + ' · ' + ((Date.now() - progT0) / 1000).toFixed(1) + ' s'; }
  function progEnd(label) { running = false; $('agCancel').disabled = true;
    $('agProg').style.width = '100%'; $('agProgT').textContent = label + ' · ' + ((Date.now() - progT0) / 1000).toFixed(1) + ' s'; }
  const hooks = () => ({ onProgress: (f, label) => progSet(f, label), isCancelled: () => cancelFlag, tick: true });

  function refreshRig() {
    const sc = TS();
    $('agRig').textContent = sc ? `${sc.name || ''} · ${sc.joints.length} xương · ${sc.meshes.length} mesh · ${sc.meshes.reduce((s, m) => s + m.idx.length / 3, 0)} tris · ${sc.meshes.reduce((s, m) => s + m.pos.length / 3, 0)} đỉnh${sc.anims.length ? ' · ' + sc.anims.length + ' clip' : ''}${sc._autogenmesh ? ' · ✓ đã gen mesh bằng Auto Gen Mesh' : ''}` : 'Chưa có rig.';
    $('agUndoN').textContent = K.undoDepth();
  }
  function opts() {
    const sel = $('agTarget').value;
    const o = { protectFlagged: $('agProtect').checked, smoothRegions: $('agSmooth').checked,
      smoothStrength: +$('agStrength').value, smoothRounds: +$('agRounds').value };
    if (sel === 'custom') { const n = +$('agTargetN').value; if (n > 0) o.targetTris = n; else o.targetPercent = 100; }
    else o.targetPercent = +sel;
    return o;
  }
  function renderAnalysis(a) {
    if (!a || !a.ok) { $('agAnalysis').innerHTML = '<div class="bad">Phân tích lỗi: ' + esc(a ? 'không có mesh' : '?') + '</div>'; return; }
    lastAnalysis = a;
    const rows = a.meshes.map(m =>
      `<tr><td>${esc(m.name)}</td><td>${fmt(m.verts)}</td><td>${fmt(m.tris)}</td><td>${fmt(m.dupVerts)} <span style="color:#888">(${fmt(m.dupPosVerts)} trùng vị trí)</span></td><td>${fmt(m.degenerateTris)}</td><td>${fmt(m.unusedVerts)}</td><td>${fmt(m.unweightedVerts)}</td><td>${fmt(m.leakVerts)}</td><td>${m.maxSumErr}</td></tr>`).join('');
    $('agAnalysis').innerHTML =
      `<div style="overflow-x:auto"><table class="iktab"><tr><th>Mesh</th><th>Đỉnh</th><th>Tris</th><th>Đỉnh trùng (gộp được)</th><th>Tri suy biến</th><th>Đỉnh không dùng</th><th>Đỉnh chưa weight</th><th>Đỉnh weight rò*</th><th>Lệch tổng weight</th></tr>${rows}
      <tr><td><b>Tổng</b></td><td><b>${fmt(a.totals.verts)}</b></td><td><b>${fmt(a.totals.tris)}</b></td><td><b>${fmt(a.totals.dupVerts)}</b></td><td><b>${fmt(a.totals.degenerateTris)}</b></td><td><b>${fmt(a.totals.unusedVerts)}</b></td><td><b>${fmt(a.totals.unweightedVerts)}</b></td><td><b>${fmt(a.totals.leakVerts)}</b></td><td></td></tr></table></div>` +
      (a.noWeightBones.length ? `<div class="note">⚠ Xương không kéo đỉnh nào: ${esc(a.noWeightBones.slice(0, 8).join(', '))}${a.noWeightBones.length > 8 ? '…' : ''}</div>` : '') +
      `<div class="note">* ${esc(a.note)}</div>`;
  }
  function renderReport(res) {
    const r = res.report;
    const regRows = r.regions.length ? r.regions.map(g =>
      `<tr><td>${esc(g.kind)}</td><td>${esc(g.status || '')}</td><td>${g.verts ? fmt(g.verts) + ' đỉnh' : '—'}</td><td>${esc(g.note || '')}</td></tr>`).join('')
      : '<tr><td colspan="4">Không có vùng lỗi nào từ test (chưa lấy test hoặc mọi mục đều PASS).</td></tr>';
    $('agReport').innerHTML =
      `<div style="overflow-x:auto"><table class="iktab"><tr><th></th><th>Trước</th><th>Sau</th><th>Thay đổi</th></tr>
      <tr><td>Tam giác (tris)</td><td>${fmt(r.trisBefore)}</td><td>${fmt(r.trisAfter)}</td><td>${r.trisAfter - r.trisBefore >= 0 ? '+' : ''}${fmt(r.trisAfter - r.trisBefore)} (${(r.trisAfter / Math.max(r.trisBefore, 1) * 100).toFixed(1)}% · đích ${fmt(r.targetTris)})</td></tr>
      <tr><td>Đỉnh (verts)</td><td>${fmt(r.vertsBefore)}</td><td>${fmt(r.vertsAfter)}</td><td>${r.vertsAfter - r.vertsBefore >= 0 ? '+' : ''}${fmt(r.vertsAfter - r.vertsBefore)}</td></tr>
      <tr><td colspan="4">Đã gộp ${fmt(r.welded)} đỉnh trùng · xoá ${fmt(r.removedDegenerate)} tam giác suy biến · bỏ ${fmt(r.removedUnused)} đỉnh không dùng · gộp ${fmt(r.collapsed)} cạnh (edge-collapse) · bảo vệ ${fmt(r.protectedVerts)} đỉnh vùng lỗi · làm mượt ${fmt(r.smoothedVerts)} đỉnh vùng lỗi</td></tr>
      <tr><td colspan="4">Lệch hình học so với mặt gốc: tối đa <b>${r.maxDeviationMm} mm</b> · p95 ${r.p95DeviationMm} mm (cổng 10 mm / p95 3 mm)${r.devSkipped ? ' · <span class="bad">' + fmt(r.devSkipped) + ' đỉnh mẫu không đo được lệch</span>' : ''}${r.gateStopped ? ' · <span class="bad">⛔ cổng lệch đã chặn — dừng giảm sớm, giữ lưới tới trước chunk vượt cổng</span>' : ' · trong cổng'} · ${r.ms} ms</td></tr>
      <tr><td colspan="4">Xương: ${r.jointsBefore} → ${r.jointsAfter} khớp (không đổi) · Clip: ${r.animsBefore.length} → ${r.animsAfter.length} (${esc(r.animsBefore.join(', ') || 'không có clip')})</td></tr></table></div>
      <div class="note">Vùng đi lại lưới (từ kết quả test truyền vào):</div>
      <div style="overflow-x:auto"><table class="iktab"><tr><th>Vùng</th><th>Mức test</th><th>Số đỉnh</th><th>Ghi chú</th></tr>${regRows}</table></div>
      <div class="note">${esc(r.sourceNote)}</div>`;
  }
  function renderTest(before, after) {
    const row = (t, label) => t ? `<tr><td>${label}</td><td>${t.ok ? t.pass + ' PASS / ' + t.warn + ' WARN / ' + t.fail + ' FAIL · điểm ' + t.score : 'chưa chạy được'}</td><td>${t.ok ? 'panel ' + t.panelOk + ' OK / ' + t.panelReview + ' REVIEW' : esc(t.summary || (t.missing || []).join('; '))}</td></tr>`
      : `<tr><td>${label}</td><td>—</td><td>chưa có</td></tr>`;
    $('agTest').innerHTML =
      `<div style="overflow-x:auto"><table class="iktab"><tr><th></th><th>Bộ test rig</th><th>Panel</th></tr>${row(before, 'Trước gen mesh (mesh gốc)')}${row(after, 'Sau gen mesh (mesh hiện tại)')}</table></div>` +
      (after && after.ok && after.fails.length ? `<div class="note"><span class="bad">FAIL sau gen: ${after.fails.map(f => esc(f.id + ' — ' + f.detail)).join('<br>')}</span></div>` : '') +
      (before && after && before.ok && after.ok && before.score === after.score && before.pass === after.pass && before.fail === after.fail
        ? '<div class="note">✓ Điểm test rig không đổi sau khi gen mesh.</div>' : '');
    $('agTestOut').textContent = after && after.ok ? `sau: điểm ${after.score} · ${after.pass} PASS / ${after.warn} WARN / ${after.fail} FAIL` : '';
  }
  function refreshViewport() {   // vẽ lại mesh hiện tại của sc (số mesh không đổi nên VIEW.refresh đủ)
    const it = TI();
    try { if (it && typeof VIEW !== 'undefined' && VIEW.refresh && VIEW.refresh(it)) { if (VIEW.draw) VIEW.draw(); return true; } } catch (e) { /* rơi xuống setTarget */ }
    return false;
  }

  /* ================= nút ================= */
  $('agTarget').onchange = () => { $('agTargetN').style.display = $('agTarget').value === 'custom' ? '' : 'none'; };
  $('agAnalyze').onclick = () => { if (!need()) return;
    try { const a = K.analyzeMesh(TS()); renderAnalysis(a); refreshRig();
      A.status(`Phân tích mesh: ${a.totals.verts} đỉnh · ${a.totals.tris} tris · ${a.totals.dupVerts} đỉnh trùng · ${a.totals.degenerateTris} tri suy biến`);
      A.log('AUTOGENMESH phân tích: ' + a.totals.verts + ' đỉnh, ' + a.totals.tris + ' tris'); }
    catch (e) { out('Lỗi phân tích: ' + esc(e.message)); } };
  $('agGetTests').onclick = () => { if (!need()) return;
    try { const tr = K.retest(TS());
      if (!tr.ok) { $('agTestSrc').textContent = 'chưa chạy được test'; out(esc(tr.summary || (tr.missing || []).join('; '))); return; }
      lastTestResults = { results: null, fails: tr.fails, warns: tr.warns, pass: tr.pass, warn: tr.warn, fail: tr.fail, score: tr.score };
      // giữ nguyên dạng RIGCHECK.runRigTests để extractFlaggedRegions đọc id: lấy từ state qua retest lần nữa là thừa — dùng fails/warns đã có (đủ id).
      baselineTest = tr; baselineInfo = 'chụp lúc lấy test';
      $('agTestSrc').textContent = `đã lấy test: ${tr.pass} PASS / ${tr.warn} WARN / ${tr.fail} FAIL (điểm ${tr.score}) — sẽ dùng làm vùng lỗi cho preview`;
      renderTest(baselineTest, null);
      A.status(`Đã lấy kết quả test rig: điểm ${tr.score}`); A.log('AUTOGENMESH lấy test: điểm ' + tr.score); }
    catch (e) { out('Lỗi lấy test: ' + esc(e.message)); } };
  $('agPreview').onclick = async () => { if (!need() || running) return;
    try {
      progStart(); progSet(0.02, 'Đang chụp điểm test gốc…');
      // baseline test trên mesh gốc (chỉ chạy khi chưa có baseline cho đúng mesh này)
      if (!baselineTest) { const b = K.retest(TS()); if (b.ok) { baselineTest = b; baselineInfo = 'chụp lúc xem trước'; } }
      progSet(0.05, 'Đang gen mesh mới…');
      const res = await K.preview(TS(), opts(), lastTestResults, hooks());
      if (!res.ok) { progEnd(res.cancelled ? 'Đã huỷ' : 'Gen thất bại'); out(res.cancelled ? 'Đã huỷ giữa chừng.' : 'Gen mesh thất bại: ' + esc((res.missing || []).join('; '))); return; }
      renderReport(res); renderTest(baselineTest, null);
      $('agApply').disabled = false; $('agShowOld').disabled = false; $('agShowNew').disabled = false;
      showingNew = false; shots = { before: null, after: null }; $('agShotsBox').innerHTML = '';
      progEnd('Xem trước xong');
      A.status(`Xem trước mesh mới: ${res.report.trisBefore} → ${res.report.trisAfter} tris · lệch tối đa ${res.report.maxDeviationMm} mm — bấm “Áp dụng” để thay mesh`);
      A.log(`AUTOGENMESH xem trước: ${res.report.trisBefore} → ${res.report.trisAfter} tris, lệch ${res.report.maxDeviationMm} mm`);
    } catch (e) { progEnd('Lỗi'); out('Lỗi xem trước: ' + esc(e.message)); A.log('AUTOGENMESH lỗi xem trước:', e.message); } };
  $('agCancel').onclick = () => { cancelFlag = true; $('agProgT').textContent = 'đang huỷ…'; A.status('Đang huỷ gen mesh…'); };
  function showMesh(which) {   // which: 'old' | 'new' — đổi sc.meshes rồi vẽ lại
    const pv = K.getPreview();
    const sc = TS(); if (!sc) return false;
    if (which === 'new') { if (!pv) { out('Chưa có mesh mới xem trước.'); return false; }
      if (!showingNew) { sc._agOldMeshes = sc.meshes; sc.meshes = pv.meshes; showingNew = true; } }
    else { if (showingNew && sc._agOldMeshes) { sc.meshes = sc._agOldMeshes; delete sc._agOldMeshes; showingNew = false; } }
    if (!refreshViewport()) { /* VIEW.refresh không áp được (số mesh đổi) thì setTarget lại */ }
    return true;
  }
  $('agShowNew').onclick = () => { if (showMesh('new')) { $('agShotOut').textContent = 'đang hiện mesh MỚI trên viewport'; A.status('Đang hiện mesh mới (xem trước)'); } };
  $('agShowOld').onclick = () => { if (showMesh('old')) { $('agShotOut').textContent = 'đang hiện mesh GỐC trên viewport'; A.status('Đang hiện mesh gốc'); } };
  $('agShots').onclick = () => { if (!need()) return;
    try {
      const it = TI(); if (!it || typeof CAP === 'undefined') { $('agShotOut').textContent = 'không chụp được (thiếu viewport/CAP)'; return; }
      const pv = K.getPreview();
      const anim = S.anim || null;
      // ảnh TRƯỚC: mesh gốc
      if (showingNew) showMesh('old');
      const before = CAP.frame(it, anim, 0, {});
      shots.before = before;
      // ảnh SAU: mesh mới (nếu có preview; chưa có thì chụp lại mesh hiện tại)
      if (pv) { showMesh('new'); shots.after = CAP.frame(it, anim, 0, {}); showMesh('old'); }
      else shots.after = before;
      $('agShotsBox').innerHTML =
        `<figure style="margin:0"><img src="${shots.before}" style="max-width:320px;border:1px solid #555"><figcaption>TRƯỚC — mesh gốc</figcaption></figure>` +
        `<figure style="margin:0"><img src="${shots.after}" style="max-width:320px;border:1px solid #555"><figcaption>SAU — mesh mới${pv ? '' : ' (chưa có preview — giống ảnh trước)'}</figcaption></figure>`;
      $('agShotOut').textContent = 'đã chụp xong ảnh trước/sau';
      A.status('Đã chụp ảnh trước/sau mesh'); }
    catch (e) { $('agShotOut').textContent = 'chụp lỗi: ' + e.message; } };
  $('agApply').onclick = async () => { if (!need()) return;
    if (showingNew) showMesh('old');   // về mesh gốc trong sc trước khi apply thay hẳn
    try { const r = K.apply();
      if (!r.ok) { out('Áp dụng thất bại: ' + esc((r.missing || []).join('; '))); return; }
      refreshViewport(); refreshRig();
      $('agApply').disabled = true; $('agShowOld').disabled = true; $('agShowNew').disabled = true;
      A.status(`Đã áp dụng mesh mới: ${r.report.trisBefore} → ${r.report.trisAfter} tris · lệch tối đa ${r.report.maxDeviationMm} mm — bấm “Kiểm lại” để so điểm test`);
      A.log(`AUTOGENMESH áp dụng: ${r.report.trisBefore} → ${r.report.trisAfter} tris`);
      out(`Đã áp dụng mesh mới — <b>${r.report.trisBefore} → ${r.report.trisAfter} tris</b>, lệch tối đa ${r.report.maxDeviationMm} mm. Bấm “Hoàn tác” để về mesh gốc.`);
    } catch (e) { out('Lỗi áp dụng: ' + esc(e.message)); } };
  $('agUndo').onclick = async () => {
    try { const r = K.undo();
      if (!r.ok) { A.status('Hoàn tác thất bại: ' + (r.missing || []).join(' · ')); return; }
      showingNew = false; baselineTest = null; lastTestResults = null;
      refreshViewport(); refreshRig();
      $('agApply').disabled = true; $('agShowOld').disabled = true; $('agShowNew').disabled = true;
      $('agReport').innerHTML = ''; $('agTest').innerHTML = ''; $('agTestOut').textContent = '';
      A.status('Đã hoàn tác: ' + r.label); A.log('AUTOGENMESH hoàn tác: ' + r.label); }
    catch (e) { out('Lỗi hoàn tác: ' + esc(e.message)); } };
  $('agRetest').onclick = () => { if (!need()) return;
    try { const after = K.retest(TS());
      if (!after.ok) { out(esc(after.summary || (after.missing || []).join('; '))); return; }
      renderTest(baselineTest, after);
      if (!baselineTest) out('Chưa có điểm "trước" (bấm “Xem trước mesh mới” trước để chụp baseline). Điểm hiện tại: ' + esc(after.summary));
      else A.status(`Kiểm lại: trước điểm ${baselineTest.score} → sau điểm ${after.score}`);
      A.log(`AUTOGENMESH kiểm lại: trước ${baselineTest ? baselineTest.score : '?'} → sau ${after.score}`); }
    catch (e) { out('Lỗi kiểm lại: ' + esc(e.message)); } };
  $('agSelf').onclick = async () => { try { const r = await K.selfCheck();
      $('agSelfOut').textContent = `${r.pass}/${r.total} PASS${r.fail ? ' · ' + r.fail + ' FAIL' : ''}`;
      out(r.checks.map(c => `${c.st === 'PASS' ? '✓' : '✗'} ${esc(c.id)}: ${esc(c.value)}${c.detail ? ' — ' + esc(c.detail) : ''}`).join('<br>'));
      A.status(`Tự kiểm Auto Gen Mesh: ${r.pass} PASS / ${r.fail} FAIL`); A.log(`AUTOGENMESH selfCheck: ${r.pass} PASS / ${r.fail} FAIL`); }
    catch (e) { $('agSelfOut').textContent = 'lỗi: ' + e.message; } };

  /* ================= cập nhật khi đổi rig ================= */
  S.onTarget.push(() => { try { if (showingNew && TS() && TS()._agOldMeshes) { TS().meshes = TS()._agOldMeshes; delete TS()._agOldMeshes; }
      showingNew = false; baselineTest = null; lastTestResults = null; lastAnalysis = null; shots = { before: null, after: null };
      refreshRig(); $('agReport').innerHTML = ''; $('agAnalysis').innerHTML = ''; $('agTest').innerHTML = ''; $('agTestSrc').textContent = '';
      $('agApply').disabled = true; $('agShowOld').disabled = true; $('agShowNew').disabled = true;
    } catch (e) { A.log('Auto Gen Mesh lỗi: ' + e.message); } });
  refreshRig();
})();
