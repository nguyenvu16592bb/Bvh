"use strict";
/* 59_ui_import2.js — Đội A (v8): giao diện tab "File chưa rig" (.glb chưa rig)
   Mẫu theo 37_ui_import.js / 57_ui_skelai.js: IIFE chạy sau 12_ui.js, dùng
   A = window.BVHAPP, tạo tab + pane bằng JS, không sửa 00_shell.html.
   Mọi logic nhập/rig ở IMPORT2 (58_import2.js); file này chỉ vẽ UI + gọi IMPORT2.
   Toàn bộ chữ tiếng Việt; nút chính cao tối thiểu 48px cho điện thoại. */
(() => {
  const A = window.BVHAPP; if (!A || !A.IMPORT2) return;
  const S = A.S, IM2 = A.IMPORT2, $ = id => document.getElementById(id);
  if ($('p-import2')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;

  const btn = document.createElement('button');
  btn.dataset.t = 'import2'; btn.textContent = '📦 File chưa rig';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-import2';
  pane.innerHTML = `
  <h3>File chưa rig (.glb — mesh tĩnh, không xương)</h3>
  <div class="note">Nhập file GLB chỉ có mesh (chưa rig, không animation) — ví dụ model tải từ Tripo / Sketchfab / Blender xuất chưa gắn xương. Trang sẽ hiện mesh để xem trước, rồi bấm <b>“Rig ngay bằng Auto Gen Skeleton AI”</b> để AI tự tạo xương + gắn da. Rig xong nhân vật dùng được ngay như nhân vật mẫu: mocap, retarget, xuất BVH / GLB / FBX, bộ test rig. <b>Chỉ nhận .glb</b> ở tab này (file .fbx chưa rig do đội C — hãy nhập qua tab “Nhập file”). Giới hạn ${IM2.MAX_MB} MB trên điện thoại.</div>
  <label class="file" id="i2Pick" style="text-align:center;padding:16px;font-size:15px;min-height:48px">📂 Chọn file .glb chưa rig…<input type="file" id="i2File" accept=".glb" hidden></label>
  <div id="i2Drop" style="margin-top:8px;padding:18px 10px;border:1px dashed #3a4150;border-radius:9px;background:#151922;color:var(--mut);text-align:center;cursor:pointer">…hoặc kéo-thả file .glb vào đây (máy tính)</div>
  <div class="prog"><i id="i2Prog"></i></div>
  <div class="row"><span class="mono" id="i2Step">Chưa nhập file.</span><span class="mono" id="i2Eta"></span><button class="btn sec" id="i2Cancel" style="display:none;min-height:44px">Hủy</button></div>
  <div class="note" id="i2Err" style="display:none;border-color:#7a2e2e;background:#2a1717"></div>
  <div id="i2Out"></div>
  <h3>Trạng thái “chưa rig”</h3>
  <div id="i2Status"><div class="note">Chưa nhập file.</div></div>
  <h3>Danh sách mesh</h3>
  <div id="i2Meshes"><div class="note">Chưa nhập file.</div></div>
  <h3>Rig bằng AI</h3>
  <div class="row"><label>Hồ sơ xương</label><select id="i2Profile" style="flex:1;min-height:44px">
    <option value="auto" selected>Tự động (theo độ phức tạp mesh)</option>
    <option value="basic">Basic 35 — khung chính, không ngón</option>
    <option value="standard">Standard 64 — thêm ngón tay</option>
    <option value="advanced">Advanced 133 — lớp đầy đủ nhất</option></select></div>
  <div class="btns"><button class="btn ok" id="i2Rig" style="min-height:48px;font-size:16px" disabled>🤖 Rig ngay bằng Auto Gen Skeleton AI</button></div>
  <div class="note">AI đo mesh (đáy chậu, vai, cổ, góc tay, tầm tay, đầu, bàn tay, ngón, bàn chân) → tự đặt khớp, tự gắn da rồi chạy ngay bộ test rig 3DLabTools. Nút Hủy chỉ dừng được giữa các bước — lúc AI đang tạo xương thì Hủy chỉ có tác dụng sau khi xong bước đó, không để lại rig dở.</div>
  <div id="i2RigOut"></div>
  <div class="row"><button class="btn sec" id="i2ReRig" style="min-height:44px" disabled>Chạy lại kiểm tra rig (rig hiện tại)</button>
    <button class="btn sec" id="i2Demo" style="min-height:44px">Dùng thử mẫu hòa thượng chưa rig</button></div>
  <h3>Tự kiểm tra (nhóm AJ)</h3>
  <div class="row"><button class="btn sec" id="i2Self" style="min-height:44px">Chạy bộ test AJ</button><span class="mono" id="i2SelfOut"></span></div>
  <div id="i2SelfTable"></div>
  <div id="i2Log" style="margin-top:8px"></div>`;
  tabs.parentNode.appendChild(pane);

  let ctrl = null, busy = false, current = null; // current = { sc, summary }
  const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const showErr = msg => { const el = $('i2Err'); el.style.display = ''; el.textContent = msg; };
  const hideErr = () => { $('i2Err').style.display = 'none'; $('i2Err').textContent = ''; };
  const setProg = (p, label, eta) => { $('i2Prog').style.width = (p || 0) + '%';
    if (label) $('i2Step').textContent = label;
    $('i2Eta').textContent = eta != null ? ('còn ~' + eta + ' s') : ''; };
  const colorCss = c => `rgb(${Math.round((c[0] || 0) * 255)},${Math.round((c[1] || 0) * 255)},${Math.round((c[2] || 0) * 255)})`;

  /* setTarget viết rigInfo theo rig có xương (cao 0,00 m / thiếu vai trò) nên với
     file chưa rig, pane này viết lại đúng trạng thái "chưa rig" ngay sau khi hiện. */
  function renderTargetInfo(sum) {
    const ri = $('rigInfo'); if (ri) ri.innerHTML = `<b>${esc(sum.name)}</b> · <span class="st WARN">CHƯA RIG</span> · nguồn ${esc(sum.source)} · 0 xương · ${sum.meshes} mesh · ${fmtInt(sum.tris)} tam giác · cao ~${sum.height != null ? sum.height.toFixed(2) : '?'} m · ${sum.clips.length ? sum.clips.length + ' clip nhúng (sẽ bỏ khi rig)' : 'không có clip'}`;
    const want = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L', 'shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L', 'upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'];
    const rt = $('roleTable'); if (rt) rt.innerHTML = '<tr><th>Vai trò</th><th>Xương nhận ra</th></tr>' + want.map(r => `<tr><td>${r}</td><td><span class="st FAIL">chưa rig</span></td></tr>`).join('');
  }

  function renderSummary(sum, shown) {
    $('i2Out').innerHTML = `<div class="kv">
      <b>File</b><span>${esc(sum.fileName)}${sum.fileSize != null ? ' · ' + (sum.fileSize / 1048576).toFixed(2) + ' MB' : ''}</span>
      <b>Trạng thái</b><span><span class="st WARN">CHƯA RIG</span> — 0 xương · 0 clip dùng được${sum.clips.length ? ` · có ${sum.clips.length} clip nhúng nhưng không có xương nên sẽ bỏ khi rig` : ''}</span>
      <b>Mesh</b><span>${sum.meshes} mesh · ${fmtInt(sum.verts)} đỉnh · ${fmtInt(sum.tris)} tam giác</span>
      <b>Vật liệu</b><span>${sum.materials} vật liệu · ${sum.textures} texture nhúng${sum.textureBytes ? ' (' + fmtInt(sum.textureBytes) + ' byte)' : ''}</span>
      <b>Hộp bao</b><span>${sum.bbox ? `cao ~${sum.height.toFixed(2)} m · rộng ${sum.bbox.size[0].toFixed(2)} m · sâu ${sum.bbox.size[2].toFixed(2)} m` : 'không đo được'}</span>
      <b>Cảnh báo</b><span>${sum.warns.length ? sum.warns.map(w => esc(w)).join('<br>') : 'không có'}</span></div>`;
    $('i2Status').innerHTML = `<div class="note">Đã hiện mesh lên viewport qua ${esc(shown && shown.via || 'setTarget')}${shown && shown.setTargetError ? ` (setTarget gốc lỗi đã biết — đã chạy đường dự phòng: “${esc(shown.setTargetError)}”)` : ''}. Xoay / thu phóng viewport để xem. Bấm <b>“Rig ngay bằng Auto Gen Skeleton AI”</b> bên dưới để tạo xương.</div>`;
    $('i2Meshes').innerHTML = sum.meshList.length
      ? '<table><tr><th>Mesh</th><th>Đỉnh</th><th>Tam giác</th><th>Vật liệu</th><th>Texture</th></tr>' + sum.meshList.map(m =>
          `<tr><td>${esc(m.name)}</td><td class="mono">${fmtInt(m.verts)}</td><td class="mono">${fmtInt(m.tris)}</td><td><span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${colorCss(m.color)};border:1px solid #555;vertical-align:-1px"></span></td><td>${m.hasTexture ? fmtInt(m.imgBytes) + ' byte' + (m.hasUV ? '' : ' (không UV)') : '—'}</td></tr>`).join('') + '</table>'
      : '<div class="note">Không có mesh.</div>';
    $('i2Rig').disabled = false; $('i2ReRig').disabled = false;
    renderTargetInfo(sum);
  }

  function renderRigResult(r) {
    if (r && r.blocked) { // CỔNG CHỐT (Đội G, v8): SKELAI.commit chặn vì khớp tin cậy thấp chưa xác nhận
      const lows = (r.lowJoints || r.blockedBy || []).map(e => typeof e === 'string' ? { name: e, conf: '', part: '' }
        : { name: e.name || e.joint || '', conf: (e.conf ?? e.confidence ?? ''), part: e.part || '' });
      $('i2RigOut').innerHTML = `<div class="note" style="border-color:#7a2e2e;background:#2a1717"><b style="color:#ff8080">⛔ Rig AI bị chặn ở cổng chốt xương AI</b> — ${lows.length} khớp tin cậy thấp (&lt; 50%) chưa được xác nhận từng khớp, chưa tạo xương nào (rig cũ / mesh gốc giữ nguyên).` +
        (lows.length ? '<br>' + lows.map(j => `· ${esc(j.name)}${j.conf !== '' ? ' — ' + j.conf + '%' : ''}${j.part ? ' · ' + esc(j.part) : ''}`).join('<br>') : '') +
        `<br>Mở tab Skeleton AI để kiểm tra từng khớp trên viewport, tick xác nhận từng khớp rồi chốt.</div>` +
        `<div class="btns"><button class="btn ok" id="i2OpenSkelai" style="min-height:48px">🤖 Mở tab Skeleton AI để xác nhận từng khớp</button></div>`;
      const goBtn = $('i2OpenSkelai');
      if (goBtn) goBtn.onclick = () => { const tab = document.querySelector('button[data-t="skelai"]');
        if (tab) { tab.click(); A.status('Đã mở tab Skeleton AI — tick xác nhận từng khớp chặn rồi bấm “Chốt xương AI”.'); }
        else A.status('Không tìm thấy tab Skeleton AI — tải lại trang rồi thử lại.'); };
      // Vẽ luôn panel cổng ở tab Skeleton AI để user mở tab là thấy checkbox
      // (không thì #skGate trống — user không có gì để tick; lỗi tìm được khi
      // kiểm trình duyệt thật sau build 6)
      if (A.SKELAIUI && A.SKELAIUI.showGateBlocked) { try { A.SKELAIUI.showGateBlocked(r); } catch (e) { A.log('Skeleton AI lỗi: ' + e.message); } }
      A.status('Rig AI bị chặn ở cổng chốt — mở tab Skeleton AI để xác nhận từng khớp');
      return;
    }
    if (!r.ok) {
      $('i2RigOut').innerHTML = '<div class="note">Rig bằng AI thất bại: ' + esc((r.missing || ['lỗi không rõ']).join(' · ')) + '</div>';
      A.status('Rig AI thất bại'); return;
    }
    const t = r.test;
    $('i2RigOut').innerHTML = `<div class="kv">
      <b>Xương tạo được</b><span>${r.joints} xương · hồ sơ ${esc(r.profile.label)} · bộ tên ${esc(r.preset)}</span>
      <b>Bộ test rig</b><span>${t ? `${t.score} điểm (${t.pass} PASS / ${t.warn} WARN / ${t.fail} FAIL)` : esc(r.rigtestNote || 'chưa chạy được')}</span>
      <b>Gắn da</b><span>${r.weight ? `${r.weight.verts - r.weight.unweighted}/${r.weight.verts} đỉnh đã gắn da · lệch tổng ${r.weight.sumErr} · tối đa ${r.weight.maxInf} xương/đỉnh` : 'không đo được'}${r.bindErr ? '<br>' + esc(r.bindErr) : ''}</span>
      <b>Texture</b><span>${r.texKept}/${r.texTotal} texture nhúng giữ nguyên</span>
      <b>Cảnh báo còn lại</b><span>${r.warnings.length ? r.warnings.map(w => esc(w)).join('<br>') : 'không có'}</span></div>`
      + (t && t.fails.length ? '<div class="note">FAIL: ' + t.fails.map(f => esc(f.id + ' — ' + f.label)).join('<br>') + '</div>' : '')
      + '<div class="note">Đã cài làm rig đích — dùng được ngay như nhân vật mẫu: mocap (tab Nguồn), retarget, xuất BVH / GLB / FBX (tab Xuất), bộ test rig (tab Kiểm thử). Clip nhúng gốc (nếu có) đã bỏ vì không có xương để map.</div>';
    A.status(`Đã rig xong: ${r.joints} xương, test rig ${t ? t.score + ' điểm' : '?'}`);
  }

  async function run(file) {
    if (!file || busy) return;
    busy = true; hideErr(); $('i2Out').innerHTML = ''; $('i2Status').innerHTML = ''; $('i2Meshes').innerHTML = ''; $('i2RigOut').innerHTML = '';
    $('i2Rig').disabled = true; $('i2ReRig').disabled = true; current = null;
    ctrl = new AbortController(); $('i2Cancel').style.display = '';
    setProg(0, 'Đọc file ' + file.name + '…', null); A.status('Nhập file chưa rig ' + file.name + '…');
    try {
      const r = await IM2.importUnriggedFile(file, { signal: ctrl.signal,
        onProgress: p => setProg(p.pct, p.label + '… ' + p.pct + '%', p.eta) });
      current = { sc: S.target, summary: r };
      setProg(100, 'Đã nhập xong ' + file.name + ' — file chưa rig, chờ rig bằng AI', null);
      A.status('Đã nhập file chưa rig ' + file.name);
      renderSummary(r, r.shown);
      if (r.warns.length) A.log('File chưa rig: cảnh báo — ' + r.warns.join(' | '));
    } catch (e) {
      setProg(0, e.code === 'ABORTED' ? 'Đã hủy.' : 'Lỗi nhập file.', null);
      A.status(e.code === 'ABORTED' ? 'Đã hủy nhập' : 'Lỗi nhập file');
      if (e.code === 'ALREADY_RIGGED') {
        showErr(e.message);
        $('i2Status').innerHTML = '<div class="note">File này đã có xương — mở tab “Nhập file” để nhập như rig đích, không cần rig lại bằng AI.</div>';
        $('i2Out').innerHTML = e.summary ? `<div class="kv"><b>Mesh</b><span>${e.summary.meshes} mesh · ${fmtInt(e.summary.verts)} đỉnh · ${fmtInt(e.summary.tris)} tam giác</span></div>` : '';
      } else showErr(e.message);
      A.log('Nhập file chưa rig lỗi:', e.message);
    } finally { busy = false; ctrl = null; $('i2Cancel').style.display = 'none'; $('i2File').value = ''; }
  }

  async function rigCurrent() {
    if (!current || !current.sc || busy) return;
    busy = true; hideErr(); $('i2RigOut').innerHTML = '<div class="note">AI đang rig — đo mesh, lập kế hoạch khớp, tạo xương, gắn da…</div>';
    ctrl = new AbortController(); $('i2Cancel').style.display = '';
    setProg(0, 'AI lập kế hoạch khớp…', null); A.status('AI đang rig…');
    try {
      const r = await IM2.rigWithAI(current.sc, { signal: ctrl.signal, profile: $('i2Profile').value,
        onProgress: p => setProg(p.pct, p.label + '… ' + p.pct + '%', p.eta) });
      setProg(100, r.ok ? 'Đã rig xong' : r.blocked ? 'Rig bị chặn ở cổng chốt — cần xác nhận từng khớp' : 'Rig thất bại', null);
      renderRigResult(r);
      if (r.ok) { current = null; $('i2Rig').disabled = true; if (r.warnings.length) A.log('Rig AI: cảnh báo — ' + r.warnings.join(' | ')); }
      else if (r.blocked) { /* giữ current + nút Rig: user xác nhận xong ở tab Skeleton AI rồi có thể rig lại */ }
    } catch (e) {
      setProg(0, e.code === 'ABORTED' ? 'Đã hủy.' : 'Lỗi rig.', null);
      A.status(e.code === 'ABORTED' ? 'Đã hủy rig' : 'Lỗi rig');
      showErr(e.message); A.log('Rig AI lỗi:', e.message);
    } finally { busy = false; ctrl = null; $('i2Cancel').style.display = 'none'; }
  }

  $('i2File').onchange = e => run(e.target.files[0]);
  $('i2Pick').addEventListener('click', () => { /* label mở sẵn input ẩn */ });
  const drop = $('i2Drop');
  drop.addEventListener('click', () => $('i2File').click());
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.style.borderColor = 'var(--acc)'; });
  drop.addEventListener('dragleave', () => { drop.style.borderColor = ''; });
  drop.addEventListener('drop', e => { e.preventDefault(); drop.style.borderColor = '';
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) run(f); });
  $('i2Cancel').onclick = () => { if (ctrl) ctrl.abort(); };
  $('i2Rig').onclick = rigCurrent;
  $('i2ReRig').onclick = () => {
    const RC = A.RIGCHECK, sc = S.target;
    if (!RC || typeof RC.runRigTests !== 'function') { $('i2RigOut').innerHTML = '<div class="note">Chưa có module kiểm tra rig (RIGCHECK).</div>'; return; }
    if (!sc) { $('i2RigOut').innerHTML = '<div class="note">Chưa có rig đích.</div>'; return; }
    try { const tr = RC.runRigTests(sc);
      $('i2RigOut').innerHTML = `<div class="score"><div>Điểm<b>${tr.score}</b></div><div>PASS<b style="color:var(--pass)">${tr.pass}</b></div><div>WARN<b style="color:var(--warn)">${tr.warn}</b></div><div>FAIL<b style="color:var(--fail)">${tr.fail}</b></div><div>Loại<b>${esc(tr.type)}</b></div></div>`;
      A.log(`Kiểm tra rig lại: ${tr.score} điểm (${tr.pass} PASS / ${tr.warn} WARN / ${tr.fail} FAIL)`);
    } catch (e) { $('i2RigOut').innerHTML = '<div class="note">Chạy kiểm tra rig lỗi: ' + esc(e.message) + '</div>'; }
  };
  $('i2Demo').onclick = async () => {
    if (busy) return;
    const K = A.SKELAI;
    if (!K || typeof K.stripRig !== 'function') { showErr('Thiếu module Skeleton AI (SKELAI) — tải lại trang rồi thử lại.'); return; }
    busy = true; hideErr(); $('i2RigOut').innerHTML = '';
    setProg(0, 'Lấy mẫu hòa thượng rồi bỏ xương…', null); A.status('Đang tạo mẫu chưa rig…');
    try {
      const monk = A.monkScene();
      if (!monk) throw new Error('Trang không có mẫu hòa thượng nhúng sẵn.');
      const bare = K.stripRig(monk);
      const r = await IM2.handleUnrigged(bare, null, []);
      r.summary.fileName = 'hoathuong2 (mẫu trong trang, đã bỏ xương)';
      current = { sc: bare, summary: r.summary };
      setProg(100, 'Đã tạo mẫu chưa rig — bấm “Rig ngay” để AI tạo xương lại', null);
      A.status('Đã tạo mẫu chưa rig');
      renderSummary(r.summary, r.shown);
    } catch (e) { setProg(0, 'Lỗi tạo mẫu.', null); showErr(e.message); A.log('Tạo mẫu chưa rig lỗi:', e.message); }
    finally { busy = false; }
  };
  $('i2Self').onclick = async () => {
    $('i2SelfOut').textContent = 'Đang chạy…'; $('i2SelfTable').innerHTML = '';
    try {
      const rows = [];
      const mk = (g, n, s, v, d) => ({ group: g, name: n, status: s, value: String(v), detail: d || '' });
      const s = await IM2.runTests(rows, mk);
      $('i2SelfOut').textContent = `${s.pass} PASS / ${s.fail} FAIL`;
      $('i2SelfTable').innerHTML = '<table><tr><th>Hàng</th><th>Kết quả</th><th>Giá trị</th></tr>' +
        rows.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.status)}</td><td>${esc(r.value)}${r.detail ? '<br><span class="mono">' + esc(r.detail) + '</span>' : ''}</td></tr>`).join('') + '</table>';
      A.status(`Tự kiểm AJ: ${s.pass} PASS / ${s.fail} FAIL`);
      A.log(`Tự kiểm AJ: ${s.pass} PASS / ${s.fail} FAIL`);
    } catch (e) { $('i2SelfOut').textContent = 'Lỗi: ' + e.message; A.log('Tự kiểm AJ lỗi:', e.message); }
  };
  // API cho tích hợp (xem INTEGRATION-A.md mục c): tab "Nhập file" (37) sau khi
  // IMPORT.importFile trả về { unrigged:true } sẽ gọi hàm này để pane này hiện
  // tóm tắt + bật nút Rig, thay vì 37 tự vẽ (summary của IMPORT2 không khớp
  // dạng renderResult của 37: clips là tên, không có rolesFound/rigType).
  A.IMPORT2UI = { showUnriggedResult(r) {
    if (!r || !r.summary) return;
    current = { sc: (r.sc || S.target), summary: r.summary };
    hideErr(); renderSummary(r.summary, r.shown);
    setProg(100, 'Đã nhập file chưa rig — bấm “Rig ngay” để AI tạo xương', null);
  } };
})();
