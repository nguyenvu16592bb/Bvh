"use strict";
/* ===================================================================================
   90_footlock.js — FOOT-LOCK + FLOOR + BÙ HÔNG (Đội E, v9)
   Logic thuần (không chạm DOM), xây TRÊN API đã có, không viết lại solver:
   - Sàn / mặt đất: đo từ tư thế nghỉ (theo SOLVE.prepare: min(mesh lo, cổ chân /
     ngón chân lúc nghỉ)); kẹp bằng POSE.twoBone (IKFK2.legIK nếu có).
   - Foot-lock: ghim IK theo khoảng frame qua IKFK3.pinIK (đã có sẵn — chỉ cần
     UI + hook phát lại); vị trí bàn chân trụ giữ nguyên, sai số trượt đo bằng mm.
   - Bù hông: hạ hông thì chân trụ vẫn khóa — tính hông mới từ vị trí chân khóa +
     độ dài chân (IK 2-bone ngược), báo độ hạ hông (mm).
   - Giới hạn chân đá (theo audit shaolin72-realmocap): hông→đích dài hơn chân
     thì KHÔNG khóa sàn được — kickReachable báo rõ, không cố giải.
   Mọi hàm kiểm tra xương tồn tại trước khi dùng: thiếu thì trả
   { ok:false, missing:[...] } chứ không crash.
   Trạng thái theo scene: sc.footlock = { floorY, floorOn, lockOn, locked,
   liftMm, hipComp, lastSlideMm, lastPenMm } — đúng mẫu sc.ikfk2/sc.ikfk3.
   Số đo gốc (audit): chân trụ trượt 174–178 mm, chìm sàn −44,7 mm, hông tụt
   40 mm (0,6606 → 0,621 m); khóa chân trụ giữ ≤ 30,1 mm (Blender v6);
   chân đá không tới được: hông→đích 0,684 m > chân 0,469 m (còn cách đích
   98,4 mm, gối lệch 69,8 mm). Mục tiêu trong trang: trượt ≤ 2 mm (như ghim
   IK cũ), lún sàn sau FLOOR ≤ 1 mm.
   CHƯA CÓ hook — cần đội tích hợp: xem FOOTLOCK.HOOK_SPEC cuối file.
   =================================================================================== */
const FOOTLOCK = (() => {
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasIKFK3 = () => typeof IKFK3 !== 'undefined';
  const MM = 1000;
  const mm = v => +(v * MM).toFixed(1);
  const SIDES = ['L', 'R'];
  const sideVi = s => s === 'L' ? 'trái' : 'phải';
  const clamp01 = v => M.clamp(v == null ? 0 : v, 0, 1);

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) {
    if (!sc.footlock) sc.footlock = {
      floorY: null,          // chiều cao sàn (m), null = chưa đo
      floorOn: true,         // FLOOR bật/tắt
      lockOn: { L: false, R: false },   // foot-lock bật/tắt từng chân
      locked: { L: null, R: null },     // {pos:[x,y,z] cổ chân, soleY, f0, f1} | null
      liftMm: 50,            // chân nhấc cao hơn sàn quá ngưỡng này → coi là đang bước, tạm thả khóa
      hipComp: { enabled: true, lastDropMm: 0 },
      lastSlideMm: { L: null, R: null },
      lastPenMm: { L: 0, R: 0 },
    };
    return sc.footlock;
  }

  /* ---------------- xương chân + độ dài ---------------- */
  function legJoints(sc, side) {
    const R = SK.roles(sc);
    const miss = [];
    if (R['upperleg_' + side] == null) miss.push('đùi ' + sideVi(side) + ' (upperleg_' + side + ')');
    if (R['lowerleg_' + side] == null) miss.push('cẳng chân ' + sideVi(side) + ' (lowerleg_' + side + ')');
    if (R['foot_' + side] == null) miss.push('bàn chân ' + sideVi(side) + ' (foot_' + side + ')');
    if (miss.length) return { ok: false, missing: miss };
    return { ok: true, joints: [R['upperleg_' + side], R['lowerleg_' + side], R['foot_' + side]], foot: R['foot_' + side], toe: R['toe_' + side] ?? null };
  }
  /* độ dài chân lúc nghỉ (m) + chiều cao cổ chân trên sàn lúc nghỉ */
  function legLen(sc, side) {
    const lj = legJoints(sc, side);
    if (!lj.ok) return lj;
    const W0 = SK.worldRest(sc);
    const pos = j => M.m4pos(W0[j]);
    const thigh = M.dist(pos(lj.joints[0]), pos(lj.joints[1]));
    const shin = M.dist(pos(lj.joints[1]), pos(lj.joints[2]));
    const fh = floorHeight(sc);
    const ankleH = fh.ok ? Math.max(0, pos(lj.joints[2])[1] - fh.floorY) : 0;
    return { ok: true, thigh: +thigh.toFixed(4), shin: +shin.toFixed(4), total: +(thigh + shin).toFixed(4),
      totalMm: mm(thigh + shin), ankleH: +ankleH.toFixed(4), ankleHMm: mm(ankleH), joints: lj.joints, foot: lj.foot, toe: lj.toe };
  }
  /* cực gối: IKFK2.defaultPole nếu có, không thì POSE.poleOf */
  function legPole(sc, p, side) {
    const key = 'leg' + side;
    if (hasIKFK2()) { try { const pole = IKFK2.defaultPole(sc, p, key); if (pole) return pole; } catch (e) { /* rơi xuống POSE.poleOf */ } }
    try { const ch = POSE.chainsOf(sc)[key]; if (ch) return POSE.poleOf(POSE.world(p), ch, sc); } catch (e) { /* không có cực */ }
    return null;
  }
  /* giải IK chân tới đích T (giữ hướng bàn chân), trả sai số (m) */
  function solveLeg(p, side, T, o = {}) {
    const sc = p.sc, lj = legJoints(sc, side);
    if (!lj.ok) return lj;
    const res = POSE.twoBone(p, ...lj.joints, T, o.pole || legPole(sc, p, side) || null, { keepEnd: o.keepEnd !== false });
    return { ok: true, err: res.err, reached: res.reached, joints: lj.joints };
  }

  /* ---------------- 1 · FLOOR: chiều cao sàn + kẹp ---------------- */
  /* Đo chiều cao sàn thực tế từ tư thế nghỉ: min(đáy mesh, cổ chân/ngón chân
     lúc nghỉ) — cùng công thức SOLVE.prepare (07_solve.js l.36). */
  function floorHeight(sc) {
    const S = st(sc);
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    const R = SK.roles(sc);
    const W0 = SK.worldRest(sc);
    let floorY = null;
    const footY = {};
    for (const s of SIDES) {
      const f = R['foot_' + s];
      if (f == null) continue;
      const y = M.m4pos(W0[f])[1];
      footY[s] = +y.toFixed(4);
      let yMin = y;
      const t = R['toe_' + s];
      if (t != null) yMin = Math.min(yMin, M.m4pos(W0[t])[1]);
      floorY = floorY == null ? yMin : Math.min(floorY, yMin);
    }
    if (floorY == null) return { ok: false, missing: ['không có xương bàn chân (foot_L/foot_R) để đo sàn'] };
    let meshLo = null;
    try { const h = SK.height(sc); meshLo = +h.lo.toFixed(4); if (h.lo < floorY) floorY = h.lo; } catch (e) { /* rig không có mesh/khớp để đo thêm */ }
    S.floorY = floorY;
    return { ok: true, floorY: +floorY.toFixed(4), floorYMm: mm(floorY), footYMm: footY, meshLoMm: meshLo == null ? null : mm(meshLo),
      method: meshLo != null && meshLo <= Math.min(...Object.values(footY)) ? 'đáy mesh lúc nghỉ' : 'cổ chân/ngón chân lúc nghỉ' };
  }
  function floorY(sc) {
    const S = st(sc);
    if (S.floorY == null) { const r = floorHeight(sc); if (!r.ok) return r; }
    return { ok: true, floorY: S.floorY, floorYMm: mm(S.floorY) };
  }
  /* trạng thái 1 bàn chân trong pose p: vị trí cổ chân, cao độ lòng bàn chân
     (soleY = cổ chân − chiều cao cổ chân lúc nghỉ), cao độ mũi chân */
  function footState(sc, p, side) {
    const lj = legJoints(sc, side);
    if (!lj.ok) return lj;
    const fy = floorY(sc);
    if (!fy.ok) return fy;
    const W = POSE.world(p);
    const ankle = M.m4pos(W[lj.foot]);
    const ll = legLen(sc, side);
    const soleY = ankle[1] - (ll.ok ? ll.ankleH : 0);
    let toeY = null, toePos = null;
    if (lj.toe != null) { toePos = M.m4pos(W[lj.toe]); toeY = toePos[1]; }
    return { ok: true, ankle, soleY, toeY, toePos, floorY: fy.floorY,
      soleHeightMm: mm(soleY - fy.floorY), ankleHeightMm: mm(ankle[1] - fy.floorY) };
  }
  /* đo lún sàn (mm) — lòng bàn chân / mũi chân thấp hơn sàn bao nhiêu;
     0 = không lún. Không sửa pose. */
  function measurePenetration(sc, p) {
    const fy = floorY(sc);
    if (!fy.ok) return fy;
    const pen = {};
    let maxMm = 0;
    const missing = [];
    for (const s of SIDES) {
      const fs = footState(sc, p, s);
      if (!fs.ok) { missing.push(...fs.missing); pen[s] = null; continue; }
      const soleMm = Math.max(0, mm(fy.floorY - fs.soleY));
      const toeMm = fs.toeY == null ? null : Math.max(0, mm(fy.floorY - fs.toeY));
      pen[s] = { soleMm, toeMm };
      maxMm = Math.max(maxMm, soleMm, toeMm || 0);
    }
    st(sc).lastPenMm = { L: pen.L ? pen.L.soleMm : 0, R: pen.R ? pen.R.soleMm : 0 };
    return { ok: true, pen, maxMm, floorYMm: mm(fy.floorY), missing };
  }
  /* FLOOR: kẹp mọi xương bàn chân không lún dưới sàn (sửa pose p tại chỗ).
     Cổ chân được kéo lên bằng IK chân tới [x, sàn + chiều cao cổ chân lúc nghỉ, z]
     (giữ hướng bàn chân); mũi chân còn lún thì ngóc bàn chân lên quanh trục ngang.
     Trả danh sách xương bị lún + độ lún (mm) trước/sau. */
  function floorClamp(sc, p, o = {}) {
    const S = st(sc);
    const fy = floorY(sc);
    if (!fy.ok) return fy;
    const before = measurePenetration(sc, p);
    if (!before.ok) return before;
    const clamped = [];
    const joints = [];
    const apply = S.floorOn && o.floor !== false;
    for (const s of SIDES) {
      const fs = footState(sc, p, s);
      if (!fs.ok) continue;
      const penBefore = before.pen[s] ? before.pen[s].soleMm : 0;
      const toeBefore = before.pen[s] ? before.pen[s].toeMm : null;
      let penAfter = penBefore, toeAfter = toeBefore;
      if (apply && penBefore > 0) {
        const ll = legLen(sc, s);
        const T = [fs.ankle[0], fy.floorY + (ll.ok ? ll.ankleH : 0), fs.ankle[2]];
        const r = solveLeg(p, s, T, {});
        if (r.ok) joints.push(...r.joints);
      }
      if (apply) {
        // mũi chân còn lún sau khi nâng cổ chân → ngóc bàn chân lên
        const fs2 = footState(sc, p, s);
        if (fs2.ok && fs2.toeY != null && fs2.toeY < fy.floorY - 0.0005) {
          const lj = legJoints(sc, s);
          const footLen = M.dist(fs2.ankle, fs2.toePos) || 0.1;
          const need = Math.asin(M.clamp((fy.floorY - fs2.toeY) / footLen, -1, 1));
          const ang = M.clamp(need, 0, 60 * M.D2R);
          if (ang > 1e-4) {
            const W = POSE.world(p);
            const footDir = M.norm(M.sub(fs2.toePos, fs2.ankle));
            const lat = M.norm(M.cross([0, 1, 0], footDir));
            if (M.len(lat) > 1e-6) { POSE.rotateWorld(p, lj.foot, lat, ang); joints.push(lj.foot); }
          }
        }
      }
      const after = measurePenetration(sc, p);
      penAfter = after.pen[s] ? after.pen[s].soleMm : 0;
      toeAfter = after.pen[s] ? after.pen[s].toeMm : null;
      if (penBefore > 0 || (toeBefore != null && toeBefore > 0)) {
        clamped.push({ side: s, label: 'chân ' + sideVi(s), penBeforeMm: penBefore, penAfterMm: penAfter,
          toeBeforeMm: toeBefore, toeAfterMm: toeAfter });
      }
    }
    const afterAll = measurePenetration(sc, p);
    return { ok: true, applied: apply, floorYMm: mm(fy.floorY), clamped,
      maxPenBeforeMm: before.maxMm, maxPenAfterMm: afterAll.maxMm,
      joints: [...new Set(joints)] };
  }

  /* ---------------- 2 · FOOT-LOCK ---------------- */
  /* Khóa chân trụ tại vị trí hiện tại của pose p (mặc định: tư thế nghỉ).
     frameRange: [f0, f1] | {f0, f1} | null = cả clip. Đăng ký ghim IK theo
     khoảng frame qua IKFK3.pinIK nếu có (để hook phát lại dùng chung). */
  function lockFoot(sc, side, frameRange, p) {
    if (side !== 'L' && side !== 'R') return { ok: false, missing: ['side phải là L hoặc R'] };
    const lj = legJoints(sc, side);
    if (!lj.ok) return lj;
    const pose = p || POSE.fromRest(sc);
    const fs = footState(sc, pose, side);
    if (!fs.ok) return fs;
    let f0 = 0, f1 = null;
    if (Array.isArray(frameRange)) { f0 = Math.max(0, Math.round(frameRange[0] || 0)); f1 = Math.round(frameRange[1]); }
    else if (frameRange && typeof frameRange === 'object') { f0 = Math.max(0, Math.round(frameRange.f0 || 0)); f1 = frameRange.f1 == null ? null : Math.round(frameRange.f1); }
    const S = st(sc);
    S.locked[side] = { pos: fs.ankle.slice(), soleY: fs.soleY, f0, f1 };
    S.lockOn[side] = true;
    let pin = null;
    if (hasIKFK3() && typeof IKFK3.pinIK === 'function') {
      const r = IKFK3.pinIK(sc, 'leg' + side, f0, f1 == null ? 1e9 : f1, fs.ankle.slice(), {});
      if (r.ok) pin = r.pin;
    }
    return { ok: true, side, label: 'chân ' + sideVi(side), target: fs.ankle.map(v => +v.toFixed(4)),
      targetMm: fs.ankle.map(v => mm(v)), f0, f1, pinned: !!pin,
      note: pin ? 'Đã ghim IK theo khoảng frame (IKFK3.pinIK)' : 'Đã khóa (chưa đăng ký ghim IKFK3 — cần đội tích hợp nối hook phát lại)' };
  }
  function unlockFoot(sc, side) {
    if (side !== 'L' && side !== 'R') return { ok: false, missing: ['side phải là L hoặc R'] };
    const S = st(sc);
    const was = S.locked[side];
    S.locked[side] = null;
    S.lockOn[side] = false;
    S.lastSlideMm[side] = null;
    let removedPins = 0;
    if (was && hasIKFK3() && typeof IKFK3.listPins === 'function' && typeof IKFK3.removePin === 'function') {
      const pins = IKFK3.listPins(sc, 'leg' + side);
      for (let i = pins.length - 1; i >= 0; i--) {
        if (M.dist(pins[i].target, was.pos) <= 0.001) { IKFK3.removePin(sc, 'leg' + side, i); removedPins++; }
      }
    }
    return { ok: true, side, hadLock: !!was, removedPins };
  }
  function isLocked(sc, side) { const S = st(sc); return !!(S.lockOn[side] && S.locked[side]); }
  /* sai số trượt (mm, mặt phẳng XZ) của chân trụ so với vị trí đã khóa;
     lifted = chân đang nhấc cao hơn sàn quá ngưỡng → tạm thả khóa. */
  function slideError(sc, p, side) {
    const S = st(sc);
    const lock = S.locked[side];
    if (!lock) return { ok: false, missing: ['chân ' + sideVi(side) + ' chưa khóa (lockFoot trước)'] };
    const fs = footState(sc, p, side);
    if (!fs.ok) return fs;
    const slideMm = mm(M.dist([fs.ankle[0], 0, fs.ankle[2]], [lock.pos[0], 0, lock.pos[2]]));
    const lifted = fs.soleHeightMm > S.liftMm;
    S.lastSlideMm[side] = slideMm;
    return { ok: true, side, slideMm, lifted, soleHeightMm: fs.soleHeightMm, liftMm: S.liftMm };
  }
  /* Áp foot-lock lên pose p tại frame (sửa p tại chỗ): chân trụ đang khóa mà
     không nhấc lên thì IK chân kéo cổ chân về đúng vị trí đã khóa.
     frame = null → coi như trong khoảng (dùng cho sửa 1 frame). */
  function applyLock(p, sc, frame, o = {}) {
    const S = st(sc);
    const applied = [];
    const missing = [];
    let maxSlideMm = 0;
    const joints = [];
    for (const s of SIDES) {
      if (!S.lockOn[s] || !S.locked[s]) continue;
      const lock = S.locked[s];
      if (frame != null && (frame < lock.f0 || (lock.f1 != null && frame > lock.f1))) {
        applied.push({ side: s, status: 'ngoài khoảng frame', slideMm: null }); continue;
      }
      const before = slideError(sc, p, s);
      if (!before.ok) { missing.push(...before.missing); continue; }
      if (before.lifted && o.holdWhenLifted !== true) {
        applied.push({ side: s, status: 'đang nhấc lên — tạm thả khóa', slideMm: before.slideMm, soleHeightMm: before.soleHeightMm });
        continue;
      }
      const r = solveLeg(p, s, lock.pos.slice(), {});
      if (!r.ok) { missing.push(...r.missing); continue; }
      joints.push(...r.joints);
      const after = slideError(sc, p, s);
      maxSlideMm = Math.max(maxSlideMm, after.ok ? after.slideMm : 0);
      applied.push({ side: s, status: 'đã khóa', slideMm: after.ok ? after.slideMm : null,
        slideBeforeMm: before.slideMm });
    }
    return { ok: true, applied, maxSlideMm, joints: [...new Set(joints)], missing };
  }

  /* ---------------- 3 · BÙ HÔNG KHI HẠ TRỌNG TÂM ---------------- */
  /* Hạ hông xuống dropMm (mm) trong khi (các) chân trụ vẫn khóa: hông mới =
     [x, y − drop, z], rồi giải lại chân khóa để giữ vị trí bàn chân.
     Hình học đúng: tầm với của chân tính từ KHỚP ĐÙI (upperleg — gốc chuỗi
     twoBone), không phải từ hông trung tâm (R.hips lệch ngang/dọc khỏi khớp
     đùi nên khoảng cách hông→cổ chân lúc nghỉ đã có thể vượt độ dài chân).
     Hạ thẳng đứng chỉ làm giảm khoảng cách khớp đùi→chân khóa nên luôn trong
     tầm — giới hạn thật là giải phẫu: hông không hạ thấp hơn chân khóa quá
     50 mm (ngồi xổm sâu hết cỡ). Trả độ hạ hông đạt được (mm) + sai số trượt. */
  function crouchCompensate(p, sc, dropMm, o = {}) {
    const S = st(sc);
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['không có xương hông (hips)'] };
    const lockedSides = SIDES.filter(s => S.lockOn[s] && S.locked[s] && (o.sides ? o.sides.includes(s) : true));
    if (!lockedSides.length) return { ok: false, missing: ['chưa khóa chân trụ nào (lockFoot trước) — không có điểm tựa để bù hông'] };
    const drop = Math.max(0, (dropMm || 0) / MM);
    const W = POSE.world(p);
    const hip = M.m4pos(W[R.hips]);
    const MIN_HIP_ABOVE_FOOT = 0.05;   // hông cách chân khóa tối thiểu 50 mm
    let maxDrop = Infinity;
    const perSide = [];
    for (const s of lockedSides) {
      const lj = legJoints(sc, s);
      if (!lj.ok) return lj;
      const U = M.m4pos(W[lj.joints[0]]);   // khớp đùi = gốc chuỗi chân
      const F = S.locked[s].pos;
      const vNow = U[1] - F[1];
      const m = Math.max(0, vNow - MIN_HIP_ABOVE_FOOT);
      perSide.push({ side: s, legTotalMm: legLen(sc, s).totalMm, horizMm: mm(Math.hypot(U[0] - F[0], U[2] - F[2])), maxDropMm: mm(m),
        limitReason: 'giới hạn giải phẫu (hông cách chân khóa tối thiểu 50 mm)' });
      maxDrop = Math.min(maxDrop, m);
    }
    const achieved = Math.min(drop, maxDrop);
    const reachable = drop <= maxDrop + 1e-9;
    const newHip = [hip[0], hip[1] - achieved, hip[2]];
    const joints = [R.hips];
    POSE.setWorldPos(p, R.hips, newHip);
    // giải lại chân khóa để giữ vị trí bàn chân
    const lockRes = applyLock(p, sc, null, {});
    joints.push(...lockRes.joints);
    // chân không khóa có thể lún theo hông hạ → kẹp sàn nếu FLOOR đang bật
    let floorRes = null;
    if (S.floorOn) { floorRes = floorClamp(sc, p, {}); joints.push(...(floorRes.joints || [])); }
    S.hipComp.lastDropMm = mm(achieved);
    return { ok: true, dropAskedMm: mm(drop), dropMm: mm(achieved), maxDropMm: mm(maxDrop),
      reachable, hipYMm: mm(newHip[1]), slideMm: lockRes.maxSlideMm,
      perSide, floorMaxPenAfterMm: floorRes ? floorRes.maxPenAfterMm : null,
      joints: [...new Set(joints)],
      note: reachable ? 'Hạ đủ như yêu cầu, chân trụ vẫn khóa' : 'Chỉ hạ được tới giới hạn giải phẫu (hông cách chân khóa tối thiểu 50 mm)' };
  }

  /* ---------------- 4 · GIỚI HẠN CHÂN ĐÁ ---------------- */
  /* Chân đá có tới được đích không? Nếu khớp đùi→đích dài hơn chân (duỗi hết cỡ)
     thì KHÔNG khóa sàn được — trả ok:false + số đo, không cố giải.
     Khoảng cách đo từ KHỚP ĐÙI (upperleg — gốc chuỗi twoBone), không phải từ
     hông trung tâm (lệch khỏi khớp đùi nên đo sai tầm với); hipMm giữ lại để
     đối chiếu với số audit (hông→đích 0,684 m).
     p: pose để lấy vị trí khớp (mặc định: tư thế nghỉ). */
  function kickReachable(sc, targetPos, side, p) {
    if (side !== 'L' && side !== 'R') return { ok: false, missing: ['side phải là L hoặc R'] };
    if (!targetPos || targetPos.length !== 3 || targetPos.some(v => !Number.isFinite(v)))
      return { ok: false, missing: ['đích phải là [x, y, z] số'] };
    const lj = legJoints(sc, side);
    if (!lj.ok) return lj;
    const ll = legLen(sc, side);
    if (!ll.ok) return ll;
    const pose = p || POSE.fromRest(sc);
    const R = SK.roles(pose.sc);
    if (R.hips == null) return { ok: false, missing: ['không có xương hông (hips)'] };
    const Wp = POSE.world(pose);
    const root = M.m4pos(Wp[lj.joints[0]]);   // khớp đùi = gốc chuỗi chân
    const hip = M.m4pos(Wp[R.hips]);
    const dist = M.dist(root, targetPos);
    const maxReach = ll.total * 0.99999;   // cùng maxReach mặc định của POSE.twoBone
    const ok = dist <= maxReach;
    return { ok, side, label: 'chân đá ' + sideVi(side), distMm: mm(dist), maxReachMm: mm(maxReach),
      legTotalMm: ll.totalMm, needMm: ok ? 0 : mm(dist - maxReach),
      rootMm: root.map(v => mm(v)), hipMm: hip.map(v => mm(v)), targetMm: targetPos.map(v => mm(v)),
      reason: ok ? null : 'vượt tầm chân',
      note: ok ? 'Trong tầm chân — có thể đưa tới đích (nhưng chân đá KHÔNG khóa sàn, chỉ chân trụ mới khóa)'
        : 'VƯỢT TẦM CHÂN — không khóa sàn được: khớp đùi→đích dài hơn chân duỗi hết cỡ. Chân đá dùng FK/IK tay lái đích di động, không khóa sàn (như audit shaolin: hông→đích 0,684 m > chân 0,469 m).' };
  }

  /* ---------------- gộp: 1 pose / cả clip ---------------- */
  /* Áp foot-lock rồi FLOOR lên pose p tại frame (sửa p tại chỗ).
     Dùng cho hook phát lại của đội tích hợp (xem HOOK_SPEC). */
  function applyToPose(p, sc, frame, o = {}) {
    const lockRes = applyLock(p, sc, frame, o);
    const floorRes = floorClamp(sc, p, o);
    const joints = [...new Set([...(lockRes.joints || []), ...(floorRes.joints || [])])];
    return { ok: true, lock: lockRes, floor: floorRes, joints,
      maxSlideMm: lockRes.maxSlideMm, maxPenAfterMm: floorRes.maxPenAfterMm };
  }
  /* Nướng foot-lock + FLOOR vào cả clip (ghi bằng POSE.writeFrame).
     UI phải chụp snapshot undo trước khi gọi (mẫu clipEdit của 55_ui_ikfk3.js). */
  function applyToClip(sc, anim, o = {}) {
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip'] };
    const S = st(sc);
    let maxSlideMm = 0, maxPenBeforeMm = 0, maxPenAfterMm = 0, lockedFrames = 0, clampedFrames = 0;
    const missing = [];
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      const pen0 = measurePenetration(sc, p);
      if (pen0.ok) maxPenBeforeMm = Math.max(maxPenBeforeMm, pen0.maxMm);
      const r = applyToPose(p, sc, k, o);
      if (r.lock.applied.some(a => a.status === 'đã khóa')) lockedFrames++;
      if (r.floor.clamped.length) clampedFrames++;
      if (r.lock.missing.length) missing.push(...r.lock.missing);
      maxSlideMm = Math.max(maxSlideMm, r.maxSlideMm);
      maxPenAfterMm = Math.max(maxPenAfterMm, r.maxPenAfterMm);
      if (r.joints.length) POSE.writeFrame(anim, k, p, r.joints);
    }
    return { ok: true, frames: anim.n, lockedFrames, clampedFrames, maxSlideMm,
      maxPenBeforeMm, maxPenAfterMm, floorOn: S.floorOn,
      missing: [...new Set(missing)] };
  }

  /* ---------------- bật/tắt + đọc state ---------------- */
  function setFloorOn(sc, on) { st(sc).floorOn = !!on; return { ok: true, floorOn: !!on }; }
  function setLockEnabled(sc, side, on) {
    if (side !== 'L' && side !== 'R') return { ok: false, missing: ['side phải là L hoặc R'] };
    st(sc).lockOn[side] = !!on;
    return { ok: true, side, lockOn: !!on, hasLock: !!st(sc).locked[side] };
  }
  function setLiftMm(sc, liftMm) {
    const v = M.clamp(+liftMm || 0, 0, 500);
    st(sc).liftMm = v;
    return { ok: true, liftMm: v };
  }
  function setHipCompEnabled(sc, on) { st(sc).hipComp.enabled = !!on; return { ok: true, enabled: !!on }; }
  function getState(sc) {
    const S = st(sc);
    return { floorY: S.floorY, floorYMm: S.floorY == null ? null : mm(S.floorY), floorOn: S.floorOn,
      lockOn: { ...S.lockOn }, locked: { L: S.locked.L ? { ...S.locked.L } : null, R: S.locked.R ? { ...S.locked.R } : null },
      liftMm: S.liftMm, hipCompEnabled: S.hipComp.enabled, lastDropMm: S.hipComp.lastDropMm,
      lastSlideMm: { ...S.lastSlideMm }, lastPenMm: { ...S.lastPenMm } };
  }

  /* ---------------- tự kiểm (đo thật trên rig mẫu) ---------------- */
  function selfCheck(sc, o = {}) {
    const checks = [];
    const row = (name, cond, value, detail = '') => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail });
    const rowInfo = (name, value, detail = '') => checks.push({ name, st: 'INFO', value: String(value), detail });
    if (!sc || !sc.nodes) { row('Có rig để kiểm', false, 'sc null'); return { pass: 0, fail: 1, checks }; }
    const R = SK.roles(sc);
    const mkPose = () => POSE.fromRest(sc);
    try {
      // 0 · đo sàn
      const fh = floorHeight(sc);
      row('0 · Đo chiều cao sàn từ tư thế nghỉ', fh.ok, fh.ok ? 'sàn y = ' + fh.floorYMm.toFixed(1) + ' mm (' + fh.method + ')' : 'thiếu: ' + (fh.missing || []).join('; '));
      if (!fh.ok) { const pass = checks.filter(c => c.st === 'PASS').length; return { pass, fail: checks.filter(c => c.st === 'FAIL').length, checks }; }
      // 1 · FLOOR: hạ hông 80 mm → chân lún, sau FLOOR còn ≤ 1 mm
      if (R.hips != null && R['foot_L'] != null) {
        const p = mkPose();
        const hip0 = M.m4pos(POSE.world(p)[R.hips]);
        POSE.setWorldPos(p, R.hips, [hip0[0], hip0[1] - 0.08, hip0[2]]);
        const pen0 = measurePenetration(sc, p);
        const r = floorClamp(sc, p, {});
        row('1 · FLOOR: hạ hông 80 mm, lún trước ' + pen0.maxMm.toFixed(1) + ' mm → sau FLOOR ≤ 1 mm',
          r.ok && r.maxPenAfterMm <= 1, 'lún trước ' + pen0.maxMm.toFixed(1) + ' mm · sau ' + r.maxPenAfterMm.toFixed(1) + ' mm',
          'đã kẹp ' + r.clamped.length + ' chân · sàn ' + r.floorYMm.toFixed(1) + ' mm');
      } else rowInfo('1 · FLOOR', 'thiếu hông/bàn chân — bỏ qua', '');
      // 2 · foot-lock: khóa chân trái, dịch hông +100 mm X / −30 mm Y → trượt ≤ 2 mm
      if (R.hips != null && R['foot_L'] != null) {
        const lk = lockFoot(sc, 'L', [0, 30], mkPose());
        const p = mkPose();
        const hip0 = M.m4pos(POSE.world(p)[R.hips]);
        POSE.setWorldPos(p, R.hips, [hip0[0] + 0.10, hip0[1] - 0.03, hip0[2]]);
        const before = slideError(sc, p, 'L');
        const r = applyLock(p, sc, 15, {});
        const after = slideError(sc, p, 'L');
        row('2 · Foot-lock: đổi tư thế (hông +100 mm X, −30 mm Y), trượt chân trụ ≤ 2 mm',
          lk.ok && r.ok && after.ok && after.slideMm <= 2,
          'trước khóa ' + (before.ok ? before.slideMm.toFixed(1) : '—') + ' mm → sau ' + (after.ok ? after.slideMm.toFixed(1) : '—') + ' mm',
          'ghim IKFK3: ' + (lk.pinned ? 'có' : 'không (chưa nối hook)') + ' · khoảng frame 0–30');
        const un = unlockFoot(sc, 'L');
        row('2 · Mở khóa chân trái (ghim IKFK3 gỡ theo)', un.ok && !isLocked(sc, 'L'), 'đã gỡ ' + un.removedPins + ' ghim');
      } else rowInfo('2 · Foot-lock', 'thiếu hông/bàn chân — bỏ qua', '');
      // 3 · bù hông: khóa cả 2 chân, hạ 60 mm → đạt ≥ 55 mm, trượt ≤ 2 mm
      if (R.hips != null && R['foot_L'] != null && R['foot_R'] != null) {
        lockFoot(sc, 'L', null, mkPose());
        lockFoot(sc, 'R', null, mkPose());
        const p = mkPose();
        const r = crouchCompensate(p, sc, 60, {});
        row('3 · Bù hông: hạ trọng tâm 60 mm, chân trụ vẫn khóa',
          r.ok && r.dropMm >= 55 && r.slideMm <= 2,
          'hạ được ' + r.dropMm.toFixed(1) + ' / 60 mm · trượt ' + r.slideMm.toFixed(1) + ' mm',
          'tối đa cho phép ' + r.maxDropMm.toFixed(1) + ' mm · hông y = ' + r.hipYMm.toFixed(1) + ' mm');
        unlockFoot(sc, 'L'); unlockFoot(sc, 'R');
      } else rowInfo('3 · Bù hông', 'thiếu hông/2 bàn chân — bỏ qua', '');
      // 4 · chân đá vượt tầm: đích 120% tầm chân → ok:false + needMm đúng
      // Đích đặt từ KHỚP ĐÙI (gốc chuỗi chân — cùng gốc mà kickReachable đo),
      // không phải từ hông trung tâm (lệch khỏi khớp đùi).
      if (R.hips != null && R['foot_L'] != null) {
        const ll = legLen(sc, 'L');
        const p0 = mkPose();
        const root = M.m4pos(POSE.world(p0)[R['upperleg_L']]);
        const F = POSE.frontOf(sc);
        const far = M.add(root, M.scl(F, ll.total * 1.2));
        const rFar = kickReachable(sc, far, 'L', p0);
        const near = M.add(root, M.scl(F, ll.total * 0.8));
        const rNear = kickReachable(sc, near, 'L', p0);
        row('4 · Chân đá vượt tầm (120% tầm): báo đúng giới hạn, không khóa sàn',
          !rFar.ok && rFar.reason === 'vượt tầm chân' && Math.abs(rFar.needMm - mm(ll.total * 0.2)) < 5,
          'hông→đích ' + rFar.distMm.toFixed(1) + ' mm · tầm tối đa ' + rFar.maxReachMm.toFixed(1) + ' mm · thiếu ' + rFar.needMm.toFixed(1) + ' mm');
        row('4 · Chân đá trong tầm (80% tầm): tới được',
          rNear.ok, 'hông→đích ' + rNear.distMm.toFixed(1) + ' mm / tầm ' + rNear.maxReachMm.toFixed(1) + ' mm');
      } else rowInfo('4 · Chân đá', 'thiếu hông/bàn chân — bỏ qua', '');
      // 5 · thiếu xương: rig chỉ có hông → báo missing, không crash
      const fake = { nodes: [{ name: 'Hips', parent: null, children: [], t: [0, 0.95, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }], joints: [0], meshes: [] };
      const lj = legJoints(fake, 'L');
      const fh2 = floorHeight(fake);
      row('5 · Thiếu xương: rig chỉ có hông → báo missing, không crash',
        !lj.ok && (lj.missing || []).length >= 3 && !fh2.ok, 'thiếu: ' + (lj.missing || []).join('; '));
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }

  /* đặc tả tích hợp cho đội tích hợp (đọc, không chạy) */
  const HOOK_SPEC = [
    '1. Nạp file: sửa build.py glob src/[0-8][0-9]_*.js → src/[0-9][0-9]_*.js (giữ ngoại lệ 99_monk_glb.js nạp đầu riêng) rồi chạy python3 build.py để sinh lại bvh.html/index.html; hoặc thêm tay 2 thẻ <script src="src/90_footlock.js"> + <script src="src/91_ui_footlock.js"> sau 85_ui_rigify_learn.js.',
    '2. Hook phát lại: 91_ui_footlock.js ĐÃ có sẵn S.hooks.push (chạy sau hook IKFK3 ở 55_ui_ikfk3.js vì file 91 nạp sau 55): mỗi frame, p = POSE.evalLayer(...) → p = IKFK2.evalLive(...) (nếu có) → FOOTLOCK.applyToPose(p, sc, f) (sửa p tại chỗ) → VIEW.poseW(it, POSE.world(p)). Đội tích hợp kiểm lại thứ tự hook khi gộp và khi sửa glob build.py.',
    '3. Sửa tư thế phải qua A.quickEdit (1 frame) hoặc clipEdit snapshot (cả clip) — FOOTLOCK.applyToClip KHÔNG tự chụp undo.',
    '4. Nhóm test mới (11_tests.js, nhóm gợi ý V9): gọi FOOTLOCK.selfCheck(sc) rồi chuyển từng check thành row() — KHÔNG nới ngưỡng cũ (trượt ≤ 2 mm, lún sau FLOOR ≤ 1 mm).',
    '5. Không dùng localStorage cho state theo rig; state chỉ nằm ở sc.footlock.',
  ];

  return { st, legJoints, legLen, floorHeight, floorY, footState, measurePenetration, floorClamp,
    lockFoot, unlockFoot, isLocked, slideError, applyLock, crouchCompensate, kickReachable,
    applyToPose, applyToClip, setFloorOn, setLockEnabled, setLiftMm, setHipCompEnabled,
    getState, selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.FOOTLOCK = FOOTLOCK;
