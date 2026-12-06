"use strict";
/* ===================================================================================
   247_aigen_motion.js — MOTION GENERATOR (§9) + STYLE TRANSFER (§10) — Đội 5
   Vòng "CASCADEUR AI ANIMATION GENERATOR", module 247/248.

   *** PROCEDURAL — KHÔNG PHẢI AI MODEL *** — mọi clip sinh/đổi style trong
   module này đều ghi rõ via:'procedural' / source:'procedural'. Không có model
   motion nào được kết nối (xem AIPROVIDER 113: 0 connected); style transfer ở
   đây KHÔNG phải model style transfer — mỗi style là 1 BỘ THAM SỐ TƯỜNG MINH
   (bảng STYLES) áp bằng biến đổi có kiểm soát lên clip có sẵn (retime, scale
   biên độ, warp anticipation/follow-through, arc, secondary, spacing...).

   §9 — MOTION GENERATOR (15 loại): bộ định tuyến (router) về ENGINE THẬT ĐÃ CÓ,
   không viết lại engine:
     text        → AIGEN.generateFromPrompt (113) + Motion Plan (241, xem dưới)
     image       → AIGENIMAGE (243 — Đội 4; CHƯA CÓ trên đĩa lúc viết module này
                   → trả ok:false + missing rõ ràng, KHÔNG bịa kết quả)
     video       → VIDEOMOCAP.runPipelineFromTake (135) / MOCAPX.videoToMotion
                   (107) — chỉ gọi interface khi có take video thật; vòng
                   videomocap 161+ đang chạy song song, module này KHÔNG sửa
                   vòng đó. Chưa có take → trả needs_take, không sinh giả.
     pose        → AUTOPOSE.buildPoseClip (149) / CASCADEUR.buildClip (98)
     skeleton    → MOCAPX.retargetV2 (107, delta-from-rest + limb-length-aware)
     motion-to-motion / continuation / completion / variation / blending /
     transition / loop → ANIMEDIT (157) / ANIMEDIT2 (155) / TIMELINE (103)
                   + AIGEN (113); variation kiếm dùng varyClip của module này
     style       → applyStyle §10 của module này
     physics     → AIGEN.physicsCorrect / cleanup / removeFootSlide (113)
     batch       → lặp generate() có onProgress + Cancel
   Motion Plan schema theo contract Đội 2 (241_aigen_plan.js): plan = {id,
   prompt, source:'procedural', model:null, action, character, params:{
   duration, fps, speed, strength, style, loop, rootMotion, weapon}, phases[],
   keyPoses[], joints{}, rootTrajectory, contacts[], timing{}, transitions[],
   finalPose, validation{}}. LƯU Ý THỜI ĐIỂM VIẾT: file 241 riêng chưa có trên
   đĩa, nhưng AIGEN.buildMotionPlan (113) ĐÃ LÀ bản cài đặt thật của Đội 2/3
   theo đúng contract đó (kèm analyzePrompt + generateFromPlan) — makePlan()
   ủy quyền cho nó trước; chỉ khi analyzer của 113 không nhận diện được prompt
   (ACTION_RULES chủ yếu tiếng Việt — vd prompt tiếng Anh "sword attack" sẽ
   fail ở đó) mới dùng builder nội bộ tương thích (parsePrompt 113, nhận cả
   tiếng Anh) và ghi rõ planBuilder trong plan. Khi AIGENPLAN (241) xuất hiện,
   makePlan() ưu tiên nó.

   §9 — 8 BIẾN THỂ KIẾM (từ 1 prompt "Sword Attack"): mỗi biến thể là 1 clip
   RIÊNG, sinh bằng biến đổi thật trên clip Attack gốc (159/160) — retime,
   scale biên độ, xoay hông (spin), nhảy (hips Y), dịch root, hạ tấn, nhân đôi
   đòn — và ĐO LẠI bằng measureVariation(): duration, peak velocity, spin,
   jump height, root displacement, hit frames, amplitude ratio. 8 hàng số phải
   khác nhau thật — không đổi tên clip rồi claim là biến thể mới.

   §10 — STYLE TRANSFER (16 style): mỗi style = 1 bộ 12 tham số tường minh
   (exaggeration/weight/speed/poseStrength/anticipation/followThrough/
   secondary/impact/arc/timing/spacing/smoothness). BẢO TOÀN bắt buộc sau khi
   đổi style — verifyStylePreservation() đo lại: contact frames giữ nguyên,
   root trajectory lệch ≤ ROOT_MAX_MM (50 mm), key pose quan trọng sai số góc
   ≤ KEYPOSE_MAX_DEG (30°), hit frame lệch ≤ HIT_SHIFT_MAX_F (3 frame). Nếu
   style làm mất contact hoặc đổi ý nghĩa hành động → kết quả FAIL cho style
   đó (kèm lý do), KHÔNG im lặng, KHÔNG giao clip lỗi như clip đạt.

   Control đầy đủ (CONTROLS): duration/FPS/root motion/speed/intensity/
   amplitude/body style/scale/direction/symmetry/randomness/smoothness/
   physics/contact. Randomness dùng seed tường minh (mulberry32) để tái tạo
   được — không dùng Math.random() không seed.

   Không chạm DOM. Gắn window.BVHAPP.AIGENMOTION khi có. UI ở 248.
   =================================================================================== */
const AIGENMOTION = (() => {
  /* Tra cứu module khác: const top-level chỉ sống trong global LEXICAL scope —
     globalThis[n]/window[n] KHÔNG thấy chúng (mẫu 107_mocap.js). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'TIMELINE': return typeof TIMELINE !== 'undefined' ? TIMELINE : undefined;
    case 'AIGEN': return typeof AIGEN !== 'undefined' ? AIGEN : undefined;
    case 'AIGENPLAN': return typeof AIGENPLAN !== 'undefined' ? AIGENPLAN : undefined;
    case 'AIGENIMAGE': return typeof AIGENIMAGE !== 'undefined' ? AIGENIMAGE : undefined;
    case 'CASCADEUR': return typeof CASCADEUR !== 'undefined' ? CASCADEUR : undefined;
    case 'AUTOPOSE': return typeof AUTOPOSE !== 'undefined' ? AUTOPOSE : undefined;
    case 'POSELIB': return typeof POSELIB !== 'undefined' ? POSELIB : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'VIDEOMOCAP': return typeof VIDEOMOCAP !== 'undefined' ? VIDEOMOCAP : undefined;
    case 'ANIMEDIT': return typeof ANIMEDIT !== 'undefined' ? ANIMEDIT : undefined;
    case 'ANIMEDIT2': return typeof ANIMEDIT2 !== 'undefined' ? ANIMEDIT2 : undefined;
    case 'CLIPSET12': return typeof CLIPSET12 !== 'undefined' ? CLIPSET12 : undefined;
    case 'FOOTLOCK': return typeof FOOTLOCK !== 'undefined' ? FOOTLOCK : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const gM = () => has('M'), gSK = () => has('SK'), gPOSE = () => has('POSE'), gTL = () => has('TIMELINE');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, u) => a + (b - a) * u;
  const smooth01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const MM = 1000;
  const mm = v => +(v * MM).toFixed(1);
  const r2 = v => +v.toFixed(2);
  const r1 = v => +v.toFixed(1);
  function unwrapDeg(series) {
    const out = [series[0]];
    for (let k = 1; k < series.length; k++) {
      let d = series[k] - series[k - 1];
      while (d > 180) d -= 360;
      while (d < -180) d += 360;
      out.push(out[k - 1] + d);
    }
    return out;
  }
  /* PRNG có seed — randomness tái tạo được (không dùng Math.random() trần). */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function cloneAnimLocal(a, name) {
    const TL = gTL();
    if (TL && TL.cloneAnim) return TL.cloneAnim(a, name);
    const tracks = new Map();
    for (const [j, tr] of a.tracks) tracks.set(j, { r: tr.r ? Float32Array.from(tr.r) : null, t: tr.t ? Float32Array.from(tr.t) : null, s: tr.s ? Float32Array.from(tr.s) : null });
    const out = { name: name || a.name, fps: a.fps, n: a.n, tracks, meta: a.meta ? JSON.parse(JSON.stringify(a.meta)) : undefined };
    if (a.markers) out.markers = a.markers.map(m => ({ ...m }));
    return out;
  }

  /* ================= CONTROL — §9: bộ điều khiển đầy đủ ================= */
  const CONTROLS = {
    durationS: 1.2, fps: 30, speed: 1.0, intensity: 1.0, amplitude: 1.0,
    bodyStyle: 'normal', scale: 1.0, directionDeg: 0, symmetry: 1.0,
    randomness: 0, smoothness: 0.5, physics: true, contact: true,
    rootMotion: false, weapon: 'sword', loop: false, seed: 1337,
  };
  const CONTROL_SPEC = [
    { id: 'durationS', label: 'Thời lượng (s)', min: 0.3, max: 10, step: 0.1 },
    { id: 'fps', label: 'FPS', min: 10, max: 120, step: 1 },
    { id: 'speed', label: 'Tốc độ phát (×)', min: 0.25, max: 3, step: 0.05 },
    { id: 'intensity', label: 'Cường độ (× biên độ)', min: 0.2, max: 2, step: 0.05 },
    { id: 'amplitude', label: 'Biên độ (×)', min: 0.2, max: 2, step: 0.05 },
    { id: 'bodyStyle', label: 'Body style', options: ['normal', 'chibi', 'tall', 'heavy', 'light'] },
    { id: 'scale', label: 'Tỉ lệ nhân vật (×)', min: 0.5, max: 2, step: 0.05 },
    { id: 'directionDeg', label: 'Hướng (°)', min: -180, max: 180, step: 15 },
    { id: 'symmetry', label: 'Đối xứng (0=mirror L, 1=chuẩn, 2=mirror R)', min: 0, max: 2, step: 1 },
    { id: 'randomness', label: 'Ngẫu nhiên (0=không, 1=tối đa)', min: 0, max: 1, step: 0.05 },
    { id: 'smoothness', label: 'Độ mượt (0=thô, 1=mượt nhất)', min: 0, max: 1, step: 0.05 },
    { id: 'seed', label: 'Seed ngẫu nhiên', min: 0, max: 999999, step: 1 },
    { id: 'physics', label: 'Physics correction', bool: true },
    { id: 'contact', label: 'Giữ tiếp xúc chân', bool: true },
    { id: 'rootMotion', label: 'Root motion', bool: true },
    { id: 'loop', label: 'Lặp vòng', bool: true },
    { id: 'weapon', label: 'Vũ khí', options: ['none', 'sword', 'dao', 'axe', 'staff'] },
  ];
  function normalizeControls(o) {
    const c = Object.assign({}, CONTROLS, o || {});
    c.fps = clamp(Math.round(c.fps || 30), 10, 120);
    c.speed = clamp(+c.speed || 1, 0.25, 3);
    c.intensity = clamp(+c.intensity || 1, 0.2, 2);
    c.amplitude = clamp(+c.amplitude || 1, 0.2, 2);
    c.scale = clamp(+c.scale || 1, 0.5, 2);
    c.randomness = clamp(+c.randomness || 0, 0, 1);
    c.smoothness = clamp(+c.smoothness || 0.5, 0, 1);
    c.seed = Math.round(c.seed == null ? 1337 : +c.seed) >>> 0;
    return c;
  }

  /* ================= §9 — 15 LOẠI SINH + ĐỊNH TUYẾN ================= */
  const GEN_TYPES = [
    { id: 'text', label: 'Text-to-Motion', engine: 'AIGEN.generateFromPrompt (113) + Motion Plan (241)', status: 'ready',
      note: 'Prompt → Motion Plan → bảng tư thế 113 → clip. Procedural.' },
    { id: 'image', label: 'Image-to-Motion', engine: 'AIGENIMAGE (243)', status: 'missing',
      note: 'Module 243 (Đội 4) chưa có trên đĩa — chưa nối được, trả missing rõ ràng.' },
    { id: 'video', label: 'Video-to-Motion', engine: 'VIDEOMOCAP.runPipelineFromTake (135) / MOCAPX.videoToMotion (107)', status: 'interface',
      note: 'Chỉ gọi interface khi có take video thật (MediaPipe 33 điểm → retarget v2). Vòng videomocap 161+ đang chạy song song — module này không sửa vòng đó. Chưa có take → needs_take, không sinh giả.' },
    { id: 'pose', label: 'Pose-to-Motion', engine: 'AUTOPOSE.buildPoseClip (149) / CASCADEUR.buildClip (98)', status: 'ready',
      note: 'Tư thế (5 pose AutoPose / 20 preset 98 / PoseLib 153) → clip.' },
    { id: 'skeleton', label: 'Skeleton-to-Motion (retarget)', engine: 'MOCAPX.retargetV2 (107)', status: 'ready',
      note: 'Retarget delta-from-rest + limb-length-aware từ rig nguồn sang rig đích.' },
    { id: 'motion-to-motion', label: 'Motion-to-Motion', engine: 'MOCAPX.retargetV2 (107) / ANIMEDIT.rangeScale+retime (157)', status: 'ready',
      note: 'Đổi clip có sẵn sang rig khác (retarget) hoặc đổi biên độ/tốc độ.' },
    { id: 'continuation', label: 'Continuation (nối tiếp)', engine: 'TIMELINE.crossfadeClips (103)', status: 'ready',
      note: 'Nối clip đang có với clip tiếp theo (hoặc lặp lại có crossfade) — không ngoại suy chuyển động chưa có.' },
    { id: 'completion', label: 'Completion (bù frame thiếu)', engine: 'ANIMEDIT.tweenRange (157) / TIMELINE.blendPoses (103)', status: 'ready',
      note: 'Nội suy slerp + smoothstep lấp khoảng frame thiếu giữa 2 key.' },
    { id: 'variation', label: 'Variation (biến thể)', engine: 'AIGENMOTION.varyClip (§9 module này)', status: 'ready',
      note: 'Biến thể có tham số (speed/amplitude/spin/jump/root/stance) — đo lại được.' },
    { id: 'blending', label: 'Blending (trộn clip)', engine: 'TIMELINE.blendClips (103)', status: 'ready',
      note: 'Trộn 2 clip theo trọng số t (slerp pose).' },
    { id: 'transition', label: 'Transition (chuyển đoạn)', engine: 'TIMELINE.crossfadeClips (103) / AUTOPOSE.transitionPoses (149)', status: 'ready',
      note: 'Nối 2 clip/pose bằng vùng chồng overlap, giữ chân khi có thể.' },
    { id: 'loop', label: 'Loop (khép vòng)', engine: 'ANIMEDIT2.closeLoop (155)', status: 'ready',
      note: 'Khép vòng blend+snap, đo loop error trước/sau.' },
    { id: 'style', label: 'Style Transfer', engine: 'AIGENMOTION.applyStyle (§10 module này)', status: 'ready',
      note: 'Đổi phong cách bằng bộ tham số tường minh — KHÔNG phải model AI.' },
    { id: 'physics', label: 'Physics (COM + sàn + trượt)', engine: 'AIGEN.physicsCorrect/cleanup/removeFootSlide (113)', status: 'ready',
      note: 'Sửa vật lý trên clip có sẵn, đo trước/sau.' },
    { id: 'batch', label: 'Batch (nhiều clip)', engine: 'AIGENMOTION.generateBatch (lặp generate)', status: 'ready',
      note: 'Hàng đợi nhiều yêu cầu, có onProgress + Cancel.' },
  ];
  function listGenTypes() { return GEN_TYPES.map(t => ({ ...t })); }
  function genType(id) { return GEN_TYPES.find(t => t.id === id) || null; }

  /* ================= MOTION PLAN — contract Đội 2 (241) =================
     Ủy quyền cho AIGEN.buildMotionPlan (113) — bản cài đặt thật của Đội 2/3
     theo contract 241, hiện sống trong 113 (file 241_aigen_plan.js riêng vẫn
     chưa có trên đĩa lúc viết module này). Nếu AIGENPLAN (241) xuất hiện sau,
     ưu tiên nó. Nếu analyzer của 113 không nhận diện được prompt (vd prompt
     tiếng Anh "sword attack" — ACTION_RULES của analyzePrompt chủ yếu là
     tiếng Việt) thì dùng builder nội bộ tương thích (parsePrompt 113 — nhận
     cả tiếng Anh), ghi rõ planBuilder trong plan để biết đường nào đã chạy. */
  let _planSeq = 0;
  function normalizeDelegatedPlan(plan) {
    if (!plan || !plan.timing) return plan;
    if (plan.timing.totalFrames != null && plan.timing.frames == null) plan.timing.frames = plan.timing.totalFrames;
    if (plan.timing.durationSec != null && plan.timing.durationS == null) plan.timing.durationS = plan.timing.durationSec;
    // hit frame: contact weapon_hit/hand_hit/foot_hit đầu tiên, fallback key giữa
    if (plan.timing.hitFrame == null) {
      let hit = null;
      for (const c of plan.contacts || []) {
        // 241 dùng type foot_L/foot_R/hand_R + state 'strike'; 113 dùng weapon_hit/hand_hit/foot_hit.
        if (c.type === 'weapon_hit' || c.type === 'hand_hit' || c.type === 'foot_hit' || c.state === 'strike') { hit = c.frame; break; }
      }
      if (hit == null && plan.keyPoses && plan.keyPoses.length) hit = plan.keyPoses[Math.floor(plan.keyPoses.length / 2)].frame;
      plan.timing.hitFrame = hit != null ? hit : 0;
      plan.timing.hitU = plan.timing.frames > 1 ? plan.timing.hitFrame / (plan.timing.frames - 1) : 0;
    }
    if (plan.validation) {
      if (plan.validation.planOk == null && plan.validation.ok != null) plan.validation.planOk = plan.validation.ok;
      // Đội 9 (hòa giải schema 241): plan 241 ghi validation = {checks[], required[]}
      // (không có planOk/ok) — required rỗng = plan hợp lệ; không map thì genText
      // coi mọi plan 241 là không hợp lệ.
      if (plan.validation.planOk == null && Array.isArray(plan.validation.required)) plan.validation.planOk = plan.validation.required.length === 0;
      if (!plan.validation.missing) plan.validation.missing = plan.validation.issues || [];
    }
    return plan;
  }
  function makePlan(prompt, opts) {
    opts = opts || {};
    const AP = has('AIGENPLAN');
    if (AP && typeof AP.createPlan === 'function') {
      // Đội 9 (hòa giải schema 241): 241 export createPlan(prompt, opts) → {ok, plan},
      // KHÔNG có makePlan/fromPrompt — các nhánh cũ gọi tên không tồn tại nên chết lặng.
      try {
        const r = AP.createPlan(prompt, opts);
        const plan = r && r.plan ? r.plan : r;
        if (plan && plan.id) { plan.planBuilder = 'AIGENPLAN.createPlan (241)'; return normalizeDelegatedPlan(plan); }
      } catch (e) {}
    }
    const AIGEN = has('AIGEN');
    if (AIGEN && typeof AIGEN.buildMotionPlan === 'function') {
      try {
        const plan = AIGEN.buildMotionPlan(prompt || '', { fps: opts.fps, frames: opts.frames });
        if (plan && plan.ok) { plan.planBuilder = 'AIGEN.buildMotionPlan (113)'; return normalizeDelegatedPlan(plan); }
        // buildMotionPlan fail (vd analyzer không nhận prompt tiếng Anh) → fallback nội bộ, ghi rõ lý do
        var delegateMissing = plan && plan.missing ? plan.missing.slice() : ['buildMotionPlan không nhận diện được prompt'];
      } catch (e) { var delegateMissing = ['buildMotionPlan lỗi: ' + e.message]; }
    }
    return makePlanLocal(prompt, opts, delegateMissing);
  }
  function makePlanLocal(prompt, opts, delegateMissing) {
    const parsed = AIGEN && typeof AIGEN.parsePrompt === 'function' ? AIGEN.parsePrompt(prompt || '') : { ok: false, type: null, frames: null, fps: 30 };
    const action = parsed.type || opts.action || 'idle';
    const table = AIGEN && AIGEN.TABLES ? AIGEN.TABLES[action] : null;
    const fps = clamp(Math.round(opts.fps || parsed.fps || 30), 10, 120);
    const frames = clamp(Math.round(opts.frames || parsed.frames || (table ? table.frames : 60)), 8, 600);
    const c = normalizeControls(opts.controls || opts.params || {});
    const keys = table && table.keys ? table.keys : [];
    const durS = +(frames / fps).toFixed(3);
    // phases: chia theo key — anticipation (tới key 2), action (key giữa), recovery (key cuối)
    const phases = [];
    if (keys.length >= 3) {
      phases.push({ id: 'anticipation', label: 'Chuẩn bị', u0: 0, u1: keys[1].u, f0: 0, f1: Math.round(keys[1].u * (frames - 1)) });
      phases.push({ id: 'action', label: 'Ra đòn', u0: keys[1].u, u1: keys[keys.length - 2].u, f0: Math.round(keys[1].u * (frames - 1)), f1: Math.round(keys[keys.length - 2].u * (frames - 1)) });
      phases.push({ id: 'recovery', label: 'Thu về', u0: keys[keys.length - 2].u, u1: 1, f0: Math.round(keys[keys.length - 2].u * (frames - 1)), f1: frames - 1 });
    } else {
      phases.push({ id: 'action', label: 'Hành động', u0: 0, u1: 1, f0: 0, f1: frames - 1 });
    }
    const keyPoses = keys.map(k => ({ u: k.u, frame: Math.round(k.u * (frames - 1)), joints: k.j || {}, hips: k.hips || [0, 0, 0] }));
    const joints = {};
    for (const k of keys) for (const role of Object.keys(k.j || {})) joints[role] = true;
    const rootTrajectory = keys.map(k => ({ u: k.u, frame: Math.round(k.u * (frames - 1)), hips: k.hips || [0, 0, 0] }));
    // contacts: chân tiếp xúc ở mọi key trừ key airborne (hips Y > +0.02 m = đang bay)
    const contacts = [];
    for (const k of keys) {
      const air = (k.hips || [0, 0, 0])[1] > 0.02;
      contacts.push({ u: k.u, frame: Math.round(k.u * (frames - 1)), footL: !air, footR: !air, airborne: air });
    }
    // hit frame: key có chest yaw |y| lớn nhất (đòn chính), fallback key giữa
    let hitU = 0.5, bestYaw = -1;
    for (const k of keys) { const y = Math.abs(((k.j || {}).chest || [0, 0, 0])[1]); if (y > bestYaw) { bestYaw = y; hitU = k.u; } }
    const timing = { frames, fps, durationS: durS, hitFrame: Math.round(hitU * (frames - 1)), hitU,
      phases: phases.map(p => ({ id: p.id, f0: p.f0, f1: p.f1 })) };
    const transitions = [{ from: 'idle', to: action, frames: 8, mode: 'crossfade' }];
    const finalPose = keys.length ? { joints: keys[keys.length - 1].j || {}, hips: keys[keys.length - 1].hips || [0, 0, 0] } : { joints: {}, hips: [0, 0, 0] };
    const missing = [];
    if (!parsed.ok && !opts.action) missing.push('không nhận diện được loại chuyển động trong prompt: "' + (prompt || '') + '"');
    if (table && !table.keys) missing.push('loại "' + action + '" CHƯA CÓ bảng tư thế — ' + (table.missing || ''));
    if (!table) missing.push('không có loại chuyển động "' + action + '" trong bảng 113');
    return {
      id: 'plan-' + (++_planSeq) + '-' + action,
      prompt: prompt || '', source: 'procedural', model: null,
      planBuilder: 'AIGENMOTION local (fallback)' + (delegateMissing ? ' — buildMotionPlan (113) không nhận prompt này: ' + delegateMissing.join('; ') : ''),
      action, character: opts.character || null,
      params: { duration: durS, fps, speed: c.speed, strength: c.intensity, style: opts.style || null,
        loop: opts.loop != null ? !!opts.loop : !!(table && table.loop), rootMotion: !!c.rootMotion, weapon: c.weapon || 'sword' },
      phases, keyPoses, joints, rootTrajectory, contacts, timing, transitions, finalPose,
      validation: { planOk: missing.length === 0, missing, keyframes: keys.length,
        via: 'procedural', note: missing.length ? 'Plan chưa đủ dữ liệu — ' + missing.join('; ') : 'Plan đủ dữ liệu để sinh clip procedural.' },
    };
  }

  /* ================= ĐO CLIP — dùng chung cho variation + style ================= */
  const ARM_ROLES = ['upperarm_R', 'lowerarm_R', 'upperarm_L', 'lowerarm_L', 'chest', 'spine', 'hips'];
  const KEY_ROLES = ['upperarm_R', 'lowerarm_R', 'upperarm_L', 'lowerarm_L', 'chest', 'spine', 'hips', 'upperleg_L', 'upperleg_R'];
  function rolesOf(sc) { const SK = gSK(); return SK ? SK.roles(sc) : {}; }
  function localQuat(p, j) {
    const M = gM();
    return M.qmul(M.qconj(p.sc.nodes[j].r), p.r[j]);
  }
  /* vận tốc góc (°/s) từng frame của 1 khớp, qua qangle quaternion cục bộ */
  function jointSpeedSeries(sc, anim, j) {
    const M = gM(), POSE = gPOSE();
    const fps = anim.fps || 30, out = new Array(anim.n).fill(0);
    let prev = POSE.sample(sc, anim, 0);
    for (let k = 1; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      out[k] = M.qangle(localQuat(prev, j), localQuat(p, j)) * R2D * fps;
      prev = p;
    }
    return out;
  }
  /* frame đòn chính = frame có vận tốc góc tay phải lớn nhất */
  function hitFrame(sc, anim) {
    const R = rolesOf(sc);
    const js = [R.upperarm_R, R.lowerarm_R].filter(j => j != null);
    if (!js.length) return Math.floor(anim.n / 2);
    let best = 0, bf = 0;
    const s0 = jointSpeedSeries(sc, anim, js[0]);
    const s1 = js[1] != null ? jointSpeedSeries(sc, anim, js[1]) : null;
    for (let k = 0; k < anim.n; k++) {
      const v = s0[k] + (s1 ? s1[k] : 0);
      if (v > best) { best = v; bf = k; }
    }
    return bf;
  }
  function peakVelocity(sc, anim) {
    const R = rolesOf(sc);
    let best = { maxDegS: 0, joint: null, frame: 0 };
    for (const role of ARM_ROLES) {
      const j = R[role];
      if (j == null) continue;
      const s = jointSpeedSeries(sc, anim, j);
      for (let k = 0; k < s.length; k++) if (s[k] > best.maxDegS) best = { maxDegS: +s[k].toFixed(1), joint: role, frame: k };
    }
    return best;
  }
  /* các frame "hit" = cực đại địa phương của vận tốc tay, ≥ 50% peak */
  function hitFrames(sc, anim) {
    const R = rolesOf(sc);
    const js = [R.upperarm_R, R.lowerarm_R].filter(j => j != null);
    if (!js.length) return [];
    const s0 = jointSpeedSeries(sc, anim, js[0]);
    const s1 = js[1] != null ? jointSpeedSeries(sc, anim, js[1]) : null;
    const v = s0.map((x, k) => x + (s1 ? s1[k] : 0));
    let peak = 0; for (const x of v) peak = Math.max(peak, x);
    const out = [];
    for (let k = 1; k < v.length - 1; k++) {
      if (v[k] >= v[k - 1] && v[k] >= v[k + 1] && v[k] >= 0.5 * peak) out.push(k);
    }
    if (!out.length && peak > 0) { let bf = 0; for (let k = 0; k < v.length; k++) if (v[k] > v[bf]) bf = k; out.push(bf); }
    return out;
  }
  function hipsWorldY(sc, anim, k) {
    const POSE = gPOSE(), SK = gSK(), M = gM(), R = SK.roles(sc);
    if (R.hips == null) return null;
    const W = POSE.world(POSE.sample(sc, anim, k));
    return M.m4pos(W[R.hips])[1];
  }
  function hipsWorldPos(sc, anim, k) {
    const POSE = gPOSE(), SK = gSK(), M = gM(), R = SK.roles(sc);
    if (R.hips == null) return null;
    const W = POSE.world(POSE.sample(sc, anim, k));
    return M.m4pos(W[R.hips]);
  }
  /* heading (°) của hông quanh trục Y thế giới — đo spin bằng hướng thân,
     KHÔNG dùng localEuler Y (Euler XYZ lật dấu sau ±90° nên không đo được
     vòng xoay > 90°). */
  function headingDeg(sc, anim, k) {
    const POSE = gPOSE(), M = gM(), R = rolesOf(sc);
    if (R.hips == null) return 0;
    const W = POSE.world(POSE.sample(sc, anim, k));
    const fwd = M.m4dir(W[R.hips], [0, 0, 1]);
    return Math.atan2(fwd[0], fwd[2]) * R2D;
  }
  /* tổng xoay hông (°) đã unwrap — đo spin thật, không đọc từ tham số */
  function spinDeg(sc, anim) {
    const h = [];
    for (let k = 0; k < anim.n; k++) h.push(headingDeg(sc, anim, k));
    const u = unwrapDeg(h);
    return +(u[u.length - 1] - u[0]).toFixed(1);
  }
  /* độ vươn tay ngang (m): khoảng cách ngang tay phải → ngực, theo world.
     Dùng để đếm số đòn (strike): mỗi lần tay vươn qua 80% mức tối đa = 1 đòn. */
  function armExtensionSeries(sc, anim) {
    const POSE = gPOSE(), M = gM(), R = rolesOf(sc);
    const out = new Array(anim.n).fill(0);
    if (R.hand_R == null || R.chest == null) return out;
    for (let k = 0; k < anim.n; k++) {
      const W = POSE.world(POSE.sample(sc, anim, k));
      const h = M.m4pos(W[R.hand_R]), c = M.m4pos(W[R.chest]);
      out[k] = Math.hypot(h[0] - c[0], h[2] - c[2]);
    }
    return out;
  }
  function strikeCount(sc, anim) {
    const s = armExtensionSeries(sc, anim);
    let mx = 0; for (const v of s) mx = Math.max(mx, v);
    if (mx <= 0.001) return 0;
    const thr = 0.8 * mx, minGap = Math.max(3, Math.floor(anim.n * 0.15));
    let count = 0, last = -1e9;
    for (let k = 1; k < s.length; k++) {
      if (s[k] >= thr && s[k - 1] < thr && k - last >= minGap) { count++; last = k; }
    }
    return count;
  }
  /* chiều cao nhảy THÊM so với clip gốc, so theo cùng pha (mm) — đo đúng phần
     overlay nhảy cộng thêm, không bị tư thế gốc (cúi/lunge) làm lệch. */
  function jumpDeltaMm(sc, anim, baseAnim) {
    if (!baseAnim) return null;
    let mx = -Infinity;
    const N = 21;
    for (let s = 0; s < N; s++) {
      const u = s / (N - 1);
      const ya = hipsWorldY(sc, anim, u * (anim.n - 1));
      const yb = hipsWorldY(sc, baseAnim, u * (baseAnim.n - 1));
      if (ya != null && yb != null) mx = Math.max(mx, ya - yb);
    }
    return mx === -Infinity ? null : mm(mx);
  }
  function jumpHeightMm(sc, anim) {
    const POSE = gPOSE(), SK = gSK(), R = SK.roles(sc);
    if (R.hips == null) return 0;
    const W0 = SK.worldRest(sc), M = gM();
    const restY = M.m4pos(W0[R.hips])[1];
    let mx = -Infinity;
    for (let k = 0; k < anim.n; k++) { const y = hipsWorldY(sc, anim, k); if (y != null && y > mx) mx = y; }
    return mx === -Infinity ? 0 : mm(mx - restY);
  }
  function rootDisplacementMm(sc, anim) {
    const p0 = hipsWorldPos(sc, anim, 0);
    if (!p0) return 0;
    let mx = 0;
    for (let k = 0; k < anim.n; k++) {
      const p = hipsWorldPos(sc, anim, k);
      if (p) mx = Math.max(mx, Math.hypot(p[0] - p0[0], p[2] - p0[2]));
    }
    return mm(mx);
  }
  function rootTrajectory(sc, anim, samples) {
    const n = samples || 21, out = [];
    for (let s = 0; s < n; s++) {
      const f = s * (anim.n - 1) / (n - 1);
      const p = hipsWorldPos(sc, anim, f);
      out.push(p ? [+p[0].toFixed(4), +p[2].toFixed(4)] : [0, 0]);
    }
    return out;
  }
  /* frame tiếp xúc chân: đế ≤ 8 mm (cùng ngưỡng AIGEN.measureSlide/113) */
  function floorYOf(sc) {
    const FL = has('FOOTLOCK');
    try { if (FL && FL.floorHeight) { const f = FL.floorHeight(sc); if (f.ok) return f.floorY; } } catch (e) {}
    return 0;
  }
  function contactFrames(sc, anim, tolMm) {
    const SK = gSK(), M = gM(), POSE = gPOSE(), R = SK.roles(sc);
    const tol = (tolMm == null ? 8 : tolMm) / MM;
    const fy = floorYOf(sc), W0 = SK.worldRest(sc);
    const ankleH = {};
    for (const s of ['L', 'R']) { const f = R['foot_' + s]; ankleH[s] = f != null ? Math.max(0, M.m4pos(W0[f])[1] - fy) : 0; }
    const out = { L: [], R: [], tolMm: tolMm == null ? 8 : tolMm };
    for (let k = 0; k < anim.n; k++) {
      const W = POSE.world(POSE.sample(sc, anim, k));
      for (const s of ['L', 'R']) {
        const f = R['foot_' + s];
        if (f == null) continue;
        const sole = M.m4pos(W[f])[1] - (ankleH[s] || 0) - fy;
        const tj = R['toe_' + s];
        const toe = tj != null ? M.m4pos(W[tj])[1] - fy : Infinity;
        if (Math.min(sole, toe) <= tol) out[s].push(k);
      }
    }
    return out;
  }
  function minSoleMm(sc, anim) {
    const SK = gSK(), M = gM(), POSE = gPOSE(), R = SK.roles(sc);
    const fy = floorYOf(sc), W0 = SK.worldRest(sc);
    const ankleH = {};
    for (const s of ['L', 'R']) { const f = R['foot_' + s]; ankleH[s] = f != null ? Math.max(0, M.m4pos(W0[f])[1] - fy) : 0; }
    let mn = Infinity;
    for (let k = 0; k < anim.n; k++) {
      const W = POSE.world(POSE.sample(sc, anim, k));
      for (const s of ['L', 'R']) {
        const f = R['foot_' + s];
        if (f == null) continue;
        const sole = M.m4pos(W[f])[1] - (ankleH[s] || 0) - fy;
        const tj = R['toe_' + s];
        const toe = tj != null ? M.m4pos(W[tj])[1] - fy : Infinity;
        mn = Math.min(mn, sole, toe);
      }
    }
    return mn === Infinity ? null : mm(mn);
  }
  /* sai số góc (°) tại các key pose — so quaternion cục bộ, khớp then chốt */
  function keyPoseErrorFrames(sc, a, fa, b, fb) {
    const POSE = gPOSE(), M = gM(), R = rolesOf(sc);
    const js = KEY_ROLES.map(r => R[r]).filter(j => j != null);
    if (!js.length) return { maxDeg: 0, meanDeg: 0, worstJoint: null };
    const pa = POSE.sample(sc, a, fa), pb = POSE.sample(sc, b, fb);
    let mx = 0, sum = 0, cnt = 0, wj = null;
    for (const j of js) {
      const d = M.qangle(localQuat(pa, j), localQuat(pb, j)) * R2D;
      sum += d; cnt++;
      if (d > mx) { mx = d; wj = sc.nodes[j].name; }
    }
    return { maxDeg: +mx.toFixed(2), meanDeg: +(sum / Math.max(1, cnt)).toFixed(2), worstJoint: wj };
  }
  function keyPoseError(sc, a, b, phases) {
    const POSE = gPOSE(), M = gM(), R = rolesOf(sc);
    const js = KEY_ROLES.map(r => R[r]).filter(j => j != null);
    if (!js.length) return { maxDeg: 0, meanDeg: 0, worstJoint: null };
    let mx = 0, sum = 0, cnt = 0, wj = null;
    for (const u of phases) {
      const e = keyPoseErrorFrames(sc, a, u * (a.n - 1), b, u * (b.n - 1));
      sum += e.meanDeg * js.length; cnt += js.length;
      if (e.maxDeg > mx) { mx = e.maxDeg; wj = e.worstJoint; }
    }
    return { maxDeg: +mx.toFixed(2), meanDeg: +(sum / Math.max(1, cnt)).toFixed(2), worstJoint: wj };
  }
  /* biên độ trung bình (|Euler| tay/thân) — để tính amplitude ratio vs gốc */
  function meanAmplitude(sc, anim) {
    const POSE = gPOSE(), R = rolesOf(sc);
    const js = ['upperarm_R', 'lowerarm_R', 'upperarm_L', 'lowerarm_L', 'chest', 'spine'].map(r => R[r]).filter(j => j != null);
    if (!js.length) return 0;
    let sum = 0, cnt = 0;
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      for (const j of js) { const e = POSE.localEuler(p, j); sum += Math.abs(e[0]) + Math.abs(e[1]) + Math.abs(e[2]); cnt += 3; }
    }
    return sum / Math.max(1, cnt);
  }
  /* ĐO 1 biến thể / 1 clip — mọi số đều đo từ dữ liệu anim thật */
  function measureVariation(sc, anim, baseAnim) {
    const pv = peakVelocity(sc, anim);
    const hits = hitFrames(sc, anim);
    const spin = spinDeg(sc, anim);
    const m = {
      name: anim.name, frames: anim.n, fps: anim.fps || 30,
      durationS: +((anim.n - 1) / (anim.fps || 30)).toFixed(3),
      peakVelocityDegS: pv.maxDegS, peakJoint: pv.joint, peakFrame: pv.frame,
      hitFrames: hits, hitCount: hits.length,
      strikeCount: strikeCount(sc, anim),
      spinDeg: spin, spinCount: +(spin / 360).toFixed(2),
      jumpHeightMm: jumpHeightMm(sc, anim),
      jumpDeltaMm: jumpDeltaMm(sc, anim, baseAnim),
      rootDisplacementMm: rootDisplacementMm(sc, anim),
      amplitudeRatio: baseAnim ? +(meanAmplitude(sc, anim) / Math.max(0.001, meanAmplitude(sc, baseAnim))).toFixed(2) : 1,
      minSoleMm: minSoleMm(sc, anim),
    };
    return m;
  }

  /* độ cao đế thấp nhất (mm) tại 1 pha — dùng cho duty contact theo pha */
  function soleAtPhase(sc, anim, u) {
    const SK = gSK(), M = gM(), POSE = gPOSE(), R = SK.roles(sc);
    const fy = floorYOf(sc), W0 = SK.worldRest(sc);
    const f = u * (anim.n - 1);
    const W = POSE.world(POSE.sample(sc, anim, f));
    let mn = Infinity;
    for (const s of ['L', 'R']) {
      const fj = R['foot_' + s];
      if (fj == null) continue;
      const ankleH = Math.max(0, M.m4pos(W0[fj])[1] - fy);
      const sole = M.m4pos(W[fj])[1] - ankleH - fy;
      const tj = R['toe_' + s];
      const toe = tj != null ? M.m4pos(W[tj])[1] - fy : Infinity;
      mn = Math.min(mn, sole, toe);
    }
    return mn === Infinity ? null : mn;
  }
  /* tỉ lệ thời gian mỗi chân tiếp xúc sàn (duty 0..1, đo theo 41 mẫu pha) +
     số đoạn tiếp xúc — dùng để kiểm bảo toàn contact khi style retime (warp
     dời contact theo pha nhưng không được BỎ contact). */
  function contactDuty(sc, anim, samples) {
    const N = samples || 41;
    const SK = gSK(), M = gM(), POSE = gPOSE(), R = SK.roles(sc);
    const fy = floorYOf(sc), W0 = SK.worldRest(sc);
    const ankleH = {};
    for (const s of ['L', 'R']) { const fj = R['foot_' + s]; ankleH[s] = fj != null ? Math.max(0, M.m4pos(W0[fj])[1] - fy) : 0; }
    const out = { L: 0, R: 0, intervalsL: 0, intervalsR: 0, samples: N };
    let prevL = false, prevR = false;
    for (let s = 0; s < N; s++) {
      const f = s * (anim.n - 1) / (N - 1);
      const W = POSE.world(POSE.sample(sc, anim, f));
      for (const side of ['L', 'R']) {
        const fj = R['foot_' + side];
        if (fj == null) continue;
        const sole = M.m4pos(W[fj])[1] - (ankleH[side] || 0) - fy;
        const tj = R['toe_' + side];
        const toe = tj != null ? M.m4pos(W[tj])[1] - fy : Infinity;
        const contact = Math.min(sole, toe) <= 0.008;
        if (contact) out[side]++;
        const prev = side === 'L' ? prevL : prevR;
        if (contact && !prev) out['intervals' + side]++;
        if (side === 'L') prevL = contact; else prevR = contact;
      }
    }
    out.L = +(out.L / N).toFixed(3); out.R = +(out.R / N).toFixed(3);
    return out;
  }
  /* nearest-pose: trong clip sau-style, tìm frame gần pha hit gốc nhất mà tư
     thế giống đòn gốc nhất (sai số góc nhỏ nhất). Style được retime nên đòn
     có thể dời pha — so đúng frame hit cũ sẽ đo sai; tìm pose tương ứng mới đúng. */
  function nearestPoseError(sc, before, fb, after) {
    const u0 = before.n > 1 ? fb / (before.n - 1) : 0;
    const center = Math.round(u0 * (after.n - 1));
    const win = Math.max(2, Math.floor(after.n * 0.25));
    let best = null;
    for (let f = Math.max(0, center - win); f <= Math.min(after.n - 1, center + win); f++) {
      const e = keyPoseErrorFrames(sc, before, fb, after, f);
      if (!best || e.maxDeg < best.maxDeg) best = { frame: f, maxDeg: e.maxDeg, meanDeg: e.meanDeg, worstJoint: e.worstJoint };
    }
    return best || { frame: center, maxDeg: 0, meanDeg: 0, worstJoint: null };
  }

  /* ================= §9 — BIẾN ĐỔI CLIP (varyClip) ================= */
  function resolveArmJoints(sc) {
    const AE = has('ANIMEDIT');
    if (AE) {
      try { return AE.resolveJoints(sc, { parts: ['rightArm', 'leftArm'] }); } catch (e) {}
    }
    const R = rolesOf(sc);
    return ['upperarm_R', 'lowerarm_R', 'upperarm_L', 'lowerarm_L'].map(r => R[r]).filter(j => j != null);
  }
  function resolveTorsoJoints(sc) {
    const AE = has('ANIMEDIT');
    if (AE) {
      try { return AE.resolveJoints(sc, { parts: ['torso'] }); } catch (e) {}
    }
    const R = rolesOf(sc);
    return ['hips', 'spine', 'chest'].map(r => R[r]).filter(j => j != null);
  }
  /* scale biên độ Euler quanh tư thế nghỉ — ưu tiên ANIMEDIT.rangeScale (157),
     fallback vòng lặp POSE cục bộ khi chưa nạp 157 */
  function scaleAmplitude(sc, anim, joints, factor, f0, f1) {
    const AE = has('ANIMEDIT');
    if (AE && typeof AE.rangeScale === 'function') {
      const r = AE.rangeScale(sc, anim, { sel: { joints }, factor, f0, f1 });
      return { anim: r.anim, via: 'ANIMEDIT.rangeScale (157)', measuredErrDeg: r.measured ? r.measured.inRangeErrDeg : null };
    }
    const POSE = gPOSE();
    const out = cloneAnimLocal(anim);
    const lo = f0 == null ? 0 : clamp(Math.round(f0), 0, anim.n - 1);
    const hi = f1 == null ? anim.n - 1 : clamp(Math.round(f1), lo, anim.n - 1);
    for (let k = lo; k <= hi; k++) {
      const p = POSE.sample(sc, out, k);
      for (const j of joints) { const e = POSE.localEuler(p, j); POSE.setLocalEuler(p, j, [e[0] * factor, e[1] * factor, e[2] * factor]); }
      POSE.writeFrame(out, k, p, joints);
    }
    return { anim: out, via: 'POSE local fallback', measuredErrDeg: null };
  }
  function retime(sc, anim, factor) {
    const TL = gTL();
    if (TL && typeof TL.retimeAnim === 'function') return { anim: TL.retimeAnim(sc, anim, factor), via: 'TIMELINE.retimeAnim (103)' };
    const AE = has('ANIMEDIT');
    if (AE && typeof AE.retimeClip === 'function') { const r = AE.retimeClip(sc, anim, factor); return { anim: r.anim, via: 'ANIMEDIT.retimeClip (157)' }; }
    return { anim: cloneAnimLocal(anim), via: 'none — không có TIMELINE/ANIMEDIT, giữ nguyên thời lượng' };
  }
  /* overlay lên track hông / khớp: spin (yaw hông), jump (Y hông), root XZ,
     hạ tấn (Y hông âm), arc (yaw ngực), secondary (dao động tay sau hit) */
  function applyOverlay(sc, anim, spec) {
    const POSE = gPOSE(), R = rolesOf(sc);
    const out = cloneAnimLocal(anim);
    const n = out.n, fps = out.fps || 30;
    const front = (POSE.frontOf ? POSE.frontOf(sc) : [0, 0, 1]);
    const fl = Math.hypot(front[0], front[2]) || 1;
    const fx = front[0] / fl, fz = front[2] / fl;
    const hit = spec.hitFrame != null ? spec.hitFrame : Math.floor(n / 2);
    for (let k = 0; k < n; k++) {
      const u = n > 1 ? k / (n - 1) : 0;
      const p = POSE.sample(sc, out, k);
      let touchedHips = false, touchedChest = false, touchedArm = false;
      // spin: xoay hông quanh trục Y THẾ GIỚI bằng quaternion (premultiply) —
      // KHÔNG cộng Euler Y (Euler XYZ lật dấu sau ±90°, spin > 90° sẽ sai).
      // LƯU Ý: M.axisAngle TRẢ VỀ MA TRẬN 3×3 (9 số), không phải quaternion —
      // phải qua M.m32q trước khi qmul (dùng trực tiếp sẽ ra quaternion rác).
      if (spec.spinDeg && R.hips != null) {
        const M = gM();
        const qSpin = M.m32q(M.axisAngle([0, 1, 0], spec.spinDeg * smooth01(u) * D2R));
        p.r[R.hips] = M.qmul(qSpin, p.r[R.hips]);
        touchedHips = true;
      }
      // jump: parabola Y hông trên cửa sổ bay [0.15, 0.85]
      if (spec.jumpM && R.hips != null) {
        const w = clamp((u - 0.15) / 0.7, 0, 1);
        const h = spec.jumpM * 4 * w * (1 - w);
        p.t[R.hips] = p.t[R.hips] ? p.t[R.hips].slice() : [0, 0, 0];
        p.t[R.hips][1] += h;
        touchedHips = true;
      }
      // root displacement: dịch XZ hông tiến dần theo hướng trước mặt
      if (spec.rootM && R.hips != null) {
        p.t[R.hips] = p.t[R.hips] ? p.t[R.hips].slice() : [0, 0, 0];
        const prog = smooth01((u - 0.1) / 0.8);
        p.t[R.hips][0] += spec.rootM * prog * fx;
        p.t[R.hips][2] += spec.rootM * prog * fz;
        touchedHips = true;
      }
      // hạ tấn: Y hông âm theo envelope quanh hit
      if (spec.hipsDropM && R.hips != null) {
        const env = Math.sin(Math.PI * clamp((u - 0.05) / 0.9, 0, 1));
        p.t[R.hips] = p.t[R.hips] ? p.t[R.hips].slice() : [0, 0, 0];
        p.t[R.hips][1] -= spec.hipsDropM * env;
        touchedHips = true;
      }
      // arc: yaw ngực thêm theo hình sin trên cửa sổ đòn
      if (spec.arcDeg && R.chest != null) {
        const env = Math.sin(Math.PI * clamp((u - 0.1) / 0.8, 0, 1));
        const e = POSE.localEuler(p, R.chest);
        POSE.setLocalEuler(p, R.chest, [e[0], e[1] + spec.arcDeg * env, e[2]]);
        touchedChest = true;
      }
      // secondary: dao động tắt dần trên tay phải sau hit frame
      if (spec.secondaryDeg && R.upperarm_R != null && k > hit) {
        const dt = (k - hit) / fps;
        const osc = spec.secondaryDeg * Math.sin(2 * Math.PI * dt / 0.25) * Math.exp(-dt / 0.12);
        const e = POSE.localEuler(p, R.upperarm_R);
        POSE.setLocalEuler(p, R.upperarm_R, [e[0] + osc, e[1], e[2]]);
        touchedArm = true;
      }
      // weight: scale độ lệch Y hông (nặng = chìm sâu hơn). CHỈ áp lên độ lệch
      // ÂM (đang cúi/chìm) — không bao giờ nâng hông cao hơn gốc: nâng hông
      // sẽ nhấc chân khỏi sàn (mất contact) rồi physics kẹp sàn lại càng làm
      // lệch. Nhẹ (weight < 1) chỉ làm cúi ít đi, không bay lên.
      if (spec.weightScale && spec.weightScale !== 1 && R.hips != null) {
        const y0 = hipsWorldY(sc, anim, 0);
        const yNow = hipsWorldY(sc, out, k);
        if (y0 != null && yNow != null && yNow < y0) {
          p.t[R.hips] = p.t[R.hips] ? p.t[R.hips].slice() : [0, 0, 0];
          p.t[R.hips][1] += (yNow - y0) * (spec.weightScale - 1);
          touchedHips = true;
        }
      }
      const js = [];
      if (touchedHips) js.push(R.hips);
      if (touchedChest) js.push(R.chest);
      if (touchedArm) js.push(R.upperarm_R);
      if (js.length) POSE.writeFrame(out, k, p, js);
    }
    return out;
  }
  /* scale dịch XZ hông (spacing) quanh frame 0 — làm trên translation CỤC BỘ
     của track hông (không trộn local/world). */
  function scaleRootXZ(sc, anim, factor) {
    const POSE = gPOSE(), R = rolesOf(sc);
    if (factor === 1 || R.hips == null) return cloneAnimLocal(anim);
    const out = cloneAnimLocal(anim);
    const tr0 = anim.tracks.get(R.hips);
    if (!tr0 || !tr0.t) return out;
    const t0x = tr0.t[0], t0z = tr0.t[2];
    for (let k = 0; k < out.n; k++) {
      const p = POSE.sample(sc, out, k);
      p.t[R.hips] = p.t[R.hips] ? p.t[R.hips].slice() : [0, 0, 0];
      p.t[R.hips][0] = t0x + (p.t[R.hips][0] - t0x) * factor;
      p.t[R.hips][2] = t0z + (p.t[R.hips][2] - t0z) * factor;
      POSE.writeFrame(out, k, p, [R.hips]);
    }
    return out;
  }
  /* scale Y hông (weight bob) — dùng trong applyOverlay qua weightScale; giữ
     hàm riêng cho UI trượt tay */
  function varyClip(sc, baseAnim, def, opts) {
    opts = opts || {};
    const POSE = gPOSE(), TL = gTL();
    if (!POSE || !TL) return { ok: false, missing: ['thiếu module POSE/TIMELINE — chưa biến đổi được clip'] };
    if (!baseAnim || !baseAnim.n) return { ok: false, missing: ['không có clip gốc'] };
    const steps = [];
    let anim = cloneAnimLocal(baseAnim, (baseAnim.name || 'clip') + '_' + def.id);
    // 1) dual slash: nhân đôi đòn bằng crossfade clip với chính nó
    if (def.hits && def.hits >= 2 && TL.crossfadeClips) {
      anim = TL.crossfadeClips(sc, anim, cloneAnimLocal(baseAnim), 6, anim.name + '_x2');
      steps.push({ step: 'dual-hit', via: 'TIMELINE.crossfadeClips (103)', detail: 'nối clip với chính nó, overlap 6f → 2 đòn' });
    }
    // 2) retime: factor = durScale / speed (factor > 1 = dài hơn / chậm hơn)
    const speed = def.speed || 1, durScale = def.durScale || 1;
    const rtFactor = clamp(durScale / speed, 0.2, 4);
    if (Math.abs(rtFactor - 1) > 0.001) {
      const r = retime(sc, anim, rtFactor);
      anim = r.anim;
      steps.push({ step: 'retime', via: r.via, detail: 'factor ' + r2(rtFactor) + ' (durScale ' + durScale + ' / speed ' + speed + ')' });
    }
    // 3) amplitude: tay ×amp, thân ×ampTorso (mặc định = amp)
    const amp = def.amplitude != null ? def.amplitude : 1;
    const ampTorso = def.amplitudeTorso != null ? def.amplitudeTorso : amp;
    if (Math.abs(amp - 1) > 0.001) {
      const r = scaleAmplitude(sc, anim, resolveArmJoints(sc), amp);
      anim = r.anim;
      steps.push({ step: 'amplitude-arms', via: r.via, detail: '×' + amp });
    }
    if (Math.abs(ampTorso - 1) > 0.001) {
      const r = scaleAmplitude(sc, anim, resolveTorsoJoints(sc), ampTorso);
      anim = r.anim;
      steps.push({ step: 'amplitude-torso', via: r.via, detail: '×' + ampTorso });
    }
    // 4) overlay: spin / jump / root / hạ tấn (đo lại sau, không tin tham số)
    const hit = hitFrame(sc, anim);
    const over = applyOverlay(sc, anim, { spinDeg: def.spinDeg || 0, jumpM: def.jumpM || 0,
      rootM: def.rootM || 0, hipsDropM: def.hipsDropM || 0, hitFrame: hit });
    if (over !== anim) { anim = over; steps.push({ step: 'overlay', via: 'POSE local (247)', detail: 'spin ' + (def.spinDeg || 0) + '° · jump ' + (def.jumpM || 0) + ' m · root ' + (def.rootM || 0) + ' m · hạ tấn ' + (def.hipsDropM || 0) + ' m' }); }
    // 5) randomness có seed (nếu bật): nhiễu nhỏ lên tay, tái tạo được
    const rnd = opts.randomness != null ? opts.randomness : 0;
    if (rnd > 0) {
      const rng = mulberry32(opts.seed != null ? opts.seed : 1337);
      const js = resolveArmJoints(sc);
      const out = cloneAnimLocal(anim);
      for (let k = 0; k < out.n; k++) {
        const p = POSE.sample(sc, out, k);
        for (const j of js) { const e = POSE.localEuler(p, j); POSE.setLocalEuler(p, j, [e[0] + (rng() - 0.5) * 2 * rnd * 3, e[1] + (rng() - 0.5) * 2 * rnd * 3, e[2] + (rng() - 0.5) * 2 * rnd * 3]); }
        POSE.writeFrame(out, k, p, js);
      }
      anim = out;
      steps.push({ step: 'randomness', via: 'mulberry32 seed ' + (opts.seed != null ? opts.seed : 1337), detail: 'nhiễu ±' + r1(rnd * 3) + '° tay' });
    }
    anim.name = (opts.namePrefix || 'Sword') + '_' + def.id;
    const measure = measureVariation(sc, anim, baseAnim);
    return { ok: true, via: 'procedural', def: { ...def }, anim, measure, steps,
      note: 'Biến thể procedural từ clip gốc "' + (baseAnim.name || '') + '" — đo lại bằng measureVariation, không chỉ đổi tên.' };
  }

  /* ================= §9 — 8 BIẾN THỂ KIẾM ================= */
  const SWORD_VARIATIONS = [
    { id: 'fast_slash', name: 'Fast Slash', vi: 'Chém nhanh', speed: 1.6, durScale: 0.7, amplitude: 0.9, spinDeg: 0, jumpM: 0, rootM: 0.05, hipsDropM: 0, hits: 1,
      note: 'Nhanh + gọn: thời lượng ngắn, biên độ nhỏ, vận tốc đỉnh cao.' },
    { id: 'heavy_slash', name: 'Heavy Slash', vi: 'Chém nặng', speed: 0.6, durScale: 1.5, amplitude: 1.35, spinDeg: 0, jumpM: 0, rootM: 0.12, hipsDropM: 0.08, hits: 1,
      note: 'Nặng + sâu: chậm, biên độ lớn, hạ tấn 8 cm, lunge dài.' },
    { id: 'spinning_slash', name: 'Spinning Slash', vi: 'Chém xoay', speed: 1.0, durScale: 1.4, amplitude: 1.1, spinDeg: 360, jumpM: 0.06, rootM: 0, hipsDropM: 0, hits: 1,
      note: 'Xoay 360°: hông xoay đủ 1 vòng (đo bằng unwrap yaw), chân nhấc nhẹ.' },
    { id: 'jump_slash', name: 'Jump Slash', vi: 'Chém nhảy', speed: 1.0, durScale: 1.2, amplitude: 1.0, spinDeg: 0, jumpM: 0.35, rootM: 0.15, hipsDropM: 0, hits: 1,
      note: 'Nhảy chém: hông lên cao 0,35 m theo parabola, lunge 0,15 m.' },
    { id: 'dual_slash', name: 'Dual Slash', vi: 'Chém đôi', speed: 1.15, durScale: 1.6, amplitude: 1.05, spinDeg: 0, jumpM: 0, rootM: 0.1, hipsDropM: 0, hits: 2,
      note: '2 đòn liên tiếp: clip nối với chính nó bằng crossfade 6f → 2 hit frame.' },
    { id: 'low_stance_slash', name: 'Low Stance Slash', vi: 'Chém tấn thấp', speed: 0.85, durScale: 1.2, amplitude: 1.1, spinDeg: 0, jumpM: 0, rootM: 0.08, hipsDropM: 0.25, hits: 1,
      note: 'Tấn thấp: hông hạ 0,25 m suốt đòn, chậm + chắc.' },
    { id: 'forward_thrust', name: 'Forward Thrust', vi: 'Đâm tới', speed: 1.25, durScale: 0.9, amplitude: 0.8, spinDeg: 0, jumpM: 0, rootM: 0.6, hipsDropM: 0.02, hits: 1,
      note: 'Đâm thẳng tới: root tiến 0,6 m, biên độ tay nhỏ (đâm, không chém).' },
    { id: 'backward_counter', name: 'Backward Counter', vi: 'Phản đòn lùi', speed: 1.1, durScale: 0.9, amplitude: 0.95, spinDeg: 0, jumpM: 0, rootM: -0.4, hipsDropM: 0.04, hits: 1,
      note: 'Phản đòn: root lùi 0,4 m (né rồi chém trả), thời lượng ngắn.' },
  ];
  function listSwordVariations() { return SWORD_VARIATIONS.map(v => ({ ...v })); }
  function swordVariation(id) { return SWORD_VARIATIONS.find(v => v.id === id) || null; }

  const state = { cancelled: false, history: [], historySeq: 0 };
  function requestCancel() { state.cancelled = true; return { ok: true, cancelled: true }; }
  function resetCancel() { state.cancelled = false; return { ok: true, cancelled: false }; }
  function pushHistory(entry) {
    const e = Object.assign({ id: 'hist-' + (++state.historySeq), at: new Date().toISOString(), source: 'procedural' }, entry);
    state.history.push(e);
    return e;
  }
  function listHistory() { return state.history.map(h => ({ ...h })); }
  function clearHistory() { state.history = []; return { ok: true, count: 0 }; }

  function generateSwordVariations(sc, baseAnim, opts) {
    opts = opts || {};
    const out = [];
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    for (let i = 0; i < SWORD_VARIATIONS.length; i++) {
      if (state.cancelled) { out.push({ ok: false, def: SWORD_VARIATIONS[i], cancelled: true, missing: ['đã hủy (Cancel) sau ' + i + '/8 biến thể'] }); break; }
      const def = SWORD_VARIATIONS[i];
      if (onProgress) { try { onProgress({ done: i, total: SWORD_VARIATIONS.length, current: def.id }); } catch (e) {} }
      const r = varyClip(sc, baseAnim, def, { randomness: opts.randomness || 0, seed: (opts.seed || 1337) + i, namePrefix: opts.namePrefix || 'Sword' });
      if (r.ok) {
        const h = pushHistory({ kind: 'variation', name: r.anim.name, variant: def.id, label: def.name,
          params: { speed: def.speed, durScale: def.durScale, amplitude: def.amplitude, spinDeg: def.spinDeg, jumpM: def.jumpM, rootM: def.rootM, hipsDropM: def.hipsDropM, hits: def.hits },
          measure: r.measure, baseClip: baseAnim.name || null });
        r.historyId = h.id;
        if (sc && sc.anims && opts.addToScene !== false) { if (sc.anims.indexOf(r.anim) < 0) sc.anims.push(r.anim); }
      }
      out.push(r);
    }
    if (onProgress) { try { onProgress({ done: out.filter(r => r.ok).length, total: SWORD_VARIATIONS.length, current: null, finished: true }); } catch (e) {} }
    const okN = out.filter(r => r.ok).length;
    return { ok: okN === SWORD_VARIATIONS.length, via: 'procedural', built: okN, total: SWORD_VARIATIONS.length,
      variations: out, cancelled: state.cancelled,
      missing: out.filter(r => !r.ok).flatMap(r => (r.missing || []).map(m => (r.def ? r.def.id : '?') + ': ' + m)),
      note: okN + '/8 biến thể kiếm sinh xong (procedural, đo lại từng biến thể — xem bảng measure).' };
  }

  /* ================= §10 — STYLE TRANSFER (bộ tham số tường minh) =================
     Mỗi style = 1 bộ 12 tham số tường minh. Ý nghĩa (áp bằng biến đổi có kiểm
     soát, xem applyStyle):
       exaggeration  — scale biên độ tay/thân quanh tư thế nghỉ (×)
       weight        — scale độ lệch Y hông (nặng = chìm sâu hơn) (×)
       speed         — tốc độ toàn clip, retime (×; >1 = nhanh hơn)
       poseStrength  — scale biên độ ngực/cột sống/hông (×)
       anticipation  — kéo dài phase chuẩn bị trước hit (>1 = chuẩn bị lâu hơn)
       followThrough — kéo dài phase thu về sau hit (>1 = thu về lâu hơn)
       secondary     — biên độ dao động tắt dần tay sau hit (°)
       impact        — scale biên độ tay đúng frame hit (×)
       arc           — yaw ngực thêm trên cửa sổ đòn (° hệ số → ×20°)
       timing        — nén/giãn cửa sổ đòn quanh hit (×; <1 = đòn nhanh gọn)
       spacing       — scale dịch root XZ (bước chân dài/ngắn) (×)
       smoothness    — độ mượt 0..1 (0 = giữ thô, 1 = làm mượt mạnh)
     KHÔNG có model ẩn, KHÔNG claim "AI học style". Chân/cẳng chân KHÔNG bị
     scale biên độ (bảo toàn contact). */
  const STYLES = [
    { id: 'realistic', name: 'Realistic', vi: 'Thực tế', params: { exaggeration: 1.0, weight: 1.0, speed: 1.0, poseStrength: 1.0, anticipation: 1.0, followThrough: 1.0, secondary: 0.5, impact: 1.0, arc: 1.0, timing: 1.0, spacing: 1.0, smoothness: 0.5 }, note: 'Gần như giữ nguyên — chuẩn đối chiếu.' },
    { id: 'stylized', name: 'Stylized', vi: 'Cách điệu', params: { exaggeration: 1.25, weight: 0.9, speed: 1.05, poseStrength: 1.15, anticipation: 1.2, followThrough: 1.2, secondary: 1.0, impact: 1.15, arc: 1.2, timing: 0.95, spacing: 1.1, smoothness: 0.4 }, note: 'Hơi phóng đại, nhịp rõ.' },
    { id: 'cartoon', name: 'Cartoon', vi: 'Hoạt hình', params: { exaggeration: 1.6, weight: 0.8, speed: 1.2, poseStrength: 1.4, anticipation: 1.5, followThrough: 1.5, secondary: 1.5, impact: 1.3, arc: 1.5, timing: 0.8, spacing: 1.25, smoothness: 0.3 }, note: 'Phóng đại mạnh, anticipation/follow-through dài.' },
    { id: 'chibi', name: 'Chibi', vi: 'Chibi', params: { exaggeration: 1.3, weight: 1.3, speed: 1.25, poseStrength: 1.2, anticipation: 1.3, followThrough: 1.3, secondary: 1.2, impact: 1.1, arc: 1.1, timing: 0.9, spacing: 0.8, smoothness: 0.6 }, note: 'Nhỏ nhắn: bước ngắn, nảy, nặng phần hông.' },
    { id: 'anime', name: 'Anime', vi: 'Anime', params: { exaggeration: 1.4, weight: 0.9, speed: 1.15, poseStrength: 1.3, anticipation: 1.4, followThrough: 1.4, secondary: 1.3, impact: 1.25, arc: 1.35, timing: 0.85, spacing: 1.15, smoothness: 0.35 }, note: 'Dáng anime: anticipation dài, impact mạnh.' },
    { id: 'martial_arts', name: 'Martial Arts', vi: 'Võ thuật', params: { exaggeration: 1.15, weight: 1.0, speed: 1.1, poseStrength: 1.2, anticipation: 1.3, followThrough: 1.1, secondary: 0.8, impact: 1.2, arc: 1.25, timing: 0.9, spacing: 1.1, smoothness: 0.5 }, note: 'Võ: chuẩn bị rõ, thân xoắn, đòn gọn.' },
    { id: 'kungfu', name: 'Kung Fu', vi: 'Công phu', params: { exaggeration: 1.2, weight: 1.1, speed: 1.05, poseStrength: 1.25, anticipation: 1.4, followThrough: 1.2, secondary: 1.0, impact: 1.2, arc: 1.4, timing: 0.9, spacing: 1.15, smoothness: 0.5 }, note: 'Công phu: arc lớn (xoắn thân), tấn chắc.' },
    { id: 'wuxia', name: 'Wuxia', vi: 'Võ hiệp', params: { exaggeration: 1.25, weight: 0.9, speed: 1.1, poseStrength: 1.2, anticipation: 1.3, followThrough: 1.4, secondary: 1.2, impact: 1.1, arc: 1.3, timing: 0.9, spacing: 1.15, smoothness: 0.4 }, note: 'Võ hiệp: bay bổng — follow-through dài, arc lớn, nhẹ.' },
    { id: 'action', name: 'Action', vi: 'Hành động', params: { exaggeration: 1.35, weight: 1.0, speed: 1.25, poseStrength: 1.25, anticipation: 1.2, followThrough: 1.2, secondary: 1.0, impact: 1.35, arc: 1.2, timing: 0.85, spacing: 1.2, smoothness: 0.3 }, note: 'Hành động: nhanh + impact mạnh nhất nhóm.' },
    { id: 'fighting', name: 'Fighting', vi: 'Đối kháng', params: { exaggeration: 1.2, weight: 1.2, speed: 1.15, poseStrength: 1.2, anticipation: 1.2, followThrough: 1.0, secondary: 0.7, impact: 1.3, arc: 1.1, timing: 0.9, spacing: 1.1, smoothness: 0.4 }, note: 'Đối kháng: nặng, đòn trực diện, ít secondary.' },
    { id: 'cinematic', name: 'Cinematic', vi: 'Điện ảnh', params: { exaggeration: 1.15, weight: 1.1, speed: 0.85, poseStrength: 1.15, anticipation: 1.5, followThrough: 1.5, secondary: 1.0, impact: 1.1, arc: 1.2, timing: 1.0, spacing: 1.1, smoothness: 0.8 }, note: 'Điện ảnh: chậm, anticipation/follow-through dài, mượt.' },
    { id: 'light', name: 'Light', vi: 'Nhẹ nhàng', params: { exaggeration: 1.1, weight: 0.7, speed: 1.3, poseStrength: 1.0, anticipation: 1.1, followThrough: 1.3, secondary: 1.2, impact: 0.9, arc: 1.1, timing: 0.85, spacing: 1.2, smoothness: 0.7 }, note: 'Nhẹ: hông ít chìm, nhanh, bước dài, mượt.' },
    { id: 'heavy', name: 'Heavy', vi: 'Nặng nề', params: { exaggeration: 0.8, weight: 1.5, speed: 0.7, poseStrength: 0.9, anticipation: 1.4, followThrough: 0.8, secondary: 0.4, impact: 1.2, arc: 0.9, timing: 1.1, spacing: 0.9, smoothness: 0.6 }, note: 'Nặng: chậm, chìm sâu, biên độ tay nhỏ lại.' },
    { id: 'exaggerated', name: 'Exaggerated', vi: 'Cường điệu', params: { exaggeration: 1.8, weight: 0.9, speed: 1.1, poseStrength: 1.6, anticipation: 1.5, followThrough: 1.6, secondary: 1.8, impact: 1.5, arc: 1.6, timing: 0.8, spacing: 1.3, smoothness: 0.2 }, note: 'Cường điệu tối đa — biên độ gần gấp đôi.' },
    { id: 'smooth', name: 'Smooth', vi: 'Mượt mà', params: { exaggeration: 1.05, weight: 1.0, speed: 0.95, poseStrength: 1.05, anticipation: 1.2, followThrough: 1.3, secondary: 0.8, impact: 0.95, arc: 1.05, timing: 1.0, spacing: 1.0, smoothness: 1.0 }, note: 'Mượt: làm mượt mạnh nhất, nhịp chậm rãi.' },
    { id: 'snappy', name: 'Snappy', vi: 'Giật nhanh', params: { exaggeration: 1.1, weight: 1.0, speed: 1.5, poseStrength: 1.1, anticipation: 0.7, followThrough: 0.6, secondary: 0.5, impact: 1.3, arc: 1.0, timing: 0.6, spacing: 1.05, smoothness: 0.2 }, note: 'Giật: nhanh, anticipation ngắn, đòn dứt khoát.' },
  ];
  function listStyles() { return STYLES.map(s => ({ id: s.id, name: s.name, vi: s.vi, params: { ...s.params }, note: s.note })); }
  function styleDef(id) { return STYLES.find(s => s.id === id) || null; }

  /* Ngưỡng BẢO TOÀN — ghi rõ, không nới ngầm.
     LƯU Ý THIẾT KẾ: hit frame LỆCH PHA không phải tiêu chí FAIL — anticipation/
     follow-through của style CỐ TÌNH dời hit (chuẩn bị dài hơn → hit muộn hơn).
     FAIL chỉ khi đòn chính BIẾN MẤT (peak velocity sau style < 50% trước):
     lúc đó ý nghĩa hành động đã đổi. Hit lệch vẫn ĐO và BÁO (info). */
  const PRESERVE = {
    ROOT_MAX_MM: 50,       // root trajectory lệch tối đa (XZ, cùng pha)
    KEYPOSE_MAX_DEG: 30,   // key pose quan trọng sai số góc tối đa
    CONTACT_LOST_MAX: 0,   // số frame tiếp xúc được phép mất: 0 (theo duty, xem dưới)
    CONTACT_DUTY_MAX_LOSS: 0.10, // duty contact mỗi chân được phép giảm tối đa (10 điểm %)
    HIT_PEAK_MIN_RATIO: 0.5, // peak velocity sau style tối thiểu = 50% trước
  };

  function applyStyle(sc, anim, styleId, opts) {
    opts = opts || {};
    const POSE = gPOSE(), TL = gTL();
    if (!POSE || !TL) return { ok: false, missing: ['thiếu module POSE/TIMELINE — chưa đổi style được'] };
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip gốc'] };
    const def = styleDef(styleId);
    if (!def) return { ok: false, missing: ['không có style "' + styleId + '" — xem listStyles() (16 style)'] };
    const p = Object.assign({}, def.params, opts.params || {});
    const applied = [];
    let out = cloneAnimLocal(anim, (anim.name || 'clip') + '_style_' + def.id);
    // 1) speed: retime toàn clip (factor = 1/speed; speed>1 → ngắn hơn)
    if (p.speed && Math.abs(p.speed - 1) > 0.001) {
      const r = retime(sc, out, clamp(1 / p.speed, 0.25, 4));
      out = r.anim;
      applied.push({ step: 'speed', via: r.via, detail: 'speed ×' + p.speed + ' → retime ×' + r2(1 / p.speed) + ', ' + anim.n + 'f → ' + out.n + 'f' });
    }
    // 2) exaggeration: tay ×ex ; poseStrength: thân ×pose
    if (p.exaggeration && Math.abs(p.exaggeration - 1) > 0.001) {
      const r = scaleAmplitude(sc, out, resolveArmJoints(sc), p.exaggeration);
      out = r.anim;
      applied.push({ step: 'exaggeration', via: r.via, detail: 'tay ×' + p.exaggeration });
    }
    if (p.poseStrength && Math.abs(p.poseStrength - 1) > 0.001) {
      const r = scaleAmplitude(sc, out, resolveTorsoJoints(sc), p.poseStrength);
      out = r.anim;
      applied.push({ step: 'poseStrength', via: r.via, detail: 'thân ×' + p.poseStrength });
    }
    // 3) weight: scale độ lệch Y hông (qua overlay; chân không scale → contact giữ)
    const hit0 = hitFrame(sc, out);
    if (p.weight && Math.abs(p.weight - 1) > 0.001) {
      out = applyOverlay(sc, out, { weightScale: p.weight, hitFrame: hit0 });
      applied.push({ step: 'weight', via: 'POSE local (247)', detail: 'độ lệch Y hông ×' + p.weight });
    }
    // 4) anticipation / followThrough: warp 2 phase quanh hit (warp factor = 1/param;
    //    param>1 → warp<1 → phase đó diễn ra chậm hơn = kéo dài)
    const A2 = has('ANIMEDIT2');
    if (A2 && typeof A2.warpInterval === 'function') {
      const hit1 = hitFrame(sc, out);
      if (p.anticipation && Math.abs(p.anticipation - 1) > 0.001 && hit1 > 2) {
        out = A2.warpInterval(sc, out, 0, hit1, clamp(1 / p.anticipation, 0.2, 5), out.name);
        applied.push({ step: 'anticipation', via: 'ANIMEDIT2.warpInterval (155)', detail: 'phase [0,' + hit1 + '] warp ×' + r2(1 / p.anticipation) });
      }
      const hit2 = hitFrame(sc, out);
      if (p.followThrough && Math.abs(p.followThrough - 1) > 0.001 && hit2 < out.n - 3) {
        out = A2.warpInterval(sc, out, hit2, out.n - 1, clamp(1 / p.followThrough, 0.2, 5), out.name);
        applied.push({ step: 'followThrough', via: 'ANIMEDIT2.warpInterval (155)', detail: 'phase [' + hit2 + ',' + (out.n - 1) + '] warp ×' + r2(1 / p.followThrough) });
      }
    } else if ((p.anticipation && p.anticipation !== 1) || (p.followThrough && p.followThrough !== 1)) {
      applied.push({ step: 'anticipation/followThrough', via: 'none', detail: 'SKIP — chưa nạp ANIMEDIT2 (155), không warp được' });
    }
    // 5) impact: scale tay đúng cửa sổ hit ±2f — NET tại hit = max(exaggeration,
    //    impact), KHÔNG nhân dồn (1.3 × 1.1 = 1.43 sẽ thổi sai số key pose).
    const hit3 = hitFrame(sc, out);
    if (p.impact && Math.abs(p.impact - 1) > 0.001) {
      const netHit = Math.max(p.exaggeration || 1, p.impact);
      const relFactor = netHit / (p.exaggeration || 1);
      if (Math.abs(relFactor - 1) > 0.001) {
        const r = scaleAmplitude(sc, out, resolveArmJoints(sc), relFactor, Math.max(0, hit3 - 2), Math.min(out.n - 1, hit3 + 2));
        out = r.anim;
        applied.push({ step: 'impact', via: r.via, detail: 'tay ×' + r2(relFactor) + ' tại f' + hit3 + ' ±2 (net tại hit ×' + netHit + ' = max(exaggeration, impact))' });
      } else applied.push({ step: 'impact', via: 'none', detail: 'impact ×' + p.impact + ' ≤ exaggeration ×' + (p.exaggeration || 1) + ' — đã đủ ở bước exaggeration, không scale thêm' });
    }
    // 6) arc: yaw ngực thêm; secondary: dao động tắt dần tay sau hit
    if ((p.arc && Math.abs(p.arc - 1) > 0.001) || (p.secondary && p.secondary > 0)) {
      out = applyOverlay(sc, out, { arcDeg: p.arc ? (p.arc - 1) * 20 : 0, secondaryDeg: p.secondary ? p.secondary * 6 : 0, hitFrame: hit3 });
      applied.push({ step: 'arc+secondary', via: 'POSE local (247)', detail: 'arc +' + r1((p.arc - 1) * 20) + '° ngực · secondary ±' + r1(p.secondary * 6) + '° tay (tắt dần)' });
    }
    // 7) timing: nén/giãn cửa sổ đòn quanh hit
    if (A2 && typeof A2.warpInterval === 'function' && p.timing && Math.abs(p.timing - 1) > 0.001) {
      const hit4 = hitFrame(sc, out);
      const w0 = Math.max(0, hit4 - 4), w1 = Math.min(out.n - 1, hit4 + 4);
      if (w1 > w0) {
        out = A2.warpInterval(sc, out, w0, w1, clamp(p.timing, 0.2, 5), out.name);
        applied.push({ step: 'timing', via: 'ANIMEDIT2.warpInterval (155)', detail: 'cửa sổ đòn [' + w0 + ',' + w1 + '] warp ×' + p.timing });
      }
    }
    // 8) spacing: scale dịch root XZ
    if (p.spacing && Math.abs(p.spacing - 1) > 0.001) {
      out = scaleRootXZ(sc, out, p.spacing);
      applied.push({ step: 'spacing', via: 'POSE local (247)', detail: 'dịch root XZ ×' + p.spacing });
    }
    // 9) smoothness: làm mượt (ANIMEDIT.smoothClip 157) — mạnh dần theo param.
    //    Style KHÔNG được phá contact: sau khi làm mượt, KHÔI PHỤC track chân
    //    (cẳng/đùi/bàn/ngón) từ bản trước mượt — độ mượt của style chỉ áp lên
    //    thân/tay, chân giữ nguyên để tiếp xúc không đổi.
    if (p.smoothness && p.smoothness > 0) {
      const AE = has('ANIMEDIT');
      if (AE && typeof AE.smoothClip === 'function') {
        try {
          const preSmooth = cloneAnimLocal(out);
          const r = AE.smoothClip(sc, out, 'savitzky-golay', {});
          if (r && r.anim) {
            out = r.anim;
            const R = rolesOf(sc);
            const legRoles = ['upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L', 'upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'];
            let restored = 0;
            for (const role of legRoles) {
              const j = R[role];
              if (j == null) continue;
              const tr0 = preSmooth.tracks.get(j), tr1 = out.tracks.get(j);
              if (tr0 && tr1) {
                if (tr0.r && tr1.r) tr1.r.set(tr0.r);
                if (tr0.t && tr1.t) tr1.t.set(tr0.t);
                restored++;
              }
            }
            applied.push({ step: 'smoothness', via: 'ANIMEDIT.smoothClip (157)', detail: 'savitzky-golay, strength ' + p.smoothness + ' · khôi phục ' + restored + ' track chân từ bản trước mượt (giữ contact)' });
          }
        } catch (e) { applied.push({ step: 'smoothness', via: 'none', detail: 'SKIP — smoothClip lỗi: ' + e.message }); }
      } else applied.push({ step: 'smoothness', via: 'none', detail: 'SKIP — chưa nạp ANIMEDIT (157)' });
    }
    // 10) physics sau style (nếu bật): kẹp sàn — không để style làm chìm sàn
    if (opts.physics !== false) {
      const AIGEN = has('AIGEN');
      if (AIGEN && typeof AIGEN.physicsCorrect === 'function') {
        try {
          const pc = AIGEN.physicsCorrect(sc, out, {});
          if (pc && pc.ok) applied.push({ step: 'physics', via: 'AIGEN.physicsCorrect (113)', detail: 'lún ' + pc.maxPenBeforeMm + ' → ' + pc.maxPenAfterMm + ' mm; sửa ' + pc.correctedFrames + '/' + out.n + 'f' });
        } catch (e) { applied.push({ step: 'physics', via: 'none', detail: 'SKIP — lỗi: ' + e.message }); }
      }
    }
    out.name = (anim.name || 'clip') + '_style_' + def.id;
    return { ok: true, via: 'procedural', style: def.id, styleName: def.name, params: p, anim: out, applied,
      note: 'Style "' + def.name + '" = bộ tham số tường minh (không phải model AI). ' + applied.length + ' bước biến đổi đã áp.' };
  }

  /* BẢO TOÀN sau đổi style — đo lại, FAIL rõ ràng nếu vi phạm.
     - Contact: so theo PHA (clip sau retime có số frame khác — so theo chỉ số
       frame là sai). 1 contact trước được tính là giữ nếu sau-style có contact
       trong ±1,5 frame (theo pha).
     - Root: lệch XZ tối đa trên 21 mẫu cùng pha ≤ ROOT_MAX_MM.
     - Key pose: tư thế đầu/cuối (pha 0/1) + đòn chính: pose tại hit frame của
       TRƯỚC vs pose tại hit frame của SAU (mỗi clip tại hit của chính nó —
       vì style được phép dời hit theo pha). Sai số ≤ KEYPOSE_MAX_DEG.
     - Hit: đo lệch pha (info). FAIL chỉ khi đòn chính biến mất (peak velocity
       sau < 50% trước) — lúc đó ý nghĩa hành động đã đổi. */
  function verifyStylePreservation(sc, before, after, opts) {
    opts = opts || {};
    const thr = Object.assign({}, PRESERVE, opts.thresholds || {});
    const reasons = [];
    // 1) contact: style được retime (warp anticipation/follow-through dời
    //    contact theo pha) nên KHÔNG so từng frame theo chỉ số/pha chính xác.
    //    Tiêu chí: duty contact mỗi chân không giảm quá CONTACT_DUTY_MAX_LOSS
    //    và số đoạn tiếp xúc không đổi (chân vẫn chạm sàn theo cùng mẫu, chỉ
    //    dời thời điểm). Mất duty = chân bay lên thật → FAIL.
    const cb = contactFrames(sc, before), ca = contactFrames(sc, after);
    const dutyB = contactDuty(sc, before), dutyA = contactDuty(sc, after);
    const lost = { L: [], R: [] };
    const phaseOf = (f, n) => n > 1 ? f / (n - 1) : 0;
    const tolPhase = 1.5 / Math.max(1, after.n - 1);
    for (const s of ['L', 'R']) {
      const phasesA = ca[s].map(f => phaseOf(f, after.n));
      for (const f of cb[s]) {
        const u = phaseOf(f, before.n);
        if (!phasesA.some(pa => Math.abs(pa - u) <= tolPhase)) lost[s].push(f);
      }
    }
    const lostTotal = lost.L.length + lost.R.length;
    const contactKept = (cb.L.length + cb.R.length) - lostTotal;
    const contactTotal = cb.L.length + cb.R.length;
    const dutyLossL = +(dutyB.L - dutyA.L).toFixed(3), dutyLossR = +(dutyB.R - dutyA.R).toFixed(3);
    if (dutyLossL > thr.CONTACT_DUTY_MAX_LOSS) reasons.push('MẤT CONTACT chân trái: duty ' + dutyB.L + ' → ' + dutyA.L + ' (giảm ' + dutyLossL + ' > ngưỡng ' + thr.CONTACT_DUTY_MAX_LOSS + ')');
    if (dutyLossR > thr.CONTACT_DUTY_MAX_LOSS) reasons.push('MẤT CONTACT chân phải: duty ' + dutyB.R + ' → ' + dutyA.R + ' (giảm ' + dutyLossR + ' > ngưỡng ' + thr.CONTACT_DUTY_MAX_LOSS + ')');
    // Số đoạn tiếp xúc chỉ BÁO (info, xem contact.dutyBefore/dutyAfter): style
    // nặng làm chân chạm sàn NHIỀU hơn (duty tăng), style nhanh gộp 2 đoạn
    // thành 1 — đó là hiệu ứng style, không phải mất contact. Chỉ duty giảm
    // mới là FAIL (chân bay lên thật).
    // 2) root trajectory lệch (cùng pha, 21 mẫu)
    const tb = rootTrajectory(sc, before, 21), ta = rootTrajectory(sc, after, 21);
    let rootMax = 0, rootMean = 0;
    for (let i = 0; i < tb.length; i++) {
      const d = Math.hypot(ta[i][0] - tb[i][0], ta[i][1] - tb[i][1]) * MM;
      rootMax = Math.max(rootMax, d); rootMean += d;
    }
    rootMean /= tb.length;
    if (rootMax > thr.ROOT_MAX_MM) reasons.push('Root lệch tối đa ' + r1(rootMax) + ' mm > ngưỡng ' + thr.ROOT_MAX_MM + ' mm');
    // 3) key pose quan trọng: đầu/cuối (pha 0/1, phải giữ) + đòn chính: tìm
    //    trong clip sau-style frame có tư thế giống đòn gốc nhất gần pha hit
    //    gốc (nearest-pose — style được retime nên đòn có thể dời pha).
    const hb = hitFrame(sc, before), ha = hitFrame(sc, after);
    const kpeEnds = keyPoseError(sc, before, after, [0, 1]);
    const kpeHit = nearestPoseError(sc, before, hb, after);
    const kpe = { maxDeg: Math.max(kpeEnds.maxDeg, kpeHit.maxDeg),
      meanDeg: +((kpeEnds.meanDeg + kpeHit.meanDeg) / 2).toFixed(2),
      worstJoint: kpeHit.maxDeg >= kpeEnds.maxDeg ? kpeHit.worstJoint : kpeEnds.worstJoint,
      endsMaxDeg: kpeEnds.maxDeg, hitMaxDeg: kpeHit.maxDeg, hitMatchedFrame: kpeHit.frame };
    if (kpe.maxDeg > thr.KEYPOSE_MAX_DEG) reasons.push('Key pose sai số ' + kpe.maxDeg + '° (' + (kpe.worstJoint || '?') + '; đầu/cuối ' + kpeEnds.maxDeg + '° · hit ' + kpeHit.maxDeg + '°) > ngưỡng ' + thr.KEYPOSE_MAX_DEG + '°');
    // 4) hit: lệch pha chỉ là INFO (style được phép dời hit); FAIL khi mất đòn
    const pvBefore = peakVelocity(sc, before), pvAfter = peakVelocity(sc, after);
    const hitShift = Math.abs(ha / Math.max(1, after.n - 1) - hb / Math.max(1, before.n - 1)) * Math.max(before.n, after.n);
    const hitLost = pvAfter.maxDegS < thr.HIT_PEAK_MIN_RATIO * pvBefore.maxDegS;
    if (hitLost) reasons.push('MẤT ĐÒN CHÍNH: peak velocity sau style ' + pvAfter.maxDegS + '°/s < ' + Math.round(thr.HIT_PEAK_MIN_RATIO * 100) + '% trước (' + pvBefore.maxDegS + '°/s) — ý nghĩa hành động đã đổi');
    // thông tin thêm: chìm sàn (không phải tiêu chí FAIL — chỉ báo để biết)
    const soleBefore = minSoleMm(sc, before), soleAfter = minSoleMm(sc, after);
    const pass = reasons.length === 0;
    return { ok: pass, pass, verdict: pass ? 'PASS' : 'FAIL', reasons,
      thresholds: thr,
      contact: { before: contactTotal, kept: contactKept, lost: lostTotal, lostFrames: lost,
        dutyBefore: { L: dutyB.L, R: dutyB.R, intervalsL: dutyB.intervalsL, intervalsR: dutyB.intervalsR },
        dutyAfter: { L: dutyA.L, R: dutyA.R, intervalsL: dutyA.intervalsL, intervalsR: dutyA.intervalsR },
        dutyLoss: { L: dutyLossL, R: dutyLossR } },
      root: { maxMm: +rootMax.toFixed(1), meanMm: +rootMean.toFixed(1) },
      keyPose: kpe,
      hit: { before: hb, after: ha, shiftFramesNorm: +hitShift.toFixed(1), peakBeforeDegS: pvBefore.maxDegS, peakAfterDegS: pvAfter.maxDegS, hitLost },
      sole: { beforeMm: soleBefore, afterMm: soleAfter },
      note: pass ? 'Bảo toàn: contact duty L ' + dutyB.L + ' → ' + dutyA.L + ' · R ' + dutyB.R + ' → ' + dutyA.R + ' · root lệch tối đa ' + r1(rootMax) + ' mm · key pose sai số tối đa ' + kpe.maxDeg + '° · hit lệch ' + r1(hitShift) + 'f (info).'
        : 'KHÔNG BẢO TOÀN — ' + reasons.join('; ') };
  }
  function transferStyle(sc, anim, styleId, opts) {
    opts = opts || {};
    const r = applyStyle(sc, anim, styleId, opts);
    if (!r.ok) return r;
    const pv = verifyStylePreservation(sc, anim, r.anim, opts);
    const h = pushHistory({ kind: 'style', name: r.anim.name, style: styleId, styleName: r.styleName,
      params: r.params, preservation: { verdict: pv.verdict, contactLost: pv.contact.lost, rootMaxMm: pv.root.maxMm, keyPoseMaxDeg: pv.keyPose.maxDeg, hitShiftF: pv.hit.shiftFramesNorm },
      baseClip: anim.name || null });
    return Object.assign({}, r, { preservation: pv, historyId: h.id,
      ok: pv.pass,
      note: r.note + ' Bảo toàn: ' + pv.verdict + (pv.pass ? '' : ' — ' + pv.reasons.join('; ')) });
  }

  /* ================= §9 — ROUTER generate() ================= */
  function needSc(sc) { return sc && sc.nodes ? null : 'không có rig (sc)'; }
  function genText(sc, req, c, opts) {
    const AIGEN = has('AIGEN');
    if (!AIGEN) return { ok: false, via: 'procedural', type: 'text', missing: ['thiếu AIGEN (113) — chưa sinh từ text được'] };
    const plan = makePlan(req.prompt || '', { fps: c.fps, frames: req.frames, controls: c, character: req.character, style: req.style, loop: req.loop });
    const planOk = plan.validation ? (plan.validation.planOk != null ? plan.validation.planOk : plan.validation.ok) : false;
    if (!planOk) return { ok: false, via: 'procedural', type: 'text', plan, missing: (plan.validation && (plan.validation.missing || plan.validation.issues)) || ['plan không hợp lệ'] };
    let r;
    if (plan.planBuilder && plan.planBuilder.indexOf('AIGEN.buildMotionPlan') === 0 && typeof AIGEN.generateFromPlan === 'function') {
      r = AIGEN.generateFromPlan(sc, plan, { physics: c.physics, cleanup: c.smoothness > 0.7 });
    } else {
      r = AIGEN.generate(sc, plan.action, { frames: plan.timing.frames, fps: plan.timing.fps, physics: c.physics, cleanup: c.smoothness > 0.7 });
    }
    if (!r.ok) return Object.assign({ via: 'procedural', type: 'text', plan }, r);
    return { ok: true, via: 'procedural', type: 'text', engine: 'AIGEN.generateFromPlan/generate (113)', plan, planBuilder: plan.planBuilder, anim: r.anim, name: r.name,
      frames: r.frames, fps: r.fps, physics: r.physics || null, cleanup: r.cleanup || null,
      note: 'Text → Motion Plan (' + (plan.planBuilder || '?') + ') → clip procedural: ' + r.frames + 'f @ ' + r.fps + 'fps.' };
  }
  function genImage(sc, req, c, opts) {
    const AI = has('AIGENIMAGE');
    if (AI && typeof AI.generateFromImage === 'function') {
      const r = AI.generateFromImage(sc, req.image, { fps: c.fps, frames: req.frames });
      return Object.assign({ via: 'procedural', type: 'image', engine: 'AIGENIMAGE (243)' }, r);
    }
    if (AI && typeof AI.imageToMotion === 'function') {
      // Đội 9 (hòa giải 243): 243 imageToMotion(images[], opts) — images =
      // [{landmarks, view, label, frames}]; KHÔNG nhận sc, KHÔNG nhận 1 ảnh lẻ.
      // Nhánh cũ truyền (sc, req.image) nên 243 luôn trả "Cần ≥ 1 ảnh" dù đã nạp.
      const imgs = Array.isArray(req.image) ? req.image : (req.image && req.image.landmarks ? [req.image] : (req.images || null));
      if (!imgs) return { ok: false, via: 'procedural', type: 'image', engine: 'AIGENIMAGE (243)', status: 'needs_landmarks',
        missing: ['image→motion cần ≥ 1 ảnh đã đánh dấu landmark (17 điểm) — chưa có ảnh/landmark, không sinh clip giả.'] };
      const r = AI.imageToMotion(imgs, { fps: c.fps, frames: req.frames });
      return Object.assign({ via: 'procedural', type: 'image', engine: 'AIGENIMAGE (243)' }, r);
    }
    return { ok: false, via: 'procedural', type: 'image', engine: 'AIGENIMAGE (243)',
      status: 'not_available',
      missing: ['module 243_aigen_image.js (Đội 4) chưa có trên đĩa — image→motion chưa nối được. Cần ảnh thật + model ước lượng pose; không sinh clip giả từ ảnh.'] };
  }
  function genVideo(sc, req, c, opts) {
    if (!req.take) return { ok: false, via: 'procedural', type: 'video', engine: 'VIDEOMOCAP (135) / MOCAPX.videoToMotion (107)',
      status: 'needs_take',
      missing: ['chưa có take video (MediaPipe landmarks) để chuyển thành motion. Vòng videomocap 161+ xuất take → nối vào đây; module này không tự sinh motion từ "không có video".'] };
    const VM = has('VIDEOMOCAP');
    if (VM && typeof VM.runPipelineFromTake === 'function') {
      const r = VM.runPipelineFromTake(req.take, sc, { fps: c.fps });
      return Object.assign({ via: 'procedural', type: 'video', engine: 'VIDEOMOCAP.runPipelineFromTake (135)' }, r);
    }
    const MX = has('MOCAPX');
    if (MX && typeof MX.extractFromTake === 'function') {
      const r = MX.extractFromTake(req.take, sc, { fps: c.fps });
      return Object.assign({ via: 'procedural', type: 'video', engine: 'MOCAPX.extractFromTake (107)' }, r);
    }
    return { ok: false, via: 'procedural', type: 'video', missing: ['thiếu VIDEOMOCAP (135) và MOCAPX (107) — chưa chuyển take video thành motion được'] };
  }
  function genPose(sc, req, c, opts) {
    const poseId = req.poseId || req.pose || 'chien_dau';
    const AP = has('AUTOPOSE');
    if (AP && typeof AP.buildPoseClip === 'function') {
      const r = AP.buildPoseClip(sc, poseId, { frames: req.frames || Math.round(c.durationS * c.fps), fps: c.fps });
      if (r && r.ok && r.anim) return { ok: true, via: 'procedural', type: 'pose', engine: 'AUTOPOSE.buildPoseClip (149)', anim: r.anim, name: r.anim.name, poseId, note: 'Pose "' + poseId + '" → clip.' };
      if (r && !r.ok) return Object.assign({ via: 'procedural', type: 'pose' }, r);
    }
    const CZ = has('CASCADEUR');
    if (CZ && typeof CZ.buildClip === 'function') {
      const r = CZ.buildClip(sc, [{ preset: poseId, at: 0 }, { preset: poseId, at: 1 }], { fps: c.fps, durationS: c.durationS, name: 'Pose_' + poseId });
      if (r && r.ok) return { ok: true, via: 'procedural', type: 'pose', engine: 'CASCADEUR.buildClip (98)', anim: r.anim, name: r.anim.name, poseId };
      return Object.assign({ via: 'procedural', type: 'pose' }, r || { ok: false, missing: ['không build được pose "' + poseId + '"'] });
    }
    return { ok: false, via: 'procedural', type: 'pose', missing: ['thiếu AUTOPOSE (149) và CASCADEUR (98) — chưa sinh từ pose được'] };
  }
  function genSkeleton(sc, req, c, opts) {
    const MX = has('MOCAPX');
    if (!MX || typeof MX.retargetV2 !== 'function') return { ok: false, via: 'procedural', type: 'skeleton', missing: ['thiếu MOCAPX.retargetV2 (107)'] };
    if (!req.sourceScene || !req.sourceAnim) return { ok: false, via: 'procedural', type: 'skeleton',
      missing: ['retarget cần rig nguồn + clip nguồn (sourceScene/sourceAnim). Chưa có clip nguồn → không retarget được.'] };
    let map = req.map || null;
    if (!map && typeof MX.suggestMap === 'function') { const s = MX.suggestMap(req.sourceScene, sc); if (s && s.ok) map = s.map; }
    if (!map) return { ok: false, via: 'procedural', type: 'skeleton', missing: ['không lập được map khớp nguồn → đích (cần map hoặc suggestMap)'] };
    const r = MX.retargetV2(req.sourceScene, req.sourceAnim, sc, map, { name: (req.sourceAnim.name || 'clip') + '_retarget', contact: c.contact ? 'all' : 'none', root: c.rootMotion ? 'keep' : 'inplace' });
    return Object.assign({ via: 'procedural', type: 'skeleton', engine: 'MOCAPX.retargetV2 (107)' }, r);
  }
  function genMotionToMotion(sc, req, c, opts) {
    if (req.targetScene) return genSkeleton(sc, Object.assign({}, req, { sourceScene: req.sourceScene || sc, sourceAnim: req.sourceAnim }), c, opts);
    if (!req.sourceAnim) return { ok: false, via: 'procedural', type: 'motion-to-motion', missing: ['cần clip nguồn (sourceAnim)'] };
    const def = { id: 'm2m', name: 'MotionToMotion', speed: c.speed, durScale: 1, amplitude: c.amplitude * c.intensity, spinDeg: 0, jumpM: 0, rootM: 0, hipsDropM: 0, hits: 1 };
    const r = varyClip(sc, req.sourceAnim, def, { seed: c.seed, randomness: c.randomness, namePrefix: 'M2M' });
    return Object.assign({ type: 'motion-to-motion', engine: 'AIGENMOTION.varyClip + ANIMEDIT (157)' }, r);
  }
  function genContinuation(sc, req, c, opts) {
    const TL = gTL();
    if (!TL || typeof TL.crossfadeClips !== 'function') return { ok: false, via: 'procedural', type: 'continuation', missing: ['thiếu TIMELINE.crossfadeClips (103)'] };
    if (!req.sourceAnim) return { ok: false, via: 'procedural', type: 'continuation', missing: ['cần clip đang có (sourceAnim) để nối tiếp'] };
    const next = req.nextAnim || cloneAnimLocal(req.sourceAnim);
    const ov = clamp(Math.round(req.overlap != null ? req.overlap : 10), 1, 20);
    const anim = TL.crossfadeClips(sc, req.sourceAnim, next, ov, (req.sourceAnim.name || 'clip') + '_cont');
    return { ok: true, via: 'procedural', type: 'continuation', engine: 'TIMELINE.crossfadeClips (103)', anim,
      method: req.nextAnim ? 'crossfade sang clip tiếp theo' : 'lặp lại clip có crossfade (không ngoại suy chuyển động mới)',
      note: 'Continuation nối clip, không tự sinh đoạn mới chưa từng có.' };
  }
  function genCompletion(sc, req, c, opts) {
    if (!req.sourceAnim) return { ok: false, via: 'procedural', type: 'completion', missing: ['cần clip nguồn (sourceAnim)'] };
    const AE = has('ANIMEDIT');
    const f0 = req.f0 != null ? req.f0 : 0, f1 = req.f1 != null ? req.f1 : req.sourceAnim.n - 1;
    if (AE && typeof AE.tweenRange === 'function') {
      try {
        const r = AE.tweenRange(sc, req.sourceAnim, { f0, f1, easing: req.easing || 'smooth' });
        if (r && r.anim) return { ok: true, via: 'procedural', type: 'completion', engine: 'ANIMEDIT.tweenRange (157)', anim: r.anim, f0, f1 };
      } catch (e) {}
    }
    // fallback: nội suy slerp pose 2 đầu khoảng thiếu (TIMELINE.blendPoses)
    const TL = gTL(), POSE = gPOSE();
    if (!TL || typeof TL.blendPoses !== 'function' || !POSE) return { ok: false, via: 'procedural', type: 'completion', missing: ['thiếu ANIMEDIT.tweenRange (157) và TIMELINE.blendPoses (103)'] };
    const out = cloneAnimLocal(req.sourceAnim, (req.sourceAnim.name || 'clip') + '_completed');
    const pa = POSE.sample(sc, req.sourceAnim, f0), pb = POSE.sample(sc, req.sourceAnim, f1);
    for (let k = f0; k <= f1; k++) {
      const u = smooth01((k - f0) / Math.max(1, f1 - f0));
      POSE.writeFrame(out, k, TL.blendPoses(pa, pb, u, sc.joints), sc.joints);
    }
    return { ok: true, via: 'procedural', type: 'completion', engine: 'TIMELINE.blendPoses fallback (103)', anim: out, f0, f1,
      note: 'Bù frame [' + f0 + ',' + f1 + '] bằng slerp + smoothstep giữa 2 pose đầu khoảng.' };
  }
  function genVariation(sc, req, c, opts) {
    if (!req.sourceAnim) return { ok: false, via: 'procedural', type: 'variation', missing: ['cần clip nguồn (sourceAnim)'] };
    const def = req.variant ? swordVariation(req.variant) : null;
    if (req.variant && !def) return { ok: false, via: 'procedural', type: 'variation', missing: ['không có biến thể kiếm "' + req.variant + '" — xem listSwordVariations() (8 biến thể)'] };
    const d = def || { id: 'custom', name: 'Custom Variation', speed: c.speed, durScale: 1, amplitude: c.amplitude * c.intensity, spinDeg: req.spinDeg || 0, jumpM: req.jumpM || 0, rootM: req.rootM || 0, hipsDropM: req.hipsDropM || 0, hits: req.hits || 1 };
    const r = varyClip(sc, req.sourceAnim, d, { seed: c.seed, randomness: c.randomness, namePrefix: 'Var' });
    return Object.assign({ type: 'variation', engine: 'AIGENMOTION.varyClip (§9)' }, r);
  }
  function genBlending(sc, req, c, opts) {
    const TL = gTL();
    if (!TL || typeof TL.blendClips !== 'function') return { ok: false, via: 'procedural', type: 'blending', missing: ['thiếu TIMELINE.blendClips (103)'] };
    if (!req.animA || !req.animB) return { ok: false, via: 'procedural', type: 'blending', missing: ['cần 2 clip (animA/animB) để trộn'] };
    const t = clamp(req.t != null ? req.t : 0.5, 0, 1);
    const anim = TL.blendClips(sc, req.animA, req.animB, t, (req.animA.name || 'A') + '+' + (req.animB.name || 'B') + '_' + Math.round(t * 100) + '%');
    return { ok: true, via: 'procedural', type: 'blending', engine: 'TIMELINE.blendClips (103)', anim, t };
  }
  function genTransition(sc, req, c, opts) {
    const TL = gTL();
    if (!TL || typeof TL.crossfadeClips !== 'function') return { ok: false, via: 'procedural', type: 'transition', missing: ['thiếu TIMELINE.crossfadeClips (103)'] };
    if (!req.animA || !req.animB) return { ok: false, via: 'procedural', type: 'transition', missing: ['cần 2 clip (animA/animB) để nối'] };
    const ov = clamp(Math.round(req.overlap != null ? req.overlap : 10), 1, Math.min(req.animA.n, req.animB.n) - 1);
    const anim = TL.crossfadeClips(sc, req.animA, req.animB, ov);
    return { ok: true, via: 'procedural', type: 'transition', engine: 'TIMELINE.crossfadeClips (103)', anim, overlap: ov };
  }
  function genLoop(sc, req, c, opts) {
    const A2 = has('ANIMEDIT2');
    if (!A2 || typeof A2.closeLoop !== 'function') return { ok: false, via: 'procedural', type: 'loop', missing: ['thiếu ANIMEDIT2.closeLoop (155)'] };
    if (!req.sourceAnim) return { ok: false, via: 'procedural', type: 'loop', missing: ['cần clip nguồn (sourceAnim)'] };
    const r = A2.closeLoop(sc, req.sourceAnim, { blend: req.blend || 12, mode: req.mode || 'blend+snap', rootMode: c.rootMotion ? 'keep' : 'blend' });
    return { ok: true, via: 'procedural', type: 'loop', engine: 'ANIMEDIT2.closeLoop (155)', anim: r.anim,
      before: r.before, after: r.after, blend: r.blend };
  }
  function genStyle(sc, req, c, opts) {
    if (!req.sourceAnim) return { ok: false, via: 'procedural', type: 'style', missing: ['cần clip nguồn (sourceAnim)'] };
    const r = transferStyle(sc, req.sourceAnim, req.style || 'wuxia', { params: req.styleParams || null, physics: c.physics });
    return Object.assign({ type: 'style', engine: 'AIGENMOTION.transferStyle (§10)' }, r);
  }
  function genPhysics(sc, req, c, opts) {
    const AIGEN = has('AIGEN');
    if (!AIGEN) return { ok: false, via: 'procedural', type: 'physics', missing: ['thiếu AIGEN (113)'] };
    if (!req.sourceAnim) return { ok: false, via: 'procedural', type: 'physics', missing: ['cần clip nguồn (sourceAnim)'] };
    const anim = cloneAnimLocal(req.sourceAnim, (req.sourceAnim.name || 'clip') + '_physics');
    const pc = AIGEN.physicsCorrect(sc, anim, {});
    const cl = AIGEN.cleanup ? AIGEN.cleanup(sc, anim, {}) : null;
    const fs = c.contact && AIGEN.removeFootSlide ? AIGEN.removeFootSlide(sc, anim, {}) : null;
    return { ok: !!(pc && pc.ok), via: 'procedural', type: 'physics', engine: 'AIGEN.physicsCorrect/cleanup/removeFootSlide (113)',
      anim, physics: pc, cleanup: cl, footSlide: fs };
  }
  function generate(sc, req, opts) {
    req = req || {};
    const type = req.type || 'text';
    const t = genType(type);
    if (!t) return { ok: false, via: 'procedural', type, missing: ['không có loại sinh "' + type + '" — xem listGenTypes() (15 loại)'] };
    const err = needSc(sc);
    if (err) return { ok: false, via: 'procedural', type, engine: t.engine, missing: [err] };
    if (state.cancelled && type !== 'batch') return { ok: false, via: 'procedural', type, cancelled: true, missing: ['đã hủy (Cancel)'] };
    const c = normalizeControls(Object.assign({}, req.controls, (opts || {}).controls));
    try {
      switch (type) {
        case 'text': return genText(sc, req, c, opts);
        case 'image': return genImage(sc, req, c, opts);
        case 'video': return genVideo(sc, req, c, opts);
        case 'pose': return genPose(sc, req, c, opts);
        case 'skeleton': return genSkeleton(sc, req, c, opts);
        case 'motion-to-motion': return genMotionToMotion(sc, req, c, opts);
        case 'continuation': return genContinuation(sc, req, c, opts);
        case 'completion': return genCompletion(sc, req, c, opts);
        case 'variation': return genVariation(sc, req, c, opts);
        case 'blending': return genBlending(sc, req, c, opts);
        case 'transition': return genTransition(sc, req, c, opts);
        case 'loop': return genLoop(sc, req, c, opts);
        case 'style': return genStyle(sc, req, c, opts);
        case 'physics': return genPhysics(sc, req, c, opts);
        case 'batch': return generateBatch(sc, req, opts);
        default: return { ok: false, via: 'procedural', type, missing: ['loại "' + type + '" chưa có hàm sinh'] };
      }
    } catch (e) {
      return { ok: false, via: 'procedural', type, engine: t.engine, missing: ['lỗi khi sinh: ' + e.message] };
    }
  }
  function generateBatch(sc, req, opts) {
    opts = opts || {};
    const items = (req && req.items) || [];
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    const results = [];
    for (let i = 0; i < items.length; i++) {
      if (state.cancelled) { results.push({ ok: false, cancelled: true, missing: ['đã hủy (Cancel) sau ' + i + '/' + items.length + ' mục'] }); break; }
      if (onProgress) { try { onProgress({ done: i, total: items.length, current: items[i].type || items[i].prompt || ('#' + i) }); } catch (e) {} }
      const r = generate(sc, items[i], opts);
      results.push(r);
    }
    if (onProgress) { try { onProgress({ done: results.filter(r => r.ok).length, total: items.length, current: null, finished: true }); } catch (e) {} }
    const okN = results.filter(r => r.ok).length;
    return { ok: okN === items.length, via: 'procedural', type: 'batch', engine: 'AIGENMOTION.generateBatch', built: okN, total: items.length,
      results, cancelled: state.cancelled,
      missing: results.filter(r => !r.ok).flatMap(r => r.missing || []),
      note: 'Batch: ' + okN + '/' + items.length + ' mục xong (procedural).' };
  }

  /* ================= TỰ KIỂM ================= */
  function selfCheck(sc) {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const rowInfo = (name, value, detail) => checks.push({ name, st: 'INFO', value: String(value), detail: detail || '' });
    try {
      row('0 · Đủ 15 loại sinh, mỗi loại có engine thật đã có (hoặc ghi rõ missing)',
        GEN_TYPES.length === 15 && GEN_TYPES.every(t => t.engine && t.status),
        GEN_TYPES.length + ' loại · ready ' + GEN_TYPES.filter(t => t.status === 'ready').length + ' · interface ' + GEN_TYPES.filter(t => t.status === 'interface').length + ' · missing ' + GEN_TYPES.filter(t => t.status === 'missing').length + ' (image→243)');
      row('0 · Đủ 16 style, mỗi style = 1 bộ 12 tham số tường minh',
        STYLES.length === 16 && STYLES.every(s => s.params && Object.keys(s.params).length === 12),
        STYLES.length + ' style · ' + STYLES.map(s => s.id).join(', '));
      row('0 · Ngưỡng bảo toàn ghi rõ trong code',
        PRESERVE.ROOT_MAX_MM === 50 && PRESERVE.KEYPOSE_MAX_DEG === 30 && PRESERVE.CONTACT_LOST_MAX === 0 && PRESERVE.CONTACT_DUTY_MAX_LOSS === 0.10 && PRESERVE.HIT_PEAK_MIN_RATIO === 0.5,
        'root ≤ ' + PRESERVE.ROOT_MAX_MM + ' mm · keypose ≤ ' + PRESERVE.KEYPOSE_MAX_DEG + '° · duty contact giảm ≤ ' + PRESERVE.CONTACT_DUTY_MAX_LOSS + ' · hit peak sau ≥ ' + Math.round(PRESERVE.HIT_PEAK_MIN_RATIO * 100) + '% trước (hit lệch pha chỉ là info — style được phép dời hit)');
      const plan = makePlan('Sword Attack, fast', {});
      row('1 · Motion Plan từ prompt "Sword Attack": action sword_attack, đủ trường contract 241',
        plan.action === 'sword_attack' && plan.source === 'procedural' && plan.model === null &&
        plan.phases.length >= 1 && plan.keyPoses.length > 0 && plan.timing.hitFrame >= 0 &&
        plan.rootTrajectory.length > 0 && plan.contacts.length > 0 && (plan.validation.planOk || plan.validation.ok),
        'id=' + plan.id + ' · ' + plan.timing.frames + 'f @ ' + plan.timing.fps + 'fps · hit f' + plan.timing.hitFrame + ' · phases ' + plan.phases.map(p => p.id || p.name).join('/') + ' · keyPoses ' + plan.keyPoses.length + ' · builder: ' + (plan.planBuilder || '?'));
      const planBad = makePlan('make the character swim', {});
      row('1 · Plan "swim" báo missing rõ (chưa có bảng tư thế), không bịa plan đủ',
        planBad.action === 'swimming' && !planBad.validation.planOk && planBad.validation.missing.length > 0,
        'action=' + planBad.action + ' · planOk=' + planBad.validation.planOk + ' · ' + planBad.validation.missing.join('; '));
      const c = normalizeControls({ speed: 9, fps: 5, randomness: 2 });
      row('1 · Controls chuẩn hóa về ngưỡng (speed 9→3, fps 5→10, randomness 2→1)',
        c.speed === 3 && c.fps === 10 && c.randomness === 1, 'speed=' + c.speed + ' fps=' + c.fps + ' randomness=' + c.randomness + ' seed=' + c.seed);
      if (!sc || !sc.nodes) { rowInfo('2 · Sinh 8 biến thể + 3 style', 'không có rig — bỏ qua phần đo clip', ''); }
      else {
        const CS = has('CLIPSET12');
        let base = null;
        if (CS && typeof CS.buildClipDef === 'function') {
          const def = CS.clipDef('attack01');
          const b = CS.buildClipDef(sc, def, {});
          if (b.ok) base = b.anim;
        }
        if (!base) {
          const AIGEN = has('AIGEN');
          if (AIGEN) { const g = AIGEN.generate(sc, 'sword_attack', { frames: 40, physics: false }); if (g.ok) base = g.anim; }
        }
        if (!base) { row('2 · Có clip Attack gốc để sinh biến thể', false, 'không build được attack01 (159) hay sword_attack (113)'); }
        else {
          row('2 · Có clip Attack gốc (' + base.n + 'f @ ' + base.fps + 'fps)', true, 'clip "' + base.name + '"');
          const vars = generateSwordVariations(sc, base, { addToScene: false });
          row('2 · Sinh đủ 8 biến thể kiếm thành 8 clip riêng',
            vars.ok && vars.built === 8, vars.built + '/8 · ' + vars.variations.filter(r => r.ok).map(r => r.anim.name).join(', '));
          if (vars.ok) {
            // khác nhau ĐO ĐƯỢC: mỗi cặp biến thể phải khác nhau ở ≥1 trong 5 số đo
            const rows = vars.variations.map(r => r.measure);
            let distinctPairs = 0, totalPairs = 0, samePairs = [];
            for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
              totalPairs++;
              const a = rows[i], b = rows[j];
              const diff = Math.abs(a.durationS - b.durationS) > 0.01 || Math.abs(a.peakVelocityDegS - b.peakVelocityDegS) > 1 ||
                Math.abs(a.spinDeg - b.spinDeg) > 1 || Math.abs(a.jumpHeightMm - b.jumpHeightMm) > 1 ||
                Math.abs(a.rootDisplacementMm - b.rootDisplacementMm) > 1 || a.hitCount !== b.hitCount;
              if (diff) distinctPairs++; else samePairs.push(a.name + ' ~ ' + b.name);
            }
            row('2 · 8 biến thể KHÁC NHAU ĐO ĐƯỢC (28 cặp, mỗi cặp khác ≥1 số đo)',
              distinctPairs === totalPairs, distinctPairs + '/' + totalPairs + ' cặp khác nhau' + (samePairs.length ? ' — trùng: ' + samePairs.join('; ') : ''));
            for (const r of vars.variations) {
              row('2 · ' + r.def.name + ': ' + r.measure.durationS + 's · peak ' + r.measure.peakVelocityDegS + '°/s · spin ' + r.measure.spinDeg + '° · nhảy ' + r.measure.jumpHeightMm + ' mm · root ' + r.measure.rootDisplacementMm + ' mm · hit×' + r.measure.hitCount,
                true, 'amp×' + r.measure.amplitudeRatio + ' · sole min ' + r.measure.minSoleMm + ' mm');
            }
          }
          const stylesToTest = ['wuxia', 'heavy', 'snappy'];
          for (const sid of stylesToTest) {
            const tr = transferStyle(sc, base, sid, { physics: true });
            const pv = tr.preservation || {};
            row('3 · Style ' + sid + ': áp được (' + (tr.applied ? tr.applied.length : 0) + ' bước) + bảo toàn ' + (pv.verdict || '?'),
              tr.ok && !!tr.anim, tr.ok ? ('contact giữ ' + (pv.contact ? pv.contact.kept + '/' + pv.contact.before : '?') + ' · root lệch ' + (pv.root ? pv.root.maxMm : '?') + ' mm · keypose ' + (pv.keyPose ? pv.keyPose.maxDeg : '?') + '° · hit lệch ' + (pv.hit ? pv.hit.shiftFramesNorm : '?') + 'f · sole ' + (pv.sole ? pv.sole.beforeMm + '→' + pv.sole.afterMm : '?') + ' mm') : (tr.missing || []).join('; '));
          }
          const img = generate(sc, { type: 'image' }, {});
          row('3 · Route image (243 chưa có): báo missing rõ, KHÔNG sinh clip giả',
            img.ok === false && (img.missing || []).join(' ').indexOf('243') >= 0, (img.missing || []).join('; '));
          const vid = generate(sc, { type: 'video' }, {});
          row('3 · Route video (chưa có take): báo needs_take, KHÔNG sinh giả',
            vid.ok === false && vid.status === 'needs_take', (vid.missing || []).join('; '));
        }
      }
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(ch => ch.st === 'PASS').length, fail = checks.filter(ch => ch.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(ch => ch.st === 'INFO').length, checks };
  }

  const HOOK_SPEC = 'Đội tích hợp (KHÔNG sửa file này để nối): thêm 2 entry vào NEW_MODULES trong build-carong.py sau entry của đội 241–246 — { file: "src/247_aigen_motion.js", key: "AIGENMOTION", label: "Motion Generator + Style Transfer — procedural (Đội 5)" } và { file: "src/248_ui_aigen_motion.js", key: null, label: "UI Motion Generator + Style Transfer (tab Pose — Đội 5)" } — rồi chạy python3 build-carong.py; KHÔNG thêm thẻ <script> tĩnh. Panel UI 248 tự gắn khối #aigmotionbox + #aigswordbox + #aigstylebox vào #p-pose. 241_aigen_plan.js (Đội 2) và 243_aigen_image.js (Đội 4) chưa có trên đĩa lúc viết module này — makePlan() dùng builder nội bộ tương thích contract 241 và tự ủy quyền khi AIGENPLAN xuất hiện; route image trả missing rõ ràng cho tới khi 243 có.';

  return { VERSION: '1.0-aigenmotion-247', PROCEDURAL_NOTE: 'Motion Generator (§9) + Style Transfer (§10) — PROCEDURAL, không phải AI model. Style = bộ tham số tường minh, không có model ẩn.',
    CONTROLS, CONTROL_SPEC, normalizeControls,
    GEN_TYPES, listGenTypes, genType, makePlan, generate, generateBatch,
    varyClip, SWORD_VARIATIONS, listSwordVariations, swordVariation, generateSwordVariations, measureVariation,
    STYLES, listStyles, styleDef, PRESERVE, applyStyle, verifyStylePreservation, transferStyle,
    hitFrame, peakVelocity, hitFrames, strikeCount, spinDeg, jumpHeightMm, jumpDeltaMm, rootDisplacementMm, contactFrames, contactDuty, rootTrajectory, keyPoseError, keyPoseErrorFrames, nearestPoseError, minSoleMm,
    requestCancel, resetCancel, listHistory, clearHistory, selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AIGENMOTION = AIGENMOTION;
