"use strict";
/* ===================================================================================
   157_animedit_tools.js — ANIMATION EDITING TOOLS (Đội 6 · vòng AI AutoPosing +
   Animation Editing cho CaRong.html) · lõi toán, KHÔNG DOM.

   DÙNG LẠI, không viết lại:
     · TIMELINE (103): cloneAnim, retimeAnim, jointsForMask/MASKS, createTransport.
     · POSE (10): sample / localEuler / setLocalEuler / writeFrame (Euler cục bộ
       theo tư thế nghỉ, thứ tự XYZ, độ).
     · MOCAPX (107): measureJitter (đo jitter °/frame) — nếu có; nếu không thì
       bản đo cùng công thức trong module này.
     · VIDMOCAPX (123): smoothEulerSeries (Savitzky-Golay / One Euro / Kalman
       trên Euler cục bộ từng khớp) — nếu có; nếu không thì bản lọc cùng hệ số
       trong module này (SG w5 [-3,12,17,12,-3]/35, w7 [-2,3,6,7,6,3,-2]/21;
       One Euro Casiez et al.; Kalman random-walk — cùng công thức 123).
       LƯU Ý (AUDIT-AUTOPOSE §7.1): 123_video_mocap.js là file DỰ PHÒNG, loader
       CaRong KHÔNG nạp — trong trang thật, đường fallback nội bộ mới là đường
       chạy; delegate chỉ kích hoạt ở bvh.html / harness Node (nơi 123 được nạp).
     · CASCADEUR (98): smoothClip (Gaussian trên track quat, đo popMaxDeg) —
       tham chiếu chéo cho bộ lọc Gaussian; retimeClip (98:2051) đo khung hình
       nhưng tính n2 = round(n×factor) (khác TIMELINE.retimeAnim dùng
       round((n−1)×factor)+1 — module này dùng TIMELINE để n mới khớp chuẩn
       keyframe đầu/cuối).
     · TIMELINE.loopError / makeLoop (103:344/362) cho đo khép vòng — báo cả
       before/after (loop 0° sau blend là khép vòng cưỡng bức, không phải bằng
       chứng motion tự nhiên khép vòng — AUDIT §4).
     · TRAJ (105): smoothSavGol — tham chiếu, không gọi trực tiếp (lọc theo
       điểm 3D, không phù hợp chuỗi Euler).
     · Retarget v2 (CTRL.retarget qua MOCAPX.retargetV2) + IK Fix B (FOOTLOCK /
       POSE.solveChain): module này KHÔNG retarget, KHÔNG IK — chỉ sửa clip đã
       có; ghi rõ trong báo cáo.
     · §4C (spec bổ sung): Tween Machine / Inbetweening — tweenRange (nội suy
       procedural giữa 2 tư thế bằng slerp/lerp + easing, dùng M.qslerp sẵn có);
       Ghost Frames / Onion Skin — ghostFrames bọc TRAJ.ghostFrames (105) +
       ghostLines vẽ vào VIEW.overlay.lines (08_render.js, mẫu 106_ui_traj.js).
     · §4F Secondary Motion: chỉ phần Motion Smoothing (smoothClip) — KHÔNG
       làm physics lag/overlap (SECONDARY 111) hay secondary procedural khác.

   NGUYÊN TẮC BẮT BUỘC:
     · Mọi phép sửa trả về clip MỚI (clone qua TIMELINE.cloneAnim) — KHÔNG BAO
       GIỜ ghi đè clip gốc, KHÔNG sửa tại chỗ anim đầu vào (harness kiểm bằng
       hash track trước/sau).
     · Mọi phép sửa đều đi qua applyEdit() → ghi vào UndoStack (snapshot clone,
       tối đa 50) — Hoàn tác / Làm lại trả đúng clip.
     · Đo thật bằng số: mỗi hàm trả kèm report {trước, sau, sai số} thay vì
       chỉ trả clip.

   Clip chuẩn của trang: anim = { name, fps, n, tracks: Map<j, {r, t}> }.
   Idle = đứng thở. Mọi clip sinh ở đây là procedural, ghi rõ.
   =================================================================================== */
const ANIMEDIT = (() => {
  const VERSION = '1.0-animedit-157';
  /* Tra cứu module khác: const top-level chỉ sống trong global LEXICAL scope —
     globalThis[n]/window[n] KHÔNG thấy chúng (mẫu 107_mocap.js). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'TIMELINE': return typeof TIMELINE !== 'undefined' ? TIMELINE : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'VIDMOCAPX': return typeof VIDMOCAPX !== 'undefined' ? VIDMOCAPX : undefined;
    case 'CASCADEUR': return typeof CASCADEUR !== 'undefined' ? CASCADEUR : undefined;
    case 'TRAJ': return typeof TRAJ !== 'undefined' ? TRAJ : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('ANIMEDIT cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const gM = () => need(has('M'), 'M (01_math.js)');
  const gSK = () => need(has('SK'), 'SK (02_skel.js)');
  const gPOSE = () => need(has('POSE'), 'POSE (10_pose.js)');
  const gTL = () => need(has('TIMELINE'), 'TIMELINE (103_timeline.js)');
  const R2D = 180 / Math.PI;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const D2R = Math.PI / 180;

  /* ================= BỘ PHẬN (PARTS) — nhãn tiếng Việt ================= */
  /* role chuẩn (SK.roles): shoulder/upperarm/lowerarm/hand + _L/_R, upperleg/
     lowerleg/foot/toe, spine/chest/neck/head, hips. Tay bao gồm cả ngón (mọi
     khớp con của hand) nếu rig có xương ngón. Fallback theo tên khi roles
     thiếu (rig CMU/BVH lạ tên: RightArm/RightForeArm/RightHand…). */
  const PARTS = {
    rightArm: { label: 'Tay phải', roles: ['shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R'], fingers: 'hand_R',
      nameRe: /right\s*(shoulder|arm|forearm|elbow|wrist|hand|finger|thumb|index|middle|ring|pinky)/i },
    leftArm: { label: 'Tay trái', roles: ['shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L'], fingers: 'hand_L',
      nameRe: /left\s*(shoulder|arm|forearm|elbow|wrist|hand|finger|thumb|index|middle|ring|pinky)/i },
    rightLeg: { label: 'Chân phải', roles: ['upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'],
      nameRe: /right\s*(hip|thigh|upleg|leg|knee|shin|ankle|foot|toe)/i },
    leftLeg: { label: 'Chân trái', roles: ['upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L'],
      nameRe: /left\s*(hip|thigh|upleg|leg|knee|shin|ankle|foot|toe)/i },
    head: { label: 'Đầu / cổ', roles: ['neck', 'head'],
      nameRe: /^(neck|head|headtop)/i },
    torso: { label: 'Thân (hông + cột sống)', roles: ['hips', 'spine', 'chest'],
      nameRe: /^(hips|pelvis|spine|chest|spine\d)/i },
    all: { label: 'Toàn thân', roles: null, nameRe: null }
  };
  const PART_LABELS = Object.fromEntries(Object.entries(PARTS).map(([k, v]) => [k, v.label]));

  /* sel: 'rightArm' | {part} | {joints:[idx]} | {jointNames:[...]} | {roles:[...]}.
     Trả danh sách nodeIdx đã sắp theo thứ tự sc.joints. */
  function resolveJoints(sc, sel) {
    const sk = gSK();
    if (!sel || sel === 'all') return sc.joints.slice();
    if (typeof sel === 'string') sel = { part: sel };
    if (Array.isArray(sel.joints)) return sel.joints.filter(j => sc.joints.includes(j));
    if (Array.isArray(sel.jointNames)) {
      const byName = new Map(sc.nodes.map((n, i) => [n.name, i]));
      return sel.jointNames.map(n => byName.get(n)).filter(j => j != null && sc.joints.includes(j));
    }
    const out = new Set();
    const R = sk.roles(sc);
    const addRole = r => { if (R[r] != null) out.add(R[r]); };
    if (Array.isArray(sel.roles)) sel.roles.forEach(addRole);
    const parts = sel.part ? [sel.part] : (Array.isArray(sel.parts) ? sel.parts : []);
    for (const p of parts) {
      const def = PARTS[p];
      if (!def) throw new Error('Bộ phận không rõ: ' + p);
      if (!def.roles) { sc.joints.forEach(j => out.add(j)); continue; }
      /* Ưu tiên roles (tôn trọng sc.roleMap — cách sửa cho rig lạ tên). Chỉ khi
         roles KHÔNG tìm được khớp nào cho bộ phận này mới fallback theo tên —
         nếu không, tên xương (vd mixamorig:RightArm) sẽ đè lại roleMap. */
      const before = out.size;
      def.roles.forEach(addRole);
      /* ngón tay: mọi khớp con của hand (nếu rig có xương ngón) */
      if (def.fingers && R[def.fingers] != null) {
        const stack = [R[def.fingers]];
        while (stack.length) { const j = stack.pop();
          for (const c of sc.nodes[j].children) if (sc.joints.includes(c) && !out.has(c)) { out.add(c); stack.push(c); } }
      }
      if (out.size === before && def.nameRe) {
        for (const j of sc.joints) if (def.nameRe.test(sc.nodes[j].name)) out.add(j);
        /* mở rộng ngón từ khớp tay tìm được theo tên (RightWrist/Hand…) */
        if (def.fingers) {
          const hands = [...out].filter(j => /hand|wrist/i.test(sc.nodes[j].name));
          for (const h of hands) {
            const stack = [h];
            while (stack.length) { const j = stack.pop();
              for (const c of sc.nodes[j].children) if (sc.joints.includes(c) && !out.has(c)) { out.add(c); stack.push(c); } }
          }
        }
      }
    }
    return sc.joints.filter(j => out.has(j));
  }
  const partInfo = (sc, part) => {
    const js = resolveJoints(sc, part);
    return { part, label: PARTS[part] ? PARTS[part].label : String(part), joints: js.length,
      names: js.map(j => sc.nodes[j].name) };
  };

  /* ================= đo / lấy mẫu ================= */
  /* Euler cục bộ (°) của khớp j ở frame f (số thực → nội suy). */
  const eulerAt = (sc, anim, j, f) => gPOSE().localEuler(gPOSE().sample(sc, anim, f), j);
  /* Chuỗi Euler đã unwrap (±180° liền mạch) của khớp j trên toàn clip. */
  function eulerSeries(sc, anim, j) {
    const M = gM(), POSE = gPOSE();
    const out = [];
    let prev = null;
    for (let k = 0; k < anim.n; k++) {
      const e = POSE.localEuler(POSE.sample(sc, anim, k), j);
      const u = prev ? M.unwrapEuler(prev, e) : e;
      out.push(u); prev = u;
    }
    return out;
  }
  /* Góc lệch tối đa (°) giữa 2 clip trên các khớp + frame cho trước.
     Dùng quaternion cục bộ (so với tư thế nghỉ) — không phụ thuộc Euler wrap. */
  function maxDeltaDeg(sc, a, b, joints, f0, f1) {
    const M = gM(), POSE = gPOSE();
    const js = joints || sc.joints;
    const lo = f0 == null ? 0 : Math.max(0, f0);
    const hi = f1 == null ? Math.min(a.n, b.n) - 1 : Math.min(Math.max(lo, f1), Math.min(a.n, b.n) - 1);
    let max = 0, arg = null;
    for (let k = lo; k <= Math.min(hi, a.n - 1, b.n - 1); k++) {
      const pa = POSE.sample(sc, a, k), pb = POSE.sample(sc, b, k);
      for (const j of js) {
        const qa = M.qmul(M.qconj(sc.nodes[j].r), pa.r[j]);
        const qb = M.qmul(M.qconj(sc.nodes[j].r), pb.r[j]);
        const d = M.qangle(qa, qb) * R2D;
        if (d > max) { max = d; arg = { frame: k, joint: sc.nodes[j].name }; }
      }
    }
    return { maxDeg: max, at: arg };
  }
  /* Jitter °/frame: góc xoay thế giới trung bình đổi mỗi frame (cùng công thức
     MOCAPX.measureJitter — 107). Dùng MOCAPX khi có để 2 nơi ra cùng 1 số. */
  function measureJitter(sc, anim, opts = {}) {
    const MX = has('MOCAPX');
    if (MX && typeof MX.measureJitter === 'function') {
      const r = MX.measureJitter(sc, anim, opts);
      return { meanDegPerFrame: r.meanDegPerFrame, worstDegPerFrame: r.worstDegPerFrame,
        worstJoint: r.worstJoint, worstFrame: r.worstFrame, via: 'MOCAPX.measureJitter' };
    }
    const M = gM(), sk = gSK();
    const frames = [];
    const maxF = opts.maxFrames ?? 240;
    const step = anim.n > maxF ? Math.ceil(anim.n / maxF) : 1;
    for (let k = 0; k < anim.n; k += step) frames.push(k);
    if (frames[frames.length - 1] !== anim.n - 1) frames.push(anim.n - 1);
    let sum = 0, cnt = 0, worst = 0, worstJoint = null, worstFrame = 0;
    for (let fi = 1; fi < frames.length; fi++) {
      const A = sk.worldAt(sc, anim, frames[fi - 1]), B = sk.worldAt(sc, anim, frames[fi]);
      for (const j of sc.joints) {
        const qa = M.m32q(M.m4rot3(A[j])), qb = M.m32q(M.m4rot3(B[j]));
        const a = M.qangle(qa, qb) * R2D;
        sum += a; cnt++;
        if (a > worst) { worst = a; worstJoint = sc.nodes[j].name; worstFrame = frames[fi]; }
      }
    }
    return { meanDegPerFrame: +(sum / Math.max(1, cnt)).toFixed(3), worstDegPerFrame: +worst.toFixed(2),
      worstJoint, worstFrame, via: 'ANIMEDIT (cùng công thức MOCAPX)' };
  }

  /* ================= lõi sửa trên Euler (clone trước, chỉ ghi frame đổi) ================= */
  /* fn(euler, k, j) → euler mới (độ, XYZ). Áp cho joints × frame [f0,f1]. */
  function editEulerRange(sc, anim, joints, f0, f1, fn) {
    const POSE = gPOSE(), TL = gTL();
    const out = TL.cloneAnim(anim);
    const lo = clamp(Math.round(f0 == null ? 0 : f0), 0, anim.n - 1);
    const hi = clamp(Math.round(f1 == null ? anim.n - 1 : f1), lo, anim.n - 1);
    for (const j of joints) {
      const series = eulerSeries(sc, anim, j);
      for (let k = lo; k <= hi; k++) {
        const p = POSE.sample(sc, out, k);
        POSE.setLocalEuler(p, j, fn(series[k].slice(), k, j));
        POSE.writeFrame(out, k, p, [j]);
      }
    }
    return { anim: out, f0: lo, f1: hi, frames: hi - lo + 1, joints: joints.length };
  }

  /* 1 · SỬA NHIỀU FRAME — dời/offset khớp theo độ trên 1 trục (hoặc cả 3). */
  function rangeOffset(sc, anim, opts = {}) {
    const joints = resolveJoints(sc, opts.sel || opts.part || 'all');
    if (!joints.length) throw new Error('Không có khớp nào trong lựa chọn');
    const deg = opts.degrees ?? opts.deg ?? 0;
    const axis = opts.axis ?? 'x'; // 'x'|'y'|'z'|'all'
    const axes = axis === 'all' ? [0, 1, 2] : [{ x: 0, y: 1, z: 2 }[String(axis).toLowerCase()] ?? 0];
    const r = editEulerRange(sc, anim, joints, opts.f0, opts.f1, (e) => {
      for (const c of axes) e[c] += deg;
      return e;
    });
    /* đo thật: lệch Euler đúng bằng offset trên dải, 0 ngoài dải */
    const probe = joints[0];
    const before = eulerSeries(sc, anim, probe), after = eulerSeries(sc, r.anim, probe);
    let inMaxErr = 0, outMax = 0;
    for (let k = 0; k < anim.n; k++) {
      for (const c of axes) {
        const d = after[k][c] - before[k][c];
        if (k >= r.f0 && k <= r.f1) inMaxErr = Math.max(inMaxErr, Math.abs(d - deg));
        else outMax = Math.max(outMax, Math.abs(d));
      }
    }
    return { ok: true, op: 'rangeOffset', ...r, axis, degrees: deg,
      jointNames: joints.map(j => sc.nodes[j].name),
      measured: { inRangeErrDeg: +inMaxErr.toFixed(4), outRangeMaxDeg: +outMax.toFixed(4) },
      note: 'Sửa trên bản sao — clip gốc không đổi.' };
  }
  /* 1b · Scale biên độ quanh tư thế nghỉ (Euler cục bộ nghỉ = 0): e' = e × factor. */
  function rangeScale(sc, anim, opts = {}) {
    const joints = resolveJoints(sc, opts.sel || opts.part || 'all');
    if (!joints.length) throw new Error('Không có khớp nào trong lựa chọn');
    const factor = opts.factor ?? 1;
    if (!(factor >= 0)) throw new Error('factor scale phải ≥ 0');
    const axis = opts.axis ?? 'all';
    const axes = axis === 'all' ? [0, 1, 2] : [{ x: 0, y: 1, z: 2 }[String(axis).toLowerCase()] ?? 0];
    const r = editEulerRange(sc, anim, joints, opts.f0, opts.f1, (e) => {
      for (const c of axes) e[c] *= factor;
      return e;
    });
    const probe = joints[0];
    const before = eulerSeries(sc, anim, probe), after = eulerSeries(sc, r.anim, probe);
    let inMaxErr = 0, outMax = 0;
    for (let k = 0; k < anim.n; k++) {
      for (const c of axes) {
        const want = (k >= r.f0 && k <= r.f1) ? before[k][c] * factor : before[k][c];
        const d = Math.abs(after[k][c] - want);
        if (k >= r.f0 && k <= r.f1) inMaxErr = Math.max(inMaxErr, d); else outMax = Math.max(outMax, d);
      }
    }
    return { ok: true, op: 'rangeScale', ...r, axis, factor,
      jointNames: joints.map(j => sc.nodes[j].name),
      measured: { inRangeErrDeg: +inMaxErr.toFixed(4), outRangeMaxDeg: +outMax.toFixed(4) },
      note: 'Scale quanh tư thế nghỉ (Euler cục bộ nghỉ = 0°). Sửa trên bản sao.' };
  }
  /* 1c · Đặt giá trị tuyệt đối (°) cho 1 trục trên dải frame. */
  function rangeSet(sc, anim, opts = {}) {
    const joints = resolveJoints(sc, opts.sel || opts.part || 'all');
    if (!joints.length) throw new Error('Không có khớp nào trong lựa chọn');
    const value = opts.value ?? opts.degrees ?? 0;
    const axis = opts.axis ?? 'x';
    const c = { x: 0, y: 1, z: 2 }[String(axis).toLowerCase()] ?? 0;
    const r = editEulerRange(sc, anim, joints, opts.f0, opts.f1, (e) => { e[c] = value; return e; });
    const probe = joints[0];
    const after = eulerSeries(sc, r.anim, probe);
    let inMaxErr = 0;
    for (let k = r.f0; k <= r.f1; k++) inMaxErr = Math.max(inMaxErr, Math.abs(after[k][c] - value));
    return { ok: true, op: 'rangeSet', ...r, axis, value,
      jointNames: joints.map(j => sc.nodes[j].name),
      measured: { inRangeErrDeg: +inMaxErr.toFixed(4) },
      note: 'Đặt giá trị tuyệt đối trên dải frame. Sửa trên bản sao.' };
  }

  /* ================= 2 · TIMING — kéo giãn / nén thời gian ================= */
  /* Bọc TIMELINE.retimeAnim (lấy mẫu lại qua POSE.sample) + đo sai số giữ
     hình dạng theo pha: so khớp tại cùng pha u ∈ [0,1] trên 2 clip. */
  function retimeClip(sc, anim, factor) {
    const TL = gTL();
    if (!(factor > 0)) throw new Error('factor retime phải > 0');
    const out = TL.retimeAnim(sc, anim, factor);
    out.name = (anim.name || 'clip') + ' ×' + factor;
    /* đo pha: 21 mẫu đều trên [0,1], lệch góc cục bộ tối đa/TB mọi khớp */
    let max = 0, sum = 0, cnt = 0, worstAt = null;
    const N = 21;
    for (let s = 0; s < N; s++) {
      const u = s / (N - 1);
      const pa = gPOSE().sample(sc, anim, u * (anim.n - 1));
      const pb = gPOSE().sample(sc, out, u * (out.n - 1));
      let m = 0;
      for (const j of sc.joints) {
        const qa = gM().qmul(gM().qconj(sc.nodes[j].r), pa.r[j]);
        const qb = gM().qmul(gM().qconj(sc.nodes[j].r), pb.r[j]);
        m = Math.max(m, gM().qangle(qa, qb) * R2D);
      }
      sum += m; cnt++;
      if (m > max) { max = m; worstAt = { phase: +u.toFixed(2) }; }
    }
    return { ok: true, op: 'retime', anim: out, factor,
      nBefore: anim.n, nAfter: out.n, fps: anim.fps,
      durBeforeS: +(anim.n / anim.fps).toFixed(3), durAfterS: +(out.n / anim.fps).toFixed(3),
      phase: { maxDeg: +max.toFixed(4), meanDeg: +(sum / Math.max(1, cnt)).toFixed(4), worstAt },
      note: 'Retime = lấy mẫu lại qua POSE.sample (TIMELINE.retimeAnim); hình dạng giữ theo pha.' };
  }

  /* ================= 3 · TỐC ĐỘ PHÁT ================= */
  /* Transport dùng chung TIMELINE.createTransport (speed, loop, tick). Đo thời
     lượng phát THỰC bằng cách tick mô phỏng với dt = 1/60 s cho tới frame cuối
     (loop tắt) — không đoán bằng công thức. */
  function simulatePlayback(anim, speed, opts = {}) {
    const TL = gTL();
    if (!(speed > 0)) throw new Error('speed phải > 0');
    const tr = TL.createTransport(anim);
    tr.speed = speed; tr.loop = false; tr.playing = true; tr.seek(0);
    const dt = 1 / 60;
    let wall = 0, ticks = 0;
    const cap = Math.ceil((anim.n / anim.fps / speed) * 60) + 600;
    while (tr.playing && ticks < cap) { tr.tick(dt); wall += dt; ticks++; }
    const theory = (anim.n - 1) / anim.fps / speed;
    return { ok: true, speed, frames: anim.n, fps: anim.fps,
      durationTheoryS: +theory.toFixed(3), durationMeasuredS: +wall.toFixed(3),
      errS: +(wall - theory).toFixed(3), ticks, endedAtFrame: +tr.frame.toFixed(2),
      note: 'Đo bằng tick mô phỏng dt=1/60 s (transport thật của TIMELINE, loop tắt).' };
  }
  const playbackDurations = (anim, speeds = [0.5, 1, 2]) =>
    speeds.map(s => simulatePlayback(anim, s));

  /* ================= 4 · ĐỘ MƯỢT — bộ lọc 1D trên Euler ================= */
  /* Euler wrap: bước nhảy >170° giữa 2 frame liên tiếp trên 1 kênh = chuỗi đã
     quấn ±180°. VIDMOCAPX.smoothEulerSeries KHÔNG unwrap trước khi lọc nên
     trên clip có wrap (video_mocap.bvh: 21 lần, tệ nhất 359,1° @ RightForeArm)
     nó làm jitter TĂNG (3,556 → 5,777 °/frame, đo thật) — vì vậy smoothClip
     chỉ delegate khi KHÔNG có wrap, có wrap thì dùng fallback có unwrap. */
  function hasEulerWrap(sc, anim, thr = 170) {
    const POSE = gPOSE();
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
  /* Hệ số chuẩn — cùng công thức VIDMOCAPX (123_video_mocap.js) để 2 đường
     (delegate / fallback) ra cùng 1 kết quả khi cùng tham số. */
  const SG_COEF = { 5: { c: [-3, 12, 17, 12, -3], s: 35 }, 7: { c: [-2, 3, 6, 7, 6, 3, -2], s: 21 } };
  function sgSmooth1D(values, window = 5) {
    const cf = SG_COEF[window] || SG_COEF[5];
    const h = (cf.c.length - 1) / 2, out = new Array(values.length);
    for (let i = 0; i < values.length; i++) {
      let s = 0, w = 0;
      for (let d = -h; d <= h; d++) {
        const j = clamp(i + d, 0, values.length - 1);
        s += cf.c[d + h] * values[j]; w += cf.c[d + h];
      }
      out[i] = s / (w || cf.s);
    }
    return out;
  }
  function oneEuro1D(values, opts = {}) {
    const minCutoff = opts.minCutoff ?? 1.0, beta = opts.beta ?? 0.05, dCutoff = opts.dCutoff ?? 1.0, freq = opts.freq ?? 30;
    const alpha = (cutoff) => { const te = 1 / freq, tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / te); };
    const out = new Array(values.length);
    let xPrev = values[0], dxPrev = 0;
    for (let i = 0; i < values.length; i++) {
      const dx = i === 0 ? 0 : (values[i] - xPrev) * freq;
      const aD = alpha(dCutoff), dxHat = aD * dx + (1 - aD) * dxPrev;
      const cutoff = minCutoff + beta * Math.abs(dxHat);
      const a = alpha(cutoff);
      const xHat = a * values[i] + (1 - a) * (i === 0 ? values[0] : out[i - 1]);
      out[i] = xHat; xPrev = values[i]; dxPrev = dxHat;
    }
    return out;
  }
  function kalman1D(values, opts = {}) {
    const q = opts.q ?? 0.001, r = opts.r ?? 0.05;
    const out = new Array(values.length);
    let x = values[0], p = 1;
    for (let i = 0; i < values.length; i++) {
      const pPred = p + q, k = pPred / (pPred + r);
      x = x + k * (values[i] - x); p = (1 - k) * pPred; out[i] = x;
    }
    return out;
  }
  function gaussian1D(values, sigma = 1.5) {
    const r = Math.max(1, Math.ceil(sigma * 3)), n = values.length;
    const w = []; let ws = 0;
    for (let k = -r; k <= r; k++) { const v = Math.exp(-(k * k) / (2 * sigma * sigma)); w.push(v); ws += v; }
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += w[k + r] * values[clamp(i + k, 0, n - 1)];
      out[i] = s / ws;
    }
    return out;
  }
  const FILTERS = {
    'savitzky-golay': { label: 'Savitzky–Golay w5', fn: v => sgSmooth1D(v, 5) },
    'savitzky-golay-7': { label: 'Savitzky–Golay w7', fn: v => sgSmooth1D(v, 7) },
    'one-euro': { label: 'One Euro', fn: (v, o) => oneEuro1D(v, o) },
    'kalman': { label: 'Kalman', fn: (v, o) => kalman1D(v, o) },
    'gaussian': { label: 'Gaussian σ=1.5', fn: v => gaussian1D(v, 1.5) }
  };
  /* Fallback nội bộ (khi VIDMOCAPX chưa nạp): lọc Euler unwrap từng khớp. */
  function smoothEulerFallback(sc, anim, filterName, opts = {}) {
    const POSE = gPOSE(), TL = gTL();
    const f = FILTERS[filterName];
    if (!f) throw new Error('Bộ lọc không rõ: ' + filterName);
    const before = measureJitter(sc, anim, {});
    const out = TL.cloneAnim(anim, (anim.name || 'clip') + '_' + filterName);
    const poses = [];
    for (let k = 0; k < anim.n; k++) poses.push(POSE.sample(sc, anim, k));
    for (const j of sc.joints) {
      const series = [[], [], []];
      let prev = null;
      for (let k = 0; k < anim.n; k++) {
        const e = POSE.localEuler(poses[k], j);
        const u = prev ? gM().unwrapEuler(prev, e) : e;
        prev = u;
        for (let c = 0; c < 3; c++) series[c].push(u[c]);
      }
      const f0 = f.fn(series[0], opts), f1 = f.fn(series[1], opts), f2 = f.fn(series[2], opts);
      for (let k = 0; k < anim.n; k++) POSE.setLocalEuler(poses[k], j, [f0[k], f1[k], f2[k]]);
    }
    for (let k = 0; k < anim.n; k++) POSE.writeFrame(out, k, poses[k]);
    const after = measureJitter(sc, out, {});
    return { ok: true, anim: out, filter: filterName, via: 'ANIMEDIT-fallback (cùng hệ số VIDMOCAPX)',
      before: { meanDegPerFrame: before.meanDegPerFrame, worstDegPerFrame: before.worstDegPerFrame },
      after: { meanDegPerFrame: after.meanDegPerFrame, worstDegPerFrame: after.worstDegPerFrame },
      deltaPct: before.meanDegPerFrame > 0 ? +((1 - after.meanDegPerFrame / before.meanDegPerFrame) * 100).toFixed(1) : 0 };
  }
  /* Làm mượt clip: ưu tiên VIDMOCAPX.smoothEulerSeries (123, code cleanup sẵn
     có) — NHƯNG chỉ khi clip không có Euler wrap (xem hasEulerWrap: VIDMOCAPX
     không unwrap nên trên clip có wrap nó làm jitter TĂNG, đo thật
     3,556 → 5,777 °/frame trên video_mocap.bvh). Có wrap → fallback có unwrap.
     Báo cáo số thật cả khi tệ hơn. */
  function smoothClip(sc, anim, filterName = 'savitzky-golay', opts = {}) {
    const VX = has('VIDMOCAPX');
    const wrap = hasEulerWrap(sc, anim);
    /* VIDMOCAPX.smoothEulerSeries chỉ nhận đúng 3 tên ('savitzky-golay' /
       'one-euro' / 'kalman') — tên khác đều rơi về SG w5 (đã đo: w7 và
       gaussian cho cùng 1 số 1.836 trên walk). Nên chỉ delegate 3 tên đó;
       'savitzky-golay-7' và 'gaussian' đi fallback (có implement riêng). */
    const DELEGABLE = ['savitzky-golay', 'one-euro', 'kalman'];
    if (VX && typeof VX.smoothEulerSeries === 'function' && DELEGABLE.includes(filterName) && !wrap.hasWrap) {
      const r = VX.smoothEulerSeries(sc, anim, filterName, opts);
      return { ok: true, anim: r.anim, filter: filterName, via: 'VIDMOCAPX.smoothEulerSeries (123)',
        before: { meanDegPerFrame: r.before.meanDegPerFrame, worstDegPerFrame: r.before.maxJerk },
        after: { meanDegPerFrame: r.after.meanDegPerFrame, worstDegPerFrame: r.after.maxJerk },
        deltaPct: r.before.meanDegPerFrame > 0 ? +((1 - r.after.meanDegPerFrame / r.before.meanDegPerFrame) * 100).toFixed(1) : 0,
        wrap, note: r.note };
    }
    const fb = smoothEulerFallback(sc, anim, filterName, opts);
    fb.via += wrap.hasWrap ? ' (clip có Euler wrap ' + wrap.wraps + ' lần — VIDMOCAPX không unwrap nên không delegate)' : ' (VIDMOCAPX chưa nạp)';
    fb.wrap = wrap;
    return fb;
  }
  /* Tham chiếu chéo Gaussian: CASCADEUR.smoothClip (98:2061, đã nạp trong trang
     thật) — Gaussian trên track quat (SOLVE.gaussTracks), đo popMaxDeg. Dùng để
     đối chiếu hướng giảm pop của bộ lọc Gaussian nội bộ, không thay thế SG/OneEuro. */
  function smoothClipCASCADEUR(sc, anim, sigma) {
    const C = has('CASCADEUR');
    if (!C || typeof C.smoothClip !== 'function') return { ok: false, missing: ['CASCADEUR.smoothClip chưa nạp'] };
    const r = C.smoothClip(sc, anim, sigma != null ? { sigma } : {});
    if (!r.ok) return { ok: false, missing: r.missing || ['smoothClip CASCADEUR thất bại'] };
    return { ok: true, anim: r.anim, filter: 'gaussian', via: 'CASCADEUR.smoothClip (98)',
      sigma: r.sigma, popBeforeDeg: r.popBeforeDeg, popAfterDeg: r.popAfterDeg,
      popFrame: r.popFrame, popJoint: r.popJoint };
  }

  /* ================= 4b · ĐO KHÉP VÒNG (loop) — báo cả before/after ================= */
  /* Bọc TIMELINE.loopError (ngưỡng ok <2° / <10 mm, 103:344) + makeLoop (103:362).
     Loop 0° sau blend là khép vòng cưỡng bức (key đầu = key cuối + blend), không
     phải bằng chứng motion tự nhiên khép vòng — nên luôn báo cả before. */
  function loopCheck(sc, anim, blend = 8) {
    const TL = gTL();
    /* TIMELINE.makeLoop SỬA TẠI CHỖ anim đầu vào — nên clone trước để giữ
       nguyên tắc "không ghi đè clip gốc" của module này. */
    const work = TL.cloneAnim(anim, (anim.name || 'clip') + '_loop');
    const before = TL.loopError(sc, work);
    const r = TL.makeLoop(sc, work, blend);
    return { ok: true, op: 'loopCheck', anim: work, blend,
      before: { worstDeg: before.worstDeg, worstJoint: before.worstJoint, hipsMm: before.hipsMm, ok: before.ok },
      after: { worstDeg: r.after.worstDeg, worstJoint: r.after.worstJoint, hipsMm: r.after.hipsMm, ok: r.after.ok },
      note: 'Ngưỡng ok: worstDeg < 2° và hipsMm < 10 mm (103:344).' };
  }

  /* ================= 4c · TWEEN MACHINE / INBETWEENING (§4C spec bổ sung) ================= */
  /* Nội suy procedural giữa 2 tư thế (frame f0 → f1) bằng slerp (xoay cục bộ)
     + lerp (tịnh tiến) với easing. Chỉ viết lại các frame TRONG (f0, f1);
     2 đầu mút giữ nguyên đúng 0°. Dùng khi user đặt 2 key pose rồi muốn máy
     sinh các frame ở giữa — không phải AI, ghi rõ procedural.
     mode: 'linear' | 'easeIn' | 'easeOut' | 'smooth' (smoothstep = easeInOut). */
  const TWEEN_EASE = {
    linear: u => u,
    easeIn: u => u * u,
    easeOut: u => 1 - (1 - u) * (1 - u),
    smooth: u => u * u * (3 - 2 * u),
    easeInOut: u => u * u * (3 - 2 * u)
  };
  function tweenRange(sc, anim, opts = {}) {
    const M = gM(), POSE = gPOSE(), TL = gTL();
    const f0 = clamp(Math.round(opts.f0 ?? 0), 0, anim.n - 1);
    const f1 = clamp(Math.round(opts.f1 ?? anim.n - 1), f0, anim.n - 1);
    const mode = TWEEN_EASE[opts.mode] ? opts.mode : 'smooth';
    const ease = TWEEN_EASE[mode];
    const joints = resolveJoints(sc, opts.sel || opts.part || 'all');
    if (!joints.length) throw new Error('Không có khớp nào trong lựa chọn');
    if (f1 - f0 < 2) throw new Error('Cần ít nhất 3 frame (f1 − f0 ≥ 2) để tween');
    const out = TL.cloneAnim(anim, (anim.name || 'clip') + '_tween_' + mode);
    const p0 = POSE.sample(sc, anim, f0), p1 = POSE.sample(sc, anim, f1);
    for (let k = f0 + 1; k < f1; k++) {
      const u = ease((k - f0) / (f1 - f0));
      const p = POSE.sample(sc, out, k);
      for (const j of joints) {
        p.r[j] = M.qslerp(p0.r[j], p1.r[j], u);
        p.t[j] = p0.t[j].map((v, c) => v + (p1.t[j][c] - v) * u);
      }
      POSE.writeFrame(out, k, p, joints);
    }
    /* đo thật: đầu mút không đổi + lệch lớn nhất trong đoạn so với gốc */
    const dEnds = maxDeltaDeg(sc, anim, out, joints, f0, f0).maxDeg +
      maxDeltaDeg(sc, anim, out, joints, f1, f1).maxDeg;
    const dIn = maxDeltaDeg(sc, anim, out, joints, f0 + 1, f1 - 1);
    return { ok: true, op: 'tweenRange', anim: out, f0, f1, mode, joints: joints.length,
      jointNames: joints.map(j => sc.nodes[j].name),
      measured: { endsDeltaDeg: +dEnds.toFixed(4), interiorMaxDeltaDeg: +dIn.maxDeg.toFixed(3),
        interiorAt: dIn.at },
      note: 'Tween procedural (slerp/lerp + easing ' + mode + '); 2 đầu mút giữ nguyên.' };
  }
  const autoInterpolate = (sc, anim, opts) => tweenRange(sc, anim, { ...opts, mode: opts && opts.mode ? opts.mode : 'smooth' });

  /* ================= 4d · GHOST FRAMES / ONION SKIN (§4C spec bổ sung) ================= */
  /* Bọc TRAJ.ghostFrames (105:352): trả [{frame, offset, pos:[vec3/node]}] cho
     các frame trước/sau frame hiện tại. Vẽ bằng TRAJ.ghostLines → mảng đoạn
     [p0+rgba, p1+rgba] đưa vào VIEW.overlay.lines (mẫu 106_ui_traj.js:243).
     Fallback nội bộ (khi TRAJ chưa nạp): cùng công thức qua SK.worldAt. */
  function ghostFrames(sc, anim, frame, opts = {}) {
    const TR = has('TRAJ');
    const before = opts.before ?? 2, after = opts.after ?? 2, step = opts.step ?? 5;
    if (TR && typeof TR.ghostFrames === 'function') {
      const g = TR.ghostFrames(sc, anim, frame, { before, after, step });
      return { ok: true, frame, before, after, step, count: g.length, ghosts: g, via: 'TRAJ.ghostFrames (105)' };
    }
    const sk = gSK();
    const out = [];
    for (let d = -before; d <= after; d++) {
      if (d === 0) continue;
      const k = frame + d * step;
      if (k < 0 || k >= anim.n) continue;
      const W = sk.worldAt(sc, anim, k);
      out.push({ frame: k, offset: d, pos: W.map(m => gM().m4pos(m)) });
    }
    return { ok: true, frame, before, after, step, count: out.length, ghosts: out, via: 'ANIMEDIT-fallback (cùng công thức TRAJ)' };
  }
  /* Đoạn vẽ ghost skeleton: xanh = frame trước, cam = frame sau, mờ dần theo
     |offset| — cùng TRAJ.ghostLines (105). */
  function ghostLines(sc, ghosts) {
    const TR = has('TRAJ');
    if (TR && typeof TR.ghostLines === 'function') return TR.ghostLines(sc, ghosts);
    const lines = [];
    for (const g of ghosts) {
      const a = Math.max(0.08, 0.45 / Math.abs(g.offset));
      for (const j of sc.joints) {
        const p = sc.nodes[j].parent;
        if (p == null) continue;
        const c = g.offset < 0 ? [0.4, 0.6, 1, a] : [1, 0.6, 0.4, a];
        lines.push([[...g.pos[p], ...c], [...g.pos[j], ...c]]);
      }
    }
    return lines;
  }

  /* ================= 5 · SỬA TỪNG BỘ PHẬN + KIỂM CÔ LẬP ================= */
  /* Áp 1 phép sửa (hàm nhận (sc, anim) → {anim}) CHỈ lên khớp của bộ phận:
     các khớp khác giữ nguyên bằng cách chép lại track gốc sau khi sửa. */
  function editPart(sc, anim, part, editFn, opts = {}) {
    const TL = gTL();
    const js = resolveJoints(sc, part);
    if (!js.length) throw new Error('Bộ phận ' + part + ' không có khớp nào trên rig này');
    const edited = editFn(sc, TL.cloneAnim(anim), js);
    const out = TL.cloneAnim(anim, (anim.name || 'clip') + '_' + (PARTS[part] ? PARTS[part].label : part));
    /* chỉ lấy track của bộ phận từ bản đã sửa, còn lại giữ track gốc */
    for (const j of js) {
      const tr = edited.anim ? edited.anim.tracks.get(j) : edited.tracks.get(j);
      if (tr) out.tracks.set(j, { r: tr.r ? Float32Array.from(tr.r) : null, t: tr.t ? Float32Array.from(tr.t) : null, s: tr.s ? Float32Array.from(tr.s) : null });
    }
    const iso = verifyIsolation(sc, anim, out, js);
    return { ok: true, op: 'editPart', anim: out, part, label: PARTS[part] ? PARTS[part].label : part,
      joints: js.length, jointNames: js.map(j => sc.nodes[j].name), isolation: iso,
      note: 'Chỉ track của bộ phận được lấy từ bản sửa; các track khác là bản gốc.' };
  }
  /* Lệch tối đa (°) của các khớp NGOÀI bộ phận giữa 2 clip — phải = 0. */
  function verifyIsolation(sc, before, after, partJoints) {
    const inPart = new Set(partJoints);
    const others = sc.joints.filter(j => !inPart.has(j));
    const d = maxDeltaDeg(sc, before, after, others);
    return { otherJoints: others.length, maxDeg: +d.maxDeg.toFixed(4), at: d.at,
      pass: d.maxDeg === 0 };
  }

  /* ================= 6 · UNDO + KHÔNG GHI ĐÈ GỐC ================= */
  /* Stack snapshot bằng cloneAnim (như MOCAPX.pushUndo/popUndo, cap 5 → ở
     đây cap 50 cho sửa tay). Mọi entry là clip MỚI, gốc không bao giờ bị sửa. */
  function createUndoStack(max = 50) {
    const undo = [], redo = [];
    let base = null;
    return {
      get depth() { return undo.length; },
      get redoDepth() { return redo.length; },
      setBase(anim) { base = anim ? gTL().cloneAnim(anim) : null; undo.length = 0; redo.length = 0; },
      push(anim, label) {
        if (!anim) return { ok: false, depth: undo.length };
        undo.push({ label: label || anim.name || 'clip', time: new Date().toISOString(), anim: gTL().cloneAnim(anim) });
        while (undo.length > max) undo.shift();
        redo.length = 0;
        return { ok: true, depth: undo.length };
      },
      /* undo(current): cất clip HIỆN TẠI vào redo, trả clip TRƯỚC sửa (entry
         trên cùng — do applyEdit push gốc trước khi sửa). */
      undo(currentAnim) {
        if (!undo.length) return { ok: false, reason: 'hết lịch sử hoàn tác', depth: 0 };
        if (currentAnim) redo.push({ label: 'hiện tại', time: new Date().toISOString(), anim: gTL().cloneAnim(currentAnim) });
        const e = undo.pop();
        return { ok: true, label: e.label, time: e.time, anim: e.anim, depth: undo.length };
      },
      /* redo(current): cất clip HIỆN TẠI vào undo, trả clip đã hoàn tác. */
      redo(currentAnim) {
        if (!redo.length) return { ok: false, reason: 'hết lịch sử làm lại', depth: 0 };
        if (currentAnim) undo.push({ label: 'hiện tại', time: new Date().toISOString(), anim: gTL().cloneAnim(currentAnim) });
        const e = redo.pop();
        return { ok: true, label: e.label, time: e.time, anim: e.anim, depth: undo.length };
      },
      peek() { return undo.length ? undo[undo.length - 1] : null; },
      list() { return undo.map((e, i) => ({ i, label: e.label, time: e.time })); },
      clear() { undo.length = 0; redo.length = 0; },
      /* clip gốc đã đăng ký bằng setBase (để nút “Về clip gốc” của UI dùng) */
      original() { return base ? gTL().cloneAnim(base) : null; }
    };
  }
  /* Bọc 1 phép sửa: clone gốc → sửa trên clone → push gốc vào stack → trả clip
     mới + report. KHÔNG sửa anim đầu vào (harness kiểm hash track). */
  function applyEdit(sc, anim, fn, label, stack) {
    const TL = gTL();
    const before = TL.cloneAnim(anim);
    const res = fn(sc, TL.cloneAnim(anim));
    const outAnim = res && res.anim ? res.anim : res;
    if (stack) stack.push(before, label || (res && res.op) || 'sửa');
    return { ...(res && typeof res === 'object' ? res : {}), anim: outAnim, label: label || 'sửa',
      originalUntouched: true, via: 'applyEdit (clone + undo-stack)' };
  }
  /* Hash nhẹ để harness kiểm “gốc không đổi”: tổng Float32Array tracks. */
  function trackHash(anim) {
    let h = 0;
    for (const [, tr] of anim.tracks) {
      for (const arr of [tr.r, tr.t, tr.s]) {
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) { h = (h * 31 + (arr[i] * 1e6 | 0)) | 0; h ^= (h >>> 13); }
      }
    }
    return h | 0;
  }

  /* ================= tự kiểm nhanh (không DOM) ================= */
  function selfTest() {
    const rows = [];
    const ok = (name, cond, detail) => rows.push({ name, pass: !!cond, detail: String(detail == null ? '' : detail) });
    try {
      const sc = gSK().newScene('test');
      /* rig tối thiểu: Hips → Spine → RightArm → RightForeArm → RightHand */
      const mk = (name, parent, t) => { const i = sc.nodes.length; sc.nodes.push({ name, parent, children: [], t, r: [0, 0, 0, 1], s: [1, 1, 1] }); if (parent != null) sc.nodes[parent].children.push(i); return i; };
      const hips = mk('Hips', null, [0, 1, 0]), spine = mk('Spine', hips, [0, 0.1, 0]);
      const rArm = mk('RightArm', spine, [-0.2, 0.1, 0]), rFore = mk('RightForeArm', rArm, [-0.3, 0, 0]), rHand = mk('RightHand', rFore, [-0.25, 0, 0]);
      const lArm = mk('LeftArm', spine, [0.2, 0.1, 0]);
      sc.joints = [hips, spine, rArm, rFore, rHand, lArm];
      const anim = gPOSE().restAnim(sc, 30, 30, 'test');
      /* dựng chuyển động: RightArm xoay X theo sin */
      for (let k = 0; k < 30; k++) {
        const p = gPOSE().sample(sc, anim, k);
        gPOSE().setLocalEuler(p, rArm, [Math.sin(k / 5) * 20, 0, 0]);
        gPOSE().writeFrame(anim, k, p, [rArm]);
      }
      const h0 = trackHash(anim);
      const off = rangeOffset(sc, anim, { part: 'rightArm', f0: 5, f1: 24, axis: 'x', degrees: 10 });
      ok('rangeOffset +10° đúng ±0.1° trong dải', off.measured.inRangeErrDeg <= 0.1, 'err ' + off.measured.inRangeErrDeg + '°');
      ok('rangeOffset ngoài dải = 0°', off.measured.outRangeMaxDeg === 0, 'max ' + off.measured.outRangeMaxDeg + '°');
      ok('clip gốc không đổi sau rangeOffset', trackHash(anim) === h0, 'hash ' + h0);
      const iso = verifyIsolation(sc, anim, off.anim, resolveJoints(sc, 'rightArm'));
      ok('cô lập: khớp ngoài tay phải lệch 0°', iso.maxDeg === 0, 'max ' + iso.maxDeg + '°');
      const rt = retimeClip(sc, anim, 1.5);
      ok('retime ×1.5: 30f → 45f', rt.nAfter === 45, rt.nBefore + '→' + rt.nAfter);
      ok('retime giữ pha (lệch tối đa < 1°)', rt.phase.maxDeg < 1, 'max ' + rt.phase.maxDeg + '°');
      const sp = simulatePlayback(anim, 2);
      ok('speed 2×: thời lượng ≈ 0.5×', Math.abs(sp.durationMeasuredS - 0.5) < 0.05, sp.durationMeasuredS + ' s');
      const st = createUndoStack(5);
      const e1 = applyEdit(sc, anim, (s2, a2) => rangeOffset(s2, a2, { part: 'rightArm', f0: 0, f1: 29, axis: 'x', degrees: 5 }), 'offset 5°', st);
      const u = st.undo(e1.anim);
      ok('undo trả đúng clip gốc (hash)', u.ok && trackHash(u.anim) === h0, 'depth ' + st.depth);
      const rd = st.redo(u.anim);
      ok('redo trả lại clip đã sửa (hash)', rd.ok && trackHash(rd.anim) === trackHash(e1.anim), 'redoDepth ' + st.redoDepth);
      ok('applyEdit không sửa gốc', trackHash(anim) === h0, 'hash ' + h0);
      const sm = smoothEulerFallback(sc, anim, 'savitzky-golay', {});
      ok('smooth fallback chạy, trả jitter trước/sau', sm.ok && isFinite(sm.before.meanDegPerFrame), sm.before.meanDegPerFrame + ' → ' + sm.after.meanDegPerFrame);
      const lp = loopCheck(sc, anim, 4);
      ok('loopCheck trả before + after', lp.ok && lp.before && lp.after && isFinite(lp.before.worstDeg), 'before ' + lp.before.worstDeg + '° → after ' + lp.after.worstDeg + '°');
      const tw = tweenRange(sc, anim, { f0: 5, f1: 15, mode: 'smooth', part: 'rightArm' });
      ok('tweenRange: 2 đầu mút không đổi', tw.measured.endsDeltaDeg === 0, 'ends ' + tw.measured.endsDeltaDeg + '°');
      ok('tweenRange smooth thay đổi nội thất đoạn (> 0°)', tw.measured.interiorMaxDeltaDeg > 0, 'max ' + tw.measured.interiorMaxDeltaDeg + '°');
      const twL = tweenRange(sc, anim, { f0: 5, f1: 15, mode: 'linear', part: 'rightArm' });
      ok('tweenRange linear khác smooth (easing có tác dụng)', Math.abs(twL.measured.interiorMaxDeltaDeg - tw.measured.interiorMaxDeltaDeg) > 0.01,
        'linear ' + twL.measured.interiorMaxDeltaDeg + '° vs smooth ' + tw.measured.interiorMaxDeltaDeg + '°');
      const gh = ghostFrames(sc, anim, 15, { before: 2, after: 2, step: 5 });
      ok('ghostFrames: 4 ghost (f5/f10/f20/f25)', gh.count === 4 && gh.ghosts[0].frame === 5 && gh.ghosts[3].frame === 25,
        'count ' + gh.count + ' · via ' + gh.via);
      const gl = ghostLines(sc, gh.ghosts);
      ok('ghostLines trả đoạn vẽ (> 0)', gl.length > 0, gl.length + ' đoạn');
      const wr = hasEulerWrap(sc, anim);
      ok('hasEulerWrap chạy, trả số lần wrap', isFinite(wr.wraps), 'wraps ' + wr.wraps);
    } catch (e) { ok('selfTest không ném lỗi', false, e.message); }
    return { ok: rows.every(r => r.pass), rows };
  }

  return { VERSION, PARTS, PART_LABELS, resolveJoints, partInfo,
    eulerAt, eulerSeries, maxDeltaDeg, measureJitter,
    rangeOffset, rangeScale, rangeSet, editEulerRange,
    retimeClip, simulatePlayback, playbackDurations,
    sgSmooth1D, oneEuro1D, kalman1D, gaussian1D, FILTERS, smoothEulerFallback, smoothClip,
    smoothClipCASCADEUR, loopCheck, hasEulerWrap,
    tweenRange, autoInterpolate, TWEEN_EASE, ghostFrames, ghostLines,
    editPart, verifyIsolation,
    createUndoStack, applyEdit, trackHash, selfTest };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.ANIMEDIT = ANIMEDIT;
