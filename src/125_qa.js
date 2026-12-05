"use strict";
/* ===================================================================================
   125_qa.js — AUTOMATED ANIMATION QA & REPAIR, Phase 10–17 (Đội 8, v1)
   Frame Capture (10) → Python Test Engine (11, qua RigClaude 730 luật — xem
   VIDMOCAPX.pyodideSpec + bản mirror JS ở đây) → Frame Debugger (12) →
   Error Detection (13) → Auto Repair (14) → Retest (15) → Video Recorder (16) →
   QA Dashboard (17) + Export Reports (HTML/JSON/CSV thật qua EXPORTX; PDF/MP4 CHƯA CÓ).

   LÀM THẬT / GHI RÕ:
   · Số test Passed/Failed là kết quả chạy thật (mirror JS trong Node; Python thật qua
     Pyodide/CPython — xem pyodideSpec). Số 126/8/134 trong link share chỉ là minh họa
     giao diện — cấm báo thành kết quả thật.
   · Ngưỡng đo dùng mét nhất quán; trượt chân 15 mm (không copy mù 0,015); hiệu chuẩn
     theo thước sẵn có (sole mesh-level, gated flesh).
   · Mọi sửa KHÔNG ghi đè animation gốc: làm trên bản sao + lịch sử + Undo.
   · Visual Test cần render viewport trong trình duyệt → trong Node ghi CHƯA CÓ.
   · Local Python Service (HTTP localhost + WebSocket) chỉ là phương án desktop sau này.
   =================================================================================== */
const QAX = (() => {
  const VERSION = '1.0-qax-1';
  /* Tra cứu module khác: const top-level chỉ sống trong global LEXICAL scope —
     globalThis[n]/window[n] KHÔNG thấy chúng (bug has() cũ của 107, đã sửa bằng
     typeof từng tên; xem MOCAP-EXPORT-REPORT.md §Xác nhận bug has()). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'BVH': return typeof BVH !== 'undefined' ? BVH : undefined;
    case 'FBX': return typeof FBX !== 'undefined' ? FBX : undefined;
    case 'GLTF': return typeof GLTF !== 'undefined' ? GLTF : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'SOLVE': return typeof SOLVE !== 'undefined' ? SOLVE : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'CTRL': return typeof CTRL !== 'undefined' ? CTRL : undefined;
    case 'RIG': return typeof RIG !== 'undefined' ? RIG : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'EXPORTX': return typeof EXPORTX !== 'undefined' ? EXPORTX : undefined;
    case 'VIDMOCAPX': return typeof VIDMOCAPX !== 'undefined' ? VIDMOCAPX : undefined;
    case 'QAX': return typeof QAX !== 'undefined' ? QAX : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('QAX cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const gM = () => need(has('M'), 'M (01_math.js)');
  const gSK = () => need(has('SK'), 'SK (02_skel.js)');
  const gX = () => need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r2d = x => x * 180 / Math.PI;

  /* ================= NHÓM RIGCLAUDE (730 luật, 43 nhóm) ================= */
  /* Sao từ ~/workspace/Blender-studio64/scripts/rigclaude_test.py (GROUP_TITLES +
     GROUP_WEIGHTS) — chỉ để map, không chạy lại Python ở đây. */
  const RIGCLAUDE_GROUPS = {
    S: ['Cấu trúc glTF', 0.09], G: ['Hình học', 0.09], R: ['Rig/skin', 0.09],
    A: ['Animation', 0.10], P: ['Hiệu năng', 0.04], T: ['Vết rách/khe hở (raycast)', 0.05],
    H: ['Tay/chân', 0.05], F: ['FBX', 0.08], X: ['Auto Test Pro Gen', 0.05],
    L: ['Chân (gối/cổ chân/bàn chân)', 0.05], W: ['Dáng đi/chuyển động', 0.04],
    D: ['Biến dạng chi dưới', 0.04], M: ['Tay (cổ tay/khuỷu/vai)', 0.05],
    V: ['Interpolation/giật', 0.03], C: ['Chuyển clip (pop)', 0.03],
    U: ['Position/đơn vị', 0.06], Q: ['Secondary motion', 0.04],
    K: ['Retarget readiness', 0.04], Y: ['Tay xuyên thân khi xoay/đá', 0.02],
    Z: ['Biến dạng chân trái (L/R)', 0.02], E: ['Mesh (đỉnh/mặt/cạnh/UV)', 0.02],
    N: ['Chuyển động (tốc độ/gia tốc/jerk, nhịp, root motion)', 0.04],
    O: ['Tư thế (nghỉ trung tính, cân bằng, cong cột sống)', 0.04],
    J: ['Tải trọng (chia tải 2 chân, tải gối/hông, sốc đáp)', 0.03],
    B: ['Hoạt ảnh mở rộng (loop, Idle, clip trùng)', 0.03],
    S1: ['Cấu trúc mở rộng (ext1)', 0.01], G1: ['Hình học mở rộng (ext1)', 0.01],
    U1: ['UV mở rộng (ext1)', 0.01], R1: ['Rig mở rộng (ext1)', 0.01],
    A1: ['Animation mở rộng (ext1)', 0.01], C1: ['Tương thích engine (ext1)', 0.01],
    P1: ['Hiệu năng mở rộng (ext1)', 0.01], S2: ['Định dạng file (ext2)', 0.01],
    G2: ['Hình học (ext2)', 0.01], U2: ['Texture (ext2)', 0.01], R2: ['Rig (ext2)', 0.01],
    A2: ['Animation (ext2)', 0.01], P2: ['Hiệu năng (ext2)', 0.01],
    C2: ['Nền tảng + prop-clearance (ext2)', 0.01],
    VR: ['VRM (ext4)', 0.01], KF: ['Face / lip-sync / identity (ext5)', 0.01],
    VH: ['VRM humanoid / UniVRM (ext5)', 0.01],
    PH: ['Vật lý chuyển động (ZMP/Capture Point/năng lượng, ext7)', 0.01],
    IK: ['Control rig IK/FK (ext8)', 0.01],
  };
  /* 15 nhóm test QA (spec §2) → nhóm RigClaude đã có. Chỉ nhóm Visual là chưa có
     mirror JS (cần render viewport trong trình duyệt). */
  const QA15_MAP = [
    { group: 'Skeleton', rigclaude: ['S', 'R'], cls: 'A' },
    { group: 'Bone', rigclaude: ['S', 'R'], cls: 'A' },
    { group: 'Joint', rigclaude: ['R', 'H', 'L', 'M'], cls: 'A' },
    { group: 'IK/FK', rigclaude: ['IK', 'R'], cls: 'A' },
    { group: 'Skinning', rigclaude: ['R', 'G'], cls: 'A' },
    { group: 'Pose', rigclaude: ['O', 'A'], cls: 'B' },
    { group: 'Physics', rigclaude: ['PH', 'J'], cls: 'D' },
    { group: 'Balance', rigclaude: ['PH', 'O', 'J'], cls: 'D' },
    { group: 'Foot', rigclaude: ['L', 'W', 'Y'], cls: 'C' },
    { group: 'Hand', rigclaude: ['H', 'M', 'Y'], cls: 'C' },
    { group: 'Trajectory', rigclaude: ['N', 'W'], cls: 'B' },
    { group: 'Keyframe', rigclaude: ['V', 'A'], cls: 'B' },
    { group: 'Loop', rigclaude: ['B', 'C'], cls: 'B' },
    { group: 'Export', rigclaude: ['S2', 'F', 'P2'], cls: 'A' },
    { group: 'Visual', rigclaude: ['G', 'E'], cls: 'C' },
  ];
  /* Giới hạn xoay khớp (độ) dùng cho Joint/Pose test — theo chuẩn tay thật
     (MCP 90 / PIP 100 / DIP 80) + giới hạn chi lớn. */
  const JOINT_LIMITS = { shoulder: 170, elbow: 150, wrist: 90, hip: 130, knee: 140, ankle: 60, neck: 80, spine: 60 };
  const roleLimit = role => {
    if (/shoulder|upperarm/.test(role)) return JOINT_LIMITS.shoulder;
    if (/elbow|lowerarm/.test(role)) return JOINT_LIMITS.elbow;
    if (/wrist|hand/.test(role)) return JOINT_LIMITS.wrist;
    if (/upperleg|hip/.test(role)) return JOINT_LIMITS.hip;
    if (/knee|lowerleg/.test(role)) return JOINT_LIMITS.knee;
    if (/ankle|foot/.test(role)) return JOINT_LIMITS.ankle;
    if (/neck|head/.test(role)) return JOINT_LIMITS.neck;
    if (/spine|chest/.test(role)) return JOINT_LIMITS.spine;
    return 170;
  };

  /* ================= PHASE 11 · PYTHON TEST ENGINE (BẢN MIRROR JS) ================= */
  /* Chạy 15 nhóm test trên (sc, anim) bằng đo thật. Trả từng check kèm frame lỗi.
     Visual Test: CHƯA CÓ trong Node (cần render viewport); FBX reimport: async nên
     ghi CHƯA CHẠY ở đây, chạy trong harness/Blender. */
  function runQATests(sc, anim, opts = {}) {
    const X = gX(), m = gM(), sk = gSK();
    const out = [];
    const mk = (group, id, name, status, value, detail = '', frames = []) =>
      out.push({ group, id, name, status, value, detail, frames,
        cls: (QA15_MAP.find(g => g.group === group) || {}).cls || 'B' });
    const mpu = X.mmPerUnit(sc);
    const R = sk.roles(sc);
    const maxFrames = opts.maxFrames || 240;
    const frames = [];
    for (let k = 0; k < anim.n; k += Math.max(1, Math.floor(anim.n / maxFrames))) frames.push(k);
    if (frames[frames.length - 1] !== anim.n - 1) frames.push(anim.n - 1);

    // --- Skeleton (A) ---
    const names = sc.nodes.map(n => n.name);
    const dup = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
    mk('Skeleton', 'QA-S01', 'Missing Bone (thiếu vai trò bắt buộc)',
      (X.detectSkeleton ? X.detectSkeleton(sc).usable : true) ? 'PASS' : 'FAIL',
      X.detectSkeleton ? (X.detectSkeleton(sc).missing.join(', ') || 'đủ 15 vai trò') : 'không kiểm được');
    mk('Skeleton', 'QA-S02', 'Duplicate Bone', dup.length === 0 ? 'PASS' : 'FAIL',
      dup.length ? ('trùng: ' + dup.join(', ')) : 'không trùng tên');
    let broken = 0;
    for (const n of sc.nodes) if (n.parent != null && (n.parent < 0 || n.parent >= sc.nodes.length)) broken++;
    mk('Skeleton', 'QA-S03', 'Broken Hierarchy', broken === 0 ? 'PASS' : 'FAIL', broken + ' node cha không hợp lệ');
    let zeroLen = 0;
    for (const j of sc.joints) { const n = sc.nodes[j]; if (n.parent != null && m.len(n.t) < 0.001) zeroLen++; }
    mk('Skeleton', 'QA-S04', 'Zero-Length Bone', zeroLen === 0 ? 'PASS' : 'FAIL', zeroLen + ' xương độ dài ~0');
    let badRot = 0;
    for (const j of sc.joints) { const q = sc.nodes[j].r; if (!q || q.some(v => !isFinite(v))) badRot++; }
    mk('Skeleton', 'QA-S05', 'Invalid Bone Rotation (NaN)', badRot === 0 ? 'PASS' : 'FAIL', badRot + ' xương xoay NaN');

    // --- Bone (A) ---
    { const lens = sc.joints.filter(j => sc.nodes[j].parent != null).map(j => ({ j, len: m.len(sc.nodes[j].t) }));
      const med = lens.length ? lens.map(l => l.len).sort((a, b) => a - b)[Math.floor(lens.length / 2)] : 0;
      const out2 = lens.filter(l => med > 0 && (l.len > med * 3 || l.len < med / 3));
      mk('Bone', 'QA-B01', 'Bone Length (bất thường so với trung vị)',
        out2.length === 0 ? 'PASS' : 'WARN',
        out2.length ? out2.map(l => sc.nodes[l.j].name + ' ' + (l.len * mpu).toFixed(0) + 'mm').join(', ') : 'độ dài xương bình thường');
      const scaled = sc.nodes.filter(n => n.s && (Math.abs(n.s[0] - 1) > 0.01 || Math.abs(n.s[1] - 1) > 0.01 || Math.abs(n.s[2] - 1) > 0.01)).length;
      mk('Bone', 'QA-B02', 'Unexpected Bone Transform (scale ≠ 1)', scaled === 0 ? 'PASS' : 'WARN', scaled + ' node scale ≠ 1');
    }

    // --- Joint (A): xoay cục bộ tối đa so với nghỉ ---
    { const POSE = has('POSE');
      const bad = [];
      if (POSE) {
        for (const j of sc.joints) {
          let worst = 0, worstF = 0;
          for (const k of frames) {
            const p = POSE.sample(sc, anim, k);
            const e = r2d(m.qangle(p.r[j], sc.nodes[j].r));
            if (e > worst) { worst = e; worstF = k; }
          }
          const role = Object.keys(R).find(key => R[key] === j) || '';
          const lim = roleLimit(role);
          if (worst > lim) bad.push({ name: sc.nodes[j].name, worst: +worst.toFixed(1), lim, frame: worstF });
        }
      }
      mk('Joint', 'QA-J01', 'Extreme Joint Angles', bad.length === 0 ? 'PASS' : 'FAIL',
        bad.length ? bad.map(b => b.name + ' ' + b.worst + '° > ' + b.lim + '°').join('; ') : 'không khớp nào vượt giới hạn',
        '', bad.map(b => b.frame));
    }

    // --- IK/FK (A) ---
    { const POSE = has('POSE');
      let chains = 0, errMax = 0;
      if (POSE && POSE.chainsOf) {
        const chs = POSE.chainsOf(sc);
        chains = Object.keys(chs).length;
        for (const key of Object.keys(chs)) {
          const ch = chs[key];
          if (ch.type !== 'two') continue;
          for (const k of frames.slice(0, 12)) {
            const p = POSE.sample(sc, anim, k);
            const W = POSE.world(p);
            const end = ch.joints[ch.joints.length - 1];
            const T = m.m4pos(W[end]);
            const p2 = POSE.clone(p);
            const r = POSE.solveChain(p2, ch, T, null, {});
            const W2 = POSE.world(p2);
            errMax = Math.max(errMax, m.dist(m.m4pos(W2[end]), T) * mpu);
          }
        }
      }
      mk('IK/FK', 'QA-I01', 'IK/FK consistency (solveChain về đúng đích)',
        chains === 0 ? 'WARN' : errMax < 5 ? 'PASS' : errMax < 20 ? 'WARN' : 'FAIL',
        chains + ' chuỗi IK · sai số tối đa ' + errMax.toFixed(1) + ' mm');
    }

    // --- Skinning (A) ---
    { const mesh = (sc.meshes || [])[0];
      if (!mesh || !mesh.J || !mesh.Wt) {
        mk('Skinning', 'QA-K01', 'Skin Weights', 'WARN', 'Không có dữ liệu skin (mesh J/Wt) để kiểm — không phải FAIL.',
          'Cần mesh + vertex groups (GLB/FBX import có mesh).');
      } else {
        let zero = 0, unnorm = 0;
        const nv = mesh.J.length / 4;
        for (let v = 0; v < nv; v++) {
          let s = 0;
          for (let c = 0; c < 4; c++) s += mesh.Wt[v * 4 + c] || 0;
          if (s < 1e-6) zero++;
          else if (Math.abs(s - 1) > 0.05) unnorm++;
        }
        mk('Skinning', 'QA-K01', 'Skin Weights',
          zero === 0 && unnorm === 0 ? 'PASS' : zero > 0 ? 'FAIL' : 'WARN',
          nv + ' đỉnh · weight 0: ' + zero + ' · chưa chuẩn hoá: ' + unnorm);
      }
    }

    // --- Pose (B): góc cực đoan theo frame + cong cột sống ---
    { const POSE = has('POSE');
      let worstSpine = 0, worstF = 0;
      if (POSE && R.spine != null && R.head != null) {
        for (const k of frames) {
          const p = POSE.sample(sc, anim, k);
          const e = POSE.localEuler(p, R.spine);
          const bend = Math.hypot(e[0], e[2]);
          if (bend > worstSpine) { worstSpine = bend; worstF = k; }
        }
      }
      mk('Pose', 'QA-P01', 'Unnatural Pose (cong cột sống quá mức)',
        worstSpine < 45 ? 'PASS' : worstSpine < 70 ? 'WARN' : 'FAIL',
        'cong tối đa ' + worstSpine.toFixed(1) + '°', '', worstSpine >= 45 ? [worstF] : []);
    }

    // --- Physics + Balance (D): COM trong đa giác đỡ + lún/nổi ---
    const slide = X.measureFootSlide(sc, anim, {});
    const pen = X.measureFloorPen(sc, anim);
    const maxPen = Math.max(pen.L.ok ? pen.L.penMm : 0, pen.R.ok ? pen.R.penMm : 0);
    { let unstable = 0, worstF = 0, worstD = 0;
      for (const k of frames) {
        const W = sk.worldAt(sc, anim, k);
        const comParts = [R.hips, R.chest, R.head].filter(j => j != null).map(j => m.m4pos(W[j]));
        if (comParts.length < 2 || R.foot_L == null || R.foot_R == null) break;
        const com = [0, 2].map(c => comParts.reduce((a, p) => a + p[c], 0) / comParts.length);
        const fl = m.m4pos(W[R.foot_L]), fr = m.m4pos(W[R.foot_R]);
        const minX = Math.min(fl[0], fr[0]) - 0.08 * mpu / 1000, maxX = Math.max(fl[0], fr[0]) + 0.08 * mpu / 1000;
        const minZ = Math.min(fl[2], fr[2]) - 0.08 * mpu / 1000, maxZ = Math.max(fl[2], fr[2]) + 0.08 * mpu / 1000;
        const dx = com[0] < minX ? minX - com[0] : com[0] > maxX ? com[0] - maxX : 0;
        const dz = com[1] < minZ ? minZ - com[1] : com[1] > maxZ ? com[1] - maxZ : 0;
        const d = Math.hypot(dx, dz) * mpu;
        if (d > 20) { unstable++; if (d > worstD) { worstD = d; worstF = k; } }
      }
      mk('Physics', 'QA-H01', 'Unstable Balance (COM ngoài đa giác đỡ)',
        unstable === 0 ? 'PASS' : unstable < frames.length * 0.1 ? 'WARN' : 'FAIL',
        unstable + '/' + frames.length + ' frame mẫu COM lệch >20 mm (tệ nhất ' + worstD.toFixed(0) + ' mm)', '', unstable ? [worstF] : []);
      mk('Balance', 'QA-H02', 'Balance (COM + chân đỡ)',
        unstable === 0 ? 'PASS' : 'WARN',
        unstable === 0 ? 'COM trong đa giác đỡ mọi frame mẫu' : unstable + ' frame mẫu COM ngoài đa giác đỡ', '', unstable ? [worstF] : []);
    }
    mk('Physics', 'QA-H03', 'Ground Penetration / Floating',
      maxPen <= 2 ? 'PASS' : maxPen <= 10 ? 'WARN' : 'FAIL', 'lún tối đa ' + maxPen + ' mm');

    // --- Foot (C) ---
    mk('Foot', 'QA-F01', 'Foot Sliding', (slide.worstMaxRunMm ?? 0) < 15 ? 'PASS' : (slide.worstMaxRunMm ?? 0) < 50 ? 'WARN' : 'FAIL',
      'trượt max ' + slide.worstMaxRunMm + ' mm / tổng ' + slide.worstTotalMm + ' mm (ngưỡng 15 mm)', '',
      (slide.worstMaxRunMm ?? 0) >= 15 ? frames.slice(0, 3) : []);
    mk('Foot', 'QA-F02', 'Foot Floating / Penetration',
      maxPen <= 2 ? 'PASS' : 'WARN', 'lún ' + maxPen + ' mm · chân thấp nhất L ' + (pen.L.ok ? pen.L.minYMm : '?') + ' mm / R ' + (pen.R.ok ? pen.R.minYMm : '?') + ' mm');

    // --- Hand (C): xuyên thân + ngón bất động ---
    { let penFrames = 0, worstF = 0, worstD = 1e9;
      if (R.hand_L != null && R.spine != null) {
        for (const k of frames) {
          const W = sk.worldAt(sc, anim, k);
          const hand = m.m4pos(W[R.hand_L]), spine = m.m4pos(W[R.spine]);
          const d = Math.hypot(hand[0] - spine[0], hand[2] - spine[2]) * mpu;
          if (d < 60) { penFrames++; if (d < worstD) { worstD = d; worstF = k; } }
        }
      }
      mk('Hand', 'QA-D01', 'Hand Penetrating Body (tay trái kề thân)',
        penFrames === 0 ? 'PASS' : penFrames < frames.length * 0.2 ? 'WARN' : 'FAIL',
        penFrames + '/' + frames.length + ' frame mẫu tay trong 60 mm trục thân (gần nhất ' + (worstD === 1e9 ? '—' : worstD.toFixed(0) + ' mm') + ')',
        '', penFrames ? [worstF] : []);
      const fingerJoints = sc.joints.filter(j => /finger|thumb|index|middle|ring|pinky/i.test(sc.nodes[j].name));
      let fingerStatic = false;
      if (fingerJoints.length && has('POSE')) {
        const POSE = has('POSE');
        const j0 = fingerJoints[0];
        let moved = 0;
        for (let k = 1; k < anim.n; k += 5) {
          const a = POSE.sample(sc, anim, k - 1), b = POSE.sample(sc, anim, k);
          moved = Math.max(moved, r2d(m.qangle(a.r[j0], b.r[j0])));
        }
        fingerStatic = moved < 0.5;
      }
      mk('Hand', 'QA-D02', 'Finger Mobility (ngón bất động)',
        fingerJoints.length === 0 ? 'WARN' : fingerStatic ? 'WARN' : 'PASS',
        fingerJoints.length === 0 ? 'Không có xương ngón (mitten) — không kiểm được cử động ngón.' :
          fingerStatic ? 'Ngón bất động cả clip (max đổi ' + '0,5°/frame) — xem hand-real-analysis.' : 'Ngón cử động được.');
    }

    // --- Trajectory (B) ---
    { const R2 = sk.roles(sc), hj = R2.hips;
      let maxJerk = 0, path = 0;
      if (hj != null) {
        const pos = [];
        for (let k = 0; k < anim.n; k++) pos.push(m.m4pos(sk.worldAt(sc, anim, k)[hj]));
        for (let k = 1; k < anim.n; k++) path += m.dist(pos[k], pos[k - 1]);
        for (let k = 2; k < anim.n; k++) {
          const d2 = m.add(m.add(pos[k], m.scl(pos[k - 1], -2)), pos[k - 2]);
          maxJerk = Math.max(maxJerk, m.len(d2) * mpu * (anim.fps || 30) * (anim.fps || 30));
        }
      }
      mk('Trajectory', 'QA-T01', 'Trajectory Smoothness (jerk hông)',
        maxJerk < 20000 ? 'PASS' : maxJerk < 60000 ? 'WARN' : 'FAIL',
        'đường đi hông ' + (path * mpu / 1000).toFixed(2) + ' m · jerk tối đa ' + maxJerk.toFixed(0) + ' mm/s²');
    }

    // --- Keyframe (B) ---
    { const POSE = has('POSE');
      let maxJump = 0, worstF = 0, worstJ = '';
      if (POSE) {
        for (let k = 1; k < anim.n; k++) {
          const a = POSE.sample(sc, anim, k - 1), b = POSE.sample(sc, anim, k);
          for (const j of sc.joints) {
            if (!a.r[j] || !b.r[j]) continue;
            const d = r2d(m.qangle(a.r[j], b.r[j]));
            if (d > maxJump) { maxJump = d; worstF = k; worstJ = sc.nodes[j].name; }
          }
        }
      }
      mk('Keyframe', 'QA-KF01', 'Sudden Rotation Jump', maxJump < 25 ? 'PASS' : maxJump < 45 ? 'WARN' : 'FAIL',
        'nhảy tối đa ' + maxJump.toFixed(1) + '°/frame @ ' + worstJ, '', maxJump >= 25 ? [worstF] : []);
      const jit = X.measureJitter(sc, anim, {});
      mk('Keyframe', 'QA-KF02', 'Animation Jitter', jit.meanDegPerFrame < 2 ? 'PASS' : jit.meanDegPerFrame < 4 ? 'WARN' : 'FAIL',
        'rung TB ' + jit.meanDegPerFrame + ' °/frame');
    }

    // --- Loop (B) ---
    { const POSE = has('POSE');
      let seam = 0;
      if (POSE && anim.n > 1) {
        const a = POSE.sample(sc, anim, 0), b = POSE.sample(sc, anim, anim.n - 1);
        for (const j of sc.joints) {
          if (!a.r[j] || !b.r[j]) continue;
          seam = Math.max(seam, r2d(m.qangle(a.r[j], b.r[j])));
        }
      }
      mk('Loop', 'QA-L01', 'Broken Animation Loop (nối đầu–cuối)',
        seam < 5 ? 'PASS' : seam < 15 ? 'WARN' : 'FAIL',
        'lệch nối tối đa ' + seam.toFixed(1) + '°');
    }

    // --- Export (A) ---
    { const EX = has('EXPORTX');
      if (EX) {
        try {
          const g = EX.exportGLB(sc, [anim], { base: 'qa-test' });
          const back = has('GLTF').parse(g.bytes.buffer.slice(g.bytes.byteOffset, g.bytes.byteOffset + g.bytes.byteLength));
          mk('Export', 'QA-E01', 'GLB reimport', back.anims.length === 1 && back.joints.length === sc.joints.length ? 'PASS' : 'FAIL',
            'đọc lại ' + back.joints.length + '/' + sc.joints.length + ' khớp');
        } catch (e) { mk('Export', 'QA-E01', 'GLB reimport', 'FAIL', e.message); }
        try {
          const b = EX.exportBVH(sc, anim, { base: 'qa-test' });
          const back = has('BVH').parse(b.text);
          mk('Export', 'QA-E02', 'BVH reimport', back.anims.length === 1 ? 'PASS' : 'FAIL',
            'đọc lại ' + back.joints.length + ' khớp · ' + back.anims[0].n + 'f');
        } catch (e) { mk('Export', 'QA-E02', 'BVH reimport', 'FAIL', e.message); }
        mk('Export', 'QA-E03', 'FBX reimport', 'CHƯA CHẠY', 'FBX.parse là async — chạy trong harness/Blender headless.');
      } else {
        mk('Export', 'QA-E01', 'GLB reimport', 'CHƯA CÓ', 'Cần EXPORTX (109).');
      }
    }

    // --- Visual (C): cần render ---
    mk('Visual', 'QA-V01', 'Visual Test (screenshot compare)', 'CHƯA CÓ',
      'Cần render viewport trong trình duyệt (chụp frame + so ảnh) — trong Node không có WebGL/canvas.');

    const pass = out.filter(t => t.status === 'PASS').length;
    const fail = out.filter(t => t.status === 'FAIL').length;
    const warn = out.filter(t => t.status === 'WARN').length;
    const na = out.filter(t => t.status === 'CHƯA CÓ' || t.status === 'CHƯA CHẠY').length;
    return { ok: true, checks: out, summary: { total: out.length, pass, fail, warn, na },
      clip: anim.name || '', frames: anim.n, fps: anim.fps || 30,
      note: 'Mirror JS của test engine QA (chạy thật trong Node). Python thật: rigclaude_test.py qua Pyodide/CPython.' };
  }

  /* ================= PHASE 13 · ERROR DETECTION & CLASSIFICATION ================= */
  /* Phân loại lỗi theo spec §2: A Skeleton / B Animation / C Character / D Physics. */
  function classifyErrors(checks) {
    const groups = { A: [], B: [], C: [], D: [] };
    for (const c of checks) {
      if (c.status !== 'FAIL' && c.status !== 'WARN') continue;
      (groups[c.cls] || groups.B).push(c);
    }
    return { A: groups.A, B: groups.B, C: groups.C, D: groups.D,
      titles: { A: 'Skeleton Errors', B: 'Animation Errors', C: 'Character Errors', D: 'Physics Errors' } };
  }
  /* Frame lỗi (Phase 12): gom frame từ mọi check FAIL/WARN, sắp theo frame. */
  function errorFrames(checks) {
    const byFrame = new Map();
    for (const c of checks) {
      if (c.status !== 'FAIL' && c.status !== 'WARN') continue;
      for (const f of c.frames || []) {
        if (!byFrame.has(f)) byFrame.set(f, []);
        byFrame.get(f).push(c.id);
      }
    }
    return [...byFrame.entries()].sort((a, b) => a[0] - b[0]).map(([frame, ids]) => ({ frame, errors: ids }));
  }
  /* So tư thế frame k với 2 frame kề (debugger). */
  function neighborCompare(sc, anim, k) {
    const POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const m = gM();
    const at = f => POSE.sample(sc, anim, clamp(f, 0, anim.n - 1));
    const diff = (p, q) => {
      let worst = 0, worstJ = '';
      for (const j of sc.joints) {
        if (!p.r[j] || !q.r[j]) continue;
        const d = r2d(m.qangle(p.r[j], q.r[j]));
        if (d > worst) { worst = d; worstJ = sc.nodes[j].name; }
      }
      return { maxDeg: +worst.toFixed(2), joint: worstJ };
    };
    const p = at(k);
    return { ok: true, frame: k, prev: diff(at(k - 1), p), next: diff(p, at(k + 1)), span: diff(at(k - 1), at(k + 1)) };
  }

  /* ================= PHASE 14 · AUTO REPAIR ================= */
  const repairHistory = [];
  /* Sửa vòng lặp gãy: crossfade N frame cuối về frame đầu (slerp xoay + lerp hông). */
  function fixLoop(sc, anim, blendFrames = 10) {
    const X = gX(), POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const m = gM();
    const out = X.cloneAnim(anim, (anim.name || 'clip') + '_loopfix');
    const n = out.n, nb = Math.min(blendFrames, Math.floor(n / 3));
    const p0 = POSE.sample(sc, anim, 0);
    const seamBefore = (() => {
      let s = 0;
      const pN = POSE.sample(sc, anim, n - 1);
      for (const j of sc.joints) { if (!p0.r[j] || !pN.r[j]) continue; s = Math.max(s, r2d(m.qangle(p0.r[j], pN.r[j]))); }
      return +s.toFixed(2);
    })();
    for (let i = 0; i < nb; i++) {
      const k = n - nb + i, w = (i + 1) / (nb + 1);
      const p = POSE.sample(sc, anim, k);
      for (const j of sc.joints) {
        if (!p.r[j] || !p0.r[j]) continue;
        p.r[j] = m.qslerp(p.r[j], p0.r[j], w);
      }
      POSE.writeFrame(out, k, p);
    }
    const seamAfter = (() => {
      let s = 0;
      const pN = POSE.sample(sc, out, n - 1);
      for (const j of sc.joints) { if (!p0.r[j] || !pN.r[j]) continue; s = Math.max(s, r2d(m.qangle(p0.r[j], pN.r[j]))); }
      return +s.toFixed(2);
    })();
    return { ok: true, anim: out, seamBeforeDeg: seamBefore, seamAfterDeg: seamAfter, blendFrames: nb };
  }
  /* Sửa tự động theo từng lỗi — LUÔN trên bản sao, ghi lịch sử + Undo được.
     Trả {anim, applied:[{id, fixer, before, after}], checksAfter}. */
  function repair(sc, anim, checks, opts = {}) {
    const X = gX();
    const V = has('VIDMOCAPX');
    let cur = X.cloneAnim(anim, (anim.name || 'clip') + '_repaired');
    const applied = [];
    const fails = checks.filter(c => c.status === 'FAIL' || (opts.includeWarn && c.status === 'WARN'));
    for (const c of fails) {
      try {
        if (c.id === 'QA-F01') {
          const before = X.measureFootSlide(sc, cur, {});
          const r = X.footSlideRemove(sc, cur, { method: opts.slideMethod || 'hips' });
          cur = r.anim;
          applied.push({ id: c.id, fixer: 'footSlideRemove(' + (opts.slideMethod || 'hips') + ')',
            before: before.worstMaxRunMm + ' mm', after: r.after.worstMaxRunMm + ' mm' });
        } else if (c.id === 'QA-H03' || c.id === 'QA-F02') {
          const r = X.correctFloorPen(sc, cur, {});
          cur = r.anim;
          applied.push({ id: c.id, fixer: 'correctFloorPen', before: r.maxPenBeforeMm + ' mm', after: r.maxPenAfterMm + ' mm' });
        } else if (c.id === 'QA-KF02' || c.id === 'QA-KF01') {
          const before = X.measureJitter(sc, cur, {});
          let r;
          if (V && V.smoothEulerSeries) { r = V.smoothEulerSeries(sc, cur, opts.filter || 'savitzky-golay', {}); cur = r.anim; }
          else { r = X.jitterReduce(sc, cur, {}); cur = r.anim; }
          const after = X.measureJitter(sc, cur, {});
          applied.push({ id: c.id, fixer: 'smoothEulerSeries(' + (opts.filter || 'savitzky-golay') + ')',
            before: before.meanDegPerFrame + ' °/f', after: after.meanDegPerFrame + ' °/f' });
        } else if (c.id === 'QA-L01') {
          const r = fixLoop(sc, cur, opts.blendFrames || 10);
          cur = r.anim;
          applied.push({ id: c.id, fixer: 'fixLoop', before: r.seamBeforeDeg + '°', after: r.seamAfterDeg + '°' });
        } else if (c.id === 'QA-H01' || c.id === 'QA-H02' || c.id === 'QA-T01') {
          const r = X.correctRootMotion(sc, cur, { mode: 'smooth' });
          cur = r.anim;
          applied.push({ id: c.id, fixer: 'correctRootMotion(smooth)',
            before: r.before.maxSpeedMmPerSec + ' mm/s', after: r.after.maxSpeedMmPerSec + ' mm/s' });
        } else {
          applied.push({ id: c.id, fixer: 'CHƯA CÓ', before: c.value, after: 'Không có thuật toán sửa tự động cho lỗi này — sửa tay trong Animation Editor.' });
        }
      } catch (e) {
        applied.push({ id: c.id, fixer: 'LỖI', before: c.value, after: e.message });
      }
    }
    const entry = { ts: new Date().toISOString(), clip: anim.name || '', applied,
      checksBefore: checks.filter(c => c.status === 'FAIL').length,
      animBefore: anim, animAfter: cur };
    repairHistory.unshift(entry);
    if (repairHistory.length > 10) repairHistory.pop();
    return { ok: true, anim: cur, applied, historyDepth: repairHistory.length,
      note: 'Sửa trên BẢN SAO — animation gốc không bị ghi đè (xem repairHistory / undoRepair).' };
  }
  function listRepairHistory() { return repairHistory.map(h => ({ ts: h.ts, clip: h.clip, applied: h.applied, checksBefore: h.checksBefore })); }
  function undoRepair() {
    const h = repairHistory.shift();
    if (!h) return { ok: false, reason: 'Không có lịch sử sửa để hoàn tác.' };
    return { ok: true, anim: h.animBefore, undone: h.applied.map(a => a.id), depth: repairHistory.length };
  }

  /* ================= PHASE 15 · RETEST ================= */
  function retest(sc, anim, beforeChecks) {
    const after = runQATests(sc, anim, {});
    const beforeFail = new Set(beforeChecks.filter(c => c.status === 'FAIL').map(c => c.id));
    const afterFail = new Set(after.checks.filter(c => c.status === 'FAIL').map(c => c.id));
    const fixed = [...beforeFail].filter(id => !afterFail.has(id));
    const newFail = [...afterFail].filter(id => !beforeFail.has(id));
    return { ok: true, before: beforeChecks.filter(c => c.status === 'FAIL').length,
      after: after.checks.filter(c => c.status === 'FAIL').length,
      fixed, newFail, checksAfter: after.checks, summaryAfter: after.summary };
  }

  /* ================= PHASE 10 · FRAME CAPTURE (BỌC VIDMOCAPX) ================= */
  function captureFrames(sc, anim, range) {
    const V = has('VIDMOCAPX');
    if (!V) return { ok: false, reason: 'Cần VIDMOCAPX (123) để capture frame metadata.' };
    const plan = V.capturePlan(anim, range);
    const metas = plan.frames.map(k => V.captureFrameMeta(sc, anim, k));
    return { ok: true, ...plan, metas,
      note: 'Metadata frame thật (khớp/COM/tiếp xúc). Ảnh PNG cần render viewport trong trình duyệt (canvas) — xem UI 126.' };
  }
  function contactSheet(frames, cols) {
    const V = has('VIDMOCAPX');
    if (!V) return { ok: false, reason: 'Cần VIDMOCAPX (123).' };
    return V.contactSheetLayout(frames, cols);
  }

  /* ================= PHASE 17 · DASHBOARD + EXPORT ================= */
  function dashboard(checks, repairs) {
    const byGroup = {}, byClass = { A: 0, B: 0, C: 0, D: 0 };
    for (const c of checks) {
      byGroup[c.group] = byGroup[c.group] || { pass: 0, warn: 0, fail: 0, na: 0 };
      const k = c.status === 'PASS' ? 'pass' : c.status === 'WARN' ? 'warn' : c.status === 'FAIL' ? 'fail' : 'na';
      byGroup[c.group][k]++;
      if (c.status === 'FAIL' || c.status === 'WARN') byClass[c.cls] = (byClass[c.cls] || 0) + 1;
    }
    return { ok: true,
      total: checks.length,
      pass: checks.filter(c => c.status === 'PASS').length,
      warn: checks.filter(c => c.status === 'WARN').length,
      fail: checks.filter(c => c.status === 'FAIL').length,
      na: checks.filter(c => c.status === 'CHƯA CÓ' || c.status === 'CHƯA CHẠY').length,
      byGroup, byClass,
      failedFrames: errorFrames(checks),
      repairs: (repairs || []).length,
      historyDepth: repairHistory.length };
  }
  /* Xuất báo cáo QA qua EXPORTX (109): html/json/csv thật; pdf/mp4 CHƯA CÓ. */
  function exportReport(checks, format, opts = {}) {
    const EX = need(has('EXPORTX'), 'EXPORTX (109_export.js)');
    const dash = dashboard(checks, []);
    return EX.exportQAReport({ clip: opts.clip || '', results: checks, summary: dash, generated: new Date().toISOString() }, format, opts);
  }

  /* ================= TỰ KIỂM ================= */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      const miss = ['M', 'SK', 'MOCAPX', 'EXPORTX'].filter(n => !has(n));
      mk('QAX · đủ module lõi (M/SK/MOCAPX/EXPORTX)', miss.length === 0 ? 'PASS' : 'FAIL', miss.length ? 'thiếu: ' + miss.join(', ') : 'đủ 4 module');
      if (miss.length) return finish(checks);
      const X = gX();
      const RIG = need(has('RIG'), 'RIG (09_rig.js)');
      const MOCAP = need(has('MOCAP'), 'MOCAP (06_mocap.js)');
      const SOLVE = need(has('SOLVE'), 'SOLVE (07_solve.js)');
      const src = RIG.build(RIG.defaults('normal'), 'mixamo', false);
      const tk = MOCAP.synth('walk', { seed: 7 }); MOCAP.clean(tk, {});
      const an = SOLVE.solve(src, tk, { root: 'feet' }).anim; an.name = 'walk'; src.anims = [an];
      // 1. runQATests: 15 nhóm, có check thật
      const r = runQATests(src, an, {});
      mk('QAX · runQATests 15 nhóm (mirror JS)', r.checks.length >= 15 ? 'PASS' : 'FAIL',
        r.checks.length + ' check · ' + r.summary.pass + ' PASS / ' + r.summary.fail + ' FAIL / ' + r.summary.warn + ' WARN / ' + r.summary.na + ' CHƯA CÓ');
      // 2. phân loại A/B/C/D
      const cls = classifyErrors(r.checks);
      const total = cls.A.length + cls.B.length + cls.C.length + cls.D.length;
      mk('QAX · classifyErrors (A/B/C/D)',
        total === r.summary.fail + r.summary.warn ? 'PASS' : 'FAIL',
        'A:' + cls.A.length + ' B:' + cls.B.length + ' C:' + cls.C.length + ' D:' + cls.D.length);
      // 3. repair loop gãy (tạo clip nối gãy rồi sửa)
      const POSE = need(has('POSE'), 'POSE (10_pose.js)');
      const broken = X.cloneAnim(an, 'walk_broken');
      // tạo lệch nối bằng cách xoay hông frame cuối 40°
      { const hj = gSK().roles(src).hips;
        const tr = POSE.ensureTrack(broken, src, hj, false);
        const q = Array.from(tr.r.subarray((an.n - 1) * 4, an.n * 4));
        const dq = [0, Math.sin(20 * Math.PI / 180), 0, Math.cos(20 * Math.PI / 180)];
        tr.r.set(gM().qmul(dq, q), (an.n - 1) * 4); }
      const before = runQATests(src, broken, {});
      const loopFail = before.checks.find(c => c.id === 'QA-L01');
      const rep = repair(src, broken, before.checks, { blendFrames: 10 });
      const after = runQATests(src, rep.anim, {});
      const loopAfter = after.checks.find(c => c.id === 'QA-L01');
      mk('QAX · Auto Repair loop gãy (fixLoop + retest)',
        loopFail && loopFail.status !== 'PASS' && loopAfter && loopAfter.status === 'PASS' ? 'PASS' : 'FAIL',
        'loop trước: ' + (loopFail ? loopFail.value : '?') + ' → sau: ' + (loopAfter ? loopAfter.value : '?'));
      // 4. undo repair trả đúng clip gốc
      const un = undoRepair();
      mk('QAX · Undo repair (trả clip gốc)', un.ok && un.anim.n === broken.n ? 'PASS' : 'FAIL',
        un.ok ? ('hoàn tác ' + un.undone.join(',') + ' · stack còn ' + un.depth) : un.reason);
      // 5. export report html/json/csv thật; pdf/mp4 CHƯA CÓ
      const EX = has('EXPORTX');
      const j = EX.exportQAReport({ clip: 'walk', results: r.checks, summary: dashboard(r.checks, []) }, 'json', {});
      const h = EX.exportQAReport({ clip: 'walk', results: r.checks, summary: dashboard(r.checks, []) }, 'html', {});
      const c = EX.exportQAReport({ clip: 'walk', results: r.checks, summary: dashboard(r.checks, []) }, 'csv', {});
      const p = EX.exportQAReport({ clip: 'walk', results: r.checks, summary: dashboard(r.checks, []) }, 'pdf', {});
      const v = EX.exportQAReport({ clip: 'walk', results: r.checks, summary: dashboard(r.checks, []) }, 'mp4', {});
      mk('QAX · Export Report (HTML/JSON/CSV thật; PDF/MP4 CHƯA CÓ)',
        j.ok && h.ok && c.ok && !p.ok && !v.ok ? 'PASS' : 'FAIL',
        'json ' + (j.byteLength / 1024).toFixed(1) + ' KB · html ' + (h.byteLength / 1024).toFixed(1) + ' KB · csv ' + (c.byteLength / 1024).toFixed(1) + ' KB · pdf: ' + p.status + ' · mp4: ' + v.status);
      // 6. frame capture metadata
      const cap = captureFrames(src, an, { start: 0, end: 10, step: 5 });
      mk('QAX · Frame Capture metadata (0–10 step 5)',
        cap.ok && cap.count === 3 && cap.metas[0].com ? 'PASS' : 'FAIL',
        cap.ok ? (cap.count + ' frame · COM frame 0: [' + cap.metas[0].com.join(', ') + ']') : cap.reason);
      // 7. error frames + neighbor compare
      const ef = errorFrames(r.checks);
      const nc = ef.length ? neighborCompare(src, an, ef[0].frame) : neighborCompare(src, an, 30);
      mk('QAX · Frame Debugger (errorFrames + neighborCompare)',
        nc.ok && isFinite(nc.prev.maxDeg) ? 'PASS' : 'FAIL',
        ef.length + ' frame lỗi · frame ' + nc.frame + ': lệch với frame trước ' + nc.prev.maxDeg + '°');
    } catch (e) {
      mk('QAX · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length, fail = cs.filter(c => c.st === 'FAIL').length;
      return { pass, fail, checks: cs };
    }
  }
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('AX', 'QA & Repair · selfCheck() chạy được', 'FAIL', e.message)); return; }
    rows.push(row('AX', 'QA & Repair · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'QAX.selfCheck()'));
    for (const c of r.checks) rows.push(row('AX', 'QA & Repair · ' + c.name, c.st, c.value, c.detail));
  }

  return { VERSION, RIGCLAUDE_GROUPS, QA15_MAP, JOINT_LIMITS,
    runQATests, classifyErrors, errorFrames, neighborCompare,
    fixLoop, repair, listRepairHistory, undoRepair, retest,
    captureFrames, contactSheet, dashboard, exportReport,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.QAX = QAX;
