"use strict";
/* ===================================================================================
   177_cleanup2.js — MOTION CLEANUP v2 (Đội 177/178, CaRông / Video Mocap Studio)
   Module CLEANUP2 — logic thuần, KHÔNG chạm DOM. Bọc an toàn lên 137_mocapedit.js
   (Đội 18), sửa đúng 3 nguyên nhân làm tổng lỗi TĂNG trong MOCAP-CLEANUP-REPORT
   §1.5 (clip thật video_mocap.bvh 240f: gốc 249 lỗi → Kalman 306, OneEuro 323,
   SG 394; delegate không unwrap làm jitter tệ -62,5%):

   BẪY ĐÃ BIẾT (không lặp lại):
     1. Bộ lọc tạo thêm jumps (+23): lọc kênh Euler gần gimbal lock làm méo quat.
        → 177 lọc MIỀN QUATERNION (chordal, không qua Euler) theo mặc định; đường
        Euler chỉ dùng 137 filterAnim (đã unwrap) và có guard từng khớp.
     2. footSlideRemove('hips') đổi trượt lấy root-motion (+40 lỗi root).
        → 177 làm mượt THÊM vector bù hông (cửa sổ Gauss rộng + kẹp slew từng
        frame) rồi mới đo lại; bước nào cũng qua gate tổng lỗi.
     3. footlock / ikCorrectFeet tìm 0 đoạn chạm (ngưỡng 30 mm cố định trên đế
        ≠ ngưỡng tỉ lệ theo chiều cao của measureFootSlide).
        → 177 thống nhất ngưỡng chạm = MOCAPX.contactTolInfo (107), cho phép
        đoạn chạm 1 frame, solver FABRIK.
   NGUYÊN TẮC (spec §7):
     · Unwrap TRƯỚC mọi filter; guard từ chối mọi delegate ngoài (chỉ dùng bộ
       lọc nội bộ đã unwrap / miền quaternion — không gọi hàm của file chết 123,
       không gọi solver 2-bone của module 98).
     · Strength + confidence cho TỪNG đề xuất sửa (129 chưa có — thêm mới ở đây).
     · Undo/Redo cho cleanup: nối CORE CommandManager (117, MAX_UNDO 100); khi
       CORE chưa nạp thì stack nội bộ cùng ngữ nghĩa. Sửa TRÊN BẢN SAO, không
       bao giờ sửa animation gốc (quy tắc 130_ui_qarepair.js:154).
     · Batch cleanup (nhiều clip) + chuẩn before/after: đo detectIssues +
       jitter + trượt TRƯỚC/SAU từng clip; chỉ giữ bản cleanup khi tổng lỗi
       KHÔNG tăng (gate từng bước + gate từng clip).
     · Mọi tác vụ nặng có progress % + ETA + nút hủy (cancel token).
     · Không giả lập AI. Không bịa số: confidence nào cũng tính từ số đo thật.
   DÙNG LẠI (không viết lại):
     · 137 MOCAPEDIT: detectIssues (12 loại), filterAnim (Euler unwrap),
       fixFlips, slerpFillGaps, groundProject, ikCorrectFeet, removeFootSlide,
       kalman1D / oneEuro1D / savitzkyGolay1D, cloneAnim, mmPerUnit.
     · 107 MOCAPX: measureJitter / measureFootSlide / measureFloorPen /
       footSlideRemove / jitterReduce / contactTolInfo / cloneAnim.
     · 157 ANIMEDIT: hasEulerWrap (mẫu chặn delegate khi có wrap).
     · 129 QAREPAIR: detectErrors / proposeRepairs / applyRepair (gộp đề xuất,
       gắn confidence; áp qua applyRepair khi duyệt).
     · 117 CORE: createCommands (CommandManager) cho undo/redo.
     · 94 CONSTRAINTS2: addPin / applyPinsToClip / removePin (solver FABRIK).
   =================================================================================== */
const CLEANUP2 = (() => {
  const VERSION = '177.0-cleanup2-1';
  const MAX_UNDO = 100;
  /* Tra cứu module khác (mẫu 137_mocapedit.js: const top-level trong classic
     script chỉ sống trong global LEXICAL scope — dùng typeof từng tên). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'MOCAPEDIT': return typeof MOCAPEDIT !== 'undefined' ? MOCAPEDIT : undefined;
    case 'ANIMEDIT': return typeof ANIMEDIT !== 'undefined' ? ANIMEDIT : undefined;
    case 'QAREPAIR': return typeof QAREPAIR !== 'undefined' ? QAREPAIR : undefined;
    case 'CORE': return typeof CORE !== 'undefined' ? CORE : undefined;
    case 'FOOTLOCK': return typeof FOOTLOCK !== 'undefined' ? FOOTLOCK : undefined;
    case 'CONSTRAINTS2': return typeof CONSTRAINTS2 !== 'undefined' ? CONSTRAINTS2 : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('CLEANUP2 cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const gM = () => need(has('M'), 'M (01_math.js)');
  const gME = () => need(has('MOCAPEDIT'), 'MOCAPEDIT (137_mocapedit.js)');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const clamp01 = x => clamp(x == null || !Number.isFinite(x) ? 0 : x, 0, 1);
  const r2d = x => x * 180 / Math.PI;
  const r1 = x => +x.toFixed(1), r2 = x => +x.toFixed(2), r3 = x => +x.toFixed(3);

  /* ================= 0 · HASH + SNAPSHOT (kiểm undo/redo bằng số) ========== */
  /* Hash FNV-1a trên track đã lượng tử hoá (1e-4) — đủ nhạy để phát hiện 1
     frame đổi, đủ ổn định để so sánh trước/sau undo. */
  function hashAnim(anim) {
    let h = 0x811c9dc5;
    if (!anim || !anim.tracks) return 'empty';
    const mix = v => {
      const q = (Math.round(v * 1e4) | 0) >>> 0;
      for (let s = 0; s < 4; s++) { h ^= (q >>> (s * 8)) & 0xff; h = Math.imul(h, 0x01000193) >>> 0; }
    };
    const keys = [...anim.tracks.keys()].sort((a, b) => a - b);
    for (const j of keys) {
      const tr = anim.tracks.get(j);
      h ^= j; h = Math.imul(h, 0x01000193) >>> 0;
      if (tr.r) for (let i = 0; i < tr.r.length; i++) mix(tr.r[i]);
      if (tr.t) for (let i = 0; i < tr.t.length; i++) mix(tr.t[i]);
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  /* Chụp / khôi phục track (cùng định dạng POSE.snapshot — 117_core.js:206). */
  function snapshotTracks(anim) {
    const snap = new Map();
    if (!anim || !anim.tracks) return snap;
    anim.tracks.forEach((tr, j) => snap.set(j, { r: tr.r ? tr.r.slice() : null, t: tr.t ? tr.t.slice() : null }));
    return snap;
  }
  function restoreTracks(anim, snap) {
    snap.forEach((s, j) => {
      if (!s) { anim.tracks.delete(j); return; }
      const tr = anim.tracks.get(j) || {};
      if (s.r) tr.r = s.r.slice(); else delete tr.r;
      if (s.t) tr.t = s.t.slice(); else delete tr.t;
      anim.tracks.set(j, tr);
    });
  }

  /* ================= 1 · EULER WRAP — KIỂM + GUARD ========================== */
  /* Đếm bước nhảy >170° giữa 2 frame kề trên 1 kênh Euler THÔ (chưa unwrap) —
     đúng phương pháp 157 hasEulerWrap. DÙNG LẠI ANIMEDIT.hasEulerWrap khi có;
     bản nội bộ dùng POSE.localEuler (không unwrap) để không tự xoá dấu wrap. */
  function checkEulerWrap(sc, anim, thr = 170) {
    const AE = has('ANIMEDIT');
    if (AE && typeof AE.hasEulerWrap === 'function') {
      try { return AE.hasEulerWrap(sc, anim, thr); } catch (e) { /* rơi xuống bản nội bộ */ }
    }
    const POSE = need(has('POSE'), 'POSE (10_pose.js)');
    let wraps = 0, worstJump = 0, worstJoint = null, worstFrame = 0;
    for (const j of sc.joints) {
      let prev = null;
      for (let k = 0; k < anim.n; k++) {
        const e = POSE.localEuler(POSE.sample(sc, anim, k), j);
        if (prev) for (let c = 0; c < 3; c++) {
          const d = Math.abs(e[c] - prev[c]);
          if (d > worstJump) { worstJump = d; worstJoint = sc.nodes[j].name; worstFrame = k; }
          if (d > thr) wraps++;
        }
        prev = e;
      }
    }
    return { wraps, worstJump: +worstJump.toFixed(1), worstJoint, worstFrame, hasWrap: wraps > 0 };
  }

  /* ================= 2 · ĐO CHUẨN BEFORE/AFTER =============================== */
  /* 1 lần đo gộp: detectIssues 137 (12 loại) + jitter/trượt/lún/root trong
     summary của nó. Mọi bước pipeline + batch + UI đều dùng chung hàm này. */
  function measureStandard(sc, anim, o = {}) {
    const ME = gME();
    const det = ME.detectIssues(sc, anim, o);
    if (!det.ok) return { ok: false, missing: det.missing, issues: null };
    const s = det.summary;
    return { ok: true, issues: det.totalIssues, counts: det.counts,
      jitterMean: s.jitterMeanDegPerFrame, jitterWorst: s.jitterWorstDegPerFrame,
      slideWorstMm: s.footSlideWorstMaxRunMm,
      penMm: s.floorPenMm, rootMaxSpeed: s.rootMaxSpeedMmPerSec,
      yawRangeDeg: s.yawRangeDeg, det };
  }
  function pickSummary(m) {
    if (!m || !m.ok) return { ok: false, issues: null };
    return { ok: true, issues: m.issues, counts: m.counts,
      jitterMean: m.jitterMean, jitterWorst: m.jitterWorst,
      slideWorstMm: m.slideWorstMm, penMm: m.penMm,
      rootMaxSpeed: m.rootMaxSpeed, yawRangeDeg: m.yawRangeDeg };
  }
  /* Đo từ detectIssues đã có (tránh chạy lại cả bộ detector chỉ để lấy số
     trước — detectIssues 240f tốn ~9 s vì worldAt lặp lại nhiều lần). */
  function measureFromDet(det) {
    if (!det || !det.ok) return { ok: false, missing: det ? det.missing : ['không có detectIssues'], issues: null };
    const s = det.summary;
    return { ok: true, issues: det.totalIssues, counts: det.counts,
      jitterMean: s.jitterMeanDegPerFrame, jitterWorst: s.jitterWorstDegPerFrame,
      slideWorstMm: s.footSlideWorstMaxRunMm,
      penMm: s.floorPenMm, rootMaxSpeed: s.rootMaxSpeedMmPerSec,
      yawRangeDeg: s.yawRangeDeg, det };
  }

  /* ================= 3 · TỐC ĐỘ GÓC CỤC BỘ + SPIKE =========================== */
  /* Tốc độ góc cục bộ (°/frame) của 1 khớp — cùng ngưỡng với 137 detectJumps
     (max(4×trung vị, 15°)) nhưng tính trên quat cục bộ để guard từng khớp
     không phải chạy lại detectIssues cả clip. */
  function localSpeeds(anim, j) {
    const M = gM();
    const tr = anim.tracks.get(j);
    if (!tr || !tr.r || anim.n < 2) return null;
    const s = [];
    for (let k = 1; k < anim.n; k++) {
      const a = Array.from(tr.r.subarray((k - 1) * 4, k * 4));
      const b = Array.from(tr.r.subarray(k * 4, k * 4 + 4));
      s.push(r2d(M.qangle(a, b)));
    }
    return s;
  }
  /* Số frame nhảy từng khớp (local) — dùng cho guard từng khớp của safeFilter. */
  function localJumpCounts(anim) {
    const M = gM();
    const out = new Map();
    if (!anim.tracks) return out;
    anim.tracks.forEach((tr, j) => {
      if (!tr.r) return;
      const s = localSpeeds(anim, j);
      if (!s || s.length < 3) return;
      const med = M.median(s);
      const thr = Math.max(4 * med, 15);
      let count = 0;
      for (const v of s) if (v > thr) count++;
      out.set(j, { count, median: +med.toFixed(2), thr: +thr.toFixed(2) });
    });
    return out;
  }
  /* Phân tích spike: frame nhảy tốc độ VÀ lệch khỏi đường mượt (SLERP 2 frame
     kề) — phân biệt nhiễu spike với động tác nhanh thật (động tác thật nằm
     trên đường mượt, không lệch). */
  function analyzeSpikes(sc, anim) {
    const M = gM();
    const perJoint = [];
    let candidates = 0, confirmed = 0;
    for (const j of sc.joints) {
      const tr = anim.tracks.get(j);
      if (!tr || !tr.r || anim.n < 3) continue;
      const s = localSpeeds(anim, j);
      const med = M.median(s);
      const thr = Math.max(4 * med, 15);
      const frames = [];
      for (let k = 1; k < anim.n - 1; k++) {
        if (!(s[k - 1] > thr || s[k] > thr)) continue;
        candidates++;
        const a = Array.from(tr.r.subarray((k - 1) * 4, k * 4));
        const b = Array.from(tr.r.subarray((k + 1) * 4, (k + 1) * 4 + 4));
        const mid = M.qslerp(a, b, 0.5);
        const cur = Array.from(tr.r.subarray(k * 4, k * 4 + 4));
        const dev = r2d(M.qangle(cur, mid));
        if (dev > thr * 0.5) {
          confirmed++;
          frames.push({ frame: k, dev: +dev.toFixed(1), speedIn: +s[k - 1].toFixed(1), speedOut: +s[k].toFixed(1) });
        }
      }
      if (frames.length) perJoint.push({ joint: sc.nodes[j].name, jointIndex: j, thr: +thr.toFixed(1), median: +med.toFixed(2), frames });
    }
    return { candidates, confirmed, perJoint,
      isolatedRatio: candidates ? +(confirmed / candidates).toFixed(3) : 0 };
  }
  /* Sửa spike: frame spike → SLERP 2 frame kề, blend theo strength (0 = giữ
     nguyên, 1 = thay hẳn). Chỉ sửa frame đã xác nhận lệch đường mượt.
     Gate toàn clip (mặc định bật): sửa xong mà tổng lỗi TĂNG (đo bằng
     detectIssues — tốc độ thế giới khác tốc độ cục bộ nên spike cục bộ sửa
     xong vẫn có thể sinh nhảy thế giới mới) thì hoàn lại bản gốc. */
  function repairSpikes(sc, anim, o = {}) {
    const M = gM(), ME = gME();
    const strength = clamp(o.strength == null ? 1 : o.strength, 0, 1);
    const analysis = analyzeSpikes(sc, anim);
    const out = ME.cloneAnim(anim, (anim.name || 'clip') + '_despike');
    let fixed = 0;
    for (const pj of analysis.perJoint) {
      const tr = out.tracks.get(pj.jointIndex);
      if (!tr || !tr.r) continue;
      for (const f of pj.frames) {
        const k = f.frame;
        const a = Array.from(tr.r.subarray((k - 1) * 4, k * 4));
        const b = Array.from(tr.r.subarray((k + 1) * 4, (k + 1) * 4 + 4));
        const target = M.qslerp(a, b, 0.5);
        const cur = Array.from(tr.r.subarray(k * 4, k * 4 + 4));
        tr.r.set(M.qslerp(cur, target, strength), k * 4);
        fixed++;
      }
    }
    /* Liên tục quaternion sau sửa (đổi dấu khi dot < 0) — như 129 repairRotation. */
    out.tracks.forEach(tr => {
      if (!tr.r) return;
      for (let k = 1; k < out.n; k++) {
        let d = 0;
        for (let c = 0; c < 4; c++) d += tr.r[k * 4 + c] * tr.r[(k - 1) * 4 + c];
        if (d < 0) for (let c = 0; c < 4; c++) tr.r[k * 4 + c] *= -1;
      }
    });
    const confidence = analysis.candidates ? analysis.isolatedRatio : 0;
    if (o.gate !== false && fixed > 0) {
      const before = o._beforeMeasure || measureStandard(sc, anim);
      const after = measureStandard(sc, out);
      if (after.issues > before.issues) {
        return { ok: true, anim: ME.cloneAnim(anim, anim.name), strength, fixedFrames: fixed,
          candidates: analysis.candidates, confirmed: analysis.confirmed,
          perJoint: analysis.perJoint, confidence: +confidence.toFixed(3),
          reverted: true, filteredIssues: after.issues,
          before: pickSummary(before), after: pickSummary(before),
          note: 'Sửa spike làm tổng lỗi tăng ' + before.issues + ' → ' + after.issues + ' nên HOÀN LẠI bản gốc (gate toàn clip)' };
      }
      return { ok: true, anim: out, strength, fixedFrames: fixed,
        candidates: analysis.candidates, confirmed: analysis.confirmed,
        perJoint: analysis.perJoint, confidence: +confidence.toFixed(3),
        reverted: false, before: pickSummary(before), after: pickSummary(after),
        note: 'Spike = frame nhảy tốc độ > max(4×trung vị, 15°) VÀ lệch khỏi SLERP 2 frame kề > ½ ngưỡng — chỉ sửa frame lệch đường mượt, không sửa động tác nhanh thật.' };
    }
    return { ok: true, anim: out, strength, fixedFrames: fixed,
      candidates: analysis.candidates, confirmed: analysis.confirmed,
      perJoint: analysis.perJoint, confidence: +confidence.toFixed(3),
      note: 'Spike = frame nhảy tốc độ > max(4×trung vị, 15°) VÀ lệch khỏi SLERP 2 frame kề > ½ ngưỡng — chỉ sửa frame lệch đường mượt, không sửa động tác nhanh thật.' };
  }

  /* ================= 4 · BLEND THEO STRENGTH ================================= */
  /* Trộn gốc ↔ đã sửa theo strength: quat bằng qslerp, tịnh tiến bằng lerp.
     strength 0 → giống hệt gốc (hash bằng nhau), 1 → sửa đầy đủ. */
  function blendTracks(sc, orig, filtered, strength) {
    const M = gM(), ME = gME();
    const s = clamp(strength == null ? 1 : strength, 0, 1);
    const out = ME.cloneAnim(orig, (orig.name || 'clip') + '_blend' + Math.round(s * 100));
    for (const j of sc.joints) {
      const to = orig.tracks.get(j), tf = filtered.tracks.get(j), tr = out.tracks.get(j);
      if (!tr || !tf || !to) continue;
      if (tr.r && tf.r && to.r) for (let k = 0; k < orig.n; k++) {
        const a = Array.from(to.r.subarray(k * 4, k * 4 + 4));
        const b = Array.from(tf.r.subarray(k * 4, k * 4 + 4));
        tr.r.set(M.qslerp(a, b, s), k * 4);
      }
      if (tr.t && tf.t && to.t) for (let k = 0; k < orig.n; k++) for (let c = 0; c < 3; c++)
        tr.t[k * 3 + c] = to.t[k * 3 + c] + (tf.t[k * 3 + c] - to.t[k * 3 + c]) * s;
    }
    return out;
  }

  /* ================= 5 · FILTER AN TOÀN (EULER-WRAP) ========================= */
  /* Lọc 1D trên từng thành phần quat đã căn dấu liên tục (chordal) rồi chuẩn
     hoá lại — không qua Euler nên không thể quấn ±180°. */
  function chordalFilterTrack(r, n, fn1d) {
    const out0 = new Float64Array(n * 4);
    for (let k = 0; k < n; k++) {
      let s = 1;
      if (k > 0) {
        let d = 0;
        for (let c = 0; c < 4; c++) d += r[k * 4 + c] * out0[(k - 1) * 4 + c];
        if (d < 0) s = -1;
      }
      for (let c = 0; c < 4; c++) out0[k * 4 + c] = s * r[k * 4 + c];
    }
    const out = new Float32Array(n * 4);
    for (let c = 0; c < 4; c++) {
      const ch = new Float64Array(n);
      for (let k = 0; k < n; k++) ch[k] = out0[k * 4 + c];
      const f = fn1d(ch);
      for (let k = 0; k < n; k++) out[k * 4 + c] = f[k];
    }
    for (let k = 0; k < n; k++) {
      let L = 0;
      for (let c = 0; c < 4; c++) L += out[k * 4 + c] * out[k * 4 + c];
      L = Math.sqrt(L) || 1;
      for (let c = 0; c < 4; c++) out[k * 4 + c] /= L;
    }
    return out;
  }
  function gaussian1D(x, sigma = 1.2) {
    const r = Math.max(1, Math.ceil(sigma * 3));
    const w = []; let ws = 0;
    for (let k = -r; k <= r; k++) { const v = Math.exp(-(k * k) / (2 * sigma * sigma)); w.push(v); ws += v; }
    const out = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += w[k + r] * x[Math.max(0, Math.min(x.length - 1, i + k))];
      out[i] = s / ws;
    }
    return out;
  }
  /* Filter an toàn — GUARD: opts.via khác 'internal' đều bị từ chối (không
     delegate ra hàm lọc ngoài nào — file 123 chết, không được nạp; delegate
     không unwrap đã đo làm jitter tệ -62,5%). Chỉ 2 đường nội bộ:
       domain 'quat' (mặc định): chordal trên quaternion — miễn nhiễm wrap.
       domain 'euler': 137 filterAnim — Euler đã unwrap trước mọi filter.
     Sau lọc: blend theo strength + guard từng khớp (khớp nào nhảy cục bộ
     TĂNG thì hoàn lại track gốc của khớp đó). */
  function safeFilter(sc, anim, method = 'kalman', o = {}) {
    const ME = gME();
    if (o.via && o.via !== 'internal')
      return { ok: false, error: 'safeFilter từ chối delegate ngoài (via="' + o.via + '") — chỉ dùng bộ lọc nội bộ đã unwrap / miền quaternion' };
    const domain = o.domain || 'quat';
    const strength = clamp(o.strength == null ? 1 : o.strength, 0, 1);
    const wrap = checkEulerWrap(sc, anim);
    const before = o._beforeMeasure || measureStandard(sc, anim);
    const fps = anim.fps || 30;
    const fn1d = ch => method === 'kalman' ? ME.kalman1D(ch, { fps, q: o.q, r: o.r })
      : method === 'oneeuro' ? ME.oneEuro1D(ch, { freq: fps, minCutoff: o.minCutoff ?? 1.0, beta: o.beta ?? 0.05, dCutoff: o.dCutoff ?? 1.0 })
      : method === 'gaussian' ? gaussian1D(ch, o.sigma ?? 1.2)
      : ME.savitzkyGolay1D(ch, o.window ?? 5, o.poly ?? 2);
    let filtered;
    if (domain === 'euler') {
      /* 137 filterAnim: Euler đã unwrap trước mọi filter (eulerTrack /
         writeEulerTrack, thứ tự ZXY). Gaussian không có trong 137 → SG. */
      const r = ME.filterAnim(sc, anim, method === 'gaussian' ? 'savitzky-golay' : method, o);
      filtered = r.anim;
    } else {
      filtered = ME.cloneAnim(anim, (anim.name || 'clip') + '_q' + method);
      for (const j of sc.joints) {
        const tr = filtered.tracks.get(j);
        if (!tr) continue;
        if (tr.r) tr.r = chordalFilterTrack(tr.r, filtered.n, fn1d);
        if (tr.t) for (let c = 0; c < 3; c++) {
          const ch = new Float64Array(filtered.n);
          for (let k = 0; k < filtered.n; k++) ch[k] = tr.t[k * 3 + c];
          const f = fn1d(ch);
          for (let k = 0; k < filtered.n; k++) tr.t[k * 3 + c] = f[k];
        }
      }
    }
    let out = strength >= 1 ? filtered : blendTracks(sc, anim, filtered, strength);
    const revertedJoints = [];
    if (o.perJointGuard !== false) {
      const jb = localJumpCounts(anim), ja = localJumpCounts(out);
      for (const [j, b] of jb) {
        const a = ja.get(j);
        if (a && a.count > b.count) {
          const trO = anim.tracks.get(j), trN = out.tracks.get(j);
          if (trO && trN) {
            if (trO.r && trN.r) trN.r.set(trO.r);
            if (trO.t && trN.t) trN.t.set(trO.t);
            revertedJoints.push(sc.nodes[j].name + ' (' + b.count + '→' + a.count + ')');
          }
        }
      }
    }
    const after = measureStandard(sc, out);
    /* Gate toàn clip: filter nào làm TỔNG LỖI tăng thì hoàn lại bản gốc (giữ
       số đo của bản đã lọc để báo cáo trung thực — xem filteredIssues). Đây
       là điểm khác với 137: filter mù làm lỗi tăng (SG 249→394 ở Đội 18) thì
       177 không giữ. */
    if (after.issues > before.issues) {
      return { ok: true, anim: ME.cloneAnim(anim, anim.name), method, domain, strength, wrap,
        before: pickSummary(before), after: pickSummary(before),
        revertedJoints, reverted: true, filteredIssues: after.issues,
        issuesDelta: 0,
        note: 'Filter làm tổng lỗi tăng ' + before.issues + ' → ' + after.issues + ' nên HOÀN LẠI bản gốc (gate toàn clip)' };
    }
    return { ok: true, anim: out, method, domain, strength, wrap,
      before: pickSummary(before), after: pickSummary(after),
      revertedJoints, reverted: false, issuesDelta: after.issues - before.issues,
      note: domain === 'quat'
        ? 'Lọc chordal trên quaternion (không qua Euler — miễn nhiễm wrap ±180°)'
        : 'Lọc Euler đã unwrap (137 filterAnim, ZXY)' };
  }

  /* ================= 6 · KHỬ TRƯỢT CHÂN — BÙ HÔNG LÀM MƯỢT THÊM ============ */
  /* Bẫy §1.5 #2: footSlideRemove('hips') (107) đổi trượt lấy root-motion
     (+40 lỗi root) vì vector bù hông nhảy đột ngột ở biên đoạn chạm (107 chỉ
     làm mượt ±1 frame). 177 chạy 107 rồi làm mượt THÊM vector bù: cửa sổ
     Gauss rộng (mặc định 11 frame) + kẹp slew từng frame (mặc định 3 mm/frame)
     rồi mới đo lại. Đo thật video_mocap.bvh: w7/slew5 → root +5 lỗi ròng;
     w11/slew3 → root 0 lỗi, tổng 249→248, trượt 308,9→285,6 mm. Gate từng
     bước quyết định giữ hay hoàn lại. */
  function footSlideSmooth(sc, anim, o = {}) {
    const MX = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
    const ME = gME();
    const before = o._beforeMeasure || measureStandard(sc, anim);
    const r = MX.footSlideRemove(sc, anim, { method: 'hips', contactMm: o.contactMm });
    if (!r.ok || !r.anim) return { ok: false, missing: ['footSlideRemove thất bại'], before: pickSummary(before) };
    const out = r.anim;
    const sk = need(has('SK'), 'SK (02_skel.js)');
    const R = sk.roles(sc), hj = R.hips;
    const win = (o.smoothWindow ?? 11) | 1;
    const half = Math.floor(win / 2);
    const w = []; let ws = 0;
    for (let d = -half; d <= half; d++) { const v = Math.exp(-(d * d) / (2 * 1.5 * 1.5)); w.push(v); ws += v; }
    const mpu = ME.mmPerUnit(sc);
    const maxStep = (o.maxDeltaStepMm ?? 3) / mpu;
    if (hj != null) {
      const trB = anim.tracks.get(hj), trA = out.tracks.get(hj);
      if (trB && trB.t && trA && trA.t) {
        const n = out.n;
        const delta = new Float64Array(n * 3);
        for (let k = 0; k < n; k++) for (let c = 0; c < 3; c++) delta[k * 3 + c] = trA.t[k * 3 + c] - trB.t[k * 3 + c];
        const sm = new Float64Array(n * 3);
        for (let k = 0; k < n; k++) for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let d = -half; d <= half; d++) s += w[d + half] * delta[Math.max(0, Math.min(n - 1, k + d)) * 3 + c];
          sm[k * 3 + c] = s / ws;
        }
        for (let k = 1; k < n; k++) for (let c = 0; c < 3; c++) {
          const prev = sm[(k - 1) * 3 + c];
          sm[k * 3 + c] = prev + clamp(sm[k * 3 + c] - prev, -maxStep, maxStep);
        }
        for (let k = 0; k < n; k++) for (let c = 0; c < 3; c++) trA.t[k * 3 + c] = trB.t[k * 3 + c] + sm[k * 3 + c];
      }
    }
    const after = measureStandard(sc, out);
    return { ok: true, anim: out, method: 'hips-smooth', smoothWindow: win,
      maxDeltaStepMm: o.maxDeltaStepMm ?? 3,
      before: pickSummary(before), after: pickSummary(after),
      slideBeforeMm: r.before.worstMaxRunMm, slideAfter107Mm: r.after.worstMaxRunMm,
      note: '107 footSlideRemove(hips) + làm mượt thêm vector bù hông (Gauss w' + win + ' + kẹp slew ' + (o.maxDeltaStepMm ?? 3) + ' mm/frame) để biên đoạn chạm không gai gia tốc root.' };
  }

  /* Ngưỡng chạm tỉ lệ theo chiều cao (cùng công thức 107 contactTolInfo —
     chuẩn 30 mm ở 1,78 m): dùng MOCAPX.contactTolInfo khi export, không thì
     tính lại y hệt (107 không export hàm này). */
  function contactTol(sc, o = {}) {
    const MX = has('MOCAPX');
    if (MX && typeof MX.contactTolInfo === 'function') return MX.contactTolInfo(sc, o);
    const ME = gME();
    const mpu = ME.mmPerUnit(sc);
    let heightM = 1.78;
    try { heightM = need(has('SK'), 'SK (02_skel.js)').height(sc).h * mpu / 1000; } catch (e) { /* giữ 1,78 m */ }
    const scale = clamp(heightM / 1.78, 0.4, 1.5);
    const tolMm = (o.contactMm ?? 30) * scale;
    return { tolMm: +tolMm.toFixed(1), tolUnits: tolMm / mpu, heightM: +heightM.toFixed(2), scale: +scale.toFixed(3) };
  }

  /* ================= 7 · GHIM CHÂN IK — NGƯỠNG CHẠM THỐNG NHẤT ============= */
  /* Bẫy §1.5 #3: 137 ikCorrectFeet tìm 0 đoạn chạm vì dùng 30 mm cố định trên
     ĐẾ (min foot/toe), trong khi measureFootSlide dùng ngưỡng TỈ LỆ theo chiều
     cao trên CỔ CHÂN. 177 dùng chung contactTol (tỉ lệ theo chiều cao) trên
     cổ chân + cho phép đoạn chạm 1 frame. Solver mặc định FABRIK (POSE.fabrik
     qua CONSTRAINTS2) — không dùng solver 2-bone của module 98. */
  function ikCorrectFeetUnified(sc, anim, o = {}) {
    const C2 = has('CONSTRAINTS2'), MX = has('MOCAPX');
    if (!C2) return { ok: false, missing: ['cần CONSTRAINTS2 (94_constraints2.js) cho ghim chân IK'] };
    if (!MX || !MX.measureFootSlide) return { ok: false, missing: ['cần MOCAPX.measureFootSlide (107) để đo trượt trước/sau'] };
    const M = gM(), ME = gME(), sk = need(has('SK'), 'SK (02_skel.js)');
    const out = ME.cloneAnim(anim, (anim.name || 'clip') + '_ikfeet2');
    const before = MX.measureFootSlide(sc, out, o);
    const tol = contactTol(sc, o);
    const R = sk.roles(sc);
    const solver = o.solver || 'fabrik';
    let segments = 0;
    const pins = [];
    for (const s of ['L', 'R']) {
      const fj = R['foot_' + s];
      if (fj == null) continue;
      const ys = [];
      for (let k = 0; k < out.n; k++) ys.push(M.m4pos(sk.worldAt(sc, out, k)[fj])[1]);
      const floorY = Math.min(...ys);
      let k = 0;
      while (k < out.n) {
        if (ys[k] > floorY + tol.tolUnits) { k++; continue; }
        let e = k;
        while (e + 1 < out.n && ys[e + 1] <= floorY + tol.tolUnits) e++;
        const W = sk.worldAt(sc, out, k);
        const anchor = M.m4pos(W[fj]);
        /* Neo tại [anchorX, floorY, anchorZ] (mặc định): neo đúng cao độ
           segment-start sẽ NÂNG điểm thấp nhất của clip (floorY 0,057→0,075
           trên video_mocap.bvh) làm ngưỡng chạm floorY+tol dâng theo → frame
           đu chân bị tính là chạm, trượt đo được tăng 308,9→632,8 mm. Neo
           tại floorY (cùng mốc measureFootSlide dùng) thì không dâng floorY.
           o.anchorY='segment' giữ hành vi cũ để đối chiếu. */
        const target = o.anchorY === 'segment' ? anchor : [anchor[0], floorY, anchor[2]];
        /* addPin đọc o.target (parseTarget: mảng [x,y,z] → targetPos cố định)
           — KHÔNG phải o.targetPos (137 truyền sai field nên addPin luôn
           fail, 0 đoạn chạm). */
        const pr = C2.addPin(sc, { chainKey: 'leg' + s, f0: k, f1: e, target, solver });
        if (pr.ok) { pins.push(pr.pin.id); segments++; }
        k = e + 1;
      }
    }
    let applied = null;
    try { applied = C2.applyPinsToClip(sc, out); }
    finally { for (const id of pins) C2.removePin(sc, id); }
    const after = MX.measureFootSlide(sc, out, o);
    return { ok: true, anim: out, segments, solver, before, after, pinsApplied: applied,
      contactTolMm: tol.tolMm,
      note: 'Ghim CONSTRAINTS2 pin theo đoạn chạm — ngưỡng chạm = contactTolInfo (' + tol.tolMm + ' mm, chung với measureFootSlide), cho phép đoạn 1 frame, solver FABRIK.' };
  }

  /* ================= 8 · ĐỀ XUẤT SỬA + STRENGTH + CONFIDENCE =============== */
  /* Mỗi đề xuất: {id, kind, label, joints, frames, strength (0..1, slider),
     confidence (0..1 — TÍNH TỪ SỐ ĐO THẬT, không bịa), status, approved,
     expected, via}. Confidence theo loại:
       spikes: tỉ lệ spike xác nhận / frame nhảy ứng viên (analyzeSpikes).
       filter / footSlide: đo từ TRIAL thật trên bản sao — confidence =
         0,3 + 0,7 × tỉ lệ giảm jitter/trượt nếu tổng lỗi không tăng, ngược
         lại 0,1 (gate sẽ hoàn lại khi áp).
       ground: 0,9 nếu có lún thật, không đề xuất nếu không lún.
       deflip / fillGaps: 0,95 khi có frame bị flag (sửa SLERP xác định).
       loại gộp từ 129: 0,4–0,5 mặc định (129 không đo confidence — ghi rõ). */
  const KIND129_MAP = { footSliding: 'footSlide', jitter: 'filter',
    groundPenetration: 'ground', rotation: 'spikes', trajectory: 'trajectory',
    loop: 'loop', balance: 'balance', frame: 'frame', range: 'range', entire: 'entire' };
  function proposeCleanupRepairs(sc, anim, o = {}) {
    const ME = gME();
    const det = o.detection || ME.detectIssues(sc, anim, o);
    if (!det.ok) return { ok: false, missing: det.missing, proposals: [] };
    const proposals = [];
    let seq = 0;
    const add = (kind, label, joints, frames, strength, confidence, expected, via, qaId) => {
      seq++;
      proposals.push({ id: 'c2-' + seq, kind, label, joints: joints || null, frames: frames || null,
        strength: clamp(strength == null ? 1 : strength, 0, 1),
        confidence: clamp01(confidence),
        status: 'pending', approved: false, expected: expected || null,
        via: via || '', qaId: qaId || null });
    };
    const c = det.counts;
    const strByKind = k => (o.strengthByKind && o.strengthByKind[k] != null) ? o.strengthByKind[k] : 1;
    if (c.jumps > 0) {
      const an = analyzeSpikes(sc, anim);
      add('spikes', 'Sửa spike nhảy khớp (SLERP frame kề)',
        an.perJoint.map(p => p.joint),
        an.perJoint.reduce((a, p) => a.concat(p.frames.map(f => f.frame)), []),
        strByKind('spikes'), an.candidates ? an.isolatedRatio : 0,
        { jumpsBefore: c.jumps, spikeFrames: an.confirmed, candidates: an.candidates },
        'CLEANUP2.repairSpikes (177) — confidence = spike xác nhận / frame nhảy ứng viên');
    }
    if (o.trialFilter !== false && (c.jumps > 0 || (det.summary.jitterMeanDegPerFrame || 0) > 1)) {
      const trial = safeFilter(sc, anim, o.filter || 'kalman', { ...o, strength: 1, perJointGuard: true, _beforeMeasure: measureFromDet(det) });
      if (trial.ok) {
        const jB = trial.before.jitterMean || 0, jA = trial.after.jitterMean || 0;
        const ratio = jB > 0 ? clamp01((jB - jA) / jB) : 0;
        const conf = trial.after.issues <= trial.before.issues ? +(0.3 + 0.7 * ratio).toFixed(3) : 0.1;
        add('filter', 'Lọc mượt (' + (o.filter || 'kalman') + ' / miền ' + (o.domain || 'quat') + ')',
          null, null, strByKind('filter'), conf,
          { jitterBefore: jB, jitterAfter: jA, issuesBefore: trial.before.issues,
            issuesAfter: trial.after.issues, revertedJoints: trial.revertedJoints.length },
          'CLEANUP2.safeFilter (177) — confidence đo từ trial thật trên bản sao');
      }
    }
    if (c.foot > 0) {
      const trial = footSlideSmooth(sc, anim, { ...o, _beforeMeasure: measureFromDet(det) });
      if (trial.ok) {
        const sB = trial.before.slideWorstMm || 0, sA = trial.after.slideWorstMm || 0;
        const ratio = sB > 0 ? clamp01((sB - sA) / sB) : 0;
        const conf = trial.after.issues <= trial.before.issues ? +(0.3 + 0.7 * ratio).toFixed(3) : 0.1;
        add('footSlide', 'Khử trượt chân (bù hông làm mượt)', ['foot_L', 'foot_R'], null,
          strByKind('footSlide'), conf,
          { slideBeforeMm: sB, slideAfterMm: sA, issuesBefore: trial.before.issues, issuesAfter: trial.after.issues },
          'CLEANUP2.footSlideSmooth (177) — confidence đo từ trial thật');
      }
    }
    const pen = det.summary.floorPenMm || {};
    const penMax = Math.max((pen.L && pen.L.penMm) || 0, (pen.R && pen.R.penMm) || 0);
    if (penMax > 0)
      add('ground', 'Chiếu xuống sàn (chỉ nâng hông)', null, null, strByKind('ground'), 0.9,
        { penMaxMm: penMax }, 'MOCAPEDIT.groundProject (137)');
    if (c.flips > 0)
      add('deflip', 'Sửa lật skeleton (SLERP frame kề)', null, null, strByKind('deflip'), 0.95,
        { flips: c.flips }, 'MOCAPEDIT.fixFlips (137)');
    if (c.missingFrames > 0 || c.missingJoints > 0)
      add('fillGaps', 'Lấp frame đông cứng / NaN (SLERP)', null, null, strByKind('fillGaps'), 0.95,
        { missingFrames: c.missingFrames, missingJoints: c.missingJoints }, 'MOCAPEDIT.slerpFillGaps (137)');
    /* Gộp đề xuất của 129 (detectErrors → proposeRepairs) — chỉ loại chưa có
       trong danh sách trên (map kind 129 → kind 177 để không trùng). */
    const QR = has('QAREPAIR');
    if (QR && typeof QR.detectErrors === 'function' && typeof QR.proposeRepairs === 'function') {
      try {
        const qd = QR.detectErrors(sc, anim, {});
        const qp = QR.proposeRepairs(sc, anim, qd, {});
        for (const p of (qp.proposals || [])) {
          if (!p.supported) continue;
          const mk = KIND129_MAP[p.kind] || p.kind;
          if (proposals.some(x => x.kind === mk)) continue;
          add(mk, p.kindLabel, p.joints, p.frames, 1,
            p.kind === 'jitter' || p.kind === 'footSliding' ? 0.5 : 0.4,
            { qaError: p.errorType, severity: p.severity, value: p.before && p.before.value },
            'QAREPAIR.proposeRepairs (129) — confidence mặc định 0,4–0,5 (129 không đo confidence; xem báo cáo §4)',
            p.id);
        }
      } catch (e) { /* 129 lỗi thì bỏ qua, không chặn đề xuất từ 137 */ }
    }
    return { ok: true, clip: anim.name, frames: anim.n, totalIssues: det.totalIssues,
      counts: c, proposals };
  }
  /* Áp các đề xuất ĐÃ DUYỆT (status 'approved') lên BẢN SAO, mỗi đề xuất qua
     gate riêng (tổng lỗi không tăng mới giữ). Đề xuất gốc 129 áp qua
     QAREPAIR.applyRepair (cần duyệt trong registry 129 trước). */
  function applyProposals(sc, anim, proposals, o = {}) {
    const ME = gME();
    let cur = ME.cloneAnim(anim, (anim.name || 'clip') + '_c2');
    const before = measureStandard(sc, cur);
    const applied = [], reverted = [], skipped = [];
    let curMeasure = before;
    for (const p of proposals) {
      if (!p.approved || p.status !== 'approved') { skipped.push({ id: p.id, kind: p.kind, reason: 'chưa duyệt' }); continue; }
      const sb = curMeasure;
      let next = null, err = null;
      try {
        if (p.qaId) {
          const QR = has('QAREPAIR');
          if (!QR) { skipped.push({ id: p.id, kind: p.kind, reason: 'thiếu QAREPAIR (129)' }); continue; }
          const qp = QR.getProposal(p.qaId);
          if (!qp) { skipped.push({ id: p.id, kind: p.kind, reason: 'không tìm thấy đề xuất 129 "' + p.qaId + '"' }); continue; }
          QR.approveProposal(p.qaId);
          const rr = QR.applyRepair(sc, cur, qp, o);
          if (!rr.ok) { skipped.push({ id: p.id, kind: p.kind, reason: rr.error || (rr.missing || []).join('; ') }); continue; }
          next = rr.repaired;
        } else if (p.kind === 'spikes') next = repairSpikes(sc, cur, { strength: p.strength }).anim;
        else if (p.kind === 'filter') next = safeFilter(sc, cur, o.filter || 'kalman', { ...o, strength: p.strength }).anim;
        else if (p.kind === 'footSlide') next = footSlideSmooth(sc, cur, o).anim;
        else if (p.kind === 'ground') next = ME.groundProject(sc, cur, o).anim;
        else if (p.kind === 'deflip') next = ME.fixFlips(sc, cur, {}).anim;
        else if (p.kind === 'fillGaps') next = ME.slerpFillGaps(sc, cur, o).anim;
        else { skipped.push({ id: p.id, kind: p.kind, reason: 'không biết loại sửa "' + p.kind + '"' }); continue; }
      } catch (e) { err = e.message; }
      if (err || !next) { skipped.push({ id: p.id, kind: p.kind, reason: err || 'sửa thất bại' }); continue; }
      const sa = measureStandard(sc, next);
      if (o.gate !== false && sa.issues > sb.issues) {
        reverted.push({ id: p.id, kind: p.kind, strength: p.strength, confidence: p.confidence,
          issuesBefore: sb.issues, issuesAfter: sa.issues,
          reason: 'tổng lỗi tăng ' + sb.issues + ' → ' + sa.issues + ' nên hoàn lại (gate)' });
        p.status = 'reverted';
      } else {
        cur = next;
        curMeasure = sa;
        p.status = 'applied';
        applied.push({ id: p.id, kind: p.kind, strength: p.strength, confidence: p.confidence,
          issuesBefore: sb.issues, issuesAfter: sa.issues,
          jitterBefore: sb.jitterMean, jitterAfter: sa.jitterMean,
          slideBeforeMm: sb.slideWorstMm, slideAfterMm: sa.slideWorstMm });
      }
    }
    const after = curMeasure;
    return { ok: true, anim: cur, before: pickSummary(before), after: pickSummary(after),
      applied, reverted, skipped,
      deltaIssues: after.issues - before.issues };
  }

  /* ================= 9 · PIPELINE AN TOÀN (GATE TỪNG BƯỚC) =================== */
  /* Chuỗi: deflip → fillGaps → despike (107) → repairSpikes → safeFilter →
     footSlide → groundProject → ikPins (tuỳ chọn). Sau MỖI bước đo lại
     detectIssues; chỉ giữ bước nào KHÔNG làm tổng lỗi tăng, bước tệ hơn thì
     hoàn lại và ghi rõ vào steps[]. Không bao giờ sửa anim đầu vào.
     Progress: opts.onProgress({phase:'step', step, stepIndex, stepsTotal,
     percent, elapsedMs, etaMs}); huỷ: opts.signal.cancelled (giữa các bước). */
  function safeCleanup(sc, anim, o = {}) {
    const ME = gME();
    const t0 = Date.now();
    const before = measureStandard(sc, anim);
    let cur = ME.cloneAnim(anim, (anim.name || 'clip') + '_clean2');
    const signal = o.signal || null;
    const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
    const gate = o.gate !== false;
    const stepDefs = [
      { key: 'deflip', label: 'deflip', enabled: o.deflip !== false,
        run: () => ME.fixFlips(sc, cur, { issues: before.det.detectors.flips.issues }) },
      { key: 'fillGaps', label: 'fillGaps', enabled: o.fillGaps !== false,
        run: () => ME.slerpFillGaps(sc, cur, o) },
      { key: 'despike', label: 'despike (107 jitterReduce)', enabled: o.despike !== false && !!has('MOCAPX'),
        run: () => has('MOCAPX').jitterReduce(sc, cur, o) },
      { key: 'repairSpikes', label: 'repairSpikes', enabled: o.spikes !== false,
        run: sbm => repairSpikes(sc, cur, { strength: o.strength == null ? 1 : o.strength, _beforeMeasure: sbm }) },
      { key: 'filter', label: 'filter:' + (o.filter || 'kalman') + '/' + (o.domain || 'quat'),
        enabled: (o.filter || 'kalman') !== 'none',
        run: sbm => safeFilter(sc, cur, o.filter || 'kalman', { ...o, _beforeMeasure: sbm }) },
      { key: 'footSlide', label: 'footSlide:' + (o.slideMethod || 'hips-smooth'),
        enabled: (o.slideMethod || 'hips-smooth') !== 'none',
        run: sbm => (o.slideMethod === 'hips' || o.slideMethod === 'footlock')
          ? ME.removeFootSlide(sc, cur, { method: o.slideMethod, contactMm: o.contactMm })
          : footSlideSmooth(sc, cur, { ...o, _beforeMeasure: sbm }) },
      { key: 'groundProject', label: 'groundProject', enabled: o.ground !== false,
        run: () => ME.groundProject(sc, cur, o) },
      { key: 'ikPins', label: 'ikPins (FABRIK, ngưỡng thống nhất)', enabled: !!o.ikPins,
        run: () => ikCorrectFeetUnified(sc, cur, o) },
    ];
    const enabled = stepDefs.filter(s => s.enabled);
    const steps = [];
    let cancelled = false;
    /* Tái dùng số đo: cur chỉ đổi khi bước được giữ, nên "sau" của bước trước
       (đo trên đúng anim đó) chính là "trước" của bước sau — tiết kiệm 1 lần
       detectIssues (~9 s) mỗi bước. */
    let curMeasure = before;
    for (let i = 0; i < enabled.length; i++) {
      if (signal && signal.cancelled) { cancelled = true; break; }
      const sd = enabled[i];
      const sb = curMeasure;
      let r = null, err = null;
      try { r = sd.run(sb); } catch (e) { err = e.message; }
      let kept = false, sa = sb;
      if (r && r.anim) {
        sa = measureStandard(sc, r.anim);
        kept = !gate || sa.issues <= sb.issues;
        if (kept) { cur = r.anim; curMeasure = sa; }
      }
      steps.push({ step: sd.label, key: sd.key, kept, reverted: !!r && !kept, error: err,
        issuesBefore: sb.issues, issuesAfter: sa.issues,
        jitterBefore: sb.jitterMean, jitterAfter: sa.jitterMean,
        slideBeforeMm: sb.slideWorstMm, slideAfterMm: sa.slideWorstMm,
        detail: r ? (r.note || (r.fixedFrames != null ? 'fixedFrames=' + r.fixedFrames : '')) : '' });
      if (onProgress) {
        const elapsed = Date.now() - t0;
        onProgress({ phase: 'step', step: sd.label, stepIndex: i + 1, stepsTotal: enabled.length,
          percent: +(((i + 1) / enabled.length) * 100).toFixed(1), elapsedMs: elapsed,
          etaMs: Math.round(elapsed / (i + 1) * (enabled.length - i - 1)) });
      }
    }
    const after = curMeasure;
    const verdict = cancelled ? 'cancelled'
      : after.issues < before.issues ? 'keep'
      : after.issues === before.issues ? 'no-change' : 'discard';
    return { ok: !cancelled, cancelled,
      anim: (cancelled || verdict === 'discard') ? ME.cloneAnim(anim, anim.name) : cur,
      before: pickSummary(before), after: pickSummary(after), steps, verdict,
      deltaIssues: after.issues - before.issues, elapsedMs: Date.now() - t0,
      note: 'Gate từng bước: chỉ giữ bước nào không làm tổng lỗi tăng (đo bằng detectIssues 137). Verdict discard = trả lại bản gốc.' };
  }

  /* ================= 10 · UNDO / REDO (CORE COMMANDMANAGER) ================ */
  /* Session giữ 1 working copy (bản sao của anim gốc — gốc không bao giờ đổi)
     + lịch sử snapshot track. Nối CORE.createCommands (117, MAX_UNDO 100) khi
     có; khi CORE chưa nạp thì stack nội bộ cùng ngữ nghĩa {commit, undo,
     redo, canUndo, canRedo, depth}. Undo/redo khôi phục track TẠI CHỖ nên
     tham chiếu current không đổi (UI đang giữ không bị rớt). Kiểm chứng bằng
     hashAnim + tổng lỗi trước/sau undo. */
  function createCleanupSession(sc, anim, o = {}) {
    const ME = gME();
    const CORE = has('CORE');
    const maxUndo = o.maxUndo || MAX_UNDO;
    const current = ME.cloneAnim(anim, (anim.name || 'clip') + '_c2work');
    const originalHash = hashAnim(anim);
    const commands = (CORE && typeof CORE.createCommands === 'function')
      ? CORE.createCommands(null, { maxUndo }) : null;
    const fbUndo = [], fbRedo = [];
    const via = commands ? 'CORE.createCommands (117)' : 'stack undo nội bộ CLEANUP2';
    const hash = () => hashAnim(current);
    function commit(label, newAnim) {
      if (!newAnim) return { ok: false, error: 'thiếu clip mới để commit', hash: hash(), via };
      const before = snapshotTracks(current);
      const after = snapshotTracks(newAnim);
      const applyAfter = () => restoreTracks(current, after);
      const applyBefore = () => restoreTracks(current, before);
      if (commands) {
        const r = commands.execute({ label: label || 'cleanup', do: applyAfter, undo: applyBefore });
        return { ok: !!r.ok, error: r.error, label, undoDepth: r.undoDepth, redoDepth: r.redoDepth, hash: hash(), via };
      }
      applyAfter();
      fbUndo.push({ label: label || 'cleanup', before, after });
      if (fbUndo.length > maxUndo) fbUndo.shift();
      fbRedo.length = 0;
      return { ok: true, label: label || 'cleanup', undoDepth: fbUndo.length, redoDepth: 0, hash: hash(), via };
    }
    function undo() {
      if (commands) {
        const r = commands.undo();
        return { ok: !!r.ok, error: r.error, label: r.label, undoDepth: r.undoDepth, redoDepth: r.redoDepth, hash: hash(), via };
      }
      const c = fbUndo.pop();
      if (!c) return { ok: false, error: 'không còn gì để hoàn tác', undoDepth: 0, redoDepth: fbRedo.length, hash: hash(), via };
      restoreTracks(current, c.before);
      fbRedo.push(c);
      return { ok: true, label: c.label, undoDepth: fbUndo.length, redoDepth: fbRedo.length, hash: hash(), via };
    }
    function redo() {
      if (commands) {
        const r = commands.redo();
        return { ok: !!r.ok, error: r.error, label: r.label, undoDepth: r.undoDepth, redoDepth: r.redoDepth, hash: hash(), via };
      }
      const c = fbRedo.pop();
      if (!c) return { ok: false, error: 'không còn gì để làm lại', undoDepth: fbUndo.length, redoDepth: 0, hash: hash(), via };
      restoreTracks(current, c.after);
      fbUndo.push(c);
      return { ok: true, label: c.label, undoDepth: fbUndo.length, redoDepth: fbRedo.length, hash: hash(), via };
    }
    function canUndo() { return commands ? commands.canUndo() : fbUndo.length > 0; }
    function canRedo() { return commands ? commands.canRedo() : fbRedo.length > 0; }
    function depth() { return commands ? commands.depth() : { undo: fbUndo.length, redo: fbRedo.length }; }
    function currentIssues() { const m = measureStandard(sc, current); return m.ok ? m.issues : null; }
    return { current, originalHash, commit, undo, redo, canUndo, canRedo, depth,
      hash, currentIssues, via, originalName: anim.name };
  }

  /* ================= 11 · BATCH CLEANUP (NHIỀU CLIP) ======================== */
  /* Mỗi clip chạy safeCleanup (gate từng bước) rồi gate từng clip: chỉ giữ
     bản cleanup khi tổng lỗi không tăng, không thì giữ nguyên bản gốc và ghi
     verdict 'discard'. Progress sau mỗi clip: {phase:'clip', done, total,
     percent, elapsedMs, etaMs, currentLabel, verdict}. Huỷ: signal.cancelled
     (kiểm giữa các clip + trong safeCleanup). */
  function createCancelToken() {
    const t = { cancelled: false, cancel() { t.cancelled = true; } };
    return t;
  }
  const yieldNow = () => (typeof setImmediate === 'function'
    ? new Promise(r => setImmediate(r)) : new Promise(r => setTimeout(r, 0)));
  async function batchCleanup(jobs, o = {}) {
    const t0 = Date.now();
    const signal = o.signal || createCancelToken();
    const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
    const results = [];
    const total = jobs.length;
    for (let i = 0; i < jobs.length; i++) {
      if (signal.cancelled) break;
      const job = jobs[i];
      const r = safeCleanup(job.sc, job.anim, { ...o, signal, onProgress: null });
      const kept = !r.cancelled && r.verdict !== 'discard';
      results.push({ label: job.label || job.anim.name,
        verdict: r.cancelled ? 'cancelled' : r.verdict,
        kept, anim: kept ? r.anim : job.anim,
        before: r.before, after: r.after, steps: r.steps, elapsedMs: r.elapsedMs });
      const done = i + 1, elapsed = Date.now() - t0;
      if (onProgress) onProgress({ phase: 'clip', done, total,
        percent: +((done / total) * 100).toFixed(1), elapsedMs: elapsed,
        etaMs: done > 0 ? Math.round(elapsed / done * (total - done)) : null,
        currentLabel: job.label || job.anim.name, verdict: results[results.length - 1].verdict });
      await yieldNow();
    }
    return { ok: true, results, done: results.length, total,
      cancelled: signal.cancelled, elapsedMs: Date.now() - t0,
      keptCount: results.filter(r => r.kept).length,
      note: 'Mỗi clip: chỉ giữ bản cleanup khi tổng lỗi không tăng (gate từng bước); clip nào tăng lỗi thì giữ nguyên bản gốc.' };
  }
  function batchCleanupSync(jobs, o = {}) {
    const t0 = Date.now();
    const results = [];
    for (const job of jobs) {
      const r = safeCleanup(job.sc, job.anim, o);
      const kept = r.verdict !== 'discard';
      results.push({ label: job.label || job.anim.name, verdict: r.verdict, kept,
        anim: kept ? r.anim : job.anim, before: r.before, after: r.after,
        steps: r.steps, elapsedMs: r.elapsedMs });
    }
    return { ok: true, results, done: results.length, total: jobs.length,
      cancelled: false, elapsedMs: Date.now() - t0,
      keptCount: results.filter(r => r.kept).length };
  }

  /* ================= 12 · SELFCHECK (không cần file) ========================= */
  function selfCheck() {
    const checks = [];
    const step = (name, ok, value, detail) => checks.push({ name, st: ok ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    try {
      const M = gM(), ME = gME();
      /* hashAnim: ổn định + đổi khi track đổi. */
      const a = { name: 't', fps: 30, n: 3, tracks: new Map([[0, { r: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]) }]]) };
      const h1 = hashAnim(a);
      a.tracks.get(0).r[4] = 0.01;
      const h2 = hashAnim(a);
      step('hashAnim đổi khi track đổi', h1 !== h2, h1 + ' → ' + h2);
      step('hashAnim ổn định', hashAnim(a) === h2, h2);
      /* blendTracks: strength 0 = gốc, 1 = đã lọc (hash bằng nhau). */
      const scF = { joints: [0], nodes: [{ name: 'j0' }] };
      const orig = { name: 't', fps: 30, n: 2, tracks: new Map([[0, { r: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]) }]]) };
      const filt = { name: 't', fps: 30, n: 2, tracks: new Map([[0, { r: new Float32Array([0, 0, 0, 1, 0, 0.3826834, 0, 0.9238795]) }]]) };
      step('blend strength 0 = gốc', hashAnim(blendTracks(scF, orig, filt, 0)) === hashAnim(orig), 'hash khớp');
      step('blend strength 1 = đã lọc', hashAnim(blendTracks(scF, orig, filt, 1)) === hashAnim(filt), 'hash khớp');
      const mid = blendTracks(scF, orig, filt, 0.5);
      const midAng = r2d(M.qangle([0, 0, 0, 1], Array.from(mid.tracks.get(0).r.subarray(4, 8))));
      step('blend strength 0,5 = nửa đường (≈22,5°)', Math.abs(midAng - 22.5) < 0.01, midAng.toFixed(2) + '°');
      /* analyzeSpikes: spike 60° ở frame giữa được xác nhận, frame thường không.
         Clip 21 frame (trung vị tốc độ ≈ 0° nên ngưỡng = 15° — clip 5 frame
         làm trung vị phình lên 30° → ngưỡng 120°, spike 60° không đủ). */
      const spike = { name: 't', fps: 30, n: 21, tracks: new Map([[0, { r: new Float32Array(21 * 4) }]]) };
      for (let k = 0; k < 21; k++) spike.tracks.get(0).r.set([0, 0, 0, 1], k * 4);
      spike.tracks.get(0).r.set(M.m32q(M.eulerToM3('XYZ', [60, 0, 0])), 10 * 4);
      const an = analyzeSpikes(scF, spike);
      step('analyzeSpikes xác nhận spike 60° frame 10', an.confirmed >= 1 && an.perJoint[0] && an.perJoint[0].frames.some(f => f.frame === 10),
        'confirmed=' + an.confirmed + ', candidates=' + an.candidates);
      const rs = repairSpikes(scF, spike, { strength: 1, gate: false });
      step('repairSpikes strength 1 sửa đúng frame spike', rs.fixedFrames >= 1, 'fixed=' + rs.fixedFrames);
      const rs0 = repairSpikes(scF, spike, { strength: 0, gate: false });
      step('repairSpikes strength 0 không đổi gì', hashAnim(rs0.anim) === hashAnim(spike), 'hash khớp');
      /* safeFilter: từ chối delegate ngoài trước khi làm gì khác. */
      const ref = safeFilter(scF, spike, 'kalman', { via: 'external-delegate' });
      step('safeFilter từ chối delegate ngoài', ref.ok === false, ref.error || '');
      /* Session undo/redo: commit → undo về hash gốc → redo về hash đã sửa. */
      const sess = createCleanupSession(scF, spike, {});
      const hOrig = sess.hash();
      sess.commit('test-spike-fix', rs.anim);
      const hFixed = sess.hash();
      const u = sess.undo();
      step('session undo về đúng hash gốc', u.ok && sess.hash() === hOrig && sess.originalHash === hOrig,
        'undo hash ' + sess.hash() + ' = gốc ' + hOrig);
      const rd = sess.redo();
      step('session redo về đúng hash đã sửa', rd.ok && sess.hash() === hFixed, 'redo hash ' + sess.hash() + ' = sửa ' + hFixed);
      step('session qua ' + sess.via, true, sess.via);
      /* Cancel token. */
      const tok = createCancelToken();
      step('cancel token mặc định chưa huỷ', tok.cancelled === false, 'cancelled=false');
      tok.cancel();
      step('cancel token huỷ được', tok.cancelled === true, 'cancelled=true');
      /* confidence luôn trong [0,1]. */
      step('confidence repairSpikes trong [0,1]', rs.confidence >= 0 && rs.confidence <= 1, 'conf=' + rs.confidence);
    } catch (e) {
      step('selfCheck chạy hết không ném lỗi', false, e.message, (e.stack || '').split('\n')[1] || '');
    }
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { VERSION, MAX_UNDO,
    hashAnim, snapshotTracks, restoreTracks, contactTol,
    checkEulerWrap, measureStandard, measureFromDet, pickSummary,
    localSpeeds, localJumpCounts, analyzeSpikes, repairSpikes,
    blendTracks, safeFilter, chordalFilterTrack, gaussian1D,
    footSlideSmooth, ikCorrectFeetUnified,
    proposeCleanupRepairs, applyProposals,
    safeCleanup, createCleanupSession, createCancelToken,
    batchCleanup, batchCleanupSync, selfCheck,
    INTEGRATION: { panel: 'p-cleanup2', tabLabel: '🧹 Cleanup v2',
      loaderEntry: { file: 'src/177_cleanup2.js', key: 'CLEANUP2', uiFile: 'src/178_ui_cleanup2.js' },
      mount: 'CLEANUP2_UI.mount(containerEl, {sc, anim}) — xem 178_ui_cleanup2.js' } };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.CLEANUP2 = CLEANUP2;
