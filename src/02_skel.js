"use strict";
/* ===================================================================================
   02_skel.js — vai trò xương (port từ rigclaude.py), bộ tên Mixamo/Tripo/Unreal/BVH,
   khung xương dựng sẵn (T-pose, nhìn +Z, trái = +X), ma-nơ-canh skin, tiện ích Scene
   =================================================================================== */
const SK = (() => {
  const ROLE_PATTERNS = [
    ['toe', /toe|ball/], ['foot', /foot|ankle/],
    ['upperleg', /upleg|thigh|upperleg|upper_leg|hip(?!s)/],
    ['lowerleg', /calf|shin|lowerleg|lower_leg|knee|(?<!up)leg/],
    ['hand', /hand|wrist|palm/], ['lowerarm', /forearm|lowerarm|lower_arm|elbow/],
    ['upperarm', /upperarm|upper_arm|(?<!fore)arm/], ['shoulder', /shoulder|clavicle|collar/],
    ['hips', /hips|pelvis|^hip$|^root$/], ['head', /head/], ['neck', /neck/],
    ['chest', /chest|upperchest|spine0?[23]|spine_0?[23]|ribcage|torso/], ['spine', /spine|abdomen|waist|lowerback/],
  ];
  const sideOf = name => {
    const t = name.split(/[._\-:\s]+/).filter(Boolean), low = name.toLowerCase().replace('mixamorig:', '').replace('mixamorig_', '');
    if (t.some(x => ['L', 'l', 'Left', 'left', 'LEFT'].includes(x)) || low.startsWith('left') || /(^|[^a-z])l_/.test(low) || /_l$/.test(low)) return 'L';
    if (t.some(x => ['R', 'r', 'Right', 'right', 'RIGHT'].includes(x)) || low.startsWith('right') || /(^|[^a-z])r_/.test(low) || /_r$/.test(low)) return 'R';
    return '';
  };
  const roleOf = name => {
    let n = name.toLowerCase();
    if (/index|middle|ring|pinky|thumb|finger|_end$|end$|top|twist|helper|roll|nub|ik/.test(n)) return null;   // ngón tay, đầu mút, xương phụ
    for (const pre of ['mixamorig:', 'mixamorig_', 'def-', 'def_', 'bip01 ', 'bip001 ', 'cc_base_', 'j_bip_c_', 'j_bip_l_', 'j_bip_r_']) n = n.replace(pre, '');
    n = n.replace(/(^|[._\-\s])(l|r|left|right)([._\-\s]|$)/g, ' ').replace(/^(left|right)/, '').replace(/\s/g, '').replace(/(left|right)$/, '').replace(/_(l|r)$/, '');
    for (const [role, pat] of ROLE_PATTERNS) if (pat.test(n)) return role;
    return null;
  };
  /* roles: {hips: jointIdx, upperarm_L: ...} — với chuỗi cột sống: spine = xương đầu, chest = xương cuối trước cổ */
  const mapRoles = names => {
    const roles = {};
    names.forEach((nm, k) => { const r = roleOf(nm); if (!r) return; const key = r + (sideOf(nm) ? '_' + sideOf(nm) : '');
      if (r === 'hips' && key in roles) { if (/hips|pelvis/i.test(nm) && !/hips|pelvis/i.test(names[roles[key]])) roles[key] = k; return; }   // 'root' chỉ là hông khi không có hips/pelvis
      if (['spine', 'neck'].includes(r) && key in roles) return; if (!(key in roles) || r === 'chest') roles[key] = (r === 'chest' && key in roles) ? roles[key] : k; });
    return roles;
  };

  // ---------------- khung xương chuẩn (tên Mixamo không tiền tố) ----------------
  const CANON = [
    // tên, cha, vị trí world (m) ở T-pose cao ~1.78 m, nhìn +Z, trái = +X
    ['Hips', null, [0, 1.00, 0]], ['Spine', 'Hips', [0, 1.10, 0.005]], ['Spine1', 'Spine', [0, 1.22, 0.01]], ['Spine2', 'Spine1', [0, 1.35, 0.005]],
    ['Neck', 'Spine2', [0, 1.50, -0.005]], ['Head', 'Neck', [0, 1.60, 0.015]], ['HeadTop_End', 'Head', [0, 1.78, 0.02]],
    ['LeftShoulder', 'Spine2', [0.06, 1.445, 0.0]], ['LeftArm', 'LeftShoulder', [0.175, 1.44, -0.01]], ['LeftForeArm', 'LeftArm', [0.45, 1.44, -0.012]],
    ['LeftHand', 'LeftForeArm', [0.70, 1.44, -0.01]], ['LeftHandEnd', 'LeftHand', [0.80, 1.44, 0.0]],
    ['RightShoulder', 'Spine2', [-0.06, 1.445, 0.0]], ['RightArm', 'RightShoulder', [-0.175, 1.44, -0.01]], ['RightForeArm', 'RightArm', [-0.45, 1.44, -0.012]],
    ['RightHand', 'RightForeArm', [-0.70, 1.44, -0.01]], ['RightHandEnd', 'RightHand', [-0.80, 1.44, 0.0]],
    ['LeftUpLeg', 'Hips', [0.09, 0.95, 0]], ['LeftLeg', 'LeftUpLeg', [0.09, 0.52, 0.005]], ['LeftFoot', 'LeftLeg', [0.09, 0.09, -0.02]],
    ['LeftToeBase', 'LeftFoot', [0.09, 0.02, 0.12]], ['LeftToe_End', 'LeftToeBase', [0.09, 0.02, 0.20]],
    ['RightUpLeg', 'Hips', [-0.09, 0.95, 0]], ['RightLeg', 'RightUpLeg', [-0.09, 0.52, 0.005]], ['RightFoot', 'RightLeg', [-0.09, 0.09, -0.02]],
    ['RightToeBase', 'RightFoot', [-0.09, 0.02, 0.12]], ['RightToe_End', 'RightToeBase', [-0.09, 0.02, 0.20]],
  ];
  const UE = { Hips: 'pelvis', Spine: 'spine_01', Spine1: 'spine_02', Spine2: 'spine_03', Neck: 'neck_01', Head: 'head', HeadTop_End: 'head_end',
    LeftShoulder: 'clavicle_l', LeftArm: 'upperarm_l', LeftForeArm: 'lowerarm_l', LeftHand: 'hand_l', LeftHandEnd: 'hand_l_end',
    RightShoulder: 'clavicle_r', RightArm: 'upperarm_r', RightForeArm: 'lowerarm_r', RightHand: 'hand_r', RightHandEnd: 'hand_r_end',
    LeftUpLeg: 'thigh_l', LeftLeg: 'calf_l', LeftFoot: 'foot_l', LeftToeBase: 'ball_l', LeftToe_End: 'ball_l_end',
    RightUpLeg: 'thigh_r', RightLeg: 'calf_r', RightFoot: 'foot_r', RightToeBase: 'ball_r', RightToe_End: 'ball_r_end' };
  const BVHG = { Hips: 'Hips', Spine: 'Spine', Spine1: 'Chest', Spine2: 'Chest2', Neck: 'Neck', Head: 'Head', HeadTop_End: 'HeadEnd',
    LeftShoulder: 'LeftCollar', LeftArm: 'LeftShoulder', LeftForeArm: 'LeftElbow', LeftHand: 'LeftWrist', LeftHandEnd: 'LeftFingerEnd',
    RightShoulder: 'RightCollar', RightArm: 'RightShoulder', RightForeArm: 'RightElbow', RightHand: 'RightWrist', RightHandEnd: 'RightFingerEnd',
    LeftUpLeg: 'LeftHip', LeftLeg: 'LeftKnee', LeftFoot: 'LeftAnkle', LeftToeBase: 'LeftToe', LeftToe_End: 'LeftToeEnd',
    RightUpLeg: 'RightHip', RightLeg: 'RightKnee', RightFoot: 'RightAnkle', RightToeBase: 'RightToe', RightToe_End: 'RightToeEnd' };
  const PRESETS = {
    mixamo: { label: 'Mixamo (mixamorig:…)', name: n => 'mixamorig:' + n, root: null },
    tripo: { label: 'Tripo (Armature + mixamorig:…)', name: n => 'mixamorig:' + n, root: 'Armature' },
    mixamo_plain: { label: 'Mixamo không tiền tố (Hips, Spine…)', name: n => n, root: null },
    unreal: { label: 'Unreal Mannequin (pelvis, spine_01…)', name: n => UE[n] || n, root: 'root' },
    bvh: { label: 'BVH chuẩn (Hips, Chest, LeftShoulder…)', name: n => BVHG[n] || n, root: null },
  };
  /* Đầu mút: BVH ghi thành "End Site" */
  const isEnd = n => /_End$|End$/.test(n);

  /* ---------------- Scene ----------------
     nodes[i] = {name, parent, children, t, r, s}; joints = [nodeIdx…] (thứ tự skin); ibm[k] (mat4 cột)
     meshes[m] = {pos, nrm, uv, jnt(Uint16 ×4), wgt(Float32 ×4), idx(Uint32), color, image:{bytes,mime}}
     anims[a] = {name, fps, n (số frame), tracks: Map nodeIdx → {r: Float32Array(n·4), t?: Float32Array(n·3)}} */
  const newScene = name => ({ name, source: 'builtin', nodes: [], joints: [], ibm: [], meshes: [], anims: [], extra: {} });
  const worldRest = (sc) => { const W = new Array(sc.nodes.length);
    const f = i => { if (W[i]) return W[i]; const n = sc.nodes[i]; const L = localMat(n); W[i] = n.parent == null ? L : M.m4mul(f(n.parent), L); return W[i]; };
    sc.nodes.forEach((_, i) => f(i)); return W; };
  const localMat = (n, rOverride, tOverride) => {
    let L = M.m4trs(tOverride || n.t, rOverride || n.r, n.s);
    if (n.preRot) { // FBX PreRotation: L = T · Rpre · R · S
      const Rp = M.m4trs([0, 0, 0], M.m32q(n.preRot)); const T = M.m4trs(tOverride || n.t); const RS = M.m4trs([0, 0, 0], rOverride || n.r, n.s);
      L = M.m4mul(M.m4mul(T, Rp), RS); }
    return L; };
  /* world của mọi node ở frame k của anim (hoặc tư thế nghỉ nếu anim null) */
  const worldAt = (sc, anim, k) => { const W = new Array(sc.nodes.length);
    const f = i => { if (W[i]) return W[i]; const n = sc.nodes[i]; let r = null, t = null;
      if (anim) { const tr = anim.tracks.get(i); if (tr) { if (tr.r) r = Array.from(tr.r.subarray(k * 4, k * 4 + 4)); if (tr.t) t = Array.from(tr.t.subarray(k * 3, k * 3 + 3)); } }
      const L = localMat(n, r, t); W[i] = n.parent == null ? L : M.m4mul(f(n.parent), L); return W[i]; };
    sc.nodes.forEach((_, i) => f(i)); return W; };
  const jointNames = sc => sc.joints.map(j => sc.nodes[j].name);
  /* role → nodeIdx. Sau khi đoán theo tên, suy thêm theo cây xương cho các bộ tên lạ
     (vd. BVH cổ điển: LeftCollar → LeftShoulder(=cánh tay) → LeftElbow → LeftWrist):
     thiếu cánh tay trên → cha của cẳng tay; thiếu đùi → cha của cẳng chân; thiếu bàn tay/chân → con của cẳng */
  const roles = sc => { const out = rolesAuto(sc); if (sc.roleMap) for (const k in sc.roleMap) { const v = sc.roleMap[k]; if (v == null || v < 0) delete out[k]; else if (sc.nodes[v]) out[k] = v; } return out; };   // định nghĩa rig do người dùng sửa sẽ đè lên
  const rolesAuto = sc => { const r = mapRoles(jointNames(sc)); const out = {}; for (const k in r) out[k] = sc.joints[r[k]];
    const js = new Set(sc.joints); const par = j => { const p = sc.nodes[j].parent; return p != null && js.has(p) ? p : null; };
    const kid = j => sc.nodes[j].children.find(c => js.has(c));
    for (const s of ['L', 'R']) {
      for (const [up, lo, end, clav] of [['upperarm', 'lowerarm', 'hand', 'shoulder'], ['upperleg', 'lowerleg', 'foot', null]]) {
        const U = up + '_' + s, Lo = lo + '_' + s, E = end + '_' + s;
        if (out[Lo] != null && (out[U] == null || out[U] === out[Lo])) { const p = par(out[Lo]); if (p != null) { out[U] = p; if (clav && out[clav + '_' + s] === p) { const pp = par(p); if (pp != null && pp !== out.hips) out[clav + '_' + s] = pp; else delete out[clav + '_' + s]; } } }
        if (out[Lo] != null && out[E] == null) { const c = kid(out[Lo]); if (c != null) out[E] = c; }
        if (out[U] != null && out[Lo] == null) { const c = kid(out[U]); if (c != null) out[Lo] = c; }
      } }
    if (out.hips == null && sc.joints.length) out.hips = sc.joints.find(j => par(j) == null);
    return out; };

  /* Khung xương dựng sẵn theo preset (tư thế T, xoay nghỉ = đơn vị, nên xoay cục bộ BVH = xoay glTF) */
  const buildSkeleton = (preset = 'mixamo', height = 1.78, withMesh = true) => {
    const P = PRESETS[preset] || PRESETS.mixamo, s = height / 1.78, sc = newScene('Mannequin_' + preset); sc.source = 'builtin'; sc.preset = preset;
    let rootIdx = null;
    if (P.root) { sc.nodes.push({ name: P.root, parent: null, children: [], t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }); rootIdx = 0; }
    const idx = {}; const pos = {};
    for (const [n, par, p] of CANON) {
      const wp = M.scl(p, s); pos[n] = wp; const parent = par ? idx[par] : rootIdx; const pw = par ? pos[par] : [0, 0, 0];
      const node = { name: P.name(n), canon: n, parent, children: [], t: M.sub(wp, pw), r: [0, 0, 0, 1], s: [1, 1, 1] };
      sc.nodes.push(node); idx[n] = sc.nodes.length - 1; if (parent != null) sc.nodes[parent].children.push(idx[n]);
      sc.joints.push(idx[n]);
    }
    if (rootIdx != null) sc.nodes[0].children = [idx.Hips];
    const W = worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j]));
    if (withMesh) sc.meshes.push(mannequinMesh(sc, idx, pos, s));
    return sc;
  };

  /* Ma-nơ-canh: hộp/khối thuôn dọc từng đoạn xương, skin cứng vào xương cha + khối cầu ở khớp (pha 2 xương) */
  const mannequinMesh = (sc, idx, pos, s) => {
    const P = [], N = [], J = [], Wt = [], I = [];
    const jk = name => sc.joints.indexOf(idx[name]);
    const addPrism = (a, b, ra, rb, ja, jb, sides = 10, blend = 0.0) => {
      const d = M.norm(M.sub(b, a)); let u = Math.abs(d[1]) < 0.9 ? M.norm(M.cross(d, [0, 1, 0])) : M.norm(M.cross(d, [1, 0, 0])); const v = M.cross(d, u);
      const base = P.length / 3; const rings = 4;
      for (let r = 0; r <= rings; r++) { const t = r / rings, c = M.lerp3(a, b, t), rad = ra + (rb - ra) * t;
        // pha weight ở 2 đầu đoạn: gần đầu a pha với xương cha của a (mềm khớp)
        const wb = blend > 0 ? M.smooth01((t - (1 - blend)) / blend) : 0;
        for (let k = 0; k < sides; k++) { const an = 2 * Math.PI * k / sides, dir = M.add(M.scl(u, Math.cos(an)), M.scl(v, Math.sin(an)));
          P.push(...M.add(c, M.scl(dir, rad))); N.push(...dir);
          if (jb != null && wb > 0) { J.push(ja, jb, 0, 0); Wt.push(1 - wb, wb, 0, 0); } else { J.push(ja, 0, 0, 0); Wt.push(1, 0, 0, 0); } } }
      for (let r = 0; r < rings; r++) for (let k = 0; k < sides; k++) { const a0 = base + r * sides + k, a1 = base + r * sides + (k + 1) % sides, b0 = a0 + sides, b1 = a1 + sides; I.push(a0, b0, a1, a1, b0, b1); }
      for (const [ring, flip] of [[0, true], [rings, false]]) { const cidx = P.length / 3, c = ring ? b : a; P.push(...c); N.push(...(flip ? M.scl(d, -1) : d));
        const jj = ring && jb != null && blend > 0 ? jb : ja; J.push(jj, 0, 0, 0); Wt.push(1, 0, 0, 0);
        for (let k = 0; k < sides; k++) { const x0 = base + ring * sides + k, x1 = base + ring * sides + (k + 1) % sides; if (flip) I.push(cidx, x1, x0); else I.push(cidx, x0, x1); } }
    };
    const addSphere = (c, r, j, lat = 8, lon = 12) => { const base = P.length / 3;
      for (let i = 0; i <= lat; i++) { const th = Math.PI * i / lat; for (let k = 0; k <= lon; k++) { const ph = 2 * Math.PI * k / lon;
        const d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; P.push(...M.add(c, M.scl(d, r))); N.push(...d); J.push(j, 0, 0, 0); Wt.push(1, 0, 0, 0); } }
      for (let i = 0; i < lat; i++) for (let k = 0; k < lon; k++) { const a = base + i * (lon + 1) + k, b = a + lon + 1; I.push(a, a + 1, b, a + 1, b + 1, b); } };
    const R = x => x * s;
    // thân
    addPrism(pos.Hips, pos.Spine, R(0.13), R(0.12), jk('Hips'), jk('Spine'), 12, 0.4);
    addPrism(pos.Spine, pos.Spine1, R(0.12), R(0.125), jk('Spine'), jk('Spine1'), 12, 0.4);
    addPrism(pos.Spine1, pos.Spine2, R(0.125), R(0.14), jk('Spine1'), jk('Spine2'), 12, 0.4);
    addPrism(pos.Spine2, pos.Neck, R(0.14), R(0.07), jk('Spine2'), jk('Neck'), 12, 0.3);
    addPrism(pos.Neck, pos.Head, R(0.05), R(0.055), jk('Neck'), jk('Head'), 10, 0.4);
    addSphere(M.add(pos.Head, [0, R(0.09), R(0.01)]), R(0.11), jk('Head'));
    for (const S of ['Left', 'Right']) {
      addPrism(pos[S + 'Shoulder'], pos[S + 'Arm'], R(0.05), R(0.055), jk(S + 'Shoulder'), jk(S + 'Arm'), 10, 0.5);
      addPrism(pos[S + 'Arm'], pos[S + 'ForeArm'], R(0.055), R(0.045), jk(S + 'Arm'), jk(S + 'ForeArm'), 10, 0.25);
      addPrism(pos[S + 'ForeArm'], pos[S + 'Hand'], R(0.045), R(0.035), jk(S + 'ForeArm'), jk(S + 'Hand'), 10, 0.2);
      addPrism(pos[S + 'Hand'], pos[S + 'HandEnd'], R(0.04), R(0.03), jk(S + 'Hand'), null, 8);
      addSphere(pos[S + 'Arm'], R(0.058), jk(S + 'Arm')); addSphere(pos[S + 'ForeArm'], R(0.047), jk(S + 'ForeArm'));
      addPrism(pos[S + 'UpLeg'], pos[S + 'Leg'], R(0.08), R(0.06), jk(S + 'UpLeg'), jk(S + 'Leg'), 12, 0.2);
      addPrism(pos[S + 'Leg'], pos[S + 'Foot'], R(0.058), R(0.045), jk(S + 'Leg'), jk(S + 'Foot'), 12, 0.15);
      addSphere(pos[S + 'Leg'], R(0.06), jk(S + 'Leg'));
      const heel = M.add(pos[S + 'Foot'], [0, -R(0.05), -R(0.05)]);
      addPrism(heel, pos[S + 'ToeBase'], R(0.045), R(0.045), jk(S + 'Foot'), null, 8);
      addPrism(pos[S + 'ToeBase'], pos[S + 'Toe_End'], R(0.04), R(0.03), jk(S + 'ToeBase'), null, 8);
    }
    return { name: 'Mannequin', pos: new Float32Array(P), nrm: new Float32Array(N), uv: null, jnt: new Uint16Array(J), wgt: new Float32Array(Wt),
      idx: new Uint32Array(I), color: [0.72, 0.74, 0.80, 1], image: null };
  };

  /* Sắp các node theo thứ tự cha trước con */
  const order = sc => { const out = [], seen = new Set(); const v = i => { if (seen.has(i)) return; const p = sc.nodes[i].parent; if (p != null) v(p); seen.add(i); out.push(i); };
    sc.nodes.forEach((_, i) => v(i)); return out; };
  /* Chiều cao (m) từ mesh ở tư thế nghỉ (skin) hoặc từ khớp */
  const height = sc => { const W = worldRest(sc); let lo = 1e9, hi = -1e9;
    if (sc.meshes.length) { for (const m of sc.meshes) { const Pk = skinPositions(sc, m, W); for (let i = 1; i < Pk.length; i += 3) { lo = Math.min(lo, Pk[i]); hi = Math.max(hi, Pk[i]); } } }
    else for (const j of sc.joints) { const y = W[j][13]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return { lo, hi, h: hi - lo }; };
  /* LBS trên CPU (dùng cho kiểm thử + tính chiều cao) */
  const skinPositions = (sc, m, W) => { const n = m.pos.length / 3, out = new Float32Array(n * 3);
    if (!sc.joints.length) return Float32Array.from(m.pos);   // v8 tích hợp: mesh chưa rig — vị trí skin = vị trí nghỉ (trước đây S[0] undefined → SK.height ném lỗi, giết vòng lặp vẽ)
    const S = sc.joints.map((j, k) => M.m4mul(W[j], sc.ibm[k]));
    for (let v = 0; v < n; v++) { let x = 0, y = 0, z = 0; const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
      for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= 0) continue; const Sk = S[m.jnt[v * 4 + c]]; if (!Sk) continue; const q = M.m4pt(Sk, p); x += w * q[0]; y += w * q[1]; z += w * q[2]; }
      out[v * 3] = x; out[v * 3 + 1] = y; out[v * 3 + 2] = z; } return out; };
  return { ROLE_PATTERNS, sideOf, roleOf, mapRoles, CANON, PRESETS, isEnd, newScene, worldRest, worldAt, localMat, jointNames, roles, rolesAuto, buildSkeleton, order, height, skinPositions };
})();
