"use strict";
/* ===================================================================================
   151_autopose_fingers.js — AI AUTOPOSING FINGERS + CỬ CHỈ BÀN TAY (Đội 3, vòng AI
   AutoPosing + Animation Editing cho CaRong.html).
   Đăng ký: window.BVHAPP.AUTOPOSEFINGERS. Logic thuần, KHÔNG chạm DOM (chạy được
   cả Node). UI ở 152_ui_autopose_fingers.js.

   "AI" Ở ĐÂY LÀ PROCEDURAL — KHÔNG CÓ AI MODEL, KHÔNG CÓ API KEY:
     · 10 hình tay lấy từ bảng góc mục tiêu hand_forms.json (Đội A, AAOS/Buchholz)
       — đã có sẵn trong code ở CASCADEUR.HAND_FORMS (98_cascadeur.js:1189,
       audit đối chiếu khớp 100%); module này DÙNG LẠI, không viết lại bảng.
     · Áp hình = đặt góc khớp tuyệt đối [MCP, PIP, DIP] lên xương ngón (FK) +
       nội suy smoothstep khi chuyển hình trong đòn (3–8 frame).
     · Ngón tay mocap/video là procedural-overlay (MediaPipe Hands mất tay ở đa
       số frame toàn thân; CMU = 0 thông tin ngón) — ghi rõ trong UI + báo cáo.

   DÙNG LẠI, không viết lại (audit AUDIT-AUTOPOSE.md):
     · 98_cascadeur.js (CASCADEUR) — HAND_FORMS, handFormMeasure, handMorph,
       fingerBones, applyHandForm, PRESETS (hands theo tư thế toàn thân),
       solveTwoBoneFixB / dragSolve (IK kéo điểm, §4H), handContactOf.
       LƯU Ý ĐÃ ĐO THẬT (harness test-autopose-fingers-node.js):
       - CASCADEUR.applyHandForm KHÔNG BAO GIỜ áp ngón út: fingerBones trả key
         'pinky' nhưng HAND_FORMS dùng key 'little' → f['pinky'] undefined →
         bỏ qua. 151 tự áp út (map pinky→little), không gọi applyHandForm để áp.
       - applyHandForm xoay từng đốt quanh trục cross(palmN, wrist→khớp): đúng
         khi ngón duỗi thẳng, SAI khi ngón cong sẵn ở rest (tay trái file mẫu
         cong 46°/55°/37° ở rest → Ring PIP lệch tới -101°).
       - applyHandForm không có: đối ngón CMC cái, cổ tay, độ xòe, chuyển hình
         bake lên clip. 151 bổ sung cả 4 (gap #3/#4 của audit).
     · 10_pose.js (POSE) — fromRest/sample/world/writeFrame/rotateWorld.
     · 02_skel.js (SK) — roles/sideOf/order.
     · 103_timeline.js (TIMELINE) — createClip (UI bake dùng POSE.writeFrame
       trực tiếp lên clip đã có; không viết timeline mới).
     · 117_core.js (CORE) — clipCommand cho sửa clip (chỉ phía UI, khi có).

   THUẬT TOÁN ÁP HÌNH (151, đã đo thật trên file 64 xương):
     · Góc MỤC TIÊU TUYỆT ĐỐI (không phải delta từ tư thế hiện tại như 98):
       xoay khớp sao cho góc đo được SAU KHI ÁP = góc bảng. Lặp kín (closed
       loop) tối đa 3–4 lần/khớp, dừng khi |lệch| < 0,05°. Áp 2 lần cho cùng
       kết quả (idempotent — đã đo).
     · Trục gập CỐ ĐỊNH theo bàn tay: trung bình có trọng số các trục gập nghỉ
       cross(đoạn cha, đoạn con) của các ngón (góc nghỉ > 5°); tay duỗi thẳng
       hoàn toàn thì dùng cross(hướng ngón giữa, palmN) + thử hướng về cổ tay.
       Trục cố định giữ ngón cong trong ĐÚNG mặt phẳng gập → đầu ngón không
       trôi ngang (đo: knuckle ≈ -5 mm, trong khi trục tính lại từng khớp
       trôi tới -31 mm, tip–palm 75 mm thay vì ~25 mm).
     · Góc đo = góc KHÔNG DẤU giữa 2 đoạn xương kề nhau (đo sau khi áp);
       vòng điều khiển dùng góc CÓ DẤU quanh trục gập cố định.
     · Pass 2 — hiệu chỉnh ngang (abduction) quanh pháp tuyến lòng bàn tay:
       chỉ chạy khi |lệch góc không dấu| > 0,5° sau pass 1; thử 2 chiều bằng
       bước thăm dò 5°, giữ chiều giảm lỗi, tối đa 30°/lần, 3 lần.
     · Giới hạn: khớp nào có độ cong nghỉ LỆCH NHIỀU KHỎI mặt phẳng gập (vd
       trỏ trái file mẫu cong 46° gần như thuần ngang) thì KHÔNG đạt đúng góc
       mục tiêu chỉ bằng gập — module BÁO LỆCH từng khớp (không giấu), đó là
       giới hạn của rig/bind pose, không phải lỗi thuật toán.
     · DIP ≈ 0,67 × PIP (Buchholz): bảng 10 hình có trung bình 0,66, dao động
       0,56–0,79 theo từng ngón/hình (tự nhiên); chỉnh tay từng khớp
       (setFingerJoint) mặc định khóa DIP theo PIP, trừ khi người dùng tắt
       coupleDip (kèm cảnh báo).

   TRUNG THỰC VỀ RIG (đo thật trên 3 file, xem AUTOPOSE-FINGERS-REPORT.md):
     · Rig 64 xương (5 ngón × 4 xương): chỉnh đủ MCP/PIP/DIP + cái (CMC/MCP/IP).
     · Rig 41 xương Mixamo (ngón 2 xương: MCP+PIP; út chỉ 1 xương): DIP không
       có xương → báo rõ "không có xương — không áp dụng", KHÔNG giả vờ tạo.
     · Rig 33 xương (hoathuong2 demo: chỉ trỏ): chỉ chỉnh được trỏ.
     · Rig không có xương ngón: trả {ok:false} + số đo ảo (handFormMeasure),
       không bịa xương.
   =================================================================================== */
const AUTOPOSEFINGERS = (() => {
  const VERSION = '151.1.0';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const clamp1 = v => clamp(v, -1, 1);
  const hasM = () => typeof M !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasCASCADEUR = () => typeof CASCADEUR !== 'undefined';
  const deps = () => ({ M: hasM(), SK: hasSK(), POSE: hasPOSE(), CASCADEUR: hasCASCADEUR() });
  const needDeps = () => { const d = deps(); const miss = Object.keys(d).filter(k => !d[k] && k !== 'CASCADEUR');
    return miss.length ? { ok: false, missing: ['thiếu module: ' + miss.join(', ') + ' (cần 01_math + 02_skel + 10_pose)'] } : null; };

  /* ---------------- BẢNG CHUẨN (dùng lại 98; fallback = copy y nguyên hand_forms.json) ---------------- */
  // Fallback chỉ dùng khi CASCADEUR (98) chưa nạp. Giá trị = hand_forms.json,
  // khớp 100% với CASCADEUR.HAND_FORMS (audit §2.1). Trường wrist: lấy từ
  // hand_forms.json (text) → số (audit gap #4: code 98 thiếu trường wrist).
  // wrist: + = gập về lòng bàn tay (flexion), − = ngửa (extension) — theo 40_hand2.
  const HAND_FORMS_FALLBACK = {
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
  // Cổ tay theo hand_forms.json (độ, + = gập): palm_strike ngửa 20–30° → −25;
  // sword_finger hơi ngửa 0–10° → −5; tiger_claw hơi gập 0–10° → +5;
  // crane_beak hơi gập 10° → +10; còn lại trung tính 0.
  const WRIST_DEG = { fist: 0, palm_strike: -25, buddha_palm: 0, sword_finger: -5, tiger_claw: 5, eagle_claw: 0, dragon_claw: 0, crane_beak: 10, rest_open: 0, guard: 0 };
  const ROM = { mcp: 90, pip: 100, dip: 80, thumbMcp: 60, thumbIp: 88, cmcOpp: 61, wristFlex: 80, wristExt: 70 };
  const DIP_PIP_RATIO = 0.67; // Buchholz
  const FINGER_KEYS = ['index', 'middle', 'ring', 'pinky', 'thumb'];
  const FORM_KEYS = ['index', 'middle', 'ring', 'little', 'thumb']; // 'little' trong HAND_FORMS = 'pinky' ngoài xương
  const fingerToFormKey = f => f === 'pinky' ? 'little' : f;

  function forms() {
    if (hasCASCADEUR() && CASCADEUR.HAND_FORMS) {
      const out = {};
      for (const [id, f] of Object.entries(CASCADEUR.HAND_FORMS)) out[id] = Object.assign({}, f, { wrist: WRIST_DEG[id] ?? 0 });
      return { table: out, source: 'CASCADEUR.HAND_FORMS (98) + WRIST_DEG (151, từ hand_forms.json)' };
    }
    return { table: HAND_FORMS_FALLBACK, source: 'HAND_FORMS_FALLBACK (151, copy hand_forms.json — CASCADEUR 98 chưa nạp)' };
  }
  const formOf = id => { const t = forms().table; return t[id] || null; };
  const formIds = () => Object.keys(forms().table);

  /* ---------------- Ý ĐỊNH CỬ CHỈ → HÌNH TAY (procedural, bảng tra) ---------------- */
  // Mỗi ý định: hình tay 2 bên + preset toàn thân gợi ý (CASCADEUR.PRESETS) — tay
  // chiến đấu thì nắm, tay chào thì mở (tính năng (b) của task).
  const INTENTS = {
    fist: { label: 'Nắm đấm', form: 'fist', hands: 'both', preset: 'punch_R', note: 'Tay chiến đấu / đấm: nắm chặt, cái gác ngang mặt trước đốt giữa trỏ–giữa.' },
    palm: { label: 'Chưởng mở', form: 'palm_strike', hands: 'both', preset: 'palm_R', note: 'Chưởng đánh: ngón duỗi, cổ tay ngửa 20–30°.' },
    point: { label: 'Chỉ tay', form: 'sword_finger', hands: 'both', preset: null, note: 'Trỏ + giữa duỗi (lưỡi kiếm), áp út + út gập chạm lòng bàn tay, cái đè khóa.' },
    sword_finger: { label: 'Kiếm chỉ', form: 'sword_finger', hands: 'both', preset: 'sword_R', note: 'Kiếm chỉ: giữ nguyên hình suốt đòn (không đổi hình giữa chừng).' },
    tiger: { label: 'Hổ trảo', form: 'tiger_claw', hands: 'both', preset: null, note: 'Vồ: mở khi vồ → khép thêm ~20–25°/khớp khi chụp (3–8 frame).' },
    eagle: { label: 'Ưng trảo', form: 'eagle_claw', hands: 'both', preset: null, note: 'Móc/kẹp giữ: cong móc sâu, đầu ngón chụm vào một điểm.' },
    dragon: { label: 'Long trảo', form: 'dragon_claw', hands: 'both', preset: null, note: 'Chụp/kéo: giữa hổ trảo và ưng trảo, xòe rộng hơn ưng.' },
    crane: { label: 'Hạc chủy', form: 'crane_beak', hands: 'both', preset: null, note: 'Mỏ hạc: 5 đầu ngón chụm 0–5 mm; mở hơi khi nhắm → khép khi chụp.' },
    buddha: { label: 'Bấm niệm / Phật chưởng', form: 'buddha_palm', hands: 'both', preset: 'bow', note: 'Ngón khép sát, cổ tay trung tính; dùng đỡ/chém/lễ bái.' },
    greeting: { label: 'Chào', form: 'buddha_palm', hands: 'both', preset: 'bow', note: 'Cúi chào: Phật chưởng 2 tay + preset bow (cúi 30°).' },
    guard: { label: 'Tay thủ', form: 'guard', hands: 'both', preset: 'guard', note: 'Thế thủ trước ngực/mặt: gập nhẹ ~30–45%, sẵn sàng mở thành chưởng hoặc khép thành nắm.' },
    rest: { label: 'Thả lỏng (Idle đứng thở)', form: 'rest_open', hands: 'both', preset: 'idle_breath', note: 'Hình mặc định giữa các đòn; cuối clip về thả lỏng, KHÔNG về nắm đấm.' }
  };
  const intentOf = id => INTENTS[id] || null;
  // Tư thế toàn thân đang áp (preset 98) → hình tay 2 bên (PRESETS[].hands).
  function autoFormForPreset(presetId) {
    if (!hasCASCADEUR() || !CASCADEUR.PRESETS) return { ok: false, missing: ['CASCADEUR.PRESETS (98) chưa nạp — không tra được tay theo preset'] };
    const pr = CASCADEUR.PRESETS[presetId];
    if (!pr) return { ok: false, missing: ['không có preset: ' + presetId] };
    return { ok: true, preset: presetId, label: pr.label, hands: pr.hands || {}, source: 'CASCADEUR.PRESETS (98)' };
  }
  const presetHands = () => {
    if (!hasCASCADEUR() || !CASCADEUR.PRESETS) return {};
    const out = {};
    for (const [id, pr] of Object.entries(CASCADEUR.PRESETS)) if (pr.hands) out[id] = { label: pr.label, hands: pr.hands };
    return out;
  };

  /* ---------------- PHÁT HIỆN RIG (trung thực: xương nào có mới chỉnh được) ---------------- */
  const FINGER_PATTERNS = { index: /index/i, middle: /middle/i, ring: /ring/i, pinky: /pinky|little/i, thumb: /thumb/i };
  // Chuỗi xương ngón đầy đủ (tối đa 4 xương/ngón, sắp cha→con theo SK.order).
  // Khác CASCADEUR.fingerBones (chỉ lấy 3): cần xương thứ 4 làm đầu ngón để đo
  // tip–palm, và để biết DIP có xương hay không (rig 41 xương chỉ có 2 xương/ngón).
  function fingerChains(sc, side) {
    const out = {};
    for (const [finger, pat] of Object.entries(FINGER_PATTERNS)) {
      const js = sc.joints.filter(j => pat.test(sc.nodes[j].name) && SK.sideOf(sc.nodes[j].name) === side);
      js.sort((a, b) => SK.order(sc).indexOf(a) - SK.order(sc).indexOf(b));
      if (js.length) out[finger] = js.slice(0, 4);
    }
    return out;
  }
  // Phân loại rig theo xương ngón thật (đếm trên file thật, không đoán theo tên file).
  function detectRig(sc) {
    const miss = needDeps(); if (miss) return miss;
    if (!sc || !sc.joints) return { ok: false, missing: ['thiếu sc (scene nhân vật)'] };
    const sides = {};
    for (const side of ['L', 'R']) {
      const chains = fingerChains(sc, side);
      const per = {};
      for (const f of FINGER_KEYS) {
        const ch = chains[f] || [];
        per[f] = { bones: ch.length, joints: Math.max(0, ch.length - 1),
          names: ch.map(j => sc.nodes[j].name),
          missing: ch.length === 0 ? ['không có xương ' + f]
            : ch.length < 3 ? ['chỉ có ' + ch.length + ' xương — ' + (ch.length === 2 ? 'DIP không có xương' : 'chỉ MCP, không có PIP/DIP')]
            : [] };
      }
      const nFingers = FINGER_KEYS.filter(f => (chains[f] || []).length > 0).length;
      const nBones = FINGER_KEYS.reduce((s, f) => s + ((chains[f] || []).length), 0);
      sides[side] = { fingers: nFingers, bones: nBones, per,
        cls: nFingers === 5 && nBones >= 15 ? 'full-5-ngon'
          : nFingers === 5 ? 'du-5-ngon-thieu-dot'
          : nFingers === 1 ? 'chi-1-ngon'
          : nFingers === 0 ? 'khong-co-ngon' : 'thieu-ngon (' + nFingers + '/5)' };
    }
    const total = sides.L.bones + sides.R.bones;
    const cls = sides.L.cls === 'full-5-ngon' && sides.R.cls === 'full-5-ngon' ? 'full-64 (5 ngon du)'
      : (sides.L.cls === 'du-5-ngon-thieu-dot' && sides.R.cls === 'du-5-ngon-thieu-dot') ? 'partial-41 (du 5 ngon, thieu dot DIP)'
      : sides.L.cls === 'chi-1-ngon' && sides.R.cls === 'chi-1-ngon' ? 'index-only-33 (chi tro)'
      : 'hon-hop: L=' + sides.L.cls + ' / R=' + sides.R.cls;
    return { ok: true, joints: sc.joints.length, fingerBonesTotal: total, cls, sides,
      note: 'Chi ap duoc khop nao co xuong that; khop thieu xuong bao ro, khong gia vo tao.' };
  }
  // Tỉ lệ tay rig so với tay người thật 180 mm (góc ° bất biến theo tỉ lệ, chỉ
  // mm nhân hệ số này — hand_forms.json). Đo dọc chuỗi ngón giữa cổ tay→đầu ngón.
  function handScale(sc, side) {
    const miss = needDeps(); if (miss) return miss;
    const R = SK.roles(sc), handJ = R['hand_' + side];
    if (handJ == null) return { ok: false, missing: ['rig không có xương bàn tay (' + side + ')'] };
    const chains = fingerChains(sc, side);
    const mid = chains.middle || chains.index;
    if (!mid || !mid.length) return { ok: false, missing: ['rig không có xương ngón giữa/trỏ (' + side + ')'] };
    const W = SK.worldRest(sc);
    let len = 0, prev = handJ;
    for (const j of mid) { len += M.dist(M.m4pos(W[prev]), M.m4pos(W[j])); prev = j; }
    const lenMm = len * 1000;
    return { ok: true, side, handLenMm: +lenMm.toFixed(1), scale: +(lenMm / 180).toFixed(3),
      note: 'Tay người thật 180 mm (Buchholz); góc ° chuyển thẳng, mm × ' + (lenMm / 180).toFixed(2) };
  }

  /* ---------------- HÌNH HỌC ĐO (pose sc + r/t, dùng POSE.world) ---------------- */
  function jointAngle(W, a, j, b) {
    const A = M.m4pos(W[a]), J = M.m4pos(W[j]), B = M.m4pos(W[b]);
    const u = M.norm(M.sub(J, A)), v = M.norm(M.sub(B, J));
    return Math.acos(clamp1(M.dot(u, v))) * R2D;
  }
  function jointAngleSigned(W, a, j, b, axis) {
    const A = M.m4pos(W[a]), J = M.m4pos(W[j]), B = M.m4pos(W[b]);
    const u = M.norm(M.sub(J, A)), v = M.norm(M.sub(B, J));
    return Math.atan2(M.dot(M.cross(u, v), axis), clamp1(M.dot(u, v))) * R2D;
  }
  // Pháp tuyến lòng bàn tay từ 3 điểm (cổ tay, MCP trỏ, MCP út); không có út
  // thì dùng MCP cái; không có nữa thì dùng cẳng tay. Hướng pháp tuyến có thể
  // lật theo tay trái/phải — chỉ dùng làm TRỤC (không dùng dấu), dấu gập lấy
  // từ trục gập nghỉ (xem flexAxis) nên không phụ thuộc hướng pháp tuyến.
  function palmNormal(p, sc, side) {
    const R = SK.roles(sc), handJ = R['hand_' + side];
    if (handJ == null) return null;
    const W = POSE.world(p), chains = fingerChains(sc, side);
    const wrist = M.m4pos(W[handJ]);
    const idxJ = chains.index && chains.index[0];
    const refJ = (chains.pinky && chains.pinky[0]) || (chains.thumb && chains.thumb[0]) || (chains.middle && chains.middle[0]);
    if (idxJ != null && refJ != null && refJ !== idxJ) {
      const n = M.cross(M.sub(M.m4pos(W[idxJ]), wrist), M.sub(M.m4pos(W[refJ]), wrist));
      if (M.len(n) > 1e-9) return M.norm(n);
    }
    const fa = R['lowerarm_' + side];
    if (idxJ != null && fa != null) {
      const n = M.cross(M.sub(M.m4pos(W[idxJ]), wrist), M.sub(M.m4pos(W[handJ]), M.m4pos(W[fa])));
      if (M.len(n) > 1e-9) return M.norm(n);
    }
    return null;
  }
  // Trục gập của bàn tay: trung bình có trọng số các trục gập nghỉ
  // cross(đoạn cha, đoạn con) của các khớp cong > 5° ở tư thế hiện tại.
  // Trục này CỐ ĐỊNH trong lúc áp (không tính lại từng khớp sau khi cong —
  // tính lại sẽ suy biến khi ngón gập ~90° về phía pháp tuyến lòng bàn tay).
  // Tay duỗi thẳng hoàn toàn (không khớp nào cong > 5°): dùng
  // cross(hướng ngón giữa, palmN) + thử xoay đầu ngón 10°: đầu ngón phải lui
  // về phía cổ tay mới là chiều gập đúng (không phụ thuộc tay trái/phải).
  function flexAxis(p, sc, side, chains, fingers) {
    const R = SK.roles(sc), handJ = R['hand_' + side];
    if (handJ == null) return null;
    const W = POSE.world(p);
    let acc = [0, 0, 0], wsum = 0;
    for (const finger of fingers) {
      const chain = chains[finger]; if (!chain) continue;
      for (let s = 0; s < Math.min(chain.length - 1, 3); s++) {
        const parent = s === 0 ? handJ : chain[s - 1];
        const a = jointAngle(W, parent, chain[s], chain[s + 1]);
        if (a > 5) {
          const u = M.norm(M.sub(M.m4pos(W[chain[s]]), M.m4pos(W[parent])));
          const v = M.norm(M.sub(M.m4pos(W[chain[s + 1]]), M.m4pos(W[chain[s]])));
          const n = M.cross(u, v);
          if (M.len(n) > 1e-9) { acc = M.add(acc, M.scl(M.norm(n), a)); wsum += a; }
        }
      }
    }
    if (wsum > 0 && M.len(acc) > 1e-9) return M.norm(acc);
    // Tay duỗi thẳng hoàn toàn: dùng chuỗi ngón dài nhất còn lại (giữa → trỏ →
    // áp út → út — rig chỉ có trỏ như hoathuong2 33 xương vẫn có trục gập).
    const refChain = chains.middle || chains.index || chains.ring || chains.pinky;
    if (!refChain) return null;
    const mid = refChain[0];
    const palmN = palmNormal(p, sc, side);
    if (!palmN) return null;
    const dir = M.norm(M.sub(M.m4pos(W[mid]), M.m4pos(W[handJ])));
    let axis = M.cross(dir, palmN);
    if (M.len(axis) < 1e-9) return null;
    axis = M.norm(axis);
    const tip = refChain[refChain.length - 1];
    const pivot = M.m4pos(W[mid]), tipPos = M.m4pos(W[tip]);
    const q = M.qaxis(axis, 10 * D2R);
    const tip2 = M.add(pivot, M.qrot(q, M.sub(tipPos, pivot)));
    if (M.dot(M.sub(tip2, tipPos), dir) > 0) axis = M.scl(axis, -1);
    return axis;
  }
  // Trục gập CÁI (chức năng): ngón cái gập VỀ PHÍA LÒNG BÀN TAY — trục =
  // cross(hướng đốt gốc cái, pháp tuyến lòng bàn tay) + thử xoay đầu ngón 10°
  // (chọn chiều đưa đầu ngón lại gần điểm giữa đốt giữa trỏ–giữa).
  // KHÔNG dùng trục cong-nghỉ như ngón thường: tư thế nghỉ của file
  // lenhhosung có cái cong ngang ~10° trong mặt phẳng lòng bàn tay (trục
  // cong-nghỉ ≈ pháp tuyến lòng bàn tay) — gập quanh trục đó chỉ xoay cái
  // ngang, không đưa đầu cái tới mặt trước đốt giữa (đo: gap 55 mm, không đổi
  // khi tăng đối ngón 0°→61°). Tính SAU bước đối ngón (hướng cái đã đổi).
  function thumbFlexAxis(p, sc, side, chains) {
    const R = SK.roles(sc), handJ = R['hand_' + side];
    const th = chains.thumb;
    if (!th || !th.length || handJ == null) return null;
    const palmN = palmNormal(p, sc, side);
    if (!palmN) return null;
    const W = POSE.world(p);
    const a = M.m4pos(W[th[0]]);
    const b = th.length > 1 ? M.m4pos(W[th[1]]) : M.m4pos(W[handJ]);
    const dir = M.norm(M.sub(b, a));
    let axis = M.cross(dir, palmN);
    if (M.len(axis) < 1e-9) return flexAxis(p, sc, side, chains, ['thumb']);
    axis = M.norm(axis);
    // Điểm đích: giữa đốt giữa trỏ–giữa (nơi cái phải gác tới khi nắm).
    const idx2 = chains.index && chains.index[1], mid2 = chains.middle && chains.middle[1];
    const target = (idx2 != null && mid2 != null)
      ? M.scl(M.add(M.m4pos(W[idx2]), M.m4pos(W[mid2])), 0.5)
      : M.m4pos(W[handJ]);
    const tip = fingertipPos(p, sc, side, 'thumb');
    if (!tip) return axis;
    const q = M.qaxis(axis, 10 * D2R);
    const tip2 = M.add(a, M.qrot(q, M.sub(tip, a)));
    if (M.dist(tip2, target) > M.dist(tip, target)) axis = M.scl(axis, -1);
    return axis;
  }
  // Trục đưa đầu ngón cái về phía điểm đích (đối ngón CMC): xoay +góc quanh
  // trục cross(đầu ngón−khớp, đích−khớp) sẽ đưa đầu ngón về phía đích.
  function axisToward(pivot, point, target) {
    const a = M.cross(M.sub(point, pivot), M.sub(target, pivot));
    return M.len(a) < 1e-9 ? null : M.norm(a);
  }
  // Vị trí đầu ngón: xương cuối chuỗi (ngón 4 xương: đầu xương thứ 4 ≈ đầu
  // ngón); ngón 2 xương (rig 41): kéo dài theo hướng chỉ của xương cuối thêm
  // 0,68 × độ dài đoạn trước (đốt xa ≈ 0,68 × đốt giữa, Buchholz 17,5/25,7).
  function fingertipPos(p, sc, side, finger) {
    const R = SK.roles(sc), handJ = R['hand_' + side];
    const chains = fingerChains(sc, side);
    const chain = chains[finger];
    if (!chain || !chain.length || handJ == null) return null;
    const W = POSE.world(p);
    const last = chain[chain.length - 1];
    if (chain.length >= 3) return M.m4pos(W[last]);
    if (chain.length === 2) {
      const parent = chain[0];
      const segLen = M.dist(M.m4pos(W[parent]), M.m4pos(W[last]));
      // hướng chỉ của xương cuối: q_world(xương cuối) × hướng đoạn cha→con lúc nghỉ
      const W0 = SK.worldRest(sc);
      const dRest = M.norm(M.sub(M.m4pos(W0[last]), M.m4pos(W0[parent])));
      const qRest = M.m4rot3(W0[last]);
      const qCur = M.m4rot3(W[last]);
      const dLocal = M.m3v(M.m3T(M.q2m3(qRest)), dRest);
      const dir = M.norm(M.m3v(M.q2m3(qCur), dLocal));
      return M.add(M.m4pos(W[last]), M.scl(dir, segLen * 0.68));
    }
    return M.m4pos(W[last]); // chỉ 1 xương: vị trí khớp là ước lượng tốt nhất
  }
  // Khoảng cách từ điểm tới đoạn thẳng (dùng kiểm ngón cái gác đốt giữa).
  function distPointSegment(P, A, B) {
    const AB = M.sub(B, A), t = clamp(M.dot(M.sub(P, A), AB) / Math.max(1e-12, M.dot(AB, AB)), 0, 1);
    return M.dist(P, M.add(A, M.scl(AB, t)));
  }

  /* ---------------- ÁP HÌNH TAY (góc tuyệt đối + lặp kín + hiệu chỉnh ngang) ---------------- */
  // Đặt góc TUYỆT ĐỐI cho 1 khớp: lặp tối đa 3 lần quanh trục gập cố định,
  // điều khiển theo góc CÓ DẤU (xoay quanh trục thì góc có dấu đổi đúng bằng
  // góc xoay — hội tụ 1–2 lần); pass 2 hiệu chỉnh ngang quanh palmN nếu góc
  // KHÔNG DẤU còn lệch > 0,5° (độ cong nghỉ lệch khỏi mặt phẳng gập).
  function setJointAbs(p, sc, side, j, childJ, targetDeg, axis, palmN, o) {
    o = o || {};
    const parent = sc.nodes[j].parent;
    let lastErr = Infinity, iters = 0, converged = false;
    for (let it = 0; it < 3; it++) {
      const W = POSE.world(p);
      const curS = jointAngleSigned(W, parent, j, childJ, axis);
      const delta = targetDeg - curS;
      iters = it + 1;
      if (Math.abs(delta) < 0.05) { converged = true; break; }
      POSE.rotateWorld(p, j, axis, delta * D2R);
      lastErr = Math.abs(delta);
    }
    // Pass 2 — hiệu chỉnh ngang (chỉ khi còn lệch không dấu > 0,5°).
    let abdIters = 0;
    if (palmN) for (let it = 0; it < 3; it++) {
      const W = POSE.world(p);
      const cur = jointAngle(W, parent, j, childJ);
      const err = cur - targetDeg;
      if (Math.abs(err) < 0.5) break;
      let bestDir = 0, bestErr = Math.abs(err);
      for (const dir of [1, -1]) {
        const pT = POSE.clone(p);
        POSE.rotateWorld(pT, j, palmN, dir * 5 * D2R);
        const e2 = Math.abs(jointAngle(POSE.world(pT), parent, j, childJ) - targetDeg);
        if (e2 < bestErr - 1e-9) { bestErr = e2; bestDir = dir; }
      }
      abdIters = it + 1;
      if (!bestDir) break;
      POSE.rotateWorld(p, j, palmN, bestDir * Math.min(Math.abs(err), 30) * D2R);
    }
    const Wf = POSE.world(p);
    return { joint: j, target: targetDeg, achieved: +jointAngle(Wf, parent, j, childJ).toFixed(1),
      err: +(jointAngle(Wf, parent, j, childJ) - targetDeg).toFixed(1), iters, abdIters, converged, lastErr: +lastErr.toFixed(1) };
  }
  // Đặt góc cho cả bàn tay theo bảng góc {index:[MCP,PIP,DIP], ..., thumb:{cmc_opp,mcp,ip}, wrist}.
  // opts: {reset:true (về rest trước khi áp — mặc định, để áp idempotent),
  //        wrist:true, opposition:true, spread:false}
  // Trả chi tiết từng khớp + khớp nào thiếu xương.
  function applyFormAngles(p, sc, side, angles, opts) {
    const miss = needDeps(); if (miss) return miss;
    opts = opts || {};
    const R = SK.roles(sc), handJ = R['hand_' + side];
    if (handJ == null) return { ok: false, missing: ['rig không có xương bàn tay (' + side + ')'] };
    const chains = fingerChains(sc, side);
    if (!Object.keys(chains).length) {
      return { ok: false, missing: ['rig không có xương ngón (' + side + ') — hình tay chỉ đo được trên chuỗi ngón ảo (handFormMeasure)'],
        virtual: hasCASCADEUR() && CASCADEUR.handFormMeasure ? CASCADEUR.handFormMeasure(opts.formId || 'fist') : null, appliedJoints: 0 };
    }
    if (opts.reset !== false) {
      for (const js of Object.values(chains)) for (const j of js) p.r[j] = sc.nodes[j].r.slice();
      p.r[handJ] = sc.nodes[handJ].r.slice();
    }
    const palmN = palmNormal(p, sc, side);
    const axisF = flexAxis(p, sc, side, chains, ['index', 'middle', 'ring', 'pinky']);
    const axisT = flexAxis(p, sc, side, chains, ['thumb']) || axisF;
    const joints = [], missing = [];
    // Cổ tay trước (xoay cả bàn tay), rồi tính lại trục gập theo hướng tay mới.
    let wristRes = null;
    if (opts.wrist !== false && angles.wrist) {
      const W0 = POSE.world(p);
      const fa = R['lowerarm_' + side];
      const midJ = chains.middle && chains.middle[0];
      let wristAxis = axisF;
      if (fa != null && midJ != null) {
        const faDir = M.norm(M.sub(M.m4pos(W0[handJ]), M.m4pos(W0[fa])));
        const handDir = M.norm(M.sub(M.m4pos(W0[midJ]), M.m4pos(W0[handJ])));
        const curW = jointAngle(W0, fa, handJ, midJ);
        wristAxis = axisF;
        let done = false;
        for (let it = 0; it < 3; it++) {
          const W = POSE.world(p);
          const curS = jointAngleSigned(W, fa, handJ, midJ, wristAxis);
          const delta = angles.wrist - curS;
          if (Math.abs(delta) < 0.05) { done = true; break; }
          POSE.rotateWorld(p, handJ, wristAxis, delta * D2R);
        }
        const Wf = POSE.world(p);
        wristRes = { target: angles.wrist, achieved: +jointAngleSigned(Wf, fa, handJ, midJ, wristAxis).toFixed(1), rest: +curW.toFixed(1), done };
      }
    }
    const axisF2 = flexAxis(p, sc, side, chains, ['index', 'middle', 'ring', 'pinky']) || axisF;
    // 1) Gập 4 ngón thường TRƯỚC (đốt giữa trỏ–giữa về đúng vị trí nắm rồi).
    for (const [finger, chain] of Object.entries(chains)) {
      if (finger === 'thumb') continue;
      const key = fingerToFormKey(finger);
      const a = angles[key];
      if (!a) { missing.push(finger + ': không có góc mục tiêu'); continue; }
      if (!axisF2) { missing.push(finger + ': không xác định được trục gập'); continue; }
      const nJoints = Math.min(chain.length - 1, a.length);
      for (let s = 0; s < nJoints; s++) {
        if (Math.abs(a[s]) < 1e-9 && jointAngle(POSE.world(p), sc.nodes[chain[s]].parent, chain[s], chain[s + 1]) < 0.5) continue;
        const r = setJointAbs(p, sc, side, chain[s], chain[s + 1], clamp(a[s], 0, s === 0 ? ROM.mcp : s === 1 ? ROM.pip : ROM.dip), axisF2, palmN);
        r.finger = finger; r.seg = s; r.name = ['MCP', 'PIP', 'DIP'][s];
        joints.push(r);
      }
      if (chain.length - 1 < a.length) missing.push(finger + ': thiếu xương cho ' + (a.length - (chain.length - 1)) + ' khớp (' + ['MCP', 'PIP', 'DIP'].slice(chain.length - 1).join('/') + ' không có xương — không áp dụng)');
    }
    // 2) Gập cái (MCP/IP) quanh trục gập chức năng (xem thumbFlexAxis).
    const axisT2 = thumbFlexAxis(p, sc, side, chains) || axisT || axisF2;
    if (chains.thumb) {
      const chain = chains.thumb;
      const a = angles.thumb ? [angles.thumb.mcp, angles.thumb.ip] : null;
      if (!a) missing.push('thumb: không có góc mục tiêu');
      else if (!axisT2) missing.push('thumb: không xác định được trục gập');
      else {
        const nJoints = Math.min(chain.length - 1, a.length);
        for (let s = 0; s < nJoints; s++) {
          if (Math.abs(a[s]) < 1e-9 && jointAngle(POSE.world(p), sc.nodes[chain[s]].parent, chain[s], chain[s + 1]) < 0.5) continue;
          const r = setJointAbs(p, sc, side, chain[s], chain[s + 1], clamp(a[s], 0, s === 0 ? ROM.thumbMcp : ROM.thumbIp), axisT2, palmN);
          r.finger = 'thumb'; r.seg = s; r.name = ['MCP', 'IP'][s];
          joints.push(r);
        }
        if (chain.length - 1 < a.length) missing.push('thumb: thiếu xương cho ' + (a.length - (chain.length - 1)) + ' khớp (không có xương — không áp dụng)');
      }
    }
    // 3) Đối ngón cái (CMC) CUỐI CÙNG, dạng xoắn quanh trục dài bàn cái
    // (setThumbOpposition): bảo toàn MCP/IP đã đặt, chỉ xoay đầu cái về phía
    // đốt giữa trỏ–giữa ĐÃ GẬP. Không đối ngón trước khi gập (xoay axisToward
    // làm lệch góc MCP có dấu, vòng lặp MCP sửa sai làm đầu cái bay 140 mm).
    let oppRes = null;
    if (opts.opposition !== false && angles.thumb && angles.thumb.cmc_opp && chains.thumb && chains.thumb.length) {
      const rO = setThumbOpposition(p, sc, side, angles.thumb.cmc_opp, {});
      oppRes = rO.ok ? { target: angles.thumb.cmc_opp, applied: true, appliedDeg: rO.appliedDeg } : { target: angles.thumb.cmc_opp, applied: false, note: (rO.missing || []).join('; ') };
    }
    return { ok: true, side, appliedJoints: joints.length, joints, missing,
      wrist: wristRes, opposition: oppRes, axisHand: axisF2 ? axisF2.map(v => +v.toFixed(2)) : null };
  }
  // Áp 1 hình tay (theo id) lên 1 bàn tay. opts như applyFormAngles + {formId}.
  function applyForm(p, sc, side, formId, opts) {
    const f = formOf(formId);
    if (!f) return { ok: false, missing: ['không có hình tay: ' + formId] };
    const angles = { index: f.index, middle: f.middle, ring: f.ring, little: f.little,
      thumb: f.thumb, wrist: WRIST_DEG[formId] ?? 0 };
    const r = applyFormAngles(p, sc, side, angles, Object.assign({ formId }, opts || {}));
    if (r.ok) { r.form = formId; r.label = f.label; }
    return r;
  }

  /* ---------------- ĐO HÌNH TAY TRÊN RIG THẬT ---------------- */
  // Đo đạt được so với mục tiêu: góc từng khớp (°), tỉ lệ DIP/PIP, tip–palm
  // (mm, tới mặt MCP + ước lượng tới mặt lòng bàn tay), kiểm ngón cái.
  // tipPalmSurface = tipPlane − 15,35 mm × scale (nửa dày bàn tay, Buchholz).
  function measureForm(p, sc, side, formId) {
    const miss = needDeps(); if (miss) return miss;
    const f = formOf(formId);
    if (!f) return { ok: false, missing: ['không có hình tay: ' + formId] };
    const R = SK.roles(sc), handJ = R['hand_' + side];
    if (handJ == null) return { ok: false, missing: ['rig không có xương bàn tay (' + side + ')'] };
    const chains = fingerChains(sc, side);
    const scale = handScale(sc, side);
    const scVal = scale.ok ? scale.scale : 1;
    const halfThickMm = 15.35 * scVal;
    const W = POSE.world(p);
    const idx1 = chains.index && chains.index[0];
    const pky1 = chains.pinky && chains.pinky[0];
    const palmN = palmNormal(p, sc, side);
    const palmPt = (idx1 != null && pky1 != null)
      ? M.scl(M.add(M.m4pos(W[idx1]), M.m4pos(W[pky1])), 0.5) : M.m4pos(W[handJ]);
    const fingers = {};
    let worstErr = 0, nJoints = 0, sumRatio = 0, nRatio = 0;
    for (const finger of ['index', 'middle', 'ring', 'pinky']) {
      const chain = chains[finger];
      const key = fingerToFormKey(finger);
      const target = f[key];
      if (!chain || !chain.length) { fingers[finger] = { missing: true, note: 'không có xương — không áp dụng' }; continue; }
      const got = [];
      for (let s = 0; s < Math.min(chain.length - 1, 3); s++) {
        const a = jointAngle(W, sc.nodes[chain[s]].parent, chain[s], chain[s + 1]);
        got.push(+a.toFixed(1));
        if (target) { worstErr = Math.max(worstErr, Math.abs(a - target[s])); nJoints++; }
      }
      const ratio = got.length >= 2 && got[1] > 0.5 ? +(got[2] / got[1]).toFixed(2) : null;
      if (ratio != null) { sumRatio += ratio; nRatio++; }
      const tip = fingertipPos(p, sc, side, finger);
      const tipPlane = tip && palmN ? +(Math.abs(M.dot(M.sub(tip, palmPt), palmN)) * 1000).toFixed(1) : null;
      fingers[finger] = { angles: got, target: target || null,
        err: target ? target.slice(0, got.length).map((t, i) => +(got[i] - t).toFixed(1)) : null,
        dipPipRatio: ratio, tipPlaneMm: tipPlane,
        tipSurfaceMm: tipPlane != null ? +(tipPlane - halfThickMm).toFixed(1) : null };
    }
    // Ngón cái: góc MCP/IP + đầu cái tới mặt trước đốt giữa trỏ–giữa.
    const thumb = {};
    const th = chains.thumb;
    if (th && th.length >= 2) {
      const got = [];
      for (let s = 0; s < Math.min(th.length - 1, 2); s++) got.push(+jointAngle(W, sc.nodes[th[s]].parent, th[s], th[s + 1]).toFixed(1));
      thumb.angles = got; thumb.target = [f.thumb.mcp, f.thumb.ip];
      thumb.err = [f.thumb.mcp, f.thumb.ip].slice(0, got.length).map((t, i) => +(got[i] - t).toFixed(1));
      const tip = fingertipPos(p, sc, side, 'thumb');
      const idx2 = chains.index && chains.index[1], idx3 = chains.index && chains.index[2];
      const mid2 = chains.middle && chains.middle[1], mid3 = chains.middle && chains.middle[2];
      let gap = null, gapWhere = null;
      if (tip && idx2 != null && idx3 != null) { gap = +distPointSegment(tip, M.m4pos(W[idx2]), M.m4pos(W[idx3])) * 1000; gapWhere = 'dot giua tro'; }
      if (tip && mid2 != null && mid3 != null) {
        const g2 = +distPointSegment(tip, M.m4pos(W[mid2]), M.m4pos(W[mid3])) * 1000;
        if (gap == null || g2 < gap) { gap = +g2.toFixed(1); gapWhere = 'dot giua giua'; }
      }
      thumb.tipGapMm = gap != null ? +gap.toFixed(1) : null;
      thumb.tipGapWhere = gapWhere;
      // Cái gác đúng = đầu cái chạm gần mặt trước đốt giữa trỏ–giữa (≤ 10 mm × scale
      // = chạm; ≤ 25 mm × scale = gần, chưa chạm; hơn = hở/không gác) + cùng phía
      // lòng bàn tay với đầu ngón giữa đã gập.
      const midTip = fingertipPos(p, sc, side, 'middle');
      let sameSide = null;
      if (tip && midTip && palmN) {
        const sT = M.dot(M.sub(tip, palmPt), palmN), sM = M.dot(M.sub(midTip, palmPt), palmN);
        sameSide = (sT > 0) === (sM > 0) || Math.abs(sT) < 1e-9 || Math.abs(sM) < 1e-9;
      }
      thumb.sameSideAsFingertips = sameSide;
      thumb.verdict = gap == null ? 'khong-do-duoc'
        : gap <= 10 * scVal && sameSide !== false ? 'gac-dung (cham)'
        : gap <= 25 * scVal && sameSide !== false ? 'gan, chua cham' : 'ho/khong-gac';
    } else thumb.missing = true;
    const dipPipMean = nRatio ? +(sumRatio / nRatio).toFixed(2) : null;
    const virtual = hasCASCADEUR() && CASCADEUR.handFormMeasure ? CASCADEUR.handFormMeasure(formId) : null;
    return { ok: true, form: formId, label: f.label, side, scale: scVal,
      fingers, thumb, worstErrDeg: +worstErr.toFixed(1), jointsMeasured: nJoints,
      dipPipMeanRatio: dipPipMean, dipPipTarget: DIP_PIP_RATIO,
      dipPipErr: dipPipMean != null ? +(dipPipMean - DIP_PIP_RATIO).toFixed(2) : null,
      tipPalmTargetMm: f.tipPalmMm, tipPalmTargetChibiMm: +(f.tipPalmMm * scVal).toFixed(1),
      halfThickMm: +halfThickMm.toFixed(1),
      virtual: virtual && virtual.ok ? { tipPalmMm: virtual.tipPalmMm, dipPipMeanRatio: virtual.dipPipMeanRatio } : null,
      note: 'tipPlaneMm = toi mat MCP; tipSurfaceMm = tipPlaneMm − nua day ban tay (uoc tinh Buchholz) — so voi tipPalmMm cua JSON (mat long ban tay).' };
  }
  // Đo nhanh 1 ngón (dùng cho chỉnh từng khớp).
  function measureFinger(p, sc, side, finger) {
    const chains = fingerChains(sc, side);
    const chain = chains[finger];
    if (!chain || !chain.length) return { ok: false, missing: ['không có xương ' + finger + ' (' + side + ')'] };
    const W = POSE.world(p);
    const got = [];
    for (let s = 0; s < Math.min(chain.length - 1, 3); s++) got.push(+jointAngle(W, sc.nodes[chain[s]].parent, chain[s], chain[s + 1]).toFixed(1));
    return { ok: true, finger, side, angles: got, names: ['MCP', 'PIP', 'DIP'].slice(0, got.length) };
  }

  /* ---------------- CHỈNH TỪNG NGÓN / TỪNG ĐỐT (tính năng (c)) ---------------- */
  // Đặt góc tuyệt đối cho 1 khớp của 1 ngón. Mặc định khóa DIP theo PIP
  // (DIP = 0,67 × PIP, Buchholz — không key DIP độc lập); tắt bằng
  // {coupleDip:false} (kèm cảnh báo trong kết quả).
  // joint: 0=MCP, 1=PIP, 2=DIP (cái: 0=MCP, 1=IP; CMC đối ngón qua oppositionDeg).
  function setFingerJoint(p, sc, side, finger, joint, targetDeg, opts) {
    const miss = needDeps(); if (miss) return miss;
    opts = opts || {};
    const chains = fingerChains(sc, side);
    const chain = chains[finger];
    if (!chain || !chain.length) return { ok: false, missing: ['không có xương ' + finger + ' (' + side + ') — không áp dụng'] };
    if (joint < 0 || joint >= chain.length - 1) return { ok: false, missing: ['khớp ' + joint + ' không có xương (' + finger + ' chỉ có ' + (chain.length - 1) + ' khớp)'] };
    const palmN = palmNormal(p, sc, side);
    const axis = finger === 'thumb'
      ? (thumbFlexAxis(p, sc, side, chains) || flexAxis(p, sc, side, chains, ['thumb']) || flexAxis(p, sc, side, chains, ['index', 'middle', 'ring', 'pinky']))
      : (flexAxis(p, sc, side, chains, [finger]) || flexAxis(p, sc, side, chains, ['index', 'middle', 'ring', 'pinky']));
    if (!axis) return { ok: false, missing: ['không xác định được trục gập'] };
    const max = finger === 'thumb' ? (joint === 0 ? ROM.thumbMcp : ROM.thumbIp) : [ROM.mcp, ROM.pip, ROM.dip][joint];
    const clamped = clamp(targetDeg, 0, max);
    const applied = [];
    const j = chain[joint];
    const r = setJointAbs(p, sc, side, j, chain[joint + 1], clamped, axis, palmN);
    r.finger = finger; r.seg = joint; r.name = ['MCP', 'PIP', 'DIP'][joint];
    applied.push(r);
    let dipNote = null;
    if (opts.coupleDip !== false && finger !== 'thumb' && joint === 1 && chain.length > 2) {
      const dipTarget = +(clamped * DIP_PIP_RATIO).toFixed(1);
      const r2 = setJointAbs(p, sc, side, chain[2], chain[3] || chain[2], dipTarget, axis, palmN);
      r2.finger = finger; r2.seg = 2; r2.name = 'DIP';
      applied.push(r2);
      dipNote = 'DIP khóa theo PIP: ' + dipTarget + '° (= 0,67 × PIP).';
    } else if (opts.coupleDip === false && finger !== 'thumb' && joint === 1) {
      dipNote = 'CẢNH BÁO: coupleDip tắt — DIP không khóa theo PIP (trái ràng buộc Buchholz DIP ≈ 0,67 × PIP).';
    }
    return { ok: true, side, finger, applied, clamped: clamped !== targetDeg, max, dipNote,
      warning: clamped !== targetDeg ? 'Góc yêu cầu ' + targetDeg + '° vượt ROM ' + max + '° — đã kẹp về ' + max + '°.' : null };
  }
  // Đối ngón cái độc lập (CMC, độ): XOẮN quanh trục dài xương bàn cái
  // (Thumb1→Thumb2), áp SAU khi đã gập MCP/IP. Xoắn quanh trục dài KHÔNG đổi
  // góc gập các khớp (bảo toàn MCP/IP đã đặt) — chỉ xoay đầu cái quanh bàn
  // cái về phía lòng bàn tay. (Cách cũ: xoay Thumb1 về phía đích bằng
  // axisToward TRƯỚC khi gập — xoay đó làm lệch góc MCP có dấu tới −47°,
  // rồi vòng lặp MCP phải sửa +77° làm đầu cái bay 140 mm; đo probe-thumb2.)
  // Xoắn từng bước 5°, chỉ nhận bước làm đầu cái lại gần đích (điểm giữa đốt
  // giữa trỏ–giữa) — không bao giờ xoay vượt đích.
  function setThumbOpposition(p, sc, side, oppDeg, opts) {
    const miss = needDeps(); if (miss) return miss;
    const chains = fingerChains(sc, side);
    const th = chains.thumb;
    if (!th || !th.length) return { ok: false, missing: ['không có xương ngón cái (' + side + ') — không áp dụng'] };
    const R = SK.roles(sc), handJ = R['hand_' + side];
    const W = POSE.world(p);
    const idx2 = chains.index && chains.index[1], mid2 = chains.middle && chains.middle[1];
    const target = (idx2 != null && mid2 != null)
      ? M.scl(M.add(M.m4pos(W[idx2]), M.m4pos(W[mid2])), 0.5)
      : M.m4pos(W[handJ]);
    const clamped = clamp(oppDeg, 0, ROM.cmcOpp);
    const a = M.m4pos(W[th[0]]);
    const b = th.length > 1 ? M.m4pos(W[th[1]]) : null;
    if (!b || M.dist(a, b) < 1e-9) return { ok: false, missing: ['không xác định được trục dài bàn cái'] };
    let axis = M.norm(M.sub(b, a));
    let tip = fingertipPos(p, sc, side, 'thumb');
    if (!tip) return { ok: false, missing: ['không đo được đầu ngón cái'] };
    // Chiều xoắn: thử +10°, giữ chiều đưa đầu cái lại gần đích.
    const d0 = M.dist(tip, target);
    const q = M.qaxis(axis, 10 * D2R);
    const tip2 = M.add(a, M.qrot(q, M.sub(tip, a)));
    if (M.dist(tip2, target) > d0) axis = M.scl(axis, -1);
    let applied = 0;
    while (applied < clamped) {
      const step = Math.min(5, clamped - applied);
      const dBefore = M.dist(fingertipPos(p, sc, side, 'thumb'), target);
      POSE.rotateWorld(p, th[0], axis, step * D2R);
      const dAfter = M.dist(fingertipPos(p, sc, side, 'thumb'), target);
      if (dAfter > dBefore + 1e-9) { POSE.rotateWorld(p, th[0], axis, -step * D2R); break; }
      applied += step;
    }
    return { ok: true, side, oppositionDeg: clamped, appliedDeg: +applied.toFixed(1), clamped: clamped !== oppDeg,
      warning: clamped !== oppDeg ? 'Đối ngón yêu cầu ' + oppDeg + '° vượt ROM CMC ' + ROM.cmcOpp + '° — đã kẹp.' : null };
  }

  /* ---------------- CHUYỂN HÌNH TAY TRONG ĐÒN (tính năng (d)) ---------------- */
  // Bảng nội suy góc A→B trong nFrames (3–8 frame @30fps, smoothstep).
  // Dùng lại CASCADEUR.handMorph khi có (98:1283); fallback tự tính cùng công thức.
  function transitionTable(formA, formB, nFrames) {
    const a = formOf(formA), b = formOf(formB);
    if (!a || !b) return { ok: false, missing: ['hình tay không có: ' + (!a ? formA : formB)] };
    if (hasCASCADEUR() && CASCADEUR.handMorph) {
      const r = CASCADEUR.handMorph(formA, formB, nFrames);
      if (r.ok) {
        for (const row of r.table) { row.wrist = +(a.wrist + (b.wrist - a.wrist) * row.t).toFixed(1); row.spread = +(a.spread + (b.spread - a.spread) * row.t).toFixed(1); }
        return { ok: true, from: formA, to: formB, frames: r.frames, table: r.table, source: 'CASCADEUR.handMorph (98) + wrist nội suy (151)' };
      }
    }
    const n = clamp(Math.round(nFrames || 5), 3, 8);
    const table = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n, s = t * t * (3 - 2 * t), row = { frame: k, t: +s.toFixed(3) };
      for (const key of ['index', 'middle', 'ring', 'little']) row[key] = a[key].map((v, i) => +(v + (b[key][i] - v) * s).toFixed(1));
      row.thumb = { cmc_opp: +(a.thumb.cmc_opp + (b.thumb.cmc_opp - a.thumb.cmc_opp) * s).toFixed(1),
        mcp: +(a.thumb.mcp + (b.thumb.mcp - a.thumb.mcp) * s).toFixed(1), ip: +(a.thumb.ip + (b.thumb.ip - a.thumb.ip) * s).toFixed(1) };
      row.wrist = +(a.wrist + (b.wrist - a.wrist) * s).toFixed(1);
      row.spread = +(a.spread + (b.spread - a.spread) * s).toFixed(1);
      table.push(row);
    }
    return { ok: true, from: formA, to: formB, frames: n, table, source: 'AUTOPOSEFINGERS.transitionTable (151, smoothstep — CASCADEUR 98 chưa nạp)' };
  }
  // Bake chuyển hình lên clip thật (audit gap #3: handMorph chỉ trả bảng, chưa
  // có hàm bake). Ghi từng frame f0..f1 bằng POSE.writeFrame (chỉ khớp ngón +
  // cổ tay); các frame ngoài đoạn giữ nguyên. Không đụng clip gốc nếu opts
  // không ghi đè: mặc định ghi thẳng lên anim (UI phải hỏi user / dùng
  // CORE.commands.clipCommand khi có — xem 152).
  function bakeHandTransition(sc, anim, side, formA, formB, f0, f1, opts) {
    const miss = needDeps(); if (miss) return miss;
    opts = opts || {};
    if (!anim || !anim.tracks) return { ok: false, missing: ['thiếu anim (clip)'] };
    const n = clamp(Math.round(f1 - f0), 3, 8);
    const tab = transitionTable(formA, formB, n);
    if (!tab.ok) return tab;
    const chains = fingerChains(sc, side);
    const joints = [];
    for (const js of Object.values(chains)) for (const j of js) joints.push(j);
    const R = SK.roles(sc);
    if (R['hand_' + side] != null) joints.push(R['hand_' + side]);
    let baked = 0;
    for (let k = 0; k <= n; k++) {
      const frame = f0 + k;
      if (frame < 0 || frame >= anim.n) continue;
      const row = tab.table[k];
      const angles = { index: row.index, middle: row.middle, ring: row.ring, little: row.little, thumb: row.thumb, wrist: row.wrist };
      const p = POSE.sample(sc, anim, frame);
      const r = applyFormAngles(p, sc, side, angles, { formId: formB });
      if (!r.ok) return { ok: false, missing: r.missing, baked };
      POSE.writeFrame(anim, frame, p, joints);
      baked++;
    }
    return { ok: true, side, from: formA, to: formB, f0, f1, frames: n, baked, joints: joints.length,
      note: 'Chuyển hình ' + formA + ' → ' + formB + ' trong ' + n + ' frame (' + (opts.fps || 30) + 'fps); chỉ ghi khớp ngón + cổ tay.' };
  }
  // Áp 1 hình tay tĩnh lên 1 đoạn frame của clip.
  function bakeFormToClip(sc, anim, side, formId, f0, f1, opts) {
    const miss = needDeps(); if (miss) return miss;
    if (!anim || !anim.tracks) return { ok: false, missing: ['thiếu anim (clip)'] };
    const f = formOf(formId);
    if (!f) return { ok: false, missing: ['không có hình tay: ' + formId] };
    const chains = fingerChains(sc, side);
    const joints = [];
    for (const js of Object.values(chains)) for (const j of js) joints.push(j);
    const R = SK.roles(sc);
    if (R['hand_' + side] != null) joints.push(R['hand_' + side]);
    let baked = 0;
    for (let frame = Math.max(0, f0); frame <= Math.min(anim.n - 1, f1); frame++) {
      const p = POSE.sample(sc, anim, frame);
      const r = applyForm(p, sc, side, formId, opts);
      if (!r.ok) return { ok: false, missing: r.missing, baked };
      POSE.writeFrame(anim, frame, p, joints);
      baked++;
    }
    return { ok: true, side, form: formId, f0, f1, baked, joints: joints.length };
  }
  // Chuyển hình tay trong đòn theo quy tắc võ: mở khi vung → khép lúc tiếp xúc.
  // Trả kế hoạch (không tự bake): {phases:[{from,to,f0,f1}]} để UI bake từng đoạn.
  function strikeHandPlan(formOpen, formClosed, contactFrame, opts) {
    opts = opts || {};
    const swing = clamp(Math.round(opts.swingFrames || 5), 3, 8);
    const close = clamp(Math.round(opts.closeFrames || 4), 3, 8);
    return { ok: true, plan: [
      { phase: 'vung (mo)', from: formOpen, to: formOpen, f0: contactFrame - swing - close, f1: contactFrame - close, note: 'Tay mở khi vung.' },
      { phase: 'siet truoc cham', from: formOpen, to: formClosed, f0: contactFrame - close, f1: contactFrame, frames: close, note: 'Khép/siết ' + close + ' frame trước khi chạm.' },
      { phase: 'giua cham', from: formClosed, to: formClosed, f0: contactFrame, f1: contactFrame, note: 'Giữ hình khép tại frame tiếp xúc.' }
    ], note: 'Kiếm chỉ và Phật chưởng GIỮ NGUYÊN hình suốt đòn (không đổi hình) — dùng plan này chỉ cho nắm/trảo.' };
  }

  /* ---------------- §4H (SPEC BỔ SUNG): TAY CHẠM ĐIỂM / MẶT PHẲNG (TƯỜNG/VẬT) ---------------- */
  // Khả thi ở mức procedural: đưa CỔ TAY tới điểm sao cho đầu ngón (đã áp hình)
  // chạm đích, bằng IK 2 xương Fix B của Đội 4 (CASCADEUR.solveTwoBoneFixB /
  // dragSolve) hoặc POSE.twoBone khi 98 chưa nạp. KHÔNG có va chạm mesh, KHÔNG
  // có vật thể thật — đích là điểm/mặt phẳng do người dùng chọn; báo sai số mm.
  function reachToPoint(p, sc, side, target, formId, opts) {
    const miss = needDeps(); if (miss) return miss;
    opts = opts || {};
    const R = SK.roles(sc);
    const a = R['upperarm_' + side], b = R['lowerarm_' + side], c = R['hand_' + side];
    if (a == null || b == null || c == null) return { ok: false, missing: ['rig thiếu chuỗi tay (vai/khuỷu/cổ tay) (' + side + ') — không IK được'] };
    const chains = fingerChains(sc, side);
    if (!Object.keys(chains).length) return { ok: false, missing: ['rig không có xương ngón (' + side + ') — vẫn IK được cổ tay nhưng không đo được đầu ngón'] };
    // Áp hình tay trước để biết đầu ngón vươn tới đâu so với cổ tay.
    if (formId) { const r = applyForm(p, sc, side, formId, {}); if (!r.ok) return r; }
    const W0 = POSE.world(p);
    // Áp hình tay trước để biết đầu ngón vươn tới đâu so với cổ tay.
    if (formId) { const r = applyForm(p, sc, side, formId, {}); if (!r.ok) return r; }
    // Lặp tối đa 8 lần: vector cổ tay→đầu ngón XOAY THEO BÀN TAY khi IK xoay cánh tay,
    // nên đích cổ tay phải tính lại sau mỗi lần giải (điểm cố định). Mỗi lần
    // giữ lại tư thế có gap nhỏ nhất; dừng khi gap ≤ 5 mm hoặc 2 lần liền không cải thiện.
    let best = null, ik = null, lastWt = null, stall = 0;
    const solveWrist = (wt) => {
      const Wc = POSE.world(p);
      const poleDir = M.norm(M.sub(M.m4pos(Wc[b]), M.m4pos(Wc[a])));
      const polePt = M.m4pos(Wc[b]);
      let res = null;
      if (hasCASCADEUR() && CASCADEUR.solveTwoBoneFixB) {
        const pTry = POSE.clone(p);
        const rB = CASCADEUR.solveTwoBoneFixB(pTry, a, b, c, wt, poleDir, { maxReach: 1.0, keepEnd: false });
        const errB = rB.endErrMm != null ? rB.endErrMm : (rB.err != null ? rB.err * 1000 : null);
        if (rB.ok !== false && errB != null && errB <= 10) {
          for (const j of sc.joints) { p.r[j] = pTry.r[j].slice(); p.t[j] = pTry.t[j].slice(); }
          res = { ok: true, endErrMm: +errB.toFixed(1), via: 'CASCADEUR.solveTwoBoneFixB (Fix B, 98)' };
        } else {
          res = { ok: rB.ok !== false, endErrMm: errB != null ? +errB.toFixed(1) : null,
            via: 'CASCADEUR.solveTwoBoneFixB (Fix B, 98) — KIEM CHUNG FAIL, fallback POSE.twoBone',
            fixBErrMm: errB != null ? +errB.toFixed(1) : null, note: 'Fix B sai so lon tren rig nay (rest rotation khac identity) — bao Doi 4 sua 98' };
        }
      }
      if (!res || res.fixBErrMm != null) {
        // Fallback: POSE.twoBone (10) — giải tích đúng (compose delta với
        // world rot hiện tại, tính lại world giữa các bước). Chạy trên pose
        // gốc (Fix B chỉ chạy trên bản sao pTry nên p chưa bị làm sai).
        const r2 = POSE.twoBone(p, a, b, c, wt, polePt, { keepEnd: false, maxReach: 1.0 });
        const ik2 = { ok: r2.reached, endErrMm: +(r2.err * 1000).toFixed(1),
          via: 'POSE.twoBone (10)' + (res ? ' — fallback vi Fix B sai so ' + res.endErrMm + ' mm' : ' — Fix B (98) chua nap') };
        if (!res || ik2.endErrMm < res.endErrMm) res = ik2;
      }
      return res;
    };
    for (let it = 0; it < 8; it++) {
      const Wc = POSE.world(p);
      const tipC = fingertipPos(p, sc, side, 'middle') || M.m4pos(Wc[c]);
      const wristC = M.m4pos(Wc[c]);
      const wt = M.sub(target, M.sub(tipC, wristC));
      lastWt = wt;
      ik = solveWrist(wt);
      const Wf = POSE.world(p);
      const tipF = fingertipPos(p, sc, side, 'middle');
      const gap = tipF ? +(M.dist(tipF, target) * 1000).toFixed(1) : null;
      if (gap != null && (best == null || gap < best.gapMm)) {
        stall = 0;
        best = { gapMm: gap, ik, r: p.r.map(q => q.slice()), t: p.t.map(v => v.slice()) };
      } else if (gap != null) { stall++; }
      if (gap != null && gap <= 5) break;
      if (stall >= 2) break;
    }
    if (best) for (const j of sc.joints) { p.r[j] = best.r[j].slice(); p.t[j] = best.t[j].slice(); }
    const W1 = POSE.world(p);
    const tip1 = fingertipPos(p, sc, side, 'middle');
    const gapMm = tip1 ? +(M.dist(tip1, target) * 1000).toFixed(1) : null;
    if (best) ik = best.ik;
    return { ok: true, side, form: formId || null, target: target.map(v => +v.toFixed(3)),
      wristTarget: lastWt ? lastWt.map(v => +v.toFixed(3)) : null, ik, gapMm,
      verdict: gapMm == null ? 'khong-do-duoc' : gapMm <= 5 ? 'cham dich (≤5 mm)' : gapMm <= 20 ? 'gan dich' : 'chua toi dich',
      note: 'Procedural: IK dua co tay toi diem sao cho dau ngon cham dich (lap toi da 8 lan vi vector co tay→dau ngon xoay theo ban tay); khong va cham mesh, khong vat the that.' };
  }
  // Tường = mặt phẳng (điểm P0 + pháp tuyến n): đích = điểm gần nhất trên mặt
  // phẳng tới đầu ngón hiện tại, rồi reachToPoint tới đó.
  function reachToPlane(p, sc, side, planePoint, planeNormal, formId, opts) {
    const miss = needDeps(); if (miss) return miss;
    const n = M.norm(planeNormal);
    const W = POSE.world(p);
    const chains = fingerChains(sc, side);
    if (!Object.keys(chains).length) return { ok: false, missing: ['rig không có xương ngón (' + side + ')'] };
    if (formId) { const r = applyForm(p, sc, side, formId, {}); if (!r.ok) return r; }
    const tip = fingertipPos(p, sc, side, 'middle');
    if (!tip) return { ok: false, missing: ['không đo được đầu ngón giữa'] };
    const d = M.dot(M.sub(tip, planePoint), n);
    const closest = M.sub(tip, M.scl(n, d));
    const r = reachToPoint(p, sc, side, closest, null, opts);
    if (r.ok) { r.plane = { point: planePoint, normal: planeNormal }; r.distToPlaneBeforeMm = +(Math.abs(d) * 1000).toFixed(1); }
    return r;
  }
  // Đo tay–thân (dùng lại CASCADEUR.handContactOf khi có): khoảng cách bàn tay
  // tới thân — phục vụ quy tắc "tay Ở NGOÀI THÂN trong mọi tư thế".
  function handBodyGap(p, sc, side) {
    if (hasCASCADEUR() && CASCADEUR.handContactOf) return CASCADEUR.handContactOf(sc, p, side);
    return { ok: false, missing: ['CASCADEUR.handContactOf (98) chưa nạp — không đo được tay–thân'] };
  }

  /* ---------------- SELF-CHECK + RUNTESTS (theo mẫu 139) ---------------- */
  function selfCheck() {
    const checks = [];
    const row = (name, st, value, detail) => checks.push({ name, st, value, detail: detail || '' });
    const d = deps();
    row('deps M/SK/POSE', d.M && d.SK && d.POSE ? 'PASS' : 'FAIL', 'M=' + d.M + ' SK=' + d.SK + ' POSE=' + d.POSE + ' CASCADEUR=' + d.CASCADEUR);
    const f = forms();
    row('10 hinh tay', Object.keys(f.table).length === 10 ? 'PASS' : 'FAIL', Object.keys(f.table).length + ' hinh', f.source);
    let romOk = true, ratioSum = 0, ratioN = 0, ratioWorst = 0, ratioLo = 9, ratioHi = -9; const romBad = [];
    for (const [id, fm] of Object.entries(f.table)) {
      for (const k of ['index', 'middle', 'ring', 'little']) {
        if (fm[k][0] > ROM.mcp || fm[k][1] > ROM.pip || fm[k][2] > ROM.dip) { romOk = false; romBad.push(id + ' ' + k + ' [' + fm[k].join('/') + ']'); }
        // Tỉ lệ DIP/PIP chỉ có nghĩa khi ngón gập thật (PIP ≥ 20°): ngón gần
        // thẳng như palm_strike [0,5,0] có DIP/PIP = 0 — không phải lệch 0,67.
        // Kiểm TRUNG BÌNH (≈ 0,67 Buchholz), không kiểm từng mục: bảng gốc
        // dao động 0,56–0,79 theo từng ngón/hình (tự nhiên), trung bình ≈ 0,67.
        if (fm[k][1] >= 20) {
          const rr = fm[k][2] / fm[k][1];
          ratioSum += rr; ratioN++;
          ratioWorst = Math.max(ratioWorst, Math.abs(rr - DIP_PIP_RATIO));
          ratioLo = Math.min(ratioLo, rr); ratioHi = Math.max(ratioHi, rr);
        }
      }
      if (fm.thumb.mcp > ROM.thumbMcp || fm.thumb.ip > ROM.thumbIp) { romOk = false; romBad.push(id + ' thumb [mcp ' + fm.thumb.mcp + '/ip ' + fm.thumb.ip + ']'); }
    }
    row('bang goc trong ROM AAOS', romOk ? 'PASS' : 'FAIL', romOk ? 'MCP≤90/PIP≤100/DIP≤80, cai MCP≤60/IP≤88' : 'ngoai le: ' + romBad.join('; ') + ' — bang goc vuot ROM, ap se kep ve ROM (xem bao cao)');
    const ratioMean = ratioN ? ratioSum / ratioN : null;
    row('DIP/PIP TB gan 0,67', ratioMean != null && Math.abs(ratioMean - DIP_PIP_RATIO) <= 0.05 ? 'PASS' : 'FAIL',
      'TB ' + (ratioMean != null ? ratioMean.toFixed(2) : '?') + ' (dao dong ' + ratioLo.toFixed(2) + '–' + ratioHi.toFixed(2) + ', lech lon nhat ' + ratioWorst.toFixed(2) + ')');
    row('co tay du 10 hinh (gap #4)', Object.keys(WRIST_DEG).length === 10 ? 'PASS' : 'FAIL', 'palm_strike ' + WRIST_DEG.palm_strike + '° (ngua), crane_beak +' + WRIST_DEG.crane_beak + '° (gap)');
    const t = transitionTable('rest_open', 'fist', 5);
    row('transitionTable kep 3–8 frame', t.ok && t.frames === 5 && t.table.length === 6 ? 'PASS' : 'FAIL', t.ok ? ('frames=' + t.frames + ', rows=' + t.table.length) : (t.missing || ''));
    const t2 = transitionTable('rest_open', 'fist', 99);
    row('transitionTable kep tren 8', t2.ok && t2.frames === 8 ? 'PASS' : 'FAIL', 'frames=' + (t2.frames || '?'));
    const t3 = transitionTable('rest_open', 'fist', 1);
    row('transitionTable kep duoi 3', t3.ok && t3.frames === 3 ? 'PASS' : 'FAIL', 'frames=' + (t3.frames || '?'));
    row('12 y dinh cu chi', Object.keys(INTENTS).length === 12 ? 'PASS' : 'FAIL', Object.keys(INTENTS).join(', '));
    const plan = strikeHandPlan('rest_open', 'fist', 20, {});
    row('strikeHandPlan siet truoc cham', plan.ok && plan.plan[1].frames >= 3 && plan.plan[1].frames <= 8 ? 'PASS' : 'FAIL', 'siet ' + plan.plan[1].frames + ' frame truoc frame 20');
    // Rig ao: detectRig phan loai dung theo xuong ngon (khong can file that).
    const fakeSc = (fingers) => ({ joints: [0], nodes: [{ name: 'Hips', r: [0, 0, 0, 1], t: [0, 0, 0], parent: null },
      ...fingers.map((n, i) => ({ name: n, r: [0, 0, 0, 1], t: [0, 0, 0], parent: i === 0 ? 0 : i })) ] });
    const sc64 = fakeSc(['LeftHand', 'LeftHandIndex1', 'LeftHandIndex2', 'LeftHandIndex3', 'LeftHandIndex4', 'LeftHandMiddle1', 'LeftHandMiddle2', 'LeftHandMiddle3', 'LeftHandMiddle4', 'LeftHandRing1', 'LeftHandRing2', 'LeftHandRing3', 'LeftHandRing4', 'LeftHandPinky1', 'LeftHandPinky2', 'LeftHandPinky3', 'LeftHandPinky4', 'LeftHandThumb1', 'LeftHandThumb2', 'LeftHandThumb3', 'LeftHandThumb4',
      'RightHand', 'RightHandIndex1', 'RightHandIndex2', 'RightHandIndex3', 'RightHandIndex4', 'RightHandMiddle1', 'RightHandMiddle2', 'RightHandMiddle3', 'RightHandMiddle4', 'RightHandRing1', 'RightHandRing2', 'RightHandRing3', 'RightHandRing4', 'RightHandPinky1', 'RightHandPinky2', 'RightHandPinky3', 'RightHandPinky4', 'RightHandThumb1', 'RightHandThumb2', 'RightHandThumb3', 'RightHandThumb4']);
    sc64.joints = sc64.nodes.map((_, i) => i);
    const d64 = detectRig(sc64);
    row('detectRig rig ao 64: full-5-ngon', d64.ok && d64.cls.indexOf('full-64') === 0 ? 'PASS' : 'FAIL', d64.cls || (d64.missing || ''));
    const sc41 = fakeSc(['LeftHand', 'LeftHandThumb1', 'LeftHandThumb2', 'LeftHandIndex1', 'LeftHandIndex2', 'LeftHandMiddle1', 'LeftHandMiddle2', 'LeftHandRing1', 'LeftHandRing2', 'LeftHandPinky1',
      'RightHand', 'RightHandThumb1', 'RightHandThumb2', 'RightHandIndex1', 'RightHandIndex2', 'RightHandMiddle1', 'RightHandMiddle2', 'RightHandRing1', 'RightHandRing2', 'RightHandPinky1']);
    sc41.joints = sc41.nodes.map((_, i) => i);
    const d41 = detectRig(sc41);
    row('detectRig rig ao 41: partial-41', d41.ok && d41.cls.indexOf('partial-41') === 0 ? 'PASS' : 'FAIL', d41.cls || (d41.missing || ''));
    const sc33 = fakeSc(['LeftHand', 'LeftHandIndex1', 'LeftHandIndex2', 'LeftHandIndex3', 'LeftHandIndex4',
      'RightHand', 'RightHandIndex1', 'RightHandIndex2', 'RightHandIndex3', 'RightHandIndex4']);
    sc33.joints = sc33.nodes.map((_, i) => i);
    const d33 = detectRig(sc33);
    row('detectRig rig ao 33: index-only', d33.ok && d33.cls.indexOf('index-only') === 0 ? 'PASS' : 'FAIL', d33.cls || (d33.missing || ''));
    const pr = autoFormForPreset('punch_R');
    row('autoFormForPreset punch_R → fist', pr.ok && pr.hands && pr.hands.R === 'fist' ? 'PASS' : 'FAIL', pr.ok ? ('L=' + pr.hands.L + ' R=' + pr.hands.R) : (pr.missing || 'CASCADEUR chua nap'));
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { checks, pass, fail: checks.length - pass };
  }
  function runTests(rows, row) {
    const r = selfCheck();
    r.checks.forEach(c => rows.push(row('AUTOPOSEFINGERS', c.name, c.st, c.value, c.detail)));
    rows.push(row('AUTOPOSEFINGERS', 'AI AutoPosing Fingers (151) · TỔNG', r.fail ? 'FAIL' : 'PASS', r.pass + ' PASS / ' + r.fail + ' FAIL', 'AUTOPOSEFINGERS.selfCheck()'));
  }

  return { VERSION, ROM, DIP_PIP_RATIO, WRIST_DEG,
    forms, formOf, formIds, INTENTS, intentOf, autoFormForPreset, presetHands,
    detectRig, fingerChains, handScale,
    palmNormal, flexAxis, fingertipPos, jointAngle, jointAngleSigned,
    applyFormAngles, applyForm, setJointAbs,
    measureForm, measureFinger,
    setFingerJoint, setThumbOpposition,
    transitionTable, bakeHandTransition, bakeFormToClip, strikeHandPlan,
    reachToPoint, reachToPlane, handBodyGap,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AUTOPOSEFINGERS = AUTOPOSEFINGERS;
