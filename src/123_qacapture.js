"use strict";
/* ===================================================================================
   123_qacapture.js — FRAME CAPTURE (QA Phase 10) · Đội 13, CaRông / CASCADEUR AI PRO STUDIO
   Module "ANIMATION FRAME CAPTURE" (SPEC-QA-REPAIR.md mục 1 + §8 workflow + §9):
   20 tính năng — Capture Current / All / Batch / Selected Range / Auto Sampling;
   Before/After Editing, Physics Correction, AI Repair; Skeleton Overlay; Wireframe;
   Silhouette; Ground Contact; Center of Mass; Bone Positions; Motion Trajectory;
   Camera View; Multiple View Angles; Frame Comparison; Image Difference Detection;
   Contact Sheet Generator.

   Lõi thuần (không chạm DOM, không cần WebGL để test) — mọi hàm đều đo được
   bằng Node (xem test-qacapture-node.js). Render PNG thật + tải file là việc của
   UI 124_ui_qacapture.js (VIEW.snapshot() + <a download> trong trình duyệt).

   GHI RÕ THEO HẠ TẦNG SẴN CÓ (không bịa):
   · Chụp PNG thật trong trình duyệt: VIEW.snapshot() = canvas.toDataURL('image/png'),
     canvas có preserveDrawingBuffer: true (08_render.js:45,191) → chụp được.
   · Skeleton overlay: VIEW.overlay.lines, mỗi đoạn là [pA, pB], điểm
     [x,y,z,r,g,b,a] (như TRAJ.ghostLines) → skeletonLines() trả đúng format này.
   · Wireframe: VIEW.opts.wire có sẵn (08_render.js:128, `opts.mesh || opts.wire`)
     → bật opts.wire=true rồi snapshot là chụp wireframe thật.
   · Silhouette: viewport custom KHÔNG có render pass mask alpha riêng;
     opts.flat (uMode 2) chỉ là flat-shading, KHÔNG phải silhouette thật →
     silhouette ở đây ghi rõ là "xấp xỉ flat", mask thật CHƯA CÓ (cần render
     pass riêng — việc tích hợp sau).
   · Ground Contact: đo bằng cao độ khớp bàn chân (foot_L/foot_R) so với mặt
     đất y=0, ngưỡng tiếp xúc 20 mm. Đây là đo khớp, KHÔNG phải sole mesh-level
     (bộ test RigClaude có sole mesh-level — khi Python Test Suite trả kết quả
     thì metadata sẽ mang số đó; ở lõi JS chỉ ghi rõ nguồn đo).
   · Center of Mass: POSEX.com(sc, W) có sẵn (15_posex.js) — đo thật từ pose.
   · Lưu file: TRÌNH DUYỆT KHÔNG ghi được cây thư mục
     Project/QA/AnimationTests/<Clip>/Frames/... trực tiếp. Trình duyệt chỉ tải
     từng file xuống thư mục Downloads (tên file phẳng
     <clip>_frame_0001.png) + metadata JSON ghi đủ đường dẫn đích theo spec.
     Ghi thẳng cây thư mục vào ổ đĩa cần Local Service (Phase 11 / desktop sau)
     → ghi rõ trong pathsFor() + báo cáo QA-CAPTURE-REPORT.md.
   · Gửi sang Python Test Suite: payload JSON theo format buildTestPayload();
     runner Python thật là Phase 11 (Đội 11, rigclaude_test.py qua Pyodide) —
     CHƯA CÓ trong repo lúc này → submitToTestSuite() trả {ok:false, reason}
     rõ ràng thay vì giả vờ đã gửi.
   · three r128: lõi này không dùng THREE trực tiếp (chỉ dùng M/SK/POSE/POSEX/
     TIMELINE/TRAJ đã có) nên không phụ thuộc phiên bản three.
   =================================================================================== */
const QACAP = (() => {
  // Các module lõi là `const` top-level ở global lexical scope (như 103_timeline.js
  // dùng trực tiếp M/SK/POSE) — KHÔNG nằm trên window, nên đọc qua typeof-guard.
  const _M = () => (typeof M !== 'undefined' ? M : null);
  const _SK = () => (typeof SK !== 'undefined' ? SK : null);
  const _POSE = () => (typeof POSE !== 'undefined' ? POSE : null);
  const _POSEX = () => (typeof POSEX !== 'undefined' ? POSEX : null);
  const _TL = () => (typeof TIMELINE !== 'undefined' ? TIMELINE : null);
  const _TR = () => (typeof TRAJ !== 'undefined' ? TRAJ : null);
  const _BVHAPP = () => (typeof window !== 'undefined' && window.BVHAPP) ? window.BVHAPP : null;

  const VERSION = '1.0.0';
  const MODES = ['current', 'all', 'range', 'sampling', 'batch'];
  const SAMPLING = ['every-k', 'count', 'keyframes'];
  const PHASES = ['normal', 'before', 'after', 'physics-before', 'physics-after', 'repair-before', 'repair-after'];
  const VIEWS = ['persp', 'front', 'back', 'left', 'right', 'top', 'bottom'];
  const OVERLAYS = ['skeleton', 'wireframe', 'silhouette', 'ground', 'com', 'bones', 'trajectory'];
  const GROUND_CONTACT_MM = 20; // ngưỡng tiếp xúc: khớp bàn chân ≤ 20 mm trên mặt đất y=0
  const DIFF_THRESHOLD = 8;      // image diff: chênh lệch ≥ 8 / 255 mới tính là khác

  /* ---------- tên file / cây thư mục theo SPEC mục 1 ---------- */
  // frame nội bộ 0-based → số hiển thị 1-based, pad 4: f0 → frame_0001.png
  function frameFileName(frame) {
    const n = Math.max(0, Math.floor(frame)) + 1;
    return 'frame_' + String(n).padStart(4, '0') + '.png';
  }
  function sanitizeClipName(name) {
    return String(name == null ? 'clip' : name).trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '') || 'clip';
  }
  // Cấu trúc đích theo spec (ghi vào metadata; trình duyệt chỉ tải file phẳng).
  function pathsFor(clipName) {
    const clip = sanitizeClipName(clipName);
    const root = 'Project/QA/AnimationTests/' + clip + '/';
    return {
      clip, root,
      frames: root + 'Frames/',
      contactSheet: root + 'ContactSheet/',
      before: root + 'Before/',
      after: root + 'After/',
      metadata: root + 'Metadata/',
      // Tên file phẳng khi tải trong trình duyệt (không ghi được thư mục):
      flatName: f => clip + '_' + frameFileName(f),
      flatMetaName: phase => clip + '_metadata_' + (phase || 'normal') + '.json',
      note: 'Trình duyệt chỉ tải file phẳng xuống Downloads; ghi thẳng cây thư mục trên cần Local Service (Phase 11 / bản desktop).',
    };
  }
  function phaseDir(phase) {
    if (phase === 'before' || phase === 'physics-before' || phase === 'repair-before') return 'Before/';
    if (phase === 'after' || phase === 'physics-after' || phase === 'repair-after') return 'After/';
    return 'Frames/';
  }

  /* ---------- frame range / sampling ---------- */
  // opts: {mode, current, start, end, step, every, count, sampling, batchSize}
  function resolveRange(anim, opts) {
    opts = opts || {};
    if (!anim || !anim.n || anim.n < 1) return { ok: false, frames: [], error: 'Không có clip (anim.n = 0)' };
    const n = anim.n, mode = MODES.includes(opts.mode) ? opts.mode : 'all';
    const cur = Math.max(0, Math.min(n - 1, Math.floor(opts.current != null ? opts.current : 0)));
    let frames = [], error = null;
    if (mode === 'current') {
      frames = [cur];
    } else if (mode === 'all') {
      frames = Array.from({ length: n }, (_, i) => i);
    } else if (mode === 'range' || mode === 'batch') {
      const start = Math.max(0, Math.min(n - 1, Math.floor(opts.start != null ? opts.start : 0)));
      const end = Math.max(start, Math.min(n - 1, Math.floor(opts.end != null ? opts.end : n - 1)));
      const step = Math.max(1, Math.floor(opts.step || 1));
      for (let f = start; f <= end; f += step) frames.push(f);
      if (!frames.length) error = 'Range rỗng (start=' + start + ', end=' + end + ')';
    } else if (mode === 'sampling') {
      const sm = SAMPLING.includes(opts.sampling) ? opts.sampling : 'every-k';
      if (sm === 'every-k') {
        const every = Math.max(1, Math.floor(opts.every || 5));
        for (let f = 0; f < n; f += every) frames.push(f);
        if (frames[frames.length - 1] !== n - 1) frames.push(n - 1); // luôn giữ frame cuối
      } else if (sm === 'count') {
        const count = Math.max(1, Math.min(n, Math.floor(opts.count || 10)));
        frames = samplingFrames(n, { mode: 'count', count });
      } else { // keyframes: hợp các key xoay của mọi khớp (TIMELINE.extractKeys, tol 1°)
        const kf = keyframeFrames(anim, opts.tolDeg);
        if (!kf.ok) return { ok: false, frames: [], error: kf.error };
        frames = kf.frames;
      }
    }
    const out = { ok: !error, frames, mode, start: frames[0], end: frames[frames.length - 1], count: frames.length, total: n, error };
    if (mode === 'batch') {
      const bs = Math.max(1, Math.floor(opts.batchSize || 10));
      out.batchSize = bs;
      out.batches = [];
      for (let i = 0; i < frames.length; i += bs) out.batches.push(frames.slice(i, i + bs));
    }
    return out;
  }
  // N frame cách đều (bao gồm frame đầu + cuối) — toán thuần, test được.
  function samplingFrames(n, opts) {
    opts = opts || {};
    const count = Math.max(1, Math.min(n, Math.floor(opts.count || 10)));
    if (count === 1) return [0];
    const out = [];
    for (let i = 0; i < count; i++) out.push(Math.round(i * (n - 1) / (count - 1)));
    return [...new Set(out)];
  }
  // Các frame có keyframe thật (hợp key xoay mọi khớp, tol độ). Cần TIMELINE.
  function keyframeFrames(anim, tolDeg) {
    const tl = _TL();
    if (!tl || typeof tl.extractKeys !== 'function') return { ok: false, frames: [], error: 'TIMELINE.extractKeys chưa có — không lấy được keyframe thật' };
    const set = new Set([0, anim.n - 1]);
    for (const j of (anim.tracks ? [...anim.tracks.keys()] : [])) {
      try {
        const ks = tl.extractKeys(anim, j, 'r', tolDeg != null ? tolDeg : 1);
        (ks.keys || []).forEach(k => set.add(k.f));
      } catch (e) { /* khớp không có track xoay: bỏ qua */ }
    }
    return { ok: true, frames: [...set].sort((a, b) => a - b) };
  }

  /* ---------- pose / đo thật trên 1 frame ---------- */
  // Trả dữ liệu đo được của frame f: vị trí xương thế giới, COM, tiếp xúc đất.
  function framePoseData(sc, anim, frame) {
    const m = _M(), sk = _SK();
    if (!sc || !anim || !m || !sk) throw new Error('Thiếu M/SK hoặc scene/clip');
    const f = Math.max(0, Math.min(anim.n - 1, Math.floor(frame)));
    const W = sk.worldAt(sc, anim, f);
    const bones = sc.joints.map(j => {
      const p = m.m4pos(W[j]);
      return { joint: j, name: sc.nodes[j].name, pos: [+p[0].toFixed(6), +p[1].toFixed(6), +p[2].toFixed(6)] };
    });
    let com = null, comNote = null;
    const px = _POSEX();
    if (px && typeof px.com === 'function') {
      try { const c = px.com(sc, W); com = [+c[0].toFixed(6), +c[1].toFixed(6), +c[2].toFixed(6)]; }
      catch (e) { comNote = 'POSEX.com lỗi: ' + e.message; }
    } else comNote = 'POSEX.com chưa nạp — COM = null (không bịa số)';
    const R = sk.roles(sc);
    const footY = role => {
      const j = R[role];
      if (j == null) return null;
      return +m.m4pos(W[j])[1].toFixed(6);
    };
    const ground = {};
    for (const role of ['foot_L', 'foot_R', 'toe_L', 'toe_R']) {
      const y = footY(role);
      if (y != null) ground[role] = { y, yMm: +(y * 1000).toFixed(1), contact: y * 1000 <= GROUND_CONTACT_MM };
    }
    const hipsJ = R.hips;
    return {
      frame: f, time: +(f / anim.fps).toFixed(4), fps: anim.fps,
      joints: sc.joints.length, bones, com, comNote,
      ground, groundThresholdMm: GROUND_CONTACT_MM,
      hipsY: hipsJ != null ? +m.m4pos(W[hipsJ])[1].toFixed(6) : null,
      source: 'SK.worldAt + POSEX.com (đo thật trên clip)',
    };
  }
  // Đoạn thẳng skeleton cho VIEW.overlay.lines: [[pA, pB], ...], điểm [x,y,z,r,g,b,a].
  function skeletonLines(sc, anim, frame, opts) {
    opts = opts || {};
    const m = _M(), sk = _SK();
    if (!sc || !anim || !m || !sk) throw new Error('Thiếu M/SK hoặc scene/clip');
    const f = Math.max(0, Math.min(anim.n - 1, Math.floor(frame)));
    const W = sk.worldAt(sc, anim, f);
    const bad = new Set(opts.badJoints || []);
    const col = opts.color || [0.3, 0.75, 1, 1];       // xanh dương
    const badCol = opts.badColor || [1, 0.25, 0.25, 1]; // đỏ = khớp lỗi
    const lines = [];
    for (const j of sc.joints) {
      const p = sc.nodes[j].parent;
      if (p == null || !W[p] || !W[j]) continue;
      const a = m.m4pos(W[p]), b = m.m4pos(W[j]);
      const c = (bad.has(j) || bad.has(p)) ? badCol : col;
      lines.push([[+a[0].toFixed(6), +a[1].toFixed(6), +a[2].toFixed(6), ...c],
                  [+b[0].toFixed(6), +b[1].toFixed(6), +b[2].toFixed(6), ...c]]);
    }
    return lines;
  }
  // Quỹ đạo của 1 khớp (mặc định hông) trên [f0, f1]: dùng TRAJ nếu có, không thì tự lấy mẫu.
  function trajectoryLines(sc, anim, role, f0, f1) {
    const tr = _TR();
    const r = role || 'hips';
    if (tr && typeof tr.samplePath === 'function') {
      try {
        const path = tr.samplePath(sc, anim, r);
        const lo = Math.max(0, f0 || 0), hi = Math.min(anim.n - 1, f1 != null ? f1 : anim.n - 1);
        const pts = path.pts.slice(lo, hi + 1);
        return { role: r, points: pts, count: pts.length, source: 'TRAJ.samplePath' };
      } catch (e) { /* rơi xuống tự lấy mẫu */ }
    }
    const m = _M(), sk = _SK();
    const R = sk.roles(sc), j = R[r];
    if (j == null) throw new Error('Không có khớp role "' + r + '"');
    const lo = Math.max(0, f0 || 0), hi = Math.min(anim.n - 1, f1 != null ? f1 : anim.n - 1);
    const pts = [];
    for (let f = lo; f <= hi; f++) pts.push(Array.from(m.m4pos(sk.worldAt(sc, anim, f)[j])));
    return { role: r, points: pts, count: pts.length, source: 'SK.worldAt (tự lấy mẫu)' };
  }

  /* ---------- metadata / kế hoạch chụp ---------- */
  function makeMetadata(o) {
    // o: {clip, anim, frame, phase, view, overlays, pose, file, source}
    const paths = pathsFor(o.clip);
    const phase = PHASES.includes(o.phase) ? o.phase : 'normal';
    const view = VIEWS.includes(o.view) ? o.view : 'persp';
    const overlays = (o.overlays || []).filter(x => OVERLAYS.includes(x));
    const file = o.file || frameFileName(o.frame);
    return {
      version: 1, tool: 'QACAP Frame Capture (Phase 10)',
      clip: paths.clip, clipId: o.anim && o.anim.id ? o.anim.id : null,
      frame: Math.floor(o.frame), file,
      path: paths.root + phaseDir(phase) + file,
      flatDownloadName: paths.flatName(o.frame),
      time: +(Math.floor(o.frame) / (o.anim ? o.anim.fps : 30)).toFixed(4),
      fps: o.anim ? o.anim.fps : null, totalFrames: o.anim ? o.anim.n : null,
      phase, view, overlays,
      pose: o.pose || null,
      capturedAt: new Date().toISOString(),
      source: o.source || 'CaRong.html / VIEW.snapshot() PNG',
      storageNote: paths.note,
    };
  }
  // Kế hoạch chụp thuần (chưa render): UI duyệt từng item → set frame → VIEW.draw → snapshot.
  function buildCapturePlan(sc, anim, opts) {
    opts = opts || {};
    if (!sc || !anim) return { ok: false, error: 'Thiếu scene hoặc clip', frames: [] };
    const range = resolveRange(anim, opts);
    if (!range.ok) return { ok: false, error: range.error, frames: [] };
    const paths = pathsFor(anim.name || 'clip');
    const phase = PHASES.includes(opts.phase) ? opts.phase : 'normal';
    const views = (opts.views && opts.views.length ? opts.views : [opts.view || 'persp'])
      .filter(v => VIEWS.includes(v));
    const overlays = (opts.overlays || []).filter(x => OVERLAYS.includes(x));
    const frames = [];
    for (const f of range.frames) {
      for (const view of views) {
        let pose = null, poseError = null;
        try { pose = framePoseData(sc, anim, f); } catch (e) { poseError = e.message; }
        frames.push({
          frame: f, view, phase, overlays: overlays.slice(),
          file: frameFileName(f),
          path: paths.root + phaseDir(phase) + frameFileName(f),
          flatDownloadName: paths.flatName(f) + (views.length > 1 ? '.' + view : ''),
          meta: makeMetadata({ clip: anim.name, anim, frame: f, phase, view, overlays, pose, file: frameFileName(f) }),
          poseError,
        });
      }
    }
    return {
      ok: true, clip: paths.clip, mode: range.mode, phase, views, overlays,
      range: { start: range.start, end: range.end, count: range.count, total: range.total },
      batches: range.batches || null, batchSize: range.batchSize || null,
      frames, totalShots: frames.length,
      paths: { root: paths.root, frames: paths.frames, contactSheet: paths.contactSheet, before: paths.before, after: paths.after, metadata: paths.metadata },
      storageNote: paths.note,
    };
  }
  // So sánh 2 frame đã chụp (dựa trên pose trong metadata).
  function compareFrameMeta(metaA, metaB) {
    if (!metaA || !metaB) throw new Error('Thiếu metadata 2 frame');
    const out = { frameA: metaA.frame, frameB: metaB.frame, frameDelta: metaB.frame - metaA.frame,
      timeDelta: +(metaB.time - metaA.time).toFixed(4), sameClip: metaA.clip === metaB.clip,
      samePhase: metaA.phase === metaB.phase, sameView: metaA.view === metaB.view,
      comDeltaMm: null, boneMaxDeltaMm: null, boneMeanDeltaMm: null, worstBone: null };
    const pA = metaA.pose, pB = metaB.pose;
    if (pA && pB) {
      if (pA.com && pB.com) {
        const d = Math.hypot(pB.com[0] - pA.com[0], pB.com[1] - pA.com[1], pB.com[2] - pA.com[2]);
        out.comDeltaMm = +(d * 1000).toFixed(2);
      }
      if (pA.bones && pB.bones && pA.bones.length === pB.bones.length) {
        let sum = 0, max = 0, worst = null;
        for (let i = 0; i < pA.bones.length; i++) {
          const a = pA.bones[i].pos, b = pB.bones[i].pos;
          const dd = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 1000;
          sum += dd;
          if (dd > max) { max = dd; worst = pA.bones[i].name; }
        }
        out.boneMaxDeltaMm = +max.toFixed(2);
        out.boneMeanDeltaMm = +(sum / pA.bones.length).toFixed(2);
        out.worstBone = worst;
      }
    }
    return out;
  }

  /* ---------- contact sheet ---------- */
  // Lưới ô: count ảnh, cols cột, mỗi ô cellW×cellH, pad viền. Toán thuần.
  function contactSheetLayout(count, cols, cellW, cellH, pad) {
    const c = Math.max(1, Math.floor(cols || 6));
    const w = Math.max(1, Math.floor(cellW || 160)), h = Math.max(1, Math.floor(cellH || 120));
    const p = Math.max(0, Math.floor(pad != null ? pad : 4));
    const rows = Math.max(1, Math.ceil(count / c));
    const cells = [];
    for (let i = 0; i < count; i++) {
      const r = Math.floor(i / c), col = i % c;
      cells.push({ i, row: r, col, x: p + col * (w + p), y: p + r * (h + p), w, h });
    }
    return { cols: c, rows, count, cellW: w, cellH: h, pad: p,
      width: p + c * (w + p), height: p + rows * (h + p), cells };
  }
  function contactSheetSpec(frames, opts) {
    opts = opts || {};
    const layout = contactSheetLayout(frames.length, opts.cols || 6, opts.cellW || 160, opts.cellH || 120, opts.pad);
    return {
      clip: opts.clip || null, title: (opts.clip || 'clip') + ' — contact sheet (' + frames.length + ' frame)',
      layout,
      cells: frames.map((f, i) => ({ ...layout.cells[i], frame: f.frame != null ? f.frame : f, file: f.file || frameFileName(f.frame != null ? f.frame : f) })),
    };
  }

  /* ---------- image difference (RGBA Uint8Array, w×h) ---------- */
  function imageDiff(a, b, w, h, opts) {
    opts = opts || {};
    if (!a || !b) throw new Error('Thiếu dữ liệu ảnh (RGBA Uint8Array)');
    if (a.length !== b.length) throw new Error('2 ảnh khác kích thước byte (' + a.length + ' vs ' + b.length + ')');
    const n = w * h;
    if (a.length !== n * 4) throw new Error('Độ dài RGBA không khớp w×h×4 (' + a.length + ' vs ' + (n * 4) + ')');
    const thr = opts.threshold != null ? opts.threshold : DIFF_THRESHOLD;
    let changed = 0, sumAbs = 0, maxAbs = 0, sumChanged = 0;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      let d = 0;
      for (let c = 0; c < 3; c++) { const dd = Math.abs(a[o + c] - b[o + c]); if (dd > d) d = dd; }
      sumAbs += d;
      if (d > maxAbs) maxAbs = d;
      if (d >= thr) {
        changed++; sumChanged += d;
        const x = i % w, y = Math.floor(i / w);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    return {
      pixels: n, changed, changedPct: +(changed / n * 100).toFixed(3),
      meanAbs: +(sumAbs / n).toFixed(4), maxAbs,
      meanAbsChanged: changed ? +(sumChanged / changed).toFixed(2) : 0,
      bbox: changed ? { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 } : null,
      threshold: thr,
      verdict: changed === 0 ? 'identical' : (changed / n < 0.01 ? 'near-identical' : 'different'),
    };
  }

  /* ---------- gửi sang Python Test Suite (Phase 11 — chưa có runner) ---------- */
  function buildTestPayload(plan, extra) {
    if (!plan || !plan.frames) throw new Error('Thiếu capture plan');
    return {
      tool: 'rigclaude', engine: 'rigclaude_test.py (730 luật, Pyodide/CPython — Phase 11)',
      version: 1, clip: plan.clip, mode: plan.mode, phase: plan.phase,
      generatedAt: new Date().toISOString(),
      frames: plan.frames.map(it => ({
        frame: it.frame, file: it.file, path: it.path, time: it.meta.time, view: it.view,
        com: it.meta.pose ? it.meta.pose.com : null,
        ground: it.meta.pose ? it.meta.pose.ground : null,
      })),
      testGroups: ['skeleton', 'bone', 'joint', 'ikfk', 'skinning', 'pose', 'physics', 'balance', 'foot', 'hand', 'trajectory', 'keyframe', 'loop', 'export', 'visual'],
      note: 'Payload sẵn sàng cho Python Test Runner (Phase 11). Chưa có runner trong repo lúc này.',
      extra: extra || null,
    };
  }
  function submitToTestSuite(payload) {
    const app = _BVHAPP();
    const runner = app && (app.PYTEST || app.PYTHON_TESTS);
    if (runner && typeof runner.run === 'function') {
      try { return { ok: true, result: runner.run(payload) }; }
      catch (e) { return { ok: false, error: 'Runner lỗi: ' + e.message }; }
    }
    return { ok: false, error: 'CHƯA CÓ Python Test Runner (Phase 11 — Đội 11): payload đã tạo xong, chưa gửi được. Xem buildTestPayload().', payloadReady: !!payload };
  }

  /* ---------- self-check (Node) ---------- */
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value) => checks.push({ name, ok: !!ok, value: String(value == null ? '' : value) });
    try {
      ck('frameFileName(0) = frame_0001.png', frameFileName(0) === 'frame_0001.png', frameFileName(0));
      ck('frameFileName(60) = frame_0061.png', frameFileName(60) === 'frame_0061.png', frameFileName(60));
      ck('sanitizeClipName bỏ ký tự cấm', sanitizeClipName('Walk / Mixamo: v2') === 'Walk_Mixamo_v2', sanitizeClipName('Walk / Mixamo: v2'));
      const p = pathsFor('Walk Mixamo');
      ck('pathsFor root đúng spec', p.root === 'Project/QA/AnimationTests/Walk_Mixamo/', p.root);
      ck('pathsFor có đủ 6 thư mục', !!(p.frames && p.contactSheet && p.before && p.after && p.metadata), '6 mục');
      const fake = { n: 61, fps: 30, name: 'Walk', tracks: new Map() };
      const rAll = resolveRange(fake, { mode: 'all' });
      ck('resolveRange all: 61 frame', rAll.ok && rAll.frames.length === 61 && rAll.frames[60] === 60, rAll.frames.length + ' frame');
      const rRg = resolveRange(fake, { mode: 'range', start: 10, end: 20, step: 2 });
      ck('resolveRange range 10..20 step 2: 6 frame', rRg.frames.join(',') === '10,12,14,16,18,20', rRg.frames.join(','));
      const rSm = resolveRange(fake, { mode: 'sampling', sampling: 'count', count: 7 });
      ck('sampling count 7 trên 61f: đầu 0 cuối 60', rSm.frames[0] === 0 && rSm.frames[6] === 60 && rSm.frames.length === 7, rSm.frames.join(','));
      const rEk = resolveRange(fake, { mode: 'sampling', sampling: 'every-k', every: 10 });
      ck('sampling every-10: giữ frame cuối 60', rEk.frames.join(',') === '0,10,20,30,40,50,60', rEk.frames.join(','));
      const rBt = resolveRange(fake, { mode: 'batch', start: 0, end: 20, step: 1, batchSize: 10 });
      ck('batch 0..20 size 10: 3 batch (10/10/1)', rBt.batches.length === 3 && rBt.batches[2].length === 1, rBt.batches.map(b => b.length).join('/'));
      const rBad = resolveRange(null, { mode: 'all' });
      ck('resolveRange clip null → ok:false', !rBad.ok && !!rBad.error, rBad.error);
      const lay = contactSheetLayout(61, 6, 160, 120, 4);
      ck('contactSheet 61 ảnh, 6 cột: 11 hàng × 61 ô', lay.rows === 11 && lay.cells.length === 61, lay.rows + ' hàng, ' + lay.cells.length + ' ô');
      ck('contactSheet ô cuối đúng vị trí', lay.cells[60].row === 10 && lay.cells[60].col === 0, 'r10 c0');
      const w = 4, h = 2, a = new Uint8Array(w * h * 4).fill(128), b = new Uint8Array(w * h * 4).fill(128);
      const d0 = imageDiff(a, b, w, h);
      ck('imageDiff 2 ảnh giống hệt: changed=0, verdict identical', d0.changed === 0 && d0.verdict === 'identical', 'changed=' + d0.changed);
      b[0] = 200; b[1] = 200; b[2] = 200;
      const d1 = imageDiff(a, b, w, h);
      ck('imageDiff 1 pixel khác: changed=1, bbox 1×1', d1.changed === 1 && d1.bbox.w === 1 && d1.bbox.h === 1, 'changed=' + d1.changed + ' maxAbs=' + d1.maxAbs);
      const d2 = imageDiff(a, b, w, h, { threshold: 100 });
      ck('imageDiff threshold 100 > lệch 72: changed=0', d2.changed === 0, 'changed=' + d2.changed);
      let threw = false;
      try { imageDiff(a, new Uint8Array(4), w, h); } catch (e) { threw = true; }
      ck('imageDiff khác kích thước → throw', threw, 'throw');
      const meta = makeMetadata({ clip: 'Walk', anim: fake, frame: 5, phase: 'before', view: 'front', overlays: ['skeleton'] });
      ck('makeMetadata: frame 5 → file frame_0006.png, path Before/', meta.file === 'frame_0006.png' && meta.path.indexOf('Before/') >= 0, meta.path);
      ck('makeMetadata: time = 5/30 s', Math.abs(meta.time - 5 / 30) < 1e-4, 'time=' + meta.time);
      const sub = submitToTestSuite({ frames: [] });
      ck('submitToTestSuite khi chưa có runner → ok:false rõ lý do', !sub.ok && /CHƯA CÓ/.test(sub.error), sub.error.slice(0, 40));
    } catch (e) {
      checks.push({ name: 'selfCheck crash', ok: false, value: e.message });
    }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { VERSION, MODES, SAMPLING, PHASES, VIEWS, OVERLAYS, GROUND_CONTACT_MM, DIFF_THRESHOLD,
    frameFileName, sanitizeClipName, pathsFor, phaseDir,
    resolveRange, samplingFrames, keyframeFrames,
    framePoseData, skeletonLines, trajectoryLines,
    makeMetadata, buildCapturePlan, compareFrameMeta,
    contactSheetLayout, contactSheetSpec, imageDiff,
    buildTestPayload, submitToTestSuite, selfCheck };
})();

if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.QACAP = QACAP;
