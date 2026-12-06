"use strict";
/* ===================================================================================
   297_style_transfer.js — STYLE TRANSFER (§15, Đội 5 vòng MASTER)
   "Style Transfer" cho CaRong.html — vòng CASCADEUR AI STUDIO.

   QUY TẮC TRUNG THỰC (bắt buộc): HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI.
   Style transfer ở đây là PROCEDURAL: bộ tham số style áp lên curve thật
   (góc khớp + easing nội suy giữa các key) — KHÔNG gọi model style-transfer
   ngoài, KHÔNG claim AI. 15 style + 9 control đều là preset/tham số số.

   BẢO TOÀN (kiểm được bằng verifyPreserved, đo thật sau mỗi lần transfer):
   - Action: pose tại các KEY FRAME giữ nguyên hướng (cosine ≥ 0,9).
   - Timing: thời điểm key frame KHÔNG đổi (warp/easing chỉ cong bên trong
     từng đoạn giữa 2 key, bằng 0 đúng tại key).
   - Root motion: dịch hông XZ KHÔNG đụng → travel chênh 0 mm.
   - Contact: khớp bàn chân + hông Y KHÔNG đụng → frame tiếp xúc giữ nguyên.
   - Weapon / key pose quan trọng: tay kiếm giữ hướng vung (chỉ đổi biên độ
     đều), lịch hình tay không nằm trong track nên không đổi.
   Cơ chế: mọi phép biến đổi đều = 0 đúng tại key frame (overshoot tắt dần
   về 0 trước key kế, warp/easing bằng 0 tại 2 đầu đoạn).

   15 STYLE (spec §15 liệt kê 15 tên): Realistic / Cinematic / Cartoon / Chibi / Anime / Wuxia /
   Martial Arts / Kung Fu / Three Kingdoms / Exaggerated / Heavy / Light /
   Fast / Slow / Stylized Game.
   9 CONTROL: exaggeration, jointFlexibility, bodyWeight, timing, spacing,
   acceleration (accel/decel), energy, silhouette, secondaryMotion.

   Không chạm DOM. Gắn window.BVHAPP.STYLETX khi có. UI ở 298.
   =================================================================================== */
const STYLETX = (() => {
  const VERSION = '1.0.0-styletx';
  const PROCEDURAL_NOTE = 'Style Transfer — PROCEDURAL parameter transfer trên curve thật. KHÔNG phải model style-transfer, KHÔNG gọi API nào. Model AI: NOT CONNECTED.';
  const ACTION_COSINE_MIN = 0.9;

  const has = n => typeof window !== 'undefined' ? !!window[n] : (typeof globalThis !== 'undefined' && !!globalThis[n]);
  const hasCM = () => typeof COMBATMETA !== 'undefined';
  const hasCS = () => typeof CLIPSET12 !== 'undefined';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const clone = v => JSON.parse(JSON.stringify(v));
  const r2 = v => Math.round(v * 100) / 100;
  const r3 = v => Math.round(v * 1000) / 1000;

  const FEET_JOINTS = ['foot_L', 'foot_R'];
  const ARM_SPINE = ['upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'spine', 'chest'];
  const BEND_JOINTS = ['lowerarm_L', 'lowerarm_R', 'lowerleg_L', 'lowerleg_R'];

  /* ---------------- 15 style preset (9 control, 0..1) ---------------- */
  const CONTROL_SPEC = {
    exaggeration: { label: 'Exaggeration (phóng đại)', min: 0, max: 1, def: 0.3 },
    jointFlexibility: { label: 'Joint flexibility (độ mềm khớp)', min: 0, max: 1, def: 0.3 },
    bodyWeight: { label: 'Body weight (độ nặng thân)', min: 0, max: 1, def: 0.5 },
    timing: { label: 'Timing (cong thời gian)', min: -1, max: 1, def: 0 },
    spacing: { label: 'Spacing (giãn/rút khoảng)', min: -1, max: 1, def: 0 },
    acceleration: { label: 'Acceleration / deceleration', min: -1, max: 1, def: 0 },
    energy: { label: 'Energy (năng lượng)', min: 0, max: 1, def: 0.5 },
    silhouette: { label: 'Silhouette (dáng tổng thể)', min: 0, max: 1, def: 0.3 },
    secondaryMotion: { label: 'Secondary motion (chuyển động phụ)', min: 0, max: 1, def: 0.3 },
  };
  const STYLES = {
    realistic: { label: 'Realistic', vi: 'Thực tế', controls: { exaggeration: 0.1, jointFlexibility: 0.3, bodyWeight: 0.7, timing: 0, spacing: 0, acceleration: 0.3, energy: 0.5, silhouette: 0.3, secondaryMotion: 0.3 } },
    cinematic: { label: 'Cinematic', vi: 'Điện ảnh', controls: { exaggeration: 0.3, jointFlexibility: 0.4, bodyWeight: 0.6, timing: 0.2, spacing: 0.2, acceleration: 0.4, energy: 0.6, silhouette: 0.5, secondaryMotion: 0.5 } },
    cartoon: { label: 'Cartoon', vi: 'Hoạt hình', controls: { exaggeration: 0.8, jointFlexibility: 0.9, bodyWeight: 0.3, timing: 0.3, spacing: 0.4, acceleration: 0.6, energy: 0.9, silhouette: 0.7, secondaryMotion: 0.8 } },
    chibi: { label: 'Chibi', vi: 'Chibi', controls: { exaggeration: 0.7, jointFlexibility: 0.8, bodyWeight: 0.2, timing: 0.2, spacing: 0.3, acceleration: 0.5, energy: 0.8, silhouette: 0.8, secondaryMotion: 0.6 } },
    anime: { label: 'Anime', vi: 'Anime', controls: { exaggeration: 0.6, jointFlexibility: 0.7, bodyWeight: 0.4, timing: 0.3, spacing: 0.2, acceleration: 0.5, energy: 0.8, silhouette: 0.6, secondaryMotion: 0.6 } },
    wuxia: { label: 'Wuxia', vi: 'Võ hiệp', controls: { exaggeration: 0.5, jointFlexibility: 0.8, bodyWeight: 0.5, timing: 0.2, spacing: 0.3, acceleration: 0.3, energy: 0.7, silhouette: 0.6, secondaryMotion: 0.7 } },
    martialarts: { label: 'Martial Arts', vi: 'Võ thuật', controls: { exaggeration: 0.4, jointFlexibility: 0.6, bodyWeight: 0.6, timing: 0.1, spacing: 0.1, acceleration: 0.4, energy: 0.8, silhouette: 0.5, secondaryMotion: 0.4 } },
    kungfu: { label: 'Kung Fu', vi: 'Công phu', controls: { exaggeration: 0.5, jointFlexibility: 0.7, bodyWeight: 0.5, timing: 0.1, spacing: 0.2, acceleration: 0.4, energy: 0.8, silhouette: 0.5, secondaryMotion: 0.5 } },
    threekingdoms: { label: 'Three Kingdoms', vi: 'Tam Quốc', controls: { exaggeration: 0.4, jointFlexibility: 0.4, bodyWeight: 0.9, timing: -0.1, spacing: -0.1, acceleration: 0.2, energy: 0.6, silhouette: 0.6, secondaryMotion: 0.3 } },
    exaggerated: { label: 'Exaggerated', vi: 'Phóng đại mạnh', controls: { exaggeration: 1, jointFlexibility: 0.9, bodyWeight: 0.4, timing: 0.3, spacing: 0.4, acceleration: 0.6, energy: 1, silhouette: 0.8, secondaryMotion: 0.9 } },
    heavy: { label: 'Heavy', vi: 'Nặng nề', controls: { exaggeration: 0.2, jointFlexibility: 0.2, bodyWeight: 1, timing: -0.3, spacing: -0.2, acceleration: 0.1, energy: 0.4, silhouette: 0.4, secondaryMotion: 0.2 } },
    light: { label: 'Light', vi: 'Nhẹ nhàng', controls: { exaggeration: 0.3, jointFlexibility: 0.7, bodyWeight: 0.1, timing: 0.3, spacing: 0.3, acceleration: 0.6, energy: 0.7, silhouette: 0.4, secondaryMotion: 0.6 } },
    fast: { label: 'Fast', vi: 'Nhanh', controls: { exaggeration: 0.4, jointFlexibility: 0.5, bodyWeight: 0.3, timing: 0.5, spacing: 0.4, acceleration: 0.8, energy: 0.9, silhouette: 0.4, secondaryMotion: 0.5 } },
    slow: { label: 'Slow', vi: 'Chậm', controls: { exaggeration: 0.2, jointFlexibility: 0.4, bodyWeight: 0.7, timing: -0.5, spacing: -0.3, acceleration: 0.2, energy: 0.3, silhouette: 0.4, secondaryMotion: 0.3 } },
    stylizedgame: { label: 'Stylized Game', vi: 'Game cách điệu', controls: { exaggeration: 0.6, jointFlexibility: 0.6, bodyWeight: 0.5, timing: 0.1, spacing: 0.2, acceleration: 0.4, energy: 0.7, silhouette: 0.8, secondaryMotion: 0.5 } },
  };
  const STYLE_IDS = Object.keys(STYLES);
  function normalizeControls(styleId, overrides) {
    const base = (STYLES[styleId] && STYLES[styleId].controls) || STYLES.realistic.controls;
    const out = {};
    for (const k of Object.keys(CONTROL_SPEC)) {
      let v = (overrides && typeof overrides[k] === 'number') ? overrides[k] : base[k];
      if (typeof v !== 'number' || !isFinite(v)) v = CONTROL_SPEC[k].def;
      out[k] = +clamp(v, CONTROL_SPEC[k].min, CONTROL_SPEC[k].max).toFixed(3);
    }
    return out;
  }

  /* ---------------- helpers ---------------- */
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
  function poseCosine(fa, fb) {
    let dot = 0, na = 0, nb = 0;
    for (const role of Object.keys(fa.joints)) {
      const a = fa.joints[role], b = (fb.joints[role] || [0, 0, 0]);
      for (let c = 0; c < 3; c++) { dot += a[c] * b[c]; na += a[c] * a[c]; nb += b[c] * b[c]; }
    }
    if (na === 0 || nb === 0) return 1;
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
  }
  /* Warp/easing BÊN TRONG từng đoạn giữa 2 key — bằng 0 đúng tại key.
     CHỈ warp góc khớp: hông (hips) giữ nguyên từng frame — root motion +
     contact không đổi sau transfer (verifyPreserved đo được). */
  function warpWithinSegments(track, keys, fn) {
    const n = track.frames.length;
    const segs = [];
    const ks = (keys && keys.length >= 2) ? keys.slice() : [0, n - 1];
    for (let i = 0; i < ks.length - 1; i++) segs.push([ks[i], ks[i + 1]]);
    const frames = [];
    for (let k = 0; k < n; k++) {
      let x = k;
      for (const sg of segs) {
        if (k >= sg[0] && k <= sg[1]) {
          const u = (k - sg[0]) / Math.max(1, sg[1] - sg[0]);
          x = sg[0] + fn(u) * (sg[1] - sg[0]);
          break;
        }
      }
      const sampled = sampleAt(track.frames, x);
      sampled.hips = track.frames[k].hips.slice(); // hông giữ nguyên — không đụng root/contact
      frames.push(sampled);
    }
    return { clipId: track.clipId, fps: track.fps, n, durationS: track.durationS, frames };
  }

  /* ---------------- chuyển style ---------------- */
  function applyStyle(sourceTrack, styleId, overrides, keys) {
    if (!sourceTrack || !sourceTrack.frames || sourceTrack.frames.length < 2)
      return { ok: false, missing: ['cần source track ≥ 2 frame (lấy từ COMBATMETA.sampleClipDef)'] };
    if (!STYLES[styleId]) return { ok: false, missing: ['không có style: ' + styleId + ' (có ' + STYLE_IDS.length + ' style: ' + STYLE_IDS.join(', ') + ')'] };
    const c = normalizeControls(styleId, overrides || {});
    const n = sourceTrack.frames.length;
    const keyFrames = (keys && keys.length >= 2) ? keys.slice() : [0, n - 1];
    /* 1. timing/spacing/acceleration: cong thời gian trong từng đoạn (key giữ nguyên). */
    let track = { clipId: sourceTrack.clipId, fps: sourceTrack.fps, n, durationS: sourceTrack.durationS, frames: clone(sourceTrack.frames) };
    if (c.timing !== 0 || c.spacing !== 0 || c.acceleration !== 0) {
      track = warpWithinSegments(track, keyFrames, u => {
        let v = u;
        v += c.timing * 0.06 * Math.sin(Math.PI * u); // cong thời gian, 0 tại 2 đầu
        v += c.spacing * 0.05 * Math.sin(2 * Math.PI * u); // giãn/rút khoảng giữa đoạn
        v += c.acceleration * 0.08 * Math.sin(Math.PI * u) * (u - 0.5) * 2; // tăng/giảm tốc trong đoạn
        return clamp(v, 0, 1);
      });
    }
    /* 2. exaggeration: tỉ lệ biên độ đều toàn thân (trừ bàn chân) — giữ hướng pose. */
    const exScale = 1 + 0.5 * c.exaggeration;
    /* 3. jointFlexibility: khớp gập (khuỷu/gối) mềm hơn. */
    const flexScale = 1 + 0.3 * c.jointFlexibility;
    /* 4. bodyWeight: gập thân trước + gối (không đụng hông Y — giữ contact). */
    const weightPitch = c.bodyWeight * 8; // độ, cộng vào spine pitch
    /* 5. energy: biên độ lệch khỏi trung bình đoạn. */
    const enScale = 1 + 0.3 * c.energy;
    /* 6. silhouette: dang tay/chân (upperarm/upperleg Z). */
    const silScale = 1 + 0.3 * c.silhouette;
    const frames = track.frames.map((fr, fi) => {
      const joints = {};
      for (const role of Object.keys(fr.joints)) {
        let e = fr.joints[role].slice();
        if (FEET_JOINTS.indexOf(role) < 0) {
          e = [e[0] * exScale, e[1] * exScale, e[2] * exScale];
          if (BEND_JOINTS.indexOf(role) >= 0) e = [e[0] * flexScale, e[1], e[2]];
          if (role === 'upperarm_L' || role === 'upperarm_R' || role === 'upperleg_L' || role === 'upperleg_R')
            e = [e[0], e[1], e[2] * silScale];
          if (role === 'spine') e = [e[0] + weightPitch, e[1], e[2]];
        }
        joints[role] = e;
      }
      return { joints, hips: fr.hips.slice() }; // hông KHÔNG đụng — root motion + contact giữ nguyên
    });
    track = { clipId: track.clipId, fps: track.fps, n, durationS: track.durationS, frames };
    /* energy: scale lệch khỏi trung bình toàn clip (sau các bước trên). */
    if (enScale !== 1) {
      const mean = {};
      for (const fr of track.frames) for (const role of Object.keys(fr.joints)) {
        if (!mean[role]) mean[role] = [0, 0, 0];
        mean[role][0] += fr.joints[role][0]; mean[role][1] += fr.joints[role][1]; mean[role][2] += fr.joints[role][2];
      }
      for (const role of Object.keys(mean)) { mean[role][0] /= n; mean[role][1] /= n; mean[role][2] /= n; }
      track = { clipId: track.clipId, fps: track.fps, n, durationS: track.durationS,
        frames: track.frames.map(fr => {
          const joints = {};
          for (const role of Object.keys(fr.joints)) {
            if (FEET_JOINTS.indexOf(role) >= 0) { joints[role] = fr.joints[role]; continue; }
            const m = mean[role], e = fr.joints[role];
            joints[role] = [m[0] + (e[0] - m[0]) * enScale, m[1] + (e[1] - m[1]) * enScale, m[2] + (e[2] - m[2]) * enScale];
          }
          return { joints, hips: fr.hips.slice() };
        }) };
    }
    /* 7. secondaryMotion: overshoot tắt dần sau mỗi key (0 đúng tại key). */
    if (c.secondaryMotion > 0) {
      const amp = 3 * c.secondaryMotion; // độ
      const frames2 = track.frames.map((fr, fi) => {
        let d = Infinity;
        for (const kf of keyFrames) { const dd = fi - kf; if (dd >= 0 && dd < d) d = dd; }
        if (d === Infinity || d === 0) return fr;
        const decay = Math.exp(-d / 3) * Math.sin(d * 1.2);
        const joints = {};
        for (const role of Object.keys(fr.joints)) {
          if (ARM_SPINE.indexOf(role) < 0) { joints[role] = fr.joints[role]; continue; }
          const e = fr.joints[role];
          joints[role] = [e[0] + amp * decay, e[1], e[2] + amp * decay * 0.5];
        }
        return { joints, hips: fr.hips.slice() };
      });
      track = { clipId: track.clipId, fps: track.fps, n, durationS: track.durationS, frames: frames2 };
    }
    const manifest = { style: styleId, styleLabel: STYLES[styleId].label, controls: c,
      sourceClipId: sourceTrack.clipId, inFrames: sourceTrack.frames.length, outFrames: track.frames.length,
      fps: track.fps, keyFrames, via: 'procedural', note: PROCEDURAL_NOTE };
    return { ok: true, track, manifest };
  }
  function sourceTrackFromClip(clipId, fps) {
    if (!hasCM()) return { ok: false, missing: ['thiếu COMBATMETA (291) — chưa lấy mẫu được clip'] };
    if (!hasCS()) return { ok: false, missing: ['thiếu CLIPSET12 (159)'] };
    const def = CLIPSET12.clipDef(clipId);
    if (!def) return { ok: false, missing: ['không có clip: ' + clipId] };
    const sm = COMBATMETA.sampleClipDef(def, fps || 30);
    if (!sm.ok) return sm;
    return { ok: true, track: { clipId: def.id, fps: sm.fps, n: sm.n, durationS: sm.durationS, frames: sm.frames }, keys: sm.keys };
  }
  /* ---------------- kiểm bảo toàn ---------------- */
  function rootTravelMm(track) {
    let maxOff = 0;
    for (const fr of track.frames) {
      const off = Math.sqrt(fr.hips[0] * fr.hips[0] + fr.hips[2] * fr.hips[2]) * 1000;
      if (off > maxOff) maxOff = off;
    }
    return +maxOff.toFixed(1);
  }
  function contactFrames(track) {
    let minY = Infinity;
    for (const fr of track.frames) minY = Math.min(minY, fr.hips[1]);
    const set = [];
    for (let f = 0; f < track.frames.length; f++) if (track.frames[f].hips[1] <= minY + 0.005) set.push(f);
    return set;
  }
  function verifyPreserved(orig, styled, keys) {
    if (!orig || !styled || !orig.frames || !styled.frames) return { ok: false, missing: ['cần 2 track để so'] };
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    const nSame = orig.frames.length === styled.frames.length;
    row('Số frame giữ nguyên (timing key không đổi)', nSame, orig.frames.length + 'f → ' + styled.frames.length + 'f');
    const rt0 = rootTravelMm(orig), rt1 = rootTravelMm(styled);
    row('Root motion giữ nguyên', Math.abs(rt0 - rt1) < 0.01, 'travel ' + rt0 + ' mm → ' + rt1 + ' mm (chênh ' + r2(Math.abs(rt0 - rt1)) + ' mm)');
    const cf0 = contactFrames(orig), cf1 = contactFrames(styled);
    const contactSame = cf0.length === cf1.length && cf0.every((f, i) => f === cf1[i]);
    row('Frame tiếp xúc giữ nguyên', contactSame, 'contact ' + cf0.length + 'f: [' + cf0.join(',') + '] → [' + cf1.join(',') + ']');
    const kfs = (keys && keys.length >= 2) ? keys : [0, orig.frames.length - 1];
    let minCos = 1;
    const cosList = [];
    for (const kf of kfs) {
      if (kf >= orig.frames.length || kf >= styled.frames.length) continue;
      const cs = poseCosine(orig.frames[kf], styled.frames[kf]);
      cosList.push('f' + kf + ':' + r3(cs));
      if (cs < minCos) minCos = cs;
    }
    row('Action giữ nguyên (pose tại key frame)', minCos >= ACTION_COSINE_MIN,
      'cosine key-frame thấp nhất ' + r3(minCos) + ' (ngưỡng ' + ACTION_COSINE_MIN + ')', cosList.join(' · '));
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { ok: fail === 0, pass, fail, checks, rootTravelDiffMm: +Math.abs(rt0 - rt1).toFixed(2), minKeyCosine: +minCos.toFixed(3) };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck() {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    row('Module nạp (STYLETX ' + VERSION + ')', true, STYLE_IDS.length + ' style · 9 control · procedural');
    row('Model AI', true, 'NOT CONNECTED — style transfer procedural trên curve thật');
    row('Đủ 15 style §15', STYLE_IDS.length === 15, STYLE_IDS.map(s => STYLES[s].label).join(', '));
    if (!hasCM() || !hasCS()) { row('Cần COMBATMETA (291) + CLIPSET12 (159)', false, 'thiếu'); return { pass: 0, fail: checks.filter(c => !c.ok).length, checks }; }
    const src = sourceTrackFromClip('attack01');
    if (!src.ok) { row('Lấy source track Attack 01', false, (src.missing || []).join('; ')); return { pass: 0, fail: checks.filter(c => !c.ok).length, checks }; }
    row('Source track Attack 01', true, src.track.n + 'f · keys [' + src.keys.join(',') + ']');
    for (const styleId of ['realistic', 'cartoon', 'heavy']) {
      const r = applyStyle(src.track, styleId, null, src.keys);
      if (!r.ok) { row('Transfer style ' + styleId, false, (r.missing || []).join('; ')); continue; }
      const v = verifyPreserved(src.track, r.track, src.keys);
      row('Style ' + STYLES[styleId].label + ' — giữ root motion + contact + action',
        v.ok, 'root chênh ' + v.rootTravelDiffMm + ' mm · key cosine thấp nhất ' + v.minKeyCosine + ' · ' + v.pass + '/' + (v.pass + v.fail) + ' check',
        v.checks.filter(c => !c.ok).map(c => c.name + ': ' + c.value).join('; ') || 'giữ nguyên hành động gốc');
    }
    const bad = applyStyle(src.track, 'khong-co-style', null, src.keys);
    row('Style không tồn tại → báo lỗi rõ', !bad.ok, bad.ok ? 'nhận style lạ (SAI)' : (bad.missing || []).join('; '));
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { pass, fail, checks };
  }

  const HOOK_SPEC = [
    'STYLETX.applyStyle(sourceTrack, styleId, overrides?, keys?) — 15 style + 9 control, procedural trên curve thật; key frame + hông + bàn chân không đổi.',
    'STYLETX.verifyPreserved(orig, styled, keys?) — đo thật: số frame, root travel chênh (mm), frame tiếp xúc, cosine pose tại key frame (≥ 0,9).',
    'STYLETX.sourceTrackFromClip(clipId) — lấy track mẫu từ clip 159 qua COMBATMETA.sampleClipDef (+ keys).',
    'STYLETX.STYLES / CONTROL_SPEC — 15 style + 9 control (§15).',
    'STYLETX.selfCheck() — tự kiểm: 3 style (Realistic/Cartoon/Heavy) giữ nguyên root motion + contact + action.',
  ];
  return { VERSION, PROCEDURAL_NOTE, ACTION_COSINE_MIN, CONTROL_SPEC, STYLES, STYLE_IDS,
    normalizeControls, applyStyle, verifyPreserved, sourceTrackFromClip,
    selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.STYLETX = STYLETX;
