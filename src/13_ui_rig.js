"use strict";
/* ===================================================================================
   13_ui_rig.js — giao diện tab 6 · Xương, 7 · Da & weight, 8 · IK / FK và các chế độ viewport
   (👁 xem/chọn · ⟳ FK vòng xoay · ✥ IK tay nắm + cực · ⇕ dời gốc · 🦴 chỉnh khớp lúc nghỉ · 🖌 cọ weight),
   lớp IK sống, bóng ma, quỹ đạo, hoàn tác / làm lại, phím tắt.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id), log = A.log, status = A.status;
  const TS = () => S.target, TI = () => S.targetItem;
  const U = { mode: 'view', sel: null, undo: [], redo: [], clip: null, layer: [], tx: null, restUndo: [], wUndo: [], trail: null, ver: 0, rigBase: null, rigSrc: { type: 'mannequin' }, rawMesh: null };
  A.U = U;
  // ---------- thanh trượt có ô số ----------
  document.querySelectorAll('.rng[data-r]').forEach(el => { const [id, label, mn, mx, st, v] = el.dataset.r.split('|');
    el.innerHTML = `<span>${label}</span><input type="range" id="${id}" min="${mn}" max="${mx}" step="${st}" value="${v}"><input type="number" id="${id}N" min="${mn}" max="${mx}" step="${st}" value="${v}">`;
    const r = $(id), n = $(id + 'N'); r.addEventListener('input', () => { n.value = r.value; }); n.addEventListener('change', () => { r.value = n.value; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); }); });
  const val = id => +$(id).value; const setVal = (id, v) => { $(id).value = v; $(id + 'N') && ($(id + 'N').value = (+v).toFixed(String($(id).step).includes('.') ? Math.min(3, String($(id).step).split('.')[1].length) : 0)); };
  const frameK = () => S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0;
  const H = () => (TI() && (TI().hgt || (TI().hgt = SK.height(TS()).h))) || 1.7;

  // =================== 6 · XƯƠNG ===================
  for (const [k, v] of Object.entries(RIG.PROPS)) $('bKind').add(new Option(v.label, k));
  for (const [k, v] of Object.entries(SK.PRESETS)) $('bNames').add(new Option(v.label, k));
  $('bKind').value = 'chibi25'; $('bNames').value = 'mixamo';
  function loadKind(kind, keepFit) { const d = RIG.defaults(kind); const fit = keepFit && U.rigBase ? { yaw: U.rigBase.yaw, offset: U.rigBase.offset, H: U.rigBase.H } : null; U.rigBase = d; if (fit) Object.assign(d, fit);
    setVal('bH', d.H); setVal('bHeads', d.heads); for (const id of ['bHead', 'bLeg', 'bArm', 'bSh', 'bHip', 'bNeck', 'bHand', 'bFoot']) setVal(id, 1); setVal('bAngle', d.armAngle); setVal('bLimb', d.limb); setVal('bBelly', d.belly); }
  function params() { const b = U.rigBase || RIG.defaults($('bKind').value); return { ...b, kind: $('bKind').value, H: val('bH'), heads: val('bHeads'), headSize: val('bHead'), legK: val('bLeg'), armK: val('bArm'), shK: val('bSh'), hipK: val('bHip'),
    neckK: val('bNeck'), handK: val('bHand'), footK: val('bFoot'), armAngle: val('bAngle'), limb: val('bLimb'), belly: val('bBelly'), tail: val('bTail'), hair: val('bHair'), fingers: $('bFingers').checked, ears: $('bEars').checked }; }
  const bindOpts = () => ({ method: $('wMethod').value, power: val('wPow'), iters: val('wIter'), maxInf: val('wMax'), thr: val('wThr'), sideSplit: $('wSide').checked, hardHead: $('wHeadHard').checked, skipEnds: $('wEnds').checked, weld: $('wWeld').checked });
  const cloneMesh = m => ({ ...m, pos: Float32Array.from(m.pos), nrm: Float32Array.from(m.nrm), uv: m.uv ? Float32Array.from(m.uv) : null, jnt: new Uint16Array(m.pos.length / 3 * 4), wgt: new Float32Array(m.pos.length / 3 * 4), idx: Uint32Array.from(m.idx) });
  async function buildRig(silent) {
    const p = params(), preset = $('bNames').value; const t0 = performance.now(); let sc;
    if (U.rigSrc.type === 'mesh') { sc = RIG.build(p, preset, false); sc.meshes = U.rigSrc.meshes.map(cloneMesh); sc.name = U.rigSrc.name + '_rig'; if ($('mBind').checked) RIG.bind(sc, bindOpts()); }
    else { sc = RIG.build(p, preset, $('bMesh').checked, bindOpts()); sc.name = (RIG.PROPS[p.kind] ? p.kind : 'custom') + '_' + preset; }
    await A.setTarget(sc); const L = RIG.layout(p);
    $('bInfo').innerHTML = `<b>${A.esc(sc.name)}</b> · ${sc.joints.length} xương · cao ${p.H.toFixed(2)} m · ${(p.H / L.headH).toFixed(2)} đầu (đầu ${(L.headH * 100).toFixed(1)} cm) · đáy chậu ${(L.crotch / p.H * 100).toFixed(0)}% · vai ${(L.armY / p.H * 100).toFixed(0)}% · ${sc.meshes.reduce((s, m) => s + m.pos.length / 3, 0)} đỉnh · ${(performance.now() - t0).toFixed(0)} ms`;
    if (!silent) log(`Tạo xương ${RIG.PROPS[p.kind]?.label || p.kind} (${preset}): ${sc.joints.length} xương${sc.meshes.length ? ', đã gắn da ' + sc.meshes.reduce((s, m) => s + m.pos.length / 3, 0) + ' đỉnh' : ''}`);
  }
  $('bBuild').onclick = () => buildRig(); $('bKindReset').onclick = () => { loadKind($('bKind').value, U.rigSrc.type === 'mesh'); if ($('bLive').checked) buildRig(true); };
  $('bKind').onchange = () => { loadKind($('bKind').value, U.rigSrc.type === 'mesh'); if ($('bLive').checked) buildRig(true); };
  let liveT = null; const live = () => { if (!$('bLive').checked) return; clearTimeout(liveT); liveT = setTimeout(() => buildRig(true), 220); };
  for (const id of ['bH', 'bHeads', 'bHead', 'bLeg', 'bArm', 'bSh', 'bHip', 'bNeck', 'bHand', 'bFoot', 'bAngle', 'bLimb', 'bBelly', 'bTail', 'bHair']) $(id).addEventListener('change', live);
  for (const id of ['bFingers', 'bEars', 'bMesh', 'bNames']) $(id).addEventListener('change', live);
  loadKind('chibi25');
  // ---- mesh chưa rig
  function parseOBJ(text) { const V = [], T = [], N = [], P = [], UV = [], NN = [], I = [], key = new Map();
    for (const line of text.split('\n')) { const t = line.trim().split(/\s+/); if (t[0] === 'v') V.push([+t[1], +t[2], +t[3]]); else if (t[0] === 'vt') T.push([+t[1], 1 - +t[2]]); else if (t[0] === 'vn') N.push([+t[1], +t[2], +t[3]]);
      else if (t[0] === 'f') { const ids = t.slice(1).map(c => { let k = key.get(c); if (k != null) return k; const [a, b, n] = c.split('/').map(x => x ? parseInt(x) : null); const vi = a < 0 ? V.length + a : a - 1; k = P.length / 3; P.push(...V[vi]);
          if (b) { const ti = b < 0 ? T.length + b : b - 1; UV.push(...(T[ti] || [0, 0])); } else UV.push(0, 0); if (n) { const ni = n < 0 ? N.length + n : n - 1; NN.push(...(N[ni] || [0, 1, 0])); } else NN.push(0, 0, 0); key.set(c, k); return k; });
        for (let i = 1; i < ids.length - 1; i++) I.push(ids[0], ids[i], ids[i + 1]); } }
    const sc = SK.newScene('obj'); sc.source = 'obj'; const pos = new Float32Array(P), idx = new Uint32Array(I); let nrm = new Float32Array(NN); if (!NN.some(x => x)) nrm = GLTF.computeNormals ? GLTF.computeNormals(pos, idx) : new Float32Array(pos.length);
    sc.meshes.push({ name: 'obj', pos, nrm, uv: T.length ? new Float32Array(UV) : null, jnt: new Uint16Array(pos.length / 3 * 4), wgt: new Float32Array(pos.length / 3 * 4), idx, color: [0.8, 0.8, 0.82, 1], image: null }); return sc; }
  $('fMesh').onchange = async e => { const f = e.target.files[0]; if (!f) return; status('Đọc mesh ' + f.name + '…');
    try { const buf = await f.arrayBuffer(); let sc; if (/\.obj$/i.test(f.name)) sc = parseOBJ(new TextDecoder().decode(buf)); else if (/\.fbx$/i.test(f.name)) sc = await FBX.parse(buf); else sc = GLTF.parse(buf);
      if (!sc.meshes.length) throw new Error('File không có mesh'); sc.name = f.name.replace(/\.[^.]+$/, '');
      // về world ở tư thế nghỉ; bỏ skin cũ
      const meshes = sc.meshes.map(m => { const { P, N } = RIG.restPN(sc, m); return { ...m, pos: P, nrm: N, jnt: new Uint16Array(P.length / 3 * 4), wgt: new Float32Array(P.length / 3 * 4) }; });
      // tự đổi đơn vị nếu mesh quá to (cm) / quá nhỏ
      let lo = 1e9, hi = -1e9; for (const m of meshes) for (let i = 1; i < m.pos.length; i += 3) { lo = Math.min(lo, m.pos[i]); hi = Math.max(hi, m.pos[i]); }
      const h = hi - lo, k = h > 20 ? 0.01 : h < 0.05 ? 10 : 1; if (k !== 1) { for (const m of meshes) for (let i = 0; i < m.pos.length; i++) m.pos[i] *= k; log(`Mesh cao ${h.toFixed(2)} → đổi ×${k}`); }
      U.rawMesh = { name: sc.name, meshes }; const show = SK.newScene(sc.name); show.meshes = meshes.map(m => ({ ...m })); show.source = 'mesh';
      $('bFit').disabled = false; $('bFitShow').disabled = false; await A.setTarget(show); status('Đã mở mesh ' + f.name);
      $('fitInfo').innerHTML = `<b>${A.esc(f.name)}</b>: ${meshes.length} mesh · ${meshes.reduce((s, m) => s + m.pos.length / 3, 0)} đỉnh · ${meshes.reduce((s, m) => s + m.idx.length / 3, 0)} tam giác · cao ${(h * k).toFixed(3)} m. Bấm “Đo mesh &amp; tạo xương khớp”.`;
      log(`Mesh chưa rig: ${f.name} (${meshes.reduce((s, m) => s + m.pos.length / 3, 0)} đỉnh)`); } catch (err) { log('Không mở được mesh:', err.message); status('Lỗi mesh'); } };
  $('bFitShow').onclick = async () => { if (!U.rawMesh) return; const show = SK.newScene(U.rawMesh.name); show.meshes = U.rawMesh.meshes.map(m => ({ ...m })); await A.setTarget(show); };
  $('bFit').onclick = async () => { if (!U.rawMesh) return; status('Đo mesh…');
    try { const tmp = SK.newScene('m'); tmp.meshes = U.rawMesh.meshes; const { params: p, info } = RIG.analyze(tmp, { yaw: +$('mYaw').value });
      $('bKind').value = info.base; U.rigBase = p; U.rigSrc = { type: 'mesh', meshes: U.rawMesh.meshes, name: U.rawMesh.name };
      setVal('bH', p.H); setVal('bHeads', p.heads); for (const id of ['bHead', 'bLeg', 'bArm', 'bSh', 'bHip', 'bNeck', 'bHand', 'bFoot']) setVal(id, 1); setVal('bAngle', p.armAngle); setVal('bLimb', p.limb); setVal('bBelly', p.belly);
      await buildRig(true);
      $('fitInfo').innerHTML = `<div class="kv"><b>Cao</b><span>${info.H.toFixed(3)} m</span><b>Số đầu</b><span>${info.heads.toFixed(2)} → kiểu ${RIG.PROPS[info.base].label}</span><b>Đáy chậu</b><span>${info.crotch ? (info.crotch / info.H * 100).toFixed(1) + '% cao' : 'không thấy khe chân (váy/áo choàng?) — dùng tỉ lệ mặc định'}</span>
        <b>Khớp háng x</b><span>${info.legX ? (info.legX * 100).toFixed(1) + ' cm' : '—'}</span><b>Nửa bề rộng thân</b><span>${(info.torsoHalf * 100).toFixed(1)} cm</span><b>Góc tay</b><span>${info.armAngle.toFixed(1)}° ${info.armAngle > 25 ? '(A-pose)' : '(T-pose)'}</span>
        <b>Cổ</b><span>${(info.neckY / info.H * 100).toFixed(1)}% cao</span><b>Tầm với</b><span>${(info.reach * 100).toFixed(1)} cm</span><b>Điểm mẫu</b><span>${info.nPts}</span></div>Chỉnh thêm bằng thanh trượt ở trên (đang khớp mesh) hoặc kéo khớp ở chế độ 🦴 Khớp.`;
      log(`Khớp xương vào mesh: ${info.heads.toFixed(2)} đầu, góc tay ${info.armAngle.toFixed(0)}°`); status('Đã tạo xương khớp mesh');
    } catch (err) { log('Đo mesh lỗi:', err.message); status('Lỗi đo mesh'); } };
  // ---- danh sách xương
  function boneLists() { const sc = TS(); if (!sc) return; const jl = sc.joints.map((j, k) => [j, k]); const depth = j => { let d = 0, p = sc.nodes[j].parent; while (p != null) { d++; p = sc.nodes[p].parent; } return d; };
    const ord = SK.order(sc).filter(j => sc.joints.includes(j));
    $('boneList').innerHTML = ord.map(j => `<div data-j="${j}" style="padding-left:${6 + depth(j) * 9}px">${A.esc(sc.nodes[j].name)}</div>`).join('');
    const opts = ord.map(j => `<option value="${j}">${'· '.repeat(Math.min(depth(j), 12))}${A.esc(sc.nodes[j].name)}</option>`).join(''); $('pBone').innerHTML = '<option value="">—</option>' + opts; $('wBone').innerHTML = opts;
    const R = SK.roles(sc); $('boneSum').textContent = `${sc.joints.length} xương · ${Object.keys(R).length} vai trò nhận ra · ${sc.meshes.length} mesh`; }
  $('boneList').onclick = e => { const d = e.target.closest('[data-j]'); if (d) select(+d.dataset.j); };
  // =================== chọn xương ===================
  function select(j, quiet) { U.sel = j == null || isNaN(j) ? null : j; VIEW.opts.selJoint = U.sel; VIEW.opts.selItem = TI(); U.trail = null;
    const sc = TS(); if (sc && U.sel != null) { const k = sc.joints.indexOf(U.sel); if (k >= 0) { $('wBone').value = U.sel; if (TI()) TI().wsel = k; } }
    $('pBone').value = U.sel ?? ''; document.querySelectorAll('#boneList div').forEach(d => d.classList.toggle('on', +d.dataset.j === U.sel)); syncFK(); if (!quiet && U.sel != null) status('Chọn: ' + sc.nodes[U.sel].name); for (const f of (A.onSelect || [])) try { f(U.sel); } catch (e) { log(e.message); } }
  $('pBone').onchange = () => select($('pBone').value === '' ? null : +$('pBone').value);
  $('wBone').onchange = () => select(+$('wBone').value);
  const jpar = j => { const sc = TS(), js = new Set(sc.joints); let p = sc.nodes[j].parent; while (p != null && !js.has(p)) p = sc.nodes[p].parent; return p; };
  $('bPSelParent').onclick = () => { if (U.sel != null) { const p = jpar(U.sel); if (p != null) select(p); } };
  $('bPSelChild').onclick = () => { if (U.sel == null) return; const sc = TS(), js = new Set(sc.joints); const c = sc.nodes[U.sel].children.find(c => js.has(c)); if (c != null) select(c); };
  $('bPSelMirror').onclick = () => { if (U.sel == null) return; const sc = TS(), mm = RIG.mirrorMap(sc), k = sc.joints.indexOf(U.sel); if (k >= 0) select(sc.joints[mm[k]]); };
  function pick(x, y, r) { const it = TI(); if (!it || !it.W) return null; if (A.shapePick) { const js = A.shapePick(x, y, r * 0.7); if (js != null) return js; } const pr = VIEW.projector(); let best = null, bd = r * r;
    /* V9 (đội B, CTRLBONES.HOOK_SPEC 3): xương deform đang bị khóa thì không chọn được bằng chuột (chỉ còn A.shapePick / CTRL) */
    const lockDeform = typeof CTRLBONES !== 'undefined' && it.sc.ctrlbones && !CTRLBONES.deformPickable(it.sc);
    for (const j of it.sc.joints) { if (lockDeform) continue; const p = M.add(M.m4pos(it.W[j]), it.offset), q = pr(p); if (q[2] <= 0) continue; const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < bd) { bd = d; best = j; } } return best; }
  const hitR = e => e.pointerType === 'touch' ? 30 : 16;

  // =================== giao dịch chỉnh sửa + hoàn tác ===================
  function ensureAnim() { const sc = TS(); if (!sc) throw new Error('Chưa có rig'); if (!S.anim) { A.setAnim(POSE.restAnim(sc, Math.max(1, val('pFrames')), 30, 'Pose')); log('Tạo clip tư thế "Pose" (' + S.anim.n + ' frame) để chỉnh'); } return S.anim; }
  function begin() { const anim = ensureAnim(), sc = TS(); A.pause(); const k = frameK(); U.tx = { anim, k, pose0: POSE.sample(sc, anim, k), snap: POSE.snapshot(anim, sc.joints) }; return U.tx; }
  function commit(poseF, joints) { const tx = U.tx; if (!tx) return; const touched = POSE.propagate(tx.anim, tx.k, tx.pose0, poseF, joints, $('pRange').value, val('pRad'));
    U.undo.push({ anim: tx.anim, snap: tx.snap }); if (U.undo.length > 60) U.undo.shift(); U.redo = []; U.tx = null; U.ver++; U.trail = null; syncFK(); }
  function cancel() { if (U.tx) { POSE.restore(U.tx.anim, U.tx.snap); U.tx = null; } }
  function undo() { const u = U.undo.pop(); if (!u) return status('Không còn gì để hoàn tác'); const sc = TS(); U.redo.push({ anim: u.anim, snap: POSE.snapshot(u.anim, [...u.snap.keys()]) }); POSE.restore(u.anim, u.snap); U.ver++; U.trail = null; syncFK(); status('Đã hoàn tác'); }
  function redo() { const u = U.redo.pop(); if (!u) return status('Không còn gì để làm lại'); U.undo.push({ anim: u.anim, snap: POSE.snapshot(u.anim, [...u.snap.keys()]) }); POSE.restore(u.anim, u.snap); U.ver++; U.trail = null; syncFK(); status('Đã làm lại'); }
  $('bPUndo').onclick = undo; $('bPRedo').onclick = redo; $('bUndoV').onclick = () => U.mode === 'bone' ? restUndo() : U.mode === 'paint' ? wUndo() : undo(); $('bRedoV').onclick = redo;
  /* thao tác 1 phát trên tư thế frame hiện tại */
  function quickEdit(fn, label) { try { const tx = begin(); const p = POSE.clone(tx.pose0); const js = fn(p) || TS().joints; POSE.writeFrame(tx.anim, tx.k, p, js); commit(p, js); if (label) status(label); } catch (e) { cancel(); log('Lỗi:', e.message); } }

  // =================== FK: thanh trượt Euler ===================
  let fkTx = null;
  function syncFK() { const sc = TS(); const on = sc && U.sel != null; for (const id of ['pRX', 'pRY', 'pRZ']) { $(id).disabled = !on; $(id + 'N').disabled = !on; }
    if (!on) { $('pBoneInfo').innerHTML = '<b>Chưa chọn</b><span>chạm vào khớp trong viewport</span>'; return; }
    const p = POSE.sample(sc, S.anim, frameK()); const e = POSE.localEuler(p, U.sel); if (!fkTx) { setVal('pRX', e[0].toFixed(1)); setVal('pRY', e[1].toFixed(1)); setVal('pRZ', e[2].toFixed(1)); }
    const W = POSE.world(p), pos = M.m4pos(W[U.sel]); const R = SK.roles(sc); const role = Object.keys(R).find(r => R[r] === U.sel) || '—'; const k = sc.joints.indexOf(U.sel);
    const ws = k >= 0 ? sc.meshes.reduce((s, m) => { let c = 0; for (let i = 0; i < m.jnt.length; i++) if (m.jnt[i] === k && m.wgt[i] > 0.05) c++; return s + c; }, 0) : 0;
    $('pBoneInfo').innerHTML = `<b>Tên</b><span>${A.esc(sc.nodes[U.sel].name)}</span><b>Vai trò</b><span>${role}</span><b>Vị trí</b><span class="mono">${pos.map(v => v.toFixed(3)).join(', ')}</span><b>Đỉnh ảnh hưởng</b><span>${ws}</span><b>Frame</b><span>${frameK()}${S.anim ? ' / ' + (S.anim.n - 1) : ' (chưa có clip)'}</span>`; }
  for (const id of ['pRX', 'pRY', 'pRZ']) { const apply = () => { if (U.sel == null) return; try { if (!fkTx) fkTx = begin(); const p = POSE.clone(fkTx.pose0); POSE.setLocalEuler(p, U.sel, [val('pRX'), val('pRY'), val('pRZ')]); if (A.post) A.post(p, [U.sel]); POSE.writeFrame(fkTx.anim, fkTx.k, p, [U.sel]); fkTx.last = p; } catch (e) { log(e.message); } };
    $(id).addEventListener('input', apply); $(id + 'N').addEventListener('change', apply);
    $(id).addEventListener('change', () => { if (fkTx) { const p = fkTx.last || fkTx.pose0; fkTx = null; commit(p, [U.sel]); } }); }
  $('bPResetBone').onclick = () => U.sel != null && quickEdit(p => { p.r[U.sel] = TS().nodes[U.sel].r.slice(); p.t[U.sel] = TS().nodes[U.sel].t.slice(); return [U.sel]; }, 'Xương về nghỉ');
  $('bPResetChain').onclick = () => { if (U.sel == null) return; const sc = TS(); const sub = []; const walk = j => { if (sc.joints.includes(j)) sub.push(j); sc.nodes[j].children.forEach(walk); }; walk(U.sel);
    quickEdit(p => { for (const j of sub) { p.r[j] = sc.nodes[j].r.slice(); if (j !== SK.roles(sc).hips) p.t[j] = sc.nodes[j].t.slice(); } return sub; }, `Nhánh ${sub.length} xương về nghỉ`); };
  $('bPReset').onclick = () => quickEdit(p => { const sc = TS(); for (const j of sc.joints) p.r[j] = sc.nodes[j].r.slice(); return sc.joints; }, 'Cả người về nghỉ (giữ vị trí hông)');
  $('bPMirror').onclick = () => quickEdit(p => { const m = POSE.mirrorPose(p); p.r = m.r; p.t = m.t; return TS().joints; }, 'Đã lật gương tư thế');
  const copySide = from => quickEdit(p => { const sc = TS(), m = POSE.mirrorPose(p), js = sc.joints.filter(j => SK.sideOf(sc.nodes[j].name) === (from === 'L' ? 'R' : 'L')); for (const j of js) p.r[j] = m.r[j]; return js; }, from === 'L' ? 'Chép tay/chân trái sang phải' : 'Chép phải sang trái');
  $('bPL2R').onclick = () => copySide('L'); $('bPR2L').onclick = () => copySide('R');
  $('bPCopy').onclick = () => { const sc = TS(); if (!sc) return; U.clip = POSE.copyPose(POSE.sample(sc, S.anim, frameK())); status('Đã chép tư thế frame ' + frameK()); };
  $('bPPaste').onclick = () => { if (!U.clip) return status('Chưa chép tư thế'); quickEdit(p => { POSE.pastePose(p, U.clip); return TS().joints; }, 'Đã dán tư thế'); };
  $('bPKeyAll').onclick = () => quickEdit(p => TS().joints, 'Đã ghi key mọi xương ở frame ' + frameK());
  $('bPSmooth').onclick = () => { try { const tx = begin(), sc = TS(), r = val('pRad'); const k0 = Math.max(0, tx.k - r), k1 = Math.min(tx.anim.n - 1, tx.k + r);
      const P = []; for (let k = k0; k <= k1; k++) P.push(POSE.sample(sc, tx.anim, k));
      for (let k = k0; k <= k1; k++) { const p = POSE.clone(P[k - k0]); for (const j of sc.joints) { let acc = [0, 0, 0, 0], ws = 0; for (let d = -2; d <= 2; d++) { const q = P[M.clamp(k + d, k0, k1) - k0].r[j], w = [1, 4, 6, 4, 1][d + 2]; const qq = M.qdot(q, p.r[j]) < 0 ? q.map(v => -v) : q; for (let c = 0; c < 4; c++) acc[c] += qq[c] * w; ws += w; } p.r[j] = M.qnorm(acc); }
        POSE.writeFrame(tx.anim, k, p); }
      U.undo.push({ anim: tx.anim, snap: tx.snap }); U.tx = null; U.ver++; status(`Làm mượt frame ${k0}–${k1}`); } catch (e) { cancel(); log(e.message); } };
  $('bPNew').onclick = () => { const sc = TS(); if (!sc) return; A.setAnim(POSE.restAnim(sc, Math.max(1, val('pFrames')), 30, 'Pose')); U.undo = []; U.redo = []; log(`Clip tư thế mới: ${S.anim.n} frame`); };

  // =================== lớp IK sống ===================
  function buildLayer() { const sc = TS(); U.layer = []; if (!sc) return renderIK(); try { const ch = POSE.chainsOf(sc); for (const [key, c] of Object.entries(ch)) U.layer.push({ key, ...c, on: false, blend: 1, target: null, pole: null, keepEnd: true }); } catch (e) { } renderIK(); }
  function renderIK() { const t = $('ikTable'); if (!U.layer.length) { t.innerHTML = '<tr><td class="mono">Rig chưa có chuỗi tay/chân</td></tr>'; return; }
    t.innerHTML = '<tr><th>IK</th><th>Chuỗi</th><th>FK ↔ IK</th><th></th></tr>' + U.layer.map((c, i) => `<tr><td><input type="checkbox" data-i="${i}" data-k="on" ${c.on ? 'checked' : ''}></td><td>${c.label}</td><td><input type="range" min="0" max="1" step="0.05" value="${c.blend}" data-i="${i}" data-k="blend"></td><td><button class="tbtn" data-i="${i}" data-k="pin">Ghim</button></td></tr>`).join(''); }
  $('ikTable').addEventListener('input', e => { const i = e.target.dataset.i; if (i == null) return; const c = U.layer[+i]; if (e.target.dataset.k === 'blend') c.blend = +e.target.value; });
  $('ikTable').addEventListener('change', e => { const i = e.target.dataset.i; if (i == null) return; const c = U.layer[+i]; if (e.target.dataset.k === 'on') { c.on = e.target.checked; if (c.on && !c.target) pinChain(c); } });
  $('ikTable').addEventListener('click', e => { const i = e.target.dataset.i; if (i == null || e.target.dataset.k !== 'pin') return; const c = U.layer[+i]; pinChain(c); c.on = true; renderIK(); });
  function pinChain(c) { const sc = TS(); const p = POSE.sample(sc, S.anim, frameK()), W = POSE.world(p); const end = c.joints[c.joints.length - 1];
    c.target = c.type === 'look' ? M.add(M.m4pos(W[end]), M.scl(M.m3v(M.m3mul(M.m4rot3(W[end]), M.m3T(M.m4rot3(SK.worldRest(sc)[end]))), POSE.frontOf(sc)), H())) : M.m4pos(W[end]);
    c.pole = c.type === 'two' ? POSE.poleOf(W, c, sc) : null; status(`Ghim ${c.label} tại frame ${frameK()}`); }
  $('bIKSnap').onclick = () => { for (const c of U.layer) if (c.on) pinChain(c); };
  $('bIKOff').onclick = () => { for (const c of U.layer) c.on = false; renderIK(); };
  function bake(quiet) { if (!S.anim || !U.layer.some(c => c.on && c.blend > 0)) return 0; const sc = TS(); const snap = POSE.snapshot(S.anim, sc.joints); const n = POSE.bakeLayer(sc, S.anim, U.layer);
    U.undo.push({ anim: S.anim, snap }); for (const c of U.layer) c.on = false; renderIK(); U.ver++; if (!quiet) status(`Đã nướng IK vào ${n} frame`); log(`Nướng lớp IK → FK: ${n} frame`); return n; }
  $('bIKBake').onclick = () => bake(); S.preExport.push(() => bake(true));

  // =================== chế độ viewport ===================
  const HINT = { view: 'Chạm khớp để chọn · kéo nền để xoay camera', fk: 'Kéo vòng màu (X đỏ · Y lục · Z lam) · vòng trắng = trục nhìn · kéo từ tâm khớp = xoay tự do', ik: 'Kéo tay nắm cam (đầu chi) / tím (cực) · kéo khớp khác = FABRIK/CCD', root: 'Kéo để dời hông (gốc)', bone: 'Kéo khớp để đổi vị trí lúc nghỉ (rig)', paint: 'Tô lên mesh để vẽ weight cho xương đang chọn', shape: 'Chạm hình để chọn · kéo ngang = đổi cỡ · Shift + kéo = dời hình (tự đối xứng)', ctrl: 'Chạm hình CTRL để chọn · kéo để dời xương tương ứng (bàn tay/chân giải IK, cực giải lại chuỗi)', ikpole: 'Chạm chấm cực để kéo · thả chuột giải lại IK 2 xương vào frame hiện tại' };
  function setMode(m) { if (m === U.mode) return; if (U.tx) cancel(); U.mode = m; document.querySelectorAll('#modes [data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    $('modeHint').style.display = m === 'view' ? 'none' : 'block'; $('modeHint').textContent = HINT[m]; $('brush').style.display = 'none'; VIEW.setTool(TOOLS[m]);
    if (m === 'paint' || m === 'bone') { $('vHeat').checked = m === 'paint' || $('vHeat').checked; VIEW.opts.heat = $('vHeat').checked; $('wHeat').checked = VIEW.opts.heat; }
    if (m === 'paint' && U.sel == null) { const sc = TS(); const R = sc ? SK.roles(sc) : {}; if (R.spine != null) select(R.spine); }
    if (m !== 'view') A.pause(); }
  $('modes').onclick = e => { const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m); };
  $('camv').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; const v = b.dataset.v; if (v === 'ortho') { VIEW.cam.ortho = !VIEW.cam.ortho; b.classList.toggle('on', VIEW.cam.ortho); }
    else if (v === 'sel') focusSel(); else VIEW.setView(v); };
  function focusSel() { const it = TI(); if (!it || !it.W) return; if (U.sel != null) VIEW.focus(M.add(M.m4pos(it.W[U.sel]), it.offset), H() * 0.35); else VIEW.frameAll(it); $('vFollow').checked = false; }
  // --- hình học vòng xoay FK
  function ringAxes(W, j) { const sp = $('pAxisSpace').value; if (sp === 'view') return []; if (sp === 'world') return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; const R = M.m4rot3(W[j]); return [[R[0], R[3], R[6]], [R[1], R[4], R[7]], [R[2], R[5], R[8]]]; }
  const ringR = () => Math.max(0.04, VIEW.cam.dist * 0.085);
  function ringPts(c, ax, r, n = 48) { let u = Math.abs(ax[1]) < 0.9 ? M.norm(M.cross(ax, [0, 1, 0])) : M.norm(M.cross(ax, [1, 0, 0])); const v = M.cross(ax, u); const out = []; for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI; out.push(M.add(c, M.add(M.scl(u, Math.cos(a) * r), M.scl(v, Math.sin(a) * r)))); } return out; }
  const segD2 = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = M.clamp(((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); return (px - a[0] - t * dx) ** 2 + (py - a[1] - t * dy) ** 2; };
  function hitRing(x, y, W, j, r) { const c = M.m4pos(W[j]), pr = VIEW.projector(); let best = -1, bd = r * r; [...ringAxes(W, j), null].forEach((ax, i) => { const P = (ax ? ringPts(c, ax, ringR()) : ringPts(c, M.scl(VIEW.viewDir(), -1), ringR() * 1.18)).map(pr); if (!ax) i = 3; for (let s = 0; s < P.length - 1; s++) { if (P[s][2] <= 0) continue; const d = segD2(x, y, P[s], P[s + 1]); if (d < bd) { bd = d; best = i; } } }); return best; }
  // --- công cụ
  const TOOLS = {};
  TOOLS.view = { down(x, y, e) { const j = pick(x, y, hitR(e)); if (j == null) return false; select(j); return true; }, move() { }, up() { } };
  VIEW.setTool(TOOLS.view);
  /* FK: xoay quanh trục (vòng) hoặc trục nhìn; góc = góc quét quanh tâm khớp trên màn hình */
  TOOLS.fk = { down(x, y, e) { const it = TI(); if (!it || !it.W) return false; let axisI = -1;
      const nearC = U.sel != null && (() => { const q = VIEW.project(M.m4pos(it.W[U.sel])); return Math.hypot(x - q.x, y - q.y) < (e.pointerType === 'touch' ? 34 : 22); })();
      if (U.sel != null && !nearC) axisI = hitRing(x, y, it.W, U.sel, e.pointerType === 'touch' ? 22 : 10);
      if (axisI < 0) { const j = pick(x, y, hitR(e)); if (j == null) return false; if (j !== U.sel) select(j); }
      try { const tx = begin(); const W = POSE.world(tx.pose0); const axes = ringAxes(W, U.sel); const c = M.m4pos(W[U.sel]); const pc = VIEW.project(c);
        const axis = axisI >= 0 && axisI < 3 ? axes[axisI] : VIEW.viewDir(); this.d = { axis, cx: pc.x, cy: pc.y, a0: Math.atan2(y - pc.y, x - pc.x), acc: 0, prev: Math.atan2(y - pc.y, x - pc.x), x0: x, y0: y, axisI, sgn: Math.sign(M.dot(axis, VIEW.viewDir())) || 1, edge: Math.abs(M.dot(axis, VIEW.viewDir())) < 0.22 };
        if (axisI < 0 && Math.hypot(x - pc.x, y - pc.y) < (e.pointerType === 'touch' ? 34 : 22)) { const right = [Math.cos(VIEW.cam.yaw), 0, -Math.sin(VIEW.cam.yaw)]; this.d.free = { right, up: M.norm(M.cross(right, VIEW.viewDir())) }; }
        if (this.d.edge) { const a2 = VIEW.project(M.add(c, axis)); const ax2 = [a2.x - pc.x, a2.y - pc.y], l = Math.hypot(...ax2) || 1; this.d.n2 = [-ax2[1] / l, ax2[0] / l]; } return true; } catch (err) { log(err.message); return false; } },
    move(x, y) { const d = this.d, tx = U.tx; if (!d || !tx) return; let ang;
      if (d.free) { const k = 0.012, ax = (x - d.x0) * k, ay = (y - d.y0) * k; const Rm = M.m3mul(M.axisAngle(d.free.up, ax), M.axisAngle(d.free.right, ay));
        const p = POSE.clone(tx.pose0), W = POSE.world(p); POSE.setWorldRot(p, U.sel, M.m3mul(Rm, M.m4rot3(W[U.sel])), W); if (A.post) A.post(p, [U.sel]); POSE.writeFrame(tx.anim, tx.k, p, [U.sel]); d.p = p;
        $('modeHint').textContent = `Xoay tự do: ngang ${(ax * M.R2D).toFixed(0)}° · dọc ${(ay * M.R2D).toFixed(0)}°`; return; }
      if (d.edge) ang = ((x - d.x0) * d.n2[0] + (y - d.y0) * d.n2[1]) * 0.012; else { const a = Math.atan2(y - d.cy, x - d.cx); let da = a - d.prev; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; d.acc += da; d.prev = a; ang = d.acc * d.sgn; }
      const p = POSE.clone(tx.pose0); POSE.rotateWorld(p, U.sel, d.axis, ang); if (A.post) A.post(p, [U.sel]); POSE.writeFrame(tx.anim, tx.k, p, [U.sel]); d.p = p; d.ang = ang; $('modeHint').textContent = `Xoay ${(ang * M.R2D).toFixed(1)}° quanh ${['X', 'Y', 'Z'][d.axisI] || 'trục nhìn'}`; },
    up(x, y, e, cancelled) { const d = this.d; this.d = null; if (!U.tx) return; if (cancelled || !d || !d.p) { cancel(); return; } commit(d.p, [U.sel]); $('modeHint').textContent = HINT.fk; } };
  /* IK: tay nắm đầu chi / cực, hoặc khớp bất kỳ → chuỗi cha */
  function handlesNow() { const it = TI(); if (!it || !it.W) return []; const sc = it.sc, W = it.W, out = []; const R = SK.roles(sc);
    for (const c of U.layer) { if (c.type === 'look') continue; const end = c.joints[c.joints.length - 1];
      out.push({ kind: 'eff', c, pos: c.on && c.target ? c.target : M.m4pos(W[end]) });
      if (c.type === 'two' && $('pPole').checked) out.push({ kind: 'pole', c, pos: c.on && c.pole ? c.pole : POSE.poleOf(W, c, sc) }); }
    if (R.hips != null) out.push({ kind: 'root', pos: M.m4pos(W[R.hips]) }); return out; }
  function chainFor(j) { const sc = TS(); const c = U.layer.find(c => c.type === 'two' && c.joints[2] === j); const sv = $('pSolver').value;
    if (c && sv === 'auto') return c; if (c) return { type: 'fabrik', joints: c.joints, label: c.label }; return { type: 'fabrik', joints: POSE.chainUp(sc, j, val('pChain')), label: 'Chuỗi ' + sc.nodes[j].name }; }
  TOOLS.ik = { down(x, y, e) { const it = TI(); if (!it || !it.W) return false; const pr = VIEW.projector(), r = hitR(e); let h = null, bd = r * r;
      for (const hd of handlesNow()) { const q = pr(hd.pos); if (q[2] <= 0) continue; const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < bd) { bd = d; h = hd; } }
      if (!h) { const j = pick(x, y, r); if (j == null) return false; select(j); const R = SK.roles(TS()); if (j === R.hips) h = { kind: 'root', pos: M.m4pos(it.W[j]) }; else { const c = chainFor(j); if (c.joints.length < 2) return false; h = { kind: 'eff', c, pos: M.m4pos(it.W[j]) }; } }
      else if (h.c) select(h.c.joints[h.c.joints.length - 1], true);
      try { const tx = begin(); const W = POSE.world(tx.pose0); this.d = { h, start: h.pos.slice(), plane0: VIEW.onPlane(x, y, h.pos), W0: W, pole0: h.c && h.c.type === 'two' ? (h.c.on && h.c.pole ? h.c.pole : POSE.poleOf(W, h.c, TS())) : null }; return true; } catch (err) { log(err.message); return false; } },
    move(x, y) { const d = this.d, tx = U.tx; if (!d || !tx) return; const P = M.add(d.start, M.sub(VIEW.onPlane(x, y, d.start), d.plane0)); const sc = TS(); const h = d.h, c = h.c;
      if (h.kind === 'root') { const p = POSE.clone(tx.pose0), R = SK.roles(sc); POSE.setWorldPos(p, R.hips, P); POSE.writeFrame(tx.anim, tx.k, p, [R.hips]); d.p = p; d.js = [R.hips]; return; }
      if (c.on && U.layer.includes(c)) { if (h.kind === 'eff') c.target = P; else c.pole = P; d.layerOnly = true; return; }
      const p = POSE.clone(tx.pose0); const end = c.joints[c.joints.length - 1]; const T = h.kind === 'eff' ? P : M.m4pos(d.W0[end]); const pole = h.kind === 'pole' ? P : d.pole0;
      const res = POSE.solveChain(p, c, T, pole, { keepEnd: $('pKeepEnd').checked, solver: $('pSolver').value === 'ccd' ? 'ccd' : 'fabrik', twist: val('pTwist') });
      const js = c.joints.slice(); if (A.post) A.post(p, js); POSE.writeFrame(tx.anim, tx.k, p, js); d.p = p; d.js = js; $('modeHint').textContent = `${c.label}: sai số ${(res.err * 1000).toFixed(1)} mm${res.reached === false ? ' · ngoài tầm với' : ''}`; },
    up(x, y, e, cancelled) { const d = this.d; this.d = null; if (!U.tx) return; if (cancelled) { cancel(); return; } if (!d || d.layerOnly || !d.p) { U.tx = null; return; } commit(d.p, d.js); $('modeHint').textContent = HINT.ik; } };
  /* V9 (đội C, IKPOLE.HOOK_SPEC 2): chế độ kéo pole — tool tạo mới mỗi lần chạm
     (lấy sc + pose hiện tại), dùng IKPOLE.createPoleTool; thả chuột giải lại IK
     vào clip qua quickEdit (như nút "Kéo pole" trong panel 89). */
  TOOLS.ikpole = { down(x, y, e) { const sc = TS(); if (!sc || typeof IKPOLE === 'undefined' || !IKPOLE.createPoleTool) return false;
      const curPose = () => S.anim ? POSE.sample(sc, S.anim, frameK()) : POSE.fromRest(sc);
      const tool = IKPOLE.createPoleTool(sc, { getPose: curPose, project: () => VIEW.projector(), onPlane: (xx, yy, ref) => VIEW.onPlane(xx, yy, ref),
        onPoleChange: () => {}, onDone: (key, pole, cancelled) => { if (!cancelled && pole && S.anim) quickEdit(p => { const r = IKPOLE.solveChain(sc, p, key, { force: true }); return (r.ok && r.applied) ? r.joints : sc.joints; }, 'Kéo pole ' + key); } });
      this._t = tool; return tool.down(x, y, e); },
    move(x, y, e) { if (this._t) this._t.move(x, y, e); },
    up(x, y, e, cancelled) { if (this._t) { this._t.up(x, y, e, cancelled); this._t = null; } $('modeHint').textContent = HINT.ikpole; } };
  TOOLS.root = { down(x, y, e) { const it = TI(); if (!it || !it.W) return false; const R = SK.roles(TS()); if (R.hips == null) return false; const hp = M.m4pos(it.W[R.hips]);
      const j = pick(x, y, hitR(e) * 2.5); if (j == null) return false; try { begin(); this.d = { start: hp, plane0: VIEW.onPlane(x, y, hp), hips: R.hips }; return true; } catch (err) { return false; } },
    move(x, y, e) { const d = this.d, tx = U.tx; if (!d || !tx) return; let P = M.add(d.start, M.sub(VIEW.onPlane(x, y, d.start), d.plane0)); if (e.shiftKey) P = [d.start[0], P[1], d.start[2]];
      const p = POSE.clone(tx.pose0); POSE.setWorldPos(p, d.hips, P); POSE.writeFrame(tx.anim, tx.k, p, [d.hips]); d.p = p; },
    up(x, y, e, c) { const d = this.d; this.d = null; if (!U.tx) return; if (c || !d || !d.p) return cancel(); commit(d.p, [d.hips]); } };
  /* chỉnh khớp lúc nghỉ */
  function restSnap() { const sc = TS(); return { sc, t: sc.nodes.map(n => n.t.slice()), ibm: sc.ibm.map(m => Float64Array.from(m)) }; }
  function restUndo() { const u = U.restUndo.pop(); if (!u || u.sc !== TS()) return status('Không còn bước chỉnh khớp'); u.sc.nodes.forEach((n, i) => n.t = u.t[i]); u.sc.ibm = u.ibm; TI().hgt = null; status('Hoàn tác vị trí khớp'); }
  $('bRestUndo').onclick = restUndo;
  function setRestWorld(sc, j, P, keepKids) { const W = SK.worldRest(sc); const n = sc.nodes[j]; const kidsW = n.children.map(c => M.m4pos(W[c]));
    const Wp = n.parent != null ? W[n.parent] : M.m4I(); n.t = M.m4pt(M.m4inv(Wp), P);
    if (!keepKids) { const W2 = SK.worldRest(sc); n.children.forEach((c, i) => { sc.nodes[c].t = M.m4pt(M.m4inv(W2[j]), kidsW[i]); }); } }
  TOOLS.bone = { down(x, y, e) { const it = TI(); if (!it) return false; const sc = TS(); const W = SK.worldRest(sc); it.W = W; const pr = VIEW.projector(); let best = null, bd = hitR(e) ** 2;
      for (const j of sc.joints) { const q = pr(M.m4pos(W[j])); const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < bd) { bd = d; best = j; } } if (best == null) return false; select(best, true);
      U.restUndo.push(restSnap()); if (U.restUndo.length > 40) U.restUndo.shift(); const p0 = M.m4pos(W[best]);
      const R = SK.roles(sc), mm = RIG.mirrorMap(sc), k = sc.joints.indexOf(best); const hp = M.m4pos(W[R.hips ?? sc.joints[0]]); const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F));
      this.d = { j: best, start: p0, plane0: VIEW.onPlane(x, y, p0), mir: sc.joints[mm[k]], hp, lat, side: SK.sideOf(sc.nodes[best].name) }; return true; },
    move(x, y) { const d = this.d; if (!d) return; const sc = TS(); let P = M.add(d.start, M.sub(VIEW.onPlane(x, y, d.start), d.plane0)); if ($('eAxisLock').checked) P = [d.start[0], P[1], d.start[2]];
      const keep = $('eKids').checked; const refl = q => M.sub(q, M.scl(d.lat, 2 * M.dot(M.sub(q, d.hp), d.lat)));
      if ($('eMirror').checked && !d.side) { const s = M.dot(M.sub(P, d.hp), d.lat); P = M.sub(P, M.scl(d.lat, s)); }   // xương giữa: giữ trên mặt phẳng đối xứng
      setRestWorld(sc, d.j, P, keep); if ($('eMirror').checked && d.mir !== d.j) setRestWorld(sc, d.mir, refl(P), keep);
      const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j])); sc.restEdited = true; sc.restVer = (sc.restVer || 0) + 1; TI().hgt = null; $('modeHint').textContent = `${sc.nodes[d.j].name}: ${P.map(v => v.toFixed(3)).join(', ')}`; },
    up() { if (this.d) { this.d = null; $('modeHint').textContent = HINT.bone + ' · bấm “Gắn lại da” khi xong'; } } };
  $('bRebind').onclick = () => doBind();
  /* cọ weight */
  let paintCache = null;
  function skinNow(sc, W) { const out = []; for (const m of sc.meshes) { const nv = m.pos.length / 3, P = new Float32Array(nv * 3), N = new Float32Array(nv * 3); const Sm = sc.joints.map((j, k) => M.m4mul(W[j], sc.ibm[k]));
    for (let v = 0; v < nv; v++) { const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]], n = [m.nrm[v * 3], m.nrm[v * 3 + 1], m.nrm[v * 3 + 2]]; let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0;
      for (let i = 0; i < 4; i++) { const w = m.wgt[v * 4 + i]; if (w <= 0) continue; const T = Sm[m.jnt[v * 4 + i]]; const q = M.m4pt(T, p), d = M.m4dir(T, n); x += q[0] * w; y += q[1] * w; z += q[2] * w; a += d[0] * w; b += d[1] * w; c += d[2] * w; }
      P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z; N[v * 3] = a; N[v * 3 + 1] = b; N[v * 3 + 2] = c; } out.push({ P, N }); } return out; }
  function mirrorIndex(sc) { const R = SK.roles(sc), W = SK.worldRest(sc), h = SK.height(sc).h || 1; const hp = M.m4pos(W[R.hips ?? sc.joints[0]]); const lat = M.norm(M.cross([0, 1, 0], POSE.frontOf(sc)));
    return sc.meshes.map(m => { const nv = m.pos.length / 3, cell = 0.01 * h, grid = new Map(); const key = p => p.map(v => Math.round(v / cell)).join();
      for (let v = 0; v < nv; v++) { const k = key([m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]); if (!grid.has(k)) grid.set(k, v); }
      const mi = new Int32Array(nv).fill(-1); for (let v = 0; v < nv; v++) { const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]; const q = M.sub(p, M.scl(lat, 2 * M.dot(M.sub(p, hp), lat))); const u = grid.get(key(q)); if (u != null) mi[v] = u; } return mi; }); }
  TOOLS.paint = { down(x, y, e) { const sc = TS(), it = TI(); if (!sc || !it || !sc.meshes.length || !sc.joints.length) return false; if (U.sel == null || sc.joints.indexOf(U.sel) < 0) { status('Chọn xương trước khi vẽ'); return false; }
      if (!paintCache || paintCache.sc !== sc || paintCache.ver !== U.ver + ':' + frameK()) paintCache = { sc, ver: U.ver + ':' + frameK(), sk: skinNow(sc, it.W), mi: $('wPSym').checked ? mirrorIndex(sc) : null };
      if ($('wPSym').checked && !paintCache.mi) paintCache.mi = mirrorIndex(sc);
      U.wUndo.push(sc.meshes.map(m => ({ j: Uint16Array.from(m.jnt), w: Float32Array.from(m.wgt) }))); if (U.wUndo.length > 30) U.wUndo.shift(); this.on = true; this.stroke(x, y); return true; },
    stroke(x, y) { const sc = TS(), it = TI(), pr = VIEW.projector(), r = val('wRad'), eye = VIEW.eyeOf(); const k = sc.joints.indexOf(U.sel); const mm = RIG.mirrorMap(sc); const L = [], LM = [];
      paintCache.sk.forEach(({ P, N }, mi) => { const nv = P.length / 3; for (let v = 0; v < nv; v++) { const p = [P[v * 3] + it.offset[0], P[v * 3 + 1] + it.offset[1], P[v * 3 + 2] + it.offset[2]]; const q = pr(p); if (q[2] <= 0) continue; const d = Math.hypot(q[0] - x, q[1] - y); if (d > r) continue;
        if ($('wPFront').checked && M.dot([N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], M.sub(eye, p)) < 0) continue; const f = M.smooth01(1 - d / r); L.push([mi, v, f]);
        if (paintCache.mi && paintCache.mi[mi][v] >= 0 && paintCache.mi[mi][v] !== v) LM.push([mi, paintCache.mi[mi][v], f]); } });
      /* Đội R (v8): lọc cọ vẽ theo vùng con đã chọn — chỉ vẽ trong vùng khi #ptSubPaintOnly bật
         (sc._paintSubFilter do 23_ui_parts.js đặt; null = vẽ mọi nơi như cũ). */
      const _fL = (sc._paintSubFilter && typeof PARTS !== 'undefined' && PARTS.filterPaintVerts) ? PARTS.filterPaintVerts(sc, sc._paintSubFilter, L) : L;
      const _fLM = (sc._paintSubFilter && typeof PARTS !== 'undefined' && PARTS.filterPaintVerts) ? PARTS.filterPaintVerts(sc, sc._paintSubFilter, LM) : LM;
      const mode = $('wPMode').value, str = val('wStr'); RIG.paint(sc, k, _fL, mode, str, val('wVal')); if (_fLM.length) RIG.paint(sc, mm[k], _fLM, mode, str, val('wVal')); VIEW.refresh(it, true); },
    move(x, y) { brush(x, y); if (this.on) this.stroke(x, y); }, hover(x, y) { brush(x, y); }, up() { this.on = false; syncFK(); } };
  function brush(x, y) { const b = $('brush'); if (U.mode !== 'paint') { b.style.display = 'none'; return; } const r = val('wRad'); b.style.display = 'block'; b.style.width = b.style.height = 2 * r + 'px'; b.style.left = (x - r) + 'px'; b.style.top = (y - r) + 'px'; }
  function wUndo() { const u = U.wUndo.pop(); const sc = TS(); if (!u || !sc || u.length !== sc.meshes.length) return status('Không còn bước weight'); sc.meshes.forEach((m, i) => { m.jnt = u[i].j; m.wgt = u[i].w; }); VIEW.refresh(TI(), true); status('Hoàn tác weight'); }
  $('bWUndo').onclick = wUndo;

  // =================== 7 · DA & WEIGHT ===================
  async function doBind() { const sc = TS(); if (!sc) return; if (!sc.joints.length) { log('Rig đích chưa có xương — tạo xương ở tab 6 trước (hoặc “Đo mesh & tạo xương khớp”)'); return; }
    if (!sc.meshes.length) { log('Rig đích không có mesh để gắn da'); return; } status('Đang gắn da…');
    await new Promise(r => setTimeout(r, 20));
    try { U.wUndo.push(sc.meshes.map(m => ({ j: Uint16Array.from(m.jnt), w: Float32Array.from(m.wgt), p: Float32Array.from(m.pos), n: Float32Array.from(m.nrm) })));
      const st = RIG.bind(sc, bindOpts()); sc.restEdited = false; VIEW.refresh(TI(), false); TI().hgt = null; paintCache = null; const ws = RIG.weightStats(sc);
      $('bindInfo').innerHTML = `Đã gắn ${st.verts} đỉnh vào ${sc.joints.length} xương trong ${st.ms.toFixed(0)} ms (${st.method}) · TB ${ws.avgInf.toFixed(2)} xương/đỉnh · ${ws.unweighted} đỉnh không weight${ws.noWeightBones.length ? ` · xương không nhận đỉnh: ${ws.noWeightBones.slice(0, 6).map(A.esc).join(', ')}${ws.noWeightBones.length > 6 ? '…' : ''}` : ''}`;
      log(`Gắn da: ${st.verts} đỉnh, ${st.ms.toFixed(0)} ms`); status('Đã gắn da'); $('vHeat').checked = true; VIEW.opts.heat = true; $('wHeat').checked = true; if (U.sel == null) { const R = SK.roles(sc); if (R.spine != null) select(R.spine); }
    } catch (e) { log('Gắn da lỗi:', e.message); status('Lỗi gắn da'); } }
  $('bBind').onclick = doBind;
  /* ---- ✨ Auto Gen Weight (đội S, v8): bọc RIG.bind + làm mượt + gương + chuẩn hoá ----
     Module AUTOGENWEIGHT (src/72_autogenweight.js) làm lõi; UI này chỉ nối nút, hiện
     tiến trình, chụp heatmap trước/sau bằng CAP.frame và gọi đúng kiểm tra rò đã có
     (PARTS.leaks — cùng hàm nút #ptLeak dùng). Module nạp sau file này (72 > 13)
     nên tra cứu lười (lazy) trong handler, không tra lúc nối nút. */
  if ($('bAutoWeight')) {
    const AGW = () => (window.BVHAPP && window.BVHAPP.AUTOGENWEIGHT) || (typeof AUTOGENWEIGHT !== 'undefined' ? AUTOGENWEIGHT : null);
    let agwToken = null, agwBeforeShot = null, agwRunning = false;
    const agwOpts = () => ({ method: $('agwMethod').value, smoothIters: +$('agwSmooth').value, mirror: $('agwMirror').checked,
      power: val('wPow'), iters: val('wIter'), maxInf: val('wMax'), thr: val('wThr'),
      sideSplit: $('wSide').checked, hardHead: $('wHeadHard').checked, skipEnds: $('wEnds').checked, weld: $('wWeld').checked });
    const agwHeatOn = () => { const sc = TS(); if (!sc) return; if (U.sel == null) { const R = SK.roles(sc); if (R.spine != null) select(R.spine); }
      $('vHeat').checked = true; VIEW.opts.heat = true; $('wHeat').checked = true; };
    const agwShot = async () => { try { if (typeof CAP === 'undefined' || !CAP.frame || !TI()) return null; agwHeatOn(); await new Promise(r => setTimeout(r, 80)); return CAP.frame(TI(), S.anim, frameK()); } catch (e) { return null; } };
    const agwShow = r => { const s = r.stats, lk = s.leaks;
      $('agwOut').innerHTML = `Auto Gen Weight (${r.method}): <b>${s.verts} đỉnh</b> · ${s.unweighted} đỉnh không weight · lệch tổng ${s.sumErr.toExponential(2)} · TB ${s.avgInf.toFixed(2)} xương/đỉnh · tối đa ${s.maxInf}`
        + ` · gương L↔R lệch ${s.symmetryErr.toFixed(4)} (${s.symmetryPairs} cặp)` + (lk && lk.count != null ? ` · <b>rò weight ${lk.count} đỉnh</b>` : '')
        + ` · ${r.ms.toFixed(0)} ms. Cọ 🖌 Cọ vẽ weight vẫn dùng được để chỉnh tay sau khi gen.`;
      if (lk && lk.count != null && lk.count > 0) $('agwLeakOut').innerHTML = `Rò weight sau gen: ${lk.count} đỉnh — bấm “Chạy kiểm tra rò weight” để xem chi tiết theo cặp bộ phận, hoặc “Sửa rò weight” ở tab Bộ phận để gỡ.`;
      else if (lk && lk.count === 0) $('agwLeakOut').innerHTML = '<span class="ok">Không có rò weight.</span>'; };
    $('bAutoWeight').onclick = async () => { const sc = TS(); if (!sc) return; if (agwRunning) return status('Auto Gen Weight đang chạy…');
      const G = AGW(); if (!G) { log('Auto Gen Weight: chưa nạp module AUTOGENWEIGHT (72_autogenweight.js)'); return status('Chưa nạp module Auto Gen Weight'); }
      if (!sc.joints.length) { log('Rig đích chưa có xương — tạo xương ở tab 6 hoặc Auto Gen Skeleton trước'); return; }
      if (!sc.meshes.length) { log('Rig đích không có mesh để gắn da'); return; }
      agwRunning = true; agwToken = { cancelled: false }; $('bAutoWeight').disabled = true; $('agwCancel').disabled = false; status('Auto Gen Weight…');
      try {
        $('agwProg').textContent = '0% — chụp heatmap trước khi gen…'; agwBeforeShot = await agwShot();
        U.wUndo.push(G.snapshot(sc)); if (U.wUndo.length > 30) U.wUndo.shift();   // nút "↶ Hoàn tác weight" có sẵn cũng hoàn tác được 1 lần gen
        const r = await G.genWeightsAsync(sc, { ...agwOpts(), cancelToken: agwToken,
          onProgress: (p, label) => { $('agwProg').textContent = p + '% — ' + label; } });
        if (!r.ok) { U.wUndo.pop(); $('agwProg').textContent = ''; $('agwOut').textContent = (r.cancelled ? 'Đã huỷ Auto Gen Weight — đã khôi phục weight cũ.' : 'Auto Gen Weight lỗi: ' + (r.missing || []).join('; ')); log('Auto Gen Weight:', (r.missing || []).join('; ')); status(r.cancelled ? 'Đã huỷ, weight cũ đã khôi phục' : 'Lỗi Auto Gen Weight'); return; }
        $('agwProg').textContent = '100% — chụp heatmap sau khi gen…';
        const afterShot = await agwShot();
        if (agwBeforeShot && afterShot) $('agwShots').innerHTML = `<div class="row"><figure style="flex:1"><img src="${agwBeforeShot}" style="width:100%"><figcaption>Heatmap TRƯỚC gen</figcaption></figure><figure style="flex:1"><img src="${afterShot}" style="width:100%"><figcaption>Heatmap SAU gen</figcaption></figure></div>`;
        else if (afterShot) $('agwShots').innerHTML = `<figure><img src="${afterShot}" style="width:100%"><figcaption>Heatmap SAU gen</figcaption></figure>`;
        agwShow(r); $('agwProg').textContent = ''; paintCache = null; TI().hgt = null; VIEW.refresh(TI(), true);
        log(`Auto Gen Weight (${r.method}): ${r.stats.verts} đỉnh, ${r.stats.unweighted} không weight, lệch tổng ${r.stats.sumErr.toExponential(2)}, rò ${r.stats.leaks.count != null ? r.stats.leaks.count : '?'} đỉnh, ${r.ms.toFixed(0)} ms`); status('Đã Auto Gen Weight');
      } catch (e) { log('Auto Gen Weight lỗi:', e.message); status('Lỗi Auto Gen Weight'); }
      finally { agwRunning = false; agwToken = null; $('bAutoWeight').disabled = false; $('agwCancel').disabled = true; } };
    $('agwCancel').onclick = () => { if (agwToken) { agwToken.cancelled = true; $('agwProg').textContent += ' (đang huỷ — có hiệu lực sau bước bind…)'; } };
    $('agwHeat').onclick = async () => { const sc = TS(); if (!sc || !sc.meshes.length) return; const G = AGW();
      if (!agwBeforeShot) { status('Chụp heatmap TRƯỚC…'); agwBeforeShot = await agwShot();
        if (agwBeforeShot) { $('agwShots').innerHTML = `<figure><img src="${agwBeforeShot}" style="width:100%"><figcaption>Heatmap TRƯỚC gen — bấm “✨ Auto Gen Weight” rồi bấm lại nút này để chụp SAU</figcaption></figure>`;
          const ph = G ? G.previewHeat(sc, U.sel != null ? sc.joints.indexOf(U.sel) : 0) : null;
          if (ph && ph.ok) $('agwOut').textContent = `Heatmap TRƯỚC gen — xương ${ph.boneName}: TB weight ${ph.meanW.toFixed(3)} · max ${ph.maxW.toFixed(2)} · ${ph.covered}/${ph.verts} đỉnh có weight > 0,05.`; status('Đã chụp heatmap trước'); }
        else status('Không chụp được heatmap'); return; }
      status('Chụp heatmap SAU…'); const afterShot = await agwShot();
      if (afterShot) { $('agwShots').innerHTML = `<div class="row"><figure style="flex:1"><img src="${agwBeforeShot}" style="width:100%"><figcaption>Heatmap TRƯỚC gen</figcaption></figure><figure style="flex:1"><img src="${afterShot}" style="width:100%"><figcaption>Heatmap SAU gen</figcaption></figure></div>`;
        const ph = G ? G.previewHeat(sc, U.sel != null ? sc.joints.indexOf(U.sel) : 0) : null;
        if (ph && ph.ok) $('agwOut').textContent = `Heatmap SAU gen — xương ${ph.boneName}: TB weight ${ph.meanW.toFixed(3)} · max ${ph.maxW.toFixed(2)} · ${ph.covered}/${ph.verts} đỉnh có weight > 0,05.`;
        agwBeforeShot = null; status('Đã chụp heatmap trước/sau'); }
      else status('Không chụp được heatmap'); };
    $('agwLeak').onclick = () => { const sc = TS(); if (!sc || typeof PARTS === 'undefined') { $('agwLeakOut').textContent = 'Chưa có module kiểm tra rò weight (PARTS).'; return; }
      const r = PARTS.leaks(sc); const by = {}; for (const x of r.list) { const k = PARTS.NAME[x.own] + ' ← ' + x.who.map(w => PARTS.NAME[w]).join('+'); by[k] = (by[k] || 0) + 1; }
      $('agwLeakOut').innerHTML = r.count ? `<span class="bad">Rò weight: ${r.count} đỉnh</span><br>` + Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${A.esc(k)}: ${v}`).join('<br>') : '<span class="ok">Không có rò weight giữa tay ↔ chân, trái ↔ phải, đầu ↔ chân.</span>';
      log(`Auto Gen Weight — kiểm tra rò weight: ${r.count} đỉnh`); };
  }
  const wEdit = (fn, label) => { const sc = TS(); if (!sc || !sc.meshes.length) return; U.wUndo.push(sc.meshes.map(m => ({ j: Uint16Array.from(m.jnt), w: Float32Array.from(m.wgt) }))); const r = fn(sc); VIEW.refresh(TI(), true); paintCache = null; status(label + (r != null ? ': ' + (typeof r === 'object' ? JSON.stringify(r) : r) : '')); };
  $('bWSmooth').onclick = () => wEdit(sc => { RIG.smoothWeights(sc, val('wSmIt'), 0.5); }, 'Đã làm mượt weight');
  $('bWSmoothB').onclick = () => { if (U.sel == null) return status('Chọn xương trước'); wEdit(sc => { RIG.smoothWeights(sc, val('wSmIt'), 0.5, sc.joints.indexOf(U.sel)); }, 'Làm mượt ' + TS().nodes[U.sel].name); };
  $('bWNorm').onclick = () => wEdit(sc => RIG.normalizeWeights(sc), 'Chuẩn hoá (đỉnh sửa)');
  $('bWMirL').onclick = () => wEdit(sc => RIG.mirrorWeights(sc, 'L2R'), 'Đối xứng trái → phải');
  $('bWMirR').onclick = () => wEdit(sc => RIG.mirrorWeights(sc, 'R2L'), 'Đối xứng phải → trái');
  $('bWDis').onclick = () => { if (U.sel == null) return status('Chọn xương trước'); wEdit(sc => RIG.dissolveBone(sc, sc.joints.indexOf(U.sel)), 'Dồn weight cho cha (đỉnh)'); };
  $('wHeat').onchange = () => { VIEW.opts.heat = $('wHeat').checked; $('vHeat').checked = VIEW.opts.heat; };
  $('vHeat').onchange = () => { VIEW.opts.heat = $('vHeat').checked; $('wHeat').checked = VIEW.opts.heat; if (VIEW.opts.heat && U.sel == null) { const R = TS() ? SK.roles(TS()) : {}; if (R.spine != null) select(R.spine); } };
  $('vWire').onchange = () => { VIEW.opts.wire = $('vWire').checked; };
  $('bWStats').onclick = () => { const sc = TS(); if (!sc || !sc.meshes.length) return; const ws = RIG.weightStats(sc), sy = RIG.symmetryError(sc);
    const top = sc.joints.map((j, k) => [sc.nodes[j].name, ws.perBone[k]]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const rows = [['Số đỉnh', ws.verts], ['Đỉnh không weight', ws.unweighted, ws.unweighted ? 'FAIL' : 'PASS'], ['Sai lệch tổng weight lớn nhất', ws.sumErr.toExponential(2), ws.sumErr < 1e-3 ? 'PASS' : 'WARN'],
      ['Xương / đỉnh (TB · max)', ws.avgInf.toFixed(2) + ' · ' + ws.maxInf, ws.maxInf <= 4 ? 'PASS' : 'FAIL'], ['Giá trị lỗi (NaN, âm, chỉ số sai)', ws.bad, ws.bad ? 'FAIL' : 'PASS'],
      ['Lệch đối xứng trái/phải (TB |Δw|)', sy.err.toFixed(4) + ` (${sy.pairs} cặp)`, sy.err < 0.05 ? 'PASS' : sy.err < 0.15 ? 'WARN' : 'FAIL'], ['Xương biến dạng không nhận đỉnh', ws.noWeightBones.length, ws.noWeightBones.length ? 'INFO' : 'PASS'],
      ...top.map(([n, c]) => ['· ' + n, c + ' đỉnh', 'INFO'])];
    $('wStats').innerHTML = '<tr><th>Mục</th><th>Giá trị</th><th></th></tr>' + rows.map(r => `<tr><td>${A.esc(r[0])}</td><td class="mono">${r[1]}</td><td>${r[2] ? `<span class="st ${r[2]}">${r[2]}</span>` : ''}</td></tr>`).join(''); };
  $('bDeform').onclick = () => { const sc = TS(); if (!sc || !sc.meshes.length) return; try { const r = RIG.deformTest(sc, 90);
      $('wStats').innerHTML = `<tr><th>Thử uốn khuỷu/gối 90°, vai 35°, lưng 20°</th><th></th></tr><tr><td>Giãn cạnh TB</td><td class="mono">${(r.meanStretch * 100).toFixed(2)}%</td></tr><tr><td>Giãn cạnh lớn nhất</td><td class="mono">${(r.maxStretch * 100).toFixed(1)}%</td></tr><tr><td>Tam giác sụp (&lt;10% diện tích)</td><td class="mono">${r.collapsed} / ${r.tris}</td></tr>`;
      const a = POSE.restAnim(sc, 1, 30, 'Deform90'); POSE.writeFrame(a, 0, r.pose); A.setAnim(a); status('Đang hiện tư thế thử uốn'); } catch (e) { log(e.message); } };
  $('bROM').onclick = () => { const sc = TS(); if (!sc) return; try { const a = RIG.romAnim(sc); A.setAnim(a); S.playing = true; $('bPlay').textContent = '❚❚'; log('Clip ROM_test: tay giơ/hạ, gập khuỷu, gập gối, xoắn vai, cúi, xoay đầu, nắm ngón (8 s)'); } catch (e) { log('ROM lỗi:', e.message); } };
  $('bRigGlb').onclick = () => { const sc = TS(); if (!sc) return; A.dl(GLTF.write(sc, { anims: [], keepOriginal: false }), (sc.name || 'rig') + '_rig.glb', 'model/gltf-binary'); };
  $('bRigFbx').onclick = () => { const sc = TS(); if (!sc) return; A.dl(FBX.write(sc, [], { withMesh: true, name: sc.name }), (sc.name || 'rig') + '_rig.fbx', 'application/octet-stream'); };

  // =================== hiển thị ===================
  $('vBone').onchange = () => { VIEW.opts.boneStyle = $('vBone').value; }; $('vAxes').onchange = () => { VIEW.opts.axes = $('vAxes').checked; }; $('vDots').onchange = () => { VIEW.opts.jointDots = $('vDots').checked; };
  function onion(f) { if (!$('vOnion').checked || !S.anim || !TI()) return; const sc = TS(), st = Math.max(1, val('vOnionStep')), js = new Set(sc.joints);
    for (const [dk, col] of [[-2, [1, 0.35, 0.35, 0.22]], [-1, [1, 0.45, 0.45, 0.42]], [1, [0.4, 1, 0.5, 0.42]], [2, [0.4, 1, 0.5, 0.22]]]) { const k = Math.round(f) + dk * st; if (k < 0 || k >= S.anim.n) continue; const W = SK.worldAt(sc, S.anim, k);
      for (const j of sc.joints) { const p = sc.nodes[j].parent; if (p == null || !js.has(p)) continue; VIEW.overlay.lines.push([[...M.m4pos(W[p]), ...col], [...M.m4pos(W[j]), ...col]]); } } }
  function trail() { if (!$('vTrail').checked || !S.anim || U.sel == null || !TS()) return; const key = U.ver + ':' + U.sel + ':' + S.anim.n + ':' + S.anim.name;
    if (!U.trail || U.trail.key !== key) { const pts = []; const step = Math.max(1, Math.floor(S.anim.n / 240)); for (let k = 0; k < S.anim.n; k += step) pts.push(M.m4pos(SK.worldAt(TS(), S.anim, k)[U.sel])); U.trail = { key, pts }; }
    const P = U.trail.pts; for (let i = 0; i < P.length - 1; i++) { const t = i / P.length; VIEW.overlay.lines.push([[...P[i], 0.95, 0.75 * t + 0.2, 1 - t, 0.8], [...P[i + 1], 0.95, 0.75 * t + 0.2, 1 - t, 0.8]]); } }
  // =================== móc mỗi khung hình ===================
  S.hooks.push(f => {
    const it = TI(), sc = TS(); if (!it || !sc || it.sc !== sc) return;
    if (U.mode === 'bone') { VIEW.pose(it, null, 0); }
    else if (S.anim && U.layer.some(c => c.on && c.blend > 0 && c.target)) { const p = POSE.evalLayer(sc, S.anim, f, U.layer); VIEW.poseW(it, POSE.world(p)); }
    onion(f); trail();
    const W = it.W; if (!W) return;
    for (const c of U.layer) if (c.on && c.target) { const end = M.m4pos(W[c.joints[c.joints.length - 1]]); VIEW.overlay.handles.push([...c.target, 0.3, 0.95, 1, 1]); VIEW.overlay.lines.push([[...end, 0.3, 0.95, 1, 0.6], [...c.target, 0.3, 0.95, 1, 0.6]]);
      if (c.pole) VIEW.overlay.handles.push([...c.pole, 0.75, 0.5, 1, 1]); }
    if (U.mode === 'ik') for (const h of handlesNow()) { if (h.c && h.c.on) continue; const col = h.kind === 'eff' ? [1, 0.62, 0.2, 1] : h.kind === 'pole' ? [0.78, 0.5, 1, 1] : [1, 0.95, 0.3, 1]; VIEW.overlay.handles.push([...h.pos, ...col]);
      if (h.kind === 'pole') { const mid = M.m4pos(W[h.c.joints[1]]); VIEW.overlay.lines.push([[...mid, 0.78, 0.5, 1, 0.5], [...h.pos, 0.78, 0.5, 1, 0.5]]); } }
    if (U.sel != null && W[U.sel]) { const c = M.m4pos(W[U.sel]); VIEW.overlay.big.push([...c, 1, 1, 1, 0.95]);
      if (U.mode === 'fk') { const cols = [[1, 0.3, 0.3, 1], [0.3, 1, 0.4, 1], [0.35, 0.6, 1, 1]]; ringAxes(W, U.sel).forEach((ax, i) => { const P = ringPts(c, ax, ringR()); for (let s = 0; s < P.length - 1; s++) VIEW.overlay.lines.push([[...P[s], ...cols[i]], [...P[s + 1], ...cols[i]]]); });
        const P = ringPts(c, M.scl(VIEW.viewDir(), -1), ringR() * 1.18); for (let s = 0; s < P.length - 1; s++) VIEW.overlay.lines.push([[...P[s], 0.9, 0.9, 0.9, 0.5], [...P[s + 1], 0.9, 0.9, 0.9, 0.5]]); } }
    if (U.mode !== 'view' && $('vFollow').checked) $('vFollow').checked = false;
    if (!U.tx && !fkTx && (U.lastK !== frameK() || U.lastVer !== U.ver)) { U.lastK = frameK(); U.lastVer = U.ver; if ($('p-pose').classList.contains('on')) syncFK(); }
  });
  S.onTarget.push(sc => { U.sel = null; VIEW.opts.selJoint = null; U.undo = []; U.redo = []; U.restUndo = []; U.wUndo = []; paintCache = null; U.trail = null; boneLists(); buildLayer(); syncFK(); if (TI()) { TI().wsel = -1; TI().hgt = null; } });
  S.onAnim.push(() => { U.trail = null; U.ver++; for (const c of U.layer) { c.on = false; } renderIK(); });
  // =================== phím tắt ===================
  document.addEventListener('keydown', e => { if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return; const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); return e.shiftKey ? redo() : (U.mode === 'bone' ? restUndo() : U.mode === 'paint' ? wUndo() : undo()); }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); return redo(); }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const mm = { v: 'view', r: 'fk', g: 'ik', t: 'root', b: 'bone', p: 'paint', h: 'shape', c: 'ctrl' }; if (mm[k]) return setMode(mm[k]);
    if (k === 'f') return focusSel(); if (k === 'm') return $('bPMirror').click(); if (k === 'k') return $('bPKeyAll').click(); if (k === 'delete' || k === 'backspace') return $('bPResetBone').click();
    const vv = { 1: 'front', 2: 'back', 3: 'left', 4: 'right', 5: 'top', 6: 'persp' }[k]; if (vv) VIEW.setView(vv);
    if (k === '[' || k === ']') { if (U.mode === 'paint') { setVal('wRad', M.clamp(val('wRad') * (k === ']' ? 1.2 : 0.83), 5, 160)); } } });
  // khởi tạo với rig hiện có
  const init = () => { if (TS()) { boneLists(); buildLayer(); syncFK(); } else setTimeout(init, 200); }; init();
  Object.assign(A, { buildLayer, frameK, begin, commit, cancel, quickEdit, setVal, val, syncFK, HINT, select, setMode, ensureAnim, undo, redo, bake, buildRig, doBind, params, U, TOOLS, parseOBJ, loadKind });
})();
