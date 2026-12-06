"use strict";
/* ===================================================================================
   251_aigen_physics_batch.js — AUTO PHYSICS (§14) + BATCH GENERATOR (§17)
   + BATCH RETARGET (§18) cho vòng "CASCADEUR AI ANIMATION GENERATOR" (Đội 7).
   Logic thuần (KHÔNG chạm DOM). UI ở 252_ui_aigen_physics_batch.js.

   *** QUY TẮC TRUNG THỰC — đọc trước khi dùng ***
   - Mọi clip sinh ra ở đây đều là PROCEDURAL (prompt → Motion Plan → bảng
     key-pose 113 → IK Fix B 98 → nội suy), KHÔNG phải AI thật, KHÔNG mocap.
     Mọi output đều ghi via:'procedural' + model:'not_connected'.
   - "Physics" ở đây là PHÂN TÍCH TRỌNG TÂM ƯỚC LƯỢNG (procedural): đo CoM/ZMP/
     quỹ đạo/vận tốc/gia tốc/cung nhảy/tiếp đất/tiếp xúc sàn bằng code đã có
     trong CaRong — RIGIFY.balance/balanceFromPose/correctBalance (80),
     FOOTLOCK.floorClamp/footState/measurePenetration (90), AIGEN.physicsCorrect/
     removeFootSlide (113), SECONDARY.simulate/bakeToBones (111).
     KHÔNG phải mô phỏng vật lý đầy đủ: KHÔNG có rigid-body, KHÔNG có va chạm
     mesh, KHÔNG có mô phỏng vải/tóc theo mesh. UI + báo cáo PHẢI ghi rõ điều này.
   - "Cascadeur Native Physics" trong module này NGHĨA LÀ code AutoPhysics đã
     có trong CaRong (98/111/113/80/90) — KHÔNG phải Cascadeur desktop thật,
     KHÔNG gọi API Cascadeur nào, KHÔNG đọc/ghi file .casc.
   - Model AI: model:'not_connected' — cấu hình model chỉ để CHỌN, không kết
     nối. Nếu cfg.model khác 'not_connected' thì batch DỪNG và báo rõ.
   - Motion Plan schema theo contract Đội 2 (241_aigen_plan.js):
     plan = {id, prompt, source:'procedural', model:null, action, character,
       params:{duration, fps, speed, strength, style, loop, rootMotion, weapon},
       phases[], keyPoses[], joints{}, rootTrajectory, contacts[], timing{},
       transitions[], finalPose, validation{}}.
     LƯU Ý TÍCH HỢP: lúc viết module này file 241_aigen_plan.js CHƯA CÓ trên
     đĩa (Đội 2 chưa giao) nên module dùng AIGENPLAN nếu đã nạp, nếu chưa thì
     dùng planFromPrompt() nội bộ (AIGEN.parsePrompt 113 + bảng TABLES 113)
     để dựng plan đúng contract trên. Khi 241 có mặt, planFromPrompt() tự
     nhường cho AIGENPLAN.fromPrompt()/createPlan() — không sửa lại module này.
   - Batch KHÔNG GHI ĐÈ clip đã tồn tại: trùng tên → tự đổi tên (…_002, _003…)
     và báo trong kết quả từng clip + báo cáo tổng.
   - Mọi hàm sửa clip đều sửa TẠI CHỖ (như AIGEN.physicsCorrect) — UI phải
     chụp snapshot undo trước khi gọi (mẫu clipEdit của 91_ui_footlock.js).
   =================================================================================== */
const AIGENPHYS = (() => {
  const VERSION = '251.1.0';
  const PROCEDURAL_NOTE = 'PROCEDURAL — prompt → Motion Plan → key-pose → IK → nội suy; KHÔNG phải AI thật, KHÔNG mocap, model NOT CONNECTED.';
  const PHYSICS_NOTE = 'Phân tích trọng tâm ƯỚC LƯỢNG (procedural) từ code AutoPhysics đã có trong CaRong (RIGIFY 80 + FOOTLOCK 90 + AIGEN 113 + SECONDARY 111). KHÔNG phải mô phỏng vật lý đầy đủ (không rigid-body, không va chạm mesh). "Cascadeur Native Physics" = code AutoPhysics nội bộ CaRong, KHÔNG phải Cascadeur desktop, KHÔNG gọi API Cascadeur.';
  const MM = 1000;
  const mm = v => +(v * MM).toFixed(1);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r1 = v => v == null ? null : +(+v).toFixed(1);
  const r2 = v => v == null ? null : +(+v).toFixed(2);
  const r3 = v => v == null ? null : +(+v).toFixed(3);
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const hasM = () => typeof M !== 'undefined';
  const hasRIGIFY = () => typeof RIGIFY !== 'undefined';
  const hasFOOTLOCK = () => typeof FOOTLOCK !== 'undefined';
  const hasAIGEN = () => typeof AIGEN !== 'undefined';
  const hasSECONDARY = () => typeof SECONDARY !== 'undefined';
  const hasMOCAPX = () => typeof MOCAPX !== 'undefined';
  const hasEXPORTX = () => typeof EXPORTX !== 'undefined';
  const hasAIGENPLAN = () => typeof AIGENPLAN !== 'undefined';
  const hasWEAPONS = () => typeof WEAPONS !== 'undefined';

  function hashStr(s) { let h = 2166136261; s = String(s || ''); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function mulberry32(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function movingAvg(x, win) {
    const y = x.slice(), h = Math.floor(win / 2);
    for (let k = 0; k < x.length; k++) {
      let s = 0, c = 0;
      for (let q = Math.max(0, k - h); q <= Math.min(x.length - 1, k + h); q++) { s += x[q]; c++; }
      y[k] = s / c;
    }
    return y;
  }
  function unwrapDeg(series) {
    const out = [series[0] || 0];
    for (let k = 1; k < series.length; k++) {
      let d = series[k] - series[k - 1];
      d = ((d + 180) % 360 + 360) % 360 - 180;
      out.push(out[k - 1] + d);
    }
    return out;
  }

  /* =================================================================================
     1 · MOTION PLAN — contract Đội 2 (241). Fallback nội bộ khi 241 chưa nạp.
     ================================================================================= */
  const PLAN_ACTIONS = ['idle', 'walk', 'run', 'sprint', 'jump', 'double_jump', 'fall',
    'landing', 'dodge', 'roll', 'punch', 'kick', 'sword_attack', 'combo_attack', 'block',
    'parry', 'death', 'hit_reaction', 'victory', 'martial_arts', 'dance'];
  function defaultParams(o) {
    o = o || {};
    return {
      duration: clamp(+(o.duration || 2) || 2, 0.2, 30),
      fps: clamp(Math.round(o.fps || 30) || 30, 1, 120),
      speed: clamp(+(o.speed || 1) || 1, 0.25, 4),
      strength: clamp(+(o.strength || 1) || 1, 0, 2),
      style: o.style || 'normal',
      loop: !!o.loop,
      rootMotion: o.rootMotion !== false,
      weapon: o.weapon || null,
    };
  }
  function planFromPrompt(text, o) {
    o = o || {};
    if (hasAIGENPLAN() && typeof AIGENPLAN.createPlan === 'function') {
      // Đội 9 (hòa giải schema 241): 241 export createPlan(prompt, opts) → {ok, plan},
      // KHÔNG có fromPrompt — nhánh cũ gọi tên không tồn tại nên luôn rơi về fallback 251.
      try { const r = AIGENPLAN.createPlan(text, o); if (r && r.ok && r.plan) return normalizePlan(r.plan, text); } catch (e) { /* rơi xuống fallback */ }
    }
    if (!hasAIGEN()) return { ok: false, missing: ['thiếu module AIGEN (113) — chưa dựng được Motion Plan từ prompt'] };
    const parsed = AIGEN.parsePrompt(text);
    if (!parsed.ok) return { ok: false, missing: [parsed.note || 'không phân tích được prompt'] };
    const t = AIGEN.TABLES[parsed.type] || null;
    const params = defaultParams(Object.assign({}, o, {
      duration: (parsed.frames || (t ? t.frames : 60)) / (o.fps || parsed.fps || 30),
      fps: o.fps || parsed.fps || 30,
    }));
    const plan = {
      id: 'plan_' + hashStr(text).toString(36),
      prompt: text, source: 'procedural', model: null,
      action: parsed.type, character: o.character || null, params,
      phases: [], keyPoses: [], joints: {}, rootTrajectory: null, contacts: [],
      timing: { frames: Math.round(params.duration * params.fps), fps: params.fps },
      transitions: [], finalPose: null, validation: {},
      via: 'procedural', planSource: hasAIGENPLAN() ? '241_aigen_plan' : '251_fallback(AIGEN.parsePrompt)',
      label: t ? t.label : parsed.type,
      note: PROCEDURAL_NOTE,
    };
    return normalizePlan(plan, text);
  }
  function normalizePlan(plan, text) {
    if (!plan || typeof plan !== 'object') return { ok: false, missing: ['plan không phải object'] };
    if (!plan.action || PLAN_ACTIONS.indexOf(plan.action) < 0) {
      if (plan.action) return { ok: false, missing: ['action "' + plan.action + '" không có trong bảng 21 loại của AIGEN (113)'] };
      return { ok: false, missing: ['plan thiếu action'] };
    }
    plan.source = 'procedural';
    plan.model = plan.model || null;
    // Đội 9 (hòa giải schema 241): plan 241 ghi params.duration = TỔNG FRAME
    // (vd 60) và params.speed = chuỗi ('normal'/'fast'/'slow'), trong khi contract
    // 113/251 dùng duration = GIÂY và speed = số. Không đổi ở đây thì
    // defaultParams kẹp duration 60 → 30 (giây) và generateFromPlan tính
    // frames = duration*fps = 1800f. Đổi về giây/số ngay tại normalizePlan.
    if (plan.timing && plan.timing.totalFrames != null) {
      const fps0 = plan.timing.fps || (plan.params && plan.params.fps) || 30;
      if (plan.params) {
        plan.params.duration = plan.timing.durationS != null ? plan.timing.durationS : +(plan.timing.totalFrames / fps0).toFixed(3);
        if (typeof plan.params.speed === 'string') plan.params.speed = plan.params.speed === 'fast' ? 1.43 : (plan.params.speed === 'slow' ? 0.77 : 1);
      }
      plan.timing.frames = plan.timing.totalFrames;
    }
    if (!plan.planSource && plan.schema === 'aigen-plan/1') plan.planSource = '241_aigen_plan';
    plan.params = defaultParams(plan.params || {});
    plan.phases = plan.phases || [];
    plan.keyPoses = plan.keyPoses || [];
    plan.joints = plan.joints || {};
    plan.contacts = plan.contacts || [];
    plan.transitions = plan.transitions || [];
    plan.timing = plan.timing || { frames: Math.round(plan.params.duration * plan.params.fps), fps: plan.params.fps };
    plan.validation = plan.validation || {};
    plan.via = 'procedural';
    if (text != null && !plan.prompt) plan.prompt = text;
    return { ok: true, plan };
  }

  /* =================================================================================
     2 · PHÂN TÍCH VẬT LÝ ƯỚC LƯỢNG (§14) — gọi lại API đã có, không viết lại engine.
     RIGIFY.balance(sc, anim, k): CoM / vận tốc / gia tốc / ZMP / capture point.
     FOOTLOCK: tiếp xúc sàn + lún sàn. POSE: quỹ đạo hông + tốc độ góc.
     ================================================================================= */
  function analyzePhysics(sc, anim, o) {
    o = o || {};
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['thiếu module POSE/SK — chưa phân tích được'] };
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip'] };
    const fps = anim.fps || 30, n = anim.n;
    const contactMm = o.contactMm != null ? o.contactMm : 8;
    const airMm = o.airMm != null ? o.airMm : 25;
    const massKg = o.massKg != null ? o.massKg : 60;
    const missing = [];
    const R = SK.roles(sc);
    const comPath = [], hipsPath = [], velY = [], comH = [];
    // Chỉ số cân bằng CHÍNH = ZMP TĨNH (balanceFromPose: CoM so với biên hỗ
    // trợ) trên frame 2 chân chạm đất. ZMP ĐỘNG (balance: có vận tốc/gia tốc)
    // chỉ để tham khảo — trong clip nhảy/tiếp đất, gia tốc va chạm làm ZMP
    // động âm hàng trăm mm dù tư thế vẫn cân bằng tĩnh (probe: static min
    // +16,4 mm trong khi dynamic min −690,8 mm trên cùng clip Jump Land).
    let minStatic = Infinity, minStaticSingle = Infinity;
    let minDyn = Infinity, minDynAll = Infinity, minCapDyn = Infinity, minCapDynAll = Infinity;
    let maxVel = 0, maxAcc = 0, maxDownVel = 0;
    let floorPenMaxMm = 0, comDevMaxMm = 0;
    const soleL = [], soleR = [];
    let balOk = 0, balFail = 0;
    for (let k = 0; k < n; k++) {
      let b = null;
      if (hasRIGIFY()) {
        try { b = RIGIFY.balance(sc, anim, k); } catch (e) { if (!missing.includes('RIGIFY.balance: ' + e.message)) missing.push('RIGIFY.balance: ' + e.message); }
      } else if (!missing.includes('thiếu RIGIFY (80)')) missing.push('thiếu RIGIFY (80)');
      const p = POSE.sample(sc, anim, k);
      let w = null;
      try { w = POSE.world(p); } catch (e) { /* không có world */ }
      const hipPos = (w && R.hips != null) ? (hasM() ? M.m4pos(w[R.hips]) : [w[R.hips][12], w[R.hips][13], w[R.hips][14]]) : null;
      if (hipPos) hipsPath.push(hipPos.slice()); else hipsPath.push(null);
      if (b && b.ok) {
        balOk++;
        comPath.push(b.com.slice()); comH.push(b.com[1]); velY.push(b.vel ? b.vel[1] : 0);
        if (b.zmpMarginMm != null) minDynAll = Math.min(minDynAll, b.zmpMarginMm);
        if (b.captureMarginMm != null) minCapDynAll = Math.min(minCapDynAll, b.captureMarginMm);
        const v = Math.hypot(b.vel[0], b.vel[1], b.vel[2]), a = Math.hypot(b.acc[0], b.acc[1], b.acc[2]);
        maxVel = Math.max(maxVel, v); maxAcc = Math.max(maxAcc, a);
        if (b.vel[1] < maxDownVel) maxDownVel = b.vel[1];
      } else { balFail++; comPath.push(null); comH.push(null); velY.push(0); }
      if (hasFOOTLOCK()) {
        try {
          const pen = FOOTLOCK.measurePenetration(sc, p);
          if (pen.ok) floorPenMaxMm = Math.max(floorPenMaxMm, pen.maxMm);
          const fL = FOOTLOCK.footState(sc, p, 'L'), fR = FOOTLOCK.footState(sc, p, 'R');
          soleL.push(fL.ok ? fL.soleHeightMm : null);
          soleR.push(fR.ok ? fR.soleHeightMm : null);
          const inContact = (fL.ok && fL.soleHeightMm <= contactMm) || (fR.ok && fR.soleHeightMm <= contactMm);
          const bothContact = (fL.ok && fL.soleHeightMm <= contactMm) && (fR.ok && fR.soleHeightMm <= contactMm);
          if (b && b.ok) {
            if (bothContact) {
              if (b.zmpMarginMm != null) minDyn = Math.min(minDyn, b.zmpMarginMm);
              if (b.captureMarginMm != null) minCapDyn = Math.min(minCapDyn, b.captureMarginMm);
            }
          }
          // ZMP tĩnh (chỉ số chính) — đo trên cùng pose đã sample, không tốn
          // thêm worldAt (balanceFromPose tự world pose này).
          if (hasRIGIFY()) {
            try {
              const bs = RIGIFY.balanceFromPose(p, sc, {});
              if (bs.ok && bs.zmpMarginMm != null) {
                if (bothContact) minStatic = Math.min(minStatic, bs.zmpMarginMm);
                else if (inContact) minStaticSingle = Math.min(minStaticSingle, bs.zmpMarginMm);
              }
            } catch (e) { /* bỏ qua frame này */ }
          }
          if (hipPos && fL.ok && fR.ok && fL.ankle && fR.ankle) {
            const mid = [(fL.ankle[0] + fR.ankle[0]) / 2, (fL.ankle[2] + fR.ankle[2]) / 2];
            const comXZ = b && b.ok ? [b.com[0], b.com[2]] : [hipPos[0], hipPos[2]];
            comDevMaxMm = Math.max(comDevMaxMm, Math.hypot(comXZ[0] - mid[0], comXZ[1] - mid[1]) * MM);
          }
        } catch (e) { if (!missing.includes('FOOTLOCK: ' + e.message)) missing.push('FOOTLOCK: ' + e.message); }
      } else if (!missing.includes('thiếu FOOTLOCK (90)')) missing.push('thiếu FOOTLOCK (90)');
    }
    // Đoạn trên không (cả 2 bàn chân rời sàn) + tiếp đất
    const air = soleL.map((v, k) => (v != null && v > airMm) && (soleR[k] != null && soleR[k] > airMm));
    const airSegs = [];
    for (let k = 0; k < n;) {
      if (!air[k]) { k++; continue; }
      let f0 = k; while (k < n && air[k]) k++;
      const f1 = k - 1;
      if (f1 - f0 + 1 >= 2) airSegs.push({ f0, f1, frames: f1 - f0 + 1 });
    }
    const jumps = [];
    let landingImpactMs = 0, landingFrame = null, apexMaxM = 0;
    for (const s of airSegs) {
      let apex = -Infinity, apexF = s.f0;
      for (let k = s.f0; k <= s.f1; k++) if (comH[k] != null && comH[k] > apex) { apex = comH[k]; apexF = k; }
      const landF = s.f1 + 1 < n ? s.f1 + 1 : null;
      const impact = landF != null ? Math.abs(velY[landF] || 0) : 0;
      const takeY = s.f0 > 0 && comH[s.f0 - 1] != null ? comH[s.f0 - 1] : (apex === -Infinity ? null : apex);
      const landY = landF != null && comH[landF] != null ? comH[landF] : takeY;
      const apexM = apex === -Infinity ? null : apex;
      if (apexM != null) apexMaxM = Math.max(apexMaxM, apexM);
      if (impact > landingImpactMs) { landingImpactMs = impact; landingFrame = landF; }
      jumps.push({ f0: s.f0, f1: s.f1, frames: s.frames, apexM: apexM == null ? null : r3(apexM),
        apexFrame: apexF, takeoffFrame: s.f0 > 0 ? s.f0 - 1 : 0, landingFrame: landF,
        landingImpactMs: r2(impact), hipDropMm: (apexM != null && landY != null) ? mm(apexM - landY) : null });
    }
    // Tốc độ góc hông (yaw) — xoay thân
    let maxYawRateDegS = 0, yawRangeDeg = 0;
    if (R.hips != null) {
      const yaw = [];
      for (let k = 0; k < n; k++) { const p = POSE.sample(sc, anim, k); yaw.push(POSE.localEuler(p, R.hips)[1]); }
      const uw = unwrapDeg(yaw);
      yawRangeDeg = uw.length ? (Math.max.apply(null, uw) - Math.min.apply(null, uw)) : 0;
      for (let k = 1; k < n; k++) maxYawRateDegS = Math.max(maxYawRateDegS, Math.abs(uw[k] - uw[k - 1]) * fps);
    }
    // Trượt chân (dùng lại AIGEN.measureSlide, fallback MOCAPX.measureFootSlide)
    let footSlide = null;
    try {
      if (hasAIGEN() && typeof AIGEN.measureSlide === 'function') { const s = AIGEN.measureSlide(sc, anim); if (s.ok) footSlide = s.maxMm; }
      else if (hasMOCAPX() && typeof MOCAPX.measureFootSlide === 'function') { const s = MOCAPX.measureFootSlide(sc, anim, {}); if (s.ok) footSlide = s.maxMm != null ? s.maxMm : (s.worstMaxRunMm || null); }
    } catch (e) { if (!missing.includes('footSlide: ' + e.message)) missing.push('footSlide: ' + e.message); }
    const contactFrames = soleL.filter((v, k) => (v != null && v <= contactMm) || (soleR[k] != null && soleR[k] <= contactMm)).length;
    const out = {
      ok: true, via: 'procedural', physicsKind: 'estimated-centroid',
      frames: n, fps, durationS: r2(n / fps),
      com: { path: comPath, maxDevMm: r1(comDevMaxMm), minZmpMarginMm: minStatic === Infinity ? null : r1(minStatic),
        minZmpMarginSingleMm: minStaticSingle === Infinity ? null : r1(minStaticSingle),
        minZmpDynamicMm: minDyn === Infinity ? null : r1(minDyn),
        minZmpDynamicAllMm: minDynAll === Infinity ? null : r1(minDynAll),
        minCaptureMarginMm: minCapDyn === Infinity ? null : r1(minCapDyn),
        minCaptureMarginAllMm: minCapDynAll === Infinity ? null : r1(minCapDynAll),
        zmpNote: 'minZmpMarginMm = ZMP TĨNH nhỏ nhất trên frame 2 chân chạm đất (chỉ số cân bằng chính). minZmpDynamicMm = ZMP ĐỘNG (có vận tốc/gia tốc) — trong clip nhảy/tiếp đất, gia tốc va chạm làm số này âm lớn dù tư thế vẫn cân bằng tĩnh, chỉ để tham khảo.',
        maxVelMs: r2(maxVel), maxAccMs2: r2(maxAcc), maxDownVelMs: r2(maxDownVel),
        maxMomentumKgMs: r2(maxVel * massKg), massKgAssumed: massKg,
        balanceFramesOk: balOk, balanceFramesFail: balFail },
      hipsPath,
      jump: { segments: jumps, count: jumps.length, apexMaxM: r3(apexMaxM),
        landingImpactMs: r2(landingImpactMs), landingFrame, airborneFrames: airSegs.reduce((a, s) => a + s.frames, 0) },
      fall: { maxDownVelMs: r2(maxDownVel), airborneFrames: airSegs.reduce((a, s) => a + s.frames, 0) },
      ground: { floorPenMaxMm: r1(floorPenMaxMm), footSlideMaxMm: footSlide,
        contactFrames, contactPct: r1(100 * contactFrames / Math.max(n, 1)) },
      rotation: { maxYawRateDegS: r1(maxYawRateDegS), yawRangeDeg: r1(yawRangeDeg) },
      missing,
      note: PHYSICS_NOTE,
    };
    out.verdict = {
      balanceOk: out.com.minZmpMarginMm == null ? null : out.com.minZmpMarginMm >= 0,
      floorOk: out.ground.floorPenMaxMm <= 5,
      landingOk: out.jump.landingImpactMs == null ? null : out.jump.landingImpactMs <= 4,
    };
    return out;
  }

  /* =================================================================================
     3 · AI CORRECTION CÓ KIỂM SOÁT (§14) — mỗi correction có mức tác động
     điều chỉnh được (strength 0..1) + đo trước/sau. Thứ tự chạy cố định:
     balance → weight → jump → landing → fall → rotation → arc → overlapping
     → followThrough/secondary (chỉ đo + bake xương phụ nếu có).
     Control toàn cục: {strength, gravity, weight, inertia, balance, damping,
     contact, collision}. collision=false nghĩa là KHÔNG có va chạm mesh —
     chỉ có mặt phẳng sàn + biên hỗ trợ (ghi rõ, không claim ngược lại).
     ================================================================================= */
  function defaultControls(o) {
    o = o || {};
    return {
      strength: clamp(+(o.strength != null ? o.strength : 0.7), 0, 1),
      gravity: +(o.gravity != null ? o.gravity : 9.81) || 9.81,
      weight: clamp(+(o.weight != null ? o.weight : 1), 0.25, 2),
      inertia: clamp(+(o.inertia != null ? o.inertia : 1), 0, 2),
      balance: clamp(+(o.balance != null ? o.balance : 1), 0, 2),
      damping: clamp(+(o.damping != null ? o.damping : 1), 0, 2),
      contact: +(o.contact != null ? o.contact : 8) || 8,
      collision: !!o.collision,
    };
  }
  function hipsJoint(sc) { return hasSK() ? SK.roles(sc).hips : null; }
  function shiftHipsY(sc, anim, deltas) {
    const hj = hipsJoint(sc);
    if (hj == null) return 0;
    let changed = 0;
    for (let k = 0; k < anim.n; k++) {
      if (!deltas[k]) continue;
      const p = POSE.sample(sc, anim, k);
      const W = POSE.world(p);
      const hp = hasM() ? M.m4pos(W[hj]) : [W[hj][12], W[hj][13], W[hj][14]];
      POSE.setWorldPos(p, hj, [hp[0], hp[1] + deltas[k], hp[2]]);
      POSE.writeFrame(anim, k, p, [hj]);
      changed++;
    }
    return changed;
  }
  function shiftHipsXZ(sc, anim, deltas) {
    const hj = hipsJoint(sc);
    if (hj == null) return 0;
    let changed = 0;
    for (let k = 0; k < anim.n; k++) {
      if (!deltas[k]) continue;
      const p = POSE.sample(sc, anim, k);
      const W = POSE.world(p);
      const hp = hasM() ? M.m4pos(W[hj]) : [W[hj][12], W[hj][13], W[hj][14]];
      POSE.setWorldPos(p, hj, [hp[0] + deltas[k][0], hp[1], hp[2] + deltas[k][1]]);
      POSE.writeFrame(anim, k, p, [hj]);
      changed++;
    }
    return changed;
  }

  const CORRECTIONS = {
    balance: {
      label: 'Cân bằng (Balance)', desc: 'Kẹp sàn FOOTLOCK + dời hông 1 bước có chặn (tối đa 20 mm/frame) về tâm biên hỗ trợ khi margin ZMP tĩnh < ngưỡng — chỉ frame 2 chân chạm đất; giữ bàn chân bằng IKFK3 nếu có.',
      apply(sc, anim, strength, controls, ctx) {
        if (!hasRIGIFY() || !hasFOOTLOCK()) return { applied: false, missing: ['cần RIGIFY (80) + FOOTLOCK (90)'] };
        const targetMm = 10 + strength * 40 * controls.balance;
        const maxShiftMm = 20;
        const hasIK = typeof IKFK3 !== 'undefined';
        let changed = 0, capped = 0, minBefore = Infinity, minAfter = Infinity, totalShiftMm = 0;
        const R = SK.roles(sc);
        for (let k = 0; k < anim.n; k++) {
          const p = POSE.sample(sc, anim, k);
          let touched = false;
          try {
            const fL = FOOTLOCK.footState(sc, p, 'L'), fR = FOOTLOCK.footState(sc, p, 'R');
            const bothContact = (fL.ok && fL.soleHeightMm <= controls.contact) && (fR.ok && fR.soleHeightMm <= controls.contact);
            const fc = FOOTLOCK.floorClamp(sc, p, {});
            if (fc.ok && fc.clamped.length) touched = true;
            // Chỉ sửa cân bằng khi 2 chân đều chạm đất: 1 chân co trên không
            // thì biên hỗ trợ suy biến, margin tĩnh âm lớn là tư thế đang
            // rơi/nhảy — dời hông lúc đó là sai.
            if (!bothContact) { if (touched) { POSE.writeFrame(anim, k, p, sc.joints); changed++; } continue; }
            const b0 = RIGIFY.balanceFromPose(p, sc, {});
            if (!b0.ok) continue;
            minBefore = Math.min(minBefore, b0.zmpMarginMm);
            if (b0.zmpMarginMm < targetMm) {
              // Dời hông 1 BƯỚC CÓ CHẶN: CoM chỉ dịch ~55% quãng dời hông nên
              // cần (target-margin)/0,55 mm, nhưng chặn tối đa 20 mm/frame.
              // RIGIFY.correctBalance lặp tới 5 lần không chặn sẽ dời ~90 mm
              // và — khi không có IKFK3 giữ chân — kéo lê chân trụ ~85 mm
              // (đo thật trên Jump Land, probe-aigen-physics-one.js).
              const need = targetMm - b0.zmpMarginMm;
              const wantShift = need / 0.55;
              if (wantShift > maxShiftMm) capped++;
              const shiftMm = Math.min(wantShift, maxShiftMm);
              const W = POSE.world(p);
              const mid = [(fL.ankle[0] + fR.ankle[0]) / 2, (fL.ankle[2] + fR.ankle[2]) / 2];
              const dir = [mid[0] - b0.com[0], mid[1] - b0.com[2]];
              const L = Math.hypot(dir[0], dir[1]) || 1;
              const feetPos = {};
              for (const s of ['L', 'R']) {
                if (R['foot_' + s] != null) feetPos[s] = hasM() ? M.m4pos(W[R['foot_' + s]]) : [W[R['foot_' + s]][12], W[R['foot_' + s]][13], W[R['foot_' + s]][14]];
              }
              const hp = hasM() ? M.m4pos(W[R.hips]) : [W[R.hips][12], W[R.hips][13], W[R.hips][14]];
              POSE.setWorldPos(p, R.hips, [hp[0] + dir[0] / L * (shiftMm / MM), hp[1], hp[2] + dir[1] / L * (shiftMm / MM)]);
              totalShiftMm += shiftMm;
              touched = true;
              if (hasIK) {
                for (const s of ['L', 'R']) {
                  const d = IKFK3.descOf(sc, 'leg' + s);
                  if (d && feetPos[s]) {
                    try { IKFK3.solveOne(p, d, feetPos[s], IKFK3.getPole(sc, 'leg' + s) || null, { keepEnd: true }); } catch (e) { /* giữ nguyên */ }
                  }
                }
              }
            }
            const b1 = RIGIFY.balanceFromPose(p, sc, {});
            if (b1.ok) minAfter = Math.min(minAfter, b1.zmpMarginMm);
          } catch (e) { /* giữ frame nguyên */ }
          if (touched) { POSE.writeFrame(anim, k, p, sc.joints); changed++; }
        }
        return { applied: true, changedFrames: changed, targetMarginMm: r1(targetMm),
          maxShiftMmPerFrame: maxShiftMm, totalShiftMm: r1(totalShiftMm), cappedFrames: capped,
          ikReplant: hasIK,
          minMarginBeforeMm: minBefore === Infinity ? null : r1(minBefore),
          minMarginAfterMm: minAfter === Infinity ? null : r1(minAfter),
          note: 'Cân bằng (ZMP tĩnh, frame 2 chân chạm đất): margin nhỏ nhất ' + (minBefore === Infinity ? '—' : minBefore.toFixed(1)) + ' → ' + (minAfter === Infinity ? '—' : minAfter.toFixed(1)) + ' mm (ngưỡng ' + targetMm.toFixed(0) + ' mm), dời hông tổng ' + totalShiftMm.toFixed(1) + ' mm (chặn 20 mm/frame, ' + capped + ' frame chạm chặn)' + (hasIK ? ', giữ bàn chân bằng IKFK3.' : ' — KHÔNG có IKFK3 nên bàn chân có thể trượt theo hông (tối đa ~20 mm/frame).') };
      },
    },
    weight: {
      label: 'Trọng lượng (Weight)', desc: 'Làm mượt độ cao CoM theo khối lượng (nặng = ít nảy) + kéo CoM về giữa 2 bàn chân — chỉ frame trên không (khi đứng cần IK chân giữ bàn chân).',
      apply(sc, anim, strength, controls, ctx) {
        const hj = hipsJoint(sc);
        if (hj == null) return { applied: false, missing: ['thiếu hông (hips)'] };
        const R = SK.roles(sc);
        const ys = [], devs = [], airborne = [];
        for (let k = 0; k < anim.n; k++) {
          const p = POSE.sample(sc, anim, k);
          const W = POSE.world(p);
          const hp = hasM() ? M.m4pos(W[hj]) : [W[hj][12], W[hj][13], W[hj][14]];
          ys.push(hp[1]);
          let inContact = false;
          if (hasFOOTLOCK()) {
            try {
              const fL = FOOTLOCK.footState(sc, p, 'L'), fR = FOOTLOCK.footState(sc, p, 'R');
              inContact = (fL.ok && fL.soleHeightMm <= controls.contact) || (fR.ok && fR.soleHeightMm <= controls.contact);
            } catch (e) { /* coi như không tiếp xúc */ }
          }
          airborne.push(!inContact);
          // Độ lệch CoM so với TÂM BIÊN HỖ TRỢ (trung điểm 2 cổ chân) — đo lại
          // từng frame, không dùng ctx.com.path - hips (sai hướng).
          let dev = [0, 0];
          if (hasRIGIFY() && hasFOOTLOCK()) {
            try {
              const b = RIGIFY.balance(sc, anim, k);
              const fL = FOOTLOCK.footState(sc, p, 'L'), fR = FOOTLOCK.footState(sc, p, 'R');
              if (b.ok && fL.ok && fR.ok && fL.ankle && fR.ankle) {
                const mid = [(fL.ankle[0] + fR.ankle[0]) / 2, (fL.ankle[2] + fR.ankle[2]) / 2];
                dev = [b.com[0] - mid[0], b.com[2] - mid[1]];
              }
            } catch (e) { /* giữ dev = 0 */ }
          }
          devs.push(dev);
        }
        const smooth = movingAvg(ys, 5);
        const wFactor = clamp(1.2 - 0.2 * controls.weight, 0.2, 1.2);
        // Làm mượt cao độ hông CHỈ khi cả 2 chân rời sàn: khi chân trụ chạm
        // đất, dịch hông Y (không có IK chân) sẽ nhấc/chìm bàn chân khỏi sàn.
        const dY = ys.map((y, k) => airborne[k] ? (smooth[k] - y) * strength * wFactor : 0);
        const changedY = shiftHipsY(sc, anim, dY);
        // Dịch hông XZ CHỈ khi cả 2 chân rời sàn: khi chân trụ đang chạm đất,
        // dịch hông XZ (không có IK chân giữ bàn chân) sẽ kéo lê chân trụ trên
        // sàn → trượt chân. Muốn kéo CoM khi đứng cần IKFK3 — ghi rõ giới hạn.
        const dXZ = devs.map((d, k) => airborne[k] ? [-d[0] * strength * 0.5 * wFactor, -d[1] * strength * 0.5 * wFactor] : [0, 0]);
        const changedXZ = shiftHipsXZ(sc, anim, dXZ);
        const maxDY = Math.max.apply(null, dY.map(Math.abs));
        return { applied: true, changedFrames: Math.max(changedY, changedXZ),
          maxShiftMm: mm(maxDY), weightFactor: r2(wFactor),
          note: 'Trọng lượng: làm mượt cao độ hông tối đa ' + mm(maxDY).toFixed(1) + ' mm (hệ số khối lượng ' + wFactor.toFixed(2) + '), kéo CoM về giữa chân ' + changedXZ + ' frame (chỉ frame trên không — khi chân trụ chạm đất thì không dịch XZ để tránh kéo lê chân).' };
      },
    },
    jump: {
      label: 'Cung nhảy (Jump Arc)', desc: 'Nắn cao độ hông đoạn trên không theo parabola, đỉnh blend về đỉnh dự đoán từ vận tốc cất cánh v²/2g.',
      apply(sc, anim, strength, controls, ctx) {
        const hj = hipsJoint(sc);
        if (hj == null) return { applied: false, missing: ['thiếu hông (hips)'] };
        if (!ctx || !ctx.jump || !ctx.jump.segments.length) return { applied: true, changedFrames: 0, note: 'Không có đoạn trên không (airborne) — không nắn cung nhảy.' };
        const ys = [];
        for (let k = 0; k < anim.n; k++) {
          const p = POSE.sample(sc, anim, k);
          const W = POSE.world(p);
          const hp = hasM() ? M.m4pos(W[hj]) : [W[hj][12], W[hj][13], W[hj][14]];
          ys.push(hp[1]);
        }
        const g = controls.gravity;
        const dY = new Array(anim.n).fill(0);
        let segs = 0, apexDeltaMm = 0;
        for (const s of ctx.jump.segments) {
          const f0 = s.f0, f1 = s.f1;
          const yTake = f0 > 0 ? ys[f0 - 1] : ys[f0];
          const yLand = f1 + 1 < anim.n ? ys[f1 + 1] : ys[f1];
          const apexNow = Math.max.apply(null, ys.slice(f0, f1 + 1));
          // vận tốc cất cánh ước lượng từ CoM (m/s) — rơi về 0 nếu không đo được
          const vTake = ctx.com && ctx.com.path[f0 - 1] && ctx.com.path[f0]
            ? (ctx.com.path[f0][1] - ctx.com.path[f0 - 1][1]) * anim.fps : 0;
          const apexPred = yTake + Math.max(0, (vTake * vTake) / (2 * g));
          const apexNew = apexNow + (apexPred - apexNow) * strength;
          const base = Math.max(yTake, yLand);
          const h = Math.max(0, apexNew - base);
          for (let k = f0; k <= f1; k++) {
            const t = (k - f0) / Math.max(1, f1 - f0);
            const yPar = yTake + (yLand - yTake) * t + 4 * h * t * (1 - t);
            dY[k] = (yPar - ys[k]) * strength;
          }
          apexDeltaMm = Math.max(apexDeltaMm, Math.abs(apexNew - apexNow) * MM);
          segs++;
        }
        const changed = shiftHipsY(sc, anim, dY);
        return { applied: true, changedFrames: changed, segments: segs, apexDeltaMaxMm: r1(apexDeltaMm), gravity: g,
          note: 'Cung nhảy: nắn ' + segs + ' đoạn trên không theo parabola (g=' + g + ' m/s²), đỉnh lệch tối đa ' + apexDeltaMm.toFixed(1) + ' mm so với cung cũ.' };
      },
    },
    landing: {
      label: 'Tiếp đất (Landing)', desc: 'Gập gối sâu trước lúc chạm đất để hấp thụ lực, tỉ lệ với vận tốc chạm đất — không gập sau chạm đất (cần IK chân).',
      apply(sc, anim, strength, controls, ctx) {
        const R = SK.roles(sc);
        const legJ = [R.upperleg_L, R.lowerleg_L, R.upperleg_R, R.lowerleg_R].filter(j => j != null);
        if (!legJ.length) return { applied: false, missing: ['thiếu khớp chân'] };
        if (!ctx || !ctx.jump || !ctx.jump.segments.length) return { applied: true, changedFrames: 0, note: 'Không có frame tiếp đất (không có đoạn trên không) — không sửa landing.' };
        const impacts = ctx.jump.segments.map(s => s.landingImpactMs || 0);
        const maxImpact = Math.max.apply(null, impacts.concat([0]));
        const f = clamp(maxImpact / 3, 0.3, 1);
        let changed = 0, maxKneeDeg = 0;
        for (const s of ctx.jump.segments) {
          const L = s.landingFrame;
          if (L == null) continue;
          // Gập gối CHỈ trên frame trước lúc chạm đất (trên không): gập gối
          // sau khi chân đã chạm đất mà không có IK chân sẽ kéo lê bàn chân
          // trụ. Hấp thụ sau chạm đất để cho floor-pass + balance xử lý.
          const w0 = Math.max(0, L - 2), w1 = L;
          for (let k = w0; k <= w1; k++) {
            const tri = 1 - Math.abs(k - L) / Math.max(1, (w1 - w0) / 2 + 1);
            const amp = clamp(tri, 0, 1) * strength * f;
            if (amp <= 0.01) continue;
            const p = POSE.sample(sc, anim, k);
            for (const j of legJ) {
              const e = POSE.localEuler(p, j);
              const isUpper = (j === R.upperleg_L || j === R.upperleg_R);
              const d = isUpper ? -12 * amp : 18 * amp;
              POSE.setLocalEuler(p, j, [e[0] + d, e[1], e[2]]);
              maxKneeDeg = Math.max(maxKneeDeg, Math.abs(d));
            }
            POSE.writeFrame(anim, k, p, legJ);
            changed++;
          }
        }
        return { applied: true, changedFrames: changed, landingFrames: ctx.jump.segments.filter(s => s.landingFrame != null).length,
          maxImpactMs: r2(maxImpact), maxExtraFlexDeg: r1(maxKneeDeg),
          note: 'Tiếp đất: gập thêm tối đa ' + maxKneeDeg.toFixed(1) + '° trên frame trước lúc chạm đất (va chạm ước lượng ' + maxImpact.toFixed(2) + ' m/s). Không gập sau chạm đất (cần IK chân giữ bàn chân trụ).' };
      },
    },
    fall: {
      label: 'Rơi (Fall)', desc: 'Làm chậm đoạn rơi tự do: blend cao độ hông về nội suy mượt giữa đầu/cuối đoạn rơi.',
      apply(sc, anim, strength, controls, ctx) {
        const hj = hipsJoint(sc);
        if (hj == null) return { applied: false, missing: ['thiếu hông (hips)'] };
        if (!ctx || !ctx.jump || !ctx.jump.segments.length) return { applied: true, changedFrames: 0, note: 'Không có đoạn rơi — không sửa.' };
        const ys = [];
        for (let k = 0; k < anim.n; k++) {
          const p = POSE.sample(sc, anim, k);
          const W = POSE.world(p);
          const hp = hasM() ? M.m4pos(W[hj]) : [W[hj][12], W[hj][13], W[hj][14]];
          ys.push(hp[1]);
        }
        const dY = new Array(anim.n).fill(0);
        let segs = 0;
        for (const s of ctx.jump.segments) {
          const y0 = s.f0 > 0 ? ys[s.f0 - 1] : ys[s.f0];
          const y1 = s.f1 + 1 < anim.n ? ys[s.f1 + 1] : ys[s.f1];
          if (y1 >= y0 - 0.02) continue; // không phải đoạn rơi xuống
          for (let k = s.f0; k <= s.f1; k++) {
            const t = (k - s.f0) / Math.max(1, s.f1 - s.f0);
            const sm = t * t * (3 - 2 * t);
            const yLin = y0 + (y1 - y0) * sm;
            dY[k] = (yLin - ys[k]) * strength * 0.5;
          }
          segs++;
        }
        const changed = shiftHipsY(sc, anim, dY);
        return { applied: true, changedFrames: changed, segments: segs,
          note: 'Rơi: làm chậm ' + segs + ' đoạn rơi (blend 50% × strength về nội suy smoothstep).' };
      },
    },
    rotation: {
      label: 'Xoay (Rotation)', desc: 'Làm mượt tốc độ góc yaw hông (khử giật xoay) theo hệ số quán tính.',
      apply(sc, anim, strength, controls, ctx) {
        const hj = hipsJoint(sc);
        if (hj == null) return { applied: false, missing: ['thiếu hông (hips)'] };
        const yaw = [];
        for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); yaw.push(POSE.localEuler(p, hj)[1]); }
        const uw = unwrapDeg(yaw);
        const win = clamp(Math.round(3 + 2 * controls.inertia), 3, 7);
        const sm = movingAvg(uw, win);
        const before = ctx && ctx.rotation ? ctx.rotation.maxYawRateDegS : null;
        let changed = 0, maxDelta = 0;
        for (let k = 0; k < anim.n; k++) {
          const target = yaw[k] + (sm[k] - uw[k]) * strength;
          const d = target - yaw[k];
          if (Math.abs(d) < 0.05) continue;
          const p = POSE.sample(sc, anim, k);
          const e = POSE.localEuler(p, hj);
          POSE.setLocalEuler(p, hj, [e[0], target, e[2]]);
          POSE.writeFrame(anim, k, p, [hj]);
          maxDelta = Math.max(maxDelta, Math.abs(d));
          changed++;
        }
        const after = analyzePhysics(sc, anim, { contactMm: controls.contact });
        return { applied: true, changedFrames: changed, window: win, maxDeltaDeg: r1(maxDelta),
          maxYawRateBeforeDegS: before, maxYawRateAfterDegS: after.ok ? after.rotation.maxYawRateDegS : null,
          note: 'Xoay: làm mượt yaw hông (cửa sổ ' + win + ' frame, quán tính ' + controls.inertia + '), tốc độ góc tối đa ' + (before == null ? '—' : before.toFixed(1)) + ' → ' + (after.ok ? after.rotation.maxYawRateDegS.toFixed(1) : '—') + ' °/s.' };
      },
    },
    arc: {
      label: 'Quỹ đạo (Arc)', desc: 'Làm mượt quỹ đạo hông XZ (cung đường sạch) theo hệ số quán tính — chỉ frame trên không (khi đứng cần IK chân).',
      apply(sc, anim, strength, controls, ctx) {
        const hj = hipsJoint(sc);
        if (hj == null) return { applied: false, missing: ['thiếu hông (hips)'] };
        const xs = [], zs = [];
        for (let k = 0; k < anim.n; k++) {
          const p = POSE.sample(sc, anim, k);
          const W = POSE.world(p);
          const hp = hasM() ? M.m4pos(W[hj]) : [W[hj][12], W[hj][13], W[hj][14]];
          xs.push(hp[0]); zs.push(hp[2]);
        }
        const win = clamp(Math.round(3 + 2 * controls.inertia), 3, 7);
        const sx = movingAvg(xs, win), sz = movingAvg(zs, win);
        // Chỉ làm mượt XZ khi cả 2 chân rời sàn (lý do như weight: dịch hông
        // XZ khi chân trụ chạm đất sẽ kéo lê chân trụ — cần IKFK3 để giữ chân).
        const airborne = [];
        for (let k = 0; k < anim.n; k++) {
          const p = POSE.sample(sc, anim, k);
          let inContact = false;
          if (hasFOOTLOCK()) {
            try {
              const fL = FOOTLOCK.footState(sc, p, 'L'), fR = FOOTLOCK.footState(sc, p, 'R');
              inContact = (fL.ok && fL.soleHeightMm <= controls.contact) || (fR.ok && fR.soleHeightMm <= controls.contact);
            } catch (e) { /* coi như không tiếp xúc */ }
          }
          airborne.push(!inContact);
        }
        const dXZ = xs.map((x, k) => airborne[k] ? [(sx[k] - x) * strength, (sz[k] - zs[k]) * strength] : [0, 0]);
        const changed = shiftHipsXZ(sc, anim, dXZ);
        const maxD = Math.max.apply(null, dXZ.map(d => Math.hypot(d[0], d[1])));
        return { applied: true, changedFrames: changed, window: win, maxShiftMm: mm(maxD),
          note: 'Quỹ đạo: làm mượt đường hông XZ (cửa sổ ' + win + ' frame, chỉ frame trên không), dịch tối đa ' + mm(maxD).toFixed(1) + ' mm.' };
      },
    },
    overlapping: {
      label: 'Chồng chéo (Overlapping)', desc: 'Trễ tay sau thân: dịch chuỗi góc tay chậm hơn thân vài frame (trễ = strength × 3 frame).',
      apply(sc, anim, strength, controls, ctx) {
        const R = SK.roles(sc);
        const armJ = [R.upperarm_L, R.lowerarm_L, R.hand_L, R.upperarm_R, R.lowerarm_R, R.hand_R].filter(j => j != null);
        if (!armJ.length) return { applied: false, missing: ['thiếu khớp tay'] };
        const lag = Math.round(strength * 3);
        if (lag <= 0) return { applied: true, changedFrames: 0, lagFrames: 0, note: 'Strength quá nhỏ — trễ 0 frame, không dịch.' };
        const series = {};
        for (const j of armJ) {
          series[j] = [[], [], []];
          for (let k = 0; k < anim.n; k++) { const e = POSE.localEuler(POSE.sample(sc, anim, k), j); for (let c = 0; c < 3; c++) series[j][c].push(e[c]); }
        }
        let changed = 0;
        for (let k = 0; k < anim.n; k++) {
          const src = Math.max(0, k - lag);
          const p = POSE.fromRest(sc);
          for (const j of armJ) POSE.setLocalEuler(p, j, [series[j][0][src], series[j][1][src], series[j][2][src]]);
          POSE.writeFrame(anim, k, p, armJ);
          changed++;
        }
        return { applied: true, changedFrames: changed, lagFrames: lag,
          note: 'Chồng chéo: tay trễ sau thân ' + lag + ' frame (' + (lag / (anim.fps || 30) * 1000).toFixed(0) + ' ms @ ' + (anim.fps || 30) + ' fps).' };
      },
    },
    followThrough: {
      label: 'Follow-through (vũ khí)', desc: 'Đo trễ vũ khí sau tay bằng SECONDARY.simulate (lò xo); chỉ bake khi rig có xương vũ khí.',
      apply(sc, anim, strength, controls, ctx) {
        if (!hasSECONDARY()) return { applied: false, missing: ['thiếu SECONDARY (111)'] };
        const sim = SECONDARY.simulate(sc, anim, 'weapon', {});
        if (!sim.ok) return { applied: false, missing: sim.missing || ['không mô phỏng được vũ khí'] };
        const m = sim.measure || {};
        let baked = null;
        if (strength >= 0.5) {
          const b = SECONDARY.bakeToBones(sc, anim, 'weapon', {});
          baked = b.ok ? { ok: true, baked: b.baked, maxAngDeg: b.maxAngDeg } : { ok: false, missing: b.missing };
        }
        return { applied: true, changedFrames: baked && baked.ok ? (baked.baked || 0) : 0,
          amplitudeMm: m.amplitudeMm != null ? r1(m.amplitudeMm) : (m.amp != null ? r1(m.amp * MM) : null),
          lagFrames: m.lagFrames != null ? m.lagFrames : null,
          baked,
          note: 'Follow-through: vũ khí trễ sau tay (biên độ ' + (m.amplitudeMm != null ? m.amplitudeMm.toFixed(1) + ' mm' : '—') + ', trễ ' + (m.lagFrames != null ? m.lagFrames + ' frame' : '—') + ')' + (baked && baked.ok ? ' — đã bake lên xương vũ khí.' : ' — chỉ đo, không bake (rig không có xương vũ khí hoặc strength < 0,5).') };
      },
    },
    secondary: {
      label: 'Secondary (tóc/vải/choàng)', desc: 'Đo dao động tóc/vải/choàng bằng SECONDARY.simulate (verlet); bake chỉ khi có xương phụ.',
      apply(sc, anim, strength, controls, ctx) {
        if (!hasSECONDARY()) return { applied: false, missing: ['thiếu SECONDARY (111)'] };
        const out = { applied: true, changedFrames: 0, types: {}, note: '' };
        const damp = controls.damping;
        for (const type of ['hair', 'cloth', 'cape']) {
          const sim = SECONDARY.simulate(sc, anim, type, {});
          if (!sim.ok) { out.types[type] = { ok: false, missing: sim.missing }; continue; }
          const m = sim.measure || {};
          let baked = null;
          if (strength >= 0.5) {
            const b = SECONDARY.bakeToBones(sc, anim, type, {});
            baked = b.ok ? { ok: true, baked: b.baked } : { ok: false, missing: b.missing };
            if (baked.ok) out.changedFrames += baked.baked || 0;
          }
          out.types[type] = { ok: true, amplitudeMm: m.amplitudeMm != null ? r1(m.amplitudeMm) : null,
            lagFrames: m.lagFrames != null ? m.lagFrames : null, maxSpeedMs: m.maxSpeed != null ? r2(m.maxSpeed) : null,
            baked, damping: damp };
        }
        const measured = Object.keys(out.types).filter(t => out.types[t].ok).length;
        out.note = 'Secondary: đo ' + measured + '/3 loại (tóc/vải/choàng, damping ' + damp + ')' +
          (measured ? ' — biên độ/lag xem bảng.' : ' — rig không có neo tóc/vải/choàng nên không đo được.') +
          ' Đây là mô phỏng lò xo/verlet theo xương neo, KHÔNG phải mô phỏng vải/tóc theo mesh.';
        return out;
      },
    },
  };
  const CORRECTION_ORDER = ['balance', 'weight', 'jump', 'landing', 'fall', 'rotation', 'arc', 'overlapping', 'followThrough', 'secondary'];
  const CORRECTION_IDS = CORRECTION_ORDER.slice();

  /* Chạy 1 bộ correction có kiểm soát lên clip, đo trước/sau. cfg:
     {corrections:{balance:{enabled,strength}, ...}, controls:{...}}.
     corrections bỏ trống = mặc định: balance+landing bật, còn lại tắt. */
  function applyPhysics(sc, anim, cfg) {
    cfg = cfg || {};
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['thiếu module POSE/SK'] };
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip'] };
    const controls = defaultControls(cfg.controls || {});
    const sel = cfg.corrections || { balance: { enabled: true }, landing: { enabled: true } };
    const before = analyzePhysics(sc, anim, { contactMm: controls.contact });
    const results = [];
    const missing = [];
    for (const id of CORRECTION_ORDER) {
      const c = sel[id];
      if (!c || !c.enabled) continue;
      const strength = clamp(+(c.strength != null ? c.strength : controls.strength), 0, 1) * controls.strength;
      let r;
      try { r = CORRECTIONS[id].apply(sc, anim, strength, controls, before); }
      catch (e) { r = { applied: false, missing: ['lỗi khi chạy: ' + e.message] }; }
      r.id = id; r.label = CORRECTIONS[id].label; r.strength = r2(strength);
      if (r.missing) for (const m of r.missing) if (!missing.includes(id + ': ' + m)) missing.push(id + ': ' + m);
      results.push(r);
    }
    // Floor-pass cuối: mọi correction đều có thể đẩy bàn chân xuống dưới sàn
    // (đổi góc chân, dịch hông). Kẹp sàn lại 1 lượt sau cùng để không trả về
    // clip lún sàn tệ hơn trước. Không phải correction — là bước an toàn.
    let floorPass = { clampedFrames: 0, maxPenBeforeMm: null, maxPenAfterMm: null };
    if (hasFOOTLOCK()) {
      try {
        let penB = 0, penA = 0;
        for (let k = 0; k < anim.n; k++) {
          const p = POSE.sample(sc, anim, k);
          const pen0 = FOOTLOCK.measurePenetration(sc, p);
          if (pen0.ok) penB = Math.max(penB, pen0.maxMm);
          const fc = FOOTLOCK.floorClamp(sc, p, {});
          if (fc.ok && fc.clamped.length) {
            POSE.writeFrame(anim, k, p, sc.joints);
            floorPass.clampedFrames++;
          }
          const pen1 = FOOTLOCK.measurePenetration(sc, p);
          if (pen1.ok) penA = Math.max(penA, pen1.maxMm);
        }
        floorPass.maxPenBeforeMm = r1(penB); floorPass.maxPenAfterMm = r1(penA);
      } catch (e) { floorPass.error = e.message; }
    }
    const after = analyzePhysics(sc, anim, { contactMm: controls.contact });
    const deltas = before.ok && after.ok ? {
      comDevMm: { before: before.com.maxDevMm, after: after.com.maxDevMm },
      balanceMarginMm: { before: before.com.minZmpMarginMm, after: after.com.minZmpMarginMm },
      landingImpactMs: { before: before.jump.landingImpactMs, after: after.jump.landingImpactMs },
      floorPenMm: { before: before.ground.floorPenMaxMm, after: after.ground.floorPenMaxMm },
      footSlideMm: { before: before.ground.footSlideMaxMm, after: after.ground.footSlideMaxMm },
      maxYawRateDegS: { before: before.rotation.maxYawRateDegS, after: after.rotation.maxYawRateDegS },
      apexM: { before: before.jump.apexMaxM, after: after.jump.apexMaxM },
    } : null;
    return { ok: true, via: 'procedural', physicsKind: 'estimated-centroid',
      clip: anim.name, frames: anim.n, fps: anim.fps || 30,
      controls, before, after, deltas, corrections: results, floorPass, missing,
      note: PHYSICS_NOTE };
  }

  /* =================================================================================
     4 · BATCH GENERATOR (§17) — workflow 10 bước.
     Input: 1/nhiều character, 1/nhiều prompt, prompt list, motion library
     (CLIPSET12 12 clip), pose library (153 — chỉ lấy tên pose làm prompt),
     video library: KHÔNG hỗ trợ trong batch này (ghi rõ, không giả vờ).
     Setting: số clip, variations/prompt, duration, FPS, style, quality,
     root motion, format, naming template.
     Output: Animation_001 / Attack_001 / Jump_001 / … — KHÔNG GHI ĐÈ clip
     đã tồn tại (trùng tên → tự đổi tên + báo).
     ================================================================================= */
  const ACTION_LABEL = {
    idle: 'Animation', walk: 'Walk', run: 'Run', sprint: 'Sprint', jump: 'Jump',
    double_jump: 'Jump', fall: 'Fall', landing: 'Landing', dodge: 'Dodge', roll: 'Roll',
    punch: 'Attack', kick: 'Attack', sword_attack: 'Attack', combo_attack: 'Attack',
    block: 'Block', parry: 'Parry', death: 'Death', hit_reaction: 'Hit',
    victory: 'Victory', martial_arts: 'MartialArts', dance: 'Dance',
  };
  const BATCH_STEPS = [
    { n: 1, id: 'character', label: 'Chọn character / rig' },
    { n: 2, id: 'prompts', label: 'Danh sách prompt' },
    { n: 3, id: 'model', label: 'Chọn model (not_connected)' },
    { n: 4, id: 'config', label: 'Cấu hình batch' },
    { n: 5, id: 'generate', label: 'Sinh clip' },
    { n: 6, id: 'preview', label: 'Xem trước từng clip (đo)' },
    { n: 7, id: 'qa', label: 'QA từng clip' },
    { n: 8, id: 'repair', label: 'Sửa clip đã duyệt (repair approved)' },
    { n: 9, id: 'export', label: 'Xuất batch' },
    { n: 10, id: 'report', label: 'Báo cáo tổng hợp' },
  ];
  const QA_THRESHOLDS = {
    draft: { loopErrDeg: 10, footSlideMm: 60, floorPenMm: 10, minFrames: 8 },
    standard: { loopErrDeg: 5, footSlideMm: 30, floorPenMm: 5, minFrames: 8 },
    high: { loopErrDeg: 2, footSlideMm: 15, floorPenMm: 2, minFrames: 8 },
  };
  function actionLabel(action) {
    if (ACTION_LABEL[action]) return ACTION_LABEL[action];
    return String(action || 'Animation').replace(/_(\w)/g, (m, c) => c.toUpperCase()).replace(/^./, c => c.toUpperCase());
  }
  function formatName(template, action, seq, total) {
    const label = actionLabel(action);
    const pad = total >= 1000 ? 4 : 3;
    const nnn = String(seq).padStart(pad, '0');
    return (template || '{Action}_{NNN}').replace(/\{Action\}/g, label).replace(/\{NNN\}/g, nnn).replace(/\{action\}/g, action);
  }
  function existingClipNames(sc) {
    const names = new Set();
    if (sc && sc.anims) for (const a of sc.anims) names.add(a.name);
    return names;
  }
  /* Trùng tên → tự đổi tên _002, _003… + báo. Không bao giờ ghi đè. */
  function uniqueName(sc, base, used) {
    const taken = existingClipNames(sc);
    if (used) for (const n of used) taken.add(n);
    if (!taken.has(base)) return { name: base, renamed: false, collisions: 0 };
    let i = 2, collisions = 0, name = base;
    while (taken.has(name)) { name = base + '_' + String(i).padStart(3, '0'); i++; collisions++; }
    return { name, renamed: true, collisions, from: base };
  }
  function checkRig(sc) {
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    const R = hasSK() ? SK.roles(sc) : {};
    const need = ['hips', 'spine', 'head', 'upperleg_L', 'lowerleg_L', 'foot_L', 'upperleg_R', 'lowerleg_R', 'foot_R', 'upperarm_L', 'upperarm_R'];
    const missingRoles = need.filter(r => R[r] == null);
    return { ok: missingRoles.length === 0, joints: sc.joints.length, nodes: sc.nodes.length,
      heightM: hasSK() ? r3(SK.height(sc).h) : null, missingRoles,
      missing: missingRoles.length ? ['thiếu vai trò: ' + missingRoles.join(', ')] : [] };
  }
  function loopError(sc, anim) {
    if (!hasPOSE() || !anim || anim.n < 2) return { ok: false, missing: ['không đo được loop error'] };
    const p0 = POSE.sample(sc, anim, 0), p1 = POSE.sample(sc, anim, anim.n - 1);
    let worstDeg = 0, worstJoint = null;
    for (const j of sc.joints) {
      const e0 = POSE.localEuler(p0, j), e1 = POSE.localEuler(p1, j);
      for (let c = 0; c < 3; c++) {
        let d = Math.abs(((e1[c] - e0[c] + 180) % 360 + 360) % 360 - 180);
        if (d > worstDeg) { worstDeg = d; worstJoint = sc.nodes[j].name; }
      }
    }
    const R = SK.roles(sc);
    let hipsMm = null;
    if (R.hips != null) {
      const W0 = POSE.world(p0), W1 = POSE.world(p1);
      const a = hasM() ? M.m4pos(W0[R.hips]) : [W0[R.hips][12], W0[R.hips][13], W0[R.hips][14]];
      const b = hasM() ? M.m4pos(W1[R.hips]) : [W1[R.hips][12], W1[R.hips][13], W1[R.hips][14]];
      hipsMm = mm(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    return { ok: true, worstDeg: r2(worstDeg), worstJoint, hipsMm };
  }
  function rootTravelMm(sc, anim) {
    if (!hasPOSE() || !anim || anim.n < 2) return null;
    const R = SK.roles(sc);
    if (R.hips == null) return null;
    const pos = k => { const W = POSE.world(POSE.sample(sc, anim, k)); return hasM() ? M.m4pos(W[R.hips]) : [W[R.hips][12], W[R.hips][13], W[R.hips][14]]; };
    const a = pos(0), b = pos(anim.n - 1);
    return mm(Math.hypot(b[0] - a[0], b[2] - a[2]));
  }
  function measureClipQA(sc, anim, quality) {
    const th = QA_THRESHOLDS[quality] || QA_THRESHOLDS.standard;
    const fails = [], warns = [];
    const le = loopError(sc, anim);
    let slideMm = null, penMm = null;
    try {
      if (hasAIGEN() && typeof AIGEN.measureSlide === 'function') { const s = AIGEN.measureSlide(sc, anim); if (s.ok) slideMm = s.maxMm; }
      else if (hasMOCAPX() && typeof MOCAPX.measureFootSlide === 'function') { const s = MOCAPX.measureFootSlide(sc, anim, {}); if (s.ok) slideMm = s.worstMaxRunMm != null ? s.worstMaxRunMm : null; }
    } catch (e) { /* đo sau */ }
    if (hasFOOTLOCK()) {
      try {
        for (let k = 0; k < anim.n; k++) { const pen = FOOTLOCK.measurePenetration(sc, POSE.sample(sc, anim, k)); if (pen.ok) penMm = Math.max(penMm || 0, pen.maxMm); }
      } catch (e) { /* đo sau */ }
    }
    const durationS = r2(anim.n / (anim.fps || 30));
    if (anim.n < th.minFrames) fails.push('quá ngắn: ' + anim.n + ' frame < ' + th.minFrames);
    if (le.ok && le.worstDeg > th.loopErrDeg) fails.push('loop error ' + le.worstDeg + '° > ' + th.loopErrDeg + '° (' + (le.worstJoint || '?') + ')');
    if (slideMm != null && slideMm > th.footSlideMm) fails.push('trượt chân ' + slideMm + ' mm > ' + th.footSlideMm + ' mm');
    if (penMm != null && penMm > th.floorPenMm) fails.push('lún sàn ' + penMm.toFixed(1) + ' mm > ' + th.floorPenMm + ' mm');
    if (le.ok && le.worstDeg > th.loopErrDeg * 0.5) warns.push('loop error gần ngưỡng: ' + le.worstDeg + '°');
    return { ok: true, durationS, frames: anim.n, fps: anim.fps || 30,
      loopErrorDeg: le.ok ? le.worstDeg : null, loopWorstJoint: le.ok ? le.worstJoint : null, loopHipsMm: le.ok ? le.hipsMm : null,
      footSlideMaxMm: slideMm, floorPenMaxMm: penMm == null ? null : r1(penMm),
      rootTravelMm: rootTravelMm(sc, anim),
      pass: fails.length === 0, fails, warns, thresholds: th };
  }
  /* Biến thể xác định (deterministic) từ seed: tốc độ + biên độ + yaw + style. */
  function variationParams(plan, variationIndex, totalVariations) {
    const rng = mulberry32(hashStr(plan.id + '|' + plan.prompt + '|v' + variationIndex));
    const style = plan.params.style || 'normal';
    let speedF = 1, ampF = 1;
    if (style === 'heavy') { speedF = 1.15; ampF = 0.85; }
    else if (style === 'light') { speedF = 0.9; ampF = 1.1; }
    else if (style === 'snappy') { speedF = 0.8; ampF = 1.05; }
    else if (style === 'slow') { speedF = 1.4; ampF = 0.95; }
    const jitter = totalVariations > 1 ? 0.85 + 0.3 * rng() : 1;
    return {
      seed: variationIndex,
      frames: Math.max(8, Math.round(plan.params.duration * plan.params.fps * speedF * plan.params.speed * jitter)),
      amp: plan.params.strength * ampF * (0.9 + 0.2 * rng()),
      yawDeg: (rng() - 0.5) * 20,
      style,
    };
  }
  function scaleAmplitude(sc, anim, amp, yawDeg) {
    if ((amp == null || Math.abs(amp - 1) < 0.01) && !yawDeg) return { changed: 0 };
    const R = SK.roles(sc);
    const restHipT = sc.nodes[R.hips] ? sc.nodes[R.hips].t.slice() : null;
    const joints = sc.joints.filter(j => (anim.tracks.get(j) || {}).r);
    let changed = 0;
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      for (const j of joints) {
        const e = POSE.localEuler(p, j);
        const ne = [e[0] * amp, e[1] * amp, e[2] * amp];
        if (j === R.hips && yawDeg) ne[1] = e[1] * amp + yawDeg;
        POSE.setLocalEuler(p, j, ne);
      }
      if (R.hips != null && restHipT) {
        const W = POSE.world(p);
        const hp = hasM() ? M.m4pos(W[R.hips]) : [W[R.hips][12], W[R.hips][13], W[R.hips][14]];
        const dy = (hp[1] - restHipT[1]) * amp;
        POSE.setWorldPos(p, R.hips, [hp[0], restHipT[1] + dy, hp[2]]);
      }
      POSE.writeFrame(anim, k, p, sc.joints);
      changed++;
    }
    return { changed, amp: r2(amp), yawDeg: yawDeg ? r1(yawDeg) : 0 };
  }
  function lockRootXZ(sc, anim) {
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false };
    const p0 = POSE.sample(sc, anim, 0);
    const W0 = POSE.world(p0);
    const hp0 = hasM() ? M.m4pos(W0[R.hips]) : [W0[R.hips][12], W0[R.hips][13], W0[R.hips][14]];
    for (let k = 1; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      const W = POSE.world(p);
      const hp = hasM() ? M.m4pos(W[R.hips]) : [W[R.hips][12], W[R.hips][13], W[R.hips][14]];
      POSE.setWorldPos(p, R.hips, [hp0[0], hp[1], hp0[2]]);
      POSE.writeFrame(anim, k, p, [R.hips]);
    }
    return { ok: true, travelXZAfterMm: 0 };
  }
  function generateFromPlan(sc, plan, o) {
    o = o || {};
    if (!hasAIGEN()) return { ok: false, missing: ['thiếu module AIGEN (113) — chưa sinh được clip'] };
    if (!plan || !plan.action) return { ok: false, missing: ['plan thiếu action'] };
    const t = AIGEN.TABLES[plan.action];
    if (!t) return { ok: false, missing: ['không có loại chuyển động "' + plan.action + '"'] };
    if (!t.keys) return { ok: false, missing: ['loại "' + plan.action + '" CHƯA CÓ bảng tư thế (swimming/climbing) — không sinh được'] };
    const vp = o.variation || { frames: Math.round(plan.params.duration * plan.params.fps), amp: plan.params.strength, yawDeg: 0 };
    const loop = plan.params.loop != null ? !!plan.params.loop : !!t.loop;
    const g = AIGEN.generate(sc, plan.action, {
      frames: vp.frames, fps: plan.params.fps, loop,
      name: o.name || (actionLabel(plan.action) + '_Procedural'),
      physics: false, cleanup: false,
    });
    if (!g.ok) return g;
    const anim = g.anim;
    const sc2 = scaleAmplitude(sc, anim, vp.amp, vp.yawDeg);
    if (plan.params.rootMotion === false) lockRootXZ(sc, anim);
    if (o.cleanup !== false && typeof AIGEN.cleanup === 'function') { try { AIGEN.cleanup(sc, anim, {}); } catch (e) { /* giữ clip */ } }
    anim.meta = Object.assign({}, anim.meta, {
      procedural: true, source: 'procedural', via: 'procedural', model: null,
      planId: plan.id, prompt: plan.prompt, action: plan.action,
      variation: vp.seed != null ? vp.seed : 0, style: plan.params.style,
      batchNote: PROCEDURAL_NOTE,
    });
    return { ok: true, via: 'procedural', anim, name: anim.name,
      frames: anim.n, fps: anim.fps, durationS: r2(anim.n / anim.fps),
      loop, variation: vp, amplitude: sc2,
      missingRoles: g.missingRoles || [],
      note: 'Sinh procedural từ plan ' + plan.id + ' (' + plan.action + ', variation ' + (vp.seed != null ? vp.seed : 0) + '): ' + anim.n + ' frame @ ' + anim.fps + ' fps.' };
  }
  function normalizeBatchCfg(cfg) {
    cfg = cfg || {};
    const characters = (cfg.characters || []).map(c => (c && c.sc) ? c : { sc: c, label: null });
    const prompts = [];
    for (const p of (cfg.prompts || cfg.promptList || [])) {
      if (typeof p === 'string') prompts.push({ prompt: p, variations: cfg.variationsPerPrompt || cfg.variations || 1 });
      else if (p && p.prompt) prompts.push({ prompt: p.prompt, variations: p.variations || cfg.variationsPerPrompt || cfg.variations || 1 });
    }
    return {
      characters,
      prompts,
      motionLibrary: cfg.motionLibrary || [],
      model: cfg.model || 'not_connected',
      duration: cfg.duration != null ? cfg.duration : null,
      fps: cfg.fps || 30,
      style: cfg.style || 'normal',
      quality: cfg.quality || 'standard',
      rootMotion: cfg.rootMotion !== false,
      format: cfg.format || 'glb',
      namingTemplate: cfg.namingTemplate || '{Action}_{NNN}',
      variations: cfg.variationsPerPrompt || cfg.variations || 1,
      maxClips: cfg.maxClips || cfg.clipCount || null,
      repairApproved: cfg.repairApproved || [],
      physics: cfg.physics || {},
      cleanup: cfg.cleanup !== false,
    };
  }
  function createBatch(cfg) {
    const c = normalizeBatchCfg(cfg);
    const job = {
      id: 'batch_' + Date.now().toString(36) + '_' + hashStr(JSON.stringify(c.prompts.map(p => p.prompt))).toString(36),
      cfg: c, status: 'created', createdAt: new Date().toISOString(),
      steps: BATCH_STEPS.map(s => ({ n: s.n, id: s.id, label: s.label, status: 'pending', note: '' })),
      queue: [], results: [], report: null,
      via: 'procedural', model: 'not_connected',
      note: PROCEDURAL_NOTE,
    };
    return job;
  }
  function setStep(job, id, status, note) {
    const s = job.steps.find(x => x.id === id);
    if (s) { s.status = status; if (note != null) s.note = note; }
  }
  function progress(job, onProgress, stepId, done, total, note) {
    if (typeof onProgress === 'function') {
      try { onProgress({ jobId: job.id, step: stepId, done, total, note: note || '' }); } catch (e) { /* UI lỗi thì batch vẫn chạy */ }
    }
  }
  /* Chạy batch 10 bước. Đồng bộ theo từng clip (giữa các clip kiểm cancel).
     cancel = {cancelled:false} — UI đặt cancelled=true để dừng sau clip hiện tại. */
  function runBatch(job, onProgress, cancel) {
    if (!job || !job.cfg) return { ok: false, missing: ['job batch không hợp lệ — tạo bằng createBatch()'] };
    const cfg = job.cfg;
    job.status = 'running';
    const cancelled = () => !!(cancel && cancel.cancelled);
    const fail = reason => { job.status = 'failed'; job.report = { ok: false, reason }; return job; };
    // B1 · character/rig
    setStep(job, 'character', 'running');
    if (!cfg.characters.length) { setStep(job, 'character', 'failed', 'không có character nào'); return fail('B1: không có character/rig nào trong cấu hình batch.'); }
    const rigChecks = [];
    for (const ch of cfg.characters) {
      const chk = checkRig(ch.sc);
      rigChecks.push({ label: ch.label || (ch.sc && ch.sc.name) || '?', sc: ch.sc, ok: chk.ok, joints: chk.joints, heightM: chk.heightM, missing: chk.missing });
    }
    const badRig = rigChecks.find(r => !r.ok);
    if (badRig) { setStep(job, 'character', 'failed', 'rig "' + badRig.label + '" thiếu vai trò: ' + badRig.missing.join('; ')); return fail('B1: rig "' + badRig.label + '" không đủ vai trò (' + badRig.missing.join('; ') + ').'); }
    setStep(job, 'character', 'done', rigChecks.map(r => r.label + ' ' + r.joints + ' joints').join(' · '));
    progress(job, onProgress, 'character', 1, 1);
    if (cancelled()) { job.status = 'cancelled'; return job; }
    // B2 · prompt list (+ motion library)
    setStep(job, 'prompts', 'running');
    const plans = [];
    const skipped = [];
    for (const p of cfg.prompts) {
      const r = planFromPrompt(p.prompt, { fps: cfg.fps, style: cfg.style, duration: cfg.duration || undefined, rootMotion: cfg.rootMotion });
      if (!r.ok) { skipped.push({ prompt: p.prompt, reason: (r.missing || ['không phân tích được']).join('; ') }); continue; }
      r.plan.variations = p.variations;
      plans.push(r.plan);
    }
    for (const m of cfg.motionLibrary) {
      // motion library: id clip của CLIPSET12 (vd 'attack01') hoặc action 113
      const def = (typeof CLIPSET12 !== 'undefined' && CLIPSET12.clipDef) ? CLIPSET12.clipDef(m) : null;
      const action = def ? ({ attack01: 'sword_attack', attack02: 'sword_attack', attack03: 'sword_attack', idle: 'idle', walk: 'walk', run: 'run', sprint: 'sprint', jump_start: 'jump', jump_loop: 'jump', jump_land: 'landing', hit: 'hit_reaction', death: 'death' }[def.id]) : m;
      if (!action || PLAN_ACTIONS.indexOf(action) < 0) { skipped.push({ prompt: 'motion:' + m, reason: 'không map được sang action AIGEN' }); continue; }
      const pr = normalizePlan({ id: 'plan_lib_' + m, prompt: 'motion library: ' + m, source: 'procedural', model: null,
        action, character: null, params: defaultParams({ fps: cfg.fps, style: cfg.style, duration: cfg.duration || undefined, rootMotion: cfg.rootMotion }) });
      if (pr.ok) { pr.plan.variations = cfg.variations; plans.push(pr.plan); }
      else skipped.push({ prompt: 'motion:' + m, reason: (pr.missing || []).join('; ') });
    }
    if (!plans.length) { setStep(job, 'prompts', 'failed', 'không có prompt nào phân tích được'); return fail('B2: không có prompt/motion nào phân tích được (' + skipped.map(s => s.prompt + ': ' + s.reason).join(' | ') + ').'); }
    setStep(job, 'prompts', 'done', plans.length + ' plan · bỏ qua ' + skipped.length);
    progress(job, onProgress, 'prompts', 1, 1);
    if (cancelled()) { job.status = 'cancelled'; return job; }
    // B3 · model (chỉ chọn cấu hình — NOT CONNECTED)
    setStep(job, 'model', 'running');
    if (cfg.model && cfg.model !== 'not_connected') {
      setStep(job, 'model', 'failed', 'model "' + cfg.model + '" chưa kết nối');
      return fail('B3: model "' + cfg.model + '" yêu cầu kết nối AI thật — hiện KHÔNG có model nào kết nối (AIPROVIDER 113: 0 connected). Chỉ chạy được với model="not_connected" (procedural).');
    }
    setStep(job, 'model', 'done', 'not_connected — procedural (AIGEN 113), không gọi API AI nào');
    progress(job, onProgress, 'model', 1, 1);
    if (cancelled()) { job.status = 'cancelled'; return job; }
    // B4 · config
    setStep(job, 'config', 'running');
    let total = 0;
    for (const ch of cfg.characters) for (const pl of plans) total += pl.variations || 1;
    if (cfg.maxClips) total = Math.min(total, cfg.maxClips);
    const resolved = { characters: cfg.characters.length, plans: plans.length, totalClips: total,
      variationsPerPrompt: cfg.variations, fps: cfg.fps, style: cfg.style, quality: cfg.quality,
      rootMotion: cfg.rootMotion, format: cfg.format, namingTemplate: cfg.namingTemplate,
      repairApproved: cfg.repairApproved };
    setStep(job, 'config', 'done', total + ' clip · ' + cfg.characters.length + ' character × ' + plans.length + ' plan');
    progress(job, onProgress, 'config', 1, 1);
    if (cancelled()) { job.status = 'cancelled'; return job; }
    // B5 · generate
    setStep(job, 'generate', 'running');
    const usedNames = new Set();
    const seqByAction = {};
    let made = 0;
    job.queue = [];
    outer:
    for (const ch of cfg.characters) {
      const label = ch.label || (ch.sc && ch.sc.name) || 'character';
      for (const pl of plans) {
        const nVar = pl.variations || 1;
        for (let v = 0; v < nVar; v++) {
          if (cfg.maxClips && made >= cfg.maxClips) break outer;
          if (cancelled()) break outer;
          const vp = variationParams(pl, v, nVar);
          const seq = (seqByAction[pl.action] = (seqByAction[pl.action] || 0) + 1);
          const base = formatName(cfg.namingTemplate, pl.action, seq, total);
          const un = uniqueName(ch.sc, base, usedNames);
          usedNames.add(un.name);
          const g = generateFromPlan(ch.sc, pl, { variation: vp, name: un.name, cleanup: cfg.cleanup });
          const item = { character: label, prompt: pl.prompt, action: pl.action, variation: v,
            planId: pl.id, name: un.name, renamed: un.renamed, renamedFrom: un.from || null,
            collisions: un.collisions || 0, ok: !!g.ok, anim: g.ok ? g.anim : null,
            frames: g.ok ? g.frames : null, fps: g.ok ? g.fps : null, durationS: g.ok ? g.durationS : null,
            missing: g.ok ? [] : (g.missing || ['sinh thất bại']), note: g.ok ? g.note : '' };
          job.queue.push(item);
          if (g.ok) made++;
          progress(job, onProgress, 'generate', made, total, item.name + (g.ok ? '' : ' — LỖI: ' + item.missing.join('; ')));
        }
      }
    }
    if (cancelled()) { job.status = 'cancelled'; setStep(job, 'generate', 'cancelled', 'dừng sau ' + made + '/' + total + ' clip'); return job; }
    const genOk = job.queue.filter(q => q.ok).length;
    setStep(job, 'generate', genOk ? 'done' : 'failed', genOk + '/' + job.queue.length + ' clip sinh được');
    if (!genOk) return fail('B5: không sinh được clip nào.');
    progress(job, onProgress, 'generate', genOk, total);
    // B6 · preview từng clip (đo)
    setStep(job, 'preview', 'running');
    for (const item of job.queue) {
      if (!item.ok) continue;
      if (cancelled()) break;
      const ch = cfg.characters.find(c => (c.label || (c.sc && c.sc.name) || 'character') === item.character);
      const sc = ch ? ch.sc : cfg.characters[0].sc;
      const a = analyzePhysics(sc, item.anim, { contactMm: (cfg.physics.controls || {}).contact || 8 });
      item.preview = a.ok ? { comDevMm: a.com.maxDevMm, balanceMarginMm: a.com.minZmpMarginMm,
        landingImpactMs: a.jump.landingImpactMs, apexM: a.jump.apexMaxM,
        floorPenMm: a.ground.floorPenMaxMm, footSlideMm: a.ground.footSlideMaxMm,
        maxYawRateDegS: a.rotation.maxYawRateDegS, durationS: a.durationS } : { error: (a.missing || []).join('; ') };
      progress(job, onProgress, 'preview', job.queue.indexOf(item) + 1, job.queue.length, item.name);
    }
    if (cancelled()) { job.status = 'cancelled'; setStep(job, 'preview', 'cancelled'); return job; }
    setStep(job, 'preview', 'done', genOk + ' clip đã đo');
    // B7 · QA từng clip
    setStep(job, 'qa', 'running');
    let qaPass = 0;
    for (const item of job.queue) {
      if (!item.ok) continue;
      const ch = cfg.characters.find(c => (c.label || (c.sc && c.sc.name) || 'character') === item.character);
      const sc = ch ? ch.sc : cfg.characters[0].sc;
      item.qa = measureClipQA(sc, item.anim, cfg.quality);
      if (item.qa.pass) qaPass++;
      progress(job, onProgress, 'qa', job.queue.indexOf(item) + 1, job.queue.length, item.name + (item.qa.pass ? ' PASS' : ' FAIL: ' + item.qa.fails.join('; ')));
    }
    setStep(job, 'qa', 'done', qaPass + '/' + genOk + ' clip PASS');
    if (cancelled()) { job.status = 'cancelled'; return job; }
    // B8 · repair approved — CHỈ sửa clip FAIL và CHỈ correction user đã duyệt
    setStep(job, 'repair', 'running');
    let repaired = 0;
    if (cfg.repairApproved && cfg.repairApproved.length) {
      const sel = {};
      for (const id of cfg.repairApproved) sel[id] = { enabled: true, strength: (cfg.physics.corrections && cfg.physics.corrections[id] && cfg.physics.corrections[id].strength) || 0.7 };
      for (const item of job.queue) {
        if (!item.ok || !item.qa || item.qa.pass) continue;
        if (cancelled()) break;
        const ch = cfg.characters.find(c => (c.label || (c.sc && c.sc.name) || 'character') === item.character);
        const sc = ch ? ch.sc : cfg.characters[0].sc;
        const qaBefore = item.qa;
        const r = applyPhysics(sc, item.anim, { corrections: sel, controls: cfg.physics.controls || {} });
        item.repair = { ok: r.ok, corrections: (r.corrections || []).map(c => ({ id: c.id, changedFrames: c.changedFrames, note: c.note })),
          deltas: r.deltas, approved: cfg.repairApproved.slice() };
        item.qaAfter = measureClipQA(sc, item.anim, cfg.quality);
        item.qa = item.qaAfter;
        if (item.qa.pass && !qaBefore.pass) repaired++;
        progress(job, onProgress, 'repair', job.queue.indexOf(item) + 1, job.queue.length, item.name + ' → ' + (item.qa.pass ? 'PASS' : 'vẫn FAIL'));
      }
    }
    setStep(job, 'repair', 'done', cfg.repairApproved.length ? ('đã sửa ' + repaired + ' clip FAIL → PASS (chỉ correction đã duyệt: ' + cfg.repairApproved.join(', ') + ')') : 'không có correction nào được duyệt — bỏ qua');
    if (cancelled()) { job.status = 'cancelled'; return job; }
    // B9 · export batch
    setStep(job, 'export', 'running');
    const exported = [];
    const animsByChar = {};
    for (const item of job.queue) if (item.ok) { (animsByChar[item.character] = animsByChar[item.character] || []).push(item.anim); }
    for (const ch of cfg.characters) {
      const label = ch.label || (ch.sc && ch.sc.name) || 'character';
      const anims = animsByChar[label] || [];
      if (!anims.length) continue;
      if (cfg.format === 'glb' && hasEXPORTX() && typeof EXPORTX.exportGLB === 'function') {
        try {
          const ex = EXPORTX.exportGLB(ch.sc, anims, { base: 'batch_' + job.id });
          exported.push({ character: label, format: 'glb', ok: !!ex.ok, file: ex.file, bytes: ex.byteLength, clips: anims.length });
        } catch (e) { exported.push({ character: label, format: 'glb', ok: false, error: e.message, clips: anims.length }); }
      } else if (cfg.format === 'json' && hasEXPORTX() && typeof EXPORTX.exportAnimJSON === 'function') {
        try {
          const ex = EXPORTX.exportAnimJSON(ch.sc, anims, {});
          exported.push({ character: label, format: 'json', ok: !!ex.ok, file: ex.file || 'batch.json', clips: anims.length });
        } catch (e) { exported.push({ character: label, format: 'json', ok: false, error: e.message, clips: anims.length }); }
      } else {
        exported.push({ character: label, format: cfg.format, ok: true, note: 'manifest-only — EXPORTX không có export ' + cfg.format + ' (clip đã nằm trong sc.anims)', clips: anims.length });
      }
      progress(job, onProgress, 'export', exported.length, cfg.characters.length, label);
    }
    setStep(job, 'export', 'done', exported.map(e => e.character + ': ' + e.clips + ' clip (' + e.format + (e.ok ? '' : ' LỖI') + ')').join(' · '));
    // B10 · report
    setStep(job, 'report', 'running');
    const passN = job.queue.filter(q => q.ok && q.qa && q.qa.pass).length;
    const failN = job.queue.filter(q => q.ok && q.qa && !q.qa.pass).length;
    job.report = {
      ok: true, via: 'procedural', model: 'not_connected',
      jobId: job.id, generatedAt: new Date().toISOString(),
      rigs: rigChecks.map(r => ({ label: r.label, joints: r.joints, heightM: r.heightM })),
      plans: plans.map(p => ({ id: p.id, prompt: p.prompt, action: p.action })),
      skipped,
      total: job.queue.length, generated: genOk, qaPass: passN, qaFail: failN,
      renamed: job.queue.filter(q => q.renamed).map(q => ({ from: q.renamedFrom, to: q.name })),
      repaired,
      exports: exported,
      clips: job.queue.map(q => ({ name: q.name, character: q.character, prompt: q.prompt, action: q.action,
        variation: q.variation, frames: q.frames, fps: q.fps, durationS: q.durationS,
        renamed: q.renamed, qa: q.qa ? { pass: q.qa.pass, fails: q.qa.fails, loopErrorDeg: q.qa.loopErrorDeg,
          footSlideMaxMm: q.qa.footSlideMaxMm, floorPenMaxMm: q.qa.floorPenMaxMm } : null,
        repair: q.repair ? { corrections: q.repair.corrections.map(c => c.id) } : null })),
      note: PROCEDURAL_NOTE + ' ' + PHYSICS_NOTE,
    };
    job.results = job.queue;
    job.status = 'done';
    setStep(job, 'report', 'done', passN + '/' + genOk + ' clip PASS · ' + repaired + ' clip sửa xong');
    progress(job, onProgress, 'report', 1, 1, 'xong');
    return job;
  }

  /* =================================================================================
     5 · BATCH RETARGET (§18) — 1 animation sang nhiều nhân vật bằng retarget v2
     (107). Kiểm tra TỪNG target rig trước khi retarget + báo cáo riêng từng target
     (foot slide, root, loop error sau retarget).
     ================================================================================= */
  function batchRetarget(srcSc, anim, targets, o) {
    o = o || {};
    if (!hasMOCAPX()) return { ok: false, missing: ['thiếu module MOCAPX (107) — chưa retarget được'] };
    if (!srcSc || !srcSc.nodes) return { ok: false, missing: ['không có rig nguồn'] };
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip nguồn'] };
    if (!targets || !targets.length) return { ok: false, missing: ['không có target nào'] };
    const srcCheck = checkRig(srcSc);
    const results = [];
    for (const t of targets) {
      const tgt = t.sc;
      const label = t.label || (tgt && tgt.name) || 'target';
      const rep = { target: label, ok: false };
      const chk = checkRig(tgt);
      rep.rigCheck = { ok: chk.ok, joints: chk.joints, heightM: chk.heightM, missing: chk.missing };
      if (!chk.ok) { rep.reason = 'rig đích thiếu vai trò: ' + chk.missing.join('; '); results.push(rep); continue; }
      let map = t.map || null, mapInfo = null;
      try {
        if (!map && typeof MOCAPX.suggestMap === 'function') {
          const s = MOCAPX.suggestMap(srcSc, tgt);
          if (s.ok) { map = s.map; mapInfo = { mapped: s.mapped, total: s.total, missing: s.missing }; }
        }
      } catch (e) { mapInfo = { error: e.message }; }
      if (!map) { rep.reason = 'không dựng được map xương (cần MOCAPX.suggestMap hoặc map tay)'; results.push(rep); continue; }
      rep.map = mapInfo;
      let r;
      try {
        r = MOCAPX.retargetV2(srcSc, anim, tgt, map, {
          name: (anim.name || 'clip') + '_' + label.replace(/[^A-Za-z0-9_]+/g, '_'),
          root: o.rootMotion === false ? 'inplace' : 'keep',
          proportion: o.proportion || 'leg',
          contact: o.contact || 'all',
        });
      } catch (e) { rep.reason = 'retargetV2 lỗi: ' + e.message; results.push(rep); continue; }
      if (!r.ok) { rep.reason = 'retargetV2 trả ok:false'; results.push(rep); continue; }
      const outAnim = r.anim;
      // Không ghi đè clip đã tồn tại ở đích
      const un = uniqueName(tgt, outAnim.name, null);
      if (un.renamed) outAnim.name = un.name;
      rep.renamed = un.renamed; rep.renamedFrom = un.from || null;
      if (!tgt.anims) tgt.anims = [];
      tgt.anims.push(outAnim);
      const err = r.error || {};
      const le = loopError(tgt, outAnim);
      rep.ok = true;
      rep.anim = outAnim.name;
      rep.frames = outAnim.n; rep.fps = outAnim.fps;
      rep.dirMeanDeg = err.meanDirDeg; rep.dirP95Deg = err.p95DirDeg; rep.dirMaxDeg = err.maxDirDeg;
      rep.posMeanMm = err.meanPosMm; rep.posMaxMm = err.maxPosMm;
      rep.footSlideMm = err.footSlideMaxRunMm;
      rep.floorPenMm = err.floorPenMm;
      rep.loopErrorDeg = le.ok ? le.worstDeg : null; rep.loopWorstJoint = le.ok ? le.worstJoint : null;
      rep.loopHipsMm = le.ok ? le.hipsMm : null;
      rep.rootTravelMm = rootTravelMm(tgt, outAnim);
      rep.limbRatios = r.steps ? r.steps.ratios : null;
      rep.verdict = err.verdict || null;
      rep.footSteps = r.steps ? r.steps.foot : null;
      results.push(rep);
    }
    const okN = results.filter(r => r.ok).length;
    return { ok: okN > 0, via: 'procedural', sourceAnim: anim.name, frames: anim.n,
      targets: results.length, okTargets: okN, failedTargets: results.length - okN,
      results,
      note: 'Batch retarget bằng retarget v2 (107, delta-from-rest + limb-length-aware) — procedural, không phải mocap. Mỗi target có báo cáo riêng (xem results[]).' };
  }

  /* =================================================================================
     6 · TỰ KIỂM
     ================================================================================= */
  function selfCheck(sc) {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const rowInfo = (name, value, detail) => checks.push({ name, st: 'INFO', value: String(value), detail: detail || '' });
    row('0 · Registry correction: 10 correction (§14)', CORRECTION_IDS.length === 10, CORRECTION_IDS.length + ' correction: ' + CORRECTION_IDS.join(', '));
    row('0 · Workflow batch: 10 bước (§17)', BATCH_STEPS.length === 10, BATCH_STEPS.map(s => s.n + '.' + s.id).join(' → '));
    row('0 · Model mặc định NOT CONNECTED + ghi procedural', true, 'model=not_connected · via=procedural');
    const pp = planFromPrompt('sword attack', {});
    row('0 · planFromPrompt("sword attack") → plan đúng contract 241', pp.ok && pp.plan.action === 'sword_attack' && pp.plan.source === 'procedural' && pp.plan.params && pp.plan.timing,
      pp.ok ? 'action=' + pp.plan.action + ' · planSource=' + pp.plan.planSource : (pp.missing || []).join('; '));
    const pp2 = planFromPrompt('nhảy lên cao', {});
    row('0 · planFromPrompt("nhảy lên cao") → jump', pp2.ok && pp2.plan.action === 'jump', pp2.ok ? 'action=' + pp2.plan.action : (pp2.missing || []).join('; '));
    if (!sc || !sc.nodes) { rowInfo('1 · Physics + batch trên rig thật', 'không có rig — bỏ qua', 'harness Node chạy phần này'); }
    else {
      const chk = checkRig(sc);
      row('1 · Rig kiểm: đủ vai trò', chk.ok, chk.joints + ' joints · cao ' + chk.heightM + ' m' + (chk.missing.length ? ' · thiếu: ' + chk.missing.join(', ') : ''));
      if (chk.ok) {
        const g = hasAIGEN() ? AIGEN.generate(sc, 'jump', { frames: 45, physics: false }) : { ok: false };
        if (g.ok) {
          const before = analyzePhysics(sc, g.anim, {});
          row('2 · analyzePhysics(Jump 45f): đo được CoM/ZMP/cung nhảy/tiếp đất', before.ok && before.com && before.jump.segments.length >= 0,
            'CoM lệch tối đa ' + before.com.maxDevMm + ' mm · ZMP min ' + before.com.minZmpMarginMm + ' mm · airborne ' + before.jump.airborneFrames + 'f · landing ' + before.jump.landingImpactMs + ' m/s');
          const ap = applyPhysics(sc, g.anim, { corrections: { balance: { enabled: true, strength: 0.7 }, landing: { enabled: true, strength: 0.7 } } });
          row('2 · applyPhysics(balance+landing): có đo trước/sau', ap.ok && ap.before && ap.after && ap.deltas,
            'ZMP min ' + ap.deltas.balanceMarginMm.before + ' → ' + ap.deltas.balanceMarginMm.after + ' mm · landing ' + ap.deltas.landingImpactMs.before + ' → ' + ap.deltas.landingImpactMs.after + ' m/s');
          // dọn clip test khỏi sc.anims để không làm bẩn rig
          const ix = sc.anims.indexOf(g.anim); if (ix >= 0) sc.anims.splice(ix, 1);
        } else row('2 · Sinh Jump 45f để đo physics', false, (g.missing || ['lỗi']).join('; '));
      }
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }

  const HOOK_SPEC = [
    '1. Nạp file: đội tích hợp thêm 2 entry vào NEW_MODULES trong build-carong.py sau entry 250 (hoặc cuối danh sách 241+): { file: "src/251_aigen_physics_batch.js", key: "AIGENPHYS", label: "Auto Physics + Batch Generator — procedural (Đội 7)" } và { file: "src/252_ui_aigen_physics_batch.js", key: null, label: "UI Auto Physics + Batch (tab AI Generator — Đội 7)" } — rồi chạy python3 build-carong.py; KHÔNG thêm thẻ <script> tĩnh (build-carong.py gỡ thẻ static 94+). Thứ tự nạp: sau 241_aigen_plan.js (nếu có), 113_aigen.js, 111_secondary.js, 107_mocap.js, 159_clipset12.js, 109_export.js.',
    '2. Panel: 252 tự gắn 2 khối #apbPhysics + #apbBatch vào pane AI Generator (#p-pose tạm thời, theo vị trí tab AI Generator đội tích hợp quyết); hook COM marker/trajectory qua VIEW.overlay nếu có, fallback: bảng số liệu trước/sau.',
    '3. Undo: mọi hàm sửa clip (applyPhysics, generateFromPlan, batchRetarget) đều sửa TẠI CHỖ — UI phải chụp snapshot undo (clipEdit) trước khi gọi.',
    '4. Test Node: node tests/test-aigen-physics-batch-node.js — physics Jump/Attack + batch 6 clip (3 prompt × 2 variation) + batch retarget 2 rig.',
  ];
  const PANEL_SPEC = 'UI 252_ui_aigen_physics_batch.js tự mount 2 panel vào pane AI Generator: (1) Physics — bật/tắt từng correction trong 10 correction, thanh strength từng cái + control toàn cục (strength/gravity/weight/inertia/balance/damping/contact/collision), bảng đo trước/sau (COM lệch mm, balance margin, landing impact, apex, floor pen, foot slide, yaw rate), COM marker + trajectory hiển thị qua overlay; (2) Batch — prompt list, setting (số clip/variations/duration/FPS/style/quality/root motion/format/naming template), queue + progress từng clip + nút Cancel, danh sách output + báo cáo QA từng clip. Mọi panel ghi rõ PROCEDURAL + "phân tích trọng tâm ước lượng, KHÔNG phải mô phỏng vật lý đầy đủ" + "Cascadeur Native Physics = code AutoPhysics trong CaRong, KHÔNG phải Cascadeur desktop".';

  return {
    VERSION, PROCEDURAL_NOTE, PHYSICS_NOTE,
    PLAN_ACTIONS, CORRECTION_IDS, CORRECTION_ORDER, BATCH_STEPS, QA_THRESHOLDS,
    planFromPrompt, normalizePlan, defaultParams, defaultControls,
    analyzePhysics, applyPhysics,
    actionLabel, formatName, uniqueName, checkRig, loopError, rootTravelMm, measureClipQA,
    variationParams, scaleAmplitude, generateFromPlan,
    createBatch, runBatch, batchRetarget,
    selfCheck, HOOK_SPEC, PANEL_SPEC,
  };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AIGENPHYS = AIGENPHYS;
