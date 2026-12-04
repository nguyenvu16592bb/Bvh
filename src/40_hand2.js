"use strict";
/* ===================================================================================
   40_hand2.js — RIG TAY MỞ RỘNG (Đội I, v7): các dạng cầm nắm, vung tay, nắm đấm...
   Module HAND2 — logic thuần (không chạm DOM), xây trên IKFK2 + POSE + ARMS:
   - Mọi kiểu tay định nghĩa bằng góc cong từng đốt (5 ngón × 3 đốt, theo khung
     90°/100°/70° của IKFK2.fingerMax) + độ xoè + góc ngón cái riêng. Gập từng đốt
     xoay quanh CÙNG trục khung bàn tay do IKFK2.curlAxis tính (không viết lại
     finger IK); xoè dùng lại IKFK2.setFingerCurl(curl=0).
   - Ngón cái đối xứng: xoay gốc ngón cái quanh trục dài lòng bàn tay, chiều xoay
     tự chọn sao cho đầu ngón cái đi VỀ PHÍA lòng bàn tay (đo khoảng cách thật,
     đúng cả 2 tay, không hard-code dấu theo bên).
   - Vung tay: tay theo đà cánh tay (cổ tay trễ theo quán tính = EMA của pha vung),
     cổ tay vẩy (xung lực tại điểm đổi chiều vung / điểm chạm đòn), vòng cung vung
     khi đánh (arc sin) — gắn vào clip Attack/Walk/Run. Cổ tay chỉ xoay quanh trục
     gập (không xoắn quanh trục cẳng tay) nên không vi phạm ngưỡng ARMS.wrist_twist
     (WARN 25° / FAIL 45°); biên độ cổ tay kẹp ±30°.
   - Mọi preset/vung tay ghi vào anim tracks (POSE.writeFrame / IKFK2.applyClip)
     để xuất BVH/GLB/FBX vẫn có tư thế tay — exportCheck() xuất BVH rồi đọc lại
     và đo góc ngón để chứng minh.
   - Rig hòa thượng mẫu chỉ có ngón trỏ 2 bên: mọi hàm áp cho ngón đang có, báo rõ
     ngón thiếu trong `missing`, KHÔNG crash (ok=true nếu có ít nhất 1 khớp chạm).
   =================================================================================== */
const HAND2 = (() => {
  const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  const sidesOf = s => s === 'both' ? ['L', 'R'] : [s];
  const clamp01 = v => M.clamp(v == null ? 0 : v, 0, 1);
  const clampD = (v, lo, hi) => M.clamp(v == null ? 0 : v, lo, hi);

  /* trạng thái theo scene: kiểu tay / siết / xoè / đối xứng / biên độ vung đang chọn mỗi bên */
  function st(sc) {
    if (!sc.hand2) sc.hand2 = {
      preset: { L: null, R: null }, grip: { L: 0, R: 0 }, spread: { L: 0, R: 0 },
      thumbOpp: { L: 0, R: 0 }, wrist: { L: 0, R: 0 }, swingAmp: { L: 25, R: 25 },
      curl: { L: {}, R: {} },
    };
    return sc.hand2;
  }

  /* dựng rig chibi đủ 10 ngón: RIG.defaults() để fingers:false, phải bật
     p.fingers=true TRƯỚC khi build (tham số thứ 3 của build là withMesh). */
  function chibiRig(preset = 'mixamo', kind = 'chibi25') {
    const p = RIG.defaults(kind); p.fingers = true;
    return RIG.build(p, preset, true);
  }

  /* ---------------- bảng preset ----------------
     curl: tỉ lệ gập từng đốt [gốc, giữa, ngọn] (× giới hạn IKFK2 90°/100°/70°,
     ngón cái 50°/60°/50°). spread: 0..1 (× spreadMax 15° của IKFK2).
     thumbOpp: độ đối xứng ngón cái (°). wrist: gập cổ tay (°, + = gập về lòng bàn tay).
     swingAmp: biên độ vung tay mặc định của kiểu (°) khi bấm "Vung cả clip". */
  const PRESETS = {
    fist:     { label: 'Nắm đấm', curl: { Thumb: [0.9, 0.9, 0.8], Index: [1, 1, 1], Middle: [1, 1, 1], Ring: [1, 1, 1], Pinky: [1, 1, 1] }, spread: 0, thumbOpp: 10, wrist: 0, swingAmp: 20, note: 'Nắm chặt, ngón cái ôm ngoài 4 ngón' },
    open:     { label: 'Bàn tay mở', curl: { Thumb: [0, 0, 0], Index: [0, 0, 0], Middle: [0, 0, 0], Ring: [0, 0, 0], Pinky: [0, 0, 0] }, spread: 1, thumbOpp: 0, wrist: 0, swingAmp: 25, note: 'Duỗi hết, xoè rộng — khác flat ở độ xoè' },
    sword:    { label: 'Cầm kiếm', curl: { Thumb: [0.7, 0.75, 0.6], Index: [0.8, 0.95, 0.85], Middle: [0.8, 0.95, 0.85], Ring: [0.8, 0.95, 0.85], Pinky: [0.8, 0.95, 0.85] }, spread: 0, thumbOpp: 15, wrist: 5, swingAmp: 25, note: 'Nắm chuôi kiếm, ngón cái khoá trên chuôi' },
    staff:    { label: 'Cầm gậy', curl: { Thumb: [0.6, 0.65, 0.5], Index: [0.6, 0.8, 0.75], Middle: [0.6, 0.8, 0.75], Ring: [0.6, 0.8, 0.75], Pinky: [0.6, 0.8, 0.75] }, spread: 0.1, thumbOpp: 20, wrist: 0, swingAmp: 30, note: 'Nắm lỏng hơn cầm kiếm — gậy trượt được trong tay khi xoay' },
    cup:      { label: 'Cầm chén', curl: { Thumb: [0.3, 0.4, 0.3], Index: [0.35, 0.55, 0.5], Middle: [0.35, 0.55, 0.5], Ring: [0.35, 0.55, 0.5], Pinky: [0.35, 0.55, 0.5] }, spread: 0.3, thumbOpp: 25, wrist: 8, swingAmp: 10, note: 'Lòng bàn tay ôm chén, ngón cái đỡ miệng chén' },
    box:      { label: 'Cầm hộp', curl: { Thumb: [0.25, 0.35, 0.25], Index: [0.3, 0.45, 0.4], Middle: [0.3, 0.45, 0.4], Ring: [0.3, 0.45, 0.4], Pinky: [0.3, 0.45, 0.4] }, spread: 0.5, thumbOpp: 30, wrist: 0, swingAmp: 10, note: 'Ngón mở vừa, xoè để ôm mặt hộp' },
    pinch:    { label: 'Kẹp (cái + trỏ)', curl: { Thumb: [0.35, 0.5, 0.4], Index: [0.3, 0.6, 0.5], Middle: [0.9, 1, 1], Ring: [0.95, 1, 1], Pinky: [0.95, 1, 1] }, spread: 0.2, thumbOpp: 35, wrist: 0, swingAmp: 5, note: 'Ngón cái + trỏ chụm kẹp, 3 ngón còn lại gập gọn' },
    point:    { label: 'Chỉ tay', curl: { Thumb: [0.5, 0.6, 0.5], Index: [0, 0, 0], Middle: [1, 1, 1], Ring: [1, 1, 1], Pinky: [1, 1, 1] }, spread: 0, thumbOpp: 10, wrist: 0, swingAmp: 15, note: 'Trỏ duỗi, 3 ngón gập, cái ôm giữ' },
    pray:     { label: 'Chắp tay cầu nguyện', curl: { Thumb: [0.1, 0.15, 0.1], Index: [0.05, 0.05, 0.05], Middle: [0.05, 0.05, 0.05], Ring: [0.05, 0.05, 0.05], Pinky: [0.05, 0.05, 0.05] }, spread: 0, thumbOpp: 0, wrist: 0, swingAmp: 0, note: 'Ngón duỗi, 2 bàn tay áp nhau (dùng kèm IK 2 tay về điểm giữa)' },
    claw:     { label: 'Tay vuốt (claw)', curl: { Thumb: [0.4, 0.7, 0.8], Index: [0.45, 0.85, 0.9], Middle: [0.45, 0.85, 0.9], Ring: [0.45, 0.85, 0.9], Pinky: [0.45, 0.85, 0.9] }, spread: 0.6, thumbOpp: 5, wrist: 0, swingAmp: 20, note: 'Đốt gốc gập ít, đốt giữa/ngọn móc sâu, xoè rộng' },
    hook:     { label: 'Móc (hook)', curl: { Thumb: [0.3, 0.8, 0.9], Index: [0.35, 0.9, 0.95], Middle: [0.35, 0.9, 0.95], Ring: [0.35, 0.9, 0.95], Pinky: [0.35, 0.9, 0.95] }, spread: 0.15, thumbOpp: 5, wrist: 0, swingAmp: 20, note: 'Ngón cong như móc câu để níu/kéo' },
    flat:     { label: 'Tay phẳng (flat)', curl: { Thumb: [0.05, 0.05, 0.05], Index: [0.05, 0.05, 0.05], Middle: [0.05, 0.05, 0.05], Ring: [0.05, 0.05, 0.05], Pinky: [0.05, 0.05, 0.05] }, spread: 0, thumbOpp: 0, wrist: 0, swingAmp: 15, note: 'Ngón duỗi SÁT nhau — khác open ở độ xoè = 0' },
    thumbsup: { label: 'Giơ ngón cái', curl: { Thumb: [0, 0, 0], Index: [1, 1, 1], Middle: [1, 1, 1], Ring: [1, 1, 1], Pinky: [1, 1, 1] }, spread: 0.2, thumbOpp: -15, wrist: 0, swingAmp: 10, note: '4 ngón nắm, cái duỗi thẳng lên (opp âm = dạng ra ngoài)' },
    pen:      { label: 'Cầm bút', curl: { Thumb: [0.4, 0.5, 0.4], Index: [0.5, 0.7, 0.6], Middle: [0.6, 0.7, 0.6], Ring: [0.9, 0.9, 0.9], Pinky: [0.95, 0.95, 0.95] }, spread: 0.15, thumbOpp: 30, wrist: 10, swingAmp: 5, note: 'Cái + trỏ + giữa kẹp bút, áp út/út gập gọn đỡ tay' },
  };
  const presetDef = name => PRESETS[name] || null;
  function presets() {
    return Object.entries(PRESETS).map(([key, d]) => ({ key, label: d.label, spread: d.spread, thumbOpp: d.thumbOpp, wrist: d.wrist, swingAmp: d.swingAmp, note: d.note,
      curlDeg: Object.fromEntries(Object.entries(d.curl).map(([f, v]) => [f, v.map(x => Math.round(x * 100) / 100)])) }));
  }
  /* góc cong kỳ vọng (độ) của 1 ngón theo preset — dùng cho kiểm thử ±5° */
  function expectedCurlDeg(sc, name, finger) {
    const d = PRESETS[name]; if (!d) return null;
    const max = (IKFK2.st(sc).fingerMax[cap(finger)] || [90, 100, 70]);
    return d.curl[cap(finger)].map((f, i) => +(f * max[i]).toFixed(1));
  }

  /* ---------------- gập từng đốt ---------------- */
  /* gập 1 ngón theo tỉ lệ từng đốt [gốc, giữa, ngọn] (0..1) + xoè; dùng trục gập
     khung bàn tay của IKFK2 (cùng trục cho cả 3 đốt, như setFingerCurl).
     v8 · Đội O — TUYỆT ĐỐI: về xoay nghỉ trước rồi mới áp giá trị đích (trước đây
     xoay CỘNG DỒN từ tư thế hiện tại: bấm fist 2 lần = cong gấp đôi, bấm open sau
     fist = không đổi gì vì cong 0° nên không xoay). Khớp được reset cũng tính vào
     `touched` vì tư thế của nó đã được đặt lại theo preset. */
  function applyCurlMap(p, side, finger, fracs, o = {}) {
    const sc = p.sc, fn = cap(finger), fc = IKFK2.fingerChains(sc)[side] || {};
    const ch = fc[fn];
    if (!ch) return { ok: false, joints: [], missing: [`ngón ${fn} ${side === 'L' ? 'trái' : 'phải'}`] };
    const f = Array.isArray(fracs) ? fracs : [fracs, fracs, fracs];
    const touched = [], missing = [];
    for (const j of ch) { p.r[j] = sc.nodes[j].r.slice(); p.t[j] = sc.nodes[j].t.slice(); touched.push(j); }
    // xoè trước (xoay đốt gốc quanh trục lòng bàn tay), gập sau — thứ tự như IKFK2
    if (o.spread) { const r = IKFK2.setFingerCurl(p, side, fn, 0, { spread: clamp01(o.spread) }); touched.push(...r.joints); missing.push(...(r.missing || [])); }
    const ca = IKFK2.curlAxis(sc, p, side, ch);
    if (!ca) return { ok: touched.length > 0, joints: [...new Set(touched)], missing: missing.concat([`không xác định được trục gập ngón ${fn} ${side === 'L' ? 'trái' : 'phải'}`]) };
    const bj = IKFK2.bendJoints(ch), max = (o.max || IKFK2.st(sc).fingerMax[fn] || [90, 100, 70]);
    bj.forEach((j, i) => { const ang = clamp01(f[i] ?? 0) * max[i];
      if (Math.abs(ang) > 1e-9) { POSE.rotateWorld(p, j, ca.axis, ang * M.D2R); touched.push(j); } });
    return { ok: true, joints: [...new Set(touched)], missing };
  }
  /* gập 1 ngón theo 1 tỉ lệ chung cho cả 3 đốt (đường tắt qua IKFK2).
     Xoè mặc định giữ theo state (không truyền thì không đổi xoè hiện tại). */
  function setCurl(p, side, finger, fracs, o = {}) {
    const sc = p.sc, touched = [], missing = [];
    for (const s of sidesOf(side)) {
      const names = finger === 'all' ? FINGERS : [cap(finger)];
      const spread = o.spread ?? st(sc).spread[s] ?? 0;
      for (const fn of names) { const r = applyCurlMap(p, s, fn, fracs, { spread }); touched.push(...r.joints); missing.push(...r.missing);
        if (r.ok) st(sc).curl[s][fn] = (Array.isArray(fracs) ? fracs : [fracs, fracs, fracs]).map(v => clamp01(v)); }
    }
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing };
  }
  /* chỉ xoè ngón (không đổi độ cong): 0 = khép sát, 1 = xoè hết (15° × hệ số ngón).
     Giữ nguyên độ cong hiện tại bằng cách đo rồi áp lại cùng spread mới
     (applyCurlMap đã tuyệt đối nên không cộng dồn xoè khi bấm nhiều lần). */
  function setSpread(p, side, spread01, o = {}) {
    const sc = p.sc, touched = [], missing = [];
    for (const s of sidesOf(side)) {
      const names = o.finger && o.finger !== 'all' ? [cap(o.finger)] : FINGERS;
      for (const fn of names) {
        const cur = fingerCurlAboutAxis(p, s, fn);
        const max = (IKFK2.st(sc).fingerMax[fn] || [90, 100, 70]);
        const fracs = cur.ok ? cur.angles.map((a, i) => clamp01(a / max[i])) : [0, 0, 0];
        const r = applyCurlMap(p, s, fn, fracs, { spread: clamp01(spread01) });
        touched.push(...r.joints); missing.push(...r.missing);
      }
      st(sc).spread[s] = clamp01(spread01);
    }
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing, spread: clamp01(spread01) };
  }

  /* ---------------- ngón cái đối xứng ---------------- */
  /* xoay gốc ngón cái quanh trục dài lòng bàn tay (hướng ngón giữa). Chiều xoay tự
     chọn: thử chiều làm đầu ngón cái đi về phía lòng bàn tay (giảm khoảng cách tới
     gốc ngón giữa) — đúng cả tay trái lẫn tay phải, không hard-code dấu theo bên. */
  function thumbOpposition(p, side, deg, o = {}) {
    const sc = p.sc, touched = [], missing = [], report = [];
    for (const s of sidesOf(side)) {
      const fc = IKFK2.fingerChains(sc)[s] || {}, ch = fc.Thumb;
      if (!ch) { missing.push(`ngón Thumb ${s === 'L' ? 'trái' : 'phải'}`); continue; }
      const W = POSE.world(p), R = SK.roles(sc);
      const tip = M.m4pos(W[ch[ch.length - 1]]), base = M.m4pos(W[ch[0]]);
      const palmC = fc.Middle ? M.m4pos(W[fc.Middle[0]]) : fc.Index ? M.m4pos(W[fc.Index[0]]) : (R['hand_' + s] != null ? M.m4pos(W[R['hand_' + s]]) : null);
      if (!palmC) { missing.push(`không xác định được lòng bàn tay ${s === 'L' ? 'trái' : 'phải'}`); continue; }
      const pd = IKFK2.palmDir(sc, p, s);
      let axis = null;
      if (pd.ok && pd.fdir) axis = pd.fdir;
      else if (R['lowerarm_' + s] != null && R['hand_' + s] != null) axis = M.norm(M.sub(M.m4pos(W[R['hand_' + s]]), M.m4pos(W[R['lowerarm_' + s]])));
      if (!axis || M.len(axis) < 1e-6) { missing.push(`không xác định được trục đối xứng ngón cái ${s === 'L' ? 'trái' : 'phải'}`); continue; }
      // Khử thành phần dọc trục gập của ngón cái: hướng ngón giữa không vuông góc
      // hẳn với trục gập ngón cái (ngón cái chếch ~40–60°), nên đối xứng 35° lẫn
      // ~6° vào góc gập đốt gốc. Trực giao hoá xong, phép đối xứng là xoay thuần
      // quanh trục ⊥ trục gập → đo góc cong không bị lẫn, đầu ngón vẫn đi về lòng bàn tay.
      const caTh = IKFK2.curlAxis(sc, p, s, ch);
      if (caTh) { const d = M.dot(axis, caTh.axis), ax2 = M.sub(axis, M.scl(caTh.axis, d)); if (M.len(ax2) > 1e-6) axis = M.norm(ax2); }
      const dBefore = M.dist(tip, palmC);
      const want = M.norm(M.sub(palmC, tip)), r = M.sub(tip, base);
      const sgn = M.dot(M.cross(axis, r), want) >= 0 ? 1 : -1;
      const ang = clampD(deg, -45, 45);
      POSE.rotateWorld(p, ch[0], axis, sgn * ang * M.D2R);
      touched.push(ch[0]); st(sc).thumbOpp[s] = ang;
      const W2 = POSE.world(p), dAfter = M.dist(M.m4pos(W2[ch[ch.length - 1]]), palmC);
      report.push({ side: s, deg: ang, tipDistBefore: +dBefore.toFixed(4), tipDistAfter: +dAfter.toFixed(4) });
    }
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing, report };
  }

  /* gập cổ tay hiện tại (°) — chiếu xoay tương đối của khớp tay lên trục gập
     (cùng phép tách twist như fingerCurlAboutAxis). CHÚ Ý: phép chiếu này lẫn
     cả xoay hướng do IK đặt khi trục gập gần song song trục xoay đó (vd. IK
     xoay nắm 45° yaw quanh Y, trục gập hòa thượng gần song song Y → đo được
     ~31° "gập" giả). wristFlex dùng state để phát hiện trường hợp này. */
  function wristFlexDeg(p, side) {
    const sc = p.sc, R = SK.roles(sc), h = R['hand_' + side];
    if (h == null) return null;
    const fc = IKFK2.fingerChains(sc)[side] || {}, ch = fc.Middle || fc.Index;
    if (!ch) return null;
    const prest = POSE.fromRest(sc);
    const ca = IKFK2.curlAxis(sc, prest, side, ch);
    if (!ca) return null;
    const W0 = SK.worldRest(sc);
    let q = M.qmul(M.qconj(sc.nodes[h].r), p.r[h]);
    if (q[3] < 0) q = q.map(v => -v);
    const aLocal = M.m3v(M.m3T(M.m4rot3(W0[h])), ca.axis);
    return 2 * Math.atan2(M.dot([q[0], q[1], q[2]], aLocal), q[3]) * M.R2D;
  }

  /* ---------------- gập cổ tay ---------------- */
  /* gập cổ tay quanh trục gập khung bàn tay (+ = gập về lòng bàn tay, kẹp ±30°).
     Không xoay quanh trục cẳng tay nên không tạo xoắn cổ tay (ARMS wrist_twist).
     v8 · Đội O — TUYỆT ĐỐI theo hiệu số đo được (trước đây xoay cộng dồn:
     preset có wrist 5–10° bấm 2 lần = 10–20°). Không reset khớp tay về nghỉ
     (giữ nguyên hướng cổ tay do IK đặt — vd. IKFK3 gọi applyPreset sau khi
     giải hướng nắm). Ngoại lệ: nếu gập đo được lệch state > 15° thì phép đo
     đã lẫn xoay hướng do IK đặt (AH check 4: IK xoay nắm 45° yaw → đo ~31°)
     nên xoay theo delta như v7 thay vì "sửa" ngược — tránh phá hướng nắm. */
  function wristFlex(p, side, deg, o = {}) {
    const sc = p.sc, touched = [], missing = [];
    for (const s of sidesOf(side)) {
      const fc = IKFK2.fingerChains(sc)[s] || {}, ch = fc.Middle || fc.Index;
      const R = SK.roles(sc), hand = R['hand_' + s];
      if (hand == null) { missing.push(`bàn tay ${s === 'L' ? 'trái' : 'phải'}`); continue; }
      let axis = null;
      if (ch) { const ca = IKFK2.curlAxis(sc, p, s, ch); if (ca) axis = ca.axis; }
      if (!axis) { const F = POSE.frontOf(sc); axis = M.norm(M.cross([0, 1, 0], F)); }
      const ang = clampD(deg, -30, 30);
      const cur = wristFlexDeg(p, s);
      const state = st(sc).wrist[s] ?? 0;
      // đo lẫn xoay IK (|cur − state| > 15°) → delta; ngược lại tuyệt đối theo hiệu số
      const dAng = (cur != null && Math.abs(cur - state) > 15) ? ang : ang - (cur == null ? 0 : cur);
      if (Math.abs(dAng) > 1e-9) { POSE.rotateWorld(p, hand, axis, dAng * M.D2R); touched.push(hand); }
      st(sc).wrist[s] = ang;
    }
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing };
  }

  /* ---------------- áp preset ---------------- */
  /* áp 1 kiểu tay cho 1 bên (hoặc cả 2). o: {grip 0..1, spread 0..1, thumbOpp °,
     wrist °} — không truyền thì lấy giá trị của preset; grip siết thêm:
     cong' = cong + grip×(1−cong) (grip=1 → nắm kín quanh đồ vật). */
  function applyPreset(p, side, name, o = {}) {
    const sc = p.sc, d = PRESETS[name];
    if (!d) return { ok: false, joints: [], missing: ['kiểu tay không có: ' + name] };
    const touched = [], missing = [];
    let lastGrip = 0, anyFingers = false;
    for (const s of sidesOf(side)) {
      const fc = IKFK2.fingerChains(sc)[s] || {};
      if (Object.keys(fc).length) anyFingers = true;
      const grip = clamp01(o.grip ?? st(sc).grip[s] ?? 0);
      const spread = clamp01(o.spread ?? d.spread);
      const opp = clampD(o.thumbOpp ?? d.thumbOpp, -45, 45);
      const wrist = clampD(o.wrist ?? d.wrist, -30, 30);
      lastGrip = grip;
      for (const fn of FINGERS) {
        const base = d.curl[fn] || [0, 0, 0];
        const eff = base.map(f => clamp01(f + grip * (1 - f)));
        const r = applyCurlMap(p, s, fn, eff, { spread });
        touched.push(...r.joints); missing.push(...r.missing);
      }
      if (opp) { const r = thumbOpposition(p, s, opp); touched.push(...r.joints); missing.push(...r.missing); }
      if (wrist) { const r = wristFlex(p, s, wrist); touched.push(...r.joints); missing.push(...r.missing); }
      lastGrip = grip;
      const S2 = st(sc);
      S2.preset[s] = name; S2.grip[s] = grip; S2.spread[s] = spread; S2.thumbOpp[s] = opp; S2.wrist[s] = wrist; S2.swingAmp[s] = d.swingAmp;
      S2.curl[s] = Object.fromEntries(FINGERS.map(fn => [fn, (d.curl[fn] || [0, 0, 0]).map(f => clamp01(f + grip * (1 - f)))]));
    }
    // v8 · Đội O: preset nay TUYỆT ĐỐI (applyCurlMap về nghỉ trước khi áp,
    // wristFlex xoay theo hiệu số) nên bấm lại / bấm preset khác đều ra đúng tư
    // thế đích; noop luôn false vì đặt lại khớp cũng là áp preset (khớp được
    // reset nằm trong `touched`).
    const noop = false;
    return { ok: touched.length > 0 || anyFingers, joints: [...new Set(touched)], missing, preset: name, noop,
      applied: { grip: lastGrip, spread: d.spread, thumbOpp: d.thumbOpp, wrist: d.wrist } };
  }
  /* độ siết khi cầm nắm (0–100%): siết chặt thì các ngón cong thêm quanh đồ vật.
     Áp lại kiểu tay đang chọn của bên đó với grip mới (mặc định 'sword' nếu chưa có). */
  function setGrip(p, side, grip01, o = {}) {
    const sc = p.sc, touched = [], missing = [];
    for (const s of sidesOf(side)) {
      const name = o.preset || st(sc).preset[s] || 'sword';
      const r = applyPreset(p, s, name, { grip: clamp01(grip01) });
      touched.push(...r.joints); missing.push(...r.missing);
    }
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing, grip: clamp01(grip01), gripPct: Math.round(clamp01(grip01) * 100) };
  }
  const getGrip = (sc, side) => st(sc).grip[side] ?? 0;

  /* ---------------- gương trái ↔ phải ---------------- */
  /* gương cả bàn tay: ngón (IKFK2.mirrorFingers) + cổ tay (lấy xoay bàn tay từ
     POSE.mirrorPose). Trả khớp đã chạm + ngón thiếu (rig hòa thượng chỉ có trỏ). */
  function mirrorHand(p, from) {
    const sc = p.sc, to = from === 'L' ? 'R' : 'L';
    const r = IKFK2.mirrorFingers(p, from);
    const touched = [...(r.joints || [])], missing = [...(r.missing || [])];
    const R = SK.roles(sc), m = POSE.mirrorPose(p);
    if (R['hand_' + to] != null) { p.r[R['hand_' + to]] = m.r[R['hand_' + to]]; p.t[R['hand_' + to]] = m.t[R['hand_' + to]]; touched.push(R['hand_' + to]); }
    else missing.push(`bàn tay ${to === 'L' ? 'trái' : 'phải'}`);
    const S2 = st(sc);
    if (S2.preset[from]) S2.preset[to] = S2.preset[from];
    S2.grip[to] = S2.grip[from]; S2.spread[to] = S2.spread[from]; S2.thumbOpp[to] = S2.thumbOpp[from]; S2.wrist[to] = S2.wrist[from];
    return { ok: touched.length > 0, joints: [...new Set(touched)], missing, from, to };
  }

  /* ---------------- đo ---------------- */
  function fingertipDist(p, side) {
    const sc = p.sc, W = POSE.world(p), fc = IKFK2.fingerChains(sc)[side] || {};
    const tips = {};
    for (const fn of Object.keys(fc)) tips[fn] = M.m4pos(W[fc[fn][fc[fn].length - 1]]);
    const names = Object.keys(tips);
    let min = Infinity, pair = null;
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const d = M.dist(tips[names[i]], tips[names[j]]);
      if (d < min) { min = d; pair = [names[i], names[j]]; }
    }
    return { ok: names.length >= 2, tips, min: min === Infinity ? null : min,
      pair, thumbIndex: tips.Thumb && tips.Index ? M.dist(tips.Thumb, tips.Index) : null };
  }
  /* xoắn cổ tay (độ) so với tư thế nghỉ — cùng công thức ARMS.measure (twistAbout) */
  function wristTwistDeg(p, side) {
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
  /* góc cong từng đốt đo CHIẾU LÊN TRỤC GẬP (twist extraction): tách góc gập thật
     khỏi xoè ngón / đối xứng ngón cái (2 phép xoay quanh trục VUÔNG GÓC với trục
     gập nên không lọt vào phép chiếu — chứng minh: twist(q_curl·q_opp, trục gập)
     = góc gập, chính xác). Dùng cho kiểm thử ±5°. Đo bằng fingerCurlAngles
     (góc quaternion toàn phần) sẽ cộng cả xoè/đối xứng vào đốt gốc (vd. open:
     Pinky[0] đo 18° dù cong 0° — đó là xoè 15°×1,2, không phải gập). */
  function fingerCurlAboutAxis(p, side, finger) {
    const sc = p.sc, ch = IKFK2.fingerChains(sc)[side]?.[cap(finger)];
    if (!ch) return { ok: false, missing: [`ngón ${cap(finger)} ${side === 'L' ? 'trái' : 'phải'}`] };
    const prest = POSE.fromRest(sc);
    const ca = IKFK2.curlAxis(sc, prest, side, ch);
    if (!ca) return { ok: false, missing: [`không xác định được trục gập ngón ${cap(finger)} ${side === 'L' ? 'trái' : 'phải'}`] };
    const W0 = SK.worldRest(sc);
    const angles = IKFK2.bendJoints(ch).map(j => {
      let q = M.qmul(M.qconj(sc.nodes[j].r), p.r[j]);
      if (q[3] < 0) q = q.map(v => -v);
      const aLocal = M.m3v(M.m3T(M.m4rot3(W0[j])), ca.axis);
      const ang = 2 * Math.atan2(M.dot([q[0], q[1], q[2]], aLocal), q[3]) * M.R2D;
      return +ang.toFixed(1);
    });
    return { ok: true, angles };
  }
  /* đo nhanh 1 bàn tay: góc cong từng ngón + khoảng cách đầu ngón + xoắn cổ tay */
  function checkHand(p, side) {
    const sc = p.sc, fc = IKFK2.fingerChains(sc)[side] || {};
    const curl = {}, missing = [];
    for (const fn of FINGERS) { const r = IKFK2.fingerCurlAngles(p, side, fn);
      if (r.ok) curl[fn] = r.angles.map(a => +a.toFixed(1)); else missing.push(...r.missing); }
    const tips = fingertipDist(p, side), tw = wristTwistDeg(p, side);
    return { side, fingers: Object.keys(fc), curl, tipMin: tips.min, tipPair: tips.pair,
      thumbIndex: tips.thumbIndex, wristTwist: tw == null ? null : +tw.toFixed(2), missing };
  }

  /* ---------------- vung tay ---------------- */
  /* vung tay cả clip.
     mode 'loco' (Walk/Run): tay vung ngược pha chân (công thức pha chân của
       ARMS.autoSwing), cổ tay trễ theo quán tính (EMA của pha vung, lag 0.35 như
       ARMS.fixAnim) + cổ tay vẩy tại mỗi điểm đổi chiều vung.
     mode 'attack': vòng cung vung khi đánh — tay đưa ra theo arc sin(πt) trên cả
       clip, cổ tay vẩy mạnh tại frame chạm đòn (impact 0..1, mặc định 0.7).
     o: {amp ° (mặc định 25), side 'L'|'R'|'both', lag 0..0.9 (mặc định 0.35),
         flickAmp ° (mặc định 12), chest (bool: kèm xoay ngực ngược chân IKFK2),
         impact 0..1, frame0/frame1 (đoạn clip áp vung, mặc định cả clip)}.
     Chỉ xoay quanh trục ngang (vung vai) + trục gập cổ tay — không xoắn cẳng tay. */
  function armSwing(sc, anim, o = {}) {
    const R = SK.roles(sc), n = anim.n;
    const sides = sidesOf(o.side || 'both').filter(s => R['upperarm_' + s] != null);
    if (!sides.length) return { ok: false, frames: 0, missing: ['không có xương cánh tay (upperarm_L/R)'] };
    const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F));
    const amp = (o.amp ?? 25) * M.D2R, lagK = o.lag ?? 0.35, flickAmp = (o.flickAmp ?? 12) * M.D2R;
    const k0 = o.frame0 ?? 0, k1 = o.frame1 ?? (n - 1);
    const fwdSign = s => (s === 'R' ? -1 : 1);
    // pha chân từng frame (ARMS.autoSwing): >0 = chân trái ra trước
    const phase = [];
    for (let k = 0; k < n; k++) { const p = POSE.sample(sc, anim, k), W = POSE.world(p);
      const legs = ['L', 'R'].map(s => R['upperleg_' + s] != null && R['lowerleg_' + s] != null
        ? M.dot(M.norm(M.sub(M.m4pos(W[R['lowerleg_' + s]]), M.m4pos(W[R['upperleg_' + s]]))), F) : 0);
      phase.push((legs[0] - legs[1]) / 2); }
    const maxPh = Math.max(...phase.map(Math.abs), 1e-6);
    // xung vẩy cổ tay tại điểm đổi chiều vung (loco) — lan 4 frame sau điểm đổi chiều
    const flick = new Float32Array(n);
    if ((o.mode || 'loco') === 'loco') {
      for (let k = 1; k < n - 1; k++) { const d0 = phase[k] - phase[k - 1], d1 = phase[k + 1] - phase[k];
        if (Math.sign(d0) !== Math.sign(d1) && Math.abs(phase[k]) > 0.4 * maxPh && Math.abs(d0) > 1e-6) {
          const dir = Math.sign(d0); // tay vẩy tiếp theo hướng vung vừa rồi
          for (let j = 0; j < 4 && k + j < n; j++) flick[k + j] += dir * flickAmp * Math.sin(Math.PI * (j + 1) / 5); } }
    } else { // attack: vẩy tại frame chạm đòn
      const ki = Math.round(k0 + (o.impact ?? 0.7) * (k1 - k0));
      for (let j = -3; j <= 3; j++) { const k = ki + j; if (k >= 0 && k < n) flick[k] += flickAmp * Math.exp(-(j * j) / 4); }
    }
    const armJ = [], handJ = [];
    for (const s of sides) { armJ.push(R['upperarm_' + s]); if (R['hand_' + s] != null) handJ.push(R['hand_' + s]); }
    const lag = { L: 0, R: 0 };
    let maxArm = 0, maxWrist = 0, flickFrames = 0;
    const fn = (p, k) => {
      if (k < k0 || k > k1) return;
      const t = (k - k0) / Math.max(1, k1 - k0);
      for (const s of sides) {
        const u = R['upperarm_' + s], h = R['hand_' + s];
        let armA = 0;
        if ((o.mode || 'loco') === 'loco') { armA = -fwdSign(s) * phase[k] * amp * 2; lag[s] += (1 - lagK) * (phase[k] - lag[s]); }
        else armA = fwdSign(s) * amp * Math.sin(Math.PI * t);
        if (Math.abs(armA) > 1e-9) { POSE.rotateWorld(p, u, lat, armA); maxArm = Math.max(maxArm, Math.abs(armA) * M.R2D); }
        if (h != null) {
          let wrist = 0;
          if ((o.mode || 'loco') === 'loco') wrist = (lag[s] - phase[k]) * amp * 2 * 0.6; // trễ: tay đi sau cánh tay
          wrist += flick[k] * M.R2D; // xung vẩy (độ)
          wrist = clampD(wrist, -30, 30);
          if (Math.abs(wrist) > 1e-9) {
            const fc = IKFK2.fingerChains(sc)[s] || {}, ch = fc.Middle || fc.Index;
            let ax = lat; if (ch) { const ca = IKFK2.curlAxis(sc, p, s, ch); if (ca) ax = ca.axis; }
            // v8 · Đội O: bỏ thành phần dọc trục cẳng tay khỏi trục vẩy — trục
            // gập nghiêng theo ngón cong nghỉ (x ≈ −0,28 dọc cẳng tay) nên xoay
            // quanh nó rò xoắn cẳng tay (Z loco: xoắn 0° → 6,3° > 5°); chỉ giữ
            // phần gập thuần (vuông góc cẳng tay). Tính sau khi xoay cánh tay
            // ở frame này để đúng trục cẳng tay hiện tại.
            const lo = R['lowerarm_' + s];
            if (lo != null) {
              const Wc = POSE.world(p);
              const fa = M.norm(M.sub(M.m4pos(Wc[h]), M.m4pos(Wc[lo])));
              const ax2 = M.sub(ax, M.scl(fa, M.dot(ax, fa)));
              if (M.len(ax2) > 1e-6) ax = M.norm(ax2);
            }
            POSE.rotateWorld(p, h, ax, wrist * M.D2R); maxWrist = Math.max(maxWrist, Math.abs(wrist));
            if (Math.abs(flick[k]) > 1e-6) flickFrames++;
          }
        }
      }
    };
    IKFK2.applyClip(sc, anim, fn, [...armJ, ...handJ]);
    let chestTwist = 0;
    if (o.chest) { const r = IKFK2.chestCounter(sc, anim, { amp: o.chestAmp ?? 15 }); chestTwist = r.maxTwist || 0; }
    return { ok: true, frames: k1 - k0 + 1, mode: o.mode || 'loco', sides,
      maxArmDeg: +maxArm.toFixed(1), maxWristDeg: +maxWrist.toFixed(1), flickFrames, chestTwist: +chestTwist.toFixed(1) };
  }

  /* ---------------- ghi vào clip / xuất kiểm chứng ---------------- */
  /* nướng kiểu tay đang chọn (state) vào mọi frame của clip, rồi kẹp ngón vào
     giới hạn IKFK2. o: {side, preset (ghi đè state), grip, spread, thumbOpp, wrist} */
  function bakeToClip(sc, anim, o = {}) {
    const sides = sidesOf(o.side || 'both'), touched = new Set(), missing = [];
    for (const s of sides) {
      const name = o.preset || st(sc).preset[s];
      if (!name) { missing.push(`tay ${s === 'L' ? 'trái' : 'phải'} chưa chọn kiểu tay`); continue; }
      const js = [];
      IKFK2.applyClip(sc, anim, (p) => {
        const r = applyPreset(p, s, name, { grip: o.grip ?? st(sc).grip[s] ?? 0,
          spread: o.spread ?? st(sc).spread[s] ?? PRESETS[name].spread,
          thumbOpp: o.thumbOpp ?? st(sc).thumbOpp[s] ?? PRESETS[name].thumbOpp,
          wrist: o.wrist ?? st(sc).wrist[s] ?? PRESETS[name].wrist });
        js.push(...r.joints); missing.push(...r.missing);
        IKFK2.clampFingers(sc, p, s);
      }, sc.joints);
      js.forEach(j => touched.add(j));
    }
    return { ok: touched.size > 0, frames: anim.n, joints: [...touched], missing: [...new Set(missing)] };
  }
  /* nướng 1 kiểu tay vào cả clip (không cần state trước) */
  function bakePresetToClip(sc, anim, side, name, o = {}) {
    if (!PRESETS[name]) return { ok: false, frames: 0, joints: [], missing: ['kiểu tay không có: ' + name] };
    const S2 = st(sc);
    for (const s of sidesOf(side)) S2.preset[s] = name;
    return bakeToClip(sc, anim, { ...o, side, preset: name });
  }
  /* đo góc cong từng đốt trên scene đã đọc lại từ BVH — khớp theo TÊN xương
     (fallback khi SK.roles không nhận ra rig BVH đọc lại). */
  function measureCurlByName(sc2, anim2, side, finger) {
    const sideRe = side === 'L' ? /left|_l\b|\.l$|_L\b/i : /right|_r\b|\.r$|_R\b/i;
    const fnRe = new RegExp(finger, 'i');
    const js = sc2.nodes.map((nd, j) => ({ nd, j }))
      .filter(({ nd }) => fnRe.test(nd.name) && sideRe.test(nd.name) && !/end|tip|nub/i.test(nd.name))
      .sort((a, b) => a.nd.name.localeCompare(b.nd.name)).slice(0, 3).map(x => x.j);
    if (!js.length) return { ok: false, missing: [`không tìm thấy ngón ${finger} ${side} trong BVH đọc lại`] };
    const p = POSE.sample(sc2, anim2, 0);
    const angles = js.map(j => { const q = M.qmul(M.qconj(sc2.nodes[j].r), p.r[j]); return +(2 * Math.acos(M.clamp(Math.abs(q[3]), 0, 1)) * M.R2D).toFixed(1); });
    return { ok: true, angles };
  }
  /* kiểm chứng bake → xuất BVH → đọc lại: góc ngón sau vòng đi/về phải khớp
     góc kỳ vọng của preset trong ±5° (sai số làm tròn Euler BVH ~ <1°). */
  function exportCheck(sc, anim, o = {}) {
    const name = o.preset || st(sc).preset[o.side || 'L'] || 'fist';
    const side = o.side || 'L';
    const exp = {};
    for (const fn of FINGERS) exp[fn] = expectedCurlDeg(sc, name, fn);
    let text;
    try { text = BVH.write(sc, anim, { scale: o.scale ?? 100 }); }
    catch (e) { return { ok: false, preset: name, error: 'BVH.write lỗi: ' + e.message }; }
    let sc2;
    try { sc2 = BVH.parse(text); }
    catch (e) { return { ok: false, preset: name, error: 'BVH.parse lỗi: ' + e.message }; }
    const anim2 = sc2.anims[0];
    const got = {}, missing = [];
    let maxErr = 0, worstJoint = '';
    for (const fn of FINGERS) {
      let r = null;
      try { r = fingerCurlAboutAxis(POSE.sample(sc2, anim2, 0), side, fn); } catch (e) { r = null; }
      if (!r || !r.ok) { try { r = IKFK2.fingerCurlAngles(POSE.sample(sc2, anim2, 0), side, fn); } catch (e) { r = null; } }
      if (!r || !r.ok) r = measureCurlByName(sc2, anim2, side, fn);
      if (!r.ok) { missing.push(...(r.missing || [])); continue; }
      got[fn] = r.angles.map(a => +a.toFixed(1));
      exp[fn].forEach((e, i) => { if (r.angles[i] != null) { const de = Math.abs(r.angles[i] - e); if (de > maxErr) { maxErr = de; worstJoint = fn + '[' + i + ']'; } } });
    }
    return { ok: maxErr <= 5 && !missing.length, preset: name, side, bvhBytes: text.length,
      frames: anim2.n, expected: exp, got, missing, maxErrDeg: +maxErr.toFixed(2), worstJoint };
  }

  /* ---------------- tự kiểm ---------------- */
  function mkCheck(name, stt, value, detail) { return { name, st: stt, value, detail: detail || '' }; }
  /* Chạy trên rig chibi đủ ngón (RIG.build fingers:true) + rig hòa thượng nếu có.
     Không sửa clip gốc của user: mọi phép đo làm trên bản sao pose/clip. */
  function selfCheck(o = {}) {
    const checks = [];
    const push = (name, cond, value, detail) => checks.push(mkCheck(name, cond ? 'PASS' : 'FAIL', value, detail));
    let sc = null;
    try { sc = chibiRig('mixamo'); }
    catch (e) { checks.push(mkCheck('Dựng rig chibi đủ ngón (RIG.build fingers:true)', 'FAIL', e.message)); }
    if (sc) {
      const d = IKFK2.describe(sc);
      push('Rig chibi đủ 10 ngón (5 ngón × 2 tay)', d.fingerCount === 10, d.fingerCount + ' ngón', 'trái: ' + d.fingers.L.join(',') + ' · phải: ' + d.fingers.R.join(','));
      // 1 · từng preset: góc cong đúng ±5°
      for (const name of Object.keys(PRESETS)) {
        const p = POSE.fromRest(sc);
        const r = applyPreset(p, 'L', name);
        if (!r.ok) { checks.push(mkCheck(`Preset ${name}: áp được trên chibi`, 'FAIL', 'không khớp nào chạm', (r.missing || []).join('; '))); continue; }
        let worst = 0, worstF = '';
        for (const fn of FINGERS) { const got = fingerCurlAboutAxis(p, 'L', fn);
          if (!got.ok) continue;
          const exp = expectedCurlDeg(sc, name, fn);
          got.angles.forEach((a, i) => { const e = Math.abs(a - exp[i]); if (e > worst) { worst = e; worstF = fn + '[' + i + ']'; } }); }
        push(`Preset ${name}: góc cong đúng ±5°`, worst <= 5, 'lệch tối đa ' + worst.toFixed(1) + '°', worstF);
        const tips = fingertipDist(p, 'L');
        push(`Preset ${name}: đầu ngón không xuyên nhau (cách nhau > 2 mm)`, tips.min == null || tips.min > 0.002, tips.min == null ? '—' : (tips.min * 1000).toFixed(1) + ' mm', tips.pair ? tips.pair.join('–') : '');
        const tw = wristTwistDeg(p, 'L');
        push(`Preset ${name}: cổ tay không xoắn quá ngưỡng ARMS (WARN 25°)`, tw == null || Math.abs(tw) < 25, tw == null ? '—' : Math.abs(tw).toFixed(1) + '°');
      }
      // 2 · gương L↔R
      { const p = POSE.fromRest(sc); applyPreset(p, 'L', 'pinch');
        const before = {}; for (const fn of FINGERS) before[fn] = fingerCurlAboutAxis(p, 'L', fn).angles;
        const r = mirrorHand(p, 'L');
        let worst = 0; for (const fn of FINGERS) { const got = fingerCurlAboutAxis(p, 'R', fn);
          if (!got.ok) continue; got.angles.forEach((a, i) => { worst = Math.max(worst, Math.abs(a - before[fn][i])); }); }
        push('Gương L→R (preset pinch): góc ngón phải khớp trái ±5°', r.ok && worst <= 5, 'lệch tối đa ' + worst.toFixed(1) + '°', (r.missing || []).join('; ')); }
      // 3 · ngón cái đối xứng: đầu ngón cái xích lại gần lòng bàn tay
      { const p = POSE.fromRest(sc); applyPreset(p, 'L', 'cup');
        const W = POSE.world(p), fc = IKFK2.fingerChains(sc).L, R = SK.roles(sc);
        const palmJ = fc.Middle ? fc.Middle[0] : fc.Index ? fc.Index[0] : R.hand_L;
        const palmC = M.m4pos(W[palmJ]);
        const d0 = M.dist(M.m4pos(W[fc.Thumb[fc.Thumb.length - 1]]), palmC);
        thumbOpposition(p, 'L', 30);
        const W2 = POSE.world(p);
        const d1 = M.dist(M.m4pos(W2[fc.Thumb[fc.Thumb.length - 1]]), palmC);
        push('Ngón cái đối xứng 30°: đầu ngón cái xích lại lòng bàn tay', d1 < d0, ((d0 - d1) * 1000).toFixed(1) + ' mm', `trước ${(d0 * 1000).toFixed(0)} mm → sau ${(d1 * 1000).toFixed(0)} mm`); }
      // 4 · độ siết: grip 100% cong hơn grip 0%
      { const p0 = POSE.fromRest(sc); applyPreset(p0, 'L', 'staff', { grip: 0 });
        const a0 = fingerCurlAboutAxis(p0, 'L', 'Index').angles[0];
        const p1 = POSE.fromRest(sc); setGrip(p1, 'L', 1, { preset: 'staff' });
        const a1 = fingerCurlAboutAxis(p1, 'L', 'Index').angles[0];
        push('Độ siết 0% → 100% (staff): ngón trỏ cong thêm', a1 > a0 + 5, `${a0.toFixed(1)}° → ${a1.toFixed(1)}°`); }
      // 5 · vung tay + bake + xuất BVH đọc lại
      try {
        // clip đi bộ tổng hợp: chân vung ±20° theo sin để có pha chân thật.
        // (RIG.romAnim không vung chân — pha ≈ 0 nên armSwing không có gì để theo;
        // xoắn cổ tay của ROM cũng là baseline của ROM, không phải do vung tay.)
        const walk = POSE.restAnim(sc, 60, 30, 'WalkSynth');
        const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F));
        const R = SK.roles(sc);
        for (let k = 0; k < walk.n; k++) {
          const p = POSE.sample(sc, walk, k);
          const a = 20 * Math.sin(2 * Math.PI * k / walk.n) * M.D2R;
          if (R.upperleg_L != null) POSE.rotateWorld(p, R.upperleg_L, lat, a);
          if (R.upperleg_R != null) POSE.rotateWorld(p, R.upperleg_R, lat, -a);
          POSE.writeFrame(walk, k, p);
        }
        const m0 = ARMS.measure(sc, walk);
        const tw0 = Math.max(...Object.values(m0.sides).map(s => s.twistRange));
        const r0 = armSwing(sc, walk, { mode: 'loco', amp: 25 });
        const m1 = ARMS.measure(sc, walk);
        const tw1 = Math.max(...Object.values(m1.sides).map(s => s.twistRange));
        push('Vung tay loco cả clip (đi bộ tổng hợp): vung theo nhịp chân, xoắn cổ tay không tăng quá 5°', r0.ok && r0.maxArmDeg > 10 && (tw1 - tw0) < 5, `vung tối đa ${r0.maxArmDeg}° · xoắn ${tw0.toFixed(1)}° → ${tw1.toFixed(1)}°`, r0.flickFrames + ' frame vẩy cổ tay');
        const r1 = armSwing(sc, walk, { mode: 'attack', amp: 40, side: 'R' });
        push('Vung tay attack (vòng cung + vẩy lúc chạm đòn)', r1.ok && r1.maxArmDeg > 30, `vung tối đa ${r1.maxArmDeg}°`, r1.flickFrames + ' frame vẩy');
        // bake + xuất BVH trên clip nghỉ (không phải ROM — ROM đã cong ngón sẵn ở
        // frame 0 nên đo sau bake sẽ cộng cả cong ROM, không phải lỗi vòng đi/về).
        // grip:0 tường minh — bước kiểm độ siết trước đó đã đặt state.grip=1,
        // không truyền grip thì bake sẽ lấy grip state (ngón gập kín, lệch tới 20°).
        const rest = POSE.restAnim(sc, 30, 30, 'PoseSword');
        const rb = bakePresetToClip(sc, rest, 'L', 'sword', { grip: 0 });
        push('Bake preset sword → FK cả clip', rb.ok && rb.frames === rest.n, rb.frames + ' frame · ' + rb.joints.length + ' khớp', (rb.missing || []).join('; '));
        const ec = exportCheck(sc, rest, { preset: 'sword', side: 'L' });
        push('Xuất BVH → đọc lại: góc ngón sword khớp ±5°', ec.ok, 'lệch tối đa ' + (ec.maxErrDeg != null ? ec.maxErrDeg : '?') + '° · BVH ' + (ec.bvhBytes / 1024).toFixed(0) + ' KB', (ec.missing || []).join('; ') || (ec.error || ''));
      } catch (e) { checks.push(mkCheck('Vung tay / bake / xuất BVH (chibi)', 'FAIL', e.message)); }
    }
    // 6 · rig hòa thượng (chỉ có ngón trỏ): preset áp được từng ngón còn thiếu một cách graceful
    try {
      const A = (typeof window !== 'undefined' && window.BVHAPP) ? window.BVHAPP : null;
      const monk = A && A.monkScene ? A.monkScene() : null;
      if (monk) {
        const d = IKFK2.describe(monk);
        push('Rig hòa thượng: chỉ có ngón trỏ 2 bên (đúng giới hạn đã biết)', d.fingers.L.join(',') === 'Index' && d.fingers.R.join(',') === 'Index', 'trái: ' + d.fingers.L.join(',') + ' · phải: ' + d.fingers.R.join(','));
        const p = POSE.fromRest(monk);
        const r = applyPreset(p, 'both', 'fist');
        const idx = IKFK2.fingerCurlAngles(p, 'L', 'Index');
        push('Preset fist trên hòa thượng: ngón trỏ gập đúng, ngón thiếu báo rõ, không crash', r.ok && idx.ok && idx.angles[0] > 80 && r.missing.length >= 8,
          `trỏ L ${idx.angles.map(a => a.toFixed(0)).join('/')}° · thiếu ${r.missing.length} ngón`, r.missing.slice(0, 4).join('; ') + '…');
        const pm = POSE.fromRest(monk);
        const rm = mirrorHand(pm, 'L');
        push('Gương ngón L→R trên hòa thượng (chỉ có trỏ)', rm.ok, rm.joints.length + ' khớp', (rm.missing || []).join('; '));
      } else checks.push(mkCheck('Rig hòa thượng (MONK_GLB_B64)', 'INFO', 'chưa nhúng — bỏ qua, chỉ kiểm chibi'));
    } catch (e) { checks.push(mkCheck('Rig hòa thượng', 'FAIL', e.message)); }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }
  /* đẩy hàng kiểm thử vào bảng TESTS (nhóm 'P') — đội test gọi từ 11_tests.js */
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('P', 'HAND2.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('P', 'Tay mở rộng · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('P', 'Tay mở rộng · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'HAND2.selfCheck()'));
  }

  return { PRESETS, FINGERS, st, chibiRig, presets, presetDef, expectedCurlDeg,
    applyCurlMap, setCurl, setSpread, thumbOpposition, wristFlex,
    applyPreset, setGrip, getGrip, mirrorHand,
    fingertipDist, wristTwistDeg, checkHand, fingerCurlAboutAxis,
    armSwing, bakeToClip, bakePresetToClip, exportCheck,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.HAND2 = HAND2;
