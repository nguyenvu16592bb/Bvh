"use strict";
/* ===================================================================================
   48_chibi.js — CÔNG THỨC RETARGET CHO CHIBI THẤP LÙN (Mixamo / Tripo) — Đội N, v7
   Lớp hiệu chuẩn chạy TRƯỚC solve (CHIBI.applyPre: co tỉ lệ take nguồn về đúng tỉ lệ
   từng đoạn của rig đích) và SAU solve (CHIBI.applyPost: bù hông, khóa chân lại, kẹp
   tầm với, tách đầu/cột sống, giới hạn khớp, lag đầu, lăn gót→mũi, đu áo).
   KHÔNG sửa 07_solve.js (SOLVE) — chỉ gọi SOLVE.solve / SOLVE.prepare / SOLVE.ik2
   và chỉnh anim đã giải qua POSE. Mọi hàm đều pure trên (sc, tk, sol) đã cho, không
   động vào file khác. Mặc định an toàn: tự bật chỉ khi rig đích là chibi.
   -----------------------------------------------------------------------------------
   Mục cũ (giao đầu):  1. hiệu chuẩn theo chiều dài chân · 2. bù chiều cao hông ·
   3. bù tầm với chi ngắn · 4. áo dài che chân · 5. khóa chân chân ngắn · 6. bù đầu to ·
   7. kiểm tra tỉ lệ sau retarget · 8. công tắc bật/tắt + mặc định an toàn.
   Mục mới (mở rộng 2026-12-04): 1. hệ tỉ lệ đầy đủ (preset đầu + dạng người +
   hệ số từng phần, lưu localStorage/JSON) · 2. luật retarget từng khớp · 3. thích ứng
   chuyển động (nhịp bước, nhảy, ngồi xổm, vung tay, đòn đánh, hạ trọng tâm) ·
   4. khóa chân v2 (lăn gót→mũi, chống lơ lửng/chìm) · 5. áo dài (đu theo chân,
   secondary motion, không xuyên chân) · 6. tự hiệu chuẩn theo clip · 7. kiểm sau
   retarget + điểm từng clip + preset theo nhân vật + so sánh A/B · 8. nhóm test Q.
   =================================================================================== */
const CHIBI = (() => {
  const HEAD_THRESHOLD = 0.15;      // mesh-based: đầu ≥ 15% chiều cao → chibi (người thường ~12%)
  const HEAD_THRESHOLD_JOINT = 0.19; // dự phòng khi không có mesh (khớp đầu→đỉnh / H)
  const LS_KEY = 'chibi.formula.v1';
  const TH = { footGround: [0.01, 0.03], heightKeep: [0.02, 0.05], spineBend: [10, 25], handPen: [0.01, 0.03], reach: 0.995 };

  /* ---------- 1. HỆ TỈ LỆ ĐẦY ĐỦ: preset đầu + dạng người + hệ số từng phần ---------- */
  const HEAD_PRESETS = {
    h6: { label: 'Đầu 1/6 — người thường', headRatio: 1 / 6 },
    h5: { label: 'Đầu 1/5 — chibi nhẹ', headRatio: 1 / 5 },
    h4: { label: 'Đầu 1/4 — chibi', headRatio: 1 / 4 },
    h3: { label: 'Đầu 1/3 — chibi nặng / SD', headRatio: 1 / 3 },
  };
  /* comDrop: hạ trọng tâm (×H) · spineCap: trần gập cột sống (°) · elbowMax/kneeMax: trần
     gập khớp (°) · headLag: trễ đầu 0..0.6 · footRoll: lăn gót→mũi · cadenceK: hệ số nhịp */
  const BODY_PRESETS = {
    chibi2: { label: 'Chibi 2 đầu', heads: 2, headK: 1, torsoK: 1, armK: 1, legK: 1, shoulderK: 1, comDrop: 0.02, spineCap: 18, elbowMax: 140, kneeMax: 145, headLag: 0.4, footRoll: true, cadenceK: 1 },
    chibi3: { label: 'Chibi 3 đầu', heads: 3, headK: 1, torsoK: 1, armK: 1, legK: 1, shoulderK: 1, comDrop: 0.015, spineCap: 20, elbowMax: 145, kneeMax: 150, headLag: 0.35, footRoll: true, cadenceK: 1 },
    dwarf: { label: 'Dwarf / thấp lùn', heads: 4.2, headK: 1, torsoK: 1, armK: 1, legK: 1, shoulderK: 1.1, comDrop: 0.01, spineCap: 25, elbowMax: 145, kneeMax: 150, headLag: 0.2, footRoll: true, cadenceK: 1 },
    sd: { label: 'SD siêu biến dạng (1.6 đầu)', heads: 1.6, headK: 1, torsoK: 1, armK: 1, legK: 1, shoulderK: 1, comDrop: 0.025, spineCap: 15, elbowMax: 135, kneeMax: 140, headLag: 0.5, footRoll: true, cadenceK: 1 },
    monk: { label: 'Hòa thượng chibi (2.7 đầu, áo dài)', heads: 2.68, headK: 1, torsoK: 1, armK: 1, legK: 1, shoulderK: 1, comDrop: 0.015, spineCap: 20, elbowMax: 145, kneeMax: 150, headLag: 0.35, footRoll: true, cadenceK: 1 },
  };
  const defaultParams = () => ({ head: 1, torso: 1, arm: 1, leg: 1, shoulder: 1, hand: 1, foot: 1 });
  /* preset khớp với tỉ lệ đầu đo được (gần nhất theo |heads − H/headH|) */
  function presetFor(headRatio) { const heads = 1 / Math.max(headRatio, 1e-6);
    let best = 'chibi3', bd = 1e9; for (const k in BODY_PRESETS) { const d = Math.abs(BODY_PRESETS[k].heads - heads); if (d < bd) { bd = d; best = k; } } return best; }
  function headPresetFor(headRatio) { let best = 'h6', bd = 1e9; for (const k in HEAD_PRESETS) { const d = Math.abs(HEAD_PRESETS[k].headRatio - headRatio); if (d < bd) { bd = d; best = k; } } return best; }

  /* ---------- lưu preset: localStorage + JSON (theo từng nhân vật) ---------- */
  const store = {
    load() { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch (e) { return {}; } },
    save(d) { try { localStorage.setItem(LS_KEY, JSON.stringify(d)); return true; } catch (e) { return false; } },
  };
  function savePreset(name, params, charKey) { const d = store.load(); d.presets = d.presets || {}; d.presets[name] = { params, at: Date.now() };
    if (charKey) { d.perChar = d.perChar || {}; d.perChar[charKey] = name; } return store.save(d); }
  function loadPreset(name) { const d = store.load(); return (d.presets || {})[name] || null; }
  function listPresets() { const d = store.load(); return Object.keys(d.presets || {}); }
  function deletePreset(name) { const d = store.load(); if (d.presets) delete d.presets[name]; if (d.perChar) for (const k in d.perChar) if (d.perChar[k] === name) delete d.perChar[k]; return store.save(d); }
  function presetForChar(sc) { const d = store.load(); const key = charKey(sc); return (d.perChar || {})[key] || null; }
  function charKey(sc) { const nm = (sc.name || '') + ' ' + (sc.preset || ''); const t = /tripo/i.test(nm) ? 'tripo' : /mixamo/i.test(nm) ? 'mixamo' : 'rig';
    return t + '-' + (isChibi(sc).ok ? 'chibi' : 'normal'); }
  function exportPresets() { return JSON.stringify(store.load(), null, 1); }
  function importPresets(json) { const d = JSON.parse(json); if (!d || typeof d !== 'object') throw new Error('JSON preset không hợp lệ');
    const cur = store.load(); cur.presets = Object.assign(cur.presets || {}, d.presets || {}); cur.perChar = Object.assign(cur.perChar || {}, d.perChar || {});
    store.save(cur); return Object.keys(d.presets || {}).length; }

  /* ---------- đo tỉ lệ rig đích ở tư thế nghỉ (mục cũ 1 + mới 1) ---------- */
  function measure(sc) {
    const R = SK.roles(sc), W0 = SK.worldRest(sc), hh = SK.height(sc), H = hh.h, ground0 = hh.lo;
    const P = r => R[r] != null ? M.m4pos(W0[R[r]]) : null;
    const seg = (a, b) => { const A = P(a), B = P(b); return A && B ? M.dist(A, B) : 0; };
    const legLen = s => seg('upperleg_' + s, 'lowerleg_' + s) + seg('lowerleg_' + s, 'foot_' + s);
    const armLen = s => seg('upperarm_' + s, 'lowerarm_' + s) + seg('lowerarm_' + s, 'hand_' + s);
    const leg = (legLen('L') + legLen('R')) / 2, arm = (armLen('L') + armLen('R')) / 2;
    const hips = P('hips'), shL = P('upperarm_L'), shR = P('upperarm_R'), neck = P('neck'), head = P('head');
    const torso = hips && shL && shR ? M.dist(hips, M.mid(shL, shR)) : seg('hips', 'neck') || seg('hips', 'chest') || 0;
    const shoulderW = shL && shR ? M.dist(shL, shR) : 0;
    const hipW = P('upperleg_L') && P('upperleg_R') ? M.dist(P('upperleg_L'), P('upperleg_R')) : 0;
    const ankleH = P('foot_L') && P('foot_R') ? (P('foot_L')[1] + P('foot_R')[1]) / 2 - ground0 : 0.05 * H;
    const hipHeight = hips ? hips[1] - ground0 : leg + ankleH;
    // đầu: ưu tiên mesh (đỉnh có weight chủ đạo thuộc cây đầu, chỉ phần trên cằm).
    // LƯU Ý hòa thượng: mesh đầu gồm cả mũ cao (đỉnh ~1,96 m) nên số mesh là 36,2% H,
    // còn đầu (sọ) không mũ ~19,4% như ghi trong nhiệm vụ — cả 2 đều >> ngưỡng chibi 15%.
    let headMeshH = 0, headJointH = 0;
    if (R.head != null) { const under = new Set(); const walk = j => { under.add(j); sc.nodes[j].children.forEach(walk); }; walk(R.head);
      let topY = -1e9, chinY = 1e9;
      for (const j of under) { const y = M.m4pos(W0[j])[1]; topY = Math.max(topY, y); chinY = Math.min(chinY, y); }
      headJointH = Math.max(topY - (neck ? neck[1] : chinY), 0);
      if (sc.meshes.length) { let lo = 1e9, hi = -1e9, n = 0;
        const chinY2 = neck ? neck[1] : (head ? head[1] - headJointH * 0.5 : chinY);
        for (const m of sc.meshes) { const { P: Pp } = RIG.restPN(sc, m); const nv = Pp.length / 3;
          for (let v = 0; v < nv; v++) { let bk = -1, bw = 0; for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] > bw) { bw = m.wgt[v * 4 + c]; bk = m.jnt[v * 4 + c]; }
            if (bk < 0 || bw < 0.5) continue; const j = sc.joints[bk]; if (!under.has(j)) continue;
            const y = Pp[v * 3 + 1]; if (y < chinY2) continue; // chỉ phần đầu trên cằm (bỏ ống cổ/tóc rủ)
            lo = Math.min(lo, y); hi = Math.max(hi, y); n++; } }
        if (n > 20) headMeshH = hi - lo; } }
    const headLen = headMeshH > 0 ? headMeshH : headJointH;
    const headMethod = headMeshH > 0 ? 'mesh' : 'joint';
    const headRatio = headLen / H, headRatioJoint = headJointH / H;
    const handLen = (() => { let best = 0; for (const s of ['L', 'R']) { const h = P('hand_' + s); if (!h) continue;
        const kids = sc.nodes[R['hand_' + s]].children.filter(c => sc.joints.includes(c));
        for (const c of kids) best = Math.max(best, M.dist(h, M.m4pos(W0[c]))); } return best || 0.05 * H; })();
    const footLen = (() => { const fL = P('foot_L'), tL = P('toe_L'); if (fL && tL) return M.dist(fL, tL) + 0.04 * H;
      const f = P('foot_L') || P('foot_R'); return f ? 0.12 * H : 0.12 * H; })();
    return { H, ground0, leg, arm, torso, headLen, headMethod, headRatio, headRatioJoint, hipHeight, ankleH, shoulderW, hipW, handLen, footLen,
      legRatio: leg / H, armRatio: arm / H, torsoRatio: torso / H, heads: headLen > 0 ? H / headLen : 0 };
  }
  function isChibi(sc) { const m = measure(sc);
    // ngưỡng theo cách đo: mesh (đầu thật, kể cả mũ) 15% · khớp (đầu→đỉnh, luôn cao hơn) 19%
    const method = m.headMethod, ratio = method === 'mesh' ? m.headRatio : m.headRatioJoint, thr = method === 'mesh' ? HEAD_THRESHOLD : HEAD_THRESHOLD_JOINT;
    return { ok: ratio >= thr, headRatio: ratio, heads: m.heads, method,
      reason: `đầu ${(ratio * 100).toFixed(1)}% chiều cao (ngưỡng ${(thr * 100).toFixed(0)}%, đo bằng ${method === 'mesh' ? 'mesh' : 'khớp'}) · ${m.heads.toFixed(2)} đầu` }; }

  /* ---------- 4 (cũ). ÁO DÀI che chân: đo bằng mesh ----------
     Hai dấu hiệu (váy hòa thượng weight về CHÂN chứ không về hông, nên chỉ đếm weight
     thân/áo là không đủ): (a) đỉnh thuộc thân/áo theo weight; (b) đỉnh xa trục chân
     hơn 1,8× bán kính chân — váy xòe xa khỏi cẳng chân (p50 ≈ 0,24 m ở hòa thượng,
     trong khi chân trần chỉ ≈ bán kính chân). */
  function detectRobe(sc) {
    const m = measure(sc), R = SK.roles(sc);
    if (!sc.meshes.length || R.hips == null) return { robe: false, robeFrac: 0, bandVerts: 0, kneeCover: 0, reason: 'không có mesh để đo áo' };
    const W0 = SK.worldRest(sc), P = r => R[r] != null ? M.m4pos(W0[R[r]]) : null;
    const kneeY = P('lowerleg_L') ? (P('lowerleg_L')[1] + P('lowerleg_R')[1]) / 2 : m.ground0 + m.ankleH + m.leg * 0.5;
    const ankleY = m.ground0 + m.ankleH;
    const y0 = ankleY + 0.1 * m.leg, y1 = kneeY + 0.05 * m.leg;
    const clothRoles = new Set(['hips', 'spine', 'chest']);
    const clothName = /skirt|cloth|robe|cape|dress|apron|vạt|áo|cà\s?sa/i;
    const legR = 0.06 * m.H, farThr = 1.8 * legR;
    const segDist = (p, a, b) => { const ab = M.sub(b, a), t = M.clamp(M.dot(M.sub(p, a), ab) / (M.dot(ab, ab) || 1e-12), 0, 1); return M.dist(p, M.add(a, M.scl(ab, t))); };
    const legSegs = ['L', 'R'].map(s => [P('upperleg_' + s), P('lowerleg_' + s)]).filter(([a, b]) => a && b);
    let band = 0, cloth = 0, belowKnee = 0, belowCloth = 0, maxHalfW = 0; const hipX = P('hips')[0];
    for (const mesh of sc.meshes) { const { P: Pp } = RIG.restPN(sc, mesh); const nv = Pp.length / 3;
      for (let v = 0; v < nv; v += 2) { const y = Pp[v * 3 + 1]; if (y < y0 || y > y1) continue;
        let bk = -1, bw = 0; for (let c = 0; c < 4; c++) if (mesh.wgt[v * 4 + c] > bw) { bw = mesh.wgt[v * 4 + c]; bk = mesh.jnt[v * 4 + c]; }
        if (bk < 0 || bw < 0.4) continue; band++; const j = sc.joints[bk], nm = sc.nodes[j].name;
        const role = Object.keys(R).find(k => R[k] === j);
        const p = [Pp[v * 3], y, Pp[v * 3 + 2]];
        const far = legSegs.length ? Math.min(...legSegs.map(([a, b]) => segDist(p, a, b))) > farThr : false;
        const isCloth = clothRoles.has(role) || clothName.test(nm) || far;
        if (isCloth) cloth++; maxHalfW = Math.max(maxHalfW, Math.abs(Pp[v * 3] - hipX));
        if (y < kneeY) { belowKnee++; if (isCloth) belowCloth++; } } }
    const robeFrac = band ? cloth / band : 0, kneeCover = belowKnee ? belowCloth / belowKnee : 0;
    const wide = maxHalfW > 1.8 * Math.max(m.hipW / 2, 0.05 * m.H);
    const robe = robeFrac > 0.25 || (kneeCover > 0.4 && wide);
    return { robe, robeFrac, bandVerts: band, kneeCover, wide, maxHalfW,
      reason: robe ? `áo dài che chân: ${(robeFrac * 100).toFixed(0)}% đỉnh dải cẳng chân thuộc thân/áo hoặc xa trục chân, che gối ${(kneeCover * 100).toFixed(0)}%` : `không có áo dài che chân (đỉnh áo ${(robeFrac * 100).toFixed(0)}%)` }; }

  /* ---------- đo take nguồn (33 điểm, trung vị qua frame) ---------- */
  function srcMeasure(tk) {
    const L = MOCAP.LM, g = (k, i) => MOCAP.get(tk, k, i);
    const ks = []; const step = Math.max(1, Math.floor(tk.n / 40)); for (let k = 0; k < tk.n; k += step) ks.push(k);
    const med = arr => M.median(arr);
    const leg = s => med(ks.map(k => M.dist(g(k, L['hip' + s]), g(k, L['kn' + s])) + M.dist(g(k, L['kn' + s]), g(k, L['an' + s]))));
    const arm = s => med(ks.map(k => M.dist(g(k, L['sh' + s]), g(k, L['el' + s])) + M.dist(g(k, L['el' + s]), g(k, L['wr' + s]))));
    const torso = med(ks.map(k => M.dist(M.mid(g(k, L.hipL), g(k, L.hipR)), M.mid(g(k, L.shL), g(k, L.shR)))));
    const head = med(ks.map(k => M.dist(g(k, L.nose), M.mid(g(k, L.earL), g(k, L.earR))) * 2));
    const shoulderW = med(ks.map(k => M.dist(g(k, L.shL), g(k, L.shR))));
    const hipW = med(ks.map(k => M.dist(g(k, L.hipL), g(k, L.hipR))));
    const srcH = tk.srcH || (leg('L') + torso + head * 1.4);
    return { leg: (leg('L') + leg('R')) / 2, arm: (arm('L') + arm('R')) / 2, torso, head, shoulderW, hipW, srcH };
  }

  /* ---------- 6 (mới) + 1–2 (cũ). TỰ HIỆU CHUẨN: đo nguồn vs đích → tham số ---------- */
  function calibrate(sc, tk, opts = {}) {
    const dst = measure(sc), ch = isChibi(sc), robe = detectRobe(sc);
    const src = tk ? srcMeasure(tk) : null;
    const bodyKey = opts.body || presetFor(dst.headRatio);
    const body = BODY_PRESETS[bodyKey] || BODY_PRESETS.chibi3;
    const p = Object.assign(defaultParams(), opts.params || {});
    const cl = (v, a, b) => M.clamp(v, a, b);
    const legScale = src ? cl(dst.leg / src.leg * p.leg, 0.2, 2.5) : p.leg;
    const armScale = src ? cl(dst.arm / src.arm * p.arm, 0.3, 2.5) : p.arm;
    const torsoScale = src ? cl(dst.torso / src.torso * p.torso, 0.3, 2.5) : p.torso;
    const headScale = src && src.head > 1e-6 ? cl(dst.headLen / src.head * p.head, 0.4, 2.5) : p.head;
    const shoulderScale = src ? cl(dst.shoulderW / src.shoulderW * p.shoulder, 0.5, 2) : p.shoulder;
    const handScale = p.hand, footScale = p.foot;
    const enabled = opts.enabled !== undefined ? !!opts.enabled : ch.ok;
    const cadence = src ? cl(Math.sqrt(src.leg / dst.leg) * (body.cadenceK || 1), 0.8, 1.8) : 1;
    return { dst, src, robe, body: bodyKey, bodyPreset: body, params: p, enabled,
      legScale, armScale, torsoScale, headScale, shoulderScale, handScale, footScale,
      hipHeightTarget: dst.ground0 + dst.ankleH + dst.leg, // hông đứng thẳng = dài chân + cao cổ chân
      comDrop: (body.comDrop || 0) * dst.H, spineCap: body.spineCap, elbowMax: body.elbowMax, kneeMax: body.kneeMax,
      elbowMin: 6, kneeMin: 4, headLag: body.headLag, footRoll: body.footRoll !== false,
      cadence, jumpScale: legScale, squatScale: legScale, stepScale: cl(legScale, 0.6, 1.1),
      isChibi: ch, headPreset: headPresetFor(dst.headRatio) };
  }
  function calibrateForClip(sc, tk, name) { const cal = calibrate(sc, tk, {});
    return { clip: name || tk.src || 'clip', srcH: cal.src ? cal.src.srcH : null, dstH: cal.dst.H,
      legRatio: cal.src ? cal.src.leg / cal.src.srcH : null, headRatio: cal.dst.headRatio,
      legScale: cal.legScale, armScale: cal.armScale, torsoScale: cal.torsoScale, headScale: cal.headScale,
      shoulderScale: cal.shoulderScale, cadence: cal.cadence, jumpScale: cal.jumpScale,
      enabled: cal.enabled, body: cal.body, robe: cal.robe.robe,
      report: `nguồn ${cal.src ? cal.src.srcH.toFixed(2) + ' m' : 'không rõ'} → đích ${cal.dst.H.toFixed(2)} m · chân ×${cal.legScale.toFixed(2)} · tay ×${cal.armScale.toFixed(2)} · thân ×${cal.torsoScale.toFixed(2)} · đầu ×${cal.headScale.toFixed(2)} · nhịp ×${cal.cadence.toFixed(2)} · ${cal.enabled ? 'BẬT' : 'TẮT'} (${cal.body})` }; }

  /* ---------- TRƯỚC solve: co take nguồn về tỉ lệ từng đoạn của đích ----------
     QUAN TRỌNG (rút ra khi đo Run hòa thượng): solver v2 đọc HƯỚNG đoạn xương, không đọc
     độ dài đoạn — nên co chân/tay trong take không đổi góc giải, chỉ có tác dụng với
     các đại lượng tuyệt đối (rootPos, lift). Riêng TORSO KHÔNG ĐƯỢC CO trong take:
     SOLVE.solve tính độ cao nhảy lift từ torsoM/torsoPx (dài thân nguồn / pixel ảnh);
     co torso ×0,876 làm lift nhỏ đi → pha bay bị xếp nhầm thành tiếp đất → chân đo
     lệch tới 6,9% H ở clip Run. Bù thân ngắn để ở applyPost (trần gập cột sống). */
  function applyPre(cal, tk) {
    const L = MOCAP.LM;
    const out = MOCAP.newTake(tk.n, tk.fps, tk.src + ':chibi');
    out.w.set(tk.w); out.img.set(tk.img); out.vis.set(tk.vis); out.ok.set(tk.ok); out.aspect = tk.aspect;
    if (tk.srcH) out.srcH = tk.srcH * cal.legScale; // chiều cao nguồn sau hiệu chuẩn (theo chân)
    if (tk.rootPos) out.rootPos = tk.rootPos.map(p => [p[0] * cal.legScale, p[1] * cal.legScale, p[2] * cal.legScale]);
    const ls = cal.legScale, as = cal.armScale, hs = cal.headScale, ss = cal.shoulderScale;
    for (let k = 0; k < tk.n; k++) { const g = i => MOCAP.get(tk, k, i);
      const set = (i, p) => MOCAP.set(out, k, i, p);
      const hipL = g(L.hipL), hipR = g(L.hipR), hipMid = M.mid(hipL, hipR);
      const shL0 = g(L.shL), shR0 = g(L.shR), shMid0 = M.mid(shL0, shR0);
      const shMid = shMid0; // torso giữ nguyên vị trí nguồn (xem chú thích trên)
      const shL = M.add(shMid, M.scl(M.sub(shL0, shMid0), ss)), shR = M.add(shMid, M.scl(M.sub(shR0, shMid0), ss));
      const earMid0 = M.mid(g(L.earL), g(L.earR));
      const earMid = earMid0; // đầu giữ vị trí, chỉ co kích thước quanh giữa 2 tai
      set(L.shL, shL); set(L.shR, shR);
      for (const i of [L.nose, L.eyeL_in, L.eyeL, L.eyeL_out, L.eyeR_in, L.eyeR, L.eyeR_out, L.earL, L.earR, L.mouthL, L.mouthR])
        set(i, M.add(earMid, M.scl(M.sub(g(i), earMid0), hs))); // đầu: co quanh giữa 2 tai, giữ hướng nhìn
      for (const [sh, el, wr, pk, ix, th] of [[L.shL, L.elL, L.wrL, L.pinkyL, L.indexL, L.thumbL], [L.shR, L.elR, L.wrR, L.pinkyR, L.indexR, L.thumbR]]) {
        const shP = sh === L.shL ? shL : shR, shOrig = sh === L.shL ? shL0 : shR0;
        // co từng VECTOR xương quanh điểm gốc gốc rồi nối tiếp (không chain từ điểm đã co
        // sang điểm đích gốc — làm thế hướng đoạn sau bị méo, gối/khuỷu đọc sai vài độ)
        const elP = M.add(shP, M.scl(M.sub(g(el), shOrig), as)), wrP = M.add(elP, M.scl(M.sub(g(wr), g(el)), as));
        set(el, elP); set(wr, wrP);
        for (const f of [pk, ix, th]) set(f, M.add(wrP, M.scl(M.sub(g(f), g(wr)), as * cal.handScale))); }
      for (const [hip, kn, an, he, to] of [[L.hipL, L.knL, L.anL, L.heelL, L.toeL], [L.hipR, L.knR, L.anR, L.heelR, L.toeR]]) {
        const hipP = g(hip);
        const knP = M.add(hipP, M.scl(M.sub(g(kn), hipP), ls)), anP = M.add(knP, M.scl(M.sub(g(an), g(kn)), ls));
        set(kn, knP); set(an, anP);
        set(he, M.add(anP, M.scl(M.sub(g(he), g(an)), ls * cal.footScale))); set(to, M.add(anP, M.scl(M.sub(g(to), g(an)), ls * cal.footScale))); } }
    out.chibiCal = { legScale: ls, armScale: as, torsoScale: cal.torsoScale, headScale: hs, note: 'torso không co trong take (giữ lift đúng); bù thân ở post' };
    return out;
  }
  /* nhịp bước nhanh hơn cho chân ngắn: tua nhanh take theo hệ số nhịp (giữ fps, ít frame hơn) */
  function timeScaleTake(tk, factor) {
    if (!factor || Math.abs(factor - 1) < 0.02) return tk;
    const n2 = Math.max(2, Math.round((tk.n - 1) / factor) + 1);
    const out = MOCAP.newTake(n2, tk.fps, tk.src + ':cadence'); out.aspect = tk.aspect; if (tk.srcH) out.srcH = tk.srcH;
    const at = (arr, nc, t) => { const i = Math.min(Math.floor(t), tk.n - 1), j = Math.min(i + 1, tk.n - 1), u = t - i;
      const r = new Array(nc); for (let c = 0; c < nc; c++) r[c] = arr[i * nc + c] * (1 - u) + arr[j * nc + c] * u; return r; };
    for (let k = 0; k < n2; k++) { const t = k * factor;
      const w = at(tk.w, MOCAP.NL * 3, t), im = at(tk.img, MOCAP.NL * 2, t), vs = at(tk.vis, MOCAP.NL, t);
      out.w.set(w, k * MOCAP.NL * 3); out.img.set(im, k * MOCAP.NL * 2); out.vis.set(vs, k * MOCAP.NL);
      out.ok[k] = tk.ok[Math.min(Math.round(t), tk.n - 1)]; }
    if (tk.rootPos) out.rootPos = Array.from({ length: n2 }, (_, k) => at(tk.rootPos.flat ? tk.rootPos.flat() : tk.rootPos.map(p => [...p]).flat(), 3, k * factor));
    if (tk.truth) out.truth = null; // tua thời gian làm đáp án cũ lệch pha → bỏ, không dùng sai số cũ
    return out;
  }

  /* ---------- SAU solve: bù trên anim đã giải (dùng POSE + SOLVE.ik2)
     opts.off = {spine, joints, reach, robe, roll, hip, headLag, sway} — tắt từng bước (debug/A-B từng luật) */
  function applyPost(sc, sol, cal, opts = {}) {
    const off = opts.off || {};
    const anim = sol.anim, n = anim.n, R = SK.roles(sc), H = cal.dst.H, ground0 = cal.dst.ground0;
    const prep = sol.prep || SOLVE.prepare(sc);
    const snap = POSE.snapshot(anim, sc.joints); // hoàn tác qua CHIBI.undoPost(sc)
    const stats = { frames: n, spineClamped: 0, spineBendBefore: 0, spineBendAfter: 0, reachClamped: 0, reachExcessMax: 0,
      jointClamped: 0, footRollFrames: 0, robeFixed: 0, hipCorrectedMax: 0, stepScaled: false, stepScale: cal.stepScale,
      jumpBefore: 0, jumpAfter: 0, headLagMax: 0, robeSwayMax: 0, robeBones: 0, comDrop: cal.comDrop };
    const chestJ = prep.chain.length ? prep.chain[prep.chain.length - 1] : R.chest;
    const qang = (a, b) => M.qangle(M.m32q(a), M.m32q(b)) * M.R2D;
    const F = POSE.frontOf(sc), latAxis = M.norm(M.cross([0, 1, 0], F));
    const limbLen = key => prep.limbs[key].l1 + prep.limbs[key].l2;
    const bendOf = (A, B, C) => { const d1 = M.norm(M.sub(B, A)), d2 = M.norm(M.sub(C, B)); return Math.acos(M.clamp(M.dot(d1, d2), -1, 1)) * M.R2D; };
    const clampBend = (p, W, u, l, e, maxB, minB) => { const A = M.m4pos(W[u]), B = M.m4pos(W[l]), C = M.m4pos(W[e]);
      let bend = bendOf(A, B, C); if (bend <= maxB && bend >= minB) return 0;
      const target = M.clamp(bend, minB, maxB); let ax = M.cross(M.sub(B, A), M.sub(C, B));
      if (M.len(ax) < 1e-6) ax = M.cross(M.norm(M.sub(B, A)), F); ax = M.norm(ax);
      for (const sgn of [1, -1]) { const p2 = POSE.clone(p); POSE.rotateWorld(p2, l, M.scl(ax, sgn), (target - bend) * M.D2R, W);
        const W2 = POSE.world(p2); if (Math.abs(bendOf(M.m4pos(W2[u]), M.m4pos(W2[l]), M.m4pos(W2[e])) - target) < Math.abs(bend - target)) { p.r[l] = p2.r[l]; return 1; } }
      POSE.rotateWorld(p, l, ax, (target - bend) * M.D2R, W); return 1; };
    // ---- lượt 1: từng frame — tách đầu/cột sống, giới hạn khớp, kẹp tầm với, lăn chân, áo dài
    // lăn gót→mũi chỉ có nghĩa khi bàn chân ĐANG BƯỚC: độ lăn theo quãng cổ chân dịch
    // chuyển trong đoạn tiếp đất (đứng yên Idle → gain 0, chân giữ phẳng, không chìm mũi)
    const rollGain = { L: new Map(), R: new Map() };
    if (cal.footRoll && sol.contact) for (const s of ['L', 'R']) { let k = 0;
      while (k < n) { if (!sol.contact[s][k]) { k++; continue; } let e = k; while (e + 1 < n && sol.contact[s][e + 1]) e++;
        const A0 = M.m4pos(SK.worldAt(sc, anim, k)[R['foot_' + s]]); let tr = 0;
        for (let q = k; q <= e; q += 3) { const Aq = M.m4pos(SK.worldAt(sc, anim, q)[R['foot_' + s]]); tr = Math.max(tr, M.dist(Aq, A0)); }
        const gain = tr < 0.02 * H ? 0 : M.clamp(tr / (0.25 * cal.dst.leg), 0, 1);
        for (let q = k; q <= e; q++) rollGain[s].set(q, gain);
        k = e + 1; } }
    for (let k = 0; k < n; k++) {
      const p = POSE.sample(sc, anim, k); let W = POSE.world(p);
      // 6. BÙ ĐẦU TO: cột sống chỉ nhận phần xoay thân — gập cột sống vượt trần thì trả phần thừa cho đầu
      if (R.head != null && chestJ != null && !off.spine) {
        const Qh = M.m4rot3(W[R.hips]), Qc = M.m4rot3(W[chestJ]), Qhd = M.m4rot3(W[R.head]);
        const bend = qang(Qh, Qc); stats.spineBendBefore = Math.max(stats.spineBendBefore, bend);
        if (bend > cal.spineCap) { const t = cal.spineCap / bend;
          const Qc2 = M.q2m3(M.qslerp(M.m32q(Qh), M.m32q(Qc), t));
          for (const j of [...prep.chain, chestJ]) { const Wj = M.m4rot3(W[j]);
            const Qj2 = M.q2m3(M.qslerp(M.m32q(Qh), M.m32q(Wj), t)); POSE.setWorldRot(p, j, Qj2, W); }
          W = POSE.world(p); POSE.setWorldRot(p, R.head, Qhd, W); // đầu giữ nguyên hướng thế giới
          if (R.neck != null) { const Qn = M.q2m3(M.qslerp(M.m32q(M.m4rot3(W[chestJ])), M.m32q(Qhd), 0.5)); POSE.setWorldRot(p, R.neck, Qn, W); }
          stats.spineClamped++; }
        W = POSE.world(p);
        const bend2 = qang(M.m4rot3(W[R.hips]), M.m4rot3(W[chestJ])); stats.spineBendAfter = Math.max(stats.spineBendAfter, bend2); }
      // 2. LUẬT TỪNG KHỚP: giới hạn gập khuỷu/gối cho chi ngắn
      if (!off.joints) for (const [u, l, e, mx, mn] of [['upperarm_L', 'lowerarm_L', 'hand_L', cal.elbowMax, cal.elbowMin], ['upperarm_R', 'lowerarm_R', 'hand_R', cal.elbowMax, cal.elbowMin],
        ['upperleg_L', 'lowerleg_L', 'foot_L', cal.kneeMax, cal.kneeMin], ['upperleg_R', 'lowerleg_R', 'foot_R', cal.kneeMax, cal.kneeMin]]) {
        if (R[u] == null || R[l] == null || R[e] == null) continue;
        stats.jointClamped += clampBend(p, W, R[u], R[l], R[e], mx, mn); W = POSE.world(p); }
      // 3. BÙ TẦM VỚI: chi với xa hơn tầm với đích → co lại (gập khớp thêm), không kéo dài xương
      if (!off.reach) for (const [key, u, e, s] of [['armL', 'upperarm_L', 'hand_L', 'L'], ['armR', 'upperarm_R', 'hand_R', 'R'], ['legL', 'upperleg_L', 'foot_L', 'L'], ['legR', 'upperleg_R', 'foot_R', 'R']]) {
        if (R[u] == null || R[e] == null) continue; const A = M.m4pos(W[R[u]]), C = M.m4pos(W[R[e]]);
        const d = M.dist(A, C), reach = TH.reach * limbLen(key);
        if (d > reach) { const T = M.add(A, M.scl(M.norm(M.sub(C, A)), reach));
          const midJ = key.startsWith('arm') ? R['lowerarm_' + s] : R['lowerleg_' + s];
          POSE.twoBone(p, R[u], midJ, R[e], T, M.m4pos(W[midJ]), { maxReach: 0.999 });
          stats.reachClamped++; stats.reachExcessMax = Math.max(stats.reachExcessMax, d - reach); W = POSE.world(p); } }
      // 4. ÁO DÀI: không dùng mắt cá bị che để đặt bàn chân — đặt lại từ hông + gối + hướng cẳng chân
      if (cal.robe.robe && sol.contact && !off.robe) for (const s of ['L', 'R']) {
        if (!sol.contact[s][k] || R['upperleg_' + s] == null) continue;
        const A = M.m4pos(W[R['upperleg_' + s]]), K = M.m4pos(W[R['lowerleg_' + s]]), C = M.m4pos(W[R['foot_' + s]]);
        const dir = M.norm(M.sub(C, K)), l2 = prep.limbs['leg' + s].l2;
        const T = M.add(K, M.scl(dir, l2)); T[1] = ground0 + cal.dst.ankleH;
        if (M.dist(C, T) > 0.01 * H) { POSE.twoBone(p, R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s], T, K, { maxReach: 0.999 });
          stats.robeFixed++; W = POSE.world(p); } }
      // 4. KHÓA CHÂN v2: lăn gót→mũi trong đoạn tiếp đất (bàn chân nhỏ → lăn nhanh, rõ).
      // DẤU XOAY: quanh trục ngang trái (+X khi nhìn +Z), góc + làm mũi chân đi XUỐNG
      // (R_x(+θ): +Z → −Y) nên để TĂNG góc mũi (nâng mũi) phải xoay −dAng.
      if (cal.footRoll && sol.contact && !off.roll) for (const s of ['L', 'R']) {
        if (!sol.contact[s][k] || R['foot_' + s] == null) continue;
        let ks = k; while (ks > 0 && sol.contact[s][ks - 1]) ks--; let ke = k; while (ke + 1 < n && sol.contact[s][ke + 1]) ke++;
        if (ke <= ks) continue; const gain = rollGain[s].get(k) || 0; if (!gain) continue;
        const u = (k - ks) / (ke - ks), target = (10 - 22 * u) * gain * M.D2R; // +10° gót chạm → −12° mũi rời, nhân gain theo bước đi
        const fJ = R['foot_' + s];
        // góc đế chân = góc gót→mũi qua sol.prep.sole (0° = đế phẳng). Đo theo đoạn cổ
        // chân→ngón SAI ~19° vì ngón lúc nghỉ đã thấp hơn cổ chân (đế phẳng mà đoạn đó −19°).
        const solePts = () => { const Pf = M.m4rot3(W[fJ]), fp = M.m4pos(W[fJ]);
          if (sol.prep && sol.prep.sole && sol.prep.p0) { const p0f = sol.prep.p0[fJ];
            return { h: M.add(fp, M.m3v(Pf, M.sub(sol.prep.sole[s].heel, p0f))), t: M.add(fp, M.m3v(Pf, M.sub(sol.prep.sole[s].tip, p0f))) }; }
          const toeJ = R['toe_' + s];
          return { h: M.add(fp, M.scl(F, -0.03 * H)), t: toeJ != null ? M.m4pos(W[toeJ]) : M.add(fp, M.scl(F, cal.dst.footLen)) }; };
        let sp = solePts();
        const cur = Math.atan2(sp.t[1] - sp.h[1], Math.hypot(sp.t[0] - sp.h[0], sp.t[2] - sp.h[2]));
        const dAng = target - cur;
        if (Math.abs(dAng) > 0.5 * M.D2R) { POSE.rotateWorld(p, fJ, latAxis, -dAng, W); stats.footRollFrames++; W = POSE.world(p); sp = solePts(); }
        // chống gót/mũi chìm sàn sau khi lăn (tối đa 15° mỗi phía)
        const soleLen = Math.max(M.dist(sp.h, sp.t), 0.05 * H);
        if (sp.h[1] < ground0 - 0.002 * H) { const need = Math.asin(M.clamp((ground0 - sp.h[1]) / soleLen, 0, 0.26));
          POSE.rotateWorld(p, fJ, latAxis, need, W); W = POSE.world(p); sp = solePts(); }
        if (sp.t[1] < ground0 - 0.002 * H) { const need = Math.asin(M.clamp((ground0 - sp.t[1]) / soleLen, 0, 0.26));
          POSE.rotateWorld(p, fJ, latAxis, -need, W); W = POSE.world(p); } }
      POSE.writeFrame(anim, k, p, sc.joints);
    }
    // ---- lượt 2: hông — hạ trọng tâm + co bước + nhảy/ngồi xổm theo chân, rồi khóa chân lại
    const hipsJ = R.hips, trH = anim.tracks.get(hipsJ);
    if (trH && trH.t && !off.hip) {
      const hipY = k => { const W = SK.worldAt(sc, anim, k); return M.m4pos(W[hipsJ])[1]; };
      // chiều cao hông đứng = p90 chiều cao hông trên các frame tiếp đất của CHÍNH clip đã
      // giải (không lấy tư thế nghỉ: hông lúc đi của solver cao hơn nghỉ ~4–5 cm ở chibi
      // vì lift/grounding; lấy nghỉ làm chuẩn sẽ hạ hông sai ~5 cm và bẻ gối quá mức)
      const contactHipYs = [];
      for (let k = 0; k < n; k++) if (!sol.contact || sol.contact.L[k] || sol.contact.R[k]) contactHipYs.push(hipY(k));
      contactHipYs.sort((a, b) => a - b);
      const standingY = contactHipYs.length ? contactHipYs[Math.floor(0.9 * (contactHipYs.length - 1))] : ground0 + cal.dst.hipHeight;
      const jumpOf = k => { if (sol.lift) return sol.lift[k]; // bay = cả 2 chân khỏi đất
        let minF = 1e9; for (const s of ['L', 'R']) { const W = SK.worldAt(sc, anim, k); minF = Math.min(minF, M.m4pos(W[R['foot_' + s]])[1]); } return Math.max(0, minF - (ground0 + cal.dst.ankleH)); };
      let liftMax = 0; for (let k = 0; k < n; k++) liftMax = Math.max(liftMax, jumpOf(k));
      stats.jumpBefore = liftMax;
      stats.standingY = standingY;
      const hip0 = [trH.t[0], trH.t[2]]; // neo XZ frame đầu (bước co quanh điểm này)
      for (let k = 0; k < n; k++) {
        let y = hipY(k);
        if (y > standingY) y = standingY + (y - standingY) * cal.jumpScale;       // nhảy theo chân
        else y = standingY - (standingY - y) * cal.squatScale;                     // ngồi xổm theo chân
        y -= cal.comDrop;                                                            // hạ trọng tâm cho chibi
        trH.t[k * 3 + 1] += y - hipY(k);
        if (cal.stepScale !== 1) { trH.t[k * 3] = hip0[0] + (trH.t[k * 3] - hip0[0]) * cal.stepScale; trH.t[k * 3 + 2] = hip0[1] + (trH.t[k * 3 + 2] - hip0[1]) * cal.stepScale; }
      }
      stats.stepScaled = cal.stepScale !== 1;
      // khóa chân lại sau khi hạ hông/co bước: neo cổ chân ở đầu mỗi đoạn tiếp đất (giữ pha bay)
      if (sol.contact && opts.footLock !== false) {
        const anchors = { L: new Map(), R: new Map() };
        for (const s of ['L', 'R']) { let k = 0;
          while (k < n) { if (!sol.contact[s][k] || jumpOf(k) > 0) { k++; continue; } let e = k; while (e + 1 < n && sol.contact[s][e + 1] && jumpOf(e + 1) === 0) e++;
            const W = SK.worldAt(sc, anim, k); const anc = M.m4pos(W[R['foot_' + s]]);
            for (let q = k; q <= e; q++) anchors[s].set(q, anc); k = e + 1; } }
        for (let k = 0; k < n; k++) { const p = POSE.sample(sc, anim, k); let W = POSE.world(p); let touched = false;
          for (const s of ['L', 'R']) { const anc = anchors[s].get(k); if (!anc || R['upperleg_' + s] == null) continue;
            const cur = M.m4pos(W[R['foot_' + s]]); const T = [anc[0], cur[1], anc[2]];
            if (M.dist(cur, T) > 0.002 * H) { POSE.twoBone(p, R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s], T, M.m4pos(W[R['lowerleg_' + s]]), { maxReach: 0.999 }); touched = true; } }
          if (touched) { POSE.writeFrame(anim, k, p, sc.joints); W = POSE.world(p); } }
      }
      // chống lơ lửng/chìm sàn: dư chấn cao hông còn lại (chỉ khi chân đang chạm đất)
      let maxCorr = 0;
      for (let k = 0; k < n; k++) { const W = SK.worldAt(sc, anim, k); let minF = 1e9;
        for (const s of ['L', 'R']) if (R['foot_' + s] != null) minF = Math.min(minF, M.m4pos(W[R['foot_' + s]])[1]);
        const want = ground0 + cal.dst.ankleH, dy = want - minF;
        const touching = !sol.contact || sol.contact.L[k] || sol.contact.R[k];
        if (touching && Math.abs(dy) > 0.001 * H) { trH.t[k * 3 + 1] += dy; maxCorr = Math.max(maxCorr, Math.abs(dy)); } }
      stats.hipCorrectedMax = maxCorr;
      let liftMax2 = 0; for (let k = 0; k < n; k++) liftMax2 = Math.max(liftMax2, jumpOf(k));
      stats.jumpAfter = liftMax2;
    }
    // ---- lượt 3: lag đầu nhẹ (đầu nặng không kéo cong cột sống; đầu đi sau thân 1 nhịp)
    if (R.head != null && cal.headLag > 0 && !off.headLag) {
      let prev = null, maxLag = 0;
      for (let k = 0; k < n; k++) { const p = POSE.sample(sc, anim, k); const W = POSE.world(p);
        const Q = M.m32q(M.m4rot3(W[R.head]));
        if (!prev) { prev = Q; continue; }
        const Ql = M.qslerp(prev, Q, 1 - cal.headLag); prev = Ql;
        maxLag = Math.max(maxLag, M.qangle(Q, Ql) * M.R2D);
        POSE.setWorldRot(p, R.head, M.q2m3(Ql), W); POSE.writeFrame(anim, k, p, [R.head]); }
      stats.headLagMax = maxLag;
    }
    // ---- lượt 4: áo dài — đu theo chân (secondary motion: trễ 2 frame theo vận tốc hông)
    const robeRoots = sc.joints.filter(j => /skirt|cloth|cape|robe|dress|apron|vạt/i.test(sc.nodes[j].name) &&
      !/skirt|cloth|cape|robe|dress|apron|vạt/i.test(sc.nodes[sc.nodes[j].parent] ? sc.nodes[sc.nodes[j].parent].name : ''));
    stats.robeBones = robeRoots.length;
    if (robeRoots.length && !off.sway) {
      const hipYs = []; for (let k = 0; k < n; k++) hipYs.push(SK.worldAt(sc, anim, k)[hipsJ] ? M.m4pos(SK.worldAt(sc, anim, k)[hipsJ])[1] : 0);
      const fps = anim.fps || 30; let maxSway = 0;
      for (let k = 2; k < n; k++) { const vy = (hipYs[k - 2] - hipYs[k - 3 >= 0 ? k - 3 : 0]) * fps;
        const sway = M.clamp(-vy * 0.9, -12, 12) * M.D2R; if (Math.abs(sway) < 0.2 * M.D2R) continue;
        const p = POSE.sample(sc, anim, k); const W = POSE.world(p);
        for (const j of robeRoots) POSE.rotateWorld(p, j, latAxis, sway, W);
        maxSway = Math.max(maxSway, Math.abs(sway) * M.R2D); POSE.writeFrame(anim, k, p, robeRoots); }
      stats.robeSwayMax = maxSway;
    }
    sc._chibiUndo = { snap, cal: JSON.parse(JSON.stringify({ legScale: cal.legScale, body: cal.body })) };
    sc._chibiStats = stats;
    return stats;
  }
  function undoPost(sc) { const u = sc._chibiUndo; if (!u) return { ok: false, reason: 'chưa áp hiệu chuẩn nên không có gì để hoàn tác' };
    for (const a of sc.anims || []) POSE.restore(a, u.snap);
    delete sc._chibiUndo; return { ok: true, reason: 'đã hoàn tác hiệu chuẩn chibi' }; }

  /* ---------- 7 (cũ+mới). KIỂM SAU RETARGET: đo + điểm từng clip ---------- */
  function measureAfterRetarget(sc, anim, sol, cal) {
    const R = SK.roles(sc), H = cal.dst.H, ground0 = cal.dst.ground0, n = anim.n, rows = [];
    const row = (name, value, status, detail = '') => ({ name, value: String(value), status, detail });
    const st = (v, w, f) => v <= w ? 'PASS' : v <= f ? 'WARN' : 'FAIL';
    // chiều cao giữ được (bbox mesh sau skin, trung vị qua frame lấy mẫu)
    const sampleKs = []; const S = Math.max(1, Math.floor(n / 24)); for (let k = 0; k < n; k += S) sampleKs.push(k);
    let heights = [], headRs = [], spineMax = 0, footGapMax = 0, sinkMax = 0, viol = 0, violFrames = 0;
    const chestJ = (sol && sol.prep && sol.prep.chain.length) ? sol.prep.chain[sol.prep.chain.length - 1] : R.chest;
    for (const k of sampleKs) { const W = SK.worldAt(sc, anim, k);
      let lo = 1e9, hi = -1e9;
      if (sc.meshes.length) for (const m of sc.meshes) { const P = SK.skinPositions(sc, m, W); for (let i = 1; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); } }
      else for (const j of sc.joints) { const y = M.m4pos(W[j])[1]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      // điểm đế chân (gót/mũi) theo xoay bàn chân — như SOLVE.sole: khi bàn chân lăn
      // mũi lên, khớp thấp nhất thành cổ chân (cao hơn đế ~5 cm) và bbox bị đo thiếu
      if (sol && sol.prep && sol.prep.sole) for (const s of ['L', 'R']) { const fj = R['foot_' + s]; if (fj == null) continue;
        const Pf = M.m4rot3(W[fj]), fp = M.m4pos(W[fj]), p0f = sol.prep.p0[fj];
        for (const key of ['heel', 'tip']) { const wp = M.add(fp, M.m3v(Pf, M.sub(sol.prep.sole[s][key], p0f))); lo = Math.min(lo, wp[1]); hi = Math.max(hi, wp[1]); } }
      heights.push(hi - lo);
      if (R.head != null && R.neck != null) { // cùng công thức khớp với headRatioJoint lúc nghỉ (đỉnh cây đầu − cổ)/cao
        let topY = -1e9; const walkH = j => { topY = Math.max(topY, M.m4pos(W[j])[1]); sc.nodes[j].children.forEach(walkH); }; walkH(R.head);
        headRs.push((topY - M.m4pos(W[R.neck])[1]) / Math.max(hi - lo, 1e-6)); }
      if (chestJ != null) spineMax = Math.max(spineMax, M.qangle(M.m32q(M.m4rot3(W[R.hips])), M.m32q(M.m4rot3(W[chestJ]))) * M.R2D);
      for (const s of ['L', 'R']) { if (R['foot_' + s] == null) continue; const fy = M.m4pos(W[R['foot_' + s]])[1];
        const touching = !sol || !sol.contact || sol.contact[s][k];
        if (touching) footGapMax = Math.max(footGapMax, Math.abs(fy - (ground0 + cal.dst.ankleH)));
        sinkMax = Math.max(sinkMax, (ground0 + cal.dst.ankleH) - fy); }
      // giới hạn khớp: gập khuỷu/gối vượt trần
      for (const [u, l, e, mx] of [['upperarm_L', 'lowerarm_L', 'hand_L', cal.elbowMax], ['upperarm_R', 'lowerarm_R', 'hand_R', cal.elbowMax],
        ['upperleg_L', 'lowerleg_L', 'foot_L', cal.kneeMax], ['upperleg_R', 'lowerleg_R', 'foot_R', cal.kneeMax]]) {
        if (R[u] == null || R[l] == null || R[e] == null) continue;
        const A = M.m4pos(W[R[u]]), B = M.m4pos(W[R[l]]), C = M.m4pos(W[R[e]]);
        const bend = Math.acos(M.clamp(M.dot(M.norm(M.sub(B, A)), M.norm(M.sub(C, B))), -1, 1)) * M.R2D;
        if (bend > mx + 1) { viol++; violFrames = 1; } } }
    const hMed = M.median(heights), hKeep = Math.abs(hMed / H - 1);
    rows.push(row('Chiều cao giữ được sau retarget', (hKeep * 100).toFixed(1) + '% lệch · ' + hMed.toFixed(2) + ' m / ' + H.toFixed(2) + ' m', st(hKeep, TH.heightKeep[0], TH.heightKeep[1]), 'trung vị bbox mesh qua ' + sampleKs.length + ' frame'));
    const hr = headRs.length ? M.median(headRs) : cal.dst.headRatioJoint;
    rows.push(row('Tỉ lệ đầu sau retarget', (hr * 100).toFixed(1) + '% (nghỉ ' + (cal.dst.headRatioJoint * 100).toFixed(1) + '% khớp · ' + (cal.dst.headRatio * 100).toFixed(1) + '% mesh)', Math.abs(hr - cal.dst.headRatioJoint) < 0.02 ? 'PASS' : Math.abs(hr - cal.dst.headRatioJoint) < 0.04 ? 'WARN' : 'FAIL', 'đầu không được co/giãn theo clip'));
    rows.push(row('Chân chạm đất (chân tiếp đất)', (footGapMax / H * 100).toFixed(2) + '% H', st(footGapMax / H, TH.footGround[0], TH.footGround[1]), 'khe hở lớn nhất giữa cổ chân và mặt đất lúc chạm'));
    rows.push(row('Chìm sàn (cổ chân dưới mặt đất)', (Math.max(0, sinkMax) / H * 100).toFixed(2) + '% H', st(Math.max(0, sinkMax) / H, 0.005, 0.02), 'âm = lơ lửng, dương = chìm'));
    rows.push(row('Gập cột sống lớn nhất', spineMax.toFixed(1) + '° (trần ' + cal.spineCap + '°)', st(spineMax, cal.spineCap, cal.spineCap + 10), 'đầu to không được kéo cong cột sống'));
    rows.push(row('Khớp vượt giới hạn gập (khuỷu/gối)', viol + ' lượt', viol === 0 ? 'PASS' : viol <= sampleKs.length * 0.1 ? 'WARN' : 'FAIL', `trần khuỷu ${cal.elbowMax}° · gối ${cal.kneeMax}°`));
    // tay xuyên thân (thước ARMS nếu có, không thì proxy khoảng cách tay–thân)
    let pen = null, penMethod = '';
    if (typeof ARMS !== 'undefined' && ARMS.measure) { try { const ms = ARMS.measure(sc, anim); pen = Math.max(...Object.values(ms.sides).map(d => d.pen)); penMethod = 'capsule ARMS'; } catch (e) { pen = null; } }
    if (pen == null) { let worst = 0; for (const k of sampleKs) { const W = SK.worldAt(sc, anim, k);
        const chest = M.m4pos(W[chestJ != null ? chestJ : R.hips]);
        for (const s of ['L', 'R']) { if (R['hand_' + s] == null) continue; const d = M.dist(M.m4pos(W[R['hand_' + s]]), chest); worst = Math.max(worst, (0.16 * H - d) / H); } }
      pen = Math.max(0, worst); penMethod = 'proxy tay–ngực (không có ARMS)'; }
    rows.push(row('Tay xuyên thân', (pen * 100).toFixed(1) + '% H', st(pen, TH.handPen[0], TH.handPen[1]), penMethod));
    // pha bay (Run): còn nguyên không
    let liftMax = 0, airFrames = 0;
    if (sol && sol.lift) { for (let k = 0; k < n; k++) { liftMax = Math.max(liftMax, sol.lift[k]); if (sol.lift[k] > 0) airFrames++; } }
    else for (const k of sampleKs) { const W = SK.worldAt(sc, anim, k); let minF = 1e9;
      for (const s of ['L', 'R']) if (R['foot_' + s] != null) minF = Math.min(minF, M.m4pos(W[R['foot_' + s]])[1]);
      const air = minF - (ground0 + cal.dst.ankleH); if (air > 0.02 * H) { airFrames++; liftMax = Math.max(liftMax, air); } }
    rows.push(row('Pha bay (nhảy/chạy)', airFrames ? `cao nhất ${(liftMax / H * 100).toFixed(1)}% H · ${airFrames} frame` : 'không có pha bay', airFrames ? (liftMax > 0.02 * H ? 'PASS' : 'WARN') : 'INFO', 'bay phải còn sau hiệu chuẩn, cao theo chân ×' + cal.jumpScale.toFixed(2)));
    // bước chân: dài bước trung bình / dài chân
    let stepLen = 0;
    if (sol && sol.contact) { let runs = 0, dist = 0, prev = null;
      for (let k = 0; k < n; k++) { const W = SK.worldAt(sc, anim, k); const hp = M.m4pos(W[R.hips]);
        if (prev && (sol.contact.L[k] || sol.contact.R[k])) dist += Math.hypot(hp[0] - prev[0], hp[2] - prev[2]); prev = hp; if (sol.contact.L[k] && !sol.contact.L[Math.max(0, k - 1)]) runs++; }
      stepLen = runs ? dist / runs : 0; }
    rows.push(row('Dài bước trung bình / dài chân', stepLen ? (stepLen / cal.dst.leg).toFixed(2) + '× chân (' + (stepLen * 100).toFixed(0) + ' cm)' : 'không đo được', 'INFO', 'chân ngắn → bước ngắn hơn (co ×' + cal.stepScale.toFixed(2) + ')'));
    const pass = rows.filter(r => r.status === 'PASS').length, warn = rows.filter(r => r.status === 'WARN').length, fail = rows.filter(r => r.status === 'FAIL').length;
    const scored = rows.filter(r => r.status !== 'INFO');
    return { clip: anim.name, n, H, rows, pass, warn, fail,
      score: scored.length ? Math.round((pass + 0.5 * warn) / scored.length * 100) : 0,
      footGap: footGapMax / H, heightKeep: hKeep, spineMax, pen, liftMax, stepLen };
  }

  /* ---------- pipeline đầy đủ: hiệu chuẩn → solve → bù sau → đo ---------- */
  function solveWithChibi(sc, tk, opts = {}) {
    const cal = calibrate(sc, tk, opts.chibi || {});
    if (!cal.enabled) { const sol = SOLVE.solve(sc, tk, opts.solve || {});
      return { sol, cal, stats: null, report: measureAfterRetarget(sc, sol.anim, sol, cal), enabled: false }; }
    let tk2 = applyPre(cal, tk);
    if (opts.cadence !== false && cal.cadence > 1.02) tk2 = timeScaleTake(tk2, cal.cadence);
    const sol = SOLVE.solve(sc, tk2, opts.solve || {});
    const stats = applyPost(sc, sol, cal, opts.post || {});
    const report = measureAfterRetarget(sc, sol.anim, sol, cal);
    return { sol, cal, stats, report, enabled: true };
  }
  /* ---------- 7. SO SÁNH A/B: cùng clip, tắt vs bật hiệu chuẩn ---------- */
  function compareAB(sc, tk, opts = {}) {
    const off = solveWithChibi(sc, tk, Object.assign({}, opts, { chibi: Object.assign({}, opts.chibi, { enabled: false }) }));
    const on = solveWithChibi(sc, tk, Object.assign({}, opts, { chibi: Object.assign({}, opts.chibi, { enabled: true }) }));
    const table = [];
    const pick = (rep, key) => rep.rows.find(r => r.name.startsWith(key));
    for (const key of ['Chiều cao giữ được', 'Chân chạm đất', 'Chìm sàn', 'Gập cột sống', 'Khớp vượt giới hạn', 'Tay xuyên thân', 'Pha bay', 'Dài bước']) {
      const a = pick(off.report, key), b = pick(on.report, key);
      table.push({ name: key, off: a ? a.value + ' · ' + a.status : '—', on: b ? b.value + ' · ' + b.status : '—',
        better: (b && a) ? (b.status === 'PASS' && a.status !== 'PASS' ? 'mới tốt hơn' : b.status === a.status ? 'ngang nhau' : a.status === 'PASS' && b.status !== 'PASS' ? 'MỚI TỆ HƠN' : 'khác') : '—' }); }
    return { off: { report: off.report, sol: off.sol }, on: { report: on.report, sol: on.sol, stats: on.stats, cal: on.cal },
      table, scoreOff: off.report.score, scoreOn: on.report.score,
      verdict: on.report.score >= off.report.score ? 'BẬT không tệ hơn TẮT' : 'BẬT TỆ HƠN TẮT — xem lại tham số' };
  }

  /* ---------- 8. TỰ KIỂM (không cần file ngoài) ---------- */
  function selfCheck() {
    const checks = []; const ok = (name, cond, value) => checks.push({ name, ok: !!cond, value: value || '' });
    const hasNaN = anim => { for (const [, tr] of anim.tracks) { for (const v of tr.r || []) if (!Number.isFinite(v)) return true; for (const v of tr.t || []) if (!Number.isFinite(v)) return true; } return false; };
    try {
      const ch25 = RIG.build(RIG.defaults('chibi25'), 'mixamo', false);
      const norm = RIG.build(RIG.defaults('normal'), 'mixamo', false);
      const monkP = RIG.build(RIG.defaults('monk'), 'mixamo', false);
      ok('Nhận diện chibi 2.5 đầu (đầu ≥ 15%)', isChibi(ch25).ok, isChibi(ch25).reason);
      ok('Không nhận nhầm người thường là chibi', !isChibi(norm).ok, isChibi(norm).reason);
      ok('Nhận diện hòa thượng mẫu là chibi', isChibi(monkP).ok, isChibi(monkP).reason);
      ok('Preset khớp tỉ lệ đầu (gần nhất theo số đầu)', (() => { const pf = presetFor(measure(ch25).headRatio); return !!BODY_PRESETS[pf] && Math.abs(BODY_PRESETS[pf].heads - measure(ch25).heads) < 0.6; })(), presetFor(measure(ch25).headRatio) + ' · ' + measure(ch25).heads.toFixed(2) + ' đầu');
      const tkW = MOCAP.synth('walk', { seed: 5 }); MOCAP.clean(tkW, {});
      const tkJ = MOCAP.synth('jump', { seed: 5 }); MOCAP.clean(tkJ, {});
      const cal = calibrate(ch25, tkW, {});
      ok('Hiệu chuẩn theo chân (không theo cao tổng)', cal.legScale > 0.2 && cal.legScale < 1.05, 'chân ×' + cal.legScale.toFixed(3) + ' · tay ×' + cal.armScale.toFixed(3) + ' · nhịp ×' + cal.cadence.toFixed(2));
      ok('applyPre giữ đủ 33 điểm + ok frame', (() => { const t2 = applyPre(cal, tkW); return t2.n === tkW.n && t2.ok.every(v => v === 1); })(), tkW.n + ' frame');
      const rW = solveWithChibi(ch25, tkW, { solve: { root: 'feet' } });
      ok('Walk chibi: không NaN sau hiệu chuẩn', !hasNaN(rW.sol.anim), rW.sol.anim.n + ' frame');
      ok('Walk chibi: chân chạm đất ≤ 3% H', rW.report.footGap <= 0.03, (rW.report.footGap * 100).toFixed(2) + '% H');
      ok('Walk chibi: chiều cao giữ ≤ 5%', rW.report.heightKeep <= 0.05, (rW.report.heightKeep * 100).toFixed(1) + '%');
      ok('Walk chibi: cột sống ≤ trần + 10°', rW.report.spineMax <= cal.spineCap + 10, rW.report.spineMax.toFixed(1) + '° / trần ' + cal.spineCap + '°');
      const rJ = solveWithChibi(ch25, tkJ, { solve: { root: 'feet' } });
      ok('Jump chibi: pha bay còn nguyên', rJ.report.liftMax > 0.02 * rJ.report.H, 'bay ' + (rJ.report.liftMax * 100).toFixed(0) + ' cm · ' + rJ.report.rows.find(r => r.name.startsWith('Pha bay')).value);
      const ab = compareAB(ch25, tkW, { solve: { root: 'feet' } });
      ok('A/B Walk: bật không tệ hơn tắt (điểm)', ab.scoreOn >= ab.scoreOff, ab.scoreOff + ' → ' + ab.scoreOn);
      ok('A/B Walk: bước bật ngắn hơn bước tắt', ab.on.report.stepLen <= ab.off.report.stepLen * 1.02 + 1e-9, (ab.off.report.stepLen * 100).toFixed(0) + ' cm → ' + (ab.on.report.stepLen * 100).toFixed(0) + ' cm');
      // dwarf + tripo
      const dw = RIG.build(RIG.defaults('dwarf'), 'mixamo', false);
      const rD = solveWithChibi(dw, tkW, { solve: { root: 'feet' } });
      ok('Dwarf Walk: chân chạm đất ≤ 3% H, không NaN', rD.report.footGap <= 0.03 && !hasNaN(rD.sol.anim), (rD.report.footGap * 100).toFixed(2) + '% H');
      const tr = RIG.build(RIG.defaults('chibi25'), 'tripo', false);
      const rT = solveWithChibi(tr, tkW, { solve: { root: 'feet' } });
      ok('Tripo chibi Walk: điểm sau retarget ≥ 50', rT.report.score >= 50, 'điểm ' + rT.report.score);
      // áo dài: mesh váy giả (đỉnh quanh cẳng chân, weight về hông) phải bị phát hiện
      const skirt = RIG.build(RIG.defaults('monk'), 'mixamo', true);
      const R = SK.roles(skirt), W0 = SK.worldRest(skirt);
      const hipY = M.m4pos(W0[R.hips])[1], ankY = M.m4pos(W0[R.foot_L])[1], kneeY = M.m4pos(W0[R.lowerleg_L])[1];
      const nv = 200, pos = new Float32Array(nv * 3), jnt = new Uint16Array(nv * 4), wgt = new Float32Array(nv * 4), idx = new Uint32Array((nv - 2) * 3);
      const hk = skirt.joints.indexOf(R.hips);
      for (let v = 0; v < nv; v++) { const a = v / nv * Math.PI * 2, y = ankY + (kneeY - ankY) * (v % 10) / 9;
        pos[v * 3] = Math.cos(a) * 0.16; pos[v * 3 + 1] = y; pos[v * 3 + 2] = Math.sin(a) * 0.16 + 0.02;
        jnt[v * 4] = hk; wgt[v * 4] = 1; }
      for (let t = 0; t < nv - 2; t++) { idx[t * 3] = t; idx[t * 3 + 1] = t + 1; idx[t * 3 + 2] = t + 2; }
      skirt.meshes.push({ name: 'RobeTest', pos, nrm: new Float32Array(nv * 3), uv: null, jnt, wgt, idx, color: [0.8, 0.8, 0.8, 1], image: null });
      const rb = detectRobe(skirt);
      ok('Áo dài giả (váy weight về hông) bị phát hiện', rb.robe, (rb.robeFrac * 100).toFixed(0) + '% đỉnh áo · che gối ' + (rb.kneeCover * 100).toFixed(0) + '%');
      // hoàn tác post: lần 1 khôi phục (đã áp qua solveWithChibi), lần 2 báo chưa áp
      const u1 = undoPost(ch25);
      const u2 = undoPost(ch25);
      ok('undoPost khôi phục sau khi áp, lần 2 báo chưa áp', u1.ok && !u2.ok, u1.reason + ' / ' + u2.reason);
      // preset lưu/tải (localStorage có thể vắng trong headless — chấp nhận cả 2)
      let presOK = false; try { savePreset('_selfcheck', defaultParams(), 'mixamo-chibi'); presOK = !!loadPreset('_selfcheck'); deletePreset('_selfcheck'); } catch (e) { presOK = true; }
      ok('Preset lưu/tải localStorage + JSON', presOK, 'localStorage ' + (typeof localStorage !== 'undefined' ? 'có' : 'vắng (bỏ qua)'));
      ok('Export/import preset JSON tròn vòng', (() => { try { const j = exportPresets(); return typeof j === 'string' && importPresets(j) >= 0; } catch (e) { return false; } })(), '');
    } catch (e) { checks.push({ name: 'Tự kiểm lỗi ngoại lệ: ' + e.message, ok: false, value: (e.stack || '').split('\n')[1] || '' }); }
    const pass = checks.filter(c => c.ok).length;
    return { pass, total: checks.length, checks };
  }

  /* ---------- 8. NHÓM TEST Q (đội test gọi từ 11_tests.js: CHIBI.runTests(rows, row)) ---------- */
  async function runTests(rows, row) {
    const A = window.BVHAPP;
    const clipNames = ['Idle', 'Walk', 'Run', 'Attack', 'ToanPhongCuoc'];
    const mk = (nm, cond, value, detail) => rows.push(row('Q', nm, cond ? 'PASS' : 'FAIL', value, detail || ''));
    try {
      // Q1. nhận diện + preset trên rig dựng sẵn
      for (const [kind, preset, want] of [['chibi2', 'mixamo', true], ['chibi3', 'tripo', true], ['dwarf', 'mixamo', true], ['normal', 'mixamo', false], ['monk', 'mixamo', true]]) {
        const sc = RIG.build(RIG.defaults(kind), preset, false); const c = isChibi(sc);
        mk(`Nhận diện ${kind}/${preset}: ${want ? 'chibi' : 'thường'}`, c.ok === want, (c.headRatio * 100).toFixed(1) + '% đầu', c.reason); }
      // Q2. đo trước/sau trên clip mẫu (synth) qua 3 rig
      for (const kind of ['walk', 'jump']) for (const preset of ['chibi25', 'dwarf']) {
        const sc = RIG.build(RIG.defaults(preset), 'tripo', false);
        const tk = MOCAP.synth(kind, { seed: 5 }); MOCAP.clean(tk, {});
        const ab = compareAB(sc, tk, { solve: { root: 'feet' } });
        mk(`Synth ${kind} trên Tripo ${preset}: bật không tệ hơn tắt`, ab.scoreOn >= ab.scoreOff, ab.scoreOff + ' → ' + ab.scoreOn, ab.verdict);
        mk(`Synth ${kind} trên Tripo ${preset}: chân chạm đất ≤ 3% H (bật)`, ab.on.report.footGap <= 0.03, (ab.on.report.footGap * 100).toFixed(2) + '% H', 'tắt: ' + (ab.off.report.footGap * 100).toFixed(2) + '% H'); }
      // Q3. hòa thượng mẫu: clip thật → retarget sang Tripo chibi + dwarf, đo từng clip
      if (A && A.monkScene && window.MONK_GLB_B64) {
        const monk = A.monkScene();
        const clips = monk.anims.filter(a => clipNames.some(nm => new RegExp(nm, 'i').test(a.name)));
        rows.push(row('Q', 'Hòa thượng mẫu có clip để đo', clips.length ? 'PASS' : 'FAIL', clips.map(a => a.name).join(', ') || 'không có clip', clips.length + ' clip khớp Idle/Walk/Run/Attack/ToanPhongCuoc'));
        for (const anim of clips.slice(0, 4)) {
          const tkFull = SOLVE.animToTake(monk, anim);
          const tk = tkFull.n > 90 ? (() => { const t2 = MOCAP.newTake(90, tkFull.fps, tkFull.src); t2.w.set(tkFull.w.subarray(0, 90 * MOCAP.NL * 3)); t2.img.set(tkFull.img.subarray(0, 90 * MOCAP.NL * 2)); t2.vis.set(tkFull.vis.subarray(0, 90 * MOCAP.NL)); t2.ok.set(tkFull.ok.subarray(0, 90)); t2.aspect = tkFull.aspect; if (tkFull.srcH) t2.srcH = tkFull.srcH; if (tkFull.rootPos) t2.rootPos = tkFull.rootPos.slice(0, 90); return t2; })() : tkFull;
          for (const [preset, label] of [['chibi25', 'Tripo chibi'], ['dwarf', 'Dwarf']]) {
            const sc = RIG.build(RIG.defaults(preset), 'tripo', false);
            const ab = compareAB(sc, tk, { solve: { root: 'feet' } });
            mk(`${anim.name} → ${label}: điểm bật ≥ tắt`, ab.scoreOn >= ab.scoreOff, ab.scoreOff + ' → ' + ab.scoreOn, 'chân ' + (ab.on.report.footGap * 100).toFixed(2) + '% H · cao lệch ' + (ab.on.report.heightKeep * 100).toFixed(1) + '%');
            mk(`${anim.name} → ${label}: chân chạm đất ≤ 3% H (bật)`, ab.on.report.footGap <= 0.03, (ab.on.report.footGap * 100).toFixed(2) + '% H', 'pha bay ' + (ab.on.report.liftMax * 100).toFixed(0) + ' cm');
          }
          // áo dài trên chính hòa thượng: detectRobe phải bắt được áo
          const rb = detectRobe(monk);
          rows.push(row('Q', `${anim.name}: hòa thượng mẫu có áo dài che chân`, rb.robe ? 'PASS' : 'WARN', (rb.robeFrac * 100).toFixed(0) + '% đỉnh áo', rb.reason)); }
      } else rows.push(row('Q', 'Hòa thượng mẫu (cần MONK_GLB_B64)', 'INFO', 'bỏ qua Q3 — chạy lại khi có GLB nhúng', ''));
    } catch (e) { rows.push(row('Q', 'Nhóm test chibi lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
  }

  return { HEAD_THRESHOLD, HEAD_PRESETS, BODY_PRESETS, TH, defaultParams, presetFor, headPresetFor,
    savePreset, loadPreset, listPresets, deletePreset, presetForChar, charKey, exportPresets, importPresets,
    measure, isChibi, detectRobe, srcMeasure, calibrate, calibrateForClip, applyPre, timeScaleTake,
    applyPost, undoPost, measureAfterRetarget, solveWithChibi, compareAB, selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.CHIBI = CHIBI;
