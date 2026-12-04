"use strict";
/* ===================================================================================
   42_aifix.js — SỬA LỖI AUTO-RIG GEN AI (Đội J)
   Phát hiện + sửa 7 loại lỗi rig do AI tạo ra, chạy trên rig đang nạp (S.target):
   (1) khớp lệch trục — khuỷu/gối lệch khỏi đường vai→cổ tay / hông→mắt cá
   (2) roll xương sai — roll lệch khỏi mặt phẳng gập tự nhiên
   (3) xoắn cổ tay / cẳng tay — vượt ngưỡng ARMS (25° WARN / 45° FAIL)
   (4) chuỗi xương đứt / không nối — cha giải phẫu sai, khe hở quá lớn, dài 0
   (5) thiếu khớp — thiếu vai trò trong 23 vai trò bắt buộc (RIGCHECK, không tự bịa xương)
   (6) weight rò sang vùng khác — PARTS.leaks
   (7) tay áo dính thân — đỉnh tay áo (áo dài/cà sa) ăn weight xương thân thay vì xương tay (Đội T, v8)
   • Chỉ chạy khi người dùng bấm nút (UI ở 43_ui_aifix.js) — không tự sửa lúc tải trang.
   • Mỗi lần sửa có hoàn tác riêng (snapshot rest + weights + track clip bị chạm).
   • Không sửa file khác, không sửa test, không hạ ngưỡng. Guard mọi module tuỳ chọn.
   =================================================================================== */
const AIFIX = (() => {
  const has = n => typeof window !== 'undefined' && typeof window[n] !== 'undefined' || typeof globalThis !== 'undefined' && typeof globalThis[n] !== 'undefined';
  const G = n => (typeof window !== 'undefined' ? window[n] : undefined) || globalThis[n];
  const hasSK = () => typeof SK !== 'undefined', hasRIG = () => typeof RIG !== 'undefined', hasPOSE = () => typeof POSE !== 'undefined';
  const hasPARTS = () => typeof PARTS !== 'undefined', hasARMS = () => typeof ARMS !== 'undefined', hasRC = () => typeof RIGCHECK !== 'undefined';

  /* Ngưỡng (tỉ lệ theo chiều cao H; góc tính bằng độ). Không hạ ngưỡng khi sửa.
     Hiệu chuẩn trên rig chuẩn (hòa thượng GLB thật + preset dựng sẵn, probe 2026-12-04):
     - xoắn/roll gập về [-90,90]: khung nghỉ của file import thường xoay 180° theo quy ước
       (cổ tay hòa thượng đo 177,5° thô → gập còn -2,5°, không phải lỗi) nên chỉ đo phần
       lệch khỏi bội số 180° gần nhất.
     - roll: hòa thượng thật có sẵn 20,8–23,4° lệch quy ước khung Mixamo → WARN từ 30°.
     - rò weight: hòa thượng thật có 374 đỉnh rò (áo cà sa, PARTS test gốc cũng chỉ WARN)
       → FAIL chỉ khi ≥ 500 đỉnh hoặc ≥ 5% tổng đỉnh. */
  const TH = { axisWarnDeg: 8, axisFailDeg: 15, axisWarnFrac: 0.02, axisFailFrac: 0.04,
    rollWarn: 30, rollFail: 45, twistWarn: 25, twistFail: 45,
    gapFrac: 0.35, zeroMm: 0.5, leakWarn: 1, leakFail: 500, leakFailFrac: 0.05,
    /* (7) tay áo — hiệu chuẩn trên hòa thượng mẫu (probe 2026-12-04, H ≈ 2 m):
       tay áo = đỉnh quanh chuỗi vai→cánh tay→cẳng tay, s ∈ [0,6, 3,0] (s = vị trí dọc
       chuỗi, 0 = khớp vai, 1 = khớp cánh tay, 2 = khuỷu, 3 = cổ tay), bán kính 0,25·H.
       s < 0,6 là vùng gốc vai — 821 đỉnh thân trội nằm trong đó nên LOẠI (kẻo cướp
       nhầm ngực/vai); s ≥ 1,5 không còn đỉnh nào ăn weight thân (đo thật: 0 đỉnh).
       Vùng tay áo: L 1.972 / R 1.956 đỉnh; ăn weight thân > 0,02: L 512 / R 315 đỉnh
       (trung bình 0,17 / 0,15; cao nhất 0,49 / 0,48) — FAIL khi ≥ 100 đỉnh. */
    sleeve: { sMin: 0.6, sMax: 3.0, radiusFrac: 0.25, torsoWThr: 0.02, failCount: 100, lagMm: 10, lagP90Mm: 20 } };
  const TYPE_VI = { axis: 'Khớp lệch trục', roll: 'Roll xương sai', twist: 'Xoắn cổ tay / cẳng tay',
    broken: 'Chuỗi xương đứt', missing: 'Thiếu khớp', leak: 'Weight rò sang vùng khác',
    sleeve: 'Tay áo dính thân' };
  /* 20 vai trò có tên trong 23 vai trò của RIGCHECK + tên xương mẫu (preset Mixamo) + cha giải phẫu. */
  const ROLE_PRESET = { root: ['Armature/Hips', null], hips: ['Hips', 'root'], spine: ['Spine', 'hips'], chest: ['Spine2', 'spine'],
    neck: ['Neck', 'chest'], head: ['Head', 'neck'],
    shoulder_L: ['LeftShoulder', 'chest'], upperarm_L: ['LeftArm', 'shoulder_L'], lowerarm_L: ['LeftForeArm', 'upperarm_L'], hand_L: ['LeftHand', 'lowerarm_L'],
    shoulder_R: ['RightShoulder', 'chest'], upperarm_R: ['RightArm', 'shoulder_R'], lowerarm_R: ['RightForeArm', 'upperarm_R'], hand_R: ['RightHand', 'lowerarm_R'],
    upperleg_L: ['LeftUpLeg', 'hips'], lowerleg_L: ['LeftLeg', 'upperleg_L'], foot_L: ['LeftFoot', 'lowerleg_L'],
    upperleg_R: ['RightUpLeg', 'hips'], lowerleg_R: ['RightLeg', 'upperleg_R'], foot_R: ['RightFoot', 'lowerleg_R'] };
  const ROLE_VI = { root: 'Gốc (root)', hips: 'Hông', spine: 'Cột sống', chest: 'Ngực', neck: 'Cổ', head: 'Đầu',
    shoulder_L: 'Vai trái', upperarm_L: 'Cánh tay trái', lowerarm_L: 'Cẳng tay trái', hand_L: 'Bàn tay trái',
    shoulder_R: 'Vai phải', upperarm_R: 'Cánh tay phải', lowerarm_R: 'Cẳng tay phải', hand_R: 'Bàn tay phải',
    upperleg_L: 'Đùi trái', lowerleg_L: 'Cẳng chân trái', foot_L: 'Bàn chân trái',
    upperleg_R: 'Đùi phải', lowerleg_R: 'Cẳng chân phải', foot_R: 'Bàn chân phải' };

  const fmtMm = m => (m * 1000).toFixed(1) + ' mm';
  const fmtDeg = d => d.toFixed(1) + '°';
  const jname = (sc, j) => (j == null ? '—' : sc.nodes[j] ? sc.nodes[j].name : '—');
  const H_of = sc => { try { return (SK.height(sc).h || 1); } catch (e) { return 1; } };
  const W_of = sc => SK.worldRest(sc);
  const P_of = (W, j) => M.m4pos(W[j]);
  const jointAncestors = (sc, j) => { const js = new Set(sc.joints), out = []; let p = sc.nodes[j].parent, g = 0;
    while (p != null && g++ < 1000) { if (js.has(p)) out.push(p); p = sc.nodes[p].parent; } return out; };
  /* góc xoắn của frame con so với frame cha, quanh trục world cho trước (độ, [-180,180]) */
  const twistAboutAxis = (W, parent, joint, axisWorld) => {
    const Rp = M.m4rot3(W[parent]), Rj = M.m4rot3(W[joint]);
    const qrel = M.qmul(M.qconj(M.m32q(Rp)), M.m32q(Rj));
    const axLocal = M.m3v(M.m3T(Rp), axisWorld);
    const a = 2 * Math.atan2(M.dot([qrel[0], qrel[1], qrel[2]], axLocal), qrel[3]) * M.R2D;
    return ((a + 180) % 360 + 360) % 360 - 180;
  };

  /* ================= (7) TAY ÁO DÍNH THÂN =================
     Tay áo KHÔNG phải mesh riêng (hòa thượng mẫu: 1 mesh Body duy nhất) nên xác định
     vùng tay áo bằng HÌNH HỌC ở tư thế nghỉ: đỉnh quanh chuỗi xương vai→cánh tay→
     cẳng tay→cổ tay. s = vị trí dọc chuỗi (0 = khớp vai, 1 = khớp cánh tay, 2 = khuỷu,
     3 = cổ tay); d = khoảng cách tới đoạn xương gần nhất. Chỉ lấy đỉnh mà weight tay
     (bên đó) trội hơn weight thân — đỉnh thân trội (ngực/vai, 821 đỉnh nằm trong vùng
     hình học) bị LOẠI nên không bao giờ cướp nhầm ngực. Chỉ đụng đỉnh có weight thân
     > 0,02; ngoài vùng tay áo không đổi weight nào. */
  function torsoJoints(sc) { const R = SK.roles(sc), out = [];
    let j = R.neck; const seen = new Set();
    while (j != null && !seen.has(j)) { seen.add(j); out.push(j); if (j === R.hips) break; j = sc.nodes[j].parent; }
    for (const r of ['hips', 'spine', 'chest', 'neck']) if (R[r] != null && !out.includes(R[r])) out.push(R[r]);
    return out; }
  function armChain(sc, side) { const R = SK.roles(sc);
    return ['shoulder_' + side, 'upperarm_' + side, 'lowerarm_' + side, 'hand_' + side].map(r => R[r]); }
  function chainParam(p, pts) { // {d, s} của điểm p so với chuỗi pts (s: 0..pts.length-1, theo đoạn)
    let best = { d: 1e9, s: 0 };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1e-12;
      let t = ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2;
      t = M.clamp(t, 0, 1);
      const q = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
      const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (d < best.d) best = { d, s: i + t };
    }
    return best; }
  /* vùng tay áo ở tư thế nghỉ: {L:[{mi,v,s,d,wT,wA,wO}], R:[...], torsoDomInside, radius} */
  function sleeveRegion(sc) {
    if (!hasRIG() || !RIG.restPN) return null;
    const R = SK.roles(sc), W = W_of(sc), H = H_of(sc);
    const chJ = { L: armChain(sc, 'L'), R: armChain(sc, 'R') };
    if (chJ.L.some(j => j == null) || chJ.R.some(j => j == null)) return null;
    const torsoK = new Set(torsoJoints(sc).map(j => sc.joints.indexOf(j)).filter(k => k >= 0));
    const chainK = { L: new Set(chJ.L.map(j => sc.joints.indexOf(j))), R: new Set(chJ.R.map(j => sc.joints.indexOf(j))) };
    const chainPts = s => chJ[s].map(j => P_of(W, j));
    const ptsL = chainPts('L'), ptsR = chainPts('R');
    const radius = TH.sleeve.radiusFrac * H, out = { L: [], R: [], torsoDomInside: 0, radius };
    for (let mi = 0; mi < sc.meshes.length; mi++) {
      const m = sc.meshes[mi], nv = m.pos.length / 3;
      const { P } = RIG.restPN(sc, m);
      for (let v = 0; v < nv; v++) {
        const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
        const dL = chainParam(p, ptsL), dR = chainParam(p, ptsR);
        const cd = dL.d <= dR.d ? dL : dR, side = dL.d <= dR.d ? 'L' : 'R';
        if (cd.s < TH.sleeve.sMin || cd.s > TH.sleeve.sMax || cd.d > radius) continue;
        let wT = 0, wA = 0, wO = 0;
        for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= 0) continue; const k = m.jnt[v * 4 + c];
          if (torsoK.has(k)) wT += w; else if (chainK[side].has(k)) wA += w; else wO += w; }
        if (!(wA > wT && wA >= wO)) { if (wT > wA && wT > 0.5) out.torsoDomInside++; continue; }
        out[side].push({ mi, v, s: cd.s, d: cd.d, wT, wA, wO });
      }
    }
    return out; }
  /* kernel tam giác dọc chuỗi tay (vai/cánh tay/cẳng tay, khớp s = 0/1/2):
     nội suy mượt, không gãy đột ngột ở khớp vai/khuỷu; s > 2 (cẳng tay→cổ tay) = thuần cẳng tay. */
  function sleeveKernel(s) { const sK = Math.min(s, 2);
    return [0, 1, 2].map(i => Math.max(0, 1 - Math.abs(sK - i))); }
  /* Gán lại weight tay áo theo xương tay gần nhất. Chỉ đụng đỉnh tay áo có weight thân
     > ngưỡng; weight thân → 0; weight xương khác (không thân, không tay bên này) giữ
     nguyên; tối đa 4 xương/đỉnh; tổng weight chuẩn hoá = 1. Trả số đỉnh đã sửa + log. */
  function fixSleeveWeights(sc, opts = {}) {
    sc = sc || currentTarget(); if (!sc) throw new Error('Chưa có rig đang nạp (S.target null)');
    if (!hasSK() || !hasRIG() || !RIG.restPN) throw new Error('Thiếu module SK/RIG — không xác định được vùng tay áo');
    const reg = sleeveRegion(sc);
    if (!reg) throw new Error('Không xác định được chuỗi xương tay (thiếu vai/cánh tay/cẳng tay/bàn tay) — không sửa tay áo');
    const torsoK = new Set(torsoJoints(sc).map(j => sc.joints.indexOf(j)).filter(k => k >= 0));
    const sides = opts.side ? [opts.side] : ['L', 'R'];
    let fixed = 0, removedSum = 0; const perSide = {}, trans = new Map();
    for (const side of sides) {
      const ch = armChain(sc, side);
      const kb = ch.slice(0, 3).map(j => sc.joints.indexOf(j));
      if (kb.some(k => k < 0)) throw new Error('Thiếu xương tay bên ' + side + ' — không sửa tay áo bên đó');
      const chainKs = new Set(ch.map(j => sc.joints.indexOf(j)));
      let nSide = 0;
      for (const sv of reg[side]) {
        if (sv.wT <= TH.sleeve.torsoWThr) continue;
        const m = sc.meshes[sv.mi], v = sv.v;
        const kept = []; let keptSum = 0, fromBone = -1, fromW = -1;
        for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= 0) continue; const k = m.jnt[v * 4 + c];
          if (torsoK.has(k)) { if (w > fromW) { fromW = w; fromBone = k; } continue; }
          if (chainKs.has(k)) continue;
          kept.push([k, w]); keptSum += w; }
        const kw = sleeveKernel(sv.s), kSum = kw[0] + kw[1] + kw[2] || 1;
        const nKernel = kw.filter(x => x > 0).length;
        kept.sort((a, b) => b[1] - a[1]);
        const kept2 = kept.slice(0, Math.max(0, 4 - nKernel));
        const keptSum2 = kept2.reduce((a, x) => a + x[1], 0);
        const scale = (1 - keptSum2) / kSum;
        const entries = [];
        for (let i = 0; i < 3; i++) if (kw[i] > 0) entries.push([kb[i], kw[i] * scale]);
        for (const [k, w] of kept2) entries.push([k, w]);
        const tot = entries.reduce((a, x) => a + x[1], 0) || 1;
        for (let c = 0; c < 4; c++) { m.jnt[v * 4 + c] = 0; m.wgt[v * 4 + c] = 0; }
        entries.slice(0, 4).forEach(([k, w], c) => { m.jnt[v * 4 + c] = k; m.wgt[v * 4 + c] = w / tot; });
        let toBone = -1, toW = -1;
        for (let i = 0; i < 3; i++) if (kw[i] > toW) { toW = kw[i]; toBone = kb[i]; }
        const tk = (fromBone >= 0 ? sc.nodes[sc.joints[fromBone]].name : 'thân') + '→' + (toBone >= 0 ? sc.nodes[sc.joints[toBone]].name : '?');
        trans.set(tk, (trans.get(tk) || 0) + 1);
        removedSum += sv.wT; fixed++; nSide++;
      }
      perSide[side] = nSide;
    }
    if (fixed) { sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; }
    const top = [...trans.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => k + ' ×' + n).join(' · ');
    return { ok: fixed > 0, fixed, perSide, removedSum: +removedSum.toFixed(1),
      detail: fixed ? ('Tay áo: đã gán lại ' + fixed + ' đỉnh (trái ' + (perSide.L || 0) + ' · phải ' + (perSide.R || 0) + ') — weight thân đã gỡ tổng ' + removedSum.toFixed(1) + ' → 0, weight tay theo xương gần nhất (nội suy dọc chuỗi vai→cánh tay→cẳng tay)' + (top ? ' — chuyển nhiều nhất: ' + top : '')) : 'Tay áo: không còn đỉnh nào ăn weight thân > ' + TH.sleeve.torsoWThr + ' — không cần sửa' };
  }
  /* Đo chức năng tay áo: giơ tay 90° bằng cách XOAY KHỚP VAI (clavicle) quanh trục
     trước — cả chuỗi tay đi lên, đúng chuyển động giơ tay thật (vai nâng theo tay).
     (Xoay riêng khớp cánh tay thì vai đứng yên: đỉnh tay áo trên đoạn vai không thể
     đi theo dù weight đúng, nên không đo được.) Đo trên dải nhiễm s 0,6–1,5:
     - dispRatio: độ dịch chuyển trung vị của đỉnh tay áo so với độ dịch chuyển của
       khớp cánh tay (1 = theo tay hoàn toàn, 0 = dính chặt thân)
     - lag: khoảng cách giữa vị trí thật và vị trí lý tưởng (weight = kernel tay áo)
       — tay áo theo đúng xương tay thì lag ≈ 0.
     Không đổi sc (pose copy + mesh weight copy). */
  function measureSleeve(sc, opts = {}) {
    sc = sc || currentTarget(); if (!sc) throw new Error('Chưa có rig đang nạp (S.target null)');
    if (!hasSK() || !hasRIG() || !hasPOSE() || !RIG.restPN) throw new Error('Thiếu module SK/RIG/POSE — không đo được tay áo');
    const reg = sleeveRegion(sc);
    if (!reg) throw new Error('Không xác định được chuỗi xương tay — không đo được tay áo');
    const R = SK.roles(sc), W = W_of(sc), F = POSE.frontOf(sc);
    const out = { sides: {} };
    for (const side of (opts.side ? [opts.side] : ['L', 'R'])) {
      const ch = armChain(sc, side);
      // chọn chiều xoay cho bàn tay đi lên
      const tryAng = ang => { const q = POSE.fromRest(sc); POSE.rotateWorld(q, ch[0], F, ang); return POSE.world(q)[ch[3]][13]; };
      const ang = tryAng(Math.PI / 2) > tryAng(-Math.PI / 2) ? Math.PI / 2 : -Math.PI / 2;
      const p = POSE.fromRest(sc);
      POSE.rotateWorld(p, ch[0], F, ang);
      const Wp = POSE.world(p);
      const band = reg[side].filter(x => x.s >= TH.sleeve.sMin && x.s <= 1.5);
      const withT = reg[side].filter(x => x.wT > TH.sleeve.torsoWThr);
      const jointDisp = M.dist(P_of(Wp, ch[1]), P_of(W, ch[1]));
      const disps = [], lags = [];
      // mesh tạm với weight lý tưởng (kernel) — không đụng sc
      const tmp = sc.meshes.map(m => ({ pos: m.pos, jnt: Uint16Array.from(m.jnt), wgt: Float32Array.from(m.wgt) }));
      const kb = ch.slice(0, 3).map(j => sc.joints.indexOf(j));
      const torsoK = new Set(torsoJoints(sc).map(j => sc.joints.indexOf(j)).filter(k => k >= 0));
      const chainKs = new Set(ch.map(j => sc.joints.indexOf(j)));
      for (const sv of band) {
        const m = sc.meshes[sv.mi];
        const kept = []; let keptSum = 0;
        for (let c = 0; c < 4; c++) { const w = m.wgt[sv.v * 4 + c]; if (w <= 0) continue; const k = m.jnt[sv.v * 4 + c];
          if (torsoK.has(k) || chainKs.has(k)) continue; kept.push([k, w]); keptSum += w; }
        const kw = sleeveKernel(sv.s), kSum = kw[0] + kw[1] + kw[2] || 1;
        const nKernel = kw.filter(x => x > 0).length;
        kept.sort((a, b) => b[1] - a[1]);
        const kept2 = kept.slice(0, Math.max(0, 4 - nKernel));
        const keptSum2 = kept2.reduce((a, x) => a + x[1], 0);
        const scale = (1 - keptSum2) / kSum;
        const tm = tmp[sv.mi];
        for (let c = 0; c < 4; c++) { tm.jnt[sv.v * 4 + c] = 0; tm.wgt[sv.v * 4 + c] = 0; }
        const entries = [];
        for (let i = 0; i < 3; i++) if (kw[i] > 0) entries.push([kb[i], kw[i] * scale]);
        for (const [k, w] of kept2) entries.push([k, w]);
        const tot = entries.reduce((a, x) => a + x[1], 0) || 1;
        entries.slice(0, 4).forEach(([k, w], c) => { tm.jnt[sv.v * 4 + c] = k; tm.wgt[sv.v * 4 + c] = w / tot; });
      }
      for (let mi = 0; mi < sc.meshes.length; mi++) {
        const m = sc.meshes[mi];
        const { P } = RIG.restPN(sc, m);
        const posed = SK.skinPositions(sc, m, Wp);
        const ideal = SK.skinPositions(sc, tmp[mi], Wp);
        for (const sv of band.filter(x => x.mi === mi)) {
          const rp = [P[sv.v * 3], P[sv.v * 3 + 1], P[sv.v * 3 + 2]];
          const pp = [posed[sv.v * 3], posed[sv.v * 3 + 1], posed[sv.v * 3 + 2]];
          const ip = [ideal[sv.v * 3], ideal[sv.v * 3 + 1], ideal[sv.v * 3 + 2]];
          disps.push(M.dist(pp, rp));
          lags.push(M.dist(pp, ip));
        }
      }
      const med = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
      const p90 = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))]; };
      out.sides[side] = { nSleeve: reg[side].length, nBand: band.length, nWithTorsoW: withT.length,
        jointDispMm: +(jointDisp * 1000).toFixed(1),
        dispMedianMm: +(med(disps) * 1000).toFixed(1),
        dispRatio: jointDisp > 1e-9 ? +(med(disps) / jointDisp).toFixed(2) : 0,
        lagMedianMm: +(med(lags) * 1000).toFixed(1), lagP90Mm: +(p90(lags) * 1000).toFixed(1) };
    }
    out.summary = Object.entries(out.sides).map(([s, x]) => 'tay áo ' + (s === 'L' ? 'trái' : 'phải') + ': ' + x.nWithTorsoW + '/' + x.nSleeve + ' đỉnh ăn weight thân · tay giơ 90° thì tay áo dịch chuyển ' + x.dispMedianMm + ' mm (tỉ lệ theo tay ' + x.dispRatio + ') · lag so với lý tưởng ' + x.lagMedianMm + ' mm').join(' — ');
    return out;
  }

  /* ================= PHÁT HIỆN ================= */
  function detect(sc) {
    if (!sc || !sc.nodes || !sc.joints) throw new Error('Chưa có rig để kiểm tra (sc null)');
    if (!hasSK()) throw new Error('Thiếu module SK');
    const H = H_of(sc), W = W_of(sc), R = SK.roles(sc), F = hasPOSE() ? POSE.frontOf(sc) : [0, 0, 1];
    const lat = M.norm(M.cross([0, 1, 0], F)); // trục ngang trái–phải
    const issues = [];
    const push = o => issues.push(Object.assign({ sev: 'WARN', fixable: true }, o));
    /* --- (1) khớp lệch trục: khuỷu / gối / cột sống --- */
    const axisChains = [
      { mid: 'lowerarm_L', a: 'upperarm_L', b: 'hand_L', label: 'Khuỷu trái', lateralOnly: false },
      { mid: 'lowerarm_R', a: 'upperarm_R', b: 'hand_R', label: 'Khuỷu phải', lateralOnly: false },
      { mid: 'lowerleg_L', a: 'upperleg_L', b: 'foot_L', label: 'Gối trái', lateralOnly: false },
      { mid: 'lowerleg_R', a: 'upperleg_R', b: 'foot_R', label: 'Gối phải', lateralOnly: false },
      { mid: 'spine', a: 'hips', b: 'head', label: 'Cột sống', lateralOnly: true },
      { mid: 'neck', a: 'chest', b: 'head', label: 'Cổ', lateralOnly: true },
    ];
    for (const ch of axisChains) {
      const ja = R[ch.a], jm = R[ch.mid], jb = R[ch.b];
      if (ja == null || jm == null || jb == null) continue;
      const A = P_of(W, ja), B = P_of(W, jm), C = P_of(W, jb);
      const AC = M.sub(C, A), lenAC = M.len(AC); if (lenAC < 1e-6) continue;
      const t = M.clamp(M.dot(M.sub(B, A), AC) / (lenAC * lenAC), 0, 1);
      const proj = M.add(A, M.scl(AC, t)), off = M.sub(B, proj);
      const offLen = M.len(off);
      const ang = Math.atan2(offLen, Math.max(M.dist(A, B), 1e-9)) * M.R2D;
      const latComp = Math.abs(M.dot(off, lat));
      const val = ch.lateralOnly ? latComp : offLen;
      const valAng = ch.lateralOnly ? Math.atan2(latComp, Math.max(M.dist(A, B), 1e-9)) * M.R2D : ang;
      const thrMm = ch.lateralOnly ? latComp : offLen;
      if (valAng < TH.axisWarnDeg && thrMm < TH.axisWarnFrac * H) continue;
      const fail = valAng >= TH.axisFailDeg || thrMm >= TH.axisFailFrac * H;
      push({ id: 'axis:' + ch.mid, type: 'axis', joint: jm, name: jname(sc, jm), role: ch.mid,
        sev: fail ? 'FAIL' : 'WARN', value: valAng, valueText: fmtMm(offLen) + ' · lệch ' + fmtDeg(valAng),
        threshold: 'ngưỡng WARN ' + TH.axisWarnDeg + '° / ' + (TH.axisWarnFrac * 100).toFixed(0) + '%H · FAIL ' + TH.axisFailDeg + '° / ' + (TH.axisFailFrac * 100).toFixed(0) + '%H',
        detail: ch.label + ' (' + jname(sc, jm) + ') lệch khỏi đường ' + jname(sc, ja) + ' → ' + jname(sc, jb) + ': ' + fmtMm(offLen) + ' (' + fmtDeg(ang) + ')' + (ch.lateralOnly ? ' — chỉ tính thành phần lệch ngang (cong trước/sau là tự nhiên)' : ''),
        fixLabel: 'Đặt lại khớp về đúng đường trục chi',
        data: { a: ja, m: jm, b: jb, t, lateralOnly: ch.lateralOnly } });
    }
    /* --- (2)+(3) roll / xoắn: xoắn frame con so với cha quanh trục xương cha→con --- */
    const twistJoints = [
      { joint: 'lowerarm_L', parent: 'upperarm_L', kind: 'twist', label: 'Cẳng tay trái' },
      { joint: 'lowerarm_R', parent: 'upperarm_R', kind: 'twist', label: 'Cẳng tay phải' },
      { joint: 'hand_L', parent: 'lowerarm_L', kind: 'twist', label: 'Cổ tay trái' },
      { joint: 'hand_R', parent: 'lowerarm_R', kind: 'twist', label: 'Cổ tay phải' },
      { joint: 'upperarm_L', parent: 'shoulder_L', kind: 'roll', label: 'Cánh tay trái' },
      { joint: 'upperarm_R', parent: 'shoulder_R', kind: 'roll', label: 'Cánh tay phải' },
      { joint: 'lowerleg_L', parent: 'upperleg_L', kind: 'roll', label: 'Cẳng chân trái' },
      { joint: 'lowerleg_R', parent: 'upperleg_R', kind: 'roll', label: 'Cẳng chân phải' },
      { joint: 'foot_L', parent: 'lowerleg_L', kind: 'roll', label: 'Bàn chân trái' },
      { joint: 'foot_R', parent: 'lowerleg_R', kind: 'roll', label: 'Bàn chân phải' },
      { joint: 'spine', parent: 'hips', kind: 'roll', label: 'Cột sống' },
      { joint: 'neck', parent: 'chest', kind: 'roll', label: 'Cổ' },
      { joint: 'head', parent: 'neck', kind: 'roll', label: 'Đầu' },
    ];
    for (const tj of twistJoints) {
      const j = R[tj.joint], p = R[tj.parent]; if (j == null || p == null) continue;
      const axis = M.norm(M.sub(P_of(W, j), P_of(W, p))); if (M.len(axis) < 1e-9) continue;
        const twRaw = twistAboutAxis(W, p, j, axis);
      // gập về [-90,90]: chỉ đo phần lệch khỏi bội số 180° gần nhất (quy ước khung nghỉ),
      // khung import thường xoay 180° (cổ tay hòa thượng đo thô 177,5° → gập còn -2,5°).
      const tw = ((twRaw + 90) % 180 + 180) % 180 - 90, a = Math.abs(tw);
      const wThr = tj.kind === 'twist' ? TH.twistWarn : TH.rollWarn, fThr = tj.kind === 'twist' ? TH.twistFail : TH.rollFail;
      if (a < wThr) continue;
      push({ id: tj.kind + ':' + tj.joint, type: tj.kind, joint: j, name: jname(sc, j), role: tj.joint,
        sev: a >= fThr ? 'FAIL' : 'WARN', value: tw, valueText: fmtDeg(a),
        threshold: 'ngưỡng WARN ' + wThr + '° · FAIL ' + fThr + '°' + (tj.kind === 'twist' ? ' (ngưỡng ARMS.wrist_twist)' : ''),
        detail: (tj.kind === 'twist' ? 'Xoắn ' : 'Roll ') + tj.label.toLowerCase() + ' (' + jname(sc, j) + ') lệch ' + fmtDeg(a) + ' so với xương cha ' + jname(sc, p) + (tw < 0 ? ' (ngược chiều)' : ''),
        fixLabel: tj.kind === 'twist' ? 'Xoay ngược phần xoắn thừa về 0°' : 'Sửa roll về mặt phẳng gập tự nhiên',
        data: { parent: p, joint: j, twist: tw, axis } });
    }
    /* --- (4) chuỗi đứt / không nối --- */
    const links = [['lowerarm_L', 'upperarm_L'], ['hand_L', 'lowerarm_L'], ['lowerarm_R', 'upperarm_R'], ['hand_R', 'lowerarm_R'],
      ['lowerleg_L', 'upperleg_L'], ['foot_L', 'lowerleg_L'], ['lowerleg_R', 'upperleg_R'], ['foot_R', 'lowerleg_R'],
      ['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck']];
    for (const [child, par] of links) {
      const jc = R[child], jp = R[par]; if (jc == null || jp == null) continue;
      const anc = jointAncestors(sc, jc);
      if (!anc.includes(jp)) {
        push({ id: 'broken:' + child, type: 'broken', joint: jc, name: jname(sc, jc), role: child, sev: 'FAIL',
          value: 0, valueText: 'cha sai: ' + jname(sc, sc.nodes[jc].parent),
          threshold: 'cha giải phẫu phải là ' + (ROLE_VI[par] || par),
          detail: 'Chuỗi đứt: ' + jname(sc, jc) + ' (' + (ROLE_VI[child] || child) + ') không nối lên ' + jname(sc, jp) + ' (' + (ROLE_VI[par] || par) + ') — cha hiện tại là ' + jname(sc, sc.nodes[jc].parent),
          fixLabel: 'Gắn lại cha đúng (' + (ROLE_PRESET[par] ? ROLE_PRESET[par][0] : par) + '), giữ nguyên vị trí world',
          data: { child: jc, newParent: jp, kind: 'reparent' } });
        continue;
      }
      const d = M.dist(P_of(W, jc), P_of(W, jp));
      if (d > TH.gapFrac * H) {
        push({ id: 'broken:' + child, type: 'broken', joint: jc, name: jname(sc, jc), role: child, sev: 'FAIL',
          value: d, valueText: fmtMm(d), threshold: 'khe hở tối đa ' + (TH.gapFrac * 100).toFixed(0) + '%H (' + fmtMm(TH.gapFrac * H) + ')',
          detail: 'Chuỗi đứt: ' + jname(sc, jc) + ' cách đầu xương cha ' + jname(sc, jp) + ' tới ' + fmtMm(d) + ' — xương con "lơ lửng"',
          fixLabel: 'Đặt lại vị trí đầu khớp về đúng đầu xương cha',
          data: { child: jc, newParent: jp, kind: 'gap', gap: d } });
      } else if (d < TH.zeroMm / 1000) {
        push({ id: 'broken:' + child, type: 'broken', joint: jc, name: jname(sc, jc), role: child, sev: 'FAIL',
          value: d, valueText: fmtMm(d), threshold: 'độ dài xương tối thiểu ' + TH.zeroMm + ' mm',
          detail: 'Xương dài ~0: ' + jname(sc, jc) + ' trùng vị trí với cha ' + jname(sc, jp) + ' — không tạo được hướng xương',
          fixLabel: 'Dời khớp ra khỏi vị trí cha theo hướng chuỗi',
          data: { child: jc, newParent: jp, kind: 'zero', gap: d } });
      }
    }
    /* nút mồ côi: cha trỏ sai / vòng lặp cha-con */
    for (const j of sc.joints) {
      const p = sc.nodes[j].parent;
      if (p != null && (p < 0 || p >= sc.nodes.length || p === j)) {
        push({ id: 'broken:orphan:' + j, type: 'broken', joint: j, name: jname(sc, j), role: null, sev: 'FAIL',
          value: 0, valueText: 'cha trỏ sai', threshold: 'cha phải là nút tồn tại trong cây',
          detail: 'Xương mồ côi: ' + jname(sc, j) + ' có cha trỏ tới nút không tồn tại — motion không tới được xương này',
          fixLabel: 'Gắn lại vào hông (Hips), giữ nguyên vị trí world', fixable: R.hips != null,
          data: { child: j, newParent: R.hips, kind: 'reparent' } });
      }
    }
    /* --- (5) thiếu khớp: 20 vai trò có tên (RIGCHECK) — KHÔNG tự bịa xương --- */
    let missing = [];
    if (hasRC() && RIGCHECK.semanticMapping) { try { missing = RIGCHECK.semanticMapping(sc).missing.map(m => m.sk).filter(Boolean); } catch (e) { missing = []; } }
    if (!missing.length) { const need = Object.keys(ROLE_PRESET).filter(r => r !== 'root');
      missing = need.filter(r => R[r] == null); }
    for (const role of missing) {
      const [preset, parent] = ROLE_PRESET[role] || [role, null];
      push({ id: 'missing:' + role, type: 'missing', joint: null, name: preset, role, sev: 'FAIL',
        value: 0, valueText: 'thiếu', threshold: '23 vai trò bắt buộc (RIGCHECK)',
        detail: 'Thiếu khớp: vai trò "' + (ROLE_VI[role] || role) + '" chưa có xương nào đảm nhận — không tự bịa xương',
        fixLabel: 'Đề xuất thêm khớp theo mẫu preset (không tự tạo)',
        fixable: false,
        suggestion: 'Thêm xương "' + preset + '" làm con của "' + (parent ? (ROLE_PRESET[parent] ? ROLE_PRESET[parent][0] : parent) : 'gốc') + '" theo mẫu preset ' + (sc.preset || 'mixamo') + ' (tab Dựng xương / Auto-Rig), rồi chạy lại phát hiện.' });
    }
    /* --- (6) weight rò sang vùng khác (PARTS.leaks) --- */
    if (hasPARTS() && PARTS.leaks && sc.meshes.length) {
      try {
        const lk = PARTS.leaks(sc);
        if (lk.count > 0) {
          const groups = new Map();
          for (const x of lk.list) { const k = x.own + '|' + x.who.join('+'); const g = groups.get(k) || { own: x.own, who: x.who, n: 0 }; g.n++; groups.set(k, g); }
          const total = sc.meshes.reduce((s, m) => s + m.pos.length / 3, 0);
          const leakFail = lk.count >= TH.leakFail || lk.count >= TH.leakFailFrac * total;
          for (const [k, g] of [...groups.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 6)) {
            const ownName = PARTS.NAME ? PARTS.NAME[g.own] : g.own, whoName = g.who.map(w => PARTS.NAME ? PARTS.NAME[w] : w).join(' + ');
            push({ id: 'leak:' + k, type: 'leak', joint: null, name: ownName + ' ← ' + whoName, role: null,
              sev: leakFail ? 'FAIL' : 'WARN', value: g.n, valueText: g.n + ' / ' + lk.count + ' đỉnh rò',
              threshold: 'ngưỡng WARN ≥ ' + TH.leakWarn + ' đỉnh · FAIL ≥ ' + TH.leakFail + ' đỉnh hoặc ≥ ' + (TH.leakFailFrac * 100).toFixed(0) + '% tổng đỉnh',
              detail: 'Weight rò: ' + g.n + ' đỉnh thuộc vùng "' + ownName + '" đang chịu weight của xương vùng "' + whoName + '" (tổng ' + lk.count + '/' + total + ' đỉnh)',
              fixLabel: 'Chuyển weight rò về xương đúng vùng (PARTS.fixLeaks)',
              data: { group: k, count: lk.count } });
          }
        }
      } catch (e) { /* PARTS.leaks lỗi trên rig lạ: bỏ qua loại này, không chặn các loại khác */ }
    }
    /* --- (7) tay áo dính thân: đỉnh tay áo ăn weight xương thân (Đội T, v8) --- */
    if (hasRIG() && RIG.restPN && sc.meshes.length) {
      try {
        const reg = sleeveRegion(sc);
        if (reg) for (const side of ['L', 'R']) {
          const bad = reg[side].filter(x => x.wT > TH.sleeve.torsoWThr);
          if (!bad.length) continue;
          const sumT = bad.reduce((a, x) => a + x.wT, 0);
          const maxT = Math.max(...bad.map(x => x.wT));
          push({ id: 'sleeve:' + side, type: 'sleeve', joint: null, name: side === 'L' ? 'Tay áo trái' : 'Tay áo phải', role: null,
            sev: bad.length >= TH.sleeve.failCount ? 'FAIL' : 'WARN', value: bad.length,
            valueText: bad.length + ' / ' + reg[side].length + ' đỉnh tay áo',
            threshold: 'ngưỡng WARN ≥ 1 đỉnh · FAIL ≥ ' + TH.sleeve.failCount + ' đỉnh ăn weight thân (> ' + TH.sleeve.torsoWThr + ')',
            detail: 'Tay áo ' + (side === 'L' ? 'trái' : 'phải') + ': ' + bad.length + '/' + reg[side].length + ' đỉnh tay áo còn ăn weight xương thân (tổng ' + sumT.toFixed(1) + ', trung bình ' + (sumT / bad.length).toFixed(2) + '/đỉnh, cao nhất ' + maxT.toFixed(2) + ') — tay giơ/xoay thì tay áo bị thân giữ lại, dính sát/lẫn vào thân',
            fixLabel: 'Gán lại weight tay áo theo xương tay gần nhất (nội suy dọc chuỗi vai→cánh tay→cẳng tay), weight thân → 0',
            data: { side } });
        }
      } catch (e) { /* vùng tay áo lỗi trên rig lạ: bỏ qua loại này, không chặn các loại khác */ }
    }
    const counts = {}; for (const t of Object.keys(TYPE_VI)) counts[t] = issues.filter(i => i.type === t).length;
    const fail = issues.filter(i => i.sev === 'FAIL').length, warn = issues.filter(i => i.sev === 'WARN').length;
    const res = { sc, H, at: Date.now(), issues, counts, fail, warn,
      score: Math.max(0, 100 - fail * 10 - warn * 3),
      summary: issues.length ? ('Phát hiện ' + issues.length + ' lỗi: ' + fail + ' FAIL · ' + warn + ' WARN') : 'Không phát hiện lỗi rig nào (6 loại đều sạch)' };
    _last = res;
    return res;
  }

  /* ================= HOÀN TÁC ================= */
  let _last = null, _undo = [], _before = null, _after = null;
  function snapshot(sc, touchedJoints) {
    const snap = { nodes: sc.nodes.map(n => ({ t: n.t.slice(), r: n.r.slice(), parent: n.parent, children: n.children.slice() })),
      ibm: sc.ibm ? sc.ibm.map(m => Array.from(m)) : null,
      meshes: sc.meshes.map(m => ({ j: m.jnt ? Uint16Array.from(m.jnt) : null, w: m.wgt ? Float32Array.from(m.wgt) : null,
        p: m.pos ? Float32Array.from(m.pos) : null, n: m.nrm ? Float32Array.from(m.nrm) : null })),
      tracks: [], restVer: sc.restVer || 0 };
    const js = touchedJoints && touchedJoints.size ? [...touchedJoints] : sc.joints.slice();
    for (const a of (sc.anims || [])) for (const j of js) { const tr = a.tracks.get(j);
      if (tr) snap.tracks.push({ anim: a, j, r: tr.r ? tr.r.slice() : null, t: tr.t ? tr.t.slice() : null }); }
    return snap;
  }
  function restoreSnap(sc, snap) {
    sc.nodes.forEach((n, i) => { const s = snap.nodes[i]; n.t = s.t.slice(); n.r = s.r.slice(); n.parent = s.parent; n.children = s.children.slice(); });
    if (snap.ibm) sc.ibm = snap.ibm.map(m => Float64Array.from(m));
    sc.meshes.forEach((m, i) => { const s = snap.meshes[i]; if (!s) return;
      if (s.j) m.jnt = s.j; if (s.w) m.wgt = s.w; if (s.p) m.pos = s.p; if (s.n) m.nrm = s.n; });
    for (const s of snap.tracks) { const tr = s.anim.tracks.get(s.j);
      if (!s.r && !s.t) { s.anim.tracks.delete(s.j); continue; }
      const t2 = tr || {}; if (s.r) t2.r = s.r.slice(); else delete t2.r; if (s.t) t2.t = s.t.slice(); else delete t2.t; s.anim.tracks.set(s.j, t2); }
    sc.restVer = (sc.restVer || 0) + 1; delete sc._caps;
    refreshView();
  }
  function pushUndo(sc, label, touchedJoints) { _undo.push({ sc, label, snap: snapshot(sc, touchedJoints) }); if (_undo.length > 20) _undo.shift(); return _undo.length; }
  function undo() {
    const u = _undo.pop(); if (!u) return { ok: false, detail: 'Không còn bước sửa nào để hoàn tác' };
    restoreSnap(u.sc, u.snap);
    const after = detect(u.sc);
    return { ok: true, label: u.label, detail: 'Đã hoàn tác: ' + u.label + ' — khôi phục đúng trạng thái trước khi sửa (rest + weights + track clip). Lỗi hiện tại: ' + after.issues.length + ' (' + after.fail + ' FAIL · ' + after.warn + ' WARN)', remaining: _undo.length, issues: after.issues.length };
  }
  function refreshView() { try { const A = window.BVHAPP; if (A && A.S && A.S.targetItem && typeof VIEW !== 'undefined' && VIEW.refresh) VIEW.refresh(A.S.targetItem, true); } catch (e) {} }

  /* ================= CÔNG CỤ SỬA (nội bộ) ================= */
  function recomputeIBM(sc) { const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j])); sc.restVer = (sc.restVer || 0) + 1; delete sc._caps;
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; }
  function bakeMeshToRest(sc) { if (!hasRIG() || !RIG.restPN) return;
    for (const m of sc.meshes) { const PN = RIG.restPN(sc, m); m.pos = PN.P; m.nrm = PN.N; } }
  /* dời khớp tới vị trí world P, giữ nguyên vị trí world của các xương con */
  function setRestWorld(sc, j, P) { const W = SK.worldRest(sc), n = sc.nodes[j];
    const kidsW = n.children.map(c => M.m4pos(W[c]));
    const Wp = n.parent != null ? W[n.parent] : M.m4I(); n.t = M.m4pt(M.m4inv(Wp), P);
    const W2 = SK.worldRest(sc); n.children.forEach((c, i) => { sc.nodes[c].t = M.m4pt(M.m4inv(W2[j]), kidsW[i]); }); }
  function fixClipTranslations(sc, jointsSet) { for (const a of (sc.anims || [])) for (const j of jointsSet) {
    const tr = a.tracks.get(j); if (tr && tr.t) for (let k = 0; k < a.n; k++) tr.t.set(sc.nodes[j].t, k * 3); } }
  function descendants(sc, j) { const out = new Set([j]); const walk = x => { for (const c of sc.nodes[x].children) if (sc.joints.includes(c) && !out.has(c)) { out.add(c); walk(c); } }; walk(j); return out; }
  /* xoay khung nghỉ của xương j quanh trục world một góc (rad).
     CHỈ đổi xoay cục bộ của j — cả nhánh con xoay theo (giữ nguyên xoắn tương đối
     giữa j và con). Không giữ con cố định ở world: làm vậy sẽ dồn phần xoắn
     sang khớp con (đã gặp: sửa roll cẳng chân xong bàn chân lại xoắn 40°). */
  function rotateJointRest(sc, j, axisWorld, angleRad) {
    const pose = POSE.fromRest(sc), W0 = POSE.world(pose);
    const Rj = M.m4rot3(W0[j]), Rnew = M.m3mul(M.q2m3(M.qaxis(axisWorld, angleRad)), Rj);
    POSE.setWorldRot(pose, j, Rnew);
    sc.nodes[j].r = pose.r[j].slice();
    recomputeIBM(sc);
  }

  /* ================= SỬA TỪNG LỖI ================= */
  function applyFix(sc, iss) {
    const W = SK.worldRest(sc), H = H_of(sc);
    if (iss.type === 'axis') {
      const { a, m, b, t, lateralOnly } = iss.data;
      const A = P_of(W, a), C = P_of(W, b), B = P_of(W, m);
      let target;
      if (lateralOnly) { const F = POSE.frontOf(sc), latN = M.norm(M.cross([0, 1, 0], F));
        const off = M.sub(B, M.add(A, M.scl(M.sub(C, A), t))); target = M.sub(B, M.scl(latN, M.dot(off, latN))); }
      else target = M.add(A, M.scl(M.sub(C, A), t));
      const beforeMm = M.dist(B, M.add(A, M.scl(M.sub(C, A), t)));
      bakeMeshToRest(sc);
      setRestWorld(sc, m, target);
      recomputeIBM(sc);
      fixClipTranslations(sc, descendants(sc, m));
      return { changed: true, detail: jname(sc, m) + ': lệch ' + fmtMm(beforeMm) + ' → ' + fmtMm(M.dist(P_of(SK.worldRest(sc), m), M.add(P_of(SK.worldRest(sc), a), M.scl(M.sub(P_of(SK.worldRest(sc), b), P_of(SK.worldRest(sc), a)), t)))) + ' (đặt lại về đường trục chi)' };
    }
    if (iss.type === 'roll' || iss.type === 'twist') {
      const { parent, joint, twist, axis } = iss.data;
      rotateJointRest(sc, joint, axis, -twist * M.D2R);
      return { changed: true, detail: jname(sc, joint) + ': ' + (iss.type === 'twist' ? 'xoắn ' : 'roll ') + fmtDeg(Math.abs(twist)) + ' → ' + fmtDeg(Math.abs(twistAboutAxis(SK.worldRest(sc), parent, joint, axis))) + ' (xoay ngược phần lệch quanh trục xương)' };
    }
    if (iss.type === 'broken') {
      const { child, newParent, kind } = iss.data;
      if (kind === 'reparent') {
        const oldP = sc.nodes[child].parent;
        const Wc = SK.worldRest(sc), pos = M.m4pos(Wc[child]);
        if (oldP != null) { const arr = sc.nodes[oldP].children; const ix = arr.indexOf(child); if (ix >= 0) arr.splice(ix, 1); }
        sc.nodes[child].parent = newParent;
        if (!sc.nodes[newParent].children.includes(child)) sc.nodes[newParent].children.push(child);
        const W2 = SK.worldRest(sc); sc.nodes[child].t = M.m4pt(M.m4inv(W2[newParent]), pos);
        recomputeIBM(sc);
        fixClipTranslations(sc, new Set([child]));
        return { changed: true, detail: jname(sc, child) + ': gắn lại cha ' + jname(sc, oldP) + ' → ' + jname(sc, newParent) + ', vị trí world giữ nguyên (' + pos.map(v => v.toFixed(3)).join(', ') + ')' };
      }
      // gap / zero: đặt lại vị trí đầu khớp
      const mirrorLen = (() => { const R = SK.roles(sc), mm = hasRIG() ? RIG.mirrorMap(sc) : null;
        if (mm) { const k = sc.joints.indexOf(child), mk = mm[k]; if (mk !== k) { const mj = sc.joints[mk], mp = sc.nodes[mj].parent;
          if (mp != null) return M.dist(P_of(SK.worldRest(sc), mj), P_of(SK.worldRest(sc), mp)); } } return 0.1 * H; })();
      const Pp = P_of(W, newParent);
      let dir;
      if (kind === 'gap') dir = M.norm(M.sub(P_of(W, child), Pp));
      else { const gp = sc.nodes[newParent].parent; dir = gp != null ? M.norm(M.sub(Pp, P_of(W, gp))) : POSE.frontOf(sc); }
      if (M.len(dir) < 1e-6) dir = [0, -1, 0];
      const target = M.add(Pp, M.scl(dir, mirrorLen));
      const beforeMm = M.dist(P_of(W, child), Pp);
      bakeMeshToRest(sc);
      setRestWorld(sc, child, target);
      recomputeIBM(sc);
      fixClipTranslations(sc, descendants(sc, child));
      return { changed: true, detail: jname(sc, child) + ': cách cha ' + fmtMm(beforeMm) + ' → ' + fmtMm(mirrorLen) + ' (đặt lại đầu khớp theo độ dài xương đối xứng)' };
    }
    if (iss.type === 'leak') {
      if (!hasPARTS() || !PARTS.fixLeaks) return { changed: false, detail: 'Thiếu module PARTS — không sửa được weight rò' };
      const before = PARTS.leaks(sc).count, fixed = PARTS.fixLeaks(sc, 0.02), after = PARTS.leaks(sc).count;
      return { changed: fixed > 0, detail: 'Weight rò: ' + before + ' đỉnh → ' + after + ' đỉnh (đã chuyển ' + fixed + ' đỉnh về xương đúng vùng, chuẩn hoá lại tổng weight = 1)' };
    }
    if (iss.type === 'sleeve') {
      // như leak: 1 lần sửa xử lý cả 2 bên tay áo (fixSleeveWeights quét hết vùng tay áo)
      const r = fixSleeveWeights(sc, {});
      return { changed: r.fixed > 0, detail: r.detail };
    }
    if (iss.type === 'missing') {
      return { changed: false, detail: 'Không tự bịa xương. ' + (iss.suggestion || '') };
    }
    return { changed: false, detail: 'Loại lỗi chưa có cách sửa: ' + iss.type };
  }

  function fixOne(id, sc) {
    sc = sc || currentTarget(); if (!sc) throw new Error('Chưa có rig đang nạp (S.target null)');
    let det = _last && _last.sc === sc ? _last : detect(sc);
    let iss = det.issues.find(i => i.id === id);
    if (!iss) return { ok: false, id, detail: 'Không tìm thấy lỗi "' + id + '" trong lần phát hiện gần nhất — bấm "Phát hiện lỗi rig" rồi thử lại' };
    if (!iss.fixable) return { ok: false, id, type: iss.type, detail: iss.detail + '. ' + (iss.suggestion || ''), before: iss.valueText, after: iss.valueText };
    const before = iss.valueText, beforeNum = iss.value;
    pushUndo(sc, 'Sửa 1 lỗi: ' + iss.detail, new Set([iss.joint, ...(iss.data && iss.data.child != null ? [iss.data.child] : [])].filter(j => j != null)));
    let res;
    try { res = applyFix(sc, iss); } catch (e) { _undo.pop(); return { ok: false, id, detail: 'Sửa lỗi thất bại: ' + e.message + ' (đã giữ nguyên rig)' }; }
    refreshView();
    const det2 = detect(sc), same = det2.issues.find(i => i.id === id);
    const after = same ? same.valueText : 'đã hết (0)';
    return { ok: res.changed, id, type: iss.type, joint: iss.name, before, after, beforeNum,
      detail: res.detail, fixed: !same, remaining: det2.issues.length };
  }
  function fixAll(sc) {
    sc = sc || currentTarget(); if (!sc) throw new Error('Chưa có rig đang nạp (S.target null)');
    const det0 = detect(sc);
    const fixable = det0.issues.filter(i => i.fixable);
    if (!fixable.length) return { ok: true, fixed: 0, skipped: det0.issues.length, detail: 'Không có lỗi nào sửa được' + (det0.issues.length ? ' (' + det0.issues.length + ' lỗi thiếu khớp — chỉ đề xuất, không tự bịa xương)' : ' — rig đã sạch'), results: [], before: det0, after: det0 };
    _before = det0;
    const touched = new Set(); for (const i of fixable) { if (i.joint != null) touched.add(i.joint); if (i.data && i.data.child != null) touched.add(i.data.child); }
    pushUndo(sc, 'Sửa hết (' + fixable.length + ' lỗi)', touched);
    const results = [];
    const doPass = list => { for (const iss of list) {
      // lỗi leak: chỉ sửa 1 lần cho mọi nhóm (fixLeaks sửa hết); các nhóm sau sẽ tự hết
      if (iss.type === 'leak' && results.some(r => r.type === 'leak' && r.ok)) { results.push({ ok: true, id: iss.id, type: 'leak', joint: iss.name, before: iss.valueText, after: 'đã hết (0)', detail: 'Đã sửa chung cùng các nhóm rò khác', fixed: true }); continue; }
      // lỗi tay áo: fixSleeveWeights sửa cả 2 bên trong 1 lần; bên sau sẽ tự hết
      if (iss.type === 'sleeve' && results.some(r => r.type === 'sleeve' && r.ok)) { results.push({ ok: true, id: iss.id, type: 'sleeve', joint: iss.name, before: iss.valueText, after: 'đã hết (0)', detail: 'Đã sửa chung cùng tay áo bên kia', fixed: true }); continue; }
      try { const r = applyFix(sc, iss); results.push({ ok: r.changed, id: iss.id, type: iss.type, joint: iss.name, before: iss.valueText, after: '—', detail: r.detail, fixed: r.changed }); }
      catch (e) { results.push({ ok: false, id: iss.id, type: iss.type, joint: iss.name, before: iss.valueText, after: iss.valueText, detail: 'Sửa thất bại: ' + e.message, fixed: false }); } } };
    // Lượt 1: sửa chuỗi đứt trước — đo xoắn/trục qua chuỗi đứt sẽ sai (triệu chứng, không phải lỗi gốc).
    doPass(fixable.filter(i => i.type === 'broken'));
    // Lượt 2: đo lại rồi sửa phần còn lại (tránh sửa triệu chứng của chuỗi vừa nối lại).
    const detMid = detect(sc);
    doPass(detMid.issues.filter(i => i.fixable && !results.some(r => r.id === i.id)));
    refreshView();
    const det1 = detect(sc); _after = det1;
    for (const r of results) { if (r.after === '—') { const same = det1.issues.find(i => i.id === r.id); r.after = same ? same.valueText : 'đã hết (0)'; r.fixed = !same; } }
    const nFixed = results.filter(r => r.fixed).length;
    return { ok: true, fixed: nFixed, attempted: results.length, skipped: det0.issues.length - fixable.length,
      detail: 'Đã sửa ' + nFixed + '/' + results.length + ' lỗi; còn lại ' + det1.issues.length + ' lỗi (' + det1.fail + ' FAIL · ' + det1.warn + ' WARN)' + (det1.issues.length ? ' — xem bảng lỗi' : ' — rig đã sạch'),
      results, before: det0, after: det1 };
  }
  function currentTarget() { try { const A = window.BVHAPP; return A && A.S ? A.S.target : null; } catch (e) { return null; } }

  /* ================= CHẠY LẠI KIỂM TRA (điểm trước/sau) ================= */
  function runChecks(sc) {
    sc = sc || currentTarget(); if (!sc) throw new Error('Chưa có rig đang nạp (S.target null)');
    const det = detect(sc);
    let rigtest = null;
    if (hasRC() && RIGCHECK.runRigTests) { try { const tr = RIGCHECK.runRigTests(sc); rigtest = { score: tr.score, pass: tr.pass, warn: tr.warn, fail: tr.fail, type: tr.type }; } catch (e) { rigtest = { error: e.message }; } }
    let arms = null;
    if (hasARMS() && ARMS.measure && sc.anims && sc.anims.length) { try { const ms = sc.anims.map(a => ARMS.measure(sc, a)); arms = ARMS.score(ms); } catch (e) { arms = { error: e.message }; } }
    let parts = null;
    if (hasPARTS() && PARTS.leaks) { try { parts = { leaks: PARTS.leaks(sc).count }; } catch (e) { parts = { error: e.message }; } }
    return { at: Date.now(), issues: det.issues.length, fail: det.fail, warn: det.warn, aifixScore: det.score,
      rigtest, arms, parts,
      summary: 'Lỗi AIFIX: ' + det.issues.length + ' (' + det.fail + ' FAIL · ' + det.warn + ' WARN) · điểm rig ' + det.score +
        (rigtest && rigtest.score != null ? ' · bộ test Rig 3DLabTools: ' + rigtest.score + ' (' + rigtest.pass + ' PASS / ' + rigtest.warn + ' WARN / ' + rigtest.fail + ' FAIL)' : '') +
        (arms && arms.score != null ? ' · điểm tay ARMS: ' + arms.score : '') };
  }
  function report() {
    const d = _last; if (!d) return 'Chưa chạy phát hiện lỗi. Bấm "Phát hiện lỗi rig".';
    const lines = ['BÁO CÁO SỬA LỖI AUTO-RIG — ' + (d.sc ? d.sc.name : '?') + ' · ' + d.summary + ' · điểm rig ' + d.score + '/100',
      'Ngưỡng: lệch trục WARN 8°/2%H · FAIL 15°/4%H · roll WARN 15° · FAIL 30° · xoắn WARN 25° · FAIL 45° (ARMS) · khe chuỗi 35%H · rò weight FAIL ≥100 đỉnh · tay áo FAIL ≥100 đỉnh ăn weight thân (> 0,02)']; 
    for (const t of Object.keys(TYPE_VI)) { const list = d.issues.filter(i => i.type === t); if (!list.length) continue;
      lines.push('— ' + TYPE_VI[t] + ' (' + list.length + '):');
      for (const i of list) lines.push('  · [' + i.sev + '] ' + i.detail + ' — ' + (i.fixable ? i.fixLabel : (i.suggestion || 'không tự sửa'))); }
    if (_before && _after) lines.push('So sánh trước/sau sửa: lỗi ' + _before.issues.length + ' → ' + _after.issues.length + ' · điểm rig ' + _before.score + ' → ' + _after.score);
    lines.push('Hoàn tác: còn ' + _undo.length + ' bước (AIFIX.undo() hoặc nút "Hoàn tác sửa").');
    return lines.join('\n');
  }

  /* ================= TỰ KIỂM (cho đội test) ================= */
  function injectFaults(sc) {
    const R = SK.roles(sc), W = SK.worldRest(sc), H = H_of(sc), F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F));
    const faults = [];
    // (1) lệch trục: dời khuỷu trái lệch 60 mm theo hướng VUÔNG GÓC với tay (nằm ngoài
    // mặt phẳng gập) — hướng ngang thân (lat) với tay T-pose lại là hướng DỌC tay nên không lệch trục.
    if (R.lowerarm_L != null && R.hand_L != null && R.upperarm_L != null) { const p = P_of(W, R.lowerarm_L);
      const armDir = M.norm(M.sub(P_of(W, R.hand_L), P_of(W, R.upperarm_L)));
      const perp = M.norm(M.cross(armDir, F));
      setRestWorld(sc, R.lowerarm_L, M.add(p, M.scl(perp, 0.06))); recomputeIBM(sc); faults.push('axis'); }
    // (2) roll sai: xoay cẳng chân phải 40° quanh trục đùi→cẳng chân (cả bàn chân xoay theo)
    if (R.lowerleg_R != null && R.upperleg_R != null) { rotateJointRest(sc, R.lowerleg_R, M.norm(M.sub(P_of(SK.worldRest(sc), R.lowerleg_R), P_of(SK.worldRest(sc), R.upperleg_R))), 40 * M.D2R); faults.push('roll'); }
    // (3) xoắn cổ tay: xoay bàn tay trái 40° quanh trục cẳng tay→bàn tay (ngón xoay theo)
    if (R.hand_L != null && R.lowerarm_L != null) { rotateJointRest(sc, R.hand_L, M.norm(M.sub(P_of(SK.worldRest(sc), R.hand_L), P_of(SK.worldRest(sc), R.lowerarm_L))), 40 * M.D2R); faults.push('twist'); }
    // (4) chuỗi đứt: gắn bàn tay phải sang cột sống (cha sai) — giữ nguyên vị trí world
    if (R.hand_R != null && R.spine != null) { const Wc = SK.worldRest(sc), pos = M.m4pos(Wc[R.hand_R]);
      const oldP = sc.nodes[R.hand_R].parent; const arr = sc.nodes[oldP].children; const ix = arr.indexOf(R.hand_R); if (ix >= 0) arr.splice(ix, 1);
      sc.nodes[R.hand_R].parent = R.spine; sc.nodes[R.spine].children.push(R.hand_R);
      const W2 = SK.worldRest(sc); sc.nodes[R.hand_R].t = M.m4pt(M.m4inv(W2[R.spine]), pos); recomputeIBM(sc); faults.push('broken'); }
    // (6) weight rò: 20 đỉnh chân trái nhận weight tay phải
    if (hasPARTS() && PARTS.leaks && sc.meshes.length) { try { const m = sc.meshes[0]; const vp = PARTS.vertexParts(sc, m); const kArm = sc.joints.indexOf(R.lowerarm_R); let inj = 0;
        for (let v = 0; v < vp.part.length && inj < 20; v++) if (PARTS.LIST[vp.part[v]] === 'leg_L') { m.jnt[v * 4 + 3] = kArm; m.wgt[v * 4 + 3] = 0.3;
          const s = m.wgt[v * 4] + m.wgt[v * 4 + 1] + m.wgt[v * 4 + 2] + 0.3; for (let c = 0; c < 4; c++) m.wgt[v * 4 + c] /= s; inj++; }
        if (inj) faults.push('leak'); } catch (e) { /* rig không mesh/weight: bỏ qua */ } }
    const W2 = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W2[j])); sc.restVer = (sc.restVer || 0) + 1;
    return faults;
  }
  function selfCheck() {
    const out = { injected: [], detected: {}, fixed: {}, undone: null, cleanRigIssues: null, missing: null };
    try {
      const clean = SK.buildSkeleton('mixamo', 1.78, true);
      out.cleanRigIssues = detect(clean).issues.map(i => i.id);
      // Cảnh A: 5 loại sửa được (lệch trục / roll / xoắn / chuỗi đứt / rò weight)
      const sc = SK.buildSkeleton('mixamo', 1.78, true);
      out.injected = injectFaults(sc);
      const det = detect(sc);
      for (const t of Object.keys(TYPE_VI)) out.detected[t] = det.issues.filter(i => i.type === t).map(i => i.id + ' [' + i.sev + '] ' + i.valueText);
      const res = fixAll(sc);
      out.fixed = { summary: res.detail, results: res.results.map(r => r.id + ': ' + r.before + ' → ' + r.after + ' — ' + r.detail) };
      const det2 = detect(sc);
      out.afterFix = { remaining: det2.issues.map(i => i.id + ' [' + i.sev + ']'), score: det2.score };
      const u = undo();
      const det3 = detect(sc);
      out.undone = { detail: u.detail, issuesBack: det3.issues.length, ids: det3.issues.map(i => i.id) };
      // Cảnh B: thiếu khớp — chỉ đổi tên thôi KHÔNG đủ (SK.roles suy lại từ cây),
      // phải đổi tên + gắn tay trái sang cột sống để vai trò hand_L mất hẳn.
      const sb = SK.buildSkeleton('mixamo', 1.78, true);
      const Rb = SK.roles(sb);
      if (Rb.hand_L != null && Rb.spine != null) { const Wb = SK.worldRest(sb), pos = M.m4pos(Wb[Rb.hand_L]);
        const oldP = sb.nodes[Rb.hand_L].parent; const arr = sb.nodes[oldP].children; const ix = arr.indexOf(Rb.hand_L); if (ix >= 0) arr.splice(ix, 1);
        sb.nodes[Rb.hand_L].parent = Rb.spine; sb.nodes[Rb.spine].children.push(Rb.hand_L);
        sb.nodes[Rb.hand_L].name = 'mixamorig:ThingX'; // tên lạ hẳn: không còn 'Left'/'Hand' để SK.roles nhận ra
        const W2 = SK.worldRest(sb); sb.nodes[Rb.hand_L].t = M.m4pt(M.m4inv(W2[Rb.spine]), pos);
        sb.ibm = sb.joints.map(j => M.m4inv(SK.worldRest(sb)[j])); }
      const detB = detect(sb);
      const miss = detB.issues.filter(i => i.type === 'missing');
      const fixB = fixAll(sb);
      const oneB = miss.length ? fixOne(miss[0].id, sb) : null;
      out.missing = { detected: miss.map(i => i.id + ' — ' + (i.suggestion || '').slice(0, 80)),
        fixAllSkipped: fixB.skipped, fixOneOk: oneB ? oneB.ok : null, fixOneDetail: oneB ? oneB.detail.slice(0, 120) : null,
        remainingAfterFixAll: detect(sb).issues.map(i => i.id) };
      out.pass = out.cleanRigIssues.length === 0 && ['axis', 'roll', 'twist', 'broken', 'leak'].every(t => (out.detected[t] || []).length > 0)
        && det2.issues.length === 0 && det3.issues.length === det.issues.length
        && miss.length === 1 && fixB.skipped === 1 && out.missing.remainingAfterFixAll.length === 1;
    } catch (e) { out.error = e.message; out.pass = false; }
    return out;
  }

  const api = { TH, TYPE_VI, ROLE_PRESET, ROLE_VI, detect, fixOne, fixAll, undo, runChecks, report, selfCheck, injectFaults,
    fixSleeveWeights, sleeveRegion, measureSleeve,
    get last() { return _last; }, get undoDepth() { return _undo.length; },
    get before() { return _before; }, get after() { return _after; } };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AIFIX = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = AIFIX;
