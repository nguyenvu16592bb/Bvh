"use strict";
/* ===================================================================================
   46_autogen.js — AUTO GEN IK/FK AI (Đội M, v7): tự phát hiện chuỗi chi, tự đặt
   cực + giới hạn khớp + blend FK↔IK + lớp IK sống, 1 lần bấm, trên rig đang nạp.
   Module AUTOGEN — logic thuần (không chạm DOM), xây TRÊN API đã có, không viết lại:
   - Phát hiện chuỗi: SK.roles + RIGCHECK.detectRigType (guard nếu chưa có).
   - Ngón tay / chân / thân / cổ: IKFK2 (fingerChains, legChain, spineJoints,
     setJointLimit, setNeckLimits, setSpineLimits, setFingerLimits, setBlend,
     liveAdd/liveRemove/bakeLive, defaultPole, fingerPreset).
   - Cực 2 xương: POSE.poleOf trên tư thế nghỉ (khuỷu ra sau, gối ra trước).
   - Giới hạn: khung POSEX.LIMITS theo vai trò (X gập, Y xoắn, Z nghiêng), ghi vào
     sc.limits dạng [x0,x1,y0,y1,z0,z1]; ngón tay ghi thêm vào sc.limits, còn giới
     hạn gập thật vẫn nằm ở IKFK2.fingerMax (clampFingers dùng nó).
   - Ghi clip: POSE.writeFrame qua IKFK2.bakeLive (nướng lớp sống → FK).
   - Blend mặc định: tay/chân/ngón IK = 1 (ghim khi cần), cột sống/cổ FK = 0.
   - Chỉ chạy khi người dùng bấm nút (UI ở 47_ui_autogen.js); không tự chạy lúc tải.
   - Rig hòa thượng mẫu chỉ có ngón trỏ 2 bên + ToeBase: ngón thiếu được bỏ qua
     graceful (ghi vào skipped, không crash); rig chibi RIG.build(fingers:true)
     đủ 10 ngón thì làm đủ.
   =================================================================================== */
const AUTOGEN = (() => {
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasPOSEX = () => typeof POSEX !== 'undefined';
  const hasRC = () => typeof RIGCHECK !== 'undefined';
  const hasHAND2 = () => typeof HAND2 !== 'undefined';
  const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  const SIDE_VI = s => s === 'L' ? 'trái' : 'phải';
  const clone = o => o == null ? o : JSON.parse(JSON.stringify(o));
  const jname = (sc, j) => sc.nodes[j] ? sc.nodes[j].name : ('#' + j);

  /* giới hạn giải phẫu mặc định theo vai trò — lấy từ POSEX.LIMITS khi có,
     không thì dùng bảng dự phòng dưới đây (cùng số với POSEX). */
  const FALLBACK_LIMITS = {
    shoulder_L: [-20, 25, -20, 20, -25, 30], shoulder_R: [-20, 25, -20, 20, -30, 25],
    upperarm_L: [-80, 160, -90, 90, -100, 100], upperarm_R: [-80, 160, -90, 90, -100, 100],
    lowerarm_L: [-5, 150, -90, 90, -8, 8], lowerarm_R: [-5, 150, -90, 90, -8, 8],
    hand_L: [-75, 75, -25, 25, -35, 35], hand_R: [-75, 75, -25, 25, -35, 35],
    upperleg_L: [-35, 130, -45, 45, -50, 50], upperleg_R: [-35, 130, -45, 45, -50, 50],
    lowerleg_L: [-155, 5, -10, 10, -6, 6], lowerleg_R: [-155, 5, -10, 10, -6, 6],
    foot_L: [-50, 45, -20, 20, -30, 30], foot_R: [-50, 45, -20, 20, -30, 30],
    toe_L: [-40, 60, -5, 5, -10, 10], toe_R: [-40, 60, -5, 5, -10, 10],
    spine: [-30, 45, -35, 35, -30, 30], chest: [-25, 40, -30, 30, -25, 25],
    neck: [-45, 50, -60, 60, -35, 35], head: [-40, 45, -70, 70, -35, 35],
  };
  const limitFor = role => {
    if (hasPOSEX() && POSEX.LIMITS && POSEX.LIMITS[role]) return POSEX.LIMITS[role].slice();
    return FALLBACK_LIMITS[role] ? FALLBACK_LIMITS[role].slice() : null;
  };
  /* giới hạn cổ / thân theo khung IKFK2 (dùng cho setNeckLimits / setSpineLimits) */
  const NECK_LIM = { bend: [-30, 30], side: [-45, 45], twist: [-60, 60] };
  const SPINE_LIM = { bend: [-15, 40], side: [-25, 25], twist: [-30, 30] };
  /* giới hạn gập đốt ngón: [gốc, giữa, ngọn] — khung IKFK2.fingerMax */
  const FINGER_MAX = { Thumb: [50, 60, 50], Index: [90, 100, 70], Middle: [90, 100, 70], Ring: [90, 100, 70], Pinky: [90, 100, 70] };

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) {
    if (!sc.autogen) sc.autogen = { applied: false, report: null, prev: null, liveKeys: [] };
    return sc.autogen;
  }

  /* ---------------- 1 · phát hiện loại rig ---------------- */
  function detectRigType(sc) {
    if (hasRC() && typeof RIGCHECK.detectRigType === 'function') {
      try { const t = RIGCHECK.detectRigType(sc);
        return { type: t, label: (RIGCHECK.RIG_TYPE_VI && RIGCHECK.RIG_TYPE_VI[t]) || t, via: 'RIGCHECK' }; } catch (e) { /* rơi xuống heuristic */ }
    }
    const names = sc.joints.map(j => sc.nodes[j].name);
    const hasPrefix = names.some(n => n.indexOf('mixamorig:') === 0);
    const hasArmature = sc.nodes.some(n => n.name === 'Armature' && n.parent == null);
    const fingers = names.filter(n => /thumb|index|middle|ring|pinky/i.test(n)).length;
    if (hasArmature && sc.joints.length >= 21 && sc.joints.length <= 33 && fingers === 0) return { type: 'tripo', label: 'Tripo', via: 'heuristic' };
    if (hasPrefix) return { type: 'mixamo', label: 'Mixamo', via: 'heuristic' };
    return { type: 'unknown', label: 'Không xác định', via: 'heuristic' };
  }

  /* ---------------- 2 · phát hiện chuỗi chi (không sửa rig) ---------------- */
  /* chain: {key, label, kind, side, solver, joints:[idx], jointNames:[...],
     blend, pole:[x,y,z]|null, poleHow, limits:[{joint, role, lim}]} */
  function detectChains(sc) {
    if (!hasIKFK2()) return { ok: false, missing: ['module IKFK2 chưa nạp'], chains: [], skipped: [] };
    const R = SK.roles(sc), chains = [], skipped = [];
    const roleOf = j => { for (const [r, jj] of Object.entries(R)) if (jj === j) return r; return null; };
    const limsFor = js => js.map(j => { const role = roleOf(j), lim = role ? limitFor(role) : null;
      return lim ? { joint: j, name: jname(sc, j), role, lim } : null; }).filter(Boolean);
    /* tay trái/phải: vai–cánh tay–cẳng tay–bàn tay, twoBone */
    for (const s of ['L', 'R']) {
      const label = 'Tay ' + SIDE_VI(s);
      if (R['upperarm_' + s] == null || R['lowerarm_' + s] == null || R['hand_' + s] == null) {
        const miss = ['upperarm_' + s, 'lowerarm_' + s, 'hand_' + s].filter(r => R[r] == null);
        skipped.push({ chain: label, reason: 'thiếu xương: ' + miss.join(', ') }); continue; }
      const joints = [R['upperarm_' + s], R['lowerarm_' + s], R['hand_' + s]];
      if (R['shoulder_' + s] != null) joints.unshift(R['shoulder_' + s]);
      chains.push({ key: 'arm' + s, label, kind: 'arm', side: s, solver: 'twoBone', bend: 'back',
        joints, jointNames: joints.map(j => jname(sc, j)), blend: 1, pole: null, poleHow: '',
        limits: limsFor(joints) });
    }
    /* chân trái/phải: hông–đùi–cẳng chân–bàn chân, twoBone */
    for (const s of ['L', 'R']) {
      const label = 'Chân ' + SIDE_VI(s);
      if (R['upperleg_' + s] == null || R['lowerleg_' + s] == null || R['foot_' + s] == null) {
        const miss = ['upperleg_' + s, 'lowerleg_' + s, 'foot_' + s].filter(r => R[r] == null);
        skipped.push({ chain: label, reason: 'thiếu xương: ' + miss.join(', ') }); continue; }
      const joints = [R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s]];
      chains.push({ key: 'leg' + s, label, kind: 'leg', side: s, solver: 'twoBone', bend: 'front',
        joints, jointNames: joints.map(j => jname(sc, j)), blend: 1, pole: null, poleHow: '',
        limits: limsFor(joints) });
    }
    /* ngón chân: 1 khớp, chỉ FK + giới hạn (không có solver IK) */
    for (const s of ['L', 'R']) {
      const label = 'Ngón chân ' + SIDE_VI(s);
      if (R['toe_' + s] == null) { skipped.push({ chain: label, reason: 'thiếu xương toe_' + s + ' (không có ngón chân)' }); continue; }
      const joints = [R['toe_' + s]];
      chains.push({ key: 'toe' + s, label, kind: 'toe', side: s, solver: 'fk',
        joints, jointNames: joints.map(j => jname(sc, j)), blend: 0, pole: null, poleHow: 'không cần cực (1 khớp)',
        limits: limsFor(joints) });
    }
    /* ngón tay: từng ngón 3 đốt, CCD; ngón nào có thì làm, thiếu thì ghi skipped */
    const fc = IKFK2.fingerChains(sc);
    for (const s of ['L', 'R']) {
      for (const f of FINGERS) {
        const label = `Ngón ${f} ${SIDE_VI(s)}`, ch = fc[s][f];
        if (!ch) { skipped.push({ chain: label, reason: 'rig không có xương ngón này' }); continue; }
        chains.push({ key: 'finger' + s + '_' + f, label, kind: 'finger', side: s, finger: f, solver: 'ccd',
          joints: ch.slice(), jointNames: ch.map(j => jname(sc, j)), blend: 1, pole: null, poleHow: '',
          limits: IKFK2.bendJoints(ch).map((j, i) => ({ joint: j, name: jname(sc, j), role: 'finger:' + f,
            lim: [0, FINGER_MAX[f][i], -30, 30, -30, 30], note: `gập đốt ${['gốc', 'giữa', 'ngọn'][i]} tối đa ${FINGER_MAX[f][i]}°` })) });
      }
    }
    /* cột sống: nhiều đoạn hông → ngực, FABRIK, FK mặc định (blend 0) */
    const sp = IKFK2.spineJoints(sc);
    if (!sp) skipped.push({ chain: 'Cột sống', reason: 'không nhận ra chuỗi hips → spine → chest' });
    else chains.push({ key: 'spine2', label: 'Cột sống (hông → ngực)', kind: 'spine', side: '', solver: 'fabrik',
      joints: sp.slice(), jointNames: sp.map(j => jname(sc, j)), blend: 0, pole: null, poleHow: 'không cần cực (FABRIK nhiều đoạn)',
      limits: limsFor(sp) });
    /* cổ–đầu: lookAt, FK mặc định (blend 0) */
    if (R.head == null) skipped.push({ chain: 'Cổ + đầu', reason: 'thiếu xương đầu (head)' });
    else { const joints = [R.neck, R.head].filter(j => j != null);
      chains.push({ key: 'neck2', label: 'Cổ + đầu (nhìn theo)', kind: 'neck', side: '', solver: 'look',
        joints, jointNames: joints.map(j => jname(sc, j)), blend: 0, pole: null, poleHow: 'không cần cực (lookAt)',
        limits: limsFor(joints) }); }
    const rt = detectRigType(sc);
    return { ok: true, rigType: rt.type, rigTypeLabel: rt.label, rigTypeVia: rt.via,
      joints: sc.joints.length, chains, skipped };
  }

  /* ---------------- 3 · cực: tính từ tư thế nghỉ ---------------- */
  /* pole cho chuỗi 2 xương = POSE.poleOf trên world nghỉ (khuỷu ra sau / gối ra
     trước theo bend); ngón tay = IKFK2.defaultPole (sau bàn tay). Trả về số cực
     đã tính được + danh sách chuỗi không có cực (spine/neck/toe là đúng thiết kế). */
  function computePoles(sc, chains, pose) {
    const p = pose || POSE.fromRest(sc), W0 = POSE.world(p);
    let n = 0;
    for (const c of chains) {
      if (c.kind === 'arm' || c.kind === 'leg') {
        try { const pole = POSE.poleOf(W0, { joints: c.joints.slice(-3), bend: c.bend }, sc);
          if (pole) { c.pole = pole.map(v => +v.toFixed(4)); c.poleHow = 'tư thế nghỉ · ' + (c.bend === 'back' ? 'sau khuỷu' : 'trước gối'); n++; } }
        catch (e) { c.pole = null; c.poleHow = 'không tính được cực: ' + e.message; }
      } else if (c.kind === 'finger') {
        try { const pole = IKFK2.defaultPole(sc, p, c.key);
          if (pole) { c.pole = pole.map(v => +v.toFixed(4)); c.poleHow = 'sau bàn tay (hướng lòng bàn tay ngược)'; n++; } }
        catch (e) { c.pole = null; c.poleHow = 'không tính được cực: ' + e.message; }
      }
    }
    return n;
  }
  /* kiểm tra hướng cực: khuỷu phải ra SAU (ngược hướng nhìn), gối ra TRƯỚC */
  function poleDirectionOK(sc, c) {
    if (!c.pole || (c.kind !== 'arm' && c.kind !== 'leg')) return null;
    const p = POSE.fromRest(sc), W = POSE.world(p), mid = c.joints[c.joints.length - 2];   // khuỷu / gối = khớp giữa của chuỗi 2 xương
    const F = POSE.frontOf(sc), d = M.sub(c.pole, M.m4pos(W[mid])), along = M.dot(M.norm(d), F);
    const wantFront = c.kind === 'leg';
    return { along: +along.toFixed(3), ok: wantFront ? along > 0.05 : along < -0.05,
      expect: wantFront ? 'ra trước gối' : 'ra sau khuỷu' };
  }

  /* ---------------- 4 · auto gen (1 lần bấm) ---------------- */
  function autoGen(sc, o = {}) {
    if (!sc || !sc.nodes) return { ok: false, missing: ['chưa có rig'] };
    if (!hasIKFK2()) return { ok: false, missing: ['module IKFK2 chưa nạp'] };
    const S = st(sc);
    if (S.applied) undo(sc);   // chạy lại = hoàn tác bản cũ rồi gen mới (idempotent)
    const before = { limits: sc.limits ? Object.keys(sc.limits).length : 0, live: IKFK2.liveList(sc).length };
    /* chụp trạng thái cũ để hoàn tác */
    const ik = IKFK2.st(sc);
    S.prev = { limits: clone(sc.limits) ?? null, fingerMax: clone(ik.fingerMax), neckLim: clone(ik.neckLim),
      spineLim: clone(ik.spineLim), blends: clone(ik.blends), poles: clone(ik.poles) };
    S.liveKeys = [];
    const det = detectChains(sc);
    if (!det.ok) return det;
    const pose = o.pose || POSE.fromRest(sc);
    computePoles(sc, det.chains, POSE.fromRest(sc));   // cực LUÔN tính từ tư thế nghỉ (ổn định giải phẫu), dù pose hiện tại đang ở frame nào
    const W = POSE.world(pose);
    let limitsSet = 0, liveAdded = 0, liveMiss = [];
    for (const c of det.chains) {
      /* giới hạn khớp → sc.limits (định dạng POSEX), đối xứng L/R theo cùng bảng */
      for (const L of c.limits) {
        if (c.kind === 'finger') {
          sc.limits = sc.limits || {};
          sc.limits[L.name] = L.lim.slice(); limitsSet++;
        } else {
          const r = IKFK2.setJointLimit(sc, L.joint, L.lim, { mirror: false });
          if (r.ok) limitsSet += r.joints.length;
        }
      }
      if (c.kind === 'finger') IKFK2.setFingerLimits(sc, c.side, c.finger, FINGER_MAX[c.finger].slice());
      if (c.kind === 'spine') IKFK2.setSpineLimits(sc, clone(SPINE_LIM));
      if (c.kind === 'neck') IKFK2.setNeckLimits(sc, clone(NECK_LIM));
      /* blend FK↔IK mặc định */
      IKFK2.setBlend(sc, c.key, c.blend);
      /* lớp IK sống cho tay/chân/ngón: ghim đích tại vị trí đầu mút hiện tại
         (không nhảy tư thế khi bật), cực đã tính ở trên */
      if (c.blend > 0 && (c.kind === 'arm' || c.kind === 'leg' || c.kind === 'finger')) {
        const end = c.joints[c.joints.length - 1];
        const r = IKFK2.liveAdd(sc, c.key, { blend: c.blend, pole: c.pole ? c.pole.slice() : null });
        if (r.ok) { r.entry.target = M.m4pos(W[end]); S.liveKeys.push(c.key); liveAdded++; }
        else liveMiss.push(c.key + ': ' + (r.missing || []).join('; '));
      }
      if (c.pole) IKFK2.st(sc).poles[c.key] = c.pole.slice();
    }
    const after = { limits: sc.limits ? Object.keys(sc.limits).length : 0, live: IKFK2.liveList(sc).length };
    S.applied = true;
    S.report = { ok: true, at: new Date().toISOString(), rigType: det.rigType, rigTypeLabel: det.rigTypeLabel,
      rigTypeVia: det.rigTypeVia, joints: det.joints, chains: det.chains, skipped: det.skipped,
      limitsSet, liveAdded, liveMiss, before, after };
    return S.report;
  }

  /* ---------------- 5 · hoàn tác auto gen ---------------- */
  function undo(sc) {
    const S = st(sc);
    if (!S.applied || !S.prev) return { ok: false, missing: ['chưa có auto gen nào để hoàn tác'] };
    const P = S.prev;
    for (const k of S.liveKeys) IKFK2.liveRemove(sc, k);
    if (P.limits == null) delete sc.limits; else sc.limits = clone(P.limits);
    const ik = IKFK2.st(sc);
    ik.fingerMax = clone(P.fingerMax); ik.neckLim = clone(P.neckLim); ik.spineLim = clone(P.spineLim);
    ik.blends = clone(P.blends); ik.poles = clone(P.poles);
    const restored = { limits: sc.limits ? Object.keys(sc.limits).length : 0, live: IKFK2.liveList(sc).length };
    S.applied = false; S.liveKeys = []; S.prev = null; S.report = null;
    return { ok: true, restored };
  }
  function isApplied(sc) { return !!(sc && sc.autogen && sc.autogen.applied); }
  function report(sc) { return (sc && sc.autogen && sc.autogen.report) || null; }
  function hasLive(sc) {
    if (!sc || !sc.autogen || !sc.autogen.applied) return false;
    return IKFK2.liveList(sc).some(c => sc.autogen.liveKeys.includes(c.key) && c.on && c.blend > 0 && c.target);
  }

  /* ---------------- 6 · bake IK → FK + kiểm chứng bằng BVH ---------------- */
  function bakeToClip(sc, anim, o = {}) {
    if (!sc || !anim) return { ok: false, missing: ['chưa có rig/clip'] };
    if (!hasIKFK2()) return { ok: false, missing: ['module IKFK2 chưa nạp'] };
    const n = IKFK2.bakeLive(sc, anim);
    if (!n) return { ok: false, missing: ['không có chuỗi IK sống nào đang ghim (bấm Auto Gen trước)'] };
    const js = [...new Set(IKFK2.liveList(sc).flatMap(c => c.joints))];
    return { ok: true, frames: n, joints: js.length, jointNames: js.map(j => jname(sc, j)) };
  }
  /* xuất BVH rồi đọc lại, so vị trí khớp theo tên ở vài frame — chứng minh góc
     khớp sau bake khớp với lúc IK đang bật (ngưỡng như test G trong trang:
     WARN > 1 mm, FAIL > 10 mm). */
  function verifyBakeBVH(sc, anim, o = {}) {
    if (!sc || !anim) return { ok: false, missing: ['chưa có rig/clip'] };
    if (typeof BVH === 'undefined') return { ok: false, missing: ['module BVH chưa nạp'] };
    const baked = bakeToClip(sc, anim);
    if (!baked.ok) return baked;
    const frames = o.frames || [0, Math.floor(anim.n / 2), anim.n - 1].filter((v, i, a) => a.indexOf(v) === i);
    let text;
    try { text = BVH.write(sc, anim, { scale: 1 }); } catch (e) { return { ok: false, missing: ['xuất BVH lỗi: ' + e.message] }; }
    let s;
    try { s = BVH.parse(text); } catch (e) { return { ok: false, missing: ['đọc lại BVH lỗi: ' + e.message] }; }
    const anB = s.anims && s.anims[0];
    if (!anB) return { ok: false, missing: ['BVH đọc lại không có clip'] };
    const nameB = new Map(s.nodes.map((n, i) => [n.name, i]));
    let worst = 0, sum = 0, cnt = 0, worstName = '';
    for (const k of frames) {
      const WA = SK.worldAt(sc, anim, k), WB = SK.worldAt(s, anB, Math.min(k, anB.n - 1));
      for (const j of sc.joints) { const jb = nameB.get(sc.nodes[j].name); if (jb == null) continue;
        const e = M.dist(M.m4pos(WA[j]), M.m4pos(WB[jb])); sum += e; cnt++;
        if (e > worst) { worst = e; worstName = sc.nodes[j].name + ' @f' + k; } }
    }
    const worstMm = worst * 1000, meanMm = cnt ? sum / cnt * 1000 : NaN;
    return { ok: worstMm <= 10, status: worstMm <= 1 ? 'PASS' : worstMm <= 10 ? 'WARN' : 'FAIL',
      worstMm: +worstMm.toFixed(3), meanMm: +meanMm.toFixed(3), worstName, frames,
      bakedFrames: baked.frames, detail: `BVH khứ hồi: lệch lớn nhất ${worstMm.toFixed(2)} mm (${worstName}), TB ${meanMm.toFixed(2)} mm` };
  }

  /* ---------------- 7 · preset tay sau auto gen ---------------- */
  /* HAND2 nếu có (preset mở rộng của Đội I), không thì IKFK2.fingerPreset.
     Trả về đúng dạng {ok, joints, missing, preset} để UI dùng chung. */
  function applyHandPreset(p, side, name) {
    if (hasHAND2() && typeof HAND2.applyPreset === 'function') {
      try { const r = HAND2.applyPreset(p, side, name); return { ...r, via: 'HAND2', preset: name }; }
      catch (e) { /* rơi xuống IKFK2 */ }
    }
    if (hasIKFK2()) { const r = IKFK2.fingerPreset(p, side, name); return { ...r, via: 'IKFK2', preset: name }; }
    return { ok: false, joints: [], missing: ['không có module tay nào (IKFK2/HAND2)'], preset: name };
  }
  function handPresets() {
    if (hasHAND2() && typeof HAND2.presets === 'function')
      return HAND2.presets().map(p => ({ key: p.key, label: p.label, via: 'HAND2' }));
    if (hasIKFK2()) return Object.entries(IKFK2.PRESETS).map(([k, v]) => ({ key: k, label: v.label, via: 'IKFK2' }));
    return [];
  }

  /* ---------------- 8 · tự kiểm (cho đội test) ---------------- */
  /* Chạy trên rig đang nạp: phát hiện chuỗi → auto gen → cực đúng hướng → giới
     hạn đã ghi → IK tay tới đích trong ngưỡng → preset tay → hoàn tác khôi phục
     đúng → bake + BVH khứ hồi. Khôi phục đúng trạng thái trước khi chạy. */
  function selfCheck(sc, o = {}) {
    if (!sc || !sc.nodes) return { pass: 0, fail: 1, checks: [{ name: 'Có rig để kiểm', st: 'FAIL', value: 'sc null', detail: '' }] };
    const checks = [];
    const row = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value: String(value), detail }); };
    const wasApplied = isApplied(sc);
    if (wasApplied) undo(sc);   // về trạng thái sạch trước khi đo (autoGen bên dưới tự undo lại nếu còn)
    const prevLimits = clone(sc.limits) ?? null, prevLive = IKFK2.liveList(sc).map(c => c.key);
    try {
      const det = detectChains(sc);
      row('Phát hiện loại rig', det.rigType !== 'unknown' ? 'PASS' : 'WARN', det.rigTypeLabel + ' (' + det.rigTypeVia + ')', det.joints + ' khớp');
      const byKind = k => det.chains.filter(c => c.kind === k).length;
      row('Phát hiện đủ chuỗi tay/chân', byKind('arm') === 2 && byKind('leg') === 2 ? 'PASS' : 'FAIL',
        `tay ${byKind('arm')}/2 · chân ${byKind('leg')}/2`, det.skipped.filter(s => /Tay|Chân/.test(s.chain)).map(s => s.chain + ': ' + s.reason).join('; ') || 'đủ');
      row('Phát hiện cột sống + cổ', byKind('spine') === 1 && byKind('neck') === 1 ? 'PASS' : 'FAIL',
        `cột sống ${byKind('spine')}/1 · cổ ${byKind('neck')}/1`, '');
      const fingers = byKind('finger');
      row('Phát hiện ngón tay', fingers > 0 ? 'PASS' : 'INFO', fingers + '/10 ngón có xương',
        fingers === 0 ? 'rig không có xương ngón — đúng thiết kế, các mục ngón sẽ báo thiếu' : 'ngón thiếu: ' + det.skipped.filter(s => s.chain.startsWith('Ngón')).map(s => s.chain).join(', '));
      const rep = autoGen(sc, { pose: POSE.fromRest(sc) });
      if (!rep.ok) { row('Auto gen chạy được', 'FAIL', (rep.missing || []).join('; '), ''); }
      else {
        row('Auto gen chạy được', 'PASS', `${rep.chains.length} chuỗi · ${rep.limitsSet} giới hạn · ${rep.liveAdded} lớp sống`, `bỏ qua ${rep.skipped.length} chuỗi`);
        let poleBad = [];
        for (const c of rep.chains) { const d = poleDirectionOK(sc, c); if (d && !d.ok) poleBad.push(c.label + ' (cực lệch ' + d.along + ', cần ' + d.expect + ')'); }
        row('Cực khuỷu/gối đúng hướng', poleBad.length ? 'FAIL' : 'PASS',
          poleBad.length ? poleBad.length + ' cực sai' : 'khuỷu ra sau · gối ra trước', poleBad.join('; '));
        const limN = sc.limits ? Object.keys(sc.limits).length : 0;
        const distinctLim = new Set(rep.chains.flatMap(c => c.limits.map(L => L.name))).size;
        row('Giới hạn đã ghi vào sc.limits', limN >= distinctLim ? 'PASS' : 'FAIL',
          limN + ' mục trong sc.limits · cần ≥ ' + distinctLim, 'định dạng POSEX [x0,x1,y0,y1,z0,z1]');
        /* IK tay tới đích: đích trong tầm với (80% độ dài tay) theo hướng ra
           trước + lên so với tay nghỉ — twoBone giải tích phải về < 5 mm */
        const R = SK.roles(sc);
        if (R.hand_L != null && R.upperarm_L != null && R.lowerarm_L != null) {
          const p = POSE.fromRest(sc), W = POSE.world(p);
          const Sh = M.m4pos(W[R.upperarm_L]), Ha = M.m4pos(W[R.hand_L]), El = M.m4pos(W[R.lowerarm_L]);
          const l1 = M.dist(Sh, El), l2 = M.dist(El, Ha);
          const dir = M.norm(M.add(M.add(M.norm(M.sub(Ha, Sh)), M.scl(POSE.frontOf(sc), 0.5)), [0, 0.3, 0]));
          const T = M.add(Sh, M.scl(dir, 0.8 * (l1 + l2)));
          const r = POSE.twoBone(p, R.upperarm_L, R.lowerarm_L, R.hand_L, T, null, { keepEnd: true });
          row('IK tay tới đích trong ngưỡng', r.err <= 0.005 ? 'PASS' : 'FAIL', (r.err * 1000).toFixed(1) + ' mm', 'đích = 80% tầm với tay, hướng ra trước + lên');
        } else row('IK tay tới đích trong ngưỡng', 'FAIL', 'thiếu tay trái', '');
        /* preset tay sau auto gen */
        if (fingers > 0) {
          const p = POSE.fromRest(sc), r = applyHandPreset(p, 'L', 'fist');
          const bent = r.joints ? r.joints.length : 0;
          row('Preset tay (nắm đấm) áp được sau auto gen', bent > 0 ? 'PASS' : 'FAIL',
            bent + ' khớp chạm · qua ' + (r.via || '?'), (r.missing || []).join('; '));
        } else row('Preset tay (nắm đấm) áp được sau auto gen', 'INFO', 'rig không có ngón — bỏ qua', 'hòa thượng mẫu chỉ có ngón trỏ nên preset chỉ chạm ngón trỏ');
        /* hoàn tác khôi phục đúng */
        const u = undo(sc);
        const limOK = JSON.stringify(sc.limits ?? null) === JSON.stringify(prevLimits);
        const liveOK = JSON.stringify(IKFK2.liveList(sc).map(c => c.key)) === JSON.stringify(prevLive);
        row('Hoàn tác khôi phục limits + lớp sống', u.ok && limOK && liveOK ? 'PASS' : 'FAIL',
          `limits ${limOK ? 'khớp' : 'LỆCH'} · live ${liveOK ? 'khớp' : 'LỆCH'}`, u.ok ? '' : (u.missing || []).join('; '));
        /* bake + BVH khứ hồi (trên clip tạm 12 frame ở tư thế nghỉ) */
        autoGen(sc, { pose: POSE.fromRest(sc) });
        const tmp = POSE.restAnim(sc, 12, 30, 'AUTOGEN_selfcheck');
        const v = verifyBakeBVH(sc, tmp);
        row('Bake IK → FK rồi xuất BVH đọc lại đúng góc', v.ok ? v.status : 'FAIL',
          v.worstMm != null ? `lệch lớn nhất ${v.worstMm} mm` : (v.missing || []).join('; '), v.detail || '');
        undo(sc);
      }
    } catch (e) {
      row('selfCheck chạy trọn vẹn', 'FAIL', e.message, (e.stack || '').split('\n').slice(1, 2).join(' '));
      try { if (isApplied(sc)) undo(sc); } catch (e2) { /* bỏ qua */ }
    }
    if (wasApplied && !isApplied(sc)) { try { autoGen(sc, { pose: POSE.fromRest(sc) }); } catch (e) { /* bỏ qua */ } }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, warn: checks.filter(c => c.st === 'WARN').length, info: checks.filter(c => c.st === 'INFO').length, checks };
  }

  return { detectRigType, detectChains, computePoles, poleDirectionOK,
    autoGen, undo, isApplied, report, hasLive, bakeToClip, verifyBakeBVH,
    applyHandPreset, handPresets, selfCheck,
    FINGER_MAX, NECK_LIM, SPINE_LIM, limitFor };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AUTOGEN = AUTOGEN;
