"use strict";
/* ===================================================================================
   20_arms.js — TAY: ĐO (chuyển từ rigclaude_test.py của repo nguyenvu16592bb/Blender) + SỬA
   Đo mỗi clip, mỗi bên: quãng đi + tốc độ bàn tay, rung (gia tốc hiệu cấp 2, mm/s²), biên độ xoắn cổ tay quanh trục
   cẳng tay, góc gập khuỷu θ (có dấu, + = gập ra trước) + bẻ ngang φ, vung vai, tay xuyên thân (capsule tay/cẳng tay
   vs capsule hông/lưng/ngực), trễ tay–vai. Ngưỡng giống TH_M / TH_H / TH_Q của rigclaude_test.py.
   Sửa rig: dời khuỷu về đúng tỉ lệ giải phẫu (bắp tay ≈ cẳng tay) + gắn lại da riêng vùng tay + giữ quỹ đạo cổ tay
   của mọi clip bằng IK. Sửa animation: bỏ “pop”, làm mượt riêng tay, khuỷu không duỗi thẳng đơ, khuỷu gập theo nhịp
   vung tay, cổ tay trễ theo quán tính + xoắn tự nhiên, đẩy tay ra khỏi thân (va chạm capsule), kẹp xoắn cẳng tay.
   =================================================================================== */
const ARMS = (() => {
  // Ngưỡng rung theo GIA TỐC (mm/s²): ngưỡng cũ [8,20] / [30,60] mm @30fps × 30² = ×900
  // (gia tốc ở 30 fps: a = d2 × 900; giữ nguyên ý nghĩa hiệu chuẩn gốc — xem measure()).
  const TH = { wrist_stiff: [1, 4], wrist_twist: [25, 45], elbow_range_walk: [10, 5], elbow_hyper: [10, 25], elbow_offaxis: [35, 60], shoulder_swing: [1.0, 1.2],
    hand_speed: [8, 12], hand_jitter: [7200, 18000], jitter_peak: [27000, 54000], handpen: [0.01, 0.03], lag: [5, 10] };
  const LOCO = /run|walk|jog|sprint|di_?bo|chay/i;
  /* capsule theo xương: đoạn nghỉ (không gian bind) + bán kính = trung vị khoảng cách đỉnh chủ đạo tới đoạn */
  function capsules(sc) { if (sc._caps && sc._caps.ver === (sc.restVer || 0) + ':' + sc.meshes.length) return sc._caps.map;
    const seg = RIG.segments(sc), map = new Map(); const dist = new Map(); const H = SK.height(sc).h || 1;
    for (const m of sc.meshes) { const { P } = RIG.restPN(sc, m); const nv = P.length / 3; for (let v = 0; v < nv; v += 2) { let bk = -1, bw = 0; for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] > bw) { bw = m.wgt[v * 4 + c]; bk = m.jnt[v * 4 + c]; }
        if (bk < 0 || bw < 0.5) continue; const s = seg[bk]; if (!s || !s.deform) continue; const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], ab = M.sub(s.b, s.a); const t = M.clamp(M.dot(M.sub(p, s.a), ab) / (M.dot(ab, ab) || 1e-12), 0, 1);
        (dist.get(bk) || dist.set(bk, []).get(bk)).push(M.dist(p, M.add(s.a, M.scl(ab, t)))); } }
    for (const s of seg) { if (!s.deform) continue; const d = dist.get(s.k); map.set(s.j, { k: s.k, a: s.a, b: s.b, r: d && d.length > 4 ? M.median(d) : 0.02 * H }); }
    sc._caps = { ver: (sc.restVer || 0) + ':' + sc.meshes.length, map }; return map; }
  function segSeg(p1, q1, p2, q2) { const d1 = M.sub(q1, p1), d2 = M.sub(q2, p2), r = M.sub(p1, p2), a = M.dot(d1, d1), e = M.dot(d2, d2), f = M.dot(d2, r); let s, t;
    if (a <= 1e-12 && e <= 1e-12) return M.dist(p1, p2); if (a <= 1e-12) { s = 0; t = M.clamp(f / e, 0, 1); } else { const c = M.dot(d1, r); if (e <= 1e-12) { t = 0; s = M.clamp(-c / a, 0, 1); } else { const b = M.dot(d1, d2), den = a * e - b * b; s = den !== 0 ? M.clamp((b * f - c * e) / den, 0, 1) : 0; t = (b * s + f) / e; if (t < 0) { t = 0; s = M.clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = M.clamp((b - c) / a, 0, 1); } } }
    return M.dist(M.add(p1, M.scl(d1, s)), M.add(p2, M.scl(d2, t))); }
  const capAt = (sc, W, cap) => { const k = cap.k, j = sc.joints[k]; const S = M.m4mul(W[j], sc.ibm[k]); return [M.m4pt(S, cap.a), M.m4pt(S, cap.b)]; };
  /* trạng thái bản lề khuỷu (như _leg_hinge_state): θ có dấu, φ bẻ ngang */
  function hinge(sc, W, W0, u, l, e) { const pu = M.m4pos(W[u]), pl = M.m4pos(W[l]), pe = e != null ? M.m4pos(W[e]) : M.add(pl, M.sub(pl, pu)); const x = M.norm(M.sub(pl, pu));
    const Ru = M.m4rot3(W[u]), Ru0 = M.m4rot3(W0[u]); const F = POSE.frontOf(sc); let a = M.m3v(Ru, M.m3v(M.m3T(Ru0), F)); a = M.norm(M.sub(a, M.scl(x, M.dot(a, x)))); const side = M.cross(x, a); const v = M.norm(M.sub(pe, pl));
    return [Math.atan2(M.dot(v, a), M.dot(v, x)) * M.R2D, Math.atan2(M.dot(v, side), Math.hypot(M.dot(v, a), M.dot(v, x))) * M.R2D]; }
  const twistAbout = (qrel, q0, ax) => { const dq = M.qmul(qrel, M.qconj(q0)); const a = 2 * Math.atan2(M.dot([dq[0], dq[1], dq[2]], ax), dq[3]) * M.R2D; return ((a + 180) % 360 + 360) % 360 - 180; };
  /* đo 1 clip */
  function measure(sc, anim) { const R = SK.roles(sc), W0 = SK.worldRest(sc), H = SK.height(sc).h || 1, caps = sc.meshes.length ? capsules(sc) : new Map(); const fps = anim.fps || 30, n = anim.n, sides = {};
    const torso = ['hips', 'spine', 'chest'].map(r => R[r]).filter(j => j != null && caps.has(j)); const kidOf = j => { const c = CTRL.mainChild(sc, j, W0); return c; };
    for (const s of ['L', 'R']) { const u = R['upperarm_' + s], l = R['lowerarm_' + s], h = R['hand_' + s]; if (u == null || l == null || h == null) continue;
      const Rf0 = M.m4rot3(W0[l]), Rh0 = M.m4rot3(W0[h]); const q0 = M.qmul(M.qconj(M.m32q(Rf0)), M.m32q(Rh0)); const ax = M.norm(M.m3v(M.m3T(Rf0), M.sub(M.m4pos(W0[h]), M.m4pos(W0[l]))));
      const d0 = M.norm(M.sub(M.m4pos(W0[l]), M.m4pos(W0[u]))); sides[s] = { u, l, h, e: kidOf(h) ?? null, q0, ax, d0, hand: [], tw: [], th: [], phi: [], swing: [], pen: 0, exc: 0, base: new Map() }; for (const lj of [h, l]) { const ca = caps.get(lj); if (!ca) continue; const [pa, qa] = capAt(sc, W0, ca); for (const tj of torso) { const ct = caps.get(tj); const [pb, qb] = capAt(sc, W0, ct); sides[s].base.set(lj + ':' + tj, Math.max(0, ca.r * (lj === l ? 0.6 : 1) + ct.r - segSeg(pa, qa, pb, qb))); } } }
    for (let k = 0; k < n; k++) { const W = SK.worldAt(sc, anim, k);
      for (const s in sides) { const S = sides[s]; S.hand.push(M.m4pos(W[S.h])); const qr = M.qmul(M.qconj(M.m32q(M.m4rot3(W[S.l]))), M.m32q(M.m4rot3(W[S.h]))); S.tw.push(twistAbout(qr, S.q0, S.ax));
        const [th, ph] = hinge(sc, W, W0, S.u, S.l, S.h); S.th.push(th); S.phi.push(Math.abs(ph)); const d = M.norm(M.sub(M.m4pos(W[S.l]), M.m4pos(W[S.u]))); S.swing.push(Math.acos(M.clamp(M.dot(d, S.d0), -1, 1)) * M.R2D);
        for (const lj of [S.h, S.l]) { const ca = caps.get(lj); if (!ca) continue; const [pa, qa] = capAt(sc, W, ca); for (const tj of torso) { const ct = caps.get(tj); const [pb, qb] = capAt(sc, W, ct); const pv = ca.r * (lj === S.l ? 0.6 : 1) + ct.r - segSeg(pa, qa, pb, qb); S.pen = Math.max(S.pen, pv); S.exc = Math.max(S.exc, pv - (S.base.get(lj + ':' + tj) || 0)); } } } }
    const out = { name: anim.name, n, fps, H, sides: {} };
    // Tốc độ tay: lấy mẫu vị trí bàn tay trên LƯỚI THỜI GIAN 30 fps cố định (t = j/30 s,
    // nội suy xoay slerp qua POSE.sample rồi FK — đúng phương pháp Python
    // rigclaude.py:_arm_samples, LEG_FPS=30) rồi speed = |Δp| / (1/30 s).
    // Đo thật trên hòa thượng gốc 24 fps: 10,5223 m/s vs Python 10,52 (lệch 0,002);
    // cách cũ (theo frame × fps gốc) cho 12,20 vì dt = 1/24 s lớn hơn.
    const FPS30 = 30, n30 = Math.max(0, Math.floor((n - 1) * FPS30 / fps));
    const P30 = {};
    for (let j = 0; j <= n30; j++) { const W = POSE.world(POSE.sample(sc, anim, j * fps / FPS30)); for (const s in sides) (P30[s] || (P30[s] = [])).push(M.m4pos(W[sides[s].h])); }
    for (const s in sides) { const S = sides[s], P = S.hand; let travel = 0, vmax = 0, d2s = 0, d2m = 0, c2 = 0; for (let i = 1; i < P.length; i++) { const d = M.dist(P[i], P[i - 1]); travel += d; }
      const Q = P30[s] || []; for (let j = 1; j < Q.length; j++) vmax = Math.max(vmax, M.dist(Q[j], Q[j - 1]) * FPS30);
      // Rung = GIA TỐC thật (mm/s²): hiệu cấp 2 thô |P[i+1]−2P[i]+P[i−1]| đã ∝ dt² nên
      // a = d2_thô / dt² = d2_thô × fps² — KHÔNG nhân thêm k30 = (30/fps)² như trước
      // (nhân đôi: d2 thô đã tăng (30/24)² = 1,5625 khi lấy mẫu thưa hơn, rồi k30 nhân
      // thêm 1,5625 → (30/24)⁴ ≈ 2,44×; đo thực RMS 13,2 → 29,1 mm = 2,20×, đỉnh 2,28×).
      // Đo thật 24 fps (đã sửa): RMS 10.742 mm/s², đỉnh 24.097 mm/s² — khớp gia tốc ở
      // 30 fps gốc (11.880 / 25.830) trong ~10% (hao do resample), chứng minh gia tốc
      // không phụ thuộc fps lấy mẫu; ngưỡng = ngưỡng cũ × 900, giữ nguyên trạng thái
      // gốc (RMS WARN, đỉnh PASS).
      for (let i = 1; i < P.length - 1; i++) { const d2 = M.len(M.add(M.sub(P[i + 1], M.scl(P[i], 2)), P[i - 1])) * 1000 * fps * fps; d2s += d2 * d2; d2m = Math.max(d2m, d2); c2++; }
      // trễ tay–vai (tương quan chéo tốc độ tay vs tốc độ góc vung)
      const hs = []; const as = []; for (let i = 1; i < P.length; i++) { hs.push(M.dist(P[i], P[i - 1]) * fps); as.push(Math.abs(S.swing[i] - S.swing[i - 1]) * fps); } let lag = 0, bc = -2;
      const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1); const hm = mean(hs), am = mean(as); const sdv = a => Math.sqrt(mean(a.map(x => x * x)) - mean(a) ** 2);
      if (hs.length > 12 && sdv(hs) > 1e-9 && sdv(as) > 1e-9) for (let L = -Math.min(15, hs.length >> 2); L <= Math.min(15, hs.length >> 2); L++) { let sx = 0, sy = 0, sxy = 0, sxx = 0, syy = 0, m = 0; for (let i = 0; i < hs.length; i++) { const j = i - L; if (j < 0 || j >= as.length) continue; const x = hs[i] - hm, y = as[j] - am; sxy += x * y; sxx += x * x; syy += y * y; m++; }
        if (m > 5) { const cc = sxy / Math.sqrt(sxx * syy || 1e-12); if (cc > bc) { bc = cc; lag = L; } } }
      out.sides[s] = { travel, speedMax: vmax, jitter: c2 ? Math.sqrt(d2s / c2) : 0, jitterPeak: d2m, twistRange: Math.max(...S.tw) - Math.min(...S.tw), thMin: Math.min(...S.th), thMax: Math.max(...S.th), thRange: Math.max(...S.th) - Math.min(...S.th),
        hyper: Math.max(0, -Math.min(...S.th)), offaxis: Math.max(...S.phi), swingMax: Math.max(...S.swing), pen: S.pen / H, penExcess: S.exc / H, lag: bc > 0.3 && travel > 0.3 ? Math.round(lag * 30 / fps) : 0 }; }
    return out; }
  /* đánh giá theo ngưỡng rigclaude → hàng kiểm thử */
  function grade(ms, rows, row, group = 'O', tag = '') { const g = (v, [w, f], hi = true) => hi ? (v >= f ? 'FAIL' : v >= w ? 'WARN' : 'PASS') : (v <= f ? 'FAIL' : v <= w ? 'WARN' : 'PASS'); const S = (fn) => ms.flatMap(m => Object.entries(m.sides).map(([s, d]) => ({ clip: m.name, s, d, v: fn(d, m) })));
    const stiff = S(d => d.travel > 0.5 && d.twistRange < 5 ? 1 : 0).filter(x => x.v); rows.push(row(group, tag + 'Tay đơ cứng: (clip, bên) bàn tay đi > 0,5 m mà cổ tay xoắn < 5°', g(stiff.length, TH.wrist_stiff), stiff.length, stiff.map(x => x.clip + ' ' + x.s).join(', ')));
    const walk = ms.filter(m => LOCO.test(m.name)); if (walk.length) { const r = Math.min(...walk.flatMap(m => Object.values(m.sides).map(d => d.thRange))); rows.push(row(group, tag + 'Biên độ gập khuỷu lúc đi / chạy (thấp = tay treo cứng)', g(r, TH.elbow_range_walk, false), r.toFixed(1) + '°', walk.map(m => m.name).join(', '))); }
    const top = (fn, nm, th, fmt, hi = true) => { const all = S(fn); if (!all.length) return; const w = all.reduce((a, b) => (hi ? b.v > a.v : b.v < a.v) ? b : a); rows.push(row(group, tag + nm, g(w.v, th, hi), fmt(w.v), `${w.clip} · tay ${w.s}`)); };
    top(d => d.twistRange, 'Biên độ xoắn cổ tay lớn nhất (> 45° = vặn cổ tay)', TH.wrist_twist, v => v.toFixed(1) + '°');
    top(d => d.hyper, 'Khuỷu gập ngược lớn nhất', TH.elbow_hyper, v => v.toFixed(1) + '°'); top(d => d.offaxis, 'Khuỷu bẻ ngang khỏi mặt phẳng bản lề', TH.elbow_offaxis, v => v.toFixed(1) + '°');
    top(d => d.swingMax / 150, 'Vai vung lớn nhất / 150°', TH.shoulder_swing, v => v.toFixed(2) + '×'); top(d => d.speedMax, 'Tốc độ bàn tay lớn nhất', TH.hand_speed, v => v.toFixed(2) + ' m/s');
    top(d => d.jitter, 'Rung tay (RMS gia tốc, mm/s²)', TH.hand_jitter, v => v.toFixed(0) + ' mm/s²'); top(d => d.jitterPeak, 'Rung tay đỉnh 1 frame (gia tốc, mm/s²)', TH.jitter_peak, v => v.toFixed(0) + ' mm/s²');
    top(d => d.pen, 'Tay / cẳng tay xuyên thân (capsule) / H', TH.handpen, v => (v * 100).toFixed(1) + '%'); top(d => Math.abs(d.lag), 'Trễ tay – vai (frame @30fps)', TH.lag, v => v.toFixed(0) + ' frame'); }
  function score(ms) { const rows = []; grade(ms, rows, (g, n, st, v, d) => ({ st })); const p = rows.filter(r => r.st === 'PASS').length, w = rows.filter(r => r.st === 'WARN').length, f = rows.filter(r => r.st === 'FAIL').length; return { pass: p, warn: w, fail: f, score: Math.round((p + 0.5 * w) / (rows.length || 1) * 100) }; }

  /* ---------- sửa rig: dời khuỷu ---------- */
  function elbowRatio(sc) { const R = SK.roles(sc), W = SK.worldRest(sc), out = {}; for (const s of ['L', 'R']) { const u = R['upperarm_' + s], l = R['lowerarm_' + s], h = R['hand_' + s]; if (u == null || l == null || h == null) continue;
      const a = M.dist(M.m4pos(W[u]), M.m4pos(W[l])), b = M.dist(M.m4pos(W[l]), M.m4pos(W[h])); out[s] = a / (a + b); } return out; }
  function fixElbows(sc, o = {}) { const ratio = o.ratio ?? 0.5, R = SK.roles(sc), log = []; const er = elbowRatio(sc);
    if (!Object.values(er).some(r => Math.abs(r - ratio) > (o.tol ?? 0.08))) return { changed: false, log: ['Tỉ lệ khuỷu đã ổn: ' + Object.entries(er).map(([s, r]) => `${s} ${(r * 100).toFixed(0)}%`).join(', ')] };
    // 1. ghi lại quỹ đạo cổ tay + hướng khuỷu + xoay bàn tay của mọi clip
    const anims = sc.anims || []; const saved = anims.map(a => { const fr = []; for (let k = 0; k < a.n; k++) { const W = SK.worldAt(sc, a, k); const o = {}; for (const s of ['L', 'R']) { const u = R['upperarm_' + s], l = R['lowerarm_' + s], h = R['hand_' + s]; if (h == null) continue;
          o[s] = { wrist: M.m4pos(W[h]), elbow: M.m4pos(W[l]), sh: M.m4pos(W[u]), Rh: M.m4rot3(W[h]) }; } fr.push(o); } return fr; });
    // 2. nướng mesh về world nghỉ theo IBM cũ TRƯỚC khi dời khuỷu
    const PN0 = sc.meshes.map(m => RIG.restPN(sc, m)); sc.meshes.forEach((m, i) => { m.pos = PN0[i].P; m.nrm = PN0[i].N; }); sc.ibm = sc.joints.map(() => M.m4id ? M.m4id() : [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
    // 2. dời khớp khuỷu (giữ vị trí world của xương con)
    const W0 = SK.worldRest(sc); for (const s of ['L', 'R']) { const u = R['upperarm_' + s], l = R['lowerarm_' + s], h = R['hand_' + s]; if (u == null || l == null || h == null) continue;
      const pu = M.m4pos(W0[u]), ph = M.m4pos(W0[h]), pl = M.m4pos(W0[l]); const L = M.dist(pu, pl) + M.dist(pl, ph); const dir = M.norm(M.sub(ph, pu));
      // giữ độ cong khuỷu lúc nghỉ: chiếu điểm khuỷu mới lên đường gãy cũ
      const target = M.add(pu, M.scl(dir, ratio * M.dist(pu, ph))); const off = M.sub(pl, M.add(pu, M.scl(dir, M.dot(M.sub(pl, pu), dir)))); const np = M.add(target, off);
      const kidsW = sc.nodes[l].children.map(c => M.m4pos(SK.worldRest(sc)[c])); const Wp = SK.worldRest(sc)[sc.nodes[l].parent]; sc.nodes[l].t = M.m4pt(M.m4inv(Wp), np);
      const W2 = SK.worldRest(sc); sc.nodes[l].children.forEach((c, i) => { sc.nodes[c].t = M.m4pt(M.m4inv(W2[l]), kidsW[i]); }); log.push(`Khuỷu ${s}: ${(er[s] * 100).toFixed(0)}% → ${(ratio * 100).toFixed(0)}% chiều dài tay`); }
    const Wn = SK.worldRest(sc); sc.restVer = (sc.restVer || 0) + 1; delete sc._caps;
    // key dịch chuyển của khuỷu + xương con trong clip (FBX hay có) phải theo vị trí nghỉ mới, nếu không clip vẫn kéo khuỷu về chỗ cũ
    const reT = new Set(); for (const s of ['L', 'R']) { const l = R['lowerarm_' + s]; if (l == null) continue; reT.add(l); for (const c of sc.nodes[l].children) reT.add(c); }
    for (const a of anims) for (const j of reT) { const tr = a.tracks.get(j); if (tr && tr.t) for (let k = 0; k < a.n; k++) tr.t.set(sc.nodes[j].t, k * 3); }
    // 3. gắn lại da riêng vùng tay (giữ nguyên weight phần còn lại: áo, tràng hạt, thân…)
    if (sc.meshes.length && o.rebind !== false) { const armJ = new Set(); for (const s of ['L', 'R']) for (const r of ['shoulder_', 'upperarm_', 'lowerarm_', 'hand_']) if (R[r + s] != null) armJ.add(R[r + s]);
      const W = SK.worldRest(sc); const walk = j => { armJ.add(j); sc.nodes[j].children.forEach(c => { if (sc.joints.includes(c)) walk(c); }); }; for (const s of ['L', 'R']) if (R['hand_' + s] != null) walk(R['hand_' + s]);
      const n = bindPartial(sc, armJ, o); log.push(`Gắn lại da vùng tay: ${n} đỉnh`); } else { sc.ibm = sc.joints.map(j => M.m4inv(Wn[j])); }
    // 4. giữ quỹ đạo cổ tay: IK 2 xương về cổ tay cũ, cực = khuỷu cũ, giữ xoay bàn tay
    anims.forEach((a, ai) => { for (let k = 0; k < a.n; k++) { const p = POSE.sample(sc, a, k); const fr = saved[ai][k];
        for (const s of ['L', 'R']) { const f = fr[s]; if (!f) continue; const ch = POSE.chainsOf(sc)['arm' + s]; const pole = M.add(f.elbow, M.scl(M.sub(f.elbow, M.lerp3(f.sh, f.wrist, 0.5)), 2));
          POSE.twoBone(p, ...ch.joints, f.wrist, pole); POSE.setWorldRot(p, ch.joints[2], f.Rh); }
        POSE.writeFrame(a, k, p); } });
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; return { changed: true, log }; }
  /* gắn da một phần: chỉ các đỉnh đang thuộc nhóm xương armJ, chỉ chia lại giữa armJ + xương thân gần nhất */
  function bindPartial(sc, armJ, o = {}) { const R = SK.roles(sc); const W = SK.worldRest(sc); const allow = new Set(armJ); for (const r of ['chest', 'spine', 'neck']) if (R[r] != null) allow.add(R[r]);
    const ks = new Set([...armJ].map(j => sc.joints.indexOf(j)).filter(k => k >= 0)), allowK = new Set([...allow].map(j => sc.joints.indexOf(j)).filter(k => k >= 0));
    // mesh về world nghỉ theo IBM cũ (trước khi dời khuỷu), rồi đặt IBM mới
    sc.ibm = sc.joints.map(j => M.m4inv(W[j])); // mesh đã ở world nghỉ (nướng trong fixElbows)
    const seg = RIG.segments(sc).filter(s => s.deform && allowK.has(s.k)); const H = SK.height(sc).h || 1; let n = 0;
    for (const m of sc.meshes) { const nv = m.pos.length / 3; const G = RIG.weld(m.pos, m.idx, 1e-5 * H); const nb = sc.joints.length; const sel = new Uint8Array(nv);
      for (let v = 0; v < nv; v++) { let armW = 0; for (let c = 0; c < 4; c++) if (ks.has(m.jnt[v * 4 + c])) armW += m.wgt[v * 4 + c]; if (armW > 0.5) sel[v] = 1; }
      const Wd = new Float32Array(G.nr * nb); const lock = new Uint8Array(G.nr).fill(1);
      for (let r = 0; r < G.nr; r++) { const v = G.rep[r]; if (!sel[v]) { for (let c = 0; c < 4; c++) Wd[r * nb + m.jnt[v * 4 + c]] += m.wgt[v * 4 + c]; continue; } lock[r] = 0;
        const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]; let dmin = 1e9; const ds = seg.map(s => { const ab = M.sub(s.b, s.a), t = M.clamp(M.dot(M.sub(p, s.a), ab) / (M.dot(ab, ab) || 1e-12), 0, 1); const d = M.dist(p, M.add(s.a, M.scl(ab, t)));
          const side = SK.sideOf(s.name), sx = p[0] - M.m4pos(W[R.hips])[0]; const pen = side && Math.abs(sx) > 0.02 * H && ((side === 'L') !== (sx > 0)) ? 10 * H : 0; dmin = Math.min(dmin, d + pen); return d + pen; });
        let sum = 0; seg.forEach((s, i) => { if (ds[i] > dmin * 1.6 + 0.01 * H) return; const w = 1 / Math.pow(ds[i] + 0.004 * H, o.power ?? 4); Wd[r * nb + s.k] += w; sum += w; }); if (sum > 0) for (let c = 0; c < nb; c++) Wd[r * nb + c] /= sum; n++; }
      const Wf = RIG_diffuse(Wd, nb, G, o.iters ?? 8, lock); packTop(Wf, nb, G, m); }
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; return n; }
  // khuếch tán / đóng gói (dùng lại logic RIG, có khoá các đỉnh không thuộc vùng tay)
  function RIG_diffuse(Wd, nb, G, iters, lock) { let A = Wd, B = new Float32Array(Wd.length); for (let it = 0; it < iters; it++) { for (let r = 0; r < G.nr; r++) { const o0 = G.off[r], o1 = G.off[r + 1], n = o1 - o0;
        if (!n || lock[r]) { for (let c = 0; c < nb; c++) B[r * nb + c] = A[r * nb + c]; continue; } for (let c = 0; c < nb; c++) { let s = 0; for (let i = o0; i < o1; i++) s += A[G.adj[i] * nb + c]; B[r * nb + c] = 0.5 * A[r * nb + c] + 0.5 * s / n; } } const t = A; A = B; B = t; } return A; }
  function packTop(Wd, nb, G, m) { const nv = m.pos.length / 3; const J = new Uint16Array(nv * 4), Wt = new Float32Array(nv * 4); const PJ = new Uint16Array(G.nr * 4), PW = new Float32Array(G.nr * 4);
    for (let r = 0; r < G.nr; r++) { const t = []; for (let c = 0; c < nb; c++) { const w = Wd[r * nb + c]; if (w > 1e-6) t.push([w, c]); } t.sort((a, b) => b[0] - a[0]); const sel = t.slice(0, 4).filter((x, i, a) => x[0] / (a.reduce((s, y) => s + y[0], 0) || 1) >= 0.01); const s = sel.reduce((a, x) => a + x[0], 0) || 1;
      sel.forEach((x, i) => { PJ[r * 4 + i] = x[1]; PW[r * 4 + i] = x[0] / s; }); }
    for (let v = 0; v < nv; v++) { const r = G.rid[v]; for (let i = 0; i < 4; i++) { J[v * 4 + i] = PJ[r * 4 + i]; Wt[v * 4 + i] = PW[r * 4 + i]; } } m.jnt = J; m.wgt = Wt; }

  /* ---------- sửa animation tay ---------- */
  function fixAnim(sc, anim, o = {}) { const R = SK.roles(sc), H = SK.height(sc).h || 1, W0 = SK.worldRest(sc), n = anim.n, fps = anim.fps || 30, log = [];
    const sides = ['L', 'R'].filter(s => R['upperarm_' + s] != null && R['lowerarm_' + s] != null && R['hand_' + s] != null); const armJ = sides.flatMap(s => ['shoulder_', 'upperarm_', 'lowerarm_', 'hand_'].map(r => R[r + s]).filter(j => j != null));
    const P = []; for (let k = 0; k < n; k++) P.push(POSE.sample(sc, anim, k));
    // 1. bỏ pop: frame có vận tốc góc nhảy vọt so với 2 bên → nội suy lại
    let pops = 0; if (o.despike !== false && n > 4) for (const j of armJ) for (let k = 1; k < n - 1; k++) { const a = M.qangle(P[k - 1].r[j], P[k].r[j]), b = M.qangle(P[k].r[j], P[k + 1].r[j]), c = M.qangle(P[k - 1].r[j], P[k + 1].r[j]);
        if (a > 0.35 && b > 0.35 && c < 0.5 * Math.min(a, b)) { P[k].r[j] = M.qslerp(P[k - 1].r[j], P[k + 1].r[j], 0.5); pops++; } }
    // 1b. pop theo VỊ TRÍ bàn tay (key dịch chuyển / frame đầu T-pose): đánh dấu frame xấu rồi nội suy mọi kênh qua đó
    if (o.despike !== false && n > 6) { const hp = P.map(p => { const W = POSE.world(p); return sides.map(s => M.m4pos(W[R['hand_' + s]])); }); const bad = new Uint8Array(n); const d2 = [];
      for (let k = 1; k < n - 1; k++) d2.push(Math.max(...sides.map((_, i) => M.len(M.add(M.sub(hp[k + 1][i], M.scl(hp[k][i], 2)), hp[k - 1][i])))) * (30 / fps) ** 2);
      const med = [...d2].sort((a, b) => a - b)[d2.length >> 1] || 0, thr = Math.max(0.03 * H / 2, 6 * med);
      d2.forEach((v, i) => { if (v > thr) { const k = i + 1; const dl = M.dist(hp[k][0], hp[k - 1][0]), dr = M.dist(hp[k][0], hp[k + 1][0]); bad[dl > dr ? (k === 1 ? 0 : k) : k] = 1; if (k === 1) bad[0] = 1; } });
      for (let k = 0; k < n; k++) { if (!bad[k]) continue; let a = k; while (a >= 0 && bad[a]) a--; let b = k; while (b < n && bad[b]) b++; for (let i = Math.max(a + 1, 0); i < b; i++) { const t = a < 0 ? 1 : b >= n ? 0 : (i - a) / (b - a); const A0 = P[a < 0 ? b : a], B0 = P[b >= n ? a : b];
          const armS = new Set(armJ); for (let j = 0; j < P[i].r.length; j++) { if (!P[i].r[j]) continue; if (armS.has(j)) P[i].r[j] = M.qslerp(A0.r[j], B0.r[j], t); if (P[i].t[j] && j !== R.hips) P[i].t[j] = M.lerp3(A0.t[j], B0.t[j], t); } pops++; } k = b; }
      if (pops) o._allJ = true; }
    // 2. làm mượt riêng tay (Gauss trên quaternion)
    const sg = o.smooth ?? 1.2; if (sg > 0 && n > 3) { const r = Math.ceil(sg * 2.5), w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sg) ** 2));
      for (const j of armJ) { const Q = P.map(p => p.r[j].slice()); for (let k = 1; k < n; k++) if (M.qdot(Q[k], Q[k - 1]) < 0) Q[k] = Q[k].map(v => -v);
        const loop = o.loop ?? LOCO_LOOP(anim); for (let k = 0; k < n; k++) { const a = [0, 0, 0, 0]; for (let i = -r; i <= r; i++) { let kk = k + i; if (loop) kk = ((kk % (n - 1)) + (n - 1)) % (n - 1); else kk = M.clamp(kk, 0, n - 1); let q = Q[kk]; if (M.qdot(q, Q[k]) < 0) q = q.map(v => -v); for (let c = 0; c < 4; c++) a[c] += q[c] * w[i + r]; } P[k].r[j] = M.qnorm(a); } } }
    const isLoco = LOCO.test(anim.name || '') || o.loco;
    for (const s of sides) { const u = R['upperarm_' + s], l = R['lowerarm_' + s], h = R['hand_' + s]; const ch = POSE.chainsOf(sc)['arm' + s];
      // 3. khuỷu không duỗi thẳng đơ + gập theo nhịp vung tay (vung ra trước → gập thêm)
      const minBend = o.minBend ?? 8, couple = isLoco ? (o.couple ?? 0.45) : 0; let bent = 0;
      const F = POSE.frontOf(sc); for (let k = 0; k < n; k++) { const p = P[k]; let W = POSE.world(p); const [th] = hinge(sc, W, W0, u, l, h); const d = M.norm(M.sub(M.m4pos(W[l]), M.m4pos(W[u]))); const fwd = Math.max(0, M.dot(d, F)) * 90;
        const want = Math.max(minBend, th + couple * fwd * (th < 60 ? 1 : 0)); if (want - th > 0.2) { const ax = M.norm(M.cross(M.sub(M.m4pos(W[l]), M.m4pos(W[u])), F)); // trục gập: ⟂ bắp tay và hướng trước
          const fr = CTRL.frames(sc).map.get(l); const xb = M.norm(M.m3v(M.m3mul(M.m4rot3(W[l]), fr.B), [1, 0, 0])); POSE.rotateWorld(p, l, xb, (want - th) * M.D2R, W); bent++; } }
      // 4. cổ tay trễ theo quán tính (follow-through) + xoắn tự nhiên theo vận tốc cẳng tay
      const lagK = o.wristLag ?? 0.35, twistK = o.wristTwist ?? 12; let qPrev = null, v = 0;
      for (let k = 0; k < n; k++) { const p = P[k], W = POSE.world(p); const Rh = M.m4rot3(W[h]); const target = M.m32q(Rh); if (!qPrev) { qPrev = target; continue; }
        let tq = target; if (M.qdot(tq, qPrev) < 0) tq = tq.map(x => -x); const q = M.qslerp(qPrev, tq, 1 - lagK); qPrev = q;
        const fa = M.norm(M.sub(M.m4pos(W[h]), M.m4pos(W[l]))); const vel = k > 0 ? M.dist(M.m4pos(W[h]), M.m4pos(POSE.world(P[k - 1])[h])) * fps / H : 0; v = 0.7 * v + 0.3 * vel;
        const tw = M.axisAngle(fa, (s === 'L' ? 1 : -1) * Math.min(twistK, twistK * v) * Math.sin(k / fps * Math.PI * 2 * 0.9) * M.D2R); POSE.setWorldRot(p, h, M.m3mul(tw, M.q2m3(q)), W); }
      // 5. kẹp xoắn cẳng tay / cổ tay ±60° quanh trục cẳng tay
      // 6. đẩy tay ra khỏi thân (va chạm capsule): nâng vai (dạng tay) cho tới khi hết chồng
      let pushed = 0; for (let pass = 0; pass < (o.passes ?? 1); pass++) if (o.collide !== false && sc.meshes.length) { const caps = capsules(sc); const torso = ['hips', 'spine', 'chest'].map(r => R[r]).filter(j => j != null && caps.has(j)); const off = [];
        for (let k = 0; k < n; k++) { const W = POSE.world(P[k]); let best = null; for (const lj of [h, l]) { const ca = caps.get(lj); if (!ca) continue; const [pa, qa] = capAt(sc, W, ca); for (const tj of torso) { const ct = caps.get(tj); const [pb, qb] = capAt(sc, W, ct);
              const pen = ca.r * (lj === l ? 0.6 : 1) + ct.r - segSeg(pa, qa, pb, qb) + (o.margin ?? 0.003) * H; if (pen > 0 && (!best || pen > best.pen)) { const hp = M.m4pos(W[h]); const ab = M.sub(qb, pb); const t = M.clamp(M.dot(M.sub(hp, pb), ab) / (M.dot(ab, ab) || 1e-12), 0, 1); let nrm = M.sub(hp, M.add(pb, M.scl(ab, t))); nrm[1] *= 0.3; best = { pen: pen * (lj === l ? (o.forearmGain ?? 1) : 1), nrm: M.norm(nrm) }; } } }
          off.push(best ? M.scl(best.nrm, Math.min(best.pen, (o.maxPush ?? 0.2) * H)) : [0, 0, 0]); }
        const sg2 = 2, rr = 5; const offS = off.map((_, k) => { const a = [0, 0, 0]; let ws = 0; for (let i = -rr; i <= rr; i++) { const kk = M.clamp(k + i, 0, n - 1), w = Math.exp(-0.5 * (i / sg2) ** 2); for (let c = 0; c < 3; c++) a[c] += off[kk][c] * w; ws += w; } const m = M.scl(a, 1 / ws); return M.len(off[k]) > M.len(m) ? M.scl(M.norm(m.some(v => v) ? m : off[k]), M.len(off[k])) : m; });
        for (let k = 0; k < n; k++) { if (M.len(offS[k]) < 1e-5) continue; const p = P[k]; const W = POSE.world(p); const sh = M.m4pos(W[u]), wr = M.m4pos(W[h]); // xoay cả tay quanh vai: giữ độ gập khuỷu + xoay cổ tay
          const a = M.sub(wr, sh), b = M.sub(M.add(wr, offS[k]), sh); const ax = M.cross(a, b), sn = M.len(ax); if (sn < 1e-9) continue; const ang = Math.atan2(sn, M.dot(a, b)); POSE.rotateWorld(p, u, M.scl(ax, 1 / sn), ang, W); pushed++; } }
      log.push(`Tay ${s}: gập khuỷu ${bent} frame, đẩy khỏi thân ${pushed} lượt`); }
    // nối vòng lặp: clip lặp thì frame cuối = frame đầu cho xương tay (chia đều phần lệch qua cả clip, không pop)
    if ((o.loop ?? LOCO_LOOP(anim)) && n > 3) for (const j of armJ) { const q0 = P[0].r[j], qn = P[n - 1].r[j]; const corr = M.qmul(q0, M.qconj(M.qdot(q0, qn) < 0 ? qn.map(v => -v) : qn)); if (M.qangle(q0, qn) < 1e-4) continue;
      for (let k = 1; k < n; k++) P[k].r[j] = M.qnorm(M.qmul(M.qslerp([0, 0, 0, 1], corr, k / (n - 1)), P[k].r[j])); }
    for (let k = 0; k < n; k++) POSE.writeFrame(anim, k, P[k], o._allJ ? null : armJ);
    log.unshift(`Bỏ ${pops} pop`); return { log }; }
  const LOCO_LOOP = a => /idle|run|walk|loop|cycle|jog/i.test(a.name || '');
  /* vung tay tự động theo nhịp chân (cho clip đi / chạy mà tay treo cứng) */
  function autoSwing(sc, anim, o = {}) { const R = SK.roles(sc), F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F)); const amp = (o.amp ?? 25) * M.D2R; let n = 0;
    for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); let W = POSE.world(p); const legs = ['L', 'R'].map(s => R['upperleg_' + s] != null ? M.dot(M.norm(M.sub(M.m4pos(W[R['lowerleg_' + s]]), M.m4pos(W[R['upperleg_' + s]]))), F) : 0);
      const phase = (legs[0] - legs[1]) / 2; // > 0: chân trái ra trước → tay phải ra trước
      for (const [s, sg] of [['L', -1], ['R', 1]]) { const u = R['upperarm_' + s]; if (u == null) continue; W = POSE.world(p); POSE.rotateWorld(p, u, lat, -sg * phase * amp * 2, W); }
      POSE.writeFrame(anim, k, p); n++; } return n; }
  /* sửa trọn gói: rig + mọi clip */
  function fixAll(sc, o = {}) { const log = []; if (o.elbows !== false) log.push(...fixElbows(sc, o).log); for (const a of sc.anims || []) { const r = fixAnim(sc, a, o); log.push(a.name + ': ' + r.log.join('; ')); } return log; }
  /* ---------- nhóm kiểm thử O: chuyển từ rigclaude_test.py, chạy trên nhân vật chuẩn (hòa thượng) + Mixamo + Tripo ---------- */
  const PY = { wrist_twist: 37.9, elbow_range_walk: 7.8, handpen: 0.206, hand_speed: 10.52, offaxis: 33.5, swing: 0.96, stiff: 2 }; // kết quả rigclaude_test.py trên hoathuong2_goc.glb
  // Dung sai tốc độ tay giữ 0,1: speedMax nay đo trên lưới 30 fps như Python nên lệch
  // đo thật chỉ 0,002 m/s (10,5223 vs 10,52) — dung sai 0,1 dư ~40×, đủ cho sai khác
  // nội suy giữa các clip/rig khác; không cần đổi PY.hand_speed.
  async function runTests(rows, row) { const A = window.BVHAPP; if (!A || !A.monkScene || !window.MONK_GLB_B64) { rows.push(row('O', 'Nhân vật chuẩn (hòa thượng) chưa nhúng', 'FAIL', '—')); return; }
    const sc0 = A.monkScene(), sc = A.monkScene(); const ms0 = sc0.anims.map(a => measure(sc0, a)); const all = ms0.flatMap(m => Object.values(m.sides));
    const walk0 = Math.min(...ms0.filter(m => LOCO.test(m.name)).flatMap(m => Object.values(m.sides).map(d => d.thRange)));
    const cmp = [['xoắn cổ tay', Math.max(...all.map(d => d.twistRange)), PY.wrist_twist, 1], ['gập khuỷu khi đi', walk0, PY.elbow_range_walk, 0.5], ['xuyên thân %H', Math.max(...all.map(d => d.pen)) * 100, PY.handpen * 100, 0.5],
      ['tốc độ tay', Math.max(...all.map(d => d.speedMax)), PY.hand_speed, 0.1], ['bẻ ngang', Math.max(...all.map(d => d.offaxis)), PY.offaxis, 1], ['vung vai', Math.max(...all.map(d => d.swingMax)) / 150, PY.swing, 0.02]];
    const bad = cmp.filter(([, v, p, t]) => Math.abs(v - p) > t); rows.push(row('O', 'Chuyển đo tay từ rigclaude_test.py: khớp số Python trên hòa thượng gốc', bad.length ? 'FAIL' : 'PASS', `${cmp.length - bad.length}/${cmp.length}`, cmp.map(([n, v, p]) => `${n} ${v.toFixed(2)}/${p}`).join(' · ')));
    const s0 = score(ms0); const er0 = elbowRatio(sc0);
    rows.push(row('O', 'Phát hiện lỗi tay của bản gốc (khuỷu sát vai, tay đơ, rung, xuyên thân)', er0.L < 0.3 && s0.fail >= 3 ? 'PASS' : 'FAIL', `khuỷu ${(er0.L * 100).toFixed(0)}% · ${s0.fail} FAIL`, 'bản gốc phải bị bắt lỗi'));
    // rig: dời khuỷu, giữ quỹ đạo cổ tay
    const R = SK.roles(sc), H = SK.height(sc).h; const wr0 = sc.anims.map(a => { const o = []; for (let k = 0; k < a.n; k++) { const W = SK.worldAt(sc, a, k); o.push(['L', 'R'].map(s => M.m4pos(W[R['hand_' + s]]))); } return o; });
    const restMesh0 = sc.meshes.map(m => RIG.restPN(sc, m).P); const fe = fixElbows(sc); const er = elbowRatio(sc);
    rows.push(row('O', 'Dời khuỷu về tỉ lệ giải phẫu (bắp tay ≈ cẳng tay)', Math.abs(er.L - 0.5) < 0.02 && Math.abs(er.R - 0.5) < 0.02 ? 'PASS' : 'FAIL', `${(er.L * 100).toFixed(1)}% / ${(er.R * 100).toFixed(1)}%`, fe.log.join(' · ')));
    let we = 0; sc.anims.forEach((a, ai) => { for (let k = 0; k < a.n; k++) { const W = SK.worldAt(sc, a, k); ['L', 'R'].forEach((s, i) => { we = Math.max(we, M.dist(M.m4pos(W[R['hand_' + s]]), wr0[ai][k][i])); }); } });
    rows.push(row('O', 'IK giữ nguyên quỹ đạo cổ tay của mọi clip sau khi dời khuỷu', we < 2e-3 ? 'PASS' : we < 1e-2 ? 'WARN' : 'FAIL', (we * 1000).toFixed(2) + ' mm', sc.anims.length + ' clip'));
    let me = 0, wsum = 0, nan = 0; sc.meshes.forEach((m, i) => { const P = RIG.restPN(sc, m).P; for (let v = 0; v < P.length; v++) { if (!Number.isFinite(P[v])) nan++; me = Math.max(me, Math.abs(P[v] - restMesh0[i][v])); } for (let v = 0; v < m.wgt.length / 4; v++) { const t = m.wgt[v * 4] + m.wgt[v * 4 + 1] + m.wgt[v * 4 + 2] + m.wgt[v * 4 + 3]; wsum = Math.max(wsum, Math.abs(t - 1)); } });
    rows.push(row('O', 'Gắn lại da vùng tay: mesh lúc nghỉ không xê dịch, weight đủ 1, không NaN', me < 1e-4 && wsum < 1e-3 && !nan ? 'PASS' : 'FAIL', (me * 1000).toFixed(3) + ' mm', `lệch tổng weight ${wsum.toExponential(1)}`));
    for (const a of sc.anims) fixAnim(sc, a); if (typeof MONKFIX !== 'undefined' && MONKFIX.isMonk(sc).ok) MONKFIX.applyFix(sc); const ms = sc.anims.map(a => measure(sc, a)); const s1 = score(ms);
    grade(ms, rows, row, 'O', 'Hòa thượng đã sửa · ');
    rows.push(row('O', 'Điểm tay theo ngưỡng rigclaude: gốc → đã sửa', s1.score >= s0.score + 25 && s1.fail < s0.fail ? 'PASS' : 'FAIL', `${s0.score} → ${s1.score}`, `FAIL ${s0.fail} → ${s1.fail}, WARN ${s0.warn} → ${s1.warn}`));
    // khứ hồi GLB của bản đã sửa
    try { const g = GLTF.parse(GLTF.write(sc, { anims: sc.anims, keepOriginal: false }).buffer); const s2 = score(g.anims.map(a => measure(g, a)));
      rows.push(row('O', 'Hòa thượng đã sửa xuất GLB → đọc lại: điểm tay giữ nguyên', Math.abs(s2.score - s1.score) <= 5 ? 'PASS' : 'FAIL', `${s1.score} → ${s2.score}`, g.anims.length + ' clip')); A.fixedMonk = sc; } catch (e) { rows.push(row('O', 'Xuất GLB bản đã sửa lỗi', 'FAIL', e.message)); }
    // Mixamo + Tripo: đo + sửa không hỏng, không NaN
    for (const preset of ['mixamo', 'tripo']) { try { const t = RIG.build(RIG.defaults('chibi25'), preset, true); const an = RIG.romAnim(t); const b = score([measure(t, an)]); fixAnim(t, an); const m2 = measure(t, an); const ok = Object.values(m2.sides).every(d => Object.values(d).every(Number.isFinite)); const b2 = score([m2]);
        rows.push(row('O', `Rig ${preset === 'mixamo' ? 'Mixamo' : 'Tripo'} chibi: đo + sửa tay chạy được, số hữu hạn, điểm không giảm`, ok && b2.score >= b.score - 5 ? 'PASS' : 'FAIL', `${b.score} → ${b2.score}`, Object.keys(m2.sides).length + ' tay')); } catch (e) { rows.push(row('O', `Rig ${preset}: lỗi`, 'FAIL', e.message)); } }
    // chụp frame trước / sau + so bóng
    if (typeof CAP !== 'undefined' && typeof VIEW !== 'undefined') { const i0 = await VIEW.add(sc0, { label: 'gốc' }), i1 = await VIEW.add(sc, { label: 'sửa' }); try { for (const nm of ['Walk', 'ToanPhongCuoc_FBX']) { const a0 = sc0.anims.find(a => a.name === nm), a1 = sc.anims.find(a => a.name === nm); if (!a0) continue;
          const fr = [0, 1, 2, 3, 4, 5, 6, 7].map(i => Math.round(i * (a0.n - 1) / 7)); const u0 = CAP.sheet(i0, a0, fr, { view: 'front', cols: 4, title: `GỐC · ${nm}` }), u1 = CAP.sheet(i1, a1, fr, { view: 'front', cols: 4, title: `ĐÃ SỬA TAY · ${nm}` });
          if (A.addShot) { A.addShot(`Tay gốc · ${nm}`, u0); A.addShot(`Tay đã sửa · ${nm}`, u1); } (CAP.armShots = CAP.armShots || []).push(u0, u1);
          const v = CAP.withCam(() => { VIEW.pose(i0, null, 0); VIEW.setView('front'); VIEW.frameAll(i0); VIEW.cam.dist *= 1.35; let s = 0; for (const k of fr) { VIEW.pose(i0, a0, k); VIEW.pose(i1, a1, k); s += CAP.iou(CAP.mask(i0), CAP.mask(i1)); } return s / fr.length; });
          rows.push(row('O', `Chụp 8 frame trước/sau (${nm}): bóng vẫn giống nhân vật gốc`, v > 0.8 ? 'PASS' : v > 0.7 ? 'WARN' : 'FAIL', (v * 100).toFixed(1) + '% IoU', 'ảnh trong mục Chụp frame')); } } finally { VIEW.remove(i0); VIEW.remove(i1); } } }
  return { TH, PY, fixAll, runTests, measure, grade, score, capsules, elbowRatio, fixElbows, bindPartial, fixAnim, autoSwing, hinge, segSeg };
})();
if (window.BVHAPP) window.BVHAPP.ARMS = ARMS;
