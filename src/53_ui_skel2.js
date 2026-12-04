"use strict";
/* 53_ui_skel2.js — giao diện “🦴 Xương mở rộng” (Đội P), tạo tab + pane bằng JS,
   không sửa shell (mẫu 35_ui_rigcheck.js). IIFE chạy sau 12_ui.js, dùng A = window.BVHAPP.
   Nhãn xương vẽ bằng overlay div qua S.hooks + VIEW.project (mẫu 23_ui_parts.js).
   Mọi nút sửa (cân lại / rest / đổi tên) đều có hoàn tác qua SKEL2.undo. */
(() => {
  const A = window.BVHAPP; if (!A || !A.SKEL2) return;
  const S = A.S, K = A.SKEL2, $ = id => document.getElementById(id);
  if ($('p-skel2')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;
  const TS = () => S.target, TI = () => S.targetItem;
  const need = () => { if (!TS()) { out('Chưa có rig — nạp nhân vật / mở file GLB/FBX trước.'); return false; } return true; };
  const out = h => { const el = $('sk2Out'); if (el) el.innerHTML = h; };

  const btn = document.createElement('button');
  btn.dataset.t = 'skel2'; btn.textContent = '🦴 Xương mở rộng';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-skel2';
  pane.innerHTML = `
  <h3>🦴 Skeleton mở rộng — hiển thị + quản lý xương</h3>
  <div class="note">Tab này chỉ đổi những gì bạn bấm ở đây; không đổi hành vi mặc định của trang. Đổi tên xương thì an toàn (tên không phải key của track animation). <b>Không sắp xếp lại thứ tự node</b> — cây bên dưới chỉ sắp xếp thứ tự hiển thị. Các nút sửa (cân lại / tư thế nghỉ / đổi tên) đều có hoàn tác.</div>
  <div class="row"><button class="btn sec" id="sk2Undo">↩ Hoàn tác (<span id="sk2UndoN">0</span>)</button><span class="mono" id="sk2RigName"></span></div>

  <h3>0 · 🤖 Auto Gen Rig — tạo rig đầy đủ 1 bấm</h3>
  <div class="note">Bấm 1 lần: Skeleton AI tạo xương + gắn da → Auto Gen Controls tạo control + chuỗi IK + cực → chạy bộ test rig và báo kết quả. Dùng chung engine với tab “🤖 Skeleton AI” và “Auto Gen Controls AI” (chỉ gọi API, không sửa 2 engine đó). Có hoàn tác bằng nút bên dưới. Nếu Skeleton AI chặn vì khớp tin cậy thấp thì DỪNG ở bước xem trước, không tự chốt lén.</div>
  <div id="sk2AgMode" style="display:none">
    <div class="note">Nhân vật <b>đã có rig</b> — chọn 1 trong 2 rồi bấm lại nút Auto Gen Rig:</div>
    <div class="row"><label><input type="radio" name="sk2AgMode" value="ctrl" checked> Chỉ thêm control lên rig hiện có (giữ nguyên xương + da)</label></div>
    <div class="row"><label><input type="radio" name="sk2AgMode" value="regen"> Tạo lại từ đầu (xóa rig cũ → xương + da + control mới)</label></div>
  </div>
  <div class="row"><button class="btn" id="sk2AutoGen">🤖 Auto Gen Rig (xương + da + control)</button>
    <button class="btn sec" id="sk2AutoGenUndo" disabled>↩ Hoàn tác Auto Gen Rig</button>
    <button class="btn" id="sk2RigifyAll">🤖 Auto Gen Rig Anything with Rigify</button>
    <button class="btn sec" id="sk2RigifyUndo" disabled>↩ Hoàn tác Rigify</button></div>
  <div class="row" id="sk2AgProgRow" style="display:none;align-items:center;gap:8px">
    <div style="flex:1;height:10px;background:rgba(128,128,128,.35);border-radius:5px;overflow:hidden"><div id="sk2AgBar" style="height:100%;width:0%;background:#4a90d9"></div></div>
    <span class="mono" id="sk2AgPct">0%</span>
    <button class="btn sec" id="sk2AgCancel">✕ Hủy</button></div>
  <div class="mono" id="sk2AgStatus"></div>
  <div id="sk2AgGate"></div>
  <div id="sk2AutoGenOut"></div>

  <h3>1 · Hiển thị xương</h3>
  <div class="row"><label><input type="checkbox" id="sk2Show" checked> Hiện xương</label>
    <label><input type="checkbox" id="sk2Labels"> Nhãn tên trên viewport</label>
    <label><input type="checkbox" id="sk2Dots" checked> Chấm khớp</label></div>
  <div class="row"><label>Cỡ xương</label><input type="range" id="sk2Size" min="0.5" max="2" step="0.1" value="1" style="flex:1"><span class="mono" id="sk2SizeV">×1.0</span></div>
  <div class="note">Cỡ xương hôm nay chỉ lưu vào <span class="mono">VIEW.opts.boneScale</span> — cần đội tích hợp nối hook H2 vào render mới thấy đổi (xem mục Hook cuối tab).</div>
  <div class="row"><label>Hình xương</label><select id="sk2Style" style="flex:1">
    <option value="octa">Bát diện (mặc định)</option><option value="line">Thanh</option><option value="box">Hộp (hôm nay vẽ tạm bằng thanh — chờ hook H4)</option></select></div>
  <div class="row"><label>Màu xương</label><select id="sk2Color" style="flex:1">
    <option value="side">Theo bên (trái xanh / phải cam)</option><option value="role">Theo vai trò / bộ phận</option><option value="part">Theo bộ phận (PARTS)</option></select></div>
  <div class="note">Màu "theo vai trò" ghi đè <span class="mono">_partCol</span> nên mesh cũng đổi màu theo — cần hook H3 để tách riêng.</div>
  <div class="row" id="sk2Regions" style="flex-wrap:wrap"></div>
  <div class="row"><button class="btn sec" id="sk2ShowAll">Hiện tất cả xương</button></div>

  <h3>2 · Cây phân cấp xương</h3>
  <div class="row"><input type="text" id="sk2Search" placeholder="Tìm xương… (tên hoặc vai trò, vd: LeftArm / tay trái)" style="flex:1"></div>
  <div class="row"><button class="btn sec" id="sk2Expand">Mở hết nhánh</button><button class="btn sec" id="sk2Collapse">Thu hết nhánh</button>
    <span class="mono" id="sk2TreeN"></span></div>
  <div id="sk2Tree" class="mono" style="max-height:300px;overflow:auto;white-space:pre-wrap"></div>
  <div id="sk2Info" style="margin-top:6px"></div>

  <h3>3 · Kiểm đối xứng xương</h3>
  <div class="row"><button class="btn" id="sk2Sym">Đo đối xứng trái/phải</button>
    <label>Lấy bên</label><select id="sk2SymFrom"><option value="L">Trái làm chuẩn</option><option value="R">Phải làm chuẩn</option></select>
    <button class="btn warn" id="sk2Balance">Cân lại (có hoàn tác)</button></div>
  <div id="sk2SymOut"></div>

  <h3>4 · Thống kê xương</h3>
  <div class="row"><button class="btn" id="sk2Stats">Tính thống kê</button></div>
  <div id="sk2StatsOut"></div>

  <h3>5 · Mẫu xương</h3>
  <div class="row"><select id="sk2Tpl" style="flex:1"></select><button class="btn" id="sk2TplCmp">Đối chiếu với rig đang nạp</button></div>
  <div id="sk2TplOut"></div>
  <div class="row"><input type="text" id="sk2TplName" placeholder="Tên mẫu tự tạo (lưu local)" style="flex:1"><button class="btn sec" id="sk2TplSave">Lưu mẫu từ rig đang nạp</button></div>

  <h3>6 · So sánh xương nguồn ↔ đích</h3>
  <div class="row"><label>Nguồn</label><select id="sk2CmpSrc" style="flex:1"></select><button class="btn" id="sk2Cmp">So sánh</button></div>
  <div class="note">Nguồn = rig của clip đang giải (<span class="mono">S.animSrc</span>) nếu có, không thì rig mẫu theo preset.</div>
  <div id="sk2CmpOut"></div>

  <h3>7 · Sửa tư thế nghỉ (T/A-pose)</h3>
  <div class="row"><label>Tư thế</label><select id="sk2Pose"><option value="T">T-pose (tay ngang 90°)</option><option value="A">A-pose (tay 45°)</option></select>
    <label>Chuỗi</label><select id="sk2Chain"><option value="arms">Cả 2 tay</option><option value="arm_L">Tay trái</option><option value="arm_R">Tay phải</option></select>
    <button class="btn" id="sk2PoseGo">Áp dụng</button></div>
  <div class="row"><button class="btn sec" id="sk2PoseOrig">Về tư thế nghỉ gốc</button><span class="mono" id="sk2ArmAng"></span></div>

  <h3>8 · Đổi tên xương hàng loạt</h3>
  <div class="row"><label>Tìm</label><input type="text" id="sk2Find" value="mixamorig:" style="flex:1"><label>Thay bằng</label><input type="text" id="sk2Repl" style="flex:1"></div>
  <div class="row"><label>Thêm tiền tố</label><input type="text" id="sk2Prefix" style="flex:1"><label>Bỏ tiền tố</label><input type="text" id="sk2Strip" style="flex:1"></div>
  <div class="row"><label>Đánh số lại</label><input type="text" id="sk2RenPre" placeholder="Tiền tố, vd: Bone_" style="flex:1"><input type="number" id="sk2RenStart" value="1" style="width:64px"><button class="btn sec" id="sk2RenGo">Xem trước đánh số</button></div>
  <div class="row"><button class="btn" id="sk2RnPrev">Xem trước danh sách đổi</button><button class="btn warn" id="sk2RnApply">Áp dụng đổi tên</button></div>
  <div id="sk2RnOut" style="max-height:260px;overflow:auto"></div>

  <h3>Kiểm thử nhanh (SKEL2.selfCheck)</h3>
  <div class="row"><button class="btn sec" id="sk2Self">Chạy tự kiểm</button><span class="mono" id="sk2SelfOut"></span></div>

  <h3>Hook cần đội tích hợp thêm</h3>
  <div id="sk2Hooks"></div>
  <div id="sk2Out" style="margin-top:8px"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ================= trạng thái UI ================= */
  const collapsed = new Set();   // idx của nhánh đang thu gọn
  let lastPreview = null, lastOps = null;
  const updUndo = () => { $('sk2UndoN').textContent = TS() ? K.undoDepth(TS()) : 0;
    $('sk2RigName').textContent = TS() ? (TS().name || '') + ' · ' + TS().joints.length + ' xương' : ''; };

  /* ================= 1. hiển thị ================= */
  function syncDisplayUI() {
    const d = K.getDisplay();
    $('sk2Show').checked = d.visible; $('sk2Size').value = d.boneScale; $('sk2SizeV').textContent = '×' + (+d.boneScale).toFixed(1);
    $('sk2Style').value = d.boneStyle; $('sk2Labels').checked = d.labels; $('sk2Color').value = d.colorMode;
    $('sk2Dots').checked = !!(VIEW && VIEW.opts.jointDots);
    $('sk2Regions').innerHTML = K.REGIONS.map(r => `<label style="margin-right:10px"><input type="checkbox" data-region="${r.id}" ${d.hiddenRegions.includes(r.id) ? '' : 'checked'}> ${esc(r.label)}</label>`).join('');
  }
  $('sk2Show').onchange = () => { K.setDisplay({ visible: $('sk2Show').checked }); };
  $('sk2Size').oninput = () => { $('sk2SizeV').textContent = '×' + (+$('sk2Size').value).toFixed(1); K.setDisplay({ boneScale: +$('sk2Size').value }); };
  $('sk2Style').onchange = () => { K.setDisplay({ boneStyle: $('sk2Style').value }); };
  $('sk2Color').onchange = () => { if (!need()) return; K.setDisplay(TS(), { colorMode: $('sk2Color').value }); updUndo(); };
  $('sk2Labels').onchange = () => { K.setDisplay({ labels: $('sk2Labels').checked }); };
  $('sk2Dots').onchange = () => { if (VIEW) VIEW.opts.jointDots = $('sk2Dots').checked; };
  $('sk2Regions').addEventListener('change', e => { const r = e.target.dataset.region; if (!r || !need()) return;
    K.hideRegion(TS(), r, !e.target.checked); });
  $('sk2ShowAll').onclick = () => { if (!need()) return; K.showAll(TS()); syncDisplayUI(); out('Đã hiện tất cả xương.'); };
  $('sk2Undo').onclick = () => { if (!need()) return; const r = K.undo(TS()); out(r.ok ? r.detail : r.detail); refreshAll(); };

  /* ================= 0. Auto Gen Rig (Đội Q, v8) =================
     Luồng 1 bấm, dùng chung engine (CHỈ GỌI API, không sửa file engine):
     • chưa có rig → SKELAI.preview (cổng chặn) → SKELAI.commit (xương + gắn da)
       → setTarget(rig mới) → AUTOGEN.autoGen (control + IK + cực)
       → RIGCHECK.runRigTests (báo điểm).
     • đã có rig → user chọn trước: chỉ thêm control (AUTOGEN trên rig hiện có,
       có đo test trước/sau) hay tạo lại từ đầu (SKELAI.commit trên rig cũ —
       commit tự dựng scene mới từ mesh, rig cũ không bị xóa lén mà nằm trong
       stack hoàn tác của SKELAI).
     Cổng chặn SKELAI: preview/commit trả {blocked:true} → DỪNG, hiện panel đỏ
     liệt kê khớp chặn + nút mở tab Skeleton AI để xác nhận từng khớp; KHÔNG
     truyền forceLow, KHÔNG tự chốt. Xác nhận chỉ sống trong tab Skeleton AI
     (closure riêng) nên sau khi chốt xương ở đó, user quay lại đây chọn
     "chỉ thêm control" để thêm control + chạy test — panel chặn ghi rõ 2 bước này.
     Hủy: nút ✕ Hủy chỉ có tác dụng ở điểm dừng giữa các bước (commit/bind là
     đồng bộ nên không hủy được giữa chừng); hủy sau khi đã tạo xương thì rig
     mới đã tạo nhưng chưa áp dụng / chưa thêm control — vẫn hoàn tác được.
     Hoàn tác (nút ↩ Hoàn tác Auto Gen Rig):
     • tạo lại → SKELAI.undo() trả scene cũ + setTarget(sc cũ), kiểm lại số
       khớp/mesh khớp với lúc trước khi chạy.
     • chỉ thêm control → AUTOGEN.undo(sc) khôi phục limits/live đã chụp trước.
     • SKEL2.pushUndo chụp trạng thái scene nguồn TRƯỚC khi đổi (bản ghi phụ
       trong stack hoàn tác chung); KHÔNG gọi SKEL2.undo() ở đây vì stack đó
       là LIFO chung — pop mù sẽ hoàn tác nhầm thao tác khác mới hơn. */
  const ag = { running: false, cancel: false, t0: 0, last: null, modeShown: false };
  const agTick = () => new Promise(r => setTimeout(r, 30));
  const agElapsed = () => ((performance.now() - ag.t0) / 1000).toFixed(1) + ' s';
  function agProg(pct, step) {
    $('sk2AgProgRow').style.display = '';
    $('sk2AgBar').style.width = pct + '%';
    $('sk2AgPct').textContent = pct + '%';
    $('sk2AgStatus').textContent = step + ' · ' + agElapsed();
  }
  const agHasRig = sc => !!(sc && sc.joints && sc.joints.length);
  function agRenderGate(blocked, plan) {
    const rows = (blocked || []).map(b => {
      const name = typeof b === 'string' ? b : b.name;
      const conf = (b && b.conf != null) ? b.conf : (plan && plan.jointConf ? plan.jointConf[name] : null);
      const part = (b && b.part) || '';
      return '⛔ ' + name + ' — tin cậy ' + (conf != null ? conf + '%' : '?') + (part ? ' (' + part + ')' : '');
    });
    $('sk2AgGate').innerHTML = `<div class="bad"><b>Chốt xương AI bị chặn:</b> ${blocked.length} khớp tay/chân tin cậy &lt;50% chưa được xác nhận — đã DỪNG, chưa tạo xương mới, rig cũ giữ nguyên.<br>${rows.map(esc).join('<br>')}<br><b>Cách hoàn thành (không tự chốt lén):</b> 1) Mở tab “🤖 Skeleton AI”, tick xác nhận từng khớp trong panel đỏ rồi bấm “Chốt xương AI” ở đó để tạo xương + gắn da. 2) Quay lại đây, bấm Auto Gen Rig → chọn “Chỉ thêm control” để thêm control + chạy bộ test rig.</div>
      <div class="row"><button class="btn" id="sk2AgOpenSkelai">Mở tab Skeleton AI để xác nhận</button></div>`;
    const b = $('sk2AgOpenSkelai');
    if (b) b.onclick = () => { const t = document.querySelector('button[data-t="skelai"]'); if (t) t.click(); else out('Không tìm thấy tab Skeleton AI.'); };
  }
  function agChainSummary(genRes) {
    if (!genRes || !genRes.chains) return 'không có chuỗi nào';
    const byKind = {};
    for (const c of genRes.chains) byKind[c.kind] = (byKind[c.kind] || 0) + 1;
    const poles = genRes.chains.filter(c => c.pole).length;
    const names = { arm: 'tay', leg: 'chân', finger: 'ngón tay', toe: 'ngón chân', spine: 'cột sống', neck: 'cổ/đầu' };
    return genRes.chains.length + ' chuỗi (' + Object.entries(byKind).map(([k, v]) => (names[k] || k) + ' ×' + v).join(', ') +
      ') · ' + poles + ' cực đã tính · giới hạn khớp ' + (genRes.limitsSet || 0) + ' · IK sống ' + (genRes.liveAdded || 0) +
      ((genRes.liveMiss && genRes.liveMiss.length) ? ' · lỗi IK: ' + genRes.liveMiss.map(esc).join('; ') : '') +
      ((genRes.skipped && genRes.skipped.length) ? '<br>Bỏ qua: ' + genRes.skipped.map(s => esc(s.chain + ' — ' + s.reason)).join('; ') : '');
  }
  function agRenderResult(L) {
    const t = L.testRes, tb = L.testBefore;
    const lowLeft = L.commitRes ? L.commitRes.lowJoints.map(n => '⚠ ' + n + ' — ' + (L.commitRes.jointConf[n] ?? 0) + '%').join('<br>') || 'không có'
      : (L.newSc._skelaiLow && L.newSc._skelaiLow.length ? L.newSc._skelaiLow.map(j => '⚠ ' + esc(L.newSc.nodes[j].name) + ' — ' + (L.newSc._skelaiConf ? (L.newSc._skelaiConf[L.newSc.nodes[j].name] ?? 0) : 0) + '%').join('<br>') : 'không có');
    const fails = t && t.ok && t.results ? t.results.filter(r => r.status === 'FAIL') : [];
    $('sk2AutoGenOut').innerHTML = `<table>
      <tr><th>Chế độ</th><td>${L.mode === 'regen' ? 'Tạo lại từ đầu (xương + da + control mới)' : 'Chỉ thêm control lên rig hiện có'}</td></tr>
      <tr><th>Xương</th><td>${L.before.joints} → <b>${L.newSc.joints.length} khớp</b> · ${L.newSc.meshes.length} mesh · ${esc(L.newSc.name || '')}</td></tr>
      ${L.commitRes ? `<tr><th>Gắn da</th><td>${L.commitRes.bindErr ? '<span class="bad">lỗi gắn da: ' + esc(L.commitRes.bindErr) + '</span>' : (L.commitRes.weight ? (L.commitRes.weight.verts - L.commitRes.weight.unweighted) + '/' + L.commitRes.weight.verts + ' đỉnh có weight · chưa weight ' + L.commitRes.weight.unweighted + ' · sai số tổng ' + L.commitRes.weight.sumErr : 'không đo được weight')}</td></tr>` : ''}
      <tr><th>Control</th><td>${L.genRes ? agChainSummary(L.genRes) : '<span class="bad">tạo control thất bại — rig vẫn giữ, xem log trên</span>'}</td></tr>
      <tr><th>Test rig</th><td>${tb ? `trước: ${tb.pass} PASS / ${tb.warn} WARN / ${tb.fail} FAIL (điểm ${tb.score}) → ` : 'trước: chưa có rig nên không đo được → '}<b>sau: ${t ? t.pass + ' PASS / ' + t.warn + ' WARN / ' + t.fail + ' FAIL (điểm ' + t.score + ')' : 'không chạy được'}</b>${fails.length ? '<br><span class="bad">FAIL: ' + fails.slice(0, 10).map(f => esc(f.id + ' — ' + f.detail)).join('<br>') + '</span>' : ''}</td></tr>
      <tr><th>Khớp tin cậy thấp còn lại</th><td>${lowLeft}</td></tr>
      <tr><th>Thời gian</th><td>${L.secs} · hoàn tác được bằng nút “↩ Hoàn tác Auto Gen Rig”</td></tr></table>`;
  }
  $('sk2AgCancel').onclick = () => { if (ag.running) { ag.cancel = true; $('sk2AgCancel').disabled = true; $('sk2AgStatus').textContent += ' · đang hủy ở điểm dừng tiếp theo…'; } };
  $('sk2AutoGen').onclick = async () => {
    if (ag.running) return;
    const KAI = A.SKELAI, AG = A.AUTOGEN, RC = A.RIGCHECK;
    if (!KAI || !AG || !RC) { out('Chưa nạp đủ engine: ' + ['SKELAI', 'AUTOGEN', 'RIGCHECK'].filter((n, i) => ![KAI, AG, RC][i]).join(', ') + ' — tải lại trang rồi thử lại.'); return; }
    const sc0 = TS();
    if (!sc0) { out('Chưa có mesh/rig — nạp nhân vật trước (tab Import / mở file GLB/FBX).'); return; }
    if (!sc0.meshes || !sc0.meshes.length) { out('Nhân vật chưa có mesh — nạp file GLB/FBX có mesh trước.'); return; }
    const rigged = agHasRig(sc0);
    if (rigged && !ag.modeShown) {
      $('sk2AgMode').style.display = ''; ag.modeShown = true;
      $('sk2AutoGenOut').innerHTML = '<div class="note">Nhân vật đã có ' + sc0.joints.length + ' khớp — chọn chế độ ở trên rồi bấm lại “🤖 Auto Gen Rig”. Mặc định: chỉ thêm control (giữ nguyên xương + da).</div>';
      return;
    }
    const mode = rigged ? ((document.querySelector('input[name="sk2AgMode"]:checked') || {}).value || 'ctrl') : 'regen';
    ag.running = true; ag.cancel = false; ag.t0 = performance.now();
    $('sk2AutoGen').disabled = true; $('sk2AgCancel').disabled = false;
    $('sk2AgGate').innerHTML = ''; $('sk2AutoGenOut').innerHTML = '';
    $('sk2AgBar').style.width = '0%'; $('sk2AgPct').textContent = '0%';
    const before = { joints: sc0.joints.length, meshes: sc0.meshes.length, name: sc0.name || '', autogen: AG.isApplied(sc0), skelai: !!sc0._skelai };
    let newSc = sc0, commitRes = null, genRes = null, testRes = null, testBefore = null;
    const step = async (pct, label) => { agProg(pct, label); await agTick(); if (ag.cancel) throw { cancelled: true, at: label }; };
    try {
      if (mode === 'ctrl') {
        testBefore = RC.runRigTests(sc0);
        await step(10, 'Bước 1/3 · Đo test rig trước: ' + testBefore.pass + ' PASS / ' + testBefore.fail + ' FAIL (điểm ' + testBefore.score + ')');
        K.pushUndo(sc0, 'Auto Gen Rig (chỉ thêm control)');
        await step(30, 'Bước 2/3 · Tạo control + chuỗi IK + cực…');
        genRes = AG.autoGen(sc0, {});
        if (!genRes || !genRes.ok) throw new Error('Tạo control thất bại: ' + ((genRes && genRes.missing || []).join('; ') || 'không rõ lý do'));
      } else {
        await step(10, 'Bước 1/5 · Phân tích mesh (Skeleton AI xem trước)…');
        const plan = KAI.preview(sc0, {});
        if (!plan || !plan.ok) throw new Error('Phân tích mesh thất bại: ' + ((plan && plan.missing || []).join('; ') || 'không rõ lý do'));
        const blocked = (plan.gate && plan.gate.blockedBy) || [];
        if (blocked.length) { agRenderGate(blocked, plan); throw { blocked: true }; }
        K.pushUndo(sc0, 'Auto Gen Rig — trước khi tạo rig mới');
        await step(30, 'Bước 2/5 · Tạo xương + gắn da (Skeleton AI)…');
        commitRes = KAI.commit(sc0, {});
        if (commitRes && commitRes.blocked) { agRenderGate(commitRes.lowJoints || [], null); throw { blocked: true }; }
        if (!commitRes || !commitRes.ok) throw new Error('Tạo xương thất bại: ' + ((commitRes && commitRes.missing || []).join('; ') || 'không rõ lý do'));
        newSc = commitRes.sc;
        await step(55, 'Bước 3/5 · Đặt rig mới làm target…');
        await A.setTarget(newSc);
        await step(70, 'Bước 4/5 · Tạo control + chuỗi IK + cực…');
        genRes = AG.autoGen(newSc, {});
        if (!genRes || !genRes.ok) A.log('Auto Gen Rig: tạo control thất bại: ' + ((genRes && genRes.missing || []).join('; ') || 'không rõ') + ' — rig mới vẫn giữ');
      }
      await step(90, 'Bước 5/5 · Chạy bộ test rig…');
      testRes = RC.runRigTests(newSc);
      agProg(100, 'Xong');
      const L = { mode, sc: sc0, newSc, before, commitRes, genRes, testRes, testBefore, secs: agElapsed() };
      ag.last = L;
      $('sk2AutoGenUndo').disabled = false;
      agRenderResult(L);
      A.status('Auto Gen Rig xong: ' + newSc.joints.length + ' khớp · test rig điểm ' + (testRes ? testRes.score : '?'));
      A.log('Auto Gen Rig (' + mode + '): ' + before.joints + ' → ' + newSc.joints.length + ' khớp, test ' + (testRes ? testRes.pass + '/' + testRes.warn + '/' + testRes.fail + ' điểm ' + testRes.score : '?'));
      refreshAll();
    } catch (e) {
      if (e && e.blocked) {
        agProg(10, 'Đã dừng: cổng chặn Skeleton AI');
        A.status('Auto Gen Rig dừng: cổng chặn Skeleton AI — mở tab Skeleton AI để xác nhận từng khớp.');
      } else if (e && e.cancelled) {
        const made = commitRes && commitRes.ok;
        if (made) { // rig mới đã tạo (có thể chưa áp dụng / chưa thêm control) — vẫn hoàn tác được
          ag.last = { mode, sc: sc0, newSc, before, commitRes, genRes, testRes, testBefore, secs: agElapsed() };
          $('sk2AutoGenUndo').disabled = false;
        }
        agProg(made ? 55 : 10, 'Đã hủy ở: ' + e.at);
        $('sk2AutoGenOut').innerHTML = '<div class="note">Đã hủy ở bước “' + esc(e.at) + '”. ' +
          (made ? 'Rig mới đã tạo' + (newSc === sc0 ? ' nhưng chưa áp dụng làm target' : ' và đã áp dụng') + ' — bấm “↩ Hoàn tác Auto Gen Rig” để về mesh/rig cũ.' : 'Chưa đổi gì — rig cũ giữ nguyên.') + '</div>';
        A.status('Auto Gen Rig đã hủy.');
      } else {
        agProg(0, 'Lỗi');
        out('Auto Gen Rig lỗi: ' + esc(e && e.message || e));
        A.log('Auto Gen Rig lỗi:', e && e.message || e);
      }
    } finally {
      ag.running = false; $('sk2AutoGen').disabled = false; $('sk2AgCancel').disabled = true;
    }
  };
  $('sk2AutoGenUndo').onclick = async () => {
    const L = ag.last;
    if (!L) { out('Chưa có lần Auto Gen Rig nào để hoàn tác.'); return; }
    if (TS() !== L.newSc) { out('Target đã đổi sang rig khác sau lần Auto Gen Rig — không hoàn tác được nữa (tránh hoàn tác nhầm).'); return; }
    try {
      if (L.mode === 'regen') {
        const r = A.SKELAI.undo();
        if (!r.ok) { out('Hoàn tác thất bại: ' + (r.missing || []).join('; ')); return; }
        await A.setTarget(r.sc);
        const okBack = r.sc === L.sc && r.sc.joints.length === L.before.joints && r.sc.meshes.length === L.before.meshes;
        ag.last = null; $('sk2AutoGenUndo').disabled = true;
        $('sk2AutoGenOut').innerHTML = '<div class="note">Đã hoàn tác Auto Gen Rig (tạo lại): về ' + esc(r.sc.name || '') + ' — ' + r.sc.joints.length + ' khớp / ' + r.sc.meshes.length + ' mesh' +
          (okBack ? ' — khớp đúng số khớp/mesh lúc trước khi chạy ✓' : ' — ⚠ số khớp/mesh KHÁC lúc trước khi chạy (trước: ' + L.before.joints + ' khớp/' + L.before.meshes + ' mesh)') + '.</div>';
        A.status('Đã hoàn tác Auto Gen Rig: ' + r.label);
      } else {
        const r = A.AUTOGEN.undo(TS());
        if (!r.ok) { out('Hoàn tác thất bại: ' + (r.missing || []).join('; ')); return; }
        const stillApplied = A.AUTOGEN.isApplied(TS());
        ag.last = null; $('sk2AutoGenUndo').disabled = true;
        $('sk2AutoGenOut').innerHTML = '<div class="note">Đã hoàn tác Auto Gen Rig (chỉ control): control đã gỡ' +
          (r.restored ? ' — giới hạn khớp về ' + r.restored.limits + ', IK sống về ' + r.restored.live : '') +
          (stillApplied ? ' — ⚠ AUTOGEN vẫn báo đã áp dụng, kiểm lại!' : ' ✓') + ' · xương giữ nguyên ' + TS().joints.length + ' khớp.</div>';
        A.status('Đã hoàn tác Auto Gen Rig (control).');
      }
      refreshAll();
    } catch (e) { out('Hoàn tác lỗi: ' + esc(e.message)); }
  };

  /* ================= 0b. Auto Gen Rig Anything with Rigify (Đội Rigify, v8) ============
     Dùng chung engine RIGIFY.autoGenAll (1 nút trọn quy trình: phân tích → meta-rig →
     rig type → Generate → kiểm tra rig). Tái dùng hàng tiến trình + nút ✕ Hủy của mục 0
     (agProg/agTick/ag.cancel — đặt ag.running=true trong lúc chạy để nút Hủy hiện có
     hoạt động và 2 luồng không chạy chồng). Hoàn tác riêng (nút ↩ Hoàn tác Rigify):
     RIGIFY.undoAutoGen — rig mới từ SKELAI → SKELAI.undo(), chỉ thêm control → khôi
     phục snapshot rigify/shapes. */
  let rfLast = null;
  $('sk2RigifyAll').onclick = async () => {
    if (ag.running) return;
    const RF = A.RIGIFY;
    if (!RF || typeof RF.autoGenAll !== 'function') { out('Chưa nạp module RIGIFY — tải lại trang rồi thử lại.'); return; }
    const sc0 = TS();
    if (!sc0) { out('Chưa có rig — nạp nhân vật / mở file GLB/FBX trước.'); return; }
    if (!sc0.meshes || !sc0.meshes.length) { out('Nhân vật chưa có mesh — nạp file GLB/FBX có mesh trước.'); return; }
    ag.running = true; ag.cancel = false; ag.t0 = performance.now();
    $('sk2AutoGen').disabled = true; $('sk2RigifyAll').disabled = true; $('sk2AgCancel').disabled = false; $('sk2RigifyUndo').disabled = true;
    $('sk2AgGate').innerHTML = ''; $('sk2AutoGenOut').innerHTML = '';
    $('sk2AgBar').style.width = '0%'; $('sk2AgPct').textContent = '0%';
    const eta = (pct, ms) => pct > 3 ? ' · còn ~' + Math.max(0, ms * (100 - pct) / pct / 1000).toFixed(0) + ' s' : '';
    try {
      const r = await RF.autoGenAll(sc0, {
        onProgress: p => agProg(p.pct, p.label + eta(p.pct, p.elapsedMs)),
        isCancelled: () => ag.cancel });
      await agTick();
      if (r.cancelled) {
        agProg(0, 'Đã hủy ở: ' + r.at);
        $('sk2AutoGenOut').innerHTML = '<div class="note">Đã hủy Auto Gen Rig Anything ở bước “' + esc(r.at) + '”. ' + (r.sc && r.sc !== sc0 ? 'Rig mới đã tạo nhưng chưa áp dụng — bấm “↩ Hoàn tác Rigify” để về mesh/rig cũ.' : 'Chưa đổi gì — rig cũ giữ nguyên.') + '</div>';
        if (r.sc && r.sc !== sc0) { rfLast = r; $('sk2RigifyUndo').disabled = false; }
        A.status('Auto Gen Rig Anything đã hủy.');
        return;
      }
      if (!r.ok) {
        agProg(0, 'Không hợp Rigify tự động');
        $('sk2AutoGenOut').innerHTML = '<div class="bad"><b>Không chạy được:</b> ' + esc(r.reason || 'không rõ lý do') + '<br><b>Gợi ý:</b> ' + esc(r.suggestion || '') + '</div>';
        A.status('Auto Gen Rig Anything: ' + (r.reason || 'không hợp'));
        return;
      }
      agProg(100, 'Xong');
      rfLast = r;
      if (r.sc !== sc0) await A.setTarget(r.sc);
      $('sk2RigifyUndo').disabled = false;
      const stepsHtml = (r.steps || []).map(s => `<tr><td>${esc(s.id)}</td><td>${esc(s.label)}</td><td>${s.status === 'done' ? '✓' : '✗'}</td></tr>`).join('');
      $('sk2AutoGenOut').innerHTML = `<table>
        <tr><th>Thể loại</th><td>${esc(r.bodyPlan || '?')} — ${esc(r.bodyDetail || '')}</td></tr>
        <tr><th>Meta-rig</th><td>preset ${esc(r.preset || '?')} · rig type: ${esc(Object.entries(r.types || {}).map(([k, v]) => k + ' ×' + v).join(', '))}</td></tr>
        <tr><th>Xương</th><td>${sc0.joints.length} → <b>${r.sc.joints.length} khớp</b> · ${esc(r.sc.name || '')}</td></tr>
        <tr><th>Đã tạo</th><td><b>${r.controls} control</b> · ${r.constraints} constraint · ${r.drivers} driver · ${r.missed && r.missed.length ? 'không map được: ' + esc(r.missed.slice(0, 6).join(', ')) : 'map đủ'}</td></tr>
        <tr><th>Test rig</th><td><b>${r.check.pass} PASS / ${r.check.fail} FAIL / ${r.check.warn} WARN / ${r.check.info} INFO (điểm ${r.check.score})</b></td></tr>
        <tr><th>Thời gian</th><td>${(r.ms / 1000).toFixed(1)} s · hoàn tác bằng nút “↩ Hoàn tác Rigify”</td></tr></table>
        <table><tr><th>Bước</th><th>Mô tả</th><th></th></tr>${stepsHtml}</table>`;
      A.status('Auto Gen Rig Anything xong: ' + r.controls + ' control · test rig điểm ' + r.check.score);
      A.log('Auto Gen Rig Anything (tab Xương): ' + r.bodyPlan + ' · ' + r.controls + ' control · test ' + r.check.pass + '/' + r.check.fail + ' điểm ' + r.check.score);
      refreshAll();
    } catch (e) {
      agProg(0, 'Lỗi');
      out('Auto Gen Rig Anything lỗi: ' + esc(e && e.message || e));
      A.log('Auto Gen Rig Anything lỗi:', e && e.message || e);
    } finally {
      ag.running = false; $('sk2AutoGen').disabled = false; $('sk2RigifyAll').disabled = false; $('sk2AgCancel').disabled = true;
    }
  };
  $('sk2RigifyUndo').onclick = async () => {
    const RF = A.RIGIFY, r = rfLast;
    if (!RF || !r) { out('Chưa có lần Auto Gen Rig Anything nào để hoàn tác.'); return; }
    const u = RF.undoAutoGen(r, TS());
    if (!u.ok) { out('Hoàn tác thất bại: ' + esc((u.missing || []).join('; '))); return; }
    if (u.sc && TS() !== u.sc) await A.setTarget(u.sc);
    rfLast = null; $('sk2RigifyUndo').disabled = true;
    $('sk2AutoGenOut').innerHTML = '<div class="note">' + esc(u.note || 'Đã hoàn tác.') + '</div>';
    A.status('Đã hoàn tác Auto Gen Rig Anything.');
    refreshAll();
  };

  /* ================= 2. cây xương ================= */
  function renderTree() {
    const sc = TS(); if (!sc) { $('sk2Tree').innerHTML = 'Chưa có rig.'; $('sk2TreeN').textContent = ''; return; }
    const q = $('sk2Search').value || '';
    const res = K.search(sc, q);
    const showSet = new Set(res.rows.map(r => r.idx));
    $('sk2TreeN').textContent = q ? `${res.matched.length}/${sc.nodes.length} khớp` : `${sc.nodes.length} nút · ${sc.joints.length} khớp`;
    const byParent = new Map();
    res.rows.forEach(r => { if (!byParent.has(r.parent)) byParent.set(r.parent, []); byParent.get(r.parent).push(r); });
    const lines = [];
    const walk = (r, prefix, last) => {
      const kids = (byParent.get(r.idx) || []).filter(k => showSet.has(k.idx));
      const hasKids = kids.length > 0, isCol = collapsed.has(r.idx);
      const tog = hasKids ? `<a href="#" data-tog="${r.idx}" style="text-decoration:none">${isCol ? '▸' : '▾'}</a> ` : '· ';
      const hid = K.getDisplay().hidden.includes(r.idx) ? ' <span style="color:var(--mut)">(ẩn)</span>' : '';
      const role = r.role ? ` <span style="color:var(--mut)">[${esc(r.roleVi || r.role)}]</span>` : '';
      lines.push(`${prefix}${last ? '└─' : '├─'}${tog}<a href="#" data-sel="${r.idx}">${esc(r.name)}</a>${role}${hid}`);
      if (hasKids && !isCol) kids.forEach((k, i) => walk(k, prefix + (last ? '   ' : '│  '), i === kids.length - 1));
    };
    (byParent.get(null) || res.rows.filter(r => r.parent == null)).forEach((r, i, a) => walk(r, '', i === a.length - 1));
    // nút mồ côi (nếu có) hiện ở cuối
    res.rows.filter(r => r.orphan).forEach(r => lines.push(`⚠ <a href="#" data-sel="${r.idx}">${esc(r.name)}</a> <span style="color:var(--mut)">[mồ côi]</span>`));
    $('sk2Tree').innerHTML = lines.join('<br>') || 'Không tìm thấy xương nào.';
  }
  $('sk2Tree').addEventListener('click', e => {
    e.preventDefault();
    const t = e.target.closest('a'); if (!t) return;
    if (t.dataset.tog != null) { const i = +t.dataset.tog; collapsed.has(i) ? collapsed.delete(i) : collapsed.add(i); renderTree(); return; }
    if (t.dataset.sel != null) { if (!need()) return; const info = K.selectBone(TS(), +t.dataset.sel); showInfo(info); }
  });
  function showInfo(info) {
    $('sk2Info').innerHTML = `<table><tr><th>Xương</th><td><b>${esc(info.name)}</b> (#${info.idx}${info.isJoint ? ', khớp số ' + info.jointNo : ', nút phụ'})</td></tr>
      <tr><th>Vai trò</th><td>${esc(info.roleVi)} <span class="mono">${esc(info.role || '')}</span></td></tr>
      <tr><th>Cha / con</th><td>${info.parent ? esc(info.parent) : '— (gốc)'} / ${info.children.length ? info.children.map(esc).join(', ') : '— (lá)'}</td></tr>
      <tr><th>Vị trí nghỉ</th><td class="mono">[${info.pos.join(', ')}] m</td></tr>
      <tr><th>Dài / góc với cha</th><td>${info.lenMm != null ? info.lenMm + ' mm (' + info.lenPctH + '% chiều cao)' : '—'} / ${info.angleDeg != null ? info.angleDeg + '°' : '—'}</td></tr>
      <tr><th>Vùng / bên / sâu</th><td>${esc(info.region)} / ${info.side || 'giữa'} / tầng ${info.depth}${info.hidden ? ' · <b>đang ẩn</b>' : ''}</td></tr></table>
      <div class="row"><button class="btn sec" id="sk2HideOne">${info.hidden ? 'Hiện lại xương này' : 'Ẩn xương này'}</button>
      <button class="btn sec" id="sk2FocusOne">Đưa camera tới</button></div>`;
    $('sk2HideOne').onclick = () => { K.hideBone(TS(), info.idx, !info.hidden); renderTree(); showInfo(K.boneInfo(TS(), info.idx)); };
    $('sk2FocusOne').onclick = () => { K.selectBone(TS(), info.idx); };
  }
  $('sk2Search').oninput = renderTree;
  $('sk2Expand').onclick = () => { collapsed.clear(); renderTree(); };
  $('sk2Collapse').onclick = () => { const sc = TS(); if (!sc) return; K.treeRows(sc).forEach(r => { if (r.children.length) collapsed.add(r.idx); }); renderTree(); };

  /* ================= 3. đối xứng ================= */
  $('sk2Sym').onclick = () => { if (!need()) return; const r = K.symmetryReport(TS());
    $('sk2SymOut').innerHTML = `<div class="note">${esc(r.summary)}</div>` +
      (r.pairs.length ? `<table><tr><th>Cặp</th><th>Trái</th><th>Phải</th><th>Lệch vị trí</th><th>Lệch dài</th><th>Mức</th></tr>` +
        r.pairs.map(p => `<tr><td>${esc(p.role)}</td><td>${esc(p.left)}</td><td>${esc(p.right)}</td><td>${p.posErrMm} mm (${p.posErrPctH}%)</td><td>${p.lenErrMm != null ? p.lenErrMm + ' mm' : '—'}</td><td>${p.level}</td></tr>`).join('') + '</table>' : '') +
      (r.weightErr && r.weightErr.err != null ? `<div class="note">Lệch weight soi gương (RIG.symmetryError): ${r.weightErr.err} trên ${r.weightErr.pairs} cặp đỉnh.</div>` : ''); };
  $('sk2Balance').onclick = () => { if (!need()) return; try { const r = K.balanceSymmetry(TS(), { from: $('sk2SymFrom').value });
      out(r.detail); $('sk2Sym').onclick(); refreshAll(); } catch (e) { out('Lỗi cân lại: ' + esc(e.message)); } };

  /* ================= 4. thống kê ================= */
  $('sk2Stats').onclick = () => { if (!need()) return; const st = K.stats(TS());
    $('sk2StatsOut').innerHTML = `<table>
      <tr><th>Rig</th><td>${esc(st.name)} · ${st.joints} khớp / ${st.nodes} nút / ${st.meshes} mesh · cao ${st.heightM} m · loại: ${esc(st.rigType || '—')}</td></tr>
      <tr><th>Độ sâu cây / khớp lá</th><td>sâu nhất ${st.maxDepth} tầng · ${st.leaves} khớp lá · ${st.fingers} khớp ngón tay</td></tr>
      <tr><th>Vai trò (21 khóa SK)</th><td>nhận ra ${st.rolesFound}/21 · thiếu ${st.missingCount}: ${st.missingRoles.length ? st.missingRoles.map(esc).join(', ') : 'không thiếu'}</td></tr>
      <tr><th>Khớp thừa (End)</th><td>${st.extraEndsCount}: ${st.extraEnds.map(esc).join(', ') || '—'}</td></tr>
      <tr><th>Xương dài 0 / rất ngắn</th><td>${st.zeroLenCount}: ${st.zeroLen.map(esc).join(', ') || '—'} · &lt;2 mm: ${st.tinyLen.map(esc).join(', ') || '—'}</td></tr>
      <tr><th>Tên trùng</th><td>${st.dupCount ? st.dupNames.map(d => esc(d.name) + ' ×' + d.count).join(', ') : 'không trùng'}</td></tr>
      <tr><th>Theo vùng</th><td>${Object.entries(st.perRegion).map(([k, v]) => esc(k) + ': ' + v).join(' · ')}</td></tr></table>`; };

  /* ================= 5. mẫu xương ================= */
  function fillTemplates() {
    $('sk2Tpl').innerHTML = K.templates().map(t => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join('');
    // Nguồn so sánh phải là rig thật (có vị trí xương), không phải danh sách tên mẫu
    $('sk2CmpSrc').innerHTML = `<option value="__animsrc__">Rig nguồn của clip đang giải (S.animSrc)</option>
      <option value="preset:mixamo">Rig Mixamo dựng sẵn (SK.buildSkeleton)</option>
      <option value="preset:tripo">Rig Tripo dựng sẵn (SK.buildSkeleton)</option>`;
  }
  $('sk2TplCmp').onclick = () => { if (!need()) return; const r = K.compareToTemplate(TS(), $('sk2Tpl').value);
    $('sk2TplOut').innerHTML = `<div class="note"><b>${esc(r.label)}</b> — ${esc(r.summary)}<br><i>${esc(r.note)}</i></div>` +
      (r.missing.length ? `<div>Thiếu so với mẫu: ${r.missing.map(esc).join(', ')}</div>` : '<div class="ok">Đủ hết khớp mẫu.</div>') +
      (r.extra.length ? `<div>Thừa so với mẫu: ${r.extra.map(esc).join(', ')}</div>` : ''); };
  $('sk2TplSave').onclick = () => { if (!need()) return; const name = $('sk2TplName').value.trim();
    try { const bones = K.treeRows(TS()).map(r => ({ name: r.name, parent: r.parent != null ? TS().nodes[r.parent].name : null }));
      const t = K.saveTemplate(name, bones); fillTemplates(); out(`Đã lưu mẫu "${esc(t.label)}" (${t.count} xương, lưu local).`); }
    catch (e) { out('Không lưu được mẫu: ' + esc(e.message)); } };

  /* ================= 6. so sánh nguồn ↔ đích ================= */
  $('sk2Cmp').onclick = () => { if (!need()) return; const v = $('sk2CmpSrc').value; let src = null;
    try {
      if (v === '__animsrc__') { src = S.animSrc; if (!src) { $('sk2CmpOut').innerHTML = 'Chưa có rig nguồn (S.animSrc rỗng) — chọn rig mẫu ở danh sách trên.'; return; } }
      else if (v.startsWith('preset:')) { const id = v.slice(7);
        src = id === 'mixamo' ? SK.buildSkeleton('mixamo', 1.78, false)
          : SK.buildSkeleton(id === 'tripo' ? 'tripo' : 'mixamo', 1.78, false); src.name = 'mẫu ' + id; }
      const r = K.compare(src, TS());
      $('sk2CmpOut').innerHTML = `<div class="note"><b>${esc(r.srcName)}</b> (${esc(r.srcType || '')}, ${r.srcJoints} khớp) ↔ <b>${esc(r.dstName)}</b> (${esc(r.dstType || '')}, ${r.dstJoints} khớp)<br>${esc(r.summary)}</div>` +
        `<table><tr><th>Vai trò</th><th>Nguồn</th><th>Đích</th><th>Kết quả</th></tr>` +
        r.both.map(x => `<tr><td>${esc(x.role)}</td><td>${esc(x.name)}</td><td>${esc(x.name)}</td><td class="ok">cả 2 có</td></tr>`).join('') +
        r.renamed.map(x => `<tr><td>${esc(x.role)}</td><td>${esc(x.src)}</td><td>${esc(x.dst)}</td><td>khác tên — gợi ý map</td></tr>`).join('') +
        r.onlySrc.map(x => `<tr><td>${esc(x.role)}</td><td>${esc(x.name)}</td><td>—</td><td>chỉ nguồn có</td></tr>`).join('') +
        r.onlyDst.map(x => `<tr><td>${esc(x.role)}</td><td>—</td><td>${esc(x.name)}</td><td>chỉ đích có</td></tr>`).join('') + '</table>';
    } catch (e) { $('sk2CmpOut').innerHTML = 'Lỗi so sánh: ' + esc(e.message); } };

  /* ================= 7. tư thế nghỉ ================= */
  const armAngText = () => { const sc = TS(); if (!sc) return ''; try { const l = K.armAngle(sc, 'L'), r = K.armAngle(sc, 'R');
      return 'Góc tay lúc nghỉ: trái ' + (l ? l.deg + '°' : '?') + ' · phải ' + (r ? r.deg + '°' : '?') + ' (90° = T, 45° = A)'; } catch (e) { return ''; } };
  $('sk2PoseGo').onclick = () => { if (!need()) return; try { const r = K.setRestPose(TS(), { pose: $('sk2Pose').value, chain: $('sk2Chain').value });
      out(r.detail); $('sk2ArmAng').textContent = armAngText(); refreshAll(); } catch (e) { out('Lỗi đặt tư thế nghỉ: ' + esc(e.message)); } };
  $('sk2PoseOrig').onclick = () => { if (!need()) return; const r = K.resetToOriginal(TS()); out(r.detail);
    $('sk2ArmAng').textContent = armAngText(); refreshAll(); };

  /* ================= 8. đổi tên ================= */
  const curOps = () => ({ find: $('sk2Find').value || undefined, replace: $('sk2Repl').value,
    prefix: $('sk2Prefix').value || undefined, stripPrefix: $('sk2Strip').value || undefined });
  const renderPreview = pv => {
    lastPreview = pv;
    $('sk2RnOut').innerHTML = `<div class="note">${esc(pv.summary)}</div>` +
      (pv.errors.length ? `<div class="bad">Lỗi (chặn áp dụng):<br>${pv.errors.slice(0, 10).map(e => esc(e.oldName) + ' → ' + esc(e.newName) + ': ' + esc(e.reason)).join('<br>')}</div>` : '') +
      (pv.changes.length ? `<table><tr><th>#</th><th>Tên cũ</th><th>Tên mới</th><th></th></tr>` +
        pv.changes.slice(0, 100).map(c => `<tr><td>${c.idx}</td><td>${esc(c.oldName)}</td><td>${esc(c.newName)}</td><td>${c.ok ? '<span class="ok">✓</span>' : '<span class="bad">✗ ' + esc(c.reason) + '</span>'}</td></tr>`).join('') + '</table>' +
        (pv.changes.length > 100 ? `<div class="note">…và ${pv.changes.length - 100} xương nữa.</div>` : '') : '');
  };
  $('sk2RnPrev').onclick = () => { if (!need()) return; try { lastOps = curOps(); renderPreview(K.previewRename(TS(), lastOps)); } catch (e) { out('Lỗi xem trước: ' + esc(e.message)); } };
  $('sk2RenGo').onclick = () => { if (!need()) return; const pre = $('sk2RenPre').value.trim();
    try { lastOps = { renumber: { prefix: pre || 'Bone_', start: +$('sk2RenStart').value || 1, pad: 2 } };
      renderPreview(K.previewRename(TS(), lastOps)); }
    catch (e) { out('Lỗi xem trước: ' + esc(e.message)); } };
  $('sk2RnApply').onclick = () => { if (!need()) return;
    try { const r = K.applyRename(TS(), lastOps || curOps()); out(r.detail); lastPreview = null; lastOps = null; $('sk2RnOut').innerHTML = ''; refreshAll(); }
    catch (e) { out('Không áp dụng được: ' + esc(e.message)); } };

  /* ================= tự kiểm + hooks ================= */
  $('sk2Self').onclick = () => { try { const r = K.selfCheck();
      $('sk2SelfOut').textContent = `${r.pass}/${r.total} PASS${r.fail ? ' · ' + r.fail + ' FAIL' : ''}`;
      out(r.checks.map(c => `${c.ok ? '✓' : '✗'} ${c.id}: ${esc(c.detail)}`).join('<br>')); }
    catch (e) { $('sk2SelfOut').textContent = 'lỗi: ' + e.message; } };
  $('sk2Hooks').innerHTML = K.HOOKS.map(h => `<div class="note"><b>${h.id}</b> — ${esc(h.where)}<br>${esc(h.what)}</div>`).join('');

  /* ================= nhãn xương trên viewport (overlay div) ================= */
  const vp = document.querySelector('.vp');
  const labelDivs = new Map();
  const getLabelDiv = idx => { let d = labelDivs.get(idx);
    if (!d) { d = document.createElement('div'); d.className = 'sk2lab';
      d.style.cssText = 'position:absolute;pointer-events:none;font:10px monospace;color:#fff;background:rgba(0,0,0,.55);border-radius:3px;padding:0 3px;transform:translate(-50%,-140%);white-space:nowrap;display:none;z-index:5';
      vp.appendChild(d); labelDivs.set(idx, d); }
    return d; };
  S.hooks.push(() => {
    const show = K.getDisplay().labels, sc = TS(), it = TI();
    if (!show || !sc || !it || !it.W || it.sc !== sc) { for (const d of labelDivs.values()) d.style.display = 'none'; return; }
    const W = it.W;
    for (const j of sc.joints) { const d = getLabelDiv(j);
      if (K.getDisplay().hidden.includes(j)) { d.style.display = 'none'; continue; }
      const p = M.add(M.m4pos(W[j]), it.offset || [0, 0, 0]);
      const q = VIEW.project(p);
      if (!q.vis) { d.style.display = 'none'; continue; }
      d.style.display = ''; d.style.left = q.x + 'px'; d.style.top = q.y + 'px';
      const n = sc.nodes[j].name; if (d.textContent !== n) d.textContent = n; }
  });

  /* ================= refresh ================= */
  function refreshAll() { syncDisplayUI(); renderTree(); updUndo(); $('sk2ArmAng').textContent = armAngText(); }
  S.onTarget.push(() => { try { collapsed.clear(); refreshAll(); $('sk2SymOut').innerHTML = ''; $('sk2StatsOut').innerHTML = ''; $('sk2TplOut').innerHTML = ''; $('sk2CmpOut').innerHTML = ''; $('sk2RnOut').innerHTML = '';
    // Auto Gen Rig: target đổi tay thì ẩn lại hộp chọn chế độ; lần gen trước thành hết hiệu lực nếu target không còn là rig đã gen
    if ($('sk2AgMode')) { $('sk2AgMode').style.display = 'none'; ag.modeShown = false; }
    if (ag.last && TS() !== ag.last.newSc) { ag.last = null; $('sk2AutoGenUndo').disabled = true; } } catch (e) { A.log('Xương mở rộng lỗi: ' + e.message); } });
  fillTemplates();
  refreshAll();
})();
