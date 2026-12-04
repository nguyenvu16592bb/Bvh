"use strict";
/* ===================================================================================
   15_posex.js — IK / FK MỞ RỘNG
   • Giới hạn khớp người (độ, theo khung hình học xương: X gập, Y xoắn, Z dạng/khép) — áp khi kéo FK / IK, kẹp cả clip, báo vi phạm.
   • Động lực phụ (đuôi, tóc, tai, tràng hạt, vạt áo…): lò xo Verlet bám theo chuyển động, trọng lực, giữ độ dài → nướng vào clip.
   • Trọng tâm (COM) theo khối lượng đoạn chi (hoặc theo mesh), đa giác chống đỡ của bàn chân, báo thăng bằng.
   • Thư viện tư thế: lưu / áp / xuất JSON; tư thế dựng sẵn theo IK (T-pose, A-pose, buông tay, chắp tay, khoanh tay, giơ 2 tay, chống nạnh, ngồi thiền, chào, chạy).
   • Chuyển tiếp: nội suy A → B có easing, pha trộn tư thế.
   =================================================================================== */
const POSEX = (() => {
  /* [xMin, xMax, yMin, yMax, zMin, zMax] (độ) — X: gập (+ = đưa đầu xương về phía trước), Y: xoắn quanh xương, Z: nghiêng ngang */
  const LIMITS = {
    hips: null, spine: [-30, 45, -35, 35, -30, 30], chest: [-25, 40, -30, 30, -25, 25], neck: [-45, 50, -60, 60, -35, 35], head: [-40, 45, -70, 70, -35, 35],
    shoulder_L: [-20, 25, -20, 20, -25, 30], shoulder_R: [-20, 25, -20, 20, -30, 25],
    upperarm_L: [-80, 160, -90, 90, -100, 100], upperarm_R: [-80, 160, -90, 90, -100, 100],
    lowerarm_L: [-5, 150, -90, 90, -8, 8], lowerarm_R: [-5, 150, -90, 90, -8, 8],
    hand_L: [-75, 75, -25, 25, -35, 35], hand_R: [-75, 75, -25, 25, -35, 35],
    upperleg_L: [-35, 130, -45, 45, -50, 50], upperleg_R: [-35, 130, -45, 45, -50, 50],
    lowerleg_L: [-155, 5, -10, 10, -6, 6], lowerleg_R: [-155, 5, -10, 10, -6, 6],
    foot_L: [-50, 45, -20, 20, -30, 30], foot_R: [-50, 45, -20, 20, -30, 30], toe_L: [-40, 60, -5, 5, -10, 10], toe_R: [-40, 60, -5, 5, -10, 10] };
  const roleOfJ = sc => { const R = SK.roles(sc), m = new Map(); for (const [r, j] of Object.entries(R)) m.set(j, r); return m; };
  const limitOf = (sc, j, rm) => { const nm = sc.nodes[j].name; if (sc.limits && sc.limits[nm] !== undefined) return sc.limits[nm]; const r = (rm || roleOfJ(sc)).get(j); return r ? LIMITS[r] || null : null; };
  /* Euler (XYZ, độ) của xoay cục bộ so với nghỉ, biểu diễn trong khung xương */
  function boneEuler(sc, p, j) { const f = CTRL.frames(sc).map.get(j); if (!f) return [0, 0, 0]; const Rrel = M.q2m3(M.qmul(M.qconj(sc.nodes[j].r), p.r[j]));
    // khung xương ở không gian cục bộ của khớp (nghỉ) B; ở không gian cha: Rrest·B — xoay tương đối nằm trong không gian cha sau Rrest
    const Rr = M.q2m3(sc.nodes[j].r), F = M.m3mul(Rr, f.B); return M.m3ToEuler(M.m3mul(M.m3mul(M.m3T(F), M.m3mul(Rr, M.m3mul(Rrel, M.m3T(Rr)))), F), 'XYZ'); }
  function setBoneEuler(sc, p, j, e) { const f = CTRL.frames(sc).map.get(j); if (!f) return; const Rr = M.q2m3(sc.nodes[j].r), F = M.m3mul(Rr, f.B);
    const Rp = M.m3mul(M.m3mul(F, M.eulerToM3('XYZ', e)), M.m3T(F)); const Rrel = M.m3mul(M.m3T(Rr), M.m3mul(Rp, Rr)); let q = M.qmul(sc.nodes[j].r, M.m32q(Rrel)); if (M.qdot(q, p.r[j]) < 0) q = q.map(v => -v); p.r[j] = q; }
  /* kẹp 1 khớp; trả về số độ đã kẹp */
  function clampJoint(sc, p, j, rm, soft = 0) { const L = limitOf(sc, j, rm); if (!L) return 0; const e = boneEuler(sc, p, j); let moved = 0;
    const c = e.map((v, i) => { const lo = L[i * 2], hi = L[i * 2 + 1]; const nv = M.clamp(v, lo, hi); moved += Math.abs(nv - v); return nv; }); if (moved > 1e-6) setBoneEuler(sc, p, j, c); return moved; }
  function clampPose(sc, p, joints) { const rm = roleOfJ(sc); let tot = 0, n = 0; for (const j of joints || sc.joints) { const d = clampJoint(sc, p, j, rm); if (d > 1e-6) { tot += d; n++; } } return { joints: n, deg: tot }; }
  function checkClip(sc, anim) { const rm = roleOfJ(sc), rows = new Map(); for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k);
      for (const j of sc.joints) { const L = limitOf(sc, j, rm); if (!L) continue; const e = boneEuler(sc, p, j); let ex = 0; e.forEach((v, i) => { ex = Math.max(ex, L[i * 2] - v, v - L[i * 2 + 1]); }); if (ex > 0.5) { const r = rows.get(j) || { frames: 0, max: 0 }; r.frames++; r.max = Math.max(r.max, ex); rows.set(j, r); } } }
    return [...rows].map(([j, r]) => ({ j, name: sc.nodes[j].name, ...r })).sort((a, b) => b.max - a.max); }
  function clampClip(sc, anim) { let n = 0; for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); const r = clampPose(sc, p); if (r.joints) { POSE.writeFrame(anim, k, p); n += r.joints; } } return n; }

  /* ---------- động lực phụ ---------- */
  const DYNRE = /(tail|hair|ponytail|bead|skirt|cloth|cape|sleeve|ribbon|chain|dyn|(?:^|[^a-z])ear(?![a-z])|Ear(?![a-z]))/i;
  function autoChains(sc) { const js = new Set(sc.joints), out = []; const seen = new Set();
    for (const j of sc.joints) { const n = sc.nodes[j].name; if (!DYNRE.test(n) || seen.has(j)) continue; const p = sc.nodes[j].parent;
      if (p != null && js.has(p) && DYNRE.test(sc.nodes[p].name)) continue;   // không phải gốc chuỗi
      const ch = [j]; let c = j; for (;;) { const k = sc.nodes[c].children.filter(x => js.has(x)); if (k.length !== 1) break; c = k[0]; ch.push(c); } ch.forEach(x => seen.add(x)); if (ch.length >= 2) out.push(ch); }
    return out; }
  function chainFrom(sc, j) { const js = new Set(sc.joints), ch = [j]; let c = j; for (;;) { const k = sc.nodes[c].children.filter(x => js.has(x)); if (!k.length) break; c = k[0]; ch.push(c); } return ch; }
  /* nướng động lực: o {stiff 0..1 (bám tư thế hoạt hình), damp, gravity (H/s²), iters, warm (lượt chạy trước để ổn định vòng lặp)} */
  function simulate(sc, anim, chains, o = {}) { const stiff = o.stiff ?? 0.15, damp = o.damp ?? 0.12, grav = (o.gravity ?? 1.5) * (SK.height(sc).h || 1), dt = 1 / (anim.fps || 30), warm = o.warm ?? 1;
    if (!chains.length) return 0; const st = chains.map(() => null); let written = 0;
    for (let pass = 0; pass <= warm; pass++) for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); let W = POSE.world(p);
        chains.forEach((ch, ci) => { const tgt = ch.map(j => M.m4pos(W[j])); const L = []; for (let i = 0; i < ch.length - 1; i++) L.push(M.dist(tgt[i], tgt[i + 1]));
          let S = st[ci]; if (!S) { S = st[ci] = { x: tgt.map(v => v.slice()), v: tgt.map(() => [0, 0, 0]) }; }
          S.x[0] = tgt[0]; for (let i = 1; i < ch.length; i++) { const prev = S.x[i].slice(); let x = M.add(S.x[i], M.scl(S.v[i], 1 - damp)); x = M.add(x, [0, -grav * dt * dt, 0]); x = M.add(x, M.scl(M.sub(tgt[i], x), stiff)); S.x[i] = x; S.v[i] = M.sub(x, prev); }
          for (let it = 0; it < (o.iters ?? 3); it++) for (let i = 1; i < ch.length; i++) { const d = M.sub(S.x[i], S.x[i - 1]), l = M.len(d) || 1e-9; S.x[i] = M.add(S.x[i - 1], M.scl(d, L[i - 1] / l)); }
          if (pass === warm) { for (let i = 0; i < ch.length - 1; i++) { W = POSE.world(p); const a = M.m4pos(W[ch[i]]), b = M.m4pos(W[ch[i + 1]]); const q = M.qbetween(M.sub(b, a), M.sub(S.x[i + 1], a)); POSE.setWorldRot(p, ch[i], M.m3mul(M.q2m3(q), M.m4rot3(W[ch[i]])), W); } } });
        if (pass === warm) { POSE.writeFrame(anim, k, p, chains.flat()); written++; } }
    return written; }

  /* ---------- trọng tâm ---------- */
  const MASS = { head: 0.081, neck: 0.012, chest: 0.2, spine: 0.15, hips: 0.135, upperarm: 0.028, lowerarm: 0.016, hand: 0.006, upperleg: 0.1, lowerleg: 0.0465, foot: 0.0145 };
  function com(sc, W, headScale = 1) { const R = SK.roles(sc); let m = 0, c = [0, 0, 0]; const seg = (r, w) => { const j = R[r]; if (j == null) return; const ch = CTRL.mainChild(sc, j, SK.worldRest(sc)); const a = M.m4pos(W[j]), b = ch != null ? M.m4pos(W[ch]) : a; c = M.add(c, M.scl(M.lerp3(a, b, 0.45), w)); m += w; };
    for (const [k, w] of Object.entries(MASS)) { if (['upperarm', 'lowerarm', 'hand', 'upperleg', 'lowerleg', 'foot'].includes(k)) { seg(k + '_L', w); seg(k + '_R', w); } else seg(k, k === 'head' ? w * headScale : w); }
    return m > 0 ? M.scl(c, 1 / m) : null; }
  /* đa giác chống đỡ: điểm cổ chân / ngón chân sát đất */
  function support(sc, W, tol) { const R = SK.roles(sc), H = SK.height(sc).h || 1, g = SK.height(sc).lo; tol = tol ?? 0.08 * H; const pts = [];
    for (const r of ['foot_L', 'foot_R', 'toe_L', 'toe_R']) { const j = R[r]; if (j == null) continue; const p = M.m4pos(W[j]); if (p[1] - g < tol) { pts.push([p[0], p[2]]); const ch = CTRL.mainChild(sc, j, SK.worldRest(sc)); if (ch != null) { const q = M.m4pos(W[ch]); if (q[1] - g < tol) { pts.push([q[0], q[2]]); if (/^foot/.test(r)) pts.push([p[0] - (q[0] - p[0]) * 0.5, p[2] - (q[2] - p[2]) * 0.5]); } } } }
    return hull(pts); }
  function hull(P) { if (P.length < 3) return P; const s = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = [];
    for (const p of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } for (const p of s.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1)); }
  function inside(poly, q, margin = 0) { if (!poly.length) return false; if (poly.length < 3) { const d = poly.length === 1 ? Math.hypot(q[0] - poly[0][0], q[1] - poly[0][1]) : segD(q, poly[0], poly[1]); return d <= margin; }
    let ins = true; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) < -margin * Math.hypot(b[0] - a[0], b[1] - a[1])) ins = false; } return ins; }
  const segD = (q, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = M.clamp(((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy); };

  /* ---------- tư thế dựng sẵn (IK, hợp mọi tỉ lệ kể cả chibi) ---------- */
  const PRESETS = { tpose: 'T-pose', apose: 'A-pose (45°)', down: 'Buông tay', namaste: 'Chắp tay (hòa thượng)', fold: 'Khoanh tay', up: 'Giơ 2 tay', hips: 'Chống nạnh', meditate: 'Ngồi thiền', bow: 'Cúi chào', wave: 'Vẫy tay', run: 'Dáng chạy', fight: 'Thủ thế' };
  function presetPose(sc, key, base) { const p = base ? POSE.clone(base) : POSE.fromRest(sc), R = SK.roles(sc); const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F)), up = [0, 1, 0];
    const W0 = () => POSE.world(p), P = (W, r) => M.m4pos(W[R[r]]); const H = SK.height(sc).h || 1;
    const armLen = s => { const W = W0(); return M.dist(P(W, 'upperarm_' + s), P(W, 'lowerarm_' + s)) + M.dist(P(W, 'lowerarm_' + s), P(W, 'hand_' + s)); };
    const legLen = s => { const W = W0(); return M.dist(P(W, 'upperleg_' + s), P(W, 'lowerleg_' + s)) + M.dist(P(W, 'lowerleg_' + s), P(W, 'foot_' + s)); };
    const ik = (s, limb, T, pole) => { const ch = POSE.chainsOf(sc)[limb + s]; if (!ch) return; POSE.twoBone(p, ...ch.joints, T, pole, { keepEnd: false }); };
    const armDir = (s, down, fwd = 0) => { if (R['upperarm_' + s] == null) return; const W = W0(), A = P(W, 'upperarm_' + s), sg = s === 'L' ? 1 : -1; const d = M.norm(M.add(M.add(M.scl(lat, sg * Math.cos(down * M.D2R)), M.scl(up, -Math.sin(down * M.D2R))), M.scl(F, fwd)));
      ik(s, 'arm', M.add(A, M.scl(d, armLen(s) * 0.995)), M.add(P(W, 'lowerarm_' + s), M.scl(F, -0.3 * H))); };
    const both = f => ['L', 'R'].forEach(s => f(s, s === 'L' ? 1 : -1));
    const rot = (r, ax, deg) => { if (R[r] != null) POSE.rotateWorld(p, R[r], ax, deg * M.D2R); };
    if (key === 'tpose') both(s => armDir(s, 0)); else if (key === 'apose') both(s => armDir(s, 45)); else if (key === 'down') both(s => armDir(s, 82, 0.05)); else if (key === 'up') both(s => armDir(s, -80, 0.1));
    else if (key === 'namaste' || key === 'fold' || key === 'hips' || key === 'fight' || key === 'wave') { const W = W0(); const chest = R.chest != null ? P(W, 'chest') : P(W, 'spine'); const sp = R.neck != null ? P(W, 'neck') : chest;
      both((s, sg) => { const A = P(W, 'upperarm_' + s), L = armLen(s); let T, pole;
        if (key === 'namaste') { const base = M.lerp3(chest, sp, 0.4); const fw = Math.min(0.55 * L, 0.18 * H) + 0.04 * H; const reach = L * 0.97, dA = M.sub(base, A); const lat2 = M.dot(dA, lat) ** 2 + (M.dot(dA, up)) ** 2; const fwMax = Math.sqrt(Math.max(reach * reach - lat2, 0)) - M.dot(dA, F); T = M.add(M.add(base, M.scl(F, Math.max(Math.min(fw, fwMax), 0.02 * H))), M.scl(lat, sg * 0.012 * H)); pole = M.add(A, M.add(M.scl(lat, sg * L), M.scl(up, -L))); }
        else if (key === 'fold') { T = M.add(M.add(chest, M.scl(F, 0.08 * H)), M.scl(lat, -sg * 0.6 * L)); T[1] = chest[1] - 0.03 * H; pole = M.add(A, M.add(M.scl(F, L), M.scl(up, -L))); }
        else if (key === 'hips') { const hp = P(W, 'hips'); T = M.add(hp, M.add(M.scl(lat, sg * 0.75 * M.dist(A, chest)), M.scl(up, 0.03 * H))); pole = M.add(A, M.add(M.scl(lat, sg * 2 * L), M.scl(F, -0.4 * L))); }
        else if (key === 'fight') { T = M.add(M.lerp3(chest, sp, 0.6), M.add(M.scl(F, 0.6 * L), M.scl(lat, sg * (s === 'L' ? 0.25 : 0.05) * L))); pole = M.add(A, M.add(M.scl(up, -L), M.scl(lat, sg * L))); }
        else if (key === 'wave') { if (s === 'R') { T = M.add(A, M.add(M.scl(up, 0.75 * L), M.scl(lat, -0.45 * L))); pole = M.add(A, M.scl(lat, -2 * L)); } else { armDir(s, 82, 0.05); return; } }
        ik(s, 'arm', T, pole); });
      if (key === 'fight') { both((s, sg) => { const Wn = W0(); const hp = P(Wn, 'upperleg_' + s); const L = legLen(s); ik(s, 'leg', M.add(hp, M.add(M.scl(up, -0.92 * L), M.add(M.scl(F, sg * 0.18 * L), M.scl(lat, sg * 0.25 * L)))), M.add(hp, M.scl(F, 2 * L))); }); } }
    else if (key === 'bow') { rot('spine', lat, 25); rot('chest', lat, 15); rot('neck', lat, 10); both(s => armDir(s, 80, 0.15)); }
    else if (key === 'run') { both((s, sg) => { const W = W0(), A = P(W, 'upperarm_' + s), L = armLen(s); ik(s, 'arm', M.add(A, M.add(M.scl(up, -0.55 * L), M.add(M.scl(F, sg * 0.45 * L), M.scl(lat, sg * 0.15 * L)))), M.add(A, M.add(M.scl(F, -2 * L), M.scl(up, -L)))); });
      both((s, sg) => { const W = W0(), hp = P(W, 'upperleg_' + s), L = legLen(s); ik(s, 'leg', M.add(hp, M.add(M.scl(up, -0.85 * L), M.scl(F, -sg * 0.35 * L))), M.add(hp, M.scl(F, 2 * L))); }); rot('spine', lat, 10); }
    else if (key === 'meditate') { const W = W0(), hp0 = P(W, 'hips'), g = SK.height(sc).lo; const sit = (P(W, 'upperleg_L')[1] - g) * 0.72; const hipsT = M.sub(hp0, [0, sit, 0]); POSE.setWorldPos(p, R.hips, hipsT);
      both((s, sg) => { const W2 = W0(), hp = P(W2, 'upperleg_' + s), L = legLen(s); const T = [hp[0] - sg * 0.25 * L * lat[0] + F[0] * 0.55 * L, g + 0.05 * H, hp[2] - sg * 0.25 * L * lat[2] + F[2] * 0.55 * L];
        ik(s, 'leg', T, M.add(hp, M.add(M.scl(lat, sg * 2 * L), M.scl(up, 0.5 * L)))); });
      both((s, sg) => { const W3 = W0(), A = P(W3, 'upperarm_' + s), knee = P(W3, 'lowerleg_' + s); const L = armLen(s); const T = M.add(M.lerp3(knee, P(W3, 'hips'), 0.35), M.scl(up, 0.06 * H));
        ik(s, 'arm', M.dist(A, T) > L ? M.add(A, M.scl(M.norm(M.sub(T, A)), L * 0.99)) : T, M.add(A, M.add(M.scl(lat, sg * L), M.scl(F, -0.3 * L)))); }); }
    return p; }
  /* chuyển tiếp: ghi các frame giữa a..b bằng slerp từ tư thế a sang b (easing: linear | smooth | in | out) */
  function inbetween(sc, anim, a, b, ease = 'smooth', joints) { if (b <= a + 1) return 0; const pa = POSE.sample(sc, anim, a), pb = POSE.sample(sc, anim, b); const js = joints || sc.joints;
    const e = t => ease === 'linear' ? t : ease === 'in' ? t * t : ease === 'out' ? 1 - (1 - t) * (1 - t) : t * t * (3 - 2 * t);
    for (let k = a + 1; k < b; k++) { const t = e((k - a) / (b - a)); const p = POSE.clone(pa); for (const j of js) { p.r[j] = M.qslerp(pa.r[j], pb.r[j], t); p.t[j] = M.lerp3(pa.t[j], pb.t[j], t); } POSE.writeFrame(anim, k, p, js); }
    return b - a - 1; }
  function blendPose(pa, pb, t, joints) { const p = POSE.clone(pa); for (const j of joints || pa.sc.joints) { p.r[j] = M.qslerp(pa.r[j], pb.r[j], t); p.t[j] = M.lerp3(pa.t[j], pb.t[j], t); } return p; }
  return { LIMITS, limitOf, boneEuler, setBoneEuler, clampJoint, clampPose, checkClip, clampClip, autoChains, chainFrom, simulate, MASS, com, support, inside, hull, PRESETS, presetPose, inbetween, blendPose };
})();
