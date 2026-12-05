"use strict";
/* ===================================================================================
   101_viewport.js — VIEWPORT PRO (§3 CASCADEUR AI PRO STUDIO, Đội 6)
   Viewport chuyên nghiệp xây TRÊN viewport đã có, không viết lại renderer:
   - DÙNG LẠI 08_render.js (VIEW): camera quỹ đạo/pan/zoom, setView, project,
     rayAt/onPlane, overlay lines/points/handles, snapshot/drawWith, setTool,
     frameAll/focus, opts (mesh/skeleton/grid/xray/wire/axes/jointDots).
   - DÙNG LẠI 30_viewport2.js (VIEWPORT2, nếu có): preset góc, ortho toggle,
     bàn xoay, bookmark camera, X-ray, kiểu mesh, heatmap, trail, onion, đo,
     COM, chụp hàng loạt, đa viewport dạng ảnh thu nhỏ.
   - DÙNG LẠI 32_rigview.js (RIGVIEW, nếu có): snapPoint (snap to surface).
   - DÙNG LẠI 10_pose.js (POSE): sample/setWorldPos/rotateWorld/writeFrame/
     snapshot/restAnim — mọi sửa tư thế của gizmo đi qua đây + hoàn tác U.undo.
   - MỚI Ở ĐÂY: Transform Gizmo thật (Move/Rotate/Scale, Local/Global, kéo
     trực tiếp trên viewport qua VIEW.setTool), Snap to Grid / Snap to Surface,
     Focus xương đang chọn (phím F), phím tắt camera + gizmo, World Axis,
     Ground Plane (khung), Bone Names, Joint Visualization, Motion Trajectory
     (tô màu theo vận tốc), Ghost Frames, Safe Frame, Screenshot PNG thật,
     layout đa viewport (xem setLayout — ô phụ là ảnh đồng bộ, KHÔNG phải GL
     trực tiếp; GL 4 ô thật cần sửa 08_render.js, ghi rõ "chưa có").
   - BỔ SUNG MASTER PLAN (Phase 01 FOUNDATION + Part 02 3D Engine, xem khối
     "BỔ SUNG MASTER PLAN" trong file): Event System, Camera mở rộng (FOV/
     reset/info), Scene Manager, Import Analyzer (Part 03), Hierarchy +
     Inspector (Part 15), get/applyViewportState cho Đội 10 (Project Save/
     Load), rendererInfo() báo đúng engine thật. Acceptance 18.4 cho mọi hàm.
   - Three.js r128: KHÔNG dùng ở đây — renderer của repo là WebGL2 tự viết
     (08_render.js), không phải three. Không có API mới nào cần fallback.
   - Idle = đứng thở (clip nghỉ tạo bằng POSE.restAnim đặt tên rõ như vậy).
   - Không có nút giả: hàm nào chưa làm được thật trả {ok:false, reason} và
     UI ghi rõ "chưa có" thay vì bấm cho có.
   =================================================================================== */
const VIEWPORTPRO = (() => {
  const A = window.BVHAPP; if (!A) return null;
  const S = A.S, M = A.M, SK = A.SK, VIEW = A.VIEW, POSE = A.POSE;
  const VP2 = () => A.VIEWPORT2 || null;
  const RIGV = () => A.RIGVIEW || null;
  const CAPG = (typeof CAP !== 'undefined') ? CAP : null;
  const U = () => A.U || null;
  const TS = () => S.target, TI = () => S.targetItem;
  const selJoint = () => { const u = U(); if (u && u.sel != null) return u.sel; return VIEW.opts.selJoint != null ? VIEW.opts.selJoint : null; };
  const curFrame = () => S.anim ? M.clamp(Math.round(S.frame), 0, S.anim.n - 1) : 0;
  const groundY = () => (VIEW.overlay.ground != null ? VIEW.overlay.ground : (TS() ? SK.height(TS()).lo : 0));
  const off = p => { const it = TI(); return it && it.offset ? M.add(p, it.offset) : p.slice(); };
  const hasDoc = () => typeof document !== 'undefined' && document;

  /* ================= TOÁN THUẦN (test được bằng Node, không chạm DOM/GL) ================= */
  const VIEWS = { front: [0, 0.05], back: [Math.PI, 0.05], left: [Math.PI / 2, 0.05], right: [-Math.PI / 2, 0.05], top: [0, 1.5], bottom: [0, -1.5], persp: [0.6, 0.25], iso: [0.8, 0.5], iso2: [-0.8, 0.5] };
  const camEye = cam => [cam.tgt[0] + cam.dist * Math.cos(cam.pitch) * Math.sin(cam.yaw), cam.tgt[1] + cam.dist * Math.sin(cam.pitch), cam.tgt[2] + cam.dist * Math.cos(cam.pitch) * Math.cos(cam.yaw)];
  const viewDirOf = cam => M.norm(M.sub(cam.tgt, camEye(cam)));
  /* ma trận VP — cùng công thức với VIEW.camMat() trong 08_render.js */
  function camViewMatrix(cam, w, h) { const asp = (w || 1) / (h || 1); let P;
    if (cam.ortho) { const s = cam.dist * Math.tan(cam.fov * M.D2R / 2); P = new Float64Array(16); P[0] = 1 / (s * asp); P[5] = 1 / s; P[10] = -2 / 200; P[14] = -1; P[15] = 1; }
    else P = M.m4persp(cam.fov * M.D2R, asp, 0.02, 200);
    return M.m4mul(P, M.m4look(camEye(cam), cam.tgt, Math.abs(Math.cos(cam.pitch)) < 1e-3 ? [0, 0, -1] : [0, 1, 0])); }
  function projector(cam, w, h) { const VP = camViewMatrix(cam, w, h); return p => { const x = VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12], y = VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13], ww = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15];
      return { x: (x / ww * 0.5 + 0.5) * w, y: (1 - (y / ww * 0.5 + 0.5)) * h, vis: ww > 0 }; }; }
  /* tia từ pixel — cùng công thức VIEW.rayAt() (08_render.js) */
  function rayAt(cam, w, h, sx, sy) { const inv = M.m4inv(camViewMatrix(cam, w, h)); const nx = sx / w * 2 - 1, ny = 1 - sy / h * 2;
    const un = z => { const x = inv[0] * nx + inv[4] * ny + inv[8] * z + inv[12], y = inv[1] * nx + inv[5] * ny + inv[9] * z + inv[13], zz = inv[2] * nx + inv[6] * ny + inv[10] * z + inv[14], ww = inv[3] * nx + inv[7] * ny + inv[11] * z + inv[15]; return [x / ww, y / ww, zz / ww]; };
    const a = un(-1), b = un(1); return { o: a, d: M.norm(M.sub(b, a)) }; }
  /* giao tia (sx,sy) với mặt phẳng qua p0, pháp tuyến n — dùng cho kéo gizmo */
  function onPlane(cam, w, h, sx, sy, p0, normal) { const r = rayAt(cam, w, h, sx, sy); const n = normal || viewDirOf(cam); const den = M.dot(r.d, n);
    if (Math.abs(den) < 1e-9) return p0.slice(); const t = M.dot(M.sub(p0, r.o), n) / den; return M.add(r.o, M.scl(r.d, t)); }
  function orbitBy(cam, dx, dy) { cam.yaw -= dx * 0.008; cam.pitch = M.clamp(cam.pitch + dy * 0.006, -1.5, 1.5); return { yaw: cam.yaw, pitch: cam.pitch }; }
  function panBy(cam, dx, dy) { const s = cam.dist * 0.0016; const right = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)]; const up = M.norm(M.cross(right, viewDirOf(cam)));
    cam.tgt = M.add(cam.tgt, M.add(M.scl(right, -dx * s), M.scl(up, dy * s))); return cam.tgt.slice(); }
  function zoomBy(cam, factor) { cam.dist = M.clamp(cam.dist * factor, 0.1, 80); return cam.dist; }
  function setViewAngles(cam, v) { const V = VIEWS[v]; if (!V) return { ok: false, reason: 'góc lạ: ' + v }; cam.yaw = V[0]; cam.pitch = V[1]; return { ok: true, view: v, yaw: V[0], pitch: V[1] }; }
  const snapVal = (v, step) => step > 0 ? Math.round(v / step) * step : v;
  const snapVec = (v, step) => v.map(x => snapVal(x, step));
  /* frame bóng ma: past = trước frame hiện tại, future = sau, both = 2 bên */
  function ghostFrames(f, n, step, side) { const out = []; n = Math.max(0, Math.round(n)); step = Math.max(1, Math.round(step));
    if (side === 'past' || side === 'both') for (let i = n; i >= 1; i--) out.push(f - i * step);
    if (side === 'future' || side === 'both') for (let i = 1; i <= n; i++) out.push(f + i * step);
    return out; }
  /* khung an toàn: khung hình theo tỉ lệ + action-safe 90% + title-safe 80% */
  function safeRects(w, h, preset) { const ratio = ({ '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '9:16': 9 / 16, '21:9': 21 / 9 })[preset] || 16 / 9;
    let fw = Math.min(w, h * ratio), fh = fw / ratio; if (fh > h) { fh = h; fw = fh * ratio; }
    const fx = (w - fw) / 2, fy = (h - fh) / 2;
    const inset = (r, k) => ({ x: r.x + r.w * (1 - k) / 2, y: r.y + r.h * (1 - k) / 2, w: r.w * k, h: r.h * k });
    const frame = { x: fx, y: fy, w: fw, h: fh };
    return { preset, ratio, frame, action: inset(frame, 0.9), title: inset(frame, 0.8) }; }
  /* trục gizmo: global = trục thế giới; local = xoay theo world-rot của khớp */
  function gizmoAxes(space, worldRot3) { const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    if (space === 'local' && worldRot3) return AX.map(a => M.m3v(worldRot3, a)); return AX; }
  /* hướng màn hình của 1 trục (đơn vị 2D) — null khi trục gần như chĩa vào camera */
  function screenAxisDir(proj, origin, axis, len) { const a = proj(origin), b = proj(M.add(origin, M.scl(axis, len || 0.2)));
    if (!a.vis || !b.vis) return null; const d = [b.x - a.x, b.y - a.y], l = Math.hypot(d[0], d[1]);
    return l < 4 ? null : [d[0] / l, d[1] / l]; }
  /* kéo Move: độ dời dọc trục từ điểm trên mặt phẳng kéo (đã có VIEW.onPlane) */
  function moveAlongAxis(axis, startPos, planePoint, snapStep) { let d = M.dot(M.sub(planePoint, startPos), axis);
    if (snapStep > 0) d = snapVal(d, snapStep); return M.add(startPos, M.scl(axis, d)); }
  /* kéo Rotate: góc quay (rad) từ 2 vị trí con trỏ (pixel) quanh tâm chiếu lên màn hình.
     flip=true khi trục chĩa ra xa camera → chiều quay trên màn hình đảo ngược. */
  function rotateDelta(centerPx, pPrev, pNow, flip) { const ang = p => Math.atan2(p[1] - centerPx.y, p[0] - centerPx.x);
    let d = ang(pNow) - ang(pPrev); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    return flip ? -d : d; }
  /* kéo Scale: hệ số từ độ dời pixel dọc hướng màn hình của trục (tích vô hướng 2D — M.dot chỉ dùng cho vec3) */
  function scaleFactor(screenDelta, axisScreenDir, snapStep) { let f = 1 + (screenDelta[0] * axisScreenDir[0] + screenDelta[1] * axisScreenDir[1]) * 0.005;
    f = M.clamp(f, 0.2, 3); if (snapStep > 0) f = Math.max(0.2, snapVal(f, snapStep)); return f; }
  /* điểm quỹ đạo của 1 khớp qua các frame (dùng SK.worldAt — frame nguyên, không nội suy) */
  function trajPoints(sc, anim, j, f, len) { if (!sc || !anim || j == null) return null;
    const pts = []; const f0 = Math.max(0, f - len), f1 = Math.min(anim.n - 1, f + len);
    for (let k = f0; k <= f1; k++) pts.push({ k, p: M.m4pos(SK.worldAt(sc, anim, k)[j]) });
    return { pts, j, f0, f1 }; }
  const speedColor = t => { t = M.clamp(t, 0, 1); return t < 0.5 ? [0.35 + 0.6 * t * 2, 0.75, 1 - t * 2, 0.9] : [1, 1 - (t - 0.5) * 2 * 0.7, 0.2, 0.9]; };

  /* ================= TRẠNG THÁI ================= */
  const st = {
    layout: 1,
    gizmo: { enabled: true, mode: 'move', space: 'global', size: 1 },
    snap: { grid: true, step: 0.1, surface: false, maxDist: 0.05 },
    display: { grid: true, ground: true, axis: false, skeleton: true, boneNames: false, joints: true, shading: 'texture', xray: false, xrayAlpha: 0.35 },
    ghost: { on: false, n: 2, step: 5, alpha: 0.3, side: 'past' },
    onion: { on: false, n: 2, step: 5, alpha: 0.35 },
    traj: { on: false, joint: null, len: 24, labels: false },
    safe: { on: false, preset: '16:9' },
    shortcuts: false,
    _labels: {}, _safeEl: null, _shortHandler: null,
  };
  try { if (VIEW.opts) VIEW.opts.xrayAlpha = st.display.xrayAlpha; } catch (e) {}

  /* ================= CAMERA ================= */
  function setProjection(mode) { if (mode === 'persp') VIEW.cam.ortho = false; else if (mode === 'ortho') VIEW.cam.ortho = true; else return { ok: false, reason: 'mode: persp/ortho' };
    emit('camera:changed', camState()); return { ok: true, mode, ortho: VIEW.cam.ortho }; }
  function setViewPreset(v) { const r = VP2() ? VP2().setViewPreset(v) : setViewAngles(VIEW.cam, v);
    if (r.ok) emit('camera:changed', camState()); return r; }
  function orbit(dx, dy) { return orbitBy(VIEW.cam, dx, dy); }
  function pan(dx, dy) { return panBy(VIEW.cam, dx, dy); }
  function zoom(factor) { return zoomBy(VIEW.cam, factor); }
  function focusSelected() { const sc = TS(), it = TI(), j = selJoint();
    if (!sc || !it || !it.W || j == null) return { ok: false, reason: 'chưa chọn xương (chạm 1 khớp ở chế độ Xem, hoặc chọn trong danh sách xương)' };
    const p = off(M.m4pos(it.W[j])); const H = SK.height(sc).h || 1;
    VIEW.focus(p, 0.25 * H); return { ok: true, joint: j, name: sc.nodes[j].name, pos: p }; }
  function focusAll() { VIEW.frameAll(); return { ok: true }; }
  function setLayout(n) { n = [1, 2, 4].includes(n) ? n : 1; st.layout = n;
    if (VP2()) { const r = VP2().setLayout(n); emit('layout:changed', { layout: n, realGL: false });
      return { ok: true, layout: n, realGL: false, note: 'ô phụ là ảnh đồng bộ frame/clip (VIEWPORT2) — đa viewport GL thật CHƯA CÓ (VIEW chỉ có 1 canvas/1 camera; cần sửa 08_render.js: gl.viewport/scissor theo từng ô)' }; }
    return { ok: false, layout: n, realGL: false, reason: 'chưa có VIEWPORT2 — đa viewport CHƯA CÓ (cần sửa 08_render.js để vẽ nhiều ô GL)' }; }
  const camState = () => { const c = VIEW.cam; return { yaw: c.yaw, pitch: c.pitch, dist: c.dist, tgt: c.tgt.slice(), fov: c.fov, ortho: !!c.ortho }; };

  /* ================= HIỂN THỊ ================= */
  function setGrid(on) { st.display.grid = !!on; VIEW.opts.grid = st.display.grid; emit('display:changed', { key: 'grid', value: st.display.grid }); return { ok: true, grid: st.display.grid }; }
  function setGroundPlane(on) { st.display.ground = !!on; emit('display:changed', { key: 'ground', value: st.display.ground }); return { ok: true, ground: st.display.ground, note: 'mặt phẳng đặc (solid plane) CHƯA CÓ — hiện vẽ khung chữ nhật 5×5 m + lưới sàn; mặt phẳng đặc cần sửa shader 08_render.js' }; }
  function setWorldAxis(on) { st.display.axis = !!on; emit('display:changed', { key: 'axis', value: st.display.axis }); return { ok: true, axis: st.display.axis }; }
  function setSkeleton(on) { st.display.skeleton = !!on; VIEW.opts.skeleton = st.display.skeleton; emit('display:changed', { key: 'skeleton', value: st.display.skeleton }); return { ok: true, skeleton: st.display.skeleton }; }
  function setBoneNames(on) { st.display.boneNames = !!on; if (!on) hideLabels('vppn'); emit('display:changed', { key: 'boneNames', value: st.display.boneNames }); return { ok: true, boneNames: st.display.boneNames }; }
  function setJointViz(on) { st.display.joints = !!on; VIEW.opts.jointDots = st.display.joints; emit('display:changed', { key: 'joints', value: st.display.joints }); return { ok: true, joints: st.display.joints, note: 'cỡ chấm cố định 6px trong 08_render.js (chưa có chỉnh cỡ)' }; }
  function setShading(mode) { const modes = ['texture', 'solid', 'wire', 'flat'];
    if (!modes.includes(mode)) return { ok: false, reason: 'mode: ' + modes.join('/') };
    st.display.shading = mode;
    if (VP2()) { const r = VP2().setMeshMode(mode); emit('display:changed', { key: 'shading', value: mode }); return { ok: r.ok, mode, via: 'VIEWPORT2.setMeshMode', reason: r.reason }; }
    VIEW.opts.mesh = mode !== 'wire'; VIEW.opts.wire = mode === 'wire'; VIEW.opts.flat = mode === 'flat';
    emit('display:changed', { key: 'shading', value: mode });
    return { ok: true, mode, via: 'VIEW.opts trực tiếp', note: mode === 'texture' ? 'Material Preview = chế độ Texture (màu + texture nếu có)' : '' }; }
  function setXray(on, alpha) { st.display.xray = !!on;
    if (alpha != null) { st.display.xrayAlpha = M.clamp(+alpha, 0.05, 0.9); try { VIEW.opts.xrayAlpha = st.display.xrayAlpha; } catch (e) {} }
    if (VP2()) VP2().setXray(st.display.xray); else VIEW.opts.xray = st.display.xray;
    emit('display:changed', { key: 'xray', value: st.display.xray, alpha: st.display.xrayAlpha });
    return { ok: true, xray: st.display.xray, alpha: st.display.xrayAlpha, note: 'alpha áp qua VIEW.opts.xrayAlpha (08_render.js đã sửa 1 dòng để đọc giá trị này, mặc định 0.35)' }; }
  function setSnapGrid(on, step) { st.snap.grid = !!on; if (step != null && step > 0) st.snap.step = +step; return { ok: true, ...st.snap }; }
  function setSnapSurface(on, maxDistMm) { st.snap.surface = !!on; if (maxDistMm != null) st.snap.maxDist = Math.max(1, +maxDistMm) / 1000;
    if (st.snap.surface && !RIGV()) return { ok: true, ...st.snap, warn: 'RIGVIEW chưa nạp — snap to surface sẽ báo lỗi khi kéo (cần 32_rigview.js)' };
    return { ok: true, ...st.snap, via: RIGV() ? 'RIGVIEW.snapPoint' : 'chưa có RIGVIEW' }; }
  function snapSurfacePoint(sc, p, maxDist) { const rv = RIGV(); if (!rv || typeof rv.snapPoint !== 'function') return { ok: false, reason: 'chưa có RIGVIEW.snapPoint (cần 32_rigview.js)' };
    const q = rv.snapPoint(sc, p, maxDist != null ? maxDist : st.snap.maxDist); if (!q) return { ok: false, reason: 'không có điểm mesh trong ' + ((maxDist != null ? maxDist : st.snap.maxDist) * 1000).toFixed(0) + ' mm' };
    return { ok: true, point: q, distMm: M.dist(p, q) * 1000 }; }

  /* ================= GHOST / ONION / TRAJECTORY ================= */
  function setGhost(on, n, step, alpha, side) { st.ghost.on = !!on;
    if (n != null) st.ghost.n = M.clamp(Math.round(n), 0, 6); if (step != null) st.ghost.step = M.clamp(Math.round(step), 1, 60);
    if (alpha != null) st.ghost.alpha = M.clamp(+alpha, 0.05, 0.9); if (side) st.ghost.side = side;
    emit('display:changed', { key: 'ghost', value: st.ghost.on });
    return { ok: true, ...st.ghost, note: 'bóng ma = khung xương ở frame quá khứ (đường vẽ overlay), KHÔNG phải mesh mờ — mesh mờ cần thêm lượt vẽ trong 08_render.js' }; }
  function setOnion(on, n, step, alpha) { st.onion.on = !!on;
    if (n != null) st.onion.n = M.clamp(Math.round(n), 1, 6); if (step != null) st.onion.step = M.clamp(Math.round(step), 1, 60);
    if (alpha != null) st.onion.alpha = M.clamp(+alpha, 0.05, 0.9);
    if (VP2()) VP2().setOnion(st.onion.on, st.onion.n, st.onion.alpha, st.onion.step);
    emit('display:changed', { key: 'onion', value: st.onion.on });
    return { ok: true, ...st.onion, via: VP2() ? 'VIEWPORT2.setOnion + hook riêng' : 'hook riêng' }; }
  function setTrajectory(on, joint, len, labels) { st.traj.on = !!on;
    if (joint !== undefined) st.traj.joint = joint; if (len != null) st.traj.len = M.clamp(Math.round(len), 4, 120); if (labels != null) st.traj.labels = !!labels;
    emit('display:changed', { key: 'trajectory', value: st.traj.on });
    return { ok: true, ...st.traj }; }
  function trajectoryNow() { const sc = TS(); if (!sc || !S.anim) return { ok: false, reason: 'chưa có clip' };
    const j = st.traj.joint != null ? st.traj.joint : selJoint();
    if (j == null) return { ok: false, reason: 'chưa chọn khớp (hoặc đặt khớp quỹ đạo)' };
    const t = trajPoints(sc, S.anim, j, curFrame(), st.traj.len); if (!t) return { ok: false, reason: 'không tính được quỹ đạo' };
    let maxV = 0; const speeds = [];
    for (let i = 1; i < t.pts.length; i++) { const v = M.dist(t.pts[i].p, t.pts[i - 1].p); speeds.push(v); if (v > maxV) maxV = v; }
    return { ok: true, joint: j, name: sc.nodes[j].name, frames: t.pts.length, from: t.f0, to: t.f1, maxStepMm: maxV * 1000, pts: t.pts }; }

  /* ================= SAFE FRAME ================= */
  function safeEl() { const d = hasDoc(); if (!d) return null; if (st._safeEl) return st._safeEl;
    const vp = d.querySelector('.vp'); if (!vp) return null;
    const el = d.createElement('div'); el.id = 'vpproSafe'; el.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:6;display:none';
    el.innerHTML = '<div class="vppro-frame" style="position:absolute;border:1px solid rgba(255,255,255,.55)"></div>' +
      '<div class="vppro-action" style="position:absolute;border:1px dashed rgba(255,210,122,.9)"></div>' +
      '<div class="vppro-title" style="position:absolute;border:1px dashed rgba(138,255,193,.9)"></div>' +
      '<div class="vppro-tag" style="position:absolute;left:6px;top:6px;font:11px monospace;color:#ffd27a;background:rgba(10,14,20,.8);padding:2px 6px;border-radius:4px"></div>';
    vp.appendChild(el); st._safeEl = el; return el; }
  function updateSafeFrame() { const el = safeEl(); if (!el) return false;
    const cv = VIEW.canvas; const w = (cv && cv.clientWidth) || 800, h = (cv && cv.clientHeight) || 600;
    const r = safeRects(w, h, st.safe.preset);
    const set = (sel, b) => { const d = el.querySelector(sel); if (!d) return; d.style.left = b.x + 'px'; d.style.top = b.y + 'px'; d.style.width = b.w + 'px'; d.style.height = b.h + 'px'; };
    set('.vppro-frame', r.frame); set('.vppro-action', r.action); set('.vppro-title', r.title);
    const tag = el.querySelector('.vppro-tag'); if (tag) tag.textContent = 'Safe ' + st.safe.preset + ' · action 90% · title 80%';
    return true; }
  function setSafeFrame(on, preset) { st.safe.on = !!on; if (preset) st.safe.preset = preset;
    const el = safeEl(); if (el) { el.style.display = st.safe.on ? '' : 'none'; if (st.safe.on) updateSafeFrame(); }
    emit('display:changed', { key: 'safeFrame', value: st.safe.on, preset: st.safe.preset });
    return { ok: true, ...st.safe, note: el ? '' : 'không tìm thấy .vp — khung an toàn chỉ hiện khi có viewport trong trang' }; }

  /* ================= SCREENSHOT (PNG thật) ================= */
  function screenshot(o) { o = o || {}; const it = TI(); if (!it) return { ok: false, reason: 'chưa có rig đích' };
    let url = null;
    try { url = VIEW.drawWith({ url: true, dpr: o.scale != null ? +o.scale : 1, overlays: o.overlays !== false, grid: o.grid !== false }); }
    catch (e) { try { url = VIEW.snapshot(); } catch (e2) { return { ok: false, reason: 'không chụp được: ' + e2.message }; } }
    if (!url || typeof url !== 'string' || url.indexOf('data:image/png') !== 0) return { ok: false, reason: 'canvas không trả về PNG (WebGL context có thể đã mất)' };
    const name = (o.name || ((TS() ? TS().name : 'viewport') + '_f' + curFrame())) + '.png';
    if (o.download) { try { if (CAPG && CAPG.dl) CAPG.dl(url, name); else { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); } }
      catch (e) { return { ok: true, url, name, downloaded: false, warn: 'tải xuống lỗi: ' + e.message }; } }
    return { ok: true, url, name, bytes: url.length, downloaded: !!o.download }; }

  /* ================= GIZMO ================= */
  function setGizmoMode(mode) { const modes = ['move', 'rotate', 'scale'];
    if (!modes.includes(mode)) return { ok: false, reason: 'mode: ' + modes.join('/') };
    st.gizmo.mode = mode; return { ok: true, mode }; }
  function setGizmoSpace(space) { if (space !== 'local' && space !== 'global') return { ok: false, reason: 'space: local/global' };
    st.gizmo.space = space; return { ok: true, space }; }
  function setGizmoEnabled(on) { st.gizmo.enabled = !!on;
    if (!st.gizmo.enabled && VIEW.setTool) { try { VIEW.setTool(null); } catch (e) {} }
    else if (st.gizmo.enabled && VIEW.setTool) { try { VIEW.setTool(gizmoTool); } catch (e) {} }
    return { ok: true, enabled: st.gizmo.enabled }; }
  function gizmoOrigin() { const sc = TS(), it = TI(), j = selJoint();
    if (!sc || !it || !it.W || j == null) return null;
    return { sc, it, j, origin: off(M.m4pos(it.W[j])), rot: M.m4rot3(it.W[j]), H: SK.height(sc).h || 1 }; }
  function gizmoAxesNow() { const g = gizmoOrigin(); if (!g) return null;
    return { ...g, axes: gizmoAxes(st.gizmo.space, g.rot), len: 0.22 * g.H * st.gizmo.size }; }
  /* áp 1 thao tác gizmo lên pose ở frame hiện tại (có hoàn tác) — dùng chung cho kéo + nút */
  function applyGizmoEdit(j, fn, label) { const sc = TS(), anim = S.anim;
    if (!sc) return { ok: false, reason: 'chưa có rig đích' };
    if (!anim) return { ok: false, reason: 'chưa có clip — bấm "Tạo clip nghỉ 60f" rồi kéo gizmo (gizmo chỉ sửa keyframe, không sửa tư thế nghỉ gốc)' };
    const k = curFrame(); const snap = POSE.snapshot(anim, [j]);
    const p = POSE.sample(sc, anim, k); fn(p, j);
    POSE.writeFrame(anim, k, p, [j]);
    const u = U(); if (u) { u.undo.push({ anim, snap }); if (u.undo.length > 60) u.undo.shift(); u.redo = []; u.ver++; }
    emit('gizmo:edit', { joint: j, name: sc.nodes[j].name, frame: k, mode: label || st.gizmo.mode });
    return { ok: true, joint: j, name: sc.nodes[j].name, frame: k, label: label || st.gizmo.mode }; }
  function createRestClip() { const sc = TS(); if (!sc) return { ok: false, reason: 'chưa có rig đích' };
    const anim = POSE.restAnim(sc, 60, 30, 'Idle — đứng thở (procedural)');
    if (!S.clips.some(c => c === anim)) S.clips.push(anim);
    if (typeof A.setAnim === 'function') A.setAnim(anim); else S.anim = anim;
    return { ok: true, name: anim.name, n: anim.n, note: 'clip nghỉ 60 frame — Idle là đứng thở, tay buông tự nhiên (không đứng tấn)' }; }
  const gizmoTool = { d: null,
    /* hit-test tay nắm: trả {axis:0/1/2|'center'} hoặc null */
    hit(x, y) { const g = gizmoAxesNow(); if (!g) return null;
      /* gọi VIEW.project trực tiếp (không tách method ra khỏi VIEW — một số VIEW dùng this) */
      if (typeof VIEW.project !== 'function') return null;
      const c = VIEW.project(g.origin); if (!c.vis) return null;
      if (Math.hypot(c.x - x, c.y - y) < 14) return { axis: 'center', g };
      let best = null, bd = 16;
      for (let i = 0; i < 3; i++) { const tip = VIEW.project(M.add(g.origin, M.scl(g.axes[i], g.len)));
        if (!tip.vis) continue; const dd = Math.hypot(tip.x - x, tip.y - y); if (dd < bd) { bd = dd; best = { axis: i, g }; } }
      return best; },
    down(x, y, e) { if (!st.gizmo.enabled) return false; const h = this.hit(x, y); if (!h) return false;
      const sc = h.g.sc, anim = S.anim; if (!anim) { if (A.status) A.status('Gizmo: chưa có clip — bấm "Tạo clip nghỉ 60f" rồi kéo'); return false; }
      const k = curFrame();
      const u0 = U();
      this.d = { ...h, k, start: h.g.origin.slice(), snap: POSE.snapshot(anim, [h.g.j]), moved: false,
        prevPt: [x, y], undoLen: u0 ? u0.undo.length : 0 };
      if (st.gizmo.mode === 'rotate') { const p = POSE.sample(sc, anim, k); this.d.startPose = p; }
      if (st.gizmo.mode === 'scale') { const W = h.g.it.W; const par = sc.nodes[h.g.j].parent;
        this.d.parentPos = par != null ? off(M.m4pos(W[par])) : [0, 0, 0]; }
      return true; },
    move(x, y, e) { const d = this.d; if (!d) return; const sc = d.g.sc, anim = S.anim; if (!sc || !anim) return;
      const j = d.g.j, k = d.k;
      if (st.gizmo.mode === 'move') {
        let target;
        if (d.axis === 'center') { target = VIEW.onPlane(x, y, d.start); if (st.snap.grid) target = snapVec(target, st.snap.step); }
        else { const ax = d.g.axes[d.axis];
          /* mặt phẳng kéo: chứa trục, pháp tuyến ⊥ trục và hướng về camera nhất */
          const vd = viewDirOf(VIEW.cam); const n = M.norm(M.cross(ax, M.cross(vd, ax)));
          const P = VIEW.onPlane(x, y, d.start, M.len(n) > 1e-6 ? n : undefined);
          target = moveAlongAxis(ax, d.start, P, st.snap.grid ? st.snap.step : 0); }
        if (st.snap.surface) { const s = snapSurfacePoint(sc, target); if (s.ok) target = s.point; }
        const r = applyGizmoEdit(j, p => POSE.setWorldPos(p, j, target), 'move'); if (r.ok) d.moved = true; }
      else if (st.gizmo.mode === 'rotate') {
        if (d.axis === 'center') return;
        const ax = d.g.axes[d.axis];
        const cPx = VIEW.project(d.g.origin); if (!cPx.vis) return;
        const ang = rotateDelta(cPx, d.prevPt, [x, y], M.dot(ax, viewDirOf(VIEW.cam)) > 0);
        d.prevPt = [x, y]; if (Math.abs(ang) < 1e-6) return;
        const step = st.snap.grid ? 5 * M.D2R : 0; // snap xoay: 5° khi bật snap lưới
        const a = step > 0 ? Math.round(ang / step) * step : ang; if (Math.abs(a) < 1e-9) return;
        const r = applyGizmoEdit(j, p => POSE.rotateWorld(p, j, ax, a), 'rotate'); if (r.ok) d.moved = true; }
      else if (st.gizmo.mode === 'scale') {
        if (d.axis === 'center') return;
        const ax = d.g.axes[d.axis];
        const dir = screenAxisDir(p => VIEW.project(p), d.g.origin, ax, d.len);
        if (!dir) return;
        const f = scaleFactor([x - d.prevPt[0], y - d.prevPt[1]], dir, st.snap.grid ? 0.05 : 0);
        d.prevPt = [x, y]; if (Math.abs(f - 1) < 1e-4) return;
        /* scale xương = kéo dài/rút ngắn từ khớp cha dọc trục (đổi độ dài xương) */
        const r = applyGizmoEdit(j, p => { const W = POSE.world(p); const cur = M.m4pos(W[j]);
          const np = M.add(d.parentPos, M.scl(M.sub(cur, d.parentPos), f)); POSE.setWorldPos(p, j, np); }, 'scale');
        if (r.ok) d.moved = true; } },
    up(x, y, e, cancelled) { const d = this.d; this.d = null; if (!d) return;
      /* gộp mọi bước kéo thành 1 mục hoàn tác (snapshot lúc bắt đầu kéo) */
      const u = U(); if (u && u.undo.length > d.undoLen) { u.undo.length = d.undoLen;
        if (!cancelled && d.moved) { u.undo.push({ anim: S.anim, snap: d.snap }); u.redo = []; u.ver++; } }
      if (cancelled && d.moved && S.anim) POSE.restore(S.anim, d.snap); } };

  /* ================= NHÃN HTML (tên xương / quỹ đạo) ================= */
  function labelBox() { const d = hasDoc(); if (!d) return null; let box = d.getElementById('vpprolabels');
    if (box) return box; const vp = d.querySelector('.vp'); if (!vp) return null;
    box = d.createElement('div'); box.id = 'vpprolabels'; box.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:5';
    vp.appendChild(box); return box; }
  function setLabel(key, x, y, text, color) { const box = labelBox(); if (!box) return; let el = st._labels[key];
    if (!el) { el = document.createElement('div'); el.style.cssText = 'position:absolute;transform:translate(-50%,-130%);white-space:nowrap;font:11px/1.4 sans-serif;padding:1px 5px;border-radius:4px;background:rgba(10,14,20,.82);color:#fff'; box.appendChild(el); st._labels[key] = el; }
    el.style.display = ''; el.style.left = x + 'px'; el.style.top = y + 'px'; el.textContent = text; if (color) el.style.color = color; }
  function hideLabels(prefix) { for (const k in st._labels) if (!prefix || k.indexOf(prefix) === 0) st._labels[k].style.display = 'none'; }

  /* ================= HOOK MỖI FRAME ================= */
  function skeletonLinePts(sc, W, colorFn) { const js = new Set(sc.joints), out = [];
    for (const j of sc.joints) { const par = sc.nodes[j].parent; if (par == null || !js.has(par)) continue;
      const a = off(M.m4pos(W[par])), b = off(M.m4pos(W[j])); out.push([[...a, ...colorFn(j)], [...b, ...colorFn(j)]]); }
    return out; }
  function hook(f) {
    const sc = TS(), it = TI(); if (!sc || !it || !it.W) { hideLabels('vpp'); return; }
    const W = it.W, H = SK.height(sc).h || 1, g = groundY();
    try {
      /* trục thế giới tại gốc (X đỏ, Y xanh lá, Z xanh dương) */
      if (st.display.axis) { const L = 1.0, cols = [[1, 0.3, 0.3, 1], [0.3, 1, 0.4, 1], [0.35, 0.55, 1, 1]];
        for (let i = 0; i < 3; i++) { const e = [0, 0, 0]; e[i] = L;
          VIEW.overlay.depthLines.push([[[0, g, 0], ...cols[i]], [[e[0], g + e[1], e[2]], ...cols[i]]]); } }
      /* khung mặt đất 5×5 m tại cao độ sàn */
      if (st.display.ground) { const E = 2.5, c = [0.5, 0.52, 0.58, 1];
        VIEW.overlay.depthLines.push([[-E, g, -E, ...c], [E, g, -E, ...c]], [[E, g, -E, ...c], [E, g, E, ...c]], [[E, g, E, ...c], [-E, g, E, ...c]], [[-E, g, E, ...c], [-E, g, -E, ...c]]); }
      /* tên xương */
      if (st.display.boneNames) { let n = 0;
        for (const j of sc.joints) { const q = VIEW.project(off(M.m4pos(W[j])));
          if (q.vis) setLabel('vppn' + j, q.x, q.y, sc.nodes[j].name, '#ffd27a'); n++; }
        for (let k = n; k < (st._nameMax || 0); k++) hideLabels('vppn' + (sc.joints[k] || k)); st._nameMax = Math.max(st._nameMax || 0, n); }
      else hideLabels('vppn');
      /* ghost frames: khung xương quá khứ (cam) */
      if (st.ghost.on && S.anim) { const frames = ghostFrames(Math.round(f), st.ghost.n, st.ghost.step, st.ghost.side);
        frames.forEach((k, idx) => { if (k < 0 || k >= S.anim.n) return;
          const a = st.ghost.alpha * (1 - idx / (frames.length + 1));
          const W2 = SK.worldAt(sc, S.anim, k);
          for (const l of skeletonLinePts(sc, W2, () => [1, 0.6, 0.2, a])) VIEW.overlay.lines.push(l); }); }
      /* onion skinning riêng (đỏ = quá khứ, xanh lá = tương lai) — khác ghost ở 2 phía + màu */
      if (st.onion.on && S.anim) { const frames = ghostFrames(Math.round(f), st.onion.n, st.onion.step, 'both');
        frames.forEach((k, idx) => { if (k < 0 || k >= S.anim.n) return;
          const a = st.onion.alpha * (1 - Math.abs(k - Math.round(f)) / ((st.onion.n + 1) * st.onion.step));
          const col = k < Math.round(f) ? [1, 0.35, 0.35, a] : [0.4, 1, 0.5, a];
          const W2 = SK.worldAt(sc, S.anim, k);
          for (const l of skeletonLinePts(sc, W2, () => col)) VIEW.overlay.lines.push(l); }); }
      /* quỹ đạo xương: đường + chấm từng frame, màu theo vận tốc */
      if (st.traj.on && S.anim) { const t = trajectoryNow();
        if (t.ok && t.pts.length > 1) { let maxV = 1e-9;
          for (let i = 1; i < t.pts.length; i++) maxV = Math.max(maxV, M.dist(t.pts[i].p, t.pts[i - 1].p));
          for (let i = 0; i < t.pts.length - 1; i++) { const v = M.dist(t.pts[i + 1].p, t.pts[i].p) / maxV;
            VIEW.overlay.lines.push([[...off(t.pts[i].p), ...speedColor(v)], [...off(t.pts[i + 1].p), ...speedColor(v)]]); }
          for (let i = 0; i < t.pts.length; i++) VIEW.overlay.points.push([...off(t.pts[i].p), ...(t.pts[i].k === Math.round(f) ? [1, 1, 1, 1] : [0.95, 0.8, 0.3, 0.9])]);
          if (st.traj.labels) { let li = 0; for (let i = 0; i < t.pts.length; i += Math.max(1, Math.floor(t.pts.length / 6))) { const q = VIEW.project(off(t.pts[i].p));
              if (q.vis) setLabel('vppt' + li++, q.x, q.y, '#' + t.pts[i].k, '#ffd27a'); }
            for (let k = li; k < (st._trajMax || 0); k++) hideLabels('vppt' + k); st._trajMax = Math.max(st._trajMax || 0, li); }
          else for (let k = 0; k < (st._trajMax || 0); k++) hideLabels('vppt' + k); } }
      /* gizmo: trục Move/Scale (đường + tay nắm) / vòng Rotate */
      if (st.gizmo.enabled) { const g = gizmoAxesNow();
        if (g) { const cols = [[1, 0.3, 0.3, 1], [0.3, 1, 0.4, 1], [0.35, 0.55, 1, 1]];
          if (st.gizmo.mode === 'rotate') { for (let i = 0; i < 3; i++) { const ax = g.axes[i];
              const u = Math.abs(ax[1]) < 0.9 ? M.norm(M.cross(ax, [0, 1, 0])) : M.norm(M.cross(ax, [1, 0, 0]));
              const v = M.cross(ax, u); const r = 0.14 * g.H * st.gizmo.size; let prev = null;
              for (let sgm = 0; sgm <= 24; sgm++) { const a = sgm / 24 * 2 * Math.PI;
                const p = M.add(g.origin, M.add(M.scl(u, Math.cos(a) * r), M.scl(v, Math.sin(a) * r)));
                if (prev) VIEW.overlay.lines.push([[...prev, ...cols[i]], [...p, ...cols[i]]]); prev = p; } } }
          else { for (let i = 0; i < 3; i++) { const tip = M.add(g.origin, M.scl(g.axes[i], g.len));
              VIEW.overlay.lines.push([[...g.origin, ...cols[i]], [...tip, ...cols[i]]]);
              VIEW.overlay.handles.push([...tip, ...cols[i]]); } }
          VIEW.overlay.handles.push([...g.origin, 1, 1, 1, 1]); } }
    } catch (e) { /* lớp phủ không được làm hỏng frame chính */ }
  }
  try { S.hooks.push(hook); } catch (e) {}

  /* ================= PHÍM TẮT ================= */
  const SHORTCUTS = { w: 'gizmo move', e: 'gizmo rotate', r: 'gizmo scale', f: 'focus xương chọn (Shift+F: toàn cảnh)', '1': 'góc Trước', '2': 'góc Sau', '3': 'góc Trái', '4': 'góc Phải', '5': 'góc Trên', '6': 'góc Dưới', '7': 'góc 3D (persp)', o: 'đổi Perspective/Ortho', g: 'bật/tắt lưới' };
  function installShortcuts(on) { const d = hasDoc(); if (!d) return { ok: false, reason: 'không có document (Node)' };
    if (on && !st._shortHandler) { st._shortHandler = ev => {
        const t = ev.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
        if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
        const k = (ev.key || '').toLowerCase();
        if (k === 'w') setGizmoMode('move'); else if (k === 'e') setGizmoMode('rotate'); else if (k === 'r') setGizmoMode('scale');
        else if (k === 'f') { if (ev.shiftKey) focusAll(); else focusSelected(); }
        else if (k === 'o') setProjection(VIEW.cam.ortho ? 'persp' : 'ortho');
        else if (k === 'g') setGrid(!st.display.grid);
        else if (k === '1') setViewPreset('front'); else if (k === '2') setViewPreset('back');
        else if (k === '3') setViewPreset('left'); else if (k === '4') setViewPreset('right');
        else if (k === '5') setViewPreset('top'); else if (k === '6') setViewPreset('bottom');
        else if (k === '7') setViewPreset('persp');
        else return; if (typeof A.status === 'function') A.status('Viewport Pro: ' + (SHORTCUTS[k] || k)); };
      d.addEventListener('keydown', st._shortHandler); st.shortcuts = true; }
    else if (!on && st._shortHandler) { d.removeEventListener('keydown', st._shortHandler); st._shortHandler = null; st.shortcuts = false; }
    return { ok: true, shortcuts: st.shortcuts }; }

  /* mount cho đội tích hợp: đảm bảo hook + safe frame + (tuỳ chọn) phím tắt */
  function mount(o) { o = o || {}; updateSafeFrame();
    if (o.shortcuts) installShortcuts(true);
    if (VIEW.setTool && st.gizmo.enabled) { try { VIEW.setTool(gizmoTool); } catch (e) {} }
    return { ok: true, panel: 'p-vppro', tab: 'Viewport Pro', api: 'window.BVHAPP.VIEWPORTPRO', note: 'panel do 102_ui_viewport.js dựng; mount() chỉ kích hoạt tool + safe frame' }; }

  /* ================= BỔ SUNG MASTER PLAN — PHASE 01 / PART 02 =================
     Part 02 3D Engine + Part 20 ưu tiên (1): Viewport là #1.
     - Event System (Part 02.2): module giao tiếp qua sự kiện, không gọi trực
       tiếp vào UI nhau. emit() là function declaration nên hoisted — các hàm
       ở trên (setProjection/setViewPreset/setLayout/applyGizmoEdit) đã dùng được.
     - Renderer: repo này KHÔNG có three.js — renderer thật là WebGL2 tự viết
       (08_render.js). rendererInfo() báo đúng sự thật; RENDERER_ADAPTER_SPEC
       (cuối file, comment) là interface để đội tích hợp thay renderer three
       r128 vào sau mà không sửa module này. KHÔNG giả vờ có three.
     - Scene Manager: liệt kê/kích hoạt/ẩn/xoá item trong VIEW (thường chỉ 1
       rig đích — đổi rig đích vẫn qua A.setTarget ở 12_ui.js, không làm lại).
     - Import Analyzer (Part 03.2/3.4): số đo + tỉ lệ + cảnh báo của nhân vật
       vừa import. Kiểm rig sâu hơn dùng RIGCHECK (34_rigcheck.js) đã có.
     - Hierarchy (Part 15, panel trái): cây scene = item → mesh → xương, khác
       cây sửa xương ở 53_ui_skel2.js (chỉ sửa xương) và boneList 13_ui_rig.js.
     - Inspector (Part 15, panel phải): thuộc tính xương/vật đang chọn.
     - Project Save/Load: Đội 10 làm — ở đây chỉ cung cấp get/applyViewportState
       (JSON thuần) để Đội 10 gọi khi lưu/tải project.
     - Acceptance 18.4: mỗi hàm có input/output thật, trả {ok:false, reason}
       khi lỗi, gizmo có Undo/Redo, có kiểm thử Node (test-viewportpro-node.js).
     =================================================================================== */
  /* ---------------- Event System ---------------- */
  const _evHandlers = {}, _evLog = [];
  function emit(type, data) { const rec = { type, data: data == null ? null : data, at: Date.now() };
    _evLog.push(rec); if (_evLog.length > 50) _evLog.shift();
    const hs = _evHandlers[type] || []; for (const fn of hs) { try { fn(rec.data, rec); } catch (e) { /* handler lỗi không làm hỏng emitter */ } }
    return rec; }
  function onEvent(type, fn) { if (typeof fn !== 'function') return { ok: false, reason: 'fn phải là function' };
    (_evHandlers[type] = _evHandlers[type] || []).push(fn); return { ok: true, type, handlers: _evHandlers[type].length }; }
  function offEvent(type, fn) { if (!_evHandlers[type]) return { ok: true, removed: 0 };
    if (!fn) { const n = _evHandlers[type].length; _evHandlers[type] = []; return { ok: true, removed: n }; }
    const before = _evHandlers[type].length; _evHandlers[type] = _evHandlers[type].filter(f => f !== fn);
    return { ok: true, removed: before - _evHandlers[type].length }; }
  const eventLog = () => _evLog.slice();
  const EVENT_TYPES = ['camera:changed', 'layout:changed', 'gizmo:edit', 'selection:changed', 'display:changed', 'scene:changed', 'import:analyzed', 'viewport:state'];

  /* ---------------- Camera mở rộng (Part 02: Camera Controller) ---------------- */
  function setFov(deg) { const v = M.clamp(+deg || 40, 10, 120); VIEW.cam.fov = v; emit('camera:changed', camState()); return { ok: true, fov: v }; }
  function resetCamera() { VIEW.cam.yaw = 0.6; VIEW.cam.pitch = 0.25; VIEW.cam.dist = 3.5; VIEW.cam.tgt = [0, 0.9, 0]; VIEW.cam.fov = 40; VIEW.cam.ortho = false;
    emit('camera:changed', camState()); return { ok: true, ...camState() }; }
  function getCameraInfo() { const cv = VIEW.canvas; const w = (cv && cv.clientWidth) || 800, h = (cv && cv.clientHeight) || 600;
    return { ...camState(), eye: camEye(VIEW.cam), viewDir: viewDirOf(VIEW.cam), aspect: +(w / h).toFixed(3), canvas: [w, h] }; }
  function selectJoint(j, o) { o = o || {}; const sc = TS();
    if (!sc || j == null || !sc.nodes[j]) return { ok: false, reason: 'xương không tồn tại' };
    const u = U(); if (u) u.sel = j; VIEW.opts.selJoint = j; VIEW.opts.selItem = TI();
    if (o.focus) focusSelected();
    emit('selection:changed', { joint: j, name: sc.nodes[j].name });
    if (A.onSelect) for (const fn of A.onSelect) { try { fn(j); } catch (e) {} }
    return { ok: true, joint: j, name: sc.nodes[j].name }; }

  /* ---------------- Scene Manager (Part 02: Scene Manager) ---------------- */
  function listItems() { return (VIEW.items || []).map((it, i) => ({ index: i, label: it.label || (it.sc && it.sc.name) || ('item ' + i),
    name: it.sc ? it.sc.name : null, visible: !!it.visible, active: it === TI(), joints: it.sc ? it.sc.joints.length : 0,
    meshes: it.sc ? it.sc.meshes.length : 0, tris: it.sc ? it.sc.meshes.reduce((s, m) => s + (m.idx ? m.idx.length / 3 : 0), 0) : 0 })); }
  function sceneStats() { const items = listItems();
    return { items: items.length, visible: items.filter(x => x.visible).length,
      joints: items.reduce((s, x) => s + x.joints, 0), tris: items.reduce((s, x) => s + x.tris, 0),
      target: TS() ? TS().name : null, anim: S.anim ? S.anim.name : null, frame: curFrame() }; }
  function toggleItemVisible(index, on) { const it = (VIEW.items || [])[index];
    if (!it) return { ok: false, reason: 'không có item #' + index };
    it.visible = on == null ? !it.visible : !!on; emit('scene:changed', { index, visible: it.visible });
    return { ok: true, index, label: it.label, visible: it.visible }; }
  function removeItem(index) { const items = VIEW.items || []; const it = items[index];
    if (!it) return { ok: false, reason: 'không có item #' + index };
    if (it === TI()) return { ok: false, reason: 'không xoá rig đích từ Scene Manager — đổi rig đích qua nút mở model (12_ui.js setTarget)' };
    if (typeof VIEW.remove === 'function') VIEW.remove(it); else items.splice(index, 1);
    emit('scene:changed', { index, removed: it.label }); return { ok: true, index, label: it.label }; }
  /* cây xương lồng nhau (thuần, test được): [{j, name, children:[...]}] */
  function buildJointTree(sc) { if (!sc) return [];
    const js = new Set(sc.joints); const kids = new Map();
    for (const j of sc.joints) { const p = sc.nodes[j].parent; if (p != null && js.has(p)) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(j); } }
    const mk = j => ({ j, name: sc.nodes[j].name, role: SK.roleOf ? SK.roleOf(sc.nodes[j].name) : null, children: (kids.get(j) || []).map(mk) });
    return sc.joints.filter(j => { const p = sc.nodes[j].parent; return p == null || !js.has(p); }).map(mk); }
  function buildSceneTree() { const W = TI() && TI().W;
    return (VIEW.items || []).map((it, i) => ({ index: i, label: it.label || (it.sc && it.sc.name) || ('item ' + i),
      visible: !!it.visible, active: it === TI(),
      meshes: it.sc ? it.sc.meshes.map((m, mi) => ({ index: mi, verts: m.pos ? m.pos.length / 3 : 0, tris: m.idx ? m.idx.length / 3 : 0, textured: !!(m.image && m.image.bytes), color: m.color || null })) : [],
      joints: it.sc ? buildJointTree(it.sc) : [], jointCount: it.sc ? it.sc.joints.length : 0 })); }

  /* ---------------- Import Analyzer (Part 03.2/03.4) ---------------- */
  const REQUIRED_ROLES = ['hips', 'spine', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L', 'shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'upperleg_R', 'lowerleg_R', 'foot_R'];
  function analyzeCharacter(sc) { sc = sc || TS(); if (!sc) return { ok: false, reason: 'chưa có rig/nhân vật để phân tích' };
    const W = SK.worldRest(sc); const roles = SK.roles(sc);
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    const eat = p => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } };
    for (const j of sc.joints) eat(M.m4pos(W[j]));
    let verts = 0, tris = 0, textured = 0;
    for (const m of sc.meshes) { verts += m.pos ? m.pos.length / 3 : 0; tris += m.idx ? m.idx.length / 3 : 0; if (m.image && m.image.bytes) textured++;
      try { if (typeof SK.skinPositions === 'function') { const P = SK.skinPositions(sc, m, W); for (let v = 0; v < P.length; v += 3) eat([P[v], P[v + 1], P[v + 2]]); } }
      catch (e) { /* mesh lỗi skin — bbox chỉ tính từ xương, ghi cảnh báo dưới */ } }
    const size = lo[0] > hi[0] ? [0, 0, 0] : [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    const H = SK.height(sc).h || size[1] || 0;
    const dist = (a, b) => (a != null && b != null) ? M.dist(M.m4pos(W[a]), M.m4pos(W[b])) : null;
    const headLen = dist(roles.head, roles.neck) || 0;
    const headTop = sc.nodes.findIndex(n => /HeadTop_End|head_end/i.test(n.name));
    const headH = headTop >= 0 && roles.head != null ? M.dist(M.m4pos(W[roles.head]), M.m4pos(W[headTop])) : headLen;
    const legL = (dist(roles.hips, roles.upperleg_L) || 0) + (dist(roles.upperleg_L, roles.lowerleg_L) || 0) + (dist(roles.lowerleg_L, roles.foot_L) || 0);
    const armL = (dist(roles.shoulder_L, roles.upperarm_L) || 0) + (dist(roles.upperarm_L, roles.lowerarm_L) || 0) + (dist(roles.lowerarm_L, roles.hand_L) || 0);
    const front = (typeof POSE.frontOf === 'function') ? POSE.frontOf(sc) : [0, 0, 1];
    const missing = REQUIRED_ROLES.filter(r => roles[r] == null);
    const warnings = [];
    if (!sc.meshes.length) warnings.push({ code: 'NO_MESH', msg: 'nhân vật không có mesh (chỉ có xương)' });
    if (!sc.joints.length) warnings.push({ code: 'NO_BONES', msg: 'không có xương nào' });
    if (roles.hips == null) warnings.push({ code: 'NO_ROOT', msg: 'không nhận ra Hips/Root — skeleton có thể không có gốc' });
    if (missing.length) warnings.push({ code: 'MISSING_ROLE', msg: 'thiếu vai trò xương: ' + missing.join(', ') });
    if (!(sc.anims || []).length) warnings.push({ code: 'NO_CLIPS', msg: 'không có animation clip sẵn' });
    if (size[1] < 0.8 * Math.max(size[0], size[2]) && Math.max(size[0], size[2]) > 0.1) warnings.push({ code: 'LYING_FLAT', msg: 'nhân vật có thể đang nằm ngang: cao ' + size[1].toFixed(2) + ' m < 80% bề ngang/sâu ' + Math.max(size[0], size[2]).toFixed(2) + ' m' });
    if (H > 0 && headH / H > 0.3) warnings.push({ code: 'HEAD_BIG', msg: 'đầu to bất thường: ' + (headH / H * 100).toFixed(0) + '% chiều cao (người thật ~13%, chibi ~19%)' });
    if (H > 0 && legL / H < 0.35) warnings.push({ code: 'LEG_SHORT', msg: 'chân ngắn bất thường: ' + (legL / H * 100).toFixed(0) + '% chiều cao (người thật ~50%)' });
    const rep = { ok: true, name: sc.name, source: sc.source || null,
      counts: { nodes: sc.nodes.length, joints: sc.joints.length, meshes: sc.meshes.length, verts, tris, texturedMeshes: textured, clips: (sc.anims || []).length, clipNames: (sc.anims || []).map(a => a.name) },
      bbox: { min: lo.map(v => +v.toFixed(3)), max: hi.map(v => +v.toFixed(3)), size: size.map(v => +v.toFixed(3)) },
      heightM: +H.toFixed(3), groundY: +groundY().toFixed(3),
      proportions: { headRatio: H > 0 ? +(headH / H).toFixed(3) : null, legRatio: H > 0 ? +(legL / H).toFixed(3) : null, armRatio: H > 0 ? +(armL / H).toFixed(3) : null },
      orientation: { front: front.map(v => +v.toFixed(2)) },
      roles: { found: Object.keys(roles).length, missing },
      warnings, verdict: warnings.some(w => w.code === 'NO_BONES' || w.code === 'NO_ROOT') ? 'fail' : warnings.length ? 'warn' : 'ok' };
    emit('import:analyzed', { name: rep.name, verdict: rep.verdict, warnings: warnings.length });
    return rep; }
  function importReportText(rep) { if (!rep || !rep.ok) return 'Phân tích lỗi: ' + (rep ? rep.reason : 'không có dữ liệu');
    const L = []; L.push('NHÂN VẬT: ' + rep.name + (rep.source ? ' (nguồn ' + rep.source + ')' : ''));
    L.push('Xương: ' + rep.counts.joints + '/' + rep.counts.nodes + ' nút · Mesh: ' + rep.counts.meshes + ' · Đỉnh: ' + rep.counts.verts + ' · Tam giác: ' + rep.counts.tris + ' · Texture: ' + rep.counts.texturedMeshes + ' · Clip: ' + rep.counts.clips + (rep.counts.clipNames.length ? ' (' + rep.counts.clipNames.join(', ') + ')' : ''));
    L.push('Kích thước: ' + rep.bbox.size.join(' × ') + ' m · Cao: ' + rep.heightM + ' m · Sàn: ' + rep.groundY + ' m · Hướng mặt: [' + rep.orientation.front.join(', ') + ']');
    L.push('Tỉ lệ: đầu ' + (rep.proportions.headRatio * 100).toFixed(0) + '% · chân ' + (rep.proportions.legRatio * 100).toFixed(0) + '% · tay ' + (rep.proportions.armRatio * 100).toFixed(0) + '% chiều cao');
    L.push('Vai trò thiếu: ' + (rep.roles.missing.length ? rep.roles.missing.join(', ') : 'không'));
    L.push('Kết luận: ' + (rep.verdict === 'ok' ? 'OK' : rep.verdict === 'warn' ? 'CẢNH BÁO' : 'LỖI'));
    for (const w of rep.warnings) L.push('  - [' + w.code + '] ' + w.msg);
    return L.join('\n'); }

  /* ---------------- Inspector (Part 15, panel phải) ---------------- */
  function inspectJoint(j) { const sc = TS(), it = TI(); j = j == null ? selJoint() : j;
    if (!sc || !it || !it.W || j == null || !sc.nodes[j]) return { ok: false, reason: 'chưa chọn xương' };
    const n = sc.nodes[j], W = it.W, p = off(M.m4pos(W[j]));
    const par = n.parent, kids = n.children || [];
    const parentPos = par != null ? off(M.m4pos(W[par])) : null;
    const pose = POSE.fromRest(sc); const euler = POSE.localEuler(pose, j);
    const limits = VP2() && typeof VP2().getLimits === 'function' ? VP2().getLimits(j) : null;
    return { ok: true, joint: j, name: n.name, role: SK.roleOf ? SK.roleOf(n.name) : null, side: SK.sideOf ? SK.sideOf(n.name) : '',
      parent: par != null ? sc.nodes[par].name : null, children: kids.map(c => sc.nodes[c].name),
      depth: (() => { let d = 0, q = par; while (q != null) { d++; q = sc.nodes[q].parent; } return d; })(),
      worldPos: p.map(v => +v.toFixed(4)), worldPosMm: p.map(v => Math.round(v * 1000)),
      localEulerDeg: euler.map(v => +v.toFixed(2)),
      boneLenMm: parentPos ? Math.round(M.dist(p, parentPos) * 1000) : null,
      limits: limits && limits.ok ? { deg: limits.limits, source: limits.source } : null }; }
  function inspectItem(index) { const items = VIEW.items || []; const it = index == null ? TI() : items[index];
    if (!it || !it.sc) return { ok: false, reason: 'không có item' };
    const sc = it.sc, H = SK.height(sc);
    return { ok: true, label: it.label || sc.name, name: sc.name, source: sc.source || null, visible: !!it.visible,
      offset: it.offset ? it.offset.slice() : [0, 0, 0], joints: sc.joints.length, meshes: sc.meshes.length,
      verts: sc.meshes.reduce((s, m) => s + (m.pos ? m.pos.length / 3 : 0), 0),
      tris: sc.meshes.reduce((s, m) => s + (m.idx ? m.idx.length / 3 : 0), 0),
      heightM: +(H.h || 0).toFixed(3), groundY: +(H.lo || 0).toFixed(3), anims: (sc.anims || []).map(a => a.name) }; }

  /* ---------------- Viewport State cho Project Save/Load (Đội 10) ---------------- */
  function getViewportState() { return { v: 1, savedAt: Date.now(),
    camera: camState(), projection: VIEW.cam.ortho ? 'ortho' : 'persp',
    display: { ...st.display }, gizmo: { mode: st.gizmo.mode, space: st.gizmo.space, enabled: st.gizmo.enabled },
    snap: { ...st.snap }, ghost: { ...st.ghost }, onion: { ...st.onion },
    traj: { on: st.traj.on, len: st.traj.len, labels: st.traj.labels },
    safe: { ...st.safe }, layout: st.layout, shortcuts: st.shortcuts }; }
  function applyViewportState(s) { if (!s || typeof s !== 'object') return { ok: false, reason: 'state không phải object' };
    const applied = [], skipped = [];
    const num = (v, lo, hi, dflt) => { const n = +v; return Number.isFinite(n) ? M.clamp(n, lo, hi) : dflt; };
    try {
      if (s.camera && typeof s.camera === 'object') { const c = s.camera;
        if (Number.isFinite(+c.yaw)) VIEW.cam.yaw = +c.yaw; if (Number.isFinite(+c.pitch)) VIEW.cam.pitch = M.clamp(+c.pitch, -1.5, 1.5);
        if (Number.isFinite(+c.dist)) VIEW.cam.dist = M.clamp(+c.dist, 0.1, 80);
        if (Array.isArray(c.tgt) && c.tgt.length === 3) VIEW.cam.tgt = c.tgt.map(Number);
        if (Number.isFinite(+c.fov)) VIEW.cam.fov = num(c.fov, 10, 120, 40); applied.push('camera'); }
      else skipped.push('camera');
      if (s.projection === 'persp' || s.projection === 'ortho') { setProjection(s.projection); applied.push('projection'); }
      else if (s.projection !== undefined) skipped.push('projection');
      if (s.display && typeof s.display === 'object') { const d = s.display;
        if (typeof d.grid === 'boolean') setGrid(d.grid); if (typeof d.skeleton === 'boolean') setSkeleton(d.skeleton);
        if (typeof d.joints === 'boolean') setJointViz(d.joints); if (typeof d.axis === 'boolean') setWorldAxis(d.axis);
        if (typeof d.boneNames === 'boolean') setBoneNames(d.boneNames); if (typeof d.ground === 'boolean') setGroundPlane(d.ground);
        if (typeof d.shading === 'string') setShading(d.shading);
        if (typeof d.xray === 'boolean') setXray(d.xray, d.xrayAlpha); applied.push('display'); }
      else skipped.push('display');
      if (s.gizmo && typeof s.gizmo === 'object') { if (typeof s.gizmo.mode === 'string') setGizmoMode(s.gizmo.mode);
        if (typeof s.gizmo.space === 'string') setGizmoSpace(s.gizmo.space);
        if (typeof s.gizmo.enabled === 'boolean') setGizmoEnabled(s.gizmo.enabled); applied.push('gizmo'); }
      if (s.snap && typeof s.snap === 'object') { setSnapGrid(!!s.snap.grid, num(s.snap.step, 0.001, 2, 0.1)); setSnapSurface(!!s.snap.surface, num(s.snap.maxDist * 1000, 1, 500, 50)); applied.push('snap'); }
      if (s.ghost && typeof s.ghost === 'object') { setGhost(!!s.ghost.on, s.ghost.n, s.ghost.step, s.ghost.alpha, s.ghost.side); applied.push('ghost'); }
      if (s.onion && typeof s.onion === 'object') { setOnion(!!s.onion.on, s.onion.n, s.onion.step, s.onion.alpha); applied.push('onion'); }
      if (s.traj && typeof s.traj === 'object') { setTrajectory(!!s.traj.on, st.traj.joint, s.traj.len, s.traj.labels); applied.push('traj'); }
      if (s.safe && typeof s.safe === 'object') { setSafeFrame(!!s.safe.on, s.safe.preset); applied.push('safe'); }
      if (s.layout === 1 || s.layout === 2 || s.layout === 4) { setLayout(s.layout); applied.push('layout'); }
      else if (s.layout !== undefined) skipped.push('layout');
      emit('viewport:state', { applied, skipped });
      return { ok: true, applied, skipped }; }
    catch (e) { return { ok: false, reason: e.message, applied, skipped }; } }

  /* ---------------- Renderer info (Part 02: 3D Engine — báo thật) ---------------- */
  function rendererInfo() { const cv = VIEW.canvas;
    return { ok: true, engine: 'webgl2-custom', engineFile: '08_render.js', three: false, threeVersion: null,
      webgl: cv ? 'webgl2 (canvas đã init)' : 'chưa init canvas (Node hoặc chưa mở trang)',
      canvas: !!cv, preserveDrawingBuffer: true,
      note: 'Repo Bvh/CaRông KHÔNG có three.js — renderer là WebGL2 tự viết (skin GPU qua texture xương, xem 08_render.js). "Three.js Renderer" trong Master Plan Part 02 CHƯA CÓ ở đây; muốn thay bằng three r128 phải viết renderer mới theo RENDERER_ADAPTER_SPEC (cuối 101_viewport.js) và kiểm lại toàn bộ — không giả vờ đã có.' }; }

  /* ================= TỰ KIỂM ================= */
  function selfCheck() { const rows = []; const row = (name, status, value, detail) => rows.push({ group: 'VP-PRO', name, status, value: String(value), detail: detail || '' });
    const has = (...fns) => fns.every(fn => typeof api[fn] === 'function');
    row('VIEWPORTPRO: đủ API public', has('setViewPreset', 'setProjection', 'focusSelected', 'focusAll', 'setGizmoMode', 'setGizmoSpace', 'applyGizmoEdit', 'setSnapGrid', 'setSnapSurface', 'setShading', 'setXray', 'setGhost', 'setOnion', 'setTrajectory', 'setSafeFrame', 'screenshot', 'setLayout', 'selfCheck') ? 'PASS' : 'FAIL', has('setViewPreset') ? 'đủ hàm' : 'thiếu hàm');
    row('VIEWPORTPRO: đủ API Phase 01 (events/scene/analyzer/inspector/state/renderer)', has('onEvent', 'offEvent', 'emit', 'setFov', 'resetCamera', 'selectJoint', 'listItems', 'sceneStats', 'buildSceneTree', 'analyzeCharacter', 'inspectJoint', 'getViewportState', 'applyViewportState', 'rendererInfo') ? 'PASS' : 'FAIL', 'Phase 01');
    /* Event System round-trip (không cần rig) */
    try { let got = null; const fn = d => { got = d; }; onEvent('vppro:test', fn); emit('vppro:test', { n: 42 });
      row('Event System: on/emit nhận đúng dữ liệu', got && got.n === 42 ? 'PASS' : 'FAIL', got ? 'n=' + got.n : 'không nhận');
      offEvent('vppro:test', fn); got = null; emit('vppro:test', { n: 43 });
      row('Event System: off gỡ đúng handler', got === null ? 'PASS' : 'FAIL', got ? 'vẫn nhận' : 'đã gỡ'); }
    catch (e) { row('Event System: on/emit/off', 'FAIL', e.message); }
    /* Viewport State round-trip (cho Đội 10 save/load) */
    try { const saved = getViewportState(); setFov(60); const back = applyViewportState(saved);
      row('Viewport State: lưu/tải round-trip (fov 60 → 40)', back.ok && VIEW.cam.fov === 40 ? 'PASS' : 'FAIL', 'fov=' + VIEW.cam.fov + ' · applied=' + back.applied.join(','));
      const bad = applyViewportState({ camera: { fov: 999 }, layout: 3 });
      row('Viewport State: giá trị lạ bị kẹp/bỏ (fov 999, layout 3)', bad.ok && VIEW.cam.fov === 120 && bad.skipped.includes('layout') ? 'PASS' : 'FAIL', 'fov=' + VIEW.cam.fov + ' · skipped=' + bad.skipped.join(','));
      setFov(40); }
    catch (e) { row('Viewport State: lưu/tải round-trip', 'FAIL', e.message); }
    try { const ri = rendererInfo();
      row('Renderer: báo đúng engine thật (webgl2-custom, three=false)', ri.ok && ri.engine === 'webgl2-custom' && ri.three === false ? 'PASS' : 'FAIL', ri.engine + ' · three=' + ri.three); }
    catch (e) { row('Renderer: báo đúng engine thật', 'FAIL', e.message); }
    /* toán thuần — không cần rig */
    const cam = { yaw: 0.6, pitch: 0.25, dist: 3.5, tgt: [0, 0.9, 0], fov: 40, ortho: false };
    const e0 = camEye(cam); row('Camera: eye() đúng hướng quỹ đạo', Math.abs(e0[1] - (0.9 + 3.5 * Math.sin(0.25))) < 1e-9 ? 'PASS' : 'FAIL', 'eye y=' + e0[1].toFixed(4));
    setViewAngles(cam, 'front'); row('Camera: góc Trước → yaw 0', cam.yaw === 0 && Math.abs(cam.pitch - 0.05) < 1e-9 ? 'PASS' : 'FAIL', 'yaw=' + cam.yaw + ' pitch=' + cam.pitch.toFixed(2));
    setViewAngles(cam, 'top'); row('Camera: góc Trên → pitch 1.5', Math.abs(cam.pitch - 1.5) < 1e-9 ? 'PASS' : 'FAIL', 'pitch=' + cam.pitch);
    orbitBy(cam, 100, 0); row('Camera: orbit đổi yaw', Math.abs(cam.yaw - (-0.8)) < 1e-9 ? 'PASS' : 'FAIL', 'yaw=' + cam.yaw.toFixed(3));
    const d0 = cam.dist; zoomBy(cam, 0.5); row('Camera: zoom 0.5× đúng dist', Math.abs(cam.dist - d0 * 0.5) < 1e-9 ? 'PASS' : 'FAIL', 'dist=' + cam.dist.toFixed(2));
    row('Snap: 0.13 → 0.1 (bước 0.1)', snapVal(0.13, 0.1) === 0.1 ? 'PASS' : 'FAIL', 'snapVal(0.13,0.1)=' + snapVal(0.13, 0.1));
    row('Snap: 0.16 → 0.2 (bước 0.1)', Math.abs(snapVal(0.16, 0.1) - 0.2) < 1e-9 ? 'PASS' : 'FAIL', 'snapVal(0.16,0.1)=' + snapVal(0.16, 0.1));
    const gf = ghostFrames(30, 2, 5, 'past'); row('Ghost: frame 30, n=2, step=5 → [20,25]', JSON.stringify(gf) === '[20,25]' ? 'PASS' : 'FAIL', JSON.stringify(gf));
    const sf = safeRects(800, 600, '16:9'); row('Safe frame: 16:9 trong 800×600', Math.abs(sf.frame.w - 800) < 1e-9 && Math.abs(sf.frame.h - 450) < 1e-9 && Math.abs(sf.action.w - 720) < 1e-9 ? 'PASS' : 'FAIL', 'frame ' + sf.frame.w.toFixed(0) + '×' + sf.frame.h.toFixed(0) + ' · action ' + sf.action.w.toFixed(0) + '×' + sf.action.h.toFixed(0));
    const sc = TS(), it = TI();
    if (!sc || !it) { row('VIEWPORTPRO: cần rig đích để kiểm gizmo/quỹ đạo', 'INFO', 'chưa có rig', 'mở model hoặc bấm nhân vật chuẩn'); return { rows, pass: rows.filter(r => r.status === 'PASS').length, fail: rows.filter(r => r.status === 'FAIL').length }; }
    const savedCam = camState(), savedOpts = { ...VIEW.opts }, savedFrame = S.frame;
    try {
      const r = setProjection('ortho'); row('Projection: chuyển Orthographic', r.ok && VIEW.cam.ortho === true ? 'PASS' : 'FAIL', 'ortho=' + VIEW.cam.ortho);
      setProjection('persp'); row('Projection: về Perspective', VIEW.cam.ortho === false ? 'PASS' : 'FAIL', 'ortho=' + VIEW.cam.ortho);
      const g1 = gizmoAxesNow(); row('Gizmo: trục Global = trục thế giới', g1 && g1.axes[0][0] === 1 && g1.axes[1][1] === 1 ? 'PASS' : 'FAIL', g1 ? '3 trục · dài ' + g1.len.toFixed(2) + ' m' : 'không có khớp chọn');
      if (S.anim) { const t = trajectoryNow();
        row('Trajectory: đủ điểm quanh frame hiện tại', t.ok && t.pts.length >= 2 ? 'PASS' : 'FAIL', t.ok ? t.pts.length + ' điểm · khớp ' + t.name : t.reason);
        const gh = setGhost(true, 2, 5, 0.3, 'past'); row('Ghost frames: bật không lỗi', gh.ok && st.ghost.on ? 'PASS' : 'FAIL', 'n=' + st.ghost.n + ' step=' + st.ghost.step); setGhost(false);
        try { hook(curFrame()); row('Hook: vẽ trục/gizmo/ghost/trail không lỗi', 'PASS', 'hook chạy xong'); } catch (e) { row('Hook: vẽ trục/gizmo/ghost/trail không lỗi', 'FAIL', e.message); }
        const sh = screenshot({ download: false }); row('Screenshot: trả về PNG dataURL thật', sh.ok && sh.url.indexOf('data:image/png') === 0 ? 'PASS' : 'FAIL', sh.ok ? (sh.bytes + ' ký tự') : sh.reason); }
      else row('Trajectory/Ghost/Screenshot: cần clip', 'INFO', 'chưa có clip', 'mở clip hoặc bấm "Tạo clip nghỉ 60f"');
      const f = focusSelected(); row('Focus: F tới xương đang chọn', f.ok ? 'PASS' : 'INFO', f.ok ? f.name : f.reason);
      focusAll(); row('Focus: toàn cảnh (frameAll) không lỗi', 'PASS', 'dist=' + VIEW.cam.dist.toFixed(2));
      /* Phase 01: analyzer / inspector / scene / camera */
      try { const rep = analyzeCharacter(sc);
        row('Import Analyzer: đếm đúng xương/mesh/clip', rep.ok && rep.counts.joints === sc.joints.length ? 'PASS' : 'FAIL', rep.ok ? rep.counts.joints + ' xương · ' + rep.counts.meshes + ' mesh · verdict ' + rep.verdict : rep.reason);
        row('Import Analyzer: tỉ lệ đầu/chân trong khoảng hợp lý', rep.ok && rep.proportions.headRatio > 0.05 && rep.proportions.headRatio < 0.35 ? 'PASS' : 'FAIL', rep.ok ? 'đầu ' + (rep.proportions.headRatio * 100).toFixed(0) + '% · chân ' + (rep.proportions.legRatio * 100).toFixed(0) + '%' : ''); }
      catch (e) { row('Import Analyzer', 'FAIL', e.message); }
      try { const ij = inspectJoint(selJoint());
        row('Inspector: thuộc tính xương chọn', ij.ok && ij.worldPosMm.length === 3 ? 'PASS' : 'FAIL', ij.ok ? ij.name + ' · dài ' + ij.boneLenMm + ' mm' : ij.reason);
        const tree = buildSceneTree();
        if (!tree.length) row('Hierarchy: cây scene có item + xương', 'INFO', 'viewport chưa có item', 'mở model để kiểm cây scene');
        else row('Hierarchy: cây scene có item + xương', tree[0].jointCount === sc.joints.length ? 'PASS' : 'FAIL', tree.length + ' item · ' + tree[0].jointCount + ' xương');
        const ci = getCameraInfo();
        row('Camera: getCameraInfo có eye + aspect', ci.eye && ci.aspect > 0 ? 'PASS' : 'FAIL', 'eye=[' + ci.eye.map(v => v.toFixed(2)).join(',') + '] · aspect ' + ci.aspect); }
      catch (e) { row('Inspector/Hierarchy/Camera', 'FAIL', e.message); }
    } finally { Object.assign(VIEW.cam, savedCam); VIEW.cam.tgt = savedCam.tgt.slice(); Object.assign(VIEW.opts, savedOpts); S.frame = savedFrame; setGhost(false); setOnion(false); }
    return { rows, pass: rows.filter(r => r.status === 'PASS').length, fail: rows.filter(r => r.status === 'FAIL').length };
  }

  const api = { state: () => JSON.parse(JSON.stringify({ ...st, _labels: undefined, _safeEl: undefined, _shortHandler: undefined })),
    setViewPreset, setProjection, camState, orbit, pan, zoom, focusSelected, focusAll, setLayout,
    setGrid, setGroundPlane, setWorldAxis, setSkeleton, setBoneNames, setJointViz, setShading, setXray,
    setGizmoMode, setGizmoSpace, setGizmoEnabled, gizmoAxesNow, gizmoOrigin, applyGizmoEdit, createRestClip,
    setSnapGrid, setSnapSurface, snapSurfacePoint,
    setGhost, setOnion, setTrajectory, trajectoryNow,
    setSafeFrame, updateSafeFrame, screenshot, installShortcuts, mount, selfCheck,
    SHORTCUTS, _hook: hook, _tool: gizmoTool,
    /* bổ sung Master Plan — Phase 01 / Part 02 */
    onEvent, offEvent, emit, eventLog, EVENT_TYPES,
    setFov, resetCamera, getCameraInfo, selectJoint,
    listItems, sceneStats, toggleItemVisible, removeItem, buildJointTree, buildSceneTree,
    analyzeCharacter, importReportText, inspectJoint, inspectItem,
    getViewportState, applyViewportState, rendererInfo,
    _pure: { camEye, viewDirOf, camViewMatrix, projector, rayAt, onPlane, orbitBy, panBy, zoomBy, setViewAngles, snapVal, snapVec, ghostFrames, safeRects, gizmoAxes, screenAxisDir, moveAlongAxis, rotateDelta, scaleFactor, trajPoints, speedColor, VIEWS } };
  return api;
})();
if (window.BVHAPP) window.BVHAPP.VIEWPORTPRO = VIEWPORTPRO;
/* ===================================================================================
   RENDERER_ADAPTER_SPEC — interface để thay renderer WebGL2 tự viết (08) bằng
   three r128 mà KHÔNG sửa 101/102 (Part 02: "có thể thay thế từng thuật toán
   mà không viết lại toàn bộ engine"). Renderer mới phải cung cấp đủ:
     init(canvas) · add(sc, {label, offset}) -> item {sc, W, offset, visible}
     remove(item) · clear() · pose(item, anim, frame) · poseW(item, W)
     draw(dprMax?) · drawWith({only, grid, overlays, skeleton, wire, flat, url, read, dpr})
     frameAll(onlyItem?) · focus(point, radius) · setView(name) · setTool(tool|null)
     project(point) -> {x, y, z, vis} · rayAt(sx, sy) -> {o, d} · onPlane(sx, sy, p0, normal)
     snapshot() -> dataURL PNG · eyeOf() · viewDir()
     cam {yaw, pitch, dist, tgt[3], fov, ortho}
     opts {skeleton, mesh, grid, xray, xrayAlpha, wire, flat, axes, jointDots, selJoint, selItem}
     overlay {lines, points, handles, big, depthLines, ground}
     canvas (phần tử <canvas>)
   Hiện tại: CHƯA CÓ renderer three — 08_render.js là bản duy nhất. Không được
   ghi "đã có three renderer" khi chưa viết + kiểm (node --check + trình duyệt
   thật + ảnh chụp đã xem) theo Acceptance 18.4.
   =================================================================================== */
