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
  function frame(it, anim, k, o = {}) { if (anim) VIEW.pose(it, anim, k); return withCam(() => VIEW.drawWith({ only: o.only || null, grid: o.grid, overlays: o.overlays ?? false, url: true, dpr: o.dpr ?? capDpr() }), { view: o.view, frame: o.fit === false ? null : it }); }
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
  return { shots, frame, mask, iou, diffImage, sheet, visualTest, dl, withCam, shotLabel, capDpr, nextShotId: () => ++shotSeq };
})();
