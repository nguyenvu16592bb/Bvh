"use strict";
/* ===================================================================================
   18_capture.js — CHỤP FRAME + KIỂM THỬ HÌNH ẢNH
   • Chụp frame hiện tại (PNG), bảng frame (contact sheet) N ô có nhãn frame/giây, chụp góc trước/bên/trên.
   • Kiểm thử hình: xuất GLB + FBX + BVH trong bộ nhớ → đọc lại → dựng cùng vị trí, cùng camera →
     so mặt nạ bóng (silhouette IoU) của mesh gốc vs mesh đọc lại ở nhiều frame, và độ lệch khớp chiếu lên màn hình (px) cho BVH;
     ảnh so sánh: đỏ = chỉ gốc, xanh = chỉ bản xuất, xám sáng = trùng.
   • Sửa Đội H (v7): frame() căn khung (fit) mặc định như sheet() — trước đây ảnh chụp
     đơn giữ nguyên camera của viewport (fit theo tư thế nghỉ tay dang → nhân vật chỉ
     ~63% chiều cao, trong khi bảng frame fit lại từng lần → ~77%), nên 2 nút chụp
     cùng tính năng cho khung hình khác nhau; chụp ở đúng devicePixelRatio (tới 3×)
     thay vì kẹp 2×; màu "trùng" trong ảnh so sánh hạ từ 235 xuống 185 để không
     còn là khối trắng chói trên nền tối.
   • Mở rộng Đội W (v8): captureAtError (chụp đúng frame lỗi, camera quay tới khớp
     lỗi), captureMultiAngle (4 góc/trước/sau/nghiêng trái/trên), captureSequence
     (dãy frame quanh lỗi + bảng sheet), annotateShot (khoanh khớp lỗi lên ảnh đã
     chụp), compareSlider (so sánh trước/sau bằng thanh trượt), exportGrid (xuất
     lưới ảnh thành 1 PNG), captureWithOverlay (chụp kèm/xoá lớp xương overlay),
     dprInfo (kiểm chứng DPR 3×). Ảnh chụp chỉ sống trong phiên làm việc
     (CAP.shots trong bộ nhớ + DOM) — không lưu localStorage.
   =================================================================================== */
const CAP = (() => {
  const shots = [];   // ảnh đã chụp {id, label, url, k, kind}
  let shotSeq = 0;
  /* nhãn chuẩn cho 1 ảnh chụp: tên clip + số frame + giây (đủ để đối chiếu lại) */
  function shotLabel(name, k, fps) { return fps ? `${name} · frame ${k} · ${(k / fps).toFixed(2)}s` : `${name} · frame ${k}`; }
  /* độ phân giải chụp: đúng devicePixelRatio của máy (tới 3×), không kẹp 2× như khung xem */
  const capDpr = () => Math.min(window.devicePixelRatio || 1, 3);
  function withCam(fn, o = {}) { const c = { ...VIEW.cam, tgt: VIEW.cam.tgt.slice() }; try { if (o.cam) Object.assign(VIEW.cam, o.cam, { tgt: o.cam.tgt.slice() }); else { if (o.view) VIEW.setView(o.view); if (o.frame) VIEW.frameAll(o.frame); } return fn(); } finally { Object.assign(VIEW.cam, c); } }
  /* chụp frame k của item (anim) — trả về dataURL.
     Mặc định căn khung (fit) vào nhân vật ở ĐÚNG frame k rồi mới chụp: đặt tư thế
     trước, frameAll sau (frameAll đo bbox của tư thế hiện tại), nên ảnh chụp đơn
     luôn cùng khung hình với bảng frame — không còn phụ thuộc camera viewport
     đang zoom/pan dở dang. Truyền fit:false để giữ nguyên camera viewport. */
  function frame(it, anim, k, o = {}) { if (anim) VIEW.pose(it, anim, k); return withCam(() => VIEW.drawWith({ only: o.only || null, grid: o.grid, overlays: o.overlays ?? false, skeleton: o.skeleton, url: true, dpr: o.dpr ?? capDpr() }), { view: o.view, frame: o.fit === false ? null : it }); }
  /* ---------- Đội W (v8): chụp mở rộng ---------- */
  /* vị trí world của 1 khớp ở frame k (không phụ thuộc tư thế viewport đang xem) */
  function jointWorldPos(it, anim, k, jointName) { const sc = it.sc; if (!sc || !jointName) return null;
    const strip = n => String(n || '').replace(/^mixamorig:/, '');
    let idx = sc.nodes.findIndex(n => n.name === jointName);
    if (idx < 0) idx = sc.nodes.findIndex(n => strip(n.name) === strip(jointName));
    if (idx < 0 || !sc.joints.includes(idx)) return null;
    const W = SK.worldAt(sc, anim, k); if (!W || !W[idx]) return null;
    return { idx, name: sc.nodes[idx].name, pos: M.add(M.m4pos(W[idx]), it.offset || [0, 0, 0]) }; }
  /* tỉ lệ pixel ảnh / pixel CSS của canvas lúc chụp (ảnh = clientWidth × dpr dùng lúc vẽ) */
  const pxScale = () => (VIEW.canvas.clientWidth ? VIEW.canvas.width / VIEW.canvas.clientWidth : 1);
  /* chiếu điểm world → pixel ẢNH (không phải pixel CSS): dùng đúng camera hiện tại */
  function projectToImage(p) { const q = VIEW.project(p); const s = pxScale(); return { x: q.x * s, y: q.y * s, vis: q.vis }; }
  /* camera đóng khung nhân vật ở frame k từ 1 góc (đúng cách frame() chụp: setView + frameAll) */
  function camFor(it, anim, k, view) { const c0 = { ...VIEW.cam, tgt: VIEW.cam.tgt.slice() };
    try { if (anim) VIEW.pose(it, anim, k); if (view) VIEW.setView(view); VIEW.frameAll(it); return { ...VIEW.cam, tgt: VIEW.cam.tgt.slice() }; }
    finally { Object.assign(VIEW.cam, c0); } }
  function pushShot(label, url, k, kind, extra = {}) { const id = ++shotSeq; const s = { id, label, url, k, kind, ...extra }; shots.push(s); return s; }
  /* chụp đúng frame lỗi: đặt tư thế frame đó, quay camera tới khớp lỗi (tâm = vị trí
     world khớp, zoom lại 0.7×), chụp PNG. frame == null (hàng test không mang frame)
     thì chụp frame hiện tại của timeline (o.currentFrame) + ghi rõ trong nhãn, không bịa frame. */
  function captureAtError(it, anim, frame, jointName, o = {}) { const k = frame == null ? (o.currentFrame ?? 0) : Math.max(0, Math.min(frame, anim ? anim.n - 1 : 0));
    const frameKnown = frame != null; const c0 = { ...VIEW.cam, tgt: VIEW.cam.tgt.slice() };
    try { if (anim) VIEW.pose(it, anim, k);
      const jp = jointName ? jointWorldPos(it, anim, k, jointName) : null;
      if (o.view) VIEW.setView(o.view); else VIEW.setView('front'); VIEW.frameAll(it);
      const cam = { ...VIEW.cam, tgt: VIEW.cam.tgt.slice() };
      if (jp) { cam.tgt = jp.pos.slice(); cam.dist = Math.max(0.25, cam.dist * 0.7); }
      const url = withCam(() => VIEW.drawWith({ grid: o.grid ?? true, overlays: o.overlays ?? false, skeleton: o.skeleton, url: true, dpr: o.dpr ?? capDpr() }), { cam });
      const px = jp ? withCam(() => projectToImage(jp.pos), { cam }) : null;
      const label = shotLabel(anim ? anim.name : it.sc.name, k, anim ? anim.fps : 0) + ' · lỗi' + (jp ? ' · ' + jp.name : '') + (frameKnown ? '' : ' · frame hiện tại (hàng test không ghi frame)');
      return pushShot(label, url, k, 'error', { joint: jp ? jp.name : (jointName || null), px, cam, view: o.view || 'front', frameKnown, animName: anim ? anim.name : null, it, anim });
    } finally { Object.assign(VIEW.cam, c0); } }
  /* chụp 4 góc trong 1 lần bấm: trước / sau / nghiêng trái / trên — 4 ảnh vào CAP.shots, nhãn ghi rõ góc */
  function captureMultiAngle(it, anim, k, o = {}) { const views = [['front', 'trước'], ['back', 'sau'], ['left', 'nghiêng trái'], ['top', 'trên']];
    return views.map(([v, vi]) => { const url = frame(it, anim, k, { view: v, grid: o.grid ?? true, overlays: o.overlays ?? false, skeleton: o.skeleton, dpr: o.dpr ?? capDpr() });
      const label = shotLabel(anim ? anim.name : it.sc.name, k, anim ? anim.fps : 0) + ' · góc ' + vi;
      return pushShot(label, url, k, 'multi', { joint: o.joint || null, view: v, cam: camFor(it, anim, k, v), animName: anim ? anim.name : null, it, anim }); }); }
  /* chụp dãy n frame quanh frame lỗi (mặc định n=5 → ±2): từng ảnh vào shots + 1 bảng sheet */
  function captureSequence(it, anim, centerFrame, n = 5, o = {}) { const nn = Math.max(1, Math.round(n) || 5), half = Math.floor(nn / 2);
    const maxK = anim ? anim.n - 1 : 0; const c = Math.max(0, Math.min(centerFrame ?? 0, maxK));
    const frames = []; for (let k = c - half; k <= c + half; k++) if (k >= 0 && k <= maxK && !frames.includes(k)) frames.push(k);
    const view = o.view || 'front';
    const list = frames.map(k => { const url = frame(it, anim, k, { view, grid: o.grid ?? true, overlays: o.overlays ?? false, skeleton: o.skeleton, dpr: o.dpr ?? capDpr() });
      const label = shotLabel(anim ? anim.name : it.sc.name, k, anim ? anim.fps : 0) + ' · dãy quanh frame ' + c;
      return pushShot(label, url, k, 'sequence', { joint: o.joint || null, view, cam: camFor(it, anim, k, view), centerFrame: c, animName: anim ? anim.name : null, it, anim }); });
    const sheetUrl = sheet(it, anim, frames, { view, cols: Math.min(frames.length, 5), grid: o.grid ?? true, dpr: o.dpr ?? capDpr() });
    const sheetShot = pushShot(shotLabel(anim ? anim.name : it.sc.name, c, anim ? anim.fps : 0) + ' · bảng dãy ' + frames.length + ' frame quanh frame ' + c, sheetUrl, c, 'sequence-sheet', { view, centerFrame: c, frames: frames.slice(), animName: anim ? anim.name : null, it, anim });
    return { shots: list, sheetUrl, sheetShot, frames }; }
  /* vẽ lên ảnh đã chụp: vòng tròn đỏ + mũi tên tại vị trí chiếu 2D của khớp lỗi.
     Dùng đúng camera + frame đã lưu lúc chụp (shot.cam) để chiếu lại — nếu không khôi
     phục được camera/khớp thì trả {ok:false} và KHÔNG vẽ sai vị trí. Bất đồng bộ (đợi ảnh load). */
  async function annotateShot(shotId, jointName, o = {}) { const s = shots.find(x => x.id === shotId);
    if (!s) return { ok: false, reason: 'không thấy ảnh #' + shotId };
    if (s.kind === 'sequence-sheet') return { ok: false, reason: 'ảnh bảng sheet ghép nhiều ô — không khoanh được lên 1 vị trí, chọn ảnh đơn frame' };
    const joint = jointName || s.joint;
    if (!joint) return { ok: false, reason: 'chưa biết khớp lỗi (không có tên khớp)' };
    if (!s.it || !s.anim && s.k == null) return { ok: false, reason: 'ảnh này không lưu đủ thông tin chụp lại' };
    const it = s.it, anim = s.anim, k = s.k;
    if (!it) return { ok: false, reason: 'ảnh này không gắn với nhân vật đang nạp' };
    const cam = s.cam || (s.view ? camFor(it, anim, k, s.view) : null);
    if (!cam) return { ok: false, reason: 'không khôi phục được camera lúc chụp — không vẽ sai vị trí' };
    const c0 = { ...VIEW.cam, tgt: VIEW.cam.tgt.slice() };
    let px;
    try { if (anim) VIEW.pose(it, anim, k); const jp = jointWorldPos(it, anim, k, joint);
      if (!jp) return { ok: false, reason: 'không thấy khớp “' + joint + '” trên rig' };
      px = withCam(() => projectToImage(jp.pos), { cam });
      if (!px.vis) return { ok: false, reason: 'khớp “' + joint + '” nằm sau camera lúc chụp — không vẽ' };
    } finally { Object.assign(VIEW.cam, c0); }
    const img = new Image(); img.src = s.url; await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('không load được ảnh đã chụp')); });
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const r = Math.max(16, Math.round(c.width * 0.03)), lw = Math.max(3, Math.round(c.width / 300));
    g.strokeStyle = '#ff3b30'; g.fillStyle = '#ff3b30'; g.lineWidth = lw;
    g.beginPath(); g.arc(px.x, px.y, r, 0, Math.PI * 2); g.stroke();
    const ax = px.x - r * 2.4, ay = px.y - r * 2.4, bx = px.x - r * 0.95, by = px.y - r * 0.95;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    const ang = Math.atan2(by - ay, bx - ax), ah = Math.max(10, r * 0.55);
    g.beginPath(); g.moveTo(bx, by); g.lineTo(bx - ah * Math.cos(ang - 0.45), by - ah * Math.sin(ang - 0.45)); g.lineTo(bx - ah * Math.cos(ang + 0.45), by - ah * Math.sin(ang + 0.45)); g.closePath(); g.fill();
    g.font = `700 ${Math.max(14, Math.round(c.width * 0.022))}px sans-serif`;
    const txt = '● ' + joint; const tw = g.measureText(txt).width;
    g.fillStyle = 'rgba(180,30,10,.88)'; g.fillRect(Math.min(Math.max(4, ax - 6), c.width - tw - 16), Math.max(4, ay - 26), tw + 12, 24);
    g.fillStyle = '#fff'; g.fillText(txt, Math.min(Math.max(4, ax), c.width - tw - 10), Math.max(4, ay - 26) + 17);
    s.url = c.toDataURL('image/png'); s.annotated = { joint, px: { x: px.x, y: px.y } }; s.label += ' · khoanh ' + joint;
    return { ok: true, shot: s, px: { x: px.x, y: px.y } }; }
  /* so sánh trước/sau bằng thanh trượt kéo: 2 ảnh chồng nhau, input range điều khiển
     vạch chia (clip-path, không cần thư viện). Trả {el} — el gắn vào #capGal. */
  function compareSlider(shotIdA, shotIdB, o = {}) { const a = shots.find(x => x.id === shotIdA), b = shots.find(x => x.id === shotIdB);
    if (!a || !b) return null;
    const host = o.container || document.getElementById('capGal') || document.body;
    const old = host.querySelector('.cap-compare'); if (old) old.remove();
    const el = document.createElement('div'); el.className = 'cap-compare'; el.dataset.a = a.id; el.dataset.b = b.id;
    el.style.cssText = 'position:relative;grid-column:1/-1;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:#11151c';
    el.innerHTML = `<img src="${a.url}" alt="" style="display:block;width:100%"><img src="${b.url}" alt="" class="cap-cmp-top" style="position:absolute;inset:0;width:100%;height:100%;object-fit:fill;clip-path:inset(0 50% 0 0)"><div class="cap-cmp-div" style="position:absolute;top:0;bottom:0;left:50%;width:2px;background:#ff3b30"></div><div style="position:absolute;top:6px;left:8px;font:11px sans-serif;background:rgba(0,0,0,.6);color:#fff;padding:2px 6px;border-radius:4px">TRƯỚC · ${a.label.replace(/"/g, '')}</div><div style="position:absolute;top:6px;right:8px;font:11px sans-serif;background:rgba(0,0,0,.6);color:#fff;padding:2px 6px;border-radius:4px">SAU · ${b.label.replace(/"/g, '')}</div><input type="range" min="0" max="100" value="50" style="position:absolute;left:0;right:0;bottom:6px;width:calc(100% - 16px);margin:0 8px">`;
    const top = el.querySelector('.cap-cmp-top'), div = el.querySelector('.cap-cmp-div'), inp = el.querySelector('input');
    const apply = v => { top.style.clipPath = `inset(0 ${100 - v}% 0 0)`; div.style.left = v + '%'; };
    inp.addEventListener('input', () => apply(+inp.value));
    host.appendChild(el);
    return { el, set: v => { inp.value = v; apply(+v); }, aId: a.id, bId: b.id }; }
  /* xuất lưới ảnh từ các shot đã chọn thành 1 PNG (bố cục như sheet(): ô + nhãn) */
  async function exportGrid(shotIds, o = {}) { const list = (shotIds || []).map(id => shots.find(x => x.id === id)).filter(Boolean);
    if (!list.length) return null;
    const cols = o.cols || Math.ceil(Math.sqrt(list.length)), cw = o.cw || 240;
    const imgs = []; for (const s of list) { const im = new Image(); im.src = s.url; await new Promise((res, rej) => { im.onload = res; im.onerror = () => rej(new Error('không load được ảnh “' + s.label + '”')); }); imgs.push(im); }
    const ch = Math.round(cw * imgs[0].naturalHeight / imgs[0].naturalWidth), rows = Math.ceil(list.length / cols);
    const c = document.createElement('canvas'); c.width = cols * cw; c.height = rows * (ch + 18) + 24; const g = c.getContext('2d');
    g.fillStyle = '#12151c'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#cfd6e2'; g.font = '13px sans-serif'; g.fillText(o.title || `Lưới ${list.length} ảnh chụp`, 8, 16);
    list.forEach((s, i) => { const x = (i % cols) * cw, y = 24 + Math.floor(i / cols) * (ch + 18);
      g.drawImage(imgs[i], 0, 0, imgs[i].naturalWidth, imgs[i].naturalHeight, x, y, cw, ch);
      g.fillStyle = '#9fb3c8'; g.font = '12px sans-serif'; g.fillText(s.label.slice(0, 42), x + 6, y + ch + 14); });
    return c.toDataURL('image/png'); }
  /* chụp kèm/xoá lớp xương overlay: on=true → giữ xương (skeleton) + lớp phủ hiện tại
     (điểm mocap/tay nắm/vòng xoay); off=false → skeleton:false + overlays:false.
     Lưu ý: drawWith chỉ XOÁ lớp phủ khi overlays===false; khi on thì lớp phủ nào đang
     bật trên viewport sẽ vào ảnh — kiểm tra tham số thật trong 08_render.js drawWith. */
  function captureWithOverlay(on, it, anim, k, o = {}) { const opts = { view: o.view || null, grid: o.grid ?? true, dpr: o.dpr ?? capDpr() };
    if (on) opts.overlays = true; else { opts.overlays = false; opts.skeleton = false; }
    const url = frame(it, anim, k, opts);
    return { url, overlay: !!on, label: shotLabel(anim ? anim.name : it.sc.name, k, anim ? anim.fps : 0) + (on ? ' · kèm xương overlay' : ' · không xương overlay') }; }
  /* kiểm chứng DPR 3×: dpr máy, capDpr(), kích thước canvas thật lúc chụp */
  function dprInfo() { return { dpr: window.devicePixelRatio || 1, cap: capDpr(), w: VIEW.canvas.width, h: VIEW.canvas.height, cw: VIEW.canvas.clientWidth, ch: VIEW.canvas.clientHeight }; }
  /* mặt nạ bóng (giảm mẫu) */
  function mask(it, W, step = 3) { const r = VIEW.drawWith({ only: [it], flat: true, grid: false, skeleton: false, overlays: false, read: true }); const w = Math.floor(r.w / step), h = Math.floor(r.h / step), m = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y * step) * r.w + x * step) * 4; m[y * w + x] = r.px[i] > 127 ? 1 : 0; } return { w, h, m }; }
  function iou(a, b) { let I = 0, U = 0; for (let i = 0; i < a.m.length; i++) { const x = a.m[i], y = b.m[i]; if (x & y) I++; if (x | y) U++; } return U ? I / U : 1; }
  function diffImage(a, b, scale = 1) { const c = document.createElement('canvas'); c.width = a.w; c.height = a.h; const g = c.getContext('2d'), im = g.createImageData(a.w, a.h);
    for (let i = 0; i < a.m.length; i++) { const x = a.m[i], y = b.m[i]; const col = x && y ? [185, 185, 185] : x ? [255, 70, 70] : y ? [60, 230, 110] : [16, 18, 24]; const row = a.h - 1 - Math.floor(i / a.w), o = (row * a.w + (i % a.w)) * 4; im.data.set([...col, 255], o); }
    g.putImageData(im, 0, 0); return c.toDataURL('image/png'); }
  /* bảng frame */
  function sheet(it, anim, frames, o = {}) { const cols = o.cols || 4, cw = o.cw || 240; const cv = VIEW.canvas; const ch = Math.round(cw * cv.height / cv.width); const rows = Math.ceil(frames.length / cols);
    const c = document.createElement('canvas'); c.width = cols * cw; c.height = rows * (ch + 18) + 24; const g = c.getContext('2d'); g.fillStyle = '#12151c'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#cfd6e2'; g.font = '13px sans-serif'; g.fillText(o.title || `${it.sc.name} · ${anim ? anim.name : 'nghỉ'} · ${frames.length} frame`, 8, 16);
    /* căn khung theo frame giữa (tư thế đại diện) trước khi vẽ các ô, để mọi ô
       trong bảng cùng một khung hình và khớp với ảnh chụp đơn */
    if (anim && o.fit !== false) VIEW.pose(it, anim, frames[Math.floor(frames.length / 2)]);
    const imgs = []; withCam(() => { for (const k of frames) { if (anim) VIEW.pose(it, anim, k); VIEW.drawWith({ grid: o.grid ?? true, overlays: false, dpr: o.dpr ?? capDpr() }); imgs.push(k); const i = imgs.length - 1, x = (i % cols) * cw, y = 24 + Math.floor(i / cols) * (ch + 18);
        g.drawImage(cv, 0, 0, cv.width, cv.height, x, y, cw, ch); g.fillStyle = '#9fb3c8'; g.fillText(`#${k}${anim ? ' · ' + (k / anim.fps).toFixed(2) + ' s' : ''}`, x + 6, y + ch + 14); } }, { view: o.view, frame: o.fit === false ? null : it });
    return c.toDataURL('image/png'); }
  /* kiểm thử hình: xuất → đọc lại → so khớp bóng + điểm khớp */
  async function visualTest(sc, anim, o = {}) { const rows = [], imgs = []; const row = (name, st, v, d = '') => rows.push({ group: 'M', name, status: st, value: String(v), detail: d });
    const frames = o.frames || [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1].map(x => Math.round(x * (anim.n - 1))).filter((v, i, a) => a.indexOf(v) === i);
    const temp = []; const orig = await VIEW.add(sc, { label: 'gốc' }); temp.push(orig);
    // camera cố định cho mọi lần chụp (đóng khung theo tư thế nghỉ, nới rộng để tay giơ không bị cắt)
    const cam = withCam(() => { VIEW.pose(orig, null, 0); VIEW.setView(o.view || 'front'); VIEW.frameAll(orig); VIEW.cam.dist *= 1.35; return { ...VIEW.cam, tgt: VIEW.cam.tgt.slice() }; });
    try {
      const cands = [];
      if (sc.meshes.length) { const g = GLTF.parse(GLTF.write(sc, { anims: [anim], keepOriginal: false }).buffer); cands.push(['GLB', g, g.anims[0]]);
        const fb = FBX.write(sc, [anim], { withMesh: true }); const f = await FBX.parse(fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.byteLength)); cands.push(['FBX', f, f.anims[0]]); }
      for (const [key, s2, a2] of cands) { const it2 = await VIEW.add(s2, { label: key }); temp.push(it2); let worst = 1, sum = 0;
        for (const k of frames) { const res = withCam(() => { VIEW.pose(orig, anim, k); VIEW.pose(it2, a2, Math.min(k, a2.n - 1)); const A = mask(orig), B = mask(it2); return { A, B, v: iou(A, B) }; }, { cam });
          worst = Math.min(worst, res.v); sum += res.v; if (k === frames[Math.floor(frames.length / 2)]) imgs.push({ label: `${key} frame ${k} · IoU ${(res.v * 100).toFixed(2)}%`, url: diffImage(res.A, res.B) }); }
        row(`Ảnh: bóng mesh ${key} đọc lại trùng mesh gốc (${frames.length} frame, nhìn ${o.view || 'trước'})`, worst > 0.995 ? 'PASS' : worst > 0.97 ? 'WARN' : 'FAIL', (worst * 100).toFixed(2) + '% IoU thấp nhất', `TB ${(sum / frames.length * 100).toFixed(2)}%`); }
      // BVH: lệch vị trí khớp chiếu lên màn hình
      const b = BVH.parse(BVH.write(sc, anim, { scale: 1 })); const ba = b.anims[0]; const byName = new Map(b.nodes.map((n, i) => [n.name, i])); let px = 0, nJ = 0;
      withCam(() => { const pr = VIEW.projector(); for (const k of frames) { const W = SK.worldAt(sc, anim, k), Wb = SK.worldAt(b, ba, Math.min(k, ba.n - 1)); for (const j of sc.joints) { const bj = byName.get(sc.nodes[j].name); if (bj == null) continue; const p1 = pr(M.m4pos(W[j])), p2 = pr(M.scl(M.m4pos(Wb[bj]), 1)); px = Math.max(px, Math.hypot(p1[0] - p2[0], p1[1] - p2[1])); nJ++; } } }, { cam });
      row('Ảnh: khớp BVH đọc lại chiếu lên màn hình trùng gốc', px < 1 ? 'PASS' : px < 3 ? 'WARN' : 'FAIL', px.toFixed(3) + ' px lệch tối đa', nJ + ' điểm khớp');
      // ổn định khung hình: cùng frame vẽ 2 lần cho cùng ảnh
      const m1 = withCam(() => { VIEW.pose(orig, anim, frames[1] ?? 0); return mask(orig); }, { cam }), m2 = withCam(() => { VIEW.pose(orig, anim, frames[1] ?? 0); return mask(orig); }, { cam });
      row('Ảnh: vẽ lại cùng frame cho kết quả giống hệt (tất định)', iou(m1, m2) === 1 ? 'PASS' : 'FAIL', (iou(m1, m2) * 100).toFixed(3) + '%');
      // chuyển động thật sự: frame đầu ≠ frame giữa
      let mv = 0; withCam(() => { VIEW.pose(orig, anim, 0); const a0 = mask(orig); for (const f of [0.15, 0.3, 0.45, 0.6, 0.8].map(x => Math.round(x * (anim.n - 1)))) { VIEW.pose(orig, anim, f); mv = Math.max(mv, 1 - iou(a0, mask(orig))); } }, { cam });
      row('Ảnh: clip có chuyển động nhìn thấy được (bóng đổi giữa các frame)', mv > 0.01 ? 'PASS' : 'WARN', (mv * 100).toFixed(2) + '% điểm ảnh đổi');
      const pix = mask(orig).m.reduce((a, v) => a + v, 0); row('Ảnh: nhân vật nằm trong khung hình', pix > 200 ? 'PASS' : 'FAIL', pix + ' điểm ảnh có mesh');
    } finally { for (const t of temp) VIEW.remove(t); }
    return { rows, imgs }; }
  const dl = (url, name) => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
  return { shots, frame, mask, iou, diffImage, sheet, visualTest, dl, withCam, shotLabel, capDpr, captureAtError, captureMultiAngle, captureSequence, annotateShot, compareSlider, exportGrid, captureWithOverlay, dprInfo, nextShotId: () => ++shotSeq };
})();
