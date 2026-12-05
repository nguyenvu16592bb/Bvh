"use strict";
/* ===================================================================================
   137_mocapedit.js — VIDEO MOTION CLEANUP (22.8) + RETARGETING (22.9) +
   MULTI-PERSON (22.10) — Đội 18, CaRông / CASCADEUR AI PRO STUDIO
   Module MOCAPEDIT — logic thuần, KHÔNG chạm DOM. Ba phần đều DÙNG LẠI lõi đã có,
   chỉ thêm phần còn thiếu (ghi rõ từng hàm dùng lại ở đầu mỗi mục):

   22.8 CLEANUP — DÙNG LẠI:
     · MOCAPX.measureFootSlide / measureFloorPen / measureJitter (107_mocap.js)
       — đo trượt chân / lún sàn / rung (mm, °/frame).
     · MOCAPX.jitterReduce (despike + slerp cửa sổ 3) / smoothMotion
       (gaussian-slerp) / footSlideRemove ('hips' | 'footlock') / cleanupAll (107).
     · MOCAP2.oneEuroFilter / kalmanFilter / despike (28_mocap2.js) — CHỈ chạy
       trên take MediaPipe 33 điểm, KHÔNG chạy trên clip anim → 137 port 2 bộ
       lọc này sang clip (cùng công thức, xem §1) thay vì gọi lại.
     · FOOTLOCK.floorHeight / floorClamp / lockFoot / applyToClip (90_footlock.js)
       — sàn + khóa chân IK.
     · CONSTRAINTS2.solveTwoBoneFixB / solveFabrikChain / solveCCDChain /
       solveThreeBone / fullBodyIK / addPin / applyPinsToClip (94_constraints2.js)
       — FABRIK/CCD/2-bone Fix B + ghim chân theo đoạn chạm.
     · POSE.fabrik / POSE.ccd / POSE.twoBone / POSE.sample / POSE.writeFrame (10).
     · M (01_math.js): M.qslerp (nội suy quaternion), M.qangle, M.median,
       M.m3ToEuler / M.eulerToM3 ('ZXY' = thứ tự kênh BVH), M.unwrapEuler.
   MỚI TRONG 137 (chưa có ở đâu trong repo):
     · detectIssues — 1 báo cáo gộp đủ 12 loại lỗi 22.8 (missing joints, vị trí
       khớp sai, nhảy khớp đột ngột, jitter, lật skeleton, xoay xương sai, trượt
       chân, chân lơ lửng, lún sàn, root motion bất ổn, hướng thân sai, frame
       thiếu, occlusion — mục cuối chỉ đo được khi có dữ liệu confidence).
     · Kalman / One Euro / Savitzky-Golay trên CLIP (xoay Euler đã unwrap +
       tịnh tiến hông) — hàm 1D thuần, test được độc lập.
     · slerpFillGaps — lấp frame đông cứng/NaN bằng quaternion SLERP.
     · fixFlips — sửa lật skeleton dạng spike (đổi hướng xương >120° rồi quay lại).
     · groundProject — chiếu xuống sàn (nâng hông theo Y thế giới, đổi sang
       khung cục bộ của hông như 76_mocapsim.js hipsLocalDelta).
     · ikCorrectFeet — ghim chân bằng pin CONSTRAINTS2 theo đoạn chạm.
     · cleanupPipeline — chuỗi detect → sửa → đo lại, không đổi clip gốc.

   22.9 RETARGETING — KHÔNG viết lại phép quay. Lõi là CTRL.retarget
   (14_ctrl.js:192) = delta-from-rest: P = R_nguồn(k)·R_nguồn(nghỉ)ᵀ rồi
   W_đích = P·Q·R_nghỉ_đích (Q = căn hướng xương nghỉ + căn hướng nhìn);
   root motion co giãn theo tỉ lệ chiều cao hông. Đây là bản JS của retarget v2
   Python/Blender (tripo-mocap-work/cmu/retarget_cmu_v2.py):
     basis = restW(child)⁻¹ @ restW(parent) @ poseW(parent)⁻¹ @ M_des
   CẤM công thức rest⁻¹ @ src_world làm xoay cục bộ (sai 77–161° ở xương con,
   xem MEMORY 2026-12-03). 137 chỉ bọc MOCAPX.retargetV2 (107) — vốn đã gọi
   CTRL.retarget + giữ tiếp xúc — rồi thêm: alignSkeletons (báo cáo căn khung),
   boneTable (chuẩn hoá độ dài xương từng cặp), measureDeltaFidelity (bất biến
   delta-from-rest: R_đích(k)·R_đích(0)ᵀ phải bằng R_nguồn(k)·R_nguồn(0)ᵀ,
   Q căn hướng triệt tiêu trong phép trừ delta → kỳ vọng ≈ 0°), ikfkCorrect
   (hậu xử lý IK/FK bằng CONSTRAINTS2), retargetPipeline (chuỗi đầy đủ + 1 báo cáo).
   MOCAPX đã có: suggestMap / customMap / limbRatios / measureRetargetError /
   preserveHandContact / previewRetarget — 137 dùng lại, không viết lại.

   22.10 MULTI-PERSON — chưa có gì trong repo (MOCAP.runVideo chỉ 1 người).
   137 thêm: trackActors (gán ID theo centroid gần nhất qua các frame),
   separateActors, syncTimeline, exportActorsMulti (BVH từng actor + manifest),
   actorClip (retarget từng actor bằng retargetPipeline). Interaction Tracking /
   Hand-Body Contact / Partner Motion / Group Animation: CHƯA CÓ (ghi rõ trong
   interactionReport + báo cáo — không suy luận tương tác khi chưa có dữ liệu).
   Multi-person CHƯA kiểm được với dữ liệu thật: trong dự án không có video
   nhiều người; test Node chỉ dùng detections tổng hợp (ghi rõ synthetic).

   GIỚI HẠN 2D→3D (ghi rõ, không giấu): keypoints 2D không cho độ sâu 3D chính
   xác; pose 3D từ video đơn là ước tính (cần model tái tạo 3D / camera
   calibration / thêm góc camera mới chắc). Tay: MediaPipe Hands mất tay ở đa
   số frame toàn thân (đã đo) — ngón tay vẫn là procedural-overlay.
   Idle = đứng thở. Clip procedural ghi rõ procedural, không gọi là mocap.
   Đơn vị: mét trong scene; mm cho sai số hiển thị; độ cho góc.
   =================================================================================== */
const MOCAPEDIT = (() => {
  const VERSION = '18.0-mocapedit-1';
  /* Tra cứu module khác (mẫu 107_mocap.js: const top-level trong classic script
     chỉ sống trong global LEXICAL scope — dùng typeof từng tên, có try/catch). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'BVH': return typeof BVH !== 'undefined' ? BVH : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'CTRL': return typeof CTRL !== 'undefined' ? CTRL : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'MOCAP2': return typeof MOCAP2 !== 'undefined' ? MOCAP2 : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'MOCAPSIM': return typeof MOCAPSIM !== 'undefined' ? MOCAPSIM : undefined;
    case 'FOOTLOCK': return typeof FOOTLOCK !== 'undefined' ? FOOTLOCK : undefined;
    case 'CONSTRAINTS2': return typeof CONSTRAINTS2 !== 'undefined' ? CONSTRAINTS2 : undefined;
    case 'SOLVE': return typeof SOLVE !== 'undefined' ? SOLVE : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('MOCAPEDIT cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const gM = () => need(has('M'), 'M (01_math.js)');
  const gSK = () => need(has('SK'), 'SK (02_skel.js)');
  const gPOSE = () => need(has('POSE'), 'POSE (10_pose.js)');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r2d = x => x * 180 / Math.PI;
  const r1 = x => +x.toFixed(1), r2 = x => +x.toFixed(2), r3 = x => +x.toFixed(3);
  const cloneObj = o => JSON.parse(JSON.stringify(o));

  /* mm trên 1 đơn vị toạ độ — DÙNG LẠI MOCAPX.mmPerUnit (107) khi có; không thì
     cùng công thức ước tính: scene BVH-parse không phải mét (CMU span ~25,65
     đơn vị) → 1780/span; scene mét (GLB/FBX/rig) → 1000 mm/đơn vị. */
  function mmPerUnit(sc) {
    const MX = has('MOCAPX');
    if (MX && MX.mmPerUnit) return MX.mmPerUnit(sc);
    const sk = gSK();
    let span = 1;
    try { span = sk.height(sc).h || 1; } catch (e) { span = 1; }
    return sc.source === 'bvh' ? 1780 / Math.max(span, 1e-6) : 1000;
  }
  /* Sao chép clip (không đổi clip gốc) — DÙNG LẠI MOCAPX.cloneAnim (107). */
  function cloneAnim(anim, name) {
    const MX = has('MOCAPX');
    if (MX && MX.cloneAnim) return MX.cloneAnim(anim, name);
    const tracks = new Map();
    for (const [j, tr] of anim.tracks) {
      const nt = {};
      if (tr.r) nt.r = tr.r.slice();
      if (tr.t) nt.t = tr.t.slice();
      tracks.set(j, nt);
    }
    return { name: name || anim.name, fps: anim.fps, n: anim.n, tracks };
  }
  /* Lấy mẫu tối đa maxN frame, luôn gồm frame 0 và frame cuối (mẫu 107). */
  function sampleFrames(n, maxN) {
    const m = Math.max(2, Math.min(n, maxN || 120));
    if (n <= m) return Array.from({ length: n }, (_, i) => i);
    const out = [];
    for (let i = 0; i < m; i++) out.push(Math.min(n - 1, Math.round(i * (n - 1) / (m - 1))));
    return [...new Set(out)];
  }
  /* Chiều dài xương thế giới lúc nghỉ: khớp → khớp con đầu tiên (joint). */
  function restBoneLen(sc, j) {
    const M = gM(), sk = gSK(), W0 = sk.worldRest(sc);
    const kid = sc.nodes[j].children.find(c => sc.joints.includes(c));
    if (kid == null) return null;
    return M.dist(M.m4pos(W0[kid]), M.m4pos(W0[j]));
  }

  /* ================= 1 · BỘ LỌC 1D THUẦN (Kalman / One Euro / Savitzky-Golay) ====
     Port sang clip từ MOCAP2 (28_mocap2.js: oneEuroFilter/kalmanFilter chỉ chạy
     trên take MediaPipe) — cùng công thức, áp trên kênh Euler đã unwrap + tịnh
     tiến hông. Hàm 1D test được độc lập, không cần scene. */
  /* Kalman vô hướng, mô hình vận tốc không đổi (constant-velocity) — PORT Y HỆT
     công thức MOCAP2.kalmanFilter (28_mocap2.js:327): q cộng TRỰC TIẾP vào hiệp
     phương sai dự đoán (bản 137 v1 nhân q·dt⁴/4 nên q hiệu dụng ~0, bộ lọc quá
     cứng, trễ pha — RMSE trên sine 1 Hz tệ hơn cả nhiễu gốc: 0,667 so với
     0,182). Mặc định q=0.001, r=0.01 như MOCAP2. Chạy xuôi + chạy ngược trên
     đảo rồi lấy trung bình (zero-phase, như MOCAP2) — chỉ dùng cho clip đã ghi
     (offline), KHÔNG dùng cho live stream. */
  function kalman1D(x, o = {}) {
    const dt = 1 / (o.fps || 30), q = o.q ?? 0.001, r = o.r ?? 1e-2;
    const run = a => {
      const y = new Float64Array(a.length);
      if (!a.length) return y;
      let px = a[0], pv = 0, P = [[1, 0], [0, 1]];
      for (let k = 0; k < a.length; k++) {
        const pxp = px + pv * dt, pvp = pv;
        const Pp = [[P[0][0] + 2 * dt * P[0][1] + dt * dt * P[1][1] + q, P[0][1] + dt * P[1][1]],
                    [P[0][1] + dt * P[1][1], P[1][1] + q]];
        const S = Pp[0][0] + r, K0 = Pp[0][0] / S, K1 = Pp[1][0] / S, res = a[k] - pxp;
        px = pxp + K0 * res; pv = pvp + K1 * res;
        P = [[(1 - K0) * Pp[0][0], (1 - K0) * Pp[0][1]], [-K1 * Pp[0][0] + Pp[1][0], -K1 * Pp[0][1] + Pp[1][1]]];
        y[k] = px;
      }
      return y;
    };
    const f = run(x), b = run(Float64Array.from(x).reverse()).reverse();
    const out = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = 0.5 * (f[i] + b[i]);
    return out;
  }
  /* One Euro (Casiez et al. 2012): cutoff thích ứng theo tốc độ tín hiệu. */
  function oneEuro1D(x, o = {}) {
    const freq = o.freq || 30, minCutoff = o.minCutoff ?? 1.0, beta = o.beta ?? 0.0, dCutoff = o.dCutoff ?? 1.0;
    const dt = 1 / freq;
    const alpha = c => 1 / (1 + (1 / (2 * Math.PI * c)) / dt);
    const out = new Float64Array(x.length);
    if (!x.length) return out;
    let xf = x[0], dxf = 0;
    const aD = alpha(dCutoff);
    for (let i = 0; i < x.length; i++) {
      const dx = i === 0 ? 0 : (x[i] - x[i - 1]) * freq;
      dxf = dxf + aD * (dx - dxf);
      const a = alpha(minCutoff + beta * Math.abs(dxf));
      xf = xf + a * (x[i] - xf);
      out[i] = xf;
    }
    return out;
  }
  /* Hệ số chập Savitzky-Golay: hàng 0 của (AᵀA)⁻¹Aᵀ, A[i][j] = i^j. */
  function savGolCoeffs(win, poly) {
    if (win % 2 === 0 || win < 3) throw new Error('Savitzky-Golay cần cửa sổ lẻ ≥ 3, nhận ' + win);
    if (poly >= win) throw new Error('Savitzky-Golay cần bậc < cửa sổ, nhận bậc ' + poly + ' / cửa sổ ' + win);
    const m = (win - 1) / 2, p = poly + 1;
    const AtA = Array.from({ length: p }, () => new Array(p).fill(0));
    for (let i = -m; i <= m; i++) for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) AtA[a][b] += Math.pow(i, a + b);
    /* Giải AtA·y = e0 (khử Gauss có chọn trụ). */
    const A = AtA.map((row, i) => [...row, i === 0 ? 1 : 0]);
    for (let c = 0; c < p; c++) {
      let piv = c;
      for (let r = c + 1; r < p; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      const tmp = A[c]; A[c] = A[piv]; A[piv] = tmp;
      const d = A[c][c] || 1e-12;
      for (let r = 0; r < p; r++) { if (r === c) continue; const f = A[r][c] / d; for (let k = c; k <= p; k++) A[r][k] -= f * A[c][k]; }
      for (let k = c; k <= p; k++) A[c][k] /= d;
    }
    const y = A.map(row => row[p]);
    const coeffs = [];
    for (let i = -m; i <= m; i++) { let s = 0; for (let j = 0; j < p; j++) s += y[j] * Math.pow(i, j); coeffs.push(s); }
    return coeffs;
  }
  function savitzkyGolay1D(x, win = 5, poly = 2) {
    const c = savGolCoeffs(win, poly), m = (win - 1) / 2;
    const out = new Float64Array(x.length);
    for (let k = 0; k < x.length; k++) {
      let s = 0;
      for (let d = -m; d <= m; d++) s += c[d + m] * x[clamp(k + d, 0, x.length - 1)];
      out[k] = s;
    }
    return out;
  }
  /* Nội suy tuyến tính 1D (dùng cho tịnh tiến hông khi lấp frame thiếu). */
  const lerp1D = (a, b, t) => a + (b - a) * t;

  /* ================= 2 · TRACK EULER (đọc/ghi xoay clip qua Euler unwrap) =====
     BVH.parse lưu quat từ Euler thứ tự kênh 'ZXY' (04_bvh.js) nên đổi ngược qua
     'ZXY' + M.unwrapEuler cho kênh liên tục, tránh nhảy ±360°. Ghi lại bằng
     M.eulerToM3('ZXY') + sửa liên tục quat (qdot < 0 → đổi dấu). */
  function eulerTrack(anim, j) {
    const M = gM();
    const tr = anim.tracks.get(j);
    if (!tr || !tr.r) return null;
    const out = new Float64Array(anim.n * 3);
    let prev = null;
    for (let k = 0; k < anim.n; k++) {
      const q = Array.from(tr.r.subarray(k * 4, k * 4 + 4));
      let e = M.m3ToEuler(M.q2m3(q), 'ZXY'); // [z, x, y] theo thứ tự kênh
      if (prev) e = M.unwrapEuler(prev, e);
      out.set(e, k * 3);
      prev = e;
    }
    return out;
  }
  function writeEulerTrack(anim, j, eul) {
    const M = gM();
    const tr = anim.tracks.get(j);
    if (!tr || !tr.r) return false;
    for (let k = 0; k < anim.n; k++) {
      const e = [eul[k * 3], eul[k * 3 + 1], eul[k * 3 + 2]];
      let q = M.m32q(M.eulerToM3('ZXY', e));
      if (k > 0) {
        const pv = Array.from(tr.r.subarray((k - 1) * 4, k * 4));
        if (M.qdot(q, pv) < 0) q = q.map(v => -v);
      }
      tr.r.set(q, k * 4);
    }
    return true;
  }
  /* Áp 1 bộ lọc 1D lên toàn bộ kênh xoay (Euler unwrap) + tịnh tiến của clip. */
  function filterAnim(sc, anim, method, o = {}) {
    const out = cloneAnim(anim, (anim.name || 'clip') + '_' + method);
    const fps = anim.fps || 30;
    const apply = ch => method === 'kalman' ? kalman1D(ch, { fps, q: o.q, r: o.r })
      : method === 'oneeuro' ? oneEuro1D(ch, { freq: fps, minCutoff: o.minCutoff ?? 1.0, beta: o.beta ?? 0.05, dCutoff: o.dCutoff ?? 1.0 })
      : savitzkyGolay1D(ch, o.window ?? 5, o.poly ?? 2);
    let joints = 0;
    for (const j of sc.joints) {
      const tr = out.tracks.get(j);
      if (!tr) continue;
      if (tr.r) {
        const eul = eulerTrack(out, j);
        if (eul) {
          for (let c = 0; c < 3; c++) {
            const ch = new Float64Array(out.n);
            for (let k = 0; k < out.n; k++) ch[k] = eul[k * 3 + c];
            const f = apply(ch);
            for (let k = 0; k < out.n; k++) eul[k * 3 + c] = f[k];
          }
          writeEulerTrack(out, j, eul);
          joints++;
        }
      }
      if (tr.t) {
        for (let c = 0; c < 3; c++) {
          const ch = new Float64Array(out.n);
          for (let k = 0; k < out.n; k++) ch[k] = tr.t[k * 3 + c];
          const f = apply(ch);
          for (let k = 0; k < out.n; k++) tr.t[k * 3 + c] = f[k];
        }
      }
    }
    return { anim: out, method, joints };
  }

  /* ================= 3 · 22.8 — PHÁT HIỆN 12 LOẠI LỖI =========================
     Mỗi detector trả {type, count, issues:[{severity, joint, frame, value, unit,
     detail}]}; detectIssues gộp + đo tổng hợp (jitter/trượt/lún/root) bằng
     MOCAPX khi có, không thì đo tay bằng SK.worldAt (cùng ngưỡng). Ngưỡng mặc
     định ghi rõ trong opts và trong từng issue — không có ngưỡng giấu. */
  const ROM_DEG = { /* góc xoay tối đa từ tư thế nghỉ (°) — theo vai trò; khớp lạ: 90° */
    hips: 60, spine: 40, chest: 40, neck: 60, head: 70,
    shoulder_L: 170, shoulder_R: 170, upperarm_L: 170, upperarm_R: 170,
    lowerarm_L: 145, lowerarm_R: 145, hand_L: 70, hand_R: 70,
    upperleg_L: 120, upperleg_R: 120, lowerleg_L: 140, lowerleg_R: 140,
    foot_L: 60, foot_R: 60, toe_L: 50, toe_R: 50 };
  const DEFAULTS = {
    jumpDeg: 15, jumpFactor: 4, flipDeg: 120, romFactor: 1.0,
    contactMm: 30, floatMm: 25, penMm: 2, boneLenPct: 2,
    rootAccelFactor: 3, yawJumpDeg: 90, frozenEpsDeg: 0.01, frozenEpsMm: 0.01,
  };
  /* Chuỗi vị trí thế giới của 1 khớp qua các frame (lấy mẫu tối đa maxN).
     W = mảng world đã tính sẵn cho mọi frame (detectIssues tính 1 lần rồi
     truyền xuống — tránh tính lại SK.worldAt cho mỗi khớp: 240f × 31 khớp). */
  function jointWorldSeries(sc, anim, j, maxN, W) {
    const M = gM(), sk = gSK();
    const frames = sampleFrames(anim.n, maxN || anim.n);
    const pos = [], rot = [];
    for (const k of frames) {
      const Wk = W ? W[k] : sk.worldAt(sc, anim, k);
      pos.push(M.m4pos(Wk[j]));
      rot.push(M.m32q(M.m4rot3(Wk[j])));
    }
    return { frames, pos, rot };
  }
  /* Hướng xương thế giới của khớp j (→ khớp con đầu tiên), theo frame. */
  function boneDirSeries(sc, anim, j, maxN, W) {
    const M = gM(), sk = gSK();
    const kid = sc.nodes[j].children.find(c => sc.joints.includes(c));
    if (kid == null) return null;
    const frames = sampleFrames(anim.n, maxN || anim.n);
    const dirs = [];
    for (const k of frames) {
      const Wk = W ? W[k] : sk.worldAt(sc, anim, k);
      const d = M.sub(M.m4pos(Wk[kid]), M.m4pos(Wk[j]));
      dirs.push(M.len(d) > 1e-9 ? M.norm(d) : null);
    }
    return { frames, dirs, kid };
  }
  /* Tốc độ góc thế giới (°/frame) của 1 khớp giữa các frame kề. */
  function jointSpeeds(sc, anim, j, W) {
    const M = gM(), sk = gSK();
    const speeds = [];
    let prev = null;
    for (let k = 0; k < anim.n; k++) {
      const Wk = W ? W[k] : sk.worldAt(sc, anim, k);
      const q = M.m32q(M.m4rot3(Wk[j]));
      if (prev) speeds.push({ k, deg: r2d(M.qangle(prev, q)) });
      prev = q;
    }
    return speeds;
  }
  /* Tính world 1 lần cho toàn bộ frame của clip (dùng chung cho mọi detector). */
  function worldsAll(sc, anim) {
    const sk = gSK();
    const W = new Array(anim.n);
    for (let k = 0; k < anim.n; k++) W[k] = sk.worldAt(sc, anim, k);
    return W;
  }
  function medianOf(a) { const M = gM(); return M.median(a); }

  /* 1 · Khớp thiếu: không có track / track chứa NaN. */
  function detectMissingJoints(sc, anim) {
    const issues = [];
    let nanFrames = 0;
    for (const j of sc.joints) {
      const tr = anim.tracks.get(j);
      if (!tr || !tr.r) { issues.push({ severity: 'FAIL', joint: sc.nodes[j].name, frame: null, value: null, unit: null, detail: 'khớp không có track xoay' }); continue; }
      let bad = 0;
      for (let k = 0; k < anim.n; k++) {
        let nan = false;
        for (let c = 0; c < 4; c++) if (!Number.isFinite(tr.r[k * 4 + c])) { nan = true; break; }
        if (!nan && tr.t) for (let c = 0; c < 3; c++) if (!Number.isFinite(tr.t[k * 3 + c])) { nan = true; break; }
        if (nan) { bad++; nanFrames++; }
      }
      if (bad) issues.push({ severity: 'FAIL', joint: sc.nodes[j].name, frame: null, value: bad, unit: 'frame', detail: bad + '/' + anim.n + ' frame chứa NaN' });
    }
    return { type: 'missing_joints', count: issues.length, nanFrames, issues };
  }
  /* 2 · Vị trí khớp sai: độ dài xương thế giới dao động giữa các frame (xương
     cứng không được dài/ngắn) + khớp bất động cả clip trong khi khớp kề động. */
  function detectBadJointPositions(sc, anim, o = {}) {
    const M = gM(), sk = gSK();
    const issues = [];
    const pctThr = o.boneLenPct ?? DEFAULTS.boneLenPct;
    const W = o._W || null;
    for (const j of sc.joints) {
      const kid = sc.nodes[j].children.find(c => sc.joints.includes(c));
      if (kid == null) continue;
      const lens = [];
      for (let k = 0; k < anim.n; k++) {
        const Wk = W ? W[k] : sk.worldAt(sc, anim, k);
        lens.push(M.dist(M.m4pos(Wk[kid]), M.m4pos(Wk[j])));
      }
      const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
      if (mean < 1e-9) continue;
      const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) * (b - mean), 0) / lens.length);
      const pct = 100 * sd / mean;
      if (pct > pctThr) issues.push({ severity: 'FAIL', joint: sc.nodes[j].name, frame: null, value: r2(pct), unit: '%', detail: 'độ dài xương dao động ±' + r2(pct) + '% (ngưỡng ' + pctThr + '%) — vị trí khớp không ổn định' });
    }
    /* Khớp bất động: góc xoay cục bộ tối đa < 0,5° cả clip. */
    const restQ = j => sc.nodes[j].r;
    for (const j of sc.joints) {
      const tr = anim.tracks.get(j);
      if (!tr || !tr.r) continue;
      let mx = 0;
      for (let k = 0; k < anim.n; k++) mx = Math.max(mx, r2d(M.qangle(restQ(j), Array.from(tr.r.subarray(k * 4, k * 4 + 4)))));
      if (mx < 0.5) issues.push({ severity: 'WARN', joint: sc.nodes[j].name, frame: null, value: r2(mx), unit: '°', detail: 'khớp bất động cả clip (xoay tối đa ' + r2(mx) + '°) — có thể khớp chết / thiếu dữ liệu' });
    }
    return { type: 'incorrect_joint_positions', count: issues.length, issues };
  }
  /* 3 · Nhảy khớp đột ngột: tốc độ góc 1 frame > max(4× trung vị, jumpDeg). */
  function detectJumps(sc, anim, o = {}) {
    const issues = [];
    const thr0 = o.jumpDeg ?? DEFAULTS.jumpDeg, fac = o.jumpFactor ?? DEFAULTS.jumpFactor;
    for (const j of sc.joints) {
      const sp = jointSpeeds(sc, anim, j, o._W);
      if (sp.length < 3) continue;
      const med = medianOf(sp.map(s => s.deg));
      const thr = Math.max(fac * med, thr0);
      for (const s of sp) if (s.deg > thr) issues.push({ severity: 'FAIL', joint: sc.nodes[j].name, frame: s.k, value: r2(s.deg), unit: '°/frame', detail: 'nhảy ' + r2(s.deg) + '°/frame (ngưỡng ' + r2(thr) + '° = max(4×trung vị ' + r2(med) + '°, ' + thr0 + '°))' });
    }
    return { type: 'sudden_joint_jumps', count: issues.length, issues: issues.slice(0, 200), total: issues.length };
  }
  /* 5 · Lật skeleton: hướng xương đổi > flipDeg trong 1 frame rồi quay lại trong
     2 frame sau (mẫu spike) — khác với chuyển động thật (đổi hướng rồi ở đó). */
  function detectFlips(sc, anim, o = {}) {
    const M = gM();
    const issues = [];
    const thr = o.flipDeg ?? DEFAULTS.flipDeg;
    for (const j of sc.joints) {
      const bs = boneDirSeries(sc, anim, j, undefined, o._W);
      if (!bs) continue;
      const { frames, dirs } = bs;
      for (let i = 1; i < dirs.length; i++) {
        if (!dirs[i - 1] || !dirs[i]) continue;
        const a = r2d(Math.acos(clamp(M.dot(dirs[i - 1], dirs[i]), -1, 1)));
        if (a < thr) continue;
        let back = false;
        for (let d = 1; d <= 2 && i + d < dirs.length; d++) {
          if (dirs[i + d] && r2d(Math.acos(clamp(M.dot(dirs[i - 1], dirs[i + d]), -1, 1))) < 30) { back = true; break; }
        }
        issues.push({ severity: back ? 'FAIL' : 'WARN', joint: sc.nodes[j].name, frame: frames[i], value: r1(a), unit: '°',
          detail: back ? 'hướng xương lật ' + r1(a) + '° rồi quay lại trong 2 frame — lật skeleton (flip artifact)'
            : 'hướng xương đổi ' + r1(a) + '° trong 1 frame (không quay lại — có thể là động tác thật nhanh)' });
      }
    }
    return { type: 'skeleton_flipping', count: issues.length, issues: issues.slice(0, 200), total: issues.length };
  }
  /* 6 · Xoay xương sai: góc xoay cục bộ từ tư thế nghỉ vượt giới hạn ROM theo vai trò. */
  function detectBadBoneRotation(sc, anim, o = {}) {
    const M = gM(), sk = gSK();
    const issues = [];
    const R = sk.roles(sc);
    const roleOfJoint = j => { for (const [r, jj] of Object.entries(R)) if (jj === j) return r; return null; };
    const limits = o.limits || null;
    for (const j of sc.joints) {
      const tr = anim.tracks.get(j);
      if (!tr || !tr.r) continue;
      const role = roleOfJoint(j);
      const lim = limits && limits[sc.nodes[j].name] != null ? limits[sc.nodes[j].name]
        : limits && role && limits[role] != null ? limits[role]
        : (role && ROM_DEG[role] != null ? ROM_DEG[role] : 90) * (o.romFactor ?? DEFAULTS.romFactor);
      let mx = 0, mk = 0;
      for (let k = 0; k < anim.n; k++) {
        const a = r2d(M.qangle(sc.nodes[j].r, Array.from(tr.r.subarray(k * 4, k * 4 + 4))));
        if (a > mx) { mx = a; mk = k; }
      }
      if (mx > lim) issues.push({ severity: 'FAIL', joint: sc.nodes[j].name, frame: mk, value: r1(mx), unit: '°', detail: 'xoay tối đa ' + r1(mx) + '° vượt ROM ' + r1(lim) + '° (' + (role || 'không rõ vai trò') + ')' });
    }
    return { type: 'incorrect_bone_rotation', count: issues.length, issues };
  }
  /* 7+8+9 · Chân: trượt / lơ lửng / lún sàn. DÙNG LẠI MOCAPX khi có. */
  function footSeries(sc, anim, W) {
    const M = gM(), sk = gSK(), R = sk.roles(sc);
    const out = {};
    for (const s of ['L', 'R']) {
      const fj = R['foot_' + s], tj = R['toe_' + s];
      if (fj == null && tj == null) { out[s] = null; continue; }
      const ys = [], xz = [], sole = [];
      for (let k = 0; k < anim.n; k++) {
        const Wk = W ? W[k] : sk.worldAt(sc, anim, k);
        const fp = fj != null ? M.m4pos(Wk[fj]) : null;
        const tp = tj != null ? M.m4pos(Wk[tj]) : null;
        ys.push(fp ? fp[1] : tp[1]);
        xz.push(fp ? [fp[0], 0, fp[2]] : [tp[0], 0, tp[2]]);
        sole.push(Math.min(fp ? fp[1] : Infinity, tp ? tp[1] : Infinity));
      }
      out[s] = { ys, xz, sole, floorY: Math.min(...sole) };
    }
    return out;
  }
  function detectFoot(sc, anim, o = {}) {
    const MX = has('MOCAPX');
    const mpu = mmPerUnit(sc);
    const contactMm = o.contactMm ?? DEFAULTS.contactMm, floatMm = o.floatMm ?? DEFAULTS.floatMm;
    const slide = MX && MX.measureFootSlide ? MX.measureFootSlide(sc, anim, { contactMm }) : null;
    const pen = MX && MX.measureFloorPen ? MX.measureFloorPen(sc, anim) : null;
    const issues = [];
    const fs = footSeries(sc, anim, o._W);
    const groundY = Math.min(...['L', 'R'].map(s => fs[s] ? fs[s].floorY : Infinity).filter(Number.isFinite));
    for (const s of ['L', 'R']) {
      if (!fs[s]) { issues.push({ severity: 'WARN', joint: 'foot_' + s, frame: null, value: null, unit: null, detail: 'thiếu xương bàn chân ' + s + ' — không đo được chân này' }); continue; }
      const minSoleMm = (Math.min(...fs[s].sole) - groundY) * mpu;
      if (minSoleMm > floatMm) issues.push({ severity: 'FAIL', joint: 'foot_' + s, frame: null, value: r1(minSoleMm), unit: 'mm', detail: 'chân ' + s + ' không chạm đất cả clip (đế thấp nhất cao hơn mặt đất ' + r1(minSoleMm) + ' mm) — chân lơ lửng' });
      /* Đoạn chạm dài mà đế nhấc > 50 mm giữa đoạn = lơ lửng trong lúc chạm. */
      let runStart = -1;
      for (let k = 0; k <= anim.n; k++) {
        const contact = k < anim.n && fs[s].sole[k] <= groundY + contactMm / mpu;
        if (contact && runStart < 0) runStart = k;
        if (!contact && runStart >= 0) {
          if (k - runStart >= 3) {
            let mx = 0, mk = runStart;
            for (let q = runStart; q < k; q++) if (fs[s].sole[q] > mx) { mx = fs[s].sole[q]; mk = q; }
            if ((mx - groundY) * mpu > 50) issues.push({ severity: 'WARN', joint: 'foot_' + s, frame: mk, value: r1((mx - groundY) * mpu), unit: 'mm', detail: 'đế nhấc ' + r1((mx - groundY) * mpu) + ' mm giữa đoạn chạm frame ' + runStart + '–' + (k - 1) });
          }
          runStart = -1;
        }
      }
    }
    if (slide) for (const s of ['L', 'R']) if (slide[s] && slide[s].ok && slide[s].maxRunMm > contactMm)
      issues.push({ severity: 'FAIL', joint: 'foot_' + s, frame: null, value: slide[s].maxRunMm, unit: 'mm', detail: 'trượt chân tối đa ' + slide[s].maxRunMm + ' mm trong 1 lần chạm (tổng ' + slide[s].totalSlideMm + ' mm, ' + slide[s].contactRuns + ' lần chạm)' });
    if (pen) for (const s of ['L', 'R']) if (pen[s] && pen[s].ok && pen[s].penMm > (o.penMm ?? DEFAULTS.penMm))
      issues.push({ severity: 'FAIL', joint: 'foot_' + s, frame: null, value: pen[s].penMm, unit: 'mm', detail: 'lún sàn ' + pen[s].penMm + ' mm (cổ chân thấp nhất ' + pen[s].minYMm + ' mm so với lúc nghỉ ' + pen[s].restYMm + ' mm)' });
    return { type: 'foot', count: issues.length, issues,
      measures: { slide: slide ? { worstMaxRunMm: slide.worstMaxRunMm, worstTotalMm: slide.worstTotalMm } : null,
        pen: pen ? { L: pen.L.ok ? pen.L.penMm : null, R: pen.R.ok ? pen.R.penMm : null } : null,
        groundYMm: Number.isFinite(groundY) ? r1(groundY * mpu) : null } };
  }
  /* 10 · Root motion bất ổn: gia tốc hông đột biến, trôi (drift), hông chìm. */
  function detectRootMotion(sc, anim, o = {}) {
    const M = gM(), sk = gSK();
    const issues = [];
    const R = sk.roles(sc);
    if (R.hips == null) return { type: 'unstable_root_motion', count: 1, issues: [{ severity: 'WARN', joint: null, frame: null, value: null, unit: null, detail: 'thiếu hông — không đo được root motion' }] };
    const fps = anim.fps || 30, mpu = mmPerUnit(sc);
    const pos = [];
    for (let k = 0; k < anim.n; k++) pos.push(M.m4pos((o._W ? o._W[k] : sk.worldAt(sc, anim, k))[R.hips]));
    const speeds = [], accels = [];
    for (let k = 1; k < pos.length; k++) speeds.push(M.dist(pos[k], pos[k - 1]) * fps * mpu);
    for (let k = 1; k < speeds.length; k++) accels.push(Math.abs(speeds[k] - speeds[k - 1]) * fps);
    const medA = accels.length ? medianOf(accels) : 0;
    const thrA = Math.max((o.rootAccelFactor ?? DEFAULTS.rootAccelFactor) * medA, 2000);
    let maxSpeed = 0, maxAccel = 0, worstK = 0;
    speeds.forEach((v, i) => { if (v > maxSpeed) maxSpeed = v; });
    accels.forEach((a, i) => { if (a > maxAccel) { maxAccel = a; worstK = i + 2; } if (a > thrA) issues.push({ severity: 'FAIL', joint: 'hips', frame: i + 2, value: r1(a), unit: 'mm/s²', detail: 'gia tốc hông ' + r1(a) + ' mm/s² (ngưỡng ' + r1(thrA) + ' = max(3×trung vị ' + r1(medA) + ', 2000))' }); });
    const path = speeds.reduce((a, b) => a + b / fps, 0);
    const drift = M.dist(pos[pos.length - 1], pos[0]) * mpu;
    const restY = M.m4pos(sk.worldRest(sc)[R.hips])[1];
    let minY = Infinity;
    for (const p of pos) minY = Math.min(minY, p[1]);
    const sinkMm = (restY - minY) * mpu;
    if (sinkMm > 50) issues.push({ severity: 'WARN', joint: 'hips', frame: null, value: r1(sinkMm), unit: 'mm', detail: 'hông chìm ' + r1(sinkMm) + ' mm dưới cao độ lúc nghỉ' });
    return { type: 'unstable_root_motion', count: issues.length, issues: issues.slice(0, 100), total: issues.length,
      measures: { maxSpeedMmPerSec: r1(maxSpeed), maxAccelMmPerSec2: r1(maxAccel), worstFrame: worstK,
        pathMm: r1(path), driftMm: r1(drift), sinkMm: r1(sinkMm) } };
  }
  /* 11 · Hướng thân sai: góc yaw hướng nhìn nhảy > yawJumpDeg trong 1 frame. */
  function detectOrientation(sc, anim, o = {}) {
    const M = gM(), sk = gSK();
    const issues = [];
    const R = sk.roles(sc);
    const latJ = (R.upperleg_L != null && R.upperleg_R != null) ? [R.upperleg_L, R.upperleg_R]
      : (R.shoulder_L != null && R.shoulder_R != null) ? [R.shoulder_L, R.shoulder_R] : null;
    if (!latJ) return { type: 'incorrect_body_orientation', count: 0, issues, unavailable: 'thiếu cặp khớp ngang thân (đùi/vai) để tính hướng nhìn' };
    const yaws = [];
    for (let k = 0; k < anim.n; k++) {
      const Wk = o._W ? o._W[k] : sk.worldAt(sc, anim, k);
      const l = M.sub(M.m4pos(Wk[latJ[0]]), M.m4pos(Wk[latJ[1]]));
      const lat = M.norm([l[0], 0, l[2]]);
      if (M.len(lat) < 1e-6) { yaws.push(null); continue; }
      const front = M.norm(M.cross(lat, [0, 1, 0]));
      yaws.push(Math.atan2(front[0], front[2]) * 180 / Math.PI);
    }
    const thr = o.yawJumpDeg ?? DEFAULTS.yawJumpDeg;
    let prev = null, prevK = 0, range = 0, mn = Infinity, mx = -Infinity;
    for (let k = 0; k < yaws.length; k++) {
      if (yaws[k] == null) continue;
      mn = Math.min(mn, yaws[k]); mx = Math.max(mx, yaws[k]);
      if (prev != null) {
        let d = yaws[k] - prev;
        while (d > 180) d -= 360;
        while (d < -180) d += 360;
        if (Math.abs(d) > thr) issues.push({ severity: 'FAIL', joint: null, frame: k, value: r1(d), unit: '°', detail: 'hướng thân nhảy ' + r1(d) + '° trong 1 frame (frame ' + prevK + ' → ' + k + ')' });
      }
      prev = yaws[k]; prevK = k;
    }
    range = mx - mn;
    return { type: 'incorrect_body_orientation', count: issues.length, issues,
      measures: { yawRangeDeg: Number.isFinite(range) ? r1(range) : null } };
  }
  /* 12 · Frame thiếu: frame đông cứng (mọi khớp + hông đứng yên) / NaN đã đếm ở (1). */
  function detectMissingFrames(sc, anim, o = {}) {
    const M = gM();
    const issues = [];
    const epsDeg = o.frozenEpsDeg ?? DEFAULTS.frozenEpsDeg, epsMm = o.frozenEpsMm ?? DEFAULTS.frozenEpsMm;
    const mpu = mmPerUnit(sc);
    let runStart = -1;
    const frozen = k => {
      for (const j of sc.joints) {
        const tr = anim.tracks.get(j);
        if (!tr || !tr.r) continue;
        const a = Array.from(tr.r.subarray(k * 4, k * 4 + 4)), b = Array.from(tr.r.subarray((k + 1) * 4, (k + 1) * 4 + 4));
        if (r2d(M.qangle(a, b)) > epsDeg) return false;
        if (tr.t) { const d = Math.hypot(tr.t[(k + 1) * 3] - tr.t[k * 3], tr.t[(k + 1) * 3 + 1] - tr.t[k * 3 + 1], tr.t[(k + 1) * 3 + 2] - tr.t[k * 3 + 2]) * mpu; if (d > epsMm) return false; }
      }
      return true;
    };
    for (let k = 0; k < anim.n - 1; k++) {
      if (frozen(k)) { if (runStart < 0) runStart = k; }
      else if (runStart >= 0) { issues.push({ severity: 'WARN', joint: null, frame: runStart, value: k - runStart, unit: 'frame', detail: 'frame đông cứng ' + runStart + '–' + k + ' (' + (k - runStart) + ' frame trùng nhau — có thể là frame thiếu được lặp lại)' }); runStart = -1; }
    }
    if (runStart >= 0) issues.push({ severity: 'WARN', joint: null, frame: runStart, value: anim.n - 1 - runStart, unit: 'frame', detail: 'frame đông cứng ' + runStart + '–' + (anim.n - 1) + ' (tới cuối clip)' });
    return { type: 'missing_frames', count: issues.length, issues, frozenRuns: issues.length };
  }
  /* 13 · Occlusion: CHỈ đo được khi có dữ liệu confidence theo frame/khớp
     (anim.extra.confidence dạng {n, joints, get(k, j)} hoặc Float32Array n×J).
     Clip BVH/FBX/GLB không có confidence → trả unavailable, không bịa số. */
  function detectOcclusion(sc, anim, o = {}) {
    const conf = o.confidence || (anim.extra && anim.extra.confidence) || null;
    if (!conf) return { type: 'occlusion_artifacts', count: 0, issues: [], unavailable: 'không có dữ liệu confidence theo frame/khớp (clip BVH/FBX/GLB không mang confidence) — không phát hiện được occlusion, không bịa số' };
    const thr = o.confThr ?? 0.5;
    const issues = [];
    const get = typeof conf.get === 'function' ? (k, j) => conf.get(k, j)
      : (k, j) => conf[k * sc.joints.length + j];
    for (let k = 0; k < anim.n; k++) for (let ji = 0; ji < sc.joints.length; ji++) {
      const c = get(k, ji);
      if (c != null && Number.isFinite(c) && c < thr) issues.push({ severity: 'WARN', joint: sc.nodes[sc.joints[ji]].name, frame: k, value: +c.toFixed(2), unit: 'conf', detail: 'confidence ' + (+c.toFixed(2)) + ' < ' + thr + ' — khớp có thể bị che khuất (occlusion)' });
    }
    return { type: 'occlusion_artifacts', count: issues.length, issues: issues.slice(0, 200), total: issues.length };
  }
  /* Jitter tổng hợp — DÙNG LẠI MOCAPX.measureJitter (107). */
  function measureJitter(sc, anim, o = {}) {
    const MX = has('MOCAPX');
    if (MX && MX.measureJitter) return MX.measureJitter(sc, anim, o);
    return { meanDegPerFrame: null, worstDegPerFrame: null, unavailable: 'cần MOCAPX.measureJitter (107)' };
  }
  /* Gộp đủ 12 loại + đo tổng hợp. Không ném lỗi khi thiếu vai trò — ghi missing. */
  function detectIssues(sc, anim, o = {}) {
    const M = gM();
    if (!sc || !anim || !anim.n) return { ok: false, missing: ['không có scene/clip để phát hiện lỗi'] };
    const W = worldsAll(sc, anim);
    const oW = { ...o, _W: W };
    const d = {};
    d.missingJoints = detectMissingJoints(sc, anim);
    d.badJointPositions = detectBadJointPositions(sc, anim, oW);
    d.jumps = detectJumps(sc, anim, oW);
    d.flips = detectFlips(sc, anim, oW);
    d.badBoneRotation = detectBadBoneRotation(sc, anim, o);
    d.foot = detectFoot(sc, anim, oW);
    d.rootMotion = detectRootMotion(sc, anim, oW);
    d.orientation = detectOrientation(sc, anim, oW);
    d.missingFrames = detectMissingFrames(sc, anim, o);
    d.occlusion = detectOcclusion(sc, anim, o);
    d.jitter = measureJitter(sc, anim, o);
    const counts = {};
    let total = 0;
    for (const [k, v] of Object.entries(d)) {
      if (v && typeof v.count === 'number') { counts[k] = v.total != null ? v.total : v.count; total += counts[k]; }
    }
    const unavailable = [];
    if (d.orientation.unavailable) unavailable.push(d.orientation.unavailable);
    if (d.occlusion.unavailable) unavailable.push(d.occlusion.unavailable);
    return { ok: true, clip: anim.name, frames: anim.n, fps: anim.fps, totalIssues: total, counts,
      detectors: d, unavailable, summary: {
        jitterMeanDegPerFrame: d.jitter.meanDegPerFrame, jitterWorstDegPerFrame: d.jitter.worstDegPerFrame,
        footSlideWorstMaxRunMm: d.foot.measures.slide ? d.foot.measures.slide.worstMaxRunMm : null,
        floorPenMm: d.foot.measures.pen, rootMaxSpeedMmPerSec: d.rootMotion.measures ? d.rootMotion.measures.maxSpeedMmPerSec : null,
        yawRangeDeg: d.orientation.measures ? d.orientation.measures.yawRangeDeg : null } };
  }

  /* ================= 4 · 22.8 — SỬA (mỗi bước trả trước/sau bằng số) ========== */
  /* Sửa lật skeleton: frame bị flag flip → thay quat cục bộ bằng SLERP của 2
     frame kề (M.qslerp — quaternion SLERP theo spec 22.8). */
  function fixFlips(sc, anim, o = {}) {
    const M = gM();
    const out = cloneAnim(anim, (anim.name || 'clip') + '_deflip');
    const det = o.issues || detectFlips(sc, anim, o).issues;
    let fixed = 0;
    const byJoint = new Map();
    for (const it of det) {
      if (it.joint == null || it.frame == null) continue;
      if (!byJoint.has(it.joint)) byJoint.set(it.joint, new Set());
      byJoint.get(it.joint).add(it.frame);
    }
    for (const [name, frames] of byJoint) {
      const j = sc.nodes.findIndex(n => n.name === name);
      if (j < 0) continue;
      const tr = out.tracks.get(j);
      if (!tr || !tr.r) continue;
      for (const k of frames) {
        if (k <= 0 || k >= out.n - 1) continue;
        const a = Array.from(tr.r.subarray((k - 1) * 4, k * 4));
        const b = Array.from(tr.r.subarray((k + 1) * 4, (k + 1) * 4 + 4));
        tr.r.set(M.qslerp(a, b, 0.5), k * 4);
        fixed++;
      }
    }
    return { ok: true, anim: out, fixedFrames: fixed, flaggedFrames: det.length };
  }
  /* Lấp frame đông cứng / NaN bằng SLERP (xoay) + lerp (tịnh tiến) giữa 2 frame
     tốt kề nhất; frame ở biên thì giữ frame tốt gần nhất. */
  function slerpFillGaps(sc, anim, o = {}) {
    const M = gM();
    const out = cloneAnim(anim, (anim.name || 'clip') + '_filled');
    const frozen = new Set();
    const det = detectMissingFrames(sc, anim, o);
    /* Chạy đông cứng frame..frame+value GỒM frame cuối: detector báo value = số
       chuyển đổi đông cứng (vd chạy 39–42 có value=3, frame 42 vẫn là bản sao
       của 39). Bản v1 dùng k < frame+value nên bỏ sót frame cuối, lấy chính
       frame đó làm neo "tốt" → lấp bằng SLERP của 1 quat với chính nó = không
       đổi gì (lấp 2 frame nhưng đông cứng còn 1). */
    for (const it of det.issues) for (let k = it.frame + 1; k <= it.frame + it.value; k++) frozen.add(k);
    /* NaN: frame nào có NaN ở bất kỳ khớp nào. */
    const nanFrames = new Set();
    for (const j of sc.joints) {
      const tr = out.tracks.get(j);
      if (!tr || !tr.r) continue;
      for (let k = 0; k < out.n; k++) {
        let bad = false;
        for (let c = 0; c < 4; c++) if (!Number.isFinite(tr.r[k * 4 + c])) { bad = true; break; }
        if (bad) nanFrames.add(k);
      }
    }
    const bad = new Set([...frozen, ...nanFrames]);
    bad.delete(0); bad.delete(out.n - 1);
    let filled = 0;
    for (const k of bad) {
      let a = k - 1; while (a > 0 && bad.has(a)) a--;
      let b = k + 1; while (b < out.n - 1 && bad.has(b)) b++;
      const t = (k - a) / Math.max(1, b - a);
      for (const j of sc.joints) {
        const tr = out.tracks.get(j);
        if (!tr || !tr.r) continue;
        const qa = Array.from(tr.r.subarray(a * 4, a * 4 + 4));
        const qb = Array.from(tr.r.subarray(b * 4, b * 4 + 4));
        if (qa.every(Number.isFinite) && qb.every(Number.isFinite)) tr.r.set(M.qslerp(qa, qb, t), k * 4);
        if (tr.t) for (let c = 0; c < 3; c++) tr.t[k * 3 + c] = lerp1D(tr.t[a * 3 + c], tr.t[b * 3 + c], t);
      }
      filled++;
    }
    return { ok: true, anim: out, filledFrames: filled, frozenRuns: det.frozenRuns, nanFrames: nanFrames.size };
  }
  /* Làm mượt bằng 1 trong 3 bộ lọc clip-level (§1) + đo jitter trước/sau. */
  function smoothFilter(sc, anim, method, o = {}) {
    const before = measureJitter(sc, anim, o);
    const r = filterAnim(sc, anim, method, o);
    const after = measureJitter(sc, r.anim, o);
    return { ok: true, anim: r.anim, method, joints: r.joints, before, after,
      note: method === 'kalman' ? 'Kalman constant-velocity trên Euler unwrap, forward-backward zero-phase (q=' + (o.q ?? 0.001) + ', r=' + (o.r ?? 1e-2) + ')'
        : method === 'oneeuro' ? 'One Euro trên Euler unwrap (minCutoff=' + (o.minCutoff ?? 1) + ', beta=' + (o.beta ?? 0.05) + ')'
        : 'Savitzky-Golay cửa sổ ' + (o.window ?? 5) + ' bậc ' + (o.poly ?? 2) + ' trên Euler unwrap' };
  }
  /* Chiếu xuống sàn (Ground Projection): frame nào đế thấp nhất chìm dưới sàn
     thì nâng hông đúng độ chìm (chỉ nâng, không hạ — hạ hông sẽ dìm frame thấp
     nhất sâu hơn, xem 76_mocapsim.js applyFootLock). Đổi dời Y thế giới sang
     khung cục bộ của hông vì cha của hông có thể xoay (76 hipsLocalDelta). */
  function groundProject(sc, anim, o = {}) {
    const M = gM(), sk = gSK(), POSE = gPOSE();
    const out = cloneAnim(anim, (anim.name || 'clip') + '_ground');
    const R = sk.roles(sc);
    const FL = has('FOOTLOCK');
    let floorY = null;
    if (FL && FL.floorHeight) { const fh = FL.floorHeight(sc); if (fh.ok) floorY = fh.floorY; }
    if (floorY == null) {
      const W0 = sk.worldRest(sc);
      let mn = Infinity;
      for (const s of ['L', 'R']) {
        const t = R['toe_' + s], f = R['foot_' + s];
        if (t != null) mn = Math.min(mn, M.m4pos(W0[t])[1]);
        else if (f != null) mn = Math.min(mn, M.m4pos(W0[f])[1]);
      }
      floorY = Number.isFinite(mn) ? mn : 0;
    }
    const mpu = mmPerUnit(sc);
    const liftHips = (k, dy) => {
      const hj = R.hips;
      if (hj == null) return false;
      const tr = POSE.ensureTrack(out, sc, hj, true);
      const parent = sc.nodes[hj].parent;
      let d = [0, dy, 0];
      if (parent != null) { const Wp = sk.worldAt(sc, out, k)[parent]; d = M.m3v(M.m3T(M.m4rot3(Wp)), [0, dy, 0]); }
      for (let c = 0; c < 3; c++) tr.t[k * 3 + c] += d[c];
      return true;
    };
    const minSole = a => {
      let mn = Infinity;
      for (let k = 0; k < a.n; k++) {
        const W = sk.worldAt(sc, a, k);
        for (const s of ['L', 'R']) {
          const t = R['toe_' + s], f = R['foot_' + s];
          if (t != null) mn = Math.min(mn, M.m4pos(W[t])[1]);
          else if (f != null) mn = Math.min(mn, M.m4pos(W[f])[1]);
        }
      }
      return mn;
    };
    const beforeMin = minSole(out);
    let maxLift = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < out.n; k++) {
        const W = sk.worldAt(sc, out, k);
        let mn = Infinity;
        for (const s of ['L', 'R']) {
          const t = R['toe_' + s], f = R['foot_' + s];
          if (t != null) mn = Math.min(mn, M.m4pos(W[t])[1]);
          else if (f != null) mn = Math.min(mn, M.m4pos(W[f])[1]);
        }
        const d = clamp(floorY - mn, 0, 0.08);
        if (d > 0 && liftHips(k, d)) maxLift = Math.max(maxLift, d * mpu);
      }
    }
    const afterMin = minSole(out);
    return { ok: true, anim: out, floorYMm: r1(floorY * mpu),
      minSoleBeforeMm: r1(beforeMin * mpu), minSoleAfterMm: r1(afterMin * mpu),
      maxLiftMm: r1(maxLift), note: 'chỉ nâng hông, không hạ; kẹp ≤ 80 mm/frame' };
  }
  /* Khóa chân bằng pin IK (Contact Constraints): mỗi đoạn chạm của 1 chân được
     ghim cổ chân tại vị trí frame đầu đoạn bằng CONSTRAINTS2.addPin +
     applyPinsToClip (94) — solver 2-bone Fix B mặc định, FABRIK/CCD tùy chọn.
     Pin được gỡ sau khi áp nên không rò state vào scene. */
  function ikCorrectFeet(sc, anim, o = {}) {
    const C2 = has('CONSTRAINTS2'), MX = has('MOCAPX');
    if (!C2) return { ok: false, missing: ['cần CONSTRAINTS2 (94_constraints2.js) cho ghim chân IK'] };
    if (!MX || !MX.measureFootSlide) return { ok: false, missing: ['cần MOCAPX.measureFootSlide (107) để đo trượt trước/sau'] };
    const out = cloneAnim(anim, (anim.name || 'clip') + '_ikfeet');
    const before = MX.measureFootSlide(sc, out, o);
    const fs = footSeries(sc, out);
    const groundY = Math.min(...['L', 'R'].map(s => fs[s] ? fs[s].floorY : Infinity).filter(Number.isFinite));
    const contactMm = (o.contactMm ?? DEFAULTS.contactMm) / mmPerUnit(sc);
    let segments = 0;
    const pins = [];
    for (const s of ['L', 'R']) {
      if (!fs[s]) continue;
      let k = 0;
      while (k < out.n) {
        if (fs[s].sole[k] > groundY + contactMm) { k++; continue; }
        let e = k;
        while (e + 1 < out.n && fs[s].sole[e + 1] <= groundY + contactMm) e++;
        if (e - k >= 1) {
          const W = gSK().worldAt(sc, out, k);
          const R = gSK().roles(sc), fj = R['foot_' + s];
          const target = fj != null ? M.m4pos(W[fj]) : [fs[s].xz[k][0], fs[s].sole[k], fs[s].xz[k][2]];
          const r = C2.addPin(sc, { chainKey: 'leg' + s, f0: k, f1: e, targetPos: target, solver: o.solver || 'twobone' });
          if (r.ok) { pins.push(r.pin.id); segments++; }
        }
        k = e + 1;
      }
    }
    let applied = null;
    try { applied = C2.applyPinsToClip(sc, out); }
    finally { for (const id of pins) C2.removePin(sc, id); }
    const after = MX.measureFootSlide(sc, out, o);
    return { ok: true, anim: out, segments, solver: o.solver || 'twobone',
      before, after, pinsApplied: applied,
      note: 'ghim CONSTRAINTS2 (94): cổ chân neo tại frame đầu mỗi đoạn chạm' };
  }
  /* Khử trượt chân — DÙNG LẠI MOCAPX.footSlideRemove (107), bọc thêm đo lường. */
  function removeFootSlide(sc, anim, o = {}) {
    const MX = has('MOCAPX');
    if (!MX || !MX.footSlideRemove) return { ok: false, missing: ['cần MOCAPX.footSlideRemove (107)'] };
    return MX.footSlideRemove(sc, anim, o);
  }
  /* Pipeline cleanup đầy đủ: detect → deflip → lấp frame → despike → lọc →
     khử trượt → chiếu sàn → ghim IK → detect lại. Không đổi clip gốc. */
  function cleanupPipeline(sc, anim, o = {}) {
    const before = detectIssues(sc, anim, o);
    let cur = cloneAnim(anim, (anim.name || 'clip') + '_clean');
    const steps = [];
    const run = (label, fn) => {
      try { const r = fn(); if (r && r.anim) cur = r.anim; steps.push({ step: label, ...r, anim: undefined }); return r; }
      catch (e) { steps.push({ step: label, ok: false, missing: [e.message] }); return null; }
    };
    if (o.deflip !== false) run('deflip', () => fixFlips(sc, cur, { issues: before.detectors.flips.issues }));
    if (o.fillGaps !== false) run('fillGaps', () => slerpFillGaps(sc, cur, o));
    const MX = has('MOCAPX');
    if (o.despike !== false && MX && MX.jitterReduce) run('despike', () => MX.jitterReduce(sc, cur, o));
    const filter = o.filter || 'kalman';
    if (filter !== 'none') run('filter:' + filter, () => smoothFilter(sc, cur, filter, o));
    else if (o.gaussian !== false && MX && MX.smoothMotion) run('smooth:gaussian', () => MX.smoothMotion(sc, cur, o));
    if (o.footSlide !== false) run('footSlide:' + (o.slideMethod || 'hips'), () => removeFootSlide(sc, cur, { method: o.slideMethod || 'hips', contactMm: o.contactMm ?? DEFAULTS.contactMm }));
    if (o.ground !== false) run('groundProject', () => groundProject(sc, cur, o));
    if (o.ikPins) run('ikPins', () => ikCorrectFeet(sc, cur, o));
    const after = detectIssues(sc, cur, o);
    return { ok: true, anim: cur, before, after, steps,
      delta: { issues: before.totalIssues + ' → ' + after.totalIssues,
        jitterMeanDegPerFrame: before.summary.jitterMeanDegPerFrame + ' → ' + after.summary.jitterMeanDegPerFrame,
        footSlideWorstMaxRunMm: before.summary.footSlideWorstMaxRunMm + ' → ' + after.summary.footSlideWorstMaxRunMm } };
  }

  /* ================= 5 · 22.9 — RETARGETING (bọc lõi delta-from-rest) =========
     Không viết lại phép quay: MOCAPX.retargetV2 (107) → CTRL.retarget (14).
     137 thêm: báo cáo căn khung + bảng độ dài xương + đo bất biến delta +
     hậu xử lý IK/FK + pipeline gộp. */
  /* Căn khung xương (Skeleton Alignment): hướng nhìn, cao hông, dài chi, tỉ lệ. */
  function alignSkeletons(srcSc, tgtSc, map) {
    const M = gM(), sk = gSK(), POSE = gPOSE();
    const Fs = POSE.frontOf(srcSc), Ft = POSE.frontOf(tgtSc);
    const frontAngleDeg = r2(r2d(Math.acos(clamp(M.dot(Fs, Ft), -1, 1))));
    const limbLen = (sc, r1, r2, r3) => {
      const R = sk.roles(sc);
      if (R[r1] == null || R[r2] == null || R[r3] == null) return null;
      const W = sk.worldRest(sc), p = j => M.m4pos(W[j]);
      return M.dist(p(R[r1]), p(R[r2])) + M.dist(p(R[r2]), p(R[r3]));
    };
    const avg2 = (sc, a, b) => { const x = limbLen(sc, ...a), y = limbLen(sc, ...b); return (x == null || y == null) ? null : (x + y) / 2; };
    const legS = avg2(srcSc, ['upperleg_L', 'lowerleg_L', 'foot_L'], ['upperleg_R', 'lowerleg_R', 'foot_R']);
    const legT = avg2(tgtSc, ['upperleg_L', 'lowerleg_L', 'foot_L'], ['upperleg_R', 'lowerleg_R', 'foot_R']);
    const armS = avg2(srcSc, ['upperarm_L', 'lowerarm_L', 'hand_L'], ['upperarm_R', 'lowerarm_R', 'hand_R']);
    const armT = avg2(tgtSc, ['upperarm_L', 'lowerarm_L', 'hand_L'], ['upperarm_R', 'lowerarm_R', 'hand_R']);
    const hipH = sc => { const R = sk.roles(sc); if (R.hips == null) return null; return M.m4pos(sk.worldRest(sc)[R.hips])[1] - sk.height(sc).lo; };
    const hipS = hipH(srcSc), hipT = hipH(tgtSc);
    const legRatio = (legS && legT) ? legT / legS : null;
    const armRatio = (armS && armT) ? armT / armS : null;
    const hipRatio = (hipS && hipT) ? hipT / hipS : null;
    /* Bảng độ dài từng xương đã map (Bone Length Normalization — báo cáo; pose
       không có kênh scale nên xương đích GIỮ độ dài nghỉ của nó, chỉ root motion
       co giãn theo tỉ lệ — đúng như retarget v2: "Non-root bones: rotation only,
       no bone stretching"). */
    const boneTable = [];
    const mp = map || {};
    const byNameS = new Map(srcSc.nodes.map((n, i) => [n.name, i]));
    for (const j of tgtSc.joints) {
      const sn = mp[tgtSc.nodes[j].name];
      if (!sn || !byNameS.has(sn)) continue;
      const sj = byNameS.get(sn);
      const lS = restBoneLen(srcSc, sj), lT = restBoneLen(tgtSc, j);
      if (lS == null || lT == null) continue;
      boneTable.push({ target: tgtSc.nodes[j].name, source: sn,
        lenSrcMm: r1(lS * 1000), lenTgtMm: r1(lT * 1000), ratio: r3(lT / lS) });
    }
    return { ok: true, frontSrc: Fs.map(v => r3(v)), frontTgt: Ft.map(v => r3(v)), frontAngleDeg,
      legSrcM: legS == null ? null : r3(legS), legTgtM: legT == null ? null : r3(legT),
      armSrcM: armS == null ? null : r3(armS), armTgtM: armT == null ? null : r3(armT),
      hipSrcM: hipS == null ? null : r3(hipS), hipTgtM: hipT == null ? null : r3(hipT),
      legRatio: legRatio == null ? null : r3(legRatio), armRatio: armRatio == null ? null : r3(armRatio),
      hipRatio: hipRatio == null ? null : r3(hipRatio),
      scale: legRatio ?? hipRatio ?? 1, boneTable,
      note: 'Xương đích giữ độ dài nghỉ (không kéo giãn xương); chỉ root motion co giãn theo tỉ lệ chân/hông (limb-length-aware, như retarget v2).' };
  }
  /* Bone Mapping: tự động (MOCAPX.suggestMap = CTRL.autoMap) + sửa tay
     (MOCAPX.customMap kiểm tra tên lạ/trùng) — sửa tay thắng tự động. */
  function buildBoneMap(srcSc, tgtSc, manual) {
    const MX = has('MOCAPX');
    let auto = { map: {}, rows: [], mapped: 0, total: tgtSc.joints.length, missing: [] };
    if (MX && MX.suggestMap) auto = MX.suggestMap(srcSc, tgtSc);
    else { const CTRL = has('CTRL'); if (CTRL && CTRL.autoMap) auto.map = CTRL.autoMap(srcSc, tgtSc); }
    let map = { ...auto.map }, manualApplied = 0, manualErrors = [], manualWarnings = [];
    if (manual && Object.keys(manual).length) {
      if (MX && MX.customMap) {
        const c = MX.customMap(srcSc, tgtSc, manual);
        manualErrors = c.errors; manualWarnings = c.warnings;
        if (c.ok) { map = { ...map, ...c.map }; manualApplied = c.mapped; }
      } else {
        const srcNames = new Set(srcSc.nodes.map(n => n.name)), tgtNames = new Set(tgtSc.nodes.map(n => n.name));
        for (const [t, s] of Object.entries(manual)) {
          if (!tgtNames.has(t)) { manualErrors.push('xương đích lạ: ' + t); continue; }
          if (!srcNames.has(s)) { manualErrors.push('xương nguồn lạ: ' + s); continue; }
          map[t] = s; manualApplied++;
        }
      }
    }
    const rows = (auto.rows && auto.rows.length ? auto.rows : tgtSc.joints.map(j => ({ target: tgtSc.nodes[j].name, source: map[tgtSc.nodes[j].name] || null, confidence: map[tgtSc.nodes[j].name] ? 0.8 : 0, how: map[tgtSc.nodes[j].name] ? 'auto' : 'không ghép được' })))
      .map(r => ({ ...r, source: map[r.target] || r.source || null, manual: !!(manual && manual[r.target]) }));
    const mapped = rows.filter(r => r.source).length;
    return { ok: manualErrors.length === 0, map, rows, mapped, total: tgtSc.joints.length,
      missing: rows.filter(r => !r.source).map(r => r.target),
      manualApplied, manualErrors, manualWarnings,
      note: mapped === tgtSc.joints.length ? 'Ghép đủ ' + mapped + '/' + tgtSc.joints.length + ' xương.'
        : 'Còn ' + (tgtSc.joints.length - mapped) + ' xương đích chưa ghép — xương đó giữ tư thế nghỉ.' };
  }
  /* Đo bất biến delta-from-rest: R_đích(k)·R_đích(0)ᵀ so với kỳ vọng
     Qrig·(R_nguồn(k)·R_nguồn(0)ᵀ)·Qrigᵀ·align — tức là đúng công thức lõi
     CTRL.retarget (W_đích = P·Q·R_nghỉ_đích). Bản v1 so thẳng delta nguồn với
     delta đích, bỏ qua align (căn hướng xương nghỉ) nên đo luôn góc align —
     vd CMU→Mixamo align vai ~26,6° (A-pose vs T-pose) — và đổ lỗi oan cho lõi
     retarget (p95 26,6° trong khi lõi chuyển đúng). Sau khi tính align vào kỳ
     vọng, sai số kỳ vọng ≈ 0°; align từng cặp tính y hệt CTRL.retarget. */
  function measureDeltaFidelity(src, anim, tgt, outAnim, map) {
    const M = gM(), sk = gSK(), POSE = gPOSE(), CTRL = has('CTRL');
    const frames = sampleFrames(anim.n, 60);
    const byNameS = new Map(src.nodes.map((n, i) => [n.name, i]));
    const pairs = [];
    for (const j of tgt.joints) { const sn = map[tgt.nodes[j].name]; if (sn && byNameS.has(sn)) pairs.push([j, byNameS.get(sn)]); }
    if (!pairs.length) return { ok: false, missing: ['không có cặp xương map nào để đo'] };
    const Rs0 = sk.worldRest(src), Rt0 = sk.worldRest(tgt);
    /* Qrig + align — y hệt CTRL.retarget; không có CTRL thì không đo được align
       (trả về phép so thô kèm cảnh báo, không giả vờ ≈0). */
    let Qrig = null; const alignOf = new Map();
    if (CTRL && CTRL.mainChild) {
      const Fs = POSE.frontOf(src), Ft = POSE.frontOf(tgt);
      Qrig = M.q2m3(M.qbetween(Fs, Ft));
      const dirOf = (sc, W, j) => {
        const c = CTRL.mainChild(sc, j, W), pj = M.m4pos(W[j]);
        if (c != null) { const d = M.sub(M.m4pos(W[c]), pj); if (M.len(d) > 1e-7) return M.norm(d); }
        const p = sc.nodes[j].parent;
        return p != null ? M.norm(M.sub(pj, M.m4pos(W[p]))) : [0, 1, 0];
      };
      for (const [jt, js] of pairs) {
        const dt = M.m3v(Qrig, dirOf(src, Rs0, js));
        alignOf.set(jt, M.q2m3(M.qbetween(dirOf(tgt, Rt0, jt), dt)));
      }
    }
    let sum = 0, cnt = 0, worst = 0, worstJoint = null, worstFrame = 0;
    const all = [];
    for (const k of frames) {
      const Ws = sk.worldAt(src, anim, k), Wt = sk.worldAt(tgt, outAnim, k);
      for (const [jt, js] of pairs) {
        const P = M.m3mul(M.m4rot3(Ws[js]), M.m3T(M.m4rot3(Rs0[js])));
        const qT = M.m32q(M.m3mul(M.m4rot3(Wt[jt]), M.m3T(M.m4rot3(Rt0[jt]))));
        let qExp;
        if (Qrig) { const Pp = M.m3mul(M.m3mul(Qrig, P), M.m3T(Qrig)); qExp = M.m32q(M.m3mul(Pp, alignOf.get(jt))); }
        else qExp = M.m32q(P); /* không có CTRL: so thô, xem note */
        const a = r2d(M.qangle(qExp, qT));
        sum += a; cnt++; all.push(a);
        if (a > worst) { worst = a; worstJoint = tgt.nodes[jt].name; worstFrame = k; }
      }
    }
    all.sort((a, b) => a - b);
    const p95 = all.length ? all[Math.min(all.length - 1, Math.floor(all.length * 0.95))] : 0;
    return { ok: true, pairs: pairs.length, frames: frames.length,
      meanDeg: r3(sum / Math.max(1, cnt)), maxDeg: r2(worst), p95Deg: r2(p95),
      worstJoint, worstFrame,
      verdict: p95 < 0.5 ? 'PASS' : p95 < 3 ? 'WARN' : 'FAIL',
      note: Qrig ? 'Bất biến delta-from-rest (v2), đã tính Qrig + align vào kỳ vọng; p95 < 0,5° = lõi retarget chuyển đúng.'
        : 'CẢNH BÁO: không có CTRL.mainChild nên kỳ vọng chưa tính align — p95 bao gồm cả góc align (chênh lệch tư thế nghỉ 2 rig), không phải lỗi lõi.' };
  }
  /* Retarget delta-from-rest — BỌC MOCAPX.retargetV2 (107 → CTRL.retarget, 14).
     opts: {map (bảng tay), proportion:'leg'|'hip'|'none', root:'keep'|'inplace'|'none',
     mirror, align, contact:'all'|'foot'|'none', name, scale}. */
  function retargetDeltaFromRest(srcSc, srcAnim, tgtSc, o = {}) {
    const MX = has('MOCAPX'), CTRL = has('CTRL');
    if (!MX && !CTRL) return { ok: false, missing: ['cần MOCAPX.retargetV2 (107) hoặc CTRL.retarget (14)'] };
    const map = o.map || (MX && MX.suggestMap ? MX.suggestMap(srcSc, tgtSc).map : CTRL.autoMap(srcSc, tgtSc));
    let rt, steps;
    if (MX && MX.retargetV2) {
      rt = MX.retargetV2(srcSc, srcAnim, tgtSc, map, { proportion: o.proportion || 'leg', root: o.root || 'keep',
        mirror: !!o.mirror, align: o.align !== false, contact: o.contact || 'foot', name: o.name, scale: o.scale });
      steps = rt.steps;
    } else {
      const r = CTRL.retarget(srcSc, srcAnim, tgtSc, map, { name: o.name || (srcAnim.name || 'clip') + '_retarget',
        mirror: !!o.mirror, align: o.align !== false, scale: o.scale, root: o.root === 'inplace' ? 'inplace' : o.root === 'none' ? 'none' : undefined });
      rt = { anim: r.anim };
      steps = { scale: r.scale, pairs: r.pairs, note: 'gọi thẳng CTRL.retarget (không có MOCAPX để giữ tiếp xúc)' };
    }
    const delta = measureDeltaFidelity(srcSc, srcAnim, tgtSc, rt.anim, map);
    const error = MX && MX.measureRetargetError ? MX.measureRetargetError(srcSc, srcAnim, tgtSc, rt.anim, map) : null;
    const foot = MX && MX.measureFootSlide ? MX.measureFootSlide(tgtSc, rt.anim, {}) : null;
    const pen = MX && MX.measureFloorPen ? MX.measureFloorPen(tgtSc, rt.anim) : null;
    return { ok: true, anim: rt.anim, mapUsed: Object.keys(map).length, targetJoints: tgtSc.joints.length,
      delta, error, footSlide: foot, floorPen: pen, steps,
      core: 'CTRL.retarget (14_ctrl.js:192) — delta-from-rest; cấm rest⁻¹ @ src_world' };
  }
  /* Hậu xử lý IK/FK sau retarget: (a) ghim chân theo đoạn chạm bằng pin
     CONSTRAINTS2 (94) — giữ tiếp xúc; (b) tay: chỉ khi o.handTargets cho đích
     thế giới từng tay thì giải Full Body IK (CONSTRAINTS2.fullBodyIK, solver
     twobone-fixb / fabrik / ccd) từng frame. */
  function ikfkCorrect(sc, anim, o = {}) {
    const out = cloneAnim(anim, (anim.name || 'clip') + '_ikfk');
    const res = { ok: true, feet: null, hands: { applied: 0, maxEndErrMm: 0, note: 'không có handTargets — tay giữ nguyên (không bịa đích)' } };
    if (o.feet !== false) {
      const f = ikCorrectFeet(sc, out, o);
      if (f.ok) { res.feet = f; }
      else { res.feet = f; res.ok = false; }
      if (f.anim) { /* ikCorrectFeet đã clone riêng — chép track đã sửa về out */ for (const [j, tr] of f.anim.tracks) out.tracks.set(j, tr); }
    }
    const C2 = has('CONSTRAINTS2'), POSE = has('POSE');
    if (o.handTargets && C2 && POSE) {
      const chains = POSE.chainsOf(sc);
      let applied = 0, maxErr = 0;
      for (let k = 0; k < out.n; k++) {
        const p = POSE.sample(sc, out, k);
        const jobs = [];
        for (const s of ['L', 'R']) {
          const T = o.handTargets[s] || o.handTargets['hand_' + s];
          if (T && chains['arm' + s]) jobs.push({ chainKey: 'arm' + s, targetPos: T, solver: o.handSolver || 'twobone' });
        }
        if (!jobs.length) break;
        const r = C2.fullBodyIK(sc, p, jobs, {});
        if (r.ok) { applied++; for (const ch of r.chains) if (ch.endErrMm != null) maxErr = Math.max(maxErr, ch.endErrMm); }
        POSE.writeFrame(out, k, p, [...new Set(jobs.flatMap(j => chains[j.chainKey].joints))]);
      }
      res.hands = { applied, maxEndErrMm: r1(maxErr), solver: o.handSolver || 'twobone', note: 'Full Body IK (CONSTRAINTS2.fullBodyIK) tay về đích do người dùng cho' };
    }
    return { ...res, anim: out };
  }
  /* Pipeline retarget đầy đủ + 1 báo cáo (22.9): căn khung → map → retarget →
     IK/FK giữ tiếp xúc → đo kiểm (delta + hướng + trượt + lún). */
  function retargetPipeline(srcSc, srcAnim, tgtSc, o = {}) {
    const bm = buildBoneMap(srcSc, tgtSc, o.manualMap);
    const align = alignSkeletons(srcSc, tgtSc, bm.map);
    const rt = retargetDeltaFromRest(srcSc, srcAnim, tgtSc, { ...o, map: bm.map });
    if (!rt.ok) return { ok: false, missing: rt.missing, align, map: bm };
    let anim = rt.anim, ik = null;
    if (o.ikfk !== false) {
      ik = ikfkCorrect(tgtSc, anim, o);
      if (ik.ok && ik.anim) anim = ik.anim;
    }
    const MX = has('MOCAPX');
    const footAfter = MX && MX.measureFootSlide ? MX.measureFootSlide(tgtSc, anim, {}) : null;
    return { ok: true, anim, align, map: bm, retarget: { delta: rt.delta, error: rt.error, steps: rt.steps, core: rt.core },
      ikfk: ik ? { feet: ik.feet ? { segments: ik.feet.segments, solver: ik.feet.solver, slideBefore: ik.feet.before.worstMaxRunMm, slideAfter: ik.feet.after.worstMaxRunMm } : null, hands: ik.hands } : null,
      footSlideAfter: footAfter ? { worstMaxRunMm: footAfter.worstMaxRunMm, worstTotalMm: footAfter.worstTotalMm } : null,
      note: 'Nguồn + đích không đổi; clip đích là bản sao mới.' };
  }
  /* Xem trước (không đổi clip đang phát) — DÙNG LẠI MOCAPX.previewRetarget. */
  function previewRetarget(srcSc, srcAnim, tgtSc, o = {}) {
    const MX = has('MOCAPX');
    if (MX && MX.previewRetarget) {
      const map = o.map || (MX.suggestMap ? MX.suggestMap(srcSc, tgtSc).map : {});
      return MX.previewRetarget(srcSc, srcAnim, tgtSc, map, o);
    }
    const r = retargetDeltaFromRest(srcSc, srcAnim, tgtSc, o);
    return { ...r, note: 'Bản xem trước — bấm "Áp dụng" mới đổi clip đang phát (S.anim).' };
  }

  /* ================= 6 · 22.10 — MULTI-PERSON ================================
     Dữ liệu đầu vào: detections = [{frame, persons:[{centroid:[x,y,z],
     joints?: [[x,y,z]×33] (định dạng take MediaPipe)}]}] — do detector (video/
     webcam) cung cấp. Trong dự án chưa có video nhiều người thật nên phần này
     CHƯA kiểm được với dữ liệu thật; test Node dùng detections tổng hợp. */
  /* Gán ID actor theo centroid gần nhất qua các frame (greedy + maxGap). */
  function trackActors(detections, o = {}) {
    const M = gM();
    const maxDist = o.maxDist ?? 0.5, maxGap = o.maxGap ?? 5;
    const dets = (detections || []).slice().sort((a, b) => a.frame - b.frame);
    const actors = [];
    const active = [];
    let nextId = 1;
    for (const d of dets) {
      const used = new Set();
      for (const p of (d.persons || [])) {
        if (!p.centroid || p.centroid.length !== 3) continue;
        let best = null, bd = Infinity;
        for (const t of active) {
          if (used.has(t.id) || d.frame - t.lastFrame > maxGap) continue;
          const dist = M.dist(p.centroid, t.lastCentroid);
          if (dist < bd) { bd = dist; best = t; }
        }
        if (best && bd <= maxDist) {
          used.add(best.id);
          best.lastCentroid = p.centroid.slice(); best.lastFrame = d.frame;
          best.actor.frames.push({ frame: d.frame, centroid: p.centroid.slice(), joints: p.joints || null });
        } else {
          const a = { id: nextId, label: 'Actor ' + nextId, frames: [{ frame: d.frame, centroid: p.centroid.slice(), joints: p.joints || null }] };
          nextId++;
          actors.push(a);
          active.push({ id: a.id, lastCentroid: p.centroid.slice(), lastFrame: d.frame, actor: a });
        }
      }
      for (let i = active.length - 1; i >= 0; i--) if (d.frame - active[i].lastFrame > maxGap) active.splice(i, 1);
    }
    return { ok: true, actors, count: actors.length, frames: dets.length,
      note: 'Gán ID bằng centroid gần nhất (ngưỡng ' + maxDist + ' đơn vị, cho phép mất dấu ' + maxGap + ' frame). 2 người đi xuyên nhau có thể bị đổi ID — cần thêm đặc trưng ngoại hình mới chắc, chưa có.' };
  }
  function separateActors(detections, actorId) {
    const out = [];
    for (const d of (detections || [])) {
      const keep = (d.persons || []).filter(p => p.actorId === actorId);
      if (keep.length) out.push({ frame: d.frame, persons: keep });
    }
    return out;
  }
  /* Mỗi actor → 1 clip riêng bằng retargetPipeline (nguồn là clip của actor đó). */
  function actorClip(srcSc, srcAnim, tgtSc, actor, o = {}) {
    const r = retargetPipeline(srcSc, srcAnim, tgtSc, o);
    if (!r.ok) return { ok: false, actorId: actor.id, missing: r.missing };
    r.anim.name = (o.namePrefix || 'actor' + actor.id + '_') + (srcAnim.name || 'clip');
    return { ok: true, actorId: actor.id, label: actor.label, anim: r.anim, report: r };
  }
  /* Timeline đồng bộ: fps chung + khung frame chung + offset từng actor. */
  function syncTimeline(actorAnims, o = {}) {
    if (!actorAnims || !actorAnims.length) return { ok: false, missing: ['không có clip actor nào'] };
    const fps = o.fps || actorAnims[0].anim.fps || 30;
    const offsets = o.offsets || {};
    let end = 0;
    const actors = actorAnims.map(a => {
      const off = offsets[a.actorId] || 0;
      end = Math.max(end, off + a.anim.n);
      return { actorId: a.actorId, label: a.label, clip: a.anim.name, frames: a.anim.n, offset: off, fps: a.anim.fps };
    });
    return { ok: true, fps, frameStart: 0, frameEnd: end, durationSec: r2(end / fps), actors,
      note: 'Timeline chung ' + end + ' frame @ ' + fps + ' fps; actor lệch nhau thì dùng offset (frame).' };
  }
  /* Xuất nhiều actor: BVH từng actor (BVH.write) + manifest JSON. */
  function exportActorsMulti(tgtSc, actorAnims, o = {}) {
    const BVH = has('BVH');
    if (!BVH || !BVH.write) return { ok: false, missing: ['cần BVH.write (04_bvh.js) để xuất từng actor'] };
    if (!actorAnims || !actorAnims.length) return { ok: false, missing: ['không có clip actor nào'] };
    const files = [];
    for (const a of actorAnims) {
      const text = BVH.write(tgtSc, a.anim, o.bvh || {});
      files.push({ actorId: a.actorId, label: a.label, file: 'actor_' + a.actorId + '_' + (a.anim.name || 'clip') + '.bvh', text, frames: a.anim.n });
    }
    const tl = syncTimeline(actorAnims, o);
    const manifest = { format: 'carong-multiperson-1', version: 1, fps: tl.fps, frames: tl.frameEnd,
      actors: files.map(f => ({ actorId: f.actorId, label: f.label, file: f.file, frames: f.frames })) };
    return { ok: true, files, manifest, timeline: tl };
  }
  /* Tương tác nhiều người (Interaction Tracking / Hand-Body Contact / Partner
     Motion / Group Animation — mục Optional của 22.10): CHƯA CÓ. */
  function interactionReport() {
    return { available: false,
      reason: 'Chưa có dữ liệu tiếp xúc tay/thân nhiều người thật và chưa có mô hình tương tác; module chỉ tách actor, đồng bộ timeline và xuất từng clip — không suy luận tương tác khi chưa có dữ liệu.',
      needs: ['video nhiều người thật có tương tác', 'detector đa người + confidence từng khớp', 'ngưỡng tiếp xúc tay/thân đã đo', 'mô hình partner motion'],
      have: ['trackActors (gán ID)', 'separateActors', 'syncTimeline', 'exportActorsMulti'] };
  }

  /* ================= 7 · SELF-CHECK (không cần file ngoài) =================== */
  function mulberry(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function selfCheck() {
    const checks = [];
    const step = (name, ok, value, detail) => { checks.push({ name, st: ok ? 'PASS' : 'FAIL', value, detail: detail || '' }); return ok; };
    try {
      const M = gM(), sk = gSK(), POSE = gPOSE();
      /* 1D: Kalman giảm nhiễu; One Euro giảm nhiễu; SG giữ nguyên đường thẳng. */
      const rnd = mulberry(12345);
      const clean = [], noisy = [];
      for (let k = 0; k < 60; k++) { const v = Math.sin(k * 0.2); clean.push(v); noisy.push(v + (rnd() - 0.5) * 0.6); }
      const rmse = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) * (v - b[i]), 0) / a.length);
      const kOut = kalman1D(new Float64Array(noisy), { fps: 30 });
      step('Kalman 1D giảm nhiễu (sine+noise)', rmse(kOut, clean) < rmse(noisy, clean),
        'RMSE ' + rmse(noisy, clean).toFixed(3) + ' → ' + rmse(kOut, clean).toFixed(3));
      /* One Euro là low-pass: tín hiệu sine ~1 Hz (w=0,2) nằm ngay tại minCutoff
         1 Hz nên bị cắt cùng với nhiễu — test dùng sine chậm 0,24 Hz (w=0,05),
         dưới hẳn cutoff, mới đo đúng khả năng giảm nhiễu. */
      const cleanS = [], noisyS = [];
      for (let k = 0; k < 60; k++) { const v = Math.sin(k * 0.05); cleanS.push(v); noisyS.push(v + (rnd() - 0.5) * 0.6); }
      const eOut = oneEuro1D(new Float64Array(noisyS), { freq: 30, minCutoff: 1, beta: 0.05 });
      step('One Euro 1D giảm nhiễu (sine chậm 0,24 Hz)', rmse(eOut, cleanS) < rmse(noisyS, cleanS),
        'RMSE ' + rmse(noisyS, cleanS).toFixed(3) + ' → ' + rmse(eOut, cleanS).toFixed(3));
      const lin = new Float64Array(20).map((_, i) => 2 * i + 1);
      const sg = savitzkyGolay1D(lin, 5, 2);
      /* Chỉ đo vùng trong (k=2..17): 2 frame biên dùng clamp (lặp giá trị biên)
         nên sai số biên ≈ độ dốc × 6/35 là hành vi đã biết của clamp, không
         phải lỗi hệ số — hệ số đã kiểm đúng [-3,12,17,12,-3]/35 ở bước sau. */
      const sgErr = Math.max(...Array.from(sg).slice(2, 18).map((v, i) => Math.abs(v - lin[i + 2])));
      step('Savitzky-Golay giữ nguyên đường thẳng (bậc 2, vùng trong)', sgErr < 1e-9, 'sai số tối đa (vùng trong) ' + sgErr.toExponential(1));
      const co = savGolCoeffs(5, 2);
      step('Savitzky-Golay hệ số chập tổng = 1', Math.abs(co.reduce((a, b) => a + b, 0) - 1) < 1e-9,
        'tổng hệ số ' + co.reduce((a, b) => a + b, 0).toFixed(6));
      /* Clip tổng hợp: mannequin + nhiễu + spike + frame đông cứng. */
      const sc = sk.buildSkeleton('mixamo', 1.78, false);
      const anim = POSE.restAnim(sc, 60, 30, 'synth');
      const R = sk.roles(sc), jArm = R.upperarm_L;
      const tr = anim.tracks.get(jArm);
      const rnd2 = mulberry(999);
      for (let k = 0; k < 60; k++) {
        const nz = k === 30 ? 60 : (rnd2() - 0.5) * 4;
        const e = [nz, (rnd2() - 0.5) * 2, 0];
        tr.r.set(M.m32q(M.eulerToM3('XYZ', e)), k * 4);
      }
      for (let k = 40; k <= 42; k++) tr.r.set(tr.r.subarray(39 * 4, 40 * 4), k * 4);
      const det = detectIssues(sc, anim, {});
      step('detectIssues tìm được nhảy khớp (spike 60° frame 30)', det.counts.jumps >= 1,
        (det.counts.jumps || 0) + ' lỗi nhảy');
      step('detectIssues tìm được frame đông cứng (40–42)', det.counts.missingFrames >= 1,
        (det.counts.missingFrames || 0) + ' đoạn đông cứng');
      const filled = slerpFillGaps(sc, anim, {});
      const det2 = detectMissingFrames(sc, filled.anim, {});
      step('slerpFillGaps lấp frame đông cứng', filled.filledFrames >= 2 && det2.count === 0,
        'lấp ' + filled.filledFrames + ' frame; đông cứng còn ' + det2.count);
      const sm = smoothFilter(sc, anim, 'kalman', {});
      step('Kalman clip giảm jitter', sm.after.meanDegPerFrame <= sm.before.meanDegPerFrame,
        'jitter trung bình ' + sm.before.meanDegPerFrame + ' → ' + sm.after.meanDegPerFrame + ' °/frame');
      const sg2 = smoothFilter(sc, anim, 'savitzky-golay', { window: 5, poly: 2 });
      step('Savitzky-Golay clip chạy được', sg2.ok && sg2.anim.n === 60, 'giữ ' + sg2.anim.n + ' frame');
      /* Multi-person tổng hợp: 2 actor đi song song, không giao nhau. */
      const dets = [];
      for (let f = 0; f < 30; f++) dets.push({ frame: f, persons: [
        { centroid: [0.3 + f * 0.01, 1.0, 0] }, { centroid: [-0.4 - f * 0.01, 1.0, 0.5] }] });
      const tk = trackActors(dets, {});
      step('trackActors giữ 2 ID qua 30 frame (dữ liệu tổng hợp)', tk.count === 2 && tk.actors.every(a => a.frames.length === 30),
        tk.count + ' actor × ' + (tk.actors[0] ? tk.actors[0].frames.length : 0) + ' frame');
      step('interactionReport ghi rõ "chưa có"', interactionReport().available === false, 'available=false');
      const al = alignSkeletons(sc, sc, {});
      step('alignSkeletons cùng rig → tỉ lệ 1, góc nhìn 0°', Math.abs(al.legRatio - 1) < 1e-9 && al.frontAngleDeg === 0,
        'legRatio ' + al.legRatio + ', frontAngle ' + al.frontAngleDeg + '°');
    } catch (e) {
      step('selfCheck chạy hết không ném lỗi', false, e.message, (e.stack || '').split('\n')[1] || '');
    }
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { VERSION, DEFAULTS, ROM_DEG, mmPerUnit, cloneAnim, sampleFrames,
    kalman1D, oneEuro1D, savGolCoeffs, savitzkyGolay1D,
    eulerTrack, writeEulerTrack, filterAnim,
    detectIssues, detectMissingJoints, detectBadJointPositions, detectJumps, detectFlips,
    detectBadBoneRotation, detectFoot, detectRootMotion, detectOrientation,
    detectMissingFrames, detectOcclusion, measureJitter, footSeries,
    fixFlips, slerpFillGaps, smoothFilter, groundProject, ikCorrectFeet,
    removeFootSlide, cleanupPipeline,
    alignSkeletons, buildBoneMap, measureDeltaFidelity, retargetDeltaFromRest,
    ikfkCorrect, retargetPipeline, previewRetarget,
    trackActors, separateActors, actorClip, syncTimeline, exportActorsMulti, interactionReport,
    selfCheck,
    INTEGRATION: { panel: 'p-mocapedit', tabLabel: '🧹 Mocap Cleanup & Multi-Person',
      loaderEntry: { file: 'src/137_mocapedit.js', key: 'MOCAPEDIT', uiFile: 'src/138_ui_mocapedit.js' },
      mount: 'MOCAPEDIT_UI.mount(containerEl, {sc, anim}) — xem 138_ui_mocapedit.js' } };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MOCAPEDIT = MOCAPEDIT;
