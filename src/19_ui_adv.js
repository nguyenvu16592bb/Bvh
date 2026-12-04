/* ===================================================================================
   19_ui_adv.js — tab 10 · Nâng cao (Auto-Rig, Smart Rig, preset rig, module, ràng buộc, retarget hàng loạt, lăn chân)
   + chụp frame / kiểm thử hình ở tab 5.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, U = A.U, $ = id => document.getElementById(id), log = A.log, status = A.status; Object.assign(A, { ADV, CAP });
  const TS = () => S.target, TI = () => S.targetItem, val = id => +$(id).value;
  const X = { cons: [], userPre: {} };
  for (const [k, v] of Object.entries(RIG.PROPS)) $('arKind').add(new Option(v.label, k));
  for (const [k, v] of Object.entries(SK.PRESETS)) $('arNames').add(new Option(v.label, k));
  const sleep = t => new Promise(r => setTimeout(r, t));
  // ---------- Auto-Rig ----------
  $('bAutoRig').onclick = async () => { const src = A.U && (window.BVHAPP.U.rawMesh) ? { ...SK.newScene(A.U.rawMesh.name), meshes: A.U.rawMesh.meshes } : TS(); if (!src || !src.meshes.length) return status('Chưa có mesh: mở mesh ở tab 6 hoặc rig đích có mesh');
    $('bAutoRig').disabled = true; $('arLog').textContent = 'Đang voxel hoá + tối ưu…'; await sleep(30);
    try { const r = ADV.autoRig(src, { kind: $('arKind').value || null, yaw: $('arYaw').value === '' ? null : +$('arYaw').value, names: $('arNames').value, fingers: $('arFingers').checked, res: val('arRes'), iters: val('arIt'), refine: $('arRefine').checked });
      await A.setTarget(r.sc); $('arLog').innerHTML = r.log.map(A.esc).join('<br>') + `<br>Tổng ${(r.ms / 1000).toFixed(1)} s · ${r.voxels} voxel trong thân`; log('Auto-Rig: ' + r.log.join(' · ')); status('Auto-Rig xong');
    } catch (e) { $('arLog').textContent = 'Lỗi: ' + e.message; log('Auto-Rig lỗi:', e.message); } finally { $('bAutoRig').disabled = false; } };
  // ---------- Smart Rig ----------
  function scan() { const sc = TS(); if (!sc) return; const iss = ADV.analyze(sc); $('smartTbl').innerHTML = iss.map(i => `<tr><td><span class="st ${i.level}">${i.level}</span></td><td>${A.esc(i.msg)}</td><td>${ADV.fix && i.id !== 'ok' && i.id !== 'def' && i.id !== 'norig' ? `<button class="tbtn" data-fix="${i.id}">Sửa</button>` : ''}</td></tr>`).join(''); }
  async function refreshTarget(msg) { const sc = TS(); await A.setTarget(sc); scan(); if (msg) { log('Smart Rig: ' + msg); status(msg); } }
  $('bSmartScan').onclick = scan;
  $('smartTbl').onclick = async e => { const b = e.target.closest('[data-fix]'); if (!b) return; try { const r = ADV.fix(TS(), b.dataset.fix); await refreshTarget(r || 'Không có gì để sửa'); } catch (err) { log('Sửa lỗi:', err.message); } };
  $('bSmartFix').onclick = async () => { try { const L = ADV.fixAll(TS()); await refreshTarget(L.length ? L.join(' · ') : 'Không có lỗi cần sửa'); } catch (err) { log('Smart Rig lỗi:', err.message); } };
  $('bSmartT').onclick = async () => { try { await refreshTarget(ADV.toTPose(TS())); } catch (err) { log(err.message); } };
  $('bSmartOrient').onclick = async () => { try { await refreshTarget('Chuẩn hoá trục ' + ADV.normalizeOrient(TS()) + ' xương'); } catch (err) { log(err.message); } };
  // ---------- preset rig ----------
  function renderPre() { const all = { ...ADV.RPRE, ...X.userPre }; $('rpSel').innerHTML = Object.entries(all).map(([k, v]) => `<option value="${A.esc(k)}">${A.esc(v.label)}${X.userPre[k] ? ' (của bạn)' : ''}</option>`).join(''); preInfo(); }
  function preInfo() { const d = { ...ADV.RPRE, ...X.userPre }[$('rpSel').value]; if (!d) return; $('rpInfo').textContent = `Tỉ lệ: ${RIG.PROPS[d.kind]?.label || d.kind} · tên ${d.names} · ${d.fingers ? 'có ngón' : 'không ngón'} · module: ${(d.mods || []).map(m => ADV.MODS[m[0]]?.label || m[0]).join(', ') || 'không'}`; }
  $('rpSel').onchange = preInfo;
  $('bRpBuild').onclick = async () => { const d = { ...ADV.RPRE, ...X.userPre }[$('rpSel').value]; if (!d) return; try { const sc = ADV.buildPreset(d, { withMesh: $('rpMesh').checked }); await A.setTarget(sc); log(`Preset "${d.label}": ${sc.joints.length} xương`); status('Đã dựng preset'); } catch (e) { log('Preset lỗi:', e.message); } };
  $('bRpSave').onclick = () => { const sc = TS(); const p = A.params ? A.params() : null; const name = $('rpName').value.trim() || 'Preset ' + (Object.keys(X.userPre).length + 1);
    X.userPre['u_' + name] = { label: name, kind: $('bKind').value, params: p ? Object.fromEntries(Object.entries(p).filter(([k, v]) => typeof v === 'number' || typeof v === 'boolean')) : {}, names: $('bNames').value, fingers: $('bFingers').checked, mods: (sc && sc.modules || []).map(m => [m.type, m.o]) };
    try { localStorage.setItem('bvh_rig_presets', JSON.stringify(X.userPre)); } catch (e) { } renderPre(); $('rpSel').value = 'u_' + name; preInfo(); status('Đã lưu preset “' + name + '”'); };
  $('bRpExport').onclick = () => A.dl(new TextEncoder().encode(JSON.stringify({ format: 'bvhhtml-rigpresets', presets: X.userPre }, null, 1)), 'rig_presets.json', 'application/json');
  $('fRp').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const j = JSON.parse(await f.text()); Object.assign(X.userPre, j.presets || j); try { localStorage.setItem('bvh_rig_presets', JSON.stringify(X.userPre)); } catch (e2) { } renderPre(); } catch (err) { log(err.message); } };
  try { X.userPre = JSON.parse(localStorage.getItem('bvh_rig_presets') || '{}') || {}; } catch (e) { X.userPre = {}; } renderPre();
  // ---------- module ----------
  for (const [k, v] of Object.entries(ADV.MODS)) $('mdType').add(new Option(v.label, k));
  $('mdType').onchange = () => { const p = ADV.MODS[$('mdType').value].p; if (p.count != null) A.setVal('mdCount', p.count); if (p.len != null) A.setVal('mdLen', p.len); if (p.chains != null) A.setVal('mdChains', p.chains); }; $('mdType').value = 'tail'; $('mdType').onchange();
  $('bMdAdd').onclick = async () => { const sc = TS(); if (!sc) return; const t = $('mdType').value; const o = { count: val('mdCount'), len: val('mdLen'), chains: val('mdChains'), side: $('mdSide').value, name: $('mdName').value.trim() || undefined, parent: U.sel ?? undefined };
    try { const r = ADV.addModule(sc, t, o); if ($('mdRebind').checked && sc.meshes.length) RIG.bind(sc, {}); await A.setTarget(sc); $('mdInfo').textContent = `Thêm ${ADV.MODS[t].label}: ${r.added} xương (tổng ${sc.joints.length})`; log($('mdInfo').textContent); } catch (e) { log('Module lỗi:', e.message); status(e.message); } };
  $('bMdDel').onclick = async () => { const sc = TS(); if (!sc || U.sel == null) return status('Chọn xương cần xoá'); const n = ADV.removeBones(sc, [sc.nodes[U.sel].name]); await A.setTarget(sc); $('mdInfo').textContent = `Đã xoá ${n} nút`; };
  // ---------- ràng buộc ----------
  for (const [k, v] of Object.entries(ADV.CTYPES)) $('csType').add(new Option(v, k));
  function srcList() { const sc = TS(); if (!sc) return; $('csSrc').innerHTML = '<option value="">— (điểm trước mặt)</option>' + sc.joints.map(j => `<option value="${j}">${A.esc(sc.nodes[j].name)}</option>`).join(''); }
  function renderCons() { const sc = TS(); $('csTable').innerHTML = X.cons.length ? '<tr><th></th><th>Ràng buộc</th><th>Mức</th><th></th></tr>' + X.cons.map((c, i) => `<tr><td><input type="checkbox" data-i="${i}" data-k="on" ${c.on ? 'checked' : ''}></td><td>${A.esc(c.label)}</td><td><input type="range" min="0" max="1" step="0.05" value="${c.influence}" data-i="${i}" data-k="inf"></td><td><button class="tbtn" data-i="${i}" data-k="del">✕</button></td></tr>`).join('') : '<tr><td class="mono">Chưa có ràng buộc</td></tr>'; }
  $('csTable').addEventListener('input', e => { const i = e.target.dataset.i; if (i == null) return; const c = X.cons[+i]; if (e.target.dataset.k === 'inf') c.influence = +e.target.value; if (e.target.dataset.k === 'on') c.on = e.target.checked; });
  $('csTable').addEventListener('click', e => { const i = e.target.dataset.i; if (i == null || e.target.dataset.k !== 'del') return; X.cons.splice(+i, 1); renderCons(); });
  $('bCsAdd').onclick = () => { const sc = TS(); if (!sc) return; const t = $('csType').value; if (t === 'floor') return $('bCsFloor').click(); if (U.sel == null) return status('Chọn xương chịu ràng buộc'); const src = $('csSrc').value === '' ? null : +$('csSrc').value;
    const c = { type: t, bone: U.sel, on: true, influence: 1, label: `${ADV.CTYPES[t]}: ${sc.nodes[U.sel].name}${src != null ? ' ← ' + sc.nodes[src].name : ''}` };
    if (t === 'aim' || t === 'copyPos') { if (src != null) c.targetBone = src; else { const W = TI().W; c.point = M.add(M.m4pos(W[U.sel]), M.scl(POSE.frontOf(sc), SK.height(sc).h)); } }
    if (t === 'copyRot' || t === 'childOf' || t === 'twist') { if (src == null) return status('Chọn xương nguồn'); c.src = src; c.mirror = $('csMirror').checked; if (t === 'childOf') { const W = TI().W; c.W0 = W.map(m => Float64Array.from(m)); } }
    X.cons.push(c); renderCons(); };
  $('bCsTwist').onclick = () => { const sc = TS(); if (!sc) return; const L = ADV.twistConstraints(sc); if (!L.length) return status('Rig chưa có xương xoắn — thêm module “Xương xoắn”'); X.cons.push(...L); renderCons(); };
  $('bCsFloor').onclick = () => { X.cons.push({ type: 'floor', on: true, influence: 1, label: 'Chân không xuyên sàn' }); renderCons(); };
  $('bCsBake').onclick = () => { const sc = TS(); if (!sc || !X.cons.length) return; const anim = A.ensureAnim(); const snap = POSE.snapshot(anim, sc.joints); const n = ADV.bakeConstraints(sc, anim, X.cons); U.undo.push({ anim, snap }); U.ver++; for (const c of X.cons) c.on = false; renderCons(); log(`Nướng ${X.cons.length} ràng buộc vào ${n} frame`); };
  $('bCsClear').onclick = () => { X.cons = []; renderCons(); };
  S.hooks.push(f => { if (!X.cons.some(c => c.on) || !S.anim || !TI() || TI().sc !== TS() || U.mode === 'bone') return; const sc = TS(); const p = ADV.evalConstraints(sc, POSE.sample(sc, S.anim, f), X.cons, f); VIEW.poseW(TI(), POSE.world(p));
    for (const c of X.cons) if (c.on && c.point) VIEW.overlay.handles.push([...c.point, 0.4, 1, 0.8, 1]); });
  S.preExport.push(() => { if (X.cons.some(c => c.on) && S.anim) { const n = ADV.bakeConstraints(TS(), S.anim, X.cons); for (const c of X.cons) c.on = false; renderCons(); log(`Tự nướng ràng buộc trước khi xuất (${n} frame)`); } });
  // ---------- retarget hàng loạt ----------
  function lockFeet(sc, anim) { const R = SK.roles(sc), H = SK.height(sc).h || 1, g = SK.height(sc).lo; let segs = 0;
    for (const s of ['L', 'R']) { const ch = POSE.chainsOf(sc)['leg' + s]; if (!ch) continue; const P = []; for (let k = 0; k < anim.n; k++) P.push(M.m4pos(SK.worldAt(sc, anim, k)[R['foot_' + s]]));
      const minY = Math.min(...P.map(p => p[1])); const con = P.map((p, k) => { const v = k ? M.dist(p, P[k - 1]) * anim.fps : 0; return p[1] - minY < 0.03 * H && v < 0.35 * H; });
      let k = 0; while (k < anim.n) { if (!con[k]) { k++; continue; } let e = k; while (e + 1 < anim.n && con[e + 1]) e++; const anc = P[k].slice(); segs++;
        for (let q = Math.max(0, k - 2); q <= Math.min(anim.n - 1, e + 2); q++) { const w = q < k ? 1 - (k - q) / 3 : q > e ? 1 - (q - e) / 3 : 1; const p = POSE.sample(sc, anim, q), W = POSE.world(p); const cur = M.m4pos(W[ch.joints[2]]);
          const T = M.lerp3(cur, [anc[0], cur[1], anc[2]], w); POSE.twoBone(p, ...ch.joints, T, POSE.poleOf(W, ch, sc), { keepEnd: true }); POSE.writeFrame(anim, q, p, ch.joints); } k = e + 1; } }
    return segs; }
  $('bRbGo').onclick = async () => { const C = A.C, sc = TS(); if (!C || !C.src || !sc) return status('Chọn nguồn remap ở tab 9 trước'); if (!Object.keys(C.map).length) A.autoMapRemap(); const out = [];
    for (const a of C.src.anims) { const r = CTRL.retarget(C.src, a, sc, C.map, { root: $('rmRoot').value, align: $('rmAlign').checked, mirror: $('rmMirror').checked, name: (a.name || 'clip') + '_' + sc.name }); let info = '';
      if ($('rbLock').checked) info += ` · khoá ${lockFeet(sc, r.anim)} lần chạm`; if ($('rbFloor').checked) ADV.bakeConstraints(sc, r.anim, [{ type: 'floor', on: true, influence: 1 }]); if ($('rbLimit').checked) info += ` · kẹp ${POSEX.clampClip(sc, r.anim)} khớp`;
      S.clips.push(r.anim); out.push(`${a.name}: ${r.anim.n} frame${info}`); }
    A.setAnim(S.clips[S.clips.length - 1]); $('rbInfo').innerHTML = out.map(A.esc).join('<br>'); log(`Remap hàng loạt ${out.length} clip → ${sc.name}`); status('Đã thêm ' + out.length + ' clip (tab 3 / tab 4 để xuất)'); };
  // ---------- lăn chân ----------
  $('bFrApply').onclick = () => A.quickEdit(p => { const sc = TS(); if (val('frL')) ADV.footRoll(sc, p, 'L', val('frL')); if (val('frR')) ADV.footRoll(sc, p, 'R', val('frR')); return sc.joints; }, 'Đã lăn bàn chân');
  // ---------- chụp frame / kiểm thử hình ----------
  /* Đội H (v7): mỗi ảnh có id riêng + nút xoá 1 ảnh; nhãn chuẩn "clip · frame k · s";
     tên file tải xuống khử ký tự lạ (trước đây tên file từ tên nhân vật/clip giữ
     nguyên khoảng trắng/ký tự lạ, có thể lưu sai tên trên điện thoại). Ảnh chụp
     chỉ mất khi tải lại trang (giữ trong bộ nhớ + DOM): đổi tab/đổi clip vẫn còn. */
  const shotFile = label => label.replace(/[^\w.-]+/g, '_') + '.png';
  function addShot(label, url) { const id = CAP.nextShotId(); CAP.shots.push({ id, label, url }); const g = $('capGal'); const f = document.createElement('figure'); f.dataset.shot = id;
    f.innerHTML = `<img src="${url}" alt=""><figcaption><span>${A.esc(label)}</span><button class="tbtn capdel" title="Xoá ảnh này">✕</button></figcaption>`;
    f.querySelector('img').onclick = () => CAP.dl(url, shotFile(label));
    f.querySelector('.capdel').onclick = ev => { ev.stopPropagation(); removeShot(id); };
    g.prepend(f); return id; }
  function removeShot(id) { const i = CAP.shots.findIndex(s => s.id === id); if (i >= 0) CAP.shots.splice(i, 1);
    const f = document.querySelector(`#capGal figure[data-shot="${id}"]`); if (f) f.remove(); }
  function clearShots() { CAP.shots.length = 0; $('capGal').innerHTML = ''; }
  $('bCapClear').onclick = () => { if (!CAP.shots.length) return; clearShots(); status('Đã xoá hết ảnh chụp'); };
  $('bCapOne').onclick = () => { if (!TI()) return; const k = S.anim ? A.frameK() : 0; const a = S.anim;
    /* ảnh chụp đơn: căn khung vào nhân vật ở đúng frame k (fit mặc định trong
       CAP.frame, khớp khung hình với bảng frame) và KHÔNG lấy lớp phủ debug
       (điểm mocap / tay nắm / vòng xoay — bảng frame vốn đã tắt), chỉ giữ lưới */
    const url = CAP.frame(TI(), a, k, { view: $('capView').value || null, overlays: false, grid: true });
    const label = CAP.shotLabel(a ? a.name : TS().name, k, a ? a.fps : 0); addShot(label, url); CAP.dl(url, shotFile(label)); };
  $('bCapSheet').onclick = () => { if (!TI()) return; const n = Math.max(2, val('capN')); const a = S.anim; const frames = a ? Array.from({ length: n }, (_, i) => Math.round(i * (a.n - 1) / (n - 1))) : [0];
    const url = CAP.sheet(TI(), a, frames, { view: $('capView').value || 'front', cols: n > 9 ? 4 : 3 });
    const label = `Bảng ${frames.length} frame — ${a ? a.name : 'nghỉ'}${a ? ` · ${(frames[0] / a.fps).toFixed(2)}–${(frames[frames.length - 1] / a.fps).toFixed(2)}s` : ''}`; addShot(label, url); CAP.dl(url, shotFile(label)); };
  $('bCapTest').onclick = async () => { const sc = TS(); if (!sc) return; const anim = S.anim || RIG.romAnim(sc); if (!sc.meshes.length) status('Rig không có mesh: chỉ kiểm thử BVH'); $('bCapTest').disabled = true; status('Đang chụp & so khớp hình…');
    try { const r = await CAP.visualTest(sc, anim, { view: $('capView').value || 'front' }); for (const im of r.imgs) addShot(im.label, im.url); S.testRows = r.rows.concat(S.testRows.filter(x => x.group !== 'M')); A.renderTests(); $('tFilter').value = ''; A.renderTests();
      log(`Kiểm thử hình: ${r.rows.filter(x => x.status === 'PASS').length}/${r.rows.length} PASS`); status('Kiểm thử hình xong (nhóm M)'); } catch (e) { log('Kiểm thử hình lỗi:', e.message); } finally { $('bCapTest').disabled = false; } };
  S.onTarget.push(() => { srcList(); X.cons = X.cons.filter(c => false); renderCons(); $('smartTbl').innerHTML = ''; });
  const init = () => { if (TS()) { srcList(); renderCons(); } else setTimeout(init, 250); }; init();
  Object.assign(A, { X, lockFeet, scanSmart: scan, addShot, removeShot, clearShots });
})();
