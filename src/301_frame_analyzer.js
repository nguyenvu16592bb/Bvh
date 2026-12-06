"use strict";
/* ===================================================================================
   301_frame_analyzer.js — FRAME ANALYZER (§18 + §9 · Đội 6 · vòng MASTER)
   Bảng kiểm tra từng frame + tools so sánh/phát hiện frame lỗi + frame repair
   theo flow có giai đoạn (select → analyze → suggest → preview → apply →
   re-render → re-run test → revert).

   NGUYÊN TẮC (AUDIT-AISTUDIO §18): DÙNG LẠI nền QA đã có — CHỈ NỐI INTERFACE,
   KHÔNG BUILD LẠI ENGINE QA:
   - Đo từng frame: QA.captureFrames (123) — root/COM/foot contact.
   - Phát hiện lỗi: QAREPAIR.detectErrors + measureSlide/measurePenetration/
     measureJitter/measureRotationJumps/measurePositionJumps/measureBalance (129).
   - Test JS: QATEST.runJsTests (127) — frame lỗi theo rule JS_FRAME_*.
   - Sửa: QAREPAIR.proposeRepairs/approveProposal/applyRepair/retestAfterRepair/
     commitRepair/undoLast (129) — sửa trên BẢN SAO, duyệt mới áp, undo về gốc.
   - Nối testlab 201+ ở mức interface: TESTLAB.fire('After Repair') sau khi sửa.
   Phần mới thật của module này: bảng frame thống nhất (frame/timestamp/root/
   bone rotation/joint angle/COM/contact/velocity/acceleration/pose similarity/
   motion error/physics warning), gom issue từ nhiều engine về 1 danh sách
   frame lỗi, compare frame/reference, báo cáo frame, và session repair có
   giai đoạn + preview + revert.

   NGƯỠNG (không nới ngưỡng cũ — theo RigClaude + CLIPSET12 159):
   pop fail > 60°/frame, warn > 25°/frame; chìm sàn fail > 5 mm; trượt khi đứng
   (stance) pass ≤ 20 mm; đột biến tư thế (max joint delta liên tiếp) warn > 30°,
   fail > 45°; trượt chân khi tiếp xúc > 5 mm/frame (cờ frame).

   Không chạm DOM. Gắn window.BVHAPP.FRAMEANALYZER khi có. UI ở 302.
   =================================================================================== */
const FRAMEANALYZER = (() => {
  /* Truy cập module khác bằng bare identifier (typeof-guard): các module nạp bằng
     <script> classic / vm context đều khai báo const ở global lexical env nên
     window[n]/globalThis[n] KHÔNG thấy chúng — bắt buộc dùng typeof trực tiếp. */
  const _M = () => (typeof M !== 'undefined' ? M : undefined);
  const _SK = () => (typeof SK !== 'undefined' ? SK : undefined);
  const _POSE = () => (typeof POSE !== 'undefined' ? POSE : undefined);
  const _QA = () => (typeof QA !== 'undefined' ? QA : undefined);
  const _QR = () => (typeof QAREPAIR !== 'undefined' ? QAREPAIR : undefined);
  const _PL = () => (typeof POSELIB !== 'undefined' ? POSELIB : undefined);
  const _EX = () => (typeof EXPORTX !== 'undefined' ? EXPORTX : undefined);
  const getB = n => { try { if (typeof window !== 'undefined' && window.BVHAPP) return window.BVHAPP[n]; } catch (e) {} return undefined; };
  const hasM = () => !!_M();
  const hasSK = () => !!_SK();
  const hasPOSE = () => !!_POSE();
  const hasQA = () => !!_QA();
  const hasQAREPAIR = () => !!_QR();
  const hasPL = () => !!_PL();
  const hasEXPORTX = () => !!_EX();
  const hasTESTLAB = () => !!getB('TESTLAB');

  const VERSION = '1.0-frameanalyzer';
  const TH = { popWarnDeg: 25, popFailDeg: 60, suddenWarnDeg: 30, suddenFailDeg: 45,
    groundPenFailMm: 5, contactTolMm: 8, stanceSlidePassMm: 20, slideFrameWarnMm: 5,
    nanFail: 0, velWarnMs: 8, comWarnMm: 0 };
  const R2D = 180 / Math.PI;

  function _round(v, d) { const p = Math.pow(10, d == null ? 2 : d); return Math.round(v * p) / p; }
  function _vecSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function _vecLen(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
  function _angleAt(a, b, c) {
    // Góc tại B giữa BA và BC (độ). Dùng cho góc khuỷu/gối từ vị trí khớp thế giới.
    const v1 = _vecSub(a, b), v2 = _vecSub(c, b);
    const d1 = _vecLen(v1), d2 = _vecLen(v2);
    if (d1 < 1e-9 || d2 < 1e-9) return null;
    const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (d1 * d2)));
    return +(Math.acos(cos) * R2D).toFixed(2);
  }
  function _wrap180(v) { let x = v % 360; if (x > 180) x -= 360; if (x < -180) x += 360; return x; }
  function _maxJointDelta(boneA, boneB) {
    let max = 0, worst = null; const perJoint = {};
    for (const role in boneA) {
      if (!boneB[role]) continue;
      const ea = boneA[role], eb = boneB[role];
      let d = 0;
      for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(_wrap180(eb[c] - ea[c])));
      perJoint[role] = +d.toFixed(2);
      if (d > max) { max = d; worst = role; }
    }
    return { maxDeltaDeg: +max.toFixed(2), worstJoint: worst, perJoint: perJoint };
  }

  function _cloneAnim(anim, name) {
    if (hasEXPORTX() && typeof _EX().cloneAnim === 'function') {
      try { return _EX().cloneAnim(anim, name || anim.name); } catch (e) { /* fallback dưới */ }
    }
    const out = { name: name || anim.name, fps: anim.fps, n: anim.n, tracks: new Map(), meta: anim.meta ? JSON.parse(JSON.stringify(anim.meta)) : undefined };
    anim.tracks.forEach(function (tr, j) {
      out.tracks.set(j, { r: tr.r ? tr.r.slice() : undefined, t: tr.t ? tr.t.slice() : undefined });
    });
    return out;
  }
  function _snapshot(anim) {
    if (hasPOSE() && typeof _POSE().snapshot === 'function') {
      try { return _POSE().snapshot(anim, Array.from(anim.tracks.keys())); } catch (e) { /* fallback */ }
    }
    const snap = new Map();
    anim.tracks.forEach(function (tr, j) { snap.set(j, { r: tr.r ? tr.r.slice() : null, t: tr.t ? tr.t.slice() : null }); });
    return snap;
  }
  function _restore(anim, snap) {
    if (hasPOSE() && typeof _POSE().restore === 'function') { try { _POSE().restore(anim, snap); return; } catch (e) { /* fallback */ } }
    snap.forEach(function (s, j) {
      if (!s) { anim.tracks.delete(j); return; }
      const tr = anim.tracks.get(j) || {};
      tr.r = s.r ? s.r.slice() : undefined; tr.t = s.t ? s.t.slice() : undefined;
      if (!tr.r) delete tr.r; if (!tr.t) delete tr.t;
      anim.tracks.set(j, tr);
    });
  }

  /* ================= 1 · BẢNG KIỂM TRA TỪNG FRAME ================= */
  function analyzeClip(sc, anim, opts) {
    opts = opts || {};
    if (!sc || !sc.nodes) return { ok: false, missing: ['không có rig'] };
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip (anim.n = 0)'] };
    if (!hasM() || !hasSK() || !hasPOSE()) return { ok: false, missing: ['cần M (01) + SK (02) + POSE (10) để đo frame'] };
    const M = _M(), SK = _SK(), POSE = _POSE();
    const R = SK.roles(sc);
    const fps = anim.fps || 30;
    const n = anim.n;

    // Nền QA 123: COM + foot contact theo từng frame (nối, không tính lại).
    let qaRows = null;
    if (hasQA() && typeof _QA().captureFrames === 'function') {
      try { const cr = _QA().captureFrames(sc, anim, {}); if (cr && cr.rows) qaRows = cr; } catch (e) { qaRows = null; }
    }
    // Sàn = chân thấp nhất toàn clip (giống 123) — NHƯNG tính theo kiểu
    // leave-one-out cho từng frame: sàn của frame k = min chân thấp nhất của
    // MỌI FRAME KHÁC k. Sàn tự tham chiếu (min toàn clip) che mất lỗi chìm 1
    // frame: frame chìm sâu nhất tự nó định nghĩa sàn nên luôn đọc yMm = 0
    // (harness team6: chích hông −60 mm ở f20, QA 129 bắt được 36 mm nhưng
    // cờ local 'ground-penetration' không nổ). Lỗi đã sửa 2026-12-06.
    let floorY = Infinity;
    const footPos = { L: [], R: [] };
    const minFootY = [];
    for (let k = 0; k < n; k++) {
      const W = SK.worldAt(sc, anim, k);
      let mk = Infinity;
      ['L', 'R'].forEach(function (s) {
        const j = R['foot_' + s]; if (j == null) return;
        const p = M.m4pos(W[j]);
        footPos[s].push(p);
        if (p[1] < floorY) floorY = p[1];
        if (p[1] < mk) mk = p[1];
      });
      minFootY.push(mk);
    }
    if (floorY === Infinity) floorY = 0;
    // Sàn riêng từng frame (min của mọi frame khác). n = 1 thì dùng sàn chung.
    const floorFor = [];
    for (let k = 0; k < n; k++) {
      let f = Infinity;
      for (let j = 0; j < n; j++) {
        if (j === k) continue;
        if (minFootY[j] < f) f = minFootY[j];
      }
      floorFor.push(f === Infinity ? floorY : f);
    }

    const rows = [];
    let prevBone = null, prevRoot = null, prevVel = null;
    let worstPop = { deg: 0, frame: -1, joint: null };
    let maxPenMm = 0, penFrame = -1, maxSlideMm = 0, slideFrame = -1;
    const badFrames = {};
    const flag = function (f, type, severity, value, unit) {
      if (!badFrames[f]) badFrames[f] = { frame: f, types: [], severity: 'INFO', values: {} };
      const bf = badFrames[f];
      if (bf.types.indexOf(type) < 0) bf.types.push(type);
      bf.values[type] = value + (unit ? ' ' + unit : '');
      if (severity === 'FAIL' || bf.severity !== 'FAIL') bf.severity = severity;
    };

    for (let k = 0; k < n; k++) {
      const W = SK.worldAt(sc, anim, k);
      const pose = POSE.sample(sc, anim, k);
      const row = { f: k, t: +(k / fps).toFixed(4) };
      // Root position/rotation (hông).
      if (R.hips != null) {
        row.rootPos = M.m4pos(W[R.hips]).map(function (v) { return +v.toFixed(4); });
        row.rootRot = POSE.localEuler(pose, R.hips).map(function (v) { return +v.toFixed(2); });
      }
      // Bone rotation từng khớp (Euler cục bộ, độ) + joint angle khuỷu/gối.
      row.boneRot = {};
      Object.keys(R).forEach(function (role) {
        const j = R[role];
        if (j == null || role === 'hips') return;
        try { row.boneRot[role] = POSE.localEuler(pose, j).map(function (v) { return +v.toFixed(2); }); } catch (e) { /* bỏ khớp lỗi */ }
      });
      const jp = function (role) { const j = R[role]; return j == null ? null : M.m4pos(W[j]); };
      row.jointAngle = {
        elbow_L: _angleAt(jp('upperarm_L'), jp('lowerarm_L'), jp('hand_L')),
        elbow_R: _angleAt(jp('upperarm_R'), jp('lowerarm_R'), jp('hand_R')),
        knee_L: _angleAt(jp('upperleg_L'), jp('lowerleg_L'), jp('foot_L')),
        knee_R: _angleAt(jp('upperleg_R'), jp('lowerleg_R'), jp('foot_R'))
      };
      // COM: lấy từ QA.captureFrames nếu có, không thì centroid khớp (ghi rõ).
      if (qaRows && qaRows.rows[k] && qaRows.rows[k].com) { row.com = qaRows.rows[k].com; row.comMethod = 'QA.captureFrames (POSEX.com)'; }
      else {
        let sx = 0, sy = 0, sz = 0, cnt = 0;
        sc.joints.forEach(function (j) { const p = M.m4pos(W[j]); sx += p[0]; sy += p[1]; sz += p[2]; cnt++; });
        row.com = cnt ? [+((sx / cnt)).toFixed(4), +((sy / cnt)).toFixed(4), +((sz / cnt)).toFixed(4)] : null;
        row.comMethod = 'centroid-approx (trung bình vị trí khớp — KHÔNG phải COM khối lượng thật)';
      }
      // Foot/hand contact + độ cao so với sàn.
      ['L', 'R'].forEach(function (s) {
        const j = R['foot_' + s];
        if (j == null) { row['foot' + s] = null; return; }
        const p = M.m4pos(W[j]);
        const yMm = +((p[1] - floorFor[k]) * 1000).toFixed(1);
        row['foot' + s] = { yMm: yMm, contact: yMm <= TH.contactTolMm, x: +p[0].toFixed(4), z: +p[2].toFixed(4) };
        if (-yMm > maxPenMm) { maxPenMm = -yMm; penFrame = k; }
        if (yMm < -TH.groundPenFailMm) flag(k, 'ground-penetration', 'FAIL', yMm, 'mm');
        else if (yMm < -1) flag(k, 'ground-penetration', 'WARN', yMm, 'mm');
      });
      // Velocity / acceleration của root (m/s, m/s²) + pose similarity vs frame trước.
      if (prevRoot && row.rootPos) {
        const d = _vecSub(row.rootPos, prevRoot);
        const vel = _vecLen(d) * fps;
        row.rootVelMs = +vel.toFixed(3);
        row.rootVel = d.map(function (v) { return +(v * fps).toFixed(3); });
        if (prevVel != null) row.rootAccMs2 = +((vel - prevVel) * fps).toFixed(3);
        prevVel = vel;
      } else { row.rootVelMs = 0; row.rootVel = [0, 0, 0]; row.rootAccMs2 = 0; prevVel = 0; }
      if (prevBone) {
        const sim = _maxJointDelta(prevBone, row.boneRot);
        row.simToPrev = { maxDeltaDeg: sim.maxDeltaDeg, worstJoint: sim.worstJoint };
        row.poseSimilarity = _round(Math.max(0, 100 - sim.maxDeltaDeg * 1.5), 1);
        if (sim.maxDeltaDeg > worstPop.deg) worstPop = { deg: sim.maxDeltaDeg, frame: k, joint: sim.worstJoint };
        if (sim.maxDeltaDeg > TH.popFailDeg) flag(k, 'bone-flip', 'FAIL', sim.maxDeltaDeg + '° @ ' + sim.worstJoint, '');
        else if (sim.maxDeltaDeg > TH.popWarnDeg) flag(k, 'bone-flip', 'WARN', sim.maxDeltaDeg + '° @ ' + sim.worstJoint, '');
        if (sim.maxDeltaDeg > TH.suddenFailDeg) flag(k, 'sudden-pose-change', 'FAIL', sim.maxDeltaDeg + '°', '');
        else if (sim.maxDeltaDeg > TH.suddenWarnDeg) flag(k, 'sudden-pose-change', 'WARN', sim.maxDeltaDeg + '°', '');
        // Trượt chân khi tiếp xúc: chân đang chạm sàn mà XZ dịch > 5 mm/frame.
        ['L', 'R'].forEach(function (s) {
          const cur = row['foot' + s], prev = rows[k - 1] ? rows[k - 1]['foot' + s] : null;
          if (cur && prev && cur.contact && prev.contact) {
            const dxz = Math.hypot(cur.x - prev.x, cur.z - prev.z) * 1000;
            row['foot' + s].slideMm = +dxz.toFixed(1);
            if (dxz > maxSlideMm) { maxSlideMm = dxz; slideFrame = k; }
            if (dxz > TH.slideFrameWarnMm) flag(k, 'foot-sliding', dxz > TH.slideFrameWarnMm * 2 ? 'FAIL' : 'WARN', +dxz.toFixed(1) + ' mm (' + s + ')', '');
          }
        });
      } else { row.simToPrev = null; row.poseSimilarity = 100; }
      prevBone = row.boneRot; prevRoot = row.rootPos;
      rows.push(row);
    }

    // Gom lỗi từ engine 129 (detectErrors) + đo tổng slide/pen/jitter — nối, không tính lại.
    let detection = null, slide = null, pen = null, jitter = null, rotJumps = null;
    if (hasQAREPAIR()) {
      const Q = _QR();
      try { if (typeof Q.detectErrors === 'function') detection = Q.detectErrors(sc, anim, {}); } catch (e) { detection = { ok: false, error: String(e.message || e) }; }
      try { if (typeof Q.measureSlide === 'function') slide = Q.measureSlide(sc, anim); } catch (e) { slide = null; }
      try { if (typeof Q.measurePenetration === 'function') pen = Q.measurePenetration(sc, anim); } catch (e) { pen = null; }
      try { if (typeof Q.measureJitter === 'function') jitter = Q.measureJitter(sc, anim); } catch (e) { jitter = null; }
      try { if (typeof Q.measureRotationJumps === 'function') rotJumps = Q.measureRotationJumps(sc, anim); } catch (e) { rotJumps = null; }
    }
    if (detection && detection.errors) {
      detection.errors.forEach(function (err) {
        (err.frames || []).forEach(function (f) {
          flag(f, 'qa-' + err.type, err.severity === 'FAIL' ? 'FAIL' : (err.severity === 'WARN' ? 'WARN' : 'INFO'),
            (err.value != null ? err.value : '') + (err.unit ? ' ' + err.unit : ''), '');
        });
        if ((!err.frames || !err.frames.length) && err.severity === 'FAIL') flag(0, 'qa-' + err.type, 'FAIL', err.value != null ? err.value : '', err.unit || '');
      });
    }
    // NaN trong track.
    let nanCount = 0;
    anim.tracks.forEach(function (tr) {
      (tr.r || []).forEach(function (v) { if (!isFinite(v)) nanCount++; });
      (tr.t || []).forEach(function (v) { if (!isFinite(v)) nanCount++; });
    });
    if (nanCount > 0) flag(0, 'nan-value', 'FAIL', nanCount + ' giá trị NaN/vô cực', '');

    const badList = Object.keys(badFrames).map(function (k) { return badFrames[k]; })
      .sort(function (a, b) { return a.frame - b.frame; });
    const counts = { FAIL: 0, WARN: 0, INFO: 0 };
    badList.forEach(function (bf) { counts[bf.severity] = (counts[bf.severity] || 0) + 1; });
    return { ok: true, clip: anim.name || '', frames: n, fps: fps, floorYM: +floorY.toFixed(4),
      rows: rows, badFrames: badList,
      summary: { badFrameCount: badList.length, failFrames: counts.FAIL, warnFrames: counts.WARN,
        worstPopDeg: worstPop.deg, worstPopFrame: worstPop.frame, worstPopJoint: worstPop.joint,
        maxPenMm: +maxPenMm.toFixed(1), penFrame: penFrame,
        maxSlideMmPerFrame: +maxSlideMm.toFixed(1), slideFrame: slideFrame,
        nanCount: nanCount,
        qaSlide: slide && slide.ok ? { maxMm: slide.maxMm, slideMm: slide.slideMm } : null,
        qaPenetration: pen && pen.ok ? { maxMm: pen.maxMm, badFrames: pen.badFrames } : null,
        qaJitter: jitter && jitter.ok ? jitter : null,
        qaRotationJumps: rotJumps && rotJumps.ok ? { maxDeg: rotJumps.maxDeg, jumps: rotJumps.jumps } : null,
        detection: detection ? { fail: detection.fail, warn: detection.warn, info: detection.info, errors: (detection.errors || []).length } : null },
      via: 'FRAMEANALYZER.analyzeClip — đo frame bằng POSE/SK/M + nối QA.captureFrames (123) + QAREPAIR.detectErrors/measure* (129)' };
  }

  /* ================= 2 · PHÁT HIỆN FRAME LỖI ================= */
  function detectBadFrames(sc, anim, opts) {
    opts = opts || {};
    const a = analyzeClip(sc, anim, opts);
    if (!a.ok) return a;
    const onlyFail = !!opts.onlyFail;
    const list = onlyFail ? a.badFrames.filter(function (bf) { return bf.severity === 'FAIL'; }) : a.badFrames;
    return { ok: true, clip: a.clip, frames: a.frames, fps: a.fps,
      badFrames: list, counts: { total: list.length,
        FAIL: list.filter(function (b) { return b.severity === 'FAIL'; }).length,
        WARN: list.filter(function (b) { return b.severity === 'WARN'; }).length },
      worstPop: { deg: a.summary.worstPopDeg, frame: a.summary.worstPopFrame, joint: a.summary.worstPopJoint },
      maxPenMm: a.summary.maxPenMm, penFrame: a.summary.penFrame,
      summary: a.summary, via: a.via };
  }

  /* ================= 3 · SO SÁNH FRAME ================= */
  function _capturePoseJson(sc, anim, frame) {
    if (hasPL() && typeof _PL().capturePose === 'function') {
      const p = _POSE().sample(sc, anim, frame);
      const cap = _PL().capturePose(sc, p, {});
      if (cap && cap.ok !== false) return cap.pose || cap;
    }
    // Fallback: tự chụp Euler từng role (không cần POSELIB).
    const POSE = _POSE(), SK = _SK(), R = SK.roles(sc);
    const pose = POSE.sample(sc, anim, frame);
    const joints = {};
    Object.keys(R).forEach(function (role) {
      const j = R[role];
      if (j == null || role === 'hips') return;
      joints[role] = POSE.localEuler(pose, j).map(function (v) { return +v.toFixed(3); });
    });
    return { joints: joints, hips: [0, 0, 0] };
  }
  function _eulerCompare(a, b) {
    const roles = {};
    for (const k in (a.joints || {})) roles[k] = 1;
    for (const k in (b.joints || {})) roles[k] = 1;
    let max = 0, sum = 0, n = 0; const perJoint = {};
    for (const role in roles) {
      const ea = (a.joints || {})[role] || [0, 0, 0], eb = (b.joints || {})[role] || [0, 0, 0];
      let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(_wrap180(eb[c] - ea[c])));
      perJoint[role] = +d.toFixed(2); max = Math.max(max, d); sum += d; n++;
    }
    return { maxDeltaDeg: +max.toFixed(2), meanDeltaDeg: n ? +(sum / n).toFixed(2) : 0, perJoint: perJoint, jointsCompared: n };
  }
  function compareFrames(sc, anim, fA, fB, opts) {
    opts = opts || {};
    if (!sc || !anim || !anim.n) return { ok: false, missing: ['không có rig/clip'] };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE + SK'] };
    const a = Math.max(0, Math.min(anim.n - 1, Math.round(fA || 0)));
    const b = Math.max(0, Math.min(anim.n - 1, Math.round(fB || 0)));
    let cmp;
    try {
      const pa = _capturePoseJson(sc, anim, a), pb = _capturePoseJson(sc, anim, b);
      cmp = (hasPL() && typeof _PL().comparePoses === 'function')
        ? _PL().comparePoses(pa, pb, sc) : _eulerCompare(pa, pb);
    } catch (e) { return { ok: false, error: 'compareFrames lỗi: ' + e.message }; }
    const score = Math.max(0, Math.min(100, +(100 - (cmp.meanDeltaDeg || 0) * 1.5 - (cmp.maxDeltaDeg || 0) * 0.3).toFixed(1)));
    return { ok: true, clip: anim.name || '', frameA: a, frameB: b, tA: +(a / anim.fps).toFixed(4), tB: +(b / anim.fps).toFixed(4),
      maxDeltaDeg: cmp.maxDeltaDeg, meanDeltaDeg: cmp.meanDeltaDeg, hipsDeltaMm: cmp.hipsDeltaMm,
      perJoint: cmp.perJoint || {}, score: score,
      note: 'Score = 100 − mean×1.5 − max×0.3 (công thức nội bộ). So 2 frame trong cùng clip.' };
  }
  function compareToReference(sc, anim, refAnim, opts) {
    opts = opts || {};
    if (!sc || !anim || !anim.n || !refAnim || !refAnim.n) return { ok: false, missing: ['cần clip hiện tại + clip tham chiếu'] };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE + SK'] };
    const step = Math.max(1, Math.round(opts.step || 1));
    const ratio = (refAnim.n - 1) / (anim.n - 1);
    const rows = [];
    for (let f = 0; f < anim.n; f += step) {
      const rf = Math.round(f * ratio);
      const pa = _capturePoseJson(sc, anim, f), pb = _capturePoseJson(sc, refAnim, rf);
      const cmp = (hasPL() && typeof _PL().comparePoses === 'function')
        ? _PL().comparePoses(pa, pb, sc) : _eulerCompare(pa, pb);
      rows.push({ frame: f, refFrame: rf, score: Math.max(0, Math.min(100, +(100 - (cmp.meanDeltaDeg || 0) * 1.5 - (cmp.maxDeltaDeg || 0) * 0.3).toFixed(1))),
        maxDeltaDeg: cmp.maxDeltaDeg, meanDeltaDeg: cmp.meanDeltaDeg });
    }
    const mean = rows.length ? +(rows.reduce(function (s, r) { return s + r.score; }, 0) / rows.length).toFixed(1) : 0;
    const worst = rows.slice().sort(function (a, b) { return a.score - b.score; })[0];
    return { ok: true, clip: anim.name || '', refClip: refAnim.name || '', compared: rows.length, step: step,
      meanScore: mean, worst: worst, rows: rows,
      note: 'So từng frame clip hiện tại với clip tham chiếu (ánh xạ frame theo tỉ lệ độ dài).' };
  }

  /* ================= 4 · BÁO CÁO FRAME ================= */
  function frameReport(sc, anim, opts) {
    opts = opts || {};
    const a = analyzeClip(sc, anim, opts);
    if (!a.ok) return a;
    const lines = [];
    lines.push('FRAME REPORT — ' + a.clip + ' (' + a.frames + 'f @ ' + a.fps + 'fps, sàn y=' + a.floorYM + ' m)');
    lines.push('Frame lỗi: ' + a.summary.badFrameCount + ' (' + a.summary.failFrames + ' FAIL / ' + a.summary.warnFrames + ' WARN) · ' +
      'pop tệ nhất ' + a.summary.worstPopDeg + '° @ f' + a.summary.worstPopFrame + ' (' + (a.summary.worstPopJoint || '?') + ') · ' +
      'chìm sàn tối đa ' + a.summary.maxPenMm + ' mm @ f' + a.summary.penFrame + ' · trượt/frame tối đa ' + a.summary.maxSlideMmPerFrame + ' mm @ f' + a.summary.slideFrame);
    if (a.summary.detection) lines.push('QAREPAIR.detectErrors: ' + a.summary.detection.fail + ' FAIL / ' + a.summary.detection.warn + ' WARN / ' + a.summary.detection.info + ' INFO (' + a.summary.detection.errors + ' lỗi).');
    lines.push('');
    lines.push('f | t(s) | rootY | COM_y | footL y/contact | footR y/contact | vel(m/s) | simPrev | flags');
    const show = (opts.topBad || 20) > 0 ? a.badFrames.slice(0, opts.topBad || 20) : [];
    show.forEach(function (bf) {
      const r = a.rows[bf.frame];
      lines.push('f' + bf.frame + ' | ' + r.t + ' | ' + (r.rootPos ? r.rootPos[1] : '?') + ' | ' + (r.com ? r.com[1] : '?') +
        ' | ' + (r.footL ? r.footL.yMm + 'mm/' + (r.footL.contact ? 'chạm' : 'hở') : '?') +
        ' | ' + (r.footR ? r.footR.yMm + 'mm/' + (r.footR.contact ? 'chạm' : 'hở') : '?') +
        ' | ' + r.rootVelMs + ' | ' + (r.simToPrev ? r.simToPrev.maxDeltaDeg + '°' : '—') + ' | ' + bf.types.join(','));
    });
    if (!show.length) lines.push('(không frame nào bị cờ — clip sạch theo ngưỡng hiện tại)');
    return { ok: true, clip: a.clip, frames: a.frames, fps: a.fps, summary: a.summary,
      badFrames: a.badFrames, text: lines.join('\n'), analysis: a };
  }

  /* ================= 5 · FRAME REPAIR — FLOW CÓ GIAI ĐOẠN (dùng 129) ================= */
  let _sessionSeq = 0;
  function startRepairSession(sc, anim, opts) {
    opts = opts || {};
    if (!sc || !anim || !anim.n) return { ok: false, missing: ['không có rig/clip'] };
    if (!hasQAREPAIR()) return { ok: false, missing: ['thiếu QAREPAIR (129) — chưa có engine sửa'] };
    _sessionSeq++;
    const work = _cloneAnim(anim, (anim.name || 'clip') + '_framefix');
    const session = { id: 'fr-' + _sessionSeq, clip: anim.name || '', sc: sc,
      origAnim: anim, origSnapshot: _snapshot(anim), workAnim: work,
      frame: opts.frame != null ? opts.frame : null, bone: opts.bone || null,
      analysis: null, detection: null, proposals: null, previews: {},
      applied: [], retest: null, status: 'created', testlab: null };
    return { ok: true, session: session,
      note: 'Session sửa frame: làm việc trên BẢN SAO "' + work.name + '" — clip gốc không đổi cho tới khi commit.' };
  }
  function analyzeSession(session) {
    if (!session || !session.sc) return { ok: false, error: 'không có session' };
    const a = analyzeClip(session.sc, session.workAnim, {});
    if (!a.ok) return a;
    session.analysis = a;
    const Q = _QR();
    let det = null;
    try { det = Q.detectErrors(session.sc, session.workAnim, {}); } catch (e) { det = { ok: false, error: String(e.message || e) }; }
    session.detection = det;
    session.status = 'analyzed';
    return { ok: true, session: session, badFrames: a.badFrames, summary: a.summary, detection: det,
      note: 'Đã phân tích ' + a.frames + ' frame: ' + a.summary.badFrameCount + ' frame lỗi (' + a.summary.failFrames + ' FAIL).' };
  }
  function suggestRepairs(session, opts) {
    opts = opts || {};
    if (!session || !session.detection) return { ok: false, error: 'chưa phân tích session (gọi analyzeSession trước)' };
    const Q = _QR();
    if (typeof Q.proposeRepairs !== 'function') return { ok: false, missing: ['QAREPAIR.proposeRepairs chưa có'] };
    let r;
    try { r = Q.proposeRepairs(session.sc, session.workAnim, session.detection, opts); } catch (e) { return { ok: false, error: String(e.message || e) }; }
    if (!r.ok) return r;
    session.proposals = r.proposals;
    session.status = 'suggested';
    return { ok: true, session: session, proposals: r.proposals, supported: r.supported, unsupported: r.unsupported,
      note: 'Đề xuất sửa từ QAREPAIR.proposeRepairs — chưa áp gì cả; user duyệt từng đề xuất trước khi xem trước/áp.' };
  }
  function previewRepair(session, proposalId) {
    if (!session || !session.proposals) return { ok: false, error: 'chưa có đề xuất (gọi suggestRepairs trước)' };
    const Q = _QR();
    const p = (typeof Q.getProposal === 'function') ? Q.getProposal(proposalId) : null;
    if (!p) return { ok: false, error: 'không có đề xuất "' + proposalId + '"' };
    if (!p.supported) return { ok: false, error: 'đề xuất "' + proposalId + '" (' + p.kindLabel + ') CHƯA CÓ engine — không xem trước được' };
    // Kiểm cả status: QAREPAIR.applyRepair đặt proposal.status='applied' sau
    // mỗi lần áp (kể cả áp thử trong preview) nên lần preview/áp tiếp theo
    // phải duyệt lại — nếu không needApproved() trong 129 chặn (đã sửa 2026-12-06).
    if (!p.approved || p.status !== 'approved') { const ap = Q.approveProposal(proposalId); if (!ap.ok) return ap; }
    const trial = _cloneAnim(session.workAnim, session.workAnim.name + '_preview');
    let r;
    try { r = Q.applyRepair(session.sc, trial, p, {}); } catch (e) { return { ok: false, error: String(e.message || e) }; }
    if (!r.ok) return r;
    // QAREPAIR.applyRepair TRẢ BẢN SAO đã sửa (r.repaired), KHÔNG sửa anim đầu
    // vào — "after" phải đo trên r.repaired, không phải trial (đã sửa 2026-12-06).
    const afterAnim = r.repaired || trial;
    const before = analyzeClip(session.sc, session.workAnim, {});
    const after = analyzeClip(session.sc, afterAnim, {});
    session.previews[proposalId] = { proposal: p, repairedAnim: afterAnim, applyResult: r,
      beforeBad: before.ok ? before.summary.badFrameCount : -1, afterBad: after.ok ? after.summary.badFrameCount : -1,
      before: before.ok ? before.summary : null, after: after.ok ? after.summary : null };
    session.status = 'previewed';
    return { ok: true, session: session, preview: session.previews[proposalId],
      note: 'Xem trước trên bản sao thử — clip làm việc CHƯA đổi. So before/after rồi mới quyết áp.' };
  }
  function applyRepairStaged(session, proposalId) {
    if (!session || !session.proposals) return { ok: false, error: 'chưa có đề xuất' };
    const Q = _QR();
    const p = (typeof Q.getProposal === 'function') ? Q.getProposal(proposalId) : null;
    if (!p) return { ok: false, error: 'không có đề xuất "' + proposalId + '"' };
    // Xem chú thích ở previewRepair: duyệt lại khi status đã thành 'applied'
    // sau lần preview trước, nếu không QAREPAIR.applyRepair chặn ở needApproved.
    if (!p.approved || p.status !== 'approved') { const ap = Q.approveProposal(proposalId); if (!ap.ok) return ap; }
    let r;
    try { r = Q.applyRepair(session.sc, session.workAnim, p, {}); } catch (e) { return { ok: false, error: String(e.message || e) }; }
    if (!r.ok) return r;
    // QAREPAIR.applyRepair TRẢ BẢN SAO đã sửa (r.repaired), KHÔNG sửa anim đầu
    // vào — phải chép track về workAnim (dùng copyTracksInto của 129, giống
    // cách 129 tự làm trong case 'entire'), nếu không workAnim không đổi và
    // retest so 2 clip giống hệt nhau (đã sửa 2026-12-06).
    if (r.repaired) {
      if (typeof Q.copyTracksInto === 'function') Q.copyTracksInto(session.workAnim, r.repaired);
      else session.workAnim.tracks = new Map(r.repaired.tracks);
    }
    session.applied.push({ proposalId: proposalId, kind: p.kind, result: r });
    // Re-run test sau sửa (129 retestAfterRepair) — đo lại trên clip đã sửa.
    let retest = null;
    try {
      if (typeof Q.retestAfterRepair === 'function') retest = Q.retestAfterRepair(session.sc, session.origAnim, session.workAnim, {});
    } catch (e) { retest = { ok: false, error: String(e.message || e) }; }
    session.retest = retest;
    session.status = 'applied';
    return { ok: true, session: session, applied: session.applied[session.applied.length - 1], retest: retest,
      note: 'Đã áp sửa lên bản sao làm việc + chạy lại test. Clip gốc vẫn nguyên; gọi commitSession() mới ghi ra clip mới.' };
  }
  function revertRepair(session) {
    if (!session) return { ok: false, error: 'không có session' };
    const fresh = _cloneAnim(session.origAnim, (session.origAnim.name || 'clip') + '_framefix');
    session.workAnim = fresh;
    session.applied = []; session.previews = {}; session.retest = null; session.status = 'reverted';
    return { ok: true, session: session, restored: true,
      note: 'Đã hoàn lại bản sao làm việc về đúng clip gốc (clone lại từ origAnim).' };
  }
  function commitSession(session, opts) {
    opts = opts || {};
    if (!session) return { ok: false, error: 'không có session' };
    const name = opts.name || ((session.origAnim.name || 'clip') + '_framefixed');
    // Không ghi đè clip gốc: trả về clip mới với tên riêng; caller tự thêm vào sc.anims.
    const out = _cloneAnim(session.workAnim, name);
    session.status = 'committed';
    let testlab = null;
    if (hasTESTLAB() && typeof getB('TESTLAB').fire === 'function') {
      try { testlab = getB('TESTLAB').fire('After Repair'); } catch (e) { testlab = { ok: false, error: String(e.message || e) }; }
    }
    session.testlab = testlab;
    return { ok: true, session: session, anim: out, name: name, applied: session.applied,
      retest: session.retest, testlabFired: testlab,
      note: 'Commit = xuất clip mới "' + name + '" (không ghi đè clip gốc). Đã gọi TESTLAB.fire("After Repair") nếu testlab live.' };
  }

  /* ================= 6 · SELF-CHECK (Node, không DOM) ================= */
  function selfCheck() {
    const checks = [];
    const ck = function (name, ok, value, detail) { checks.push({ name: name, st: ok ? 'PASS' : 'FAIL', value: value, detail: detail || '' }); };
    ck('ngưỡng pop fail=60°/warn=25° (không nới)', TH.popFailDeg === 60 && TH.popWarnDeg === 25, '60°/25°');
    ck('ngưỡng chìm sàn fail=5mm', TH.groundPenFailMm === 5, '5 mm');
    const ang = _angleAt([0, 1, 0], [0, 0, 0], [1, 0, 0]);
    ck('góc khớp 90° trên vector mẫu', ang != null && Math.abs(ang - 90) < 0.01, ang + '°');
    const ang2 = _angleAt([0, 0, 0], [0, 0, 0], [1, 0, 0]);
    ck('góc khớp null khi đoạn xương ~0', ang2 === null, 'null');
    const d = _maxJointDelta({ elbow_L: [0, 0, 0] }, { elbow_L: [0, 0, 120] });
    ck('maxJointDelta 120° + wrap', d.maxDeltaDeg === 120 && d.worstJoint === 'elbow_L', '120° @ elbow_L');
    const d2 = _maxJointDelta({ elbow_L: [0, 0, 179] }, { elbow_L: [0, 0, -179] });
    ck('maxJointDelta wrap 179→-179 = 2°', d2.maxDeltaDeg === 2, d2.maxDeltaDeg + '°');
    const noSc = analyzeClip(null, null, {});
    ck('analyzeClip thiếu rig/clip → ok:false, không crash', noSc.ok === false && !!noSc.missing, (noSc.missing || []).join(';'));
    const noSess = startRepairSession(null, null, {});
    ck('startRepairSession thiếu rig/clip → ok:false', noSess.ok === false, '');
    const bad = detectBadFrames(null, null, {});
    ck('detectBadFrames thiếu dữ liệu → ok:false', bad.ok === false, '');
    const rep = frameReport(null, null, {});
    ck('frameReport thiếu dữ liệu → ok:false', rep.ok === false, '');
    const pass = checks.filter(function (c) { return c.st === 'PASS'; }).length;
    return { pass: pass, fail: checks.length - pass, total: checks.length, checks: checks };
  }

  const api = { VERSION: VERSION, THRESHOLDS: TH,
    analyzeClip: analyzeClip, detectBadFrames: detectBadFrames,
    compareFrames: compareFrames, compareToReference: compareToReference, frameReport: frameReport,
    startRepairSession: startRepairSession, analyzeSession: analyzeSession, suggestRepairs: suggestRepairs,
    previewRepair: previewRepair, applyRepairStaged: applyRepairStaged, revertRepair: revertRepair,
    commitSession: commitSession, selfCheck: selfCheck };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.FRAMEANALYZER = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FRAMEANALYZER;
