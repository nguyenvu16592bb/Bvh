"use strict";
/* ===================================================================================
   12_pose.js — HỆ TƯ THẾ IK / FK
   pose = { sc, r[node] (quat cục bộ), t[node] (dời cục bộ) } — mọi thao tác làm trên pose rồi ghi vào frame của clip.
   FK: đặt / xoay xương theo trục thế giới hoặc cục bộ, Euler cục bộ so với tư thế nghỉ.
   IK: 2 xương giải tích (tay / chân, có cực khuỷu / gối, giữ hướng bàn tay / chân), FABRIK và CCD cho chuỗi dài
       (cột sống, đuôi, tóc…), nhìn theo (đầu), dời gốc. Lớp IK sống: chuỗi bật IK + trộn FK↔IK, ghim đích, nướng (bake) → FK.
   Phạm vi áp dụng sửa: chỉ frame này · mềm ±N frame · cả clip (lớp bù); hoàn tác / làm lại; gương; chép / dán tư thế.
   =================================================================================== */
const POSE = (() => {
  const fromRest = sc => ({ sc, r: sc.nodes.map(n => n.r.slice()), t: sc.nodes.map(n => n.t.slice()) });
  const clone = p => ({ sc: p.sc, r: p.r.map(q => q.slice()), t: p.t.map(v => v.slice()) });
  /* lấy tư thế ở frame f (số thực → nội suy slerp / tuyến tính) */
  function sample(sc, anim, f) {
    const p = fromRest(sc); if (!anim) return p; const k0 = Math.max(0, Math.min(anim.n - 1, Math.floor(f))), k1 = Math.min(k0 + 1, anim.n - 1), u = M.clamp(f - k0, 0, 1);
    for (const [j, tr] of anim.tracks) { if (j >= sc.nodes.length) continue;
      if (tr.r) { const a = Array.from(tr.r.subarray(k0 * 4, k0 * 4 + 4)); p.r[j] = u > 1e-4 && k1 !== k0 ? M.qslerp(a, Array.from(tr.r.subarray(k1 * 4, k1 * 4 + 4)), u) : a; }
      if (tr.t) p.t[j] = [0, 1, 2].map(c => tr.t[k0 * 3 + c] * (1 - u) + tr.t[k1 * 3 + c] * u); }
    return p;
  }
  function world(p) { const sc = p.sc, W = new Array(sc.nodes.length);
    const f = i => { if (W[i]) return W[i]; const n = sc.nodes[i]; const L = SK.localMat(n, p.r[i], p.t[i]); W[i] = n.parent == null ? L : M.m4mul(f(n.parent), L); return W[i]; };
    sc.nodes.forEach((_, i) => f(i)); return W; }
  const rotOf = (W, j) => M.m4rot3(W[j]);
  const posOf = (W, j) => M.m4pos(W[j]);
  /* đặt xoay thế giới của xương j (giữ q liên tục với giá trị cũ) */
  function setWorldRot(p, j, Rw, W) { W = W || world(p); const n = p.sc.nodes[j]; const Rp = n.parent != null ? M.m4rot3(W[n.parent]) : M.m3I();
    let Rl = M.m3mul(M.m3T(Rp), Rw); if (n.preRot) Rl = M.m3mul(M.m3T(n.preRot), Rl); let q = M.m32q(Rl); if (M.qdot(q, p.r[j]) < 0) q = q.map(v => -v); p.r[j] = q; }
  function rotateWorld(p, j, axis, ang, W) { W = W || world(p); setWorldRot(p, j, M.m3mul(M.axisAngle(axis, ang), M.m4rot3(W[j])), W); }
  function setWorldPos(p, j, pos, W) { W = W || world(p); const n = p.sc.nodes[j]; const Wp = n.parent != null ? W[n.parent] : M.m4I(); p.t[j] = M.m4pt(M.m4inv(Wp), pos); }
  /* hướng nhìn của nhân vật lúc nghỉ (+Z với rig dựng sẵn) */
  function frontOf(sc) { const R = SK.roles(sc), W = SK.worldRest(sc); if (R.upperleg_L == null || R.upperleg_R == null) return [0, 0, 1];
    const l = M.sub(M.m4pos(W[R.upperleg_L]), M.m4pos(W[R.upperleg_R])); return M.norm(M.cross(M.norm([l[0], 0, l[2]]), [0, 1, 0])); }
  /* Euler cục bộ (độ, thứ tự XYZ) so với xoay nghỉ */
  function localEuler(p, j) { const q = M.qmul(M.qconj(p.sc.nodes[j].r), p.r[j]); return M.m3ToEuler(M.q2m3(q), 'XYZ'); }
  function setLocalEuler(p, j, e) { p.r[j] = M.qmul(p.sc.nodes[j].r, M.m32q(M.eulerToM3('XYZ', e))); }

  /* ---------------- clip ---------------- */
  function ensureTrack(anim, sc, j, withT = false) { let tr = anim.tracks.get(j); if (!tr) { tr = {}; anim.tracks.set(j, tr); }
    if (!tr.r) { tr.r = new Float32Array(anim.n * 4); for (let k = 0; k < anim.n; k++) tr.r.set(sc.nodes[j].r, k * 4); }
    if (withT && !tr.t) { tr.t = new Float32Array(anim.n * 3); for (let k = 0; k < anim.n; k++) tr.t.set(sc.nodes[j].t, k * 3); } return tr; }
  function restAnim(sc, n = 60, fps = 30, name = 'Pose') { const anim = { name, fps, n, tracks: new Map() }; const R = SK.roles(sc);
    for (const j of sc.joints) ensureTrack(anim, sc, j, j === R.hips); return anim; }
  const moved = (p, j) => { const a = p.t[j], b = p.sc.nodes[j].t; return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 1e-7; };
  function writeFrame(anim, k, p, joints) { const sc = p.sc; joints = joints || sc.joints; const R = SK.roles(sc);
    for (const j of joints) { const tr = anim.tracks.get(j); const needT = (tr && tr.t) || j === R.hips || moved(p, j); const T = ensureTrack(anim, sc, j, needT);
      let q = p.r[j]; if (k > 0) { const prev = Array.from(T.r.subarray((k - 1) * 4, k * 4)); if (M.qdot(q, prev) < 0) q = q.map(v => -v); } T.r.set(q, k * 4); if (T.t) T.t.set(p.t[j], k * 3); } }
  /* lan sửa đổi (pose0 → pose1 tại frame k) sang các frame khác: mode 'frame' | 'soft' (±radius) | 'all' (lớp bù) */
  function propagate(anim, k, p0, p1, joints, mode = 'frame', radius = 6) {
    if (mode === 'frame') return 0; let touched = 0;
    for (const j of joints) { const dq = M.qmul(p1.r[j], M.qconj(p0.r[j])), dt = M.sub(p1.t[j], p0.t[j]); const hasR = M.qangle(p0.r[j], p1.r[j]) > 1e-7, hasT = M.len(dt) > 1e-9; if (!hasR && !hasT) continue;
      const tr = ensureTrack(anim, p1.sc, j, hasT);
      for (let kk = 0; kk < anim.n; kk++) { if (kk === k) continue; const w = mode === 'all' ? 1 : M.smooth01(1 - Math.abs(kk - k) / (radius + 1)); if (w <= 0) continue;
        if (hasR) { const q = Array.from(tr.r.subarray(kk * 4, kk * 4 + 4)); tr.r.set(M.qslerp(q, M.qmul(dq, q), w), kk * 4); }
        if (hasT && tr.t) for (let c = 0; c < 3; c++) tr.t[kk * 3 + c] += dt[c] * w; touched++; } }
    for (const j of joints) { const tr = anim.tracks.get(j); if (tr && tr.r) for (let kk = 1; kk < anim.n; kk++) { let d = 0; for (let c = 0; c < 4; c++) d += tr.r[kk * 4 + c] * tr.r[(kk - 1) * 4 + c]; if (d < 0) for (let c = 0; c < 4; c++) tr.r[kk * 4 + c] *= -1; } }
    return touched; }
  /* hoàn tác: chụp lại track */
  const snapshot = (anim, joints) => new Map(joints.map(j => { const tr = anim.tracks.get(j); return [j, tr ? { r: tr.r ? tr.r.slice() : null, t: tr.t ? tr.t.slice() : null } : null]; }));
  function restore(anim, snap) { for (const [j, s] of snap) { if (!s) { anim.tracks.delete(j); continue; } const tr = anim.tracks.get(j) || {}; tr.r = s.r ? s.r.slice() : undefined; tr.t = s.t ? s.t.slice() : undefined; if (!tr.r) delete tr.r; if (!tr.t) delete tr.t; anim.tracks.set(j, tr); } }

  /* ---------------- IK ---------------- */
  /* 2 xương giải tích: a (vai/háng) → b (khuỷu/gối) → c (cổ tay/chân), đích T, cực P (điểm khuỷu/gối hướng tới) */
  function twoBone(p, a, b, c, T, P, o = {}) {
    let W = world(p); const A = posOf(W, a), B = posOf(W, b), C = posOf(W, c); const l1 = M.dist(A, B), l2 = M.dist(B, C); const Rc0 = M.m4rot3(W[c]);
    let d = M.dist(A, T); if (d < 1e-7) return { reached: false, err: 0 }; const u = M.norm(M.sub(T, A));
    const dc = M.clamp(d, Math.abs(l1 - l2) + 1e-6, (l1 + l2) * (o.maxReach ?? 0.99999)); const reach = d <= (l1 + l2) * (o.maxReach ?? 0.99999) + 1e-9;
    let pole = P ? M.sub(P, A) : M.sub(B, A); pole = M.sub(pole, M.scl(u, M.dot(pole, u)));
    if (M.len(pole) < 1e-6) { pole = M.sub(B, A); pole = M.sub(pole, M.scl(u, M.dot(pole, u))); } if (M.len(pole) < 1e-6) pole = Math.abs(u[1]) < 0.9 ? M.cross(u, [0, 1, 0]) : M.cross(u, [1, 0, 0]);
    pole = M.norm(pole); if (o.twist) pole = M.m3v(M.axisAngle(u, o.twist * M.D2R), pole);
    const x = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc), h = Math.sqrt(Math.max(l1 * l1 - x * x, 0)); const K = M.add(M.add(A, M.scl(u, x)), M.scl(pole, h)), Tc = M.add(A, M.scl(u, dc));
    // xương trên: hướng A→B ⇒ A→K, rồi xoắn để mặt phẳng gập chứa cực
    const Ra = M.m4rot3(W[a]); let R1 = M.m3mul(M.q2m3(M.qbetween(M.sub(B, A), M.sub(K, A))), Ra);
    setWorldRot(p, a, R1, W); W = world(p);
    const K2 = posOf(W, b), C2 = posOf(W, c); const Rb = M.m4rot3(W[b]); setWorldRot(p, b, M.m3mul(M.q2m3(M.qbetween(M.sub(C2, K2), M.sub(Tc, K2))), Rb), W);
    if (o.keepEnd) { W = world(p); setWorldRot(p, c, Rc0, W); }
    W = world(p); return { reached: reach, err: M.dist(posOf(W, c), T), K, W };
  }
  /* FABRIK: chain = [j0..jn] (jn = đầu mút), đích T; xoay từng xương để hướng khớp tới vị trí mới */
  function fabrik(p, chain, T, o = {}) {
    let W = world(p); const P = chain.map(j => posOf(W, j)), L = []; for (let i = 0; i < chain.length - 1; i++) L.push(M.dist(P[i], P[i + 1]));
    const tot = L.reduce((a, b) => a + b, 0), root = P[0].slice(); const tol = o.tol ?? 1e-5 * (tot || 1); let it = 0;
    if (M.dist(root, T) >= tot) { const u = M.norm(M.sub(T, root)); for (let i = 1; i < P.length; i++) P[i] = M.add(P[i - 1], M.scl(u, L[i - 1])); }
    else for (it = 0; it < (o.iters ?? 30); it++) { P[P.length - 1] = T.slice();
      for (let i = P.length - 2; i >= 0; i--) P[i] = M.add(P[i + 1], M.scl(M.norm(M.sub(P[i], P[i + 1])), L[i]));
      P[0] = root.slice(); for (let i = 1; i < P.length; i++) P[i] = M.add(P[i - 1], M.scl(M.norm(M.sub(P[i], P[i - 1])), L[i - 1]));
      if (M.dist(P[P.length - 1], T) < tol) break; }
    const Rend = M.m4rot3(W[chain[chain.length - 1]]);
    for (let i = 0; i < chain.length - 1; i++) { W = world(p); const a = posOf(W, chain[i]), b = posOf(W, chain[i + 1]); const q = M.qbetween(M.sub(b, a), M.sub(P[i + 1], a));
      setWorldRot(p, chain[i], M.m3mul(M.q2m3(q), M.m4rot3(W[chain[i]])), W); }
    if (o.keepEnd) setWorldRot(p, chain[chain.length - 1], Rend);
    W = world(p); return { iters: it, err: M.dist(posOf(W, chain[chain.length - 1]), T), W };
  }
  /* CCD: xoay lần lượt từ khớp gần đầu mút về gốc */
  function ccd(p, chain, T, o = {}) { const end = chain[chain.length - 1]; let W = world(p), it = 0; const tol = o.tol ?? 1e-4;
    for (it = 0; it < (o.iters ?? 40); it++) { for (let i = chain.length - 2; i >= 0; i--) { W = world(p); const j = chain[i], J = posOf(W, j), E = posOf(W, end);
        const q = M.qbetween(M.sub(E, J), M.sub(T, J)); const ang = 2 * Math.acos(M.clamp(q[3], -1, 1)), lim = (o.maxStep ?? 40) * M.D2R; const qq = ang > lim ? M.qslerp([0, 0, 0, 1], q, lim / ang) : q;
        setWorldRot(p, j, M.m3mul(M.q2m3(qq), M.m4rot3(W[j])), W); }
      W = world(p); if (M.dist(posOf(W, end), T) < tol) break; }
    return { iters: it, err: M.dist(posOf(world(p), end), T) }; }
  /* nhìn theo: xoay xương j để hướng "trước" (lúc nghỉ) chỉ tới T; weight 0..1 */
  function lookAt(p, j, T, weight = 1, fwd0 = null) { const W = world(p), W0 = SK.worldRest(p.sc); const F = fwd0 || frontOf(p.sc);
    const Rw = M.m4rot3(W[j]), R0 = M.m4rot3(W0[j]); const cur = M.m3v(M.m3mul(Rw, M.m3T(R0)), F); const q = M.qslerp([0, 0, 0, 1], M.qbetween(cur, M.sub(T, posOf(W, j))), weight);
    setWorldRot(p, j, M.m3mul(M.q2m3(q), Rw), W); }
  /* chuỗi IK chuẩn theo vai trò */
  function chainsOf(sc) { const R = SK.roles(sc), out = {};
    for (const s of ['L', 'R']) { if (R['upperarm_' + s] != null && R['lowerarm_' + s] != null && R['hand_' + s] != null) out['arm' + s] = { label: 'Tay ' + (s === 'L' ? 'trái' : 'phải'), type: 'two', joints: [R['upperarm_' + s], R['lowerarm_' + s], R['hand_' + s]], bend: 'back' };
      if (R['upperleg_' + s] != null && R['lowerleg_' + s] != null && R['foot_' + s] != null) out['leg' + s] = { label: 'Chân ' + (s === 'L' ? 'trái' : 'phải'), type: 'two', joints: [R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s]], bend: 'front' }; }
    if (R.head != null && R.hips != null) { const ch = []; let j = R.head; while (j != null && j !== R.hips) { ch.unshift(j); j = sc.nodes[j].parent; } if (ch.length >= 2) out.spine = { label: 'Cột sống → đầu', type: 'fabrik', joints: ch }; }
    if (R.head != null) out.look = { label: 'Đầu nhìn theo', type: 'look', joints: [R.head] };
    return out; }
  /* chuỗi tuỳ ý: từ j lên n cha */
  function chainUp(sc, j, n) { const ch = [j]; const jset = new Set(sc.joints); let p = sc.nodes[j].parent; while (p != null && ch.length < n + 1) { if (jset.has(p)) ch.unshift(p); p = sc.nodes[p].parent; } return ch; }
  /* điểm cực mặc định của chi 2 xương (trước khuỷu/gối) */
  function poleOf(W, ch, sc) { const [a, b, c] = ch.joints; const A = posOf(W, a), B = posOf(W, b), C = posOf(W, c); const u = M.norm(M.sub(C, A));
    let d = M.sub(B, M.add(A, M.scl(u, M.dot(M.sub(B, A), u)))); const L = M.dist(A, B) + M.dist(B, C);
    if (M.len(d) < 0.02 * L) { const F = frontOf(sc); d = ch.bend === 'front' ? F : M.scl(F, -1); }
    return M.add(B, M.scl(M.norm(d), L * 0.6)); }
  /* giải 1 chuỗi theo kiểu */
  function solveChain(p, ch, T, P, o = {}) { if (ch.type === 'two') return twoBone(p, ...ch.joints, T, P, o); if (ch.type === 'look') { lookAt(p, ch.joints[0], T, o.weight ?? 1); return { err: 0 }; }
    return (o.solver === 'ccd' ? ccd : fabrik)(p, ch.joints, T, o); }

  /* ---------------- lớp IK sống: chain {key, type, joints, target, pole, blend, on} ---------------- */
  function evalLayer(sc, anim, f, layer, base) { const p = base || sample(sc, anim, f); if (!layer || !layer.some(c => c.on && c.blend > 0)) return p;
    for (const c of layer) { if (!c.on || c.blend <= 0 || !c.target) continue; const p0 = clone(p); solveChain(p, c, c.target, c.pole, { keepEnd: c.keepEnd, solver: c.solver });
      if (c.blend < 1) for (const j of c.joints) p.r[j] = M.qslerp(p0.r[j], p.r[j], c.blend); }
    return p; }
  function bakeLayer(sc, anim, layer) { let n = 0; const js = [...new Set(layer.filter(c => c.on).flatMap(c => c.joints))]; if (!js.length) return 0;
    for (let k = 0; k < anim.n; k++) { const p = evalLayer(sc, anim, k, layer); writeFrame(anim, k, p, js); n++; } return n; }

  /* ---------------- gương / chép dán ---------------- */
  function mirrorPose(p) { const sc = p.sc, W = world(p), W0 = SK.worldRest(sc), R = SK.roles(sc); const mm = RIG.mirrorMap(sc);
    const F = frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F)); const S = [1 - 2 * lat[0] * lat[0], -2 * lat[0] * lat[1], -2 * lat[0] * lat[2], -2 * lat[1] * lat[0], 1 - 2 * lat[1] * lat[1], -2 * lat[1] * lat[2], -2 * lat[2] * lat[0], -2 * lat[2] * lat[1], 1 - 2 * lat[2] * lat[2]];
    const tgt = new Map(); sc.joints.forEach((j, k) => { const D = M.m3mul(M.m4rot3(W[j]), M.m3T(M.m4rot3(W0[j]))); const j2 = sc.joints[mm[k]]; tgt.set(j2, M.m3mul(M.m3mul(M.m3mul(S, D), S), M.m4rot3(W0[j2]))); });
    const out = clone(p); for (const j of SK.order(sc)) if (tgt.has(j)) setWorldRot(out, j, tgt.get(j));
    if (R.hips != null) { const hp = posOf(W, R.hips), h0 = posOf(W0, R.hips); const d = M.sub(hp, h0); const dm = M.sub(d, M.scl(lat, 2 * M.dot(d, lat))); setWorldPos(out, R.hips, M.add(h0, dm)); }
    return out; }
  const copyPose = p => { const o = {}; p.sc.joints.forEach(j => { o[p.sc.nodes[j].name] = { r: p.r[j].slice(), t: p.t[j].slice() }; }); return o; };
  function pastePose(p, clip, joints) { let n = 0; for (const j of joints || p.sc.joints) { const c = clip[p.sc.nodes[j].name]; if (!c) continue; p.r[j] = c.r.slice(); if (moved({ sc: p.sc, t: { [j]: c.t } }, j)) p.t[j] = c.t.slice(); n++; } return n; }
  return { fromRest, clone, sample, world, setWorldRot, rotateWorld, setWorldPos, frontOf, localEuler, setLocalEuler, ensureTrack, restAnim, writeFrame, propagate, snapshot, restore,
    twoBone, fabrik, ccd, lookAt, chainsOf, chainUp, poleOf, solveChain, evalLayer, bakeLayer, mirrorPose, copyPose, pastePose, posOf };
})();
