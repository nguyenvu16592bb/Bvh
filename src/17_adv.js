"use strict";
/* ===================================================================================
   17_adv.js — RIG NÂNG CAO
   • MODS: module xương gắn thêm vào rig bất kỳ (đuôi, cánh, áo choàng, váy, tóc, tai, ăng-ten, mắt, hàm,
     xương đạo cụ ở tay, xương xoắn tay/đùi, xương IK kiểu Unreal, xương gốc root, chuỗi tuỳ ý), tự đặt tên theo kiểu rig, tự đối xứng.
   • RPRE: thư viện preset rig (Mixamo, Tripo, Unreal 5, Unity Humanoid, chibi game, hòa thượng, thú chibi, thiên thần, cầm vũ khí, dwarf…) + preset người dùng.
   • SMART: phân tích + sửa tự động: đơn vị (cm → m), trục đứng (Z-up), hướng nhìn (−Z), tên trùng / ký tự lạ, thiếu xương mút,
     xương dài 0, weight lệch, tư thế nghỉ A → T-pose (gắn lại da), chuẩn hoá trục xương (xoay nghỉ = đơn vị, giữ animation).
   • CONS: ràng buộc theo frame (nhìn theo, chép xoay, chân không xuyên sàn, gắn theo xương, phân bố xoắn) — xem sống + nướng vào clip.
   • AUTO: Auto-Rig tối ưu thể tích (offline, không cần mạng): voxel hoá mesh → bản đồ độ sâu trong thân → thử mọi kiểu tỉ lệ × 4 hướng →
     tối ưu toạ độ (coordinate descent) để xương nằm giữa thân, tay/chân/đầu chạm đúng đầu mút → gắn da → thử uốn.
   =================================================================================== */
const ADV = (() => {
  /* ---------- tiện ích thêm xương ---------- */
  const prefixOf = sc => { const n = sc.joints.map(j => sc.nodes[j].name); const m = n.length ? n[0].match(/^[^:|]*[:|]/) : null; return m && n.every(x => x.startsWith(m[0])) ? m[0] : ''; };
  const isUE = sc => sc.joints.some(j => /^(pelvis|spine_01|upperarm_l)$/i.test(sc.nodes[j].name));
  function nm(sc, base, side, idx) { const ue = isUE(sc), pre = prefixOf(sc); if (ue) return `${base.toLowerCase()}${idx != null ? '_0' + idx : ''}${side ? '_' + side.toLowerCase() : ''}`;
    const S = side === 'L' ? 'Left' : side === 'R' ? 'Right' : ''; let n = `${pre}${S}${base}${idx != null ? idx : ''}`; while (sc.nodes.some(x => x.name === n)) n += '_'; return n; }
  /* thêm 1 xương (vị trí world lúc nghỉ) dưới cha p; trả về chỉ số node */
  function addBone(sc, parent, name, wpos) { const W = SK.worldRest(sc); const Wp = parent != null ? W[parent] : M.m4I(); const t = M.m4pt(M.m4inv(Wp), wpos);
    sc.nodes.push({ name, parent, children: [], t, r: [0, 0, 0, 1], s: [1, 1, 1] }); const i = sc.nodes.length - 1; if (parent != null) sc.nodes[parent].children.push(i); sc.joints.push(i);
    // xoay nghỉ của cha có thể ≠ đơn vị: đặt xoay cục bộ = nghịch đảo xoay thế giới của cha ⇒ xoay thế giới nghỉ = đơn vị
    if (parent != null) { const Rp = M.m4rot3(W[parent]); sc.nodes[i].r = M.m32q(M.m3T(Rp)); }
    return i; }
  function addChain(sc, parent, base, side, pts, endName = true) { const out = []; let p = parent; pts.forEach((q, i) => { const last = i === pts.length - 1; const n = last && endName ? nm(sc, base + '_End', side) : nm(sc, base, side, i + 1); p = addBone(sc, p, n, q); out.push(p); }); return out; }
  const finish = sc => { const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j])); sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; sc.restVer = (sc.restVer || 0) + 1; delete sc.shapes; };
  const geo = sc => { const R = SK.roles(sc), W = SK.worldRest(sc), P = r => R[r] != null ? M.m4pos(W[R[r]]) : null, F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F)), hh = SK.height(sc); return { R, W, P, F, lat, H: hh.h || 1, g: hh.lo, up: [0, 1, 0] }; };
  /* ---------- MODULE ---------- */
  const MODS = {
    tail: { label: 'Đuôi', p: { count: 5, len: 0.45 }, add(sc, o) { const G = geo(sc), h = G.P('hips'); const n = o.count, L = o.len * G.H; const pts = []; let q = M.add(h, M.add(M.scl(G.F, -0.07 * G.H), [0, -0.02 * G.H, 0]));
      for (let i = 0; i <= n; i++) { pts.push(q); const t = i / n; q = M.add(q, M.scl(M.norm(M.add(M.scl(G.F, -1), [0, -0.5 + 1.1 * t, 0])), L / n)); } return addChain(sc, G.R.hips, 'Tail', '', pts); } },
    wings: { label: 'Cánh (đối xứng)', p: { count: 4, len: 0.9 }, add(sc, o) { const G = geo(sc), c = G.P('chest') || G.P('spine'); const out = [];
      for (const [s, sg] of [['L', 1], ['R', -1]]) { const pts = []; let q = M.add(c, M.add(M.scl(G.F, -0.08 * G.H), M.scl(G.lat, sg * 0.05 * G.H))); for (let i = 0; i <= o.count; i++) { pts.push(q); const t = i / o.count; q = M.add(q, M.scl(M.norm(M.add(M.add(M.scl(G.lat, sg), [0, 0.6 - 0.9 * t, 0]), M.scl(G.F, -0.35))), o.len * G.H / o.count)); }
        out.push(...addChain(sc, G.R.chest ?? G.R.spine, 'Wing', s, pts)); } return out; } },
    cape: { label: 'Áo choàng / vạt sau', p: { count: 3, len: 0.5, chains: 3 }, add(sc, o) { const G = geo(sc), c = G.P('chest') || G.P('spine'); const out = []; const k = o.chains;
      for (let ci = 0; ci < k; ci++) { const off = k === 1 ? 0 : (ci / (k - 1) - 0.5) * 0.18 * G.H; const pts = []; let q = M.add(c, M.add(M.scl(G.F, -0.09 * G.H), M.scl(G.lat, off)));
        for (let i = 0; i <= o.count; i++) { pts.push(q); q = M.add(q, M.scl(M.norm([0, -1, 0].map((v, j) => v - 0.15 * G.F[j])), o.len * G.H / o.count)); } out.push(...addChain(sc, G.R.chest ?? G.R.spine, 'Cape' + (ci + 1) + '_', '', pts)); } return out; } },
    skirt: { label: 'Váy / áo cà sa (vòng quanh hông)', p: { count: 3, len: 0.3, chains: 6 }, add(sc, o) { const G = geo(sc), h = G.P('hips'); const r = Math.max(0.09 * G.H, G.P('upperleg_L') ? M.dist(G.P('upperleg_L'), h) * 1.6 : 0.1 * G.H); const out = [];
      for (let ci = 0; ci < o.chains; ci++) { const a = ci / o.chains * 2 * Math.PI; const d = M.add(M.scl(G.F, Math.cos(a)), M.scl(G.lat, Math.sin(a))); const pts = []; let q = M.add(h, M.scl(d, r * 0.8));
        for (let i = 0; i <= o.count; i++) { pts.push(q); q = M.add(q, M.scl(M.norm(M.add([0, -1, 0], M.scl(d, 0.35))), o.len * G.H / o.count)); } out.push(...addChain(sc, G.R.hips, 'Skirt' + (ci + 1) + '_', '', pts)); } return out; } },
    hair: { label: 'Tóc đuôi ngựa', p: { count: 4, len: 0.35 }, add(sc, o) { const G = geo(sc), hd = G.P('head'); const top = G.R.head != null ? M.m4pos(G.W[CTRL.mainChild(sc, G.R.head, G.W) ?? G.R.head]) : hd; const pts = []; let q = M.add(M.lerp3(hd, top, 0.7), M.scl(G.F, -0.06 * G.H));
      for (let i = 0; i <= o.count; i++) { pts.push(q); q = M.add(q, M.scl(M.norm(M.add([0, -1, 0], M.scl(G.F, -0.4 + 0.1 * i))), o.len * G.H / o.count)); } return addChain(sc, G.R.head, 'Hair', '', pts); } },
    ears: { label: 'Tai (đối xứng)', p: { count: 2, len: 0.08 }, add(sc, o) { const G = geo(sc), hd = G.P('head'); const out = []; for (const [s, sg] of [['L', 1], ['R', -1]]) { const pts = []; let q = M.add(hd, M.add(M.scl(G.lat, sg * 0.06 * G.H), [0, 0.05 * G.H, 0]));
        for (let i = 0; i <= o.count; i++) { pts.push(q); q = M.add(q, M.scl(M.norm(M.add(M.scl(G.lat, sg * 0.6), [0, 1, 0])), o.len * G.H / o.count)); } out.push(...addChain(sc, G.R.head, 'Ear', s, pts)); } return out; } },
    antenna: { label: 'Ăng-ten / sừng (đối xứng)', p: { count: 3, len: 0.12 }, add(sc, o) { const G = geo(sc), hd = G.P('head'); const out = []; for (const [s, sg] of [['L', 1], ['R', -1]]) { const pts = []; let q = M.add(hd, M.add(M.scl(G.lat, sg * 0.03 * G.H), [0, 0.1 * G.H, 0.02 * G.H]));
        for (let i = 0; i <= o.count; i++) { pts.push(q); q = M.add(q, M.scl(M.norm(M.add(M.add(M.scl(G.lat, sg * 0.3), [0, 1, 0]), M.scl(G.F, 0.2 * i))), o.len * G.H / o.count)); } out.push(...addChain(sc, G.R.head, 'Antenna', s, pts)); } return out; } },
    face: { label: 'Mắt + hàm', p: {}, add(sc, o) { const G = geo(sc), hd = G.P('head'); const out = []; for (const [s, sg] of [['L', 1], ['R', -1]]) out.push(addBone(sc, G.R.head, nm(sc, 'Eye', s), M.add(hd, M.add(M.scl(G.lat, sg * 0.03 * G.H), M.add(M.scl(G.F, 0.05 * G.H), [0, 0.04 * G.H, 0])))));
      const j = addBone(sc, G.R.head, nm(sc, 'Jaw', ''), M.add(hd, M.add(M.scl(G.F, 0.01 * G.H), [0, -0.005 * G.H, 0]))); out.push(j, addBone(sc, j, nm(sc, 'Jaw_End', ''), M.add(hd, M.add(M.scl(G.F, 0.07 * G.H), [0, -0.03 * G.H, 0])))); return out; } },
    beads: { label: 'Tràng hạt quanh cổ (vòng xương)', p: { count: 8 }, add(sc, o) { const G = geo(sc), nk = G.P('neck') || G.P('chest'); const r = 0.07 * G.H; const out = [];
      for (let i = 0; i < o.count; i++) { const a = i / o.count * 2 * Math.PI; const d = M.add(M.scl(G.F, Math.cos(a)), M.scl(G.lat, Math.sin(a))); out.push(addBone(sc, G.R.chest ?? G.R.neck, nm(sc, 'Bead', '', i + 1), M.add(nk, M.add(M.scl(d, r), [0, -0.05 * G.H - 0.04 * G.H * Math.max(0, Math.cos(a)), 0])))); } return out; } },
    prop: { label: 'Xương đạo cụ (vũ khí) ở tay', p: { side: 'R', len: 0.5 }, add(sc, o) { const G = geo(sc), s = o.side || 'R', hj = G.R['hand_' + s]; if (hj == null) throw new Error('Thiếu bàn tay'); const hp = M.m4pos(G.W[hj]);
      const a = addBone(sc, hj, nm(sc, 'Weapon', s), M.add(hp, M.scl(G.F, 0.03 * G.H))); const b = addBone(sc, a, nm(sc, 'Weapon_End', s), M.add(hp, M.add(M.scl(G.F, 0.03 * G.H), [0, o.len * G.H, 0]))); return [a, b]; } },
    twist: { label: 'Xương xoắn (cánh tay, cẳng tay, đùi)', p: {}, add(sc, o) { const G = geo(sc), out = []; const ue = isUE(sc);
      for (const s of ['L', 'R']) for (const [r, c, base] of [['upperarm_' + s, 'lowerarm_' + s, ue ? 'upperarm_twist' : 'ArmTwist'], ['lowerarm_' + s, 'hand_' + s, ue ? 'lowerarm_twist' : 'ForeArmTwist'], ['upperleg_' + s, 'lowerleg_' + s, ue ? 'thigh_twist' : 'UpLegTwist']]) {
        if (G.R[r] == null || G.R[c] == null) continue; const a = G.P(r), b = G.P(c); const j = addBone(sc, G.R[r], ue ? `${base}_01_${s.toLowerCase()}` : nm(sc, base, s), M.lerp3(a, b, 0.5)); sc.nodes[j].twist = { src: G.R[r === 'upperarm_' + s ? r : c], role: r, amount: r.startsWith('lower') ? 0.5 : -0.5 }; out.push(j); }
      return out; } },
    ikbones: { label: 'Xương IK kiểu Unreal (ik_foot / ik_hand)', p: {}, add(sc, o) { const G = geo(sc), out = []; let root = sc.nodes.findIndex(n => /^root$/i.test(n.name)); if (root < 0 || !sc.joints.includes(root)) root = MODS.root.add(sc, {})[0];
      const fr = addBone(sc, root, 'ik_foot_root', [G.P('hips')[0], G.g, G.P('hips')[2]]); out.push(fr); for (const s of ['L', 'R']) if (G.R['foot_' + s] != null) out.push(addBone(sc, fr, 'ik_foot_' + s.toLowerCase(), G.P('foot_' + s)));
      const hr = addBone(sc, root, 'ik_hand_root', [G.P('hips')[0], G.g, G.P('hips')[2]]); const gun = addBone(sc, hr, 'ik_hand_gun', G.P('hand_R') || G.P('hips')); out.push(hr, gun);
      for (const s of ['L', 'R']) if (G.R['hand_' + s] != null) out.push(addBone(sc, gun, 'ik_hand_' + s.toLowerCase(), G.P('hand_' + s))); return out; } },
    root: { label: 'Xương gốc "root" ở mặt đất', p: {}, add(sc, o) { const G = geo(sc); const hj = G.R.hips; if (hj == null) throw new Error('Thiếu hông'); const exist = sc.nodes.findIndex(n => /^root$/i.test(n.name)); if (exist >= 0 && sc.joints.includes(exist)) return [exist];
      if (exist >= 0) { let a = sc.nodes[hj].parent; while (a != null && a !== exist) a = sc.nodes[a].parent; if (a === exist) { sc.joints.unshift(exist); sc.joints = SK.order(sc).filter(j => sc.joints.includes(j)); return [exist]; } }
      const W = SK.worldRest(sc); const oldP = sc.nodes[hj].parent; const r = addBone(sc, oldP, 'root', [G.P('hips')[0], G.g, G.P('hips')[2]]); // chèn giữa cha cũ và hông
      if (oldP != null) sc.nodes[oldP].children = sc.nodes[oldP].children.filter(c => c !== hj); sc.nodes[hj].parent = r; sc.nodes[r].children.push(hj);
      const Wr = SK.worldRest(sc)[r]; const loc = M.m4mul(M.m4inv(Wr), W[hj]); sc.nodes[hj].t = M.m4pos(loc); sc.nodes[hj].r = M.m32q(M.m4rot3(loc));
      // track hông lưu vị trí cục bộ theo cha cũ ⇒ đổi sang cha mới
      for (const a of sc.anims || []) { const tr = a.tracks.get(hj); if (tr && tr.t) for (let k = 0; k < a.n; k++) { const p0 = [tr.t[k * 3], tr.t[k * 3 + 1], tr.t[k * 3 + 2]]; const wp = oldP != null ? M.m4pt(W[oldP], p0) : p0; tr.t.set(M.m4pt(M.m4inv(Wr), wp), k * 3); } }
      sc.joints = SK.order(sc).filter(j => sc.joints.includes(j)); return [r]; } },
    chain: { label: 'Chuỗi tuỳ ý từ xương chọn', p: { count: 3, len: 0.2 }, add(sc, o) { const G = geo(sc), j = o.parent; if (j == null) throw new Error('Chọn xương cha'); const p0 = M.m4pos(G.W[j]); const d = o.dir ? M.norm(o.dir) : [0, -1, 0]; const pts = [];
      for (let i = 0; i <= o.count; i++) pts.push(M.add(p0, M.scl(d, (i + 1) * o.len * G.H / o.count))); return addChain(sc, j, o.name || 'Chain', '', pts); } },
  };
  function addModule(sc, type, o = {}) { const m = MODS[type]; if (!m) throw new Error('Module lạ: ' + type); const before = sc.joints.length; const js = m.add(sc, { ...m.p, ...o }); finish(sc);
    (sc.modules = sc.modules || []).push({ type, o: { ...m.p, ...o } }); return { added: sc.joints.length - before, joints: js }; }
  function removeBones(sc, names) { const del = new Set(sc.nodes.map((n, i) => names.includes(n.name) ? i : -1).filter(i => i >= 0)); // xoá cả cây con
    const walk = i => { del.add(i); sc.nodes[i].children.forEach(walk); }; [...del].forEach(walk); if (!del.size) return 0;
    if (sc.meshes.some(m => m.wgt && m.wgt.some(w => w > 0))) { const ks = sc.joints.map((j, k) => del.has(j) ? k : -1).filter(k => k >= 0); for (const k of ks) RIG.dissolveBone(sc, k); }
    const keep = sc.nodes.map((_, i) => !del.has(i)); const remap = []; let c = 0; keep.forEach((k, i) => { remap[i] = k ? c++ : -1; });
    const oldJ = sc.joints.slice(); const kmap = oldJ.map(j => remap[j] >= 0 ? oldJ.filter(x => remap[x] >= 0).indexOf(j) : -1);
    for (const m of sc.meshes) for (let i = 0; i < m.jnt.length; i++) { const nk = kmap[m.jnt[i]]; m.jnt[i] = nk >= 0 ? nk : 0; if (nk < 0) m.wgt[i] = 0; }
    sc.nodes = sc.nodes.filter((_, i) => keep[i]).map(n => ({ ...n, parent: n.parent == null ? null : remap[n.parent], children: n.children.filter(x => keep[x]).map(x => remap[x]) }));
    sc.joints = oldJ.filter(j => keep[j]).map(j => remap[j]); for (const a of sc.anims || []) { const t = new Map(); for (const [j, tr] of a.tracks) if (keep[j]) t.set(remap[j], tr); a.tracks = t; }
    if (sc.roleMap) delete sc.roleMap; finish(sc); RIG.normalizeWeights(sc); return del.size; }

  /* ---------- preset rig ---------- */
  const RPRE = {
    mixamo: { label: 'Mixamo chuẩn (ngón tay)', kind: 'normal', names: 'mixamo', fingers: true, mods: [] },
    tripo: { label: 'Tripo AI (Armature + mixamorig)', kind: 'normal', names: 'tripo', fingers: false, mods: [] },
    ue5: { label: 'Unreal 5 (root + xoắn + IK bones)', kind: 'hero', names: 'unreal', fingers: true, mods: [['root'], ['twist'], ['ikbones']] },
    unity: { label: 'Unity Humanoid (mắt + hàm)', kind: 'normal', names: 'mixamo_plain', fingers: true, mods: [['face']] },
    chibigame: { label: 'Chibi game 2.5 đầu', kind: 'chibi25', names: 'mixamo', fingers: false, mods: [['root']] },
    monk: { label: 'Hòa thượng chibi + tràng hạt + vạt cà sa', kind: 'monk', names: 'mixamo', fingers: false, mods: [['beads', { count: 8 }], ['skirt', { chains: 6, count: 2, len: 0.22 }], ['cape', { chains: 2, count: 3, len: 0.35 }]] },
    pet: { label: 'Thú chibi (tai + đuôi + ăng-ten)', kind: 'chibi2', names: 'mixamo', fingers: false, mods: [['ears', { count: 2 }], ['tail', { count: 6, len: 0.5 }]] },
    angel: { label: 'Thiên thần (cánh 2 bên + áo choàng)', kind: 'hero', names: 'mixamo', fingers: true, mods: [['wings', { count: 4, len: 0.9 }], ['cape', { chains: 3 }]] },
    warrior: { label: 'Chiến binh cầm vũ khí', kind: 'hero', names: 'mixamo', fingers: true, mods: [['prop', { side: 'R', len: 0.55 }], ['twist']] },
    dwarf: { label: 'Dwarf (thấp lùn) + râu + rìu', kind: 'dwarf', names: 'mixamo', fingers: true, mods: [['chain', { name: 'Beard', count: 3, len: 0.12 }], ['prop', { side: 'R', len: 0.35 }]] },
    kid: { label: 'Trẻ em + tóc đuôi ngựa', kind: 'kid', names: 'mixamo', fingers: true, mods: [['hair', { count: 4 }]] },
  };
  function buildPreset(def, o = {}) { const p = { ...RIG.defaults(def.kind), ...(def.params || {}), ...(o.params || {}) }; p.fingers = def.fingers; const sc = RIG.build(p, def.names, false);
    for (const [t, op] of def.mods || []) { const opt = { ...(op || {}) }; if (t === 'chain' && opt.parent == null) { const R = SK.roles(sc); opt.parent = opt.name === 'Beard' ? R.head : R.chest; opt.dir = [0, -1, 0.3]; } addModule(sc, t, opt); }
    if (o.withMesh !== false) { sc.meshes.push(RIG.bodyMesh(p, RIG.layout(p), Object.fromEntries(RIG.layout(p).joints.map(([n, , w]) => [n, w])))); RIG.bind(sc, { method: 'heat', iters: 6 }); }
    sc.name = (def.label || 'preset').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').replace(/[^\w]+/g, '_').replace(/^_|_$/g, ''); sc.rigPreset = def; return sc; }

  /* ---------- SMART RIG ---------- */
  function rotateScene(sc, R3) { // xoay toàn bộ cảnh quanh gốc toạ độ (nút gốc + mesh + animation của nút gốc)
    const q = M.m32q(R3); for (let i = 0; i < sc.nodes.length; i++) { const n = sc.nodes[i]; if (n.parent != null) continue; n.t = M.m3v(R3, n.t); n.r = M.qmul(q, n.r);
      for (const a of sc.anims || []) { const tr = a.tracks.get(i); if (!tr) continue; if (tr.r) for (let k = 0; k < a.n; k++) tr.r.set(M.qmul(q, Array.from(tr.r.subarray(k * 4, k * 4 + 4))), k * 4); if (tr.t) for (let k = 0; k < a.n; k++) tr.t.set(M.m3v(R3, Array.from(tr.t.subarray(k * 3, k * 3 + 3))), k * 3); } }
    for (const m of sc.meshes) { for (let v = 0; v < m.pos.length; v += 3) { m.pos.set(M.m3v(R3, [m.pos[v], m.pos[v + 1], m.pos[v + 2]]), v); m.nrm.set(M.m3v(R3, [m.nrm[v], m.nrm[v + 1], m.nrm[v + 2]]), v); } }
    // mesh đang ở không gian bind cũ: bind = IBM·world ⇒ đổi IBM để giữ nguyên: IBM' = IBM·R⁻¹ (mesh đã xoay)
    const Ri = M.m4I(); const Rt = M.m3T(R3); Ri[0] = Rt[0]; Ri[4] = Rt[1]; Ri[8] = Rt[2]; Ri[1] = Rt[3]; Ri[5] = Rt[4]; Ri[9] = Rt[5]; Ri[2] = Rt[6]; Ri[6] = Rt[7]; Ri[10] = Rt[8];
    sc.ibm = sc.ibm.map(b => M.m4mul(b, Ri)); sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; sc.restVer = (sc.restVer || 0) + 1; }
  function scaleScene(sc, k) { for (const n of sc.nodes) n.t = M.scl(n.t, k); for (const a of sc.anims || []) for (const [, tr] of a.tracks) if (tr.t) for (let i = 0; i < tr.t.length; i++) tr.t[i] *= k;
    for (const m of sc.meshes) for (let i = 0; i < m.pos.length; i++) m.pos[i] *= k; sc.ibm = sc.ibm.map(b => { const c = Float64Array.from(b); c[12] *= k; c[13] *= k; c[14] *= k; return c; }); sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; sc.restVer = (sc.restVer || 0) + 1; }
  function bbox(sc) { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; const add = p => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } };
    if (sc.meshes.length) for (const m of sc.meshes) { const { P } = RIG.restPN(sc, m); for (let i = 0; i < P.length; i += 3) add([P[i], P[i + 1], P[i + 2]]); } else { const W = SK.worldRest(sc); for (const j of sc.joints) add(M.m4pos(W[j])); } return { lo, hi, size: M.sub(hi, lo) }; }
  /* phân tích: trả về danh sách {id, level, msg, fix?} */
  function analyze(sc) { const out = []; const bb = bbox(sc), R = SK.roles(sc); const tall = bb.size.indexOf(Math.max(...bb.size));
    const upSign = axis => { if (R.head != null && R.hips != null) { const W = SK.worldRest(sc); return Math.sign(M.m4pos(W[R.head])[axis] - M.m4pos(W[R.hips])[axis]) || 1; }
      const pts = sc.meshes.length ? RIG.samplePoints(sc, 6000) : []; if (!pts.length) return 1; const c = pts.reduce((a, q) => a + q[axis], 0) / pts.length; return c >= (bb.lo[axis] + bb.hi[axis]) / 2 ? 1 : -1; };
    if (tall === 2 && bb.size[2] > bb.size[1] * 1.3) out.push({ id: upSign(2) > 0 ? 'zup' : 'zdown', level: 'FAIL', msg: `Mô hình nằm theo trục ${upSign(2) > 0 ? '+' : '−'}Z (cao ${bb.size[2].toFixed(2)} theo Z, ${bb.size[1].toFixed(2)} theo Y) — có thể xuất từ phần mềm Z-up` });
    else if (tall === 1 && upSign(1) < 0) out.push({ id: 'flip', level: 'FAIL', msg: 'Mô hình bị lộn ngược (đầu nằm dưới hông)' });
    const h = Math.max(...bb.size); if (h > 20) out.push({ id: 'cm', level: 'FAIL', msg: `Cao ${h.toFixed(1)} đơn vị — có thể đang tính bằng cm (cần ×0.01)` }); else if (h < 0.05) out.push({ id: 'tiny', level: 'WARN', msg: `Cao ${h.toFixed(4)} đơn vị — quá nhỏ (×100?)` });
    if (sc.joints.length) { const F = POSE.frontOf(sc); if (F[2] < -0.7) out.push({ id: 'back', level: 'WARN', msg: 'Nhân vật nhìn về −Z (glTF / Mixamo / Tripo quen nhìn +Z)' });
      const names = sc.joints.map(j => sc.nodes[j].name); const dup = names.filter((n, i) => names.indexOf(n) !== i); if (dup.length) out.push({ id: 'dup', level: 'FAIL', msg: 'Tên xương trùng: ' + [...new Set(dup)].slice(0, 5).join(', ') });
      const bad = names.filter(n => /[^\w:.|-]/.test(n)); if (bad.length) out.push({ id: 'chars', level: 'WARN', msg: `${bad.length} tên có dấu cách / ký tự lạ (Unity/FBX dễ lỗi): ${bad.slice(0, 3).join(', ')}` });
      const W = SK.worldRest(sc); const zero = sc.joints.filter(j => { const p = sc.nodes[j].parent; return p != null && sc.joints.includes(p) && M.dist(M.m4pos(W[j]), M.m4pos(W[p])) < 1e-5; }); if (zero.length) out.push({ id: 'zero', level: 'WARN', msg: `${zero.length} xương dài 0 (trùng vị trí cha)` });
      const ends = []; for (const r of ['head', 'hand_L', 'hand_R', 'toe_L', 'toe_R']) { const j = R[r]; if (j != null && !sc.nodes[j].children.some(c => sc.joints.includes(c))) ends.push(r); } if (ends.length) out.push({ id: 'ends', level: 'WARN', msg: 'Thiếu xương mút sau: ' + ends.join(', ') + ' (khó định hướng xương cuối)' });
      for (const [lv, m] of CTRL.validate(sc)) if (lv === 'FAIL') out.push({ id: 'def', level: 'FAIL', msg: m });
      let ang = 0; if (R.upperarm_L != null && R.hand_L != null) { const d = M.sub(M.m4pos(W[R.hand_L]), M.m4pos(W[R.upperarm_L])); ang = Math.atan2(-d[1], Math.hypot(d[0], d[2])) * M.R2D; if (ang > 20) out.push({ id: 'apose', level: 'INFO', msg: `Tư thế nghỉ là A-pose (tay hạ ${ang.toFixed(0)}°) — có thể đổi sang T-pose` }); }
      const nonId = sc.joints.filter(j => M.qangle(sc.nodes[j].r, [0, 0, 0, 1]) > 1e-3).length; if (nonId) out.push({ id: 'orient', level: 'INFO', msg: `${nonId}/${sc.joints.length} xương có xoay nghỉ ≠ 0 (có thể chuẩn hoá trục xương)` });
      if (sc.meshes.length) { const ws = RIG.weightStats(sc); if (ws.sumErr > 1e-3) out.push({ id: 'wsum', level: 'WARN', msg: `Tổng weight lệch ${ws.sumErr.toExponential(1)}` }); if (ws.unweighted) out.push({ id: 'unw', level: 'FAIL', msg: `${ws.unweighted} đỉnh không weight` }); } }
    else out.push({ id: 'norig', level: 'INFO', msg: 'Chưa có xương — dùng Auto-Rig' });
    if (!out.some(o => o.level !== 'INFO')) out.unshift({ id: 'ok', level: 'PASS', msg: 'Rig sạch: không phát hiện lỗi cần sửa' });
    return out; }
  function fix(sc, id) {
    if (id === 'zup') { rotateScene(sc, M.axisAngle([1, 0, 0], -Math.PI / 2)); return 'Xoay −90° quanh X (Z-up → Y-up)'; }
    if (id === 'zdown') { rotateScene(sc, M.axisAngle([1, 0, 0], Math.PI / 2)); return 'Xoay +90° quanh X (−Z-up → Y-up)'; }
    if (id === 'flip') { rotateScene(sc, M.axisAngle([0, 0, 1], Math.PI)); return 'Lật 180° (đầu lên trên)'; }
    if (id === 'cm') { scaleScene(sc, 0.01); return 'Đổi cm → m (×0.01)'; } if (id === 'tiny') { scaleScene(sc, 100); return '×100'; }
    if (id === 'back') { rotateScene(sc, M.axisAngle([0, 1, 0], Math.PI)); return 'Xoay 180° quanh Y (nhìn +Z)'; }
    if (id === 'dup' || id === 'chars') { const used = new Set(); let n = 0; for (const j of sc.joints) { let s = sc.nodes[j].name.replace(/[^\w:.|-]/g, '_'); while (used.has(s)) s += '_'; used.add(s); if (s !== sc.nodes[j].name) { sc.nodes[j].name = s; n++; } } sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; return `Sửa ${n} tên`; }
    if (id === 'zero') { const W = SK.worldRest(sc); let n = 0; for (const j of sc.joints) { const p = sc.nodes[j].parent; if (p != null && sc.joints.includes(p) && M.dist(M.m4pos(W[j]), M.m4pos(W[p])) < 1e-5) { sc.nodes[j].t = [0, 0.01 * (SK.height(sc).h || 1), 0]; n++; } } finish(sc); return `Kéo dài ${n} xương`; }
    if (id === 'ends') { const R = SK.roles(sc), W = SK.worldRest(sc); let n = 0; for (const r of ['head', 'hand_L', 'hand_R', 'toe_L', 'toe_R']) { const j = R[r]; if (j == null || sc.nodes[j].children.some(c => sc.joints.includes(c))) continue; const p = sc.nodes[j].parent; const a = M.m4pos(W[j]), d = p != null ? M.sub(a, M.m4pos(W[p])) : [0, 0.1, 0];
        const len = r === 'head' ? Math.max(M.len(d), 0.08 * (SK.height(sc).h || 1)) * 1.3 : M.len(d) * 0.6; addBone(sc, j, sc.nodes[j].name.replace(/(Base)?$/, '') + (r === 'head' ? 'Top_End' : '_End'), M.add(a, M.scl(r === 'head' ? [0, 1, 0] : M.norm(d), len))); n++; } finish(sc); return `Thêm ${n} xương mút`; }
    if (id === 'apose') return toTPose(sc);
    if (id === 'orient') { const r = normalizeOrient(sc); return `Chuẩn hoá trục ${r} xương`; }
    if (id === 'wsum') { return 'Chuẩn hoá ' + RIG.normalizeWeights(sc) + ' đỉnh'; } if (id === 'unw') { RIG.bind(sc, {}); return 'Gắn lại da'; }
    return null; }
  const ORDER = ['zup', 'zdown', 'flip', 'cm', 'tiny', 'back', 'dup', 'chars', 'zero', 'ends', 'wsum', 'unw'];
  function fixAll(sc) { const log = []; for (let pass = 0; pass < 12; pass++) { const iss = analyze(sc).filter(i => (i.level === 'FAIL' || i.level === 'WARN') && ORDER.includes(i.id)).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)); if (!iss.length) break;
      const r = fix(sc, iss[0].id); if (!r) break; log.push(r); } return log; }
  /* tư thế nghỉ → T-pose (tay ngang, giữ mesh bằng cách skin mesh theo tư thế mới rồi lấy làm bind) */
  function toTPose(sc) { const p = POSEX.presetPose(sc, 'tpose'); return applyPoseAsRest(sc, p) && 'Đổi tư thế nghỉ sang T-pose'; }
  function applyPoseAsRest(sc, p) { const W = POSE.world(p); for (const m of sc.meshes) { const nv = m.pos.length / 3; if (!m.wgt.some(w => w > 0)) continue; const P = SK.skinPositions(sc, m, W); const S = sc.joints.map((j, k) => M.m4mul(W[j], sc.ibm[k]));
      const N = new Float32Array(m.nrm.length); for (let v = 0; v < nv; v++) { let y = [0, 0, 0]; for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > 0) y = M.add(y, M.scl(M.m4dir(S[m.jnt[v * 4 + c]], [m.nrm[v * 3], m.nrm[v * 3 + 1], m.nrm[v * 3 + 2]]), w)); } N.set(M.norm(y), v * 3); } m.pos = P; m.nrm = N; }
    sc.nodes.forEach((n, i) => { n.r = p.r[i].slice(); n.t = p.t[i].slice(); }); finish(sc); return true; }
  /* chuẩn hoá trục: mọi xoay nghỉ = đơn vị (giữ vị trí xương, mesh, animation) */
  function normalizeOrient(sc) { const W0 = SK.worldRest(sc); const js = new Set(sc.joints); let n = 0;
    const R0 = sc.nodes.map((_, i) => M.m4rot3(W0[i]));
    // animation: lưu xoay thế giới mới = R_cũ(k)·R0ᵀ  (cho xương), rồi đổi về cục bộ theo cấu trúc mới
    const conv = (sc.anims || []).map(a => { const frames = []; for (let k = 0; k < a.n; k++) { const W = SK.worldAt(sc, a, k); frames.push(sc.nodes.map((_, i) => ({ R: js.has(i) ? M.m3mul(M.m4rot3(W[i]), M.m3T(R0[i])) : M.m4rot3(W[i]), p: M.m4pos(W[i]) }))); } return frames; });
    for (const i of SK.order(sc)) { if (!js.has(i)) continue; const nd = sc.nodes[i]; const Wp = nd.parent != null ? newW(nd.parent) : M.m4I(); const Rp = nd.parent != null ? M.m4rot3(Wp) : M.m3I();
      nd.t = M.m4pt(M.m4inv(Wp), M.m4pos(W0[i])); const q = M.m32q(M.m3T(Rp)); if (M.qangle(nd.r, q) > 1e-6) n++; nd.r = q; delete nd.preRot; nd.s = [1, 1, 1]; }
    function newW(i) { return SK.worldRest(sc)[i]; }
    (sc.anims || []).forEach((a, ai) => { for (let k = 0; k < a.n; k++) { const f = conv[ai][k]; const p = POSE.fromRest(sc); const Wn = new Array(sc.nodes.length);
        for (const i of SK.order(sc)) { const nd = sc.nodes[i]; const Wp = nd.parent != null ? Wn[nd.parent] : M.m4I(); const Rp = M.m4rot3(Wp); const tr = a.tracks.get(i);
          if (js.has(i) || (tr && tr.r)) { p.r[i] = M.m32q(M.m3mul(M.m3T(Rp), f[i].R)); }
          if (tr && tr.t) p.t[i] = M.m4pt(M.m4inv(Wp), f[i].p); Wn[i] = M.m4mul(Wp, SK.localMat(nd, p.r[i], p.t[i])); }
        for (const i of sc.joints) { const tr = POSE.ensureTrack(a, sc, i, !!(a.tracks.get(i) || {}).t); tr.r.set(p.r[i], k * 4); if (tr.t) tr.t.set(p.t[i], k * 3); } } });
    const W1 = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W1[j])); sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; sc.restVer = (sc.restVer || 0) + 1; return n; }

  /* ---------- RÀNG BUỘC ---------- */
  const CTYPES = { aim: 'Nhìn theo điểm / xương', copyRot: 'Chép xoay từ xương', floor: 'Chân không xuyên sàn', childOf: 'Gắn theo xương (đạo cụ)', twist: 'Phân bố xoắn', copyPos: 'Chép vị trí (bám điểm)' };
  function evalConstraints(sc, p, list, f) { for (const c of list) { if (!c.on || c.influence <= 0) continue; const p0 = POSE.clone(p); let W = POSE.world(p); const j = c.bone;
      if (c.type === 'aim') { const T = c.targetBone != null ? M.m4pos(W[c.targetBone]) : c.point; if (!T) continue; const fr = CTRL.frames(sc).map.get(j); if (!fr) continue; const yW = M.m3v(M.m3mul(M.m4rot3(W[j]), fr.B), [0, 1, 0]);
        const q = M.qbetween(yW, M.sub(T, M.m4pos(W[j]))); POSE.setWorldRot(p, j, M.m3mul(M.q2m3(q), M.m4rot3(W[j])), W); }
      else if (c.type === 'copyRot') { let q = M.qmul(M.qconj(sc.nodes[c.src].r), p.r[c.src]); if (c.mirror) q = [q[0], -q[1], -q[2], q[3]]; p.r[j] = M.qmul(sc.nodes[j].r, q); }
      else if (c.type === 'floor') { const R = SK.roles(sc), g = SK.height(sc).lo + (c.offset || 0); for (const s of ['L', 'R']) { const ch = POSE.chainsOf(sc)['leg' + s]; if (!ch) continue; W = POSE.world(p); const fp = M.m4pos(W[ch.joints[2]]); const toe = R['toe_' + s] != null ? M.m4pos(W[R['toe_' + s]]) : fp;
          const low = Math.min(fp[1] - (c.ankle ?? 0.05 * (SK.height(sc).h || 1)), toe[1]); if (low < g) { const T = [fp[0], fp[1] + (g - low), fp[2]]; POSE.twoBone(p, ...ch.joints, T, POSE.poleOf(W, ch, sc), { keepEnd: true }); } } }
      else if (c.type === 'childOf') { if (!c.rel) { const Wb = c.W0 || SK.worldRest(sc); c.rel = M.m4mul(M.m4inv(Wb[c.src]), Wb[j]); } const Wt = M.m4mul(W[c.src], c.rel); POSE.setWorldRot(p, j, M.m4rot3(Wt), W); W = POSE.world(p); POSE.setWorldPos(p, j, M.m4pos(Wt), W); }
      else if (c.type === 'copyPos') { const T = c.targetBone != null ? M.m4pos(W[c.targetBone]) : c.point; if (T) POSE.setWorldPos(p, j, T, W); }
      else if (c.type === 'twist') { const fr = CTRL.frames(sc).map.get(c.src); if (!fr) continue; const qs = M.qmul(M.qconj(sc.nodes[c.src].r), p.r[c.src]); const ax = [fr.B[1], fr.B[4], fr.B[7]];  // trục xương trong không gian cục bộ của khớp
        const d = M.dot([qs[0], qs[1], qs[2]], ax); let tw = M.qnorm([ax[0] * d, ax[1] * d, ax[2] * d, qs[3]]); if (!Number.isFinite(tw[0])) tw = [0, 0, 0, 1]; const part = M.qslerp([0, 0, 0, 1], tw, c.amount ?? 0.5);
        // xương xoắn là con của xương nguồn (hoặc cha của nó): áp phần xoắn trong khung nghỉ của chính nó
        const fj = CTRL.frames(sc).map.get(j); if (!fj) continue; const axj = [fj.B[1], fj.B[4], fj.B[7]]; const ang = 2 * Math.atan2(M.len([part[0], part[1], part[2]]), part[3]) * Math.sign(M.dot([part[0], part[1], part[2]], ax) || 1);
        p.r[j] = M.qmul(sc.nodes[j].r, M.m32q(M.axisAngle(axj, ang))); }
      if (c.influence < 1) for (let i = 0; i < p.r.length; i++) { p.r[i] = M.qslerp(p0.r[i], p.r[i], c.influence); p.t[i] = M.lerp3(p0.t[i], p.t[i], c.influence); } }
    return p; }
  function bakeConstraints(sc, anim, list) { let n = 0; for (let k = 0; k < anim.n; k++) { const p = evalConstraints(sc, POSE.sample(sc, anim, k), list, k); POSE.writeFrame(anim, k, p); n++; } return n; }
  function twistConstraints(sc) { return sc.joints.filter(j => sc.nodes[j].twist).map(j => ({ type: 'twist', bone: j, src: sc.nodes[j].twist.role.startsWith('lower') ? SK.roles(sc)['hand_' + sc.nodes[j].twist.role.slice(-1)] : sc.nodes[j].parent, amount: 0.5, influence: 1, on: true, label: 'Xoắn ' + sc.nodes[j].name })); }

  /* ---------- AUTO-RIG (tối ưu thể tích) ---------- */
  function voxelize(sc, res = 56) { const pts = RIG.samplePoints(sc, 60000); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const q of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
    const H = hi[1] - lo[1]; const vs = H / res; const pad = 2; const o = lo.map(v => v - pad * vs); const dim = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / vs) + 2 * pad + 1); const N = dim[0] * dim[1] * dim[2];
    const id = (x, y, z) => x + dim[0] * (y + dim[1] * z); const surf = new Uint8Array(N); for (const q of pts) { const x = Math.floor((q[0] - o[0]) / vs), y = Math.floor((q[1] - o[1]) / vs), z = Math.floor((q[2] - o[2]) / vs); surf[id(x, y, z)] = 1; }
    // ngoài = loang từ biên qua ô trống
    const out = new Uint8Array(N); const st = [0]; out[0] = 1; const nb = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    while (st.length) { const c = st.pop(); const x = c % dim[0], y = Math.floor(c / dim[0]) % dim[1], z = Math.floor(c / (dim[0] * dim[1]));
      for (const [dx, dy, dz] of nb) { const X = x + dx, Y = y + dy, Z = z + dz; if (X < 0 || Y < 0 || Z < 0 || X >= dim[0] || Y >= dim[1] || Z >= dim[2]) continue; const k = id(X, Y, Z); if (out[k] || surf[k]) continue; out[k] = 1; st.push(k); } }
    // độ sâu trong thân (BFS từ ô ngoài, đơn vị ô)
    const D = new Float32Array(N); const q = []; for (let k = 0; k < N; k++) { if (out[k]) { D[k] = 0; } else { D[k] = 1e9; } }
    for (let k = 0; k < N; k++) if (out[k]) q.push(k); let head = 0;
    while (head < q.length) { const c = q[head++]; const x = c % dim[0], y = Math.floor(c / dim[0]) % dim[1], z = Math.floor(c / (dim[0] * dim[1])); const dc = D[c] + 1;
      for (const [dx, dy, dz] of nb) { const X = x + dx, Y = y + dy, Z = z + dz; if (X < 0 || Y < 0 || Z < 0 || X >= dim[0] || Y >= dim[1] || Z >= dim[2]) continue; const k = id(X, Y, Z); if (D[k] > dc) { D[k] = dc; q.push(k); } } }
    const inside = D.reduce((s, v) => s + (v > 0 ? 1 : 0), 0);
    const depth = p => { const x = Math.floor((p[0] - o[0]) / vs), y = Math.floor((p[1] - o[1]) / vs), z = Math.floor((p[2] - o[2]) / vs); if (x < 0 || y < 0 || z < 0 || x >= dim[0] || y >= dim[1] || z >= dim[2]) return -2; return D[id(x, y, z)] > 1e8 ? 0 : D[id(x, y, z)] - (surf[id(x, y, z)] ? 0.5 : 0); };
    return { depth, vs, H, lo, hi, dim, inside, pts }; }
  /* điểm số: xương nằm sâu trong thân (giữa chi), phạt phần lòi ra ngoài, đầu mút tay/chân/đỉnh đầu gần biên mesh */
  function scoreParams(p, V, ext) { const L = RIG.layout(p), pos = Object.fromEntries(L.joints.map(([n, , w]) => [n, w])); let s = 0, n = 0, outside = 0;
    for (const [nmn, par] of L.joints) { if (!par) continue; const a = pos[par], b = pos[nmn]; const imp = /Hand(Thumb|Index|Middle|Ring|Pinky)|_End|Toe/.test(nmn) ? 0.3 : 1;
      for (let i = 1; i <= 5; i++) { const q = M.lerp3(a, b, i / 6); const d = V.depth(q); if (d <= 0) { outside += imp * (d < -1 ? 2 : 1); } else { s += imp * Math.min(d, 6); } n += imp; } }
    const he = pos.LeftHandEnd || pos.LeftHand, hr = pos.RightHandEnd || pos.RightHand; let endErr = 0;
    if (ext && he) { const yawR = M.axisAngle([0, 1, 0], -(p.yaw || 0) * M.D2R); const loc = q => M.m3v(yawR, M.sub(q, p.offset));
      const a = loc(he), b = hr ? loc(hr) : a; endErr += 2.5 * (Math.abs(a[0] - ext.reachL) + Math.abs(-b[0] - ext.reachR)) / V.H;   // đầu tay chạm mép ngang
      if (ext.handY != null) endErr += 1.5 * (Math.abs(a[1] - ext.handY) + Math.abs(b[1] - ext.handYR)) / V.H;                        // đúng độ cao bàn tay
      const te = pos.LeftToe_End; if (te && ext.toeZ != null) endErr += 1.0 * Math.abs(loc(te)[2] - ext.toeZ) / V.H; }
    return s / n - 3 * outside / n - 8 * endErr; }
  function autoRig(sc, o = {}) { const t0 = performance.now(); const V = voxelize(sc, o.res || 56); const log = [];
    const kinds = o.kind ? [o.kind] : Object.keys(RIG.PROPS); const yaws = o.yaw != null ? [o.yaw] : [0, 90, 180, -90];
    // tầm với ngang (để tay không bị co ngắn): lấy từ điểm mẫu ở hệ đã xoay
    const extOf = (yaw, off) => { const R = M.axisAngle([0, 1, 0], -yaw * M.D2R); const C = V.pts.map(q => M.m3v(R, M.sub(q, off))); const xs = C.map(q => q[0]); const mx = Math.max(...xs), mn = Math.min(...xs);
      const side = (sg, lim) => { const P = C.filter(q => sg * q[0] > lim); return P.length ? P.reduce((a, q) => a + q[1], 0) / P.length : null; };
      const feet = C.filter(q => q[1] < 0.06 * V.H); const zs = feet.map(q => q[2]).sort((a, b) => a - b);
      return { reachL: mx, reachR: -mn, handY: side(1, 0.93 * mx), handYR: side(-1, -0.93 * mn), toeZ: zs.length ? zs[Math.floor(zs.length * 0.97)] : null }; };
    let best = null;
    // hướng nhìn theo bàn chân: 2 bàn chân tách theo trục ngang, mũi chân chìa ra trước (lệch phân bố z dương)
    const feet = V.pts.filter(q => q[1] - V.lo[1] < 0.06 * V.H); const feetTerm = yaw => { if (feet.length < 50) return 0; const R = M.axisAngle([0, 1, 0], -yaw * M.D2R); const C = feet.map(q => M.m3v(R, q));
      const mean = i => C.reduce((a, q) => a + q[i], 0) / C.length, mx = mean(0), mz = mean(2); const sd = i => Math.sqrt(C.reduce((a, q) => a + (q[i] - (i ? mz : mx)) ** 2, 0) / C.length);
      const sx = sd(0), sz = sd(2) || 1e-9; const skew = C.reduce((a, q) => a + ((q[2] - mz) / sz) ** 3, 0) / C.length; return 2.5 * (sx - sz) / V.H * 10 + 0.6 * skew; };
    for (const yaw of yaws) for (const kind of kinds) { const { params } = RIG.fitTemplate(sc, kind, { yaw }); params.fingers = false; const ext = extOf(yaw, params.offset); const sc0 = scoreParams(params, V, ext) + (yaws.length > 1 ? feetTerm(yaw) : 0); if (!best || sc0 > best.score) best = { score: sc0, params, kind, yaw, ext }; }
    log.push(`Hướng nhìn ${best.yaw}° · kiểu gần nhất theo thể tích: ${RIG.PROPS[best.kind].label} (điểm ${best.score.toFixed(3)})`);
    // đo trực tiếp (đáy chậu, vai, góc tay, cổ…) khi thấy rõ 2 chân; áo choàng / váy che chân ⇒ dùng kiểu mẫu gần nhất
    let method = 'template';
    if (!o.kind) { try { const an = RIG.analyze(sc, { yaw: best.yaw }); if (!an.info.robe && an.info.crotch) { an.params.fingers = false; const sA = scoreParams(an.params, V, extOf(best.yaw, an.params.offset));
          best = { ...best, params: an.params, kind: an.info.base, ext: extOf(best.yaw, an.params.offset), score: sA }; method = 'measure'; log.push(`Thấy rõ 2 chân → dùng số đo trực tiếp (${an.info.heads.toFixed(2)} đầu, tay ${an.info.armAngle.toFixed(0)}°)`); }
        else log.push('Không thấy khe chân (áo choàng / váy?) → giữ tỉ lệ của kiểu mẫu ' + RIG.PROPS[best.kind].label); } catch (e) { log.push('Đo trực tiếp lỗi: ' + e.message + ' → dùng kiểu mẫu'); } }
    // tối ưu toạ độ
    const keys = [['heads', 0.15, 1.3, 9], ['leg', 0.02, 0.1, 0.6], ['arm', 0.015, 0.08, 0.45], ['sh', 0.01, 0.03, 0.3], ['hip', 0.008, 0.02, 0.2], ['armAngle', 6, -10, 75], ['shDrop', 0.008, 0, 0.2], ['legSplit', 0.03, 0.3, 0.7], ['armSplit', 0.04, 0.15, 0.8], ['zHead', 0.01, -0.15, 0.15], ['legZ', 0.01, -0.1, 0.1], ['footZ', 0.01, -0.1, 0.1], ['ox', 0.01, -1, 1], ['oz', 0.01, -1, 1]];
    let p = JSON.parse(JSON.stringify(best.params)); const base = p.offset.slice(); const get = k => k === 'ox' ? (p.offset[0] - base[0]) / V.H : k === 'oz' ? (p.offset[2] - base[2]) / V.H : (p[k] ?? RIG.PROPS[best.kind][k] ?? 0);
    const set = (k, v) => { if (k === 'ox') p.offset[0] = base[0] + v * V.H; else if (k === 'oz') p.offset[2] = base[2] + v * V.H; else p[k] = v; };
    const v0 = Object.fromEntries(keys.map(([k]) => [k, get(k)])), s0 = Object.fromEntries(keys.map(k => [k[0], k[1]]));
    const prior = () => keys.reduce((a, [k]) => a + ((get(k) - v0[k]) / s0[k]) ** 2, 0) * (o.prior ?? 0.04);   // giữ gần kiểu mẫu trừ khi mesh cho bằng chứng rõ
    const obj = () => scoreParams(p, V, best.ext) - prior();
    let cur = obj(), evals = 0; const steps = Object.fromEntries(keys.map(k => [k[0], k[1]]));
    for (let it = 0; it < (o.refine ? (o.iters ?? 6) : 0); it++) { let improved = false; for (const [k, , lo, hi] of keys) { for (const dir of [1, -1]) { const v0 = get(k), v1 = M.clamp(v0 + dir * steps[k], lo, hi); if (v1 === v0) continue; set(k, v1); const s = obj(); evals++;
          if (s > cur + 1e-6) { cur = s; improved = true; break; } else set(k, v0); } } if (!improved) for (const k in steps) steps[k] *= 0.5; }
    if (o.refine) log.push(`Tinh chỉnh thể tích ${evals} lần đánh giá: điểm ${best.score.toFixed(3)} → ${cur.toFixed(3)}`);
    p.fingers = !!o.fingers; const rig = RIG.build(p, o.names || 'mixamo', false); rig.meshes = sc.meshes.map(m => { const { P, N } = RIG.restPN(sc, m); return { ...m, pos: P, nrm: N, jnt: new Uint16Array(P.length / 3 * 4), wgt: new Float32Array(P.length / 3 * 4) }; });
    rig.name = (sc.name || 'mesh') + '_autorig'; const st = RIG.bind(rig, o.bind || {}); const d = RIG.deformTest(rig, 90);
    log.push(`Gắn da ${st.verts} đỉnh (${st.ms.toFixed(0)} ms) · thử uốn 90°: giãn TB ${(d.meanStretch * 100).toFixed(1)}%`);
    return { sc: rig, params: p, score: cur, kind: best.kind, yaw: best.yaw, method, log, ms: performance.now() - t0, voxels: V.inside }; }

  /* ---------- lăn bàn chân (foot roll quanh gót / mũi) ---------- */
  function footRoll(sc, p, side, deg) { const R = SK.roles(sc), ch = POSE.chainsOf(sc)['leg' + side]; if (!ch || R['toe_' + side] == null) return false; let W = POSE.world(p);
    const ankle = M.m4pos(W[R['foot_' + side]]), toe = M.m4pos(W[R['toe_' + side]]); const F = M.norm([toe[0] - ankle[0], 0, toe[2] - ankle[2]]), lat = M.norm(M.cross([0, 1, 0], F));
    const heel = [ankle[0] - F[0] * 0.35 * M.dist(ankle, toe), SK.height(sc).lo, ankle[2] - F[2] * 0.35 * M.dist(ankle, toe)]; const piv = deg >= 0 ? [toe[0], SK.height(sc).lo, toe[2]] : heel;
    const Rr = M.axisAngle(lat, deg * M.D2R); const newAnkle = M.add(piv, M.m3v(Rr, M.sub(ankle, piv))); const Rf = M.m3mul(Rr, M.m4rot3(W[R['foot_' + side]]));
    POSE.twoBone(p, ...ch.joints, newAnkle, POSE.poleOf(W, ch, sc)); W = POSE.world(p); POSE.setWorldRot(p, R['foot_' + side], Rf, W);
    if (deg > 0) { W = POSE.world(p); POSE.rotateWorld(p, R['toe_' + side], lat, -deg * M.D2R, W); }   // mũi chân giữ phẳng sàn khi nhón
    return true; }
  return { MODS, addModule, addBone, removeBones, RPRE, buildPreset, analyze, fix, fixAll, rotateScene, scaleScene, toTPose, applyPoseAsRest, normalizeOrient, CTYPES, evalConstraints, bakeConstraints, twistConstraints, voxelize, scoreParams, autoRig, footRoll, bbox };
})();
