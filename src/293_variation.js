"use strict";
/* ===================================================================================
   293_variation.js — VARIATION GENERATOR (§14, Đội 5 vòng MASTER)
   "Variation Generator" cho CaRong.html — vòng CASCADEUR AI STUDIO.

   QUY TẮC TRUNG THỰC (bắt buộc): HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI.
   Mọi biến thể đều là PROCEDURAL parameter variation trên clip thật (track góc
   khớp lấy mẫu từ định nghĩa key-pose 159 qua COMBATMETA.sampleClipDef, hoặc
   track bất kỳ đưa vào) — KHÔNG sinh motion bằng model, KHÔNG dữ liệu giả.

   TÁI TẠO ĐƯỢC (yêu cầu §14): MỖI variation có seed + model version + prompt +
   thông số + kết quả riêng. reproduce(manifest, source) chạy lại đúng seed +
   params sẽ cho ra track giống hệt lần 1 (so bằng outputHash FNV-1a trên
   track đã làm tròn) — kiểm chứng trong selfCheck + harness Node.
   Mọi phép biến đổi đều là hàm thuần, xác định (không Date, không Math.random);
   seed chỉ đi qua mulberry32.

   12 CHIỀU BIẾN THỂ (§14): speed, timing, pose, style, height, intensity,
   attack, combo, direction, root motion, loop, character proportion.
   - speed: đổi số frame (retime, nội suy tuyến tính góc khớp).
   - timing: cong thời gian quanh giữa clip (key đầu/cuối giữ nguyên).
   - pose: lệch góc khớp theo seed (trừ khớp bàn chân — giữ contact).
   - style: preset tên → bộ tham số (không phải model style).
   - height: tỉ lệ độ cao hông Y. intensity: tỉ lệ biên độ góc toàn thân.
   - attack: tỉ lệ biên độ tay kiếm. combo: nối chuỗi clip combat (crossfade 8f).
   - direction: xoay hướng di chuyển hông XZ + yaw thân.
   - root motion: tỉ lệ dịch hông XZ (0 = đứng tại chỗ).
   - loop: blend cuối clip về đầu clip để lặp được.
   - proportion: tỉ lệ tay/chân (proxy: biên độ góc tay ↑, chân ↓).
   Batch: 5 / 10 / 20 / 50 / 100 — seed riêng từng biến thể, suy ra từ baseSeed.

   Không chạm DOM. Gắn window.BVHAPP.VARIATION khi có. UI ở 294.
   =================================================================================== */
const VARIATION = (() => {
  const VERSION = '1.0.0-variation';
  const MODEL_VERSION = 'procedural-1.0';
  const PROCEDURAL_NOTE = 'Variation — PROCEDURAL parameter variation trên clip thật. KHÔNG phải AI model thật, KHÔNG gọi API nào. Model AI: NOT CONNECTED.';
  const BATCH_SIZES = [5, 10, 20, 50, 100];
  const LOOP_BLEND_FRAMES = 8;

  const has = n => typeof window !== 'undefined' ? !!window[n] : (typeof globalThis !== 'undefined' && !!globalThis[n]);
  const hasCM = () => typeof COMBATMETA !== 'undefined';
  const hasCS = () => typeof CLIPSET12 !== 'undefined';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const clone = v => JSON.parse(JSON.stringify(v));
  const r2 = v => Math.round(v * 100) / 100;

  /* ---------------- seed + hash (xác định) ---------------- */
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return ('0000000' + (h >>> 0).toString(16)).slice(-8);
  }
  function seedHash(seed) { return parseInt(fnv1a(String(seed)), 16) >>> 0; }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function outputHash(track) {
    const parts = [];
    for (const fr of track.frames) {
      for (const role of Object.keys(fr.joints).sort()) {
        const e = fr.joints[role];
        parts.push(role + ':' + r2(e[0]) + ',' + r2(e[1]) + ',' + r2(e[2]));
      }
      parts.push('hips:' + r2(fr.hips[0]) + ',' + r2(fr.hips[1]) + ',' + r2(fr.hips[2]));
    }
    return fnv1a(parts.join('|'));
  }

  /* ---------------- đặc tả tham số ---------------- */
  const PARAM_SPEC = {
    speed: { label: 'Tốc độ', min: 0.5, max: 2, def: 1, unit: '×' },
    timing: { label: 'Timing (cong thời gian)', min: -1, max: 1, def: 0, unit: '' },
    pose: { label: 'Pose (lệch góc theo seed)', min: 0, max: 1, def: 0, unit: '' },
    style: { label: 'Style preset', min: 0, max: 0, def: 'none', unit: '' },
    height: { label: 'Chiều cao hông', min: -1, max: 1, def: 0, unit: '' },
    intensity: { label: 'Cường độ (biên độ góc)', min: -1, max: 1, def: 0, unit: '' },
    attack: { label: 'Đòn đánh (biên độ tay kiếm)', min: -1, max: 1, def: 0, unit: '' },
    combo: { label: 'Combo (số clip nối)', min: 1, max: 3, def: 1, unit: '' },
    direction: { label: 'Hướng (độ)', min: -180, max: 180, def: 0, unit: '°' },
    rootMotion: { label: 'Root motion', min: 0, max: 2, def: 1, unit: '×' },
    loop: { label: 'Loop (blend cuối→đầu)', min: 0, max: 1, def: 0, unit: '' },
    proportion: { label: 'Tỉ lệ tay/chân', min: -1, max: 1, def: 0, unit: '' },
  };
  /* Style preset = bộ tham số đặt trước (tên gọi, không phải model). */
  const STYLE_PRESETS = {
    none: { label: 'Không đổi', params: {} },
    heavy: { label: 'Nặng (chậm + mạnh)', params: { speed: 0.85, intensity: 0.4, height: -0.3 } },
    light: { label: 'Nhẹ (nhanh + mềm)', params: { speed: 1.15, intensity: -0.3, height: 0.2 } },
    fast: { label: 'Nhanh', params: { speed: 1.4 } },
    slow: { label: 'Chậm', params: { speed: 0.7 } },
    big: { label: 'Biên độ lớn', params: { intensity: 0.6, attack: 0.5 } },
    small: { label: 'Biên độ nhỏ', params: { intensity: -0.5, attack: -0.4 } },
  };
  function normalizeParams(p) {
    p = p || {};
    const out = {};
    for (const k of Object.keys(PARAM_SPEC)) {
      const spec = PARAM_SPEC[k];
      let v = p[k];
      if (k === 'style') { v = (typeof v === 'string' && STYLE_PRESETS[v]) ? v : 'none'; out[k] = v; continue; }
      if (typeof v !== 'number' || !isFinite(v)) v = spec.def;
      out[k] = +clamp(v, spec.min, spec.max).toFixed(3);
    }
    /* style preset đè tham số tương ứng (ghi rõ trong manifest). */
    if (out.style !== 'none') {
      const sp = STYLE_PRESETS[out.style].params;
      for (const k of Object.keys(sp)) out[k] = +clamp(sp[k], PARAM_SPEC[k].min, PARAM_SPEC[k].max).toFixed(3);
    }
    out.loop = out.loop >= 0.5 ? 1 : 0;
    out.combo = Math.round(out.combo);
    return out;
  }

  /* ---------------- các phép biến đổi (hàm thuần) ---------------- */
  const FEET_JOINTS = ['foot_L', 'foot_R'];
  const ARM_JOINTS = ['upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R'];
  const LEG_JOINTS = ['upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R'];
  const WEAPON_JOINTS = ['upperarm_R', 'lowerarm_R'];
  function lerpFrame(fa, fb, t) {
    const joints = {};
    const roles = {};
    for (const r of Object.keys(fa.joints)) roles[r] = 1;
    for (const r of Object.keys(fb.joints)) roles[r] = 1;
    for (const role of Object.keys(roles)) {
      const a = fa.joints[role] || [0, 0, 0], b = fb.joints[role] || [0, 0, 0];
      joints[role] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
    return { joints, hips: [fa.hips[0] + (fb.hips[0] - fa.hips[0]) * t, fa.hips[1] + (fb.hips[1] - fa.hips[1]) * t, fa.hips[2] + (fb.hips[2] - fa.hips[2]) * t] };
  }
  function sampleAt(frames, x) {
    const n = frames.length;
    if (x <= 0) return clone(frames[0]);
    if (x >= n - 1) return clone(frames[n - 1]);
    const i = Math.floor(x), t = x - i;
    return lerpFrame(frames[i], frames[Math.min(i + 1, n - 1)], t);
  }
  function applySpeed(track, speed) {
    if (speed === 1) return track;
    const n2 = Math.max(2, Math.round(track.frames.length / speed));
    const frames = [];
    for (let k = 0; k < n2; k++) frames.push(sampleAt(track.frames, k * (track.frames.length - 1) / (n2 - 1)));
    return { clipId: track.clipId, fps: track.fps, n: n2, durationS: +(n2 - 1) / track.fps, frames };
  }
  function applyTiming(track, timing) {
    if (timing === 0) return track;
    const n = track.frames.length, frames = [];
    for (let k = 0; k < n; k++) {
      const u = k / (n - 1);
      const bump = Math.sin(Math.PI * u); // 0 ở 2 đầu, cực đại giữa clip
      const x = clamp(k + timing * 2 * bump, 0, n - 1);
      frames.push(sampleAt(track.frames, x));
    }
    return { clipId: track.clipId, fps: track.fps, n, durationS: track.durationS, frames };
  }
  function applyAngles(track, fn) {
    const frames = track.frames.map(fr => {
      const joints = {};
      for (const role of Object.keys(fr.joints)) joints[role] = fn(role, fr.joints[role]);
      return { joints, hips: fr.hips.slice() };
    });
    return { clipId: track.clipId, fps: track.fps, n: track.n, durationS: track.durationS, frames };
  }
  function applyLoop(track) {
    const n = track.frames.length, m = Math.min(LOOP_BLEND_FRAMES, Math.floor(n / 3));
    const frames = clone(track.frames);
    for (let k = 0; k < m; k++) {
      const t = (k + 1) / (m + 1); // blend cuối → đầu
      frames[n - m + k] = lerpFrame(frames[n - m + k], frames[0], t);
    }
    frames[n - 1] = clone(frames[0]);
    let maxDiff = 0;
    for (const role of Object.keys(frames[0].joints)) {
      const a = frames[0].joints[role], b = frames[n - 1].joints[role];
      maxDiff = Math.max(maxDiff, Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    }
    return { track: { clipId: track.clipId, fps: track.fps, n, durationS: track.durationS, frames }, loopErrorDeg: +maxDiff.toFixed(2) };
  }
  function crossfadeTracks(a, b, fade) {
    const n = a.frames.length + b.frames.length - fade;
    const frames = [];
    for (let k = 0; k < n; k++) {
      if (k < a.frames.length - fade) frames.push(clone(a.frames[k]));
      else if (k >= a.frames.length) frames.push(clone(b.frames[k - a.frames.length + fade]));
      else {
        const t = (k - (a.frames.length - fade)) / fade;
        const s = t * t * (3 - 2 * t);
        frames.push(lerpFrame(a.frames[k], b.frames[k - a.frames.length + fade], s));
      }
    }
    return { clipId: a.clipId + '_x_' + b.clipId, fps: a.fps, n, durationS: +(n - 1) / a.fps, frames };
  }

  /* ---------------- sinh 1 biến thể ---------------- */
  function generate(sourceTrack, params, seed, prompt) {
    if (!sourceTrack || !sourceTrack.frames || sourceTrack.frames.length < 2)
      return { ok: false, missing: ['cần source track ≥ 2 frame (lấy từ COMBATMETA.sampleClipDef hoặc clip thật)'] };
    seed = String(seed == null ? 'seed-1' : seed);
    const p = normalizeParams(params || {});
    const rng = mulberry32(seedHash(seed));
    let track = { clipId: sourceTrack.clipId, fps: sourceTrack.fps, n: sourceTrack.n, durationS: sourceTrack.durationS, frames: clone(sourceTrack.frames) };
    /* pose: lệch góc theo seed — mỗi khớp 1 độ lệch cố định suốt clip (±6° × pose). */
    if (p.pose > 0) {
      const off = {};
      for (const role of Object.keys(track.frames[0].joints)) {
        if (FEET_JOINTS.indexOf(role) >= 0) { off[role] = [0, 0, 0]; continue; }
        off[role] = [(rng() * 2 - 1) * 6 * p.pose, (rng() * 2 - 1) * 6 * p.pose, (rng() * 2 - 1) * 6 * p.pose];
      }
      track = applyAngles(track, (role, e) => [e[0] + off[role][0], e[1] + off[role][1], e[2] + off[role][2]]);
    }
    /* intensity + attack + proportion: tỉ lệ biên độ góc. */
    const iScale = 1 + 0.2 * p.intensity, aScale = 1 + 0.3 * p.attack;
    const armScale = 1 + 0.1 * p.proportion, legScale = 1 - 0.1 * p.proportion;
    if (iScale !== 1 || aScale !== 1 || armScale !== 1 || legScale !== 1) {
      track = applyAngles(track, (role, e) => {
        let s = iScale;
        if (WEAPON_JOINTS.indexOf(role) >= 0) s *= aScale;
        if (ARM_JOINTS.indexOf(role) >= 0) s *= armScale;
        if (LEG_JOINTS.indexOf(role) >= 0) s *= legScale;
        return [e[0] * s, e[1] * s, e[2] * s];
      });
    }
    /* height + rootMotion + direction: hông. */
    const dirRad = p.direction * Math.PI / 180, cosD = Math.cos(dirRad), sinD = Math.sin(dirRad);
    track = {
      clipId: track.clipId, fps: track.fps, n: track.n, durationS: track.durationS,
      frames: track.frames.map(fr => {
        const hx = fr.hips[0] * p.rootMotion, hz = fr.hips[2] * p.rootMotion;
        return { joints: fr.joints, hips: [hx * cosD - hz * sinD, fr.hips[1] * (1 + 0.1 * p.height), hx * sinD + hz * cosD] };
      }),
    };
    /* direction: cộng yaw thân. */
    if (p.direction !== 0) {
      track = applyAngles(track, (role, e) => {
        if (role === 'spine' || role === 'chest') return [e[0], e[1] + p.direction * 0.5, e[2]];
        return e;
      });
    }
    track = applyTiming(track, p.timing);
    track = applySpeed(track, p.speed);
    /* combo: nối clip combat tiếp theo trong 12 clip (crossfade 8f). */
    let comboChain = [sourceTrack.clipId];
    if (p.combo > 1 && hasCM() && hasCS()) {
      const order = ['attack01', 'attack02', 'attack03'];
      let idx = order.indexOf(sourceTrack.clipId);
      for (let c = 1; c < p.combo && idx >= 0 && idx + 1 < order.length; c++) {
        const nextDef = CLIPSET12.clipDef(order[idx + 1]);
        const sm = COMBATMETA.sampleClipDef(nextDef, track.fps);
        if (!sm.ok) break;
        track = crossfadeTracks(track, { clipId: order[idx + 1], fps: track.fps, n: sm.n, durationS: sm.durationS, frames: sm.frames }, LOOP_BLEND_FRAMES);
        comboChain.push(order[idx + 1]);
        idx++;
      }
    }
    let loopErrorDeg = null;
    if (p.loop === 1) { const lr = applyLoop(track); track = lr.track; loopErrorDeg = lr.loopErrorDeg; }
    const manifest = {
      seed, modelVersion: MODEL_VERSION, prompt: String(prompt == null ? '' : prompt),
      params: p, sourceClipId: sourceTrack.clipId, sourceFrames: sourceTrack.frames.length,
      outFrames: track.frames.length, fps: track.fps, comboChain,
      loopErrorDeg, outputHash: outputHash(track),
      via: 'procedural', note: PROCEDURAL_NOTE,
    };
    return { ok: true, track, manifest };
  }
  /* Tái tạo: chạy lại đúng seed + params + prompt → hash phải khớp lần 1. */
  function reproduce(manifest, sourceTrack) {
    if (!manifest || !manifest.seed) return { ok: false, missing: ['manifest thiếu seed'] };
    const r = generate(sourceTrack, manifest.params, manifest.seed, manifest.prompt);
    if (!r.ok) return r;
    return { ok: true, match: r.manifest.outputHash === manifest.outputHash,
      hash: r.manifest.outputHash, expectedHash: manifest.outputHash, track: r.track, manifest: r.manifest };
  }
  function batch(sourceTrack, count, baseSeed, prompt, paramRanges) {
    if (BATCH_SIZES.indexOf(count) < 0) return { ok: false, missing: ['batch chỉ nhận 5/10/20/50/100 (nhận ' + count + ')'] };
    baseSeed = String(baseSeed == null ? 'batch-1' : baseSeed);
    const rng = mulberry32(seedHash(baseSeed));
    const items = [];
    for (let i = 0; i < count; i++) {
      const params = {};
      const ranges = paramRanges || {};
      for (const k of Object.keys(PARAM_SPEC)) {
        if (k === 'style' || k === 'combo' || k === 'loop') continue;
        const rg = ranges[k] || [PARAM_SPEC[k].min, PARAM_SPEC[k].max];
        params[k] = +(rg[0] + rng() * (rg[1] - rg[0])).toFixed(3);
      }
      if (ranges.style) params.style = ranges.style[Math.floor(rng() * ranges.style.length)];
      if (ranges.combo) params.combo = ranges.combo[Math.floor(rng() * ranges.combo.length)];
      if (ranges.loop) params.loop = ranges.loop[Math.floor(rng() * ranges.loop.length)];
      const r = generate(sourceTrack, params, baseSeed + ':' + i, prompt);
      if (!r.ok) return r;
      items.push({ index: i, seed: baseSeed + ':' + i, manifest: r.manifest, track: r.track });
    }
    const hashes = items.map(it => it.manifest.outputHash);
    const distinct = new Set(hashes).size;
    return { ok: true, count, baseSeed, distinctHashes: distinct, items,
      note: distinct === count ? 'đủ ' + count + ' biến thể khác nhau' : 'CẢNH BÁO: chỉ ' + distinct + '/' + count + ' hash khác nhau — tham số trùng' };
  }
  function sourceTrackFromClip(clipId, fps) {
    if (!hasCM()) return { ok: false, missing: ['thiếu COMBATMETA (291) — chưa lấy mẫu được clip'] };
    if (!hasCS()) return { ok: false, missing: ['thiếu CLIPSET12 (159)'] };
    const def = CLIPSET12.clipDef(clipId);
    if (!def) return { ok: false, missing: ['không có clip: ' + clipId] };
    const sm = COMBATMETA.sampleClipDef(def, fps || 30);
    if (!sm.ok) return sm;
    return { ok: true, track: { clipId: def.id, fps: sm.fps, n: sm.n, durationS: sm.durationS, frames: sm.frames } };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck() {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    row('Module nạp (VARIATION ' + VERSION + ')', true, 'model ' + MODEL_VERSION + ' · procedural');
    row('Model AI', true, 'NOT CONNECTED — variation procedural trên clip thật');
    if (!hasCM() || !hasCS()) { row('Cần COMBATMETA (291) + CLIPSET12 (159)', false, 'thiếu'); return { pass: 0, fail: checks.filter(c => !c.ok).length, checks }; }
    const src = sourceTrackFromClip('attack01');
    if (!src.ok) { row('Lấy source track Attack 01', false, (src.missing || []).join('; ')); return { pass: 0, fail: checks.filter(c => !c.ok).length, checks }; }
    row('Source track Attack 01', true, src.track.n + 'f @ ' + src.track.fps + 'fps');
    const params = { speed: 1.2, timing: 0.4, pose: 0.5, intensity: 0.3, attack: 0.4, height: 0.2, direction: 30, rootMotion: 1, loop: 0, combo: 1, proportion: 0.2 };
    const g1 = generate(src.track, params, 'team5-seed-7', 'chém ngang nhanh hơn, mạnh hơn');
    row('Sinh biến thể (seed team5-seed-7)', g1.ok, g1.ok ? g1.manifest.outFrames + 'f · hash ' + g1.manifest.outputHash : (g1.missing || []).join('; '));
    if (g1.ok) {
      const rep = reproduce(g1.manifest, src.track);
      row('reproduce(seed) = kết quả lần 1', rep.ok && rep.match, rep.ok ? 'hash ' + rep.hash + (rep.match ? ' KHỚP' : ' KHÁC ' + rep.expectedHash) : (rep.missing || []).join('; '));
      const g2 = generate(src.track, params, 'team5-seed-8', 'chém ngang nhanh hơn, mạnh hơn');
      row('Seed khác → kết quả khác', g2.ok && g2.manifest.outputHash !== g1.manifest.outputHash, g2.ok ? 'hash ' + g2.manifest.outputHash : '—');
      const b = batch(src.track, 5, 'team5-batch', 'batch test 5');
      row('Batch 5 biến thể', b.ok && b.distinctHashes === 5, b.ok ? b.count + ' biến thể · ' + b.distinctHashes + ' hash khác nhau' : (b.missing || []).join('; '));
      const lp = generate(src.track, { loop: 1 }, 'team5-loop', 'loop test');
      row('Loop: cuối clip = đầu clip', lp.ok && lp.manifest.loopErrorDeg === 0, lp.ok ? 'loopError ' + lp.manifest.loopErrorDeg + '°' : '—');
      const cb = generate(src.track, { combo: 2 }, 'team5-combo', 'combo test');
      row('Combo 2: nối Attack 01 → Attack 02', cb.ok && cb.manifest.comboChain.length === 2, cb.ok ? cb.manifest.comboChain.join(' → ') + ' · ' + cb.manifest.outFrames + 'f' : (cb.missing || []).join('; '));
    }
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { pass, fail, checks };
  }

  const HOOK_SPEC = [
    'VARIATION.generate(sourceTrack, params, seed, prompt) — 12 chiều: speed/timing/pose/style/height/intensity/attack/combo/direction/rootMotion/loop/proportion; trả {track, manifest{seed, modelVersion, prompt, params, outputHash}}.',
    'VARIATION.reproduce(manifest, sourceTrack) — chạy lại đúng seed+params, so outputHash với lần 1 (phải khớp).',
    'VARIATION.batch(sourceTrack, count, baseSeed, prompt, paramRanges) — batch 5/10/20/50/100, seed riêng từng biến thể.',
    'VARIATION.sourceTrackFromClip(clipId) — lấy track mẫu từ clip 159 qua COMBATMETA.sampleClipDef.',
    'VARIATION.selfCheck() — tự kiểm: reproduce khớp hash, seed khác → hash khác, batch 5 đủ 5 hash, loop 0°, combo nối 2 clip.',
  ];
  return { VERSION, MODEL_VERSION, PROCEDURAL_NOTE, BATCH_SIZES, PARAM_SPEC, STYLE_PRESETS,
    fnv1a, seedHash, outputHash, normalizeParams, generate, reproduce, batch, sourceTrackFromClip,
    selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.VARIATION = VARIATION;
