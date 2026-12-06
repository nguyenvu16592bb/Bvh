"use strict";
/* ===================================================================================
   291_combat_metadata.js — COMBAT METADATA SCHEMA (§12, Đội 5 vòng MASTER)
   "Combat Metadata" cho CaRong.html — vòng CASCADEUR AI STUDIO.

   QUY TẮC TRUNG THỰC (bắt buộc): HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI.
   Mọi số đo ở đây đều đo thật từ KEYFRAME của clip (định nghĩa clip 159 +
   góc khớp preset 98) — KHÔNG bịa số, KHÔNG claim AI. Mọi record ghi rõ
   via:'procedural' + model:'NOT CONNECTED'.

   LƯU TRỮ — JSON SIDECAR RIÊNG KÈM CLIP (theo đề xuất audit §12, câu hỏi 4):
   FBX/GLB KHÔNG tự hỗ trợ mọi event tùy chỉnh (không có chuẩn nào cho
   startup/active/cancelWindow trong FBX/GLB) nên metadata KHÔNG nhét vào
   file FBX/GLB. Khi export, xuất kèm file JSON sidecar cùng tên clip
   (<clip>.combatmeta.json) — UI 292 ghi rõ điều này + nút tải JSON.
   Nối sau: EXPORTX (109) có thể gom JSON vào cùng bundle tải về.

   CÁCH ĐO (definition mode — chạy được cả Node lẫn trình duyệt, không cần rig):
   - Lấy mẫu clip từ định nghĩa key-pose của CLIPSET12 (159): mỗi key là 1
     preset (góc khớp thật trong CASCADEUR.PRESETS + EXTRA_PRESETS 159) tại
     thời điểm `at`; nội suy Euler + smoothstep giữa các key — ĐÚNG easing
     của CASCADEUR.buildClip (98:1655, smooth01) và đúng số frame
     n = round(durationS*fps)+1 (98:1636). Khác biệt duy nhất so với clip
     bake thật: buildClip nội suy slerp quaternion, còn đây nội suy Euler —
     profile vận tốc có thể lệch nhỏ; số frame key + thời điểm key thì khớp
     tuyệt đối. Ghi rõ trong provenance.method.
   - Vận tốc tay kiếm = độ lớn vector delta góc Euler/frame của
     {upperarm_R, lowerarm_R, spine, chest}. hitFrame = frame vận tốc cực
     đại TÌM TỪ KEY WINDUP TRỞ ĐI (không tìm toàn clip — đoạn guard→windup
     giơ tay chuẩn bị có thể nhanh ngang cú đánh, vd. chém dọc giơ kiếm
     cao). Active = vùng liên tục quanh hitFrame mà vận tốc ≥ 50% cực đại.
     Startup = từ frame 0 tới đầu active. Recovery = từ cuối active tới
     frame cuối. startup+active+recovery = đúng tổng số frame.
   - Root motion: dịch hông XZ (preset hips, đơn vị m → mm) đo trên track
     đã lấy mẫu. Hitbox: cung quét + tầm kiếm (kiếm dài 0,45×H theo 159
     SWORD) + dải cao hông trong active. Đường đi chính xác của mũi kiếm
     cần FK (WEAPONS 74, trình duyệt) — ghi rõ 'needs-FK', không bịa số.

   CHẾ ĐỘ built-clip (trình duyệt, khi có rig + anim đã bake):
   measureBuiltClip(sc, anim, def) lấy mẫu bằng POSE.sample thật — vận tốc,
   root motion, contact đều đo từ clip bake, không qua định nghĩa.

   Không chạm DOM. Gắn window.BVHAPP.COMBATMETA khi có. UI ở 292.
   =================================================================================== */
const COMBATMETA = (() => {
  const VERSION = '1.0.0-combatmeta';
  const SCHEMA_VERSION = '1.0.0';
  const FORMAT = 'carong-combatmeta';
  const FPS = 30;
  const PROCEDURAL_NOTE = 'Combat metadata — đo thật từ keyframe clip (định nghĩa 159 + preset 98), PROCEDURAL. KHÔNG phải mocap, KHÔNG phải AI model thật, KHÔNG gọi API nào. Model AI: NOT CONNECTED.';
  const ACTIVE_THRESHOLD = 0.5; // active = vận tốc ≥ 50% cực đại quanh hitFrame

  const has = n => typeof window !== 'undefined' ? !!window[n] : (typeof globalThis !== 'undefined' && !!globalThis[n]);
  const getG = n => (typeof window !== 'undefined' && window[n]) || (typeof globalThis !== 'undefined' ? globalThis[n] : undefined);
  const hasCS = () => typeof CLIPSET12 !== 'undefined';
  const hasCZ = () => typeof CASCADEUR !== 'undefined';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth01 = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const clone = v => JSON.parse(JSON.stringify(v));
  const r1 = v => Math.round(v * 10) / 10;
  const r2 = v => Math.round(v * 100) / 100;

  /* Khớp dùng để lấy mẫu + đo vận tốc tay kiếm. */
  const SAMPLE_JOINTS = ['spine', 'chest', 'neck', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R',
    'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'foot_L', 'foot_R'];
  const WEAPON_JOINTS = ['upperarm_R', 'lowerarm_R', 'spine', 'chest']; // tay kiếm + thân xoắn
  const HIPS_JOINT = 'hips';

  /* ---------------- giải key def → góc khớp ---------------- */
  function presetAngles(presetId) {
    if (hasCS() && CLIPSET12.EXTRA_PRESETS && CLIPSET12.EXTRA_PRESETS[presetId])
      return CLIPSET12.EXTRA_PRESETS[presetId];
    if (hasCZ() && CASCADEUR.PRESETS && CASCADEUR.PRESETS[presetId])
      return CASCADEUR.PRESETS[presetId];
    return null;
  }
  /* Gương trái↔phải cho key mirror (buildClip dùng mirrorPoseSafe trên
     quaternion; đây là bản xấp xỉ Euler: đổi bên + đổi dấu Y/Z). */
  function mirrorJoints(joints) {
    const out = {};
    for (const role of Object.keys(joints)) {
      const e = joints[role];
      let m = role;
      if (role.slice(-2) === '_L') m = role.slice(0, -2) + '_R';
      else if (role.slice(-2) === '_R') m = role.slice(0, -2) + '_L';
      out[m] = [e[0], -e[1], -e[2]];
    }
    return out;
  }
  function keyAngles(key) {
    if (!key || !key.preset) return null;
    const pr = presetAngles(key.preset);
    if (!pr) return null;
    let joints = clone(pr.joints || {});
    let hips = pr.hips ? pr.hips.slice() : [0, 0, 0];
    if (key.mirror) { joints = mirrorJoints(joints); hips = [hips[0], hips[1], -hips[2]]; }
    return { joints, hips, preset: key.preset, mirror: !!key.mirror };
  }
  function idlePoseAngles(which) {
    const base = presetAngles('idle_breath');
    if (!base) return null;
    const joints = clone(base.joints || {});
    let hips = base.hips ? base.hips.slice() : [0, 0, 0];
    if (which === 'idleB') {
      joints.chest = joints.chest ? [joints.chest[0] + 2, joints.chest[1], joints.chest[2]] : [2, 0, 0];
      joints.spine = joints.spine ? [joints.spine[0] + 1, joints.spine[1], joints.spine[2]] : [1, 0, 0];
      hips = [hips[0], hips[1] + 0.008, hips[2]];
    }
    return { joints, hips, preset: 'idle_breath' + (which === 'idleB' ? ' (+thở)' : ''), mirror: false };
  }
  /* Giải toàn bộ key của 1 def thành [{frame, joints, hips}] (frame tuyệt đối). */
  function resolveKeys(def, fps) {
    fps = fps || FPS;
    const durS = def.durationS || 1;
    const n = Math.max(2, Math.round(durS * fps) + 1);
    let rawKeys = null, dur = durS;
    if (def.motionType && hasCZ() && CASCADEUR.MOTION_TYPES) {
      const mt = CASCADEUR.MOTION_TYPES.find(m => m.id === def.motionType);
      if (!mt) return { ok: false, missing: ['không có motion type 98: ' + def.motionType] };
      rawKeys = mt.keys; dur = mt.durationS || durS;
    } else rawKeys = def.keys || [];
    if (!rawKeys || rawKeys.length < 2) return { ok: false, missing: ['clip ' + def.id + ' có < 2 key'] };
    const keys = [];
    for (const k of rawKeys) {
      let ka = null;
      if (k.pose) ka = idlePoseAngles(k.pose);
      else ka = keyAngles(k);
      if (!ka) return { ok: false, missing: ['không giải được key: ' + (k.preset || k.pose || '?')] };
      keys.push({ frame: Math.round((k.at != null ? k.at : 0) * (n - 1)), joints: ka.joints, hips: ka.hips, preset: ka.preset });
    }
    keys.sort((a, b) => a.frame - b.frame);
    return { ok: true, n, fps, durationS: dur, keys };
  }

  /* ---------------- lấy mẫu track từ def ----------------
     Mỗi frame = {joints:{role:[x,y,z] độ}, hips:[dx,dy,dz] m}.
     Nội suy Euler + smoothstep — khớp easing buildClip, khác slerp quaternion
     (ghi rõ trong method). */
  function sampleClipDef(def, fps) {
    fps = fps || FPS;
    const rk = resolveKeys(def, fps);
    if (!rk.ok) return rk;
    const n = rk.n, keys = rk.keys;
    const frames = [];
    for (let k = 0; k < n; k++) {
      let i = 0;
      while (i < keys.length - 2 && k > keys[i + 1].frame) i++;
      const A = keys[i], B = keys[Math.min(i + 1, keys.length - 1)];
      const span = Math.max(1, B.frame - A.frame);
      const t = smooth01((k - A.frame) / span);
      const joints = {}, hips = [0, 0, 0];
      const roles = {};
      for (const r of Object.keys(A.joints)) roles[r] = 1;
      for (const r of Object.keys(B.joints)) roles[r] = 1;
      for (const role of Object.keys(roles)) {
        const a = A.joints[role] || [0, 0, 0], b = B.joints[role] || [0, 0, 0];
        joints[role] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      }
      for (let c = 0; c < 3; c++) hips[c] = A.hips[c] + (B.hips[c] - A.hips[c]) * t;
      frames.push({ joints, hips });
    }
    return { ok: true, clipId: def.id, fps, n, durationS: rk.durationS, frames, keys: keys.map(k => k.frame),
      method: 'sample-from-key-def: Euler lerp + smoothstep (easing buildClip 98:1655); clip bake thật dùng slerp quaternion — profile vận tốc có thể lệch nhỏ, frame key khớp tuyệt đối' };
  }

  /* ---------------- đo vận tốc tay kiếm + pha ---------------- */
  function weaponVelocity(frames) {
    const v = [0];
    for (let f = 1; f < frames.length; f++) {
      let s = 0;
      for (const j of WEAPON_JOINTS) {
        const a = frames[f - 1].joints[j] || [0, 0, 0], b = frames[f].joints[j] || [0, 0, 0];
        s += (b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]) + (b[2] - a[2]) * (b[2] - a[2]);
      }
      v.push(+Math.sqrt(s).toFixed(2));
    }
    return v;
  }
  function measurePhases(frames, velocity, opts) {
    opts = opts || {};
    const n = frames.length;
    /* Đỉnh vận tốc chỉ tìm TỪ key windup trở đi (opts.fromFrame): đoạn
       guard→windup là giơ tay chuẩn bị — với chém dọc, giơ kiếm lên cao
       nhanh ngang cú bổ xuống nên tìm đỉnh toàn clip sẽ nhầm hitFrame vào
       lúc giơ tay. Windup key = key đầu có preset chứa '_wind'. */
    const fromFrame = opts.fromFrame || 0;
    let peak = 0, hitFrame = fromFrame;
    for (let f = fromFrame; f < n; f++) if (velocity[f] > peak) { peak = velocity[f]; hitFrame = f; }
    if (peak <= 0) return { ok: false, missing: ['tay kiếm không chuyển động từ frame ' + fromFrame + ' — không đo được pha'] };
    const th = peak * ACTIVE_THRESHOLD;
    let a0 = hitFrame; while (a0 > 0 && velocity[a0 - 1] >= th) a0--;
    let a1 = hitFrame; while (a1 < n - 1 && velocity[a1 + 1] >= th) a1++;
    const startup = a0, active = a1 - a0 + 1, recovery = n - 1 - a1;
    return { ok: true, hitFrame, peakVelocityDegPerFrame: peak, thresholdDegPerFrame: +th.toFixed(2),
      activeStartFrame: a0, activeEndFrame: a1, startupFrames: startup, activeFrames: active, recoveryFrames: recovery,
      totalFrames: n, sumCheck: startup + active + recovery === n, measuredFromFrame: fromFrame };
  }
  function measureRootMotion(frames) {
    let maxOff = 0, path = 0, prev = null;
    for (const fr of frames) {
      const x = fr.hips[0], z = fr.hips[2];
      const off = Math.sqrt(x * x + z * z) * 1000;
      if (off > maxOff) maxOff = off;
      if (prev) path += Math.sqrt((x - prev[0]) * (x - prev[0]) + (z - prev[2]) * (z - prev[2])) * 1000;
      prev = [x, z];
    }
    return { travelXZMm: +maxOff.toFixed(1), pathMm: +path.toFixed(1), enabled: maxOff > 0.5 };
  }
  /* Cung quét tay kiếm trong active + dải cao hông trong active.
     Cung quét = biên độ lớn nhất trong 3 thành phần Euler của upperarm_R
     (chém ngang: yaw; chém dọc: roll — chỉ đo yaw/pitch sẽ bỏ mất cú bổ).
     Đây là cung quét GÓC KHỚP tương đối thân, không phải cung thế giới của
     mũi kiếm (cần FK — xem hitbox.tipPath). */
  function measureArc(frames, phases) {
    const mins = [1e9, 1e9, 1e9], maxs = [-1e9, -1e9, -1e9];
    let hipsYMin = 1e9, hipsYMax = -1e9;
    for (let f = phases.activeStartFrame; f <= phases.activeEndFrame; f++) {
      const ua = frames[f].joints.upperarm_R || [0, 0, 0];
      for (let c = 0; c < 3; c++) { mins[c] = Math.min(mins[c], ua[c]); maxs[c] = Math.max(maxs[c], ua[c]); }
      hipsYMin = Math.min(hipsYMin, frames[f].hips[1]); hipsYMax = Math.max(hipsYMax, frames[f].hips[1]);
    }
    const ranges = [maxs[0] - mins[0], maxs[1] - mins[1], maxs[2] - mins[2]];
    let dom = 0; for (let c = 1; c < 3; c++) if (ranges[c] > ranges[dom]) dom = c;
    const axisNames = ['pitch', 'yaw', 'roll'];
    const sweep = ranges[dom];
    const plane = dom === 1 ? 'horizontal' : 'vertical';
    return { sweepDeg: +sweep.toFixed(1), plane, dominantAxis: axisNames[dom],
      componentRangesDeg: { pitch: +ranges[0].toFixed(1), yaw: +ranges[1].toFixed(1), roll: +ranges[2].toFixed(1) },
      yawRangeDeg: [+mins[1].toFixed(1), +maxs[1].toFixed(1)],
      pitchRangeDeg: [+mins[0].toFixed(1), +maxs[0].toFixed(1)],
      hipsHeightBandMm: [+(hipsYMin * 1000).toFixed(1), +(hipsYMax * 1000).toFixed(1)] };
  }

  /* ---------------- schema metadata cho 1 clip ---------------- */
  const COMBAT_IDS = ['attack01', 'attack02', 'attack03'];
  const COMBO_NEXT = { attack01: 'attack02', attack02: 'attack03', attack03: 'idle' };
  function swordLengthMm() {
    if (hasCS() && CLIPSET12.RIG && CLIPSET12.RIG.heightM) return +(0.45 * CLIPSET12.RIG.heightM * 1000).toFixed(0);
    return 821; // 0,45 × 1,825 m (rig mẫu 159) — chỉ dùng khi thiếu CLIPSET12
  }
  function buildMetadata(clipId, opts) {
    opts = opts || {};
    if (!hasCS()) return { ok: false, missing: ['thiếu CLIPSET12 (159) — chưa có định nghĩa clip'] };
    const def = CLIPSET12.clipDef(clipId);
    if (!def) return { ok: false, missing: ['không có clip: ' + clipId] };
    const sm = sampleClipDef(def, opts.fps || FPS);
    if (!sm.ok) return sm;
    const frames = sm.frames, n = sm.n;
    const vel = weaponVelocity(frames);
    const root = measureRootMotion(frames);
    const isCombat = COMBAT_IDS.indexOf(clipId) >= 0;
    const animId = 'CS12_' + def.num + '_' + def.label.replace(/\s+/g, '');
    const meta = {
      format: FORMAT, schemaVersion: SCHEMA_VERSION, animationId: animId,
      clipId: def.id, clipName: def.label, clipNameVi: def.vi, kind: def.kind,
      durationS: sm.durationS, frames: n, fps: sm.fps,
      combat: isCombat,
      phases: null, rootMotion: root, hitbox: null, weaponTrail: null,
      events: [], combo: null, damage: null,
      provenance: { via: 'procedural', model: 'NOT CONNECTED', measuredFrom: 'keyframe definitions (CLIPSET12 ' + def.id + ' + CASCADEUR.PRESETS)',
        method: sm.method, note: PROCEDURAL_NOTE },
    };
    /* Events hình tay theo lịch def.hands (frame tuyệt đối). */
    for (const side of ['L', 'R']) {
      const list = (def.hands && def.hands[side]) || [];
      for (const s of list) meta.events.push({ frame: Math.round((s.at || 0) * (n - 1)), type: 'hand-form', side, form: s.form });
    }
    meta.events.push({ frame: 0, type: 'clip-start' });
    meta.events.push({ frame: n - 1, type: 'clip-end' });
    if (!isCombat) {
      meta.phases = { note: 'clip không phải đòn tấn công — không có startup/active/recovery chiến đấu; vận tốc tay kiếm cực đại đo được ' + Math.max.apply(null, vel) + '°/frame' };
      meta.combo = { next: 'idle', cancelWindow: null, note: 'không phải đòn combat — không có combo/cancel' };
      meta.events.sort((a, b) => a.frame - b.frame);
      return { ok: true, meta, velocity: vel, rootMotion: root };
    }
    const windupKeyFrame = (function () {
      const rawKeys = def.keys || [];
      for (let i = 0; i < rawKeys.length; i++) {
        if (rawKeys[i].preset && rawKeys[i].preset.indexOf('_wind') >= 0) return sm.keys[i];
      }
      return 0;
    })();
    const ph = measurePhases(frames, vel, { fromFrame: windupKeyFrame });
    if (!ph.ok) return ph;
    const arc = measureArc(frames, ph);
    const hitKeyFrame = (function () {
      for (let i = 0; i < sm.keys.length; i++) {
        const k = def.keys && def.keys[i];
        if (k && k.preset && k.preset.indexOf('_hit') >= 0) return sm.keys[i];
      }
      return ph.hitFrame;
    })();
    meta.phases = { startupFrames: ph.startupFrames, activeFrames: ph.activeFrames, recoveryFrames: ph.recoveryFrames,
      hitFrame: ph.hitFrame, hitKeyFrame, windupKeyFrame, activeStartFrame: ph.activeStartFrame, activeEndFrame: ph.activeEndFrame,
      peakVelocityDegPerFrame: ph.peakVelocityDegPerFrame, activeThresholdDegPerFrame: ph.thresholdDegPerFrame,
      activeThresholdRule: 'vận tốc tay kiếm ≥ 50% cực đại', sumCheck: ph.sumCheck };
    meta.hitbox = { shape: 'arc-sweep', weaponLengthMm: swordLengthMm(), arcDeg: arc.sweepDeg, plane: arc.plane,
      yawRangeDeg: arc.yawRangeDeg, pitchRangeDeg: arc.pitchRangeDeg, hipsHeightBandMm: arc.hipsHeightBandMm,
      activeFrames: [ph.activeStartFrame, ph.activeEndFrame],
      tipPath: 'needs-FK — đường đi chính xác của mũi kiếm cần FK (WEAPONS 74) trên rig thật, trình duyệt; số ở đây là cung quét góc tay, không phải hộp 3D',
      note: 'Hitbox là cung quét ước lượng từ góc tay kiếm + tầm kiếm; chưa phải hộp va chạm 3D đã kiểm bằng FK.' };
    meta.weaponTrail = { startFrame: ph.activeStartFrame, endFrame: ph.activeEndFrame, durationFrames: ph.activeFrames,
      sweepDeg: arc.sweepDeg, plane: arc.plane, note: 'vệt kiếm = cung quét trong active; render trail cần vị trí mũi kiếm FK (trình duyệt).' };
    meta.damage = { frame: ph.hitFrame, type: 'damage-event', note: 'frame vận tốc tay kiếm cực đại = thời điểm chém trúng (đo từ keyframe); sát thương số (damage value) do game quyết, không có trong schema này.' };
    meta.combo = { next: COMBO_NEXT[clipId] || 'idle',
      cancelWindow: { startFrame: ph.activeEndFrame + 1, endFrame: n - 1, frames: Math.max(0, n - 1 - ph.activeEndFrame),
        rule: 'hủy đòn được từ cuối active tới hết clip (mặc định procedural — game có thể thu hẹp)' },
      chain: ['attack01', 'attack02', 'attack03', 'idle'] };
    meta.events.push({ frame: ph.activeStartFrame, type: 'active-start' });
    meta.events.push({ frame: ph.hitFrame, type: 'damage', note: 'damage event timing' });
    meta.events.push({ frame: ph.activeEndFrame, type: 'active-end' });
    if (meta.combo.cancelWindow.frames > 0)
      meta.events.push({ frame: meta.combo.cancelWindow.startFrame, type: 'cancel-window-open', next: meta.combo.next });
    meta.events.sort((a, b) => a.frame - b.frame);
    return { ok: true, meta, velocity: vel, rootMotion: root, phases: ph };
  }
  function buildAll(opts) {
    if (!hasCS()) return { ok: false, missing: ['thiếu CLIPSET12 (159)'] };
    const out = [];
    for (const def of CLIPSET12.CLIPS) { const r = buildMetadata(def.id, opts); out.push({ clipId: def.id, ok: r.ok, meta: r.meta || null, missing: r.missing || null }); }
    const okN = out.filter(o => o.ok).length;
    return { ok: okN === CLIPSET12.CLIPS.length, built: okN, total: CLIPSET12.CLIPS.length, items: out };
  }

  /* ---------------- đo trên clip đã bake (trình duyệt, cần rig) ----------------
     Lấy mẫu bằng POSE.sample thật; vận tốc + root motion đo từ anim bake. */
  function measureBuiltClip(sc, anim, def) {
    if (!sc || !sc.nodes || !anim) return { ok: false, missing: ['cần sc + anim đã bake'] };
    if (typeof POSE === 'undefined' || !POSE.sample) return { ok: false, missing: ['thiếu POSE (10)'] };
    const R = (typeof SK !== 'undefined' && SK.roles) ? SK.roles(sc) : {};
    const hipsJ = R.hips;
    const frames = [];
    for (let f = 0; f < anim.n; f++) {
      const p = POSE.sample(sc, anim, f);
      const joints = {};
      for (const role of SAMPLE_JOINTS) {
        const j = R[role];
        if (j == null) continue;
        joints[role] = POSE.localEuler(p, j);
      }
      let hips = [0, 0, 0];
      if (hipsJ != null && p.t && p.t[hipsJ]) hips = [p.t[hipsJ][0], p.t[hipsJ][1], p.t[hipsJ][2]];
      frames.push({ joints, hips });
    }
    const vel = weaponVelocity(frames);
    const root = measureRootMotion(frames);
    const out = { ok: true, clipId: (def && def.id) || anim.name, fps: anim.fps, n: anim.n, velocity: vel, rootMotion: root, method: 'built-clip: POSE.sample trên anim bake (slerp thật)' };
    if (def && COMBAT_IDS.indexOf(def.id) >= 0) {
      const ph = measurePhases(frames, vel);
      if (ph.ok) { out.phases = ph; out.arc = measureArc(frames, ph); }
      else out.missing = ph.missing;
    }
    return out;
  }

  /* ---------------- JSON sidecar + ghi chú export ---------------- */
  function sidecarFilename(meta) { return (meta.animationId || meta.clipId) + '.combatmeta.json'; }
  function toSidecar(meta) { return JSON.stringify(meta, null, 2); }
  function exportSidecars(opts) {
    const all = buildAll(opts);
    if (!all.ok) return all;
    const files = all.items.map(it => ({ filename: sidecarFilename(it.meta), json: toSidecar(it.meta), clipId: it.meta.clipId }));
    return { ok: true, count: files.length, files, note: EXPORT_NOTE };
  }
  const EXPORT_NOTE = 'FBX/GLB KHÔNG tự hỗ trợ mọi event tùy chỉnh (startup/active/cancelWindow/damage không có chuẩn trong FBX/GLB). Khi export clip combat: xuất file FBX/GLB như thường + tải kèm file JSON sidecar cùng tên (<clip>.combatmeta.json). Game runtime đọc JSON sidecar để lấy timing đòn; không giả vờ event đã nằm trong FBX/GLB.';
  function fbxExportNote() { return EXPORT_NOTE; }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck() {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    row('Module nạp (COMBATMETA ' + VERSION + ')', true, 'schema ' + SCHEMA_VERSION + ' · format ' + FORMAT);
    row('Model AI', true, 'NOT CONNECTED — mọi số đo procedural từ keyframe thật');
    if (!hasCS()) { row('Cần CLIPSET12 (159)', false, 'thiếu'); return { pass: 0, fail: checks.filter(c => !c.ok).length, checks }; }
    if (!hasCZ()) { row('Cần CASCADEUR.PRESETS (98)', false, 'thiếu'); return { pass: 0, fail: checks.filter(c => !c.ok).length, checks }; }
    const reg = CLIPSET12.ensurePresets ? CLIPSET12.ensurePresets() : { ok: true };
    row('Preset 159 đăng ký vào CASCADEUR.PRESETS', reg.ok, reg.ok ? 'EXTRA_PRESETS có sẵn' : (reg.missing || []).join('; '));
    const all = buildAll();
    row('Metadata đủ 12 clip võ hiệp', all.built === 12, all.built + '/12 clip');
    for (const it of all.items) {
      if (!it.ok) { row('Clip ' + it.clipId, false, (it.missing || []).join('; ')); continue; }
      const m = it.meta;
      if (m.combat) {
        const p = m.phases;
        const sumOk = p.startupFrames + p.activeFrames + p.recoveryFrames === m.frames;
        const hitOk = p.hitFrame >= p.activeStartFrame && p.hitFrame <= p.activeEndFrame;
        row('Combat ' + m.clipName + ' — startup/active/recovery',
          sumOk && hitOk && p.activeFrames >= 1,
          'startup ' + p.startupFrames + 'f · active ' + p.activeFrames + 'f · recovery ' + p.recoveryFrames + 'f · hit f' + p.hitFrame + ' · tổng ' + m.frames + 'f',
          'rootXZ ' + m.rootMotion.travelXZMm + ' mm · cung ' + m.hitbox.arcDeg + '° (' + m.hitbox.plane + ') · tầm kiếm ' + m.hitbox.weaponLengthMm + ' mm · cancel f' + m.combo.cancelWindow.startFrame + '–f' + m.combo.cancelWindow.endFrame + ' → ' + m.combo.next);
      } else {
        row('Clip ' + m.clipName + ' (không combat)', true, m.kind + ' · ' + m.frames + 'f · rootXZ ' + m.rootMotion.travelXZMm + ' mm', 'không có pha chiến đấu — đúng thiết kế');
      }
    }
    const sc = exportSidecars();
    row('Xuất JSON sidecar 12 clip', sc.ok && sc.count === 12, sc.ok ? sc.count + ' file .combatmeta.json' : (sc.missing || []).join('; '), 'FBX/GLB không chứa event — JSON đi kèm');
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { pass, fail, checks, built: all.built };
  }

  const HOOK_SPEC = [
    'COMBATMETA.buildMetadata(clipId) — schema metadata đầy đủ 1 clip combat (đo từ keyframe def 159 + preset 98): startup/active/recovery, hitFrame, root motion, hitbox, weapon trail, events, combo next, cancel window, damage timing.',
    'COMBATMETA.buildAll() — metadata cả 12 clip võ hiệp (3 combat + 9 còn lại ghi rõ không combat).',
    'COMBATMETA.sampleClipDef(def, fps) — lấy mẫu track góc khớp từ định nghĩa key-pose (Euler + smoothstep, khớp easing buildClip).',
    'COMBATMETA.measureBuiltClip(sc, anim, def) — đo lại trên clip đã bake bằng POSE.sample (trình duyệt, cần rig).',
    'COMBATMETA.toSidecar(meta) / exportSidecars() — JSON sidecar <clip>.combatmeta.json; FBX/GLB xuất kèm JSON, KHÔNG nhét event vào FBX/GLB.',
    'COMBATMETA.selfCheck() — tự kiểm: đủ 12 clip, 3 clip combat có startup+active+recovery = tổng frame, hitFrame nằm trong active.',
  ];
  return { VERSION, SCHEMA_VERSION, FORMAT, FPS, PROCEDURAL_NOTE, ACTIVE_THRESHOLD,
    SAMPLE_JOINTS, WEAPON_JOINTS, COMBAT_IDS, COMBO_NEXT,
    sampleClipDef, resolveKeys, weaponVelocity, measurePhases, measureRootMotion, measureArc,
    buildMetadata, buildAll, measureBuiltClip,
    sidecarFilename, toSidecar, exportSidecars, fbxExportNote,
    selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.COMBATMETA = COMBATMETA;
