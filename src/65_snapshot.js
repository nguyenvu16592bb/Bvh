"use strict";
/* ===================================================================================
   65_snapshot.js — Đội D (v8): ẢNH THAM CHIẾU + SNAPSHOT TRẠNG THÁI RIG
   Ghi chú về tên gọi: user gõ "snaptshot" không rõ nghĩa chính xác. Đội làm CẢ 2
   nghĩa hợp lý nhất, ghi rõ trong INTEGRATION-D.md:
     (a) ảnh tham chiếu (reference image) đè lên viewport để đối chiếu dáng;
     (b) snapshot trạng thái rig (JSON .rigsnapshot.json) lưu / mở lại xương + tư thế.
   Nếu user ý khác (ví dụ file snapshot của tool khác) thì vòng sau làm thêm;
   module này KHÔNG bịa thêm định dạng file snapshot lạ.
   • Ảnh tham chiếu: <img> phủ trên canvas #gl (xem INTEGRATION-D.md), KHÔNG sửa
     08_render.js. Ảnh chỉ giữ trong bộ nhớ (data URL) — KHÔNG lưu ảnh/binary vào
     localStorage, chỉ lưu cài đặt nhỏ (độ mờ / tỉ lệ / lật / vị trí).
   • Snapshot rig: JSON {version:1, at, rigName, rigType, joints:[{name,parent,t,r,s}],
     pose:{tên xương: quat [x,y,z,w] (cục bộ) hoặc Euler độ XYZ [x,y,z]}, settings:{...}}.
     Khớp theo TÊN xương; xương thiếu → cảnh báo liệt kê tên, không crash;
     xương thừa ở rig hiện tại → bỏ qua có báo.
   • Chạy trong trang sau 12_ui.js; dùng BVHAPP (S, POSE, SK, M, VIEW) khi có.
   =================================================================================== */
const SNAPSHOT = (() => {
  const VERSION = 1;
  const MAX_EDGE = 1024;              // cạnh dài tối đa của ảnh tham chiếu sau downscale
  const LS_KEY = 'bvh-snapshot-v1';   // chỉ lưu cài đặt nhỏ, KHÔNG lưu ảnh
  const ERR_NOT_SNAPSHOT = 'File này không phải snapshot rig (.rigsnapshot.json): ';
  const A = () => (typeof window !== 'undefined' ? window.BVHAPP : null);

  /* ---------------- tiện ích chung ---------------- */
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const isNumArr = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
  /* tỉ lệ thu nhỏ để cạnh dài ≤ maxEdge (không phóng to ảnh nhỏ). Thuần — chạy được cả Node. */
  function fitSize(w, h, maxEdge = MAX_EDGE) {
    if (!(w > 0 && h > 0)) return { w: 0, h: 0, scale: 1 };
    const s = Math.min(1, maxEdge / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)), scale: s };
  }
  const b64ToBytes = b64 => {
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u;
  };
  const u32be = (u, o) => ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0;
  const u16be = (u, o) => (u[o] << 8) | u[o + 1];
  /* đọc kích thước ảnh trực tiếp từ byte PNG/JPEG (không cần decode ảnh).
     Trả {mime,width,height} hoặc null khi không đọc được (GIF/WebP… → dùng Image). */
  function imageSizeFromBytes(bytes, mime) {
    if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47)
      return { mime: 'image/png', width: u32be(bytes, 16), height: u32be(bytes, 20) };
    if (bytes.length > 4 && bytes[0] === 0xFF && bytes[1] === 0xD8) {
      let o = 2; while (o + 9 < bytes.length) {
        if (bytes[o] !== 0xFF) { o++; continue; }
        const m = bytes[o + 1];
        if (m === 0xC0 || m === 0xC1 || m === 0xC2) return { mime: 'image/jpeg', width: u16be(bytes, o + 7), height: u16be(bytes, o + 5) };
        if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { o += 2; continue; }
        o += 2 + u16be(bytes, o + 2);
      }
    }
    return null;
  }
  function imageSizeFromDataURL(url) {
    const m = /^data:(image\/[a-z+]+);base64,(.*)$/i.exec(url || '');
    if (!m) return null;
    try { return imageSizeFromBytes(b64ToBytes(m[2]), m[1].toLowerCase()); } catch (e) { return null; }
  }
  /* downscale data URL bằng canvas (chỉ chạy trên trình duyệt). Trả {url,width,height,scaled}. */
  function downscaleDataURL(url, maxEdge = MAX_EDGE) {
    return new Promise((resolve, reject) => {
      if (typeof document === 'undefined' || typeof Image === 'undefined') { const d = imageSizeFromDataURL(url); resolve({ url, width: d ? d.width : 0, height: d ? d.height : 0, scaled: false }); return; }
      const img = new Image();
      img.onload = () => {
        const f = fitSize(img.naturalWidth, img.naturalHeight, maxEdge);
        if (f.scale >= 1) { resolve({ url, width: img.naturalWidth, height: img.naturalHeight, scaled: false }); return; }
        try {
          const c = document.createElement('canvas'); c.width = f.w; c.height = f.h;
          c.getContext('2d').drawImage(img, 0, 0, f.w, f.h);
          resolve({ url: c.toDataURL('image/png'), width: f.w, height: f.h, scaled: true });
        } catch (e) { reject(new Error('Không thu nhỏ được ảnh: ' + e.message)); }
      };
      img.onerror = () => reject(new Error('Không đọc được ảnh (file ảnh bị hỏng hoặc định dạng không hỗ trợ).'));
      img.src = url;
    });
  }

  /* ---------------- (a) ẢNH THAM CHIẾU ---------------- */
  const overlay = { url: null, name: '', origWidth: 0, origHeight: 0, width: 0, height: 0,
    enabled: false, opacity: 0.55, scale: 0.8, flip: false, x: 50, y: 50, interactive: false };
  let imgEl = null, drag = null;
  function loadSettings() {
    try { if (typeof localStorage === 'undefined') return; const raw = localStorage.getItem(LS_KEY); if (!raw) return;
      const s = JSON.parse(raw); for (const k of ['opacity', 'scale', 'x', 'y']) if (typeof s[k] === 'number') overlay[k] = s[k];
      for (const k of ['flip', 'enabled', 'interactive']) if (typeof s[k] === 'boolean') overlay[k] = s[k];
    } catch (e) { /* cài đặt hỏng → dùng mặc định, không phá trang */ }
  }
  function saveSettings() {
    try { if (typeof localStorage === 'undefined') return;
      localStorage.setItem(LS_KEY, JSON.stringify({ opacity: overlay.opacity, scale: overlay.scale, flip: overlay.flip, x: overlay.x, y: overlay.y, enabled: overlay.enabled, interactive: overlay.interactive }));
    } catch (e) { /* localStorage đầy / bị chặn → bỏ qua */ }
  }
  loadSettings();
  /* Lớp <img> phủ trên canvas #gl: nằm trong .vp (position:relative, xem
     00_shell.html dòng 19), chèn ngay sau canvas để các thanh công cụ (.tb,
     .modes, .camv — các thẻ sau trong .vp) vẫn vẽ phía trên và bấm được. */
  function ensureOverlayEl() {
    if (imgEl) return imgEl;
    if (typeof document === 'undefined') return null;
    const cv = document.getElementById('gl'); if (!cv || !cv.parentNode) return null;
    const el = document.createElement('img');
    el.id = 'snapOverlay'; el.alt = 'Ảnh tham chiếu';
    el.style.cssText = 'position:absolute;display:none;max-width:none;pointer-events:none;user-select:none;-webkit-user-drag:none;touch-action:none;z-index:0';
    cv.parentNode.insertBefore(el, cv.nextSibling);
    el.addEventListener('pointerdown', e => {
      if (!overlay.interactive || !overlay.enabled) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId);
      drag = { px: e.clientX, py: e.clientY, x: overlay.x, y: overlay.y };
    });
    el.addEventListener('pointermove', e => {
      if (!drag) return; const r = el.parentNode.getBoundingClientRect();
      overlay.x = clamp(drag.x + (e.clientX - drag.px) / r.width * 100, 0, 100);
      overlay.y = clamp(drag.y + (e.clientY - drag.py) / r.height * 100, 0, 100);
      applyOverlay(); saveSettings();
    });
    const end = () => { if (drag) { drag = null; saveSettings(); } };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    imgEl = el; return el;
  }
  function applyOverlay() {
    const el = ensureOverlayEl(); if (!el) return;
    el.src = overlay.url || '';
    el.style.display = overlay.enabled && overlay.url ? '' : 'none';
    el.style.opacity = String(overlay.opacity);
    el.style.left = overlay.x + '%'; el.style.top = overlay.y + '%';
    el.style.width = (overlay.scale * 100) + '%'; el.style.height = 'auto';
    el.style.transform = `translate(-50%,-50%) scaleX(${overlay.flip ? -1 : 1})`;
    el.style.pointerEvents = overlay.interactive && overlay.enabled ? 'auto' : 'none';
    el.style.cursor = overlay.interactive && overlay.enabled ? 'move' : '';
  }
  /* Đọc file ảnh (File picker / kéo-thả): chỉ PNG/JPG/GIF/WebP, downscale ≤1024px.
     Lỗi báo tiếng Việt rõ ràng. Không lưu ảnh vào localStorage. */
  async function readImageFile(file) {
    if (!file) throw new Error('Chưa chọn file ảnh.');
    if (!/^image\/(png|jpe?g|gif|webp|bmp)$/i.test(file.type || '') && !/\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name || ''))
      throw new Error(`File "${file.name}" không phải ảnh. Hãy chọn file ảnh (.png, .jpg).`);
    const url = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result); r.onerror = () => rej(new Error(`Không đọc được file "${file.name}".`));
      r.readAsDataURL(file);
    });
    const dim = imageSizeFromDataURL(url);
    const d = await downscaleDataURL(url, MAX_EDGE);
    return { name: file.name, mime: file.type || (dim && dim.mime) || 'image/png', url: d.url,
      width: d.width, height: d.height, origWidth: (dim && dim.width) || d.width, origHeight: (dim && dim.height) || d.height, scaled: d.scaled };
  }
  function setOverlayImage(info) {
    overlay.url = info.url; overlay.name = info.name || '';
    overlay.width = info.width; overlay.height = info.height;
    overlay.origWidth = info.origWidth || info.width; overlay.origHeight = info.origHeight || info.height;
    overlay.enabled = true; applyOverlay(); return overlay;
  }
  function clearOverlayImage() { overlay.url = null; overlay.name = ''; overlay.width = overlay.height = 0; overlay.enabled = false; applyOverlay(); }
  function setOverlayOpts(o = {}) {
    if (typeof o.opacity === 'number') overlay.opacity = clamp(o.opacity, 0, 1);
    if (typeof o.scale === 'number') overlay.scale = clamp(o.scale, 0.1, 3);
    if (typeof o.flip === 'boolean') overlay.flip = o.flip;
    if (typeof o.enabled === 'boolean') overlay.enabled = o.enabled;
    if (typeof o.interactive === 'boolean') overlay.interactive = o.interactive;
    if (typeof o.x === 'number') overlay.x = clamp(o.x, 0, 100);
    if (typeof o.y === 'number') overlay.y = clamp(o.y, 0, 100);
    applyOverlay(); saveSettings(); return overlay;
  }
  const getOverlay = () => ({ ...overlay });

  /* ---------------- (b) SNAPSHOT TRẠNG THÁI RIG (JSON) ---------------- */
  /* Tư thế hiện tại trên rig: clip đang chạy tại frame hiện tại, hoặc tư thế nghỉ. */
  function currentPose(sc) {
    const a = A(); if (!a || !a.POSE) throw new Error('Chưa nạp xong module tư thế (POSE).');
    if (a.S && a.S.anim) return a.POSE.sample(sc, a.S.anim, a.S.frame || 0);
    return a.POSE.fromRest(sc);
  }
  function saveState(sc, pose) {
    const a = A();
    sc = sc || (a && a.S && a.S.target);
    if (!sc) throw new Error('Chưa có rig đích — hãy mở nhân vật trước rồi mới lưu snapshot.');
    if (!a || !a.POSE) throw new Error('Chưa nạp xong module tư thế (POSE).');
    pose = pose || currentPose(sc);
    const joints = sc.joints.map(j => { const n = sc.nodes[j];
      return { name: n.name, parent: n.parent != null ? sc.nodes[n.parent].name : null,
        t: Array.from(n.t || [0, 0, 0]), r: Array.from(n.r || [0, 0, 0, 1]), s: Array.from(n.s || [1, 1, 1]) }; });
    const poseOut = {};
    for (const j of sc.joints) poseOut[sc.nodes[j].name] = Array.from(pose.r[j]);
    let heightM = null; try { heightM = +(a.SK.height(sc).h).toFixed(3); } catch (e) { /* không bắt buộc */ }
    return { version: VERSION, at: new Date().toISOString(), rigName: sc.name || 'rig', rigType: sc.source || 'unknown',
      joints, pose: poseOut, heightM, settings: { overlay: { opacity: overlay.opacity, scale: overlay.scale, flip: overlay.flip, enabled: overlay.enabled } } };
  }
  const saveStateJSON = (sc, pose) => JSON.stringify(saveState(sc, pose), null, 1);
  function downloadState(sc, pose) {
    const a = A(); const st = saveState(sc, pose);
    const name = (st.rigName || 'rig').replace(/[^\w\-.]+/g, '_') + '.rigsnapshot.json';
    const blob = new Blob([JSON.stringify(st, null, 1)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const el = document.createElement('a');
    el.href = url; el.download = name; document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (a && a.log) a.log(`Đã lưu snapshot rig "${st.rigName}" — ${st.joints.length} xương.`);
    return { state: st, fileName: name };
  }
  function validateSnapshot(data) {
    if (typeof data === 'string') {
      try { data = JSON.parse(data); }
      catch (e) { throw new Error(ERR_NOT_SNAPSHOT + 'file không phải JSON hợp lệ (' + e.message + ').'); }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(ERR_NOT_SNAPSHOT + 'nội dung không phải đối tượng JSON.');
    if (data.version !== VERSION) throw new Error(ERR_NOT_SNAPSHOT + `phiên bản không hỗ trợ (version=${data.version}, cần version=${VERSION}).`);
    if (!Array.isArray(data.joints) || !data.joints.length) throw new Error(ERR_NOT_SNAPSHOT + 'thiếu danh sách xương (joints).');
    if (!data.pose || typeof data.pose !== 'object') throw new Error(ERR_NOT_SNAPSHOT + 'thiếu tư thế (pose).');
    return data;
  }
  /* Khôi phục snapshot lên rig hiện tại (khớp theo TÊN xương).
     opts: {sc?, pose? (đối tượng POSE để ghi vào thay vì áp lên app),
            restoreRest? (mặc định true: khôi phục cả t/r/s lúc nghỉ của xương khớp tên),
            applyToApp? (mặc định true khi không truyền pose)}
     Trả báo cáo {applied, restoredRest, missingJoints, missingPose, extraJoints, skippedPose}.
     Xương thiếu (rig hiện tại có, snapshot không có) → chỉ cảnh báo, không crash;
     xương thừa (snapshot có, rig hiện tại không có) → bỏ qua có báo. */
  function loadState(data, opts = {}) {
    const a = A(); const snap = validateSnapshot(data);
    const sc = opts.sc || (a && a.S && a.S.target);
    if (!sc) throw new Error('Chưa có rig đích — hãy mở nhân vật trước rồi mới mở snapshot.');
    if (!a || !a.POSE || !a.SK || !a.M) throw new Error('Chưa nạp xong module tư thế (POSE/SK/M).');
    const byName = new Map(sc.joints.map(j => [sc.nodes[j].name, j]));
    const snapNames = new Set(snap.joints.map(j => j.name));
    // "thiếu" = rig hiện tại có mà snapshot không có (cảnh báo, liệt kê tên);
    // "thừa" = snapshot có mà rig hiện tại không có (bỏ qua, có báo).
    const missingJoints = sc.joints.map(j => sc.nodes[j].name).filter(n => !snapNames.has(n));
    const extraJoints = [], missingPose = [], skippedPose = [];
    let restoredRest = 0;
    if (opts.restoreRest !== false) {
      let changed = false;
      for (const j of snap.joints) {
        const idx = byName.get(j.name); if (idx == null) { extraJoints.push(j.name); continue; }
        const n = sc.nodes[idx];
        if (isNumArr(j.t, 3)) { n.t = j.t.slice(); changed = true; }
        if (isNumArr(j.r, 4)) { n.r = a.M.qnorm(j.r.slice()); changed = true; }
        if (isNumArr(j.s, 3)) { n.s = j.s.slice(); changed = true; }
        restoredRest++;
      }
      if (changed) { // vị trí nghỉ đổi → tính lại ma trận nghịch đảo gắn da (IBM)
        const W0 = a.SK.worldRest(sc); sc.ibm = sc.joints.map(j => a.M.m4inv(W0[j]));
      }
    } else {
      for (const j of snap.joints) if (!byName.has(j.name)) extraJoints.push(j.name);
    }
    const p = opts.pose || a.POSE.fromRest(sc);
    let applied = 0;
    for (const [name, arr] of Object.entries(snap.pose)) {
      const idx = byName.get(name);
      if (idx == null) { if (!missingPose.includes(name)) missingPose.push(name); continue; }
      let q = null;
      if (isNumArr(arr, 4)) q = a.M.qnorm(arr.slice());
      else if (isNumArr(arr, 3)) q = a.M.m32q(a.M.eulerToM3('XYZ', arr)); // Euler độ, thứ tự XYZ
      else { skippedPose.push(name); continue; }
      p.r[idx] = q; applied++;
    }
    if (!opts.pose && opts.applyToApp !== false && a.S) {
      // Áp lên app bằng 1 clip 1 frame tên "Snapshot …" (không sửa clip sẵn có);
      // vòng lặp vẽ (tick) sẽ tự đặt tư thế này lên viewport.
      const anim = a.POSE.restAnim(sc, 1, 30, 'Snapshot ' + (snap.at || '').slice(0, 19).replace('T', ' '));
      a.POSE.writeFrame(anim, 0, p);
      a.S.anim = anim; a.S.sol = null; a.S.frame = 0; a.S.activeClip = -1;
      try { const sc_el = document.getElementById('scrub'); if (sc_el) sc_el.max = 0; if (a.enable) a.enable(); } catch (e) { /* ngoài trình duyệt */ }
      if (a.S.targetItem && a.VIEW) { try { a.VIEW.pose(a.S.targetItem, anim, 0); } catch (e) { /* vẽ lại ở tick sau */ } }
      if (a.log) a.log(`Đã khôi phục snapshot "${snap.rigName || ''}": ${applied} khớp có tư thế${missingJoints.length ? ` · thiếu ${missingJoints.length} xương: ${missingJoints.join(', ')}` : ''}${extraJoints.length ? ` · bỏ qua ${extraJoints.length} xương thừa` : ''}.`);
    }
    return { ok: true, rigName: snap.rigName || '', applied, restoredRest, missingJoints, missingPose, extraJoints, skippedPose };
  }
  async function loadStateFile(file, opts = {}) {
    if (!file) throw new Error('Chưa chọn file snapshot.');
    const text = await file.text();
    return loadState(text, opts);
  }

  /* ---------------- (c) KIỂM THỬ — nhóm AM ---------------- */
  const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  async function runTests(rows, row) {
    const a = A();
    if (!a || !a.monkScene || typeof window === 'undefined' || !window.MONK_GLB_B64) {
      rows.push(row('AM', 'Nhân vật chuẩn (hòa thượng) chưa nhúng', 'FAIL', '—')); return;
    }
    const R = a.SK.roles, POSE = a.POSE, M = a.M;
    // (1) khứ hồi saveState → loadState trên scene hòa thượng
    try {
      const scA = a.monkScene(), scB = a.monkScene();
      const rA = R(scA), pA = POSE.fromRest(scA);
      const turns = [[rA.upperarm_L, [0, 0, 1], 0.5], [rA.lowerarm_R, [0, 1, 0], -0.4], [rA.upperleg_L, [1, 0, 0], 0.3], [rA.head, [0, 1, 0], 0.2], [rA.spine, [0, 0, 1], -0.15]]
        .filter(([j]) => j != null);
      for (const [j, ax, an] of turns) POSE.rotateWorld(pA, j, ax, an);
      const json = saveStateJSON(scA, pA);
      const pB = POSE.fromRest(scB);
      const rep = loadState(json, { sc: scB, pose: pB });
      let maxErr = 0; for (const j of scA.joints) maxErr = Math.max(maxErr, M.qangle(pA.r[j], pB.r[j]));
      const st = rep.missingJoints.length === 0 && rep.applied === scA.joints.length && maxErr < 0.001 ? 'PASS' : 'FAIL';
      rows.push(row('AM', 'Snapshot rig khứ hồi (hòa thượng): đủ khớp, góc xoay từng khớp sai < 0,001 rad', st,
        `${rep.applied}/${scA.joints.length} khớp · lệch lớn nhất ${(maxErr * 1000).toFixed(4)} mrad`,
        `${turns.length} khớp xoay thử · xương thiếu: ${rep.missingJoints.join(', ') || 'không'}`));
    } catch (e) { rows.push(row('AM', 'Snapshot rig khứ hồi (hòa thượng)', 'FAIL', e.message)); }
    // (2) thiếu 1 xương → cảnh báo đúng tên, các khớp còn lại vẫn khôi phục
    try {
      const scA = a.monkScene(), scB = a.monkScene();
      const rA = R(scA), pA = POSE.fromRest(scA);
      if (rA.upperarm_L != null) POSE.rotateWorld(pA, rA.upperarm_L, [0, 0, 1], 0.6);
      if (rA.lowerleg_R != null) POSE.rotateWorld(pA, rA.lowerleg_R, [1, 0, 0], -0.5);
      const st0 = saveState(scA, pA);
      const dropIdx = Math.min(5, st0.joints.length - 1), dropName = st0.joints[dropIdx].name;
      st0.joints.splice(dropIdx, 1); delete st0.pose[dropName];
      const pB = POSE.fromRest(scB);
      const rep = loadState(JSON.stringify(st0), { sc: scB, pose: pB });
      let maxErr = 0; for (const j of scB.joints) { if (scB.nodes[j].name === dropName) continue; maxErr = Math.max(maxErr, M.qangle(pA.r[j], pB.r[j])); }
      const ok = rep.missingJoints.length === 1 && rep.missingJoints[0] === dropName && maxErr < 0.001;
      rows.push(row('AM', 'Snapshot thiếu 1 xương: cảnh báo đúng tên, khớp còn lại vẫn khôi phục', ok ? 'PASS' : 'FAIL',
        `thiếu: ${rep.missingJoints.join(', ') || 'không báo'} · lệch khớp còn lại ${(maxErr * 1000).toFixed(4)} mrad`,
        `xương bỏ đi: ${dropName}`));
    } catch (e) { rows.push(row('AM', 'Snapshot thiếu 1 xương', 'FAIL', e.message)); }
    // (3) JSON không phải snapshot → lỗi tiếng Việt
    try {
      let msg1 = '', msg2 = '';
      try { loadState('{"version":1,"hello":1}', { sc: a.monkScene(), pose: POSE.fromRest(a.monkScene()) }); } catch (e) { msg1 = e.message; }
      try { loadState('không phải json', { sc: a.monkScene(), pose: POSE.fromRest(a.monkScene()) }); } catch (e) { msg2 = e.message; }
      const ok = /snapshot/i.test(msg1) && /snapshot/i.test(msg2);
      rows.push(row('AM', 'JSON không phải snapshot rig → báo lỗi tiếng Việt', ok ? 'PASS' : 'FAIL',
        ok ? 'đã báo lỗi' : 'không báo lỗi đúng', (msg1 || '—') + ' | ' + (msg2 || '—')));
    } catch (e) { rows.push(row('AM', 'JSON không phải snapshot rig', 'FAIL', e.message)); }
    // (4) ảnh tham chiếu: decode data URL PNG 1×1 đọc được kích thước 1×1
    try {
      const d = imageSizeFromDataURL(PNG_1X1);
      rows.push(row('AM', 'Ảnh tham chiếu: decode data URL PNG 1×1 đọc được kích thước 1×1', d && d.width === 1 && d.height === 1 ? 'PASS' : 'FAIL',
        d ? `${d.width}×${d.height}` : 'không đọc được'));
    } catch (e) { rows.push(row('AM', 'Ảnh tham chiếu: decode data URL PNG 1×1', 'FAIL', e.message)); }
    // (5) downscale: ảnh 2000×1000 giả lập → tỉ lệ về ≤1024 đúng
    try {
      const f1 = fitSize(2000, 1000), f2 = fitSize(800, 600), f3 = fitSize(100, 3000);
      const ok = f1.w === 1024 && f1.h === 512 && f2.w === 800 && f2.h === 600 && f2.scale === 1 && f3.h === 1024 && f3.w === 34 && f1.w <= 1024 && f1.h <= 1024;
      rows.push(row('AM', 'Ảnh tham chiếu: downscale 2000×1000 → ≤1024 giữ đúng tỉ lệ', ok ? 'PASS' : 'FAIL',
        `2000×1000 → ${f1.w}×${f1.h} · 800×600 giữ nguyên · 100×3000 → ${f3.w}×${f3.h}`));
    } catch (e) { rows.push(row('AM', 'Ảnh tham chiếu: downscale', 'FAIL', e.message)); }
  }

  return { VERSION, MAX_EDGE, LS_KEY, fitSize, imageSizeFromDataURL, imageSizeFromBytes, downscaleDataURL,
    readImageFile, setOverlayImage, clearOverlayImage, setOverlayOpts, getOverlay, applyOverlay,
    currentPose, saveState, saveStateJSON, downloadState, validateSnapshot, loadState, loadStateFile, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.SNAPSHOT = SNAPSHOT;
