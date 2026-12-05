"use strict";
/* ===================================================================================
   76_mocapsim.js — Đội MÔ PHỎNG MOCAP (vòng v8, repo Bvh)
   Mô phỏng lại động tác từ 1 file FBX nguồn lên nhân vật đích đang nhập trong trang.

   LUỒNG: nhân vật đích đã nhập (tab Nhập file / nhân vật mẫu) → chọn 1 file FBX
   khác làm nguồn động tác → retarget từng clip nguồn sang xương đích → xem trước
   trên viewport → chỉnh (tốc độ / biên độ / khóa chân / nâng hông / nối vòng /
   cắt clip) → xuất BVH / GLB / FBX bằng đúng đường xuất đã có của trang.

   DÙNG LẠI, KHÔNG VIẾT MỚI:
   • Retarget: CTRL.retarget (14_ctrl.js) — cha-trước-con: duyệt xương đích theo
     SK.order (cha trước con), tính xoay THẾ GIỚI từng xương từ xoay thế giới của
     cha đã tính xong rồi mới suy ra xoay cục bộ. KHÔNG dùng công thức tham khảo
     rest⁻¹ @ src_world (đã chứng minh sai nặng ở xương con, lệch 77–161° — CẤM).
   • Nạp FBX nguồn: IMPORT.parseBuffer (36_import.js) — FBX nhị phân 7.x qua
     FBX.parse (05), ASCII qua FBX2 (63); giới hạn 50 MB như tab Nhập file.
   • Map xương: CTRL.autoMap (14_ctrl.js) theo vai trò ngữ nghĩa (SK.roles).
   • Hiệu chuẩn chibi: tham số CHIBI.BODY_PRESETS (48_chibi.js) — đầu to / chân
     ngắn: hãm xoay cột sống (spineCap), trễ đầu (headLag), hạ trọng tâm (comDrop).
   • Đo xuyên thân: WEAPONS.bodyProfile + clearanceAt (74_weapons.js) khi có.
   • Xuất: BVH.write (04) / GLTF.write (03) / FBX.write (05), kiểm lại bằng
     parse (BVH.parse / GLTF.parse / FBX.parse).

   GIỮ NGUYÊN TỈ LỆ ĐÍCH: CTRL.retarget chỉ co giãn root motion theo tỉ lệ chiều
   cao hông (scale = (ht-hips − gt)/(hs-hips − gs)); mesh + xương đích không đổi.
   Xương nguồn khác tên / khác số xương / khác tư thế nghỉ / khác fps / khác số
   frame đều xử lý qua map vai trò + resample frame theo fps đích.
   =================================================================================== */
const MOCAPSIM = (() => {
  const VERSION = '1.0.0';
  const A = () => (typeof window !== 'undefined' && window.BVHAPP) || null;
  const log = (...a) => { const a0 = A(); if (a0 && a0.log) a0.log(...a); else console.log(...a); };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const LS_KEY = 'bvh-mocapsim-history.v1';
  const MAX_HISTORY = 20;

  /* 23 vai trò của trang (RIGCHECK.ROLE23, 34_rigcheck.js): 20 tên đã xác minh +
     3 chưa xác định tên — không bịa tên. Trong 20 tên, 'root' không phải xương
     khớp; 19 vai trò còn lại + toe_L/toe_R = 21 vai trò khớp map được. */
  const ROLES21 = ['hips', 'spine', 'chest', 'neck', 'head',
    'shoulder_L', 'shoulder_R', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R',
    'hand_L', 'hand_R', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R',
    'foot_L', 'foot_R', 'toe_L', 'toe_R'];
  const ROLE_VI = { hips: 'Hông', spine: 'Cột sống', chest: 'Ngực', neck: 'Cổ', head: 'Đầu',
    shoulder_L: 'Vai trái', shoulder_R: 'Vai phải', upperarm_L: 'Cánh tay trái', upperarm_R: 'Cánh tay phải',
    lowerarm_L: 'Cẳng tay trái', lowerarm_R: 'Cẳng tay phải', hand_L: 'Bàn tay trái', hand_R: 'Bàn tay phải',
    upperleg_L: 'Đùi trái', upperleg_R: 'Đùi phải', lowerleg_L: 'Cẳng chân trái', lowerleg_R: 'Cẳng chân phải',
    foot_L: 'Bàn chân trái', foot_R: 'Bàn chân phải', toe_L: 'Ngón chân trái', toe_R: 'Ngón chân phải' };

  const DEFAULTS = { speed: 1, amplitude: 1, footLock: true, hipLiftMm: 0, loopSmooth: 0,
    trimStart: 0, trimEnd: null, mirror: false, chibi: true, root: 'auto' };

  const st = { source: null, last: null, compareSaved: null, history: [] };
  try { st.history = JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(LS_KEY)) || '[]') || []; }
  catch (e) { st.history = []; }

  /* ---------------- nạp nguồn ----------------
     File mẫu trên kho (v8-fix 2026-12-04): trong samples/ của repo CHỈ CÓ
     walk_tripo.bvh — các file .fbx/.glb mẫu chưa được đưa lên kho nên KHÔNG
     được trỏ cứng vào chúng nữa (từng gây HTTP 404 trên trang live).
     • .bvh: đọc bằng BVH.parse (04) rồi đổi cm → m (BVH ghi theo cm,
       BVH.write dùng scale 100; trang dùng mét) — gồm cả vị trí gốc theo
       frame — và đặt vị trí nghỉ của gốc = frame 0 (BVH ghi gốc ở OFFSET 0,
       nếu không retarget tính nhầm chiều cao hông thành root motion);
       rồi tính lại ibm.
     • .glb/.fbx: IMPORT.parseBuffer như trước.
     • Mẫu tạo sẵn: loadSynthSample() dựng clip Đi bộ bằng thủ tục
       (synthSourceAnim, đã dùng trong selfCheck) — luôn chạy, không cần file. */
  function sourceSummary() {
    if (!st.source) return null;
    const sc = st.source.sc;
    return { name: st.source.name, fileName: st.source.fileName, joints: sc.joints.length,
      height: (() => { try { return +SK.height(sc).h.toFixed(2); } catch (e) { return null; } })(),
      clips: (sc.anims || []).map(a => ({ name: a.name, frames: a.n, fps: a.fps, dur: +(a.n / a.fps).toFixed(2) })),
      rolesFound: Object.keys(SK.roles(sc)).length };
  }
  function normalizeBVH(sc) {
    for (const nd of sc.nodes) if (nd.t) nd.t = nd.t.map(v => v / 100);
    for (const a of sc.anims || []) for (const tr of a.tracks.values())
      if (tr.t) for (let i = 0; i < tr.t.length; i++) tr.t[i] /= 100;
    // BVH ghi gốc ở OFFSET 0,0,0 và dồn toàn bộ chiều cao hông vào kênh vị
    // trí — tư thế nghỉ của file vì vậy có hông ở Y=0, khiến retarget tính
    // nhầm cả chiều cao hông thành root motion (bàn chân đích lơ lửng ~700 mm).
    // Đặt vị trí nghỉ của gốc = vị trí frame 0 để nghỉ khớp với clip.
    outer: for (const a of sc.anims || []) for (const [j, tr] of a.tracks) {
      if (tr.t) { sc.nodes[j].t = [tr.t[0], tr.t[1], tr.t[2]]; break outer; }
    }
    const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j]));
    return sc;
  }
  async function loadSourceBuffer(buf, name) {
    if (/\.bvh$/i.test(name || '')) {
      if (typeof BVH === 'undefined' || typeof BVH.parse !== 'function')
        return { ok: false, missing: ['chưa có BVH.parse để đọc file .bvh'] };
      let sc;
      try { sc = BVH.parse(new TextDecoder('utf-8').decode(buf)); }
      catch (e) { return { ok: false, missing: ['không đọc được file BVH "' + name + '": ' + e.message] }; }
      sc.name = (name || 'bvh').replace(/\.[^.]+$/, '');
      normalizeBVH(sc);
      st.source = { sc, name: sc.name, fileName: name };
      return { ok: true, ...sourceSummary() };
    }
    if (typeof IMPORT === 'undefined' || typeof IMPORT.parseBuffer !== 'function')
      return { ok: false, missing: ['chưa có IMPORT.parseBuffer'] };
    const { sc } = await IMPORT.parseBuffer(buf, name, {});
    st.source = { sc, name: sc.name || name.replace(/\.[^.]+$/, ''), fileName: name };
    return { ok: true, ...sourceSummary() };
  }
  async function loadSourceFile(file) {
    const buf = await file.arrayBuffer();
    return loadSourceBuffer(buf, file.name);
  }
  const PICK_HINT = 'Hãy bấm "Chọn file FBX / BVH nguồn…" ở trên và chọn file trên máy của bạn.';
  async function loadSourceSample(url) {
    let res;
    try { res = await fetch(url); }
    catch (e) { return { ok: false, missing: ['không tải được ' + url + ' (' + (e.message || 'lỗi mạng') + '). ' + PICK_HINT] }; }
    if (!res.ok) return { ok: false, notFound: res.status === 404,
      missing: ['File mẫu "' + url + '" chưa có trên trang (máy chủ báo HTTP ' + res.status + ') — file này chưa được đưa lên kho. ' + PICK_HINT] };
    const buf = await res.arrayBuffer();
    return loadSourceBuffer(buf, url.split('/').pop());
  }
  /* Mẫu Đi bộ tạo sẵn bằng thủ tục (dùng đúng synthSourceAnim của selfCheck):
     luôn chạy được, không cần file — nút mẫu chính sau khi 2 file .fbx mẫu
     bị gỡ khỏi trang vì chưa có trên kho. */
  function loadSynthSample() {
    if (typeof RIG === 'undefined' || typeof POSE === 'undefined' || typeof SK === 'undefined')
      return { ok: false, missing: ['chưa có RIG/POSE/SK để dựng mẫu tạo sẵn'] };
    const src = RIG.build(RIG.defaults('normal'), 'mixamo', false);
    src.anims = [synthSourceAnim(src)];
    st.source = { sc: src, name: 'synth-mixamo', fileName: 'Đi bộ (tạo sẵn)' };
    return { ok: true, ...sourceSummary() };
  }
  function listSourceClips() { return st.source ? (st.source.sc.anims || []).map(a => a.name) : []; }
  function findClip(sc, name) {
    const anims = sc.anims || [];
    if (name == null) return anims[0] || null;
    return anims.find(a => a.name === name) || anims.find(a => a.name && a.name.toLowerCase() === String(name).toLowerCase()) || null;
  }

  /* ---------------- map vai trò nguồn → đích ---------------- */
  function buildRoleMap(srcSc, tgtSc) {
    const Rs = SK.roles(srcSc), Rt = SK.roles(tgtSc);
    const map = (typeof CTRL !== 'undefined' && CTRL.autoMap) ? CTRL.autoMap(srcSc, tgtSc) : {};
    const rows = [];
    for (const role of ROLES21) {
      const sj = Rs[role], tj = Rt[role];
      const sName = sj != null ? srcSc.nodes[sj].name : null;
      const tName = tj != null ? tgtSc.nodes[tj].name : null;
      let status, conf;
      if (sj == null) { status = 'src-missing'; conf = 0; }
      else if (tj == null) { status = 'tgt-missing'; conf = 0; }
      else if (map[tName] === sName) { status = 'role'; conf = 1; }
      else if (map[tName]) { status = 'name'; conf = 0.7; }
      else { status = 'unmapped'; conf = 0; }
      rows.push({ role, vi: ROLE_VI[role], src: sName, tgt: tName, mapped: map[tName] || null, status, conf });
    }
    const mapped = rows.filter(r => r.status === 'role' || r.status === 'name').length;
    const confMean = rows.length ? rows.reduce((s, r) => s + r.conf, 0) / rows.length : 0;
    return { map, rows, mapped, total: rows.length, missing: rows.filter(r => r.conf === 0),
      confMean: +confMean.toFixed(2) };
  }

  /* ---------------- đo ---------------- */
  /* Độ cao bàn chân lúc chạm đất (mm). groundY = cao độ ngón chân lúc nghỉ
     (lúc nghỉ bàn chân chạm đất); contact = frame mà bàn chân thấp nhất trong
     clip (trong 25 mm so với min). belowGround = frame bàn chân chìm dưới đất. */
  function measureFootContact(sc, anim) {
    const R = SK.roles(sc), W0 = SK.worldRest(sc);
    const groundY = [R.toe_L, R.toe_R].map(j => j != null ? M.m4pos(W0[j])[1] : null).filter(v => v != null);
    const gy = groundY.length ? Math.min(...groundY)
      : (R.foot_L != null ? M.m4pos(W0[R.foot_L])[1] : 0);
    const perFrame = [];
    for (let k = 0; k < anim.n; k++) {
      const W = SK.worldAt(sc, anim, k);
      const ys = [];
      for (const s of ['L', 'R']) {
        const tj = R['toe_' + s], fj = R['foot_' + s];
        if (tj != null) ys.push(M.m4pos(W[tj])[1]);
        else if (fj != null) ys.push(M.m4pos(W[fj])[1]);
      }
      perFrame.push(ys.length ? Math.min(...ys) : null);
    }
    const vals = perFrame.filter(v => v != null);
    const minY = vals.length ? Math.min(...vals) : null;
    const contact = perFrame.map((v, k) => ({ k, y: v })).filter(e => e.y != null && minY != null && e.y <= minY + 0.025);
    const below = perFrame.map((v, k) => ({ k, y: v })).filter(e => e.y != null && e.y < gy - 0.001);
    return { groundYmm: +(gy * 1000).toFixed(1),
      minYmm: minY == null ? null : +((minY - gy) * 1000).toFixed(1),
      contactFrames: contact.map(e => e.k),
      contactMinYmm: contact.length ? +((Math.min(...contact.map(e => e.y)) - gy) * 1000).toFixed(1) : null,
      belowGroundFrames: below.length,
      belowGroundMaxMm: below.length ? +((gy - Math.min(...below.map(e => e.y))) * 1000).toFixed(1) : 0 };
  }
  /* Độ lệch khớp nối đầu–cuối (nối vòng): vị trí thế giới frame 0 vs frame cuối. */
  function measureSeam(sc, anim) {
    if (!anim || anim.n < 2) return { ok: false, missing: ['clip < 2 frame'] };
    const W0 = SK.worldAt(sc, anim, 0), W1 = SK.worldAt(sc, anim, anim.n - 1);
    let maxMm = 0, sum = 0, n = 0, maxDeg = 0;
    for (const j of sc.joints) {
      const d = M.dist(M.m4pos(W0[j]), M.m4pos(W1[j])) * 1000;
      maxMm = Math.max(maxMm, d); sum += d; n++;
      const tr = anim.tracks.get(j);
      if (tr && tr.r) {
        const q0 = Array.from(tr.r.subarray(0, 4)), q1 = Array.from(tr.r.subarray((anim.n - 1) * 4, anim.n * 4));
        maxDeg = Math.max(maxDeg, M.qangle(q0, q1) * M.R2D);
      }
    }
    return { maxMm: +maxMm.toFixed(1), meanMm: +(sum / Math.max(n, 1)).toFixed(1), maxDeg: +maxDeg.toFixed(1), frames: anim.n };
  }
  /* Tay xuyên thân: khoảng trống nhỏ nhất (mm) từ khớp tay tới mặt thân, đo bằng
     hồ sơ thân lúc nghỉ của WEAPONS (dời theo hông từng frame). < 0 = xuyên. */
  function measureHandPen(sc, anim) {
    const W = (typeof WEAPONS !== 'undefined' && WEAPONS.bodyProfile && WEAPONS.clearanceAt) ? WEAPONS : null;
    if (!W) return { ok: false, missing: ['chưa có WEAPONS.bodyProfile/clearanceAt để đo xuyên thân'] };
    let prof = null;
    try { prof = W.bodyProfile(sc); } catch (e) { prof = null; }
    if (!prof || prof.nPts < 20) return { ok: false, missing: ['không đo được hồ sơ thân (thiếu hông/đầu/mesh)'] };
    const R = SK.roles(sc);
    const hipsRest = M.m4pos(SK.worldRest(sc)[R.hips]);
    let minClear = Infinity, below = 0, total = 0;
    for (let k = 0; k < anim.n; k++) {
      const Wm = SK.worldAt(sc, anim, k);
      const hipDelta = M.sub(M.m4pos(Wm[R.hips]), hipsRest);
      for (const s of ['L', 'R']) {
        const hj = R['hand_' + s]; if (hj == null) continue;
        const clear = W.clearanceAt(prof, M.sub(M.m4pos(Wm[hj]), hipDelta)) * 1000;
        total++;
        if (clear < minClear) minClear = clear;
        if (clear < 0) below++;
      }
    }
    return { ok: true, method: 'weapons-profile', minClearMm: +minClear.toFixed(1),
      framesBelow0: below, pctBelow0: total ? +((100 * below / total).toFixed(1)) : 0, samples: total };
  }

  /* Đổi độ dời theo Y THẾ GIỚI thành độ dời cục bộ của hông. BẮT BUỘC vì cha của
     hông có thể xoay (vd. hòa thượng: cha là Armature.001 — dời t[1] cục bộ là
     dời NGANG theo thế giới, không nâng được chân; đã đo: nâng t[1] +16,8 mm mà
     bàn chân không nhúc nhích). Dùng xoay thế giới của cha ở frame đó. */
  function hipsLocalDelta(sc, anim, k, dyWorld) {
    const R = SK.roles(sc), hips = R.hips; if (hips == null) return [0, dyWorld, 0];
    const parent = sc.nodes[hips].parent;
    if (parent == null) return [0, dyWorld, 0];
    const Wp = SK.worldAt(sc, anim, k)[parent];
    const Rp = M.m4rot3(Wp);
    return M.m3v(M.m3T(Rp), [0, dyWorld, 0]);
  }
  function addHipsWorldY(sc, anim, k, dyWorld) {
    const R = SK.roles(sc), hips = R.hips; if (hips == null) return false;
    const tr = anim.tracks.get(hips);
    if (!tr || !tr.t) return false;
    const d = hipsLocalDelta(sc, anim, k, dyWorld);
    for (let c = 0; c < 3; c++) tr.t[k * 3 + c] += d[c];
    return true;
  }
  /* ---------------- hậu xử lý trên clip đã retarget ----------------
     Mọi bước chỉ sửa track của clip MỚI (clip nguồn + rig đích không đổi). */
  function applyAmplitude(sc, anim, amp) {
    if (amp == null || Math.abs(amp - 1) < 1e-6) return { applied: false };
    for (const [j, tr] of anim.tracks) {
      if (!tr.r) continue;
      const rest = sc.nodes[j].r;
      for (let k = 0; k < anim.n; k++) {
        const q = Array.from(tr.r.subarray(k * 4, k * 4 + 4));
        tr.r.set(M.qslerp(rest, q, amp), k * 4);
      }
    }
    return { applied: true, amp };
  }
  /* Hiệu chuẩn chibi theo CHIBI.BODY_PRESETS: hãm xoay cột sống về spineCap,
     trễ xoay đầu theo headLag, hạ hông theo comDrop. Chỉ áp khi đích là chibi. */
  function applyChibiCalib(sc, anim) {
    if (typeof CHIBI === 'undefined' || !CHIBI.isChibi || !CHIBI.BODY_PRESETS) return { applied: false, reason: 'chưa có CHIBI' };
    let ch = null;
    try { ch = CHIBI.isChibi(sc); } catch (e) { ch = null; }
    if (!ch || !ch.ok) return { applied: false, reason: 'đích không phải chibi (' + (ch ? ch.reason : '?') + ')' };
    const preset = CHIBI.presetFor ? CHIBI.presetFor(ch.headRatio) : 'chibi3';
    const body = CHIBI.BODY_PRESETS[preset] || CHIBI.BODY_PRESETS.chibi3;
    const R = SK.roles(sc);
    let clamped = 0;
    for (const role of ['spine', 'chest']) {
      const j = R[role]; if (j == null) continue;
      const tr = anim.tracks.get(j); if (!tr || !tr.r) continue;
      const rest = sc.nodes[j].r;
      for (let k = 0; k < anim.n; k++) {
        const q = Array.from(tr.r.subarray(k * 4, k * 4 + 4));
        const ang = M.qangle(rest, q) * M.R2D;
        if (ang > body.spineCap) { tr.r.set(M.qslerp(rest, q, body.spineCap / ang), k * 4); clamped++; }
      }
    }
    const hj = R.head;
    if (hj != null) {
      const tr = anim.tracks.get(hj);
      if (tr && tr.r) { const rest = sc.nodes[hj].r;
        for (let k = 0; k < anim.n; k++) { const q = Array.from(tr.r.subarray(k * 4, k * 4 + 4)); tr.r.set(M.qslerp(rest, q, 1 - body.headLag), k * 4); } }
    }
    let H = 1; try { H = SK.height(sc).h || 1; } catch (e) { /* giữ 1 */ }
    const hips = R.hips;
    if (hips != null) { const tr = anim.tracks.get(hips);
      if (tr && tr.t) for (let k = 0; k < anim.n; k++) { const d = hipsLocalDelta(sc, anim, k, -body.comDrop * H);
        for (let c = 0; c < 3; c++) tr.t[k * 3 + c] += d[c]; } }
    return { applied: true, preset, spineCap: body.spineCap, headLag: body.headLag, comDrop: body.comDrop, clampedFrames: clamped };
  }
  /* Khóa chân: ở frame chạm đất, dời hông theo Y để bàn chân thấp nhất chạm
     đúng mặt đất (groundY lúc nghỉ). Độ dời tính ĐÚNG từng frame cho MỌI frame:
     d[k] = max(0, groundY − minFootY[k]), kẹp [0, +80] mm — KHÔNG ngưỡng chọn
     frame, KHÔNG làm mượt trung bình. Lý do (đã đo): bàn chân chạm đất chỉ
     1–2 frame nên làm mượt ±2 frame pha loãng độ nâng còn ~20% (−48,8 → −10,4
     mm); ngưỡng 25 mm thì tạo bậc nhảy ở biên. Quỹ đạo bàn chân vốn mượt nên
     d[k] đã mượt sẵn. Chỉ nâng, không hạ (xem ghi chú ở clamp dưới).
     Độ dời đổi sang khung cục bộ của hông (hipsLocalDelta) — cha hông có thể
     xoay nên không được cộng thẳng vào t[1]. Chạy 2 pass cho chắc (pass 2
     thường ≈ không đổi). */
  function applyFootLock(sc, anim) {
    const before = measureFootContact(sc, anim);
    const R = SK.roles(sc);
    const hips = R.hips; if (hips == null) return { applied: false, reason: 'thiếu hông', before };
    const tr = anim.tracks.get(hips);
    if (!tr || !tr.t) return { applied: false, reason: 'hông không có track tịnh tiến', before };
    const gy = before.groundYmm / 1000;
    let maxLift = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < anim.n; k++) {
        const W = SK.worldAt(sc, anim, k);
        const ys = [];
        for (const s of ['L', 'R']) {
          const tj = R['toe_' + s], fj = R['foot_' + s];
          if (tj != null) ys.push(M.m4pos(W[tj])[1]);
          else if (fj != null) ys.push(M.m4pos(W[fj])[1]);
        }
        if (!ys.length) continue;
        // chỉ nâng, không hạ: bàn chân cao hơn mặt đất là do chân vung thật —
        // hạ hông xuống sẽ dìm frame thấp nhất sâu hơn (đã đo: độ dời âm làm
        // min −3,1 → −6,4 mm).
        const d = clamp(gy - Math.min(...ys), 0, 0.08);
        if (d > 0 && addHipsWorldY(sc, anim, k, d)) maxLift = Math.max(maxLift, d * 1000);
      }
    }
    const after = measureFootContact(sc, anim);
    return { applied: true, before, after, maxLiftMm: +maxLift.toFixed(1) };
  }
  function applyHipLift(sc, anim, mm) {
    if (!mm) return { applied: false };
    const R = SK.roles(sc), hips = R.hips; if (hips == null) return { applied: false, reason: 'thiếu hông' };
    const tr = anim.tracks.get(hips);
    if (!tr || !tr.t) return { applied: false, reason: 'hông không có track tịnh tiến' };
    for (let k = 0; k < anim.n; k++) addHipsWorldY(sc, anim, k, mm / 1000);
    return { applied: true, mm };
  }
  function trimAnim(anim, start, end) {
    const n0 = anim.n;
    const s = clamp(Math.round(start || 0), 0, n0 - 1);
    const e = end == null ? n0 : clamp(Math.round(end), s + 1, n0);
    if (s === 0 && e === n0) return { anim, applied: false };
    const out = { name: anim.name, fps: anim.fps, n: e - s, tracks: new Map() };
    for (const [j, tr] of anim.tracks) {
      const nt = {};
      if (tr.r) { nt.r = new Float32Array(out.n * 4); nt.r.set(tr.r.subarray(s * 4, e * 4)); }
      if (tr.t) { nt.t = new Float32Array(out.n * 3); nt.t.set(tr.t.subarray(s * 3, e * 3)); }
      out.tracks.set(j, nt);
    }
    return { anim: out, applied: true, from: n0, to: out.n };
  }
  function resampleAnim(anim, speed) {
    if (speed == null || Math.abs(speed - 1) < 1e-6) return { anim, applied: false };
    const n2 = Math.max(2, Math.round(anim.n / speed));
    const out = { name: anim.name, fps: anim.fps, n: n2, tracks: new Map() };
    for (const [j, tr] of anim.tracks) {
      const nt = {};
      if (tr.r) { nt.r = new Float32Array(n2 * 4);
        for (let k = 0; k < n2; k++) { const f = k * (anim.n - 1) / (n2 - 1), k0 = Math.floor(f), k1 = Math.min(k0 + 1, anim.n - 1), u = f - k0;
          nt.r.set(M.qslerp(Array.from(tr.r.subarray(k0 * 4, k0 * 4 + 4)), Array.from(tr.r.subarray(k1 * 4, k1 * 4 + 4)), u), k * 4); } }
      if (tr.t) { nt.t = new Float32Array(n2 * 3);
        for (let k = 0; k < n2; k++) { const f = k * (anim.n - 1) / (n2 - 1), k0 = Math.floor(f), k1 = Math.min(k0 + 1, anim.n - 1), u = f - k0;
          for (let c = 0; c < 3; c++) nt.t[k * 3 + c] = tr.t[k0 * 3 + c] * (1 - u) + tr.t[k1 * 3 + c] * u; } }
      out.tracks.set(j, nt);
    }
    return { anim: out, applied: true, from: anim.n, to: n2 };
  }
  /* Làm mượt khớp nối vòng: blend nBlend frame cuối về frame đầu (xoay slerp,
     tịnh tiến lerp), trọng số dốc 0→1 để frame cuối ≈ frame đầu. */
  function applyLoopSmooth(sc, anim, nBlend) {
    if (!nBlend || nBlend < 2 || anim.n < 4) return { applied: false };
    const n = Math.min(Math.round(nBlend), anim.n - 1);
    const before = measureSeam(sc, anim);
    for (const [j, tr] of anim.tracks) {
      if (tr.r) { const q0 = Array.from(tr.r.subarray(0, 4));
        for (let i = 0; i < n; i++) { const k = anim.n - n + i, w = (i + 1) / n;
          tr.r.set(M.qslerp(Array.from(tr.r.subarray(k * 4, k * 4 + 4)), q0, w), k * 4); } }
      if (tr.t) { const t0 = [tr.t[0], tr.t[1], tr.t[2]];
        for (let i = 0; i < n; i++) { const k = anim.n - n + i, w = (i + 1) / n;
          for (let c = 0; c < 3; c++) tr.t[k * 3 + c] = tr.t[k * 3 + c] * (1 - w) + t0[c] * w; } }
    }
    const after = measureSeam(sc, anim);
    return { applied: true, frames: n, before, after };
  }

  /* ---------------- mô phỏng 1 clip ---------------- */
  function simulate(clipName, tgtSc, opts = {}) {
    const o = { ...DEFAULTS, ...opts };
    const srcSc = o.srcSc || (st.source && st.source.sc);
    if (!srcSc) return { ok: false, missing: ['chưa nạp file FBX nguồn — chọn file nguồn trước'] };
    if (!tgtSc) return { ok: false, missing: ['chưa có nhân vật đích'] };
    const clip = findClip(srcSc, clipName);
    if (!clip) return { ok: false, missing: ['nguồn không có clip "' + clipName + '" (có: ' + (srcSc.anims || []).map(a => a.name).join(', ') + ')'] };
    if (typeof CTRL === 'undefined' || typeof CTRL.retarget !== 'function')
      return { ok: false, missing: ['chưa có CTRL.retarget'] };
    const roleMap = buildRoleMap(srcSc, tgtSc);
    if (!roleMap.mapped) return { ok: false, missing: ['không map được vai trò nào giữa nguồn và đích'], roleMap };
    const rtOpts = { name: clip.name + '_sim', mirror: !!o.mirror };
    if (o.root === 'inplace') rtOpts.root = 'inplace';
    else if (o.root === 'none') rtOpts.root = 'none';
    const rt = CTRL.retarget(srcSc, clip, tgtSc, roleMap.map, rtOpts);
    let anim = rt.anim;
    const steps = {};
    steps.amplitude = applyAmplitude(tgtSc, anim, o.amplitude);
    steps.chibi = o.chibi ? applyChibiCalib(tgtSc, anim) : { applied: false, reason: 'tắt hiệu chuẩn chibi' };
    const trim = trimAnim(anim, o.trimStart, o.trimEnd);
    anim = trim.anim; steps.trim = trim;
    const sp = resampleAnim(anim, o.speed);
    anim = sp.anim; steps.speed = sp;
    // THỨ TỰ BẮT BUỘC: khóa chân TRƯỚC làm mượt nối vòng — loopSmooth blend
    // frame cuối về frame 0 (cả xoay lẫn tịnh tiến hông); frame 0 đã khóa chân
    // đúng mặt đất nên frame cuối blend về đó cũng đúng mặt đất, nối vòng ≈ 0.
    // (Đã đo: khóa chân sau loopSmooth thì độ nâng 2 frame biên lệch nhau,
    // nối vòng 23,1 mm.)
    steps.footLock = o.footLock ? applyFootLock(tgtSc, anim) : { applied: false, reason: 'tắt khóa chân' };
    steps.hipLift = applyHipLift(tgtSc, anim, o.hipLiftMm);
    steps.loop = applyLoopSmooth(tgtSc, anim, o.loopSmooth);
    const measures = {
      foot: steps.footLock.applied ? { before: steps.footLock.before, after: steps.footLock.after, maxLiftMm: steps.footLock.maxLiftMm }
        : measureFootContact(tgtSc, anim),
      seam: measureSeam(tgtSc, anim),
      seamBeforeLoop: steps.loop.applied ? steps.loop.before : null,
      pen: measureHandPen(tgtSc, anim),
      sourceFoot: measureFootContact(srcSc, clip),
      sourceSeam: measureSeam(srcSc, clip),
      sourcePen: measureHandPen(srcSc, clip),
    };
    const res = { ok: true, anim, clipName: clip.name, sourceName: (o.srcSc || st.source.sc).name, targetName: tgtSc.name,
      frames: anim.n, fps: anim.fps, dur: +(anim.n / anim.fps).toFixed(2), scale: rt.scale,
      roleMap, steps, measures, settings: o };
    st.last = res;
    saveHistory({ time: new Date().toISOString(), source: o.srcSc ? (o.srcSc.name || 'nguồn chéo') : st.source.fileName, target: tgtSc.name,
      clip: clip.name, settings: o, frames: anim.n,
      footMinMm: measures.foot.after ? measures.foot.after.minYmm : measures.foot.minYmm,
      seamMaxMm: measures.seam.maxMm, mapped: roleMap.mapped + '/' + roleMap.total });
    return res;
  }
  async function simulateAll(clipNames, tgtSc, opts = {}, onProgress = () => {}) {
    const names = clipNames === 'all' ? listSourceClips() : clipNames;
    const out = [];
    for (let i = 0; i < names.length; i++) {
      onProgress({ i, total: names.length, clip: names[i], pct: Math.round(100 * i / names.length) });
      await new Promise(r => setTimeout(r, 0));
      try { out.push(simulate(names[i], tgtSc, opts)); }
      catch (e) { out.push({ ok: false, clipName: names[i], missing: [e.message] }); }
      onProgress({ i: i + 1, total: names.length, clip: names[i], pct: Math.round(100 * (i + 1) / names.length) });
    }
    return out;
  }

  /* ---------------- vũ khí nguồn ----------------
     Phát hiện vũ khí trong FBX nguồn: mesh có đa số đỉnh ăn weight tay, hoặc
     mesh không skin gắn dưới tay, hoặc tên mesh/node gợi vũ khí. Không có →
     báo rõ, KHÔNG bịa vũ khí. */
  function detectSourceWeapon(srcSc) {
    if (!srcSc || !srcSc.nodes || !srcSc.joints) return { found: false, reason: 'chưa nạp file FBX nguồn — không có gì để tìm vũ khí.' };
    const R = SK.roles(srcSc);
    const handJoints = new Set();
    for (const s of ['L', 'R']) {
      const hj = R['hand_' + s]; if (hj == null) continue;
      const st2 = [hj];
      while (st2.length) { const j = st2.pop(); handJoints.add(j);
        for (const c of srcSc.nodes[j].children) if (srcSc.joints.includes(c)) st2.push(c); }
    }
    const WEAPON_NAME = /weapon|sword|katana|blade|staff|stick|spear|dao|bow|axe|fan|club|gậy|kiếm|đao|thương|côn|quạt|trượng/i;
    let best = null;
    for (const m of srcSc.meshes || []) {
      let handVerts = 0, total = 0, score = 0;
      if (m.wgt && m.jnt && m.pos) {
        total = m.pos.length / 3;
        for (let v = 0; v < total; v++) {
          let bj = -1, bw = 0;
          for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > bw) { bw = w; bj = m.jnt[v * 4 + c]; } }
          if (bw > 0 && handJoints.has(srcSc.joints[bj])) handVerts++;
        }
        if (total && handVerts / total > 0.5) score = handVerts / total;
      }
      if (WEAPON_NAME.test(m.name || '')) score = Math.max(score, 0.9);
      if (score > 0 && (!best || score > best.score)) best = { mesh: m.name, verts: total, handVerts, score: +score.toFixed(2) };
    }
    if (!best) return { found: false, reason: 'FBX nguồn không có mesh vũ khí (không mesh nào ăn weight tay / tên vũ khí) — mô phỏng tay không, không bịa vũ khí.' };
    const nm = (best.mesh || '').toLowerCase();
    const type = /staff|stick|gậy|trượng|côn|club/i.test(nm) ? 'staff'
      : /spear|thương/i.test(nm) ? 'spear' : /dao|đao/i.test(nm) ? 'dao'
      : /bow|cung/i.test(nm) ? 'bow' : /axe|rìu/i.test(nm) ? 'axe'
      : /fan|quạt/i.test(nm) ? 'fan' : 'sword';
    return { found: true, type, ...best };
  }
  function simulateWeapon(clipName, tgtSc, opts = {}) {
    const srcSc = opts.srcSc || (st.source && st.source.sc);
    if (!srcSc) return { ok: false, missing: ['chưa nạp file FBX nguồn'] };
    const det = detectSourceWeapon(srcSc);
    if (!det.found) return { ok: false, weapon: det, missing: [det.reason] };
    if (typeof WEAPONS === 'undefined' || typeof WEAPONS.attach !== 'function')
      return { ok: false, weapon: det, missing: ['chưa có WEAPONS.attach để gắn vũ khí lên đích'] };
    const att = WEAPONS.attach(tgtSc, det.type, { hand: 'R' });
    if (!att.ok) return { ok: false, weapon: det, missing: ['không gắn được vũ khí lên đích: ' + (att.missing || []).join('; ')] };
    const res = simulate(clipName, tgtSc, opts);
    return { ...res, weapon: { ...det, attached: att.label || det.type } };
  }

  /* ---------------- xem trước so sánh nguồn ↔ đích ----------------
     Đổi target tạm thời (giữ lại đích cũ + clip cũ để khôi phục). Nút "Xem
     nguồn" / "Xem đích" trong panel gọi 2 hàm này.
     BUG 2 (2026-12-04): setTarget() là async — bản cũ gọi mà KHÔNG await,
     rồi gọi setAnim() ngay; phần đuôi setTarget chạy sau (await VIEW.add)
     đặt S.anim = null rồi `if (S.take) solveNow()` giải lại take demo cũ
     ("Mocap" 61f) và ghi đè S.anim → cả 3 nút xuất sau đó đều xuất nhầm
     clip demo. Sửa ở mức gốc: (1) await setTarget, (2) truyền
     { skipAutoSolve: true } để setTarget không giải lại take cũ khi chỉ
     đổi rig để xem trước; setAnim() chạy sau await nên không bị ghi đè. */
  async function showSource(clipName) {
    const a0 = A(); if (!a0 || !st.source) return { ok: false, missing: ['chưa nạp nguồn'] };
    const clip = findClip(st.source.sc, clipName);
    if (!clip) return { ok: false, missing: ['nguồn không có clip'] };
    if (!st.compareSaved) st.compareSaved = { target: a0.S.target, anim: a0.S.anim };
    await a0.setTarget(st.source.sc, { skipAutoSolve: true });
    a0.setAnim(clip);
    return { ok: true, view: 'source', clip: clip.name };
  }
  async function showTarget() {
    const a0 = A(); if (!a0) return { ok: false, missing: ['chưa có BVHAPP'] };
    if (!st.compareSaved) return { ok: false, missing: ['không có đích đã lưu (chưa bấm "Xem nguồn")'] };
    const saved = st.compareSaved; st.compareSaved = null;
    if (saved.target) await a0.setTarget(saved.target, { skipAutoSolve: true });
    // Sau await, S.target chắc chắn là saved.target (setTarget đặt đồng bộ
    // ở đầu hàm) nên chỉ cần chọn clip: ưu tiên clip vừa mô phỏng, nếu
    // không có thì khôi phục clip đã lưu lúc bấm "Xem nguồn".
    if (st.last && st.last.anim) a0.setAnim(st.last.anim);
    else if (saved.anim) a0.setAnim(saved.anim);
    return { ok: true, view: 'target' };
  }
  function applyToViewport() {
    const a0 = A();
    if (!a0 || !st.last || !st.last.anim) return { ok: false, missing: ['chưa có kết quả mô phỏng'] };
    a0.setAnim(st.last.anim);
    return { ok: true, clip: st.last.anim.name, frames: st.last.anim.n };
  }

  /* ---------------- xuất (đúng đường xuất đã có) ---------------- */
  function exportBVH(sc, anim) {
    if (typeof BVH === 'undefined' || typeof BVH.write !== 'function') return { ok: false, missing: ['chưa có BVH.write'] };
    const text = BVH.write(sc, anim, { scale: 100 });
    let verify = null;
    try { const back = BVH.parse(text); verify = { ok: true, frames: back.anims[0].n, joints: back.joints.length }; }
    catch (e) { verify = { ok: false, error: e.message }; }
    return { ok: true, kind: 'bvh', text, bytes: text.length, verify };
  }
  function exportGLB(sc, anim) {
    if (typeof GLTF === 'undefined' || typeof GLTF.write !== 'function') return { ok: false, missing: ['chưa có GLTF.write'] };
    const bytes = GLTF.write(sc, { anims: [anim], keepOriginal: false });
    let verify = null;
    try { const back = GLTF.parse(bytes.buffer.slice ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes); verify = { ok: true, joints: back.joints.length, clips: (back.anims || []).length }; }
    catch (e) { verify = { ok: false, error: e.message }; }
    return { ok: true, kind: 'glb', bytes, byteLength: bytes.byteLength, verify };
  }
  function exportFBX(sc, anim) {
    if (typeof FBX === 'undefined' || typeof FBX.write !== 'function') return { ok: false, missing: ['chưa có FBX.write'] };
    const bytes = FBX.write(sc, [anim], { withMesh: false, name: anim.name });
    return { ok: true, kind: 'fbx', bytes, byteLength: bytes.byteLength, verify: null, note: 'FBX xuất bằng FBX.write của trang; kiểm parse lại trong probe trình duyệt (FBX.parse async).' };
  }

  /* ---------------- lịch sử ---------------- */
  function saveHistory(entry) {
    st.history.unshift({ id: 'ms' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), ...entry });
    st.history = st.history.slice(0, MAX_HISTORY);
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(LS_KEY, JSON.stringify(st.history)); } catch (e) { /* bộ nhớ đầy/khóa: giữ trong RAM */ }
    return st.history[0];
  }
  function listHistory() { return st.history.slice(); }
  function clearHistory() {
    st.history = [];
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(LS_KEY); } catch (e) { /* bỏ qua */ }
    return { ok: true };
  }
  function rerunHistory(id, tgtSc) {
    const e = st.history.find(h => h.id === id);
    if (!e) return { ok: false, missing: ['không có mục lịch sử ' + id] };
    if (!st.source || st.source.fileName !== e.source)
      return { ok: false, missing: ['cần nạp lại file nguồn "' + e.source + '" rồi mới mở lại được mục này'] };
    return simulate(e.clip, tgtSc, e.settings || {});
  }

  /* ---------------- tự kiểm ----------------
     Chạy được cả Node (không cần file mẫu) lẫn trình duyệt: dựng 2 rig tổng hợp
     (Mixamo người thường → Tripo chibi), tạo clip nguồn tổng hợp 40 frame rồi
     mô phỏng + đo + xuất BVH/GLB parse lại. */
  function synthSourceAnim(sc) {
    const R = SK.roles(sc);
    const anim = POSE.restAnim(sc, 40, 30, 'SynthWalk');
    for (let k = 0; k < 40; k++) {
      const p = POSE.sample(sc, anim, 0);
      const ph = (k / 40) * Math.PI * 2;
      const sw = Math.sin(ph), sw2 = Math.sin(ph + Math.PI);
      const setE = (role, e) => { const j = R[role]; if (j != null) POSE.setLocalEuler(p, j, e); };
      setE('upperleg_L', [sw * 18, 0, 0]); setE('upperleg_R', [sw2 * 18, 0, 0]);
      setE('lowerleg_L', [Math.max(0, -sw) * 25, 0, 0]); setE('lowerleg_R', [Math.max(0, -sw2) * 25, 0, 0]);
      setE('upperarm_L', [sw2 * 12, 0, 0]); setE('upperarm_R', [sw * 12, 0, 0]);
      setE('foot_L', [Math.max(0, sw) * 15, 0, 0]); setE('foot_R', [Math.max(0, sw2) * 15, 0, 0]);
      if (R.hips != null) p.t[R.hips][1] += Math.abs(Math.cos(ph)) * -0.02 + 0.01;
      POSE.writeFrame(anim, k, p, sc.joints);
    }
    return anim;
  }
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      if (typeof RIG === 'undefined' || typeof CTRL === 'undefined' || typeof POSE === 'undefined' || typeof SK === 'undefined') {
        mk('Mô phỏng mocap · có đủ module RIG/CTRL/POSE/SK', 'FAIL', 'thiếu module');
        return { pass: 0, fail: 1, info: 0, checks };
      }
      const src = RIG.build(RIG.defaults('normal'), 'mixamo', false);
      const tgt = RIG.build(RIG.defaults('chibi3'), 'tripo', false);
      const srcAnim = synthSourceAnim(src);
      src.anims = [srcAnim];
      const prevSource = st.source;
      st.source = { sc: src, name: 'synth-mixamo', fileName: 'synth-mixamo' };
      let res;
      try {
        res = simulate('SynthWalk', tgt, { footLock: true, loopSmooth: 4, chibi: true });
      mk('Mô phỏng mocap · map vai trò nguồn Mixamo → đích Tripo chibi',
        res.ok && res.roleMap.mapped >= 15 ? 'PASS' : 'FAIL',
        res.ok ? res.roleMap.mapped + '/' + res.roleMap.total + ' vai trò · tin cậy TB ' + res.roleMap.confMean : (res.missing || []).join('; '),
        res.ok ? res.roleMap.missing.map(m => m.role).join(', ') || 'đủ vai trò chính' : '');
      if (!res.ok) return finish(checks);
      mk('Mô phỏng mocap · retarget 1 clip mẫu ra đủ frame',
        res.frames === srcAnim.n ? 'PASS' : 'FAIL', res.frames + '/' + srcAnim.n + ' frame · tỉ lệ hông ' + res.scale.toFixed(2),
        'giữ nguyên tỉ lệ đích (chỉ co giãn root motion theo hông)');
      const foot = res.measures.foot;
      const afterMin = foot.after ? foot.after.minYmm : foot.minYmm;
      mk('Mô phỏng mocap · khóa chân: bàn chân chạm đất lúc chạm đất',
        afterMin != null && Math.abs(afterMin) <= 5 ? 'PASS' : afterMin != null && Math.abs(afterMin) <= 15 ? 'WARN' : 'FAIL',
        'trước ' + (foot.before ? foot.before.minYmm : '?') + ' mm → sau ' + afterMin + ' mm',
        'nâng hông tối đa ' + (foot.maxLiftMm != null ? foot.maxLiftMm : '?') + ' mm · frame dưới đất ' + (foot.after ? foot.after.belowGroundFrames : '?'));
      mk('Mô phỏng mocap · nối vòng sau làm mượt ≤ 5 mm',
        res.measures.seam.maxMm <= 5 ? 'PASS' : res.measures.seam.maxMm <= 20 ? 'WARN' : 'FAIL',
        'lệch đầu–cuối tối đa ' + res.measures.seam.maxMm + ' mm (trước làm mượt ' + (res.measures.seamBeforeLoop ? res.measures.seamBeforeLoop.maxMm : '?') + ' mm) · ' + res.measures.seam.maxDeg + '°',
        'blend ' + (res.settings.loopSmooth || 0) + ' frame cuối');
      mk('Mô phỏng mocap · hiệu chuẩn chibi áp được trên đích chibi',
        res.steps.chibi.applied ? 'PASS' : 'INFO',
        res.steps.chibi.applied ? 'preset ' + res.steps.chibi.preset + ' · spineCap ' + res.steps.chibi.spineCap + '° · headLag ' + res.steps.chibi.headLag : (res.steps.chibi.reason || 'không áp'),
        'CHIBI.BODY_PRESETS');
      const bvh = exportBVH(tgt, res.anim);
      mk('Mô phỏng mocap · xuất BVH parse lại được',
        bvh.ok && bvh.verify && bvh.verify.ok ? 'PASS' : 'FAIL',
        bvh.ok ? (bvh.bytes / 1024).toFixed(1) + ' KB · parse lại ' + (bvh.verify && bvh.verify.ok ? bvh.verify.frames + ' frame / ' + bvh.verify.joints + ' khớp' : 'LỖI: ' + (bvh.verify && bvh.verify.error)) : (bvh.missing || []).join('; '));
      const glb = exportGLB(tgt, res.anim);
      mk('Mô phỏng mocap · xuất GLB parse lại được',
        glb.ok && glb.verify && glb.verify.ok ? 'PASS' : 'FAIL',
        glb.ok ? (glb.byteLength / 1024).toFixed(1) + ' KB · parse lại ' + (glb.verify && glb.verify.ok ? glb.verify.joints + ' khớp / ' + glb.verify.clips + ' clip' : 'LỖI: ' + (glb.verify && glb.verify.error)) : (glb.missing || []).join('; '));
      mk('Mô phỏng mocap · lịch sử lưu được (nguồn + đích + clip + cài đặt)',
        st.history.length > 0 && st.history[0].clip === 'SynthWalk' ? 'PASS' : 'FAIL',
        st.history.length + ' mục · mới nhất: ' + (st.history[0] ? st.history[0].source + ' → ' + st.history[0].target + ' · ' + st.history[0].clip : '—'));
      mk('Mô phỏng mocap · biên độ 0,5 thu nhỏ xoay thật (đo được)',
        (() => { const a2 = simulate('SynthWalk', tgt, { footLock: false, amplitude: 0.5, chibi: false });
          if (!a2.ok) return false;
          const R2 = SK.roles(tgt), j = R2.upperleg_L; if (j == null) return false;
          let m1 = 0, m2 = 0;
          for (let k = 0; k < res.anim.n; k++) { const tr = res.anim.tracks.get(j); const tr2 = a2.anim.tracks.get(j);
            if (tr && tr.r) m1 = Math.max(m1, M.qangle(tgt.nodes[j].r, Array.from(tr.r.subarray(k * 4, k * 4 + 4))) * M.R2D);
            if (tr2 && tr2.r) m2 = Math.max(m2, M.qangle(tgt.nodes[j].r, Array.from(tr2.r.subarray(k * 4, k * 4 + 4))) * M.R2D); }
          return m2 < m1 * 0.75; })() ? 'PASS' : 'FAIL',
        'góc đùi max biên độ 1,0 so với 0,5 (đo trên clip mẫu)',
        'amplitude slerp xoay cục bộ về tư thế nghỉ');
      } finally { st.source = prevSource; }
    } catch (e) {
      mk('Mô phỏng mocap · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length, fail = cs.filter(c => c.st === 'FAIL').length, info = cs.filter(c => c.st === 'INFO').length;
      return { pass, fail, info, checks: cs };
    }
  }
  /* Tự kiểm bằng file thật trong trình duyệt: hòa thượng mẫu + mẫu BVH thật
     (samples/walk_tripo.bvh — file duy nhất có trong samples/ của kho) +
     mẫu Đi bộ tạo sẵn (không cần file). File BVH thiếu thì INFO, không FAIL. */
  async function selfCheckBrowser() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); };
    const a0 = A();
    if (!a0 || typeof a0.monkScene !== 'function' || !window.MONK_GLB_B64) {
      mk('Mô phỏng mocap (trình duyệt) · có hòa thượng mẫu', 'FAIL', 'thiếu MONK_GLB_B64 / monkScene');
      return { pass: 0, fail: 1, info: 0, checks };
    }
    const monk = a0.monkScene();
    const simClips = r => {
      for (const c of r.clips.slice(0, 2)) {
        let sim;
        try { sim = simulate(c.name, monk, { footLock: true, loopSmooth: 4 }); }
        catch (e) { sim = { ok: false, missing: [e.message] }; }
        if (!sim.ok) { mk('Mô phỏng mocap (trình duyệt) · ' + c.name + ' → hòa thượng', 'FAIL', (sim.missing || []).join('; ')); continue; }
        const foot = sim.measures.foot;
        const afterMin = foot.after ? foot.after.minYmm : foot.minYmm;
        mk('Mô phỏng mocap (trình duyệt) · ' + c.name + ' → hòa thượng: chân chạm đất',
          afterMin != null && Math.abs(afterMin) <= 5 ? 'PASS' : afterMin != null && Math.abs(afterMin) <= 15 ? 'WARN' : 'FAIL',
          'trước ' + (foot.before ? foot.before.minYmm : '?') + ' mm → sau ' + afterMin + ' mm · map ' + sim.roleMap.mapped + '/' + sim.roleMap.total);
        mk('Mô phỏng mocap (trình duyệt) · ' + c.name + ' → hòa thượng: nối vòng',
          sim.measures.seam.maxMm <= 5 ? 'PASS' : sim.measures.seam.maxMm <= 20 ? 'WARN' : 'FAIL',
          'lệch tối đa ' + sim.measures.seam.maxMm + ' mm · ' + sim.measures.seam.maxDeg + '°');
      }
    };
    let rb;
    try { rb = await loadSourceSample('samples/walk_tripo.bvh'); } catch (e) { rb = { ok: false, missing: [e.message] }; }
    if (!rb.ok) mk('Mô phỏng mocap (trình duyệt) · nạp samples/walk_tripo.bvh', 'INFO', 'file mẫu chưa có trên trang — ' + (rb.missing || []).join('; '), 'dùng mẫu tạo sẵn bên dưới thay thế');
    else { mk('Mô phỏng mocap (trình duyệt) · nạp samples/walk_tripo.bvh', 'PASS', rb.joints + ' xương · ' + rb.clips.map(c => c.name + ' (' + c.frames + 'f)').join(', ')); simClips(rb); }
    let rs;
    try { rs = loadSynthSample(); } catch (e) { rs = { ok: false, missing: [e.message] }; }
    if (!rs.ok) mk('Mô phỏng mocap (trình duyệt) · nạp mẫu tạo sẵn (Đi bộ)', 'FAIL', (rs.missing || []).join('; '));
    else { mk('Mô phỏng mocap (trình duyệt) · nạp mẫu tạo sẵn (Đi bộ)', 'PASS', rs.joints + ' xương · ' + rs.clips.map(c => c.name + ' (' + c.frames + 'f)').join(', ')); simClips(rs); }
    // nguồn chéo: clip Attack/Run của chính hòa thượng làm nguồn cho hòa thượng
    try {
      const atk = (monk.anims || []).find(a => /attack/i.test(a.name)) || (monk.anims || [])[0];
      if (atk) {
        const prevSource = st.source;
        st.source = { sc: monk, name: monk.name, fileName: 'hoathuong2.glb (nguồn chéo)' };
        const sim = simulate(atk.name, monk, { footLock: true, loopSmooth: 4 });
        st.source = prevSource;
        mk('Mô phỏng mocap (trình duyệt) · nguồn chéo ' + atk.name + ' → hòa thượng',
          sim.ok ? 'PASS' : 'FAIL',
          sim.ok ? 'map ' + sim.roleMap.mapped + '/' + sim.roleMap.total + ' · chân ' + (sim.measures.foot.after ? sim.measures.foot.after.minYmm : '?') + ' mm · nối vòng ' + sim.measures.seam.maxMm + ' mm' : (sim.missing || []).join('; '));
      }
    } catch (e) { mk('Mô phỏng mocap (trình duyệt) · nguồn chéo', 'FAIL', e.message); }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length, info = checks.filter(c => c.st === 'INFO').length;
    return { pass, fail, info, checks };
  }
  /* Đẩy hàng kiểm thử vào bảng TESTS (nhóm 'AU') — điều phối viên nối vào 11_tests.js */
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('AU', 'MOCAPSIM.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('AU', 'Mô phỏng mocap · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AU', 'Mô phỏng mocap · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'MOCAPSIM.selfCheck()'));
  }

  return { VERSION, ROLES21, ROLE_VI, DEFAULTS, source: () => st.source, last: () => st.last, sourceSummary,
    loadSourceBuffer, loadSourceFile, loadSourceSample, loadSynthSample, listSourceClips, findClip,
    buildRoleMap, simulate, simulateAll, simulateWeapon, detectSourceWeapon,
    measureFootContact, measureSeam, measureHandPen,
    post: { applyAmplitude, applyChibiCalib, applyFootLock, applyHipLift, trimAnim, resampleAnim, applyLoopSmooth },
    showSource, showTarget, applyToViewport,
    exportBVH, exportGLB, exportFBX,
    listHistory, clearHistory, rerunHistory,
    selfCheck, selfCheckBrowser, runTests,
    log };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MOCAPSIM = MOCAPSIM;
