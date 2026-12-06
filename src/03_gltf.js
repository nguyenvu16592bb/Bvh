"use strict";
/* ===================================================================================
   03_gltf.js — đọc / ghi GLB (glTF 2.0 nhị phân). Đọc: mesh skin, vật gắn xương, vật liệu + ảnh,
   animation (lấy mẫu về frame cố định). Ghi: dựng từ Scene, hoặc giữ nguyên GLB gốc và thay animation.
   =================================================================================== */
const GLTF = (() => {
  const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
  const td = new TextDecoder(), te = new TextEncoder();

  function parse(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('Không phải GLB (thiếu chữ ký glTF)');
    let o = 12, json = null, bin = null;
    while (o < buf.byteLength) { const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
      if (type === 0x4E4F534A) json = JSON.parse(td.decode(new Uint8Array(buf, o + 8, len))); else if (type === 0x004E4942) bin = new Uint8Array(buf, o + 8, len);
      o += 8 + len; }
    if (!json) throw new Error('GLB thiếu khối JSON');
    const g = json;
    const acc = (i, asFloat = true) => { const a = g.accessors[i], bv = g.bufferViews[a.bufferView], C = CT[a.componentType], nc = NC[a.type];
      const stride = bv.byteStride || nc * C.BYTES_PER_ELEMENT, off = (bv.byteOffset || 0) + (a.byteOffset || 0);
      const out = new (asFloat ? Float32Array : C)(a.count * nc);
      const src = new DataView(bin.buffer, bin.byteOffset + off);
      const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
      for (let k = 0; k < a.count; k++) for (let c = 0; c < nc; c++) { let v = src[get](k * stride + c * C.BYTES_PER_ELEMENT, true);
        if (asFloat && a.normalized && NORM[a.componentType]) v = Math.max(v / NORM[a.componentType], -1); out[k * nc + c] = v; }
      return out; };
    const sc = SK.newScene('glb'); sc.source = 'glb';
    (g.nodes || []).forEach((n, i) => { let t = n.translation || [0, 0, 0], r = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
      if (n.matrix) { const d = M.m4decompose(Float64Array.from(n.matrix)); t = d.t; r = d.q; s = d.s; }
      sc.nodes.push({ name: n.name || ('node' + i), parent: null, children: (n.children || []).slice(), t: t.slice(), r: r.slice(), s: s.slice() }); });
    sc.nodes.forEach((n, i) => n.children.forEach(c => sc.nodes[c].parent = i));
    const skins = g.skins || [];
    let si = -1, best = -1; skins.forEach((s, i) => { if (s.joints.length > best) { best = s.joints.length; si = i; } });
    if (si >= 0) { const s = skins[si]; sc.joints = s.joints.slice();
      if (s.inverseBindMatrices != null) { const I = acc(s.inverseBindMatrices); sc.ibm = sc.joints.map((_, k) => Float64Array.from(I.subarray(k * 16, k * 16 + 16))); }
      else { const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j])); } }
    const images = (g.images || []).map(im => { if (im.bufferView == null) return null; const bv = g.bufferViews[im.bufferView];
      return { bytes: bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), mime: im.mimeType || 'image/png' }; });
    const matOf = mi => { const m = (g.materials || [])[mi] || {}; const p = m.pbrMetallicRoughness || {};
      const tex = p.baseColorTexture ? (g.textures || [])[p.baseColorTexture.index] : null;
      return { color: (p.baseColorFactor || [1, 1, 1, 1]).slice(), image: tex && tex.source != null ? images[tex.source] : null, name: m.name || '' }; };
    const Wr = SK.worldRest(sc); const jset = new Set(sc.joints);
    (g.nodes || []).forEach((n, ni) => {
      if (n.mesh == null) return;
      let rigid = -1, xf = null;
      if (n.skin == null || n.skin !== si) {   // vật không skin: tìm xương tổ tiên → skin cứng vào xương đó
        let p = sc.nodes[ni].parent; while (p != null && !jset.has(p)) p = sc.nodes[p].parent;
        if (p == null && sc.joints.length) return; rigid = p == null ? -1 : sc.joints.indexOf(p); xf = Wr[ni]; }
      for (const pr of g.meshes[n.mesh].primitives) {
        if ((pr.mode ?? 4) !== 4 || pr.attributes.POSITION == null) continue;
        let P = acc(pr.attributes.POSITION), N = pr.attributes.NORMAL != null ? acc(pr.attributes.NORMAL) : null;
        const UV = pr.attributes.TEXCOORD_0 != null ? acc(pr.attributes.TEXCOORD_0) : null, nv = P.length / 3;
        let J, Wt;
        if (rigid >= 0 || !sc.joints.length) { J = new Uint16Array(nv * 4); Wt = new Float32Array(nv * 4);
          for (let v = 0; v < nv; v++) { J[v * 4] = Math.max(rigid, 0); Wt[v * 4] = 1; }
          if (xf) { const R3 = xf; for (let v = 0; v < nv; v++) { const q = M.m4pt(R3, [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]); P[v * 3] = q[0]; P[v * 3 + 1] = q[1]; P[v * 3 + 2] = q[2];
            if (N) { const d = M.norm(M.m4dir(R3, [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]])); N[v * 3] = d[0]; N[v * 3 + 1] = d[1]; N[v * 3 + 2] = d[2]; } } } }
        else { J = Uint16Array.from(acc(pr.attributes.JOINTS_0, false)); Wt = acc(pr.attributes.WEIGHTS_0);
          for (let v = 0; v < nv; v++) { let s = Wt[v * 4] + Wt[v * 4 + 1] + Wt[v * 4 + 2] + Wt[v * 4 + 3]; if (s > 0) for (let c = 0; c < 4; c++) Wt[v * 4 + c] /= s; } }
        const I = pr.indices != null ? Uint32Array.from(acc(pr.indices, false)) : Uint32Array.from({ length: nv }, (_, i) => i);
        if (!N) N = computeNormals(P, I);
        const mat = matOf(pr.material);
        sc.meshes.push({ name: (g.meshes[n.mesh].name || 'mesh') + (rigid >= 0 ? '_prop' : ''), pos: P, nrm: N, uv: UV, jnt: J, wgt: Wt, idx: I, color: mat.color, image: mat.image, rigidTo: rigid });
      }
    });
    // animation → lấy mẫu theo fps gốc (lưới sampler times; fallback 30 — xem detectFps)
    sc.anims = (g.animations || []).map((an, ai) => {
      const chans = an.channels.filter(c => c.target.node != null && ['rotation', 'translation', 'scale'].includes(c.target.path));
      let t1 = 0; const samp = an.samplers.map(s => { const T = acc(s.input), V = acc(s.output); t1 = Math.max(t1, T[T.length - 1] || 0); return { T, V, interp: s.interpolation || 'LINEAR' }; });
      const { fps, fpsSource, fpsGrid } = detectFps(samp);
      const n = Math.max(2, Math.round(t1 * fps) + 1), tracks = new Map();
      for (const c of chans) { if (c.target.path === 'scale') continue; const s = samp[c.sampler], nc = c.target.path === 'rotation' ? 4 : 3;
        const out = new Float32Array(n * nc);
        for (let k = 0; k < n; k++) { const v = sampleKey(s, k / fps, nc); out.set(v, k * nc); }
        if (nc === 4) { for (let k = 1; k < n; k++) { let d = 0; for (let c2 = 0; c2 < 4; c2++) d += out[k * 4 + c2] * out[(k - 1) * 4 + c2]; if (d < 0) for (let c2 = 0; c2 < 4; c2++) out[k * 4 + c2] *= -1; } }
        const tr = tracks.get(c.target.node) || {}; tr[nc === 4 ? 'r' : 't'] = out; tracks.set(c.target.node, tr); }
      return { name: an.name || ('Anim' + ai), fps, n, tracks, fpsSource, fpsGrid };
    });
    sc.extra.gltf = { json: g, bin, skinIndex: si };
    sc.name = (g.asset && g.asset.extras && g.asset.extras.title) || 'model';
    return sc;
  }
  // ---- fps gốc từ lưới thời gian của sampler (Đội 2 — GLB→FBX, sửa hard-code 30 fps) ----
  // Lưới = bước nhỏ nhất giữa 2 key liên tiếp trong mọi sampler input (bỏ qua dt < 4 ms:
  // key trùng/lệch, tránh 1 cặp key sát nhau đẩy fps lên trời). Median/mode KHÔNG dùng
  // được: clip key thưa (vd. Idle fixture 2: median dt 0,267 s → "3,75 fps", mode 6 fps)
  // trong khi mọi time đều nằm trên lưới 1/30 s (min dt = 0,0333 s → 30 fps đúng).
  // Snap về chuẩn [12,24,25,30,60,120] (cùng bảng FPS_STANDARD của 109_export.js) nếu
  // lệch ≤ 12% (29,97 → 30; 23,976 → 24); ngoài ra giữ fps thô làm tròn (kẹp 1–240).
  // Không có sampler times (clip chỉ có 1 key) → fallback 30, ghi rõ fpsSource để
  // 313_glb2fbx.js báo cáo thành thật trong report.
  const FPS_STANDARD = [12, 24, 25, 30, 60, 120];
  function detectFps(samp) {
    let grid = Infinity;
    for (const s of samp) { const T = s && s.T; if (!T || T.length < 2) continue;
      for (let k = 1; k < T.length; k++) { const dt = T[k] - T[k - 1]; if (dt >= 0.004 && dt < grid) grid = dt; } }
    if (!isFinite(grid) || grid <= 0) return { fps: 30, fpsSource: 'fallback-30', fpsGrid: null };
    const raw = 1 / grid;
    let best = FPS_STANDARD[0], bd = Infinity;
    for (const f of FPS_STANDARD) { const d = Math.abs(raw - f) / f; if (d < bd) { bd = d; best = f; } }
    const fps = bd <= 0.12 ? best : Math.min(240, Math.max(1, Math.round(raw)));
    return { fps, fpsSource: 'sampler-grid', fpsGrid: +grid.toFixed(6) };
  }
  function sampleKey(s, t, nc) {
    const T = s.T, V = s.V, cub = s.interp === 'CUBICSPLINE', st = cub ? 3 : 1;
    const val = i => Array.from(V.subarray((i * st + (cub ? 1 : 0)) * nc, (i * st + (cub ? 1 : 0)) * nc + nc));
    if (t <= T[0]) return val(0); if (t >= T[T.length - 1]) return val(T.length - 1);
    let i = 0, j = T.length - 1; while (j - i > 1) { const m = (i + j) >> 1; if (T[m] <= t) i = m; else j = m; }
    if (s.interp === 'STEP') return val(i);
    const u = (t - T[i]) / (T[j] - T[i] || 1), a = val(i), b = val(j);
    if (nc === 4) return M.qslerp(a, b, u); return a.map((x, c) => x + (b[c] - x) * u); }
  function computeNormals(P, I) { const N = new Float32Array(P.length);
    for (let f = 0; f < I.length; f += 3) { const a = I[f] * 3, b = I[f + 1] * 3, c = I[f + 2] * 3;
      const n = M.cross(M.sub([P[b], P[b + 1], P[b + 2]], [P[a], P[a + 1], P[a + 2]]), M.sub([P[c], P[c + 1], P[c + 2]], [P[a], P[a + 1], P[a + 2]]));
      for (const v of [a, b, c]) { N[v] += n[0]; N[v + 1] += n[1]; N[v + 2] += n[2]; } }
    for (let v = 0; v < N.length; v += 3) { const n = M.norm([N[v], N[v + 1], N[v + 2]]); N[v] = n[0]; N[v + 1] = n[1]; N[v + 2] = n[2]; } return N; }

  /* ---------------- ghi ---------------- */
  class Bin { constructor() { this.parts = []; this.len = 0; this.views = []; this.accs = []; }
    add(typed, target) { const pad = (4 - (this.len % 4)) % 4; if (pad) { this.parts.push(new Uint8Array(pad)); this.len += pad; }
      const u8 = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength); this.parts.push(u8);
      const v = { buffer: 0, byteOffset: this.len, byteLength: u8.byteLength }; if (target) v.target = target; this.views.push(v); this.len += u8.byteLength; return this.views.length - 1; }
    acc(typed, type, ct, opts = {}) { const view = this.add(typed, opts.target); const nc = NC[type];
      const a = { bufferView: view, componentType: ct, count: typed.length / nc, type }; if (opts.normalized) a.normalized = true;
      if (opts.minmax) { const mn = new Array(nc).fill(Infinity), mx = new Array(nc).fill(-Infinity);
        for (let i = 0; i < typed.length; i++) { const c = i % nc; mn[c] = Math.min(mn[c], typed[i]); mx[c] = Math.max(mx[c], typed[i]); } a.min = mn; a.max = mx; }
      this.accs.push(a); return this.accs.length - 1; }
    concat() { const out = new Uint8Array(this.len + ((4 - this.len % 4) % 4)); let o = 0; for (const p of this.parts) { out.set(p, o); o += p.byteLength; } return out; } }

  function packGLB(json, binU8) {
    let js = te.encode(JSON.stringify(json)); const jpad = (4 - js.length % 4) % 4; if (jpad) { const t = new Uint8Array(js.length + jpad); t.set(js); t.fill(0x20, js.length); js = t; }
    const blen = binU8 ? binU8.length : 0, total = 12 + 8 + js.length + (blen ? 8 + blen : 0);
    const out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4E4F534A, true); out.set(js, 20);
    if (blen) { const o = 20 + js.length; dv.setUint32(o, blen, true); dv.setUint32(o + 4, 0x004E4942, true); out.set(binU8, o + 8); }
    return out; }

  /* Animation → accessor (thời gian chung, xoay mọi xương có track, vị trí cho node có t) */
  function writeAnims(B, anims) {
    return anims.map(an => {
      const T = new Float32Array(an.n); for (let k = 0; k < an.n; k++) T[k] = k / an.fps;
      const tin = B.acc(T, 'SCALAR', 5126, { minmax: true }); const ch = [], smp = [];
      for (const [node, tr] of an.tracks) {
        if (tr.r) { smp.push({ input: tin, output: B.acc(Float32Array.from(tr.r), 'VEC4', 5126), interpolation: 'LINEAR' }); ch.push({ sampler: smp.length - 1, target: { node, path: 'rotation' } }); }
        if (tr.t) { smp.push({ input: tin, output: B.acc(Float32Array.from(tr.t), 'VEC3', 5126), interpolation: 'LINEAR' }); ch.push({ sampler: smp.length - 1, target: { node, path: 'translation' } }); }
      }
      return { name: an.name, channels: ch, samplers: smp };
    });
  }
  /* Ghi Scene → GLB mới (mesh skin + vật liệu + ảnh + animation) */
  function write(sc, opts = {}) {
    const anims = opts.anims || sc.anims;
    // GLB gốc: giữ nguyên mọi thứ, chỉ thay animation (giữ vật liệu PBR, morph, extension…)
    if (sc.extra.gltf && opts.keepOriginal !== false) return writeAppend(sc, anims, opts);
    const B = new Bin(), json = { asset: { version: '2.0', generator: 'bvh.html mocap → glTF' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], textures: [], images: [], samplers: [], skins: [], buffers: [] };
    sc.nodes.forEach(n => { const o = { name: n.name }; let r = n.r;
      if (n.preRot) r = M.qmul(M.m32q(n.preRot), n.r);
      if (n.t.some(x => x)) o.translation = n.t.map(Number); if (r[3] !== 1) o.rotation = r.map(Number); if (n.s.some(x => x !== 1)) o.scale = n.s.map(Number);
      if (n.children.length) o.children = n.children.slice(); json.nodes.push(o); });
    sc.nodes.forEach((n, i) => { if (n.parent == null) json.scenes[0].nodes.push(i); });
    const ibm = new Float32Array(sc.joints.length * 16); sc.ibm.forEach((m, k) => ibm.set(m, k * 16));
    if (sc.joints.length) json.skins.push({ joints: sc.joints.slice(), inverseBindMatrices: B.acc(ibm, 'MAT4', 5126), skeleton: sc.joints[0] });
    const prims = [];
    sc.meshes.forEach((m, mi) => {
      const at = { POSITION: B.acc(m.pos, 'VEC3', 5126, { minmax: true, target: 34962 }), NORMAL: B.acc(m.nrm, 'VEC3', 5126, { target: 34962 }) };
      if (m.uv) at.TEXCOORD_0 = B.acc(m.uv, 'VEC2', 5126, { target: 34962 });
      if (sc.joints.length) { at.JOINTS_0 = B.acc(Uint16Array.from(m.jnt), 'VEC4', 5123, { target: 34962 }); at.WEIGHTS_0 = B.acc(Float32Array.from(m.wgt), 'VEC4', 5126, { target: 34962 }); }
      const nv = m.pos.length / 3; const idx = nv < 65535 ? Uint16Array.from(m.idx) : Uint32Array.from(m.idx);
      const mat = { name: (m.name || 'mat') + '_' + mi, pbrMetallicRoughness: { baseColorFactor: (m.color || [1, 1, 1, 1]).map(Number), metallicFactor: 0, roughnessFactor: 0.8 } };
      if (m.image && m.image.bytes) { const view = B.add(m.image.bytes); json.images.push({ bufferView: view, mimeType: m.image.mime || 'image/png' });
        if (!json.samplers.length) json.samplers.push({ magFilter: 9729, minFilter: 9987 });
        json.textures.push({ source: json.images.length - 1, sampler: 0 }); mat.pbrMetallicRoughness.baseColorTexture = { index: json.textures.length - 1 }; }
      json.materials.push(mat);
      prims.push({ attributes: at, indices: B.acc(idx, 'SCALAR', idx instanceof Uint16Array ? 5123 : 5125, { target: 34963 }), material: json.materials.length - 1 });
    });
    if (prims.length) { json.meshes.push({ name: 'Body', primitives: prims }); const mn = { name: 'Body', mesh: 0 }; if (sc.joints.length) mn.skin = 0;
      json.nodes.push(mn); json.scenes[0].nodes.push(json.nodes.length - 1); }
    json.animations = writeAnims(B, anims);
    const bin = B.concat(); json.buffers = [{ byteLength: bin.length }]; json.bufferViews = B.views; json.accessors = B.accs;
    for (const k of ['materials', 'textures', 'images', 'samplers', 'skins', 'meshes', 'animations']) if (!json[k].length) delete json[k];
    return packGLB(json, bin);
  }
  function writeAppend(sc, anims, opts) {
    const g = JSON.parse(JSON.stringify(sc.extra.gltf.json)), old = sc.extra.gltf.bin;
    const keepOld = opts.replaceAnims === false;
    // 1. dọn: chỉ giữ accessor/bufferView còn được mesh, skin, ảnh (và animation cũ nếu giữ) dùng
    const usedAcc = new Set(), usedView = new Set();
    for (const m of g.meshes || []) for (const p of m.primitives) { Object.values(p.attributes).forEach(a => usedAcc.add(a)); if (p.indices != null) usedAcc.add(p.indices);
      for (const t of p.targets || []) Object.values(t).forEach(a => usedAcc.add(a)); }
    for (const s of g.skins || []) if (s.inverseBindMatrices != null) usedAcc.add(s.inverseBindMatrices);
    if (keepOld) for (const an of g.animations || []) for (const sp of an.samplers) { usedAcc.add(sp.input); usedAcc.add(sp.output); }
    (g.accessors || []).forEach((a, i) => { if (usedAcc.has(i)) { if (a.bufferView != null) usedView.add(a.bufferView); if (a.sparse) { usedView.add(a.sparse.indices.bufferView); usedView.add(a.sparse.values.bufferView); } } });
    for (const im of g.images || []) if (im.bufferView != null) usedView.add(im.bufferView);
    const B = new Bin(), viewMap = new Map();
    (g.bufferViews || []).forEach((v, i) => { if (!usedView.has(i)) return; const src = old.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
      const ni = B.add(new Uint8Array(src), v.target); if (v.byteStride) B.views[ni].byteStride = v.byteStride; viewMap.set(i, ni); });
    const accMap = new Map(), accs = [];
    (g.accessors || []).forEach((a, i) => { if (!usedAcc.has(i)) return; const c = JSON.parse(JSON.stringify(a));
      if (c.bufferView != null) c.bufferView = viewMap.get(c.bufferView);
      if (c.sparse) { c.sparse.indices.bufferView = viewMap.get(c.sparse.indices.bufferView); c.sparse.values.bufferView = viewMap.get(c.sparse.values.bufferView); }
      accMap.set(i, accs.length); accs.push(c); });
    for (const m of g.meshes || []) for (const p of m.primitives) { for (const k in p.attributes) p.attributes[k] = accMap.get(p.attributes[k]); if (p.indices != null) p.indices = accMap.get(p.indices);
      for (const t of p.targets || []) for (const k in t) t[k] = accMap.get(t[k]); }
    for (const s of g.skins || []) if (s.inverseBindMatrices != null) s.inverseBindMatrices = accMap.get(s.inverseBindMatrices);
    for (const im of g.images || []) if (im.bufferView != null) im.bufferView = viewMap.get(im.bufferView);
    const oldAnims = keepOld ? (g.animations || []).map(an => ({ ...an, samplers: an.samplers.map(sp => ({ ...sp, input: accMap.get(sp.input), output: accMap.get(sp.output) })) })) : [];
    // 2. thêm animation mới
    B.accs = accs; const newAnims = writeAnims(B, anims);
    g.bufferViews = B.views; g.accessors = B.accs; g.animations = oldAnims.concat(newAnims);
    const bin = B.concat(); g.buffers = [{ byteLength: bin.length }];
    g.asset = Object.assign({}, g.asset, { generator: 'bvh.html mocap (giữ GLB gốc, thay animation)' });
    return packGLB(g, bin);
  }
  return { parse, write, packGLB, sampleKey, computeNormals };
})();
