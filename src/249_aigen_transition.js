"use strict";
/* ===================================================================================
   249_aigen_transition.js — TRANSITION GENERATOR (§12) — Đội 6
   "Transition Generator" cho vòng CASCADEUR AI ANIMATION GENERATOR.

   PHƯƠNG PHÁP SINH: PROCEDURAL (pose matching + blend/match, KHÔNG model AI).
   Dùng lại phép đo + phép trộn đã có, KHÔNG viết lại:
     - 155_animedit2.js: loopErrorFull (đo khép vòng: worstDeg, hipsMm) — thước
       chuẩn cho "loop error độ" của transition.
     - 103_timeline.js: blendPoses / crossfadeClips / createClip / cloneAnim.
     - 98_cascadeur.js: footMetrics (trượt/chìm chân), solveTwoBoneFixB (IK
       khóa chân), buildClip + MOTION_TYPES (sinh clip phụ block/dodge/...),
       interpolatePoses.
     - 149_autopose.js: transitionPoses (tham chiếu — 249 dùng blendPoses của
       103 để tự chọn easing curve; kết quả tương đương, đo được như nhau).
     - 159_clipset12.js: 12 clip võ hiệp làm nguyên liệu (idle/walk/run/
       sprint/jump_start/jump_loop/jump_land/attack01/02/03/hit/death).
   Clip phụ chưa có trong 12 clip (block/dodge/punch/kick/parry/roll/getup/
   ready/thrust/air_slash) được sinh bằng CASCADEUR.buildClip từ preset/MOTION_TYPES
   của 98 — cũng procedural, ghi rõ trong meta.

   13 CHUYỂN TIẾP BẮT BUỘC (§12): Idle→Walk, Walk→Run, Run→Sprint,
   Run→Jump, Jump→Land, Idle→Attack, Attack→Idle, Attack→Attack,
   Attack→Block, Block→Counter, Dodge→Attack, Hit→Recovery, Fall→GetUp.

   CÁCH ĐO (mỗi transition sinh ra đều đo được — ngưỡng ghi rõ, không nới
   ngưỡng cũ của 155/159):
     - loop error (residualDeg): góc khớp lớn nhất giữa frame cuối của cầu
       nối và frame đầu clip đích (sau khi đã blend + root correction).
       PASS < 2° (ngưỡng loop của 155_animedit2/103_timeline).
     - foot slide (lockedSlideMm): trượt của CHÂN BỊ KHÓA trong cầu nối.
       Chân được khóa = chân tiếp xúc ở cả 2 đầu (đế < 5 mm) VÀ vị trí cổ
       chân XZ lệch ≤ 20 mm giữa 2 tư thế (chân đứng yên thật thì mới khóa;
       chân phải bước sang vị trí mới được tính là "step", báo travel riêng,
       KHÔNG tính là trượt lỗi). PASS ≤ 20 mm (ngưỡng stanceSlide của 159).
       Chìm sàn (maxSinkMm) PASS ≤ 5 mm (ngưỡng 159).
     - root discontinuity (residualRootMm): hông (hips) lệch giữa frame cuối
       cầu nối và frame đầu clip đích (sau root correction + shift clip đích).
       PASS ≤ 10 mm (ngưỡng hipsMm của 155/103).
     - Số đo phụ (chẩn đoán, không tính PASS/FAIL): rawGapDeg/rawGapMm (khoảng
       cách gốc giữa 2 tư thế — cái transition phải "gánh"), maxStepMm/frame
       (bước hông lớn nhất trong cầu nối), popDeg/frame, velDiffMmS (chênh
       vận tốc hông cuối A vs đầu B), matchScore 0–100 (pose matching).
   AUTO DURATION: dur = clamp(6 + round(rawGapDeg/10) + (velDiff>500?2:0),
     6, 24) frame @30fps (0,2–0,8 s). Tư thế càng xa nhau / vận tốc càng
     lệch thì cầu nối càng dài. Người dùng được ghi đè duration.

   MOTION PLAN (241 — Đội 2): module này code theo contract trong brief:
   plan = {id, prompt, source:'procedural', model:null, action, character,
   params:{duration, fps, speed, strength, style, loop, rootMotion, weapon},
   phases[], keyPoses[], joints{}, rootTrajectory, contacts[], timing{},
   transitions[], finalPose, validation{}}. transitions[] mỗi entry
   {from, to, duration, curve, mode, footLock, rootCorrection}. LƯU Ý:
   lúc viết module này file 241_aigen_plan.js CHƯA có trên đĩa (Đội 2 đang
   làm song song) nên mọi hàm plan đều guard (thiếu plan thì dùng bảng
   TRANSITIONS mặc định, vẫn chạy độc lập); khi 241 xong chỉ cần truyền
   plan vào buildFromPlan() — không sửa lại 249.

   Không chạm DOM trong phần logic. UI panel ở cuối file (guard khi không
   có document). Gắn window.BVHAPP.AIGENTRANSITION khi có.
   =================================================================================== */
const AIGENTRANSITION = (() => {
  const hasCZ = () => typeof CASCADEUR !== 'undefined';
  const hasTL = () => typeof TIMELINE !== 'undefined';
  const hasAE2 = () => typeof ANIMEDIT2 !== 'undefined';
  const hasCS12 = () => typeof CLIPSET12 !== 'undefined';
  const hasFL = () => typeof FOOTLOCK !== 'undefined';
  const MM = 1000, mm = v => +(v * MM).toFixed(1), D2R = M.D2R, R2D = M.R2D;
  const clamp = M.clamp;

  const VERSION = '1.0-aigen-transition';
  const FPS = 30;
  const PROCEDURAL_NOTE = 'Transition Generator §12 — PROCEDURAL (pose matching + blend/match + IK Fix B, dùng lại phép đo 155/103/98). KHÔNG phải mocap, KHÔNG phải AI model thật, KHÔNG gọi API nào.';

  /* ---------------- ngưỡng (không nới ngưỡng cũ) ---------------- */
  const THRESH = {
    loopErrorDeg: 2,      // 155 loopErrorFull / 103 loopError: worstDeg < 2°
    rootMm: 10,           // 155/103: hipsMm < 10 mm
    stanceSlideMm: 20,    // 159: stanceSlideMm ≤ 20 mm
    maxSinkMm: 5,         // 159: chìm sàn ≤ 5 mm
    popFailDeg: 60,       // 159: pop > 60°/frame FAIL
    popWarnDeg: 25,       // 159: pop > 25°/frame WARN
    footLockEpsMm: 20,    // cổ chân XZ lệch ≤ 20 mm giữa 2 tư thế => chân "đứng yên", được khóa.
      // Bằng đúng ngưỡng slide: chân phải dời hơn 20 mm về tư thế đích thì
      // KHÔNG khóa được (khóa xong nó vẫn phải dời > 20 mm — đó là step,
      // không phải trượt lỗi). Đo thật: slash_v→spin lệch 21,4 mm, khóa nó
      // gây residual 1,73° (trước) / slide 21,4 mm (sau khi bỏ khóa frame cuối).
    contactEpsMm: 5,      // đế < 5 mm (0,005×H với H≈1,8 m ≈ 9 mm — lấy 5 mm chặt hơn, như 98)
  };

  /* ---------------- easing curves ---------------- */
  function applyCurve(u, curve) {
    u = clamp(u, 0, 1);
    if (curve === 'linear') return u;
    if (curve === 'easeIn') return u * u;
    if (curve === 'easeOut') return 1 - (1 - u) * (1 - u);
    if (curve === 'easeInOut') return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    return M.smooth01(u); // 'smoothstep' (mặc định — như 103 makeLoop / 149 transitionPoses)
  }
  const CURVES = ['smoothstep', 'linear', 'easeIn', 'easeOut', 'easeInOut'];

  /* ---------------- bảng 13 chuyển tiếp bắt buộc (§12) ---------------- */
  const TRANSITIONS = [
    { id: 'idle_walk',     from: 'idle',      to: 'walk',       label: 'Idle → Walk',       vi: 'Đứng thở → đi bộ',            defDur: 10, note: 'Chân bước ra khỏi thế đứng: chân phải step, chân trái khóa ngắn.' },
    { id: 'walk_run',      from: 'walk',      to: 'run',        label: 'Walk → Run',        vi: 'Đi → chạy',                   defDur: 8,  note: 'Tăng nhịp: thân nghiêng thêm, tay nắm lại.' },
    { id: 'run_sprint',    from: 'run',       to: 'sprint',     label: 'Run → Sprint',      vi: 'Chạy → chạy nhanh',           defDur: 8,  note: 'Thân nghiêng 18°, sải dài thêm.' },
    { id: 'run_jump',      from: 'run',       to: 'jump_start', label: 'Run → Jump',        vi: 'Chạy → bật nhảy',            defDur: 10, note: 'Chân trụ chùng gối rồi bật: chân khóa tới lúc rời đất.' },
    { id: 'jump_land',     from: 'jump_loop', to: 'jump_land',  label: 'Jump → Land',       vi: 'Trên không → tiếp đất',      defDur: 6,  note: 'Cả 2 đầu đều trên không (airborne): không khóa chân, chỉ khớp tư thế.' },
    { id: 'idle_attack',   from: 'idle',      to: 'attack01',   label: 'Idle → Attack',     vi: 'Đứng thở → chém ngang',      defDur: 10, note: 'Vào thế thủ rồi vung: chân khóa (đứng tại chỗ chém).' },
    { id: 'attack_idle',   from: 'attack01',  to: 'idle',       label: 'Attack → Idle',     vi: 'Chém ngang → đứng thở',      defDur: 12, note: 'Thu kiếm về, thả lỏng về đứng thở.' },
    { id: 'attack_attack', from: 'attack01',  to: 'attack02',   label: 'Attack → Attack',   vi: 'Chém ngang → chém dọc',      defDur: 8,  note: 'Nối đòn: cầu nối ngắn, tay kiếm không hạ hẳn.' },
    { id: 'attack_block',  from: 'attack01',  to: 'block',      label: 'Attack → Block',    vi: 'Chém ngang → đỡ',            defDur: 8,  note: 'Thu tay kiếm về thế đỡ 2 tay.' },
    { id: 'block_counter', from: 'block',     to: 'attack01',   label: 'Block → Counter',   vi: 'Đỡ → phản đòn chém ngang',  defDur: 8,  note: 'Từ thế đỡ bật ra đòn phản công.' },
    { id: 'dodge_attack',  from: 'dodge',     to: 'attack01',   label: 'Dodge → Attack',    vi: 'Né trái → chém ngang',       defDur: 8,  note: 'Né xong lách người ra đòn.' },
    { id: 'hit_recovery',  from: 'hit',       to: 'idle',       label: 'Hit → Recovery',    vi: 'Trúng đòn → hồi phục',       defDur: 12, note: 'Giật lùi xong lấy lại thăng bằng về đứng thở.' },
    { id: 'fall_getup',    from: 'death',     to: 'getup',      label: 'Fall → GetUp',      vi: 'Ngã nằm → đứng dậy',         defDur: 16, note: 'Khoảng cách tư thế lớn nhất bảng (nằm → đứng): cầu nối dài nhất.' },
  ];
  const TRANSITION_IDS = TRANSITIONS.map(t => t.id);
  const transitionDef = id => TRANSITIONS.find(t => t.id === id) || null;

  /* ---------------- clip phụ chưa có trong 12 clip 159 ----------------
     Sinh bằng CASCADEUR.buildClip (98) từ preset / MOTION_TYPES có sẵn.
     getup/thrust/ready là keys tự viết từ preset 98 (ghi rõ synth). */
  const EXTRA_CLIP_DEFS = [
    { id: 'block', label: 'Block', vi: 'Đỡ', kind: 'oneshot', durationS: 1.0, motionType: 'block', weapon: 'none',
      keys: [{ preset: 'guard', at: 0 }, { preset: 'block', at: 0.35 }, { preset: 'block', at: 0.65 }, { preset: 'guard', at: 1 }],
      note: 'MOTION_TYPES.block của 98 (guard → block → guard).' },
    { id: 'dodge', label: 'Dodge', vi: 'Né trái', kind: 'oneshot', durationS: 0.8, motionType: 'dodge', weapon: 'none',
      keys: [{ preset: 'guard', at: 0 }, { preset: 'dodge_L', at: 0.4 }, { preset: 'guard', at: 1 }],
      note: 'MOTION_TYPES.dodge của 98 (guard → dodge_L → guard).' },
    { id: 'punch', label: 'Punch', vi: 'Đấm thẳng phải', kind: 'oneshot', durationS: 1.0, motionType: 'punch', weapon: 'fist',
      keys: [{ preset: 'guard', at: 0 }, { preset: 'guard', at: 0.2 }, { preset: 'punch_R', at: 0.45 }, { preset: 'guard', at: 1 }],
      note: 'MOTION_TYPES.punch của 98.' },
    { id: 'kick', label: 'Kick', vi: 'Đá phải', kind: 'oneshot', durationS: 1.2, motionType: 'kick', weapon: 'foot',
      keys: [{ preset: 'guard', at: 0 }, { preset: 'guard', at: 0.2 }, { preset: 'kick_R', at: 0.5 }, { preset: 'guard', at: 1 }],
      note: 'MOTION_TYPES.kick của 98. Chân đá không khóa sàn (chỉ chân trụ khóa).' },
    { id: 'parry', label: 'Parry', vi: 'Gạt đỡ phải', kind: 'oneshot', durationS: 1.0, motionType: 'parry', weapon: 'none',
      keys: [{ preset: 'guard', at: 0 }, { preset: 'parry_R', at: 0.4 }, { preset: 'guard', at: 1 }],
      note: 'MOTION_TYPES.parry của 98.' },
    { id: 'roll', label: 'Roll', vi: 'Lộn người', kind: 'oneshot', durationS: 1.2, motionType: 'roll', weapon: 'none',
      keys: [{ preset: 'guard', at: 0 }, { preset: 'roll_ball', at: 0.35 }, { preset: 'jump_crouch', at: 0.7 }, { preset: 'guard', at: 1 }],
      note: 'MOTION_TYPES.roll của 98.' },
    { id: 'getup', label: 'Get Up', vi: 'Đứng dậy sau khi ngã', kind: 'oneshot', durationS: 1.5, weapon: 'none',
      keys: [{ preset: 'death_lie', at: 0 }, { preset: 'fall_pose', at: 0.35 }, { preset: 'jump_crouch', at: 0.7 }, { preset: 'guard', at: 1 }],
      note: 'SYNTH — keys tự viết từ preset 98 (nằm → ngồi dậy → chùng gối → thủ). Không có sẵn trong 98/159.' },
    { id: 'ready', label: 'Ready', vi: 'Thủ thế chờ (combat idle)', kind: 'loop', durationS: 1.0, weapon: 'none',
      keys: [{ preset: 'guard', at: 0 }, { preset: 'guard', at: 1 }],
      note: 'SYNTH — giữ thế thủ guard 1 s (loop). Dùng làm "Idle/Ready" combat trong combo.' },
    { id: 'thrust', label: 'Thrust', vi: 'Đâm kiếm — synth từ punch_R', kind: 'oneshot', durationS: 1.0, weapon: 'sword',
      keys: [{ preset: 'guard', at: 0 }, { preset: 'punch_R', at: 0.5 }, { preset: 'guard', at: 1 }],
      note: 'SYNTH — đâm kiếm dùng tư thế punch_R (tay duỗi thẳng) + kiếm tay phải. Không có preset đâm riêng trong 98.' },
    { id: 'air_slash', label: 'Air Slash', vi: 'Chém dọc trên không', kind: 'oneshot', durationS: 1.0, weapon: 'sword',
      keys: [{ preset: 'jump_air', at: 0 }, { preset: 'sword_vert_wind', at: 0.3 }, { preset: 'sword_vert_hit', at: 0.55 }, { preset: 'jump_air', at: 1 }],
      note: 'SYNTH — chém dọc trên không (jump_air → giơ kiếm → bổ xuống → jump_air). Dùng cho Jump/Air Attack trong combo 250.' },
  ];
  const extraDef = id => EXTRA_CLIP_DEFS.find(d => d.id === id) || null;

  /* ---------------- giải clip theo id (cache chung) ---------------- */
  function newCache() { return new Map(); }
  function resolveClip(sc, clipId, cache) {
    cache = cache || newCache();
    if (cache.has(clipId)) return { ok: true, anim: cache.get(clipId), from: 'cache', clipId };
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'], clipId };
    if (!hasCZ()) return { ok: false, missing: ['thiếu CASCADEUR (98) — chưa sinh được clip'], clipId };
    // 1) clip trong bộ 12 của 159
    if (hasCS12()) {
      const def = CLIPSET12.clipDef(clipId);
      if (def) {
        const r = CLIPSET12.buildClipDef(sc, def, {});
        if (!r.ok) return { ok: false, missing: (r.missing || []).map(m => clipId + ': ' + m), clipId };
        cache.set(clipId, r.anim);
        return { ok: true, anim: r.anim, from: 'clipset12', clipId, def };
      }
    }
    // 2) clip phụ (EXTRA_CLIP_DEFS) — buildClip 98 từ MOTION_TYPES hoặc keys
    const def = extraDef(clipId);
    if (!def) return { ok: false, missing: ['không có clip id "' + clipId + '" (không thuộc 12 clip 159, không thuộc EXTRA_CLIP_DEFS)'], clipId };
    let keys = def.keys, durationS = def.durationS;
    if (def.motionType) {
      const mt = CASCADEUR.MOTION_TYPES.find(m => m.id === def.motionType);
      if (!mt) return { ok: false, missing: ['không có motion type 98: ' + def.motionType], clipId };
      keys = mt.keys; durationS = mt.durationS;
    }
    const bc = CASCADEUR.buildClip(sc, keys, { fps: FPS, durationS, name: 'TR_' + clipId, motionType: 'aigen_' + clipId, loop: false });
    if (!bc.ok) return { ok: false, missing: (bc.missing || []).map(m => clipId + ': ' + m), clipId };
    bc.anim.meta = Object.assign({}, bc.anim.meta, { aigenExtra: clipId, kind: def.kind, procedural: true,
      source: 'procedural — CASCADEUR.buildClip 98 từ preset/MOTION_TYPES, không phải mocap' });
    cache.set(clipId, bc.anim);
    return { ok: true, anim: bc.anim, from: 'extra', clipId, def };
  }

  /* ---------------- pose matching ---------------- */
  function hipsWorldPos(sc, p) {
    const R = SK.roles(sc);
    if (R.hips == null) return null;
    const W = POSE.world(p);
    return M.m4pos(W[R.hips]);
  }
  function hipsYawDeg(sc, p) {
    const R = SK.roles(sc);
    if (R.hips == null) return null;
    const W = POSE.world(p);
    const f = M.m4dir(W[R.hips], [0, 0, 1]);
    return Math.atan2(f[0], f[2]) * R2D;
  }
  /* khoảng cách 2 tư thế: góc khớp lớn nhất/trung bình + hông + yaw hông */
  function poseDistance(sc, pA, pB) {
    pA.sc = sc; pB.sc = sc;
    let maxDeg = 0, worstJoint = null, sum = 0, n = 0;
    const perJoint = [];
    for (const j of sc.joints) {
      const d = M.qangle(pA.r[j], pB.r[j]) * R2D;
      perJoint.push({ j, name: sc.nodes[j].name, deg: d });
      sum += d; n++;
      if (d > maxDeg) { maxDeg = d; worstJoint = sc.nodes[j].name; }
    }
    perJoint.sort((a, b) => b.deg - a.deg);
    const ha = hipsWorldPos(sc, pA), hb = hipsWorldPos(sc, pB);
    const hipsMm = (ha && hb) ? M.dist(ha, hb) * MM : null;
    const hipsXzMm = (ha && hb) ? Math.hypot(ha[0] - hb[0], ha[2] - hb[2]) * MM : null;
    const ya = hipsYawDeg(sc, pA), yb = hipsYawDeg(sc, pB);
    let yawDeg = null;
    if (ya != null && yb != null) { yawDeg = Math.abs(((yb - ya + 540) % 360) - 180); }
    return { maxDeg: +maxDeg.toFixed(2), meanDeg: +(sum / Math.max(1, n)).toFixed(2),
      worstJoint, topJoints: perJoint.slice(0, 5).map(x => ({ name: x.name, deg: +x.deg.toFixed(2) })),
      hipsMm: hipsMm == null ? null : +hipsMm.toFixed(1),
      hipsXzMm: hipsXzMm == null ? null : +hipsXzMm.toFixed(1), yawDeg: yawDeg == null ? null : +yawDeg.toFixed(1) };
  }
  /* điểm pose matching 0–100 (heuristic có ghi rõ công thức — càng cao càng dễ nối) */
  function matchScore(d) {
    const s = 100 - (d.maxDeg * 0.8 + (d.hipsMm || 0) * 0.15 + (d.yawDeg || 0) * 0.3);
    return Math.max(0, Math.min(100, Math.round(s)));
  }
  /* vận tốc hông (mm/s): cuối clip A (3 frame cuối) / đầu clip B (3 frame đầu) */
  function rootVelocity(sc, anim, atEnd) {
    const R = SK.roles(sc);
    if (R.hips == null || anim.n < 4) return null;
    const fps = anim.fps || FPS;
    const k0 = atEnd ? anim.n - 4 : 0, k1 = atEnd ? anim.n - 1 : 3;
    const a = M.m4pos(SK.worldAt(sc, anim, k0)[R.hips]), b = M.m4pos(SK.worldAt(sc, anim, k1)[R.hips]);
    const dt = (k1 - k0) / fps;
    return { xzMmS: +(Math.hypot(b[0] - a[0], b[2] - a[2]) / dt * MM).toFixed(0),
      yMmS: +((b[1] - a[1]) / dt * MM).toFixed(0) };
  }
  /* auto duration theo khoảng cách tư thế + chênh vận tốc */
  function autoDuration(rawGap, velDiffMmS) {
    const d = 6 + Math.round(rawGap.maxDeg / 10) + (velDiffMmS > 500 ? 2 : 0);
    return clamp(d, 6, 24);
  }

  /* ---------------- trộn 2 pose (dùng lại 103 blendPoses) ---------------- */
  function blendPoseLocal(pa, pb, t, sc) {
    if (hasTL() && TIMELINE.blendPoses) return TIMELINE.blendPoses(pa, pb, t, sc.joints);
    const p = POSE.clone(pa);
    for (const j of sc.joints) { p.r[j] = M.qslerp(pa.r[j], pb.r[j], t); p.t[j] = M.lerp3(pa.t[j], pb.t[j], t); }
    return p;
  }
  function makeClip(sc, name, n, fps) {
    const anim = hasTL() ? TIMELINE.createClip(sc, name, n, fps) : POSE.restAnim(sc, n, fps, name);
    anim.meta = { procedural: true, generator: 'aigen-transition-249', source: PROCEDURAL_NOTE };
    return anim;
  }

  /* ---------------- chân: tiếp xúc / khóa / đo trượt ---------------- */
  function floorYOf(sc) {
    let fy = 0;
    try { if (hasFL()) { const f = FOOTLOCK.floorHeight(sc); if (f.ok) fy = f.floorY; } } catch (e) {}
    return fy;
  }
  function ankleHeight(sc) {
    const R = SK.roles(sc), fy = floorYOf(sc), W0 = SK.worldRest(sc), out = {};
    for (const s of ['L', 'R']) { const f = R['foot_' + s]; out[s] = (f != null) ? Math.max(0, M.m4pos(W0[f])[1] - fy) : 0; }
    return { ankleH: out, floorY: fy, heightM: (SK.height(sc).h || 1.7) };
  }
  function ankleXZ(sc, p, side) {
    const R = SK.roles(sc), f = R['foot_' + side];
    if (f == null) return null;
    const W = POSE.world(p);
    const a = M.m4pos(W[f]);
    return [a[0], a[2], a[1]];
  }
  function soleMm(sc, p, side, ah) {
    const a = ankleXZ(sc, p, side);
    if (!a) return null;
    return (a[2] - (ah.ankleH[side] || 0) - ah.floorY) * MM;
  }
  /* chân nào được khóa: tiếp xúc ở cả 2 đầu VÀ cổ chân XZ lệch ≤ 20 mm
     (= ngưỡng slide — xem THRESH.footLockEpsMm) */
  function lockedFeetOf(sc, pA, pB, ah) {
    const out = [];
    for (const s of ['L', 'R']) {
      const a = ankleXZ(sc, pA, s), b = ankleXZ(sc, pB, s);
      if (!a || !b) continue;
      const soleA = soleMm(sc, pA, s, ah), soleB = soleMm(sc, pB, s, ah);
      const dxz = Math.hypot(a[0] - b[0], a[1] - b[1]) * MM;
      const inContact = soleA != null && soleB != null && soleA < THRESH.contactEpsMm && soleB < THRESH.contactEpsMm;
      out.push({ side: s, anchor: [a[0], a[1]], dxzMm: +dxz.toFixed(1),
        soleAMm: +soleA.toFixed(1), soleBMm: +soleB.toFixed(1),
        locked: inContact && dxz <= THRESH.footLockEpsMm,
        reason: !inContact ? 'không tiếp xúc cả 2 đầu (step/airborne)' : (dxz > THRESH.footLockEpsMm ? 'bước sang vị trí mới ' + dxz.toFixed(0) + ' mm (step)' : 'đứng yên — khóa') });
    }
    return out;
  }
  /* trượt của chân bị khóa trong 1 clip cầu nối: lệch XZ lớn nhất khỏi neo */
  function lockedFootSlideMm(sc, anim, locked) {
    const res = {};
    for (const lf of locked) {
      if (!lf.locked) { res[lf.side] = null; continue; }
      let mx = 0;
      for (let k = 0; k < anim.n; k++) {
        const p = POSE.sample(sc, anim, k); p.sc = sc;
        const a = ankleXZ(sc, p, lf.side);
        if (!a) continue;
        mx = Math.max(mx, Math.hypot(a[0] - lf.anchor[0], a[1] - lf.anchor[1]) * MM);
      }
      res[lf.side] = +mx.toFixed(1);
    }
    const vals = Object.values(res).filter(v => v != null);
    return { perFoot: res, maxMm: vals.length ? +Math.max.apply(null, vals).toFixed(1) : null,
      lockedCount: locked.filter(l => l.locked).length };
  }
  /* khóa chân trong cầu nối bằng IK Fix B (98) — neo cổ chân XZ tại anchor.
     CHỈ sửa frame giữa (k=1..n-2): frame đầu/cuối giữ nguyên tuyệt đối bằng
     tư thế nguồn/đích để residual = 0 (đo thật: khóa cả frame cuối làm xoay
     LeftLeg 7,23° ở Fall→GetUp vì neo lệch 4,6 mm). */
  function lockBridgeFeet(sc, bridge, locked, ah) {
    if (!hasCZ() || !CASCADEUR.solveTwoBoneFixB) return { ok: false, applied: false, missing: ['thiếu CASCADEUR.solveTwoBoneFixB (98) — không khóa được chân'] };
    const R = SK.roles(sc);
    const pole = (typeof POSE.frontOf === 'function') ? POSE.frontOf(sc) : [0, 0, 1];
    let framesLocked = 0, applied = 0;
    for (let k = 1; k < bridge.n - 1; k++) {
      const p = POSE.sample(sc, bridge, k); p.sc = sc;
      let touched = false;
      for (const lf of locked) {
        if (!lf.locked) continue;
        const s = lf.side;
        const curA = ankleXZ(sc, p, s);
        if (!curA) continue;
        const T = [lf.anchor[0], Math.max(curA[2], ah.floorY + (ah.ankleH[s] || 0)), lf.anchor[1]];
        const r = CASCADEUR.solveTwoBoneFixB(p, R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s], T, pole, { keepEnd: true });
        if (r.ok) { touched = true; applied++; }
        framesLocked++;
      }
      if (touched) POSE.writeFrame(bridge, k, p, sc.joints);
    }
    return { ok: true, applied: true, framesLocked, appliedFrames: applied };
  }
  /* kẹp sàn cầu nối: đế/mũi không chìm dưới sàn (như 159 floorClampClip —
     chỉ nâng hông Y đúng phần chìm, không sửa góc khớp). Chạy sau foot lock.
     CHỈ sửa frame giữa: frame đầu/cuối giữ nguyên tuyệt đối bằng tư thế
     nguồn/đích (chìm ở frame biên — nếu có — là tính chất của tư thế đích,
     vẫn đo và báo trong sinkMm chứ không sửa lén). */
  function floorClampBridge(sc, bridge) {
    const R = SK.roles(sc);
    if (R.hips == null || R.foot_L == null) return { ok: false, applied: false, missing: ['thiếu hông/chân'] };
    const ah = ankleHeight(sc);
    const soleMinOf = p => {
      const W = POSE.world(p);
      let m = Infinity;
      for (const s of ['L', 'R']) {
        const f = R['foot_' + s]; if (f == null) continue;
        const a = M.m4pos(W[f]);
        const sole = a[1] - (ah.ankleH[s] || 0) - ah.floorY;
        const tj = R['toe_' + s];
        const toe = tj != null ? M.m4pos(W[tj])[1] - ah.floorY : Infinity;
        m = Math.min(m, sole, toe);
      }
      return m;
    };
    let maxShift = 0, touched = 0;
    for (let k = 1; k < bridge.n - 1; k++) {
      const p = POSE.sample(sc, bridge, k); p.sc = sc;
      const mn = soleMinOf(p);
      if (mn < -0.0005) { const sh = -mn; p.t[R.hips][1] += sh; maxShift = Math.max(maxShift, sh * MM); touched++; POSE.writeFrame(bridge, k, p, sc.joints); }
    }
    return { ok: true, applied: touched > 0, framesTouched: touched, maxShiftMm: +maxShift.toFixed(1) };
  }
  /* bước hông lớn nhất / frame + pop trong cầu nối */
  function bridgeKinematics(sc, bridge) {
    const R = SK.roles(sc);
    let maxStepMm = 0, maxPopDeg = 0, popFrame = -1, popJoint = null;
    let prev = POSE.sample(sc, bridge, 0); prev.sc = sc;
    let prevHips = hipsWorldPos(sc, prev);
    for (let k = 1; k < bridge.n; k++) {
      const p = POSE.sample(sc, bridge, k); p.sc = sc;
      const hp = hipsWorldPos(sc, p);
      if (hp && prevHips) maxStepMm = Math.max(maxStepMm, Math.hypot(hp[0] - prevHips[0], hp[1] - prevHips[1], hp[2] - prevHips[2]) * MM);
      for (const j of sc.joints) { const d = M.qangle(prev.r[j], p.r[j]) * R2D; if (d > maxPopDeg) { maxPopDeg = d; popFrame = k; popJoint = sc.nodes[j].name; } }
      prev = p; prevHips = hp;
    }
    return { maxStepMm: +maxStepMm.toFixed(1), maxPopDeg: +maxPopDeg.toFixed(2), popFrame, popJoint };
  }
  /* dịch toàn bộ clip đích theo XZ hông (root correction khi ráp) */
  function shiftClipRootXZ(sc, anim, dx, dz) {
    const R = SK.roles(sc);
    if (R.hips == null || (dx === 0 && dz === 0)) return { anim, shifted: false, dxMm: 0, dzMm: 0 };
    const out = hasTL() ? TIMELINE.cloneAnim(anim, anim.name + ' [shift]') : null;
    if (!out) return { anim, shifted: false, dxMm: 0, dzMm: 0, missing: ['thiếu TIMELINE.cloneAnim'] };
    const tr = out.tracks.get(R.hips);
    if (tr && tr.t) for (let k = 0; k < out.n; k++) { tr.t[k * 3] += dx; tr.t[k * 3 + 2] += dz; }
    return { anim: out, shifted: true, dxMm: +mm(dx).toFixed(1), dzMm: +mm(dz).toFixed(1) };
  }

  /* ---------------- sinh 1 transition ----------------
     mode 'bridge' (mặc định): đoạn cầu nối D frame nội suy tư thế cuối A →
     tư thế đầu B (easing curve), rồi ráp A + bridge + B. Frame đầu/cuối
     cầu nối giữ nguyên tuyệt đối bằng tư thế nguồn/đích; foot lock + kẹp
     sàn chỉ sửa frame giữa.
     mode 'crossfade': chồng overlap frame cuối A với đầu B bằng
     TIMELINE.crossfadeClips (103) — không có đoạn bridge riêng; overlap
     tự động bằng cách quét ứng cử viên 6..30f, chọn ov nhỏ nhất mà phần
     dư dự đoán (1-t)×gap(A-end, B[ov-1]) < 1,5° (frame cuối overlap chỉ
     đạt t=smooth01((ov-1)/ov) < 1). */
  function buildTransition(sc, animA, animB, opts = {}) {
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    if (!animA || !animB) return { ok: false, missing: ['thiếu clip A hoặc B'] };
    if (!hasCZ()) return { ok: false, missing: ['thiếu CASCADEUR (98)'] };
    const curve = CURVES.indexOf(opts.curve) >= 0 ? opts.curve : 'smoothstep';
    const mode = opts.mode === 'crossfade' ? 'crossfade' : 'bridge';
    const footLock = opts.footLock !== false;
    const rootCorrection = opts.rootCorrection !== false;
    const fps = animA.fps || FPS;

    const pA = POSE.sample(sc, animA, animA.n - 1); pA.sc = sc;
    const pB = POSE.sample(sc, animB, 0); pB.sc = sc;
    const rawGap = poseDistance(sc, pA, pB);
    const score = matchScore(rawGap);
    const vA = rootVelocity(sc, animA, true), vB = rootVelocity(sc, animB, false);
    const velDiffMmS = (vA && vB) ? Math.round(Math.hypot(vA.xzMmS - vB.xzMmS, vA.yMmS - vB.yMmS)) : null;
    const durF = opts.duration === 'auto' || opts.duration == null ? autoDuration(rawGap, velDiffMmS || 0)
      : clamp(Math.round(opts.duration), 2, 60);
    const ah = ankleHeight(sc);
    const locked = lockedFeetOf(sc, pA, pB, ah);

    // root correction: đích của cầu nối = tư thế đầu B nhưng hông XZ dời về
    // đúng hông cuối A (chỉ XZ; Y giữ theo B để không phá tiếp xúc sàn).
    // Khi ráp, clip B được shift cùng delta để đầu B khớp cuối cầu nối.
    let rootShift = { dx: 0, dz: 0, dxMm: 0, dzMm: 0, applied: false };
    const pBtarget = POSE.clone(pB); pBtarget.sc = sc;
    if (rootCorrection) {
      const ha = hipsWorldPos(sc, pA), hb = hipsWorldPos(sc, pB);
      if (ha && hb) {
        const dx = ha[0] - hb[0], dz = ha[2] - hb[2];
        const R = SK.roles(sc);
        if (R.hips != null && pBtarget.t[R.hips]) { pBtarget.t[R.hips][0] += dx; pBtarget.t[R.hips][2] += dz; }
        rootShift = { dx, dz, dxMm: +mm(dx).toFixed(1), dzMm: +mm(dz).toFixed(1), applied: true };
      }
    }

    let bridge = null, cross = null, lockRes = null, clampRes = null, slideBefore = null, slideAfter = null;
    let sinkBeforeMm = null, crossOv = 0;
    if (mode === 'bridge') {
      bridge = makeClip(sc, (animA.name || 'A') + ' → ' + (animB.name || 'B') + ' [bridge ' + durF + 'f]', durF, fps);
      for (let k = 0; k < durF; k++) {
        const u = durF === 1 ? 1 : k / (durF - 1);
        const p = blendPoseLocal(pA, pBtarget, applyCurve(u, curve), sc);
        p.sc = sc;
        POSE.writeFrame(bridge, k, p, sc.joints);
      }
      slideBefore = lockedFootSlideMm(sc, bridge, locked);
      if (footLock && locked.some(l => l.locked)) lockRes = lockBridgeFeet(sc, bridge, locked, ah);
      if (CASCADEUR.footMetrics) { try { const fb = CASCADEUR.footMetrics(sc, bridge); sinkBeforeMm = fb ? fb.maxSinkMm : null; } catch (e) {} }
      clampRes = floorClampBridge(sc, bridge);
      slideAfter = lockedFootSlideMm(sc, bridge, locked);
    } else {
      // Overlap tự động theo khoảng cách tư thế THẬT ở cuối overlap:
      // crossfadeClips (103) dùng smoothstep nên frame cuối overlap chỉ đạt
      // t=smooth01((ov-1)/ov) < 1 — phần dư (1-t)×gap(A-end, B[ov-1]).
      // Đo thật: overlap 10f trên gap 106° còn dư 2,98° (> 2°). Quét ứng cử
      // viên ov=6..30, chọn ov nhỏ nhất mà phần dư dự đoán < 1,5° (biên an
      // toàn dưới ngưỡng 2°); không có ov nào đạt thì lấy ov lớn nhất cho
      // phép và báo FAIL thật. Người dùng ghi đè duration thì giữ đúng số
      // đó và đo thật kết quả (overlap ngắn trên gap lớn sẽ FAIL đúng).
      const maxOv = Math.min(animA.n - 1, animB.n - 1, 30);
      let ov = 6;
      if (opts.duration === 'auto' || opts.duration == null) {
        const cands = [6, 8, 10, 12, 15, 18, 22, 26, 30];
        for (const c of cands) {
          if (c > maxOv) break;
          ov = c;
          const pBk = POSE.sample(sc, animB, c - 1); pBk.sc = sc;
          const gk = poseDistance(sc, pA, pBk);
          const pred = (1 - M.smooth01((c - 1) / c)) * gk.maxDeg;
          if (pred < 1.5) break;
        }
        ov = Math.min(ov, maxOv);
      } else ov = clamp(durF, 2, maxOv);
      crossOv = ov;
      cross = hasTL() ? TIMELINE.crossfadeClips(sc, animA, animB, crossOv, (animA.name || 'A') + ' + ' + (animB.name || 'B') + ' [xfade ' + crossOv + 'f]') : null;
      if (!cross) return { ok: false, missing: ['thiếu TIMELINE.crossfadeClips (103) — không làm được mode crossfade'] };
      cross.meta = Object.assign({}, cross.meta, { procedural: true, generator: 'aigen-transition-249', source: PROCEDURAL_NOTE });
    }

    // ---- đo ----
    const m = {};
    // loop error: 155 loopErrorFull trên cầu nối (khép vòng = cuối bridge vs đầu B sau shift)
    const pBend = mode === 'bridge' ? POSE.sample(sc, bridge, bridge.n - 1) : null;
    if (pBend) { pBend.sc = sc; }
    const pBfinal = POSE.clone(pBtarget); pBfinal.sc = sc;
    const residual = mode === 'bridge' ? poseDistance(sc, pBend, pBfinal) : null;
    let loopErr = null;
    if (mode === 'bridge') {
      if (hasAE2()) { const le = ANIMEDIT2.loopErrorFull(sc, bridge); loopErr = le ? { worstDeg: +le.worstDeg.toFixed(2), hipsMm: le.hipsMm, worstJoint: le.worstJoint, ok: !!le.ok } : null; }
      if (!loopErr) { const le = hasTL() ? TIMELINE.loopError(sc, bridge) : null; loopErr = le ? { worstDeg: +le.worstDeg.toFixed(2), hipsMm: le.hipsMm, worstJoint: le.worstJoint, ok: !!le.ok } : null; }
    }
    // chân: footMetrics 98 trên cầu nối (chìm + trượt tổng) + trượt chân khóa
    let foot = null;
    if (mode === 'bridge' && CASCADEUR.footMetrics) { try { foot = CASCADEUR.footMetrics(sc, bridge); } catch (e) { foot = null; } }
    const kin = mode === 'bridge' ? bridgeKinematics(sc, bridge) : null;
    // crossfade: đo vùng nối (overlap) — pop lớn nhất + residual tại mối nối.
    // Residual ĐÚNG cho crossfade = khoảng cách giữa frame cuối overlap
    // (blend t→1) và frame B[ov-1] mà nó xấp xỉ (phần dư (1-t)×gap). KHÔNG
    // đo bước cross[jn]→cross[jn+1]: bước đó gồm cả chuyển động tự nhiên của
    // clip B (đo thật: B[9]→B[10] tự nó đã 4,04° ở attack02) — đo như vậy
    // là đổ lỗi chuyển động của B cho mối nối.
    let xfadeMeasure = null;
    if (mode === 'crossfade') {
      const ov = crossOv;
      const jn = animA.n - 1; // frame cuối A trong clip đã nối ≈ cuối vùng blend
      let maxPop = 0, popF = -1, popJ = null;
      let prev = POSE.sample(sc, cross, Math.max(0, jn - ov)); prev.sc = sc;
      for (let k = Math.max(1, jn - ov + 1); k <= Math.min(cross.n - 1, jn + ov); k++) {
        const p = POSE.sample(sc, cross, k); p.sc = sc;
        for (const j of sc.joints) { const d = M.qangle(prev.r[j], p.r[j]) * R2D; if (d > maxPop) { maxPop = d; popF = k; popJ = sc.nodes[j].name; } }
        prev = p;
      }
      const pBlendEnd = POSE.sample(sc, cross, jn); pBlendEnd.sc = sc;
      const pBov = POSE.sample(sc, animB, ov - 1); pBov.sc = sc;
      const blendEndGap = poseDistance(sc, pBlendEnd, pBov);
      xfadeMeasure = { overlap: ov, junctionFrame: jn, maxPopDeg: +maxPop.toFixed(2), popFrame: popF, popJoint: popJ,
        residualDeg: blendEndGap.maxDeg, residualRootMm: blendEndGap.hipsMm,
        blendEndGapDeg: blendEndGap.maxDeg,
        note: 'pop trong cửa sổ overlap gồm cả chuyển động tự nhiên của clip B; residual = blend-end gap (phần dư (1-t)×gap).' };
    }

    const residualDeg = mode === 'bridge' ? residual.maxDeg : (xfadeMeasure ? xfadeMeasure.residualDeg : null);
    const residualRootMm = mode === 'bridge' ? residual.hipsMm : (xfadeMeasure ? xfadeMeasure.residualRootMm : null);
    const lockedSlideMm = mode === 'bridge' ? (slideAfter ? slideAfter.maxMm : null) : null;
    const lockedSlideBeforeMm = mode === 'bridge' ? (slideBefore ? slideBefore.maxMm : null) : null;
    const sinkMm = foot ? foot.maxSinkMm : null;
    const popDeg = mode === 'bridge' ? (kin ? kin.maxPopDeg : null) : (xfadeMeasure ? xfadeMeasure.maxPopDeg : null);

    const fails = [], warns = [];
    if (residualDeg != null && residualDeg >= THRESH.loopErrorDeg) fails.push('loop error ' + residualDeg + '° ≥ 2°');
    if (residualRootMm != null && residualRootMm > THRESH.rootMm) fails.push('root discontinuity ' + residualRootMm + ' mm > 10 mm');
    if (lockedSlideMm != null && lockedSlideMm > THRESH.stanceSlideMm) fails.push('foot slide (chân khóa) ' + lockedSlideMm + ' mm > 20 mm');
    if (sinkMm != null && sinkMm > THRESH.maxSinkMm) fails.push('chìm sàn ' + sinkMm + ' mm > 5 mm');
    if (popDeg != null && popDeg > THRESH.popFailDeg) fails.push('pop ' + popDeg + '°/frame > 60°');
    else if (popDeg != null && popDeg > THRESH.popWarnDeg) warns.push('pop ' + popDeg + '°/frame > 25° (warn)');
    if (mode === 'bridge' && slideAfter && slideAfter.lockedCount === 0) warns.push('không có chân khóa (cả 2 chân đều step/airborne — trượt tính theo travel, không tính FAIL)');

    const result = { ok: true, mode, curve, durationF: mode === 'bridge' ? durF : crossOv, fps, footLock: !!footLock, rootCorrection: !!rootCorrection,
      from: animA.name, to: animB.name,
      rawGap, matchScore: score, velA: vA, velB: vB, velDiffMmS,
      lockedFeet: locked, rootShift,
      bridge: bridge || null, crossfaded: cross || null,
      lockResult: lockRes, floorClamp: clampRes,
      measure: { residualDeg, residualRootMm, rawGapDeg: rawGap.maxDeg, rawGapMm: rawGap.hipsMm,
        lockedSlideMm, lockedSlideBeforeMm, lockedSlidePerFoot: slideAfter ? slideAfter.perFoot : null,
        lockedCount: slideAfter ? slideAfter.lockedCount : 0,
        footSlideTotalMm: foot ? foot.maxSlideMm : null, stanceSlideMm: foot ? foot.stanceSlideMm : null,
        sinkMm, sinkBeforeMm,
        popDeg, popFrame: kin ? kin.popFrame : (xfadeMeasure ? xfadeMeasure.popFrame : null),
        popJoint: kin ? kin.popJoint : (xfadeMeasure ? xfadeMeasure.popJoint : null),
        maxStepMm: kin ? kin.maxStepMm : null,
        loopError: loopErr, xfade: xfadeMeasure },
      pass: fails.length === 0, fails, warns,
      note: PROCEDURAL_NOTE };
    return result;
  }

  /* ---------------- ráp A + bridge + B (B đã shift nếu rootCorrection) ---------------- */
  function assemble(sc, animA, tr, animB, opts = {}) {
    if (!tr || !tr.ok || tr.mode !== 'bridge' || !tr.bridge) return { ok: false, missing: ['chỉ ráp được transition mode bridge (đã có bridge)'] };
    const name = (opts.name || ((animA.name || 'A') + ' → ' + (animB.name || 'B')));
    let animB2 = animB, shiftInfo = null;
    if (tr.rootCorrection && tr.rootShift && tr.rootShift.applied) {
      const sh = shiftClipRootXZ(sc, animB, tr.rootShift.dx, tr.rootShift.dz);
      if (sh.shifted) { animB2 = sh.anim; shiftInfo = { dxMm: sh.dxMm, dzMm: sh.dzMm }; }
    }
    const fps = animA.fps || FPS;
    const n = animA.n + tr.bridge.n + animB2.n;
    const out = makeClip(sc, name, n, fps);
    out.meta = Object.assign({}, out.meta, { transition: { from: animA.name, to: animB.name, bridgeFrames: tr.bridge.n, curve: tr.curve, durationF: tr.durationF }, aigenTransition: true });
    const segs = [];
    let k = 0;
    const copyFrom = (src, f0, f1) => {
      for (let q = f0; q < f1; q++) { const p = POSE.sample(sc, src, q); p.sc = sc; POSE.writeFrame(out, k, p, sc.joints); k++; }
    };
    const sA = k; copyFrom(animA, 0, animA.n); segs.push({ id: 'from', name: animA.name, f0: sA, f1: k - 1 });
    const sB = k; copyFrom(tr.bridge, 0, tr.bridge.n); segs.push({ id: 'bridge', name: 'bridge ' + tr.durationF + 'f (' + tr.curve + ')', f0: sB, f1: k - 1 });
    const sC = k; copyFrom(animB2, 0, animB2.n); segs.push({ id: 'to', name: animB2.name, f0: sC, f1: k - 1 });
    // pop tại 2 mối nối (A→bridge, bridge→B)
    let maxPop = 0, popF = -1, popJ = null;
    for (const jf of [sB, sC]) {
      for (let q = Math.max(1, jf - 1); q <= Math.min(n - 1, jf + 1); q++) {
        const p0 = POSE.sample(sc, out, q - 1); p0.sc = sc;
        const p1 = POSE.sample(sc, out, q); p1.sc = sc;
        for (const j of sc.joints) { const d = M.qangle(p0.r[j], p1.r[j]) * R2D; if (d > maxPop) { maxPop = d; popF = q; popJ = sc.nodes[j].name; } }
      }
    }
    return { ok: true, anim: out, segments: segs, frames: n, fps, durationS: +((n - 1) / fps).toFixed(2),
      junctionPopDeg: +maxPop.toFixed(2), junctionPopFrame: popF, junctionPopJoint: popJ,
      rootShiftApplied: shiftInfo, note: 'Ráp A + bridge + B. Clip B đã shift XZ theo rootShift (nếu rootCorrection bật).' };
  }

  /* ---------------- 1 cặp theo bảng 13 ---------------- */
  function buildTransitionPair(sc, pairId, cache, opts = {}) {
    const def = transitionDef(pairId);
    if (!def) return { ok: false, pairId, missing: ['không có transition id "' + pairId + '" trong bảng 13'] };
    cache = cache || newCache();
    const ra = resolveClip(sc, def.from, cache);
    if (!ra.ok) return { ok: false, pairId, missing: ra.missing };
    const rb = resolveClip(sc, def.to, cache);
    if (!rb.ok) return { ok: false, pairId, missing: rb.missing };
    const o = Object.assign({}, opts);
    if (o.duration == null) o.duration = def.defDur;
    const tr = buildTransition(sc, ra.anim, rb.anim, o);
    if (!tr.ok) return { ok: false, pairId, missing: tr.missing };
    tr.pairId = pairId; tr.label = def.label; tr.vi = def.vi; tr.fromId = def.from; tr.toId = def.to; tr.defNote = def.note;
    const asm = assemble(sc, ra.anim, tr, rb.anim, {});
    tr.assembled = asm.ok ? asm : null;
    tr.assembleError = asm.ok ? null : (asm.missing || []).join('; ');
    return tr;
  }
  /* ---------------- đủ 13 transition ---------------- */
  function buildAllTransitions(sc, opts = {}) {
    const cache = opts.cache || newCache();
    const rows = TRANSITIONS.map(t => buildTransitionPair(sc, t.id, cache, opts));
    const okN = rows.filter(r => r.ok).length;
    const passN = rows.filter(r => r.ok && r.pass).length;
    return { ok: okN === TRANSITIONS.length, built: okN, total: TRANSITIONS.length, pass: passN, fail: okN - passN,
      rows, missing: rows.filter(r => !r.ok).flatMap(r => (r.missing || []).map(m => r.pairId + ': ' + m)) };
  }

  /* ---------------- Motion Plan (241) — contract theo brief ---------------- */
  function transitionFromPlan(plan, pairId) {
    if (!plan || !Array.isArray(plan.transitions)) return null;
    return plan.transitions.find(t => (t.id === pairId) || (t.from && t.to && (t.from + '>' + t.to) === pairId)) || null;
  }
  function buildFromPlan(sc, plan, cache, opts = {}) {
    if (!plan || typeof plan !== 'object') return { ok: false, missing: ['không có Motion Plan (plan null) — dùng buildAllTransitions() với bảng 13 mặc định'] };
    if (plan.source && plan.source !== 'procedural') return { ok: false, missing: ['plan.source="' + plan.source + '" — module này chỉ nhận plan procedural (source phải là "procedural")'] };
    const list = Array.isArray(plan.transitions) && plan.transitions.length ? plan.transitions : TRANSITIONS.map(t => ({ id: t.id, from: t.from, to: t.to }));
    cache = cache || newCache();
    // Đội 9 (hòa giải schema 241): transition 241 = {fromPhase, toPhase, startFrame, endFrame, frames, easing}
    // (tên phase, không có from/to clip id); phase.action là loại AIGEN (sword_attack, jump, …)
    // cần map sang clip id của 159/EXTRA_CLIP_DEFS trước khi resolveClip.
    const ACTION_CLIP = { sword_attack: 'attack01', combo_attack: 'attack03', jump: 'jump_start', double_jump: 'jump_loop', landing: 'jump_land', hit_reaction: 'hit', death: 'death' };
    const phByName = {};
    (plan.phases || []).forEach(ph => { if (ph.name) phByName[ph.name] = ph; });
    const rows = [];
    for (const ent0 of list) {
      const ent = ent0;
      if (!ent.from && !ent.to && (ent.fromPhase || ent.toPhase)) {
        const fp = phByName[ent.fromPhase], tp = phByName[ent.toPhase];
        if (fp) ent.from = fp.action || fp.type;
        if (tp) ent.to = tp.action || tp.type;
      }
      const pairId = ent.id || (ent.from + '>' + ent.to);
      const def = transitionDef(ent.id);
      let fromId = ent.from || (def && def.from), toId = ent.to || (def && def.to);
      if (fromId && ACTION_CLIP[fromId]) fromId = ACTION_CLIP[fromId];
      if (toId && ACTION_CLIP[toId]) toId = ACTION_CLIP[toId];
      if (!fromId || !toId) { rows.push({ ok: false, pairId, missing: ['entry plan thiếu from/to và không khớp bảng 13'] }); continue; }
      const ra = resolveClip(sc, fromId, cache);
      if (!ra.ok) { rows.push({ ok: false, pairId, missing: ra.missing }); continue; }
      const rb = resolveClip(sc, toId, cache);
      if (!rb.ok) { rows.push({ ok: false, pairId, missing: rb.missing }); continue; }
      const o = Object.assign({}, opts, {
        duration: ent.duration != null ? ent.duration : (def ? def.defDur : 'auto'),
        curve: ent.curve || opts.curve || 'smoothstep',
        mode: ent.mode || opts.mode || 'bridge',
        footLock: ent.footLock != null ? ent.footLock : (opts.footLock !== false),
        rootCorrection: ent.rootCorrection != null ? ent.rootCorrection : (opts.rootCorrection !== false),
      });
      const tr = buildTransition(sc, ra.anim, rb.anim, o);
      tr.pairId = pairId; tr.fromId = fromId; tr.toId = toId;
      if (tr.ok) { const asm = assemble(sc, ra.anim, tr, rb.anim, {}); tr.assembled = asm.ok ? asm : null; }
      rows.push(tr);
    }
    const okN = rows.filter(r => r.ok).length;
    return { ok: okN === list.length, built: okN, total: list.length,
      pass: rows.filter(r => r.ok && r.pass).length, fail: okN - rows.filter(r => r.ok && r.pass).length,
      planId: plan.id || null, rows,
      missing: rows.filter(r => !r.ok).flatMap(r => (r.missing || []).map(m => r.pairId + ': ' + m)) };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc, cache) {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    row('Bảng 13 transition bắt buộc (§12)', TRANSITIONS.length === 13, TRANSITIONS.length + ' transition: ' + TRANSITIONS.map(t => t.id).join(', '));
    row('Easing curves', CURVES.length === 5, CURVES.join(', '));
    row('Ngưỡng đo (loop 2° / root 10 mm / slide 20 mm / chìm 5 mm)', true,
      'loopErrorDeg=' + THRESH.loopErrorDeg + '° · rootMm=' + THRESH.rootMm + ' · stanceSlideMm=' + THRESH.stanceSlideMm + ' · maxSinkMm=' + THRESH.maxSinkMm);
    row('Clip phụ (block/dodge/punch/kick/parry/roll/getup/ready/thrust/air_slash)', EXTRA_CLIP_DEFS.length === 10, EXTRA_CLIP_DEFS.map(d => d.id).join(', '));
    row('Dùng lại phép đo 155 (loopErrorFull)', hasAE2(), hasAE2() ? 'ANIMEDIT2.loopErrorFull có' : 'thiếu ANIMEDIT2 — fallback TIMELINE.loopError');
    row('Dùng lại trộn 103 (blendPoses/crossfadeClips)', hasTL(), hasTL() ? 'TIMELINE có' : 'thiếu TIMELINE');
    row('Dùng lại footMetrics + IK Fix B 98', hasCZ(), hasCZ() ? 'CASCADEUR có' : 'thiếu CASCADEUR');
    if (sc && sc.nodes && hasCZ()) {
      const t0 = Date.now();
      const one = buildTransitionPair(sc, 'idle_walk', cache || newCache(), {});
      if (one.ok) {
        const m = one.measure;
        row('Transition mẫu Idle → Walk (bridge, auto=' + one.durationF + 'f)', one.pass,
          'residual ' + m.residualDeg + '° · root ' + m.residualRootMm + ' mm · slide khóa ' + (m.lockedSlideMm == null ? 'n/a' : m.lockedSlideMm + ' mm') + ' · chìm ' + (m.sinkMm == null ? '—' : m.sinkMm + ' mm') + ' · pop ' + m.popDeg + '° · ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s',
          one.pass ? one.warns.join('; ') : one.fails.join('; '));
      } else row('Transition mẫu Idle → Walk', false, (one.missing || []).join('; '));
    } else row('Transition mẫu Idle → Walk (cần rig + CASCADEUR)', false, sc ? 'thiếu CASCADEUR' : 'chưa có rig');
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { pass, fail, checks };
  }

  const HOOK_SPEC = [
    'AIGENTRANSITION.buildTransition(sc, animA, animB, {duration, curve, mode, footLock, rootCorrection}) — sinh 1 transition (bridge mặc định / crossfade), đo residualDeg/rootMm/lockedSlideMm/sinkMm/popDeg, trả pass/fail theo ngưỡng THRESH.',
    'AIGENTRANSITION.buildTransitionPair(sc, pairId, cache, opts) — 1 trong 13 cặp bắt buộc (§12) + ráp sẵn assembled.',
    'AIGENTRANSITION.buildAllTransitions(sc, opts) — đủ 13 transition, trả rows + pass/fail.',
    'AIGENTRANSITION.assemble(sc, animA, tr, animB) — ráp A + bridge + B (B shift XZ nếu rootCorrection).',
    'AIGENTRANSITION.resolveClip(sc, clipId, cache) — lấy clip theo id: 12 clip 159 hoặc clip phụ EXTRA_CLIP_DEFS (sinh bằng buildClip 98).',
    'AIGENTRANSITION.buildFromPlan(sc, plan, cache, opts) — chạy plan.transitions[] theo contract Motion Plan 241 (source phải là "procedural").',
    'AIGENTRANSITION.poseDistance(sc, pA, pB) / matchScore(d) / rootVelocity(sc, anim, atEnd) — pose matching + vận tốc hông.',
    'AIGENTRANSITION.floorClampBridge(sc, bridge) — kẹp sàn cầu nối (nâng hông Y đúng phần chìm, như 159 floorClampClip).',
    'AIGENTRANSITION.selfCheck(sc, cache) — tự kiểm bảng 13 + 1 transition mẫu Idle → Walk.',
  ];
  const PANEL_SPEC = 'UI ở cuối file 249 (IIFE #aigtbox, tự mount vào pane #p-aigen (Đội 9 tách tab; fallback #p-pose) sau #cs12box nếu có; fallback cuối pane). Global: window.BVHAPP.AIGENTRANSITION. Tích hợp (đội tích hợp làm, KHÔNG sửa file này): thêm entry src/249_aigen_transition.js vào NEW_MODULES trong build-carong.py sau entry 248 — { file: "src/249_aigen_transition.js", key: "AIGENTRANSITION", label: "Transition Generator §12 — procedural (Đội 6)" } — rồi chạy python3 build-carong.py; KHÔNG thêm thẻ <script> tĩnh.';

  return { VERSION, FPS, PROCEDURAL_NOTE, THRESH, CURVES, TRANSITIONS, TRANSITION_IDS, transitionDef,
    EXTRA_CLIP_DEFS, extraDef, newCache, resolveClip,
    poseDistance, matchScore, rootVelocity, autoDuration, applyCurve,
    floorClampBridge,
    buildTransition, assemble, buildTransitionPair, buildAllTransitions,
    transitionFromPlan, buildFromPlan, selfCheck, HOOK_SPEC, PANEL_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AIGENTRANSITION = AIGENTRANSITION;

/* ===================================================================================
   UI TRANSITION (§12) — panel #aigtbox trong pane #p-aigen (Đội 9 tách tab; fallback #p-pose).
   Chỉ chạy trong trình duyệt (guard document/window/BVHAPP). Không sửa shell,
   không sửa CaRong.html. Nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(function () {
  if (typeof document === 'undefined' || typeof window === 'undefined' || !window.BVHAPP || !window.BVHAPP.AIGENTRANSITION) return;
  var A = window.BVHAPP, S = A.S, $ = function (id) { return document.getElementById(id); };
  if (!($('p-aigen') || $('p-pose'))) return;
  var T = A.AIGENTRANSITION;
  var log = A.log, status = A.status;
  var fmtMm = function (v) { return (v == null ? '—' : (+v).toFixed(1) + ' mm'); };
  var fmtDeg = function (v) { return (v == null ? '—' : (+v).toFixed(2) + '°'); };
  var state = { cache: T.newCache(), last: null, lastAsm: null, table13: null };

  var host = $('p-aigen') || $('p-pose');
  if (host.querySelector('#aigtbox')) return;
  var box = document.createElement('div');
  box.id = 'aigtbox';
  var pairOpts = T.TRANSITIONS.map(function (t) {
    return '<option value="' + t.id + '">' + t.label + ' — ' + t.vi + '</option>';
  }).join('');
  var clipOpts = ['idle', 'walk', 'run', 'sprint', 'jump_start', 'jump_loop', 'jump_land', 'attack01', 'attack02', 'attack03', 'hit', 'death', 'block', 'dodge', 'punch', 'kick', 'parry', 'roll', 'getup', 'ready', 'thrust', 'air_slash'].map(function (id) {
    return '<option value="' + id + '">' + id + '</option>';
  }).join('');
  box.innerHTML =
    '<details class="sec" open><summary>Transition Generator §12 — PROCEDURAL (Đội 6)</summary><div>' +
    '<div class="note">Sinh chuyển tiếp bằng <b>PROCEDURAL</b> (pose matching + blend/match + IK Fix B, dùng lại phép đo 155/103/98) — <b>KHÔNG phải AI thật, KHÔNG phải mocap</b>. ' +
    'Mỗi transition đều đo được: loop error &lt; 2°, root discontinuity ≤ 10 mm, foot slide (chân khóa) ≤ 20 mm, chìm ≤ 5 mm. ' +
    'Chân phải bước sang vị trí mới được tính là "step" (báo travel riêng), không tính là trượt lỗi.</div>' +
    '<div class="row"><label>Cặp transition (13 bắt buộc): <select id="aigtPair">' + pairOpts + '</select></label></div>' +
    '<div class="row"><label>Từ clip: <select id="aigtFrom">' + clipOpts + '</select></label>' +
    '<label>Sang clip: <select id="aigtTo">' + clipOpts + '</select></label></div>' +
    '<div class="row"><label><input type="checkbox" id="aigtAuto" checked> Duration tự động (theo khoảng cách tư thế + vận tốc)</label>' +
    '<label>Duration (frame): <input id="aigtDur" type="number" value="10" min="2" max="60" style="width:64px"></label></div>' +
    '<div class="row"><label>Blend curve: <select id="aigtCurve"><option value="smoothstep">smoothstep</option><option value="linear">linear</option><option value="easeIn">easeIn</option><option value="easeOut">easeOut</option><option value="easeInOut">easeInOut</option></select></label>' +
    '<label>Mode: <select id="aigtMode"><option value="bridge">bridge (đoạn cầu nối riêng)</option><option value="crossfade">crossfade (chồng overlap)</option></select></label></div>' +
    '<div class="row"><label><input type="checkbox" id="aigtFootLock" checked> Foot lock (khóa chân đứng yên bằng IK Fix B)</label>' +
    '<label><input type="checkbox" id="aigtRootCorr" checked> Root correction (dời hông clip đích về hông cuối clip nguồn)</label></div>' +
    '<div class="row"><button class="btn" id="aigtBuild">Tạo transition</button>' +
    '<button class="btn sec" id="aigtPlay">Phát transition (A + bridge + B)</button>' +
    '<button class="btn sec" id="aigtAll13">Đo đủ 13 transition</button></div>' +
    '<div class="note" id="aigtNote">Chưa tạo transition. Chọn cặp rồi bấm "Tạo transition" (cần rig đang mở — khuyên dùng rig mẫu walk_mixamo.glb).</div>' +
    '<div id="aigtTable" style="font-size:12px"></div>' +
    '</div></details>';
  var after = host.querySelector('#cs12box') || host.querySelector('#apbox') || host.querySelector('#czbox');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  function needSc() { var sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; }
  function optsFromUI() {
    return { duration: $('aigtAuto').checked ? 'auto' : parseInt($('aigtDur').value, 10),
      curve: $('aigtCurve').value, mode: $('aigtMode').value,
      footLock: $('aigtFootLock').checked, rootCorrection: $('aigtRootCorr').checked };
  }
  function renderOne(tr) {
    var m = tr.measure;
    var lockedTxt = m.lockedCount > 0 ? ('khóa ' + m.lockedCount + ' chân · trượt ' + fmtMm(m.lockedSlideMm) + ' (trước khóa ' + fmtMm(m.lockedSlideBeforeMm) + ')') : 'không có chân khóa (step/airborne)';
    $('aigtNote').textContent = (tr.label || (tr.fromId + ' → ' + tr.toId)) + ' · mode ' + tr.mode + ' · curve ' + tr.curve + ' · bridge ' + tr.durationF + 'f · matchScore ' + tr.matchScore + '/100 · ' +
      (tr.pass ? '✓ ĐẠT' : '✗ KHÔNG ĐẠT: ' + tr.fails.join('; ')) + (tr.warns.length ? ' · ⚠ ' + tr.warns.join('; ') : '');
    $('aigtTable').innerHTML =
      '<table style="width:100%;border-collapse:collapse"><tr><th style="text-align:left">Số đo</th><th style="text-align:left">Giá trị</th><th style="text-align:left">Ngưỡng</th></tr>' +
      '<tr><td>Loop error (residual)</td><td>' + fmtDeg(m.residualDeg) + '</td><td>&lt; 2°</td></tr>' +
      '<tr><td>Root discontinuity (residual)</td><td>' + fmtMm(m.residualRootMm) + '</td><td>≤ 10 mm</td></tr>' +
      '<tr><td>Foot slide (chân khóa)</td><td>' + fmtMm(m.lockedSlideMm) + ' · ' + lockedTxt + '</td><td>≤ 20 mm</td></tr>' +
      '<tr><td>Chìm sàn (cầu nối)</td><td>' + fmtMm(m.sinkMm) + '</td><td>≤ 5 mm</td></tr>' +
      '<tr><td>Pop lớn nhất / frame</td><td>' + fmtDeg(m.popDeg) + ' @f' + (m.popFrame == null ? '—' : m.popFrame) + ' ' + (m.popJoint || '') + '</td><td>≤ 60° (warn &gt; 25°)</td></tr>' +
      '<tr><td>Khoảng cách gốc (raw gap)</td><td>' + fmtDeg(m.rawGapDeg) + ' · hông ' + fmtMm(m.rawGapMm) + ' · matchScore ' + tr.matchScore + '/100</td><td>chẩn đoán</td></tr>' +
      '<tr><td>Bước hông lớn nhất / frame</td><td>' + fmtMm(m.maxStepMm) + '</td><td>chẩn đoán</td></tr>' +
      '<tr><td>Chênh vận tốc hông (A cuối vs B đầu)</td><td>' + (tr.velDiffMmS == null ? '—' : tr.velDiffMmS + ' mm/s') + '</td><td>chẩn đoán</td></tr>' +
      '<tr><td>Root shift (correction)</td><td>' + (tr.rootShift.applied ? ('dời clip đích ' + fmtMm(Math.hypot(tr.rootShift.dxMm, tr.rootShift.dzMm))) : 'không áp') + '</td><td>—</td></tr></table>';
  }
  function render13(rows) {
    var html = '<table style="width:100%;border-collapse:collapse"><tr><th style="text-align:left">#</th><th style="text-align:left">Transition</th><th>Loop°</th><th>Root mm</th><th>Slide mm</th><th>Chìm mm</th><th>Kết quả</th></tr>';
    rows.forEach(function (r, i) {
      if (!r.ok) { html += '<tr><td>' + (i + 1) + '</td><td>' + (r.pairId || '?') + '</td><td colspan="5">LỖI: ' + A.esc((r.missing || []).join('; ')) + '</td></tr>'; return; }
      var m = r.measure;
      html += '<tr><td>' + (i + 1) + '</td><td>' + A.esc(r.label) + '</td><td>' + fmtDeg(m.residualDeg) + '</td><td>' + fmtMm(m.residualRootMm) + '</td><td>' + fmtMm(m.lockedSlideMm) + '</td><td>' + fmtMm(m.sinkMm) + '</td><td>' + (r.pass ? '✓ ĐẠT' : '✗ ' + A.esc(r.fails.join('; '))) + '</td></tr>';
    });
    html += '</table>';
    $('aigtTable').innerHTML = html;
  }
  $('aigtPair').onchange = function () {
    var def = null;
    for (var i = 0; i < T.TRANSITIONS.length; i++) if (T.TRANSITIONS[i].id === $('aigtPair').value) def = T.TRANSITIONS[i];
    if (def) { $('aigtFrom').value = def.from; $('aigtTo').value = def.to; $('aigtDur').value = def.defDur; }
  };
  $('aigtPair').onchange();
  $('aigtBuild').onclick = function () {
    var sc = needSc(); if (!sc) return;
    try {
      var fromId = $('aigtFrom').value, toId = $('aigtTo').value;
      var ra = T.resolveClip(sc, fromId, state.cache), rb = T.resolveClip(sc, toId, state.cache);
      if (!ra.ok) { status('Chưa lấy được clip ' + fromId + ': ' + (ra.missing || []).join('; ')); return; }
      if (!rb.ok) { status('Chưa lấy được clip ' + toId + ': ' + (rb.missing || []).join('; ')); return; }
      var tr = T.buildTransition(sc, ra.anim, rb.anim, optsFromUI());
      if (!tr.ok) { status('Lỗi: ' + (tr.missing || []).join('; ')); return; }
      tr.fromId = fromId; tr.toId = toId; tr.label = fromId + ' → ' + toId;
      if (tr.mode === 'bridge') { var asm = T.assemble(sc, ra.anim, tr, rb.anim, {}); tr.assembled = asm.ok ? asm : null; state.lastAsm = tr.assembled; }
      state.last = tr;
      renderOne(tr);
      status('Đã tạo transition ' + fromId + ' → ' + toId + (tr.pass ? ' — ĐẠT' : ' — KHÔNG ĐẠT'));
      log('AIGENTRANSITION: ' + fromId + ' → ' + toId + ' residual ' + tr.measure.residualDeg + '° root ' + tr.measure.residualRootMm + ' mm slide ' + tr.measure.lockedSlideMm + ' mm pass=' + tr.pass);
    } catch (e) { log('AIGENTRANSITION lỗi tạo transition:', e.message); status('Lỗi: ' + e.message); }
  };
  $('aigtPlay').onclick = function () {
    var sc = needSc(); if (!sc) return;
    if (!state.last || !state.lastAsm) { status('Tạo transition (mode bridge) trước rồi mới phát'); return; }
    try {
      var anim = state.lastAsm.anim;
      if (typeof A.setAnim === 'function') A.setAnim(anim); else S.anim = anim;
      S.frame = 0; S.playing = true;
      var bp = $('bPlay'); if (bp) bp.textContent = '❚❚';
      status('Đang phát transition: ' + state.last.label + ' (' + anim.n + 'f)');
    } catch (e) { log('AIGENTRANSITION lỗi phát:', e.message); status('Lỗi: ' + e.message); }
  };
  $('aigtAll13').onclick = function () {
    var sc = needSc(); if (!sc) return;
    try {
      var t0 = Date.now();
      var all = T.buildAllTransitions(sc, optsFromUI());
      state.table13 = all;
      render13(all.rows);
      $('aigtNote').textContent = 'PROCEDURAL — đo đủ 13 transition trong ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s · ĐẠT ' + all.pass + '/' + all.built + ' (ngưỡng: loop &lt; 2°, root ≤ 10 mm, slide khóa ≤ 20 mm, chìm ≤ 5 mm). ' +
        'Transition nào KHÔNG ĐẠT xem cột Kết quả — số đo thật, không nới ngưỡng.';
      status('Đã đo 13 transition: ĐẠT ' + all.pass + '/' + all.built);
      log('AIGENTRANSITION: 13 transition ĐẠT ' + all.pass + '/' + all.built);
    } catch (e) { log('AIGENTRANSITION lỗi đo 13:', e.message); status('Lỗi: ' + e.message); }
  };

  window.BVHAPP.AIGENTRANSITIONUI = { VERSION: T.VERSION, PANEL_SPEC: T.PANEL_SPEC,
    mountInfo: 'Panel #aigtbox trong pane #p-aigen (Đội 9; fallback #p-pose, sau #cs12box nếu có). Global: window.BVHAPP.AIGENTRANSITIONUI. Tích hợp: thêm entry src/249_aigen_transition.js vào NEW_MODULES trong build-carong.py (sau 248), chạy python3 build-carong.py.' };
})();
