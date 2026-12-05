"use strict";
/* 97_ui_accurig.js — Đội 3: giao diện tab "AccuRIG" cho CaRông.html
   (CASCADEUR AI PRO STUDIO — MASTER PLAN Part 04 + SPEC §4).
   Mẫu theo 37_ui_import.js: IIFE chạy sau 12_ui.js, dùng A = window.BVHAPP,
   tạo tab + pane bằng JS, không sửa 00_shell.html. Mọi logic ở ACCURIG (96);
   file này chỉ vẽ UI + gọi ACCURIG + hiện số đo thật.
   Panel mount: ACCURIG_PANEL_ID = 'p-accurig', tab 'AccuRIG'.
   Tiêu đề trang: "CASCADEUR AI PRO STUDIO" (giữ theo spec — chỉ đặt khi
   tiêu đề hiện tại chưa chứa chuỗi này; đội tích hợp giữ nguyên khi ráp
   CaRong.html). */
(() => {
  const A = window.BVHAPP; if (!A || !A.ACCURIG) return;
  const S = A.S, AR = A.ACCURIG, $ = id => document.getElementById(id);
  if ($('p-accurig')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc || (s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  if (document.title.indexOf('CASCADEUR AI PRO STUDIO') < 0) document.title = 'CASCADEUR AI PRO STUDIO — AccuRIG';

  const btn = document.createElement('button');
  btn.dataset.t = 'accurig'; btn.textContent = 'AccuRIG';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-accurig';
  pane.innerHTML = `
  <h3>AccuRIG — Auto-Rig 1 click (Part 04)</h3>
  <div class="note">Import GLB/FBX chưa rig ở tab <b>Nhập file</b> (hoặc tab Rig đích), rồi bấm <b>Auto-Rig</b> ở đây: đo tỉ lệ theo mesh → dựng xương Mixamo → gắn da → kiểm rig → xuất GLB/FBX. <b>Idle = đứng thở.</b> Mọi clip sinh thêm đều ghi rõ <b>procedural</b> (không phải mocap, không phải AI).</div>
  <div class="row"><label>Preset rig</label><select id="arPreset">
    <option value="humanoid">Humanoid (người thường)</option>
    <option value="chibi">Stylized Chibi (đầu to)</option>
    <option value="stylized">Stylized (anh hùng)</option>
    <option value="quadruped">Quadruped (4 chân — layout tham số)</option>
    <option value="creature">Creature (người + đuôi/sừng)</option>
  </select></div>
  <div class="row"><label>Profile xương</label><select id="arProfile">
    <option value="mixamo64" selected>Mixamo 64 xương (5 ngón, −HeadTop_End)</option>
    <option value="mixamo41">Mixamo 41 xương (Thumb + Index)</option>
  </select></div>
  <div class="row"><label>Gắn da</label><select id="arSkin">
    <option value="heat" selected>Heat Diffusion (khuếch tán trên lưới)</option>
    <option value="nearest">Nearest Bone Weighting</option>
  </select><label><input type="checkbox" id="arRepair" checked> Tự sửa lỗi sau kiểm</label></div>
  <div class="row"><label><input type="checkbox" id="arForceLow"> Xác nhận khớp tin cậy &lt;50% (cổng chốt SKELAI)</label></div>
  <div class="btns"><button class="btn big" id="arGo">⚡ Auto-Rig 1 click</button>
  <button class="btn sec" id="arAnalyze">Phân tích nhân vật (Part 03)</button>
  <button class="btn sec" id="arUndo">↶ Hoàn tác rig</button></div>
  <div class="prog"><i id="arProg"></i></div>
  <div class="row"><span class="mono" id="arStep">Chưa rig. Import file chưa rig trước.</span></div>
  <div class="note" id="arErr" style="display:none;border-color:#7a2e2e;background:#2a1717"></div>
  <div id="arOut"></div>
  <h3>Rig Validation (Part 04.4 — 9 nhóm)</h3>
  <div id="arValid"><div class="note">Chưa kiểm. Auto-Rig xong sẽ tự kiểm.</div></div>
  <div class="row"><button class="btn sec" id="arValidate">Kiểm lại rig hiện tại</button>
  <button class="btn sec" id="arRepairBtn">Sửa rig (đối xứng · lá · weight · limits · tay áo)</button></div>
  <h3>Joint Limits (ROM người thật)</h3>
  <div class="note">Giới hạn xoay từng khớp (độ): khuỷu 0–145°, gối 0–140°, MCP 90°/PIP 100°/DIP 80° (DIP ≈ 0,67×PIP). Áp cho FK/IK + kiểm clip.</div>
  <div class="row"><button class="btn sec" id="arLimits">Áp limits mặc định</button>
  <button class="btn sec" id="arCheckLim">Kiểm tư thế nghỉ có trong limits</button></div>
  <div id="arLimOut"></div>
  <h3>Hình tay (procedural — 6 hình)</h3>
  <div class="row"><select id="arHandForm">
    <option value="REST">Thả lỏng</option><option value="FIST">Nắm đấm</option>
    <option value="PALM">Chưởng (mở thẳng)</option><option value="SWORD1">Kiếm chỉ</option>
    <option value="CLAW">Ưng trảo</option><option value="HOOK">Hạc chủy</option>
  </select><select id="arHandSide"><option value="Left">Tay trái</option><option value="Right">Tay phải</option></select>
  <button class="btn sec" id="arHandBtn">Đặt hình tay</button></div>
  <div id="arHandOut"></div>
  <h3>Custom Bone / Weapon / Secondary (Part 04.2)</h3>
  <div class="row"><input type="text" id="arBoneName" placeholder="Tên xương mới (vd. Tail1)" style="flex:1">
  <select id="arBoneParent"></select><button class="btn sec" id="arBoneAdd">+ Thêm xương</button></div>
  <div class="row"><button class="btn sec" id="arWeapon">+ Xương vũ khí (tay phải)</button>
  <button class="btn sec" id="arTail">+ Chuỗi đuôi (3 + End)</button></div>
  <div class="note">Facial rig: <b>chưa có</b> — không có facial bone detection/generation (ghi rõ theo quy tắc dự án, không giả vờ).</div>
  <div id="arBoneOut"></div>
  <h3>Skeleton Generation cho Mocap (Part 22.6)</h3>
  <div class="note">Dựng skeleton mocap từ mesh: Minimal 17 / Standard 31 (CMU — tương thích video_mocap.bvh) / Advanced 65 / Full Body 65 + bản đồ CMU / Chibi / Custom. Dùng lại pipeline mocap đã có (CMU 31 khớp, 240 frame). <b>2D keypoints không cho độ sâu 3D chính xác</b> — skeleton này là skeleton ĐÍCH để retarget motion đã tái tạo 3D; ngón tay mocap video là procedural-overlay, ghi rõ.</div>
  <div class="row"><label>Profile mocap</label><select id="arMocapProfile">
    <option value="standard31" selected>Standard 31 — CMU (video_mocap.bvh)</option>
    <option value="minimal17">Minimal 17 (khung tối thiểu)</option>
    <option value="advanced65">Advanced 65 (5 ngón đầy đủ)</option>
    <option value="fullbody">Full Body 65 + bản đồ CMU</option>
    <option value="chibi">Chibi 41</option>
    <option value="custom">Custom (nhập defs JSON bên dưới)</option>
  </select></div>
  <div class="row"><label><input type="checkbox" id="arMocapSkin"> Gắn da luôn (heat)</label></div>
  <div class="row"><textarea id="arCustomDefs" rows="2" placeholder='Custom defs JSON: [{"name":"Root2","parent":null,"t":[0,1,0]}, ...]' style="flex:1"></textarea></div>
  <div class="btns"><button class="btn sec" id="arMocapGo">Dựng skeleton mocap</button>
  <button class="btn sec" id="arBoneLen">Đo độ dài xương</button></div>
  <div id="arMocapOut"></div>
  <h3>Xuất rig (Part 14)</h3>
  <div class="row"><input type="text" id="arName" value="accurig_rig" style="flex:1"></div>
  <div class="btns"><button class="btn" id="arGlb">Tải .glb</button><button class="btn" id="arFbx">Tải .fbx (7400)</button>
  <button class="btn sec" id="arRound">Xuất + đọc lại (round-trip)</button></div>
  <div class="note">GLB: fresh write (skin mới đủ joints; extension/morph GLB gốc bị bỏ). FBX: binary 7.4, xương lá đúng độ dài. USD: <b>chưa có</b> (stretch).</div>
  <div id="arExpOut"></div>
  <details class="sec"><summary>Chưa có (stretch — ghi rõ)</summary><div><div class="note" id="arNotImpl"></div></div></details>`;
  tabs.parentNode.appendChild(pane);

  const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const showErr = msg => { const el = $('arErr'); el.style.display = ''; el.textContent = msg; };
  const hideErr = () => { $('arErr').style.display = 'none'; $('arErr').textContent = ''; };
  const setProg = p => { $('arProg').style.width = (p || 0) + '%'; };
  const target = () => (S && S.target) || null;
  const lowCanon = ['LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand',
    'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];

  $('arNotImpl').textContent = Object.entries(AR.NOT_IMPLEMENTED).map(([k, v]) => '• ' + v).join('\n');

  function renderValid(v) {
    if (!v || !v.ok) { $('arValid').innerHTML = '<div class="note">Không kiểm được: ' + esc((v && (v.missing || []).join('; ')) || 'lỗi') + '</div>'; return; }
    const badge = v.validated
      ? '<span class="st PASS">VALIDATED ✓</span>'
      : '<span class="st FAIL">CẦN SỬA</span>';
    const rows = v.checks.map(c => '<tr><td>' + esc(c.group) + '</td><td>' + esc(c.label) + '</td><td><span class="st ' + c.status + '">' + c.status + '</span></td><td class="mono">' + esc(c.value) + '</td></tr>').join('');
    $('arValid').innerHTML = '<div class="score"><div>Trạng thái<b>' + badge + '</b></div><div>PASS<b style="color:var(--pass)">' + v.pass + '</b></div><div>WARN<b style="color:var(--warn)">' + v.warn + '</b></div><div>FAIL<b style="color:var(--fail)">' + v.fail + '</b></div><div>SKIP<b>' + v.skip + '</b></div></div>'
      + '<table><tr><th>Nhóm</th><th>Kiểm tra</th><th>Trạng thái</th><th>Giá trị</th></tr>' + rows + '</table>';
  }
  function renderSteps(res) {
    $('arOut').innerHTML = '<table>' + (res.steps || []).map(s =>
      '<tr><td>' + esc(s.label) + '</td><td class="mono">' + esc(JSON.stringify(s.ok != null ? { ok: s.ok } : {})) + '</td><td class="mono">' + s.ms + ' ms</td></tr>').join('') + '</table>'
      + (res.built && res.built.crease ? '<div class="note">Nếp gập khuỷu đo được: trái ' + (res.built.crease.Left.elbow.found ? 'có (' + res.built.crease.Left.elbow.ratio + ')' : 'không — nội suy ' + res.built.crease.Left.elbow.ratio)
      + ' · phải ' + (res.built.crease.Right.elbow.found ? 'có (' + res.built.crease.Right.elbow.ratio + ')' : 'không — nội suy ' + res.built.crease.Right.elbow.ratio)
      + '. Gối trái ' + (res.built.crease.Left.knee.found ? 'có (' + res.built.crease.Left.knee.ratio + ')' : 'không — nội suy ' + res.built.crease.Left.knee.ratio)
      + ' · phải ' + (res.built.crease.Right.knee.found ? 'có (' + res.built.crease.Right.knee.ratio + ')' : 'không — nội suy ' + res.built.crease.Right.knee.ratio) + '.</div>' : '');
    if (res.validate) renderValid(res.validate);
  }
  function refreshParents() {
    const sc = target(), sel = $('arBoneParent');
    sel.innerHTML = '';
    if (!sc) return;
    sc.joints.forEach(j => { const o = document.createElement('option');
      o.value = sc.nodes[j].canon || sc.nodes[j].name; o.textContent = sc.nodes[j].name; sel.appendChild(o); });
  }

  let busy = false;
  $('arGo').onclick = async () => {
    if (busy) return;
    const sc = target();
    if (!sc) { showErr('Chưa có nhân vật — import GLB/FBX chưa rig ở tab Nhập file trước.'); return; }
    busy = true; hideErr(); $('arStep').textContent = 'Đang auto-rig…'; setProg(5);
    try {
      const res = await AR.autoRigAsync(sc, { profile: $('arProfile').value, rigPreset: $('arPreset').value,
        skinMethod: $('arSkin').value, autoRepair: $('arRepair').checked,
        forceLow: $('arForceLow').checked ? lowCanon : [],
        onProgress: (p, label) => { setProg(p); $('arStep').textContent = label; } });
      setProg(res.ok ? 100 : 0);
      if (!res.ok) { showErr((res.blocked ? 'Bị chặn (khớp tin cậy thấp): ' : '') + (res.missing || []).join('; '));
        $('arStep').textContent = 'Auto-rig dừng.'; }
      else { $('arStep').textContent = 'Xong ' + res.ms + ' ms — ' + (res.validate ? res.validate.summary : '');
        A.log('AccuRIG: ' + res.built.joints + ' khớp (' + res.built.profile.label + '), ' + (res.validate ? res.validate.summary : ''));
        if (typeof A.setTarget === 'function' && res.sc !== sc) { /* scene mới cùng meshes — giữ target cũ trỏ đúng object */
          try { A.setTarget(res.sc); } catch (e) { /* giữ target cũ nếu setTarget lỗi */ } }
        renderSteps(res); refreshParents(); }
    } catch (e) { showErr('Auto-rig lỗi: ' + e.message); $('arStep').textContent = 'Lỗi.'; }
    busy = false;
  };
  $('arAnalyze').onclick = () => {
    const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    hideErr();
    const an = AR.analyzeCharacter(sc, { name: sc.name });
    if (!an.ok) { showErr((an.missing || []).join('; ')); return; }
    $('arOut').innerHTML = '<div class="kv"><b>File</b><span>' + esc(an.file) + '</span>'
      + '<b>Mesh</b><span>' + an.meshes + ' mesh · ' + fmtInt(an.verts) + ' đỉnh · ' + fmtInt(an.tris) + ' tam giác · ' + an.textures + ' texture · ' + (an.components != null ? an.components + ' mảnh' : 'không đếm mảnh') + '</span>'
      + '<b>Kích thước</b><span>' + (an.bbox ? 'cao ' + an.bbox.height + ' m · rộng ' + an.bbox.width + ' m · sâu ' + an.bbox.depth + ' m' : '—') + '</span>'
      + '<b>Skeleton</b><span>' + (an.rigged ? an.joints + ' xương · ' + an.rolesFound + '/21 vai trò · ' + an.clips.length + ' clip' : 'CHƯA RIG (mesh tĩnh)') + '</span>'
      + '<b>Tỉ lệ</b><span>' + (an.proportions ? an.proportions.heads + ' đầu · crotch ' + (an.proportions.crotch != null ? an.proportions.crotch + ' m' : 'áo che') + ' · tay ' + an.proportions.armAngle + '°' : esc(an.propNote || '—')) + '</span>'
      + '<b>Cờ kiểm</b><span>' + (an.flags.length ? an.flags.map(f => esc(f.level + ': ' + f.label)).join('<br>') : 'không có cờ') + '</span></div>';
  };
  $('arUndo').onclick = () => { const u = AR.undo();
    if (!u.ok) { showErr((u.missing || []).join('; ')); return; }
    hideErr(); $('arStep').textContent = 'Đã hoàn tác: ' + u.label; };
  $('arValidate').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    hideErr(); renderValid(AR.validateRig(sc)); };
  $('arRepairBtn').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    hideErr(); const r = AR.repairRig(sc, ['symmetry', 'leaf', 'weights', 'limits', 'sleeve']);
    $('arValid').innerHTML = '<div class="note">Đã sửa:<br>' + r.fixes.map(f => esc(f.label + ': ' + f.before + ' → ' + f.after)).join('<br>') + '</div>';
    renderValid(AR.validateRig(sc)); };
  $('arLimits').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    const r = AR.applyDefaultLimits(sc);
    $('arLimOut').innerHTML = '<div class="note">Đã áp limits cho ' + r.applied + '/' + r.total + ' khớp (ROM người thật).</div>'; };
  $('arCheckLim').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    const c = AR.checkLimits(sc, null);
    $('arLimOut').innerHTML = '<div class="note">Tư thế nghỉ: ' + c.total + ' vi phạm / ' + c.jointsChecked + ' khớp kiểm.'
      + (c.violations.length ? '<br>' + c.violations.map(v => esc(v.joint + ' ' + v.axis + ' ' + v.value + '° ∉ [' + v.limit + ']')).join('<br>') : '') + '</div>'; };
  $('arHandBtn').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    const r = AR.applyHandForm(sc, $('arHandSide').value, $('arHandForm').value);
    $('arHandOut').innerHTML = r.ok
      ? '<div class="note">' + esc(r.label + ' (' + r.side + ') — procedural, không phải mocap ngón tay.') + ' Đầu ngón giữa–lòng bàn tay: ' + r.tipPalmMm + ' mm.</div>'
      : '<div class="note">' + esc((r.missing || []).join('; ')) + '</div>'; };
  $('arBoneAdd').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    const name = $('arBoneName').value.trim(); if (!name) { showErr('Nhập tên xương mới.'); return; }
    try { const r = AR.addBone(sc, { canon: name, parentCanon: $('arBoneParent').value });
      $('arBoneOut').innerHTML = '<div class="note">Đã thêm xương ' + esc(r.name) + ' (cha: ' + esc($('arBoneParent').value) + '). Xương mới chưa có weight — gắn lại da để có weight.</div>';
      refreshParents();
    } catch (e) { showErr(e.message); } };
  $('arWeapon').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    try { const r = AR.addWeaponBone(sc, { side: 'Right' });
      $('arBoneOut').innerHTML = '<div class="note">Đã thêm ' + esc(r.name) + ' — gắn mesh vũ khí vào xương này.</div>'; refreshParents();
    } catch (e) { showErr(e.message); } };
  $('arTail').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    try { const r = AR.addChain(sc, { base: 'Tail', parentCanon: 'Hips', n: 3, len: 0.2 });
      $('arBoneOut').innerHTML = '<div class="note">Đã thêm chuỗi đuôi: ' + esc(r.names.join(', ')) + '.</div>'; refreshParents();
    } catch (e) { showErr(e.message); } };
  $('arMocapGo').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    hideErr();
    const id = $('arMocapProfile').value;
    let defs; if (id === 'custom') { try { defs = JSON.parse($('arCustomDefs').value || '[]'); } catch (e) { showErr('defs JSON lỗi: ' + e.message); return; } }
    const r = AR.buildMocapRig(sc, { mocapProfile: id, defs, forceLow: $('arForceLow').checked ? lowCanon : [],
      skin: $('arMocapSkin').checked });
    if (!r.ok) { showErr((r.blocked ? 'Bị chặn (khớp tin cậy thấp): ' : '') + (r.missing || []).join('; ')); return; }
    if (typeof A.setTarget === 'function' && r.sc !== sc) { try { A.setTarget(r.sc); } catch (e) { /* giữ target cũ nếu lỗi */ } }
    const cov = r.coverage.rows.map(x => '<tr><td>' + esc(x.part) + '</td><td>' + esc(x.joints) + '</td><td>' + esc(x.status) + '</td></tr>').join('');
    $('arMocapOut').innerHTML = '<div class="note">Đã dựng <b>' + esc(r.profile.label) + '</b> — ' + r.joints + ' khớp · chân L/R '
      + r.boneLengths.summary.legMm.Left + '/' + r.boneLengths.summary.legMm.Right + ' mm · hướng xương FAIL ' + r.orientation.fail + '.</div>'
      + '<table><tr><th>Bộ phận 22.6</th><th>Khớp</th><th>Trạng thái</th></tr>' + cov + '</table>';
    refreshParents(); };
  $('arBoneLen').onclick = () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    hideErr();
    try { const bl = AR.boneLengths(sc);
      $('arMocapOut').innerHTML = '<div class="note">Cột sống ' + bl.summary.spineMm + ' mm · tay L/R ' + bl.summary.armMm.Left + '/' + bl.summary.armMm.Right
        + ' mm · chân L/R ' + bl.summary.legMm.Left + '/' + bl.summary.legMm.Right + ' mm · khớp 0 mm: ' + esc(bl.summary.zeroParentJoints.join(', ') || 'không có') + '.</div>'
        + '<table><tr><th>Khớp</th><th>Cha → khớp (mm)</th><th>Khớp → con (mm)</th></tr>'
        + bl.rows.map(x => '<tr><td>' + esc(x.name) + '</td><td class="mono">' + x.parentSegMm + '</td><td class="mono">' + (x.childSegMm == null ? '—' : x.childSegMm) + '</td></tr>').join('') + '</table>';
    } catch (e) { showErr(e.message); } };
  const doExport = async (fmt) => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    hideErr(); $('arExpOut').innerHTML = '<div class="note">Đang xuất ' + fmt.toUpperCase() + '…</div>';
    const r = await AR.exportRig(sc, { name: $('arName').value || 'accurig_rig', formats: [fmt] });
    const f = r.files[fmt];
    if (!f || !f.ok) { showErr((f && (f.missing || []).join('; ')) || 'xuất lỗi'); return; }
    A.dl(f.bytes, $('arName').value + '.' + fmt, fmt === 'glb' ? 'model/gltf-binary' : 'application/octet-stream');
    const rt = r.roundtrip[fmt];
    $('arExpOut').innerHTML = '<div class="note">Đã xuất ' + fmt.toUpperCase() + ' ' + (f.size / 1024).toFixed(1) + ' KB. Đọc lại: '
      + (rt && rt.ok ? rt.joints + ' xương · VG ' + rt.vgBones + ' · ' + rt.textures + ' texture' : esc(rt ? (rt.missing || []).join('; ') : 'không đọc lại được')) + '</div>'; };
  $('arGlb').onclick = () => doExport('glb');
  $('arFbx').onclick = () => doExport('fbx');
  $('arRound').onclick = async () => { const sc = target(); if (!sc) { showErr('Chưa có nhân vật.'); return; }
    hideErr(); $('arExpOut').innerHTML = '<div class="note">Đang xuất GLB + FBX và đọc lại…</div>';
    const r = await AR.exportRig(sc, { name: $('arName').value || 'accurig_rig', formats: ['glb', 'fbx'] });
    const row = f => { const file = r.files[f], rt = r.roundtrip[f];
      return '<tr><td>' + f.toUpperCase() + '</td><td class="mono">' + (file && file.ok ? (file.size / 1024).toFixed(1) + ' KB' : esc(file ? (file.missing || []).join('; ') : '—'))
        + '</td><td class="mono">' + (rt && rt.ok ? rt.joints + ' xương · VG ' + rt.vgBones + ' · lá: ' + Object.entries(rt.leafMm).slice(0, 3).map(([k, v]) => k.replace('mixamorig:', '') + ' ' + v + 'mm').join(', ') : esc(rt ? (rt.missing || []).join('; ') : '—')) + '</td></tr>'; };
    $('arExpOut').innerHTML = '<table><tr><th>Định dạng</th><th>Cỡ file</th><th>Đọc lại</th></tr>' + row('glb') + row('fbx') + '</table>'
      + '<div class="note">Trước xuất: ' + r.before.joints + ' xương · VG ' + r.before.vgBones + '. Khác biệt GLB vs FBX (độ dài xương lá sau đọc lại) xem cột Đọc lại — glTF không lưu độ dài xương lá như FBX (xem báo cáo AccuRIG).</div>'; };
  refreshParents();
})();
