"use strict";
/* ===================================================================================
   245_aigen_poseplus.js — AUTO POSE NÂNG CẤP (§6) + AUTO KEYFRAME (§7)
   + INBETWEENING (§8) cho vòng CASCADEUR AI ANIMATION GENERATOR (Đội 4).
   CHỈ GỌI API công khai của 149/150/151/152/153/154 — KHÔNG sửa các file đó.
   Mọi thứ ở đây = PROCEDURAL (key-pose → IK Fix B → nội suy), KHÔNG phải AI
   model thật, KHÔNG phải mocap, KHÔNG gọi API nào. Randomization luôn SEEDED
   (mulberry32 + FNV-1a) — cùng seed ra cùng pose, tái lập được; không dùng
   Math.random() cho pose/keyframe.
   Đơn vị: mét cho vị trí, độ cho góc, mm cho sai số hiển thị (như module 98).
   Motion Plan schema do Đội 2 định nghĩa (241_aigen_plan.js — CHƯA CÓ trong
   thư mục lúc viết module này, 2026-12-06): poseFromPlan() nhận plan dạng
   plain object theo đúng contract đã giao:
     plan = {id, prompt, source:'procedural', model:null, action, character,
       params:{duration, fps, speed, strength, style, loop, rootMotion, weapon},
       phases[], keyPoses[], joints{}, rootTrajectory, contacts[], timing{},
       transitions[], finalPose, validation{}}
   và chỉ đọc các trường đó — không yêu cầu module 241 phải nạp.
   Bug đã biết (KHÔNG sửa trong vòng này, dùng workaround):
   - 98 solveTwoBoneFixB sai 1.124,4 mm trên rig Blender → dùng
     AUTOPOSE.solveTwoBoneFixB2 (149) / solveLegsToFloor (149).
   - 98 applyHandForm bỏ sót út (key pinky vs little) → dùng
     AUTOPOSEFINGERS.applyForm (151).
   =================================================================================== */
const POSEPLUS = (() => {
  /* Các module khác nạp bằng <script> classic hoặc vm.runInContext đều tạo
     binding LEXICAL toàn cục (const AUTOPOSE = ...), KHÔNG nằm trên
     globalThis/window — vì vậy phải tham chiếu identifier TRỰC TIẾP
     (typeof X !== 'undefined'), giống cách 149 kiểm tra CASCADEUR. Chỉ
     fallback sang window.BVHAPP/globalThis khi identifier không có. */
  const has = n => typeof window !== 'undefined' ? !!window[n] : (typeof globalThis !== 'undefined' && !!globalThis[n]);
  const getG = n => (typeof window !== 'undefined' && window[n]) || (typeof globalThis !== 'undefined' ? globalThis[n] : undefined);
  const getM = () => (typeof M !== 'undefined' ? M : getG('M'));
  const getSK = () => (typeof SK !== 'undefined' ? SK : getG('SK'));
  const getPOSE = () => (typeof POSE !== 'undefined' ? POSE : getG('POSE'));
  const getCZ = () => (typeof CASCADEUR !== 'undefined' ? CASCADEUR : getG('CASCADEUR'));
  const getAP = () => (typeof AUTOPOSE !== 'undefined' ? AUTOPOSE : getG('AUTOPOSE'));
  const getFG = () => (typeof AUTOPOSEFINGERS !== 'undefined' ? AUTOPOSEFINGERS : getG('AUTOPOSEFINGERS'));
  const getPL = () => (typeof POSELIB !== 'undefined' ? POSELIB : getG('POSELIB'));
  const getAE2 = () => (typeof ANIMEDIT2 !== 'undefined' ? ANIMEDIT2 : getG('ANIMEDIT2'));
  const getTL = () => (typeof TIMELINE !== 'undefined' ? TIMELINE : getG('TIMELINE'));
  const getFL = () => (typeof FOOTLOCK !== 'undefined' ? FOOTLOCK : getG('FOOTLOCK'));
  const getCS12 = () => (typeof CLIPSET12 !== 'undefined' ? CLIPSET12 : getG('CLIPSET12'));
  const getAIGEN = () => (typeof AIGEN !== 'undefined' ? AIGEN : getG('AIGEN'));
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const VERSION = '1.0-poseplus-245';
  const PROCEDURAL_NOTE = 'PosePlus (procedural): biến thể pose / keyframe / inbetweening bằng bảng key-pose → IK Fix B → nội suy, seed tái lập được. KHÔNG phải AI model thật, KHÔNG phải mocap, KHÔNG gọi API nào.';
  const NO_AI_KEY_NOTE = 'Chưa có API key AI — user đã quyết không tạo Meta Model API key; 6 adapter AI thật đều ở trạng thái "chưa kết nối / chưa hỗ trợ".';

  /* ---------------- RNG có seed (tái lập được) ----------------
     mulberry32: PRNG 32-bit nhanh, chu kỳ dài. hashSeed: FNV-1a chuỗi → uint32.
     KHÔNG dùng Math.random() cho pose/keyframe — mọi random đều qua rng(seed). */
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str == null ? '' : str);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(seed) {
    let a = (typeof seed === 'number' ? seed : hashSeed(seed)) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rngRange = (rng, lo, hi) => lo + rng() * (hi - lo);

  /* ---------------- quat: log/exp (rotation-vector, |v| = góc/2 — cùng quy ước
     TIMELINE.qlog/qexp 103) — dùng cho Hermite/Bezier/Catmull-Rom trên quat. */
  function qlogV(q) {
    const s = Math.hypot(q[0], q[1], q[2]);
    if (s < 1e-9) return [0, 0, 0];
    const a = Math.acos(clamp(q[3], -1, 1)) / s;
    return [q[0] * a, q[1] * a, q[2] * a];
  }
  function qexpV(v) {
    const a = Math.hypot(v[0], v[1], v[2]);
    if (a < 1e-9) return [0, 0, 0, 1];
    const s = Math.sin(a) / a;
    return [v[0] * s, v[1] * s, v[2] * s, Math.cos(a)];
  }
  const v3add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const v3sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const v3scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const v3len = a => Math.hypot(a[0], a[1], a[2]);
  const v3lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  function hermiteV(p0, p1, m0, m1, u) { // Hermite cubic, m0/m1 đã nhân đoạn
    const u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    return [h00 * p0[0] + h10 * m0[0] + h01 * p1[0] + h11 * m1[0],
      h00 * p0[1] + h10 * m0[1] + h01 * p1[1] + h11 * m1[1],
      h00 * p0[2] + h10 * m0[2] + h01 * p1[2] + h11 * m1[2]];
  }
  function bezierV(p0, p1, c0, c1, u) {
    const w = 1 - u, w2 = w * w, u2 = u * u;
    return [w2 * w * p0[0] + 3 * w2 * u * c0[0] + 3 * w * u2 * c1[0] + u2 * u * p1[0],
      w2 * w * p0[1] + 3 * w2 * u * c0[1] + 3 * w * u2 * c1[1] + u2 * u * p1[1],
      w2 * w * p0[2] + 3 * w2 * u * c0[2] + 3 * w * u2 * c1[2] + u2 * u * p1[2]];
  }
  function catmullV(p0, p1, p2, p3, u) { // Catmull-Rom qua p1→p2, dùng p0/p3 làm tiếp tuyến
    const u2 = u * u, u3 = u2 * u;
    return [0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
      0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3),
      0.5 * ((2 * p1[2]) + (-p0[2] + p2[2]) * u + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * u2 + (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * u3)];
  }
  const smooth01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

  /* ---------------- đo pose ---------------- */
  function poseSimilarity(sc, pA, pB) {
    const POSE = getPOSE();
    if (!POSE || !sc || !pA || !pB) return { ok: false, missing: ['thiếu POSE/sc/pose'] };
    const Mm = getM();
    let sum = 0, n = 0, maxDeg = 0, worst = '', worstJ = -1;
    const perJoint = [];
    for (const j of sc.joints) {
      const d = Mm.qangle(pA.r[j], pB.r[j]) * R2D;
      sum += d; n++;
      if (d > maxDeg) { maxDeg = d; worstJ = j; worst = sc.nodes[j].name; }
      perJoint.push({ joint: j, name: sc.nodes[j].name, deg: +d.toFixed(3) });
    }
    return { ok: true, meanDeg: n ? +(sum / n).toFixed(4) : 0, maxDeg: +maxDeg.toFixed(4),
      worstJoint: worst, worstIndex: worstJ, joints: n, perJoint };
  }
  function poseDiffMax(sc, pA, pB) {
    const s = poseSimilarity(sc, pA, pB);
    return s.ok ? s.maxDeg : null;
  }
  /* đo đế chân (mm) tại 1 pose — dùng FOOTLOCK.footState, 0 = chạm sàn. */
  function soleHeights(sc, p) {
    const FL = getFL();
    if (!FL) return { ok: false, missing: ['thiếu FOOTLOCK (90)'] };
    const out = { ok: true };
    for (const s of ['L', 'R']) {
      try { const fs = FL.footState(sc, p, s); out['sole' + s] = fs.ok ? +fs.soleHeightMm.toFixed(2) : null; }
      catch (e) { out['sole' + s] = null; }
    }
    return out;
  }
  function hipHeightMm(sc, p) {
    const POSE = getPOSE(), SK = getSK();
    if (!POSE || !SK) return null;
    const R = SK.roles(sc);
    if (R.hips == null) return null;
    try { const W = POSE.world(p); const y = M.m4pos(W[R.hips])[1]; return +((y * 1000)).toFixed(1); } catch (e) { return null; }
  }

  /* ======================================================================
     §6 — AUTO POSE NÂNG CẤP (trên nền AutoPosing 149/151/153 đã có)
     ====================================================================== */
  /* Biến thể pose: từ 1 pose gốc sinh N biến thể có kiểm soát — lệch Euler
     từng bộ phận theo seed (delta mode của AUTOPOSE.applyPartEuler, khớp
     ngoài bộ phận lệch ≈ 0°), gương tùy chọn, đổi hình tay tùy chọn (151).
     Cùng seed → cùng biến thể (xác minh bằng poseSimilarity maxDeg = 0). */
  function variations(sc, basePose, o) {
    o = o || {};
    const AP = getAP(), POSE = getPOSE();
    if (!AP || !POSE) return { ok: false, missing: ['thiếu AUTOPOSE (149) / POSE (10)'] };
    if (!sc || !basePose) return { ok: false, missing: ['thiếu rig / pose gốc'] };
    const count = clamp(Math.round(o.count != null ? o.count : 4) || 4, 1, 32);
    const seed = o.seed != null ? o.seed : 1;
    const amp = o.amplitudeDeg != null ? o.amplitudeDeg : 10;
    const parts = o.parts || AP.PART_IDS.slice();
    const mirrorChance = o.mirrorChance != null ? o.mirrorChance : 0;
    const handForm = o.handForm || null; // id hình tay 151, hoặc 'random'
    const scoreEach = o.score !== false;
    const variants = [];
    const FG = getFG();
    const formIds = (FG && FG.formIds) ? FG.formIds() : [];
    for (let i = 0; i < count; i++) {
      const rng = mulberry32(hashSeed(String(seed) + ':' + i));
      const p = POSE.clone(basePose);
      const partDeltas = {};
      for (const partId of parts) {
        const def = AP.PARTS[partId];
        if (!def) continue;
        const ampPart = (partId === 'torso' || partId === 'head') ? amp * 0.5 : amp;
        const em = {};
        for (const role of def.roles) {
          em[role] = [+rngRange(rng, -ampPart, ampPart).toFixed(2),
            +rngRange(rng, -ampPart * 0.5, ampPart * 0.5).toFixed(2),
            +rngRange(rng, -ampPart, ampPart).toFixed(2)];
        }
        const r = AP.applyPartEuler(sc, p, partId, em, { mode: 'delta', weight: 1 });
        if (r.ok) partDeltas[partId] = em;
      }
      let mirrored = false;
      if (mirrorChance > 0 && rng() < mirrorChance) {
        try { const m = POSE.mirrorPose(p); if (m && m.r) { p.r = m.r; p.t = m.t; mirrored = true; } } catch (e) {}
      }
      let formApplied = null, formNote = '';
      if (handForm && FG) {
        const fid = handForm === 'random' && formIds.length ? formIds[Math.floor(rng() * formIds.length)] : handForm;
        let okL = false, okR = false;
        try { const rl = FG.applyForm(p, sc, 'L', fid, {}); okL = !!rl.ok; } catch (e) {}
        try { const rr = FG.applyForm(p, sc, 'R', fid, {}); okR = !!rr.ok; } catch (e) {}
        if (okL || okR) { formApplied = fid; formNote = 'tay ' + (okL ? 'L' : '') + (okR ? 'R' : '') + ' → ' + fid; }
        else formNote = 'rig không có xương ngón — không áp được hình tay ' + fid + ' (ghi lịch, không bịa)';
      }
      let score = null;
      if (scoreEach) { const s = scorePose(sc, p, {}); if (s.ok) score = s; }
      variants.push({ index: i, seed: String(seed) + ':' + i, pose: p, partDeltas,
        mirrored, handForm: formApplied, handFormNote: formNote, score });
    }
    return { ok: true, procedural: true, count: variants.length, seed, amplitudeDeg: amp,
      parts: parts.slice(), variants,
      note: 'Biến thể procedural (seeded): cùng seed ' + seed + ' → cùng ' + count + ' pose; khác seed → khác pose (đo bằng góc khớp).' };
  }
  /* 1 pose ngẫu nhiên có seed (tái lập được) — vỏ mỏng của variations(count=1). */
  function randomizePose(sc, basePose, seed, o) {
    const r = variations(sc, basePose, Object.assign({}, o || {}, { count: 1, seed: seed }));
    if (!r.ok) return r;
    return { ok: true, procedural: true, seed, pose: r.variants[0].pose,
      partDeltas: r.variants[0].partDeltas, mirrored: r.variants[0].mirrored,
      handForm: r.variants[0].handForm, score: r.variants[0].score,
      note: 'Pose ngẫu nhiên SEEDED (seed ' + seed + ') — cùng seed ra cùng pose, không phải random không tái lập được.' };
  }
  /* Lật gương pose (trái ↔ phải) qua POSE.mirrorPose (10) — không sửa pose gốc. */
  function mirrorPose(sc, pose, o) {
    o = o || {};
    const POSE = getPOSE();
    if (!POSE) return { ok: false, missing: ['thiếu POSE (10)'] };
    if (!sc || !pose) return { ok: false, missing: ['thiếu rig / pose'] };
    const p = POSE.clone(pose);
    let m = null;
    try { m = POSE.mirrorPose(p); } catch (e) { return { ok: false, missing: ['POSE.mirrorPose lỗi: ' + e.message] }; }
    const out = (m && m.r) ? m : p;
    const sim = poseSimilarity(sc, pose, out);
    return { ok: true, procedural: true, pose: out,
      meanDeg: sim.ok ? sim.meanDeg : null, maxDeg: sim.ok ? sim.maxDeg : null,
      note: 'Lật gương procedural (POSE.mirrorPose) — hình tay L↔R đi kèm pose (xương ngón đã gương theo quat).' };
  }
  /* Trộn 2 pose theo trọng số w (0 = A, 1 = B) — dùng CASCADEUR.interpolatePoses
     (slerp quat + lerp vị trí, 98:1488); fallback slerp tay khi thiếu 98. */
  function blendPoses(sc, poseA, poseB, w, o) {
    o = o || {};
    const POSE = getPOSE(), Mm = getM();
    if (!POSE || !Mm) return { ok: false, missing: ['thiếu POSE (10) / M (01)'] };
    if (!sc || !poseA || !poseB) return { ok: false, missing: ['thiếu rig / pose A / pose B'] };
    w = clamp(typeof w === 'number' ? w : 0.5, 0, 1);
    let out = null;
    const CZ = getCZ();
    if (CZ && CZ.interpolatePoses) { try { out = CZ.interpolatePoses(poseA, poseB, w); } catch (e) { out = null; } }
    if (!out) {
      out = POSE.clone(poseA);
      for (const j of sc.joints) out.r[j] = Mm.qslerp(poseA.r[j], poseB.r[j], w);
      for (const j of sc.nodes.keys()) out.t[j] = Mm.lerp3(poseA.t[j], poseB.t[j], w);
    }
    const simA = poseSimilarity(sc, poseA, out), simB = poseSimilarity(sc, poseB, out);
    return { ok: true, procedural: true, pose: out, weight: w,
      simToA: simA.ok ? { meanDeg: simA.meanDeg, maxDeg: simA.maxDeg } : null,
      simToB: simB.ok ? { meanDeg: simB.meanDeg, maxDeg: simB.maxDeg } : null,
      note: 'Trộn procedural w=' + w + ' — gần A ' + (simA.ok ? simA.meanDeg : '—') + '° TB, gần B ' + (simB.ok ? simB.meanDeg : '—') + '° TB.' };
  }
  /* Nội suy 1 điểm giữa 2 pose: mode 'linear' (t thẳng) | 'smooth' (smoothstep). */
  function interpolatePose(sc, poseA, poseB, t, mode) {
    const u = (mode === 'smooth') ? smooth01(t) : clamp(t, 0, 1);
    const r = blendPoses(sc, poseA, poseB, u, {});
    if (!r.ok) return r;
    return Object.assign(r, { t, u, mode: mode || 'linear' });
  }
  /* Tìm pose giống nhất trong thư viện ứng viên — similarity bằng góc khớp
     (meanDeg chính, maxDeg phụ). Ứng viên: {id, name, pose} (POSE {r,t})
     hoặc {id, name, poseJson} (schema carong-pose 153, áp qua POSELIB). */
  function matchPose(sc, targetPose, candidates, o) {
    o = o || {};
    const PL = getPL();
    if (!sc || !targetPose) return { ok: false, missing: ['thiếu rig / pose đích'] };
    if (!candidates || !candidates.length) return { ok: false, missing: ['không có ứng viên để so'] };
    const ranked = [];
    for (const c of candidates) {
      let p = c.pose || null;
      if (!p && c.poseJson && PL) {
        try { const r = PL.applyPose(sc, c.poseJson, {}); if (r.ok) p = r.pose; } catch (e) { p = null; }
      }
      if (!p) { ranked.push({ id: c.id || null, name: c.name || '?', ok: false, missing: ['không áp được pose ứng viên'] }); continue; }
      const s = poseSimilarity(sc, targetPose, p);
      if (!s.ok) { ranked.push({ id: c.id || null, name: c.name || '?', ok: false, missing: ['không đo được similarity'] }); continue; }
      ranked.push({ id: c.id || null, name: c.name || '?', ok: true, meanDeg: s.meanDeg, maxDeg: s.maxDeg, worstJoint: s.worstJoint });
    }
    const good = ranked.filter(r => r.ok).sort((a, b) => (a.meanDeg - b.meanDeg) || (a.maxDeg - b.maxDeg));
    good.forEach((r, i) => { r.rank = i + 1; });
    return { ok: good.length > 0, ranked: good, skipped: ranked.length - good.length,
      best: good[0] || null,
      note: 'Match procedural theo góc khớp (meanDeg nhỏ nhất = giống nhất) — không dùng embedding/model.' };
  }
  /* Chấm pose 0–100 theo phép đo ĐÃ CÓ (không bịa thang điểm):
     thăng bằng COM (30) + giới hạn khớp cục bộ (25) + tiếp xúc chân (20) +
     ổn định COM height (15) + tay ngoài thân & ROM ngón (10).
     Ngưỡng lấy từ 149: đế [-1,+2] mm, lún ≤ 1 mm, margin COM > 0, giới hạn
     khớp cục bộ (localFlexOf). Thành phần nào không đo được (rig bay / không
     có ngón / thiếu module) thì BỎ và chia lại trọng số cho phần còn lại. */
  const SCORE_WEIGHTS = { balance: 30, limits: 25, contact: 20, stability: 15, hands: 10 };
  function scorePose(sc, pose, o) {
    o = o || {};
    const AP = getAP();
    if (!AP) return { ok: false, missing: ['thiếu AUTOPOSE (149) — cần measurePose'] };
    if (!sc || !pose) return { ok: false, missing: ['thiếu rig / pose'] };
    const m = AP.measurePose(sc, pose);
    const parts = {};
    // (a) thăng bằng COM: margin 0 → 50đ, ≥ 20 mm → 100đ, < 0 → tụt về 0 ở −20 mm.
    if (m.balance && m.balance.marginMm != null) {
      const mg = m.balance.marginMm;
      parts.balance = { score: +clamp(50 + mg * 2.5, 0, 100).toFixed(1), marginMm: mg, inside: m.balance.inside, weight: SCORE_WEIGHTS.balance };
    }
    // (b) giới hạn khớp cục bộ (localFlexOf — đo đúng cả khi lộn ngược).
    if (m.limitsLocal && m.limitsLocal.checks) {
      const bad = m.limitsLocal.checks.filter(c => !c.ok).length;
      parts.limits = { score: clamp(100 - 15 * bad, 0, 100), violations: bad, checks: m.limitsLocal.checks.length, weight: SCORE_WEIGHTS.limits };
    } else if (m.limits) {
      parts.limits = { score: m.limits.ok ? 100 : 50, violations: (m.limits.violations || []).length, weight: SCORE_WEIGHTS.limits };
    }
    // (c) tiếp xúc chân: đế trong [-1,+2] mm + lún ≤ 1 mm → 100đ; lệch 1 mm trừ 10đ.
    if (m.soleL != null && m.soleR != null) {
      const dev = Math.max(0, -1 - m.soleL, m.soleL - 2, -1 - m.soleR, m.soleR - 2) + Math.max(0, (m.maxSinkMm || 0) - 1);
      parts.contact = { score: +clamp(100 - 10 * dev, 0, 100).toFixed(1), soleL: m.soleL, soleR: m.soleR, maxSinkMm: m.maxSinkMm, weight: SCORE_WEIGHTS.contact };
    }
    // (d) ổn định: chiều cao COM so với hông nghỉ (lý tưởng 0,9–1,1×).
    if (m.balance && m.balance.comHeightMm != null) {
      const CZ = getCZ();
      let restHipMm = null;
      try { if (CZ && CZ.hipHeight) restHipMm = CZ.hipHeight(sc) * 1000 * AP.unitScale(sc); } catch (e) {}
      if (restHipMm) {
        const r = m.balance.comHeightMm / restHipMm;
        const dev = Math.max(0, 0.9 - r, r - 1.1);
        parts.stability = { score: +clamp(100 - 200 * dev, 0, 100).toFixed(1), comHeightMm: m.balance.comHeightMm, restHipMm: +restHipMm.toFixed(1), ratio: +r.toFixed(3), weight: SCORE_WEIGHTS.stability };
      }
    }
    // (e) tay: ngoài thân (handBodyGap distToTorsoMm ≥ 0) + ROM ngón (MCP 90/PIP 100/DIP 80).
    const FG = getFG();
    if (FG) {
      try {
        const det = FG.detectRig ? FG.detectRig(sc) : null;
        const hasFingers = det && det.ok && det.cls && det.cls.indexOf('mitten') < 0 && det.cls.indexOf('no-hand') < 0;
        if (hasFingers) {
          let gapScore = null, romScore = null;
          const gaps = [];
          for (const s of ['L', 'R']) {
            try { const g = FG.handBodyGap(pose, sc, s); if (g.ok && g.distToTorsoMm != null) gaps.push(g.distToTorsoMm); } catch (e) {}
          }
          if (gaps.length) gapScore = clamp(50 + Math.min.apply(null, gaps), 0, 100);
          // ROM ngón: góc từng khớp ngón so với ROM 151 (MCP 90 / PIP 100 / DIP 80).
          try {
            const ROM = FG.ROM || { mcp: 90, pip: 100, dip: 80 };
            const POSE = getPOSE();
            const W = POSE.world(pose);
            let worstExcess = 0, nJ = 0;
            for (const s of ['L', 'R']) {
              const chains = FG.fingerChains ? FG.fingerChains(sc, s) : null;
              if (!chains) continue;
              for (const fname of ['index', 'middle', 'ring', 'pinky']) {
                const chain = chains[fname];
                if (!chain || chain.length < 2) continue;
                for (let k = 0; k < Math.min(chain.length - 1, 3); k++) {
                  const lim = k === 0 ? ROM.mcp : (k === 1 ? ROM.pip : ROM.dip);
                  const a = FG.jointAngle(W, sc.nodes[chain[k]].parent, chain[k], chain[k + 1]);
                  if (a != null) { worstExcess = Math.max(worstExcess, a - lim); nJ++; }
                }
              }
            }
            if (nJ) romScore = clamp(100 - 5 * Math.max(0, worstExcess), 0, 100);
          } catch (e) {}
          const hs = [gapScore, romScore].filter(v => v != null);
          if (hs.length) parts.hands = { score: +Math.min.apply(null, hs).toFixed(1), gapScore, romScore, weight: SCORE_WEIGHTS.hands };
        }
      } catch (e) {}
    }
    const keys = Object.keys(parts);
    if (!keys.length) return { ok: false, missing: ['không đo được thành phần nào của pose (thiếu CASCADEUR/FOOTLOCK/FINGERS)'] };
    const wSum = keys.reduce((a, k) => a + parts[k].weight, 0);
    let total = 0;
    for (const k of keys) total += parts[k].score * (parts[k].weight / wSum);
    total = +total.toFixed(1);
    const grade = total >= 90 ? 'xuất sắc' : total >= 75 ? 'tốt' : total >= 60 ? 'đạt' : total >= 40 ? 'yếu' : 'kém';
    return { ok: true, procedural: true, score: total, grade, parts, weightsUsed: keys,
      note: 'Điểm procedural từ phép đo 149/151 (thăng bằng/giới hạn/tiếp xúc/ổn định/tay) — thang 0–100, ngưỡng theo 149; ' + keys.length + '/5 thành phần đo được.' };
  }

  /* ---------------- lịch sử pose (chỉ bộ nhớ — như savedPoses của 149) ---------------- */
  const history = [];
  function addHistory(sc, pose, o) {
    o = o || {};
    const POSE = getPOSE();
    if (!POSE || !sc || !pose) return { ok: false, missing: ['thiếu POSE/rig/pose'] };
    const id = 'pk_' + Date.now().toString(36) + '_' + history.length;
    const rec = { id, name: o.name || ('Pose ' + (history.length + 1)), source: o.source || 'poseplus',
      seed: o.seed != null ? String(o.seed) : null, poseId: o.poseId || null,
      r: pose.r.map(q => q.slice()), t: pose.t.map(v => v.slice()), joints: sc.joints.length,
      score: o.score != null ? o.score : null, createdAt: new Date().toISOString() };
    history.push(rec);
    if (history.length > 50) history.shift();
    return { ok: true, id, name: rec.name, count: history.length,
      note: 'Đã lưu vào bộ nhớ (chưa ghi CORE.projects — như savedPoses của 149).' };
  }
  function listHistory() {
    return history.map(h => ({ id: h.id, name: h.name, source: h.source, seed: h.seed, poseId: h.poseId, joints: h.joints, score: h.score, createdAt: h.createdAt }));
  }
  function restoreHistory(sc, id) {
    const POSE = getPOSE();
    const rec = history.find(h => h.id === id);
    if (!rec) return { ok: false, missing: ['không có pose trong lịch sử: ' + id] };
    if (!POSE || !sc) return { ok: false, missing: ['thiếu POSE/rig'] };
    if (rec.r.length !== sc.nodes.length) return { ok: false, missing: ['pose lưu cho rig khác (' + rec.r.length + ' node ≠ ' + sc.nodes.length + ')'] };
    const p = POSE.fromRest(sc);
    p.r = rec.r.map(q => q.slice()); p.t = rec.t.map(v => v.slice());
    return { ok: true, id, name: rec.name, pose: p };
  }
  function removeHistory(id) {
    const i = history.findIndex(h => h.id === id);
    if (i < 0) return { ok: false, missing: ['không có pose trong lịch sử: ' + id] };
    history.splice(i, 1);
    return { ok: true, id, count: history.length };
  }
  function clearHistory() { const n = history.length; history.length = 0; return { ok: true, cleared: n }; }

  /* ---------------- pose từ Motion Plan / skeleton / animation ----------------
     poseFromPlan: đọc plan theo contract Đội 2 (241 — plain object, không yêu
     cầu module 241 phải nạp). Thứ tự nguồn key pose:
       1. plan.keyPoses[]: {preset} → CASCADEUR.applyPreset; {poseJson} →
          POSELIB.applyPose; {pose} → clone; {poseId} → AUTOPOSE.applyPose.
       2. plan.action + prompt (không có keyPoses): AIGEN.parsePrompt →
          AIGEN.generate → clip → lấy pose ở các key (phases/timing nếu có).
     finalPose của plan (nếu có) được ưu tiên làm pose cuối. */
  function poseFromPlan(sc, plan, o) {
    o = o || {};
    const POSE = getPOSE(), AP = getAP(), PL = getPL(), CZ = getCZ();
    if (!POSE) return { ok: false, missing: ['thiếu POSE (10)'] };
    if (!sc) return { ok: false, missing: ['thiếu rig'] };
    if (!plan || typeof plan !== 'object') return { ok: false, missing: ['plan không phải object (cần Motion Plan theo contract 241)'] };
    if (plan.source && plan.source !== 'procedural') return { ok: false, missing: ['plan.source phải là "procedural" (nhận "' + plan.source + '") — không nhận plan ghi nguồn AI/mocap khi chưa xác minh'] };
    const poses = [];
    const missing = [];
    const pushPose = (pose, at, source, label) => { poses.push({ pose, at: at != null ? at : (poses.length ? 1 : 0), source, label: label || source }); };
    if (plan.keyPoses && plan.keyPoses.length) {
      for (const kp of plan.keyPoses) {
        const at = kp.at != null ? kp.at : null;
        if (kp.preset && CZ) {
          const p = POSE.fromRest(sc);
          const r = CZ.applyPreset(sc, p, kp.preset, {});
          if (r.ok) pushPose(p, at, 'preset:' + kp.preset, kp.label || kp.preset);
          else missing.push('preset "' + kp.preset + '": ' + (r.missing || []).join('; '));
        } else if (kp.poseJson && PL) {
          const r = PL.applyPose(sc, kp.poseJson, {});
          if (r.ok) pushPose(r.pose, at, 'poseJson:' + (kp.poseJson.name || ''), kp.label || kp.poseJson.name);
          else missing.push('poseJson: ' + (r.errors || r.missing || []).join('; '));
        } else if (kp.joints && typeof kp.joints === 'object') {
          // Đội 9 (hòa giải schema 241): keyPose 241 = {frame, pose:<type>, joints:{role:[rx,ry,rz]}, hips, handForm}
          // — không có preset/poseJson/poseId; kp.pose là CHUỖI tên loại nên nhánh kp.pose cũ sẽ clone sai.
          // Dựng pose từ tư thế nghỉ + áp Euler theo vai trò (cùng cách AIGEN.generate làm).
          const SK = getSK();
          if (!SK) missing.push('keyPose joints: thiếu SK (02) để map vai trò');
          else {
            const p = POSE.fromRest(sc);
            const R = SK.roles(sc);
            let applied = 0; const missR = [];
            for (const role of Object.keys(kp.joints)) {
              const j = R[role];
              if (j == null) { missR.push(role); continue; }
              POSE.setLocalEuler(p, j, kp.joints[role]); applied++;
            }
            if (R.hips != null && kp.hips) { const rt = sc.nodes[R.hips].t.slice(); p.t[R.hips] = [rt[0] + kp.hips[0], rt[1] + kp.hips[1], rt[2] + kp.hips[2]]; }
            const totalF = (plan.timing && (plan.timing.totalFrames || plan.timing.frames)) || 0;
            const atF = kp.frame != null && totalF > 1 ? kp.frame / (totalF - 1) : at;
            if (applied) pushPose(p, atF, 'plan241:joints', (kp.pose || 'key') + ' f' + (kp.frame != null ? kp.frame : ''));
            else missing.push('keyPose joints: không áp được khớp nào (thiếu vai trò: ' + missR.join(',') + ')');
            if (missR.length) missing.push('keyPose joints: thiếu vai trò ' + missR.join(',') + ' (giữ tư thế nghỉ)');
          }
        } else if (kp.pose) {
          pushPose(POSE.clone(kp.pose), at, 'pose', kp.label || 'pose');
        } else if (kp.poseId && AP) {
          const r = AP.applyPose(sc, kp.poseId, {});
          if (r.ok) pushPose(r.pose, at, 'autopose:' + kp.poseId, kp.label || r.label);
          else missing.push('poseId "' + kp.poseId + '": ' + (r.missing || []).join('; '));
        } else missing.push('keyPose không rõ nguồn (cần preset/poseJson/pose/poseId): ' + JSON.stringify(Object.keys(kp)));
      }
    } else if (plan.action || plan.prompt) {
      const AIGEN = getAIGEN();
      if (!AIGEN) { missing.push('không có keyPoses, cần AIGEN (113) để sinh từ action/prompt'); }
      else {
        const parsed = AIGEN.parsePrompt(plan.prompt || plan.action || '');
        if (!parsed.ok) { missing.push('không phân tích được prompt/action: "' + (plan.prompt || plan.action) + '"'); }
        else {
          const gen = AIGEN.generate(sc, parsed.type, { fps: (plan.params && plan.params.fps) || 30 });
          if (!gen.ok) missing.push('AIGEN.generate lỗi: ' + (gen.missing || []).join('; '));
          else {
            const anim = gen.anim, n = anim.n;
            const ats = (plan.phases && plan.phases.length)
              ? plan.phases.map(ph => clamp(ph.at != null ? ph.at : 0, 0, 1))
              : [0, 0.5, 1];
            for (const at of ats) pushPose(POSE.sample(sc, anim, Math.round(at * (n - 1))), at, 'aigen:' + parsed.type, parsed.label + ' @' + at);
          }
        }
      }
    } else missing.push('plan không có keyPoses, action hay prompt — không sinh được pose');
    // finalPose của plan (nếu có) → pose cuối.
    if (plan.finalPose) {
      const fp = plan.finalPose;
      if (fp.preset && CZ) { const p = POSE.fromRest(sc); const r = CZ.applyPreset(sc, p, fp.preset, {}); if (r.ok) pushPose(p, 1, 'finalPose:' + fp.preset, 'final'); else missing.push('finalPose preset lỗi'); }
      else if (fp.poseJson && PL) { const r = PL.applyPose(sc, fp.poseJson, {}); if (r.ok) pushPose(r.pose, 1, 'finalPose', 'final'); else missing.push('finalPose poseJson lỗi'); }
      else if (fp.joints && typeof fp.joints === 'object') {
        // Đội 9 (hòa giải schema 241): finalPose 241 = {joints:{role:[rx,ry,rz]}, hips} — dựng như keyPose joints.
        const SK = getSK();
        if (!SK) missing.push('finalPose joints: thiếu SK (02)');
        else {
          const p = POSE.fromRest(sc);
          const R = SK.roles(sc);
          let applied = 0;
          for (const role of Object.keys(fp.joints)) { const j = R[role]; if (j == null) continue; POSE.setLocalEuler(p, j, fp.joints[role]); applied++; }
          if (R.hips != null && fp.hips) { const rt = sc.nodes[R.hips].t.slice(); p.t[R.hips] = [rt[0] + fp.hips[0], rt[1] + fp.hips[1], rt[2] + fp.hips[2]]; }
          if (applied) pushPose(p, 1, 'finalPose:241joints', 'final'); else missing.push('finalPose joints: không áp được khớp nào');
        }
      }
      else if (fp.pose) pushPose(POSE.clone(fp.pose), 1, 'finalPose', 'final');
    }
    poses.sort((a, b) => a.at - b.at);
    return { ok: poses.length > 0, procedural: true, planId: plan.id || null, action: plan.action || null,
      poses, count: poses.length, missing,
      note: 'Pose từ Motion Plan (procedural) — ' + poses.length + ' key pose' + (missing.length ? ' · thiếu: ' + missing.join(' | ') : '') };
  }
  /* Pose từ skeleton hiện tại: chụp pose đang có qua POSELIB.capturePose
     (đường duy nhất 149→153) + chấm điểm. */
  function poseFromCurrent(sc, pose, o) {
    o = o || {};
    const PL = getPL();
    if (!PL) return { ok: false, missing: ['thiếu POSELIB (153) — cần capturePose'] };
    if (!sc || !pose) return { ok: false, missing: ['thiếu rig / pose hiện tại'] };
    const cap = PL.capturePose(sc, pose, { name: o.name || 'Pose hiện tại', category: o.category || 'current', source: 'skeleton' });
    if (!cap.ok) return cap;
    const s = scorePose(sc, pose, {});
    return { ok: true, procedural: true, poseJson: cap.pose, jointsCaptured: cap.jointsCaptured,
      score: s.ok ? s : null,
      note: 'Chụp từ skeleton hiện tại qua POSELIB.capturePose (carong-pose v1) + chấm điểm.' };
  }
  /* Key pose từ animation có sẵn: phát hiện keyframe (§7) rồi lấy pose tại đó. */
  function keyPosesFromAnim(sc, anim, o) {
    const det = detectKeyframes(sc, anim, o || {});
    if (!det.ok) return det;
    const POSE = getPOSE();
    const out = det.keys.map(k => ({ frame: k.f, type: k.type, score: k.score, pose: POSE.sample(sc, anim, k.f), detail: k.detail || '' }));
    return { ok: true, procedural: true, anim: anim.name, frames: anim.n, keys: out, count: out.length,
      note: 'Lấy ' + out.length + ' key pose từ clip "' + anim.name + '" (' + anim.n + 'f) theo keyframe tự phát hiện.' };
  }

  /* ======================================================================
     §7 — AUTO KEYFRAME
     Phát hiện keyframe TỰ ĐỘNG từ motion (khác unbake RDP của 155 — RDP chỉ
     rút gọn key đã bake; đây là TÌM key theo ý nghĩa chuyển động):
       start/end (luôn có) · contact (đế chân chạm/rời sàn ≤ 2 mm) ·
       impact (đáy chiều cao hông / đế chân thấp nhất) ·
       velocity-peak (cực trị vận tốc góc) · direction (đổi hướng vận tốc
       > 55°) · anticipation (đáy vận tốc trước peak) ·
       follow-through (vận tốc tụt sau impact) · recovery (đứng yên sau impact).
     ====================================================================== */
  const KEY_PRIORITY = { start: 100, end: 100, impact: 90, contact: 80, direction: 60, 'velocity-peak': 50, anticipation: 40, 'follow-through': 30, recovery: 20, auto: 10 };
  function detectKeyframes(sc, anim, o) {
    o = o || {};
    const POSE = getPOSE(), SK = getSK(), Mm = getM();
    if (!POSE || !SK || !Mm) return { ok: false, missing: ['thiếu POSE/SK/M'] };
    if (!sc || !anim || anim.n < 3) return { ok: false, missing: ['thiếu rig / clip < 3 frame'] };
    const n = anim.n;
    const minGap = o.minGap != null ? o.minGap : 3;
    const dirThrDeg = o.dirThrDeg != null ? o.dirThrDeg : 55;
    const R = SK.roles(sc);
    // --- chuỗi đo theo frame ---
    const maxSpeed = [], meanSpeed = [], hipY = [], soleL = [], soleR = [];
    let prev = null;
    for (let k = 0; k < n; k++) {
      const p = POSE.sample(sc, anim, k);
      if (R.hips != null) { const W = POSE.world(p); hipY.push(M.m4pos(W[R.hips])[1]); } else hipY.push(0);
      const sh = soleHeights(sc, p);
      soleL.push(sh.ok ? sh.soleL : null); soleR.push(sh.ok ? sh.soleR : null);
      if (prev) {
        let mx = 0, sum = 0, cnt = 0;
        for (const j of sc.joints) { const d = Mm.qangle(prev.r[j], p.r[j]) * R2D; sum += d; cnt++; if (d > mx) mx = d; }
        maxSpeed.push(mx); meanSpeed.push(cnt ? sum / cnt : 0);
      }
      prev = p;
    }
    maxSpeed.unshift(maxSpeed[0] || 0); meanSpeed.unshift(meanSpeed[0] || 0);
    const mean = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
    const std = a => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / Math.max(1, a.length)); };
    const gMax = Math.max.apply(null, maxSpeed);
    const peakThr = Math.max(1.5, 0.35 * gMax);
    const keys = [];
    const add = (f, type, score, detail) => { if (f < 0 || f >= n) return; keys.push({ f: Math.round(f), type, score: +score.toFixed(2), detail: detail || '' }); };
    add(0, 'start', 100, 'frame đầu clip');
    add(n - 1, 'end', 100, 'frame cuối clip');
    // velocity-peak: cực đại cục bộ của maxSpeed vượt ngưỡng.
    for (let k = 1; k < n - 1; k++) {
      if (maxSpeed[k] >= maxSpeed[k - 1] && maxSpeed[k] >= maxSpeed[k + 1] && maxSpeed[k] >= peakThr) {
        add(k, 'velocity-peak', 50 + 50 * (maxSpeed[k] / Math.max(1e-9, gMax)), 'vận tốc góc cực đại ' + maxSpeed[k].toFixed(1) + '°/frame');
      }
    }
    // direction: góc giữa vector vận tốc xoay liên tiếp (log-quat), trung bình có trọng số.
    {
      const deltas = []; // deltas[k][j] = rotation-vector increment k→k+1
      let pPrev = POSE.sample(sc, anim, 0);
      for (let k = 0; k < n - 1; k++) {
        const pN = POSE.sample(sc, anim, k + 1);
        const row = [];
        for (const j of sc.joints) row.push(qlogV(Mm.qmul(Mm.qconj(pPrev.r[j]), pN.r[j])));
        deltas.push(row);
        pPrev = pN;
      }
      for (let k = 1; k < deltas.length; k++) {
        let wSum = 0, aSum = 0;
        for (let j = 0; j < sc.joints.length; j++) {
          const a = deltas[k - 1][j], b = deltas[k][j];
          const la = v3len(a), lb = v3len(b);
          if (la < 1e-6 || lb < 1e-6) continue;
          const cos = clamp((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb), -1, 1);
          const ang = Math.acos(cos) * R2D;
          const w = Math.min(la, lb);
          aSum += ang * w; wSum += w;
        }
        const dirDeg = wSum ? aSum / wSum : 0;
        if (dirDeg >= dirThrDeg) add(k, 'direction', 60, 'đổi hướng vận tốc ' + dirDeg.toFixed(0) + '° @f' + k);
      }
    }
    // contact: đế chân cắt ngưỡng 2 mm (chạm/rời sàn).
    for (const s of ['L', 'R']) {
      const arr = s === 'L' ? soleL : soleR;
      for (let k = 1; k < n; k++) {
        if (arr[k - 1] == null || arr[k] == null) continue;
        if (arr[k - 1] > 2 && arr[k] <= 2) add(k, 'contact', 80, 'chân ' + s + ' chạm sàn (' + arr[k].toFixed(1) + ' mm)');
        if (arr[k - 1] <= 2 && arr[k] > 2) add(k, 'contact', 70, 'chân ' + s + ' rời sàn (' + arr[k].toFixed(1) + ' mm)');
      }
    }
    // impact: đáy cục bộ của chiều cao hông (kèm vận tốc cao) hoặc đáy đế chân.
    const hipMean = mean(hipY), hipStd = std(hipY);
    for (let k = 1; k < n - 1; k++) {
      if (hipY[k] <= hipY[k - 1] && hipY[k] <= hipY[k + 1] && hipY[k] < hipMean - 0.3 * hipStd && maxSpeed[k] >= 0.5 * peakThr) {
        add(k, 'impact', 90, 'đáy hông ' + (hipY[k] * 1000).toFixed(0) + ' mm, vận tốc ' + maxSpeed[k].toFixed(1) + '°/f');
      }
    }
    // anticipation: đáy vận tốc trong 8 frame trước mỗi velocity-peak.
    {
      const peaks = keys.filter(k => k.type === 'velocity-peak');
      for (const pk of peaks) {
        let bestF = -1, bestV = Infinity;
        for (let k = Math.max(1, pk.f - 8); k < pk.f; k++) if (meanSpeed[k] < bestV) { bestV = meanSpeed[k]; bestF = k; }
        if (bestF > 0 && bestV < 0.6 * maxSpeed[pk.f]) add(bestF, 'anticipation', 40, 'đáy vận tốc ' + bestV.toFixed(2) + '°/f trước peak @f' + pk.f);
      }
    }
    // follow-through + recovery: sau mỗi impact.
    {
      const impacts = keys.filter(k => k.type === 'impact');
      for (const im of impacts) {
        const peakAfter = Math.max.apply(null, maxSpeed.slice(im.f, Math.min(n, im.f + 11)).concat([0]));
        for (let k = im.f + 1; k < n; k++) {
          if (maxSpeed[k] < 0.3 * Math.max(peakAfter, 1e-9)) { add(k, 'follow-through', 30, 'vận tốc tụt < 30% peak sau impact @f' + im.f); break; }
        }
        for (let k = im.f + 1; k < n; k++) {
          if (maxSpeed[k] < 2 && Math.abs(hipY[k] - hipMean) < 0.05 * Math.max(1e-9, hipMean)) { add(k, 'recovery', 20, 'đứng yên trở lại sau impact @f' + im.f); break; }
        }
      }
    }
    // gộp key gần nhau (< minGap): giữ loại ưu tiên cao hơn.
    keys.sort((a, b) => a.f - b.f || (KEY_PRIORITY[b.type] || 0) - (KEY_PRIORITY[a.type] || 0));
    const merged = [];
    for (const k of keys) {
      const last = merged[merged.length - 1];
      if (last && k.f - last.f < minGap) {
        if ((KEY_PRIORITY[k.type] || 0) > (KEY_PRIORITY[last.type] || 0)) merged[merged.length - 1] = k;
        continue;
      }
      merged.push(k);
    }
    merged.sort((a, b) => a.f - b.f);
    const byType = {};
    for (const k of merged) byType[k.type] = (byType[k.type] || 0) + 1;
    return { ok: true, procedural: true, anim: anim.name, frames: n, keys: merged, count: merged.length,
      byType, thresholds: { peakThrDeg: +peakThr.toFixed(2), dirThrDeg, minGap, contactMm: 2 },
      note: 'Phát hiện keyframe procedural từ motion: ' + merged.length + ' key (' + Object.keys(byType).map(t => t + ' ' + byType[t]).join(', ') + ').' };
  }
  /* ---------------- thao tác keyframe (trên danh sách key [{f, type, ...}]) ---------------- */
  function cloneKeys(keys) { return (keys || []).map(k => Object.assign({}, k)); }
  function addKey(keys, frame, type) {
    const ks = cloneKeys(keys);
    const f = Math.round(frame);
    if (ks.some(k => k.f === f)) return { ok: false, missing: ['đã có key tại frame ' + f], keys: ks };
    ks.push({ f, type: type || 'auto', score: 50, detail: 'thêm tay' });
    ks.sort((a, b) => a.f - b.f);
    return { ok: true, keys: ks, count: ks.length };
  }
  function removeKey(keys, frame) {
    const ks = cloneKeys(keys);
    const f = Math.round(frame);
    const before = ks.length;
    const out = ks.filter(k => k.f !== f);
    if (out.length === before) return { ok: false, missing: ['không có key tại frame ' + f], keys: ks };
    return { ok: true, keys: out, count: out.length, removed: before - out.length };
  }
  function moveKey(keys, fromF, toF) {
    const ks = cloneKeys(keys);
    const k = ks.find(x => x.f === Math.round(fromF));
    if (!k) return { ok: false, missing: ['không có key tại frame ' + fromF], keys: ks };
    if (ks.some(x => x.f === Math.round(toF) && x !== k)) return { ok: false, missing: ['đã có key tại frame ' + toF], keys: ks };
    k.f = Math.round(toF); k.detail = (k.detail || '') + ' (dời từ f' + fromF + ')';
    ks.sort((a, b) => a.f - b.f);
    return { ok: true, keys: ks, count: ks.length };
  }
  function duplicateKey(keys, frame, offset) {
    const ks = cloneKeys(keys);
    const k = ks.find(x => x.f === Math.round(frame));
    if (!k) return { ok: false, missing: ['không có key tại frame ' + frame], keys: ks };
    const nf = Math.round(frame + (offset != null ? offset : 1));
    if (ks.some(x => x.f === nf)) return { ok: false, missing: ['đã có key tại frame ' + nf], keys: ks };
    const cp = Object.assign({}, k, { f: nf, detail: (k.detail || '') + ' (bản sao của f' + frame + ')' });
    ks.push(cp); ks.sort((a, b) => a.f - b.f);
    return { ok: true, keys: ks, count: ks.length };
  }
  function mirrorKeys(keys, nFrames) {
    const ks = cloneKeys(keys).map(k => Object.assign({}, k, { f: nFrames - 1 - k.f }));
    ks.sort((a, b) => a.f - b.f);
    return { ok: true, keys: ks, count: ks.length, note: 'Gương vị trí key trong clip ' + nFrames + 'f (f → ' + (nFrames - 1) + '−f); pose gương dùng mirrorPose() riêng.' };
  }
  function blendKeys(keys, fA, fB) {
    const ks = cloneKeys(keys);
    const a = ks.find(x => x.f === Math.round(fA)), b = ks.find(x => x.f === Math.round(fB));
    if (!a || !b) return { ok: false, missing: ['cần 2 key tại f' + fA + ' và f' + fB], keys: ks };
    const mid = Math.round((a.f + b.f) / 2);
    const keep = (KEY_PRIORITY[a.type] || 0) >= (KEY_PRIORITY[b.type] || 0) ? a : b;
    const out = ks.filter(x => x !== a && x !== b);
    out.push({ f: mid, type: keep.type, score: Math.max(a.score || 0, b.score || 0), detail: 'gộp f' + a.f + '+' + b.f + ' → f' + mid });
    out.sort((x, y) => x.f - y.f);
    return { ok: true, keys: out, count: out.length, mergedFrame: mid };
  }
  function replaceKey(keys, frame, newKey) {
    const ks = cloneKeys(keys);
    const i = ks.findIndex(x => x.f === Math.round(frame));
    if (i < 0) return { ok: false, missing: ['không có key tại frame ' + frame], keys: ks };
    ks[i] = Object.assign({}, newKey, { f: Math.round(newKey.f != null ? newKey.f : frame) });
    ks.sort((a, b) => a.f - b.f);
    return { ok: true, keys: ks, count: ks.length };
  }
  function batchKeys(keys, ops) {
    let cur = cloneKeys(keys);
    const log = [];
    for (const op of ops || []) {
      let r = null;
      if (op.op === 'add') r = addKey(cur, op.frame, op.type);
      else if (op.op === 'remove') r = removeKey(cur, op.frame);
      else if (op.op === 'move') r = moveKey(cur, op.from, op.to);
      else if (op.op === 'duplicate') r = duplicateKey(cur, op.frame, op.offset);
      else if (op.op === 'blend') r = blendKeys(cur, op.fA, op.fB);
      else if (op.op === 'replace') r = replaceKey(cur, op.frame, op.key);
      else if (op.op === 'mirror') r = mirrorKeys(cur, op.nFrames);
      else { log.push({ op: op.op, ok: false, missing: ['không có thao tác: ' + op.op] }); continue; }
      log.push({ op: op.op, ok: !!r.ok, missing: r.missing || null });
      if (r.ok) cur = r.keys;
    }
    return { ok: true, keys: cur, count: cur.length, ops: log };
  }
  function keyDensity(keys, fps, nFrames) {
    const durS = nFrames / Math.max(1, fps || 30);
    return { ok: true, keys: (keys || []).length, frames: nFrames, fps: fps || 30,
      durationS: +durS.toFixed(2), keysPerSec: +(keys.length / Math.max(1e-9, durS)).toFixed(2),
      meanGapFrames: keys.length > 1 ? +((nFrames - 1) / (keys.length - 1)).toFixed(1) : null };
  }
  /* Khoảng cách thích ứng: bỏ key thừa khi gap < minGap (giữ loại ưu tiên cao),
     chèn key 'auto' khi gap > maxGap. */
  function adaptiveSpacing(keys, o) {
    o = o || {};
    const minGap = o.minGap != null ? o.minGap : 2;
    const maxGap = o.maxGap != null ? o.maxGap : 15;
    let ks = cloneKeys(keys).sort((a, b) => a.f - b.f);
    const removed = [], inserted = [];
    const thin = [];
    for (const k of ks) {
      const last = thin[thin.length - 1];
      if (last && k.f - last.f < minGap) {
        if ((KEY_PRIORITY[k.type] || 0) > (KEY_PRIORITY[last.type] || 0)) { removed.push(last); thin[thin.length - 1] = k; }
        else removed.push(k);
        continue;
      }
      thin.push(k);
    }
    ks = thin;
    const out = [];
    for (let i = 0; i < ks.length; i++) {
      out.push(ks[i]);
      if (i + 1 < ks.length) {
        let gap = ks[i + 1].f - ks[i].f;
        let cur = ks[i].f;
        while (gap > maxGap) {
          const nf = cur + Math.round(gap / 2);
          const nk = { f: nf, type: 'auto', score: 10, detail: 'chèn thích ứng (gap ' + gap + 'f > ' + maxGap + 'f)' };
          out.push(nk); inserted.push(nk);
          gap = ks[i + 1].f - nf; cur = nf;
        }
      }
    }
    out.sort((a, b) => a.f - b.f);
    return { ok: true, keys: out, count: out.length, removed: removed.length, inserted: inserted.length, minGap, maxGap };
  }
  /* Dựng sparse tracks từ danh sách frame key (lấy giá trị thật từ clip gốc). */
  function buildSparseFromKeys(sc, anim, keyFrames, o) {
    o = o || {};
    const frames = Array.from(new Set((keyFrames || []).map(k => typeof k === 'number' ? k : k.f)))
      .map(f => clamp(Math.round(f), 0, anim.n - 1)).sort((a, b) => a - b);
    if (frames[0] !== 0) frames.unshift(0);
    if (frames[frames.length - 1] !== anim.n - 1) frames.push(anim.n - 1);
    const mode = o.mode || 'linear';
    const tracks = [];
    let keptKeys = 0, origKeys = 0;
    const perJoint = [];
    for (const j of sc.joints) {
      const tr = anim.tracks.get(j);
      if (!tr) continue;
      let jk = 0, jt = 0;
      if (tr.r) {
        const keys = frames.map(f => ({ f, v: [tr.r[f * 4], tr.r[f * 4 + 1], tr.r[f * 4 + 2], tr.r[f * 4 + 3]], mode, inT: null, outT: null }));
        tracks.push({ j, ch: 'r', keys, kept: keys.length, total: anim.n });
        jk += keys.length; jt += anim.n;
      }
      if (tr.t) {
        const keys = frames.map(f => ({ f, v: [tr.t[f * 3], tr.t[f * 3 + 1], tr.t[f * 3 + 2]], mode, inT: null, outT: null }));
        tracks.push({ j, ch: 't', keys, kept: keys.length, total: anim.n });
        jk += keys.length; jt += anim.n;
      }
      keptKeys += jk; origKeys += jt;
      perJoint.push({ j, name: sc.nodes[j].name, kept: jk, total: jt });
    }
    return { tracks, mode, rotTolDeg: o.rotTolDeg != null ? o.rotTolDeg : 0.5,
      posTolMm: o.posTolMm != null ? o.posTolMm : 1,
      keptKeys, origKeys, retentionPct: origKeys ? +(100 * keptKeys / origKeys).toFixed(1) : 0, perJoint };
  }
  /* Tìm các (frame, khớp) vượt ngưỡng góc — dùng cho vòng repair của optimize. */
  function findExceeding(sc, orig, rebuilt, tolDeg) {
    const POSE = getPOSE(), Mm = getM();
    const bad = [];
    for (let k = 0; k < orig.n; k++) {
      const pA = POSE.sample(sc, orig, k), pB = POSE.sample(sc, rebuilt, k);
      for (const j of sc.joints) {
        const d = Mm.qangle(pA.r[j], pB.r[j]) * R2D;
        if (d > tolDeg) bad.push({ f: k, j, name: sc.nodes[j].name, deg: +d.toFixed(3) });
      }
    }
    bad.sort((a, b) => b.deg - a.deg);
    return bad;
  }
  /* Tối ưu keyframe: unbake RDP (155) + ÉP GIỮ key quan trọng (contact/impact/
     start/end theo detectKeyframes) → rebuild → đo sai số thật.
     Ngưỡng mặc định rotTolDeg = 0,5° (chuẩn Unbaking đã có trong 155).
     LƯU Ý ĐO THẬT (Attack01): RDP chỉ bảo đảm sai số cho đúng tập chord nó
     chọn — chèn key ép giữ đổi chord nên sai số cục bộ có thể VƯỢT ngưỡng
     (Spine f6: 0,496° → 0,620°). Vì vậy sau khi gộp key ép giữ, hàm chạy
     VÒNG REPAIR: đo lại rebuild, chèn key tại các (frame, khớp) vượt ngưỡng,
     rebuild lại — lặp tối đa 10 lượt cho tới khi maxDeg ≤ ngưỡng. Số lượt
     repair + key chèn thêm được báo cáo rõ; nếu sau 10 lượt vẫn vượt thì
     withinTol = false (không giấu). */
  function optimizeKeyframes(sc, anim, o) {
    o = o || {};
    const AE2 = getAE2();
    if (!AE2) return { ok: false, missing: ['thiếu ANIMEDIT2 (155) — cần unbakeAnim/rebuildFromKeys/rebuildError'] };
    if (!sc || !anim) return { ok: false, missing: ['thiếu rig / clip'] };
    const rotTolDeg = o.rotTolDeg != null ? o.rotTolDeg : 0.5;
    const posTolMm = o.posTolMm != null ? o.posTolMm : 1;
    const mode = o.mode || 'linear';
    const keepTypes = o.keepTypes || ['start', 'end', 'contact', 'impact'];
    const det = detectKeyframes(sc, anim, o);
    const forced = det.ok ? det.keys.filter(k => keepTypes.indexOf(k.type) >= 0).map(k => k.f) : [0, anim.n - 1];
    // baseline: unbake thuần (không ép giữ) — để so sánh.
    const base = AE2.unbakeReport(sc, anim, { rotTolDeg, posTolMm, mode });
    // gộp key ép giữ vào sparse RDP.
    const sparse0 = AE2.unbakeAnim(sc, anim, { rotTolDeg, posTolMm, mode });
    const merged = { tracks: [], mode: sparse0.mode, rotTolDeg: sparse0.rotTolDeg, posTolMm: sparse0.posTolMm, keptKeys: 0, origKeys: sparse0.origKeys, retentionPct: 0, perJoint: [] };
    for (const t of sparse0.tracks) {
      const tr = anim.tracks.get(t.j);
      const have = new Set(t.keys.map(k => k.f));
      const keys = t.keys.map(k => Object.assign({}, k));
      for (const f of forced) {
        if (have.has(f) || f < 0 || f >= anim.n) continue;
        let v = null;
        if (t.ch === 'r' && tr && tr.r) v = [tr.r[f * 4], tr.r[f * 4 + 1], tr.r[f * 4 + 2], tr.r[f * 4 + 3]];
        else if (t.ch === 't' && tr && tr.t) v = [tr.t[f * 3], tr.t[f * 3 + 1], tr.t[f * 3 + 2]];
        if (v) keys.push({ f, v, mode, inT: null, outT: null });
      }
      keys.sort((a, b) => a.f - b.f);
      merged.tracks.push({ j: t.j, ch: t.ch, keys, kept: keys.length, total: t.total });
      merged.keptKeys += keys.length;
    }
    merged.retentionPct = merged.origKeys ? +(100 * merged.keptKeys / merged.origKeys).toFixed(1) : 0;
    let rebuilt = AE2.rebuildFromKeys(sc, anim, merged);
    let err = AE2.rebuildError(sc, anim, rebuilt);
    // Vòng repair: chèn key tại (frame, khớp) vượt ngưỡng rồi rebuild lại.
    let repairPasses = 0, extraKeysAdded = 0;
    while (err.maxDeg > rotTolDeg && repairPasses < 10) {
      repairPasses++;
      const bad = findExceeding(sc, anim, rebuilt, rotTolDeg).slice(0, 8);
      if (!bad.length) break;
      const addByJoint = {};
      for (const b of bad) { (addByJoint[b.j] = addByJoint[b.j] || new Set()).add(b.f); }
      for (const t of merged.tracks) {
        const set = addByJoint[t.j];
        if (!set) continue;
        const tr = anim.tracks.get(t.j);
        const have = new Set(t.keys.map(k => k.f));
        for (const f of set) {
          if (have.has(f)) continue;
          let v = null;
          if (t.ch === 'r' && tr && tr.r) v = [tr.r[f * 4], tr.r[f * 4 + 1], tr.r[f * 4 + 2], tr.r[f * 4 + 3]];
          else if (t.ch === 't' && tr && tr.t) v = [tr.t[f * 3], tr.t[f * 3 + 1], tr.t[f * 3 + 2]];
          if (v) { t.keys.push({ f, v, mode, inT: null, outT: null }); extraKeysAdded++; }
        }
        t.keys.sort((a, b) => a.f - b.f);
        t.kept = t.keys.length;
      }
      merged.keptKeys = merged.tracks.reduce((a, t) => a + t.kept, 0);
      merged.retentionPct = merged.origKeys ? +(100 * merged.keptKeys / merged.origKeys).toFixed(1) : 0;
      rebuilt = AE2.rebuildFromKeys(sc, anim, merged);
      err = AE2.rebuildError(sc, anim, rebuilt);
    }
    const origKeys = merged.origKeys;
    return { ok: true, procedural: true, anim: anim.name, frames: anim.n,
      rotTolDeg, posTolMm, mode, keepTypes: keepTypes.slice(), forcedFrames: forced,
      detectedKeys: det.ok ? det.keys.length : 0,
      baseline: { keptKeys: base.keptKeys, retentionPct: base.retentionPct, maxDeg: base.err.maxDeg, meanDeg: base.err.meanDeg, maxMm: base.err.maxMm },
      kept: { keptKeys: merged.keptKeys, origKeys, retentionPct: merged.retentionPct,
        reductionPct: +(100 - merged.retentionPct).toFixed(1) },
      err, withinTol: err.maxDeg <= rotTolDeg, repairPasses, extraKeysAdded,
      note: 'Tối ưu keyframe procedural: giữ ' + merged.keptKeys + '/' + origKeys + ' key (giảm ' + (100 - merged.retentionPct).toFixed(1) + '%) · rebuild max ' + err.maxDeg + '° (ngưỡng ' + rotTolDeg + '°) · ép giữ ' + forced.length + ' key quan trọng (' + keepTypes.join('/') + ')' + (repairPasses ? ' · repair ' + repairPasses + ' lượt, chèn thêm ' + extraKeysAdded + ' key (RDP không bảo đảm sau khi chèn key ép giữ)' : '') + '.' };
  }

  /* ======================================================================
     §8 — INBETWEENING (Pose A→B, keyframe→keyframe, multi-pose)
     Mode: linear | slerp | bezier | hermite | catmull | motion-aware.
     - Xoay: slerp trực tiếp (linear/slerp) hoặc rotation-vector log/exp
       (bezier/hermite/catmull/motion-aware) với tiếp tuyến từ key kề.
     - Vị trí: lerp / Hermite / Bezier / Catmull-Rom tương ứng.
     - motion-aware: tiếp tuyến co giãn theo vận tốc key kề (velocity-matched)
       + sửa cung đường cho hông (parabol, arcLiftMm) + giữ tiếp xúc chân
       (tùy chọn preserveContact: IK Fix B 149 neo chân về sàn từng frame).
     Đo thật: đầu mút không đổi, sai số góc vs clip gốc, chân giữ/tụt bao nhiêu
     mm, liên tục vận tốc/gia tốc tại mối nối.
     ====================================================================== */
  const INBETWEEN_MODES = {
    linear: { label: 'Linear', use: 'chuyển đều, robot/máy móc, test baseline', rot: 'slerp + t thẳng', pos: 'lerp' },
    slerp: { label: 'Quaternion Slerp', use: 'chuyển tư thế chung, mượt ở 2 đầu (smoothstep)', rot: 'slerp + smoothstep', pos: 'lerp + smoothstep' },
    bezier: { label: 'Bezier', use: 'đòn đánh nhanh, tiếp đất có overshoot (control point)', rot: 'Bezier log-quat', pos: 'Bezier' },
    hermite: { label: 'Hermite', use: 'cần kiểm soát vận tốc đầu/cuối đoạn', rot: 'Hermite log-quat', pos: 'Hermite' },
    catmull: { label: 'Catmull-Rom', use: 'chuỗi nhiều key (đi/chạy), qua đúng mọi key', rot: 'Catmull-Rom log-quat', pos: 'Catmull-Rom' },
    'motion-aware': { label: 'Motion-Aware', use: 'chân trụ giữ sàn, hông theo cung, vận tốc khớp key kề', rot: 'Hermite vận tốc-khớp + arc', pos: 'Hermite + parabol hông' },
  };
  const MODE_IDS = Object.keys(INBETWEEN_MODES);
  /* Gợi ý mode theo loại chuyển động + loại đoạn. */
  function chooseMode(motionType, segmentKind) {
    const mt = String(motionType || '').toLowerCase();
    const sk = String(segmentKind || '').toLowerCase();
    let mode = 'slerp', reason = 'mặc định: chuyển tư thế chung';
    if (/walk|run|sprint|cycle|loop/.test(mt) || /cycle|multi/.test(sk)) { mode = 'catmull'; reason = 'chuỗi nhiều key (đi/chạy) — Catmull-Rom qua đúng mọi key'; }
    else if (/jump|land|impact|fall/.test(mt) || /impact|landing/.test(sk)) { mode = 'bezier'; reason = 'nhảy/tiếp đất có impact — Bezier kiểm soát overshoot'; }
    else if (/attack|punch|kick|sword|hit|strike/.test(mt) || /snap|attack/.test(sk)) { mode = 'bezier'; reason = 'đòn đánh nhanh — Bezier tăng tốc đầu đoạn'; }
    else if (/idle|breath|stand|guard/.test(mt)) { mode = 'slerp'; reason = 'đứng thở/thủ — Slerp mượt, ít dao động'; }
    else if (/contact|plant|foot/.test(sk)) { mode = 'motion-aware'; reason = 'đoạn chân trụ — Motion-Aware giữ tiếp xúc chân'; }
    else if (/transition|blend/.test(sk)) { mode = 'slerp'; reason = 'chuyển tư thế — Slerp + smoothstep'; }
    return { mode, reason, motionType: motionType || null, segmentKind: segmentKind || null, modes: MODE_IDS };
  }
  /* Tiếp tuyến log-quat tại key i (từ key kề trước/sau, chia 2 — Catmull-Rom). */
  function tangentLog(qPrev, q, qNext) {
    const Mm = getM();
    const a = qlogV(Mm.qmul(Mm.qconj(q), qNext));
    const b = qlogV(Mm.qmul(Mm.qconj(q), qPrev));
    return v3scl(v3sub(a, b), 0.5);
  }
  /* Nội suy 1 pose giữa A→B tại u (0..1), có key kề prev/next cho mode spline. */
  function inbetweenPose(sc, poseA, poseB, u, mode, neighbors) {
    const POSE = getPOSE(), Mm = getM(), SK = getSK();
    const p = POSE.clone(poseA);
    const prev = neighbors && neighbors.prev ? neighbors.prev : poseA;
    const next = neighbors && neighbors.next ? neighbors.next : poseB;
    const arcLift = neighbors && neighbors.arcLiftMm != null ? neighbors.arcLiftMm : 0;
    const R = SK ? SK.roles(sc) : {};
    for (const j of sc.joints) {
      const qA = poseA.r[j], qB = poseB.r[j];
      if (mode === 'linear') p.r[j] = Mm.qslerp(qA, qB, u);
      else if (mode === 'slerp') p.r[j] = Mm.qslerp(qA, qB, smooth01(u));
      else {
        // log-space quanh qA: p0=0 tại A, p2 = log(A⁻¹B); tiếp tuyến từ key kề.
        const p0 = qlogV(Mm.qmul(Mm.qconj(qA), prev.r[j]));
        const p2 = qlogV(Mm.qmul(Mm.qconj(qA), qB));
        const p3 = qlogV(Mm.qmul(Mm.qconj(qA), next.r[j]));
        const p1 = [0, 0, 0];
        let v = null;
        if (mode === 'catmull') v = catmullV(p0, p1, p2, p3, u);
        else {
          const m0 = v3scl(v3sub(p2, p0), 0.5);
          const m1 = v3scl(v3sub(p3, p1), 0.5);
          if (mode === 'bezier') {
            const c0 = v3add(p1, v3scl(m0, 1 / 3)), c1 = v3sub(p2, v3scl(m1, 1 / 3));
            v = bezierV(p1, p2, c0, c1, u);
          } else { // hermite + motion-aware (motion-aware co giãn tiếp tuyến theo vận tốc key kề)
            let s0 = 1, s1 = 1;
            if (mode === 'motion-aware') {
              const vPrev = v3len(p0), vNext = v3len(p3);
              const vSeg = v3len(p2);
              s0 = vSeg > 1e-9 ? clamp((vPrev + vSeg) / 2 / vSeg, 0.5, 2) : 1;
              s1 = vSeg > 1e-9 ? clamp((vSeg + vNext) / 2 / vSeg, 0.5, 2) : 1;
            }
            v = hermiteV(p1, p2, v3scl(m0, s0), v3scl(m1, s1), u);
          }
        }
        p.r[j] = Mm.qmul(qA, qexpV(v));
      }
      // vị trí: cùng đường cong trên vector.
      const tA = poseA.t[j], tB = poseB.t[j];
      if (mode === 'linear') p.t[j] = Mm.lerp3(tA, tB, u);
      else if (mode === 'slerp') p.t[j] = Mm.lerp3(tA, tB, smooth01(u));
      else if (mode === 'catmull') p.t[j] = catmullV(prev.t[j], tA, tB, next.t[j], u);
      else {
        const m0 = v3scl(v3sub(tB, prev.t[j]), 0.5);
        const m1 = v3scl(v3sub(next.t[j], tA), 0.5);
        if (mode === 'bezier') {
          const c0 = v3add(tA, v3scl(m0, 1 / 3)), c1 = v3sub(tB, v3scl(m1, 1 / 3));
          p.t[j] = bezierV(tA, tB, c0, c1, u);
        } else p.t[j] = hermiteV(tA, tB, m0, m1, u);
      }
    }
    // motion-aware: sửa cung đường cho hông — parabol theo arcLiftMm (mặc định
    // tự tính: 0 khi chân trụ, ½ chênh cao độ hông khi cả 2 đầu đang bay).
    if (mode === 'motion-aware' && R.hips != null) {
      let lift = arcLift;
      if (!neighbors || neighbors.arcLiftMm == null) {
        const sA = soleHeights(sc, poseA), sB = soleHeights(sc, poseB);
        const airA = sA.ok && (sA.soleL > 2 || sA.soleR > 2), airB = sB.ok && (sB.soleL > 2 || sB.soleR > 2);
        const hA = hipHeightMm(sc, poseA), hB = hipHeightMm(sc, poseB);
        lift = (airA && airB && hA != null && hB != null) ? Math.abs(hA - hB) * 0.5 : 0;
      }
      if (lift > 0.5) p.t[R.hips][1] += (4 * (lift / 1000) * u * (1 - u));
    }
    return p;
  }
  /* Inbetween Pose A→B thành clip mới. preserveContact: sau mỗi frame nội suy,
     neo chân về sàn bằng IK Fix B 149 (chỉ khi cả 2 đầu đều chạm sàn). */
  function inbetween(sc, poseA, poseB, o) {
    o = o || {};
    const POSE = getPOSE();
    if (!POSE) return { ok: false, missing: ['thiếu POSE (10)'] };
    if (!sc || !poseA || !poseB) return { ok: false, missing: ['thiếu rig / pose A / pose B'] };
    const mode = INBETWEEN_MODES[o.mode] ? o.mode : 'slerp';
    const frames = clamp(Math.round(o.frames != null ? o.frames : 30) || 30, 2, 600);
    const fps = o.fps || 30;
    const preserveContact = !!o.preserveContact;
    const name = o.name || ('Inbetween_' + mode + '_' + frames + 'f');
    const anim = POSE.restAnim(sc, frames, fps, name);
    anim.meta = { procedural: true, generator: 'poseplus-245', mode, source: 'procedural — inbetweening, không phải AI, không phải mocap' };
    const AP = getAP();
    const sA = soleHeights(sc, poseA), sB = soleHeights(sc, poseB);
    const contactBoth = sA.ok && sB.ok && sA.soleL != null && sA.soleR != null && sB.soleL != null && sB.soleR != null &&
      sA.soleL <= 2 && sA.soleR <= 2 && sB.soleL <= 2 && sB.soleR <= 2;
    const neighbors = { prev: o.prevPose || poseA, next: o.nextPose || poseB, arcLiftMm: o.arcLiftMm };
    let maxFootDriftMm = 0, contactKept = null;
    const midF = Math.floor(frames / 2);
    let midSoleBefore = null, midSoleAfter = null;
    for (let k = 0; k < frames; k++) {
      const u = frames === 1 ? 1 : k / (frames - 1);
      let p = inbetweenPose(sc, poseA, poseB, u, mode, neighbors);
      if (preserveContact && contactBoth && AP && AP.solveLegsToFloor && k > 0 && k < frames - 1) {
        if (k === midF) midSoleBefore = soleHeights(sc, p);
        try { AP.solveLegsToFloor(sc, p); } catch (e) {}
        if (k === midF) midSoleAfter = soleHeights(sc, p);
      }
      POSE.writeFrame(anim, k, p);
    }
    // đo: đầu mút = A/B chính xác + chân giữa đoạn giữ/tụt bao nhiêu mm.
    const p0 = POSE.sample(sc, anim, 0), pN = POSE.sample(sc, anim, frames - 1);
    const dA = poseSimilarity(sc, poseA, p0), dB = poseSimilarity(sc, poseB, pN);
    if (preserveContact && contactBoth && midSoleBefore && midSoleAfter) {
      const drift = [];
      for (const s of ['L', 'R']) {
        if (midSoleBefore['sole' + s] != null && midSoleAfter['sole' + s] != null)
          drift.push(Math.abs(midSoleAfter['sole' + s] - midSoleBefore['sole' + s]));
      }
      maxFootDriftMm = drift.length ? +Math.max.apply(null, drift).toFixed(2) : 0;
      contactKept = { midFrame: midF, before: midSoleBefore, after: midSoleAfter, maxDriftMm: maxFootDriftMm };
    } else if (preserveContact && !contactBoth) {
      contactKept = { note: 'không giữ tiếp xúc — 1 trong 2 đầu đang bay (đế > 2 mm), preserveContact chỉ áp khi cả 2 đầu chạm sàn' };
    }
    const vc = velocityContinuity(sc, anim, 0, frames - 1);
    return { ok: true, procedural: true, anim, mode, frames, fps, name,
      endsExact: { startMaxDeg: dA.ok ? dA.maxDeg : null, endMaxDeg: dB.ok ? dB.maxDeg : null },
      contactBoth, preserveContact, contactKept,
      velocityContinuity: vc.ok ? vc : null,
      note: 'Inbetween procedural mode ' + mode + ' (' + frames + 'f): đầu mút lệch ' + (dA.ok ? dA.maxDeg : '—') + '°/' + (dB.ok ? dB.maxDeg : '—') + '°' + (contactKept && contactKept.maxDriftMm != null ? ' · chân giữa đoạn trôi ' + contactKept.maxDriftMm + ' mm' : '') + '.' };
  }
  /* Inbetween keyframe→keyframe TRONG clip có sẵn: thay frame giữa f0..f1 bằng
     nội suy mode đã chọn, 2 đầu mút giữ nguyên đúng 0° (như tweenRange 157
     nhưng thêm Bezier/Hermite/Catmull-Rom/Motion-Aware + giữ tiếp xúc chân). */
  function inbetweenKeys(sc, anim, f0, f1, o) {
    o = o || {};
    const POSE = getPOSE(), TL = getTL();
    if (!POSE || !TL) return { ok: false, missing: ['thiếu POSE (10) / TIMELINE (103)'] };
    if (!sc || !anim) return { ok: false, missing: ['thiếu rig / clip'] };
    f0 = clamp(Math.round(f0 != null ? f0 : 0), 0, anim.n - 1);
    f1 = clamp(Math.round(f1 != null ? f1 : anim.n - 1), f0, anim.n - 1);
    if (f1 - f0 < 2) return { ok: false, missing: ['cần ít nhất 3 frame (f1 − f0 ≥ 2) để inbetween'] };
    const mode = INBETWEEN_MODES[o.mode] ? o.mode : 'slerp';
    const poseA = POSE.sample(sc, anim, f0), poseB = POSE.sample(sc, anim, f1);
    const prev = POSE.sample(sc, anim, Math.max(0, f0 - 1));
    const next = POSE.sample(sc, anim, Math.min(anim.n - 1, f1 + 1));
    const out = TL.cloneAnim(anim, (anim.name || 'clip') + '_ib_' + mode);
    out.meta = Object.assign({}, out.meta || {}, { procedural: true, generator: 'poseplus-245', inbetweenMode: mode });
    const sA = soleHeights(sc, poseA), sB = soleHeights(sc, poseB);
    const contactBoth = sA.ok && sB.ok && sA.soleL != null && sA.soleR != null && sB.soleL != null && sB.soleR != null &&
      sA.soleL <= 2 && sA.soleR <= 2 && sB.soleL <= 2 && sB.soleR <= 2;
    const AP = getAP();
    const preserveContact = !!o.preserveContact;
    let maxInteriorDeltaDeg = 0, maxFootDriftMm = 0;
    const midF = Math.floor((f0 + f1) / 2);
    let midSoleBefore = null, midSoleAfter = null;
    for (let k = f0 + 1; k < f1; k++) {
      const u = (k - f0) / (f1 - f0);
      let p = inbetweenPose(sc, poseA, poseB, u, mode, { prev, next, arcLiftMm: o.arcLiftMm });
      if (preserveContact && contactBoth && AP && AP.solveLegsToFloor) {
        if (k === midF) midSoleBefore = soleHeights(sc, p);
        try { AP.solveLegsToFloor(sc, p); } catch (e) {}
        if (k === midF) midSoleAfter = soleHeights(sc, p);
      }
      const before = POSE.sample(sc, anim, k);
      const d = poseSimilarity(sc, before, p);
      if (d.ok && d.maxDeg > maxInteriorDeltaDeg) maxInteriorDeltaDeg = d.maxDeg;
      POSE.writeFrame(out, k, p);
    }
    if (midSoleBefore && midSoleAfter) {
      const drift = [];
      for (const s of ['L', 'R']) {
        if (midSoleBefore['sole' + s] != null && midSoleAfter['sole' + s] != null)
          drift.push(Math.abs(midSoleAfter['sole' + s] - midSoleBefore['sole' + s]));
      }
      maxFootDriftMm = drift.length ? +Math.max.apply(null, drift).toFixed(2) : 0;
    }
    const e0 = poseSimilarity(sc, POSE.sample(sc, anim, f0), POSE.sample(sc, out, f0));
    const e1 = poseSimilarity(sc, POSE.sample(sc, anim, f1), POSE.sample(sc, out, f1));
    return { ok: true, procedural: true, anim: out, f0, f1, mode,
      measured: { endsDeltaDeg: +((e0.ok ? e0.maxDeg : 0) + (e1.ok ? e1.maxDeg : 0)).toFixed(4),
        interiorMaxDeltaDeg: +maxInteriorDeltaDeg.toFixed(3), maxFootDriftMm, contactBoth, preserveContact },
      note: 'Inbetween keyframe f' + f0 + '→f' + f1 + ' mode ' + mode + ': 2 đầu mút lệch ' + ((e0.ok ? e0.maxDeg : 0) + (e1.ok ? e1.maxDeg : 0)).toFixed(4) + '° (phải = 0°) · nội thất đổi tối đa ' + maxInteriorDeltaDeg.toFixed(2) + '°' + (preserveContact && contactBoth ? ' · chân giữa đoạn trôi ' + maxFootDriftMm + ' mm' : '') + '.' };
  }
  /* Inbetween multi-pose: chuỗi pose nối tiếp, mỗi đoạn 1 mode (mặc định theo
     chooseMode). Trả clip liền mạch + đo từng đoạn. */
  function inbetweenMulti(sc, poses, o) {
    o = o || {};
    const POSE = getPOSE();
    if (!POSE) return { ok: false, missing: ['thiếu POSE (10)'] };
    if (!sc || !poses || poses.length < 2) return { ok: false, missing: ['cần ≥ 2 pose để nối'] };
    const fps = o.fps || 30;
    const segFrames = o.framesPerSegment != null ? o.framesPerSegment : 15;
    const modes = o.modes || [];
    const motionType = o.motionType || null;
    const total = (poses.length - 1) * segFrames + 1;
    const name = o.name || ('InbetweenMulti_' + poses.length + 'pose');
    const anim = POSE.restAnim(sc, total, fps, name);
    anim.meta = { procedural: true, generator: 'poseplus-245', mode: 'multi', source: 'procedural — inbetweening, không phải AI, không phải mocap' };
    const segments = [];
    let maxPop = 0, popFrame = -1;
    for (let s = 0; s < poses.length - 1; s++) {
      const mode = modes[s] || (motionType ? chooseMode(motionType, 'multi').mode : 'slerp');
      const prev = s > 0 ? poses[s - 1] : poses[s];
      const next = s + 2 < poses.length ? poses[s + 2] : poses[s + 1];
      const base = s * segFrames;
      for (let k = 0; k <= segFrames; k++) {
        const u = k / segFrames;
        const p = inbetweenPose(sc, poses[s], poses[s + 1], u, mode, { prev, next, arcLiftMm: o.arcLiftMm });
        POSE.writeFrame(anim, base + k, p);
      }
      const d = poseSimilarity(sc, POSE.sample(sc, anim, base), poses[s]);
      segments.push({ index: s, from: s, to: s + 1, mode, frames: segFrames + 1, startMaxDeg: d.ok ? d.maxDeg : null });
      if (base > 0) {
        const j = poseSimilarity(sc, POSE.sample(sc, anim, base - 1), POSE.sample(sc, anim, base));
        if (j.ok && j.maxDeg > maxPop) { maxPop = j.maxDeg; popFrame = base; }
      }
    }
    return { ok: true, procedural: true, anim, frames: total, fps, name, segments,
      maxPopDeg: +maxPop.toFixed(3), popFrame,
      note: 'Inbetween multi-pose procedural: ' + poses.length + ' pose → ' + total + 'f, ' + segments.length + ' đoạn · nhảy góc lớn nhất tại mối nối ' + maxPop.toFixed(2) + '°/frame.' };
  }
  /* Liên tục vận tốc/gia tốc: đo tại 2 biên đoạn (f0/f1) so với trung vị nội thất.
     Trả maxAccelJumpDeg (độ/frame²) — càng nhỏ càng mượt. */
  function velocityContinuity(sc, anim, f0, f1) {
    const POSE = getPOSE(), Mm = getM();
    if (!POSE || !Mm) return { ok: false, missing: ['thiếu POSE/M'] };
    if (!sc || !anim || anim.n < 4) return { ok: false, missing: ['thiếu rig / clip < 4 frame'] };
    f0 = clamp(Math.round(f0 != null ? f0 : 0), 0, anim.n - 1);
    f1 = clamp(Math.round(f1 != null ? f1 : anim.n - 1), f0, anim.n - 1);
    const speed = []; // speed[k] = max góc/frame giữa k và k+1
    for (let k = 0; k < anim.n - 1; k++) {
      const pA = POSE.sample(sc, anim, k), pB = POSE.sample(sc, anim, k + 1);
      let mx = 0;
      for (const j of sc.joints) { const d = Mm.qangle(pA.r[j], pB.r[j]) * R2D; if (d > mx) mx = d; }
      speed.push(mx);
    }
    const accel = speed.map((v, i) => (i === 0 ? 0 : v - speed[i - 1]));
    const interior = accel.slice(Math.max(1, f0 + 1), Math.max(f0 + 2, f1)).map(Math.abs).sort((a, b) => a - b);
    const med = interior.length ? interior[Math.floor(interior.length / 2)] : 0;
    const jumps = [];
    for (const f of [f0, f1]) {
      if (f >= 1 && f < accel.length) jumps.push({ frame: f, accelDeg: +accel[f].toFixed(3), jumpVsMedianDeg: +(Math.abs(Math.abs(accel[f]) - med)).toFixed(3) });
    }
    const maxJump = jumps.length ? Math.max.apply(null, jumps.map(j => j.jumpVsMedianDeg)) : 0;
    return { ok: true, maxAccelJumpDeg: +maxJump.toFixed(3), medianInteriorAccelDeg: +med.toFixed(3),
      maxSpeedDegPerFrame: +Math.max.apply(null, speed).toFixed(2), boundaries: jumps,
      note: 'Liên tục vận tốc: nhảy gia tốc tại biên tối đa ' + maxJump.toFixed(2) + '°/frame² (trung vị nội thất ' + med.toFixed(2) + '°/frame²).' };
  }
  /* So inbetween vs clip gốc dày: sai số góc (dùng ANIMEDIT2.rebuildError) +
     trôi tiếp xúc chân (đế chân mm) + liên tục vận tốc. */
  function measureInbetween(sc, refAnim, testAnim, o) {
    o = o || {};
    const AE2 = getAE2();
    if (!sc || !refAnim || !testAnim) return { ok: false, missing: ['thiếu rig / clip gốc / clip inbetween'] };
    if (refAnim.n !== testAnim.n) return { ok: false, missing: ['2 clip khác số frame (' + refAnim.n + ' ≠ ' + testAnim.n + ') — cần cùng frame để so'] };
    let angleErr = null;
    if (AE2 && AE2.rebuildError) { try { angleErr = AE2.rebuildError(sc, refAnim, testAnim); } catch (e) { angleErr = null; } }
    // trôi đế chân: max |sole(test) − sole(ref)| từng frame, từng chân.
    let maxSoleDriftMm = 0, worstFrame = -1, worstSide = '';
    for (let k = 0; k < refAnim.n; k++) {
      const POSE = getPOSE();
      const sR = soleHeights(sc, POSE.sample(sc, refAnim, k));
      const sT = soleHeights(sc, POSE.sample(sc, testAnim, k));
      if (!sR.ok || !sT.ok) break;
      for (const s of ['L', 'R']) {
        if (sR['sole' + s] == null || sT['sole' + s] == null) continue;
        const d = Math.abs(sT['sole' + s] - sR['sole' + s]);
        if (d > maxSoleDriftMm) { maxSoleDriftMm = d; worstFrame = k; worstSide = s; }
      }
    }
    const vc = velocityContinuity(sc, testAnim, 0, testAnim.n - 1);
    return { ok: true, procedural: true, refAnim: refAnim.name, testAnim: testAnim.name, frames: refAnim.n,
      angleErr, maxSoleDriftMm: +maxSoleDriftMm.toFixed(2), worstSoleFrame: worstFrame, worstSoleSide: worstSide,
      velocityContinuity: vc.ok ? vc : null,
      note: 'So inbetween vs gốc: sai số góc tối đa ' + (angleErr ? angleErr.maxDeg + '°' : '—') + ' · đế chân trôi tối đa ' + maxSoleDriftMm.toFixed(2) + ' mm @f' + worstFrame + ' (' + worstSide + ').' };
  }

  /* ---------------- self-check ---------------- */
  function selfCheck(sc) {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    const AP = getAP(), POSE = getPOSE();
    if (!sc || !sc.nodes) { row('Có rig để kiểm', false, 'sc null'); return { pass: 0, fail: 1, checks }; }
    row('AUTOPOSE (149) đã nạp', !!AP, AP ? '5 tư thế' : 'thiếu 149');
    row('POSELIB (153) đã nạp', !!getPL(), getPL() ? 'carong-pose v1' : 'thiếu 153');
    row('AUTOPOSEFINGERS (151) đã nạp', !!getFG(), getFG() ? FG_FORM_COUNT() : 'thiếu 151');
    row('ANIMEDIT2 (155) đã nạp', !!getAE2(), getAE2() ? 'unbake/rebuild sẵn' : 'thiếu 155');
    row('TIMELINE (103) đã nạp', !!getTL(), getTL() ? 'createClip/applyKeys sẵn' : 'thiếu 103');
    function FG_FORM_COUNT() { try { return getFG().formIds().length + ' hình tay'; } catch (e) { return 'không đếm được'; } }
    if (!AP || !POSE) { const pass = checks.filter(c => c.ok).length; return { pass, fail: checks.length - pass, checks }; }
    // §6: variation seeded
    const base = AP.applyPose(sc, 'chien_dau', {});
    if (base.ok) {
      const v1 = variations(sc, base.pose, { count: 3, seed: 42, amplitudeDeg: 12 });
      const v2 = variations(sc, base.pose, { count: 3, seed: 42, amplitudeDeg: 12 });
      const v3 = variations(sc, base.pose, { count: 3, seed: 7, amplitudeDeg: 12 });
      let sameDeg = null, diffDeg = null;
      if (v1.ok && v2.ok) { const s = poseSimilarity(sc, v1.variants[0].pose, v2.variants[0].pose); sameDeg = s.ok ? s.maxDeg : null; }
      if (v1.ok && v3.ok) { const s = poseSimilarity(sc, v1.variants[0].pose, v3.variants[0].pose); diffDeg = s.ok ? s.maxDeg : null; }
      row('§6 variation cùng seed → giống hệt (maxDeg = 0°)', v1.ok && sameDeg === 0, 'cùng seed lệch ' + sameDeg + '°');
      row('§6 variation khác seed → khác pose', v1.ok && diffDeg != null && diffDeg > 0.5, 'khác seed lệch ' + diffDeg + '°');
      const mir = mirrorPose(sc, base.pose, {});
      const mir2 = mir.ok ? mirrorPose(sc, mir.pose, {}) : null;
      const rt = mir2 && mir2.ok ? poseSimilarity(sc, base.pose, mir2.pose) : null;
      row('§6 mirror 2 lần → về pose gốc', !!rt && rt.ok && rt.maxDeg < 1, rt ? ('gương kép lệch ' + rt.maxDeg + '°') : 'không gương được');
      const bl0 = blendPoses(sc, base.pose, base.pose, 0, {});
      const bl1 = blendPoses(sc, base.pose, base.pose, 1, {});
      row('§6 blend w=0/1 → đúng đầu mút', bl0.ok && bl1.ok, 'w=0/1 trên cùng pose');
      const sc0 = scorePose(sc, base.pose, {});
      row('§6 chấm pose thế thủ 0–100', sc0.ok && sc0.score >= 0 && sc0.score <= 100,
        sc0.ok ? ('điểm ' + sc0.score + ' (' + sc0.grade + ') · ' + sc0.weightsUsed.join('/') ) : (sc0.missing || []).join('; '));
      const sv = addHistory(sc, base.pose, { name: 'Thế thủ test', source: 'selfcheck' });
      const rs = sv.ok ? restoreHistory(sc, sv.id) : null;
      const dH = rs && rs.ok ? poseSimilarity(sc, base.pose, rs.pose) : null;
      row('§6 lịch sử pose: lưu → khôi phục lệch 0°', !!dH && dH.ok && dH.maxDeg === 0, dH ? ('khôi phục lệch ' + dH.maxDeg + '°') : 'không khôi phục được');
      if (sv.ok) removeHistory(sv.id);
      // pose từ plan (contract 241 — plan plain object, không cần module 241)
      const plan = { id: 'selfcheck-plan', prompt: 'đấm thẳng', source: 'procedural', model: null,
        action: 'punch', character: 'monk', params: { duration: 1, fps: 30, speed: 1, strength: 1, style: 'shaolin', loop: false, rootMotion: false, weapon: null },
        phases: [], keyPoses: [{ poseId: 'chien_dau', at: 0 }, { preset: 'punch_R', at: 0.5 }, { poseId: 'chien_dau', at: 1 }],
        joints: {}, rootTrajectory: null, contacts: [], timing: {}, transitions: [], finalPose: { poseId: 'chien_dau' }, validation: {} };
      const pf = poseFromPlan(sc, plan, {});
      row('§6 pose từ Motion Plan (3 key pose)', pf.ok && pf.count >= 3, pf.ok ? (pf.count + ' key pose') : (pf.missing || []).join('; '));
    } else row('§6 (cần thế thủ)', false, 'không áp được thế thủ');
    // §7 + §8 trên clip Walk/Attack của 159 (nếu có) — fallback: clip AutoPose chạy.
    const CS12 = getCS12();
    let walkAnim = null, attackAnim = null;
    if (CS12) {
      try { const w = CS12.buildClipDef(sc, CS12.clipDef('walk'), {}); if (w.ok) walkAnim = w.anim; } catch (e) {}
      try { const a = CS12.buildClipDef(sc, CS12.clipDef('attack01'), {}); if (a.ok) attackAnim = a.anim; } catch (e) {}
    }
    if (!walkAnim) { const c = AP.buildPoseClip(sc, 'chay', { loop: false }); if (c.ok) walkAnim = c.anim; }
    if (walkAnim) {
      const det = detectKeyframes(sc, walkAnim, {});
      row('§7 phát hiện keyframe trên clip Walk (' + walkAnim.n + 'f)', det.ok && det.count >= 3,
        det.ok ? (det.count + ' key: ' + Object.keys(det.byType).map(t => t + ' ' + det.byType[t]).join(', ')) : (det.missing || []).join('; '));
      const opt = optimizeKeyframes(sc, walkAnim, { rotTolDeg: 0.5 });
      row('§7 tối ưu keyframe Walk: giảm key, rebuild ≤ 0,5°', opt.ok && opt.withinTol,
        opt.ok ? ('giữ ' + opt.kept.keptKeys + '/' + opt.kept.origKeys + ' key (giảm ' + opt.kept.reductionPct + '%) · rebuild max ' + opt.err.maxDeg + '°') : (opt.missing || []).join('; '));
      if (attackAnim) {
        const modes = ['linear', 'slerp', 'catmull'];
        for (const md of modes) {
          const ib = inbetween(sc, POSE.sample(sc, attackAnim, 0), POSE.sample(sc, attackAnim, attackAnim.n - 1), { frames: 15, mode: md });
          row('§8 inbetween ' + md + ' 15f: đầu mút đúng 0°', ib.ok && ib.endsExact.startMaxDeg < 0.01 && ib.endsExact.endMaxDeg < 0.01,
            ib.ok ? ('đầu mút ' + ib.endsExact.startMaxDeg + '°/' + ib.endsExact.endMaxDeg + '°') : (ib.missing || []).join('; '));
        }
        const ibC = inbetween(sc, POSE.sample(sc, attackAnim, 0), POSE.sample(sc, attackAnim, attackAnim.n - 1), { frames: 15, mode: 'motion-aware', preserveContact: true });
        row('§8 motion-aware + giữ tiếp xúc chân', ibC.ok, ibC.ok ? (ibC.contactKept && ibC.contactKept.maxDriftMm != null ? ('chân giữa đoạn trôi ' + ibC.contactKept.maxDriftMm + ' mm') : (ibC.contactKept && ibC.contactKept.note ? ibC.contactKept.note : 'không đo được')) : (ibC.missing || []).join('; '));
      } else row('§8 (cần clip Attack 159)', false, 'không sinh được attack01');
    } else row('§7/§8 (cần clip Walk)', false, 'không sinh được clip Walk');
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { pass, fail, checks };
  }

  const HOOK_SPEC = [
    'POSEPLUS.variations(sc, basePose, {count, seed, amplitudeDeg, parts, mirrorChance, handForm}) — §6: N biến thể pose có kiểm soát, SEEDED (cùng seed → giống hệt).',
    'POSEPLUS.randomizePose(sc, basePose, seed, {amplitudeDeg, parts, handForm}) — §6: 1 pose ngẫu nhiên tái lập được.',
    'POSEPLUS.mirrorPose(sc, pose) — §6: lật gương trái↔phải (POSE.mirrorPose); mirror 2 lần về gốc.',
    'POSEPLUS.blendPoses(sc, poseA, poseB, w) / interpolatePose(sc, poseA, poseB, t, mode) — §6: trộn/nội suy 2 pose (CASCADEUR.interpolatePoses).',
    'POSEPLUS.matchPose(sc, targetPose, candidates) — §6: tìm pose giống nhất theo góc khớp (meanDeg/maxDeg).',
    'POSEPLUS.scorePose(sc, pose) — §6: chấm 0–100 theo phép đo 149/151 (thăng bằng 30/giới hạn 25/tiếp xúc 20/ổn định 15/tay 10, chia lại trọng số khi thiếu).',
    'POSEPLUS.addHistory/listHistory/restoreHistory/removeHistory/clearHistory — §6: lịch sử pose (bộ nhớ).',
    'POSEPLUS.poseFromPlan(sc, plan) — §6: pose từ Motion Plan (contract 241, plain object — không cần module 241); poseFromCurrent(sc, pose) — chụp từ skeleton; keyPosesFromAnim(sc, anim) — key pose từ clip.',
    'POSEPLUS.detectKeyframes(sc, anim, {minGap, dirThrDeg}) — §7: phát hiện keyframe từ motion (start/end/contact/impact/velocity-peak/direction/anticipation/follow-through/recovery).',
    'POSEPLUS.addKey/removeKey/moveKey/duplicateKey/mirrorKeys/blendKeys/replaceKey/batchKeys/keyDensity/adaptiveSpacing — §7: sửa keyframe + mật độ/khoảng cách thích ứng.',
    'POSEPLUS.optimizeKeyframes(sc, anim, {rotTolDeg:0.5, posTolMm:1, keepTypes}) — §7: unbake RDP (155) + ÉP GIỮ key quan trọng → rebuild, đo sai số thật (ngưỡng 0,5°).',
    'POSEPLUS.inbetween(sc, poseA, poseB, {mode, frames, preserveContact}) — §8: Pose A→B, 6 mode (linear/slerp/bezier/hermite/catmull/motion-aware).',
    'POSEPLUS.inbetweenKeys(sc, anim, f0, f1, {mode, preserveContact}) — §8: keyframe→keyframe trong clip, đầu mút đúng 0°.',
    'POSEPLUS.inbetweenMulti(sc, poses, {modes, framesPerSegment}) — §8: nối nhiều pose.',
    'POSEPLUS.chooseMode(motionType, segmentKind) — §8: gợi ý mode theo loại chuyển động/đoạn.',
    'POSEPLUS.measureInbetween(sc, refAnim, testAnim) / velocityContinuity(sc, anim, f0, f1) — §8: đo sai số góc + trôi chân + liên tục vận tốc.',
    'POSEPLUS.selfCheck(sc) — tự kiểm toàn bộ §6/§7/§8 trên rig.',
  ];
  const PANEL_SPEC = 'UI 246_ui_aigen_poseplus.js tự mount panel #pkbox vào pane #p-pose (sau #apbox/#poselibbox nếu có; fallback: cuối #p-pose). Global: window.BVHAPP.POSEPLUS. Tích hợp (đội tích hợp làm, KHÔNG sửa file này): thêm 2 entry vào NEW_MODULES trong build-carong.py sau entry 244 — { file: "src/245_aigen_poseplus.js", key: "POSEPLUS", label: "Auto Pose+/Keyframe/Inbetweening (procedural — Đội 4)" } và { file: "src/246_ui_aigen_poseplus.js", key: null, label: "UI Pose+/Keyframe/Inbetweening (tab Pose — Đội 4)" } — rồi chạy python3 build-carong.py; KHÔNG thêm thẻ <script> tĩnh (build-carong.py gỡ thẻ static 94+). Nối sau: áp pose qua A.quickEdit (mẫu 150), tạo clip qua TIMELINE.createClip + sc.anims.push + A.setAnim.';

  return { VERSION, PROCEDURAL_NOTE, NO_AI_KEY_NOTE,
    hashSeed, mulberry32, poseSimilarity, poseDiffMax, soleHeights, hipHeightMm,
    // §6
    variations, randomizePose, mirrorPose, blendPoses, interpolatePose, matchPose, scorePose,
    SCORE_WEIGHTS, addHistory, listHistory, restoreHistory, removeHistory, clearHistory,
    poseFromPlan, poseFromCurrent, keyPosesFromAnim,
    // §7
    KEY_PRIORITY, detectKeyframes, cloneKeys, addKey, removeKey, moveKey, duplicateKey,
    mirrorKeys, blendKeys, replaceKey, batchKeys, keyDensity, adaptiveSpacing,
    buildSparseFromKeys, optimizeKeyframes, findExceeding,
    // §8
    INBETWEEN_MODES, MODE_IDS, chooseMode, inbetweenPose, inbetween, inbetweenKeys,
    inbetweenMulti, velocityContinuity, measureInbetween,
    selfCheck, HOOK_SPEC, PANEL_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.POSEPLUS = POSEPLUS;
