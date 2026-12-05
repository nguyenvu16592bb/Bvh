"use strict";
/* ===================================================================================
   103_timeline.js — ANIMATION EDITOR (§9) · lõi toán, KHÔNG DOM
   Làm trên clip sẵn có của repo: anim = { name, fps, n, tracks: Map<j, {r: Float32Array(n*4), t: Float32Array(n*3)}> }
   (xem 10_pose.js POSE.sample / writeFrame / restAnim, 24_bvhexport.js slice/resample/mirror).

   • Keyframe thưa: track = { j, ch: 'r'|'t', keys: [{f, v, mode, inT, outT}] }
     v: quat [x,y,z,w] (ch 'r') hoặc vec3 (ch 't'); mode theo key TRÁI của đoạn.
     Tangents inT/outT: đạo hàm dv/df (mỗi frame) — dùng cho bezier/hermite.
   • Nội suy: Linear · Bezier (cubic, control từ tangent) · Hermite (cubic, tangent)
     · Ease In/Out · Smooth · Auto (Catmull-Rom). Kênh xoay dùng SQUAD (Shoemake)
     cho mọi mode cubic — chuẩn ngành cho quaternion, ghi rõ trong docs.
   • Clip: tạo/đổi tên/xoá/nhân bản. Marker: {f, label, color} trên anim.markers.
   • Layer: additive (delta so với tư thế nghỉ) hoặc override, có weight, nướng được.
   • Loop: đo sai số khép vòng (độ + mm hông) và khép vòng bằng crossfade cuối clip.
   • Copy/paste keyframe (clipboard trong bộ nhớ), mirror (qua POSE.mirrorPose),
     retime (co/giãn frame, tangent scale theo 1/factor), blend/crossfade 2 clip.
   • Transport thuần (frame, speed, loop, tick) để UI dùng hoặc test Node.

   Idle theo quy tắc dự án = đứng thở. Mọi clip sinh ở đây là procedural, ghi rõ.
   =================================================================================== */
const TIMELINE = (() => {
  const MODES = ['linear', 'bezier', 'hermite', 'easeIn', 'easeOut', 'smooth', 'auto'];
  const isQuatTrack = t => t.ch === 'r';

  /* ---------- tiện ích key ---------- */
  const cloneKey = k => ({ f: k.f, v: Array.isArray(k.v) ? k.v.slice() : k.v, mode: k.mode || 'auto',
    inT: k.inT == null ? null : (Array.isArray(k.inT) ? k.inT.slice() : k.inT),
    outT: k.outT == null ? null : (Array.isArray(k.outT) ? k.outT.slice() : k.outT) });
  const cloneKeys = ks => ks.map(cloneKey);
  const sortKeys = ks => ks.slice().sort((a, b) => a.f - b.f);
  const validateKeys = ks => {
    if (!Array.isArray(ks) || ks.length < 2) throw new Error('Cần ít nhất 2 keyframe');
    const s = sortKeys(ks);
    for (let i = 1; i < s.length; i++) if (s[i].f <= s[i - 1].f) throw new Error('Keyframe trùng frame: ' + s[i].f);
    return s;
  };
  /* tìm đoạn chứa f: trả [i, u, dt] với keys[i].f <= f <= keys[i+1].f */
  function segment(keys, f) {
    const ks = keys;
    if (f <= ks[0].f) return [0, 0, ks[1].f - ks[0].f];
    if (f >= ks[ks.length - 1].f) { const i = ks.length - 2; return [i, 1, ks[i + 1].f - ks[i].f]; }
    let lo = 0, hi = ks.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ks[m].f <= f) lo = m; else hi = m; }
    return [lo, (f - ks[lo].f) / (ks[lo + 1].f - ks[lo].f), ks[lo + 1].f - ks[lo].f];
  }
  const lerpN = (a, b, t) => a + (b - a) * t;
  const lerpV = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const ease = (mode, u) => mode === 'easeIn' ? u * u : mode === 'easeOut' ? 1 - (1 - u) * (1 - u) : u * u * (3 - 2 * u);

  /* ---------- tangents Catmull-Rom (auto) cho kênh scalar/vec ---------- */
  function autoTangents(keys) {
    const ks = sortKeys(keys).map(cloneKey);
    for (let i = 0; i < ks.length; i++) {
      const p = ks[Math.max(0, i - 1)], n = ks[Math.min(ks.length - 1, i + 1)];
      const dt = n.f - p.f;
      if (dt <= 0) { ks[i].inT = ks[i].outT = (Array.isArray(ks[i].v) ? ks[i].v.map(() => 0) : 0); continue; }
      const dv = Array.isArray(ks[i].v) ? n.v.map((v, c) => (v - p.v[c]) / dt) : (n.v - p.v) / dt;
      ks[i].inT = Array.isArray(dv) ? dv.slice() : dv;
      ks[i].outT = Array.isArray(dv) ? dv.slice() : dv;
    }
    return ks;
  }
  /* Hermite cubic với m0, m1 đã nhân dt (đạo hàm theo u). h00..h11 chuẩn. */
  function hermite(v0, v1, m0, m1, u) {
    const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u,
      h01 = -2 * u ** 3 + 3 * u ** 2, h11 = u ** 3 - u ** 2;
    if (Array.isArray(v0)) return v0.map((_, c) => h00 * v0[c] + h10 * m0[c] + h01 * v1[c] + h11 * m1[c]);
    return h00 * v0 + h10 * m0 + h01 * v1 + h11 * m1;
  }
  function bezier(v0, v1, c0, c1, u) {
    const w = 1 - u;
    if (Array.isArray(v0)) return v0.map((_, i) => w ** 3 * v0[i] + 3 * w * w * u * c0[i] + 3 * w * u * u * c1[i] + u ** 3 * v1[i]);
    return w ** 3 * v0 + 3 * w * w * u * c0 + 3 * w * u * u * c1 + u ** 3 * v1;
  }
  /* tangent của key (dv/df): ưu tiên tangent đã lưu, nếu không thì Catmull-Rom tại chỗ */
  function tangentAt(keys, i, which) {
    const k = keys[i];
    const saved = which === 'in' ? k.inT : k.outT;
    if (saved != null) return saved;
    const p = keys[Math.max(0, i - 1)], n = keys[Math.min(keys.length - 1, i + 1)];
    const dt = n.f - p.f;
    if (dt <= 0) return Array.isArray(k.v) ? k.v.map(() => 0) : 0;
    return Array.isArray(k.v) ? n.v.map((v, c) => (v - p.v[c]) / dt) : (n.v - p.v) / dt;
  }
  const scaleTan = (t, s) => t == null ? null : (Array.isArray(t) ? t.map(v => v * s) : t * s);

  /* ---------- nội suy kênh scalar / vec3 ---------- */
  function evalScalarKeys(keys, f) {
    const ks = validateKeys(keys);
    if (f <= ks[0].f) return Array.isArray(ks[0].v) ? ks[0].v.slice() : ks[0].v;
    if (f >= ks[ks.length - 1].f) { const l = ks[ks.length - 1]; return Array.isArray(l.v) ? l.v.slice() : l.v; }
    const [i, u, dt] = segment(ks, f);
    const k0 = ks[i], k1 = ks[i + 1], mode = k0.mode || 'auto';
    if (mode === 'linear') return Array.isArray(k0.v) ? lerpV(k0.v, k1.v, u) : lerpN(k0.v, k1.v, u);
    if (mode === 'easeIn' || mode === 'easeOut' || mode === 'smooth') {
      const e = ease(mode, u);
      return Array.isArray(k0.v) ? lerpV(k0.v, k1.v, e) : lerpN(k0.v, k1.v, e);
    }
    // bezier / hermite / auto: cubic Hermite; bezier đổi tangent → control point
    const m0 = tangentAt(ks, i, 'out'), m1 = tangentAt(ks, i + 1, 'in');
    if (mode === 'bezier') {
      const c0 = Array.isArray(k0.v) ? k0.v.map((v, c) => v + m0[c] * dt / 3) : k0.v + m0 * dt / 3;
      const c1 = Array.isArray(k1.v) ? k1.v.map((v, c) => v - m1[c] * dt / 3) : k1.v - m1 * dt / 3;
      return bezier(k0.v, k1.v, c0, c1, u);
    }
    const M0 = Array.isArray(m0) ? m0.map(v => v * dt) : m0 * dt;
    const M1 = Array.isArray(m1) ? m1.map(v => v * dt) : m1 * dt;
    return hermite(k0.v, k1.v, M0, M1, u);
  }

  /* ---------- quaternion: log/exp + SQUAD ---------- */
  const qlog = q => { const s = Math.hypot(q[0], q[1], q[2]); if (s < 1e-9) return [0, 0, 0];
    const a = Math.acos(M.clamp(q[3], -1, 1)) / s; return [q[0] * a, q[1] * a, q[2] * a]; };
  const qexp = v => { const a = Math.hypot(v[0], v[1], v[2]); if (a < 1e-9) return [0, 0, 0, 1];
    const s = Math.sin(a) / a; return [v[0] * s, v[1] * s, v[2] * s, Math.cos(a)]; };
  /* điểm kiểm soát trong SQUAD của key i (Shoemake): s_i = q_i · exp(-(log(q_i⁻¹q_{i+1}) + log(q_i⁻¹q_{i-1}))/4) */
  function squadCtrl(keys, i) {
    const q = keys[i].v;
    const qp = keys[Math.max(0, i - 1)].v, qn = keys[Math.min(keys.length - 1, i + 1)].v;
    const a = qlog(M.qmul(M.qconj(q), qn)), b = qlog(M.qmul(M.qconj(q), qp));
    const e = [-(a[0] + b[0]) / 4, -(a[1] + b[1]) / 4, -(a[2] + b[2]) / 4];
    return M.qmul(q, qexp(e));
  }
  const squad = (q0, s0, s1, q1, u) => {
    const a = M.qslerp(q0, q1, u), b = M.qslerp(s0, s1, u);
    return M.qslerp(a, b, 2 * u * (1 - u));
  };
  function evalQuatKeys(keys, f) {
    const ks = validateKeys(keys);
    if (f <= ks[0].f) return ks[0].v.slice();
    if (f >= ks[ks.length - 1].f) return ks[ks.length - 1].v.slice();
    const [i, u] = segment(ks, f);
    const k0 = ks[i], k1 = ks[i + 1], mode = k0.mode || 'auto';
    if (mode === 'linear') return M.qslerp(k0.v, k1.v, u);
    if (mode === 'easeIn' || mode === 'easeOut' || mode === 'smooth') return M.qslerp(k0.v, k1.v, ease(mode, u));
    // bezier / hermite / auto trên quaternion đều dùng SQUAD (chuẩn ngành)
    return squad(k0.v, squadCtrl(ks, i), squadCtrl(ks, i + 1), k1.v, u);
  }
  const evalKeys = (track, f) => isQuatTrack(track) ? evalQuatKeys(track.keys, f) : evalScalarKeys(track.keys, f);

  /* ---------- cầu nối dense clip <-> keyframe thưa ---------- */
  function extractKeys(anim, j, ch, tol) {
    const tr = anim.tracks.get(j);
    if (!tr || (ch === 'r' ? !tr.r : ch === 't' ? !tr.t : !tr.s)) return { j, ch, keys: [] };
    const tolR = tol != null ? tol : 1;        // độ
    const tolT = tol != null ? tol : 0.0005;   // m
    const tolS = tol != null ? tol : 0.001;    // tỉ lệ
    const keys = [];
    const getV = k => ch === 'r' ? Array.from(tr.r.subarray(k * 4, k * 4 + 4)) : ch === 't' ? Array.from(tr.t.subarray(k * 3, k * 3 + 3)) : Array.from(tr.s.subarray(k * 3, k * 3 + 3));
    keys.push({ f: 0, v: getV(0), mode: 'auto', inT: null, outT: null });
    let lastK = 0, lastV = getV(0);
    for (let k = 1; k < anim.n - 1; k++) {
      const v = getV(k);
      const d = ch === 'r' ? M.qangle(lastV, v) * M.R2D : M.dist(lastV, v);
      if (d > (ch === 'r' ? tolR : ch === 't' ? tolT : tolS)) { keys.push({ f: k, v, mode: 'auto', inT: null, outT: null }); lastK = k; lastV = v; }
    }
    if (lastK !== anim.n - 1) keys.push({ f: anim.n - 1, v: getV(anim.n - 1), mode: 'auto', inT: null, outT: null });
    return { j, ch, keys: autoTangents(keys) };
  }
  function applyKeys(anim, sc, track) {
    const { j, ch, keys } = track;
    if (!keys.length) return 0;
    const T = ch === 's' ? ensureScaleTrack(anim, sc, j) : POSE.ensureTrack(anim, sc, j, ch === 't');
    for (let k = 0; k < anim.n; k++) {
      const v = evalKeys(track, k);
      if (ch === 'r') T.r.set(M.qnorm(v), k * 4); else if (ch === 't') T.t.set(v, k * 3); else T.s.set(v, k * 3);
    }
    // giữ quaternion liên tục dọc track (không lật dấu)
    if (ch === 'r') for (let k = 1; k < anim.n; k++) {
      let d = 0; for (let c = 0; c < 4; c++) d += T.r[k * 4 + c] * T.r[(k - 1) * 4 + c];
      if (d < 0) for (let c = 0; c < 4; c++) T.r[k * 4 + c] *= -1;
    }
    return anim.n;
  }
  /* keyframe hiện tại của 1 xương: chụp tư thế ở frame f rồi ghi thành 1 key */
  function keyAt(sc, anim, j, ch, f, mode = 'auto') {
    const p = POSE.sample(sc, anim, f);
    let v;
    if (ch === 'r') v = p.r[j].slice();
    else if (ch === 't') v = p.t[j].slice();
    else { const tr = anim.tracks.get(j); const k = Math.max(0, Math.min(anim.n - 1, Math.round(f))); v = tr && tr.s ? Array.from(tr.s.subarray(k * 3, k * 3 + 3)) : [1, 1, 1]; }
    return { f: Math.round(f), v, mode, inT: null, outT: null };
  }

  /* ---------- thao tác keyframe ---------- */
  function insertKey(track, key) {
    const ks = sortKeys(track.keys);
    const i = ks.findIndex(k => k.f === key.f);
    if (i >= 0) ks[i] = cloneKey(key); else ks.push(cloneKey(key));
    track.keys = sortKeys(ks);
    return track.keys.length;
  }
  function deleteKeys(track, frames) {
    const set = new Set(frames.map(f => Math.round(f)));
    const before = track.keys.length;
    track.keys = track.keys.filter(k => !set.has(k.f));
    return before - track.keys.length;
  }
  function selectKeys(track, f0, f1) {
    return track.keys.filter(k => k.f >= f0 && k.f <= f1).map(cloneKey);
  }
  /* clipboard trong bộ nhớ (không dùng hệ thống): keys lưu frame tương đối so với f0 */
  let _clipboard = null;
  function copyKeys(track, f0, f1) {
    const ks = selectKeys(track, f0, f1);
    if (!ks.length) return null;
    _clipboard = { j: track.j, ch: track.ch, f0, keys: ks.map(k => ({ ...cloneKey(k), f: k.f - f0 })) };
    return _clipboard.keys.length;
  }
  function pasteKeys(track, atFrame) {
    if (!_clipboard) return 0;
    if (_clipboard.ch !== track.ch) throw new Error('Clipboard là kênh ' + _clipboard.ch + ', không dán vào kênh ' + track.ch);
    let n = 0;
    for (const k of _clipboard.keys) { insertKey(track, { ...cloneKey(k), f: k.f + atFrame }); n++; }
    return n;
  }
  const clipboardInfo = () => _clipboard ? { j: _clipboard.j, ch: _clipboard.ch, f0: _clipboard.f0, n: _clipboard.keys.length } : null;
  /* gương keyframe: key của xương j → key của xương đối xứng, tư thế gương thật qua POSE.mirrorPose */
  function mirrorKeys(sc, anim, track) {
    const mm = (typeof RIG !== 'undefined' && RIG.mirrorMap) ? RIG.mirrorMap(sc) : null;
    if (!mm) throw new Error('Cần module RIG (mirrorMap) để gương keyframe');
    const jIdx = sc.joints.indexOf(track.j);
    const j2 = sc.joints[mm[jIdx]];
    const out = { j: j2, ch: track.ch, keys: [] };
    for (const k of track.keys) {
      const p = POSE.mirrorPose(POSE.sample(sc, anim, k.f));
      out.keys.push({ f: k.f, v: track.ch === 'r' ? p.r[j2].slice() : p.t[j2].slice(), mode: k.mode, inT: null, outT: null });
    }
    out.keys = autoTangents(out.keys);
    return out;
  }
  /* retime: co/giãn key theo factor quanh pivot; tangent dv/df scale 1/factor */
  function retimeKeys(track, factor, pivot = 0) {
    if (!(factor > 0)) throw new Error('factor retime phải > 0');
    const ks = track.keys.map(k => {
      const nk = cloneKey(k);
      nk.f = Math.round(pivot + (k.f - pivot) * factor);
      nk.inT = scaleTan(k.inT, 1 / factor); nk.outT = scaleTan(k.outT, 1 / factor);
      return nk;
    });
    track.keys = sortKeys(ks);
    return track.keys;
  }
  /* retime cả clip: n mới = round((n-1)*factor)+1, lấy mẫu lại qua POSE.sample */
  function retimeAnim(sc, anim, factor) {
    if (!(factor > 0)) throw new Error('factor retime phải > 0');
    const n = Math.max(2, Math.round((anim.n - 1) * factor) + 1);
    const out = { name: anim.name, fps: anim.fps, n, tracks: new Map() };
    for (let k = 0; k < n; k++) { const f = k * (anim.n - 1) / (n - 1); POSE.writeFrame(out, k, POSE.sample(sc, anim, f), sc.joints); }
    return out;
  }
  const nextKeyFrame = (track, f) => { const k = track.keys.find(k => k.f > f); return k ? k.f : null; };
  const prevKeyFrame = (track, f) => { let r = null; for (const k of track.keys) { if (k.f < f) r = k.f; else break; } return r; };

  /* ---------- clip: tạo / đổi tên / xoá / nhân bản ---------- */
  function cloneAnim(a, name) {
    const tracks = new Map();
    for (const [j, t] of a.tracks) tracks.set(j, { r: t.r ? Float32Array.from(t.r) : null, t: t.t ? Float32Array.from(t.t) : null, s: t.s ? Float32Array.from(t.s) : null });
    return { ...a, name: name || a.name, tracks, markers: (a.markers || []).map(m => ({ ...m })) };
  }
  function createClip(sc, name, n = 60, fps = 30) {
    const clean = String(name || 'Clip').replace(/[^\w\- ]+/g, '_').trim() || 'Clip';
    let nm = clean, i = 2;
    while ((sc.anims || []).some(a => a.name === nm)) nm = clean + ' ' + (i++);
    const anim = POSE.restAnim(sc, n, fps, nm);
    sc.anims = sc.anims || []; sc.anims.push(anim);
    return ensureMeta(anim);
  }
  function renameClip(anim, name) {
    const nm = String(name || '').trim();
    if (!nm) throw new Error('Tên clip rỗng');
    anim.name = nm; return anim;
  }
  function deleteClip(sc, nameOrAnim) {
    const name = typeof nameOrAnim === 'string' ? nameOrAnim : nameOrAnim.name;
    const i = (sc.anims || []).findIndex(a => a.name === name);
    if (i < 0) return false;
    sc.anims.splice(i, 1); return true;
  }
  function duplicateClip(sc, anim, newName) {
    const c = cloneAnim(anim, newName || (anim.name + ' copy'));
    delete c.id; ensureMeta(c); // clip mới có ID riêng (8.1)
    sc.anims = sc.anims || []; sc.anims.push(c);
    return c;
  }
  const listClips = sc => (sc.anims || []).map(a => ({ name: a.name, fps: a.fps, n: a.n, frames: a.n, dur: a.n / a.fps, tracks: a.tracks.size }));

  /* ---------- frame markers ---------- */
  function addMarker(anim, f, label = '', color = '#f5a623') {
    anim.markers = anim.markers || [];
    const m = { f: Math.max(0, Math.min(anim.n - 1, Math.round(f))), label: String(label || ''), color };
    const i = anim.markers.findIndex(x => x.f === m.f);
    if (i >= 0) anim.markers[i] = m; else anim.markers.push(m);
    anim.markers.sort((a, b) => a.f - b.f);
    return m;
  }
  function removeMarker(anim, f) {
    if (!anim.markers) return false;
    const i = anim.markers.findIndex(x => x.f === Math.round(f));
    if (i < 0) return false; anim.markers.splice(i, 1); return true;
  }
  const listMarkers = anim => (anim.markers || []).slice();

  /* ---------- motion layer ---------- */
  function createLayer(name, mode = 'additive', weight = 1, mask = 'all') {
    if (!['additive', 'override'].includes(mode)) throw new Error('mode layer phải là additive hoặc override');
    if (mask !== 'all' && !(Array.isArray(mask) ? mask.every(m => MASKS[m]) : MASKS[mask])) throw new Error('mask layer không hợp lệ: ' + mask);
    return { name: String(name || 'Layer'), mode, weight: Math.max(0, Math.min(1, weight)), mask, anim: null, on: true };
  }
  /* áp 1 layer lên pose base ở frame f (layer.anim cùng fps/n hoặc lấy mẫu theo tỉ lệ).
     Chỉ các khớp trong mask của layer mới bị ảnh hưởng (8.5 Layer Mask). */
  function evalLayerPose(sc, baseAnim, layers, f) {
    const p = POSE.sample(sc, baseAnim, f);
    const rest = POSE.fromRest(sc);
    for (const L of layers || []) {
      if (!L.on || !L.anim || L.weight <= 0) continue;
      const lf = Math.min(L.anim.n - 1, f * (L.anim.n - 1) / Math.max(1, baseAnim.n - 1));
      const lp = POSE.sample(sc, L.anim, lf);
      const w = L.weight;
      const js = jointsForMask(sc, L.mask || 'all');
      for (const j of js) {
        if (L.mode === 'override') {
          p.r[j] = M.qslerp(p.r[j], lp.r[j], w);
          p.t[j] = M.lerp3(p.t[j], lp.t[j], w);
        } else { // additive: delta so với nghỉ
          const dq = M.qmul(lp.r[j], M.qconj(rest.r[j]));
          const dqW = M.qslerp([0, 0, 0, 1], dq, w);
          p.r[j] = M.qmul(dqW, p.r[j]);
          const dt = M.sub(lp.t[j], rest.t[j]);
          p.t[j] = M.add(p.t[j], M.scl(dt, w));
        }
      }
    }
    return p;
  }
  function bakeLayers(sc, baseAnim, layers, name) {
    const out = { name: name || (baseAnim.name + ' +layers'), fps: baseAnim.fps, n: baseAnim.n, tracks: new Map() };
    for (let k = 0; k < baseAnim.n; k++) POSE.writeFrame(out, k, evalLayerPose(sc, baseAnim, layers, k), sc.joints);
    return out;
  }

  /* ---------- loop ---------- */
  function loopError(sc, anim) {
    if (!anim || anim.n < 2) return null;
    const p0 = POSE.sample(sc, anim, 0), p1 = POSE.sample(sc, anim, anim.n - 1);
    let worstDeg = 0, worstJoint = null;
    for (const j of sc.joints) {
      const d = M.qangle(p0.r[j], p1.r[j]) * M.R2D;
      if (d > worstDeg) { worstDeg = d; worstJoint = sc.nodes[j].name; }
    }
    const R = SK.roles(sc);
    let hipsMm = null;
    if (R.hips != null) {
      const W0 = SK.worldAt(sc, anim, 0), W1 = SK.worldAt(sc, anim, anim.n - 1);
      hipsMm = M.dist(M.m4pos(W0[R.hips]), M.m4pos(W1[R.hips])) * 1000;
    }
    // bước nhảy ở mối nối vòng (frame cuối → frame 0) cũng là sai số khép vòng
    return { frames: anim.n, worstDeg, worstJoint, hipsMm, ok: worstDeg < 2 && (hipsMm == null || hipsMm < 10) };
  }
  /* khép vòng: crossfade `blend` frame cuối về tư thế frame 0 (smoothstep) */
  function makeLoop(sc, anim, blend = 8) {
    const before = loopError(sc, anim);
    const b = Math.max(2, Math.min(blend, Math.floor(anim.n / 2)));
    const p0 = POSE.sample(sc, anim, 0);
    for (let k = anim.n - b; k < anim.n; k++) {
      const t = M.smooth01((k - (anim.n - b)) / b);
      const p = POSE.sample(sc, anim, k);
      for (const j of sc.joints) { p.r[j] = M.qslerp(p.r[j], p0.r[j], t); p.t[j] = M.lerp3(p.t[j], p0.t[j], t); }
      POSE.writeFrame(anim, k, p, sc.joints);
    }
    const after = loopError(sc, anim);
    return { before, after, blend: b };
  }

  /* ---------- blending 2 clip ---------- */
  function blendPoses(pa, pb, t, joints) {
    const p = POSE.clone(pa);
    for (const j of joints || pa.sc.joints) { p.r[j] = M.qslerp(pa.r[j], pb.r[j], t); p.t[j] = M.lerp3(pa.t[j], pb.t[j], t); }
    return p;
  }
  function blendClips(sc, a, b, t, name) {
    const out = { name: name || (a.name + '→' + b.name + ' ' + Math.round(t * 100) + '%'), fps: a.fps, n: a.n, tracks: new Map() };
    for (let k = 0; k < a.n; k++) {
      const pa = POSE.sample(sc, a, k), pb = POSE.sample(sc, b, k * (b.n - 1) / Math.max(1, a.n - 1));
      POSE.writeFrame(out, k, blendPoses(pa, pb, t, sc.joints), sc.joints);
    }
    return out;
  }
  /* nối a rồi b, vùng chồng `overlap` frame blend mượt a→b */
  function crossfadeClips(sc, a, b, overlap = 10, name) {
    const ov = Math.max(1, Math.min(overlap, a.n - 1, b.n - 1));
    const n = a.n + b.n - ov;
    const out = { name: name || (a.name + ' + ' + b.name), fps: a.fps, n, tracks: new Map() };
    for (let k = 0; k < n; k++) {
      let p;
      if (k < a.n - ov) p = POSE.sample(sc, a, k);
      else if (k >= a.n) p = POSE.sample(sc, b, k - a.n + ov);
      else {
        const t = M.smooth01((k - (a.n - ov)) / ov);
        p = blendPoses(POSE.sample(sc, a, k), POSE.sample(sc, b, k - a.n + ov), t, sc.joints);
      }
      POSE.writeFrame(out, k, p, sc.joints);
    }
    return out;
  }

  /* ---------- transport thuần ---------- */
  function createTransport(anim) {
    return { anim, frame: 0, playing: false, speed: 1, loop: true,
      get time() { return this.anim ? this.frame / this.anim.fps : 0; },
      /* vùng lặp [inF, outF] (frame, bao gồm cả 2 đầu); null = cả clip */
      range: null,
      setRange(f0, f1) { if (!this.anim) return null;
        const a = Math.max(0, Math.min(this.anim.n - 1, Math.floor(f0))), b = Math.max(a, Math.min(this.anim.n - 1, Math.floor(f1)));
        this.range = { in: a, out: b }; return this.range; },
      clearRange() { this.range = null; },
      tick(dt) {
        if (!this.playing || !this.anim) return this.frame;
        this.frame += dt * this.anim.fps * this.speed;
        const lo = this.range ? this.range.in : 0, hi = this.range ? this.range.out : this.anim.n - 1;
        if (this.frame > hi) {
          if (this.loop) this.frame = lo + (this.frame - hi - 1) % (hi - lo + 1);
          else { this.frame = hi; this.playing = false; }
        }
        if (this.frame < lo) this.frame = lo;
        return this.frame;
      },
      step(d) { this.frame = Math.max(0, Math.min((this.anim ? this.anim.n : 1) - 1, Math.round(this.frame) + d)); return this.frame; },
      seek(f) { this.frame = Math.max(0, Math.min((this.anim ? this.anim.n : 1) - 1, f)); return this.frame; },
      fmt() { const f = Math.round(this.frame); return this.anim ? (f + ' / ' + (this.anim.n - 1) + ' · ' + (f / this.anim.fps).toFixed(2) + ' s') : '0 / 0'; }
    };
  }

  /* ================= 8.1 ANIMATION DATA STRUCTURE (MASTER PLAN Part 08) =================
     Clip chuẩn của trang: anim = { id, name, duration, fps, n, tracks, markers,
     events, rootMotion, interp, loopRange }. ensureMeta gắn meta còn thiếu lên clip
     cũ (từ GLB/BVH/FBX import) mà KHÔNG đổi dữ liệu track — tương thích ngược. */
  let _clipSeq = 0;
  function ensureMeta(anim) {
    if (!anim.id) anim.id = 'anim_' + (++_clipSeq) + '_' + Date.now().toString(36);
    anim.duration = anim.n / anim.fps;
    if (anim.rootMotion == null) anim.rootMotion = null; // null = chưa đo; đo bằng hasRootMotion
    if (!anim.interp) anim.interp = 'auto';
    if (!anim.markers) anim.markers = [];
    if (!anim.events) anim.events = [];
    if (!anim.loopRange) anim.loopRange = null;
    return anim;
  }
  /* tóm tắt cấu trúc 8.1 của 1 clip */
  function clipInfo(sc, anim) {
    ensureMeta(anim);
    const rm = rootMotionTrack(sc, anim);
    return { id: anim.id, name: anim.name, duration: anim.duration, fps: anim.fps, frames: anim.n,
      tracks: anim.tracks.size, joints: sc.joints.length,
      rootMotion: rm ? { distanceM: rm.distanceM, maxStepMm: rm.maxStepMm, has: rm.has } : null,
      interp: anim.interp, markers: anim.markers.length, events: anim.events.length,
      loopRange: anim.loopRange };
  }
  /* quỹ đạo root (hông) của clip: tổng quãng đường + bước nhảy lớn nhất */
  function rootMotionTrack(sc, anim) {
    const R = SK.roles(sc), j = R.hips;
    if (j == null) return null;
    let dist = 0, maxStep = 0, prev = null;
    const pts = [];
    for (let k = 0; k < anim.n; k++) {
      const p = M.m4pos(SK.worldAt(sc, anim, k)[j]);
      pts.push(p);
      if (prev) { const d = M.dist(p, prev); dist += d; maxStep = Math.max(maxStep, d); }
      prev = p;
    }
    return { joint: j, pts, distanceM: dist, maxStepMm: maxStep * 1000, has: dist > 0.005 };
  }
  function hasRootMotion(sc, anim) { const r = rootMotionTrack(sc, anim); return r ? r.has : false; }
  /* vùng lặp của clip (8.3 Loop/Range Playback): lưu trên anim để player dùng chung */
  function setLoopRange(anim, f0, f1) {
    if (f0 == null || f1 == null) { anim.loopRange = null; return null; }
    const a = Math.max(0, Math.min(anim.n - 1, Math.floor(f0))), b = Math.max(a, Math.min(anim.n - 1, Math.floor(f1)));
    anim.loopRange = { in: a, out: b }; return anim.loopRange;
  }
  /* đổi fps clip: lấy mẫu lại toàn bộ track qua POSE.sample (như BVHEXPORT.resampleAnim) */
  function changeFps(sc, anim, fps) {
    fps = +fps;
    if (!(fps > 0)) throw new Error('fps phải > 0');
    if (fps === anim.fps) return cloneAnim(anim);
    const n = Math.max(2, Math.round((anim.n - 1) * fps / anim.fps) + 1);
    const out = ensureMeta({ name: anim.name, fps, n, tracks: new Map(), markers: (anim.markers || []).map(m => ({ ...m, f: Math.round(m.f * fps / anim.fps) })) });
    out.id = anim.id; out.interp = anim.interp; out.rootMotion = anim.rootMotion;
    out.events = (anim.events || []).map(e => ({ ...e, f: Math.round(e.f * fps / anim.fps) }));
    for (let k = 0; k < n; k++) { const f = k * (anim.n - 1) / (n - 1); POSE.writeFrame(out, k, POSE.sample(sc, anim, f), sc.joints); }
    if (anim.loopRange) out.loopRange = { in: Math.round(anim.loopRange.in * fps / anim.fps), out: Math.round(anim.loopRange.out * fps / anim.fps) };
    return out;
  }
  /* ---------- animation events (8.1): {f, name, data} — vd. footstep, hit, land ---------- */
  function addEvent(anim, f, name, data) {
    ensureMeta(anim);
    const nm = String(name || '').trim();
    if (!nm) throw new Error('Tên event rỗng');
    const e = { f: Math.max(0, Math.min(anim.n - 1, Math.round(f))), name: nm, data: data == null ? null : data };
    anim.events.push(e); anim.events.sort((a, b) => a.f - b.f);
    return e;
  }
  function removeEvent(anim, f, name) {
    ensureMeta(anim);
    const i = anim.events.findIndex(e => e.f === Math.round(f) && (name == null || e.name === name));
    if (i < 0) return false; anim.events.splice(i, 1); return true;
  }
  const listEvents = anim => { ensureMeta(anim); return anim.events.slice(); };
  const eventsAt = (anim, f) => { ensureMeta(anim); return anim.events.filter(e => e.f === Math.round(f)); };

  /* ================= 8.2 KEYFRAME ENGINE — bổ sung ================= */
  /* nhân đôi 1 key sang frame khác (giữ nguyên giá trị + mode + tangents) */
  function duplicateKey(track, f, toF) {
    const k = track.keys.find(k => k.f === Math.round(f));
    if (!k) throw new Error('Không có key ở frame ' + f);
    const nk = cloneKey(k); nk.f = Math.round(toF);
    insertKey(track, nk);
    return nk;
  }
  /* dời 1 key: đổi frame, giữ thứ tự */
  function moveKey(track, fromF, toF) {
    const k = track.keys.find(k => k.f === Math.round(fromF));
    if (!k) return false;
    k.f = Math.round(toF);
    track.keys = sortKeys(track.keys);
    return true;
  }
  /* đảo ngược key theo thời gian trong clip n frame: f' = (n-1) - f, tangents đổi dấu */
  function reverseKeys(track, n) {
    const ks = track.keys.map(k => {
      const nk = cloneKey(k);
      nk.f = (n - 1) - k.f;
      nk.inT = scaleTan(k.outT, -1); nk.outT = scaleTan(k.inT, -1);
      return nk;
    });
    track.keys = sortKeys(ks);
    return track.keys;
  }
  /* đảo ngược toàn clip: frame k ↔ frame n-1-k (track r/t/s đều đảo) */
  function reverseAnim(anim, name) {
    const out = { name: name || (anim.name + ' [reverse]'), fps: anim.fps, n: anim.n, tracks: new Map() };
    for (const [j, tr] of anim.tracks) {
      const nt = {};
      if (tr.r) { nt.r = new Float32Array(tr.r.length); for (let k = 0; k < anim.n; k++) nt.r.set(tr.r.subarray((anim.n - 1 - k) * 4, (anim.n - k) * 4), k * 4); }
      if (tr.t) { nt.t = new Float32Array(tr.t.length); for (let k = 0; k < anim.n; k++) nt.t.set(tr.t.subarray((anim.n - 1 - k) * 3, (anim.n - k) * 3), k * 3); }
      if (tr.s) { nt.s = new Float32Array(tr.s.length); for (let k = 0; k < anim.n; k++) nt.s.set(tr.s.subarray((anim.n - 1 - k) * 3, (anim.n - k) * 3), k * 3); }
      out.tracks.set(j, nt);
    }
    out.markers = (anim.markers || []).map(m => ({ ...m, f: (anim.n - 1) - m.f })).sort((a, b) => a.f - b.f);
    out.events = (anim.events || []).map(e => ({ ...e, f: (anim.n - 1) - e.f })).sort((a, b) => a.f - b.f);
    return ensureMeta(out);
  }
  /* scale time toàn clip — bí danh rõ nghĩa của retimeAnim (8.2 Scale Time) */
  const scaleTime = (sc, anim, factor) => retimeAnim(sc, anim, factor);

  /* ================= 8.4 GRAPH EDITOR — scale + làm mượt/khử nhiễu/sửa overshoot ================= */
  function ensureScaleTrack(anim, sc, j) {
    let tr = anim.tracks.get(j);
    if (!tr) { tr = {}; anim.tracks.set(j, tr); }
    if (!tr.s) { tr.s = new Float32Array(anim.n * 3); for (let k = 0; k < anim.n; k++) tr.s.set([1, 1, 1], k * 3); }
    return tr;
  }
  /* làm mượt chuỗi scalar 1D bằng Gaussian (σ theo frame) — dùng cho đường cong graph */
  function smoothScalarSeries(vals, sigma = 1.5) {
    const r = Math.max(1, Math.ceil(sigma * 3)), n = vals.length;
    const w = []; let ws = 0;
    for (let k = -r; k <= r; k++) { const v = Math.exp(-(k * k) / (2 * sigma * sigma)); w.push(v); ws += v; }
    const out = [];
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += vals[Math.max(0, Math.min(n - 1, i + k))] * w[k + r] / ws;
      out.push(s);
    }
    return out;
  }
  /* khử nhiễu: median-3 + cắt spike vượt ngưỡng (độ hoặc m, theo đơn vị của chuỗi) */
  function denoiseScalarSeries(vals, spikeTol) {
    const n = vals.length, out = vals.slice();
    let changed = 0, maxChange = 0;
    for (let i = 1; i < n - 1; i++) {
      const med = [vals[i - 1], vals[i], vals[i + 1]].sort((a, b) => a - b)[1];
      if (Math.abs(vals[i] - med) > spikeTol) { out[i] = med; changed++; maxChange = Math.max(maxChange, Math.abs(vals[i] - med)); }
    }
    return { vals: out, changed, maxChange };
  }
  /* đo overshoot của keys scalar: giá trị nội suy vượt khỏi [min(v0,v1), max(v0,v1)] của đoạn */
  function overshootOf(keys, samplesPerSeg = 20) {
    const ks = validateKeys(keys);
    let worst = 0, worstSeg = -1;
    for (let i = 0; i < ks.length - 1; i++) {
      const lo = Math.min(ks[i].v, ks[i + 1].v), hi = Math.max(ks[i].v, ks[i + 1].v);
      for (let s = 1; s < samplesPerSeg; s++) {
        const v = evalScalarKeys(ks, ks[i].f + (ks[i + 1].f - ks[i].f) * s / samplesPerSeg);
        const ov = Math.max(0, v - hi, lo - v);
        if (ov > worst) { worst = ov; worstSeg = i; }
      }
    }
    return { worst, worstSeg };
  }
  /* sửa overshoot: thu nhỏ tangents của đoạn vi phạm (×0.5, tối đa 8 lần) tới khi hết vượt;
     đoạn nào vẫn vượt thì ép mode linear. Trả về số đo trước/sau. */
  function correctOvershoot(keys, tol = 0.01) {
    const ks = sortKeys(keys).map(cloneKey);
    const before = overshootOf(ks);
    if (before.worst <= tol) return { keys: ks, before: before.worst, after: before.worst, fixed: 0 };
    let fixed = 0;
    for (let i = 0; i < ks.length - 1; i++) {
      const lo = Math.min(ks[i].v, ks[i + 1].v), hi = Math.max(ks[i].v, ks[i + 1].v);
      let ov = 0;
      for (let s = 1; s < 20; s++) {
        const v = evalScalarKeys(ks, ks[i].f + (ks[i + 1].f - ks[i].f) * s / 20);
        ov = Math.max(ov, v - hi, lo - v);
      }
      if (ov <= tol) continue;
      let ok = false;
      for (let it = 0; it < 8; it++) {
        ks[i].outT = scaleTan(ks[i].outT != null ? ks[i].outT : tangentAt(ks, i, 'out'), 0.5);
        ks[i + 1].inT = scaleTan(ks[i + 1].inT != null ? ks[i + 1].inT : tangentAt(ks, i + 1, 'in'), 0.5);
        let ov2 = 0;
        for (let s = 1; s < 20; s++) {
          const v = evalScalarKeys(ks, ks[i].f + (ks[i + 1].f - ks[i].f) * s / 20);
          ov2 = Math.max(ov2, v - hi, lo - v);
        }
        if (ov2 <= tol) { ok = true; break; }
      }
      if (!ok) { ks[i].mode = 'linear'; }
      fixed++;
    }
    const after = overshootOf(ks);
    return { keys: ks, before: before.worst, after: after.worst, fixed };
  }

  /* ================= 8.5 MOTION LAYER — mask theo bộ phận ================= */
  /* mask: tên bộ phận → vai trò xương. Facial: rig hiện tại không có xương mặt —
     map về head/neck nếu có, nếu không thì rỗng (báo rõ, không giả vờ có xương mặt). */
  const MASKS = {
    upper: ['spine', 'chest', 'neck', 'head', 'shoulder_L', 'shoulder_R', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'hand_L', 'hand_R'],
    lower: ['hips', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'foot_L', 'foot_R', 'toe_L', 'toe_R'],
    head: ['neck', 'head'],
    hand: ['hand_L', 'hand_R'],
    facial: ['head', 'neck'],
    all: null
  };
  function jointsForMask(sc, mask) {
    if (!mask || mask === 'all') return sc.joints.slice();
    const R = SK.roles(sc);
    const parts = Array.isArray(mask) ? mask : [mask];
    const out = new Set();
    for (const p of parts) {
      const roles = MASKS[p];
      if (!roles) continue;
      for (const r of roles) if (R[r] != null) out.add(R[r]);
      // ngón tay: mọi khớp con của hand (nếu rig có xương ngón)
      if (p === 'hand') for (const s of ['hand_L', 'hand_R']) {
        const h = R[s]; if (h == null) continue;
        const stack = [h];
        while (stack.length) { const j = stack.pop(); for (const c of sc.nodes[j].children) if (sc.joints.includes(c)) { out.add(c); stack.push(c); } }
      }
    }
    return sc.joints.filter(j => out.has(j));
  }
  const maskInfo = (sc, mask) => {
    const js = jointsForMask(sc, mask);
    return { mask, joints: js.length, names: js.map(j => sc.nodes[j].name),
      note: mask === 'facial' ? 'Rig này không có xương mặt riêng — facial map về head/neck.' : '' };
  };

  return { MODES, cloneKey, cloneKeys, sortKeys, validateKeys, evalScalarKeys, evalQuatKeys, evalKeys,
    autoTangents, qlog, qexp, squadCtrl, squad,
    extractKeys, applyKeys, keyAt, insertKey, deleteKeys, selectKeys,
    copyKeys, pasteKeys, clipboardInfo, mirrorKeys, retimeKeys, retimeAnim,
    nextKeyFrame, prevKeyFrame,
    cloneAnim, createClip, renameClip, deleteClip, duplicateClip, listClips,
    addMarker, removeMarker, listMarkers,
    createLayer, evalLayerPose, bakeLayers,
    loopError, makeLoop, blendPoses, blendClips, crossfadeClips, createTransport,
    // Part 08 bổ sung (MASTER PLAN)
    ensureMeta, clipInfo, rootMotionTrack, hasRootMotion, setLoopRange, changeFps,
    addEvent, removeEvent, listEvents, eventsAt,
    duplicateKey, moveKey, reverseKeys, reverseAnim, scaleTime,
    ensureScaleTrack, smoothScalarSeries, denoiseScalarSeries, overshootOf, correctOvershoot,
    MASKS, jointsForMask, maskInfo };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.TIMELINE = TIMELINE;
