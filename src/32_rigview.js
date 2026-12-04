"use strict";
/* ===================================================================================
   32_rigview.js — Đội E, v7: MỞ RỘNG RIG NGAY TRÊN VIEWPORT (module RIGVIEW)
   Làm trực tiếp trên viewport, chế độ riêng "🔧 Rig" (không đụng chế độ 🦴 Khớp cũ):
   • Sửa xương bằng chuột/chạm: kéo dời (số đo dài + góc theo thời gian thực), kéo ra
     khỏi khớp để tạo xương mới, xoá (cây con / nối lại, hỏi trước), tách, gộp,
     roll quanh trục xương, đổi cha bằng kéo-thả (chặn vòng lặp), đổi tên tại chỗ.
   • Đối xứng + khớp mesh: nhân bản chuỗi trái↔phải, kiểm tra đối xứng, snap vào mặt
     mesh, căn khớp vào tâm tiết diện chi, báo khớp lệch khỏi da (tô đỏ).
   • Cọ weight nâng cao: gradient / blur / sharpen / flood fill theo vùng, tooltip
     weight khi di chuột, thử uốn khuỷu/gối 90° để soi chỗ gập (không ghi vào clip).
   • Mẫu rig: kéo preset thả lên mesh, xem trước khung xương bán trong suốt (Chốt/Huỷ),
     lưu/tải mẫu rig riêng (localStorage + JSON).
   • Hoàn tác/làm lại cho MỌI thao tác rig (stack riêng U.rigUndo — xem RIGVIEW.hist),
     ghi lại lịch sử thao tác (bấm vào 1 mục để nhảy về trạng thái đó).
   Mọi thao tác đổi vị trí/xoay lúc nghỉ đều đi đúng mẫu cập nhật IBM của chế độ
   🦴 Khớp (13_ui_rig.js): setRestWorld + sc.ibm = inv(worldRest) để mesh đứng yên.
   KHÔNG sửa file nào khác; giao diện ở 33_ui_rigview.js.
   =================================================================================== */
const RIGVIEW = (() => {
  const A = window.BVHAPP, S = A.S;
  const TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status;
  const $ = id => document.getElementById(id);
  const live = sc => sc === TS();
  const needSc = sc => { sc = sc || TS(); if (!sc) throw new Error('Chưa có rig'); return sc; };
  const nm = (sc, j) => sc.nodes[j] ? sc.nodes[j].name : ('#' + j);
  const jIdx = (sc, j) => { const k = sc.joints.indexOf(j); if (k < 0) throw new Error('Xương "' + nm(sc, j) + '" không nằm trong rig'); return k; };
  const hitR = e => e && e.pointerType === 'touch' ? 30 : 16;

  /* ---------------- trục đối xứng (giống chế độ 🦴 Khớp) ---------------- */
  function symAxis(sc) { const R = SK.roles(sc), W = SK.worldRest(sc);
    const hp = R.hips != null ? M.m4pos(W[R.hips]) : [0, 0, 0];
    const lat = M.norm(M.cross([0, 1, 0], POSE.frontOf(sc))); return { lat, hp }; }
  const reflPt = (ax, p) => M.sub(p, M.scl(ax.lat, 2 * M.dot(M.sub(p, ax.hp), ax.lat)));
  const reflMat3 = lat => { const [x, y, z] = lat; return [1 - 2 * x * x, -2 * x * y, -2 * x * z, -2 * y * x, 1 - 2 * y * y, -2 * y * z, -2 * z * x, -2 * z * y, 1 - 2 * z * z]; };

  const assertJoint = (sc, j) => { if (j == null || !sc.joints.includes(j) || sc.nodes[j]._deleted) throw new Error('Xương "' + nm(sc, j) + '" không còn trong rig (đã xoá hoặc không phải joint)'); };
  /* ---------------- đặt vị trí / xoay lúc nghỉ (mẫu 13_ui_rig.js) ---------------- */
  function setRestWorld(sc, j, P, keepKids) { const W = SK.worldRest(sc); const n = sc.nodes[j]; const kidsW = n.children.map(c => M.m4pos(W[c]));
    const Wp = n.parent != null ? W[n.parent] : M.m4I(); n.t = M.m4pt(M.m4inv(Wp), P);
    if (!keepKids) { const W2 = SK.worldRest(sc); n.children.forEach((c, i) => { sc.nodes[c].t = M.m4pt(M.m4inv(W2[j]), kidsW[i]); }); } }
  function setRestWorldRot(sc, j, Rw) { const W = SK.worldRest(sc); const n = sc.nodes[j];
    const Rp = n.parent != null ? M.m4rot3(W[n.parent]) : M.m3I();
    let Rl = M.m3mul(M.m3T(Rp), Rw); if (n.preRot) Rl = M.m3mul(M.m3T(n.preRot), Rl);
    let q = M.m32q(Rl); if (M.qdot(q, n.r) < 0) q = q.map(v => -v); n.r = q; }
  /* đổi cha nhưng giữ nguyên vị trí + hướng thế giới của xương (cả cây con theo sau) */
  function reparentPreserve(sc, c, newParent) {
    const W = SK.worldRest(sc); const pos = M.m4pos(W[c]), Rw = M.m4rot3(W[c]);
    const oldP = sc.nodes[c].parent;
    if (oldP != null) { const sib = sc.nodes[oldP].children; const i = sib.indexOf(c); if (i >= 0) sib.splice(i, 1); }
    sc.nodes[c].parent = newParent;
    if (newParent != null) sc.nodes[newParent].children.push(c);
    const Wp = newParent != null ? W[newParent] : M.m4I();
    sc.nodes[c].t = M.m4pt(M.m4inv(Wp), pos);
    setRestWorldRot(sc, c, Rw); }
  function recomputeIBM(sc) { const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j])); sc.restEdited = true; sc.restVer = (sc.restVer || 0) + 1; if (live(sc) && TI()) TI().hgt = null; }
  const depthOf = (sc, j) => { let d = 0, p = sc.nodes[j].parent; while (p != null) { d++; p = sc.nodes[p].parent; } return d; };
  const nearestJointAncestor = (sc, j) => { const js = new Set(sc.joints); let p = sc.nodes[j].parent; while (p != null && !js.has(p)) p = sc.nodes[p].parent; return p; };
  const boneAxis = (sc, j) => { const W = SK.worldRest(sc); const p = M.m4pos(W[j]); const par = sc.nodes[j].parent;
    if (par != null) { const d = M.sub(p, M.m4pos(W[par])); if (M.len(d) > 1e-6) return M.norm(d); }
    const c = sc.nodes[j].children[0]; if (c != null) { const d = M.sub(M.m4pos(W[c]), p); if (M.len(d) > 1e-6) return M.norm(d); } return [0, 1, 0]; };
  function measure(sc, j) { const W = SK.worldRest(sc); const p = M.m4pos(W[j]); const par = sc.nodes[j].parent; let len = null, angle = null;
    if (par != null) { const pp = M.m4pos(W[par]); len = M.dist(p, pp); const gp = sc.nodes[par].parent;
      if (gp != null) { const gpP = M.m4pos(W[gp]); const d1 = M.norm(M.sub(p, pp)), d0 = M.norm(M.sub(pp, gpP)); angle = Math.acos(M.clamp(M.dot(d0, d1), -1, 1)) * M.R2D; } }
    return { pos: p, len, angle }; }
  const fmtMeasure = (sc, j, m) => { const L = m.len != null ? (m.len * 100).toFixed(1) + ' cm' : '—'; const G = m.angle != null ? m.angle.toFixed(1) + '°' : '—'; return nm(sc, j) + ' · dài ' + L + ' · góc với xương cha ' + G; };

  /* ---------------- snapshot / lịch sử hoàn tác riêng cho rig ---------------- */
  function snapStruct(sc) { return { nodes: sc.nodes.map(n => ({ name: n.name, canon: n.canon, parent: n.parent, children: n.children.slice(), t: n.t.slice(), r: n.r.slice(), s: n.s.slice(), preRot: n.preRot ? n.preRot.slice() : undefined, _deleted: !!n._deleted })),
    joints: sc.joints.slice(), ibm: sc.ibm.map(m => Float64Array.from(m)), restEdited: !!sc.restEdited,
    roleMap: sc.roleMap ? JSON.parse(JSON.stringify(sc.roleMap)) : undefined }; }
  function restoreStruct(sc, s) { sc.nodes = s.nodes.map(n => ({ name: n.name, canon: n.canon, parent: n.parent, children: n.children.slice(), t: n.t.slice(), r: n.r.slice(), s: n.s.slice(), preRot: n.preRot ? n.preRot.slice() : undefined, _deleted: !!n._deleted }));
    sc.joints = s.joints.slice(); sc.ibm = s.ibm.map(m => Float64Array.from(m)); sc.restEdited = s.restEdited;
    if (s.roleMap) sc.roleMap = JSON.parse(JSON.stringify(s.roleMap)); else delete sc.roleMap; }
  const snapWeights = sc => sc.meshes.map(m => ({ j: Uint16Array.from(m.jnt), w: Float32Array.from(m.wgt) }));
  function restoreWeights(sc, w) { sc.meshes.forEach((m, i) => { if (w[i]) { m.jnt = Uint16Array.from(w[i].j); m.wgt = Float32Array.from(w[i].w); } }); }
  const HIST_MAX = 20;
  const hist = { states: [], idx: -1 };
  let histHook = null;
  const setHistHook = fn => { histHook = fn; };
  function renderHist() { try { histHook && histHook(); } catch (e) {} }
  function histBase(sc) { if (hist.states.length) return; hist.states = [{ label: 'Trạng thái ban đầu', type: 'base', joints: [], t: Date.now(), struct: snapStruct(sc), weights: snapWeights(sc) }]; hist.idx = 0; }
  function histBegin(sc, touchWeights) { histBase(sc); const cur = hist.states[hist.idx]; if (touchWeights && cur && !cur.weights) cur.weights = snapWeights(sc); }
  function histPush(sc, label, type, joints, touchWeights) {
    hist.states.length = hist.idx + 1;
    hist.states.push({ label, type, joints: joints || [], t: Date.now(), struct: snapStruct(sc), weights: touchWeights ? snapWeights(sc) : null });
    if (hist.states.length > HIST_MAX) hist.states.shift();
    hist.idx = hist.states.length - 1; renderHist(); }
  function histRestore(i, sc) { sc = sc || TS(); if (!sc || i < 0 || i >= hist.states.length) return false; hist.idx = i; const st = hist.states[i];
    restoreStruct(sc, st.struct); if (st.weights) restoreWeights(sc, st.weights);
    recomputeIBM(sc); refreshView(sc, true); afterStruct(sc); renderHist(); return true; }
  function undo(sc) { sc = sc || TS(); if (hist.idx <= 0) { status('Không còn gì để hoàn tác'); return false; } const ok = histRestore(hist.idx - 1, sc); if (ok) status('Đã hoàn tác: ' + (hist.states[hist.idx] || {}).label); return ok; }
  function redo(sc) { sc = sc || TS(); if (hist.idx >= hist.states.length - 1) { status('Không còn gì để làm lại'); return false; } const ok = histRestore(hist.idx + 1, sc); if (ok) status('Đã làm lại: ' + (hist.states[hist.idx] || {}).label); return ok; }
  const history = () => hist.states.map((s, i) => ({ i, label: s.label, type: s.type, joints: s.joints, t: s.t, current: i === hist.idx }));
  const jumpTo = i => histRestore(i);
  /* đổi rig đích: lịch sử cũ thuộc về rig cũ, không được hoàn tác sang rig mới */
  function resetHistory(sc) { sc = sc || TS(); hist.states = []; hist.idx = -1; if (sc) histBase(sc); renderHist(); }
  function logOp(type, label, joints) { log('Rig viewport [' + type + ']: ' + label + (joints && joints.length ? ' — ' + joints.join(', ') : '')); }

  /* ---------------- làm tươi viewport / danh sách xương sau khi sửa ---------------- */
  function refreshView(sc, weightsChanged) { if (!live(sc)) return; const it = TI(); if (!it) return;
    if (weightsChanged) VIEW.refresh(it, true);
    VIEW.pose(it, null, 0); }
  function refreshBoneList() { const sc = TS(); if (!sc || !$('boneList')) return; try {
    const depth = j => depthOf(sc, j); const ord = SK.order(sc).filter(j => sc.joints.includes(j));
    $('boneList').innerHTML = ord.map(j => `<div data-j="${j}" style="padding-left:${6 + depth(j) * 9}px">${A.esc(sc.nodes[j].name)}</div>`).join('');
    const opts = ord.map(j => `<option value="${j}">${'· '.repeat(Math.min(depth(j), 12))}${A.esc(sc.nodes[j].name)}</option>`).join('');
    if ($('pBone')) $('pBone').innerHTML = '<option value="">—</option>' + opts; if ($('wBone')) $('wBone').innerHTML = opts;
    const R = SK.roles(sc); if ($('boneSum')) $('boneSum').textContent = `${sc.joints.length} xương · ${Object.keys(R).length} vai trò nhận ra · ${sc.meshes.length} mesh`;
    document.querySelectorAll('#boneList div').forEach(d => d.classList.toggle('on', +d.dataset.j === A.U.sel));
  } catch (e) { log('Rig viewport: không làm tươi được danh sách xương: ' + e.message); } }
  function afterStruct(sc) { if (!live(sc)) return; try { A.buildLayer && A.buildLayer(); } catch (e) {} try { A.syncFK && A.syncFK(); } catch (e) {} if (A.U) A.U.trail = null; refreshBoneList(); }
  /* bọc 1 thao tác rời rạc: chụp trước → sửa → cập nhật IBM + làm tươi → ghi lịch sử */
  function op(sc, label, type, joints, touchWeights, fn, record = true) {
    if (record) histBegin(sc, touchWeights);
    const r = fn(sc);
    recomputeIBM(sc);
    if (record) { histPush(sc, label, type, joints, touchWeights); logOp(type, label, joints); }
    refreshView(sc, touchWeights);
    if (r && r.struct) afterStruct(sc);
    return r; }

  /* ================= 1 · SỬA XƯƠNG ================= */
  /* dời khớp (phần sửa thuần — kéo dùng histBegin/histPush riêng để không ghi mỗi frame) */
  function moveJointApply(sc, j, P, opts = {}) {
    assertJoint(sc, j);
    setRestWorld(sc, j, P, !!opts.keepKids);
    if (opts.mirror) { const mm = RIG.mirrorMap(sc), k = sc.joints.indexOf(j); const mj = sc.joints[mm[k]];
      if (mj !== j && mj != null) { const ax = symAxis(sc); setRestWorld(sc, mj, reflPt(ax, P), !!opts.keepKids); } }
    recomputeIBM(sc); return measure(sc, j); }
  function moveJoint(sc, j, P, opts = {}) { sc = needSc(sc); const name = nm(sc, j);
    return op(sc, 'Dời ' + name, 'move', [name], false, s => { const m = moveJointApply(s, j, P, opts); return { ...m, struct: false }; }, opts.record !== false); }
  const uniqueName = (sc, base) => { const taken = new Set(sc.nodes.filter(n => !n._deleted).map(n => n.name)); let n = base, i = 2; while (taken.has(n)) n = base + '_' + (i++); return n; };
  function addBoneApply(sc, parentJ, P, name) {
    assertJoint(sc, parentJ);
    const W = SK.worldRest(sc); const Wp = W[parentJ];
    const stem = (sc.nodes[parentJ].canon || sc.nodes[parentJ].name).replace(/^mixamorig:/, '');
    const idx = sc.nodes.length;
    sc.nodes.push({ name: uniqueName(sc, name || stem + '_moi'), canon: null, parent: parentJ, children: [], t: M.m4pt(M.m4inv(Wp), P), r: [0, 0, 0, 1], s: [1, 1, 1] });
    sc.nodes[parentJ].children.push(idx); sc.joints.push(idx); return idx; }
  function addBone(sc, parentJ, P, name, opts = {}) { sc = needSc(sc);
    let out = null;
    op(sc, 'Thêm xương dưới ' + nm(sc, parentJ), 'add', [nm(sc, parentJ)], false, s => { out = addBoneApply(s, parentJ, P, name); return { struct: true }; }, opts.record !== false);
    return out; }
  function removeJointFromSkin(sc, k) { for (const m of sc.meshes) { for (let i = 0; i < m.jnt.length; i++) { if (m.jnt[i] === k) { m.jnt[i] = 0; m.wgt[i] = 0; } else if (m.jnt[i] > k) m.jnt[i]--; } } }
  function dropNode(sc, x) { const n = sc.nodes[x]; n._deleted = true; n.children = [];
    const p = n.parent; if (p != null) { const sib = sc.nodes[p].children; const i = sib.indexOf(x); if (i >= 0) sib.splice(i, 1); }
    n.parent = null; if (sc.roleMap) for (const key in sc.roleMap) if (sc.roleMap[key] === x) delete sc.roleMap[key]; }
  function deleteBoneApply(sc, j, mode) {
    assertJoint(sc, j);
    const jset = new Set(sc.joints);
    /* nối lại: chỉ xoá đúng xương j, các con được nối cho cha của j;
       cây con: xoá j + toàn bộ hậu duệ là joint */
    const sub = [j];
    if (mode === 'subtree') { const walk = x => { sc.nodes[x].children.forEach(c => { if (jset.has(c)) sub.push(c); walk(c); }); }; walk(j); }
    sub.sort((a, b) => depthOf(sc, b) - depthOf(sc, a));
    if (mode === 'relink') { const np = nearestJointAncestor(sc, j);
      if (np == null && sc.nodes[j].children.length > 0) throw new Error('Xương gốc không xoá kiểu nối lại được — dùng "Xoá cả cây con"');
      for (const c of sc.nodes[j].children.slice()) reparentPreserve(sc, c, np); }
    const removed = sub.map(x => nm(sc, x));
    for (const x of sub) { const k = sc.joints.indexOf(x);
      if (k >= 0) { try { RIG.dissolveBone(sc, k); } catch (e) {} removeJointFromSkin(sc, k); sc.joints.splice(k, 1); }
      dropNode(sc, x); }
    return { removed }; }
  function deleteBone(sc, j, mode = 'relink', opts = {}) { sc = needSc(sc); const name = nm(sc, j);
    let out = null;
    op(sc, 'Xoá ' + name + (mode === 'subtree' ? ' (cả cây con)' : ' (nối lại cha–con)'), 'delete', [name], true, s => { out = deleteBoneApply(s, j, mode); return { ...out, struct: true }; }, opts.record !== false);
    return out; }
  function splitBoneApply(sc, j, P, t) {
    assertJoint(sc, j);
    const par = nearestJointAncestor(sc, j); if (par == null) throw new Error('Không tách được xương gốc (không có xương cha)');
    const W = SK.worldRest(sc); const a = M.m4pos(W[par]), b = M.m4pos(W[j]);
    const RP = sc.meshes.map(m => RIG.restPN(sc, m).P);   // vị trí đỉnh TRƯỚC khi sửa (để chia weight)
    P = P || M.lerp3(a, b, 0.5);
    const ab = M.sub(b, a), ab2 = M.dot(ab, ab) || 1;
    const tt = t != null ? M.clamp(t, 0.05, 0.95) : M.clamp(M.dot(M.sub(P, a), ab) / ab2, 0.05, 0.95);
    const mid = sc.nodes.length;
    sc.nodes.push({ name: uniqueName(sc, (sc.nodes[j].canon || sc.nodes[j].name).replace(/^mixamorig:/, '') + '_tach'), canon: null, parent: par, children: [j], t: M.m4pt(M.m4inv(W[par]), P), r: [0, 0, 0, 1], s: [1, 1, 1] });
    const oldPar = sc.nodes[j].parent;   // cha thật (có thể là node không phải joint)
    if (oldPar != null) { const sib0 = sc.nodes[oldPar].children; const pi0 = sib0.indexOf(j); if (pi0 >= 0) sib0.splice(pi0, 1); }
    const sib = sc.nodes[par].children; const pi = sib.indexOf(j); if (pi >= 0) sib[pi] = mid; else sib.push(mid);
    sc.nodes[j].parent = mid;
    const Wmid = M.m4mul(W[par], SK.localMat(sc.nodes[mid]));
    sc.nodes[j].t = M.m4pt(M.m4inv(Wmid), b);
    sc.joints.push(mid);
    const kj = sc.joints.indexOf(j), km = sc.joints.length - 1;
    sc.meshes.forEach((m, mi) => { const nv = m.pos.length / 3;
      for (let v = 0; v < nv; v++) for (let c = 0; c < 4; c++) if (m.jnt[v * 4 + c] === kj && m.wgt[v * 4 + c] > 0) {
        const p = [RP[mi][v * 3], RP[mi][v * 3 + 1], RP[mi][v * 3 + 2]]; const u = M.dot(M.sub(p, a), ab) / ab2;
        if (u < tt) m.jnt[v * 4 + c] = km; } });
    return { mid, name: sc.nodes[mid].name, t: tt }; }
  function splitBone(sc, j, P, t, opts = {}) { sc = needSc(sc); let out = null;
    op(sc, 'Tách ' + nm(sc, j), 'split', [nm(sc, j)], true, s => { out = splitBoneApply(s, j, P, t); return { ...out, struct: true }; }, opts.record !== false);
    return out; }
  function mergeBonesApply(sc, a, b) {
    assertJoint(sc, a); assertJoint(sc, b);
    if (nearestJointAncestor(sc, b) !== a) throw new Error('Chỉ gộp được 2 xương nối tiếp (cha–con): "' + nm(sc, a) + '" không phải cha trực tiếp của "' + nm(sc, b) + '"');
    for (const c of sc.nodes[b].children.slice()) reparentPreserve(sc, c, a);
    const kb = sc.joints.indexOf(b); try { RIG.dissolveBone(sc, kb); } catch (e) {} removeJointFromSkin(sc, kb); sc.joints.splice(kb, 1);
    dropNode(sc, b); return { merged: nm(sc, b), into: nm(sc, a) }; }
  function mergeBones(sc, a, b, opts = {}) { sc = needSc(sc); let out = null;
    op(sc, 'Gộp ' + nm(sc, b) + ' vào ' + nm(sc, a), 'merge', [nm(sc, a), nm(sc, b)], true, s => { out = mergeBonesApply(s, a, b); return { ...out, struct: true }; }, opts.record !== false);
    return out; }
  function setParentApply(sc, j, newParent) {
    assertJoint(sc, j);
    if (j === newParent) throw new Error('Xương không thể làm cha của chính nó');
    if (!sc.joints.includes(newParent)) throw new Error('Xương đích "' + nm(sc, newParent) + '" không nằm trong rig');
    let p = newParent; while (p != null) { if (p === j) throw new Error('Đổi cha tạo vòng lặp cây xương (đích nằm dưới xương này)'); p = sc.nodes[p].parent; }
    if (sc.nodes[j].parent === newParent) return { changed: false };
    reparentPreserve(sc, j, newParent); return { changed: true }; }
  function setParent(sc, j, newParent, opts = {}) { sc = needSc(sc); let out = null;
    op(sc, 'Đổi cha ' + nm(sc, j) + ' → ' + nm(sc, newParent), 'parent', [nm(sc, j), nm(sc, newParent)], false, s => { out = setParentApply(s, j, newParent); return { ...out, struct: true }; }, opts.record !== false);
    return out; }
  function renameBoneApply(sc, j, name) {
    assertJoint(sc, j);
    name = (name || '').trim(); if (!name) throw new Error('Tên xương không được trống');
    const dup = sc.nodes.findIndex((n, i) => i !== j && !n._deleted && n.name === name);
    if (dup >= 0) throw new Error('Đã có xương tên "' + name + '"');
    const old = sc.nodes[j].name; sc.nodes[j].name = name; return { old, name }; }
  function renameBone(sc, j, name, opts = {}) { sc = needSc(sc); let out = null;
    op(sc, 'Đổi tên → ' + name, 'rename', [name], false, s => { out = renameBoneApply(s, j, name); return { ...out, struct: true }; }, opts.record !== false);
    return out; }
  /* roll quanh trục xương (phần sửa thuần — kéo dùng histBegin/histPush riêng) */
  function rollJointApply(sc, j, degDelta) { assertJoint(sc, j); const W = SK.worldRest(sc); const axis = boneAxis(sc, j);
    const Rw = M.m4rot3(W[j]); const Rnew = M.m3mul(M.axisAngle(axis, degDelta * M.D2R), Rw);
    setRestWorldRot(sc, j, Rnew); recomputeIBM(sc); return { axis }; }
  function rollJoint(sc, j, deg, opts = {}) { sc = needSc(sc);
    return op(sc, 'Roll ' + nm(sc, j) + ' ' + (+deg).toFixed(1) + '°', 'roll', [nm(sc, j)], false, s => { const r = rollJointApply(s, j, deg); return { ...r, struct: false }; }, opts.record !== false); }

  /* ================= 2 · ĐỐI XỨNG + KHỚP MESH ================= */
  function mirrorChainApply(sc, rootJ) {
    assertJoint(sc, rootJ);
    const side = SK.sideOf(sc.nodes[rootJ].name); if (!side) throw new Error('Chuỗi giữa (không trái/phải) không có bản gương');
    const ax = symAxis(sc); const W = SK.worldRest(sc); const S3 = reflMat3(ax.lat);
    const chain = []; const walk = x => { if (sc.joints.includes(x)) chain.push(x); sc.nodes[x].children.forEach(walk); }; walk(rootJ);
    const existing = new Set(sc.nodes.filter(n => !n._deleted).map(n => n.name));
    const pairs = chain.map(j => [j, RIG.swapName(sc.nodes[j].name)]);
    for (const [, nme] of pairs) if (existing.has(nme)) throw new Error('Bên kia đã có xương "' + nme + '" — xoá trước khi nhân bản');
    const newOf = new Map(), newWorld = new Map();
    const worldOf = idx => newWorld.get(idx) || W[idx];
    const created = [];
    for (const j of chain) { const n = sc.nodes[j]; const nm2 = RIG.swapName(n.name);
      let parNew;
      if (j === rootJ) { const parOld = sc.nodes[j].parent;
        if (parOld == null) parNew = null;
        else { const mp = RIG.swapName(sc.nodes[parOld].name); const found = sc.nodes.findIndex(x => !x._deleted && x.name === mp);
          parNew = found >= 0 ? found : parOld; } }
      else parNew = newOf.get(sc.nodes[j].parent);
      if (parNew == null && j !== rootJ) throw new Error('Không tìm thấy xương cha gương cho ' + n.name);
      const pW = reflPt(ax, M.m4pos(W[j]));
      const Rm = M.m3mul(M.m3mul(S3, M.m4rot3(W[j])), S3);
      const Rp = parNew != null ? M.m4rot3(worldOf(parNew)) : M.m3I();
      const q = M.m32q(M.m3mul(M.m3T(Rp), Rm));
      const idx = sc.nodes.length;
      sc.nodes.push({ name: nm2, canon: n.canon, parent: parNew, children: [], t: M.m4pt(M.m4inv(parNew != null ? worldOf(parNew) : M.m4I()), pW), r: q, s: n.s.slice() });
      if (parNew != null) sc.nodes[parNew].children.push(idx);
      sc.joints.push(idx); newOf.set(j, idx); created.push(idx);
      newWorld.set(idx, M.m4mul(worldOf(parNew), SK.localMat(sc.nodes[idx]))); }
    const kpairs = pairs.map(([j], i) => [sc.joints.indexOf(j), sc.joints.indexOf(created[i])]);
    recomputeIBM(sc);   // BẮT BUỘC trước mirrorWeightsForPairs: skinPositions dùng sc.ibm[k] theo joints mới
    mirrorWeightsForPairs(sc, kpairs);
    return { created: created.length, names: created.map(i => sc.nodes[i].name) }; }
  function mirrorChain(sc, rootJ, opts = {}) { sc = needSc(sc); let out = null;
    op(sc, 'Nhân bản gương ' + nm(sc, rootJ), 'mirror', [nm(sc, rootJ)], true, s => { out = mirrorChainApply(s, rootJ); return { ...out, struct: true }; }, opts.record !== false);
    return out; }
  function symmetryCheck(sc, thr = 0.005) { sc = needSc(sc);
    const mm = RIG.mirrorMap(sc); const ax = symAxis(sc); const W = SK.worldRest(sc);
    const pairs = []; const seen = new Set();
    sc.joints.forEach((j, k) => { const k2 = mm[k]; if (k2 === k || seen.has(k) || seen.has(k2)) return; seen.add(k); seen.add(k2);
      const j2 = sc.joints[k2]; const err = M.dist(reflPt(ax, M.m4pos(W[j])), M.m4pos(W[j2]));
      pairs.push({ a: nm(sc, j), b: nm(sc, j2), err, over: err > thr }); });
    const central = sc.joints.filter(j => !SK.sideOf(nm(sc, j))).map(j => ({ name: nm(sc, j), err: Math.abs(M.dot(M.sub(M.m4pos(W[j]), ax.hp), ax.lat)) })).filter(x => x.err > thr);
    const maxErr = pairs.reduce((m, p) => Math.max(m, p.err), 0);
    return { pairs, central, maxErr, over: pairs.filter(p => p.over).length + central.length, thr }; }
  /* -------- khớp mesh: điểm gần nhất trên bề mặt -------- */
  function closestPointTriangle(p, a, b, c) { // Ericson, Real-Time Collision Detection §5.1.5
    const ab = M.sub(b, a), ac = M.sub(c, a), ap = M.sub(p, a);
    const d1 = M.dot(ab, ap), d2 = M.dot(ac, ap);
    if (d1 <= 0 && d2 <= 0) return a.slice();
    const bp = M.sub(p, b); const d3 = M.dot(ab, bp), d4 = M.dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) return b.slice();
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return M.add(a, M.scl(ab, v)); }
    const cp = M.sub(p, c); const d5 = M.dot(ab, cp), d6 = M.dot(ac, cp);
    if (d6 >= 0 && d5 <= d6) return c.slice();
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return M.add(a, M.scl(ac, w)); }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return M.add(b, M.scl(M.sub(c, b), w)); }
    const denom = 1 / (va + vb + vc), v = vb * denom, w = vc * denom;
    return M.add(a, M.add(M.scl(ab, v), M.scl(ac, w))); }
  function nearestOnMesh(sc, P) { let best = null, bd = Infinity;
    sc.meshes.forEach((m, mi) => { const RP = RIG.restPN(sc, m).P;
      for (let t = 0; t < m.idx.length; t += 3) { const ia = m.idx[t] * 3, ib = m.idx[t + 1] * 3, ic = m.idx[t + 2] * 3;
        const A = [RP[ia], RP[ia + 1], RP[ia + 2]], B = [RP[ib], RP[ib + 1], RP[ib + 2]], C = [RP[ic], RP[ic + 1], RP[ic + 2]];
        const q = closestPointTriangle(P, A, B, C); const d = M.dist(P, q);
        if (d < bd) { bd = d; best = { point: q, dist: d, mesh: mi, tri: t / 3 }; } } });
    return best; }
  function nearestVertex(sc, P) { let best = null, bd = Infinity;
    sc.meshes.forEach((m, mi) => { const RP = RIG.restPN(sc, m).P; const nv = RP.length / 3;
      for (let v = 0; v < nv; v++) { const d = (RP[v * 3] - P[0]) ** 2 + (RP[v * 3 + 1] - P[1]) ** 2 + (RP[v * 3 + 2] - P[2]) ** 2;
        if (d < bd) { bd = d; best = { point: [RP[v * 3], RP[v * 3 + 1], RP[v * 3 + 2]], dist: Math.sqrt(d), mesh: mi, v }; } } });
    return best; }
  function snapPoint(sc, P, maxDist) { const hit = nearestOnMesh(sc, P); if (!hit) return null; if (maxDist != null && hit.dist > maxDist) return null; return hit.point; }
  function snapToMesh(sc, j, opts = {}) { sc = needSc(sc); assertJoint(sc, j); const W = SK.worldRest(sc); const p = M.m4pos(W[j]);
    const hit = nearestOnMesh(sc, p); if (!hit) throw new Error('Mesh không có tam giác để snap');
    if (opts.apply) moveJoint(sc, j, hit.point, { record: opts.record });
    return hit; }
  /* tâm tiết diện chi: trung bình đỉnh mesh trong lát cắt ngang qua khớp.
     Lát cắt đủ rộng (sàn 0.1*H ngang, 0.04*H dọc) để bao hết chi dù xương ngắn;
     trả thêm bán kính tiết diện (RMS) để xét lệch tâm theo tỉ lệ, không theo mm tuyệt đối. */
  function centerJoint(sc, j, opts = {}) { sc = needSc(sc); assertJoint(sc, j);
    const W = SK.worldRest(sc); const p = M.m4pos(W[j]); const d = boneAxis(sc, j);
    const par = sc.nodes[j].parent; const len = par != null ? M.dist(p, M.m4pos(W[par])) : 0.1 * (SK.height(sc).h || 1);
    const H = SK.height(sc).h || 1;
    const alongMax = Math.max(0.35 * len, 0.04 * H), latMax = Math.max(0.6 * len, 0.1 * H);
    let sx = 0, sy = 0, sz = 0, n = 0; const pts = [];
    for (const m of sc.meshes) { const RP = RIG.restPN(sc, m).P; const nv = RP.length / 3;
      for (let v = 0; v < nv; v++) { const q = [RP[v * 3], RP[v * 3 + 1], RP[v * 3 + 2]]; const rel = M.sub(q, p); const along = M.dot(rel, d);
        if (Math.abs(along) > alongMax) continue;
        if (M.len(M.sub(rel, M.scl(d, along))) > latMax) continue;
        sx += q[0]; sy += q[1]; sz += q[2]; n++; pts.push(q); } }
    if (n < 8) return { ok: false, n, reason: 'Quá ít đỉnh quanh khớp (' + n + ')' };
    const c = [sx / n, sy / n, sz / n]; const off = M.sub(c, p); const alongOff = M.dot(off, d);
    const target = M.sub(c, M.scl(d, alongOff));   // giữ cao độ dọc trục xương, chỉ dời ngang vào tâm
    const dist = M.dist(p, target);
    let r2 = 0; for (const q of pts) { const rel = M.sub(q, c); const la = M.dot(rel, d); r2 += M.len(M.sub(rel, M.scl(d, la))) ** 2; }
    const radius = Math.sqrt(r2 / n);
    if (opts.apply) moveJoint(sc, j, target, { record: opts.record });
    return { ok: true, target, offset: dist, n, radius }; }
  /* Khớp lệch khỏi da ⟺ lệch khỏi tâm tiết diện chi quá nửa bán kính tiết diện
     (và quá ngưỡng mm tuyệt đối). Không dùng kiểm tra trong/ngoài bằng tia hay
     pháp tuyến: mesh ma-nơ-canh là hợp nhiều khối kín chồng nhau nên quy tắc
     chẵn–lẻ sai ở vùng giao nhau, còn pháp tuyến không nhất quán giữa các khối. */
  let offSkinSet = new Set();
  function offSkinReport(sc, thr = 0.01) { sc = needSc(sc);
    const W = SK.worldRest(sc); const out = [];
    for (const j of sc.joints) { const p = M.m4pos(W[j]);
      const hit = nearestOnMesh(sc, p); const cj = centerJoint(sc, j, {});
      const nearest = hit ? hit.dist : Infinity, lateral = cj.ok ? cj.offset : null;
      const radius = cj.ok ? cj.radius : null;
      const limit = radius != null ? Math.max(thr, 0.5 * radius) : thr;
      if (lateral != null && lateral > limit) out.push({ j, name: nm(sc, j), outside: false, nearest, lateral, radius, limit }); }
    offSkinSet = new Set(out.map(x => x.j));
    return { flagged: out, count: out.length, thr }; }
  /* chép weight gương chỉ cho các cặp xương mới tạo (không đụng weight cũ) */
  function setVertWeight(sc, m, v, k, w) {
    const cur = new Map(); for (let c = 0; c < 4; c++) { const ww = m.wgt[v * 4 + c]; if (ww > 0) cur.set(m.jnt[v * 4 + c], (cur.get(m.jnt[v * 4 + c]) || 0) + ww); }
    w = M.clamp(w, 0, 1); cur.set(k, w);
    const others = [...cur].filter(([j]) => j !== k), so = others.reduce((a, x) => a + x[1], 0);
    let list = others.map(([j, ww]) => [j, so > 0 ? ww * (1 - w) / so : 0]);
    if (!others.length && w < 1) { const jset = new Set(sc.joints); let p = sc.nodes[sc.joints[k]].parent; while (p != null && !jset.has(p)) p = sc.nodes[p].parent;
      if (p != null) list = [[sc.joints.indexOf(p), 1 - w]]; else w = 1; }
    list.push([k, w]); list = list.filter(x => x[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = list.reduce((a, x) => a + x[1], 0) || 1;
    for (let c = 0; c < 4; c++) { m.jnt[v * 4 + c] = c < list.length ? list[c][0] : 0; m.wgt[v * 4 + c] = c < list.length ? list[c][1] / sum : 0; } }
  function mirrorWeightsForPairs(sc, kpairs) {
    const ax = symAxis(sc); const H = SK.height(sc).h || 1;
    for (const m of sc.meshes) { const nv = m.pos.length / 3, P = m.pos, cell = 0.02 * H, grid = new Map();
      const key = (x, y, z) => x + ',' + y + ',' + z;
      for (let v = 0; v < nv; v++) { const g = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]].map(x => Math.floor(x / cell)); const kk = key(...g); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(v); }
      const nearest = p => { const g = p.map(x => Math.floor(x / cell)); let best = -1, bd = 1e9;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const L = grid.get(key(g[0] + dx, g[1] + dy, g[2] + dz)); if (!L) continue;
          for (const v of L) { const d = (P[v * 3] - p[0]) ** 2 + (P[v * 3 + 1] - p[1]) ** 2 + (P[v * 3 + 2] - p[2]) ** 2; if (d < bd) { bd = d; best = v; } } }
        return bd < (0.03 * H) ** 2 ? best : -1; };
      for (const [kS, kD] of kpairs) { const jD = sc.joints[kD]; if (jD == null) continue;
        const W = SK.worldRest(sc); const sD = Math.sign(M.dot(M.sub(M.m4pos(W[jD]), ax.hp), ax.lat)) || 1;
        const wAt = (v, k) => { let s = 0; for (let c = 0; c < 4; c++) if (m.jnt[v * 4 + c] === k) s += m.wgt[v * 4 + c]; return s; };
        for (let v = 0; v < nv; v++) { const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; const s = M.dot(M.sub(p, ax.hp), ax.lat);
          if (Math.abs(s) <= 0.002 * H || Math.sign(s) !== sD) continue;
          const u = nearest(reflPt(ax, p)); if (u < 0) continue;
          const wS = wAt(u, kS); if (wS > 0.001) setVertWeight(sc, m, v, kD, wS); } } } }

  /* ================= 3 · CỌ WEIGHT NÂNG CAO ================= */
  function collectVerts(sc, x, y, r) { const it = TI(); if (!it || !it.W) return [];
    const pr = VIEW.projector(); const out = [];
    sc.meshes.forEach((m, mi) => { const P = SK.skinPositions(sc, m, it.W); const nv = P.length / 3;
      for (let v = 0; v < nv; v++) { const p = [P[v * 3] + it.offset[0], P[v * 3 + 1] + it.offset[1], P[v * 3 + 2] + it.offset[2]]; const q = pr(p); if (q[2] <= 0) continue;
        const d = Math.hypot(q[0] - x, q[1] - y); if (d > r) continue; out.push([mi, v, M.smooth01(1 - d / r), q[0], q[1]]); } });
    return out; }
  function vertsNearPoint(sc, P, radius) { const out = [];
    sc.meshes.forEach((m, mi) => { const RP = RIG.restPN(sc, m).P; const nv = RP.length / 3;
      for (let v = 0; v < nv; v++) { const d = M.dist(P, [RP[v * 3], RP[v * 3 + 1], RP[v * 3 + 2]]); if (d <= radius) out.push([mi, v, M.smooth01(1 - d / radius)]); } });
    return out; }
  /* gradient: items = [{mi, v, f, u}] — u 0→1 dọc hướng kéo, weight đích = u */
  function applyGradient(sc, k, items) { let n = 0;
    for (const it of items) { RIG.paint(sc, k, [[it.mi, it.v, it.f]], 'set', 1, M.clamp(it.u, 0, 1)); n++; } return { verts: n }; }
  function brushGradient(sc, k, x0, y0, x1, y1, r) { sc = needSc(sc);
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy); if (len < 2) return { verts: 0, note: 'Kéo dài hơn để thấy gradient' };
    const ux = dx / len, uy = dy / len, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const seen = new Map();
    for (const [mi, v, f, sx, sy] of collectVerts(sc, mx, my, len / 2 + r)) {
      const rel = [(sx - x0) * ux + (sy - y0) * uy, (sx - x0) * (-uy) + (sy - y0) * ux];
      if (Math.abs(rel[1]) > r || rel[0] < -r || rel[0] > len + r) continue;
      const key = mi + ':' + v, u = M.clamp(rel[0] / len, 0, 1);
      const prev = seen.get(key); if (!prev || f > prev.f) seen.set(key, { mi, v, f, u }); }
    return applyGradient(sc, k, [...seen.values()]); }
  function brushBlur(sc, k, x, y, r, strength = 0.5) { sc = needSc(sc);
    const verts = collectVerts(sc, x, y, r); if (!verts.length) return { touched: 0 };
    return { touched: RIG.paint(sc, k, verts, 'smooth', strength) }; }
  function applySharpen(sc, k, verts, strength = 0.5) { sc = needSc(sc); let n = 0;
    const byMesh = new Map(); for (const [mi, v, f] of verts) { if (!byMesh.has(mi)) byMesh.set(mi, []); byMesh.get(mi).push([v, f]); }
    const H = SK.height(sc).h || 1;
    for (const [mi, L] of byMesh) { const m = sc.meshes[mi]; const G = RIG.weld(m.pos, m.idx, Math.max(1e-6, 1e-5 * H));
      const wOf = v => { let s = 0; for (let c = 0; c < 4; c++) if (m.jnt[v * 4 + c] === k) s += m.wgt[v * 4 + c]; return s; };
      for (const [v, f] of L) { const r = G.rid[v]; let s = 0, nn = 0;
        for (let i = G.off[r]; i < G.off[r + 1]; i++) { s += wOf(G.rep[G.adj[i]]); nn++; }
        if (!nn) continue; const avg = s / nn, w = wOf(v);
        setVertWeight(sc, m, v, k, M.clamp(w + (w - avg) * strength * f, 0, 1)); n++; } }
    return { touched: n }; }
  function brushSharpen(sc, k, x, y, r, strength = 0.5) { sc = needSc(sc);
    const verts = collectVerts(sc, x, y, r); if (!verts.length) return { touched: 0 };
    return applySharpen(sc, k, verts, strength); }
  function brushStroke(sc, k, mode, x, y, r, strength, value) { sc = needSc(sc);
    const verts = collectVerts(sc, x, y, r); if (!verts.length) return { touched: 0 };
    if (mode === 'smooth') return { touched: RIG.paint(sc, k, verts, 'smooth', strength) };
    if (mode === 'sharpen') return applySharpen(sc, k, verts, strength);
    return { touched: RIG.paint(sc, k, verts, mode === 'set' ? 'set' : mode, strength, value == null ? 1 : value) }; }
  /* flood fill theo vùng: từ đỉnh hạt giống, lan qua kề cạnh; chỉ nhận đỉnh cùng bộ phận (PARTS) hoặc gần đoạn xương */
  function floodFill(sc, k, seedV, opts = {}) { sc = needSc(sc);
    const value = opts.value == null ? 1 : opts.value;
    let region = opts.region || null, partName = null;
    const P = A.PARTS || (typeof PARTS !== 'undefined' ? PARTS : null);
    if (P && P.apply && sc._parts == null) { try { P.apply(sc); } catch (e) {} }
    const partOfVert = (m, v) => { let bk = -1, bw = 0; for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] > bw) { bw = m.wgt[v * 4 + c]; bk = m.jnt[v * 4 + c]; }
      if (bk < 0 || !sc._parts) return null; return sc._parts.get(sc.joints[bk]); };
    let filled = 0;
    for (const [mi, seed] of seedV) { const m = sc.meshes[mi]; const H = SK.height(sc).h || 1;
      const G = RIG.weld(m.pos, m.idx, Math.max(1e-6, 1e-5 * H));
      const wantPart = region || partOfVert(m, seed); partName = wantPart;
      const W = SK.worldRest(sc); const seg = RIG.segments(sc).find(s => s.k === k);
      const seen = new Set([seed]); const stack = [seed];
      const nearSeg = v => { if (!seg || !seg.deform) return true; const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
        const ab = M.sub(seg.b, seg.a), t = M.clamp(M.dot(M.sub(p, seg.a), ab) / (M.dot(ab, ab) || 1), 0, 1);
        return M.dist(p, M.add(seg.a, M.scl(ab, t))) < 0.12 * H; };
      while (stack.length && filled < 40000) { const v = stack.pop();
        const okPart = wantPart ? partOfVert(m, v) === wantPart : nearSeg(v);
        if (!okPart) continue;
        setVertWeight(sc, m, v, k, value); filled++;
        const r = G.rid[v]; for (let i = G.off[r]; i < G.off[r + 1]; i++) { const u = G.rep[G.adj[i]]; if (!seen.has(u)) { seen.add(u); stack.push(u); } } } }
    return { filled, part: partName }; }
  function floodFillAt(sc, k, x, y, r, opts = {}) { sc = needSc(sc);
    const verts = collectVerts(sc, x, y, r); if (!verts.length) return { filled: 0, reason: 'Không chạm đỉnh nào' };
    let best = verts[0]; for (const v of verts) if (v[2] > best[2]) best = v;
    return floodFill(sc, k, [[best[0], best[1]]], opts); }
  /* tooltip weight: đỉnh skinned gần nhất dưới con trỏ → top 3 xương ảnh hưởng */
  function weightAt(sc, x, y, r = 28) { sc = needSc(sc);
    const verts = collectVerts(sc, x, y, r); if (!verts.length) return null;
    let best = verts[0]; for (const v of verts) if (v[2] > best[2]) best = v;
    const [mi, v] = best; const m = sc.meshes[mi];
    const top = []; for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > 0.001) top.push({ k: m.jnt[v * 4 + c], name: nm(sc, sc.joints[m.jnt[v * 4 + c]]), w }); }
    top.sort((a, b) => b.w - a.w);
    return { mesh: mi, v, top: top.slice(0, 3) }; }

  /* ================= 4 · THỬ UỐN ================= */
  let bendState = null;   // {which, angle}
  function bendPose(sc, which, angle = 90) { sc = needSc(sc);
    const pose = POSE.fromRest(sc); const R = SK.roles(sc); const F = POSE.frontOf(sc);
    const bend = (role, axis, ang) => { if (R[role] != null) POSE.rotateWorld(pose, R[role], axis, ang * M.D2R); };
    const el = (s, a) => bend('lowerarm_' + s, [0, 1, 0], (s === 'L' ? -1 : 1) * a);
    const kn = (s, a) => bend('lowerleg_' + s, M.cross([0, 1, 0], F), a);
    if (which === 'all' || which === 'elbow') { el('L', angle); el('R', angle); }
    if (which === 'all' || which === 'knee') { kn('L', angle); kn('R', angle); }
    if (which === 'elbowL') el('L', angle); if (which === 'elbowR') el('R', angle);
    if (which === 'kneeL') kn('L', angle); if (which === 'kneeR') kn('R', angle);
    return pose; }
  function bendTestOn(which, angle = 90) { bendState = { which, angle }; return bendState; }
  function bendTestOff() { bendState = null; }
  const bendOn = () => bendState;
  function bendMeasure(sc, angle = 90) { sc = needSc(sc); const r = RIG.deformTest(sc, angle); return { meanStretch: r.meanStretch, maxStretch: r.maxStretch, collapsed: r.collapsed, tris: r.tris }; }

  /* ================= 5 · MẪU RIG ================= */
  let presetGhost = null;   // {kind, params, map: Map<nodeIdx, worldPos>, info}
  /* ghost từ mẫu đã lưu kéo-thả lên viewport (không qua fitTemplate) */
  function setDropGhost(map, kind) { presetGhost = { kind: kind || 'preset', params: null, map, info: null }; return presetGhost; }
  const PRESET_KEY = 'bvh_rigview_presets_v1';
  function loadStoredPresets() { try { return JSON.parse(localStorage.getItem(PRESET_KEY) || '{}'); } catch (e) { return {}; } }
  function saveStoredPresets(o) { try { localStorage.setItem(PRESET_KEY, JSON.stringify(o)); } catch (e) { log('Rig viewport: không lưu được mẫu rig: ' + e.message); } }
  function presetKinds() { return Object.entries(RIG.PROPS).map(([k, v]) => ({ key: k, label: v.label })); }
  function presetPreview(sc, kind) { sc = needSc(sc);
    const fit = RIG.fitTemplate(sc, kind); const L = RIG.layout(fit.params);
    const byCanon = new Map(L.joints.map(([n, par, pos]) => [n, pos]));
    const R = SK.roles(sc);
    const canonRoleKey = cn => { const r = SK.roleOf(cn); if (!r) return null; const s = SK.sideOf(cn); return r + (s ? '_' + s : ''); };
    const map = new Map();
    for (const [cn, par, pos] of L.joints) {
      let j = null;
      for (const jj of sc.joints) if (sc.nodes[jj].canon === cn) { j = jj; break; }   // rig dựng bởi RIG.build: khớp theo canon
      if (j == null) { const key = canonRoleKey(cn); if (key && R[key] != null && !map.has(R[key])) j = R[key]; }   // rig import (không có canon): khớp theo vai trò
      if (j != null && !map.has(j)) map.set(j, pos); }
    presetGhost = { kind, params: fit.params, map, info: fit.info };
    return { kind, matched: map.size, total: sc.joints.length, info: fit.info }; }
  const presetGhostOn = () => presetGhost;
  function presetCancel() { presetGhost = null; }
  function presetCommit(sc, opts = {}) { sc = needSc(sc); const pv = presetGhost; if (!pv) throw new Error('Chưa có mẫu đang xem trước');
    let out = null;
    op(sc, 'Dựng mẫu rig ' + pv.kind + ' lên mesh', 'preset', [], false, s => {
      const order = SK.order(s);
      for (const j of order) if (pv.map.has(j)) setRestWorld(s, j, pv.map.get(j), true);
      out = { applied: pv.map.size, kind: pv.kind }; presetGhost = null; return { ...out, struct: false };
    }, opts.record !== false);
    return out; }
  function savePreset(sc, name) { sc = needSc(sc); name = (name || '').trim(); if (!name) throw new Error('Đặt tên cho mẫu rig');
    const data = { name, at: Date.now(), kind: 'custom', nodes: sc.joints.map(j => ({ name: nm(sc, j), canon: sc.nodes[j].canon, parent: sc.nodes[j].parent != null ? nm(sc, sc.nodes[j].parent) : null, t: sc.nodes[j].t.slice(), r: sc.nodes[j].r.slice() })) };
    const all = loadStoredPresets(); all[name] = data; saveStoredPresets(all);
    return { name, bones: data.nodes.length }; }
  function listPresets() { return Object.values(loadStoredPresets()).map(d => ({ name: d.name, at: d.at, bones: d.nodes.length })).sort((a, b) => b.at - a.at); }
  function loadPreset(sc, name, opts = {}) { sc = needSc(sc);
    const data = loadStoredPresets()[name]; if (!data) throw new Error('Không tìm thấy mẫu "' + name + '"');
    let out = null;
    op(sc, 'Tải mẫu rig ' + name, 'preset', [], false, s => {
      const byName = new Map(s.joints.map(j => [nm(s, j), j]));
      const want = data.nodes.filter(n => byName.has(n.name));
      want.sort((a, b) => depthOf(s, byName.get(a.name)) - depthOf(s, byName.get(b.name)));
      for (const n of want) { const j = byName.get(n.name); setRestWorld(s, j, M.m4pos(M.m4mul(SK.worldRest(s)[s.nodes[j].parent] || M.m4I(), M.m4trs(n.t, n.r))), true); s.nodes[j].r = n.r.slice(); }
      out = { applied: want.length, total: data.nodes.length, missing: data.nodes.filter(n => !byName.has(n.name)).map(n => n.name) }; return { ...out, struct: false };
    }, opts.record !== false);
    return out; }
  function exportPreset(name) { const data = loadStoredPresets()[name]; if (!data) throw new Error('Không tìm thấy mẫu "' + name + '"');
    A.dl(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), 'rig_' + name.replace(/[^\w\-]+/g, '_') + '.json'); return { name }; }
  function importPreset(text) { const data = JSON.parse(text); if (!data || !data.name || !Array.isArray(data.nodes)) throw new Error('File mẫu rig không đúng định dạng');
    const all = loadStoredPresets(); all[data.name] = data; saveStoredPresets(all); return { name: data.name, bones: data.nodes.length }; }

  /* ================= TOOL VIEWPORT ================= */
  const tool = { sub: 'move', brush: 'add', brushR: 40, brushStr: 0.5, d: null, first: null };
  let active = false;
  const hintText = () => ({ move: 'Kéo khớp để dời (hiện dài + góc) · chạm khớp để chọn', add: 'Kéo ra khỏi khớp để tạo xương mới · chạm để chọn', roll: 'Kéo vòng quanh khớp để xoay roll xương', parent: 'Kéo xương thả lên xương khác để đổi cha', delSub: 'Chạm xương để xoá cả cây con (hỏi trước)', delLink: 'Chạm xương để xoá, con nối lại cho cha (hỏi trước)', split: 'Chạm lên đoạn xương để tách thành 2 tại điểm đó', merge: 'Chạm 2 xương nối tiếp (cha → con) để gộp', snap: 'Chạm khớp để hút vào mặt mesh gần nhất', brush: 'Tô lên mesh để vẽ weight · di chuột xem weight đỉnh', rename: 'Chạm khớp để đổi tên tại chỗ' }[tool.sub] || '');
  function pickJoint(x, y, r) { const it = TI(); if (!it) return null; const sc = TS(); const W = SK.worldRest(sc); const pr = VIEW.projector(); let best = null, bd = r * r;
    for (const j of sc.joints) { const q = pr(M.m4pos(W[j])); if (q[2] <= 0) continue; const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < bd) { bd = d; best = j; } } return best; }
  const segD2 = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = M.clamp(((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); return (px - a[0] - t * dx) ** 2 + (py - a[1] - t * dy) ** 2; };
  function pickSegment(x, y, r) { const sc = TS(); if (!sc) return null; const W = SK.worldRest(sc); const pr = VIEW.projector(); let best = null, bd = r * r;
    for (const j of sc.joints) { const par = sc.nodes[j].parent; if (par == null || !sc.joints.includes(par)) continue;
      const a = pr(M.m4pos(W[par])), b = pr(M.m4pos(W[j])); if (a[2] <= 0 || b[2] <= 0) continue;
      const d = segD2(x, y, a, b); if (d < bd) { bd = d; const dx = b[0] - a[0], dy = b[1] - a[1]; const t = M.clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        best = { j, par, t, P: M.lerp3(M.m4pos(W[par]), M.m4pos(W[j]), t) }; } }
    return best; }
  const opt = id => { const el = $(id); return el ? el.checked : undefined; };
  const showMeasure = (text, x, y) => { const el = $('rvMeasure'); if (!el) return; el.style.display = 'block'; el.textContent = text; if (x != null) { el.style.left = (x + 14) + 'px'; el.style.top = (y - 10) + 'px'; } };
  const hideMeasure = () => { const el = $('rvMeasure'); if (el) el.style.display = 'none'; };
  const showTip = (html, x, y) => { const el = $('rvTip'); if (!el) return; el.style.display = 'block'; el.innerHTML = html; el.style.left = (x + 14) + 'px'; el.style.top = (y + 12) + 'px'; };
  const hideTip = () => { const el = $('rvTip'); if (el) el.style.display = 'none'; };
  let lastTip = 0;
  function doSelect(j) { try { A.select && A.select(j); } catch (e) {} VIEW.opts.selJoint = j; }
  tool.down = function (x, y, e) {
    const sc = TS(); if (!sc || !active) return false; const r = hitR(e); const sub = tool.sub;
    if (sub === 'brush') { const it = TI(); if (!it || !it.W || A.U.sel == null) { if (A.U.sel == null) status('Chọn xương trước khi vẽ weight'); return false; }
      const k = jIdx(sc, A.U.sel);
      if (tool.brush === 'flood') { histBegin(sc, true); const res = floodFillAt(sc, k, x, y, tool.brushR, {});
        recomputeIBM(sc); histPush(sc, 'Tô đầy vùng cho ' + nm(sc, A.U.sel) + ' (' + res.filled + ' đỉnh)', 'brush', [nm(sc, A.U.sel)], true); refreshView(sc, true); status('Tô đầy: ' + res.filled + ' đỉnh' + (res.part ? ' · vùng ' + res.part : '')); return true; }
      if (!collectVerts(sc, x, y, tool.brushR).length) return false;
      histBegin(sc, true); this.d = { kind: 'brush', k, pts: [[x, y]], stroke: tool.brush === 'gradient' };
      if (tool.brush !== 'gradient') brushStroke(sc, k, tool.brush, x, y, tool.brushR, tool.brushStr, 1);
      return true; }
    if (sub === 'split') { const seg = pickSegment(x, y, r + 6); if (!seg) return false; this.d = { kind: 'split', seg, x0: x, y0: y }; return true; }
    if (sub === 'merge') { const j = pickJoint(x, y, r); if (j == null) return false;
      if (tool.first == null) { tool.first = j; doSelect(j); status('Đã chọn ' + nm(sc, j) + ' — chạm xương thứ hai (nối tiếp) để gộp'); }
      else { const a = tool.first; tool.first = null;
        try { let res; if (nearestJointAncestor(sc, j) === a) res = mergeBones(sc, a, j); else if (nearestJointAncestor(sc, a) === j) res = mergeBones(sc, j, a);
          else throw new Error('Chỉ gộp được 2 xương nối tiếp (cha–con)');
          status('Đã gộp ' + res.merged + ' vào ' + res.into); doSelect(a); }
        catch (err) { status('Không gộp được: ' + err.message); log('Rig viewport gộp lỗi:', err.message); } }
      return true; }
    if (sub === 'snap') { const j = pickJoint(x, y, r); if (j == null) return false;
      try { const hit = snapToMesh(sc, j, { apply: true }); status('Snap ' + nm(sc, j) + ' vào mesh: ' + (hit.dist * 1000).toFixed(1) + ' mm'); }
      catch (err) { status('Snap lỗi: ' + err.message); } return true; }
    if (sub === 'rename') { const j = pickJoint(x, y, r); if (j == null) return false; openRename(j); return true; }
    if (sub === 'delSub' || sub === 'delLink') { const j = pickJoint(x, y, r); if (j == null) return false; this.d = { kind: 'del', j, mode: sub === 'delSub' ? 'subtree' : 'relink', x0: x, y0: y }; doSelect(j); return true; }
    const j = pickJoint(x, y, r); if (j == null) return false; doSelect(j);
    const W = SK.worldRest(sc); const p0 = M.m4pos(W[j]);
    if (sub === 'move') { histBegin(sc, false); this.d = { kind: 'move', j, start: p0, plane0: VIEW.onPlane(x, y, p0), moved: false, x0: x, y0: y }; return true; }
    if (sub === 'add') { this.d = { kind: 'add', j, start: p0, plane0: VIEW.onPlane(x, y, p0), armed: false, cur: null, x0: x, y0: y }; return true; }
    if (sub === 'roll') { histBegin(sc, false); const q = VIEW.project(p0); const a0 = Math.atan2(y - q.y, x - q.x);
      this.d = { kind: 'roll', j, cx: q.x, cy: q.y, prev: a0, acc: 0 }; return true; }
    if (sub === 'parent') { histBegin(sc, false); this.d = { kind: 'parent', j, start: p0, plane0: VIEW.onPlane(x, y, p0), target: null, x0: x, y0: y }; return true; }
    return false; };
  tool.move = function (x, y, e) { const d = this.d; if (!d) return; const sc = TS(); if (!sc) return;
    if (d.kind === 'move') { let P = M.add(d.start, M.sub(VIEW.onPlane(x, y, d.start), d.plane0));
      if (e && e.shiftKey) P = [d.start[0], P[1], d.start[2]];
      if (opt('rvSnapDrag')) { const H = SK.height(sc).h || 1; const sp = snapPoint(sc, P, 0.03 * H); if (sp) P = sp; }
      const m = moveJointApply(sc, d.j, P, { keepKids: !!opt('rvKeepKids'), mirror: opt('rvMirror') !== false });
      d.moved = true; const q = VIEW.project(m.pos); showMeasure(fmtMeasure(sc, d.j, m), q.x, q.y); return; }
    if (d.kind === 'add') { const P = M.add(d.start, M.sub(VIEW.onPlane(x, y, d.start), d.plane0));
      if (Math.hypot(x - d.x0, y - d.y0) > 12) { d.armed = true; d.cur = P; const q = VIEW.project(P); showMeasure('Xương mới từ ' + nm(sc, d.j) + ' → dài ' + (M.dist(d.start, P) * 100).toFixed(1) + ' cm', q.x, q.y); } return; }
    if (d.kind === 'roll') { let a = Math.atan2(y - d.cy, x - d.cx); let da = a - d.prev; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; d.prev = a; d.acc += da;
      rollJointApply(sc, d.j, da * M.R2D); const q = VIEW.project(M.m4pos(SK.worldRest(sc)[d.j])); showMeasure(nm(sc, d.j) + ' · roll ' + (d.acc * M.R2D).toFixed(1) + '°', q.x, q.y); return; }
    if (d.kind === 'parent') { const t = pickJoint(x, y, hitR(e) + 8); d.target = (t != null && t !== d.j) ? t : null; return; }
    if (d.kind === 'brush') { d.pts.push([x, y]);
      if (tool.brush === 'gradient') return;   // gradient chốt lúc thả chuột
      brushStroke(sc, d.k, tool.brush, x, y, tool.brushR, tool.brushStr, 1); return; } };
  tool.up = function (x, y, e, cancelled) { const d = this.d; this.d = null; const sc = TS(); if (!d || !sc) { hideMeasure(); return; }
    const small = Math.hypot(x - (d.x0 || x), y - (d.y0 || y)) < 10;
    if (cancelled) { if (d.kind === 'move' || d.kind === 'roll' || d.kind === 'parent') histRestore(hist.idx, sc); hideMeasure(); return; }
    try {
      if (d.kind === 'move') { if (d.moved) { histPush(sc, 'Dời ' + nm(sc, d.j), 'move', [nm(sc, d.j)], false); logOp('move', 'Dời ' + nm(sc, d.j), [nm(sc, d.j)]); } }
      else if (d.kind === 'add') { if (d.armed && d.cur) { const idx = addBone(sc, d.j, d.cur); doSelect(idx); status('Đã tạo xương mới dưới ' + nm(sc, d.j)); } }
      else if (d.kind === 'roll') { if (Math.abs(d.acc) > 1e-4) { histPush(sc, 'Roll ' + nm(sc, d.j) + ' ' + (d.acc * M.R2D).toFixed(1) + '°', 'roll', [nm(sc, d.j)], false); logOp('roll', 'Roll ' + nm(sc, d.j), [nm(sc, d.j)]); } }
      else if (d.kind === 'parent') { if (d.target != null) { const res = setParent(sc, d.j, d.target); if (res.changed) { status('Đổi cha ' + nm(sc, d.j) + ' → ' + nm(sc, d.target)); afterStruct(sc); } } }
      else if (d.kind === 'del') { if (small) { const name = nm(sc, d.j);
          if (confirm('Xoá xương "' + name + '"' + (d.mode === 'subtree' ? ' và TOÀN BỘ cây con của nó' : ', các xương con nối lại cho cha') + '?\n(Có thể hoàn tác bằng Ctrl+Z)')) {
            const res = deleteBone(sc, d.j, d.mode); status('Đã xoá ' + name + (res.removed.length > 1 ? ' (' + res.removed.length + ' xương)' : '')); } } }
      else if (d.kind === 'split') { if (small) { const res = splitBone(sc, d.seg.j, d.seg.P, d.seg.t); status('Đã tách ' + nm(sc, d.seg.j) + ' tại ' + (d.seg.t * 100).toFixed(0) + '% → ' + res.name); doSelect(res.mid); } }
      else if (d.kind === 'brush') { if (tool.brush === 'gradient' && d.pts.length > 1) { const [x0, y0] = d.pts[0], [x1, y1] = d.pts[d.pts.length - 1];
          const res = brushGradient(sc, d.k, x0, y0, x1, y1, tool.brushR); status('Cọ gradient: ' + res.verts + ' đỉnh (0→1 dọc hướng kéo)'); }
        histPush(sc, 'Cọ weight ' + tool.brush + ' — ' + nm(sc, A.U.sel), 'brush', [nm(sc, A.U.sel)], true); logOp('brush', 'Cọ ' + tool.brush, [nm(sc, A.U.sel)]); refreshView(sc, true); }
    } catch (err) { if (d.kind === 'move' || d.kind === 'roll' || d.kind === 'parent' || d.kind === 'brush') histRestore(hist.idx, sc); status('Lỗi: ' + err.message); log('Rig viewport lỗi:', err.message); }
    hideMeasure(); };
  tool.hover = function (x, y) { if (!active || tool.sub !== 'brush') { hideTip(); return; }
    const now = performance.now(); if (now - lastTip < 90) return; lastTip = now;
    const sc = TS(); if (!sc) return; const w = weightAt(sc, x, y);
    if (!w) { hideTip(); return; }
    showTip('<b>Đỉnh #' + w.v + '</b><br>' + w.top.map(t => A.esc(t.name.replace('mixamorig:', '')) + ': <b>' + (t.w * 100).toFixed(0) + '%</b>').join('<br>'), x, y); };
  /* đổi tên tại chỗ: ô input nổi trên viewport */
  function openRename(j) { const sc = TS(); if (!sc) return; const el = $('rvRename'), inp = $('rvRenameInput'); if (!el || !inp) { const n2 = prompt('Tên mới cho ' + nm(sc, j) + ':', nm(sc, j)); if (n2 != null) { try { renameBone(sc, j, n2); status('Đã đổi tên → ' + n2); } catch (err) { status(err.message); } } return; }
    const q = VIEW.project(M.m4pos(SK.worldRest(sc)[j])); inp.value = nm(sc, j); el.style.display = 'block'; el.style.left = Math.max(8, q.x - 70) + 'px'; el.style.top = Math.max(8, q.y - 16) + 'px';
    inp.focus(); inp.select();
    inp.onkeydown = ev => { if (ev.key === 'Enter') { const v = inp.value; el.style.display = 'none'; try { renameBone(sc, j, v); status('Đã đổi tên → ' + v); refreshBoneList(); } catch (err) { status(err.message); } }
      else if (ev.key === 'Escape') el.style.display = 'none'; ev.stopPropagation(); };
    inp.onblur = () => { el.style.display = 'none'; }; }
  function openRenameAt(x, y) { const j = pickJoint(x, y, 30); if (j != null) openRename(j); }

  /* ================= TỰ KIỂM (không đụng rig đang mở) ================= */
  function selfCheck() {
    const checks = []; const ok = (name, cond, detail) => checks.push({ name, ok: !!cond, detail: detail || '' });
    const savedStates = hist.states, savedIdx = hist.idx;
    try {
      const sc = RIG.build(RIG.defaults('chibi25'), 'mixamo', true);
      const n0 = sc.joints.length; const R = SK.roles(sc);
      const W = SK.worldRest(sc); const p0 = M.m4pos(W[R.hips]);
      const nb = addBone(sc, R.hips, [p0[0] + 0.05, p0[1], p0[2]], 'TestBone', { record: false });
      ok('addBone: +1 xương', sc.joints.length === n0 + 1, n0 + ' → ' + sc.joints.length);
      let cyc = false; try { setParent(sc, R.upperarm_L, R.hand_L, { record: false }); } catch (e) { cyc = /vòng lặp/.test(e.message); }
      ok('setParent chặn vòng lặp cây', cyc);
      const sp = splitBone(sc, R.upperarm_L, null, 0.5, { record: false });
      ok('splitBone: +1 xương tại 50%', sc.joints.length === n0 + 2, 'mid=' + sp.name);
      mergeBones(sc, sp.mid, R.upperarm_L, { record: false });
      ok('mergeBones: −1 xương', sc.joints.length === n0 + 1);
      deleteBone(sc, nb, 'relink', { record: false });
      ok('deleteBone (nối lại): −1 xương', sc.joints.length === n0);
      setParent(sc, R.toe_L, R.lowerleg_L, { record: false }); setParent(sc, R.toe_L, R.foot_L, { record: false });
      ok('setParent đổi cha hợp lệ rồi trả lại', sc.nodes[R.toe_L].parent === R.foot_L);
      renameBone(sc, R.head, 'DauTest', { record: false });
      let dup = false; try { renameBone(sc, R.neck, 'DauTest', { record: false }); } catch (e) { dup = true; }
      ok('renameBone + chặn trùng tên', dup && sc.nodes[R.head].name === 'DauTest');
      const tb = addBone(sc, R.hand_L, M.m4pos(SK.worldRest(sc)[R.hand_L]), 'LeftTestFinger', { record: false });
      const mir = mirrorChain(sc, tb, { record: false });
      ok('mirrorChain tạo bản gương', mir.created === 1 && sc.nodes[sc.joints[sc.joints.length - 1]].name === 'RightTestFinger', 'tạo ' + mir.created + ' xương');
      const sy = symmetryCheck(sc, 0.005);
      ok('symmetryCheck chạy', sy.pairs.length > 0, sy.pairs.length + ' cặp, lệch max ' + (sy.maxErr * 1000).toFixed(2) + ' mm');
      const sn = snapToMesh(sc, R.hand_L, {});
      ok('snapToMesh tìm được điểm', sn && isFinite(sn.dist), 'd=' + (sn.dist * 1000).toFixed(1) + ' mm');
      const cj = centerJoint(sc, R.lowerarm_L, {});
      ok('centerJoint tính được tâm', cj.ok && isFinite(cj.offset), 'lệch ' + (cj.offset * 1000).toFixed(1) + ' mm, ' + cj.n + ' đỉnh');
      const kHand = sc.joints.indexOf(R.hand_L);
      const vn = vertsNearPoint(sc, M.m4pos(SK.worldRest(sc)[R.hand_L]), 0.05);
      const s0 = RIG.weightStats(sc).sumErr;
      if (vn.length) { RIG.paint(sc, kHand, vn.map(v => [v[0], v[1], 1]), 'add', 0.5); applySharpen(sc, kHand, vn.slice(0, 50), 0.5); }
      const s1 = RIG.weightStats(sc).sumErr;
      ok('cọ weight giữ tổng = 1', s1 < 1e-3, 'sumErr ' + s0.toExponential(1) + ' → ' + s1.toExponential(1) + ' (' + vn.length + ' đỉnh gần bàn tay)');
      const fl = floodFill(sc, kHand, vn.length ? [[vn[0][0], vn[0][1]]] : [], {});
      ok('floodFill chạy', fl.filled >= 0, 'tô ' + fl.filled + ' đỉnh');
      const bd = RIG.deformTest(sc, 90);
      ok('bendTest (deformTest 90°) chạy', isFinite(bd.meanStretch), 'giãn TB ' + (bd.meanStretch * 100).toFixed(2) + '%, sụp ' + bd.collapsed + '/' + bd.tris);
      const off = offSkinReport(sc, 0.01);
      const hipsFlagged = off.flagged.some(f => f.name === 'mixamorig:Hips' || f.name === 'Hips');
      ok('offSkinReport: khớp trong thân không bị báo', off.count <= 6 && !hipsFlagged, 'báo ' + off.count + ' khớp: ' + off.flagged.map(f => f.name.replace('mixamorig:', '')).join(', '));
      const pv = presetPreview(sc, 'chibi25');
      ok('presetPreview khớp theo canon', pv.matched >= 20, 'khớp ' + pv.matched + '/' + pv.total + ' xương (đầu mút không có vai trò nên không khớp)');
      presetCancel();
      // hoàn tác / làm lại trên bản sao (ghi đè lịch sử toàn cục tạm thời rồi trả lại)
      hist.states = []; hist.idx = -1;
      const jp = M.m4pos(SK.worldRest(sc)[R.lowerarm_L]);
      moveJoint(sc, R.lowerarm_L, [jp[0] + 0.02, jp[1], jp[2]], { record: true });
      const moved = M.dist(M.m4pos(SK.worldRest(sc)[R.lowerarm_L]), jp);
      undo(sc); const back = M.dist(M.m4pos(SK.worldRest(sc)[R.lowerarm_L]), jp);
      redo(sc); const fwd = M.dist(M.m4pos(SK.worldRest(sc)[R.lowerarm_L]), jp);
      ok('undo/redo dời khớp', moved > 0.015 && back < 1e-9 && fwd > 0.015, 'dời ' + (moved * 1000).toFixed(1) + ' mm → hoàn tác ' + (back * 1000).toFixed(3) + ' mm → làm lại ' + (fwd * 1000).toFixed(1) + ' mm');
      let ibmOk = true; const W2 = SK.worldRest(sc);
      sc.joints.forEach((j, k) => { const Mx = M.m4mul(W2[j], sc.ibm[k]); for (let i = 0; i < 16; i++) { const want = i % 5 === 0 ? 1 : 0; if (Math.abs(Mx[i] - want) > 1e-6) ibmOk = false; } });
      ok('IBM khớp worldRest sau mọi sửa (mesh đứng yên)', ibmOk);
    } catch (e) { checks.push({ name: 'selfCheck ngoại lệ', ok: false, detail: e.message }); }
    finally { hist.states = savedStates; hist.idx = savedIdx; renderHist(); }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks }; }

  /* ================= API PUBLIC ================= */
  const api = { tool, get active() { return active; }, set active(v) { active = !!v; },
    hintText, moveJoint, moveJointApply, addBone, deleteBone, splitBone, mergeBones, setParent, renameBone, rollJoint, rollJointApply,
    mirrorChain, symmetryCheck, snapToMesh, snapPoint, centerJoint, offSkinReport, get offSkin() { return offSkinSet; },
    brushGradient, brushBlur, brushSharpen, brushStroke, floodFill, floodFillAt, weightAt, applyGradient, applySharpen, collectVerts, vertsNearPoint,
    bendTestOn, bendTestOff, bendOn, bendPose, bendMeasure,
    presetKinds, presetPreview, presetCommit, presetCancel, setDropGhost, get presetGhost() { return presetGhost; },
    savePreset, listPresets, loadPreset, exportPreset, importPreset,
    undo, redo, jumpTo, history, resetHistory, setHistHook, openRename, openRenameAt, measure, fmtMeasure, selfCheck,
    op, /* v8 đội Armature: export op để UI khác bọc thao tác hàng loạt chung 1 stack hoàn tác (trước đây chỉ dùng nội bộ) */
    setSub(s) { tool.sub = s; tool.first = null; return hintText(); },
    get sub() { return tool.sub; } };
  return api;
})();
if (window.BVHAPP) window.BVHAPP.RIGVIEW = RIGVIEW;
