"use strict";
/* ===================================================================================
   75_ui_weapons.js — giao diện "⚔️ Vũ khí" (Đội V, v8)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 57_ui_skelai.js).
   - Gắn/tháo/đổi tay vũ khí, chỉnh điểm cầm (mm) / góc cầm (độ) / góc nghiêng
     (độ) / tỉ lệ; áp kiểu tay (HAND2 preset + refineWrapPose grip 0,9), nướng
     tay cầm vào clip, tay phụ bám chuôi, tư thế cầm 2 tay.
   - 🤖 Auto Gen Weapons: gợi ý theo loại nhân vật + tay trống, tự ghép.
   - Nhập vũ khí riêng (GLB/FBX) + nút "Quyền trượng (hòa thượng)" nạp file
     chuẩn từ samples/ (fetch, có fallback đường dẫn).
   - Xuất GLB/BVH kèm vũ khí (A.dl). Trail vệt kiếm + vệt chém vẽ qua
     VIEW.overlay.lines (S.hooks) — chỉ là đường overlay, không phải mesh.
   - Chạy đo: bảng lệch vũ khí–tay từng frame clip hiện tại + xuyên thân +
     tay phụ–chuôi; nút Chạy tự kiểm (WEAPONS.selfCheck).
   - Sau attach/detach: làm mới viewport bằng VIEW.remove(TI()) + VIEW.add(sc)
     (KHÔNG dùng A.setTarget vì reset clip).
   - Mọi nút chỉ chạy khi người dùng bấm; không tự chạy lúc tải trang.
   =================================================================================== */
(() => {
  const A = window.BVHAPP; if (!A || !A.WEAPONS) return;
  const S = A.S, W = A.WEAPONS, $ = id => document.getElementById(id);
  if ($('p-weapons')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc, TS = () => S.target, TI = () => S.targetItem, VIEW = A.VIEW;
  const need = () => { if (!TS()) { out('Chưa có mesh/rig — nạp nhân vật / mở file GLB/FBX trước.'); return false; } return true; };
  const out = h => { const el = $('wpOut'); if (el) el.innerHTML = h; };
  let trailOn = false, slashOn = false, lastAutoGen = null;

  const btn = document.createElement('button');
  btn.dataset.t = 'weapons'; btn.textContent = '⚔️ Vũ khí';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-weapons';
  pane.innerHTML = `
  <h3>⚔️ Vũ khí — gắn vũ khí vào tay nhân vật (rigid theo xương tay)</h3>
  <div class="note">Vũ khí là mesh gắn cứng vào xương tay (<b>rigidTo</b>): mọi đỉnh ăn 100% weight xương tay cầm nên theo tay đúng từng frame (lý thuyết lệch = 0). Chọn loại → Gắn → chỉnh điểm cầm / góc cầm / góc nghiêng. <b>Gắn vũ khí SAU bước gắn da</b> — bấm "Gắn da" sau sẽ chia lại weight vũ khí (xem ghi chú cuối).</div>
  <div class="row"><span class="mono" id="wpState">—</span></div>

  <h3>1 · Chọn vũ khí + tay cầm</h3>
  <div class="row"><label>Loại vũ khí</label><select id="wpType" style="flex:1">
    <option value="sword" selected>Kiếm (1 tay)</option>
    <option value="staff">Gậy (2 tay)</option>
    <option value="spear">Thương (2 tay)</option>
    <option value="dao">Đao (1 tay)</option>
    <option value="bow">Cung (2 tay)</option>
    <option value="axe">Rìu (1 tay)</option>
    <option value="fan">Quạt (1 tay)</option>
    <option value="con">Côn (1 tay)</option></select></div>
  <div class="row"><label>Tay cầm</label><select id="wpHand" style="flex:1">
    <option value="R" selected>Tay phải</option><option value="L">Tay trái</option><option value="both">Hai tay</option></select></div>
  <div class="row"><label>Điểm cầm (mm từ đuôi)</label><input type="range" id="wpGrip" min="0" max="1000" step="1" value="0" style="flex:1"><span class="mono" id="wpGripV">—</span></div>
  <div class="row"><label>Góc cầm (°)</label><input type="range" id="wpAngle" min="-90" max="90" step="1" value="0" style="flex:1"><span class="mono" id="wpAngleV">0°</span></div>
  <div class="row"><label>Góc nghiêng (°)</label><input type="range" id="wpTilt" min="-90" max="90" step="1" value="0" style="flex:1"><span class="mono" id="wpTiltV">0°</span></div>
  <div class="row"><label>Tỉ lệ</label><input type="range" id="wpScale" min="50" max="200" step="5" value="100" style="flex:1"><span class="mono" id="wpScaleV">100%</span></div>
  <div class="btns"><button class="btn ok" id="wpAttach">⚔️ Gắn vũ khí</button>
    <button class="btn" id="wpSwitch">⇄ Đổi tay</button>
    <button class="btn sec" id="wpDetach">Tháo / Cất</button>
    <button class="btn sec" id="wpReattach">↩ Gắn lại</button></div>
  <div class="note">Điểm cầm mặc định theo loại vũ khí (tính theo chiều cao nhân vật). Góc cầm nghiêng lưỡi trong mặt phẳng bàn tay (đao mặc định 15°); góc nghiêng dựng gậy gần thẳng đứng khi cầm 2 tay (tìm bằng "Tư thế cầm 2 tay").</div>

  <h3>2 · Kiểu tay + tư thế cầm 2 tay</h3>
  <div class="btns"><button class="btn" id="wpGripPreset">✋ Áp kiểu tay</button>
    <button class="btn" id="wpBakeGrip">🔥 Nướng tay cầm vào clip</button>
    <button class="btn" id="wpBakeOff">🤝 Tay phụ bám chuôi</button>
    <button class="btn" id="wpCarry">🧍 Tư thế cầm 2 tay</button></div>
  <div class="note">"Áp kiểu tay" bẻ ngón tay chính ôm chuôi ở frame hiện tại (preset HAND2 + nới ngón chạm chuôi, grip 0,9). "Nướng" ghi kiểu tay vào mọi frame clip hiện tại. "Tay phụ bám chuôi" giải IK tay phụ tới điểm trên chuôi. "Tư thế cầm 2 tay" tìm đích trước ngực + góc nghiêng gậy (trả clip mới, clip gốc không đổi).</div>

  <h3>3 · 🤖 Auto Gen Weapons</h3>
  <div class="row"><label>Loại vũ khí</label><select id="wpAutoType" style="flex:1">
    <option value="auto" selected>Tự gợi ý</option>
    <option value="sword">Kiếm</option><option value="staff">Gậy</option><option value="spear">Thương</option>
    <option value="dao">Đao</option><option value="bow">Cung</option><option value="axe">Rìu</option>
    <option value="fan">Quạt</option><option value="con">Côn</option></select></div>
  <div class="row"><span class="mono" id="wpSuggest">—</span></div>
  <div class="btns"><button class="btn ok" id="wpAutoGen">🤖 Auto Gen Weapons</button>
    <button class="btn sec" id="wpAutoUndo">↩ Tháo vũ khí (hoàn tác)</button></div>
  <div class="note">Chỉ gợi ý cho tay còn trống — không gắn đè lên tay đã có vũ khí. Hòa thượng → Gậy 2 tay; clip Attack → Kiếm; chibi → Kiếm ngắn theo chiều cao. Gợi ý chỉ là heuristic (tên file/clip, tỉ lệ áo) — luôn có thể chọn loại khác ở hộp trên.</div>

  <h3>4 · Nhập vũ khí riêng (GLB/FBX)</h3>
  <div class="row"><label class="file" id="wpPick" style="text-align:center;padding:12px;font-size:14px">📂 Chọn file vũ khí .glb / .fbx…<input type="file" id="wpFile" accept=".glb,.fbx" hidden></label></div>
  <div class="btns"><button class="btn" id="wpStaffSample">🪄 Quyền trượng (hòa thượng)</button></div>
  <div class="note">File riêng: lấy mesh nhiều đỉnh nhất, xoay trục dài về Y, giữ nguyên tỉ lệ (có chỉnh tỉ lệ tay). "Quyền trượng" nạp file chuẩn <span class="mono">samples/quyentruong_chuan.fbx</span> (dài 0,799 m, chuôi Ø ~40 mm, điểm cầm 392 mm từ đuôi) — cần file có trong thư mục samples/ của trang; nếu file chưa có trên trang thì dựng quyền trượng tạo sẵn đúng kích thước chuẩn, hoặc dùng nút chọn file ở trên để chọn quyentruong_chuan.fbx.</div>

  <h3>5 · Xuất kèm vũ khí</h3>
  <div class="btns"><button class="btn" id="wpExpGlb">⬇ Xuất GLB kèm vũ khí</button>
    <button class="btn" id="wpExpBvh">⬇ Xuất BVH kèm vũ khí</button></div>
  <div class="note">GLB: vũ khí là mesh con của tay (ghi file mới, <span class="mono">keepOriginal:false</span>). BVH: <b>chỉ mang xương vũ khí</b> (Weapon + End Site = hướng + độ dài lưỡi), KHÔNG mang mesh lưỡi/chuôi — muốn hình dạng vũ khí thì xuất GLB.</div>

  <h3>6 · Trail vệt kiếm + vệt chém</h3>
  <div class="row"><label><input type="checkbox" id="wpTrail"> Vệt kiếm (trail lưỡi, 12 frame trước)</label>
    <label><input type="checkbox" id="wpSlash"> Vệt chém (sáng lúc chạm đòn)</label></div>
  <div class="note">Chỉ là đường overlay trên viewport, không phải mesh. Vệt chém chỉ hiện quanh frame chạm đòn khi vung đủ nhanh.</div>

  <h3>7 · Chạy đo</h3>
  <div class="btns"><button class="btn sec" id="wpMeasure">📏 Chạy đo (clip hiện tại)</button>
    <button class="btn sec" id="wpSelf">✓ Chạy tự kiểm</button></div>
  <!-- Đội W (v8): chụp tư thế vung vũ khí — chèn sau hàng nút chạy đo -->
  <div class="btns"><button class="btn sec" id="wpCap">📷 Chụp tư thế vung vũ khí</button><button class="btn sec" id="wpCapMulti">📷📷 Chụp 4 góc lúc vung</button><button class="btn sec" id="wpCapSeq">🎞 Dãy frame lúc vung</button></div>
  <!-- Đội MÔ PHỎNG MOCAP (v8): mô phỏng động tác cầm vũ khí từ FBX nguồn -->
  <h3>8 · Mô phỏng mocap cầm vũ khí</h3>
  <div class="btns"><button class="btn sec" id="wpMocapSim">🎭 Mô phỏng động tác cầm vũ khí từ FBX nguồn</button></div>
  <div class="note">Mở panel mô phỏng mocap (mục 7: "Mô phỏng động tác cầm vũ khí") — vũ khí nguồn gắn theo tay đích qua hệ vũ khí đã có; nguồn không có vũ khí thì báo rõ, không bịa vũ khí.</div>
  <div id="wpMeasureOut"></div>
  <div class="note">Giới hạn trung thực: (1) gắn vũ khí rồi bấm "Gắn da" sẽ chia lại weight vũ khí — gắn vũ khí SAU gắn da; (2) BVH không mang mesh vũ khí; (3) vũ khí mẫu dựng bằng code (hộp/lăng trụ) — muốn đẹp thì nhập vũ khí riêng; (4) tay phụ IK chỉ giải được khi chuôi trong tầm với; (5) clip Attack của hòa thượng mẫu là tổng hợp (synthAttack), không phải mocap.</div>
  <div class="mono" id="wpOut" style="white-space:pre-wrap"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ---------- tiện ích ---------- */
  function stateLine() {
    const sc = TS(); if (!sc) { $('wpState').textContent = '—'; return; }
    const list = W.listAttached(sc);
    $('wpState').textContent = list.length ? list.map(a => `${a.label} — tay ${a.side === 'L' ? 'trái' : 'phải'}${a.both ? ' + tay phụ' : ''} · dài ${(a.lenM * 1000).toFixed(0)} mm · cầm ${(a.gripM * 1000).toFixed(0)} mm từ đuôi`).join(' | ') : 'Tay trống — chưa gắn vũ khí nào.';
    // dòng gợi ý Auto Gen — suggestWeapon KHÔNG trả trường ok/missing/label
    // (thất bại = type null, lý do nằm trong reason đã có tiền tố "Gợi ý: ")
    try { const s = W.suggestWeapon(sc, {}); $('wpSuggest').textContent = s.type ? s.reason : 'Không gợi ý được: ' + (s.reason || ''); }
    catch (e) { $('wpSuggest').textContent = 'Không gợi ý được: ' + e.message; }
    // slider điểm cầm: mặc định theo loại đang chọn
    const t = W.typeDef($('wpType').value); if (t && !W.st(sc).attached) { const H = (A.SK.height(sc).h || 1); $('wpGrip').max = Math.round(t.len * H * 1000); $('wpGrip').value = Math.round(t.grip * H * 1000); $('wpGripV').textContent = Math.round(t.grip * H * 1000) + ' mm'; }
  }
  async function refresh() {
    const sc = TS(); if (!sc) return;
    try {
      if (TI()) VIEW.remove(TI());
      S.targetItem = await VIEW.add(sc, { label: 'Rig đích' });
      if (S.anim) VIEW.pose(S.targetItem, S.anim, S.frame || 0);
    } catch (e) { out('Không làm mới được viewport: ' + e.message); }
    stateLine();
  }
  function curAtt() { const sc = TS(); return sc ? W.st(sc).attached : null; }
  function syncSliders(att) {
    if (!att) return;
    $('wpType').value = att.type; $('wpHand').value = att.both ? 'both' : att.side;
    $('wpGrip').max = Math.round(att.lenM * 1000); $('wpGrip').value = Math.round(att.gripM * 1000); $('wpGripV').textContent = Math.round(att.gripM * 1000) + ' mm';
    $('wpAngle').value = Math.round(att.gripAngle || 0); $('wpAngleV').textContent = Math.round(att.gripAngle || 0) + '°';
    $('wpTilt').value = Math.round(att.tiltDeg || 0); $('wpTiltV').textContent = Math.round(att.tiltDeg || 0) + '°';
    $('wpScale').value = Math.round((att.scale || 1) * 100); $('wpScaleV').textContent = Math.round((att.scale || 1) * 100) + '%';
  }
  $('wpType').onchange = stateLine;
  $('wpGrip').oninput = () => { $('wpGripV').textContent = $('wpGrip').value + ' mm'; };
  $('wpGrip').onchange = () => { const sc = TS(), att = curAtt(); if (!sc || !att) return; const r = W.setGripPoint(sc, +$('wpGrip').value / 1000, {}); if (r.ok) refresh(); else out('Không chỉnh được điểm cầm: ' + (r.missing || []).join('; ')); };
  $('wpAngle').oninput = () => { $('wpAngleV').textContent = $('wpAngle').value + '°'; };
  $('wpAngle').onchange = () => { const sc = TS(), att = curAtt(); if (!sc || !att) return; const r = W.setGripAngle(sc, +$('wpAngle').value, {}); if (r.ok) refresh(); else out('Không chỉnh được góc cầm: ' + (r.missing || []).join('; ')); };
  $('wpTilt').oninput = () => { $('wpTiltV').textContent = $('wpTilt').value + '°'; };
  $('wpTilt').onchange = () => { const sc = TS(), att = curAtt(); if (!sc || !att) return; const r = W.setTiltAngle(sc, +$('wpTilt').value, {}); if (r.ok) refresh(); else out('Không chỉnh được góc nghiêng: ' + (r.missing || []).join('; ')); };
  $('wpScale').oninput = () => { $('wpScaleV').textContent = $('wpScale').value + '%'; };
  $('wpScale').onchange = () => { const sc = TS(), att = curAtt(); if (!sc || !att) return; const r = W.setScale(sc, +$('wpScale').value / 100, {}); if (r.ok) refresh(); else out('Không chỉnh được tỉ lệ: ' + (r.missing || []).join('; ')); };

  /* ---------- 1 · gắn / tháo / đổi tay ---------- */
  $('wpAttach').onclick = async () => {
    if (!need()) return;
    const sc = TS(), type = $('wpType').value, hand = $('wpHand').value;
    const r = W.attach(sc, type, { hand, gripM: +$('wpGrip').value / 1000 || undefined, gripAngle: +$('wpAngle').value, tiltDeg: +$('wpTilt').value, scale: +$('wpScale').value / 100 });
    if (!r.ok) return out('Không gắn được: ' + (r.missing || []).join('; '));
    out(`Đã gắn ${r.label} — tay ${r.side === 'L' ? 'trái' : 'phải'}${r.both ? ' + tay phụ' : ''} · ${r.meshCount} mesh · ${r.verts} đỉnh · dài ${(r.lenM * 1000).toFixed(0)} mm.`);
    syncSliders(r); await refresh();
  };
  $('wpSwitch').onclick = async () => {
    if (!need()) return;
    const sc = TS(), att = curAtt(); if (!att) return out('Chưa gắn vũ khí nào.');
    const ns = att.both ? 'both' : (att.side === 'R' ? 'L' : 'R');
    const r = W.switchHand(sc, ns, {});
    if (!r.ok) return out('Không đổi tay được: ' + (r.missing || []).join('; '));
    out(`Đã đổi sang tay ${r.side === 'L' ? 'trái' : 'phải'}${r.both ? ' (2 tay)' : ''}.`); syncSliders(W.st(sc).attached); await refresh();
  };
  $('wpDetach').onclick = async () => {
    if (!need()) return;
    const sc = TS(), r = W.detach(sc, {});
    if (!r.ok) return out('Không tháo được: ' + (r.missing || []).join('; '));
    out(`Đã tháo ${r.type} (cất định nghĩa — bấm "Gắn lại" để gắn lại).`); await refresh();
  };
  $('wpReattach').onclick = async () => {
    if (!need()) return;
    const sc = TS(), r = W.reattach(sc, {});
    if (!r.ok) return out('Không gắn lại được: ' + (r.missing || []).join('; '));
    out(`Đã gắn lại ${r.label}.`); syncSliders(r); await refresh();
  };

  /* ---------- 2 · kiểu tay + 2 tay ---------- */
  $('wpGripPreset').onclick = () => {
    if (!need() || !S.anim) return out(S.anim ? 'Chưa gắn vũ khí.' : 'Chưa có clip — nạp nhân vật có clip trước.');
    const sc = TS(), att = curAtt(); if (!att) return out('Chưa gắn vũ khí nào.');
    try {
      const p = A.POSE.sample(sc, S.anim, S.frame || 0);
      const r = W.applyGripPreset(p, att.side, { grip: 0.9 });
      const rf = W.refineWrapPose(sc, p, att.side, { grip: 0.9 });
      A.POSE.writeFrame(S.anim, S.frame || 0, p, sc.joints);
      if (TI()) VIEW.pose(TI(), S.anim, S.frame || 0);
      out(`Đã áp kiểu tay "${att.handPreset}" ở frame ${S.frame || 0} (grip 0,9${rf && rf.fixed && rf.fixed.length ? ' · nới ngón: ' + rf.fixed.join(', ') : ''}).`);
    } catch (e) { out('Không áp được kiểu tay: ' + e.message); }
  };
  $('wpBakeGrip').onclick = () => {
    if (!need() || !S.anim) return out('Chưa có clip — nạp nhân vật có clip trước.');
    const sc = TS(), r = W.bakeGripToClip(sc, S.anim, { grip: 0.75 });
    out(r.ok ? `Đã nướng kiểu tay vào clip "${S.anim.name}" (${r.frames} frame, tay: ${r.sides.join(', ')}).` : 'Không nướng được: ' + (r.missing || []).join('; '));
    if (r.ok && TI()) VIEW.pose(TI(), S.anim, S.frame || 0);
  };
  $('wpBakeOff').onclick = () => {
    if (!need() || !S.anim) return out('Chưa có clip — nạp nhân vật có clip trước.');
    const sc = TS(), att = curAtt(); if (!att || !att.both) return out('Vũ khí này không phải loại 2 tay.');
    const r = W.bakeOffHand(sc, S.anim, {});
    out(r.ok ? `Tay phụ đã bám chuôi: lệch tối đa ${r.maxErrMm} mm (trung bình ${r.meanErrMm} mm) · điểm bám ${r.offAtM} m từ đuôi.` : 'Không bám được: ' + (r.missing || []).join('; '));
    if (r.ok && TI()) VIEW.pose(TI(), S.anim, S.frame || 0);
  };
  $('wpCarry').onclick = () => {
    if (!need() || !S.anim) return out('Chưa có clip — nạp nhân vật có clip trước.');
    const sc = TS(), att = curAtt(); if (!att || !att.both) return out('Vũ khí này không phải loại 2 tay.');
    const r = W.poseTwoHandCarry(sc, S.anim, {});
    if (!r.ok || !r.anim) return out('Không tìm được tư thế cầm 2 tay: ' + (r.missing || []).join('; '));
    out(`Tư thế cầm 2 tay: đích cách vai ${r.reachMm} mm · dự báo khoảng trống ${r.predictedMinClearMm} mm · tay phụ tới chuôi ${r.predictedOffDistMm} mm · góc nghiêng ${r.tiltDeg}°. Clip mới "${r.anim.name}" (clip gốc không đổi) — dùng nút "Tay phụ bám chuôi" rồi chạy đo.`);
    S.anim = r.anim; if (TI()) VIEW.pose(TI(), S.anim, 0);
  };

  /* ---------- 3 · Auto Gen ---------- */
  $('wpAutoType').onchange = () => {
    const sc = TS(); if (!sc) return;
    try { const s = W.suggestWeapon(sc, { type: $('wpAutoType').value === 'auto' ? 'auto' : $('wpAutoType').value }); $('wpSuggest').textContent = s.type ? s.reason : 'Không gợi ý được: ' + (s.reason || ''); }
    catch (e) { $('wpSuggest').textContent = 'Không gợi ý được: ' + e.message; }
  };
  $('wpAutoGen').onclick = async () => {
    if (!need()) return;
    const sc = TS(), type = $('wpAutoType').value;
    // đo lại trên clip hiện tại để dòng kết quả có số trượt/xuyên thật
    // (autoGen chỉ đo khi được truyền clip; 2 tay thì tự cầm 2 tay + nướng
    // tay phụ trước khi đo, clip gốc không đổi; trường đo nằm ở r.clip)
    const r = W.autoGen(sc, { type, clip: S.anim || undefined });
    if (!r.ok) return out('Auto Gen không xong: ' + (r.missing || []).join('; '));
    lastAutoGen = r;
    out(`Auto Gen: ${r.label || r.type} — tay ${r.hand === 'L' ? 'trái' : 'phải'}${r.attach && r.attach.both ? ' + tay phụ' : ''} · trượt tối đa ${r.clip ? r.clip.maxSlipMm : '—'} mm · xuyên thân ${r.clip ? r.clip.minClearMm : '—'} mm · ngón ôm chuôi ${r.wrap ? r.wrap.maxMm + ' mm' : '—'}.`);
    // 2 tay: autoGen đã dựng clip cầm 2 tay (r.anim) — chuyển viewport sang
    // đúng clip vừa đo, như nút "Tư thế cầm 2 tay" (không thì vũ khí nghiêng
    // theo tư thế cầm 2 tay lại hiện trên clip gốc chưa cầm 2 tay)
    if (r.anim) { S.anim = r.anim; if (TI()) VIEW.pose(TI(), S.anim, 0); }
    syncSliders(W.st(sc).attached); await refresh();
  };
  $('wpAutoUndo').onclick = async () => {
    if (!need()) return;
    const sc = TS(), r = W.detach(sc, {});
    out(r.ok ? 'Đã tháo vũ khí (hoàn tác Auto Gen).' : 'Không tháo được: ' + (r.missing || []).join('; '));
    if (r.ok) await refresh();
  };

  /* ---------- 4 · nhập vũ khí riêng ---------- */
  async function importWeaponBuf(buf, filename) {
    const sc = TS(), type = $('wpType').value, hand = $('wpHand').value;
    const r = await W.importWeapon(sc, buf, { filename, type, hand });
    if (!r.ok) return out('Không nhập được vũ khí: ' + (r.missing || []).join('; '));
    out(`Đã nhập + gắn ${r.donorName || filename}: ${r.donorVerts} đỉnh · trục dài ${r.longAxis} · tỉ lệ ${r.scaleUsed} · dài ${(r.lenM * 1000).toFixed(0)} mm · cầm ${(r.gripM * 1000).toFixed(0)} mm từ đuôi.`);
    syncSliders(r); await refresh();
  }
  $('wpFile').onchange = async ev => {
    if (!need()) return;
    const f = ev.target.files && ev.target.files[0]; if (!f) return;
    try { const buf = await f.arrayBuffer(); await importWeaponBuf(buf, f.name); }
    catch (e) { out('Không đọc được file: ' + e.message); }
    ev.target.value = '';
  };
  $('wpStaffSample').onclick = async () => {
    if (!need()) return;
    const sc = TS();
    const urls = ['samples/quyentruong_chuan.fbx', 'v8-import/samples/quyentruong_chuan.fbx'];
    let buf = null, used = '';
    for (const u of urls) {
      try { const res = await fetch(u); if (res.ok) { buf = await res.arrayBuffer(); used = u; break; } } catch (e) { /* thử đường sau */ }
    }
    if (!buf) {
      // File chuẩn chưa có trên trang (chưa đưa lên kho, cả 2 đường đều 404)
      // → dựng quyền trượng tạo sẵn đúng kích thước chuẩn (WEAPONS.attach,
      // không cần file) thay vì dừng ở thông báo.
      const r2 = W.attach(sc, 'staff', { lenM: 0.7994, gripM: 0.392, hand: $('wpHand').value, handPreset: 'staff', gripAngle: 0 });
      if (!r2.ok) return out('Không tải được file chuẩn từ samples/ (file chưa có trên trang) và cũng không dựng được quyền trượng tạo sẵn: ' + (r2.missing || []).join('; ') + ' — hoặc dùng nút chọn file để chọn quyentruong_chuan.fbx.');
      out(`File chuẩn samples/quyentruong_chuan.fbx chưa có trên trang nên đã dựng Quyền trượng (tạo sẵn) đúng kích thước chuẩn: dài ${(r2.lenM * 1000).toFixed(0)} mm · điểm cầm 392 mm từ đuôi · ${r2.verts} đỉnh. Muốn dùng file thật thì bấm nút chọn file ở trên.`);
      syncSliders(r2); await refresh();
      return;
    }
    // ĐÚNG code mẫu V3: gripM/lenM tường minh, keepScale giữ đúng cỡ file
    const r = await W.importWeapon(sc, buf, { filename: 'quyentruong_chuan.fbx', type: 'staff', lenM: 0.7994, gripM: 0.392, keepScale: true, hand: $('wpHand').value, handPreset: 'staff', gripAngle: 0 });
    if (!r.ok) return out('Không gắn được quyền trượng: ' + (r.missing || []).join('; '));
    out(`Đã gắn Quyền trượng (hòa thượng) từ ${used}: dài ${(r.lenM * 1000).toFixed(0)} mm · chuôi Ø ~40 mm · điểm cầm 392 mm từ đuôi · ${r.donorVerts} đỉnh.`);
    syncSliders(r); await refresh();
  };

  /* ---------- 5 · xuất ---------- */
  $('wpExpGlb').onclick = () => {
    if (!need()) return;
    const sc = TS(), r = W.exportGLB(sc, S.anim, {});
    if (!r.ok) return out('Không xuất được GLB: ' + (r.missing || []).join('; '));
    A.dl(r.bytes, (sc.name || 'nhanvat') + '_kem-vukhi.glb', 'model/gltf-binary');
    out(`Đã xuất GLB kèm vũ khí: ${r.meshes} mesh · ${r.weaponVerts} đỉnh vũ khí · ${(r.byteLength / 1024).toFixed(0)} KB. ${r.note}`);
  };
  $('wpExpBvh').onclick = () => {
    if (!need() || !S.anim) return out('Chưa có clip — nạp nhân vật có clip trước.');
    const sc = TS(), r = W.exportBVH(sc, S.anim, {});
    if (!r.ok) return out('Không xuất được BVH: ' + (r.missing || []).join('; '));
    A.dl(new TextEncoder().encode(r.text), (sc.name || 'nhanvat') + '_kem-vukhi.bvh', 'text/plain');
    out(`Đã xuất BVH kèm vũ khí: ${r.joints} khớp · xương vũ khí ${r.weaponJoint}. ${r.note}`);
  };

  /* ---------- 6 · trail + vệt chém ---------- */
  $('wpTrail').onchange = ev => { trailOn = ev.target.checked; };
  $('wpSlash').onchange = ev => { slashOn = ev.target.checked; };
  S.hooks.push(f => {
    if (!trailOn && !slashOn) return;
    const sc = TS(); if (!sc || !S.anim || !TI() || TI().sc !== sc) return;
    const att = W.st(sc).attached; if (!att) return;
    try {
      if (trailOn) {
        const t = W.trailPoints(sc, S.anim, f, 12, { att });
        if (t.ok) for (let i = 1; i < t.points.length; i++)
          VIEW.overlay.lines.push([[...t.points[i - 1].tip, 1, 0.85, 0.2, 0.9], [...t.points[i].tip, 1, 0.85, 0.2, 0.9]]);
      }
      if (slashOn) {
        const a = W.slashArc(sc, S.anim, f, { att });
        if (a.ok && a.active) for (let i = 1; i < a.points.length; i++)
          VIEW.overlay.lines.push([[...a.points[i - 1].tip, 1, 0.3, 0.2, 0.9], [...a.points[i].tip, 1, 0.3, 0.2, 0.9]]);
      }
    } catch (e) { /* hook lỗi 1 frame thì bỏ qua, không chặn render */ }
  });

  /* ---------- 7 · chạy đo + tự kiểm ---------- */
  $('wpMeasure').onclick = () => {
    if (!need() || !S.anim) return out('Chưa có clip — nạp nhân vật có clip trước.');
    const sc = TS(), att = curAtt(); if (!att) return out('Chưa gắn vũ khí nào.');
    const mm = W.measureGripAll(sc, S.anim, {});
    const pen = W.measurePenetration(sc, S.anim, {});
    const lines = [`Clip "${S.anim.name}" (${S.anim.n} frame) — ${att.label} tay ${att.side === 'L' ? 'trái' : 'phải'}${att.both ? ' + tay phụ' : ''}`,
      `Lệch vũ khí–tay: tối đa ${mm.maxSlipMm} mm (trung bình ${mm.meanSlipMm} mm) — ${mm.ok ? 'ĐẠT (≤ 2 mm)' : 'FAIL'}`,
      `Xuyên thân: khoảng trống nhỏ nhất ${pen.ok ? '+' : ''}${pen.minClearMm} mm — ${pen.ok ? 'ĐẠT' : 'FAIL'}`];
    let off = null;
    if (att.both) { off = W.measureOffHand(sc, S.anim, {}); lines.push(`Tay phụ–chuôi: lệch tối đa ${off.maxErrMm} mm (trung bình ${off.meanErrMm} mm) — ${off.ok ? 'ĐẠT (≤ 15 mm)' : 'FAIL'}`); }
    const step = Math.max(1, Math.floor(S.anim.n / 20));
    let rows = '<table class="mono" style="width:100%;font-size:12px"><tr><th>frame</th><th>lệch tay (mm)</th><th>điểm cầm</th></tr>';
    for (let i = 0; i < mm.rows.length; i += step) { const r = mm.rows[i]; rows += `<tr><td>${r.k}</td><td>${r.slipMm}</td><td>${r.grip.map(v => v.toFixed(2)).join(', ')}</td></tr>`; }
    rows += '</table>';
    $('wpMeasureOut').innerHTML = '<div class="mono" style="white-space:pre-wrap">' + esc(lines.join('\n')) + '</div>' + rows;
    out(lines.join(' | '));
  };
  $('wpSelf').onclick = () => {
    try {
      const r = W.selfCheck({});
      const fails = r.checks.filter(c => c.st === 'FAIL');
      out(`Tự kiểm vũ khí: ${r.pass} PASS / ${r.fail} FAIL / ${r.info} INFO.` + (fails.length ? '\nFAIL:\n' + fails.map(c => '· ' + c.name + ' — ' + c.value).join('\n') : ''));
    } catch (e) { out('Tự kiểm lỗi: ' + e.message); }
  };

  /* Đội W (v8): chụp tư thế vung vũ khí — khớp mốc là tay cầm vũ khí (lấy từ
     vũ khí đang gắn: sc.weapons.attached.side 'R'/'L'; mặc định tay phải).
     Tên khớp phải là tên node (jointWorldPos chỉ khớp theo tên node, không
     khớp vai trò 'hand_R') nên dùng 'RightHand'/'LeftHand' (khớp cả
     'mixamorig:RightHand' nhờ bỏ tiền tố). Frame vung = frame hiện tại của
     timeline; dãy frame lấy ±2 quanh frame hiện tại để thấy cả đường vung.
     Ảnh vào CAP.shots qua A.renderShot (hiện trong #capGal, tab 5). */
  const wpHandNode = () => {
    try { const sc = S.target; const att = sc && sc.weapons && (sc.weapons.attached || sc.weapons.attached2);
      if (att && att.side) return att.side === 'L' ? 'LeftHand' : 'RightHand'; } catch (e) {}
    return 'RightHand'; };
  const wpShot = s => { if (A.renderShot) A.renderShot(s); else if (A.addShot) A.addShot(s.label, s.url); };
  const wpFrame = () => S.anim ? A.frameK() : 0;
  $('wpCap').onclick = () => { if (!S.target || !S.targetItem) return;
    try { const s = CAP.captureAtError(S.targetItem, S.anim, null, wpHandNode(), { currentFrame: wpFrame() });
      s.label += ' · vung vũ khí'; wpShot(s); CAP.dl(s.url, s.label.replace(/[^\w.-]+/g, '_') + '.png'); }
    catch (e) { A.log('Vũ khí: chụp tư thế vung lỗi: ' + e.message); } };
  $('wpCapMulti').onclick = () => { if (!S.target || !S.targetItem) return;
    try { CAP.captureMultiAngle(S.targetItem, S.anim, wpFrame(), { joint: wpHandNode() }).forEach(s => { s.label += ' · vung vũ khí'; wpShot(s); }); }
    catch (e) { A.log('Vũ khí: chụp 4 góc lỗi: ' + e.message); } };
  $('wpCapSeq').onclick = () => { if (!S.target || !S.targetItem) return;
    try { const r = CAP.captureSequence(S.targetItem, S.anim, wpFrame(), 5, { joint: wpHandNode() });
      r.shots.forEach(s => { s.label += ' · vung vũ khí'; wpShot(s); }); wpShot(r.sheetShot); }
    catch (e) { A.log('Vũ khí: chụp dãy frame lỗi: ' + e.message); } };

  /* Đội MÔ PHỎNG MOCAP (v8): mở panel mô phỏng động tác cầm vũ khí từ FBX nguồn */
  $('wpMocapSim').onclick = () => { if (A.MOCAPSIMUI) A.MOCAPSIMUI.openPanel(); };

  // cập nhật dòng trạng thái + gợi ý khi đổi target (hook theo mẫu các tab khác)
  if (A.onTarget) A.onTarget.push(() => stateLine());
  else if (S.onTarget) S.onTarget.push(() => stateLine());
  stateLine();
})();
