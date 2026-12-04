"use strict";
/* ===================================================================================
   52_skel2.js — Đội P: SKELETON MỞ RỘNG (module SKEL2)
   Hiển thị + quản lý xương cho trang bvh.html. CHỈ đọc/ghi qua API đã có:
   • SK (02) — vai trò xương, dựng mẫu xương, worldRest.
   • RIG (09) — symmetryError (weight), mirrorMap, weightStats.
   • RIGCHECK (34) — semanticMapping 23 vai trò, treeRows (guard nếu chưa có).
   • IMPORT (36) — detectRigType (guard), cùng luật nhận diện loại rig.
   • POSE (10) — fromRest / rotateWorld / setWorldRot (sửa tư thế nghỉ).
   • VIEW (08) — opts.skeleton / boneStyle / partColor / selJoint, project, focus.
   • RIGVIEW (32) KHÔNG expose trên BVHAPP nên setRestWorld / recomputeIBM được
     viết lại ở đây theo ĐÚNG mẫu 13_ui_rig.js / 32_rigview.js (giữ mesh đứng yên).
   QUY TẮC AN TOÀN:
   • Đổi TÊN xương thì an toàn (tên không phải key track). SẮP XẾP LẠI thứ tự node
     thì KHÔNG làm ở đây — chỉ sắp xếp THỨ TỰ HIỂN THỊ trong cây (xem treeRows).
   • Mọi thao tác sửa rest / cân đối xứng / đổi tên đều pushUndo trước khi sửa;
     undo() khôi phục đúng trạng thái cũ (nodes + joints + ibm).
   • Không đổi hành vi mặc định: code chỉ chạy khi người dùng mở tab skeleton mới
     (53_ui_skel2.js) hoặc gọi trực tiếp SKEL2.*.
   HOOK CẦN ĐỘI TÍCH HỢP (xem HOOKS ở cuối file): H1 ẩn xương lẻ/vùng, H2 cỡ xương,
   H3 màu xương theo vai trò (tách khỏi màu mesh), H4 hình xương "hộp".
   =================================================================================== */
const SKEL2 = (() => {
  const has = n => typeof window !== 'undefined' ? typeof window[n] !== 'undefined' : typeof globalThis[n] !== 'undefined';
  const G = n => (typeof window !== 'undefined' ? window[n] : globalThis[n]);
  const hasSK = () => typeof SK !== 'undefined', hasPOSE = () => typeof POSE !== 'undefined';
  const hasRIG = () => typeof RIG !== 'undefined', hasRC = () => typeof RIGCHECK !== 'undefined';
  const hasVIEW = () => typeof VIEW !== 'undefined';
  const A = () => (typeof window !== 'undefined' && window.BVHAPP) || null;
  const VERSION = '1.0.0-p';
  const needSc = sc => { if (!sc || !sc.nodes || !sc.joints) throw new Error('Chưa có rig (sc null hoặc không có nodes/joints)'); return sc; };
  const nm = (sc, j) => (sc.nodes[j] ? sc.nodes[j].name : '#' + j);
  const cloneArr = a => (a ? a.slice() : a);
  const fmtMm = m => (m * 1000).toFixed(1) + ' mm';
  const fmtDeg = d => d.toFixed(1) + '°';

  /* ================= snapshot / hoàn tác ================= */
  function snapshot(sc) {
    return { nodes: sc.nodes.map(n => ({ name: n.name, canon: n.canon, parent: n.parent, children: n.children.slice(),
        t: cloneArr(n.t), r: cloneArr(n.r), s: cloneArr(n.s), preRot: n.preRot ? cloneArr(n.preRot) : undefined })),
      joints: sc.joints.slice(), ibm: (sc.ibm || []).map(m => Array.from(m)),
      restEdited: !!sc.restEdited, partCol: sc._partCol ? Array.from(sc._partCol) : null,
      partHide: sc._partHide != null ? sc._partHide : null };
  }
  function restore(sc, snap) {
    sc.nodes = snap.nodes.map(n => ({ name: n.name, canon: n.canon, parent: n.parent, children: n.children.slice(),
      t: n.t.slice(), r: n.r.slice(), s: n.s.slice(), preRot: n.preRot ? n.preRot.slice() : undefined }));
    sc.joints = snap.joints.slice();
    sc.ibm = snap.ibm.map(m => Float64Array.from(m));
    sc.restEdited = snap.restEdited;
    if (snap.partCol) { sc._partCol = Float32Array.from(snap.partCol); sc._partVer = (sc._partVer || 0) + 1; }
    if (snap.partHide != null) sc._partHide = snap.partHide;
    const a = A(); if (a && a.S && a.S.target === sc && a.S.targetItem) a.S.targetItem.hgt = null;
    return true;
  }
  function pushUndo(sc, label) {
    needSc(sc);
    if (!sc._skel2Orig) sc._skel2Orig = snapshot(sc);   // tư thế nghỉ gốc: lần sửa đầu tiên
    sc._skel2Undo = sc._skel2Undo || [];
    sc._skel2Undo.push({ label: label || 'thao tác', snap: snapshot(sc) });
    if (sc._skel2Undo.length > 50) sc._skel2Undo.shift();
    return sc._skel2Undo.length;
  }
  function undo(sc) {
    needSc(sc);
    const st = sc._skel2Undo || [];
    if (!st.length) return { ok: false, detail: 'Không còn thao tác nào để hoàn tác' };
    const last = st.pop();
    restore(sc, last.snap);
    refreshView(sc);
    return { ok: true, label: last.label, depth: st.length, detail: 'Đã hoàn tác: ' + last.label };
  }
  function undoDepth(sc) { return (sc && sc._skel2Undo ? sc._skel2Undo.length : 0); }
  function resetToOriginal(sc) {
    needSc(sc);
    if (!sc._skel2Orig) return { ok: false, detail: 'Chưa có lần sửa nào — rig đang ở tư thế gốc' };
    pushUndo(sc, 'về tư thế nghỉ gốc');
    sc._skel2Undo.pop();   // lần "về gốc" này tự nó không cần nằm trong stack
    restore(sc, sc._skel2Orig);
    refreshView(sc);
    return { ok: true, detail: 'Đã về tư thế nghỉ gốc (lúc nạp rig)' };
  }
  function refreshView(sc) {
    const a = A(); if (!a) return;
    if (a.S && a.S.target === sc && a.S.targetItem && typeof VIEW !== 'undefined' && VIEW.refresh) {
      try { VIEW.refresh(a.S.targetItem, true); } catch (e) { /* viewport sẽ vẽ lại ở frame sau */ }
    }
  }

  /* ================= đặt vị trí / xoay lúc nghỉ (mẫu 13_ui_rig.js, 32_rigview.js) ================= */
  function setRestWorld(sc, j, P, keepKids) {
    const W = SK.worldRest(sc), n = sc.nodes[j], kidsW = n.children.map(c => M.m4pos(W[c]));
    const Wp = n.parent != null ? W[n.parent] : M.m4I();
    n.t = M.m4pt(M.m4inv(Wp), P);
    if (!keepKids) { const W2 = SK.worldRest(sc); n.children.forEach((c, i) => { sc.nodes[c].t = M.m4pt(M.m4inv(W2[j]), kidsW[i]); }); }
  }
  function setRestWorldRot(sc, j, Rw) {
    const W = SK.worldRest(sc), n = sc.nodes[j];
    const Rp = n.parent != null ? M.m4rot3(W[n.parent]) : M.m3I();
    let Rl = M.m3mul(M.m3T(Rp), Rw);
    if (n.preRot) Rl = M.m3mul(M.m3T(n.preRot), Rl);
    let q = M.m32q(Rl);
    if (M.qdot(q, n.r) < 0) q = q.map(v => -v);
    n.r = q;
  }
  function recomputeIBM(sc) {
    const W = SK.worldRest(sc);
    sc.ibm = sc.joints.map(j => M.m4inv(W[j]));
    sc.restEdited = true; sc.restVer = (sc.restVer || 0) + 1;
    const a = A(); if (a && a.S && a.S.target === sc && a.S.targetItem) a.S.targetItem.hgt = null;
  }

  /* ================= trục đối xứng ================= */
  function symAxis(sc) {
    const R = SK.roles(sc), W = SK.worldRest(sc);
    const hp = R.hips != null ? M.m4pos(W[R.hips]) : [0, 0, 0];
    let lat = [1, 0, 0];
    try { if (hasPOSE()) lat = M.norm(M.cross([0, 1, 0], POSE.frontOf(sc))); } catch (e) { lat = [1, 0, 0]; }
    lat = M.norm([lat[0], 0, lat[2]]);
    return { lat, hp };
  }
  const reflPt = (ax, p) => M.sub(p, M.scl(ax.lat, 2 * M.dot(M.sub(p, ax.hp), ax.lat)));
  const reflM3 = lat => { const [x, y, z] = lat;
    return [1 - 2 * x * x, -2 * x * y, -2 * x * z, -2 * y * x, 1 - 2 * y * y, -2 * y * z, -2 * z * x, -2 * z * y, 1 - 2 * z * z]; };

  /* ================= 1. HIỂN THỊ XƯƠNG =================
     Cái gì render đã hỗ trợ thì applyDisplay() ghi thẳng vào VIEW.opts / sc:
     • cả cây: VIEW.opts.skeleton (có sẵn). • hình bát diện/thanh: boneStyle 'octa'
       (có sẵn) vs 'line' (mọi giá trị khác đều vẽ thanh — có sẵn). 'box' hôm nay
       vẽ tạm bằng thanh, chờ hook H4. • màu theo bộ phận: opts.partColor + _partCol
       (có sẵn). Màu theo vai trò: ghi đè _partCol bằng màu vai trò + partColor —
       có tác dụng phụ là mesh cũng đổi màu theo (xem H3).
     Cái gì render chưa hỗ trợ thì lưu vào sc._skel2Hidden / VIEW.opts.boneScale /
     VIEW.opts.boneStyleRequested để đội tích hợp nối vào (H1, H2) — KHÔNG sửa
     render từ đây. Nhãn xương vẽ bằng overlay div (53_ui_skel2.js, theo mẫu
     23_ui_parts.js), không cần sửa render. */
  const ROLE_COLORS = { hips: [0.95, 0.9, 0.4], spine: [0.95, 0.9, 0.4], chest: [0.95, 0.9, 0.4], neck: [0.95, 0.9, 0.4],
    head: [0.95, 0.9, 0.4], shoulder: [0.3, 0.85, 1], upperarm: [0.3, 0.85, 1], lowerarm: [0.3, 0.85, 1], hand: [0.3, 0.85, 1],
    upperleg: [1, 0.55, 0.3], lowerleg: [1, 0.55, 0.3], foot: [1, 0.55, 0.3], toe: [1, 0.55, 0.3] };
  const REGION_OF_ROLE = r => {
    if (!r) return 'other';
    if (r === 'head' || r === 'neck') return 'head';
    if (r === 'hips' || r === 'spine' || r === 'chest') return 'torso';
    if (['shoulder', 'upperarm', 'lowerarm', 'hand'].includes(r)) return 'arm';
    if (['upperleg', 'lowerleg', 'foot', 'toe'].includes(r)) return 'leg';
    return 'other';
  };
  const REGIONS = [
    { id: 'head', label: 'Đầu / cổ', roles: ['head', 'neck'] },
    { id: 'torso', label: 'Thân (hông / cột sống / ngực)', roles: ['hips', 'spine', 'chest'] },
    { id: 'arm_L', label: 'Tay trái', roles: ['shoulder', 'upperarm', 'lowerarm', 'hand'], side: 'L' },
    { id: 'arm_R', label: 'Tay phải', roles: ['shoulder', 'upperarm', 'lowerarm', 'hand'], side: 'R' },
    { id: 'leg_L', label: 'Chân trái', roles: ['upperleg', 'lowerleg', 'foot', 'toe'], side: 'L' },
    { id: 'leg_R', label: 'Chân phải', roles: ['upperleg', 'lowerleg', 'foot', 'toe'], side: 'R' },
    { id: 'other', label: 'Khác / phụ', roles: [] },
  ];
  const display = { visible: true, boneScale: 1, boneStyle: 'octa', labels: false, colorMode: 'side',
    hidden: new Set(), hiddenRegions: new Set() };
  function getDisplay() {
    return { visible: display.visible, boneScale: display.boneScale, boneStyle: display.boneStyle,
      labels: display.labels, colorMode: display.colorMode,
      hidden: [...display.hidden], hiddenRegions: [...display.hiddenRegions] };
  }
  function regionOf(sc, j) {
    const r = SK.roleOf(nm(sc, j)), s = SK.sideOf(nm(sc, j));
    if (!r) return 'other';
    const base = REGION_OF_ROLE(r);
    if (base === 'arm') return 'arm_' + (s || 'L');
    if (base === 'leg') return 'leg_' + (s || 'L');
    return base;
  }
  function applyDisplay(sc) {
    sc = sc || (A() && A().S ? A().S.target : null);
    if (hasVIEW()) {
      VIEW.opts.skeleton = !!display.visible;
      VIEW.opts.boneStyle = display.boneStyle === 'octa' ? 'octa' : 'line';   // 'box' hôm nay = thanh (H4)
      VIEW.opts.boneStyleRequested = display.boneStyle;
      VIEW.opts.boneScale = display.boneScale;   // render chưa đọc — hook H2
      VIEW.opts.partColor = display.colorMode === 'part' || display.colorMode === 'role';
    }
    if (sc) {
      sc._skel2Hidden = new Set(display.hidden);   // render chưa đọc — hook H1
      sc._skel2HiddenRegions = new Set(display.hiddenRegions);
      if (display.colorMode === 'role' && hasSK()) {
        // Ghi màu vai trò vào _partCol để xương đổi màu ngay hôm nay (render đọc
        // _partCol khi partColor bật). Tác dụng phụ: mesh cũng đổi màu theo — H3 tách riêng.
        if (!sc._jk) sc._jk = new Map(sc.joints.map((j, k) => [j, k]));
        const pc = new Float32Array(sc.joints.length * 4);
        sc.joints.forEach((j, k) => { const c = ROLE_COLORS[SK.roleOf(nm(sc, j))] || [0.95, 0.9, 0.4];
          pc.set([c[0], c[1], c[2], 1], k * 4); });
        sc._partCol = pc; sc._partVer = (sc._partVer || 0) + 1;
      }
    }
    return getDisplay();
  }
  function setDisplay(sc, patch) {
    if (typeof sc === 'object' && sc && !sc.nodes) { patch = sc; sc = null; }   // gọi setDisplay({...})
    Object.assign(display, patch || {});
    if (patch && patch.hidden) display.hidden = new Set(patch.hidden);
    if (patch && patch.hiddenRegions) display.hiddenRegions = new Set(patch.hiddenRegions);
    return applyDisplay(sc);
  }
  function hideBone(sc, j, hide = true) {
    needSc(sc); const idx = typeof j === 'string' ? sc.nodes.findIndex(n => n.name === j) : j;
    if (idx < 0 || !sc.nodes[idx]) throw new Error('Không tìm thấy xương: ' + j);
    hide ? display.hidden.add(idx) : display.hidden.delete(idx);
    return applyDisplay(sc);
  }
  function hideRegion(sc, region, hide = true) {
    needSc(sc);
    hide ? display.hiddenRegions.add(region) : display.hiddenRegions.delete(region);
    sc.joints.forEach(j => { if (regionOf(sc, j) === region) hide ? display.hidden.add(j) : display.hidden.delete(j); });
    return applyDisplay(sc);
  }
  function showAll(sc) {
    display.hidden = new Set(); display.hiddenRegions = new Set(); display.visible = true;
    return applyDisplay(sc);
  }
  function boneColor(sc, j) {
    const s = SK.sideOf(nm(sc, j));
    if (display.colorMode === 'role') return ROLE_COLORS[SK.roleOf(nm(sc, j))] || [0.95, 0.9, 0.4];
    if (display.colorMode === 'part' && sc._partCol && sc._jk) { const k = sc._jk.get(j); if (k != null) return [...sc._partCol.slice(k * 4, k * 4 + 3)]; }
    return s === 'L' ? [0.3, 0.85, 1] : s === 'R' ? [1, 0.55, 0.3] : [0.95, 0.9, 0.4];
  }

  /* ================= 2. CÂY PHÂN CẤP + TÌM KIẾM / CHỌN NHANH =================
     CHỈ sắp xếp thứ tự HIỂN THỊ — sc.nodes không đổi, chỉ số node (key của track
     animation) giữ nguyên. */
  function roleLabel(sc, j) {
    const roles = SK.roles(sc);
    for (const k in roles) if (roles[k] === j) return k;
    return SK.roleOf(nm(sc, j));
  }
  function roleVi(role) {
    const VI = { root: 'Gốc', hips: 'Hông', spine: 'Cột sống', chest: 'Ngực', neck: 'Cổ', head: 'Đầu',
      shoulder_L: 'Vai trái', upperarm_L: 'Cánh tay trái', lowerarm_L: 'Cẳng tay trái', hand_L: 'Bàn tay trái',
      shoulder_R: 'Vai phải', upperarm_R: 'Cánh tay phải', lowerarm_R: 'Cẳng tay phải', hand_R: 'Bàn tay phải',
      upperleg_L: 'Đùi trái', lowerleg_L: 'Cẳng chân trái', foot_L: 'Bàn chân trái', toe_L: 'Ngón chân trái',
      upperleg_R: 'Đùi phải', lowerleg_R: 'Cẳng chân phải', foot_R: 'Bàn chân phải', toe_R: 'Ngón chân phải' };
    return VI[role] || role || '—';
  }
  function treeRows(sc) {
    needSc(sc);
    const jset = new Set(sc.joints);
    let byBone = new Map();
    if (hasRC()) { try { const m = RIGCHECK.semanticMapping(sc); byBone = new Map(m.matched.map(x => [x.bone, x.label])); } catch (e) { /* dự phòng */ } }
    const rows = [], seen = new Set();
    const walk = (i, d) => { if (seen.has(i)) return; seen.add(i);
      const n = sc.nodes[i];
      rows.push({ idx: i, name: n.name, depth: d, role: byBone.get(n.name) || roleLabel(sc, i),
        roleVi: roleVi(byBone.get(n.name) || roleLabel(sc, i)), isJoint: jset.has(i),
        parent: n.parent, children: (n.children || []).slice() });
      for (const c of n.children || []) walk(c, d + 1); };
    sc.nodes.forEach((n, i) => { if (n.parent == null) walk(i, 0); });
    sc.nodes.forEach((n, i) => { if (!seen.has(i)) rows.push({ idx: i, name: n.name, depth: 0,
      role: byBone.get(n.name) || roleLabel(sc, i), roleVi: roleVi(byBone.get(n.name) || roleLabel(sc, i)),
      isJoint: jset.has(i), parent: n.parent, children: (n.children || []).slice(), orphan: true }); });
    return rows;
  }
  function search(sc, q) {
    needSc(sc);
    const query = String(q == null ? '' : q).trim().toLowerCase();
    const rows = treeRows(sc);
    if (!query) return { query: '', rows, matched: rows.map(r => r.idx), ancestors: new Set() };
    const strip = s => s.toLowerCase().replace(/^mixamorig:/, '').replace(/^mixamorig_/, '');
    const matched = rows.filter(r => strip(r.name).includes(query) || (r.role && r.role.toLowerCase().includes(query))
      || (r.roleVi && r.roleVi.toLowerCase().includes(query)));
    const keep = new Set(matched.map(r => r.idx));
    const ancestors = new Set();
    for (const r of matched) { let p = r.parent; while (p != null) { ancestors.add(p); p = sc.nodes[p] ? sc.nodes[p].parent : null; } }
    return { query, rows: rows.filter(r => keep.has(r.idx) || ancestors.has(r.idx)),
      matched: matched.map(r => r.idx), ancestors };
  }
  function boneInfo(sc, j) {
    needSc(sc);
    const idx = typeof j === 'string' ? sc.nodes.findIndex(n => n.name === j) : j;
    if (idx < 0 || !sc.nodes[idx]) throw new Error('Không tìm thấy xương: ' + j);
    const W = SK.worldRest(sc), n = sc.nodes[idx], p = M.m4pos(W[idx]);
    let len = null, angle = null;
    if (n.parent != null && sc.nodes[n.parent]) { const pp = M.m4pos(W[n.parent]); len = M.dist(p, pp);
      const gp = sc.nodes[n.parent].parent;
      if (gp != null && sc.nodes[gp]) { const d1 = M.norm(M.sub(p, pp)), d0 = M.norm(M.sub(pp, M.m4pos(W[gp])));
        angle = Math.acos(M.clamp(M.dot(d0, d1), -1, 1)) * M.R2D; } }
    const H = SK.height(sc).h || 1;
    return { idx, name: n.name, role: roleLabel(sc, idx), roleVi: roleVi(roleLabel(sc, idx)),
      parent: n.parent != null ? nm(sc, n.parent) : null, children: (n.children || []).map(c => nm(sc, c)),
      isJoint: sc.joints.includes(idx), jointNo: sc.joints.indexOf(idx), depth: depthOf(sc, idx),
      pos: p.map(v => +v.toFixed(4)), lenMm: len != null ? +(len * 1000).toFixed(1) : null,
      lenPctH: len != null ? +(len / H * 100).toFixed(2) : null, angleDeg: angle != null ? +angle.toFixed(1) : null,
      region: regionOf(sc, idx), side: SK.sideOf(n.name), hidden: display.hidden.has(idx) };
  }
  const depthOf = (sc, j) => { let d = 0, p = sc.nodes[j].parent; while (p != null && sc.nodes[p]) { d++; p = sc.nodes[p].parent; } return d; };
  function selectBone(sc, j) {
    const info = boneInfo(sc, j);
    if (hasVIEW()) {
      VIEW.opts.selJoint = info.idx;
      const a = A();
      if (a && a.S && a.S.target === sc && a.S.targetItem) VIEW.opts.selItem = a.S.targetItem;
      try { if (VIEW.focus) VIEW.focus(info.pos, 0.3); } catch (e) { /* focus là tuỳ chọn */ }
    }
    return info;
  }

  /* ================= 3. KIỂM ĐỐI XỨNG + CÂN LẠI ================= */
  const SYM_PAIRS = ['shoulder', 'upperarm', 'lowerarm', 'hand', 'upperleg', 'lowerleg', 'foot', 'toe'];
  function symmetryReport(sc) {
    needSc(sc);
    const R = SK.roles(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const ax = symAxis(sc);
    const pairs = [];
    for (const base of SYM_PAIRS) {
      const L = R[base + '_L'], Rr = R[base + '_R'];
      if (L == null || Rr == null) continue;
      const pL = M.m4pos(W[L]), pR = M.m4pos(W[Rr]);
      const mirL = reflPt(ax, pL);
      const posErr = M.dist(mirL, pR);
      const lenL = boneLen(sc, W, L), lenR = boneLen(sc, W, Rr);
      const lenErr = (lenL != null && lenR != null) ? Math.abs(lenL - lenR) : null;
      pairs.push({ role: base, left: nm(sc, L), right: nm(sc, Rr),
        posErrMm: +(posErr * 1000).toFixed(1), posErrPctH: +(posErr / H * 100).toFixed(2),
        lenLmm: lenL != null ? +(lenL * 1000).toFixed(1) : null, lenRmm: lenR != null ? +(lenR * 1000).toFixed(1) : null,
        lenErrMm: lenErr != null ? +(lenErr * 1000).toFixed(1) : null,
        level: posErr / H > 0.05 || (lenErr != null && lenErr / H > 0.05) ? 'FAIL' : posErr / H > 0.02 || (lenErr != null && lenErr / H > 0.02) ? 'WARN' : 'PASS' });
    }
    let weightErr = null;
    if (hasRIG() && sc.meshes.length) { try { const s = RIG.symmetryError(sc); weightErr = { err: +s.err.toFixed(4), pairs: s.pairs }; } catch (e) { weightErr = { error: e.message }; } }
    const mx = pairs.length ? pairs.reduce((a, b) => (a.posErrMm > b.posErrMm ? a : b)) : null;
    return { pairs, count: pairs.length, heightM: +H.toFixed(3),
      maxMm: mx ? mx.posErrMm : 0, maxRole: mx ? mx.role : null,
      meanMm: pairs.length ? +(pairs.reduce((s, p) => s + p.posErrMm, 0) / pairs.length).toFixed(1) : 0,
      worst: mx, weightErr,
      summary: pairs.length ? `${pairs.length} cặp · lệch lớn nhất ${fmtMm((mx ? mx.posErrMm : 0) / 1000)} ở ${mx ? mx.role : '—'} · trung bình ${fmtMm(pairs.reduce((s, p) => s + p.posErrMm, 0) / pairs.length / 1000)}`
        : 'Không đủ cặp vai trò trái/phải để đo đối xứng' };
  }
  function boneLen(sc, W, j) {
    const p = sc.nodes[j].parent;
    if (p == null || !sc.nodes[p]) return null;
    return M.dist(M.m4pos(W[j]), M.m4pos(W[p]));
  }
  /* Cân lại: chép phía đúng (good) sang phía lệch, cả vị trí + hướng thế giới lúc
     nghỉ. keepKids=true để cả chuỗi con đi theo. Có hoàn tác qua pushUndo. */
  function balanceSymmetry(sc, opts = {}) {
    needSc(sc);
    const good = opts.from || 'L';
    const onlyRoles = opts.roles || SYM_PAIRS;
    const R = SK.roles(sc);
    if (good !== 'L' && good !== 'R') throw new Error('from phải là "L" hoặc "R"');
    const srcSide = good, dstSide = good === 'L' ? 'R' : 'L';
    pushUndo(sc, 'cân đối xứng (lấy bên ' + (good === 'L' ? 'trái' : 'phải') + ' làm chuẩn)');
    const ax = symAxis(sc), refl = reflM3(ax.lat);
    const fixed = [];
    for (const base of onlyRoles) {
      const sIdx = R[base + '_' + srcSide], dIdx = R[base + '_' + dstSide];
      if (sIdx == null || dIdx == null) continue;
      const W = SK.worldRest(sc);
      const srcPos = M.m4pos(W[sIdx]), dstPos = reflPt(ax, srcPos);
      setRestWorld(sc, dIdx, dstPos, true);
      const Rw = M.m4rot3(W[sIdx]);
      const RwMirrored = M.m3mul(M.m3mul(refl, Rw), refl);   // soi gương ma trận xoay
      setRestWorldRot(sc, dIdx, RwMirrored);
      fixed.push({ role: base, from: nm(sc, sIdx), to: nm(sc, dIdx) });
    }
    recomputeIBM(sc);
    refreshView(sc);
    return { ok: true, from: good, fixed, count: fixed.length,
      detail: `Đã cân ${fixed.length} xương bên ${dstSide === 'R' ? 'phải' : 'trái'} theo bên ${good === 'L' ? 'trái' : 'phải'} (có hoàn tác)` };
  }

  /* ================= 4. THỐNG KÊ XƯƠNG ================= */
  const ROLE_KEYS_21 = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L',
    'shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L',
    'upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'];
  function stats(sc) {
    needSc(sc);
    const W = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const jset = new Set(sc.joints);
    let maxDepth = 0, leaves = 0;
    const zeroLen = [], tinyLen = [];
    sc.joints.forEach(j => { const d = depthOf(sc, j); if (d > maxDepth) maxDepth = d;
      if (!sc.nodes[j].children.some(c => jset.has(c))) leaves++;
      const l = boneLen(sc, W, j);
      if (l != null && l < 0.0005) zeroLen.push(nm(sc, j));
      else if (l != null && l < 0.002) tinyLen.push(nm(sc, j)); });
    const counts = new Map(); sc.nodes.forEach(n => counts.set(n.name, (counts.get(n.name) || 0) + 1));
    const dup = [...counts.entries()].filter(([, c]) => c > 1).map(([n, c]) => ({ name: n, count: c }));
    const roles = SK.roles(sc);
    const missing = ROLE_KEYS_21.filter(r => roles[r] == null);
    const ends = sc.joints.filter(j => /(_end|end$|top_end)/i.test(nm(sc, j))).map(j => nm(sc, j));
    const fingers = sc.joints.filter(j => /thumb|index|middle|ring|pinky|finger/i.test(nm(sc, j))).length;
    const perRegion = {};
    sc.joints.forEach(j => { const r = regionOf(sc, j); perRegion[r] = (perRegion[r] || 0) + 1; });
    let rigType = null;
    try { const IMP = (typeof IMPORT !== 'undefined') ? IMPORT : (A() && A().IMPORT);
      if (IMP && IMP.detectRigType) rigType = IMP.detectRigType(sc); } catch (e) { /* không chặn thống kê */ }
    return { name: sc.name || '', joints: sc.joints.length, nodes: sc.nodes.length, meshes: sc.meshes.length,
      heightM: +H.toFixed(3), maxDepth, leaves, fingers,
      missingRoles: missing, missingCount: missing.length,
      extraEnds: ends, extraEndsCount: ends.length,
      zeroLen, zeroLenCount: zeroLen.length, tinyLen, dupNames: dup, dupCount: dup.length,
      perRegion, rolesFound: Object.keys(roles).length, rigType: rigType ? rigType.label || rigType.type : null };
  }

  /* ================= 5. MẪU XƯƠNG =================
     • mixamo-core / mixamo-full: lấy thẳng từ SK.CANON (đo được trong repo).
       "Mixamo 21" theo cách gọi thường gặp = 22 khớp lõi dưới đây (không tính
       khớp End); ghi rõ số khớp thật trong label để không gây nhầm.
     • mixamo-fingers: 27 khớp CANON + 30 đoạn ngón (5 ngón × 3 đoạn × 2 tay) = 57; mixamo65 = 57 + 8 khớp End ngón.
     • tripo: như Mixamo đầy đủ + nút gốc Armature.
     • cmu31: 31 khớp đọc thẳng từ hierarchy file CMU 001/01_01.bvh (đã xác minh).
     • custom: người dùng lưu (localStorage 'skel2_templates'), không đẩy GitHub. */
  const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  function canonNames(withEnds) {
    return SK.CANON.filter(([n]) => withEnds || !/_End$|End$/.test(n)).map(([n]) => n);
  }
  function presetNames(preset) {
    const P = SK.PRESETS[preset] || SK.PRESETS.mixamo;
    return SK.CANON.map(([n]) => P.name(n));
  }
  function fingerNames(hand) {   // hand: 'Left' | 'Right' (tên Mixamo)
    const out = [];
    for (const f of FINGERS) for (let s = 1; s <= 3; s++) out.push(hand + 'Hand' + f + s);
    return out;
  }
  const CMU31 = ['Hips', 'LHipJoint', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
    'RHipJoint', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
    'LowerBack', 'Spine', 'Spine1', 'Neck', 'Neck1', 'Head',
    'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftFingerBase', 'LeftHandIndex1', 'LThumb',
    'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'RightFingerBase', 'RightHandIndex1', 'RThumb'];
  const CMU31_PARENTS = { Hips: null, LHipJoint: 'Hips', LeftUpLeg: 'LHipJoint', LeftLeg: 'LeftUpLeg', LeftFoot: 'LeftLeg', LeftToeBase: 'LeftFoot',
    RHipJoint: 'Hips', RightUpLeg: 'RHipJoint', RightLeg: 'RightUpLeg', RightFoot: 'RightLeg', RightToeBase: 'RightFoot',
    LowerBack: 'Hips', Spine: 'LowerBack', Spine1: 'Spine', Neck: 'Spine1', Neck1: 'Neck', Head: 'Neck1',
    LeftShoulder: 'Spine1', LeftArm: 'LeftShoulder', LeftForeArm: 'LeftArm', LeftHand: 'LeftForeArm',
    LeftFingerBase: 'LeftHand', LeftHandIndex1: 'LeftFingerBase', LThumb: 'LeftHand',
    RightShoulder: 'Spine1', RightArm: 'RightShoulder', RightForeArm: 'RightArm', RightHand: 'RightForeArm',
    RightFingerBase: 'RightHand', RightHandIndex1: 'RightFingerBase', RThumb: 'RightHand' };
  function canonParents() {
    const out = {}; for (const [n, p] of SK.CANON) out[n] = p; return out;
  }
  function templates() {
    const core = presetNames('mixamo_plain').filter(n => !/_End$|End$/.test(n));
    const full = presetNames('mixamo_plain');
    const fingers = [...full, ...fingerNames('Left'), ...fingerNames('Right')];
    const list = [
      { id: 'mixamo21', label: 'Mixamo 21 (22 khớp lõi, không End)', note: 'Cách gọi "21" thường gặp; danh sách thật có 22 khớp lõi (không tính khớp End).', bones: core.map(n => ({ name: n, parent: canonParents()[n] })), count: core.length },
      { id: 'mixamo33', label: 'Mixamo 33 (27 khớp + 6 khớp ngón tay 1 đoạn)', note: '27 khớp CANON + 6 khớp ngón tay 1 đoạn (Thumb/Index/Middle 2 tay; chưa có file Mixamo 33 thật để đối chiếu từng tên).', bones: [...full.map(n => ({ name: n, parent: canonParents()[n] })),
        ...['LeftHandThumb1', 'LeftHandIndex1', 'LeftHandMiddle1', 'RightHandThumb1', 'RightHandIndex1', 'RightHandMiddle1'].map(n => ({ name: n, parent: n.startsWith('Left') ? 'LeftHand' : 'RightHand' }))], count: 33 },
      { id: 'mixamo65', label: 'Mixamo 65 (27 khớp + ngón tay 3 đoạn + khớp End ngón)', note: '57 khớp đo được (27 + 30 đoạn ngón) + 8 khớp End ngón (Thumb/Index/Middle/Ring 2 tay) = 65 theo quy ước Mixamo đầy đủ.', bones: [...fingers.map(n => ({ name: n, parent: canonParents()[n] || (n.startsWith('LeftHand') ? 'LeftHand' : n.startsWith('RightHand') ? 'RightHand' : null) })),
        ...['LeftHandThumb3', 'LeftHandIndex3', 'LeftHandMiddle3', 'LeftHandRing3', 'RightHandThumb3', 'RightHandIndex3', 'RightHandMiddle3', 'RightHandRing3'].map(n => ({ name: n + '_End', parent: n }))].slice(0, 65), count: 65 },
      { id: 'tripo', label: 'Tripo (27 khớp + nút Armature)', note: 'Tên mixamorig: như Mixamo, gốc là nút Armature (không phải xương).', bones: [{ name: 'Armature', parent: null },
        ...presetNames('tripo').map(n => ({ name: n, parent: n === 'mixamorig:Hips' ? 'Armature' : canonParents()[n.replace('mixamorig:', '')] ? 'mixamorig:' + canonParents()[n.replace('mixamorig:', '')] : null }))], count: 28 },
      { id: 'cmu31', label: 'CMU (31 khớp)', note: 'Đọc thẳng từ hierarchy file CMU 001/01_01.bvh.', bones: CMU31.map(n => ({ name: n, parent: CMU31_PARENTS[n] })), count: 31 },
    ];
    for (const t of customTemplates()) list.push(t);
    return list;
  }
  function templateById(id) { return templates().find(t => t.id === id) || null; }
  function compareToTemplate(sc, templateId) {
    needSc(sc);
    const t = typeof templateId === 'string' ? templateById(templateId) : templateId;
    if (!t) throw new Error('Không có mẫu xương: ' + templateId);
    const have = new Set(sc.joints.map(j => nm(sc, j)));
    const haveBare = new Set([...have].map(n => n.replace(/^mixamorig:/, '').replace(/^mixamorig_/, '')));
    const present = [], missing = [];
    for (const b of t.bones) {
      const n = b.name;
      if (have.has(n) || haveBare.has(n.replace(/^mixamorig:/, '').replace(/^mixamorig_/, ''))) present.push(n);
      else missing.push(n);
    }
    const want = new Set(t.bones.map(b => b.name.replace(/^mixamorig:/, '').replace(/^mixamorig_/, '')));
    const extra = [...have].filter(n => !want.has(n.replace(/^mixamorig:/, '').replace(/^mixamorig_/, '')));
    return { template: t.id, label: t.label, note: t.note || '', total: t.bones.length,
      present, presentCount: present.length, missing, missingCount: missing.length, extra, extraCount: extra.length,
      matchPct: t.bones.length ? +(present.length / t.bones.length * 100).toFixed(1) : 0,
      summary: `${present.length}/${t.bones.length} khớp mẫu có mặt (${t.bones.length ? (present.length / t.bones.length * 100).toFixed(0) : 0}%) · thiếu ${missing.length} · thừa ${extra.length}` };
  }
  function customTemplates() {
    try { if (typeof localStorage === 'undefined') return [];
      return JSON.parse(localStorage.getItem('skel2_templates') || '[]'); } catch (e) { return []; }
  }
  function saveTemplate(name, bones) {
    if (!name || !String(name).trim()) throw new Error('Tên mẫu không được rỗng');
    if (!Array.isArray(bones) || !bones.length) throw new Error('Mẫu cần ít nhất 1 xương');
    const clean = bones.map(b => ({ name: String(b.name || '').trim(), parent: b.parent == null ? null : String(b.parent) }))
      .filter(b => b.name);
    if (!clean.length) throw new Error('Mẫu cần ít nhất 1 xương có tên');
    const names = new Set(clean.map(b => b.name));
    if (names.size !== clean.length) throw new Error('Mẫu có tên xương trùng nhau');
    const list = customTemplates();
    const t = { id: 'custom_' + Date.now().toString(36), label: 'Tự tạo: ' + name.trim(), custom: true,
      bones: clean, count: clean.length, note: 'Mẫu tự tạo, lưu local (không đẩy GitHub).' };
    list.push(t);
    try { localStorage.setItem('skel2_templates', JSON.stringify(list)); } catch (e) { throw new Error('Không lưu được mẫu: ' + e.message); }
    return t;
  }
  function deleteTemplate(id) {
    const list = customTemplates().filter(t => t.id !== id);
    try { localStorage.setItem('skel2_templates', JSON.stringify(list)); } catch (e) { /* bỏ qua */ }
    return list.length;
  }

  /* ================= 6. SO SÁNH XƯƠNG NGUỒN VS ĐÍCH =================
     Cùng luật nhận diện của RIGCHECK/IMPORT: vai trò qua SK.roles, loại rig qua
     IMPORT.detectRigType (guard). */
  function compare(src, dst) {
    needSc(src); needSc(dst);
    const rS = SK.roles(src), rD = SK.roles(dst);
    const strip = n => n.replace(/^mixamorig:/, '').replace(/^mixamorig_/, '');
    const keys = [...new Set([...Object.keys(rS), ...Object.keys(rD)])].sort();
    const both = [], onlySrc = [], onlyDst = [], renamed = [];
    for (const k of keys) {
      const s = rS[k] != null ? nm(src, rS[k]) : null, d = rD[k] != null ? nm(dst, rD[k]) : null;
      if (s && d) { if (strip(s) === strip(d)) both.push({ role: k, name: s });
        else renamed.push({ role: k, src: s, dst: d }); }
      else if (s) onlySrc.push({ role: k, name: s });
      else if (d) onlyDst.push({ role: k, name: d });
    }
    const namesS = new Set(src.joints.map(j => strip(nm(src, j))));
    const namesD = new Set(dst.joints.map(j => strip(nm(dst, j))));
    const extraSrc = [...namesS].filter(n => !namesD.has(n));
    const extraDst = [...namesD].filter(n => !namesS.has(n));
    let typeS = null, typeD = null;
    try { const IMP = (typeof IMPORT !== 'undefined') ? IMPORT : (A() && A().IMPORT);
      if (IMP && IMP.detectRigType) { typeS = IMP.detectRigType(src); typeD = IMP.detectRigType(dst); } } catch (e) { /* không chặn so sánh */ }
    return { srcName: src.name || 'nguồn', dstName: dst.name || 'đích',
      srcType: typeS ? (typeS.label || typeS.type) : null, dstType: typeD ? (typeD.label || typeD.type) : null,
      srcJoints: src.joints.length, dstJoints: dst.joints.length,
      both, bothCount: both.length, onlySrc, onlySrcCount: onlySrc.length, onlyDst, onlyDstCount: onlyDst.length,
      renamed, renamedCount: renamed.length, extraSrcNames: extraSrc, extraDstNames: extraDst,
      summary: `Chung vai trò: ${both.length} · chỉ nguồn có: ${onlySrc.length} · chỉ đích có: ${onlyDst.length} · cùng vai trò khác tên (gợi ý map): ${renamed.length}` };
  }

  /* ================= 7. SỬA TƯ THẾ NGHỈ (T/A-pose) =================
     Xoay chuỗi tay quanh trục nhìn (front) để tay về góc mong muốn, theo đúng mẫu
     POSE.rotateWorld + recomputeIBM. Có hoàn tác; resetToOriginal() về tư thế gốc. */
  function armAngle(sc, side) {
    const R = SK.roles(sc), W = SK.worldRest(sc);
    const up = R['upperarm_' + side], lo = R['lowerarm_' + side];
    if (up == null || lo == null) return null;
    const d = M.norm(M.sub(M.m4pos(W[lo]), M.m4pos(W[up])));
    // góc tay so với trục dọc thân: 0° = tay xuôi xuống, 90° = ngang (T), 45° = A.
    // Chiếu hướng tay lên mặt phẳng trán (bỏ thành phần trước/sau theo hướng nhìn).
    let front = [0, 0, 1];
    try { if (hasPOSE()) front = POSE.frontOf(sc); } catch (e) { /* giữ mặc định */ }
    const inPlane = M.norm(M.sub(d, M.scl(front, M.dot(d, front))));
    const ang = Math.acos(M.clamp(M.dot(inPlane, [0, -1, 0]), -1, 1)) * M.R2D;
    return { deg: +ang.toFixed(1), dir: d };
  }
  function setRestPose(sc, opts = {}) {
    needSc(sc);
    if (!hasPOSE()) throw new Error('Thiếu module POSE — không sửa được tư thế nghỉ');
    const poseName = opts.pose || 'T';                    // 'T' | 'A' | 'reset'
    const chain = opts.chain || 'arms';                  // 'arms' | 'arm_L' | 'arm_R'
    const targetDeg = poseName === 'T' ? 90 : poseName === 'A' ? 45 : null;
    if (poseName === 'reset') return resetToOriginal(sc);
    if (targetDeg == null) throw new Error('pose phải là "T", "A" hoặc "reset"');
    const sides = chain === 'arms' ? ['L', 'R'] : chain === 'arm_L' ? ['L'] : chain === 'arm_R' ? ['R'] : null;
    if (!sides) throw new Error('chain phải là "arms", "arm_L" hoặc "arm_R"');
    const R = SK.roles(sc);
    const front = POSE.frontOf(sc);
    pushUndo(sc, 'tư thế nghỉ ' + poseName + ' (' + chain + ')');
    const pose = POSE.fromRest(sc);
    const done = [];
    for (const s of sides) {
      const up = R['upperarm_' + s];
      if (up == null) continue;
      const cur = armAngle(sc, s);
      if (!cur) continue;
      // Tay trái và tay phải cần chiều xoay ngược nhau quanh trục nhìn (đo thử rồi
      // kiểm lại góc sau xoay; sai chiều thì xoay ngược — không tin dấu tính tay).
      const delta = (targetDeg - cur.deg) * M.D2R * (s === 'L' ? 1 : -1);
      const before = cur.deg;
      POSE.rotateWorld(pose, up, front, delta);
      const W2 = POSE.world(pose);
      const d2 = M.norm(M.sub(M.m4pos(W2[R['lowerarm_' + s]]), M.m4pos(W2[up])));
      const inPlane2 = M.norm(M.sub(d2, M.scl(front, M.dot(d2, front))));
      const after = Math.acos(M.clamp(M.dot(inPlane2, [0, -1, 0]), -1, 1)) * M.R2D;
      if (Math.abs(after - targetDeg) > Math.abs(before - targetDeg)) {
        POSE.rotateWorld(pose, up, front, -2 * delta);   // xoay ngược gấp đôi = về đúng chiều
      }
      done.push({ side: s, fromDeg: +before.toFixed(1), toDeg: targetDeg });
    }
    if (!done.length) { sc._skel2Undo.pop(); throw new Error('Không tìm thấy xương cánh tay để xoay (thiếu upperarm_L/R)'); }
    for (const j of sc.joints) sc.nodes[j].r = pose.r[j].slice();
    recomputeIBM(sc);
    refreshView(sc);
    return { ok: true, pose: poseName, chain, done,
      detail: `Đã đặt tư thế nghỉ ${poseName} cho ${done.map(d => 'tay ' + (d.side === 'L' ? 'trái' : 'phải') + ' ' + d.fromDeg + '°→' + d.toDeg + '°').join(', ')} (có hoàn tác)` };
  }
  /* Đặt lại rest cho 1 khớp / chuỗi / cả rig theo xoay thế giới mong muốn. */
  function setRestJoint(sc, j, worldQuat) {
    needSc(sc);
    const idx = typeof j === 'string' ? sc.nodes.findIndex(n => n.name === j) : j;
    if (idx < 0 || !sc.nodes[idx]) throw new Error('Không tìm thấy xương: ' + j);
    if (!worldQuat || worldQuat.length !== 4) throw new Error('worldQuat phải là quaternion [x,y,z,w]');
    pushUndo(sc, 'đặt rest cho ' + nm(sc, idx));
    setRestWorldRot(sc, idx, M.q2m3(worldQuat));
    recomputeIBM(sc);
    refreshView(sc);
    return { ok: true, joint: nm(sc, idx), detail: 'Đã đặt lại rest cho ' + nm(sc, idx) + ' (có hoàn tác)' };
  }

  /* ================= 8. ĐỔI TÊN XƯƠNG HÀNG LOẠT =================
     Đổi tên an toàn: tên không phải key track. Chặn tên trùng / tên rỗng /
     ký tự cấm. Luôn xem trước (previewRename) trước khi áp (applyRename). */
  const BAD_NAME = /[/\\<>"|?*\x00-\x1f]/;   // ':' được phép (tiền tố mixamorig:), '/' thì không
  function buildRenameOps(ops) {
    const changes = new Map();   // idx -> newName (áp theo thứ tự ops)
    const applyOne = (idx, name) => { changes.set(idx, name); };
    return { changes, applyOne };
  }
  function previewRename(sc, ops) {
    needSc(sc);
    ops = ops || {};
    const { changes } = buildRenameOps(ops);
    const scope = ops.scope === 'selected' && Array.isArray(ops.selected) ? new Set(ops.selected) : null;
    const targets = sc.nodes.map((_, i) => i).filter(i => !scope || scope.has(i));
    const renameOne = (oldName, idx) => {
      let n = oldName;
      // map khớp cả tên đầy đủ ('mixamorig:Hips') lẫn tên trần ('Hips')
      if (ops.map) { const bare = oldName.replace(/^mixamorig:/, '').replace(/^mixamorig_/, '');
        if (ops.map[oldName] != null) return String(ops.map[oldName]);
        if (ops.map[bare] != null) return String(ops.map[bare]); }
      if (ops.find != null) n = n.split(String(ops.find)).join(ops.replace == null ? '' : String(ops.replace));
      if (ops.stripPrefix && n.startsWith(ops.stripPrefix)) n = n.slice(ops.stripPrefix.length);
      if (ops.prefix) n = String(ops.prefix) + n;
      if (ops.suffix) n = n + String(ops.suffix);
      if (ops.renumber) { const rn = ops.renumber;
        const pos = targets.indexOf(idx);
        const num = String((rn.start || 1) + pos).padStart(rn.pad || 2, '0');
        n = (rn.prefix || 'Bone_') + num; }
      return n;
    };
    const rows = [];
    for (const i of targets) { const oldName = nm(sc, i); const n = renameOne(oldName, i);
      if (n !== oldName) rows.push({ idx: i, oldName, newName: n }); }
    // kiểm tra trùng / rỗng / ký tự cấm trên toàn bộ tên sau đổi
    const finalNames = sc.nodes.map((n, i) => { const r = rows.find(x => x.idx === i); return r ? r.newName : n.name; });
    const errors = [];
    const seen = new Map();
    finalNames.forEach((n, i) => {
      if (!n || !n.trim()) errors.push({ idx: i, oldName: nm(sc, i), newName: n, reason: 'tên rỗng' });
      else if (BAD_NAME.test(n)) errors.push({ idx: i, oldName: nm(sc, i), newName: n, reason: 'tên chứa ký tự cấm (/ \\ < > : " | ? *)' });
      else if (seen.has(n)) errors.push({ idx: i, oldName: nm(sc, i), newName: n, reason: 'trùng với ' + nm(sc, seen.get(n)) });
      else seen.set(n, i);
    });
    rows.forEach(r => { const e = errors.find(x => x.idx === r.idx); r.ok = !e; r.reason = e ? e.reason : ''; });
    return { changes: rows, changeCount: rows.length, errors, ok: errors.length === 0,
      summary: rows.length ? `${rows.length} xương sẽ đổi tên${errors.length ? ' · ' + errors.length + ' LỖI (chặn áp dụng)' : ' · không lỗi'}` : 'Không có xương nào đổi tên' };
  }
  function applyRename(sc, ops) {
    const pv = previewRename(sc, ops);
    if (!pv.ok) throw new Error('Không áp dụng được — ' + pv.errors.slice(0, 3).map(e => e.oldName + ': ' + e.reason).join('; '));
    if (!pv.changeCount) return { ok: true, applied: 0, detail: 'Không có xương nào đổi tên' };
    pushUndo(sc, 'đổi tên ' + pv.changeCount + ' xương');
    for (const c of pv.changes) sc.nodes[c.idx].name = c.newName;
    refreshView(sc);
    return { ok: true, applied: pv.changeCount, changes: pv.changes, detail: `Đã đổi tên ${pv.changeCount} xương (có hoàn tác)` };
  }

  /* ================= TỰ KIỂM (chuẩn bị cho đội test) ================= */
  function cloneSceneLite(sc) {
    // bản sao nhẹ không mesh để test các thao tác sửa (nodes/joints/ibm đủ cho worldRest)
    return { name: (sc.name || '') + '_testcopy', source: sc.source, nodes: sc.nodes.map(n => ({
        name: n.name, canon: n.canon, parent: n.parent, children: n.children.slice(),
        t: n.t.slice(), r: n.r.slice(), s: n.s.slice(), preRot: n.preRot ? n.preRot.slice() : undefined })),
      joints: sc.joints.slice(), ibm: (sc.ibm || []).map(m => Float64Array.from(m)), meshes: [], anims: [] };
  }
  function selfCheck() {
    const checks = [];
    const t = (id, ok, detail) => checks.push({ id, ok: !!ok, detail: String(detail == null ? '' : detail) });
    try {
      if (!hasSK()) { t('sk', false, 'thiếu module SK'); return finish(); }
      const sc = SK.buildSkeleton('mixamo', 1.78, false);
      t('build', sc.joints.length === 27, 'buildSkeleton mixamo = ' + sc.joints.length + ' khớp (mong 27: SK.CANON có 27 mục)');
      const rows = treeRows(sc);
      t('tree', rows.length === sc.nodes.length && rows.every(r => r.idx != null), 'treeRows = ' + rows.length + ' hàng, đủ idx');
      const s = search(sc, 'LeftArm');
      t('search', s.matched.length >= 1 && s.matched.every(i => /arm/i.test(nm(sc, i))), 'tìm "LeftArm" ra ' + s.matched.length + ' khớp');
      const st = stats(sc);
      t('stats', st.joints === 27 && st.maxDepth >= 4 && st.missingCount === 0, 'stats: ' + st.joints + ' khớp, sâu ' + st.maxDepth + ', thiếu vai trò ' + st.missingCount);
      const sym = symmetryReport(sc);
      t('symmetry', sym.count >= 8 && sym.maxMm < 1, 'đối xứng: ' + sym.count + ' cặp, lệch lớn nhất ' + sym.maxMm + ' mm');
      const tpl = compareToTemplate(sc, 'mixamo21');
      t('template', tpl.presentCount === tpl.total, 'mẫu Mixamo 21: ' + tpl.summary);
      const tripo = SK.buildSkeleton('tripo', 1.78, false);
      const cmp = compare(tripo, sc);
      t('compare', cmp.bothCount > 15 && cmp.renamedCount === 0, 'so sánh Tripo↔Mixamo: ' + cmp.summary);
      const c2 = cloneSceneLite(sc);
      const pv = previewRename(c2, { find: 'mixamorig:', replace: '' });
      t('rename-preview', pv.ok && pv.changeCount === 27, 'xem trước đổi tên: ' + pv.summary);
      const ap = applyRename(c2, { find: 'mixamorig:', replace: '' });
      t('rename-apply', ap.applied === 27 && c2.nodes.every(n => !n.name.startsWith('mixamorig:')), 'đã đổi ' + ap.applied + ' tên');
      const bad = previewRename(c2, { map: { Hips: 'Spine' } });   // Hips→Spine trùng với Spine sẵn có
      t('rename-block-dup', !bad.ok && bad.errors.length > 0, 'chặn đổi tên trùng: ' + bad.errors.length + ' lỗi');
      const c3 = cloneSceneLite(sc);
      const before = armAngle(c3, 'L');
      const rp = setRestPose(c3, { pose: 'A', chain: 'arm_L' });
      const after = armAngle(c3, 'L');
      t('rest-A', rp.ok && Math.abs(after.deg - 45) < 5, 'A-pose tay trái: ' + (before ? before.deg : '?') + '° → ' + after.deg + '° (mong ~45°)');
      const un = undo(c3);
      const back = armAngle(c3, 'L');
      t('rest-undo', un.ok && Math.abs(back.deg - before.deg) < 1, 'hoàn tác rest: về ' + back.deg + '° (gốc ' + before.deg + '°)');
      const c4 = cloneSceneLite(sc);
      // làm lệch tay phải rồi cân lại theo tay trái
      const R = SK.roles(c4);
      if (R.upperarm_R != null) { pushUndo(c4, 'test-lệch'); c4.nodes[R.upperarm_R].t = [c4.nodes[R.upperarm_R].t[0] + 0.05, c4.nodes[R.upperarm_R].t[1], c4.nodes[R.upperarm_R].t[2]]; recomputeIBM(c4);
        const sBefore = symmetryReport(c4);
        const bal = balanceSymmetry(c4, { from: 'L' });
        const sAfter = symmetryReport(c4);
        t('balance', bal.count > 0 && sAfter.maxMm < sBefore.maxMm, 'cân lại: lệch lớn nhất ' + sBefore.maxMm + ' mm → ' + sAfter.maxMm + ' mm (' + bal.count + ' xương)');
      } else t('balance', false, 'không tìm thấy upperarm_R');
      const d = getDisplay();
      t('display', d.visible === true && d.boneStyle === 'octa', 'display mặc định: hiện xương, bát diện');
    } catch (e) {
      t('exception', false, 'selfCheck lỗi: ' + e.message);
    }
    function finish() {
      const pass = checks.filter(c => c.ok).length;
      return { pass, fail: checks.length - pass, total: checks.length, checks };
    }
    return finish();
  }

  /* ================= HOOK CẦN ĐỘI TÍCH HỢP (không tự sửa file khác) ================= */
  const HOOKS = [
    { id: 'H1', where: 'src/08_render.js — vòng vẽ skeleton (dòng opts.skeleton)', what: 'Bỏ qua đoạn xương khi sc._skel2Hidden có nodeIdx của khớp con (ẩn từng xương / theo vùng). Hiện tại ẩn từng xương chỉ lưu trạng thái, chưa ẩn trên viewport.' },
    { id: 'H2', where: 'src/08_render.js — tính bán kính bát diện (r = Math.min(0.1*l, 0.03*H))', what: 'Nhân r với (VIEW.opts.boneScale || 1) để thanh trượt cỡ xương có tác dụng. Hôm nay boneScale chỉ lưu vào opts, chưa vẽ.' },
    { id: 'H3', where: 'src/08_render.js — màu xương (dòng if opts.partColor && pc)', what: 'Thêm chế độ màu riêng cho xương (vd. opts.colorMode === "role" thì dùng sc._skel2RoleCol) để màu theo vai trò không làm đổi màu mesh. Hôm nay SKEL2 ghi đè _partCol nên mesh cũng đổi màu theo.' },
    { id: 'H4', where: 'src/08_render.js — nhánh boneStyle (octa vs thanh)', what: 'Thêm nhánh boneStyle === "box" vẽ hộp chữ nhật dọc xương. Hôm nay "hộp" vẽ tạm bằng thanh.' },
    { id: 'H5', where: 'src/12_ui.js — pane/tab (không bắt buộc)', what: 'Nếu muốn tab skeleton nằm trong danh sách tab gốc thay vì tab tạo bằng JS (53_ui_skel2.js đã tự tạo tab, chạy được không cần H5).' },
  ];

  const api = { VERSION, display, getDisplay, setDisplay, applyDisplay, hideBone, hideRegion, showAll, boneColor,
    REGIONS, regionOf, ROLE_COLORS,
    treeRows, search, boneInfo, selectBone, roleLabel, roleVi,
    symmetryReport, balanceSymmetry, SYM_PAIRS,
    stats, ROLE_KEYS_21,
    templates, templateById, compareToTemplate, saveTemplate, deleteTemplate, customTemplates,
    compare, setRestPose, setRestJoint, armAngle, resetToOriginal,
    previewRename, applyRename, pushUndo, undo, undoDepth, snapshot, restore, cloneSceneLite,
    setRestWorld, setRestWorldRot, recomputeIBM, symAxis,
    selfCheck, HOOKS };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.SKEL2 = api;
  return api;
})();
