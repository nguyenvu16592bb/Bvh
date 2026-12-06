"use strict";
/* ===================================================================================
   241_aigen_plan.js — MOTION PLAN + MODEL REGISTRY + ORCHESTRATOR 20 BƯỚC (§2, §3, §11)
   Đội 2 — CORE + MOTION PLAN + ORCHESTRATOR, vòng CASCADEUR AI ANIMATION GENERATOR.
   (Bản đã đẩy ff611aec; AUDIT-AIGEN.md: §2 + §11 đều MỘT PHẦN/CHƯA — file này lấp
   đúng 2 chỗ thiếu đó, không viết lại engine đã có.)

   *** PROCEDURAL — KHÔNG CÓ MODEL AI NÀO KẾT NỐI ***
   Mọi output ghi source:'procedural', model:null. "AI generation" ở đây =
   Prompt Interpreter (prompt → Motion Plan có cấu trúc) + tổng hợp procedural
   từ bảng tư thế đã có (113 AIGEN / 98 CASCADEUR / 159 CLIPSET12). Không có
   fetch() tới API AI nào, không thu thập key, không giả lập tiến trình/kết nối.

   Gồm 4 phần (namespace AIGENPLAN, không chạm DOM, vanilla JS, tránh ?. và ??):
   (1) MOTION PLAN SCHEMA 'aigen-plan/1' — CHUẨN DỮ LIỆU MỌI ĐỘI KHÁC DÙNG.
       ĐÃ CHỐT, KHÔNG ĐỔI sau khi giao:
       plan = { schema, id, prompt, source:'procedural', model:null, action,
         character:{name,rig,heightM,joints,fingerBones},
         params:{duration,fps,speed,strength,style,loop,rootMotion,weapon},
         phases:[{name,action,startFrame,endFrame,keyPoseIdx[]}],
         keyPoses:[{frame,pose,joints:{role:[rx,ry,rz]},hips:[x,y,z],handForm:{L,R}}],
         joints:{role:{flex,ext}},
         rootTrajectory:[{frame,pos:[x,y,z],yawDeg}],
         contacts:[{frame,joint,type,state}],
         timing:{totalFrames,fps,durationS},
         transitions:[{fromPhase,toPhase,startFrame,endFrame,frames,easing}],
         finalPose:{joints,hips},
         validation:{checks[],required[]},
         meta:{createdAt,via:'procedural',generator} }
       + validatePlan(plan) → {ok, errors[], warnings[], checks[]}.
   (2) MODEL REGISTRY + PROVIDER ADAPTER — nối AIPROVIDER (113) khi có; mọi
       adapter AI mặc định not_connected/not_supported; select() chỉ đổi cấu
       hình, không giả vờ kết nối; request() luôn từ chối trung thực + fallback
       procedural. Model local duy nhất có thật: 'procedural-local' (available).
   (3) ORCHESTRATOR WORKFLOW 20 BƯỚC (§11) — chạy tuần tự, mỗi bước emit
       progress thật (step, %, ETA từ thời gian đo thật), hỗ trợ CANCEL thật
       (dừng pipeline, không chạy tiếp bước sau), RETRY từng bước lỗi,
       RESUME sau lỗi, error recovery, lưu generation history (plan + kết quả
       + version, so sánh trước/sau bằng số đo).
       20 bước: 1 load_character · 2 analyze_skeleton · 3 validate_rig ·
       4 select_type · 5 prompt · 6 analyze_prompt · 7 motion_plan ·
       8 validate_plan · 9 key_poses · 10 motion · 11 inbetween ·
       12 root_motion · 13 joint_contact_constraint · 14 smoothing ·
       15 physics · 16 preview · 17 qa · 18 show_errors · 19 repair_approved ·
       20 final_clip.
       (Ghi chú: brief của parent liệt kê 19 bước có tên; bước 20 "final_clip"
       tách khỏi "export record" — xem HOOK_SPEC. Bước export file thật thuộc
       module 109 EXPORTX, ở đây chỉ ghi hồ sơ export.)
   (4) TASK QUEUE — async, batch (enqueue nhiều plan), progress tracking,
       cancel, retry, error recovery. Queue chạy tuần tự từng job.

   Nguồn motion bước 10: ưu tiên CLIPSET12 (159) khi action map được sang 1
   trong 12 clip (idle/walk/run/sprint/jump/sword_attack/death/hit/landing),
   fallback AIGEN.generate (113). Composite (nhiều action nối nhau) sinh từng
   phase rồi nối bằng EXPORTX.concatAnims (109) — nối cứng, seam đo thật,
   crossfade chưa áp (ghi rõ ở kết quả bước 11).
   =================================================================================== */
const AIGENPLAN = (() => {
  const SCHEMA = 'aigen-plan/1';
  const VERSION = '1.0-aigenplan-241';
  const GENERATOR = 'AIGENPLAN/241';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isNum = v => typeof v === 'number' && isFinite(v);
  const clone = o => JSON.parse(JSON.stringify(o));
  const now = () => Date.now();
  const uid = p => (p || 'plan') + '-' + now().toString(36) + '-' + Math.floor(Math.random() * 1296).toString(36);
  const smooth01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const lerp = (a, b, u) => a + (b - a) * u;
  const lerpAngle = (a, b, u) => { let d = ((b - a + 180) % 360 + 360) % 360 - 180; return a + d * u; };
  const tick = () => new Promise(res => setTimeout(res, 0));

  // Các module khác là top-level `const` trong classic script (global lexical
  // scope, KHÔNG phải thuộc tính window/globalThis) — kiểm tra bằng typeof
  // trực tiếp trên tên, đúng cách 113 dùng hasPOSE()/hasSK(). Dùng globalThis[n]
  // sẽ luôn ra false và mọi bước báo "thiếu module".
  const hasAIGEN = () => typeof AIGEN !== 'undefined';
  const hasAIPROVIDER = () => typeof AIPROVIDER !== 'undefined';
  const hasCASCADEUR = () => typeof CASCADEUR !== 'undefined';
  const hasCLIPSET12 = () => typeof CLIPSET12 !== 'undefined';
  const hasEXPORTX = () => typeof EXPORTX !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasTIMELINE = () => typeof TIMELINE !== 'undefined';

  /* ---------------- hằng số schema ---------------- */
  const STYLE_IDS = ['neutral', 'heavy', 'light', 'angry', 'happy', 'tired', 'sneaky', 'proud'];
  const SPEED_IDS = ['slow', 'normal', 'fast'];
  const WEAPON_IDS = ['none', 'sword', 'dao', 'axe', 'staff'];
  const EASING_IDS = ['linear', 'smoothstep', 'easeIn', 'easeOut'];
  const CONTACT_TYPES = ['foot_L', 'foot_R', 'hand_L', 'hand_R'];
  const CONTACT_STATES = ['plant', 'lift', 'strike', 'touch'];
  const HAND_FORMS = ['fist', 'palm_strike', 'buddha_palm', 'sword_finger', 'tiger_claw',
    'eagle_claw', 'dragon_claw', 'crane_beak', 'rest_open', 'guard'];
  // Tay buông mặc định (khớp 113 ARM_DN) — key nào không liệt kê tay thì tay buông.
  const DEFAULT_ARMS = { upperarm_L: [0, 0, -70], upperarm_R: [0, 0, 70], lowerarm_L: [-8, 0, 0], lowerarm_R: [-8, 0, 0] };
  // Action → clip 159 (nguồn motion có sẵn). Không có trong map → AIGEN.generate (113).
  const CLIPSET_MAP = { idle: 'idle', walk: 'walk', run: 'run', sprint: 'sprint',
    jump: 'jump_start', double_jump: 'jump_loop', landing: 'jump_land',
    sword_attack: 'attack01', combo_attack: 'attack03', death: 'death', hit_reaction: 'hit' };
  const CLIPSET_BY_ID = {};
  // Tên phase theo vị trí (đòn 1 nhịp: setup → action → recover; loop: cycle).
  const PHASE_NAMES_1SHOT = ['setup', 'action', 'recover'];

  /* ---------------- tiện ích AIGEN / CASCADEUR / CLIPSET12 (đều optional) ---------------- */
  function aigen() { return hasAIGEN() ? AIGEN : null; }
  function cascadeur() { return hasCASCADEUR() ? CASCADEUR : null; }
  function clipset() { return hasCLIPSET12() ? CLIPSET12 : null; }
  function exportx() { return hasEXPORTX() ? EXPORTX : null; }
  function sk() { return hasSK() ? SK : null; }
  function poseMod() { return hasPOSE() ? POSE : null; }
  function typeTable(type) {
    const A = aigen();
    if (!A || !A.TABLES) return null;
    return A.TABLES[type] || null;
  }
  function knownType(type) {
    const A = aigen();
    return !!(A && A.TYPE_IDS && A.TYPE_IDS.indexOf(type) >= 0);
  }
  // Giới hạn khớp gốc 98 JOINT_LIMITS — GÓC GẬP 3 ĐIỂM (0 = thẳng, >0 = gập),
  // KHÔNG phải giới hạn Euler. Chỉ dùng ở bước 13 qua
  // CASCADEUR.validateJointLimits trên pose thật; validatePlan chỉ kiểm Euler
  // trong ±180° (cảnh báo >150°). Áp flex/ext lên Euler X là SAI (đã bắt được
  // ở harness: lowerarm -8° bị báo "vượt ext 0" oan).
  function jointLimits() {
    const out = {};
    const CZ = cascadeur();
    if (CZ && CZ.JOINT_LIMITS) {
      for (const role of Object.keys(CZ.JOINT_LIMITS)) {
        const l = CZ.JOINT_LIMITS[role];
        if (l && isNum(l.flex) && isNum(l.ext)) out[role] = { flex: l.flex, ext: l.ext };
      }
    }
    return out;
  }
  function handFormFor(action, side) {
    if (action === 'sword_attack' || action === 'combo_attack') return side === 'R' ? 'fist' : 'guard';
    if (action === 'punch' || action === 'kick') return side === 'R' ? 'fist' : 'guard';
    if (action === 'martial_arts') return 'guard';
    if (action === 'block' || action === 'parry') return 'guard';
    return 'rest_open';
  }

  /* ===================================================================================
     (1) MOTION PLAN
     =================================================================================== */
  // Tách prompt thành các action (composite) — chỉ khi có dấu nối rõ ràng.
  // Dấu nối: → + , ; "rồi" "sau đó" "then", hoặc gạch nối giữa các từ hành động
  // ("chạy-nhảy-chém" → run/jump/sword_attack). "đứng thở cầm kiếm" KHÔNG tách
  // (1 action idle + weapon sword).
  function splitActions(prompt) {
    const A = aigen();
    if (!A || !A.parsePrompt) return null;
    const raw = String(prompt || '');
    const seps = raw.split(/\s*(?:→|\+|,|;|\brồi\b|\bsau đó\b|\bthen\b)\s*/i).filter(s => s.trim().length > 0);
    let parts = seps.length > 1 ? seps : null;
    if (!parts) {
      const hy = raw.split('-').map(s => s.trim()).filter(s => s.length > 0);
      if (hy.length > 1) {
        const types = hy.map(h => { const p = A.parsePrompt(h); return p.ok ? p.type : null; });
        const distinct = types.filter((t, i) => t && types.indexOf(t) === i);
        if (types.every(t => !!t) && distinct.length > 1) parts = hy;
      }
    }
    if (!parts) return null;
    const parsed = parts.map(p => A.parsePrompt(p));
    if (!parsed.every(p => p.ok)) return null;
    const types = parsed.map(p => p.type);
    if (new Set(types).size < 2) return null;
    return parsed.map((p, i) => ({ text: parts[i].trim(), type: p.type }));
  }
  function detectWeapon(prompt) {
    const n = String(prompt || '').toLowerCase();
    if (/kiếm|kiem|sword/.test(n)) return 'sword';
    if (/đao|dao\b/.test(n)) return 'dao';
    if (/rìu|riu|axe/.test(n)) return 'axe';
    if (/gậy|gay|staff|côn|con/.test(n)) return 'staff';
    return 'none';
  }
  // Chia key của 1 bảng tư thế thành phase theo u (vị trí thời gian trong clip):
  // loop → 1 phase 'cycle'; one-shot → tối đa 3 phase setup/action/recover,
  // ranh giới u = 1/3 và 2/3. Phase nào cũng có key (nhóm rỗng bị bỏ).
  function derivePhases(type, keys) {
    const t = typeTable(type);
    const loop = !!(t && t.loop);
    if (loop || keys.length <= 1) return [{ name: 'cycle', action: type, u0: 0, u1: 1, keyIdx: keys.map((k, i) => i) }];
    const bounds = [0, 1 / 3, 2 / 3, 1];
    const out = [];
    for (let p = 0; p < 3; p++) {
      const idx = [];
      for (let i = 0; i < keys.length; i++) {
        const u = keys[i].u;
        if (u >= bounds[p] - 1e-9 && (p === 2 ? u <= bounds[p + 1] + 1e-9 : u < bounds[p + 1])) idx.push(i);
      }
      if (idx.length) out.push({ name: PHASE_NAMES_1SHOT[p], action: type, u0: bounds[p], u1: bounds[p + 1], keyIdx: idx });
    }
    return out;
  }
  function keyPoseFromTableKey(type, key, frame) {
    const joints = Object.assign({}, DEFAULT_ARMS, key.j || {});
    return { frame, pose: type, joints, hips: (key.hips || [0, 0, 0]).slice(),
      handForm: { L: handFormFor(type, 'L'), R: handFormFor(type, 'R') } };
  }
  function buildRootTrajectory(keyPoses, totalFrames, yawDeg, rootMotion) {
    const traj = [];
    if (!keyPoses.length) return traj;
    for (let f = 0; f < totalFrames; f++) {
      let a = keyPoses[0], b = keyPoses[keyPoses.length - 1];
      for (let i = 0; i < keyPoses.length - 1; i++) {
        if (f >= keyPoses[i].frame && f <= keyPoses[i + 1].frame) { a = keyPoses[i]; b = keyPoses[i + 1]; break; }
      }
      const span = (b.frame - a.frame) || 1;
      const u = smooth01((f - a.frame) / span);
      const hips = [lerp(a.hips[0], b.hips[0], u), lerp(a.hips[1], b.hips[1], u), lerp(a.hips[2], b.hips[2], u)];
      traj.push({ frame: f, pos: rootMotion ? [hips[0], hips[1], hips[2]] : [0, hips[1], 0], yawDeg: yawDeg || 0 });
    }
    return traj;
  }
  function deriveContacts(keyPoses, type) {
    const contacts = [];
    for (const kp of keyPoses) {
      const low = kp.hips[1] <= -0.005; // hông hạ → chân trụ chạm đất; hông nhấc → đang bay
      contacts.push({ frame: kp.frame, joint: 'foot_L', type: 'foot_L', state: low ? 'plant' : 'lift' });
      contacts.push({ frame: kp.frame, joint: 'foot_R', type: 'foot_R', state: low ? 'plant' : 'lift' });
    }
    // Điểm chém: key có chest yaw lớn nhất trong sword_attack/combo_attack.
    if (type === 'sword_attack' || type === 'combo_attack') {
      let best = null, bestYaw = 0;
      for (const kp of keyPoses) {
        const y = Math.abs((kp.joints.chest || [0, 0, 0])[1]);
        if (y > bestYaw) { bestYaw = y; best = kp; }
      }
      if (best) contacts.push({ frame: best.frame, joint: 'hand_R', type: 'hand_R', state: 'strike' });
    }
    contacts.sort((a, b) => a.frame - b.frame);
    return contacts;
  }

  // Tạo Motion Plan từ prompt. Trả {ok, plan} hoặc {ok:false, missing[]}.
  function createPlan(prompt, opts) {
    opts = opts || {};
    const A = aigen();
    if (!A || !A.parsePrompt || !A.TABLES) return { ok: false, missing: ['thiếu module AIGEN (113) — chưa tạo được Motion Plan'] };
    if (!prompt || !String(prompt).trim()) return { ok: false, missing: ['prompt trống'] };
    const fps = clamp(Math.round(opts.fps || 30), 10, 120);
    const speed = SPEED_IDS.indexOf(opts.speed) >= 0 ? opts.speed : 'normal';
    const strength = isNum(opts.strength) ? clamp(opts.strength, 0, 2) : 1;
    const style = STYLE_IDS.indexOf(opts.style) >= 0 ? opts.style : 'neutral';
    const weapon = detectWeapon(prompt);
    const composite = splitActions(prompt);
    // "đứng thở cầm kiếm": tư thế đứng + vũ khí → idle + weapon, KHÔNG chém.
    // AIGEN.parsePrompt ưu tiên từ "kiếm" → sword_attack nên xử lý riêng:
    // prompt có từ chỉ tư thế đứng + có vũ khí thì action = idle.
    const idleStance = /đứng thở|đứng yên|dung tho|dung yen|\bidle\b|stand still/i.test(String(prompt));
    let segments = composite;
    if (!segments && idleStance && weapon !== 'none') segments = [{ text: String(prompt), type: 'idle' }];
    if (!segments) segments = [{ text: String(prompt), type: (A.parsePrompt(prompt).ok ? A.parsePrompt(prompt).type : null) }];
    if (segments.some(s => !s.type)) {
      return { ok: false, missing: ['không nhận diện được loại chuyển động trong prompt — thử: idle, walk, run, jump, punch, kick, sword attack, martial arts, dance'] };
    }
    const missingTables = [];
    for (const s of segments) { const t = typeTable(s.type); if (!t || !t.keys) missingTables.push(s.type); }
    if (missingTables.length) {
      return { ok: false, missing: missingTables.map(t => 'loại "' + t + '" CHƯA CÓ bảng tư thế — không tạo plan giả') };
    }
    const speedFactor = speed === 'fast' ? 0.7 : (speed === 'slow' ? 1.3 : 1);
    const rootMotion = opts.rootMotion === true;
    const loop = opts.loop != null ? !!opts.loop : (segments.length === 1 && !!typeTable(segments[0].type).loop);
    // Tính frame từng phase.
    const segFrames = segments.map(s => {
      const base = Math.round(typeTable(s.type).frames * speedFactor);
      return clamp(base, 8, 600);
    });
    const totalFrames = opts.frames ? clamp(Math.round(opts.frames), 8, 600) : segFrames.reduce((a, b) => a + b, 0);
    const scale = totalFrames / segFrames.reduce((a, b) => a + b, 0);
    const phases = [];
    const keyPoses = [];
    let cursor = 0;
    for (let si = 0; si < segments.length; si++) {
      const seg = segments[si];
      const t = typeTable(seg.type);
      const segLen = Math.max(2, Math.round(segFrames[si] * scale));
      const segStart = cursor;
      const segEnd = si === segments.length - 1 ? totalFrames - 1 : cursor + segLen - 1;
      const derived = derivePhases(seg.type, t.keys);
      let prevEnd = null;
      for (let di = 0; di < derived.length; di++) {
        const d = derived[di];
        const isFirst = di === 0, isLast = di === derived.length - 1;
        const phStart = isFirst ? segStart : prevEnd + 1;
        const phEnd = isLast ? segEnd : Math.max(phStart, segStart + Math.round(d.u1 * (segEnd - segStart)) - 1);
        prevEnd = phEnd;
        const idx = [];
        for (const ki of d.keyIdx) {
          const k = t.keys[ki];
          const frame = clamp(Math.round(segStart + k.u * (segEnd - segStart)), segStart, segEnd);
          idx.push(keyPoses.length);
          keyPoses.push(keyPoseFromTableKey(seg.type, k, frame));
        }
        phases.push({ name: segments.length > 1 ? seg.type + '_' + d.name : d.name, action: seg.type,
          startFrame: phStart, endFrame: phEnd, keyPoseIdx: idx });
      }
      cursor = segEnd + 1;
    }
    // Sắp xếp keyPoses theo frame, rồi tính lại keyPoseIdx của từng phase
    // (sort làm lệch chỉ số cũ — map lại bằng object identity).
    const order = keyPoses.map((kp, i) => i);
    order.sort((a, b) => keyPoses[a].frame - keyPoses[b].frame);
    const sorted = order.map(i => keyPoses[i]);
    const newPos = {};
    for (let n = 0; n < order.length; n++) newPos[order[n]] = n;
    for (const ph of phases) ph.keyPoseIdx = ph.keyPoseIdx.map(old => newPos[old]);
    keyPoses.length = 0;
    for (const kp of sorted) keyPoses.push(kp);
    const transitions = [];
    for (let i = 0; i < phases.length - 1; i++) {
      const overlap = clamp(Math.round(Math.min(phases[i].endFrame - phases[i].startFrame, phases[i + 1].endFrame - phases[i + 1].startFrame) * 0.2), 3, 10);
      transitions.push({ fromPhase: phases[i].name, toPhase: phases[i + 1].name,
        startFrame: phases[i + 1].startFrame - overlap, endFrame: phases[i + 1].startFrame,
        frames: overlap, easing: 'smoothstep' });
    }
    const last = keyPoses[keyPoses.length - 1];
    const plan = {
      schema: SCHEMA, id: uid('plan'), prompt: String(prompt), source: 'procedural', model: null,
      action: segments.length > 1 ? 'composite' : segments[0].type,
      character: { name: opts.characterName || null, rig: opts.rig || null, heightM: opts.heightM || null,
        joints: opts.joints || null, fingerBones: opts.fingerBones || null },
      params: { duration: totalFrames, fps, speed, strength, style, loop, rootMotion, weapon },
      phases, keyPoses, joints: jointLimits(),
      rootTrajectory: buildRootTrajectory(keyPoses, totalFrames, opts.yawDeg || 0, rootMotion),
      contacts: deriveContacts(keyPoses, segments.length > 1 ? 'composite' : segments[0].type),
      timing: { totalFrames, fps, durationS: +(totalFrames / fps).toFixed(3) },
      transitions,
      finalPose: { joints: clone(last.joints), hips: last.hips.slice() },
      validation: { checks: [], required: [] },
      meta: { createdAt: new Date().toISOString(), via: 'procedural', generator: GENERATOR,
        promptParsed: segments.map(s => ({ text: s.text, type: s.type })), composite: segments.length > 1 },
    };
    const v = validatePlan(plan);
    plan.validation.checks = v.checks;
    plan.validation.required = v.checks.filter(c => c.st === 'FAIL').map(c => c.name);
    if (!v.ok) return { ok: false, plan, errors: v.errors, missing: v.errors };
    return { ok: true, plan };
  }

  // Validate 1 Motion Plan. Trả {ok, errors[], warnings[], checks[]}.
  function validatePlan(plan) {
    const checks = [];
    const errors = [], warnings = [];
    const row = (name, cond, value, detail, warn) => {
      const st = cond ? 'PASS' : (warn ? 'WARN' : 'FAIL');
      checks.push({ name, st, value: String(value), detail: detail || '' });
      if (!cond && warn) warnings.push(name + ': ' + (detail || value));
      if (!cond && !warn) errors.push(name + ': ' + (detail || value));
    };
    if (!plan || typeof plan !== 'object') {
      return { ok: false, errors: ['plan không phải object'], warnings: [], checks: [{ name: 'plan là object', st: 'FAIL', value: 'null', detail: '' }] };
    }
    row('schema = aigen-plan/1', plan.schema === SCHEMA, plan.schema, 'schema khác — plan không thuộc chuẩn đã chốt');
    row('source = procedural', plan.source === 'procedural', plan.source, 'source phải là "procedural" — không model AI nào kết nối');
    row('model = null', plan.model === null || plan.model === undefined, plan.model, 'model phải null khi chưa có model thật');
    row('prompt là chuỗi không rỗng', typeof plan.prompt === 'string' && plan.prompt.trim().length > 0, (plan.prompt || '').slice(0, 40));
    const p = plan.params || {};
    row('params.fps 10–120', isNum(p.fps) && p.fps >= 10 && p.fps <= 120, p.fps);
    row('params.duration 8–600 frame', isNum(p.duration) && p.duration >= 8 && p.duration <= 600, p.duration);
    row('params.speed hợp lệ', SPEED_IDS.indexOf(p.speed) >= 0, p.speed);
    row('params.strength 0–2', isNum(p.strength) && p.strength >= 0 && p.strength <= 2, p.strength);
    row('params.style hợp lệ', STYLE_IDS.indexOf(p.style) >= 0, p.style);
    row('params.loop là boolean', typeof p.loop === 'boolean', p.loop);
    row('params.rootMotion là boolean', typeof p.rootMotion === 'boolean', p.rootMotion);
    row('params.weapon hợp lệ', WEAPON_IDS.indexOf(p.weapon) >= 0, p.weapon);
    const known = plan.action === 'composite' || knownType(plan.action);
    row('action đã biết', known, plan.action, 'action lạ — không có bảng tư thế');
    const total = (plan.timing && plan.timing.totalFrames) || p.duration;
    row('timing.totalFrames = params.duration', plan.timing && plan.timing.totalFrames === p.duration, total);
    row('timing.durationS = totalFrames/fps', plan.timing && Math.abs(plan.timing.durationS - total / p.fps) < 0.01,
      plan.timing ? plan.timing.durationS : null);
    const phases = plan.phases || [];
    row('phases ≥ 1', phases.length >= 1, phases.length);
    let coverOk = phases.length > 0 && phases[0].startFrame === 0 && phases[phases.length - 1].endFrame === total - 1;
    let sortedOk = true;
    for (let i = 0; i < phases.length; i++) {
      if (!isNum(phases[i].startFrame) || !isNum(phases[i].endFrame) || phases[i].startFrame > phases[i].endFrame) sortedOk = false;
      if (i > 0 && phases[i].startFrame !== phases[i - 1].endFrame + 1 && phases[i].startFrame <= phases[i - 1].endFrame) sortedOk = false;
      if (i > 0 && phases[i].startFrame > phases[i - 1].endFrame + 1) coverOk = false;
      if (!Array.isArray(phases[i].keyPoseIdx) || !phases[i].keyPoseIdx.length) sortedOk = false;
    }
    row('phases phủ liên tục [0, totalFrames-1], không chồng/khuyết', coverOk && sortedOk,
      phases.map(ph => ph.name + ':' + ph.startFrame + '–' + ph.endFrame).join(' '));
    const kps = plan.keyPoses || [];
    row('keyPoses ≥ 2', kps.length >= 2, kps.length);
    let kpOk = true, kpDetail = '', kpWarnDetail = '';
    let prevFrame = -1;
    for (const kp of kps) {
      if (!isNum(kp.frame) || kp.frame < 0 || kp.frame > total - 1 || kp.frame < prevFrame) { kpOk = false; kpDetail = 'frame ngoài khoảng hoặc không tăng dần'; break; }
      prevFrame = kp.frame;
      if (!kp.joints || typeof kp.joints !== 'object') { kpOk = false; kpDetail = 'thiếu joints'; break; }
      for (const role of Object.keys(kp.joints)) {
        const e = kp.joints[role];
        if (!Array.isArray(e) || e.length !== 3 || !e.every(isNum)) { kpOk = false; kpDetail = 'góc khớp ' + role + ' không phải [x,y,z] số'; break; }
        // Euler chỉ kiểm trong ±180° (cảnh báo >150°). Giới hạn gập 3 điểm
        // plan.joints (98) KHÔNG áp lên Euler — xem jointLimits().
        if (Math.abs(e[0]) > 180 || Math.abs(e[1]) > 180 || Math.abs(e[2]) > 180) { kpOk = false; kpDetail = 'khớp ' + role + ' góc vượt ±180°'; break; }
        if (!kpWarnDetail && (Math.abs(e[0]) > 150 || Math.abs(e[1]) > 150 || Math.abs(e[2]) > 150)) kpWarnDetail = 'khớp ' + role + ' góc cực đoan >150°';
      }
      if (!kpOk) break;
      if (!Array.isArray(kp.hips) || kp.hips.length !== 3 || !kp.hips.every(isNum)) { kpOk = false; kpDetail = 'hips không phải [x,y,z] số'; break; }
    }
    row('keyPoses hợp lệ (frame tăng dần, góc hữu hạn, trong ±180°)', kpOk, kps.length + ' key', kpDetail);
    row('không có góc khớp cực đoan >150°', !kpWarnDetail, kpWarnDetail || 'ok', kpWarnDetail, true);
    const traj = plan.rootTrajectory || [];
    let trajOk = traj.length === total;
    if (trajOk) for (const t of traj) {
      if (!isNum(t.frame) || !Array.isArray(t.pos) || t.pos.length !== 3 || !t.pos.every(isNum)) { trajOk = false; break; }
      if (p.rootMotion === false && (t.pos[0] !== 0 || t.pos[2] !== 0)) { trajOk = false; break; }
    }
    row('rootTrajectory đủ totalFrames, XZ=0 khi rootMotion=false', trajOk, traj.length + ' điểm');
    const contacts = plan.contacts || [];
    let ctOk = true, ctDetail = '';
    for (const c of contacts) {
      if (!isNum(c.frame) || c.frame < 0 || c.frame > total - 1) { ctOk = false; ctDetail = 'contact frame ngoài khoảng'; break; }
      if (CONTACT_TYPES.indexOf(c.type) < 0 || CONTACT_STATES.indexOf(c.state) < 0) { ctOk = false; ctDetail = 'contact type/state lạ: ' + c.type + '/' + c.state; break; }
    }
    row('contacts hợp lệ (frame trong khoảng, type/state đã biết)', ctOk, contacts.length + ' contact', ctDetail);
    const trans = plan.transitions || [];
    let trOk = true;
    for (let i = 0; i < trans.length; i++) {
      const tr = trans[i];
      if (tr.fromPhase !== phases[i].name || tr.toPhase !== phases[i + 1].name) { trOk = false; break; }
      if (!isNum(tr.frames) || tr.frames <= 0 || tr.startFrame < 0 || tr.endFrame > total - 1) { trOk = false; break; }
      if (EASING_IDS.indexOf(tr.easing) < 0) { trOk = false; break; }
    }
    row('transitions nối đúng phase kề, easing đã biết', trOk, trans.length + ' transition');
    let finOk = false;
    if (plan.finalPose && kps.length) {
      const last = kps[kps.length - 1];
      finOk = true;
      for (const role of Object.keys(last.joints)) {
        const a = plan.finalPose.joints[role], b = last.joints[role];
        if (!a || Math.abs(a[0] - b[0]) > 0.01 || Math.abs(a[1] - b[1]) > 0.01 || Math.abs(a[2] - b[2]) > 0.01) { finOk = false; break; }
      }
    }
    row('finalPose = keyPose cuối (chênh < 0,01°)', finOk, kps.length ? 'khớp' : 'không có keyPose');
    row('validation.required rỗng sau khi tạo plan', !plan.validation || !plan.validation.required || plan.validation.required.length === 0,
      plan.validation && plan.validation.required ? plan.validation.required.length : 0, '', true);
    return { ok: errors.length === 0, errors, warnings, checks };
  }

  // So sánh 2 plan bằng số đo (dùng cho history trước/sau).
  function comparePlans(a, b) {
    if (!a || !b) return { ok: false, missing: ['thiếu 1 trong 2 plan'] };
    const m = {};
    m.actionSame = a.action === b.action;
    m.framesDiff = (b.params.duration - a.params.duration);
    m.durationDiffS = +(((b.timing.durationS || 0) - (a.timing.durationS || 0)).toFixed(3));
    m.phaseCountDiff = (b.phases.length - a.phases.length);
    m.keyPoseCountDiff = (b.keyPoses.length - a.keyPoses.length);
    m.strengthDiff = +((b.params.strength - a.params.strength).toFixed(2));
    m.styleSame = a.params.style === b.params.style;
    let maxD = 0, sumD = 0, cnt = 0;
    const n = Math.min(a.keyPoses.length, b.keyPoses.length);
    for (let i = 0; i < n; i++) {
      for (const role of Object.keys(a.keyPoses[i].joints)) {
        const ea = a.keyPoses[i].joints[role], eb = (b.keyPoses[i].joints || {})[role];
        if (!eb) continue;
        for (let c = 0; c < 3; c++) {
          const d = Math.abs(((eb[c] - ea[c] + 180) % 360 + 360) % 360 - 180);
          maxD = Math.max(maxD, d); sumD += d; cnt++;
        }
      }
    }
    m.maxJointDiffDeg = +maxD.toFixed(2);
    m.meanJointDiffDeg = cnt ? +(sumD / cnt).toFixed(3) : 0;
    let maxRoot = 0;
    const rn = Math.min(a.rootTrajectory.length, b.rootTrajectory.length);
    for (let i = 0; i < rn; i++) {
      const pa = a.rootTrajectory[i].pos, pb = b.rootTrajectory[i].pos;
      maxRoot = Math.max(maxRoot, Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]) * 1000);
    }
    m.maxRootDiffMm = +maxRoot.toFixed(1);
    return { ok: true, same: m.actionSame && m.framesDiff === 0 && m.maxJointDiffDeg === 0 && m.maxRootDiffMm === 0,
      metrics: m, summary: 'frames ' + (m.framesDiff >= 0 ? '+' : '') + m.framesDiff + ' · keyPose ' + (m.keyPoseCountDiff >= 0 ? '+' : '') + m.keyPoseCountDiff +
        ' · góc khớp tối đa ' + m.maxJointDiffDeg + '° (TB ' + m.meanJointDiffDeg + '°) · root tối đa ' + m.maxRootDiffMm + ' mm' };
  }
  function planToJSON(plan) { return JSON.stringify(plan); }
  function planFromJSON(json) {
    let plan = null;
    try { plan = JSON.parse(json); } catch (e) { return { ok: false, missing: ['JSON plan lỗi: ' + e.message] }; }
    const v = validatePlan(plan);
    if (!v.ok) return { ok: false, plan, errors: v.errors, missing: v.errors };
    return { ok: true, plan };
  }

  /* ===================================================================================
     (2) MODEL REGISTRY + PROVIDER ADAPTER
     =================================================================================== */
  const REGISTRY = { models: [], activeId: 'procedural-local', seeded: false };
  const NO_KEY_NOTE = 'Chưa có API key — user đã quyết không tạo Meta Model API key; Claude API key vẫn đang chờ. Không bịa key, không giả vờ gọi API.';
  function seedRegistry() {
    if (REGISTRY.seeded) return;
    REGISTRY.seeded = true;
    const list = [];
    const AP = hasAIPROVIDER() ? AIPROVIDER : null;
    if (AP && AP.listAdapters) {
      for (const a of AP.listAdapters()) {
        list.push({ id: a.id, label: a.label, kind: 'ai', provider: a.label,
          status: a.status, detail: a.detail || '', connected: false });
      }
    } else {
      const defs = [
        ['text_llm', 'Text LLM', 'Hiểu prompt / phân tích ý định chuyển động'],
        ['image_pose', 'Image Pose Estimation', 'Ảnh → tư thế (keypoint 2D/3D)'],
        ['video_pose', 'Video Pose Estimation', 'Video / webcam → motion'],
        ['motion_gen', 'Motion Generation Model', 'Text → motion (model AI thật)'],
        ['motion_retarget', 'Motion Retargeting Model', 'Retarget motion bằng model AI'],
        ['motion_cleanup', 'Motion Cleanup Model', 'Làm sạch motion bằng model AI'],
      ];
      for (const d of defs) {
        list.push({ id: d[0], label: d[1], kind: 'ai', provider: d[1],
          status: d[0] === 'text_llm' || d[0] === 'motion_gen' ? 'not_connected' : 'not_supported',
          detail: NO_KEY_NOTE, connected: false });
      }
    }
    list.push({ id: 'procedural-local', label: 'Procedural Local Generator', kind: 'local',
      provider: 'AIGEN (113) + CASCADEUR (98) + CLIPSET12 (159)', status: 'available', connected: false,
      detail: 'Bộ sinh procedural chạy local: bảng tư thế + nội suy keyframe + IK + physics/cleanup. KHÔNG phải model AI.' });
    REGISTRY.models = list;
    REGISTRY.activeId = 'procedural-local';
  }
  function listModels() {
    seedRegistry();
    return REGISTRY.models.map(m => ({ id: m.id, label: m.label, kind: m.kind, provider: m.provider,
      status: m.status, statusVi: m.status === 'connected' ? 'Đã kết nối' : (m.status === 'available' ? 'Sẵn sàng (local)' : (m.status === 'not_connected' ? 'Chưa kết nối' : 'Chưa hỗ trợ')),
      detail: m.detail, active: m.id === REGISTRY.activeId }));
  }
  function statusOfModel(id) {
    seedRegistry();
    const m = REGISTRY.models.filter(x => x.id === id)[0];
    if (!m) return { ok: false, missing: ['không có model/adapter "' + id + '"'] };
    return { ok: true, id: m.id, label: m.label, kind: m.kind, status: m.status, connected: false, detail: m.detail };
  }
  function connectedCount() {
    seedRegistry();
    return REGISTRY.models.filter(m => m.kind === 'ai' && m.status === 'connected').length;
  }
  function activeModel() {
    seedRegistry();
    const m = REGISTRY.models.filter(x => x.id === REGISTRY.activeId)[0];
    return m ? { id: m.id, label: m.label, kind: m.kind, status: m.status } : null;
  }
  // Đăng ký model mới. Model AI KHÔNG BAO GIỜ được đăng ký ở trạng thái
  // 'connected' trong module này (không có đường xác minh key thật ở đây) —
  // nếu def ghi connected thì ép về not_connected và ghi rõ lý do.
  function registerModel(def) {
    seedRegistry();
    if (!def || !def.id || !def.label) return { ok: false, missing: ['model cần id + label'] };
    if (REGISTRY.models.some(m => m.id === def.id)) return { ok: false, missing: ['model "' + def.id + '" đã có trong registry'] };
    const kind = def.kind === 'local' ? 'local' : 'ai';
    let status = 'not_supported';
    let note = '';
    if (kind === 'ai') {
      status = 'not_connected';
      note = 'Model AI đăng ký ở trạng thái Chưa kết nối — cần key/model thật đã xác minh mới đổi trạng thái (không đổi trong module này).';
    } else {
      status = def.impl ? 'available' : 'not_supported';
      note = def.impl ? 'Model local "' + def.impl + '" — chạy local, không phải AI.' : 'Model local chưa rõ implementation — ghi Chưa hỗ trợ.';
    }
    const m = { id: def.id, label: def.label, kind, provider: def.provider || def.label,
      status, detail: (def.detail || '') + (note ? ' ' + note : ''), connected: false };
    REGISTRY.models.push(m);
    return { ok: true, model: { id: m.id, label: m.label, kind: m.kind, status: m.status }, note };
  }
  // Chọn model: CHỈ đổi cấu hình đang dùng. Không thử kết nối, không gọi mạng.
  function selectModel(id) {
    seedRegistry();
    const m = REGISTRY.models.filter(x => x.id === id)[0];
    if (!m) return { ok: false, missing: ['không có model/adapter "' + id + '"'] };
    REGISTRY.activeId = id;
    return { ok: true, active: { id: m.id, label: m.label, kind: m.kind, status: m.status },
      note: m.kind === 'ai'
        ? 'Đã chọn "' + m.label + '" làm cấu hình — VẪN CHƯA KẾT NỐI (' + m.status + '). Mọi yêu cầu sẽ fallback procedural và ghi rõ.'
        : 'Đã chọn "' + m.label + '" (local, procedural — không phải AI).' };
  }
  // Yêu cầu model thật: AI → luôn từ chối trung thực + fallback. Local →
  // ủy thác cho AIGEN.generate khi có đủ sc + type.
  function requestModel(id, payload) {
    seedRegistry();
    const s = statusOfModel(id);
    if (!s.ok) return s;
    if (s.kind === 'ai') {
      return { ok: false, id, label: s.label, status: s.status,
        error: s.label + ': ' + (s.status === 'not_connected' ? 'Chưa kết nối' : 'Chưa hỗ trợ') + ' — ' + s.detail,
        fallback: 'Dùng Procedural Local Generator thay thế (ghi rõ procedural), hoặc chờ kết nối key/model thật.' };
    }
    const A = aigen();
    if (!payload || !payload.sc || !payload.type) return { ok: false, missing: ['model local cần payload {sc, type}'] };
    if (!A || !A.generate) return { ok: false, missing: ['thiếu module AIGEN (113)'] };
    return A.generate(payload.sc, payload.type, payload.opts || {});
  }

  /* ===================================================================================
     (3) ORCHESTRATOR — WORKFLOW 20 BƯỚC (§11)
     =================================================================================== */
  const STEP_DEFS = [
    { id: 'load_character', label: 'Load character', labelVi: '1 · Nạp nhân vật' },
    { id: 'analyze_skeleton', label: 'Analyze skeleton', labelVi: '2 · Phân tích skeleton' },
    { id: 'validate_rig', label: 'Validate rig', labelVi: '3 · Kiểm tra rig' },
    { id: 'select_type', label: 'Select type', labelVi: '4 · Chọn loại chuyển động' },
    { id: 'prompt', label: 'Prompt', labelVi: '5 · Prompt' },
    { id: 'analyze_prompt', label: 'Analyze prompt', labelVi: '6 · Phân tích prompt' },
    { id: 'motion_plan', label: 'Motion plan', labelVi: '7 · Lập Motion Plan' },
    { id: 'validate_plan', label: 'Validate plan', labelVi: '8 · Kiểm tra Motion Plan' },
    { id: 'key_poses', label: 'Key poses', labelVi: '9 · Key poses' },
    { id: 'motion', label: 'Motion', labelVi: '10 · Sinh motion' },
    { id: 'inbetween', label: 'Inbetween', labelVi: '11 · Nội suy (inbetween)' },
    { id: 'root_motion', label: 'Root motion', labelVi: '12 · Root motion' },
    { id: 'joint_contact_constraint', label: 'Joint/contact constraint', labelVi: '13 · Ràng buộc khớp + tiếp xúc' },
    { id: 'smoothing', label: 'Smoothing', labelVi: '14 · Làm mượt' },
    { id: 'physics', label: 'Physics', labelVi: '15 · Physics' },
    { id: 'preview', label: 'Preview', labelVi: '16 · Xem trước' },
    { id: 'qa', label: 'QA', labelVi: '17 · QA' },
    { id: 'show_errors', label: 'Show errors', labelVi: '18 · Hiện lỗi' },
    { id: 'repair_approved', label: 'Repair (approved)', labelVi: '19 · Sửa (đã phê duyệt)' },
    { id: 'final_clip', label: 'Final clip', labelVi: '20 · Clip cuối + hồ sơ xuất' },
  ];
  const RUNS = {};
  const HISTORY = [];
  const STEP_ETA_MS = {}; // thời gian trung bình thật từng bước (học từ các lần chạy)
  const DEFAULT_STEP_MS = 30;
  function etaFor(idx) {
    let sum = 0;
    for (let i = idx; i < STEP_DEFS.length; i++) sum += STEP_ETA_MS[STEP_DEFS[i].id] || DEFAULT_STEP_MS;
    return sum;
  }
  function learnEta(stepId, ms) {
    const prev = STEP_ETA_MS[stepId];
    STEP_ETA_MS[stepId] = prev == null ? ms : Math.round(prev * 0.7 + ms * 0.3);
  }

  function createRun(plan, opts) {
    opts = opts || {};
    const run = {
      id: uid('run'), planId: plan.id, planSnapshot: clone(plan),
      status: 'idle', createdAt: new Date().toISOString(), startedAt: null, endedAt: null,
      elapsedMs: 0, progress: 0, currentStep: -1, failedStep: -1,
      cancelRequested: false, cancelReason: null,
      steps: STEP_DEFS.map(s => ({ id: s.id, label: s.label, labelVi: s.labelVi, status: 'pending', ms: 0, result: null, error: null })),
      ctx: { plan: clone(plan), opts: { autoRepair: !!opts.autoRepair, repairApproved: !!opts.repairApproved } },
      result: null, errors: [],
    };
    RUNS[run.id] = run;
    return run;
  }
  function emitProgress(run, opts, stepIdx) {
    const done = run.steps.filter(s => s.status === 'done' || s.status === 'skipped').length;
    const pct = Math.round(done / STEP_DEFS.length * 100);
    run.progress = pct;
    const ev = { runId: run.id, stepIndex: stepIdx, totalSteps: STEP_DEFS.length,
      stepId: stepIdx >= 0 ? STEP_DEFS[stepIdx].id : null,
      label: stepIdx >= 0 ? STEP_DEFS[stepIdx].labelVi : null,
      pct, elapsedMs: run.startedAt ? now() - run.startedAt : 0,
      etaMs: stepIdx >= 0 ? etaFor(stepIdx + 1) : etaFor(0), status: run.status };
    if (opts && typeof opts.onProgress === 'function') { try { opts.onProgress(ev); } catch (e) {} }
    if (opts && typeof opts.onStep === 'function' && stepIdx >= 0) { try { opts.onStep(ev, run.steps[stepIdx]); } catch (e) {} }
    return ev;
  }
  function finishRun(run, opts, status) {
    run.status = status;
    run.endedAt = new Date().toISOString();
    run.elapsedMs = run.startedAt ? now() - run.startedAt : 0;
    const done = run.steps.filter(s => s.status === 'done' || s.status === 'skipped').length;
    run.progress = Math.round(done / STEP_DEFS.length * 100);
    const entry = { id: run.id, planId: run.planId, prompt: run.planSnapshot.prompt,
      action: run.planSnapshot.action, version: HISTORY.length + 1,
      status, startedAt: run.startedAt, endedAt: run.endedAt, elapsedMs: run.elapsedMs,
      progress: run.progress, failedStep: run.failedStep,
      steps: run.steps.map(s => ({ id: s.id, status: s.status, ms: s.ms, error: s.error })),
      result: run.result ? clone(run.result) : null,
      planSnapshot: clone(run.planSnapshot) };
    HISTORY.push(entry);
    return entry;
  }

  /* ---- từng bước (trả {ok} / {ok:false, missing[]} / {ok:true, skipped:true, reason}) ---- */
  function stepLoadCharacter(run, opts) {
    const ctx = run.ctx;
    let sc = opts.sc || null;
    if (!sc && typeof opts.loadCharacter === 'function') {
      try { sc = opts.loadCharacter(); } catch (e) { return { ok: false, missing: ['loadCharacter() lỗi: ' + e.message] }; }
    }
    if (!sc || !sc.nodes) return { ok: false, missing: ['chưa có rig — truyền opts.sc hoặc opts.loadCharacter() trả về scene'] };
    ctx.sc = sc;
    return { ok: true, name: sc.name || '(không tên)', joints: sc.joints ? sc.joints.length : 0,
      nodes: sc.nodes.length, anims: (sc.anims || []).length };
  }
  function stepAnalyzeSkeleton(run) {
    const sc = run.ctx.sc, S = sk();
    if (!S || !S.roles) return { ok: false, missing: ['thiếu module SK (02) — không phân tích được skeleton'] };
    const roles = S.roles(sc);
    const missingRoles = Object.keys(roles).filter(k => roles[k] == null);
    if (roles.hips == null) return { ok: false, missing: ['không có xương hông (hips) — không đặt được gốc chuyển động'] };
    let heightM = null;
    try { if (S.height) heightM = S.height(sc).h; } catch (e) {}
    let fingerBones = null;
    const CZ = cascadeur();
    if (CZ && CZ.fingerBones) {
      try { fingerBones = { L: Object.keys(CZ.fingerBones(sc, 'L')).length, R: Object.keys(CZ.fingerBones(sc, 'R')).length }; } catch (e) {}
    }
    run.ctx.roles = roles; run.ctx.heightM = heightM;
    return { ok: true, joints: sc.joints.length, heightM, rolesPresent: Object.keys(roles).filter(k => roles[k] != null).length,
      missingRoles, fingerBones, note: missingRoles.length ? 'Thiếu vai trò (giữ tư thế nghỉ): ' + missingRoles.join(', ') : 'Đủ vai trò skeleton' };
  }
  function stepValidateRig(run) {
    const sc = run.ctx.sc;
    const checks = [];
    const row = (name, cond, value) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value) });
    row('số khớp ≥ 15', sc.joints.length >= 15, sc.joints.length);
    let finite = true;
    for (const n of sc.nodes) {
      for (const v of (n.t || [])) if (!isFinite(v)) finite = false;
      for (const v of (n.r || [])) if (!isFinite(v)) finite = false;
    }
    row('tư thế nghỉ hữu hạn (không NaN)', finite, finite ? 'ok' : 'có NaN');
    const names = sc.nodes.map(n => n.name);
    row('tên xương không trùng', new Set(names).size === names.length, names.length + ' node');
    row('có xương hông', run.ctx.roles && run.ctx.roles.hips != null, run.ctx.roles ? run.ctx.roles.hips : null);
    const fails = checks.filter(c => c.st === 'FAIL');
    if (fails.length) return { ok: false, missing: fails.map(f => f.name + ': ' + f.value), checks };
    return { ok: true, checks };
  }
  function stepSelectType(run) {
    const plan = run.ctx.plan;
    const actions = plan.action === 'composite' ? plan.phases.map(p => p.action) : [plan.action];
    const missing = [];
    for (const a of actions) {
      const t = typeTable(a);
      if (!t) missing.push('không có loại "' + a + '"');
      else if (!t.keys) missing.push('loại "' + a + '" CHƯA CÓ bảng tư thế');
    }
    if (missing.length) return { ok: false, missing };
    return { ok: true, actions, note: plan.action === 'composite' ? 'Composite ' + actions.length + ' action: ' + actions.join(' → ') : 'Loại: ' + actions[0] };
  }
  function stepPrompt(run) {
    const plan = run.ctx.plan;
    if (!plan.prompt || !plan.prompt.trim()) return { ok: false, missing: ['prompt trống'] };
    return { ok: true, prompt: plan.prompt, chars: plan.prompt.length };
  }
  function stepAnalyzePrompt(run) {
    const A = aigen();
    if (!A || !A.parsePrompt) return { ok: false, missing: ['thiếu AIGEN.parsePrompt (113)'] };
    const plan = run.ctx.plan;
    const parsed = A.parsePrompt(plan.prompt);
    const warns = [];
    if (plan.action !== 'composite' && parsed.ok && parsed.type !== plan.action) {
      warns.push('parsePrompt ra "' + parsed.type + '" khác plan.action "' + plan.action + '" — plan giữ nguyên, ghi chú để kiểm');
    }
    return { ok: true, parsed: { type: parsed.type, frames: parsed.frames, fps: parsed.fps, speed: parsed.speed, via: parsed.via },
      warns, note: parsed.note || '' };
  }
  function stepMotionPlan(run) {
    const plan = run.ctx.plan;
    if (!plan || plan.schema !== SCHEMA) return { ok: false, missing: ['không có Motion Plan chuẩn ' + SCHEMA] };
    run.ctx.plan = plan;
    return { ok: true, id: plan.id, action: plan.action, phases: plan.phases.length,
      keyPoses: plan.keyPoses.length, frames: plan.timing.totalFrames };
  }
  function stepValidatePlan(run) {
    const v = validatePlan(run.ctx.plan);
    if (!v.ok) return { ok: false, missing: v.errors, checks: v.checks };
    return { ok: true, checks: v.checks.filter(c => c.st !== 'PASS').length + ' cảnh báo', passCount: v.checks.filter(c => c.st === 'PASS').length };
  }
  function stepKeyPoses(run) {
    const plan = run.ctx.plan;
    if (!plan.keyPoses || !plan.keyPoses.length) return { ok: false, missing: ['plan không có keyPoses'] };
    let maxAbs = 0, jointCount = 0;
    for (const kp of plan.keyPoses) {
      for (const role of Object.keys(kp.joints)) {
        jointCount++;
        for (const v of kp.joints[role]) maxAbs = Math.max(maxAbs, Math.abs(v));
      }
    }
    run.ctx.keyPoses = plan.keyPoses;
    return { ok: true, keyPoses: plan.keyPoses.length, maxAbsDeg: +maxAbs.toFixed(1),
      frames: plan.keyPoses.map(k => k.frame).join(',') };
  }
  function buildPhaseClip(run, phase) {
    const sc = run.ctx.sc, plan = run.ctx.plan;
    const frames = phase.endFrame - phase.startFrame + 1;
    const fps = plan.params.fps;
    const clipId = CLIPSET_MAP[phase.action];
    const K = clipset();
    if (clipId && K && K.CLIPS) {
      const def = K.CLIPS.filter(d => d.id === clipId)[0];
      if (def) {
        const r = K.buildClipDef(sc, def, {});
        if (r.ok) return { ok: true, source: 'clipset12', clipId, def, anim: r.anim, frames: r.frames, fps: r.fps, build: r };
        return { ok: false, missing: ['CLIPSET12.buildClipDef(' + clipId + ') lỗi: ' + (r.missing || []).join('; ')] };
      }
    }
    const A = aigen();
    if (!A || !A.generate) return { ok: false, missing: ['không có nguồn motion cho action "' + phase.action + '" (không map CLIPSET12, thiếu AIGEN.generate)'] };
    const g = A.generate(sc, phase.action, { frames, fps, loop: plan.params.loop, physics: false, cleanup: false });
    if (!g.ok) return { ok: false, missing: ['AIGEN.generate(' + phase.action + ') lỗi: ' + (g.missing || []).join('; ')] };
    return { ok: true, source: 'aigen', clipId: null, anim: g.anim, frames: g.frames, fps: g.fps, build: g };
  }
  function stepMotion(run) {
    const plan = run.ctx.plan;
    const clips = [];
    for (const phase of plan.phases) {
      const r = buildPhaseClip(run, phase);
      if (!r.ok) return { ok: false, missing: r.missing };
      clips.push({ phase: phase.name, action: phase.action, source: r.source, clipId: r.clipId,
        anim: r.anim, frames: r.frames, fps: r.fps,
        // CLIPSET12 đếm frame kiểu inclusive-endpoint (n = durationS*fps + 1)
        // nên clip built có thể hơn plan 1 frame (idle: plan 60f → built 61f).
        // Ghi rõ cả 2 số, không giấu chênh lệch.
        framesPlanned: phase.endFrame - phase.startFrame + 1 });
    }
    run.ctx.clips = clips;
    run.ctx.anim = clips.length === 1 ? clips[0].anim : null;
    return { ok: true, clips: clips.map(c => c.phase + ':' + c.action + ' (' + c.source + ', plan ' + c.framesPlanned + 'f → built ' + c.frames + 'f)').join(' · ') };
  }
  function stepInbetween(run) {
    const clips = run.ctx.clips || [];
    if (!clips.length) return { ok: false, missing: ['chưa có clip ở bước motion'] };
    if (clips.length === 1) {
      const m = measureClipMetrics(run.ctx.sc, clips[0].anim);
      run.ctx.anim = clips[0].anim;
      return { ok: true, note: '1 clip — không cần nối; đo độ liền mạch', maxPopDeg: m.maxPopDeg, popFrame: m.popFrame };
    }
    const X = exportx();
    if (!X || !X.concatAnims) return { ok: false, missing: ['thiếu EXPORTX.concatAnims (109) — không nối được ' + clips.length + ' phase'] };
    const c = X.concatAnims(run.ctx.sc, clips.map(x => x.anim));
    run.ctx.anim = c.anim;
    run.ctx.seamDeg = c.seamDeg;
    return { ok: true, mergedFrames: c.totalFrames, seamDeg: c.seamDeg,
      note: 'Nối cứng ' + clips.length + ' phase bằng concatAnims — seam ' + c.seamDeg + '°; crossfade chưa áp (cần TIMELINE.crossfadeClips, ghi ở bước transitions của plan).' };
  }
  function stepRootMotion(run) {
    const sc = run.ctx.sc, plan = run.ctx.plan, anim = run.ctx.anim;
    if (!anim) return { ok: false, missing: ['chưa có clip để xử lý root motion'] };
    const K = clipset();
    const before = K && K.rootMotionOf ? K.rootMotionOf(sc, anim).travelXZMm : null;
    if (plan.params.rootMotion) {
      return { ok: true, mode: 'on', travelXZMmBefore: before, travelXZMmAfter: before,
        note: 'Root motion BẬT — giữ nguyên đường đi của hông.' };
    }
    let out = null;
    if (K && K.applyRootMotionMode) out = K.applyRootMotionMode(sc, anim, false);
    if (!out || !out.ok) {
      // Fallback thủ công: khóa hông XZ về frame 0 (qua POSE).
      const P = poseMod(), S = sk();
      if (!P || !S) return { ok: false, missing: ['không khóa được root motion (thiếu CLIPSET12.applyRootMotionMode và POSE/SK)'] };
      const R = S.roles(sc);
      if (R.hips == null) return { ok: false, missing: ['thiếu hông'] };
      const tr = anim.tracks.get(R.hips);
      if (tr && tr.t) { const x0 = tr.t[0], z0 = tr.t[2]; for (let k = 0; k < anim.n; k++) { tr.t[k * 3] = x0; tr.t[k * 3 + 2] = z0; } }
      out = { ok: true, anim, mode: 'off', travelXZMm: 0 };
    }
    // applyRootMotionMode trả bản clone — thay clip đang làm việc bằng bản đã khóa.
    if (out.anim !== anim) {
      const idx = (sc.anims || []).indexOf(anim);
      if (idx >= 0) sc.anims[idx] = out.anim;
      run.ctx.anim = out.anim;
      for (const c of run.ctx.clips) if (c.anim === anim) c.anim = out.anim;
    }
    const after = K && K.rootMotionOf ? K.rootMotionOf(sc, run.ctx.anim).travelXZMm : 0;
    return { ok: true, mode: 'off', travelXZMmBefore: before, travelXZMmAfter: after,
      note: 'Root motion TẮT (in-place) — hông XZ khóa về frame 0.' };
  }
  function stepJointContact(run) {
    const sc = run.ctx.sc, anim = run.ctx.anim, P = poseMod();
    if (!P) return { ok: false, missing: ['thiếu module POSE (10) — không đo được ràng buộc khớp'] };
    const CZ = cascadeur();
    const violations = [];
    const step = Math.max(1, Math.floor(anim.n / 12));
    for (let k = 0; k < anim.n; k += step) {
      const p = P.sample(sc, anim, k);
      // Giới hạn gập 3 điểm thật (98 validateJointLimits): khuỷu/gối + nghiêng thân.
      if (CZ && CZ.validateJointLimits) {
        try {
          const lim = CZ.validateJointLimits(sc, p);
          for (const v of (lim.violations || [])) {
            violations.push({ frame: k, joint: v.joint, flexDeg: v.flexDeg, limitFlexDeg: v.limitFlexDeg, detail: v.detail });
          }
        } catch (e) {}
      }
      // Góc Euler cực đoan (>170°) — gần gimbal / xoay quá đà.
      for (const j of sc.joints) {
        const e = P.localEuler(p, j);
        for (let c = 0; c < 3; c++) {
          if (Math.abs(e[c]) > 170) violations.push({ frame: k, joint: 'joint#' + j, angle: +e[c].toFixed(1), detail: 'góc Euler cực đoan >170°' });
        }
      }
    }
    let slide = null;
    const A = aigen();
    if (A && A.measureSlide) { const ms = A.measureSlide(sc, anim); if (ms.ok) slide = ms.maxMm; }
    // Chỉ FAIL khi vi phạm gập vượt giới hạn >20° (vi phạm nặng); còn lại ghi
    // cảnh báo để bước QA (17) + hiện lỗi (18) trình bày.
    const gross = violations.filter(v => v.flexDeg != null && v.flexDeg > v.limitFlexDeg + 20);
    if (gross.length) return { ok: false, missing: gross.slice(0, 5).map(v => 'frame ' + v.frame + ' khớp ' + v.joint + ' gập ' + v.flexDeg + '° vượt giới hạn ' + v.limitFlexDeg + '° >20°'), violations, slideMm: slide };
    return { ok: true, sampledFrames: Math.ceil(anim.n / step), violations: violations.length,
      violationDetail: violations.slice(0, 5), slideMm: slide,
      note: violations.length ? violations.length + ' vi phạm nhẹ (ghi cảnh báo, xem bước 18)' : 'Không vi phạm giới hạn khớp; trượt chân tối đa ' + (slide == null ? '—' : slide + ' mm') + '.' };
  }
  function stepSmoothing(run) {
    const A = aigen();
    if (!A || !A.cleanup) return { ok: false, missing: ['thiếu AIGEN.cleanup (113) — không làm mượt được'] };
    const r = A.cleanup(run.ctx.sc, run.ctx.anim, {});
    if (!r.ok) return { ok: false, missing: r.missing || ['cleanup lỗi'] };
    return { ok: true, spikesRemoved: r.spikesRemoved, maxChangeDeg: r.maxChangeDeg, meanChangeDeg: r.meanChangeDeg };
  }
  function stepPhysics(run) {
    const A = aigen();
    if (!A || !A.physicsCorrect) return { ok: false, missing: ['thiếu AIGEN.physicsCorrect (113) — không kiểm physics được'] };
    const r = A.physicsCorrect(run.ctx.sc, run.ctx.anim, {});
    if (!r.ok) return { ok: false, missing: r.missing || ['physics lỗi'] };
    return { ok: true, maxPenBeforeMm: r.maxPenBeforeMm, maxPenAfterMm: r.maxPenAfterMm,
      minZmpBeforeMm: r.minZmpBeforeMm, minZmpAfterMm: r.minZmpAfterMm, correctedFrames: r.correctedFrames };
  }
  function stepPreview(run, opts) {
    if (typeof opts.preview === 'function') {
      try {
        const r = opts.preview(run.ctx.anim, run.ctx.plan);
        return { ok: true, preview: r || 'đã phát clip trong viewport' };
      } catch (e) { return { ok: false, missing: ['preview lỗi: ' + e.message] }; }
    }
    return { ok: true, skipped: true, reason: 'không có viewport trong Node — preview cần trình duyệt (hàm opts.preview)' };
  }
  function stepQA(run) {
    const sc = run.ctx.sc, anim = run.ctx.anim;
    const m = measureClipMetrics(sc, anim);
    const fails = [], warns = [];
    if (m.maxPopDeg != null && m.maxPopDeg > 60) fails.push('pop ' + m.maxPopDeg + '°/frame > 60°');
    else if (m.maxPopDeg != null && m.maxPopDeg > 25) warns.push('pop ' + m.maxPopDeg + '°/frame > 25° (warn)');
    if (m.soleMinMm != null && m.soleMinMm < -5) fails.push('chìm sàn ' + m.soleMinMm + ' mm < −5 mm');
    else if (m.soleMinMm != null && m.soleMinMm < -1) warns.push('chìm sàn ' + m.soleMinMm + ' mm (warn < −1 mm)');
    if (m.slideMm != null && m.slideMm > 20) warns.push('trượt chân ' + m.slideMm + ' mm > 20 mm (warn)');
    if (m.loopErr && !m.loopErr.ok) fails.push('loop ' + m.loopErr.worstDeg + '°/' + m.loopErr.hipsMm + ' mm vượt 2°/10 mm');
    run.ctx.qa = { metrics: m, fails, warns };
    return { ok: true, metrics: m, fails, warns,
      note: fails.length ? 'QA FAIL ' + fails.length + ' mục — xem bước 18' : (warns.length ? 'QA PASS với ' + warns.length + ' cảnh báo' : 'QA PASS') };
  }
  function stepShowErrors(run) {
    const errors = [];
    for (const s of run.steps) {
      if (s.status === 'failed' && s.error) errors.push({ step: s.id, error: s.error });
    }
    const qa = run.ctx.qa;
    if (qa) {
      for (const f of qa.fails) errors.push({ step: 'qa', error: f, severity: 'FAIL' });
      for (const w of qa.warns) errors.push({ step: 'qa', error: w, severity: 'WARN' });
    }
    run.ctx.errors = errors;
    return { ok: true, count: errors.length, errors,
      note: errors.length ? errors.length + ' lỗi/cảnh báo — cần phê duyệt sửa ở bước 19 (hoặc chấp nhận kèm cảnh báo)' : 'Không có lỗi.' };
  }
  function stepRepair(run, opts) {
    const errors = run.ctx.errors || [];
    if (!errors.length) return { ok: true, skipped: true, reason: 'không có lỗi — không cần sửa' };
    if (!opts.repairApproved && !run.ctx.opts.repairApproved) {
      return { ok: true, skipped: true, reason: 'chưa phê duyệt sửa — giữ clip gốc kèm ' + errors.length + ' lỗi/cảnh báo (không tự sửa lén)' };
    }
    const A = aigen();
    if (!A) return { ok: false, missing: ['thiếu AIGEN — không sửa được'] };
    const before = measureClipMetrics(run.ctx.sc, run.ctx.anim);
    const repairs = [];
    if (A.removeFootSlide) {
      const rf = A.removeFootSlide(run.ctx.sc, run.ctx.anim, {});
      if (rf.ok) repairs.push('khử trượt chân: ' + rf.beforeMaxMm + ' → ' + rf.afterMaxMm + ' mm');
    }
    if (A.cleanup) {
      const cl = A.cleanup(run.ctx.sc, run.ctx.anim, {});
      if (cl.ok) repairs.push('cleanup: bỏ ' + cl.spikesRemoved + ' gai, đổi tối đa ' + cl.maxChangeDeg + '°');
    }
    const after = measureClipMetrics(run.ctx.sc, run.ctx.anim);
    return { ok: true, repairs, before: { maxPopDeg: before.maxPopDeg, slideMm: before.slideMm, soleMinMm: before.soleMinMm },
      after: { maxPopDeg: after.maxPopDeg, slideMm: after.slideMm, soleMinMm: after.soleMinMm },
      note: 'Đã sửa theo phê duyệt — số đo trước/sau ghi ở trên.' };
  }
  function stepFinalClip(run) {
    const sc = run.ctx.sc, plan = run.ctx.plan, anim = run.ctx.anim;
    if (!anim) return { ok: false, missing: ['chưa có clip cuối'] };
    anim.name = 'AIGENPLAN_' + plan.id.slice(5, 13) + '_' + plan.action;
    anim.meta = Object.assign({}, anim.meta, { procedural: true, source: 'procedural',
      planId: plan.id, planSchema: SCHEMA, via: GENERATOR, action: plan.action,
      phases: plan.phases.map(p => p.name) });
    if (!sc.anims) sc.anims = [];
    if (sc.anims.indexOf(anim) < 0) sc.anims.push(anim);
    const m = measureClipMetrics(sc, anim);
    run.result = { clipName: anim.name, frames: anim.n, fps: anim.fps, tracks: anim.tracks.size,
      durationS: +((anim.n - 1) / anim.fps).toFixed(2), metrics: m,
      exportRecord: { status: 'ready', formats: ['glb', 'fbx', 'bvh'],
        note: 'Clip sẵn sàng xuất qua EXPORTX (109) — bước này chỉ ghi hồ sơ, chưa ghi file.' },
      via: 'procedural', planId: plan.id };
    return { ok: true, clipName: anim.name, frames: anim.n, fps: anim.fps, tracks: anim.tracks.size };
  }
  const STEP_RUNNERS = {
    load_character: stepLoadCharacter, analyze_skeleton: stepAnalyzeSkeleton,
    validate_rig: stepValidateRig, select_type: stepSelectType, prompt: stepPrompt,
    analyze_prompt: stepAnalyzePrompt, motion_plan: stepMotionPlan, validate_plan: stepValidatePlan,
    key_poses: stepKeyPoses, motion: stepMotion, inbetween: stepInbetween,
    root_motion: stepRootMotion, joint_contact_constraint: stepJointContact,
    smoothing: stepSmoothing, physics: stepPhysics, preview: stepPreview, qa: stepQA,
    show_errors: stepShowErrors, repair_approved: stepRepair, final_clip: stepFinalClip,
  };

  // Đo số đo thật trên 1 clip (dùng cho QA + history so sánh).
  function measureClipMetrics(sc, anim) {
    const m = { frames: anim.n, fps: anim.fps, tracks: anim.tracks.size,
      durationS: +((anim.n - 1) / anim.fps).toFixed(2), maxPopDeg: null, popFrame: null,
      slideMm: null, soleMinMm: null, loopErr: null };
    const P = poseMod(), S = sk();
    if (P && S) {
      let maxPop = 0, popFrame = 0;
      for (let k = 1; k < anim.n; k++) {
        const a = P.sample(sc, anim, k - 1), b = P.sample(sc, anim, k);
        for (const j of sc.joints) {
          const ea = P.localEuler(a, j), eb = P.localEuler(b, j);
          for (let c = 0; c < 3; c++) {
            const d = Math.abs(((eb[c] - ea[c] + 180) % 360 + 360) % 360 - 180);
            if (d > maxPop) { maxPop = d; popFrame = k; }
          }
        }
      }
      m.maxPopDeg = +maxPop.toFixed(2); m.popFrame = popFrame;
    }
    const A = aigen();
    if (A && A.measureSlide) { const ms = A.measureSlide(sc, anim); if (ms.ok) m.slideMm = ms.maxMm; }
    const K = clipset();
    if (K && K.soleMinMax) { try { const sm = K.soleMinMax(sc, anim); m.soleMinMm = sm.minSoleMm; } catch (e) {} }
    if (hasTIMELINE() && TIMELINE.loopError) {
      try { const le = TIMELINE.loopError(sc, anim); if (le) m.loopErr = { worstDeg: +le.worstDeg.toFixed(2), hipsMm: le.hipsMm, ok: !!le.ok }; } catch (e) {}
    }
    return m;
  }

  // Chạy 1 bước (dùng chung cho runWorkflow / retryStep / resumeRun).
  function runOneStep(run, opts, idx) {
    const def = STEP_DEFS[idx];
    const rec = run.steps[idx];
    rec.status = 'running';
    run.currentStep = idx;
    emitProgress(run, opts, idx);
    const t0 = now();
    let out;
    try { out = STEP_RUNNERS[def.id](run, opts); } catch (e) {
      out = { ok: false, missing: ['bước ' + def.id + ' ném lỗi: ' + e.message] };
    }
    rec.ms = now() - t0;
    learnEta(def.id, rec.ms);
    if (out && out.ok === false) {
      rec.status = 'failed';
      rec.error = (out.missing || ['lỗi không rõ']).join('; ');
      rec.result = out;
      run.failedStep = idx;
      return out;
    }
    rec.status = (out && out.skipped) ? 'skipped' : 'done';
    rec.result = out;
    return out;
  }
  // Vòng chạy chính (async — nhường tick giữa các bước để CANCEL xen vào được).
  async function runLoop(run, opts, fromIdx) {
    run.status = 'running';
    if (!run.startedAt) run.startedAt = now();
    for (let i = fromIdx; i < STEP_DEFS.length; i++) {
      if (run.cancelRequested) {
        for (let j = i; j < STEP_DEFS.length; j++) {
          if (run.steps[j].status === 'pending' || run.steps[j].status === 'running') {
            run.steps[j].status = 'skipped';
            run.steps[j].error = 'cancelled — không chạy tiếp';
          }
        }
        run.status = 'cancelled';
        emitProgress(run, opts, i);
        return finishRun(run, opts, 'cancelled');
      }
      await tick();
      if (run.cancelRequested) {
        for (let j = i; j < STEP_DEFS.length; j++) {
          if (run.steps[j].status === 'pending' || run.steps[j].status === 'running') {
            run.steps[j].status = 'skipped';
            run.steps[j].error = 'cancelled — không chạy tiếp';
          }
        }
        run.status = 'cancelled';
        emitProgress(run, opts, i);
        return finishRun(run, opts, 'cancelled');
      }
      const out = runOneStep(run, opts, i);
      emitProgress(run, opts, i);
      if (out && out.ok === false) {
        run.status = 'failed';
        return finishRun(run, opts, 'failed');
      }
    }
    run.status = 'done';
    return finishRun(run, opts, 'done');
  }
  // Chạy workflow 20 bước từ plan (object) hoặc prompt (string → createPlan).
  function runWorkflow(planOrPrompt, opts) {
    opts = opts || {};
    let plan = null, preErr = null;
    if (typeof planOrPrompt === 'string') {
      const cp = createPlan(planOrPrompt, opts.planOpts || {});
      if (!cp.ok) preErr = cp;
      else plan = cp.plan;
    } else if (planOrPrompt && planOrPrompt.schema === SCHEMA) {
      plan = planOrPrompt;
    } else {
      preErr = { ok: false, missing: ['runWorkflow cần plan (schema ' + SCHEMA + ') hoặc prompt string'] };
    }
    if (preErr) {
      const run = createRun({ id: uid('plan'), prompt: String(planOrPrompt), action: '?', phases: [], keyPoses: [], timing: { totalFrames: 0 } }, opts);
      run.status = 'failed';
      run.steps[6].status = 'failed';
      run.steps[6].error = (preErr.missing || preErr.errors || ['lỗi']).join('; ');
      run.failedStep = 6;
      const entry = finishRun(run, opts, 'failed');
      return Promise.resolve(entry);
    }
    const run = createRun(plan, opts);
    run.ctx.opts = Object.assign(run.ctx.opts, opts);
    run._promise = runLoop(run, opts, 0);
    return run._promise.then(() => run);
  }
  // Hủy thật: cờ cancelRequested — vòng chạy dừng trước bước kế, không chạy tiếp.
  function cancelRun(runId, reason) {
    const run = RUNS[runId];
    if (!run) return { ok: false, missing: ['không có run "' + runId + '"'] };
    if (run.status === 'done' || run.status === 'failed' || run.status === 'cancelled') {
      return { ok: false, missing: ['run đã kết thúc (' + run.status + ') — không hủy được'] };
    }
    run.cancelRequested = true;
    run.cancelReason = reason || 'user cancel';
    return { ok: true, runId, status: 'cancelling', note: 'Đã yêu cầu hủy — pipeline dừng trước bước kế tiếp, các bước sau không chạy.' };
  }
  // Chạy lại 1 bước lỗi (giữ nguyên ctx để sửa rồi thử lại).
  // optsOverride: ghi đè opts của run (vd truyền lại sc sau khi sửa nguyên nhân lỗi).
  function retryStep(runId, stepIndex, optsOverride) {
    const run = RUNS[runId];
    if (!run) return { ok: false, missing: ['không có run "' + runId + '"'] };
    if (stepIndex < 0 || stepIndex >= STEP_DEFS.length) return { ok: false, missing: ['stepIndex ngoài khoảng 0–19'] };
    const rec = run.steps[stepIndex];
    if (rec.status !== 'failed') return { ok: false, missing: ['bước ' + stepIndex + ' (' + STEP_DEFS[stepIndex].id + ') không ở trạng thái lỗi (đang ' + rec.status + ') — chỉ retry bước lỗi'] };
    if (optsOverride) run.ctx.opts = Object.assign(run.ctx.opts || {}, optsOverride);
    const opts = run.ctx.opts || {};
    const out = runOneStep(run, opts, stepIndex);
    if (out && out.ok === false) return { ok: false, stepIndex, error: rec.error, missing: [rec.error] };
    if (run.status === 'failed' && run.failedStep === stepIndex) {
      run.status = 'ready';
      run.failedStep = -1;
    }
    return { ok: true, stepIndex, stepId: STEP_DEFS[stepIndex].id, result: out, runStatus: run.status,
      note: 'Bước đã chạy lại OK — gọi resumeRun() để chạy tiếp các bước sau.' };
  }
  // Chạy tiếp từ bước đầu tiên chưa xong (sau khi retry bước lỗi thành công).
  function resumeRun(runId, opts) {
    const run = RUNS[runId];
    if (!run) return Promise.resolve({ ok: false, missing: ['không có run "' + runId + '"'] });
    if (run.status !== 'failed' && run.status !== 'ready') {
      return Promise.resolve({ ok: false, missing: ['run đang "' + run.status + '" — chỉ resume run failed/ready'] });
    }
    if (run.cancelRequested) return Promise.resolve({ ok: false, missing: ['run đã bị hủy — không resume được'] });
    let from = STEP_DEFS.length;
    for (let i = 0; i < STEP_DEFS.length; i++) {
      if (run.steps[i].status === 'pending' || run.steps[i].status === 'failed') { from = i; break; }
    }
    if (from >= STEP_DEFS.length) return Promise.resolve({ ok: false, missing: ['mọi bước đã xong — không còn gì để resume'] });
    const merged = Object.assign({}, run.ctx.opts || {}, opts || {});
    run.ctx.opts = merged;
    run.status = 'running';
    run._promise = runLoop(run, merged, from);
    return run._promise.then(() => run);
  }
  function getRun(runId) { return RUNS[runId] || null; }
  function listRuns() {
    return Object.keys(RUNS).map(id => ({ id, planId: RUNS[id].planId, status: RUNS[id].status,
      progress: RUNS[id].progress, currentStep: RUNS[id].currentStep, elapsedMs: RUNS[id].elapsedMs }));
  }

  /* ===================================================================================
     (4) TASK QUEUE + HISTORY
     =================================================================================== */
  const QUEUE = { jobs: [], running: false, current: null };
  function enqueueJob(planOrPrompt, opts) {
    opts = opts || {};
    const job = { id: uid('job'), planOrPrompt, opts, status: 'queued', createdAt: new Date().toISOString(),
      runId: null, error: null };
    QUEUE.jobs.push(job);
    if (!QUEUE.running) processQueue();
    return { ok: true, jobId: job.id, position: QUEUE.jobs.filter(j => j.status === 'queued').length };
  }
  async function processQueue() {
    if (QUEUE.running) return;
    QUEUE.running = true;
    while (QUEUE.jobs.some(j => j.status === 'queued')) {
      const job = QUEUE.jobs.filter(j => j.status === 'queued')[0];
      if (!job) break;
      job.status = 'running';
      QUEUE.current = job.id;
      try {
        const run = await runWorkflow(job.planOrPrompt, job.opts);
        job.runId = run.id;
        job.status = run.status === 'done' ? 'done' : run.status;
        job.error = run.status === 'done' ? null : 'run ' + run.status + ' ở bước ' + run.failedStep;
      } catch (e) {
        job.status = 'failed';
        job.error = e.message;
      }
      QUEUE.current = null;
    }
    QUEUE.running = false;
  }
  function queueStatus() {
    return { running: QUEUE.running, current: QUEUE.current,
      queued: QUEUE.jobs.filter(j => j.status === 'queued').length,
      done: QUEUE.jobs.filter(j => j.status === 'done').length,
      failed: QUEUE.jobs.filter(j => j.status === 'failed' || j.status === 'cancelled').length,
      jobs: QUEUE.jobs.map(j => ({ id: j.id, status: j.status, runId: j.runId, error: j.error })) };
  }
  function cancelJob(jobId) {
    const job = QUEUE.jobs.filter(j => j.id === jobId)[0];
    if (!job) return { ok: false, missing: ['không có job "' + jobId + '"'] };
    if (job.status === 'queued') { job.status = 'cancelled'; return { ok: true, jobId, status: 'cancelled' }; }
    if (job.status === 'running' && job.runId) return cancelRun(job.runId, 'cancel job ' + jobId);
    return { ok: false, missing: ['job đang "' + job.status + '" — không hủy được'] };
  }
  function listHistory() {
    return HISTORY.map(h => ({ id: h.id, planId: h.planId, prompt: h.prompt, action: h.action,
      version: h.version, status: h.status, elapsedMs: h.elapsedMs, progress: h.progress,
      failedStep: h.failedStep, result: h.result ? { clipName: h.result.clipName, frames: h.result.frames,
        fps: h.result.fps, metrics: h.result.metrics } : null }));
  }
  function getHistory(id) {
    const h = HISTORY.filter(x => x.id === id)[0];
    return h || null;
  }
  // So sánh 2 lần generate trong history bằng số đo (trước/sau).
  function compareRuns(idA, idB) {
    const a = getHistory(idA), b = getHistory(idB);
    if (!a || !b) return { ok: false, missing: ['thiếu 1 trong 2 history entry'] };
    const pc = comparePlans(a.planSnapshot, b.planSnapshot);
    const m = {};
    const ma = a.result && a.result.metrics, mb = b.result && b.result.metrics;
    if (ma && mb) {
      m.framesDiff = mb.frames - ma.frames;
      m.maxPopDiffDeg = +(((mb.maxPopDeg == null ? 0 : mb.maxPopDeg) - (ma.maxPopDeg == null ? 0 : ma.maxPopDeg)).toFixed(2));
      m.slideDiffMm = +(((mb.slideMm == null ? 0 : mb.slideMm) - (ma.slideMm == null ? 0 : ma.slideMm)).toFixed(1));
      m.soleDiffMm = (ma.soleMinMm != null && mb.soleMinMm != null) ? +((mb.soleMinMm - ma.soleMinMm).toFixed(1)) : null;
      m.elapsedDiffMs = b.elapsedMs - a.elapsedMs;
    }
    return { ok: true, a: { id: a.id, version: a.version, status: a.status }, b: { id: b.id, version: b.version, status: b.status },
      planDiff: pc.ok ? pc.metrics : null, planSummary: pc.ok ? pc.summary : null, metricsDiff: m };
  }
  function exportHistory() { return JSON.stringify(HISTORY); }
  function importHistory(json) {
    let arr = null;
    try { arr = JSON.parse(json); } catch (e) { return { ok: false, missing: ['JSON history lỗi: ' + e.message] }; }
    if (!Array.isArray(arr)) return { ok: false, missing: ['history phải là mảng'] };
    let added = 0;
    for (const h of arr) {
      if (h && h.id && !HISTORY.some(x => x.id === h.id)) { HISTORY.push(h); added++; }
    }
    return { ok: true, added, total: HISTORY.length };
  }

  /* ---------------- tự kiểm (không chạy workflow đầy đủ — harness riêng làm) ---------------- */
  function selfCheck(sc, o) {
    o = o || {};
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const rowInfo = (name, value, detail) => checks.push({ name, st: 'INFO', value: String(value), detail: detail || '' });
    try {
      row('0 · Schema plan đã chốt = aigen-plan/1', SCHEMA === 'aigen-plan/1', SCHEMA);
      row('0 · Workflow đủ 20 bước', STEP_DEFS.length === 20, STEP_DEFS.length + ' bước: ' + STEP_DEFS.map(s => s.id).join(','));
      const cp1 = createPlan('đứng thở cầm kiếm', {});
      row('1 · createPlan "đứng thở cầm kiếm" → idle + weapon sword, validate OK',
        cp1.ok && cp1.plan.action === 'idle' && cp1.plan.params.weapon === 'sword',
        cp1.ok ? ('action=' + cp1.plan.action + ' weapon=' + cp1.plan.params.weapon + ' frames=' + cp1.plan.timing.totalFrames + ' phases=' + cp1.plan.phases.length + ' keyPoses=' + cp1.plan.keyPoses.length) : (cp1.missing || []).join('; '));
      const cp2 = createPlan('chạy-nhảy-chém', {});
      row('1 · createPlan "chạy-nhảy-chém" → composite 3 action, 7 phase (run cycle + jump 3 + sword 3)',
        cp2.ok && cp2.plan.action === 'composite' && cp2.plan.phases.length === 7,
        cp2.ok ? ('phases=' + cp2.plan.phases.map(p => p.action + ':' + p.startFrame + '–' + p.endFrame).join(' ') + ' frames=' + cp2.plan.timing.totalFrames) : (cp2.missing || []).join('; '));
      if (cp1.ok) {
        const v = validatePlan(cp1.plan);
        row('1 · validatePlan(plan idle) OK, 0 lỗi', v.ok && v.errors.length === 0, v.checks.filter(c => c.st === 'PASS').length + '/' + v.checks.length + ' check PASS');
        const bad = clone(cp1.plan);
        bad.params.fps = 999;
        const vb = validatePlan(bad);
        row('1 · validatePlan bắt lỗi fps=999', !vb.ok && vb.errors.length > 0, vb.errors[0] || '');
        const bad2 = clone(cp1.plan);
        bad2.source = 'ai-model';
        const vb2 = validatePlan(bad2);
        row('1 · validatePlan bắt lỗi source khác procedural', !vb2.ok, vb2.errors[0] || '');
        const bad3 = clone(cp1.plan);
        bad3.keyPoses[0].joints.upperarm_L = [0, 0, NaN];
        const vb3 = validatePlan(bad3);
        row('1 · validatePlan bắt lỗi góc NaN', !vb3.ok, vb3.errors[0] || '');
        if (cp2.ok) {
          const cmp = comparePlans(cp1.plan, cp2.plan);
          row('2 · comparePlans(idle, composite) trả số đo thật (frames/khớp/root khác 0)',
            cmp.ok && cmp.metrics.framesDiff !== 0 && cmp.metrics.maxJointDiffDeg > 0,
            cmp.summary);
          const rt = planFromJSON(planToJSON(cp1.plan));
          row('2 · plan JSON round-trip giữ nguyên plan', rt.ok && rt.plan.id === cp1.plan.id, rt.ok ? 'id=' + rt.plan.id : (rt.missing || []).join('; '));
        } else rowInfo('2 · comparePlans', 'bỏ qua — cp2 lỗi', '');
      } else rowInfo('1 · validatePlan/comparePlans', 'bỏ qua — cp1 lỗi', '');
      const models = listModels();
      row('3 · Registry: 6 adapter AI + 1 procedural-local; 0 AI connected',
        models.filter(m => m.kind === 'ai').length === 6 && connectedCount() === 0 && models.filter(m => m.kind === 'local').length === 1,
        models.length + ' model · AI: ' + models.filter(m => m.kind === 'ai').length + ' · connected: ' + connectedCount() + ' · local: ' + models.filter(m => m.kind === 'local' && m.status === 'available').length + ' available');
      const sel = selectModel('motion_gen');
      row('3 · selectModel(motion_gen) chỉ đổi cấu hình, vẫn not_connected',
        sel.ok && activeModel().id === 'motion_gen' && statusOfModel('motion_gen').status !== 'connected',
        'active=' + activeModel().id + ' · status=' + statusOfModel('motion_gen').status);
      selectModel('procedural-local');
      const rq = requestModel('motion_gen', { prompt: 'test' });
      row('3 · requestModel(motion_gen) trả ok:false + fallback, KHÔNG giả vờ gọi',
        rq.ok === false && !!rq.fallback, (rq.error || '').slice(0, 60) + '…');
      const reg = registerModel({ id: 'fake_ai_x', label: 'Fake AI X', kind: 'ai' });
      row('3 · registerModel AI mới bị ép về not_connected (không đăng ký connected được)',
        reg.ok && statusOfModel('fake_ai_x').status === 'not_connected', 'status=' + statusOfModel('fake_ai_x').status);
      row('4 · Queue: enqueue + queueStatus chạy được (không cần chạy job thật ở selfCheck)',
        typeof enqueueJob === 'function' && queueStatus().queued >= 0, 'queued=' + queueStatus().queued);
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }

  const HOOK_SPEC = [
    '1. Nạp file: đội tích hợp thêm 2 entry vào NEW_MODULES trong build-carong.py sau entry 160 — { file: "src/241_aigen_plan.js", key: "AIGENPLAN", label: "Motion Plan + Model Registry + Orchestrator 20 bước (Đội 2)" } và { file: "src/242_ui_aigen_plan.js", key: null, label: "UI Motion Plan / Workflow / History / Model (Đội 2)" } — rồi chạy python3 build-carong.py; KHÔNG thêm thẻ <script> tĩnh (build-carong.py gỡ thẻ static 94+). KHÔNG sửa CaRong.html trong vòng này.',
    '2. Panel: 242_ui_aigen_plan.js tự gắn 4 khối #aigenplanbox + #aigenwfbox + #aigenhistbox + #aigenmodelbox vào #p-pose lúc khởi tạo (sau #aigenbox nếu có; fallback cuối #p-pose). Global: window.BVHAPP.AIGENPLAN.',
    '3. Workflow trong trình duyệt: UI gọi AIGENPLAN.runWorkflow(plan, { sc: S.target, preview: (anim) => { A.setAnim(anim); }, onProgress }) — preview phát clip như clip thường; cancel qua nút Hủy → AIGENPLAN.cancelRun(runId).',
    '4. Test Node: node tests/test-aigen-plan-node.js — selfCheck + workflow 20 bước thật trên walk_mixamo.glb (159 làm nguồn motion) + cancel giữa chừng + retry + history compare.',
    '5. Schema aigen-plan/1 đã chốt — đội khác (243+ image/style/match/combo/batch/physics) dùng AIGENPLAN.createPlan/validatePlan/comparePlans, KHÔNG tự định nghĩa schema plan khác. Muốn mở rộng schema phải bump lên aigen-plan/2 và giữ validatePlan đọc được cả 2 bản.',
    '6. AIGENPLAN không thu thập/không lưu API key. Khi nào có key thật, đội tích hợp nối key qua connector flow của Muse rồi mới đổi adapter status — KHÔNG sửa file này để bịa trạng thái "đã kết nối".',
  ];

  return { SCHEMA, VERSION, GENERATOR, STYLE_IDS, SPEED_IDS, WEAPON_IDS, EASING_IDS,
    CONTACT_TYPES, CONTACT_STATES, HAND_FORMS, CLIPSET_MAP, STEP_DEFS,
    createPlan, validatePlan, comparePlans, planToJSON, planFromJSON,
    listModels, statusOfModel, connectedCount, activeModel, registerModel, selectModel, requestModel,
    createRun, runWorkflow, cancelRun, retryStep, resumeRun, getRun, listRuns, measureClipMetrics,
    enqueueJob, queueStatus, cancelJob, processQueue,
    listHistory, getHistory, compareRuns, exportHistory, importHistory,
    selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AIGENPLAN = AIGENPLAN;
