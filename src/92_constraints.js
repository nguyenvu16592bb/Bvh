"use strict";
/* ===================================================================================
   92_constraints.js — CONSTRAINTS + DRIVERS + MIRROR + TƯ THẾ TAY (Đội F, v9)
   Module CONSTRAINTS — logic thuần (không chạm DOM), xây trên API đã có:
     POSE (đọc/ghi tư thế, gương) · POSEX (bảng LIMITS, khung xương) ·
     IKFK2 (chuỗi ngón, trục gập, fingerMax/neckLim/spineLim) ·
     HAND2 (preset tay, đối xứng ngón cái, gập cổ tay) · RIG (mirrorMap) ·
     IKFK3 (stretchy IK — chỉ dùng khi có, guard typeof).
   GAP AUDIT ĐƯỢC LẤP Ở ĐÂY (xem AUDIT-IKFK.md §2):
     #4 COPY_ROTATION sống — đánh giá lúc chạy qua applyConstraints(), không chỉ
         metadata như RIGIFY.generateRig.
     #6 LIMIT_ROTATION bản lề 1 trục sống — kẹp góc quanh 1 trục cục bộ.
     #15 BẢNG ROM THỐNG NHẤT — unifiedROM() hợp nhất POSEX.LIMITS +
         IKFK2.fingerMax/neckLim/spineLim + ROM thật (hand_forms.json).
     #5 DRIVER sống — 1 control → nhiều xương (nắm tay 1 nút, mở tay, ngón cái
         đối diện, xoè ngón), dạng bảng + applyDrivers().
     #13 (một phần) TƯ THẾ TAY theo hand_forms.json — 10 hình tay, ÉP quy tắc
         DIP ≈ 0,67 × PIP khi áp preset.
   QUY ƯỚC:
     • Góc Euler cục bộ dùng khung POSE.localEuler/setLocalEuler (XYZ, độ) — cùng
       khung với thanh trượt FK tab 8. Khác khung xương POSEX.boneEuler (chỉ dùng
       trong clampToROM để khớp đúng bảng LIMITS gốc).
     • Mọi hàm kiểm tra xương tồn tại trước khi dùng: thiếu thì trả
       { ok:false, missing:[...] } chứ không crash.
     • State theo scene: sc.constraints = { copyRot:[], limitRot:[], drivers:{},
       rom:{}, stretch:{}, nextId:1 }.
     • Thứ tự đánh giá trong 1 frame (đội tích hợp nối vào sau POSE.evalLayer,
       trước VIEW.poseW): copyRotation → limitRotation → ROM clamp → drivers
       (drivers là đầu vào của người dùng nên áp SAU constraint? KHÔNG — driver
       đặt tư thế đích, constraint kẹp lại sau cùng. Thứ tự thật trong
       applyConstraints(): drivers trước, rồi copyRot, rồi limitRot, rồi ROM.
       Hàm applyAll(sc, p, values) thực hiện đúng thứ tự này; applyConstraints
       riêng lẻ chỉ làm copy+limit (không đụng driver) để đội tích hợp tự chọn.)
   =================================================================================== */
const CONSTRAINTS = (() => {
  const hasPOSEX = () => typeof POSEX !== 'undefined';
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasHAND2 = () => typeof HAND2 !== 'undefined';
  const hasIKFK3 = () => typeof IKFK3 !== 'undefined';
  const hasRIG = () => typeof RIG !== 'undefined';
  const clamp = (v, lo, hi) => M.clamp(v, lo, hi);
  const AXES = { x: 0, y: 1, z: 2 };
  const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  const sidesOf = s => s === 'both' ? ['L', 'R'] : [s];

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) {
    if (!sc.constraints) sc.constraints = { copyRot: [], limitRot: [], drivers: { values: {} }, rom: {}, stretch: {}, nextId: 1 };
    if (!sc.constraints.drivers) sc.constraints.drivers = { values: {} };
    if (!sc.constraints.drivers.values) sc.constraints.drivers.values = {};
    if (!sc.constraints.stretch) sc.constraints.stretch = {};
    return sc.constraints;
  }

  /* giải tham chiếu xương: số (node index) | tên vai trò ('hand_L') | tên node */
  function resolveJoint(sc, ref) {
    if (ref == null) return null;
    if (typeof ref === 'number') return sc.joints.includes(ref) ? ref : null;
    const R = SK.roles(sc);
    if (R[ref] != null) return R[ref];
    const j = sc.nodes.findIndex(n => n.name === ref || n.canon === ref);
    return j >= 0 && sc.joints.includes(j) ? j : null;
  }
  const jname = (sc, j) => (sc.nodes[j] ? sc.nodes[j].name : '#' + j);
  const roleName = (sc, j) => { const R = SK.roles(sc); return Object.keys(R).find(r => R[r] === j) || sc.nodes[j].name; };

  /* ================= 1 · COPY_ROTATION SỐNG (gap 4) ================= */
  /* axes: chuỗi gồm x/y/z (vd. 'xyz', 'x', 'yz'). influence 0..1.
     Ngữ nghĩa: lấy xoay TƯƠNG ĐỐI SO VỚI NGHỈ của source (Euler cục bộ), trộn
     vào xoay tương đối của target theo influence trên đúng các trục đã chọn.
     influence=1 + axes='xyz' → target xoay y hệt source (tương đối); =0 → không đổi. */
  function addCopyRotation(sc, target, source, influence = 1, axes = 'xyz', o = {}) {
    const tj = resolveJoint(sc, target), sj = resolveJoint(sc, source);
    const missing = [];
    if (tj == null) missing.push('không tìm thấy xương đích: ' + target);
    if (sj == null) missing.push('không tìm thấy xương nguồn: ' + source);
    if (missing.length) return { ok: false, missing };
    const ax = String(axes || 'xyz').toLowerCase().replace(/[^xyz]/g, '') || 'xyz';
    const s = st(sc);
    const c = { id: o.id || ('copy' + (s.nextId++)), target: tj, targetName: jname(sc, tj),
      source: sj, sourceName: jname(sc, sj), influence: clamp(+influence || 0, 0, 1),
      axes: ax, on: o.on !== false, note: o.note || '' };
    s.copyRot.push(c);
    return { ok: true, constraint: c };
  }
  function removeCopyRotation(sc, id) { const s = st(sc), i = s.copyRot.findIndex(c => c.id === id); if (i < 0) return false; s.copyRot.splice(i, 1); return true; }
  function setCopyRotationOn(sc, id, on) { const c = st(sc).copyRot.find(x => x.id === id); if (!c) return false; c.on = !!on; return true; }
  function setCopyRotationInfluence(sc, id, v) { const c = st(sc).copyRot.find(x => x.id === id); if (!c) return false; c.influence = clamp(+v || 0, 0, 1); return true; }
  const listCopyRotations = sc => st(sc).copyRot.slice();
  function applyCopyRotation(sc, p, list) {
    const touched = [], missing = [];
    for (const c of (list || st(sc).copyRot)) {
      if (!c.on || !(c.influence > 0)) continue;
      if (!sc.joints.includes(c.target) || !sc.joints.includes(c.source)) { missing.push('constraint ' + c.id + ': xương đã mất (' + c.targetName + ' ← ' + c.sourceName + ')'); continue; }
      const eS = POSE.localEuler(p, c.source), eT = POSE.localEuler(p, c.target);
      const eN = eT.slice();
      for (const a of c.axes) { const i = AXES[a]; eN[i] = eT[i] + (eS[i] - eT[i]) * c.influence; }
      if (eN.some((v, i) => Math.abs(v - eT[i]) > 1e-9)) { POSE.setLocalEuler(p, c.target, eN); touched.push(c.target); }
    }
    return { ok: true, joints: [...new Set(touched)], missing };
  }

  /* ================= 2 · LIMIT_ROTATION BẢN LỀ 1 TRỤC (gap 6) ================= */
  /* axis: 'x' | 'y' | 'z' (Euler cục bộ). Kẹp góc xoay quanh ĐÚNG 1 trục vào
     [minDeg, maxDeg]. Vd. khuỷu: axis 'x', [-5, 150]; gối: axis 'x', [-155, 5]
     (dấu theo khung Euler cục bộ — xem addHingeDefaults + unifiedROM). */
  function addLimitRotation(sc, joint, axis, minDeg, maxDeg, o = {}) {
    const j = resolveJoint(sc, joint);
    if (j == null) return { ok: false, missing: ['không tìm thấy xương: ' + joint] };
    const ax = String(axis || 'x').toLowerCase();
    if (!(ax in AXES)) return { ok: false, missing: ['trục phải là x/y/z, nhận: ' + axis] };
    if (!(minDeg < maxDeg)) return { ok: false, missing: ['minDeg phải < maxDeg (' + minDeg + ' / ' + maxDeg + ')'] };
    const s = st(sc);
    const c = { id: o.id || ('limit' + (s.nextId++)), joint: j, jointName: jname(sc, j),
      axis: ax, min: +minDeg, max: +maxDeg, on: o.on !== false, note: o.note || '' };
    s.limitRot.push(c);
    return { ok: true, constraint: c };
  }
  function removeLimitRotation(sc, id) { const s = st(sc), i = s.limitRot.findIndex(c => c.id === id); if (i < 0) return false; s.limitRot.splice(i, 1); return true; }
  function setLimitRotationOn(sc, id, on) { const c = st(sc).limitRot.find(x => x.id === id); if (!c) return false; c.on = !!on; return true; }
  const listLimitRotations = sc => st(sc).limitRot.slice();
  /* bản lề mặc định từ bảng ROM thống nhất: khuỷu + gối 2 bên (trục X cục bộ). */
  function addHingeDefaults(sc) {
    const R = SK.roles(sc), rom = unifiedROM(sc).table, added = [], missing = [];
    const hinge = (role, axis) => { const j = R[role]; if (j == null) { missing.push(role); return; }
      const L = rom[role]; if (!L) { missing.push(role + ' (không có ROM)'); return; }
      const i = AXES[axis];
      const r = addLimitRotation(sc, j, axis, L[i * 2], L[i * 2 + 1], { note: 'bản lề mặc định từ ROM thống nhất' });
      if (r.ok) added.push(r.constraint); else missing.push(...(r.missing || [])); };
    hinge('lowerarm_L', 'x'); hinge('lowerarm_R', 'x');
    hinge('lowerleg_L', 'x'); hinge('lowerleg_R', 'x');
    return { ok: added.length > 0, added, missing };
  }
  function applyLimitRotation(sc, p, list) {
    const touched = [];
    let clampedDeg = 0;
    const missing = [];
    for (const c of (list || st(sc).limitRot)) {
      if (!c.on) continue;
      if (!sc.joints.includes(c.joint)) { missing.push('constraint ' + c.id + ': xương đã mất (' + c.jointName + ')'); continue; }
      const e = POSE.localEuler(p, c.joint), i = AXES[c.axis];
      const nv = clamp(e[i], c.min, c.max), d = Math.abs(nv - e[i]);
      if (d > 1e-9) { const eN = e.slice(); eN[i] = nv; POSE.setLocalEuler(p, c.joint, eN); touched.push(c.joint); clampedDeg += d; }
    }
    return { ok: true, joints: [...new Set(touched)], clampedDeg: +clampedDeg.toFixed(2), missing };
  }

  /* ================= 3 · BẢNG ROM THỐNG NHẤT (gap 15) ================= */
  /* Hợp nhất 3 nguồn (KHÔNG đổi file cũ — chỉ đọc rồi hợp nhất ở đây):
       A. POSEX.LIMITS — [x0,x1,y0,y1,z0,z1], X gập / Y xoắn / Z nghiêng.
       B. IKFK2 neckLim/spineLim/fingerMax — đổi sang cùng định dạng POSEX:
          neck [bend,twist,side] → [bend0,bend1,twist0,twist1,side0,side1].
       C. ROM thật hand_forms.json — ngón II–V [90,100,80], cái [50..60,80..88],
          cổ tay gập 80°/ngửa 70°.
     Quy tắc chọn khi lệch: lấy GIAO NHAU (phía chặt hơn) — an toàn nhất, không
     nới bất kỳ giới hạn nào đang có. Chỗ lệch ghi đầy đủ trong diffs. */
  const REAL_FINGER_MAX = { Index: [90, 100, 80], Middle: [90, 100, 80], Ring: [90, 100, 80], Pinky: [90, 100, 80], Thumb: [50, 60, 50] };
  function unifiedROM(sc) {
    const S = st(sc);
    if (S.rom && S.rom.table) return S.rom;
    const table = {}, diffs = [];
    const posex = hasPOSEX() ? POSEX.LIMITS : {};
    for (const [k, v] of Object.entries(posex)) if (v) table[k] = v.slice();
    // B. cổ + thân IKFK2 (đọc state mặc định — không gọi setNeckLimits để khỏi ghi đè sc.limits)
    const ikNeck = hasIKFK2() ? { bend: [-30, 30], side: [-45, 45], twist: [-60, 60] } : null;
    const ikSpine = hasIKFK2() ? { bend: [-15, 40], side: [-25, 25], twist: [-30, 30] } : null;
    const merge6 = (role, a, b, srcB) => {
      const inter = [];
      for (let i = 0; i < 3; i++) inter.push(Math.max(a[i * 2], b[i * 2]), Math.min(a[i * 2 + 1], b[i * 2 + 1]));
      const names = ['gập X', 'xoắn Y', 'nghiêng Z'];
      for (let i = 0; i < 3; i++) if (a[i * 2] !== b[i * 2] || a[i * 2 + 1] !== b[i * 2 + 1])
        diffs.push({ joint: role, field: names[i], posex: [a[i * 2], a[i * 2 + 1]], ikfk2: [b[i * 2], b[i * 2 + 1]],
          chosen: [inter[i * 2], inter[i * 2 + 1]], reason: 'giao nhau (lấy phía chặt hơn) — nguồn ' + srcB });
      return inter;
    };
    if (ikNeck && table.neck) table.neck = merge6('neck', table.neck, [ikNeck.bend[0], ikNeck.bend[1], ikNeck.twist[0], ikNeck.twist[1], ikNeck.side[0], ikNeck.side[1]], 'IKFK2.neckLim');
    if (ikSpine && table.spine) table.spine = merge6('spine', table.spine, [ikSpine.bend[0], ikSpine.bend[1], ikSpine.twist[0], ikSpine.twist[1], ikSpine.side[0], ikSpine.side[1]], 'IKFK2.spineLim');
    // C. ngón tay: IKFK2 fingerMax [90,100,70] vs ROM thật [90,100,80]
    const finger = {};
    const ikFinger = hasIKFK2() ? { Index: [90, 100, 70], Middle: [90, 100, 70], Ring: [90, 100, 70], Pinky: [90, 100, 70], Thumb: [50, 60, 50] } : null;
    for (const f of FINGERS) {
      const real = REAL_FINGER_MAX[f], ik = ikFinger ? ikFinger[f] : null;
      finger[f] = ik ? ik.slice() : real.slice(); // giữ IKFK2 (chặt hơn ở DIP)
      if (ik && real[2] !== ik[2]) diffs.push({ joint: 'ngón ' + f, field: 'DIP (đốt ngọn)',
        posex: null, ikfk2: ik.slice(), real: real.slice(), chosen: finger[f].slice(),
        reason: 'giữ DIP ' + ik[2] + '° (IKFK2) thay vì ' + real[2] + '° thật — chặt hơn và khớp quy tắc DIP ≈ 0,67 × PIP (0,67×100=67°)' });
    }
    // Cổ tay: POSEX hand X [-75,75] vs ROM thật gập 80°/ngửa 70° — dấu gập/ngửa
    // trong khung POSEX chưa được hiệu chuẩn nên KHÔNG đổi số, chỉ ghi nhận.
    if (table.hand_L) diffs.push({ joint: 'cổ tay (hand)', field: 'gập/ngửa X',
      posex: [table.hand_L[0], table.hand_L[1]], ikfk2: null, real: [-70, 80],
      chosen: [table.hand_L[0], table.hand_L[1]],
      reason: 'GIỮ POSEX ±75° — ROM thật gập 80°/ngửa 70° chưa map dấu chắc chắn vào trục X POSEX; cần đội hiệu chuẩn xác nhận trước khi đổi' });
    const rom = { table, finger, diffs, rule: 'lệch nhau → lấy giao nhau (phía chặt hơn); sc.limits của user (nếu có) vẫn thắng khi đội tích hợp nối vào' };
    S.rom = rom;
    return rom;
  }
  /* kẹp pose vào bảng ROM thống nhất — dùng khung xương POSEX khi có (khớp đúng
     bảng LIMITS gốc), fallback Euler cục bộ. Trả số độ đã kẹp. */
  function clampToROM(sc, p, joints) {
    const rom = unifiedROM(sc), R = SK.roles(sc);
    const roleOf = {}; for (const [r, j] of Object.entries(R)) roleOf[j] = r;
    let tot = 0, n = 0;
    for (const j of (joints || sc.joints)) {
      const role = roleOf[j], L = role ? rom.table[role] : null;
      if (!L) continue;
      if (hasPOSEX() && POSEX.boneEuler && POSEX.setBoneEuler) {
        const e = POSEX.boneEuler(sc, p, j);
        const c = e.map((v, i) => clamp(v, L[i * 2], L[i * 2 + 1]));
        const d = c.reduce((s, v, i) => s + Math.abs(v - e[i]), 0);
        if (d > 1e-6) { POSEX.setBoneEuler(sc, p, j, c); tot += d; n++; }
      } else {
        const e = POSE.localEuler(p, j);
        const c = e.map((v, i) => clamp(v, L[i * 2], L[i * 2 + 1]));
        const d = c.reduce((s, v, i) => s + Math.abs(v - e[i]), 0);
        if (d > 1e-6) { POSE.setLocalEuler(p, j, c); tot += d; n++; }
      }
    }
    return { joints: n, deg: +tot.toFixed(2) };
  }

  /* ================= 4 · DRIVER (gap 5) + 10 HÌNH TAY THẬT ================= */
  /* Góc tay thật (độ) [MCP, PIP, DIP] theo hand_forms.json (team A-anatomy).
     wristDeg: + = gập về lòng bàn tay (khung HAND2.wristFlex), − = ngửa.
     spreadDeg: độ xoè tuyệt đối (0..18°), không phải tỉ lệ. */
  const DIP_RATIO = 0.67; // DIP ≈ 0,67 × PIP (Buchholz, hand_forms.json)
  const HAND_FORMS = {
    fist: { label: 'Nắm đấm', angles: { Index: [80, 95, 70], Middle: [85, 100, 70], Ring: [85, 100, 75], Pinky: [90, 105, 75] }, thumb: { cmc_opp: 40, mcp: 30, ip: 40 }, spreadDeg: 0, wristDeg: 0, note: 'Ngón cái gác ngang mặt trước đốt giữa trỏ–giữa, KHÔNG bọc trong nắm' },
    palm_strike: { label: 'Chưởng mở', angles: { Index: [0, 5, 0], Middle: [0, 5, 0], Ring: [0, 5, 0], Pinky: [5, 10, 5] }, thumb: { cmc_opp: 30, mcp: 10, ip: 10 }, spreadDeg: 8, wristDeg: -25, note: 'Cổ tay ngửa 20–30° — khác Phật chưởng ở cổ tay' },
    buddha_palm: { label: 'Phật chưởng', angles: { Index: [0, 5, 0], Middle: [0, 5, 0], Ring: [0, 5, 0], Pinky: [0, 5, 0] }, thumb: { cmc_opp: 20, mcp: 10, ip: 10 }, spreadDeg: 3, wristDeg: 0, note: 'Ngón khép sát, cổ tay trung tính' },
    sword_finger: { label: 'Kiếm chỉ', angles: { Index: [0, 0, 0], Middle: [0, 0, 0], Ring: [85, 100, 70], Pinky: [90, 105, 75] }, thumb: { cmc_opp: 35, mcp: 20, ip: 25 }, spreadDeg: 12, wristDeg: -5, note: 'DUỖI CẢ trỏ + giữa (preset point cũ chỉ duỗi trỏ là SAI)' },
    tiger_claw: { label: 'Hổ trảo', angles: { Index: [45, 60, 35], Middle: [45, 60, 35], Ring: [45, 60, 35], Pinky: [50, 65, 40] }, thumb: { cmc_opp: 45, mcp: 20, ip: 30 }, spreadDeg: 18, wristDeg: 5, note: 'Gập ~50% biên độ, xoè rộng, lòng bàn tay lõm' },
    eagle_claw: { label: 'Ưng trảo', angles: { Index: [70, 90, 60], Middle: [70, 90, 60], Ring: [70, 90, 60], Pinky: [75, 95, 65] }, thumb: { cmc_opp: 45, mcp: 35, ip: 55 }, spreadDeg: 8, wristDeg: 0, note: 'Móc sâu ~70–80%, đầu ngón chụm vào một điểm' },
    dragon_claw: { label: 'Long trảo', angles: { Index: [55, 75, 45], Middle: [55, 75, 45], Ring: [55, 75, 45], Pinky: [60, 80, 50] }, thumb: { cmc_opp: 40, mcp: 25, ip: 35 }, spreadDeg: 12, wristDeg: 0, note: 'Giữa hổ trảo và ưng trảo (~60%)' },
    crane_beak: { label: 'Hạc chủy', angles: { Index: [60, 90, 70], Middle: [60, 90, 70], Ring: [60, 90, 70], Pinky: [65, 95, 75] }, thumb: { cmc_opp: 50, mcp: 45, ip: 60 }, spreadDeg: 0, wristDeg: 10, note: '5 đầu ngón chụm vào một điểm, cái đối mạnh 50°' },
    rest_open: { label: 'Tay xòe thả lỏng', angles: { Index: [5, 10, 5], Middle: [5, 10, 5], Ring: [5, 10, 5], Pinky: [5, 10, 5] }, thumb: { cmc_opp: 30, mcp: 5, ip: 10 }, spreadDeg: 10, wristDeg: 0, note: 'Hình tay nghỉ / Idle đứng thở mặc định giữa các đòn' },
    guard: { label: 'Tay thủ', angles: { Index: [30, 45, 25], Middle: [30, 45, 25], Ring: [30, 45, 25], Pinky: [35, 50, 30] }, thumb: { cmc_opp: 35, mcp: 20, ip: 25 }, spreadDeg: 5, wristDeg: 0, note: 'Gập nhẹ ~30–45%, sẵn sàng mở thành chưởng / khép thành nắm' },
  };
  /* ÉP quy tắc DIP ≈ 0,67 × PIP: DIP_deg = min(DIP_gốc, 0,67 × PIP_deg).
     Áp cho ngón II–V (không áp cho ngón cái — cái không có quy tắc này).
     Trả góc đã ép + cờ có ép hay không (để UI ghi rõ). */
  function enforceDipRule(angles) {
    const out = angles.slice(), pip = out[1];
    const dipMax = DIP_RATIO * pip;
    const clamped = out[2] > dipMax + 1e-9;
    if (clamped) out[2] = +dipMax.toFixed(1);
    return { angles: out, clamped, dipTarget: +dipMax.toFixed(1) };
  }
  const fingerMaxOf = sc => (hasIKFK2() ? IKFK2.st(sc).fingerMax : null) || { Index: [90, 100, 70], Middle: [90, 100, 70], Ring: [90, 100, 70], Pinky: [90, 100, 70], Thumb: [50, 60, 50] };
  /* gập 1 ngón theo góc tuyệt đối [MCP,PIP,DIP] (độ): về nghỉ trước rồi xoay từng
     đốt quanh trục gập khung bàn tay (IKFK2.curlAxis) — TUYỆT ĐỐI, bấm lại không cộng dồn. */
  function applyFingerAngles(sc, p, side, finger, degArr) {
    const fn = cap(finger);
    if (!hasIKFK2()) return { ok: false, missing: ['cần module IKFK2 (chuỗi ngón + trục gập)'] };
    const fc = IKFK2.fingerChains(sc)[side] || {}, ch = fc[fn];
    if (!ch) return { ok: false, joints: [], missing: [`ngón ${fn} ${side === 'L' ? 'trái' : 'phải'}`] };
    const bj = IKFK2.bendJoints(ch);
    for (const j of ch) { p.r[j] = sc.nodes[j].r.slice(); p.t[j] = sc.nodes[j].t.slice(); }
    const ca = IKFK2.curlAxis(sc, p, side, ch);
    if (!ca) return { ok: false, joints: [], missing: [`không xác định được trục gập ngón ${fn} ${side === 'L' ? 'trái' : 'phải'}`] };
    const touched = [...ch];
    bj.forEach((j, i) => { const ang = degArr[i] || 0; if (Math.abs(ang) > 1e-9) POSE.rotateWorld(p, j, ca.axis, ang * M.D2R); });
    return { ok: true, joints: touched, missing: [] };
  }
  /* xoè 1 ngón theo độ tuyệt đối (spreadDeg × hệ số ngón, như IKFK2.setFingerCurl:
     trỏ +1 · giữa +0,1 · áp út −0,6 · út −1,2 · cái 0), xoay đốt gốc quanh trục lòng bàn tay. */
  function applyFingerSpread(sc, p, side, finger, spreadDeg) {
    const fn = cap(finger);
    if (!hasIKFK2() || !spreadDeg) return { ok: true, joints: [], missing: [] };
    const fc = IKFK2.fingerChains(sc)[side] || {}, ch = fc[fn];
    if (!ch) return { ok: false, joints: [], missing: [`ngón ${fn} ${side === 'L' ? 'trái' : 'phải'}`] };
    const ca = IKFK2.curlAxis(sc, p, side, ch);
    if (!ca) return { ok: false, joints: [], missing: [] };
    const k = { Index: 1, Middle: 0.1, Ring: -0.6, Pinky: -1.2, Thumb: 0 }[fn] ?? 0;
    if (!k) return { ok: true, joints: [], missing: [] };
    const W = POSE.world(p);
    const lat = M.norm(M.cross(ca.palm, IKFK2.bendJoints(ch).length ? M.norm(M.sub(M.m4pos(W[ch[ch.length - 1]]), M.m4pos(W[ch[0]]))) : [0, 0, 1]));
    const th = fc.Thumb && fc.Middle ? M.dot(M.sub(M.m4pos(W[fc.Thumb[0]]), M.m4pos(W[fc.Middle[0]])), lat) : 0;
    const sgn = th >= 0 ? 1 : -1;
    POSE.rotateWorld(p, ch[0], ca.palm, spreadDeg * k * sgn * M.D2R);
    return { ok: true, joints: [ch[0]], missing: [] };
  }
  /* áp 1 hình tay thật cho 1 bên (hoặc cả 2). ÉP DIP ≈ 0,67 × PIP cho ngón II–V.
     Ngón cái: gập [mcp, ip, ip] (chuỗi cái không có khớp CMC gập riêng — CMC đối
     xử lý bằng thumbOpp bên dưới) + đối xứng cmc_opp°. Cổ tay: wristDeg (±30° kẹp). */
  function applyHandForm(sc, p, side, formId, o = {}) {
    const form = HAND_FORMS[formId];
    if (!form) return { ok: false, joints: [], missing: ['hình tay không có: ' + formId] };
    const touched = [], missing = [], measured = {}, dipClamped = [];
    const max = fingerMaxOf(sc);
    for (const s of sidesOf(side)) {
      for (const fn of ['Index', 'Middle', 'Ring', 'Pinky']) {
        const raw = form.angles[fn];
        if (!raw) { missing.push(`ngón ${fn} ${s === 'L' ? 'trái' : 'phải'} (không có góc trong form)`); continue; }
        const r = enforceDipRule(raw);
        if (r.clamped) dipClamped.push(`${fn} ${s}: DIP ${raw[2]}° → ${r.angles[2]}° (= 0,67 × PIP ${raw[1]}°)`);
        const a = applyFingerAngles(sc, p, s, fn, r.angles);
        touched.push(...(a.joints || [])); missing.push(...(a.missing || []));
        if (a.ok) measured[fn + '_' + s] = r.angles.slice();
        const sp = applyFingerSpread(sc, p, s, fn, form.spreadDeg);
        touched.push(...(sp.joints || [])); missing.push(...(sp.missing || []));
      }
      // ngón cái: gập + đối xứng
      const th = form.thumb;
      const thDeg = [clamp(th.mcp, 0, max.Thumb[0]), clamp(th.ip, 0, max.Thumb[1]), clamp(th.ip, 0, max.Thumb[2])];
      const ta = applyFingerAngles(sc, p, s, 'Thumb', thDeg);
      touched.push(...(ta.joints || [])); missing.push(...(ta.missing || []));
      if (ta.ok) measured['Thumb_' + s] = thDeg.slice();
      if (th.cmc_opp) {
        if (hasHAND2()) { const r = HAND2.thumbOpposition(p, s, clamp(th.cmc_opp, -45, 45)); touched.push(...(r.joints || [])); missing.push(...(r.missing || [])); }
        else missing.push('đối xứng ngón cái cần HAND2 (chưa nạp)');
      }
      // cổ tay
      if (form.wristDeg) {
        if (hasHAND2()) { const r = HAND2.wristFlex(p, s, clamp(form.wristDeg, -30, 30)); touched.push(...(r.joints || [])); missing.push(...(r.missing || [])); }
        else missing.push('gập cổ tay cần HAND2 (chưa nạp)');
      }
    }
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing: [...new Set(missing)],
      form: formId, label: form.label, measured, dipClamped, dipRule: 'DIP = min(DIP gốc, 0,67 × PIP) — đã ép' };
  }
  /* đo góc gập từng đốt (độ) chiếu lên trục gập — dùng HAND2 khi có, fallback IKFK2. */
  function measureFingerCurl(sc, p, side, finger) {
    if (hasHAND2()) { const r = HAND2.fingerCurlAboutAxis(p, side, finger); if (r.ok) return r.angles; }
    if (hasIKFK2()) { const r = IKFK2.fingerCurlAngles(p, side, finger); if (r.ok) return r.angles; }
    return null;
  }
  /* kiểm tra quy tắc DIP ≈ 0,67 × PIP trên tư thế hiện tại (mọi ngón II–V, 2 bên). */
  function checkDipRatio(sc, p, side = 'both') {
    const rows = [];
    for (const s of sidesOf(side)) for (const fn of ['Index', 'Middle', 'Ring', 'Pinky']) {
      const a = measureFingerCurl(sc, p, s, fn);
      if (!a) { rows.push({ side: s, finger: fn, ok: false, missing: 'không đo được' }); continue; }
      const target = DIP_RATIO * a[1], err = a[2] - target;
      rows.push({ side: s, finger: fn, ok: err <= 2, angles: a.map(v => +v.toFixed(1)), dipTarget: +target.toFixed(1), excessDeg: +err.toFixed(1) });
    }
    return rows;
  }

  /* ---- bảng driver: 1 control → nhiều xương ---- */
  /* kind 'fingerForm': nội suy giữa 2 hình tay theo giá trị 0..1 (fracs từng đốt
     = lerp, rồi ép DIP ≈ 0,67 × PIP như applyHandForm).
     kind 'thumbOpp': đối xứng ngón cái 0..45° (delta theo giá trị đã lưu — HAND2
     thumbOpposition là xoay tương đối nên driver nhớ giá trị cũ để xoay bù).
     kind 'spread': xoè ngón 0..18° tuyệt đối (áp lại từ nghỉ: đặt lại form hiện
     tại rồi xoè — driver spread chỉ đổi xoè, giữ nguyên độ cong đã áp). */
  const DRIVERS = {
    fist: { label: 'Nắm tay 1 nút', input: 'grip', kind: 'fingerForm', from: 'rest_open', to: 'fist', desc: '0 = tay xòe thả lỏng · 1 = nắm đấm chặt (góc từng đốt nội suy theo hand_forms.json)' },
    open: { label: 'Mở tay', input: 'open', kind: 'fingerForm', from: 'fist', to: 'rest_open', desc: '0 = nắm đấm · 1 = tay xòe thả lỏng (ngược driver nắm tay)' },
    thumbOpp: { label: 'Ngón cái đối diện', input: 'opp', kind: 'thumbOpp', from: 0, to: 45, desc: '0 = cái thả lỏng · 1 = cái đối tới 45° (Kapandji)' },
    spread: { label: 'Xoè ngón', input: 'spread', kind: 'spread', from: 0, to: 18, desc: '0 = ngón khép sát · 1 = xoè hết 18° (tuyệt đối, theo hand_forms.json)' },
  };
  function listDrivers() { return Object.entries(DRIVERS).map(([id, d]) => ({ id, ...d })); }
  function setDriverValue(sc, id, v) {
    if (!DRIVERS[id]) return { ok: false, missing: ['driver không có: ' + id] };
    st(sc).drivers.values[id] = clamp(+v || 0, 0, 1);
    return { ok: true, id, value: st(sc).drivers.values[id] };
  }
  const getDriverValue = (sc, id) => st(sc).drivers.values[id] ?? 0;
  function applyDrivers(sc, p, values = {}) {
    const vals = { ...st(sc).drivers.values, ...values };
    const touched = [], missing = [], applied = [];
    for (const [id, d] of Object.entries(DRIVERS)) {
      const v = vals[id];
      if (v == null) continue;
      const vv = clamp(+v, 0, 1);
      if (d.kind === 'fingerForm') {
        const fa = HAND_FORMS[d.from], fb = HAND_FORMS[d.to];
        for (const s of ['L', 'R']) {
          for (const fn of ['Index', 'Middle', 'Ring', 'Pinky']) {
            const a = fa.angles[fn], b = fb.angles[fn];
            const deg = [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * vv);
            const r = enforceDipRule(deg);
            const ap = applyFingerAngles(sc, p, s, fn, r.angles);
            touched.push(...(ap.joints || [])); missing.push(...(ap.missing || []));
          }
          const tha = fa.thumb, thb = fb.thumb;
          const thDeg = [tha.mcp + (thb.mcp - tha.mcp) * vv, tha.ip + (thb.ip - tha.ip) * vv, tha.ip + (thb.ip - tha.ip) * vv];
          const ta = applyFingerAngles(sc, p, s, 'Thumb', thDeg);
          touched.push(...(ta.joints || [])); missing.push(...(ta.missing || []));
        }
        applied.push({ driver: id, value: vv, from: d.from, to: d.to });
      } else if (d.kind === 'thumbOpp') {
        const last = st(sc).drivers['last_' + id] || 0, target = d.from + (d.to - d.from) * vv;
        const delta = target - last;
        if (hasHAND2() && Math.abs(delta) > 1e-9) {
          for (const s of ['L', 'R']) { const r = HAND2.thumbOpposition(p, s, clamp(delta, -45, 45)); touched.push(...(r.joints || [])); missing.push(...(r.missing || [])); }
          st(sc).drivers['last_' + id] = target;
        } else if (!hasHAND2()) missing.push('driver ngón cái đối diện cần HAND2 (chưa nạp)');
        applied.push({ driver: id, value: vv, deg: +target.toFixed(1) });
      } else if (d.kind === 'spread') {
        // xoè giữ nguyên độ cong: đo góc hiện tại rồi áp lại kèm xoè mới
        for (const s of ['L', 'R']) for (const fn of ['Index', 'Middle', 'Ring', 'Pinky']) {
          const cur = measureFingerCurl(sc, p, s, fn);
          if (!cur) { missing.push(`ngón ${fn} ${s === 'L' ? 'trái' : 'phải'}`); continue; }
          const ap = applyFingerAngles(sc, p, s, fn, cur);
          touched.push(...(ap.joints || []));
          const sp = applyFingerSpread(sc, p, s, fn, d.from + (d.to - d.from) * vv);
          touched.push(...(sp.joints || [])); missing.push(...(sp.missing || []));
        }
        applied.push({ driver: id, value: vv, spreadDeg: +(d.from + (d.to - d.from) * vv).toFixed(1) });
      }
      st(sc).drivers.values[id] = vv;
    }
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing: [...new Set(missing)], applied };
  }

  /* ================= 5 · STRETCH GIỮ THỂ TÍCH ================= */
  /* Dùng lại IKFK3.stretchIK (guard — không có IKFK3 thì báo thiếu, không crash).
     Bù thể tích: coi chi là hình trụ V = A·L = const.
       L' = s·L  →  A' = A/s  →  bán kính tiết diện r' = r/√s.
       Hệ số co tiết diện (girthScale) = 1/√s ; diện tích tiết diện × 1/s.
     LƯU Ý: pose hiện tại chỉ có kênh xoay r + tịnh tiến t, KHÔNG có kênh tỉ lệ
     xương — nên girthScale chỉ được TÍNH + LƯU vào sc.constraints.stretch[key]
     (để renderer/export dùng khi có kênh scale), không thể ghi thẳng vào pose.
     Xem INTEGRATION-NEEDED trong báo cáo Đội F. */
  function stretchVolumePreserving(p, key, T, o = {}) {
    if (!hasIKFK3()) return { ok: false, missing: ['cần module IKFK3 (stretchIK) — chưa nạp'] };
    const sc = p.sc;
    const r = IKFK3.stretchIK(p, key, T, { maxStretch: o.maxStretch ?? 1.3, pole: o.pole || null, keepEnd: o.keepEnd });
    if (!r.ok) return r;
    const s = r.stretch || 1;
    const girthScale = 1 / Math.sqrt(s); // r' = r/√s → V' = (A/s)·(sL) = V
    st(sc).stretch[key] = { stretch: s, girthScale: +girthScale.toFixed(4), areaScale: +(1 / s).toFixed(4),
      formula: 'V = A·L = const; L\' = s·L → A\' = A/s → r\' = r/√s', at: Date.now() };
    return { ...r, volumePreserved: true, girthScale: +girthScale.toFixed(4), areaScale: +(1 / s).toFixed(4),
      formula: 'r\' = r / √s (tiết diện co theo 1/s, thể tích không đổi)',
      note: 'girthScale đã lưu vào sc.constraints.stretch[' + key + '] — pose không có kênh tỉ lệ xương nên chưa vẽ co tiết diện được (xem INTEGRATION-NEEDED)' };
  }
  const getStretchVolume = (sc, key) => st(sc).stretch[key] || null;

  /* ================= 6 · MIRROR (dùng lại RIG.mirrorMap) ================= */
  /* mirrorPose: gương toàn tư thế L↔R (dùng POSE.mirrorPose — đã dùng RIG.mirrorMap).
     mirrorControl: gương 1 control (CTRL2.mirrorControl khi có; fallback: gương
     khớp của control rồi chép sang bên đối xứng).
     checkSymmetry: đo sai số đối xứng L vs R (mm): so tư thế với bản gương của
     chính nó — tư thế đối xứng hoàn hảo thì sai số = 0. */
  function mirrorPose(sc, p) {
    if (typeof POSE === 'undefined' || !POSE.mirrorPose) return { ok: false, missing: ['cần module POSE (mirrorPose)'] };
    const m = POSE.mirrorPose(p);
    p.r = m.r; p.t = m.t;
    return { ok: true, joints: sc.joints.slice() };
  }
  function mirrorControl(sc, p, id) {
    if (typeof CTRL2 !== 'undefined' && CTRL2.mirrorControl) return CTRL2.mirrorControl(p, id);
    if (!hasRIG()) return { ok: false, missing: ['cần module CTRL2 hoặc RIG (mirrorMap)'] };
    const mm = RIG.mirrorMap(sc);
    const j = resolveJoint(sc, id);
    if (j == null) return { ok: false, missing: ['không tìm thấy khớp/control: ' + id] };
    const m = POSE.mirrorPose(p), mj = sc.joints[mm[sc.joints.indexOf(j)]];
    p.r[mj] = m.r[mj]; p.t[mj] = m.t[mj];
    return { ok: true, joints: [mj], note: 'fallback qua RIG.mirrorMap (CTRL2 chưa nạp)' };
  }
  function mirrorSide(sc, p, from = 'L') {
    if (typeof CTRL2 !== 'undefined' && CTRL2.mirrorSide) return CTRL2.mirrorSide(p, from);
    const m = POSE.mirrorPose(p), to = from === 'L' ? 'R' : 'L';
    const js = sc.joints.filter(j => SK.sideOf(sc.nodes[j].name) === to);
    for (const j of js) { p.r[j] = m.r[j]; p.t[j] = m.t[j]; }
    return { ok: true, from, to, joints: js };
  }
  function checkSymmetry(sc, p) {
    const m = POSE.mirrorPose(p);
    const W = POSE.world(p), Wm = POSE.world(m);
    let maxErr = 0, sum = 0, n = 0, worst = '';
    for (const j of sc.joints) {
      const a = M.m4pos(W[j]), b = M.m4pos(Wm[j]);
      const e = M.dist(a, b);
      sum += e; n++;
      if (e > maxErr) { maxErr = e; worst = jname(sc, j); }
    }
    return { ok: true, maxErrMm: +(maxErr * 1000).toFixed(2), meanErrMm: +(sum / Math.max(n, 1) * 1000).toFixed(2),
      worstJoint: worst, joints: n, note: '0 mm = đối xứng hoàn hảo (so tư thế với bản gương của chính nó)' };
  }

  /* ================= ÁP CHUNG + LƯU/TẢI ================= */
  /* applyConstraints: COPY_ROTATION → LIMIT_ROTATION (kẹp sau cùng để thắng).
     Đội tích hợp nối vào vòng đánh giá pose sau POSE.evalLayer, trước VIEW.poseW. */
  function applyConstraints(sc, p, o = {}) {
    const touched = new Set(), missing = [];
    const r1 = applyCopyRotation(sc, p); r1.joints.forEach(j => touched.add(j)); missing.push(...r1.missing);
    const r2 = applyLimitRotation(sc, p); r2.joints.forEach(j => touched.add(j)); missing.push(...r2.missing);
    let romRes = null;
    if (o.rom) { romRes = clampToROM(sc, p); }
    return { ok: true, joints: [...touched], clampedDeg: r2.clampedDeg, rom: romRes, missing: [...new Set(missing)] };
  }
  /* applyAll: drivers → copyRot → limitRot → ROM. Dùng khi phát lại 1 frame đầy đủ. */
  function applyAll(sc, p, values = {}, o = {}) {
    const touched = new Set(), missing = [];
    const rd = applyDrivers(sc, p, values); rd.joints.forEach(j => touched.add(j)); missing.push(...rd.missing);
    const rc = applyConstraints(sc, p, o); rc.joints.forEach(j => touched.add(j)); missing.push(...rc.missing);
    return { ok: true, joints: [...touched], drivers: rd.applied, clampedDeg: rc.clampedDeg, rom: rc.rom, missing: [...new Set(missing)] };
  }
  function exportJSON(sc) {
    const s = st(sc);
    return { version: 1, copyRot: JSON.parse(JSON.stringify(s.copyRot)), limitRot: JSON.parse(JSON.stringify(s.limitRot)),
      drivers: JSON.parse(JSON.stringify(s.drivers)), rom: JSON.parse(JSON.stringify(unifiedROM(sc))) };
  }
  function importJSON(sc, data) {
    if (!data || data.version !== 1) return { ok: false, missing: ['file constraints không đúng định dạng (version 1)'] };
    const s = st(sc);
    let n = 0; const missing = [];
    for (const c of (data.copyRot || [])) { const r = addCopyRotation(sc, c.targetName || c.target, c.sourceName || c.source, c.influence, c.axes, { id: c.id, on: c.on }); if (r.ok) n++; else missing.push(...(r.missing || [])); }
    for (const c of (data.limitRot || [])) { const r = addLimitRotation(sc, c.jointName || c.joint, c.axis, c.min, c.max, { id: c.id, on: c.on }); if (r.ok) n++; else missing.push(...(r.missing || [])); }
    if (data.drivers && data.drivers.values) Object.assign(s.drivers.values, data.drivers.values);
    return { ok: true, imported: n, missing };
  }

  /* ================= TỰ KIỂM ================= */
  function selfCheck(sc) {
    const checks = [];
    const ck = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: value == null ? '' : String(value), detail: detail || '' });
    try {
      const S = sc || null;
      if (!S) { ck('Có rig để kiểm', false, 'không có scene'); return { pass: 0, fail: 1, checks }; }
      const R = SK.roles(S);
      // 1 · COPY_ROTATION sống
      try {
        const p = POSE.fromRest(S);
        if (R.spine != null && R.chest != null) {
          POSE.setLocalEuler(p, R.spine, [30, 0, 0]);
          const before = POSE.localEuler(p, R.chest)[0];
          addCopyRotation(S, R.chest, R.spine, 0.5, 'x', { id: 'sc-copy' });
          applyCopyRotation(S, p);
          const after = POSE.localEuler(p, R.chest)[0];
          ck('COPY_ROTATION sống: spine xoay 30° → chest nhận 50% ≈ 15°', Math.abs(after - 15) <= 3, 'trước ' + before.toFixed(1) + '° → sau ' + after.toFixed(1) + '° (đích 15°)', 'influence 0,5 · trục x');
          removeCopyRotation(S, 'sc-copy');
        } else ck('COPY_ROTATION sống', false, 'thiếu spine/chest');
      } catch (e) { ck('COPY_ROTATION sống', false, e.message); }
      // 2 · LIMIT_ROTATION bản lề khuỷu (đặt 170° — 200° sẽ wrap về −160° trong
      // Euler XYZ của M.m3ToEuler nên không dùng làm đầu vào kiểm)
      try {
        const p = POSE.fromRest(S);
        if (R.lowerarm_L != null) {
          addLimitRotation(S, R.lowerarm_L, 'x', -5, 150, { id: 'sc-limit' });
          POSE.setLocalEuler(p, R.lowerarm_L, [170, 0, 0]);
          const before = POSE.localEuler(p, R.lowerarm_L)[0];
          const r = applyLimitRotation(S, p);
          const after = POSE.localEuler(p, R.lowerarm_L)[0];
          ck('LIMIT_ROTATION sống: khuỷu 170° → kẹp đúng 150°', Math.abs(after - 150) <= 0.5, 'trước ' + before.toFixed(1) + '° → sau ' + after.toFixed(1) + '° · đã kẹp ' + r.clampedDeg + '°', 'trục x · [-5, 150]');
          removeLimitRotation(S, 'sc-limit');
        } else ck('LIMIT_ROTATION sống', false, 'thiếu lowerarm_L');
      } catch (e) { ck('LIMIT_ROTATION sống', false, e.message); }
      // 3 · ROM thống nhất: có ghi chỗ lệch
      try {
        const rom = unifiedROM(S);
        ck('ROM thống nhất: ghi đủ chỗ lệch POSEX vs IKFK2/thật', rom.diffs.length >= 4, rom.diffs.length + ' chỗ lệch', rom.diffs.map(d => d.joint + ' ' + d.field + ': ' + JSON.stringify(d.chosen)).join(' · ').slice(0, 220));
        const neckOk = rom.table.neck && rom.table.neck[0] === -30 && rom.table.neck[1] === 30;
        ck('ROM thống nhất: cổ gập lấy giao nhau [-30, 30]', neckOk, JSON.stringify(rom.table.neck), 'POSEX [-45,50] ∩ IKFK2 [-30,30]');
      } catch (e) { ck('ROM thống nhất', false, e.message); }
      // 4 · driver nắm tay 1 nút + DIP ≈ 0,67 × PIP
      try {
        const p = POSE.fromRest(S);
        const r = applyDrivers(S, p, { fist: 1 });
        const idx = measureFingerCurl(S, p, 'L', 'Index');
        const mid = measureFingerCurl(S, p, 'L', 'Middle');
        const dipOk = idx && mid && Math.abs(idx[2] - DIP_RATIO * idx[1]) <= 3 && Math.abs(mid[2] - DIP_RATIO * mid[1]) <= 3;
        ck('Driver nắm tay 1 nút: DIP ≈ 0,67 × PIP', !!dipOk,
          idx && mid ? 'trỏ [' + idx.map(v => v.toFixed(0)).join('/') + ']° · giữa [' + mid.map(v => v.toFixed(0)).join('/') + ']° (đích trỏ [80/95/64], giữa [85/100/67])' : 'không đo được ngón',
          (r.missing || []).join('; '));
      } catch (e) { ck('Driver nắm tay 1 nút', false, e.message); }
      // 5 · preset kiếm chỉ: duỗi CẢ trỏ + giữa
      try {
        const p = POSE.fromRest(S);
        const r = applyHandForm(S, p, 'L', 'sword_finger');
        const idx = measureFingerCurl(S, p, 'L', 'Index'), mid = measureFingerCurl(S, p, 'L', 'Middle'), ring = measureFingerCurl(S, p, 'L', 'Ring');
        const ok = idx && mid && ring && idx[0] <= 5 && idx[1] <= 5 && mid[0] <= 5 && mid[1] <= 5 && ring[0] >= 70;
        ck('Preset kiếm chỉ: trỏ + giữa duỗi (≈0°), áp út gập (≈85°)', !!ok,
          idx && mid && ring ? 'trỏ [' + idx.map(v => v.toFixed(0)).join('/') + '] · giữa [' + mid.map(v => v.toFixed(0)).join('/') + '] · áp út [' + ring.map(v => v.toFixed(0)).join('/') + ']' : 'không đo được',
          (r.missing || []).join('; '));
      } catch (e) { ck('Preset kiếm chỉ', false, e.message); }
      // 6 · mirror L↔R: tư thế sau gương phải KHỚP BẢN GƯƠNG đã tính trước (so từng
      // khớp, mm). LƯU Ý: checkSymmetry() đo "tư thế lệch đối xứng bao nhiêu" —
      // con số này BẤT BIẾN khi gương toàn bộ (gương 1 tư thế lệch vẫn lệch y vậy,
      // chỉ đổi bên), nên KHÔNG dùng nó làm "trước/sau gương".
      try {
        const p = POSE.fromRest(S);
        if (R.upperarm_L != null && R.upperarm_R != null) {
          POSE.setLocalEuler(p, R.upperarm_L, [0, 0, 40]);
          const expected = POSE.mirrorPose(p);
          mirrorPose(S, p);
          let maxErr = 0;
          const W = POSE.world(p), We = POSE.world(expected);
          for (const j of S.joints) maxErr = Math.max(maxErr, M.dist(M.m4pos(W[j]), M.m4pos(We[j])));
          const armR = POSE.localEuler(p, R.upperarm_R);
          ck('Mirror L↔R: tư thế sau gương khớp bản gương đã tính (≤ 2 mm)', maxErr * 1000 <= 2,
            'lệch tối đa ' + (maxErr * 1000).toFixed(2) + ' mm · tay phải Z ' + armR[2].toFixed(1) + '° (gương của trái +40°)', 'POSE.mirrorPose qua RIG.mirrorMap');
        } else ck('Mirror L↔R', false, 'thiếu upperarm_L/R');
      } catch (e) { ck('Mirror L↔R', false, e.message); }
      // 7 · stretch giữ thể tích (cần IKFK3)
      try {
        if (hasIKFK3() && typeof IKFK3.descOf === 'function' && IKFK3.descOf(S, 'armL')) {
          const p = POSE.fromRest(S), W = POSE.world(p), d = IKFK3.descOf(S, 'armL');
          const root = M.m4pos(W[d.joints[0]]), dir = M.norm(M.sub(M.m4pos(W[d.joints[d.joints.length - 1]]), root));
          const rest = IKFK3.restLen(S, d);
          const T = M.add(root, M.scl(dir, rest * 1.2));
          const r = stretchVolumePreserving(p, 'armL', T, {});
          const girthOk = r.ok && Math.abs(r.girthScale - 1 / Math.sqrt(1.2)) <= 0.01;
          ck('Stretch giữ thể tích: dài 120% → tiết diện co 1/√1,2 ≈ 0,913', !!girthOk,
            r.ok ? 'stretch ' + r.stretch + ' · girthScale ' + r.girthScale + ' · diện tích ×' + r.areaScale : (r.missing || []).join('; '),
            'công thức r\' = r/√s');
        } else ck('Stretch giữ thể tích', false, 'không có IKFK3/descOf armL — bỏ qua (guard)');
      } catch (e) { ck('Stretch giữ thể tích', false, e.message); }
      // 8 · xương thiếu không crash
      try {
        const r1 = addCopyRotation(S, 'xuong_khong_co', 'spine', 1);
        const r2 = addLimitRotation(S, 'xuong_khong_co', 'x', 0, 90);
        ck('Xương thiếu: trả {ok:false, missing} chứ không crash', r1.ok === false && r2.ok === false, 'copy: ' + (r1.missing || []).join('; ') + ' · limit: ' + (r2.missing || []).join('; '));
      } catch (e) { ck('Xương thiếu không crash', false, e.message); }
    } catch (e) { checks.push({ name: 'selfCheck crash', ok: false, value: e.message, detail: '' }); }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { st, resolveJoint,
    addCopyRotation, removeCopyRotation, setCopyRotationOn, setCopyRotationInfluence, listCopyRotations, applyCopyRotation,
    addLimitRotation, removeLimitRotation, setLimitRotationOn, listLimitRotations, addHingeDefaults, applyLimitRotation,
    unifiedROM, clampToROM, REAL_FINGER_MAX,
    DIP_RATIO, HAND_FORMS, enforceDipRule, applyFingerAngles, applyFingerSpread, applyHandForm, measureFingerCurl, checkDipRatio,
    DRIVERS, listDrivers, setDriverValue, getDriverValue, applyDrivers,
    stretchVolumePreserving, getStretchVolume,
    mirrorPose, mirrorControl, mirrorSide, checkSymmetry,
    applyConstraints, applyAll, exportJSON, importJSON, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.CONSTRAINTS = CONSTRAINTS;
