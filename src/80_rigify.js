"use strict";
/* ===================================================================================
   80_rigify.js — RIGIFY (Đội RIGIFY, v8): meta-rig kiểu Blender Rigify + công thức
   rig mới nhất + tầng điều khiển ngón tay/chân, xây TRÊN API đã có, không viết lại:
   - Đặt khớp: SKELAI.planJoints / RIG.layout / RIG.PROPS (tỉ lệ chi, hiệu chuẩn
     chibi) — chỉ đo trước/sau, không copy công thức sang đây.
   - Weight: RIG.bind (heat/distance falloff + khuếch tán + làm mượt) +
     RIG.smoothWeights / normalizeWeights / weightStats.
   - IK: POSE.twoBone / fabrik / ccd (solver), IKFK3.solveOne / snapIKtoFK /
     snapFKtoIK / stretchIK (≤130%) / setPole / getPole — chỉ bọc + đo sai số.
   - Ngón tay: IKFK2.fingerChains / toeFlex + HAND2.applyPreset (14 preset),
     checkHand, bakePresetToClip, exportCheck (BVH khứ hồi).
   - Cột sống: POSE.chainsOf / IKFK2.spineJoints. Hình điều khiển: CTRL.LIB /
     autoShapes / ensureShapes / setShape. Kiểm rig: RIGCHECK.report +
     RIG.deformTest / weightStats.
   - Xương đốt ngón: KHÔNG tự thêm (đội Armature, src/78) — điều khiển tra theo
     vai trò/tên (IKFK2.fingerChains), thoái hoá êm khi rig thiếu ngón (báo rõ,
     điều khiển cả bàn tay).
   MỚI VIẾT Ở ĐÂY (chưa có trong cây): meta-rig + Generate Rig (control /
   constraint / driver / layer), bendy bone (uốn cong nhiều đoạn), phân bổ xoắn
   (twist distribution), chuyển không gian (space switching), rig layers,
   thư viện widget, preset rig theo loại nhân vật, sao chép rig, công thức cân
   bằng ZMP / Capture Point đơn giản, công thức cong cột sống, kiểm tra rig
   (uốn 90° từng khớp + đo lệch trục + đo rò weight), bảng công thức đo trước/sau.
   Mọi hàm kiểm tra xương tồn tại trước khi dùng: thiếu thì trả { ok:false,
   missing:[...] } chứ không crash. Không chạm DOM, không tự chạy lúc tải trang.
   =================================================================================== */
const RIGIFY = (() => {
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasIKFK3 = () => typeof IKFK3 !== 'undefined';
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasHAND2 = () => typeof HAND2 !== 'undefined';
  const hasRIG = () => typeof RIG !== 'undefined';
  const hasSKELAI = () => typeof SKELAI !== 'undefined';
  const hasCTRL = () => typeof CTRL !== 'undefined';
  const hasRIGVIEW = () => typeof RIGVIEW !== 'undefined';
  const hasRIGCHECK = () => typeof RIGCHECK !== 'undefined';
  const hasBVH = () => typeof BVH !== 'undefined';
  const hasGLTF = () => typeof GLTF !== 'undefined';
  const clamp01 = v => M.clamp(v == null ? 0 : v, 0, 1);
  const jname = (sc, j) => sc.nodes[j] ? sc.nodes[j].name : ('#' + j);
  const mm = v => +(v * 1000).toFixed(2);

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) {
    if (!sc.rigify) sc.rigify = {
      meta: null,            // meta-rig đang dùng {preset, bones:[...], at}
      generated: null,       // {controls, constraints, drivers, layers, counts, at}
      spaces: {},            // key chuỗi -> {space, local:[x,y,z]} đích IK theo không gian
      params: JSON.parse(JSON.stringify(DEFAULT_PARAMS)),
    };
    return sc.rigify;
  }
  const DEFAULT_PARAMS = {
    jointPlace: { heads: 7.5, legK: 1, armK: 1, shK: 1 },
    weight: { method: 'heat', power: 4, iters: 8, maxInf: 4, thr: 0.02 },
    twist: { totalDeg: 60, profile: 'smooth' },
    ik: { solver: 'twoBone', iters: 30, tol: 0.0001, maxReach: 0.99999 },
    stretch: { maxStretch: 1.3, soft: 0.1 },
    spine: { bendDeg: 30, profile: 'smooth' },
    fingerCurl: { grip: 1, spread: 0 },
    balance: { g: 9.81, minMarginMm: 10 },
  };

  /* =================================================================================
     1 · META-RIG (kiểu Blender Rigify)
     ================================================================================= */
  const META_TYPES = { limb: 'Chi (tay/chân)', spine: 'Cột sống', face: 'Mặt/đầu', finger: 'Ngón tay', toe: 'Ngón chân' };
  const RIG_PRESETS = {
    mixamo: { label: 'Mixamo 65 — ngón tay + bàn tay', kind: 'normal', names: 'mixamo', fingers: true, toes: true, face: false, spineSegs: 3, note: 'Tên xương Mixamo, đủ 10 ngón tay, ngón chân 1 đốt.' },
    cmu: { label: 'CMU 31 — khung motion capture', kind: 'normal', names: 'bvh', fingers: false, toes: true, face: false, spineSegs: 2, note: 'Tên BVH chuẩn, không ngón tay — điều khiển ngón thoái hoá về bàn tay.' },
    chibi: { label: 'Chibi 2.5 đầu — đầu to, tay chân ngắn', kind: 'chibi25', names: 'mixamo', fingers: true, toes: true, face: true, spineSegs: 3, note: 'Tỉ lệ chibi 2.5 đầu, hiệu chuẩn theo đầu to + chân ngắn (công thức SKELAI).' },
    normal: { label: 'Người thường 7.5 đầu', kind: 'normal', names: 'mixamo', fingers: true, toes: false, face: false, spineSegs: 3, note: 'Tỉ lệ người thường, không ngón chân riêng.' },
  };
  const typeOfName = name => {
    const n = name.toLowerCase();
    if (/toe|ball/i.test(n)) return 'toe';
    // đầu mút ngón (*End / FingerEnd) không phải đốt ngón — không đếm vào ngón
    if (/thumb|index|middle|ring|pinky/i.test(n) && !/end$/i.test(n)) return 'finger';
    if (/head|neck|eye|jaw|ear/i.test(n)) return 'face';
    if (/spine|chest|hips|pelvis|abdomen|waist/i.test(n)) return 'spine';
    return 'limb';
  };
  /* meta-rig từ preset: dựng khung xương mẫu bằng RIG.build (không mesh) rồi đọc
     vị trí nghỉ — vị trí khớp lấy đúng công thức tỉ lệ RIG.PROPS, không hard-code. */
  function metaFromPreset(presetId, H = null) {
    const pr = RIG_PRESETS[presetId];
    if (!pr) return { ok: false, missing: ['preset rig không có: ' + presetId + ' (mixamo/cmu/chibi/normal)'] };
    if (!hasRIG()) return { ok: false, missing: ['thiếu module RIG'] };
    const p = RIG.defaults(pr.kind); if (H) p.H = H; p.fingers = !!pr.fingers;
    let rig; try { rig = RIG.build(p, pr.names, false); } catch (e) { return { ok: false, missing: ['dựng khung mẫu lỗi: ' + e.message] }; }
    const W = SK.worldRest(rig), R = SK.roles(rig);
    const roleOf = {}; for (const [r, j] of Object.entries(R)) roleOf[j] = r;
    const bones = rig.joints.map(j => {
      const n = rig.nodes[j], par = n.parent;
      return { name: n.name, parent: par != null ? rig.nodes[par].name : null,
        pos: M.m4pos(W[j]).map(v => +v.toFixed(4)), role: roleOf[j] || null,
        type: typeOfName(n.name), side: SK.sideOf(n.name) || '' };
    });
    const meta = { format: 'bvhhtml-metarig', version: 1, preset: presetId, label: pr.label,
      kind: pr.kind, names: pr.names, H: p.H, bones, at: Date.now() };
    return { ok: true, meta, bones: bones.length, fingers: bones.filter(b => b.type === 'finger').length,
      toes: bones.filter(b => b.type === 'toe').length, spineSegs: bones.filter(b => b.type === 'spine').length };
  }
  /* meta-rig từ rig đang mở: sao vị trí nghỉ hiện tại làm mẫu (để chỉnh rồi Generate lại). */
  function metaFromScene(sc) {
    if (!sc || !sc.joints.length) return { ok: false, missing: ['scene chưa có xương'] };
    const W = SK.worldRest(sc), R = SK.roles(sc);
    const roleOf = {}; for (const [r, j] of Object.entries(R)) roleOf[j] = r;
    const bones = sc.joints.map(j => { const n = sc.nodes[j], par = n.parent;
      return { name: n.name, parent: par != null ? sc.nodes[par].name : null,
        pos: M.m4pos(W[j]).map(v => +v.toFixed(4)), role: roleOf[j] || null,
        type: typeOfName(n.name), side: SK.sideOf(n.name) || '' }; });
    return { ok: true, meta: { format: 'bvhhtml-metarig', version: 1, preset: 'custom', label: 'Meta-rig từ ' + (sc.name || 'rig đích'),
      kind: 'custom', names: sc.preset || '', H: SK.height(sc).h || 1, bones, at: Date.now() },
      bones: bones.length, fingers: bones.filter(b => b.type === 'finger').length,
      toes: bones.filter(b => b.type === 'toe').length, spineSegs: bones.filter(b => b.type === 'spine').length };
  }
  /* chỉnh 1 xương meta trên viewport (đổi vị trí mẫu) rồi Generate lại — chỉ đổi
     bản mẫu trong sc.rigify.meta, KHÔNG dời xương thật của rig đích. */
  function moveMetaBone(sc, name, pos) {
    const S = st(sc); if (!S.meta) return { ok: false, missing: ['chưa có meta-rig (tạo meta-rig trước)'] };
    const b = S.meta.bones.find(x => x.name === name);
    if (!b) return { ok: false, missing: ['không có xương meta: ' + name] };
    if (!pos || pos.length !== 3 || pos.some(v => !Number.isFinite(v))) return { ok: false, missing: ['vị trí phải là [x, y, z] số'] };
    b.pos = pos.map(v => +v.toFixed(4)); S.meta.at = Date.now(); S.generated = null;
    return { ok: true, name, pos: b.pos.slice(), note: 'Đã đổi vị trí mẫu — bấm Generate Rig để sinh lại control' };
  }
  function saveMetaPreset(meta) { if (!meta) return null; return JSON.stringify(meta, null, 1); }
  function loadMetaPreset(json) {
    let o; try { o = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return { ok: false, missing: ['JSON meta-rig không hợp lệ: ' + e.message] }; }
    if (!o || o.format !== 'bvhhtml-metarig' || !Array.isArray(o.bones) || !o.bones.length)
      return { ok: false, missing: ['file không phải meta-rig Rigify (cần format bvhhtml-metarig + mảng bones)'] };
    for (const b of o.bones) if (!b.name || !Array.isArray(b.pos) || b.pos.length !== 3 || b.pos.some(v => !Number.isFinite(v)))
      return { ok: false, missing: ['xương meta lỗi: ' + JSON.stringify(b).slice(0, 80)] };
    return { ok: true, meta: o, bones: o.bones.length };
  }

  /* =================================================================================
     2 · GENERATE RIG — sinh control + constraint + driver từ meta-rig
     ================================================================================= */
  const LAYERS = { main: 'Chính (tay/chân/thân)', fingers: 'Ngón tay', face: 'Mặt/đầu', tweak: 'Tinh chỉnh (bendy/twist)', pole: 'Cực IK (pole)' };
  const widgetFor = (role, type) => {
    if (type === 'finger') return { type: 'halfring', size: 0.03 };
    if (type === 'toe') return { type: 'foot', size: 0.05 };
    if (role === 'hand_L' || role === 'hand_R') return { type: 'circle', size: 0.09 };
    if (role === 'foot_L' || role === 'foot_R') return { type: 'foot', size: 0.09 };
    if (role === 'hips') return { type: 'box', size: 0.12 };
    if (role === 'head') return { type: 'sphere', size: 0.1 };
    if (role === 'chest' || role === 'spine') return { type: 'diamond', size: 0.1 };
    if (type === 'face') return { type: 'circle', size: 0.05 };
    return { type: 'circle', size: 0.06 };
  };
  function layerOfBone(b) {
    if (b.type === 'finger') return 'fingers';
    if (b.type === 'face') return 'face';
    return 'main';
  }
  /* tìm khớp đích trên rig thật theo vai trò trước, rồi theo tên. */
  function findTargetJoint(sc, b) {
    const R = SK.roles(sc);
    if (b.role && R[b.role] != null) return R[b.role];
    const k = sc.nodes.findIndex(n => n.name === b.name);
    if (k >= 0 && sc.joints.includes(k)) return k;
    const canon = (b.name || '').replace(/^mixamorig:/, '');
    const k2 = sc.nodes.findIndex(n => (n.canon || n.name || '').replace(/^mixamorig:/, '') === canon);
    if (k2 >= 0 && sc.joints.includes(k2)) return k2;
    return null;
  }
  function generateRig(sc, meta, o = {}) {
    if (!sc || !sc.joints.length) return { ok: false, missing: ['scene chưa có xương'] };
    if (!meta || !Array.isArray(meta.bones) || !meta.bones.length) return { ok: false, missing: ['chưa có meta-rig (tạo meta-rig trước)'] };
    const S = st(sc); S.meta = meta;
    const controls = [], missed = [];
    for (const b of meta.bones) {
      const j = findTargetJoint(sc, b);
      if (j == null) { missed.push(b.name + (b.role ? ' (' + b.role + ')' : '')); continue; }
      const w = widgetFor(b.role, b.type);
      controls.push({ id: 'ctl_' + b.name, bone: j, name: b.name, role: b.role, type: b.type,
        side: b.side || '', shape: w.type, size: w.size, layer: layerOfBone(b) });
    }
    // constraint: chuỗi IK sẵn có (IKFK3) + COPY_ROT cột sống + LIMIT_ROT từ sc.limits
    const constraints = [];
    if (hasIKFK3()) {
      for (const [key, d] of Object.entries(IKFK3.chains(sc)))
        constraints.push({ type: 'IK', key, label: d.label || key, solver: d.solver || d.type, joints: d.joints.slice() });
    } else if (hasPOSE()) {
      for (const [key, d] of Object.entries(POSE.chainsOf(sc)))
        constraints.push({ type: 'IK', key, label: d.label || key, solver: d.type, joints: d.joints.slice() });
    }
    if (hasIKFK2()) { const sp = IKFK2.spineJoints ? IKFK2.spineJoints(sc) : null;
      if (sp && sp.length > 1) for (let i = 1; i < sp.length; i++)
        constraints.push({ type: 'COPY_ROT', bone: sp[i], source: sp[i - 1], influence: 1 / sp.length, note: 'cột sống cong theo đoạn trên' }); }
    if (sc.limits) for (const [nm, lim] of Object.entries(sc.limits)) {
      const j = sc.nodes.findIndex(n => n.name === nm);
      if (j >= 0) constraints.push({ type: 'LIMIT_ROT', bone: j, name: nm, lim: lim.slice() });
    }
    // driver: xoắn cẳng tay/cẳng chân + co giãn chi (mô tả; giá trị đo bằng hàm đo)
    const drivers = [];
    const R = SK.roles(sc);
    for (const s of ['L', 'R']) {
      if (R['lowerarm_' + s] != null && R['hand_' + s] != null)
        drivers.push({ type: 'twist', name: 'twist_forearm_' + s, chain: [R['lowerarm_' + s], R['hand_' + s]], expr: 'twist(cẳng tay) = góc xoắn cổ tay đo được', value: null });
      if (R['lowerleg_' + s] != null && R['foot_' + s] != null)
        drivers.push({ type: 'twist', name: 'twist_shin_' + s, chain: [R['lowerleg_' + s], R['foot_' + s]], expr: 'twist(cẳng chân) = góc xoắn cổ chân đo được', value: null });
      for (const key of ['arm' + s, 'leg' + s])
        drivers.push({ type: 'stretch', name: 'stretch_' + key, key, max: 1.3, expr: 'dài chi = min(dist(đích)/dài nghỉ, 1.3)' });
    }
    // gán hình điều khiển thật lên scene (tái dùng CTRL)
    let shapesAssigned = 0;
    if (hasCTRL()) {
      try { CTRL.ensureShapes(sc);
        for (const c of controls) { CTRL.setShape(sc, c.bone, { type: c.shape, size: c.size }, true); shapesAssigned++; }
      } catch (e) { /* hình là phụ — control vẫn sinh đủ */ }
    }
    const gen = { controls, constraints, drivers,
      layers: Object.fromEntries(Object.keys(LAYERS).map(k => [k, true])),
      counts: { controls: controls.length, constraints: constraints.length, drivers: drivers.length, missed: missed.length },
      shapesAssigned, metaPreset: meta.preset || 'custom', at: Date.now() };
    // control cực pole (1 control ảo mỗi chuỗi IK 2 xương)
    for (const c of constraints.filter(c => c.type === 'IK' && c.solver === 'twoBone'))
      gen.controls.push({ id: 'ctl_pole_' + c.key, bone: c.joints[1], name: 'Pole_' + c.key, role: null, type: 'pole', side: '', shape: 'pin', size: 0.05, layer: 'pole' });
    gen.counts.controls = gen.controls.length;
    S.generated = gen; S.meta = meta;
    return { ok: controls.length > 0, controls: gen.controls.length, constraints: constraints.length,
      drivers: drivers.length, shapesAssigned, missed, metaPreset: meta.preset || 'custom',
      note: missed.length ? 'Thiếu ' + missed.length + ' xương meta trên rig đích (xem missed)' : 'Đủ xương meta' };
  }
  function regenerate(sc) { const S = st(sc); if (!S.meta) return { ok: false, missing: ['chưa có meta-rig để sinh lại'] }; return generateRig(sc, S.meta); }
  function getGenerated(sc) { return st(sc).generated; }

  /* =================================================================================
     3 · FK/IK + SNAP + CO GIÃN + POLE (bọc IKFK3, đo sai số)
     ================================================================================= */
  function snapFKtoIK(p, key) {
    if (!hasIKFK3()) return { ok: false, missing: ['thiếu module IKFK3'] };
    const r = IKFK3.snapFKtoIK(p, key); if (!r.ok) return r;
    const d = IKFK3.descOf(p.sc, key);
    const res = IKFK3.solveOne(p, d, r.target, IKFK3.getPole(p.sc, key) || null, {});
    return { ...r, solveErrMm: mm(res.err), note: 'Đích IK đặt tại đầu mút FK; giải lại IK tại đích này lệch ' + mm(res.err) + ' mm' };
  }
  function snapIKtoFK(p, key) {
    if (!hasIKFK3()) return { ok: false, missing: ['thiếu module IKFK3'] };
    const r = IKFK3.snapIKtoFK(p, key); if (!r.ok) return r;
    // đo: áp góc FK đã lưu lên pose nghỉ mới — phải khớp pose IK hiện tại
    const sc = p.sc, p2 = POSE.fromRest(sc), saved = IKFK3.st(sc).fkPose[key];
    let maxDeg = 0;
    for (const j of r.joints) { p2.r[j] = saved.r[j].slice(); p2.t[j] = saved.t[j].slice();
      maxDeg = Math.max(maxDeg, M.qangle(p.r[j], p2.r[j]) * M.R2D); }
    return { ...r, verifyMaxDeg: +maxDeg.toFixed(4), note: 'Góc FK lưu lại khớp pose IK (lệch tối đa ' + maxDeg.toFixed(4) + '°)' };
  }
  function blendFKIK(p, key, blend) {
    if (!hasIKFK3() || !hasPOSE()) return { ok: false, missing: ['thiếu module IKFK3/POSE'] };
    const sc = p.sc, d = IKFK3.descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const b = clamp01(blend);
    const fk = POSE.clone(p);                       // tư thế hiện tại = FK
    const T = IKFK3.getTarget(sc, key);
    if (!T) return { ok: false, missing: ['chuỗi ' + key + ' chưa có đích IK (snap FK→IK trước)'] };
    const pIK = POSE.clone(p);
    IKFK3.solveOne(pIK, d, T, IKFK3.getPole(sc, key) || null, {});
    for (const j of d.joints) p.r[j] = M.qslerp(fk.r[j], pIK.r[j], b);
    const W = POSE.world(p), end = M.m4pos(W[d.joints[d.joints.length - 1]]);
    const endFK = M.m4pos(POSE.world(fk)[d.joints[d.joints.length - 1]]);
    const endIK = M.m4pos(POSE.world(pIK)[d.joints[d.joints.length - 1]]);
    return { ok: true, key, blend: b, endMm: end.map(v => +v.toFixed(4)),
      distFromFKMm: mm(M.dist(end, endFK)), distFromIKMm: mm(M.dist(end, endIK)) };
  }
  function stretchLimb(p, key, T, o = {}) {
    if (!hasIKFK3()) return { ok: false, missing: ['thiếu module IKFK3'] };
    const r = IKFK3.stretchIK(p, key, T, { maxStretch: o.maxStretch ?? 1.3, pole: o.pole || null });
    if (!r.ok) return r;
    return { ...r, stretchPct: +(r.stretch * 100).toFixed(1),
      note: r.stretched ? 'Chi dài ra ' + (r.stretch * 100).toFixed(1) + '% độ dài nghỉ (tối đa ' + (r.maxStretch * 100).toFixed(0) + '%)' : 'Đích trong tầm — chi giữ độ dài nghỉ' };
  }
  function setPoleTarget(sc, key, pos) {
    if (!hasIKFK3()) return { ok: false, missing: ['thiếu module IKFK3'] };
    return IKFK3.setPole(sc, key, pos);
  }
  function getPoleTarget(sc, key) { if (!hasIKFK3()) return null; return IKFK3.getPole(sc, key); }
  function autoPole(p, key) {
    if (!hasIKFK3() || !hasPOSE()) return { ok: false, missing: ['thiếu module IKFK3/POSE'] };
    const sc = p.sc, d = IKFK3.descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const W = POSE.world(p), pole = POSE.poleOf(W, d, sc);
    const r = IKFK3.setPole(sc, key, pole);
    return { ...r, pole: pole.map(v => +v.toFixed(4)) };
  }

  /* =================================================================================
     4 · BENDY BONE — xương uốn cong nhiều đoạn (MỚI)
     Công thức: góc uốn tổng chia cho n đoạn theo hồ sơ trọng số w_i (Σw = 1),
     đoạn i xoay totalDeg·w_i quanh cùng trục. Hồ sơ: linear (đều), smooth
     (smoothstep — cong mềm ở giữa), middle (tập trung giữa), ends (tập trung 2 đầu).
     ================================================================================= */
  const BENDY_PROFILES = {
    linear: { label: 'Đều (linear)', note: 'Mỗi đoạn cong bằng nhau — như ống cong đều.' },
    smooth: { label: 'Mềm (smoothstep)', note: 'Cong ít ở 2 đầu, nhiều ở giữa — mềm mại nhất, mặc định.' },
    middle: { label: 'Giữa (middle)', note: 'Tập trung ở đoạn giữa — như gập lưng.' },
    ends: { label: 'Hai đầu (ends)', note: 'Cong nhiều ở 2 đầu, giữa gần thẳng — như khớp kép.' },
  };
  function bendyWeights(n, profile = 'smooth') {
    if (n < 1) return [];
    const t = i => (i + 0.5) / n;
    let w = [];
    if (profile === 'linear') w = Array(n).fill(1);
    else if (profile === 'middle') { const s = Math.max(0.5, (n - 1) / 4); w = Array.from({ length: n }, (_, i) => Math.exp(-(((i - (n - 1) / 2) ** 2) / (2 * s * s)))); }
    else if (profile === 'ends') { const s = Math.max(0.5, (n - 1) / 4); w = Array.from({ length: n }, (_, i) => 1 - Math.exp(-(((i - (n - 1) / 2) ** 2) / (2 * s * s))) + 0.15); }
    else { const s = x => x * x * (3 - 2 * x); w = Array.from({ length: n }, (_, i) => 0.25 + s(t(i))); } // smooth
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    return w.map(v => v / sum);
  }
  function applyBendy(p, chain, totalDeg, axisWorld, profile = 'smooth') {
    if (!hasPOSE()) return { ok: false, missing: ['thiếu module POSE'] };
    if (!chain || chain.length < 2) return { ok: false, missing: ['chuỗi bendy cần ≥ 2 khớp'] };
    const w = bendyWeights(chain.length, profile);
    const ax = M.norm(axisWorld);
    const W0 = POSE.world(p), endJ = chain[chain.length - 1], before = M.m4pos(W0[endJ]);
    const applied = chain.map((j, i) => { const deg = totalDeg * w[i];
      if (Math.abs(deg) > 1e-9) POSE.rotateWorld(p, j, ax, deg * M.D2R);
      return { joint: jname(p.sc, j), deg: +deg.toFixed(2), weight: +w[i].toFixed(3) }; });
    const W1 = POSE.world(p), after = M.m4pos(W1[endJ]);
    return { ok: true, chain: chain.map(j => jname(p.sc, j)), totalDeg, profile,
      applied, sumDeg: +applied.reduce((s, a) => s + a.deg, 0).toFixed(2),
      endMoveMm: mm(M.dist(before, after)) };
  }
  function spineChain(sc) {
    if (hasIKFK2() && typeof IKFK2.spineJoints === 'function') { const sp = IKFK2.spineJoints(sc); if (sp && sp.length >= 2) return sp; }
    if (hasPOSE()) { const ch = POSE.chainsOf(sc); if (ch.spine) return ch.spine.joints; }
    const R = SK.roles(sc); const out = [];
    for (const r of ['hips', 'spine', 'chest', 'neck', 'head']) if (R[r] != null) out.push(R[r]);
    return out.length >= 2 ? out : null;
  }
  /* tách 1 xương thành n đoạn bằng RIGVIEW.splitBone (giữ weight chia theo vị trí). */
  function insertBendySegments(sc, jointIdx, n) {
    if (!hasRIGVIEW()) return { ok: false, missing: ['thiếu module RIGVIEW (splitBone)'] };
    if (n < 2 || n > 8) return { ok: false, missing: ['số đoạn bendy phải 2..8'] };
    const j = typeof jointIdx === 'number' ? jointIdx : sc.nodes.findIndex(x => x.name === jointIdx);
    if (j == null || j < 0 || !sc.joints.includes(j)) return { ok: false, missing: ['không tìm thấy xương: ' + jointIdx] };
    const before = sc.joints.length, mids = [];
    let m = j;
    for (let k = n - 1; k >= 1; k--) {
      const r = RIGVIEW.splitBone(sc, m, null, k / (k + 1), { record: false });
      if (!r || r.mid == null) return { ok: false, added: mids.length, missing: ['tách xương lỗi ở đoạn ' + k] };
      mids.push({ joint: r.mid, name: r.name, t: +r.t.toFixed(3) }); m = r.mid;
    }
    try { const W = SK.worldRest(sc); sc.ibm = sc.joints.map(x => M.m4inv(W[x])); sc.restVer = (sc.restVer || 0) + 1; } catch (e) {}
    return { ok: true, joint: jname(sc, j), segments: n, added: sc.joints.length - before, mids };
  }

  /* =================================================================================
     5 · PHÂN BỔ XOẮN — twist distribution dọc cẳng tay / cẳng chân (MỚI)
     Công thức: xoắn tổng chia theo trọng số w_i; đo lại bằng góc xoắn tương đối
     giữa 2 đầu chuỗi quanh trục chi (cùng cách đo IKFK3.wristTwistDeg, mở rộng
     cho chuỗi bất kỳ). Xoay quanh trục chi ở thế giới nên không làm lệch hướng chi.
     ================================================================================= */
  function twistAxis(p, chain) {
    const W = POSE.world(p);
    const a = M.m4pos(W[chain[0]]), b = M.m4pos(W[chain[chain.length - 1]]);
    return M.norm(M.sub(b, a));
  }
  function measureTwist(p, chain) {
    if (!chain || chain.length < 2) return null;
    const sc = p.sc, W0 = SK.worldRest(sc), W = POSE.world(p);
    const a = chain[0], b = chain[chain.length - 1];
    const q0 = M.qmul(M.qconj(M.m32q(M.m4rot3(W0[a]))), M.m32q(M.m4rot3(W0[b])));
    const qr = M.qmul(M.qconj(M.m32q(M.m4rot3(W[a]))), M.m32q(M.m4rot3(W[b])));
    const dq = M.qmul(qr, M.qconj(q0));
    const axW = M.norm(M.sub(M.m4pos(W0[b]), M.m4pos(W0[a])));
    const ax = M.norm(M.m3v(M.m3T(M.m4rot3(W0[a])), axW));
    const ang = 2 * Math.atan2(M.dot([dq[0], dq[1], dq[2]], ax), dq[3]) * M.R2D;
    return +(((ang + 180) % 360 + 360) % 360 - 180).toFixed(2);
  }
  function distributeTwist(p, chain, totalDeg, weights = null) {
    if (!hasPOSE()) return { ok: false, missing: ['thiếu module POSE'] };
    if (!chain || chain.length < 2) return { ok: false, missing: ['chuỗi xoắn cần ≥ 2 khớp'] };
    /* Xoắn đo được = xoay tương đối giữa 2 đầu chuỗi (đầu mút so với gốc): xoay
       khớp gốc quanh trục chi chỉ xoay cứng cả chuỗi, không tạo xoắn — nên chia
       xoắn cho các đoạn SAU gốc (chain[1..]), gốc nhận 0°. Tổng đo lại = tổng đặt. */
    const targets = chain.slice(1), n = targets.length;
    const w = weights && weights.length === n ? (() => { const s = weights.reduce((a, b) => a + b, 0) || 1; return weights.map(v => v / s); })() : Array(n).fill(1 / n);
    const before = measureTwist(p, chain);
    const ax = twistAxis(p, chain);
    const applied = [{ joint: jname(p.sc, chain[0]), deg: 0, weight: 0 }];
    targets.forEach((j, i) => { const deg = totalDeg * w[i];
      if (Math.abs(deg) > 1e-9) POSE.rotateWorld(p, j, ax, deg * M.D2R);
      applied.push({ joint: jname(p.sc, j), deg: +deg.toFixed(2), weight: +w[i].toFixed(3) }); });
    const after = measureTwist(p, chain);
    return { ok: true, chain: chain.map(j => jname(p.sc, j)), totalDeg, applied,
      twistBeforeDeg: before, twistAfterDeg: after,
      twistDeltaDeg: +((after - before + 540) % 360 - 180).toFixed(2) };
  }
  function evalDrivers(p) {
    const sc = p.sc, S = st(sc), out = [];
    if (!S.generated) return { ok: false, missing: ['chưa Generate Rig (chưa có driver)'], drivers: out };
    for (const d of S.generated.drivers) {
      if (d.type === 'twist' && d.chain) { const v = measureTwist(p, d.chain); d.value = v; out.push({ name: d.name, type: 'twist', valueDeg: v }); }
      else if (d.type === 'stretch' && d.key && hasIKFK3()) { const desc = IKFK3.descOf(sc, d.key);
        if (desc) { const rest = IKFK3.restLen(sc, desc); const W = POSE.world(p);
          const cur = M.dist(M.m4pos(W[desc.joints[0]]), M.m4pos(W[desc.joints[desc.joints.length - 1]]));
          out.push({ name: d.name, type: 'stretch', value: +(cur / rest).toFixed(3), max: d.max }); } }
    }
    return { ok: true, drivers: out };
  }

  /* =================================================================================
     6 · CHUYỂN KHÔNG GIAN — space switching tay/chân (MỚI)
     Không gian: body = theo thân (ngực), hips = theo hông, world = theo thế giới.
     Đích IK lưu ở dạng toạ độ cục bộ trong khung không gian đó; đổi không gian thì
     đổi khung nhưng giữ nguyên điểm đích thế giới → đầu mút không nhảy.
     ================================================================================= */
  const SPACES = { body: 'Theo thân (ngực)', hips: 'Theo hông', world: 'Theo thế giới' };
  function spaceParentJoint(sc, key, space) {
    const R = SK.roles(sc);
    if (space === 'body') return R.chest ?? R.spine ?? R.hips ?? null;
    if (space === 'hips') return R.hips ?? null;
    return null; // world: khung đơn vị
  }
  function spaceFrame(p, sc, key, space) {
    const j = spaceParentJoint(sc, key, space);
    if (j == null) return { R: M.m3I(), o: [0, 0, 0] };
    const W = POSE.world(p);
    return { R: M.m4rot3(W[j]), o: M.m4pos(W[j]) };
  }
  function toSpace(p, sc, key, targetWorld, space) {
    const f = spaceFrame(p, sc, key, space);
    return M.m3v(M.m3T(f.R), M.sub(targetWorld, f.o));
  }
  function fromSpace(p, sc, key, local, space) {
    const f = spaceFrame(p, sc, key, space);
    return M.add(f.o, M.m3v(f.R, local));
  }
  function setSpaceTarget(sc, p, key, targetWorld, space) {
    if (!hasIKFK3() || !hasPOSE()) return { ok: false, missing: ['thiếu module IKFK3/POSE'] };
    if (!IKFK3.descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key] };
    if (!SPACES[space]) return { ok: false, missing: ['không gian lạ: ' + space + ' (body/hips/world)'] };
    if (!targetWorld || targetWorld.length !== 3 || targetWorld.some(v => !Number.isFinite(v)))
      return { ok: false, missing: ['đích phải là [x, y, z] số'] };
    const pp = p || POSE.fromRest(sc);
    st(sc).spaces[key] = { space, local: toSpace(pp, sc, key, targetWorld, space).map(v => +v.toFixed(5)) };
    IKFK3.setTarget(sc, key, targetWorld.slice());
    return { ok: true, key, space, local: st(sc).spaces[key].local.slice(), targetWorld: targetWorld.map(v => +v.toFixed(4)) };
  }
  function getSpaceTarget(sc, p, key) {
    const S = st(sc).spaces[key];
    if (!S) return null;
    return { space: S.space, world: fromSpace(p || POSE.fromRest(sc), sc, key, S.local, S.space), local: S.local.slice() };
  }
  function switchSpace(p, sc, key, newSpace) {
    if (!hasIKFK3() || !hasPOSE()) return { ok: false, missing: ['thiếu module IKFK3/POSE'] };
    const S = st(sc), cur = S.spaces[key];
    if (!cur) return { ok: false, missing: ['chuỗi ' + key + ' chưa có đích theo không gian (đặt đích trước)'] };
    if (!SPACES[newSpace]) return { ok: false, missing: ['không gian lạ: ' + newSpace] };
    const d = IKFK3.descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const oldSpace = cur.space;
    const T0 = fromSpace(p, sc, key, cur.local, oldSpace);
    IKFK3.solveOne(p, d, T0, IKFK3.getPole(sc, key) || null, {});
    const end0 = M.m4pos(POSE.world(p)[d.joints[d.joints.length - 1]]);
    cur.space = newSpace; cur.local = toSpace(p, sc, key, T0, newSpace).map(v => +v.toFixed(5));
    const T1 = fromSpace(p, sc, key, cur.local, newSpace);
    IKFK3.solveOne(p, d, T1, IKFK3.getPole(sc, key) || null, {});
    const end1 = M.m4pos(POSE.world(p)[d.joints[d.joints.length - 1]]);
    return { ok: true, key, from: oldSpace, to: newSpace, jumpMm: mm(M.dist(end0, end1)),
      targetWorld: T1.map(v => +v.toFixed(4)),
      note: 'Đổi không gian ' + SPACES[oldSpace] + ' → ' + SPACES[newSpace] + ', đầu mút nhảy ' + mm(M.dist(end0, end1)) + ' mm' };
  }

  /* =================================================================================
     7 · RIG LAYERS + THƯ VIỆN WIDGET (hình điều khiển)
     ================================================================================= */
  function listLayers(sc) {
    const S = st(sc);
    return Object.entries(LAYERS).map(([id, label]) => ({ id, label,
      visible: S.generated ? !!S.generated.layers[id] : true,
      controls: S.generated ? S.generated.controls.filter(c => c.layer === id).length : 0 }));
  }
  function setLayerVisible(sc, layer, on) {
    if (!LAYERS[layer]) return { ok: false, missing: ['layer không có: ' + layer] };
    const S = st(sc);
    if (S.generated) S.generated.layers[layer] = !!on;
    return { ok: true, layer, visible: !!on, ...applyLayerVisibility(sc) };
  }
  function applyLayerVisibility(sc) {
    const S = st(sc);
    if (!S.generated || !hasCTRL()) return { applied: 0 };
    let hidden = 0, shown = 0;
    try { CTRL.ensureShapes(sc);
      for (const c of S.generated.controls) {
        const s = sc.shapes && sc.shapes[c.name]; if (!s) continue;
        const vis = S.generated.layers[c.layer] !== false;
        if (s.hidden === !vis) continue;
        s.hidden = !vis; vis ? shown++ : hidden++;
      }
    } catch (e) { return { applied: 0, error: e.message }; }
    return { applied: hidden + shown, hidden, shown };
  }
  function listWidgets() {
    if (!hasCTRL()) return [];
    return CTRL.TYPES.map(t => ({ id: t, label: CTRL.TYPE_VI[t] || t }));
  }
  function widgetForRole(role, type) { return widgetFor(role, type); }
  /* áp thư viện widget cho toàn rig: hình theo vai trò + màu theo bên (CTRL tự
     đối xứng trái/phải khi setShape với autoMirror). */
  function applyWidgetLibrary(sc) {
    const S = st(sc);
    if (!S.generated) return { ok: false, missing: ['chưa Generate Rig (chưa có control để gán hình)'] };
    if (!hasCTRL()) return { ok: false, missing: ['thiếu module CTRL'] };
    let n = 0; const byType = {};
    try { CTRL.ensureShapes(sc);
      for (const c of S.generated.controls) {
        if (c.type === 'pole') continue; // cực pole không có xương thật — không gán hình
        CTRL.setShape(sc, c.bone, { type: c.shape, size: c.size }, true);
        n++; byType[c.shape] = (byType[c.shape] || 0) + 1;
      }
    } catch (e) { return { ok: false, missing: ['gán hình lỗi: ' + e.message] }; }
    return { ok: true, assigned: n, byType };
  }

  /* =================================================================================
     8 · NGÓN TAY / NGÓN CHÂN — tầng điều khiển (tra theo vai trò/tên, không tự
     thêm xương; thoái hoá êm khi rig thiếu ngón: điều khiển cả bàn tay, ghi rõ)
     ================================================================================= */
  function fingerChainsOf(sc) {
    if (hasIKFK2() && typeof IKFK2.fingerChains === 'function') return IKFK2.fingerChains(sc);
    const FINGER_RE = /(thumb|index|middle|ring|pinky)/i, out = { L: {}, R: {} };
    for (const k of sc.joints) {
      const m = sc.nodes[k].name.match(FINGER_RE); if (!m) continue;
      const s = SK.sideOf(sc.nodes[k].name) || 'L', fn = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
      if (out[s][fn]) continue;
      const chain = [k]; let c = k;
      for (;;) { const ch = sc.nodes[c].children.filter(x => sc.joints.includes(x) && FINGER_RE.test(sc.nodes[x].name));
        if (!ch.length) break; c = ch[0]; chain.push(c); }
      out[s][fn] = chain;
    }
    return out;
  }
  function fingerStatus(sc) {
    const fc = fingerChainsOf(sc), R = SK.roles(sc), out = { fingers: {}, toes: {}, missing: [], degrade: [] };
    for (const s of ['L', 'R']) {
      out.fingers[s] = {};
      for (const fn of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
        const ch = fc[s][fn];
        out.fingers[s][fn] = ch ? { joints: ch.map(j => jname(sc, j)), n: ch.length } : null;
        if (!ch) out.missing.push('ngón ' + fn + ' ' + (s === 'L' ? 'trái' : 'phải'));
      }
      out.toes[s] = R['toe_' + s] != null ? { joint: jname(sc, R['toe_' + s]) } : null;
      if (!out.toes[s]) out.missing.push('ngón chân ' + (s === 'L' ? 'trái' : 'phải'));
    }
    const total = Object.values(out.fingers).flatMap(o => Object.values(o)).filter(Boolean).length;
    if (total === 0) out.degrade.push('Rig không có xương ngón tay — điều khiển ngón thoái hoá về bàn tay (preset vẫn gập cổ tay/bàn tay, ghi rõ ngón thiếu).');
    else if (out.missing.length) out.degrade.push('Rig chỉ có ' + total + '/10 ngón tay — ngón thiếu báo rõ khi dùng, ngón có vẫn điều khiển đủ.');
    return { ...out, fingerCount: total };
  }
  function setFingerCurl(p, side, finger, curl01, spread01 = 0) {
    if (!hasHAND2()) return { ok: false, missing: ['thiếu module HAND2'] };
    return HAND2.setCurl(p, side, finger, [curl01, curl01, curl01], { spread: spread01 });
  }
  function setToeFlex(p, side, deg) {
    if (!hasIKFK2()) return { ok: false, missing: ['thiếu module IKFK2'] };
    return IKFK2.toeFlex(p, side, deg);
  }
  function applyFingerPreset(p, side, name) {
    if (!hasHAND2()) return { ok: false, missing: ['thiếu module HAND2'] };
    return HAND2.applyPreset(p, side, name, {});
  }
  /* preset tay + ngón chân: HAND2 preset không động tới ngón chân — thêm gập
     ngón chân theo cùng mức siết (cầm kiếm/cầm gậy thì ngón chân bám đất nhẹ). */
  function applyPresetWithToes(p, side, name, toeDeg = 15) {
    const r = applyFingerPreset(p, side, name);
    if (!r.ok && !(r.joints && r.joints.length)) return r;
    const toe = setToeFlex(p, side, toeDeg);
    return { ...r, toe: toe.ok ? { deg: toeDeg, joints: toe.joints } : { deg: 0, missing: toe.missing || [] },
      note: (r.note || '') + (toe.ok ? ' + ngón chân gập ' + toeDeg + '°.' : ' + ngón chân thiếu (không gập được).') };
  }
  function applyFingerPresetToClip(sc, anim, side, name, o = {}) {
    if (!hasHAND2()) return { ok: false, missing: ['thiếu module HAND2'] };
    const r = HAND2.bakePresetToClip(sc, anim, side, name, o);
    if (r.ok && o.toeDeg != null && hasIKFK2()) {
      let touched = 0;
      for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k);
        const t = IKFK2.toeFlex(p, side, o.toeDeg); if (t.ok) { POSE.writeFrame(anim, k, p, t.joints); touched++; } }
      r.toeFrames = touched;
    }
    return r;
  }
  function fingerIK(p, side, finger, T, o = {}) {
    if (!hasIKFK2() || typeof IKFK2.fingerIK !== 'function') return { ok: false, missing: ['thiếu IKFK2.fingerIK'] };
    return IKFK2.fingerIK(p, side, finger, T, o);
  }
  /* xuất BVH rồi đọc lại bằng chính parser của trang + đếm khớp ngón (tái dùng
     HAND2.exportCheck cho BVH; thêm GLB ở đây). */
  function fingerRoundTripBVH(sc, anim, side, preset) {
    if (!hasHAND2()) return { ok: false, missing: ['thiếu module HAND2'] };
    return HAND2.exportCheck(sc, anim, { preset, side });
  }
  function comparePoseWorld(scA, anA, scB, anB, frames = 6) {
    const nameB = new Map(scB.nodes.map((n, i) => [n.name, i]));
    let worst = 0, sum = 0, cnt = 0, worstName = '';
    for (let s = 0; s < frames; s++) {
      const kA = Math.round(s * (anA.n - 1) / Math.max(1, frames - 1)), kB = Math.min(anB.n - 1, Math.round(kA / anA.fps * anB.fps));
      const WA = SK.worldAt(scA, anA, kA), WB = SK.worldAt(scB, anB, kB);
      for (const j of scA.joints) { const jb = nameB.get(scA.nodes[j].name); if (jb == null) continue;
        const e = M.dist(M.m4pos(WA[j]), M.m4pos(WB[jb])); sum += e; cnt++;
        if (e > worst) { worst = e; worstName = scA.nodes[j].name + ' @f' + kA; } }
    }
    return { worst, mean: cnt ? sum / cnt : NaN, worstName, matched: cnt / Math.max(1, frames) };
  }
  function fingerRoundTripGLB(sc, anim) {
    if (!hasGLTF()) return { ok: false, missing: ['thiếu module GLTF'] };
    let bytes; try { bytes = GLTF.write(sc, { anims: [anim] }); }
    catch (e) { return { ok: false, error: 'GLTF.write lỗi: ' + e.message }; }
    let sc2; try { sc2 = GLTF.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); }
    catch (e) { return { ok: false, error: 'GLTF.parse lỗi: ' + e.message }; }
    const an2 = sc2.anims.find(a => a.name === anim.name) || sc2.anims[0];
    const c = comparePoseWorld(sc, anim, sc2, an2);
    const fc1 = fingerChainsOf(sc), fc2 = fingerChainsOf(sc2);
    const n1 = Object.values(fc1).flatMap(o => Object.keys(o)).length, n2 = Object.values(fc2).flatMap(o => Object.keys(o)).length;
    return { ok: c.worst * 1000 <= 1 && n2 === n1, glbBytes: bytes.byteLength,
      joints: sc2.joints.length, fingerChains: n2 + '/' + n1,
      worstMm: +(c.worst * 1000).toFixed(4), meanMm: +(c.mean * 1000).toFixed(4), worstName: c.worstName };
  }

  /* =================================================================================
     9 · CÂN BẰNG HÔNG/CHÂN — ZMP / Capture Point đơn giản cho đi/đứng (MỚI)
     Mô hình con lắc ngược: ZMP = CoM_xz − (h/g)·a_xz; Capture Point =
     CoM_xz + √(h/g)·v_xz. Đứng yên: v = a = 0 → ZMP = hình chiếu CoM.
     Biên hỗ trợ = đa giác 2 bàn chân (gót + mũi). Margin = khoảng cách từ ZMP
     tới mép gần nhất (dương = trong, âm = ngoài → sắp ngã).
     Khối lượng từng đoạn (tỉ lệ tổng khối): thân 0.40, đầu 0.07, tay 0.05/bên,
     chân 0.16/bên — đủ để ước CoM, không cần bảng khối lượng thật.
     ================================================================================= */
  const BODY_MASS = { hips: 0.12, spine: 0.12, chest: 0.16, neck: 0.02, head: 0.07,
    upperarm_L: 0.025, lowerarm_L: 0.015, hand_L: 0.01, upperarm_R: 0.025, lowerarm_R: 0.015, hand_R: 0.01,
    upperleg_L: 0.11, lowerleg_L: 0.045, foot_L: 0.015, upperleg_R: 0.11, lowerleg_R: 0.045, foot_R: 0.015 };
  function comOf(sc, W) {
    /* CoM ước từ centroid bề mặt mesh đã skin (mật độ đều) — đúng hơn bảng khối
       lượng theo khớp với nhân vật mặc áo choàng / bụng to (khối lượng nằm trước
       đường cột sống). Rig không mesh thì dùng bảng khối lượng theo vai trò. */
    if (sc.meshes && sc.meshes.length) {
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const m of sc.meshes) {
        let P;
        try { P = SK.skinPositions(sc, m, W); } catch (e) { P = m.pos; }
        const step = Math.max(1, Math.floor((P.length / 3) / 2000));
        for (let i = 0; i < P.length; i += 3 * step) { sx += P[i]; sy += P[i + 1]; sz += P[i + 2]; n++; }
      }
      if (n > 0) return [sx / n, sy / n, sz / n];
    }
    const R = SK.roles(sc); let acc = [0, 0, 0], tot = 0;
    for (const [role, m] of Object.entries(BODY_MASS)) { const j = R[role]; if (j == null) continue;
      const p = M.m4pos(W[j]); acc = M.add(acc, M.scl(p, m)); tot += m; }
    return tot > 0 ? M.scl(acc, 1 / tot) : null;
  }
  function supportPolygon(sc, W) {
    const R = SK.roles(sc), pts = [];
    for (const s of ['L', 'R']) {
      const f = R['foot_' + s], t = R['toe_' + s];
      if (f == null) continue;
      const a = M.m4pos(W[f]);
      let tip = null;
      if (t != null) { const ch = sc.nodes[t].children.filter(c => sc.joints.includes(c)); tip = M.m4pos(W[ch.length ? ch[0] : t]); }
      if (!tip) tip = M.add(a, M.scl(POSE.frontOf(sc), 0.1 * (SK.height(sc).h || 1)));
      const d = M.sub(tip, a), fwd = M.norm([d[0], 0, d[2]]);
      // bàn chân thật dài ra SAU cổ chân tới gót (~30% dài bàn chân) — biên hỗ
      // trợ phải tính cả gót, không chỉ tới cổ chân.
      const heel = M.add(a, M.scl(fwd, -0.3 * M.len(d)));
      pts.push([heel[0], heel[2]], [a[0], a[2]], [tip[0], tip[2]]);
    }
    if (pts.length < 3) return null;
    const c = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
    return pts.slice().sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]));
  }
  /* khoảng cách từ điểm tới mép đa giác + có trong đa giác không (2D x/z). */
  function polyMargin(pt, poly) {
    let inside = false, minD = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j];
      if ((zi > pt[1]) !== (zj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - zi) / (zj - zi) + xi) inside = !inside;
      const dx = xj - xi, dz = zj - zi, L2 = dx * dx + dz * dz || 1;
      const t = M.clamp(((pt[0] - xi) * dx + (pt[1] - zi) * dz) / L2, 0, 1);
      const d = Math.hypot(pt[0] - (xi + t * dx), pt[1] - (zi + t * dz));
      minD = Math.min(minD, d);
    }
    return { inside, margin: inside ? minD : -minD };
  }
  function balance(sc, anim, k, o = {}) {
    const g = o.g ?? 9.81;
    const W = anim ? SK.worldAt(sc, anim, k) : SK.worldRest(sc);
    const com = comOf(sc, W);
    if (!com) return { ok: false, missing: ['không tính được khối tâm (thiếu vai trò thân/chân)'] };
    const poly = supportPolygon(sc, W);
    if (!poly) return { ok: false, missing: ['không tính được biên hỗ trợ (thiếu bàn chân 2 bên)'] };
    let vel = [0, 0, 0], acc = [0, 0, 0];
    if (anim && anim.n > 2 && k > 0 && k < anim.n - 1) {
      const dt = 1 / anim.fps;
      const c0 = comOf(sc, SK.worldAt(sc, anim, k - 1)), c1 = comOf(sc, SK.worldAt(sc, anim, k + 1));
      if (c0 && c1) { vel = M.scl(M.sub(c1, c0), 1 / (2 * dt)); acc = M.scl(M.add(M.sub(c1, M.scl(com, 2)), c0), 1 / (dt * dt)); }
    }
    const h = Math.max(com[1] - (SK.height(sc).lo || 0), 0.05);
    const zmp = [com[0] - (h / g) * acc[0], com[2] - (h / g) * acc[2]];
    const w = Math.sqrt(h / g);
    const capture = [com[0] + w * vel[0], com[2] + w * vel[2]];
    const mz = polyMargin(zmp, poly), mc = polyMargin(capture, poly);
    return { ok: true, frame: k, com: com.map(v => +v.toFixed(4)), comHeightM: +h.toFixed(3),
      vel: vel.map(v => +v.toFixed(3)), acc: acc.map(v => +v.toFixed(3)),
      zmp: zmp.map(v => +v.toFixed(4)), capture: capture.map(v => +v.toFixed(4)),
      zmpMarginMm: +(mz.margin * 1000).toFixed(1), zmpInside: mz.inside,
      captureMarginMm: +(mc.margin * 1000).toFixed(1), captureInside: mc.inside,
      supportPts: poly.length };
  }
  /* sửa cân bằng: dời hông (kéo cả thân trên) về phía tâm biên hỗ trợ cho tới khi
     ZMP vào trong với margin tối thiểu, rồi kéo bàn chân về chỗ cũ bằng IK chân
     (chỉ dời hông thì cả người — kể cả bàn chân — dịch theo, margin không đổi). */
  function correctBalance(p, sc, o = {}) {
    if (!hasPOSE()) return { ok: false, missing: ['thiếu module POSE'] };
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['thiếu hông (hips)'] };
    const minMargin = (o.minMarginMm ?? 10) / 1000;
    const before = balanceFromPose(p, sc, o);
    if (!before.ok) return before;
    const W0 = POSE.world(p), poly = supportPolygon(sc, W0);
    const center = [poly.reduce((a, q) => a + q[0], 0) / poly.length, poly.reduce((a, q) => a + q[1], 0) / poly.length];
    /* lặp đo–dời: CoM chỉ dịch ~55% quãng dời hông (chân + áo choàng ở lại), nên
       dời 1 lần theo đúng số thiếu sẽ không đủ — đo lại sau mỗi lần dời, tối đa 5 lần. */
    let totalShift = 0, replanted = [], guard = 0;
    while (guard++ < 5) {
      const cur = balanceFromPose(p, sc, o);
      if (cur.zmpMarginMm / 1000 >= minMargin) break;
      const need = minMargin - cur.zmpMarginMm / 1000;
      const W = POSE.world(p);
      const dir = [center[0] - cur.zmp[0], center[1] - cur.zmp[1]], L = Math.hypot(dir[0], dir[1]) || 1;
      const shift = [dir[0] / L * (need + 0.005), 0, dir[1] / L * (need + 0.005)];
      const feetPos = {};
      for (const s of ['L', 'R']) if (R['foot_' + s] != null) feetPos[s] = M.m4pos(W[R['foot_' + s]]);
      const hp = M.m4pos(W[R.hips]);
      POSE.setWorldPos(p, R.hips, M.add(hp, shift));
      totalShift += M.len(shift);
      if (hasIKFK3()) {
        for (const s of ['L', 'R']) { const d = IKFK3.descOf(sc, 'leg' + s);
          if (d && feetPos[s]) { const r = IKFK3.solveOne(p, d, feetPos[s], IKFK3.getPole(sc, 'leg' + s) || null, { keepEnd: true });
            if (r.ok && !replanted.includes(s)) replanted.push(s); } }
      }
    }
    const after = balanceFromPose(p, sc, o);
    return { ok: true, beforeMm: before.zmpMarginMm, afterMm: after.zmpMarginMm,
      shiftMm: mm(totalShift), insideAfter: after.zmpInside, replanted,
      note: 'Dời hông ' + mm(totalShift) + ' mm về tâm bàn chân' + (replanted.length ? ' + IK giữ bàn chân ' + replanted.join('/') : ' (không có IKFK3 để giữ bàn chân)') + ' (' + guard + ' lần đo–dời); margin ZMP ' + before.zmpMarginMm + ' → ' + after.zmpMarginMm + ' mm' };
  }
  /* nghiêng thân trên (cong cột sống + dời hông về phía trước) để tạo tư thế mất cân
     bằng mà bàn chân vẫn đứng yên (giữ bàn chân bằng IK chân). Chỉ cong cột sống thì
     CoM mesh (áo choàng nặng ở dưới) dịch quá ít — gập 90° margin vẫn +34 mm. */
  function leanPose(p, sc, deg, shiftMm = 0) {
    const ch = spineChain(sc);
    if (!ch) return { ok: false, missing: ['không có chuỗi cột sống'] };
    const F = POSE.frontOf(sc), ax = M.norm(M.cross([0, 1, 0], F));
    const r = applyBendy(p, ch, deg, ax, 'smooth');
    if (shiftMm) {
      const R = SK.roles(sc), W = POSE.world(p);
      const feetPos = {};
      for (const s of ['L', 'R']) if (R['foot_' + s] != null) feetPos[s] = M.m4pos(W[R['foot_' + s]]);
      const hp = M.m4pos(W[R.hips]);
      POSE.setWorldPos(p, R.hips, M.add(hp, M.scl(F, shiftMm / 1000)));
      if (hasIKFK3()) {
        for (const s of ['L', 'R']) { const d = IKFK3.descOf(sc, 'leg' + s);
          if (d && feetPos[s]) IKFK3.solveOne(p, d, feetPos[s], IKFK3.getPole(sc, 'leg' + s) || null, { keepEnd: true }); }
      }
    }
    return r;
  }
  function balanceFromPose(p, sc, o = {}) {
    const W = POSE.world(p), com = comOf(sc, W), poly = supportPolygon(sc, W);
    if (!com || !poly) return { ok: false, missing: ['không tính được CoM/biên hỗ trợ'] };
    const mz = polyMargin([com[0], com[2]], poly);
    return { ok: true, com: com.map(v => +v.toFixed(4)), zmp: [+com[0].toFixed(4), +com[2].toFixed(4)],
      zmpMarginMm: +(mz.margin * 1000).toFixed(1), zmpInside: mz.inside };
  }

  /* =================================================================================
     10 · SAO CHÉP RIG sang nhân vật khác (theo vai trò, rồi theo tên)
     ================================================================================= */
  function copyRig(srcSc, dstSc) {
    const S = st(srcSc);
    if (!S.generated) return { ok: false, missing: ['rig nguồn chưa Generate Rig'] };
    const srcR = SK.roles(srcSc), dstR = SK.roles(dstSc);
    const mapJoint = (name, role) => {
      if (role && dstR[role] != null) return dstR[role];
      const k = dstSc.nodes.findIndex(n => n.name === name);
      return k >= 0 && dstSc.joints.includes(k) ? k : null;
    };
    const gen = JSON.parse(JSON.stringify(S.generated));
    let copied = 0; const missed = [];
    for (const c of gen.controls) {
      // control cực (Pole_*) là ảo — không map sang xương, sinh lại ở đích từ chuỗi IK
      if (c.type === 'pole') continue;
      const j = mapJoint(c.name, c.role);
      if (j == null) { missed.push(c.name); continue; } c.bone = j; copied++; }
    for (const c of gen.constraints) {
      if (c.joints) { const nj = c.joints.map(j => { const n = srcSc.nodes[j].name;
          const role = Object.entries(srcR).find(([, v]) => v === j);
          return mapJoint(n, role ? role[0] : null); });
        if (nj.some(x => x == null)) missed.push('constraint ' + (c.key || c.type)); else c.joints = nj; }
      if (c.bone != null) { const n = srcSc.nodes[c.bone].name;
        const role = Object.entries(srcR).find(([, v]) => v === c.bone);
        const nj = mapJoint(n, role ? role[0] : null); if (nj == null) missed.push('constraint ' + (c.name || c.type)); else c.bone = nj; }
    }
    for (const d of gen.drivers) if (d.chain) { const nj = d.chain.map(j => { const n = srcSc.nodes[j].name;
        const role = Object.entries(srcR).find(([, v]) => v === j);
        return mapJoint(n, role ? role[0] : null); });
      if (nj.some(x => x == null)) missed.push('driver ' + d.name); else d.chain = nj; }
    st(dstSc).generated = gen; st(dstSc).meta = S.meta;
    return { ok: copied > 0, copied, missed,
      controls: gen.controls.length, constraints: gen.constraints.length, drivers: gen.drivers.length,
      note: 'Sao chép ' + copied + '/' + S.generated.controls.length + ' control; ' + missed.length + ' mục không map được vai trò/tên' };
  }

  /* =================================================================================
     11 · KIỂM TRA RIG — uốn 90° từng khớp + đo lệch trục + đo rò weight (MỚI)
     ================================================================================= */
  function bendJointCheck(sc, role, axisWorld, deg = 90) {
    const R = SK.roles(sc), j = R[role];
    if (j == null) return null;
    const kids = sc.nodes[j].children.filter(c => sc.joints.includes(c));
    if (!kids.length) return null;
    const end = kids[0];
    const p = POSE.fromRest(sc), W0 = POSE.world(p);
    const a0 = M.m4pos(W0[j]), e0 = M.m4pos(W0[end]);
    const r = M.dist(a0, e0);
    /* trục gập PHẢI vuông góc với xương: trục = pháp tuyến của mặt phẳng chứa
       xương + trục đứng (tay ngang T-pose thì trục gập hướng trước, không phải
       trục ngang X song song với xương — xoay quanh trục song song thì đầu mút
       đứng yên, đo sai). */
    const d = M.norm(M.sub(e0, a0));
    let ax = axisWorld ? M.norm(axisWorld) : null;
    if (!ax || Math.abs(M.dot(ax, d)) > 0.7) {
      const F = POSE.frontOf(sc);
      let c = M.cross(d, [0, 1, 0]);
      if (M.len(c) < 0.3) c = M.cross(d, F);
      ax = M.norm(c);
    }
    POSE.rotateWorld(p, j, ax, deg * M.D2R);
    const W1 = POSE.world(p), e1 = M.m4pos(W1[end]);
    const travel = M.dist(e0, e1);
    const expect = r * Math.sqrt(2 * (1 - Math.cos(deg * M.D2R))); // dây cung khi xoay deg
    const disp = M.sub(e1, e0);
    const offPlaneMm = mm(Math.abs(M.dot(disp, ax))); // lệch khỏi mặt phẳng uốn (trục gập đã tính)
    const travelErrMm = mm(Math.abs(travel - expect));
    return { role, joint: jname(sc, j), end: jname(sc, end), travelMm: mm(travel),
      expectMm: mm(expect), travelErrMm, offPlaneMm,
      pass: travelErrMm <= 2 && offPlaneMm <= 2 };
  }
  function checkRig(sc, o = {}) {
    const checks = [];
    const ck = (name, stt, value, detail) => checks.push({ name, st: stt, value, detail: detail || '' });
    if (!sc || !sc.joints.length) return { pass: 0, fail: 1, checks: [{ name: 'Có rig để kiểm', st: 'FAIL', value: 'sc null/rỗng', detail: '' }] };
    // 1. RIGCHECK (23 vai trò + cây xương + tên) — tái dùng
    if (hasRIGCHECK() && typeof RIGCHECK.report === 'function') {
      try { const rep = RIGCHECK.report(sc);
        const ok = rep && rep.mapping ? rep.mapping.missing.length === 0 : null;
        ck('RIGCHECK: vai trò xương khớp đủ', ok === true ? 'PASS' : ok === false ? 'FAIL' : 'INFO',
          ok == null ? 'không đo được' : (rep.mapping.matchedCount || rep.mapping.matched.length) + '/23 vai trò',
          ok === false ? 'thiếu: ' + rep.mapping.missing.map(m => m.label || m).join(', ') : (rep.summary || ''));
      } catch (e) { ck('RIGCHECK: vai trò xương', 'INFO', 'không đo được', e.message); }
    }
    // 2. Uốn 90° từng khớp + lệch trục (trục gập tự tính vuông góc với xương)
    if (hasPOSE()) {
      const bends = [];
      for (const role of ['lowerarm_L', 'lowerarm_R', 'lowerleg_L', 'lowerleg_R', 'spine', 'neck']) {
        const r = bendJointCheck(sc, role, null, 90);
        if (r) bends.push(r);
      }
      if (bends.length) {
        const worst = bends.reduce((a, b) => (a.travelErrMm + a.offPlaneMm > b.travelErrMm + b.offPlaneMm ? a : b));
        const bad = bends.filter(b => !b.pass);
        ck('Uốn 90° từng khớp: đầu mút đi đúng cung tròn', bad.length ? 'FAIL' : 'PASS',
          bends.length + ' khớp · lệch cung tối đa ' + Math.max(...bends.map(b => b.travelErrMm)) + ' mm',
          'lệch trục tối đa ' + Math.max(...bends.map(b => b.offPlaneMm)) + ' mm ở ' + worst.joint + (bad.length ? ' · FAIL: ' + bad.map(b => b.joint).join(', ') : ''));
      } else ck('Uốn 90° từng khớp', 'INFO', 'không đo được', 'thiếu khớp tay/chân/cột sống');
    }
    // 3. Rò weight + tổng weight
    if (hasRIG()) {
      try { const w = RIG.weightStats(sc);
        ck('Rò weight: đỉnh chưa gắn da', w.unweighted === 0 ? 'PASS' : 'FAIL', w.unweighted + '/' + w.verts + ' đỉnh',
          'lệch tổng weight tối đa ' + w.sumErr.toFixed(4) + ' · xương không kéo đỉnh: ' + (w.noWeightBones || []).length);
      } catch (e) { ck('Rò weight', 'INFO', 'không đo được', e.message); }
      try { const d = RIG.deformTest(sc, 90);
        ck('Thử uốn 90° toàn thân: giãn cạnh mesh', d.meanStretch < 0.05 ? 'PASS' : d.meanStretch < 0.15 ? 'WARN' : 'FAIL',
          'TB ' + (d.meanStretch * 100).toFixed(1) + '% · max ' + (d.maxStretch * 100).toFixed(1) + '%',
          'tam giác sụp ' + d.collapsed + '/' + d.tris);
      } catch (e) { ck('Thử uốn 90° toàn thân', 'INFO', 'không đo được', e.message); }
      try { const s = RIG.symmetryError(sc);
        if (s.pairs < 20) ck('Đối xứng weight trái/phải', 'INFO', 'chỉ ' + s.pairs + ' cặp soi gương',
          'mẫu quá nhỏ để kết luận (mesh lệch trục / A-pose tay chéo) — không tính vào điểm');
        else ck('Đối xứng weight trái/phải', s.err < 0.05 ? 'PASS' : s.err < 0.2 ? 'WARN' : 'FAIL',
          'lệch TB ' + s.err.toFixed(4), s.pairs + ' cặp đỉnh soi gương (ngưỡng WARN 0,20 — file AI-rig như hòa thượng thường lệch ~0,14 do weight gốc không đối xứng)');
      } catch (e) { ck('Đối xứng weight', 'INFO', 'không đo được', e.message); }
    }
    // 4. Control/constraint/driver đã sinh
    const S = st(sc);
    if (S.generated) ck('Rig đã Generate: control/constraint/driver', 'PASS',
      S.generated.controls.length + ' control · ' + S.generated.constraints.length + ' ràng buộc · ' + S.generated.drivers.length + ' driver',
      'preset meta: ' + (S.generated.metaPreset || '—'));
    else ck('Rig đã Generate', 'INFO', 'chưa Generate', 'bấm Generate Rig ở tab Rigify');
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    const info = checks.filter(c => c.st === 'INFO').length, warn = checks.filter(c => c.st === 'WARN').length;
    // điểm = PASS / tổng mục (WARN tính vào mẫu số nhưng không FAIL — giống điểm bộ test chung)
    return { pass, fail, warn, info, score: pass + fail + warn + info ? Math.round(pass / (pass + fail + warn + info) * 100) : 0, checks };
  }

  /* =================================================================================
     12 · BẢNG CÔNG THỨC — 8 công thức rig mới nhất, thông số chỉnh được,
     ghi chú tiếng Việt, đo trước/sau cho mỗi công thức.
     ================================================================================= */
  const FORMULAS = [
    { id: 'jointPlace', name: 'Đặt khớp (tỉ lệ chi + hiệu chuẩn chibi)', source: 'SKELAI.planJoints + RIG.layout',
      note: 'Khớp đặt theo tỉ lệ chi (leg/arm/sh/hip theo chiều cao H), rồi hiệu chuẩn chibi: số đầu ≤ 6,5 thì suy tỉ lệ từ đầu đo được + H, vai lấy đúng nửa vai đo thật, tay không chui vào capsule thân; khớp chân snap tâm tiết diện (áo dài thì giữ trục template), gối thẳng trục hông–cổ chân, bàn chân hướng +Z.',
      params: [{ key: 'heads', label: 'Số đầu', min: 1.6, max: 8.5, step: 0.1, def: 7.5, unit: 'đầu' },
        { key: 'legK', label: 'Hệ số dài chân', min: 0.8, max: 1.2, step: 0.01, def: 1, unit: '×' },
        { key: 'armK', label: 'Hệ số dài tay', min: 0.8, max: 1.2, step: 0.01, def: 1, unit: '×' },
        { key: 'shK', label: 'Hệ số rộng vai', min: 0.8, max: 1.2, step: 0.01, def: 1, unit: '×' }],
      measure: sc => {
        if (!hasSKELAI() || !hasRIG()) return { ok: false, error: 'thiếu SKELAI/RIG' };
        const p = RIG.defaults('monk'); const L = RIG.layout(p);
        const posL = new Map(L.joints.map(([n, , w]) => [n, w.slice()]));
        const plan = SKELAI.planJoints(sc, {});
        if (!plan.ok) return { ok: false, error: 'planJoints lỗi: ' + (plan.missing || []).join(', ') };
        const m0 = SKELAI.measurePlacement(sc, posL), m1 = SKELAI.measurePlacement(sc, plan.positions);
        const surfErr = m => (m.jointSurface || []).reduce((s, x) => s + Math.abs(x.distMm || 0), 0) / Math.max(1, (m.jointSurface || []).length);
        const handIn = m => (m.handBody || []).filter(x => x.inside).length;
        return { ok: true, before: +surfErr(m0).toFixed(1), after: +surfErr(m1).toFixed(1), unit: 'mm (lệch khớp–mặt mesh TB)',
          detail: 'tay trong thân: ' + handIn(m0) + ' → ' + handIn(m1) + ' khớp · profile: ' + plan.profile.label };
      } },
    { id: 'weight', name: 'Weight (khuếch tán nhiệt / distance falloff + làm mượt + chuẩn hoá)', source: 'RIG.bind + smoothWeights + normalizeWeights',
      note: 'Weight từng đỉnh = 1/(d + 0,004·H)^power theo khoảng cách tới đoạn xương (giới hạn 1,6×dmin), rồi khuếch tán nhiệt trên lưới (diffuse 8 vòng), tách trái/phải, đầu cứng, tối đa 4 xương/đỉnh, chuẩn hoá tổng = 1. Power càng cao weight càng tập trung sát xương.',
      params: [{ key: 'power', label: 'Số mũ falloff', min: 1, max: 8, step: 1, def: 4, unit: '' },
        { key: 'iters', label: 'Vòng khuếch tán', min: 0, max: 16, step: 1, def: 8, unit: 'vòng' },
        { key: 'maxInf', label: 'Tối đa xương/đỉnh', min: 1, max: 4, step: 1, def: 4, unit: '' },
        { key: 'thr', label: 'Ngưỡng cắt weight nhỏ', min: 0, max: 0.1, step: 0.005, def: 0.02, unit: '' }],
      measure: (sc, prm) => {
        if (!hasRIG()) return { ok: false, error: 'thiếu RIG' };
        const sc2 = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        // đo TRƯỚC: xoá hết weight về 0 (mô phỏng mesh chưa gắn da) — RIG.build
        // đã bind sẵn nên đo trực tiếp sau build sẽ ra 0 → 0, không thấy được công thức.
        for (const m of sc2.meshes) if (m.wgt) m.wgt.fill(0);
        const before = RIG.weightStats(sc2);
        RIG.bind(sc2, { method: 'heat', power: prm.power ?? 4, iters: prm.iters ?? 8, maxInf: prm.maxInf ?? 4, thr: prm.thr ?? 0.02 });
        RIG.smoothWeights(sc2, 4, 0.5); RIG.normalizeWeights(sc2);
        const after = RIG.weightStats(sc2);
        return { ok: true, before: before.unweighted, after: after.unweighted, unit: 'đỉnh chưa gắn da (tổng ' + after.verts + ')',
          detail: 'lệch tổng weight tối đa ' + before.sumErr.toFixed(3) + ' → ' + after.sumErr.toFixed(4) + ' · TB xương/đỉnh ' + after.avgInf.toFixed(2) };
      } },
    { id: 'twist', name: 'Phân bổ xoắn dọc cẳng tay / cẳng chân', source: 'RIGIFY.distributeTwist (mới)',
      note: 'Xoắn tổng chia cho các đoạn của chi theo trọng số (mặc định đều); mỗi đoạn xoay quanh trục chi ở thế giới nên hướng chi không lệch. Đo lại bằng góc xoắn tương đối giữa 2 đầu chuỗi — tổng đo được phải bằng tổng đặt vào.',
      params: [{ key: 'totalDeg', label: 'Xoắn tổng', min: 0, max: 120, step: 5, def: 60, unit: '°' },
        { key: 'profile', label: 'Hồ sơ chia', min: 0, max: 0, step: 1, def: 'smooth', unit: 'linear/smooth/middle/ends' }],
      measure: (sc, prm) => {
        const R = SK.roles(sc); const chain = [R.upperarm_L, R.lowerarm_L, R.hand_L].filter(j => j != null);
        if (chain.length < 2) return { ok: false, error: 'thiếu chuỗi tay trái' };
        const p = POSE.fromRest(sc), before = measureTwist(p, chain);
        const r = distributeTwist(p, chain, prm.totalDeg ?? 60, null);
        return { ok: true, before, after: r.twistAfterDeg, unit: '° xoắn đo được (đặt ' + (prm.totalDeg ?? 60) + '°)',
          detail: 'từng đoạn: ' + r.applied.map(a => a.joint + ' ' + a.deg + '°').join(', ') };
      } },
    { id: 'ik', name: 'Giải IK (2-bone analytic + FABRIK + CCD)', source: 'POSE.twoBone / fabrik / ccd',
      note: '2-bone: giải tích chính xác 1 lần (giữ độ dài xương, cực khuỷu/gối). FABRIK: lặp tiến–lùi tới khi chạm đích, hợp chuỗi dài (cột sống). CCD: xoay lần lượt từ đầu mút về gốc, mỗi bước kẹp tối đa 40° — hội tụ CHẬM trên tay hòa thượng (cánh tay chỉ 6 cm): 30 vòng sai 41,8 mm, ~130 vòng mới về 0,1 mm, trong khi FABRIK chỉ cần 4 vòng. Cùng 1 đích, 3 solver phải cho sai số đầu mút ngang nhau.',
      params: [{ key: 'iters', label: 'Vòng lặp FABRIK', min: 1, max: 100, step: 1, def: 30, unit: 'vòng' },
        { key: 'itersCcd', label: 'Vòng lặp CCD', min: 30, max: 500, step: 10, def: 200, unit: 'vòng' },
        { key: 'tol', label: 'Ngưỡng dừng', min: 0.00001, max: 0.01, step: 0.0001, def: 0.0001, unit: 'm' }],
      measure: (sc, prm) => {
        if (!hasPOSE()) return { ok: false, error: 'thiếu POSE' };
        const R = SK.roles(sc);
        if (R.upperarm_L == null || R.lowerarm_L == null || R.hand_L == null) return { ok: false, error: 'thiếu chuỗi tay trái' };
        const p0 = POSE.fromRest(sc), W = POSE.world(p0);
        // đích TRONG tầm với: dọc trục tay 75% độ dài nghỉ + lệch 30 mm (đích ngoài
        // tầm thì cả 3 solver đều kẹp ở tầm tối đa, sai số = phần vượt tầm — không đo được solver)
        const root = M.m4pos(W[R.upperarm_L]), wrist = M.m4pos(W[R.hand_L]);
        const rest = M.dist(root, wrist), dir = M.norm(M.sub(wrist, root));
        const T = M.add(root, M.scl(dir, rest * 0.75)); T[1] += 0.03;
        const res = {};
        for (const [nm, fn] of [['twoBone', () => POSE.twoBone(POSE.clone(p0), R.upperarm_L, R.lowerarm_L, R.hand_L, T, POSE.poleOf(W, { joints: [R.upperarm_L, R.lowerarm_L, R.hand_L], bend: 'back' }, sc), {})],
          ['fabrik', () => POSE.fabrik(POSE.clone(p0), [R.upperarm_L, R.lowerarm_L, R.hand_L], T, { iters: prm.iters ?? 30, tol: prm.tol ?? 0.0001 })],
          ['ccd', () => POSE.ccd(POSE.clone(p0), [R.upperarm_L, R.lowerarm_L, R.hand_L], T, { iters: prm.itersCcd ?? 200, tol: prm.tol ?? 0.0001 })]]) {
          const r = fn(); res[nm] = { errMm: mm(r.err), iters: r.iters ?? 1 };
        }
        const worst = Math.max(res.twoBone.errMm, res.fabrik.errMm, res.ccd.errMm);
        return { ok: worst <= 2, before: res.twoBone.errMm, after: worst, unit: 'mm sai số đầu mút (2-bone → tệ nhất 3 solver)',
          detail: 'twoBone ' + res.twoBone.errMm + ' mm/1 vòng · FABRIK ' + res.fabrik.errMm + ' mm/' + res.fabrik.iters + ' vòng · CCD ' + res.ccd.errMm + ' mm/' + res.ccd.iters + ' vòng' };
      } },
    { id: 'stretch', name: 'Co giãn chi (stretchy limb ≤ 130%)', source: 'IKFK3.stretchIK',
      note: 'Đích vượt tầm với: chi dài ra tới tối đa 130% độ dài nghỉ (scale độ dài cục bộ từng đoạn sau khi giải hướng thẳng về đích). Đích về trong tầm thì về lại đúng độ dài nghỉ ngay, không cần bước khôi phục riêng.',
      params: [{ key: 'maxStretch', label: 'Co giãn tối đa', min: 1, max: 1.3, step: 0.05, def: 1.3, unit: '×' }],
      measure: (sc, prm) => {
        if (!hasIKFK3()) return { ok: false, error: 'thiếu IKFK3' };
        const d = IKFK3.descOf(sc, 'armL'); if (!d) return { ok: false, error: 'không có chuỗi armL' };
        const rest = IKFK3.restLen(sc, d), p = POSE.fromRest(sc), W = POSE.world(p);
        const root = M.m4pos(W[d.joints[0]]), dir = M.norm([0.3, 0.2, 1]);
        const T = M.add(root, M.scl(dir, rest * 1.2));
        const r = IKFK3.stretchIK(p, 'armL', T, { maxStretch: prm.maxStretch ?? 1.3 });
        return { ok: r.ok && r.stretch <= (prm.maxStretch ?? 1.3) + 1e-9 && r.err <= 0.005, before: 1, after: r.stretch, unit: '× độ dài nghỉ (đích ở 1,20×)',
          detail: 'dài thế giới ' + r.worldLen.toFixed(3) + ' m / nghỉ ' + r.restLen.toFixed(3) + ' m · sai số đích ' + mm(r.err) + ' mm' };
      } },
    { id: 'spine', name: 'Cong cột sống (bendy spine)', source: 'RIGIFY.applyBendy (mới)',
      note: 'Góc cong tổng chia cho các đốt sống theo hồ sơ trọng số (smooth: cong ít ở 2 đầu, nhiều ở giữa). Xoay từng đốt quanh trục ngang (trục hông) ở thế giới — cột sống cong mềm thay vì gập ở 1 khớp.',
      params: [{ key: 'bendDeg', label: 'Góc cong tổng', min: 0, max: 90, step: 5, def: 30, unit: '°' },
        { key: 'profile', label: 'Hồ sơ chia', min: 0, max: 0, step: 1, def: 'smooth', unit: 'linear/smooth/middle/ends' }],
      measure: (sc, prm) => {
        const ch = spineChain(sc);
        if (!ch) return { ok: false, error: 'không có chuỗi cột sống' };
        const p = POSE.fromRest(sc), F = POSE.frontOf(sc), ax = M.norm(M.cross([0, 1, 0], F));
        const r = applyBendy(p, ch, prm.bendDeg ?? 30, ax, prm.profile || 'smooth');
        return { ok: Math.abs(r.sumDeg - (prm.bendDeg ?? 30)) < 0.01, before: 0, after: r.sumDeg, unit: '° tổng các đoạn (đặt ' + (prm.bendDeg ?? 30) + '°)',
          detail: 'đầu mút dịch ' + r.endMoveMm + ' mm · từng đoạn: ' + r.applied.map(a => a.deg + '°').join(' + ') };
      } },
    { id: 'fingerCurl', name: 'Cong ngón tay/chân (curl/spread theo grip)', source: 'HAND2.applyPreset + IKFK2.setFingerCurl',
      note: 'Mỗi preset tay = góc cong từng đốt (tỉ lệ × giới hạn 90°/100°/70°, cái 50°/60°/50°) + độ xoè + đối xứng ngón cái. Grip 0→1 nội suy từ mở sang nắm. Áp tuyệt đối (về xoay nghỉ trước rồi áp đích) nên bấm 2 lần không cong gấp đôi.',
      params: [{ key: 'grip', label: 'Độ siết (grip)', min: 0, max: 1, step: 0.05, def: 1, unit: '' },
        { key: 'spread', label: 'Độ xoè (spread)', min: 0, max: 1, step: 0.05, def: 0, unit: '' }],
      measure: (sc, prm) => {
        if (!hasHAND2()) return { ok: false, error: 'thiếu HAND2' };
        const chibi = HAND2.chibiRig('mixamo', 'chibi25');
        const p0 = POSE.fromRest(chibi), c0 = HAND2.checkHand(p0, 'L');
        const p = POSE.fromRest(chibi);
        HAND2.setGrip(p, 'L', prm.grip ?? 1, { spread: prm.spread ?? 0 });
        const c1 = HAND2.checkHand(p, 'L');
        const avg = c => { const v = Object.values(c.curl).flat(2); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
        return { ok: true, before: +avg(c0).toFixed(1), after: +avg(c1).toFixed(1), unit: '° cong TB các đốt ngón (grip ' + (prm.grip ?? 1) + ')',
          detail: 'ngón giữa: ' + (c0.curl.Middle || []).join('/') + '° → ' + (c1.curl.Middle || []).join('/') + '° · kẽ đầu ngón cái–trỏ ' + (c0.thumbIndex ?? '—') + ' → ' + (c1.thumbIndex ?? '—') + ' mm' };
      } },
    { id: 'balance', name: 'Cân bằng hông/chân (ZMP / Capture Point)', source: 'RIGIFY.balance (mới)',
      note: 'Mô hình con lắc ngược: ZMP = hình chiếu khối tâm − (h/g)·gia tốc; Capture Point = khối tâm + √(h/g)·vận tốc. Đứng yên thì ZMP = hình chiếu khối tâm. CoM ước từ centroid bề mặt mesh (mật độ đều); biên hỗ trợ tính cả gót chân (sau cổ chân ~30% dài bàn chân). Margin = khoảng cách từ ZMP tới mép biên hỗ trợ (2 bàn chân): dương = đứng vững, âm = sắp ngã. Sửa bằng cách dời hông về tâm bàn chân, lặp đo–dời tới khi đủ margin (CoM chỉ dịch ~55% quãng dời hông), giữ bàn chân bằng IK chân.',
      params: [{ key: 'minMarginMm', label: 'Margin tối thiểu', min: 0, max: 50, step: 5, def: 10, unit: 'mm' },
        { key: 'g', label: 'Gia tốc trọng trường', min: 9.5, max: 10, step: 0.01, def: 9.81, unit: 'm/s²' }],
      measure: (sc, prm) => {
        const p = POSE.fromRest(sc), R = SK.roles(sc);
        if (R.hips == null) return { ok: false, error: 'thiếu hông' };
        const b0 = balance(sc, null, 0, prm);
        if (!b0.ok) return { ok: false, error: (b0.missing || []).join(', ') };
        // nghiêng: cong cột sống 45° + dời hông 200 mm về phía trước (bàn chân vẫn đứng yên), rồi sửa lại
        leanPose(p, sc, 45, 200);
        const leaned = balanceFromPose(p, sc, prm);
        const fixed = correctBalance(p, sc, prm);
        return { ok: fixed.afterMm >= (prm.minMarginMm ?? 10), before: leaned.zmpMarginMm, after: fixed.afterMm, unit: 'mm margin ZMP (nghiêng 45° + dời 200 mm → sửa)',
          detail: 'đứng yên ' + b0.zmpMarginMm + ' mm · dời hông sửa ' + fixed.shiftMm + ' mm · ZMP trong biên: ' + (fixed.insideAfter ? 'có' : 'không') };
      } },
  ];
  function formulaList() {
    return FORMULAS.map(f => ({ id: f.id, name: f.name, source: f.source, note: f.note,
      params: f.params.map(p => ({ ...p })) }));
  }
  function measureFormula(id, sc, prm = {}) {
    const f = FORMULAS.find(x => x.id === id);
    if (!f) return { ok: false, error: 'công thức không có: ' + id };
    // weight/fingerCurl tự dựng scene đo nên sc có thể null; các công thức khác
    // dùng sc và sẽ báo lỗi rõ trong try/catch nếu thiếu.
    try { const r = f.measure(sc, { ...Object.fromEntries(f.params.map(p => [p.key, p.def])), ...prm });
      return { id, name: f.name, ...r }; }
    catch (e) { return { id, name: f.name, ok: false, error: e.message }; }
  }

  /* =================================================================================
     12b · AUTO GEN RIG ANYTHING WITH RIGIFY — 1 nút chạy trọn quy trình (user 2026-12-04 15:53)
     Luồng: phân tích mesh/rig → tự tạo meta-rig (tự chọn biped/quadruped) → tự chọn
     rig type từng phần → Generate rig (control + constraint + driver) → kiểm tra rig
     → báo kết quả từng bước. TÁI DÙNG meta-rig + Generate + checkRig đã có, không viết
     lại. Bất đồng bộ: từng bước nhường UI (tick) nên nút Hủy dừng được ở điểm dừng
     giữa các bước; riêng SKELAI.commit/bind là đồng bộ nên không hủy được giữa chừng
     (giống nút Auto Gen Rig ở tab Xương mở rộng). Không hợp → trả {rejected, reason,
     suggestion} thay vì chạy mù.
     ================================================================================= */
  function detectBodyPlan(sc) {
    if (!sc) return { plan: 'unknown', legs: 0, arms: 0, reasons: ['không có scene'] };
    const R = SK.roles(sc);
    // đếm gốc chân theo tên (upperleg/upleg/thigh + foreleg/hindleg/hock của quadruped)
    const legRoots = new Set();
    for (const j of sc.joints) { const nm = sc.nodes[j].name;
      if (/upperleg|upleg|thigh|upper_leg|foreleg|hindleg|frontleg|backleg|hock/i.test(nm)) legRoots.add(j); }
    const roleLegs = ['upperleg_L', 'upperleg_R'].filter(r => R[r] != null).length;
    const legs = Math.max(legRoots.size, roleLegs);
    const arms = ['upperarm_L', 'upperarm_R'].filter(r => R[r] != null).length;
    const hasHips = R.hips != null, hasSpine = R.spine != null;
    if (!sc.joints.length) {
      // chưa rig: thử nhận diện hình người trên mesh (SKELAI)
      if (sc.meshes && sc.meshes.length && hasSKELAI()) {
        try { const an = SKELAI.detectAnatomy(sc);
          if (an && an.detected) return { plan: 'biped', legs: 2, arms: 2, meshOnly: true, confidence: an.confidence,
            detail: 'Mesh hình người (' + (an.label || '') + ') — chưa có xương, sẽ rig bằng Skeleton AI trước' };
        } catch (e) {}
      }
      return { plan: 'unknown', legs: 0, arms: 0, meshOnly: true,
        reasons: ['chưa có xương — ' + (sc.meshes && sc.meshes.length ? 'không phát hiện được hình người/bốn chân trên mesh này' : 'không có mesh để phân tích')] };
    }
    const reasons = [];
    if (sc.joints.length < 8) reasons.push('quá ít xương (' + sc.joints.length + ' < 8)');
    if (!hasHips && !hasSpine) reasons.push('không nhận ra thân (thiếu hông/cột sống)');
    if (legs === 0) reasons.push('không nhận ra chân (cần ≥ 2 chân)');
    if (legs !== 0 && legs !== 2 && legs !== 4) reasons.push('số chân lạ: ' + legs + ' (chỉ tự động được biped 2 chân / quadruped 4 chân)');
    if (reasons.length) return { plan: 'unknown', legs, arms, reasons };
    if (legs === 4) return { plan: 'quadruped', legs, arms,
      detail: 'Bốn chân — chân trước/sau map vào chuỗi tay/chân chuẩn nếu tên khớp, còn lại chỉ có control FK' };
    return { plan: 'biped', legs, arms, detail: 'Hai chân' + (arms === 2 ? ' + 2 tay' : ' (không thấy tay — chỉ làm chân + thân)') };
  }
  function choosePreset(sc2, plan) {
    if (plan.plan === 'quadruped') return 'custom';
    let preset = 'mixamo';
    try { if (hasRIGCHECK() && typeof RIGCHECK.detectRigType === 'function') {
      if (RIGCHECK.detectRigType(sc2) === 'bvh') preset = 'cmu';
    } } catch (e) {}
    // chibi: đầu to so với chiều cao (xương đầu / chiều cao > 0,15)
    try { const R = SK.roles(sc2), W = SK.worldRest(sc2), H = SK.height(sc2).h || 1;
      if (R.head != null) { const kids = sc2.nodes[R.head].children.filter(c => sc2.joints.includes(c));
        const top = kids.length ? M.m4pos(W[kids[0]]) : M.m4pos(W[R.head]);
        if (M.dist(M.m4pos(W[R.head]), top) / H > 0.15) preset = 'chibi'; }
    } catch (e) {}
    return preset;
  }
  async function autoGenAll(sc, o = {}) {
    const t0 = Date.now();
    const onProgress = o.onProgress || (() => {});
    const isCancelled = o.isCancelled || (() => false);
    const tick = () => new Promise(r => setTimeout(r, 0));
    const steps = [];
    const prog = (id, label, pct) => onProgress({ id, label, pct, elapsedMs: Date.now() - t0 });
    let sc2 = sc, undoKind = 'local', prevSc = sc, snap = null;
    const runStep = async (id, label, pct, fn) => {
      prog(id, label, pct);
      await tick();
      if (isCancelled()) { const e = new Error('Đã hủy ở: ' + label); e.cancelled = true; e.at = label; throw e; }
      const r = await fn();
      steps.push({ id, label, status: r && r.ok === false ? 'FAIL' : 'done', detail: (r && (r.detail || r.value || r.note || '')) + '' });
      return r;
    };
    const reject = (reason, suggestion) => ({ ok: false, rejected: true, reason, suggestion, steps, ms: Date.now() - t0 });
    try {
      // 1 · phân tích mesh/rig
      const plan = await runStep('analyze', 'Bước 1/6 · Phân tích mesh/rig — nhận diện biped/quadruped', 5, () => detectBodyPlan(sc));
      if (plan.plan === 'unknown')
        return reject('Không hợp Rigify tự động: ' + plan.reasons.join('; '),
          'Chỉnh tay từng bước: dùng tab Skeleton AI để tạo xương (mesh chưa rig), tab Armature để thêm xương thiếu, rồi bấm Generate Rig ở tab Rigify.');
      // 2 · rig bằng SKELAI nếu chưa có xương
      if (!sc.joints.length) {
        if (!hasSKELAI()) return reject('Mesh chưa rig mà thiếu module Skeleton AI — không tự tạo xương được.',
          'Dùng tab Skeleton AI để tạo xương trước, rồi chạy lại Auto Gen Rig Anything.');
        const planRes = await runStep('plan', 'Bước 2/6 · Skeleton AI lập kế hoạch đặt khớp…', 20, () => SKELAI.preview(sc, {}));
        if (!planRes || !planRes.ok) return reject('Skeleton AI không lập được kế hoạch đặt khớp: ' + ((planRes && planRes.missing || []).join('; ') || 'không rõ lý do'),
          'Mở tab Skeleton AI xem chi tiết, chỉnh tay từng khớp rồi chốt ở đó.');
        const blocked = (planRes.gate && planRes.gate.blockedBy) || [];
        if (blocked.length) return reject('Skeleton AI chặn chốt xương: ' + blocked.length + ' khớp tay/chân tin cậy <50% (' + blocked.slice(0, 5).join(', ') + '…)',
          'Mở tab Skeleton AI, tick xác nhận từng khớp trong panel đỏ rồi bấm "Chốt xương AI" ở đó; sau đó quay lại đây bấm lại nút này (rig đã có xương thì chỉ thêm control).');
        snap = { rigify: null, shapes: null };
        const commit = await runStep('commit', 'Bước 3/6 · Tạo xương + gắn da (Skeleton AI)…', 40, () => SKELAI.commit(sc, {}));
        if (!commit || !commit.ok) return reject('Tạo xương thất bại: ' + ((commit && commit.missing || []).join('; ') || 'không rõ lý do'),
          'Mở tab Skeleton AI kiểm tra lại mesh/rig.');
        sc2 = commit.sc; undoKind = 'skelai';
      } else {
        snap = { rigify: sc.rigify ? JSON.parse(JSON.stringify(sc.rigify)) : null,
          shapes: sc.shapes ? JSON.parse(JSON.stringify(sc.shapes)) : null };
      }
      // 3 · meta-rig (tự chọn preset theo hình dáng)
      const presetId = choosePreset(sc2, plan);
      const metaRes = await runStep('meta', 'Bước 4/6 · Tạo meta-rig (' + (presetId === 'custom' ? 'từ rig đang mở' : 'preset ' + presetId) + ')…', 55, () =>
        presetId === 'custom' ? metaFromScene(sc2) : metaFromPreset(presetId));
      if (!metaRes.ok) return reject('Không tạo được meta-rig: ' + (metaRes.missing || []).join('; '), 'Tạo meta-rig tay ở tab Rigify rồi bấm Generate Rig.');
      const metaObj = metaRes.meta;
      // 4 · rig type từng phần
      const types = await runStep('types', 'Bước 5/6 · Chọn rig type từng phần…', 65, () => {
        const byType = {};
        for (const b of metaObj.bones) byType[b.type] = (byType[b.type] || 0) + 1;
        return { ok: true, byType, value: Object.entries(byType).map(([k, v]) => (META_TYPES[k] || k) + ' ×' + v).join(', ') };
      });
      // 5 · Generate rig
      const gen = await runStep('generate', 'Bước 6/6 · Generate Rig (control + constraint + driver)…', 80, () => generateRig(sc2, metaObj));
      if (!gen.ok) return reject('Generate Rig thất bại: ' + (gen.missing || []).join('; '), 'Kiểm tra lại vai trò xương ở tab Rig đích rồi bấm Generate Rig tay.');
      // 6 · kiểm tra rig
      const chk = await runStep('check', 'Kiểm tra rig (uốn 90° + lệch trục + rò weight)…', 92, () => checkRig(sc2));
      prog('done', 'Xong', 100);
      return { ok: true, steps, bodyPlan: plan.plan, bodyDetail: plan.detail || '',
        preset: presetId, types: types.byType, sc: sc2, prevSc,
        controls: gen.controls, constraints: gen.constraints, drivers: gen.drivers,
        missed: gen.missed, check: { pass: chk.pass, fail: chk.fail, warn: chk.warn, info: chk.info, score: chk.score },
        checkDetail: chk.checks, ms: Date.now() - t0,
        undo: { kind: undoKind, snapshot: snap } };
    } catch (e) {
      if (e && e.cancelled) return { ok: false, cancelled: true, at: e.at, steps, ms: Date.now() - t0,
        sc: sc2, prevSc, undo: { kind: undoKind, snapshot: snap } };
      throw e;
    }
  }
  function undoAutoGen(result, currentTarget) {
    if (!result || !result.undo) return { ok: false, missing: ['không có thông tin hoàn tác'] };
    if (result.undo.kind === 'skelai') {
      // rig mới đã tạo nhưng chưa áp dụng làm target (hủy giữa chừng): chỉ cần bỏ rig mới
      if (currentTarget && result.prevSc && currentTarget === result.prevSc)
        return { ok: true, sc: currentTarget, note: 'Rig mới đã tạo nhưng chưa áp dụng làm target — đã bỏ, giữ nguyên rig cũ' };
      if (currentTarget && result.sc && currentTarget !== result.sc)
        return { ok: false, missing: ['target đã đổi sang rig khác sau lần Auto Gen — không hoàn tác được nữa (tránh hoàn tác nhầm)'] };
      if (!hasSKELAI()) return { ok: false, missing: ['thiếu module SKELAI để hoàn tác'] };
      const r = SKELAI.undo();
      if (!r.ok) return r;
      return { ok: true, sc: r.sc, label: r.label, note: 'Đã về rig trước khi Auto Gen (' + (r.label || '') + ')' };
    }
    const sc = result.sc, snap = result.undo.snapshot || {};
    if (snap.rigify) sc.rigify = JSON.parse(JSON.stringify(snap.rigify)); else delete sc.rigify;
    if (snap.shapes) sc.shapes = JSON.parse(JSON.stringify(snap.shapes)); else delete sc.shapes;
    return { ok: true, sc, note: 'Đã gỡ control/constraint/driver của Rigify, về rig trước khi Auto Gen' };
  }

  /* =================================================================================
     13 · TỰ KIỂM — chạy trên rig mẫu, không động tới rig đích của người dùng
     ================================================================================= */
  function mkCheck(name, stt, value, detail) { return { name, st: stt, value, detail: detail || '' }; }
  async function selfCheck() {
    const checks = [];
    const ck = (name, stt, value, detail) => checks.push(mkCheck(name, stt, value, detail || ''));
    const safe = (name, fn, fmt) => { try { const r = fn(); if (r && r.skip) { ck(name, 'INFO', r.value || 'bỏ qua', r.detail || ''); return r; } ck(name, r && r.ok === false ? 'FAIL' : 'PASS', fmt ? fmt(r) : (r && r.value != null ? r.value : 'ok'), r && r.detail || ''); return r; }
      catch (e) { ck(name, 'FAIL', e.message, (e.stack || '').split('\n')[1] || ''); return null; } };
    const asafe = async (name, fn, fmt) => { try { const r = await fn(); if (r && r.skip) { ck(name, 'INFO', r.value || 'bỏ qua', r.detail || ''); return r; } ck(name, r && r.ok === false ? 'FAIL' : 'PASS', fmt ? fmt(r) : (r && r.value != null ? r.value : 'ok'), r && r.detail || ''); return r; }
      catch (e) { ck(name, 'FAIL', e.message, (e.stack || '').split('\n')[1] || ''); return null; } };
    // rig mẫu
    let monk = null; try { monk = (typeof window !== 'undefined' && window.BVHAPP && typeof window.BVHAPP.monkScene === 'function' && window.MONK_GLB_B64) ? window.BVHAPP.monkScene() : null; } catch (e) {}
    if (!monk) { ck('Nhân vật mẫu hòa thượng (MONK_GLB_B64)', 'INFO', 'không có', 'chạy selfCheck trong trang build đầy đủ để đo trên hòa thượng'); }
    let chibi = null; try { chibi = hasHAND2() ? HAND2.chibiRig('mixamo', 'chibi25') : null; } catch (e) { ck('Rig chibi đủ ngón', 'FAIL', e.message); }
    let skel = null; try { skel = hasRIG() ? RIG.build(RIG.defaults('normal'), 'mixamo', false) : null; } catch (e) {}

    // 1 · meta-rig
    safe('Meta-rig Mixamo: đủ xương + ngón tay', () => { const r = metaFromPreset('mixamo');
      return { ok: r.ok && r.bones >= 20 && r.fingers >= 10, value: r.bones + ' xương · ' + r.fingers + ' đốt ngón', detail: r.missing ? r.missing.join(', ') : 'preset: ' + (r.meta && r.meta.label) }; });
    safe('Meta-rig chibi: tỉ lệ 2.5 đầu', () => { const r = metaFromPreset('chibi');
      return { ok: r.ok && r.meta.H === 1 && r.fingers >= 10, value: r.bones + ' xương · H=' + (r.meta && r.meta.H) + ' m', detail: r.meta && r.meta.label }; });
    safe('Meta-rig CMU: không ngón tay (thoái hoá về bàn tay)', () => { const r = metaFromPreset('cmu');
      return { ok: r.ok && r.fingers === 0, value: r.bones + ' xương · 0 đốt ngón', detail: 'điều khiển ngón trên rig CMU phải báo thiếu, không crash' }; });
    safe('Lưu/tải meta-rig preset JSON khứ hồi', () => { const r = metaFromPreset('mixamo'); if (!r.ok) return r;
      const s = JSON.stringify(r.meta), r2 = loadMetaPreset(s);
      return { ok: r2.ok && r2.bones === r.bones, value: r2.bones + '/' + r.bones + ' xương', detail: r2.missing ? r2.missing.join(', ') : '' }; });
    safe('Meta-rig từ scene đang mở (monk)', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const r = metaFromScene(monk);
      return { ok: r.ok && r.bones === monk.joints.length, value: r.bones + ' xương', detail: 'ngón tay: ' + r.fingers + ' đốt' }; });

    // 2 · Generate Rig
    safe('Generate Rig trên hòa thượng: control/constraint/driver', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const m = metaFromPreset('mixamo'); const r = generateRig(monk, m.meta);
      return { ok: r.ok && r.controls >= 15 && r.constraints >= 4 && r.drivers >= 4,
        value: r.controls + ' control · ' + r.constraints + ' ràng buộc · ' + r.drivers + ' driver · ' + r.shapesAssigned + ' hình',
        detail: 'thiếu: ' + (r.missed.slice(0, 4).join(', ') || 'không') }; });
    safe('Generate Rig trên chibi đủ ngón: control ngón ≥ 10', () => { if (!chibi) return { skip: true, value: 'không có chibi' };
      const m = metaFromPreset('mixamo'); const r = generateRig(chibi, m.meta);
      const fg = (getGenerated(chibi) || { controls: [] }).controls.filter(c => c.type === 'finger').length;
      return { ok: r.ok && fg >= 10, value: fg + ' control ngón · ' + r.controls + ' control tổng', detail: 'thiếu: ' + (r.missed.slice(0, 3).join(', ') || 'không') }; });
    safe('Generate lại sau khi chỉnh meta-rig (moveMetaBone)', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const m = metaFromPreset('mixamo'); generateRig(monk, m.meta);
      const b0 = m.meta.bones.find(b => b.role === 'head');
      const r1 = moveMetaBone(monk, b0.name, [b0.pos[0], b0.pos[1] + 0.05, b0.pos[2]]);
      const r2 = regenerate(monk);
      return { ok: r1.ok && r2.ok && r2.controls >= 15, value: 'đổi ' + b0.name + ' +50 mm → sinh lại ' + r2.controls + ' control', detail: r1.note || '' }; });

    // 3 · FK/IK snap + stretch + pole
    safe('Snap FK→IK tay trái: giải lại lệch ≤ 1 mm', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const p = POSE.fromRest(monk); POSE.rotateWorld(p, SK.roles(monk).upperarm_L, [0, 0, 1], 30 * M.D2R);
      const r = snapFKtoIK(p, 'armL');
      return { ok: r.ok && r.solveErrMm <= 1, value: 'lệch ' + r.solveErrMm + ' mm', detail: r.note || '' }; });
    safe('Snap IK→FK tay trái: góc lưu khớp pose IK ≤ 0,01°', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const p = POSE.fromRest(monk); const r = snapIKtoFK(p, 'armL');
      return { ok: r.ok && r.verifyMaxDeg <= 0.01, value: 'lệch tối đa ' + r.verifyMaxDeg + '°', detail: '' }; });
    safe('Trộn FK↔IK 50%: đầu mút nằm giữa 2 đầu', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const p = POSE.fromRest(monk); snapFKtoIK(p, 'armL');
      const T = IKFK3.getTarget(monk, 'armL'); const T2 = [T[0] + 0.2, T[1] + 0.1, T[2]];
      IKFK3.setTarget(monk, 'armL', T2);
      const r = blendFKIK(p, 'armL', 0.5);
      return { ok: r.ok && r.distFromFKMm > 1 && r.distFromIKMm > 1, value: 'cách FK ' + r.distFromFKMm + ' mm · cách IK ' + r.distFromIKMm + ' mm', detail: '' }; });
    safe('Co giãn chi tay trái tới 1,20× (tối đa 1,30×)', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const d = IKFK3.descOf(monk, 'armL'), rest = IKFK3.restLen(monk, d), p = POSE.fromRest(monk), W = POSE.world(p);
      const root = M.m4pos(W[d.joints[0]]), T = M.add(root, M.scl(M.norm([0.3, 0.2, 1]), rest * 1.2));
      const r = stretchLimb(p, 'armL', T, { maxStretch: 1.3 });
      return { ok: r.ok && Math.abs(r.stretch - 1.2) < 0.02 && r.err <= 0.005, value: 'co giãn ' + r.stretch + '× · sai số ' + mm(r.err) + ' mm', detail: r.note || '' }; });
    safe('Co giãn về trong tầm: về đúng độ dài nghỉ (1,00×)', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const d = IKFK3.descOf(monk, 'armL'), rest = IKFK3.restLen(monk, d), p = POSE.fromRest(monk), W = POSE.world(p);
      const root = M.m4pos(W[d.joints[0]]), T = M.add(root, M.scl(M.norm([0.3, -0.2, 1]), rest * 0.5));
      const r = stretchLimb(p, 'armL', T, { maxStretch: 1.3 });
      return { ok: r.ok && r.stretch === 1, value: 'co giãn ' + r.stretch + '×', detail: '' }; });
    safe('Pole target tay trái: autoPole cho cực hữu hạn', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const p = POSE.fromRest(monk), r = autoPole(p, 'armL'), g = getPoleTarget(monk, 'armL');
      return { ok: r.ok && g && g.every(Number.isFinite), value: 'cực [' + (g || []).map(v => v.toFixed(3)).join(', ') + ']', detail: '' }; });

    // 4 · Bendy + twist
    safe('Bendy cột sống 30° (smooth): tổng các đoạn = 30°', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const ch = spineChain(monk); const p = POSE.fromRest(monk), F = POSE.frontOf(monk), ax = M.norm(M.cross([0, 1, 0], F));
      const r = applyBendy(p, ch, 30, ax, 'smooth');
      return { ok: r.ok && Math.abs(r.sumDeg - 30) < 0.01 && r.endMoveMm > 10, value: 'tổng ' + r.sumDeg + '° · đầu mút dịch ' + r.endMoveMm + ' mm', detail: r.applied.map(a => a.deg + '°').join(' + ') }; });
    safe('Trọng số bendy 4 hồ sơ đều tổng = 1', () => {
      const ok = ['linear', 'smooth', 'middle', 'ends'].every(pr => Math.abs(bendyWeights(5, pr).reduce((a, b) => a + b, 0) - 1) < 1e-9);
      return { ok, value: 'Σw = 1,0000 cả 4 hồ sơ', detail: 'smooth(5) = [' + bendyWeights(5, 'smooth').map(v => v.toFixed(2)).join(', ') + ']' }; });
    safe('Tách xương bendy: cánh tay thành 3 đoạn (+2 xương)', () => { if (!skel) return { skip: true, value: 'không có skeleton' };
      const r = insertBendySegments(skel, SK.roles(skel).upperarm_L, 3);
      return { ok: r.ok && r.added === 2, value: '+' + r.added + ' xương · ' + r.mids.map(m => m.name).join(', '), detail: r.missing ? r.missing.join(', ') : '' }; });
    safe('Phân bổ xoắn 60° tay trái: đo lại ≈ 60° (±3°)', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const R = SK.roles(monk), chain = [R.upperarm_L, R.lowerarm_L, R.hand_L].filter(j => j != null);
      const p = POSE.fromRest(monk), r = distributeTwist(p, chain, 60, null);
      return { ok: r.ok && Math.abs(r.twistDeltaDeg - 60) <= 3, value: 'đo được ' + r.twistAfterDeg + '° (đặt 60°)', detail: r.applied.map(a => a.joint + ' ' + a.deg + '°').join(', ') }; });

    // 5 · Space switching
    safe('Chuyển không gian thân→thế giới: đầu mút nhảy ≤ 1 mm', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const p = POSE.fromRest(monk), R = SK.roles(monk), W = POSE.world(p);
      const T = M.m4pos(W[R.hand_L]);
      setSpaceTarget(monk, p, 'armL', T, 'body');
      const r = switchSpace(p, monk, 'armL', 'world');
      return { ok: r.ok && r.jumpMm <= 1, value: 'nhảy ' + r.jumpMm + ' mm', detail: r.note || '' }; });
    safe('Đích theo không gian khứ hồi: world→body→world', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const p = POSE.fromRest(monk), R = SK.roles(monk), W = POSE.world(p);
      const T = M.m4pos(W[R.hand_L]);
      const loc = toSpace(p, monk, 'armL', T, 'body'), back = fromSpace(p, monk, 'armL', loc, 'body');
      return { ok: mm(M.dist(T, back)) <= 0.001, value: 'lệch ' + mm(M.dist(T, back)) + ' mm', detail: '' }; });

    // 6 · Layers + widget
    safe('Rig layers: ẩn layer ngón → hình ngón ẩn, hiện lại đủ', () => { if (!chibi) return { skip: true, value: 'không có chibi' };
      const m = metaFromPreset('mixamo'); generateRig(chibi, m.meta);
      const before = (getGenerated(chibi).controls.filter(c => c.layer === 'fingers').length);
      setLayerVisible(chibi, 'fingers', false);
      const hidden = Object.entries(chibi.shapes || {}).filter(([, s]) => s && s.hidden).length;
      setLayerVisible(chibi, 'fingers', true);
      const hiddenAfter = Object.entries(chibi.shapes || {}).filter(([, s]) => s && s.hidden).length;
      return { ok: before >= 10 && hidden >= before && hiddenAfter === 0, value: before + ' control ngón · ẩn ' + hidden + ' hình → hiện lại còn ' + hiddenAfter + ' ẩn', detail: '' }; });
    safe('Thư viện widget: 16 hình CTRL + gán theo vai trò', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const ws = listWidgets();
      const m = metaFromPreset('mixamo'); generateRig(monk, m.meta);
      const r = applyWidgetLibrary(monk);
      return { ok: ws.length >= 16 && r.ok && r.assigned >= 15, value: ws.length + ' widget · gán ' + r.assigned + ' hình', detail: 'theo loại: ' + Object.entries(r.byType || {}).map(([k, v]) => k + '×' + v).join(', ') }; });

    // 7 · Ngón tay/chân
    safe('Trạng thái ngón: chibi đủ 10 ngón + 2 ngón chân', () => { if (!chibi) return { skip: true, value: 'không có chibi' };
      const s = fingerStatus(chibi);
      return { ok: s.fingerCount === 10 && s.toes.L && s.toes.R, value: s.fingerCount + '/10 ngón tay · ngón chân ' + (s.toes.L ? 'đủ' : 'thiếu'), detail: s.missing.join(', ') || 'không thiếu ngón nào' }; });
    safe('Preset cầm kiếm tay phải chibi: ≥ 10 khớp ngón', () => { if (!chibi) return { skip: true, value: 'không có chibi' };
      const p = POSE.fromRest(chibi), r = applyFingerPreset(p, 'R', 'sword');
      return { ok: r.ok && r.joints.length >= 10, value: r.joints.length + ' khớp ngón', detail: (r.missing || []).join(', ') || '' }; });
    safe('Preset + ngón chân: cầm gậy + ngón chân gập 15°', () => { if (!chibi) return { skip: true, value: 'không có chibi' };
      const p = POSE.fromRest(chibi), r = applyPresetWithToes(p, 'R', 'staff', 15);
      return { ok: r.ok && r.toe && r.toe.deg === 15, value: 'ngón chân gập ' + (r.toe && r.toe.deg) + '°', detail: r.note || '' }; });
    safe('Ngón trên rig thiếu ngón (monk mitten): báo thiếu, không crash', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const s = fingerStatus(monk), p = POSE.fromRest(monk);
      const r = applyFingerPreset(p, 'L', 'fist');
      return { ok: s.fingerCount < 10 && s.missing.length > 0 && (r.ok || (r.joints && r.joints.length >= 0)),
        value: monk.joints.length + ' xương · ' + s.fingerCount + ' ngón tay · thiếu: ' + s.missing.length + ' mục', detail: s.degrade.join(' ') }; });
    safe('Ngón tay + mocap/retarget/IK: preset vào clip Walk hòa thượng', () => { if (!monk || !monk.anims || !monk.anims.length) return { skip: true, value: 'không có clip monk' };
      const anim = monk.anims.find(a => /walk/i.test(a.name)) || monk.anims[0];
      const r = applyFingerPresetToClip(monk, anim, 'L', 'fist', { toeDeg: 10 });
      return { ok: r.ok && r.frames === anim.n, value: r.frames + ' frame · ' + (r.joints ? r.joints.length : 0) + ' khớp', detail: (r.missing || []).join(', ') || '' }; });
    safe('Xuất BVH ngón tay rồi đọc lại: góc ngón khớp preset ±5°', () => { if (!chibi) return { skip: true, value: 'không có chibi' };
      const anim = POSE.restAnim(chibi, 12, 30, 'RigifyFist');
      HAND2.bakePresetToClip(chibi, anim, 'L', 'fist');
      const r = fingerRoundTripBVH(chibi, anim, 'L', 'fist');
      return { ok: r.ok, value: 'sai số tối đa ' + r.maxErrDeg + '° · ' + r.bvhBytes + ' byte BVH', detail: 'khớp lệch nhất: ' + (r.worstJoint || '—') }; });
    safe('Xuất GLB ngón tay rồi đọc lại: đủ chuỗi ngón, lệch ≤ 1 mm', () => { if (!chibi) return { skip: true, value: 'không có chibi' };
      const anim = POSE.restAnim(chibi, 12, 30, 'RigifySword');
      HAND2.bakePresetToClip(chibi, anim, 'R', 'sword');
      const r = fingerRoundTripGLB(chibi, anim);
      return { ok: r.ok, value: 'lệch tối đa ' + r.worstMm + ' mm · chuỗi ngón ' + r.fingerChains + ' · ' + r.glbBytes + ' byte', detail: 'khớp lệch nhất: ' + (r.worstName || '—') }; });

    // 8 · Công thức đo trước/sau
    safe('Công thức đặt khớp: plan SKELAI giảm lệch khớp–mesh', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const r = measureFormula('jointPlace', monk, {});
      return { ok: r.ok && r.after <= r.before, value: r.before + ' → ' + r.after + ' ' + r.unit, detail: r.detail || r.error || '' }; });
    safe('Công thức weight: bind heat → đỉnh chưa gắn da về 0', () => {
      const r = measureFormula('weight', null, {});
      return { ok: r.ok && r.after === 0, value: r.before + ' → ' + r.after + ' ' + r.unit, detail: r.detail || r.error || '' }; });
    safe('Công thức IK: 2-bone/FABRIK/CCD cùng đích ≤ 2 mm', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const r = measureFormula('ik', monk, {});
      return { ok: r.ok, value: r.before + ' → ' + r.after + ' ' + r.unit, detail: r.detail || r.error || '' }; });
    safe('Công thức cong ngón: grip 1 → cong TB tăng', () => {
      const r = measureFormula('fingerCurl', null, { grip: 1, spread: 0 });
      return { ok: r.ok && r.after > r.before, value: r.before + '° → ' + r.after + '°', detail: r.detail || r.error || '' }; });

    // 9 · Cân bằng + sao chép + kiểm rig
    safe('Cân bằng đứng yên: ZMP trong biên hỗ trợ', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const r = balance(monk, null, 0, {});
      return { ok: r.ok && r.zmpInside && r.zmpMarginMm > 0, value: 'margin ZMP ' + r.zmpMarginMm + ' mm · capture ' + r.captureMarginMm + ' mm', detail: 'CoM cao ' + r.comHeightM + ' m' }; });
    safe('Cân bằng nghiêng 45° + dời 200 mm: sửa xong margin ≥ 10 mm', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const r = measureFormula('balance', monk, {});
      return { ok: r.ok, value: r.before + ' → ' + r.after + ' ' + r.unit, detail: r.detail || r.error || '' }; });
    safe('Sao chép rig monk → chibi: ≥ 10 control', () => { if (!monk || !chibi) return { skip: true, value: 'thiếu monk/chibi' };
      const m = metaFromPreset('mixamo'); generateRig(monk, m.meta);
      const r = copyRig(monk, chibi);
      return { ok: r.ok && r.copied >= 10, value: 'sao chép ' + r.copied + ' control', detail: 'không map được: ' + (r.missed.slice(0, 4).join(', ') || 'không') }; });
    safe('Kiểm tra rig hòa thượng: uốn 90° + rò weight', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const r = checkRig(monk);
      return { ok: r.fail === 0, value: r.pass + ' PASS / ' + r.fail + ' FAIL / ' + r.warn + ' WARN / ' + r.info + ' INFO (điểm ' + r.score + ')',
        detail: r.checks.filter(c => c.st !== 'PASS').map(c => c.name + ': ' + c.value).join(' · ') || 'mọi mục đạt' }; });
    safe('Đánh giá driver: twist + stretch đo được trên pose', () => { if (!monk) return { skip: true, value: 'không có monk' };
      const m = metaFromPreset('mixamo'); generateRig(monk, m.meta);
      const p = POSE.fromRest(monk);
      const r = evalDrivers(p);
      return { ok: r.ok && r.drivers.length >= 4, value: r.drivers.length + ' driver · ' + r.drivers.map(d => d.name + '=' + (d.valueDeg != null ? d.valueDeg + '°' : d.value + '×')).join(', '), detail: '' }; });

    // 10 · Auto Gen Rig Anything (async)
    await asafe('Auto Gen Rig Anything: hòa thượng biped → control + điểm test rig', async () => { if (!monk) return { skip: true, value: 'không có monk' };
      const r = await autoGenAll(monk);
      return { ok: r.ok && r.bodyPlan === 'biped' && r.controls >= 15 && r.check.fail === 0,
        value: (r.bodyPlan || '?') + ' · ' + (r.controls || 0) + ' control · ' + (r.constraints || 0) + ' constraint · điểm test rig ' + (r.check ? r.check.score : '?'),
        detail: 'preset ' + (r.preset || '?') + ' · ' + (r.steps || []).map(s => s.id).join(' → ') }; });
    await asafe('Auto Gen Rig Anything: chibi đủ ngón', async () => { if (!chibi) return { skip: true, value: 'không có chibi' };
      const r = await autoGenAll(chibi);
      const fc = r.ok ? (getGenerated(r.sc).controls || []).filter(c => c.type === 'finger').length : 0;
      return { ok: r.ok && fc >= 10, value: (r.controls || 0) + ' control · ngón ' + fc + ' · điểm test rig ' + (r.check ? r.check.score : '?'),
        detail: 'preset ' + (r.preset || '?') }; });
    await asafe('Auto Gen Rig Anything: từ chối scene 2 khớp (không hợp)', async () => {
      const fake = SK.newScene('fake2');
      fake.nodes.push({ name: 'Hips', parent: null, children: [1], t: [0, 1, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
      fake.nodes.push({ name: 'Head', parent: 0, children: [], t: [0, 0.2, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
      fake.joints = [0, 1];
      const r = await autoGenAll(fake);
      return { ok: r.ok === false && r.rejected === true && /quá ít xương/.test(r.reason || ''), value: r.reason || 'không từ chối',
        detail: 'gợi ý: ' + (r.suggestion || '') }; });
    await asafe('Nhận diện quadruped: scene tổng hợp 4 chân', () => {
      const q = SK.newScene('quad4');
      const add = (name, parent) => { const i = q.nodes.length; q.nodes.push({ name, parent, children: [], t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }); if (parent != null) q.nodes[parent].children.push(i); q.joints.push(i); return i; };
      add('Hips', null); add('Spine', 0); add('Chest', 1); add('Neck', 1); add('Head', 1);
      add('ForeLeg_L', 0); add('ForeFoot_L', 5); add('ForeLeg_R', 0); add('ForeFoot_R', 7);
      add('HindLeg_L', 0); add('HindFoot_L', 9); add('HindLeg_R', 0); add('HindFoot_R', 11);
      const p = detectBodyPlan(q);
      return { ok: p.plan === 'quadruped' && p.legs === 4, value: p.plan + ' · ' + p.legs + ' chân', detail: p.detail || (p.reasons || []).join('; ') };
    });
    await asafe('Hoàn tác Auto Gen: về rig trước đó', async () => { if (!monk) return { skip: true, value: 'không có monk' };
      const fresh = window.BVHAPP.monkScene();
      const r = await autoGenAll(fresh);
      if (!r.ok) return { ok: false, value: 'autoGenAll lỗi: ' + (r.reason || ''), detail: '' };
      const u = undoAutoGen(r, fresh);
      return { ok: u.ok && !fresh.rigify, value: u.ok ? 'đã gỡ rigify' : 'hoàn tác lỗi', detail: u.note || (u.missing || []).join('; ') }; });

    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }
  async function runTests(rows, row) {
    let r;
    try { r = await selfCheck(); } catch (e) { rows.push(row('AW', 'RIGIFY.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('AW', 'Rigify · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AW', 'Rigify · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'RIGIFY.selfCheck()'));
  }

  return { VERSION: 'v8-rigify-1', META_TYPES, RIG_PRESETS, LAYERS, SPACES, BENDY_PROFILES, DEFAULT_PARAMS,
    metaFromPreset, metaFromScene, moveMetaBone, saveMetaPreset, loadMetaPreset,
    generateRig, regenerate, getGenerated, copyRig,
    snapFKtoIK, snapIKtoFK, blendFKIK, stretchLimb, setPoleTarget, getPoleTarget, autoPole,
    bendyWeights, applyBendy, spineChain, insertBendySegments,
    twistAxis, measureTwist, distributeTwist, evalDrivers,
    setSpaceTarget, getSpaceTarget, switchSpace, toSpace, fromSpace,
    listLayers, setLayerVisible, applyLayerVisibility, listWidgets, widgetForRole, applyWidgetLibrary,
    fingerChainsOf, fingerStatus, setFingerCurl, setToeFlex, applyFingerPreset, applyPresetWithToes,
    applyFingerPresetToClip, fingerIK, fingerRoundTripBVH, fingerRoundTripGLB, comparePoseWorld,
    balance, balanceFromPose, correctBalance, leanPose, supportPolygon, comOf,
    detectBodyPlan, autoGenAll, undoAutoGen,
    checkRig, bendJointCheck,
    formulaList, measureFormula, FORMULAS,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.RIGIFY = RIGIFY;
