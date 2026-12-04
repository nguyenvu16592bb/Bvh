"use strict";
/* ===================================================================================
   14_ctrl.js — HÌNH ĐIỀU KHIỂN XƯƠNG · ĐỊNH NGHĨA RIG · REMAP
   • Hình điều khiển (bone shapes): vòng, vuông, thoi, lục giác, sao, cầu, hộp, mũi tên, 4 mũi tên, chữ thập, ghim,
     bàn chân, nửa vòng, bánh răng — đặt theo khung hình học của xương (Y = dọc xương, Z = hướng trước, X = Y×Z),
     tự đối xứng trái ↔ phải (khung 2 bên là ảnh gương: off.x → −x, xoay (a, −b, −c)), chọn xương bằng cách chạm hình.
   • Định nghĩa rig: bản đồ cơ thể 22 ô vai trò → gán xương bằng 2 cú chạm, tự gán bên đối xứng, kiểm tra cây xương,
     lưu / mở JSON (vai trò + hình + giới hạn khớp).
   • Remap: chuẩn hoá tên (Mixamo / Tripo / Unreal / BVH / Blender / 3ds Max Biped…), tự ghép xương nguồn → đích
     (vai trò, ngón tay, tên), chuyển animation bằng phép quay thế giới có căn hướng xương nghỉ (T ↔ A-pose),
     co giãn root theo chiều cao hông, lật gương, đổi tên cả rig theo chuẩn.
   =================================================================================== */
const CTRL = (() => {
  /* ---------- thư viện hình (toạ độ đơn vị; mặt phẳng XZ ⟂ xương, Y dọc xương) ---------- */
  const ring = (n = 32, r = 1, y = 0) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n * 2 * Math.PI; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
  const poly = (pts) => [...pts, pts[0]];
  const LIB = {
    circle: () => [ring(36)],
    square: () => [poly([[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]])],
    diamond: () => [poly([[0, 0, -1.2], [1, 0, 0], [0, 0, 1.2], [-1, 0, 0]])],
    hexagon: () => [poly(Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3), 0, Math.sin(i * Math.PI / 3)]))],
    star: () => [poly(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.45 : 1, a = i * Math.PI / 5 - Math.PI / 2; return [Math.cos(a) * r, 0, Math.sin(a) * r]; }))],
    sphere: () => [ring(32), ring(32).map(([x, y, z]) => [x, z, y]), ring(32).map(([x, y, z]) => [y, z, x])],
    cube: () => { const c = [-1, 1]; const out = []; for (const a of c) for (const b of c) { out.push([[a, -1, b], [a, 1, b]]); out.push([[-1, a, b], [1, a, b]]); out.push([[a, b, -1], [a, b, 1]]); } return out; },
    box: () => [poly([[-1, -0.3, -1.6], [1, -0.3, -1.6], [1, -0.3, 1.6], [-1, -0.3, 1.6]]), poly([[-1, 0.3, -1.6], [1, 0.3, -1.6], [1, 0.3, 1.6], [-1, 0.3, 1.6]]), [[-1, -0.3, -1.6], [-1, 0.3, -1.6]], [[1, -0.3, -1.6], [1, 0.3, -1.6]], [[1, -0.3, 1.6], [1, 0.3, 1.6]], [[-1, -0.3, 1.6], [-1, 0.3, 1.6]]],
    arrow: () => [poly([[-1, 0, -0.25], [0.3, 0, -0.25], [0.3, 0, -0.6], [1.2, 0, 0], [0.3, 0, 0.6], [0.3, 0, 0.25], [-1, 0, 0.25]])],
    arrows4: () => { const a = []; for (let k = 0; k < 4; k++) { const R = M.axisAngle([0, 1, 0], k * Math.PI / 2); a.push([[0.35, 0, -0.18], [0.75, 0, -0.18], [0.75, 0, -0.38], [1.2, 0, 0], [0.75, 0, 0.38], [0.75, 0, 0.18], [0.35, 0, 0.18]].map(p => M.m3v(R, p))); } return [ring(28, 0.35), ...a]; },
    cross: () => [[[-1, 0, 0], [1, 0, 0]], [[0, 0, -1], [0, 0, 1]], [[0, -1, 0], [0, 1, 0]]],
    pin: () => [[[0, 0, 0], [0, 1.6, 0]], ring(20, 0.35).map(([x, y, z]) => [x, z + 1.95, y])],
    foot: () => [poly([[-0.6, 0, -0.9], [0.6, 0, -0.9], [0.75, 0, 0.6], [0.4, 0, 1.25], [-0.4, 0, 1.25], [-0.75, 0, 0.6]])],
    halfring: () => [Array.from({ length: 19 }, (_, i) => { const a = i / 18 * Math.PI; return [Math.cos(a), 0, Math.sin(a)]; })],
    gear: () => [poly(Array.from({ length: 48 }, (_, i) => { const a = i / 48 * 2 * Math.PI, r = (Math.floor(i / 3) % 2) ? 1 : 0.8; return [Math.cos(a) * r, 0, Math.sin(a) * r]; }))],
    line: () => [[[0, 0, 0], [0, 1, 0]]],
  };
  const TYPES = Object.keys(LIB);
  const TYPE_VI = { circle: 'Vòng tròn', square: 'Vuông', diamond: 'Thoi', hexagon: 'Lục giác', star: 'Sao', sphere: 'Cầu', cube: 'Lập phương', box: 'Hộp dẹt', arrow: 'Mũi tên', arrows4: '4 mũi tên (gốc)', cross: 'Chữ thập 3 trục', pin: 'Ghim', foot: 'Bàn chân', halfring: 'Nửa vòng', gear: 'Bánh răng', line: 'Đường' };

  /* ---------- khung hình học của xương (trong không gian cục bộ của khớp, tính từ tư thế nghỉ) ---------- */
  const frameCache = new WeakMap();
  function mainChild(sc, j, W) { const js = new Set(sc.joints); const kids = []; const walk = c => { if (js.has(c)) kids.push(c); else sc.nodes[c].children.forEach(walk); }; sc.nodes[j].children.forEach(walk);
    if (!kids.length) return null; const p = sc.nodes[j].parent; const pj = M.m4pos(W[j]); const din = p != null ? M.sub(pj, M.m4pos(W[p])) : [0, 1, 0];
    let best = kids[0], bs = -9; for (const c of kids) { const d = M.sub(M.m4pos(W[c]), pj); if (M.len(d) < 1e-7) continue; const s = M.dot(M.norm(d), M.norm(din)) + (/spine|chest/i.test(sc.nodes[c].name) ? 1.5 : 0); if (s > bs) { bs = s; best = c; } } return best; }
  function frames(sc) { let fr = frameCache.get(sc); if (fr && fr.n === sc.nodes.length && fr.ver === (sc.restVer || 0)) return fr;
    const W = SK.worldRest(sc), F = POSE.frontOf(sc), H = SK.height(sc).h || 1; fr = { n: sc.nodes.length, ver: sc.restVer || 0, map: new Map(), H };
    for (const j of sc.joints) { const c = mainChild(sc, j, W), pj = M.m4pos(W[j]); let y, len;
      if (c != null) { y = M.sub(M.m4pos(W[c]), pj); len = M.len(y); } else { const p = sc.nodes[j].parent; y = p != null ? M.sub(pj, M.m4pos(W[p])) : [0, 1, 0]; len = M.len(y) * 0.6; }
      if (M.len(y) < 1e-8) y = [0, 1, 0]; y = M.norm(y); let z = M.sub(F, M.scl(y, M.dot(F, y))); if (M.len(z) < 0.15) { z = M.sub([0, 1, 0], M.scl(y, y[1])); if (M.len(z) < 1e-6) z = [1, 0, 0]; } z = M.norm(z); const x = M.cross(y, z);
      const Bw = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];   // cột = trục khung (world, nghỉ)
      const Rr = M.m4rot3(W[j]); fr.map.set(j, { B: M.m3mul(M.m3T(Rr), Bw), len: Math.max(len, 0.01 * H) }); }
    frameCache.set(sc, fr); return fr; }
  /* ma trận thế giới của hình (W = tư thế hiện tại) */
  function shapeMat(sc, j, s, W) { const fr = frames(sc), f = fr.map.get(j); if (!f) return null; const Rw = M.m4rot3(W[j]), B = M.m3mul(Rw, f.B), o = M.m4pos(W[j]), H = fr.H;
    const Rl = M.eulerToM3('XYZ', s.rot || [0, 0, 0]); const R = M.m3mul(B, Rl); const sz = (s.size || 0.05) * H;
    const off = M.add(M.scl([B[1], B[4], B[7]], (s.along ?? 0) * f.len), M.m3v(B, M.scl(s.off || [0, 0, 0], H)));
    return { R, o: M.add(o, off), sz }; }
  function shapeLines(sc, j, s, W) { if (!s || s.hidden || !LIB[s.type]) return []; const T = shapeMat(sc, j, s, W); if (!T) return []; const out = [];
    for (const pl of LIB[s.type]()) { const P = pl.map(p => M.add(T.o, M.m3v(T.R, M.scl(s.mx ? [-p[0], p[1], p[2]] : p, T.sz)))); for (let i = 0; i < P.length - 1; i++) out.push([P[i], P[i + 1]]); } return out; }
  /* ---------- shape đầu theo mesh đầu thật (M2, v8) ----------
     Công thức cũ (size = max(0.08, L·0.8) với L = độ dài xương đầu) hỏng khi xương đầu
     dài bất thường: hòa thượng L = 0,716 m (gồm mũ) → vòng R = 573 mm, tâm cao hơn
     khớp đầu 394 mm — to gấp ~1,4× và lệch trục so với mesh đầu thật (R ngang 403 mm).
     Công thức mới: lấy đỉnh mesh có xương weight trội thuộc cây con của khớp Head
     (Head + con cháu, không lấy cổ), tâm = tâm bbox các đỉnh đó, bán kính = 1,2× bán
     kính lớn nhất trong mặt phẳng hình (⊥ xương đầu) quanh tâm. Dự phòng: đỉnh vùng
     'head' của PARTS nếu cây đầu cho < 8 đỉnh; công thức xương cũ nếu không có mesh.
     Trả null khi không đo được (kẻ gọi dùng lại công thức cũ). */
  function headMeshShape(sc, hj, fr) {
    try {
      const W = SK.worldRest(sc), H = fr.H, f = fr.map.get(hj);
      if (!W || !f || !sc.meshes || !sc.meshes.length) return null;
      const js = new Set(sc.joints), sub = new Set([hj]);
      { const st = [hj]; while (st.length) { const j = st.pop(); for (const c of sc.nodes[j].children) if (js.has(c)) { sub.add(c); st.push(c); } } }
      let pts = [];
      const posOf = m => { try { if (typeof RIG !== 'undefined' && RIG.restPN) return RIG.restPN(sc, m).P; } catch (e) { /* rớt xuống m.pos */ } return m.pos; };
      for (const m of sc.meshes) {
        if (!m.wgt || !m.jnt || !m.pos) continue;
        const P = posOf(m), nv = P.length / 3;
        for (let v = 0; v < nv; v++) { let bj = -1, bw = 0;
          for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > bw) { bw = w; bj = m.jnt[v * 4 + c]; } }
          if (bw > 0 && sub.has(sc.joints[bj])) pts.push([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]); }
      }
      if (pts.length < 8 && typeof PARTS !== 'undefined' && PARTS.vertexParts && PARTS.LIST) { // dự phòng: vùng 'head' của PARTS
        const hi = PARTS.LIST.indexOf('head'); pts = [];
        for (const m of sc.meshes) { if (!m.pos) continue; const P = posOf(m), nv = P.length / 3; let vp = null;
          try { vp = PARTS.vertexParts(sc, m); } catch (e) { vp = null; } if (!vp) continue;
          for (let v = 0; v < nv; v++) if (vp.part[v] === hi) pts.push([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]); }
      }
      if (pts.length < 8) return null;
      const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      for (const p of pts) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p[c]); mx[c] = Math.max(mx[c], p[c]); }
      const C = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
      const Bw = M.m3mul(M.m4rot3(W[hj]), f.B); // cột = trục khung (world, nghỉ)
      const X = [Bw[0], Bw[3], Bw[6]], Y = [Bw[1], Bw[4], Bw[7]], Z = [Bw[2], Bw[5], Bw[8]];
      let rad = 0;
      for (const p of pts) { const d = M.sub(p, C); rad = Math.max(rad, Math.hypot(M.dot(d, X), M.dot(d, Z))); }
      if (!isFinite(rad) || rad < 0.01 * H || rad > 0.75 * H) return null;
      const dC = M.sub(C, M.m4pos(W[hj])), alongLen = M.dot(dC, Y), along = alongLen / f.len;
      if (!isFinite(along) || Math.abs(along) > 2) return null;
      const r = M.sub(dC, M.scl(Y, alongLen)); // phần lệch ngang/trước-sau so với trục xương
      return { type: 'circle', size: (1.2 * rad) / H, along, off: [M.dot(r, X) / H, 0, M.dot(r, Z) / H] };
    } catch (e) { return null; }
  }
  /* hình mặc định theo vai trò */
  function autoShapes(sc) { const R = SK.roles(sc), byJ = new Map(Object.entries(R).map(([r, j]) => [j, r])), fr = frames(sc), H = fr.H, out = {};
    for (const j of sc.joints) { const role = byJ.get(j) || '', name = sc.nodes[j].name, f = fr.map.get(j); const L = f ? f.len / H : 0.05; let s;
      if (role === 'hips') s = { type: 'hexagon', size: 0.13, along: 0 };
      else if (role === 'spine' || role === 'chest') s = { type: 'circle', size: Math.max(0.09, L * 1.1), along: 0.5 };
      else if (role === 'neck') s = { type: 'circle', size: 0.055, along: 0.5 };
      else if (role === 'head') s = headMeshShape(sc, j, fr) || { type: 'circle', size: Math.max(0.08, L * 0.8), along: 0.55 };
      else if (role.startsWith('shoulder')) s = { type: 'arrow', size: 0.04, along: 0.6, rot: [0, 90, 0], off: [0, 0, 0] };
      else if (/^(upperarm|lowerarm|upperleg|lowerleg)/.test(role)) s = { type: 'circle', size: Math.max(0.035, L * 0.28), along: 0.5 };
      else if (role.startsWith('hand')) s = { type: 'cube', size: 0.03, along: 0.45 };
      else if (role.startsWith('foot')) s = { type: 'foot', size: 0.05, along: 0, rot: [-90, 0, 0], off: [0, 0, 0] };
      else if (role.startsWith('toe')) s = { type: 'halfring', size: 0.035, along: 0.2 };
      else if (/thumb|index|middle|ring|pinky/i.test(name)) s = isEnd(name) ? null : { type: 'circle', size: 0.012, along: 0.5 };
      else if (/tail|hair|ear/i.test(name)) s = isEnd(name) ? null : { type: 'diamond', size: 0.025, along: 0.5 };
      else s = isEnd(name) ? null : { type: 'pin', size: 0.02, along: 0 };
      if (s && SK.sideOf(name) === 'R') { s.mx = true; s.rot = [(s.rot || [0, 0, 0])[0], -(s.rot || [0, 0, 0])[1], -(s.rot || [0, 0, 0])[2]]; }
      if (s) { const sd = SK.sideOf(name); s.color = sd === 'L' ? [0.25, 0.7, 1] : sd === 'R' ? [1, 0.45, 0.3] : [1, 0.85, 0.25]; s.off = s.off || [0, 0, 0]; s.rot = s.rot || [0, 0, 0]; out[name] = s; } }
    return out; }
  const isEnd = n => /(_end|end$|top|nub|tip)/i.test(n) || /(Thumb|Index|Middle|Ring|Pinky)4$/.test(n);
  /* đối xứng 1 hình: khung 2 bên là ảnh gương ⇒ off (−x, y, z), xoay (a, −b, −c) */
  const mirrorShape = s => { if (!s) return s; const o = s.off || [0, 0, 0], r = s.rot || [0, 0, 0]; return { ...JSON.parse(JSON.stringify(s)), off: [-o[0], o[1], o[2]], rot: [r[0], -r[1], -r[2]], mx: !s.mx }; };   // mx: lật trục X cục bộ của hình ⇒ ảnh gương đúng cả với hình không đối xứng (mũi tên, bàn chân)
  function ensureShapes(sc) { if (!sc.shapes) sc.shapes = autoShapes(sc); return sc.shapes; }
  function setShape(sc, j, s, autoMirror = true) { ensureShapes(sc); const name = sc.nodes[j].name; sc.shapes[name] = s ? JSON.parse(JSON.stringify(s)) : null; let m = null;
    if (autoMirror) { const mn = RIG.swapName(name); if (mn !== name && sc.joints.some(x => sc.nodes[x].name === mn)) { m = mn; const ms = mirrorShape(s);
        if (ms && s.color) ms.color = sameColor(s.color, autoColor(SK.sideOf(name))) ? autoColor(SK.sideOf(mn)) : s.color.slice(); sc.shapes[mn] = ms; } }
    return m; }
  const autoColor = sd => sd === 'L' ? [0.25, 0.7, 1] : sd === 'R' ? [1, 0.45, 0.3] : [1, 0.85, 0.25];
  const sameColor = (a, b) => a && b && Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 0.05;
  function mirrorAll(sc, from = 'L') { ensureShapes(sc); let n = 0; for (const j of sc.joints) { const nm = sc.nodes[j].name; if (SK.sideOf(nm) !== from) continue; const s = sc.shapes[nm]; if (!s) continue; if (setShape(sc, j, s, true)) n++; } return n; }
  function scaleAll(sc, k) { ensureShapes(sc); for (const n in sc.shapes) if (sc.shapes[n]) sc.shapes[n].size *= k; }
  /* đường vẽ + chọn bằng hình */
  function allLines(sc, W, sel, offset = [0, 0, 0]) { ensureShapes(sc); const out = [];
    for (const j of sc.joints) { const s = sc.shapes[sc.nodes[j].name]; if (!s || s.hidden) continue; const c = j === sel ? [1, 1, 1, 1] : [...(s.color || [1, 1, 0]), 0.95];
      for (const [a, b] of shapeLines(sc, j, s, W)) out.push([[...M.add(a, offset), ...c], [...M.add(b, offset), ...c]]); } return out; }
  function pickShape(sc, W, x, y, r, pr, offset = [0, 0, 0]) { ensureShapes(sc); let best = null, bd = r * r;
    for (const j of sc.joints) { const s = sc.shapes[sc.nodes[j].name]; if (!s || s.hidden) continue;
      for (const [a, b] of shapeLines(sc, j, s, W)) { const A = pr(M.add(a, offset)), B = pr(M.add(b, offset)); if (A[2] <= 0 || B[2] <= 0) continue; const dx = B[0] - A[0], dy = B[1] - A[1]; const t = M.clamp(((x - A[0]) * dx + (y - A[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const d = (x - A[0] - t * dx) ** 2 + (y - A[1] - t * dy) ** 2; if (d < bd) { bd = d; best = j; } } } return best; }

  /* ---------- định nghĩa rig ---------- */
  const SLOTS = [ // [vai trò, nhãn, cột, hàng] — bản đồ cơ thể nhìn từ trước (trái nhân vật = bên phải màn hình)
    ['head', 'Đầu', 3, 0], ['neck', 'Cổ', 3, 1], ['shoulder_R', 'Vai P', 2, 1], ['shoulder_L', 'Vai T', 4, 1],
    ['upperarm_R', 'Cánh tay P', 1, 2], ['chest', 'Ngực', 3, 2], ['upperarm_L', 'Cánh tay T', 5, 2],
    ['lowerarm_R', 'Cẳng tay P', 1, 3], ['spine', 'Lưng', 3, 3], ['lowerarm_L', 'Cẳng tay T', 5, 3],
    ['hand_R', 'Bàn tay P', 1, 4], ['hips', 'Hông', 3, 4], ['hand_L', 'Bàn tay T', 5, 4],
    ['upperleg_R', 'Đùi P', 2, 5], ['upperleg_L', 'Đùi T', 4, 5], ['lowerleg_R', 'Cẳng chân P', 2, 6], ['lowerleg_L', 'Cẳng chân T', 4, 6],
    ['foot_R', 'Bàn chân P', 2, 7], ['foot_L', 'Bàn chân T', 4, 7], ['toe_R', 'Ngón chân P', 2, 8], ['toe_L', 'Ngón chân T', 4, 8]];
  const REQUIRED = ['hips', 'spine', 'head', 'upperarm_L', 'lowerarm_L', 'hand_L', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'upperleg_R', 'lowerleg_R', 'foot_R'];
  const mirRole = r => r.endsWith('_L') ? r.slice(0, -2) + '_R' : r.endsWith('_R') ? r.slice(0, -2) + '_L' : r;
  function assign(sc, role, j, autoMirror = true) { sc.roleMap = { ...(sc.roleMap || {}) }; sc.roleMap[role] = j == null ? -1 : j; let mj = null;
    if (autoMirror && j != null && mirRole(role) !== role) { const mn = RIG.swapName(sc.nodes[j].name); const k = sc.nodes.findIndex(n => n.name === mn); if (k >= 0 && k !== j) { sc.roleMap[mirRole(role)] = k; mj = k; } }
    return mj; }
  function resetDef(sc) { delete sc.roleMap; }
  const isAnc = (sc, a, d) => { let p = sc.nodes[d].parent; while (p != null) { if (p === a) return true; p = sc.nodes[p].parent; } return false; };
  function validate(sc) { const R = SK.roles(sc), issues = [];
    for (const r of REQUIRED) if (R[r] == null) issues.push(['FAIL', `Thiếu vai trò bắt buộc: ${r}`]);
    const chains = [['hips', 'spine'], ['spine', 'chest'], ['chest', 'neck'], ['neck', 'head'], ...['L', 'R'].flatMap(s => [['upperarm_' + s, 'lowerarm_' + s], ['lowerarm_' + s, 'hand_' + s], ['upperleg_' + s, 'lowerleg_' + s], ['lowerleg_' + s, 'foot_' + s], ['foot_' + s, 'toe_' + s], ['shoulder_' + s, 'upperarm_' + s], ['hips', 'upperleg_' + s]])];
    for (const [a, b] of chains) if (R[a] != null && R[b] != null && !isAnc(sc, R[a], R[b])) issues.push(['FAIL', `${b} không nằm dưới ${a} trong cây xương`]);
    const used = new Map(); for (const [r, j] of Object.entries(R)) { if (used.has(j)) issues.push(['WARN', `Xương ${sc.nodes[j].name} gán cho cả ${used.get(j)} và ${r}`]); used.set(j, r); }
    const W = SK.worldRest(sc); let Fg = [0, 0, 0]; for (const s of ['L', 'R']) { const f = R['foot_' + s], t = R['toe_' + s]; if (f != null && t != null) { const d = M.sub(M.m4pos(W[t]), M.m4pos(W[f])); Fg = M.add(Fg, [d[0], 0, d[2]]); } }
    Fg = M.len(Fg) > 1e-6 ? M.norm(Fg) : POSE.frontOf(sc); const latG = M.norm(M.cross([0, 1, 0], Fg));
    for (const s of ['L', 'R']) { const a = R['upperarm_' + s], h = R['hand_' + s]; if (a != null && h != null) { const d = M.sub(M.m4pos(W[h]), M.m4pos(W[a])); const ang = Math.atan2(-d[1], Math.hypot(d[0], d[2])) * M.R2D; issues.push([Math.abs(ang) > 60 ? 'WARN' : 'INFO', `Tay ${s === 'L' ? 'trái' : 'phải'} lúc nghỉ hạ ${ang.toFixed(0)}° (${ang < 15 ? 'T-pose' : ang < 55 ? 'A-pose' : 'tay buông'})`]); }
      const ul = R['upperleg_' + s], ft = R['foot_' + s]; if (ul != null && ft != null && R.hips != null && (s === 'L') !== (M.dot(M.sub(M.m4pos(W[ul]), M.m4pos(W[R.hips])), latG) > 0)) issues.push(['FAIL', `Chân ${s} nằm sai bên (trái/phải bị đảo?)`]); }
    if (!issues.some(i => i[0] === 'FAIL')) issues.unshift(['PASS', `Định nghĩa hợp lệ: ${Object.keys(R).length} vai trò`]);
    return issues; }
  function exportDef(sc) { const R = SK.roles(sc); return { format: 'bvhhtml-rigdef', version: 1, name: sc.name, roles: Object.fromEntries(Object.entries(R).map(([r, j]) => [r, sc.nodes[j].name])), shapes: sc.shapes || null, limits: sc.limits || null }; }
  const commonPrefix = arr => { if (!arr.length) return ''; let p = arr[0]; for (const a of arr) { while (p && !a.startsWith(p)) p = p.slice(0, -1); } const m = p.match(/^.*[:_|.\s-]/); return m ? m[0] : ''; };
  function importDef(sc, def) { const byName = new Map(sc.nodes.map((n, i) => [n.name, i])); const miss = []; const rm = {};
    const pT = commonPrefix(sc.joints.map(j => sc.nodes[j].name)), pD = commonPrefix([...Object.values(def.roles || {}), ...Object.keys(def.shapes || {})]);
    const bare = (n, pre) => (pre && n.startsWith(pre) ? n.slice(pre.length) : n).toLowerCase(); const byBare = new Map(sc.nodes.map((n, i) => [bare(n.name, pT), i]));
    const find = n => byName.has(n) ? byName.get(n) : byBare.has(bare(n, pD)) ? byBare.get(bare(n, pD)) : (() => { const k = sc.nodes.findIndex(x => normName(x.name) === normName(n)); return k >= 0 ? k : null; })();
    for (const [r, n] of Object.entries(def.roles || {})) { const k = find(n); if (k == null) miss.push(n); else rm[r] = k; }
    sc.roleMap = rm; if (def.shapes) { sc.shapes = {}; for (const [n, s] of Object.entries(def.shapes)) { const k = find(n); if (k != null) sc.shapes[sc.nodes[k].name] = s; } }
    if (def.limits) { sc.limits = {}; for (const [n, l] of Object.entries(def.limits)) { const k = find(n); if (k != null) sc.limits[sc.nodes[k].name] = l; } } return { roles: Object.keys(rm).length, miss }; }

  /* ---------- remap ---------- */
  const normName = n => String(n).replace(/^.*[:|]/, '').replace(/^(mixamorig\d*|bip0?1|biped|def|org|mch|armature|cc_base|rig)[_\s.-]*/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  /* khoá chuẩn cho mỗi xương: vai trò (thân) hoặc ngón/phụ */
  function keyOf(sc, j, R) { const n = sc.nodes[j].name; for (const [r, jj] of Object.entries(R)) if (jj === j) return 'role:' + r;
    const side = SK.sideOf(n) || ''; let m = n.match(/(thumb|index|middle|ring|pinky|pinkie|little)[_\s.-]*0?(\d)/i);
    if (m) { const f = m[1].toLowerCase().replace('pinkie', 'pinky').replace('little', 'pinky'); return `finger:${side}:${f}:${m[2]}`; }
    m = n.match(/(finger|fing)(\d)(\d)?/i); if (m) { const fi = ['thumb', 'index', 'middle', 'ring', 'pinky'][+m[2]] || m[2]; return `finger:${side}:${fi}:${(+(m[3] || 0)) + 1}`; }
    m = n.match(/(tail|hair|ponytail|(?:^|[^a-z])ear(?![a-z]))[_\s.-]*0?(\d*)/i); if (m) return `extra:${side}:${m[1].toLowerCase()}:${m[2] || 1}`;
    if (/end|top|nub|tip/i.test(n)) { const p = sc.nodes[j].parent; if (p != null) return 'end:' + keyOf(sc, p, R); }
    return 'name:' + normName(n); }
  function autoMap(src, tgt) { const Rs = SK.roles(src), Rt = SK.roles(tgt); const ks = new Map(); for (const j of src.joints) { const k = keyOf(src, j, Rs); if (!ks.has(k)) ks.set(k, j); }
    const map = {}; for (const j of tgt.joints) { const k = keyOf(tgt, j, Rt); if (ks.has(k)) map[tgt.nodes[j].name] = src.nodes[ks.get(k)].name; } return map; }
  function mirrorMapping(src, map) { const out = {}; for (const [t, s] of Object.entries(map)) { const ms = RIG.swapName(s); out[t] = src.nodes.some(n => n.name === ms) ? ms : s; } return out; }
  /* chuyển animation: W_t = P_s · Q · R0_t,  P_s = R_s(k)·R0_sᵀ (đổi hướng thế giới của xương nguồn), Q căn hướng xương nghỉ đích → nguồn */
  function retarget(src, anim, tgt, map, o = {}) {
    const Ws0 = SK.worldRest(src), Wt0 = SK.worldRest(tgt), Rs = SK.roles(src), Rt = SK.roles(tgt); const byNameS = new Map(src.nodes.map((n, i) => [n.name, i]));
    const pairs = new Map(); for (const j of tgt.joints) { const sn = map[tgt.nodes[j].name]; if (sn && byNameS.has(sn)) pairs.set(j, byNameS.get(sn)); }
    const lat = M.norm(M.cross([0, 1, 0], POSE.frontOf(src))); const Smir = [1 - 2 * lat[0] * lat[0], -2 * lat[0] * lat[1], -2 * lat[0] * lat[2], -2 * lat[1] * lat[0], 1 - 2 * lat[1] * lat[1], -2 * lat[1] * lat[2], -2 * lat[2] * lat[0], -2 * lat[2] * lat[1], 1 - 2 * lat[2] * lat[2]];
    // khung tham chiếu 2 rig (hướng nhìn): xoay nguồn → đích
    const Fs = POSE.frontOf(src), Ft = POSE.frontOf(tgt); const Qrig = M.q2m3(M.qbetween(Fs, Ft));
    const dirOf = (sc, W, j) => { const c = mainChild(sc, j, W); const pj = M.m4pos(W[j]); if (c != null) { const d = M.sub(M.m4pos(W[c]), pj); if (M.len(d) > 1e-7) return M.norm(d); } const p = sc.nodes[j].parent; return p != null ? M.norm(M.sub(pj, M.m4pos(W[p]))) : [0, 1, 0]; };
    const align = new Map(); for (const [jt, js] of pairs) { let ds = dirOf(src, Ws0, js); if (o.mirror) ds = M.m3v(Smir, ds); const dt = M.m3v(Qrig, ds); align.set(jt, o.align === false ? M.m3I() : M.q2m3(M.qbetween(dirOf(tgt, Wt0, jt), dt))); }
    const hs = Rs.hips != null ? M.m4pos(Ws0[Rs.hips]) : [0, 0, 0], ht = Rt.hips != null ? M.m4pos(Wt0[Rt.hips]) : [0, 0, 0]; const gs = SK.height(src).lo, gt = SK.height(tgt).lo;
    const scale = o.scale ?? ((ht[1] - gt) / Math.max(hs[1] - gs, 1e-6));
    const n = anim.n, out = { name: (o.name || anim.name || 'remap'), fps: anim.fps, n, tracks: new Map() }; const ord = SK.order(tgt);
    for (const j of tgt.joints) POSE.ensureTrack(out, tgt, j, j === Rt.hips);
    for (let k = 0; k < n; k++) { const Ws = SK.worldAt(src, anim, k); const p = POSE.fromRest(tgt); const Wt = new Array(tgt.nodes.length);
      const wOf = i => { const nd = tgt.nodes[i]; const L = SK.localMat(nd, p.r[i], p.t[i]); return nd.parent == null ? L : M.m4mul(Wt[nd.parent], L); };
      for (const i of ord) { const nd = tgt.nodes[i];
        if (pairs.has(i)) { const js = pairs.get(i); let P = M.m3mul(M.m4rot3(Ws[js]), M.m3T(M.m4rot3(Ws0[js]))); P = M.m3mul(M.m3mul(Qrig, P), M.m3T(Qrig)); if (o.mirror) P = M.m3mul(M.m3mul(Smir, P), Smir);
          const Rw = M.m3mul(M.m3mul(P, align.get(i)), M.m4rot3(Wt0[i])); const Rp = nd.parent != null ? M.m4rot3(Wt[nd.parent]) : M.m3I(); let Rl = M.m3mul(M.m3T(Rp), Rw); if (nd.preRot) Rl = M.m3mul(M.m3T(nd.preRot), Rl); p.r[i] = M.m32q(Rl);
          if (i === Rt.hips && o.root !== 'none') { let d = M.sub(M.m4pos(Ws[js]), hs); if (o.mirror) d = M.sub(d, M.scl(lat, 2 * M.dot(d, lat))); d = M.m3v(Qrig, d); d = M.scl(d, scale); if (o.root === 'inplace') { d[0] = 0; d[2] = 0; }
            const Wp = nd.parent != null ? Wt[nd.parent] : M.m4I(); p.t[i] = M.m4pt(M.m4inv(Wp), M.add(ht, d)); } }
        Wt[i] = wOf(i); }
      POSE.writeFrame(out, k, p); }
    return { anim: out, pairs: pairs.size, scale };
  }
  /* đổi tên cả rig theo chuẩn (vai trò + ngón + phụ) */
  const CANON_OF_ROLE = { hips: 'Hips', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head', shoulder_L: 'LeftShoulder', upperarm_L: 'LeftArm', lowerarm_L: 'LeftForeArm', hand_L: 'LeftHand', upperleg_L: 'LeftUpLeg', lowerleg_L: 'LeftLeg', foot_L: 'LeftFoot', toe_L: 'LeftToeBase' };
  for (const k of Object.keys(CANON_OF_ROLE)) if (k.endsWith('_L')) CANON_OF_ROLE[k.slice(0, -2) + '_R'] = CANON_OF_ROLE[k].replace('Left', 'Right');
  function renameRig(sc, preset) { const R = SK.roles(sc); const done = new Set(), log = []; const used = new Set();
    const setN = (j, canon) => { let nn = RIG.nameFor(preset, canon); while (used.has(nn)) nn += '_'; used.add(nn); if (sc.nodes[j].name !== nn) log.push([sc.nodes[j].name, nn]); sc.nodes[j].name = nn; sc.nodes[j].canon = canon; done.add(j); };
    for (const [r, j] of Object.entries(R)) if (CANON_OF_ROLE[r]) setN(j, CANON_OF_ROLE[r]);
    // cột sống giữa hips→chest: Spine, Spine1, Spine2
    if (R.hips != null && R.neck != null) { const ch = []; let j = sc.nodes[R.neck].parent; while (j != null && j !== R.hips) { ch.unshift(j); j = sc.nodes[j].parent; } ch.forEach((j, i) => setN(j, ['Spine', 'Spine1', 'Spine2', 'Spine3', 'Spine4'][i] || 'Spine' + i)); }
    for (const j of sc.joints) { if (done.has(j)) continue; const k = keyOf(sc, j, R), n = sc.nodes[j].name, side = SK.sideOf(n) === 'L' ? 'Left' : SK.sideOf(n) === 'R' ? 'Right' : '';
      let m = k.match(/^finger:(\w*):(\w+):(\d)/); if (m) { setN(j, `${side}Hand${m[2][0].toUpperCase() + m[2].slice(1)}${m[3]}`); continue; }
      m = k.match(/^extra:(\w*):(\w+):(\d+)/); if (m) { const b = m[2] === 'ear' ? side + 'Ear' : m[2][0].toUpperCase() + m[2].slice(1); setN(j, m[2] === 'ear' ? b : b + m[3]); continue; }
      if (/end|top|nub|tip/i.test(n) && sc.nodes[j].parent != null && done.has(sc.nodes[j].parent)) { const pc = sc.nodes[sc.nodes[j].parent].canon || 'Bone'; setN(j, pc === 'Head' ? 'HeadTop_End' : pc.replace(/Base$/, '') + '_End'); continue; }
      used.add(n); }
    if (sc.shapes) { const ns = {}; for (const [a, b] of log) if (sc.shapes[a]) ns[b] = sc.shapes[a]; for (const k in sc.shapes) if (!log.some(x => x[0] === k)) ns[k] = sc.shapes[k]; sc.shapes = ns; }
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; return log; }
  function stripPrefix(sc) { let n = 0; for (const j of sc.joints) { const o = sc.nodes[j].name, nn = o.replace(/^[^:|]*[:|]/, ''); if (nn !== o) { sc.nodes[j].name = nn; n++; } } sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; return n; }
  return { LIB, TYPES, TYPE_VI, frames, shapeMat, shapeLines, autoShapes, ensureShapes, setShape, mirrorShape, mirrorAll, scaleAll, allLines, pickShape,
    SLOTS, REQUIRED, assign, resetDef, validate, exportDef, importDef, normName, keyOf, autoMap, mirrorMapping, retarget, renameRig, stripPrefix, mainChild };
})();
