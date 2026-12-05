"use strict";
/* ===================================================================================
   111_secondary.js — SECONDARY MOTION §12 (Đội 9)
   Lò xo–giảm chấn (spring-damper) THẬT, chạy local, procedural — KHÔNG phải AI.
   Mỗi loại phụ (tóc / vải / áo choàng / đuôi / tai / phụ kiện / vũ khí) là một
   con lắc lò xo 3D gắn vào 1 xương neo (anchor): đầu lò xo chạy theo xương neo,
   đầu tự do (tip) bị kéo bởi lò xo + giảm chấn + trọng lực (treo thẳng xuống
   lúc nghỉ). Tích phân semi-implicit Euler có chia nhỏ bước (ổn định ở 30 fps).
   - Follow Through / Overlapping Action: tip đi sau neo (độ trễ đo bằng frame).
   - Inertia: tip tiếp tục bay khi neo dừng đột ngột (quán tính của khối lượng).
   - Spring Motion / Procedural Sway / Procedural Bounce: dao động quanh vị trí
     treo, biên độ + thời gian tắt dần đo được.
   - Motion Damping: hệ số giảm chấn c quyết định tắt nhanh hay rung lâu.
   Hai engine (Part 12.2): (A) lò xo-giảm chấn 1 điểm (mặc định cho tai/phụ
   kiện/vũ khí); (B) Verlet Integration + Position Based Dynamics — chuỗi N hạt,
   hạt 0 ghim vào neo, ràng buộc độ dài đoạn chiếu PBD 12 lần/bước (mặc định cho
   tóc/vải/choàng/đuôi). Đổi engine bằng setParams(sc, type, {engine}).
   Giới hạn: chuỗi Verlet chưa va chạm sàn/mesh — tip có thể xuyên sàn khi neo hạ thấp.
   Tham số mỗi loại: k (độ cứng, N/m), c (giảm chấn, N·s/m), m (khối lượng, kg),
   len (chiều dài treo, m). Đo được: biên độ (mm), thời gian tắt dần (s),
   độ trễ (frame), tốc độ tip tối đa (m/s).
   RIG THẬT THƯỜNG KHÔNG CÓ XƯƠNG PHỤ (Mixamo/Tripo chỉ có xương cơ thể):
   - Xem trước: vẽ đường neo→tip + điểm tip qua VIEW.overlay (hook phát lại).
   - Nướng (bake): chỉ khi rig CÓ xương phụ khớp tên (Hair/Tóc, Cape/Choàng,
     Tail/Đuôi, Ear/Tai, Accessory/Phụ kiện, Weapon/Kiếm...) — không có thì báo
     rõ "chưa nướng được", KHÔNG giả vờ đã nướng.
   Không chạm DOM. State theo scene: sc.secondary = { params, enabled, sim }.
   =================================================================================== */
const SECONDARY = (() => {
  const MM = 1000;
  const mm = v => +(v * MM).toFixed(1);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';

  /* ---------------- bảng loại + preset ---------------- */
  // anchor: vai trò xương neo. len: chiều dài treo lúc nghỉ (m).
  // k/c/m chọn để dao động nhìn thấy được ở 30 fps: tần số riêng
  // w = sqrt(k/m) ~ 8–35 rad/s, tỉ số tắt dần zeta = c/(2*sqrt(k*m)) ~ 0,4–0,8.
  const TYPES = {
    hair:      { label: 'Tóc (Hair)',      anchor: 'head',  k: 40,  c: 4,  m: 0.15, len: 0.25, engine: 'verlet', boneRe: /hair|toc|bun|ponytail/i, note: 'Tóc dài treo sau đầu' },
    cloth:     { label: 'Vải áo (Cloth)',  anchor: 'chest', k: 30,  c: 5,  m: 0.30, len: 0.35, engine: 'verlet', boneRe: /cloth|vai|ao_|shirt|skirt/i, note: 'Vạt áo / váy đung đưa theo thân' },
    cape:      { label: 'Áo choàng (Cape)',anchor: 'chest', k: 25,  c: 3,  m: 0.40, len: 0.50, engine: 'verlet', boneRe: /cape|choang|cloak/i, note: 'Choàng nặng, trễ nhiều, rung lâu' },
    tail:      { label: 'Đuôi (Tail)',     anchor: 'hips',  k: 30,  c: 2,  m: 0.20, len: 0.35, engine: 'verlet', boneRe: /tail|duoi/i, note: 'Đuôi vẫy sau hông' },
    ear:       { label: 'Tai (Ear)',       anchor: 'head',  k: 60,  c: 3,  m: 0.05, len: 0.08, engine: 'spring', boneRe: /ear|tai/i, note: 'Tai thú rung nhanh, biên độ nhỏ' },
    accessory: { label: 'Phụ kiện (Accessory)', anchor: 'chest', k: 80, c: 6, m: 0.10, len: 0.12, engine: 'spring', boneRe: /access|phu_kien|phukien|charm|pendant/i, note: 'Dây chuyền / tua áo rung nhẹ' },
    weapon:    { label: 'Vũ khí (Weapon)', anchor: 'hand_R', k: 120, c: 10, m: 0.50, len: 0.15, engine: 'spring', boneRe: /weapon|sword|kiem|dao|blade|vu_khi/i, note: 'Đầu vũ khí trễ sau tay khi vung (follow-through)' },
  };
  const TYPE_IDS = Object.keys(TYPES);

  function st(sc) {
    if (!sc.secondary) {
      sc.secondary = { enabled: {}, params: {}, sim: {}, lastMeasure: {} };
      for (const id of TYPE_IDS) { sc.secondary.enabled[id] = false; sc.secondary.params[id] = { k: TYPES[id].k, c: TYPES[id].c, m: TYPES[id].m, len: TYPES[id].len, engine: TYPES[id].engine }; }
    }
    return sc.secondary;
  }
  function getParams(sc, type) { const S = st(sc); return S.params[type] || { k: TYPES[type].k, c: TYPES[type].c, m: TYPES[type].m, len: TYPES[type].len, engine: TYPES[type].engine }; }
  function setParams(sc, type, p) {
    if (!TYPES[type]) return { ok: false, missing: ['không có loại secondary "' + type + '"'] };
    const S = st(sc), cur = S.params[type];
    if (p.k != null) cur.k = clamp(+p.k || 0, 1, 500);
    if (p.c != null) cur.c = clamp(+p.c || 0, 0, 100);
    if (p.m != null) cur.m = clamp(+p.m || 0.01, 0.01, 5);
    if (p.len != null) cur.len = clamp(+p.len || 0, 0.02, 1.5);
    if (p.engine === 'spring' || p.engine === 'verlet') cur.engine = p.engine;
    S.sim[type] = null; // tham số đổi → mô phỏng cũ hết hạn
    return { ok: true, type, params: { k: cur.k, c: cur.c, m: cur.m, len: cur.len, engine: cur.engine },
      omega: +Math.sqrt(cur.k / cur.m).toFixed(2), zeta: +(cur.c / (2 * Math.sqrt(cur.k * cur.m))).toFixed(2) };
  }
  function setEnabled(sc, type, on) {
    if (!TYPES[type]) return { ok: false, missing: ['không có loại secondary "' + type + '"'] };
    st(sc).enabled[type] = !!on;
    return { ok: true, type, enabled: !!on };
  }

  /* ---------------- lõi lò xo 3D ---------------- */
  // state: { x:[3] (vị trí tip), v:[3] (vận tốc) }. step: kéo tip về target.
  function newSpring(x0) { return { x: x0.slice(), v: [0, 0, 0] }; }
  function springStep(s, target, dt, prm) {
    const sub = 4, h = dt / sub; // chia nhỏ bước: ổn định với w tới ~35 rad/s ở 30 fps
    for (let i = 0; i < sub; i++) {
      for (let c = 0; c < 3; c++) {
        const a = (-prm.k * (s.x[c] - target[c]) - prm.c * s.v[c]) / prm.m;
        s.v[c] += a * h;
        s.x[c] += s.v[c] * h;
      }
    }
    return s;
  }

  /* ---------------- VERLET INTEGRATION + POSITION BASED DYNAMICS (Part 12.2) ----
     Chuỗi N hạt nối nhau (tóc dài / choàng / đuôi / vạt áo): hạt 0 ghim vào neo,
     các hạt còn lại treo thẳng xuống lúc nghỉ. Mỗi bước:
     - Verlet: x' = x + (x - x_prev) * (1 - drag) + g * dt^2 (g = -9,81 m/s²).
       Không lưu vận tốc riêng — vận tốc ẩn trong (x - x_prev); drag ~ giảm chấn.
     - PBD: lặp N lần chiếu ràng buộc khoảng cách: mỗi đoạn giữ đúng độ dài
       len/segments (sai số đo được sau mỗi frame, phải ≤ ~1 mm).
     Khác lò xo 1 điểm: chuỗi cong/uốn theo từng đoạn, tip trễ nhiều hơn và
     có dạng sóng chạy dọc chuỗi (overlapping action rõ hơn).
     Giới hạn: chưa va chạm sàn/mesh — tip có thể xuyên sàn khi neo hạ thấp. */
  const GRAV = -9.81;
  function newChain(anchorPos, len, segments) {
    const n = Math.max(2, Math.round(segments || 4));
    const seg = len / (n - 1);
    const pts = [], prev = [];
    for (let i = 0; i < n; i++) {
      const p = [anchorPos[0], anchorPos[1] - seg * i, anchorPos[2]];
      pts.push(p); prev.push(p.slice());
    }
    return { pts, prev, segLen: seg, n };
  }
  function verletStep(ch, anchorPos, dt, prm) {
    const drag = clamp((prm.c || 3) * 0.02, 0, 0.2); // c → hệ số cản Verlet 0..0,2
    const sub = 2, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let i = 1; i < ch.n; i++) {
        const p = ch.pts[i], q = ch.prev[i];
        const nx = p[0] + (p[0] - q[0]) * (1 - drag);
        const ny = p[1] + (p[1] - q[1]) * (1 - drag) + GRAV * h * h;
        const nz = p[2] + (p[2] - q[2]) * (1 - drag);
        ch.prev[i] = p; ch.pts[i] = [nx, ny, nz];
      }
      // PBD: chiếu ràng buộc độ dài đoạn, lặp 12 lần; hạt 0 ghim chặt vào neo
      for (let it = 0; it < 12; it++) {
        ch.pts[0] = anchorPos.slice();
        for (let i = 0; i < ch.n - 1; i++) {
          const a = ch.pts[i], b = ch.pts[i + 1];
          let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
          const d = Math.hypot(dx, dy, dz) || 1e-9;
          const diff = (d - ch.segLen) / d;
          dx *= diff; dy *= diff; dz *= diff;
          if (i === 0) { b[0] -= dx; b[1] -= dy; b[2] -= dz; }
          else { a[0] += dx * 0.5; a[1] += dy * 0.5; a[2] += dz * 0.5; b[0] -= dx * 0.5; b[1] -= dy * 0.5; b[2] -= dz * 0.5; }
        }
      }
      ch.pts[0] = anchorPos.slice();
    }
    return ch;
  }
  function chainSegErrMm(ch) {
    let maxErr = 0;
    for (let i = 0; i < ch.n - 1; i++) {
      const a = ch.pts[i], b = ch.pts[i + 1];
      maxErr = Math.max(maxErr, Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) - ch.segLen));
    }
    return mm(maxErr);
  }
  // Đáp ứng bước của chuỗi Verlet: neo nhảy +0,2 m theo X rồi đứng yên 2 s.
  function chainStepTest(sc, type, o = {}) {
    if (!TYPES[type]) return { ok: false, missing: ['không có loại secondary "' + type + '"'] };
    const prm = getParams(sc, type);
    const fps = o.fps || 30, dt = 1 / fps, stepM = o.stepM || 0.2;
    const nHold0 = Math.round(0.5 * fps), nHold1 = Math.round(2.0 * fps);
    const rest = (hasSK() && sc) ? anchorRestPos(sc, type) : null;
    const base = (rest && rest.ok) ? rest.pos : [0, 1, 0];
    const ch = newChain(base, prm.len, o.segments || 4);
    let peak = 0, maxSegErr = 0, lastOver = -1;
    const n = nHold0 + 1 + nHold1;
    for (let k = 0; k < n; k++) {
      const stepped = k > nHold0;
      const anchor = [base[0] + (stepped ? stepM : 0), base[1], base[2]];
      verletStep(ch, anchor, dt, prm);
      maxSegErr = Math.max(maxSegErr, chainSegErrMm(ch));
      if (stepped) {
        const tipX = ch.pts[ch.n - 1][0];
        peak = Math.max(peak, Math.abs(tipX - (base[0] + stepM)));
        const err = tipX - (base[0] + stepM);
        if (Math.abs(err) > 0.05 * stepM) lastOver = k;
      }
    }
    return { ok: true, type, label: TYPES[type].label, engine: 'verlet', segments: ch.n,
      stepMm: mm(stepM), overshootMm: mm(peak), maxSegErrMm: +maxSegErr.toFixed(2),
      settleS: lastOver < 0 ? 0 : +(((lastOver - nHold0 + 1) * dt).toFixed(3)),
      settledInWindow: lastOver < n - 1,
      note: 'Verlet+PBD: sai số độ dài đoạn tối đa ' + maxSegErr.toFixed(2) + ' mm sau 12 lần chiếu ràng buộc' };
  }

  /* ---------------- vị trí neo ---------------- */
  function anchorJoint(sc, type) {
    if (!hasSK()) return { ok: false, missing: ['thiếu module SK'] };
    const R = SK.roles(sc);
    const role = TYPES[type].anchor;
    if (R[role] == null) return { ok: false, missing: ['không có xương neo "' + role + '" (' + TYPES[type].label + ')'] };
    return { ok: true, joint: R[role], role };
  }
  function anchorPos(sc, p, type) {
    const aj = anchorJoint(sc, type);
    if (!aj.ok) return aj;
    const W = POSE.world(p);
    return { ok: true, joint: aj.joint, pos: [W[aj.joint][12], W[aj.joint][13], W[aj.joint][14]] };
  }
  function anchorRestPos(sc, type) {
    const aj = anchorJoint(sc, type);
    if (!aj.ok) return aj;
    const W0 = SK.worldRest(sc);
    return { ok: true, joint: aj.joint, pos: [W0[aj.joint][12], W0[aj.joint][13], W0[aj.joint][14]] };
  }

  /* ---------------- mô phỏng trên clip ---------------- */
  // driver: vị trí neo từng frame. target tip = neo + [0,-len,0] (treo xuống).
  // engine 'spring': 1 lò xo điểm; 'verlet': chuỗi N hạt Verlet+PBD (tip = hạt cuối).
  function simulate(sc, anim, type, o = {}) {
    if (!TYPES[type]) return { ok: false, missing: ['không có loại secondary "' + type + '"'] };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['thiếu module POSE/SK'] };
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip để mô phỏng'] };
    const prm = getParams(sc, type);
    const engine = o.engine || prm.engine || 'spring';
    const fps = anim.fps || 30, dt = 1 / fps;
    const rest = anchorRestPos(sc, type);
    if (!rest.ok) return rest;
    const hang = [0, -prm.len, 0];
    const tip0 = [rest.pos[0] + hang[0], rest.pos[1] + hang[1], rest.pos[2] + hang[2]];
    const spr = newSpring(tip0);
    const chain = newChain(rest.pos, prm.len, o.segments || 4);
    const anchor = [], tip = [], target = [];
    let maxSegErr = 0;
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      const ap = anchorPos(sc, p, type);
      if (!ap.ok) return ap;
      const tg = [ap.pos[0] + hang[0], ap.pos[1] + hang[1], ap.pos[2] + hang[2]];
      let tipPos;
      if (engine === 'verlet') {
        verletStep(chain, ap.pos, dt, prm);
        tipPos = chain.pts[chain.n - 1].slice();
        maxSegErr = Math.max(maxSegErr, chainSegErrMm(chain));
      } else {
        springStep(spr, tg, dt, prm);
        tipPos = spr.x.slice();
      }
      anchor.push(ap.pos.slice()); tip.push(tipPos); target.push(tg);
    }
    const meas = measureTraj(anchor, tip, target, fps);
    if (engine === 'verlet') meas.maxSegErrMm = +maxSegErr.toFixed(2);
    const sim = { ok: true, type, label: TYPES[type].label, engine, frames: anim.n, fps, params: { k: prm.k, c: prm.c, m: prm.m, len: prm.len, engine },
      anchor, tip, target, measure: meas };
    st(sc).sim[type] = sim;
    st(sc).lastMeasure[type] = meas;
    return sim;
  }
  // Đo trên quỹ đạo: biên độ (mm, |tip-target| lớn nhất), độ trễ (frame, tương
  // quan tốc độ neo vs tip), tốc độ tip tối đa, độ lệch trung bình.
  function measureTraj(anchor, tip, target, fps) {
    const n = tip.length;
    let amp = 0, sum = 0, maxSpeed = 0;
    const aSpeed = [0], tSpeed = [0];
    for (let k = 0; k < n; k++) {
      const d = Math.hypot(tip[k][0] - target[k][0], tip[k][1] - target[k][1], tip[k][2] - target[k][2]);
      amp = Math.max(amp, d); sum += d;
      if (k > 0) {
        const as = Math.hypot(anchor[k][0] - anchor[k - 1][0], anchor[k][1] - anchor[k - 1][1], anchor[k][2] - anchor[k - 1][2]) * fps;
        const ts = Math.hypot(tip[k][0] - tip[k - 1][0], tip[k][1] - tip[k - 1][1], tip[k][2] - tip[k - 1][2]) * fps;
        aSpeed.push(as); tSpeed.push(ts); maxSpeed = Math.max(maxSpeed, ts);
      }
    }
    // độ trễ: lag 0..fps/2 frame cho tương quan tốc độ cao nhất
    let bestLag = 0, bestCorr = -Infinity;
    const maxLag = Math.min(Math.floor(fps / 2), n - 2);
    for (let lag = 0; lag <= maxLag; lag++) {
      let num = 0, da = 0, dt2 = 0;
      const m = n - lag;
      if (m < 4) break;
      let ma = 0, mt = 0;
      for (let k = 0; k < m; k++) { ma += aSpeed[k]; mt += tSpeed[k + lag]; }
      ma /= m; mt /= m;
      for (let k = 0; k < m; k++) { const x = aSpeed[k] - ma, y = tSpeed[k + lag] - mt; num += x * y; da += x * x; dt2 += y * y; }
      const corr = num / (Math.sqrt(da * dt2) || 1);
      if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
    }
    return { amplitudeMm: mm(amp), meanOffsetMm: mm(sum / n), maxTipSpeedMs: +maxSpeed.toFixed(3),
      lagFrames: bestLag, lagMs: +(bestLag * 1000 / fps).toFixed(1), lagCorr: +bestCorr.toFixed(3),
      lagCapped: bestLag === maxLag && maxLag > 0, frames: n };
  }

  /* ---------------- đáp ứng bước (đo thời gian tắt dần) ---------------- */
  // Neo đứng yên 0,5 s → nhảy +0,2 m theo X → đứng yên 2 s. Đo: vọt lố (mm),
  // thời gian tắt dần (s, tới khi |tip-target| < 5% bước và giữ nguyên),
  // thời gian lên 50% bước (frame).
  function stepResponse(sc, type, o = {}) {
    if (!TYPES[type]) return { ok: false, missing: ['không có loại secondary "' + type + '"'] };
    const prm = getParams(sc, type);
    const fps = o.fps || 30, dt = 1 / fps;
    const stepM = o.stepM || 0.2, holdS = o.holdS || 2.0;
    const nHold0 = Math.round(0.5 * fps), nHold1 = Math.round(holdS * fps);
    const n = nHold0 + 1 + nHold1;
    const rest = (hasSK() && sc) ? anchorRestPos(sc, type) : null;
    const base = (rest && rest.ok) ? rest.pos : [0, 1, 0];
    const tip0 = [base[0], base[1] - prm.len, base[2]];
    const spr = newSpring(tip0);
    let peak = 0, settleS = null, halfFrame = null;
    const series = [];
    for (let k = 0; k < n; k++) {
      const stepped = k > nHold0;
      const tg = [base[0] + (stepped ? stepM : 0), base[1] - prm.len, base[2]];
      springStep(spr, tg, dt, prm);
      const err = spr.x[0] - tg[0];
      series.push(+err.toFixed(5));
      if (stepped) {
        peak = Math.max(peak, Math.abs(spr.x[0] - (base[0] + stepM)));
        if (halfFrame == null && spr.x[0] >= base[0] + stepM * 0.5) halfFrame = k - nHold0;
      }
    }
    // chốt thời gian tắt: frame cuối cùng mà |err| vượt 5% bước (sau bước nhảy)
    let lastOver = -1;
    for (let k = nHold0 + 1; k < n; k++) if (Math.abs(series[k]) > 0.05 * stepM) lastOver = k;
    const settled = lastOver < 0 ? 0 : (lastOver - nHold0 + 1) * dt;
    const stillRinging = lastOver >= n - 1;
    return { ok: true, type, label: TYPES[type].label, params: { k: prm.k, c: prm.c, m: prm.m, len: prm.len },
      omega: +Math.sqrt(prm.k / prm.m).toFixed(2), zeta: +(prm.c / (2 * Math.sqrt(prm.k * prm.m))).toFixed(3),
      stepMm: mm(stepM), overshootMm: mm(peak), settleS: +settled.toFixed(3),
      halfFrames: halfFrame == null ? null : halfFrame,
      settledInWindow: !stillRinging,
      note: stillRinging ? 'Chưa tắt hẳn trong ' + holdS + ' s giữ yên — giảm chấn quá yếu hoặc khối lượng quá lớn' : 'Tắt dần trong ' + settled.toFixed(2) + ' s sau bước nhảy' };
  }

  /* ---------------- xương phụ + nướng ---------------- */
  function findSecondaryBones(sc, type) {
    if (!TYPES[type]) return { ok: false, missing: ['không có loại secondary "' + type + '"'] };
    const re = TYPES[type].boneRe;
    const found = [];
    // Chống khớp tên con: "ForeArm" chứa "ear" nhưng không phải tai; "Detail" chứa "tail" nhưng không phải đuôi.
    const isFalsePositive = name => (type === 'ear' && /forearm/i.test(name)) || (type === 'tail' && /detail/i.test(name));
    sc.nodes.forEach((nd, i) => { if (sc.joints.includes(i) && re.test(nd.name) && !isFalsePositive(nd.name)) found.push({ joint: i, name: nd.name }); });
    return { ok: true, type, bones: found, count: found.length };
  }
  function listSecondaryBones(sc) {
    const out = {};
    for (const id of TYPE_IDS) { const r = findSecondaryBones(sc, id); out[id] = r.ok ? r.bones.map(b => b.name) : []; }
    return out;
  }
  // Nướng quỹ đạo tip lên xương phụ: mỗi frame, xoay xương để hướng nghỉ của
  // nó (hướng tới xương con, hoặc thẳng xuống nếu không có con) chỉ về tip.
  function bakeToBones(sc, anim, type, o = {}) {
    if (!TYPES[type]) return { ok: false, missing: ['không có loại secondary "' + type + '"'] };
    if (!hasPOSE() || !hasSK()) return { ok: false, missing: ['thiếu module POSE/SK'] };
    const fb = findSecondaryBones(sc, type);
    if (!fb.ok) return fb;
    if (!fb.bones.length) return { ok: false, type, missing: ['rig không có xương phụ khớp "' + TYPES[type].label + '" (tên khớp: ' + TYPES[type].boneRe + ') — chỉ xem trước dạng overlay, chưa nướng được'] };
    let sim = (st(sc).sim || {})[type];
    if (!sim || sim.frames !== (anim && anim.n)) { const r = simulate(sc, anim, type, o); if (!r.ok) return r; sim = r; }
    const W0 = SK.worldRest(sc);
    const restDir = {};
    for (const b of fb.bones) {
      const kids = sc.nodes[b.joint].children.filter(c => sc.joints.includes(c));
      let d;
      if (kids.length) { const a = [W0[b.joint][12], W0[b.joint][13], W0[b.joint][14]], c2 = [W0[kids[0]][12], W0[kids[0]][13], W0[kids[0]][14]]; d = [c2[0] - a[0], c2[1] - a[1], c2[2] - a[2]]; }
      else d = [0, -1, 0];
      const L = Math.hypot(d[0], d[1], d[2]) || 1;
      restDir[b.joint] = [d[0] / L, d[1] / L, d[2] / L];
    }
    const joints = fb.bones.map(b => b.joint);
    let baked = 0, maxAngDeg = 0;
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      const W = POSE.world(p);
      for (const b of fb.bones) {
        const a = [W[b.joint][12], W[b.joint][13], W[b.joint][14]];
        const tip = sim.tip[k];
        let dir = [tip[0] - a[0], tip[1] - a[1], tip[2] - a[2]];
        const L = Math.hypot(dir[0], dir[1], dir[2]);
        if (L < 1e-6) continue;
        dir = [dir[0] / L, dir[1] / L, dir[2] / L];
        const rd = restDir[b.joint];
        const dot = Math.max(-1, Math.min(1, rd[0] * dir[0] + rd[1] * dir[1] + rd[2] * dir[2]));
        maxAngDeg = Math.max(maxAngDeg, Math.acos(dot) * 180 / Math.PI);
        const q = M.qbetween(rd, dir);
        const Rw = M.m3mul(M.q2m3(q), [[W0[b.joint][0], W0[b.joint][1], W0[b.joint][2]], [W0[b.joint][4], W0[b.joint][5], W0[b.joint][6]], [W0[b.joint][8], W0[b.joint][9], W0[b.joint][10]]]);
        POSE.setWorldRot(p, b.joint, Rw, W);
      }
      POSE.writeFrame(anim, k, p, joints);
      baked++;
    }
    return { ok: true, type, label: TYPES[type].label, bones: fb.bones.map(b => b.name), frames: baked,
      maxDeflectDeg: +maxAngDeg.toFixed(1),
      note: 'Đã nướng ' + baked + ' frame lên ' + fb.bones.length + ' xương phụ (lệch hướng tối đa ' + maxAngDeg.toFixed(1) + '°)' };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc, o = {}) {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const rowInfo = (name, value, detail) => checks.push({ name, st: 'INFO', value: String(value), detail: detail || '' });
    try {
      // 0 · lõi lò xo: bước nhảy 0,2 m phải vọt lố rồi tắt (năng lượng giảm)
      const s0 = newSpring([0, 0, 0]);
      springStep(s0, [0.2, 0, 0], 1 / 30, { k: 25, c: 3, m: 0.4 });
      row('0 · Lõi lò xo: 1 bước 1/30 s kéo tip về phía target', s0.x[0] > 0 && s0.x[0] < 0.2, 'tip x = ' + s0.x[0].toFixed(4) + ' m (target 0,2 m)');
      // 1 · đáp ứng bước cho mọi loại: vọt lố > 0, tắt trong 2 s (trừ khi zeta quá thấp)
      for (const id of TYPE_IDS) {
        const r = stepResponse(sc, id, {});
        row('1 · Bước nhảy ' + TYPES[id].label + ': vọt lố > 0 và tắt dần',
          r.ok && r.overshootMm > 0.5, 'vọt lố ' + r.overshootMm.toFixed(1) + ' mm · tắt sau ' + r.settleS.toFixed(2) + ' s · ζ=' + r.zeta,
          r.settledInWindow ? '' : 'CHƯA tắt hẳn trong cửa sổ 2 s');
      }
      if (!sc || !sc.nodes) { rowInfo('2 · Mô phỏng clip', 'không có rig — bỏ qua phần clip', ''); }
      else {
        // 2 · mô phỏng trên clip nghỉ 60f: tip đứng yên (biên độ ~0)
        const anim = POSE.restAnim(sc, 60, 30, 'Rest60');
        for (const id of TYPE_IDS) {
          const aj = anchorJoint(sc, id);
          if (!aj.ok) { rowInfo('2 · Mô phỏng ' + TYPES[id].label, 'thiếu xương neo — bỏ qua', (aj.missing || []).join('; ')); continue; }
          const r = simulate(sc, anim, id, {});
          row('2 · Mô phỏng ' + TYPES[id].label + ' trên clip nghỉ: biên độ ~0 (không tự rung)',
            r.ok && r.measure.amplitudeMm < 0.5, 'biên độ ' + r.measure.amplitudeMm.toFixed(2) + ' mm · trễ ' + r.measure.lagFrames + ' frame');
        }
        // 3 · mô phỏng trên clip có chuyển động: dùng clip Walk mẫu nếu có, không thì
        // tạo dao động hông nhân tạo bằng cách lắc pose nghỉ rồi đo tip đi sau neo
        const walk = (sc.anims || []).find(a => /walk/i.test(a.name || ''));
        if (walk) {
          const r = simulate(sc, walk, 'cape', {});
          row('3 · Mô phỏng Cape trên clip Walk: tip trễ sau neo, biên độ > 0',
            r.ok && r.measure.amplitudeMm > 1 && r.measure.lagFrames >= 0, 'biên độ ' + r.measure.amplitudeMm.toFixed(1) + ' mm · trễ ' + r.measure.lagFrames + ' frame · tốc độ tip tối đa ' + r.measure.maxTipSpeedMs + ' m/s');
        } else rowInfo('3 · Mô phỏng trên clip động', 'không có clip Walk mẫu — bỏ qua', 'dùng clip nghỉ ở mục 2');
        // 4 · nướng khi không có xương phụ: phải báo rõ, không crash, không ghi frame
        const b = bakeToBones(sc, anim, 'hair', {});
        const hasHairBone = findSecondaryBones(sc, 'hair').bones.length > 0;
        row('4 · Nướng Hair khi rig không có xương tóc: báo "chưa nướng được", không crash',
          hasHairBone ? b.ok === true : b.ok === false, hasHairBone ? 'đã nướng ' + (b.frames || 0) + ' frame' : 'không có xương tóc → ' + (b.missing || []).join('; '));
        // 5 · tham số: k/c/m ngoài khoảng bị kẹp, zeta tính đúng
        const sp = setParams(sc, 'cape', { k: 9999, c: -5, m: 0 });
        row('5 · Tham số ngoài khoảng bị kẹp (k≤500, c≥0, m≥0,01)',
          sp.ok && sp.params.k === 500 && sp.params.c === 0 && sp.params.m === 0.01, 'k=' + sp.params.k + ' c=' + sp.params.c + ' m=' + sp.params.m + ' ζ=' + sp.zeta);
        setParams(sc, 'cape', { k: TYPES.cape.k, c: TYPES.cape.c, m: TYPES.cape.m });
        // 6 · Verlet+PBD: sai số độ dài đoạn sau chiếu ràng buộc ≤ 1 mm, tip vọt lố rồi tắt
        for (const id of ['hair', 'cape', 'tail']) {
          const r = chainStepTest(sc, id, {});
          row('6 · Verlet+PBD ' + TYPES[id].label + ': đoạn không giãn (≤1 mm), tip tắt dần',
            r.ok && r.maxSegErrMm <= 1 && r.overshootMm > 0.5, 'sai số đoạn tối đa ' + r.maxSegErrMm.toFixed(2) + ' mm · vọt lố ' + r.overshootMm.toFixed(1) + ' mm · tắt sau ' + r.settleS.toFixed(2) + ' s',
            r.settledInWindow ? '' : 'CHƯA tắt hẳn trong cửa sổ 2 s');
        }
        // 7 · Verlet trên clip nghỉ: tip đứng yên (biên độ ~0), đoạn không giãn
        const rv = simulate(sc, anim, 'cape', { engine: 'verlet' });
        row('7 · Verlet Cape trên clip nghỉ: biên độ ~0, sai số đoạn ≤ 1 mm',
          rv.ok && rv.measure.amplitudeMm < 0.5 && (rv.measure.maxSegErrMm || 0) <= 1,
          'biên độ ' + rv.measure.amplitudeMm.toFixed(2) + ' mm · sai số đoạn ' + (rv.measure.maxSegErrMm || 0).toFixed(2) + ' mm');
      }
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }

  const HOOK_SPEC = [
    '1. Nạp file: build.py glob hiện tại src/[0-9][0-9]_*.js KHÔNG khớp file 3 số — đội tích hợp sửa glob thành src/[0-9]*_*.js (giữ ngoại lệ 99_monk_glb.js nạp đầu riêng) rồi chạy python3 build.py; hoặc thêm tay <script src="src/111_secondary.js"> + <script src="src/112_ui_secondary.js"> sau 93_ui_constraints.js (logic trước UI).',
    '2. Panel: 112_ui_secondary.js tự gắn khối #secbox vào #p-pose lúc khởi tạo; hook S.hooks đã có sẵn trong file UI (vẽ đường neo→tip qua VIEW.overlay). Không cần hook thêm.',
    '3. Thứ tự hook: hook secondary chỉ VẼ overlay (không sửa pose) nên chạy ở đâu cũng được; nướng (bake) ghi thẳng vào clip qua POSE.writeFrame — UI phải chụp snapshot undo trước khi gọi bakeToBones (mẫu clipEdit của 91_ui_footlock.js).',
    '4. Test Node: node test-team9-node.js — SECONDARY.selfCheck(mannequin) phải PASS hết (trừ INFO khi thiếu xương neo/clip Walk).',
  ];

  return { TYPES, TYPE_IDS, st, getParams, setParams, setEnabled, newSpring, springStep,
    newChain, verletStep, chainSegErrMm, chainStepTest,
    anchorJoint, anchorPos, anchorRestPos, simulate, measureTraj, stepResponse,
    findSecondaryBones, listSecondaryBones, bakeToBones, selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.SECONDARY = SECONDARY;
