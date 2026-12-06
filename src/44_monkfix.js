"use strict";
/* ===================================================================================
   44_monkfix.js — SỬA LỖI THẬT ĐANG CÓ TRÊN HÒA THƯỢNG (Đội K, v7)
   Áp cho ĐÚNG rig hòa thượng mẫu (33 khớp mixamorig + áo dài + clip ToanPhongCuoc_FBX),
   chạy SAU pipeline hiện có (ARMS.fixAll: dời khuỷu + gắn lại da tay + đẩy tay).
   Chỉ sửa trong bộ nhớ: clip + weight đã sửa, bản gốc giữ nguyên để hoàn tác/so sánh.
   KHÔNG sửa file nhị phân, KHÔNG sửa 11_tests.js, KHÔNG đổi ngưỡng.

   Lỗi sửa (số đo v6 live, sau ARMS.fixAll):
   1. Tay/cẳng tay xuyên thân (nhóm O): pen tay L 3,39% > ngưỡng 3% ở ToanPhongCuoc_FBX
      → đẩy khuỷu/cẳng tay ra ngoài bằng pole target + mở góc vai, làm mượt đường tay.
      Kèm WARN: xoắn cổ tay 37,6° (gỡ xoắn về < 25°) + tay rung 13,7 mm (Run L).
   2. Áo dài tách/dính thân (nhóm P): weight chân L/R lệch 15,9% / 7,0% (vạt áo dồn về
      chân trái) + 374 đỉnh rò → gỡ rò bằng PARTS.fixLeaks + gradient váy áo theo chiều
      cao (eo theo hông, gấu theo chân theo phía hình học; dưới gối giữ nguyên).
      (Đã thử và loại 2 cách: “gán theo đoạn xương gần nhất” — phía gần nhất cũng lệch
      2208/1111 và nhầm chỉ số node/khớp sinh thêm rò; “đối xứng hoá trung bình” — không
      đổi xương chủ đạo nên tỉ lệ gần như giữ nguyên.)
   3. Kiểm lại toàn bộ test: FAIL phải hết, WARN giảm, không sinh FAIL mới.
   4. Râu méo khi xoay cổ (user báo 2026-12-04 12:18, ảnh trang live v7): râu KHÔNG phải
      mesh riêng — là vùng đỉnh của mesh Body dưới cằm/trước cổ, xác định bằng HÌNH HỌC
      (lớp trước nhất của dải giữa trước mặt, xem findBeardVerts). Đo thật (trình duyệt
      thật, bản build test — số râu đo trên build 162a2f9c…, selfCheck 20/21 xác nhận
      lại trên build 362d82ab…, chỉ khác code tự kiểm + comment, logic sửa râu giống hệt): vùng
      râu 612 đỉnh, lõi 535, feather 77;
      weight trước Head 0,524 / Spine2 0,403 / Neck 0,010 (max Neck 0,115, 156/612 đỉnh
      ăn Neck; chủ đạo Head 319 / Spine2 293) → xoay cổ ±30° râu lệch khỏi chuyển động
      cứng theo đầu TB 107,2 mm / max 257,5 mm (lõi TB 109,7 / max 254,1 mm, 275/535
      đỉnh lõi > 2 mm); xoay đầu ±30°: TB 109,6 mm / max 257,7 mm. Sửa: lõi râu →
      100% Head, biên làm mượt (dốc z 0,005H, dốc x/y 0,01H); sau sửa lệch lõi = 0 mm
      (toàn vùng TB 2,4 mm, 29/612 đỉnh > 2 mm — chỉ còn biên feather mỏng), max Neck
      lõi = 0, hoàn tác khôi phục đúng. Xem fixBeardWeights / measureBeard.
   =================================================================================== */
const MONKFIX = (() => {
  const CLIP = 'ToanPhongCuoc_FBX';
  // jitterWarn theo gia tốc (mm/s²): ngưỡng cũ 8 mm @30fps × 30² = 7200
  // (ARMS.measure nay trả jitter là gia tốc; xem 20_arms.js).
  const TH = { pen: 0.03, penTarget: 0.015, twistWarn: 25, twistTarget: 24, jitterWarn: 7200, asymWarn: 0.03 };
  const _st = new WeakMap(); // sc -> { applied, report, orig: { clips: Map, weights: [...] } }
  const state = sc => { let s = _st.get(sc); if (!s) { s = { applied: false, report: null, orig: null }; _st.set(sc, s); } return s; };

  /* ---------- nhận diện đúng rig hòa thượng ---------- */
  function isMonk(sc) {
    if (!sc || !Array.isArray(sc.joints)) return { ok: false, reason: 'không có rig' };
    if (sc.joints.length !== 33) return { ok: false, reason: `số khớp ${sc.joints.length} ≠ 33` };
    if (!sc.joints.every(j => /^mixamorig:/.test(sc.nodes[j].name))) return { ok: false, reason: 'không phải tên xương mixamorig' };
    const R = SK.roles(sc);
    for (const r of ['hips', 'spine', 'chest', 'upperarm_L', 'lowerarm_L', 'hand_L', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'upperleg_R', 'lowerleg_R'])
      if (R[r] == null) return { ok: false, reason: 'thiếu vai trò ' + r };
    if (!(sc.anims || []).some(a => a.name === CLIP)) return { ok: false, reason: 'không có clip ' + CLIP };
    const H = SK.height(sc).h || 0;
    if (H < 1.5 || H > 2.5) return { ok: false, reason: 'cao ' + H.toFixed(2) + ' m, không phải hòa thượng mẫu (~2,0 m)' };
    return { ok: true, reason: `hòa thượng mẫu: 33 khớp mixamorig, cao ${H.toFixed(2)} m, ${(sc.anims || []).length} clip` };
  }

  /* ---------- đo bằng đúng thước nhóm O/H/P (không bịa thước mới) ---------- */
  function measure(sc) {
    const chk = isMonk(sc); if (!chk.ok) return { ok: false, reason: chk.reason };
    const anim = sc.anims.find(a => a.name === CLIP);
    const ms = sc.anims.map(a => ARMS.measure(sc, a));
    const m = ms.find(x => x.name === CLIP);
    const rows = []; ARMS.grade(ms, rows, (g, n, st, v, d) => ({ group: g, name: n, status: st, value: v, detail: d }), 'O', '');
    const sc2 = ARMS.score(ms);
    const leaks = PARTS.leaks(sc).count;
    const st = PARTS.stats(sc);
    const shareL = st.leg_L.vertShare, shareR = st.leg_R.vertShare;
    return { ok: true, clip: CLIP, n: m.n, H: m.H,
      penL: +(m.sides.L.pen * 100).toFixed(2), penR: +(m.sides.R.pen * 100).toFixed(2),
      twistL: +m.sides.L.twistRange.toFixed(1), twistR: +m.sides.R.twistRange.toFixed(1),
      twistMax: +Math.max(m.sides.L.twistRange, m.sides.R.twistRange).toFixed(1),
      jitterL: +m.sides.L.jitter.toFixed(1), jitterR: +m.sides.R.jitter.toFixed(1),
      jitterMax: +Math.max(...ms.flatMap(x => [x.sides.L.jitter, x.sides.R.jitter])).toFixed(1),
      jitterClip: ms.reduce((a, x) => Math.max(x.sides.L.jitter, x.sides.R.jitter) > Math.max(a.jL, a.jR) ? { name: x.name, jL: x.sides.L.jitter, jR: x.sides.R.jitter } : a, { name: '', jL: 0, jR: 0 }).name,
      travelL: +m.sides.L.travel.toFixed(2), travelR: +m.sides.R.travel.toFixed(2),
      swingMax: +Math.max(m.sides.L.swingMax, m.sides.R.swingMax).toFixed(1),
      speedMax: +Math.max(m.sides.L.speedMax, m.sides.R.speedMax).toFixed(2),
      scoreO: sc2, gradeO: rows, leaks,
      legShareL: +(shareL * 100).toFixed(2), legShareR: +(shareR * 100).toFixed(2),
      asym: +Math.abs(shareL - shareR).toFixed(4) };
  }
  function measureBeforeAfter(sc) { const s = state(sc); return { before: s.report ? s.report.before : null, after: s.report ? s.report.after : measure(sc), applied: s.applied }; }

  /* ---------- chụp/lưu bản gốc trong bộ nhớ (để hoàn tác) ---------- */
  function saveOrig(sc) {
    const clips = new Map();
    for (const a of sc.anims || []) clips.set(a, POSE.snapshot(a, sc.joints));
    const weights = sc.meshes.map(m => ({ jnt: Uint16Array.from(m.jnt), wgt: Float32Array.from(m.wgt) }));
    return { clips, weights };
  }
  function restoreOrig(sc, orig) {
    for (const [a, snap] of orig.clips) POSE.restore(a, snap);
    sc.meshes.forEach((m, i) => { if (!orig.weights[i]) return; m.jnt.set(orig.weights[i].jnt); m.wgt.set(orig.weights[i].wgt); });
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf;
    delete sc._caps;
  }

  /* ---------- công cụ đo xuyên capsule theo từng frame (cùng công thức ARMS.measure) ---------- */
  const _capAt = (sc, W, cap) => { const k = cap.k, j = sc.joints[k]; const S = M.m4mul(W[j], sc.ibm[k]); return [M.m4pt(S, cap.a), M.m4pt(S, cap.b)]; };
  /* frame xuyên nặng nhất của 1 clip: [{k, penPct, lj, tj}] (pen = tay/cẳng tay vs capsule thân) */
  function findPenFrames(sc, anim, topN = 8) {
    const R = SK.roles(sc), H = SK.height(sc).h || 1, caps = ARMS.capsules(sc);
    const torso = ['hips', 'spine', 'chest'].map(r => R[r]).filter(j => j != null && caps.has(j));
    const per = [];
    for (let k = 0; k < anim.n; k++) { const W = SK.worldAt(sc, anim, k); let worst = { pen: -9, lj: null, tj: null };
      for (const lj of [R.hand_L, R.lowerarm_L, R.hand_R, R.lowerarm_R]) { if (lj == null) continue; const ca = caps.get(lj); if (!ca) continue; const [pa, qa] = _capAt(sc, W, ca);
        for (const tj of torso) { const ct = caps.get(tj); const [pb, qb] = _capAt(sc, W, ct);
          const pv = ca.r * (lj === R.lowerarm_L || lj === R.lowerarm_R ? 0.6 : 1) + ct.r - ARMS.segSeg(pa, qa, pb, qb);
          if (pv > worst.pen) worst = { pen: pv, lj: sc.nodes[lj].name, tj: sc.nodes[tj].name }; } }
      per.push({ k, penPct: +(worst.pen / H * 100).toFixed(2), lj: worst.lj, tj: worst.tj }); }
    per.sort((a, b) => b.penPct - a.penPct);
    return { top: per.slice(0, topN), over3: per.filter(f => f.penPct > 3).length, over0: per.filter(f => f.penPct > 0).length, n: anim.n };
  }

  /* ---------- LỖI 1a: đẩy tay/cẳng tay khỏi thân (pole + mở vai) ----------
     Bài học vòng đo trước: đẩy mọi clip (kể cả Idle 1,6% / Run 2,4% đã dưới ngưỡng FAIL)
     chỉ sinh thêm rung — Run 13,7 → 47 mm. Nên: chỉ đẩy clip còn xuyên > 2,5%;
     mỗi lượt đẩy chụp lại track, nếu pen không cải thiện thì hoàn lại lượt đó rồi dừng. */
  function fixPen(sc, anim, o = {}) {
    const R = SK.roles(sc), H = SK.height(sc).h || 1, n = anim.n;
    const caps = ARMS.capsules(sc);
    const torso = ['hips', 'spine', 'chest'].map(r => R[r]).filter(j => j != null && caps.has(j));
    const margin = (o.margin ?? 0.002) * H, maxPush = (o.maxPush ?? 0.35) * H, passes = o.passes ?? 4;
    const P = []; for (let k = 0; k < n; k++) P.push(POSE.sample(sc, anim, k));
    const armJ = ['L', 'R'].flatMap(s => [R['shoulder_' + s], R['upperarm_' + s], R['lowerarm_' + s], R['hand_' + s]].filter(j => j != null));
    let totalPushed = 0; const perPass = [];
    let prevPen = Infinity;
    for (let pass = 0; pass < passes; pass++) {
      const snap = POSE.snapshot(anim, armJ);
      const off = []; let worst = 0;
      for (let k = 0; k < n; k++) { const W = POSE.world(P[k]); let best = null;
        for (const s of ['L', 'R']) { const u = R['upperarm_' + s], l = R['lowerarm_' + s], h = R['hand_' + s]; if (u == null || l == null || h == null) continue;
          for (const lj of [h, l]) { const ca = caps.get(lj); if (!ca) continue; const [pa, qa] = _capAt(sc, W, ca);
            for (const tj of torso) { const ct = caps.get(tj); const [pb, qb] = _capAt(sc, W, ct);
              const pen = ca.r * (lj === l ? 0.6 : 1) + ct.r - ARMS.segSeg(pa, qa, pb, qb) + margin;
              if (pen > 0) { const hp = M.m4pos(W[h]); const ab = M.sub(qb, pb); const t = M.clamp(M.dot(M.sub(hp, pb), ab) / (M.dot(ab, ab) || 1e-12), 0, 1);
                let nrm = M.sub(hp, M.add(pb, M.scl(ab, t))); nrm[1] *= 0.3; nrm = M.norm(nrm);
                // hướng đẩy: ra ngoài + hơi ra trước (mở vai), không đẩy thẳng lên
                const F = POSE.frontOf(sc); nrm = M.norm(M.add(nrm, M.scl(F, 0.25)));
                const cand = { pen, nrm, side: s };
                if (!best || cand.pen > best.pen) best = cand; } } } }
        off.push(best ? M.scl(best.nrm, Math.min(best.pen, maxPush)) : [0, 0, 0]);
        if (best) worst = Math.max(worst, best.pen); }
      // làm mượt đường đẩy (Gauss σ=3, bán kính 8) nhưng giữ biên độ ở frame chạm nặng nhất
      const rr = 8, sg = 3, offS = off.map((_, k) => { const a = [0, 0, 0]; let ws = 0;
        for (let i = -rr; i <= rr; i++) { const kk = M.clamp(k + i, 0, n - 1), w = Math.exp(-0.5 * (i / sg) ** 2); for (let c = 0; c < 3; c++) a[c] += off[kk][c] * w; ws += w; }
        const m = M.scl(a, 1 / ws); return M.len(off[k]) > M.len(m) && M.len(m) > 1e-9 ? M.scl(M.norm(m), M.len(off[k])) : m; });
      let pushed = 0;
      for (let k = 0; k < n; k++) { if (M.len(offS[k]) < 1e-5) continue; const p = P[k]; const W = POSE.world(p);
        // chỉ tay đang chạm (xác định lại theo frame): xoay vai của tay có cổ tay gần thân nhất
        let side = 'L'; { let dL = 1e9, dR = 1e9; for (const [ss] of [['L'], ['R']]) { const h = R['hand_' + ss]; if (h == null) continue; const hp = M.m4pos(W[h]); let dm = 1e9;
            for (const tj of torso) { const ct = caps.get(tj); const [pb, qb] = _capAt(sc, W, ct); const ab = M.sub(qb, pb); const t = M.clamp(M.dot(M.sub(hp, pb), ab) / (M.dot(ab, ab) || 1e-12), 0, 1); dm = Math.min(dm, M.dist(hp, M.add(pb, M.scl(ab, t)))); }
            if (ss === 'L') dL = dm; else dR = dm; } side = dL <= dR ? 'L' : 'R'; }
        const u = R['upperarm_' + side], h = R['hand_' + side]; if (u == null || h == null) continue;
        const sh = M.m4pos(W[u]), wr = M.m4pos(W[h]);
        const a = M.sub(wr, sh), b = M.sub(M.add(wr, offS[k]), sh); const ax = M.cross(a, b), sn = M.len(ax);
        if (sn < 1e-9) continue; const ang = Math.atan2(sn, M.dot(a, b));
        POSE.rotateWorld(p, u, M.scl(ax, 1 / sn), ang, W); pushed++; }
      totalPushed += pushed;
      for (let k = 0; k < n; k++) POSE.writeFrame(anim, k, P[k], armJ);
      const m2 = ARMS.measure(sc, anim); const penNow = Math.max(m2.sides.L.pen, m2.sides.R.pen);
      const improved = prevPen - penNow;
      perPass.push({ pass: pass + 1, pushed, worstPenMm: +(worst * 1000).toFixed(1), penAfterPct: +(penNow * 100).toFixed(2) });
      if (penNow > prevPen || improved < 0.0015) { POSE.restore(anim, snap); perPass[perPass.length - 1].reverted = true; totalPushed -= pushed; break; } // lượt này không giúp → hoàn lại
      prevPen = penNow;
      if (penNow <= TH.penTarget) break;
      for (let k = 0; k < n; k++) P[k] = POSE.sample(sc, anim, k);
    }
    return { pushedFrames: totalPushed, passes: perPass };
  }

  /* ---------- gỡ pop do đẩy tay sinh ra: nội suy xương tay qua frame có gia tốc vị trí bàn tay vọt ---------- */
  function despikeArms(sc, anim, o = {}) {
    const R = SK.roles(sc), H = SK.height(sc).h || 1, n = anim.n, fps = anim.fps || 30;
    if (n < 7) return { removed: 0 };
    const armJ = ['L', 'R'].flatMap(s => [R['shoulder_' + s], R['upperarm_' + s], R['lowerarm_' + s], R['hand_' + s]].filter(j => j != null));
    const P = []; for (let k = 0; k < n; k++) P.push(POSE.sample(sc, anim, k));
    const hp = P.map(p => { const W = POSE.world(p); return ['L', 'R'].map(s => R['hand_' + s] != null ? M.m4pos(W[R['hand_' + s]]) : [0, 0, 0]); });
    const d2 = [];
    for (let k = 1; k < n - 1; k++) d2.push(Math.max(...[0, 1].map(i => M.len(M.add(M.sub(hp[k + 1][i], M.scl(hp[k][i], 2)), hp[k - 1][i])))) * (30 / fps) ** 2);
    const med = [...d2].sort((a, b) => a - b)[d2.length >> 1] || 0, thr = Math.max(0.015 * H, 6 * med);
    const bad = new Uint8Array(n);
    d2.forEach((v, i) => { if (v > thr) bad[i + 1] = 1; });
    let removed = 0;
    for (let k = 0; k < n; k++) { if (!bad[k]) continue; let a = k; while (a >= 0 && bad[a]) a--; let b = k; while (b < n && bad[b]) b++;
      for (let i = Math.max(a + 1, 0); i < b; i++) { const t = a < 0 ? 1 : b >= n ? 0 : (i - a) / (b - a);
        const A0 = P[a < 0 ? b : a], B0 = P[b >= n ? a : b];
        for (const j of armJ) { P[i].r[j] = M.qslerp(A0.r[j], B0.r[j], t); if (P[i].t[j] && j !== R.hips) P[i].t[j] = M.lerp3(A0.t[j], B0.t[j], t); } removed++; }
      k = b; }
    if (removed) for (let k = 0; k < n; k++) POSE.writeFrame(anim, k, P[k], armJ);
    return { removed, thresholdMm: +(thr * 1000).toFixed(1) };
  }

  /* ---------- LỖI 1b: gỡ xoắn cổ tay về trong ngưỡng ---------- */
  const _twistAbout = (qrel, q0, ax) => { const dq = M.qmul(qrel, M.qconj(q0)); const a = 2 * Math.atan2(M.dot([dq[0], dq[1], dq[2]], ax), dq[3]) * M.R2D; return ((a + 180) % 360 + 360) % 360 - 180; };
  function fixTwist(sc, anim, o = {}) {
    const R = SK.roles(sc), W0 = SK.worldRest(sc), n = anim.n, half = (o.halfRange ?? 12);
    const P = []; for (let k = 0; k < n; k++) P.push(POSE.sample(sc, anim, k));
    const log = [];
    for (const s of ['L', 'R']) { const l = R['lowerarm_' + s], h = R['hand_' + s]; if (l == null || h == null) continue;
      const Rf0 = M.m4rot3(W0[l]), Rh0 = M.m4rot3(W0[h]);
      const q0 = M.qmul(M.qconj(M.m32q(Rf0)), M.m32q(Rh0));
      const ax = M.norm(M.m3v(M.m3T(Rf0), M.sub(M.m4pos(W0[h]), M.m4pos(W0[l]))));
      const tw = P.map(p => { const W = POSE.world(p); const qr = M.qmul(M.qconj(M.m32q(M.m4rot3(W[l]))), M.m32q(M.m4rot3(W[h]))); return _twistAbout(qr, q0, ax); });
      const med = [...tw].sort((a, b) => a - b)[tw.length >> 1];
      const range = Math.max(...tw) - Math.min(...tw);
      let clamped = 0, maxDelta = 0;
      for (let k = 0; k < n; k++) { const t = tw[k]; const tc = M.clamp(t, med - half, med + half); const d = tc - t;
        if (Math.abs(d) < 0.2) continue; const p = P[k]; const W = POSE.world(p);
          const fa = M.norm(M.sub(M.m4pos(W[h]), M.m4pos(W[l]))); const Rh = M.m4rot3(W[h]);
          POSE.setWorldRot(p, h, M.m3mul(M.axisAngle(fa, d * M.D2R), Rh), W); clamped++; maxDelta = Math.max(maxDelta, Math.abs(d)); }
      log.push({ side: s, median: +med.toFixed(1), rangeBefore: +range.toFixed(1), clamped, maxDelta: +maxDelta.toFixed(1) });
      for (let k = 0; k < n; k++) POSE.writeFrame(anim, k, P[k], [h]); }
    return log;
  }

  /* ---------- LỖI 1c: làm mượt tay (giữ biên độ đánh thật) ----------
     σ theo độ dài clip (clip ngắn 31–39 frame mà σ=1,5 thì mất tới 20% biên độ — lỗi vòng đo đầu);
     nếu mất biên độ > 5% thì làm lại với σ nhỏ hơn. */
  function fixJitter(sc, anim, o = {}) {
    const R = SK.roles(sc), n = anim.n;
    const m0 = ARMS.measure(sc, anim); const jit0 = Math.max(m0.sides.L.jitter, m0.sides.R.jitter);
    if (jit0 <= TH.jitterWarn) return { sigma: 0, skipped: true, jitterBefore: +jit0.toFixed(1), jitterAfter: +jit0.toFixed(1),
      travelBefore: { L: +m0.sides.L.travel.toFixed(2), R: +m0.sides.R.travel.toFixed(2) },
      travelAfter: { L: +m0.sides.L.travel.toFixed(2), R: +m0.sides.R.travel.toFixed(2) }, travelLossPct: { L: 0, R: 0 } };
    const armJ = ['L', 'R'].flatMap(s => [R['shoulder_' + s], R['upperarm_' + s], R['lowerarm_' + s], R['hand_' + s]].filter(j => j != null));
    const orig = POSE.snapshot(anim, armJ);
    const sg0 = o.sigma ?? (n >= 100 ? 1.2 : 1.0);
    let best = null; // giữ bản thử tốt nhất: mất biên độ ≤ 5% mà rung thấp nhất
    for (let tries = 0; tries < 3; tries++) {
      const sg = sg0 / (2 ** tries);
      const P = []; for (let k = 0; k < n; k++) P.push(POSE.sample(sc, anim, k));
      const r = Math.ceil(sg * 2.5);
      for (const j of armJ) { const Q = P.map(p => p.r[j].slice());
        for (let k = 1; k < n; k++) if (M.qdot(Q[k], Q[k - 1]) < 0) Q[k] = Q[k].map(v => -v);
        for (let k = 0; k < n; k++) { const a = [0, 0, 0, 0]; let ws = 0;
          for (let i = -r; i <= r; i++) { const kk = M.clamp(k + i, 0, n - 1), w = Math.exp(-0.5 * (i / sg) ** 2); let q = Q[kk]; if (M.qdot(q, Q[k]) < 0) q = q.map(v => -v); for (let c = 0; c < 4; c++) a[c] += q[c] * w; ws += w; }
          P[k].r[j] = M.qnorm(a); } }
      for (let k = 0; k < n; k++) POSE.writeFrame(anim, k, P[k], armJ);
      const m1 = ARMS.measure(sc, anim);
      const lossL = 1 - m1.sides.L.travel / (m0.sides.L.travel || 1), lossR = 1 - m1.sides.R.travel / (m0.sides.R.travel || 1);
      const loss = Math.max(lossL, lossR);
      const cand = { sg: +sg.toFixed(2), snap: POSE.snapshot(anim, armJ), jit: Math.max(m1.sides.L.jitter, m1.sides.R.jitter), loss, m1 };
      if (loss <= 0.05 && (!best || cand.jit < best.jit)) best = cand;
      POSE.restore(anim, orig);
      if (best && best.jit <= TH.jitterWarn) break; // đã đủ êm thì dừng
    }
    if (best) POSE.restore(anim, best.snap);
    const m1 = best ? best.m1 : m0;
    const loss = { L: +((1 - m1.sides.L.travel / (m0.sides.L.travel || 1)) * 100).toFixed(1), R: +((1 - m1.sides.R.travel / (m0.sides.R.travel || 1)) * 100).toFixed(1) };
    return { sigma: best ? best.sg : 0, jitterBefore: +jit0.toFixed(1), jitterAfter: +Math.max(m1.sides.L.jitter, m1.sides.R.jitter).toFixed(1),
      travelBefore: { L: +m0.sides.L.travel.toFixed(2), R: +m0.sides.R.travel.toFixed(2) },
      travelAfter: { L: +m1.sides.L.travel.toFixed(2), R: +m1.sides.R.travel.toFixed(2) }, travelLossPct: loss };
  }

  /* ---------- LỖI 2: weight áo — gỡ rò + váy áo theo hông ở eo, theo chân ở gấu ----------
     Gốc lệch 15,9%/7,0% KHÔNG sửa được bằng “gán theo đoạn xương gần nhất” (đo thật: phía
     xương gần nhất cũng lệch 2208/1111) hay “đối xứng hoá trung bình” (trung bình không đổi
     xương chủ đạo nên tỉ lệ gần như giữ nguyên, lại sinh thêm rò từ weight tay của đỉnh đối
     xứng). Nguyên nhân thật đo được: váy áo trên gối dồn 1863/624 về chân trái — lưới váy
     lệch về bên trái ngay ở tư thế nghỉ (tâm váy x=+0,091, chân thì đối xứng ±0,214).
     Cách đúng (chuẩn rig váy áo): gradient theo chiều cao — eo theo hông (torso), gấu theo
     chân theo phía hình học; dưới gối giữ nguyên (đã cân 515/423). Mô phỏng: ngưỡng 0,65
     cho 5,78%/4,89% (lệch 0,89%). Chỉ làm đỉnh váy (cách đoạn chân > 0,04·H), đùi giữ nguyên. */
  function fixWeights(sc, o = {}) {
    const R = SK.roles(sc), W0 = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const hipY = M.m4pos(W0[R.hips])[1], kneeY = M.m4pos(W0[R.lowerleg_L])[1], x0 = M.m4pos(W0[R.hips])[0];
    const cut = o.skirtCut ?? 1.3; // điểm lật chủ đạo ở s01 = cut/2 = 0,65 (mô phỏng: 5,8%/4,9%, lệch 0,9%)
    const leaksFixed = PARTS.fixLeaks(sc);
    const part = PARTS.partsOf(sc);
    const seg = RIG.segments(sc).filter(s => s.deform);
    const legK = new Set(['upperleg_L', 'lowerleg_L', 'upperleg_R', 'lowerleg_R'].map(r => sc.joints.indexOf(R[r])).filter(k => k >= 0));
    const segLeg = seg.filter(s => legK.has(s.k));
    const kHips = sc.joints.indexOf(R.hips), kUL = sc.joints.indexOf(R.upperleg_L), kUR = sc.joints.indexOf(R.upperleg_R);
    let skirtFixed = 0, unchanged = 0, renormalized = 0;
    for (const m of sc.meshes) { const { P } = RIG.restPN(sc, m); const nv = P.length / 3;
      for (let v = 0; v < nv; v++) { const y = P[v * 3 + 1];
        if (y >= hipY || y < kneeY) continue; // chỉ váy trên gối
        let dom = -1, dw = 0; for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > dw) { dw = w; dom = m.jnt[v * 4 + c]; } }
        if (dom < 0) continue;
        const dp = part.get(sc.joints[dom]);
        if (dp !== 'leg_L' && dp !== 'leg_R') continue; // chỉ đỉnh đang thuộc chân
        const p = [P[v * 3], y, P[v * 3 + 2]];
        let dm = 1e9; for (const s of segLeg) { const ab = M.sub(s.b, s.a), t = M.clamp(M.dot(M.sub(p, s.a), ab) / (M.dot(ab, ab) || 1e-12), 0, 1);
          dm = Math.min(dm, M.dist(p, M.add(s.a, M.scl(ab, t)))); }
        if (dm <= 0.04 * H) { unchanged++; continue; } // đùi thật (sát xương) giữ nguyên
        const s01 = (hipY - y) / (hipY - kneeY); // 0 = eo, 1 = gối
        // trọng số thân dồn vào 1 xương (hông) để điểm lật chủ đạo đúng s01 = cut/2
        // (chia 70/30 hông/cột sống làm chân luôn thắng vì nó giữ 100% phần chân)
        const wTorso = M.clamp(1 - s01 / cut, 0, 1), wLeg = 1 - wTorso;
        const midline = Math.abs(p[0] - x0) < 0.06 * H;
        const list = [];
        if (wTorso > 0) list.push([kHips, wTorso]);
        if (wLeg > 0) { if (midline) { list.push([kUL, wLeg / 2]); list.push([kUR, wLeg / 2]); }
          else list.push([p[0] - x0 > 0 ? kUL : kUR, wLeg]); }
        const sum = list.reduce((a, x) => a + x[1], 0) || 1;
        let changed = 0;
        for (let c = 0; c < 4; c++) { const nk = list[c] ? list[c][0] : 0, nw = list[c] ? list[c][1] / sum : 0;
          changed = Math.max(changed, Math.abs((m.wgt[v * 4 + c] || 0) - nw)); m.jnt[v * 4 + c] = nk; m.wgt[v * 4 + c] = nw; }
        if (changed > 0.02) skirtFixed++; }
      // chuẩn hoá mọi đỉnh (sau fixLeaks + gradient): tổng phải = 1
      for (let v = 0; v < nv; v++) { let s = 0; for (let c = 0; c < 4; c++) s += m.wgt[v * 4 + c];
        if (s > 1e-9 && Math.abs(s - 1) > 1e-4) { for (let c = 0; c < 4; c++) m.wgt[v * 4 + c] /= s; renormalized++; } }
    }
    const leaksAfterFix = PARTS.fixLeaks(sc); // chốt chặn: gradient chỉ gán torso + chân cùng phía nên phải = 0
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; delete sc._caps;
    const st = PARTS.stats(sc);
    return { leaksFixed, leaksAfterGuard: leaksAfterFix, skirtFixed, unchanged, renormalized,
      legShareL: +(st.leg_L.vertShare * 100).toFixed(2), legShareR: +(st.leg_R.vertShare * 100).toFixed(2),
      asym: +Math.abs(st.leg_L.vertShare - st.leg_R.vertShare).toFixed(4), leaksAfter: PARTS.leaks(sc).count };
  }

  /* ---------- LỖI 3: weight râu — râu theo đầu, không bị cổ/cột sống kéo ----------
     Vùng râu (findBeardVerts): KHÔNG có tên mesh "Beard" để tìm — râu là vùng đỉnh
     của mesh Body dưới cằm/trước cổ, xác định bằng HÌNH HỌC (lớp trước nhất):
       A: dải giữa |x-headX| < 0,125·H, y ∈ [neckY-0,12H, headY+0,08H]; từng dải y
          0,0125H lấy lớp trước nhất 0,025H (z > zmax-0,025H);
       B: từng ô (y 0,0125H × x 0,0125H) trong |x-headX| < 0,15H,
          y ∈ [neckY-0,08H, headY+0,08H]; chỉ ô có zmax > neckZ+0,20H (loại mặt
          trước áo/bụng/vai — mặt trước áo chỉ tới z ≈ neckZ+0,15H), lớp trước nhất
          0,025H. Hợp A∪B ≈ 612 đỉnh (trình duyệt thật; Python offline tương đương).
     Đối chiếu bằng màu texture (offline, KHÔNG dùng lúc chạy): vùng này gồm ~293 đỉnh
     Spine2 + ~319 đỉnh Head; râu thật trắng/xám nhạt (giữa [228,213,199]) khác rõ
     áo trước ([129,92,63]). Giới hạn đã biết: ~6–8 đỉnh bụng trước lẫn ở dải
     y 1,0–1,1 (bụng phồng tới z ≈ râu); đỉnh nâu ở dải y 1,3 là ria mép/bóng cằm
     (thuộc mặt, theo đầu là đúng); chóp râu dưới y ≈ 1,08 chỉ bắt được ở dải giữa
     (lớp A); ria mép hai bên má (x ±0,25, z thấp) nằm ngoài lớp trước.
     Công thức chuyển weight (fixBeardWeights): đỉnh lõi (b=1) → 100% Head;
     biên làm mượt (dốc z 0,005H = 10 mm ở cuối lớp, dốc x/y 0,01H = 20 mm):
     w' = chuẩn hoá( b·[Head:1] + (1-b)·w_cũ ), tức wHead' = b + (1-b)·wHead_cũ,
     các xương khác co lại (1-b); tổng = 1, tối đa 4 xương/đỉnh. KHÔNG đổi weight
     ngoài vùng râu (b=0 giữ nguyên).
     Vì sao 100% Head cho lõi (không pha theo khoảng cách tới đầu/cổ): râu chibi
     là khối điêu khắc cứng gắn dưới cằm — pha Spine2 theo khoảng cách sẽ giữ lại
     đúng độ trễ gây méo ở chóp râu (xa đầu nhất). Lõi cứng theo đầu ⇒ lệch ≈ 0. */
  function findBeardVerts(sc, o = {}) {
    const R = SK.roles(sc), W0 = SK.worldRest(sc), H = SK.height(sc).h || 1;
    if (R.head == null || R.neck == null) return { ok: false, reason: 'thiếu vai trò head/neck' };
    const head = M.m4pos(W0[R.head]), neck = M.m4pos(W0[R.neck]);
    const bin = (o.binFrac ?? 0.0125) * H, layer = (o.layerFrac ?? 0.025) * H;
    const featherZ = (o.featherZFrac ?? 0.005) * H, featherXY = (o.featherXYFrac ?? 0.01) * H;
    const yLoA = neck[1] - (o.yLoAFrac ?? 0.12) * H, yHi = head[1] + (o.yHiFrac ?? 0.08) * H, yLoB = neck[1] - (o.yLoBFrac ?? 0.08) * H;
    const xHalfA = (o.xHalfAFrac ?? 0.125) * H, xHalfB = (o.xHalfBFrac ?? 0.15) * H, zMin = neck[2] + (o.zMinFrac ?? 0.20) * H;
    const out = { ok: true, H, head, neck, verts: [], core: 0, n: 0 };
    for (let mi = 0; mi < sc.meshes.length; mi++) {
      const m = sc.meshes[mi];
      if (!m.wgt || !m.wgt.some(x => x > 0)) continue; // mesh chưa rig: không có weight để sửa
      const { P } = RIG.restPN(sc, m); const nv = P.length / 3;
      const nYB = Math.max(1, Math.ceil((yHi - yLoA) / bin));
      const zA = new Float64Array(nYB).fill(-1e9);
      const x0B = head[0] - xHalfB, nXB = Math.max(1, Math.ceil((2 * xHalfB) / bin));
      const zB = new Float64Array(nYB * nXB).fill(-1e9);
      for (let v = 0; v < nv; v++) {
        const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
        const yb = Math.floor((y - yLoA) / bin);
        if (yb < 0 || yb >= nYB) continue;
        if (Math.abs(x - head[0]) < xHalfA) zA[yb] = Math.max(zA[yb], z);
        if (y >= yLoB && Math.abs(x - head[0]) < xHalfB) {
          const xb = Math.min(nXB - 1, Math.max(0, Math.floor((x - x0B) / bin)));
          zB[yb * nXB + xb] = Math.max(zB[yb * nXB + xb], z);
        }
      }
      for (let v = 0; v < nv; v++) {
        const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
        const yb = Math.floor((y - yLoA) / bin);
        if (yb < 0 || yb >= nYB) continue;
        let b = 0;
        if (Math.abs(x - head[0]) < xHalfA && zA[yb] > -1e8 && z > zA[yb] - layer) { // lớp A
          const mz = (z - (zA[yb] - layer)) / featherZ; // dốc chỉ ở 0,005H cuối lớp (10 mm)
          const my = Math.min((y - yLoA) / featherXY, (yHi - y) / featherXY);
          const mx = (xHalfA - Math.abs(x - head[0])) / featherXY;
          b = Math.max(b, M.smooth01(Math.min(mz, my, mx)));
        }
        if (y >= yLoB && Math.abs(x - head[0]) < xHalfB) { // lớp B
          const xb = Math.min(nXB - 1, Math.max(0, Math.floor((x - x0B) / bin)));
          const zb = zB[yb * nXB + xb];
          if (zb > zMin && z > zb - layer) {
            const mz = (z - (zb - layer)) / featherZ;
            const my = Math.min((y - yLoB) / featherXY, (yHi - y) / featherXY);
            const mx = (xHalfB - Math.abs(x - head[0])) / featherXY;
            b = Math.max(b, M.smooth01(Math.min(mz, my, mx)));
          }
        }
        if (b > 0) { out.verts.push({ mi, v, b: +b.toFixed(4) }); if (b >= 0.999) out.core++; }
      }
    }
    out.n = out.verts.length;
    return out;
  }

  /* độ lệch đỉnh râu so với chuyển động CỨNG theo đầu khi xoay 1 khớp:
     lệch = |vị trí skin thật - vị trí nếu đỉnh 100% Head| (mm).
     Xoay bằng POSE.rotateWorld (xoay world của khớp quanh gốc của chính nó);
     vị trí cứng = S_head' · p_nghỉ với S_head' = W'[head] · ibm[head]. */
  function _beardDistortion(sc, fb, jointNode, axis, deg) {
    const R = SK.roles(sc), kHead = sc.joints.indexOf(R.head);
    const p = POSE.fromRest(sc);
    const W = POSE.world(p);
    POSE.rotateWorld(p, jointNode, axis, deg * M.D2R, W);
    const W2 = POSE.world(p);
    const Sh = M.m4mul(W2[R.head], sc.ibm[kHead]);
    const skByMesh = new Map();
    for (const { mi } of fb.verts) if (!skByMesh.has(mi)) skByMesh.set(mi, SK.skinPositions(sc, sc.meshes[mi], W2));
    let sum = 0, mx = 0, over2 = 0, sumCore = 0, mxCore = 0, over2Core = 0, nCore = 0;
    for (const { mi, v, b } of fb.verts) {
      const m = sc.meshes[mi], sk = skByMesh.get(mi);
      const q = M.m4pt(Sh, [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]);
      const d = Math.hypot(sk[v * 3] - q[0], sk[v * 3 + 1] - q[1], sk[v * 3 + 2] - q[2]);
      sum += d; mx = Math.max(mx, d); if (d > 0.002) over2++;
      if (b >= 0.999) { nCore++; sumCore += d; mxCore = Math.max(mxCore, d); if (d > 0.002) over2Core++; }
    }
    const n = fb.n || 1;
    return { meanMm: +(sum / n * 1000).toFixed(1), maxMm: +(mx * 1000).toFixed(1), over2mm: over2,
      coreMeanMm: +(sumCore / Math.max(1, nCore) * 1000).toFixed(1), coreMaxMm: +(mxCore * 1000).toFixed(1),
      coreOver2mm: over2Core, coreN: nCore };
  }

  /* đo vùng râu: weight hiện tại + độ lệch khi xoay cổ/đầu (đo bằng đúng thước lệch cứng) */
  function measureBeard(sc, o = {}) {
    const chk = isMonk(sc); if (!chk.ok) return { ok: false, reason: chk.reason };
    const fb = findBeardVerts(sc, o); if (!fb.ok) return fb;
    if (!fb.n) return { ok: false, reason: 'không tìm thấy vùng râu' };
    const R = SK.roles(sc);
    const nameHead = sc.nodes[R.head].name, nameNeck = sc.nodes[R.neck].name;
    const wsum = {}, dom = {};
    let maxNeck = 0, maxNeckCore = 0, sumHead = 0, nNeck = 0;
    for (const { mi, v, b } of fb.verts) {
      const m = sc.meshes[mi]; let dw = 0, d = '';
      for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= 0) continue;
        const nm = sc.nodes[sc.joints[m.jnt[v * 4 + c]]].name; wsum[nm] = (wsum[nm] || 0) + w;
        if (nm === nameNeck) { nNeck++; maxNeck = Math.max(maxNeck, w); if (b >= 0.999) maxNeckCore = Math.max(maxNeckCore, w); }
        if (nm === nameHead) sumHead += w;
        if (w > dw) { dw = w; d = nm; } }
      dom[d] = (dom[d] || 0) + 1;
    }
    const rot = {};
    for (const [key, jn, ax, deg] of [['neckYaw+30', R.neck, [0, 1, 0], 30], ['neckYaw-30', R.neck, [0, 1, 0], -30],
      ['headYaw+30', R.head, [0, 1, 0], 30], ['headYaw-30', R.head, [0, 1, 0], -30],
      ['neckPitch+30', R.neck, [1, 0, 0], 30], ['headPitch-30', R.head, [1, 0, 0], -30]])
      rot[key] = _beardDistortion(sc, fb, jn, ax, deg);
    return { ok: true, n: fb.n, core: fb.core, feather: fb.n - fb.core,
      maxNeck: +maxNeck.toFixed(3), maxNeckCore: +maxNeckCore.toFixed(3), neckVerts: nNeck,
      avgHeadW: +(sumHead / Math.max(1, fb.n)).toFixed(3), dom,
      wsum: Object.fromEntries(Object.entries(wsum).map(([k, v]) => [k, +(v / Math.max(1, fb.n)).toFixed(3)])),
      rot };
  }

  /* sửa weight râu: lõi → 100% Head, biên feather nội suy; hoàn tác bằng ảnh chụp gốc */
  function fixBeardWeights(sc, o = {}) {
    const chk = isMonk(sc); if (!chk.ok) return { ok: false, reason: chk.reason };
    const s = state(sc);
    if (s.beardApplied && !o.force) return { ok: false, reason: 'đã sửa weight râu rồi — bấm “Hoàn tác râu” trước khi sửa lại' };
    const fb = findBeardVerts(sc, o); if (!fb.ok) return fb;
    if (!fb.n) return { ok: false, reason: 'không tìm thấy vùng râu' };
    const before = measureBeard(sc, o);
    if (!s.beardOrig) s.beardOrig = sc.meshes.map(m => ({ jnt: Uint16Array.from(m.jnt), wgt: Float32Array.from(m.wgt) }));
    const R = SK.roles(sc), kHead = sc.joints.indexOf(R.head);
    for (const { mi, v, b } of fb.verts) {
      const m = sc.meshes[mi];
      const old = [];
      for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > 1e-6) old.push([m.jnt[v * 4 + c], w]); }
      let wHead = b; const rest = [];
      for (const [k, w] of old) { if (k === kHead) wHead += (1 - b) * w; else rest.push([k, (1 - b) * w]); }
      const list = [[kHead, wHead], ...rest].filter(([, w]) => w > 1e-6).sort((a, b2) => b2[1] - a[1]).slice(0, 4);
      const sum = list.reduce((a, x) => a + x[1], 0) || 1;
      for (let c = 0; c < 4; c++) { m.jnt[v * 4 + c] = list[c] ? list[c][0] : 0; m.wgt[v * 4 + c] = list[c] ? list[c][1] / sum : 0; }
    }
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; delete sc._caps;
    const after = measureBeard(sc, o);
    s.beardApplied = true;
    return { ok: true, n: fb.n, core: fb.core, feather: fb.n - fb.core, before, after };
  }

  /* hoàn tác riêng phần râu (khôi phục wgt/jnt gốc của toàn mesh đã chụp lúc sửa râu) */
  function undoBeardWeights(sc) {
    const s = state(sc);
    if (!s.beardOrig) return { ok: false, reason: 'chưa sửa weight râu nên không có gì để hoàn tác' };
    sc.meshes.forEach((m, i) => { if (!s.beardOrig[i]) return; m.jnt.set(s.beardOrig[i].jnt); m.wgt.set(s.beardOrig[i].wgt); });
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; delete sc._caps;
    s.beardOrig = null; s.beardApplied = false;
    return { ok: true, measure: measureBeard(sc) };
  }

  /* ---------- đẩy tay khỏi thân ở 1 frame (dùng với A.quickEdit — pha mềm ±N frame) ---------- */
  function pushFrameAway(sc, p) {
    const R = SK.roles(sc), H = SK.height(sc).h || 1, W = POSE.world(p);
    const caps = ARMS.capsules(sc);
    const torso = ['hips', 'spine', 'chest'].map(r => R[r]).filter(j => j != null && caps.has(j));
    let best = null, side = 'L';
    for (const s of ['L', 'R']) { const h = R['hand_' + s], l = R['lowerarm_' + s]; if (h == null || l == null) continue;
      for (const lj of [h, l]) { const ca = caps.get(lj); if (!ca) continue; const [pa, qa] = _capAt(sc, W, ca);
        for (const tj of torso) { const ct = caps.get(tj); const [pb, qb] = _capAt(sc, W, ct);
          const pen = ca.r * (lj === l ? 0.6 : 1) + ct.r - ARMS.segSeg(pa, qa, pb, qb) + 0.008 * H;
          if (pen > 0 && (!best || pen > best.pen)) { const hp = M.m4pos(W[h]); const ab = M.sub(qb, pb); const t = M.clamp(M.dot(M.sub(hp, pb), ab) / (M.dot(ab, ab) || 1e-12), 0, 1);
            let nrm = M.sub(hp, M.add(pb, M.scl(ab, t))); nrm[1] *= 0.3; best = { pen, nrm: M.norm(nrm), side: s }; } } } }
    if (!best) return [];
    const u = R['upperarm_' + best.side], h = R['hand_' + best.side];
    const sh = M.m4pos(W[u]), wr = M.m4pos(W[h]);
    const a = M.sub(wr, sh), b = M.sub(M.add(wr, M.scl(best.nrm, Math.min(best.pen, 0.35 * H))), sh);
    const ax = M.cross(a, b), sn = M.len(ax); if (sn < 1e-9) return [];
    POSE.rotateWorld(p, u, M.scl(ax, 1 / sn), Math.atan2(sn, M.dot(a, b)), W);
    return [R['shoulder_' + best.side], u, R['lowerarm_' + best.side], h].filter(j => j != null);
  }

  /* ---------- áp bản sửa (toàn bộ clip + weight) ---------- */
  function applyFix(sc, o = {}) {
    const chk = isMonk(sc); if (!chk.ok) return { ok: false, reason: chk.reason };
    const s = state(sc);
    if (s.applied && !o.force) return { ok: false, reason: 'đã áp bản sửa rồi — bấm “Hoàn tác sửa” trước khi áp lại', report: s.report };
    const before = measure(sc);
    s.orig = saveOrig(sc);
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const clipLog = {};
    for (const anim of sc.anims || []) {
      const mPre = ARMS.measure(sc, anim);
      const penMax = Math.max(mPre.sides.L.pen, mPre.sides.R.pen);
      // chỉ đẩy clip còn xuyên trên 2,5% (Idle 1,6% / Run 2,4% / Walk 2,0% thì bỏ qua — đẩy thừa sinh rung)
      const pen = penMax > 0.025 ? fixPen(sc, anim, o) : { skipped: true, penBeforePct: +(penMax * 100).toFixed(2), pushedFrames: 0, passes: [] };
      const despike = despikeArms(sc, anim, o);
      const jit = fixJitter(sc, anim, o);
      const twist = fixTwist(sc, anim, o);
      // giới hạn khớp sau khi sửa (guard nếu IKFK2 chưa có)
      let clamped = 0;
      if (typeof IKFK2 !== 'undefined' && IKFK2.clampJoints) {
        const R = SK.roles(sc); const armJ = ['L', 'R'].flatMap(x => [R['shoulder_' + x], R['upperarm_' + x], R['lowerarm_' + x], R['hand_' + x]].filter(j => j != null));
        for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); const r = IKFK2.clampJoints(sc, p, armJ); if (r.joints) { POSE.writeFrame(anim, k, p, armJ); clamped += r.joints; } }
      }
      clipLog[anim.name] = { pen, despike, twist, jitter: jit, clampedJoints: clamped };
    }
    const weights = fixWeights(sc, o);
    // râu: lõi → 100% Head (nếu đã sửa râu riêng trước đó thì chỉ đo lại, không trộn lại
    // để feather không bị dồn sau mỗi lần áp — trộn lại làm b tăng dần về 1 ở biên)
    const s2 = state(sc);
    const beard = s2.beardApplied ? { ok: true, alreadyApplied: true, after: measureBeard(sc, o), n: 0, core: 0, feather: 0 } : fixBeardWeights(sc, o);
    const after = measure(sc);
    const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    s.applied = true;
    s.report = { ok: true, detect: chk.reason, before, after, clipLog, weights, beard, ms: Math.round(ms),
      pass: after.penL < 3 && after.penR < 3 && after.scoreO.fail === 0 };
    return s.report;
  }

  /* ---------- hoàn tác: khôi phục clip + weight gốc ---------- */
  function undoFix(sc) {
    const s = state(sc);
    if (!s.applied && !s.orig && !s.beardOrig) return { ok: false, reason: 'chưa áp bản sửa nên không có gì để hoàn tác' };
    if (s.orig) restoreOrig(sc, s.orig); // ảnh toàn bộ (clip + weight) từ lúc áp — đã gồm râu
    else if (s.beardOrig) { sc.meshes.forEach((m, i) => { if (!s.beardOrig[i]) return; m.jnt.set(s.beardOrig[i].jnt); m.wgt.set(s.beardOrig[i].wgt); }); }
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; delete sc._caps;
    s.applied = false; s.orig = null; s.beardOrig = null; s.beardApplied = false;
    const m = measure(sc);
    const before = s.report ? s.report.before : null; s.report = null;
    return { ok: true, measure: m, restored: before ? { penL: m.penL === before.penL && m.penR === before.penR, leaks: m.leaks === before.leaks, asym: Math.abs(m.asym - before.asym) < 0.005 } : null };
  }

  /* ---------- tự kiểm (cho đội kiểm thử) ---------- */
  function selfCheck() {
    const out = { checks: [] };
    const ok = (name, cond, value) => out.checks.push({ name, ok: !!cond, value: String(value ?? '') });
    try {
      const A = window.BVHAPP;
      const sc = A.monkScene(); if (!sc) { ok('Có hòa thượng mẫu để kiểm', false, 'MONK_GLB_B64 thiếu'); return out; }
      ok('Nhận diện đúng hòa thượng mẫu', isMonk(sc).ok, isMonk(sc).reason);
      let other = null; try { other = RIG.build(RIG.defaults('chibi25'), 'mixamo', true); } catch (e) { other = null; }
      ok('Không áp lên rig khác (chibi Mixamo)', other ? !isMonk(other).ok : true, other ? isMonk(other).reason : 'không dựng được rig đối chứng');
      // đường ống thật: ARMS.fixAll trước (như v6 live), MONKFIX chạy SAU — số "trước" phải là số sau fixAll
      const rawPen = measure(sc).penL;
      const wf = findPenFrames(sc, sc.anims.find(a => a.name === CLIP), 1).top[0];
      ok('Chẩn đoán frame xuyên nặng nhất khớp thước O', wf && wf.penPct > 3, `frame ${wf ? wf.k : '?'} · ${wf ? wf.penPct : '?'}% (thước O gốc ${rawPen}%)`);
      ARMS.fixAll(sc, {});
      // râu: đo TRƯỚC trên bản sau fixAll + chụp 3 đỉnh đối chứng ngoài vùng râu (đùi/tay/hông — phải giữ nguyên weight)
      const beard0 = measureBeard(sc);
      const ctrlVerts = [];
      { const R = SK.roles(sc); const want = ['upperleg_L', 'upperarm_L', 'hips']; // tên vai trò theo SK.roles (CANON), không phải 'LeftUpLeg'/'Hips'
        const m0 = sc.meshes[0];
        for (const r of want) { const k = sc.joints.indexOf(R[r]); if (k < 0) continue;
          let best = null, bestDw = -1;
          for (let v = 0; v < m0.pos.length / 3; v++) { let dw = 0, d = -1; for (let c = 0; c < 4; c++) { const w = m0.wgt[v * 4 + c]; if (w > dw) { dw = w; d = m0.jnt[v * 4 + c]; } }
            if (d === k && dw > bestDw) { bestDw = dw; best = v; } }
          // chọn đỉnh có weight trội LỚN NHẤT cho xương đó (không ngưỡng > 0,8: LeftArm
          // trội nhất cũng chỉ 0,800 → ngưỡng cũ không tìm được đỉnh nào → 2/3)
          if (best != null) ctrlVerts.push({ v: best, jnt: Array.from(m0.jnt.slice(best * 4, best * 4 + 4)), wgt: Array.from(m0.wgt.slice(best * 4, best * 4 + 4)) }); } }
      // kiểm RIÊNG bước râu: fixBeardWeights không được đổi weight ngoài vùng râu.
      // Phải kiểm riêng (không qua applyFix): fixWeights v7 có gradient váy áo CHỦ Ý
      // đổi weight đùi/thân (đo thật: v1878 [1,0,0,0] → [0,3542, 0,6458] sau fixAll +
      // applyFix) nên kiểm qua applyFix sẽ FAIL oan. Áp râu riêng → so → hoàn tác.
      const beardKept = (() => { const fb = fixBeardWeights(sc, {});
        const kept = fb.ok && ctrlVerts.length === 3 && ctrlVerts.every(cv => { const m0 = sc.meshes[0];
          for (let c = 0; c < 4; c++) if (m0.jnt[cv.v * 4 + c] !== cv.jnt[c] || Math.abs(m0.wgt[cv.v * 4 + c] - cv.wgt[c]) > 1e-6) return false; return true; });
        undoBeardWeights(sc); return kept; })();
      const r = applyFix(sc, {});
      ok('Áp bản sửa chạy được', r.ok, r.ok ? r.ms + ' ms' : r.reason);
      if (r.ok) {
        ok('Tìm đúng vùng râu (lõi > 100)', beard0.ok && beard0.n > 100 && beard0.core > 100, beard0.ok ? `${beard0.n} đỉnh · lõi ${beard0.core} · feather ${beard0.feather}` : beard0.reason);
        ok('Râu hết weight Cổ ở lõi (max Neck lõi = 0)', r.beard && r.beard.ok && r.beard.after.maxNeckCore === 0, r.beard && r.beard.ok ? `max Neck lõi ${beard0.maxNeckCore} → ${r.beard.after.maxNeckCore} (toàn vùng ${beard0.maxNeck} → ${r.beard.after.maxNeck})` : (r.beard ? r.beard.reason : 'không có báo cáo râu'));
        ok('Xoay cổ ±30° râu lõi lệch < 2 mm (hết méo)', r.beard && r.beard.ok && r.beard.after.rot['neckYaw+30'].coreMaxMm < 2 && r.beard.after.rot['neckYaw-30'].coreMaxMm < 2,
          r.beard && r.beard.ok ? `lệch lõi max ${beard0.rot['neckYaw+30'].coreMaxMm} mm → ${r.beard.after.rot['neckYaw+30'].coreMaxMm} mm (TB ${beard0.rot['neckYaw+30'].coreMeanMm} → ${r.beard.after.rot['neckYaw+30'].coreMeanMm} mm)` : '—');
        ok('Xoay đầu ±30° râu lõi đi theo đầu (< 2 mm)', r.beard && r.beard.ok && r.beard.after.rot['headYaw+30'].coreMaxMm < 2 && r.beard.after.rot['headYaw-30'].coreMaxMm < 2,
          r.beard && r.beard.ok ? `lệch lõi max ${beard0.rot['headYaw+30'].coreMaxMm} mm → ${r.beard.after.rot['headYaw+30'].coreMaxMm} mm` : '—');
        ok('Không đổi weight ngoài vùng râu (đùi/tay/hông giữ nguyên)', beardKept,
          ctrlVerts.length + '/3 đỉnh đối chứng giữ nguyên (kiểm riêng bước râu)');
        ok('Pen tay L < 3% (ToanPhongCuoc_FBX)', r.after.penL < 3, r.before.penL + '% → ' + r.after.penL + '%');
        ok('Pen tay R < 3%', r.after.penR < 3, r.before.penR + '% → ' + r.after.penR + '%');
        ok('Xoắn cổ tay max < 25° (hết WARN)', r.after.twistMax < 25, r.before.twistMax + '° → ' + r.after.twistMax + '°');
        ok('Rung tay max < 7200 mm/s² (hết WARN)', r.after.jitterMax < 7200, r.before.jitterMax + ' mm/s² → ' + r.after.jitterMax + ' mm/s²');
        ok('Nhóm O hết FAIL', r.after.scoreO.fail === 0, `FAIL ${r.before.scoreO.fail} → ${r.after.scoreO.fail}, WARN ${r.before.scoreO.warn} → ${r.after.scoreO.warn}, điểm ${r.before.scoreO.score} → ${r.after.scoreO.score}`);
        ok('Rò weight giảm rõ (về 0 sau fixLeaks, không sinh rò mới)', r.after.leaks < r.before.leaks && r.after.leaks === 0, r.before.leaks + ' → ' + r.after.leaks + ' đỉnh');
        ok('Lệch weight chân L/R < 3%', r.after.asym < 0.03, r.before.legShareL + '%/' + r.before.legShareR + '% → ' + r.after.legShareL + '%/' + r.after.legShareR + '%');
        ok('Biên độ đánh giữ nguyên (mất < 5%)', Math.abs(r.after.travelL - r.before.travelL) / r.before.travelL < 0.05 && Math.abs(r.after.travelR - r.before.travelR) / r.before.travelR < 0.05,
          `tay L ${r.before.travelL} → ${r.after.travelL} m · tay R ${r.before.travelR} → ${r.after.travelR} m`);
        const u = undoFix(sc);
        ok('Hoàn tác chạy được', u.ok, u.ok ? '' : u.reason);
        if (u.ok) { ok('Hoàn tác khôi phục đúng số đo cũ (pen)', u.restored && u.restored.penL, `pen L ${u.measure.penL}% (gốc ${r.before.penL}%)`);
          ok('Hoàn tác khôi phục đúng số rò', u.restored && u.restored.leaks, `rò ${u.measure.leaks} (gốc ${r.before.leaks})`);
          const beardU = measureBeard(sc);
          ok('Hoàn tác khôi phục đúng weight râu gốc', beardU.ok && Math.abs(beardU.maxNeckCore - beard0.maxNeckCore) < 0.001 && beardU.n === beard0.n,
            beardU.ok ? `max Neck lõi ${beardU.maxNeckCore} (gốc ${beard0.maxNeckCore}) · ${beardU.n} đỉnh` : beardU.reason); }
      }
    } catch (e) { out.checks.push({ name: 'selfCheck lỗi', ok: false, value: e.message }); }
    out.pass = out.checks.filter(c => c.ok).length; out.total = out.checks.length;
    return out;
  }

  return { TH, CLIP, isMonk, measure, measureBeforeAfter, applyFix, undoFix, selfCheck, findPenFrames, fixPen, despikeArms, fixTwist, fixJitter, fixWeights, pushFrameAway,
    findBeardVerts, measureBeard, fixBeardWeights, undoBeardWeights,
    isApplied: sc => state(sc).applied, isBeardApplied: sc => state(sc).beardApplied, report: sc => state(sc).report };
})();
if (window.BVHAPP) window.BVHAPP.MONKFIX = MONKFIX;
