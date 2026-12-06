"use strict";
/* ===================================================================================
   281_ai_core.js — AI CORE / COPILOT §2.1 + §2.2 (Đội 2 — vòng MASTER)
   Copilot đọc DỮ LIỆU THẬT của project đang mở rồi mới đề xuất / lập kế hoạch.
   KHÔNG gọi model AI nào (HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI), KHÔNG bịa
   dữ liệu project: mọi con số đều đo từ scene thật (sc.nodes/joints, anim,
   RIGCHECK/SK/POSE khi có); thiếu dữ liệu thì ghi 'chưa có dữ liệu' + missing[].
   Mọi output ghi via:'procedural', aiConnected:false.
   Logic thuần, KHÔNG chạm DOM — chạy được bằng Node (selfCheck kèm fixture
   skeleton 33 xương + 1 clip). Đăng ký window.BVHAPP.AICORE.
   Nối (chỉ gọi, không sửa code họ): 115 AI_ASSISTANT, 119 ANALYZER, 117 CORE,
   113 AIGEN + AIPROVIDER, 98 CASCADEUR, 129 QAREPAIR, 103 TIMELINE.
   Animation Director đầy đủ thuộc Đội 4 (287/288) — đây chỉ nối interface.
   =================================================================================== */
const AICORE = (() => {
  const VERSION = '281-aicore-1.0';
  const NO_DATA = 'chưa có dữ liệu';
  const r1 = v => Math.round(v * 10) / 10;
  const r2 = v => Math.round(v * 100) / 100;
  const isNum = v => typeof v === 'number' && isFinite(v);
  const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // Các module khai báo bằng const ở top-level KHÔNG gắn lên window/globalThis,
  // nên phải dùng typeof trực tiếp (mẫu 115_aiassistant.js), không dùng globalThis[n].
  const has = n => { try { return new Function('return typeof ' + n + ' !== "undefined" ? ' + n + ' : undefined')(); } catch (e) { return undefined; } };
  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

  /* ---------------- 1 · Đọc ngữ cảnh project thật ---------------- */
  // Chuẩn hoá nodes từ sc (nodes[] | bones[] | joints[] dạng chuỗi).
  function readNodes(sc) {
    if (!sc || typeof sc !== 'object') return { ok: false, nodes: [], missing: ['không có scene (sc null)'] };
    let raw = null;
    if (Array.isArray(sc.nodes) && sc.nodes.length) raw = sc.nodes;
    else if (Array.isArray(sc.bones) && sc.bones.length) raw = sc.bones;
    else if (Array.isArray(sc.joints) && sc.joints.length && typeof sc.joints[0] === 'string')
      raw = sc.joints.map(n => ({ name: n }));
    if (!raw) return { ok: false, nodes: [], missing: ['scene không có nodes[]/bones[]/joints[] để trích skeleton'] };
    const nodes = raw.map((n, i) => ({
      name: (n && n.name) || ('bone_' + i),
      parent: (n && n.parent !== undefined && n.parent !== null) ? n.parent : null,
      position: Array.isArray(n.position) ? n.position.slice(0, 3)
        : (Array.isArray(n.pos) ? n.pos.slice(0, 3) : null),
      index: i,
    }));
    return { ok: true, nodes, missing: [] };
  }

  function analyzeSkeleton(nodes) {
    const byName = {}, byIndex = {};
    nodes.forEach(n => { byName[n.name] = n; byIndex[n.index] = n; });
    const children = {};
    nodes.forEach(n => {
      const p = resolveParent(n, byName, byIndex);
      n.parentName = p ? p.name : null;
      n.parentIndex = p ? p.index : null;
      if (p) { (children[p.name] = children[p.name] || []).push(n.name); }
    });
    nodes.forEach(n => { n.children = children[n.name] || []; });
    // Độ sâu + gốc + mồ côi + trùng tên.
    const roots = nodes.filter(n => !n.parentName);
    const dupNames = [];
    const seen = {};
    nodes.forEach(n => { if (seen[n.name]) { if (dupNames.indexOf(n.name) < 0) dupNames.push(n.name); } seen[n.name] = 1; });
    const depthOf = n => { let d = 0, cur = n, guard = 0; while (cur && cur.parentName && byName[cur.parentName] && guard++ < 1000) { d++; cur = byName[cur.parentName]; } return d; };
    nodes.forEach(n => { n.depth = depthOf(n); });
    const maxDepth = nodes.length ? Math.max.apply(null, nodes.map(n => n.depth)) : 0;
    // Chiều dài xương = khoảng cách tới xương cha (mét → mm). Không có position thì null.
    let lenKnown = 0;
    nodes.forEach(n => {
      n.lengthMm = null;
      if (n.parentName && byName[n.parentName] && n.position && byName[n.parentName].position)
        n.lengthMm = r1(dist3(n.position, byName[n.parentName].position) * 1000);
      if (n.lengthMm != null) lenKnown++;
    });
    return { roots: roots.map(r => r.name), rootBone: roots.length ? roots[0].name : null,
      maxDepth, dupNames, lenKnown, byName };
  }
  function resolveParent(n, byName, byIndex) {
    if (n.parent == null) return null;
    if (typeof n.parent === 'string') return byName[n.parent] || null;
    if (typeof n.parent === 'number') return byIndex[n.parent] || null;
    if (typeof n.parent === 'object' && n.parent.name) return byName[n.parent.name] || null;
    return null;
  }

  function measureProportions(nodes, skel) {
    // Dùng SK.roles khi có (chuẩn app), không thì khớp tên.
    const SK = has('SK');
    let roles = {};
    try { if (SK && SK.roles) roles = SK.roles({ nodes: nodes, joints: nodes.map(n => n.name) }) || {}; } catch (e) { roles = {}; }
    const find = (...names) => {
      for (const nm of names) { const hit = roles[nm]; if (hit != null && skel.byName[hit]) return skel.byName[hit]; }
      for (const nm of names) { const hit = nodes.find(n => n.name === nm || n.name.toLowerCase() === nm.toLowerCase()); if (hit) return hit; }
      return null;
    };
    const pos = n => (n && n.position) ? n.position : null;
    const out = { source: SK ? 'SK.roles + position thật' : 'khớp tên + position thật', heightM: null,
      legMm: null, armMm: null, torsoMm: null, headMm: null, ratios: {}, missing: [] };
    const hips = find('hips'), head = find('head'), footL = find('foot_L', 'foot_l'), footR = find('foot_R', 'foot_r'),
      handL = find('hand_L', 'hand_l'), handR = find('hand_R', 'hand_r'),
      shoulderL = find('shoulder_L', 'shoulder_l'), shoulderR = find('shoulder_R', 'shoulder_r');
    const ys = nodes.map(n => n.position).filter(p => p).map(p => p[1]);
    if (ys.length >= 2) out.heightM = r2(Math.max.apply(null, ys) - Math.min.apply(null, ys));
    else out.missing.push('chiều cao: ' + NO_DATA + ' (node không có position)');
    if (pos(hips) && pos(footL)) out.legMm = r1(dist3(pos(hips), pos(footL)) * 1000);
    else out.missing.push('chiều dài chân: ' + NO_DATA);
    if (pos(shoulderL) && pos(handL)) out.armMm = r1(dist3(pos(shoulderL), pos(handL)) * 1000);
    else out.missing.push('chiều dài tay: ' + NO_DATA);
    if (pos(hips) && pos(head)) out.torsoMm = r1(dist3(pos(hips), pos(head)) * 1000);
    else out.missing.push('chiều dài thân: ' + NO_DATA);
    if (out.legMm && out.armMm) out.ratios.armOverLeg = r2(out.armMm / out.legMm);
    if (out.heightM && out.legMm) out.ratios.legOverHeight = r2(out.legMm / (out.heightM * 1000));
    if (out.heightM && out.torsoMm) out.ratios.torsoOverHeight = r2(out.torsoMm / (out.heightM * 1000));
    return out;
  }

  function readClips(sc, anim) {
    const list = [];
    const src = (sc && Array.isArray(sc.anims) && sc.anims.length) ? sc.anims : null;
    if (src) src.forEach(a => list.push(clipInfo(a)));
    return list;
  }
  function clipInfo(a) {
    if (!a || typeof a !== 'object') return { name: NO_DATA, frames: null, fps: null, durationS: null, keyframes: null };
    const frames = isNum(a.n) ? a.n : null;
    const fps = isNum(a.fps) ? a.fps : null;
    let keys = null;
    try {
      if (Array.isArray(a.keys)) keys = a.keys.length;
      else if (a.tracks && typeof a.tracks === 'object') keys = Object.keys(a.tracks).reduce((s, k) => s + (Array.isArray(a.tracks[k]) ? a.tracks[k].length : 0), 0);
      else if (isNum(a.keyCount)) keys = a.keyCount;
    } catch (e) { keys = null; }
    return { name: a.name || NO_DATA, frames, fps,
      durationS: (frames != null && fps) ? r2((frames - 1) / fps) : null, keyframes: keys,
      meta: a.meta ? { via: a.meta.via || null, loop: a.meta.loop != null ? !!a.meta.loop : null } : null };
  }

  function readErrors(sc, anim) {
    const errors = [];
    const RC = has('RIGCHECK');
    if (RC && typeof RC.report === 'function') {
      try {
        const rep = RC.report(sc);
        (rep.orphans || []).forEach(n => errors.push({ severity: 'error', code: 'orphan_bone', bone: n, detail: 'Xương mồ côi (không có cha trong hierarchy).', source: 'RIGCHECK.report' }));
        (rep.cycles || []).forEach(c => errors.push({ severity: 'error', code: 'cycle', detail: 'Vòng lặp cha-con: ' + JSON.stringify(c), source: 'RIGCHECK.report' }));
        if (rep.names && (rep.names.dup || []).length) errors.push({ severity: 'error', code: 'dup_name', detail: 'Trùng tên xương: ' + rep.names.dup.join(', '), source: 'RIGCHECK.report' });
        if (rep.skin && rep.skin.unweighted) errors.push({ severity: 'warning', code: 'unweighted', detail: rep.skin.unweighted + ' đỉnh chưa gắn da.', source: 'RIGCHECK.report' });
      } catch (e) { errors.push({ severity: 'info', code: 'rigcheck_failed', detail: 'RIGCHECK.report lỗi: ' + e.message, source: 'AICORE' }); }
    }
    // Kiểm tra lún sàn + cân bằng tư thế nghỉ khi có module đo thật.
    const POSE = has('POSE'), FL = has('FOOTLOCK'), RG = has('RIGIFY');
    if (sc && POSE && typeof POSE.fromRest === 'function') {
      try {
        const p = POSE.fromRest(sc);
        if (FL && typeof FL.measurePenetration === 'function') {
          const pen = FL.measurePenetration(sc, p);
          if (pen && pen.ok && isNum(pen.maxMm) && pen.maxMm < -5)
            errors.push({ severity: 'warning', code: 'foot_penetration', detail: 'Tư thế nghỉ lún sàn tối đa ' + pen.maxMm + ' mm (sàn y = ' + pen.floorYMm + ' mm).', source: 'FOOTLOCK.measurePenetration' });
        }
        if (RG && typeof RG.balanceFromPose === 'function') {
          const b = RG.balanceFromPose(p, sc, {});
          if (b && b.ok && b.zmpInside === false)
            errors.push({ severity: 'warning', code: 'balance_rest', detail: 'Tư thế nghỉ mất cân bằng: margin ZMP ' + b.zmpMarginMm + ' mm (ngoài biên hỗ trợ).', source: 'RIGIFY.balanceFromPose' });
        }
      } catch (e) { /* đo phụ lỗi thì bỏ qua, không bịa lỗi */ }
    }
    return errors;
  }

  function readIKFK(sc) {
    const out = { modulePresent: false, detail: NO_DATA, limbs: {} };
    const IK = has('IKFK') || has('IKFKBLEND');
    if (IK) { out.modulePresent = true; out.detail = 'Module IK/FK đã nạp (V9). Trạng thái IK/FK từng chi chỉ đọc được khi module phơi API trạng thái — hiện chưa có API đó nên ghi chưa có dữ liệu.'; }
    else out.detail = 'Module IK/FK chưa nạp trong trang này — không đọc được trạng thái IK/FK.';
    return out;
  }

  function readProjectContext(sc, anim, opts) {
    opts = opts || {};
    const missing = [];
    const rn = readNodes(sc);
    if (!rn.ok) missing.push.apply(missing, rn.missing);
    const nodes = rn.nodes;
    const skel = nodes.length ? analyzeSkeleton(nodes) : { roots: [], rootBone: null, maxDepth: 0, dupNames: [], lenKnown: 0, byName: {} };
    const props = nodes.length ? measureProportions(nodes, skel) : { source: NO_DATA, heightM: null, legMm: null, armMm: null, torsoMm: null, headMm: null, ratios: {}, missing: ['tỉ lệ cơ thể: ' + NO_DATA + ' (chưa có skeleton)'] };
    if (props.missing) missing.push.apply(missing, props.missing);
    if (skel.lenKnown === 0 && nodes.length) missing.push('chiều dài xương: ' + NO_DATA + ' (node không có position)');
    const clips = readClips(sc, anim);
    if (!clips.length) missing.push('danh sách clips: ' + NO_DATA + ' (sc.anims rỗng — chưa có clip nào)');
    const cur = clipInfo(anim);
    if (!anim || !anim.n) missing.push('animation đang sửa: ' + NO_DATA + ' (chưa mở clip nào)');
    const frame = isNum(opts.frame) ? opts.frame : null;
    const fps = cur.fps != null ? cur.fps : (isNum(opts.fps) ? opts.fps : null);
    const errors = readErrors(sc, anim);
    const ctx = {
      version: VERSION, via: 'procedural', aiConnected: false, model: 'NOT CONNECTED',
      note: 'Copilot local — đọc dữ liệu project thật, không gọi model AI.',
      project: { characterName: (sc && sc.name) || NO_DATA,
        boneCount: nodes.length, nodeCount: nodes.length,
        meshCount: (sc && Array.isArray(sc.meshes)) ? sc.meshes.length : null,
        heightM: props.heightM, rootBone: skel.rootBone, roots: skel.roots,
        maxDepth: skel.maxDepth, dupNames: skel.dupNames, boneLengthsKnown: skel.lenKnown },
      bones: nodes.map(n => ({ name: n.name, parent: n.parentName, depth: n.depth, lengthMm: n.lengthMm, children: n.children })),
      proportions: props,
      ikfk: readIKFK(sc),
      clips, current: { name: cur.name, frames: cur.frames, fps, durationS: cur.durationS,
        keyframes: cur.keyframes, frame, timeline: frame != null ? { frame, fps } : null },
      errors, missing,
      engines: { assistant: !!has('AI_ASSISTANT'), analyzer: !!has('ANALYZER'), core: !!has('CORE'),
        aigen: !!has('AIGEN'), cascadeur: !!has('CASCADEUR'), repair: !!has('QAREPAIR'), timeline: !!has('TIMELINE'),
        rigcheck: !!has('RIGCHECK'), pose: !!has('POSE'), director: false /* 287/288 Đội 4 chưa có */ },
    };
    return ctx;
  }

  /* ---------------- 2 · Đề xuất sửa (chỉ từ lỗi đo thật) ---------------- */
  function suggestFixes(ctx) {
    if (!ctx || typeof ctx !== 'object') return { ok: false, suggestions: [], error: 'Thiếu context — gọi readProjectContext trước.' };
    const s = [];
    const push = (severity, code, issue, fix, engine, appliesTo) =>
      s.push({ severity, code, issue, fix, engine: engine || null, appliesTo: appliesTo || null, via: 'procedural' });
    (ctx.errors || []).forEach(e => {
      if (e.code === 'orphan_bone') push('error', 'orphan_bone', 'Xương mồ côi: ' + e.bone + '.', 'Gắn ' + e.bone + ' vào cha đúng trong Hierarchy (Rigging) rồi chạy lại RIGCHECK.report để xác nhận 0 mồ côi.', 'RIGCHECK', e.bone);
      else if (e.code === 'dup_name') push('error', 'dup_name', e.detail, 'Đổi tên các xương trùng (mỗi xương 1 tên duy nhất) rồi chạy lại kiểm tra.', 'RIGCHECK', null);
      else if (e.code === 'cycle') push('error', 'cycle', e.detail, 'Phá vòng lặp cha-con trong Hierarchy — 1 xương không được là tổ tiên của chính nó.', 'RIGCHECK', null);
      else if (e.code === 'foot_penetration') push('warning', 'foot_penetration', e.detail, 'Dùng QA Auto Repair (129) mục Floor/Ground hoặc FOOTLOCK để nâng bàn chân về sàn y = 0, rồi retest.', 'QAREPAIR', 'tư thế nghỉ');
      else if (e.code === 'balance_rest') push('warning', 'balance_rest', e.detail, 'Lệnh AI Assistant "Fix the character\'s balance" (115) dời hông về trong biên hỗ trợ, đo thử trước khi ghi.', 'AI_ASSISTANT', 'tư thế nghỉ');
      else if (e.code === 'unweighted') push('warning', 'unweighted', e.detail, 'Weight Paint lại các đỉnh chưa gắn da (AccuRIG 96) rồi chạy lại RIGCHECK.', 'ACCURIG', null);
    });
    const missingRoles = [];
    if (ctx.project && ctx.project.boneCount) {
      const names = (ctx.bones || []).map(b => b.name.toLowerCase());
      ['hips', 'spine', 'chest', 'neck', 'head'].forEach(r => { if (names.indexOf(r) < 0) missingRoles.push(r); });
      if (missingRoles.length) push('warning', 'missing_roles', 'Thiếu vai trò xương: ' + missingRoles.join(', ') + ' (trong ' + ctx.project.boneCount + ' xương).',
        'Kiểm lại tên xương theo chuẩn Mixamo (Hips/Spine/Chest/Neck/Head) hoặc dùng AccuRIG 96 map lại vai trò.', 'ACCURIG', null);
    }
    if (ctx.project && ctx.project.dupNames && ctx.project.dupNames.length)
      push('error', 'dup_name', 'Trùng tên xương: ' + ctx.project.dupNames.join(', ') + '.', 'Đổi tên xương trùng.', 'RIGCHECK', null);
    if ((ctx.clips || []).length > 1) {
      const fpsSet = {};
      ctx.clips.forEach(c => { if (c.fps != null) fpsSet[c.fps] = 1; });
      if (Object.keys(fpsSet).length > 1)
        push('info', 'fps_mismatch', 'Các clip không cùng FPS: ' + Object.keys(fpsSet).join(', ') + ' fps.',
          'Chuẩn hoá FPS khi xuất (fix T17 ở 173/174 + 05_fbx.js — chưa nối loader vòng này, xem AUDIT §5).', null, null);
    }
    return { ok: true, via: 'procedural', aiConnected: false, count: s.length,
      suggestions: s, note: s.length ? 'Đề xuất suy ra từ số đo thật trong context — không có lỗi đo được thì danh sách rỗng.' : 'Không đo được lỗi nào từ dữ liệu hiện có — chưa có đề xuất. (Không có nghĩa là project hoàn hảo, chỉ là chưa đo ra lỗi.)' };
  }

  /* ---------------- 3 · Kế hoạch animation theo mục tiêu ---------------- */
  const GOALS = [
    { id: 'idle', re: /idle|dung tho|dung yen|breath|tho/, label: 'Idle — đứng thở' },
    { id: 'walk', re: /walk|di bo|di\b/, label: 'Walk — đi bộ' },
    { id: 'run', re: /run|chay/, label: 'Run — chạy' },
    { id: 'jump', re: /jump|nhay/, label: 'Jump — nhảy' },
    { id: 'attack', re: /attack|sword|kiem|chem|danh|combat/, label: 'Attack — tấn công / chém kiếm' },
    { id: 'balance', re: /balance|can bang|thang bang/, label: 'Sửa cân bằng' },
    { id: 'fix', re: /fix|sua|repair|khac phuc|chan truot|foot slid/, label: 'Sửa lỗi chuyển động' },
  ];
  function planAnimation(ctx, goalText) {
    if (!ctx || typeof ctx !== 'object') return { ok: false, error: 'Thiếu context — gọi readProjectContext trước.' };
    const g = norm(goalText || '');
    const hit = GOALS.find(x => x.re.test(g));
    if (!hit) return { ok: false, goal: goalText || '', error: 'Chưa hiểu mục tiêu. Mục tiêu làm được: ' + GOALS.map(x => x.label).join(' · ') + '.',
      supportedGoals: GOALS.map(x => x.label) };
    const p = ctx.project, c = ctx.current;
    const fps = c.fps || 30, frames = c.frames || 0;
    const steps = [];
    const bone = name => ((ctx.bones || []).some(b => b.name === name)) ? name : null;
    const hips = bone('Hips') || p.rootBone || NO_DATA;
    const head = bone('Head') || NO_DATA;
    if (hit.id === 'idle') steps.push(
      { n: 1, action: 'Tạo clip Idle procedural ' + Math.round(fps) + 'f @' + fps + 'fps bằng AIGEN.generate("idle") — hông ' + hips + ' thở lên/xuống, tay buông tự nhiên.', engine: 'AIGEN (113)' },
      { n: 2, action: 'Kiểm loop: đầu = cuối (TIMELINE.makeLoop) để Idle lặp không giật.', engine: 'TIMELINE (103)' },
      { n: 3, action: 'Kiểm cân bằng tư thế nghỉ bằng RIGIFY.balanceFromPose (margin ZMP ≥ 10 mm).', engine: 'RIGIFY' });
    else if (hit.id === 'walk' || hit.id === 'run') steps.push(
      { n: 1, action: 'Sinh clip ' + hit.label + ' procedural từ AIGEN (bảng tư thế ' + hit.id + ') @' + fps + 'fps, ' + (hit.id === 'run' ? 'tốc độ nhanh, có phase bay' : '2 bước/chu kỳ, chân chạm đất xen kẽ') + '.', engine: 'AIGEN (113)' },
      { n: 2, action: 'Khử trượt chân: AI Assistant "Remove foot sliding" (FOOTLOCK) trên clip vừa sinh.', engine: 'AI_ASSISTANT (115)' },
      { n: 3, action: 'Kiểm lún sàn (FOOTLOCK.measurePenetration) + loop kín (TIMELINE.makeLoop).', engine: 'FOOTLOCK + TIMELINE' });
    else if (hit.id === 'jump') steps.push(
      { n: 1, action: 'Sinh clip Jump procedural (crouch → takeoff → air → landing) @' + fps + 'fps.', engine: 'AIGEN (113)' },
      { n: 2, action: 'Physics correction: CASCADEUR.physicsCorrect cho quỹ đạo hông ' + hips + ' (rơi tự do đúng g).', engine: 'CASCADEUR (98)' },
      { n: 3, action: 'Landing nặng hơn: AI Assistant "Make the landing feel heavier" (hạ hông thêm).', engine: 'AI_ASSISTANT (115)' });
    else if (hit.id === 'attack') steps.push(
      { n: 1, action: 'Chọn clip chém mẫu trong Clipset12 (159: sword_horiz/vert/spin) hoặc sinh bằng AIGEN "sword attack".', engine: 'CLIPSET12 (159) / AIGEN (113)' },
      { n: 2, action: 'Gắn kiếm: WEAPONS grip/socket — đo grip ≤ 2 mm (74).', engine: 'WEAPONS (74)' },
      { n: 3, action: 'Kiểm cân bằng + xuyên thân bằng RIGCHECK; combat metadata đầy đủ thuộc 291/292 (Đội khác) — chưa có trong vòng này.', engine: 'RIGCHECK' });
    else if (hit.id === 'balance') steps.push(
      { n: 1, action: 'Đo cân bằng hiện tại: RIGIFY.balanceFromPose trên tư thế/clip đang mở' + (c.name !== NO_DATA ? ' "' + c.name + '" (' + frames + 'f)' : '') + '.', engine: 'RIGIFY' },
      { n: 2, action: 'Sửa: AI Assistant "Fix the character\'s balance" (đo thử trước, ghi thật sau khi duyệt).', engine: 'AI_ASSISTANT (115)' },
      { n: 3, action: 'Retest: đo lại margin ZMP, ghi vào history (CORE 117).', engine: 'CORE (117)' });
    else if (hit.id === 'fix') steps.push(
      { n: 1, action: 'Chạy suggestFixes() trên context hiện tại — hiện đo được ' + (ctx.errors || []).length + ' lỗi.', engine: 'AICORE (281)' },
      { n: 2, action: 'Sửa theo từng lỗi bằng QAREPAIR (129) có preview + undo, rồi retestAfterRepair.', engine: 'QAREPAIR (129)' },
      { n: 3, action: 'Lưu snapshot trước khi sửa (CORE version history) — không ghi đè clip gốc.', engine: 'CORE (117)' });
    return { ok: true, via: 'procedural', aiConnected: false, goal: hit.label, goalText: goalText || '',
      contextUsed: { bones: p.boneCount, rootBone: p.rootBone, heightM: p.heightM,
        currentClip: c.name, frames: c.frames, fps, clips: ctx.clips.length },
      steps, warnings: ctx.missing.length ? ['Context thiếu: ' + ctx.missing.join(' | ')] : [] };
  }

  /* ---------------- 4 · Router assistant + chat ---------------- */
  const ASSISTANTS = [
    { id: 'chat', name: 'AI Chat Assistant', role: 'Trả lời câu hỏi về project bằng dữ liệu thật', engine: 'AICORE (281)', status: 'local-procedural' },
    { id: 'copilot', name: 'Animation Copilot', role: 'Đề xuất sửa + lập kế hoạch animation từ context thật', engine: 'AICORE (281)', status: 'local-procedural' },
    { id: 'rigging', name: 'Rigging Assistant', role: 'Phân tích rig (RIGCHECK 34 + AccuRIG 96)', engine: 'RIGCHECK/ACCURIG', status: 'local-procedural' },
    { id: 'mocap', name: 'Mocap Assistant', role: 'Video→motion (107/135) — MediaPipe CDN, chưa verify trên VM', engine: 'MOCAPX/VIDEOMOCAP', status: 'local-procedural' },
    { id: 'pose', name: 'Pose Assistant', role: 'Tư thế từ Pose Library 27 preset + AutoPose 149', engine: 'POSELIB/AUTOPOSE', status: 'local-procedural' },
    { id: 'physics', name: 'Physics Assistant', role: 'COM/cân bằng + secondary motion (98/111) — phân tích gần đúng, không phải mô phỏng thật', engine: 'CASCADEUR/SECONDARY', status: 'local-procedural' },
    { id: 'retarget', name: 'Retarget Assistant', role: 'Retarget delta-from-rest + limb-length-aware (98 retargetV2)', engine: 'CASCADEUR', status: 'local-procedural' },
    { id: 'export', name: 'Export Assistant', role: 'Xuất FBX/GLB/BVH theo preset 6 đích (109)', engine: 'EXPORTX', status: 'local-procedural' },
    { id: 'error', name: 'Error Assistant', role: 'Giải thích lỗi đo được trong scene + cách sửa', engine: 'AICORE.suggestFixes', status: 'local-procedural' },
    { id: 'workflow', name: 'Workflow Assistant', role: 'Workflow 18 bước mocap (139) + pipeline 13 bước (135)', engine: 'MOCAPIO/VIDEOMOCAP', status: 'local-procedural' },
    { id: 'analyzer', name: 'Project Analyzer', role: 'Báo cáo tổng quan project (skeleton/clips/lỗi) từ dữ liệu thật', engine: 'AICORE.readProjectContext', status: 'local-procedural' },
    { id: 'director', name: 'Animation Director', role: 'Điều phối scene → sequence (12 bước §17)', engine: 'DIRECTOR (287/288)', status: 'interface-only',
      note: 'Đội 4 làm ở module 287/288 — chưa có trong vòng này. AICORE chỉ nối interface, không build lại Director.' },
  ];
  function listAssistants() { return ASSISTANTS.map(a => ({ id: a.id, name: a.name, role: a.role, engine: a.engine, status: a.status, note: a.note || null })); }

  function chat(text, sc, anim, opts) {
    const ctx = readProjectContext(sc, anim, opts);
    const t = norm(text || '');
    const base = { via: 'procedural', aiConnected: false, model: 'NOT CONNECTED' };
    if (!text || !text.trim()) return Object.assign({ ok: false, answer: 'Nhập 1 câu hỏi/lệnh. VD: "phân tích rig", "lập kế hoạch idle", "có lỗi gì trong scene?".' }, base);
    if (/director|dao dien|kich ban|scene.*sequence/.test(t)) {
      const d = ASSISTANTS.find(a => a.id === 'director');
      return Object.assign({ ok: false, intent: 'director', answer: 'Animation Director chưa có trong vòng này — ' + d.note, assistant: 'director' }, base);
    }
    if (/phan tich|analy|kiem tra rig|check rig|bao cao|project/.test(t)) {
      const a = ASSISTANTS.find(x => x.id === 'analyzer');
      const lines = ['Project "' + ctx.project.characterName + '": ' + ctx.project.boneCount + ' xương · gốc ' + (ctx.project.rootBone || NO_DATA) +
        ' · sâu nhất ' + ctx.project.maxDepth + ' tầng · cao ' + (ctx.project.heightM != null ? ctx.project.heightM + ' m' : NO_DATA) +
        ' · ' + ctx.clips.length + ' clip · clip đang mở: ' + ctx.current.name + ' (' + (ctx.current.frames != null ? ctx.current.frames + 'f @' + ctx.current.fps + 'fps' : NO_DATA) + ').'];
      if (ctx.errors.length) lines.push('Lỗi đo được: ' + ctx.errors.length + ' — ' + ctx.errors.map(e => e.code + ': ' + e.detail).join(' | '));
      else lines.push('Không đo được lỗi nào từ dữ liệu hiện có.');
      if (ctx.missing.length) lines.push('Thiếu dữ liệu: ' + ctx.missing.join(' | '));
      return Object.assign({ ok: true, intent: 'analyze', assistant: a.id, answer: lines.join('\n'), context: ctx }, base);
    }
    if (/loi|error|van de|co gi sai|sua/.test(t)) {
      const s = suggestFixes(ctx);
      const ans = s.suggestions.length
        ? 'Đề xuất sửa (' + s.suggestions.length + '):\n' + s.suggestions.map((x, i) => (i + 1) + '. [' + x.severity + '] ' + x.issue + ' → ' + x.fix).join('\n')
        : s.note;
      return Object.assign({ ok: true, intent: 'fix', assistant: 'error', answer: ans, suggestions: s.suggestions }, base);
    }
    if (/ke hoach|plan|tao|lap ke|lam.*(idle|walk|run|jump|attack|kiem|nhay|chay)/.test(t)) {
      const plan = planAnimation(ctx, text);
      if (!plan.ok) return Object.assign({ ok: false, intent: 'plan', answer: plan.error }, base);
      const ans = 'Kế hoạch: ' + plan.goal + ' (dựa trên ' + plan.contextUsed.bones + ' xương, gốc ' + (plan.contextUsed.rootBone || NO_DATA) +
        ', clip hiện tại ' + plan.contextUsed.currentClip + ' ' + (plan.contextUsed.frames || '') + 'f @' + plan.contextUsed.fps + 'fps):\n' +
        plan.steps.map(s => s.n + '. ' + s.action + ' [' + s.engine + ']').join('\n');
      return Object.assign({ ok: true, intent: 'plan', assistant: 'copilot', answer: ans, plan }, base);
    }
    if (/help|giup|lenh nao|huong dan/.test(t)) {
      const AA = has('AI_ASSISTANT');
      return Object.assign({ ok: true, intent: 'help', assistant: 'chat',
        answer: 'Copilot local (không phải AI — model NOT CONNECTED). Tôi đọc dữ liệu project thật rồi trả lời:\n' +
          '· "phân tích rig / báo cáo project" — số xương, gốc, chiều dài, tỉ lệ, clips, lỗi đo được\n' +
          '· "có lỗi gì / sửa" — đề xuất sửa từ lỗi đo thật\n' +
          '· "lập kế hoạch idle/walk/run/jump/attack/cân bằng" — kế hoạch theo dữ liệu thật\n' +
          '· Lệnh thực thi (sửa clip thật): dùng AI Assistant 115 — ' + (AA ? 'đã nạp, ' + (AA.COMMANDS ? AA.COMMANDS.length + ' lệnh' : 'sẵn sàng') : 'chưa nạp trong trang này') + '.' }, base);
    }
    if (/ai.*(that|real|key|ket noi)|model ai|dung ai|co ai khong/.test(t)) {
      return Object.assign({ ok: false, intent: 'ai_status', assistant: 'chat',
        answer: 'HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI. Copilot này = đọc dữ liệu project thật + prompt interpreter + procedural synthesis (113/115). Xem trạng thái từng model ở Model Manager (283/284).' }, base);
    }
    // Mặc định: thử AI Assistant 115 (lệnh thực thi) nếu có, không thì trả lời chung thực.
    const AA = has('AI_ASSISTANT');
    if (AA && typeof AA.execute === 'function') {
      try {
        const r = AA.execute(sc, anim, text, { apply: false });
        return Object.assign({ ok: !!r.ok, intent: 'assistant115', assistant: 'chat',
          answer: (r.answer || '') + '\n(Chạy qua AI Assistant 115, chế độ đo thử — không ghi vào clip.)', delegated: true }, base);
      } catch (e) { return Object.assign({ ok: false, intent: 'assistant115', answer: 'AI Assistant 115 lỗi: ' + e.message }, base); }
    }
    return Object.assign({ ok: false, intent: 'unknown', answer: 'Chưa hiểu lệnh. Gõ "help" để xem lệnh làm được — Copilot không đoán ý lệnh ngoài danh sách (không bịa câu trả lời).' }, base);
  }

  /* ---------------- 5 · selfCheck (Node + trình duyệt) ---------------- */
  function fixtureScene33() {
    // Fixture kiểm thử: skeleton Mixamo-like 33 xương + 1 clip 61f @30fps.
    // (Dữ liệu test tổng hợp, ghi rõ là fixture — không phải dữ liệu project thật.)
    const defs = [
      ['Hips', null, [0, 0.98, 0]], ['Spine', 'Hips', [0, 1.08, 0]], ['Spine1', 'Spine', [0, 1.18, 0]],
      ['Chest', 'Spine1', [0, 1.28, 0]], ['Neck', 'Chest', [0, 1.45, 0]], ['Head', 'Neck', [0, 1.55, 0]],
      ['HeadTop_End', 'Head', [0, 1.72, 0]],
      ['Shoulder_L', 'Chest', [0.10, 1.44, 0]], ['UpperArm_L', 'Shoulder_L', [0.18, 1.44, 0]],
      ['LowerArm_L', 'UpperArm_L', [0.20, 1.20, 0]], ['Hand_L', 'LowerArm_L', [0.21, 0.98, 0]],
      ['Shoulder_R', 'Chest', [-0.10, 1.44, 0]], ['UpperArm_R', 'Shoulder_R', [-0.18, 1.44, 0]],
      ['LowerArm_R', 'UpperArm_R', [-0.20, 1.20, 0]], ['Hand_R', 'LowerArm_R', [-0.21, 0.98, 0]],
      ['UpperLeg_L', 'Hips', [0.09, 0.95, 0]], ['LowerLeg_L', 'UpperLeg_L', [0.09, 0.52, 0]],
      ['Foot_L', 'LowerLeg_L', [0.09, 0.08, 0.02]], ['ToeBase_L', 'Foot_L', [0.09, 0.03, 0.12]],
      ['UpperLeg_R', 'Hips', [-0.09, 0.95, 0]], ['LowerLeg_R', 'UpperLeg_R', [-0.09, 0.52, 0]],
      ['Foot_R', 'LowerLeg_R', [-0.09, 0.08, 0.02]], ['ToeBase_R', 'Foot_R', [-0.09, 0.03, 0.12]],
      ['Thumb1_L', 'Hand_L', [0.24, 0.97, 0.02]], ['Thumb2_L', 'Thumb1_L', [0.26, 0.96, 0.03]],
      ['Index1_L', 'Hand_L', [0.22, 0.94, 0.05]], ['Index2_L', 'Index1_L', [0.22, 0.92, 0.06]],
      ['Thumb1_R', 'Hand_R', [-0.24, 0.97, 0.02]], ['Thumb2_R', 'Thumb1_R', [-0.26, 0.96, 0.03]],
      ['Index1_R', 'Hand_R', [-0.22, 0.94, 0.05]], ['Index2_R', 'Index1_R', [-0.22, 0.92, 0.06]],
      ['LeftEye', 'Head', [0.03, 1.58, 0.06]], ['RightEye', 'Head', [-0.03, 1.58, 0.06]],
    ];
    const nodes = defs.map((d, i) => ({ name: d[0], parent: d[1], position: d[2] }));
    const anim = { name: 'Walk_fixture', n: 61, fps: 30, tracks: { Hips: new Array(61).fill(0), UpperLeg_L: new Array(61).fill(0) } };
    return { name: 'Fixture_33bone', nodes, joints: nodes.map(n => n.name), meshes: [{ name: 'body' }],
      anims: [anim], anim };
  }
  function selfCheck() {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const fx = fixtureScene33();
    const ctx = readProjectContext(fx, fx.anim, { frame: 0 });
    row('0 · đọc đúng skeleton fixture 33 xương', ctx.project.boneCount === 33, ctx.project.boneCount + ' xương', 'fixture 33 xương Mixamo-like');
    row('1 · root bone = Hips', ctx.project.rootBone === 'Hips', String(ctx.project.rootBone), 'gốc = node không có cha');
    row('2 · chiều dài xương đo thật từ position', ctx.project.boneLengthsKnown >= 30, ctx.project.boneLengthsKnown + '/33 có độ dài', 'UpperArm_L→LowerArm_L phải > 0 mm');
    const ua = ctx.bones.find(b => b.name === 'LowerArm_L');
    row('3 · LowerArm_L dài ~240 mm (position thật)', ua && ua.lengthMm != null && ua.lengthMm > 200 && ua.lengthMm < 300, ua ? ua.lengthMm + ' mm' : 'null', 'dist([0.20,1.20,0],[0.18,1.44,0])');
    row('4 · chiều cao đo thật ~1,69 m', ctx.project.heightM != null && ctx.project.heightM > 1.6 && ctx.project.heightM < 1.8, String(ctx.project.heightM) + ' m', 'maxY-minY node position');
    row('5 · tỉ lệ chân/thân đo thật', ctx.proportions.legMm != null && ctx.proportions.armMm != null, 'chân ' + ctx.proportions.legMm + ' mm · tay ' + ctx.proportions.armMm + ' mm', 'legOverHeight=' + (ctx.proportions.ratios.legOverHeight || '?'));
    row('6 · đọc đúng 1 clip 61f @30fps', ctx.clips.length === 1 && ctx.clips[0].frames === 61 && ctx.clips[0].fps === 30, ctx.clips.length + ' clip · ' + (ctx.clips[0] || {}).frames + 'f @' + (ctx.clips[0] || {}).fps + 'fps', 'duration=' + (ctx.clips[0] || {}).durationS + 's');
    row('7 · keyframes đếm từ tracks thật', ctx.current.keyframes === 122, String(ctx.current.keyframes), '2 tracks × 61 keys');
    row('8 · suggestFixes chỉ từ lỗi đo thật (fixture sạch → 0 lỗi nặng)', suggestFixes(ctx).suggestions.filter(s => s.severity === 'error').length === 0, suggestFixes(ctx).count + ' đề xuất', 'fixture đủ 5 vai trò chính, không trùng tên, không mồ côi');
    const plan = planAnimation(ctx, 'lập kế hoạch idle');
    row('9 · planAnimation idle dùng đúng số thật', plan.ok && plan.contextUsed.bones === 33 && plan.contextUsed.fps === 30 && plan.steps.length >= 3, plan.ok ? plan.steps.length + ' bước' : plan.error, 'goal=' + (plan.goal || '?'));
    const c2 = chat('phân tích rig', fx, fx.anim, { frame: 0 });
    row('10 · chat "phân tích rig" trả số thật', c2.ok && /33 xương/.test(c2.answer) && c2.via === 'procedural', 'via=' + c2.via, c2.answer.split('\n')[0]);
    const c3 = readProjectContext(null, null);
    row('11 · không dữ liệu → ghi "chưa có dữ liệu", không bịa', c3.project.boneCount === 0 && c3.missing.length > 0 && /chưa có dữ liệu/.test(c3.missing.join(' ')), c3.missing.length + ' mục thiếu', c3.missing[0] || '');
    const c4 = chat('director làm giúp tôi 1 cảnh', fx, fx.anim);
    row('12 · Director (287/288) chỉ nối interface, không build lại', c4.ok === false && /287\/288/.test(c4.answer), 'assistant=director', 'không claim Director đã có');
    row('13 · 12 assistant đã đăng ký, Director = interface-only', listAssistants().length === 12 && listAssistants().find(a => a.id === 'director').status === 'interface-only', listAssistants().length + ' assistant', '11 local-procedural + 1 interface-only');
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { VERSION, NO_DATA, readProjectContext, readNodes, suggestFixes, planAnimation, chat,
    listAssistants, ASSISTANTS, GOALS, fixtureScene33, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AICORE = AICORE;
