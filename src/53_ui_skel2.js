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
  S.onTarget.push(() => { try { collapsed.clear(); refreshAll(); $('sk2SymOut').innerHTML = ''; $('sk2StatsOut').innerHTML = ''; $('sk2TplOut').innerHTML = ''; $('sk2CmpOut').innerHTML = ''; $('sk2RnOut').innerHTML = ''; } catch (e) { A.log('Xương mở rộng lỗi: ' + e.message); } });
  fillTemplates();
  refreshAll();
})();
