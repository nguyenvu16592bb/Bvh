"use strict";
/* ===================================================================================
   16_ui_ctrl.js — giao diện tab 9 (định nghĩa rig · hình điều khiển · remap · đổi tên) và phần mở rộng tab 8
   (giới hạn khớp, động lực phụ, trọng tâm, thư viện tư thế, chuyển tiếp), chế độ viewport ◇ Hình.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, U = A.U, $ = id => document.getElementById(id), log = A.log, status = A.status;
  Object.assign(A, { CTRL, POSEX });
  const TS = () => S.target, TI = () => S.targetItem, val = id => +$(id).value, setVal = A.setVal;
  const C = { armed: null, extraChains: [], src: null, map: {}, poses: {} };
  const hex = c => '#' + c.map(v => Math.round(M.clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  const unhex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

  // =================== định nghĩa rig ===================
  function renderMap() { const sc = TS(), el = $('bodyMap'); if (!sc) { el.innerHTML = ''; return; } const R = SK.roles(sc);
    el.innerHTML = CTRL.SLOTS.map(([r, lb, cx, ry]) => { const j = R[r], req = CTRL.REQUIRED.includes(r); const cls = C.armed === r ? 'armed' : j != null ? 'ok' : req ? 'miss' : '';
      return `<button data-r="${r}" class="${cls}" style="grid-column:${cx};grid-row:${ry + 1}">${lb}<small>${j != null ? A.esc(sc.nodes[j].name.replace(/^.*[:|]/, '')) : '—'}</small></button>`; }).join(''); }
  $('bodyMap').onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; C.armed = C.armed === b.dataset.r ? null : b.dataset.r; $('dArmed').style.display = C.armed ? '' : 'none';
    $('dArmed').textContent = C.armed ? 'Chạm xương cho: ' + b.textContent.replace(/—.*$/, '') : ''; if (C.armed) { A.setMode('view'); status('Chạm khớp trong viewport để gán ' + C.armed); } renderMap(); };
  (A.onSelect = A.onSelect || []).push(j => { const sc = TS(); if (sc && j != null) syncShapeUI(j);
    if (!C.armed || j == null || !sc) return; const role = C.armed; const mj = CTRL.assign(sc, role, j, $('dMirror').checked); C.armed = null; $('dArmed').style.display = 'none';
    log(`Định nghĩa: ${role} = ${sc.nodes[j].name}${mj != null ? ` (+ đối xứng ${sc.nodes[mj].name})` : ''}`); afterDefChange(); });
  function afterDefChange() { renderMap(); const sc = TS(); if (sc) { delete sc.shapes; } A.U.layer && A.buildLayer && A.buildLayer(); renderIssues(CTRL.validate(TS())); }
  function renderIssues(iss) { $('defIssues').innerHTML = iss.map(([st, m]) => `<tr><td><span class="st ${st}">${st}</span></td><td>${A.esc(m)}</td></tr>`).join(''); }
  $('bDefAuto').onclick = () => { const sc = TS(); if (!sc) return; CTRL.resetDef(sc); afterDefChange(); status('Đã nhận lại vai trò theo tên'); };
  $('bDefClear').onclick = () => { const sc = TS(); if (!sc || !C.armed) return status('Chạm 1 ô vai trò trước'); CTRL.assign(sc, C.armed, null, false); C.armed = null; $('dArmed').style.display = 'none'; afterDefChange(); };
  $('bDefCheck').onclick = () => { const sc = TS(); if (sc) renderIssues(CTRL.validate(sc)); };
  $('bDefSave').onclick = () => { const sc = TS(); if (!sc) return; A.dl(new TextEncoder().encode(JSON.stringify(CTRL.exportDef(sc), null, 1)), (sc.name || 'rig') + '_dinhnghia.json', 'application/json'); };
  $('fDef').onchange = async e => { const f = e.target.files[0], sc = TS(); if (!f || !sc) return; try { const r = CTRL.importDef(sc, JSON.parse(await f.text())); log(`Mở định nghĩa: ${r.roles} vai trò${r.miss.length ? ', không thấy xương: ' + r.miss.join(', ') : ''}`); renderMap(); renderIssues(CTRL.validate(sc)); syncShapeUI(U.sel); } catch (err) { log('Định nghĩa lỗi:', err.message); } };
  $('bDefApply').onclick = () => { if (S.take) { A.solveNow(); status('Đã giải lại theo định nghĩa'); } else status('Chưa có mocap để giải'); };

  // =================== hình điều khiển ===================
  for (const t of CTRL.TYPES) $('sType').add(new Option(CTRL.TYPE_VI[t] || t, t));
  let shBusy = false;
  function syncShapeUI(j) { const sc = TS(); if (!sc || j == null) { $('sBone').textContent = '— chạm xương hoặc hình —'; return; } CTRL.ensureShapes(sc); const s = sc.shapes[sc.nodes[j].name];
    $('sBone').textContent = sc.nodes[j].name; shBusy = true; const v = s || { type: 'circle', size: 0.04, along: 0.5, off: [0, 0, 0], rot: [0, 0, 0], color: [0.6, 0.6, 0.6] };
    $('sType').value = v.type; setVal('sSize', v.size); setVal('sAlong', v.along ?? 0); ['sOX', 'sOY', 'sOZ'].forEach((id, i) => setVal(id, (v.off || [0, 0, 0])[i])); ['sRX', 'sRY', 'sRZ'].forEach((id, i) => setVal(id, (v.rot || [0, 0, 0])[i]));
    $('sColor').value = hex(v.color || [0.6, 0.6, 0.6]); $('sHide').checked = !s || !!v.hidden; shBusy = false; }
  function applyShapeUI() { const sc = TS(), j = U.sel; if (shBusy || !sc || j == null) return; const s = { type: $('sType').value, size: val('sSize'), along: val('sAlong'), off: [val('sOX'), val('sOY'), val('sOZ')], rot: [val('sRX'), val('sRY'), val('sRZ')], color: unhex($('sColor').value), hidden: $('sHide').checked };
    const m = CTRL.setShape(sc, j, s, $('shMirror').checked); $('modeHint').textContent = m ? `Đã đối xứng sang ${m}` : ''; }
  for (const id of ['sType', 'sSize', 'sAlong', 'sOX', 'sOY', 'sOZ', 'sRX', 'sRY', 'sRZ', 'sColor', 'sHide']) { $(id).addEventListener('input', applyShapeUI); $(id).addEventListener('change', applyShapeUI); if ($(id + 'N')) $(id + 'N').addEventListener('change', applyShapeUI); }
  $('bShAuto').onclick = () => { const sc = TS(); if (!sc) return; sc.shapes = CTRL.autoShapes(sc); syncShapeUI(U.sel); status('Đã tạo lại hình tự động'); };
  $('bShMirL').onclick = () => { const sc = TS(); if (sc) status('Đối xứng ' + CTRL.mirrorAll(sc, 'L') + ' hình trái → phải'); };
  $('bShMirR').onclick = () => { const sc = TS(); if (sc) status('Đối xứng ' + CTRL.mirrorAll(sc, 'R') + ' hình phải → trái'); };
  $('bShBig').onclick = () => { const sc = TS(); if (sc) { CTRL.scaleAll(sc, 1.2); syncShapeUI(U.sel); } }; $('bShSmall').onclick = () => { const sc = TS(); if (sc) { CTRL.scaleAll(sc, 1 / 1.2); syncShapeUI(U.sel); } };
  A.shapePick = (x, y, r) => { const it = TI(); if (!$('sShow').checked || !it || !it.W || it.sc !== TS()) return null; return CTRL.pickShape(TS(), it.W, x, y, Math.max(8, r), VIEW.projector(), it.offset); };
  /* chế độ ◇ Hình: kéo ngang = cỡ, Shift = dời (theo khung xương), tự đối xứng */
  A.TOOLS.shape = { down(x, y, e) { const it = TI(), sc = TS(); if (!it || !it.W || !sc) return false; const j = A.shapePick(x, y, e.pointerType === 'touch' ? 26 : 14) ?? null; let jj = j;
      if (jj == null) { const pr = VIEW.projector(); let bd = (e.pointerType === 'touch' ? 30 : 16) ** 2; for (const q of sc.joints) { const p = pr(M.add(M.m4pos(it.W[q]), it.offset)); const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; jj = q; } } }
      if (jj == null) return false; A.select(jj); CTRL.ensureShapes(sc); const s = sc.shapes[sc.nodes[jj].name]; if (!s) { CTRL.setShape(sc, jj, { type: 'circle', size: 0.04, along: 0.5, off: [0, 0, 0], rot: [0, 0, 0], color: [1, 0.85, 0.25] }, $('shMirror').checked); }
      const T = CTRL.shapeMat(sc, jj, sc.shapes[sc.nodes[jj].name], it.W); this.d = { j: jj, x0: x, y0: y, s0: JSON.parse(JSON.stringify(sc.shapes[sc.nodes[jj].name])), o0: T.o, pl0: VIEW.onPlane(x, y, T.o), move: e.shiftKey }; return true; },
    move(x, y, e) { const d = this.d, sc = TS(), it = TI(); if (!d) return; const s = JSON.parse(JSON.stringify(d.s0));
      if (d.move || e.shiftKey) { const dw = M.sub(VIEW.onPlane(x, y, d.o0), d.pl0); const f = CTRL.frames(sc).map.get(d.j); const B = M.m3mul(M.m4rot3(it.W[d.j]), f.B); const dl = M.scl(M.m3v(M.m3T(B), dw), 1 / CTRL.frames(sc).H); s.off = M.add(s.off || [0, 0, 0], dl); }
      else s.size = Math.max(0.002, d.s0.size * Math.exp((x - d.x0) * 0.01));
      const m = CTRL.setShape(sc, d.j, s, $('shMirror').checked); syncShapeUI(d.j); $('modeHint').textContent = `Cỡ ${s.size.toFixed(3)} · lệch ${s.off.map(v => v.toFixed(3)).join(', ')}${m ? ' · đối xứng → ' + m : ''}`; },
    up() { this.d = null; } };

  // =================== remap ===================
  for (const [k, v] of Object.entries(SK.PRESETS)) $('rnPreset').add(new Option(v.label, k));
  async function loadSource(sc, name) { C.src = sc; $('rmClip').innerHTML = (sc.anims || []).map((a, i) => `<option value="${i}">${A.esc(a.name || 'clip ' + i)} · ${a.n} frame</option>`).join('');
    if (!sc.anims || !sc.anims.length) { $('rmInfo').textContent = 'Nguồn không có animation'; $('bRmGo').disabled = true; return; } autoMap(); log(`Nguồn remap: ${name} — ${sc.joints.length} xương, ${sc.anims.length} clip`); }
  $('fRemap').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const buf = await f.arrayBuffer(); let sc;
      if (/\.bvh$/i.test(f.name)) { sc = BVH.parse(new TextDecoder().decode(buf)); } else if (/\.fbx$/i.test(f.name)) sc = await FBX.parse(buf); else sc = GLTF.parse(buf); sc.name = f.name.replace(/\.[^.]+$/, ''); await loadSource(sc, f.name); } catch (err) { log('Nguồn remap lỗi:', err.message); } };
  $('bRmCur').onclick = () => { const sc = TS(); if (!sc) return; const src = { ...sc, anims: [...(sc.anims || []), ...(S.clips || []).map(c => c.anim || c).filter(a => a && a.tracks), ...(S.anim ? [S.anim] : [])] };
    const uniq = []; for (const a of src.anims) if (!uniq.includes(a)) uniq.push(a); src.anims = uniq; loadSource(src, sc.name + ' (rig hiện tại)'); status('Giờ mở / tạo rig đích khác rồi bấm Remap'); };
  function autoMap() { if (!C.src || !TS()) return; C.map = CTRL.autoMap(C.src, TS()); renderMapTable(); }
  function renderMapTable() { const sc = TS(), src = C.src; if (!sc || !src) return; const opts = '<option value="">—</option>' + src.joints.map(j => `<option>${A.esc(src.nodes[j].name)}</option>`).join('');
    $('rmTable').innerHTML = sc.joints.map(j => { const n = sc.nodes[j].name; return `<div class="rmrow"><span title="${A.esc(n)}">${A.esc(n.replace(/^.*[:|]/, ''))}</span><select data-n="${A.esc(n)}">${opts}</select></div>`; }).join('');
    $('rmTable').querySelectorAll('select').forEach(s => { s.value = C.map[s.dataset.n] || ''; });
    const n = Object.keys(C.map).length; $('rmInfo').innerHTML = `Ghép <b>${n}</b> / ${sc.joints.length} xương đích (nguồn ${src.joints.length} xương). Sửa từng dòng nếu cần.`; $('bRmGo').disabled = !n; }
  $('rmTable').addEventListener('change', e => { const s = e.target.closest('select'); if (!s) return; if (s.value) C.map[s.dataset.n] = s.value; else delete C.map[s.dataset.n]; renderMapTable(); });
  $('bRmAuto').onclick = autoMap; $('bRmMirMap').onclick = () => { if (!C.src) return; C.map = CTRL.mirrorMapping(C.src, C.map); renderMapTable(); };
  $('bRmSave').onclick = () => A.dl(new TextEncoder().encode(JSON.stringify({ format: 'bvhhtml-remap', map: C.map }, null, 1)), 'remap.json', 'application/json');
  $('fRmMap').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const j = JSON.parse(await f.text()); C.map = j.map || j; renderMapTable(); } catch (err) { log('Bảng remap lỗi:', err.message); } };
  $('bRmGo').onclick = () => { const sc = TS(); if (!sc || !C.src) return; const a = C.src.anims[+$('rmClip').value || 0]; if (!a) return; const t0 = performance.now();
    try { const r = CTRL.retarget(C.src, a, sc, C.map, { root: $('rmRoot').value, align: $('rmAlign').checked, mirror: $('rmMirror').checked, name: (a.name || 'clip') + '_remap' });
      A.setAnim(r.anim); S.clips = S.clips || []; log(`Remap "${a.name}" → ${sc.name}: ${r.pairs} xương, ${r.anim.n} frame, tỉ lệ root ×${r.scale.toFixed(3)}, ${(performance.now() - t0).toFixed(0)} ms`); status('Đã remap — có thể Thêm clip ở tab 3 / Xuất ở tab 4'); S.playing = true; $('bPlay').textContent = '❚❚';
    } catch (err) { log('Remap lỗi:', err.message); } };
  $('bRename').onclick = async () => { const sc = TS(); if (!sc) return; const L = CTRL.renameRig(sc, $('rnPreset').value); $('rnInfo').innerHTML = `Đổi ${L.length} tên: ${L.slice(0, 8).map(([a, b]) => `${A.esc(a)} → <b>${A.esc(b)}</b>`).join(', ')}${L.length > 8 ? '…' : ''}`; log(`Đổi tên ${L.length} xương theo ${$('rnPreset').value}`); A.renderRoles && A.renderRoles(); renderMap(); };
  $('bStrip').onclick = () => { const sc = TS(); if (!sc) return; const n = CTRL.stripPrefix(sc); $('rnInfo').textContent = `Bỏ tiền tố ${n} xương`; renderMap(); };

  // =================== tab 8 mở rộng ===================
  // --- giới hạn khớp
  A.post = (p, joints) => { if ($('lOn').checked) POSEX.clampPose(TS(), p, joints); };
  function syncLimit(j) { const sc = TS(); if (!sc || j == null) { $('lCur').innerHTML = ''; return; } const L = POSEX.limitOf(sc, j); const p = POSE.sample(sc, S.anim, A.frameK()); const e = POSEX.boneEuler(sc, p, j);
    $('lCur').innerHTML = `<b>Khung xương</b><span class="mono">gập ${e[0].toFixed(1)}° · xoắn ${e[1].toFixed(1)}° · nghiêng ${e[2].toFixed(1)}°</span><b>Giới hạn</b><span class="mono">${L ? `X[${L[0]},${L[1]}] Y[${L[2]},${L[3]}] Z[${L[4]},${L[5]}]` : 'không'}</span>`;
    if (L) ['lXmin', 'lXmax', 'lYmin', 'lYmax', 'lZmin', 'lZmax'].forEach((id, i) => setVal(id, L[i])); }
  A.onSelect.push(j => syncLimit(j));
  const setLim = (j, L) => { const sc = TS(); sc.limits = sc.limits || {}; sc.limits[sc.nodes[j].name] = L; const mn = RIG.swapName(sc.nodes[j].name); if (mn !== sc.nodes[j].name && sc.nodes.some(n => n.name === mn)) sc.limits[mn] = L ? L.slice() : L; };
  $('bLSet').onclick = () => { if (U.sel == null) return status('Chọn xương trước'); setLim(U.sel, ['lXmin', 'lXmax', 'lYmin', 'lYmax', 'lZmin', 'lZmax'].map(val)); syncLimit(U.sel); status('Đã đặt giới hạn'); };
  $('bLFree').onclick = () => { if (U.sel == null) return; setLim(U.sel, null); syncLimit(U.sel); };
  $('bLReset').onclick = () => { const sc = TS(); if (sc) { delete sc.limits; syncLimit(U.sel); status('Giới hạn người chuẩn'); } };
  $('bLCheck').onclick = () => { const sc = TS(); if (!sc || !S.anim) return; const r = POSEX.checkClip(sc, S.anim);
    $('lReport').innerHTML = r.length ? '<tr><th>Xương</th><th>Số frame vượt</th><th>Vượt tối đa</th></tr>' + r.slice(0, 20).map(x => `<tr><td>${A.esc(x.name)}</td><td class="mono">${x.frames}</td><td class="mono">${x.max.toFixed(1)}°</td></tr>`).join('') : '<tr><td><span class="st PASS">PASS</span> Không xương nào vượt giới hạn</td></tr>'; };
  $('bLClamp').onclick = () => { const sc = TS(); if (!sc || !S.anim) return; const snap = POSE.snapshot(S.anim, sc.joints); const n = POSEX.clampClip(sc, S.anim); U.undo.push({ anim: S.anim, snap }); U.ver++; status(`Kẹp ${n} lượt khớp vào giới hạn`); $('bLCheck').click(); };
  // --- động lực phụ
  function dynChains() { const sc = TS(); if (!sc) return []; const auto = POSEX.autoChains(sc); const out = [...auto]; for (const c of C.extraChains) if (c.every(j => sc.joints.includes(j)) && !out.some(o => o[0] === c[0])) out.push(c); return out; }
  function dynInfo() { const sc = TS(); const ch = dynChains(); $('dynInfo').innerHTML = ch.length ? `${ch.length} chuỗi: ` + ch.map(c => `${A.esc(sc.nodes[c[0]].name)} (${c.length})`).join(', ') : 'Chưa có chuỗi — rig không có xương đuôi/tóc/tai…; chọn 1 xương rồi bấm “+ Chuỗi từ xương chọn”.'; }
  $('bDynAdd').onclick = () => { if (U.sel == null) return status('Chọn xương gốc của chuỗi'); const ch = POSEX.chainFrom(TS(), U.sel); if (ch.length < 2) return status('Xương này không có con'); C.extraChains.push(ch); dynInfo(); };
  $('bDynClr').onclick = () => { C.extraChains = []; dynInfo(); };
  $('bDynGo').onclick = () => { const sc = TS(); if (!sc) return; const ch = dynChains(); if (!ch.length) return status('Chưa có chuỗi động lực'); const anim = A.ensureAnim(); const snap = POSE.snapshot(anim, sc.joints);
    const n = POSEX.simulate(sc, anim, ch, { stiff: val('dStiff'), damp: val('dDamp'), gravity: val('dGrav') }); U.undo.push({ anim, snap }); U.ver++; log(`Động lực phụ: ${ch.length} chuỗi × ${n} frame`); status('Đã nướng động lực (hoàn tác được)'); };
  // --- trọng tâm
  S.hooks.push(() => { if (!$('cOn').checked || !TI() || !TI().W || TI().sc !== TS()) return; const sc = TS(), W = TI().W, c = POSEX.com(sc, W, val('cHead')); if (!c) return; const g = SK.height(sc).lo;
    VIEW.overlay.big.push([...c, 1, 0.3, 0.9, 1]); VIEW.overlay.lines.push([[...c, 1, 0.3, 0.9, 0.8], [c[0], g, c[2], 1, 0.3, 0.9, 0.8]]); VIEW.overlay.handles.push([c[0], g, c[2], 1, 0.3, 0.9, 1]);
    const poly = POSEX.support(sc, W); for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; VIEW.overlay.lines.push([[a[0], g + 0.002, a[1], 0.3, 1, 0.5, 0.9], [b[0], g + 0.002, b[1], 0.3, 1, 0.5, 0.9]]); }
    const ok = POSEX.inside(poly, [c[0], c[2]], 0.02 * (SK.height(sc).h || 1)); const t = performance.now(); if (!C.cT || t - C.cT > 250) { C.cT = t; $('cInfo').innerHTML = `Trọng tâm cao ${((c[1] - g) * 100).toFixed(1)} cm · ${poly.length ? (ok ? '<span class="st PASS">THĂNG BẰNG</span> chiếu rơi trong vùng chân' : '<span class="st WARN">LỆCH</span> chiếu nằm ngoài vùng chân') : 'không chân nào chạm đất (đang nhảy?)'}`; } });
  // --- shapes vẽ mỗi khung
  S.hooks.push(() => { if (!$('sShow').checked || !TI() || !TI().W || TI().sc !== TS()) return; for (const l of CTRL.allLines(TS(), TI().W, U.sel, TI().offset)) VIEW.overlay.lines.push(l); });
  // --- thư viện tư thế
  for (const [k, v] of Object.entries(POSEX.PRESETS)) $('plPreset').add(new Option(v, k));
  function renderSaved() { $('plSaved').innerHTML = Object.keys(C.poses).map(n => `<option>${A.esc(n)}</option>`).join('') || '<option value="">(trống)</option>'; }
  $('bPlApply').onclick = () => A.quickEdit(p => { const q = POSEX.presetPose(TS(), $('plPreset').value, p); p.r = q.r; p.t = q.t; if ($('lOn').checked) POSEX.clampPose(TS(), p); return TS().joints; }, 'Tư thế: ' + POSEX.PRESETS[$('plPreset').value]);
  $('bPlSave').onclick = () => { const sc = TS(); if (!sc) return; const n = $('plName').value.trim() || 'Tư thế ' + (Object.keys(C.poses).length + 1); C.poses[n] = POSE.copyPose(POSE.sample(sc, S.anim, A.frameK())); renderSaved(); $('plSaved').value = n; status('Đã lưu “' + n + '”'); };
  $('bPlUse').onclick = () => { const c = C.poses[$('plSaved').value]; if (!c) return; A.quickEdit(p => { POSE.pastePose(p, c); return TS().joints; }, 'Áp “' + $('plSaved').value + '”'); };
  $('bPlDel').onclick = () => { delete C.poses[$('plSaved').value]; renderSaved(); };
  $('bPlExport').onclick = () => A.dl(new TextEncoder().encode(JSON.stringify({ format: 'bvhhtml-poses', poses: C.poses })), 'thu_vien_tu_the.json', 'application/json');
  $('fPl').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const j = JSON.parse(await f.text()); Object.assign(C.poses, j.poses || j); renderSaved(); status('Đã nhập ' + Object.keys(j.poses || j).length + ' tư thế'); } catch (err) { log(err.message); } };
  renderSaved();
  // --- chuyển tiếp
  $('bTA').onclick = () => { $('tA').value = A.frameK(); }; $('bTB').onclick = () => { $('tB').value = A.frameK(); };
  $('bTFill').onclick = () => { const sc = TS(); if (!sc) return; const anim = A.ensureAnim(); let a = Math.round(val('tA')), b = Math.round(val('tB')); if (a > b) [a, b] = [b, a]; a = M.clamp(a, 0, anim.n - 1); b = M.clamp(b, 0, anim.n - 1);
    const snap = POSE.snapshot(anim, sc.joints); const n = POSEX.inbetween(sc, anim, a, b, $('tEase').value); U.undo.push({ anim, snap }); U.ver++; status(`Nội suy ${n} frame giữa ${a} → ${b}`); };
  $('bTMix').onclick = () => { const sc = TS(); if (!sc || !S.anim) return; const pa = POSE.sample(sc, S.anim, val('tA')), pb = POSE.sample(sc, S.anim, val('tB')); A.quickEdit(p => { const q = POSEX.blendPose(pa, pb, val('tMix')); p.r = q.r; p.t = q.t; return sc.joints; }, 'Đã pha A↔B ' + val('tMix')); };

  // =================== đồng bộ khi đổi rig ===================
  S.onTarget.push(() => { C.armed = null; renderMap(); dynInfo(); syncShapeUI(null); if (C.src) autoMap(); $('defIssues').innerHTML = ''; });
  document.querySelector('[data-t=def]').addEventListener('click', () => { renderMap(); if (TS()) renderIssues(CTRL.validate(TS())); });
  const init = () => { if (TS()) { renderMap(); dynInfo(); } else setTimeout(init, 250); }; init();
  Object.assign(A, { C, renderMap, autoMapRemap: autoMap, loadSource });
})();
