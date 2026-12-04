"use strict";
/* ===================================================================================
   26_ikfk2.js — IK / FK MỞ RỘNG (Đội B, v7): ngón tay · chân · thân · cổ
   Module IKFK2 — logic thuần (không chạm DOM), dùng lại solver của POSE (twoBone /
   fabrik / ccd / lookAt), giới hạn khớp của POSEX (ghi vào sc.limits để A.post kẹp
   sẵn khi kéo FK/IK), gương / chép dán của POSE. Mọi hàm đều kiểm tra xương tồn
   tại trước khi dùng: thiếu thì trả { ok:false, missing:[...] } chứ không crash.
   Ghi clip: các hàm nhận pose p (đã sample từ clip) rồi ghi bằng POSE.writeFrame /
   POSE.propagate qua A.quickEdit (UI) hoặc IKFK2.bakeToClip / applyClip.
   =================================================================================== */
const IKFK2 = (() => {
  const hasPOSEX = () => typeof POSEX !== 'undefined';
  const hasCTRL = () => typeof CTRL !== 'undefined';
  const hasRIG = () => typeof RIG !== 'undefined';

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) {
    if (!sc.ikfk2) sc.ikfk2 = {
      fingerMax: { Index: [90, 100, 70], Middle: [90, 100, 70], Ring: [90, 100, 70], Pinky: [90, 100, 70], Thumb: [50, 60, 50] },
      neckLim: { bend: [-30, 30], side: [-45, 45], twist: [-60, 60] },   // gập ±30° · nghiêng ±45° · xoay ±60°
      spineLim: { bend: [-15, 40], side: [-25, 25], twist: [-30, 30] },
      blends: {}, poles: {}, live: [], spreadMax: 15,
    };
    return sc.ikfk2;
  }
  const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  const FINGER_RE = /(thumb|index|middle|ring|pinky)/i;
  const PRESETS = {
    fist: { label: 'Nắm đấm', v: { Index: 1, Middle: 1, Ring: 1, Pinky: 1, Thumb: 0.85 } },
    straight: { label: 'Duỗi thẳng', v: { Index: 0, Middle: 0, Ring: 0, Pinky: 0, Thumb: 0 } },
    point: { label: 'Chỉ tay', v: { Index: 0, Middle: 1, Ring: 1, Pinky: 1, Thumb: 0.6 } },
    sword: { label: 'Cầm kiếm', v: { Index: 0.85, Middle: 0.9, Ring: 0.9, Pinky: 0.85, Thumb: 0.7 } },
    ok: { label: 'OK', v: { Index: 0.55, Middle: 0.95, Ring: 0.95, Pinky: 0.95, Thumb: 0.55 } },
    pray: { label: 'Chắp tay (ngón duỗi)', v: { Index: 0.05, Middle: 0.05, Ring: 0.05, Pinky: 0.05, Thumb: 0.15 } },
  };
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  const sidesOf = s => s === 'both' ? ['L', 'R'] : [s];

  /* giải tham chiếu xương: số (node index) | tên vai trò ('hand_L') | tên node */
  function resolveJoint(sc, ref) {
    if (ref == null) return null;
    if (typeof ref === 'number') return sc.joints.includes(ref) ? ref : null;
    const R = SK.roles(sc);
    if (R[ref] != null) return R[ref];
    const j = sc.nodes.findIndex(n => n.name === ref || n.canon === ref);
    return j >= 0 && sc.joints.includes(j) ? j : null;
  }
  function mirrorJoint(sc, j) {
    if (!hasRIG() || j == null) return j;
    const mm = RIG.mirrorMap(sc), k = sc.joints.indexOf(j);
    return k >= 0 ? sc.joints[mm[k]] : j;
  }
  const roleName = (sc, j) => { const R = SK.roles(sc); return Object.keys(R).find(r => R[r] === j) || sc.nodes[j].name; };

  /* ---------------- mô tả rig: xương nào có / thiếu ---------------- */
  function fingerChains(sc) {
    const R = SK.roles(sc), out = { L: {}, R: {} };
    for (const s of ['L', 'R']) {
      const hand = R['hand_' + s]; if (hand == null) continue;
      for (const k of sc.nodes[hand].children.filter(c => sc.joints.includes(c))) {
        const m = sc.nodes[k].name.match(FINGER_RE); if (!m) continue;
        const fn = cap(m[1]); if (out[s][fn]) continue;
        const chain = [k]; let c = k;
        for (;;) { const ch = sc.nodes[c].children.filter(x => sc.joints.includes(x) && FINGER_RE.test(sc.nodes[x].name)); if (!ch.length) break; c = ch[0]; chain.push(c); }
        out[s][fn] = chain;
      }
    }
    return out;
  }
  /* đốt gập được = 3 khớp đầu của chuỗi (khớp cuối là đầu mút, không xoay) */
  const bendJoints = chain => chain.slice(0, Math.min(3, chain.length));
  function describe(sc) {
    const R = SK.roles(sc), fc = fingerChains(sc);
    const fingers = { L: Object.keys(fc.L), R: Object.keys(fc.R) };
    const miss = [];
    for (const s of ['L', 'R']) for (const f of FINGERS) if (!fc[s][f]) miss.push(`ngón ${f} ${s === 'L' ? 'trái' : 'phải'}`);
    const toe = { L: R.toe_L != null, R: R.toe_R != null };
    if (!toe.L) miss.push('ngón chân trái (toe_L)'); if (!toe.R) miss.push('ngón chân phải (toe_R)');
    const sp = spineJoints(sc);
    return { fingers, fingerCount: fingers.L.length + fingers.R.length, toe, spine: sp ? sp.map(j => sc.nodes[j].name) : null,
      neck: R.neck != null, head: R.head != null, hips: R.hips != null,
      arms: ['L', 'R'].map(s => R['upperarm_' + s] != null && R['hand_' + s] != null),
      legs: ['L', 'R'].map(s => R['upperleg_' + s] != null && R['foot_' + s] != null),
      missing: miss };
  }
  function missingLines(sc) {
    const d = describe(sc), out = [];
    if (!d.fingerCount) out.push('Rig này không có xương ngón tay — mục ngón tay sẽ báo thiếu, các mục khác vẫn dùng được.');
    else if (d.missing.some(m => m.startsWith('ngón'))) out.push('Rig chỉ có ngón: ' + (d.fingers.L.concat(d.fingers.R).join(', ') || '—') + ' — ngón thiếu sẽ báo rõ khi dùng.');
    if (!d.toe.L || !d.toe.R) out.push('Rig này không có xương ngón chân (toe) — gập ngón chân / nhón quanh mũi sẽ báo thiếu.');
    if (!d.spine) out.push('Rig này không nhận ra chuỗi cột sống (hips → spine → chest) — mục thân sẽ báo thiếu.');
    if (!d.neck || !d.head) out.push('Rig này thiếu xương cổ/đầu — mục cổ sẽ báo thiếu.');
    return out;
  }

  /* ---------------- hình học bàn tay ---------------- */
  /* hướng lòng bàn tay: từ gốc ngón giữa tới gốc ngón cái, bỏ thành phần dọc ngón */
  function palmDir(sc, p, side, W) {
    W = W || POSE.world(p);
    const fc = fingerChains(sc)[side];
    const mid = fc.Middle, th = fc.Thumb, idx = fc.Index;
    const fdirOf = ch => { const a = M.m4pos(W[ch[0]]), b = M.m4pos(W[ch[ch.length - 1]]); return M.norm(M.sub(b, a)); };
    let fdir = null, pd = null, how = '';
    if (mid && th) { fdir = fdirOf(mid); pd = M.sub(M.m4pos(W[th[0]]), M.m4pos(W[mid[0]])); how = 'ngón cái'; }
    else if (idx) { fdir = fdirOf(idx); pd = M.scl(POSE.frontOf(sc), -1); how = 'ước lượng (chỉ có ngón trỏ)'; }
    else return { ok: false, missing: ['không có ngón để xác định hướng lòng bàn tay'] };
    pd = M.sub(pd, M.scl(fdir, M.dot(pd, fdir)));
    if (M.len(pd) < 1e-6) return { ok: false, missing: ['không xác định được hướng lòng bàn tay'] };
    return { ok: true, dir: M.norm(pd), fdir, how };
  }
  const chainDir = (W, ch) => M.norm(M.sub(M.m4pos(W[ch[ch.length - 1]]), M.m4pos(W[ch[0]])));
  /* trục gập của ngón: cố định theo khung bàn tay (không đổi khi các đốt đã gập).
     axRest = fdir_nghỉ × palmDir_nghỉ, rồi xoay theo xoay hiện tại của bàn tay. */
  function curlAxis(sc, p, side, chain) {
    const W = POSE.world(p), W0 = SK.worldRest(sc), R = SK.roles(sc);
    const hand = R['hand_' + side]; if (hand == null) return null;
    const prest = POSE.fromRest(sc);
    const pdr = palmDir(sc, prest, side); if (!pdr.ok) return null;
    const axRest = M.norm(M.cross(chainDir(W0, chain), pdr.dir));
    if (M.len(axRest) < 1e-6) return null;
    const dR = M.m3mul(M.m4rot3(W[hand]), M.m3T(M.m4rot3(W0[hand])));
    return { axis: M.norm(M.m3v(dR, axRest)), palm: M.norm(M.m3v(dR, pdr.dir)) };
  }

  /* ---------------- 1 · NGÓN TAY ---------------- */
  function setFingerCurl(p, side, finger, curl, o = {}) {
    const sc = p.sc, fc = fingerChains(sc), touched = [], missing = [];
    const spread = o.spread ?? 0;
    for (const s of sidesOf(side)) {
      const names = finger === 'all' ? Object.keys(fc[s]) : [cap(finger)];
      for (const fn of names) {
        const ch = fc[s][fn];
        if (!ch) { missing.push(`ngón ${fn} ${s === 'L' ? 'trái' : 'phải'}`); continue; }
        const ca = curlAxis(sc, p, s, ch); if (!ca) { missing.push(`không xác định được trục gập ngón ${fn} ${s === 'L' ? 'trái' : 'phải'}`); continue; }
        const bj = bendJoints(ch), max = (o.max || st(sc).fingerMax[fn] || [90, 100, 70]);
        // xoè: xoay đốt gốc quanh trục lòng bàn tay (ngón trỏ về phía cái, ngón út ra xa)
        if (spread) { const lat = M.norm(M.cross(ca.palm, chainDir(POSE.world(p), ch)));
          const Wc = POSE.world(p);
          const th = fc[s].Thumb && fc[s].Middle ? M.dot(M.sub(M.m4pos(Wc[fc[s].Thumb[0]]), M.m4pos(Wc[fc[s].Middle[0]])), lat) : 0;
          const sgn = th >= 0 ? 1 : -1, k = { Index: 1, Middle: 0.1, Ring: -0.6, Pinky: -1.2, Thumb: 0 }[fn] ?? 0;
          if (k) { POSE.rotateWorld(p, bj[0], ca.palm, spread * st(sc).spreadMax * k * sgn * M.D2R); touched.push(bj[0]); } }
        // gập: cả 3 đốt xoay quanh CÙNG trục khung bàn tay (đầu ngón đi về phía lòng bàn tay)
        bj.forEach((j, i) => { const ang = M.clamp(curl, 0, 1) * max[i];
          if (Math.abs(ang) > 1e-9) { POSE.rotateWorld(p, j, ca.axis, ang * M.D2R); touched.push(j); } });
      }
    }
    return { ok: !missing.length || touched.length > 0, joints: [...new Set(touched)], missing };
  }
  function fingerPreset(p, side, name) {
    const pr = PRESETS[name]; if (!pr) return { ok: false, missing: ['tư thế không có: ' + name] };
    const sc = p.sc, fc = fingerChains(sc), touched = [], missing = [];
    for (const s of sidesOf(side)) for (const [fn, v] of Object.entries(pr.v)) {
      if (!fc[s][fn]) { missing.push(`ngón ${fn} ${s === 'L' ? 'trái' : 'phải'}`); continue; }
      const r = setFingerCurl(p, s, fn, v); touched.push(...r.joints);
    }
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing, preset: name };
  }
  /* góc gập từng đốt (độ): góc xoay của khớp so với tư thế nghỉ (đo bằng quaternion tương đối) */
  function fingerCurlAngles(p, side, finger) {
    const sc = p.sc, ch = fingerChains(sc)[side]?.[cap(finger)];
    if (!ch) return { ok: false, missing: [`ngón ${cap(finger)} ${side === 'L' ? 'trái' : 'phải'}`] };
    const angles = bendJoints(ch).map(j => { const q = M.qmul(M.qconj(sc.nodes[j].r), p.r[j]); return 2 * Math.acos(M.clamp(Math.abs(q[3]), 0, 1)) * M.R2D; });
    return { ok: true, angles };
  }
  function clampFingers(sc, p, side) {
    const fc = fingerChains(sc); let n = 0, maxEx = 0;
    for (const s of sidesOf(side)) for (const fn of Object.keys(fc[s])) {
      const ch = fc[s][fn], bj = bendJoints(ch), max = st(sc).fingerMax[fn] || [90, 100, 70];
      const r = fingerCurlAngles(p, s, fn); if (!r.ok) continue;
      const ca = curlAxis(sc, p, s, ch); if (!ca) continue;
      bj.forEach((j, i) => { const ex = r.angles[i] - max[i]; if (ex <= 0.5) return;
        POSE.rotateWorld(p, j, ca.axis, -ex * M.D2R); n++; maxEx = Math.max(maxEx, ex); });
    }
    return { clamped: n, maxExcess: maxEx };
  }
  function setFingerLimits(sc, side, finger, maxArr) {
    const s = st(sc); if (side === 'both') { for (const sd of ['L', 'R']) if (finger === 'all') for (const f of FINGERS) s.fingerMax[f] = maxArr.slice(); else s.fingerMax[cap(finger)] = maxArr.slice(); }
    else if (finger === 'all') for (const f of FINGERS) s.fingerMax[f] = maxArr.slice();
    else s.fingerMax[cap(finger)] = maxArr.slice();
    return { ok: true, max: maxArr.slice() };
  }
  /* IK từng ngón: ccd mặc định; twoBone = 2 đốt đầu + đốt cuối hướng theo đích */
  function fingerIK(p, side, finger, T, o = {}) {
    const sc = p.sc, ch = fingerChains(sc)[side]?.[cap(finger)];
    if (!ch) return { ok: false, missing: [`ngón ${cap(finger)} ${side === 'L' ? 'trái' : 'phải'}`] };
    const solver = o.solver || 'ccd', bj = bendJoints(ch), tip = ch[ch.length - 1];
    let res;
    if (solver === 'twoBone' && bj.length >= 3) {
      res = POSE.twoBone(p, bj[0], bj[1], bj[2], T, o.pole || null, { keepEnd: false });
      // đốt cuối theo: xoay đốt ngọn để đầu ngón hướng tới đích
      const W = POSE.world(p), dNow = M.sub(M.m4pos(W[tip]), M.m4pos(W[bj[2]])), dWant = M.sub(T, M.m4pos(W[bj[2]]));
      if (M.len(dNow) > 1e-9 && M.len(dWant) > 1e-9) { const ax = M.norm(M.cross(dNow, dWant));
        if (M.len(ax) > 1e-6) { const ang = Math.acos(M.clamp(M.dot(M.norm(dNow), M.norm(dWant)), -1, 1)); POSE.rotateWorld(p, bj[2], ax, ang); } }
      res = { ...res, err: M.dist(M.m4pos(POSE.world(p)[tip]), T) };
    } else if (solver === 'fabrik') res = POSE.fabrik(p, ch, T, { keepEnd: false });
    else res = POSE.ccd(p, ch, T, { iters: o.iters ?? 40 });
    if (o.pole) alignPole(p, ch, o.pole);
    return { ok: true, err: res.err, solver, joints: ch };
  }
  /* xoay mặt phẳng gập về phía cực: xoay khớp gốc quanh trục gốc→đầu mút */
  function alignPole(p, chain, pole) {
    const W = POSE.world(p), root = chain[0], mid = chain[Math.min(1, chain.length - 1)], tip = chain[chain.length - 1];
    const ax = M.norm(M.sub(M.m4pos(W[tip]), M.m4pos(W[root]))); if (M.len(ax) < 1e-9) return 0;
    const proj = v => M.sub(v, M.scl(ax, M.dot(v, ax)));
    const cur = proj(M.sub(M.m4pos(W[mid]), M.m4pos(W[root]))), want = proj(M.sub(pole, M.m4pos(W[root])));
    if (M.len(cur) < 1e-9 || M.len(want) < 1e-9) return 0;
    const cn = M.norm(cur), wn = M.norm(want);
    let ang = Math.acos(M.clamp(M.dot(cn, wn), -1, 1)); if (M.dot(M.cross(cn, wn), ax) < 0) ang = -ang;
    if (Math.abs(ang) > 1e-6) POSE.rotateWorld(p, root, ax, ang);
    return ang * M.R2D;
  }
  function mirrorFingers(p, from) {
    const sc = p.sc, to = from === 'L' ? 'R' : 'L', m = POSE.mirrorPose(p);
    const fc = fingerChains(sc), touched = [], missing = [];
    for (const fn of Object.keys(fc[to])) { const ch = fc[to][fn]; if (!fc[from][fn]) { missing.push(`ngón ${fn} ${from === 'L' ? 'trái' : 'phải'} (không có để soi)`); continue; }
      for (const j of ch) { p.r[j] = m.r[j]; p.t[j] = m.t[j]; touched.push(j); } }
    return { ok: touched.length > 0, joints: touched, missing };
  }
  /* cực mặc định của 1 chuỗi: vị trí khớp giữa + hướng lòng bàn tay / mặt phẳng gập */
  function defaultPole(sc, p, key) {
    const W = POSE.world(p), d = chains(sc)[key];
    if (!d) return null;
    if (d.type === 'two') return POSE.poleOf(W, d, sc);
    if (d.type === 'finger') { const pd = palmDir(sc, p, d.side); const mid = d.joints[Math.min(1, d.joints.length - 1)];
      return pd.ok ? M.add(M.m4pos(W[mid]), M.scl(pd.dir, -0.05)) : M.m4pos(W[mid]); }
    const mid = d.joints[Math.floor(d.joints.length / 2)]; return M.m4pos(W[mid]);
  }

  /* ---------------- 2 · CHÂN: ngón chân, lăn bàn chân, IK chân ---------------- */
  function legChain(sc, side) {
    const R = SK.roles(sc);
    if (R['upperleg_' + side] == null || R['lowerleg_' + side] == null || R['foot_' + side] == null)
      return { ok: false, missing: [`chân ${side === 'L' ? 'trái' : 'phải'} thiếu xương đùi/cẳng chân/bàn chân`] };
    return { ok: true, joints: [R['upperleg_' + side], R['lowerleg_' + side], R['foot_' + side]] };
  }
  function legIK(p, side, T, o = {}) {
    const sc = p.sc, lc = legChain(sc, side);
    if (!lc.ok) return lc;
    const solver = o.solver || 'twoBone';
    let res;
    if (solver === 'twoBone') res = POSE.twoBone(p, ...lc.joints, T, o.pole || null, { keepEnd: o.keepEnd !== false, twist: o.twist ?? 0 });
    else res = (solver === 'ccd' ? POSE.ccd : POSE.fabrik)(p, lc.joints, T, { keepEnd: o.keepEnd !== false });
    return { ok: true, err: res.err, reached: res.reached, solver, joints: lc.joints };
  }
  /* khung bàn chân: hướng mũi chân + trục ngang (X local của bàn chân) */
  function footFrame(sc, p, side, W) {
    W = W || POSE.world(p); const R = SK.roles(sc);
    if (R['foot_' + side] == null) return { ok: false, missing: [`bàn chân ${side === 'L' ? 'trái' : 'phải'}`] };
    const ankle = M.m4pos(W[R['foot_' + side]]);
    let tip = null;
    if (R['toe_' + side] != null) { const ch = sc.nodes[R['toe_' + side]].children.filter(c => sc.joints.includes(c)); tip = M.m4pos(W[ch.length ? ch[0] : R['toe_' + side]]); }
    if (!tip) tip = M.add(ankle, M.scl(POSE.frontOf(sc), 0.1 * (SK.height(sc).h || 1)));
    const footDir = M.norm(M.sub(tip, ankle));
    const lat = M.norm(M.cross([0, 1, 0], footDir));
    return { ok: true, ankle, tip, footDir, lat, foot: R['foot_' + side], toe: R['toe_' + side] ?? null };
  }
  /* gập/duỗi ngón chân: deg > 0 = gập xuống (nhón), deg < 0 = gập lên */
  function toeFlex(p, side, deg) {
    const sc = p.sc, R = SK.roles(sc);
    if (R['toe_' + side] == null) return { ok: false, missing: [`ngón chân ${side === 'L' ? 'trái' : 'phải'} (toe_${side})`] };
    const ff = footFrame(sc, p, side); if (!ff.ok) return ff;
    POSE.rotateWorld(p, R['toe_' + side], ff.lat, deg * M.D2R);
    return { ok: true, joints: [R['toe_' + side]], deg };
  }
  /* lăn bàn chân theo pha bước: 0 = gót chạm (mũi ngóc) · 0.5 = bàn phẳng · 1 = nhón mũi (gót nhấc) */
  function footRoll(p, side, phase, o = {}) {
    const sc = p.sc, R = SK.roles(sc), ph = M.clamp(phase, 0, 1);
    const lift = o.lift ?? 0.04, pitchMax = o.pitch ?? 25, toeAt = o.toeAt ?? 0.7, toeMax = o.toeMax ?? 30;
    const ff = footFrame(sc, p, side); if (!ff.ok) return ff;
    let raised = 0;
    if (ph > 0.5 && R['foot_' + side] != null) { // nhấc gót: kéo cổ chân lên bằng IK chân
      const T = M.add(ff.ankle, [0, lift * (ph - 0.5) * 2, 0]);
      const r = legIK(p, side, T, { solver: o.solver || 'twoBone', pole: o.pole || null, keepEnd: true });
      if (r.ok) raised = lift * (ph - 0.5) * 2;
    }
    const W = POSE.world(p), ff2 = footFrame(sc, p, side, W);
    const pitch = (ph - 0.5) * 2 * pitchMax;   // − = mũi ngóc (gót chạm), + = mũi chúc (nhón)
    POSE.rotateWorld(p, R['foot_' + side], ff2.lat, pitch * M.D2R);
    let toe = 0;
    if (ph > toeAt && R['toe_' + side] != null) { toe = (ph - toeAt) / (1 - toeAt) * toeMax; toeFlex(p, side, toe); }
    return { ok: true, joints: [R['foot_' + side], ...(R['toe_' + side] != null ? [R['toe_' + side]] : [])], phase: ph, pitch, raised, toe };
  }
  /* nhón quanh mũi / xoay quanh gót: xoay bàn chân quanh điểm tựa, cổ chân đi theo bằng IK chân */
  function footPivot(p, side, deg, o = {}) {
    const sc = p.sc, R = SK.roles(sc), point = o.point || 'toe';
    const ff = footFrame(sc, p, side); if (!ff.ok) return ff;
    const footLen = M.dist(ff.ankle, ff.tip) || 0.1;
    const pivot = point === 'heel' ? M.add(ff.ankle, M.scl(ff.footDir, -0.3 * footLen)) : ff.tip;
    const A2 = M.add(pivot, M.m3v(M.axisAngle(ff.lat, deg * M.D2R), M.sub(ff.ankle, pivot)));
    const r = legIK(p, side, A2, { solver: o.solver || 'twoBone', pole: o.pole || null, keepEnd: true });
    if (!r.ok) return r;
    POSE.rotateWorld(p, R['foot_' + side], ff.lat, deg * M.D2R);
    return { ok: true, joints: [R['foot_' + side]], deg, point, pivot };
  }

  /* ---------------- 3 · THÂN: cột sống nhiều đoạn ---------------- */
  function spineJoints(sc) {
    const R = SK.roles(sc);
    if (R.hips == null || R.spine == null) return null;
    const top = R.chest ?? R.spine, js = new Set(sc.joints), out = [];
    let j = top;
    while (j != null) { if (js.has(j)) out.unshift(j); if (j === R.hips) break; j = sc.nodes[j].parent; }
    if (!out.length || out[0] !== R.hips) return null;
    return out;
  }
  function spineIK(p, T, o = {}) {
    const sc = p.sc, ch = spineJoints(sc);
    if (!ch) return { ok: false, missing: ['chuỗi cột sống (hips → spine → chest)'] };
    const res = (o.solver === 'ccd' ? POSE.ccd : POSE.fabrik)(p, ch, T, { keepEnd: o.keepEnd ?? false });
    return { ok: true, err: res.err, iters: res.iters, joints: ch };
  }
  /* gập/nghiêng/xoắn thân: chia đều các đoạn cột sống, kẹp theo giới hạn thân */
  function spineBend(p, o = {}) {
    const sc = p.sc, ch = spineJoints(sc);
    if (!ch) return { ok: false, missing: ['chuỗi cột sống (hips → spine → chest)'] };
    const L = st(sc).spineLim;
    const bend = M.clamp(o.bend ?? 0, L.bend[0], L.bend[1]), side = M.clamp(o.side ?? 0, L.side[0], L.side[1]), twist = M.clamp(o.twist ?? 0, L.twist[0], L.twist[1]);
    const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F)), up = [0, 1, 0], n = ch.length;
    for (const j of ch) { if (twist) POSE.rotateWorld(p, j, up, twist / n * M.D2R); if (side) POSE.rotateWorld(p, j, F, side / n * M.D2R); if (bend) POSE.rotateWorld(p, j, lat, bend / n * M.D2R); }
    return { ok: true, joints: ch, applied: { bend, side, twist } };
  }
  function setSpineLimits(sc, lim) { Object.assign(st(sc).spineLim, lim); return { ok: true, lim: st(sc).spineLim }; }
  /* xoay ngực ngược chiều chân theo pha dáng đi (phase 0..1) — dùng cho 1 frame */
  function chestCounterPose(p, amp, phase) {
    const sc = p.sc, R = SK.roles(sc), chest = R.chest ?? R.spine;
    if (chest == null) return { ok: false, missing: ['ngực (chest/spine)'] };
    POSE.rotateWorld(p, chest, [0, 1, 0], -amp * Math.sin(2 * Math.PI * M.clamp(phase, 0, 1)) * M.D2R);
    return { ok: true, joints: [chest] };
  }
  /* xoay ngực ngược chân cho cả clip: đo góc vung chân trái từng frame, ngực xoay ngược tỉ lệ gain, kẹp ±amp */
  function chestCounter(sc, anim, o = {}) {
    const R = SK.roles(sc), chest = R.chest ?? R.spine;
    if (chest == null) return { ok: false, missing: ['ngực (chest/spine)'] };
    if (R.upperleg_L == null || R.lowerleg_L == null) return { ok: false, missing: ['chân trái (upperleg_L/lowerleg_L)'] };
    const amp = o.amp ?? 15, gain = o.gain ?? 0.6, F = POSE.frontOf(sc);
    let maxTw = 0;
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k), W = POSE.world(p);
      const hip = M.m4pos(W[R.upperleg_L]), knee = M.m4pos(W[R.lowerleg_L]);
      const d = M.norm(M.sub(knee, hip));
      const swing = Math.atan2(M.dot(d, F), -d[1]) * M.R2D;   // + = chân đưa ra trước
      const tw = M.clamp(-gain * swing, -amp, amp);
      if (Math.abs(tw) > 0.1) { POSE.rotateWorld(p, chest, [0, 1, 0], tw * M.D2R); maxTw = Math.max(maxTw, Math.abs(tw)); }
      POSE.writeFrame(anim, k, p, [chest]);
    }
    return { ok: true, frames: anim.n, maxTwist: maxTw };
  }

  /* ---------------- 4 · CỔ / ĐẦU ---------------- */
  function neckLookAt(p, T, o = {}) {
    const sc = p.sc, R = SK.roles(sc);
    if (R.head == null) return { ok: false, missing: ['đầu (head)'] };
    const w = o.weight ?? 1, share = o.neckShare ?? 0.35;
    if (R.neck != null) POSE.lookAt(p, R.neck, T, w * share);
    POSE.lookAt(p, R.head, T, w * (R.neck != null ? 1 - share : 1));
    return { ok: true, joints: [R.neck, R.head].filter(j => j != null) };
  }
  function neckBend(p, o = {}) {
    const sc = p.sc, R = SK.roles(sc);
    if (R.head == null) return { ok: false, missing: ['đầu (head)'] };
    const L = st(sc).neckLim;
    const bend = M.clamp(o.bend ?? 0, L.bend[0], L.bend[1]), side = M.clamp(o.side ?? 0, L.side[0], L.side[1]), twist = M.clamp(o.twist ?? 0, L.twist[0], L.twist[1]);
    const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F)), up = [0, 1, 0];
    const js = [R.neck, R.head].filter(j => j != null), share = R.neck != null ? [0.4, 0.6] : [1];
    js.forEach((j, i) => { const s = share[i]; if (twist) POSE.rotateWorld(p, j, up, twist * s * M.D2R); if (side) POSE.rotateWorld(p, j, F, side * s * M.D2R); if (bend) POSE.rotateWorld(p, j, lat, bend * s * M.D2R); });
    return { ok: true, joints: js, applied: { bend, side, twist } };
  }
  function setNeckLimits(sc, lim) {
    const s = st(sc); Object.assign(s.neckLim, lim);
    const R = SK.roles(sc), L = s.neckLim;
    // ghi vào sc.limits theo đúng định dạng POSEX: [X gập, Y xoắn, Z nghiêng]
    sc.limits = sc.limits || {};
    const arr = [L.bend[0], L.bend[1], L.twist[0], L.twist[1], L.side[0], L.side[1]];
    for (const j of [R.neck, R.head]) if (j != null) sc.limits[sc.nodes[j].name] = arr.slice();
    return { ok: true, lim: { ...s.neckLim } };
  }
  function clampNeck(sc, p) { return clampJoints(sc, p, [SK.roles(sc).neck, SK.roles(sc).head].filter(j => j != null)); }

  /* ---------------- 5 · CHUNG: cực, giới hạn khớp, trộn FK↔IK, lớp sống ---------------- */
  function chains(sc) {
    const out = {}, R = SK.roles(sc), base = POSE.chainsOf(sc);
    for (const [k, c] of Object.entries(base)) out[k] = { ...c, key: k, solver: c.type === 'two' ? 'twoBone' : 'fabrik' };
    const fc = fingerChains(sc);
    for (const s of ['L', 'R']) for (const fn of Object.keys(fc[s])) {
      const key = 'finger' + s + '_' + fn;
      out[key] = { key, label: `Ngón ${fn} ${s === 'L' ? 'trái' : 'phải'}`, type: 'finger', joints: fc[s][fn], side: s, finger: fn, solver: 'ccd' };
    }
    const sp = spineJoints(sc);
    if (sp) out.spine2 = { key: 'spine2', label: 'Cột sống (hông → ngực)', type: 'fabrik', joints: sp, solver: 'fabrik' };
    if (R.head != null) out.neck2 = { key: 'neck2', label: 'Cổ + đầu (nhìn theo)', type: 'look', joints: [R.head], solver: 'look' };
    return out;
  }
  function setBlend(sc, key, v) { st(sc).blends[key] = M.clamp(v, 0, 1); return { ok: true, key, blend: st(sc).blends[key] }; }
  function getBlend(sc, key) { return st(sc).blends[key] ?? 1; }
  /* giải 1 chuỗi rồi trộn FK↔IK theo blend của chuỗi (0 = giữ FK, 1 = IK hẳn) */
  function solveBlended(p, desc, T, pole, o = {}) {
    const sc = p.sc, blend = o.blend ?? getBlend(sc, desc.key);
    if (blend <= 0) return { ok: true, blended: 0, joints: desc.joints };
    const p0 = POSE.clone(p);
    let res;
    if (desc.type === 'two') res = POSE.twoBone(p, ...desc.joints, T, pole, { keepEnd: o.keepEnd !== false, twist: o.twist ?? 0 });
    else if (desc.type === 'look') { POSE.lookAt(p, desc.joints[0], T, o.weight ?? 1); res = { err: 0 }; }
    else if (desc.type === 'finger') { const r = fingerIK(p, desc.side, desc.finger, T, { solver: o.solver || 'ccd', pole }); res = { err: r.err ?? 0 }; }
    else res = ((o.solver === 'ccd' ? POSE.ccd : POSE.fabrik)(p, desc.joints, T, { keepEnd: o.keepEnd ?? false }));
    if (blend < 1) for (const j of desc.joints) p.r[j] = M.qslerp(p0.r[j], p.r[j], blend);
    return { ok: true, blended: blend, err: res.err, reached: res.reached, joints: desc.joints };
  }
  /* giới hạn khớp: ghi vào sc.limits (định dạng POSEX [x0,x1,y0,y1,z0,z1]) để A.post tự kẹp;
     mirror=true: sửa một bên thì bên kia theo */
  function setJointLimit(sc, ref, lim, o = {}) {
    const j = resolveJoint(sc, ref);
    if (j == null) return { ok: false, missing: ['không tìm thấy xương: ' + ref] };
    const arr = Array.isArray(lim) ? lim.slice() : [lim.x[0], lim.x[1], lim.y[0], lim.y[1], lim.z[0], lim.z[1]];
    sc.limits = sc.limits || {};
    const js = [j];
    if (o.mirror !== false) { const m = mirrorJoint(sc, j); if (m !== j) js.push(m); }
    for (const jj of js) sc.limits[sc.nodes[jj].name] = arr.slice();
    return { ok: true, joints: js, lim: arr };
  }
  function getJointLimit(sc, ref) {
    const j = resolveJoint(sc, ref); if (j == null) return null;
    if (sc.limits && sc.limits[sc.nodes[j].name]) return sc.limits[sc.nodes[j].name];
    if (hasPOSEX()) { const r = roleName(sc, j); return POSEX.LIMITS[r] || null; }
    return null;
  }
  function freeJointLimit(sc, ref, o = {}) {
    const j = resolveJoint(sc, ref); if (j == null) return { ok: false, missing: ['không tìm thấy xương: ' + ref] };
    const js = [j]; if (o.mirror !== false) { const m = mirrorJoint(sc, j); if (m !== j) js.push(m); }
    if (sc.limits) for (const jj of js) delete sc.limits[sc.nodes[jj].name];
    return { ok: true, joints: js };
  }
  /* kẹp pose vào giới hạn (dùng POSEX khi có, không thì kẹp Euler cục bộ) */
  function clampJoints(sc, p, joints) {
    if (hasPOSEX()) return POSEX.clampPose(sc, p, joints);
    let n = 0, deg = 0;
    for (const j of joints || sc.joints) {
      const L = getJointLimit(sc, j); if (!L) continue;
      const e = POSE.localEuler(p, j);
      const c = e.map((v, i) => M.clamp(v, L[i * 2], L[i * 2 + 1]));
      const d = c.reduce((s, v, i) => s + Math.abs(v - e[i]), 0);
      if (d > 1e-6) { POSE.setLocalEuler(p, j, c); n++; deg += d; }
    }
    return { joints: n, deg };
  }
  function clampClip(sc, anim) {
    if (hasPOSEX()) return POSEX.clampClip(sc, anim);
    let n = 0; for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); const r = clampJoints(sc, p); if (r.joints) { POSE.writeFrame(anim, k, p); n += r.joints; } } return n;
  }
  /* ---- lớp IK sống riêng của IKFK2 (cùng hình dạng entry với A.U.layer để đội tích hợp gộp được) ---- */
  function liveAdd(sc, key, o = {}) {
    const d = chains(sc)[key]; if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const s = st(sc);
    if (s.live.some(c => c.key === key)) return { ok: false, missing: ['chuỗi đã ghim: ' + key] };
    const e = { key, label: d.label, type: d.type === 'finger' ? 'fabrik' : d.type, joints: d.joints.slice(), side: d.side, finger: d.finger,
      on: true, blend: o.blend ?? 1, target: o.target || null, pole: o.pole || null, keepEnd: true, solver: o.solver || d.solver };
    s.live.push(e); return { ok: true, entry: e };
  }
  function liveRemove(sc, key) { const s = st(sc), i = s.live.findIndex(c => c.key === key); if (i < 0) return false; s.live.splice(i, 1); return true; }
  function liveList(sc) { return st(sc).live; }
  function liveOn(sc) { return st(sc).live.filter(c => c.on && c.blend > 0 && c.target); }
  function evalLive(sc, anim, f, base) {
    const p = base || POSE.sample(sc, anim, f), live = liveOn(sc);
    if (!live.length) return p;
    for (const c of live) {
      const p0 = POSE.clone(p);
      if (c.type === 'look') POSE.lookAt(p, c.joints[0], c.target, 1);
      else if (c.finger) { const r = fingerIK(p, c.side, c.finger, c.target, { solver: c.solver === 'twoBone' ? 'twoBone' : 'ccd', pole: c.pole }); if (!r.ok) continue; }
      else POSE.solveChain(p, c, c.target, c.pole, { keepEnd: c.keepEnd, solver: c.solver });
      if (c.blend < 1) for (const j of c.joints) p.r[j] = M.qslerp(p0.r[j], p.r[j], c.blend);
    }
    return p;
  }
  function bakeLive(sc, anim) {
    const live = liveOn(sc); if (!live.length) return 0;
    const js = [...new Set(live.flatMap(c => c.joints))];
    for (let k = 0; k < anim.n; k++) { const p = evalLive(sc, anim, k); POSE.writeFrame(anim, k, p, js); }
    return anim.n;
  }
  /* đưa các chuỗi sống của IKFK2 vào bảng IK sẵn có (A.U.layer) — đội tích hợp gọi khi cần */
  function pushLiveToApp(sc) {
    const A = (typeof window !== 'undefined' && window.BVHAPP) ? window.BVHAPP : null;
    if (!A || !A.U) return { ok: false, missing: ['A.U chưa sẵn sàng'] };
    let n = 0;
    for (const c of st(sc).live) { if (A.U.layer.some(x => x.key === c.key)) continue; A.U.layer.push({ ...c, joints: c.joints.slice() }); n++; }
    return { ok: true, added: n };
  }
  /* ---- ghi vào clip ---- */
  function bakeToClip(sc, anim, pBefore, pAfter, joints, o = {}) {
    const k = o.frame ?? 0, mode = o.mode || 'frame', radius = o.radius ?? 6;
    POSE.writeFrame(anim, k, pAfter, joints);
    const touched = POSE.propagate(anim, k, pBefore, pAfter, joints, mode, radius);
    return { ok: true, frame: k, mode, touched };
  }
  /* áp fn(p, k) cho mọi frame của clip (UI tự chụp snapshot để hoàn tác) */
  function applyClip(sc, anim, fn, joints) {
    const js = joints || sc.joints;
    for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); fn(p, k); POSE.writeFrame(anim, k, p, js); }
    return { ok: true, frames: anim.n };
  }

  return { st, FINGERS, PRESETS, resolveJoint, mirrorJoint, describe, missingLines, fingerChains, bendJoints,
    palmDir, curlAxis, setFingerCurl, fingerPreset, fingerCurlAngles, clampFingers, setFingerLimits, fingerIK, alignPole, mirrorFingers, defaultPole,
    legChain, legIK, footFrame, toeFlex, footRoll, footPivot,
    spineJoints, spineIK, spineBend, setSpineLimits, chestCounterPose, chestCounter,
    neckLookAt, neckBend, setNeckLimits, clampNeck,
    chains, setBlend, getBlend, solveBlended,
    setJointLimit, getJointLimit, freeJointLimit, clampJoints, clampClip,
    liveAdd, liveRemove, liveList, liveOn, evalLive, bakeLive, pushLiveToApp,
    bakeToClip, applyClip };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.IKFK2 = IKFK2;
