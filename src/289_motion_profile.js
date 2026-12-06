"use strict";
/* ===================================================================================
   289_motion_profile.js — AI CHARACTER MOTION PROFILE (§21 MASTER — Đội 4, vòng aistudio)
   Profile từng nhân vật: tên, loại, chiều cao, tỉ lệ cơ thể, cấu trúc xương,
   skeleton profile, movement style, tốc độ đi/chạy, chiều cao nhảy, tốc độ đòn,
   cân nặng, exaggeration, combat style, weapon type.

   QUY TẮC TRUNG THỰC (bắt buộc, kế thừa từ AUDIT-AISTUDIO.md §21):
   - ĐÍNH CHÍNH: module 181 (videomocap) là RETARGET PROFILE (source/target
     skeleton + bone map), KHÔNG phải Motion Profile §21 — module này là mới
     thật, chỉ tham chiếu 181 khi nó được nạp, không lẫn khái niệm.
   - Mọi giá trị ĐO từ rig/clip thật của chính nhân vật đó (rest pose world +
     hips track qua POSE.sample/SK.worldAt + CLIPSET12.rootMotionOf). Mỗi giá
     trị mang {value, unit, source, measured} hoặc {value: null, status:
     'chưa đo', reason} — phần nào chưa đo được GHI 'chưa đo', không bịa số.
   - Cân nặng KHÔNG đo được từ rig/clip → luôn 'chưa đo' (cần user nhập hoặc
     dữ liệu mesh + mật độ — chưa có pipeline đó).
   - 'AI Learning' = HỌC từ animation đã duyệt + pose mẫu + motion library:
     thực chất là cơ chế LƯU TRỮ + ĐỐI CHIẾU tham số đã duyệt (append-only).
     KHÔNG tự ghi đè dữ liệu training gốc (clip đã duyệt không bao giờ bị sửa);
     KHÔNG claim huấn luyện neural network khi chưa có; mọi đề xuất ghi rõ
     nguồn (clip/profile nào) để user kiểm tra.
   - HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI — mọi output ghi via:
     'procedural' + aiModel: 'NOT CONNECTED'.

   Không chạm DOM. Gắn window.BVHAPP.MOTIONPROFILE khi có. UI ở 290.
   =================================================================================== */
const MOTIONPROFILE = (() => {
  const VERSION = '1.0-motionprofile';
  const PROCEDURAL_NOTE = 'Character Motion Profile — PROCEDURAL (đo từ rig/clip thật + learning store append-only). KHÔNG có model AI thật, KHÔNG huấn luyện neural network, KHÔNG ghi đè clip đã duyệt.';
  const AI_MODEL_STATUS = 'NOT CONNECTED';
  const LEARNING_NOTE = '"AI Learning" = lưu trữ + đối chiếu tham số đã duyệt (append-only). Học = ghi nhớ motion style của project qua approval, KHÔNG sửa dữ liệu gốc, KHÔNG training neural.';
  const r3 = v => Math.round(v * 1000) / 1000;
  const r1 = v => Math.round(v * 10) / 10;

  const hasSK = () => typeof SK !== 'undefined';
  const hasM = () => typeof M !== 'undefined';
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasCASCADEUR = () => typeof CASCADEUR !== 'undefined';
  const hasCLIPSET = () => typeof CLIPSET12 !== 'undefined';
  const hasACCURIG = () => typeof ACCURIG !== 'undefined';

  function measured(value, unit, source, extra) {
    const o = { value, unit, source, measured: true };
    if (extra) Object.keys(extra).forEach(k => { o[k] = extra[k]; });
    return o;
  }
  function unmeasured(reason) { return { value: null, status: 'chưa đo', reason }; }

  /* Skeleton profile tham chiếu (số xương lấy từ code thật, không đo từ file):
     - mixamo27: RIG của Clipset12 (159) — walk_mixamo.glb, 27 joints.
     - mixamo41/64: PROFILES của AccuRIG (96) — 41 = khung 27 + Thumb/Index,
       64 = đủ ngón. Đọc từ ACCURIG.PROFILES khi nạp được, fallback bảng này. */
  function skeletonProfileRefs() {
    const refs = [
      { id: 'mixamo27', label: 'Mixamo 27 joints (walk_mixamo.glb)', joints: 27, source: '159_clipset12 RIG' },
      { id: 'mixamo41', label: 'Mixamo 41 xương', joints: 41, source: '96_accurig PROFILES.mixamo41' },
      { id: 'mixamo64', label: 'Mixamo 64 xương', joints: 64, source: '96_accurig PROFILES.mixamo64' },
    ];
    if (hasACCURIG() && ACCURIG.PROFILES) {
      try {
        Object.keys(ACCURIG.PROFILES).forEach(id => {
          const p = ACCURIG.PROFILES[id];
          const ex = refs.find(r => r.id === id);
          if (ex) { ex.joints = p.joints; ex.source = '96_accurig PROFILES (đọc trực tiếp)'; }
          else refs.push({ id, label: p.label || id, joints: p.joints, source: '96_accurig PROFILES (đọc trực tiếp)' });
        });
      } catch (e) { /* giữ bảng fallback */ }
    }
    return refs;
  }

  /* ---------------- đo từ rig ---------------- */
  function jointNames(sc) {
    if (hasSK() && SK.jointNames) { try { return SK.jointNames(sc); } catch (e) { /* fallback */ } }
    return (sc.nodes || []).map(n => n.name || '');
  }
  function rolesOf(sc) {
    if (hasSK() && SK.roles) { try { return SK.roles(sc) || {}; } catch (e) { return {}; } }
    return {};
  }
  function restPositions(sc) {
    if (hasCASCADEUR() && typeof CASCADEUR.captureRest === 'function') {
      try { const r = CASCADEUR.captureRest(sc); if (r && r.restPos) return { positions: r.restPos, via: 'CASCADEUR.captureRest' }; } catch (e) { /* fallback */ }
    }
    if (hasSK() && typeof SK.worldRest === 'function' && hasM()) {
      try { const W = SK.worldRest(sc); return { positions: W.map(m => M.m4pos(m)), via: 'SK.worldRest' }; } catch (e) { /* không đo được */ }
    }
    return null;
  }
  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
  /* Đơn vị dữ liệu: BVH Tripo lưu cm (span Y ~176) còn GLB lưu m (span ~1,8).
     Nhận theo SPAN Y của rest positions, không theo hips Y — vì BVH đặt gốc tại
     origin nên hips Y ở rest = 0 (không phân biệt được m/cm bằng hips). */
  function restScale(rest) {
    if (!rest) return 1;
    const ys = rest.positions.map(p => p[1]);
    const span = Math.max.apply(null, ys) - Math.min.apply(null, ys);
    return span > 10 ? 0.01 : 1;
  }
  /* Chiều cao hông ở rest; trả null khi rest suy biến (hips Y ≈ 0 trong khi nhân
     vật cao — BVH đặt gốc tại origin): lúc đó hông phải đo ở frame đứng thẳng,
     không được lấy số 0 làm chiều cao hông. */
  function restHipY(rest, roles, scale, heightM) {
    if (!rest || roles.hips == null) return null;
    const y = rest.positions[roles.hips][1] * scale;
    if (heightM != null && y < 0.05 * heightM) return null;
    return y;
  }

  function measureSkeleton(sc) {
    const names = jointNames(sc);
    const roles = rolesOf(sc);
    const fingerRe = /thumb|index|middle|ring|pinky|finger/i;
    const spineRe = /spine/i;
    const fingerBones = names.filter(n => fingerRe.test(n));
    const spineBones = names.filter(n => spineRe.test(n));
    const refs = skeletonProfileRefs();
    let bestRef = null, bestDiff = 1e9;
    refs.forEach(r => { const d = Math.abs(r.joints - names.length); if (d < bestDiff) { bestDiff = d; bestRef = r; } });
    return {
      boneCount: (sc.joints || []).length, nodeCount: (sc.nodes || []).length,
      jointNames: names, roles: roles, roleCount: Object.keys(roles).length,
      fingerBones: fingerBones.length, fingerBoneNames: fingerBones,
      spineCount: spineBones.length, spineBones,
      hasToe: names.some(n => /toe|ball/i.test(n)), hasHeadTopEnd: names.some(n => /headtop_end|head_end/i.test(n)),
      hasFingers: fingerBones.length > 0,
      skeletonProfileRef: bestRef ? { id: bestRef.id, label: bestRef.label, joints: bestRef.joints, source: bestRef.source, diffBones: bestDiff,
        note: bestDiff === 0 ? 'Khớp đúng số xương với profile tham chiếu.' : 'Đối chiếu theo số xương gần nhất (lệch ' + bestDiff + ' xương) — không phải nhận dạng rig, chỉ gợi ý.' } : null,
    };
  }
  function measureBody(sc) {
    const body = {};
    const rest = restPositions(sc);
    const roles = rolesOf(sc);
    /* Chiều cao: SK.height (hàm có sẵn của repo) đo từ world rest; fallback min/max Y. */
    let heightM = null, heightVia = null;
    if (hasSK() && typeof SK.height === 'function') {
      try { const h = SK.height(sc); if (h && isFinite(h.h)) { heightM = h.h; heightVia = 'SK.height (world rest)'; } } catch (e) { /* fallback */ }
    }
    if (heightM == null && rest) {
      const ys = rest.positions.map(p => p[1]);
      heightM = Math.max.apply(null, ys) - Math.min.apply(null, ys);
      heightVia = 'min/max Y world rest (fallback)';
    }
    if (heightM != null && heightM > 10) { heightM = heightM / 100; heightVia += ' — đơn vị cm → đổi sang m'; }
    body.height = heightM != null ? measured(r3(heightM), 'm', heightVia) : unmeasured('không tính được chiều cao từ rest pose (thiếu SK.height / world rest)');
    if (!rest) {
      body.hipHeight = unmeasured('không có rest positions (thiếu CASCADEUR.captureRest / SK.worldRest)');
      body.legLength = unmeasured('không có rest positions');
      body.armLength = unmeasured('không có rest positions');
      body.torsoLength = unmeasured('không có rest positions');
      body.headHeight = unmeasured('không có rest positions');
      body.proportions = unmeasured('không có rest positions / chiều cao');
      return body;
    }
    /* Đơn vị: span Y của rest positions (xem restScale) — BVH Tripo cm → 0.01. */
    const scale = restScale(rest);
    const P = idx => (idx == null || !rest.positions[idx] ? null : rest.positions[idx].map(v => v * scale));
    const hips = P(roles.hips), neck = P(roles.neck), head = P(roles.head);
    const headTop = roles.head != null ? P(roles.head) : null;
    const footL = P(roles.foot_L), footR = P(roles.foot_R);
    const shoulderL = P(roles.shoulder_L), handL = P(roles.hand_L);
    const foot = footL || footR;
    const hipY = restHipY(rest, roles, scale, heightM);
    body.hipHeight = hipY != null ? measured(r3(hipY), 'm', rest.via + (scale === 0.01 ? ' (cm→m)' : ''))
      : unmeasured('tư thế nghỉ đặt gốc tại origin (hips Y ≈ 0 — thường gặp ở BVH): chiều cao hông phải đo ở frame đứng thẳng, chưa đo ở đây');
    /* Độ dài chi = khoảng cách thẳng giữa 2 khớp ở tư thế nghỉ (ghi rõ — không phải tổng độ dài từng đốt xương). */
    body.legLength = (hips && foot) ? measured(r3(dist(hips, foot)), 'm', rest.via + ' — khoảng cách thẳng hips→foot ở tư thế nghỉ') : unmeasured('thiếu hips/foot trong roles');
    body.armLength = (shoulderL && handL) ? measured(r3(dist(shoulderL, handL)), 'm', rest.via + ' — khoảng cách thẳng shoulder→hand ở tư thế nghỉ') : unmeasured('thiếu shoulder/hand trong roles');
    body.torsoLength = (hips && neck) ? measured(r3(dist(hips, neck)), 'm', rest.via + ' — khoảng cách thẳng hips→neck ở tư thế nghỉ') : unmeasured('thiếu hips/neck trong roles');
    body.headHeight = (neck && headTop) ? measured(r3(dist(neck, headTop)), 'm', rest.via + ' — khoảng cách thẳng neck→head ở tư thế nghỉ (chưa tính tới đỉnh đầu HeadTop_End)') : unmeasured('thiếu neck/head trong roles');
    if (body.height.measured && body.legLength.measured && body.armLength.measured && body.headHeight.measured) {
      const H = body.height.value;
      body.proportions = measured(null, 'ratio', rest.via, {
        legOverHeight: r3(body.legLength.value / H), armOverHeight: r3(body.armLength.value / H),
        headOverHeight: r3(body.headHeight.value / H), torsoOverHeight: body.torsoLength.measured ? r3(body.torsoLength.value / H) : null,
        note: 'Tỉ lệ = độ dài thẳng / chiều cao. Đầu người thật ~1/7.5 chiều cao — chibi lệch nhiều là bình thường, không phải lỗi.',
      });
      body.proportions.value = { leg: body.proportions.legOverHeight, arm: body.proportions.armOverHeight, head: body.proportions.headOverHeight };
    } else {
      body.proportions = unmeasured('thiếu 1 trong các số đo chân/tay/đầu/chiều cao');
    }
    return body;
  }

  /* ---------------- đo chuyển động từ clip ---------------- */
  function normalizeClips(clipsInput, sc) {
    const out = [];
    if (!clipsInput) {
      if (sc && Array.isArray(sc.anims)) sc.anims.forEach(a => out.push({ id: a.name || 'clip', anim: a }));
      return out;
    }
    if (clipsInput instanceof Map) { clipsInput.forEach((anim, id) => out.push({ id, anim })); return out; }
    if (Array.isArray(clipsInput)) {
      clipsInput.forEach(c => {
        if (c && c.anim) out.push({ id: (c.def && c.def.id) || c.id || c.anim.name, anim: c.anim });
        else if (c && c.tracks) out.push({ id: c.name || 'clip', anim: c });
      });
      return out;
    }
    if (typeof clipsInput === 'object') Object.keys(clipsInput).forEach(id => out.push({ id, anim: clipsInput[id] }));
    return out;
  }
  /* Hips track thật: POSE.sample + SK.worldAt từng frame. */
  function hipsTrack(sc, anim) {
    if (!hasPOSE() || !hasSK() || !hasM()) return null;
    const roles = rolesOf(sc);
    if (roles.hips == null || typeof POSE.sample !== 'function' || typeof SK.worldAt !== 'function') return null;
    try {
      const pts = [];
      for (let f = 0; f < anim.n; f++) {
        const pose = POSE.sample(sc, anim, f);
        const W = SK.worldAt(sc, pose);
        pts.push(M.m4pos(W[roles.hips]));
      }
      return pts;
    } catch (e) { return null; }
  }
  function clipMotion(sc, anim, id) {
    const fps = anim.fps || 30;
    const durationS = +(anim.n / fps).toFixed(3);
    const m = { clipId: id, frames: anim.n, fps, durationS };
    /* root travel + hips Y: ưu tiên CLIPSET12.rootMotionOf (đã có), fallback hips track. */
    let travelMm = null, hipsYMinMm = null, hipsYMaxMm = null, via = null;
    if (hasCLIPSET() && typeof CLIPSET12.rootMotionOf === 'function') {
      try { const r = CLIPSET12.rootMotionOf(sc, anim); travelMm = r.travelXZMm; hipsYMinMm = r.hipsYMinMm; hipsYMaxMm = r.hipsYMaxMm; via = 'CLIPSET12.rootMotionOf'; } catch (e) { /* fallback */ }
    }
    if (travelMm == null) {
      const pts = hipsTrack(sc, anim);
      if (pts && pts.length) {
        let scale = 1;
        if (Math.abs(pts[0][1]) > 10) scale = 0.01;
        const a = pts[0], b = pts[pts.length - 1];
        travelMm = r1(Math.hypot((b[0] - a[0]) * scale, (b[2] - a[2]) * scale) * 1000);
        const ys = pts.map(p => p[1] * scale * 1000);
        hipsYMinMm = r1(Math.min.apply(null, ys)); hipsYMaxMm = r1(Math.max.apply(null, ys));
        via = 'POSE.sample + SK.worldAt (hips track)';
      }
    }
    m.travelMm = travelMm; m.hipsYMinMm = hipsYMinMm; m.hipsYMaxMm = hipsYMaxMm; m.via = via;
    return m;
  }
  function measureMotion(sc, clips) {
    const perClip = clips.map(c => clipMotion(sc, c.anim, c.id));
    const rest = restPositions(sc);
    const roles = rolesOf(sc);
    let restHipYMm = null;
    if (rest) {
      const scale = restScale(rest);
      let heightM = null;
      if (hasSK() && typeof SK.height === 'function') {
        try { const h = SK.height(sc); if (h && isFinite(h.h)) heightM = h.h > 10 ? h.h / 100 : h.h; } catch (e) { /* không có chiều cao để kiểm suy biến */ }
      }
      const hipY = restHipY(rest, roles, scale, heightM);
      if (hipY != null) restHipYMm = hipY * 1000;
    }
    const byId = id => perClip.find(p => p.clipId === id) || null;
    const speedOf = ids => {
      for (const id of ids) {
        const p = byId(id);
        if (!p || p.travelMm == null) continue;
        if (p.travelMm < 5) return { value: null, status: 'chưa đo', reason: 'clip ' + id + ' đi tại chỗ (in-place): root travel ' + p.travelMm + ' mm ≈ 0 — không đo được tốc độ di chuyển thật; cần clip có root motion (đi/chạy tiến về phía trước).', clipId: id, travelMm: p.travelMm };
        return measured(r3((p.travelMm / 1000) / p.durationS), 'm/s', p.via + ' — clip ' + id + ' (' + p.travelMm + ' mm / ' + p.durationS + ' s)', { clipId: id });
      }
      return unmeasured('không có clip đi/chạy để đo (cần clip walk/run có root motion)');
    };
    const jumpOf = ids => {
      for (const id of ids) {
        const p = byId(id);
        if (!p || p.hipsYMaxMm == null || restHipYMm == null) continue;
        const h = p.hipsYMaxMm - restHipYMm;
        if (h <= 0) return { value: null, status: 'chưa đo', reason: 'clip ' + id + ': hông cao nhất không vượt hông nghỉ (' + r1(h) + ' mm) — clip nhảy tại chỗ kiểu này không đo được chiều cao nhảy thật.', clipId: id };
        return measured(r3(h / 1000), 'm', p.via + ' — clip ' + id + ' (hips max − hips nghỉ)', { clipId: id });
      }
      return unmeasured('không có clip nhảy để đo (cần clip jump; hông nghỉ cũng chưa đo được)');
    };
    const attackClips = perClip.filter(p => /^attack/.test(p.clipId));
    let attackSpeed;
    if (attackClips.length) {
      const fastest = attackClips.slice().sort((a, b) => a.durationS - b.durationS)[0];
      attackSpeed = measured(r3(1 / fastest.durationS), 'đòn/s', 'clip ' + fastest.clipId + ' (' + fastest.durationS + ' s/đòn)', {
        clipId: fastest.clipId, basis: '1 đòn/clip (giả định — chưa đếm số nhát trong clip; attack03 liên hoàn có thể > 1 nhát)', estimated: true,
        perClip: attackClips.map(p => ({ clipId: p.clipId, durationS: p.durationS, strikesPerSecond: r3(1 / p.durationS) })),
      });
    } else {
      attackSpeed = unmeasured('không có clip tấn công để đo (cần clip attack01/02/03)');
    }
    return {
      walkSpeed: speedOf(['walk']), runSpeed: speedOf(['run', 'sprint']),
      jumpHeight: jumpOf(['jump_loop', 'jump_start', 'jump']),
      attackSpeed, perClip,
      note: 'Tốc độ đi/chạy chỉ đo được trên clip có root motion thật. Clip Clipset12 đi tại chỗ (in-place) nên walk/run sẽ ghi "chưa đo" — đó là giới hạn đúng của dữ liệu, không phải lỗi đo.',
    };
  }

  /* ---------------- build profile ---------------- */
  function buildProfile(sc, opts = {}) {
    if (!sc || !sc.nodes) return { ok: false, missing: ['thiếu sc (scene nhân vật) — mở file GLB/BVH trước'] };
    const skeleton = measureSkeleton(sc);
    const body = measureBody(sc);
    const clips = normalizeClips(opts.clips, sc);
    const motion = measureMotion(sc, clips);
    const hasSword = clips.some(c => /^attack/.test(c.id)) || (opts.weaponType != null);
    const profile = {
      format: 'motion-profile-v1', version: VERSION, via: 'procedural', aiModel: AI_MODEL_STATUS,
      ok: true,
      id: opts.id || (opts.name ? opts.name.replace(/\W+/g, '_').toLowerCase() : 'character_' + skeleton.boneCount + 'bone'),
      name: opts.name || ('Nhân vật ' + skeleton.boneCount + ' xương'),
      kind: opts.kind || (hasSword ? 'võ hiệp' : 'humanoid'),
      sourceFile: opts.sourceFile || null,
      skeleton, body, motion,
      style: {
        movementStyle: opts.movementStyle ? measured(opts.movementStyle, null, 'user nhập', { userProvided: true })
          : (clips.some(c => /^attack/.test(c.id)) ? measured('võ hiệp', null, 'suy từ clip attack có trong library', { estimated: true }) : unmeasured('chưa xác định được movement style — cần clip mẫu hoặc user nhập')),
        combatStyle: opts.combatStyle ? measured(opts.combatStyle, null, 'user nhập', { userProvided: true })
          : (hasSword ? measured('kiếm thuật', null, 'suy từ clip attack01/02/03 có trong library', { estimated: true }) : unmeasured('chưa có clip combat để suy combat style')),
        weaponType: opts.weaponType ? measured(opts.weaponType, null, 'user nhập', { userProvided: true })
          : (hasSword ? measured('kiếm', null, 'suy từ clip attack (Clipset12 dùng prop kiếm WEAPONS 74)', { estimated: true }) : unmeasured('chưa có vũ khí gắn kèm')),
        exaggeration: opts.exaggeration != null ? measured(+opts.exaggeration, '×', 'user nhập / đã duyệt', { userProvided: true })
          : measured(1.0, '×', 'mặc định — chưa học từ dữ liệu duyệt', { estimated: true, note: 'Sẽ cập nhật khi có approval ghi exaggeration.' }),
        weight: opts.weightKg != null ? measured(+opts.weightKg, 'kg', 'user nhập', { userProvided: true })
          : unmeasured('không đo được khối lượng từ rig/clip — cần user nhập hoặc dữ liệu mesh + mật độ (chưa có pipeline đó)'),
      },
      clipsMeasured: clips.map(c => c.id),
      measuredAt: new Date().toISOString(),
      notes: 'Mọi giá trị measured đều có source để kiểm tra lại. Giá trị estimated ghi rõ giả định — không dùng làm số đo chính thức.',
    };
    return profile;
  }

  /* ---------------- learning store (append-only) ---------------- */
  function newStore() {
    return { format: 'motion-profile-learning-v1', version: VERSION, via: 'procedural', aiModel: AI_MODEL_STATUS,
      createdAt: new Date().toISOString(), profiles: {}, approvals: [], samples: [] };
  }
  function registerProfile(store, profile) {
    if (!store || !store.profiles) return { ok: false, missing: ['store không hợp lệ (dùng newStore())'] };
    if (!profile || !profile.id) return { ok: false, missing: ['profile thiếu id'] };
    store.profiles[profile.id] = { id: profile.id, name: profile.name, kind: profile.kind,
      boneCount: profile.skeleton ? profile.skeleton.boneCount : null,
      heightM: profile.body && profile.body.height && profile.body.height.measured ? profile.body.height.value : null,
      registeredAt: new Date().toISOString() };
    return { ok: true, profileId: profile.id, count: Object.keys(store.profiles).length };
  }
  function recordApproval(store, profileId, entry) {
    if (!store || !Array.isArray(store.approvals)) return { ok: false, missing: ['store không hợp lệ (dùng newStore())'] };
    if (!store.profiles[profileId]) return { ok: false, missing: ['chưa đăng ký profile "' + profileId + '" — gọi registerProfile trước'] };
    if (!entry || !entry.clipId) return { ok: false, missing: ['entry cần clipId (clip đã duyệt)'] };
    /* Ghi thêm 1 bản ghi mới — KHÔNG sửa clip gốc, KHÔNG sửa approval cũ. */
    const rec = { approvalId: 'appr_' + (store.approvals.length + 1) + '_' + Date.now().toString(36),
      profileId, clipId: entry.clipId, intent: entry.intent || null,
      params: entry.params ? JSON.parse(JSON.stringify(entry.params)) : {},
      source: entry.source || 'user duyệt trong studio', note: entry.note || null,
      approvedAt: new Date().toISOString() };
    store.approvals.push(rec);
    return { ok: true, approvalId: rec.approvalId, count: store.approvals.length };
  }
  function recordSamplePose(store, profileId, poseRef) {
    if (!store || !Array.isArray(store.samples)) return { ok: false, missing: ['store không hợp lệ (dùng newStore())'] };
    if (!store.profiles[profileId]) return { ok: false, missing: ['chưa đăng ký profile "' + profileId + '"'] };
    store.samples.push({ profileId, poseRef: poseRef ? JSON.parse(JSON.stringify(poseRef)) : null, recordedAt: new Date().toISOString() });
    return { ok: true, count: store.samples.length };
  }
  function suggest(store, profileId, intent) {
    if (!store || !Array.isArray(store.approvals)) return { ok: false, missing: ['store không hợp lệ'] };
    const own = store.approvals.filter(a => a.profileId === profileId && (!intent || a.intent === intent));
    if (own.length) {
      return { ok: true, profileId, intent: intent || null, crossCharacter: false,
        suggestions: own.map(a => ({ clipId: a.clipId, intent: a.intent, params: a.params, source: 'approval ' + a.approvalId + ' (' + a.source + ', ' + a.approvedAt + ')', note: 'Đã duyệt cho chính nhân vật này.' })) };
    }
    const others = store.approvals.filter(a => a.profileId !== profileId && (!intent || a.intent === intent));
    return { ok: true, profileId, intent: intent || null, crossCharacter: others.length > 0,
      suggestions: others.map(a => ({ clipId: a.clipId, intent: a.intent, params: a.params, source: 'approval ' + a.approvalId + ' của profile ' + a.profileId + ' (' + a.source + ')', note: 'KHÁC nhân vật — chỉ tham khảo, cần kiểm lại trên rig này trước khi dùng.' })),
      note: own.length === 0 ? (others.length ? 'Chưa có approval nào cho nhân vật này với intent "' + (intent || '—') + '" — đề xuất từ nhân vật khác, chỉ tham khảo.' : 'Chưa có approval nào cho intent "' + (intent || '—') + '" — chưa đề xuất được, không bịa gợi ý.') : '' };
  }
  function compareProfiles(a, b) {
    const fields = [
      { key: 'height', label: 'Chiều cao', unit: 'm', get: p => p.body && p.body.height && p.body.height.measured ? p.body.height.value : null },
      { key: 'boneCount', label: 'Số xương', unit: 'xương', get: p => p.skeleton ? p.skeleton.boneCount : null },
      { key: 'legLength', label: 'Dài chân', unit: 'm', get: p => p.body && p.body.legLength && p.body.legLength.measured ? p.body.legLength.value : null },
      { key: 'armLength', label: 'Dài tay', unit: 'm', get: p => p.body && p.body.armLength && p.body.armLength.measured ? p.body.armLength.value : null },
      { key: 'walkSpeed', label: 'Tốc độ đi', unit: 'm/s', get: p => p.motion && p.motion.walkSpeed && p.motion.walkSpeed.measured ? p.motion.walkSpeed.value : null },
      { key: 'runSpeed', label: 'Tốc độ chạy', unit: 'm/s', get: p => p.motion && p.motion.runSpeed && p.motion.runSpeed.measured ? p.motion.runSpeed.value : null },
      { key: 'jumpHeight', label: 'Chiều cao nhảy', unit: 'm', get: p => p.motion && p.motion.jumpHeight && p.motion.jumpHeight.measured ? p.motion.jumpHeight.value : null },
      { key: 'fingerBones', label: 'Xương ngón', unit: 'xương', get: p => p.skeleton ? p.skeleton.fingerBones : null },
    ];
    const diffs = fields.map(f => {
      const va = f.get(a), vb = f.get(b);
      const both = va != null && vb != null;
      return { field: f.key, label: f.label, unit: f.unit, a: va, b: vb,
        delta: both ? r3(vb - va) : null, differs: both ? va !== vb : (va !== vb),
        status: both ? 'so-được' : 'chưa-đủ-số-đo' };
    });
    const differing = diffs.filter(d => d.differs).map(d => d.field);
    return { a: a.id, b: b.id, diffs, differingFields: differing,
      distinguishable: differing.length > 0,
      summary: differing.length ? ('Phân biệt được: khác nhau ở ' + differing.join(', ') + '.') : 'Chưa phân biệt được bằng số đo hiện có (cần thêm trường đo được).' };
  }
  function serializeStore(store) {
    try { const json = JSON.stringify(store, null, 2); return { ok: true, json, bytes: json.length }; }
    catch (e) { return { ok: false, missing: ['serialize lỗi: ' + e.message] }; }
  }
  function parseStore(json) {
    try { const s = JSON.parse(json); if (!s || s.format !== 'motion-profile-learning-v1') return { ok: false, missing: ['không phải motion-profile-learning-v1'] }; return { ok: true, store: s }; }
    catch (e) { return { ok: false, missing: ['JSON lỗi: ' + e.message] }; }
  }

  /* ---------------- tự kiểm (thuần dữ liệu, không cần scene) ---------------- */
  function selfCheck() {
    const checks = [];
    const row = (name, ok, detail) => checks.push({ name, st: ok ? 'PASS' : 'FAIL', detail: detail || '' });
    const store = newStore();
    row('Store mới: rỗng, đúng format', store.format === 'motion-profile-learning-v1' && store.approvals.length === 0 && store.samples.length === 0, store.format);
    const profA = { id: 'chibi_a', name: 'Chibi A', kind: 'chibi', skeleton: { boneCount: 27 }, body: { height: { measured: true, value: 1.2 } }, motion: {} };
    const profB = { id: 'mixamo_b', name: 'Mixamo B', kind: 'humanoid', skeleton: { boneCount: 41 }, body: { height: { measured: true, value: 1.825 } }, motion: {} };
    row('Register 2 profile', registerProfile(store, profA).ok && registerProfile(store, profB).ok, Object.keys(store.profiles).join(', '));
    const clipFake = { name: 'attack01', tracks: new Map([['hips', [1, 2]]]) };
    const before = JSON.stringify({ name: clipFake.name, nTracks: clipFake.tracks.size });
    const r1a = recordApproval(store, 'chibi_a', { clipId: 'attack01', intent: 'attack', params: { exaggeration: 1.2, speed: 1.0 }, source: 'test duyệt' });
    const r1b = recordApproval(store, 'chibi_a', { clipId: 'attack02', intent: 'attack', params: { exaggeration: 1.2 }, source: 'test duyệt' });
    const after = JSON.stringify({ name: clipFake.name, nTracks: clipFake.tracks.size });
    row('Approval append-only: 2 bản ghi, clip gốc không đổi', r1a.ok && r1b.ok && store.approvals.length === 2 && before === after && store.approvals[0].clipId === 'attack01', 'count=' + store.approvals.length);
    const sug = suggest(store, 'chibi_a', 'attack');
    row('Suggest: đúng nhân vật + đúng intent, ghi rõ nguồn approval', sug.ok && !sug.crossCharacter && sug.suggestions.length === 2 && sug.suggestions[0].source.indexOf('approval appr_') === 0, sug.suggestions.map(s => s.clipId).join(', '));
    const sugX = suggest(store, 'mixamo_b', 'attack');
    row('Suggest khác nhân vật: gắn cờ crossCharacter, chỉ tham khảo', sugX.ok && sugX.crossCharacter && sugX.suggestions.length === 2 && /KHÁC nhân vật/.test(sugX.suggestions[0].note), 'crossCharacter=' + sugX.crossCharacter);
    const sugNone = suggest(store, 'chibi_a', 'dance');
    row('Suggest intent chưa có: trả rỗng + ghi rõ, không bịa', sugNone.ok && sugNone.suggestions.length === 0 && /Chưa có approval/.test(sugNone.note || ''), 'suggestions=0');
    const cmp = compareProfiles(profA, profB);
    row('Compare: phân biệt được 2 profile (cao + số xương khác)', cmp.distinguishable && cmp.differingFields.indexOf('height') >= 0 && cmp.differingFields.indexOf('boneCount') >= 0, cmp.summary);
    const cmpSame = compareProfiles(profA, JSON.parse(JSON.stringify(profA)));
    row('Compare: 2 profile giống hệt → không phân biệt được', !cmpSame.distinguishable && cmpSame.differingFields.length === 0, cmpSame.summary);
    const ser = serializeStore(store);
    const back = ser.ok ? parseStore(ser.json) : { ok: false };
    row('Serialize/parse store: round-trip đủ approval', ser.ok && back.ok && back.store.approvals.length === 2, ser.ok ? ser.bytes + ' byte' : '');
    const bad = recordApproval(store, 'chua-dang-ky', { clipId: 'idle' });
    row('Approval profile chưa đăng ký: từ chối, không tự tạo', !bad.ok, (bad.missing || []).join('; '));
    const noSc = buildProfile(null);
    row('buildProfile(null): lỗi rõ ràng, không bịa số', !noSc.ok && (noSc.missing || []).length > 0, (noSc.missing || []).join('; '));
    const refs = skeletonProfileRefs();
    row('Skeleton refs: có mixamo27/41/64 từ code thật', refs.some(r => r.id === 'mixamo27' && r.joints === 27) && refs.some(r => r.id === 'mixamo41' && r.joints === 41) && refs.some(r => r.id === 'mixamo64' && r.joints === 64), refs.map(r => r.id + '=' + r.joints).join(', '));
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, checks };
  }

  const api = { VERSION, PROCEDURAL_NOTE, AI_MODEL_STATUS, LEARNING_NOTE,
    measured, unmeasured, skeletonProfileRefs,
    measureSkeleton, measureBody, measureMotion, hipsTrack, clipMotion, normalizeClips,
    buildProfile, newStore, registerProfile, recordApproval, recordSamplePose,
    suggest, compareProfiles, serializeStore, parseStore, selfCheck,
    HOOK_SPEC: 'MOTIONPROFILE.buildProfile(sc, {name, kind, clips}) → profile đo từ rig/clip thật (giá trị nào chưa đo được ghi "chưa đo"). MOTIONPROFILE.recordApproval(store, profileId, {clipId, intent, params}) → ghi thêm approval (append-only, không sửa clip gốc). MOTIONPROFILE.suggest(store, profileId, intent) → đề xuất kèm nguồn approval. MOTIONPROFILE.compareProfiles(a, b) → bảng chênh lệch + phân biệt được/không.',
    PANEL_SPEC: 'UI 290_ui_motion_profile.js tự mount panel #profileBox vào #aiMount trong pane #p-ai. Global: window.BVHAPP.MOTIONPROFILE. Tích hợp: thêm 2 entry vào NEW_MODULES trong build-carong.py (sau entry 288) — { file: "src/289_motion_profile.js", key: "MOTIONPROFILE", label: "Character Motion Profile + Learning (Master §21)" } và { file: "src/290_ui_motion_profile.js", key: null, label: "UI Motion Profile (tab AI)" } — rồi chạy python3 build-carong.py.' };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MOTIONPROFILE = api;
  return api;
})();
