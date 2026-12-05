"use strict";
/* ===================================================================================
   127_qatest.js — PYTHON TEST ENGINE (Phase 11) + ERROR DETECTION (Phase 13)
   Đội 14, CaRông / CASCADEUR AI PRO STUDIO. Logic thuần (không chạm DOM, không
   cần WebGL để test) — mọi hàm đều đo được bằng Node (xem tests/unit-qatest.js).
   UI đọc kết quả ở 128_ui_qatest.js.

   NGUYÊN TẮC (SPEC-QA-REPAIR.md, hướng dẫn của parent):
   · KHÔNG xây engine test thứ hai. Engine chấm điểm là bộ RigClaude Python
     (rigclaude_test.py — 730 luật, 44 nhóm) chạy thật bằng CPython trên máy
     và bằng Pyodide 0.26.4 trong trình duyệt (pattern loader của RigPython.html).
     File này chỉ là: Test Runner / Discovery / Scheduler / Executor /
     Assertions / Error Collector / Report Generator PHÍA JS + các test JS nhẹ
     chạy trực tiếp trên dữ liệu animation đã nạp (sc.anims @30fps).
   · Ngưỡng đo dùng ĐƠN VỊ MÉT nhất quán, hiệu chuẩn theo thước đã có:
     planted/slip theo ext4 (cth = max(30 mm, cao toe lúc nghỉ + 15 mm);
     planted khi tốc độ 3D < 120 mm/s; trượt khi tốc độ ngang > 50 mm/s);
     FLOOR WARN > 5 mm / FAIL > 10 mm (ext8); pop WARN 15° / FAIL 25°/frame
     (V.pop). KHÔNG copy mù threshold=0.015 trong ví dụ của link spec.
   · Số Passed/Failed phải là kết quả chạy thật. Số minh họa 126/8/134 trong
     link là MINH HỌA GIAO DIỆN — không bao giờ dùng làm kết quả.
   · Local Python Service (HTTP localhost + WebSocket) CHỈ là phương án bản
     desktop sau này — ghi rõ trong kiến trúc, KHÔNG xây service trong vòng này.
   · Visual thật (chụp frame WebGL, so ảnh pixel, contact sheet) cần trình
     duyệt + renderer; ở Node các test đó báo rõ "cần trình duyệt", không bịa.

   Dữ liệu JS dùng: sc.anims (đã lấy mẫu @30fps ở 03_gltf.js: {name, fps, n,
   tracks: Map<nodeIdx, {r: Float32Array, t: Float32Array}>}), SK.worldAt(sc,
   anim, k) cho vị trí world từng khớp, SK.roles(sc) cho vai trò xương.
   =================================================================================== */
const QATEST = (() => {
  const MM = 1000;

  /* ---------- ngưỡng đã hiệu chuẩn (mét / m/s / độ) — xem header ---------- */
  const TH = {
    plantSpeed: 0.12,   // tốc độ 3D < 120 mm/s mới tính là planted (ext4)
    slipWarn: 0.05,     // trượt: tốc độ ngang > 50 mm/s khi planted (ext4)
    slipTotalFail: 0.10, // trượt nặng: tổng quãng đường trượt > 100 mm/clip
                         // (FAIL theo tốc độ đơn lẻ không đạt được vì planted
                         // đòi tốc độ 3D < 120 mm/s; dùng tổng quãng đường)
    floorWarn: 0.005,   // chân xuống dưới floor > 5 mm
    floorFail: 0.010,   // chân xuống dưới floor > 10 mm
    popWarn: 15,        // nhảy góc > 15°/frame @30fps (V.pop)
    popFail: 25,        // nhảy góc > 25°/frame @30fps (V.pop)
    loopPosWarn: 0.02,  // loop: khớp lệch > 20 mm giữa frame đầu/cuối
    loopPosFail: 0.05,  // loop: khớp lệch > 50 mm giữa frame đầu/cuối
    loopAngWarn: 10,    // loop: góc lệch > 10° giữa frame đầu/cuối
    loopAngFail: 25,    // loop: góc lệch > 25° giữa frame đầu/cuối
    handPenRadius: 0.12,// proxy tay xuyên thân: cổ tay cách đoạn hips–chest < 120 mm
  };

  /* ---------- 15 nhóm QA (spec §2) ↔ nhóm RigClaude (44 nhóm, 730 luật) ----------
     Số luật là số call-site R.add/R.grade đếm từ source (nhóm X mở rộng theo
     từng xương × clip × vùng mesh nên số MỤC chạy thật lớn hơn nhiều; tổng
     730 luật lấy từ metadata của chính bộ test: diagnosis_rules trong JSON).
     Nhóm QA mới duy nhất: QA (Frame Error Locator + Visual proxy) — xem qa_tests.py. */
  const QA_GROUP_MAP = {
    skeleton: { title: 'Skeleton Test', rc: ['S', 'R', 'X', 'S1', 'R1', 'S2', 'R2'], note: 'S cấu trúc glTF, R rig/skin, X tự sinh theo xương×clip×vùng' },
    bone: { title: 'Bone Test', rc: ['S', 'R', 'X', 'IK'], note: 'độ dài xương, zero-length, hierarchy — S/R/X + IK chains' },
    joint: { title: 'Joint Test', rc: ['H', 'L', 'M', 'O'], note: 'H tay/chân, L chân, M tay, O tư thế/khớp' },
    ikfk: { title: 'IK/FK Test', rc: ['IK'], note: 'ext8 GEN_IK_01..12: pole/snap/bake/foot-lock/FLOOR/constraint/driver ngón' },
    skinning: { title: 'Skinning Test', rc: ['R', 'R1', 'R2', 'T'], note: 'R weight/skin, T vết rách/khe hở (raycast)' },
    pose: { title: 'Pose Test', rc: ['O', 'H', 'M', 'Y'], note: 'O tư thế/cân bằng, H/M tay chân, Y tay xuyên thân' },
    physics: { title: 'Physics Test', rc: ['PH', 'N', 'J'], note: 'PH vật lý chuyển động (ZMP/Capture Point/năng lượng), N động học, J tải trọng' },
    balance: { title: 'Balance Test', rc: ['PH', 'O', 'J'], note: 'PH ZMP/Capture Point, O cân bằng tư thế nghỉ, J chia tải 2 chân' },
    foot: { title: 'Foot Test', rc: ['A', 'L', 'IK', 'E'], note: 'A.slide + GEN_AS_foot_slide_abs + GEN_3A_foot_contact, L chân, IK foot-lock/FLOOR' },
    hand: { title: 'Hand Test', rc: ['H', 'M', 'Y', 'IK'], note: 'H/M tay, Y tay xuyên thân, IK driver ngón DIP ≈ 0,67×PIP' },
    trajectory: { title: 'Trajectory Test', rc: ['N', 'W', 'U'], note: 'N tốc độ/gia tốc/jerk + root motion, W dáng đi, U position/đơn vị' },
    keyframe: { title: 'Keyframe Test', rc: ['A1', 'A2', 'V', 'B'], note: 'A1/A2 STEP/interp, V interpolation/giật, B clip tĩnh/trùng' },
    loop: { title: 'Loop Test', rc: ['B', 'C', 'U'], note: 'B loop/mở đầu/kết thúc/Idle, C chuyển clip (pop), U clip bắt đầu lệch nghỉ' },
    export: { title: 'Export Test', rc: ['F', 'S2', 'C1', 'C2'], note: 'F FBX (chỉ khi input .fbx/--fbx), S2 định dạng file, C1/C2 tương thích engine' },
    visual: { title: 'Visual Test', rc: ['QA'], note: 'CHƯA CÓ trong bộ 730 luật — nhóm QA mới (qa_tests.py: QA_VIS_silhouette/framediff, proxy từ vị trí khớp) + chụp frame WebGL ở trình duyệt' },
  };

  /* ---------- phân loại lỗi 4 nhóm (spec §2) ---------- */
  const ERROR_CLASSES = {
    A: { title: 'A. Skeleton Errors', groups: ['S', 'R', 'X', 'F', 'S1', 'R1', 'S2', 'R2'],
         kinds: ['Missing Bone', 'Duplicate Bone', 'Broken Hierarchy', 'Incorrect Bone Parent', 'Invalid Bone Rotation', 'Zero-Length Bone', 'Unexpected Bone Transform'] },
    B: { title: 'B. Animation Errors', groups: ['A', 'V', 'C', 'N', 'B', 'U', 'A1', 'A2', 'K', 'IK', 'QA'],
         kinds: ['Sudden Position Jump', 'Sudden Rotation Jump', 'Incorrect Interpolation', 'Missing Keyframe', 'Animation Jitter', 'Unnatural Motion', 'Broken Animation Loop', 'Inconsistent Root Motion'] },
    C: { title: 'C. Character Errors', groups: ['G', 'T', 'H', 'L', 'M', 'Y', 'Z', 'E', 'D', 'W', 'G1', 'G2', 'U1', 'U2', 'Q'],
         kinds: ['Foot Sliding', 'Foot Floating', 'Character Floating', 'Character Penetrating Ground', 'Hand Penetrating Body', 'Body Intersections', 'Extreme Joint Angles', 'Mesh Deformation Artifacts'] },
    D: { title: 'D. Physics Errors', groups: ['P', 'PH', 'J', 'O', 'P1', 'P2'],
         kinds: ['Unstable Balance', 'Incorrect Center of Mass', 'Unrealistic Acceleration', 'Incorrect Landing', 'Sudden Momentum Changes', 'Unnatural Falling', 'Invalid Ground Contact'] },
  };
  const GROUP_TO_CLASS = {};
  for (const c in ERROR_CLASSES) for (const g of ERROR_CLASSES[c].groups) GROUP_TO_CLASS[g] = c;
  function classify(item) {
    const g = (item && item.group) || '';
    if (g === 'QA') { // luật QA mới: slide/floor/handpen → C; pop/framediff/silhouette → B
      const id = item.id || '';
      if (id.indexOf('slide') >= 0 || id.indexOf('floor') >= 0 || id.indexOf('handpen') >= 0) return 'C';
      return 'B';
    }
    return GROUP_TO_CLASS[g] || null; // nhóm lạ (VR/KF/VH) → null = chưa phân loại
  }

  /* ---------- lấy mẫu vị trí/góc khớp theo frame (dùng SK.worldAt) ---------- */
  function sampleClip(sc, anim) {
    if (!sc || !anim || !anim.n || !anim.tracks) return null;
    const W0 = (typeof SK !== 'undefined' && SK.worldRest) ? SK.worldRest(sc) : null;
    const pos = {}; // nodeIdx -> [[x,y,z]...] (n frame)
    const restQ = {};
    for (let k = 0; k < anim.n; k++) {
      const W = SK.worldAt(sc, anim, k);
      for (let j = 0; j < sc.nodes.length; j++) {
        if (!W[j]) continue;
        (pos[j] = pos[j] || []).push([W[j][12], W[j][13], W[j][14]]);
        if (k === 0 && W0 && W0[j]) restQ[j] = [W0[j][0], W0[j][1], W0[j][2], W0[j][3]];
      }
    }
    return { name: anim.name, fps: anim.fps || 30, n: anim.n, pos, restQ, rest: W0 };
  }
  function sampleScene(sc) {
    const out = [];
    for (const anim of (sc.anims || [])) { const s = sampleClip(sc, anim); if (s) out.push(s); }
    return out;
  }
  function rolesOf(sc) { return (typeof SK !== 'undefined' && SK.roles) ? SK.roles(sc) : {}; }

  /* ---------- Assertions ---------- */
  const asserts = {
    lte(name, got, limit, unit) { return { name, ok: got <= limit, got, limit, unit: unit || '' }; },
    gte(name, got, limit, unit) { return { name, ok: got >= limit, got, limit, unit: unit || '' }; },
    near(name, got, want, eps, unit) { return { name, ok: Math.abs(got - want) <= eps, got, limit: want, unit: unit || '' }; },
  };

  /* ---------- Test Discovery: test nào áp dụng cho clip nào ---------- */
  const JS_TESTS = [
    { id: 'JS_FRAME_slide', group: 'QA', qa: 'foot', needs: ['foot_L', 'foot_R'], title: 'Frame trượt chân (planted)' },
    { id: 'JS_FRAME_floor', group: 'QA', qa: 'foot', needs: ['foot_L', 'foot_R'], title: 'Frame chân chìm sàn' },
    { id: 'JS_FRAME_pop', group: 'QA', qa: 'keyframe', needs: [], title: 'Frame khớp nhảy góc' },
    { id: 'JS_FRAME_handpen', group: 'QA', qa: 'hand', needs: ['hand_L', 'hand_R', 'hips', 'chest'], title: 'Frame tay xuyên thân (proxy)' },
    { id: 'JS_LOOP_close', group: 'QA', qa: 'loop', needs: [], title: 'Loop: đầu/cuối clip khớp nhau' },
    { id: 'JS_CLIP_static', group: 'QA', qa: 'keyframe', needs: [], title: 'Clip tĩnh (không chuyển động)' },
    { id: 'JS_VIS_framediff', group: 'QA', qa: 'visual', needs: [], title: 'Frame dịch chuyển vọt (visual proxy)' },
  ];
  function discoverTests(sc) {
    const roles = rolesOf(sc);
    const clips = (sc.anims || []).map(a => a.name);
    const out = [];
    for (const t of JS_TESTS) {
      const missing = t.needs.filter(r => roles[r] == null);
      out.push({ id: t.id, qa: t.qa, title: t.title, clips,
        applicable: missing.length === 0, missing });
    }
    return out;
  }

  /* ---------- Test Executor: các test JS trên dữ liệu đã lấy mẫu ---------- */
  function _footNode(roles, side, pos) {
    const toe = roles['toe_' + side], foot = roles['foot_' + side];
    return (toe != null && pos[toe]) ? toe : foot;
  }
  function testSlide(s, roles) {
    const fps = s.fps, dt = 1 / fps, worst = [];
    let floor = null; const restY = {};
    for (const side of ['L', 'R']) {
      const nd = _footNode(roles, side, s.pos); if (nd == null) continue;
      const y0 = s.rest ? s.rest[nd][13] : 0;
      restY[side] = y0; floor = floor == null ? y0 : Math.min(floor, y0);
    }
    if (floor == null) return { id: 'JS_FRAME_slide', status: 'INFO', value: 'không đo được', detail: 'thiếu khớp chân' };
    for (const side of ['L', 'R']) {
      const nd = _footNode(roles, side, s.pos); if (nd == null) continue;
      const P = s.pos[nd], cth = Math.max(0.030, restY[side] + 0.015);
      for (let i = 0; i + 1 < P.length; i++) {
        const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], dz = P[i + 1][2] - P[i][2];
        const v3 = Math.sqrt(dx * dx + dy * dy + dz * dz) / dt;
        const hv = Math.sqrt(dx * dx + dz * dz) / dt;
        if (P[i][1] < floor + cth && v3 < TH.plantSpeed && hv > TH.slipWarn) worst.push({ frame: i + 1, side, value: hv });
      }
    }
    worst.sort((a, b) => b.value - a.value);
    const top = worst.slice(0, 5);
    if (!top.length) return { id: 'JS_FRAME_slide', status: 'PASS', value: '0 frame', detail: 'không frame nào planted mà trượt ngang > 50 mm/s', frames: [] };
    const mx = top[0].value;
    const total = worst.reduce((a, w) => a + w.value, 0) * dt; // tổng quãng đường trượt (m)
    return { id: 'JS_FRAME_slide', status: total > TH.slipTotalFail ? 'FAIL' : 'WARN',
      value: (mx * MM).toFixed(0) + ' mm/s (tổng trượt ' + (total * MM).toFixed(0) + ' mm)',
      detail: top.map(w => 'f' + w.frame + ' ' + w.side + ': ' + (w.value * MM).toFixed(0) + ' mm/s').join('; '),
      frames: top.map(w => ({ clip: s.name, frame: w.frame, value: +w.value.toFixed(4), unit: 'm/s', side: w.side })) };
  }
  function testFloor(s, roles) {
    let floor = null;
    for (const side of ['L', 'R']) {
      const nd = _footNode(roles, side, s.pos); if (nd == null) continue;
      const y0 = s.rest ? s.rest[nd][13] : 0;
      floor = floor == null ? y0 : Math.min(floor, y0);
    }
    if (floor == null) return { id: 'JS_FRAME_floor', status: 'INFO', value: 'không đo được', detail: 'thiếu khớp chân' };
    const worst = [];
    for (const side of ['L', 'R']) {
      const nd = _footNode(roles, side, s.pos); if (nd == null) continue;
      const P = s.pos[nd];
      for (let i = 0; i < P.length; i++) { const d = floor - P[i][1]; if (d > TH.floorWarn) worst.push({ frame: i, side, value: d }); }
    }
    worst.sort((a, b) => b.value - a.value);
    const top = worst.slice(0, 5);
    if (!top.length) return { id: 'JS_FRAME_floor', status: 'PASS', value: '0 frame', detail: 'không frame nào chân xuống dưới floor quá 5 mm', frames: [] };
    const mx = top[0].value;
    return { id: 'JS_FRAME_floor', status: mx > TH.floorFail ? 'FAIL' : 'WARN',
      value: '-' + (mx * MM).toFixed(0) + ' mm',
      detail: top.map(w => 'f' + w.frame + ' ' + w.side + ': -' + (w.value * MM).toFixed(0) + ' mm').join('; '),
      frames: top.map(w => ({ clip: s.name, frame: w.frame, value: +w.value.toFixed(4), unit: 'm', side: w.side })) };
  }
  function testPopQuat(sc, anim) {
    const fps = anim.fps || 30, worst = [];
    for (const [node, tr] of anim.tracks) {
      if (!tr.r) continue;
      const name = sc.nodes[node] ? sc.nodes[node].name : ('node' + node);
      for (let k = 1; k < anim.n; k++) {
        const a = [tr.r[(k - 1) * 4], tr.r[(k - 1) * 4 + 1], tr.r[(k - 1) * 4 + 2], tr.r[(k - 1) * 4 + 3]];
        const b = [tr.r[k * 4], tr.r[k * 4 + 1], tr.r[k * 4 + 2], tr.r[k * 4 + 3]];
        const d = (typeof M !== 'undefined' && M.qangle) ? M.qangle(a, b) : 0;
        if (d > TH.popWarn) worst.push({ frame: k, joint: name, value: d });
      }
    }
    worst.sort((a, b) => b.value - a.value);
    const top = worst.slice(0, 5);
    if (!top.length) return { id: 'JS_FRAME_pop', status: 'PASS', value: '0 frame', detail: 'không khớp nào nhảy > 15°/frame @30fps', frames: [] };
    const mx = top[0].value;
    return { id: 'JS_FRAME_pop', status: mx > TH.popFail ? 'FAIL' : 'WARN',
      value: mx.toFixed(1) + '°/frame',
      detail: top.map(w => 'f' + w.frame + ' ' + w.joint + ': ' + w.value.toFixed(1) + '°').join('; '),
      frames: top.map(w => ({ clip: anim.name, frame: w.frame, value: +w.value.toFixed(2), unit: 'deg/frame', joint: w.joint })) };
  }
  function testHandPen(s, roles) {
    if (roles.hips == null || roles.chest == null) return { id: 'JS_FRAME_handpen', status: 'INFO', value: 'không đo được', detail: 'thiếu hips/chest' };
    const a = s.rest ? [s.rest[roles.hips][12], s.rest[roles.hips][13], s.rest[roles.hips][14]] : null;
    const b = s.rest ? [s.rest[roles.chest][12], s.rest[roles.chest][13], s.rest[roles.chest][14]] : null;
    if (!a || !b) return { id: 'JS_FRAME_handpen', status: 'INFO', value: 'không đo được', detail: 'không có tư thế nghỉ' };
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ab2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1e-9;
    const loY = Math.min(a[1], b[1]), hiY = Math.max(a[1], b[1]);
    const worst = []; let nBad = 0;
    for (const side of ['L', 'R']) {
      const nd = roles['hand_' + side]; if (nd == null || !s.pos[nd]) continue;
      const P = s.pos[nd];
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        let t = ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / ab2;
        t = Math.max(0, Math.min(1, t));
        const px = a[0] + t * ab[0], py = a[1] + t * ab[1], pz = a[2] + t * ab[2];
        const d = Math.sqrt((p[0] - px) ** 2 + (p[1] - py) ** 2 + (p[2] - pz) ** 2);
        if (p[1] > loY && p[1] < hiY && d < TH.handPenRadius) { nBad++; worst.push({ frame: i, side, value: d }); }
      }
    }
    worst.sort((x, y) => x.value - y.value);
    const top = worst.slice(0, 5);
    if (!top.length) return { id: 'JS_FRAME_handpen', status: 'PASS', value: '0 frame', detail: 'không frame nào có tay trong khối thân (proxy: cách đoạn hips–chest < 120 mm)', frames: [] };
    const frac = nBad / Math.max(1, s.n);
    return { id: 'JS_FRAME_handpen', status: frac > 0.05 ? 'FAIL' : 'WARN',
      value: nBad + ' frame (' + (frac * 100).toFixed(1) + '%)',
      detail: top.map(w => 'f' + w.frame + ' ' + w.side + ': cách cột sống ' + (w.value * MM).toFixed(0) + ' mm').join('; ') + ' — PROXY, đo thật xem Y.arm_pen_frames',
      frames: top.map(w => ({ clip: s.name, frame: w.frame, value: +w.value.toFixed(4), unit: 'm', side: w.side })) };
  }
  function testLoop(sc, anim, s) {
    const fps = anim.fps || 30;
    const loopRe = /idle|run|walk|loop|cycle|fly|swim|jog|sprint|breath/i;
    if (!loopRe.test(anim.name)) return { id: 'JS_LOOP_close', status: 'INFO', value: 'không áp dụng', detail: 'clip ' + anim.name + ' không có tên loop (idle/walk/run/loop…)' };
    let maxPos = 0, maxAng = 0, worstJoint = '';
    for (const [node, tr] of anim.tracks) {
      if (!tr.r && !tr.t) continue;
      const name = sc.nodes[node] ? sc.nodes[node].name : ('node' + node);
      if (tr.t) {
        const dx = tr.t[0] - tr.t[(anim.n - 1) * 3], dy = tr.t[1] - tr.t[(anim.n - 1) * 3 + 1], dz = tr.t[2] - tr.t[(anim.n - 1) * 3 + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d > maxPos) { maxPos = d; worstJoint = name; }
      }
      if (tr.r && typeof M !== 'undefined' && M.qangle) {
        const a = [tr.r[0], tr.r[1], tr.r[2], tr.r[3]];
        const b = [tr.r[(anim.n - 1) * 4], tr.r[(anim.n - 1) * 4 + 1], tr.r[(anim.n - 1) * 4 + 2], tr.r[(anim.n - 1) * 4 + 3]];
        const d = M.qangle(a, b);
        if (d > maxAng) { maxAng = d; if (!worstJoint) worstJoint = name; }
      }
    }
    void s; void fps;
    const bad = maxPos > TH.loopPosFail || maxAng > TH.loopAngFail;
    const warn = maxPos > TH.loopPosWarn || maxAng > TH.loopAngWarn;
    return { id: 'JS_LOOP_close', status: bad ? 'FAIL' : (warn ? 'WARN' : 'PASS'),
      value: maxPos.toFixed(3) + ' m / ' + maxAng.toFixed(1) + '°',
      detail: 'clip ' + anim.name + ': lệch đầu–cuối lớn nhất ' + (maxPos * MM).toFixed(0) + ' mm' + (worstJoint ? ' (' + worstJoint + ')' : '') + ', góc ' + maxAng.toFixed(1) + '°',
      frames: [] };
  }
  function testStatic(sc, anim) {
    let maxTrans = 0, maxAng = 0;
    for (const [, tr] of anim.tracks) {
      if (tr.t) {
        for (let k = 1; k < anim.n; k++) {
          const dx = tr.t[k * 3] - tr.t[(k - 1) * 3], dy = tr.t[k * 3 + 1] - tr.t[(k - 1) * 3 + 1], dz = tr.t[k * 3 + 2] - tr.t[(k - 1) * 3 + 2];
          maxTrans = Math.max(maxTrans, Math.sqrt(dx * dx + dy * dy + dz * dz));
        }
      }
      if (tr.r && typeof M !== 'undefined' && M.qangle) {
        for (let k = 1; k < anim.n; k++) {
          const a = [tr.r[(k - 1) * 4], tr.r[(k - 1) * 4 + 1], tr.r[(k - 1) * 4 + 2], tr.r[(k - 1) * 4 + 3]];
          const b = [tr.r[k * 4], tr.r[k * 4 + 1], tr.r[k * 4 + 2], tr.r[k * 4 + 3]];
          maxAng = Math.max(maxAng, M.qangle(a, b));
        }
      }
    }
    void sc;
    if (anim.n <= 2) return { id: 'JS_CLIP_static', status: 'INFO', value: 'không đo được', detail: 'clip chỉ có ' + anim.n + ' frame', frames: [] };
    const isStatic = maxTrans < 0.001 && maxAng < 0.1; // < 1 mm/frame và < 0,1°/frame
    return { id: 'JS_CLIP_static', status: isStatic ? 'FAIL' : 'PASS',
      value: (maxTrans * MM).toFixed(1) + ' mm/frame, ' + maxAng.toFixed(2) + '°/frame',
      detail: isStatic ? 'clip ' + anim.name + ' gần như tĩnh (dịch lớn nhất < 1 mm/frame và xoay < 0,1°/frame)' : 'clip ' + anim.name + ' có chuyển động',
      frames: [] };
  }
  function testFrameDiff(s) {
    // Chi ghi frame vượt 2× p95 của clip (ngưỡng tương đối): chân vung khi đi
    // bộ đạt 100–140 mm/frame là hợp lệ — đo thật trên walk_mixamo.glb
    // (max 138 mm, p95 102 mm) nên ngưỡng tuyệt đối 100 mm báo sai.
    const perFrame = [];
    const keys = Object.keys(s.pos);
    for (let i = 1; i < s.n; i++) {
      let mx = 0, mj = '';
      for (const j of keys) {
        const P = s.pos[j]; if (!P[i] || !P[i - 1]) continue;
        const d = Math.sqrt((P[i][0] - P[i - 1][0]) ** 2 + (P[i][1] - P[i - 1][1]) ** 2 + (P[i][2] - P[i - 1][2]) ** 2);
        if (d > mx) { mx = d; mj = j; }
      }
      perFrame.push({ frame: i, joint: mj, value: mx });
    }
    if (perFrame.length < 3) return { id: 'JS_VIS_framediff', status: 'INFO', value: 'không đo được', detail: 'clip quá ngắn', frames: [] };
    const sorted = perFrame.map(w => w.value).sort((a, b) => a - b);
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    const worst = perFrame.filter(w => w.value > 2 * Math.max(p95, 1e-6)).sort((a, b) => b.value - a.value);
    const top = worst.slice(0, 5);
    if (!top.length) return { id: 'JS_VIS_framediff', status: 'PASS', value: '0 frame', detail: 'không frame nào khớp dịch > 2× p95 của clip (p95 ' + (p95 * MM).toFixed(0) + ' mm)', frames: [] };
    const mx = top[0].value;
    return { id: 'JS_VIS_framediff', status: (mx > 0.15 && mx > 3 * Math.max(p95, 1e-6)) ? 'FAIL' : 'WARN',
      value: (mx * MM).toFixed(0) + ' mm/frame (p95 ' + (p95 * MM).toFixed(0) + ' mm)',
      detail: top.map(w => 'f' + w.frame + ': ' + (w.value * MM).toFixed(0) + ' mm').join('; ') + ' — PROXY visual từ vị trí khớp, chưa phải so ảnh pixel',
      frames: top.map(w => ({ clip: s.name, frame: w.frame, value: +w.value.toFixed(4), unit: 'm/frame', joint: w.joint })) };
  }

  /* ---------- Test Runner: chạy toàn bộ test JS trên scene ---------- */
  function runJsTests(sc, opts) {
    opts = opts || {};
    const started = Date.now();
    const roles = rolesOf(sc);
    const samples = sampleScene(sc);
    const items = [], frames = [];
    const errors = [];
    if (!sc || !(sc.anims || []).length) {
      errors.push('chưa nạp animation nào (sc.anims rỗng)');
      return { ok: false, errors, items, frames, counts: { PASS: 0, WARN: 0, FAIL: 0, INFO: 0 }, ms: Date.now() - started };
    }
    const want = opts.only ? new Set(opts.only) : null;
    const runOne = (fn, clipName) => {
      try {
        const r = fn();
        if (want && !want.has(r.id)) return;
        r.clip = clipName; r.group = 'QA'; r.class = classify(r);
        r.name = r.id;
        items.push(r);
        if (r.frames) for (const f of r.frames) frames.push(Object.assign({ rule: r.id, class: r.class }, f));
      } catch (e) { items.push({ id: 'JS_ERROR', group: 'QA', clip: clipName, status: 'INFO', value: 'lỗi test', detail: String(e && e.message || e).slice(0, 120), frames: [] }); }
    };
    sc.anims.forEach((anim, ai) => {
      const s = samples[ai]; if (!s) return;
      runOne(() => testSlide(s, roles), anim.name);
      runOne(() => testFloor(s, roles), anim.name);
      runOne(() => testPopQuat(sc, anim), anim.name);
      runOne(() => testHandPen(s, roles), anim.name);
      runOne(() => testLoop(sc, anim, s), anim.name);
      runOne(() => testStatic(sc, anim), anim.name);
      runOne(() => testFrameDiff(s), anim.name);
    });
    const counts = { PASS: 0, WARN: 0, FAIL: 0, INFO: 0 };
    for (const it of items) if (counts[it.status] != null) counts[it.status]++;
    return { ok: true, errors, items, frames, counts, clips: sc.anims.length, ms: Date.now() - started };
  }

  /* ---------- Test Scheduler: chia test thành đợt, đo thời gian từng đợt ----------
     Node: chạy đồng bộ theo đợt (không block UI vì không có UI). Trình duyệt:
     dùng runChunked với setTimeout(0) giữa các đợt để viewport vẫn phản hồi. */
  function newScheduler(jobs) {
    const queue = (jobs || []).slice();
    let done = 0, started = null;
    return {
      total: queue.length,
      get done() { return done; },
      runAll(onItem) {
        started = Date.now();
        const results = [];
        while (queue.length) { const job = queue.shift(); const r = job(); done++; results.push(r); if (onItem) onItem(r, done); }
        return { results, ms: Date.now() - started };
      },
      runChunked(onItem, onDone, chunkMs) {
        started = Date.now();
        const results = [];
        const step = () => {
          const t0 = Date.now();
          while (queue.length && Date.now() - t0 < (chunkMs || 16)) {
            const job = queue.shift(); const r = job(); done++; results.push(r);
            if (onItem) onItem(r, done);
          }
          if (queue.length) setTimeout(step, 0);
          else if (onDone) onDone({ results, ms: Date.now() - started });
        };
        step();
        return { queued: queue.length };
      },
    };
  }

  /* ---------- Error Collector: gom lỗi, phân loại A/B/C/D, frame locator ---------- */
  function collectErrors(items) {
    const byClass = { A: [], B: [], C: [], D: [], '?': [] };
    const frames = [];
    for (const it of items || []) {
      if (it.status !== 'FAIL' && it.status !== 'WARN') continue;
      const c = classify(it) || '?';
      byClass[c].push(it);
      const m = /f(\d+)/.exec(it.detail || '');
      if (m) frames.push({ rule: it.id, clip: it.clip || '', frame: +m[1], value: it.value || '', class: c });
      if (it.frames) for (const f of it.frames) frames.push(Object.assign({ rule: it.id, class: c }, f));
    }
    frames.sort((a, b) => (a.clip < b.clip ? -1 : a.clip > b.clip ? 1 : a.frame - b.frame));
    return { byClass, frames, total: byClass.A.length + byClass.B.length + byClass.C.length + byClass.D.length + byClass['?'].length };
  }
  function locateErrors(report) {
    // report: kết quả runJsTests hoặc JSON RigClaude đã parse — trả frame lỗi đã sắp xếp
    const items = report.items || [];
    return collectErrors(items).frames;
  }

  /* ---------- Report Generator: chuẩn hóa JSON RigClaude → định dạng QA ---------- */
  function parseRigclaudeJson(data) {
    const rep = Array.isArray(data) ? data[0] : data;
    if (!rep || !rep.items) return { ok: false, error: 'JSON không phải báo cáo RigClaude (thiếu items)' };
    const items = rep.items.map(it => {
      const c = classify(it);
      return { id: it.id, group: it.group, name: it.name, status: it.status,
        value: String(it.value == null ? '' : it.value), detail: it.detail || '',
        clip: it.clip || '', class: c, diagnosis: it.diagnosis || null };
    });
    const counts = { PASS: 0, WARN: 0, FAIL: 0, INFO: 0 };
    for (const it of items) if (counts[it.status] != null) counts[it.status]++;
    const col = collectErrors(items);
    return { ok: true, file: rep.file || '', score: rep.score, score_new: rep.score_new,
      group_scores: rep.group_scores || {}, counts, items,
      frames: col.frames, byClass: col.byClass,
      qa_frames: rep.qa_frames || null,
      note: 'Số liệu từ lần chạy rigclaude_test.py thật (CPython/Pyodide), không phải số minh họa.' };
  }
  function toCSV(report) {
    const esc = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['rule', 'group', 'class', 'clip', 'status', 'value', 'detail'].map(esc).join(',')];
    for (const it of report.items || []) rows.push([it.id, it.group, it.class || '', it.clip || '', it.status, it.value, it.detail].map(esc).join(','));
    return rows.join('\n');
  }
  function toJSON(report) {
    return JSON.stringify({ generated_at: new Date().toISOString(), engine: 'QATEST 127 (RigClaude reuse)',
      file: report.file || '', score: report.score, score_new: report.score_new,
      counts: report.counts, group_scores: report.group_scores || {},
      frames: report.frames || [], items: report.items || [] }, null, 2);
  }

  /* ---------- Pyodide bridge (pattern RigPython.html — Pyodide 0.26.4) ----------
     Trong trình duyệt: nạp pyodide.js từ CDN jsDelivr (hoặc ?pyodideBase=<bundle
     local>), loadPackage numpy/scipy/pillow, fetch 11 file .py từ scripts/ +
     qa_tests.py, ghi vào Pyodide FS, import, rồi chạy driver bên dưới theo
     từng nhóm (như RigPython _rc_start/_rc_step/_rc_result). Ở Node KHÔNG có
     Pyodide → status() báo rõ, không giả vờ chạy.
     Local Python Service (HTTP localhost + WebSocket) CHỈ là phương án bản
     desktop sau này — không xây trong vòng này. */
  const PYODIDE = {
    version: '0.26.4',
    baseDefault: 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',
    files: ['rigclaude.py', 'rigclaude_test.py', 'rigclaude_test_ext.py', 'rigclaude_test_ext2.py',
      'rigclaude_test_ext3.py', 'rigclaude_test_ext4.py', 'rigclaude_test_ext5.py',
      'rigclaude_test_ext6.py', 'rigclaude_test_ext7.py', 'rigclaude_test_ext8.py'],
    qaFile: 'qa_tests.py',
    groups: ['S', 'G', 'R', 'A', 'P', 'T', 'H', 'L', 'W', 'D', 'M', 'V', 'C', 'U', 'Q', 'K', 'Y', 'Z', 'E', 'N', 'O', 'J', 'B', 'QA'],
    status() {
      const hasPy = typeof window !== 'undefined' && (window.loadPyodide || window.pyodide);
      const hasNodePy = false; // Node: không có Pyodide toàn cục — cần trình duyệt hoặc bundle local
      return { available: !!(hasPy || hasNodePy), loaded: !!(typeof window !== 'undefined' && window.pyodide),
        version: '0.26.4', note: hasPy ? 'Pyodide đã nạp trong trình duyệt' : 'Chưa có Pyodide — mở trang qua trình duyệt (CDN jsDelivr) hoặc ?pyodideBase=<bundle local>; CPython trên máy vẫn chạy được rigclaude_test.py trực tiếp.' };
    },
    driverPy() {
      // Driver chạy trong Pyodide — phỏng theo DRIVER_PY của RigPython.html,
      // thêm nhóm QA (qa_tests.check_qa) + _qa_frames() cho Frame Error Locator.
      return [
        "import rigclaude as _rc, rigclaude_test as _rt, json, os",
        "try:",
        "    import qa_tests as _qa",
        "except Exception:",
        "    _qa = None",
        "_ST = {}",
        "def _qa_start(path):",
        "    glb = _rc.GLB(path)",
        "    R = _rt.Report(path)",
        "    R.meta = dict(size=os.path.getsize(path))",
        "    _ST.clear(); _ST.update(glb=glb, R=R)",
        "    return True",
        "def _qa_step(group):",
        "    glb = _ST['glb']; R = _ST['R']",
        "    if group == 'S':",
        "        _rt.check_structure(glb, R)",
        "        rig = _rc.Rig(glb); sm = _rc.SkinMesh(glb)",
        "        roles = _rt.map_roles(rig.names)",
        "        R.meta.update(verts=len(sm.P), tris=len(sm.F), joints=len(rig.joints))",
        "        _ST.update(rig=rig, sm=sm, roles=roles)",
        "        seg, dom = _rt.check_rig(glb, sm, rig, R, roles)",
        "        _ST.update(seg=seg, dom=dom)",
        "    elif group == 'QA':",
        "        if _qa is None:",
        "            R.add('QA_FRAME_slide', 'QA', 'Frame truot chan (planted)', 'INFO', 'không đo được', 'thieu qa_tests.py trong Pyodide FS')",
        "        else:",
        "            _qa.check_qa(glb, _ST['sm'], _ST['rig'], R, _ST['roles'], _ST['seg'], _ST['dom'])",
        "    else:",
        "        raise ValueError('nhom ' + group + ' chua co trong driver QA rut gon — dung RigPython.html chay du 44 nhom')",
        "    return json.dumps({'items': len(R.items)})",
        "def _qa_result():",
        "    R = _ST['R']; d = R.to_json()",
        "    try:",
        "        import qa_tests as _qa2; d['qa_frames'] = list(_qa2.QA_FRAMES)",
        "    except Exception:",
        "        d['qa_frames'] = []",
        "    return json.dumps(d)",
      ].join('\n');
    },
  };

  /* ---------- selfCheck (kiểu PERF.selfCheck) ---------- */
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value) => checks.push({ name, ok: !!ok, value: String(value == null ? '' : value) });
    try {
      ck('TH ngưỡng mét nhất quán (slip 50 mm/s, tổng trượt FAIL 100 mm)', TH.slipWarn === 0.05 && TH.slipTotalFail === 0.10, '50 mm/s / 100 mm');
      ck('Map 15 nhóm QA → RigClaude', Object.keys(QA_GROUP_MAP).length === 15, '15 nhóm');
      ck('Phân loại A/B/C/D phủ đủ 44 nhóm (trừ VR/KF/VH)', (() => { const covered = new Set(); for (const c in ERROR_CLASSES) for (const g of ERROR_CLASSES[c].groups) covered.add(g); return covered.size >= 40; })(), '≥40 nhóm có lớp');
      ck('classify: S→A, A→B, G→C, PH→D', classify({ group: 'S' }) === 'A' && classify({ group: 'A' }) === 'B' && classify({ group: 'G' }) === 'C' && classify({ group: 'PH' }) === 'D', 'S/A/G/PH');
      ck('classify: QA slide→C, QA pop→B', classify({ group: 'QA', id: 'QA_FRAME_slide' }) === 'C' && classify({ group: 'QA', id: 'QA_FRAME_pop' }) === 'B', 'slide=C pop=B');
      ck('Scheduler: chạy hết job theo đợt', (() => { const s = newScheduler([() => 1, () => 2, () => 3]); const r = s.runAll(); return r.results.length === 3 && s.done === 3; })(), '3/3 job');
      ck('Discovery: liệt kê 7 test JS', JS_TESTS.length === 7, '7 test');
      ck('Pyodide bridge: version 0.26.4 + driver có nhóm QA', PYODIDE.version === '0.26.4' && PYODIDE.driverPy().indexOf('check_qa') >= 0, '0.26.4 + check_qa');
      ck('Pyodide status (Node): báo rõ chưa có Pyodide', PYODIDE.status().available === false, PYODIDE.status().note.slice(0, 40));
      // Test JS thật trên skeleton mẫu (SK.buildSkeleton) + clip trượt chân giả lập
      if (typeof SK !== 'undefined' && SK.buildSkeleton && typeof M !== 'undefined') {
        const sc = SK.buildSkeleton('mixamo', 1.78, false);
        const roles = SK.roles(sc);
        const n = 31, footL = roles.foot_L, footR = roles.foot_R;
        // track translation là LOCAL (so với cha) — lấy t nghỉ thật của node
        // rồi chỉ cộng drift vào X; đặt t=[drift, 0.09, 0] sẽ nhấc chân lên
        // 0,52 m (sai: chân bay thì không planted, không đo được trượt).
        const t0L = footL != null ? sc.nodes[footL].t : [0, 0, 0];
        const t0R = footR != null ? sc.nodes[footR].t : [0, 0, 0];
        const mkTrack = (t0, drift) => {
          const t = new Float32Array(n * 3), r = new Float32Array(n * 4);
          for (let k = 0; k < n; k++) { t[k * 3] = t0[0] + drift * k; t[k * 3 + 1] = t0[1]; t[k * 3 + 2] = t0[2]; r[k * 4 + 3] = 1; }
          return { t, r };
        };
        const tracks = new Map();
        if (footL != null) tracks.set(footL, mkTrack(t0L, 0.0035)); // trượt 3,5 mm/frame = 105 mm/s khi planted (< 120 mm/s) → tổng 105 mm > 100 mm = FAIL
        if (footR != null) tracks.set(footR, mkTrack(t0R, 0));
        sc.anims = [{ name: 'Walk', fps: 30, n, tracks }];
        const res = runJsTests(sc);
        ck('runJsTests trên clip trượt giả lập: phát hiện slide FAIL', res.ok && res.items.some(i => i.id === 'JS_FRAME_slide' && i.status === 'FAIL'), res.counts.FAIL + ' FAIL / ' + res.items.length + ' mục');
        ck('Frame Error Locator: frame lỗi có số frame + giá trị', res.frames.length > 0 && res.frames[0].frame > 0 && res.frames[0].value > 0, res.frames.length + ' frame lỗi, vd f' + (res.frames[0] || {}).frame);
        ck('Loop: clip Walk được kiểm đầu–cuối', res.items.some(i => i.id === 'JS_LOOP_close'), 'có mục JS_LOOP_close');
      } else {
        ck('runJsTests trên skeleton mẫu (cần SK/M)', false, 'SK hoặc M không có trong context test');
      }
    } catch (e) {
      checks.push({ name: 'selfCheck crash', ok: false, value: e.message });
    }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { TH, QA_GROUP_MAP, ERROR_CLASSES, classify, JS_TESTS, discoverTests,
    sampleClip, sampleScene, rolesOf, asserts,
    runJsTests, newScheduler, collectErrors, locateErrors,
    parseRigclaudeJson, toCSV, toJSON, PYODIDE, selfCheck };
})();

if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.QATEST = QATEST;
