"use strict";
/* ===================================================================================
   07_solve.js — 33 điểm khớp → xoay xương của rig đích (Mixamo / Tripo / Unreal / model tải lên)
   Mỗi xương j: P_j = phép xoay "delta" trong trục thế giới so với tư thế nghỉ, world_j = P_j · R⁰_j
     • hông / ngực: khung (trục ngang, trục lên) đo từ hông & vai:  P = F(cur) · F(rest)ᵀ, F = frame2(ngang, lên)
     • cột sống giữa: slerp(P_hông, P_ngực, k/n) theo thứ tự xương
     • tay / chân: phép ngắm 2 vectơ (hướng xương, trục bản lề khuỷu/gối):  P = aim(d⁰, a⁰ → d, a)
       a = trục bản lề đo được (d_trên × d_dưới); khi tay/chân gần thẳng, pha với trục frame trước (không lật)
     • bàn tay: (giữa ngón trỏ–út) − cổ tay, cực = trỏ − út ; bàn chân: mũi − gót, cực = trục ngang hông
     • đầu: khung (tai trái − tai phải, mũi − giữa hai tai), trừ độ lệch trung vị so với ngực (tự hiệu chỉnh)
   Xoay cục bộ ghi ra:  q_j = (P_cha·R⁰_cha)ᵀ · (P_j·R⁰_j)
   Gốc: chiều cao = điểm đế giày thấp nhất chạm đất (+ nhảy đo từ ảnh), ngang: tại chỗ / theo ảnh / theo chân trụ.
   Khoá chân: chân đang chạm đất bị neo, IK giải tích 2 xương kéo cổ chân về điểm neo.
   =================================================================================== */
const SOLVE = (() => {
  const L = MOCAP.LM, NL = MOCAP.NL;
  function prepare(sc) {
    const roles = SK.roles(sc), W0 = SK.worldRest(sc), R0 = W0.map(m => M.m4rot3(m)), p0 = W0.map(m => M.m4pos(m));
    const need = ['hips', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'foot_L', 'foot_R', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'hand_L', 'hand_R'];
    const missing = need.filter(r => !(r in roles));
    if (missing.length) throw new Error('Rig đích thiếu xương: ' + missing.join(', ') + ' — kiểm tra tên xương (Mixamo/Tripo/Unreal/BVH đều nhận được)');
    const P = r => p0[roles[r]];
    const lat0 = M.norm(M.sub(P('upperleg_L'), P('upperleg_R'))), Lx = M.norm([lat0[0], 0, lat0[2]]), U = [0, 1, 0], F0 = M.cross(Lx, U);
    const top = roles.neck ?? roles.head ?? roles.chest; const up0 = M.norm(M.sub(p0[top], P('hips')));
    const latS0 = M.norm(M.sub(P('upperarm_L'), P('upperarm_R')));
    // chuỗi cột sống: từ con của hông tới cha của cổ
    const chain = []; if (top != null) { let p = sc.nodes[top].parent; while (p != null && p !== roles.hips) { chain.unshift(p); p = sc.nodes[p].parent; } }
    const limb = (u, l, e, back) => { const du0 = M.sub(P(l), P(u)), dl0 = M.sub(P(e), P(l));
      const a0 = M.norm(M.cross(M.norm(du0), M.norm(M.add(M.norm(dl0), M.scl(F0, back ? -0.25 : 0.25))))); return { du0, dl0, a0, l1: M.len(du0), l2: M.len(dl0) }; };
    const limbs = { armL: limb('upperarm_L', 'lowerarm_L', 'hand_L', false), armR: limb('upperarm_R', 'lowerarm_R', 'hand_R', false),
      legL: limb('upperleg_L', 'lowerleg_L', 'foot_L', true), legR: limb('upperleg_R', 'lowerleg_R', 'foot_R', true) };
    // hướng bàn tay lúc nghỉ: tới xương con đầu tiên (ngón giữa / HandEnd) nếu có, không thì theo cẳng tay
    const handDir = s => { const h = roles['hand_' + s]; const kids = sc.nodes[h].children.filter(c => sc.joints.includes(c));
      const mid = kids.find(c => /middle/i.test(sc.nodes[c].name)) ?? kids[0]; return mid != null ? M.sub(p0[mid], p0[h]) : limbs['arm' + s].dl0; };
    // đế giày: gót (dưới cổ chân) và mũi (đầu ngón chân) lúc nghỉ; mặt đất = điểm thấp nhất của mesh/khớp chân
    const hgt = SK.height(sc); const ground0 = Math.min(hgt.lo, ...['foot_L', 'foot_R', 'toe_L', 'toe_R'].filter(r => r in roles).map(r => P(r)[1]));
    const sole = s => { const f = P('foot_' + s); const toeN = roles['toe_' + s]; let tip;
      if (toeN != null) { const kids = sc.nodes[toeN].children; tip = kids.length ? p0[kids[0]] : M.add(P('toe_' + s), M.scl(F0, 0.04 * hgt.h)); } else tip = M.add(f, M.scl(F0, 0.12 * hgt.h));
      return { heel: [f[0], ground0, f[2] - 0.03 * hgt.h], tip: [tip[0], ground0, tip[2]] }; };
    const footDir0 = s => { const t = roles['toe_' + s] != null ? P('toe_' + s) : M.add(P('foot_' + s), F0); const d = M.sub(t, P('foot_' + s)); return M.norm([d[0], 0, d[2]]); };
    return { sc, roles, W0, R0, p0, Lx, U, F0, up0, lat0, latS0, chain, limbs, top, ground0, H: hgt.h, sole: { L: sole('L'), R: sole('R') },
      handDir0: { L: handDir('L'), R: handDir('R') }, footDir0: { L: footDir0('L'), R: footDir0('R') }, order: SK.order(sc) };
  }
  const frameDelta = (latC, upC, lat0, up0) => M.m3mul(M.frame2(latC, upC), M.m3T(M.frame2(lat0, up0)));
  const slerpM = (A, B, t) => M.q2m3(M.qslerp(M.m32q(A), M.m32q(B), t));

  /* lấy mẫu lại take theo fps đích + cắt đoạn */
  function resample(tk, fps, t0 = 0, t1 = null) {
    const dur = (tk.n - 1) / tk.fps; t1 = t1 == null ? dur : Math.min(t1, dur); t0 = M.clamp(t0, 0, t1);
    const n = Math.max(2, Math.round((t1 - t0) * fps) + 1), out = MOCAP.newTake(n, fps, tk.src); out.aspect = tk.aspect;
    for (let k = 0; k < n; k++) { const t = (t0 + k / fps) * tk.fps, i = Math.min(Math.floor(t), tk.n - 1), j = Math.min(i + 1, tk.n - 1), u = t - i;
      for (let q = 0; q < NL * 3; q++) out.w[k * NL * 3 + q] = tk.w[i * NL * 3 + q] * (1 - u) + tk.w[j * NL * 3 + q] * u;
      for (let q = 0; q < NL * 2; q++) out.img[k * NL * 2 + q] = tk.img[i * NL * 2 + q] * (1 - u) + tk.img[j * NL * 2 + q] * u;
      for (let q = 0; q < NL; q++) out.vis[k * NL + q] = Math.min(tk.vis[i * NL + q], tk.vis[j * NL + q]); out.ok[k] = tk.ok[i] && tk.ok[j]; }
    if (tk.truth) out.truth = tk.truth;
    if (tk.rootPos) { out.srcH = tk.srcH; out.rootPos = Array.from({ length: n }, (_, k) => { const t = (t0 + k / fps) * tk.fps, i = Math.min(Math.floor(t), tk.n - 1), j = Math.min(i + 1, tk.n - 1); return M.lerp3(tk.rootPos[i], tk.rootPos[j], t - i); }); }
    return out;
  }

  /* opts: root ('feet'|'image'|'inplace'), footLock, jump, hands, head, faceFront, smoothSigma, loop, name */
  function solve(sc, tk, opts = {}) {
    const pr = prepare(sc), R = pr.roles, g = (k, i) => MOCAP.get(tk, k, i);
    let n = tk.n; const log = { warn: [] };
    // 0. quay để hướng ban đầu của người nhìn +Z (tuỳ chọn)
    let yaw0 = 0; if (opts.faceFront !== false) { const k0 = 0; const lat = M.sub(g(k0, L.hipL), g(k0, L.hipR)); const fwd = M.cross([lat[0], 0, lat[2]], [0, 1, 0]); yaw0 = Math.atan2(fwd[0], fwd[2]); }
    const Ryaw = M.axisAngle([0, 1, 0], -yaw0); const G = (k, i) => M.m3v(Ryaw, g(k, i));
    const Pm = []; const prevA = {};
    for (let k = 0; k < n; k++) {
      const P = new Map();
      const hipL = G(k, L.hipL), hipR = G(k, L.hipR), shL = G(k, L.shL), shR = G(k, L.shR);
      const latH = M.sub(hipL, hipR), upH = M.sub(M.mid(shL, shR), M.mid(hipL, hipR)), latS = M.sub(shL, shR);
      const Ph = frameDelta(latH, upH, pr.lat0, pr.up0), Pc = frameDelta(latS, upH, pr.latS0, pr.up0);
      P.set(R.hips, Ph);
      pr.chain.forEach((j, q) => P.set(j, slerpM(Ph, Pc, (q + 1) / pr.chain.length)));
      const Pchest = pr.chain.length ? P.get(pr.chain[pr.chain.length - 1]) : Pc;
      // đầu (thô — hiệu chỉnh độ lệch sau)
      if (opts.head !== false && R.head != null) { const eL = G(k, L.earL), eR = G(k, L.earR), em = M.mid(eL, eR), fw = M.sub(G(k, L.nose), em), lat = M.sub(eL, eR);
        const up = M.cross(fw, lat); P.set(R.head, frameDelta(lat, up, pr.Lx, pr.U)); }
      // tay / chân
      for (const [key, s, ru, rl, re, iu, il, ie, base] of [['armL', 'L', 'upperarm_L', 'lowerarm_L', 'hand_L', L.shL, L.elL, L.wrL, Pchest], ['armR', 'R', 'upperarm_R', 'lowerarm_R', 'hand_R', L.shR, L.elR, L.wrR, Pchest],
        ['legL', 'L', 'upperleg_L', 'lowerleg_L', 'foot_L', L.hipL, L.knL, L.anL, Ph], ['legR', 'R', 'upperleg_R', 'lowerleg_R', 'foot_R', L.hipR, L.knR, L.anR, Ph]]) {
        const lb = pr.limbs[key], a = G(k, iu), b = G(k, il), c = G(k, ie), du = M.sub(b, a), dl = M.sub(c, b);
        const am = M.cross(du, dl), sn = M.len(am) / (M.len(du) * M.len(dl) + 1e-9);
        const aDef = prevA[key] || M.m3v(base, lb.a0); const amA = M.dot(am, aDef) < 0 ? M.scl(am, -1) : am;
        const w = M.smooth01((sn - Math.sin(8 * M.D2R)) / (Math.sin(25 * M.D2R) - Math.sin(8 * M.D2R)));
        const ax = M.norm(M.add(M.scl(M.norm(aDef), 1 - w), M.scl(M.norm(amA), w))); prevA[key] = ax;
        P.set(R[ru], M.aim(lb.du0, lb.a0, du, ax)); P.set(R[rl], M.aim(lb.dl0, lb.a0, dl, ax));
      }
      if (opts.hands !== false) for (const s of ['L', 'R']) { const wr = G(k, s === 'L' ? L.wrL : L.wrR), ix = G(k, s === 'L' ? L.indexL : L.indexR), pk = G(k, s === 'L' ? L.pinkyL : L.pinkyR);
        const d = M.sub(M.mid(ix, pk), wr), p = M.sub(ix, pk); if (M.len(d) > 1e-4 && M.len(p) > 1e-4) P.set(R['hand_' + s], M.aim(pr.handDir0[s], pr.F0, d, p)); }
      for (const s of ['L', 'R']) { const he = G(k, s === 'L' ? L.heelL : L.heelR), to = G(k, s === 'L' ? L.toeL : L.toeR); const d = M.sub(to, he);
        if (M.len(d) > 1e-4) P.set(R['foot_' + s], M.aim(pr.footDir0[s], pr.Lx, d, latH)); }
      Pm.push(P);
    }
    // 1. đầu: trừ độ lệch trung vị (mũi/tai của mỗi người lệch khác nhau so với xương đầu của rig)
    if (opts.head !== false && R.head != null && pr.chain.length) { const ch = pr.chain[pr.chain.length - 1];
      const rel = Pm.map(P => M.m32q(M.m3mul(M.m3T(P.get(ch)), P.get(R.head)))); M.qcont(rel);
      let acc = [0, 0, 0, 0]; rel.forEach(q => { for (let c = 0; c < 4; c++) acc[c] += q[c]; }); const off = M.qnorm(acc);
      Pm.forEach((P, k) => { const corr = M.qmul(rel[k], M.qconj(off)); const Ph2 = M.m3mul(P.get(ch), M.q2m3(corr)); P.set(R.head, Ph2);
        if (R.neck != null) P.set(R.neck, slerpM(P.get(ch), Ph2, 0.5)); }); }
    // 1·. làm mượt Gauss ở mức tư thế (trước khoá chân, để khoá chân không bị làm mượt phá đi)
    if (opts.smoothSigma > 0) { const sg = opts.smoothSigma, r = Math.ceil(sg * 3), wts = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sg) ** 2));
      for (const j of Pm[0].keys()) { const qs = Pm.map(P => M.m32q(P.get(j) || M.m3I())); M.qcont(qs);
        const sm = qs.map((_, k) => { const a = [0, 0, 0, 0]; for (let i = -r; i <= r; i++) { const q = qs[M.clamp(k + i, 0, n - 1)], w = wts[i + r]; for (let c = 0; c < 4; c++) a[c] += q[c] * w; } return M.qnorm(a); });
        Pm.forEach((P, k) => P.set(j, M.q2m3(sm[k]))); } }
    // 1a. tự cắt về 1 chu kỳ: tìm frame cuối có tư thế gần frame đầu nhất (≥ 0.5 s, ≥ 1/3 clip) → vòng lặp khớp pha, ít phải pha trộn
    let trimmed = 0;
    if (opts.loop && opts.loopTrim !== false && n > 12) { const q0 = new Map([...Pm[0]].map(([j, P]) => [j, M.m32q(P)]));
      const dist = k => { let d = 0; for (const [j, P] of Pm[k]) if (q0.has(j)) d += M.qangle(M.m32q(P), q0.get(j)); return d; };
      const k0 = Math.max(Math.round(tk.fps * 0.5), Math.floor(n / 3)); let best = n - 1, bd = dist(n - 1);
      for (let k = k0; k < n - 1; k++) { const d = dist(k); if (d < bd * 0.98) { bd = d; best = k; } }
      if (best < n - 1) { trimmed = n - 1 - best; n = best + 1; Pm.length = n; } }
    // 1b. vòng lặp ở mức tư thế (trước root motion + khoá chân, để chân trụ được tính lại trên tư thế đã pha → không trượt)
    if (opts.loop) { const m = Math.min(Math.max(2, Math.round((opts.loopBlend ?? 0.25) * tk.fps)), Math.floor(n / 3));
      for (let i = 0; i < m; i++) { const k = n - m + i, w = M.smooth01((i + 1) / m); for (const [j, P] of Pm[k]) if (Pm[0].has(j)) P === Pm[0].get(j) || Pm[k].set(j, slerpM(P, Pm[0].get(j), w)); } }
    // 2. FK vị trí (hông ở gốc) → đặt chiều cao, root motion, khoá chân
    const fk = (P, hipPos) => { const pos = new Map(), Pw = new Map();
      for (const j of pr.order) { const p = sc.nodes[j].parent; const Pp = p != null ? Pw.get(p) || M.m3I() : M.m3I(); const Pj = P.has(j) ? P.get(j) : Pp; Pw.set(j, Pj);
        if (j === R.hips) pos.set(j, hipPos); else if (p != null && pos.has(p)) pos.set(j, M.add(pos.get(p), M.m3v(Pp, M.sub(pr.p0[j], pr.p0[p])))); else pos.set(j, pr.p0[j]); }
      return { pos, Pw }; };
    const soleOf = (f, s) => { const fj = R['foot_' + s], Pf = f.Pw.get(fj), fp = f.pos.get(fj), so = pr.sole[s];
      return [M.add(fp, M.m3v(Pf, M.sub(so.heel, pr.p0[fj]))), M.add(fp, M.m3v(Pf, M.sub(so.tip, pr.p0[fj])))]; };
    const hip0 = pr.p0[R.hips]; const hips = []; let fks = [];
    // chiều cao nhảy từ ảnh: mặt đất trong ảnh = mức thấp nhất (y lớn nhất) của cổ chân trong cửa sổ ±1 s
    const imgY = (k, i) => tk.img[(k * NL + i) * 2 + 1];
    const torsoPx = k => Math.abs(imgY(k, L.shL) + imgY(k, L.shR) - imgY(k, L.hipL) - imgY(k, L.hipR)) / 2;
    const torsoM = k => M.len(M.sub(M.mid(g(k, L.shL), g(k, L.shR)), M.mid(g(k, L.hipL), g(k, L.hipR))));
    const lift = new Float64Array(n);
    if (opts.jump !== false) { const win = Math.round(tk.fps);
      for (let k = 0; k < n; k++) { let gy = -1; for (let q = Math.max(0, k - win); q <= Math.min(n - 1, k + win); q++) gy = Math.max(gy, imgY(q, L.anL), imgY(q, L.anR));
        const low = Math.max(imgY(k, L.anL), imgY(k, L.anR)); const s = torsoM(k) / Math.max(torsoPx(k), 1e-3) * (pr.H / 1.7);
        lift[k] = Math.max(0, (gy - low) * s - 0.03 * pr.H); }
      // chỉ giữ đoạn bay rõ (≥ 3 frame liên tục) và làm mượt
      for (let k = 0; k < n; k++) if (lift[k] > 0) { let e = k; while (e + 1 < n && lift[e + 1] > 0) e++; if (e - k + 1 < 3) for (let q = k; q <= e; q++) lift[q] = 0; k = e; } }
    for (let k = 0; k < n; k++) { const f = fk(Pm[k], hip0); let low = Infinity; for (const s of ['L', 'R']) for (const p of soleOf(f, s)) low = Math.min(low, p[1]);
      hips.push([0, hip0[1] + (pr.ground0 - low) + lift[k], 0]); }
    // ngang
    const mode = opts.root || 'feet';
    if (mode === 'image') { const s = M.median(Array.from({ length: n }, (_, k) => torsoM(k) / Math.max(torsoPx(k), 1e-3))) * (pr.H / 1.7);
      const x0 = (tk.img[L.hipL * 2] + tk.img[L.hipR * 2]) / 2;
      for (let k = 0; k < n; k++) { const x = (tk.img[(k * NL + L.hipL) * 2] + tk.img[(k * NL + L.hipR) * 2]) / 2; const dx = (x - x0) * s * tk.aspect;
        const d = M.m3v(Ryaw, [dx, 0, 0]); hips[k][0] = hip0[0] + d[0]; hips[k][2] = hip0[2] + d[2]; } }
    else if (mode === 'source' && tk.rootPos) { const sc_ = pr.H / (tk.srcH || pr.H), r0 = tk.rootPos[0];   // animation nguồn: giữ quỹ đạo gốc, đổi tỉ lệ theo chiều cao
      for (let k = 0; k < n; k++) { const d = M.m3v(Ryaw, M.scl(M.sub(tk.rootPos[Math.min(k, tk.rootPos.length - 1)], r0), sc_)); hips[k][0] = hip0[0] + d[0]; hips[k][2] = hip0[2] + d[2]; } }
    else { for (let k = 0; k < n; k++) { hips[k][0] = hip0[0]; hips[k][2] = hip0[2]; } }
    fks = hips.map((h, k) => fk(Pm[k], h));
    const contact = { L: new Uint8Array(n), R: new Uint8Array(n) };
    for (const s of ['L', 'R']) { const so = fks.map(f => soleOf(f, s));
      for (let k = 0; k < n; k++) { const y = Math.min(so[k][0][1], so[k][1][1]) - pr.ground0; const kk = Math.min(k + 1, n - 1), kp = Math.max(k - 1, 0);
        const v = M.len(M.sub(M.mid(...so[kk]), M.mid(...so[kp]))) / ((kk - kp) || 1) * tk.fps;
        contact[s][k] = y < 0.025 * pr.H && v < 0.9 * pr.H && lift[k] === 0 ? 1 : 0; }
      // khử nhấp nháy: lấp khe hở ≤ 2 frame, bỏ đoạn chạm ≤ 2 frame
      const C = contact[s];
      for (let k = 1; k < n; k++) if (!C[k] && C[k - 1]) { let e = k; while (e < n && !C[e]) e++; if (e < n && e - k <= 2) for (let q = k; q < e; q++) C[q] = 1; k = e; }
      for (let k = 0; k < n; k++) if (C[k]) { let e = k; while (e + 1 < n && C[e + 1]) e++; if (e - k + 1 <= 2 && k > 0 && e < n - 1) for (let q = k; q <= e; q++) C[q] = 0; k = e; } }
    if (mode === 'feet') { // root motion: hông bù lại phần trượt của chân trụ (chân thấp hơn đang chạm đất)
      let acc = [0, 0, 0];
      for (let k = 1; k < n; k++) { const pick = s => contact[s][k] && contact[s][k - 1];
        const yl = soleOf(fks[k], 'L')[0][1], yr = soleOf(fks[k], 'R')[0][1]; const s = pick('L') && (!pick('R') || yl <= yr) ? 'L' : pick('R') ? 'R' : null;
        if (s) { const a = fks[k].pos.get(R['foot_' + s]), b = fks[k - 1].pos.get(R['foot_' + s]); const d = M.sub(a, b); acc = M.sub(acc, [d[0], 0, d[2]]); }
        hips[k][0] = hip0[0] + acc[0]; hips[k][2] = hip0[2] + acc[2]; }
      // làm mượt quỹ đạo ngang của hông (đổi chân trụ gây gãy vận tốc) — khoá chân phía sau sẽ giữ bàn chân đứng yên
      const rs = opts.rootSmooth ?? 2; if (rs > 0) for (const c of [0, 2]) { const src = hips.map(h => h[c]), r = Math.ceil(rs * 3);
        for (let k = 0; k < n; k++) { let a = 0, ws = 0; for (let i = -r; i <= r; i++) { const q = k + i; const v = q < 0 ? 2 * src[0] - src[-q] : q >= n ? 2 * src[n - 1] - src[2 * (n - 1) - q] : src[q]; const w = Math.exp(-0.5 * (i / rs) ** 2); a += v * w; ws += w; } hips[k][c] = a / ws; } }
      fks = hips.map((h, k) => fk(Pm[k], h)); }
    // 3. khoá chân: neo vị trí cổ chân trong mỗi đoạn tiếp đất, IK 2 xương kéo về (mềm 3 frame ở 2 đầu)
    let locked = 0;
    let hipDrop = 0;
    if (opts.footLock !== false) {
      // 3a. gom đích neo cho mọi frame chạm đất
      const tgt = { L: new Map(), R: new Map() };
      for (const s of ['L', 'R']) { const rf = R['foot_' + s]; let k = 0;
        while (k < n) { if (!contact[s][k]) { k++; continue; } let e = k; while (e + 1 < n && contact[s][e + 1]) e++;
          const anc = fks[k].pos.get(rf).slice(); // điểm neo = vị trí cổ chân lúc chạm đất
          const RP = opts.lockRamp ?? 2; for (let q = Math.max(0, k - RP); q <= Math.min(n - 1, e + RP); q++) { const w = M.smooth01(q < k ? 1 - (k - q) / (RP + 1) : q > e ? 1 - (q - e) / (RP + 1) : 1); if (w <= 0) continue;
            const prev = tgt[s].get(q); if (!prev || prev.w < w) tgt[s].set(q, { anc, w }); }
          k = e + 1; } }
      const T_of = (s, q) => { const t = tgt[s].get(q), cur = fks[q].pos.get(R['foot_' + s]); return M.lerp3(cur, [t.anc[0], cur[1], t.anc[2]], t.w); };
      // 3b. hạ hông khi chân neo vượt tầm với (tránh trượt do IK bị kẹp ở chân duỗi thẳng)
      if (opts.hipDrop !== false) { const drop = new Float64Array(n);
        for (let q = 0; q < n; q++) for (const s of ['L', 'R']) { if (!tgt[s].has(q)) continue; const lb = pr.limbs['leg' + s];
          const A = fks[q].pos.get(R['upperleg_' + s]), T = T_of(s, q), reach = 0.995 * (lb.l1 + lb.l2), dx = Math.hypot(T[0] - A[0], T[2] - A[2]), dy = A[1] - T[1];
          if (dx * dx + dy * dy > reach * reach && dx < reach) drop[q] = Math.max(drop[q], dy - Math.sqrt(reach * reach - dx * dx)); }
        const sm = Array.from(drop, (_, q) => { let m = 0; for (let i = -3; i <= 3; i++) { const v = drop[M.clamp(q + i, 0, n - 1)] * (1 - Math.abs(i) / 4); m = Math.max(m, v); } return m; });
        for (let q = 0; q < n; q++) if (sm[q] > 0) { hips[q][1] -= sm[q]; hipDrop = Math.max(hipDrop, sm[q]); fks[q] = fk(Pm[q], hips[q]); } }
      // 3c. IK 2 xương kéo cổ chân về đích
      for (const s of ['L', 'R']) { const ru = R['upperleg_' + s], rl = R['lowerleg_' + s], rf = R['foot_' + s], lb = pr.limbs['leg' + s];
        for (const q of tgt[s].keys()) { const f = fks[q], A = f.pos.get(ru), cur = f.pos.get(rf), T = T_of(s, q);
          const ik = ik2(A, f.pos.get(rl), cur, T, lb.l1, lb.l2, M.norm(M.m3v(f.Pw.get(ru), [0, 0, 1]))); if (!ik) continue;
          const Pu = f.Pw.get(ru), Pl = f.Pw.get(rl); const Ru = M.q2m3(M.qbetween(M.sub(f.pos.get(rl), A), M.sub(ik.K, A))); const Rl = M.q2m3(M.qbetween(M.sub(cur, f.pos.get(rl)), M.sub(ik.T, ik.K)));
          Pm[q].set(ru, M.m3mul(Ru, Pu)); Pm[q].set(rl, M.m3mul(Rl, Pl)); if (!Pm[q].has(rf)) Pm[q].set(rf, f.Pw.get(rf)); locked++; } } }
    fks = hips.map((h, k) => fk(Pm[k], h));
    // 4. ghi track: xoay cục bộ mọi xương + vị trí hông
    const W0 = pr.W0, tracks = new Map(); const parentWorld0 = j => { const p = sc.nodes[j].parent; return p != null ? W0[p] : M.m4I(); };
    for (const j of sc.joints) tracks.set(j, { r: new Float32Array(n * 4) });
    tracks.get(R.hips).t = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { const Pw = fks[k].Pw;
      for (const j of sc.joints) { const p = sc.nodes[j].parent; const Pj = Pw.get(j) || M.m3I();
        const Rpw = p != null && Pw.has(p) ? M.m3mul(Pw.get(p), pr.R0[p]) : M.m4rot3(parentWorld0(j));
        let q = M.m32q(M.m3mul(M.m3T(Rpw), M.m3mul(Pj, pr.R0[j])));
        if (sc.nodes[j].preRot) q = M.m32q(M.m3mul(M.m3T(sc.nodes[j].preRot), M.q2m3(q)));
        tracks.get(j).r.set(q, k * 4); }
      const PW = parentWorld0(R.hips); const sc_ = M.len([PW[0], PW[1], PW[2]]) || 1; const loc = M.m3v(M.m3T(M.m4rot3(PW)), M.sub(hips[k], M.m4pos(PW)));
      tracks.get(R.hips).t.set(M.scl(loc, 1 / sc_), k * 3); }
    for (const [, tr] of tracks) for (let k = 1; k < n; k++) { let d = 0; for (let c = 0; c < 4; c++) d += tr.r[k * 4 + c] * tr.r[(k - 1) * 4 + c]; if (d < 0) for (let c = 0; c < 4; c++) tr.r[k * 4 + c] *= -1; }
    // 5. làm mượt nhẹ (Gauss) + vòng lặp
    if (opts.loop) makeLoop(tracks, n, 0);   // tư thế đã pha ở bước 1b (trước khoá chân) — ở đây chỉ khử trôi độ cao, không ghi đè xoay để giữ IK chân
    const anim = { name: opts.name || 'Mocap', fps: tk.fps, n, tracks };
    return { anim, contact, lift, locked, prep: pr, hips, yaw0, trimmed, hipDrop };
  }
  /* IK giải tích 2 xương: A gốc, B khớp giữa hiện tại (cho hướng cực), T đích */
  function ik2(A, B, C, T, l1, l2, fb) {
    let d = M.dist(A, T); if (d < 1e-6) return null; const u = M.norm(M.sub(T, A)); d = M.clamp(d, Math.abs(l1 - l2) + 1e-5, (l1 + l2) * 0.9995);
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
    let pole = M.sub(B, M.add(A, M.scl(u, M.dot(M.sub(B, A), u))));
    if (fb) pole = M.add(pole, M.scl(fb, 0.03 * l1));   // chân gần thẳng: hướng gối hiện tại rất nhiễu → kéo nhẹ về hướng gối mặc định (không lật gối)
    if (M.len(pole) < 1e-6) pole = M.cross(u, [1, 0, 0]); pole = M.norm(pole);
    return { K: M.add(M.add(A, M.scl(u, a)), M.scl(pole, h)), T: M.add(A, M.scl(u, d)) }; }
  function gaussTracks(tracks, n, sigma) { const r = Math.ceil(sigma * 3), w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sigma) ** 2));
    for (const [, tr] of tracks) for (const [key, nc] of [['r', 4], ['t', 3]]) { const A = tr[key]; if (!A) continue; const B = A.slice();
      for (let k = 0; k < n; k++) { const acc = new Array(nc).fill(0); let ws = 0; for (let i = -r; i <= r; i++) { const q = M.clamp(k + i, 0, n - 1); const ww = w[i + r]; ws += ww; for (let c = 0; c < nc; c++) acc[c] += A[q * nc + c] * ww; }
        let v = acc.map(x => x / ws); if (nc === 4) v = M.qnorm(v); B.set(v, k * nc); } tr[key] = B; } }
  /* Vòng lặp: pha m frame cuối về phía frame đầu (slerp), rồi đặt frame cuối = frame đầu */
  function makeLoop(tracks, n, m) { m = Math.min(m, Math.floor(n / 3));
    for (const [, tr] of tracks) { if (tr.r) { const q0 = Array.from(tr.r.subarray(0, 4)); for (let i = 0; i < m; i++) { const k = n - m + i, w = M.smooth01((i + 1) / m);
          tr.r.set(M.qslerp(Array.from(tr.r.subarray(k * 4, k * 4 + 4)), q0, w), k * 4); } }
      // chỉ khử trôi theo chiều cao; root motion ngang giữ nguyên (engine cộng dồn khi lặp — khử đi sẽ làm chân trượt)
      if (tr.t) { const t0 = Array.from(tr.t.subarray(0, 3)), te = Array.from(tr.t.subarray((n - 1) * 3, n * 3)); const drift = [0, te[1] - t0[1], 0];
        for (let k = 0; k < n; k++) { const u = k / (n - 1); const v = M.sub(Array.from(tr.t.subarray(k * 3, k * 3 + 3)), M.scl(drift, u)); tr.t.set(v, k * 3); } } } }

  /* ---------------- chất lượng của một clip trên rig (dùng cho tab Kiểm thử) ---------------- */
  function quality(sc, anim, sol) {
    const pr = sol ? sol.prep : prepare(sc), R = pr.roles, n = anim.n, H = pr.H, out = [];
    const Ws = []; for (let k = 0; k < n; k++) Ws.push(SK.worldAt(sc, anim, k));
    const pos = (k, j) => M.m4pos(Ws[k][j]);
    let nan = 0; for (const [, tr] of anim.tracks) { for (const v of tr.r || []) if (!Number.isFinite(v)) nan++; for (const v of tr.t || []) if (!Number.isFinite(v)) nan++; }
    out.push(['NaN / vô cực trong animation', nan, nan === 0 ? 'PASS' : 'FAIL', 'giá trị']);
    // trượt chân khi chạm đất
    for (const s of ['L', 'R']) { const fj = R['foot_' + s]; let slide = 0, run = 0;
      for (let k = 1; k < n; k++) { const c = sol ? sol.contact[s][k] && sol.contact[s][k - 1] : pos(k, fj)[1] < pr.p0[fj][1] + 0.02 * H;
        const d = M.len(M.sub([pos(k, fj)[0], 0, pos(k, fj)[2]], [pos(k - 1, fj)[0], 0, pos(k - 1, fj)[2]])); run = c ? run + d : 0; slide = Math.max(slide, run); }
      out.push([`Trượt chân ${s} khi chạm đất (/H)`, (slide / H * 100).toFixed(2) + '%', slide / H < 0.02 ? 'PASS' : slide / H < 0.05 ? 'WARN' : 'FAIL', 'quãng trượt dài nhất trong 1 lần chạm']); }
    // xuyên đất: khớp chân thấp hơn mặt đất
    let pen = 0; for (let k = 0; k < n; k++) for (const s of ['L', 'R']) { const fj = R['foot_' + s]; pen = Math.max(pen, (pr.p0[fj][1] - pr.ground0) * 0.3 - (pos(k, fj)[1] - pr.ground0)); }
    out.push(['Cổ chân lún dưới mặt đất (/H)', (Math.max(0, pen) / H * 100).toFixed(2) + '%', pen / H < 0.01 ? 'PASS' : pen / H < 0.03 ? 'WARN' : 'FAIL', 'tính theo độ cao cổ chân lúc nghỉ']);
    // rung: gia tốc bậc 2 trung bình của cổ tay/cổ chân/đầu
    // rung = phần tần số cao của gia tốc (gia tốc trừ trung bình trượt ±2 frame) — chuyển động nhanh mà mượt (bước chân, đá) không bị tính là rung
    let jit = 0, jitJ = ''; for (const r of ['hand_L', 'hand_R', 'foot_L', 'foot_R', 'head']) { if (R[r] == null || n < 7) continue;
      const rel = k => M.sub(pos(k, R[r]), pos(k, R.hips));   // đo trong hệ gắn hông: tách rung của chi khỏi root motion
      const acc = []; for (let k = 1; k < n - 1; k++) acc.push(M.add(M.sub(rel(k + 1), M.scl(rel(k), 2)), rel(k - 1)));
      let s = 0; for (let k = 0; k < acc.length; k++) { let m = [0, 0, 0], c = 0; for (let i = -2; i <= 2; i++) { const q = k + i; if (q < 0 || q >= acc.length) continue; m = M.add(m, acc[q]); c++; } s += M.len(M.sub(acc[k], M.scl(m, 1 / c))); }
      const v = s / acc.length / H * anim.fps * anim.fps; if (v > jit) { jit = v; jitJ = r; } }
    out.push(['Rung (gia tốc tần số cao của đầu chi so với hông, H/s²)', jit.toFixed(2), jit < 5 ? 'PASS' : jit < 12 ? 'WARN' : 'FAIL', 'cao = rung/giật' + (jitJ ? ' · lớn nhất: ' + jitJ : '')]);
    // gối / khuỷu gập ngược
    let hyper = 0; for (let k = 0; k < n; k++) for (const [u, l, e, back] of [['upperleg_L', 'lowerleg_L', 'foot_L', true], ['upperleg_R', 'lowerleg_R', 'foot_R', true], ['upperarm_L', 'lowerarm_L', 'hand_L', false], ['upperarm_R', 'lowerarm_R', 'hand_R', false]]) {
      const A = pos(k, R[u]), B = pos(k, R[l]), C = pos(k, R[e]); const ang = Math.acos(M.clamp(M.dot(M.norm(M.sub(B, A)), M.norm(M.sub(C, B))), -1, 1)) * M.R2D;
      const limbK = pr.limbs[(u.startsWith('upperleg') ? 'leg' : 'arm') + u.slice(-1)]; const Pu = M.m3mul(M.m4rot3(Ws[k][R[u]]), M.m3T(pr.R0[R[u]])); const ax = M.m3v(Pu, limbK.a0);
      const sgn = M.dot(M.cross(M.sub(B, A), M.sub(C, B)), ax); if (sgn < 0 && ang > 8) hyper++; }
    out.push(['Gối/khuỷu gập ngược chiều (frame·khớp)', hyper, hyper === 0 ? 'PASS' : hyper < n * 0.05 ? 'WARN' : 'FAIL', 'so với trục bản lề của rig']);
    // độ dài xương không đổi
    let bl = 0; for (const j of sc.joints) { const p = sc.nodes[j].parent; if (p == null || !sc.joints.includes(p)) continue; const L0 = M.dist(pr.p0[j], pr.p0[p]);
      for (let k = 0; k < n; k += Math.max(1, Math.floor(n / 20))) bl = Math.max(bl, Math.abs(M.dist(pos(k, j), pos(k, p)) - L0) / (L0 + 1e-6)); }
    out.push(['Xương co giãn (độ dài thay đổi tối đa)', (bl * 100).toFixed(3) + '%', bl < 0.001 ? 'PASS' : 'FAIL', 'FK chuẩn phải giữ nguyên']);
    // tốc độ góc lớn nhất — bỏ qua track lạ (key không phải node của rig này,
    // vd. clip của rig khác còn sót lại): tránh TypeError "reading 'name'"
    let av = 0, avj = ''; for (const [j, tr] of anim.tracks) { if (!sc.nodes[j] || !tr.r) continue; for (let k = 1; k < n; k++) { const a = M.qangle(Array.from(tr.r.subarray(k * 4, k * 4 + 4)), Array.from(tr.r.subarray(k * 4 - 4, k * 4))) * M.R2D * anim.fps; if (a > av) { av = a; avj = sc.nodes[j].name; } } }
    out.push(['Tốc độ xoay lớn nhất (°/s)', Math.round(av) + ' (' + avj + ')', av < 1200 ? 'PASS' : av < 2500 ? 'WARN' : 'FAIL', '> 1200°/s thường là lỗi bám']);
    // nối vòng lặp
    const seam = Math.max(...Array.from(anim.tracks.values()).map(tr => M.qangle(Array.from(tr.r.subarray(0, 4)), Array.from(tr.r.subarray((n - 1) * 4, n * 4))) * M.R2D));
    out.push(['Lệch đầu–cuối (nối vòng lặp, độ)', seam.toFixed(1), seam < 3 ? 'PASS' : 'INFO', 'chỉ quan trọng nếu dùng làm clip lặp']);
    return out;
  }
  /* Animation có sẵn (BVH / FBX / GLB của rig bất kỳ) → 33 điểm khớp giả lập → dùng chung bộ giải để retarget sang rig đích.
     Mặt, ngón tay, gót/mũi suy ra từ xoay delta của xương đầu/bàn tay/bàn chân áp lên các độ lệch chuẩn (theo trục nhân vật lúc nghỉ). */
  function animToTake(sc, anim) {
    const pr = prepare(sc), R = pr.roles, n = anim.n, tk = MOCAP.newTake(n, anim.fps, 'anim:' + anim.name), s = pr.H / 1.75;
    const ax = (v) => M.add(M.add(M.scl(pr.Lx, v[0] * s), M.scl(pr.U, v[1] * s)), M.scl(pr.F0, v[2] * s));   // (trái, lên, trước) → world
    for (let k = 0; k < n; k++) { const W = SK.worldAt(sc, anim, k); const p = r => M.m4pos(W[R[r]]); const D = r => M.m3mul(M.m4rot3(W[R[r]]), M.m3T(pr.R0[R[r]]));
      const pts = new Array(NL); const head = R.head != null ? 'head' : 'neck';
      const hv = v => M.add(p(head), M.m3v(D(head), ax(v)));
      pts[0] = hv([0, 0.06, 0.11]); pts[1] = hv([0.015, 0.09, 0.095]); pts[2] = hv([0.03, 0.09, 0.09]); pts[3] = hv([0.045, 0.09, 0.08]); pts[4] = hv([-0.015, 0.09, 0.095]);
      pts[5] = hv([-0.03, 0.09, 0.09]); pts[6] = hv([-0.045, 0.09, 0.08]); pts[7] = hv([0.075, 0.08, 0]); pts[8] = hv([-0.075, 0.08, 0]); pts[9] = hv([0.025, 0.02, 0.095]); pts[10] = hv([-0.025, 0.02, 0.095]);
      pts[11] = p('upperarm_L'); pts[12] = p('upperarm_R'); pts[13] = p('lowerarm_L'); pts[14] = p('lowerarm_R'); pts[15] = p('hand_L'); pts[16] = p('hand_R');
      for (const [sd, sg, iP, iI, iT] of [['L', 1, 17, 19, 21], ['R', -1, 18, 20, 22]]) { const Dh = D('hand_' + sd), hd = M.norm(pr.handDir0[sd]), h = p('hand_' + sd);
        pts[iP] = M.add(h, M.m3v(Dh, M.add(M.scl(hd, 0.08 * s), M.scl(pr.F0, -0.03 * s)))); pts[iI] = M.add(h, M.m3v(Dh, M.add(M.scl(hd, 0.09 * s), M.scl(pr.F0, 0.03 * s))));
        pts[iT] = M.add(h, M.m3v(Dh, M.add(M.scl(hd, 0.04 * s), M.scl(pr.F0, 0.05 * s)))); }
      pts[23] = p('upperleg_L'); pts[24] = p('upperleg_R'); pts[25] = p('lowerleg_L'); pts[26] = p('lowerleg_R'); pts[27] = p('foot_L'); pts[28] = p('foot_R');
      for (const [sd, iH, iT] of [['L', 29, 31], ['R', 30, 32]]) { const Df = D('foot_' + sd), f = p('foot_' + sd), so = pr.sole[sd], fj = R['foot_' + sd];
        pts[iH] = M.add(f, M.m3v(Df, M.sub(so.heel, pr.p0[fj]))); pts[iT] = M.add(f, M.m3v(Df, M.sub(so.tip, pr.p0[fj]))); }
      const hm = M.mid(pts[23], pts[24]);
      for (let i = 0; i < NL; i++) { MOCAP.set(tk, k, i, M.sub(pts[i], hm)); const c = [0, pr.H * 0.55, 3.6 * pr.H / 1.75]; const rel = M.sub(pts[i], c);
        tk.img[(k * NL + i) * 2] = 0.5 + 1.2 * rel[0] / (-rel[2]) / tk.aspect; tk.img[(k * NL + i) * 2 + 1] = 0.5 - 1.2 * rel[1] / (-rel[2]); tk.vis[k * NL + i] = 1; }
      tk.ok[k] = 1; tk.rootPos = tk.rootPos || []; tk.rootPos.push(p('hips')); }
    tk.srcH = pr.H; return tk;
  }
  return { prepare, resample, solve, quality, ik2, makeLoop, gaussTracks, animToTake };
})();
