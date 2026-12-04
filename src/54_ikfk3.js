"use strict";
/* ===================================================================================
   54_ikfk3.js — IK / FK MỞ RỘNG TIẾP (Đội Q, v7): IK toàn thân · co giãn · snap ·
   tay nắm xoay được · nhiều chuỗi cùng lúc · IK mềm · blend keyframe · ghim IK ·
   pole vector · thông số solver · auto-IK theo chuỗi.
   Module IKFK3 — logic thuần (không chạm DOM), xây TRÊN API đã có, không viết lại:
   - Solver cấp thấp: POSE.twoBone / fabrik / ccd / lookAt / solveChain / setWorldRot /
     rotateWorld / setWorldPos / writeFrame / sample / world / clone.
   - Chuỗi + cực + blend 1 frame: IKFK2.chains / solveBlended / defaultPole / st.poles.
   - Tay nắm + preset: HAND2.applyPreset / wristTwistDeg (guard nếu chưa có),
     không thì IKFK2.fingerPreset.
   - Phát hiện chuỗi: AUTOGEN.detectChains (guard nếu chưa có).
   Mọi hàm kiểm tra xương tồn tại trước khi dùng: thiếu thì trả
   { ok:false, missing:[...] } chứ không crash. Rig hòa thượng mẫu chỉ có ngón
   trỏ 2 bên + ToeBase: các tính năng ngón tay graceful (báo thiếu, không crash);
   rig chibi đủ 10 ngón thì làm đủ.
   Co giãn (stretchy IK) là xoay-thuần (đổi góc khớp qua twoBone maxReach>1 hoặc
   FABRIK kéo dài): KHÔNG đổi độ dài xương lúc nghỉ, nên về lại độ dài nghỉ ngay
   khi đích về trong tầm — không cần bước khôi phục riêng.
   Trạng thái theo scene: sc.ikfk3 = { solver, autoIK, targets, poles, blendKeys,
   pins, fkPose, lastSolve } — chỉ chạy khi người dùng dùng tab IK/FK mới
   (55_ui_ikfk3.js); không đổi hành vi mặc định của IK cũ.
   =================================================================================== */
const IKFK3 = (() => {
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasHAND2 = () => typeof HAND2 !== 'undefined';
  const hasAUTOGEN = () => typeof AUTOGEN !== 'undefined';

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) {
    if (!sc.ikfk3) sc.ikfk3 = {
      solver: { twoBone: { iters: 1, tol: 0.001 }, fabrik: { iters: 30, tol: 0.0001 }, ccd: { iters: 40, tol: 0.0001 } },
      autoIK: {},            // key -> true/false (mặc định: tắt hết — không tự giải)
      targets: {},           // key -> [x,y,z] đích IK đã lưu (snap FK→IK đặt ở đây)
      gripRot: {},           // key ('armL'/'armR') -> quat thế giới của tay nắm
      poles: {},             // key -> [x,y,z] cực đã lưu theo chuỗi (đồng bộ sang IKFK2.poles)
      blendKeys: {},         // key -> [{f, blend}] đã sắp theo frame
      pins: {},              // key -> [{f0, f1, target, pole}]
      fkPose: {},            // key -> {r:{j:quat}, t:{j:vec}} tư thế FK đã snap từ IK
      stretched: {},         // key -> hệ số co giãn đang áp trên pose (để về độ dài nghỉ)
      lastSolve: null,       // {solver, iters, err, tol, at}
    };
    return sc.ikfk3;
  }
  const clamp01 = v => M.clamp(v == null ? 0 : v, 0, 1);
  const jname = (sc, j) => sc.nodes[j] ? sc.nodes[j].name : ('#' + j);

  /* ---------------- mô tả chuỗi (dùng IKFK2.chains, fallback POSE.chainsOf) ---------------- */
  function chains(sc) {
    if (hasIKFK2()) return IKFK2.chains(sc);
    const out = {}, base = POSE.chainsOf(sc);
    for (const [k, c] of Object.entries(base)) out[k] = { ...c, key: k, solver: c.type === 'two' ? 'twoBone' : 'fabrik' };
    return out;
  }
  function descOf(sc, key) {
    const d = chains(sc)[key];
    if (d) return d;
    if (key === 'hips' && SK.roles(sc).hips != null) return { key: 'hips', label: 'Hông', type: 'hips', joints: [SK.roles(sc).hips], solver: 'none' };
    if (key === 'head' && SK.roles(sc).head != null) return { key: 'head', label: 'Đầu nhìn theo', type: 'look', joints: [SK.roles(sc).head], solver: 'look' };
    return null;
  }
  function restLen(sc, desc) {
    const W0 = SK.worldRest(sc);
    let L = 0;
    for (let i = 0; i < desc.joints.length - 1; i++) L += M.dist(M.m4pos(W0[desc.joints[i]]), M.m4pos(W0[desc.joints[i + 1]]));
    return L;
  }
  function endPos(p, desc) { const W = POSE.world(p); return M.m4pos(W[desc.joints[desc.joints.length - 1]]); }
  function rootPos(p, desc) { const W = POSE.world(p); return M.m4pos(W[desc.joints[0]]); }

  /* ---------------- giải 1 chuỗi qua đúng solver + ghi lastSolve ---------------- */
  /* o: {solver, pole, keepEnd, maxReach, iters, tol, twist} — iters/tol mặc định
     lấy từ bảng solver đã chỉnh (mục 10); twoBone là giải tích nên iters luôn 1. */
  function solveOne(p, desc, T, pole, o = {}) {
    const sc = p.sc, S = st(sc);
    const solver = o.solver || desc.solver || (desc.type === 'two' ? 'twoBone' : desc.type === 'look' ? 'look' : 'fabrik');
    const P = S.solver[solver] || {};
    const iters = o.iters ?? P.iters, tol = o.tol ?? P.tol ?? 0.001;
    let res = { err: 0, iters: 1 };
    if (desc.type === 'look') { POSE.lookAt(p, desc.joints[0], T, o.weight ?? 1); res = { err: 0, iters: 1 }; }
    else if (desc.type === 'two') res = POSE.twoBone(p, ...desc.joints, T, pole || null, { keepEnd: o.keepEnd !== false, twist: o.twist ?? 0, maxReach: o.maxReach ?? 0.99999 });
    else if (desc.type === 'finger' && hasIKFK2()) { const r = IKFK2.fingerIK(p, desc.side, desc.finger, T, { solver: solver === 'twoBone' ? 'twoBone' : 'ccd', pole: pole || null, iters }); res = { err: r.err ?? 0, iters: 1 }; }
    else if (solver === 'ccd') res = POSE.ccd(p, desc.joints, T, { iters, tol });
    else res = POSE.fabrik(p, desc.joints, T, { iters, tol, keepEnd: o.keepEnd ?? false });
    const err = res.err != null ? res.err : M.dist(endPos(p, desc), T);
    S.lastSolve = { solver, iters: res.iters != null ? res.iters : 1, err, tol, at: Date.now() };
    return { ok: true, err, iters: S.lastSolve.iters, solver, reached: err <= tol, joints: desc.joints };
  }
  function getLastSolve(sc) { return st(sc).lastSolve; }

  /* ---------------- 10 · THÔNG SỐ SOLVER + AUTO-IK ---------------- */
  function setSolverParams(sc, solver, o = {}) {
    const S = st(sc);
    if (!S.solver[solver]) return { ok: false, missing: ['solver không có: ' + solver + ' (twoBone/fabrik/ccd)'] };
    if (o.iters != null) S.solver[solver].iters = Math.max(1, Math.round(o.iters));
    if (o.tol != null) S.solver[solver].tol = Math.max(1e-6, o.tol);
    return { ok: true, solver, params: { ...S.solver[solver] } };
  }
  function getSolverParams(sc, solver) { return solver ? { ...st(sc).solver[solver] } : JSON.parse(JSON.stringify(st(sc).solver)); }
  function setAutoIK(sc, key, on) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key] };
    st(sc).autoIK[key] = !!on;
    return { ok: true, key, on: !!on };
  }
  function isAutoIK(sc, key) { return !!st(sc).autoIK[key]; }
  function autoIKKeys(sc) { return Object.keys(st(sc).autoIK).filter(k => st(sc).autoIK[k]); }
  /* áp auto-IK lên 1 pose (chỉ chuỗi đang bật + đã có đích lưu): dùng cho hook
     phát lại của đội tích hợp (xem HOOK_SPEC) hoặc nướng cả clip. */
  function applyAutoIK(p, sc) {
    const S = st(sc), keys = autoIKKeys(sc), touched = [], missing = [];
    for (const key of keys) {
      const T = S.targets[key]; if (!T) { missing.push(key + ': chưa có đích (snap FK→IK hoặc đặt đích trước)'); continue; }
      const d = descOf(sc, key); if (!d) { missing.push('không có chuỗi: ' + key); continue; }
      const r = solveOne(p, d, T, S.poles[key] || (hasIKFK2() ? IKFK2.st(sc).poles[key] : null) || null, {});
      if (r.ok) touched.push(...r.joints);
    }
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing };
  }
  function applyAutoIKToClip(sc, anim) {
    const keys = autoIKKeys(sc);
    if (!keys.length) return { ok: false, frames: 0, missing: ['không có chuỗi nào bật auto-IK'] };
    const js = [...new Set(keys.flatMap(k => (descOf(sc, k) || { joints: [] }).joints))];
    for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); applyAutoIK(p, sc); POSE.writeFrame(anim, k, p, js); }
    return { ok: true, frames: anim.n, chains: keys, joints: js.length };
  }

  /* ---------------- 9 · POLE VECTOR ---------------- */
  function setPole(sc, key, pole) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key] };
    if (!pole || pole.length !== 3 || pole.some(v => !Number.isFinite(v))) return { ok: false, missing: ['cực phải là [x, y, z] số'] };
    const v = pole.map(x => +x.toFixed(4));
    st(sc).poles[key] = v.slice();
    if (hasIKFK2()) IKFK2.st(sc).poles[key] = v.slice();   // đồng bộ để IKFK2.live + UI cũ thấy
    const live = hasIKFK2() ? IKFK2.liveList(sc).find(c => c.key === key) : null;
    if (live) live.pole = v.slice();
    return { ok: true, key, pole: v };
  }
  function getPole(sc, key) {
    const S = st(sc);
    if (S.poles[key]) return S.poles[key].slice();
    if (hasIKFK2() && IKFK2.st(sc).poles[key]) return IKFK2.st(sc).poles[key].slice();
    return null;
  }
  /* cực mặc định (tính từ tư thế hiện tại) hoặc cực đã lưu — dùng cho UI số */
  function poleOrDefault(sc, p, key) {
    const saved = getPole(sc, key);
    if (saved) return { pole: saved, how: 'đã lưu' };
    if (!hasIKFK2()) return { pole: null, how: 'không có IKFK2 để tính cực mặc định' };
    const d = IKFK2.defaultPole(sc, p, key);
    return d ? { pole: d, how: 'mặc định (tính từ tư thế hiện tại)' } : { pole: null, how: 'chuỗi này không có cực mặc định' };
  }
  /* dịch cực theo delta — dùng cho kéo pole trên viewport (hook, xem HOOK_SPEC) */
  function nudgePole(sc, key, delta) {
    const cur = getPole(sc, key);
    if (!cur) return { ok: false, missing: ['chuỗi ' + key + ' chưa có cực (đặt cực mặc định trước)'] };
    return setPole(sc, key, [cur[0] + delta[0], cur[1] + delta[1], cur[2] + delta[2]]);
  }
  /* dữ liệu vẽ tay cầm cực trên viewport: cực + khớp giữa + gốc + đầu mút */
  function poleHandleInfo(sc, p, key) {
    const d = descOf(sc, key); if (!d) return null;
    const pole = getPole(sc, key); if (!pole) return null;
    const W = POSE.world(p);
    return { key, pole: pole.slice(), root: M.m4pos(W[d.joints[0]]),
      mid: M.m4pos(W[d.joints[Math.min(1, d.joints.length - 1)]]), tip: M.m4pos(W[d.joints[d.joints.length - 1]]) };
  }
  function exportPoles(sc) { return JSON.stringify(st(sc).poles, null, 1); }
  function importPoles(sc, json) {
    let o; try { o = JSON.parse(json); } catch (e) { return { ok: false, missing: ['JSON cực không hợp lệ: ' + e.message] }; }
    let n = 0; for (const [k, v] of Object.entries(o)) { const r = setPole(sc, k, v); if (r.ok) n++; }
    return { ok: true, applied: n };
  }

  /* ---------------- 3 · SNAP IK↔FK ---------------- */
  /* góc Euler cục bộ từng khớp (độ) — dùng để so khớp snap ±1° */
  function jointAnglesDeg(p, joints) {
    const out = {};
    for (const j of joints) out[jname(p.sc, j)] = POSE.localEuler(p, j).map(v => +v.toFixed(2));
    return out;
  }
  /* FK khớp IK: tư thế IK đang có (pose p) được lưu làm tư thế FK của chuỗi
     (góc khớp đọc từ nghiệm IK rồi ghi sang kho FK); pose không đổi hình. */
  function snapIKtoFK(p, key) {
    const sc = p.sc, d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const snap = { r: {}, t: {} };
    for (const j of d.joints) { snap.r[j] = p.r[j].slice(); snap.t[j] = p.t[j].slice(); }
    st(sc).fkPose[key] = snap;
    return { ok: true, key, joints: d.joints.slice(), anglesDeg: jointAnglesDeg(p, d.joints), note: 'FK đã khớp tư thế IK hiện tại (góc đã lưu vào kho FK của chuỗi)' };
  }
  /* IK khớp FK: đặt đích IK tại vị trí đầu mút FK hiện tại (bật IK lên sẽ không
     nhảy tư thế) + lưu đích để auto-IK / giải toàn thân dùng. */
  function snapFKtoIK(p, key) {
    const sc = p.sc, d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const T = endPos(p, d);
    st(sc).targets[key] = T.slice();
    if (d.type === 'two' || d.type === 'fabrik') { const W = POSE.world(p); const mid = d.joints[Math.min(1, d.joints.length - 1)];
      if (!getPole(sc, key) && hasIKFK2()) { const pole = IKFK2.defaultPole(sc, p, key); if (pole) setPole(sc, key, pole); } }
    return { ok: true, key, target: T.map(v => +v.toFixed(4)), joints: d.joints.slice(), note: 'Đích IK đã đặt tại đầu mút FK hiện tại' };
  }
  function snapIKtoFKAll(p) {
    const out = [], missing = [];
    for (const key of Object.keys(chains(p.sc))) { const r = snapIKtoFK(p, key); r.ok ? out.push(key) : missing.push(...r.missing); }
    return { ok: out.length > 0, chains: out, missing };
  }
  function snapFKtoIKAll(p) {
    const out = [], missing = [];
    for (const key of Object.keys(chains(p.sc))) { const r = snapFKtoIK(p, key); r.ok ? out.push(key) : missing.push(...r.missing); }
    return { ok: out.length > 0, chains: out, missing, targets: Object.fromEntries(out.map(k => [k, st(p.sc).targets[k]])) };
  }
  /* đặt đích IK cho 1 chuỗi (UI nhập số / lấy từ xương chọn) */
  function setTarget(sc, key, target, o = {}) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key] };
    if (!target || target.length !== 3 || target.some(v => !Number.isFinite(v))) return { ok: false, missing: ['đích phải là [x, y, z] số'] };
    st(sc).targets[key] = target.map(v => +v.toFixed(4));
    if (o.pole) setPole(sc, key, o.pole);
    if (o.gripRot) st(sc).gripRot[key] = o.gripRot.slice();
    return { ok: true, key, target: st(sc).targets[key] };
  }
  function getTarget(sc, key) { const t = st(sc).targets[key]; return t ? t.slice() : null; }

  /* ---------------- 2 · IK CO GIÃN ---------------- */
  /* Đích vượt tầm: tay/chân dài ra tới hệ số stretch (mặc định tối đa 130% độ
     dài nghỉ). Về trong tầm thì maxReach về 0.99999 → độ dài nghỉ như cũ.
     QUAN TRỌNG: xoay thuần (twoBone/FABRIK) KHÔNG BAO GIỜ dài ra được — độ dài
     thế giới của đoạn xương luôn = |t| cục bộ. Nên co giãn thật phải scale t
     cục bộ của từng khớp con (độ dài đoạn vào nó) sau khi giải hướng thẳng về
     đích. t được trả về nghỉ ở đầu mỗi lần gọi (trừ hông) nên đích về trong
     tầm là về lại độ dài nghỉ ngay, không cần bước khôi phục riêng. */
  function resetStretch(p, key) {
    const sc = p.sc, d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    for (let i = 1; i < d.joints.length; i++) p.t[d.joints[i]] = sc.nodes[d.joints[i]].t.slice();
    if (st(sc).stretched) delete st(sc).stretched[key];
    return { ok: true, key };
  }
  function stretchIK(p, key, T, o = {}) {
    const sc = p.sc, d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    if (d.type === 'look' || d.type === 'hips') return { ok: false, missing: ['chuỗi ' + key + ' không co giãn được (nhìn theo / hông)'] };
    if (d.type === 'finger') return { ok: false, missing: ['ngón tay không co giãn (chuỗi quá ngắn)'] };
    const rest = restLen(sc, d), maxStretch = o.maxStretch ?? 1.3;
    resetStretch(p, key);   // về độ dài nghỉ trước khi giải (trừ hông — gốc chuỗi giữ nguyên)
    const root = rootPos(p, d), dist = M.dist(root, T);
    const want = M.clamp(dist / rest, 1, maxStretch);
    const stretched = dist > rest;
    let res;
    if (stretched) {
      // giải hướng thẳng về đích kẹp ở tầm tối đa, rồi scale t từng đoạn theo hệ số
      const dir = M.norm(M.sub(T, root)), Tdir = M.add(root, M.scl(dir, rest * want));
      if (d.type === 'two') res = solveOne(p, d, Tdir, o.pole || getPole(sc, key) || null, { ...o, maxReach: 0.99999, keepEnd: o.keepEnd !== false });
      else res = solveOne(p, d, Tdir, o.pole || getPole(sc, key) || null, o);
      for (let i = 1; i < d.joints.length; i++) { const j = d.joints[i]; p.t[j] = M.scl(sc.nodes[j].t, want); }
      st(sc).stretched[key] = want;
    } else if (d.type === 'two') res = solveOne(p, d, T, o.pole || getPole(sc, key) || null, { ...o, maxReach: 0.99999, keepEnd: o.keepEnd !== false });
    else res = solveOne(p, d, T, o.pole || getPole(sc, key) || null, o);
    const end = endPos(p, d), worldLen = M.dist(root, end);
    return { ok: true, key, err: M.dist(end, T), restLen: +rest.toFixed(4), dist: +dist.toFixed(4),
      stretch: stretched ? +want.toFixed(3) : 1, stretched, maxStretch,
      worldLen: +worldLen.toFixed(4), reached: M.dist(end, T) <= (o.tol ?? st(sc).solver[res.solver]?.tol ?? 0.005) };
  }

  /* ---------------- 6 · IK MỀM ---------------- */
  /* Gần giới hạn tầm với: đích hiệu dụng mềm dần theo vùng mềm soft (tỉ lệ độ dài
     chi, mặc định 10% độ dài đoạn cuối ≈ 10% độ dài chi) — không pop khi đích
     vừa chạm tầm với. Ngoài tầm thì đích hiệu dụng dừng ở độ dài nghỉ. */
  function softIK(p, key, T, o = {}) {
    const sc = p.sc, d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    if (d.type === 'look' || d.type === 'hips' || d.type === 'finger') return { ok: false, missing: ['chuỗi ' + key + ' không dùng soft IK'] };
    const rest = restLen(sc, d), soft = o.soft ?? 0.1, softLen = Math.max(o.softLen ?? rest * soft, 1e-4);
    const root = rootPos(p, d), dir = M.norm(M.sub(T, root)), dist = M.dist(root, T);
    let deff = dist, inSoft = false;
    if (dist > rest - softLen) {
      inSoft = true;
      const t = M.clamp((dist - (rest - softLen)) / softLen, 0, 1);
      deff = (rest - softLen) + softLen * (2 * t - t * t);   // liên tục tại biên, đạo hàm → 0 khi chạm tầm
    }
    const Teff = M.add(root, M.scl(dir, deff));
    const res = solveOne(p, d, Teff, o.pole || getPole(sc, key) || null, { ...o, maxReach: 0.99999 });
    return { ok: true, key, err: M.dist(endPos(p, d), T), effErr: res.err, dist: +dist.toFixed(4),
      restLen: +rest.toFixed(4), softLen: +softLen.toFixed(4), inSoft, deff: +deff.toFixed(4), effectiveTarget: Teff.map(v => +v.toFixed(4)) };
  }

  /* ---------------- 4 · TAY NẮM IK XOAY ĐƯỢC ---------------- */
  /* Đo xoắn cổ tay (độ) quanh trục cẳng tay — cùng công thức HAND2.wristTwistDeg */
  function wristTwistDeg(p, side) {
    if (hasHAND2() && typeof HAND2.wristTwistDeg === 'function') { const v = HAND2.wristTwistDeg(p, side); if (v != null) return v; }
    const sc = p.sc, R = SK.roles(sc), l = R['lowerarm_' + side], h = R['hand_' + side];
    if (l == null || h == null) return null;
    const W0 = SK.worldRest(sc), W = POSE.world(p);
    const Rf0 = M.m4rot3(W0[l]), Rh0 = M.m4rot3(W0[h]);
    const q0 = M.qmul(M.qconj(M.m32q(Rf0)), M.m32q(Rh0));
    const ax = M.norm(M.m3v(M.m3T(Rf0), M.sub(M.m4pos(W0[h]), M.m4pos(W0[l]))));
    const qr = M.qmul(M.qconj(M.m32q(M.m4rot3(W[l]))), M.m32q(M.m4rot3(W[h])));
    const dq = M.qmul(qr, M.qconj(q0));
    const a = 2 * Math.atan2(M.dot([dq[0], dq[1], dq[2]], ax), dq[3]) * M.R2D;
    return ((a + 180) % 360 + 360) % 360 - 180;
  }
  /* Đích IK của tay có cả vị trí + hướng xoay (quat thế giới, hoặc eulerDeg XYZ
     theo độ). Xoay tay nắm thì bàn tay xoay theo; cổ tay theo trong giới hạn
     maxWristTwist (mặc định 30° — cùng ngưỡng HAND2). Dùng được cùng preset tay:
     o.preset = tên preset HAND2/IKFK2 (vd. 'sword'), áp sau khi xoay nắm. */
  function rotatableGrip(p, side, T, rot, o = {}) {
    const sc = p.sc, R = SK.roles(sc), key = 'arm' + side;
    const d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có tay ' + (side === 'L' ? 'trái' : 'phải')] };
    const hand = R['hand_' + side], lower = R['lowerarm_' + side];
    if (hand == null) return { ok: false, missing: ['bàn tay ' + side] };
    const maxTwist = o.maxWristTwist ?? 30;
    // 1) IK tay tới vị trí (giữ hướng bàn tay cũ trước đã)
    const r = solveOne(p, d, T, o.pole || getPole(sc, key) || null, { ...o, keepEnd: true });
    if (!r.ok) return r;
    // 2) hướng nắm mong muốn -> quat thế giới
    let Rw = null;
    if (rot && rot.length === 4) Rw = M.q2m3(M.qnorm(rot));
    else if (rot && rot.length === 3) Rw = M.eulerToM3('XYZ', rot);   // độ, cùng quy ước POSE.setLocalEuler
    else if (rot == null) Rw = null;
    let twistDeg = wristTwistDeg(p, side), applied = null;
    if (Rw) {
      const w = o.weight ?? 1;
      const W = POSE.world(p), cur = M.m4rot3(W[hand]);
      const target = w >= 1 ? Rw : M.q2m3(M.qslerp(M.m32q(cur), M.m32q(Rw), w));
      POSE.setWorldRot(p, hand, target);
      st(sc).gripRot[key] = M.m32q(target).slice();
      // 3) kẹp xoắn cổ tay: xoay bàn tay ngược quanh trục cẳng tay phần vượt giới hạn
      twistDeg = wristTwistDeg(p, side);
      if (twistDeg != null && Math.abs(twistDeg) > maxTwist && lower != null) {
        const W2 = POSE.world(p);
        const ax = M.norm(M.sub(M.m4pos(W2[hand]), M.m4pos(W2[lower])));
        POSE.rotateWorld(p, hand, ax, (Math.abs(twistDeg) - maxTwist) * (twistDeg > 0 ? -1 : 1) * M.D2R);
        twistDeg = wristTwistDeg(p, side);
      }
      applied = M.m32q(target).map(v => +v.toFixed(4));
    }
    // 4) preset tay (nếu có) — ngón gập theo kiểu cầm nắm, không động hướng nắm
    let presetRes = null;
    if (o.preset) {
      if (hasHAND2() && typeof HAND2.applyPreset === 'function') presetRes = HAND2.applyPreset(p, side, o.preset, {});
      else if (hasIKFK2()) presetRes = IKFK2.fingerPreset(p, side, o.preset);
      if (presetRes && !presetRes.ok && !(presetRes.joints && presetRes.joints.length)) presetRes = { ...presetRes, note: 'preset áp được 0 khớp (rig thiếu ngón?)' };
    }
    const err = M.dist(endPos(p, d), T);
    return { ok: true, key, err, twistDeg: twistDeg == null ? null : +twistDeg.toFixed(2), maxWristTwist: maxTwist,
      appliedQuat: applied, preset: presetRes ? { name: o.preset, joints: presetRes.joints ? presetRes.joints.length : 0, missing: presetRes.missing || [] } : null,
      joints: d.joints.slice() };
  }

  /* ---------------- 5 · IK NHIỀU CHUỖI CÙNG LÚC + 1 · IK TOÀN THÂN ---------------- */
  /* jobs: [{key, target, pole, solver, blend, priority}] — priority cao giải
     trước; cột sống giải sau tay thì tay được giải LẠI sau cột sống để giữ đích.
     Trả sai số từng chuỗi SAU lượt cuối (đo lại, không lấy số lượt giữa). */
  function multiChainIK(p, jobs, o = {}) {
    const sc = p.sc;
    const list = (jobs || []).map(j => ({ ...j, priority: j.priority ?? 1 })).filter(j => j.target && descOf(sc, j.key));
    const missing = (jobs || []).filter(j => !descOf(sc, j.key)).map(j => 'không có chuỗi: ' + j.key);
    if (!list.length) return { ok: false, missing: missing.length ? missing : ['không có chuỗi nào để giải'] };
    const passes = o.passes ?? 2;
    const spineKeys = new Set(['spine', 'spine2']);
    const isSpine = j => spineKeys.has(j.key);
    const solveJob = j => {
      const d = descOf(sc, j.key);
      const blend = j.blend ?? 1;
      if (blend >= 1) return solveOne(p, d, j.target, j.pole || getPole(sc, j.key) || null, j);
      const p0 = POSE.clone(p);
      const r = solveOne(p, d, j.target, j.pole || getPole(sc, j.key) || null, j);
      for (const jj of d.joints) p.r[jj] = M.qslerp(p0.r[jj], p.r[jj], clamp01(blend));
      return r;
    };
    for (let pass = 0; pass < passes; pass++) {
      const ordered = [...list].sort((a, b) => b.priority - a.priority);
      for (const j of ordered) if (!isSpine(j)) solveJob(j);
      for (const j of ordered) if (isSpine(j)) solveJob(j);
      // cột sống xong thì giải lại tay/chân để tay giữ đích (không lệch nhau)
      for (const j of ordered) if (!isSpine(j)) solveJob(j);
    }
    const errs = {};
    for (const j of list) { const d = descOf(sc, j.key);
      errs[j.key] = d.type === 'look' ? 0 : +M.dist(endPos(p, d), j.target).toFixed(4); }
    return { ok: true, errs, maxErr: +Math.max(...Object.values(errs)).toFixed(4), missing,
      joints: [...new Set(list.flatMap(j => descOf(sc, j.key).joints))] };
  }
  /* IK toàn thân: nhiều đích cùng lúc (2 tay + 2 chân + đầu + hông) với mức ưu
     tiên từng đích (tay/chân cao, đầu/hông thấp). Hông tự cân bằng: dịch XZ về
     phía trọng tâm đỡ (trung bình các đích chân / vị trí bàn chân hiện tại),
     giữ nguyên cao độ hông. */
  function fullBodyIK(p, targets, o = {}) {
    const sc = p.sc, R = SK.roles(sc);
    const list = Array.isArray(targets) ? targets : Object.entries(targets || {}).map(([key, target]) => ({ key, target }));
    const jobs = list.map(j => ({ ...j, priority: j.priority ?? ({ armL: 3, armR: 3, legL: 3, legR: 3, spine2: 2, spine: 2, neck2: 1, look: 1, head: 1, hips: 1 }[j.key] ?? 2) }));
    const missing = [];
    // hông tự cân bằng TRƯỚC khi giải chi (chi giải từ gốc hông mới sẽ chính xác hơn)
    let hipShift = null;
    if (R.hips != null) {
      const W = POSE.world(p), hip = M.m4pos(W[R.hips]);
      const feet = [];
      for (const s of ['L', 'R']) {
        const tj = jobs.find(j => j.key === 'leg' + s);
        if (tj) feet.push(tj.target);
        else if (R['foot_' + s] != null) feet.push(M.m4pos(W[R['foot_' + s]]));
      }
      if (feet.length) {
        const sup = [feet.reduce((a, f) => a + f[0], 0) / feet.length, hip[1], feet.reduce((a, f) => a + f[2], 0) / feet.length];
        const bal = o.balance ?? 0.5;
        const newHip = [hip[0] + (sup[0] - hip[0]) * bal, hip[1], hip[2] + (sup[2] - hip[2]) * bal];
        const shift = M.dist(hip, newHip);
        if (shift > 1e-6) { POSE.setWorldPos(p, R.hips, newHip); hipShift = +shift.toFixed(4); }
      }
    }
    const bodyJobs = jobs.filter(j => j.key !== 'hips');
    const res = multiChainIK(p, bodyJobs, o);
    if (!res.ok) return { ...res, hipShift };
    // đích hông tường minh (ưu tiên thấp): chỉ dịch XZ, không đổi cao độ
    const hipJob = jobs.find(j => j.key === 'hips');
    if (hipJob && R.hips != null) {
      const W = POSE.world(p), hip = M.m4pos(W[R.hips]);
      POSE.setWorldPos(p, R.hips, [hipJob.target[0], hip[1], hipJob.target[2]]);
      res.errs = res.errs || {}; res.errs.hips = +Math.hypot(hipJob.target[0] - hip[0], hipJob.target[2] - hip[2]).toFixed(4);
      res.maxErr = +Math.max(...Object.values(res.errs)).toFixed(4);
    }
    return { ...res, hipShift };
  }

  /* ---------------- 7 · ĐỘ PHA IK/FK THEO CHUỖI CÓ KEYFRAME ---------------- */
  function setBlendKey(sc, anim, key, frame, blend) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const S = st(sc), f = M.clamp(Math.round(frame), 0, (anim ? anim.n - 1 : frame));
    const keys = S.blendKeys[key] || (S.blendKeys[key] = []);
    const ex = keys.find(k => k.f === f);
    if (ex) ex.blend = clamp01(blend); else keys.push({ f, blend: clamp01(blend) });
    keys.sort((a, b) => a.f - b.f);
    return { ok: true, key, frame: f, blend: clamp01(blend), keys: keys.map(k => ({ ...k })) };
  }
  function removeBlendKey(sc, key, frame) {
    const keys = st(sc).blendKeys[key]; if (!keys) return { ok: false, missing: ['chuỗi ' + key + ' chưa có key blend nào'] };
    const i = keys.findIndex(k => k.f === Math.round(frame));
    if (i < 0) return { ok: false, missing: ['không có key blend ở frame ' + frame] };
    keys.splice(i, 1); return { ok: true, key, frame: Math.round(frame) };
  }
  function getBlendKeys(sc, key) { return (st(sc).blendKeys[key] || []).map(k => ({ ...k })); }
  /* blend tại frame f: nội suy tuyến tính giữa 2 key kề; ngoài khoảng thì giữ key đầu/cuối */
  function getBlendAt(sc, key, f) {
    const keys = st(sc).blendKeys[key];
    if (!keys || !keys.length) return hasIKFK2() ? IKFK2.getBlend(sc, key) : 1;
    if (f <= keys[0].f) return keys[0].blend;
    if (f >= keys[keys.length - 1].f) return keys[keys.length - 1].blend;
    for (let i = 0; i < keys.length - 1; i++) {
      if (f >= keys[i].f && f <= keys[i + 1].f) {
        const u = (f - keys[i].f) / Math.max(1, keys[i + 1].f - keys[i].f);
        return keys[i].blend + (keys[i + 1].blend - keys[i].blend) * u;
      }
    }
    return keys[keys.length - 1].blend;
  }
  /* pose ở frame f với blend theo key (dùng cho phát lại / xem trước, không ghi clip) */
  function evalBlendFrame(sc, anim, f, jobs) {
    const p = POSE.sample(sc, anim, f);
    const list = (jobs || []).filter(j => j.target && descOf(sc, j.key));
    for (const j of list) {
      const d = descOf(sc, j.key), blend = j.blend ?? getBlendAt(sc, j.key, f);
      if (blend <= 0) continue;
      const p0 = POSE.clone(p);
      solveOne(p, d, j.target, j.pole || getPole(sc, j.key) || null, j);
      if (blend < 1) for (const jj of d.joints) p.r[jj] = M.qslerp(p0.r[jj], p.r[jj], blend);
    }
    return p;
  }
  /* nướng blend keys vào clip: mỗi frame giải IK với blend của frame đó.
     jobs: [{key, target, pole}] — đích lấy từ jobs, hoặc từ đích đã lưu (setTarget/snapFKtoIK). */
  function applyBlendKeys(sc, anim, jobs) {
    const list = (jobs || []).map(j => ({ ...j, target: j.target || getTarget(sc, j.key) })).filter(j => j.target && descOf(sc, j.key));
    if (!list.length) return { ok: false, frames: 0, missing: ['không có chuỗi nào có đích để áp blend key (đặt đích / snap FK→IK trước)'] };
    const js = [...new Set(list.flatMap(j => descOf(sc, j.key).joints))];
    for (let k = 0; k < anim.n; k++) { const p = evalBlendFrame(sc, anim, k, list); POSE.writeFrame(anim, k, p, js); }
    return { ok: true, frames: anim.n, chains: list.map(j => j.key), joints: js.length };
  }

  /* ---------------- 8 · GHIM IK THEO DÒNG THỜI GIAN ---------------- */
  function pinIK(sc, key, f0, f1, target, o = {}) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key] };
    if (!target || target.length !== 3 || target.some(v => !Number.isFinite(v))) return { ok: false, missing: ['đích ghim phải là [x, y, z] số'] };
    const a = Math.min(Math.round(f0), Math.round(f1)), b = Math.max(Math.round(f0), Math.round(f1));
    const pins = st(sc).pins[key] || (st(sc).pins[key] = []);
    const pin = { f0: a, f1: b, target: target.map(v => +v.toFixed(4)), pole: o.pole ? o.pole.slice() : (getPole(sc, key) || null), blend: o.blend ?? 1 };
    pins.push(pin); pins.sort((x, y) => x.f0 - y.f0);
    return { ok: true, key, pin: { ...pin }, pins: pins.map(x => ({ ...x })) };
  }
  function listPins(sc, key) { return key ? ((st(sc).pins[key] || []).map(x => ({ ...x }))) : JSON.parse(JSON.stringify(st(sc).pins)); }
  function removePin(sc, key, idx) {
    const pins = st(sc).pins[key]; if (!pins || idx < 0 || idx >= pins.length) return { ok: false, missing: ['không có ghim #' + idx + ' ở chuỗi ' + key] };
    pins.splice(idx, 1); return { ok: true, key, idx };
  }
  function clearPins(sc, key) { if (key) delete st(sc).pins[key]; else st(sc).pins = {}; return { ok: true }; }
  function pinAt(sc, key, f) { return (st(sc).pins[key] || []).find(x => f >= x.f0 && f <= x.f1) || null; }
  /* nướng ghim vào clip: trong khoảng ghim, đích IK cố định (tay giữ tay vịn
     trong khi thân di chuyển); ngoài khoảng, frame giữ nguyên như clip gốc. */
  function applyPins(sc, anim, o = {}) {
    const keys = Object.keys(st(sc).pins).filter(k => st(sc).pins[k].length && descOf(sc, k));
    if (!keys.length) return { ok: false, frames: 0, missing: ['chưa có ghim IK nào (pinIK trước)'] };
    let frames = 0;
    const js = [...new Set(keys.flatMap(k => descOf(sc, k).joints))];
    for (let k = 0; k < anim.n; k++) {
      let touched = false;
      const p = POSE.sample(sc, anim, k);
      for (const key of keys) {
        const pin = pinAt(sc, key, k); if (!pin) continue;
        const d = descOf(sc, key), p0 = POSE.clone(p);
        solveOne(p, d, pin.target, pin.pole || null, o);
        if (pin.blend < 1) for (const j of d.joints) p.r[j] = M.qslerp(p0.r[j], p.r[j], pin.blend);
        touched = true;
      }
      if (touched) { POSE.writeFrame(anim, k, p, js); frames++; }
    }
    return { ok: true, frames, chains: keys, joints: js.length };
  }

  /* ---------------- tiện ích: đích từ tư thế hiện tại / chuỗi phát hiện ---------------- */
  function detectChains(sc) {
    if (hasAUTOGEN()) return AUTOGEN.detectChains(sc);
    return { ok: true, chains: Object.values(chains(sc)).map(d => ({ key: d.key, label: d.label, joints: d.joints.slice() })), skipped: [] };
  }
  /* nướng tất cả: ghim trước, blend keys sau (blend key thắng trong khoảng của nó) */
  function applyAll(sc, anim, jobs) {
    const r1 = applyPins(sc, anim);
    const r2 = applyBlendKeys(sc, anim, jobs);
    return { ok: r1.ok || r2.ok, pinnedFrames: r1.frames || 0, blendedFrames: r2.frames || 0,
      missing: [...(r1.missing || []), ...(r2.missing || [])] };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc, o = {}) {
    const checks = [];
    const row = (name, cond, value, detail = '') => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail });
    const rowInfo = (name, value, detail = '') => checks.push({ name, st: 'INFO', value: String(value), detail });
    if (!sc || !sc.nodes) { row('Có rig để kiểm', false, 'sc null'); return { pass: 0, fail: 1, checks }; }
    const R = SK.roles(sc);
    const mkPose = () => POSE.fromRest(sc);
    const armKey = R.upperarm_L != null ? 'armL' : null;
    const legKey = R.upperleg_L != null ? 'legL' : null;
    try {
      // 1 · IK toàn thân: 4 đích trong tầm với (80% độ dài chi) phải về ≤ 5 mm
      if (armKey && legKey && R.head != null) {
        const p = mkPose(), W = POSE.world(p);
        const mkT = (key, dirAdd) => { const d = descOf(sc, key), root = M.m4pos(W[d.joints[0]]), end = M.m4pos(W[d.joints[d.joints.length - 1]]);
          const dir = M.norm(M.add(M.norm(M.sub(end, root)), dirAdd)); return M.add(root, M.scl(dir, 0.8 * restLen(sc, d))); };
        const tg = [{ key: 'armL', target: mkT('armL', [0, 0.3, 0.4]) }, { key: 'armR', target: mkT('armR', [0, 0.3, 0.4]) },
          { key: 'legL', target: mkT('legL', [0, -0.1, 0.4]) }, { key: 'legR', target: mkT('legR', [0, -0.1, 0.4]) }];
        const r = fullBodyIK(p, tg, {});
        row('1 · IK toàn thân: 2 tay + 2 chân về đích ≤ 5 mm', r.ok && r.maxErr <= 0.005, 'sai số lớn nhất ' + (r.maxErr * 1000).toFixed(1) + ' mm' + (r.hipShift != null ? ' · hông dịch ' + (r.hipShift * 1000).toFixed(0) + ' mm' : ''), JSON.stringify(r.errs || {}));
      } else rowInfo('1 · IK toàn thân', 'thiếu tay/chân/đầu — bỏ qua', '');
      // 2 · co giãn: đích 120% tầm → stretch ≈ 1.20, về đích; đích 150% với max 1.3 → không vượt 130%
      if (armKey) {
        const d = descOf(sc, armKey), p0 = mkPose(), W0 = POSE.world(p0);
        const root = M.m4pos(W0[d.joints[0]]), end = M.m4pos(W0[d.joints[d.joints.length - 1]]);
        const dir = M.norm(M.sub(end, root)), rest = restLen(sc, d);
        const p1 = mkPose(); const r1 = stretchIK(p1, armKey, M.add(root, M.scl(dir, 1.2 * rest)), { maxStretch: 1.3 });
        row('2 · Co giãn 120%: stretch ≈ 1.20 và về đích ≤ 5 mm', r1.ok && Math.abs(r1.stretch - 1.2) <= 0.02 && r1.err <= 0.005, 'stretch ' + r1.stretch + ' · sai số ' + (r1.err * 1000).toFixed(1) + ' mm');
        const p2 = mkPose(); const r2 = stretchIK(p2, armKey, M.add(root, M.scl(dir, 1.5 * rest)), { maxStretch: 1.3 });
        row('2 · Co giãn 150% với max 130%: dài ra đúng tới max, không vượt', r2.ok && r2.worldLen >= rest * 1.29 && r2.worldLen <= rest * 1.301, 'dài thế giới ' + (r2.worldLen * 1000).toFixed(0) + ' mm / tối đa ' + (rest * 1.3 * 1000).toFixed(0) + ' mm');
        const p3 = mkPose(); const r3 = stretchIK(p3, armKey, M.add(root, M.scl(dir, 0.8 * rest)), { maxStretch: 1.3 });
        row('2 · Về trong tầm: stretch về 1', r3.ok && r3.stretch === 1, 'stretch ' + r3.stretch);
      } else rowInfo('2 · Co giãn', 'thiếu tay — bỏ qua', '');
      // 3 · snap: IK→FK rồi đặt lại góc khớp thì tư thế khớp ±1° (đo vị trí đầu mút ≤ 2 mm)
      if (armKey) {
        const d = descOf(sc, armKey), p = mkPose(), W = POSE.world(p);
        const root = M.m4pos(W[d.joints[0]]), end = M.m4pos(W[d.joints[d.joints.length - 1]]);
        const dir = M.norm(M.sub(end, root));
        solveOne(p, d, M.add(root, M.scl(dir, 0.8 * restLen(sc, d))), null, {});
        const endIK = endPos(p, d);
        const s1 = snapIKtoFK(p, armKey);
        const p2 = mkPose();
        for (const j of d.joints) { p2.r[j] = st(sc).fkPose[armKey].r[j].slice(); p2.t[j] = st(sc).fkPose[armKey].t[j].slice(); }
        const endFK = endPos(p2, d);
        row('3 · Snap IK→FK: đặt lại góc đã snap thì đầu mút khớp ≤ 2 mm', s1.ok && M.dist(endIK, endFK) <= 0.002, 'lệch ' + (M.dist(endIK, endFK) * 1000).toFixed(2) + ' mm');
        const s2 = snapFKtoIK(p2, armKey);
        row('3 · Snap FK→IK: đích = đầu mút FK hiện tại ≤ 1 mm', s2.ok && M.dist(s2.target, endFK) <= 0.001, 'đích ' + s2.target.map(v => v.toFixed(3)).join(', '));
      } else rowInfo('3 · Snap IK↔FK', 'thiếu tay — bỏ qua', '');
      // 4 · tay nắm xoay được: xoay nắm 45° yaw → bàn tay xoay ≈ 45° ±5°, xoắn cổ tay ≤ 30°
      if (armKey && R.hand_L != null) {
        const d = descOf(sc, armKey), p = mkPose(), W = POSE.world(p);
        const root = M.m4pos(W[d.joints[0]]), end = M.m4pos(W[d.joints[d.joints.length - 1]]);
        const dir = M.norm(M.sub(end, root));
        const T = M.add(root, M.scl(dir, 0.8 * restLen(sc, d)));
        const before = M.m4rot3(W[R.hand_L]);
        const yaw = M.axisAngle([0, 1, 0], 45 * M.D2R);
        const Rw = M.m3mul(yaw, before);
        const r = rotatableGrip(p, 'L', T, M.m32q(Rw), { preset: 'sword' });
        const after = M.m4rot3(POSE.world(p)[R.hand_L]);
        const got = M.qangle(M.m32q(before), M.m32q(after)) * M.R2D;
        row('4 · Tay nắm xoay 45°: bàn tay xoay ≈ 45° ±5°', r.ok && Math.abs(got - 45) <= 5, 'xoay ' + got.toFixed(1) + '° · xoắn cổ tay ' + (r.twistDeg != null ? r.twistDeg.toFixed(1) : '—') + '°', 'preset sword: ' + (r.preset ? r.preset.joints + ' khớp ngón · thiếu: ' + (r.preset.missing || []).join('; ') : 'không áp preset'));
        row('4 · Tay nắm xoay: xoắn cổ tay ≤ 30°', r.ok && (r.twistDeg == null || Math.abs(r.twistDeg) <= 30), 'xoắn ' + (r.twistDeg != null ? r.twistDeg.toFixed(1) : '—') + '°');
      } else rowInfo('4 · Tay nắm xoay', 'thiếu tay — bỏ qua', '');
      // 5 · nhiều chuỗi: 2 tay (+ cột sống) cùng lúc, tay giữ đích ≤ 5 mm.
      // Đích chung chỉ dùng khi hình học cho phép: 2 vòng tới phải giao nhau
      // (nửa rộng vai < 0,85× tầm tay). Hòa thượng vai cách nhau 0,66 m > 2× tầm
      // tay 0,305 m nên KHÔNG có điểm chung — mỗi tay tới 1 điểm riêng trong tầm.
      if (armKey && R.chest != null) {
        const p = mkPose(), W = POSE.world(p);
        const dL = descOf(sc, 'armL'), dR = descOf(sc, 'armR');
        const restArm = restLen(sc, dL);
        const shMid = M.mid(M.m4pos(W[dL.joints[0]]), M.m4pos(W[dR.joints[0]]));
        const halfW = M.dist(M.m4pos(W[dL.joints[0]]), shMid);
        const F = POSE.frontOf(sc);
        const sp = IKFK2.spineJoints ? IKFK2.spineJoints(sc) : null;
        const chestT = sp ? M.add(M.m4pos(W[sp[sp.length - 1]]), M.scl(F, 0.15 * restArm)) : null;
        let jobs, note;
        if (halfW < 0.85 * restArm) {
          const dirT = M.norm(M.add(M.scl(F, 0.6), [0, -0.8, 0]));
          const T = M.add(shMid, M.scl(dirT, 0.7 * restArm));
          jobs = [{ key: 'armL', target: T, priority: 3 }, { key: 'armR', target: T, priority: 3 }];
          note = 'điểm chung trước ngực';
        } else {
          const mkOwn = d => { const rt = M.m4pos(W[d.joints[0]]), en = M.m4pos(W[d.joints[d.joints.length - 1]]);
            const dir = M.norm(M.add(M.norm(M.sub(en, rt)), M.scl(F, 0.3))); return M.add(rt, M.scl(dir, 0.8 * restArm)); };
          jobs = [{ key: 'armL', target: mkOwn(dL), priority: 3 }, { key: 'armR', target: mkOwn(dR), priority: 3 }];
          note = 'vai rộng ' + (halfW * 2 * 1000).toFixed(0) + ' mm > 2× tầm tay — 2 tay tới 2 điểm riêng';
        }
        if (chestT) jobs.push({ key: 'spine2', target: chestT, priority: 2 });
        const r = multiChainIK(p, jobs, {});
        row('5 · Nhiều chuỗi cùng lúc: tay (+ cột sống) giữ đích ≤ 5 mm', r.ok && r.errs.armL <= 0.005 && r.errs.armR <= 0.005, 'tay L ' + ((r.errs.armL || 0) * 1000).toFixed(1) + ' mm · tay R ' + ((r.errs.armR || 0) * 1000).toFixed(1) + ' mm' + (r.errs.spine2 != null ? ' · cột sống ' + (r.errs.spine2 * 1000).toFixed(1) + ' mm' : ''), note);
      } else rowInfo('5 · Nhiều chuỗi', 'thiếu tay/ngực — bỏ qua', '');
      // 6 · soft IK: quét đích ra ngoài từng bước 1% tầm, bước nhảy đầu mút < 2% tầm (không pop)
      if (armKey) {
        const d = descOf(sc, armKey), rest = restLen(sc, d);
        let prevEnd = null, maxStep = 0;
        for (let pct = 80; pct <= 110; pct += 1) {
          const p = mkPose(), W = POSE.world(p);
          const root = M.m4pos(W[d.joints[0]]), end = M.m4pos(W[d.joints[d.joints.length - 1]]);
          const dir = M.norm(M.sub(end, root));
          softIK(p, armKey, M.add(root, M.scl(dir, pct / 100 * rest)), { soft: 0.1 });
          const e = endPos(p, d);
          if (prevEnd) maxStep = Math.max(maxStep, M.dist(e, prevEnd));
          prevEnd = e;
        }
        row('6 · Soft IK: quét đích qua biên tầm, đầu mút không nhảy (bước < 2,5% tầm)', maxStep < 0.025 * rest, 'bước nhảy lớn nhất ' + (maxStep * 1000).toFixed(1) + ' mm / 2,5% tầm = ' + (0.025 * rest * 1000).toFixed(1) + ' mm');
      } else rowInfo('6 · Soft IK', 'thiếu tay — bỏ qua', '');
      // 7 · blend keyframe: key f0=0 (FK) → f30=1 (IK), frame 15 blend 0.5, frame 30 về đích
      if (armKey) {
        const anim = POSE.restAnim(sc, 31, 30, 'IKFK3_blendcheck');
        const d = descOf(sc, armKey), p0 = mkPose(), W0 = POSE.world(p0);
        const root = M.m4pos(W0[d.joints[0]]), end = M.m4pos(W0[d.joints[d.joints.length - 1]]);
        const dir = M.norm(M.sub(end, root));
        const T = M.add(root, M.scl(dir, 0.8 * restLen(sc, d)));
        setBlendKey(sc, anim, armKey, 0, 0); setBlendKey(sc, anim, armKey, 30, 1);
        const b15 = getBlendAt(sc, armKey, 15);
        const r = applyBlendKeys(sc, anim, [{ key: armKey, target: T }]);
        const pEnd = POSE.sample(sc, anim, 30), eEnd = endPos(pEnd, d);
        const pStart = POSE.sample(sc, anim, 0), eStart = endPos(pStart, d);
        row('7 · Blend keyframe: f15 blend = 0.5', Math.abs(b15 - 0.5) < 1e-9, 'blend f15 = ' + b15);
        row('7 · Blend keyframe: f30 (IK 100%) về đích ≤ 5 mm, f0 (FK) giữ đầu mút nghỉ', r.ok && M.dist(eEnd, T) <= 0.005 && M.dist(eStart, end) <= 0.002,
          'f30 lệch ' + (M.dist(eEnd, T) * 1000).toFixed(1) + ' mm · f0 lệch ' + (M.dist(eStart, end) * 1000).toFixed(1) + ' mm');
        delete st(sc).blendKeys[armKey];
      } else rowInfo('7 · Blend keyframe', 'thiếu tay — bỏ qua', '');
      // 8 · ghim IK: tay ghim f10–40 trong khi hông dịch, trong khoảng tay đứng yên ≤ 2 mm
      if (armKey) {
        const anim = POSE.restAnim(sc, 61, 30, 'IKFK3_pincheck');
        const d = descOf(sc, armKey), p0 = mkPose(), W0 = POSE.world(p0);
        const root = M.m4pos(W0[d.joints[0]]), end = M.m4pos(W0[d.joints[d.joints.length - 1]]);
        const dir = M.norm(M.sub(end, root));
        const T = M.add(root, M.scl(dir, 0.8 * restLen(sc, d)));
        // thân di chuyển: dịch hông +0.1 m theo Z ở mọi frame sau f0 (clip gốc).
        // Dịch theo Z (không phải X): tay hòa thượng chỉ theo +X, dịch hông +X sẽ
        // đẩy vai lại gần đích tới mức vào trong tầm tối thiểu |l1−l2| (l1=60 mm,
        // l2=245 mm) — đích trở nên không tới được về mặt hình học, không phải lỗi ghim.
        if (R.hips != null) { const tr = anim.tracks.get(R.hips);
          for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); const W = POSE.world(p); const hip = M.m4pos(W[R.hips]);
            POSE.setWorldPos(p, R.hips, [hip[0], hip[1], hip[2] + 0.1 * (k / (anim.n - 1))]); POSE.writeFrame(anim, k, p, [R.hips]); } }
        pinIK(sc, armKey, 10, 40, T);
        const r = applyPins(sc, anim);
        let maxIn = 0, movedOut = 0;
        for (let k = 10; k <= 40; k++) maxIn = Math.max(maxIn, M.dist(endPos(POSE.sample(sc, anim, k), d), T));
        movedOut = M.dist(endPos(POSE.sample(sc, anim, 60), d), T);
        row('8 · Ghim IK f10–40: tay đứng yên ≤ 2 mm trong khoảng, thả ra ngoài khoảng', r.ok && maxIn <= 0.002 && movedOut > 0.01,
          'lệch lớn nhất trong khoảng ' + (maxIn * 1000).toFixed(1) + ' mm · f60 lệch ' + (movedOut * 1000).toFixed(1) + ' mm');
        clearPins(sc, armKey);
      } else rowInfo('8 · Ghim IK', 'thiếu tay — bỏ qua', '');
      // 9 · pole vector: đổi cực thì khuỷu đổi hướng theo (đo bằng hình chiếu khuỷu lên hướng cực)
      if (armKey) {
        const d = descOf(sc, armKey), mid = d.joints[1];
        const pA = mkPose();
        const poleA = poleOrDefault(sc, pA, armKey).pole;
        const W0 = POSE.world(pA), rootA = M.m4pos(W0[d.joints[0]]), tipA = M.m4pos(W0[d.joints[d.joints.length - 1]]);
        const dirA = M.norm(M.sub(tipA, rootA));
        // cực mới: lệch sang ngang 90° so với cực cũ (quanh trục gốc→đầu mút)
        const side = M.norm(M.cross(dirA, [0, 1, 0]));
        const poleB = M.add(M.m4pos(W0[mid]), M.scl(side, 0.2));
        setPole(sc, armKey, poleB);
        const T = M.add(rootA, M.scl(dirA, 0.8 * restLen(sc, d)));
        solveOne(pA, d, T, poleB, {});
        const W1 = POSE.world(pA), elb = M.m4pos(W1[mid]);
        const along = M.dot(M.norm(M.sub(elb, rootA)), side);
        row('9 · Pole vector: khuỷu đi theo hướng cực mới', along > 0.02, 'khuỷu lệch theo hướng cực ' + (along * 1000).toFixed(0) + ' mm');
        if (poleA) setPole(sc, armKey, poleA);
      } else rowInfo('9 · Pole vector', 'thiếu tay — bỏ qua', '');
      // 10 · solver params + auto-IK: iters ít → iters báo ít; auto-IK tắt thì không tự giải
      if (armKey) {
        const d = descOf(sc, armKey), p0 = mkPose(), W0 = POSE.world(p0);
        const root = M.m4pos(W0[d.joints[0]]), end = M.m4pos(W0[d.joints[d.joints.length - 1]]);
        const dir = M.norm(M.sub(end, root));
        const T = M.add(root, M.scl(dir, 0.8 * restLen(sc, d)));
        // dùng FABRIK qua chuỗi cột sống nếu có, không thì CCD qua ngón/không thì twoBone tol
        // Chuỗi DÀI hông→đầu (5 khớp, POSE.chainsOf.spine) + tol 1e-6 m: FABRIK cần
        // nhiều lần lặp mới hội tụ. Chuỗi ngắn hông→ngực hội tụ ngay pass đầu nên
        // không phân biệt được iters; đích ngoài tầm thì FABRIK rẽ nhánh duỗi
        // thẳng, iters luôn 0 — cả 2 đều không dùng làm đích kiểm.
        const spLong = POSE.chainsOf(sc).spine;
        if (spLong && spLong.joints.length >= 4) {
          const sd = { key: 'spine', label: 'Cột sống → đầu', type: 'fabrik', joints: spLong.joints, solver: 'fabrik' };
          const W0s = POSE.world(mkPose());
          const headT = M.add(M.add(M.m4pos(W0s[spLong.joints[spLong.joints.length - 1]]), M.scl(POSE.frontOf(sc), 0.15)), [0, -0.08, 0]);
          setSolverParams(sc, 'fabrik', { iters: 2, tol: 0.000001 });
          const p2 = mkPose(); const r2 = solveOne(p2, sd, headT, null, {});
          setSolverParams(sc, 'fabrik', { iters: 30, tol: 0.000001 });
          const p3 = mkPose(); const r3 = solveOne(p3, sd, headT, null, {});
          row('10 · Solver params: iters=2 hội tụ kém hơn iters=30', r2.iters <= 2 && r3.iters > r2.iters && r3.err < r2.err, 'iters 2 → ' + r2.iters + ' · iters 30 → ' + r3.iters + ' · sai số ' + (r2.err * 1000).toFixed(1) + ' → ' + (r3.err * 1000).toFixed(3) + ' mm');
        } else rowInfo('10 · Solver params (FABRIK)', 'không có chuỗi cột sống→đầu ≥4 khớp — bỏ qua', '');
        setAutoIK(sc, armKey, false);
        setTarget(sc, armKey, T);
        const pOff = mkPose(); const before = endPos(pOff, d);
        applyAutoIK(pOff, sc);
        const afterOff = endPos(pOff, d);
        setAutoIK(sc, armKey, true);
        const pOn = mkPose(); applyAutoIK(pOn, sc);
        const afterOn = endPos(pOn, d);
        setAutoIK(sc, armKey, false);
        row('10 · Auto-IK tắt thì không tự giải, bật thì tay tới đích', M.dist(before, afterOff) < 1e-9 && M.dist(afterOn, T) <= 0.005,
          'tắt: lệch ' + (M.dist(before, afterOff) * 1000).toFixed(2) + ' mm · bật: lệch đích ' + (M.dist(afterOn, T) * 1000).toFixed(1) + ' mm');
      } else rowInfo('10 · Solver/auto-IK', 'thiếu tay — bỏ qua', '');
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }

  /* hook kéo pole trên viewport — ĐẶC TẢ TÍCH HỢP (đội tích hợp đọc, xem HOOK_SPEC) */
  const HOOK_SPEC = [
    '1) Vẽ tay cầm cực: UI 55 đã vẽ qua S.hooks (VIEW.overlay.handles/lines) từ IKFK3.poleHandleInfo(sc, pose, key) — không cần sửa file khác để HIỆN cực.',
    '2) Kéo cực bằng chuột: CHƯA CÓ hook — cần đội tích hợp thêm vào bộ xử lý kéo của viewport (33_ui_rigview.js / VIEW pointer handler): khi bắt đầu kéo, kiểm tra điểm bấm có nằm trong ~16px (hitR) của tay cầm cực đã chiếu (VIEW.project(pole)) không; nếu có thì kéo = IKFK3.nudgePole(sc, key, deltaWorld) với deltaWorld tính từ mặt phẳng qua cực (VIEW.onPlane như RIGVIEW.tool.move), rồi giải lại chuỗi bằng IKFK3.solveOne và làm tươi viewport; khi thả thì ghi cực bằng IKFK3.setPole (đã lưu theo chuỗi).',
    '3) Auto-IK lúc phát lại: CHƯA CÓ hook — cần đội tích hợp gọi IKFK3.applyAutoIK(p, sc) trong vòng đánh giá pose theo frame (chỗ POSE.evalLayer được gọi, vd. hook phát lại của tab Pose), CHỈ cho chuỗi bật auto-IK; chuỗi tắt giữ FK nguyên.',
    '4) Blend keyframe lúc phát lại: CHƯA CÓ hook — cần đội tích hợp gọi IKFK3.evalBlendFrame(sc, anim, f, jobs) thay cho POSE.sample khi phát clip có blendKeys (jobs = chuỗi có đích lưu trong IKFK3.targets); nướng cố định thì dùng IKFK3.applyBlendKeys (không cần hook).',
    '5) Ghim IK lúc phát lại: như (4) — đội tích hợp có thể gọi IKFK3.pinAt(sc, key, f) để biết frame này có ghim không, rồi giải tới pin.target.',
  ].join('\n');

  return { st, chains, descOf, restLen, solveOne, getLastSolve,
    setSolverParams, getSolverParams, setAutoIK, isAutoIK, autoIKKeys, applyAutoIK, applyAutoIKToClip,
    setPole, getPole, poleOrDefault, nudgePole, poleHandleInfo, exportPoles, importPoles,
    jointAnglesDeg, snapIKtoFK, snapFKtoIK, snapIKtoFKAll, snapFKtoIKAll, setTarget, getTarget,
    stretchIK, softIK, resetStretch, wristTwistDeg, rotatableGrip,
    multiChainIK, fullBodyIK,
    setBlendKey, removeBlendKey, getBlendKeys, getBlendAt, evalBlendFrame, applyBlendKeys,
    pinIK, listPins, removePin, clearPins, pinAt, applyPins, applyAll, detectChains,
    selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.IKFK3 = IKFK3;
