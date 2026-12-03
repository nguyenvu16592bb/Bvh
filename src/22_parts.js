/* ===================================================================================
   22_parts.js — BỘ PHẬN CƠ THỂ: phân biệt Đầu · Thân · Tay · Chân · Phụ kiện (tách trái / phải → 7 vùng)
   Xương: theo vai trò (SK.roles) → lan xuống con cháu → tên (tai, tóc, đuôi, cánh, vũ khí, tràng hạt, vạt áo…) →
   hình học (độ cao + lệch ngang) cho rig lạ. Đỉnh mesh: bộ phận có tổng weight lớn nhất.
   Dùng cho: tô màu / ẩn / cô lập trong viewport, thống kê, bắt rò weight giữa bộ phận (tay ↔ chân, trái ↔ phải),
   ghép clip theo bộ phận (thân trên clip A + chân clip B), đóng băng / phóng đại / làm mượt / soi gương 1 bộ phận,
   đo độ hoạt động + rung từng bộ phận, định nghĩa bộ phận riêng (gán tay) lưu theo tên xương.
   =================================================================================== */
const PARTS = (() => {
  const LIST = ['head', 'torso', 'arm_L', 'arm_R', 'leg_L', 'leg_R', 'extra'];
  const REGION = { head: 'head', torso: 'torso', arm_L: 'arm', arm_R: 'arm', leg_L: 'leg', leg_R: 'leg', extra: 'extra' };
  const REGIONS = ['head', 'torso', 'arm', 'leg', 'extra'];
  const NAME = { head: 'Đầu', torso: 'Thân', arm_L: 'Tay trái', arm_R: 'Tay phải', leg_L: 'Chân trái', leg_R: 'Chân phải', extra: 'Phụ kiện', arm: 'Tay', leg: 'Chân' };
  const COL = { head: [1, 0.82, 0.25], torso: [0.35, 0.8, 0.45], arm_L: [0.25, 0.7, 1], arm_R: [1, 0.45, 0.3], leg_L: [0.45, 0.4, 1], leg_R: [1, 0.35, 0.75], extra: [0.7, 0.7, 0.72] };
  const EXTRA_RE = /tail|duoi|wing|canh|weapon|sword|kiem|staff|gậy|gay|bead|trang_?hat|rosary|robe|skirt|cape|cloak|vat_?ao|prop|acc|bag|hat\b|helmet|shield|ribbon|chain/i;
  const HEAD_RE = /head|neck|jaw|eye|ear|hair|brow|lip|tongue|teeth|nose|cheek|toc|tai\b|mat\b/i;
  const ROLE = r => /^(head|neck)$/.test(r) ? 'head' : /^(hips|spine|chest)$/.test(r) ? 'torso' : /^(shoulder|upperarm|lowerarm|hand)_([LR])$/.test(r) ? 'arm_' + r.slice(-1) : /^(upperleg|lowerleg|foot|toe)_([LR])$/.test(r) ? 'leg_' + r.slice(-1) : null;
  /* phân loại xương */
  /* rig không có tên chuẩn: phân theo cấu trúc cây — cột sống = nhánh vươn cao nhất; nhánh rẽ đi xuống = chân, ngang = tay; trên điểm rẽ tay = đầu */
  function topo(sc) { const W = SK.worldRest(sc), js = new Set(sc.joints), part = new Map(), why = new Map(); const kids = j => sc.nodes[j].children.filter(c => js.has(c)); const y = j => M.m4pos(W[j])[1];
    const sub = new Map(); const walk = j => { let n = 1, top = y(j), lo = y(j), sx = M.m4pos(W[j])[0], cnt = 1; for (const c of kids(j)) { const r = walk(c); n += r.n; top = Math.max(top, r.top); lo = Math.min(lo, r.lo); sx += r.sx; cnt += r.cnt; } const o = { n, top, lo, sx, cnt }; sub.set(j, o); return o; };
    const roots = sc.joints.filter(j => !js.has(sc.nodes[j].parent)); roots.forEach(walk); let root = roots.reduce((a, b) => sub.get(b).n > sub.get(a).n ? b : a, roots[0]);
    while (kids(root).length === 1 && sub.get(kids(root)[0]).n > 3 && kids(kids(root)[0]).length <= 1 && sub.get(root).n === sub.get(kids(root)[0]).n + 1 && y(kids(root)[0]) < y(root) + 1e-9) root = kids(root)[0];
    const spine = [root]; for (let j = root; kids(j).length;) { j = kids(j).reduce((a, b) => sub.get(b).top > sub.get(a).top ? b : a); spine.push(j); }
    const x0 = M.m4pos(W[root])[0]; let armBranch = -1; const branches = [];
    spine.forEach((j, i) => { for (const c of kids(j)) { if (c === spine[i + 1]) continue; const b = sub.get(c); const down = b.lo < y(j) - 0.25 * (sub.get(root).top - sub.get(root).lo); const mx = b.sx / b.cnt - x0; branches.push({ c, i, kind: down ? 'leg' : Math.abs(mx) > 1e-6 ? 'arm' : 'extra', side: mx > 0 ? 'L' : 'R' }); } });
    for (const b of branches) if (b.kind === 'arm') armBranch = Math.max(armBranch, b.i);
    spine.forEach((j, i) => { part.set(j, armBranch >= 0 && i > armBranch ? 'head' : 'torso'); why.set(j, 'cấu trúc: cột sống'); });
    const fill = (j, p) => { part.set(j, p); why.set(j, 'cấu trúc: nhánh'); kids(j).forEach(c => fill(c, p)); };
    for (const b of branches) fill(b.c, b.kind === 'extra' ? (b.i > armBranch && armBranch >= 0 ? 'head' : 'extra') : b.kind + '_' + b.side);
    for (const j of sc.joints) if (!part.has(j)) { part.set(j, 'torso'); why.set(j, 'gốc'); } return { part, why }; }
  function classify(sc) { const R = SK.roles(sc); if (R.hips == null || ['upperarm_L', 'upperarm_R', 'upperleg_L', 'upperleg_R'].some(r => R[r] == null)) { const t = topo(sc); const ov = sc.partOverride || {}; for (const j of sc.joints) if (ov[sc.nodes[j].name]) t.part.set(j, ov[sc.nodes[j].name]); return t; }
    const part = new Map(), why = new Map(); const ov = sc.partOverride || {}; const W = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const hipP = R.hips != null ? M.m4pos(W[R.hips]) : [0, 0.5 * H, 0]; const groundY = SK.height(sc).lo ?? 0;
    for (const [r, j] of Object.entries(R)) { const p = ROLE(r); if (p && j != null) { part.set(j, p); why.set(j, 'vai trò ' + r); } }
    const js = new Set(sc.joints); const kids = j => sc.nodes[j].children.filter(c => js.has(c));
    // lan từ trên xuống: con của chi → cùng chi; con của thân: theo tên (đầu / phụ kiện) hoặc giữ thân
    const order = []; const roots = sc.joints.filter(j => !js.has(sc.nodes[j].parent)); const st = [...roots]; while (st.length) { const j = st.shift(); order.push(j); st.push(...kids(j)); }
    for (const j of order) { if (ov[sc.nodes[j].name]) { part.set(j, ov[sc.nodes[j].name]); why.set(j, 'gán tay'); continue; } if (part.has(j)) continue; const nm = sc.nodes[j].name, par = sc.nodes[j].parent, pp = js.has(par) ? part.get(par) : null;
      if (EXTRA_RE.test(nm)) { part.set(j, 'extra'); why.set(j, 'tên phụ kiện'); continue; }
      if (pp && pp !== 'torso') { part.set(j, pp); why.set(j, 'con của ' + NAME[pp].toLowerCase()); continue; }
      if (HEAD_RE.test(nm)) { part.set(j, 'head'); why.set(j, 'tên đầu'); continue; }
      if (pp === 'torso') { // nhánh lạ mọc từ thân: xương có con nằm thấp dưới hông / lệch ngang mạnh → phụ kiện, còn lại thân
        const p = M.m4pos(W[j]); const side = SK.sideOf(nm); if (Math.abs(p[0] - hipP[0]) > 0.18 * H && !side) { part.set(j, 'extra'); why.set(j, 'lệch ngang'); continue; }
        part.set(j, kids(j).length || /spine|chest|pelvis|root|hip/i.test(nm) ? 'torso' : 'extra'); why.set(j, 'nhánh thân'); continue; }
      // không vai trò, không cha: hình học
      const p = M.m4pos(W[j]), y = (p[1] - groundY) / H, dx = p[0] - hipP[0], sd = dx > 0.04 * H ? 'L' : dx < -0.04 * H ? 'R' : null; let g;
      if (y > 0.82) g = 'head'; else if (y < 0.42 && sd) g = 'leg_' + sd; else if (Math.abs(dx) > 0.14 * H && y > 0.45 && sd) g = 'arm_' + sd; else g = 'torso'; part.set(j, g); why.set(j, 'hình học'); }
    // nút gốc trên hông (Armature / root) = thân
    for (const j of sc.joints) if (!part.has(j)) { part.set(j, 'torso'); why.set(j, 'gốc'); }
    return { part, why }; }
  function apply(sc, o = {}) { const { part } = classify(sc); sc._parts = part; sc._jk = new Map(sc.joints.map((j, k) => [j, k])); const hidden = sc._partHidden || new Set(); const pc = new Float32Array(sc.joints.length * 4);
    sc.joints.forEach((j, k) => { const p = part.get(j), c = COL[p]; pc.set([c[0], c[1], c[2], hidden.has(p) ? 0 : 1], k * 4); }); sc._partCol = pc; sc._partHide = hidden.size > 0; sc._partVer = (sc._partVer || 0) + 1; return part; }
  const partsOf = sc => sc._parts || apply(sc);
  const bonesOf = (sc, p) => sc.joints.filter(j => partsOf(sc).get(j) === p || REGION[partsOf(sc).get(j)] === p);
  function setHidden(sc, set) { sc._partHidden = new Set(set); apply(sc); }
  function isolate(sc, p) { setHidden(sc, LIST.filter(x => x !== p && REGION[x] !== p)); }
  /* đỉnh → bộ phận */
  function vertexParts(sc, m) { const part = partsOf(sc); const nv = m.pos.length / 3, out = new Uint8Array(nv), mix = new Float32Array(nv); const idx = Object.fromEntries(LIST.map((p, i) => [p, i]));
    for (let v = 0; v < nv; v++) { const acc = new Float32Array(LIST.length); for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= 0) continue; const j = sc.joints[m.jnt[v * 4 + c]]; acc[idx[part.get(j)] ?? 1] += w; }
      let b = 0; for (let i = 1; i < acc.length; i++) if (acc[i] > acc[b]) b = i; out[v] = b; mix[v] = 1 - acc[b]; } return { part: out, mix }; }
  /* thống kê */
  function stats(sc) { const part = partsOf(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1, res = {}; for (const p of LIST) res[p] = { bones: 0, verts: 0, area: 0, ymin: Infinity, ymax: -Infinity, mixed: 0, chain: 0 };
    for (const j of sc.joints) { const r = res[part.get(j)]; r.bones++; const pp = sc.nodes[j].parent; if (part.get(pp) === part.get(j)) r.chain += M.dist(M.m4pos(W[j]), M.m4pos(W[pp])); }
    let tv = 0, ta = 0; for (const m of sc.meshes) { const { P } = RIG.restPN(sc, m); const { part: vp, mix } = vertexParts(sc, m); const nv = P.length / 3; tv += nv;
      for (let v = 0; v < nv; v++) { const r = res[LIST[vp[v]]]; r.verts++; if (mix[v] > 0.2) r.mixed++; r.ymin = Math.min(r.ymin, P[v * 3 + 1]); r.ymax = Math.max(r.ymax, P[v * 3 + 1]); }
      for (let t = 0; t < m.idx.length; t += 3) { const a = m.idx[t], b = m.idx[t + 1], c = m.idx[t + 2]; const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], pcc = [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]]; const ar = 0.5 * M.len(M.cross(M.sub(pb, pa), M.sub(pcc, pa)));
        res[LIST[vp[a]]].area += ar; ta += ar; } }
    for (const p of LIST) { const r = res[p]; r.vertShare = tv ? r.verts / tv : 0; r.areaShare = ta ? r.area / ta : 0; r.height = r.verts ? (r.ymax - r.ymin) / H : 0; r.chain /= H; } return res; }
  /* rò weight: cặp bộ phận không được dính nhau (tay↔chân, trái↔phải, đầu↔chân) */
  const FORBID = (a, b) => { if (a === b) return false; const ra = REGION[a], rb = REGION[b]; if ((ra === 'arm' && rb === 'leg') || (ra === 'leg' && rb === 'arm')) return true; if ((ra === 'head' && rb === 'leg') || (ra === 'leg' && rb === 'head')) return true;
    if (ra === rb && (ra === 'arm' || ra === 'leg')) return true; if ((a.endsWith('_L') && b.endsWith('_R')) || (a.endsWith('_R') && b.endsWith('_L'))) return true; return false; };
  /* đỉnh sát đường giữa (|x − hông| < tol·H) được phép trộn trái/phải (vạt áo, đáy quần) */
  function midOK(sc, m, tol = 0.06) { const R = SK.roles(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1; const x0 = R.hips != null ? M.m4pos(W[R.hips])[0] : 0; const { P } = RIG.restPN(sc, m); const nv = P.length / 3, ok = new Uint8Array(nv); for (let v = 0; v < nv; v++) ok[v] = Math.abs(P[v * 3] - x0) < tol * H ? 1 : 0; return ok; }
  const sideOnly = (a, b) => REGION[a] === REGION[b] && a !== b;
  function leaks(sc, thr = 0.02) { const part = partsOf(sc); const out = []; let n = 0; sc.meshes.forEach((m, mi) => { const { part: vp } = vertexParts(sc, m); const nv = m.pos.length / 3; const mid = midOK(sc, m);
      for (let v = 0; v < nv; v++) { const own = LIST[vp[v]]; let bad = 0; const who = new Set(); for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= thr) continue; const p = part.get(sc.joints[m.jnt[v * 4 + c]]); if (FORBID(own, p) && !(mid[v] && sideOnly(own, p))) { bad += w; who.add(p); } }
        if (bad > 0) { n++; if (out.length < 2000) out.push({ mi, v, own, bad, who: [...who] }); } } }); return { count: n, list: out }; }
  function fixLeaks(sc, thr = 0.0) { const part = partsOf(sc); let n = 0; for (const m of sc.meshes) { const { part: vp } = vertexParts(sc, m); const nv = m.pos.length / 3; const mid = midOK(sc, m);
      for (let v = 0; v < nv; v++) { const own = LIST[vp[v]]; let s = 0, hit = false; for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; const p = part.get(sc.joints[m.jnt[v * 4 + c]]); if (w > thr && FORBID(own, p) && !(mid[v] && sideOnly(own, p))) { m.wgt[v * 4 + c] = 0; hit = true; } s += m.wgt[v * 4 + c]; }
        if (hit) { n++; if (s > 1e-9) for (let c = 0; c < 4; c++) m.wgt[v * 4 + c] /= s; } } } if (n) { sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; } return n; }
  /* animation theo bộ phận */
  const jointsIn = (sc, parts) => { const set = new Set(parts); return sc.joints.filter(j => set.has(partsOf(sc).get(j)) || set.has(REGION[partsOf(sc).get(j)])); };
  function cloneAnim(a, name) { const tracks = new Map(); for (const [j, t] of a.tracks) tracks.set(j, { r: t.r ? Float32Array.from(t.r) : null, t: t.t ? Float32Array.from(t.t) : null, s: t.s ? Float32Array.from(t.s) : null }); return { ...a, name: name || a.name, tracks }; }
  /* ghép: lấy bộ phận `parts` từ clip B, còn lại từ A (độ dài = A; B lặp nếu ngắn hơn). Hông: chỉ xoay nếu lấy “thân”. */
  function mix(sc, A, B, parts, o = {}) { const out = cloneAnim(A, o.name || `${A.name}+${B.name}[${parts.map(p => NAME[p]).join(',')}]`); const js = jointsIn(sc, parts); const R = SK.roles(sc);
    for (let k = 0; k < out.n; k++) { const p = POSE.sample(sc, out, k), q = POSE.sample(sc, B, o.loopB === false ? Math.min(k, B.n - 1) : k % B.n); for (const j of js) { p.r[j] = q.r[j]; if (j !== R.hips) p.t[j] = q.t[j]; } POSE.writeFrame(out, k, p, js); }
    return out; }
  /* đóng băng bộ phận: về tư thế nghỉ hoặc tư thế frame k0 */
  function freeze(sc, anim, parts, o = {}) { const js = jointsIn(sc, parts); const ref = o.rest ? POSE.fromRest(sc) : POSE.sample(sc, anim, o.k0 ?? 0); const R = SK.roles(sc);
    for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); for (const j of js) { p.r[j] = ref.r[j].slice(); if (j !== R.hips) p.t[j] = ref.t[j].slice(); } POSE.writeFrame(anim, k, p, js); } return js.length; }
  /* phóng đại / giảm biên độ: xoay so với tư thế trung bình của clip × hệ số */
  function amplify(sc, anim, parts, f = 1.3) { const js = jointsIn(sc, parts).filter(j => j !== SK.roles(sc).hips); const P = []; for (let k = 0; k < anim.n; k++) P.push(POSE.sample(sc, anim, k));
    for (const j of js) { const acc = [0, 0, 0, 0]; for (const p of P) { let q = p.r[j]; if (M.qdot(q, P[0].r[j]) < 0) q = q.map(v => -v); for (let c = 0; c < 4; c++) acc[c] += q[c]; } const mean = M.qnorm(acc);
      for (const p of P) { let q = p.r[j]; if (M.qdot(q, mean) < 0) q = q.map(v => -v); const d = M.qmul(M.qconj(mean), q); const ang = 2 * Math.acos(M.clamp(d[3], -1, 1)); if (ang < 1e-6) continue; const s = Math.sin(ang / 2), ax = [d[0] / s, d[1] / s, d[2] / s], na = ang * f;
        p.r[j] = M.qnorm(M.qmul(mean, [ax[0] * Math.sin(na / 2), ax[1] * Math.sin(na / 2), ax[2] * Math.sin(na / 2), Math.cos(na / 2)])); } }
    P.forEach((p, k) => POSE.writeFrame(anim, k, p, js)); return js.length; }
  function smooth(sc, anim, parts, sg = 1.5) { const js = jointsIn(sc, parts); const n = anim.n; if (n < 3) return 0; const P = []; for (let k = 0; k < n; k++) P.push(POSE.sample(sc, anim, k)); const r = Math.ceil(sg * 2.5);
    for (const j of js) { const Q = P.map(p => p.r[j].slice()); for (let k = 1; k < n; k++) if (M.qdot(Q[k], Q[k - 1]) < 0) Q[k] = Q[k].map(v => -v);
      for (let k = 0; k < n; k++) { const a = [0, 0, 0, 0]; for (let i = -r; i <= r; i++) { const w = Math.exp(-0.5 * (i / sg) ** 2), q = Q[M.clamp(k + i, 0, n - 1)]; for (let c = 0; c < 4; c++) a[c] += q[c] * w; } P[k].r[j] = M.qnorm(a); } }
    P.forEach((p, k) => POSE.writeFrame(anim, k, p, js)); return js.length; }
  /* soi gương: bộ phận bên `from` (L/R) chép sang bên kia (đối xứng, lệch pha tuỳ chọn) */
  function mirrorSide(sc, anim, region, from = 'L', o = {}) { const n = anim.n, sh = o.phase ? Math.round(o.phase * n) : 0; const P = []; for (let k = 0; k < n; k++) P.push(POSE.sample(sc, anim, k)); const to = from === 'L' ? 'R' : 'L';
    const tgt = jointsIn(sc, [region + '_' + to]); const out = P.map((p, k) => { const m = POSE.mirrorPose(POSE.sample(sc, anim, ((k + sh) % n + n) % n)); for (const j of tgt) { p.r[j] = m.r[j]; p.t[j] = m.t[j]; } return p; });
    out.forEach((p, k) => POSE.writeFrame(anim, k, p, tgt)); return tgt.length; }
  /* độ hoạt động (°/s trung bình) + rung (gia tốc góc) từng bộ phận */
  function activity(sc, anim) { const part = partsOf(sc), fps = anim.fps || 30, res = {}; for (const p of LIST) res[p] = { speed: 0, jerk: 0, n: 0, peakJoint: null, peak: 0 };
    const P = []; for (let k = 0; k < anim.n; k++) P.push(POSE.sample(sc, anim, k));
    for (const j of sc.joints) { const r = res[part.get(j)]; let s = 0, a = 0; for (let k = 1; k < P.length; k++) { s += M.qangle(P[k - 1].r[j], P[k].r[j]); if (k > 1) { const w1 = M.qangle(P[k - 2].r[j], P[k - 1].r[j]), w2 = M.qangle(P[k - 1].r[j], P[k].r[j]); a += Math.abs(w2 - w1); } }
      const sp = P.length > 1 ? s / (P.length - 1) * fps * M.R2D : 0; r.speed += sp; r.jerk += P.length > 2 ? a / (P.length - 2) * fps * fps * M.R2D : 0; r.n++; if (sp > r.peak) { r.peak = sp; r.peakJoint = sc.nodes[j].name; } }
    for (const p of LIST) if (res[p].n) { res[p].speed /= res[p].n; res[p].jerk /= res[p].n; } return res; }
  /* tâm + hộp bao từng bộ phận ở tư thế W */
  function boxes(sc, W) { const part = partsOf(sc), out = {}; for (const j of sc.joints) { const p = part.get(j), q = M.m4pos(W[j]); const b = out[p] || (out[p] = { min: q.slice(), max: q.slice(), c: [0, 0, 0], n: 0 }); for (let i = 0; i < 3; i++) { b.min[i] = Math.min(b.min[i], q[i]); b.max[i] = Math.max(b.max[i], q[i]); b.c[i] += q[i]; } b.n++; }
    for (const p in out) out[p].c = M.scl(out[p].c, 1 / out[p].n); return out; }
  function boxLines(b, col, pad = 0) { const a = b.min.map(v => v - pad), z = b.max.map(v => v + pad); const C = [[a[0], a[1], a[2]], [z[0], a[1], a[2]], [z[0], z[1], a[2]], [a[0], z[1], a[2]], [a[0], a[1], z[2]], [z[0], a[1], z[2]], [z[0], z[1], z[2]], [a[0], z[1], z[2]]];
    const E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]; return E.map(([i, k]) => [[...C[i], ...col], [...C[k], ...col]]); }
  /* định nghĩa bộ phận: xuất / nhập theo tên */
  function exportDef(sc) { const part = partsOf(sc); const o = {}; for (const j of sc.joints) o[sc.nodes[j].name] = part.get(j); return { version: 1, parts: o }; }
  function importDef(sc, def) { const names = new Set(sc.joints.map(j => sc.nodes[j].name)); sc.partOverride = {}; let n = 0; for (const [k, v] of Object.entries(def.parts || {})) if (names.has(k) && LIST.includes(v)) { sc.partOverride[k] = v; n++; } apply(sc); return n; }
  function assign(sc, j, p, withKids = true) { sc.partOverride = sc.partOverride || {}; const go = x => { sc.partOverride[sc.nodes[x].name] = p; if (withKids) sc.nodes[x].children.forEach(c => { if (sc.joints.includes(c)) go(c); }); }; go(j); apply(sc); }
  /* ---------- nhóm kiểm thử P ---------- */
  async function runTests(rows, row) { const A = window.BVHAPP; const qd = (a, b) => Math.min(M.len(a.map((v, i) => v - b[i])), M.len(a.map((v, i) => v + b[i])));
    const symOK = sc => { const pt = classify(sc).part; const c = p => sc.joints.filter(j => pt.get(j) === p).length; const sideBad = sc.joints.filter(j => { const s = SK.sideOf(sc.nodes[j].name), p = pt.get(j); return s && /_[LR]$/.test(p) && p.slice(-1) !== s; }).length;
      return { ok: c('arm_L') === c('arm_R') && c('leg_L') === c('leg_R') && c('arm_L') > 0 && c('leg_L') > 0 && c('head') > 0 && sideBad === 0, txt: LIST.map(p => NAME[p] + ' ' + c(p)).join(' · '), sideBad }; };
    // 1. nhân vật chuẩn
    const monk = A.monkScene ? A.monkScene() : null; if (monk) { const pt = classify(monk).part, R = SK.roles(monk); const s = symOK(monk);
      rows.push(row('P', 'Hòa thượng: đủ 5 vùng, trái/phải cân, mọi xương có bộ phận, đầu/hông đúng chỗ', s.ok && pt.size === monk.joints.length && pt.get(R.head) === 'head' && pt.get(R.hips) === 'torso' ? 'PASS' : 'FAIL', s.txt));
      const st = stats(monk); const cov = LIST.reduce((a, p) => a + st[p].vertShare, 0); rows.push(row('P', 'Hòa thượng: mọi đỉnh mesh thuộc 1 bộ phận; đầu chibi ≥ 12% đỉnh', Math.abs(cov - 1) < 1e-9 && st.head.vertShare >= 0.12 ? 'PASS' : 'FAIL', `đầu ${(st.head.vertShare * 100).toFixed(1)}% · phủ ${(cov * 100).toFixed(1)}%`));
      const asym = Math.abs(st.leg_L.vertShare - st.leg_R.vertShare); rows.push(row('P', 'Hòa thượng: weight chân trái / phải cân (phát hiện lệch vạt áo)', asym < 0.03 ? 'PASS' : 'WARN', `${(st.leg_L.vertShare * 100).toFixed(1)}% / ${(st.leg_R.vertShare * 100).toFixed(1)}%`, 'lệch > 3% = áo bị gắn lệch về một chân'));
      const ac = {}; for (const a of monk.anims) ac[a.name] = activity(monk, a); const w = ac.Walk, r = ac.Run, k = ac.ToanPhongCuoc_FBX;
      rows.push(row('P', 'Độ hoạt động: đi/chạy chân > đầu & thân; bài quyền tay hoạt động mạnh', w && r && k && w.leg_L.speed > w.head.speed && r.leg_L.speed > r.torso.speed && k.arm_L.speed > 10 ? 'PASS' : 'FAIL', w ? `Walk chân ${w.leg_L.speed.toFixed(0)} / đầu ${w.head.speed.toFixed(0)} °/s · quyền tay ${k ? k.arm_L.speed.toFixed(0) : '?'} °/s` : '—'));
      // ghép / đóng băng / phóng đại / soi gương
      const Wk = monk.anims.find(a => a.name === 'Walk'), Kf = monk.anims.find(a => a.name === 'ToanPhongCuoc_FBX'); const mx = mix(monk, Wk, Kf, ['arm']); let eA = 0, eL = 0;
      for (let f = 0; f < mx.n; f++) { const p = POSE.sample(monk, mx, f), qa = POSE.sample(monk, Kf, f % Kf.n), qw = POSE.sample(monk, Wk, f); for (const j of jointsIn(monk, ['arm'])) eA = Math.max(eA, qd(p.r[j], qa.r[j])); for (const j of jointsIn(monk, ['leg'])) eL = Math.max(eL, qd(p.r[j], qw.r[j])); }
      rows.push(row('P', 'Ghép clip theo bộ phận: tay từ bài quyền, chân giữ clip đi', eA < 1e-5 && eL < 1e-5 ? 'PASS' : 'FAIL', `tay ${eA.toExponential(1)} · chân ${eL.toExponential(1)}`, mx.name));
      const fz = cloneAnim(Wk); freeze(monk, fz, ['head']); let ef = 0; const p0 = POSE.sample(monk, fz, 0); for (let f = 1; f < fz.n; f++) { const p = POSE.sample(monk, fz, f); for (const j of jointsIn(monk, ['head'])) ef = Math.max(ef, qd(p.r[j], p0.r[j])); }
      rows.push(row('P', 'Đóng băng đầu: đầu đứng yên cả clip, phần khác giữ nguyên', ef < 1e-6 ? 'PASS' : 'FAIL', ef.toExponential(1)));
      const a1 = cloneAnim(Wk); amplify(monk, a1, ['arm'], 1); let e1 = 0; for (let f = 0; f < a1.n; f++) { const p = POSE.sample(monk, a1, f), q = POSE.sample(monk, Wk, f); for (const j of jointsIn(monk, ['arm'])) e1 = Math.max(e1, qd(p.r[j], q.r[j])); }
      const a2 = cloneAnim(Wk); amplify(monk, a2, ['arm'], 1.6); const sp0 = activity(monk, Wk).arm_L.speed, sp2 = activity(monk, a2).arm_L.speed;
      rows.push(row('P', 'Phóng đại biên độ: ×1 không đổi, ×1,6 tay vung mạnh hơn', e1 < 1e-4 && sp2 > sp0 * 1.3 ? 'PASS' : 'FAIL', `×1: ${e1.toExponential(1)} · tay ${sp0.toFixed(0)} → ${sp2.toFixed(0)} °/s`));
      const sm = cloneAnim(Kf); const j0 = activity(monk, sm).arm_L.jerk; smooth(monk, sm, ['arm'], 2); const j1 = activity(monk, sm).arm_L.jerk;
      rows.push(row('P', 'Làm mượt riêng vùng tay: rung giảm', j1 < j0 * 0.8 ? 'PASS' : 'FAIL', `${j0.toFixed(0)} → ${j1.toFixed(0)} °/s²`));
      const mr = cloneAnim(Wk); mirrorSide(monk, mr, 'arm', 'L', { phase: 0.5 }); const am = activity(monk, mr); rows.push(row('P', 'Soi gương tay trái → phải lệch ½ nhịp: hai tay cùng độ hoạt động', Math.abs(am.arm_L.speed - am.arm_R.speed) < 0.1 * am.arm_L.speed + 1 ? 'PASS' : 'FAIL', `${am.arm_L.speed.toFixed(1)} / ${am.arm_R.speed.toFixed(1)} °/s`));
      const def = exportDef(monk), m2 = A.monkScene(); importDef(m2, JSON.parse(JSON.stringify(def))); const same = m2.joints.every(j => partsOf(m2).get(j) === def.parts[m2.nodes[j].name]);
      assign(m2, R.hand_L, 'extra'); rows.push(row('P', 'Định nghĩa bộ phận xuất/nhập + gán tay (kèm xương con)', same && partsOf(m2).get(R.hand_L) === 'extra' && partsOf(m2).get(m2.nodes[R.hand_L].children.find(c => m2.joints.includes(c))) === 'extra' ? 'PASS' : 'FAIL', Object.keys(def.parts).length + ' xương'));
      // viewport: ẩn đầu + tô màu
      if (typeof VIEW !== 'undefined' && typeof CAP !== 'undefined') { const it = await VIEW.add(monk, {}); try { const r = CAP.withCam(() => { VIEW.pose(it, null, 0); VIEW.setView('front'); VIEW.frameAll(it); VIEW.cam.dist *= 1.3; apply(monk); const full = CAP.mask(it); setHidden(monk, ['head']); const nh = CAP.mask(it); setHidden(monk, []);
            let on = 0; for (const v of full.m) on += v; let on2 = 0; for (const v of nh.m) on2 += v; const c0 = VIEW.drawWith({ only: [it], grid: false, skeleton: false, overlays: false, read: true }); VIEW.opts.partColor = true; const c1 = VIEW.drawWith({ only: [it], grid: false, skeleton: false, overlays: false, read: true }); VIEW.opts.partColor = false;
            let diff = 0; for (let i = 0; i < c0.px.length; i += 4) if (Math.abs(c0.px[i] - c1.px[i]) + Math.abs(c0.px[i + 1] - c1.px[i + 1]) > 30) diff++; return { iou: CAP.iou(full, nh), share: 1 - on2 / on, diff: diff / (c0.px.length / 4) }; });
          rows.push(row('P', 'Viewport: ẩn đầu làm mất đúng phần đầu (bóng còn lại < 90%)', r.iou < 0.9 && r.share > 0.1 ? 'PASS' : 'FAIL', `IoU ${(r.iou * 100).toFixed(1)}% · đầu ${(r.share * 100).toFixed(1)}% bóng`));
          rows.push(row('P', 'Viewport: tô màu theo bộ phận đổi màu điểm ảnh', r.diff > 0.02 ? 'PASS' : 'FAIL', (r.diff * 100).toFixed(1) + '% điểm ảnh')); } finally { VIEW.remove(it); } } }
    // 2. preset rig dựng sẵn + chibi + module phụ kiện
    const pres = Object.keys(SK.PRESETS); const bad = []; for (const k of pres) { const sc = SK.buildSkeleton(k, 1.78, false); const s = symOK(sc); if (!s.ok) bad.push(k + ': ' + s.txt); }
    rows.push(row('P', `Preset xương (${pres.length}: Mixamo, Tripo, Unreal, BVH…): phân vùng đối xứng, không lẫn trái/phải`, bad.length ? 'FAIL' : 'PASS', `${pres.length - bad.length}/${pres.length}`, bad.join('; ')));
    { const p = RIG.defaults('chibi3'); p.fingers = true; p.tail = 4; p.ears = true; const sc = RIG.build(p, 'tripo', true); const pt = classify(sc).part; const tail = sc.joints.filter(j => /tail/i.test(sc.nodes[j].name)), ears = sc.joints.filter(j => /ear/i.test(sc.nodes[j].name) && !/forearm/i.test(sc.nodes[j].name));
      rows.push(row('P', 'Chibi Tripo có đuôi + tai: đuôi → phụ kiện, tai → đầu, ngón → tay', tail.length && tail.every(j => pt.get(j) === 'extra') && ears.every(j => pt.get(j) === 'head') && symOK(sc).ok ? 'PASS' : 'FAIL', `đuôi ${tail.length} · tai ${ears.length} · ${symOK(sc).txt}`)); }
    // 3. rig tên lạ: đổi tên toàn bộ xương → phân theo hình học
    { const ref = SK.buildSkeleton('mixamo', 1.78, false); const pr = classify(ref).part; const sc = SK.buildSkeleton('mixamo', 1.78, false); sc.joints.forEach((j, i) => { sc.nodes[j].name = 'b' + i; }); sc.roleMap = {}; delete sc._roles;
      const pg = classify(sc).part; const agree = sc.joints.filter(j => pg.get(j) === pr.get(j)).length / sc.joints.length; rows.push(row('P', 'Rig tên lạ (b0, b1…): phân vùng theo vai trò tự đoán / hình học khớp bản có tên', agree >= 0.8 ? 'PASS' : agree >= 0.6 ? 'WARN' : 'FAIL', (agree * 100).toFixed(0) + '%')); }
    // 4. rò weight: tiêm lỗi → phát hiện → sửa
    { const sc = SK.buildSkeleton('mixamo', 1.78, true); const R = SK.roles(sc); const n0 = leaks(sc).count; const m = sc.meshes[0]; const { part: vp } = vertexParts(sc, m); const kArm = sc.joints.indexOf(R.lowerarm_R); let inj = 0;
      for (let v = 0; v < vp.length && inj < 20; v++) if (LIST[vp[v]] === 'leg_L') { m.jnt[v * 4 + 3] = kArm; m.wgt[v * 4 + 3] = 0.3; const s = m.wgt[v * 4] + m.wgt[v * 4 + 1] + m.wgt[v * 4 + 2] + 0.3; for (let c = 0; c < 4; c++) m.wgt[v * 4 + c] /= s; inj++; }
      const n1 = leaks(sc).count; const fx = fixLeaks(sc); const n2 = leaks(sc).count; let ws = 0; for (let v = 0; v < m.wgt.length / 4; v++) ws = Math.max(ws, Math.abs(m.wgt[v * 4] + m.wgt[v * 4 + 1] + m.wgt[v * 4 + 2] + m.wgt[v * 4 + 3] - 1));
      rows.push(row('P', 'Rò weight chân trái ← tay phải: tiêm 20 đỉnh → bắt được → sửa sạch, weight đủ 1', n1 - n0 >= 20 && n2 === 0 && ws < 1e-5 ? 'PASS' : 'FAIL', `${n0} → ${n1} → ${n2}`, `sửa ${fx} đỉnh`)); }
    if (monk) { const n = leaks(monk).count; rows.push(row('P', 'Hòa thượng: rò weight giữa bộ phận cấm (tay↔chân, trái↔phải, đầu↔chân)', n === 0 ? 'PASS' : 'WARN', n + ' đỉnh', 'nút “Sửa rò weight” gỡ được')); }
  }
  return { runTests, LIST, REGION, REGIONS, NAME, COL, classify, apply, partsOf, bonesOf, setHidden, isolate, vertexParts, stats, leaks, fixLeaks, FORBID, jointsIn, cloneAnim, mix, freeze, amplify, smooth, mirrorSide, activity, boxes, boxLines, exportDef, importDef, assign };
})();
if (window.BVHAPP) window.BVHAPP.PARTS = PARTS;
