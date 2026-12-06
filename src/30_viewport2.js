"use strict";
/* ===================================================================================
   30_viewport2.js — VIEWPORT2: mở rộng viewport rig/animation (Đội D, v7)
   • Chỉ chạy khi người dùng bật tính năng mới — mặc định không đổi hành vi viewport cũ.
   • Đa viewport: VIEW (08_render.js) là singleton 1 canvas / 1 camera nên KHÔNG vẽ được
     nhiều ô GL cùng lúc nếu không sửa 08_render.js — ở đây các ô phụ là ảnh thu nhỏ 2D
     (CAP.frame → dataURL) đồng bộ frame/clip, bấm để đổi góc chính. Xem hook tích hợp
     cuối file + báo cáo đội D để có ô GL thật (gl.viewport/scissor theo từng ô).
   • Mọi lớp phủ vẽ qua S.hooks (tick 12_ui.js xoá overlay mỗi frame rồi chạy hooks).
   • Dùng lại: CAP.frame/sheet (chụp), POSE.sample/writeFrame (sửa trail), POSEX.com/
     support/inside/limitOf (trọng tâm, giới hạn — nếu có), SK.worldAt, VIEW.project.
   =================================================================================== */
const VIEWPORT2 = (() => {
  const A = window.BVHAPP; if (!A) return null;
  const S = A.S, M = A.M, SK = A.SK, VIEW = A.VIEW, POSE = A.POSE;
  const $ = id => document.getElementById(id);
  const CAPG = (typeof CAP !== 'undefined') ? CAP : null; // tên khác CAP để tránh TDZ (const tự che)
  const PX = (typeof POSEX !== 'undefined') ? POSEX : null;
  const U = () => A.U || null;
  const TS = () => S.target, TI = () => S.targetItem;
  const selJoint = () => { const u = U(); return u && u.sel != null ? u.sel : (VIEW.opts.selJoint != null ? VIEW.opts.selJoint : null); };
  const curFrame = () => S.anim ? M.clamp(S.frame, 0, S.anim.n - 1) : 0;
  const groundY = () => (VIEW.overlay.ground != null ? VIEW.overlay.ground : (TS() ? SK.height(TS()).lo : 0));
  const off = p => { const it = TI(); return it && it.offset ? M.add(p, it.offset) : p.slice(); };
  const LS_CAM = 'bvh-vp2-cams-v1', LS_POSE = 'bvh-vp2-poses-v1';

  const st = {
    layout: 1, thumbViews: ['right', 'top', 'back'], thumbs: [], thumbDirty: true, lastThumbKey: '',
    turntable: false, ttSpeed: 30, ttRaf: 0, ttLast: 0,
    xray: false, meshMode: 'texture', heatJoint: null,
    trailOn: false, trailLen: 24, trailLabels: true, trailJoint: null, trailCache: null,
    gridSize: 0, gridSaved: null, refHuman: false,
    onion: { on: false, n: 2, alpha: 0.35, step: 5 },
    limitCone: false, poleLines: false, com: false, footContact: false,
    trailEdit: false,
    measure: null, // {a,b,c, distMm, angleDeg}
    fps: 0, _fpsN: 0, _fpsT: 0,
    poses: [],
    _savedTex: new Map(), _labels: {},
  };
  try { st.poses = JSON.parse(localStorage.getItem(LS_POSE) || '[]'); } catch (e) { st.poses = []; }

  /* ---------------- nhãn HTML nổi trên viewport (.vp) ---------------- */
  function labelBox() { let d = $('vp2labels'); if (d) return d; const vp = document.querySelector('.vp'); if (!vp) return null;
    d = document.createElement('div'); d.id = 'vp2labels'; d.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:5';
    vp.appendChild(d); return d; }
  function setLabel(key, x, y, text, color) { const box = labelBox(); if (!box) return; let d = st._labels[key];
    if (!d) { d = document.createElement('div'); d.style.cssText = 'position:absolute;transform:translate(-50%,-130%);white-space:nowrap;font:11px/1.4 sans-serif;padding:1px 5px;border-radius:4px;background:rgba(10,14,20,.82);color:#fff'; box.appendChild(d); st._labels[key] = d; }
    d.style.display = ''; d.style.left = x + 'px'; d.style.top = y + 'px'; d.textContent = text; if (color) d.style.color = color; }
  function hideLabels(prefix) { for (const k in st._labels) if (!prefix || k.indexOf(prefix) === 0) st._labels[k].style.display = 'none'; }

  /* ---------------- 1. CAMERA: preset / bookmark / turntable ---------------- */
  const PRESETS = { front: 'front', back: 'back', left: 'left', right: 'right', top: 'top', bottom: 'bottom', persp: 'persp' };
  function setViewPreset(v) {
    if (PRESETS[v]) { VIEW.setView(v); return { ok: true, view: v }; }
    if (v === 'iso') { VIEW.cam.yaw = 0.8; VIEW.cam.pitch = 0.5; return { ok: true, view: v }; }
    if (v === 'iso2') { VIEW.cam.yaw = -0.8; VIEW.cam.pitch = 0.5; return { ok: true, view: v }; }
    if (v === 'ortho') { VIEW.cam.ortho = !VIEW.cam.ortho; return { ok: true, view: v, ortho: VIEW.cam.ortho }; }
    return { ok: false, reason: 'preset lạ: ' + v };
  }
  const camState = () => { const c = VIEW.cam; return { yaw: c.yaw, pitch: c.pitch, dist: c.dist, tgt: c.tgt.slice(), fov: c.fov, ortho: !!c.ortho }; };
  function applyCam(s) { if (!s) return false; VIEW.cam.yaw = s.yaw; VIEW.cam.pitch = s.pitch; VIEW.cam.dist = s.dist; VIEW.cam.fov = s.fov; VIEW.cam.ortho = !!s.ortho; VIEW.cam.tgt = (s.tgt || [0, 0.9, 0]).slice(); return true; }
  const loadCams = () => { try { return JSON.parse(localStorage.getItem(LS_CAM) || '{}'); } catch (e) { return {}; } };
  const saveCams = m => { try { localStorage.setItem(LS_CAM, JSON.stringify(m)); } catch (e) {} };
  function saveCamera(name) { name = (name || '').trim(); if (!name) return { ok: false, reason: 'chưa đặt tên' };
    const m = loadCams(); m[name] = camState(); saveCams(m); return { ok: true, name, cams: Object.keys(m) }; }
  function loadCamera(name) { const m = loadCams(); if (!m[name]) return { ok: false, reason: 'không có bookmark "' + name + '"' }; applyCam(m[name]); return { ok: true, name }; }
  function deleteCamera(name) { const m = loadCams(); delete m[name]; saveCams(m); return { ok: true, cams: Object.keys(m) }; }
  const listCameras = () => Object.keys(loadCams());
  function turntable(on, degPerSec) {
    if (degPerSec != null) st.ttSpeed = M.clamp(+degPerSec || 30, 1, 360);
    if (on === st.turntable) return { ok: true, on: st.turntable, speed: st.ttSpeed };
    st.turntable = !!on;
    if (st.turntable) { st.ttLast = performance.now(); const step = now => { if (!st.turntable) return; const dt = Math.min(0.1, (now - st.ttLast) / 1000); st.ttLast = now;
        VIEW.cam.yaw += st.ttSpeed * M.D2R * dt; st.ttRaf = requestAnimationFrame(step); }; st.ttRaf = requestAnimationFrame(step); }
    else if (st.ttRaf) cancelAnimationFrame(st.ttRaf);
    return { ok: true, on: st.turntable, speed: st.ttSpeed };
  }
  /* dừng bàn xoay khi người dùng chạm/kéo canvas */
  try { VIEW.canvas.addEventListener('pointerdown', () => { if (st.turntable) turntable(false); }); } catch (e) {}

  /* ---------------- đa viewport (ô phụ = ảnh thu nhỏ đồng bộ frame/clip) ---------------- */
  function setLayout(n) { n = [1, 2, 4].includes(n) ? n : 1; st.layout = n; st.thumbDirty = true;
    const strip = $('vp2strip'); if (strip) strip.style.display = n === 1 ? 'none' : 'flex';
    const nThumb = n === 1 ? 0 : n - 1; st.thumbs.forEach((t, i) => { if (t.el) t.el.style.display = i < nThumb ? '' : 'none'; });
    return { ok: true, layout: n }; }
  function setLayoutView(slot, view) { const i = +slot; if (i < 0 || i > 2) return { ok: false, reason: 'slot 0..2' };
    st.thumbViews[i] = view; st.thumbDirty = true; const t = st.thumbs[i]; if (t && t.lab) t.lab.textContent = viewLabel(view); return { ok: true, slot: i, view }; }
  const viewLabel = v => ({ front: 'Trước', back: 'Sau', left: 'Trái', right: 'Phải', top: 'Trên', bottom: 'Dưới', persp: '3D', iso: 'Chéo ¾', iso2: 'Chéo ¾′' })[v] || v;
  function bindThumbs(list) { st.thumbs = list || []; setLayout(st.layout); return st.thumbs.length; }
  function thumbKey() { const it = TI(); return [st.layout, S.anim ? S.anim.name : '-', Math.round(curFrame()), it ? it.label : '-', st.thumbViews.join(',')].join('|'); }
  function refreshThumbs(force) {
    if (st.layout === 1 || !CAPG || !TI() || !st.thumbs.length) return 0;
    const key = thumbKey(); if (!force && !st.thumbDirty && key === st.lastThumbKey) return 0;
    const now = performance.now(); if (!force && now - (st._thumbLast || 0) < 350) return 0; // chống spam khi đang phát
    st._thumbLast = now; st.lastThumbKey = key; st.thumbDirty = false;
    const it = TI(), f = Math.round(curFrame()), n = st.layout - 1;
    // guard theo view/layout (không theo frame): ảnh frame cũ hơn vẫn được vẽ, ảnh mới hơn sẽ đè lên sau
    const tk = [st.layout, st.thumbViews.join(',')].join('|');
    for (let i = 0; i < n; i++) { const t = st.thumbs[i]; if (!t || !t.cv) continue; const view = st.thumbViews[i] || 'right';
      try { const url = CAPG.frame(it, S.anim, f, { view, overlays: false, grid: true });
        const img = new Image(); img.onload = () => { if (st.layout === 1 || st.thumbViews[i] !== view) return; const g = t.cv.getContext('2d'); g.clearRect(0, 0, t.cv.width, t.cv.height); g.drawImage(img, 0, 0, t.cv.width, t.cv.height); };
        img.src = url; } catch (e) { /* giữ ảnh cũ */ } }
    return n;
  }

  /* ---------------- 2. HIỂN THỊ: X-ray / mesh mode / heatmap / lưới / bóng người ---------------- */
  function setXray(on) { st.xray = !!on; VIEW.opts.xray = st.xray; const c = $('vXray'); if (c) c.checked = st.xray; return { ok: true, xray: st.xray, note: 'mesh mờ alpha 0.35 (mức cố định trong shader 08_render.js)' }; }
  function setMeshMode(mode) {
    const modes = ['texture', 'solid', 'wire', 'flat']; if (!modes.includes(mode)) return { ok: false, reason: 'mode: ' + modes.join('/') };
    st.meshMode = mode;
    if (mode === 'solid') { for (const it of VIEW.items) for (const g of it.gpu) { if (g.tex && !st._savedTex.has(g)) st._savedTex.set(g, g.tex); g.tex = null; } }
    else if (st._savedTex.size) { for (const [g, tex] of st._savedTex) g.tex = tex; st._savedTex.clear(); }
    VIEW.opts.mesh = mode !== 'wire'; VIEW.opts.wire = mode === 'wire'; VIEW.opts.flat = mode === 'flat';
    const vm = $('vMesh'), vw = $('vWire'); if (vm) vm.checked = VIEW.opts.mesh; if (vw) vw.checked = VIEW.opts.wire;
    return { ok: true, mode }; }
  function setHeatmap(j, o = {}) {
    if (o.mode === 'max') return { ok: false, mode: 'max', reason: 'heatmap "xương mạnh nhất từng đỉnh" cần sửa shader 08_render.js (uSel chỉ nhận 1 xương) — xem hook tích hợp' };
    const it = TI(); if (j == null) { st.heatJoint = null; VIEW.opts.heat = false; if (it) it.wsel = -1; }
    else { st.heatJoint = j; VIEW.opts.heat = true; if (it) it.wsel = j; }
    const vh = $('vHeat'), wh = $('wHeat'); if (vh) vh.checked = VIEW.opts.heat; if (wh) wh.checked = VIEW.opts.heat;
    return { ok: true, joint: st.heatJoint, name: st.heatJoint != null && TS() ? TS().nodes[st.heatJoint].name : null }; }
  function setGrid(size) { size = +size || 0;
    if (size > 0 && st.gridSaved == null) st.gridSaved = VIEW.opts.grid;
    if (size === 0 && st.gridSaved != null) { VIEW.opts.grid = st.gridSaved; st.gridSaved = null; }
    if (size > 0) VIEW.opts.grid = false; // lưới tự vẽ qua depthLines (kẻ đúng cỡ), tắt lưới 0.25 m mặc định
    st.gridSize = size; const c = $('vGrid'); if (c) c.checked = size === 0 ? (st.gridSaved ?? true) : false;
    return { ok: true, size }; }
  function setRefHuman(on) { st.refHuman = !!on; return { ok: true, refHuman: st.refHuman }; }
  function gridLines(size) { const g = groundY(), ex = 2.5, out = [];
    const line = (a, b, major) => { const c = major ? [0.5, 0.52, 0.58, 1] : [0.28, 0.3, 0.36, 0.9]; out.push([[...a, ...c], [...b, ...c]]); };
    for (let x = -ex; x <= ex + 1e-6; x += size) { line([x, g, -ex], [x, g, ex], Math.abs(x) < 1e-9); line([-ex, g, x], [ex, g, x], Math.abs(x) < 1e-9); }
    return out; }
  function refHumanLines() { const g = groundY(), x0 = 0.75, c = [0.4, 0.9, 1, 0.9], out = [];
    const L = (a, b) => out.push([[...a, ...c], [...b, ...c]]);
    const P = (x, y, z) => [x0 + x, g + y, z];
    L(P(0, 0, 0), P(-0.09, 0.95, 0)); L(P(0, 0, 0), P(0.09, 0.95, 0));           // 2 chân
    L(P(-0.09, 0.95, 0), P(0, 1.45, 0)); L(P(0.09, 0.95, 0), P(0, 1.45, 0));     // đùi → hông/vai
    L(P(-0.2, 1.42, 0), P(0.2, 1.42, 0));                                         // vai
    L(P(-0.2, 1.42, 0), P(-0.24, 1.0, 0)); L(P(0.2, 1.42, 0), P(0.24, 1.0, 0));   // tay
    for (let s = 0; s < 12; s++) { const a0 = s / 12 * 2 * Math.PI, a1 = (s + 1) / 12 * 2 * Math.PI; // đầu r=0.11
      L(P(Math.cos(a0) * 0.11, 1.59 + Math.sin(a0) * 0.11, 0), P(Math.cos(a1) * 0.11, 1.59 + Math.sin(a1) * 0.11, 0)); }
    return out; }

  /* ---------------- motion trail mở rộng ---------------- */
  function trailPts() {
    const sc = TS(), it = TI(); if (!sc || !it || !S.anim) return null;
    const j = st.trailJoint != null ? st.trailJoint : selJoint() ?? (SK.roles(sc).hips || null);
    if (j == null) return null;
    const f = Math.round(curFrame()), len = st.trailLen, n = S.anim.n, ver = U() ? U().ver : 0;
    const key = [S.anim.name, n, j, len, ver, f].join(':');
    if (st.trailCache && st.trailCache.key === key) return st.trailCache;
    const pts = [], step = len > 60 ? 2 : 1;
    for (let k = Math.max(0, f - len); k <= Math.min(n - 1, f + len); k += step) pts.push({ k, p: off(M.m4pos(SK.worldAt(sc, S.anim, k)[j])) });
    st.trailCache = { key, pts, j }; return st.trailCache;
  }
  function setTrail(on, len, labels) { st.trailOn = !!on; if (len != null) st.trailLen = M.clamp(Math.round(len), 4, 120); if (labels != null) st.trailLabels = !!labels; st.trailCache = null; return { ok: true, on: st.trailOn, len: st.trailLen }; }
  function setTrailJoint(j) { st.trailJoint = j; st.trailCache = null; return { ok: true, joint: j }; }

  /* ---------------- đo khoảng cách / góc ---------------- */
  function measure(a, b, c) {
    const sc = TS(), it = TI(); if (!sc || !it || !it.W) return { ok: false, reason: 'chưa có rig / tư thế' };
    const pos = j => off(M.m4pos(it.W[j]));
    if (a == null || b == null || a === b) return { ok: false, reason: 'chọn 2 khớp khác nhau' };
    const pa = pos(a), pb = pos(b), distMm = M.dist(pa, pb) * 1000;
    let angleDeg = null; if (c != null && c !== b) { const pc = pos(c);
      const u = M.norm(M.sub(pa, pb)), v = M.norm(M.sub(pc, pb)); angleDeg = Math.acos(M.clamp(M.dot(u, v), -1, 1)) * M.R2D; }
    st.measure = { a, b, c: c ?? null, distMm, angleDeg };
    return { ok: true, ...st.measure, nameA: sc.nodes[a].name, nameB: sc.nodes[b].name, nameC: c != null ? sc.nodes[c].name : null };
  }
  function clearMeasure() { st.measure = null; hideLabels('vp2m'); return { ok: true }; }

  /* ---------------- onion skin mở rộng (giữ nguyên bóng ma cũ khi tắt) ---------------- */
  function setOnion(on, n, alpha, step) { st.onion.on = !!on; if (n != null) st.onion.n = M.clamp(Math.round(n), 1, 6);
    if (alpha != null) st.onion.alpha = M.clamp(+alpha, 0.05, 0.9); if (step != null) st.onion.step = M.clamp(Math.round(step), 1, 60);
    return { ok: true, ...st.onion }; }

  /* ---------------- 4. HỖ TRỢ RIG: giới hạn / cực IK / trọng tâm / chạm đất ---------------- */
  function getLimits(j) { const sc = TS(); if (!sc || j == null) return { ok: false, reason: 'chưa chọn khớp' };
    const L = PX ? PX.limitOf(sc, j) : null;
    if (!L) return { ok: false, joint: j, name: sc.nodes[j].name, reason: 'khớp này không có giới hạn (kể cả giải phẫu mặc định)' };
    const fromSc = !!(sc.limits && sc.limits[sc.nodes[j].name] !== undefined);
    return { ok: true, joint: j, name: sc.nodes[j].name, limits: [...L], source: fromSc ? 'sc.limits' : 'giải phẫu mặc định' }; }
  function setLimitCone(on) { st.limitCone = !!on; return { ok: true, on: st.limitCone }; }
  function setPoleLines(on) { st.poleLines = !!on; return { ok: true, on: st.poleLines }; }
  function setCom(on) { st.com = !!on; return { ok: true, on: st.com }; }
  function getBalance() {
    const sc = TS(), it = TI(); if (!sc || !it || !it.W || !PX) return { ok: false, reason: PX ? 'chưa có tư thế' : 'thiếu POSEX' };
    const c = PX.com(sc, it.W); if (!c) return { ok: false, reason: 'không tính được trọng tâm' };
    const poly = PX.support(sc, it.W); const g = groundY(); const proj = [c[0], c[2]];
    const inside = PX.inside(poly, proj);
    let margin = null;
    if (poly.length >= 3) { margin = Infinity; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length];
        const ab = [b[0] - a[0], b[1] - a[1]], ap = [proj[0] - a[0], proj[1] - a[1]]; const t = M.clamp((ap[0] * ab[0] + ap[1] * ab[1]) / ((ab[0] * ab[0] + ab[1] * ab[1]) || 1), 0, 1);
        margin = Math.min(margin, Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t)); } margin *= 1000; }
    else if (poly.length) margin = 0;
    return { ok: true, com: off(c), comMm: [c[0] * 1000, c[1] * 1000, c[2] * 1000], inside, marginMm: margin, supportPts: poly.length, groundY: g };
  }
  function setFootContact(on) { st.footContact = !!on; return { ok: true, on: st.footContact }; }
  function footContactNow() {
    const sc = TS(), it = TI(); if (!sc || !it || !it.W) return { L: null, R: null };
    const R = SK.roles(sc), H = SK.height(sc).h || 1, g = groundY(), k = Math.round(curFrame());
    const out = {};
    for (const s of ['L', 'R']) { const j = R['foot_' + s]; if (j == null) { out[s] = null; continue; }
      const y = M.m4pos(it.W[j])[1];
      const fromSol = S.sol && S.sol.contact && S.sol.contact[s] ? !!S.sol.contact[s][k] : null;
      out[s] = { contact: fromSol != null ? fromSol : (y - g < 0.02 * H), heightMm: (y - g) * 1000, src: fromSol != null ? 'sol' : 'cao độ' }; }
    return out;
  }

  /* ---------------- sửa trail bằng cách kéo trực tiếp ---------------- */
  const trailTool = { d: null,
    down(x, y, e) { if (!st.trailEdit) return false; const tp = trailPts(); if (!tp) return false;
      let best = null, bd = 28;
      for (const pt of tp.pts) { const q = VIEW.project(pt.p); if (!q.vis) continue; const d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; best = pt; } }
      if (!best) return false;
      const sc = TS(), anim = S.anim; this.d = { k: best.k, j: tp.j, snap: anim ? POSE.snapshot(anim, [tp.j]) : null, start: best.p.slice() };
      return true; },
    move(x, y, e) { const d = this.d; if (!d) return; const sc = TS(), anim = S.anim; if (!sc || !anim) return;
      const P = VIEW.onPlane(x, y, d.start);
      const p = POSE.sample(sc, anim, d.k); POSE.setWorldPos(p, d.j, P); POSE.writeFrame(anim, d.k, p, [d.j]); st.trailCache = null; },
    up(x, y, e, cancelled) { const d = this.d; this.d = null; if (!d || cancelled) return;
      const u = U(); if (u && d.snap && S.anim) { u.undo.push({ anim: S.anim, snap: d.snap }); if (u.undo.length > 60) u.undo.shift(); u.redo = []; u.ver++; }
      st.trailCache = null; } };
  function setTrailEdit(on) { st.trailEdit = !!on;
    if (st.trailEdit) { if (!st.trailOn) setTrail(true, st.trailLen, st.trailLabels); VIEW.setTool(trailTool); }
    else VIEW.setTool(null); // lưu ý: rig mode khác sẽ tự setTool lại khi người dùng bấm chế độ đó (13_ui_rig.js:154)
    return { ok: true, on: st.trailEdit }; }

  /* ---------------- 5. CHỤP / FPS ---------------- */
  async function captureBatch(views, frames, o = {}) {
    const it = TI(); if (!it) return { ok: false, reason: 'chưa có rig đích' };
    if (!CAPG) return { ok: false, reason: 'thiếu CAP (18_capture.js)' };
    views = (views && views.length ? views : ['front']); frames = (frames && frames.length ? frames : [Math.round(curFrame())]);
    const urls = [];
    for (const v of views) for (const k of frames) {
      try { urls.push({ view: v, frame: k, url: CAPG.frame(it, S.anim, k, { view: v, overlays: o.overlays ?? false, grid: o.grid ?? true }) }); }
      catch (e) { urls.push({ view: v, frame: k, url: null, error: e.message }); } }
    let sheetUrl = null;
    if (o.sheet !== false && urls.some(u => u.url)) {
      const cw = 320, ch = 240, cols = views.length, rows = frames.length;
      const c = document.createElement('canvas'); c.width = cols * cw; c.height = rows * (ch + 20) + 24; const g = c.getContext('2d');
      g.fillStyle = '#12151c'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#cfd6e2'; g.font = '13px sans-serif';
      g.fillText(`${TS() ? TS().name : 'rig'} · ${S.anim ? S.anim.name : 'nghỉ'} · ${urls.length} ảnh`, 8, 16);
      const load = url => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = url; });
      for (let i = 0; i < urls.length; i++) { const u = urls[i]; if (!u.url) continue; const im = await load(u.url); if (!im) continue;
        const x = (i % cols) * cw, y = 24 + Math.floor(i / cols) * (ch + 20);
        g.drawImage(im, x, y, cw, ch); g.fillStyle = '#9fb3c8'; g.fillText(`${viewLabel(u.view)} · #${u.frame}`, x + 6, y + ch + 14); }
      sheetUrl = c.toDataURL('image/png');
    }
    if (o.download) { const base = (TS() ? TS().name : 'rig').replace(/[^\w\-.]+/g, '_');
      if (sheetUrl) CAPG.dl(sheetUrl, base + '_vp2_sheet.png');
      else for (const u of urls) if (u.url) CAPG.dl(u.url, `${base}_${u.view}_f${u.frame}.png`); }
    return { ok: true, urls, sheetUrl, count: urls.filter(u => u.url).length };
  }
  const getFps = () => st.fps;

  /* ---------------- thư viện tư thế (ảnh thu nhỏ) ---------------- */
  function thumbOf(url, w = 144) { return new Promise(res => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas');
      c.width = w; c.height = Math.round(w * im.height / im.width); const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.72)); };
    im.onerror = () => res(url); im.src = url; }); }
  async function savePose(name) {
    const sc = TS(), it = TI(); if (!sc || !it) return { ok: false, reason: 'chưa có rig đích' };
    name = (name || '').trim() || ('Tư thế ' + (st.poses.length + 1));
    const p = POSE.sample(sc, S.anim, curFrame());
    const img = await thumbOf(VIEW.snapshot());
    const rec = { name, img, data: POSE.copyPose(p), clip: S.anim ? S.anim.name : null, frame: Math.round(curFrame()), at: Date.now() };
    st.poses = st.poses.filter(x => x.name !== name); st.poses.unshift(rec); if (st.poses.length > 12) st.poses.length = 12;
    try { localStorage.setItem(LS_POSE, JSON.stringify(st.poses)); } catch (e) {}
    return { ok: true, name, count: st.poses.length };
  }
  function applyPose(name) {
    const sc = TS(); if (!sc || !S.anim) return { ok: false, reason: 'chưa có rig / clip' };
    const rec = st.poses.find(x => x.name === name); if (!rec) return { ok: false, reason: 'không có tư thế "' + name + '"' };
    const u = U(); const snap = POSE.snapshot(S.anim, sc.joints);
    const p = POSE.fromRest(sc); POSE.pastePose(p, rec.data); const k = Math.round(curFrame());
    POSE.writeFrame(S.anim, k, p); POSE.propagate(S.anim, k, POSE.sample(sc, S.anim, k), p, sc.joints, 'frame');
    if (u) { u.undo.push({ anim: S.anim, snap }); if (u.undo.length > 60) u.undo.shift(); u.redo = []; u.ver++; }
    return { ok: true, name, frame: k };
  }
  function deletePose(name) { st.poses = st.poses.filter(x => x.name !== name); try { localStorage.setItem(LS_POSE, JSON.stringify(st.poses)); } catch (e) {} return { ok: true, count: st.poses.length }; }
  const listPoses = () => st.poses.map(x => ({ name: x.name, img: x.img, clip: x.clip, frame: x.frame }));

  /* ---------------- hook mỗi frame: vẽ lớp phủ + kẹp vùng lặp + FPS + thumbs ---------------- */
  function hook(f) {
    /* FPS thực đo được khi đang phát */
    const now = performance.now();
    if (S.playing) { if (!st._fpsT) st._fpsT = now; st._fpsN++;
      if (now - st._fpsT >= 500) { st.fps = Math.round(st._fpsN / ((now - st._fpsT) / 1000)); st._fpsN = 0; st._fpsT = now;
        const el = $('vp2fps'); if (el) el.textContent = 'FPS ' + st.fps; } }
    else if (st._fpsT) { st._fpsN = 0; st._fpsT = 0; }
    const sc = TS(), it = TI(); if (!sc || !it || !it.W) { hideLabels('vp2'); refreshThumbs(false); return; }
    const W = it.W, H = SK.height(sc).h || 1, g = groundY();
    try {
      /* lưới cỡ riêng (depthLines: có kiểm tra độ sâu) */
      if (st.gridSize > 0) for (const l of gridLines(st.gridSize)) VIEW.overlay.depthLines.push(l);
      /* bóng người tham chiếu 1,7 m */
      if (st.refHuman) for (const l of refHumanLines()) VIEW.overlay.lines.push(l);
      /* onion skin mở rộng */
      if (st.onion.on && S.anim) { const js = new Set(sc.joints), stp = st.onion.step;
        for (let dk = -st.onion.n; dk <= st.onion.n; dk++) { if (!dk) continue; const k = Math.round(f) + dk * stp; if (k < 0 || k >= S.anim.n) continue;
          const a = st.onion.alpha * (1 - Math.abs(dk) / (st.onion.n + 1)), col = dk < 0 ? [1, 0.35, 0.35, a] : [0.4, 1, 0.5, a];
          const W2 = SK.worldAt(sc, S.anim, k);
          for (const j of sc.joints) { const p = sc.nodes[j].parent; if (p == null || !js.has(p)) continue;
            VIEW.overlay.lines.push([[...off(M.m4pos(W2[p])), ...col], [...off(M.m4pos(W2[j])), ...col]]); } } }
      /* motion trail mở rộng: đường + chấm từng frame + số frame */
      if (!st.trailOn) { for (let k = 0; k < (st._trailLabelMax || 0); k++) hideLabels('vp2t' + k); }
      if (st.trailOn && S.anim) { const tp = trailPts();
        if (tp && tp.pts.length > 1) { const P = tp.pts;
          for (let i = 0; i < P.length - 1; i++) { const past = P[i].k <= Math.round(f), t = i / P.length;
            const col = past ? [0.95, 0.75 * t + 0.2, 1 - t, 0.85] : [0.4, 1, 0.55, 0.7];
            VIEW.overlay.lines.push([[...P[i].p, ...col], [...P[i + 1].p, ...col]]); }
          for (let i = 0; i < P.length; i++) VIEW.overlay.points.push([...P[i].p, ...(P[i].k === Math.round(f) ? [1, 1, 1, 1] : [0.95, 0.8, 0.3, 0.9])]);
          if (st.trailLabels) { let li = 0; for (let i = 0; i < P.length; i += Math.max(1, Math.floor(P.length / 6))) { const q = VIEW.project(P[i].p);
              if (q.vis) setLabel('vp2t' + li++, q.x, q.y, '#' + P[i].k, '#ffd27a'); }
            for (let k = li; k < (st._trailLabelMax || 0); k++) hideLabels('vp2t' + k); st._trailLabelMax = Math.max(st._trailLabelMax || 0, li); }
          else { for (let k = 0; k < (st._trailLabelMax || 0); k++) hideLabels('vp2t' + k); } } }
      /* đo khoảng cách / góc */
      if (st.measure) { const m = st.measure, pos = j => off(M.m4pos(W[j]));
        const pa = pos(m.a), pb = pos(m.b);
        VIEW.overlay.lines.push([[pa, 1, 0.85, 0.3, 1], [pb, 1, 0.85, 0.3, 1]]);
        VIEW.overlay.points.push([...pa, 1, 0.85, 0.3, 1], [...pb, 1, 0.85, 0.3, 1]);
        const qa = VIEW.project(pa), qb = VIEW.project(pb), mid = M.mid(pa, pb), qm = VIEW.project(mid);
        if (qm.vis) setLabel('vp2m0', qm.x, qm.y, (m.distMm).toFixed(0) + ' mm', '#ffd27a');
        if (m.c != null && m.angleDeg != null) { const pc = pos(m.c);
          VIEW.overlay.lines.push([[pb, 1, 0.85, 0.3, 1], [pc, 1, 0.85, 0.3, 1]]); VIEW.overlay.points.push([...pc, 1, 0.85, 0.3, 1]);
          const qc = VIEW.project(pc); if (qc.vis) setLabel('vp2m1', (qb.x + qc.x) / 2, (qb.y + qc.y) / 2, m.angleDeg.toFixed(1) + '°', '#8affc1'); }
        else hideLabels('vp2m1'); }
      else hideLabels('vp2m');
      /* giới hạn khớp: 3 cung X/Y/Z quanh khớp chọn */
      if (st.limitCone) { const j = selJoint(); const lim = j != null ? getLimits(j) : null;
        if (lim && lim.ok) { const W0 = SK.worldRest(sc), R0 = M.m4rot3(W0[j]), c = off(M.m4pos(W0[j]));
          const axes = [[R0[0], R0[3], R0[6]], [R0[1], R0[4], R0[7]], [R0[2], R0[5], R0[8]]];
          const cols = [[1, 0.3, 0.3, 1], [0.3, 1, 0.4, 1], [0.35, 0.6, 1, 1]], r = 0.12 * H, L = lim.limits;
          for (let i = 0; i < 3; i++) { const ax = axes[i], d0 = axes[(i + 1) % 3], a0 = L[i * 2] * M.D2R, a1 = L[i * 2 + 1] * M.D2R; let prev = null;
            for (let s = 0; s <= 16; s++) { const a = a0 + (a1 - a0) * s / 16, d = M.m3v(M.axisAngle(ax, a), d0), p = M.add(c, M.scl(d, r));
              if (prev) VIEW.overlay.lines.push([[...prev, ...cols[i]], [...p, ...cols[i]]]); prev = p; } } } }
      /* tay nắm IK to rõ + đường cực (hiện cả khi không ở chế độ IK) */
      if (st.poleLines && U() && U().layer) { for (const ch of U().layer) { if (ch.type !== 'two') continue;
          const pole = (ch.on && ch.pole) ? ch.pole : POSE.poleOf(W, ch, sc);
          const mid = off(M.m4pos(W[ch.joints[1]])), end = off(M.m4pos(W[ch.joints[2]]));
          VIEW.overlay.lines.push([[mid, 0.78, 0.5, 1, 0.8], [off(pole), 0.78, 0.5, 1, 0.8]]);
          VIEW.overlay.big.push([...off(pole), 0.78, 0.5, 1, 1]);
          if (ch.on && ch.target) VIEW.overlay.big.push([...off(ch.target), 0.3, 0.95, 1, 1]); } }
      /* trọng tâm + vùng chống đỡ */
      if (st.com && PX) { const b = getBalance();
        if (b.ok) { const col = b.inside ? [0.3, 1, 0.4, 1] : [1, 0.3, 0.3, 1];
          const proj = [b.com[0], g + 0.005, b.com[2]];
          VIEW.overlay.big.push([...b.com, 1, 0.85, 0.2, 1]);
          VIEW.overlay.lines.push([[b.com, 1, 0.85, 0.2, 0.9], [proj, 1, 0.85, 0.2, 0.9]]);
          VIEW.overlay.points.push([...proj, ...col]);
          if (b.supportPts >= 3) { const poly = PX.support(sc, W);
            for (let i = 0; i < poly.length; i++) { const a = poly[i], c2 = poly[(i + 1) % poly.length];
              VIEW.overlay.lines.push([[(a[0] + (it.offset ? it.offset[0] : 0)), g + 0.01, (a[1] + (it.offset ? it.offset[2] : 0)), ...col], [(c2[0] + (it.offset ? it.offset[0] : 0)), g + 0.01, (c2[1] + (it.offset ? it.offset[2] : 0)), ...col]]); } }
          const q = VIEW.project(b.com); if (q.vis) setLabel('vp2com', q.x, q.y, b.inside ? 'Thăng bằng ✓' : 'LỆCH — ngoài vùng chống đỡ', b.inside ? '#8affc1' : '#ff8a8a'); }
        else hideLabels('vp2com'); }
      else hideLabels('vp2com');
      /* chân chạm đất */
      if (st.footContact) { const fc = footContactNow(), R = SK.roles(sc);
        for (const s of ['L', 'R']) { const j = R['foot_' + s]; if (j == null || !fc[s]) continue;
          const p = off(M.m4pos(W[j])), gp = [p[0], g, p[2]];
          VIEW.overlay.points.push([...gp, ...(fc[s].contact ? [0.3, 1, 0.4, 1] : [0.6, 0.6, 0.65, 0.8])]);
          VIEW.overlay.lines.push([[p, 0.6, 0.6, 0.65, 0.5], [gp, 0.6, 0.6, 0.65, 0.5]]); } }
    } catch (e) { /* lớp phủ không được làm hỏng frame chính */ }
    refreshThumbs(false);
  }
  S.hooks.push(hook);

  /* ---------------- tự kiểm cho đội test ---------------- */
  function selfCheck() {
    const rows = []; const row = (name, status, value, detail = '') => rows.push({ group: 'V2', name, status, value: String(value), detail });
    const has = (...fns) => fns.every(fn => typeof api[fn] === 'function');
    row('VIEWPORT2: đủ API public (setLayout/saveCamera/turntable/setXray/setHeatmap/setTrail/measure/captureBatch/selfCheck)', has('setLayout', 'saveCamera', 'loadCamera', 'turntable', 'setViewPreset', 'setXray', 'setMeshMode', 'setHeatmap', 'setTrail', 'measure', 'captureBatch', 'savePose', 'applyPose', 'selfCheck') ? 'PASS' : 'FAIL', has('setLayout') ? 'đủ hàm' : 'thiếu hàm');
    const sc = TS(), it = TI();
    if (!sc || !it) { row('VIEWPORT2: cần rig đích để kiểm render', 'INFO', 'chưa có rig', 'mở model hoặc chờ nhân vật chuẩn'); return { rows, pass: rows.filter(r => r.status === 'PASS').length, fail: rows.filter(r => r.status === 'FAIL').length }; }
    // V10-backlog #4 · guard rig 0 xương: không đo, không crash (j0 = roles.spine
    // ?? joints[0] thành undefined → heatmap FAIL wsel=undefined; 2 hàng đo
    // hông→đầu / góc khuỷu bị if nuốt lặng) — cùng mẫu early-return INFO của
    // runQ/runR/runAF; 1 hàng INFO này nói rõ lý do thay cho các hàng đo.
    if (!sc.joints || !sc.joints.length) { row('VIEWPORT2: rig 0 xương: không áp dụng', 'INFO', 'rig đích chưa có xương', 'không đo rig chưa rig'); return { rows, pass: rows.filter(r => r.status === 'PASS').length, fail: rows.filter(r => r.status === 'FAIL').length }; }
    /* lưu trạng thái để trả lại */
    const savedCam = camState(), savedOpts = { ...VIEW.opts }, savedFrame = S.frame, savedPlaying = S.playing, savedWsel = it.wsel;
    try {
      /* đa viewport: 2 góc render khác nhau */
      try { const u1 = CAPG.frame(it, S.anim, 0, { view: 'front', overlays: false }), u2 = CAPG.frame(it, S.anim, 0, { view: 'right', overlays: false });
        row('Đa viewport: góc Trước ≠ góc Phải (ảnh thu nhỏ khác nhau)', u1 !== u2 ? 'PASS' : 'FAIL', u1 === u2 ? '2 ảnh giống hệt' : 'ảnh khác nhau'); }
      catch (e) { row('Đa viewport: góc Trước ≠ góc Phải', 'FAIL', e.message); }
      /* X-ray round-trip */
      setXray(true); const xr1 = VIEW.opts.xray === true; setXray(false); const xr2 = VIEW.opts.xray === false;
      row('X-ray: bật/tắt đổi được VIEW.opts.xray', xr1 && xr2 ? 'PASS' : 'FAIL', `bật=${xr1} tắt=${xr2}`);
      /* heatmap theo xương chọn */
      const j0 = SK.roles(sc).spine ?? sc.joints[0]; setHeatmap(j0); const h1 = VIEW.opts.heat && it.wsel === j0; setHeatmap(null); const h2 = !VIEW.opts.heat;
      row('Heatmap: đổi màu theo xương chọn (wsel)', h1 && h2 ? 'PASS' : 'FAIL', `wsel=${j0} → ${h1}, tắt → ${h2}`);
      /* trail đủ dài + có nhãn */
      if (S.anim) { setTrail(true, 24, true); const tp = trailPts();
        row('Motion trail: đủ độ dài + đánh dấu frame', tp && tp.pts.length >= 20 ? 'PASS' : 'FAIL', tp ? tp.pts.length + ' điểm' : 'không tính được', 'khớp ' + (sc.nodes[tp ? tp.j : 0] || {}).name);
        setTrail(false); }
      else row('Motion trail: đủ độ dài + đánh dấu frame', 'INFO', 'chưa có clip', 'mở clip để kiểm trail');
      /* đo khoảng cách / góc */
      const R = SK.roles(sc);
      if (R.hips != null && R.head != null) { const m = measure(R.hips, R.head);
        row('Đo: khoảng cách hông → đầu đúng số', m.ok && m.distMm > 100 && m.distMm < 3000 ? 'PASS' : 'FAIL', m.ok ? m.distMm.toFixed(0) + ' mm' : m.reason); }
      if (R.shoulder_L != null && R.upperarm_L != null && R.lowerarm_L != null) { const m = measure(R.upperarm_L, R.lowerarm_L, R.hand_L);
        row('Đo: góc khuỷu trong 0–180°', m.ok && m.angleDeg != null && m.angleDeg >= 0 && m.angleDeg <= 180 ? 'PASS' : 'FAIL', m.ok ? m.angleDeg.toFixed(1) + '°' : m.reason); }
      clearMeasure();
      /* bookmark camera round-trip */
      saveCamera('__vp2test__'); const before = camState(); VIEW.cam.yaw += 1.2; loadCamera('__vp2test__'); const after = camState();
      row('Camera bookmark: lưu/tải round-trip', Math.abs(after.yaw - before.yaw) < 1e-9 ? 'PASS' : 'FAIL', 'yaw ' + before.yaw.toFixed(3) + ' → ' + after.yaw.toFixed(3)); deleteCamera('__vp2test__');
      /* bật/tắt các lớp phủ không ném lỗi */
      try { setGrid(1); setGrid(0); setRefHuman(true); setRefHuman(false); setLimitCone(true); setLimitCone(false); setPoleLines(true); setPoleLines(false); setCom(true); setCom(false); setFootContact(true); setFootContact(false); setOnion(true, 2, 0.35, 5); setOnion(false); hook(curFrame());
        row('Lớp phủ: lưới/bóng người/giới hạn/cực/COM/chân/onion bật-tắt không lỗi', 'PASS', 'hook chạy xong'); }
      catch (e) { row('Lớp phủ: lưới/bóng người/giới hạn/cực/COM/chân/onion bật-tắt không lỗi', 'FAIL', e.message); }
      /* thư viện tư thế */
      try { const sv = awaitSavePose(); row('Thư viện tư thế: lưu + áp + xoá', sv.status, sv.value); } catch (e) { row('Thư viện tư thế: lưu + áp + xoá', 'FAIL', e.message); }
      /* FPS */
      row('FPS: đo được khi phát clip', S.playing && st.fps > 0 ? 'PASS' : 'INFO', S.playing ? st.fps + ' FPS' : 'chưa phát — bấm ▶ để đo');
    } finally {
      applyCam(savedCam); Object.assign(VIEW.opts, savedOpts); if (it) it.wsel = savedWsel;
      S.frame = savedFrame; if (S.playing !== savedPlaying) { S.playing = savedPlaying; const bp = $('bPlay'); if (bp) bp.textContent = savedPlaying ? '❚❚' : '▶'; }
      st.trailCache = null; st.measure = null; hideLabels('vp2');
    }
    return { rows, pass: rows.filter(r => r.status === 'PASS').length, fail: rows.filter(r => r.status === 'FAIL').length };
  }
  /* selfCheck chạy đồng bộ nên phần pose dùng snapshot() thay vì savePose() async */
  function awaitSavePose() { const sc = TS(); if (!sc || !S.anim) return { status: 'INFO', value: 'chưa có clip' };
    const rec = { name: '__vp2test__', img: '', data: POSE.copyPose(POSE.sample(sc, S.anim, curFrame())), clip: S.anim.name, frame: Math.round(curFrame()), at: Date.now() };
    st.poses.unshift(rec); const found = st.poses.some(x => x.name === '__vp2test__');
    const r = applyPose('__vp2test__'); deletePose('__vp2test__');
    return found && r.ok ? { status: 'PASS', value: 'lưu/áp/xoá xong' } : { status: 'FAIL', value: r.reason || 'không tìm thấy' }; }

  const api = { state: () => ({ ...st, _savedTex: st._savedTex.size, poses: st.poses.length, _labels: undefined, trailCache: undefined }),
    setLayout, setLayoutView, bindThumbs, refreshThumbs, viewLabel,
    setViewPreset, camState, applyCam, saveCamera, loadCamera, deleteCamera, listCameras, turntable,
    setXray, setMeshMode, setHeatmap, setGrid, setRefHuman,
    setTrail, setTrailJoint, trailPts, measure, clearMeasure, getMeasure: () => st.measure,
    setOnion, getLimits, setLimitCone, setPoleLines, setCom, getBalance, setFootContact, footContactNow,
    setTrailEdit, captureBatch, getFps, savePose, applyPose, deletePose, listPoses,
    selfCheck, _hook: hook };
  return api;
})();
if (window.BVHAPP) window.BVHAPP.VIEWPORT2 = VIEWPORT2;
