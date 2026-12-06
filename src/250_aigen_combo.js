"use strict";
/* ===================================================================================
   250_aigen_combo.js — COMBO GENERATOR (§13) — Đội 6
   "Combo Generator" cho vòng CASCADEUR AI ANIMATION GENERATOR.

   PHƯƠNG PHÁP SINH: PROCEDURAL (lắp ghép clip + transition §12 + đo thật,
   KHÔNG model AI). Nguyên liệu dùng lại, không viết lại:
     - 159_clipset12.js: 12 clip võ hiệp (attack01 chém ngang / attack02
       chém dọc / attack03 xoay chém / hit / death / idle / walk / run...).
     - 249_aigen_transition.js: EXTRA_CLIP_DEFS (block/dodge/punch/kick/
       parry/roll/getup/ready/thrust/air_slash) + buildTransition/assemble
       (cầu nối giữa các đòn) + resolveClip (cache clip chung).
     - 149_autopose.js / 153_poselib.js: tư thế nguồn (preset guard/block/
       dodge_L/punch_R/kick_R của 98; 10 hình tay của 151 — tay cầm kiếm giữ
       'fist', tay trái đổi hình theo lịch của 159 bakeHandSchedule).
     - 98_cascadeur.js: buildClip + MOTION_TYPES + footMetrics.
     - 74_weapons.js: prop kiếm + measureGripAll (đo trượt grip ≤ 2 mm).
     - 103_timeline.js: nối clip; 155_animedit2.js: loopErrorFull.

   COMBO: 2/3/4/5/10 hit + custom (người dùng chọn chuỗi đòn). Mỗi đòn là
   1 move trong bảng MOVES (kiếm chém ngang/dọc/xoay/đâm, đấm, đá, đỡ, gạt,
   né, lộn, trúng đòn, ngã, đứng dậy, chém trên không). Các đòn nối nhau
   bằng transition Attack→Attack của 249 (bridge ngắn, foot lock, root
   correction) — combo là 1 clip duy nhất đã ráp (A + bridge + B + ...).

   8 PHA MỖI ĐÒN (đo được trên clip thật):
     1 start — frame đầu đòn. 2 anticipation — start → wind (tư thế lấy đà).
     3 motion — wind → impact (vung). 4 contact — frame tiếp xúc (= impact).
     5 impact — frame tay/vũ khí đạt tốc độ lớn nhất trong cửa sổ vung
       (wind → strike key + 2f — ĐO THẬT: argmax tốc độ world của tay phải /
       chân đá; không tìm sang follow-through vì tốc độ có thể đạt đỉnh
       lại sau khi qua điểm tiếp xúc). 6 follow-through — impact → follow
       (đà sau va chạm).
     7 recovery — follow → cuối đòn. 8 next transition — bridge sang đòn sau.
   Contact timing: impact frame (đo tốc độ) + keyHitF (frame key đòn theo
   bảng keys — để đối chiếu, chênh lệch 2 số này được báo cáo).

   WEAPON MOTION (kiếm, đo được):
     - grip/socket: kiếm gắn cứng tay phải (rigidTo RightHand, WEAPONS 74);
       đo trượt grip bằng WEAPONS.measureGripAll (FAIL > 2 mm) — chỉ đo được
       khi kiếm đã attach (UI/harness attach trước); chưa attach thì báo
       missing, không bịa số.
     - Hand IK: CaRong KHÔNG có solver IK tay riêng — tay cầm kiếm bám theo
       cổ tay qua rig (giữ fist suốt đòn, 159). Ghi rõ trong UI + báo cáo,
       không claim có Hand IK solver.
     - trajectory: đường đi đầu mũi kiếm (mỗi 2 frame, tọa độ mm) + tốc độ
       mũi kiếm tại impact (mm/s) + góc quét sweep (độ, từ wind → impact).
     - rotation: hướng lưỡi (vector +Y cục bộ bàn tay) tại wind/impact.
     - follow-through / contact / recovery: theo 8 pha trên.

   GAME EVENTS — METADATA JSON, KHÔNG PHẢI EVENT NHÚNG TRONG GLB:
     7 event type (6 nhóm theo spec §13 — nhóm Recovery gồm 2 event):
       attack_start, hitbox_enable, hitbox_disable, impact, combo_window,
       recovery_start, recovery_end.
     Event track nằm ở 2 chỗ: (1) anim.meta.gameEvents của clip combo đã
     ráp (clip metadata — xuất GLB KHÔNG mang theo được vì GLB/glTF không
     có chuẩn chung cho event tùy chỉnh, mỗi engine đọc khác nhau);
     (2) file JSON sidecar kèm clip (exportComboJSON) — RUNTIME GAME PHẢI
     ĐỌC JSON NÀY để chạy hitbox/combo window. Ghi rõ trong UI + báo cáo.
     Hitbox window mặc định: impact ± 2 frame @30fps (ghi rõ là giả định
     cấu hình được, không phải số đo vật lý). Combo window: từ recovery
     start của đòn i tới start đòn i+1 (cửa sổ nhập đòn tiếp theo).

   MOTION PLAN (241 — Đội 2): xem ghi chú ở 249 — file 241 chưa có trên đĩa
   lúc viết module này nên buildComboFromPlan() guard đầy đủ (đọc
   plan.params + plan.phases[] nếu có, thiếu thì dùng preset 3-hit).

   Không chạm DOM trong phần logic. UI panel ở cuối file (guard khi không
   có document). Gắn window.BVHAPP.AIGENCOMBO khi có.
   =================================================================================== */
const AIGENCOMBO = (() => {
  const hasCZ = () => typeof CASCADEUR !== 'undefined';
  const hasTL = () => typeof TIMELINE !== 'undefined';
  const hasTR = () => typeof AIGENTRANSITION !== 'undefined';
  const hasWP = () => typeof WEAPONS !== 'undefined';
  const hasCS12 = () => typeof CLIPSET12 !== 'undefined';
  const MM = 1000, mm = v => +(v * MM).toFixed(1), D2R = M.D2R, R2D = M.R2D;
  const clamp = M.clamp;

  const VERSION = '1.0-aigen-combo';
  const FPS = 30;
  const PROCEDURAL_NOTE = 'Combo Generator §13 — PROCEDURAL (lắp ghép clip 159 + transition 249 + đo thật, không model AI). KHÔNG phải mocap, KHÔNG phải AI model thật.';
  const EVENTS_NOTE = 'GAME EVENTS LÀ METADATA JSON (anim.meta.gameEvents + file JSON sidecar). GLB/glTF KHÔNG có chuẩn chung cho event tùy chỉnh nên export GLB không mang theo event — runtime game phải đọc JSON sidecar này để chạy hitbox/combo window. Không claim GLB nhúng được event.';
  const HANDIK_NOTE = 'Hand IK: CaRong không có solver IK tay riêng — tay cầm kiếm bám theo cổ tay qua rig (rigidTo RightHand, WEAPONS 74), giữ fist suốt đòn. Đo bằng grip slip (WEAPONS.measureGripAll, FAIL > 2 mm).';

  /* 7 event type (6 nhóm spec: Recovery = recovery_start + recovery_end) */
  const EVENT_TYPES = ['attack_start', 'hitbox_enable', 'hitbox_disable', 'impact', 'combo_window', 'recovery_start', 'recovery_end'];
  const HITBOX_HALF_WINDOW_F = 2; // hitbox = impact ± 2 frame @30fps (giả định cấu hình được)

  /* ---------------- bảng đòn combat ----------------
     clipId: id giải được bằng AIGENTRANSITION.resolveClip (12 clip 159 +
     EXTRA_CLIP_DEFS 249). hitAt/windAt: tỉ lệ thời gian theo bảng keys
     của clip (để tính keyHitF đối chiếu với impact đo bằng tốc độ). */
  const MOVES = [
    { id: 'slash_h',   label: 'Slash H',    vi: 'Chém ngang',          clipId: 'attack01', weapon: 'sword', hand: 'R',      hitAt: 0.5,  windAt: 0.25, power: 'light', note: 'attack01 (159): thủ → vung phải → quét trái → thủ.' },
    { id: 'slash_v',   label: 'Slash V',    vi: 'Chém dọc',            clipId: 'attack02', weapon: 'sword', hand: 'R',      hitAt: 0.5,  windAt: 0.25, power: 'light', note: 'attack02 (159): thủ → giơ cao → bổ xuống → thủ.' },
    { id: 'spin',      label: 'Spin',       vi: 'Xoay người chém',     clipId: 'attack03', weapon: 'sword', hand: 'R',      hitAt: 0.75, windAt: 0.6,  power: 'heavy', note: 'attack03 (159): xoay nhảy 360° rồi chém ngang (hit key 0.75).' },
    { id: 'thrust',    label: 'Thrust',     vi: 'Đâm kiếm',            clipId: 'thrust',   weapon: 'sword', hand: 'R',      hitAt: 0.5,  windAt: 0.25, power: 'light', note: 'thrust (249 synth từ punch_R).' },
    { id: 'air_slash', label: 'Air Slash',  vi: 'Chém dọc trên không', clipId: 'air_slash', weapon: 'sword', hand: 'R',      hitAt: 0.55, windAt: 0.3,  power: 'heavy', note: 'air_slash (249 synth: jump_air → giơ kiếm → bổ xuống).' },
    { id: 'punch',     label: 'Punch',      vi: 'Đấm thẳng phải',      clipId: 'punch',    weapon: 'fist',  hand: 'R',      hitAt: 0.45, windAt: 0.2,  power: 'light', note: 'MOTION_TYPES.punch (98).' },
    { id: 'kick',      label: 'Kick',       vi: 'Đá phải',             clipId: 'kick',     weapon: 'foot',  hand: 'foot_R', hitAt: 0.5,  windAt: 0.2,  power: 'heavy', note: 'MOTION_TYPES.kick (98). Chân đá không khóa sàn.' },
    { id: 'block',     label: 'Block',      vi: 'Đỡ',                  clipId: 'block',    weapon: 'none',  hand: null,     hitAt: 0.35, windAt: 0.0,  power: 'defend', note: 'MOTION_TYPES.block (98). "Impact" = frame vào thế đỡ.' },
    { id: 'parry',     label: 'Parry',      vi: 'Gạt đỡ phải',         clipId: 'parry',    weapon: 'none',  hand: 'R',      hitAt: 0.4,  windAt: 0.0,  power: 'defend', note: 'MOTION_TYPES.parry (98).' },
    { id: 'dodge',     label: 'Dodge',      vi: 'Né trái',             clipId: 'dodge',    weapon: 'none',  hand: null,     hitAt: 0.4,  windAt: 0.0,  power: 'defend', note: 'MOTION_TYPES.dodge (98).' },
    { id: 'roll',      label: 'Roll',       vi: 'Lộn người',           clipId: 'roll',     weapon: 'none',  hand: null,     hitAt: 0.35, windAt: 0.0,  power: 'defend', note: 'MOTION_TYPES.roll (98).' },
    { id: 'hit',       label: 'Hit',        vi: 'Trúng đòn — giật lùi', clipId: 'hit',      weapon: 'none',  hand: null,     hitAt: 0.35, windAt: 0.0,  power: 'react',  note: 'hit (159): guard → hit_flinch → guard.' },
    { id: 'fall',      label: 'Fall',       vi: 'Ngã xuống',           clipId: 'death',    weapon: 'none',  hand: null,     hitAt: 0.5,  windAt: 0.0,  power: 'react',  note: 'death (159): hit_flinch → fall_pose → death_lie.' },
    { id: 'getup',     label: 'GetUp',      vi: 'Đứng dậy sau khi ngã', clipId: 'getup',    weapon: 'none',  hand: null,     hitAt: 0.7,  windAt: 0.35, power: 'recover', note: 'getup (249 synth: nằm → ngồi dậy → chùng gối → thủ).' },
    { id: 'ready',     label: 'Ready',      vi: 'Thủ thế chờ',         clipId: 'ready',    weapon: 'none',  hand: null,     hitAt: 0.5,  windAt: 0.0,  power: 'stance', note: 'ready (249 synth: giữ guard 1 s, loop).' },
  ];
  const moveDef = id => MOVES.find(m => m.id === id) || null;

  /* preset combo: 2/3/4/5/10 hit */
  const COMBO_PRESETS = {
    combo2:  { label: 'Combo 2 hit — kiếm',  moves: ['slash_h', 'slash_v'] },
    combo3:  { label: 'Combo 3 hit — kiếm',  moves: ['slash_h', 'slash_v', 'spin'] },
    combo4:  { label: 'Combo 4 hit — kiếm + đấm', moves: ['slash_h', 'slash_v', 'spin', 'punch'] },
    combo5:  { label: 'Combo 5 hit — kiếm + đấm + đá', moves: ['slash_h', 'slash_v', 'spin', 'punch', 'kick'] },
    combo10: { label: 'Combo 10 hit — kiếm dài', moves: ['slash_h', 'slash_v', 'spin', 'slash_h', 'punch', 'kick', 'slash_v', 'spin', 'punch', 'slash_h'] },
  };

  /* ---------------- helpers đo ---------------- */
  function worldPosAt(sc, anim, k, jointIdx) {
    const W = SK.worldAt(sc, anim, k);
    return M.m4pos(W[jointIdx]);
  }
  function limbJointIdx(sc, move) {
    const R = SK.roles(sc);
    if (move.hand === 'foot_R') return R.foot_R;
    if (move.hand === 'L') return R.hand_L;
    return R.hand_R;
  }
  /* tốc độ chi đánh (mm/s) từng frame — chi nào đánh thì đo chi đó */
  function limbSpeedSeries(sc, anim, jointIdx) {
    const fps = anim.fps || FPS;
    const out = [0];
    for (let k = 1; k < anim.n; k++) {
      const a = worldPosAt(sc, anim, k - 1, jointIdx), b = worldPosAt(sc, anim, k, jointIdx);
      out.push(M.dist(a, b) * MM * fps);
    }
    return out;
  }
  /* góc khớp (độ) giữa 2 đoạn xương: a→b và b→c (vd khuỷu: vai→khuỷu→cổ tay) */
  function jointAngleDeg(sc, anim, k, ja, jb, jc) {
    const a = worldPosAt(sc, anim, k, ja), b = worldPosAt(sc, anim, k, jb), c = worldPosAt(sc, anim, k, jc);
    const v1 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v2 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const l1 = Math.hypot(v1[0], v1[1], v1[2]), l2 = Math.hypot(v2[0], v2[1], v2[2]);
    if (l1 === 0 || l2 === 0) return null;
    const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (l1 * l2)));
    return +(Math.acos(cos) * R2D).toFixed(1);
  }
  /* hướng lưỡi kiếm: +Y cục bộ bàn tay trong world (WEAPONS đặt lưỡi dọc +Y) */
  function bladeDirAt(sc, anim, k) {
    const R = SK.roles(sc);
    if (R.hand_R == null) return null;
    const W = SK.worldAt(sc, anim, k);
    return M.m4dir(W[R.hand_R], [0, 1, 0]);
  }
  function swordTipAt(sc, anim, k, swordLenM, gripM) {
    const R = SK.roles(sc);
    if (R.hand_R == null) return null;
    const hp = worldPosAt(sc, anim, k, R.hand_R);
    const d = bladeDirAt(sc, anim, k);
    if (!d) return null;
    const L = Math.max(0, swordLenM - gripM);
    return [hp[0] + d[0] * L, hp[1] + d[1] * L, hp[2] + d[2] * L];
  }
  function angleBetweenDeg(v1, v2) {
    const l1 = Math.hypot(v1[0], v1[1], v1[2]), l2 = Math.hypot(v2[0], v2[1], v2[2]);
    if (!l1 || !l2) return null;
    const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (l1 * l2)));
    return +(Math.acos(cos) * R2D).toFixed(1);
  }

  /* ---------------- đo 1 đòn (8 pha + impact pose + weapon) ---------------- */
  function measureHit(sc, anim, move) {
    const n = anim.n, fps = anim.fps || FPS;
    const windF = clamp(Math.round(move.windAt * (n - 1)), 0, n - 1);
    const keyHitF = clamp(Math.round(move.hitAt * (n - 1)), 0, n - 1);
    // impact ĐO THẬT: frame tốc độ chi đánh lớn nhất trong cửa sổ VUNG
    // [windF, keyHitF+2] — đỉnh tốc độ lúc tiếp xúc, TRƯỚC khi vào
    // follow-through. Không tìm trên cả clip: đo thật ở attack03, tốc độ
    // tay đạt đỉnh ở follow-through (f54, 2248 mm/s) sau khi đã qua strike
    // key (f45) — tìm cả clip sẽ nhặt nhầm follow-through làm impact.
    // +2 frame dung sai cho key đặt ở cực trị tư thế trong khi tốc độ đạt
    // đỉnh ngay trước/sau đó.
    let impactF = keyHitF, impactSpeed = 0, speedSeries = null;
    const ji = move.hand ? limbJointIdx(sc, move) : null;
    if (ji != null) {
      speedSeries = limbSpeedSeries(sc, anim, ji);
      const searchEnd = Math.min(n - 1, keyHitF + 2);
      let best = -1;
      for (let k = windF; k <= searchEnd; k++) if (speedSeries[k] > best) { best = speedSeries[k]; impactF = k; }
      impactSpeed = best;
    }
    const followF = clamp(impactF + Math.round(0.2 * (n - 1)), impactF, n - 1);
    // impact pose: vị trí + tốc độ chi đánh + góc khuỷu/gối tại impact
    const R = SK.roles(sc);
    let impactPose = { frame: impactF, timeS: +(impactF / fps).toFixed(3) };
    if (ji != null) {
      const p = worldPosAt(sc, anim, impactF, ji);
      impactPose.limbPosMm = [mm(p[0]), mm(p[1]), mm(p[2])].map(v => +v.toFixed(1));
      impactPose.limbSpeedMmS = +impactSpeed.toFixed(0);
      impactPose.limb = move.hand === 'foot_R' ? 'foot_R' : (move.hand === 'L' ? 'hand_L' : 'hand_R');
    }
    if (move.hand === 'foot_R' && R.upperleg_R != null && R.lowerleg_R != null && R.foot_R != null)
      impactPose.kneeDeg = jointAngleDeg(sc, anim, impactF, R.upperleg_R, R.lowerleg_R, R.foot_R);
    else if (move.hand && R.upperarm_R != null && R.lowerarm_R != null && R.hand_R != null)
      impactPose.elbowDeg = jointAngleDeg(sc, anim, impactF, R.upperarm_R, R.lowerarm_R, R.hand_R);
    // weapon motion (chỉ đòn kiếm)
    let weapon = null;
    if (move.weapon === 'sword') {
      const H = SK.height(sc).h || 1.825;
      const swordLenM = 0.45 * H, gripM = 0.035 * H;
      const tipWind = swordTipAt(sc, anim, windF, swordLenM, gripM);
      const tipImpact = swordTipAt(sc, anim, impactF, swordLenM, gripM);
      const tipPrev = impactF > 0 ? swordTipAt(sc, anim, impactF - 1, swordLenM, gripM) : tipImpact;
      const dirWind = bladeDirAt(sc, anim, windF), dirImpact = bladeDirAt(sc, anim, impactF);
      let tipSpeed = null;
      if (tipImpact && tipPrev) tipSpeed = +(M.dist(tipImpact, tipPrev) * MM * fps).toFixed(0);
      const traj = [];
      for (let k = 0; k < n; k += 2) { const t = swordTipAt(sc, anim, k, swordLenM, gripM); if (t) traj.push({ f: k, xyzMm: [mm(t[0]), mm(t[1]), mm(t[2])].map(v => +v.toFixed(1)) }); }
      weapon = { type: 'sword', lenMm: +(swordLenM * MM).toFixed(0), gripMm: +(gripM * MM).toFixed(0),
        socket: 'RightHand (rigidTo — WEAPONS 74)', handForm: 'fist (nắm chuôi suốt đòn)',
        tipSpeedMmS: tipSpeed,
        sweepDeg: (dirWind && dirImpact) ? angleBetweenDeg(dirWind, dirImpact) : null,
        tipWindMm: tipWind ? [mm(tipWind[0]), mm(tipWind[1]), mm(tipWind[2])].map(v => +v.toFixed(1)) : null,
        tipImpactMm: tipImpact ? [mm(tipImpact[0]), mm(tipImpact[1]), mm(tipImpact[2])].map(v => +v.toFixed(1)) : null,
        trajectory: traj,
        handIK: HANDIK_NOTE };
    }
    const phases = {
      start: 0,
      anticipation: [0, windF],
      motion: [windF, impactF],
      contact: impactF,
      impact: impactF,
      followThrough: [impactF, followF],
      recovery: [followF, n - 1],
      nextTransition: null, // điền lúc ráp (bridge frames, tọa độ global)
    };
    return { moveId: move.id, label: move.label, vi: move.vi, weapon: move.weapon, power: move.power,
      frames: n, fps, windF, keyHitF, impactF, impactFrameDelta: impactF - keyHitF,
      followF, hitboxWindow: [Math.max(0, impactF - HITBOX_HALF_WINDOW_F), Math.min(n - 1, impactF + HITBOX_HALF_WINDOW_F)],
      phases, impactPose, weapon, speedSeries };
  }

  /* ---------------- sinh 1 combo ---------------- */
  function buildCombo(sc, moveIds, opts = {}) {
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    if (!hasTR()) return { ok: false, missing: ['thiếu AIGENTRANSITION (249) — combo cần transition + resolveClip của 249'] };
    if (!hasCZ()) return { ok: false, missing: ['thiếu CASCADEUR (98)'] };
    if (!Array.isArray(moveIds) || moveIds.length < 1) return { ok: false, missing: ['chuỗi đòn rỗng — cần ≥ 1 move'] };
    const moves = [];
    for (const id of moveIds) { const m = moveDef(id); if (!m) return { ok: false, missing: ['không có move id "' + id + '" trong bảng MOVES'] }; moves.push(m); }
    const cache = opts.cache || AIGENTRANSITION.newCache();
    const curve = opts.curve || 'smoothstep';
    const transDur = opts.transitionDuration != null ? opts.transitionDuration : 'auto';
    const footLock = opts.footLock !== false, rootCorrection = opts.rootCorrection !== false;
    const weapon = opts.weapon || (moves.some(m => m.weapon === 'sword') ? 'sword' : 'none');

    // đo từng đòn trên clip riêng
    const hits = [];
    for (let i = 0; i < moves.length; i++) {
      const mv = moves[i];
      const rc = AIGENTRANSITION.resolveClip(sc, mv.clipId, cache);
      if (!rc.ok) return { ok: false, missing: rc.missing, hitIndex: i };
      const mh = measureHit(sc, rc.anim, mv);
      mh.clip = rc.anim; mh.clipId = mv.clipId;
      hits.push(mh);
    }

    // ráp: đòn 0 + (bridge + đòn i) nối tiếp bằng transition 249
    let cur = hits[0].clip;
    hits[0].globalF0 = 0; hits[0].globalF1 = cur.n - 1;
    hits[0].phases.nextTransition = null;
    const junctions = [];
    let totalBridgeF = 0;
    for (let i = 1; i < hits.length; i++) {
      const tr = AIGENTRANSITION.buildTransition(sc, cur, hits[i].clip, { duration: transDur, curve, mode: 'bridge', footLock, rootCorrection });
      if (!tr.ok) return { ok: false, missing: tr.missing, hitIndex: i };
      const asm = AIGENTRANSITION.assemble(sc, cur, tr, hits[i].clip, {});
      if (!asm.ok) return { ok: false, missing: asm.missing, hitIndex: i };
      const bridgeSeg = asm.segments.find(s => s.id === 'bridge');
      const toSeg = asm.segments.find(s => s.id === 'to');
      hits[i - 1].phases.nextTransition = bridgeSeg ? [bridgeSeg.f0, bridgeSeg.f1] : null;
      hits[i].globalF0 = toSeg.f0; hits[i].globalF1 = toSeg.f1;
      hits[i].phases.nextTransition = null;
      totalBridgeF += tr.durationF;
      junctions.push({ from: hits[i - 1].moveId, to: hits[i].moveId, hitIndex: i,
        bridgeF0: bridgeSeg ? bridgeSeg.f0 : null, bridgeF1: bridgeSeg ? bridgeSeg.f1 : null,
        durationF: tr.durationF, curve: tr.curve, matchScore: tr.matchScore,
        residualDeg: tr.measure.residualDeg, residualRootMm: tr.measure.residualRootMm,
        lockedSlideMm: tr.measure.lockedSlideMm, sinkMm: tr.measure.sinkMm,
        junctionPopDeg: asm.junctionPopDeg, junctionPopFrame: asm.junctionPopFrame, junctionPopJoint: asm.junctionPopJoint,
        pass: tr.pass, fails: tr.fails, warns: tr.warns });
      cur = asm.anim;
    }
    const fps = cur.fps || FPS;
    const totalFrames = cur.n, totalDurationS = +((totalFrames - 1) / fps).toFixed(2);

    // ---- game events (metadata) ----
    const events = [];
    const ev = (type, frame, hitIndex, detail) => {
      const e = { type, frame, timeS: +(frame / fps).toFixed(3), hitIndex };
      if (detail) e.detail = detail;
      events.push(e); return e;
    };
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      const g = f => h.globalF0 + f; // local → global
      ev('attack_start', g(h.phases.start), i, { move: h.moveId });
      ev('hitbox_enable', g(h.hitboxWindow[0]), i, { move: h.moveId });
      ev('hitbox_disable', g(h.hitboxWindow[1]), i, { move: h.moveId });
      ev('impact', g(h.impactF), i, { move: h.moveId, limbSpeedMmS: h.impactPose.limbSpeedMmS || null,
        tipSpeedMmS: h.weapon ? h.weapon.tipSpeedMmS : null });
      const recStart = g(h.phases.recovery[0]), recEnd = g(h.phases.recovery[1]);
      ev('recovery_start', recStart, i, { move: h.moveId });
      ev('recovery_end', recEnd, i, { move: h.moveId });
      const nextStart = (i + 1 < hits.length) ? hits[i + 1].globalF0 : totalFrames - 1;
      ev('combo_window', recStart, i, { move: h.moveId, fromFrame: recStart, toFrame: nextStart,
        nextMove: (i + 1 < hits.length) ? hits[i + 1].moveId : null,
        note: (i + 1 < hits.length) ? 'cửa sổ nhập đòn tiếp theo' : 'đòn cuối — không có đòn sau' });
      // phases sang tọa độ global (để UI timeline + sidecar đọc)
      h.phasesGlobal = { start: g(h.phases.start), anticipation: [g(h.phases.anticipation[0]), g(h.phases.anticipation[1])],
        motion: [g(h.phases.motion[0]), g(h.phases.motion[1])], contact: g(h.phases.contact), impact: g(h.phases.impact),
        followThrough: [g(h.phases.followThrough[0]), g(h.phases.followThrough[1])],
        recovery: [g(h.phases.recovery[0]), g(h.phases.recovery[1])], nextTransition: h.phases.nextTransition };
      h.impactGlobalF = g(h.impactF);
      h.hitboxGlobal = [g(h.hitboxWindow[0]), g(h.hitboxWindow[1])];
    }
    events.sort((a, b) => a.frame - b.frame || (a.type < b.type ? -1 : 1));

    // ---- grip kiếm trên clip combo đã ráp (chỉ khi có kiếm + đã attach) ----
    let grip = null;
    if (weapon === 'sword' && hasWP()) {
      try { const g = WEAPONS.measureGripAll(sc, cur, {}); grip = { ok: !!g.ok, maxSlipMm: g.maxSlipMm, meanSlipMm: g.meanSlipMm, missing: g.missing || null }; }
      catch (e) { grip = { ok: false, missing: ['measureGripAll lỗi: ' + e.message] }; }
    } else if (weapon === 'sword') grip = { ok: false, missing: ['thiếu WEAPONS (74) — chưa đo được grip'] };

    // ---- kiểm tra ----
    const fails = [], warns = [];
    for (const jn of junctions) {
      if (!jn.pass) fails.push('nối đòn ' + (jn.hitIndex + 1) + ' (' + jn.from + ' → ' + jn.to + '): ' + jn.fails.join('; '));
      if (jn.junctionPopDeg != null && jn.junctionPopDeg > 60) fails.push('pop tại mối nối đòn ' + (jn.hitIndex + 1) + ': ' + jn.junctionPopDeg + '°/frame > 60°');
      else if (jn.junctionPopDeg != null && jn.junctionPopDeg > 25) warns.push('pop tại mối nối đòn ' + (jn.hitIndex + 1) + ': ' + jn.junctionPopDeg + '°/frame (warn > 25°)');
    }
    const typesPresent = {};
    for (const e of events) typesPresent[e.type] = true;
    const missingTypes = EVENT_TYPES.filter(t => !typesPresent[t]);
    if (missingTypes.length) fails.push('thiếu event type: ' + missingTypes.join(', '));
    for (const e of events) if (e.frame < 0 || e.frame > totalFrames - 1) fails.push('event ' + e.type + ' frame ' + e.frame + ' ngoài clip (0–' + (totalFrames - 1) + ')');
    for (let i = 1; i < events.length; i++) if (events[i].frame < events[i - 1].frame) fails.push('event track không tăng dần tại frame ' + events[i].frame);
    if (grip && grip.ok === false && grip.maxSlipMm != null && grip.maxSlipMm > 2) fails.push('grip kiếm trượt ' + grip.maxSlipMm + ' mm > 2 mm');
    if (grip && grip.ok === false && grip.missing) warns.push('chưa đo được grip kiếm: ' + (grip.missing.join ? grip.missing.join('; ') : grip.missing) + ' (attach kiếm trước rồi đo lại)');
    for (const h of hits) if (Math.abs(h.impactFrameDelta) > 3) warns.push('đòn ' + h.moveId + ': impact đo bằng tốc độ lệch key ' + h.impactFrameDelta + ' frame (key ' + h.keyHitF + 'f → đo ' + h.impactF + 'f)');

    const comboId = 'combo_' + moves.length + 'hit_' + moves.map(m => m.id).join('_');
    cur.name = opts.name || comboId;
    cur.meta = Object.assign({}, cur.meta, { procedural: true, generator: 'aigen-combo-250',
      source: PROCEDURAL_NOTE, aigenCombo: true, comboId,
      gameEvents: events, gameEventsNote: EVENTS_NOTE });
    const combo = { ok: true, id: comboId, name: cur.name, moves: moves.map(m => m.id), hits,
      junctions, events, eventTypes: EVENT_TYPES.slice(), totalFrames, totalDurationS, fps,
      totalBridgeF, weapon, grip, anim: cur, cache,
      pass: fails.length === 0, fails, warns,
      notes: { procedural: PROCEDURAL_NOTE, events: EVENTS_NOTE, handIK: HANDIK_NOTE } };
    return combo;
  }

  /* ---------------- preset combo ---------------- */
  function buildPresetCombo(sc, presetId, opts = {}) {
    const pr = COMBO_PRESETS[presetId];
    if (!pr) return { ok: false, missing: ['không có preset combo "' + presetId + '" (combo2/3/4/5/10)'] };
    const r = buildCombo(sc, pr.moves.slice(), opts);
    if (r.ok) { r.presetId = presetId; r.presetLabel = pr.label; }
    return r;
  }

  /* ---------------- JSON sidecar (game events metadata) ---------------- */
  function exportComboJSON(combo) {
    if (!combo || !combo.ok) return { ok: false, missing: ['combo chưa build xong'] };
    const sidecar = {
      format: 'carong-combo-events-v1',
      generator: 'aigen-combo-250',
      procedural: true, mocap: false, aiModel: false,
      combo: { id: combo.id, name: combo.name, presetId: combo.presetId || null, moves: combo.moves,
        totalFrames: combo.totalFrames, totalDurationS: combo.totalDurationS, fps: combo.fps,
        weapon: combo.weapon, totalBridgeF: combo.totalBridgeF, pass: combo.pass,
        fails: combo.fails, warns: combo.warns },
      hits: combo.hits.map(h => ({ moveId: h.moveId, label: h.label, vi: h.vi, weapon: h.weapon, power: h.power,
        frames: h.frames, globalF0: h.globalF0, globalF1: h.globalF1,
        windF: h.windF, keyHitF: h.keyHitF, impactF: h.impactF, impactGlobalF: h.impactGlobalF,
        impactFrameDelta: h.impactFrameDelta, followF: h.followF,
        hitboxWindow: h.hitboxWindow, hitboxGlobal: h.hitboxGlobal,
        phases: h.phasesGlobal, impactPose: h.impactPose,
        weaponMotion: h.weapon ? { type: h.weapon.type, lenMm: h.weapon.lenMm, gripMm: h.weapon.gripMm,
          socket: h.weapon.socket, handForm: h.weapon.handForm, tipSpeedMmS: h.weapon.tipSpeedMmS,
          sweepDeg: h.weapon.sweepDeg, tipWindMm: h.weapon.tipWindMm, tipImpactMm: h.weapon.tipImpactMm,
          trajectory: h.weapon.trajectory } : null })),
      junctions: combo.junctions,
      events: combo.events,
      eventTypes: combo.eventTypes,
      grip: combo.grip,
      notes: combo.notes,
      runtime: 'Runtime game PHẢI đọc file JSON này (không đọc event từ GLB): attack_start → phát đòn; hitbox_enable/disable → bật/tắt hitbox (mặc định impact ± 2 frame); impact → tính damage/knockback; combo_window → nhận input đòn tiếp theo; recovery_start/end → trạng thái hồi phục (không nhận đòn mới ngoài combo_window).',
    };
    return { ok: true, file: combo.id + '.events.json', json: JSON.stringify(sidecar, null, 2), sidecar };
  }

  /* ---------------- Motion Plan (241) — contract theo brief ---------------- */
  function buildComboFromPlan(sc, plan, opts = {}) {
    if (!plan || typeof plan !== 'object') return { ok: false, missing: ['không có Motion Plan (plan null) — dùng buildPresetCombo("combo3")'] };
    if (plan.source && plan.source !== 'procedural') return { ok: false, missing: ['plan.source="' + plan.source + '" — module này chỉ nhận plan procedural'] };
    let moveIds = null;
    if (Array.isArray(plan.phases) && plan.phases.length) {
      // Đội 9 (hòa giải schema 241): phase.action là loại AIGEN (sword_attack, punch, kick, …),
      // không phải move id của combo (slash_h, punch, kick). Map loại → move; loại không có
      // move tương ứng (walk/run/jump/…) bị bỏ qua thay vì làm buildCombo fail cả chuỗi.
      const ACTION_MOVE = { sword_attack: 'slash_h', combo_attack: 'slash_h', punch: 'punch', kick: 'kick' };
      moveIds = plan.phases.map(p => ACTION_MOVE[p.move || p.action || p.clipId] || p.move || p.clipId).filter(id => id && moveDef(id));
      if (!moveIds.length) moveIds = null;
    }
    if ((!moveIds || !moveIds.length) && plan.params && plan.params.combo) moveIds = plan.params.combo;
    if (!moveIds || !moveIds.length) moveIds = COMBO_PRESETS.combo3.moves.slice();
    const o = Object.assign({}, opts);
    if (plan.params) {
      if (plan.params.weapon) o.weapon = plan.params.weapon;
      if (plan.params.transitionDuration != null) o.transitionDuration = plan.params.transitionDuration;
    }
    const r = buildCombo(sc, moveIds, o);
    if (r.ok) r.planId = plan.id || null;
    return r;
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc, cache) {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    row('Bảng đòn combat', MOVES.length >= 15, MOVES.length + ' move: ' + MOVES.map(m => m.id).join(', '));
    row('Preset combo 2/3/4/5/10 hit', Object.keys(COMBO_PRESETS).length === 5, Object.keys(COMBO_PRESETS).map(k => k + '=' + COMBO_PRESETS[k].moves.length + ' hit').join(', '));
    row('Game event types (6 nhóm spec = 7 type)', EVENT_TYPES.length === 7, EVENT_TYPES.join(', '));
    row('8 pha / đòn (start/anticipation/motion/contact/impact/follow-through/recovery/next transition)', true, 'phases đo trên clip thật, impact = argmax tốc độ chi đánh');
    row('Dùng lại transition 249 (AIGENTRANSITION)', hasTR(), hasTR() ? 'AIGENTRANSITION có' : 'thiếu 249 — combo không ráp được');
    row('Dùng lại clip 159 (CLIPSET12)', hasCS12(), hasCS12() ? 'CLIPSET12 có' : 'thiếu 159');
    row('Kiếm WEAPONS 74 (grip measure)', hasWP(), hasWP() ? 'WEAPONS có' : 'thiếu 74 — grip chỉ báo missing');
    if (sc && sc.nodes && hasTR()) {
      const t0 = Date.now();
      const c = buildPresetCombo(sc, 'combo3', { cache: cache || undefined });
      if (c.ok) {
        const types = {};
        for (const e of c.events) types[e.type] = true;
        row('Combo 3 hit kiếm (slash_h → slash_v → spin)', c.pass,
          c.totalFrames + 'f · ' + c.totalDurationS + ' s · impact global ' + c.hits.map(h => h.impactGlobalF).join('/') + ' · events ' + c.events.length + ' (' + Object.keys(types).length + '/7 type) · ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s',
          c.pass ? c.warns.join('; ') : c.fails.join('; '));
      } else row('Combo 3 hit kiếm', false, (c.missing || []).join('; '));
    } else row('Combo 3 hit kiếm (cần rig + 249)', false, sc ? 'thiếu AIGENTRANSITION' : 'chưa có rig');
    const pass = checks.filter(x => x.ok).length, fail = checks.filter(x => !x.ok).length;
    return { pass, fail, checks };
  }

  const HOOK_SPEC = [
    'AIGENCOMBO.buildCombo(sc, moveIds, {transitionDuration, curve, footLock, rootCorrection, weapon, name, cache}) — ráp combo từ chuỗi đòn, đo 8 pha/đòn + impact pose + weapon motion, sinh event track, trả pass/fail.',
    'AIGENCOMBO.buildPresetCombo(sc, presetId, opts) — preset combo2/3/4/5/10 hit.',
    'AIGENCOMBO.measureHit(sc, anim, move) — đo 1 đòn: wind/keyHit/impact (argmax tốc độ chi đánh), 8 pha, impact pose, weapon motion (tip trajectory/sweep/tipSpeed).',
    'AIGENCOMBO.exportComboJSON(combo) — JSON sidecar {format:"carong-combo-events-v1"}: hits + phases + junctions + events + grip. Runtime game đọc JSON này — GLB không mang event.',
    'AIGENCOMBO.buildComboFromPlan(sc, plan, opts) — chạy theo Motion Plan 241 (plan.phases[] = chuỗi move, plan.params.combo/ weapon).',
    'AIGENCOMBO.MOVES / COMBO_PRESETS / EVENT_TYPES — bảng đòn, preset combo, 7 event type.',
    'AIGENCOMBO.selfCheck(sc, cache) — tự kiểm bảng đòn + preset + combo 3 hit mẫu.',
  ];
  const PANEL_SPEC = 'UI ở cuối file 250 (IIFE #aigcbox, tự mount vào pane #p-aigen (Đội 9 tách tab; fallback #p-pose) sau #aigtbox nếu có; fallback cuối pane). Global: window.BVHAPP.AIGENCOMBO. Tích hợp (đội tích hợp làm, KHÔNG sửa file này): thêm entry src/250_aigen_combo.js vào NEW_MODULES trong build-carong.py sau entry 249 — { file: "src/250_aigen_combo.js", key: "AIGENCOMBO", label: "Combo Generator §13 — procedural + game events JSON (Đội 6)" } — rồi chạy python3 build-carong.py; KHÔNG thêm thẻ <script> tĩnh.';

  return { VERSION, FPS, PROCEDURAL_NOTE, EVENTS_NOTE, HANDIK_NOTE, EVENT_TYPES, HITBOX_HALF_WINDOW_F,
    MOVES, moveDef, COMBO_PRESETS,
    measureHit, buildCombo, buildPresetCombo, exportComboJSON, buildComboFromPlan, selfCheck,
    HOOK_SPEC, PANEL_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AIGENCOMBO = AIGENCOMBO;

/* ===================================================================================
   UI COMBO (§13) — panel #aigcbox trong pane #p-aigen (Đội 9 tách tab; fallback #p-pose).
   Chỉ chạy trong trình duyệt (guard document/window/BVHAPP). Không sửa shell,
   không sửa CaRong.html. Nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(function () {
  if (typeof document === 'undefined' || typeof window === 'undefined' || !window.BVHAPP || !window.BVHAPP.AIGENCOMBO) return;
  var A = window.BVHAPP, S = A.S, $ = function (id) { return document.getElementById(id); };
  if (!($('p-aigen') || $('p-pose'))) return;
  var C = A.AIGENCOMBO;
  var log = A.log, status = A.status;
  var fmtMm = function (v) { return (v == null ? '—' : (+v).toFixed(1) + ' mm'); };
  var fmtDeg = function (v) { return (v == null ? '—' : (+v).toFixed(1) + '°'); };
  var state = { cache: null, last: null, lastAsm: null, oneShotHook: null };

  var host = $('p-aigen') || $('p-pose');
  if (host.querySelector('#aigcbox')) return;
  var box = document.createElement('div');
  box.id = 'aigcbox';
  var moveOpts = C.MOVES.map(function (m) {
    return '<option value="' + m.id + '">' + m.label + ' — ' + m.vi + (m.weapon === 'sword' ? ' (kiếm)' : m.weapon === 'fist' ? ' (đấm)' : m.weapon === 'foot' ? ' (đá)' : '') + '</option>';
  }).join('');
  box.innerHTML =
    '<details class="sec" open><summary>Combo Generator §13 — PROCEDURAL + Game Events JSON (Đội 6)</summary><div>' +
    '<div class="note">Combo sinh bằng <b>PROCEDURAL</b> (lắp ghép clip 159 + transition 249 + đo thật) — <b>KHÔNG phải AI thật, KHÔNG phải mocap</b>. ' +
    'Mỗi đòn có đủ 8 pha (start/anticipation/motion/contact/impact/follow-through/recovery/next transition), impact đo bằng tốc độ chi đánh thật. ' +
    '<b>Game events là metadata JSON</b> (anim.meta.gameEvents + file JSON sidecar) — <b>GLB KHÔNG nhúng được event tùy chỉnh</b> (glTF không có chuẩn chung), runtime game phải đọc JSON sidecar. ' +
    'Hand IK: không có solver IK tay riêng — tay cầm kiếm bám cổ tay qua rig, đo bằng grip slip (FAIL &gt; 2 mm).</div>' +
    '<div class="row"><label>Số hit: <select id="aigcHits"><option value="combo2">2 hit</option><option value="combo3" selected>3 hit — kiếm</option><option value="combo4">4 hit</option><option value="combo5">5 hit</option><option value="combo10">10 hit</option><option value="custom">Custom (chọn chuỗi đòn)</option></select></label>' +
    '<label><input type="checkbox" id="aigcFootLock" checked> Foot lock</label>' +
    '<label><input type="checkbox" id="aigcRootCorr" checked> Root correction</label></div>' +
    '<div id="aigcSeq"></div>' +
    '<div class="row"><button class="btn" id="aigcBuild">Tạo combo</button>' +
    '<button class="btn sec" id="aigcPlay">Phát combo</button>' +
    '<button class="btn sec" id="aigcExport">Xuất JSON sidecar (events)</button></div>' +
    '<div class="note" id="aigcNote">Chưa tạo combo. Chọn số hit rồi bấm "Tạo combo" (cần rig đang mở — khuyên dùng rig mẫu walk_mixamo.glb; gắn kiếm trước để đo grip).</div>' +
    '<div id="aigcTimeline" style="font-size:12px"></div>' +
    '<div id="aigcEvents" style="font-size:12px;margin-top:6px"></div>' +
    '</div></details>';
  var after = host.querySelector('#aigtbox') || host.querySelector('#cs12box') || host.querySelector('#apbox');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  function needSc() { var sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; }
  function renderSeq() {
    var sel = $('aigcHits').value;
    var seq = $('aigcSeq');
    if (sel === 'custom') {
      var html = '<div class="note">Custom — chọn chuỗi đòn (tối đa 10):</div>';
      for (var i = 0; i < 5; i++) html += '<div class="row"><label>Đòn ' + (i + 1) + ': <select data-hit="' + i + '">' + moveOpts + '</select></label></div>';
      html += '<div class="row"><button class="btn sec" id="aigcMore">+ thêm đòn (tối đa 10)</button></div>';
      seq.innerHTML = html;
      var more = $('aigcMore');
      if (more) more.onclick = function () {
        var cur = seq.querySelectorAll('[data-hit]').length;
        if (cur >= 10) { status('Tối đa 10 đòn'); return; }
        var div = document.createElement('div');
        div.className = 'row';
        div.innerHTML = '<label>Đòn ' + (cur + 1) + ': <select data-hit="' + cur + '">' + moveOpts + '</select></label>';
        seq.insertBefore(div, more.parentNode);
      };
    } else {
      var pr = C.COMBO_PRESETS[sel];
      seq.innerHTML = '<div class="note">Preset: <b>' + A.esc(pr.label) + '</b> — ' + pr.moves.join(' → ') + '</div>';
    }
  }
  function seqMoves() {
    var sel = $('aigcHits').value;
    if (sel !== 'custom') return C.COMBO_PRESETS[sel].moves.slice();
    var out = [];
    var sels = $('aigcSeq').querySelectorAll('[data-hit]');
    for (var i = 0; i < sels.length; i++) out.push(sels[i].value);
    return out;
  }
  function renderCombo(c) {
    $('aigcNote').textContent = (c.presetLabel || c.id) + ' · ' + c.totalFrames + 'f · ' + c.totalDurationS + ' s · ' + c.events.length + ' events (' + c.eventTypes.length + ' type) · ' +
      (c.pass ? '✓ ĐẠT' : '✗ KHÔNG ĐẠT: ' + c.fails.join('; ')) + (c.warns.length ? ' · ⚠ ' + c.warns.join('; ') : '') +
      (c.grip && c.grip.maxSlipMm != null ? ' · grip kiếm trượt tối đa ' + c.grip.maxSlipMm + ' mm' : ' · grip kiếm: chưa đo (gắn kiếm trước)');
    var th = '<table style="width:100%;border-collapse:collapse"><tr><th style="text-align:left">#</th><th style="text-align:left">Đòn</th><th>Impact f</th><th>Key→đo</th><th>Tốc độ chi</th><th>Mũi kiếm</th><th>Sweep</th><th>Recovery nối sau</th></tr>';
    c.hits.forEach(function (h, i) {
      var rec = h.phases.nextTransition ? ('bridge f' + h.phases.nextTransition[0] + '–' + h.phases.nextTransition[1]) : (i === c.hits.length - 1 ? 'đòn cuối' : '—');
      th += '<tr><td>' + (i + 1) + '</td><td>' + A.esc(h.label) + ' <button class="btn sec" data-preview="' + i + '" style="padding:2px 6px">xem</button></td>' +
        '<td>' + h.impactGlobalF + ' (local ' + h.impactF + 'f)</td><td>' + h.keyHitF + 'f → ' + h.impactF + 'f (' + (h.impactFrameDelta >= 0 ? '+' : '') + h.impactFrameDelta + 'f)</td>' +
        '<td>' + (h.impactPose.limbSpeedMmS == null ? '—' : h.impactPose.limbSpeedMmS + ' mm/s') + '</td>' +
        '<td>' + (h.weapon ? (h.weapon.tipSpeedMmS == null ? '—' : h.weapon.tipSpeedMmS + ' mm/s') : '—') + '</td>' +
        '<td>' + (h.weapon ? fmtDeg(h.weapon.sweepDeg) : '—') + '</td><td>' + rec + '</td></tr>';
    });
    th += '</table>';
    var jn = '';
    if (c.junctions.length) {
      jn = '<div class="note">Mối nối đòn: ' + c.junctions.map(function (x) {
        return x.from + '→' + x.to + ' residual ' + fmtDeg(x.residualDeg) + ' / root ' + fmtMm(x.residualRootMm) + ' / pop ' + fmtDeg(x.junctionPopDeg) + ' ' + (x.pass ? '✓' : '✗');
      }).join(' · ') + '</div>';
    }
    $('aigcTimeline').innerHTML = th + jn;
    var ev = '<table style="width:100%;border-collapse:collapse"><tr><th style="text-align:left">Event track (metadata JSON — runtime game đọc JSON này, GLB không mang event)</th><th>Frame</th><th>Thời gian</th><th>Đòn</th></tr>';
    c.events.forEach(function (e) {
      ev += '<tr><td>' + e.type + (e.detail && e.detail.note ? ' — ' + A.esc(e.detail.note) : '') + '</td><td>' + e.frame + '</td><td>' + e.timeS + ' s</td><td>' + (e.hitIndex + 1) + '</td></tr>';
    });
    ev += '</table>';
    $('aigcEvents').innerHTML = ev;
    var previews = $('aigcTimeline').querySelectorAll('[data-preview]');
    for (var i = 0; i < previews.length; i++) previews[i].onclick = function () { previewHit(parseInt(this.getAttribute('data-preview'), 10)); };
  }
  function stopOneShotHook() {
    if (state.oneShotHook && Array.isArray(S.hooks)) { var i = S.hooks.indexOf(state.oneShotHook); if (i >= 0) S.hooks.splice(i, 1); }
    state.oneShotHook = null;
  }
  function previewHit(i) {
    var sc = needSc(); if (!sc || !state.last) return;
    var h = state.last.hits[i];
    if (!h) return;
    try {
      stopOneShotHook();
      var anim = h.clip;
      if (typeof A.setAnim === 'function') A.setAnim(anim); else S.anim = anim;
      S.frame = 0; S.playing = true;
      var bp = $('bPlay'); if (bp) bp.textContent = '❚❚';
      status('Đang xem đòn ' + (i + 1) + ': ' + h.label + ' (' + h.frames + 'f, impact local f' + h.impactF + ')');
    } catch (e) { log('AIGENCOMBO lỗi xem đòn:', e.message); status('Lỗi: ' + e.message); }
  }
  $('aigcHits').onchange = renderSeq;
  renderSeq();
  $('aigcBuild').onclick = function () {
    var sc = needSc(); if (!sc) return;
    try {
      if (!state.cache && window.BVHAPP.AIGENTRANSITION) state.cache = window.BVHAPP.AIGENTRANSITION.newCache();
      var moves = seqMoves();
      if (!moves.length) { status('Chọn ít nhất 1 đòn'); return; }
      var t0 = Date.now();
      var c = C.buildCombo(sc, moves, { cache: state.cache, footLock: $('aigcFootLock').checked, rootCorrection: $('aigcRootCorr').checked, name: 'combo_' + moves.length + 'hit' });
      if (!c.ok) { status('Lỗi: ' + (c.missing || []).join('; ')); return; }
      if ($('aigcHits').value !== 'custom') { c.presetId = $('aigcHits').value; c.presetLabel = C.COMBO_PRESETS[$('aigcHits').value].label; }
      state.last = c; state.lastAsm = c.anim;
      renderCombo(c);
      status('Đã tạo combo ' + moves.length + ' hit trong ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s' + (c.pass ? ' — ĐẠT' : ' — KHÔNG ĐẠT'));
      log('AIGENCOMBO: combo ' + moves.length + ' hit ' + c.totalFrames + 'f, events ' + c.events.length + ', pass=' + c.pass);
    } catch (e) { log('AIGENCOMBO lỗi tạo combo:', e.message); status('Lỗi: ' + e.message); }
  };
  $('aigcPlay').onclick = function () {
    var sc = needSc(); if (!sc || !state.lastAsm) { status('Tạo combo trước rồi mới phát'); return; }
    try {
      stopOneShotHook();
      var anim = state.lastAsm;
      if (typeof A.setAnim === 'function') A.setAnim(anim); else S.anim = anim;
      S.frame = 0; S.playing = true;
      var bp = $('bPlay'); if (bp) bp.textContent = '❚❚';
      status('Đang phát combo: ' + state.last.id + ' (' + anim.n + 'f)');
    } catch (e) { log('AIGENCOMBO lỗi phát combo:', e.message); status('Lỗi: ' + e.message); }
  };
  $('aigcExport').onclick = function () {
    if (!state.last) { status('Tạo combo trước rồi mới xuất JSON'); return; }
    try {
      var ex = C.exportComboJSON(state.last);
      if (!ex.ok) { status('Lỗi: ' + (ex.missing || []).join('; ')); return; }
      var blob = new Blob([ex.json], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = ex.file;
      document.body.appendChild(a); a.click(); a.remove();
      $('aigcNote').textContent = 'Đã xuất JSON sidecar ' + ex.file + ' (' + (ex.json.length / 1024).toFixed(1) + ' KB, ' + state.last.events.length + ' events). ' +
        'Runtime game phải đọc file này để chạy hitbox/combo window — GLB không mang event. Xem ghi chú trong file JSON.';
      status('Đã xuất JSON sidecar: ' + ex.file);
    } catch (e) { log('AIGENCOMBO lỗi xuất JSON:', e.message); status('Lỗi: ' + e.message); }
  };

  window.BVHAPP.AIGENCOMBOUI = { VERSION: C.VERSION, PANEL_SPEC: C.PANEL_SPEC,
    mountInfo: 'Panel #aigcbox trong pane #p-aigen (Đội 9; fallback #p-pose, sau #aigtbox nếu có). Global: window.BVHAPP.AIGENCOMBOUI. Tích hợp: thêm entry src/250_aigen_combo.js vào NEW_MODULES trong build-carong.py (sau 249), chạy python3 build-carong.py.' };
})();
