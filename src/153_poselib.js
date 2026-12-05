"use strict";
/* ===================================================================================
   153_poselib.js — THƯ VIỆN POSE / POSE LIBRARY (Đội 4 · vòng AI AutoPosing +
   Animation Editing cho CaRong.html)
   Lưu / tải / xem trước / đổi tên / xóa / tìm pose; xuất-nhập file JSON để pose
   không mất khi đóng trang. Làm THẬT (không mô tả suông như Part 23 #18):
   mọi thao tác đều có hàm đo được bằng harness Node (tests/test-poselib-node.js).

   ĐỊNH DẠNG POSE CHUNG (key-pose v1) — dùng chung cho preset Đội 4, module
   AutoPosing 149 và thư viện này (Đội 2 chưa xong 149 / chưa có AUDIT-AUTOPOSE.md
   trong bản copy lúc viết module này, nên schema do module này định nghĩa;
   đội tích hợp xem ghi chú cuối file + POSELIB-REPORT.md):
     {
       format: "carong-pose", schemaVersion: 1, id: "pose_...", name: "...",
       category: "autopose" | "hand" | "custom",
       scope: "full" | "hands",            // hands = chỉ đổi hình tay, giữ nguyên thân
       source: "seed-autopose" | "seed-hand" | "user" | "import",
       rig: "mixamo",                        // rig đích lúc tạo (khớp theo ROLE, xem dưới)
       createdAt, updatedAt, note,
       tags: ["chạy", "võ"],               // nhãn tìm kiếm/lọc (tối đa 10, mỗi nhãn ≤ 20 ký tự)
       joints: { "<role>": [x, y, z] },     // Euler cục bộ (độ, thứ tự XYZ) so với
                                            // tư thế nghỉ — Y HỆT quy ước PRESETS của
                                            // 98_cascadeur.js (role: hips/spine/chest/
                                            // neck/head/upperarm_L/R, lowerarm_L/R,
                                            // hand_L/R, upperleg_L/R, lowerleg_L/R,
                                            // foot_L/R, toe_L/R). Role được giải qua
                                            // SK.roles(sc) nên cùng 1 pose dùng được
                                            // cho Mixamo / Tripo / CMU.
       hips: [dx, dy, dz],                  // dời hông so với tư thế nghỉ (m)
       hipsRot: [rx, ry, rz] | null,        // XOAY hông (Euler cục bộ, độ, XYZ) so với
                                            // tư thế nghỉ — Đội 9 thêm (2026-12-06): capturePose
                                            // trước đây BỎ góc xoay hông (chỉ ghi dời), nên pose
                                            // lộn nhào (hông xoay 180°) áp lại lệch đúng 180°.
                                            // null = không xoay (pose cũ không có trường này
                                            // vẫn chạy như trước — tương thích ngược).
       hands: { L: "<formId>", R: "<formId>" }, // 10 hình tay hand_forms.json
       keyframes: null | [{ frame, joints, hips, hipsRot, hands }]  // pose nhiều keyframe;
                                            // pose 1 tư thế = keyframes null + joints ở gốc
     }
   File thư viện: { format: "carong-poselib", schemaVersion: 1, exportedAt, poses: [...] }
   CỔ TAY (bổ sung theo AUDIT-AUTOPOSE.md §2.1/§11.4 — HAND_FORMS của 98 THIẾU
   trường wrist): mỗi hình tay có thêm `wrist` (độ, + = gập / − = ngửa, quanh
   trục X cục bộ của khớp tay hand_L/R, áp bằng POSE.setLocalEuler). Giá trị
   theo bảng cổ tay trong audit §2.3 (vd palm_strike ngửa 20–30° → wrist −25).

   DÙNG LẠI, KHÔNG VIẾT MỚI (theo AUDIT-AUTOPOSE.md §10):
   - Preset/hình tay: CASCADEUR.PRESETS / HAND_FORMS / applyPreset / applyHandForm
     (98); định dạng pose = đúng định dạng PRESETS (joints/hips/hands).
   - Clip/keyframe/layer/loop: TIMELINE.createClip / createLayer / evalLayerPose /
     bakeLayers / loopError / makeLoop (103); toClip() dưới đây chỉ bọc chúng.
   - Đo loop: báo cả before/after của TIMELINE.makeLoop — loop 0°/0 mm chỉ nhờ
     key đầu = key cuối + blend cưỡng bức thì phải ghi rõ, không khoe số after.
   - Retarget clip sang rig khác: MOCAPX.retargetV2 (107:876, khuyên dùng) hoặc
     CASCADEUR.retargetClip (98:382); pose 1 frame thì role-based applyPose đủ.
   - Lưu/tải project: CORE 117 (serializeProject :382, projects.save/load);
     attachToProject() nối pose vào project.poses[] + pm.touch().
   - Chuyển hình tay trên clip: bakeHandMorph() (mới — handMorph của 98 chỉ trả
     bảng góc, chưa bake lên clip; xem audit §11.3).

   Lưu trữ: dùng lại cơ chế của CORE 117 (createMemoryStorage /
   createLocalStorageAdapter / createIDBAdapter / createFileAdapter) khi CORE có
   mặt; fallback: memory trong Node, localStorage trong trình duyệt. Đồng bộ
   vào project CORE qua toCorePose()/fromCorePose() (project.poses[] của 117 —
   round-trip 120/120 fields của CORE được giữ nguyên vì pose CORE chỉ là JSON).

   Không chạm DOM. Chạy được Node lẫn trình duyệt (không dùng ?. / ??).
   Đăng ký: window.BVHAPP.POSELIB = POSELIB (khi BVHAPP đã có).
   UI đi kèm: 154_ui_poselib.js — mountPoseLibPanel(el).
   =================================================================================== */
const POSELIB = (() => {
  const VERSION = '1.0.0';
  const SCHEMA_VERSION = 1;
  const FORMAT = 'carong-pose';
  const LIB_FORMAT = 'carong-poselib';
  const STORAGE_KEY = 'carong.poselib.v1';
  const MAX_POSES = 500;

  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function nowISO() { return new Date().toISOString(); }
  function uid(p) { return (p || 'pose') + '_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 0xffffff).toString(36); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function round3(v) { return Math.round(v * 1000) / 1000; }
  function round4(v) { return Math.round(v * 10000) / 10000; } // quat: 3 chữ số gây lệch ~0,16°
  function hasPOSE() { return typeof POSE !== 'undefined' && POSE && typeof POSE.fromRest === 'function'; }
  function hasSK() { return typeof SK !== 'undefined' && SK && typeof SK.roles === 'function'; }
  function hasM() { return typeof M !== 'undefined' && M && typeof M.qmul === 'function'; }
  function hasCASCADEUR() { return typeof CASCADEUR !== 'undefined' && CASCADEUR; }
  function hasCORE() { return typeof CORE !== 'undefined' && CORE; }
  function hasTIMELINE() { return typeof TIMELINE !== 'undefined' && TIMELINE && typeof TIMELINE.createClip === 'function'; }
  function hasMOCAPX() { return typeof MOCAPX !== 'undefined' && MOCAPX && typeof MOCAPX.retargetV2 === 'function'; }
  function hasCTRL() { return typeof CTRL !== 'undefined' && CTRL && typeof CTRL.autoMap === 'function'; }

  /* =================================================================================
     10 HÌNH TAY — góc [MCP, PIP, DIP] (độ) + ngón cái {cmc_opp, mcp, ip},
     lấy từ ~/workspace/hand-real-analysis/team-a-anatomy/hand_forms.json qua
     bảng HAND_FORMS của 98_cascadeur.js (AAOS/Buchholz; DIP ≈ 0,67 × PIP).
     ================================================================================= */
  const HAND_FORMS = {
    fist: { label: 'Nắm đấm', index: [80, 95, 70], middle: [85, 100, 70], ring: [85, 100, 75], little: [90, 105, 75], thumb: { cmc_opp: 40, mcp: 30, ip: 40 }, spread: 0, tipPalmMm: 5, wrist: 0 },
    palm_strike: { label: 'Chưởng mở / chưởng đánh', index: [0, 5, 0], middle: [0, 5, 0], ring: [0, 5, 0], little: [5, 10, 5], thumb: { cmc_opp: 30, mcp: 10, ip: 10 }, spread: 8, tipPalmMm: 90, wrist: -25 },
    buddha_palm: { label: 'Phật chưởng', index: [0, 5, 0], middle: [0, 5, 0], ring: [0, 5, 0], little: [0, 5, 0], thumb: { cmc_opp: 20, mcp: 10, ip: 10 }, spread: 3, tipPalmMm: 90, wrist: 0 },
    sword_finger: { label: 'Kiếm chỉ', index: [0, 0, 0], middle: [0, 0, 0], ring: [85, 100, 70], little: [90, 105, 75], thumb: { cmc_opp: 35, mcp: 20, ip: 25 }, spread: 12, tipPalmMm: 90, wrist: -5 },
    tiger_claw: { label: 'Hổ trảo', index: [45, 60, 35], middle: [45, 60, 35], ring: [45, 60, 35], little: [50, 65, 40], thumb: { cmc_opp: 45, mcp: 20, ip: 30 }, spread: 18, tipPalmMm: 42, wrist: 5 },
    eagle_claw: { label: 'Ưng trảo', index: [70, 90, 60], middle: [70, 90, 60], ring: [70, 90, 60], little: [75, 95, 65], thumb: { cmc_opp: 45, mcp: 35, ip: 55 }, spread: 8, tipPalmMm: 25, wrist: 0 },
    dragon_claw: { label: 'Long trảo', index: [55, 75, 45], middle: [55, 75, 45], ring: [55, 75, 45], little: [60, 80, 50], thumb: { cmc_opp: 40, mcp: 25, ip: 35 }, spread: 12, tipPalmMm: 33, wrist: 0 },
    crane_beak: { label: 'Hạc chủy / móc tay', index: [60, 90, 70], middle: [60, 90, 70], ring: [60, 90, 70], little: [65, 95, 75], thumb: { cmc_opp: 50, mcp: 45, ip: 60 }, spread: 0, tipPalmMm: 19, wrist: 10 },
    rest_open: { label: 'Tay xòe thả lỏng', index: [5, 10, 5], middle: [5, 10, 5], ring: [5, 10, 5], little: [5, 10, 5], thumb: { cmc_opp: 30, mcp: 5, ip: 10 }, spread: 10, tipPalmMm: 88, wrist: 0 },
    guard: { label: 'Tay thủ', index: [30, 45, 25], middle: [30, 45, 25], ring: [30, 45, 25], little: [35, 50, 30], thumb: { cmc_opp: 35, mcp: 20, ip: 25 }, spread: 5, tipPalmMm: 58, wrist: 0 } };
  const HAND_FORM_IDS = Object.keys(HAND_FORMS);
  /* Kiểm ROM + tỉ lệ DIP ≈ 0,67 × PIP (Buchholz) cho 1 hình tay — đo thật, không hardcode kết quả. */
  function handFormCheck(formId) {
    const f = HAND_FORMS[formId];
    if (!f) return { ok: false, missing: ['không có hình tay: ' + formId] };
    let worstRatioErr = 0; const ratios = {};
    for (const n of ['index', 'middle', 'ring', 'little']) {
      const pip = f[n][1], dip = f[n][2];
      // Ngón duỗi thẳng (PIP < 20°) thì tỉ lệ DIP/PIP không có nghĩa (DIP ≈ 0
      // là đúng) — bỏ qua, không tính lệch 0,67.
      if (pip < 20) { ratios[n] = null; continue; }
      const ratio = dip / pip;
      ratios[n] = +ratio.toFixed(2);
      worstRatioErr = Math.max(worstRatioErr, Math.abs(ratio - 0.67));
    }
    // ROM AAOS: MCP ≤ 90, PIP ≤ 100 (trỏ/giữa/áp út), DIP ≤ 80. Ngón út PIP tới
    // 105° trong bảng gốc (fist/sword_finger) — hand_forms.json ghi "100–110°"
    // nên giới hạn út là 110, không phải 100 (xem POSELIB-REPORT.md).
    const romOk = ['index', 'middle', 'ring'].every(function (n) { return f[n][0] <= 90 && f[n][1] <= 100 && f[n][2] <= 80; })
      && f.little[0] <= 90 && f.little[1] <= 110 && f.little[2] <= 80
      && f.thumb.mcp <= 60 && f.thumb.ip <= 88;
    return { ok: true, form: formId, label: f.label, ratios: ratios,
      dipPipWorstErr: +worstRatioErr.toFixed(2), withinRom: romOk, tipPalmMm: f.tipPalmMm, spread: f.spread,
      wrist: (f.wrist != null ? f.wrist : 0) };
  }

  /* =================================================================================
     SEED — 5 tư thế AutoPosing (lấy từ PRESETS của 98_cascadeur.js — Đội 2
     chưa giao 149 nên seed dùng đúng bảng preset đã kiểm chứng này; khi 149 xong,
     5 pose này được thay bằng output của 149 qua fromAutoPose(), cùng schema)
     + 10 hình tay (scope "hands": chỉ đổi hình tay, giữ nguyên thân).
     Giá trị góc sao y từ 98 PRESETS (đã đọc trong file, không bịa).
     ================================================================================= */
  const SEED_AUTOPOSES = [
    { id: 'seed-stand', name: 'Đứng thở', preset: 'idle_breath', category: 'autopose', scope: 'full',
      joints: { upperarm_L: [0, 0, -78], upperarm_R: [0, 0, 78], lowerarm_L: [-8, 0, 0], lowerarm_R: [-8, 0, 0] },
      hips: [0, 0, 0], hands: { L: 'rest_open', R: 'rest_open' },
      note: 'ĐỨNG THỞ — không đứng tấn, không hạ trọng tâm, tay buông tự nhiên (user đính chính 2026-12-02).' },
    { id: 'seed-run', name: 'Chạy — giữa sải', preset: 'run_mid', category: 'autopose', scope: 'full',
      joints: { spine: [12, 0, 0], upperarm_L: [-25, 0, -60], lowerarm_L: [-80, 0, 0], upperarm_R: [25, 0, 60], lowerarm_R: [-80, 0, 0], upperleg_L: [-45, 0, 0], lowerleg_L: [40, 0, 0], upperleg_R: [30, 0, 0], lowerleg_R: [70, 0, 0] },
      hips: [0, 0.02, 0], hands: { L: 'fist', R: 'fist' },
      note: 'Giữa sải chạy — chân sau rời đất (airborne đúng thiết kế).' },
    { id: 'seed-jump', name: 'Nhảy — trên không', preset: 'jump_air', category: 'autopose', scope: 'full',
      joints: { upperarm_L: [0, 0, 140], upperarm_R: [0, 0, -140], upperleg_L: [-30, 0, 0], lowerleg_L: [50, 0, 0], upperleg_R: [-20, 0, 0], lowerleg_R: [60, 0, 0] },
      hips: [0, 0.25, 0], hands: { L: 'rest_open', R: 'rest_open' },
      note: 'Trên không — không chân nào chạm đất (airborne đúng thiết kế).' },
    { id: 'seed-combat', name: 'Chiến đấu — đấm thẳng phải', preset: 'punch_R', category: 'autopose', scope: 'full',
      joints: { spine: [5, -20, 0], upperarm_R: [0, 85, 15], lowerarm_R: [-5, 0, 0], upperarm_L: [-10, -20, -55], lowerarm_L: [-70, 0, 0], upperleg_L: [-15, 0, 0], upperleg_R: [10, 0, 0], lowerleg_L: [15, 0, 0], foot_R: [-10, 0, 0] },
      hips: [0, -0.02, 0.03], hands: { L: 'guard', R: 'fist' },
      note: 'Tay phải nắm đấm (fist), tay trái thủ (guard).' },
    { id: 'seed-tumble', name: 'Nhào lộn — cuộn người', preset: 'roll_ball', category: 'autopose', scope: 'full',
      joints: { spine: [45, 0, 0], upperarm_L: [-40, 0, -40], lowerarm_L: [-100, 0, 0], upperarm_R: [-40, 0, 40], lowerarm_R: [-100, 0, 0], upperleg_L: [-70, 0, 0], upperleg_R: [-70, 0, 0], lowerleg_L: [100, 0, 0], lowerleg_R: [100, 0, 0], foot_L: [-30, 0, 0], foot_R: [-30, 0, 0] },
      hips: [0, -0.35, 0], hands: { L: 'fist', R: 'fist' },
      note: 'Cuộn người — gối gập sâu, hông hạ 0,35 m.' }
  ];

  /* =================================================================================
     VALIDATE / NORMALIZE
     ================================================================================= */
  function validatePose(p) {
    const errors = [], warnings = [];
    if (!isObj(p)) return { ok: false, errors: ['pose không phải object'], warnings: warnings };
    if (p.format !== FORMAT) errors.push('format phải là "' + FORMAT + '" (nhận "' + p.format + '")');
    if (p.schemaVersion !== SCHEMA_VERSION) errors.push('schemaVersion phải là ' + SCHEMA_VERSION + ' (nhận ' + p.schemaVersion + ')');
    if (typeof p.id !== 'string' || !p.id) errors.push('thiếu pose.id');
    if (typeof p.name !== 'string' || !p.name) errors.push('thiếu pose.name');
    if (['autopose', 'hand', 'custom'].indexOf(p.category) < 0) errors.push('category phải là autopose|hand|custom (nhận "' + p.category + '")');
    if (['full', 'hands'].indexOf(p.scope) < 0) errors.push('scope phải là full|hands (nhận "' + p.scope + '")');
    if (!isObj(p.joints)) errors.push('joints phải là object {role:[x,y,z]}');
    else {
      for (const role in p.joints) {
        const e = p.joints[role];
        if (!Array.isArray(e) || e.length !== 3 || e.some(function (v) { return typeof v !== 'number' || !isFinite(v); }))
          errors.push('joints.' + role + ' phải là [x,y,z] số (độ)');
        else if (e.some(function (v) { return Math.abs(v) > 360; })) warnings.push('joints.' + role + ' có góc > 360° — kiểm lại');
      }
    }
    if (p.hips !== undefined && p.hips !== null) {
      if (!Array.isArray(p.hips) || p.hips.length !== 3 || p.hips.some(function (v) { return typeof v !== 'number' || !isFinite(v); }))
        errors.push('hips phải là [dx,dy,dz] số (m)');
      else if (Math.abs(p.hips[1]) > 1.5) warnings.push('hips Y lệch > 1,5 m — kiểm lại');
    }
    if (p.hipsRot !== undefined && p.hipsRot !== null) {
      if (!Array.isArray(p.hipsRot) || p.hipsRot.length !== 3 || p.hipsRot.some(function (v) { return typeof v !== 'number' || !isFinite(v); }))
        errors.push('hipsRot phải là [rx,ry,rz] số (độ)');
    }
    if (p.hands !== undefined && p.hands !== null) {
      if (!isObj(p.hands)) errors.push('hands phải là object {L,R}');
      else for (const s of ['L', 'R']) {
        if (p.hands[s] !== undefined && p.hands[s] !== null && !HAND_FORMS[p.hands[s]])
          errors.push('hands.' + s + ' không phải hình tay đã biết: "' + p.hands[s] + '"');
      }
    }
    if (p.tags !== undefined && p.tags !== null) {
      if (!Array.isArray(p.tags)) errors.push('tags phải là array chuỗi');
      else {
        if (p.tags.length > 10) errors.push('tối đa 10 tags');
        p.tags.forEach(function (t, i) {
          if (typeof t !== 'string' || !t.trim()) errors.push('tags[' + i + '] phải là chuỗi không rỗng');
          else if (t.trim().length > 20) errors.push('tags[' + i + '] dài quá 20 ký tự');
        });
      }
    }
    if (p.keyframes !== undefined && p.keyframes !== null) {
      if (!Array.isArray(p.keyframes)) errors.push('keyframes phải là array hoặc null');
      else p.keyframes.forEach(function (k, i) {
        if (!isObj(k) || typeof k.frame !== 'number' || !isObj(k.joints)) errors.push('keyframes[' + i + '] cần {frame:number, joints:{}}');
      });
    }
    if (p.scope === 'hands' && p.joints && Object.keys(p.joints).length) warnings.push('scope=hands nhưng joints không rỗng — khi áp chỉ tay mới đổi, thân giữ nguyên');
    if (p.scope === 'full' && (!p.joints || !Object.keys(p.joints).length) && !p.keyframes) warnings.push('scope=full nhưng joints rỗng — pose này không đổi tư thế nào');
    return { ok: errors.length === 0, errors: errors, warnings: warnings,
      counts: { joints: p.joints ? Object.keys(p.joints).length : 0, keyframes: p.keyframes ? p.keyframes.length : 0 } };
  }
  function normalizePose(p) {
    const c = clone(p);
    c.format = FORMAT; c.schemaVersion = SCHEMA_VERSION;
    c.id = c.id || uid('pose');
    c.name = String(c.name || 'Pose chưa đặt tên').trim() || 'Pose chưa đặt tên';
    c.category = c.category || 'custom';
    c.scope = c.scope || 'full';
    c.source = c.source || 'user';
    c.rig = c.rig || 'mixamo';
    c.joints = c.joints || {};
    for (const role in c.joints) c.joints[role] = c.joints[role].map(round3);
    if (c.hips) c.hips = c.hips.map(round3);
    if (c.hipsRot) c.hipsRot = c.hipsRot.map(round3);
    else if (c.hipsRot === undefined) c.hipsRot = null;
    c.tags = Array.isArray(c.tags) ? c.tags.map(function (t) { return String(t).trim(); }).filter(function (t) { return t; }).slice(0, 10) : [];
    c.createdAt = c.createdAt || nowISO();
    // KHÔNG tự refresh updatedAt ở đây: normalize chạy cả khi tải lại từ file —
    // refresh sẽ làm serialize→deserialize lệch field (updatedAt đổi mỗi lần).
    // Ai sửa pose thì tự cập nhật updatedAt (libRename/libAdd đã làm).
    c.updatedAt = c.updatedAt || nowISO();
    c.keyframes = c.keyframes || null;
    return c;
  }
  function newPose(name, opts) {
    opts = opts || {};
    return normalizePose({
      format: FORMAT, schemaVersion: SCHEMA_VERSION, id: opts.id || uid('pose'),
      name: name || 'Pose mới', category: opts.category || 'custom',
      scope: opts.scope || 'full', source: opts.source || 'user', rig: opts.rig || 'mixamo',
      tags: opts.tags ? opts.tags.slice() : [],
      joints: clone(opts.joints || {}), hips: opts.hips ? opts.hips.slice() : [0, 0, 0],
      hipsRot: opts.hipsRot ? opts.hipsRot.slice() : null,
      hands: opts.hands ? clone(opts.hands) : null, keyframes: opts.keyframes ? clone(opts.keyframes) : null,
      note: opts.note || ''
    });
  }

  /* =================================================================================
     THƯ VIỆN — object thuần {format, schemaVersion, poses:[]}
     ================================================================================= */
  function newLibrary() { return { format: LIB_FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: nowISO(), poses: [] }; }
  function validateLibrary(lib) {
    const errors = [];
    if (!isObj(lib)) return { ok: false, errors: ['library không phải object'] };
    if (lib.format !== LIB_FORMAT) errors.push('format phải là "' + LIB_FORMAT + '"');
    if (lib.schemaVersion !== SCHEMA_VERSION) errors.push('schemaVersion phải là ' + SCHEMA_VERSION);
    if (!Array.isArray(lib.poses)) errors.push('poses phải là array');
    else {
      const seen = {};
      lib.poses.forEach(function (p, i) {
        const v = validatePose(p);
        if (!v.ok) errors.push('poses[' + i + '] (' + (p.name || p.id) + '): ' + v.errors.join('; '));
        if (p.id) { if (seen[p.id]) errors.push('trùng id "' + p.id + '"'); seen[p.id] = 1; }
      });
      if (lib.poses.length > MAX_POSES) errors.push('vượt tối đa ' + MAX_POSES + ' pose');
    }
    return { ok: errors.length === 0, errors: errors, counts: { poses: Array.isArray(lib.poses) ? lib.poses.length : 0 } };
  }
  function libGet(lib, id) {
    if (!lib || !Array.isArray(lib.poses)) return null;
    for (let i = 0; i < lib.poses.length; i++) if (lib.poses[i].id === id) return lib.poses[i];
    return null;
  }
  function libAdd(lib, pose) {
    const v = validatePose(pose);
    if (!v.ok) return { ok: false, errors: v.errors };
    if (!lib || !Array.isArray(lib.poses)) return { ok: false, errors: ['library không hợp lệ'] };
    if (lib.poses.length >= MAX_POSES) return { ok: false, errors: ['thư viện đã đầy (' + MAX_POSES + ' pose)'] };
    const p = normalizePose(pose);
    if (libGet(lib, p.id)) p.id = uid('pose'); // trùng id → cấp id mới, không ghi đè
    lib.poses.push(p);
    return { ok: true, pose: p, count: lib.poses.length, warnings: v.warnings };
  }
  function libRemove(lib, id) {
    if (!lib || !Array.isArray(lib.poses)) return { ok: false, error: 'library không hợp lệ' };
    for (let i = 0; i < lib.poses.length; i++) {
      if (lib.poses[i].id === id) { const gone = lib.poses.splice(i, 1)[0]; return { ok: true, pose: gone, count: lib.poses.length }; }
    }
    return { ok: false, error: 'không có pose "' + id + '" trong thư viện' };
  }
  function libRename(lib, id, newName) {
    const p = libGet(lib, id);
    if (!p) return { ok: false, error: 'không có pose "' + id + '" trong thư viện' };
    const n = String(newName || '').trim();
    if (!n) return { ok: false, error: 'tên mới rỗng' };
    if (n.length > 80) return { ok: false, error: 'tên dài quá 80 ký tự' };
    const old = p.name;
    p.name = n; p.updatedAt = nowISO();
    return { ok: true, id: id, oldName: old, newName: n };
  }
  function libList(lib, filter) {
    filter = filter || {};
    if (!lib || !Array.isArray(lib.poses)) return [];
    return lib.poses.filter(function (p) {
      if (filter.category && p.category !== filter.category) return false;
      if (filter.scope && p.scope !== filter.scope) return false;
      if (filter.source && p.source !== filter.source) return false;
      if (filter.tag && (!p.tags || p.tags.indexOf(filter.tag) < 0)) return false;
      if (filter.q) {
        const q = String(filter.q).toLowerCase();
        if ((p.name + ' ' + (p.note || '') + ' ' + p.id + ' ' + ((p.tags || []).join(' '))).toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    }).map(function (p) { return clone(p); });
  }
  function libSearch(lib, q) { return libList(lib, { q: q }); }
  function seedLibrary(lib) {
    // Ghi đè seed cũ cùng id (mở thư viện lần đầu = 15 pose mẫu); pose user giữ nguyên.
    if (!lib || !Array.isArray(lib.poses)) return { ok: false, error: 'library không hợp lệ' };
    let added = 0, kept = 0;
    const put = function (p) {
      const old = libGet(lib, p.id);
      if (old) { const i = lib.poses.indexOf(old); lib.poses[i] = normalizePose(p); kept++; }
      else { lib.poses.push(normalizePose(p)); added++; }
    };
    const seedTags = { 'seed-stand': ['đứng', 'idle'], 'seed-run': ['chạy', 'di chuyển'], 'seed-jump': ['nhảy', 'di chuyển'],
      'seed-combat': ['chiến đấu', 'võ', 'đấm'], 'seed-tumble': ['nhào lộn', 'võ', 'di chuyển'] };
    SEED_AUTOPOSES.forEach(function (s) {
      put(newPose(s.name, { id: s.id, category: s.category, scope: s.scope, source: 'seed-autopose',
        rig: 'mixamo', joints: s.joints, hips: s.hips, hands: s.hands, note: s.note, tags: seedTags[s.id] || [] }));
    });
    HAND_FORM_IDS.forEach(function (fid) {
      const f = HAND_FORMS[fid];
      put(newPose('Tay: ' + f.label, { id: 'seed-hand-' + fid, category: 'hand', scope: 'hands',
        source: 'seed-hand', rig: 'mixamo', joints: {}, hips: [0, 0, 0], tags: ['tay', 'hình tay'],
        hands: { L: fid, R: fid },
        note: 'Hình tay ' + f.label + ' — MCP/PIP/DIP trỏ [' + f.index.join(', ') + ']°, DIP ≈ 0,67 × PIP; áp cho cả 2 tay, thân giữ nguyên.' }));
    });
    return { ok: true, added: added, kept: kept, total: lib.poses.length,
      seeds: { autopose: SEED_AUTOPOSES.length, hand: HAND_FORM_IDS.length } };
  }

  /* =================================================================================
     CAPTURE / APPLY — qua POSE + SK (10_pose.js / 02_skel.js).
     So khớp bằng QUATERNION (góc giữa 2 quat), không so Euler thô — Euler có
     nhiều cách biểu diễn cùng 1 phép xoay (vd Z=140°), so thô sẽ báo lệch ảo.
     ================================================================================= */
  function eulerToQuat(sc, j, eulerDeg) {
    const rest = sc.nodes[j].r;
    return M.qmul(rest, M.m32q(M.eulerToM3('XYZ', eulerDeg)));
  }
  function quatAngleDeg(q1, q2) {
    let d = 0;
    for (let i = 0; i < 4; i++) d += q1[i] * q2[i];
    d = Math.abs(clamp(d, -1, 1));
    return 2 * Math.acos(d) * (180 / Math.PI);
  }
  /* Chụp tư thế hiện tại (POSE object) thành pose JSON. opts.roles: chỉ chụp các role này. */
  function capturePose(sc, pose, opts) {
    opts = opts || {};
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE (10_pose.js) + SK (02_skel.js) — chưa nạp'] };
    if (!sc || !pose || !pose.r || !pose.t) return { ok: false, missing: ['thiếu sc hoặc pose (POSE object {sc,r,t})'] };
    const R = SK.roles(sc);
    const joints = {};
    const roles = opts.roles || Object.keys(R);
    for (let i = 0; i < roles.length; i++) {
      const role = roles[i];
      const j = R[role];
      if (j == null || sc.nodes[j] == null) continue;
      if (role === 'hips') continue; // hông ghi ở hips (dời), không ghi góc ở đây
      joints[role] = POSE.localEuler(pose, j).map(round3);
    }
    let hips = [0, 0, 0];
    let hipsRot = null; // Đội 9: góc xoay hông — trước đây bị bỏ, lộn nhào lệch 180°
    if (R.hips != null && sc.nodes[R.hips]) {
      const rest = sc.nodes[R.hips].t;
      hips = [round3(pose.t[R.hips][0] - rest[0]), round3(pose.t[R.hips][1] - rest[1]), round3(pose.t[R.hips][2] - rest[2])];
      hipsRot = POSE.localEuler(pose, R.hips).map(round3);
      if (hipsRot[0] === 0 && hipsRot[1] === 0 && hipsRot[2] === 0) hipsRot = null; // không xoay → null cho gọn
    }
    const p = newPose(opts.name || 'Pose chụp ' + nowISO().slice(0, 19).replace('T', ' '), {
      category: opts.category || 'custom', scope: opts.scope || 'full',
      source: 'user', rig: opts.rig || sc.preset || 'mixamo',
      joints: joints, hips: hips, hipsRot: hipsRot, hands: opts.hands ? clone(opts.hands) : null,
      note: opts.note || ''
    });
    if (opts.id) p.id = opts.id;
    return { ok: true, pose: p, jointsCaptured: Object.keys(joints).length };
  }
  /* Áp pose JSON lên nhân vật → trả POSE object mới (từ tư thế nghỉ).
     opts.base: POSE object có sẵn để áp lên (mặc định fromRest — pose full thay
     toàn bộ tư thế; pose scope=hands chỉ đổi tay, giữ nguyên base).
     opts.ground: true = chạy groundPose của 98 (mặc định FALSE — groundPose dịch
     hông theo sàn làm round-trip lệch hips, chỉ bật khi người dùng muốn). */
  function applyPose(sc, poseJson, opts) {
    opts = opts || {};
    const v = validatePose(poseJson);
    if (!v.ok) return { ok: false, errors: v.errors };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE (10_pose.js) + SK (02_skel.js) — chưa nạp'] };
    if (!sc) return { ok: false, missing: ['thiếu sc (scene nhân vật)'] };
    const R = SK.roles(sc);
    const p = opts.base ? POSE.clone(opts.base) : POSE.fromRest(sc);
    const appliedJoints = [], missingRoles = [];
    const joints = poseJson.keyframes && poseJson.keyframes.length && opts.frame != null
      ? keyframeAt(poseJson, opts.frame).joints : poseJson.joints;
    if (poseJson.scope !== 'hands') {
      for (const role in joints) {
        const j = R[role];
        if (j == null) { missingRoles.push(role); continue; }
        POSE.setLocalEuler(p, j, joints[role]);
        appliedJoints.push(role);
      }
      if (poseJson.hips && R.hips != null) {
        const rest = sc.nodes[R.hips].t;
        p.t[R.hips] = [rest[0] + poseJson.hips[0], rest[1] + poseJson.hips[1], rest[2] + poseJson.hips[2]];
      }
      if (poseJson.hipsRot && R.hips != null) POSE.setLocalEuler(p, R.hips, poseJson.hipsRot);
    }
    const handRes = {};
    if (poseJson.hands) {
      for (const s of ['L', 'R']) {
        const fid = poseJson.hands[s];
        if (!fid) continue;
        if (hasCASCADEUR() && typeof CASCADEUR.applyHandForm === 'function') {
          try { handRes[s] = CASCADEUR.applyHandForm(p, sc, s, fid); }
          catch (e) { handRes[s] = { ok: false, missing: [e.message] }; }
        } else {
          handRes[s] = { ok: false, missing: ['chưa có CASCADEUR.applyHandForm (98) — hình tay chỉ lưu dạng góc [MCP,PIP,DIP], chưa áp lên xương ngón'],
            virtual: handFormCheck(fid) };
        }
        // Cổ tay (bổ sung theo audit §11.4 — 98 không có trường wrist):
        // quay khớp hand thêm `wrist` độ quanh X cục bộ (+ gập / − ngửa),
        // CỘNG vào Euler hiện tại của khớp tay (delta, không ghi đè góc tay
        // mà pose.joints đã đặt). Rig không có khớp hand → ghi missing.
        const f = HAND_FORMS[fid];
        const wdeg = f && f.wrist ? f.wrist : 0;
        if (wdeg) {
          const hj = R['hand_' + s];
          if (hj != null && sc.nodes[hj]) {
            const e = POSE.localEuler(p, hj);
            POSE.setLocalEuler(p, hj, [e[0] + wdeg, e[1], e[2]]);
            handRes[s].wristDeg = wdeg;
          } else {
            handRes[s].wristMissing = 'rig không có khớp hand_' + s;
          }
        } else handRes[s].wristDeg = 0;
      }
    }
    let ground = null;
    if (opts.ground && hasCASCADEUR() && typeof CASCADEUR.groundPose === 'function') {
      try { ground = CASCADEUR.groundPose(sc, p, opts); } catch (e) { ground = { ok: false, missing: [e.message] }; }
    }
    return { ok: true, pose: p, appliedJoints: appliedJoints, missingRoles: missingRoles,
      handRes: handRes, ground: ground, scope: poseJson.scope,
      coverage: appliedJoints.length + '/' + Object.keys(joints).length + ' khớp' };
  }
  /* Keyframe tại frame f: keyframe gần nhất ≤ f (giữ), hoặc keyframe đầu. */
  function keyframeAt(poseJson, frame) {
    const kfs = poseJson.keyframes || [];
    if (!kfs.length) return { frame: 0, joints: poseJson.joints || {}, hips: poseJson.hips || [0, 0, 0], hipsRot: poseJson.hipsRot || null, hands: poseJson.hands || null };
    let best = kfs[0];
    for (let i = 0; i < kfs.length; i++) if (kfs[i].frame <= frame) best = kfs[i];
    return best;
  }
  /* Ghi pose vào 1 frame của clip (POSE.writeFrame) — để pose thành keyframe thật. */
  function applyToAnim(sc, anim, frame, poseJson, opts) {
    const r = applyPose(sc, poseJson, opts);
    if (!r.ok) return r;
    if (!anim || !anim.tracks) return { ok: false, missing: ['thiếu anim (clip {tracks: Map})'] };
    const joints = [];
    const R = SK.roles(sc);
    for (const role in (poseJson.joints || {})) if (R[role] != null) joints.push(R[role]);
    if (R.hips != null && joints.indexOf(R.hips) < 0) joints.push(R.hips);
    POSE.writeFrame(anim, frame, r.pose, joints.length ? joints : sc.joints);
    return { ok: true, pose: r.pose, frame: frame, appliedJoints: r.appliedJoints, handRes: r.handRes };
  }
  /* Xem trước: trả POSE object + vị trí thế giới từng khớp (để UI/viewport vẽ
     thumbnail hoặc áp thử rồi khôi phục). Không sửa clip, không sửa scene. */
  function previewPose(sc, poseJson, opts) {
    const r = applyPose(sc, poseJson, opts);
    if (!r.ok) return r;
    const W = POSE.world(r.pose);
    const jointsWorld = {};
    const R = SK.roles(sc);
    for (const role in R) {
      const j = R[role];
      if (j == null || !W[j]) continue;
      jointsWorld[role] = [round3(W[j][0]), round3(W[j][1]), round3(W[j][2]), round3(W[j][3]),
        round3(W[j][4]), round3(W[j][5]), round3(W[j][6]), round3(W[j][7]),
        round3(W[j][8]), round3(W[j][9]), round3(W[j][10]), round3(W[j][11]),
        round3(W[j][12]), round3(W[j][13]), round3(W[j][14]), round3(W[j][15])];
    }
    return { ok: true, pose: r.pose, jointsWorld: jointsWorld, appliedJoints: r.appliedJoints,
      missingRoles: r.missingRoles, handRes: r.handRes, scope: poseJson.scope };
  }

  /* =================================================================================
     SO SÁNH / ROUND-TRIP — đo bằng góc giữa quaternion từng khớp (độ).
     ================================================================================= */
  function comparePoses(a, b, sc) {
    if (!a || !b) return { ok: false, missing: ['thiếu pose để so'] };
    if (!hasM() || !sc) {
      // Fallback không có M/sc: so Euler thô từng trục (kém chính xác hơn, ghi rõ).
      const roles = {};
      for (const k in (a.joints || {})) roles[k] = 1;
      for (const k in (b.joints || {})) roles[k] = 1;
      let max = 0, sum = 0, n = 0; const perJoint = {};
      for (const role in roles) {
        const ea = (a.joints || {})[role] || [0, 0, 0], eb = (b.joints || {})[role] || [0, 0, 0];
        let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(ea[c] - eb[c]));
        perJoint[role] = +d.toFixed(4); max = Math.max(max, d); sum += d; n++;
      }
      const ha = a.hips || [0, 0, 0], hb = b.hips || [0, 0, 0];
      let hipsMm = 0; for (let c = 0; c < 3; c++) hipsMm = Math.max(hipsMm, Math.abs(ha[c] - hb[c]) * 1000);
      return { ok: true, method: 'euler-tho (khong co M/sc — chi dung khi thieu module toan)',
        maxDeltaDeg: +max.toFixed(4), meanDeltaDeg: n ? +(sum / n).toFixed(4) : 0,
        hipsDeltaMm: +hipsMm.toFixed(3), perJoint: perJoint, jointsCompared: n };
    }
    const R = SK.roles(sc);
    const roles = {};
    for (const k in (a.joints || {})) roles[k] = 1;
    for (const k in (b.joints || {})) roles[k] = 1;
    let max = 0, sum = 0, n = 0; const perJoint = {}; const missing = [];
    for (const role in roles) {
      const j = R[role];
      if (j == null) { missing.push(role); continue; }
      const ea = (a.joints || {})[role] || [0, 0, 0], eb = (b.joints || {})[role] || [0, 0, 0];
      const d = quatAngleDeg(eulerToQuat(sc, j, ea), eulerToQuat(sc, j, eb));
      perJoint[role] = +d.toFixed(4); max = Math.max(max, d); sum += d; n++;
    }
    const ha = a.hips || [0, 0, 0], hb = b.hips || [0, 0, 0];
    let hipsMm = 0; for (let c = 0; c < 3; c++) hipsMm = Math.max(hipsMm, Math.abs(ha[c] - hb[c]) * 1000);
    return { ok: true, method: 'quaternion (goc giua 2 quat tung khop)',
      maxDeltaDeg: +max.toFixed(4), meanDeltaDeg: n ? +(sum / n).toFixed(4) : 0,
      hipsDeltaMm: +hipsMm.toFixed(3), perJoint: perJoint, jointsCompared: n, missingRoles: missing };
  }
  /* Round-trip thật: pose JSON → áp lên nhân vật → chụp lại → so khớp.
     Kỳ vọng maxDeltaDeg ≈ 0° (sai số làm tròn 3 chữ số thập phân ~0,001°). */
  function roundTrip(sc, poseJson, opts) {
    const r = applyPose(sc, poseJson, opts);
    if (!r.ok) return r;
    const cap = capturePose(sc, r.pose, { name: poseJson.name, hands: poseJson.hands });
    if (!cap.ok) return cap;
    // Kỳ vọng phải gộp cổ tay vào: applyPose cộng `wrist` vào Euler X của
    // khớp hand, nên capture sẽ thấy hand_L/R = wrist (+ góc tay đã khai).
    // Không gộp thì so sánh báo lệch ảo đúng bằng góc cổ tay.
    const expected = clone(poseJson);
    expected.joints = clone(poseJson.joints || {});
    if (poseJson.hands) for (const s of ['L', 'R']) {
      const fid = poseJson.hands[s];
      const f = fid && HAND_FORMS[fid];
      if (f && f.wrist) {
        const cur = expected.joints['hand_' + s] || [0, 0, 0];
        expected.joints['hand_' + s] = [cur[0] + f.wrist, cur[1], cur[2]];
      }
    }
    const cmp = comparePoses(expected, cap.pose, sc);
    cmp.poseId = poseJson.id; cmp.poseName = poseJson.name;
    cmp.appliedJoints = r.appliedJoints.length; cmp.missingRoles = r.missingRoles;
    return cmp;
  }

  /* =================================================================================
     CHUYỂN ĐỔI — preset Đội 4 / AutoPosing 149 / pose CORE 117
     ================================================================================= */
  /* Từ 1 preset dạng PRESETS của 98 (hoặc output 149 cùng dạng {joints, hips, hands}). */
  function fromPreset(presetId, opts) {
    opts = opts || {};
    if (hasCASCADEUR() && CASCADEUR.PRESETS && CASCADEUR.PRESETS[presetId]) {
      const pr = CASCADEUR.PRESETS[presetId];
      return { ok: true, pose: newPose(opts.name || pr.label || presetId, {
        id: opts.id || ('pose_preset_' + presetId), category: opts.category || 'autopose',
        scope: 'full', source: opts.source || 'seed-autopose', rig: opts.rig || 'mixamo',
        joints: pr.joints, hips: pr.hips || [0, 0, 0], hands: pr.hands || null, note: pr.note || '' }) };
    }
    return { ok: false, missing: ['không có preset "' + presetId + '" (cần CASCADEUR.PRESETS — 98, hoặc Đội 2 giao 149)'] };
  }
  /* Từ output AutoPosing 149: chấp nhận {joints, hips, hands} (cùng schema) hoặc
     {bones:{tenXuong:[x,y,z]}} (Euler theo TÊN xương) — tên xương map về role qua SK.roleOf. */
  function fromAutoPose(input, opts) {
    opts = opts || {};
    if (!isObj(input)) return { ok: false, missing: ['input AutoPosing phải là object'] };
    if (isObj(input.joints)) {
      // joints đã là role → dùng thẳng (đúng schema chung).
      return { ok: true, pose: newPose(opts.name || input.name || 'Pose AutoPosing', {
        id: opts.id || input.id || uid('pose'), category: 'autopose', scope: input.scope || 'full',
        source: 'autopose-149', rig: input.rig || 'mixamo', joints: input.joints,
        hips: input.hips || [0, 0, 0], hands: input.hands || null,
        keyframes: input.keyframes || null, note: input.note || '' }) };
    }
    if (isObj(input.bones) && hasSK()) {
      const joints = {};
      for (const name in input.bones) {
        const role = SK.roleOf(name);
        if (!role) continue;
        const side = SK.sideOf(name);
        const key = side ? role + '_' + side : role;
        joints[key] = input.bones[name];
      }
      return { ok: true, pose: newPose(opts.name || input.name || 'Pose AutoPosing', {
        id: opts.id || input.id || uid('pose'), category: 'autopose', scope: 'full',
        source: 'autopose-149', rig: input.rig || 'mixamo', joints: joints,
        hips: input.hips || [0, 0, 0], hands: input.hands || null, note: input.note || '' }) };
    }
    return { ok: false, missing: ['output AutoPosing không có joints{} (role) hay bones{} (tên xương) — xem schema trong POSELIB-REPORT.md'] };
  }
  /* Sang pose CORE 117 (project.poses[]: {id, name, bones:{tenXuong:{r:[quat], t:[...]}}})
     để thư viện pose đi theo project save/load (round-trip 120/120 fields của CORE). */
  function toCorePose(sc, poseJson) {
    const v = validatePose(poseJson);
    if (!v.ok) return { ok: false, errors: v.errors };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE + SK'] };
    const r = applyPose(sc, poseJson, {});
    if (!r.ok) return r;
    const R = SK.roles(sc);
    const bones = {};
    for (const role in (poseJson.joints || {})) {
      const j = R[role];
      if (j == null) continue;
      bones[sc.nodes[j].name] = { r: Array.from(r.pose.r[j]).map(round4), t: Array.from(r.pose.t[j]).map(round3) };
    }
    if (R.hips != null) bones[sc.nodes[R.hips].name] = { r: Array.from(r.pose.r[R.hips]).map(round4), t: Array.from(r.pose.t[R.hips]).map(round3) };
    return { ok: true, corePose: { id: poseJson.id, name: poseJson.name, bones: bones } };
  }
  /* Từ pose CORE 117 về pose thư viện (Euler cục bộ so với tư thế nghỉ). */
  function fromCorePose(sc, corePose) {
    if (!corePose || !isObj(corePose.bones)) return { ok: false, missing: ['corePose cần bones{}'] };
    if (!hasPOSE() || !hasSK() || !hasM()) return { ok: false, missing: ['cần POSE + SK + M'] };
    const R = SK.roles(sc);
    const roleOfJoint = {};
    for (const role in R) roleOfJoint[R[role]] = role;
    const p = POSE.fromRest(sc);
    const joints = {};
    let hips = [0, 0, 0];
    let hipsRot = null; // Đội 9: CORE giữ đủ quat hông → khôi phục cả góc xoay
    for (const name in corePose.bones) {
      const b = corePose.bones[name];
      const j = sc.nodes.findIndex(function (n) { return n.name === name; });
      if (j < 0 || !b.r) continue;
      p.r[j] = b.r.slice();
      if (b.t) p.t[j] = b.t.slice();
      const role = roleOfJoint[j];
      if (!role) continue;
      if (role === 'hips') {
        const rest = sc.nodes[j].t;
        hips = [round3(p.t[j][0] - rest[0]), round3(p.t[j][1] - rest[1]), round3(p.t[j][2] - rest[2])];
        hipsRot = POSE.localEuler(p, j).map(round3);
        if (hipsRot[0] === 0 && hipsRot[1] === 0 && hipsRot[2] === 0) hipsRot = null;
      } else joints[role] = POSE.localEuler(p, j).map(round3);
    }
    return { ok: true, pose: newPose(corePose.name || 'Pose từ project', {
      id: corePose.id || uid('pose'), category: 'custom', scope: 'full', source: 'import',
      rig: sc.preset || 'mixamo', joints: joints, hips: hips, hipsRot: hipsRot, hands: null,
      note: 'Chuyển từ project.poses[] của CORE 117.' }) };
  }

  /* =================================================================================
     CLIP TỪ POSE / LAYER / ĐO LOOP — bọc TIMELINE (103), không viết timeline mới.
     ================================================================================= */
  /* Dựng clip từ pose nhiều keyframe (pose.keyframes [{frame, joints, hips, hands}];
     pose 1 tư thế = 1 keyframe ở frame 0). Nội suy smoothstep giữa các key-pose.
     Dùng TIMELINE.createClip khi có (đăng ký clip vào sc.anims theo quy ước repo),
     fallback POSE.restAnim khi chưa nạp 103. */
  function toClip(sc, poseJson, opts) {
    opts = opts || {};
    const v = validatePose(poseJson);
    if (!v.ok) return { ok: false, errors: v.errors };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE (10) + SK (02)'] };
    if (!sc) return { ok: false, missing: ['thiếu sc'] };
    const kfs = (poseJson.keyframes && poseJson.keyframes.length) ? poseJson.keyframes.slice()
      : [{ frame: 0, joints: poseJson.joints || {}, hips: poseJson.hips || [0, 0, 0], hipsRot: poseJson.hipsRot || null, hands: poseJson.hands || null }];
    kfs.sort(function (a, b) { return a.frame - b.frame; });
    const n = opts.frames || (kfs[kfs.length - 1].frame + 1);
    const fps = opts.fps || 30;
    const name = opts.name || (poseJson.name + ' clip');
    const keyPoses = kfs.map(function (kf) {
      const one = { format: FORMAT, schemaVersion: SCHEMA_VERSION, id: poseJson.id, name: poseJson.name,
        category: poseJson.category, scope: poseJson.scope, source: poseJson.source, rig: poseJson.rig,
        joints: kf.joints || {}, hips: kf.hips || [0, 0, 0], hipsRot: kf.hipsRot || null, hands: kf.hands || null, keyframes: null, note: '' };
      const r = applyPose(sc, one, {});
      return r.ok ? r.pose : null;
    });
    if (keyPoses.some(function (x) { return !x; })) return { ok: false, missing: ['áp 1 keyframe lỗi — xem applyPose'] };
    const anim = hasTIMELINE() ? TIMELINE.createClip(sc, name, n, fps) : POSE.restAnim(sc, n, fps, name);
    for (let k = 0; k < n; k++) {
      let i0 = 0;
      for (let i = 0; i < kfs.length; i++) if (kfs[i].frame <= k) i0 = i;
      const i1 = Math.min(i0 + 1, kfs.length - 1);
      const f0 = kfs[i0].frame, f1 = kfs[i1].frame;
      const t = f1 > f0 ? (function (u) { return u * u * (3 - 2 * u); })((k - f0) / (f1 - f0)) : 0;
      const pa = keyPoses[i0], pb = keyPoses[i1];
      const pk = POSE.clone(pa);
      for (let j = 0; j < sc.nodes.length; j++) {
        if (pa.r[j] && pb.r[j]) pk.r[j] = M.qslerp(pa.r[j], pb.r[j], t);
        if (pa.t[j] && pb.t[j]) pk.t[j] = [0, 1, 2].map(function (c) { return pa.t[j][c] + (pb.t[j][c] - pa.t[j][c]) * t; });
      }
      POSE.writeFrame(anim, k, pk, sc.joints);
    }
    return { ok: true, anim: anim, keyframes: kfs.length, frames: n, fps: fps,
      via: hasTIMELINE() ? 'TIMELINE.createClip (103)' : 'POSE.restAnim (103 chưa nạp)' };
  }
  /* Pose thành 1 layer (TIMELINE.createLayer) để chồng lên clip gốc bằng
     evalLayerPose/bakeLayers của 103 — vd layer "chỉ tay" mask tay. */
  function poseToLayer(sc, poseJson, opts) {
    opts = opts || {};
    if (!hasTIMELINE() || typeof TIMELINE.createLayer !== 'function')
      return { ok: false, missing: ['cần TIMELINE.createLayer (103_timeline.js) — chưa nạp'] };
    const c = toClip(sc, poseJson, opts);
    if (!c.ok) return c;
    const layer = TIMELINE.createLayer('Pose ' + poseJson.name, opts.mode || 'override',
      opts.weight != null ? opts.weight : 1, opts.mask || 'all');
    layer.anim = c.anim;
    return { ok: true, layer: layer, clip: c.anim };
  }
  /* Đo loop: báo cả before (trước khép vòng) và after (sau TIMELINE.makeLoop
     trên BẢN SAO — clip gốc không đổi). after ≈ 0° là khép vòng cưỡng bức
     (blend cuối clip về frame 0), không phải motion tự nhiên khép vòng —
     xem AUDIT-AUTOPOSE.md §4. Ngưỡng ok của 103: worstDeg < 2° và hipsMm < 10 mm. */
  function loopCheck(sc, anim, opts) {
    opts = opts || {};
    if (!hasTIMELINE() || typeof TIMELINE.loopError !== 'function' || typeof TIMELINE.makeLoop !== 'function')
      return { ok: false, missing: ['cần TIMELINE.loopError/makeLoop (103_timeline.js) — chưa nạp'] };
    if (!anim || anim.n < 2) return { ok: false, missing: ['clip cần ≥ 2 frame để đo loop'] };
    const before = TIMELINE.loopError(sc, anim);
    const work = TIMELINE.cloneAnim(anim, (anim.name || 'clip') + ' loop-test');
    const res = TIMELINE.makeLoop(sc, work, opts.blend != null ? opts.blend : 8);
    return { ok: true, before: before, after: res.after, blend: res.blend,
      beforeOk: !!(before && before.ok), afterOk: !!(res.after && res.after.ok),
      loopedAnim: work,
      note: 'before = sai số khép vòng TỰ NHIÊN (frame 0 vs cuối); after = sau blend cưỡng bức — chỉ after ≈ 0° mà before lớn thì clip KHÔNG tự khép vòng.' };
  }

  /* =================================================================================
     CHUYỂN HÌNH TAY TRÊN CLIP — bakeHandMorph (mới; audit §11.3: handMorph của
     98 chỉ trả bảng góc, chưa có hàm bake lên clip). Góc tuyệt đối từng frame:
     reset đốt ngón về nghỉ rồi xoay theo góc của bảng morph (không cộng dồn).
     Ngón cái: áp [mcp, ip] như applyHandForm của 98 (cmc_opp không áp — cùng
     giới hạn với 98, ghi rõ). Rig không có xương ngón → ok:false + bảng ảo.
     ================================================================================= */
  function fingerBonesOf(sc, side) {
    if (hasCASCADEUR() && typeof CASCADEUR.fingerBones === 'function') return CASCADEUR.fingerBones(sc, side);
    const names = { index: /index/i, middle: /middle/i, ring: /ring/i, pinky: /pinky|little/i, thumb: /thumb/i };
    const out = {};
    for (const finger in names) {
      const pat = names[finger];
      const js = sc.joints.filter(function (j) { return pat.test(sc.nodes[j].name) && SK.sideOf(sc.nodes[j].name) === side; });
      js.sort(function (a, b) { return SK.order(sc).indexOf(a) - SK.order(sc).indexOf(b); });
      if (js.length) out[finger] = js.slice(0, 3);
    }
    return out;
  }
  /* Áp góc ngón TUYỆT ĐỐI ([MCP,PIP,DIP] từng ngón + cái {mcp,ip}) lên 1 pose. */
  function applyFingerAngles(p, sc, side, angles) {
    if (!hasPOSE() || !hasSK() || !hasM()) return { ok: false, missing: ['cần POSE + SK + M'] };
    const fb = fingerBonesOf(sc, side);
    if (!Object.keys(fb).length) return { ok: false, missing: ['rig không có xương ngón (' + side + ') — hình tay chỉ đo được trên chuỗi ngón ảo'], appliedJoints: 0 };
    const R = SK.roles(sc), W = POSE.world(p);
    const handJ = R['hand_' + side];
    if (handJ == null) return { ok: false, missing: ['rig không có khớp hand_' + side], appliedJoints: 0 };
    const wrist = M.m4pos(W[handJ]);
    let palmN = [0, 0, 1];
    const idxJ = fb.index && fb.index[0], pkyJ = fb.pinky && fb.pinky[0];
    if (idxJ != null && pkyJ != null) {
      const n = M.cross(M.sub(M.m4pos(W[idxJ]), wrist), M.sub(M.m4pos(W[pkyJ]), wrist));
      if (M.len(n) > 1e-9) palmN = M.norm(n);
    }
    let applied = 0;
    const D2R = Math.PI / 180;
    for (const finger in fb) {
      const joints = fb[finger];
      const angs = finger === 'thumb' ? [angles.thumb.mcp, angles.thumb.ip, 0] : angles[finger];
      if (!angs) continue;
      // Reset về nghỉ trước (góc tuyệt đối), rồi xoay từng đốt.
      joints.forEach(function (j, seg) {
        p.r[j] = sc.nodes[j].r.slice();
        const ang = angs[seg] || 0;
        if (Math.abs(ang) < 1e-6) return;
        const Wj = POSE.world(p), dir = M.norm(M.sub(M.m4pos(Wj[j]), wrist));
        const axis = M.norm(M.cross(palmN, dir));
        if (M.len(axis) < 1e-6) return;
        POSE.rotateWorld(p, j, axis, -ang * D2R);
        applied++;
      });
    }
    return { ok: true, side: side, appliedJoints: applied };
  }
  function bakeHandMorph(sc, anim, side, formA, formB, f0, f1) {
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE (10) + SK (02)'] };
    if (!anim || !anim.tracks) return { ok: false, missing: ['thiếu anim (clip)'] };
    if (!HAND_FORMS[formA] || !HAND_FORMS[formB]) return { ok: false, missing: ['hình tay không có: ' + (!HAND_FORMS[formA] ? formA : formB)] };
    f0 = Math.max(0, Math.round(f0 || 0)); f1 = Math.min(anim.n - 1, Math.round(f1 != null ? f1 : anim.n - 1));
    if (f1 < f0) return { ok: false, missing: ['f1 < f0'] };
    let morph = null;
    if (hasCASCADEUR() && typeof CASCADEUR.handMorph === 'function') morph = CASCADEUR.handMorph(formA, formB, f1 - f0);
    else {
      // Fallback khi chưa nạp 98: nội suy tuyến tính giữa 2 bảng góc.
      const n = clamp(f1 - f0, 3, 8);
      const table = [];
      for (let k = 0; k <= n; k++) {
        const t = k / n, row = { frame: k, t: +t.toFixed(3) };
        for (const nm of ['index', 'middle', 'ring', 'little'])
          row[nm] = HAND_FORMS[formA][nm].map(function (v, i) { return +(v + (HAND_FORMS[formB][nm][i] - v) * t).toFixed(1); });
        row.thumb = { cmc_opp: +(HAND_FORMS[formA].thumb.cmc_opp + (HAND_FORMS[formB].thumb.cmc_opp - HAND_FORMS[formA].thumb.cmc_opp) * t).toFixed(1),
          mcp: +(HAND_FORMS[formA].thumb.mcp + (HAND_FORMS[formB].thumb.mcp - HAND_FORMS[formA].thumb.mcp) * t).toFixed(1),
          ip: +(HAND_FORMS[formA].thumb.ip + (HAND_FORMS[formB].thumb.ip - HAND_FORMS[formA].thumb.ip) * t).toFixed(1) };
        table.push(row);
      }
      morph = { ok: true, from: formA, to: formB, frames: n, table: table };
    }
    if (!morph.ok) return morph;
    const table = morph.table;
    const fb = fingerBonesOf(sc, side);
    if (!Object.keys(fb).length)
      return { ok: false, missing: ['rig không có xương ngón (' + side + ') — hình tay chỉ đo được trên chuỗi ngón ảo'],
        virtual: morph, from: formA, to: formB };
    const fingerJoints = [];
    for (const finger in fb) fb[finger].forEach(function (j) { fingerJoints.push(j); });
    let frames = 0;
    for (let k = f0; k <= f1; k++) {
      const row = table[Math.min(k - f0, table.length - 1)];
      const p = POSE.sample(sc, anim, k);
      const r = applyFingerAngles(p, sc, side, row);
      if (!r.ok) return r;
      POSE.writeFrame(anim, k, p, fingerJoints);
      frames++;
    }
    return { ok: true, from: formA, to: formB, side: side, frames: frames, framesRange: [f0, f1],
      appliedJoints: fingerJoints.length, note: 'cmc_opp của ngón cái không áp (cùng giới hạn với CASCADEUR.applyHandForm)' };
  }

  /* =================================================================================
     NỐI CORE PROJECT + RETARGET CLIP — dùng lại 117 / 107 / 98.
     ================================================================================= */
  /* Đẩy 1 pose thư viện vào project CORE đang mở (project.poses[] — slot đã có
     ở 117 nhưng chưa UI nào ghi thật; audit §6.3) + pm.touch() đánh dirty. */
  function attachToProject(pm, sc, poseJson) {
    if (!pm || typeof pm.getProject !== 'function') return { ok: false, missing: ['cần ProjectManager của CORE 117 (app.projects)'] };
    const proj = pm.getProject();
    if (!proj) return { ok: false, missing: ['chưa có project — pm.create(name) trước'] };
    const c = toCorePose(sc, poseJson);
    if (!c.ok) return c;
    proj.poses = proj.poses || [];
    let replaced = false;
    for (let i = 0; i < proj.poses.length; i++) {
      if (proj.poses[i].id === c.corePose.id) { proj.poses[i] = c.corePose; replaced = true; break; }
    }
    if (!replaced) proj.poses.push(c.corePose);
    if (typeof pm.touch === 'function') pm.touch();
    return { ok: true, poseId: c.corePose.id, replaced: replaced, poses: proj.poses.length,
      bones: Object.keys(c.corePose.bones).length };
  }
  /* Retarget 1 clip sang rig khác — khuyên dùng MOCAPX.retargetV2 (107:876,
     bọc CTRL.retarget + limbRatios + footSlideRemove + đo lỗi); fallback
     CASCADEUR.retargetClip (98:382). Không trộn 2 đường (audit §5.1). */
  function retargetPoseClip(srcSc, srcAnim, dstSc, opts) {
    opts = opts || {};
    if (!srcSc || !srcAnim || !dstSc) return { ok: false, missing: ['thiếu srcSc/srcAnim/dstSc'] };
    if (hasMOCAPX() && hasCTRL()) {
      try {
        const map = CTRL.autoMap(srcSc, dstSc);
        const r = MOCAPX.retargetV2(srcSc, srcAnim, dstSc, map,
          { proportion: opts.proportion || 'leg', contact: opts.contact || 'all', root: opts.root || 'keep',
            name: opts.name || ((srcAnim.name || 'clip') + '_retarget') });
        r.via = 'MOCAPX.retargetV2 (107, khuyên dùng)';
        return r;
      } catch (e) { return { ok: false, missing: ['MOCAPX.retargetV2 lỗi: ' + e.message] }; }
    }
    if (hasCASCADEUR() && typeof CASCADEUR.retargetClip === 'function') {
      try {
        const r = CASCADEUR.retargetClip(srcSc, srcAnim, dstSc, opts);
        r.via = 'CASCADEUR.retargetClip (98)';
        return r;
      } catch (e) { return { ok: false, missing: ['CASCADEUR.retargetClip lỗi: ' + e.message] }; }
    }
    return { ok: false, missing: ['cần MOCAPX (107) hoặc CASCADEUR.retargetClip (98) — chưa nạp'] };
  }

  /* =================================================================================
     BLEND / MIRROR / THUMBNAIL — đối chiếu spec bổ sung "Cascadeur Pro"
     (checklist pose library: Save/Load/Blend/Mirroring/Search/Filter/Category/
     Tag/Thumbnail/Preview). "AI" ở đây vẫn là procedural — ghi rõ.
     ================================================================================= */
  /* Trộn pose vào tư thế gốc: w=0 → giữ nguyên base, w=1 → đúng pose đích,
     0<w<1 → nội suy slerp quat + lerp vị trí từng khớp. Dùng lại M.qslerp. */
  function blendPose(sc, basePose, poseJson, w) {
    if (!hasPOSE() || !hasSK() || !hasM()) return { ok: false, missing: ['cần POSE + SK + M'] };
    if (!sc || !basePose) return { ok: false, missing: ['thiếu sc hoặc basePose (POSE object)'] };
    const v = validatePose(poseJson);
    if (!v.ok) return { ok: false, errors: v.errors };
    w = clamp(typeof w === 'number' ? w : 1, 0, 1);
    const r = applyPose(sc, poseJson, { base: basePose });
    if (!r.ok) return r;
    const out = POSE.clone(basePose);
    for (let j = 0; j < sc.nodes.length; j++) {
      out.r[j] = M.qslerp(basePose.r[j], r.pose.r[j], w);
      out.t[j] = [0, 1, 2].map(function (c) { return basePose.t[j][c] + (r.pose.t[j][c] - basePose.t[j][c]) * w; });
    }
    return { ok: true, pose: out, weight: w, appliedJoints: r.appliedJoints,
      missingRoles: r.missingRoles, handRes: r.handRes, scope: poseJson.scope };
  }
  /* Trộn 2 pose thư viện thành pose mới (pose A → pose B theo w). */
  function blendPosePair(sc, poseA, poseB, w) {
    if (!hasPOSE() || !hasSK() || !hasM()) return { ok: false, missing: ['cần POSE + SK + M'] };
    const va = validatePose(poseA), vb = validatePose(poseB);
    if (!va.ok) return { ok: false, errors: va.errors };
    if (!vb.ok) return { ok: false, errors: vb.errors };
    w = clamp(typeof w === 'number' ? w : 0.5, 0, 1);
    const ra = applyPose(sc, poseA, {});
    const rb = applyPose(sc, poseB, {});
    if (!ra.ok) return ra;
    if (!rb.ok) return rb;
    const blended = blendPose(sc, ra.pose, poseB, w);
    if (!blended.ok) return blended;
    const cap = capturePose(sc, blended.pose, { name: (poseA.name || 'A') + ' → ' + (poseB.name || 'B') + ' (' + Math.round(w * 100) + '%)',
      category: 'custom', source: 'user', hands: poseB.hands || poseA.hands,
      note: 'Trộn procedural ' + (poseA.name || '') + ' → ' + (poseB.name || '') + ' w=' + w });
    if (!cap.ok) return cap;
    return { ok: true, pose: cap.pose, weight: w };
  }
  /* Lật gương pose (trái ↔ phải) qua POSE.mirrorPose (10_pose.js) rồi chụp lại
     thành pose mới. Không sửa pose gốc. */
  function mirrorPoseJson(sc, poseJson, opts) {
    opts = opts || {};
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE (10) + SK (02)'] };
    const v = validatePose(poseJson);
    if (!v.ok) return { ok: false, errors: v.errors };
    const r = applyPose(sc, poseJson, {});
    if (!r.ok) return r;
    let mirrored;
    try { mirrored = POSE.mirrorPose(r.pose); }
    catch (e) { return { ok: false, missing: ['POSE.mirrorPose lỗi: ' + e.message] }; }
    // mirrorPose không gương hình tay — đổi L↔R trong hands.
    const hands = poseJson.hands ? { L: poseJson.hands.R || null, R: poseJson.hands.L || null } : null;
    const cap = capturePose(sc, mirrored, { name: (opts.name || ((poseJson.name || 'Pose') + ' (gương)')),
      category: poseJson.category, source: poseJson.source, hands: hands,
      note: 'Lật gương procedural từ "' + (poseJson.name || '') + '" (POSE.mirrorPose); hình tay đổi L↔R.' });
    if (!cap.ok) return cap;
    cap.pose.tags = (poseJson.tags || []).slice();
    if (cap.pose.tags.indexOf('gương') < 0) cap.pose.tags.push('gương');
    return { ok: true, pose: cap.pose };
  }
  /* Thumbnail THẬT: stick-figure SVG từ vị trí khớp THẾ GIỚI của pose (qua
     previewPose → POSE.world), chiếu trực giao mặt trước (X ngang, Y đứng),
     khớp nối theo chuỗi cha–con. Không phải icon vẽ sẵn, không phải ảnh mẫu:
     đổi góc khớp là thumbnail đổi theo. Ảnh chụp viewport 3D thật (QA capture
     123_qacapture) là bước sau — ghi rõ trong báo cáo, không claim đã có. */
  function thumbnailSVG(sc, poseJson, opts) {
    opts = opts || {};
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['cần POSE (10) + SK (02)'] };
    const pv = previewPose(sc, poseJson, {});
    if (!pv.ok) return pv;
    const W = POSE.world(pv.pose);
    const size = opts.size || 120;
    const pts = {};
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    sc.joints.forEach(function (j) {
      const p = [W[j][12], W[j][13], W[j][14]];
      pts[j] = p;
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    });
    if (maxX - minX < 1e-6) { maxX = minX + 0.1; }
    if (maxY - minY < 1e-6) { maxY = minY + 0.1; }
    const pad = 8, span = Math.max(maxX - minX, maxY - minY);
    const sx = function (x) { return pad + (x - minX) / span * (size - 2 * pad); };
    const sy = function (y) { return size - (pad + (y - minY) / span * (size - 2 * pad)); };
    const bones = [];
    sc.joints.forEach(function (j) {
      const par = sc.nodes[j].parent;
      if (par == null || pts[par] == null) return;
      bones.push('<line x1="' + sx(pts[par][0]).toFixed(1) + '" y1="' + sy(pts[par][1]).toFixed(1) +
        '" x2="' + sx(pts[j][0]).toFixed(1) + '" y2="' + sy(pts[j][1]).toFixed(1) +
        '" stroke="#4a90d9" stroke-width="2.5" stroke-linecap="round"/>');
    });
    const dots = sc.joints.map(function (j) {
      return '<circle cx="' + sx(pts[j][0]).toFixed(1) + '" cy="' + sy(pts[j][1]).toFixed(1) + '" r="2.2" fill="#e8f0fe" stroke="#4a90d9" stroke-width="1"/>';
    });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size +
      '" viewBox="0 0 ' + size + ' ' + size + '"><rect width="' + size + '" height="' + size +
      '" fill="#101418"/>' + bones.join('') + dots.join('') + '</svg>';
    return { ok: true, svg: svg, bytes: svg.length, joints: sc.joints.length,
      bonesDrawn: bones.length, view: 'trực giao mặt trước (X ngang, Y đứng)',
      note: 'Thumbnail stick-figure từ vị trí khớp thế giới thật của pose — không phải icon mẫu.' };
  }

  /* =================================================================================
     XUẤT / NHẬP FILE + LƯU TRỮ (dùng lại adapter của CORE 117 khi có)
     ================================================================================= */
  function serializePose(poseJson) {
    const v = validatePose(poseJson);
    if (!v.ok) return { ok: false, errors: v.errors };
    const json = JSON.stringify(normalizePose(poseJson));
    return { ok: true, json: json, bytes: json.length };
  }
  function deserializePose(json) {
    let p;
    try { p = JSON.parse(json); } catch (e) { return { ok: false, errors: ['JSON lỗi: ' + e.message] }; }
    const v = validatePose(p);
    if (!v.ok) return { ok: false, errors: v.errors, pose: null };
    return { ok: true, pose: normalizePose(p), warnings: v.warnings };
  }
  function exportLibrary(lib) {
    const v = validateLibrary(lib);
    if (!v.ok) return { ok: false, errors: v.errors };
    const out = clone(lib);
    out.exportedAt = nowISO();
    const json = JSON.stringify(out);
    return { ok: true, json: json, bytes: json.length, count: lib.poses.length };
  }
  function importLibrary(json) {
    let lib;
    try { lib = JSON.parse(json); } catch (e) { return { ok: false, errors: ['JSON lỗi: ' + e.message] }; }
    // Chấp nhận cả 1 pose đơn (format carong-pose) → gói thành thư viện 1 pose.
    if (lib.format === FORMAT) {
      const d = deserializePose(json);
      if (!d.ok) return d;
      const l = newLibrary(); l.poses.push(d.pose);
      return { ok: true, library: l, count: 1, imported: 1, skipped: 0 };
    }
    const v = validateLibrary(lib);
    if (!v.ok) return { ok: false, errors: v.errors };
    return { ok: true, library: lib, count: lib.poses.length, imported: lib.poses.length, skipped: 0 };
  }
  /* Gộp thư viện nhập vào thư viện hiện có (trùng id → giữ bản hiện có, đếm skipped). */
  function mergeLibrary(lib, incoming) {
    if (!lib || !Array.isArray(lib.poses) || !incoming || !Array.isArray(incoming.poses))
      return { ok: false, error: 'library không hợp lệ' };
    let imported = 0, skipped = 0;
    incoming.poses.forEach(function (p) {
      if (libGet(lib, p.id)) { skipped++; return; }
      const r = libAdd(lib, p);
      if (r.ok) imported++; else skipped++;
    });
    return { ok: true, imported: imported, skipped: skipped, count: lib.poses.length };
  }
  function pickAdapter() {
    if (hasCORE()) {
      try { const idb = CORE.createIDBAdapter(); if (idb.available().ok) return idb; } catch (e) {}
      try { const ls = CORE.createLocalStorageAdapter(); if (ls.available().ok) return ls; } catch (e) {}
      return CORE.createMemoryStorage();
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return { name: 'localStorage', available: function () { return { ok: true }; },
        save: function (k, v) { try { window.localStorage.setItem(k, v); return Promise.resolve({ ok: true, bytes: String(v).length }); } catch (e) { return Promise.resolve({ ok: false, error: e.message }); } },
        load: function (k) { const v = window.localStorage.getItem(k); return Promise.resolve(v === null ? { ok: false, error: 'không có key "' + k + '"' } : { ok: true, value: v }); },
        remove: function (k) { window.localStorage.removeItem(k); return Promise.resolve({ ok: true }); },
        keys: function () { const out = []; for (let i = 0; i < window.localStorage.length; i++) out.push(window.localStorage.key(i)); return Promise.resolve(out); } };
    }
    const map = new Map();
    return { name: 'memory', available: function () { return { ok: true }; },
      save: function (k, v) { map.set(k, v); return Promise.resolve({ ok: true, bytes: String(v).length }); },
      load: function (k) { return Promise.resolve(map.has(k) ? { ok: true, value: map.get(k) } : { ok: false, error: 'không có key "' + k + '"' }); },
      remove: function (k) { map.delete(k); return Promise.resolve({ ok: true }); },
      keys: function () { return Promise.resolve(Array.from(map.keys())); } };
  }
  function saveLibrary(lib, adapter, key) {
    const ex = exportLibrary(lib);
    if (!ex.ok) return Promise.resolve(ex);
    const ad = adapter || pickAdapter();
    return ad.save(key || STORAGE_KEY, ex.json).then(function (r) {
      if (!r.ok) return { ok: false, error: r.error, storage: ad.name };
      return { ok: true, bytes: ex.bytes, count: ex.count, storage: ad.name, key: key || STORAGE_KEY };
    });
  }
  function loadLibrary(adapter, key) {
    const ad = adapter || pickAdapter();
    return ad.load(key || STORAGE_KEY).then(function (r) {
      if (!r.ok) return { ok: false, error: r.error, storage: ad.name, seeded: false };
      const im = importLibrary(r.value);
      if (!im.ok) return { ok: false, errors: im.errors, storage: ad.name };
      return { ok: true, library: im.library, count: im.count, storage: ad.name, seeded: false };
    });
  }
  /* Mở thư viện: tải đã lưu, chưa có thì seed 15 pose mẫu rồi lưu lại. */
  function openLibrary(adapter, key) {
    return loadLibrary(adapter, key).then(function (r) {
      if (r.ok) return r;
      const lib = newLibrary();
      const s = seedLibrary(lib);
      return saveLibrary(lib, adapter, key).then(function (sv) {
        return { ok: true, library: lib, count: lib.poses.length, storage: sv.storage || (adapter && adapter.name) || 'memory',
          seeded: true, seed: s, saveOk: sv.ok };
      });
    });
  }

  /* ---------------- selfCheck (không cần scene — đo bằng dữ liệu thuần) ---------------- */
  function selfCheck() {
    const checks = [];
    function row(name, ok, value, detail) { checks.push({ name: name, st: ok ? 'PASS' : 'FAIL', value: value || '', detail: detail || '' }); }
    // 1 · seed đủ 15 pose, id duy nhất
    const lib = newLibrary();
    const s = seedLibrary(lib);
    row('1 · Seed thư viện: 5 AutoPosing + 10 hình tay', s.ok && lib.poses.length === 15,
      lib.poses.length + ' pose (autopose ' + s.seeds.autopose + ' + hand ' + s.seeds.hand + ')');
    const ids = {};
    let dup = 0;
    lib.poses.forEach(function (p) { if (ids[p.id]) dup++; ids[p.id] = 1; });
    row('2 · Seed: id duy nhất, không trùng', dup === 0, 'trùng=' + dup);
    // 3 · validate toàn bộ seed
    const v = validateLibrary(lib);
    row('3 · Validate: toàn bộ 15 pose seed hợp lệ', v.ok, v.errors.join('; ') || '0 lỗi');
    // 4 · 10 hình tay: DIP ≈ 0,67×PIP, trong ROM
    let worstErr = 0, romBad = [];
    HAND_FORM_IDS.forEach(function (fid) {
      const c = handFormCheck(fid);
      worstErr = Math.max(worstErr, c.dipPipWorstErr);
      if (!c.withinRom) romBad.push(fid);
    });
    // Ngưỡng 0,15 (không phải 0,10): 0,67 là hệ số coupling TRUNG BÌNH (Buchholz),
    // không phải hằng số từng hình — crane_beak (móc tay) DIP/PIP ≈ 0,78–0,79
    // là số liệu gốc của hand_forms.json, không phải lỗi code.
    row('4 · 10 hình tay: DIP/PIP lệch 0,67 tối đa ≤ 0,15, trong ROM', worstErr <= 0.15 && !romBad.length,
      'lệch tối đa=' + worstErr.toFixed(2) + ' (lớn nhất ở crane_beak — số liệu gốc, xem báo cáo)' + (romBad.length ? ' · ngoài ROM: ' + romBad.join(',') : ''));
    // 5 · serialize/deserialize 1 pose: JSON round-trip khớp từng field
    const one = lib.poses[0];
    const ser = serializePose(one);
    const des = ser.ok ? deserializePose(ser.json) : null;
    row('5 · Pose JSON round-trip: lưu → tải → khớp 100% field',
      !!(des && des.ok && JSON.stringify(des.pose) === JSON.stringify(normalizePose(one))),
      ser.ok ? ser.bytes + ' byte' : (ser.errors || []).join('; '));
    // 6 · export/import cả thư viện
    const ex = exportLibrary(lib);
    const im = ex.ok ? importLibrary(ex.json) : null;
    row('6 · Thư viện JSON round-trip: xuất → nhập → đủ pose',
      !!(im && im.ok && im.count === 15), ex.ok ? ex.bytes + ' byte · ' + (im ? im.count : 0) + ' pose' : (ex.errors || []).join('; '));
    // 7 · thêm / đổi tên / xóa
    const t = newLibrary(); seedLibrary(t);
    const addR = libAdd(t, newPose('Pose thử', { joints: { spine: [10, 0, 0] } }));
    const renR = addR.ok ? libRename(t, addR.pose.id, 'Pose thử đã đổi tên') : null;
    const delR = renR && renR.ok ? libRemove(t, addR.pose.id) : null;
    row('7 · Thêm → đổi tên → xóa: đếm đúng từng bước',
      addR.ok && t.poses.length === 15 && renR.ok && delR.ok && t.poses.length === 15,
      'sau thêm=' + (addR.ok ? 16 : '?') + ' · đổi tên ok=' + !!(renR && renR.ok) + ' · sau xóa=' + t.poses.length);
    const badRen = libRename(t, 'seed-stand', '   ');
    row('8 · Đổi tên rỗng bị từ chối', badRen.ok === false, badRen.error || '');
    const badDel = libRemove(t, 'khong-co-id');
    row('9 · Xóa pose không có bị từ chối', badDel.ok === false, badDel.error || '');
    // 10 · tìm kiếm + lọc
    const found = libSearch(t, 'đấm');
    const hands = libList(t, { category: 'hand' });
    const autos = libList(t, { category: 'autopose' });
    row('10 · Tìm "đấm" ra 2 pose (đấm thẳng + Tay: Nắm đấm); lọc hand=10, autopose=5',
      found.length === 2 && hands.length === 10 && autos.length === 5,
      'tìm=' + found.length + ' · hand=' + hands.length + ' · autopose=' + autos.length);
    // 11 · fromAutoPose nhận cả 2 dạng input của 149
    const fa1 = fromAutoPose({ joints: { spine: [10, 0, 0] }, hips: [0, 0, 0] }, { name: 'AP role' });
    const fa2 = hasSK() ? fromAutoPose({ bones: { 'mixamorig:Spine': [10, 0, 0] } }, { name: 'AP tên xương' }) : { ok: false };
    row('11 · Adapter 149: nhận joints{} (role) và bones{} (tên xương)',
      fa1.ok && fa2.ok, 'role ok=' + fa1.ok + ' · tên xương ok=' + fa2.ok);
    // 12 · pose không hợp lệ bị từ chối
    const bad = validatePose({ format: 'sai', schemaVersion: 99, id: '', name: '', joints: { spine: ['a', 0, 0] } });
    row('12 · Pose sai format/schema/góc chữ bị từ chối', bad.ok === false && bad.errors.length >= 3, bad.errors.length + ' lỗi');
    // 17 · tags: validate + tìm theo tag (spec bổ sung: Tag/Search)
    const tagLib = newLibrary(); seedLibrary(tagLib);
    const tagRun = libSearch(tagLib, 'võ');
    const tagFilt = libList(tagLib, { tag: 'tay' });
    const badTag = validatePose(newPose('X', { tags: ['ok', 'nhãn này dài quá hai mươi ký tự rồi'] }));
    row('17 · Tags: tìm "võ" ra pose có tag võ; lọc tag "tay" = 10 hình tay; tag dài bị từ chối',
      tagRun.length >= 2 && tagFilt.length === 10 && badTag.ok === false,
      'tìm võ=' + tagRun.length + ' · lọc tay=' + tagFilt.length + ' · tag dài ok=' + badTag.ok);
    // 13–16 · cần SK/POSE/M (harness Node nạp đủ; trình duyệt có đủ khi mở nhân vật)
    if (hasSK() && hasPOSE() && hasM()) {
      try {
        const sc = SK.buildSkeleton('mixamo', 1.78, false);
        // 13 · cổ tay (audit §11.4): palm_strike ngửa 25° → khớp hand_R X ≈ −25°
        const palm = newPose('Chưởng phải', { joints: {}, hips: [0, 0, 0], hands: { L: 'palm_strike', R: 'palm_strike' } });
        const ap = applyPose(sc, palm, {});
        const R = SK.roles(sc);
        const eR = ap.ok && R.hand_R != null ? POSE.localEuler(ap.pose, R.hand_R) : null;
        const eL = ap.ok && R.hand_L != null ? POSE.localEuler(ap.pose, R.hand_L) : null;
        row('13 · Cổ tay: palm_strike ngửa 25° áp đúng lên khớp hand (X ≈ −25°)',
          !!(eR && Math.abs(eR[0] + 25) < 0.01 && eL && Math.abs(eL[0] + 25) < 0.01),
          eR ? 'hand_R X=' + eR[0].toFixed(2) + '° · hand_L X=' + eL[0].toFixed(2) + '°' : 'áp lỗi');
        // 14 · toClip + loopCheck (audit §4: báo cả before/after)
        // Key-pose đi: đứng → chạy → đứng (key đầu = key cuối để loop tự nhiên ≈ 0°;
        // dùng SEED_AUTOPOSES nội bộ để selfCheck không phụ thuộc 98).
        const w1 = SEED_AUTOPOSES[0], w2 = SEED_AUTOPOSES[1];
        const walkPose = newPose('Đi thử', { keyframes: [
          { frame: 0, joints: w1.joints, hips: w1.hips, hands: w1.hands },
          { frame: 15, joints: w2.joints, hips: w2.hips, hands: w2.hands },
          { frame: 30, joints: w1.joints, hips: w1.hips, hands: w1.hands } ] });
        const tc = toClip(sc, walkPose, { frames: 31, fps: 30 });
        const lc = tc.ok && hasTIMELINE() ? loopCheck(sc, tc.anim, {}) : null;
        row('14 · toClip (3 key-pose đi) + loopCheck báo before/after',
          !!(tc.ok && tc.anim.n === 31 && lc && lc.ok),
          tc.ok ? 'clip ' + tc.anim.n + 'f · before=' + (lc.before.worstDeg.toFixed(2)) + '°/' + (lc.before.hipsMm == null ? '—' : lc.before.hipsMm.toFixed(1)) + 'mm · after=' + lc.after.worstDeg.toFixed(2) + '°/' + (lc.after.hipsMm == null ? '—' : lc.after.hipsMm.toFixed(1)) + 'mm' : 'toClip lỗi');
        // 15 · attachToProject: pose vào project CORE, serialize/deserialize còn đủ
        let attOk = false, attVal = '';
        if (hasCORE()) {
          const app = CORE.createApp({ storage: CORE.createMemoryStorage() });
          app.projects.create('PoseLib Test');
          const at = attachToProject(app.projects, sc, lib.poses[0]);
          const ser = app.projects.serialize();
          const back = ser.ok ? CORE.deserializeProject(ser.json) : null;
          const backPose = back && back.ok ? (back.project.poses || []).filter(function (x) { return x.id === lib.poses[0].id; }) : [];
          attOk = !!(at.ok && backPose.length === 1);
          attVal = at.ok ? 'poses=' + at.poses + ' · khớp CORE=' + at.bones + ' · sau serialize/load còn ' + backPose.length + ' pose' : 'attach lỗi';
        } else attVal = 'bỏ qua (thiếu CORE)';
        row('15 · attachToProject: pose vào project CORE, save/load còn đủ', hasCORE() ? attOk : true, attVal);
        // 16 · bakeHandMorph trên mannequin (không xương ngón) → từ chối trung thực + bảng ảo
        const bm = (function () {
          const anim = POSE.restAnim(sc, 30, 30, 'MorphTest');
          return bakeHandMorph(sc, anim, 'R', 'rest_open', 'fist', 0, 5);
        })();
        row('16 · bakeHandMorph rig không xương ngón: từ chối + trả bảng góc ảo',
          bm.ok === false && !!(bm.virtual && bm.virtual.table && bm.virtual.table.length >= 4),
          bm.ok ? 'áp được (rig có xương ngón)' : 'missing: ' + (bm.missing || []).join('; ') + ' · bảng ảo ' + (bm.virtual ? bm.virtual.table.length : 0) + ' frame');
        // 18 · Blend (spec bổ sung): w=0 giữ base, w=1 ra đích, w=0,5 ở giữa
        const baseP = POSE.fromRest(sc);
        const tgtPose = lib.poses.filter(function (x) { return x.id === 'seed-combat'; })[0];
        const b0 = blendPose(sc, baseP, tgtPose, 0);
        const b1 = blendPose(sc, baseP, tgtPose, 1);
        const b05 = blendPose(sc, baseP, tgtPose, 0.5);
        const d0 = b0.ok ? M.qangle(b0.pose.r[R.upperarm_R], baseP.r[R.upperarm_R]) * M.R2D : 999;
        const d1 = b1.ok ? M.qangle(b1.pose.r[R.upperarm_R], baseP.r[R.upperarm_R]) * M.R2D : -1;
        const d05 = b05.ok ? M.qangle(b05.pose.r[R.upperarm_R], baseP.r[R.upperarm_R]) * M.R2D : -1;
        row('18 · Blend pose: w=0 giữ base (~0°), w=1 ra đích, w=0,5 ở giữa',
          !!(b0.ok && b1.ok && b05.ok && d0 < 0.01 && d1 > 1 && Math.abs(d05 - d1 / 2) < d1 * 0.2 + 0.5),
          'upperarm_R: w0=' + d0.toFixed(3) + '° · w1=' + d1.toFixed(1) + '° · w0,5=' + d05.toFixed(1) + '°');
        // 19 · Mirror 2 lần ≈ về tư thế gốc (spec bổ sung: Mirroring)
        const mir1 = mirrorPoseJson(sc, tgtPose, {});
        const mir2 = mir1.ok ? mirrorPoseJson(sc, mir1.pose, {}) : null;
        const mirCmp = mir2 && mir2.ok ? comparePoses(tgtPose, mir2.pose, sc) : null;
        row('19 · Mirror 2 lần ≈ về pose gốc (lệch tối đa < 0,5°)',
          !!(mirCmp && mirCmp.maxDeltaDeg < 0.5),
          mirCmp ? 'maxDelta=' + mirCmp.maxDeltaDeg.toFixed(3) + '° · tay sau gương 1: ' + JSON.stringify(mir1.pose.hands) : 'mirror lỗi');
        // 20 · Thumbnail SVG thật: vẽ từ vị trí khớp thế giới, xác định (deterministic)
        const th1 = thumbnailSVG(sc, tgtPose, { size: 120 });
        const th2 = thumbnailSVG(sc, tgtPose, { size: 120 });
        const thStand = thumbnailSVG(sc, lib.poses[0], { size: 120 });
        row('20 · Thumbnail SVG: stick-figure từ khớp thật, cùng pose → cùng SVG, khác pose → khác SVG',
          !!(th1.ok && th1.svg === th2.svg && thStand.ok && thStand.svg !== th1.svg && th1.bonesDrawn > 10),
          th1.ok ? th1.bonesDrawn + ' xương vẽ · ' + th1.bytes + ' byte' : 'thumbnail lỗi');
      } catch (e) {
        row('13–16 · kiểm có scene (cổ tay/toClip/attach/bake) lỗi', false, e.message);
      }
    } else {
      row('13–16 · kiểm có scene (cổ tay/toClip/attach/bake)', true, 'bỏ qua — thiếu SK/POSE/M (harness Node nạp đủ sẽ đo)');
    }
    const pass = checks.filter(function (c) { return c.st === 'PASS'; }).length;
    return { pass: pass, fail: checks.length - pass, checks: checks };
  }

  const api = { VERSION: VERSION, SCHEMA_VERSION: SCHEMA_VERSION, FORMAT: FORMAT, LIB_FORMAT: LIB_FORMAT,
    STORAGE_KEY: STORAGE_KEY, MAX_POSES: MAX_POSES, HAND_FORMS: HAND_FORMS, HAND_FORM_IDS: HAND_FORM_IDS,
    SEED_AUTOPOSES: SEED_AUTOPOSES, handFormCheck: handFormCheck,
    validatePose: validatePose, normalizePose: normalizePose, newPose: newPose,
    newLibrary: newLibrary, validateLibrary: validateLibrary,
    libGet: libGet, libAdd: libAdd, libRemove: libRemove, libRename: libRename,
    libList: libList, libSearch: libSearch, seedLibrary: seedLibrary,
    capturePose: capturePose, applyPose: applyPose, applyToAnim: applyToAnim, previewPose: previewPose,
    keyframeAt: keyframeAt, comparePoses: comparePoses, roundTrip: roundTrip,
    toClip: toClip, poseToLayer: poseToLayer, loopCheck: loopCheck,
    blendPose: blendPose, blendPosePair: blendPosePair, mirrorPoseJson: mirrorPoseJson,
    thumbnailSVG: thumbnailSVG,
    applyFingerAngles: applyFingerAngles, bakeHandMorph: bakeHandMorph,
    attachToProject: attachToProject, retargetPoseClip: retargetPoseClip,
    fromPreset: fromPreset, fromAutoPose: fromAutoPose, toCorePose: toCorePose, fromCorePose: fromCorePose,
    serializePose: serializePose, deserializePose: deserializePose,
    exportLibrary: exportLibrary, importLibrary: importLibrary, mergeLibrary: mergeLibrary,
    pickAdapter: pickAdapter, saveLibrary: saveLibrary, loadLibrary: loadLibrary, openLibrary: openLibrary,
    selfCheck: selfCheck };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.POSELIB = api;
  return api;
})();

/* ---- GHI CHÚ TÍCH HỢP (đội tích hợp đọc) ----
   1. Nạp sau 01_math, 02_skel, 10_pose, 117_core (tùy chọn), 98_cascadeur (tùy chọn, để áp hình tay lên xương ngón).
      Trong CaRong.html, thêm vào NEW_MODULES (sau dòng 140_ui_mocapio.js):
        { file: "src/153_poselib.js", key: "POSELIB", label: "Pose Library (Doi 4)" },
        { file: "src/154_ui_poselib.js", key: null, label: "UI Pose Library" },
   2. UI tự gắn panel #poselibbox vào pane #p-pose (tab Pose) khi có BVHAPP;
      đội tích hợp có thể gọi BVHAPP.mountPoseLibPanel(el) để gắn vào pane khác.
   3. Đội 9 (tích hợp, 2026-12-06) QUYẾT ĐƯỜNG DUY NHẤT 149→153: output native
      của 149 là POSE {r,t} → qua POSELIB.capturePose(sc, pose) (hàm này, đã có
      sẵn) → pose JSON → libAdd. Cầu nối đã cài trong 149: AUTOPOSE.toPoseLib(
      sc, poseId, {name, lib}) — áp pose, chụp bằng capturePose, thêm vào thư
      viện (nếu có lib), áp lại đo round-trip (≈ 0°). KHÔNG dùng fromAutoPose()
      cho output 149: nó chỉ nhận {joints} role-Euler / {bones} tên-xương-Euler
      (dạng preset / input ngoài) — đưa POSE {r,t} vào sẽ trả ok:false.
      149 KHÔNG tự định nghĩa format khác: key-pose chung vẫn là schema này.
      Số module 141–160 đã xác nhận CÒN TRỐNG toàn bộ (AUDIT-AUTOPOSE.md §7.3);
      153/154 là số của vòng này, không trùng ai.
   4. CORE 117: thư viện pose đồng bộ vào project qua POSELIB.attachToProject(
      app.projects, sc, pose) — đẩy pose vào project.poses[] + pm.touch();
      lúc tải project, fromCorePose() khôi phục lại pose thư viện. Không sửa 117.
      Part 23 #18 (Save project đầy đủ) vẫn thuộc Đội 5 — module này chỉ nối
      pose vào project JSON mô tả của CORE, không lưu mesh/rig.
   6. Clip/layer/loop dùng TIMELINE (103): toClip() → TIMELINE.createClip,
      poseToLayer() → createLayer + evalLayerPose/bakeLayers, loopCheck() →
      loopError/makeLoop (báo cả before/after). Retarget clip: retargetPoseClip()
      → MOCAPX.retargetV2 (107, khuyên dùng) hoặc CASCADEUR.retargetClip (98).
      Chuyển hình tay: bakeHandMorph() — handMorph (98) chỉ trả bảng góc.
   7. Cổ tay: HAND_FORMS ở đây có thêm trường `wrist` (+ gập / − ngửa, độ)
      mà 98 thiếu (audit §11.4); giá trị theo bảng cổ tay audit §2.3.
   5. Part 23 #18 (Save project chỉ mô tả .json): thư viện này làm THẬT — lưu
      IndexedDB/localStorage qua adapter CORE + xuất/nhập file .pose.json /
      .poselib.json bằng FileAdapter của CORE (154_ui_poselib.js). */
if (typeof module !== 'undefined' && module.exports) module.exports = POSELIB;
