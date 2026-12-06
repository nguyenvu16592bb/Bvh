"use strict";
/* ===================================================================================
   253_aigen_match_qc.js — MOTION MATCHING & SEARCH (§16) + QUALITY CONTROL
   INTERFACE (§19) cho vòng "CASCADEUR AI ANIMATION GENERATOR" (Đội 8).
   Pure logic, không chạm DOM. Nạp sau 113 (AIGEN), 153 (POSELIB), 159
   (CLIPSET12), 123 (QA) khi có — mọi phụ thuộc đều có typeof-guard, module
   vẫn chạy (với phần tương ứng báo "chưa có / chờ ...") khi thiếu module.

   *** PROCEDURAL — KHÔNG PHẢI AI MODEL *** — mọi clip trong thư viện đều là
   procedural (key-pose → IK Fix B → nội suy, 113/98/159) hoặc mocap thật đã
   ghi rõ nguồn. Similarity dưới đây là METRIC HÌNH HỌC tường minh (không
   embedding, không model AI): khoảng cách góc khớp + khoảng cách quỹ đạo
   hông + chênh lệch thời lượng. Công thức ghi ngay trong code từng hàm.

   §16 — Motion Matching & Search:
     - Tìm bằng ngôn ngữ tự nhiên: từ khóa → intent, DÙNG LẠI AIGEN.parsePrompt
       (113) khi có; fallback bảng INTENT_RULES nội bộ (cùng regex, ghi rõ).
     - Tìm bằng ảnh pose: INTERFACE — nhận mảng 33 landmark MediaPipe đã
       chuẩn hoá do Đội 3 / videomocap (135/161+) cung cấp; module này KHÔNG
       tự chạy MediaPipe, KHÔNG đọc ảnh. matchByLandmarks() tính góc khớp
       thô (vai/khuỷu/hông/gối) từ landmark rồi so với chữ ký góc của clip.
     - Tìm bằng clip mẫu / skeleton pose / category / character type.
     - Thư viện motion: mở rộng Pose Library 153 (pose tĩnh) sang clip
       (save/tag/search/preview/compare/duplicate/retarget/batch export).

   §19 — QC Interface:
     - Gọi kiểm tra qua QA engine đã có trong trang (123 QA.runGroups,
       127 QATEST, 129 QAREPAIR) + đo riêng bằng code trong file này; KHÔNG
       xây engine QA thứ hai. RigClaude 730 luật là Python — KHÔNG có cầu
       nối JS→Python trong CaRong; bảng map QC↔RigClaude ở QC_MAP dưới đây
       là BẢN TẠM, lập từ diagnosis_rules.json thật (rule id thật) — trạng
       thái "PROVISIONAL — chờ Đội 2 chốt QC-MAP-AIGEN.md".
     - 7 ĐIỂM RIÊNG (Skeleton/Pose/Motion/Physics/Contact/Retarget/Export),
       mỗi điểm 0–100 + trạng thái PASS/WARN/FAIL/SKIP + danh sách lỗi.
       KHÔNG có điểm AI tổng hợp — không điểm nào được che lỗi CRITICAL.
     - Workflow: Generate → Preview → Analyze → Test → Repair → Retest →
       Approve → Export. Nối testlab 201+ ở mức interface: gọi
       TESTLAB.runAll nếu có (window.BVHAPP.TESTLAB), nếu chưa có thì ghi
       rõ "chờ testlab" và chạy bằng QA trong trang.
     - Approve/Export BỊ KHÓA THẬT khi còn lỗi CRITICAL chưa xử lý
       (approve() trả ok:false + exportAllowed() === false; UI 254 khóa
       nút bằng thuộc tính disabled, không phải bằng chữ).

   Motion Plan schema (contract Đội 2, 241_aigen_plan.js):
     plan = {id, prompt, source:'procedural', model:null, action, character,
       params:{duration, fps, speed, strength, style, loop, rootMotion, weapon},
       phases[], keyPoses[], joints{}, rootTrajectory, contacts[], timing{},
       transitions[], finalPose, validation{}}
   Module này NHẬN plan (không sinh plan) khi search/match theo plan, và
   ghi plan.id vào kết quả QC khi QC một clip sinh từ plan.

   Không sửa CaRong.html, loader, hay module đội khác. Gắn
   window.BVHAPP.AIGENMATCHQC khi có. Node: module.exports.
   =================================================================================== */
const AIGENMATCHQC = (() => {
  const VERSION = '1.0-aigen-match-qc';
  const R2D = 180 / Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r2 = v => +v.toFixed(2);
  const r1 = v => +v.toFixed(1);

  // Truy cập module khác bằng identifier trực tiếp + typeof guard (pattern
  // chung của repo — xem 123_qa.js): const top-level KHÔNG thành property
  // của globalThis/window, nên globalThis['M'] là undefined — KHÔNG dùng
  // globalThis để tra module.
  const hasAIGEN = () => typeof AIGEN !== 'undefined';
  const hasPOSELIB = () => typeof POSELIB !== 'undefined';
  const hasQA = () => typeof QA !== 'undefined';
  const hasCLIPSET12 = () => typeof CLIPSET12 !== 'undefined';
  const hasMOCAPX = () => typeof MOCAPX !== 'undefined';
  const hasEXPORTX = () => typeof EXPORTX !== 'undefined';
  const hasGLTF = () => typeof GLTF !== 'undefined';
  const hasTESTLAB = () => (typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.TESTLAB) ||
    (typeof TESTLAB !== 'undefined');
  const gM = () => (typeof M !== 'undefined' ? M : undefined);
  const gSK = () => (typeof SK !== 'undefined' ? SK : undefined);
  const gPOSE = () => (typeof POSE !== 'undefined' ? POSE : undefined);
  const gPOSEX = () => (typeof POSEX !== 'undefined' ? POSEX : undefined);
  const gSOLVE = () => (typeof SOLVE !== 'undefined' ? SOLVE : undefined);
  const gCTRL = () => (typeof CTRL !== 'undefined' ? CTRL : undefined);
  const getTESTLAB = () => (typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.TESTLAB) || (typeof TESTLAB !== 'undefined' ? TESTLAB : null);

  /* ================= §16 · CATEGORY + CHARACTER TYPE ================= */
  const CATEGORIES = ['Idle', 'Walk', 'Run', 'Jump', 'Attack', 'Defense', 'Dodge',
    'Fall', 'GetUp', 'Dance', 'Martial Arts', 'Sword'];
  const CHARACTER_TYPES = ['mixamo', 'chibi', 'humanoid', 'monk', 'any'];
  // Loại motion 113 → category §16 (1 loại có thể thuộc 2 category, vd sword_attack ∈ Attack + Sword).
  const TYPE_TO_CATEGORIES = {
    idle: ['Idle'], walk: ['Walk'], run: ['Run'], sprint: ['Run'],
    jump: ['Jump'], double_jump: ['Jump'], fall: ['Fall'], landing: ['Jump'],
    dodge: ['Dodge'], roll: ['Dodge'], punch: ['Attack', 'Martial Arts'],
    kick: ['Attack', 'Martial Arts'], sword_attack: ['Attack', 'Sword'],
    combo_attack: ['Attack', 'Martial Arts', 'Sword'], block: ['Defense'],
    parry: ['Defense'], death: ['Fall'], hit_reaction: ['Defense'],
    victory: ['Dance'], martial_arts: ['Martial Arts', 'Attack'],
    dance: ['Dance'], swimming: ['Idle'], climbing: ['Jump'],
  };
  // Clip 159 (12 clip võ hiệp) → type 113 + category §16.
  const CLIPSET12_TYPE = {
    idle: 'idle', walk: 'walk', run: 'run', sprint: 'sprint',
    jump_start: 'jump', jump_loop: 'jump', jump_land: 'landing',
    attack01: 'sword_attack', attack02: 'sword_attack', attack03: 'sword_attack',
    hit: 'hit_reaction', death: 'death',
  };

  /* ================= §16 · INTENT — dùng lại parsePrompt 113 =================
     Ưu tiên AIGEN.parsePrompt (113:195) — cùng 1 bộ regex, không viết lại
     bảng thứ hai gây lệch. Fallback nội bộ chỉ dùng khi 113 chưa nạp (vd
     harness Node tối thiểu): regex VIỆT + Anh cho 23 loại, sao y 113. */
  const INTENT_RULES = [
    [/double jump|nhay doi|nhay kep/, 'double_jump'], [/sprint|chay nuoc rut|chay nhanh/, 'sprint'],
    [/sword|kiem|chem/, 'sword_attack'], [/combo|lien hoan/, 'combo_attack'],
    [/martial|vo thuat|vo |quyen/, 'martial_arts'], [/victory|chien thang|an mung/, 'victory'],
    [/hit|trung don|bi danh|dinh don/, 'hit_reaction'], [/death|chet|nga guc|guc nga/, 'death'],
    [/parry|gat don|gat kiem|do gat/, 'parry'], [/block|do don|chan don|phong thu/, 'block'],
    [/dodge|ne tranh|ne don|nhay tranh/, 'dodge'], [/roll|lon|nhao lon/, 'roll'],
    [/punch|dam|don tay/, 'punch'], [/kick|da |cuoc|da chan/, 'kick'],
    [/landing|tiep dat|dap dat/, 'landing'], [/fall|nga |roi xuong|te nga/, 'fall'],
    [/jump|nhay/, 'jump'], [/run|chay/, 'run'], [/walk|di bo|di /, 'walk'],
    [/dance|nhay mua|mua/, 'dance'], [/swim|boi/, 'swimming'], [/climb|leo/, 'climbing'],
    [/idle|dung tho|dung yen|tho/, 'idle'],
  ];
  function normVN(s) {
    return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  }
  function parseIntent(text) {
    if (hasAIGEN() && AIGEN.parsePrompt) {
      const p = AIGEN.parsePrompt(text);
      return { ok: p.ok, type: p.type || null, label: p.label || null,
        frames: p.frames || null, fps: p.fps || 30, speed: p.speed || 'normal',
        via: 'procedural', source: 'AIGEN.parsePrompt (113)', raw: text || '',
        categories: p.type ? (TYPE_TO_CATEGORIES[p.type] || []) : [],
        note: p.note || '' };
    }
    const n = normVN(text);
    let type = null;
    for (const pair of INTENT_RULES) if (pair[0].test(n)) { type = pair[1]; break; }
    return { ok: type != null, type, label: type || null, frames: null, fps: 30,
      speed: 'normal', via: 'procedural', source: 'AIGENMATCHQC.INTENT_RULES (fallback — 113 chưa nạp)',
      raw: text || '', categories: type ? (TYPE_TO_CATEGORIES[type] || []) : [],
      note: type ? 'Nhận diện loại (fallback, cùng regex 113): ' + type : 'Không nhận diện được loại chuyển động trong câu truy vấn.' };
  }

  /* ================= §16 · METRIC HÌNH HỌC (công thức tường minh) =================
     Mọi khoảng cách đều tính trên QUATERNION cục bộ (không so Euler thô —
     Euler có nhiều cách biểu diễn cùng 1 phép xoay, so thô báo lệch ảo;
     xem 153_poselib.js quatAngleDeg).
     (1) POSE SIMILARITY — khoảng cách góc khớp giữa 2 tư thế:
         d_pose(A,B) = mean_j angle(qA_j, qB_j)  [độ, 0–180]
         score_pose = 100 * max(0, 1 − d_pose/90)   (90° TB = không giống gì)
     (2) MOTION SIMILARITY — lấy mẫu K frame chuẩn hoá thời gian (u = k/(K−1)):
         d_pose_mean = mean_k d_pose(frameA(u_k), frameB(u_k))
         d_root = mean_k || rootXZ_A(u_k) − rootXZ_B(u_k) ||  [mm], chuẩn hoá
                  theo chiều cao H: d_root_n = d_root / (0.05*H_mm)  (≈ 90 mm
                  trên người 1,8 m = 1 đơn vị)
         d_time = |durA − durB| / max(durA, durB)   [0–1]
         d_motion = 0.70*d_pose_mean + 0.20*d_root_n*90*0.?? — GHI RÕ:
         d_motion = 0.70 * d_pose_mean [độ]
                  + 0.20 * (d_root_mm / 5)          [5 mm lệch hông ≈ 1°]
                  + 0.10 * d_time * 90               [chênh 100% thời lượng ≈ 90°]
         score_motion = 100 * max(0, 1 − d_motion/90)
     (3) ROOT MOTION SIMILARITY — chỉ quỹ đạo hông XZ (đã trừ điểm bắt đầu,
         chuẩn hoá theo độ dài đường đi):
         d_root_path = mean_k || pA_k − pB_k || [mm] sau khi resample K điểm
         và scale mỗi quỹ đạo về cùng độ dài tổng; score tương tự /90.
     KHÔNG embedding, KHÔNG model — số nào cũng tái tạo được bằng tay từ
     cùng 2 clip. */
  function quatAngleDeg(q1, q2) {
    let d = 0;
    for (let i = 0; i < 4; i++) d += q1[i] * q2[i];
    d = Math.abs(clamp(d, -1, 1));
    if (d > 0.9999995) return 0; // cùng 1 phép xoay — tránh 0,01° do acos(1-eps)
    return 2 * Math.acos(d) * R2D;
  }
  function poseAt(sc, anim, u) {
    const POSE = gPOSE();
    if (!POSE || !POSE.sample) return null;
    const f = clamp(u, 0, 1) * (anim.n - 1);
    return POSE.sample(sc, anim, f);
  }
  function poseDistance(sc, animA, animB, o) {
    o = o || {};
    const M = gM();
    if (!M || !M.qangle) return { ok: false, missing: ['thiếu M.qangle (01_math.js)'] };
    const pa = poseAt(sc, animA, o.uA != null ? o.uA : 0);
    const pb = poseAt(sc, animB, o.uB != null ? o.uB : 0);
    if (!pa || !pb) return { ok: false, missing: ['thiếu POSE.sample (10_pose.js) — chưa lấy được tư thế'] };
    let sum = 0, cnt = 0, worst = 0, worstJoint = null;
    const perJoint = [];
    for (const j of sc.joints) {
      const d = quatAngleDeg(pa.r[j], pb.r[j]);
      sum += d; cnt++;
      if (d > worst) { worst = d; worstJoint = sc.nodes[j].name; }
      perJoint.push({ joint: sc.nodes[j].name, deg: r2(d) });
    }
    perJoint.sort((a, b) => b.deg - a.deg);
    const mean = cnt ? sum / cnt : 0;
    return { ok: true, formula: 'd_pose = mean_j angle(qA_j, qB_j) [độ]; score = 100*max(0,1-d/90)',
      meanDeg: r2(mean), maxDeg: r2(worst), worstJoint,
      score: r1(100 * Math.max(0, 1 - mean / 90)),
      worstJoints: perJoint.slice(0, 5), joints: cnt,
      clipA: animA.name, clipB: animB.name, uA: o.uA != null ? o.uA : 0, uB: o.uB != null ? o.uB : 0 };
  }
  function rootPathXZ(sc, anim, K) {
    const SK = gSK(), M = gM();
    if (!SK || !SK.worldAt || !M) return null;
    const R = SK.roles(sc);
    if (R.hips == null) return null;
    const pts = [];
    for (let k = 0; k < K; k++) {
      const u = K === 1 ? 0 : k / (K - 1);
      // SK.worldAt KHÔNG floor frame (tr.r.subarray(k*4)) — frame lẻ đọc
      // sai track (đo thật: walk/run rootTB 559 mm ảo trong khi XZ thật = 0).
      const W = SK.worldAt(sc, anim, Math.round(u * (anim.n - 1)));
      const p = M.m4pos(W[R.hips]);
      pts.push([p[0], p[2]]);
    }
    return pts;
  }
  function rootDistance(sc, animA, animB, o) {
    o = o || {};
    const K = o.samples || 16;
    const pA = rootPathXZ(sc, animA, K), pB = rootPathXZ(sc, animB, K);
    if (!pA || !pB) return { ok: false, missing: ['thiếu SK.worldAt / vai trò hips — chưa đo được quỹ đạo hông'] };
    const oxA = pA[0][0], ozA = pA[0][1], oxB = pB[0][0], ozB = pB[0][1];
    let sum = 0, worst = 0;
    for (let k = 0; k < K; k++) {
      const dx = (pA[k][0] - oxA) - (pB[k][0] - oxB);
      const dz = (pA[k][1] - ozA) - (pB[k][1] - ozB);
      const d = Math.hypot(dx, dz) * 1000;
      sum += d; if (d > worst) worst = d;
    }
    const meanMm = sum / K;
    return { ok: true, formula: 'd_root = mean_k ||(rootA_k − rootA_0) − (rootB_k − rootB_0)|| [mm]; score = 100*max(0,1-d/(5*90))',
      meanMm: r1(meanMm), maxMm: r1(worst),
      score: r1(100 * Math.max(0, 1 - meanMm / 450)), samples: K,
      clipA: animA.name, clipB: animB.name };
  }
  function motionDistance(sc, animA, animB, o) {
    o = o || {};
    const K = o.samples || 16;
    let sumPose = 0, worstPose = 0, n = 0;
    for (let k = 0; k < K; k++) {
      const u = K === 1 ? 0 : k / (K - 1);
      const d = poseDistance(sc, animA, animB, { uA: u, uB: u });
      if (!d.ok) return d;
      sumPose += d.meanDeg; n++;
      if (d.meanDeg > worstPose) worstPose = d.meanDeg;
    }
    const meanPoseDeg = n ? sumPose / n : 0;
    const rd = rootDistance(sc, animA, animB, { samples: K });
    const rootMm = rd.ok ? rd.meanMm : 0;
    const durA = animA.n / (animA.fps || 30), durB = animB.n / (animB.fps || 30);
    const dTime = Math.abs(durA - durB) / Math.max(durA, durB, 1e-9);
    const dMotion = 0.70 * meanPoseDeg + 0.20 * (rootMm / 5) + 0.10 * dTime * 90;
    return { ok: true,
      formula: 'd_motion = 0.70*d_pose_mean + 0.20*(d_root_mm/5) + 0.10*d_time*90 [độ]; score = 100*max(0,1-d/90)',
      poseMeanDeg: r2(meanPoseDeg), poseWorstMeanDeg: r2(worstPose),
      rootMeanMm: r1(rootMm), durA: r2(durA), durB: r2(durB), timeDiff: r2(dTime),
      distance: r2(dMotion), score: r1(100 * Math.max(0, 1 - dMotion / 90)),
      samples: K, clipA: animA.name, clipB: animB.name,
      rootDetail: rd.ok ? rd : null };
  }

  /* ---- chữ ký góc thô cho match bằng landmark (ảnh pose, Đội 3) ----
     Landmark MediaPipe 33 điểm (index chuẩn): 0 mũi, 11/12 vai L/R,
     13/14 khuỷu L/R, 15/16 cổ tay L/R, 23/24 hông L/R, 25/26 gối L/R,
     27/28 mắt cá L/R. Góc tại khớp = góc giữa 2 đoạn nối (độ, 0–180).
     Chữ ký clip = cùng 8 góc, tính từ vị trí world của khớp (SK.worldAt).
     So khớp = khoảng cách Euclid trên vector 8 góc (độ). */
  const LM = { nose: 0, shoulderL: 11, shoulderR: 12, elbowL: 13, elbowR: 14,
    wristL: 15, wristR: 16, hipL: 23, hipR: 24, kneeL: 25, kneeR: 26,
    ankleL: 27, ankleR: 28 };
  function angle3(a, b, c) {
    const v1 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const v2 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const n1 = Math.hypot(v1[0], v1[1], v1[2]), n2 = Math.hypot(v2[0], v2[1], v2[2]);
    if (n1 < 1e-9 || n2 < 1e-9) return null;
    const cos = clamp((v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (n1 * n2), -1, 1);
    return Math.acos(cos) * R2D;
  }
  function landmarkSignature(lm) {
    if (!lm || !Array.isArray(lm) || lm.length < 29) return { ok: false, missing: ['cần mảng landmark MediaPipe 33 điểm ([x,y,z] mỗi điểm) — nhận được ' + (lm ? lm.length : 0) + ' điểm'] };
    const P = i => { const p = lm[i]; return p ? [p[0], p[1], p[2]] : null; };
    const g = {};
    // Triplet GIỐNG HỆT clipAngleSignature() (xem ghi chú ở đó) — nếu khác
    // triplet, 2 chữ ký lệch hệ thống ~22° và match sai ứng viên.
    const need = [['elbowL', 'shoulderL', 'elbowL', 'wristL'], ['elbowR', 'shoulderR', 'elbowR', 'wristR'],
      ['shoulderL', 'hipL', 'shoulderL', 'elbowL'], ['shoulderR', 'hipR', 'shoulderR', 'elbowR'],
      ['hipL', 'shoulderL', 'hipL', 'kneeL'], ['hipR', 'shoulderR', 'hipR', 'kneeR'],
      ['kneeL', 'hipL', 'kneeL', 'ankleL'], ['kneeR', 'hipR', 'kneeR', 'ankleR']];
    for (const row of need) {
      const a = P(LM[row[1]]), b = P(LM[row[2]]), c = P(LM[row[3]]);
      if (!a || !b || !c) return { ok: false, missing: ['thiếu landmark ' + row[1] + '/' + row[2] + '/' + row[3] + ' — landmark chưa đủ điểm'] };
      g[row[0]] = angle3(a, b, c);
    }
    return { ok: true, angles: g, keys: Object.keys(g),
      source: 'landmark MediaPipe 33 điểm (Đội 3 / videomocap cung cấp — module này không tự chạy MediaPipe, không đọc ảnh)',
      note: '8 góc thô (khuỷu/vai/hông/gối L+R). Góc landmark 2D/3D thô ≠ góc khớp rig — chỉ dùng để xếp hạng ứng viên, không dùng để retarget trực tiếp.' };
  }
  function clipAngleSignature(sc, anim, u) {
    const SK = gSK(), M = gM();
    if (!SK || !SK.worldAt || !M) return { ok: false, missing: ['thiếu SK.worldAt (02_skel.js)'] };
    const R = SK.roles(sc);
    // Làm tròn frame (SK.worldAt không floor frame lẻ — xem rootPathXZ).
    const W = SK.worldAt(sc, anim, Math.round(clamp(u == null ? 0.5 : u, 0, 1) * (anim.n - 1)));
    const P = role => { const j = R[role]; return j == null ? null : M.m4pos(W[j]); };
    const g = {};
    // TRIPLET GIỐNG HỆT landmarkSignature() để 2 chữ ký so được với nhau:
    // khuỷu: vai→khuỷu→cổ tay; vai: hông→vai→khuỷu; hông: vai→hông→gối;
    // gối: hông→gối→mắt cá. (Bản cũ dùng chest/spine làm đỉnh góc vai/hông
    // trong khi landmark không có chest/spine -> lệch hệ thống ~22°.)
    const need = [['elbowL', 'upperarm_L', 'lowerarm_L', 'hand_L'], ['elbowR', 'upperarm_R', 'lowerarm_R', 'hand_R'],
      ['shoulderL', 'upperleg_L', 'upperarm_L', 'lowerarm_L'], ['shoulderR', 'upperleg_R', 'upperarm_R', 'lowerarm_R'],
      ['hipL', 'upperarm_L', 'upperleg_L', 'lowerleg_L'], ['hipR', 'upperarm_R', 'upperleg_R', 'lowerleg_R'],
      ['kneeL', 'upperleg_L', 'lowerleg_L', 'foot_L'], ['kneeR', 'upperleg_R', 'lowerleg_R', 'foot_R']];
    for (const row of need) {
      const a = P(row[1]), b = P(row[2]), c = P(row[3]);
      if (!a || !b || !c) return { ok: false, missing: ['thiếu vai trò xương ' + row[1] + '/' + row[2] + '/' + row[3] + ' trên rig này'] };
      g[row[0]] = angle3(a, b, c);
    }
    return { ok: true, angles: g, u: u == null ? 0.5 : u };
  }
  function signatureDistance(sigA, sigB) {
    const keys = Object.keys(sigA);
    let sum = 0, n = 0;
    for (const k of keys) {
      if (sigA[k] == null || sigB[k] == null) continue;
      const d = sigA[k] - sigB[k];
      sum += d * d; n++;
    }
    if (!n) return { ok: false, missing: ['không có góc chung để so'] };
    const rms = Math.sqrt(sum / n);
    return { ok: true, rmsDeg: r2(rms), joints: n,
      score: r1(100 * Math.max(0, 1 - rms / 90)),
      formula: 'd_sig = RMS 8 góc khớp (khuỷu/vai/hông/gối L+R) [độ]; score = 100*max(0,1-d/90)' };
  }

  /* ================= §16 · THƯ VIỆN MOTION (mở rộng Pose Library 153) =================
     Entry: {id, name, vi, type, categories[], characterType, kind:'loop'|'oneshot',
     durationS, frames, fps, tags[], source:'procedural'|'mocap'|'pose', planId,
     anim (runtime, không lưu JSON), signature (8 góc key-pose, lưu được JSON)}.
     Pose tĩnh của 153 được nhập thành entry kind:'pose', frames:1. */
  function createLibrary() {
    return { version: '1.0-aigen-match-qc', createdAt: new Date().toISOString(),
      entries: [], note: 'Thư viện motion — PROCEDURAL trừ khi entry ghi rõ source mocap + file nguồn. Không lưu anim (track) trong JSON xuất — chỉ metadata + chữ ký góc.' };
  }
  function indexClip(sc, anim, meta) {
    meta = meta || {};
    const type = meta.type || CLIPSET12_TYPE[meta.id] || null;
    const sig = clipAngleSignature(sc, anim, 0.5);
    const entry = { id: meta.id || ('clip_' + (anim.name || 'noname')),
      name: meta.name || anim.name || 'clip', vi: meta.vi || '',
      type, categories: type ? (TYPE_TO_CATEGORIES[type] || []) : (meta.categories || []),
      characterType: meta.characterType || 'mixamo', kind: meta.kind || 'oneshot',
      durationS: r2(anim.n / (anim.fps || 30)), frames: anim.n, fps: anim.fps || 30,
      tags: meta.tags || [], source: meta.source || 'procedural', planId: meta.planId || null,
      anim, signature: sig.ok ? sig.angles : null, signatureNote: sig.ok ? '' : (sig.missing || []).join('; ') };
    return entry;
  }
  function indexClipset12(sc, builtSet) {
    const lib = createLibrary();
    const clips = (builtSet && builtSet.clips) || [];
    for (const r of clips) {
      if (!r.ok) continue;
      const d = r.def;
      lib.entries.push(indexClip(sc, r.anim, { id: d.id, name: d.label, vi: d.vi,
        kind: d.kind, characterType: 'mixamo', source: 'procedural',
        tags: [d.label.toLowerCase(), d.vi, 'clipset12', 'procedural', 'võ hiệp', 'wuxia'].concat(TYPE_TO_CATEGORIES[CLIPSET12_TYPE[d.id]] || []) }));
    }
    return lib;
  }
  function importPoseLib(lib, poseLib) {
    if (!poseLib || !Array.isArray(poseLib.poses)) return { ok: false, missing: ['poseLib không hợp lệ (cần {poses:[...]} dạng carong-pose 153)'] };
    let added = 0;
    for (const p of poseLib.poses) {
      lib.entries.push({ id: 'pose_' + p.id, name: p.name, vi: p.note || '',
        type: null, categories: p.category ? [p.category] : [], characterType: p.rig || 'mixamo',
        kind: 'pose', durationS: 0, frames: 1, fps: 30, tags: p.tags || [],
        source: p.source || 'pose', planId: null, anim: null, signature: null,
        pose: p, signatureNote: 'pose tĩnh 153 — chưa có chữ ký góc clip (cần anim để đo)' });
      added++;
    }
    return { ok: true, added, total: lib.entries.length };
  }
  function libAdd(lib, entry) {
    if (!lib || !Array.isArray(lib.entries)) return { ok: false, missing: ['library không hợp lệ'] };
    if (!entry || !entry.id) return { ok: false, missing: ['entry cần id'] };
    if (lib.entries.some(e => e.id === entry.id)) return { ok: false, missing: ['đã có entry "' + entry.id + '" trong thư viện'] };
    lib.entries.push(entry);
    return { ok: true, id: entry.id, total: lib.entries.length };
  }
  function libTag(lib, id, tag) {
    const e = lib.entries.find(x => x.id === id);
    if (!e) return { ok: false, missing: ['không có entry "' + id + '"'] };
    e.tags = e.tags || [];
    if (e.tags.indexOf(tag) < 0) e.tags.push(tag);
    return { ok: true, id, tags: e.tags.slice() };
  }
  function libDuplicate(lib, id, newId) {
    const e = lib.entries.find(x => x.id === id);
    if (!e) return { ok: false, missing: ['không có entry "' + id + '"'] };
    const copy = JSON.parse(JSON.stringify(Object.assign({}, e, { anim: undefined, pose: e.pose || undefined })));
    copy.id = newId || (id + '_copy');
    copy.name = (e.name || id) + ' (bản sao)';
    copy.anim = e.anim || null;
    copy.pose = e.pose || null;
    return libAdd(lib, copy);
  }
  function libToJSON(lib) {
    const slim = lib.entries.map(e => { const c = Object.assign({}, e); delete c.anim; return c; });
    return JSON.stringify({ version: lib.version, createdAt: lib.createdAt, note: lib.note, entries: slim }, null, 2);
  }
  function libFromJSON(json) {
    let d;
    try { d = JSON.parse(json); } catch (e) { return { ok: false, missing: ['JSON thư viện không đọc được: ' + e.message] }; }
    if (!d || !Array.isArray(d.entries)) return { ok: false, missing: ['JSON thiếu entries[]'] };
    const lib = createLibrary();
    lib.entries = d.entries;
    return { ok: true, lib, total: lib.entries.length };
  }

  /* ---- search: text (intent) + category + character + tag; xếp hạng bằng metric khi có anim mẫu ---- */
  function searchLibrary(sc, lib, query, opts) {
    opts = opts || {};
    const q = (query || '').trim();
    const intent = q ? parseIntent(q) : { ok: false, type: null, categories: [] };
    const wantCat = opts.category || null;
    const wantChar = opts.characterType || null;
    const wantKind = opts.kind || null;
    let pool = (lib && lib.entries) ? lib.entries.slice() : [];
    const matchedBy = [];
    if (intent.ok && intent.type) matchedBy.push('intent:' + intent.type + ' (' + intent.source + ')');
    if (wantCat) matchedBy.push('category:' + wantCat);
    if (wantChar) matchedBy.push('character:' + wantChar);
    if (q && !intent.ok) {
      // Fallback: tìm theo tên/tag — DÙNG LẠI POSELIB.libSearch khi có poseLib
      // đính kèm; ở đây lọc trực tiếp trên entry (tên + vi + tag), ghi rõ.
      const nq = normVN(q);
      pool = pool.filter(e => normVN((e.name || '') + ' ' + (e.vi || '') + ' ' + (e.tags || []).join(' ') + ' ' + (e.id || '')).indexOf(nq) >= 0);
      matchedBy.push('keyword-fallback (tên/tag, không nhận diện được intent)');
    }
    if (intent.ok && intent.type) {
      pool = pool.filter(e => e.type === intent.type || (e.categories || []).indexOf(intent.categories[0]) >= 0 || (intent.categories || []).some(c => (e.categories || []).indexOf(c) >= 0));
      matchedBy.push('type=' + intent.type + ' categories=' + (intent.categories || []).join(','));
    }
    if (wantCat) pool = pool.filter(e => (e.categories || []).indexOf(wantCat) >= 0);
    if (wantChar && wantChar !== 'any') pool = pool.filter(e => e.characterType === wantChar || e.characterType === 'any');
    if (wantKind) pool = pool.filter(e => e.kind === wantKind);
    // Xếp hạng: nếu có clip mẫu (opts.sampleAnim) thì xếp theo motion similarity
    // thật; nếu không, xếp theo độ khớp intent (type khớp = 100, category khớp = 70).
    const results = [];
    for (const e of pool) {
      let score = null, scoreKind = 'intent';
      if (opts.sampleAnim && e.anim && sc) {
        const md = motionDistance(sc, opts.sampleAnim, e.anim, { samples: opts.samples || 8 });
        if (md.ok) { score = md.score; scoreKind = 'motion-similarity (hình học)'; }
      }
      if (score == null) {
        if (intent.ok && e.type === intent.type) score = 100;
        else if (intent.ok && (intent.categories || []).some(c => (e.categories || []).indexOf(c) >= 0)) score = 70;
        else if (wantCat) score = 70;
        else score = 50;
      }
      results.push({ entry: e, score, scoreKind,
        similarity: scoreKind.indexOf('motion') === 0 ? { score, formula: 'xem motionDistance()' } : null });
    }
    results.sort((a, b) => b.score - a.score);
    const top = opts.limit ? results.slice(0, opts.limit) : results;
    return { ok: true, query: q, intent, matchedBy, total: pool.length, returned: top.length,
      results: top.map(r => ({ id: r.entry.id, name: r.entry.name, vi: r.entry.vi,
        type: r.entry.type, categories: r.entry.categories, characterType: r.entry.characterType,
        kind: r.entry.kind, durationS: r.entry.durationS, frames: r.entry.frames,
        tags: r.entry.tags, source: r.entry.source, score: r.score, scoreKind: r.scoreKind })),
      note: 'Similarity = metric hình học (góc khớp + quỹ đạo hông + thời lượng), KHÔNG embedding, KHÔNG model AI. Điểm 100 = khớp intent/type chính xác hoặc motion giống hệt (d=0).' };
  }
  function matchByClip(sc, lib, sampleAnim, opts) {
    opts = opts || {};
    if (!sampleAnim) return { ok: false, missing: ['cần clip mẫu (anim) để match'] };
    const r = searchLibrary(sc, lib, '', Object.assign({}, opts, { sampleAnim }));
    r.method = 'matchByClip — motion similarity hình học trên toàn bộ thư viện';
    return r;
  }
  /* So 1 TƯ THẾ với clip: lấy frame KHỚP NHẤT trong clip (min theo u),
     KHÔNG lấy trung bình cả clip — 1 pose truy vấn so với trung bình toàn
     bộ chu kỳ sẽ thua cả clip khác có chu kỳ đều (đo thật: query Attack01
     cho sprint 74,1 > attack01 62,4 khi dùng motionDistance). */
  function poseQueryBest(sc, poseObj, anim, o) {
    o = o || {};
    const POSE = gPOSE(), M = gM();
    if (!POSE || !M || !M.qangle) return { ok: false, missing: ['thiếu POSE/M.qangle (10_pose.js, 01_math.js)'] };
    if (!poseObj || !poseObj.r) return { ok: false, missing: ['cần pose object {r:[quat], t:[...]} (POSE.sample / POSE.fromRest)'] };
    const K = o.samples || 9;
    let best = null;
    for (let k = 0; k < K; k++) {
      const u = K === 1 ? 0 : k / (K - 1);
      const pb = POSE.sample(sc, anim, u * (anim.n - 1));
      let sum = 0, cnt = 0, worst = 0;
      for (const j of sc.joints) {
        const d = quatAngleDeg(poseObj.r[j], pb.r[j]);
        sum += d; cnt++;
        if (d > worst) worst = d;
      }
      const mean = cnt ? sum / cnt : 0;
      if (!best || mean < best.meanDeg) best = { meanDeg: mean, maxDeg: worst, u };
    }
    return { ok: true, meanDeg: r2(best.meanDeg), maxDeg: r2(best.maxDeg), bestU: best.u,
      score: r1(100 * Math.max(0, 1 - best.meanDeg / 90)),
      formula: 'd_pose_query = min_u mean_j angle(q_query_j, q_clip(u)_j) [độ]; score = 100*max(0,1-d/90)' };
  }
  function matchBySkeletonPose(sc, lib, jointsEuler, opts) {
    // jointsEuler: {role: [rx,ry,rz]} độ, so với tư thế nghỉ — so với frame
    // khớp nhất của từng clip bằng poseQueryBest (best-frame, không mean).
    opts = opts || {};
    const POSE = gPOSE(), SK = gSK();
    if (!POSE || !SK || !POSE.fromRest || !POSE.setLocalEuler) return { ok: false, missing: ['thiếu POSE.fromRest/setLocalEuler (10_pose.js) — chưa match được skeleton pose'] };
    const R = SK.roles(sc);
    const p = POSE.fromRest(sc);
    for (const role of Object.keys(jointsEuler || {})) {
      const j = R[role]; if (j == null) continue;
      POSE.setLocalEuler(p, j, jointsEuler[role]);
    }
    const results = [];
    for (const e of (lib.entries || [])) {
      if (!e.anim) continue;
      const b = poseQueryBest(sc, p, e.anim, { samples: opts.samples || 9 });
      if (!b.ok) continue;
      results.push({ id: e.id, name: e.name, vi: e.vi, type: e.type, categories: e.categories,
        kind: e.kind, score: b.score, meanDeg: b.meanDeg, bestU: b.bestU,
        scoreKind: 'pose-similarity best-frame (min_u mean góc khớp, hình học)' });
    }
    results.sort((a, b) => b.score - a.score);
    return { ok: true, method: 'matchBySkeletonPose — best-frame pose similarity (quaternion, hình học)',
      total: results.length, results: opts.limit ? results.slice(0, opts.limit) : results };
  }
  function matchByLandmarks(sc, lib, landmarks, opts) {
    opts = opts || {};
    const sig = landmarkSignature(landmarks);
    if (!sig.ok) return { ok: false, missing: sig.missing, method: 'matchByLandmarks — INTERFACE: nhận landmark MediaPipe 33 điểm do Đội 3/videomocap cung cấp' };
    const results = [];
    for (const e of (lib.entries || [])) {
      if (!e.anim) continue;
      // So với 3 key-pose của clip (u=0.25/0.5/0.75), lấy điểm tốt nhất.
      let best = null;
      for (const u of [0.25, 0.5, 0.75]) {
        const cs = clipAngleSignature(sc, e.anim, u);
        if (!cs.ok) continue;
        const d = signatureDistance(sig.angles, cs.angles);
        if (!d.ok) continue;
        if (!best || d.score > best.score) best = { score: d.score, rmsDeg: d.rmsDeg, u };
      }
      if (best) results.push({ id: e.id, name: e.name, vi: e.vi, type: e.type,
        categories: e.categories, score: best.score, rmsDeg: best.rmsDeg, bestU: best.u,
        scoreKind: 'landmark-signature (RMS 8 góc khớp, hình học)' });
    }
    results.sort((a, b) => b.score - a.score);
    return { ok: true, method: 'matchByLandmarks — landmark MediaPipe 33 điểm → 8 góc khớp → RMS vs key-pose clip',
      source: sig.source, note: sig.note, total: results.length,
      results: opts.limit ? results.slice(0, opts.limit) : results };
  }
  function matchByVideo() {
    return { ok: false, missing: ['match bằng video CHƯA CÓ trong module này — video → take MediaPipe thuộc videomocap (135/161+, vòng khác đang làm); khi có take, dùng matchByClip() với anim đã retarget qua MOCAPX.retargetV2. Interface giữ chỗ, không giả vờ xử lý video.'],
      method: 'matchByVideo (interface — chờ videomocap 161+)' };
  }
  function compareEntries(sc, lib, idA, idB, opts) {
    const a = (lib.entries || []).find(e => e.id === idA);
    const b = (lib.entries || []).find(e => e.id === idB);
    if (!a || !b) return { ok: false, missing: ['không có entry ' + (!a ? idA : idB) + ' trong thư viện'] };
    if (!a.anim || !b.anim) return { ok: false, missing: ['cả 2 entry cần có anim runtime để so motion (entry pose tĩnh 153 không so được motion)'] };
    const md = motionDistance(sc, a.anim, b.anim, opts);
    if (!md.ok) return md;
    return Object.assign({ ok: true, a: idA, b: idB }, md);
  }
  function retargetEntry(scSrc, lib, id, scTgt, map, opts) {
    const e = (lib.entries || []).find(x => x.id === id);
    if (!e || !e.anim) return { ok: false, missing: ['không có entry/clip "' + id + '" để retarget'] };
    if (!hasMOCAPX() || !MOCAPX.retargetV2) return { ok: false, missing: ['thiếu MOCAPX.retargetV2 (107) — chưa retarget được'] };
    const r = MOCAPX.retargetV2(scSrc, e.anim, scTgt, map, opts || {});
    if (!r.ok) return r;
    return { ok: true, id, from: e.name, error: r.error || null, anim: r.anim || null,
      note: 'Retarget delta-from-rest + limb-length-aware (107) — KHÔNG dùng công thức rest⁻¹ @ src_world (cấm).' };
  }
  function batchExport(sc, lib, ids, format, opts) {
    opts = opts || {};
    if (!hasEXPORTX()) return { ok: false, missing: ['thiếu EXPORTX (109) — chưa xuất batch được'] };
    const anims = [];
    const missing = [];
    for (const id of (ids || [])) {
      const e = (lib.entries || []).find(x => x.id === id);
      if (e && e.anim) anims.push(e.anim);
      else missing.push(id);
    }
    if (!anims.length) return { ok: false, missing: ['không có clip nào để xuất' + (missing.length ? ' — thiếu: ' + missing.join(', ') : '')] };
    const fmt = (format || 'glb').toLowerCase();
    let r;
    if (fmt === 'glb' && EXPORTX.exportGLB) r = EXPORTX.exportGLB(sc, anims, { base: opts.base || 'aigen_match_batch' });
    else if (fmt === 'bvh' && EXPORTX.exportBVH) r = EXPORTX.exportBVH(sc, anims, { base: opts.base || 'aigen_match_batch' });
    else if (fmt === 'fbx' && EXPORTX.exportFBX) r = EXPORTX.exportFBX(sc, anims, { base: opts.base || 'aigen_match_batch' });
    else return { ok: false, missing: ['EXPORTX không có export ' + fmt.toUpperCase() + ' cho nhiều clip'] };
    return Object.assign({}, r, { clips: anims.length, missingIds: missing, format: fmt,
      note: 'Batch export ' + anims.length + ' clip (' + fmt.toUpperCase() + ') — PROCEDURAL, ghi rõ nguồn trong metadata từng clip.' });
  }

  /* ================= §19 · BẢNG MAP QC ↔ RigClaude (BẢN TẠM) =================
     Lập từ ~/workspace/Blender-studio64/scripts/diagnosis_rules.json THẬT
     (total 730 luật, đếm nhóm bằng script 2026-12-06): PH 60, VR 56, S 40,
     R 36, BAS 30, VH 26, A 25, 3A 22, E 22, L 22, S2 21, U 20, KF 18,
     Q 17, W 16, K 16, D 14, G 14, M 14, AS 14, TM 14, PT 12, AI 12,
     IK 12, C 11, O 11, J 10, N 10, B 9, H 9, Z 9, P 8, T 8, Y 7, C2 6,
     F 6, C1 5, S1 5, R1 4, A1 4, G1 4, P1 4, U1 5, R2 5, U2 4, A2 3,
     G2 3, P2 3, GT 2, X 4, MO 1.
     Rule id dưới đây là ID THẬT trong file (GEN_<nhóm>_<tên>); nhóm nào
     chưa có rule tương ứng chính xác thì ghi rigclaudeGroup + "chưa có
     rule 1–1 — chờ Đội 2 chốt". TRẠNG THÁI TOÀN BẢNG: PROVISIONAL. */
  const QC_MAP_STATUS = 'PROVISIONAL — bản tạm do Đội 8 lập từ diagnosis_rules.json (730 luật); chờ Đội 2 chốt QC-MAP-AIGEN.md. Không dùng bảng này để claim "đã pass RigClaude".';
  const QC_MAP = [
    { qcScore: 'Skeleton', qcCheck: 'Đủ vai trò humanoid bắt buộc', rigclaudeGroup: 'R (36)', rigclaudeRules: ['GEN_R_humanoid'], jsValidator: 'QA.runGroups skeleton (SK.roles + ANALYZER.checkHierarchy)', status: 'PROVISIONAL' },
    { qcScore: 'Skeleton', qcCheck: 'Thứ tự cha-trước-con, không trùng tên, không vòng lặp', rigclaudeGroup: 'R (36)', rigclaudeRules: ['GEN_R_humanoid'], jsValidator: 'QA.runGroups skeleton', status: 'PROVISIONAL' },
    { qcScore: 'Skeleton', qcCheck: 'Tư thế nghỉ đối xứng L/R, hông giữa 2 đùi', rigclaudeGroup: 'L (22)', rigclaudeRules: ['GEN_L_rest_sym', 'GEN_L_rest_hips_off'], jsValidator: 'QA.runGroups skeleton (chưa đo trực tiếp — ghi rõ trong issue khi SKIP)', status: 'PROVISIONAL' },
    { qcScore: 'Skeleton', qcCheck: 'Xương lá / độ dài xương = 0', rigclaudeGroup: 'R (36) + F (6)', rigclaudeRules: ['GEN_F_bones'], jsValidator: 'QA.runGroups bone (INFO — luật xương lá 0 mm kiểm bằng Blender)', status: 'PROVISIONAL' },
    { qcScore: 'Pose', qcCheck: 'COM trong support polygon lúc nghỉ', rigclaudeGroup: 'PH (60)', rigclaudeRules: ['GEN_PH_zmp_in_polygon', 'GEN_PH_zmp_margin'], jsValidator: 'QA.runGroups pose (POSEX.com + support polygon)', status: 'PROVISIONAL' },
    { qcScore: 'Pose', qcCheck: 'Tay xuyên thân (proxy tay–ngực)', rigclaudeGroup: 'Y (7)', rigclaudeRules: ['GEN_Y_arm_pen_L', 'GEN_Y_arm_pen_R'], jsValidator: 'QA.runGroups hand (proxy 0,15 m — CHƯA có luật tay xuyên thân trong QA JS)', status: 'PROVISIONAL' },
    { qcScore: 'Motion', qcCheck: 'Pop / giật frame (tốc độ xoay lớn nhất)', rigclaudeGroup: 'X (4)', rigclaudeRules: ['GEN_X_clip'], jsValidator: 'AIGENMATCHQC.popOf (đo trực tiếp) + QA joint (SOLVE.quality)', status: 'PROVISIONAL' },
    { qcScore: 'Motion', qcCheck: 'Rung tay / rung chân cấp frame', rigclaudeGroup: 'Q (17)', rigclaudeRules: ['GEN_Q_hand_jitter', 'GEN_Q_foot_jitter'], jsValidator: 'QA physics (SOLVE.quality rung) — chưa có đo Q trực tiếp trong JS', status: 'PROVISIONAL' },
    { qcScore: 'Motion', qcCheck: 'Nối vòng lặp (seam đầu–cuối)', rigclaudeGroup: 'A (25) / KF (18)', rigclaudeRules: [], rigclaudeNote: 'chưa có rule 1–1 cho loop seam — chờ Đội 2 chốt', jsValidator: 'AIGENMATCHQC.loopSeamOf + QA loop (SOLVE.quality)', status: 'PROVISIONAL' },
    { qcScore: 'Motion', qcCheck: 'Mật độ keyframe / track tĩnh', rigclaudeGroup: 'KF (18)', rigclaudeRules: [], rigclaudeNote: 'KF là keyframe mặt (môi/hàm) trong bộ 730 — keyframe body chưa có rule 1–1, chờ Đội 2 chốt', jsValidator: 'QA keyframe (đếm key/track)', status: 'PROVISIONAL' },
    { qcScore: 'Motion', qcCheck: 'Sải chân Walk/Run theo chiều cao', rigclaudeGroup: 'W (16)', rigclaudeRules: ['GEN_W_stride_walk', 'GEN_W_stride_run'], jsValidator: 'chưa có đo stride trong QA JS — ghi rõ SKIP trong QC', status: 'PROVISIONAL' },
    { qcScore: 'Physics', qcCheck: 'ZMP/COM ngoài support polygon trong clip', rigclaudeGroup: 'PH (60)', rigclaudeRules: ['GEN_PH_zmp_in_polygon', 'GEN_PH_zmp_margin'], jsValidator: 'QA balance (POSEX.com từng frame)', status: 'PROVISIONAL' },
    { qcScore: 'Physics', qcCheck: 'Gối/khuỷu gập ngược, khớp xoay quá giới hạn vai trò', rigclaudeGroup: 'X (4)', rigclaudeRules: ['GEN_X_bone', 'GEN_X_clip'], jsValidator: 'QA joint (SOLVE.quality)', status: 'PROVISIONAL' },
    { qcScore: 'Physics', qcCheck: 'Chuỗi IK 2-bone + hiệu chuẩn pole-angle', rigclaudeGroup: 'IK (12)', rigclaudeRules: ['GEN_IK_chains', 'GEN_IK_pole_calib'], jsValidator: 'QA ikfk (CONSTRAINTS2.selfCheck Fix B)', status: 'PROVISIONAL' },
    { qcScore: 'Contact', qcCheck: 'Trượt chân khi chạm đất', rigclaudeGroup: 'Q (17) / A (25)', rigclaudeRules: ['GEN_Q_foot_jitter'], rigclaudeNote: 'chưa có rule trượt chân 1–1 — Q_foot_jitter là rung chân, gần nhất; chờ Đội 2 chốt', jsValidator: 'AIGENMATCHQC.footSlideOf + QA foot (SOLVE.quality %H)', status: 'PROVISIONAL' },
    { qcScore: 'Contact', qcCheck: 'Chìm sàn / lún cổ chân', rigclaudeGroup: 'X (4)', rigclaudeRules: ['GEN_X_clip'], rigclaudeNote: 'X_clip là chỉ số tự sinh theo clip (gồm mắt cá) — chờ Đội 2 chốt rule chìm sàn', jsValidator: 'AIGENMATCHQC.soleMinOf + QA foot (MOCAPX.measureFloorPen)', status: 'PROVISIONAL' },
    { qcScore: 'Retarget', qcCheck: 'Lệch hướng/vị trí sau retarget', rigclaudeGroup: 'R (36) / IK (12)', rigclaudeRules: ['GEN_R_humanoid', 'GEN_IK_chains'], jsValidator: 'MOCAPX.measureRetargetError / retargetV2 identity', status: 'PROVISIONAL' },
    { qcScore: 'Export', qcCheck: 'FBX/GLB/BVH round-trip (đủ clip, đủ xương)', rigclaudeGroup: 'S (40) + F (6) + AI (12)', rigclaudeRules: ['GEN_F_magic', 'GEN_F_bones', 'GEN_S_ANIMATION_DUPLICATE_TARGETS', 'GEN_AI_anim_empty', 'GEN_AI_channel_empty'], jsValidator: 'QA export (opts.exported) + AIGENMATCHQC.roundTripGLB', status: 'PROVISIONAL' },
    { qcScore: 'Export', qcCheck: 'Cấu trúc node/mesh/weight trong file xuất', rigclaudeGroup: 'S (40) + BAS (30)', rigclaudeRules: ['GEN_S_NODE_SKINNED_MESH_NON_ROOT', 'GEN_S_ACCESSOR_WEIGHTS_NON_NORMALIZED'], jsValidator: 'QA export + kiểm bằng Blender (không chạy trong JS)', status: 'PROVISIONAL' },
  ];

  /* ================= §19 · ĐO RIÊNG (không phụ thuộc QA) ================= */
  function popOf(sc, anim) {
    const POSE = gPOSE(), M = gM();
    if (!POSE || !M || !M.qangle) return { ok: false, missing: ['thiếu POSE/M.qangle'] };
    let mx = 0, mf = -1, mj = null;
    let prev = POSE.sample(sc, anim, 0);
    for (let k = 1; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      for (const j of sc.joints) {
        const d = M.qangle(prev.r[j], p.r[j]) * R2D;
        if (d > mx) { mx = d; mf = k; mj = sc.nodes[j].name; }
      }
      prev = p;
    }
    return { ok: true, maxPopDeg: r2(mx), popFrame: mf, popJoint: mj,
      verdict: mx > 60 ? 'FAIL (>60°/frame — RigClaude TH pop_fail)' : mx > 25 ? 'WARN (>25°/frame — pop_warn)' : 'PASS' };
  }
  function soleMinOf(sc, anim) {
    const SK = gSK(), M = gM();
    if (!SK || !SK.worldAt || !M) return { ok: false, missing: ['thiếu SK.worldAt'] };
    const R = SK.roles(sc);
    if (R.foot_L == null) return { ok: false, missing: ['thiếu vai trò foot_L'] };
    const W0 = SK.worldRest(sc);
    const ankleH = {};
    for (const s of ['L', 'R']) {
      const f = R['foot_' + s];
      ankleH[s] = f != null ? Math.max(0, M.m4pos(W0[f])[1]) : 0;
    }
    let minSole = Infinity, minFrame = -1, minSide = null;
    for (let k = 0; k < anim.n; k++) {
      const W = SK.worldAt(sc, anim, k);
      for (const s of ['L', 'R']) {
        const f = R['foot_' + s]; if (f == null) continue;
        const sole = M.m4pos(W[f])[1] - (ankleH[s] || 0);
        const tj = R['toe_' + s];
        const toe = tj != null ? M.m4pos(W[tj])[1] : Infinity;
        const m = Math.min(sole, toe);
        if (m < minSole) { minSole = m; minFrame = k; minSide = s; }
      }
    }
    return { ok: true, minSoleMm: r1(minSole * 1000), minFrame, minSide,
      verdict: minSole * 1000 < -5 ? 'FAIL (chìm > 5 mm — ngưỡng clipset12)' : minSole * 1000 < -1 ? 'WARN' : 'PASS' };
  }
  function footSlideOf(sc, anim) {
    const SK = gSK(), M = gM();
    if (!SK || !SK.worldAt || !M) return { ok: false, missing: ['thiếu SK.worldAt'] };
    const R = SK.roles(sc);
    if (R.foot_L == null) return { ok: false, missing: ['thiếu vai trò foot_L'] };
    const W0 = SK.worldRest(sc);
    const ankleH = {};
    for (const s of ['L', 'R']) {
      const f = R['foot_' + s];
      ankleH[s] = f != null ? Math.max(0, M.m4pos(W0[f])[1]) : 0;
    }
    const fps = anim.fps || 30;
    const out = {};
    let worst = 0;
    for (const s of ['L', 'R']) {
      const f = R['foot_' + s]; if (f == null) continue;
      let start = null, startPos = null, maxRun = 0;
      for (let k = 0; k < anim.n; k++) {
        const W = SK.worldAt(sc, anim, k);
        const p = M.m4pos(W[f]);
        const soleMm = (p[1] - (ankleH[s] || 0)) * 1000;
        const contact = soleMm <= 8;
        if (contact && start == null) { start = k; startPos = [p[0], p[2]]; }
        if ((!contact || k === anim.n - 1) && start != null) { start = null; startPos = null; }
        if (contact && startPos) {
          const d = Math.hypot(p[0] - startPos[0], p[2] - startPos[2]) * 1000;
          if (d > maxRun) maxRun = d;
        }
      }
      out[s] = { maxRunMm: r1(maxRun) };
      if (maxRun > worst) worst = maxRun;
    }
    return { ok: true, slideMm: out, maxMm: r1(worst),
      verdict: worst > 90 ? 'FAIL (>90 mm = 5% H trên người 1,8 m)' : worst > 36 ? 'WARN (>36 mm = 2% H)' : 'PASS' };
  }
  function loopSeamOf(sc, anim) {
    const POSE = gPOSE(), M = gM();
    if (!POSE || !M || !M.qangle) return { ok: false, missing: ['thiếu POSE/M.qangle'] };
    const p0 = POSE.sample(sc, anim, 0), p1 = POSE.sample(sc, anim, anim.n - 1);
    let worst = 0, wj = null;
    for (const j of sc.joints) {
      const d = M.qangle(p0.r[j], p1.r[j]) * R2D;
      if (d > worst) { worst = d; wj = sc.nodes[j].name; }
    }
    return { ok: true, seamDeg: r2(worst), worstJoint: wj,
      verdict: worst > 10 ? 'FAIL (>10°)' : worst > 3 ? 'WARN (>3° — ngưỡng QA loopSeamDeg)' : 'PASS' };
  }
  function comOutsideFrac(sc, anim) {
    const SK = gSK(), POSEX = gPOSEX();
    if (!SK || !POSEX || !POSEX.com) return { ok: false, missing: ['thiếu POSEX.com (15_posex.js) — chưa đo COM'] };
    const R = SK.roles(sc);
    const step = Math.max(1, Math.floor(anim.n / 60));
    let nOut = 0, nTot = 0;
    for (let k = 0; k < anim.n; k += step) {
      const W = SK.worldAt(sc, anim, k);
      const c = POSEX.com(sc, W);
      // Support polygon thô: hình chữ nhật bao 2 bàn chân (±0,12 m).
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, nPts = 0;
      for (const s of ['L', 'R']) {
        const j = R['foot_' + s]; if (j == null) continue;
        const M = gM(); const p = M.m4pos(W[j]);
        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
        minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]); nPts++;
      }
      nTot++;
      if (nPts === 0) continue;
      const inside = c[0] >= minX - 0.12 && c[0] <= maxX + 0.12 && c[2] >= minZ - 0.12 && c[2] <= maxZ + 0.12;
      if (!inside) nOut++;
    }
    return { ok: true, outsideFrames: nOut, sampledFrames: nTot,
      outsidePct: nTot ? r1(100 * nOut / nTot) : 0 };
  }
  function roundTripGLB(sc, anims) {
    if (!hasEXPORTX() || !EXPORTX.exportGLB) return { ok: false, missing: ['thiếu EXPORTX.exportGLB (109)'] };
    if (!hasGLTF() || !GLTF.parse) return { ok: false, missing: ['thiếu GLTF.parse (03)'] };
    const ex = EXPORTX.exportGLB(sc, anims, { base: 'aigen_qc_check' });
    if (!ex.ok || !ex.bytes) return { ok: false, missing: ['xuất GLB thất bại: ' + ((ex.missing || []).join('; ') || ex.error || '?')] };
    const sc2 = GLTF.parse(new Uint8Array(ex.bytes).buffer);
    const names = sc2.anims.map(a => a.name);
    const missing = anims.filter(a => names.indexOf(a.name) < 0).map(a => a.name);
    return { ok: missing.length === 0, bytes: ex.byteLength || ex.bytes.length,
      animsIn: anims.length, animsOut: sc2.anims.length, jointsOut: sc2.joints.length,
      missing, note: 'Round-trip GLB: xuất bằng EXPORTX rồi nhập lại bằng GLTF.parse, đếm đủ clip.' };
  }

  /* ================= §19 · 7 ĐIỂM RIÊNG =================
     Mỗi điểm: {score 0–100 | null, status PASS/WARN/FAIL/SKIP, checks[], issues[]}.
     Issue: {id, severity CRITICAL|WARN|INFO, qcScore, rigclaudeRule, message, frame, value}.
     Điểm = 100 − 25×(#FAIL check) − 10×(#WARN check), kẹp 0–100.
     KHÔNG tính điểm tổng hợp — runQC() KHÔNG trả overallScore. */
  const QC_SCORES = ['Skeleton', 'Pose', 'Motion', 'Physics', 'Contact', 'Retarget', 'Export'];
  const QC_THRESHOLDS = { pass: 80, warn: 60 };
  function scoreFromChecks(checks) {
    let score = 100;
    for (const c of checks) {
      if (c.status === 'FAIL') score -= 25;
      else if (c.status === 'WARN') score -= 10;
    }
    score = clamp(score, 0, 100);
    const hasFail = checks.some(c => c.status === 'FAIL');
    const hasWarn = checks.some(c => c.status === 'WARN');
    return { score, status: hasFail ? 'FAIL' : hasWarn ? 'WARN' : 'PASS' };
  }
  function qaGroupChecks(qaRes, ids) {
    if (!qaRes || !qaRes.groups) return null;
    const out = [];
    for (const id of ids) {
      const g = qaRes.groups.find(x => x.id === id);
      if (!g) continue;
      for (const c of (g.checks || [])) out.push({ name: g.name + ' · ' + c.name, status: c.status, value: c.value, detail: c.detail || '' });
    }
    return out;
  }
  function runQC(sc, anim, opts) {
    opts = opts || {};
    const H = (gSK() && gSK().height) ? gSK().height(sc).h : 1.8;
    const issues = [];
    const scores = {};
    const sources = [];
    const skipped = [];
    let qaRes = null;
    if (hasQA() && QA.runGroups) {
      try { qaRes = QA.runGroups(sc, anim, opts.qaOpts || {}); sources.push('QA.runGroups (123) — 15 nhóm'); }
      catch (e) { skipped.push('QA.runGroups lỗi: ' + e.message); }
    } else skipped.push('QA (123) chưa nạp — điểm QC chỉ dùng đo riêng trong file này');

    const addIssue = (qcScore, severity, rigclaudeRule, message, frame, value) => {
      issues.push({ id: 'QC-' + qcScore.toUpperCase() + '-' + (issues.length + 1),
        severity, qcScore, rigclaudeRule: rigclaudeRule || null, message, frame: frame != null ? frame : null,
        value: value != null ? value : null });
    };
    const buildScore = (name, checks, note) => {
      if (!checks || !checks.length) {
        scores[name] = { score: null, status: 'SKIP', checks: [], issues: [], note: note || 'không có validator nào đo được điểm này' };
        skipped.push(name + ': SKIP — ' + (note || 'không có validator'));
        return;
      }
      const s = scoreFromChecks(checks);
      scores[name] = { score: s.score, status: s.status, checks, issues: issues.filter(i => i.qcScore === name), note: note || '' };
    };

    // 1 · Skeleton
    {
      const checks = qaGroupChecks(qaRes, ['skeleton', 'bone', 'joint', 'ikfk']) || [];
      const R = gSK() ? gSK().roles(sc) : {};
      const need = ['hips', 'spine', 'head', 'upperarm_L', 'upperarm_R', 'upperleg_L', 'upperleg_R'];
      const miss = need.filter(r => R[r] == null);
      // Đo trực tiếp LUÔN (không chỉ khi thiếu) để điểm Skeleton không bị
      // SKIP oan nếu QA.runGroups lỗi — check này độc lập với QA.
      checks.push({ name: 'Đủ vai trò humanoid (đo trực tiếp)', status: miss.length ? 'FAIL' : 'PASS', value: (need.length - miss.length) + '/' + need.length + (miss.length ? ' — thiếu: ' + miss.join(', ') : ''), detail: 'GEN_R_humanoid' });
      if (miss.length) {
        checks.push({ name: 'Đủ vai trò humanoid (đo trực tiếp)', status: 'FAIL', value: 'thiếu: ' + miss.join(', '), detail: 'GEN_R_humanoid' });
        addIssue('Skeleton', 'CRITICAL', 'GEN_R_humanoid', 'Thiếu xương humanoid bắt buộc: ' + miss.join(', ') + ' — không retarget được clip Mixamo/Unity', null, miss.join(','));
      }
      for (const c of checks) if (c.status === 'FAIL') addIssue('Skeleton', 'WARN', null, c.name + ': ' + c.value, null, c.value);
      buildScore('Skeleton', checks, 'QA skeleton/bone/joint/ikfk + đo vai trò humanoid trực tiếp');
    }
    // 2 · Pose
    {
      const checks = qaGroupChecks(qaRes, ['pose']) || [];
      const com = comOutsideFrac(sc, anim);
      if (com.ok) {
        checks.push({ name: 'COM ngoài support polygon (mẫu ' + com.sampledFrames + ' frame)', status: com.outsidePct === 0 ? 'PASS' : com.outsidePct > 50 ? 'FAIL' : 'WARN', value: com.outsideFrames + '/' + com.sampledFrames + ' frame (' + com.outsidePct + '%)', detail: 'GEN_PH_zmp_in_polygon (support polygon thô ±0,12 m quanh bàn chân)' });
        if (com.outsidePct > 50) addIssue('Pose', 'CRITICAL', 'GEN_PH_zmp_in_polygon', 'COM ngoài support polygon ở ' + com.outsidePct + '% frame mẫu — nhân vật không giữ được thăng bằng', null, com.outsidePct + '%');
        else if (com.outsidePct > 0) addIssue('Pose', 'WARN', 'GEN_PH_zmp_in_polygon', 'COM ngoài support polygon ở ' + com.outsideFrames + '/' + com.sampledFrames + ' frame mẫu', null, com.outsidePct + '%');
      } else skipped.push('Pose: COM — ' + (com.missing || []).join('; '));
      buildScore('Pose', checks, 'QA pose + COM/support polygon');
    }
    // 3 · Motion
    {
      const checks = qaGroupChecks(qaRes, ['trajectory', 'keyframe', 'loop']) || [];
      const pop = popOf(sc, anim);
      if (pop.ok) {
        checks.push({ name: 'Pop lớn nhất / frame', status: pop.verdict, value: pop.maxPopDeg + '° @frame ' + pop.popFrame + ' (' + (pop.popJoint || '?') + ')', detail: 'GEN_X_clip — ngưỡng 25° WARN / 60° FAIL' });
        if (pop.maxPopDeg > 60) addIssue('Motion', 'CRITICAL', 'GEN_X_clip', 'Pop ' + pop.maxPopDeg + '°/frame @frame ' + pop.popFrame + ' (' + pop.popJoint + ') — vượt 60°/frame', pop.popFrame, pop.maxPopDeg + '°');
        else if (pop.maxPopDeg > 25) addIssue('Motion', 'WARN', 'GEN_X_clip', 'Pop ' + pop.maxPopDeg + '°/frame @frame ' + pop.popFrame + ' (' + pop.popJoint + ') — vượt 25°/frame (warn)', pop.popFrame, pop.maxPopDeg + '°');
      }
      const isLoop = opts.loop === true || (anim.meta && anim.meta.kind === 'loop');
      if (isLoop) {
        const seam = loopSeamOf(sc, anim);
        if (seam.ok) {
          checks.push({ name: 'Nối vòng lặp (seam đầu–cuối)', status: seam.verdict, value: seam.seamDeg + '° (' + (seam.worstJoint || '?') + ')', detail: 'ngưỡng 3° WARN / 10° FAIL' });
          if (seam.seamDeg > 10) addIssue('Motion', 'CRITICAL', null, 'Loop seam ' + seam.seamDeg + '° (' + seam.worstJoint + ') — vượt 10°, clip lặp sẽ giật', null, seam.seamDeg + '°');
          else if (seam.seamDeg > 3) addIssue('Motion', 'WARN', null, 'Loop seam ' + seam.seamDeg + '° — vượt 3°', null, seam.seamDeg + '°');
        }
      }
      buildScore('Motion', checks, 'QA trajectory/keyframe/loop + pop + loop seam (đo riêng)');
    }
    // 4 · Physics
    {
      const checks = qaGroupChecks(qaRes, ['physics', 'balance']) || [];
      if (!checks.length && gSOLVE() && gSOLVE().quality) {
        // Fallback khi QA.runGroups lỗi: đo rung trực tiếp qua SOLVE.quality.
        try {
          const q = gSOLVE().quality(sc, anim);
          const jit = q.find(r => String(r[0]).indexOf('Rung') === 0);
          if (jit) checks.push({ name: 'Rung (gia tốc tần số cao) — SOLVE.quality trực tiếp', status: jit[2], value: jit[1], detail: 'ngưỡng < 5 H/s² PASS' });
        } catch (e) { skipped.push('Physics: SOLVE.quality fallback lỗi: ' + e.message); }
      }
      for (const c of checks) if (c.status === 'FAIL') addIssue('Physics', 'WARN', 'GEN_PH_zmp_in_polygon', c.name + ': ' + c.value, null, c.value);
      buildScore('Physics', checks, 'QA physics/balance (SECONDARY + SOLVE.quality + POSEX.com)');
    }
    // 5 · Contact
    {
      const qaFootChecks = qaGroupChecks(qaRes, ['foot']) || [];
      const checks = qaFootChecks.slice();
      // FAIL từ QA foot group cũng phải vào danh sách issues (như Skeleton/
      // Physics) — nếu không, điểm FAIL mà issues trống là mâu thuẫn.
      // LƯU Ý ĐO THẬT (Attack01): SOLVE.quality báo trượt L 23,65% / R 8,30%
      // FAIL trong khi thước đế ≤ 8 mm đo riêng = 0 mm — hai thước tiếp xúc
      // khác nhau (2%H ≈ 36 mm vs 8 mm), ghi rõ cả hai, không giấu bên nào.
      for (const c of qaFootChecks) {
        if (c.status === 'FAIL') addIssue('Contact', 'WARN', 'GEN_Q_foot_jitter', c.name + ': ' + c.value + ' (' + (c.detail || 'ngưỡng QA foot') + ')', null, c.value);
      }
      const sole = soleMinOf(sc, anim);
      if (sole.ok) {
        checks.push({ name: 'Chìm sàn (đế/mũi thấp nhất)', status: sole.verdict, value: sole.minSoleMm + ' mm @frame ' + sole.minFrame + ' (' + sole.minSide + ')', detail: 'GEN_X_clip — ngưỡng −5 mm FAIL / −1 mm WARN' });
        if (sole.minSoleMm < -54) addIssue('Contact', 'CRITICAL', 'GEN_X_clip', 'Chìm sàn ' + sole.minSoleMm + ' mm @frame ' + sole.minFrame + ' — vượt 54 mm (3% H)', sole.minFrame, sole.minSoleMm + ' mm');
        else if (sole.minSoleMm < -5) addIssue('Contact', 'WARN', 'GEN_X_clip', 'Chìm sàn ' + sole.minSoleMm + ' mm @frame ' + sole.minFrame + ' — vượt 5 mm', sole.minFrame, sole.minSoleMm + ' mm');
      }
      const slide = footSlideOf(sc, anim);
      if (slide.ok) {
        checks.push({ name: 'Trượt chân khi chạm đất', status: slide.verdict, value: 'max ' + slide.maxMm + ' mm (L ' + (slide.slideMm.L ? slide.slideMm.L.maxRunMm : '?') + ' / R ' + (slide.slideMm.R ? slide.slideMm.R.maxRunMm : '?') + ')', detail: 'ngưỡng 36 mm WARN (2% H) / 90 mm FAIL (5% H)' });
        if (slide.maxMm > 90) addIssue('Contact', 'CRITICAL', 'GEN_Q_foot_jitter', 'Trượt chân ' + slide.maxMm + ' mm — vượt 90 mm (5% H)', null, slide.maxMm + ' mm');
        else if (slide.maxMm > 36) addIssue('Contact', 'WARN', 'GEN_Q_foot_jitter', 'Trượt chân ' + slide.maxMm + ' mm — vượt 36 mm (2% H)', null, slide.maxMm + ' mm');
      }
      buildScore('Contact', checks, 'QA foot + chìm sàn + trượt chân (đo riêng, ngưỡng %H)');
    }
    // 6 · Retarget
    {
      const checks = [];
      if (hasMOCAPX() && MOCAPX.retargetV2) {
        try {
          const CTRL = gCTRL();
          const map = CTRL && CTRL.autoMap ? CTRL.autoMap(sc, sc) : null;
          // Identity retarget rig -> chính nó: retargetV2 đã tính error nội
          // bộ bằng measureRetargetError(src, anim, tgt, outAnim, map).
          const rt = MOCAPX.retargetV2(sc, anim, sc, map, { contact: 'none' });
          if (rt.ok && rt.error) {
            checks.push({ name: 'Retarget rig → chính nó (retargetV2 identity)', status: rt.error.maxDirDeg < 3 ? 'PASS' : 'WARN', value: 'max ' + rt.error.maxDirDeg + '° · TB ' + rt.error.meanDirDeg + '° · vị trí TB ' + rt.error.meanPosMm + ' mm', detail: 'GEN_R_humanoid — identity retarget phải ≈ 0°' });
            if (rt.error.maxDirDeg >= 3) addIssue('Retarget', 'WARN', 'GEN_R_humanoid', 'Identity retarget lệch ' + rt.error.maxDirDeg + '° — pipeline retarget có vấn đề', null, rt.error.maxDirDeg + '°');
          } else skipped.push('Retarget: retargetV2 trả ' + JSON.stringify(rt.missing || rt.error || '?'));
        } catch (err) { skipped.push('Retarget: retargetV2 lỗi: ' + err.message); }
      } else skipped.push('Retarget: MOCAPX.retargetV2 (107) chưa nạp — chưa đo được');
      buildScore('Retarget', checks, 'MOCAPX.retargetV2 identity (delta-from-rest) — error đã đo nội bộ bằng measureRetargetError 5 tham số');
    }
    // 7 · Export
    {
      const checks = qaGroupChecks(qaRes, ['export']) || [];
      const rt = roundTripGLB(sc, [anim]);
      if (rt.ok) {
        checks.push({ name: 'GLB round-trip (xuất → nhập lại đủ clip)', status: 'PASS', value: rt.animsIn + ' clip → ' + rt.animsOut + ' clip · ' + rt.bytes + ' B · ' + rt.jointsOut + ' joints', detail: 'GEN_F_bones / GEN_S_ANIMATION_DUPLICATE_TARGETS' });
      } else if (rt.missing && rt.missing.length === 0 && rt.bytes) {
        checks.push({ name: 'GLB round-trip', status: 'PASS', value: rt.animsOut + ' clip', detail: '' });
      } else if (rt.bytes) {
        checks.push({ name: 'GLB round-trip (xuất → nhập lại)', status: 'FAIL', value: 'thiếu clip: ' + (rt.missing || []).join(', '), detail: 'GEN_AI_anim_empty / GEN_S_ANIMATION_DUPLICATE_TARGETS' });
        addIssue('Export', 'CRITICAL', 'GEN_AI_anim_empty', 'GLB round-trip mất clip: ' + (rt.missing || []).join(', '), null, (rt.missing || []).join(', '));
      } else skipped.push('Export: round-trip GLB — ' + (rt.missing || []).join('; '));
      buildScore('Export', checks, 'QA export + GLB round-trip thật (EXPORTX + GLTF.parse)');
    }

    const critical = issues.filter(i => i.severity === 'CRITICAL');
    const warn = issues.filter(i => i.severity === 'WARN');
    const scored = QC_SCORES.filter(s => scores[s].score != null);
    const failedScores = scored.filter(s => scores[s].status === 'FAIL');
    return { ok: true, clip: anim.name || '(không tên)', frames: anim.n, fps: anim.fps || 30,
      heightM: r2(H), planId: opts.planId || (anim.meta && anim.meta.planId) || null,
      source: 'procedural', via: 'procedural',
      scores, issues, criticalCount: critical.length, warnCount: warn.length,
      failedScores, scoredCount: scored.length,
      approved: false, exportBlocked: true,
      blockReason: critical.length ? 'Còn ' + critical.length + ' lỗi CRITICAL chưa xử lý — Approve/Export bị khóa' :
        failedScores.length ? 'Còn điểm FAIL (' + failedScores.join(', ') + ') — cần sửa rồi chạy lại QC' : null,
      sources, skipped, qcMapStatus: QC_MAP_STATUS,
      note: '7 ĐIỂM RIÊNG — KHÔNG có điểm tổng hợp. Approve chỉ mở khi: 0 CRITICAL và không điểm nào FAIL. Điểm SKIP (null) không chặn Approve nhưng phải ghi rõ lý do trong báo cáo.' };
  }
  function approveQC(qcResult, opts) {
    opts = opts || {};
    if (!qcResult || !qcResult.scores) return { ok: false, missing: ['chưa có kết quả QC (chạy runQC trước)'] };
    if (qcResult.criticalCount > 0) {
      return { ok: false, approved: false, exportBlocked: true,
        reason: 'KHÓA: còn ' + qcResult.criticalCount + ' lỗi CRITICAL — ' + qcResult.issues.filter(i => i.severity === 'CRITICAL').map(i => i.message).join(' | '),
        critical: qcResult.issues.filter(i => i.severity === 'CRITICAL') };
    }
    if (qcResult.failedScores && qcResult.failedScores.length) {
      return { ok: false, approved: false, exportBlocked: true,
        reason: 'KHÓA: còn điểm FAIL (' + qcResult.failedScores.join(', ') + ') — sửa rồi chạy lại QC (Retest)',
        failedScores: qcResult.failedScores };
    }
    qcResult.approved = true;
    qcResult.exportBlocked = false;
    qcResult.approvedAt = new Date().toISOString();
    qcResult.approvedBy = opts.by || 'user';
    return { ok: true, approved: true, exportBlocked: false, reason: 'Đã Approve: 0 CRITICAL, 0 điểm FAIL. Export được mở.' };
  }
  function exportAllowed(qcResult) {
    if (!qcResult) return { allowed: false, reason: 'chưa có kết quả QC' };
    if (qcResult.criticalCount > 0) return { allowed: false, reason: 'còn ' + qcResult.criticalCount + ' lỗi CRITICAL' };
    if (!qcResult.approved) return { allowed: false, reason: 'chưa Approve (workflow: Generate → Preview → Analyze → Test → Repair → Retest → Approve → Export)' };
    return { allowed: true, reason: 'đã Approve, 0 CRITICAL' };
  }
  function injectIssue(qcResult, issue) {
    // Harness/test: chèn 1 lỗi giả để kiểm nút Export bị khóa thật.
    if (!qcResult) return { ok: false, missing: ['chưa có kết quả QC'] };
    const iss = Object.assign({ id: 'QC-TEST-' + (qcResult.issues.length + 1), severity: 'CRITICAL',
      qcScore: 'Motion', rigclaudeRule: null, message: '(test) lỗi CRITICAL giả chèn vào', frame: null, value: null }, issue || {});
    qcResult.issues.push(iss);
    qcResult.criticalCount = qcResult.issues.filter(i => i.severity === 'CRITICAL').length;
    qcResult.approved = false;
    qcResult.exportBlocked = true;
    qcResult.blockReason = 'Còn ' + qcResult.criticalCount + ' lỗi CRITICAL chưa xử lý — Approve/Export bị khóa';
    if (qcResult.scores[iss.qcScore] && qcResult.scores[iss.qcScore].score != null) {
      qcResult.scores[iss.qcScore].score = Math.max(0, qcResult.scores[iss.qcScore].score - 25);
      qcResult.scores[iss.qcScore].status = 'FAIL';
      if (qcResult.failedScores.indexOf(iss.qcScore) < 0) qcResult.failedScores.push(iss.qcScore);
    }
    return { ok: true, criticalCount: qcResult.criticalCount, exportBlocked: qcResult.exportBlocked };
  }
  function resolveIssue(qcResult, issueId) {
    if (!qcResult) return { ok: false, missing: ['chưa có kết quả QC'] };
    const i = qcResult.issues.findIndex(x => x.id === issueId);
    if (i < 0) return { ok: false, missing: ['không có issue "' + issueId + '"'] };
    const gone = qcResult.issues.splice(i, 1)[0];
    qcResult.criticalCount = qcResult.issues.filter(x => x.severity === 'CRITICAL').length;
    if (qcResult.criticalCount === 0) qcResult.blockReason = qcResult.failedScores.length ? 'Còn điểm FAIL (' + qcResult.failedScores.join(', ') + ') — cần sửa rồi chạy lại QC' : null;
    return { ok: true, resolved: gone, criticalCount: qcResult.criticalCount };
  }

  /* ================= §19 · WORKFLOW Generate → … → Export =================
     Nối testlab 201+ ở mức interface: runTestlabStep() gọi TESTLAB.runAll
     nếu có; nếu chưa có thì trả {ok:false, missing:['chờ testlab 201+ ...']}
     và workflow dùng QA trong trang thay thế (ghi rõ trong step.note). */
  const WORKFLOW_STEPS = ['Generate', 'Preview', 'Analyze', 'Test', 'Repair', 'Retest', 'Approve', 'Export'];
  function createWorkflow(clipName, planId) {
    return { clip: clipName || null, planId: planId || null, step: 'Generate', stepIndex: 0,
      steps: WORKFLOW_STEPS.map(s => ({ name: s, status: s === 'Generate' ? 'current' : 'pending', note: '' })),
      history: [{ step: 'Generate', at: new Date().toISOString(), note: 'workflow tạo' }],
      qc: null, testlab: null };
  }
  function workflowStep(wf, step, note) {
    const idx = WORKFLOW_STEPS.indexOf(step);
    if (idx < 0) return { ok: false, missing: ['không có bước "' + step + '" — các bước: ' + WORKFLOW_STEPS.join(' → ')] };
    if (idx > wf.stepIndex + 1) return { ok: false, missing: ['không được nhảy bước: đang ở "' + wf.step + '", bước tiếp theo là "' + WORKFLOW_STEPS[wf.stepIndex + 1] + '"'] };
    if (step === 'Approve' && wf.qc) {
      const ap = approveQC(wf.qc, {});
      if (!ap.ok) return { ok: false, missing: [ap.reason], blocked: true };
    }
    if (step === 'Export') {
      const ea = exportAllowed(wf.qc);
      if (!ea.allowed) return { ok: false, missing: ['Export bị khóa: ' + ea.reason], blocked: true };
    }
    for (let i = 0; i < wf.steps.length; i++) wf.steps[i].status = i < idx ? 'done' : i === idx ? 'current' : 'pending';
    wf.step = step; wf.stepIndex = idx;
    wf.history.push({ step, at: new Date().toISOString(), note: note || '' });
    return { ok: true, step, stepIndex: idx };
  }
  function runTestlabStep(wf, opts) {
    const tl = getTESTLAB();
    if (!tl || !tl.runAll) {
      wf.testlab = { ok: false, missing: ['chờ testlab 201+ — TESTLAB.runAll chưa có trong trang; workflow dùng QA trong trang (123) thay thế, ghi rõ trong báo cáo'] };
      return wf.testlab;
    }
    try {
      const r = tl.runAll(opts || {});
      wf.testlab = { ok: true, result: r };
      return wf.testlab;
    } catch (e) {
      wf.testlab = { ok: false, missing: ['TESTLAB.runAll lỗi: ' + e.message] };
      return wf.testlab;
    }
  }

  /* ================= TỰ KIỂM (Node harness gọi) ================= */
  function selfCheck(sc, builtSet) {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    try {
      row('§16 · Đủ 12 category tìm kiếm', CATEGORIES.length === 12, CATEGORIES.join(', '));
      const it = parseIntent('kiếm chém');
      row('§16 · parseIntent "kiếm chém" → sword_attack (dùng lại 113 khi có)', it.ok && it.type === 'sword_attack', 'type=' + it.type + ' · via ' + it.source);
      const it2 = parseIntent('đi bộ chậm');
      row('§16 · parseIntent "đi bộ chậm" → walk', it2.ok && it2.type === 'walk', 'type=' + it2.type);
      const it3 = parseIntent('xyzqq không có nghĩa');
      row('§16 · parseIntent câu lạ → ok:false trung thực', it3.ok === false, 'ok=' + it3.ok);
      if (!sc || !builtSet) { row('§16/§19 · Có rig + 12 clip để đo', false, 'thiếu sc/builtSet — harness truyền vào'); }
      else {
        const lib = indexClipset12(sc, builtSet);
        row('§16 · Index đủ 12 clip clipset12 vào thư viện', lib.entries.length === 12, lib.entries.length + '/12 · ' + lib.entries.map(e => e.id).join(','));
        const s1 = searchLibrary(sc, lib, 'kiếm chém', {});
        const atkIds = s1.results.map(r => r.id).sort().join(',');
        row('§16 · Search "kiếm chém" → đúng 3 clip Attack (precision đo ở harness)', s1.returned === 3 && atkIds === 'attack01,attack02,attack03', s1.returned + ' kết quả: ' + atkIds);
        const s2 = searchLibrary(sc, lib, 'đi bộ', {});
        row('§16 · Search "đi bộ" → walk', s2.returned === 1 && s2.results[0].id === 'walk', s2.returned + ' kết quả: ' + s2.results.map(r => r.id).join(','));
        const s3 = searchLibrary(sc, lib, '', { category: 'Run' });
        row('§16 · Filter category Run → run + sprint', s3.returned === 2, s3.results.map(r => r.id).join(','));
        const a01 = lib.entries.find(e => e.id === 'attack01');
        const a02 = lib.entries.find(e => e.id === 'attack02');
        const idl = lib.entries.find(e => e.id === 'idle');
        const dAA = motionDistance(sc, a01.anim, a02.anim, { samples: 8 });
        const dAI = motionDistance(sc, a01.anim, idl.anim, { samples: 8 });
        row('§16 · Motion similarity: Attack01–Attack02 gần nhau hơn Attack01–Idle (số đo thật)',
          dAA.ok && dAI.ok && dAA.distance < dAI.distance,
          'Attack-Attack d=' + (dAA.ok ? dAA.distance : '?') + ' (score ' + (dAA.ok ? dAA.score : '?') + ') · Attack-Idle d=' + (dAI.ok ? dAI.distance : '?') + ' (score ' + (dAI.ok ? dAI.score : '?') + ')');
        const pd = poseDistance(sc, a01.anim, a01.anim, { uA: 0.5, uB: 0.5 });
        row('§16 · Pose distance clip vs chính nó = 0°', pd.ok && pd.meanDeg === 0, 'mean=' + (pd.ok ? pd.meanDeg : '?') + '°');
        const lm = matchByLandmarks(sc, lib, null, {});
        row('§16 · matchByLandmarks không landmark → báo thiếu trung thực (interface Đội 3)', lm.ok === false, (lm.missing || []).join('; ').slice(0, 80));
        const mv = matchByVideo();
        row('§16 · matchByVideo → báo "chờ videomocap", không giả vờ xử lý', mv.ok === false, (mv.missing || []).join('; ').slice(0, 60));
        // QC trên Attack 01
        const qc = runQC(sc, a01.anim, { loop: false });
        const scored = QC_SCORES.filter(s => qc.scores[s].score != null);
        row('§19 · QC Attack01: đủ 7 điểm riêng (mỗi điểm có số, không điểm tổng hợp)',
          scored.length === 7 && qc.scores && !('overallScore' in qc),
          scored.map(s => s + '=' + qc.scores[s].score).join(' · '));
        row('§19 · QC không có trường overallScore (không điểm tổng hợp che lỗi)',
          !('overallScore' in qc) && !('totalScore' in qc), 'keys: ' + Object.keys(qc).join(','));
        const ap0 = approveQC(qc, {});
        const gate0 = exportAllowed(qc);
        row('§19 · Approve/Export mở đúng khi 0 CRITICAL + 0 FAIL (hoặc khóa + ghi rõ lý do)',
          (qc.criticalCount === 0 && qc.failedScores.length === 0) ? (ap0.ok === true && gate0.allowed === true) : (ap0.ok === false && gate0.allowed === false),
          'critical=' + qc.criticalCount + ' failedScores=' + qc.failedScores.join(',') + ' approve=' + ap0.ok + ' export=' + gate0.allowed);
        const inj = injectIssue(qc, { message: '(selfCheck) lỗi CRITICAL giả' });
        const ap1 = approveQC(qc, {});
        const gate1 = exportAllowed(qc);
        row('§19 · Chèn 1 CRITICAL giả → Approve + Export bị KHÓA THẬT',
          inj.ok && qc.criticalCount >= 1 && ap1.ok === false && gate1.allowed === false && qc.exportBlocked === true,
          'critical=' + qc.criticalCount + ' approve=' + ap1.ok + ' export=' + gate1.allowed);
        const wf = createWorkflow('Attack 01', null);
        wf.qc = qc;
        const wExp = workflowStep(wf, 'Export', 'test nhảy bước');
        row('§19 · Workflow không cho nhảy từ Generate → Export', wExp.ok === false, wExp.missing ? wExp.missing[0].slice(0, 60) : 'ok=' + wExp.ok);
        const tl = runTestlabStep(wf, {});
        row('§19 · Testlab interface: chưa có TESTLAB thì báo "chờ testlab" (không fake pass)',
          tl.ok === false && /chờ testlab/.test((tl.missing || []).join(' ')), (tl.missing || []).join('; ').slice(0, 60));
        row('§19 · Bảng map QC↔RigClaude là BẢN TẠM, ghi rõ chờ Đội 2 chốt',
          QC_MAP_STATUS.indexOf('chờ Đội 2 chốt') >= 0 && QC_MAP.length >= 10,
          QC_MAP.length + ' hàng map · ' + QC_MAP_STATUS.slice(0, 40) + '…');
      }
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: 0, checks };
  }

  const HOOK_SPEC = [
    '1. Nạp file: đội tích hợp thêm 2 thẻ vào loader CaRong.html (NEW_MODULES, sau 160_ui_clipset12.js): src/253_aigen_match_qc.js (logic, trước) + src/254_ui_aigen_match_qc.js (UI, sau). Không sửa build.py glob (đã khớp src/[0-9]*_*.js) — chỉ thêm entry.',
    '2. Panel: 254 tự gắn 2 khối #mqbox (Motion Matching) + #qcbox (QC) vào #p-pose lúc khởi tạo (tạm — chờ đội tích hợp tách tab theo TAB_SPEC cuối file 254). Không sửa CaRong.html trong module này.',
    '3. Search dùng AIGEN.parsePrompt (113) khi có; QC dùng QA.runGroups (123) khi có; retarget dùng MOCAPX.retargetV2 (107); batch export dùng EXPORTX (109). Thiếu module nào thì phần đó báo rõ, không fake.',
    '4. Test Node: node tests/test-aigen-match-qc-node.js — chạy trên 12 clip clipset12 thật (samples/walk_mixamo.glb).',
    '5. KHÔNG claim embedding/AI model. Similarity = metric hình học (công thức trong code). QC = 7 điểm riêng, không điểm tổng hợp.',
  ];

  return { VERSION, CATEGORIES, CHARACTER_TYPES, TYPE_TO_CATEGORIES, CLIPSET12_TYPE,
    parseIntent, INTENT_RULES,
    quatAngleDeg, poseDistance, rootDistance, motionDistance, rootPathXZ, poseQueryBest,
    landmarkSignature, clipAngleSignature, signatureDistance, LM,
    createLibrary, indexClip, indexClipset12, importPoseLib, libAdd, libTag,
    libDuplicate, libToJSON, libFromJSON,
    searchLibrary, matchByClip, matchBySkeletonPose, matchByLandmarks, matchByVideo,
    compareEntries, retargetEntry, batchExport,
    QC_MAP, QC_MAP_STATUS, QC_SCORES, QC_THRESHOLDS,
    popOf, soleMinOf, footSlideOf, loopSeamOf, comOutsideFrac, roundTripGLB,
    runQC, approveQC, exportAllowed, injectIssue, resolveIssue,
    WORKFLOW_STEPS, createWorkflow, workflowStep, runTestlabStep,
    selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AIGENMATCHQC = AIGENMATCHQC;
if (typeof module !== 'undefined' && module.exports) module.exports = AIGENMATCHQC;
