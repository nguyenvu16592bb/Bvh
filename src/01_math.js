"use strict";
/* ===================================================================================
   01_math.js — toán 3D: vec3, quaternion [x,y,z,w], mat3 (hàng), mat4 (cột, như glTF)
   =================================================================================== */
const M = (() => {
  const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const norm = a => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; };
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const mid = (a, b) => lerp3(a, b, 0.5);
  const dist = (a, b) => len(sub(a, b));
  // ---- mat3 (mảng 9 phần tử, theo hàng): m[r*3+c]
  const m3I = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const m3mul = (a, b) => { const r = new Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return r; };
  const m3T = a => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
  const m3v = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  const m3cols = (a, b, c) => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
  const axisAngle = (ax, ang) => { const a = norm(ax), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c, [x, y, z] = a;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c]; };
  // ---- quaternion
  const qI = () => [0, 0, 0, 1];
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const qconj = q => [-q[0], -q[1], -q[2], q[3]];
  const qnorm = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
  const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const qrot = (q, v) => { const u = [q[0], q[1], q[2]], s = q[3]; const t = scl(cross(u, v), 2);
    return add(add(v, scl(t, s)), cross(u, t)); };
  const qaxis = (ax, ang) => { const a = norm(ax), s = Math.sin(ang / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(ang / 2)]; };
  const qslerp = (a, b, t) => { let d = qdot(a, b); let bb = b; if (d < 0) { d = -d; bb = [-b[0], -b[1], -b[2], -b[3]]; }
    if (d > 0.9995) return qnorm([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t]);
    const th = Math.acos(Math.min(1, d)), s = Math.sin(th), w1 = Math.sin((1 - t) * th) / s, w2 = Math.sin(t * th) / s;
    return [a[0] * w1 + bb[0] * w2, a[1] * w1 + bb[1] * w2, a[2] * w1 + bb[2] * w2, a[3] * w1 + bb[3] * w2]; };
  /* góc giữa 2 quaternion: 2·atan2(|v|, |w|) của a⁻¹·b — chính xác cả khi góc rất nhỏ (acos mất độ chính xác gần 1) */
  const qangle = (a, b) => { const d = qmul(qconj(a), b); return 2 * Math.atan2(Math.hypot(d[0], d[1], d[2]), Math.abs(d[3])); };
  const q2m3 = q => { const [x, y, z, w] = q;
    return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]; };
  const m32q = m => { const tr = m[0] + m[4] + m[8]; let x, y, z, w;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = 0.25 * s; x = (m[7] - m[5]) / s; y = (m[2] - m[6]) / s; z = (m[3] - m[1]) / s; }
    else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; w = (m[7] - m[5]) / s; x = 0.25 * s; y = (m[1] + m[3]) / s; z = (m[2] + m[6]) / s; }
    else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; w = (m[2] - m[6]) / s; x = (m[1] + m[3]) / s; y = 0.25 * s; z = (m[5] + m[7]) / s; }
    else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; w = (m[3] - m[1]) / s; x = (m[2] + m[6]) / s; y = (m[5] + m[7]) / s; z = 0.25 * s; }
    return qnorm([x, y, z, w]); };
  const qcont = Q => { for (let i = 1; i < Q.length; i++) if (qdot(Q[i], Q[i - 1]) < 0) Q[i] = Q[i].map(v => -v); return Q; };
  /* Phép xoay nhỏ nhất đưa vectơ a về b */
  const qbetween = (a, b) => { a = norm(a); b = norm(b); const d = dot(a, b);
    if (d < -0.999999) { let ax = cross([1, 0, 0], a); if (len(ax) < 1e-6) ax = cross([0, 1, 0], a); return qaxis(ax, Math.PI); }
    const c = cross(a, b); return qnorm([c[0], c[1], c[2], 1 + d]); };
  /* frame2/aim: R sao cho R·d0 ∥ d1 và R·p0 nằm trong mặt phẳng (d1, p1) — xoay "không xoắn" theo hướng + cực */
  const frame2 = (d, p) => { d = norm(d); let pp = sub(p, scl(d, dot(p, d))); if (len(pp) < 1e-9) pp = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    pp = norm(sub(pp, scl(d, dot(pp, d)))); return m3cols(d, pp, cross(d, pp)); };
  const aim = (d0, p0, d1, p1) => m3mul(frame2(d1, p1), m3T(frame2(d0, p0)));
  // ---- Euler (độ). FBX "XYZ" = áp X trước rồi Y rồi Z → R = Rz·Ry·Rx ; BVH "ZXY" (kênh Z X Y) → R = Rz·Rx·Ry
  const Rx = a => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
  const Ry = a => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
  const Rz = a => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const eulerToM3 = (order, deg) => { // order: chuỗi kênh như BVH ("ZXY") — ma trận = tích theo thứ tự kênh
    let m = m3I(); for (let i = 0; i < order.length; i++) { const a = deg[i] * D2R; m = m3mul(m, order[i] === 'X' ? Rx(a) : order[i] === 'Y' ? Ry(a) : Rz(a)); } return m; };
  const m3ToEuler = (m, order) => { // trả [a1,a2,a3] theo thứ tự kênh, R = R_o1·R_o2·R_o3
    const g = (r, c) => m[r * 3 + c]; const cl = x => Math.max(-1, Math.min(1, x));
    switch (order) {
      case 'ZXY': { const x = Math.asin(cl(g(2, 1))); let z, y; if (Math.abs(g(2, 1)) < 0.9999999) { z = Math.atan2(-g(0, 1), g(1, 1)); y = Math.atan2(-g(2, 0), g(2, 2)); } else { z = Math.atan2(g(1, 0), g(0, 0)); y = 0; } return [z * R2D, x * R2D, y * R2D]; }
      case 'ZYX': { const y = Math.asin(cl(-g(2, 0))); let z, x; if (Math.abs(g(2, 0)) < 0.9999999) { z = Math.atan2(g(1, 0), g(0, 0)); x = Math.atan2(g(2, 1), g(2, 2)); } else { z = Math.atan2(-g(0, 1), g(1, 1)); x = 0; } return [z * R2D, y * R2D, x * R2D]; }
      case 'XYZ': { const y = Math.asin(cl(g(0, 2))); let x, z; if (Math.abs(g(0, 2)) < 0.9999999) { x = Math.atan2(-g(1, 2), g(2, 2)); z = Math.atan2(-g(0, 1), g(0, 0)); } else { x = Math.atan2(g(2, 1), g(1, 1)); z = 0; } return [x * R2D, y * R2D, z * R2D]; }
      case 'YXZ': { const x = Math.asin(cl(-g(1, 2))); let y, z; if (Math.abs(g(1, 2)) < 0.9999999) { y = Math.atan2(g(0, 2), g(2, 2)); z = Math.atan2(g(1, 0), g(1, 1)); } else { y = Math.atan2(-g(2, 0), g(0, 0)); z = 0; } return [y * R2D, x * R2D, z * R2D]; }
      default: throw new Error('thứ tự Euler chưa hỗ trợ: ' + order);
    }
  };
  /* FBX Lcl Rotation (RotationOrder 0 = eEulerXYZ): R = Rz(z)·Ry(y)·Rx(x) — trả [x,y,z] độ */
  const m3ToFbxXYZ = m => { const e = m3ToEuler(m, 'ZYX'); return [e[2], e[1], e[0]]; };
  const fbxXYZToM3 = e => m3mul(m3mul(Rz(e[2] * D2R), Ry(e[1] * D2R)), Rx(e[0] * D2R));
  /* nối Euler liền mạch giữa các frame (tránh nhảy ±360°) */
  const unwrapEuler = (prev, e) => e.map((v, i) => { if (!prev) return v; let d = v - prev[i]; while (d > 180) { v -= 360; d -= 360; } while (d < -180) { v += 360; d += 360; } return v; });
  // ---- mat4 (cột: m[c*4+r]) như glTF
  const m4I = () => { const m = new Float64Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
  const m4mul = (a, b) => { const r = new Float64Array(16);
    for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + rr] * b[c * 4 + k]; r[c * 4 + rr] = s; } return r; };
  const m4trs = (t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) => { const R = q2m3(q), m = new Float64Array(16);
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] = R[r * 3 + c] * s[c];
    m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1; return m; };
  const m4inv = m => { const inv = new Float64Array(16), a = m;
    inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
    inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
    inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
    inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
    inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
    inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
    inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
    inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
    inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
    inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
    inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
    inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
    inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
    inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
    inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
    inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
    let det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12]; if (Math.abs(det) < 1e-20) det = 1e-20; det = 1 / det;
    for (let i = 0; i < 16; i++) inv[i] *= det; return inv; };
  const m4pos = m => [m[12], m[13], m[14]];
  const m4rot3 = m => { // phần xoay trực chuẩn hoá (bỏ scale) → mat3 theo hàng
    const c0 = norm([m[0], m[1], m[2]]); let c1 = [m[4], m[5], m[6]]; c1 = norm(sub(c1, scl(c0, dot(c1, c0)))); const c2 = cross(c0, c1);
    return m3cols(c0, c1, c2); };
  const m4pt = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
  const m4dir = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]];
  const m4decompose = m => { const sx = len([m[0], m[1], m[2]]), sy = len([m[4], m[5], m[6]]), sz = len([m[8], m[9], m[10]]);
    const R = [m[0] / sx, m[4] / sy, m[8] / sz, m[1] / sx, m[5] / sy, m[9] / sz, m[2] / sx, m[6] / sy, m[10] / sz];
    return { t: [m[12], m[13], m[14]], q: m32q(R), s: [sx, sy, sz] }; };
  const m4persp = (fovy, asp, n, f) => { const t = 1 / Math.tan(fovy / 2), m = new Float64Array(16);
    m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f); return m; };
  const m4look = (eye, tgt, up) => { const z = norm(sub(eye, tgt)), x = norm(cross(up, z)), y = cross(z, x), m = new Float64Array(16);
    m[0] = x[0]; m[4] = x[1]; m[8] = x[2]; m[1] = y[0]; m[5] = y[1]; m[9] = y[2]; m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
    m[12] = -dot(x, eye); m[13] = -dot(y, eye); m[14] = -dot(z, eye); m[15] = 1; return m; };
  const median = a => { const b = Array.from(a).filter(Number.isFinite).sort((x, y) => x - y); if (!b.length) return 0; const h = b.length >> 1; return b.length % 2 ? b[h] : 0.5 * (b[h - 1] + b[h]); };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  return { v3, add, sub, scl, dot, cross, len, norm, lerp3, mid, dist, m3I, m3mul, m3T, m3v, m3cols, axisAngle, qI, qmul, qconj, qnorm, qdot, qrot, qaxis,
    qslerp, qangle, q2m3, m32q, qcont, qbetween, frame2, aim, eulerToM3, m3ToEuler, m3ToFbxXYZ, fbxXYZToM3, unwrapEuler, Rx, Ry, Rz, D2R, R2D,
    m4I, m4mul, m4trs, m4inv, m4pos, m4rot3, m4pt, m4dir, m4decompose, m4persp, m4look, median, clamp, smooth01 };
})();
