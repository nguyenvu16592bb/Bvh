"use strict";
/* ===================================================================================
   81_ui_rigify.js — giao diện tab "🧩 Rigify" (Đội RIGIFY, v8)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 79_ui_armature.js).
   Mọi logic ở RIGIFY (80_rigify.js); file này chỉ vẽ UI + gọi RIGIFY.
   Mọi nút chỉ chạy khi người dùng bấm; không tự chạy lúc tải trang.
   =================================================================================== */
(() => {
  const A = window.BVHAPP; if (!A || !A.RIGIFY) return;
  const S = A.S, RF = A.RIGIFY, $ = id => document.getElementById(id);
  if ($('p-rigify')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc, TS = () => S.target;
  const out = h => { const el = $('rfOut'); if (el) el.innerHTML = h; };
  const outEsc = t => out('<div class="mono" style="white-space:pre-wrap">' + esc(t) + '</div>');
  const needSc = () => { const sc = TS(); if (!sc || !sc.joints.length) { A.status('Chưa có rig đích: nạp nhân vật mẫu hoặc file ở tab Nhập file'); return null; } return sc; };
  const fmt = v => (v == null ? '—' : (typeof v === 'number' ? (Math.abs(v) < 0.01 && v !== 0 ? v.toExponential(2) : +v.toFixed(3)) : v));

  const btn = document.createElement('button');
  btn.dataset.t = 'rigify'; btn.textContent = '🧩 Rigify';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-rigify';
  pane.innerHTML = `
  <h3>🧩 Rigify — meta-rig kiểu Blender Rigify + công thức rig</h3>
  <div class="note">Meta-rig = bộ xương mẫu (thân/cổ/đầu, tay/chân, ngón tay/chân, mặt). <b>Generate Rig</b> sinh control + constraint (IK) + driver (xoắn/co giãn) từ meta-rig lên rig đích. Xương đốt ngón tay/chân <b>không tự thêm</b> ở đây (đội Armature) — điều khiển ngón tra theo vai trò/tên, rig thiếu ngón thì thoái hoá về bàn tay và báo rõ.</div>

  <h3>0 · 🤖 Auto Gen Rig Anything with Rigify — 1 nút chạy trọn quy trình</h3>
  <div class="note">1 nút: phân tích mesh → tự tạo meta-rig (tự chọn biped/quadruped) → tự chọn rig type từng phần → Generate Rig → kiểm tra rig → báo kết quả từng bước. Mesh chưa rig thì tạo xương bằng Skeleton AI trước (bị cổng chặn khớp tin cậy thấp thì DỪNG và hướng dẫn xác nhận tay, không tự chốt lén). Nhân vật không hợp (không phải biped/quadruped, thiếu bộ phận) thì báo rõ lý do + gợi ý chỉnh tay.</div>
  <div class="row"><button class="btn ok" id="rfAutoGenAll">🤖 Auto Gen Rig Anything with Rigify</button>
    <button class="btn sec" id="rfAutoGenUndo" disabled>↩ Hoàn tác Auto Gen</button></div>
  <div class="row" id="rfAgProgRow" style="display:none;align-items:center;gap:8px">
    <div style="flex:1;height:10px;background:rgba(128,128,128,.35);border-radius:5px;overflow:hidden"><div id="rfAgBar" style="height:100%;width:0%;background:#4a90d9"></div></div>
    <span class="mono" id="rfAgPct">0%</span><span class="mono" id="rfAgEta"></span>
    <button class="btn sec" id="rfAgCancel">✕ Hủy</button></div>
  <div class="mono" id="rfAgStatus"></div>
  <div id="rfAgOut"></div>

  <h3>1 · Meta-rig + Generate Rig</h3>
  <div class="row"><select id="rfPreset" style="flex:1">
    <option value="mixamo">Mixamo 65 — ngón tay + bàn tay</option>
    <option value="chibi" selected>Chibi 2.5 đầu — đầu to, tay chân ngắn</option>
    <option value="normal">Người thường 7.5 đầu</option>
    <option value="cmu">CMU 31 — khung motion capture (không ngón)</option>
  </select></div>
  <div class="btns"><button class="btn ok" id="rfMeta">🧩 Tạo meta-rig</button>
    <button class="btn ok" id="rfGen">⚡ Generate Rig</button>
    <button class="btn" id="rfRegen">🔄 Generate lại (sau khi chỉnh meta)</button>
    <button class="btn" id="rfMetaFromSc">📋 Meta từ rig đang mở</button></div>
  <div class="row"><label>Chỉnh xương meta</label><select id="rfMetaBone" style="flex:1"></select>
    <input id="rfMetaDx" type="number" step="0.01" value="0" style="max-width:70px" title="dời X (m)">
    <input id="rfMetaDy" type="number" step="0.01" value="0.05" style="max-width:70px" title="dời Y (m)">
    <input id="rfMetaDz" type="number" step="0.01" value="0" style="max-width:70px" title="dời Z (m)">
    <button class="btn sec" id="rfMetaMove">↔ Dời mẫu</button></div>
  <div class="btns"><button class="btn sec" id="rfSaveMeta">💾 Lưu meta-rig (.json)</button>
    <label class="btn sec" style="cursor:pointer">📂 Tải meta-rig <input type="file" id="rfLoadMeta" accept=".json" style="display:none"></label></div>
  <div id="rfMetaOut" class="mono" style="white-space:pre-wrap"></div>

  <h3>2 · FK/IK — chuyển đổi + snap + cực + không gian + co giãn</h3>
  <div class="row"><label>Chuỗi</label><select id="rfChain" style="flex:1">
    <option value="armL">Tay trái</option><option value="armR">Tay phải</option>
    <option value="legL">Chân trái</option><option value="legR">Chân phải</option>
    <option value="spine">Cột sống</option></select>
    <label>Trộn FK↔IK</label><input type="range" id="rfBlend" min="0" max="1" step="0.05" value="0.5" style="flex:1"><span id="rfBlendV">0.50</span></div>
  <div class="btns"><button class="btn" id="rfSnapFKIK">⇄ Snap FK→IK</button>
    <button class="btn" id="rfSnapIKFK">⇄ Snap IK→FK</button>
    <button class="btn" id="rfBlendGo">🎚 Áp trộn FK↔IK</button>
    <button class="btn" id="rfPoleAuto">🎯 Cực tự động</button></div>
  <div class="row"><label>Không gian tay/chân</label><select id="rfSpace" style="flex:1">
    <option value="body">Theo thân (ngực)</option><option value="hips">Theo hông</option><option value="world">Theo thế giới</option></select>
    <button class="btn sec" id="rfSpaceGo">🔀 Đổi không gian (giữ đích)</button></div>
  <div class="row"><label>Co giãn tối đa</label><input type="range" id="rfStretch" min="1" max="1.3" step="0.05" value="1.3" style="flex:1"><span id="rfStretchV">1.30×</span>
    <button class="btn sec" id="rfStretchGo">↔ Kéo chi tới đích hiện tại</button></div>

  <h3>3 · Bendy bone + phân bổ xoắn</h3>
  <div class="row"><label>Chuỗi</label><select id="rfBendyChain" style="flex:1">
    <option value="spine">Cột sống</option><option value="armL">Tay trái</option><option value="armR">Tay phải</option>
    <option value="legL">Chân trái</option><option value="legR">Chân phải</option></select>
    <label>Góc cong</label><input type="number" id="rfBendyDeg" value="30" step="5" style="max-width:70px">°
    <label>Hồ sơ</label><select id="rfBendyProf"><option value="smooth">Mềm</option><option value="linear">Đều</option><option value="middle">Giữa</option><option value="ends">Hai đầu</option></select>
    <button class="btn sec" id="rfBendyGo">〰 Uốn cong</button></div>
  <div class="row"><label>Xoắn tổng</label><input type="number" id="rfTwistDeg" value="60" step="5" style="max-width:70px">°
    <button class="btn sec" id="rfTwistGo">🌀 Phân bổ xoắn (tay trái)</button>
    <label>Tách xương thành</label><input type="number" id="rfSplitN" value="3" min="2" max="8" step="1" style="max-width:60px"> đoạn
    <button class="btn sec" id="rfSplitGo">⑂ Tách (cánh tay trái)</button></div>

  <h3>4 · Rig layers + thư viện widget</h3>
  <div class="row" id="rfLayers"></div>
  <div class="btns"><button class="btn sec" id="rfWidgets">🎛 Áp thư viện widget (hình theo vai trò)</button>
    <span class="mono" id="rfWidgetList" style="font-size:11px"></span></div>

  <h3>5 · Ngón tay / ngón chân</h3>
  <div class="row"><label>Bên</label><select id="rfSide"><option value="L">Trái</option><option value="R" selected>Phải</option><option value="both">Cả 2</option></select>
    <label>Preset</label><select id="rfFingerPreset" style="flex:1"></select>
    <button class="btn sec" id="rfFingerGo">✋ Áp preset</button></div>
  <div class="row"><label>Siết (grip)</label><input type="range" id="rfGrip" min="0" max="1" step="0.05" value="1" style="flex:1"><span id="rfGripV">1.00</span>
    <label>Xoè</label><input type="range" id="rfSpread" min="0" max="1" step="0.05" value="0" style="flex:1"><span id="rfSpreadV">0.00</span></div>
  <div class="row"><label>Ngón chân gập</label><input type="number" id="rfToeDeg" value="15" step="5" style="max-width:70px">°
    <button class="btn sec" id="rfToeGo">🦶 Gập ngón chân</button>
    <button class="btn sec" id="rfFingerClip">🎬 Áp preset vào clip hiện tại</button>
    <button class="btn sec" id="rfFingerRT">🔁 Kiểm xuất BVH/GLB</button></div>
  <div id="rfFingerOut" class="mono" style="white-space:pre-wrap"></div>

  <h3>6 · Bảng công thức rig — thông số chỉnh được + đo trước/sau</h3>
  <div class="note">Mỗi công thức ghi rõ nguồn (module gốc tái dùng, hoặc RIGIFY mới viết) + ghi chú tiếng Việt. Bấm <b>Đo trước/sau</b> để chạy đo trên rig đích (weight + cong ngón tự dựng rig đo riêng).</div>
  <table id="rfFormulaTbl"></table>

  <h3>7 · Sao chép rig + kiểm tra rig + cân bằng</h3>
  <div class="btns"><button class="btn" id="rfCopy">📋 Sao chép rig sang chibi mẫu</button>
    <button class="btn" id="rfCheck">🔍 Kiểm tra rig (uốn 90° + lệch trục + rò weight)</button>
    <button class="btn" id="rfBalance">⚖ Đo cân bằng ZMP (frame hiện tại)</button>
    <button class="btn" id="rfSelf">🧪 Tự kiểm Rigify</button></div>
  <div id="rfOut" class="mono" style="white-space:pre-wrap"></div>`;
  document.querySelector('.panes')?.appendChild(pane) || document.body.appendChild(pane);

  // ---- khởi tạo tĩnh ----
  const presetSel = $('rfFingerPreset');
  try { const ps = (A.HAND2 && A.HAND2.presets()) || [];
    presetSel.innerHTML = ps.map(p => `<option value="${p.key}">${esc(p.label)} — ${esc(p.note || '')}</option>`).join('') || '<option value="fist">Nắm đấm</option>';
  } catch (e) { presetSel.innerHTML = '<option value="fist">Nắm đấm</option>'; }
  $('rfWidgetList').textContent = RF.listWidgets().map(w => w.id + ' (' + w.label + ')').join(' · ');
  const renderLayers = () => { const sc = TS();
    $('rfLayers').innerHTML = RF.listLayers(sc).map(l =>
      `<label style="font-size:12px"><input type="checkbox" data-layer="${l.id}" ${l.visible ? 'checked' : ''}> ${esc(l.label)} (${l.controls})</label>`).join(' ');
    $('rfLayers').querySelectorAll('input[data-layer]').forEach(cb => cb.onchange = () => {
      const sc2 = needSc(); if (!sc2) return; const r = RF.setLayerVisible(sc2, cb.dataset.layer, cb.checked);
      A.status('Layer ' + cb.dataset.layer + ': ' + (cb.checked ? 'hiện' : 'ẩn') + ' (' + (r.hidden || 0) + ' hình ẩn / ' + (r.shown || 0) + ' hiện)'); });
  };
  const renderFormulas = () => {
    const tbl = $('rfFormulaTbl');
    tbl.innerHTML = '<tr><th>Công thức</th><th>Thông số chỉnh được</th><th>Ghi chú</th><th>Đo trước → sau</th></tr>' +
      RF.formulaList().map(f => `<tr><td><b>${esc(f.name)}</b><br><span style="color:var(--mut);font-size:11px">Nguồn: ${esc(f.source)}</span></td>
        <td>${f.params.map(p => p.key === 'profile'
          ? `<label style="font-size:11px">${esc(p.label)} <select data-f="${f.id}" data-p="${p.key}"><option value="smooth">Mềm</option><option value="linear">Đều</option><option value="middle">Giữa</option><option value="ends">Hai đầu</option></select></label><br>`
          : `<label style="font-size:11px">${esc(p.label)} <input type="number" data-f="${f.id}" data-p="${p.key}" value="${p.def}" min="${p.min}" max="${p.max}" step="${p.step}" style="max-width:64px"> ${esc(p.unit)}</label><br>`).join('')}</td>
        <td style="font-size:11.5px;max-width:280px">${esc(f.note)}</td>
        <td><button class="btn sec" data-measure="${f.id}">Đo trước/sau</button><div class="mono" id="rfMeas_${f.id}" style="font-size:11px;white-space:pre-wrap"></div></td></tr>`).join('');
    tbl.querySelectorAll('button[data-measure]').forEach(b => b.onclick = () => {
      const sc = needSc(); if (!sc) return;
      const prm = {};
      tbl.querySelectorAll(`[data-f="${b.dataset.measure}"]`).forEach(inp => { prm[inp.dataset.p] = inp.tagName === 'SELECT' ? inp.value : +inp.value; });
      const el = $('rfMeas_' + b.dataset.measure); el.textContent = 'Đang đo…';
      setTimeout(() => { const r = RF.measureFormula(b.dataset.measure, sc, prm);
        el.textContent = r.ok ? (r.before + ' → ' + r.after + ' ' + (r.unit || '') + '\n' + (r.detail || '')) : ('Lỗi: ' + (r.error || 'không đo được'));
      }, 30);
    });
  };
  const refreshMetaBones = () => { const sc = TS(); const S = sc && sc.rigify && sc.rigify.meta;
    $('rfMetaBone').innerHTML = S ? S.bones.map(b => `<option value="${esc(b.name)}">${esc(b.name)}${b.role ? ' (' + esc(b.role) + ')' : ''}</option>`).join('') : '<option value="">(chưa có meta-rig)</option>'; };
  const chainJoints = key => { const sc = TS(); if (!sc) return null;
    if (key === 'spine') return RF.spineChain(sc);
    if (A.IKFK3) { const d = A.IKFK3.descOf(sc, key); if (d) return d.joints; }
    if (A.POSE) { const ch = A.POSE.chainsOf(sc); if (ch[key]) return ch[key].joints; }
    return null; };
  const curPose = () => { const sc = TS(); if (!sc) return null;
    return A.POSE ? A.POSE.fromRest(sc) : null; };
  const showGen = r => { renderLayers(); refreshMetaBones();
    $('rfMetaOut').textContent = r.ok ? `Generate: ${r.controls} control · ${r.constraints} ràng buộc · ${r.drivers} driver · ${r.shapesAssigned} hình đã gán\nThiếu: ${r.missed.length ? r.missed.join(', ') : 'không'}${r.note ? '\n' + r.note : ''}`
      : 'Lỗi: ' + (r.missing || []).join(', '); };

  $('rfBlend').oninput = e => $('rfBlendV').textContent = (+e.target.value).toFixed(2);
  $('rfStretch').oninput = e => $('rfStretchV').textContent = (+e.target.value).toFixed(2) + '×';
  $('rfGrip').oninput = e => $('rfGripV').textContent = (+e.target.value).toFixed(2);
  $('rfSpread').oninput = e => $('rfSpreadV').textContent = (+e.target.value).toFixed(2);

  $('rfMeta').onclick = () => { const r = RF.metaFromPreset($('rfPreset').value);
    if (!r.ok) { $('rfMetaOut').textContent = 'Lỗi: ' + r.missing.join(', '); return; }
    const sc = TS(); if (sc) sc.rigify = sc.rigify || {}, sc.rigify.meta = r.meta;
    $('rfMetaOut').textContent = `Meta-rig ${r.meta.label}: ${r.bones} xương · ${r.fingers} đốt ngón tay · ${r.toes} đốt ngón chân · ${r.spineSegs} đoạn cột sống\n${RF.RIG_PRESETS[$('rfPreset').value].note}`;
    refreshMetaBones(); };
  $('rfMetaFromSc').onclick = () => { const sc = needSc(); if (!sc) return; const r = RF.metaFromScene(sc);
    if (!r.ok) { $('rfMetaOut').textContent = 'Lỗi: ' + r.missing.join(', '); return; }
    sc.rigify = sc.rigify || {}; sc.rigify.meta = r.meta;
    $('rfMetaOut').textContent = `Meta-rig từ ${sc.name}: ${r.bones} xương · ${r.fingers} đốt ngón tay`; refreshMetaBones(); };
  $('rfGen').onclick = () => { const sc = needSc(); if (!sc) return;
    const S = sc.rigify && sc.rigify.meta; if (!S) { $('rfMetaOut').textContent = 'Chưa có meta-rig — bấm "Tạo meta-rig" trước.'; return; }
    showGen(RF.generateRig(sc, S)); A.status('Đã Generate Rig'); };
  $('rfRegen').onclick = () => { const sc = needSc(); if (!sc) return; showGen(RF.regenerate(sc)); };
  $('rfMetaMove').onclick = () => { const sc = needSc(); if (!sc) return;
    const S = sc.rigify && sc.rigify.meta; if (!S) { $('rfMetaOut').textContent = 'Chưa có meta-rig.'; return; }
    const b = S.bones.find(x => x.name === $('rfMetaBone').value); if (!b) return;
    const r = RF.moveMetaBone(sc, b.name, [b.pos[0] + (+$('rfMetaDx').value || 0), b.pos[1] + (+$('rfMetaDy').value || 0), b.pos[2] + (+$('rfMetaDz').value || 0)]);
    $('rfMetaOut').textContent = r.ok ? r.note + ' — vị trí mẫu mới [' + r.pos.map(v => v.toFixed(3)).join(', ') + ']' : 'Lỗi: ' + r.missing.join(', '); };
  $('rfSaveMeta').onclick = () => { const sc = TS(); const S = sc && sc.rigify && sc.rigify.meta;
    if (!S) { A.status('Chưa có meta-rig để lưu'); return; }
    A.dl(new Blob([RF.saveMetaPreset(S)], { type: 'application/json' }), 'metarig-' + (S.preset || 'custom') + '.json'); };
  $('rfLoadMeta').onchange = e => { const f = e.target.files[0]; if (!f) return;
    const rd = new FileReader(); rd.onload = () => { const r = RF.loadMetaPreset(rd.result);
      if (!r.ok) { $('rfMetaOut').textContent = 'Lỗi: ' + r.missing.join(', '); return; }
      const sc = TS(); if (sc) { sc.rigify = sc.rigify || {}; sc.rigify.meta = r.meta; }
      $('rfMetaOut').textContent = 'Đã tải meta-rig: ' + r.bones + ' xương — bấm Generate Rig.'; refreshMetaBones(); };
    rd.readAsText(f); e.target.value = ''; };

  $('rfSnapFKIK').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const r = RF.snapFKtoIK(p, $('rfChain').value);
    outEsc(r.ok ? JSON.stringify(r, null, 1) : 'Lỗi: ' + r.missing.join(', ')); };
  $('rfSnapIKFK').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const r = RF.snapIKtoFK(p, $('rfChain').value);
    outEsc(r.ok ? JSON.stringify(r, null, 1) : 'Lỗi: ' + r.missing.join(', ')); };
  $('rfBlendGo').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const r = RF.blendFKIK(p, $('rfChain').value, +$('rfBlend').value);
    outEsc(r.ok ? `Trộn ${r.blend}: đầu mút cách FK ${r.distFromFKMm} mm · cách IK ${r.distFromIKMm} mm` : 'Lỗi: ' + (r.missing || []).join(', ')); };
  $('rfPoleAuto').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const r = RF.autoPole(p, $('rfChain').value);
    outEsc(r.ok ? 'Cực: [' + r.pole.join(', ') + ']' : 'Lỗi: ' + r.missing.join(', ')); };
  $('rfSpaceGo').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const key = $('rfChain').value, R = A.SK.roles(sc);
    const handJ = R['hand_' + (key === 'armL' ? 'L' : key === 'armR' ? 'R' : 'L')] ?? R['foot_' + (key === 'legL' ? 'L' : 'R')];
    if (handJ == null) { outEsc('Chuỗi này không có đầu mút tay/chân để đặt đích.'); return; }
    const W = A.POSE.world(p), T = A.M.m4pos(W[handJ]);
    const s1 = RF.setSpaceTarget(sc, p, key, T, 'body');
    if (!s1.ok) { outEsc('Lỗi: ' + s1.missing.join(', ')); return; }
    const r = RF.switchSpace(p, sc, key, $('rfSpace').value);
    outEsc(r.ok ? r.note : 'Lỗi: ' + r.missing.join(', ')); };
  $('rfStretchGo').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const key = $('rfChain').value; const d = A.IKFK3 ? A.IKFK3.descOf(sc, key) : null;
    if (!d) { outEsc('Không có chuỗi: ' + key); return; }
    const W = A.POSE.world(p), root = A.M.m4pos(W[d.joints[0]]), end = A.M.m4pos(W[d.joints[d.joints.length - 1]]);
    const dir = A.M.norm(A.M.sub(end, root)), rest = A.IKFK3.restLen(sc, d);
    const T = A.M.add(root, A.M.scl(dir, rest * (+$('rfStretch').value)));
    const r = RF.stretchLimb(p, key, T, { maxStretch: +$('rfStretch').value });
    outEsc(r.ok ? r.note + ` · sai số đích ${fmt(r.err * 1000)} mm` : 'Lỗi: ' + r.missing.join(', ')); };

  $('rfBendyGo').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const ch = chainJoints($('rfBendyChain').value); if (!ch) { outEsc('Không có chuỗi: ' + $('rfBendyChain').value); return; }
    const F = A.POSE.frontOf(sc), ax = A.M.norm(A.M.cross([0, 1, 0], F));
    const r = RF.applyBendy(p, ch, +$('rfBendyDeg').value, ax, $('rfBendyProf').value);
    outEsc(r.ok ? `Uốn ${r.totalDeg}° (${r.profile}): tổng thực ${r.sumDeg}° · đầu mút dịch ${r.endMoveMm} mm\n${r.applied.map(a => a.joint + ' ' + a.deg + '°').join(', ')}` : 'Lỗi: ' + r.missing.join(', ')); };
  $('rfTwistGo').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const R = A.SK.roles(sc), ch = [R.upperarm_L, R.lowerarm_L, R.hand_L].filter(j => j != null);
    const r = RF.distributeTwist(p, ch, +$('rfTwistDeg').value, null);
    outEsc(r.ok ? `Xoắn đặt ${r.totalDeg}° → đo được ${r.twistAfterDeg}° (trước ${r.twistBeforeDeg}°)\n${r.applied.map(a => a.joint + ' ' + a.deg + '°').join(', ')}` : 'Lỗi: ' + r.missing.join(', ')); };
  $('rfSplitGo').onclick = () => { const sc = needSc(); if (!sc) return;
    const R = A.SK.roles(sc); const r = RF.insertBendySegments(sc, R.upperarm_L, +$('rfSplitN').value || 3);
    outEsc(r.ok ? `Đã tách ${r.joint} thành ${r.segments} đoạn (+${r.added} xương): ${r.mids.map(m => m.name).join(', ')}` : 'Lỗi: ' + (r.missing || []).join(', ')); };

  $('rfWidgets').onclick = () => { const sc = needSc(); if (!sc) return; const r = RF.applyWidgetLibrary(sc);
    outEsc(r.ok ? `Đã gán ${r.assigned} hình điều khiển\n${Object.entries(r.byType).map(([k, v]) => k + '×' + v).join(', ')}` : 'Lỗi: ' + r.missing.join(', ')); };

  $('rfFingerGo').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const sides = $('rfSide').value === 'both' ? ['L', 'R'] : [$('rfSide').value];
    const out2 = [];
    for (const s of sides) { const r = RF.applyPresetWithToes(p, s, $('rfFingerPreset').value, +$('rfToeDeg').value || 0);
      out2.push((s === 'L' ? 'Trái' : 'Phải') + ': ' + (r.ok ? r.joints.length + ' khớp ngón' + (r.toe && r.toe.deg ? ' + ngón chân ' + r.toe.deg + '°' : ' (ngón chân thiếu)') : 'Lỗi: ' + (r.missing || []).join(', '))); }
    $('rfFingerOut').textContent = out2.join('\n') + '\n(Áp lên tư thế nghỉ xem trước — bấm "Áp preset vào clip" để ghi vào clip.)'; };
  $('rfToeGo').onclick = () => { const sc = needSc(); if (!sc) return; const p = curPose(); if (!p) return;
    const sides = $('rfSide').value === 'both' ? ['L', 'R'] : [$('rfSide').value];
    $('rfFingerOut').textContent = sides.map(s => { const r = RF.setToeFlex(p, s, +$('rfToeDeg').value || 0);
      return (s === 'L' ? 'Trái' : 'Phải') + ': ' + (r.ok ? 'ngón chân gập ' + r.deg + '°' : 'Lỗi: ' + (r.missing || []).join(', ')); }).join('\n'); };
  $('rfFingerClip').onclick = () => { const sc = needSc(); if (!sc) return;
    const anim = S.anim; if (!anim) { $('rfFingerOut').textContent = 'Chưa có clip đang phát — mở clip ở tab danh sách clip trước.'; return; }
    const sides = $('rfSide').value === 'both' ? ['L', 'R'] : [$('rfSide').value];
    const out2 = [];
    for (const s of sides) { const r = RF.applyFingerPresetToClip(sc, anim, s, $('rfFingerPreset').value, { toeDeg: +$('rfToeDeg').value || 0 });
      out2.push((s === 'L' ? 'Trái' : 'Phải') + ': ' + (r.ok ? r.frames + ' frame · ' + (r.joints ? r.joints.length : 0) + ' khớp' : 'Lỗi: ' + (r.missing || []).join(', '))); }
    $('rfFingerOut').textContent = out2.join('\n'); A.status('Đã áp preset tay vào clip ' + anim.name); };
  $('rfFingerRT').onclick = () => { const sc = needSc(); if (!sc) return; const anim = S.anim;
    if (!anim) { $('rfFingerOut').textContent = 'Chưa có clip đang phát.'; return; }
    $('rfFingerOut').textContent = 'Đang xuất BVH + GLB rồi đọc lại…';
    setTimeout(() => { const side = $('rfSide').value === 'both' ? 'L' : $('rfSide').value;
      const b = RF.fingerRoundTripBVH(sc, anim, side, $('rfFingerPreset').value);
      const g = RF.fingerRoundTripGLB(sc, anim);
      $('rfFingerOut').textContent = 'BVH: ' + (b.ok ? `PASS — sai số góc tối đa ${b.maxErrDeg}°` : `FAIL — ${b.error || 'sai số ' + b.maxErrDeg + '°'}`) +
        '\nGLB: ' + (g.ok ? `PASS — lệch tối đa ${g.worstMm} mm · chuỗi ngón ${g.fingerChains}` : `FAIL — ${g.error || 'lệch ' + g.worstMm + ' mm'}`);
    }, 30); };

  $('rfCopy').onclick = () => { const sc = needSc(); if (!sc) return;
    const chibi = A.HAND2 ? A.HAND2.chibiRig('mixamo', 'chibi25') : null;
    if (!chibi) { outEsc('Thiếu module HAND2 để dựng chibi mẫu.'); return; }
    const r = RF.copyRig(sc, chibi);
    outEsc(r.ok ? `Đã sao chép ${r.copied} control sang chibi mẫu (${chibi.joints.length} xương)\nKhông map được: ${r.missed.slice(0, 6).join(', ') || 'không'}` : 'Lỗi: ' + r.missing.join(', ')); };
  $('rfCheck').onclick = () => { const sc = needSc(); if (!sc) return;
    const r = RF.checkRig(sc);
    out('Kiểm tra rig: ' + r.pass + ' PASS / ' + r.fail + ' FAIL / ' + r.info + ' INFO\n' +
      r.checks.map(c => `[${c.st}] ${c.name}: ${c.value}${c.detail ? ' — ' + c.detail : ''}`).join('\n')); };
  $('rfBalance').onclick = () => { const sc = needSc(); if (!sc) return;
    const r = RF.balance(sc, S.anim, S.frame || 0, {});
    outEsc(r.ok ? `ZMP [${r.zmp.join(', ')}] · margin ${r.zmpMarginMm} mm (${r.zmpInside ? 'trong biên' : 'NGOÀI biên'}) · Capture Point margin ${r.captureMarginMm} mm · CoM cao ${r.comHeightM} m` : 'Lỗi: ' + (r.missing || []).join(', ')); };
  $('rfSelf').onclick = () => { out('Đang tự kiểm… (rig mẫu, không động rig đích)');
    setTimeout(() => { RF.selfCheck().then(r => {
      out('Tự kiểm Rigify: ' + r.pass + ' PASS / ' + r.fail + ' FAIL / ' + r.info + ' INFO\n' +
        r.checks.map(c => `[${c.st}] ${c.name}: ${c.value}${c.detail ? ' — ' + c.detail : ''}`).join('\n'));
    }).catch(e => out('Tự kiểm lỗi: ' + (e && e.message || e))); }, 30); };

  /* ================= 0. Auto Gen Rig Anything (1 nút trọn quy trình) =================
     Thanh tiến trình theo quy định nút chạy lâu: % + bước đang làm + ETA + nút Hủy.
     ETA ước từ tốc độ đã chạy (elapsed × (100−pct)/pct). Hủy chỉ dừng ở điểm dừng
     giữa các bước (SKELAI.commit/bind đồng bộ không hủy được giữa chừng — giống tab
     Xương mở rộng). Hoàn tác 1 lần: rig mới từ SKELAI → SKELAI.undo(); chỉ thêm
     control → khôi phục snapshot rigify/shapes đã chụp trước. */
  const rfAg = { running: false, cancel: false, t0: 0, last: null };
  const rfAgTick = () => new Promise(r => setTimeout(r, 30));
  function rfAgProg(pct, step, elapsedMs) {
    $('rfAgProgRow').style.display = '';
    $('rfAgBar').style.width = pct + '%';
    $('rfAgPct').textContent = pct + '%';
    const el = (elapsedMs / 1000).toFixed(1) + ' s';
    const eta = pct > 3 ? ' · còn ~' + Math.max(0, (elapsedMs * (100 - pct) / pct) / 1000).toFixed(0) + ' s' : '';
    $('rfAgEta').textContent = el + eta;
    $('rfAgStatus').textContent = step;
  }
  $('rfAgCancel').onclick = () => { if (rfAg.running) { rfAg.cancel = true; $('rfAgCancel').disabled = true; $('rfAgStatus').textContent += ' · đang hủy ở điểm dừng tiếp theo…'; } };
  function rfAgRenderResult(r) {
    const rows = (r.steps || []).map(s => `<tr><td>${esc(s.id)}</td><td>${esc(s.label)}</td><td>${s.status === 'done' ? '✓' : '✗'}</td><td>${esc(s.detail || '')}</td></tr>`).join('');
    $('rfAgOut').innerHTML = `<table>
      <tr><th>Thể loại</th><td>${esc(r.bodyPlan || '?')} — ${esc(r.bodyDetail || '')}</td></tr>
      <tr><th>Meta-rig</th><td>preset ${esc(r.preset || '?')} · rig type: ${esc(Object.entries(r.types || {}).map(([k, v]) => k + ' ×' + v).join(', '))}</td></tr>
      <tr><th>Đã tạo</th><td><b>${r.controls} control</b> · ${r.constraints} constraint · ${r.drivers} driver · ${r.missed && r.missed.length ? 'không map được: ' + esc(r.missed.slice(0, 6).join(', ')) : 'map đủ'}</td></tr>
      <tr><th>Test rig</th><td><b>${r.check.pass} PASS / ${r.check.fail} FAIL / ${r.check.warn} WARN / ${r.check.info} INFO (điểm ${r.check.score})</b></td></tr>
      <tr><th>Thời gian</th><td>${(r.ms / 1000).toFixed(1)} s · hoàn tác được bằng nút “↩ Hoàn tác Auto Gen”</td></tr></table>
      <table><tr><th>Bước</th><th>Mô tả</th><th></th><th>Chi tiết</th></tr>${rows}</table>`;
  }
  $('rfAutoGenAll').onclick = async () => {
    if (rfAg.running) return;
    const sc = TS();
    if (!sc) { $('rfAgOut').innerHTML = '<div class="note">Chưa có nhân vật — nạp file GLB/FBX trước (tab Import).</div>'; return; }
    if (!sc.meshes || !sc.meshes.length) { $('rfAgOut').innerHTML = '<div class="note">Nhân vật chưa có mesh — nạp file GLB/FBX có mesh trước.</div>'; return; }
    rfAg.running = true; rfAg.cancel = false; rfAg.t0 = performance.now();
    $('rfAutoGenAll').disabled = true; $('rfAgCancel').disabled = false; $('rfAutoGenUndo').disabled = true;
    $('rfAgBar').style.width = '0%'; $('rfAgPct').textContent = '0%'; $('rfAgEta').textContent = ''; $('rfAgOut').innerHTML = '';
    try {
      const r = await RF.autoGenAll(sc, {
        onProgress: p => { rfAgProg(p.pct, p.label, p.elapsedMs); },
        isCancelled: () => rfAg.cancel });
      await rfAgTick();
      if (r.cancelled) {
        rfAgProg(0, 'Đã hủy ở: ' + r.at);
        $('rfAgOut').innerHTML = '<div class="note">Đã hủy ở bước “' + esc(r.at) + '”. ' + (r.sc && r.sc !== sc ? 'Rig mới đã tạo nhưng chưa áp dụng — bấm “↩ Hoàn tác Auto Gen” để về mesh/rig cũ.' : 'Chưa đổi gì — rig cũ giữ nguyên.') + '</div>';
        if (r.sc && r.sc !== sc) { rfAg.last = r; $('rfAutoGenUndo').disabled = false; }
        A.status('Auto Gen Rig Anything đã hủy.');
        return;
      }
      if (!r.ok) {
        rfAgProg(0, 'Không hợp Rigify tự động');
        $('rfAgOut').innerHTML = '<div class="bad"><b>Không chạy được:</b> ' + esc(r.reason || 'không rõ lý do') + '<br><b>Gợi ý:</b> ' + esc(r.suggestion || '') + '</div>';
        A.status('Auto Gen Rig Anything: ' + (r.reason || 'không hợp'));
        return;
      }
      rfAgProg(100, 'Xong', r.ms);
      rfAg.last = r;
      if (r.sc !== sc) await A.setTarget(r.sc);
      $('rfAutoGenUndo').disabled = false;
      rfAgRenderResult(r);
      A.status('Auto Gen Rig Anything xong: ' + r.controls + ' control · test rig điểm ' + r.check.score);
      A.log('Auto Gen Rig Anything: ' + r.bodyPlan + ' · ' + r.controls + ' control · test ' + r.check.pass + '/' + r.check.fail + ' điểm ' + r.check.score);
      renderLayers(); refreshMetaBones();
    } catch (e) {
      rfAgProg(0, 'Lỗi');
      $('rfAgOut').innerHTML = '<div class="bad">Auto Gen lỗi: ' + esc(e && e.message || e) + '</div>';
      A.log('Auto Gen Rig Anything lỗi:', e && e.message || e);
    } finally {
      rfAg.running = false; $('rfAutoGenAll').disabled = false; $('rfAgCancel').disabled = true;
    }
  };
  $('rfAutoGenUndo').onclick = async () => {
    const r = rfAg.last;
    if (!r) { $('rfAgOut').innerHTML = '<div class="note">Chưa có lần Auto Gen nào để hoàn tác.</div>'; return; }
    const u = RF.undoAutoGen(r, TS());
    if (!u.ok) { $('rfAgOut').innerHTML = '<div class="bad">Hoàn tác thất bại: ' + esc((u.missing || []).join('; ')) + '</div>'; return; }
    if (u.sc && TS() !== u.sc) await A.setTarget(u.sc);
    rfAg.last = null; $('rfAutoGenUndo').disabled = true;
    $('rfAgOut').innerHTML = '<div class="note">' + esc(u.note || 'Đã hoàn tác.') + '</div>';
    A.status('Đã hoàn tác Auto Gen Rig Anything.');
    renderLayers(); refreshMetaBones();
  };

  renderLayers(); renderFormulas(); refreshMetaBones();
})();
