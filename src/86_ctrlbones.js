"use strict";
/* ===================================================================================
   86_ctrlbones.js — XƯƠNG CTRL THẬT TRONG VIEWPORT + BONE LAYERS (Đội B, v9)
   Gap audit §2: #1 (xương CTRL thật), #9 (kéo CTRL trên viewport — phần logic),
   #13 (CTRL ngón tay), #14 (bone layers thật).

   QUYẾT ĐỊNH THIẾT KẾ (đọc kỹ trước khi tích hợp):
   - CTRL là node ẢO gắn vào scene (sc.ctrlbones.nodes), KHÔNG push vào sc.nodes /
     sc.joints. Lý do: sc.nodes/sc.joints là dữ liệu deform thật — thêm node vào đó
     sẽ lệch chỉ số joint trong texture GPU (VIEW.poseW), lệch ibm/skin và LỌT VÀO
     FILE XUẤT (GLB/FBX/BVH) nếu đội tích hợp quên strip (audit §3.6 cấm). Node ảo
     có vị trí thế giới riêng, hình lấy từ CTRL.LIB, màu theo bên, điều khiển xương
     deform qua POSE.solveChain / setWorldPos / fingerIK — hiệu quả dùng giống hệt
     xương CTRL thật, nhưng không bao giờ chạm tới dữ liệu xuất. stripCheck() kiểm
     chứng điều này (luôn PASS theo thiết kế).
   - CTRL chỉ tồn tại khi bật (sc.ctrlbones.visible): tắt → không vẽ, không bắt
     chuột, pose gốc không đổi (không ghi gì vào clip khi tắt).
   - Logic thuần, không chạm DOM (giống IKFK2). UI ở 87_ui_ctrlbones.js.
   - Mọi hàm kiểm tra xương tồn tại trước khi dùng: thiếu → {ok:false, missing:[...]}.
   =================================================================================== */
const CTRLBONES = (() => {
  const hasCTRL = () => typeof CTRL !== 'undefined';
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';

  /* ---------------- hằng số ---------------- */
  const LAYERS = ['deform', 'ctrl', 'pole'];
  const LAYER_VI = { deform: 'Deform (xương thật)', ctrl: 'CTRL (xương điều khiển)', pole: 'Pole (cực khuỷu/gối)' };
  const SIDE_COLORS = { L: [0.25, 0.7, 1], R: [1, 0.45, 0.3], C: [1, 0.85, 0.25] }; // trái xanh dương · phải đỏ · giữa vàng (khớp CTRL.autoColor)
  const SIDE_VI = { L: 'Trái', R: 'Phải', C: 'Giữa' };
  const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  const FINGER_VI = { Thumb: 'Ngón cái', Index: 'Ngón trỏ', Middle: 'Ngón giữa', Ring: 'Ngón áp út', Pinky: 'Ngón út' };
  const FINGER_RE = /(thumb|index|middle|ring|pinky)/i;
  const SHAPES_FALLBACK = ['circle', 'arrow', 'box', 'diamond', 'sphere', 'cross', 'pin'];
  const SHAPE_VI_FALLBACK = { circle: 'Vòng tròn', arrow: 'Mũi tên', box: 'Hộp', diamond: 'Thoi', sphere: 'Cầu', cross: 'Chữ thập', pin: 'Ghim' };

  /* Định nghĩa CTRL theo vai trò. kind: master | joint | effector (đầu chuỗi IK)
     | pole (cực) | finger. size = tỉ lệ so với chiều cao H của rig. */
  const ROLE_DEFS = [
    { role: 'master', label: 'Master (cả người)', jointRole: 'hips', kind: 'master', shape: 'arrows4', size: 0.16, layer: 'ctrl', group: 'core', parentRole: null },
    { role: 'hips', label: 'Hông', jointRole: 'hips', kind: 'joint', shape: 'circle', size: 0.13, layer: 'ctrl', group: 'core', parentRole: 'master' },
    { role: 'spine', label: 'Lưng', jointRole: 'spine', kind: 'joint', shape: 'circle', size: 0.10, layer: 'ctrl', group: 'core', parentRole: 'hips' },
    { role: 'chest', label: 'Ngực', jointRole: 'chest', kind: 'joint', shape: 'diamond', size: 0.10, layer: 'ctrl', group: 'core', parentRole: 'spine' },
    { role: 'neck', label: 'Cổ', jointRole: 'neck', kind: 'joint', shape: 'circle', size: 0.06, layer: 'ctrl', group: 'core', parentRole: 'chest' },
    { role: 'head', label: 'Đầu', jointRole: 'head', kind: 'joint', shape: 'sphere', size: 0.09, layer: 'ctrl', group: 'core', parentRole: 'neck' },
    { role: 'shoulder_L', label: 'Vai trái', jointRole: 'shoulder_L', kind: 'joint', shape: 'arrow', size: 0.05, layer: 'ctrl', group: 'limbs', parentRole: 'chest' },
    { role: 'shoulder_R', label: 'Vai phải', jointRole: 'shoulder_R', kind: 'joint', shape: 'arrow', size: 0.05, layer: 'ctrl', group: 'limbs', parentRole: 'chest' },
    { role: 'hand_L', label: 'Bàn tay trái', jointRole: 'hand_L', kind: 'effector', shape: 'sphere', size: 0.06, layer: 'ctrl', group: 'limbs', parentRole: 'shoulder_L', chainKey: 'armL' },
    { role: 'hand_R', label: 'Bàn tay phải', jointRole: 'hand_R', kind: 'effector', shape: 'sphere', size: 0.06, layer: 'ctrl', group: 'limbs', parentRole: 'shoulder_R', chainKey: 'armR' },
    { role: 'foot_L', label: 'Bàn chân trái', jointRole: 'foot_L', kind: 'effector', shape: 'foot', size: 0.06, layer: 'ctrl', group: 'limbs', parentRole: 'hips', chainKey: 'legL' },
    { role: 'foot_R', label: 'Bàn chân phải', jointRole: 'foot_R', kind: 'effector', shape: 'foot', size: 0.06, layer: 'ctrl', group: 'limbs', parentRole: 'hips', chainKey: 'legR' },
    { role: 'toe_L', label: 'Ngón chân trái', jointRole: 'toe_L', kind: 'joint', shape: 'halfring', size: 0.04, layer: 'ctrl', group: 'limbs', parentRole: 'foot_L' },
    { role: 'toe_R', label: 'Ngón chân phải', jointRole: 'toe_R', kind: 'joint', shape: 'halfring', size: 0.04, layer: 'ctrl', group: 'limbs', parentRole: 'foot_R' },
    { role: 'poleArm_L', label: 'Cực khuỷu trái', jointRole: 'lowerarm_L', kind: 'pole', shape: 'pin', size: 0.05, layer: 'pole', group: 'poles', parentRole: 'hand_L', chainKey: 'armL' },
    { role: 'poleArm_R', label: 'Cực khuỷu phải', jointRole: 'lowerarm_R', kind: 'pole', shape: 'pin', size: 0.05, layer: 'pole', group: 'poles', parentRole: 'hand_R', chainKey: 'armR' },
    { role: 'poleLeg_L', label: 'Cực gối trái', jointRole: 'lowerleg_L', kind: 'pole', shape: 'pin', size: 0.05, layer: 'pole', group: 'poles', parentRole: 'foot_L', chainKey: 'legL' },
    { role: 'poleLeg_R', label: 'Cực gối phải', jointRole: 'lowerleg_R', kind: 'pole', shape: 'pin', size: 0.05, layer: 'pole', group: 'poles', parentRole: 'foot_R', chainKey: 'legR' },
  ];
  const GROUP_VI = { core: 'Thân', limbs: 'Tay/chân', poles: 'Cực', fingers: 'Ngón tay' };
  const KIND_VI = { master: 'Tổng', joint: 'Khớp', effector: 'Đầu chuỗi IK', pole: 'Cực', finger: 'Ngón tay' };

  /* ---------------- trạng thái theo scene (đúng mẫu audit §3.1) ---------------- */
  function st(sc) {
    if (!sc.ctrlbones) sc.ctrlbones = {
      visible: false,
      layers: { deform: true, ctrl: true, pole: true },
      locked: false, hideDeform: false,
      selected: null,
      nodes: [], nextId: 1,
      colors: { L: SIDE_COLORS.L.slice(), R: SIDE_COLORS.R.slice(), C: SIDE_COLORS.C.slice() },
      shapes: {}, sizes: {},
      builtFor: null,
    };
    const s = sc.ctrlbones;
    if (!s.layers) s.layers = { deform: true, ctrl: true, pole: true };
    if (!s.colors) s.colors = { L: SIDE_COLORS.L.slice(), R: SIDE_COLORS.R.slice(), C: SIDE_COLORS.C.slice() };
    if (!s.shapes) s.shapes = {};
    if (!s.sizes) s.sizes = {};
    if (!s.nodes) s.nodes = [];
    if (s.nextId == null) s.nextId = s.nodes.length + 1;
    return s;
  }
  const hex = c => '#' + c.map(v => Math.round(M.clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  const unhex = h => { try { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); } catch (e) { return [1, 1, 1]; } };
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  const sideOfRole = role => role.slice(-2) === '_L' ? 'L' : role.slice(-2) === '_R' ? 'R' : 'C';
  const sideOfJoint = (sc, j) => { const sd = hasSK() ? SK.sideOf(sc.nodes[j].name) : ''; return sd === 'L' || sd === 'R' ? sd : 'C'; };
  function shapeNames() { if (hasCTRL() && CTRL.TYPES) return CTRL.TYPES.slice(); return SHAPES_FALLBACK.slice(); }
  function shapeLabel(n) { if (hasCTRL() && CTRL.TYPE_VI && CTRL.TYPE_VI[n]) return CTRL.TYPE_VI[n]; return SHAPE_VI_FALLBACK[n] || n; }

  /* ---------------- giải tham chiếu ---------------- */
  function resolveJoint(sc, ref) {
    if (ref == null) return null;
    if (typeof ref === 'number') return sc.joints.indexOf(ref) >= 0 ? ref : null;
    if (!hasSK()) return null;
    const R = SK.roles(sc);
    if (R[ref] != null) return R[ref];
    const j = sc.nodes.findIndex(n => n.name === ref || n.canon === ref);
    return j >= 0 && sc.joints.indexOf(j) >= 0 ? j : null;
  }
  /* chuỗi ngón tay: dùng IKFK2.fingerChains nếu có, không thì quét theo tên (cùng regex) */
  function scanFingers(sc) {
    const R = hasSK() ? SK.roles(sc) : {}, out = { L: {}, R: {} };
    for (const s of ['L', 'R']) {
      const hand = R['hand_' + s]; if (hand == null) continue;
      for (const k of sc.nodes[hand].children.filter(c => sc.joints.indexOf(c) >= 0)) {
        const m = sc.nodes[k].name.match(FINGER_RE); if (!m) continue;
        const fn = cap(m[1]); if (out[s][fn]) continue;
        const chain = [k]; let c = k;
        for (;;) { const ch = sc.nodes[c].children.filter(x => sc.joints.indexOf(x) >= 0 && FINGER_RE.test(sc.nodes[x].name)); if (!ch.length) break; c = ch[0]; chain.push(c); }
        out[s][fn] = chain;
      }
    }
    return out;
  }
  function fingerChains(sc) {
    if (hasIKFK2() && IKFK2.fingerChains) { try { return IKFK2.fingerChains(sc); } catch (e) { /* rớt xuống quét tay */ } }
    return scanFingers(sc);
  }
  function chainsOf(sc) { return hasPOSE() ? POSE.chainsOf(sc) : {}; }

  /* ---------------- mô tả rig ---------------- */
  function describe(sc) {
    if (!sc || !sc.joints) return { ok: false, missing: ['rig chưa có xương'] };
    const R = hasSK() ? SK.roles(sc) : {};
    const present = [], missing = [];
    for (const d of ROLE_DEFS) { if (R[d.jointRole] != null) present.push(d.role); else missing.push(d.label + ' (' + d.jointRole + ')'); }
    const fc = fingerChains(sc);
    const fingers = { L: Object.keys(fc.L), R: Object.keys(fc.R) };
    const s = st(sc);
    return { ok: true, roles: present, missingRoles: missing, fingers,
      fingerCount: fingers.L.length + fingers.R.length,
      ctrlCount: s.nodes.length,
      byLayer: { deform: s.nodes.filter(n => n.layer === 'deform').length, ctrl: s.nodes.filter(n => n.layer === 'ctrl').length, pole: s.nodes.filter(n => n.layer === 'pole').length },
      missing };
  }

  /* ---------------- tạo CTRL ---------------- */
  function mkNode(s, sc, def, joint, W, H, o) {
    const side = sideOfRole(def.role);
    const shape = (o.shapes && o.shapes[def.role]) || s.shapes[def.role] || def.shape;
    const sizeFrac = (o.sizes && o.sizes[def.role]) || s.sizes[def.role] || def.size;
    const color = ((o.colors && o.colors[side]) || s.colors[side] || SIDE_COLORS[side]).slice();
    let pos = W ? M.m4pos(W[joint]).slice() : [0, 0, 0];
    if (def.kind === 'pole') { // cực: vị trí mặc định từ POSE.poleOf (hình học tức thời)
      try { const ch = chainsOf(sc)[def.chainKey]; if (ch) pos = POSE.poleOf(W, ch, sc).slice(); } catch (e) { /* giữ vị trí khớp giữa */ }
    }
    const restJoint = W ? M.m4pos(W[joint]).slice() : pos.slice();
    return { id: s.nextId++, name: 'CTRL_' + def.role, role: def.role, label: def.label,
      kind: def.kind, layer: def.layer, group: def.group, parentRole: def.parentRole || null,
      joint, chainKey: def.chainKey || null, side,
      shape, color, sizeFrac, size: sizeFrac * H,
      restPos: pos.slice(), pos: pos.slice(),
      restJoint, offset: M.sub(pos, restJoint), poleDefault: def.kind === 'pole' ? pos.slice() : null,
      finger: null, stale: false };
  }
  /* tạo 1 nhóm vai trò (core | limbs | poles). Bỏ qua vai trò đã có trừ khi o.rebuild. */
  function buildGroup(sc, group, o) {
    o = o || {};
    const s = st(sc);
    if (!sc || !sc.joints || !sc.joints.length) return { ok: false, created: 0, missing: ['rig chưa có xương'] };
    if (!hasSK() || !hasPOSE()) return { ok: false, created: 0, missing: ['chưa nạp SK/POSE'] };
    const R = SK.roles(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const created = [], missing = [];
    for (const def of ROLE_DEFS) {
      if (def.group !== group) continue;
      if (!o.rebuild && s.nodes.some(n => n.role === def.role)) continue;
      const j = R[def.jointRole];
      if (j == null) { missing.push(def.label + ' (' + def.jointRole + ')'); continue; }
      if (def.kind === 'pole' && !chainsOf(sc)[def.chainKey]) { missing.push(def.label + ' (không có chuỗi ' + def.chainKey + ')'); continue; }
      const nd = mkNode(s, sc, def, j, W, H, o);
      s.nodes.push(nd); created.push(nd);
    }
    return { ok: created.length > 0 || missing.length === 0, created: created.length, nodes: created, missing };
  }
  /* tạo CTRL ngón tay: 5 ngón × 3 đốt/bên. Rig chỉ có ngón trỏ → chỉ tạo ngón trỏ,
     các ngón khác báo thiếu (graceful, không crash) — đúng audit gap 13. */
  function buildFingers(sc, o) {
    o = o || {};
    const s = st(sc);
    if (!sc || !sc.joints || !sc.joints.length) return { ok: false, created: 0, missing: ['rig chưa có xương'] };
    if (!hasSK()) return { ok: false, created: 0, missing: ['chưa nạp SK'] };
    const W = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const fc = fingerChains(sc), created = [], missing = [];
    for (const side of ['L', 'R']) {
      for (const fn of FINGERS) {
        const ch = fc[side][fn];
        if (!ch) { missing.push(FINGER_VI[fn] + ' ' + (side === 'L' ? 'trái' : 'phải')); continue; }
        const bj = ch.slice(0, Math.min(3, ch.length));
        bj.forEach((j, i) => {
          const role = 'finger_' + side + '_' + fn + '_' + (i + 1);
          if (!o.rebuild && s.nodes.some(n => n.role === role)) return;
          const shape = (o.shapes && o.shapes[role]) || s.shapes[role] || s.shapes.finger || 'circle';
          const sizeFrac = (o.sizes && o.sizes[role]) || s.sizes[role] || s.sizes.finger || 0.012;
          const color = ((o.colors && o.colors[side]) || s.colors[side] || SIDE_COLORS[side]).slice();
          const pos = M.m4pos(W[j]).slice();
          s.nodes.push({ id: s.nextId++, name: 'CTRL_' + role, role,
            label: FINGER_VI[fn] + ' ' + (side === 'L' ? 'trái' : 'phải') + ' đốt ' + (i + 1),
            kind: 'finger', layer: 'ctrl', group: 'fingers',
            parentRole: i === 0 ? 'hand_' + side : 'finger_' + side + '_' + fn + '_' + i,
            joint: j, chainKey: null, side, shape, color, sizeFrac, size: sizeFrac * H,
            restPos: pos.slice(), pos: pos.slice(), restJoint: pos.slice(), offset: [0, 0, 0],
            poleDefault: null, finger: fn, stale: false });
          created.push(role);
        });
      }
    }
    return { ok: created.length > 0, created: created.length, nodes: created, missing };
  }
  /* tạo theo nhóm (UI chạy từng bước có tiến trình + hủy): groups = ['core','limbs','poles','fingers'] */
  function buildGroups(sc, groups, o) {
    o = o || {};
    const s = st(sc);
    if (o.rebuild) { s.nodes.length = 0; s.selected = null; }
    let created = 0; const missing = []; const nodes = [];
    for (const g of groups) {
      const r = g === 'fingers' ? buildFingers(sc, o) : buildGroup(sc, g, o);
      created += r.created || 0;
      if (r.nodes) nodes.push.apply(nodes, r.nodes);
      if (r.missing) missing.push.apply(missing, r.missing);
      if (r.ok === false && !r.created) return { ok: false, created, missing, nodes };
    }
    s.builtFor = sc.name || null;
    if (o.visible != null) s.visible = !!o.visible;
    return { ok: created > 0 || s.nodes.length > 0, created, total: s.nodes.length, missing, nodes };
  }
  /* tạo toàn bộ CTRL cho rig (mặc định không rebuild nếu đã có) */
  function build(sc, o) {
    o = o || {};
    const s = st(sc);
    if (s.nodes.length && !o.rebuild) return { ok: true, created: 0, total: s.nodes.length, existing: s.nodes.length, missing: [] };
    return buildGroups(sc, ['core', 'limbs', 'poles', 'fingers'], o);
  }
  function clear(sc) { const s = st(sc); const n = s.nodes.length; s.nodes.length = 0; s.selected = null; return { ok: true, cleared: n }; }

  /* ---------------- truy vấn / chọn ---------------- */
  function list(sc) { return st(sc).nodes.slice(); }
  function getCtrl(sc, id) {
    const s = st(sc);
    if (id == null) return null;
    return s.nodes.find(n => n.id === id || n.role === id || n.name === id) || null;
  }
  function visibleCtrls(sc) {
    const s = st(sc);
    if (!s.visible) return [];
    return s.nodes.filter(n => !n.stale && s.layers[n.layer] !== false);
  }
  function select(sc, id) { const s = st(sc); const c = id == null ? null : getCtrl(sc, id); s.selected = c ? c.id : null; return c; }
  function selected(sc) { const s = st(sc); return s.selected == null ? null : getCtrl(sc, s.selected); }

  /* ---------------- hiện/ẩn · layer · khóa ---------------- */
  function setVisible(sc, v) { const s = st(sc); s.visible = !!v; if (!s.visible) s.selected = null; return { ok: true, visible: s.visible }; }
  function setLayer(sc, layer, v) {
    const s = st(sc);
    if (LAYERS.indexOf(layer) < 0) return { ok: false, missing: ['không có layer: ' + layer] };
    s.layers[layer] = !!v; return { ok: true, layer, visible: s.layers[layer], layers: { deform: s.layers.deform, ctrl: s.layers.ctrl, pole: s.layers.pole } };
  }
  const setLayerVisible = setLayer;
  function setDeformLocked(sc, v) { const s = st(sc); s.locked = !!v; return { ok: true, locked: s.locked }; }
  function setDeformHidden(sc, v) { const s = st(sc); s.hideDeform = !!v; return { ok: true, hideDeform: s.hideDeform }; }
  /* xương deform có được vẽ không: layer deform bật VÀ không bị ẩn khi đang điều khiển */
  function deformVisible(sc) { const s = st(sc); return s.layers.deform !== false && !(s.hideDeform && s.visible); }
  /* xương deform có được chọn bằng chuột không: khóa chỉ có hiệu lực khi CTRL đang bật */
  function deformPickable(sc) { const s = st(sc); return !(s.locked && s.visible); }

  /* ---------------- hình / màu / cỡ ---------------- */
  function setShape(sc, id, shape) {
    const c = getCtrl(sc, id);
    if (!c) return { ok: false, missing: ['không có CTRL: ' + id] };
    if (shapeNames().indexOf(shape) < 0) return { ok: false, missing: ['hình không có: ' + shape] };
    c.shape = shape; st(sc).shapes[c.role] = shape; return { ok: true, control: c };
  }
  /* đổi hình cho cả vai trò (áp cho CTRL hiện có + nhớ cho lần tạo sau) */
  function setShapeForRole(sc, role, shape) {
    if (shapeNames().indexOf(shape) < 0) return { ok: false, missing: ['hình không có: ' + shape] };
    const s = st(sc); s.shapes[role] = shape;
    let n = 0;
    for (const c of s.nodes) if (c.role === role || c.role.indexOf(role + '_') === 0 || (role === 'pole' && c.kind === 'pole') || (role === 'finger' && c.kind === 'finger')) { c.shape = shape; n++; }
    return { ok: true, changed: n, shape };
  }
  function setColor(sc, side, color) {
    const s = st(sc);
    if (['L', 'R', 'C'].indexOf(side) < 0) return { ok: false, missing: ['bên không có: ' + side + ' (dùng L/R/C)'] };
    const c = Array.isArray(color) ? color.slice() : unhex(String(color));
    s.colors[side] = c;
    let n = 0; for (const nd of s.nodes) if (nd.side === side) { nd.color = c.slice(); n++; }
    return { ok: true, side, color: c, changed: n };
  }
  function setColorForCtrl(sc, id, color) {
    const c = getCtrl(sc, id);
    if (!c) return { ok: false, missing: ['không có CTRL: ' + id] };
    c.color = Array.isArray(color) ? color.slice() : unhex(String(color));
    return { ok: true, control: c };
  }
  function setSize(sc, id, sizeM) {
    const c = getCtrl(sc, id);
    if (!c || !(+sizeM > 0)) return { ok: false, missing: ['CTRL/cỡ không hợp lệ: ' + id] };
    c.size = +sizeM; return { ok: true, control: c };
  }
  function resetColors(sc) {
    const s = st(sc);
    s.colors = { L: SIDE_COLORS.L.slice(), R: SIDE_COLORS.R.slice(), C: SIDE_COLORS.C.slice() };
    for (const nd of s.nodes) nd.color = s.colors[nd.side].slice();
    return { ok: true };
  }

  /* ---------------- cập nhật vị trí CTRL theo tư thế hiện tại ---------------- */
  function update(sc, W, offset, o) {
    o = o || {};
    const s = st(sc);
    if (!W) return { ok: false, missing: ['chưa có ma trận thế giới W'] };
    const off = offset || [0, 0, 0];
    let updated = 0; const missing = [];
    for (const nd of s.nodes) {
      if (nd.joint == null || !sc.nodes[nd.joint]) { nd.stale = true; missing.push(nd.label); continue; }
      nd.stale = false;
      if (nd.kind === 'pole' && !o.resetPoles) continue; // cực giữ vị trí người dùng đã kéo
      nd.pos = M.add(M.add(M.m4pos(W[nd.joint]), nd.offset), off);
      updated++;
    }
    return { ok: true, updated, missing };
  }

  /* ---------------- hình CTRL → đường vẽ (dùng CTRL.LIB khi có) ---------------- */
  function shapeLinesAt(sc, nd, W, offset) {
    const off = offset || [0, 0, 0];
    const H = (hasSK() ? SK.height(sc).h : 0) || 1;
    const col = [nd.color[0], nd.color[1], nd.color[2], 1];
    if (hasCTRL() && CTRL.shapeLines) {
      const s = { type: nd.shape, size: nd.sizeFrac || nd.size / H, rot: [0, 0, 0], off: [0, 0, 0], along: 0, color: nd.color.slice() };
      const segs = CTRL.shapeLines(sc, nd.joint, s, W);
      if (segs.length) {
        const jp = M.m4pos(W[nd.joint]);
        const d = M.add(M.sub(nd.pos, jp), off);
        return segs.map(seg => [[M.add(seg[0], d), col], [M.add(seg[1], d), col]]);
      }
    }
    // Dự phòng khi CTRL chưa nạp: 2 vòng tròn vuông góc quanh tâm CTRL
    const c = M.add(nd.pos, off), r = nd.size || 0.05 * H, out = [];
    const ring = (ax) => { let u = Math.abs(ax[1]) < 0.9 ? M.norm(M.cross(ax, [0, 1, 0])) : M.norm(M.cross(ax, [1, 0, 0])); const v = M.cross(ax, u);
      const pts = []; for (let i = 0; i <= 24; i++) { const a = i / 24 * 2 * Math.PI; pts.push(M.add(c, M.add(M.scl(u, Math.cos(a) * r), M.scl(v, Math.sin(a) * r)))); }
      for (let i = 0; i < pts.length - 1; i++) out.push([[pts[i], col], [pts[i + 1], col]]); };
    ring([0, 1, 0]); ring([0, 0, 1]);
    return out;
  }
  /* overlay cho S.hooks: {lines, handles, labels} — UI đẩy vào VIEW.overlay */
  function overlay(sc, W, offset) {
    const lines = [], handles = [], labels = [];
    const s = st(sc);
    for (const nd of visibleCtrls(sc)) {
      const col = s.selected === nd.id ? [1, 1, 1, 1] : [nd.color[0], nd.color[1], nd.color[2], 1];
      for (const seg of shapeLinesAt(sc, nd, W, offset)) {
        if (s.selected === nd.id) lines.push([[seg[0][0], col], [seg[1][0], col]]);
        else lines.push(seg);
      }
      handles.push([M.add(nd.pos, offset || [0, 0, 0]), col]);
      labels.push({ id: nd.id, name: nd.label, pos: M.add(nd.pos, offset || [0, 0, 0]) });
    }
    return { lines, handles, labels };
  }
  /* bắt chuột: chạm hình CTRL nào (trả node CTRL hoặc null). pr = VIEW.projector(). */
  function pick(sc, W, x, y, r, pr, offset) {
    if (!pr || !W) return null;
    const off = offset || [0, 0, 0];
    let best = null, bd = r * r;
    const segD2 = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = M.clamp(((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); return (px - a[0] - t * dx) * (px - a[0] - t * dx) + (py - a[1] - t * dy) * (py - a[1] - t * dy); };
    for (const nd of visibleCtrls(sc)) {
      const ctr = pr(M.add(nd.pos, off));
      if (ctr[2] <= 0) continue;
      // vòng tròn bao quanh hình (dự phòng khi hình có ít đoạn)
      const edge = pr(M.add(M.add(nd.pos, off), [nd.size || 0.05, 0, 0]));
      const rad = Math.max(r, Math.hypot(edge[0] - ctr[0], edge[1] - ctr[1]));
      const dC = (x - ctr[0]) * (x - ctr[0]) + (y - ctr[1]) * (y - ctr[1]);
      if (dC > rad * rad && dC > bd) continue;
      let d = dC < rad * rad ? dC : Infinity;
      for (const seg of shapeLinesAt(sc, nd, W, offset)) {
        const A = pr(seg[0][0]), B = pr(seg[1][0]);
        if (A[2] <= 0 || B[2] <= 0) continue;
        d = Math.min(d, segD2(x, y, A, B));
      }
      if (d < bd) { bd = d; best = nd; }
    }
    return best;
  }

  /* ---------------- di chuyển CTRL → xương deform theo ---------------- */
  function chainToHips(sc, j) {
    const R = hasSK() ? SK.roles(sc) : {};
    const ch = [j]; let p = sc.nodes[j].parent;
    const js = new Set(sc.joints);
    while (p != null && p !== R.hips) { if (js.has(p)) ch.unshift(p); p = sc.nodes[p].parent; }
    if (R.hips != null) ch.unshift(R.hips);
    return ch;
  }
  function endPosOf(p, j) { return M.m4pos(POSE.world(p)[j]); }
  /* p = pose (POSE.sample/clone); newPos = vị trí thế giới muốn tới (m).
     Trả {ok, joints, errMm} — errMm = sai số đầu mút còn lại (mm), -1 nếu không đo được.
     KHÔNG ghi clip: UI bọc bằng A.quickEdit / begin-commit (có hoàn tác). */
  function moveCtrl(sc, p, id, newPos, o) {
    o = o || {};
    const c = getCtrl(sc, id);
    if (!c) return { ok: false, missing: ['không có CTRL: ' + id] };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['chưa nạp POSE/SK'] };
    if (!newPos || newPos.length !== 3) return { ok: false, missing: ['vị trí đích không hợp lệ'] };
    const R = SK.roles(sc), chs = chainsOf(sc);
    const T = newPos.slice();
    let joints = [], errMm = -1;
    if (c.kind === 'master' || c.joint === R.hips) {
      POSE.setWorldPos(p, c.joint, T); joints = [c.joint];
    } else if (c.kind === 'effector' && c.chainKey && chs[c.chainKey]) {
      const ch = chs[c.chainKey];
      let pole = null;
      const pc = st(sc).nodes.find(n => n.kind === 'pole' && n.chainKey === c.chainKey);
      if (pc) pole = pc.pos.slice();
      else if (ch.type === 'two') { try { pole = POSE.poleOf(POSE.world(p), ch, sc); } catch (e) { pole = null; } }
      const res = POSE.solveChain(p, ch, T, pole, { keepEnd: o.keepEnd !== false, solver: o.solver });
      joints = ch.joints.slice(); errMm = res.err != null ? res.err * 1000 : -1;
    } else if (c.kind === 'pole' && c.chainKey && chs[c.chainKey]) {
      const ch = chs[c.chainKey], end = ch.joints[ch.joints.length - 1];
      c.pos = T.slice(); // nhớ cực mới
      const res = POSE.solveChain(p, ch, endPosOf(p, end), T, { keepEnd: true });
      joints = ch.joints.slice(); errMm = res.err != null ? res.err * 1000 : -1;
    } else if (c.kind === 'finger') {
      const fc = fingerChains(sc), side = c.side, ch = fc[side] && fc[side][c.finger];
      if (!ch) return { ok: false, missing: ['không có chuỗi ngón ' + (c.finger || '') + ' ' + side] };
      let res = null;
      if (hasIKFK2() && IKFK2.fingerIK) res = IKFK2.fingerIK(p, side, c.finger, T, {});
      else res = POSE.ccd(p, ch, T, {});
      joints = ch.slice(); errMm = res.err != null ? res.err * 1000 : -1;
    } else if (c.kind === 'joint' && (c.role === 'spine' || c.role === 'chest' || c.role === 'neck' || c.role === 'head')) {
      const ch = chainToHips(sc, c.joint);
      if (ch.length < 2) return { ok: false, missing: ['không có chuỗi cột sống tới ' + c.label] };
      const res = POSE.fabrik(p, ch, T, { keepEnd: false });
      joints = ch.slice(); errMm = res.err != null ? res.err * 1000 : -1;
    } else if (c.kind === 'joint') {
      // vai / ngón chân / khớp lẻ: dời cứng khớp (+ cả nhánh con theo) — như RIGVIEW.moveJoint lúc nghỉ
      POSE.setWorldPos(p, c.joint, T); joints = [c.joint];
    } else {
      return { ok: false, missing: ['không biết cách kéo CTRL loại ' + c.kind] };
    }
    c.pos = T.slice();
    return { ok: true, joints, errMm, ctrl: c };
  }

  /* ---------------- xuất / nhập / kiểm rò rỉ ---------------- */
  function exportJSON(sc) {
    const s = st(sc);
    return { format: 'bvhhtml-ctrlbones', version: 1, name: sc.name || null, visible: s.visible,
      layers: { deform: s.layers.deform, ctrl: s.layers.ctrl, pole: s.layers.pole },
      locked: s.locked, hideDeform: s.hideDeform,
      colors: { L: hex(s.colors.L), R: hex(s.colors.R), C: hex(s.colors.C) },
      shapes: s.shapes, sizes: s.sizes,
      nodes: s.nodes.map(n => ({ role: n.role, shape: n.shape, color: hex(n.color), size: n.size })) };
  }
  function importJSON(sc, data) {
    const s = st(sc);
    if (!data || data.format !== 'bvhhtml-ctrlbones') return { ok: false, missing: ['file không phải ctrlbones'] };
    if (data.colors) for (const k of ['L', 'R', 'C']) if (data.colors[k]) s.colors[k] = unhex(data.colors[k]);
    if (data.shapes) s.shapes = data.shapes;
    if (data.sizes) s.sizes = data.sizes;
    if (data.layers) for (const k of LAYERS) if (data.layers[k] != null) s.layers[k] = !!data.layers[k];
    if (data.visible != null) s.visible = !!data.visible;
    if (data.locked != null) s.locked = !!data.locked;
    if (data.hideDeform != null) s.hideDeform = !!data.hideDeform;
    const r = build(sc, { rebuild: true });
    return { ok: true, imported: r.created, missing: r.missing || [] };
  }
  /* CTRL là node ảo — kiểm chứng không có node CTRL nào lọt vào sc.nodes/sc.joints
     (nơi file xuất GLB/FBX/BVH đọc). Luôn PASS theo thiết kế; FAIL = có ai đó push tay. */
  function stripCheck(sc) {
    const leaked = [];
    for (let i = 0; i < sc.nodes.length; i++) if (/^CTRL_/.test(sc.nodes[i].name)) leaked.push(sc.nodes[i].name);
    return { ok: leaked.length === 0, leaked, note: 'CTRL là node ảo trong sc.ctrlbones.nodes, không nằm trong sc.nodes nên không lọt vào file xuất.' };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc) {
    const checks = [];
    const ck = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: String(detail == null ? '' : detail) });
    try {
      if (!sc || !sc.joints || !sc.joints.length) { ck('Có rig để kiểm', false, 'chưa có rig'); return { pass: 0, fail: 1, total: 1, checks }; }
      const r = build(sc, {});
      const d = describe(sc);
      ck('Tạo CTRL theo vai trò', r.ok && r.total >= 8, (r.total || 0) + ' CTRL · thiếu: ' + ((r.missing || []).join('; ') || 'không'));
      ck('Đủ 3 bone layer', LAYERS.every(l => l in st(sc).layers), LAYERS.map(l => LAYER_VI[l]).join(' · '));
      const s = st(sc);
      // màu theo bên: màu mỗi CTRL phải khớp bảng màu theo bên trong state (không cứng
      // giá trị mặc định — người dùng được đổi màu, xem setColor)
      const colOK = s.nodes.every(n => hex(n.color) === hex(s.colors[n.side] || [1, 1, 1]));
      ck('Màu CTRL khớp bảng màu theo bên', colOK,
        'L ' + hex(s.colors.L) + ' · R ' + hex(s.colors.R) + ' · C ' + hex(s.colors.C) + ' · mặc định L #40b3ff / R #ff734d / C #ffd940');
      // layer toggle: tắt cả 2 layer ctrl + pole → không còn CTRL nào hiện
      setVisible(sc, true); setLayer(sc, 'ctrl', false); setLayer(sc, 'pole', false);
      const nOff = visibleCtrls(sc).length;
      const nCtrlOnly = s.nodes.filter(n => n.layer === 'ctrl' && !n.stale).length;
      setLayer(sc, 'ctrl', true); setLayer(sc, 'pole', true);
      ck('Tắt layer CTRL + Pole thì ẩn hết CTRL', nOff === 0, 'còn ' + nOff + ' CTRL khi cả 2 layer tắt (' + nCtrlOnly + ' CTRL thuộc layer ctrl)');
      ck('Khóa/ẩn xương deform là cờ theo scene', (setDeformLocked(sc, true).locked === true && deformPickable(sc) === false && setDeformHidden(sc, true).hideDeform === true && deformVisible(sc) === false),
        'locked=true → deformPickable=false; hideDeform=true → deformVisible=false');
      setDeformLocked(sc, false); setDeformHidden(sc, false);
      // kéo CTRL bàn tay → đầu mút tới đích (twoBone, ngưỡng 5 mm như IKFK3 fullBodyIK)
      if (hasPOSE()) {
        const hand = getCtrl(sc, 'hand_L') || getCtrl(sc, 'hand_R');
        if (hand) {
          const p = POSE.fromRest(sc), W0 = POSE.world(p);
          const tgt = M.add(M.m4pos(W0[hand.joint]), [-0.05, -0.05, 0.05]); // vào trong tầm với (tay T-pose đã duỗi gần hết)
          const mv = moveCtrl(sc, p, hand.id, tgt);
          const end = mv.ok ? M.m4pos(POSE.world(p)[hand.joint]) : null;
          const err = end ? M.dist(end, tgt) * 1000 : -1;
          ck('Kéo CTRL bàn tay tới đích (≤ 5 mm)', mv.ok && err <= 5, mv.ok ? 'sai số ' + err.toFixed(1) + ' mm' : (mv.missing || []).join('; '));
        } else ck('Kéo CTRL bàn tay tới đích (≤ 5 mm)', false, 'rig không có CTRL bàn tay');
        // kéo cực: đổi cực rồi giải lại, đầu mút không chạy (keepEnd)
        const pole = getCtrl(sc, 'poleArm_L') || getCtrl(sc, 'poleArm_R');
        if (pole) {
          const p = POSE.fromRest(sc), ch = chainsOf(sc)[pole.chainKey], endJ = ch.joints[ch.joints.length - 1];
          const before = M.m4pos(POSE.world(p)[endJ]);
          const mv = moveCtrl(sc, p, pole.id, M.add(pole.pos, [0.03, 0, 0]));
          const after = M.m4pos(POSE.world(p)[endJ]);
          ck('Kéo cực khuỷu giữ đầu mút (≤ 5 mm)', mv.ok && M.dist(before, after) * 1000 <= 5, mv.ok ? 'đầu mút chạy ' + (M.dist(before, after) * 1000).toFixed(1) + ' mm' : (mv.missing || []).join('; '));
        } else ck('Kéo cực khuỷu giữ đầu mút (≤ 5 mm)', false, 'rig không có CTRL cực tay');
      }
      // ngón tay graceful: rig chỉ có ngón trỏ vẫn tạo được, báo thiếu ngón khác
      const fc = fingerChains(sc), nF = (fc.L ? Object.keys(fc.L).length : 0) + (fc.R ? Object.keys(fc.R).length : 0);
      const fCtrls = s.nodes.filter(n => n.kind === 'finger').length;
      ck('CTRL ngón tay (graceful khi thiếu ngón)', fCtrls === 0 ? nF === 0 : true,
        fCtrls + ' CTRL ngón trên rig có ' + nF + ' ngón · thiếu báo trong buildFingers.missing');
      // bắt chuột: projector giả tuyến tính, bấm đúng tâm CTRL bàn tay
      const hand2 = getCtrl(sc, 'hand_L') || getCtrl(sc, 'hand_R');
      if (hand2 && hasPOSE()) {
        const W = SK.worldRest(sc);
        update(sc, W, [0, 0, 0]);
        const pr = p => [p[0] * 800 + 400, 1000 - p[1] * 800, 1];
        const hp = pr(M.add(hand2.pos, [0, 0, 0]));
        const hit = pick(sc, W, hp[0], hp[1], 16, pr, [0, 0, 0]);
        ck('Chạm hình CTRL bàn tay thì chọn đúng', hit && hit.id === hand2.id, hit ? 'chọn ' + hit.label : 'không chọn được');
      } else ck('Chạm hình CTRL bàn tay thì chọn đúng', false, 'không có CTRL bàn tay để thử');
      // overlay có đường vẽ khi bật
      if (hasPOSE()) {
        const W = SK.worldRest(sc);
        const ov = overlay(sc, W, [0, 0, 0]);
        ck('Overlay vẽ đủ CTRL đang bật', ov.lines.length > 0 && ov.handles.length === visibleCtrls(sc).length,
          ov.lines.length + ' đoạn · ' + ov.handles.length + ' tay cầm · ' + ov.labels.length + ' nhãn');
      }
      const sc2 = stripCheck(sc);
      ck('Không CTRL nào lọt vào sc.nodes (xuất file an toàn)', sc2.ok, sc2.leaked.length ? 'lọt: ' + sc2.leaked.join(', ') : '0 node CTRL trong sc.nodes');
    } catch (e) {
      checks.push({ name: 'selfCheck crash', ok: false, detail: e.message });
    }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  /* ---------------- đặc tả tích hợp (đội tích hợp đọc) ---------------- */
  const HOOK_SPEC = [
    '1) Vẽ CTRL lên viewport: KHÔNG cần sửa file cũ để HIỆN — UI 87 đăng ký S.hooks, mỗi frame gọi CTRLBONES.overlay(sc, it.W, it.offset) rồi đẩy vào VIEW.overlay.lines/handles + nhãn 2D (mẫu 51_ui_ctrl.js).',
    '2) Kéo CTRL bằng chuột: UI 87 đăng ký A.TOOLS.ctrl (down/move/up dùng CTRLBONES.pick/moveCtrl + A.begin/commit/cancel) và bật bằng VIEW.setTool(A.TOOLS.ctrl) từ nút trong panel — KHÔNG cần sửa file cũ để kéo được. Muốn có nút chế độ trong #modes + phím tắt: đội tích hợp thêm <button data-m="ctrl"> vào 00_shell.html và "c" vào bảng mm trong 13_ui_rig.js (setMode đã generic, chỉ cần thêm key vào TOOLS + HINT).',
    '3) KHÓA xương deform (không chọn được bằng chuột): CTRLBONES.deformPickable(sc) đã có — đội tích hợp gọi nó trong pick() của 13_ui_rig.js (l.92): nếu !deformPickable thì bỏ qua vòng khớp deform (chỉ còn A.shapePick / CTRL). Khi ở chế độ kéo CTRL thì TOOLS.ctrl chỉ bắt CTRL nên khóa đã có hiệu lực ngay.',
    '4) ẨN xương deform (không vẽ): CTRLBONES.deformVisible(sc) đã có — đội tích hợp thêm 1 điều kiện trong VIEW.draw() của 08_render.js (vòng skeleton, l.121–166): bỏ qua item khi it.sc.ctrlbones && !CTRLBONES.deformVisible(it.sc). Mesh vẫn vẽ bình thường (chỉ ẩn khung xương).',
    '5) Đồng bộ CTRL khi đổi rig/frame: UI 87 đã đăng ký S.onTarget (làm mới danh sách) + S.hooks gọi CTRLBONES.update(sc, it.W, it.offset) mỗi frame — không cần sửa file cũ.',
    '6) Xuất file an toàn: CTRL là node ảo, stripCheck() luôn PASS — KHÔNG cần thêm bước strip vào preExport. Nếu sau này đội khác push CTRL thật vào sc.nodes thì preExport phải gọi CTRLBONES.stripCheck(sc) và chặn xuất khi leaked.length > 0.',
  ].join('\n');

  return { LAYERS, LAYER_VI, SIDE_COLORS, SIDE_VI, FINGERS, FINGER_VI, ROLE_DEFS, GROUP_VI, KIND_VI,
    st, hex, unhex, shapeNames, shapeLabel, resolveJoint, fingerChains, chainsOf, describe,
    buildGroup, buildFingers, buildGroups, build, clear,
    list, getCtrl, visibleCtrls, select, selected,
    setVisible, setLayer, setLayerVisible, setDeformLocked, setDeformHidden, deformVisible, deformPickable,
    setShape, setShapeForRole, setColor, setColorForCtrl, setSize, resetColors,
    update, shapeLinesAt, overlay, pick, moveCtrl,
    exportJSON, importJSON, stripCheck, selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.CTRLBONES = CTRLBONES;
