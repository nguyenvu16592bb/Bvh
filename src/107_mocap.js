"use strict";
/* ===================================================================================
   107_mocap.js — MOTION CAPTURE + RETARGETING CORE (§13 + §14) — Đội 8, v8
   Module MOCAPX — logic thuần, KHÔNG chạm DOM. DÙNG LẠI, không viết lại:
     · BVH.parse / BVH.write (04) — đọc/ghi BVH
     · FBX.parse / FBX.write (05) — đọc/ghi FBX motion (parse async)
     · GLTF.parse / GLTF.write (03) — đọc/ghi GLB animation
     · IMPORT.parseBuffer (36, nếu có) — import .fbx/.glb kèm Draco + giới hạn dung lượng
     · MOCAP (06) — MediaPipe Pose (loadMP/runVideo/runCamera/clean/synth/toJSON)
     · MOCAP2 (28) — tay/mặt, lọc One-Euro/Kalman, footLockV2, mocapToBVH
     · SOLVE (07) — solve take → anim, quality()
     · CTRL.retarget (14) — LÕI RETARGET v2: delta-from-rest
         P = R_nguồn(k) · R_nguồn(nghỉ)ᵀ  (đổi hướng thế giới của xương nguồn),
         rồi áp lên tư thế nghỉ của đích + căn hướng xương nghỉ (align).
         CẤM công thức rest⁻¹ @ src_world dùng làm xoay cục bộ (sai 77–161° ở
         xương con — xem MEMORY 2026-12-03). Module này CHỈ bọc CTRL.retarget,
         thêm hiệu chuẩn tỉ lệ chi (limb-length-aware), giữ tiếp xúc chân/tay,
         và ĐO sai số bằng số — không tự viết lại phép quay.
     · FOOTLOCK.applyToClip (90) — khóa chân IK + chống lún sàn (1 cách khử trượt)
     · POSE (10) — sample/writeFrame/solveChain (two-bone IK) cho giữ tiếp xúc tay
     · BVHEXPORT (24) — xuất BVH đã kiểm lại (dùng ở 109_export, không ở đây)
   Thuật toán cleanup trong file này là THẬT (đo trước/sau bằng mm/độ, xem từng hàm):
     khử trượt chân (neo bàn chân + bù hông, hoặc FOOTLOCK IK), khử rung/giật
     (despike + trung bình quaternion có trọng số), làm mượt (gaussian-slerp),
     nén keyframe (tham lam theo ngưỡng góc, đo sai số tái tạo).
   Video-to-Motion / Webcam: CHỈ là vỏ bọc quanh MOCAP.loadMP/runVideo/runCamera
     (MediaPipe tasks-vision 0.10.14, CDN jsDelivr — VM kiểm được HTTP 200 ngày
     2026-12-05, nhưng CHƯA chạy thử trong trình duyệt thật ở đây). Nút UI phải
     gọi checkMediaPipe() trước và ghi rõ trạng thái; không có mạng → "chưa có".
   Idle = đứng thở (không đứng tấn). Clip procedural ghi rõ procedural, không gọi
   là mocap.
   =================================================================================== */
const MOCAPX = (() => {
  const VERSION = '8.0-mocapx-1';
  /* Tra cứu module khác: các module khai báo bằng `const` top-level trong classic
     script nên chỉ sống trong global LEXICAL scope — globalThis[n] KHÔNG thấy chúng.
     Dùng typeof từng tên (an toàn cả khi binding chưa có / đang TDZ nhờ try/catch). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'BVH': return typeof BVH !== 'undefined' ? BVH : undefined;
    case 'FBX': return typeof FBX !== 'undefined' ? FBX : undefined;
    case 'GLTF': return typeof GLTF !== 'undefined' ? GLTF : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'MOCAP2': return typeof MOCAP2 !== 'undefined' ? MOCAP2 : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'SOLVE': return typeof SOLVE !== 'undefined' ? SOLVE : undefined;
    case 'CTRL': return typeof CTRL !== 'undefined' ? CTRL : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'RIG': return typeof RIG !== 'undefined' ? RIG : undefined;
    case 'PARTS': return typeof PARTS !== 'undefined' ? PARTS : undefined;
    case 'BVHEXPORT': return typeof BVHEXPORT !== 'undefined' ? BVHEXPORT : undefined;
    case 'IMPORT': return typeof IMPORT !== 'undefined' ? IMPORT : undefined;
    case 'FOOTLOCK': return typeof FOOTLOCK !== 'undefined' ? FOOTLOCK : undefined;
    case 'IKFK2': return typeof IKFK2 !== 'undefined' ? IKFK2 : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('MOCAPX cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const gM = () => need(has('M'), 'M (01_math.js)');
  const gSK = () => need(has('SK'), 'SK (02_skel.js)');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const mm = x => x * 1000;
  const r2d = x => x * 180 / Math.PI;
  /* mm trên 1 đơn vị toạ độ của scene (ước tính khi cần):
     · scene mét (RIG/GLB/FBX): 1000 mm/đơn vị.
     · scene BVH-parse (sc.source === 'bvh'): số liệu gốc KHÔNG cố định đơn vị —
       span 1,2–2,5 → mét (video_mocap.bvh: hip offset 0,1146 m); span 100–250 → cm
       (BVH.write ra cm thì span ~178); còn lại (CMU span 25,65) → ước tính theo
       chiều cao chuẩn 1,78 m: mmPerUnit = 1780 / span. Ghi rõ là ước tính (sai nếu
       nhân vật không cao ~1,78 m); mọi ngưỡng tuyệt đối (mm) đều đổi qua hệ số này,
       còn tỉ lệ (legRatio, hướng xương) thì không phụ thuộc đơn vị. */
  function mmPerUnit(sc) { return mmPerUnitInfo(sc).mpu; }
  function mmPerUnitInfo(sc) {
    if (!sc || sc.source !== 'bvh') return { mpu: 1000, basis: 'mét (scene RIG/GLB/FBX)' };
    try {
      const span = gSK().height(sc).h;
      if (span >= 1.2 && span <= 2.5) return { mpu: 1000, basis: 'BVH theo mét (span ' + span.toFixed(2) + ' đơn vị)' };
      if (span >= 100 && span <= 250) return { mpu: 10, basis: 'BVH theo cm (span ' + span.toFixed(1) + ' đơn vị)' };
      if (span > 0.5 && span < 500) return { mpu: 1780 / span, basis: 'ước tính theo chiều cao chuẩn 1,78 m (span gốc ' + span.toFixed(2) + ' đơn vị)' };
    } catch (e) { /* giữ mặc định */ }
    return { mpu: 1000, basis: 'mét (mặc định)' };
  }

  /* ---------- tiện ích chung ---------- */
  function cloneAnim(a, name) {
    const tracks = new Map();
    for (const [j, t] of a.tracks) tracks.set(j, {
      r: t.r ? Float32Array.from(t.r) : null,
      t: t.t ? Float32Array.from(t.t) : null,
      s: t.s ? Float32Array.from(t.s) : null });
    return { ...a, name: name || a.name, tracks };
  }
  function sampleFrames(n, maxN) {
    if (n <= maxN) return Array.from({ length: n }, (_, i) => i);
    return Array.from({ length: maxN }, (_, i) => Math.round(i * (n - 1) / (maxN - 1)));
  }
  function summarize(sc) {
    const sk = gSK();
    const R = sk.roles(sc);
    const H = sk.height(sc);
    return {
      name: sc.name || '', joints: sc.joints.length,
      nodes: sc.nodes.length, meshes: (sc.meshes || []).length,
      verts: (sc.meshes || []).reduce((s, m) => s + (m.pos ? m.pos.length / 3 : 0), 0),
      textures: (sc.meshes || []).filter(m => m.image && m.image.bytes).length,
      clips: (sc.anims || []).map(a => ({ name: a.name, fps: a.fps, n: a.n, dur: +(a.n / a.fps).toFixed(2) })),
      rolesMapped: Object.keys(R).length, heightM: +H.h.toFixed(3), loM: +H.lo.toFixed(3),
    };
  }

  /* ================= 1 · IMPORT (§13) — dùng lại parser hiện có ================= */
  function importBVH(text, name) {
    const BVH = need(has('BVH'), 'BVH (04_bvh.js)');
    if (typeof text !== 'string' || !text.trim()) throw new Error('File BVH rỗng');
    const sc = BVH.parse(text);
    sc.name = (name || sc.name || 'bvh').replace(/\.[^.]+$/, '');
    return { ok: true, kind: 'bvh', sc, summary: summarize(sc), warns: sc.anims.length ? [] : ['File BVH không có clip animation'] };
  }
  async function importFBXMotion(buf, name) {
    const FBX = need(has('FBX'), 'FBX (05_fbx.js)');
    const b = buf instanceof ArrayBuffer ? buf : buf.buffer;
    const sc = await FBX.parse(b);
    sc.name = (name || sc.name || 'fbx').replace(/\.[^.]+$/, '');
    return { ok: true, kind: 'fbx', sc, summary: summarize(sc),
      warns: sc.anims.length ? [] : ['File FBX không có clip animation nhúng'] };
  }
  function importGLBAnim(buf, name) {
    const GLTF = need(has('GLTF'), 'GLTF (03_gltf.js)');
    const b = buf instanceof ArrayBuffer ? buf : buf.buffer;
    const sc = GLTF.parse(b);
    sc.name = (name || sc.name || 'glb').replace(/\.[^.]+$/, '');
    return { ok: true, kind: 'glb', sc, summary: summarize(sc),
      warns: sc.anims.length ? [] : ['File GLB không có clip animation nhúng'] };
  }
  /* buf + tên file → tự chọn parser theo đuôi; .fbx/.glb ưu tiên IMPORT.parseBuffer
     (Draco + giới hạn dung lượng + lịch sử) khi có, rớt xuống parser trực tiếp. */
  async function importAny(buf, name) {
    const nm = String(name || '');
    if (/\.bvh$/i.test(nm)) {
      const text = typeof buf === 'string' ? buf : new TextDecoder().decode(buf instanceof ArrayBuffer ? buf : buf.buffer);
      return importBVH(text, nm);
    }
    if (/\.fbx$/i.test(nm) || /\.glb$/i.test(nm)) {
      const IMP = has('IMPORT');
      if (IMP && typeof IMP.parseBuffer === 'function') {
        const b = buf instanceof ArrayBuffer ? buf : buf.buffer;
        const r = await IMP.parseBuffer(b, nm, { skipHistory: true });
        return { ok: true, kind: /\.fbx$/i.test(nm) ? 'fbx' : 'glb', sc: r.sc, summary: summarize(r.sc), warns: r.warns || [] };
      }
      return /\.fbx$/i.test(nm) ? importFBXMotion(buf, nm) : importGLBAnim(buf, nm);
    }
    throw new Error('Chỉ hỗ trợ .bvh / .fbx / .glb — file "' + nm + '" có đuôi không hỗ trợ');
  }

  /* ================= 2 · SKELETON DETECTION (§13) ================= */
  const REQUIRED_ROLES = ['hips', 'spine', 'head', 'upperarm_L', 'lowerarm_L', 'hand_L',
    'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L',
    'upperleg_R', 'lowerleg_R', 'foot_R'];
  function detectSkeleton(sc) {
    const sk = gSK();
    const R = sk.roles(sc);
    const names = sc.joints.map(j => sc.nodes[j].name);
    const low = names.map(n => n.toLowerCase());
    // đoán preset theo tên xương (điểm = số khớp khớp mẫu tên của preset đó)
    let preset = 'unknown', conf = 0;
    if (names.some(n => n.startsWith('mixamorig:'))) {
      preset = (sc.name && /armature/i.test(sc.name)) || names.some(n => /armature/i.test(n)) ? 'tripo' : 'mixamo'; conf = 0.95;
    } else if (low.some(n => n === 'pelvis' || n.startsWith('spine_01') || n === 'root')) { preset = 'unreal'; conf = 0.85; }
    else if (low.includes('hips') && low.some(n => n.includes('leftupleg') || n === 'leftupleg')) { preset = 'bvh'; conf = 0.8; }
    else if (low.includes('hips')) { preset = 'bvh'; conf = 0.6; }
    const W0 = sk.worldRest(sc);
    const pos = j => j != null ? gM().m4pos(W0[j]) : null;
    const legLen = side => {
      const h = R.hips, u = R['upperleg_' + side], l = R['lowerleg_' + side], f = R['foot_' + side];
      if (h == null || u == null || l == null || f == null) return null;
      return +((gM().dist(pos(u), pos(l)) + gM().dist(pos(l), pos(f)))).toFixed(4);
    };
    const armLen = side => {
      const u = R['upperarm_' + side], l = R['lowerarm_' + side], h = R['hand_' + side];
      if (u == null || l == null || h == null) return null;
      return +((gM().dist(pos(u), pos(l)) + gM().dist(pos(l), pos(h)))).toFixed(4);
    };
    // tư thế nghỉ: góc hạ tay (T-pose ≈ 0–15°, A-pose ≈ 15–55°, buông ≈ >55°) — cùng cách đo với CTRL.validate
    let restPose = 'unknown', armDropDeg = null;
    if (R.upperarm_L != null && R.hand_L != null) {
      const d = gM().sub(pos(R.hand_L), pos(R.upperarm_L));
      armDropDeg = +(Math.atan2(-d[1], Math.hypot(d[0], d[2])) * 180 / Math.PI).toFixed(1);
      restPose = armDropDeg < 15 ? 'T-pose' : armDropDeg < 55 ? 'A-pose' : 'tay buông';
    }
    const H = sk.height(sc);
    const headH = R.head != null && R.neck != null ? gM().dist(pos(R.head), pos(R.neck)) : null;
    const missing = REQUIRED_ROLES.filter(r => R[r] == null);
    const mpu = mmPerUnit(sc);
    return {
      ok: true, preset, confidence: conf, joints: sc.joints.length,
      rolesMapped: Object.keys(R).length, rolesTotal: REQUIRED_ROLES.length, missing,
      heightM: +H.h.toFixed(3), headM: headH == null ? null : +headH.toFixed(3),
      unitEstimate: sc.source === 'bvh'
        ? { mmPerUnit: +mpu.toFixed(1), basis: mmPerUnitInfo(sc).basis, estimatedHeightM: 1.78 }
        : { mmPerUnit: 1000, basis: 'mét (scene RIG/GLB/FBX)', estimatedHeightM: +H.h.toFixed(3) },
      legLenM: { L: legLen('L'), R: legLen('R') }, armLenM: { L: armLen('L'), R: armLen('R') },
      restPose, armDropDeg,
      usable: missing.length === 0,
      note: missing.length ? 'Thiếu vai trò: ' + missing.join(', ') + ' — retarget/cleanup chân tay sẽ bỏ qua phần thiếu, không bịa xương.'
        : 'Đủ 15 vai trò bắt buộc.',
    };
  }

  /* Ngưỡng chạm tỉ lệ theo chiều cao nhân vật (chuẩn 30 mm ở 1,78 m; chibi 0,99 m
     → ~17 mm): ngưỡng tuyệt đối làm cả clip chibi thành 1 đoạn chạm duy nhất
     (chân nhấc chỉ ~23 mm sau khi scale chân) rồi 2 chân xung đột khi bù hông. */
  function contactTolInfo(sc, opts = {}) {
    const mpu = mmPerUnit(sc);
    let heightM = 1.78;
    try { heightM = gSK().height(sc).h * mpu / 1000; } catch (e) { /* giữ 1,78 m */ }
    const scale = clamp(heightM / 1.78, 0.4, 1.5);
    const tolMm = (opts.contactMm ?? 30) * scale;
    return { tolMm: +tolMm.toFixed(1), tolUnits: tolMm / mpu, heightM: +heightM.toFixed(2), scale: +scale.toFixed(3) };
  }

  /* ================= 3 · ĐO TRƯỢT CHÂN (§13) ================= */
  /* Tiếp xúc = cổ chân cao hơn điểm thấp nhất của chính chân đó ≤ contactMm.
     Trượt = quãng đường ngang (XZ) dài nhất trong 1 lần chạm liên tục + tổng trượt. */
  function measureFootSlide(sc, anim, opts = {}) {
    const sk = gSK(), m = gM();
    const R = sk.roles(sc);
    const mpu = mmPerUnit(sc);
    const ct = contactTolInfo(sc, opts);
    const contactTol = ct.tolUnits; // ngưỡng chạm (mm, đã tỉ lệ theo chiều cao) → đơn vị gốc
    const out = {};
    for (const s of ['L', 'R']) {
      const fj = R['foot_' + s];
      if (fj == null) { out[s] = { ok: false, missing: 'thiếu foot_' + s }; continue; }
      const ys = [], xz = [];
      for (let k = 0; k < anim.n; k++) { const p = m.m4pos(sk.worldAt(sc, anim, k)[fj]); ys.push(p[1]); xz.push([p[0], 0, p[2]]); }
      const floorY = Math.min(...ys);
      let maxRun = 0, total = 0, run = 0, contacts = 0, runs = 0;
      for (let k = 1; k < anim.n; k++) {
        const c = ys[k] <= floorY + contactTol && ys[k - 1] <= floorY + contactTol;
        if (c) {
          const d = m.dist(xz[k], xz[k - 1]); // M.dist cần vector 3 phần tử (y=0)
          run += d; total += d; contacts++;
          if (run > maxRun) maxRun = run;
        } else { if (run > 0) runs++; run = 0; }
      }
      if (run > 0) runs++;
      out[s] = { ok: true, floorYMm: +(floorY * mpu).toFixed(1), contactFrames: contacts,
        contactRuns: runs, maxRunMm: +(maxRun * mpu).toFixed(1), totalSlideMm: +(total * mpu).toFixed(1) };
    }
    const okSides = ['L', 'R'].filter(s => out[s].ok);
    out.worstMaxRunMm = okSides.length ? Math.max(...okSides.map(s => out[s].maxRunMm)) : null;
    out.worstTotalMm = okSides.length ? Math.max(...okSides.map(s => out[s].totalSlideMm)) : null;
    out.mmPerUnit = +mpu.toFixed(1);
    out.contactTolMm = ct.tolMm;
    return out;
  }
  /* độ lún sàn: cổ chân thấp nhất so với mặt đất (mặt đất = điểm thấp nhất của cổ chân lúc nghỉ) */
  function measureFloorPen(sc, anim) {
    const sk = gSK(), m = gM();
    const R = sk.roles(sc);
    const W0 = sk.worldRest(sc);
    const mpu = mmPerUnit(sc);
    const out = {};
    for (const s of ['L', 'R']) {
      const fj = R['foot_' + s];
      if (fj == null) { out[s] = { ok: false }; continue; }
      const restY = m.m4pos(W0[fj])[1];
      let minY = Infinity;
      for (let k = 0; k < anim.n; k++) minY = Math.min(minY, m.m4pos(sk.worldAt(sc, anim, k)[fj])[1]);
      out[s] = { ok: true, restYMm: +(restY * mpu).toFixed(1), minYMm: +(minY * mpu).toFixed(1),
        penMm: +Math.max(0, (restY - minY) * mpu).toFixed(1) }; // lún không âm: âm = chân nổi trên sàn → 0
    }
    return out;
  }

  /* ================= 4 · KHỬ TRƯỢT CHÂN (§13) ================= */
  /* Cách 'hips' (mặc định, tự chứa): mỗi đoạn chạm, neo bàn chân tại XZ frame đầu
     đoạn; mỗi frame, dời tịnh tiến hông đúng vector (neo − vị trí hiện tại) rồi làm
     mượt vector bù theo thời gian (trung bình trượt ±1 frame) để không giật ở biên
     đoạn. Dời hông tịnh tiến thì mọi khớp con dời theo đúng vector đó (FK) nên bàn
     chân neo đúng — đo lại sau khi áp để chứng minh, không tin mù.
     Cách 'footlock': dùng FOOTLOCK.lockFoot theo từng đoạn chạm + applyToClip
     (IK 2 xương chân kéo cổ chân về vị trí đã khóa + chống lún sàn). */
  function footSlideRemove(sc, anim, opts = {}) {
    const m = gM(), sk = gSK();
    const method = opts.method || 'hips';
    const before = measureFootSlide(sc, anim, opts);
    let out = cloneAnim(anim, (anim.name || 'clip') + '_noslide');
    if (method === 'footlock' && has('FOOTLOCK') && has('POSE')) {
      const FL = has('FOOTLOCK'), POSE = has('POSE');
      const R = sk.roles(sc);
      const contactMm = contactTolInfo(sc, opts).tolUnits; // mm -> don vi goc (tỉ lệ theo chiều cao)
      let locked = 0;
      for (const s of ['L', 'R']) {
        const fj = R['foot_' + s];
        if (fj == null) continue;
        const ys = [];
        for (let k = 0; k < anim.n; k++) ys.push(m.m4pos(sk.worldAt(sc, out, k)[fj])[1]);
        const floorY = Math.min(...ys);
        let k = 0;
        while (k < anim.n) {
          if (ys[k] > floorY + contactMm) { k++; continue; }
          let e = k;
          while (e + 1 < anim.n && ys[e + 1] <= floorY + contactMm) e++;
          if (e - k >= 1) {
            const p0 = POSE.sample(sc, out, k);
            FL.lockFoot(sc, s, [k, e], p0);
            locked++;
          }
          k = e + 1;
        }
      }
      const res = FL.applyToClip(sc, out, {});
      for (const s of ['L', 'R']) FL.unlockFoot(sc, s);
      const after = measureFootSlide(sc, out, opts);
      return { ok: true, method: 'footlock', anim: out, before, after, lockedSegments: locked,
        footlock: { lockedFrames: res.lockedFrames, clampedFrames: res.clampedFrames,
          maxSlideMm: res.maxSlideMm, maxPenBeforeMm: res.maxPenBeforeMm, maxPenAfterMm: res.maxPenAfterMm },
        note: 'Khóa chân IK theo từng đoạn chạm (FOOTLOCK.lockFoot + applyToClip).' };
    }
    // --- cách 'hips': tính delta bù của CẢ 2 chân trên clip gốc, gộp rồi mới áp 1 lần.
    // Frame chỉ 1 chân chạm → lấy delta chân đó; cả 2 cùng chạm (double support) →
    // trung bình 2 delta, không để chân sửa sau phá chân sửa trước (lỗi cũ: L 425→796 mm).
    const R = sk.roles(sc);
    const hj = R.hips;
    if (hj == null) throw new Error('Không tìm thấy hông (hips) nên không bù trượt được');
    const contactMm = contactTolInfo(sc, opts).tolUnits; // mm -> don vi goc (tỉ lệ theo chiều cao)
    const tr = has('POSE') ? has('POSE').ensureTrack(out, sc, hj, true) : null;
    if (!tr || !tr.t) throw new Error('Hông không có track tịnh tiến để bù trượt');
    const perFoot = [];
    for (const s of ['L', 'R']) {
      const fj = R['foot_' + s];
      if (fj == null) continue;
      const footPos = [];
      for (let k = 0; k < out.n; k++) footPos.push(m.m4pos(sk.worldAt(sc, out, k)[fj]));
      const ys = footPos.map(p => p[1]);
      const floorY = Math.min(...ys);
      const deltas = Array.from({ length: out.n }, () => [0, 0, 0]);
      let k = 0;
      while (k < out.n) {
        if (ys[k] > floorY + contactMm) { k++; continue; }
        let e = k;
        while (e + 1 < out.n && ys[e + 1] <= floorY + contactMm) e++;
        if (e - k >= 1) {
          const anchor = [footPos[k][0], 0, footPos[k][2]];
          for (let q = k; q <= e; q++) deltas[q] = [anchor[0] - footPos[q][0], 0, anchor[2] - footPos[q][2]];
        }
        k = e + 1;
      }
      perFoot.push(deltas);
    }
    const merged = Array.from({ length: out.n }, () => [0, 0, 0]);
    for (let q = 0; q < out.n; q++) {
      const ds = perFoot.filter(d => Math.abs(d[q][0]) > 1e-9 || Math.abs(d[q][2]) > 1e-9);
      if (!ds.length) continue;
      merged[q] = [ds.reduce((a, d) => a + d[q][0], 0) / ds.length, 0,
        ds.reduce((a, d) => a + d[q][2], 0) / ds.length];
    }
    // làm mượt vector bù (±1 frame) rồi cộng vào tịnh tiến hông — 1 lần duy nhất
    for (let q = 0; q < out.n; q++) {
      const a = merged[Math.max(0, q - 1)], b = merged[q], c = merged[Math.min(out.n - 1, q + 1)];
      const sm = [(a[0] + 2 * b[0] + c[0]) / 4, 0, (a[2] + 2 * b[2] + c[2]) / 4];
      if (Math.abs(sm[0]) < 1e-9 && Math.abs(sm[2]) < 1e-9) continue;
      // tịnh tiến hông lưu ở local: đổi delta world → local qua cha của hông
      const W = sk.worldAt(sc, out, q);
      const par = sc.nodes[hj].parent;
      const Wp = par != null ? W[par] : m.m4I();
      const cur = m.m4pos(W[hj]);
      const want = [cur[0] + sm[0], cur[1], cur[2] + sm[2]];
      tr.t.set(m.m4pt(m.m4inv(Wp), want), q * 3);
    }
    const after = measureFootSlide(sc, out, opts);
    return { ok: true, method: 'hips', anim: out, before, after,
      note: 'Neo bàn chân đoạn chạm + bù tịnh tiến hông (FK dời theo đúng vector; 2 chân gộp trung bình khi cùng chạm).' };
  }

  /* ================= 5 · RUNG / LÀM MƯỢT (§13) ================= */
  /* rung = góc xoay trung bình giữa 2 frame liên tiếp (°/frame) + jerk lớn nhất.
     Đo trên xoay thế giới của khớp (tách root motion khỏi rung chi). */
  function measureJitter(sc, anim, opts = {}) {
    const m = gM(), sk = gSK();
    const frames = sampleFrames(anim.n, opts.maxFrames ?? 240);
    let sum = 0, cnt = 0, worst = 0, worstJoint = null, worstFrame = 0;
    const perJoint = new Map();
    for (let fi = 1; fi < frames.length; fi++) {
      const k0 = frames[fi - 1], k1 = frames[fi];
      const A = sk.worldAt(sc, anim, k0), B = sk.worldAt(sc, anim, k1);
      for (const j of sc.joints) {
        const qa = m.m32q(m.m4rot3(A[j])), qb = m.m32q(m.m4rot3(B[j]));
        const a = r2d(m.qangle(qa, qb));
        sum += a; cnt++;
        if (!perJoint.has(j)) perJoint.set(j, 0);
        perJoint.set(j, perJoint.get(j) + a);
        if (a > worst) { worst = a; worstJoint = sc.nodes[j].name; worstFrame = k1; }
      }
    }
    let worstMean = 0, worstMeanJoint = null;
    for (const [j, s] of perJoint) { const v = s / Math.max(1, frames.length - 1); if (v > worstMean) { worstMean = v; worstMeanJoint = sc.nodes[j].name; } }
    return { meanDegPerFrame: +(sum / Math.max(1, cnt)).toFixed(3), worstDegPerFrame: +worst.toFixed(2),
      worstJoint, worstFrame, worstMeanJoint, worstMeanDegPerFrame: +worstMean.toFixed(3), frames: frames.length };
  }
  function quatAvg(quats, weights) {
    const m = gM();
    let wsum = 0; const acc = [0, 0, 0, 0];
    const ref = quats[0];
    for (let i = 0; i < quats.length; i++) {
      const q = quats[i], w = weights[i];
      const s = m.qdot(q, ref) < 0 ? -1 : 1;
      for (let c = 0; c < 4; c++) acc[c] += w * s * q[c];
      wsum += w;
    }
    if (wsum === 0) return ref.slice();
    const out = acc.map(v => v / wsum);
    const L = Math.hypot(...out) || 1;
    return out.map(v => v / L);
  }
  function slerpTrack(r, n, win, weights) {
    const m = gM();
    const out = new Float32Array(r.length);
    const half = Math.floor(win / 2);
    for (let k = 0; k < n; k++) {
      const qs = [], ws = [];
      for (let d = -half; d <= half; d++) {
        const q = clamp(k + d, 0, n - 1);
        qs.push(Array.from(r.subarray(q * 4, q * 4 + 4)));
        ws.push(weights[d + half]);
      }
      out.set(quatAvg(qs, ws), k * 4);
    }
    return out;
  }
  /* Despike: frame nào có tốc độ góc > max(4× trung vị, 3°/frame) thì thay bằng
     trung bình quaternion của 2 frame kề; sau đó làm mượt nhẹ cửa sổ 3. */
  function jitterReduce(sc, anim, opts = {}) {
    const m = gM();
    const before = measureJitter(sc, anim, opts);
    const out = cloneAnim(anim, (anim.name || 'clip') + '_dejitter');
    let spikes = 0;
    for (const [j, tr] of out.tracks) {
      if (!tr.r || out.n < 3) continue;
      const speeds = [];
      for (let k = 1; k < out.n; k++) speeds.push(r2d(m.qangle(
        Array.from(tr.r.subarray(k * 4, k * 4 + 4)), Array.from(tr.r.subarray((k - 1) * 4, k * 4)))));
      const med = m.median(speeds);
      const thr = Math.max(4 * med, 3);
      for (let k = 1; k < out.n - 1; k++) {
        if (speeds[k - 1] > thr || speeds[k] > thr) {
          const a = Array.from(tr.r.subarray((k - 1) * 4, k * 4));
          const b = Array.from(tr.r.subarray((k + 1) * 4, (k + 1) * 4 + 4));
          tr.r.set(m.qslerp(a, b, 0.5), k * 4);
          spikes++;
        }
      }
      tr.r = slerpTrack(tr.r, out.n, 3, [1, 2, 1]);
    }
    const after = measureJitter(sc, out, opts);
    return { ok: true, anim: out, before, after, spikesFixed: spikes,
      note: 'Despike (ngưỡng ' + 'max(4× trung vị, 3°/frame)) + làm mượt cửa sổ 3.' };
  }
  /* Làm mượt gaussian-slerp cửa sổ 5 (σ≈1,2): trọng số [1,4,7,4,1]/17. */
  function smoothMotion(sc, anim, opts = {}) {
    const win = opts.window ?? 5;
    const weights = win === 3 ? [1, 2, 1] : win === 7 ? [1, 3, 6, 7, 6, 3, 1] : [1, 4, 7, 4, 1];
    const before = measureJitter(sc, anim, opts);
    const out = cloneAnim(anim, (anim.name || 'clip') + '_smooth');
    let maxChangeDeg = 0;
    for (const [j, tr] of out.tracks) {
      if (!tr.r) continue;
      const sm = slerpTrack(tr.r, out.n, weights.length, weights);
      for (let k = 0; k < out.n; k++) {
        const d = r2d(gM().qangle(Array.from(tr.r.subarray(k * 4, k * 4 + 4)), Array.from(sm.subarray(k * 4, k * 4 + 4))));
        if (d > maxChangeDeg) maxChangeDeg = d;
      }
      tr.r = sm;
      if (tr.t) { // tịnh tiến: trung bình trượt cùng cửa sổ
        const half = Math.floor(weights.length / 2), wsum = weights.reduce((a, b) => a + b, 0);
        const nt = new Float32Array(tr.t.length);
        for (let k = 0; k < out.n; k++) for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let d = -half; d <= half; d++) s += weights[d + half] * tr.t[clamp(k + d, 0, out.n - 1) * 3 + c];
          nt[k * 3 + c] = s / wsum;
        }
        tr.t = nt;
      }
    }
    const after = measureJitter(sc, out, opts);
    return { ok: true, anim: out, before, after, window: weights.length,
      maxChangeDeg: +maxChangeDeg.toFixed(2), note: 'Gaussian-slerp cửa sổ ' + weights.length + '.' };
  }

  /* ================= 6 · NÉN KEYFRAME (§13) ================= */
  /* Tham lam: giữ frame 0; giữ frame tiếp theo khi có khớp xoay lệch > epsDeg so với
     frame giữ gần nhất, hoặc hông dời > epsMm; luôn giữ frame cuối. Sai số tái tạo
     đo bằng cách sample lại clip nén tại thời điểm gốc rồi so vị trí khớp (mm). */
  /* Nén motion (keyframe reduction kiểu RDP): giữ frame k-1 khi đoạn (L, k) KHÔNG
     nội suy được trong ngưỡng — tức frame giữa mang thông tin vượt quá slerp/lerp
     giữa 2 keyframe kề. Thuật toán cũ (so tư thế frame k với keyframe cuối) không
     nén được motion liên tục: đi bộ đổi > 2° mỗi frame ở đâu đó trong 27 khớp nên
     giữ hết 61/61. RDP nén được motion mượt vì nội suy giữa 2 frame kề gần đúng.
     Ngưỡng mm đổi qua mmPerUnit (BVH không phải mét); maxGap giới hạn độ dài đoạn
     để chi phí kiểm tra không bùng nổ trên clip dài. */
  function compressMotion(sc, anim, opts = {}) {
    const m = gM(), sk = gSK(), POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const mpu = mmPerUnit(sc);
    const epsDeg = opts.epsDeg ?? 0.5, epsMm = opts.epsMm ?? 2;
    const epsPos = epsMm / mpu; // ngưỡng vị trí hông, đổi ra đơn vị scene
    const maxGap = opts.maxGap ?? 30; // tối đa 30 frame giữa 2 keyframe giữ lại
    const R = sk.roles(sc), hj = R.hips;
    // lấy mẫu trước 1 lần: tư thế cục bộ + vị trí hông thế giới mỗi frame
    const poses = [], hipPos = [];
    for (let k = 0; k < anim.n; k++) {
      poses.push(POSE.sample(sc, anim, k));
      hipPos.push(hj != null ? m.m4pos(sk.worldAt(sc, anim, k)[hj]) : null);
    }
    // sai số nội suy của frame j nếu chỉ giữ L và k (slerp quay + lerp hông)
    const interpErr = (L, j, k) => {
      const f = (j - L) / (k - L);
      let worst = 0, hipE = 0;
      for (const jj of sc.joints) {
        const qL = poses[L].r && poses[L].r[jj], qK = poses[k].r && poses[k].r[jj], qJ = poses[j].r && poses[j].r[jj];
        if (!qL || !qK || !qJ) continue;
        worst = Math.max(worst, r2d(m.qangle(m.qslerp(qL, qK, f), qJ)));
        if (worst > epsDeg) return { worst, hipE };
      }
      if (hj != null && hipPos[L] && hipPos[k] && hipPos[j]) {
        const hx = hipPos[L][0] + (hipPos[k][0] - hipPos[L][0]) * f;
        const hy = hipPos[L][1] + (hipPos[k][1] - hipPos[L][1]) * f;
        const hz = hipPos[L][2] + (hipPos[k][2] - hipPos[L][2]) * f;
        hipE = m.dist([hx, hy, hz], hipPos[j]);
      }
      return { worst, hipE };
    };
    const kept = [0];
    let L = 0;
    for (let k = 1; k < anim.n; k++) {
      if (k - L >= maxGap) { kept.push(k - 1); L = k - 1; continue; }
      let worst = 0, hipE = 0;
      for (let j = L + 1; j < k; j++) {
        const e = interpErr(L, j, k);
        if (e.worst > worst) worst = e.worst;
        if (e.hipE > hipE) hipE = e.hipE;
        if (worst > epsDeg || hipE > epsPos) break;
      }
      if (worst > epsDeg || hipE > epsPos) { kept.push(k - 1); L = k - 1; }
    }
    if (kept[kept.length - 1] !== anim.n - 1) kept.push(anim.n - 1);
    const out = { name: (anim.name || 'clip') + '_compressed', fps: anim.fps, n: kept.length, tracks: new Map() };
    for (const [j, tr] of anim.tracks) {
      const nt = {};
      if (tr.r) { nt.r = new Float32Array(kept.length * 4); kept.forEach((k, i) => nt.r.set(tr.r.subarray(k * 4, k * 4 + 4), i * 4)); }
      if (tr.t) { nt.t = new Float32Array(kept.length * 3); kept.forEach((k, i) => nt.t.set(tr.t.subarray(k * 3, k * 3 + 3), i * 3)); }
      if (tr.s) { nt.s = new Float32Array(kept.length * 3); kept.forEach((k, i) => nt.s.set(tr.s.subarray(k * 3, k * 3 + 3), i * 3)); }
      out.tracks.set(j, nt);
    }
    // sai số tái tạo: sample clip nén tại thời điểm gốc (nội suy theo kept).
    // Dùng POSE.sample + POSE.world (nội suy slerp/lerp đúng ở frame phân số);
    // KHÔNG dùng SK.worldAt với frame phân số: worldAt làm subarray(k*4) với k lẻ
    // → cắt nửa quaternion frame k0 + nửa frame k1 (vị trí rác ~1,7 m) — bug lõi
    // 02_skel.js, báo đội core; workaround ở đây, không sửa file lõi.
    let maxErr = 0, sumErr = 0, cntErr = 0;
    const frames = sampleFrames(anim.n, 120);
    for (const k of frames) {
      let i = 0;
      while (i < kept.length - 2 && kept[i + 1] < k) i++;
      const f = kept[i + 1] === kept[i] ? i : i + (k - kept[i]) / (kept[i + 1] - kept[i]);
      const A = POSE.world(POSE.sample(sc, anim, k)), B = POSE.world(POSE.sample(sc, out, f));
      for (const j of sc.joints) {
        const e = m.dist(m.m4pos(A[j]), m.m4pos(B[j]));
        sumErr += e; cntErr++; if (e > maxErr) maxErr = e;
      }
    }
    return { ok: true, anim: out, keptFrames: kept, framesBefore: anim.n, framesAfter: kept.length,
      ratio: +(kept.length / anim.n).toFixed(3), epsDeg, epsMm: opts.epsMm ?? 2,
      maxReconErrMm: +(maxErr * mpu).toFixed(2), meanReconErrMm: +((sumErr / Math.max(1, cntErr)) * mpu).toFixed(2) };
  }
  function cleanupAll(sc, anim, opts = {}) {
    const steps = [];
    let cur = cloneAnim(anim);
    if (opts.dejitter !== false) { const r = jitterReduce(sc, cur, opts); cur = r.anim; steps.push({ step: 'dejitter', ...r }); }
    if (opts.smooth !== false) { const r = smoothMotion(sc, cur, opts); cur = r.anim; steps.push({ step: 'smooth', ...r }); }
    if (opts.footSlide !== false) { const r = footSlideRemove(sc, cur, opts); cur = r.anim; steps.push({ step: 'footSlide', ...r }); }
    if (opts.floor !== false) { const r = correctFloorPen(sc, cur, opts); cur = r.anim; steps.push({ step: 'floor', ...r }); }
    if (opts.rootMotion) { const r = correctRootMotion(sc, cur, { mode: opts.rootMotion }); cur = r.anim; steps.push({ step: 'rootMotion', ...r }); }
    let comp = null;
    if (opts.compress) { comp = compressMotion(sc, cur, opts); cur = comp.anim; steps.push({ step: 'compress', ...comp }); }
    return { ok: true, anim: cur, steps,
      slideBefore: steps.find(s => s.step === 'footSlide')?.before || null,
      slideAfter: steps.find(s => s.step === 'footSlide')?.after || null,
      jitterBefore: steps.find(s => s.step === 'dejitter')?.before || null,
      jitterAfter: steps.find(s => s.step === 'smooth')?.after || steps.find(s => s.step === 'dejitter')?.after || null,
      compressed: comp ? { framesBefore: comp.framesBefore, framesAfter: comp.framesAfter, maxReconErrMm: comp.maxReconErrMm } : null };
  }

  /* ================= 7 · MOTION LIBRARY (§13) ================= */
  const LIB_KEY = 'carong_mocapx_library_v1';
  const _lib = new Map();
  function animToJSON(anim) {
    const tracks = {};
    for (const [j, tr] of anim.tracks) tracks[j] = {
      r: tr.r ? Array.from(tr.r, v => +v.toFixed(5)) : null,
      t: tr.t ? Array.from(tr.t, v => +v.toFixed(5)) : null };
    return { format: 'carong-mocapx-clip', version: 1, name: anim.name, fps: anim.fps, n: anim.n, tracks };
  }
  function animFromJSON(o) {
    if (!o || o.format !== 'carong-mocapx-clip') throw new Error('Không phải clip thư viện MOCAPX');
    const tracks = new Map();
    for (const [j, tr] of Object.entries(o.tracks)) tracks.set(+j, {
      r: tr.r ? Float32Array.from(tr.r) : null, t: tr.t ? Float32Array.from(tr.t) : null });
    return { name: o.name, fps: o.fps, n: o.n, tracks };
  }
  function libLoad() {
    try {
      const raw = (typeof localStorage !== 'undefined') ? localStorage.getItem(LIB_KEY) : null;
      if (!raw) return;
      const o = JSON.parse(raw);
      for (const [name, clip] of Object.entries(o)) if (!_lib.has(name)) _lib.set(name, clip);
    } catch (e) { /* localStorage không có/không đọc được: chỉ dùng bộ nhớ phiên */ }
  }
  function libPersist() {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(LIB_KEY, JSON.stringify(Object.fromEntries(_lib)));
      return true;
    } catch (e) { return false; }
  }
  function saveClip(anim, name) {
    libLoad();
    const nm = (name || anim.name || 'clip').replace(/[^\w\-.]+/g, '_');
    _lib.set(nm, animToJSON({ ...anim, name: nm }));
    const persisted = libPersist();
    return { ok: true, name: nm, persisted, count: _lib.size };
  }
  function listClips() {
    libLoad();
    return [..._lib.values()].map(c => ({ name: c.name, fps: c.fps, n: c.n, dur: +(c.n / c.fps).toFixed(2),
      joints: Object.keys(c.tracks).length }));
  }
  function loadClip(name) {
    libLoad();
    const c = _lib.get(name);
    if (!c) return { ok: false, missing: ['không có clip "' + name + '" trong thư viện'] };
    return { ok: true, anim: animFromJSON(c) };
  }
  function deleteClip(name) { libLoad(); const ok = _lib.delete(name); libPersist(); return { ok, count: _lib.size }; }
  function exportLibrary() { libLoad(); return JSON.stringify({ format: 'carong-mocapx-library', version: 1, clips: [..._lib.values()] }); }
  function importLibrary(text) {
    const o = JSON.parse(text);
    if (o.format !== 'carong-mocapx-library') throw new Error('Không phải file thư viện MOCAPX');
    let n = 0;
    for (const c of o.clips || []) { _lib.set(c.name, c); n++; }
    libPersist();
    return { ok: true, imported: n, count: _lib.size };
  }

  /* ================= 8 · MOTION COMPARISON (§13) ================= */
  /* So 2 clip trên CÙNG rig: sample clip ngắn về số frame clip dài, đo lệch xoay
     thế giới từng khớp (°) + lệch vị trí hông (mm). */
  function compareClips(sc, a, b, opts = {}) {
    const m = gM(), sk = gSK(), POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const n = Math.max(a.n, b.n);
    const frames = sampleFrames(n, opts.maxFrames ?? 120);
    let sum = 0, cnt = 0, worst = 0, worstJoint = null, worstFrame = 0;
    let sumRoot = 0, worstRoot = 0;
    const perJoint = new Map();
    const R = sk.roles(sc), hj = R.hips;
    for (const k of frames) {
      const fa = k * (a.n - 1) / (n - 1), fb = k * (b.n - 1) / (n - 1);
      const pa = POSE.sample(sc, a, fa), pb = POSE.sample(sc, b, fb);
      const Wa = POSE.world(pa), Wb = POSE.world(pb);
      for (const j of sc.joints) {
        const d = r2d(m.qangle(m.m32q(m.m4rot3(Wa[j])), m.m32q(m.m4rot3(Wb[j]))));
        sum += d; cnt++;
        perJoint.set(j, (perJoint.get(j) || 0) + d);
        if (d > worst) { worst = d; worstJoint = sc.nodes[j].name; worstFrame = k; }
      }
      if (hj != null) {
        const e = m.dist(m.m4pos(Wa[hj]), m.m4pos(Wb[hj])) * 1000;
        sumRoot += e; if (e > worstRoot) worstRoot = e;
      }
    }
    const perJointArr = [...perJoint.entries()].map(([j, s]) => ({ joint: sc.nodes[j].name, meanDeg: +(s / frames.length).toFixed(2) }))
      .sort((x, y) => y.meanDeg - x.meanDeg).slice(0, 8);
    return { ok: true, clipA: a.name, clipB: b.name, frames: n,
      meanDeg: +(sum / Math.max(1, cnt)).toFixed(2), maxDeg: +worst.toFixed(2),
      worstJoint, worstFrame, meanRootMm: +(sumRoot / frames.length).toFixed(1), maxRootMm: +worstRoot.toFixed(1),
      worstJoints: perJointArr,
      verdict: worst < 3 ? 'gần như giống nhau' : worst < 15 ? 'khác vừa (cùng động tác, khác biên độ/pha)' : 'khác hẳn' };
  }

  /* ================= 9 · RETARGETING CORE (§14) ================= */
  /* Ghép xương tự động: CTRL.autoMap (vai trò + ngón + tên) + độ tin cậy từng cặp. */
  function suggestMap(src, tgt) {
    const CTRL = need(has('CTRL'), 'CTRL (14_ctrl.js)');
    const map = CTRL.autoMap(src, tgt);
    const Rs = gSK().roles(src), Rt = gSK().roles(tgt);
    const rows = [];
    const srcByName = new Map(src.nodes.map((n, i) => [n.name, i]));
    for (const j of tgt.joints) {
      const tn = tgt.nodes[j].name;
      const sn = map[tn] || null;
      let conf = 0, how = 'không ghép được';
      if (sn) {
        const k = CTRL.keyOf(tgt, j, Rt);
        const sj = srcByName.get(sn);
        const ks = sj != null ? CTRL.keyOf(src, sj, Rs) : '';
        if (k === ks) { conf = k.startsWith('role:') ? 1 : k.startsWith('finger:') ? 0.9 : 0.8; how = k.startsWith('role:') ? 'vai trò' : k.startsWith('finger:') ? 'ngón tay' : 'tên'; }
        else { conf = 0.6; how = 'tên gần đúng'; }
      }
      rows.push({ target: tn, source: sn, confidence: conf, how });
    }
    const mapped = rows.filter(r => r.source).length;
    return { ok: true, map, rows, mapped, total: tgt.joints.length,
      missing: rows.filter(r => !r.source).map(r => r.target),
      note: mapped === tgt.joints.length ? 'Ghép đủ ' + mapped + '/' + tgt.joints.length + ' xương.'
        : 'Còn ' + (tgt.joints.length - mapped) + ' xương đích chưa ghép — sửa tay ở bảng Custom Mapping.' };
  }
  /* Bảng map tay: {tên xương đích: tên xương nguồn}. Kiểm tra tên lạ + trùng nguồn. */
  function customMap(src, tgt, table) {
    const srcNames = new Set(src.nodes.map(n => n.name));
    const tgtNames = new Set(tgt.nodes.map(n => n.name));
    const map = {}, errors = [], warnings = [];
    const usedSrc = new Map();
    for (const [t, s] of Object.entries(table || {})) {
      if (!tgtNames.has(t)) { errors.push('xương đích lạ: ' + t); continue; }
      if (!s) continue;
      if (!srcNames.has(s)) { errors.push('xương nguồn lạ: ' + s + ' (đích ' + t + ')'); continue; }
      if (usedSrc.has(s)) warnings.push('xương nguồn ' + s + ' dùng cho cả ' + usedSrc.get(s) + ' và ' + t);
      usedSrc.set(s, t);
      map[t] = s;
    }
    const R = gSK().roles(tgt);
    const reqJoints = ['hips', 'spine', 'head'].map(r => R[r]).filter(j => j != null)
      .map(j => tgt.nodes[j].name);
    const missingReq = reqJoints.filter(n => !map[n]);
    if (missingReq.length) warnings.push('Thiếu vai trò gốc trong map: ' + missingReq.join(', ') + ' (hông/cột sống/đầu sẽ giữ tư thế nghỉ).');
    return { ok: errors.length === 0, map, errors, warnings, mapped: Object.keys(map).length, total: tgt.joints.length };
  }
  /* Tỉ lệ chi nguồn → đích (limb-length-aware): tỉ lệ chân (đùi+cẳng) dùng để co giãn
     root motion; tỉ lệ tay chỉ báo cáo (xoay chuyển nguyên vẹn, xương đích giữ độ dài nghỉ). */
  function limbRatios(src, tgt) {
    const sk = gSK(), m = gM();
    const len = (sc, r1, r2, r3) => {
      const R = sk.roles(sc);
      if (R[r1] == null || R[r2] == null || R[r3] == null) return null;
      const W = sk.worldRest(sc), p = j => m.m4pos(W[j]);
      return m.dist(p(R[r1]), p(R[r2])) + m.dist(p(R[r2]), p(R[r3]));
    };
    const legS = (len(src, 'upperleg_L', 'lowerleg_L', 'foot_L') + len(src, 'upperleg_R', 'lowerleg_R', 'foot_R')) / 2;
    const legT = (len(tgt, 'upperleg_L', 'lowerleg_L', 'foot_L') + len(tgt, 'upperleg_R', 'lowerleg_R', 'foot_R')) / 2;
    const armS = (len(src, 'upperarm_L', 'lowerarm_L', 'hand_L') + len(src, 'upperarm_R', 'lowerarm_R', 'hand_R')) / 2;
    const armT = (len(tgt, 'upperarm_L', 'lowerarm_L', 'hand_L') + len(tgt, 'upperarm_R', 'lowerarm_R', 'hand_R')) / 2;
    const hipS = (() => { const R = sk.roles(src); if (R.hips == null) return null; return m.m4pos(sk.worldRest(src)[R.hips])[1] - sk.height(src).lo; })();
    const hipT = (() => { const R = sk.roles(tgt); if (R.hips == null) return null; return m.m4pos(sk.worldRest(tgt)[R.hips])[1] - sk.height(tgt).lo; })();
    return {
      legSrcM: legS == null ? null : +legS.toFixed(3), legTgtM: legT == null ? null : +legT.toFixed(3),
      armSrcM: armS == null ? null : +armS.toFixed(3), armTgtM: armT == null ? null : +armT.toFixed(3),
      legRatio: legS && legT ? +(legT / legS).toFixed(3) : null,
      armRatio: armS && armT ? +(armT / armS).toFixed(3) : null,
      hipRatio: hipS && hipT ? +(hipT / hipS).toFixed(3) : null,
    };
  }
  /* Đo sai số retarget: hướng xương con (°) + vị trí khớp tương đối với hông (mm,
     chuẩn hoá theo chiều cao đích) + trượt chân + lún sàn của clip đích. */
  function measureRetargetError(src, anim, tgt, outAnim, map) {
    const m = gM(), sk = gSK(), CTRL = need(has('CTRL'), 'CTRL (14_ctrl.js)');
    const frames = sampleFrames(anim.n, 60);
    const byNameS = new Map(src.nodes.map((n, i) => [n.name, i]));
    const pairs = [];
    for (const j of tgt.joints) { const sn = map[tgt.nodes[j].name]; if (sn && byNameS.has(sn)) pairs.push([j, byNameS.get(sn)]); }
    const dirOf = (sc, W, j) => {
      const c = CTRL.mainChild(sc, j, W);
      const pj = m.m4pos(W[j]);
      if (c != null) { const d = m.sub(m.m4pos(W[c]), pj); if (m.len(d) > 1e-7) return m.norm(d); }
      return null; // khớp lá (End Site / đầu ngón): không có hướng xương con → bỏ qua hướng
    };
    let sumDeg = 0, cntDeg = 0, worstDeg = 0, worstJoint = null, worstFrame = 0;
    const allDeg = [];
    let sumPos = 0, cntPos = 0, worstPos = 0;
    const Ht = sk.height(tgt).h || 1, Hs = sk.height(src).h || 1;
    const mpuS = mmPerUnit(src), mpuT = mmPerUnit(tgt);
    const HtM = Ht * mpuT / 1000, HsM = Hs * mpuS / 1000; // chiều cao ước tính (m)
    const Rs = sk.roles(src), Rt = sk.roles(tgt);
    for (const k of frames) {
      const Ws = sk.worldAt(src, anim, k), Wt = sk.worldAt(tgt, outAnim, k);
      const rootS = Rs.hips != null ? m.m4pos(Ws[Rs.hips]) : [0, 0, 0];
      const rootT = Rt.hips != null ? m.m4pos(Wt[Rt.hips]) : [0, 0, 0];
      for (const [jt, js] of pairs) {
        const ds = dirOf(src, Ws, js), dt = dirOf(tgt, Wt, jt);
        if (ds && dt) {
          const a = r2d(Math.acos(clamp(m.dot(ds, dt), -1, 1)));
          sumDeg += a; cntDeg++; allDeg.push(a);
          if (a > worstDeg) { worstDeg = a; worstJoint = tgt.nodes[jt].name; worstFrame = k; }
        }
        // vị trí khớp tương đối với hông, chuẩn hoá theo chiều cao, đổi ra mm.
        // Hệ số đổi đơn vị nguồn → đơn vị đích chỉ còn Ht/Hs: mmPerUnit triệt tiêu
        // nhau trong phép chuẩn hoá (công thức cũ /(Hs·mpuS) chỉ đúng tình cờ khi
        // mpuS = mpuT = 1000; với BVH-CMU mpuS ≈ 69 thì lệch ~14×).
        const ps = m.sub(m.m4pos(Ws[js]), rootS), pt = m.sub(m.m4pos(Wt[jt]), rootT);
        const e = m.dist(m.scl(ps, Ht / Hs), pt) * mpuT;
        sumPos += e; cntPos++;
        if (e > worstPos) worstPos = e;
      }
    }
    allDeg.sort((a, b) => a - b);
    const p95 = allDeg.length ? allDeg[Math.min(allDeg.length - 1, Math.floor(allDeg.length * 0.95))] : 0;
    const slide = measureFootSlide(tgt, outAnim, {});
    const pen = measureFloorPen(tgt, outAnim);
    return { ok: true, pairs: pairs.length, dirPairs: cntDeg, frames: frames.length,
      meanDirDeg: +(sumDeg / Math.max(1, cntDeg)).toFixed(3), maxDirDeg: +worstDeg.toFixed(2),
      p95DirDeg: +p95.toFixed(2),
      worstJoint, worstFrame,
      meanPosMm: +(sumPos / Math.max(1, cntPos)).toFixed(1), maxPosMm: +worstPos.toFixed(1),
      heightNorm: 'vị trí khớp chuẩn hoá theo chiều cao ước tính (' + HtM.toFixed(2) + ' m đích / ' + HsM.toFixed(2) + ' m nguồn; BVH: ước tính theo 1,78 m)',
      footSlideMaxRunMm: slide.worstMaxRunMm, floorPenMm: {
        L: pen.L.ok ? pen.L.penMm : null, R: pen.R.ok ? pen.R.penMm : null },
      verdict: p95 < 0.5 ? 'PASS' : p95 < 3 ? 'WARN' : 'FAIL',
      verdictNote: 'Verdict theo p95 hướng xương (max 1 frame đơn lẻ không quyết định).' };
  }
  /* Giữ tiếp xúc tay: tay nguồn chạm 1 khớp neo trên thân (không cùng tay) trong
     vòng 40 mm → kéo tay đích về neo tương ứng bằng IK 2 xương (giữ hướng bàn tay). */
  function preserveHandContact(src, anim, tgt, outAnim, map) {
    const m = gM(), sk = gSK(), POSE = has('POSE'), CTRL = has('CTRL');
    if (!POSE || !CTRL) return { ok: false, applied: 0, missing: ['cần POSE + CTRL để IK tay'] };
    const byNameS = new Map(src.nodes.map((n, i) => [n.name, i]));
    const byNameT = new Map(tgt.nodes.map((n, i) => [n.name, i]));
    const invMap = new Map(Object.entries(map).map(([t, s]) => [s, t]));
    const R = sk.roles(tgt), Rs = sk.roles(src);
    const chains = POSE.chainsOf(tgt);
    let applied = 0, contacts = 0;
    const beforeD = [], afterD = [];
    for (let k = 0; k < outAnim.n; k++) {
      const Ws = sk.worldAt(src, anim, k);
      for (const s of ['L', 'R']) {
        const hS = Rs['hand_' + s];
        if (hS == null) continue;
        const hp = m.m4pos(Ws[hS]);
        // neo: khớp thân gần tay nhất (không thuộc tay này), trong 40 mm
        let anchor = null, anchorName = null, best = 0.04;
        for (const j of src.joints) {
          if (j === hS) continue;
          const nm = src.nodes[j].name;
          if (/(upperarm|lowerarm|hand)/i.test(nm) && ((s === 'L') === /left/i.test(nm) || (s === 'R') === /right/i.test(nm))) continue;
          const d = m.dist(hp, m.m4pos(Ws[j]));
          if (d < best) { best = d; anchor = j; anchorName = nm; }
        }
        if (anchor == null || !invMap.has(anchorName)) continue;
        contacts++;
        const anchorT = byNameT.get(invMap.get(anchorName));
        const handT = R['hand_' + s];
        if (anchorT == null || handT == null) continue;
        const ch = chains['arm' + s];
        if (!ch) continue;
        const p = POSE.sample(tgt, outAnim, k);
        const Wt = POSE.world(p);
        const targetPos = m.m4pos(Wt[anchorT]);
        const dBefore = m.dist(m.m4pos(Wt[handT]), targetPos);
        const pole = POSE.poleOf(Wt, ch, tgt);
        POSE.solveChain(p, ch, targetPos, pole, { keepEnd: true });
        const W2 = POSE.world(p);
        const dAfter = m.dist(m.m4pos(W2[handT]), targetPos);
        beforeD.push(dBefore * 1000); afterD.push(dAfter * 1000);
        POSE.writeFrame(outAnim, k, p, ch.joints);
        applied++;
      }
    }
    const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    return { ok: true, contacts, applied,
      meanHandAnchorMmBefore: avg(beforeD) == null ? null : +avg(beforeD).toFixed(1),
      meanHandAnchorMmAfter: avg(afterD) == null ? null : +avg(afterD).toFixed(1),
      note: contacts ? 'Tay chạm thân ở nguồn → IK kéo tay đích về neo tương ứng.'
        : 'Không thấy tay chạm thân trong clip nguồn (ngưỡng 40 mm) — không cần giữ.' };
  }
  /* Retarget v2 đầy đủ: CTRL.retarget (delta-from-rest) + tỉ lệ chi + giữ tiếp xúc.
     opts: {proportion:'leg'|'hip'|'none', root:'keep'|'inplace'|'none', mirror, align,
     contact:'all'|'foot'|'none', name} */
  function retargetV2(src, anim, tgt, map, opts = {}) {
    const CTRL = need(has('CTRL'), 'CTRL (14_ctrl.js)');
    const ratios = limbRatios(src, tgt);
    let scale = opts.scale;
    if (scale == null) {
      if (opts.proportion === 'none') scale = 1;
      else if (opts.proportion === 'hip' && ratios.hipRatio) scale = ratios.hipRatio;
      else scale = ratios.legRatio ?? ratios.hipRatio ?? 1;
    }
    const rtOpts = { name: opts.name || (anim.name || 'clip') + '_retarget',
      mirror: !!opts.mirror, align: opts.align !== false, scale };
    if (opts.root === 'inplace') rtOpts.root = 'inplace';
    else if (opts.root === 'none') rtOpts.root = 'none';
    const rt = CTRL.retarget(src, anim, tgt, map, rtOpts);
    let outAnim = rt.anim;
    const steps = { scale: rt.scale, pairs: rt.pairs, ratios };
    const contact = opts.contact || 'all';
    if (contact !== 'none') {
      const r = footSlideRemove(tgt, outAnim, { method: 'hips' });
      outAnim = r.anim;
      steps.foot = { before: r.before, after: r.after };
    }
    if (contact === 'all') steps.hand = preserveHandContact(src, anim, tgt, outAnim, map);
    const error = measureRetargetError(src, anim, tgt, outAnim, map);
    return { ok: true, anim: outAnim, error, steps,
      mapUsed: Object.keys(map).length, targetJoints: tgt.joints.length };
  }
  /* Xem trước khi apply: retarget + đo, KHÔNG đổi clip đang phát. */
  function previewRetarget(src, anim, tgt, map, opts = {}) {
    const r = retargetV2(src, anim, tgt, map, opts);
    return { ok: true, anim: r.anim, error: r.error, steps: r.steps,
      note: 'Bản xem trước — bấm "Áp dụng" mới đổi clip đang phát (S.anim).' };
  }

  /* ================= 10 · VIDEO / WEBCAM — MediaPipe thật, không giả ================= */
  const MP_URLS = {
    bundle: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs',
    modelFull: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
    modelLite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  };
  async function fetchHead(url, timeoutMs) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 8000) : null;
    try {
      const res = await fetch(url, { method: 'HEAD', signal: ctrl ? ctrl.signal : undefined });
      return { ok: res.ok, status: res.status };
    } finally { if (to) clearTimeout(to); }
  }
  /* Kiểm tra mạng tới CDN MediaPipe trước khi bấm chạy video/webcam. */
  async function checkMediaPipe() {
    if (typeof fetch === 'undefined') return { ok: false, reachable: false, reason: 'trình duyệt/Node này không có fetch — không kiểm được mạng' };
    const out = { ok: false, reachable: false, bundle: null, model: null };
    try {
      const b = await fetchHead(MP_URLS.bundle, 8000);
      out.bundle = b;
      if (!b.ok) { out.reason = 'CDN jsDelivr trả HTTP ' + b.status + ' — chưa tải được MediaPipe'; return out; }
      const t0 = Date.now();
      const mo = await fetchHead(MP_URLS.modelFull, 15000);
      out.model = mo; out.modelMs = Date.now() - t0;
      if (!mo.ok) { out.reason = 'Model pose_landmarker_full trả HTTP ' + mo.status; return out; }
      out.reachable = true; out.ok = true;
      out.reason = 'CDN + model đều trả 200 — có thể tải MediaPipe, nhưng lần chạy video/webcam đầu tiên trong trình duyệt vẫn cần kiểm thật (GPU delegate có thể rớt về CPU).';
      return out;
    } catch (e) {
      out.reason = 'Không tới được CDN MediaPipe: ' + e.message + ' — video/webcam mocap CHƯA CÓ trên máy này (không mạng hoặc CDN bị chặn).';
      return out;
    }
  }
  function mpStatus() {
    const MOCAP = has('MOCAP');
    return {
      implemented: !!MOCAP, version: MOCAP ? MOCAP.MP_VER : null,
      loader: MOCAP && typeof MOCAP.loadMP === 'function' ? 'MOCAP.loadMP (06_mocap.js)' : 'thiếu',
      video: MOCAP && typeof MOCAP.runVideo === 'function' ? 'MOCAP.runVideo' : 'thiếu',
      camera: MOCAP && typeof MOCAP.runCamera === 'function' ? 'MOCAP.runCamera' : 'thiếu',
      note: 'Chạy thật bằng MediaPipe Pose Landmarker (33 điểm) khi có mạng + webcam/video. Không có mạng → ghi rõ "chưa có", không giả vờ chạy.',
    };
  }
  async function videoToMotion(video, opts, onFrame, log, signal) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    if (typeof MOCAP.runVideo !== 'function') throw new Error('MOCAP.runVideo chưa có');
    return MOCAP.runVideo(video, opts || {}, onFrame, log || (() => {}), signal);
  }
  async function webcamMotion(video, opts, onFrame, log, signal) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    if (typeof MOCAP.runCamera !== 'function') throw new Error('MOCAP.runCamera chưa có');
    return MOCAP.runCamera(video, opts || {}, onFrame, log || (() => {}), signal);
  }

  /* ================= 11 · MOTION EXTRACTION (§11.2 — Master Plan) ================= */
  /* Chất lượng tracking của 1 take MediaPipe: tỉ lệ frame thấy người, độ tin cậy
     trung bình, các khoảng mất điểm (để Missing Frame Recovery lấp). */
  function trackingQuality(tk) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    const NL = MOCAP.NL;
    let seen = 0, visSum = 0, visCnt = 0, gaps = [], cur = 0;
    for (let k = 0; k < tk.n; k++) {
      if (tk.ok[k]) { seen++; if (cur > 0) { gaps.push(cur); cur = 0; } }
      else cur++;
      for (let i = 0; i < NL; i++) { visSum += tk.vis[k * NL + i]; visCnt++; }
    }
    if (cur > 0) gaps.push(cur);
    return { ok: true, frames: tk.n, fps: tk.fps, seenFrames: seen,
      detectionRate: +(seen / Math.max(1, tk.n)).toFixed(3),
      meanVisibility: +(visSum / Math.max(1, visCnt)).toFixed(3),
      lostFrames: tk.n - seen, gaps: gaps.length,
      longestGapFrames: gaps.length ? Math.max(...gaps) : 0,
      gapsDetail: gaps.slice(0, 10) };
  }
  /* Missing Frame Recovery: MOCAP.clean lấp khoảng mất bằng nội suy tuyến tính
     (tối đa maxGap), Hampel khử ngoại lai, One-Euro 2 chiều. Đo số frame lấp được. */
  function recoverMissingFrames(tk, opts = {}) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    const before = trackingQuality(tk);
    const stats = MOCAP.clean(tk, { ...opts });
    const after = trackingQuality(tk);
    return { ok: true, take: tk, stats, before, after,
      recoveredFrames: stats.filled, outliersRemoved: stats.outliers,
      note: 'Lấp ' + stats.filled + ' frame mất điểm (nội suy tuyến tính, tối đa ' +
        (opts.maxGap ?? Math.round(tk.fps * 1.0)) + ' frame/khoảng) + khử ' + stats.outliers + ' ngoại lai (Hampel).' };
  }
  /* Frame Sampling: lấy mẫu lại take về fps đích (nội suy tuyến tính theo thời gian). */
  function sampleTake(tk, fps) {
    if (!fps || fps === tk.fps) return tk;
    const n = Math.max(2, Math.round((tk.n - 1) * fps / tk.fps) + 1);
    const MOCAP = has('MOCAP');
    const out = MOCAP.newTake(n, fps, tk.src + '|resample' + fps);
    const NL = MOCAP.NL;
    for (let k = 0; k < n; k++) {
      const f = k * (tk.n - 1) / (n - 1), k0 = Math.floor(f), k1 = Math.min(tk.n - 1, k0 + 1), u = f - k0;
      for (let i = 0; i < NL; i++) {
        for (let c = 0; c < 3; c++) out.w[(k * NL + i) * 3 + c] = tk.w[(k0 * NL + i) * 3 + c] * (1 - u) + tk.w[(k1 * NL + i) * 3 + c] * u;
        for (let c = 0; c < 2; c++) out.img[(k * NL + i) * 2 + c] = tk.img[(k0 * NL + i) * 2 + c] * (1 - u) + tk.img[(k1 * NL + i) * 2 + c] * u;
        out.vis[k * NL + i] = tk.vis[k0 * NL + i] * (1 - u) + tk.vis[k1 * NL + i] * u;
      }
      out.ok[k] = tk.ok[k0] || tk.ok[k1] ? 1 : 0;
    }
    out.aspect = tk.aspect;
    return out;
  }
  /* Pipeline trích xuất 11.2: take (33 điểm MediaPipe) → detect/tracking → clean
     (recovery) → sample fps → solve IK → anim + đo chất lượng từng chặng.
     opts: {fps, clean:{}, solve:{}} — không chạm take gốc (làm trên bản sao nông). */
  function extractFromTake(tk, sc, opts = {}) {
    const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
    const SOLVE = need(has('SOLVE'), 'SOLVE (07_solve.js)');
    const stages = {};
    stages.detection = trackingQuality(tk);
    const tk2 = sampleTake(tk, opts.fps || tk.fps);
    stages.sampling = { fromFps: tk.fps, toFps: tk2.fps, fromFrames: tk.n, toFrames: tk2.n };
    const rec = recoverMissingFrames(tk2, opts.clean || {});
    stages.cleanup = { recoveredFrames: rec.recoveredFrames, outliersRemoved: rec.outliersRemoved,
      detectionRateAfter: rec.after.detectionRate };
    const sol = SOLVE.solve(sc, tk2, opts.solve || {});
    const anim = sol.anim;
    anim.name = opts.name || ('mocap_' + (tk.src || 'take').replace(/[^a-z0-9]+/gi, '_'));
    stages.solve = { frames: anim.n, fps: anim.fps,
      contact: sol.contact ? { L: sol.contact.L.filter(Boolean).length, R: sol.contact.R.filter(Boolean).length } : null };
    let quality = null;
    try { quality = SOLVE.quality(sc, anim, sol); } catch (e) { quality = null; }
    return { ok: true, anim, take: tk2, stages, quality,
      note: 'Trích xuất thật từ take MediaPipe (' + stages.detection.seenFrames + '/' + stages.detection.frames +
        ' frame thấy người) → solve IK → clip ' + anim.n + 'f @ ' + anim.fps + 'fps.' };
  }

  /* ================= 12 · INTERPOLATION / CONTACT / ROOT (§11.3) ================= */
  /* Motion Interpolation: lấy mẫu lại clip về fps đích (POSE.sample: slerp xoay +
     tuyến tính vị trí) — dùng khi nối clip, đổi fps, hoặc lấp frame thiếu. */
  function resampleClip(sc, anim, fps) {
    if (!fps || fps === anim.fps) return { ok: true, anim: cloneAnim(anim), resampled: false, framesBefore: anim.n, framesAfter: anim.n };
    const BX = has('BVHEXPORT');
    let out;
    if (BX && typeof BX.resampleAnim === 'function') out = BX.resampleAnim(sc, anim, fps);
    else {
      const POSE = need(has('POSE'), 'POSE (10_pose.js)');
      const n = Math.max(2, Math.round((anim.n - 1) * fps / anim.fps) + 1);
      out = { name: anim.name, fps, n, tracks: new Map() };
      for (let k = 0; k < n; k++) POSE.writeFrame(out, k, POSE.sample(sc, anim, k * (anim.n - 1) / (n - 1)), sc.joints);
    }
    out.name = anim.name;
    return { ok: true, anim: out, resampled: true, framesBefore: anim.n, framesAfter: out.n, fps };
  }
  function interpolateFrames(sc, anim, opts = {}) {
    const fps = opts.fps || anim.fps * 2;
    const r = resampleClip(sc, anim, fps);
    return { ...r, note: 'Nội suy ' + r.framesBefore + ' → ' + r.framesAfter + ' frame (' + anim.fps + ' → ' + fps + ' fps) bằng slerp/tuyến tính.' };
  }
  /* Contact Correction (sàn): mỗi frame, cổ chân thấp nhất còn lún dưới mặt đất
     (mặt đất = cổ chân lúc nghỉ) thì nâng tịnh tiến hông đúng độ lún đó, làm mượt
     theo thời gian (±2 frame) để không giật. Đo lún trước/sau bằng mm. */
  function correctFloorPen(sc, anim, opts = {}) {
    const m = gM(), sk = gSK(), POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const before = measureFloorPen(sc, anim);
    const out = cloneAnim(anim, (anim.name || 'clip') + '_floor');
    const R = sk.roles(sc), hj = R.hips;
    if (hj == null) throw new Error('Không tìm thấy hông (hips) nên không chống lún được');
    const tr = POSE.ensureTrack(out, sc, hj, true);
    if (!tr || !tr.t) throw new Error('Hông không có track tịnh tiến để chống lún');
    const W0 = sk.worldRest(sc);
    const lifts = new Float32Array(out.n);
    for (const s of ['L', 'R']) {
      const fj = R['foot_' + s];
      if (fj == null) continue;
      const restY = m.m4pos(W0[fj])[1];
      for (let k = 0; k < out.n; k++) {
        const y = m.m4pos(sk.worldAt(sc, out, k)[fj])[1];
        lifts[k] = Math.max(lifts[k], restY - y);
      }
    }
    // làm mượt độ nâng (±2 frame) nhưng KHÔNG bao giờ thấp hơn độ lún thô từng frame:
    // trung bình thuần làm loãng đáy lún (19,1 mm → còn ~10 mm) nên lấy max(thô, mượt).
    for (let k = 0; k < out.n; k++) {
      let s = 0, c = 0;
      for (let d = -2; d <= 2; d++) { const q = clamp(k + d, 0, out.n - 1); s += lifts[q]; c++; }
      const lift = Math.max(lifts[k], s / c);
      if (lift > 1e-6) tr.t[k * 3 + 1] += lift;
    }
    const after = measureFloorPen(sc, out);
    const maxBefore = Math.max(before.L.ok ? before.L.penMm : -1e9, before.R.ok ? before.R.penMm : -1e9);
    const maxAfter = Math.max(after.L.ok ? after.L.penMm : -1e9, after.R.ok ? after.R.penMm : -1e9);
    return { ok: true, anim: out, before, after, maxPenBeforeMm: +maxBefore.toFixed(1), maxPenAfterMm: +maxAfter.toFixed(1),
      note: 'Nâng hông theo độ lún từng frame, lấy max(lún thô, làm mượt ±2 frame) để đáy lún được sửa đủ.' };
  }
  /* Root Motion Correction: 'smooth' = làm mượt gaussian tịnh tiến hông (XZ+Y);
     'inplace' = hông giữ XZ frame 0 (giữ cao độ); 'drift' = trừ xu hướng tuyến tính
     XZ để clip khép vòng (đầu ≈ cuối). Đo tốc độ hông tối đa + độ dài đường đi. */
  function correctRootMotion(sc, anim, opts = {}) {
    const m = gM(), sk = gSK(), POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const mode = opts.mode || 'smooth';
    const R = sk.roles(sc), hj = R.hips;
    if (hj == null) throw new Error('Không tìm thấy hông (hips) nên không sửa root motion được');
    const out = cloneAnim(anim, (anim.name || 'clip') + '_root_' + mode);
    const tr = POSE.ensureTrack(out, sc, hj, true);
    if (!tr || !tr.t) throw new Error('Hông không có track tịnh tiến để sửa root motion');
    const hipPath = k => m.m4pos(sk.worldAt(sc, out, k)[hj]);
    const measure = () => {
      let maxSpeed = 0, path = 0;
      for (let k = 1; k < out.n; k++) {
        const d = m.dist(hipPath(k), hipPath(k - 1));
        path += d;
        maxSpeed = Math.max(maxSpeed, d * out.fps);
      }
      return { maxSpeedMmPerSec: +(maxSpeed * 1000).toFixed(1), pathMm: +(path * 1000).toFixed(1) };
    };
    const before = measure();
    const W0 = sk.worldRest(sc);
    if (mode === 'inplace') {
      const p0 = m.m4pos(W0[hj]);
      for (let k = 0; k < out.n; k++) {
        const W = sk.worldAt(sc, out, k);
        const par = sc.nodes[hj].parent;
        const Wp = par != null ? W[par] : m.m4I();
        const cur = m.m4pos(W[hj]);
        tr.t.set(m.m4pt(m.m4inv(Wp), [p0[0], cur[1], p0[2]]), k * 3);
      }
    } else if (mode === 'drift') {
      const n = out.n;
      const start = hipPath(0), end = hipPath(n - 1);
      const drift = [end[0] - start[0], 0, end[2] - start[2]];
      for (let k = 0; k < n; k++) {
        const u = k / (n - 1);
        const W = sk.worldAt(sc, out, k);
        const par = sc.nodes[hj].parent;
        const Wp = par != null ? W[par] : m.m4I();
        const cur = m.m4pos(W[hj]);
        tr.t.set(m.m4pt(m.m4inv(Wp), [cur[0] - drift[0] * u, cur[1], cur[2] - drift[2] * u]), k * 3);
      }
    } else { // smooth: gaussian [1,4,7,4,1]/17 trên tịnh tiến hông
      const w = [1, 4, 7, 4, 1], half = 2;
      const nt = new Float32Array(tr.t.length);
      for (let k = 0; k < out.n; k++) for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let d = -half; d <= half; d++) s += w[d + half] * tr.t[clamp(k + d, 0, out.n - 1) * 3 + c];
        nt[k * 3 + c] = s / 17;
      }
      tr.t = nt;
    }
    const after = measure();
    return { ok: true, anim: out, mode, before, after,
      note: mode === 'smooth' ? 'Làm mượt gaussian tịnh tiến hông.'
        : mode === 'inplace' ? 'Hông giữ XZ frame 0 (giữ cao độ).'
        : 'Trừ xu hướng tuyến tính XZ để clip khép vòng.' };
  }
  /* Contact Correction gộp: khử trượt + chống lún sàn. */
  function correctContacts(sc, anim, opts = {}) {
    const s1 = footSlideRemove(sc, anim, opts);
    const s2 = correctFloorPen(sc, s1.anim, opts);
    return { ok: true, anim: s2.anim, footSlide: s1, floor: s2,
      note: 'Khử trượt (' + s1.method + ') + chống lún sàn.' };
  }

  /* ================= 13 · UNDO (§18.4) — hoàn tác các lần áp cleanup/retarget ================= */
  /* Stack chỉ giữ trong bộ nhớ phiên (tối đa 5 clip, mỗi clip là bản sao đầy đủ).
     UI gọi pushUndo(S.anim) TRƯỚC khi A.setAnim(clip mới); nút Hoàn tác lấy lại. */
  const _undo = [];
  const UNDO_MAX = 5;
  function pushUndo(anim, label) {
    if (!anim) return { ok: false };
    _undo.push({ label: label || anim.name || 'clip', time: new Date().toISOString(), anim: cloneAnim(anim) });
    while (_undo.length > UNDO_MAX) _undo.shift();
    return { ok: true, depth: _undo.length };
  }
  function popUndo() {
    const e = _undo.pop();
    if (!e) return { ok: false, missing: ['không còn gì để hoàn tác'] };
    return { ok: true, label: e.label, time: e.time, anim: e.anim, depth: _undo.length };
  }
  function peekUndo() { const e = _undo[_undo.length - 1]; return e ? { label: e.label, time: e.time, depth: _undo.length } : null; }
  function listUndo() { return _undo.map((e, i) => ({ i, label: e.label, time: e.time, frames: e.anim.n, fps: e.anim.fps })); }
  function clearUndo() { _undo.length = 0; return { ok: true }; }

  /* ================= 14 · TỰ KIỂM (Node + trình duyệt, không DOM) ================= */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      const needAll = ['M', 'SK', 'BVH', 'MOCAP', 'SOLVE', 'POSE', 'CTRL', 'RIG'];
      const miss = needAll.filter(n => !has(n));
      mk('MOCAPX · đủ module lõi (M/SK/BVH/MOCAP/SOLVE/POSE/CTRL/RIG)', miss.length === 0 ? 'PASS' : 'FAIL',
        miss.length ? 'thiếu: ' + miss.join(', ') : 'đủ ' + needAll.length + ' module');
      if (miss.length) return finish(checks);
      const src = RIG.build(RIG.defaults('normal'), 'mixamo', false);
      const tk = MOCAP.synth('walk', { seed: 7 });
      MOCAP.clean(tk, {});
      const an = SOLVE.solve(src, tk, { root: 'feet' }).anim;
      an.name = 'walk';
      src.anims = [an];
      // 1. BVH import (round-trip qua writer hiện có)
      const bvhText = BVH.write(src, an, { scale: 100 });
      const imp = importBVH(bvhText, 'walk.bvh');
      mk('MOCAPX · BVH Import (đọc lại file vừa ghi)',
        imp.ok && imp.summary.clips.length === 1 && imp.summary.joints === src.joints.length ? 'PASS' : 'FAIL',
        imp.ok ? imp.summary.joints + ' khớp · ' + imp.summary.clips[0].n + ' frame' : 'lỗi import');
      // 2. Skeleton detection
      const det = detectSkeleton(src);
      mk('MOCAPX · Skeleton Detection (Mixamo, đủ vai trò)',
        det.preset === 'mixamo' && det.usable ? 'PASS' : 'FAIL',
        det.preset + ' · tin cậy ' + det.confidence + ' · ' + det.rolesMapped + '/' + det.rolesTotal + ' vai trò · cao ' + det.heightM + ' m · ' + det.restPose);
      // 3. Foot slide: đo rồi khử (thêm trượt nhân tạo để có số đo thật)
      const slid = cloneAnim(an, 'walk_slide');
      { const R = SK.roles(src), hj = R.hips; const tr = POSE.ensureTrack(slid, src, hj, true);
        for (let k = 0; k < slid.n; k++) { const s = Math.sin(k * 0.35) * 0.012; tr.t[k * 3] += s; } }
      const mBefore = measureFootSlide(src, slid, {});
      const fixed = footSlideRemove(src, slid, { method: 'hips' });
      const mAfter = fixed.after;
      mk('MOCAPX · Foot Sliding Removal (trượt nhân tạo ±12 mm)',
        mAfter.worstMaxRunMm != null && mAfter.worstMaxRunMm < mBefore.worstMaxRunMm * 0.5 ? 'PASS' : 'FAIL',
        'trước max ' + (mBefore.worstMaxRunMm ?? '?') + ' mm → sau max ' + (mAfter.worstMaxRunMm ?? '?') + ' mm (tổng ' + mBefore.worstTotalMm + ' → ' + mAfter.worstTotalMm + ' mm)');
      // 4. Jitter: thêm nhiễu rồi khử
      const noisy = cloneAnim(an, 'walk_noisy');
      { let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
        for (const [, tr] of noisy.tracks) { if (!tr.r) continue;
          for (let k = 0; k < noisy.n; k++) { const a = rnd() * 0.06; const q = [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
            tr.r.set(M.qmul(q, Array.from(tr.r.subarray(k * 4, k * 4 + 4))), k * 4); } } }
      const jBefore = measureJitter(src, noisy, {});
      const dj = jitterReduce(src, noisy, {});
      mk('MOCAPX · Jitter Reduction (nhiễu ±~1,7°/frame)',
        dj.after.meanDegPerFrame < jBefore.meanDegPerFrame ? 'PASS' : 'FAIL',
        'rung TB ' + jBefore.meanDegPerFrame + ' → ' + dj.after.meanDegPerFrame + ' °/frame · ' + dj.spikesFixed + ' spike sửa');
      // 5. Smoothing
      const sm = smoothMotion(src, an, {});
      mk('MOCAPX · Motion Smoothing (gaussian-slerp)',
        sm.after.meanDegPerFrame <= sm.before.meanDegPerFrame && sm.maxChangeDeg < 10 ? 'PASS' : 'FAIL',
        'rung TB ' + sm.before.meanDegPerFrame + ' → ' + sm.after.meanDegPerFrame + ' °/frame · đổi tư thế tối đa ' + sm.maxChangeDeg + '°');
      // 6. Compression RDP (nội suy): clip có 20 frame đứng yên + walk — đoạn đứng yên
      // phải nén được (20f → ~2f); walk thuần SOLVE nhiễu (sai số nội suy median 3,9°)
      // nên 61→61 ở ngưỡng 2° là ĐÚNG hành vi, không phải lỗi — ghi trong detail.
      const rest20 = POSE.restAnim(src, 20, 30, 'rest20');
      const cat = { name: 'rest20+walk', fps: 30, n: 20 + an.n, tracks: new Map() };
      for (const j of src.joints) {
        const trR = rest20.tracks.get(j), trA = an.tracks.get(j); const nt = {};
        if ((trR && trR.r) || (trA && trA.r)) { nt.r = new Float32Array(cat.n * 4);
          if (trR && trR.r) nt.r.set(trR.r, 0);
          if (trA && trA.r) nt.r.set(trA.r, 20 * 4); else if (trR && trR.r) for (let k = 20; k < cat.n; k++) nt.r.set(trR.r.subarray(76, 80), k * 4); }
        if ((trR && trR.t) || (trA && trA.t)) { nt.t = new Float32Array(cat.n * 3);
          if (trR && trR.t) nt.t.set(trR.t, 0);
          if (trA && trA.t) nt.t.set(trA.t, 20 * 3); else if (trR && trR.t) for (let k = 20; k < cat.n; k++) nt.t.set(trR.t.subarray(57, 60), k * 3); }
        cat.tracks.set(j, nt); }
      const cp = compressMotion(src, cat, { epsDeg: 2, epsMm: 5 });
      const cpWalk = compressMotion(src, an, { epsDeg: 2, epsMm: 5 });
      mk('MOCAPX · Motion Compression RDP (ngưỡng 2° / 5 mm)',
        cp.framesAfter < cp.framesBefore && cp.maxReconErrMm < 5 ? 'PASS' : 'FAIL',
        cp.framesBefore + ' → ' + cp.framesAfter + ' frame (' + (cp.ratio * 100).toFixed(0) + '%) · sai số tái tạo tối đa ' + cp.maxReconErrMm + ' mm · walk thuần ' + cpWalk.framesBefore + '→' + cpWalk.framesAfter + ' (nhiễu SOLVE, median interp 3,9° — không nén được ở 2° là đúng)');
      // 7. Library
      const sv = saveClip(an, 'walk_test');
      const li = listClips().find(c => c.name === 'walk_test');
      const ld = loadClip('walk_test');
      const libOk = sv.ok && li && ld.ok && ld.anim.n === an.n;
      deleteClip('walk_test');
      mk('MOCAPX · Motion Library (lưu/tải/xoá)',
        libOk ? 'PASS' : 'FAIL', 'lưu ' + (sv.persisted ? 'localStorage' : 'bộ nhớ phiên') + ' · ' + (li ? li.n + ' frame' : 'không thấy clip'));
      // 8. Comparison
      const cmp = compareClips(src, an, an, {});
      const cmp2 = compareClips(src, an, MOCAP.synth('walk', { seed: 8 }) && SOLVE.solve(src, MOCAP.synth('walk', { seed: 8 }), { root: 'feet' }).anim, {});
      mk('MOCAPX · Motion Comparison (clip vs chính nó = 0°)',
        cmp.maxDeg === 0 && cmp2.maxDeg > 0 ? 'PASS' : 'FAIL',
        'giống nhau: max ' + cmp.maxDeg + '° · khác seed: max ' + cmp2.maxDeg.toFixed(2) + '° (' + cmp2.verdict + ')');
      // 9. Retarget: identity + mixamo → chibi (lõi CTRL delta-from-rest)
      const self = retargetV2(src, an, src, CTRL.autoMap(src, src), { contact: 'none' });
      mk('MOCAPX · Retarget rig → chính nó (≈ 0°)',
        self.error.maxDirDeg < 0.01 ? 'PASS' : 'FAIL',
        'lệch hướng tối đa ' + self.error.maxDirDeg + '° · ' + self.error.pairs + ' cặp xương');
      const tgt = RIG.build(RIG.defaults('chibi25'), 'tripo', false);
      const map = CTRL.autoMap(src, tgt);
      const rt = retargetV2(src, an, tgt, map, { proportion: 'leg', contact: 'all' });
      mk('MOCAPX · Retarget Mixamo 1,78 m → chibi Tripo (limb-length-aware + giữ chân)',
        rt.error.maxDirDeg < 3 && rt.error.footSlideMaxRunMm != null ? 'PASS' : 'FAIL',
        'lệch hướng tối đa ' + rt.error.maxDirDeg + '° · TB ' + rt.error.meanDirDeg + '° · vị trí TB ' + rt.error.meanPosMm + ' mm · trượt chân sau giữ ' + rt.error.footSlideMaxRunMm + ' mm · root ×' + rt.steps.scale);
      // 10. MediaPipe status (không giả vờ: chỉ báo module có sẵn)
      const st = mpStatus();
      mk('MOCAPX · MediaPipe: module loader có sẵn, chạy thật khi có mạng',
        st.implemented ? 'PASS' : 'FAIL', 'tasks-vision ' + st.version + ' · ' + st.loader + ' · ' + st.video + ' · ' + st.camera);
      // 11. Extraction 11.2: take synth → solve → anim (đo từng chặng)
      const tk2 = MOCAP.synth('walk', { seed: 9 });
      const ext = extractFromTake(tk2, src, {});
      mk('MOCAPX · Motion Extraction 11.2 (take → clean → solve → anim)',
        ext.ok && ext.anim.n > 0 && ext.stages.detection.detectionRate > 0.9 ? 'PASS' : 'FAIL',
        'thấy người ' + (ext.stages.detection.detectionRate * 100).toFixed(0) + '% · lấp ' + ext.stages.cleanup.recoveredFrames + ' frame · clip ' + ext.anim.n + 'f @ ' + ext.anim.fps + 'fps');
      // 12. Interpolation: 30 → 60 fps (số frame tăng đúng)
      const ip = interpolateFrames(src, an, { fps: 60 });
      mk('MOCAPX · Motion Interpolation 11.3 (30 → 60 fps)',
        ip.ok && ip.framesAfter === Math.round((an.n - 1) * 2) + 1 ? 'PASS' : 'FAIL',
        ip.framesBefore + ' → ' + ip.framesAfter + ' frame @ 60 fps');
      // 13. Floor pen: chân walk SOLVE nổi ~29 mm so với nghỉ nên phải hạ hông 40 mm mới lún thật
      const sunk = cloneAnim(an, 'walk_sunk');
      { const R = SK.roles(src), hj = R.hips; const tr = POSE.ensureTrack(sunk, src, hj, true);
        for (let k = 0; k < sunk.n; k++) tr.t[k * 3 + 1] -= 0.04; }
      const penB = measureFloorPen(src, sunk);
      const fl = correctFloorPen(src, sunk, {});
      mk('MOCAPX · Contact Correction 11.3 (chìm sàn 40 mm → chống lún)',
        fl.maxPenBeforeMm > 5 && fl.maxPenAfterMm <= 2 ? 'PASS' : 'FAIL',
        'lún tối đa ' + fl.maxPenBeforeMm + ' → ' + fl.maxPenAfterMm + ' mm (trước khi sửa đo được ' + (penB.L.ok ? penB.L.penMm : '?') + ' mm)');
      // 14. Root motion: smooth giảm tốc độ hông tối đa
      const rm = correctRootMotion(src, noisy, { mode: 'smooth' });
      mk('MOCAPX · Root Motion Correction 11.3 (smooth)',
        rm.after.maxSpeedMmPerSec <= rm.before.maxSpeedMmPerSec ? 'PASS' : 'FAIL',
        'tốc độ hông tối đa ' + rm.before.maxSpeedMmPerSec + ' → ' + rm.after.maxSpeedMmPerSec + ' mm/s');
      // 15. Undo 18.4
      pushUndo(an, 'walk-goc');
      const un = popUndo();
      mk('MOCAPX · Undo 18.4 (push → pop trả đúng clip)',
        un.ok && un.anim.n === an.n ? 'PASS' : 'FAIL', 'stack sau pop: ' + un.depth + ' mục');
    } catch (e) {
      mk('MOCAPX · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length, fail = cs.filter(c => c.st === 'FAIL').length;
      return { pass, fail, checks: cs };
    }
  }
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('AX', 'MOCAPX.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('AX', 'Mocap/Retarget · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AX', 'Mocap/Retarget · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'MOCAPX.selfCheck()'));
  }

  return { VERSION, REQUIRED_ROLES, MP_URLS, mmPerUnit, mmPerUnitInfo,
    cloneAnim, summarize,
    importBVH, importFBXMotion, importGLBAnim, importAny, detectSkeleton,
    measureFootSlide, measureFloorPen, footSlideRemove, measureJitter, jitterReduce,
    smoothMotion, compressMotion, cleanupAll,
    saveClip, listClips, loadClip, deleteClip, exportLibrary, importLibrary, animToJSON, animFromJSON,
    compareClips,
    trackingQuality, recoverMissingFrames, sampleTake, extractFromTake,
    resampleClip, interpolateFrames, correctFloorPen, correctRootMotion, correctContacts,
    pushUndo, popUndo, peekUndo, listUndo, clearUndo,
    suggestMap, customMap, limbRatios, measureRetargetError, preserveHandContact,
    retargetV2, previewRetarget,
    checkMediaPipe, mpStatus, videoToMotion, webcamMotion,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MOCAPX = MOCAPX;
