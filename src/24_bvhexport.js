"use strict";
/* ===================================================================================
   24_bvhexport.js — XUẤT .BVH RIÊNG (tab “Xuất BVH”, module BVHEXPORT)
   Tách khỏi nút xuất chung BVH+GLB+FBX ở tab 4. Chỉ bọc / biến đổi anim rồi gọi
   BVH.write (04_bvh.js) — KHÔNG sửa BVH.write, KHÔNG đổi mặc định xuất cũ:
   mọi tuỳ chọn (thứ tự xoay, lọc kênh, bỏ End Site) đều hậu xử lý trên TEXT đã xuất.
   Hậu xử lý text chỉ chạy khi người dùng mở tab này và bấm xuất ở đây.

   Luồng: prepare(sc, anim, opts) → writeBVH(sc2, anim2, opts) → verify(...)
     1. cắt khoảng frame · 2. cắt 1 chu kỳ · 3. resample fps · 4. lật gương
     5. khoá root · 6. tư thế nghỉ (T/A/frame đầu — bản sao scene, rig gốc không đổi)
     7. chỉ 1 bộ phận (PARTS.freeze phần còn lại về tư thế nghỉ)
   Kiểm lại: BVH.parse(text) rồi so vị trí khớp theo thứ tự cây (như nhóm G),
   ngưỡng PASS < 0,5 mm / WARN < 5 mm (max). Lịch sử chỉ giữ metadata + opts
   trong bộ nhớ trang (không lưu nội dung file, không dùng localStorage).
   =================================================================================== */
const BVHEXPORT = (() => {
  const UNITS = { cm: 100, m: 1, inch: 39.3701 };
  const SKELETONS = ['target', 'mixamo', 'tripo', 'mixamo_plain', 'unreal', 'bvh'];
  const ROT_ORDERS = ['ZXY', 'ZYX', 'XYZ'];
  const CHANNEL_FILTERS = ['full', 'rot', 'rootpos'];
  const REST_POSES = ['T', 'A', 'frame0'];
  const DEFAULTS = { skeleton: 'mixamo', unit: 'cm', scale: 100, fps: null, rotOrder: 'ZXY', channelFilter: 'full', noEnd: false,
    f0: null, f1: null, loopCut: false, mirror: false, rootMotion: true, rootLock: 'xz', restPose: 'T', part: 'all',
    namePattern: '{base}_{clip}', nameSuffix: '', base: 'mocap' };
  const PASS_MM = 0.5, WARN_MM = 5;   // ngưỡng kiểm lại (nhóm B)

  function normalizeOpts(opts = {}) {
    const o = { ...DEFAULTS, ...opts };
    if (opts.unit && UNITS[opts.unit] != null) { o.unit = opts.unit; o.scale = UNITS[opts.unit]; }
    else if (typeof opts.scale === 'number') { o.scale = opts.scale; o.unit = o.scale === 1 ? 'm' : Math.abs(o.scale - 39.3701) < 0.01 ? 'inch' : 'cm'; }
    else { o.unit = 'cm'; o.scale = 100; }
    o.skeleton = SKELETONS.includes(o.skeleton) ? o.skeleton : 'mixamo';
    o.rotOrder = ROT_ORDERS.includes(o.rotOrder) ? o.rotOrder : 'ZXY';
    o.channelFilter = CHANNEL_FILTERS.includes(o.channelFilter) ? o.channelFilter : 'full';
    o.restPose = REST_POSES.includes(o.restPose) ? o.restPose : 'T';
    o.rootLock = ['xz', 'full'].includes(o.rootLock) ? o.rootLock : 'xz';
    o.part = (o.part === 'all' || (typeof PARTS !== 'undefined' && PARTS.LIST.includes(o.part))) ? o.part : 'all';
    o.fps = o.fps ? +o.fps : null;
    o.f0 = o.f0 == null || o.f0 === '' ? null : Math.max(0, Math.floor(+o.f0));
    o.f1 = o.f1 == null || o.f1 === '' ? null : Math.max(0, Math.floor(+o.f1));
    return o;
  }

  /* tên xương đích — cùng logic với nameOfFn() ở tab 4 (12_ui.js): theo canon của
     node (rig dựng sẵn), hoặc vai trò + bên (SK.roleOf / SK.sideOf) qua SK.PRESETS,
     nên tên xương lạ / khác tiền tố vẫn đổi được, không hardcode tên xương nào. */
  function nameOfFor(preset, sc) {
    if (preset === 'target' || !SK.PRESETS[preset]) return n => n.name;
    const P = SK.PRESETS[preset];
    return n => {
      if (n.canon) return P.name(n.canon);
      const r = SK.roleOf(n.name), side = SK.sideOf(n.name);
      const canon = { hips: 'Hips', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head' }[r]
        || (r && side ? { shoulder: 'Shoulder', upperarm: 'Arm', lowerarm: 'ForeArm', hand: 'Hand', upperleg: 'UpLeg', lowerleg: 'Leg', foot: 'Foot', toe: 'ToeBase' }[r] : null);
      if (!canon) return n.name;
      return P.name((side && !['Hips', 'Spine', 'Spine2', 'Neck', 'Head'].includes(canon) ? (side === 'L' ? 'Left' : 'Right') : '') + canon);
    };
  }

  /* ---------- biến đổi anim (làm trên bản sao, clip gốc không đổi) ---------- */
  function sliceAnim(anim, f0, f1) {
    f0 = Math.max(0, Math.min(anim.n - 1, f0)); f1 = Math.max(f0, Math.min(anim.n - 1, f1));
    const tracks = new Map();
    for (const [j, tr] of anim.tracks) { const nt = {};
      if (tr.r) nt.r = tr.r.slice(f0 * 4, (f1 + 1) * 4);
      if (tr.t) nt.t = tr.t.slice(f0 * 3, (f1 + 1) * 3);
      if (tr.s) nt.s = tr.s.slice(f0 * 3, (f1 + 1) * 3);
      tracks.set(j, nt); }
    return { ...anim, n: f1 - f0 + 1, tracks };
  }
  /* nội suy lại key theo fps mới (slerp xoay + tuyến tính vị trí, qua POSE.sample) */
  function resampleAnim(sc, anim, fps) {
    if (!fps || fps === anim.fps) return PARTS.cloneAnim(anim);
    const n = Math.max(2, Math.round((anim.n - 1) * fps / anim.fps) + 1);
    const out = { name: anim.name, fps, n, tracks: new Map() };
    for (let k = 0; k < n; k++) { const f = k * (anim.n - 1) / (n - 1); POSE.writeFrame(out, k, POSE.sample(sc, anim, f), sc.joints); }
    return out;
  }
  /* lật gương toàn clip (qua POSE.mirrorPose từng frame) */
  function mirrorAnim(sc, anim) {
    const out = { name: anim.name, fps: anim.fps, n: anim.n, tracks: new Map() };
    for (let k = 0; k < anim.n; k++) POSE.writeFrame(out, k, POSE.mirrorPose(POSE.sample(sc, anim, k)), sc.joints);
    return out;
  }
  /* khoá root: hông giữ nguyên vị trí frame 0 ('full') hoặc chỉ khoá XZ, giữ cao độ ('xz') */
  function lockRoot(sc, anim, mode) {
    const R = SK.roles(sc), j = R.hips;
    if (j == null) return 'không tìm thấy hông (hips) nên không khoá được root';
    const tr = POSE.ensureTrack(anim, sc, j, true);
    const hp0 = M.m4pos(SK.worldAt(sc, anim, 0)[j]);
    const par = sc.nodes[j].parent;
    for (let k = 0; k < anim.n; k++) {
      const W = SK.worldAt(sc, anim, k), hp = M.m4pos(W[j]);
      const locked = mode === 'full' ? hp0 : [hp0[0], hp[1], hp0[2]];
      const Wp = par != null ? W[par] : M.m4I();
      tr.t.set(M.m4pt(M.m4inv(Wp), locked), k * 3);
    }
    return null;
  }
  /* tìm chu kỳ lặp: frame k đầu tiên có tư thế ≈ frame 0 (mọi khớp < ~2,9° và hông lệch < 10 mm) */
  function detectLoop(sc, anim) {
    const n = anim.n; if (n < 16) return null;
    const p0 = POSE.sample(sc, anim, 0), R = SK.roles(sc);
    const hp0 = R.hips != null ? M.m4pos(SK.worldAt(sc, anim, 0)[R.hips]) : null;
    for (let k = Math.max(8, Math.floor(n * 0.2)); k < n; k++) {
      const p = POSE.sample(sc, anim, k); let worst = 0;
      for (const j of sc.joints) worst = Math.max(worst, M.qangle(p0.r[j], p.r[j]));
      if (worst > 0.05) continue;
      if (hp0) { const W = SK.worldAt(sc, anim, k); if (M.dist(hp0, M.m4pos(W[R.hips])) > 0.01) continue; }
      return k;
    }
    return null;
  }
  /* bản sao scene nông (chỉ đổi r nghỉ) — rig gốc không bị đụng tới */
  function shallowScene(sc) {
    const nodes = sc.nodes.map(n => ({ ...n, children: n.children.slice(), t: n.t.slice(), r: n.r.slice(), s: n.s.slice() }));
    return { ...sc, nodes, joints: sc.joints.slice(), anims: sc.anims };
  }
  /* A-pose: vai xoay ±45° quanh hướng nhìn (tay hạ từ ngang xuống) */
  function aPoseScene(sc) {
    const R = SK.roles(sc), sc2 = shallowScene(sc), p = POSE.fromRest(sc2), F = POSE.frontOf(sc2);
    let n = 0;
    for (const [role, alt, ang] of [['shoulder_L', 'upperarm_L', -45], ['shoulder_R', 'upperarm_R', 45]]) {
      const j = R[role] != null ? R[role] : R[alt]; if (j == null) continue;
      const W = POSE.world(p);
      POSE.setWorldRot(p, j, M.m3mul(M.axisAngle(F, ang * M.D2R), M.m4rot3(W[j])), W); n++;
    }
    if (!n) return null;
    sc2.nodes.forEach((nd, i) => { nd.r = p.r[i].slice(); });
    return sc2;
  }
  /* nghỉ = frame đầu của clip đã chuẩn bị */
  function frame0RestScene(sc, anim) {
    const sc2 = shallowScene(sc), p = POSE.sample(sc, anim, 0);
    sc2.nodes.forEach((nd, i) => { nd.r = p.r[i].slice(); });
    return sc2;
  }

  /* chuẩn bị clip + scene để ghi: trả {anim, sc, applied[], warnings[]} */
  function prepare(sc, anim, opts) {
    const o = normalizeOpts(opts), applied = [], warnings = [];
    if (!sc) throw new Error('Chưa có rig đích');
    if (!anim) throw new Error('Chưa có clip');
    let a = PARTS.cloneAnim(anim);
    if (o.f0 != null || o.f1 != null) {
      const f0 = o.f0 ?? 0, f1 = o.f1 ?? (a.n - 1);
      if (f0 >= a.n || f1 < f0) warnings.push(`khoảng frame ${f0}–${f1} ngoài clip (${a.n} frame), bỏ qua`);
      else { a = sliceAnim(a, f0, f1); applied.push(`cắt frame ${f0}–${f1} (${a.n} frame)`); }
    }
    if (o.loopCut) {
      const p = detectLoop(sc, a);
      if (p != null) { a = sliceAnim(a, 0, p - 1); applied.push(`cắt 1 chu kỳ (${p} frame)`); }
      else warnings.push('không tìm thấy chu kỳ lặp, giữ nguyên clip');
    }
    if (o.fps && o.fps !== a.fps) { const old = a.fps; a = resampleAnim(sc, a, o.fps); applied.push(`resample ${old} → ${o.fps} fps (${a.n} frame)`); }
    if (o.mirror) { a = mirrorAnim(sc, a); applied.push('lật gương trái ↔ phải'); }
    if (o.rootMotion === false) {
      const w = lockRoot(sc, a, o.rootLock);
      if (w) warnings.push(w); else applied.push(o.rootLock === 'full' ? 'khoá root tại chỗ (frame 0)' : 'khoá root XZ, giữ cao độ');
    }
    let sc2 = sc;
    if (o.restPose === 'A') { const r = aPoseScene(sc); if (r) { sc2 = r; applied.push('nghỉ A-pose (tay hạ 45°)'); } else warnings.push('không tìm thấy vai, giữ T-pose'); }
    else if (o.restPose === 'frame0') { sc2 = frame0RestScene(sc, a); applied.push('nghỉ = frame đầu'); }
    if (o.part && o.part !== 'all') {
      const n = PARTS.freeze(sc2, a, PARTS.LIST.filter(p => p !== o.part), { rest: true });
      applied.push(`chỉ ${PARTS.NAME[o.part]} (${n} xương khác về tư thế nghỉ)`);
    }
    return { anim: a, sc: sc2, applied, warnings };
  }

  /* ---------- hậu xử lý TEXT đã xuất (BVH.write giữ nguyên) ---------- */
  const CH_NAMES = { ZXY: 'Zrotation Xrotation Yrotation', ZYX: 'Zrotation Yrotation Xrotation', XYZ: 'Xrotation Yrotation Zrotation' };
  /* đổi thứ tự xoay: mỗi bộ 3 Euler ZXY → ma trận → Euler theo thứ tự mới + unwrap */
  function convertRotOrder(text, order) {
    if (order === 'ZXY') return text;
    const lines = text.split('\n'), mi = lines.findIndex(l => l.trim() === 'MOTION');
    if (mi < 0) return text;
    for (let i = 0; i < mi; i++) if (/CHANNELS \d /.test(lines[i])) lines[i] = lines[i].replace('Zrotation Xrotation Yrotation', CH_NAMES[order]);
    const nJ = lines.slice(0, mi).filter(l => /^\s*(ROOT|JOINT) /.test(l)).length;
    const prev = new Map();
    for (let i = mi + 3; i < lines.length; i++) {
      const line = lines[i]; if (!line.trim()) continue;
      const tok = line.trim().split(/\s+/);
      if (tok.length !== 6 + 3 * (nJ - 1)) continue;
      const out = tok.slice(0, 3);
      for (let j = 0; j < nJ; j++) {
        const b = j === 0 ? 3 : 6 + 3 * (j - 1);
        const R = M.eulerToM3('ZXY', [+tok[b], +tok[b + 1], +tok[b + 2]]);
        let e = M.m3ToEuler(R, order); e = M.unwrapEuler(prev.get(j), e); prev.set(j, e);
        out.push(...e.map(x => x.toFixed(4)));
      }
      lines[i] = out.join(' ');
    }
    return lines.join('\n');
  }
  /* lọc kênh: 'rot' = bỏ vị trí root (giữ xoay); 'rootpos' = chỉ vị trí root (khớp khác 0 kênh) */
  function filterChannels(text, mode) {
    if (mode === 'full') return text;
    const lines = text.split('\n'), mi = lines.findIndex(l => l.trim() === 'MOTION');
    if (mi < 0) return text;
    const nJ = lines.slice(0, mi).filter(l => /^\s*(ROOT|JOINT) /.test(l)).length;
    for (let i = 0; i < mi; i++) {
      if (mode === 'rot') lines[i] = lines[i].replace(/CHANNELS 6 Xposition Yposition Zposition (.+)$/, 'CHANNELS 3 $1');
      else lines[i] = lines[i].replace(/CHANNELS 6 Xposition Yposition Zposition .+$/, 'CHANNELS 3 Xposition Yposition Zposition')
        .replace(/CHANNELS 3 (?!Xposition)(.+)$/, 'CHANNELS 0');
    }
    for (let i = mi + 3; i < lines.length; i++) {
      const line = lines[i]; if (!line.trim()) continue;
      const tok = line.trim().split(/\s+/);
      if (tok.length !== 6 + 3 * (nJ - 1)) continue;
      lines[i] = mode === 'rot' ? tok.slice(3).join(' ') : tok.slice(0, 3).join(' ');
    }
    return lines.join('\n');
  }
  /* bỏ khối End Site (4 dòng: 'End Site', '{', 'OFFSET …', '}') */
  function stripEndSites(text) {
    const lines = text.split('\n'), out = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim() === 'End Site') { i += 3; continue; }   // bỏ luôn 3 dòng '{', OFFSET, '}'
      out.push(lines[i]);
    }
    return out.join('\n');
  }

  function writeBVH(sc, anim, opts) {
    const o = normalizeOpts(opts);
    let text = BVH.write(sc, anim, { scale: o.scale, nameOf: nameOfFor(o.skeleton, sc) });
    if (o.rotOrder !== 'ZXY') text = convertRotOrder(text, o.rotOrder);
    if (o.channelFilter !== 'full') text = filterChannels(text, o.channelFilter);
    if (o.noEnd) text = stripEndSites(text);
    return text;
  }

  /* ---------- đếm / kiểm lại ---------- */
  function countEmitted(text) {
    const hier = text.split('MOTION')[0];
    return {
      joints: (hier.match(/^\s*(ROOT|JOINT) /gm) || []).length,
      ends: (hier.match(/^\s*End Site/gm) || []).length,
      frames: parseInt((text.match(/Frames:\s*(\d+)/) || [])[1] || '0', 10),
    };
  }
  /* thứ tự khớp DFS như BVH.write, bỏ đầu mút lá */
  function bvhOrder(sc) {
    const jset = new Set(sc.joints);
    const jp = j => { let p = sc.nodes[j].parent; while (p != null && !jset.has(p)) p = sc.nodes[p].parent; return p; };
    const kids = new Map(sc.joints.map(j => [j, []])), roots = [];
    for (const j of sc.joints) { const p = jp(j); if (p == null) roots.push(j); else kids.get(p).push(j); }
    const cnt = j => 1 + kids.get(j).reduce((s, c) => s + cnt(c), 0);
    const root = roots.sort((a, b) => cnt(b) - cnt(a))[0];
    const isEnd = j => kids.get(j).length === 0 && (SK.isEnd(sc.nodes[j].name) || /end|top|nub/i.test(sc.nodes[j].name));
    const out = []; const v = j => { out.push(j); for (const c of kids.get(j)) if (!isEnd(c)) v(c); };
    if (root != null) v(root);
    return out;
  }
  /* đọc lại text vừa xuất, so vị trí khớp (mm) với clip đã chuẩn bị xuất.
     So theo thứ tự cây (như nhóm G) nên đúng cả khi đổi tên xương.
     channelFilter 'rot' → bỏ root khỏi so sánh (không có vị trí root);
     'rootpos' → chỉ so vị trí root. Ngưỡng: max < 0,5 mm PASS, < 5 mm WARN. */
  function verify(sc, anim, text, opts = {}) {
    const o = normalizeOpts(opts), scale = o.scale;
    const exp = countEmitted(text);
    let parsed;
    try { parsed = BVH.parse(text); }
    catch (e) { return { ok: false, status: 'FAIL', reason: 'đọc lại lỗi: ' + e.message, worstMm: NaN, meanMm: NaN }; }
    const anP = parsed.anims[0];
    const k = 1 / scale;   // BVH → mét
    const ja = bvhOrder(sc);
    const jb = parsed.joints.filter(j => parsed.nodes[j].ch.length > 0);   // khớp có kênh (End Site không có kênh)
    const mode = o.channelFilter === 'rootpos' ? 'rootOnly' : o.channelFilter === 'rot' ? 'noRoot' : 'all';
    let worst = 0, sum = 0, cnt = 0, worstJoint = null;
    const nS = Math.min(anim.n, anP.n);
    const steps = nS <= 120 ? Array.from({ length: nS }, (_, i) => i)
      : Array.from({ length: 120 }, (_, i) => Math.round(i * (nS - 1) / 119));
    for (const kA of steps) {
      const kB = Math.min(anP.n - 1, Math.round(kA / anim.fps * anP.fps));
      const WA = SK.worldAt(sc, anim, kA), WB = SK.worldAt(parsed, anP, kB);
      // 'rot' bỏ vị trí root → toàn bộ khung đã xuất neo ở gốc: so vị trí tương đối với root
      const rootA = mode === 'noRoot' ? M.m4pos(WA[ja[0]]) : [0, 0, 0];
      const rootB = mode === 'noRoot' ? M.scl(M.m4pos(WB[jb[0]]), k) : [0, 0, 0];
      for (let i = 0; i < ja.length; i++) {
        const a = ja[i], b = jb[i]; if (b == null) continue;
        if (mode === 'rootOnly' && i !== 0) continue;
        if (mode === 'noRoot' && i === 0) continue;
        const pa = M.sub(M.m4pos(WA[a]), rootA), pb = M.sub(M.scl(M.m4pos(WB[b]), k), rootB);
        const e = M.dist(pa, pb);
        sum += e; cnt++;
        if (e > worst) { worst = e; worstJoint = sc.nodes[a].name; }
      }
    }
    const worstMm = worst * 1000, meanMm = cnt ? sum / cnt * 1000 : 0;
    const jointsOK = exp.joints === ja.length && parsed.joints.length === exp.joints + exp.ends;
    const framesOK = anP.n === anim.n && exp.frames === anim.n;
    let status = 'PASS';
    if (worstMm >= WARN_MM || !jointsOK || !framesOK) status = 'FAIL';
    else if (worstMm >= PASS_MM) status = 'WARN';
    return { ok: status !== 'FAIL', status, thresholds: { passMm: PASS_MM, warnMm: WARN_MM },
      joints: { expected: ja.length, emitted: exp.joints, parsed: parsed.joints.length, endSites: exp.ends, ok: jointsOK },
      frames: { expected: anim.n, parsed: anP.n, ok: framesOK },
      worstMm, meanMm, worstJoint, mode,
      note: mode === 'rootOnly' ? 'chỉ so vị trí root (đã lọc kênh xoay)' : mode === 'noRoot' ? 'so vị trí tương đối với root (đã bỏ vị trí root)' : '' };
  }

  /* ---------- xuất ---------- */
  function build(sc, anim, opts = {}) {
    const o = normalizeOpts(opts);
    const prep = prepare(sc, anim, o);
    const text = writeBVH(prep.sc, prep.anim, o);
    const info = countEmitted(text);
    return { text, anim: prep.anim, sc: prep.sc,
      meta: { joints: info.joints, endSites: info.ends, frames: prep.anim.n, fps: prep.anim.fps,
        duration: prep.anim.n / prep.anim.fps, bytes: text.length, unit: o.unit, scale: o.scale,
        skeleton: o.skeleton, rotOrder: o.rotOrder, channelFilter: o.channelFilter, noEnd: o.noEnd,
        part: o.part, restPose: o.restPose, applied: prep.applied, warnings: prep.warnings } };
  }
  function exportOne(sc, anim, opts = {}) {
    const r = build(sc, anim, opts);
    r.verify = verify(sc, r.anim, r.text, { scale: r.meta.scale, channelFilter: r.meta.channelFilter });
    return r;
  }
  function exportAll(sc, clips, opts = {}) {
    return (clips || []).filter(Boolean).map(c => {
      const r = exportOne(sc, c, opts);
      return { clip: c.name, name: fileName(opts.base || 'mocap', c.name, { ...opts, fps: r.meta.fps }), ...r };
    });
  }
  function exportPart(sc, anim, part, opts = {}) { return exportOne(sc, anim, { ...opts, part }); }
  /* xem trước: meta + ~24 dòng đầu của BVH (cấu trúc HIERARCHY) */
  function preview(sc, anim, opts = {}) {
    const r = build(sc, anim, opts);
    return { ...r, head: r.text.split('\n').slice(0, 24).join('\n') };
  }

  /* ---------- tên file ---------- */
  function fileName(base, clipName, opts = {}) {
    const clean = s => String(s ?? '').replace(/[^\w\-.]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '') || 'mocap';
    const b = clean(base), c = clean(clipName);
    let n = (opts.namePattern || '{base}_{clip}')
      .replaceAll('{base}', b).replaceAll('{clip}', c)
      .replaceAll('{skel}', clean(opts.skeleton || 'mixamo'))
      .replaceAll('{fps}', opts.fps ? opts.fps + 'fps' : '');
    if (opts.nameSuffix) n += '_' + clean(opts.nameSuffix);
    if (opts.part && opts.part !== 'all') n += '_' + clean(opts.part);
    if (opts.mirror) n += '_mirror';
    return n.replace(/_+/g, '_').replace(/^_+|_+$/g, '') + '.bvh';
  }

  /* ---------- lịch sử (chỉ metadata + opts trong bộ nhớ trang) ---------- */
  const history = [];
  let _hid = 0;
  function addHistory(entry) { const e = { id: ++_hid, time: new Date().toISOString(), ...entry }; history.unshift(e); return e; }
  function listHistory() { return history.slice(); }
  function removeHistory(id) { const i = history.findIndex(h => h.id === id); if (i >= 0) history.splice(i, 1); return i >= 0; }
  function clearHistory() { history.length = 0; }

  return { UNITS, SKELETONS, ROT_ORDERS, CHANNEL_FILTERS, REST_POSES, DEFAULTS, PASS_MM, WARN_MM,
    normalizeOpts, nameOfFor, prepare, writeBVH, sliceAnim, resampleAnim, mirrorAnim, lockRoot, detectLoop,
    aPoseScene, frame0RestScene, convertRotOrder, filterChannels, stripEndSites,
    countEmitted, bvhOrder, verify, build, preview, exportOne, exportAll, exportPart, fileName,
    history, addHistory, listHistory, removeHistory, clearHistory };
})();
if (window.BVHAPP) window.BVHAPP.BVHEXPORT = BVHEXPORT;
