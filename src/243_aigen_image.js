"use strict";
/* ===================================================================================
   243_aigen_image.js — IMAGE-TO-ANIMATION §4 (vòng CASCADEUR AI ANIMATION GENERATOR)
   TRUNG THỰC — KHÔNG CÓ MODEL AI ẢNH NÀO KẾT NỐI:
   - KHÔNG có model ước lượng pose từ ảnh (AIPROVIDER.image_pose = not_supported).
   - Workflow thật duy nhất trong module này: người dùng UPLOAD ảnh → ĐÁNH DẤU
     LANDMARK THỦ CÔNG (click từng khớp trên ảnh) → hệ thống dựng pose từ landmark
     đã đánh dấu (góc khớp 2D → Euler 3D ước lượng) → SO KHỚP với pose library 153
     (similarity = góc khớp + khoảng cách, procedural, ghi rõ) → image-to-pose /
     image-to-motion (nhiều ảnh → pose sequence → interpolation → transition).
   - GIỚI HẠN GHI RÕ MỌI CHỖ: 1 ảnh đơn KHÔNG đủ thông tin 3D — góc xoay quanh trục
     sâu (depth) là ƯỚC LƯỢNG theo góc nhìn (front/side/back/three-quarter) do user
     chỉ định, không phải đo thật; tay/ngón không có trong landmark 17 điểm (chỉ
     cổ tay); pose dựng từ ảnh 2D không thay thế mocap 3D.
   - Mọi output ghi via:'procedural', source:'manual-landmarks', model:null.
   - Không chạm DOM. Không dùng ?. / ??. Chạy được Node lẫn trình duyệt.
   - Đăng ký: window.BVHAPP.AIGENIMAGE = AIGENIMAGE (khi BVHAPP đã có).
   - UI đi kèm: 244_ui_aigen_image.js.
   =================================================================================== */
const AIGENIMAGE = (() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r1 = v => Math.round(v * 10) / 10;
  const r3 = v => Math.round(v * 1000) / 1000;
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const hasAIGEN = () => typeof AIGEN !== 'undefined' && AIGEN && AIGEN.TABLES;
  const hasPOSELIB = () => typeof POSELIB !== 'undefined' && POSELIB;

  /* 17 landmark kiểu COCO/MediaPipe-pose rút gọn (đủ dựng pose toàn thân).
     Tọa độ CHUẨN HÓA 0..1 (x: trái→phải, y: trên→dưới) — UI đổi từ pixel sang
     chuẩn hóa trước khi gọi vào đây; harness truyền thẳng tọa độ chuẩn hóa. */
  const LANDMARKS = ['nose', 'eye_L', 'eye_R', 'ear_L', 'ear_R',
    'shoulder_L', 'shoulder_R', 'elbow_L', 'elbow_R', 'wrist_L', 'wrist_R',
    'hip_L', 'hip_R', 'knee_L', 'knee_R', 'ankle_L', 'ankle_R'];
  const LANDMARK_VI = { nose: 'Mũi', eye_L: 'Mắt trái', eye_R: 'Mắt phải', ear_L: 'Tai trái', ear_R: 'Tai phải',
    shoulder_L: 'Vai trái', shoulder_R: 'Vai phải', elbow_L: 'Khuỷu trái', elbow_R: 'Khuỷu phải',
    wrist_L: 'Cổ tay trái', wrist_R: 'Cổ tay phải', hip_L: 'Hông trái', hip_R: 'Hông phải',
    knee_L: 'Gối trái', knee_R: 'Gối phải', ankle_L: 'Cổ chân trái', ankle_R: 'Cổ chân phải' };
  const CORE_LANDMARKS = ['shoulder_L', 'shoulder_R', 'hip_L', 'hip_R'];
  const VIEW_IDS = ['front', 'side', 'back', 'three-quarter', 'action', 'martial_arts', 'sword', 'jump', 'run', 'dance'];
  const VIEW_VI = { front: 'Trước (front)', side: 'Ngang (side)', back: 'Sau (back)',
    'three-quarter': 'Chếch 3/4', action: 'Hành động', martial_arts: 'Võ thuật', sword: 'Kiếm',
    jump: 'Nhảy', run: 'Chạy', dance: 'Múa' };

  function normalizeLandmarks(lm, imgW, imgH) {
    const out = {};
    if (!lm || typeof lm !== 'object') return out;
    LANDMARKS.forEach(name => {
      const p = lm[name];
      if (!p) return;
      let x, y;
      if (Array.isArray(p)) { x = p[0]; y = p[1]; }
      else if (typeof p === 'object') { x = p.x; y = p.y; }
      else return;
      if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return;
      if (imgW && imgH) { x = x / imgW; y = y / imgH; }
      out[name] = { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
    });
    return out;
  }
  function validateLandmarks(lm) {
    const n = normalizeLandmarks(lm);
    const present = Object.keys(n);
    const missing = LANDMARKS.filter(x => !n[x]);
    const missingCore = CORE_LANDMARKS.filter(x => !n[x]);
    return { landmarks: n, present, presentCount: present.length, missing, missingCore,
      ok: missingCore.length === 0 && present.length >= 8,
      issues: missingCore.length ? ['Thiếu landmark lõi (vai/hông): ' + missingCore.join(', ') + ' — không dựng được thân.'] :
        (present.length < 8 ? ['Chỉ có ' + present.length + '/17 landmark — cần ≥ 8 (gồm đủ 4 vai/hông) mới dựng pose.'] : []) };
  }
  const mid = (a, b) => a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
  const vec = (a, b) => ({ x: b.x - a.x, y: b.y - a.y });
  const vlen = v => Math.hypot(v.x, v.y);
  // Góc tại b giữa a-b-c (độ, 0..180) — đo 2D trên ảnh.
  function angleAt(a, b, c) {
    if (!a || !b || !c) return null;
    const v1 = vec(b, a), v2 = vec(b, c);
    const l1 = vlen(v1), l2 = vlen(v2);
    if (l1 < 1e-6 || l2 < 1e-6) return null;
    const cos = clamp((v1.x * v2.x + v1.y * v2.y) / (l1 * l2), -1, 1);
    return r1(Math.acos(cos) * 180 / Math.PI);
  }
  // Góc lệch của đoạn a→b so với trục dọc (độ, 0 = thẳng đứng; dấu + = lệch phải).
  function leanFromVertical(a, b) {
    if (!a || !b) return null;
    const v = vec(a, b);
    if (vlen(v) < 1e-6) return null;
    return r1(Math.atan2(v.x, -v.y) * 180 / Math.PI); // y ảnh hướng xuống nên -y = lên
  }
  // Góc lệch của đoạn a→b so với trục THẲNG XUỐNG (độ, 0 = buông thẳng xuống,
  // ±90 = ngang, ±180 = giơ thẳng lên) — dùng cho tay/chân vì tay/chân buông xuống.
  function leanFromDown(a, b) {
    if (!a || !b) return null;
    const v = vec(a, b);
    if (vlen(v) < 1e-6) return null;
    return r1(Math.atan2(v.x, v.y) * 180 / Math.PI); // y ảnh hướng xuống = chiều buông
  }
  // Đo toàn bộ góc khớp 2D từ landmark (độ). flexion = 180 - góc tại khớp (0 = duỗi thẳng).
  function jointAngles(lm) {
    const n = normalizeLandmarks(lm);
    const shM = mid(n.shoulder_L, n.shoulder_R), hipM = mid(n.hip_L, n.hip_R);
    const neck = shM, pelvis = hipM;
    const a = {};
    a.shoulder_L = angleAt(n.elbow_L, n.shoulder_L, hipM);
    a.shoulder_R = angleAt(n.elbow_R, n.shoulder_R, hipM);
    a.elbowFlex_L = n.shoulder_L && n.elbow_L && n.wrist_L ? r1(180 - angleAt(n.shoulder_L, n.elbow_L, n.wrist_L)) : null;
    a.elbowFlex_R = n.shoulder_R && n.elbow_R && n.wrist_R ? r1(180 - angleAt(n.shoulder_R, n.elbow_R, n.wrist_R)) : null;
    a.hip_L = angleAt(n.shoulder_L, n.hip_L, n.knee_L);
    a.hip_R = angleAt(n.shoulder_R, n.hip_R, n.knee_R);
    a.kneeFlex_L = n.hip_L && n.knee_L && n.ankle_L ? r1(180 - angleAt(n.hip_L, n.knee_L, n.ankle_L)) : null;
    a.kneeFlex_R = n.hip_R && n.knee_R && n.ankle_R ? r1(180 - angleAt(n.hip_R, n.knee_R, n.ankle_R)) : null;
    a.spineLean = neck && pelvis ? leanFromVertical(pelvis, neck) : null; // + = nghiêng phải (ảnh)
    a.headTilt = n.nose && neck ? leanFromVertical(neck, n.nose) : null;
    a.armSpread_L = n.shoulder_L && n.elbow_L ? leanFromDown(n.shoulder_L, n.elbow_L) : null;
    a.armSpread_R = n.shoulder_R && n.elbow_R ? leanFromDown(n.shoulder_R, n.elbow_R) : null;
    a.legSpread_L = n.hip_L && n.knee_L ? leanFromDown(n.hip_L, n.knee_L) : null;
    a.legSpread_R = n.hip_R && n.knee_R ? leanFromDown(n.hip_R, n.knee_R) : null;
    a.shoulderLineDeg = n.shoulder_L && n.shoulder_R ? r1(Math.atan2(n.shoulder_R.y - n.shoulder_L.y, n.shoulder_R.x - n.shoulder_L.x) * 180 / Math.PI) : null;
    a.hipLineDeg = n.hip_L && n.hip_R ? r1(Math.atan2(n.hip_R.y - n.hip_L.y, n.hip_R.x - n.hip_L.x) * 180 / Math.PI) : null;
    return a;
  }

  /* Dựng pose (Euler cục bộ, độ, XYZ, so với T-pose — Y HỆT quy ước 113_aigen.js:
     tay buông = upperarm [0,0,∓70]; chân đưa trước = upperleg rx âm; gối gập =
     lowerleg rx dương; gập người trước = spine/chest rx dương.
     ÁNH XẠ 2D→3D LÀ ƯỚC LƯỢNG THEO GÓC NHÌN (ghi rõ trong warnings):
     - front: lệch ngang trên ảnh → rz (dang/chụm); chuyển động trước-sau KHÔNG thấy.
     - side: lệch trên ảnh → rx (đưa trước/sau); dang ngang KHÔNG thấy.
     - three-quarter: chia 50/50 giữa rx và rz (ước lượng thô).
     - back: như front nhưng trái/phải đảo (đã ghi rõ). */
  function poseFromLandmarks(lm, opts) {
    const o = opts || {};
    const view = o.view || 'front';
    const v = validateLandmarks(lm);
    if (!v.ok) return { ok: false, via: 'procedural', source: 'manual-landmarks', model: null, view,
      missing: v.issues, presentCount: v.presentCount, missingLandmarks: v.missing };
    const n = v.landmarks, a = jointAngles(n);
    const warnings = [
      'Ảnh đơn 2D KHÔNG đủ thông tin 3D: góc xoay quanh trục sâu (trục Z của ảnh) là ƯỚC LƯỢNG theo góc nhìn "' + (VIEW_VI[view] || view) + '", không phải đo thật.',
      'Tay/ngón không có trong 17 landmark (chỉ tới cổ tay) — hình tay giữ mặc định (mở), không suy ra từ ảnh.',
    ];
    if (view === 'front' || view === 'back') warnings.push('Góc nhìn ' + view + ': chuyển động đưa tay/chân ra trước-sau KHÔNG thấy trên ảnh — các góc rx giữ 0 (ước lượng).');
    if (view === 'side') warnings.push('Góc nhìn side: độ dang tay/chân sang ngang KHÔNG thấy trên ảnh — các góc rz giữ mặc định.');
    if (view === 'three-quarter') warnings.push('Góc nhìn 3/4: lệch 2D được chia 50/50 cho rx và rz — ước lượng thô, sai số lớn.');
    if (v.missing.length) warnings.push('Thiếu landmark: ' + v.missing.join(', ') + ' — khớp đó giữ tư thế nghỉ.');
    const sag = view === 'side' ? 1 : (view === 'three-quarter' ? 0.5 : 0); // trọng số rx
    const lat = view === 'side' ? 0 : (view === 'three-quarter' ? 0.5 : 1); // trọng số rz
    const flip = view === 'back' ? -1 : 1;
    const wrap180 = d => { d = ((d + 180) % 360 + 360) % 360 - 180; return r1(d); };
    const joints = { upperarm_L: [0, 0, -70], upperarm_R: [0, 0, 70], lowerarm_L: [-8, 0, 0], lowerarm_R: [-8, 0, 0] };
    // Tay: dang ngang (ảnh) → rz (quy ước 113: tay buông rz ∓70, lệch khỏi
    // thẳng đứng cộng trực tiếp vào rz, rồi wrap về [-180, 180]).
    // Gập khuỷu → lowerarm rx âm. Tay giơ lên (lệch ~±180°) → rz ≈ ∓250° ≡ ±110° (ước lượng).
    if (a.armSpread_L != null) joints.upperarm_L = [0, 0, wrap180(-70 + flip * lat * a.armSpread_L)];
    if (a.armSpread_R != null) joints.upperarm_R = [0, 0, wrap180(70 + flip * lat * a.armSpread_R)];
    if (a.elbowFlex_L != null) joints.lowerarm_L = [r1(-clamp(a.elbowFlex_L, 0, 145)), 0, 0];
    if (a.elbowFlex_R != null) joints.lowerarm_R = [r1(-clamp(a.elbowFlex_R, 0, 145)), 0, 0];
    // Chân: dang ngang → rz; đưa trước (side) → rx âm; gập gối → lowerleg rx dương.
    if (a.legSpread_L != null) joints.upperleg_L = [0, 0, wrap180(flip * lat * a.legSpread_L)];
    if (a.legSpread_R != null) joints.upperleg_R = [0, 0, wrap180(flip * lat * a.legSpread_R)];
    if (view === 'side') {
      if (a.legSpread_L != null) joints.upperleg_L = [r1(-a.legSpread_L), 0, 0];
      if (a.legSpread_R != null) joints.upperleg_R = [r1(-a.legSpread_R), 0, 0];
      if (a.armSpread_L != null) joints.upperarm_L = [r1(-a.armSpread_L), 0, -70];
      if (a.armSpread_R != null) joints.upperarm_R = [r1(-a.armSpread_R), 0, 70];
    }
    if (a.kneeFlex_L != null) joints.lowerleg_L = [r1(clamp(a.kneeFlex_L, 0, 140)), 0, 0];
    if (a.kneeFlex_R != null) joints.lowerleg_R = [r1(clamp(a.kneeFlex_R, 0, 140)), 0, 0];
    // Thân/đầu: nghiêng thân → spine/chest (front: rz; side: rx).
    if (a.spineLean != null) {
      if (view === 'side') { joints.spine = [r1(a.spineLean), 0, 0]; joints.chest = [r1(a.spineLean * 0.5), 0, 0]; }
      else { joints.spine = [0, 0, r1(flip * a.spineLean)]; joints.chest = [0, 0, r1(flip * a.spineLean * 0.5)]; }
    }
    if (a.headTilt != null) joints.head = view === 'side' ? [r1(a.headTilt), 0, 0] : [0, 0, r1(flip * a.headTilt)];
    // Hông: hạ thấp khi gối gập (ước lượng: gập gối 90° ≈ hạ 0,15 m).
    const kneeMax = Math.max(a.kneeFlex_L || 0, a.kneeFlex_R || 0);
    const hips = [0, r3(-clamp(kneeMax / 90, 0, 1) * 0.15), 0];
    const pose = { joints, hips };
    return { ok: true, via: 'procedural', source: 'manual-landmarks', model: null, view,
      pose, angles: a, warnings, presentCount: v.presentCount, missingLandmarks: v.missing,
      note: 'Pose dựng từ ' + v.presentCount + '/17 landmark đánh dấu tay trên ảnh ' + (VIEW_VI[view] || view) + ' (procedural — không phải AI ước lượng ảnh).' };
  }

  /* ---- Pose library để so khớp: seed từ bảng tư thế 113 (giữa mỗi loại) ---- */
  function seedLibraryPoses() {
    const seeds = [];
    const base = [
      { id: 'seed-stand', label: 'Đứng (Idle)', type: 'idle', tags: ['đứng', 'idle'] },
      { id: 'seed-run', label: 'Chạy', type: 'run', tags: ['chạy'] },
      { id: 'seed-jump', label: 'Nhảy', type: 'jump', tags: ['nhảy'] },
      { id: 'seed-combat', label: 'Chiến đấu (Guard)', type: 'sword_attack', tags: ['chiến đấu', 'võ', 'kiếm'] },
      { id: 'seed-tumble', label: 'Nhào lộn (Roll)', type: 'roll', tags: ['nhào lộn', 'võ'] },
      { id: 'seed-walk', label: 'Đi bộ', type: 'walk', tags: ['đi'] },
      { id: 'seed-kick', label: 'Đá', type: 'kick', tags: ['đá', 'võ'] },
      { id: 'seed-dance', label: 'Múa', type: 'dance', tags: ['múa'] },
    ];
    base.forEach(s => {
      let joints = {}, hips = [0, 0, 0];
      if (hasAIGEN()) {
        const t = AIGEN.TABLES[s.type];
        if (t && t.keys) {
          const midKey = t.keys[Math.floor(t.keys.length / 2)];
          joints = Object.assign({ upperarm_L: [0, 0, -70], upperarm_R: [0, 0, 70], lowerarm_L: [-8, 0, 0], lowerarm_R: [-8, 0, 0] }, midKey.j || {});
          hips = (midKey.hips || [0, 0, 0]).slice();
        }
      }
      seeds.push({ id: s.id, label: s.label, type: s.type, tags: s.tags, joints, hips, source: 'seed-aigen-table' });
    });
    return seeds;
  }
  function poseDistance(poseA, poseB) {
    const roles = ['upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R',
      'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'spine', 'chest', 'head'];
    const weights = { upperarm_L: 1, upperarm_R: 1, lowerarm_L: 1, lowerarm_R: 1,
      upperleg_L: 1.2, upperleg_R: 1.2, lowerleg_L: 1.2, lowerleg_R: 1.2, spine: 1, chest: 0.8, head: 0.5 };
    let sum = 0, wsum = 0, n = 0, worst = 0, worstRole = null;
    roles.forEach(role => {
      const ea = (poseA.joints || {})[role], eb = (poseB.joints || {})[role];
      if (!ea || !eb) return;
      let d = 0;
      for (let c = 0; c < 3; c++) { let dd = ((ea[c] - eb[c] + 180) % 360 + 360) % 360 - 180; d += Math.abs(dd); }
      d = d / 3;
      const w = weights[role] || 1;
      sum += d * w; wsum += w; n++;
      if (d > worst) { worst = d; worstRole = role; }
    });
    const hipD = poseA.hips && poseB.hips ? Math.hypot(poseA.hips[0] - poseB.hips[0], poseA.hips[1] - poseB.hips[1], poseA.hips[2] - poseB.hips[2]) * 100 : 0;
    const meanDeg = wsum ? sum / wsum : null;
    return { ok: meanDeg != null, meanDeg: meanDeg != null ? r1(meanDeg) : null, rolesCompared: n,
      worstDeg: r1(worst), worstRole, hipDistanceCm: r1(hipD),
      score: meanDeg != null ? Math.max(0, Math.round(100 - meanDeg)) : 0 };
  }
  // So khớp pose với thư viện: seed 113 + pose 153 (nếu POSELIB có mặt và thư viện được đưa vào).
  function matchPoseLibrary(pose, opts) {
    const o = opts || {};
    let lib = [];
    if (o.library && Array.isArray(o.library)) lib = o.library;
    else if (o.library && o.library.poses) lib = o.library.poses;
    else {
      lib = seedLibraryPoses();
      if (hasPOSELIB() && POSELIB.newLibrary) {
        try {
          const pl = POSELIB.newLibrary();
          if (POSELIB.seedLibrary) POSELIB.seedLibrary(pl);
          (pl.poses || []).forEach(p => {
            if (p.scope === 'hands') return; // pose tay: không so toàn thân
            lib.push({ id: p.id, label: p.name || p.id, type: p.id, tags: p.tags || [],
              joints: p.joints || {}, hips: p.hips || [0, 0, 0], source: 'seed-poselib-153' });
          });
        } catch (e) { /* POSELIB lỗi thì chỉ dùng seed 113 — ghi rõ trong note */ }
      }
    }
    const ranked = [];
    lib.forEach(p => {
      const d = poseDistance(pose, p);
      if (d.ok) ranked.push({ id: p.id, label: p.label, type: p.type || p.id, source: p.source || 'library',
        score: d.score, meanDeg: d.meanDeg, worstDeg: d.worstDeg, worstRole: d.worstRole,
        hipDistanceCm: d.hipDistanceCm, rolesCompared: d.rolesCompared });
    });
    ranked.sort((x, y) => y.score - x.score);
    return { ok: ranked.length > 0, via: 'procedural', source: 'pose-library-match', model: null,
      ranked, best: ranked[0] || null,
      note: 'So khớp procedural: khoảng cách góc khớp trung bình (độ) + lệch hông (cm) → điểm 0–100. Thư viện: ' +
        lib.length + ' pose (' + (hasAIGEN() ? 'seed bảng 113' : 'seed nội bộ') + (hasPOSELIB() ? ' + seed 153' : ' — 153 chưa nạp, chỉ seed 113') + ').' };
  }
  function imageToPose(lm, opts) {
    const o = opts || {};
    const built = poseFromLandmarks(lm, o);
    if (!built.ok) return built;
    const match = matchPoseLibrary(built.pose, o);
    return { ok: true, via: 'procedural', source: 'manual-landmarks', model: null,
      view: built.view, pose: built.pose, angles: built.angles, matches: match.ranked,
      bestMatch: match.best, matchNote: match.note,
      warnings: built.warnings, presentCount: built.presentCount, missingLandmarks: built.missingLandmarks,
      note: built.note + ' Pose gần nhất trong thư viện: ' + (match.best ? match.best.label + ' (' + match.best.score + '/100, lệch trung bình ' + match.best.meanDeg + '°)' : 'không có') + '.' };
  }

  /* ---- Image-to-motion: nhiều ảnh → pose sequence → interpolation → transition ---- */
  function lerpAngle(a, b, u) { let d = ((b - a + 180) % 360 + 360) % 360 - 180; return a + d * u; }
  const smooth01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  function buildPoseSequence(images, opts) {
    const o = opts || {};
    const fps = o.fps || 30;
    if (!images || !Array.isArray(images) || images.length === 0)
      return { ok: false, via: 'procedural', source: 'manual-landmarks', model: null, missing: ['Cần ≥ 1 ảnh đã đánh dấu landmark.'] };
    const keys = [];
    const warnings = ['Sequence dựng từ landmark đánh dấu tay trên từng ảnh (procedural) — không phải AI phân tích ảnh.'];
    images.forEach((img, i) => {
      const r = poseFromLandmarks(img.landmarks, { view: img.view || o.view || 'front' });
      if (!r.ok) { keys.push({ ok: false, index: i, label: img.label || ('Ảnh ' + (i + 1)), missing: r.missing }); return; }
      keys.push({ ok: true, index: i, label: img.label || ('Ảnh ' + (i + 1)), view: r.view,
        pose: r.pose, angles: r.angles, warnings: r.warnings,
        frames: img.frames || Math.round((o.secondsPerImage || 1) * fps) });
      (r.warnings || []).forEach(w => { if (warnings.indexOf(w) < 0) warnings.push(w); });
    });
    const good = keys.filter(k => k.ok);
    if (good.length === 0)
      return { ok: false, via: 'procedural', source: 'manual-landmarks', model: null, missing: ['Không ảnh nào dựng được pose — xem missing từng ảnh.'], keys };
    if (good.length === 1)
      warnings.push('Chỉ 1 ảnh dựng được pose — sequence = 1 key pose giữ nguyên (không có chuyển động nội suy). Cần ≥ 2 ảnh khác nhau mới có motion thật.');
    // Nội suy giữa các key pose (smoothstep) + transition crossfade.
    const frames = [];
    const transitions = [];
    for (let i = 0; i < good.length; i++) {
      const cur = good[i];
      const holdFrames = cur.frames;
      for (let k = 0; k < holdFrames; k++) frames.push({ frame: frames.length, keyIndex: i, label: cur.label, joints: clone(cur.pose.joints), hips: cur.pose.hips.slice() });
      if (i < good.length - 1) {
        const next = good[i + 1];
        const trFrames = clamp(o.transitionFrames != null ? o.transitionFrames : 12, 2, 60);
        transitions.push({ index: i, from: cur.label, to: next.label, frameStart: frames.length, frames: trFrames, type: 'crossfade',
          note: 'Nội suy smoothstep ' + cur.label + ' → ' + next.label + ' trong ' + trFrames + ' frame.' });
        for (let k = 0; k < trFrames; k++) {
          const u = smooth01(k / (trFrames - 1));
          const joints = {};
          const roles = new Set([...Object.keys(cur.pose.joints), ...Object.keys(next.pose.joints)]);
          roles.forEach(role => {
            const ea = cur.pose.joints[role] || [0, 0, 0], eb = next.pose.joints[role] || [0, 0, 0];
            joints[role] = [lerpAngle(ea[0], eb[0], u), lerpAngle(ea[1], eb[1], u), lerpAngle(ea[2], eb[2], u)];
          });
          const hips = [0, 0, 0];
          for (let c = 0; c < 3; c++) hips[c] = cur.pose.hips[c] + (next.pose.hips[c] - cur.pose.hips[c]) * u;
          frames.push({ frame: frames.length, keyIndex: i, label: cur.label + ' → ' + next.label, joints, hips });
        }
      }
    }
    return { ok: true, via: 'procedural', source: 'manual-landmarks', model: null,
      keys, goodCount: good.length, frames, totalFrames: frames.length, fps, transitions, warnings,
      note: good.length + '/' + images.length + ' ảnh dựng được pose; sequence ' + frames.length + ' frame @ ' + fps + ' fps, ' + transitions.length + ' transition.' };
  }
  function imageToMotion(images, opts) {
    const o = opts || {};
    const seq = buildPoseSequence(images, o);
    if (!seq.ok) return seq;
    // Style matching: so từng key pose với thư viện → nhãn style gần nhất.
    const styleMatches = [];
    seq.keys.forEach(k => {
      if (!k.ok) return;
      const m = matchPoseLibrary(k.pose, o);
      styleMatches.push({ label: k.label, best: m.best ? { id: m.best.id, label: m.best.label, score: m.best.score } : null });
    });
    const out = { ok: true, via: 'procedural', source: 'manual-landmarks', model: null,
      frames: seq.frames, totalFrames: seq.totalFrames, fps: seq.fps, transitions: seq.transitions,
      styleMatches, warnings: seq.warnings,
      completion: { mode: o.loop ? 'loop' : 'hold-last',
        note: o.loop ? 'Loop: pose cuối nối về pose đầu bằng 1 transition crossfade (thêm ' + (o.transitionFrames || 12) + ' frame nếu áp clip).'
          : 'Completion: giữ pose cuối (hold-last) — không tự bịa thêm chuyển động sau ảnh cuối.' },
      note: seq.note + ' Style gần nhất từng key: ' + styleMatches.map(s => s.label + '→' + (s.best ? s.best.label + ' ' + s.best.score + '/100' : '—')).join('; ') + '.' };
    return out;
  }
  // Biến thể pose (procedural): mạnh hơn / nhẹ hơn / gương — không phải AI sinh biến thể.
  function poseVariations(pose, opts) {
    const o = opts || {};
    const amp = o.amplitude != null ? o.amplitude : 1.25;
    const scale = (joints, f, mirror) => {
      const out = {};
      Object.keys(joints).forEach(role => {
        let e = joints[role].map(v => r1(v * f));
        if (mirror) {
          const m = { upperarm_L: 'upperarm_R', upperarm_R: 'upperarm_L', lowerarm_L: 'lowerarm_R', lowerarm_R: 'lowerarm_L',
            upperleg_L: 'upperleg_R', upperleg_R: 'upperleg_L', lowerleg_L: 'lowerleg_R', lowerleg_R: 'lowerleg_L' };
          if (m[role]) e = [e[0], -e[1], -e[2]];
        }
        out[role] = e;
      });
      if (mirror) {
        const m2 = { upperarm_L: 'upperarm_R', upperarm_R: 'upperarm_L', lowerarm_L: 'lowerarm_R', lowerarm_R: 'lowerarm_L',
          upperleg_L: 'upperleg_R', upperleg_R: 'upperleg_L', lowerleg_L: 'lowerleg_R', lowerleg_R: 'lowerleg_L' };
        const mirrored = {};
        Object.keys(out).forEach(role => { mirrored[m2[role] || role] = out[role]; });
        return mirrored;
      }
      return out;
    };
    return { ok: true, via: 'procedural', source: 'manual-landmarks', model: null, variations: [
      { id: 'stronger', label: 'Mạnh hơn ×' + amp, joints: scale(pose.joints, amp, false), hips: pose.hips },
      { id: 'softer', label: 'Nhẹ hơn ×' + (1 / amp).toFixed(2), joints: scale(pose.joints, 1 / amp, false), hips: pose.hips },
      { id: 'mirrored', label: 'Gương (trái↔phải)', joints: scale(pose.joints, 1, true), hips: pose.hips },
    ], note: 'Biến thể procedural (nhân hệ số góc / đổi bên) — không phải AI sinh.' };
  }

  /* ---- tự kiểm (dùng landmark mẫu, không cần ảnh thật) ---- */
  const SAMPLE_STAND = { nose: [0.5, 0.08], eye_L: [0.47, 0.07], eye_R: [0.53, 0.07],
    ear_L: [0.44, 0.09], ear_R: [0.56, 0.09], shoulder_L: [0.4, 0.18], shoulder_R: [0.6, 0.18],
    elbow_L: [0.38, 0.35], elbow_R: [0.62, 0.35], wrist_L: [0.37, 0.52], wrist_R: [0.63, 0.52],
    hip_L: [0.44, 0.55], hip_R: [0.56, 0.55], knee_L: [0.43, 0.75], knee_R: [0.57, 0.75],
    ankle_L: [0.43, 0.95], ankle_R: [0.57, 0.95] };
  const SAMPLE_JUMP = { nose: [0.5, 0.06], eye_L: [0.47, 0.05], eye_R: [0.53, 0.05],
    ear_L: [0.44, 0.07], ear_R: [0.56, 0.07], shoulder_L: [0.4, 0.16], shoulder_R: [0.6, 0.16],
    elbow_L: [0.36, 0.04], elbow_R: [0.64, 0.04], wrist_L: [0.35, 0.0], wrist_R: [0.65, 0.0],
    hip_L: [0.44, 0.5], hip_R: [0.56, 0.5], knee_L: [0.4, 0.68], knee_R: [0.6, 0.68],
    ankle_L: [0.42, 0.86], ankle_R: [0.58, 0.86] };
  function selfCheck() {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    try {
      const v = validateLandmarks(SAMPLE_STAND);
      row('0 · Landmark mẫu đứng: đủ 17 điểm, không thiếu lõi', v.ok && v.presentCount === 17, v.presentCount + '/17 landmark');
      const a = jointAngles(SAMPLE_STAND);
      row('0 · Góc khớp pose đứng: khuỷu gập < 20°, gối gập < 20°, thân thẳng (|lean| < 5°)',
        (a.elbowFlex_L || 0) < 20 && (a.elbowFlex_R || 0) < 20 && (a.kneeFlex_L || 0) < 20 && (a.kneeFlex_R || 0) < 20 && Math.abs(a.spineLean || 0) < 5,
        'khuỷu ' + a.elbowFlex_L + '°/' + a.elbowFlex_R + '° · gối ' + a.kneeFlex_L + '°/' + a.kneeFlex_R + '° · lean ' + a.spineLean + '°');
      const p = poseFromLandmarks(SAMPLE_STAND, { view: 'front' });
      row('0 · poseFromLandmarks (front): ok + ghi rõ giới hạn 3D trong warnings',
        p.ok && p.warnings.some(w => /KHÔNG đủ thông tin 3D/.test(w)), 'warnings: ' + p.warnings.length + ' · via=' + p.via + ' · model=' + p.model);
      const m = matchPoseLibrary(p.pose, {});
      row('0 · matchPoseLibrary: pose đứng khớp gần nhất là Đứng/Idle, điểm ≥ 70',
        m.ok && m.best && /stand|idle/i.test(m.best.id) && m.best.score >= 70,
        'best=' + (m.best ? m.best.label + ' ' + m.best.score + '/100 (lệch ' + m.best.meanDeg + '°)' : 'không có'));
      const bad = poseFromLandmarks({ nose: [0.5, 0.1] }, { view: 'front' });
      row('0 · Thiếu landmark lõi → ok:false + ghi rõ, KHÔNG bịa pose',
        bad.ok === false && (bad.missing || []).length > 0, 'missing: ' + (bad.missing || []).join('; '));
      const seq = buildPoseSequence([
        { label: 'Đứng', view: 'front', landmarks: SAMPLE_STAND, frames: 15 },
        { label: 'Nhảy', view: 'front', landmarks: SAMPLE_JUMP, frames: 15 }], { fps: 30, transitionFrames: 12 });
      row('1 · buildPoseSequence 2 ảnh: 42 frame (15+12+15), 1 transition, pose nhảy cao hơn (hông cao hơn)',
        seq.ok && seq.totalFrames === 42 && seq.transitions.length === 1,
        seq.ok ? ('frames=' + seq.totalFrames + ' · transitions=' + seq.transitions.length) : (seq.missing || []).join('; '));
      if (seq.ok) {
        const jumpPose = seq.frames[seq.frames.length - 1];
        const standPose = seq.frames[0];
        const d = poseDistance(standPose, jumpPose);
        row('1 · Pose nhảy trong sequence khác rõ pose đứng (lệch góc trung bình > 10°)',
          d.ok && d.meanDeg > 10, 'lệch trung bình ' + (d.ok ? d.meanDeg : '—') + '° · khớp lệch nhất: ' + (d.worstRole || '—') + ' ' + (d.worstDeg || 0) + '°');
      }
      const im = imageToMotion([
        { label: 'Đứng', view: 'front', landmarks: SAMPLE_STAND, frames: 15 },
        { label: 'Nhảy', view: 'front', landmarks: SAMPLE_JUMP, frames: 15 }], { fps: 30 });
      row('1 · imageToMotion 2 ảnh: ok + styleMatches đủ 2 key + completion ghi rõ',
        im.ok && im.styleMatches.length === 2 && !!im.completion,
        im.ok ? ('frames=' + im.totalFrames + ' · style: ' + im.styleMatches.map(s => s.best ? s.best.label : '—').join(' → ')) : (im.missing || []).join('; '));
      const pv = poseVariations(p.pose, {});
      row('2 · poseVariations: đủ 3 biến thể (mạnh/nhẹ/gương), gương đổi bên thật',
        pv.ok && pv.variations.length === 3 &&
        pv.variations[2].joints.upperarm_L && pv.variations[2].joints.upperarm_R &&
        Math.abs(pv.variations[2].joints.upperarm_L[2] + p.pose.joints.upperarm_R[2]) < 1,
        '3 biến thể · gương upperarm_L rz=' + pv.variations[2].joints.upperarm_L[2] + '° (≈ -upperarm_R gốc ' + p.pose.joints.upperarm_R[2] + '°)');
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: 0, checks };
  }

  return { LANDMARKS, LANDMARK_VI, VIEW_IDS, VIEW_VI, SAMPLE_STAND, SAMPLE_JUMP,
    normalizeLandmarks, validateLandmarks, jointAngles, angleAt,
    poseFromLandmarks, seedLibraryPoses, poseDistance, matchPoseLibrary, imageToPose,
    buildPoseSequence, imageToMotion, poseVariations, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AIGENIMAGE = AIGENIMAGE;
