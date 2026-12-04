"use strict";
/* ===================================================================================
   04_bvh.js — đọc / ghi BVH
   Ghi: tư thế nghỉ = tư thế nghỉ của rig đích, trục thế giới (xoay nghỉ = đơn vị):
     OFFSET_j = p⁰_j − p⁰_cha (world) ; xoay kênh: L_j(t) = P_chaᵀ·P_j, P_j = R_j(t)·R_j(nghỉ)ᵀ (delta world)
     gốc: OFFSET 0 0 0 + kênh vị trí = vị trí world của hông (tránh mơ hồ "offset + kênh" giữa các phần mềm)
   =================================================================================== */
const BVH = (() => {
  function parse(text) {
    const tok = text.split(/\s+/).filter(Boolean); let i = 0;
    const sc = SK.newScene('bvh'); sc.source = 'bvh'; const chans = [];
    const expect = w => { if (tok[i] !== w) throw new Error(`BVH lỗi: cần "${w}" nhưng gặp "${tok[i]}" (token ${i})`); i++; };
    expect('HIERARCHY');
    const readJoint = (parent, isEnd) => {
      const name = isEnd ? (sc.nodes[parent].name + '_End') : tok[i++]; expect('{');
      const node = { name, parent, children: [], t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], ch: [] };
      sc.nodes.push(node); const idx = sc.nodes.length - 1; if (parent != null) sc.nodes[parent].children.push(idx);
      while (tok[i] !== '}') {
        const w = tok[i++];
        if (w === 'OFFSET') { node.t = [parseFloat(tok[i]), parseFloat(tok[i + 1]), parseFloat(tok[i + 2])]; i += 3; }
        else if (w === 'CHANNELS') { const n = parseInt(tok[i++]); node.ch = tok.slice(i, i + n); i += n; chans.push(idx); }
        else if (w === 'JOINT') readJoint(idx, false);
        else if (w === 'End') { expect('Site'); readJoint(idx, true); }
        else throw new Error('BVH lỗi: từ khoá lạ ' + w);
      }
      i++; };
    while (tok[i] === 'ROOT') { i++; readJoint(null, false); }
    expect('MOTION'); expect('Frames:'); const nf = parseInt(tok[i++]); expect('Frame'); expect('Time:'); const dt = parseFloat(tok[i++]);
    const nch = chans.reduce((s, j) => s + sc.nodes[j].ch.length, 0);
    const data = new Float64Array(nf * nch); for (let k = 0; k < nf * nch; k++) data[k] = parseFloat(tok[i + k]);
    if (data.some(Number.isNaN)) throw new Error('BVH lỗi: dữ liệu chuyển động thiếu/hỏng');
    sc.joints = sc.nodes.map((_, k) => k);
    const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j]));
    const fps = 1 / dt, tracks = new Map();
    let col = 0;
    for (const j of chans) { const nd = sc.nodes[j], R = new Float32Array(nf * 4); let T = null;
      const rotOrder = nd.ch.filter(c => /rotation/i.test(c)).map(c => c[0].toUpperCase()).join('');
      const hasPos = nd.ch.some(c => /position/i.test(c)); if (hasPos) T = new Float32Array(nf * 3);
      for (let k = 0; k < nf; k++) { const ang = [], p = nd.t.slice();
        nd.ch.forEach((c, ci) => { const v = data[k * nch + col + ci]; if (/rotation/i.test(c)) ang.push(v); else p['XYZ'.indexOf(c[0].toUpperCase())] = (nd.parent == null ? 0 : nd.t['XYZ'.indexOf(c[0].toUpperCase())]) + v; });
        const q = M.m32q(M.eulerToM3(rotOrder, ang)); R.set(q, k * 4); if (T) T.set(p, k * 3); }
      M.qcont(Array.from({ length: nf }, (_, k) => R.subarray(k * 4, k * 4 + 4))).forEach((q, k) => R.set(q, k * 4));
      for (let k = 1; k < nf; k++) { let d = 0; for (let c = 0; c < 4; c++) d += R[k * 4 + c] * R[(k - 1) * 4 + c]; if (d < 0) for (let c = 0; c < 4; c++) R[k * 4 + c] *= -1; }
      const tr = { r: R }; if (T) tr.t = T; tracks.set(j, tr); col += nd.ch.length; }
    sc.anims = [{ name: 'BVH', fps, n: nf, tracks }];
    return sc;
  }

  /* opts: {scale (m→đơn vị BVH, 100 = cm), fps, names: (node)=>tên, anim} */
  function write(sc, anim, opts = {}) {
    const scale = opts.scale ?? 100, nameOf = opts.nameOf || (n => n.name), prec = opts.precision ?? 5;
    const jset = new Set(sc.joints);
    // gốc của cây BVH: xương skin không có tổ tiên là xương
    const jparent = j => { let p = sc.nodes[j].parent; while (p != null && !jset.has(p)) p = sc.nodes[p].parent; return p; };
    const kids = new Map(sc.joints.map(j => [j, []])); const roots = [];
    for (const j of sc.joints) { const p = jparent(j); if (p == null) roots.push(j); else kids.get(p).push(j); }
    const root = roots.sort((a, b) => countDesc(b) - countDesc(a))[0];
    function countDesc(j) { return 1 + kids.get(j).reduce((s, c) => s + countDesc(c), 0); }
    const W0 = SK.worldRest(sc); const R0 = new Map(), p0 = new Map();
    for (const j of sc.joints) { R0.set(j, M.m4rot3(W0[j])); p0.set(j, M.m4pos(W0[j])); }
    // đầu mút (lá, tên *_End/HeadTop…) → End Site của cha
    const isLeafEnd = j => kids.get(j).length === 0 && (SK.isEnd(sc.nodes[j].name) || /end|top|nub/i.test(sc.nodes[j].name));
    const order = []; let txt = 'HIERARCHY\n';
    const f = x => (Math.abs(x) < 1e-9 ? 0 : x).toFixed(prec);
    const emit = (j, depth, isRoot) => {
      const ind = '  '.repeat(depth); order.push(j);
      txt += `${ind}${isRoot ? 'ROOT' : 'JOINT'} ${nameOf(sc.nodes[j]).replace(/\s/g, '_')}\n${ind}{\n`;
      const off = isRoot ? [0, 0, 0] : M.scl(M.sub(p0.get(j), p0.get(jparent(j))), scale);
      txt += `${ind}  OFFSET ${off.map(f).join(' ')}\n`;
      txt += isRoot ? `${ind}  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation\n` : `${ind}  CHANNELS 3 Zrotation Xrotation Yrotation\n`;
      const real = kids.get(j).filter(c => !isLeafEnd(c)), ends = kids.get(j).filter(isLeafEnd);
      for (const c of real) emit(c, depth + 1, false);
      if (!real.length) { // End Site: dùng đầu mút thật nếu có, không thì kéo dài theo hướng xương
        let e = ends.length ? M.sub(p0.get(ends[0]), p0.get(j)) : null;
        if (!e) { const p = jparent(j); const d = p != null ? M.norm(M.sub(p0.get(j), p0.get(p))) : [0, 1, 0]; const L = p != null ? M.dist(p0.get(j), p0.get(p)) : 0.1; e = M.scl(d, Math.max(L * 0.5, 0.03)); }
        txt += `${ind}  End Site\n${ind}  {\n${ind}    OFFSET ${M.scl(e, scale).map(f).join(' ')}\n${ind}  }\n`; }
      txt += `${ind}}\n`; };
    emit(root, 0, true);
    const n = anim ? anim.n : 1, fps = anim ? anim.fps : 30;
    txt += `MOTION\nFrames: ${n}\nFrame Time: ${(1 / fps).toFixed(7)}\n`;
    const prevE = new Map(); const lines = [];
    for (let k = 0; k < n; k++) {
      const W = SK.worldAt(sc, anim, k); const P = new Map();
      for (const j of order) P.set(j, M.m3mul(M.m4rot3(W[j]), M.m3T(R0.get(j))));
      const row = [];
      for (const j of order) {
        if (j === root) row.push(...M.scl(M.m4pos(W[j]), scale).map(f));
        const pj = jparent(j); const L = pj != null && order.includes(pj) ? M.m3mul(M.m3T(P.get(pj)), P.get(j)) : P.get(j);
        let e = M.m3ToEuler(L, 'ZXY'); e = M.unwrapEuler(prevE.get(j), e); prevE.set(j, e); row.push(...e.map(x => x.toFixed(4)));
      }
      lines.push(row.join(' '));
    }
    return txt + lines.join('\n') + '\n';
  }
  return { parse, write };
})();
