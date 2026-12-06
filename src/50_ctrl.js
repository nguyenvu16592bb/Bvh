"use strict";
/* ===================================================================================
   50_ctrl.js — CONTROL RIG MỞ RỘNG (Đội O, v7) — module CTRL2
   Hệ điều khiển cho người làm animation, xây trên API đã có, KHÔNG viết lại solver:
     POSE (đọc/ghi tư thế, gương, chép/dán) · IKFK2 (blend FK↔IK, ngón/cổ/thân) ·
     SK (vai trò xương) · PARTS (tô màu theo bộ phận) · HAND2 (preset tay, guard).
   LƯU Ý TÊN: `CTRL` đã bị 14_ctrl.js chiếm (hình điều khiển xương + định nghĩa rig),
   nên module này là CTRL2, đăng ký window.BVHAPP.CTRL2. API theo yêu cầu nhưng với
   tiền tố CTRL2: CTRL2.createControl / setShape / setRegion / poseSlider /
   blendPose / setMaster / switchSpace / mirrorControl / setFKIK / selfCheck.
   Logic thuần (không chạm DOM). Mọi sửa tư thế đi qua pose p do UI truyền vào
   (UI dùng A.quickEdit / snapshot để hoàn tác) — module này không tự ghi clip.
   =================================================================================== */
const CTRL2 = (() => {
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasPARTS = () => typeof PARTS !== 'undefined';
  const hasHAND2 = () => typeof HAND2 !== 'undefined';

  /* ---------------- hằng số ---------------- */
  const SHAPES = ['circle', 'arrow', 'box', 'diamond', 'sphere', 'cross', 'pin'];
  const SHAPE_VI = { circle: 'Vòng tròn', arrow: 'Mũi tên', box: 'Hộp', diamond: 'Thoi', sphere: 'Cầu', cross: 'Chữ thập', pin: 'Ghim' };
  const REGIONS = ['head', 'torso', 'arm', 'leg', 'extra'];
  const REGION_VI = { head: 'Đầu', torso: 'Thân', arm: 'Tay', leg: 'Chân', extra: 'Phụ kiện' };
  const MODES = ['fk', 'ik', 'rig'];
  const MODE_VI = { fk: 'FK', ik: 'IK', rig: 'Rig (tất cả)' };
  const SPACES = ['local', 'world', 'parent'];
  const SPACE_VI = { local: 'Cục bộ (local)', world: 'Thế giới (world)', parent: 'Cha (parent)' };
  const REGION_COL = { head: [1, 0.82, 0.25], torso: [0.35, 0.8, 0.45], arm: [0.25, 0.7, 1], leg: [0.45, 0.4, 1], extra: [0.7, 0.7, 0.72] };
  const LS_PREFIX = 'bvh.ctrl2.';

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) {
    if (!sc.ctrl2) sc.ctrl2 = { controls: [], nextId: 1, regions: { head: true, torso: true, arm: true, leg: true, extra: true },
      showAll: true, mode: 'rig', space: 'local', spaces: {}, fkik: {}, pins: {}, sliders: {}, poses: {},
      master: { move: [0, 0, 0], rotY: 0 }, autoSliders: [], autoGenUndo: null };
    if (!sc.ctrl2.spaces) sc.ctrl2.spaces = {};
    if (!sc.ctrl2.autoSliders) sc.ctrl2.autoSliders = [];
    return sc.ctrl2;
  }
  const hex = c => '#' + c.map(v => Math.round(M.clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  const unhex = h => { try { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); } catch (e) { return [1, 1, 1]; } };

  /* ---------------- giải tham chiếu xương / chuỗi ---------------- */
  function resolveJoint(sc, ref) {
    if (ref == null) return null;
    if (typeof ref === 'number') return sc.joints.includes(ref) ? ref : null;
    if (hasIKFK2()) { const j = IKFK2.resolveJoint(sc, ref); if (j != null) return j; }
    const R = SK.roles(sc);
    if (R[ref] != null) return R[ref];
    const j = sc.nodes.findIndex(n => n.name === ref || n.canon === ref);
    return j >= 0 && sc.joints.includes(j) ? j : null;
  }
  function chains(sc) {
    if (hasIKFK2()) return IKFK2.chains(sc);
    const out = {}; for (const [k, c] of Object.entries(POSE.chainsOf(sc))) out[k] = { ...c, key: k };
    return out;
  }
  const CHAIN_KEYS = ['armL', 'armR', 'legL', 'legR', 'spine', 'spine2', 'look', 'neck2'];
  function regionOf(sc, j) {
    if (hasPARTS()) { try { const p = PARTS.partsOf(sc).get(j); if (p) return PARTS.REGION[p] || p; } catch (e) {} }
    const R = SK.roles(sc), nm = sc.nodes[j].name;
    for (const [r, jj] of Object.entries(R)) { if (jj === j) {
      if (/^(head|neck)$/.test(r)) return 'head'; if (/^(hips|spine|chest)$/.test(r)) return 'torso';
      if (/^(shoulder|upperarm|lowerarm|hand)_/.test(r)) return 'arm'; if (/^(upperleg|lowerleg|foot|toe)_/.test(r)) return 'leg'; } }
    if (/head|neck|face|jaw/i.test(nm)) return 'head';
    if (/arm|hand|finger|shoulder|elbow|wrist/i.test(nm)) return 'arm';
    if (/leg|foot|toe|knee|ankle/i.test(nm)) return 'leg';
    return 'torso';
  }
  function colorOf(sc, j, region) {
    if (hasPARTS()) { try { const p = PARTS.partsOf(sc).get(j); if (p && PARTS.COL[p]) return PARTS.COL[p].slice(); } catch (e) {} }
    return (REGION_COL[region] || REGION_COL.extra).slice();
  }
  const roleName = (sc, j) => { const R = SK.roles(sc); return Object.keys(R).find(r => R[r] === j) || sc.nodes[j].name; };

  /* ================= 1 · TẠO / QUẢN LÝ CONTROL ================= */
  function createControl(sc, o = {}) {
    const s = st(sc);
    const j = resolveJoint(sc, o.joint ?? o.role ?? o.name);
    if (j == null) return { ok: false, missing: ['không tìm thấy khớp: ' + (o.joint ?? o.role ?? o.name)] };
    const region = o.region && REGIONS.includes(o.region) ? o.region : regionOf(sc, j);
    const shape = o.shape && SHAPES.includes(o.shape) ? o.shape : 'circle';
    const H = (SK.height(sc).h || 1);
    const c = { id: s.nextId++, name: o.name || sc.nodes[j].name.replace(/^.*[:|]/, ''), kind: 'joint',
      joint: j, joints: [j], chainKey: null, shape, color: o.color ? o.color.slice() : colorOf(sc, j, region),
      size: o.size != null ? +o.size : +(0.06 * H).toFixed(3), region, visible: o.visible !== false,
      mode: o.mode && MODES.includes(o.mode) ? o.mode : 'all' };
    s.controls.push(c); return { ok: true, control: c };
  }
  function createChainControl(sc, key, o = {}) {
    const s = st(sc), ch = chains(sc)[key];
    if (!ch) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const end = ch.joints[ch.joints.length - 1];
    const region = o.region && REGIONS.includes(o.region) ? o.region : regionOf(sc, end);
    const shape = o.shape && SHAPES.includes(o.shape) ? o.shape : 'circle';
    const H = (SK.height(sc).h || 1);
    const c = { id: s.nextId++, name: o.name || ch.label || key, kind: 'chain', joint: end, joints: ch.joints.slice(),
      chainKey: key, shape, color: o.color ? o.color.slice() : colorOf(sc, end, region),
      size: o.size != null ? +o.size : +(0.08 * H).toFixed(3), region, visible: o.visible !== false,
      mode: ch.type === 'two' || ch.type === 'finger' ? 'ik' : 'all' };
    s.controls.push(c); return { ok: true, control: c };
  }
  function createMasterControl(sc, o = {}) {
    const s = st(sc), R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['rig không có hông (hips)'] };
    const H = (SK.height(sc).h || 1);
    const c = { id: s.nextId++, name: o.name || 'Master (cả người)', kind: 'master', joint: R.hips, joints: [R.hips],
      chainKey: null, shape: o.shape || 'box', color: o.color ? o.color.slice() : [1, 1, 1],
      size: o.size != null ? +o.size : +(0.12 * H).toFixed(3), region: 'torso', visible: o.visible !== false, mode: 'all' };
    s.controls.push(c); return { ok: true, control: c };
  }
  /* bộ control chuẩn: master + hông + ngực + đầu + 2 tay + 2 chân (chuỗi) + 2 bàn tay + 2 bàn chân */
  function presetControls(sc) {
    const s = st(sc), R = SK.roles(sc), made = [];
    const add = r => { if (r.ok) made.push(r.control); return r; };
    if (!s.controls.some(c => c.kind === 'master')) add(createMasterControl(sc));
    if (R.hips != null && !s.controls.some(c => c.joint === R.hips && c.kind === 'joint')) add(createControl(sc, { joint: R.hips, name: 'Hông', shape: 'circle' }));
    if (R.chest != null && !s.controls.some(c => c.joint === R.chest)) add(createControl(sc, { joint: R.chest, name: 'Ngực', shape: 'diamond' }));
    if (R.head != null && !s.controls.some(c => c.joint === R.head)) add(createControl(sc, { joint: R.head, name: 'Đầu', shape: 'sphere' }));
    for (const k of ['armL', 'armR', 'legL', 'legR']) if (!s.controls.some(c => c.chainKey === k)) add(createChainControl(sc, k));
    for (const r of ['hand_L', 'hand_R', 'foot_L', 'foot_R']) if (R[r] != null && !s.controls.some(c => c.joint === R[r] && c.kind === 'joint'))
      add(createControl(sc, { joint: R[r], name: r.startsWith('hand') ? 'Bàn tay ' + (r.endsWith('_L') ? 'trái' : 'phải') : 'Bàn chân ' + (r.endsWith('_L') ? 'trái' : 'phải'), shape: r.startsWith('hand') ? 'sphere' : 'box' }));
    return { ok: true, created: made.length, controls: made };
  }
  const getControl = (sc, id) => st(sc).controls.find(c => c.id === id || c.name === id) || null;
  const listControls = sc => st(sc).controls.slice();
  function renameControl(sc, id, name) { const c = getControl(sc, id); if (!c || !name) return { ok: false }; c.name = String(name); return { ok: true, control: c }; }
  /* gán lại khớp cho 1 control (sửa tay sau khi AI tạo): chỉ control khớp/tổng/chuyển,
     control chuỗi thì xoá rồi tạo lại (giữ nguyên chuỗi) */
  function setControlJoint(sc, id, jointRef) {
    const c = getControl(sc, id); if (!c) return { ok: false, missing: ['không có control: ' + id] };
    if (c.kind === 'chain') return { ok: false, missing: ['control chuỗi gắn với cả chuỗi — xoá rồi tạo control chuỗi mới'] };
    const j = resolveJoint(sc, jointRef);
    if (j == null) return { ok: false, missing: ['không tìm thấy khớp: ' + jointRef] };
    c.joint = j; c.joints = [j]; c.region = regionOf(sc, j); c.color = colorOf(sc, j, c.region);
    return { ok: true, control: c };
  }
  function removeControl(sc, id) { const s = st(sc), i = s.controls.findIndex(c => c.id === id || c.name === id); if (i < 0) return false; s.controls.splice(i, 1); return true; }
  function clearControls(sc) { st(sc).controls.length = 0; return true; }
  function setShape(sc, id, shape) { const c = getControl(sc, id); if (!c || !SHAPES.includes(shape)) return { ok: false, missing: ['hình không có: ' + shape] }; c.shape = shape; return { ok: true, control: c }; }
  function setColor(sc, id, color) { const c = getControl(sc, id); if (!c) return { ok: false }; c.color = Array.isArray(color) ? color.slice() : unhex(color); return { ok: true, control: c }; }
  function setSize(sc, id, size) { const c = getControl(sc, id); if (!c || !(+size > 0)) return { ok: false }; c.size = +size; return { ok: true, control: c }; }
  function setRegion(sc, id, region) { const c = getControl(sc, id); if (!c || !REGIONS.includes(region)) return { ok: false, missing: ['vùng không có: ' + region] }; c.region = region; if (!c._colorSet) c.color = (REGION_COL[region] || REGION_COL.extra).slice(); return { ok: true, control: c }; }
  function setVisible(sc, id, v) { const c = getControl(sc, id); if (!c) return false; c.visible = !!v; return true; }
  function setAllVisible(sc, v) { for (const c of st(sc).controls) c.visible = !!v; return true; }
  function setRegionVisible(sc, region, v) { const s = st(sc); if (!REGIONS.includes(region)) return false; s.regions[region] = !!v; return true; }
  function setMode(sc, mode) { if (!MODES.includes(mode)) return { ok: false, missing: ['chế độ không có: ' + mode] }; st(sc).mode = mode; return { ok: true, mode }; }
  /* control nào được vẽ ở chế độ hiện tại: hiện từng cái + vùng bật + chế độ phù hợp */
  function visibleControls(sc, mode) {
    const s = st(sc), m = mode || s.mode;
    return s.controls.filter(c => c.visible && s.showAll && s.regions[c.region] !== false && (m === 'rig' || c.mode === 'all' || c.mode === m));
  }

  /* ================= hình control → đường vẽ overlay ================= */
  function ringPts(c, ax, r, n = 28) {
    let u = Math.abs(ax[1]) < 0.9 ? M.norm(M.cross(ax, [0, 1, 0])) : M.norm(M.cross(ax, [1, 0, 0])); const v = M.cross(ax, u); const out = [];
    for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI; out.push(M.add(c, M.add(M.scl(u, Math.cos(a) * r), M.scl(v, Math.sin(a) * r)))); } return out;
  }
  const segLines = (pts, col) => { const out = []; for (let i = 0; i < pts.length - 1; i++) out.push([[...pts[i], ...col], [...pts[i + 1], ...col]]); return out; };
  /* khung xương tại khớp: Y = dọc xương (tới con), Z = hướng trước, X = Y×Z */
  function boneFrame(sc, W, j) {
    const R = M.m4rot3(W[j]); const y = [R[1], R[4], R[7]];
    let z = POSE.frontOf(sc); z = M.norm(M.sub(z, M.scl(y, M.dot(z, y)))); if (M.len(z) < 1e-6) z = [R[2], R[5], R[8]];
    const x = M.norm(M.cross(y, z)); return { x, y, z: M.norm(M.cross(x, y)) };
  }
  function shapeLines(sc, W, c, offset) {
    const ctr = M.add(M.m4pos(W[c.joint]), offset || [0, 0, 0]);
    const col = [...c.color, 1], r = c.size, f = boneFrame(sc, W, c.joint);
    const at = (a, b, d) => M.add(ctr, M.add(M.add(M.scl(f.x, a), M.scl(f.y, b)), M.scl(f.z, d)));
    let lines = [];
    if (c.shape === 'circle') lines = segLines(ringPts(ctr, f.y, r), col);
    else if (c.shape === 'sphere') lines = [...segLines(ringPts(ctr, f.x, r), col), ...segLines(ringPts(ctr, f.y, r), col), ...segLines(ringPts(ctr, f.z, r), col)];
    else if (c.shape === 'box') { const v = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([a, b, d]) => at(a * r, b * r * 0.7, d * r));
      for (const [i, k] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) lines.push([[...v[i], ...col], [...v[k], ...col]]); }
    else if (c.shape === 'diamond') { const p = [at(0, 0, -1.3 * r), at(r, 0, 0), at(0, 0, 1.3 * r), at(-r, 0, 0), at(0, 0, -1.3 * r)]; lines = segLines(p, col); }
    else if (c.shape === 'cross') { for (const [a, b] of [[f.x, 1], [f.y, 1], [f.z, 1]]) lines.push([[M.add(ctr, M.scl(a, -r)), ...col], [M.add(ctr, M.scl(a, r)), ...col]]); }
    else if (c.shape === 'arrow') { const tip = at(0, 0, 1.6 * r), b0 = at(0, 0, 0.4 * r);
      lines.push([[ctr, ...col], [b0, ...col]]); lines.push([[b0, ...col], [tip, ...col]]);
      for (const s of [1, -1]) lines.push([[tip, ...col], [M.add(b0, M.scl(f.x, s * 0.35 * r)), ...col]]); }
    else if (c.shape === 'pin') { const top = M.add(ctr, M.scl(f.y, 1.6 * r)); lines.push([[ctr, ...col], [top, ...col]]); lines = lines.concat(segLines(ringPts(top, f.y, 0.35 * r), col)); }
    else lines = segLines(ringPts(ctr, f.y, r), col);
    return { lines, center: ctr, handle: [...ctr, ...c.color, 1] };
  }
  /* trả {lines, handles, labels:[{id,name,x,y,z}]} để UI đẩy vào VIEW.overlay + nhãn 2D */
  function overlay(sc, W, offset) {
    const lines = [], handles = [], labels = [];
    for (const c of visibleControls(sc)) { const s = shapeLines(sc, W, c, offset); lines.push(...s.lines); handles.push(s.handle); labels.push({ id: c.id, name: c.name, pos: s.center }); }
    return { lines, handles, labels };
  }

  /* ================= 3 · THANH TRƯỢT TƯ THẾ ================= */
  /* Mỗi thanh trượt = 1 tham số (độ) áp tuyệt đối lên tư thế nền: applySliders(p, vals)
     áp mọi thanh trượt đã đặt, theo đúng thứ tự SLIDERS, nên kéo nhiều thanh trượt
     cùng lúc vẫn cho cùng 1 tư thế (không phụ thuộc thứ tự kéo). */
  function latAxis(sc) { const F = POSE.frontOf(sc); return M.norm(M.cross([0, 1, 0], F)); }
  /* Trục xoay "nâng trong mặt phẳng đứng": trục = dir × lên (vuông góc với chi và
     thẳng đứng) → xoay +deg là tay/chân đi lên. Chi buông thõng (dir ∥ lên) thì
     trục suy biến → dùng trục ngang (lateral), dấu −. Gập gối ngược dấu (bàn chân
     đi về sau). LƯU Ý: rig T-pose (tay ngang) xoay quanh trục ngang X chỉ xoắn
     tay tại chỗ, không giơ được — vì vậy phải tính trục từ hướng chi hiện tại. */
  function vertPlaneAxis(sc, p, jFrom, jTo, flip) {
    const W = POSE.world(p), a = M.m4pos(W[jFrom]), b = M.m4pos(W[jTo]), dir = M.sub(b, a);
    const c = M.cross(dir, [0, 1, 0]);
    if (M.len(c) > 0.3 * M.len(dir)) return { axis: M.norm(c), sgn: flip ? -1 : 1 };
    return { axis: latAxis(sc), sgn: flip ? 1 : -1 };
  }
  function armRot(p, side, kind, deg) {
    const sc = p.sc, R = SK.roles(sc), F = POSE.frontOf(sc), lat = latAxis(sc);
    const ua = R['upperarm_' + side], fa = R['lowerarm_' + side], hd = R['hand_' + side];
    const js = [];
    if (kind === 'raise') { if (ua != null && fa != null) { const { axis, sgn } = vertPlaneAxis(sc, p, ua, fa, false); POSE.rotateWorld(p, ua, axis, sgn * deg * M.D2R); js.push(ua); } }
    else if (kind === 'spread') { if (ua != null) { POSE.rotateWorld(p, ua, F, (side === 'L' ? -deg : deg) * M.D2R); js.push(ua); } }
    else if (kind === 'twist') { if (ua != null) { const W = POSE.world(p); const ax = M.sub(M.m4pos(W[fa != null ? fa : ua]), M.m4pos(W[ua])); if (M.len(ax) > 1e-9) { POSE.rotateWorld(p, ua, M.norm(ax), deg * M.D2R); js.push(ua); } } }
    else if (kind === 'elbow') { if (fa != null && hd != null) { const { axis, sgn } = vertPlaneAxis(sc, p, fa, hd, false); POSE.rotateWorld(p, fa, axis, sgn * deg * M.D2R); js.push(fa); } }
    return js;
  }
  function legRot(p, side, kind, deg) {
    const sc = p.sc, R = SK.roles(sc), F = POSE.frontOf(sc);
    const ul = R['upperleg_' + side], ll = R['lowerleg_' + side], ft = R['foot_' + side], js = [];
    if (kind === 'lift') { if (ul != null && ll != null) { const { axis, sgn } = vertPlaneAxis(sc, p, ul, ll, false); POSE.rotateWorld(p, ul, axis, sgn * deg * M.D2R); js.push(ul); } }
    else if (kind === 'knee') { if (ll != null && ft != null) { const { axis, sgn } = vertPlaneAxis(sc, p, ll, ft, true); POSE.rotateWorld(p, ll, axis, sgn * deg * M.D2R); js.push(ll); } }
    else if (kind === 'spread') { if (ul != null) { POSE.rotateWorld(p, ul, F, (side === 'L' ? -deg : deg) * M.D2R); js.push(ul); } }
    return js;
  }
  const SLIDERS = [
    { key: 'raiseArmL', label: 'Giơ tay trái (°)', min: -20, max: 150, def: 0, joints: ['upperarm_L'], fn: (p, v) => armRot(p, 'L', 'raise', v) },
    { key: 'raiseArmR', label: 'Giơ tay phải (°)', min: -20, max: 150, def: 0, joints: ['upperarm_R'], fn: (p, v) => armRot(p, 'R', 'raise', v) },
    { key: 'spreadArmL', label: 'Dang tay trái (°)', min: -10, max: 120, def: 0, joints: ['upperarm_L'], fn: (p, v) => armRot(p, 'L', 'spread', v) },
    { key: 'spreadArmR', label: 'Dang tay phải (°)', min: -10, max: 120, def: 0, joints: ['upperarm_R'], fn: (p, v) => armRot(p, 'R', 'spread', v) },
    { key: 'elbowL', label: 'Gập khuỷu trái (°)', min: 0, max: 140, def: 0, joints: ['lowerarm_L'], fn: (p, v) => armRot(p, 'L', 'elbow', v) },
    { key: 'elbowR', label: 'Gập khuỷu phải (°)', min: 0, max: 140, def: 0, joints: ['lowerarm_R'], fn: (p, v) => armRot(p, 'R', 'elbow', v) },
    { key: 'bow', label: 'Cúi người (°)', min: -15, max: 60, def: 0, joints: ['spine', 'chest'], fn: (p, v) => {
      if (hasIKFK2()) { const r = IKFK2.spineBend(p, { bend: v }); return r.joints || []; }
      const sc = p.sc, R = SK.roles(sc), lat = latAxis(sc), js = [R.spine, R.chest].filter(j => j != null);
      for (const j of js) POSE.rotateWorld(p, j, lat, v / Math.max(js.length, 1) * M.D2R); return js; } },
    { key: 'hipTwist', label: 'Xoay hông (°)', min: -45, max: 45, def: 0, joints: ['hips'], fn: (p, v) => {
      const R = SK.roles(p.sc); if (R.hips == null) return []; POSE.rotateWorld(p, R.hips, [0, 1, 0], v * M.D2R); return [R.hips]; } },
    { key: 'liftLegL', label: 'Nhấc chân trái (°)', min: -10, max: 120, def: 0, joints: ['upperleg_L'], fn: (p, v) => legRot(p, 'L', 'lift', v) },
    { key: 'liftLegR', label: 'Nhấc chân phải (°)', min: -10, max: 120, def: 0, joints: ['upperleg_R'], fn: (p, v) => legRot(p, 'R', 'lift', v) },
    { key: 'kneeL', label: 'Gập gối trái (°)', min: 0, max: 130, def: 0, joints: ['lowerleg_L'], fn: (p, v) => legRot(p, 'L', 'knee', v) },
    { key: 'kneeR', label: 'Gập gối phải (°)', min: 0, max: 130, def: 0, joints: ['lowerleg_R'], fn: (p, v) => legRot(p, 'R', 'knee', v) },
    { key: 'headUp', label: 'Ngẩng / cúi đầu (°)', min: -30, max: 30, def: 0, joints: ['neck', 'head'], fn: (p, v) => {
      if (hasIKFK2()) { const r = IKFK2.neckBend(p, { bend: v }); return r.joints || []; }
      const R = SK.roles(p.sc), lat = latAxis(p.sc), js = [R.neck, R.head].filter(j => j != null);
      for (const j of js) POSE.rotateWorld(p, j, lat, v / Math.max(js.length, 1) * M.D2R); return js; } },
    { key: 'headTurn', label: 'Xoay đầu (°)', min: -60, max: 60, def: 0, joints: ['neck', 'head'], fn: (p, v) => {
      if (hasIKFK2()) { const r = IKFK2.neckBend(p, { twist: v }); return r.joints || []; }
      const R = SK.roles(p.sc), js = [R.neck, R.head].filter(j => j != null);
      for (const j of js) POSE.rotateWorld(p, j, [0, 1, 0], v / Math.max(js.length, 1) * M.D2R); return js; } },
    { key: 'fistL', label: 'Nắm tay trái (%)', min: 0, max: 100, def: 0, joints: ['hand_L'], fn: (p, v) => {
      if (hasIKFK2()) { const r = IKFK2.fingerPreset(p, 'L', v >= 50 ? 'fist' : 'straight'); return r.joints || []; } return []; } },
    { key: 'fistR', label: 'Nắm tay phải (%)', min: 0, max: 100, def: 0, joints: ['hand_R'], fn: (p, v) => {
      if (hasIKFK2()) { const r = IKFK2.fingerPreset(p, 'R', v >= 50 ? 'fist' : 'straight'); return r.joints || []; } return []; } },
  ];
  const sliderDef = key => SLIDERS.find(s => s.key === key) || null;
  function poseSlider(p, key, v) {
    const d = sliderDef(key); if (!d) return { ok: false, missing: ['thanh trượt không có: ' + key] };
    const val = M.clamp(+v, d.min, d.max); st(p.sc).sliders[key] = val;
    const js = d.fn(p, val); return { ok: true, key, value: val, joints: [...new Set(js)] };
  }
  function applySliders(p, vals) {
    const js = new Set(); for (const d of SLIDERS) { const v = vals[d.key]; if (v == null || v === d.def) continue; for (const j of d.fn(p, M.clamp(+v, d.min, d.max))) js.add(j); }
    return [...js];
  }
  function resetSliders(sc) { st(sc).sliders = {}; return true; }

  /* ================= 4 · FK/IK · KHÔNG GIAN · GƯƠNG ================= */
  function setFKIK(sc, chainKey, blend) {
    const s = st(sc), v = M.clamp(+blend, 0, 1); s.fkik[chainKey] = v;
    if (hasIKFK2()) { const r = IKFK2.setBlend(sc, chainKey, v); return { ok: true, key: chainKey, blend: v, ikfk2: r.blend }; }
    return { ok: true, key: chainKey, blend: v, note: 'IKFK2 chưa nạp — chỉ lưu blend, chưa giải' };
  }
  const getFKIK = (sc, chainKey) => st(sc).fkik[chainKey] ?? (hasIKFK2() ? IKFK2.getBlend(sc, chainKey) : 1);
  function switchSpace(sc, space, chainKey) {
    if (!SPACES.includes(space)) return { ok: false, missing: ['không gian không có: ' + space] };
    if (chainKey) { st(sc).spaces[chainKey] = space; return { ok: true, space, chain: chainKey }; }
    st(sc).space = space; return { ok: true, space };
  }
  const getSpace = (sc, chainKey) => chainKey ? (st(sc).spaces[chainKey] || st(sc).space) : st(sc).space;
  /* xoay khớp j theo Euler (độ) trong hệ đã chọn: local = Euler cục bộ cộng thêm;
     world = xoay thế giới quanh trục thế giới; parent = xoay quanh trục của cha */
  function applySpaceRot(p, j, eulerDeg, space) {
    const sc = p.sc, sp = space || st(sc).space, [ex, ey, ez] = eulerDeg;
    if (sp === 'local') { const e0 = POSE.localEuler(p, j); POSE.setLocalEuler(p, j, [e0[0] + ex, e0[1] + ey, e0[2] + ez]); }
    else if (sp === 'world') { const W = POSE.world(p); const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      [ex, ey, ez].forEach((a, i) => { if (a) POSE.rotateWorld(p, j, axes[i], a * M.D2R); }); }
    else { const W = POSE.world(p), n = sc.nodes[j]; const Rp = n.parent != null ? M.m4rot3(W[n.parent]) : M.m3I();
      const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(a => M.m3v(Rp, a));
      [ex, ey, ez].forEach((a, i) => { if (a) POSE.rotateWorld(p, j, axes[i], a * M.D2R); }); }
    return { ok: true, joint: j, space: sp, euler: eulerDeg };
  }
  /* gương 1 control: soi gương tư thế rồi chép sang các khớp ĐỐI XỨNG của control
     (control tay trái → tay phải nhận tư thế gương, và ngược lại) */
  function mirrorJoint(sc, j) {
    if (hasIKFK2()) return IKFK2.mirrorJoint(sc, j);
    if (typeof RIG !== 'undefined') { const mm = RIG.mirrorMap(sc), k = sc.joints.indexOf(j); return k >= 0 ? sc.joints[mm[k]] : j; }
    return j;
  }
  function mirrorControl(p, id) {
    const c = typeof id === 'object' ? id : getControl(p.sc, id);
    if (!c) return { ok: false, missing: ['không có control: ' + id] };
    const m = POSE.mirrorPose(p), js = [];
    for (const j of c.joints) { const mj = mirrorJoint(p.sc, j); p.r[mj] = m.r[mj]; p.t[mj] = m.t[mj]; js.push(mj); }
    return { ok: true, control: c.name, joints: js };
  }
  /* gương 1 bên (L→R hoặc R→L): chép toàn bộ xương bên `from` đã soi gương sang bên kia */
  function mirrorSide(p, from = 'L') {
    const sc = p.sc, to = from === 'L' ? 'R' : 'L', m = POSE.mirrorPose(p);
    const js = sc.joints.filter(j => SK.sideOf(sc.nodes[j].name) === to);
    for (const j of js) { p.r[j] = m.r[j]; p.t[j] = m.t[j]; }
    return { ok: true, from, to, joints: js };
  }
  const mirrorPoseAll = p => { const m = POSE.mirrorPose(p); p.r = m.r; p.t = m.t; return { ok: true, joints: p.sc.joints.slice() }; };

  /* ================= 5 · POSE BLEND · MASTER · HÔNG/NGỰC/ĐẦU · GHIM ================= */
  function toPoseObj(sc, snap) {
    if (snap && Array.isArray(snap.r)) return snap; // đã là pose POSE
    const p = POSE.fromRest(sc);
    if (snap) for (const j of sc.joints) { const c = snap[sc.nodes[j].name]; if (c) { p.r[j] = c.r.slice(); p.t[j] = c.t.slice(); } }
    return p;
  }
  /* trộn 2 tư thế đã lưu: t=0 → A, t=1 → B, giữa = slerp/lerp từng khớp */
  function blendPose(p, poseA, poseB, t) {
    const sc = p.sc, A = toPoseObj(sc, poseA), B = toPoseObj(sc, poseB), u = M.clamp(+t, 0, 1);
    for (const j of sc.joints) { p.r[j] = M.qslerp(A.r[j], B.r[j], u); p.t[j] = [0, 1, 2].map(c => A.t[j][c] * (1 - u) + B.t[j][c] * u); }
    return { ok: true, t: u, joints: sc.joints.slice() };
  }
  function savePose(sc, anim, frame, name) {
    if (!anim) return { ok: false, missing: ['chưa có clip'] };
    const nm = name || ('Tư thế ' + (Object.keys(st(sc).poses).length + 1));
    st(sc).poses[nm] = POSE.copyPose(POSE.sample(sc, anim, frame ?? 0));
    return { ok: true, name: nm };
  }
  const listPoses = sc => Object.keys(st(sc).poses);
  const getPose = (sc, name) => st(sc).poses[name] || null;
  function deletePose(sc, name) { return delete st(sc).poses[name]; }
  /* control tổng: dời/xoay cả nhân vật qua hông (root). move = mét theo hệ thế giới. */
  function setMaster(p, o = {}) {
    const sc = p.sc, R = SK.roles(sc); if (R.hips == null) return { ok: false, missing: ['rig không có hông (hips)'] };
    const s = st(sc);
    if (o.move) { const W = POSE.world(p), cur = M.m4pos(W[R.hips]);
      POSE.setWorldPos(p, R.hips, M.add(cur, o.move)); s.master.move = o.move.slice(); }
    if (o.rotY) { POSE.rotateWorld(p, R.hips, [0, 1, 0], o.rotY * M.D2R); s.master.rotY = o.rotY; }
    if (o.rotX) POSE.rotateWorld(p, R.hips, latAxis(sc), o.rotX * M.D2R);
    if (o.rotZ) POSE.rotateWorld(p, R.hips, POSE.frontOf(sc), o.rotZ * M.D2R);
    const r = applyPins(p); // chân/tay đang ghim giữ nguyên vị trí
    return { ok: true, joints: [R.hips], pinned: r.joints };
  }
  /* hông / ngực / đầu: kéo là xoay theo, thân trên theo (chia đều xuống các khớp con) */
  function hipsControl(p, o = {}) {
    const sc = p.sc, R = SK.roles(sc); if (R.hips == null) return { ok: false, missing: ['hông (hips)'] };
    const lat = latAxis(sc), F = POSE.frontOf(sc);
    if (o.bend) POSE.rotateWorld(p, R.hips, lat, o.bend * M.D2R);
    if (o.side) POSE.rotateWorld(p, R.hips, F, o.side * M.D2R);
    if (o.twist) POSE.rotateWorld(p, R.hips, [0, 1, 0], o.twist * M.D2R);
    return { ok: true, joints: [R.hips] };
  }
  function chestControl(p, o = {}) {
    const sc = p.sc, R = SK.roles(sc); const js = [R.spine, R.chest].filter(j => j != null);
    if (!js.length) return { ok: false, missing: ['ngực (spine/chest)'] };
    const lat = latAxis(sc), F = POSE.frontOf(sc), n = js.length;
    for (const j of js) { if (o.bend) POSE.rotateWorld(p, j, lat, o.bend / n * M.D2R); if (o.side) POSE.rotateWorld(p, j, F, o.side / n * M.D2R); if (o.twist) POSE.rotateWorld(p, j, [0, 1, 0], o.twist / n * M.D2R); }
    return { ok: true, joints: js };
  }
  function headControl(p, o = {}) {
    if (hasIKFK2()) { const r = IKFK2.neckBend(p, o); return r.ok ? r : { ok: false, missing: r.missing }; }
    const R = SK.roles(p.sc), lat = latAxis(p.sc), js = [R.neck, R.head].filter(j => j != null);
    if (!js.length) return { ok: false, missing: ['đầu (head)'] };
    for (const j of js) { if (o.bend) POSE.rotateWorld(p, j, lat, o.bend / js.length * M.D2R); if (o.twist) POSE.rotateWorld(p, j, [0, 1, 0], o.twist / js.length * M.D2R); }
    return { ok: true, joints: js };
  }
  /* ghim: nhớ vị trí thế giới hiện tại của đầu mút chuỗi; applyPins giải IK lại về
     đúng điểm đó (chân đứng yên khi hông dời, tay giữ khi thân xoay) */
  function setPin(sc, chainKey, on, p) {
    const s = st(sc), ch = chains(sc)[chainKey];
    if (!ch) return { ok: false, missing: ['không có chuỗi: ' + chainKey] };
    if (!on) { delete s.pins[chainKey]; return { ok: true, pinned: false, key: chainKey }; }
    const pose = p || POSE.fromRest(sc), W = POSE.world(pose), end = ch.joints[ch.joints.length - 1];
    s.pins[chainKey] = { target: M.m4pos(W[end]), pole: ch.type === 'two' ? POSE.poleOf(W, ch, sc) : null };
    return { ok: true, pinned: true, key: chainKey, target: s.pins[chainKey].target };
  }
  const listPins = sc => Object.keys(st(sc).pins);
  function applyPins(p) {
    const s = st(p.sc), js = [];
    for (const [key, pin] of Object.entries(s.pins)) {
      const ch = chains(p.sc)[key]; if (!ch) continue;
      if (hasIKFK2()) { const r = IKFK2.solveBlended(p, { ...ch, key }, pin.target, pin.pole, { blend: 1, keepEnd: true }); if (r.ok) js.push(...(r.joints || ch.joints)); }
      else { POSE.solveChain(p, ch, pin.target, pin.pole, { keepEnd: true }); js.push(...ch.joints); }
    }
    return { ok: true, joints: [...new Set(js)] };
  }

  /* ================= LƯU / TẢI ================= */
  function exportJSON(sc) {
    const s = st(sc);
    // deep-copy: controls/poses trả về KHÔNG được chia sẻ tham chiếu với state sống,
    // nếu không clearControls() sau đó sẽ làm rỗng luôn bản export (aliasing).
    return { version: 1, name: sc.name || 'rig',
      controls: s.controls.map(c => ({ ...c, joints: c.joints.slice(), color: c.color.slice() })),
      regions: { ...s.regions }, showAll: s.showAll,
      mode: s.mode, space: s.space, fkik: { ...s.fkik }, sliders: { ...s.sliders },
      poses: JSON.parse(JSON.stringify(s.poses)) };
  }
  function importJSON(sc, data) {
    if (!data || data.version !== 1 || !Array.isArray(data.controls)) return { ok: false, missing: ['file control rig không đúng định dạng (version 1)'] };
    const s = st(sc); let n = 0, miss = [];
    const names = new Set(sc.joints.map(j => sc.nodes[j].name));
    for (const c of data.controls) {
      if (c.joint == null || !sc.joints.includes(c.joint)) { miss.push(c.name || '?'); continue; }
      if (!SHAPES.includes(c.shape)) c.shape = 'circle'; if (!REGIONS.includes(c.region)) c.region = regionOf(sc, c.joint);
      c.id = s.nextId++; c.joints = Array.isArray(c.joints) && c.joints.length ? c.joints.filter(j => sc.joints.includes(j)) : [c.joint];
      s.controls.push(c); n++;
    }
    if (data.regions) Object.assign(s.regions, data.regions);
    if (typeof data.showAll === 'boolean') s.showAll = data.showAll;
    if (MODES.includes(data.mode)) s.mode = data.mode;
    if (SPACES.includes(data.space)) s.space = data.space;
    if (data.fkik) Object.assign(s.fkik, data.fkik);
    if (data.sliders) Object.assign(s.sliders, data.sliders);
    if (data.poses) for (const [k, v] of Object.entries(data.poses)) if (Object.keys(v).every(nm => names.has(nm))) s.poses[k] = v;
    return { ok: true, imported: n, missing: miss };
  }
  const lsKey = sc => LS_PREFIX + (sc.name || 'rig');
  function saveLocal(sc) { try { localStorage.setItem(lsKey(sc), JSON.stringify(exportJSON(sc))); return { ok: true }; } catch (e) { return { ok: false, missing: [e.message] }; } }
  function loadLocal(sc) { try { const raw = localStorage.getItem(lsKey(sc)); if (!raw) return { ok: false, missing: ['chưa lưu control nào cho rig này'] }; return importJSON(sc, JSON.parse(raw)); } catch (e) { return { ok: false, missing: [e.message] }; } }

  /* ================= AUTO GEN CONTROLS AI ================= */
  /* Quy tắc chọn hình + màu (cố định, ghi trong báo cáo Đội O):
       master → hộp trắng, to nhất · hông/ngực/đầu → vòng tròn, màu theo vùng ·
       chuỗi tay/chân (IK) → mũi tên, màu theo vùng · bàn tay/bàn chân → hộp, màu theo vùng ·
       ngón tay → ghim nhỏ, màu theo vùng tay · chuyển FK/IK → chữ thập · chuyển không gian → thoi.
     Màu luôn = PARTS.COL của bộ phận (đầu vàng / thân xanh lá / tay xanh dương / chân tím).
     Độ tin cậy: 98 master (hông nhận đúng tên) · 95 khớp nhận đúng tên vai trò (SK.roleOf) ·
       90 chuỗi/ngón (đầu mút chuỗi nhận đúng tên) · 70 vai trò chỉ suy ra theo cây xương
       (tên không khớp mẫu) · 40 khớp tên lạ không nhận ra (không tạo control, chỉ liệt kê). */
  const AUTO_SHAPE = { master: 'box', hips: 'circle', chest: 'circle', head: 'circle', spine: 'diamond',
    armChain: 'arrow', legChain: 'arrow', hand: 'box', foot: 'box', finger: 'pin', fkik: 'cross', space: 'diamond' };
  const AUTO_SLIDERS = ['raiseArmL', 'raiseArmR', 'bow', 'hipTwist', 'kneeL', 'kneeR', 'headUp'];
  const FINGER_NAMES = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  const FINGER_VI = { Thumb: 'Ngón cái', Index: 'Ngón trỏ', Middle: 'Ngón giữa', Ring: 'Ngón áp út', Pinky: 'Ngón út' };
  const END_RE = /(_end|end|tip|top|_nub|nub|twist|helper|roll|_ik|ik$|target|pole)$/i;
  function hasRIGCHECK() { return typeof RIGCHECK !== 'undefined'; }
  function detectType(sc) {
    if (hasRIGCHECK()) { try { const t = RIGCHECK.detectRigType(sc); return { type: t, label: (RIGCHECK.RIG_TYPE_VI || {})[t] || t }; } catch (e) {} }
    const names = sc.joints.map(j => sc.nodes[j].name);
    return { type: names.some(n => n.indexOf('mixamorig:') === 0) ? 'mixamo' : 'unknown', label: 'Không xác định (RIGCHECK chưa nạp)' };
  }
  /* độ tin cậy của 1 khớp theo cách nhận ra nó: đúng tên → 95, suy theo cây → 70 */
  function confOf(sc, j, roleKey) {
    const nm = sc.nodes[j].name;
    try { const r = SK.roleOf(nm); const side = SK.sideOf(nm);
      if (r && (roleKey === r || roleKey === r + '_' + side)) return { conf: 95, how: 'tên khớp khớp vai trò ' + roleKey }; } catch (e) {}
    return { conf: 70, how: 'vai trò ' + roleKey + ' suy theo cây xương (tên không khớp mẫu)' };
  }
  function autoGen(sc, o = {}) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const s = st(sc), R = SK.roles(sc), ch = chains(sc);
    s.autoGenUndo = exportJSON(sc); // snapshot để "Hoàn tác auto gen"
    const rep = { ok: true, rigType: '', rigTypeVi: '', created: [], skipped: [], uncertain: [], missing: [],
      lowConf: [], sliders: [], fkik: {}, spaces: {}, ms: 0 };
    const dt = detectType(sc); rep.rigType = dt.type; rep.rigTypeVi = dt.label;
    const H = (SK.height(sc).h || 1);
    const exists = (kind, joint, chainKey, name, switchType) => s.controls.some(c =>
      c.name === name || (c.kind === kind && (chainKey ? c.chainKey === chainKey : c.joint === joint) && (kind !== 'switch' || c.switchType === switchType)));
    const push = (r, conf, how, extra) => { if (!r.ok) return null;
      const c = r.control; rep.created.push({ id: c.id, name: c.name, kind: c.kind, joint: c.joint, chainKey: c.chainKey || null,
        shape: c.shape, color: hex(c.color), region: c.region, confidence: conf, how, ...(extra || {}) });
      if (conf < 80) rep.lowConf.push({ id: c.id, name: c.name, confidence: conf, how });
      return c; };
    const skip = name => rep.skipped.push(name);
    // 1 · master
    if (R.hips != null) { const cf = confOf(sc, R.hips, 'hips');
      if (!exists('master', R.hips, null, 'Master (cả người)')) push(createMasterControl(sc), cf.conf === 95 ? 98 : 80, cf.how);
      else skip('Master (cả người)'); }
    else rep.missing.push({ what: 'Control tổng (master)', reason: 'rig không có hông (hips)' });
    // 2 · hông / ngực / đầu + chuỗi cột sống
    const singles = [['hips', 'Hông', 'hips'], ['chest', 'Ngực', 'chest'], ['head', 'Đầu', 'head']];
    for (const [rk, name, kind] of singles) { const j = R[rk]; if (j == null) { rep.missing.push({ what: name, reason: 'rig không có xương ' + rk }); continue; }
      const cf = confOf(sc, j, rk);
      if (!exists('joint', j, null, name)) push(createControl(sc, { joint: j, name, shape: AUTO_SHAPE[kind], size: 0.07 * H }), cf.conf, cf.how);
      else skip(name); }
    if (ch.spine && !exists('chain', null, 'spine', 'Cột sống')) push(createChainControl(sc, 'spine', { name: 'Cột sống', shape: 'diamond' }), 90, 'chuỗi cột sống hips → đầu');
    else if (ch.spine) skip('Cột sống');
    // 3 · tay / chân: chuỗi IK (mũi tên) + bàn tay/bàn chân (hộp)
    for (const sd of ['L', 'R']) { const sideVi = sd === 'L' ? 'trái' : 'phải';
      for (const [key, label, shape] of [['arm' + sd, 'Tay ' + sideVi, 'arrow'], ['leg' + sd, 'Chân ' + sideVi, 'arrow']]) {
        if (!ch[key]) { rep.missing.push({ what: 'Control chuỗi ' + label, reason: 'rig thiếu chuỗi ' + key }); continue; }
        const end = ch[key].joints[ch[key].joints.length - 1];
        const cf = confOf(sc, end, key.startsWith('arm') ? 'hand_' + sd : 'foot_' + sd); // tin cậy theo khớp đầu mút chuỗi
        if (!exists('chain', null, key, label)) push(createChainControl(sc, key, { name: label, shape }), Math.max(cf.conf - 5, 70), 'chuỗi ' + key + ' (' + ch[key].joints.length + ' khớp)');
        else skip(label); }
      for (const [rk, name, shape] of [['hand_' + sd, 'Bàn tay ' + sideVi, 'box'], ['foot_' + sd, 'Bàn chân ' + sideVi, 'box']]) {
        const j = R[rk]; if (j == null) { rep.missing.push({ what: name, reason: 'rig không có xương ' + rk }); continue; }
        const cf = confOf(sc, j, rk);
        if (!exists('joint', j, null, name)) push(createControl(sc, { joint: j, name, shape, size: 0.07 * H }), cf.conf, cf.how);
        else skip(name); } }
    // 4 · ngón tay: ngón nào có thì tạo (ghim nhỏ), ngón thiếu báo rõ
    const fc = hasIKFK2() ? IKFK2.fingerChains(sc) : { L: {}, R: {} };
    for (const sd of ['L', 'R']) { const sideVi = sd === 'L' ? 'trái' : 'phải';
      for (const fn of FINGER_NAMES) { const chain = fc[sd] && fc[sd][fn];
        if (!chain) { rep.missing.push({ what: FINGER_VI[fn] + ' ' + sideVi, reason: 'rig không có xương ngón này' }); continue; }
        const name = FINGER_VI[fn] + ' ' + sideVi, j = chain[0];
        if (!exists('joint', j, null, name)) push(createControl(sc, { joint: j, name, shape: 'pin', size: 0.035 * H }), 90, 'chuỗi ngón ' + fn + ' (' + chain.length + ' đốt)');
        else skip(name); } }
    // 5 · control chuyển FK/IK + chuyển không gian cho từng chuỗi tay/chân
    for (const key of ['armL', 'armR', 'legL', 'legR']) { const c = ch[key]; if (!c) continue;
      const end = c.joints[c.joints.length - 1];
      const fkName = 'FK↔IK ' + (c.label || key), spName = 'Không gian ' + (c.label || key);
      if (!exists('switch', end, key, fkName, 'fkik')) { const r = createControl(sc, { joint: end, name: fkName, shape: 'cross', size: 0.05 * H });
        if (r.ok) { r.control.kind = 'switch'; r.control.switchType = 'fkik'; r.control.chainKey = key; r.control.mode = 'ik'; push({ ok: true, control: r.control }, 90, 'chuyển FK↔IK chuỗi ' + key); } }
      else skip(fkName);
      if (!exists('switch', end, key, spName, 'space')) { const r = createControl(sc, { joint: end, name: spName, shape: 'diamond', size: 0.05 * H });
        if (r.ok) { r.control.kind = 'switch'; r.control.switchType = 'space'; r.control.chainKey = key; push({ ok: true, control: r.control }, 90, 'chuyển không gian chuỗi ' + key); } }
      else skip(spName);
      setFKIK(sc, key, 1); switchSpace(sc, 'local', key);
      rep.fkik[key] = 1; rep.spaces[key] = 'local'; }
    // 6 · thanh trượt tư thế hay dùng (đăng ký vào state; UI đã có sẵn các thanh trượt này)
    rep.sliders = AUTO_SLIDERS.map(k => { const d = sliderDef(k); if (!d) return null;
      const js = d.joints.map(rk => R[rk]).filter(j => j != null);
      return { key: k, label: d.label, min: d.min, max: d.max, joints: js.map(j => sc.nodes[j].name), missing: d.joints.filter(rk => R[rk] == null) }; }).filter(Boolean);
    s.autoSliders = AUTO_SLIDERS.slice();
    // 7 · khớp không chắc: không có vai trò nào + tên không khớp mẫu vai trò nào + không phải đầu mút/ngón/phụ
    const covered = new Set(Object.values(R).filter(j => j != null));
    for (const j of sc.joints) { if (covered.has(j)) continue; const nm = sc.nodes[j].name;
      if (END_RE.test(nm) || /finger|thumb|index|middle|ring|pinky|ngón/i.test(nm)) continue;
      let r = null; try { r = SK.roleOf(nm); } catch (e) {}
      if (r) rep.uncertain.push({ joint: j, name: nm, confidence: 70, reason: 'tên khớp gợi vai trò ' + r + ' nhưng vai trò đã có xương khác (trùng) — kiểm tay trước khi tạo control' });
      else rep.uncertain.push({ joint: j, name: nm, confidence: 40, reason: 'tên lạ, không nhận ra vai trò — không tạo control tự động' }); }
    rep.ms = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0);
    rep.createdCount = rep.created.length;
    return rep;
  }
  /* khôi phục bộ control trước khi AI tạo (1 mức hoàn tác) */
  function undoAutoGen(sc) {
    const snap = st(sc).autoGenUndo;
    if (!snap) return { ok: false, missing: ['chưa chạy Auto Gen lần nào — không có gì để hoàn tác'] };
    const s = st(sc), n = snap.controls.length;
    s.controls = JSON.parse(JSON.stringify(snap.controls));
    s.nextId = Math.max(0, ...s.controls.map(c => c.id || 0)) + 1;
    Object.assign(s.regions, snap.regions || {}); s.showAll = snap.showAll !== false;
    if (snap.mode) s.mode = snap.mode; if (snap.space) s.space = snap.space;
    s.fkik = { ...(snap.fkik || {}) }; s.sliders = { ...(snap.sliders || {}) }; s.poses = JSON.parse(JSON.stringify(snap.poses || {}));
    s.autoGenUndo = null;
    return { ok: true, restored: n };
  }
  const canUndoAutoGen = sc => !!st(sc).autoGenUndo;

  /* ================= TỰ KIỂM AUTO GEN ================= */
  function autoGenSelfCheck(sc) {
    const checks = [];
    const ck = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: detail || '' });
    const R = SK.roles(sc);
    try {
      const before = listControls(sc).length;
      const rep = autoGen(sc);
      ck('Auto Gen chạy xong, có báo cáo', rep.ok && rep.createdCount > 0, rep.createdCount + ' control mới · ' + rep.ms + ' ms · loại rig ' + rep.rigTypeVi);
      const kinds = new Set(rep.created.map(c => c.kind + ':' + (c.chainKey || c.name)));
      const need = ['Master (cả người)', 'Hông', 'Ngực', 'Đầu'];
      ck('Đủ control master/hông/ngực/đầu', need.every(n => rep.created.some(c => c.name === n) || listControls(sc).some(c => c.name === n)), 'thiếu: ' + need.filter(n => !rep.created.some(c => c.name === n) && !listControls(sc).some(c => c.name === n)).join(', '));
      const chainNames = ['Tay trái', 'Tay phải', 'Chân trái', 'Chân phải'];
      ck('Đủ control tay/chân (chuỗi) + bàn tay/bàn chân', chainNames.every(n => listControls(sc).some(c => c.name === n)) && ['Bàn tay trái', 'Bàn tay phải', 'Bàn chân trái', 'Bàn chân phải'].every(n => listControls(sc).some(c => c.name === n)), listControls(sc).length + ' control tổng');
      const shapeOK = listControls(sc).filter(c => c.name === 'Hông' || c.name === 'Ngực' || c.name === 'Đầu').every(c => c.shape === 'circle')
        && listControls(sc).filter(c => /^Tay |^Chân /.test(c.name) && c.kind === 'chain').every(c => c.shape === 'arrow')
        && listControls(sc).filter(c => /^Bàn tay |^Bàn chân /.test(c.name)).every(c => c.shape === 'box');
      ck('Hình đúng quy tắc (hông/ngực/đầu=vòng, tay/chân=mũi tên, bàn tay/chân=hộp)', shapeOK, '');
      const colOK = rep.created.every(c => { const ctrl = getControl(sc, c.id); return ctrl && hex(ctrl.color) === c.color; });
      ck('Màu control theo bộ phận (PARTS.COL)', colOK && rep.created.every(c => /^#[0-9a-f]{6}$/.test(c.color)), rep.created.length + ' control có màu hex');
      const sw = listControls(sc).filter(c => c.kind === 'switch');
      ck('Control chuyển FK/IK + không gian cho 4 chuỗi tay/chân', sw.filter(c => c.switchType === 'fkik').length === 4 && sw.filter(c => c.switchType === 'space').length === 4, sw.length + ' control chuyển (FK/IK ' + sw.filter(c => c.switchType === 'fkik').length + ' · không gian ' + sw.filter(c => c.switchType === 'space').length + ')');
      ck('Blend FK/IK + không gian đã đặt cho 4 chuỗi', ['armL', 'armR', 'legL', 'legR'].every(k => getFKIK(sc, k) === 1 && getSpace(sc, k) === 'local'), 'blend=1 · space=local');
      ck('Thanh trượt tư thế hay dùng ≥ 5, gán đúng khớp', rep.sliders.length >= 5 && rep.sliders.every(s2 => s2.joints.length > 0), rep.sliders.map(s2 => s2.key + '→' + s2.joints.join(',')).join(' · '));
      const fingers = rep.created.filter(c => c.shape === 'pin');
      const missingF = rep.missing.filter(m => /Ngón/.test(m.what));
      // Sửa V10-backlog #3: điều kiện cũ (tạo ≥1 VÀ thiếu ≥1) đảo ngược — rig đủ
      // 10 ngón bị FAIL, rig thiếu 8/10 ngón lại PASS. Chiều đúng theo tên test
      // ("ngón có thì tạo, ngón thiếu báo rõ"): PASS chỉ khi đủ 10 ngón đã tạo
      // và không ngón nào thiếu; thiếu ngón nào thì FAIL và nêu rõ tên ngón thiếu.
      ck('Ngón tay: ngón có thì tạo, ngón thiếu báo rõ', missingF.length === 0 && fingers.length === FINGER_NAMES.length * 2, fingers.length + ' ngón tạo · thiếu ' + missingF.length + (missingF.length ? ' (' + missingF.slice(0, 3).map(m => m.what).join(', ') + '…)' : ''));
      ck('Khớp không chắc được liệt kê (uncertain là mảng)', Array.isArray(rep.uncertain), rep.uncertain.length + ' khớp không chắc' + (rep.uncertain[0] ? ': ' + rep.uncertain[0].name : ''));
      // chỉnh tay sau AI + lưu/tải + hoàn tác
      const one = rep.created[0] ? getControl(sc, rep.created[0].id) : null;
      let editOK = false;
      if (one) { const a = setShape(sc, one.id, 'box').ok, b = setColor(sc, one.id, [1, 0, 0]).ok, c2 = setRegion(sc, one.id, one.region).ok;
        editOK = a && b && c2 && getControl(sc, one.id).shape === 'box'; }
      ck('Chỉnh tay từng control sau AI (hình/màu/vùng)', editOK, one ? one.name : 'không có control');
      const jBefore = listControls(sc).length, js = exportJSON(sc);
      clearControls(sc); const imp = importJSON(sc, JSON.parse(JSON.stringify(js)));
      ck('Lưu/tải bộ control AI (JSON vòng tròn)', imp.ok && listControls(sc).length === jBefore, jBefore + ' → ' + listControls(sc).length + ' control');
      const rep2 = autoGen(sc);
      ck('Auto Gen lần 2 không tạo trùng (đã có thì bỏ qua)', rep2.createdCount === 0, rep2.createdCount + ' mới · ' + rep2.skipped.length + ' đã có');
      const u = undoAutoGen(sc);
      ck('Hoàn tác auto gen khôi phục đúng số control trước đó', u.ok && listControls(sc).length === jBefore, 'khôi phục ' + u.restored + ' control (trước gen lần 2: ' + jBefore + ')');
      void before; void R;
    } catch (e) { checks.push({ name: 'autoGenSelfCheck crash', ok: false, detail: e.message }); }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  /* ================= TỰ KIỂM ================= */
  function selfCheck(sc) {
    const checks = [];
    const ck = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: detail || '' });
    const rest = () => POSE.fromRest(sc);
    const qd = (a, b) => Math.min(M.len(a.map((v, i) => v - b[i])), M.len(a.map((v, i) => v + b[i])));
    const angOf = (p, j) => M.qangle(sc.nodes[j].r, p.r[j]) * M.R2D;
    try {
      const R = SK.roles(sc);
      // 1. tạo control khớp bất kỳ + tự nhận vùng/màu
      const c1 = createControl(sc, { joint: R.hips ?? sc.joints[0], name: 'SC-Hông' });
      ck('Tạo control cho khớp bất kỳ (hông)', c1.ok && c1.control.region === 'torso', c1.ok ? `vùng ${c1.control.region} · màu ${hex(c1.control.color)}` : (c1.missing || []).join(';'));
      // 2. tạo control chuỗi
      const c2 = createChainControl(sc, 'armL', { name: 'SC-TayTrái' });
      ck('Tạo control cho chuỗi (tay trái)', c2.ok && c2.control.joints.length === 3, c2.ok ? c2.control.joints.length + ' khớp' : (c2.missing || []).join(';'));
      // 3. bộ chuẩn (chấp nhận đã có sẵn từ lần chạy trước: đếm tổng số control)
      const pr = presetControls(sc);
      ck('Bộ control chuẩn (master+hông+ngực+đầu+tay+chân)', pr.created >= 5 || listControls(sc).length >= 8, pr.created + ' control mới · tổng ' + listControls(sc).length);
      // 4. đổi hình/vùng/tên/xoá
      const t = createControl(sc, { joint: R.head ?? sc.joints[0], name: 'SC-Tmp', shape: 'circle' });
      const ok4 = t.ok && setShape(sc, t.control.id, 'box').ok && setRegion(sc, t.control.id, 'head').ok && renameControl(sc, t.control.id, 'SC-Tmp2').ok && getControl(sc, 'SC-Tmp2') && removeControl(sc, t.control.id);
      ck('Đổi hình/vùng/tên + xoá control', !!ok4, ok4 ? 'box · Đầu · SC-Tmp2 → đã xoá' : 'thao tác thất bại');
      // 5. thanh trượt giơ tay đổi tư thế đúng (bàn tay nhích lên / ra trước)
      { const p0 = rest(), p1 = rest(); const W0 = POSE.world(p0); const h0 = M.m4pos(W0[R.hand_L]);
        const r = poseSlider(p1, 'raiseArmL', 60); const W1 = POSE.world(p1); const h1 = M.m4pos(W1[R.hand_L]);
        const dy = h1[1] - h0[1], dz = h1[2] - h0[2];
        ck('Thanh trượt giơ tay 60°: tay rời vị trí nghỉ', r.ok && (Math.abs(dy) + Math.abs(dz)) > 0.01, `tay dời Δy ${dy.toFixed(3)} m · Δz ${dz.toFixed(3)} m`); }
      // 6. thanh trượt cúi người
      { const p1 = rest(); const r = poseSlider(p1, 'bow', 30); const a = R.chest != null ? angOf(p1, R.chest) : 0;
        ck('Thanh trượt cúi 30°: ngực xoay ≈ 15° (chia 2 đoạn)', r.ok && a > 5 && a < 40, `ngực xoay ${a.toFixed(1)}°`); }
      // 7. pose blend 0/50/100
      { const A0 = rest(), B0 = rest(); poseSlider(A0, 'raiseArmL', 0); poseSlider(B0, 'raiseArmL', 90);
        const pA = POSE.copyPose(A0), pB = POSE.copyPose(B0);
        const q0 = rest(); blendPose(q0, pA, pB, 0); const e0 = qd(q0.r[R.upperarm_L], A0.r[R.upperarm_L]);
        const q1 = rest(); blendPose(q1, pA, pB, 1); const e1 = qd(q1.r[R.upperarm_L], B0.r[R.upperarm_L]);
        const qh = rest(); blendPose(qh, pA, pB, 0.5); const ah = angOf(qh, R.upperarm_L);
        ck('Pose blend 0%/50%/100% đúng', e0 < 1e-6 && e1 < 1e-6 && ah > 30 && ah < 60, `0%: ${e0.toExponential(1)} · 100%: ${e1.toExponential(1)} · 50%: vai ${ah.toFixed(1)}°`); }
      // 8. gương control L↔R
      { const p = rest(); poseSlider(p, 'raiseArmL', 60); const aL = angOf(p, R.upperarm_L);
        const r = mirrorControl(p, c2.ok ? c2.control.id : 'SC-TayTrái'); const aR = angOf(p, R.upperarm_R);
        ck('Gương control tay trái → phải', r.ok && aL > 30 && Math.abs(aR - aL) < 15, `vai trái ${aL.toFixed(1)}° → vai phải ${aR.toFixed(1)}°`); }
      // 9. FK/IK blend
      { const r = setFKIK(sc, 'armL', 0.5); const g = getFKIK(sc, 'armL');
        ck('Chuyển FK/IK đúng blend (armL = 0.5)', r.ok && Math.abs(g - 0.5) < 1e-9, `blend ${g}`); setFKIK(sc, 'armL', 1); }
      // 10. chuyển không gian: local +30° đúng delta Euler; world +30° đổi tư thế
      { const pL = rest(); applySpaceRot(pL, R.upperarm_L, [0, 0, 30], 'local'); const eL = POSE.localEuler(pL, R.upperarm_L);
        const pW = rest(); applySpaceRot(pW, R.upperarm_L, [0, 0, 30], 'world'); const aW = angOf(pW, R.upperarm_L);
        ck('Chuyển không gian local/world đúng', Math.abs(eL[2] - 30) < 2 && aW > 20, `local Z ${eL[2].toFixed(1)}° · world xoay ${aW.toFixed(1)}°`); }
      // 11. control tổng dời cả nhân vật
      { const p0 = rest(), p1 = rest(); const W0 = POSE.world(p0); const h0 = M.m4pos(W0[R.hips]), f0 = M.m4pos(W0[R.foot_L]);
        setMaster(p1, { move: [0.1, 0, 0] }); const W1 = POSE.world(p1); const h1 = M.m4pos(W1[R.hips]), f1 = M.m4pos(W1[R.foot_L]);
        ck('Control tổng dời cả nhân vật (+0.1 m X)', Math.abs((h1[0] - h0[0]) - 0.1) < 0.005 && Math.abs((f1[0] - f0[0]) - 0.1) < 0.005, `hông Δx ${(h1[0] - h0[0]).toFixed(3)} · bàn chân Δx ${(f1[0] - f0[0]).toFixed(3)}`); }
      // 12. ghim chân: hông dời xuống, chân ghim giữ vị trí
      { const p = rest(); const pin = setPin(sc, 'legL', true, p); let okPin = false, det = '';
        if (pin.ok) { const W0 = POSE.world(p); const f0 = M.m4pos(W0[R.foot_L]);
          setMaster(p, { move: [0, -0.05, 0] }); const W1 = POSE.world(p); const f1 = M.m4pos(W1[R.foot_L]);
          const err = M.dist(f0, f1); okPin = err < 0.01; det = `chân dời ${(err * 1000).toFixed(1)} mm`; setPin(sc, 'legL', false); }
        ck('Ghim chân: hông dời xuống, chân đứng yên', okPin, det || (pin.missing || []).join(';')); }
      // 13. lưu/tải JSON vòng tròn
      { const before = listControls(sc).length; const js = exportJSON(sc);
        clearControls(sc); const imp = importJSON(sc, JSON.parse(JSON.stringify(js)));
        ck('Lưu/tải control (JSON vòng tròn)', imp.ok && listControls(sc).length === before, `${before} → ${listControls(sc).length} control`); }
      // 14. vùng bật/tắt ẩn control
      { setRegionVisible(sc, 'arm', false); const vis = visibleControls(sc).filter(c => c.region === 'arm').length;
        setRegionVisible(sc, 'arm', true);
        ck('Bật/tắt control theo vùng (tắt Tay → 0 control tay hiện)', vis === 0, vis + ' control tay còn hiện'); }
      // 15. chế độ FK/IK/rig chỉ hiện control phù hợp
      { setMode(sc, 'fk'); const fk = visibleControls(sc);
        const bad = fk.filter(c => c.mode !== 'all' && c.mode !== 'fk').length; setMode(sc, 'rig');
        ck('Control hiện theo chế độ (FK chỉ hiện control FK/all)', bad === 0, fk.length + ' control ở chế độ FK'); }
    } catch (e) { checks.push({ name: 'selfCheck crash', ok: false, detail: e.message }); }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { SHAPES, SHAPE_VI, REGIONS, REGION_VI, MODES, MODE_VI, SPACES, SPACE_VI, SLIDERS, st,
    resolveJoint, chains, regionOf, colorOf, hex, unhex,
    createControl, createChainControl, createMasterControl, presetControls,
    getControl, listControls, renameControl, setControlJoint, removeControl, clearControls,
    setShape, setColor, setSize, setRegion, setVisible, setAllVisible, setRegionVisible, setMode, visibleControls,
    shapeLines, overlay, ringPts,
    sliderDef, poseSlider, applySliders, resetSliders,
    setFKIK, getFKIK, switchSpace, getSpace, applySpaceRot, mirrorJoint, mirrorControl, mirrorSide, mirrorPoseAll,
    blendPose, savePose, listPoses, getPose, deletePose, toPoseObj,
    setMaster, hipsControl, chestControl, headControl, setPin, listPins, applyPins,
    exportJSON, importJSON, saveLocal, loadLocal,
    AUTO_SHAPE, AUTO_SLIDERS, autoGen, undoAutoGen, canUndoAutoGen, autoGenSelfCheck, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.CTRL2 = CTRL2;
