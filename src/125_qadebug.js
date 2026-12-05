"use strict";
/* ===================================================================================
   125_qadebug.js — FRAME-BY-FRAME DEBUGGER (QA Phase 12) · Đội 13, CaRông
   Module "FRAME-BY-FRAME DEBUGGER" (SPEC-QA-REPAIR.md mục 5 + §9):
   Jump To Error Frame; Previous/Next Error; Frame Step Forward/Backward;
   Compare Neighbor Frames; Compare Bone Transforms; Compare Pose; Compare
   Trajectory; Compare Physics Values; Show Error Markers; Highlight Incorrect
   Bones; Show Failed Test Details; Replay Error Segment.

   Lõi thuần (không chạm DOM) — đo được bằng Node (test-qacapture-node.js).
   MÓC VÀO TIMELINE ĐỘI 7 (không viết timeline mới): nhảy frame = đặt S.frame
   (player chung của trang, 12_ui.js + 104_ui_timeline.js dùng S.playing/S.frame);
   replay segment = TIMELINE.setLoopRange(anim, start, end) + S.playing = true
   (cơ chế loop-range đã có, ANIMEDIT-REPORT.md §8.3). Việc đặt S.frame /
   gọi VIEW.draw() là của UI 126_ui_qadebug.js — lõi này chỉ TÍNH frame đích
   và số đo so sánh, trả về cho UI.

   Nguồn lỗi: danh sách lỗi do Python Test Suite (Phase 11) hoặc QA Capture
   (Phase 10) trả về — dạng [{frame, type, test, group, joint, value, unit,
   detail, severity}]. Lõi KHÔNG tự sinh lỗi giả: danh sách rỗng → mọi hàm
   nhảy trả null + lý do rõ ràng.
   =================================================================================== */
const QADEBUG = (() => {
  // Như 123: đọc module lõi qua typeof-guard (global lexical scope, không phải window).
  const _M = () => (typeof M !== 'undefined' ? M : null);
  const _SK = () => (typeof SK !== 'undefined' ? SK : null);
  const _POSE = () => (typeof POSE !== 'undefined' ? POSE : null);
  const _POSEX = () => (typeof POSEX !== 'undefined' ? POSEX : null);
  const _TL = () => (typeof TIMELINE !== 'undefined' ? TIMELINE : null);

  const VERSION = '1.0.0';
  const SEVERITY = ['info', 'warn', 'fail'];

  /* ---------- danh sách lỗi ---------- */
  function normalizeErrors(errors) {
    const list = Array.isArray(errors) ? errors : [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i] || {};
      const frame = Math.floor(e.frame);
      if (!Number.isFinite(frame) || frame < 0) continue; // bỏ lỗi không có frame hợp lệ
      out.push({
        id: e.id || ('err_' + i),
        frame,
        type: String(e.type || 'UNKNOWN'),
        test: String(e.test || e.group || 'unknown'),
        group: String(e.group || e.test || 'unknown'),
        joint: e.joint != null ? String(e.joint) : null,
        value: typeof e.value === 'number' ? e.value : null,
        unit: e.unit || null,
        detail: e.detail || '',
        severity: SEVERITY.includes(e.severity) ? e.severity : 'fail',
      });
    }
    out.sort((a, b) => a.frame - b.frame || (a.type < b.type ? -1 : 1));
    return out;
  }
  function newErrorList(errors) {
    const es = normalizeErrors(errors);
    const byFrame = new Map();
    for (const e of es) {
      if (!byFrame.has(e.frame)) byFrame.set(e.frame, []);
      byFrame.get(e.frame).push(e);
    }
    return { errors: es, count: es.length, frames: [...byFrame.keys()].sort((a, b) => a - b), byFrame };
  }
  function errorsAtFrame(list, frame) {
    if (!list) return [];
    return (list.byFrame && list.byFrame.get(Math.floor(frame))) || list.errors.filter(e => e.frame === Math.floor(frame));
  }
  function errorFrames(list) { return list ? list.frames.slice() : []; }

  /* ---------- nhảy frame ---------- */
  // Lỗi gần nhất với frame cho trước (Jump To Error Frame từ 1 frame bất kỳ).
  function jumpTo(list, frame) {
    if (!list || !list.errors.length) return { ok: false, frame: null, error: null, distance: null, reason: 'Danh sách lỗi rỗng — chưa có lỗi nào từ Python Test Suite' };
    const f = Math.floor(frame);
    let best = null, bestD = Infinity;
    for (const e of list.errors) {
      const d = Math.abs(e.frame - f);
      if (d < bestD || (d === bestD && e.frame < best.frame)) { best = e; bestD = d; }
    }
    return { ok: true, frame: best.frame, error: best, distance: bestD, exact: bestD === 0 };
  }
  function nextError(list, cur, wrap) {
    if (!list || !list.errors.length) return { ok: false, frame: null, error: null, reason: 'Danh sách lỗi rỗng' };
    const f = Math.floor(cur);
    for (const e of list.errors) if (e.frame > f) return { ok: true, frame: e.frame, error: e, distance: e.frame - f };
    if (wrap) { const e = list.errors[0]; return { ok: true, frame: e.frame, error: e, distance: e.frame - f, wrapped: true }; }
    return { ok: false, frame: null, error: null, reason: 'Đã ở lỗi cuối cùng (frame ' + list.errors[list.errors.length - 1].frame + ')' };
  }
  function prevError(list, cur, wrap) {
    if (!list || !list.errors.length) return { ok: false, frame: null, error: null, reason: 'Danh sách lỗi rỗng' };
    const f = Math.floor(cur);
    for (let i = list.errors.length - 1; i >= 0; i--) {
      const e = list.errors[i];
      if (e.frame < f) return { ok: true, frame: e.frame, error: e, distance: f - e.frame };
    }
    if (wrap) { const e = list.errors[list.errors.length - 1]; return { ok: true, frame: e.frame, error: e, distance: f - e.frame, wrapped: true }; }
    return { ok: false, frame: null, error: null, reason: 'Đã ở lỗi đầu tiên (frame ' + list.errors[0].frame + ')' };
  }
  // Bước frame ±d, kẹp trong [0, n-1] (dùng chung với transport của Timeline).
  function stepFrame(anim, cur, d) {
    const n = anim && anim.n ? anim.n : 1;
    return Math.max(0, Math.min(n - 1, Math.round(cur) + d));
  }
  // Đoạn phát lại quanh frame lỗi: [frame-pad, frame+pad] kẹp trong clip.
  function segmentFor(list, frame, pad) {
    const p = Math.max(0, Math.floor(pad != null ? pad : 10));
    const jt = jumpTo(list, frame);
    const center = jt.ok ? jt.frame : Math.floor(frame);
    return { center, error: jt.ok ? jt.error : null, errorFound: jt.ok,
      start: Math.max(0, center - p), end: center + p, pad: p, frames: null };
  }
  function replaySegment(list, anim, frame, pad) {
    const seg = segmentFor(list, frame, pad);
    const n = anim && anim.n ? anim.n : 1;
    seg.end = Math.min(n - 1, seg.end);
    seg.frames = seg.end - seg.start + 1;
    // Range cho TIMELINE.setLoopRange (Đội 7): {in, out} — UI gọi setLoopRange + S.playing=true.
    seg.loopRange = { in: seg.start, out: seg.end };
    return seg;
  }

  /* ---------- so sánh ---------- */
  function _worldAt(sc, anim, f) {
    const sk = _SK();
    return sk.worldAt(sc, anim, Math.max(0, Math.min(anim.n - 1, Math.floor(f))));
  }
  // Compare Pose: vị trí thế giới từng khớp ở 2 frame (mm).
  function comparePoses(sc, anim, fA, fB) {
    const m = _M();
    if (!sc || !anim || !m) throw new Error('Thiếu M/SK hoặc scene/clip');
    const WA = _worldAt(sc, anim, fA), WB = _worldAt(sc, anim, fB);
    const perJoint = [];
    let sum = 0, sumSq = 0, max = 0, worst = null;
    for (const j of sc.joints) {
      const a = m.m4pos(WA[j]), b = m.m4pos(WB[j]);
      const dd = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 1000;
      perJoint.push({ joint: j, name: sc.nodes[j].name, deltaMm: +dd.toFixed(3) });
      sum += dd; sumSq += dd * dd;
      if (dd > max) { max = dd; worst = sc.nodes[j].name; }
    }
    const n = perJoint.length || 1;
    return { frameA: Math.floor(fA), frameB: Math.floor(fB), joints: perJoint.length,
      maxMm: +max.toFixed(3), meanMm: +(sum / n).toFixed(3), rmsMm: +Math.sqrt(sumSq / n).toFixed(3),
      worstJoint: worst, perJoint };
  }
  // Compare Neighbor Frames: f-1 / f / f+1 (pose delta từng cặp).
  function compareNeighbors(sc, anim, f) {
    const n = anim.n;
    const c = Math.max(0, Math.min(n - 1, Math.floor(f)));
    const out = { frame: c, pairs: [] };
    if (c > 0) out.pairs.push({ a: c - 1, b: c, ...comparePoses(sc, anim, c - 1, c) });
    if (c < n - 1) out.pairs.push({ a: c, b: c + 1, ...comparePoses(sc, anim, c, c + 1) });
    return out;
  }
  // Compare Bone Transforms: 1 khớp ở 2 frame — lệch vị trí (mm) + lệch xoay cục bộ (độ).
  function compareBoneTransforms(sc, anim, fA, fB, joint) {
    const m = _M(), pose = _POSE();
    if (!sc || !anim || !m || !pose) throw new Error('Thiếu M/POSE hoặc scene/clip');
    const j = typeof joint === 'number' ? joint : sc.joints.find(k => sc.nodes[k].name === joint);
    if (j == null || j < 0 || j >= sc.nodes.length) throw new Error('Không tìm thấy khớp "' + joint + '"');
    const pA = pose.sample(sc, anim, fA), pB = pose.sample(sc, anim, fB);
    const WA = pose.world(pA), WB = pose.world(pB);
    const posA = m.m4pos(WA[j]), posB = m.m4pos(WB[j]);
    const posDeltaMm = +Math.hypot(posB[0] - posA[0], posB[1] - posA[1], posB[2] - posA[2]) * 1000;
    // Xoay cục bộ: quaternion của khớp trong pose (p.r[j]).
    const qA = pA.r[j], qB = pB.r[j];
    const rotDeltaDeg = +(m.qangle(qA, qB) * (m.R2D || 180 / Math.PI)).toFixed(4);
    return { joint: j, name: sc.nodes[j].name, frameA: Math.floor(fA), frameB: Math.floor(fB),
      posDeltaMm: +posDeltaMm.toFixed(3), rotDeltaDeg,
      localPosA: [+posA[0].toFixed(4), +posA[1].toFixed(4), +posA[2].toFixed(4)],
      localPosB: [+posB[0].toFixed(4), +posB[1].toFixed(4), +posB[2].toFixed(4)] };
  }
  // Compare Trajectory: quỹ đạo khớp role quanh 2 frame (±pad), căn điểm đầu về 0 rồi đo lệch.
  function compareTrajectory(sc, anim, fA, fB, role, pad) {
    const m = _M(), sk = _SK();
    if (!sc || !anim || !m || !sk) throw new Error('Thiếu M/SK hoặc scene/clip');
    const r = role || 'hips';
    const R = sk.roles(sc), j = R[r];
    if (j == null) throw new Error('Không có khớp role "' + r + '"');
    const p = Math.max(0, Math.floor(pad != null ? pad : 5));
    const path = c => {
      const pts = [];
      for (let k = Math.max(0, c - p); k <= Math.min(anim.n - 1, c + p); k++) pts.push(m.m4pos(_worldAt(sc, anim, k)[j]));
      return pts;
    };
    const A = path(Math.floor(fA)), B = path(Math.floor(fB));
    const n = Math.min(A.length, B.length);
    if (!n) throw new Error('Không lấy được quỹ đạo (clip quá ngắn)');
    const a0 = A[0], b0 = B[0];
    let sum = 0, sumSq = 0, max = 0;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot((B[i][0] - b0[0]) - (A[i][0] - a0[0]), (B[i][1] - b0[1]) - (A[i][1] - a0[1]), (B[i][2] - b0[2]) - (A[i][2] - b0[2])) * 1000;
      sum += d; sumSq += d * d; if (d > max) max = d;
    }
    return { role: r, joint: j, frameA: Math.floor(fA), frameB: Math.floor(fB), pad: p, points: n,
      maxMm: +max.toFixed(3), meanMm: +(sum / n).toFixed(3), rmsMm: +Math.sqrt(sumSq / n).toFixed(3) };
  }
  // Compare Physics Values: COM, cao độ hông, cao độ 2 bàn chân, tốc độ hông tại 2 frame.
  function comparePhysics(sc, anim, fA, fB) {
    const m = _M(), sk = _SK(), px = _POSEX();
    if (!sc || !anim || !m || !sk) throw new Error('Thiếu M/SK hoặc scene/clip');
    const R = sk.roles(sc);
    const vals = f => {
      const W = _worldAt(sc, anim, f);
      const com = (px && typeof px.com === 'function') ? px.com(sc, W) : null;
      const at = role => { const j = R[role]; return j != null ? +m.m4pos(W[j])[1].toFixed(6) : null; };
      // tốc độ hông: |pos(f) - pos(f-1)| / dt (m/s), frame 0 → 0
      let hipsVel = 0;
      if (f > 0 && R.hips != null) {
        const W0 = _worldAt(sc, anim, f - 1);
        hipsVel = m.dist(m.m4pos(W[R.hips]), m.m4pos(W0[R.hips])) * anim.fps;
      }
      return { frame: Math.floor(f), com: com ? [+com[0].toFixed(4), +com[1].toFixed(4), +com[2].toFixed(4)] : null,
        hipsY: at('hips'), footLY: at('foot_L'), footRY: at('foot_R'), hipsVelMs: +hipsVel.toFixed(4) };
    };
    const A = vals(fA), B = vals(fB);
    const d = (x, y) => (x != null && y != null) ? +((y - x) * 1000).toFixed(2) : null;
    return { frameA: A.frame, frameB: B.frame, A, B,
      comDeltaMm: (A.com && B.com) ? +(Math.hypot(B.com[0] - A.com[0], B.com[1] - A.com[1], B.com[2] - A.com[2]) * 1000).toFixed(2) : null,
      hipsYDeltaMm: d(A.hipsY, B.hipsY), footLYDeltaMm: d(A.footLY, B.footLY), footRYDeltaMm: d(A.footRY, B.footRY),
      hipsVelDeltaMs: +(B.hipsVelMs - A.hipsVelMs).toFixed(4),
      comNote: A.com ? null : 'POSEX.com chưa nạp — COM = null (không bịa số)' };
  }

  /* ---------- markers / chi tiết lỗi ---------- */
  // Vạch lỗi trên timeline: mỗi frame lỗi → {frame, count, types, worst severity}.
  function errorMarkers(list, nFrames) {
    if (!list || !list.errors.length) return [];
    const sevRank = { info: 0, warn: 1, fail: 2 };
    return list.frames
      .filter(f => nFrames == null || (f >= 0 && f < nFrames))
      .map(f => {
        const es = errorsAtFrame(list, f);
        const types = [...new Set(es.map(e => e.type))];
        const worst = es.reduce((w, e) => (sevRank[e.severity] > sevRank[w] ? e.severity : w), 'info');
        return { frame: f, count: es.length, types, worst };
      });
  }
  // Nhóm lỗi theo test/type: số lượng, frame, giá trị tệ nhất.
  function failedTestDetails(list) {
    if (!list || !list.errors.length) return [];
    const groups = new Map();
    for (const e of list.errors) {
      const key = e.test + ' / ' + e.type;
      if (!groups.has(key)) groups.set(key, { test: e.test, type: e.type, count: 0, frames: [], worstValue: null, worstFrame: null, worstUnit: e.unit, severity: 'info' });
      const g = groups.get(key);
      g.count++;
      g.frames.push(e.frame);
      if (e.value != null && (g.worstValue == null || Math.abs(e.value) > Math.abs(g.worstValue))) { g.worstValue = e.value; g.worstFrame = e.frame; g.worstUnit = e.unit; }
      if (e.severity === 'fail') g.severity = 'fail';
      else if (e.severity === 'warn' && g.severity !== 'fail') g.severity = 'warn';
    }
    return [...groups.values()].sort((a, b) => b.count - a.count).map(g => ({ ...g, frames: [...new Set(g.frames)].sort((x, y) => x - y) }));
  }
  // Khớp cần tô đỏ ở frame lỗi (từ trường joint của lỗi tại frame đó).
  function highlightJoints(list, frame, sc) {
    const es = errorsAtFrame(list, frame);
    const names = [...new Set(es.map(e => e.joint).filter(Boolean))];
    let indices = [];
    if (sc) {
      indices = names.map(nm => sc.joints.find(j => sc.nodes[j].name === nm)).filter(j => j != null);
    }
    return { frame: Math.floor(frame), errors: es.length, joints: names, indices };
  }
  // Range cho TIMELINE.setLoopRange để UI phát lại đoạn lỗi (Đội 7).
  function loopRangeForSegment(anim, start, end) {
    const tl = _TL();
    if (tl && typeof tl.setLoopRange === 'function') return tl.setLoopRange(anim, start, end);
    if (!anim) return null;
    const a = Math.max(0, Math.min(anim.n - 1, Math.floor(start)));
    const b = Math.max(a, Math.min(anim.n - 1, Math.floor(end)));
    anim.loopRange = { in: a, out: b };
    return anim.loopRange;
  }
  function clearLoopRange(anim) {
    const tl = _TL();
    if (tl && typeof tl.setLoopRange === 'function') return tl.setLoopRange(anim, null, null);
    if (anim) anim.loopRange = null;
    return null;
  }

  /* ---------- self-check (Node, toán thuần + danh sách lỗi mẫu) ---------- */
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value) => checks.push({ name, ok: !!ok, value: String(value == null ? '' : value) });
    try {
      const sample = [
        { frame: 42, type: 'FOOT_SLIDING', test: 'foot', joint: 'mixamorig:LeftFoot', value: 0.032, unit: 'm', severity: 'fail' },
        { frame: 42, type: 'FOOT_SLIDING', test: 'foot', joint: 'mixamorig:RightFoot', value: 0.021, unit: 'm', severity: 'warn' },
        { frame: 17, type: 'JOINT_LIMIT', test: 'joint', joint: 'mixamorig:LeftArm', value: 142, unit: 'deg', severity: 'fail' },
        { frame: 55, type: 'GROUND_PENETRATION', test: 'physics', joint: 'mixamorig:LeftFoot', value: -0.018, unit: 'm', severity: 'fail' },
      ];
      const L = newErrorList(sample);
      ck('newErrorList: 4 lỗi, frames sắp xếp 17/42/55', L.count === 4 && L.frames.join(',') === '17,42,55', L.frames.join(','));
      ck('errorsAtFrame(42): 2 lỗi', errorsAtFrame(L, 42).length === 2, '2');
      const nx = nextError(L, 20);
      ck('nextError từ 20 → 42', nx.ok && nx.frame === 42, 'frame ' + nx.frame);
      const pv = prevError(L, 50);
      ck('prevError từ 50 → 42', pv.ok && pv.frame === 42, 'frame ' + pv.frame);
      const nxEnd = nextError(L, 55);
      ck('nextError ở lỗi cuối → ok:false', !nxEnd.ok, nxEnd.reason);
      const nxWrap = nextError(L, 55, true);
      ck('nextError wrap từ 55 → 17', nxWrap.ok && nxWrap.frame === 17 && nxWrap.wrapped, 'frame ' + nxWrap.frame);
      const jt = jumpTo(L, 40);
      ck('jumpTo từ 40 → lỗi gần nhất 42 (cách 2)', jt.ok && jt.frame === 42 && jt.distance === 2, 'frame ' + jt.frame + ' d=' + jt.distance);
      const jtEx = jumpTo(L, 17);
      ck('jumpTo đúng frame lỗi 17 → exact', jtEx.ok && jtEx.exact, 'exact');
      const fake = { n: 61 };
      ck('stepFrame kẹp: 60+1 → 60', stepFrame(fake, 60, 1) === 60, '60');
      ck('stepFrame kẹp: 0-1 → 0', stepFrame(fake, 0, -1) === 0, '0');
      const seg = replaySegment(L, fake, 42, 10);
      ck('replaySegment frame 42 pad 10 → [32,52], 21 frame', seg.start === 32 && seg.end === 52 && seg.frames === 21, '[' + seg.start + ',' + seg.end + ']');
      const segEdge = replaySegment(L, fake, 55, 10);
      ck('replaySegment frame 55 pad 10 kẹp cuối → end 60', segEdge.end === 60, 'end ' + segEdge.end);
      const mk = errorMarkers(L, 61);
      ck('errorMarkers: 3 frame, frame 42 count 2 worst fail', mk.length === 3 && mk.find(m => m.frame === 42).count === 2 && mk.find(m => m.frame === 42).worst === 'fail', mk.length + ' markers');
      const det = failedTestDetails(L);
      ck('failedTestDetails: nhóm foot/FOOT_SLIDING count 2, worst 0.032', det.find(g => g.type === 'FOOT_SLIDING').count === 2 && det.find(g => g.type === 'FOOT_SLIDING').worstValue === 0.032, det.length + ' nhóm');
      const hl = highlightJoints(L, 42);
      ck('highlightJoints frame 42: 2 khớp', hl.joints.length === 2, hl.joints.join(','));
      const E = newErrorList([]);
      ck('danh sách rỗng: jumpTo ok:false + lý do', !jumpTo(E, 10).ok && !!jumpTo(E, 10).reason, 'rỗng');
      ck('danh sách rỗng: nextError ok:false', !nextError(E, 0).ok, 'rỗng');
      ck('danh sách rỗng: errorMarkers []', errorMarkers(E, 61).length === 0, '[]');
      const bad = newErrorList([{ frame: -5, type: 'X' }, { type: 'Y' }, { frame: 3, type: 'Z' }]);
      ck('normalizeErrors bỏ lỗi frame âm/thiếu frame: chỉ còn 1', bad.count === 1 && bad.frames[0] === 3, bad.count + ' lỗi');
    } catch (e) {
      checks.push({ name: 'selfCheck crash', ok: false, value: e.message });
    }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { VERSION, SEVERITY,
    normalizeErrors, newErrorList, errorsAtFrame, errorFrames,
    jumpTo, nextError, prevError, stepFrame, segmentFor, replaySegment,
    comparePoses, compareNeighbors, compareBoneTransforms, compareTrajectory, comparePhysics,
    errorMarkers, failedTestDetails, highlightJoints,
    loopRangeForSegment, clearLoopRange, selfCheck };
})();

if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.QADEBUG = QADEBUG;
