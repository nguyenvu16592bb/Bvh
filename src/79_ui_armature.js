"use strict";
/* ===================================================================================
   79_ui_armature.js — giao diện tab "🦴 Armature" (Đội ARMATURE, v8)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 77_ui_mocapsim.js).
   Mọi logic ở ARMATURE (78_armature.js); file này chỉ vẽ UI + gọi ARMATURE.
   Mọi thao tác sửa cấu trúc đều qua RIGVIEW.op (chung stack hoàn tác với tab Rig
   viewport) hoặc qua hàm RIGVIEW đã tự bọc op (addBone/deleteBone/splitBone/
   mergeBones/setParent/renameBone/rollJoint/mirrorChain). Không tự chế stack undo.
   Nhãn xương trên viewport: hook S.hooks + VIEW.project (mẫu 57_ui_skelai.js).
   Mọi nút chỉ chạy khi người dùng bấm; không tự chạy lúc tải trang.
   =================================================================================== */
(() => {
  const A = window.BVHAPP; if (!A || !A.ARMATURE) return;
  const S = A.S, AM = A.ARMATURE, RV = A.RIGVIEW, $ = id => document.getElementById(id);
  if ($('p-armature')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc, TS = () => S.target;
  const out = h => { const el = $('amOut'); if (el) el.innerHTML = h; };
  const outEsc = t => out('<div class="mono" style="white-space:pre-wrap">' + esc(t) + '</div>');
  const needSc = () => { const sc = TS(); if (!sc || !sc.joints.length) { A.status('Chưa có rig đích: nạp nhân vật mẫu hoặc file ở tab Nhập file'); return null; } return sc; };
  /* bọc thao tác hàng loạt bằng RIGVIEW.op để chung hoàn tác (mẫu 32_rigview.js) */
  const wrapOp = (label, fn) => { const sc = needSc(); if (!sc) return null;
    try { let r = null;
      if (RV) RV.op(sc, label, 'armature', [], false, s => { r = fn(s); return { struct: true }; }, true);
      else r = fn(sc);
      refreshBoneList(); return r;
    } catch (e) { outEsc('Lỗi: ' + e.message); return null; } };

  const btn = document.createElement('button');
  btn.dataset.t = 'armature'; btn.textContent = '🦴 Armature';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-armature';
  pane.innerHTML = `
  <h3>🦴 Armature — xương chi tiết + tính năng xương</h3>
  <div class="note">Thêm xương chi tiết (ngón tay/chân, đốt sống, xương sườn, bả vai, xương chậu, gót, xoắn, mặt/tai) lên rig đang mở, đặt theo <b>hình học mesh thật</b> (tâm tiết diện chi, tay ngoài capsule thân, chân theo trục đùi–gối–cổ chân). <b>Ngón tay/ngón chân trên nhân vật chibi không có hình học ngón tách riêng là XƯƠNG ẢO</b> — điều khiển/retarget/IK được, không deform mesh (weight 0), vẫn xuất kèm BVH/GLB/FBX. Xương ảo hiện màu hổ phách + nhãn ⚠ẢO.</div>

  <h3>1 · Hồ sơ xương</h3>
  <div class="row"><select id="amProfile" style="flex:1">
    <option value="basic">Basic 35 — khung chính + bả vai/chậu/gót</option>
    <option value="standard" selected>Standard 64 — + đốt sống + ngón tay</option>
    <option value="mixamo">Mixamo 65 — ngón tay + xương bàn tay</option>
    <option value="cmu">CMU 31 — khung motion capture</option>
    <option value="advanced">Advanced 133 — đầy đủ nhất (ngón chân, sườn, xoắn, mặt/tai)</option>
  </select></div>
  <div class="note">Số hồ sơ là <b>mục tiêu trên khung chuẩn 27 khớp</b> (cùng quy ước Skeleton AI); rig đang mở có số khớp gốc khác nên tổng sau khi áp được báo đúng số thật. Chuyển sang hồ sơ ít khớp hơn <b>không xoá xương</b> (giữ pose + clip).</div>
  <div class="btns"><button class="btn ok" id="amApply">🦴 Áp hồ sơ lên rig đích</button>
    <button class="btn" id="amCover">📊 Độ phủ từng hồ sơ</button>
    <label style="font-size:12px"><input type="checkbox" id="amBind"> Gắn lại da sau khi thêm xương (RIG.bind — đổi weight)</label></div>
  <div id="amProfOut" class="mono" style="white-space:pre-wrap"></div>

  <h3>2 · Cây xương (theo bộ phận Đầu/Cổ/Tay/Chân/Thân — PARTS)</h3>
  <div class="row"><select id="amGroup" style="flex:1">
    <option value="all">Tất cả bộ phận</option><option value="head">Đầu</option><option value="torso">Thân</option>
    <option value="arm">Tay</option><option value="leg">Chân</option><option value="extra">Phụ kiện</option>
  </select><button class="btn sec" id="amRefresh">🔄 Làm tươi</button></div>
  <div id="amTree" class="mono" style="max-height:220px;overflow:auto;white-space:pre-wrap"></div>
  <div class="row"><label>Xương chọn</label><select id="amBone" style="flex:1"></select></div>
  <div class="row"><label>Xương thứ 2 (cha/con để gộp, đích để đổi cha)</label><select id="amBone2" style="flex:1"></select></div>
  <div class="btns">
    <button class="btn sec" id="amAddChild">＋ Thêm xương con</button>
    <button class="btn sec" id="amDel">✕ Xoá (nối lại)</button>
    <button class="btn sec" id="amDelSub">✕ Xoá cả cây con</button>
    <button class="btn sec" id="amSplit">⑂ Tách xương (giữa)</button>
    <button class="btn sec" id="amMerge">⫼ Gộp vào xương cha</button>
    <button class="btn sec" id="amReparent">↩ Đổi cha → xương thứ 2</button>
  </div>
  <div class="row"><label>Đổi tên thành</label><input id="amNewName" style="flex:1" placeholder="vd. LeftHandIndex1_moi">
    <button class="btn sec" id="amRename">✎ Đổi tên</button></div>
  <div class="row"><label>Roll xương (°)</label><input type="number" id="amRoll" value="15" step="5" style="max-width:80px">
    <button class="btn sec" id="amRollGo">⟳ Roll</button>
    <button class="btn sec" id="amMirrorChain">🪞 Nhân bản gương chuỗi</button>
    <button class="btn sec" id="amMirrorMiss">🪞 Bù xương đối xứng thiếu</button></div>
  <div class="row"><label>Tìm</label><input id="amFind" style="flex:1" placeholder="vd. LeftArm">
    <label>→ thành</label><input id="amReplace" style="flex:1" placeholder="vd. LeftArmX">
    <button class="btn sec" id="amRenameBulk">✎ Đổi tên hàng loạt</button></div>

  <h3>3 · Hiển thị xương</h3>
  <div class="row"><label><input type="checkbox" id="amShowNames"> Hiện tên xương trên viewport</label>
    <label><input type="checkbox" id="amColorPart"> Màu theo nhóm bộ phận (PARTS)</label>
    <label><input type="checkbox" id="amXray"> X-ray (xuyên mesh)</label></div>
  <div class="row"><label>Cỡ nhãn xương</label><select id="amLblSize"><option value="10">Nhỏ (10px)</option><option value="12" selected>Vừa (12px)</option><option value="14">Lớn (14px)</option></select>
    <span class="note">Cỡ xương vẽ trong viewport do renderer cố định (VIEW.opts không có tham số cỡ xương; 08_render.js thuộc điều phối viên) — mục này chỉ đổi cỡ nhãn.</span></div>

  <h3>4 · Giới hạn / khoá / ràng buộc</h3>
  <div class="row"><label>X gập [min,max]°</label><input type="number" id="amLimX0" value="-90" style="max-width:64px"><input type="number" id="amLimX1" value="90" style="max-width:64px">
    <label>Y xoắn</label><input type="number" id="amLimY0" value="-90" style="max-width:64px"><input type="number" id="amLimY1" value="90" style="max-width:64px">
    <label>Z nghiêng</label><input type="number" id="amLimZ0" value="-90" style="max-width:64px"><input type="number" id="amLimZ1" value="90" style="max-width:64px"></div>
  <div class="btns"><button class="btn sec" id="amSetLim">⚖ Áp giới hạn cho xương chọn</button>
    <button class="btn sec" id="amLock">🔒 Khoá xương chọn</button>
    <button class="btn sec" id="amUnlock">🔓 Mở khoá</button>
    <button class="btn sec" id="amCheckLim">📏 Kiểm tra giới hạn trên clip hiện tại</button></div>
  <div class="row"><select id="amConsType" style="flex:1">
    <option value="copyRot">Chép xoay từ xương (copyRot)</option><option value="aim">Nhìn theo xương/điểm (aim)</option>
    <option value="floor">Chân không xuyên sàn (floor)</option><option value="childOf">Gắn theo xương (childOf)</option>
    <option value="twist">Phân bố xoắn (twist)</option><option value="copyPos">Chép vị trí (copyPos)</option>
  </select><select id="amConsSrc" style="flex:1"></select>
  <button class="btn sec" id="amAddCons">＋ Thêm ràng buộc</button></div>
  <div id="amConsList" class="mono" style="white-space:pre-wrap"></div>

  <h3>5 · Kiểm tra xương</h3>
  <div class="btns"><button class="btn sec" id="amCheck">🔍 Kiểm tra xương (dài 0/trùng tên/đối xứng/uốn 90°)</button>
    <button class="btn sec" id="amBend">↩ Uốn 90° xương chọn</button>
    <button class="btn sec" id="amSelf">🧪 Tự kiểm ARMATURE</button></div>

  <h3>6 · Xuất / nhập cây xương (JSON)</h3>
  <div class="btns"><button class="btn sec" id="amExpJson">⬇ Xuất cây xương JSON</button>
    <label class="file" style="text-align:center;padding:8px">📂 Nhập cây xương JSON…<input type="file" id="amImpFile" accept=".json,application/json" hidden></label></div>
  <div class="row"><textarea id="amJson" rows="3" style="flex:1" placeholder='Dán JSON cây xương rồi bấm "Nhập JSON đã dán"'></textarea>
    <button class="btn sec" id="amImpPaste">⬆ Nhập JSON đã dán</button></div>

  <h3>7 · Hoàn tác (chung với tab Rig viewport — RIGVIEW)</h3>
  <div class="btns"><button class="btn sec" id="amUndo">↩ Hoàn tác</button>
    <button class="btn sec" id="amRedo">↪ Làm lại</button>
    <button class="btn sec" id="amHist">📜 Lịch sử thao tác</button></div>

  <div id="amOut" style="margin-top:8px"></div>`;
  document.querySelector('.panes') ? document.querySelector('.panes').appendChild(pane) : document.body.appendChild(pane);

  const selBone = () => { const v = $('amBone').value; return v === '' ? null : +v; };
  function refreshBoneList() {
    const sc = TS(); if (!sc) return;
    const list = AM.listBones(sc, $('amGroup').value);
    $('amTree').textContent = list.map(b => `${b.virtual ? '⚠ẢO ' : '    '}${b.name}${b.kind ? ' [' + b.kind + ']' : ''} — ${b.part}`).join('\n') || '(không có xương)';
    const opts = sc.joints.map(j => `<option value="${j}">${esc(sc.nodes[j].name)}</option>`).join('');
    const cur = $('amBone').value, cur2 = $('amBone2').value;
    $('amBone').innerHTML = opts; $('amBone2').innerHTML = '<option value="">—</option>' + opts; $('amConsSrc').innerHTML = opts;
    if (cur) $('amBone').value = cur; if (cur2) $('amBone2').value = cur2;
    const cons = (sc.armatureConstraints || []);
    $('amConsList').textContent = cons.length ? cons.map((c, i) => `${i + 1}. ${c.label} (${c.type}, ảnh hưởng ${c.influence}, ${c.on ? 'bật' : 'tắt'})`).join('\n') : 'Chưa có ràng buộc xương nào.';
  }
  $('amGroup').onchange = refreshBoneList;
  $('amRefresh').onclick = refreshBoneList;

  $('amApply').onclick = () => {
    const prof = $('amProfile').value, bind = $('amBind').checked;
    const r = wrapOp('Áp hồ sơ Armature ' + prof, s => AM.applyProfile(s, prof, { bind }));
    if (!r) return;
    $('amProfOut').textContent = `${r.ok ? '✓' : '⚠'} ${r.note}\nXương ảo: ${r.virtualAdded} mới thêm + ${r.flaggedPre} có sẵn được gắn cờ ảo = ${r.virtualCount} tổng (xem cây xương — ⚠ẢO)\nSai số vị trí khớp cũ: ${(r.driftMm).toFixed(4)} mm (giới hạn 1 mm)\nClip giữ nguyên: ${r.animsKept ? 'đúng' : 'SAI'}\n${r.added.slice(0, 12).map(a => '+ ' + a.name + (a.virtual ? ' [ẢO]' : '')).join('\n')}${r.added.length > 12 ? '\n… +' + (r.added.length - 12) + ' xương nữa' : ''}${r.errors.length ? '\nLỗi:\n' + r.errors.join('\n') : ''}`;
    A.status(`Armature ${prof}: ${r.before} → ${r.after} khớp · drift ${r.driftMm.toFixed(3)} mm`);
  };
  $('amCover').onclick = () => { const sc = needSc(); if (!sc) return;
    const c = AM.coverage(sc);
    $('amProfOut').textContent = 'Độ phủ hồ sơ trên rig hiện tại (' + sc.joints.length + ' khớp):\n' + c.map(x => `${x.label}: ${x.present}/${x.total} xương hồ sơ đã có (${x.pct}%)`).join('\n');
  };
  const boneName = j => { const sc = TS(); return sc && j != null ? sc.nodes[j].name : ''; };
  $('amAddChild').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return A.status('Chọn xương cha trước');
    try { const W = SK.worldRest(sc); const p = M.m4pos(W[j]);
      const idx = RV.addBone(sc, j, [p[0], p[1] + 0.05 * (SK.height(sc).h || 1), p[2]], undefined);
      outEsc('Đã thêm xương con dưới ' + boneName(j) + ' (idx ' + idx + ') — đổi tên ở ô trên.'); refreshBoneList();
    } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amDel').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return;
    try { const r = RV.deleteBone(sc, j, 'relink'); outEsc('Đã xoá ' + r.removed.join(', ') + ' (nối lại cha–con).'); refreshBoneList(); } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amDelSub').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return;
    try { const r = RV.deleteBone(sc, j, 'subtree'); outEsc('Đã xoá cả cây con: ' + r.removed.join(', ') + '.'); refreshBoneList(); } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amSplit').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return;
    try { const r = RV.splitBone(sc, j, null, 0.5); outEsc('Đã tách: xương mới ' + r.name + ' (t=' + r.t.toFixed(2) + ').'); refreshBoneList(); } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amMerge').onclick = () => { const sc = needSc(); if (!sc) return; const a = $('amBone2').value === '' ? null : +$('amBone2').value; const b = selBone(); if (a == null || b == null) return A.status('Chọn xương cha (ô thứ 2) + xương con (ô chọn)');
    try { const r = RV.mergeBones(sc, a, b); outEsc('Đã gộp ' + r.merged + ' vào ' + r.into + '.'); refreshBoneList(); } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amReparent').onclick = () => { const sc = needSc(); if (!sc) return; const np = $('amBone2').value === '' ? null : +$('amBone2').value; const j = selBone(); if (j == null || np == null) return A.status('Chọn xương + xương cha mới (ô thứ 2)');
    try { const r = RV.setParent(sc, j, np); outEsc(r.changed ? 'Đã đổi cha ' + boneName(j) + ' → ' + boneName(np) + '.' : 'Cha đã đúng, không đổi.'); refreshBoneList(); } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amRename').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); const nm = $('amNewName').value.trim(); if (j == null || !nm) return A.status('Chọn xương + nhập tên mới');
    try { const r = RV.renameBone(sc, j, nm); outEsc('Đã đổi tên: ' + r.old + ' → ' + r.name + '.'); refreshBoneList(); } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amRollGo').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return;
    try { RV.rollJoint(sc, j, +$('amRoll').value || 0); outEsc('Đã roll ' + boneName(j) + ' ' + (+$('amRoll').value || 0) + '°.'); refreshBoneList(); } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amMirrorChain').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return;
    try { const r = RV.mirrorChain(sc, j); outEsc('Đã nhân bản gương ' + r.created + ' xương: ' + r.names.join(', ') + '.'); refreshBoneList(); } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amMirrorMiss').onclick = () => { const r = wrapOp('Bù xương đối xứng thiếu (Armature)', s => AM.mirrorMissing(s)); if (!r) return;
    outEsc(`Đã bù ${r.added.length} xương đối xứng thiếu${r.added.length ? ': ' + r.added.map(a => a.name).join(', ') : '.'}${r.skipped.length ? '\nBỏ qua:\n' + r.skipped.join('\n') : ''}`); };
  $('amRenameBulk').onclick = () => { const find = $('amFind').value, rep = $('amReplace').value; if (!find) return A.status('Nhập mẫu tên cần tìm');
    const r = wrapOp('Đổi tên hàng loạt (Armature)', s => AM.renameBulk(s, { find, replace: rep })); if (!r) return;
    outEsc(`Đã đổi tên ${r.renamed.length} xương${r.renamed.length ? ': ' + r.renamed.slice(0, 8).map(x => x.old + '→' + x.new).join(', ') : '.'}${r.errors.length ? '\nLỗi:\n' + r.errors.join('\n') : ''}`); };

  const applyDisplay = () => { const sc = needSc(); if (!sc) return;
    AM.setDisplay(sc, { showNames: $('amShowNames').checked, colorByPart: $('amColorPart').checked, xray: $('amXray').checked, boneSize: +$('amLblSize').value / 12 });
    try { if (A.U && A.U.trail !== undefined) A.U.trail = null; } catch (e) {}
    if (S.targetItem) { try { VIEW.pose(S.targetItem, S.anim, S.frame || 0); } catch (e) {} }
  };
  $('amShowNames').onchange = applyDisplay; $('amColorPart').onchange = applyDisplay; $('amXray').onchange = applyDisplay; $('amLblSize').onchange = applyDisplay;

  $('amSetLim').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return;
    const lim = [+$('amLimX0').value, +$('amLimX1').value, +$('amLimY0').value, +$('amLimY1').value, +$('amLimZ0').value, +$('amLimZ1').value];
    const r = AM.setLimit(sc, j, lim); outEsc(r.ok ? 'Đã ghi giới hạn ' + r.name + ': [' + lim.join(', ') + ']° (định dạng POSEX).' : 'Lỗi: ' + (r.missing || []).join('; ')); };
  $('amLock').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return;
    const r = AM.lockJoint(sc, j); outEsc(r.ok ? 'Đã khoá ' + boneName(j) + ' (giới hạn 0°, giữ lại giới hạn cũ để mở khoá).' : 'Lỗi: ' + (r.missing || []).join('; ')); };
  $('amUnlock').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return;
    const r = AM.unlockJoint(sc, j); outEsc(r.ok ? 'Đã mở khoá ' + boneName(j) + (r.restored ? ' (khôi phục giới hạn cũ).' : ' (không có giới hạn cũ — đã xoá giới hạn).') : 'Lỗi: ' + (r.missing || []).join('; ')); };
  $('amCheckLim').onclick = () => { const sc = needSc(); if (!sc) return; if (!S.anim) return outEsc('Chưa có clip hiện tại để kiểm tra giới hạn.');
    try { const rows = AM.checkClipLimits(sc, S.anim);
      if (!Array.isArray(rows)) return outEsc('Kiểm tra giới hạn lỗi: ' + (rows.error || ''));
      outEsc(rows.length ? 'Khớp vượt giới hạn trên clip "' + S.anim.name + '":\n' + rows.slice(0, 15).map(r => `${r.name}: ${r.frames} frame, vượt tối đa ${r.max.toFixed(1)}°`).join('\n') : 'Không khớp nào vượt giới hạn trên clip "' + S.anim.name + '".');
    } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amAddCons').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); const src = $('amConsSrc').value === '' ? null : +$('amConsSrc').value; if (j == null) return A.status('Chọn xương cần ràng buộc');
    const type = $('amConsType').value;
    const r = AM.addConstraint(sc, { type, bone: j, src: src != null ? sc.nodes[src].name : null });
    if (r.ok) { outEsc('Đã thêm ràng buộc: ' + r.constraint.label + ' (tổng ' + r.count + '). Đánh giá bằng ADV.evalConstraints khi phát clip.'); refreshBoneList(); }
    else outEsc('Lỗi: ' + (r.missing || []).join('; ')); };

  $('amCheck').onclick = () => { const sc = needSc(); if (!sc) return;
    try { const c = AM.checkBones(sc);
      outEsc(`Kiểm tra xương (${c.joints} khớp):\n· Dài 0: ${c.zeroLen.length ? c.zeroLen.join(', ') : '0'}\n· Trùng tên: ${c.dupNames.length ? c.dupNames.join(', ') : '0'}\n· Gãy >30° lúc nghỉ: ${c.kink.length ? c.kink.map(k => k.name + '→' + k.child + ' ' + k.deg + '°').join(', ') : '0'}\n· Đối xứng lệch tối đa: ${c.symmetry.maxErrMm != null ? c.symmetry.maxErrMm + ' mm (vượt ngưỡng ' + c.symmetry.thrMm + ' mm: ' + c.symmetry.over + ')' : JSON.stringify(c.symmetry)}\n· Uốn 90° toàn thân: giãn TB ${c.deform.meanStretchPct}% / tối đa ${c.deform.maxStretchPct}% · tam giác xẹp ${c.deform.collapsed}/${c.deform.tris}\n· Xương ảo: ${c.virtualCount} (${c.virtuals.slice(0, 6).join(', ')}${c.virtuals.length > 6 ? '…' : ''})`);
    } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amBend').onclick = () => { const sc = needSc(); if (!sc) return; const j = selBone(); if (j == null) return;
    try { const b = AM.bendJoint(sc, j, 90);
      outEsc(b.ok ? `✓ Uốn 90° ${b.joint}: góc đo ${b.angleDeg}° (kỳ vọng 90°) · đầu mút di chuyển ${b.travelMm} mm.` : `✗ Uốn 90° ${b.joint || ''}: ${b.error || ('góc đo ' + b.angleDeg + '° ≠ 90°')}`);
    } catch (e) { outEsc('Lỗi: ' + e.message); } };
  $('amSelf').onclick = async () => { outEsc('Đang tự kiểm ARMATURE…');
    try { const r = AM.selfCheck();
      outEsc(`Tự kiểm ARMATURE: ${r.pass}/${r.total} PASS${r.fail ? ' · ' + r.fail + ' FAIL' : ''}\n` + r.checks.map(c => `${c.st === 'PASS' ? '✓' : '✗'} ${c.name}: ${c.value}${c.detail ? ' — ' + c.detail : ''}`).join('\n'));
      A.status(`Tự kiểm ARMATURE: ${r.pass} PASS / ${r.fail} FAIL`);
    } catch (e) { outEsc('Lỗi: ' + e.message); } };

  $('amExpJson').onclick = () => { const sc = needSc(); if (!sc) return;
    const t = JSON.stringify(AM.exportTree(sc), null, 1);
    A.dl(t, (sc.name || 'rig') + '_armature.json', 'application/json');
    $('amJson').value = t; A.status('Đã xuất cây xương JSON (' + sc.joints.length + ' khớp)'); };
  const importJsonText = txt => { const sc = needSc(); if (!sc) return;
    let j; try { j = JSON.parse(txt); } catch (e) { return outEsc('JSON lỗi: ' + e.message); }
    const r = wrapOp('Nhập cây xương JSON (Armature)', s => AM.importTree(s, j)); if (!r) return;
    outEsc(`Đã nhập cây xương: +${r.added.length} mới, ${r.skipped.length} đã có${r.errors.length ? '\nLỗi:\n' + r.errors.join('\n') : ''}`); };
  $('amImpFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; importJsonText(await f.text()); e.target.value = ''; };
  $('amImpPaste').onclick = () => { const t = $('amJson').value.trim(); if (!t) return A.status('Dán JSON cây xương vào ô trước'); importJsonText(t); };

  $('amUndo').onclick = () => { const sc = needSc(); if (!sc) return; if (RV) RV.undo(sc); refreshBoneList(); };
  $('amRedo').onclick = () => { const sc = needSc(); if (!sc) return; if (RV) RV.redo(sc); refreshBoneList(); };
  $('amHist').onclick = () => { if (!RV) return outEsc('RIGVIEW chưa nạp.');
    const h = RV.history();
    outEsc(h.length ? 'Lịch sử thao tác (chung RIGVIEW):\n' + h.map(x => `${x.current ? '► ' : '  '}${x.i}. [${x.type}] ${x.label}`).join('\n') : 'Chưa có lịch sử.'); };

  /* ================= nhãn xương ảo + xương chọn trên viewport ================= */
  const vp = document.querySelector('.vp');
  const labelDivs = new Map();
  const getLabelDiv = key => { let d = labelDivs.get(key);
    if (!d) { d = document.createElement('div'); d.className = 'amlab';
      d.style.cssText = 'position:absolute;pointer-events:none;font:11px monospace;color:#fff;background:rgba(0,0,0,.6);border-radius:3px;padding:0 3px;transform:translate(-50%,-140%);white-space:nowrap;display:none;z-index:6';
      if (vp) vp.appendChild(d); labelDivs.set(key, d); }
    return d; };
  S.hooks.push(() => {
    const sc = TS(), it = S.targetItem;
    if (!sc || !it || !it.W || it.sc !== sc) { for (const d of labelDivs.values()) d.style.display = 'none'; return; }
    const d0 = sc.armatureDisplay || {};
    const show = !!d0.showNames, size = (d0.boneSize || 1) * 12;
    const off = it.offset ? it.offset : [0, 0, 0];
    const sel = selBone();
    let shown = 0;
    for (const j of sc.joints) {
      const key = 'am' + j, d = getLabelDiv(key);
      const isVirt = !!sc.nodes[j].virtual, isSel = j === sel;
      if (!show || (!isVirt && !isSel)) { d.style.display = 'none'; continue; }
      /* nhãn ngón: chỉ hiện đốt gốc (…1 / Toe…_1) + đốt giữa ngón cái (Thumb2);
         hiện cả 3 đốt của 10 ngón = 30 nhãn chồng nhau ở cùng 1 chỗ khi zoom toàn thân */
      const cn = sc.nodes[j].canon || '';
      const kind = sc.nodes[j].armatureKind || '';
      const isDigitSeg = (kind === 'finger' || kind === 'toe') && !/(Thumb2|Index1|Middle1|Ring1|Pinky1|Toe\d_1)$/.test(cn) && !/Hand(Thumb|Index|Middle|Ring|Pinky)1$/.test(cn);
      if (isDigitSeg && !isSel) { d.style.display = 'none'; continue; }
      if (kind === 'metacarpal' && !isSel) { d.style.display = 'none'; continue; }
      const p = M.add(M.m4pos(it.W[j]), off);
      const q = VIEW.project(p);
      if (!q.vis) { d.style.display = 'none'; continue; }
      d.style.display = ''; d.style.left = q.x + 'px'; d.style.top = q.y + 'px';
      d.style.fontSize = Math.round(size) + 'px';
      d.style.color = isVirt ? '#ffb454' : '#ffffff';
      d.textContent = (isVirt ? '⚠ẢO ' : '') + sc.nodes[j].name;
      if (++shown > 60) break; // tránh phủ kín viewport khi áp Advanced 133 + hiện tên
    }
    if (!show) for (const [k, d] of labelDivs) if (k.startsWith('am')) d.style.display = 'none';
  });

  refreshBoneList();
  if (S.onTarget) S.onTarget.push(() => refreshBoneList());
})();
