"use strict";
/* ===================================================================================
   159_clipset12.js — BỘ 12 CLIP VÕ HIỆP trên MỘT Master Character Rig (Đội 7)
   "12-Clip Wuxia Set" cho CaRong.html — vòng AI AutoPosing + Animation Editing.

   PHƯƠNG PHÁP SINH: PROCEDURAL (key-pose → IK Fix B → nội suy + crossfade).
   Dùng lại CASCADEUR.buildClip (98:1659), preset 98, retarget v2 (không cần ở
   đây vì 1 rig duy nhất), module 149 AutoPosing nếu có. Ghi rõ "procedural"
   trong UI + báo cáo — KHÔNG ghi mocap, KHÔNG ghi AI model thật.

   MASTER RIG (1 rig cho cả 12 clip): samples/walk_mixamo.glb — rig Mixamo,
   27 joints / 28 nodes, cao 1,825 m, 1 clip gốc "Mocap" 61f @30fps. Clip sinh
   ra ghi đè lên bản sao scene này (không sửa file mẫu). Rig mẫu KHÔNG có
   xương ngón (bàn tay mitten: chỉ LeftHand/RightHand + _End) nên hình tay
   chỉ ghi lịch + đo ảo (handFormMeasure), không bịa xương ngón — xem
   bakeHandSchedule(). Rig nào có xương ngón thì bakeHandSchedule() áp thật.

   KIẾM: prop kiếm dùng lại WEAPONS (74_weapons.js) — kiếm dựng bằng code
   (lưỡi thép + chuôi gỗ + chắn tay vàng, dài 0,45×H), gắn cứng vào tay phải
   (rigidTo = RightHand), đo trượt grip bằng WEAPONS.measureGripAll (FAIL
   nếu trượt > 2 mm). Kiếm KHÔNG nằm trong GLB xuất (GLB chỉ chứa rig deform
   + 12 clip đã bake); kiếm là prop runtime, gắn bằng attachSword().

   CLIP: FPS 30. Loop: Idle/Walk/Run/Sprint/Jump Loop. One-shot: Jump Start /
   Jump Land / Attack 01–03 / Hit React / Death. Root Motion bật/tắt được
   (applyRootMotionMode — clip gốc đi tại chỗ, xem ghi chú ở RIG.rootMotion).
   Foot Lock = đo + kẹp sàn + neo IK Fix B cho clip one-shot (lockFeetToClip
   force, neo cổ chân XZ tại đoạn tiếp xúc); clip loop locomotion không neo
   vì chân trụ dịch theo hông là đặc tính đi tại chỗ (xem lockFeetClip).

   TAY ĐỔI HÌNH TRONG ĐÒN (chuẩn tay thật — MCP 90°/PIP 100°/DIP 80°,
   DIP ≈ 0,67×PIP): mở khi vung → khép lúc tiếp xúc, chuyển hình 3–8 frame
   (mặc định 5, CASCADEUR.PARAMS.handTransitionFrames). Tay cầm kiếm giữ
   'fist' suốt đòn (nắm chuôi); tay trái đổi guard → rest_open → guard.

   NGƯỠNG (không nới ngưỡng cũ): loop ok theo TIMELINE.loopError
   (worstDeg < 2° và hipsMm < 10 mm); chìm sàn pass ≤ 5 mm; trượt khi đứng
   (stanceSlideMm) pass ≤ 20 mm (CASCADEUR PARAMS.slideWarnMm); pop fail
   > 60°/frame, warn > 25°/frame (rigclaude TH pop_warn/pop_fail).

   Không chạm DOM. Gắn window.BVHAPP.CLIPSET12 khi có. UI ở 160.
   =================================================================================== */
const CLIPSET12 = (() => {
  const has = n => typeof window !== 'undefined' ? !!window[n] : (typeof globalThis !== 'undefined' && !!globalThis[n]);
  const getG = n => (typeof window !== 'undefined' && window[n]) || (typeof globalThis !== 'undefined' ? globalThis[n] : undefined);
  const hasCZ = () => typeof CASCADEUR !== 'undefined';
  const hasTL = () => typeof TIMELINE !== 'undefined';
  const hasFL = () => typeof FOOTLOCK !== 'undefined';
  const hasWP = () => typeof WEAPONS !== 'undefined';
  const hasEX = () => typeof EXPORTX !== 'undefined';
  const hasGLTF = () => typeof GLTF !== 'undefined';
  const MM = 1000, mm = v => +(v * MM).toFixed(1), D2R = M.D2R, R2D = M.R2D;
  const clamp = M.clamp;

  const VERSION = '1.0-clipset12';
  const FPS = 30;
  const PROCEDURAL_NOTE = 'Bộ 12 clip võ hiệp — PROCEDURAL (key-pose → IK Fix B → nội suy + crossfade, dùng lại CASCADEUR.buildClip 98). KHÔNG phải mocap, KHÔNG phải AI model thật, KHÔNG gọi API nào.';
  const RIG = {
    file: 'samples/walk_mixamo.glb', name: 'walk_mixamo', kind: 'Mixamo',
    joints: 27, nodes: 28, heightM: 1.825,
    note: 'MỘT rig duy nhất cho cả 12 clip. Rig mẫu không có xương ngón (mitten) — hình tay chỉ ghi lịch + đo ảo. Clip đi tại chỗ (in-place): root-motion travel ≈ 0 mm trừ lunge ở đòn chém (~50 mm); bật/tắt Root Motion chỉ đổi phần dịch hông XZ này.',
  };

  /* ---------------- 8 preset mới (cùng định dạng CASCADEUR.PRESETS 98:1333) ----
     Đăng ký vào CASCADEUR.PRESETS lúc build (ensurePresets) để buildClip /
     applyPreset / groundPose dùng lại được — không sửa file 98. */
  const EXTRA_PRESETS = {
    sword_horiz_wind: { label: 'Kiếm — vung ngang sang phải', joints: { spine: [5, 30, 0], chest: [0, 20, 0], upperarm_R: [0, 45, -95], lowerarm_R: [-15, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [-10, 0, 0], lowerleg_L: [20, 0, 0], lowerleg_R: [15, 0, 0] }, hips: [0, -0.04, 0], hands: { L: 'guard', R: 'fist' }, note: 'Chuẩn bị chém ngang: thân xoắn phải, tay kiếm giang ngang vai phải.' },
    sword_horiz_hit: { label: 'Kiếm — chém ngang qua trái', joints: { spine: [8, -35, 0], chest: [0, -25, 0], upperarm_R: [0, -55, -75], lowerarm_R: [-10, 0, 0], upperarm_L: [15, -30, -50], lowerarm_L: [-50, 0, 0], upperleg_R: [-55, 0, 0], lowerleg_R: [60, 0, 0], upperleg_L: [25, 0, 0], lowerleg_L: [25, 0, 0], foot_L: [15, 0, 0] }, hips: [0, -0.22, 0.03], hands: { L: 'guard', R: 'fist' }, note: 'Chém ngang: tay kiếm quét qua trái, lunge chân phải.' },
    sword_vert_wind: { label: 'Kiếm — giơ cao chém dọc', joints: { spine: [-8, 0, 0], neck: [-10, 0, 0], upperarm_R: [0, 0, -155], lowerarm_R: [-25, 0, 0], upperarm_L: [10, -20, -55], lowerarm_L: [-60, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [25, 0, 0], lowerleg_R: [25, 0, 0] }, hips: [0, -0.05, 0], hands: { L: 'guard', R: 'fist' }, note: 'Chuẩn bị chém dọc: kiếm giơ cao quá đầu, thân hơi ngả sau.' },
    sword_vert_hit: { label: 'Kiếm — chém dọc xuống', joints: { spine: [18, 0, 0], chest: [10, 0, 0], upperarm_R: [0, 35, -55], lowerarm_R: [-8, 0, 0], upperarm_L: [-15, -20, -55], lowerarm_L: [-55, 0, 0], upperleg_R: [-60, 0, 0], lowerleg_R: [70, 0, 0], upperleg_L: [30, 0, 0], lowerleg_L: [25, 0, 0], foot_L: [15, 0, 0] }, hips: [0, -0.25, 0.04], hands: { L: 'guard', R: 'fist' }, note: 'Chém dọc: tay kiếm bổ xuống trước mặt, lunge chân phải.' },
    sword_spin_90: { label: 'Kiếm — xoay người 90°', joints: { hips: [0, 90, 0], spine: [5, 20, 0], chest: [0, 15, 0], upperarm_R: [0, 45, -95], lowerarm_R: [-15, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperleg_L: [-25, 0, 0], upperleg_R: [-20, 0, 0], lowerleg_L: [35, 0, 0], lowerleg_R: [30, 0, 0] }, hips: [0, 0.06, 0], hands: { L: 'guard', R: 'fist' }, airborne: true, note: 'Xoay NHẢY chém liên hoàn — bước 90°: hông +0,06 m, chân rời sàn lúc xoay (tránh kéo lê chân trên sàn khi hông xoay; lock chân chỉ áp lúc chạm đất). Hông xoay bằng joints.hips (buildClip nội suy slerp từng bước 90°, không quay ngược).' },
    sword_spin_180: { label: 'Kiếm — xoay người 180°', joints: { hips: [0, 180, 0], spine: [5, 20, 0], chest: [0, 15, 0], upperarm_R: [0, 45, -95], lowerarm_R: [-15, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperleg_L: [-25, 0, 0], upperleg_R: [-20, 0, 0], lowerleg_L: [35, 0, 0], lowerleg_R: [30, 0, 0] }, hips: [0, 0.06, 0], hands: { L: 'guard', R: 'fist' }, airborne: true, note: 'Xoay nhảy chém liên hoàn — bước 180°.' },
    sword_spin_270: { label: 'Kiếm — xoay người 270°', joints: { hips: [0, 270, 0], spine: [5, 20, 0], chest: [0, 15, 0], upperarm_R: [0, 45, -95], lowerarm_R: [-15, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperleg_L: [-25, 0, 0], upperleg_R: [-20, 0, 0], lowerleg_L: [35, 0, 0], lowerleg_R: [30, 0, 0] }, hips: [0, 0.06, 0], hands: { L: 'guard', R: 'fist' }, airborne: true, note: 'Xoay nhảy chém liên hoàn — bước 270° (key cuối 360° = về guard).' },
    jump_air_tuck: { label: 'Nhảy — trên không, co chân', joints: { upperarm_L: [0, 0, 140], upperarm_R: [0, 0, -140], upperleg_L: [-45, 0, 0], lowerleg_L: [75, 0, 0], upperleg_R: [-35, 0, 0], lowerleg_R: [85, 0, 0], foot_L: [-20, 0, 0], foot_R: [-20, 0, 0] }, hips: [0, 0.25, 0], hands: { L: 'rest_open', R: 'rest_open' }, airborne: true, note: 'Giữa Jump Loop: co gối sâu hơn jump_air để vòng lặp có nhịp.' },
    run_contact_L: { label: 'Chạy — chạm đất chân trái', joints: { spine: [12, 0, 0], upperarm_L: [-25, 0, -60], lowerarm_L: [-80, 0, 0], upperarm_R: [25, 0, 60], lowerarm_R: [-80, 0, 0], upperleg_L: [-35, 0, 0], lowerleg_L: [25, 0, 0], foot_L: [-10, 0, 0], upperleg_R: [30, 0, 0], lowerleg_R: [60, 0, 0], foot_R: [25, 0, 0] }, hips: [0, -0.03, 0], hands: { L: 'fist', R: 'fist' }, note: 'Chân trái chạm đất, chân phải đẩy sau (mũi chạm). BẮT BUỘC cho Run: preset run_mid của 98 bay cả 2 chân nên vòng chạy không bao giờ chạm đất (mắt cá thấp nhất 0,221 m, rigclaude X.ankle FAIL).' },
    sprint_contact_L: { label: 'Chạy nhanh — chạm đất chân trái', joints: { spine: [18, 0, 0], upperarm_L: [-35, 0, -55], lowerarm_L: [-90, 0, 0], upperarm_R: [35, 0, 55], lowerarm_R: [-90, 0, 0], upperleg_L: [-50, 0, 0], lowerleg_L: [30, 0, 0], foot_L: [-5, 0, 0], upperleg_R: [40, 0, 0], lowerleg_R: [80, 0, 0], foot_R: [30, 0, 0] }, hips: [0, -0.02, 0], hands: { L: 'fist', R: 'fist' }, note: 'Chân trái chạm đất, thân nghiêng 18°. BẮT BUỘC cho Sprint (lý do như run_contact_L; mắt cá thấp nhất cũ 0,268 m).' },
  };
  let presetsRegistered = false;
  function ensurePresets() {
    if (presetsRegistered) return { ok: true, count: Object.keys(EXTRA_PRESETS).length, already: true };
    if (!hasCZ()) return { ok: false, missing: ['thiếu CASCADEUR (98) — chưa đăng ký được preset mới'] };
    for (const [id, pr] of Object.entries(EXTRA_PRESETS)) CASCADEUR.PRESETS[id] = pr;
    presetsRegistered = true;
    return { ok: true, count: Object.keys(EXTRA_PRESETS).length, already: false };
  }

  /* ---------------- bảng 12 clip ----------------
     keys: [{preset, at, mirror?}] như MOTION_TYPES 98, hoặc [{pose:'idleA'|'idleB', at}]
     (pose tùy biến dựng bằng poseFromPreset). hands: lịch hình tay theo tỉ lệ
     thời gian (at 0..1) — tay cầm kiếm giữ 'fist', tay trái đổi hình trong đòn. */
  const CLIPS = [
    { id: 'idle', num: '01', label: 'Idle', vi: 'Đứng chờ — đứng thở, KHÔNG đứng tấn', kind: 'loop', durationS: 2.0,
      keys: [{ pose: 'idleA', at: 0 }, { pose: 'idleB', at: 0.5 }, { pose: 'idleA', at: 1 }],
      hands: { L: [{ form: 'rest_open', at: 0 }], R: [{ form: 'rest_open', at: 0 }] },
      note: 'Đứng thở: ngực phập phồng ±2° (idleB), tay buông tự nhiên, không hạ trọng tâm.' },
    { id: 'walk', num: '02', label: 'Walk', vi: 'Đi bộ', kind: 'loop', durationS: 1.0, motionType: 'walk',
      hands: { L: [{ form: 'rest_open', at: 0 }], R: [{ form: 'rest_open', at: 0 }] },
      note: 'Key-pose dùng lại MOTION_TYPES.walk của 98 (walk_contact_L → walk_passing → mirror).' },
    { id: 'run', num: '03', label: 'Run', vi: 'Chạy — chân tiếp đất chính xác', kind: 'loop', durationS: 0.8,
      keys: [{ preset: 'run_contact_L', at: 0 }, { preset: 'run_mid', at: 0.25 }, { preset: 'run_contact_L', at: 0.5, mirror: true }, { preset: 'run_mid', at: 0.75, mirror: true }, { preset: 'run_contact_L', at: 1 }],
      hands: { L: [{ form: 'fist', at: 0 }], R: [{ form: 'fist', at: 0 }] },
      note: 'Chạy có tiếp đất: run_contact_L (mới, 159) xen kẽ run_mid của 98. Bản MOTION_TYPES.run gốc chỉ có run_mid bay cả 2 chân nên chân không bao giờ chạm đất — không dùng.' },
    { id: 'sprint', num: '04', label: 'Sprint', vi: 'Chạy nhanh — nghiêng thân, tăng tốc', kind: 'loop', durationS: 0.7,
      keys: [{ preset: 'sprint_contact_L', at: 0 }, { preset: 'sprint_mid', at: 0.25 }, { preset: 'sprint_contact_L', at: 0.5, mirror: true }, { preset: 'sprint_mid', at: 0.75, mirror: true }, { preset: 'sprint_contact_L', at: 1 }],
      hands: { L: [{ form: 'fist', at: 0 }], R: [{ form: 'fist', at: 0 }] },
      note: 'Chạy nhanh có tiếp đất: sprint_contact_L (mới, 159) xen kẽ sprint_mid của 98, thân nghiêng 18°.' },
    { id: 'jump_start', num: '05', label: 'Jump Start', vi: 'Chuẩn bị + bật nhảy', kind: 'oneshot', durationS: 0.9,
      keys: [{ preset: 'idle_breath', at: 0 }, { preset: 'jump_crouch', at: 0.55 }, { preset: 'jump_air', at: 1 }],
      hands: { L: [{ form: 'fist', at: 0 }, { form: 'rest_open', at: 0.55 }], R: [{ form: 'fist', at: 0 }, { form: 'rest_open', at: 0.55 }] },
      note: 'Đứng → chùng gối (fist) → bật lên (tay mở khi rời đất). Kết thúc trên không, nối sang Jump Loop.' },
    { id: 'jump_loop', num: '06', label: 'Jump Loop', vi: 'Giữ tư thế trên không', kind: 'loop', durationS: 1.0,
      keys: [{ preset: 'jump_air', at: 0 }, { preset: 'jump_air_tuck', at: 0.5 }, { preset: 'jump_air', at: 1 }],
      hands: { L: [{ form: 'rest_open', at: 0 }], R: [{ form: 'rest_open', at: 0 }] },
      note: 'Trên không cả clip (airborne): chân không chạm sàn là đúng thiết kế, không đo chìm/trượt chân.' },
    { id: 'jump_land', num: '07', label: 'Jump Land', vi: 'Tiếp đất — hấp thụ lực', kind: 'oneshot', durationS: 0.9,
      keys: [{ preset: 'jump_air', at: 0 }, { preset: 'landing', at: 0.45 }, { preset: 'idle_breath', at: 1 }],
      hands: { L: [{ form: 'rest_open', at: 0 }], R: [{ form: 'rest_open', at: 0 }] },
      note: 'Trên không → tiếp đất gập gối sâu (landing, hông −0,34 m) → về đứng thở.' },
    { id: 'attack01', num: '08', label: 'Attack 01', vi: 'Chém ngang', kind: 'oneshot', durationS: 1.2,
      keys: [{ preset: 'guard', at: 0 }, { preset: 'sword_horiz_wind', at: 0.25 }, { preset: 'sword_horiz_hit', at: 0.5 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }, { form: 'rest_open', at: 0.25 }, { form: 'guard', at: 0.5 }], R: [{ form: 'fist', at: 0 }] },
      note: 'Chém ngang: thủ → vung phải (tay trái mở) → quét qua trái (tay trái khép lúc tiếp xúc) → thủ. Tay phải giữ fist (nắm chuôi kiếm).' },
    { id: 'attack02', num: '09', label: 'Attack 02', vi: 'Chém dọc', kind: 'oneshot', durationS: 1.2,
      keys: [{ preset: 'guard', at: 0 }, { preset: 'sword_vert_wind', at: 0.25 }, { preset: 'sword_vert_hit', at: 0.5 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }, { form: 'rest_open', at: 0.25 }, { form: 'guard', at: 0.5 }], R: [{ form: 'fist', at: 0 }] },
      note: 'Chém dọc: thủ → giơ kiếm cao (tay trái mở) → bổ xuống (tay trái khép lúc tiếp xúc) → thủ.' },
    { id: 'attack03', num: '10', label: 'Attack 03', vi: 'Xoay người chém liên hoàn', kind: 'oneshot', durationS: 2.0,
      keys: [{ preset: 'guard', at: 0 }, { preset: 'sword_horiz_wind', at: 0.15 }, { preset: 'sword_spin_90', at: 0.3 }, { preset: 'sword_spin_180', at: 0.45 }, { preset: 'sword_spin_270', at: 0.6 }, { preset: 'sword_horiz_hit', at: 0.75 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }], R: [{ form: 'fist', at: 0 }] },
      note: 'Xoay NHẢY 360° chém liên hoàn: hông xoay 0→90→180→270→360° (slerp từng bước 90°, không quay ngược), chân rời sàn lúc xoay (xoay nhảy — tránh kéo lê chân), tiếp đất vào thế chém ngang. Tay phải giữ fist.' },
    { id: 'hit', num: '11', label: 'Hit React', vi: 'Trúng đòn — giật lùi', kind: 'oneshot', durationS: 0.8,
      keys: [{ preset: 'guard', at: 0 }, { preset: 'hit_flinch', at: 0.35 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }], R: [{ form: 'guard', at: 0 }] },
      note: 'Key-pose dùng lại MOTION_TYPES.hit của 98 (guard → hit_flinch → guard).' },
    { id: 'death', num: '12', label: 'Death', vi: 'Ngã xuống — chết', kind: 'oneshot', durationS: 1.5, motionType: 'death',
      hands: { L: [{ form: 'rest_open', at: 0 }], R: [{ form: 'rest_open', at: 0 }] },
      note: 'Key-pose dùng lại MOTION_TYPES.death của 98 (hit_flinch → fall_pose → death_lie).' },
  ];
  const CLIP_IDS = CLIPS.map(c => c.id);
  const clipDef = id => CLIPS.find(c => c.id === id) || null;

  /* ---------------- pose tùy biến (Idle thở) ---------------- */
  function poseFromPreset(sc, presetId, tweak) {
    const p = POSE.fromRest(sc);
    const r = CASCADEUR.applyPreset(sc, p, presetId, {});
    if (!r.ok) return r;
    const R = SK.roles(sc);
    if (tweak && tweak.joints) for (const [role, d] of Object.entries(tweak.joints)) {
      const j = R[role]; if (j == null) continue;
      const cur = POSE.localEuler(p, j);
      POSE.setLocalEuler(p, j, [cur[0] + d[0], cur[1] + d[1], cur[2] + d[2]]);
    }
    if (tweak && tweak.hipsDy) { const h = R.hips; if (h != null && p.t[h]) p.t[h][1] += tweak.hipsDy; }
    return { ok: true, pose: p };
  }
  function idlePoses(sc) {
    const a = poseFromPreset(sc, 'idle_breath', null);
    if (!a.ok) return a;
    const b = poseFromPreset(sc, 'idle_breath', { joints: { chest: [2, 0, 0], spine: [1, 0, 0] }, hipsDy: 0.008 });
    if (!b.ok) return b;
    return { ok: true, idleA: a.pose, idleB: b.pose };
  }

  /* ---------------- sinh 1 clip ---------------- */
  function resolveKeys(sc, def) {
    if (def.motionType) {
      const mt = CASCADEUR.MOTION_TYPES.find(m => m.id === def.motionType);
      if (!mt) return { ok: false, missing: ['không có motion type 98: ' + def.motionType] };
      return { ok: true, keys: mt.keys, durationS: mt.durationS };
    }
    const keys = [];
    const ip = def.keys.some(k => k.pose) ? idlePoses(sc) : null;
    if (def.keys.some(k => k.pose) && !ip.ok) return ip;
    for (const k of def.keys) {
      if (k.pose) { const p = ip[k.pose]; if (!p) return { ok: false, missing: ['không có pose tùy biến: ' + k.pose] }; keys.push({ pose: p, at: k.at }); }
      else keys.push(k);
    }
    return { ok: true, keys, durationS: def.durationS };
  }
  function buildClipDef(sc, def, opts = {}) {
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    if (!hasCZ()) return { ok: false, missing: ['thiếu CASCADEUR (98)'] };
    const reg = ensurePresets();
    if (!reg.ok) return reg;
    const rk = resolveKeys(sc, def);
    if (!rk.ok) return rk;
    const name = 'CS12_' + def.num + '_' + def.label.replace(/\s+/g, '');
    const bc = CASCADEUR.buildClip(sc, rk.keys, { fps: FPS, durationS: rk.durationS, name, motionType: 'clipset12_' + def.id, loop: false });
    if (!bc.ok) return bc;
    const anim = bc.anim;
    anim.meta = Object.assign({}, anim.meta, { clipset12: def.id, clipNum: def.num, kind: def.kind, procedural: true,
      source: 'procedural — key-pose → IK Fix B → nội suy (CASCADEUR.buildClip 98), không phải mocap' });
    const hb = bakeHandSchedule(sc, anim, def);
    const fc = floorClampClip(sc, anim);
    const fl = lockFeetClip(sc, anim, def);
    const fr = lockFeetResidual(sc, anim, def);
    const mc = meshFloorClampClip(sc, anim);
    return { ok: true, def, anim, frames: bc.frames, fps: bc.fps, durationS: bc.durationS, handBake: hb, floorClamp: fc, footLock: fl, footLockResidual: fr, meshFloorClamp: mc };
  }
  function buildAll(sc, opts = {}) {
    const out = [];
    for (const def of CLIPS) { const r = buildClipDef(sc, def, opts); out.push(r); }
    const okN = out.filter(r => r.ok).length;
    return { ok: okN === CLIPS.length, built: okN, total: CLIPS.length, clips: out,
      missing: out.filter(r => !r.ok).flatMap(r => (r.missing || []).map(m => defLabel(r) + ': ' + m)) };
    function defLabel(r) { return r.def ? r.def.num + ' ' + r.def.label : '?'; }
  }

  /* ---------------- tay đổi hình trong đòn (Gap #3 của AUDIT: bake handMorph lên clip) ----
     Lịch tay: def.hands[side] = [{form, at}]. Chuyển hình 3–8 frame (mặc định 5,
     smoothstep) tại mỗi biên: áp form cũ blend (1−t) rồi form mới blend t trên
     cùng pose (áp từ tư thế nghỉ từng frame nên ≈ nội suy góc). Rig không có
     xương ngón → không áp khớp, chỉ ghi lịch + đo ảo (handFormMeasure) — không
     bịa xương. Trả lịch đã bake để UI + báo cáo đọc. */
  function bakeHandSchedule(sc, anim, def) {
    const n = anim.n, transF = 5;
    const seg = {};
    for (const side of ['L', 'R']) {
      const list = (def.hands && def.hands[side]) || [{ form: 'rest_open', at: 0 }];
      seg[side] = list.map(s => ({ form: s.form, f: Math.round((s.at || 0) * (n - 1)) })).sort((a, b) => a.f - b.f);
    }
    let fingerCount = 0;
    const fb = {};
    if (hasCZ() && CASCADEUR.fingerBones) for (const side of ['L', 'R']) { fb[side] = CASCADEUR.fingerBones(sc, side); fingerCount += Object.values(fb[side]).flat().length; }
    const virtual = {};
    if (hasCZ() && CASCADEUR.handFormMeasure) for (const side of ['L', 'R']) for (const s of seg[side]) if (!virtual[s.form]) virtual[s.form] = CASCADEUR.handFormMeasure(s.form);
    const schedule = { fingerBones: fingerCount, appliedFrames: 0, segments: seg, virtual, transitions: [] };
    if (!fingerCount) {
      schedule.note = 'Rig không có xương ngón (mitten) — hình tay chỉ ghi lịch + đo ảo, không áp khớp. Tay cầm kiếm vẫn đúng lịch (fist).';
      anim.meta = anim.meta || {}; anim.meta.handSchedule = schedule;
      return { ok: true, applied: false, fingerBones: 0, note: schedule.note };
    }
    // có xương ngón: áp từng frame
    for (const side of ['L', 'R']) {
      const list = seg[side];
      for (let k = 0; k < n; k++) {
        let cur = list[0], prev = null, boundary = null;
        for (let i = 0; i < list.length; i++) if (list[i].f <= k) { cur = list[i]; prev = i > 0 ? list[i - 1] : null; boundary = i > 0 ? list[i].f : null; }
        if (!cur) continue;
        const p = POSE.sample(sc, anim, k);
        if (prev && boundary != null && k - boundary < transF) {
          const t = M.smooth01((k - boundary + 1) / transF);
          CASCADEUR.applyHandForm(p, sc, side, prev.form, 1 - t);
          CASCADEUR.applyHandForm(p, sc, side, cur.form, t);
          schedule.transitions.push({ side, frame: k, from: prev.form, to: cur.form, t: +t.toFixed(2) });
        } else CASCADEUR.applyHandForm(p, sc, side, cur.form, 1);
        POSE.writeFrame(anim, k, p, sc.joints);
        schedule.appliedFrames++;
      }
    }
    anim.meta = anim.meta || {}; anim.meta.handSchedule = schedule;
    return { ok: true, applied: true, fingerBones: fingerCount, frames: schedule.appliedFrames };
  }

  /* ---------------- khóa chân trụ (IK Fix B) cho clip one-shot ----------------
     Chân trụ phải đứng yên khi chuyển thế (chùng gối, lunge, giật lùi, ngã):
     preset FK thuần làm cổ chân dịch XZ khi gối gập/duỗi (đo thật: Jump Land
     trượt-đứng 102 mm, Hit React 121 mm). Sửa bằng CASCADEUR.lockFeetToClip
     (98:353, IK Fix B): tìm đoạn tiếp xúc (đế < 5 mm + tốc độ < 0,5 m/s,
     ≥ 3 frame), neo cổ chân XZ tại trung vị 3 frame đầu đoạn, IK đưa chân
     về neo (giữ hướng bàn chân, không chìm sàn). CHỈ áp cho clip one-shot:
     clip loop locomotion (Walk/Run/Sprint) đi tại chỗ — chân trụ dịch theo
     hông là đặc tính (xem ghi chú ở measureClip), và chúng đã ĐẠT trượt-đứng
     ≤ 20 mm nên không neo. */
  function lockFeetClip(sc, anim, def) {
    if (!hasCZ() || !CASCADEUR.lockFeetToClip) return { ok: false, missing: ['thiếu CASCADEUR.lockFeetToClip (98)'] };
    if (def.kind !== 'oneshot') return { ok: true, applied: false, note: 'clip loop — không neo (chân trụ dịch theo hông là đặc tính đi tại chỗ)' };
    const before = CASCADEUR.footMetrics ? CASCADEUR.footMetrics(sc, anim) : null;
    const r = CASCADEUR.lockFeetToClip(sc, anim, { force: true });
    const after = CASCADEUR.footMetrics ? CASCADEUR.footMetrics(sc, anim) : null;
    return { ok: !!r.ok, applied: true, force: true, framesLocked: r.framesLocked || 0, appliedFrames: r.applied || 0,
      note: r.note || '', before, after };
  }

  /* ---------------- kẹp sàn: đế/mũi không được chìm dưới sàn ----------------
     Mỗi frame: đo đế thấp nhất (cổ chân − ankleH, mũi thô); nếu < sàn thì
     nâng hông Y đúng phần chìm. Chỉ sửa Y hông, không sửa góc khớp. */
  /* ---------------- khóa chân dư: đoạn tiếp xúc chậm ngắn (< 3 frame) ----------------
     lockFeetToClip (98) chỉ neo đoạn tiếp xúc ≥ 3 frame. Đo thật còn sót:
     Attack 02 trượt 21,2 mm tích ở f35–36 (đoạn 2 frame cuối clip), Death
     26,5 mm ở f12–14 (đoạn 3 frame nhưng tốc độ làm mượt ở biên ≥ 0,5 m/s
     nên run bị cắt). Pass này neo MỌI đoạn tiếp xúc chậm theo đúng luật
     footMetrics (cặp frame k−1→k đều tiếp xúc + tốc độ từng frame < 0,5 m/s,
     kể cả 1–2 frame) về neo = cổ chân ở frame ngay trước đoạn (chân vừa đặt
     xuống) bằng IK Fix B, giữ hướng bàn chân. Đoạn đã neo ở pass 1 có cùng
     neo nên pass này là no-op với chúng; đoạn chân đang bay hoặc đang bước
     nhanh (> 0,5 m/s) không bị chạm. CHỈ clip one-shot (như pass 1). */
  function lockFeetResidual(sc, anim, def) {
    if (!hasCZ() || !CASCADEUR.solveTwoBoneFixB) return { ok: false, missing: ['thiếu CASCADEUR.solveTwoBoneFixB (98)'] };
    if (def.kind !== 'oneshot') return { ok: true, applied: false, note: 'clip loop — không neo' };
    const R = SK.roles(sc), n = anim.n, fps = anim.fps || FPS, H = SK.height(sc).h || 1.7;
    if (R.hips == null || R.foot_L == null) return { ok: false, missing: ['thiếu hông/chân'] };
    const fy = floorYOf(sc), W0 = SK.worldRest(sc), ankleH = {};
    for (const s of ['L', 'R']) { const f = R['foot_' + s]; if (f != null) ankleH[s] = Math.max(0, M.m4pos(W0[f])[1] - fy); }
    const ankle = { L: [], R: [] }, sole = { L: [], R: [] }, toeH = { L: [], R: [] };
    for (let k = 0; k < n; k++) {
      const W = SK.worldAt(sc, anim, k);
      for (const s of ['L', 'R']) {
        const a = M.m4pos(W[R['foot_' + s]]); ankle[s].push(a);
        sole[s].push(a[1] - (ankleH[s] || 0) - fy);
        const tj = R['toe_' + s]; toeH[s].push(tj != null ? M.m4pos(W[tj])[1] - fy : Infinity);
      }
    }
    const contact = { L: [], R: [] };
    // Quy tắc KHỚP footMetrics (98:259): cặp frame (k−1→k) được tính trượt khi
    // cả 2 frame đều tiếp xúc (đế < 0,005×H hoặc mũi < 0,005×H) VÀ tốc độ cổ
    // chân từng frame < 0,5 m/s. Pass 1 (detectContactAnchors) dùng tốc độ
    // làm mượt 2 frame nên bỏ sót đúng những frame này (Death f12–14).
    const inContact = (s, k) => sole[s][k] < 0.005 * H || toeH[s][k] < 0.005 * H;
    for (const s of ['L', 'R']) for (let k = 0; k < n; k++) {
      if (k === 0) { contact[s].push(false); continue; }
      const sp = Math.hypot(ankle[s][k][0] - ankle[s][k - 1][0], ankle[s][k][2] - ankle[s][k - 1][2]) * fps;
      contact[s].push(inContact(s, k) && inContact(s, k - 1) && sp < 0.5);
    }
    const pole = POSE.frontOf ? POSE.frontOf(sc) : [0, 0, 1];
    let framesLocked = 0, applied = 0;
    const before = CASCADEUR.footMetrics ? CASCADEUR.footMetrics(sc, anim) : null;
    for (const s of ['L', 'R']) {
      let k = 1;
      while (k < n) {
        if (!contact[s][k]) { k++; continue; }
        let j = k; while (j < n && contact[s][j]) j++;
        // neo = cổ chân ở frame NGAY TRƯỚC đoạn (chân vừa đặt xuống) — pin
        // cả đoạn về đó thì trượt trong đoạn về 0, kể cả bước biên.
        const anchor = [ankle[s][k - 1][0], ankle[s][k - 1][2]];
        for (let q = k; q < j; q++) {
          const p = POSE.sample(sc, anim, q); p.sc = sc;
          const W = POSE.world(p), curA = M.m4pos(W[R['foot_' + s]]);
          const T = [anchor[0], Math.max(curA[1], fy + (ankleH[s] || 0)), anchor[1]];
          const r = CASCADEUR.solveTwoBoneFixB(p, R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s], T, pole, { keepEnd: true });
          if (r.ok) { POSE.writeFrame(anim, q, p); applied++; }
          framesLocked++;
        }
        k = j;
      }
    }
    const after = CASCADEUR.footMetrics ? CASCADEUR.footMetrics(sc, anim) : null;
    return { ok: true, applied: true, framesLocked, appliedFrames: applied,
      beforeStanceMm: before ? before.stanceSlideMm : null, afterStanceMm: after ? after.stanceSlideMm : null,
      note: 'neo dư ' + applied + '/' + framesLocked + ' frame tiếp xúc chậm' };
  }

  function floorYOf(sc) {
    let fy = 0;
    try { if (hasFL()) { const f = FOOTLOCK.floorHeight(sc); if (f.ok) fy = f.floorY; } } catch (e) {}
    return fy;
  }
  function soleMinMax(sc, anim) {
    const R = SK.roles(sc), n = anim.n, fy = floorYOf(sc);
    const W0 = SK.worldRest(sc), ankleH = {};
    for (const s of ['L', 'R']) { const f = R['foot_' + s]; if (f != null) ankleH[s] = Math.max(0, M.m4pos(W0[f])[1] - fy); }
    let minSole = Infinity, maxSole = -Infinity, minFrame = -1;
    for (let k = 0; k < n; k++) {
      const W = SK.worldAt(sc, anim, k);
      for (const s of ['L', 'R']) {
        const f = R['foot_' + s]; if (f == null) continue;
        const sole = M.m4pos(W[f])[1] - (ankleH[s] || 0) - fy;
        const tj = R['toe_' + s]; const toe = tj != null ? M.m4pos(W[tj])[1] - fy : Infinity;
        const m = Math.min(sole, toe);
        if (m < minSole) { minSole = m; minFrame = k; }
        if (sole > maxSole) maxSole = sole;
      }
    }
    return { minSoleMm: mm(minSole), maxSoleMm: mm(maxSole), minFrame, floorYMm: mm(fy) };
  }
  function floorClampClip(sc, anim) {
    const R = SK.roles(sc);
    if (R.hips == null || R.foot_L == null) return { ok: false, missing: ['thiếu hông/chân'] };
    const before = soleMinMax(sc, anim);
    if (before.minSoleMm >= -0.5) return { ok: true, applied: false, beforeMinMm: before.minSoleMm, maxShiftMm: 0, framesTouched: 0 };
    let maxShift = 0, touched = 0;
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      const W = POSE.world(p), W0 = SK.worldRest(sc), fy = floorYOf(sc);
      let minSole = Infinity;
      for (const s of ['L', 'R']) {
        const f = R['foot_' + s]; if (f == null) continue;
        const ankleH = Math.max(0, M.m4pos(W0[f])[1] - fy);
        const sole = M.m4pos(W[f])[1] - ankleH - fy;
        const tj = R['toe_' + s]; const toe = tj != null ? M.m4pos(W[tj])[1] - fy : Infinity;
        minSole = Math.min(minSole, sole, toe);
      }
      if (minSole < -0.0005) { const sh = -minSole; p.t[R.hips][1] += sh; maxShift = Math.max(maxShift, sh * MM); touched++; POSE.writeFrame(anim, k, p, sc.joints); }
    }
    const after = soleMinMax(sc, anim);
    return { ok: true, applied: true, beforeMinMm: before.minSoleMm, afterMinMm: after.minSoleMm, maxShiftMm: +maxShift.toFixed(1), framesTouched: touched };
  }

  /* ---------------- kẹp sàn MESH-LEVEL: mũi giày không được chìm dưới sàn ----
     Thước khớp (cổ chân + khớp ngón) KHÔNG thấy lỗi này: bàn chân xoay quanh
     cổ chân (foot X ±15–35°) làm mũi giày chúi xuống sàn trong khi cổ chân
     vẫn ở đúng cao độ — đo thật: Attack 01/02/03 chìm −85 mm, Walk gốc của
     98 chìm −73 mm (rigclaude L.toe_sink FAIL). Sửa: mỗi frame, đo đỉnh mesh
     thấp nhất của từng bàn chân (đỉnh có weight trội ở foot/toe); nếu < sàn
     thì xoay khớp bàn chân quanh trục pitch (trục X cục bộ trong world,
     từng bước 2°, tối đa 60°) cho tới khi mũi giày về sàn. Chỉ xoay khớp
     bàn chân (cổ chân không dời → không phá foot-lock), chỉ frame nào chìm.
     Scene không có mesh thì bỏ qua (trả missing, không FAIL oan).
     FIX POP 2026-12-06 (đo thật — probe-theta2/probe-f18): mũi giày dài
     ~242 mm (gót→mũi, đỉnh v1166 weight 1.0 LeftToeBase) nên khi bàn chân
     chúi gần thẳng đứng, xoay ±2° đều chỉ nâng mũi ~0,1–0,2 mm — phép thử
     hướng ±2° chọn dấu theo nhiễu số (f17 −48° → f18 +60° → f19 −50°),
     gây pop 107–110°/frame ở Walk/Attack01–03. Sửa: đo θ từng frame rồi
     ÉP CÙNG DẤU trong mỗi đoạn chìm liên tục (bỏ phiếu đa số theo số frame,
     hòa thì theo |θ| lớn nhất; clip loop thì đoạn đầu + cuối là một đoạn
     vòng tròn để khớp mối nối), giữ nguyên |θ| (cả 2 dấu đều nâng được mũi
     khi mũi đang chúi thẳng đứng), rồi mới áp một lần. Frame nào sau khi
     ép dấu vẫn chìm < −5 mm thì hoàn lại θ gốc của chính frame đó. */
  function footMeshVerts(sc) {
    const R = SK.roles(sc);
    const out = { L: [], R: [] };
    sc.meshes.forEach((m, mi) => {
      for (let v = 0; v < m.pos.length / 3; v++) {
        let bj = -1, bw = 0;
        for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > bw) { bw = w; bj = m.jnt[v * 4 + c]; } }
        if (bj === R.foot_L || bj === R.toe_L) out.L.push([mi, v]);
        else if (bj === R.foot_R || bj === R.toe_R) out.R.push([mi, v]);
      }
    });
    return out;
  }
  function meshFootMinY(sc, p, verts) {
    const W = POSE.world(p);
    const Pk = sc.meshes.map(m => SK.skinPositions(sc, m, W));
    const res = {};
    for (const s of ['L', 'R']) {
      let minY = Infinity;
      for (const pair of verts[s]) { const y = Pk[pair[0]][pair[1] * 3 + 1]; if (y < minY) minY = y; }
      res[s] = minY;
    }
    return res;
  }
  function meshMinOfClip(sc, anim) {
    if (!sc.meshes || !sc.meshes.length) return null;
    const verts = footMeshVerts(sc);
    if (!verts.L.length && !verts.R.length) return null;
    const fy = floorYOf(sc);
    let minY = Infinity;
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      const r = meshFootMinY(sc, p, verts);
      minY = Math.min(minY, r.L, r.R);
    }
    return +((minY - fy) * MM).toFixed(1);
  }
  function meshFloorClampClip(sc, anim, opts = {}) {
    if (!sc.meshes || !sc.meshes.length) return { ok: false, applied: false, missing: ['scene không có mesh — bỏ qua kẹp sàn mesh-level'] };
    const R = SK.roles(sc);
    if (R.foot_L == null || R.foot_R == null) return { ok: false, applied: false, missing: ['thiếu chân'] };
    const verts = footMeshVerts(sc);
    if (!verts.L.length && !verts.R.length) return { ok: false, applied: false, missing: ['không tìm được đỉnh mesh thuộc bàn chân'] };
    const fy = floorYOf(sc);
    const beforeMinMm = meshMinOfClip(sc, anim);
    const isLoop = opts.loop != null ? !!opts.loop : (anim.meta && anim.meta.kind === 'loop');
    const n = anim.n;
    // PASS 1 — đo θ có dấu (độ) từng frame/chân trên bản sao, chưa viết vào anim.
    const theta = { L: new Array(n).fill(0), R: new Array(n).fill(0) };
    let maxCorrDeg = 0, totalIter = 0;
    for (let k = 0; k < n; k++) {
      const p = POSE.sample(sc, anim, k);
      for (const s of ['L', 'R']) {
        const fj = R['foot_' + s];
        if (fj == null || !verts[s].length) continue;
        let minY = meshFootMinY(sc, p, verts)[s];
        if (minY >= fy - 0.0005) continue;
        const W0 = POSE.world(p);
        const axis = M.m4dir(W0[fj], [1, 0, 0]); // trục pitch = X cục bộ bàn chân trong world
        const pTest = POSE.clone(p);
        POSE.rotateWorld(pTest, fj, axis, 2 * D2R);
        const dir = meshFootMinY(sc, pTest, verts)[s] > minY ? 1 : -1;
        const pWork = POSE.clone(p);
        let deg = 0;
        for (let it = 0; it < 30; it++) {
          minY = meshFootMinY(sc, pWork, verts)[s];
          if (minY >= fy - 0.0005) break;
          POSE.rotateWorld(pWork, fj, axis, dir * 2 * D2R);
          deg += 2; totalIter++;
        }
        if (deg > 0) { theta[s][k] = dir * deg; maxCorrDeg = Math.max(maxCorrDeg, deg); }
      }
    }
    const thetaOrig = { L: theta.L.slice(), R: theta.R.slice() };
    // PASS 2 — ép cùng dấu trong mỗi đoạn chìm liên tục (bỏ phiếu đa số;
    // clip loop: đoạn đầu + cuối gộp thành một đoạn vòng tròn).
    let signFlips = 0;
    for (const s of ['L', 'R']) {
      const th = theta[s];
      const runs = [];
      let k = 0;
      while (k < n) {
        if (!th[k]) { k++; continue; }
        let j = k; while (j < n && th[j]) j++;
        runs.push([k, j]); k = j;
      }
      if (isLoop && runs.length > 1 && th[0] && th[n - 1]) {
        const first = runs.shift(), last = runs.pop();
        runs.push([last[0], first[1] + n]); // đoạn vòng: chỉ số >= n nghĩa là chỉ số − n
      }
      for (const [a, b] of runs) {
        let posN = 0, negN = 0, posMag = 0, negMag = 0;
        for (let q = a; q < b; q++) { const v = th[q % n]; if (v > 0) { posN++; posMag += v; } else if (v < 0) { negN++; negMag += -v; } }
        const sign = (posN > negN || (posN === negN && posMag >= negMag)) ? 1 : -1;
        for (let q = a; q < b; q++) { const idx = q % n; if (th[idx] && Math.sign(th[idx]) !== sign) { th[idx] = -th[idx]; signFlips++; } }
      }
    }
    // PASS 3 — áp θ (một lần xoay quanh đúng trục đã đo, tương đương 30 bước 2°).
    let framesTouched = 0;
    for (let k = 0; k < n; k++) {
      const p = POSE.sample(sc, anim, k);
      let touched = false;
      for (const s of ['L', 'R']) {
        const fj = R['foot_' + s];
        if (fj == null || !theta[s][k]) continue;
        const W0 = POSE.world(p);
        const axis = M.m4dir(W0[fj], [1, 0, 0]);
        POSE.rotateWorld(p, fj, axis, theta[s][k] * D2R);
        touched = true;
      }
      if (touched) { framesTouched++; POSE.writeFrame(anim, k, p, sc.joints); }
    }
    // PASS 4 — kiểm từng frame: frame nào ép dấu xong vẫn chìm < −5 mm thì
    // hoàn lại θ gốc của chính frame đó (xoay bù quanh cùng trục).
    let framesRestored = 0;
    for (let k = 0; k < n; k++) {
      const p = POSE.sample(sc, anim, k);
      const r = meshFootMinY(sc, p, verts);
      let touched = false;
      for (const s of ['L', 'R']) {
        const fj = R['foot_' + s];
        if (fj == null || r[s] >= fy - 0.005 || theta[s][k] === thetaOrig[s][k]) continue;
        const W0 = POSE.world(p);
        const axis = M.m4dir(W0[fj], [1, 0, 0]);
        POSE.rotateWorld(p, fj, axis, (thetaOrig[s][k] - theta[s][k]) * D2R);
        touched = true; framesRestored++;
      }
      if (touched) POSE.writeFrame(anim, k, p, sc.joints);
    }
    const afterMinMm = meshMinOfClip(sc, anim);
    let thetaMaxDeltaDeg = 0;
    for (const s of ['L', 'R']) for (let k = 1; k < n; k++) thetaMaxDeltaDeg = Math.max(thetaMaxDeltaDeg, Math.abs(theta[s][k] - theta[s][k - 1]));
    return { ok: true, applied: true, beforeMinMm, afterMinMm, maxCorrDeg, framesTouched, totalIter,
      signFlips, framesRestored, thetaMaxDeltaDeg: +thetaMaxDeltaDeg.toFixed(1) };
  }

  /* ---------------- root motion ---------------- */
  function rootMotionOf(sc, anim) {
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['thiếu hông'] };
    let travel = 0, path = 0, yMin = Infinity, yMax = -Infinity, prev = null;
    for (let k = 0; k < anim.n; k++) {
      const W = SK.worldAt(sc, anim, k), hp = M.m4pos(W[R.hips]);
      const xz = [hp[0], hp[2]];
      travel = Math.max(travel, Math.hypot(xz[0] - M.m4pos(SK.worldAt(sc, anim, 0)[R.hips])[0], xz[1] - M.m4pos(SK.worldAt(sc, anim, 0)[R.hips])[2]));
      if (prev) path += Math.hypot(xz[0] - prev[0], xz[1] - prev[1]);
      prev = xz; yMin = Math.min(yMin, hp[1]); yMax = Math.max(yMax, hp[1]);
    }
    return { ok: true, travelXZMm: +mm(travel).toFixed(1), pathMm: +mm(path).toFixed(1), hipsYMinMm: +mm(yMin).toFixed(1), hipsYMaxMm: +mm(yMax).toFixed(1) };
  }
  function cloneAnim(a) {
    const tracks = new Map();
    for (const [j, tr] of a.tracks) tracks.set(j, { r: tr.r ? tr.r.slice() : undefined, t: tr.t ? tr.t.slice() : undefined });
    return { name: a.name, fps: a.fps, n: a.n, tracks, meta: a.meta ? JSON.parse(JSON.stringify(a.meta)) : undefined };
  }
  /* Root Motion BẬT = giữ nguyên hông XZ; TẮT = khóa hông XZ về frame 0 (giữ Y). */
  function applyRootMotionMode(sc, anim, on) {
    const out = cloneAnim(anim);
    if (on) return { ok: true, anim: out, mode: 'on', travelXZMm: rootMotionOf(sc, out).travelXZMm };
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['thiếu hông'] };
    const tr = out.tracks.get(R.hips);
    if (tr && tr.t) { const x0 = tr.t[0], z0 = tr.t[2]; for (let k = 0; k < out.n; k++) { tr.t[k * 3] = x0; tr.t[k * 3 + 2] = z0; } }
    return { ok: true, anim: out, mode: 'off', travelXZMm: 0 };
  }

  /* ---------------- đo 1 clip ---------------- */
  function loopErrorOf(sc, anim) {
    if (hasTL() && TIMELINE.loopError) { const e = TIMELINE.loopError(sc, anim); if (e) return { worstDeg: +e.worstDeg.toFixed(2), hipsMm: +(e.hipsMm == null ? 0 : e.hipsMm).toFixed(1), worstJoint: e.worstJoint || null, ok: !!e.ok }; }
    const p0 = POSE.sample(sc, anim, 0), p1 = POSE.sample(sc, anim, anim.n - 1);
    let worst = 0, wj = null;
    for (const j of sc.joints) { const d = M.qangle(p0.r[j], p1.r[j]) * R2D; if (d > worst) { worst = d; wj = sc.nodes[j].name; } }
    const R = SK.roles(sc); let hipsMm = 0;
    if (R.hips != null) { const W0 = SK.worldAt(sc, anim, 0), W1 = SK.worldAt(sc, anim, anim.n - 1); hipsMm = M.dist(M.m4pos(W0[R.hips]), M.m4pos(W1[R.hips])) * MM; }
    return { worstDeg: +worst.toFixed(2), hipsMm: +hipsMm.toFixed(1), worstJoint: wj, ok: worst < 2 && hipsMm < 10 };
  }
  function popOf(sc, anim) {
    let mx = 0, mf = -1, mj = null;
    let prev = POSE.sample(sc, anim, 0);
    for (let k = 1; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      for (const j of sc.joints) { const d = M.qangle(prev.r[j], p.r[j]) * R2D; if (d > mx) { mx = d; mf = k; mj = sc.nodes[j].name; } }
      prev = p;
    }
    return { maxPopDeg: +mx.toFixed(2), popFrame: mf, popJoint: mj };
  }
  function measureClip(sc, built, opts = {}) {
    const def = built.def, anim = built.anim;
    const m = { id: def.id, num: def.num, label: def.label, vi: def.vi, kind: def.kind,
      frames: anim.n, fps: anim.fps, durationS: +((anim.n - 1) / anim.fps).toFixed(2) };
    // loop: đo TRƯỚC khi khép vòng (clip vừa build chưa makeLoop) rồi khép + đo sau
    if (def.kind === 'loop') {
      const before = loopErrorOf(sc, anim);
      let after = null, blend = 0;
      if (hasTL() && TIMELINE.makeLoop) { const r = TIMELINE.makeLoop(sc, anim, Math.round(0.25 * FPS)); after = loopErrorOf(sc, anim); blend = r.blend; }
      else if (hasCZ() && CASCADEUR.loopClip) { const r = CASCADEUR.loopClip(sc, anim, {}); if (r.ok) { after = { worstDeg: r.loopErrDeg, hipsMm: null, worstJoint: r.loopJoint || null, ok: r.loopErrDeg < 2 }; blend = 8; } }
      m.loopBefore = before; m.loopAfter = after; m.loopBlendFrames = blend;
      m.loopError = after || before;
    } else m.loopError = null;
    // chân: trượt + chìm (CASCADEUR.footMetrics 98:259)
    if (hasCZ() && CASCADEUR.footMetrics) m.foot = CASCADEUR.footMetrics(sc, anim);
    else m.foot = null;
    const sm = soleMinMax(sc, anim);
    m.soleMinMm = sm.minSoleMm; m.soleMaxMm = sm.maxSoleMm; m.soleMinFrame = sm.minFrame;
    m.root = rootMotionOf(sc, anim);
    const pop = popOf(sc, anim); m.popMaxDeg = pop.maxPopDeg; m.popFrame = pop.popFrame; m.popJoint = pop.popJoint;
    m.floorClamp = built.floorClamp || null;
    m.footLock = built.footLock || null;
    m.footLockResidual = built.footLockResidual || null;
    m.meshFloorClamp = built.meshFloorClamp || null;
    m.meshMinMm = built.meshFloorClamp && built.meshFloorClamp.afterMinMm != null ? built.meshFloorClamp.afterMinMm : null;
    if (built.footLock && built.footLock.before) m.footBeforeLock = built.footLock.before;
    m.handBake = built.handBake || null;
    // đạt/không — ngưỡng cũ, không nới
    const fails = [], warns = [];
    if (def.kind === 'loop') {
      const le = m.loopAfter || m.loopBefore;
      if (!le.ok) fails.push('loop ' + le.worstDeg + '°/' + le.hipsMm + ' mm vượt 2°/10 mm');
    }
    if (m.foot) {
      if (m.foot.maxSinkMm > 5) fails.push('chìm sàn ' + m.foot.maxSinkMm + ' mm > 5 mm');
      if (m.foot.stanceSlideMm > 20) fails.push('trượt khi đứng ' + m.foot.stanceSlideMm + ' mm > 20 mm');
    }
    if (m.meshMinMm != null && m.meshMinMm < -5) fails.push('chìm mesh-level ' + m.meshMinMm + ' mm < −5 mm');
    else if (m.meshMinMm != null && m.meshMinMm < -1) warns.push('chìm mesh-level ' + m.meshMinMm + ' mm (warn < −1 mm)');
    if (m.popMaxDeg > 60) fails.push('pop ' + m.popMaxDeg + '°/frame > 60°');
    else if (m.popMaxDeg > 25) warns.push('pop ' + m.popMaxDeg + '°/frame > 25° (warn)');
    if (def.kind === 'loop' && m.foot && m.foot.maxSlideMm > 100) warns.push('trượt tiếp xúc tổng ' + m.foot.maxSlideMm + ' mm — clip đi tại chỗ nên chân trụ dịch theo hông là đặc tính, xem stanceSlide');
    m.pass = fails.length === 0; m.fails = fails; m.warns = warns;
    return m;
  }
  function measureAll(sc, builtSet) {
    return builtSet.clips.filter(r => r.ok).map(r => measureClip(sc, r));
  }

  /* ---------------- kiếm (prop dùng lại WEAPONS 74) ---------------- */
  const SWORD = { type: 'sword', label: 'Kiếm', lenRatio: 0.45, gripRatio: 0.035, hand: 'R', handPreset: 'sword',
    note: 'Prop kiếm dựng bằng code (WEAPONS 74: lưỡi thép + chuôi gỗ + chắn tay vàng, dài 0,45×H ≈ 0,82 m trên rig 1,825 m), gắn cứng vào tay phải (rigidTo = RightHand). Không có sẵn model kiếm nhập riêng — muốn đẹp hơn thì import GLB/FBX kiếm qua WEAPONS.importWeapon.' };
  function attachSword(sc, opts = {}) {
    if (!hasWP()) return { ok: false, missing: ['thiếu WEAPONS (74) — chưa gắn được kiếm'] };
    const r = WEAPONS.attach(sc, 'sword', Object.assign({ addBone: false }, opts));
    if (!r.ok) return r;
    return Object.assign({}, r, { prop: SWORD, note: 'Kiếm đã gắn vào tay phải (runtime prop — không nằm trong GLB xuất).' });
  }
  function measureSwordGrip(sc, anim) {
    if (!hasWP()) return { ok: false, missing: ['thiếu WEAPONS (74)'] };
    return WEAPONS.measureGripAll(sc, anim, {});
  }

  /* ---------------- xuất GLB 12 clip (chỉ deform bones + animation đã bake) ---------------- */
  function exportClipsetGLB(sc, anims, opts = {}) {
    if (!hasEX()) return { ok: false, missing: ['thiếu EXPORTX (109)'] };
    const list = (anims || []).filter(Boolean);
    if (!list.length) return { ok: false, missing: ['chưa có clip nào để xuất'] };
    const r = EXPORTX.exportGLB(sc, list, { base: opts.base || 'clipset12', keepOriginal: opts.keepOriginal });
    return Object.assign({}, r, { clips: list.length, note: 'GLB giữ mesh/skin gốc (writeAppend), thay animation bằng 12 clip đã bake. Chỉ xương deform của rig (27 joints) + track rotation/translation — không có controller/rig phức tạp.' });
  }
  function verifyGLBBytes(bytes) {
    if (!hasGLTF()) return { ok: false, missing: ['thiếu GLTF (03)'] };
    const sc = GLTF.parse(new Uint8Array(bytes).buffer);
    const anims = sc.anims.map(a => ({ name: a.name, fps: a.fps, n: a.n, tracks: a.tracks.size }));
    const names = anims.map(a => a.name);
    const missing = CLIPS.filter(d => !names.some(n => n.indexOf(d.label.replace(/\s+/g, '')) >= 0 || n.indexOf(d.id) >= 0)).map(d => d.num + ' ' + d.label);
    return { ok: sc.anims.length === 12 && missing.length === 0, joints: sc.joints.length, nodes: sc.nodes.length,
      animCount: sc.anims.length, anims, missing,
      note: 'Nhập lại GLB đã xuất bằng GLTF.parse, đếm đủ 12 clip.' };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc) {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    if (!sc || !sc.nodes) { row('Có rig để kiểm', false, 'sc null'); return { pass: 0, fail: 1, checks, table: [] }; }
    row('Master rig: 1 rig cho 12 clip', sc.joints.length >= 20, sc.name + ' · ' + sc.joints.length + ' joints / ' + sc.nodes.length + ' nodes');
    const reg = ensurePresets();
    row('Đăng ký preset mới vào CASCADEUR.PRESETS', reg.ok, reg.ok ? Object.keys(EXTRA_PRESETS).length + ' preset: ' + Object.keys(EXTRA_PRESETS).join(', ') : (reg.missing || []).join('; '));
    const built = buildAll(sc, {});
    row('Sinh đủ 12 clip procedural', built.built === 12, built.built + '/12 clip' + (built.built < 12 ? ' — ' + (built.missing || []).join('; ') : ''));
    const table = measureAll(sc, built);
    for (const m of table) {
      const foot = m.foot ? ('chìm ' + m.foot.maxSinkMm + ' mm · trượt-đứng ' + m.foot.stanceSlideMm + ' mm') : 'không đo được chân';
      const mesh = m.meshMinMm != null ? (' · mesh ' + m.meshMinMm + ' mm') : '';
      const loop = m.kind === 'loop' ? ('loop ' + (m.loopAfter ? m.loopAfter.worstDeg : '—') + '°/' + (m.loopAfter ? m.loopAfter.hipsMm : '—') + ' mm') : 'one-shot';
      row('Clip ' + m.num + ' ' + m.label + ' (' + m.frames + 'f)', m.pass,
        loop + ' · ' + foot + mesh + ' · rootXZ ' + (m.root.ok ? m.root.travelXZMm : '—') + ' mm · pop ' + m.popMaxDeg + '°',
        m.pass ? (m.warns.join('; ') || '') : m.fails.join('; '));
    }
    const atk = built.clips.find(r => r.ok && r.def.id === 'attack01');
    if (atk && hasWP()) {
      const sw = attachSword(sc, {});
      if (sw.ok) {
        const g = measureSwordGrip(sc, atk.anim);
        row('Kiếm WEAPONS gắn tay phải + grip trượt ≤ 2 mm (Attack 01)', g.ok, 'trượt tối đa ' + (g.ok || g.maxSlipMm != null ? g.maxSlipMm : '—') + ' mm · trung bình ' + (g.meanSlipMm != null ? g.meanSlipMm : '—') + ' mm', g.ok ? '' : (g.missing || []).join('; '));
      } else row('Kiếm WEAPONS gắn tay phải', false, (sw.missing || []).join('; '));
    } else row('Kiếm WEAPONS (cần Attack 01 + module 74)', false, atk ? 'thiếu WEAPONS' : 'chưa build được Attack 01');
    if (hasEX() && hasGLTF()) {
      const anims = built.clips.filter(r => r.ok).map(r => r.anim);
      try {
        const ex = exportClipsetGLB(sc, anims, {});
        const v = verifyGLBBytes(ex.bytes);
        row('Xuất GLB 12 clip + nhập lại đếm đủ 12', v.ok, (ex.byteLength / 1024).toFixed(0) + ' KB · nhập lại ' + v.animCount + ' clip · ' + v.joints + ' joints', v.ok ? '' : ('thiếu: ' + v.missing.join(', ')));
      } catch (e) { row('Xuất GLB 12 clip', false, e.message); }
    } else row('Xuất GLB (cần EXPORTX 109 + GLTF 03)', false, 'thiếu module');
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { pass, fail, checks, table, built: built.built };
  }

  const HOOK_SPEC = [
    'CLIPSET12.buildAll(sc) — sinh 12 clip procedural trên 1 rig (walk_mixamo.glb, 27 joints). Trả {built, clips:[{def, anim, handBake, floorClamp}]}.',
    'CLIPSET12.measureAll(sc, built) — bảng đo từng clip: loop before/after, footMetrics (chìm/trượt), root motion, pop, đạt/không.',
    'CLIPSET12.attachSword(sc) — gắn prop kiếm WEAPONS (74) vào tay phải; measureSwordGrip(sc, anim) đo trượt grip (FAIL > 2 mm).',
    'CLIPSET12.applyRootMotionMode(sc, anim, on) — bật/tắt Root Motion (tắt = khóa hông XZ về frame 0).',
    'CLIPSET12.exportClipsetGLB(sc, anims) + verifyGLBBytes(bytes) — xuất GLB 12 clip (chỉ deform bones + anim bake) rồi nhập lại đếm đủ 12.',
    'CLIPSET12.bakeHandSchedule(sc, anim, def) — bake lịch đổi hình tay (Gap #3 AUDIT): 3–8 frame, MCP 90°/PIP 100°/DIP 80°; rig mitten chỉ ghi lịch + đo ảo.',
    'CLIPSET12.selfCheck(sc) — tự kiểm toàn bộ: 12 clip + đo + kiếm + xuất GLB.',
  ];
  const PANEL_SPEC = 'UI 160_ui_clipset12.js tự mount panel #cs12box vào pane #p-pose (sau #czbox/#apbox nếu có; fallback: cuối #p-pose). Global: window.BVHAPP.CLIPSET12. Tích hợp (đội tích hợp làm, KHÔNG sửa file này): thêm 2 entry vào NEW_MODULES trong build-carong.py sau entry 140 — { file: "src/159_clipset12.js", key: "CLIPSET12", label: "12 Clip Võ Hiệp — procedural (Đội 7)" } và { file: "src/160_ui_clipset12.js", key: null, label: "UI 12 Clip Võ Hiệp (tab Pose — Đội 7)" } — rồi chạy python3 build-carong.py; KHÔNG thêm thẻ <script> tĩnh (build-carong.py gỡ thẻ static 94+). Nối sau: nút "Sinh 12 clip" của UI tự tạo clip + push sc.anims (theo quy ước 104_ui_timeline.js:732); phát clip qua A.setAnim + S.playing; one-shot dừng ở frame cuối bằng hook S.hooks.';

  return { VERSION, FPS, PROCEDURAL_NOTE, RIG, SWORD, EXTRA_PRESETS, CLIPS, CLIP_IDS, clipDef,
    ensurePresets, poseFromPreset, idlePoses, buildClipDef, buildAll, bakeHandSchedule,
    floorClampClip, lockFeetClip, lockFeetResidual, meshFloorClampClip, meshMinOfClip, soleMinMax, rootMotionOf, applyRootMotionMode, loopErrorOf, popOf,
    measureClip, measureAll, attachSword, measureSwordGrip,
    exportClipsetGLB, verifyGLBBytes, selfCheck, HOOK_SPEC, PANEL_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.CLIPSET12 = CLIPSET12;
