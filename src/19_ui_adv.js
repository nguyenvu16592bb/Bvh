"use strict";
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
  /* Đội W (v8): xem lại ảnh lớn (lightbox) — bấm ảnh mở lớn, bấm ✕/nền để đóng;
     nút ↓ tải về từng ảnh (CAP.dl — đã kiểm còn chạy); nút ✕ xoá từng ảnh.
     Lịch sử chụp CHỈ trong phiên làm việc (CAP.shots trong bộ nhớ + DOM):
     tải lại trang là mất — KHÔNG lưu dataURL lớn vào localStorage (mỗi ảnh
     vài trăm KB–vài MB, localStorage chỉ ~5 MB, dễ đầy + làm chậm trang). */
  function openLightbox(url, label) { let lb = $('capLight');
    if (!lb) { lb = document.createElement('div'); lb.id = 'capLight';
      lb.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:12px';
      lb.innerHTML = `<img style="max-width:96vw;max-height:82vh;border:1px solid #555;border-radius:8px"><div style="display:flex;gap:8px;align-items:center"><span style="color:#fff;font:12px sans-serif"></span><button class="btn sec">↓ Tải về</button><button class="btn sec">✕ Đóng</button></div>`;
      lb.addEventListener('click', e => { if (e.target === lb || e.target.textContent === '✕ Đóng') lb.remove(); });
      lb.querySelectorAll('button')[0].onclick = () => CAP.dl(lb.querySelector('img').src, shotFile(lb.querySelector('span').textContent));
      document.body.appendChild(lb); }
    lb.querySelector('img').src = url; lb.querySelector('span').textContent = label; lb.style.display = 'flex'; }
  function renderShot(s) { const g = $('capGal'); if (!g || g.querySelector(`figure[data-shot="${s.id}"]`)) return s.id;
    const f = document.createElement('figure'); f.dataset.shot = s.id;
    f.innerHTML = `<img src="${s.url}" alt=""><figcaption><span>${A.esc(s.label)}</span><button class="tbtn capdl" title="Tải ảnh này về">↓</button><button class="tbtn capdel" title="Xoá ảnh này">✕</button></figcaption>`;
    f.querySelector('img').onclick = () => openLightbox(s.url, s.label);
    f.querySelector('.capdl').onclick = ev => { ev.stopPropagation(); CAP.dl(s.url, shotFile(s.label)); };
    f.querySelector('.capdel').onclick = ev => { ev.stopPropagation(); removeShot(s.id); };
    g.prepend(f); return s.id; }
  function updateShotFigure(id) { const s = CAP.shots.find(x => x.id === id); const f = document.querySelector(`#capGal figure[data-shot="${id}"]`);
    if (!s || !f) return; f.querySelector('img').src = s.url; f.querySelector('figcaption span').textContent = s.label; }
  function addShot(label, url) { const id = CAP.nextShotId(); const s = { id, label, url }; CAP.shots.push(s); renderShot(s); return id; }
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
  // ---------- Đội W (v8): chụp mở rộng — nút chèn bằng JS (không sửa 00_shell.html) ----------
  /* Hàng test không mang frame nên "chụp ở tư thế lỗi" chụp frame hiện tại của
     timeline + ghi rõ trong nhãn (không bịa frame); khớp lỗi suy từ tên khớp xuất
     hiện trong hàng test được bấm, nếu không có thì lấy xương đang chọn (U.sel). */
  let lastTestRow = null; // {name, status, detail, value, joint}
  function inferJointFromText(sc, text) { if (!sc || !text) return null;
    const strip = n => String(n || '').replace(/^mixamorig:/, '');
    const names = sc.joints.map(j => sc.nodes[j].name).sort((a, b) => b.length - a.length);
    for (const n of names) { const re = new RegExp('(^|[^A-Za-z0-9_:])' + strip(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9_]|$)');
      if (re.test(text) || re.test(strip(text))) return n; }
    return null; }
  const tTableEl = $('tTable');
  if (tTableEl) tTableEl.addEventListener('click', e => { const tr = e.target.closest('tr'); if (!tr || !S.testRows.length) return;
    const idx = [...tTableEl.querySelectorAll('tr')].indexOf(tr) - 1; // trừ hàng tiêu đề
    const rows = S.testRows.filter(r => !$('tFilter').value || ($('tFilter').value === '!' ? ['WARN', 'FAIL'].includes(r.status) : r.group === $('tFilter').value));
    const r = rows[idx]; if (!r) return;
    lastTestRow = { name: r.name, status: r.status, detail: r.detail || '', value: r.value || '', joint: inferJointFromText(S.target, (r.name || '') + ' | ' + (r.detail || '') + ' | ' + (r.value || '')) };
    const info = $('capErrInfo'); if (info) info.textContent = 'Lỗi đang chọn: [' + lastTestRow.status + '] ' + lastTestRow.name + (lastTestRow.joint ? ' · khớp ' + lastTestRow.joint : ' · chưa rõ khớp — sẽ dùng xương đang chọn (nếu có)'); });
  const capExt = document.createElement('div'); capExt.id = 'capExt';
  capExt.innerHTML = `<div class="btns"><button class="btn sec" id="bCapErr">📷 Chụp ở tư thế lỗi</button><button class="btn sec" id="bCapMulti">📷📷 Chụp 4 góc</button><button class="btn sec" id="bCapSeq">🎞 Chụp dãy frame quanh lỗi</button><button class="btn sec" id="bCapAnn">⭕ Đánh dấu khớp lỗi</button><button class="btn sec" id="bCapCmp">🔍 So sánh trước/sau</button><button class="btn sec" id="bCapGrid">▦ Xuất lưới ảnh</button><label style="font-size:12px"><input type="checkbox" id="capOverlay"> Kèm xương overlay</label></div><div class="note mono" id="capErrInfo">Chưa chọn lỗi test — bấm 1 hàng WARN/FAIL trong bảng kiểm thử rồi chụp, hoặc chụp luôn ở frame hiện tại (nhãn sẽ ghi rõ). Lịch sử chụp chỉ trong phiên làm việc — tải lại trang là mất.</div>`;
  const capGalEl = $('capGal'); if (capGalEl && capGalEl.parentNode) capGalEl.parentNode.insertBefore(capExt, capGalEl);
  const capOv = () => $('capOverlay') && $('capOverlay').checked;
  const errJoint = () => (lastTestRow && lastTestRow.joint) || (S.target && U.sel != null ? S.target.nodes[U.sel].name : null);
  const errFrame = () => S.anim ? A.frameK() : 0;
  function showCompare(aId, bId) { const r = CAP.compareSlider(aId, bId); if (!r) { status('Cần ít nhất 2 ảnh trong lịch sử chụp để so sánh.'); return null; }
    status('Đang so sánh 2 ảnh — kéo thanh trượt dưới ảnh để đổi vạch chia.'); return r; }
  $('bCapErr').onclick = () => { if (!TI()) return status('Chưa có rig để chụp.');
    try { const s = CAP.captureAtError(TI(), S.anim, null, errJoint(), { currentFrame: errFrame(), overlays: capOv() });
      renderShot(s); CAP.dl(s.url, shotFile(s.label)); log('Chụp ở tư thế lỗi: ' + s.label); status('Đã chụp ở tư thế lỗi (frame ' + s.k + (s.frameKnown ? '' : ' — frame hiện tại, hàng test không ghi frame') + ').'); }
    catch (e) { log('Chụp ở tư thế lỗi thất bại: ' + e.message); status('Chụp lỗi: ' + e.message); } };
  $('bCapMulti').onclick = () => { if (!TI()) return status('Chưa có rig để chụp.');
    try { const list = CAP.captureMultiAngle(TI(), S.anim, errFrame(), { overlays: capOv(), joint: errJoint() });
      list.forEach(renderShot); log('Chụp 4 góc: ' + list.map(s => s.label).join(' | ')); status('Đã chụp 4 góc (trước/sau/nghiêng trái/trên) — xem trong lịch sử chụp.'); }
    catch (e) { log('Chụp 4 góc thất bại: ' + e.message); status('Chụp lỗi: ' + e.message); } };
  $('bCapSeq').onclick = () => { if (!TI()) return status('Chưa có rig để chụp.');
    try { const r = CAP.captureSequence(TI(), S.anim, errFrame(), 5, { overlays: capOv(), joint: errJoint() });
      r.shots.forEach(renderShot); renderShot(r.sheetShot); log('Chụp dãy frame: ' + r.frames.join(', ')); status(`Đã chụp dãy ${r.frames.length} frame quanh frame ${r.frames[Math.floor(r.frames.length / 2)]} + 1 bảng sheet.`); }
    catch (e) { log('Chụp dãy frame thất bại: ' + e.message); status('Chụp lỗi: ' + e.message); } };
  $('bCapAnn').onclick = async () => { /* khoanh lên ảnh đơn frame gần nhất còn lưu camera (có s.it) — KHÔNG khoanh lên bảng sheet/lưới (ảnh ghép nhiều ô, chiếu 1 frame lên đó là sai vị trí) */
    const last = [...CAP.shots].reverse().find(s => s.it); if (!last) return status('Chưa có ảnh đơn frame nào để đánh dấu — chụp 1 ảnh trước (bảng sheet/lưới không khoanh được).');
    const j = errJoint() || last.joint; if (!j) return status('Chưa rõ khớp lỗi: bấm 1 hàng lỗi trong bảng test, hoặc chọn 1 xương trước.');
    try { const r = await CAP.annotateShot(last.id, j);
      if (!r.ok) { status('Không đánh dấu được: ' + r.reason); log('Đánh dấu khớp lỗi: ' + r.reason); return; }
      updateShotFigure(last.id); log(`Đã khoanh khớp ${j} trên ảnh #${last.id} (chiếu lại đúng camera lúc chụp).`); status('Đã khoanh khớp ' + j + ' lên ảnh mới nhất.'); }
    catch (e) { log('Đánh dấu khớp lỗi thất bại: ' + e.message); status('Đánh dấu lỗi: ' + e.message); } };
  $('bCapCmp').onclick = () => { const ss = CAP.shots; if (ss.length < 2) return status('Cần ít nhất 2 ảnh trong lịch sử chụp để so sánh.');
    showCompare(ss[ss.length - 2].id, ss[ss.length - 1].id); };
  $('bCapGrid').onclick = async () => { if (!CAP.shots.length) return status('Chưa có ảnh nào để xuất lưới.');
    try { const url = await CAP.exportGrid(CAP.shots.map(s => s.id));
      if (!url) return; const label = `Lưới ${CAP.shots.length} ảnh chụp`; addShot(label, url); CAP.dl(url, shotFile(label)); status('Đã xuất lưới ' + CAP.shots.length + ' ảnh (đã thêm vào lịch sử + tải PNG).'); }
    catch (e) { log('Xuất lưới ảnh thất bại: ' + e.message); status('Xuất lưới lỗi: ' + e.message); } };
  S.onTarget.push(() => { srcList(); X.cons = X.cons.filter(c => false); renderCons(); $('smartTbl').innerHTML = ''; });
  const init = () => { if (TS()) { srcList(); renderCons(); } else setTimeout(init, 250); }; init();
  Object.assign(A, { X, lockFeet, scanSmart: scan, addShot, removeShot, clearShots, renderShot, updateShotFigure, showCompare });
  /* Đội W (v8): Object.assign sẽ ĐÁNH GIÁ getter 1 lần rồi gán giá trị (null lúc
     nạp) — nên lastTestRow phải gắn bằng defineProperty mới đọc được giá trị mới. */
  Object.defineProperty(A, 'lastTestRow', { get() { return lastTestRow; }, configurable: true });
})();
