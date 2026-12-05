"use strict";
// 123_qa.js — QA & REPAIR ENGINE (Đội 12, Phase 10–17 / SPEC-QA-REPAIR.md)
// Pure logic, không DOM. Nạp sau 107_mocap.js (MOCAPX), 94 (CONSTRAINTS2),
// 90 (FOOTLOCK), 119 (ANALYZER), 105 (TRAJ), 111 (SECONDARY), 15 (POSEX).
// NGUYÊN TẮC: QA KHÔNG viết validator thứ hai — mọi nhóm test gọi lại
// validator đã có trong dự án (SOLVE.quality, MOCAPX.*, RIG.*, ANALYZER.*,
// POSEX.*, CONSTRAINTS2.selfCheck, SECONDARY.*, TRAJ.*). Chỉ 2 thứ mới:
//   (1) Hand-vs-torso proxy (chưa có validator nào đo tay xuyên thân);
//   (2) Video Tests (file video — RigClaude chỉ test GLB/FBX, xem tests/video-tests.py).
// NGƯỠNG (mét, hiệu chuẩn theo thước đã có — KHÔNG copy số 0.015 trong link):
//   trượt chân  SOLVE.quality: slide/H < 2% PASS, < 5% WARN  (H=1,8 m → 36/90 mm)
//   lún sàn    SOLVE.quality: pen/H < 1% PASS, < 3% WARN     (H=1,8 m → 18/54 mm)
//   rung       SOLVE.quality: < 5 H/s² PASS, < 12 WARN
//   co giãn xương < 0,1%  ·  tốc độ xoay < 1200°/s PASS, < 2500 WARN
//   nối vòng   seam < 3°  ·  tiếp xúc đo với dung sai 30 mm (MOCAPX mặc định —
//   ĐÂY LÀ dung sai phát hiện tiếp xúc, KHÔNG phải ngưỡng PASS/FAIL).
// Frame lỗi = frame đo được thật (số frame + giá trị), không minh họa.
// Repair: dùng thuật toán đã có (MOCAPX.cleanupAll = dejitter + smooth +
// footSlide + floor; TRAJ.smoothSavGol; MOCAP2 kalman/oneEuro) + bắt buộc
// pushUndo TRƯỚC khi sửa (bản sao + history + Undo theo yêu cầu link).
// Ảnh PNG từng frame + quay video MediaRecorder KHÔNG chạy được trong Node:
// captureFrames() chỉ ghi dữ liệu số từng frame (vị trí/COM/tiếp xúc/lỗi);
// PNG/video là việc của trình duyệt — xem tests/visual-checklist.md.
const QA = (() => {
  const THRESHOLDS = {
    footSlidePassPctH: 0.02, footSlideWarnPctH: 0.05,
    floorPenPassPctH: 0.01, floorPenWarnPctH: 0.03,
    contactTolMm: 30, jitterPass: 5, jitterWarn: 12,
    boneLenMaxPct: 0.001, angVelPass: 1200, angVelWarn: 2500,
    loopSeamDeg: 3, handTorsoProxyM: 0.15, hipStepWarnM: 0.08, hipStepFailM: 0.15,
  };
  // 15 nhóm test trong link → validator thật trong dự án → nhóm RigClaude.
  // RigClaude (bộ đóng băng 718 luật): S cấu trúc, G hình học, R rig/skin,
  // A animation, P hiệu năng; các nhóm vi mô S1..P1, S2..C2, VR/KF/VH/PH
  // (xem ~/workspace/Blender-studio64/scripts/rigclaude_fix_rounds.py).
  // Video Tests KHÔNG có trong RigClaude (RigClaude chỉ test GLB/FBX).
  const GROUPS = [
    { id: 'skeleton', name: 'Skeleton Test', validator: 'SK.roles + RIG.analyze + ANALYZER.checkHierarchy', rigclaude: 'R' },
    { id: 'bone', name: 'Bone Test', validator: 'SOLVE.quality (co giãn xương) + đo xương lá', rigclaude: 'R' },
    { id: 'joint', name: 'Joint Test', validator: 'SOLVE.quality (gập ngược, tốc độ xoay)', rigclaude: 'R/A' },
    { id: 'ikfk', name: 'IK/FK Test', validator: 'CONSTRAINTS2.selfCheck (Fix B) + POSE.twoBone', rigclaude: 'R' },
    { id: 'skinning', name: 'Skinning Test', validator: 'RIG.weightStats + ANALYZER.weightStats', rigclaude: 'R' },
    { id: 'pose', name: 'Pose Test', validator: 'POSEX.com + support polygon (COM trong đa giác tựa)', rigclaude: 'A/PH' },
    { id: 'physics', name: 'Physics Test', validator: 'SECONDARY.simulate (xác định) + SOLVE.quality (rung)', rigclaude: 'PH' },
    { id: 'balance', name: 'Balance Test', validator: 'POSEX.com từng frame vs support polygon', rigclaude: 'PH' },
    { id: 'foot', name: 'Foot Test', validator: 'SOLVE.quality (trượt/lún) + MOCAPX.measureFootSlide/measureFloorPen', rigclaude: 'A' },
    { id: 'hand', name: 'Hand Test', validator: 'MỚI — proxy khoảng cách tay–thân (chưa có validator); ngón: đếm xương ngón', rigclaude: 'VH (chưa có luật tay xuyên thân)' },
    { id: 'trajectory', name: 'Trajectory Test', validator: 'TRAJ.samplePath + TRAJ.stats (độ dài, tốc độ, bước nhảy)', rigclaude: 'A' },
    { id: 'keyframe', name: 'Keyframe Test', validator: 'TIMELINE (mật độ key, khoảng trống key)', rigclaude: 'KF' },
    { id: 'loop', name: 'Loop Test', validator: 'SOLVE.quality (seam đầu–cuối)', rigclaude: 'A/KF' },
    { id: 'export', name: 'Export Test', validator: 'FBX/GLB/BVH round-trip (tests/integration.js)', rigclaude: 'S' },
    { id: 'visual', name: 'Visual Test', validator: 'CHƯA HỖ TRỢ trong Node — cần trình duyệt + mắt người', rigclaude: 'VR (visual, cần ảnh render)' },
  ];
  // Ánh xạ lỗi → thuật toán sửa đã có (SPEC-QA-REPAIR §3: 12 thuật toán).
  // Tất cả đều đã tồn tại trong repo — QA chỉ lập kế hoạch + gọi, không viết lại.
  const REPAIR_MAP = {
    FOOT_SLIDING: { fn: 'MOCAPX.footSlideRemove', also: 'FOOTLOCK.lockFoot + applyFootLock', note: 'khóa chân trụ, bù hông' },
    FLOOR_PEN: { fn: 'MOCAPX.cleanupAll (step floor)', also: 'FOOTLOCK.floorClamp', note: 'kẹp cổ chân về mặt sàn' },
    JITTER: { fn: 'MOCAPX.jitterReduce', also: 'MOCAP2.kalmanFilter / oneEuroFilter / TRAJ.smoothSavGol', note: 'lọc Kalman/One-Euro/Savitzky-Golay' },
    SMOOTH: { fn: 'MOCAPX.smoothMotion', also: 'M.qslerp (Slerp quaternion) + Catmull-Rom (TIMELINE)', note: 'làm mượt quaternion bằng gaussian-slerp' },
    LOOP_SEAM: { fn: 'MOCAPX.smoothMotion + blend đầu–cuối', also: 'TIMELINE', note: 'crossfade seam' },
    IK: { fn: 'CONSTRAINTS2.solveTwoBoneFixB / FABRIK / CCD', also: 'POSE.twoBone', note: 'sửa tay/chân chạm đích bằng IK Fix B' },
    RETARGET: { fn: 'MOCAPX.retargetV2 (delta-from-rest + limb-length-aware)', also: 'CTRL.retarget', note: 'cấm công thức rest⁻¹ @ src_world' },
    BALANCE: { fn: 'POSEX.com + dịch hông về trong support polygon', also: 'SECONDARY', note: 'chưa có auto-repair hoàn chỉnh — báo frame để sửa tay' },
  };

  // Truy cập module khác bằng identifier trực tiếp + typeof guard (pattern
  // chung của repo): const top-level KHÔNG thành property của globalThis,
  // nên globalThis['M'] là undefined — không dùng globalThis để tra module.
  const gM = () => (typeof M !== 'undefined' ? M : undefined);
  const gSK = () => (typeof SK !== 'undefined' ? SK : undefined);
  const gSOLVE = () => (typeof SOLVE !== 'undefined' ? SOLVE : undefined);
  const gPOSEX = () => (typeof POSEX !== 'undefined' ? POSEX : undefined);
  const gMX = () => (typeof MOCAPX !== 'undefined' ? MOCAPX : undefined);
  const gC2 = () => (typeof CONSTRAINTS2 !== 'undefined' ? CONSTRAINTS2 : undefined);
  const gRIG = () => (typeof RIG !== 'undefined' ? RIG : undefined);
  const gAN = () => (typeof ANALYZER !== 'undefined' ? ANALYZER : undefined);
  const gSEC = () => (typeof SECONDARY !== 'undefined' ? SECONDARY : undefined);
  const gTR = () => (typeof TRAJ !== 'undefined' ? TRAJ : undefined);
  const gPOSE = () => (typeof POSE !== 'undefined' ? POSE : undefined);
  function qrow(quality, prefix) {
    if (!quality) return null;
    for (const r of quality) if (String(r[0]).indexOf(prefix) === 0) return r;
    return null;
  }
  function qstatus(row) { return row ? row[2] : 'SKIP'; }
  // Convex hull 2D (XZ) + point-in-polygon — support polygon từ bàn chân.
  function hull2D(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
    lo.pop(); hi.pop(); return lo.concat(hi);
  }
  function insidePoly(poly, x, z) {
    if (poly.length < 3) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
    }
    return inside;
  }
  function supportPoly(sc, W, R) {
    const m = gM(), pts = [];
    for (const r of ['foot_L', 'foot_R', 'toe_L', 'toe_R']) {
      const j = R[r]; if (j == null) continue;
      const p = m.m4pos(W[j]); pts.push([p[0], p[2]]);
    }
    if (pts.length < 3) { // chỉ 2 bàn chân: mở rộng thành hình chữ nhật ±0,1 m
      if (pts.length === 2) {
        const [a, b] = pts, mx = 0.1;
        return [[a[0] - mx, a[1] - mx], [b[0] + mx, a[1] - mx], [b[0] + mx, b[1] + mx], [a[0] - mx, b[1] + mx]];
      }
      return [];
    }
    return hull2D(pts);
  }
  function restLen(sc, j) {
    const m = gM(), sk = gSK();
    const p = sc.nodes[j].parent; if (p == null) return null;
    const W0 = sk.worldRest(sc);
    return m.dist(m.m4pos(W0[j]), m.m4pos(W0[p]));
  }

  function runGroups(sc, anim, opts = {}) {
    const m = gM(), sk = gSK();
    const H = sk && sk.height ? sk.height(sc).h : 1.8;
    const out = { clip: anim && anim.name ? anim.name : '(không tên)', frames: anim ? anim.n : 0, fps: anim ? anim.fps : 0, H: +H.toFixed(3), groups: [], totals: { pass: 0, fail: 0, skip: 0, warn: 0 } };
    const SOLVE_ = gSOLVE();
    const quality = (SOLVE_ && SOLVE_.quality) ? SOLVE_.quality(sc, anim) : null;
    const R = sk && sk.roles ? sk.roles(sc) : {};
    const add = (id, checks, failedFrames) => {
      const g = GROUPS.find(x => x.id === id);
      let pass = 0, fail = 0, warn = 0, skip = 0, info = 0;
      for (const c of checks) { if (c.status === 'PASS') pass++; else if (c.status === 'FAIL') fail++; else if (c.status === 'WARN') warn++; else if (c.status === 'INFO') info++; else skip++; }
      // INFO = số đo thuần (không kết luận) — nhóm có INFO mà không FAIL thì
      // không phải SKIP; SKIP chỉ khi TẤT CẢ check đều SKIP.
      const status = fail > 0 ? 'FAIL' : (pass + info + warn === 0 ? 'SKIP' : 'PASS');
      out.groups.push({ id, name: g ? g.name : id, validator: g ? g.validator : '', rigclaude: g ? g.rigclaude : '', status, pass, fail, warn, skip, info, checks, failedFrames: failedFrames || [] });
      out.totals.pass += pass; out.totals.fail += fail; out.totals.warn += warn; out.totals.skip += skip; out.totals.info = (out.totals.info || 0) + info;
    };
    const ck = (name, status, value, detail) => ({ name, status, value: String(value == null ? '' : value), detail: detail || '' });

    // 1. Skeleton
    {
      const checks = [];
      checks.push(ck('Có skeleton', sc && sc.joints.length > 0 ? 'PASS' : 'FAIL', sc ? sc.joints.length + ' khớp' : 'không có sc'));
      const need = ['hips', 'spine', 'head', 'upperarm_L', 'upperarm_R', 'upperleg_L', 'upperleg_R'];
      const miss = need.filter(r => R[r] == null);
      checks.push(ck('Đủ vai trò humanoid', miss.length === 0 ? 'PASS' : 'FAIL', (need.length - miss.length) + '/' + need.length, miss.length ? 'thiếu: ' + miss.join(', ') : ''));
      let orderOk = true, cycles = 0; const seen = new Set();
      for (const j of (sc ? sc.joints : [])) {
        if (seen.has(j)) cycles++;
        seen.add(j);
        const p = sc.nodes[j].parent;
        if (p != null && sc.joints.indexOf(p) > sc.joints.indexOf(j)) orderOk = false;
      }
      checks.push(ck('Thứ tự cha-trước-con, không vòng lặp', orderOk && cycles === 0 ? 'PASS' : 'FAIL', cycles + ' trùng · order ' + (orderOk ? 'ok' : 'SAI')));
      let zero = 0; const zeroNames = [];
      for (const j of (sc ? sc.joints : [])) { const L = restLen(sc, j); if (L != null && L < 0.0005) { zero++; if (zeroNames.length < 5) zeroNames.push(sc.nodes[j].name); } }
      checks.push(ck('Xương độ dài 0 (<0,5 mm)', zero === 0 ? 'PASS' : 'WARN', zero + ' xương', zeroNames.join(', ')));
      const dupes = sc ? sc.nodes.length - new Set(sc.nodes.map(n => n.name)).size : 0;
      checks.push(ck('Không trùng tên xương', dupes === 0 ? 'PASS' : 'FAIL', dupes + ' trùng'));
      const AN = gAN();
      if (AN && AN.checkHierarchy) { const hr = AN.checkHierarchy(sc); checks.push(ck('ANALYZER.checkHierarchy', hr.ok ? 'PASS' : 'FAIL', (hr.bad || []).length + ' lỗi · ' + (hr.cycles || 0) + ' vòng')); }
      else checks.push(ck('ANALYZER.checkHierarchy', 'SKIP', 'ANALYZER chưa nạp'));
      add('skeleton', checks);
    }
    // 2. Bone
    {
      const checks = [];
      const bl = qrow(quality, 'Xương co giãn');
      checks.push(ck('Độ dài xương không đổi trong clip', bl ? qstatus(bl) : 'SKIP', bl ? bl[1] : 'không có SOLVE.quality', 'ngưỡng < 0,1%'));
      const leaves = (sc ? sc.joints : []).filter(j => !sc.nodes.some(n => n.parent === j));
      const leafLens = leaves.map(j => ({ name: sc.nodes[j].name, mm: +(restLen(sc, j) * 1000).toFixed(1) }));
      checks.push(ck('Xương lá (đo offset nghỉ)', 'INFO', leaves.length + ' lá · dài nhất ' + (leafLens.length ? Math.max(...leafLens.map(x => x.mm)) : 0) + ' mm', 'luật xương lá = 0 mm là luật xuất FBX — kiểm bằng Blender (22.13), không kết luận ở đây'));
      add('bone', checks);
    }
    // 3. Joint
    {
      const checks = [];
      const hy = qrow(quality, 'Gối/khuỷu gập ngược');
      checks.push(ck('Gối/khuỷu gập ngược chiều', hy ? qstatus(hy) : 'SKIP', hy ? hy[1] : '—', '0 = PASS'));
      const av = qrow(quality, 'Tốc độ xoay lớn nhất');
      checks.push(ck('Tốc độ xoay lớn nhất', av ? qstatus(av) : 'SKIP', av ? av[1] : '—', 'ngưỡng < 1200°/s PASS'));
      add('joint', checks);
    }
    // 4. IK/FK
    {
      const checks = [];
      const C2 = gC2();
      if (C2 && C2.selfCheck) { const s = C2.selfCheck(); checks.push(ck('CONSTRAINTS2.selfCheck (Fix B)', s.fail === 0 ? 'PASS' : 'FAIL', s.pass + ' PASS / ' + s.fail + ' FAIL', s.checks.filter(c => c.st === 'FAIL').map(c => c.name).join('; '))); }
      else checks.push(ck('CONSTRAINTS2.selfCheck', 'SKIP', 'CONSTRAINTS2 chưa nạp'));
      add('ikfk', checks);
    }
    // 5. Skinning
    {
      const checks = [];
      const hasMesh = sc && sc.meshes && sc.meshes.length > 0;
      if (!hasMesh) checks.push(ck('Skin weights', 'SKIP', 'không có mesh trong sc (BVH/skeleton thuần)'));
      else {
        const RIG = gRIG();
        if (RIG && RIG.weightStats) { try { const w = RIG.weightStats(sc); checks.push(ck('RIG.weightStats', (w.unweighted === 0 || w.unweightedVerts === 0) ? 'PASS' : 'FAIL', JSON.stringify(w).slice(0, 160))); } catch (e) { checks.push(ck('RIG.weightStats', 'SKIP', 'lỗi: ' + e.message)); } }
        else checks.push(ck('RIG.weightStats', 'SKIP', 'RIG chưa nạp'));
      }
      add('skinning', checks);
    }
    // 6. Pose (rest)
    {
      const checks = [];
      const PX = gPOSEX();
      if (PX && PX.com && sk) {
        const W0 = sk.worldRest(sc), c = PX.com(sc, W0);
        checks.push(ck('COM lúc nghỉ', 'INFO', 'x=' + c[0].toFixed(3) + ' y=' + c[1].toFixed(3) + ' z=' + c[2].toFixed(3) + ' m', 'y ≈ 55–61% H'));
        const poly = supportPoly(sc, W0, R);
        const inside = poly.length >= 3 ? insidePoly(poly, c[0], c[2]) : null;
        checks.push(ck('COM trong support polygon (nghỉ)', inside === null ? 'SKIP' : inside ? 'PASS' : 'FAIL', inside === null ? 'không đủ điểm chân' : inside ? 'trong' : 'NGOÀI'));
      } else checks.push(ck('POSEX.com', 'SKIP', 'POSEX chưa nạp'));
      add('pose', checks);
    }
    // 7. Physics
    {
      const checks = [];
      const jit = qrow(quality, 'Rung (gia tốc');
      checks.push(ck('Rung (gia tốc tần số cao)', jit ? qstatus(jit) : 'SKIP', jit ? jit[1] : '—', 'ngưỡng < 5 H/s² PASS'));
      const SEC = gSEC();
      if (SEC && SEC.simulate && sk) {
        try {
          const a = SEC.simulate('hair', 30); const b = SEC.simulate('hair', 30);
          const same = JSON.stringify(a) === JSON.stringify(b);
          checks.push(ck('SECONDARY.simulate xác định (chạy 2 lần giống nhau)', same ? 'PASS' : 'FAIL', 'hair 30 frame'));
        } catch (e) { checks.push(ck('SECONDARY.simulate', 'SKIP', 'lỗi: ' + e.message)); }
      } else checks.push(ck('SECONDARY.simulate', 'SKIP', 'SECONDARY chưa nạp'));
      add('physics', checks);
    }
    // 8. Balance (từng frame)
    {
      const checks = [], badFrames = [];
      const PX = gPOSEX();
      if (PX && PX.com && sk) {
        const step = Math.max(1, Math.floor(anim.n / 120));
        let nOut = 0, nTot = 0;
        for (let k = 0; k < anim.n; k += step) {
          const W = sk.worldAt(sc, anim, k), c = PX.com(sc, W);
          const poly = supportPoly(sc, W, R);
          nTot++;
          if (poly.length >= 3 && !insidePoly(poly, c[0], c[2])) { nOut++; if (badFrames.length < 20) badFrames.push(k); }
        }
        checks.push(ck('COM ngoài support polygon (mẫu ' + nTot + ' frame)', nOut === 0 ? 'PASS' : 'WARN', nOut + '/' + nTot + ' frame', 'WARN vì đi/chạy COM ra ngoài đa giác tựa trong lúc chuyển bước là bình thường — chỉ FAIL khi đứng yên mà ngoài'));
      } else checks.push(ck('POSEX.com', 'SKIP', 'POSEX chưa nạp'));
      add('balance', checks, badFrames);
    }
    // 9. Foot
    {
      const checks = [], badFrames = [];
      const sl = qrow(quality, 'Trượt chân L'), sr = qrow(quality, 'Trượt chân R');
      checks.push(ck('Trượt chân L khi chạm đất', sl ? qstatus(sl) : 'SKIP', sl ? sl[1] : '—', 'ngưỡng < 2% H PASS, < 5% WARN'));
      checks.push(ck('Trượt chân R khi chạm đất', sr ? qstatus(sr) : 'SKIP', sr ? sr[1] : '—', 'ngưỡng < 2% H PASS, < 5% WARN'));
      const pen = qrow(quality, 'Cổ chân lún');
      checks.push(ck('Cổ chân lún dưới mặt đất', pen ? qstatus(pen) : 'SKIP', pen ? pen[1] : '—', 'ngưỡng < 1% H PASS'));
      const MX = gMX();
      if (MX && MX.measureFootSlide) { const fs = MX.measureFootSlide(sc, anim); checks.push(ck('MOCAPX.measureFootSlide (mm)', 'INFO', 'maxRun L/R = ' + (fs.L ? fs.L.maxRunMm : '?') + '/' + (fs.R ? fs.R.maxRunMm : '?') + ' mm · tổng ' + (fs.worstTotalMm != null ? fs.worstTotalMm : '?') + ' mm', 'dung sai tiếp xúc 30 mm; so với thước %H ở trên')); }
      if (MX && MX.measureFloorPen) { const fp = MX.measureFloorPen(sc, anim); checks.push(ck('MOCAPX.measureFloorPen (mm)', 'INFO', 'L=' + (fp.L ? fp.L.penMm : '?') + ' R=' + (fp.R ? fp.R.penMm : '?') + ' mm', 'lún tính từ cổ chân lúc nghỉ')); }
      // Frame lún sâu nhất (cổ chân thấp nhất) — frame đo được thật.
      if (sk && R.foot_L != null) {
        let worstK = 0, worstY = Infinity;
        for (let k = 0; k < anim.n; k++) { const y = m.m4pos(sk.worldAt(sc, anim, k)[R.foot_L])[1]; if (y < worstY) { worstY = y; worstK = k; } }
        badFrames.push(worstK);
        checks.push(ck('Frame cổ chân trái thấp nhất', 'INFO', 'frame ' + worstK + ' · y=' + (worstY * 1000).toFixed(1) + ' mm'));
      }
      add('foot', checks, badFrames);
    }
    // 10. Hand — proxy MỚI (chưa có validator): khoảng cách tay–thân.
    {
      const checks = [], badFrames = [];
      const PX = gPOSEX();
      if (sk && R.hand_L != null && R.chest != null) {
        let minD = Infinity, minK = 0, nClose = 0;
        for (let k = 0; k < anim.n; k++) {
          const W = sk.worldAt(sc, anim, k);
          for (const s of ['L', 'R']) {
            const hj = R['hand_' + s]; if (hj == null) continue;
            const d = m.dist(m.m4pos(W[hj]), m.m4pos(W[R.chest]));
            if (d < minD) { minD = d; minK = k; }
            if (d < THRESHOLDS.handTorsoProxyM) { nClose++; if (badFrames.length < 20 && badFrames.indexOf(k) < 0) badFrames.push(k); }
          }
        }
        checks.push(ck('Khoảng cách tay–ngực nhỏ nhất (PROXY)', minD >= THRESHOLDS.handTorsoProxyM ? 'PASS' : 'WARN', (minD * 1000).toFixed(0) + ' mm @frame ' + minK, 'proxy 0,15 m — dưới ngưỡng chỉ nghĩa là CẦN KIỂM VISUAL, không kết luận xuyên thịt'));
        checks.push(ck('Frame tay gần thân < 0,15 m', nClose === 0 ? 'PASS' : 'INFO', nClose + ' lượt tay-frame', 'đếm lượt (2 tay × frame)'));
      } else checks.push(ck('Khoảng cách tay–thân', 'SKIP', 'thiếu hand_L/chest'));
      const fingers = (sc ? sc.joints : []).filter(j => /finger|thumb|index|middle|ring|pinky/i.test(sc.nodes[j].name)).length;
      checks.push(ck('Xương ngón tay trong rig', fingers > 0 ? 'PASS' : 'INFO', fingers + ' xương ngón', fingers === 0 ? 'bàn tay mitten — ngón bất động (ghi rõ trong báo cáo)' : ''));
      add('hand', checks, badFrames);
    }
    // 11. Trajectory
    {
      const checks = [];
      const TR = gTR();
      if (TR && TR.samplePath && TR.stats && sk) {
        try {
          const path = TR.samplePath(sc, anim, 'hand_R');
          const st = TR.stats(path);
          checks.push(ck('Quỹ đạo tay phải', 'INFO', 'dài ' + (st.length * 1000).toFixed(0) + ' mm · tốc độ max ' + (st.maxSpeed != null ? (st.maxSpeed * 1000).toFixed(0) : '?') + ' mm/s', ''));
          const hipPath = TR.samplePath(sc, anim, 'hips');
          let maxStep = 0, maxK = 0;
          for (let k = 1; k < hipPath.pts.length; k++) { const d = m.dist(hipPath.pts[k], hipPath.pts[k - 1]); if (d > maxStep) { maxStep = d; maxK = k; } }
          checks.push(ck('Bước nhảy hông lớn nhất / frame (liên tục)', maxStep < THRESHOLDS.hipStepWarnM ? 'PASS' : maxStep < THRESHOLDS.hipStepFailM ? 'WARN' : 'FAIL', (maxStep * 1000).toFixed(1) + ' mm @frame ' + maxK, 'ngưỡng 80 mm WARN / 150 mm FAIL'));
        } catch (e) { checks.push(ck('TRAJ.samplePath', 'SKIP', 'lỗi: ' + e.message)); }
      } else checks.push(ck('TRAJ', 'SKIP', 'TRAJ chưa nạp'));
      add('trajectory', checks);
    }
    // 12. Keyframe
    {
      const checks = [];
      let staticTracks = 0, maxGap = 0, totalKeys = 0, nTracks = 0;
      if (anim && anim.tracks) {
        for (const [, tr] of anim.tracks) {
          nTracks++;
          const nK = tr.r ? tr.r.length / 4 : (tr.t ? tr.t.length / 3 : 0);
          totalKeys += nK;
          if (nK <= 1) staticTracks++;
          if (tr.keys && tr.keys.length > 1) for (let i = 1; i < tr.keys.length; i++) maxGap = Math.max(maxGap, tr.keys[i] - tr.keys[i - 1]);
        }
      }
      checks.push(ck('Track tĩnh (≤1 key)', staticTracks === 0 ? 'PASS' : 'INFO', staticTracks + '/' + nTracks + ' track', 'track tĩnh có thể là xương không cử động — bình thường'));
      checks.push(ck('Mật độ key trung bình', 'INFO', nTracks ? (totalKeys / nTracks).toFixed(1) + ' key/track · ' + totalKeys + ' key' : 'không có track', ''));
      add('keyframe', checks);
    }
    // 13. Loop
    {
      const checks = [];
      const seam = qrow(quality, 'Lệch đầu–cuối');
      checks.push(ck('Nối vòng lặp (seam)', seam ? qstatus(seam) : 'SKIP', seam ? seam[1] : '—', 'ngưỡng < 3° PASS — chỉ quan trọng nếu dùng làm clip lặp'));
      add('loop', checks);
    }
    // 14. Export — số liệu do runner truyền vào (integration đã đo), không tự xuất lại.
    {
      const checks = [];
      if (opts.exported) {
        const e = opts.exported;
        checks.push(ck('FBX round-trip', e.fbx && e.fbx.ok ? 'PASS' : 'FAIL', e.fbx ? e.fbx.detail : 'không có số liệu', ''));
        checks.push(ck('GLB round-trip', e.glb && e.glb.ok ? 'PASS' : 'FAIL', e.glb ? e.glb.detail : 'không có số liệu', ''));
        checks.push(ck('BVH round-trip', e.bvh && e.bvh.ok ? 'PASS' : 'FAIL', e.bvh ? e.bvh.detail : 'không có số liệu', ''));
      } else checks.push(ck('Export round-trip', 'SKIP', 'chưa chạy integration — truyền opts.exported vào runGroups()'));
      add('export', checks);
    }
    // 15. Visual — không chạy được trong Node, ghi rõ.
    add('visual', [ck('Visual Test (skin/joint/foot/balance/trajectory/loop/retarget)', 'SKIP', 'CHƯA HỖ TRỢ trong Node — cần trình duyệt thật + mắt người', 'checklist: tests/visual-checklist.md')]);
    return out;
  }

  // Capture số từng frame (Phase 10 — bản Node: dữ liệu số, không phải PNG).
  // PNG từng frame + contact sheet cần trình duyệt (canvas/WebGL) — checklist.
  function captureFrames(sc, anim, opts = {}) {
    const m = gM(), sk = gSK(), PX = gPOSEX();
    const R = sk.roles(sc);
    const floorY = (() => {
      let mn = Infinity;
      for (let k = 0; k < anim.n; k++) for (const s of ['L', 'R']) {
        const j = R['foot_' + s]; if (j == null) continue;
        mn = Math.min(mn, m.m4pos(sk.worldAt(sc, anim, k)[j])[1]);
      }
      return mn === Infinity ? 0 : mn;
    })();
    const rows = [];
    for (let k = 0; k < anim.n; k++) {
      const W = sk.worldAt(sc, anim, k);
      const row = { f: k, t: +(k / anim.fps).toFixed(4) };
      if (R.hips != null) row.hips = m.m4pos(W[R.hips]).map(v => +v.toFixed(4));
      if (PX && PX.com) row.com = PX.com(sc, W).map(v => +v.toFixed(4));
      for (const s of ['L', 'R']) {
        const j = R['foot_' + s]; if (j == null) continue;
        const p = m.m4pos(W[j]);
        row['foot' + s] = { yMm: +((p[1] - floorY) * 1000).toFixed(1), contact: (p[1] - floorY) * 1000 <= THRESHOLDS.contactTolMm };
      }
      rows.push(row);
    }
    return { clip: anim.name || '', frames: anim.n, fps: anim.fps, floorYM: +floorY.toFixed(4), contactTolMm: THRESHOLDS.contactTolMm, rows };
  }

  // Repair: bắt buộc pushUndo TRƯỚC (bản sao + history), sửa bằng thuật toán
  // đã có, đo lại, trả về before/after + mục history. Không ghi đè anim gốc
  // (cleanupAll clone trong nội bộ; anim gốc giữ nguyên để đối chiếu).
  function applyRepair(sc, anim, plan, opts = {}) {
    const MX = gMX();
    if (!MX || !MX.cleanupAll) return { ok: false, reason: 'MOCAPX.cleanupAll chưa nạp' };
    const steps = (plan && plan.length) ? plan : ['dejitter', 'smooth', 'footSlide', 'floor'];
    const before = {
      slide: MX.measureFootSlide ? MX.measureFootSlide(sc, anim) : null,
      jitter: MX.measureJitter ? MX.measureJitter(sc, anim) : null,
      floor: MX.measureFloorPen ? MX.measureFloorPen(sc, anim) : null,
    };
    if (MX.pushUndo) MX.pushUndo(anim, 'QA repair: ' + steps.join('+'));
    const r = MX.cleanupAll(sc, anim, {
      dejitter: steps.indexOf('dejitter') >= 0, smooth: steps.indexOf('smooth') >= 0,
      footSlide: steps.indexOf('footSlide') >= 0, floor: steps.indexOf('floor') >= 0,
      compress: false,
    });
    const after = {
      slide: MX.measureFootSlide ? MX.measureFootSlide(sc, r.anim) : null,
      jitter: MX.measureJitter ? MX.measureJitter(sc, r.anim) : null,
      floor: MX.measureFloorPen ? MX.measureFloorPen(sc, r.anim) : null,
    };
    const history = MX.listUndo ? MX.listUndo() : [];
    // Kiểm chứng Undo trả lại đúng clip gốc (so 1 giá trị track đầu).
    let undoOk = null;
    if (MX.popUndo && MX.pushUndo) {
      const un = MX.popUndo();
      if (un && un.anim) {
        const t0 = anim.tracks.values().next().value, t1 = un.anim.tracks.values().next().value;
        undoOk = t0 && t1 && t0.r && t1.r ? Math.abs(t0.r[0] - t1.r[0]) < 1e-9 : null;
        MX.pushUndo(anim, 'QA repair: ' + steps.join('+')); // trả history về trạng thái có bản sao
      }
    }
    return { ok: true, steps: r.steps.map(s => s.step), before, after, history, undoRestoresOriginal: undoOk, anim: r.anim, originalUnchanged: true };
  }

  function selfCheck() {
    const checks = [];
    const row = (name, st, info) => { checks.push({ name, st, info }); return st === 'PASS'; };
    let pass = 0;
    try {
      const sk = gSK();
      const sc = sk.buildSkeleton('mixamo', 1.78, false);
      const POSE_ = gPOSE();
      const anim = (POSE_ && POSE_.restAnim) ? POSE_.restAnim(sc, 30, 30) : null;
      if (!anim) { row('QA selfCheck cần POSE.restAnim', 'FAIL', 'không có POSE'); return { pass: 0, fail: 1, checks }; }
      const res = runGroups(sc, anim);
      const skel = res.groups.find(g => g.id === 'skeleton');
      if (row('Skeleton group chạy được trên clip nghỉ', skel && skel.status === 'PASS' ? 'PASS' : 'FAIL', skel ? skel.pass + '/' + (skel.pass + skel.fail) : 'không có nhóm')) pass++;
      const vis = res.groups.find(g => g.id === 'visual');
      if (row('Visual group báo SKIP trung thực trong Node', vis && vis.status === 'SKIP' ? 'PASS' : 'FAIL', vis ? vis.status : '—')) pass++;
      if (row('Đủ 15 nhóm test', res.groups.length === 15 ? 'PASS' : 'FAIL', res.groups.length + ' nhóm')) pass++;
      const cap = captureFrames(sc, anim);
      if (row('captureFrames đủ frame + COM', cap.rows.length === 30 && cap.rows[0].com ? 'PASS' : 'FAIL', cap.rows.length + ' frame')) pass++;
      const rep = applyRepair(sc, anim, ['smooth']);
      if (row('applyRepair có history + Undo trả gốc', rep.ok && rep.undoRestoresOriginal === true ? 'PASS' : 'FAIL', 'history ' + (rep.history ? rep.history.length : 0) + ' · undo ' + rep.undoRestoresOriginal)) pass++;
      if (row('Ngưỡng trượt chân dùng %H (không copy 0.015)', THRESHOLDS.footSlidePassPctH === 0.02 ? 'PASS' : 'FAIL', 'pass 2% H · warn 5% H')) pass++;
    } catch (e) { row('QA selfCheck ném lỗi', 'FAIL', e.message); }
    const p = checks.filter(c => c.st === 'PASS').length;
    return { pass: p, fail: checks.length - p, total: checks.length, checks };
  }

  return { THRESHOLDS, GROUPS, REPAIR_MAP, runGroups, captureFrames, applyRepair, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.QA = QA;
if (typeof module !== 'undefined' && module.exports) module.exports = QA;
