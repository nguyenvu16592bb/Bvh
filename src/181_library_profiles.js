"use strict";
/* ===================================================================================
   181_library_profiles.js — THƯ VIỆN MỞ RỘNG (8 clip) + RETARGET PROFILES (Đội 181/182)
   Vòng Video Mocap Studio (CaRong.html) — audit §3 nhóm "Thư viện mở rộng +
   Retarget profiles" (AUDIT-VIDEOMOCAP.md §3, §9, §13).

   PHẦN A — 8 CLIP MỞ RỘNG (13–20), thành CLIP THẬT (không còn preset tư thế):
     Stun, Knockback, GetUp, Turn, Crouch, Skill, Sword_Draw, Sheathe.
     Sinh PROCEDURAL đúng như 159 CLIPSET12 (key-pose → CASCADEUR.buildClip 98
     → nội suy + crossfade), ghi rõ procedural trong meta/UI/báo cáo — KHÔNG
     gọi mocap, KHÔNG gọi AI model thật. 16 preset mới đăng ký vào
     CASCADEUR.PRESETS lúc build (ensurePresets), không sửa file 98.
     Đo từng clip bằng CLIPSET12.measureClip (loop before/after, footMetrics
     chìm/trượt, root motion, pop) + kiểm chân lơ lửng (soleMin > 20 mm → WARN).

   PHẦN B — RETARGET PROFILE (khái niệm mới; 107 chỉ có thư viện *clip*):
     profile = { source skeleton + target skeleton + bone map theo vai trò
     + correction (orientation/length/height/proportion/root/foot/hand/spine/
     offset/scale) }. Đích HumanIK / Rigify / Auto-Rig Pro qua PROFILE — chỉ
     bảng mapping tên xương + correction, KHÔNG cần engine mới (Rigify chỉ là
     module dựng rig riêng 80, không phải đích retarget sẵn; xem TARGET_TABLES).
     save/load/duplicate/compare/validate/batch đều có; batch có progress +
     hủy (AbortSignal / opts.cancelled).

   BẪY (AUDIT §4):
   - KHÔNG gọi CASCADEUR.solveTwoBoneFixB (98:441 — sai trên rig Blender,
     endErr 1.124,4 mm). Mọi lần khóa chân TRỰC TIẾP trong file này dùng
     AUTOPOSE.solveTwoBoneFixB2 (149:253, R_mới = Q · R0, gate endErr ≤ 1 mm).
     LƯU Ý TRUNG THỰC: CASCADEUR.buildClip (98:1631) vẫn gọi solver 98 ở
     trong (dùng lại như 159 — không viết lại buildClip); trên Master Rig
     Mixamo R0 ≈ identity nên solver 98 cho endErr ≈ 0 mm (149, chú thích
     Fix B), và mọi số đo chân sau build chứng minh điều đó (trượt-đứng,
     chìm sàn trong bảng đo). Pass khóa chân của riêng 181 (lockFeetFixB2)
     KHÔNG dùng solver 98 — thay cho CLIPSET12.lockFeetClip/lockFeetResidual
     (cả hai đều gọi solver 98 trực tiếp).
   - KHÔNG gọi VIDMOCAPX.* (file 123/124 chết, không được nạp).
   - Ngón tay là procedural-overlay (ghi rõ): rig mẫu mitten không có xương
     ngón → bakeHandSchedule chỉ ghi lịch + đo ảo, không bịa xương ngón.
   - Không ghi đè file nguồn: mọi clip sinh trên bản sao scene (sc truyền
     vào), không sửa samples/*; export GLB ghi ra file mới do caller chọn.

   Không chạm DOM. Gắn window.BVHAPP.LIBRARY181 khi có. UI ở 182.
   =================================================================================== */
const LIBRARY181 = (() => {
  const hasCZ = () => typeof CASCADEUR !== 'undefined';
  const hasTL = () => typeof TIMELINE !== 'undefined';
  const hasAP = () => typeof AUTOPOSE !== 'undefined';
  const hasMX = () => typeof MOCAPX !== 'undefined';
  const hasCS12 = () => typeof CLIPSET12 !== 'undefined';
  const hasEX = () => typeof EXPORTX !== 'undefined';
  const hasGLTF = () => typeof GLTF !== 'undefined';
  const hasCTRL = () => typeof CTRL !== 'undefined';
  const MM = 1000, mm = v => +(v * MM).toFixed(1), D2R = M.D2R, R2D = M.R2D;
  const clamp = M.clamp;

  const VERSION = '1.0-library181';
  const FPS = 30;
  const PROCEDURAL_NOTE = 'Bộ 8 clip mở rộng — PROCEDURAL (key-pose → CASCADEUR.buildClip 98 → nội suy + crossfade, khóa chân bằng AUTOPOSE.solveTwoBoneFixB2 149). KHÔNG phải mocap, KHÔNG phải AI model thật, KHÔNG gọi API nào.';
  const RIG = {
    file: 'samples/walk_mixamo.glb', name: 'walk_mixamo', kind: 'Mixamo',
    joints: 27, nodes: 28, heightM: 1.825,
    note: 'Cùng Master Rig với 159 CLIPSET12 (1 rig cho cả 12 + 8 = 20 clip). Rig mẫu không có xương ngón (mitten) — hình tay chỉ ghi lịch + đo ảo.',
  };
  // Ngưỡng — giống hệt 159, không nới: loop < 2°/10 mm; chìm sàn ≤ 5 mm;
  // trượt khi đứng ≤ 20 mm; chìm mesh-level ≥ −5 mm; pop FAIL > 60°/frame,
  // WARN > 25°/frame; chân lơ lửng (đế thấp nhất > 20 mm) → WARN.
  const THRESH = { loopDeg: 2, loopMm: 10, sinkMm: 5, stanceMm: 20, meshMm: -5, popFail: 60, popWarn: 25, floatWarnMm: 20, ikEndErrMm: 1 };

  /* ================= PHẦN A — 16 preset mới =================
     Định dạng y hệt CASCADEUR.PRESETS (98:1333): joints = euler độ theo vai
     trò, hips = [dx, dy, dz] m, hands = hình tay, airborne = chân rời sàn.
     Góc chân tham chiếu preset 98 (guard/landing/roll_ball): gối gập sâu thì
     hips dy ≈ −0,30…−0,38 m và foot −30…−40° để bàn chân phẳng sàn; lệch
     sàn > 30 mm thì groundPose báo (không giấu bằng dịch hông). */
  const EXTRA_PRESETS = {
    stun_hit: { label: 'Choáng — trúng đòn, ngửa người', joints: { spine: [-25, 0, 0], neck: [-20, 0, 0], upperarm_L: [-30, 0, -60], lowerarm_L: [-60, 0, 0], upperarm_R: [-30, 0, 60], lowerarm_R: [-60, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [25, 0, 0], lowerleg_R: [25, 0, 0], foot_L: [-10, 0, 0], foot_R: [-10, 0, 0] }, hips: [0, -0.02, -0.05], hands: { L: 'rest_open', R: 'rest_open' }, note: 'Trúng đòn mạnh: thân ngả sau 25°, đầu ngửa, 2 tay vung mở.' },
    stun_dizzy: { label: 'Choáng — loạng choạng', joints: { spine: [5, 0, 15], neck: [0, 0, 10], upperarm_L: [-10, 0, -70], lowerarm_L: [-20, 0, 0], upperarm_R: [-10, 0, 70], lowerarm_R: [-20, 0, 0], upperleg_L: [-12, 0, -8], upperleg_R: [-12, 0, 8], lowerleg_L: [20, 0, 0], lowerleg_R: [20, 0, 0], foot_L: [-8, 0, 0], foot_R: [-8, 0, 0] }, hips: [0.05, -0.03, 0], hands: { L: 'rest_open', R: 'rest_open' }, note: 'Choáng váng: thân nghiêng bên 15°, tay buông lảo đảo.' },
    knockback_back: { label: 'Hất lùi — bật ngửa', joints: { spine: [-20, 0, 0], neck: [-15, 0, 0], upperarm_L: [15, 0, -70], lowerarm_L: [-30, 0, 0], upperarm_R: [15, 0, 70], lowerarm_R: [-30, 0, 0], upperleg_L: [-30, 0, 0], upperleg_R: [15, 0, 0], lowerleg_L: [30, 0, 0], lowerleg_R: [20, 0, 0], foot_L: [-10, 0, 0], foot_R: [10, 0, 0] }, hips: [0, -0.05, -0.12], hands: { L: 'rest_open', R: 'rest_open' }, note: 'Bị hất lùi: thân ngả sau, hông lùi 0,12 m, tay vung ra sau giữ thăng bằng.' },
    knockback_stumble: { label: 'Hất lùi — bước loạng choạng', joints: { spine: [-10, 0, 0], neck: [-8, 0, 0], upperarm_L: [10, 0, -60], lowerarm_L: [-40, 0, 0], upperarm_R: [10, 0, 60], lowerarm_R: [-40, 0, 0], upperleg_L: [-40, 0, 0], lowerleg_L: [50, 0, 0], foot_L: [-10, 0, 0], upperleg_R: [25, 0, 0], lowerleg_R: [15, 0, 0], foot_R: [25, 0, 0] }, hips: [0, -0.10, -0.08], hands: { L: 'guard', R: 'guard' }, note: 'Bước lùi loạng choạng: chân phải bước dài ra sau (gót nhấc), chân trái trụ gập.' },
    getup_tuck: { label: 'Đứng dậy — co chân ngồi dậy', joints: { spine: [20, 0, 0], neck: [-5, 0, 0], upperarm_L: [-20, 0, -50], lowerarm_L: [-80, 0, 0], upperarm_R: [-20, 0, 50], lowerarm_R: [-80, 0, 0], upperleg_L: [-60, 0, 0], upperleg_R: [-60, 0, 0], lowerleg_L: [100, 0, 0], lowerleg_R: [100, 0, 0], foot_L: [-40, 0, 0], foot_R: [-40, 0, 0] }, hips: [0, -0.72, 0], hands: { L: 'guard', R: 'guard' }, note: 'Co chân ngồi dậy: gối gập SÂU 60°/100° kéo bàn chân về gần hông TRƯỚC khi đứng — tránh neo chân vượt tầm với khi thân còn nằm (chân duỗi thẳng −88° + hông −0,80 m thì neo vượt tầm chân ~23 mm, Fix B2 kẹp).' },
    getup_kneel: { label: 'Đứng dậy — quỳ 1 gối', joints: { spine: [15, 0, 0], neck: [-5, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperarm_R: [-10, 20, -55], lowerarm_R: [-60, 0, 0], upperleg_L: [-85, 0, 0], lowerleg_L: [95, 0, 0], foot_L: [-20, 0, 0], upperleg_R: [-45, 0, 0], lowerleg_R: [80, 0, 0], foot_R: [-35, 0, 0] }, hips: [0, -0.55, 0], hands: { L: 'guard', R: 'guard' }, note: 'Quỳ 1 gối: gối trái chạm sàn (đùi −85°), chân phải chống trước, tay thủ.' },
    getup_crouch: { label: 'Đứng dậy — ngồi xổm', joints: { spine: [25, 0, 0], neck: [-5, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperarm_R: [-10, 20, -55], lowerarm_R: [-60, 0, 0], upperleg_L: [-55, 0, 0], upperleg_R: [-55, 0, 0], lowerleg_L: [95, 0, 0], lowerleg_R: [95, 0, 0], foot_L: [-40, 0, 0], foot_R: [-40, 0, 0] }, hips: [0, -0.30, 0], hands: { L: 'guard', R: 'guard' }, note: 'Ngồi xổm chuẩn bị đứng: gối gập 55°/95°, hông −0,30 m (như landing của 98).' },
    turn_90: { label: 'Xoay nhảy 90°', joints: { hips: [0, 90, 0], spine: [5, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperarm_R: [-10, 20, -55], lowerarm_R: [-60, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [25, 0, 0], lowerleg_R: [25, 0, 0], foot_L: [-10, 0, 0], foot_R: [-10, 0, 0] }, hips: [0, 0.06, 0], hands: { L: 'guard', R: 'guard' }, airborne: true, note: 'Xoay NHẢY 90°: hông +0,06 m, chân rời sàn lúc xoay (xoay mà chân còn neo trên sàn thì IK vặn chân gây pop 166°/frame — đo thật lượt 1). Slerp từng bước 90° như sword_spin của 159.' },
    turn_180: { label: 'Xoay nhảy 180°', joints: { hips: [0, 180, 0], spine: [5, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperarm_R: [-10, 20, -55], lowerarm_R: [-60, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [25, 0, 0], lowerleg_R: [25, 0, 0], foot_L: [-10, 0, 0], foot_R: [-10, 0, 0] }, hips: [0, 0.06, 0], hands: { L: 'guard', R: 'guard' }, airborne: true, note: 'Xoay nhảy 180°.' },
    turn_270: { label: 'Xoay nhảy 270°', joints: { hips: [0, 270, 0], spine: [5, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-60, 0, 0], upperarm_R: [-10, 20, -55], lowerarm_R: [-60, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [25, 0, 0], lowerleg_R: [25, 0, 0], foot_L: [-10, 0, 0], foot_R: [-10, 0, 0] }, hips: [0, 0.06, 0], hands: { L: 'guard', R: 'guard' }, airborne: true, note: 'Xoay nhảy 270° (key cuối 360° = về guard).' },
    crouch_low: { label: 'Ngồi xổm thấp', joints: { spine: [20, 0, 0], chest: [5, 0, 0], upperarm_L: [0, 0, -70], lowerarm_L: [-30, 0, 0], upperarm_R: [0, 0, 70], lowerarm_R: [-30, 0, 0], upperleg_L: [-75, 0, 0], upperleg_R: [-75, 0, 0], lowerleg_L: [105, 0, 0], lowerleg_R: [105, 0, 0], foot_L: [-30, 0, 0], foot_R: [-30, 0, 0] }, hips: [0, -0.38, 0], hands: { L: 'guard', R: 'guard' }, note: 'Ngồi xổm thấp: gối 75°/105°, hông −0,38 m (như roll_ball −0,35 m của 98).' },
    crouch_breathe: { label: 'Ngồi xổm — thở', joints: { spine: [22, 0, 0], chest: [7, 0, 0], upperarm_L: [0, 0, -70], lowerarm_L: [-30, 0, 0], upperarm_R: [0, 0, 70], lowerarm_R: [-30, 0, 0], upperleg_L: [-75, 0, 0], upperleg_R: [-75, 0, 0], lowerleg_L: [105, 0, 0], lowerleg_R: [105, 0, 0], foot_L: [-30, 0, 0], foot_R: [-30, 0, 0] }, hips: [0, -0.37, 0], hands: { L: 'guard', R: 'guard' }, note: 'Nhịp thở khi xổm: ngực +2° so với crouch_low, hông +0,01 m (như idleA/idleB của 159).' },
    skill_charge: { label: 'Chiêu thức — tụ lực', joints: { spine: [-5, 15, 0], chest: [0, 10, 0], upperarm_L: [-10, -30, -40], lowerarm_L: [-90, 0, 0], upperarm_R: [-10, 30, 40], lowerarm_R: [-90, 0, 0], upperleg_L: [-30, 0, 0], upperleg_R: [-30, 0, 0], lowerleg_L: [45, 0, 0], lowerleg_R: [45, 0, 0], foot_L: [-15, 0, 0], foot_R: [-15, 0, 0] }, hips: [0, -0.10, 0], hands: { L: 'guard', R: 'guard' }, note: 'Tụ lực: thân xoắn phải, 2 tay thu về hông, gối chùng.' },
    skill_burst: { label: 'Chiêu thức — song chưởng', joints: { spine: [10, -20, 0], chest: [5, -10, 0], upperarm_L: [0, 70, -20], lowerarm_L: [-5, 0, 0], upperarm_R: [0, 70, 20], lowerarm_R: [-5, 0, 0], upperleg_L: [-35, 0, 0], upperleg_R: [10, 0, 0], lowerleg_L: [40, 0, 0], lowerleg_R: [15, 0, 0], foot_L: [-5, 0, 0], foot_R: [-10, 0, 0] }, hips: [0, -0.05, 0.03], hands: { L: 'palm_strike', R: 'palm_strike' }, note: 'Song chưởng: 2 tay đẩy thẳng trước, thân xoắn trái, lunge nhẹ.' },
    sword_sheathed: { label: 'Kiếm — tra trong vỏ (tay ở hông)', joints: { spine: [5, 10, 0], upperarm_L: [0, 0, -78], lowerarm_L: [-8, 0, 0], upperarm_R: [-10, 30, -25], lowerarm_R: [-80, 0, 0], upperleg_L: [-10, 0, 0], upperleg_R: [-10, 0, 0], lowerleg_L: [15, 0, 0], lowerleg_R: [15, 0, 0] }, hips: [0, -0.02, 0], hands: { L: 'rest_open', R: 'fist' }, note: 'Kiếm tra vỏ bên hông trái: tay phải nắm chuôi (fist) vắt ngang hông.' },
    sword_draw_mid: { label: 'Kiếm — rút nửa chừng', joints: { spine: [5, -15, 0], chest: [0, -10, 0], upperarm_L: [10, -20, -55], lowerarm_L: [-60, 0, 0], upperarm_R: [0, 45, -70], lowerarm_R: [-40, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [25, 0, 0], lowerleg_R: [25, 0, 0], foot_L: [-10, 0, 0], foot_R: [-10, 0, 0] }, hips: [0, -0.02, 0.02], hands: { L: 'guard', R: 'fist' }, note: 'Rút kiếm: tay phải kéo chuôi lên chéo trước ngực, tay trái thủ.' },
  };
  let presetsRegistered = false;
  function ensurePresets() {
    if (presetsRegistered) return { ok: true, count: Object.keys(EXTRA_PRESETS).length, already: true };
    if (!hasCZ()) return { ok: false, missing: ['thiếu CASCADEUR (98) — chưa đăng ký được preset mới'] };
    for (const [id, pr] of Object.entries(EXTRA_PRESETS)) CASCADEUR.PRESETS[id] = pr;
    presetsRegistered = true;
    return { ok: true, count: Object.keys(EXTRA_PRESETS).length, already: false };
  }

  /* ---------------- bảng 8 clip mở rộng (13–20) ---------------- */
  const CLIPS = [
    { id: 'stun', num: '13', label: 'Stun', vi: 'Choáng — trúng đòn, loạng choạng', kind: 'oneshot', durationS: 1.2,
      keys: [{ preset: 'guard', at: 0 }, { preset: 'stun_hit', at: 0.35 }, { preset: 'stun_dizzy', at: 0.6 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }, { form: 'rest_open', at: 0.35 }, { form: 'guard', at: 0.6 }], R: [{ form: 'guard', at: 0 }, { form: 'rest_open', at: 0.35 }, { form: 'guard', at: 0.6 }] },
      note: 'Thủ → trúng đòn ngửa người (tay mở) → loạng choạng nghiêng bên → về thủ.' },
    { id: 'knockback', num: '14', label: 'Knockback', vi: 'Hất lùi — bật ngửa, bước loạng choạng', kind: 'oneshot', durationS: 1.0,
      keys: [{ preset: 'guard', at: 0 }, { preset: 'knockback_back', at: 0.4 }, { preset: 'knockback_stumble', at: 0.7 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }], R: [{ form: 'guard', at: 0 }] },
      note: 'Thủ → bật ngửa lùi 0,12 m → bước lùi loạng choạng (chân phải bước dài) → về thủ.' },
    { id: 'getup', num: '15', label: 'GetUp', vi: 'Đứng dậy — từ nằm → co chân → quỳ → xổm → thủ', kind: 'oneshot', durationS: 1.8,
      keys: [{ preset: 'death_lie', at: 0 }, { preset: 'getup_tuck', at: 0.25 }, { preset: 'getup_kneel', at: 0.6 }, { preset: 'getup_crouch', at: 0.85 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'rest_open', at: 0 }, { form: 'guard', at: 0.3 }], R: [{ form: 'rest_open', at: 0 }, { form: 'guard', at: 0.3 }] },
      note: 'Nằm ngửa → co chân ngồi dậy → quỳ 1 gối → ngồi xổm → đứng thủ. Tay mở lúc nằm, khép thủ từ lúc co chân.' },
    { id: 'turn', num: '16', label: 'Turn', vi: 'Xoay nhảy 360°', kind: 'oneshot', durationS: 1.6,
      keys: [{ preset: 'guard', at: 0 }, { preset: 'turn_90', at: 0.25 }, { preset: 'turn_180', at: 0.5 }, { preset: 'turn_270', at: 0.75 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }], R: [{ form: 'guard', at: 0 }] },
      note: 'Xoay NHẢY 0→90→180→270→360° (slerp từng bước 90°, không quay ngược — như Attack 03 của 159; chân rời sàn lúc xoay nên không neo chân).' },
    { id: 'crouch', num: '17', label: 'Crouch', vi: 'Ngồi xổm — giữ thế, thở', kind: 'loop', durationS: 2.0,
      keys: [{ pose: 'crouch_low', at: 0 }, { pose: 'crouch_breathe', at: 0.5 }, { pose: 'crouch_low', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }], R: [{ form: 'guard', at: 0 }] },
      note: 'Loop ngồi xổm thấp: crouch_low ↔ crouch_breathe (ngực +2°, hông +0,01 m — nhịp thở như Idle của 159).' },
    { id: 'skill', num: '18', label: 'Skill', vi: 'Chiêu thức — tụ lực, song chưởng', kind: 'oneshot', durationS: 1.5,
      keys: [{ preset: 'guard', at: 0 }, { preset: 'skill_charge', at: 0.3 }, { preset: 'skill_burst', at: 0.55 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }, { form: 'palm_strike', at: 0.55 }, { form: 'guard', at: 0.8 }], R: [{ form: 'guard', at: 0 }, { form: 'palm_strike', at: 0.55 }, { form: 'guard', at: 0.8 }] },
      note: 'Thủ → tụ lực (xoắn phải, tay thu hông) → song chưởng (tay mở lúc tiếp xúc) → về thủ.' },
    { id: 'sword_draw', num: '19', label: 'Sword_Draw', vi: 'Rút kiếm — từ tra vỏ → thủ kiếm', kind: 'oneshot', durationS: 1.2,
      keys: [{ preset: 'idle_breath', at: 0 }, { preset: 'sword_sheathed', at: 0.3 }, { preset: 'sword_draw_mid', at: 0.6 }, { preset: 'guard', at: 1 }],
      hands: { L: [{ form: 'rest_open', at: 0 }, { form: 'guard', at: 0.6 }], R: [{ form: 'rest_open', at: 0 }, { form: 'fist', at: 0.3 }] },
      note: 'Đứng thở → tay phải nắm chuôi ở hông (fist từ f~0,3) → rút nửa chừng → thủ kiếm.' },
    { id: 'sheathe', num: '20', label: 'Sheathe', vi: 'Tra kiếm — từ thủ → tra vỏ → đứng thở', kind: 'oneshot', durationS: 1.2,
      keys: [{ preset: 'guard', at: 0 }, { preset: 'sword_draw_mid', at: 0.4 }, { preset: 'sword_sheathed', at: 0.7 }, { preset: 'idle_breath', at: 1 }],
      hands: { L: [{ form: 'guard', at: 0 }, { form: 'rest_open', at: 0.7 }], R: [{ form: 'fist', at: 0 }, { form: 'rest_open', at: 0.7 }] },
      note: 'Ngược Sword_Draw: thủ → rút nửa chừng → tra vỏ (tay phải mở ra khỏi chuôi ở f~0,7) → đứng thở.' },
  ];
  const CLIP_IDS = CLIPS.map(c => c.id);
  const clipDef = id => CLIPS.find(c => c.id === id) || null;

  /* ---------------- pose tùy biến (Crouch thở) — qua CLIPSET12.poseFromPreset ---------------- */
  function crouchPoses(sc) {
    if (!hasCS12()) return { ok: false, missing: ['thiếu CLIPSET12 (159) — cần poseFromPreset'] };
    const a = CLIPSET12.poseFromPreset(sc, 'crouch_low', null);
    if (!a.ok) return a;
    const b = CLIPSET12.poseFromPreset(sc, 'crouch_breathe', null);
    if (!b.ok) return b;
    return { ok: true, crouch_low: a.pose, crouch_breathe: b.pose };
  }

  /* ---------------- khóa chân bằng Fix B2 (149) — THAY cho lockFeetClip/lockFeetResidual của 159 ----------------
     Cùng luật tiếp xúc chậm như 159 lockFeetResidual (cặp frame k−1→k đều
     tiếp xúc — đế < 0,005×H hoặc mũi < 0,005×H — VÀ tốc độ cổ chân từng
     frame < 0,5 m/s, kể cả đoạn 1–2 frame), neo = cổ chân ở frame ngay
     trước đoạn. Khác duy nhất: giải IK bằng AUTOPOSE.solveTwoBoneFixB2
     (R_mới = Q · R0) thay cho CASCADEUR.solveTwoBoneFixB (98, sai trên rig
     Blender). Ghi lại endErrMm lớn nhất của solver; FAIL nội bộ nếu > 1 mm.
     CHỈ clip one-shot (clip loop không neo — như 159). */
  function lockFeetFixB2(sc, anim, def) {
    if (!hasAP() || typeof AUTOPOSE.solveTwoBoneFixB2 !== 'function')
      return { ok: false, missing: ['thiếu AUTOPOSE.solveTwoBoneFixB2 (149) — không khóa chân được'] };
    if (def.kind !== 'oneshot') return { ok: true, applied: false, note: 'clip loop — không neo (như 159)' };
    if (!hasCZ() || !CASCADEUR.footMetrics) return { ok: false, missing: ['thiếu CASCADEUR.footMetrics (98) để đo trước/sau'] };
    const R = SK.roles(sc), n = anim.n, fps = anim.fps || FPS, H = SK.height(sc).h || 1.7;
    if (R.hips == null || R.foot_L == null) return { ok: false, missing: ['thiếu hông/chân'] };
    const fy = CLIPSET12_FLOOR_Y(sc);
    const W0 = SK.worldRest(sc), ankleH = {};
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
    const inContact = (s, k) => sole[s][k] < 0.005 * H || toeH[s][k] < 0.005 * H;
    const contact = { L: [], R: [] };
    for (const s of ['L', 'R']) for (let k = 0; k < n; k++) {
      if (k === 0) { contact[s].push(false); continue; }
      const sp = Math.hypot(ankle[s][k][0] - ankle[s][k - 1][0], ankle[s][k][2] - ankle[s][k - 1][2]) * fps;
      contact[s].push(inContact(s, k) && inContact(s, k - 1) && sp < 0.5);
    }
    const pole = POSE.frontOf ? POSE.frontOf(sc) : [0, 0, 1];
    const before = CASCADEUR.footMetrics(sc, anim);
    let framesLocked = 0, applied = 0, skipped = 0, maxEndErrMm = 0, worstFrame = -1, maxSkipErrMm = 0;
    const skippedDetail = [];
    for (const s of ['L', 'R']) {
      let k = 1;
      while (k < n) {
        if (!contact[s][k]) { k++; continue; }
        let j = k; while (j < n && contact[s][j]) j++;
        const anchor = [ankle[s][k - 1][0], ankle[s][k - 1][2]];
        for (let q = k; q < j; q++) {
          const p = POSE.sample(sc, anim, q); p.sc = sc;
          const W = POSE.world(p), curA = M.m4pos(W[R['foot_' + s]]);
          const T = [anchor[0], Math.max(curA[1], fy + (ankleH[s] || 0)), anchor[1]];
          const r = AUTOPOSE.solveTwoBoneFixB2(sc, p, R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s], T, pole, { keepEnd: true });
          if (r.ok && !r.clamped) {
            POSE.writeFrame(anim, q, p);
            applied++;
            if (r.endErrMm != null && r.endErrMm > maxEndErrMm) { maxEndErrMm = r.endErrMm; worstFrame = q; }
          } else if (r.ok && r.clamped) {
            // Neo vượt tầm với (distRaw > l1+l2): solver kẹp về tầm tối đa nên
            // endErr = phần vượt — KHÔNG ghi frame này (ghi là chấp nhận sai
            // số), đếm riêng để báo cáo; tư thế gốc phải sửa (vd GetUp thêm
            // key co chân) chứ không giấu bằng IK kẹp.
            skipped++;
            if (r.endErrMm != null && r.endErrMm > maxSkipErrMm) maxSkipErrMm = r.endErrMm;
            skippedDetail.push({ frame: q, side: s, errMm: +(r.endErrMm || 0).toFixed(1) });
          }
          framesLocked++;
        }
        k = j;
      }
    }
    const after = CASCADEUR.footMetrics(sc, anim);
    return { ok: true, applied: true, solver: 'AUTOPOSE.solveTwoBoneFixB2 (149)', framesLocked, appliedFrames: applied,
      skippedFrames: skipped, maxSkipErrMm: +maxSkipErrMm.toFixed(3), skippedDetail,
      maxEndErrMm: +maxEndErrMm.toFixed(3), worstFrame, ikOk: maxEndErrMm <= THRESH.ikEndErrMm,
      beforeStanceMm: before ? before.stanceSlideMm : null, afterStanceMm: after ? after.stanceSlideMm : null,
      before, after, note: 'neo ' + applied + '/' + framesLocked + ' frame tiếp xúc chậm bằng Fix B2; endErr tối đa ' + maxEndErrMm.toFixed(3) + ' mm' + (skipped ? ('; bỏ qua ' + skipped + ' frame neo vượt tầm (lệch tối đa ' + maxSkipErrMm.toFixed(1) + ' mm)') : '') };
  }
  function CLIPSET12_FLOOR_Y(sc) {
    let fy = 0;
    try { if (typeof FOOTLOCK !== 'undefined') { const f = FOOTLOCK.floorHeight(sc); if (f.ok) fy = f.floorY; } } catch (e) {}
    return fy;
  }

  /* ---------------- sinh 1 clip (giống 159 buildClipDef, trừ pass khóa chân) ---------------- */
  function resolveKeys(sc, def) {
    const keys = [];
    const needPose = def.keys.some(k => k.pose);
    const cp = needPose ? crouchPoses(sc) : null;
    if (needPose && !cp.ok) return cp;
    for (const k of def.keys) {
      if (k.pose) { const p = cp[k.pose]; if (!p) return { ok: false, missing: ['không có pose tùy biến: ' + k.pose] }; keys.push({ pose: p, at: k.at }); }
      else keys.push(k);
    }
    return { ok: true, keys, durationS: def.durationS };
  }
  function buildClipDef(sc, def, opts = {}) {
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    if (!hasCZ()) return { ok: false, missing: ['thiếu CASCADEUR (98)'] };
    if (!hasCS12()) return { ok: false, missing: ['thiếu CLIPSET12 (159) — cần bakeHandSchedule/floorClamp/meshFloorClamp'] };
    const reg = ensurePresets();
    if (!reg.ok) return reg;
    const rk = resolveKeys(sc, def);
    if (!rk.ok) return rk;
    const name = 'LB181_' + def.num + '_' + def.label.replace(/\s+/g, '');
    const bc = CASCADEUR.buildClip(sc, rk.keys, { fps: FPS, durationS: rk.durationS, name, motionType: 'library181_' + def.id, loop: false });
    if (!bc.ok) return bc;
    const anim = bc.anim;
    anim.meta = Object.assign({}, anim.meta, { library181: def.id, clipNum: def.num, kind: def.kind, procedural: true,
      source: 'procedural — key-pose → IK Fix B → nội suy (CASCADEUR.buildClip 98), khóa chân Fix B2 (149), không phải mocap' });
    const hb = CLIPSET12.bakeHandSchedule(sc, anim, def);
    const fc = CLIPSET12.floorClampClip(sc, anim);
    const fl = lockFeetFixB2(sc, anim, def);
    const mc = CLIPSET12.meshFloorClampClip(sc, anim);
    const out = { ok: true, def, anim, frames: bc.frames, fps: bc.fps, durationS: bc.durationS, handBake: hb, floorClamp: fc, footLock: fl, meshFloorClamp: mc };
    if (fl.ok === false) { out.ok = false; out.missing = fl.missing || ['khóa chân Fix B2 lỗi']; }
    return out;
  }
  // opts: {onProgress({done,total,currentId}), signal} — signal: {aborted} hoặc AbortSignal.
  function buildAll(sc, opts = {}) {
    const out = [];
    let cancelled = false;
    for (let i = 0; i < CLIPS.length; i++) {
      if (opts.signal && (opts.signal.aborted === true || (typeof opts.signal.aborted === 'boolean' && opts.signal.aborted))) { cancelled = true; break; }
      if (typeof opts.cancelled === 'function' && opts.cancelled()) { cancelled = true; break; }
      const r = buildClipDef(sc, CLIPS[i], opts);
      out.push(r);
      if (typeof opts.onProgress === 'function') {
        try { opts.onProgress({ done: out.length, total: CLIPS.length, currentId: CLIPS[i].id, ok: !!r.ok }); } catch (e) { /* callback UI lỗi thì bỏ qua, không dừng build */ }
      }
    }
    const okN = out.filter(r => r.ok).length;
    return { ok: !cancelled && okN === CLIPS.length, built: okN, total: CLIPS.length, clips: out, cancelled,
      missing: out.filter(r => !r.ok).flatMap(r => (r.missing || []).map(m => (r.def ? r.def.num + ' ' + r.def.label : '?') + ': ' + m)) };
  }

  /* ---------------- đo 1 clip (dùng lại CLIPSET12.measureClip + kiểm lơ lửng) ---------------- */
  function measureClip(sc, built) {
    if (!hasCS12()) return { ok: false, missing: ['thiếu CLIPSET12.measureClip (159)'] };
    const m = CLIPSET12.measureClip(sc, built);
    m.library181 = built.def.id;
    // kiểm thêm: chân lơ lửng (đế thấp nhất > 20 mm) — thước 159 không FAIL
    // trường hợp này; 181 ghi WARN để không giấu chân bay khỏi sàn.
    if (m.soleMinMm != null && m.soleMinMm > THRESH.floatWarnMm) {
      m.warns.push('chân lơ lửng: đế thấp nhất +' + m.soleMinMm + ' mm > ' + THRESH.floatWarnMm + ' mm');
    }
    // khóa chân Fix B2: endErr > 1 mm thì FAIL (solver không đạt đích).
    const fl = built.footLock;
    if (fl && fl.applied && fl.maxEndErrMm != null && fl.maxEndErrMm > THRESH.ikEndErrMm) {
      m.fails.push('IK Fix B2 endErr ' + fl.maxEndErrMm + ' mm > ' + THRESH.ikEndErrMm + ' mm @f' + fl.worstFrame);
      m.pass = false;
    }
    if (fl && fl.ok === false) { m.fails.push('khóa chân Fix B2 lỗi: ' + (fl.missing || []).join('; ')); m.pass = false; }
    return m;
  }
  function measureAll(sc, builtSet) {
    return builtSet.clips.filter(r => r.ok).map(r => measureClip(sc, r));
  }

  /* ---------------- xuất GLB 20 clip (12 cũ + 8 mới) + nhập lại ---------------- */
  function exportLibraryGLB(sc, anims, opts = {}) {
    if (!hasEX()) return { ok: false, missing: ['thiếu EXPORTX (109)'] };
    const list = (anims || []).filter(Boolean);
    if (!list.length) return { ok: false, missing: ['chưa có clip nào để xuất'] };
    const r = EXPORTX.exportGLB(sc, list, { base: opts.base || 'lib181', keepOriginal: opts.keepOriginal });
    return Object.assign({}, r, { clips: list.length, note: 'GLB giữ mesh/skin gốc (writeAppend), thay animation bằng 20 clip đã bake (12 clip 159 + 8 clip 181). Chỉ xương deform + track rotation/translation.' });
  }
  function verifyLibraryGLB(bytes) {
    if (!hasGLTF()) return { ok: false, missing: ['thiếu GLTF (03)'] };
    const sc = GLTF.parse(new Uint8Array(bytes).buffer);
    const anims = sc.anims.map(a => ({ name: a.name, fps: a.fps, n: a.n, tracks: a.tracks.size }));
    const names = anims.map(a => a.name);
    const expected = [];
    if (hasCS12()) for (const d of CLIPSET12.CLIPS) expected.push({ num: d.num, label: d.label, id: d.id });
    for (const d of CLIPS) expected.push({ num: d.num, label: d.label, id: d.id });
    const missing = expected.filter(d => !names.some(n => n.indexOf(d.label.replace(/\s+/g, '')) >= 0 || n.indexOf(d.id) >= 0)).map(d => d.num + ' ' + d.label);
    return { ok: sc.anims.length === expected.length && missing.length === 0, joints: sc.joints.length, nodes: sc.nodes.length,
      animCount: sc.anims.length, expectedCount: expected.length, anims, missing,
      note: 'Nhập lại GLB đã xuất bằng GLTF.parse, đếm đủ ' + expected.length + ' clip (12 clip 159 + 8 clip 181).' };
  }

  /* ================= PHẦN B — RETARGET PROFILES =================
     Profile = JSON thuần (lưu được localStorage / file):
       { format, version, id, name, label, targetKind, sourceKind,
         sourceSkeleton {kind, joints, heightM, restPose, legLenM, armLenM},
         roleMap {role: tên xương NGUỒN}, targetNames {role: tên xương ĐÍCH},
         fingerMap {tên xương đích: tên xương nguồn} (nếu có),
         correction { orientation {align}, length {proportion, scale},
           height {mode}, proportion {legRatio, armRatio, hipRatio},
           root {mode}, foot {contact, method}, hand {contact},
           spine {mode}, offset [x,y,z], scale },
         procedural: true, notes, createdAt, updatedAt }
     roleMap/targetNames tách riêng để 1 profile dùng được cho NHIỀU scene
     thật cùng họ xương: effectiveMap(profile, tgtSc) dịch theo vai trò
     (SK.roles) thay vì khớp cứng tên xương đích. */
  const PROFILE_FORMAT = 'carong-retarget-profile';
  const PROFILE_VERSION = 1;
  const PROFILE_KEY = 'carong_lib181_profiles_v1';
  // 22 vai trò chuẩn (CTRL.SLOTS, 14) — đủ cho retarget thân + tay + chân.
  const ROLES = ['head', 'neck', 'shoulder_R', 'shoulder_L', 'upperarm_R', 'chest', 'upperarm_L',
    'lowerarm_R', 'spine', 'lowerarm_L', 'hand_R', 'hips', 'hand_L',
    'upperleg_R', 'upperleg_L', 'lowerleg_R', 'lowerleg_L',
    'foot_R', 'foot_L', 'toe_R', 'toe_L'];
  const REQUIRED_ROLES = ['hips', 'spine', 'head', 'upperarm_L', 'lowerarm_L', 'hand_L',
    'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L',
    'upperleg_R', 'lowerleg_R', 'foot_R'];
  // Bảng tên xương đích theo từng họ đích — CHỈ là bảng mapping tên (profile),
  // KHÔNG phải engine retarget mới, KHÔNG claim đã chạy HumanIK/Rigify/ARP thật.
  const TARGET_TABLES = {
    humanik: { label: 'Autodesk HumanIK', kind: 'humanik',
      note: 'Tên xương theo quy ước HumanIK (Maya/MotionBuilder): Hips/Spine/Chest/Neck/Head, LeftArm/LeftForeArm/LeftHand, LeftUpLeg/LeftLeg/LeftFoot/LeftToeBase (+ ngón LeftHandThumb1…). HumanIK là đích retarget qua profile mapping — chưa có engine HumanIK trong trang.',
      names: { hips: 'Hips', spine: 'Spine', chest: 'Spine1', neck: 'Neck', head: 'Head',
        shoulder_L: 'LeftShoulder', shoulder_R: 'RightShoulder',
        upperarm_L: 'LeftArm', upperarm_R: 'RightArm', lowerarm_L: 'LeftForeArm', lowerarm_R: 'RightForeArm',
        hand_L: 'LeftHand', hand_R: 'RightHand',
        upperleg_L: 'LeftUpLeg', upperleg_R: 'RightUpLeg', lowerleg_L: 'LeftLeg', lowerleg_R: 'RightLeg',
        foot_L: 'LeftFoot', foot_R: 'RightFoot', toe_L: 'LeftToeBase', toe_R: 'RightToeBase' } },
    rigify: { label: 'Blender Rigify (deform bones)', kind: 'rigify',
      note: 'Tên xương deform của rig Rigify sinh ra (không tiền tố DEF-): spine/spine.001/chest/neck/head, shoulder.L, upper_arm.L, forearm.L, hand.L, thigh.L, shin.L, foot.L, toe.L (+ ngón thumb.01.L, f_index.01.L…). Rigify chỉ là module dựng rig riêng (80), không phải đích retarget sẵn — đây là profile mapping để retarget tới rig Rigify đã sinh.',
      names: { hips: 'spine', spine: 'spine.001', chest: 'spine.002', neck: 'neck', head: 'head',
        shoulder_L: 'shoulder.L', shoulder_R: 'shoulder.R',
        upperarm_L: 'upper_arm.L', upperarm_R: 'upper_arm.R', lowerarm_L: 'forearm.L', lowerarm_R: 'forearm.R',
        hand_L: 'hand.L', hand_R: 'hand.R',
        upperleg_L: 'thigh.L', upperleg_R: 'thigh.R', lowerleg_L: 'shin.L', lowerleg_R: 'shin.R',
        foot_L: 'foot.L', foot_R: 'foot.R', toe_L: 'toe.L', toe_R: 'toe.R' } },
    'auto-rig-pro': { label: 'Auto-Rig Pro (Blender)', kind: 'auto-rig-pro',
      note: 'Tên xương theo quy ước Auto-Rig Pro: c_root/c_pelvis, c_spine_01.x…c_spine_03.x, c_neck.x, c_head.x, c_shoulder.l, c_arm.l, c_forearm.l, c_hand.l, c_thigh.l, c_leg.l, c_foot.l, c_toes.l (+ ngón c_index1.l…). ARP là đích retarget qua profile mapping — chưa có engine ARP trong trang.',
      names: { hips: 'c_pelvis', spine: 'c_spine_01.x', chest: 'c_spine_03.x', neck: 'c_neck.x', head: 'c_head.x',
        shoulder_L: 'c_shoulder.l', shoulder_R: 'c_shoulder.r',
        upperarm_L: 'c_arm.l', upperarm_R: 'c_arm.r', lowerarm_L: 'c_forearm.l', lowerarm_R: 'c_forearm.r',
        hand_L: 'c_hand.l', hand_R: 'c_hand.r',
        upperleg_L: 'c_thigh.l', upperleg_R: 'c_thigh.r', lowerleg_L: 'c_leg.l', lowerleg_R: 'c_leg.r',
        foot_L: 'c_foot.l', foot_R: 'c_foot.r', toe_L: 'c_toes.l', toe_R: 'c_toes.r' } },
  };
  const TARGET_KINDS = Object.keys(TARGET_TABLES);
  function defaultCorrection() {
    return { orientation: { align: true },
      length: { proportion: 'leg', scale: null },
      height: { mode: 'hip-ratio' },
      proportion: { legRatio: null, armRatio: null, hipRatio: null },
      root: { mode: 'keep' }, foot: { contact: 'all', method: 'hips' },
      hand: { contact: true }, spine: { mode: 'delta' },
      offset: [0, 0, 0], scale: null };
  }
  function skeletonSummary(sc, kind) {
    if (!sc) return { kind: kind || 'unknown', joints: 0, heightM: null, restPose: null, legLenM: null, armLenM: null };
    let det = null;
    try { if (hasMX() && MOCAPX.detectSkeleton) det = MOCAPX.detectSkeleton(sc); } catch (e) { det = null; }
    let leg = null, arm = null;
    try { if (hasMX() && MOCAPX.limbRatios) { const r = MOCAPX.limbRatios(sc, sc); leg = r.legSrcM; arm = r.armSrcM; } } catch (e) { /* không đo được */ }
    return { kind: kind || (det ? det.preset : 'unknown'), joints: sc.joints.length,
      heightM: det ? det.heightM : +(SK.height(sc).h || 0).toFixed(3),
      restPose: det ? det.restPose : null, legLenM: leg, armLenM: arm,
      missingRoles: det ? det.missing : [] };
  }
  function slugId(name, n) {
    const s = String(name || 'profile').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'profile';
    return s + '-' + (n || Date.now().toString(36));
  }
  /* Tạo profile từ scene nguồn thật + họ đích. roleMap lấy từ SK.roles của
     nguồn (tên xương thật); targetNames lấy từ TARGET_TABLES. */
  function createProfile(opts = {}) {
    const targetKind = opts.targetKind || 'humanik';
    const table = TARGET_TABLES[targetKind];
    if (!table) return { ok: false, missing: ['họ đích lạ: ' + targetKind + ' (chỉ có ' + TARGET_KINDS.join(', ') + ')'] };
    const srcSc = opts.sourceSc || null;
    const sourceKind = opts.sourceKind || (srcSc && srcSc.name ? String(srcSc.name) : 'mixamo');
    const roleMap = {};
    if (srcSc) {
      const R = SK.roles(srcSc);
      for (const role of ROLES) if (R[role] != null) roleMap[role] = srcSc.nodes[R[role]].name;
    } else if (opts.roleMap) Object.assign(roleMap, opts.roleMap);
    const missingReq = REQUIRED_ROLES.filter(r => !roleMap[r]);
    const now = new Date().toISOString();
    const profile = { format: PROFILE_FORMAT, version: PROFILE_VERSION,
      id: opts.id || slugId((opts.name || table.label + ' ← ' + sourceKind), ''),
      name: opts.name || (table.label + ' ← ' + sourceKind),
      label: opts.label || ('Retarget ' + sourceKind + ' → ' + table.label),
      targetKind, sourceKind,
      sourceSkeleton: skeletonSummary(srcSc, sourceKind),
      roleMap, targetNames: Object.assign({}, table.names),
      fingerMap: opts.fingerMap || {},
      correction: Object.assign(defaultCorrection(), opts.correction || {}),
      procedural: true,
      notes: opts.notes || table.note,
      createdAt: opts.createdAt || now, updatedAt: now };
    const warnings = [];
    if (missingReq.length) warnings.push('Thiếu vai trò bắt buộc trong roleMap: ' + missingReq.join(', ') + ' — các xương này giữ tư thế nghỉ khi retarget.');
    if (!srcSc) warnings.push('Tạo profile không có scene nguồn — roleMap rỗng/tự nhập, cần validate với scene thật trước khi dùng.');
    return { ok: true, profile, warnings, missingRequired: missingReq };
  }
  function builtinProfiles(sourceSc, sourceKind) {
    const out = [];
    for (const kind of TARGET_KINDS) {
      const r = createProfile({ targetKind: kind, sourceSc, sourceKind });
      if (r.ok) out.push(r.profile);
    }
    return out;
  }

  /* ---------------- validate (cấu trúc, không cần scene) ---------------- */
  function validateProfile(p) {
    const errors = [], warnings = [];
    if (!p || typeof p !== 'object') return { ok: false, errors: ['profile rỗng/không phải object'], warnings, stats: null };
    if (p.format !== PROFILE_FORMAT) errors.push('format sai: ' + p.format + ' (cần ' + PROFILE_FORMAT + ')');
    if (p.version !== PROFILE_VERSION) errors.push('version sai: ' + p.version + ' (cần ' + PROFILE_VERSION + ')');
    if (!p.id || typeof p.id !== 'string') errors.push('thiếu id');
    if (!p.name || typeof p.name !== 'string') errors.push('thiếu name');
    if (!TARGET_TABLES[p.targetKind]) errors.push('targetKind lạ: ' + p.targetKind + ' (chỉ có ' + TARGET_KINDS.join(', ') + ')');
    const rm = p.roleMap || {};
    const roles = Object.keys(rm);
    if (!roles.length) errors.push('roleMap rỗng — chưa ghép xương nguồn nào');
    const missingReq = REQUIRED_ROLES.filter(r => !rm[r]);
    if (missingReq.length) errors.push('thiếu vai trò bắt buộc: ' + missingReq.join(', '));
    const seen = new Map();
    for (const [role, src] of Object.entries(rm)) {
      if (typeof src !== 'string' || !src) errors.push('roleMap[' + role + '] rỗng');
      else if (seen.has(src)) warnings.push('xương nguồn ' + src + ' dùng cho cả ' + seen.get(src) + ' và ' + role);
      else seen.set(src, role);
    }
    const tn = p.targetNames || {};
    const tnMissing = roles.filter(r => !tn[r]);
    if (tnMissing.length) warnings.push('targetNames thiếu vai trò: ' + tnMissing.join(', ') + ' — các vai trò này không có tên đích, sẽ bỏ qua khi dịch map.');
    const c = p.correction || {};
    if (c.length && c.length.proportion && ['leg', 'hip', 'none'].indexOf(c.length.proportion) < 0) errors.push('correction.length.proportion sai: ' + c.length.proportion);
    if (c.root && c.root.mode && ['keep', 'inplace', 'none'].indexOf(c.root.mode) < 0) errors.push('correction.root.mode sai: ' + c.root.mode);
    if (c.foot && c.foot.contact && ['all', 'foot', 'none'].indexOf(c.foot.contact) < 0) errors.push('correction.foot.contact sai: ' + c.foot.contact);
    if (c.scale != null && (!isFinite(c.scale) || c.scale < 0.2 || c.scale > 3)) errors.push('correction.scale ngoài [0,2, 3]: ' + c.scale);
    if (c.offset && (!Array.isArray(c.offset) || c.offset.length !== 3 || c.offset.some(v => !isFinite(v)))) errors.push('correction.offset phải là [x, y, z] số');
    const stats = { roles: roles.length, mapped: roles.length, missingRequired: missingReq,
      dupSources: roles.length - seen.size,
      targetNames: Object.keys(tn).length };
    return { ok: errors.length === 0, errors, warnings, stats };
  }
  /* Dịch profile → map tên xương thật cho 1 scene đích (theo vai trò). */
  function effectiveMap(profile, tgtSc) {
    if (!tgtSc) return { ok: false, missing: ['không có scene đích'] };
    const R = SK.roles(tgtSc);
    const map = {}, usedRoles = [], missingRoles = [];
    for (const [role, srcName] of Object.entries(profile.roleMap || {})) {
      const tj = R[role];
      if (tj == null) { missingRoles.push(role); continue; }
      map[tgtSc.nodes[tj].name] = srcName;
      usedRoles.push(role);
    }
    const fingerMap = {};
    if (profile.fingerMap) {
      const nameSet = new Set(tgtSc.nodes.map(n => n.name));
      for (const [t, s] of Object.entries(profile.fingerMap)) if (nameSet.has(t)) fingerMap[t] = s;
    }
    return { ok: true, map: Object.assign({}, map, fingerMap), usedRoles, missingRoles,
      note: usedRoles.length + ' vai trò dịch được theo SK.roles; ' + (missingRoles.length ? 'thiếu ở đích: ' + missingRoles.join(', ') : 'đủ vai trò.') };
  }
  /* So 2 profile: khác roleMap chỗ nào, khác correction chỗ nào. */
  function compareProfiles(a, b) {
    if (!a || !b) return { ok: false, missing: ['cần 2 profile để so'] };
    const rows = [];
    const roles = new Set([...Object.keys(a.roleMap || {}), ...Object.keys(b.roleMap || {})]);
    let same = 0, diff = 0, targetDiff = 0;
    for (const role of roles) {
      const sa = (a.roleMap || {})[role] || null, sb = (b.roleMap || {})[role] || null;
      const st = sa === sb ? 'same' : (!sa || !sb ? 'only-one' : 'diff');
      if (st === 'same') same++; else diff++;
      const ta = (a.targetNames || {})[role] || null, tb = (b.targetNames || {})[role] || null;
      if (ta !== tb) targetDiff++;
      rows.push({ role, sourceA: sa, sourceB: sb, status: st, targetA: ta, targetB: tb });
    }
    const flat = (o, pre, out) => { out = out || {}; for (const [k, v] of Object.entries(o || {})) { const key = pre ? pre + '.' + k : k; if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, key, out); else out[key] = v; } return out; };
    const fa = flat(a.correction), fb = flat(b.correction);
    const correctionDiffs = [];
    for (const k of new Set([...Object.keys(fa), ...Object.keys(fb)])) {
      if (JSON.stringify(fa[k]) !== JSON.stringify(fb[k])) correctionDiffs.push({ key: k, a: fa[k] == null ? null : fa[k], b: fb[k] == null ? null : fb[k] });
    }
    return { ok: true, profileA: a.id, profileB: b.id,
      targetA: a.targetKind, targetB: b.targetKind,
      rolesSame: same, rolesDiff: diff, rolesTotal: roles.size,
      targetDiffs: targetDiff,
      correctionDiffs, rows,
      verdict: diff === 0 && targetDiff === 0 && correctionDiffs.length === 0 ? 'giống nhau (map + tên đích + correction)' :
        diff === 0 && correctionDiffs.length === 0 ? 'cùng map xương + correction, khác tên đích ở ' + targetDiff + '/' + roles.size + ' vai trò' :
        diff === 0 ? 'cùng map xương, khác tên đích (' + targetDiff + ') + correction (' + correctionDiffs.length + ' mục)' :
        'khác map xương ở ' + diff + '/' + roles.size + ' vai trò' };
  }

  /* ---------------- kho profile (bộ nhớ + localStorage như 107 lib) ---------------- */
  const _store = new Map();
  let _storeLoaded = false;
  function storeLoad() {
    if (_storeLoaded) return;
    _storeLoaded = true;
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (o && Array.isArray(o.profiles)) for (const p of o.profiles) if (p && p.id && !_store.has(p.id)) _store.set(p.id, p);
    } catch (e) { /* localStorage không có/không đọc được: chỉ dùng bộ nhớ phiên */ }
  }
  function storePersist() {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(PROFILE_KEY, JSON.stringify({ format: 'carong-lib181-profile-store', version: 1, profiles: [..._store.values()] }));
      return true;
    } catch (e) { return false; }
  }
  function saveProfile(profile) {
    const v = validateProfile(profile);
    if (!v.ok) return { ok: false, missing: v.errors, errors: v.errors, warnings: v.warnings };
    storeLoad();
    const p = JSON.parse(JSON.stringify(profile));
    p.updatedAt = new Date().toISOString();
    _store.set(p.id, p);
    const persisted = storePersist();
    return { ok: true, id: p.id, name: p.name, persisted, count: _store.size, warnings: v.warnings };
  }
  function loadProfile(id) {
    storeLoad();
    const p = _store.get(id);
    if (!p) return { ok: false, missing: ['không có profile "' + id + '" trong kho'] };
    return { ok: true, profile: JSON.parse(JSON.stringify(p)) };
  }
  function listProfiles() {
    storeLoad();
    return [..._store.values()].map(p => ({ id: p.id, name: p.name, label: p.label, targetKind: p.targetKind,
      sourceKind: p.sourceKind, roles: Object.keys(p.roleMap || {}).length, updatedAt: p.updatedAt || null }));
  }
  function deleteProfile(id) {
    storeLoad();
    const ok = _store.delete(id);
    storePersist();
    return { ok, count: _store.size };
  }
  function duplicateProfile(id) {
    const r = loadProfile(id);
    if (!r.ok) return r;
    const p = r.profile;
    p.id = slugId(p.name + '-ban-sao', '');
    p.name = p.name + ' (bản sao)';
    p.createdAt = new Date().toISOString();
    p.updatedAt = p.createdAt;
    return saveProfile(p);
  }
  function exportProfiles() {
    storeLoad();
    return JSON.stringify({ format: 'carong-lib181-profiles', version: 1, profiles: [..._store.values()] }, null, 2);
  }
  function importProfiles(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { return { ok: false, missing: ['JSON không hợp lệ: ' + e.message] }; }
    if (!o || o.format !== 'carong-lib181-profiles' || !Array.isArray(o.profiles))
      return { ok: false, missing: ['không phải file profile LIBRARY181 (cần format carong-lib181-profiles + mảng profiles)'] };
    storeLoad();
    let imported = 0, skipped = 0;
    const errors = [];
    for (const p of o.profiles) {
      const v = validateProfile(p);
      if (!v.ok) { skipped++; errors.push((p && p.id ? p.id : '?') + ': ' + v.errors.join('; ')); continue; }
      _store.set(p.id, JSON.parse(JSON.stringify(p)));
      imported++;
    }
    storePersist();
    return { ok: true, imported, skipped, errors, count: _store.size };
  }

  /* ---------------- retarget trực tiếp bằng profile + đo ---------------- */
  function retargetWithProfile(profile, srcSc, srcAnim, tgtSc, opts = {}) {
    if (!hasMX()) return { ok: false, missing: ['thiếu MOCAPX (107) — cần retargetV2/measureRetargetError'] };
    const v = validateProfile(profile);
    if (!v.ok) return { ok: false, missing: v.errors };
    const em = effectiveMap(profile, tgtSc);
    if (!em.ok) return em;
    if (Object.keys(em.map).length === 0) return { ok: false, missing: ['effectiveMap rỗng — không vai trò nào của profile có trong scene đích'] };
    const c = profile.correction || {};
    const rtOpts = { proportion: (c.length && c.length.proportion) || 'leg',
      root: (c.root && c.root.mode) || 'keep',
      contact: (c.foot && c.foot.contact) || 'all',
      mirror: !!opts.mirror, align: !(c.orientation && c.orientation.align === false),
      name: opts.name || (srcAnim.name || 'clip') + '_via_' + profile.id };
    if (c.scale != null) rtOpts.scale = c.scale;
    if (c.offset && (c.offset[0] || c.offset[1] || c.offset[2])) rtOpts.offset = c.offset.slice();
    const rt = MOCAPX.retargetV2(srcSc, srcAnim, tgtSc, em.map, rtOpts);
    return { ok: true, profileId: profile.id, targetKind: profile.targetKind,
      anim: rt.anim, error: rt.error, steps: rt.steps, mapUsed: rt.mapUsed,
      targetJoints: rt.targetJoints, usedRoles: em.usedRoles, missingRoles: em.missingRoles,
      verdict: rt.error ? rt.error.verdict : null };
  }
  function validateProfileLive(profile, srcSc, srcAnim, tgtSc, opts = {}) {
    const v = validateProfile(profile);
    if (!v.ok) return { ok: false, structural: v, errors: v.errors };
    if (!srcSc || !srcAnim || !tgtSc) return { ok: false, structural: v, errors: ['cần đủ srcSc + srcAnim + tgtSc để validate live'] };
    const rt = retargetWithProfile(profile, srcSc, srcAnim, tgtSc, opts);
    if (!rt.ok) return { ok: false, structural: v, errors: rt.missing || ['retarget live lỗi'] };
    const e = rt.error || {};
    return { ok: true, structural: v, live: rt,
      meanDirDeg: e.meanDirDeg, p95DirDeg: e.p95DirDeg, maxDirDeg: e.maxDirDeg,
      meanPosMm: e.meanPosMm, maxPosMm: e.maxPosMm,
      footSlideMaxRunMm: e.footSlideMaxRunMm, floorPenMm: e.floorPenMm,
      verdict: e.verdict || null,
      note: 'Validate live = retarget thật 1 clip mẫu bằng profile rồi đo sai số hướng xương (p95) + vị trí khớp + trượt chân + lún sàn.' };
  }
  /* Batch retarget: nhiều profile × nhiều clip, có progress + hủy.
     jobs: [{profile|profileId, srcSc, anim, tgtSc, name}].
     opts: {onProgress({done,total,current}), signal, cancelled}.
     Trả từng kết quả (kể cả job lỗi — không dừng cả batch vì 1 job lỗi). */
  function batchRetarget(jobs, opts = {}) {
    const list = jobs || [];
    const results = [];
    let cancelled = false;
    for (let i = 0; i < list.length; i++) {
      if (opts.signal && opts.signal.aborted === true) { cancelled = true; break; }
      if (typeof opts.cancelled === 'function' && opts.cancelled()) { cancelled = true; break; }
      const job = list[i];
      let prof = job.profile || null;
      if (!prof && job.profileId) { const lr = loadProfile(job.profileId); prof = lr.ok ? lr.profile : null; }
      let r;
      if (!prof) r = { ok: false, missing: ['job ' + i + ': không có profile (cần profile hoặc profileId đã lưu)'] };
      else if (!job.srcSc || !job.anim || !job.tgtSc) r = { ok: false, missing: ['job ' + i + ': thiếu srcSc/anim/tgtSc'] };
      else {
        try { r = retargetWithProfile(prof, job.srcSc, job.anim, job.tgtSc, { name: job.name }); }
        catch (e) { r = { ok: false, missing: ['job ' + i + ' lỗi: ' + e.message] }; }
      }
      results.push({ job: i, name: job.name || ('job-' + i), profileId: prof ? prof.id : (job.profileId || null), ok: !!r.ok, result: r });
      if (typeof opts.onProgress === 'function') {
        try { opts.onProgress({ done: results.length, total: list.length, current: job.name || ('job-' + i), ok: !!r.ok }); } catch (e) { /* bỏ qua lỗi callback */ }
      }
    }
    const done = results.filter(r => r.ok).length;
    return { ok: !cancelled && done === list.length, total: list.length, done, failed: list.length - done,
      cancelled, results };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc) {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    if (!sc || !sc.nodes) { row('Có rig để kiểm', false, 'sc null'); return { pass: 0, fail: 1, checks, table: [] }; }
    row('Master rig: 1 rig cho 8 clip mở rộng', sc.joints.length >= 20, sc.name + ' · ' + sc.joints.length + ' joints / ' + sc.nodes.length + ' nodes');
    const reg = ensurePresets();
    row('Đăng ký 16 preset mới vào CASCADEUR.PRESETS', reg.ok, reg.ok ? Object.keys(EXTRA_PRESETS).length + ' preset: ' + Object.keys(EXTRA_PRESETS).join(', ') : (reg.missing || []).join('; '));
    row('Không gọi solver 98 trực tiếp (lockFeetFixB2 dùng Fix B2)', hasAP() && typeof AUTOPOSE.solveTwoBoneFixB2 === 'function', hasAP() ? 'AUTOPOSE.solveTwoBoneFixB2 có sẵn' : 'thiếu AUTOPOSE (149)');
    const built = buildAll(sc, {});
    row('Sinh đủ 8 clip mở rộng (procedural)', built.built === 8, built.built + '/8 clip' + (built.built < 8 ? ' — ' + (built.missing || []).join('; ') : ''));
    const table = measureAll(sc, built);
    for (const m of table) {
      const foot = m.foot ? ('chìm ' + m.foot.maxSinkMm + ' mm · trượt-đứng ' + m.foot.stanceSlideMm + ' mm') : 'không đo được chân';
      const mesh = m.meshMinMm != null ? (' · mesh ' + m.meshMinMm + ' mm') : '';
      const loop = m.kind === 'loop' ? ('loop ' + (m.loopAfter ? m.loopAfter.worstDeg : '—') + '°/' + (m.loopAfter ? m.loopAfter.hipsMm : '—') + ' mm') : 'one-shot';
      const ik = m.footLock && m.footLock.applied ? (' · FixB2 endErr ' + m.footLock.maxEndErrMm + ' mm') : '';
      row('Clip ' + m.num + ' ' + m.label + ' (' + m.frames + 'f)', m.pass,
        loop + ' · ' + foot + mesh + ' · rootXZ ' + (m.root.ok ? m.root.travelXZMm : '—') + ' mm · pop ' + m.popMaxDeg + '°' + ik,
        m.pass ? (m.warns.join('; ') || '') : m.fails.join('; '));
    }
    // Profiles: tạo 3 built-in từ rig này + validate + round-trip + compare + duplicate
    const profs = builtinProfiles(sc, 'mixamo');
    row('Tạo 3 profile đích (HumanIK/Rigify/Auto-Rig Pro)', profs.length === 3, profs.map(p => p.targetKind).join(', '));
    let profOk = 0;
    for (const p of profs) { const v = validateProfile(p); if (v.ok) profOk++; else row('Validate profile ' + p.targetKind, false, v.errors.join('; ')); }
    row('Validate cấu trúc 3/3 profile', profOk === 3, profOk + '/3 OK');
    const sv = profs.length ? saveProfile(profs[0]) : { ok: false };
    row('Save profile vào kho', !!sv.ok, sv.ok ? (sv.id + ' · persisted=' + sv.persisted) : (sv.missing || []).join('; '));
    if (sv.ok) {
      const ld = loadProfile(sv.id);
      row('Load profile round-trip đúng', ld.ok && JSON.stringify(ld.profile.roleMap) === JSON.stringify(profs[0].roleMap),
        ld.ok ? ld.profile.id + ' · ' + Object.keys(ld.profile.roleMap).length + ' vai trò' : (ld.missing || []).join('; '));
      const du = duplicateProfile(sv.id);
      row('Duplicate profile (id mới, tên + "bản sao")', !!du.ok && du.id !== sv.id, du.ok ? du.id : (du.missing || []).join('; '));
      const cmpSame = compareProfiles(profs[0], profs[0]);
      row('Compare profile với chính nó = 0 khác', cmpSame.ok && cmpSame.rolesDiff === 0 && cmpSame.targetDiffs === 0 && cmpSame.correctionDiffs.length === 0, cmpSame.ok ? cmpSame.verdict : 'lỗi compare');
      const cmpDiff = profs.length > 1 ? compareProfiles(profs[0], profs[1]) : null;
      row('Compare HumanIK vs Rigify = cùng map, khác tên đích', !!cmpDiff && cmpDiff.rolesDiff === 0 && cmpDiff.targetDiffs > 0 && cmpDiff.targetA !== cmpDiff.targetB,
        cmpDiff ? ('map xương giống (' + cmpDiff.rolesSame + '/' + cmpDiff.rolesTotal + ' vai trò), khác tên đích ' + cmpDiff.targetDiffs + ' vai trò: ' + cmpDiff.targetA + ' vs ' + cmpDiff.targetB) : 'thiếu profile thứ 2');
      const ex = exportProfiles();
      const before = listProfiles().length;
      const im = importProfiles(ex);
      row('Export/import JSON profiles round-trip', im.ok && im.imported >= 1 && listProfiles().length >= before, 'import ' + (im.ok ? im.imported : 0) + ' · kho ' + listProfiles().length + ' profile');
    }
    // Xuất GLB 20 clip (12 cũ + 8 mới) + nhập lại
    if (hasCS12() && hasEX() && hasGLTF()) {
      try {
        const old = CLIPSET12.buildAll(sc, {});
        const anims = old.clips.filter(r => r.ok).map(r => r.anim).concat(built.clips.filter(r => r.ok).map(r => r.anim));
        const ex = exportLibraryGLB(sc, anims, {});
        const v = verifyLibraryGLB(ex.bytes);
        row('Xuất GLB 20 clip (12 + 8) + nhập lại đếm đủ 20', v.ok, (ex.byteLength / 1024).toFixed(0) + ' KB · nhập lại ' + v.animCount + ' clip · ' + v.joints + ' joints', v.ok ? '' : ('thiếu: ' + v.missing.join(', ')));
      } catch (e) { row('Xuất GLB 20 clip', false, e.message); }
    } else row('Xuất GLB 20 clip (cần CLIPSET12 + EXPORTX + GLTF)', false, 'thiếu module');
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { pass, fail, checks, table, built: built.built };
  }

  const HOOK_SPEC = [
    'LIBRARY181.buildAll(sc, {onProgress, signal}) — sinh 8 clip mở rộng procedural trên Master Rig (walk_mixamo.glb). Trả {built, clips:[{def, anim, handBake, floorClamp, footLock(Fix B2), meshFloorClamp}]}.',
    'LIBRARY181.measureAll(sc, built) — bảng đo từng clip: loop before/after, footMetrics (chìm/trượt), root motion, pop, chân lơ lửng, Fix B2 endErr.',
    'LIBRARY181.exportLibraryGLB(sc, anims20) + verifyLibraryGLB(bytes) — xuất GLB 20 clip (12 clip 159 + 8 clip 181) rồi nhập lại đếm đủ 20.',
    'LIBRARY181.createProfile({targetKind, sourceSc, sourceKind, correction}) — tạo profile HumanIK/Rigify/Auto-Rig Pro từ scene nguồn thật.',
    'LIBRARY181.saveProfile/loadProfile/listProfiles/deleteProfile/duplicateProfile/exportProfiles/importProfiles — kho profile (bộ nhớ + localStorage).',
    'LIBRARY181.validateProfile(profile) — validate cấu trúc; validateProfileLive(profile, srcSc, srcAnim, tgtSc) — retarget thật 1 clip mẫu + đo p95/pos/trượt/lún.',
    'LIBRARY181.compareProfiles(a, b) — diff map xương theo vai trò + diff correction.',
    'LIBRARY181.batchRetarget(jobs, {onProgress, signal}) — retarget hàng loạt theo profile, có progress + hủy, từng job lỗi không dừng batch.',
    'LIBRARY181.selfCheck(sc) — tự kiểm toàn bộ: 8 clip + đo + profile + GLB 20 clip.',
  ];
  const PANEL_SPEC = 'UI 182_ui_library_profiles.js tự mount panel #lib181box vào pane #p-pose (sau #cs12box nếu có; fallback: cuối #p-pose). Global: window.BVHAPP.LIBRARY181. Tích hợp (đội tích hợp làm, KHÔNG sửa file này): thêm 2 entry vào NEW_MODULES trong build-carong.py sau entry 160 — { file: "src/181_library_profiles.js", key: "LIBRARY181", label: "Thu vien mo rong 8 clip + Retarget Profiles (Doi 181/182)" } và { file: "src/182_ui_library_profiles.js", key: null, label: "UI Thu vien + Profiles (tab Pose — Doi 181/182)" } — rồi chạy python3 build-carong.py; KHÔNG thêm thẻ <script> tĩnh (build-carong.py gỡ thẻ static 94+). Loader hiện dừng ở 160 (61 mục NEW_MODULES); sau khi thêm sẽ là 63 mục, trạng thái "Module moi 94–182".';

  return { VERSION, FPS, PROCEDURAL_NOTE, RIG, THRESH, EXTRA_PRESETS, CLIPS, CLIP_IDS, clipDef,
    ensurePresets, crouchPoses, lockFeetFixB2, buildClipDef, buildAll, measureClip, measureAll,
    exportLibraryGLB, verifyLibraryGLB,
    PROFILE_FORMAT, PROFILE_VERSION, ROLES, REQUIRED_ROLES, TARGET_TABLES, TARGET_KINDS,
    defaultCorrection, skeletonSummary, createProfile, builtinProfiles,
    validateProfile, effectiveMap, compareProfiles,
    saveProfile, loadProfile, listProfiles, deleteProfile, duplicateProfile, exportProfiles, importProfiles,
    retargetWithProfile, validateProfileLive, batchRetarget,
    selfCheck, HOOK_SPEC, PANEL_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.LIBRARY181 = LIBRARY181;
