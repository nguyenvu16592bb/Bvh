"use strict";
/* ===================================================================================
   22_parts.js — BỘ PHẬN CƠ THỂ: phân biệt Đầu · Thân · Tay · Chân · Phụ kiện (tách trái / phải → 7 vùng)
   Xương: theo vai trò (SK.roles) → lan xuống con cháu → tên (tai, tóc, đuôi, cánh, vũ khí, tràng hạt, vạt áo…) →
   hình học (độ cao + lệch ngang) cho rig lạ. Đỉnh mesh: bộ phận có tổng weight lớn nhất.
   Dùng cho: tô màu / ẩn / cô lập trong viewport, thống kê, bắt rò weight giữa bộ phận (tay ↔ chân, trái ↔ phải),
   ghép clip theo bộ phận (thân trên clip A + chân clip B), đóng băng / phóng đại / làm mượt / soi gương 1 bộ phận,
   đo độ hoạt động + rung từng bộ phận, định nghĩa bộ phận riêng (gán tay) lưu theo tên xương.
   =================================================================================== */
const PARTS = (() => {
  const LIST = ['head', 'torso', 'arm_L', 'arm_R', 'leg_L', 'leg_R', 'extra'];
  const REGION = { head: 'head', torso: 'torso', arm_L: 'arm', arm_R: 'arm', leg_L: 'leg', leg_R: 'leg', extra: 'extra' };
  const REGIONS = ['head', 'torso', 'arm', 'leg', 'extra'];
  const NAME = { head: 'Đầu', torso: 'Thân', arm_L: 'Tay trái', arm_R: 'Tay phải', leg_L: 'Chân trái', leg_R: 'Chân phải', extra: 'Phụ kiện', arm: 'Tay', leg: 'Chân' };
  const COL = { head: [1, 0.82, 0.25], torso: [0.35, 0.8, 0.45], arm_L: [0.25, 0.7, 1], arm_R: [1, 0.45, 0.3], leg_L: [0.45, 0.4, 1], leg_R: [1, 0.35, 0.75], extra: [0.7, 0.7, 0.72] };
  const EXTRA_RE = /tail|duoi|wing|canh|weapon|sword|kiem|staff|gậy|gay|bead|trang_?hat|rosary|robe|skirt|cape|cloak|vat_?ao|prop|acc|bag|hat\b|helmet|shield|ribbon|chain/i;
  const HEAD_RE = /head|neck|jaw|eye|ear|hair|brow|lip|tongue|teeth|nose|cheek|toc|tai\b|mat\b/i;
  const ROLE = r => /^(head|neck)$/.test(r) ? 'head' : /^(hips|spine|chest)$/.test(r) ? 'torso' : /^(shoulder|upperarm|lowerarm|hand)_([LR])$/.test(r) ? 'arm_' + r.slice(-1) : /^(upperleg|lowerleg|foot|toe)_([LR])$/.test(r) ? 'leg_' + r.slice(-1) : null;
  /* phân loại xương */
  /* rig không có tên chuẩn: phân theo cấu trúc cây — cột sống = nhánh vươn cao nhất; nhánh rẽ đi xuống = chân, ngang = tay; trên điểm rẽ tay = đầu */
  function topo(sc) { if (!sc.joints.length) return { part: new Map(), why: new Map() }; /* file chưa rig: không có gốc để leo cây (trước đây roots rỗng → root undefined → kids(root) đọc .children của undefined) */
    const W = SK.worldRest(sc), js = new Set(sc.joints), part = new Map(), why = new Map(); const kids = j => sc.nodes[j].children.filter(c => js.has(c)); const y = j => M.m4pos(W[j])[1];
    const sub = new Map(); const walk = j => { let n = 1, top = y(j), lo = y(j), sx = M.m4pos(W[j])[0], cnt = 1; for (const c of kids(j)) { const r = walk(c); n += r.n; top = Math.max(top, r.top); lo = Math.min(lo, r.lo); sx += r.sx; cnt += r.cnt; } const o = { n, top, lo, sx, cnt }; sub.set(j, o); return o; };
    const roots = sc.joints.filter(j => !js.has(sc.nodes[j].parent)); roots.forEach(walk); let root = roots.reduce((a, b) => sub.get(b).n > sub.get(a).n ? b : a, roots[0]);
    while (kids(root).length === 1 && sub.get(kids(root)[0]).n > 3 && kids(kids(root)[0]).length <= 1 && sub.get(root).n === sub.get(kids(root)[0]).n + 1 && y(kids(root)[0]) < y(root) + 1e-9) root = kids(root)[0];
    const spine = [root]; for (let j = root; kids(j).length;) { j = kids(j).reduce((a, b) => sub.get(b).top > sub.get(a).top ? b : a); spine.push(j); }
    const x0 = M.m4pos(W[root])[0]; let armBranch = -1; const branches = [];
    spine.forEach((j, i) => { for (const c of kids(j)) { if (c === spine[i + 1]) continue; const b = sub.get(c); const down = b.lo < y(j) - 0.25 * (sub.get(root).top - sub.get(root).lo); const mx = b.sx / b.cnt - x0; branches.push({ c, i, kind: down ? 'leg' : Math.abs(mx) > 1e-6 ? 'arm' : 'extra', side: mx > 0 ? 'L' : 'R' }); } });
    for (const b of branches) if (b.kind === 'arm') armBranch = Math.max(armBranch, b.i);
    spine.forEach((j, i) => { part.set(j, armBranch >= 0 && i > armBranch ? 'head' : 'torso'); why.set(j, 'cấu trúc: cột sống'); });
    const fill = (j, p) => { part.set(j, p); why.set(j, 'cấu trúc: nhánh'); kids(j).forEach(c => fill(c, p)); };
    for (const b of branches) fill(b.c, b.kind === 'extra' ? (b.i > armBranch && armBranch >= 0 ? 'head' : 'extra') : b.kind + '_' + b.side);
    for (const j of sc.joints) if (!part.has(j)) { part.set(j, 'torso'); why.set(j, 'gốc'); } return { part, why }; }
  function classify(sc) { const R = SK.roles(sc); if (R.hips == null || ['upperarm_L', 'upperarm_R', 'upperleg_L', 'upperleg_R'].some(r => R[r] == null)) { const t = topo(sc); const ov = sc.partOverride || {}; for (const j of sc.joints) if (ov[sc.nodes[j].name]) t.part.set(j, ov[sc.nodes[j].name]); return t; }
    const part = new Map(), why = new Map(); const ov = sc.partOverride || {}; const W = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const hipP = R.hips != null ? M.m4pos(W[R.hips]) : [0, 0.5 * H, 0]; const groundY = SK.height(sc).lo ?? 0;
    for (const [r, j] of Object.entries(R)) { const p = ROLE(r); if (p && j != null) { part.set(j, p); why.set(j, 'vai trò ' + r); } }
    const js = new Set(sc.joints); const kids = j => sc.nodes[j].children.filter(c => js.has(c));
    // lan từ trên xuống: con của chi → cùng chi; con của thân: theo tên (đầu / phụ kiện) hoặc giữ thân
    const order = []; const roots = sc.joints.filter(j => !js.has(sc.nodes[j].parent)); const st = [...roots]; while (st.length) { const j = st.shift(); order.push(j); st.push(...kids(j)); }
    for (const j of order) { if (ov[sc.nodes[j].name]) { part.set(j, ov[sc.nodes[j].name]); why.set(j, 'gán tay'); continue; } if (part.has(j)) continue; const nm = sc.nodes[j].name, par = sc.nodes[j].parent, pp = js.has(par) ? part.get(par) : null;
      if (EXTRA_RE.test(nm)) { part.set(j, 'extra'); why.set(j, 'tên phụ kiện'); continue; }
      if (pp && pp !== 'torso') { part.set(j, pp); why.set(j, 'con của ' + NAME[pp].toLowerCase()); continue; }
      if (HEAD_RE.test(nm)) { part.set(j, 'head'); why.set(j, 'tên đầu'); continue; }
      if (pp === 'torso') { // nhánh lạ mọc từ thân: xương có con nằm thấp dưới hông / lệch ngang mạnh → phụ kiện, còn lại thân
        const p = M.m4pos(W[j]); const side = SK.sideOf(nm); if (Math.abs(p[0] - hipP[0]) > 0.18 * H && !side) { part.set(j, 'extra'); why.set(j, 'lệch ngang'); continue; }
        part.set(j, kids(j).length || /spine|chest|pelvis|root|hip/i.test(nm) ? 'torso' : 'extra'); why.set(j, 'nhánh thân'); continue; }
      // không vai trò, không cha: hình học
      const p = M.m4pos(W[j]), y = (p[1] - groundY) / H, dx = p[0] - hipP[0], sd = dx > 0.04 * H ? 'L' : dx < -0.04 * H ? 'R' : null; let g;
      if (y > 0.82) g = 'head'; else if (y < 0.42 && sd) g = 'leg_' + sd; else if (Math.abs(dx) > 0.14 * H && y > 0.45 && sd) g = 'arm_' + sd; else g = 'torso'; part.set(j, g); why.set(j, 'hình học'); }
    // nút gốc trên hông (Armature / root) = thân
    for (const j of sc.joints) if (!part.has(j)) { part.set(j, 'torso'); why.set(j, 'gốc'); }
    return { part, why }; }
  function apply(sc, o = {}) { const { part } = classify(sc); sc._parts = part; sc._jk = new Map(sc.joints.map((j, k) => [j, k])); const hidden = sc._partHidden || new Set(); const pc = new Float32Array(sc.joints.length * 4);
    sc.joints.forEach((j, k) => { const p = part.get(j), c = COL[p]; pc.set([c[0], c[1], c[2], hidden.has(p) ? 0 : 1], k * 4); }); sc._partCol = pc; sc._partHide = hidden.size > 0; sc._partVer = (sc._partVer || 0) + 1; sc._partMode = 'v6'; return part; }
  const partsOf = sc => sc._parts || apply(sc);
  const bonesOf = (sc, p) => sc.joints.filter(j => partsOf(sc).get(j) === p || REGION[partsOf(sc).get(j)] === p);
  function setHidden(sc, set) { sc._partHidden = new Set(set); apply(sc); }
  function isolate(sc, p) { setHidden(sc, LIST.filter(x => x !== p && REGION[x] !== p)); }
  /* đỉnh → bộ phận */
  function vertexParts(sc, m) { const part = partsOf(sc); const nv = m.pos.length / 3, out = new Uint8Array(nv), mix = new Float32Array(nv); const idx = Object.fromEntries(LIST.map((p, i) => [p, i]));
    for (let v = 0; v < nv; v++) { const acc = new Float32Array(LIST.length); for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= 0) continue; const j = sc.joints[m.jnt[v * 4 + c]]; acc[idx[part.get(j)] ?? 1] += w; }
      let b = 0; for (let i = 1; i < acc.length; i++) if (acc[i] > acc[b]) b = i; out[v] = b; mix[v] = 1 - acc[b]; } return { part: out, mix }; }
  /* thống kê */
  function stats(sc) { const part = partsOf(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1, res = {}; for (const p of LIST) res[p] = { bones: 0, verts: 0, area: 0, ymin: Infinity, ymax: -Infinity, mixed: 0, chain: 0 };
    for (const j of sc.joints) { const r = res[part.get(j)]; r.bones++; const pp = sc.nodes[j].parent; if (part.get(pp) === part.get(j)) r.chain += M.dist(M.m4pos(W[j]), M.m4pos(W[pp])); }
    let tv = 0, ta = 0; for (const m of sc.meshes) { const { P } = RIG.restPN(sc, m); const { part: vp, mix } = vertexParts(sc, m); const nv = P.length / 3; tv += nv;
      for (let v = 0; v < nv; v++) { const r = res[LIST[vp[v]]]; r.verts++; if (mix[v] > 0.2) r.mixed++; r.ymin = Math.min(r.ymin, P[v * 3 + 1]); r.ymax = Math.max(r.ymax, P[v * 3 + 1]); }
      for (let t = 0; t < m.idx.length; t += 3) { const a = m.idx[t], b = m.idx[t + 1], c = m.idx[t + 2]; const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], pcc = [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]]; const ar = 0.5 * M.len(M.cross(M.sub(pb, pa), M.sub(pcc, pa)));
        res[LIST[vp[a]]].area += ar; ta += ar; } }
    for (const p of LIST) { const r = res[p]; r.vertShare = tv ? r.verts / tv : 0; r.areaShare = ta ? r.area / ta : 0; r.height = r.verts ? (r.ymax - r.ymin) / H : 0; r.chain /= H; } return res; }
  /* rò weight: cặp bộ phận không được dính nhau (tay↔chân, trái↔phải, đầu↔chân) */
  const FORBID = (a, b) => { if (a === b) return false; const ra = REGION[a], rb = REGION[b]; if ((ra === 'arm' && rb === 'leg') || (ra === 'leg' && rb === 'arm')) return true; if ((ra === 'head' && rb === 'leg') || (ra === 'leg' && rb === 'head')) return true;
    if (ra === rb && (ra === 'arm' || ra === 'leg')) return true; if ((a.endsWith('_L') && b.endsWith('_R')) || (a.endsWith('_R') && b.endsWith('_L'))) return true; return false; };
  /* đỉnh sát đường giữa (|x − hông| < tol·H) được phép trộn trái/phải (vạt áo, đáy quần) */
  function midOK(sc, m, tol = 0.06) { const R = SK.roles(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1; const x0 = R.hips != null ? M.m4pos(W[R.hips])[0] : 0; const { P } = RIG.restPN(sc, m); const nv = P.length / 3, ok = new Uint8Array(nv); for (let v = 0; v < nv; v++) ok[v] = Math.abs(P[v * 3] - x0) < tol * H ? 1 : 0; return ok; }
  const sideOnly = (a, b) => REGION[a] === REGION[b] && a !== b;
  function leaks(sc, thr = 0.02) { const part = partsOf(sc); const out = []; let n = 0; sc.meshes.forEach((m, mi) => { const { part: vp } = vertexParts(sc, m); const nv = m.pos.length / 3; const mid = midOK(sc, m);
      for (let v = 0; v < nv; v++) { const own = LIST[vp[v]]; let bad = 0; const who = new Set(); for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= thr) continue; const p = part.get(sc.joints[m.jnt[v * 4 + c]]); if (FORBID(own, p) && !(mid[v] && sideOnly(own, p))) { bad += w; who.add(p); } }
        if (bad > 0) { n++; if (out.length < 2000) out.push({ mi, v, own, bad, who: [...who] }); } } }); return { count: n, list: out }; }
  function fixLeaks(sc, thr = 0.0) { const part = partsOf(sc); let n = 0; for (const m of sc.meshes) { const { part: vp } = vertexParts(sc, m); const nv = m.pos.length / 3; const mid = midOK(sc, m);
      for (let v = 0; v < nv; v++) { const own = LIST[vp[v]]; let s = 0, hit = false; for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; const p = part.get(sc.joints[m.jnt[v * 4 + c]]); if (w > thr && FORBID(own, p) && !(mid[v] && sideOnly(own, p))) { m.wgt[v * 4 + c] = 0; hit = true; } s += m.wgt[v * 4 + c]; }
        if (hit) { n++; if (s > 1e-9) for (let c = 0; c < 4; c++) m.wgt[v * 4 + c] /= s; } } } if (n) { sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; } return n; }
  /* ================= PHÂN VÙNG CON · v8 Đội R =================
     5 loại chính Đầu · Cổ · Tay · Chân · Thân, 28 vùng con (tay/chân tách trái/phải).
     - Xương → vùng con: theo vai trò (SK.roles) → theo tên (tóc/râu/mũ, ngón) → lan xuống
       xương con → hình học (rig lạ: chia đoạn theo chuỗi xương dài nhất).
     - Đỉnh → vùng con: xương trội trong vùng v6 của đỉnh (xương có weight lớn nhất mà
       thuộc đúng vùng v6 đó — khớp quy tắc v6), rồi hiệu chỉnh hình học cho Đầu/Thân/Cổ:
       · mũ: y > đỉnh đầu + 0,005·H (hòa thượng = 0, đo thật: không đỉnh nào vượt đỉnh đầu)
       · cổ: dải y [cổ − 0,03·H, đầu], trước/sau chia theo z của xương cổ (hòa thượng 20/10)
       · thân: y < vai cột sống → hông; còn lại trước/sau chia theo z đường cột sống
         (ngực = trước + trên ngực, bụng = trước + dưới ngực, lưng = sau)
       · tóc/râu: CHỈ theo tên xương/mesh (tóc, râu, mũ) — hình học không tách được
         tóc khỏi sọ trên mesh liền khối: đo thật, góc hộp sọ chibi có ρ tới 1,51 và
         cằm trước tới z +0,30 nên mọi ngưỡng “vỏ ngoài” đều nhận nhầm mặt thành râu/tóc.
         Hòa thượng trọc → tóc = râu = 0 đỉnh, báo rõ, không bịa.
     - Vùng con dùng chung xương (gáy ↔ trước cổ, lưng ↔ ngực/bụng): xương vẫn tính cho
       vùng chính; vùng dùng chung lấy cùng tập xương khi ghép clip/gương/xuất.
     - Tương thích v6: mọi vùng con có đúng 1 vùng cha (SUB_PARENT); tổng đỉnh các vùng
       con của 1 vùng v6 = đúng số đỉnh vùng v6 đó; PARTS.leaks / fixLeaks không đổi. */
  const TYPES = ['head', 'neck', 'arm', 'leg', 'torso'];
  const TYPE_NAME = { head: 'Đầu', neck: 'Cổ', arm: 'Tay', leg: 'Chân', torso: 'Thân' };
  const SUB = ['head_face', 'head_hair', 'head_beard', 'head_hat', 'neck_front', 'neck_back',
    'arm_shoulder_L', 'arm_upper_L', 'arm_fore_L', 'arm_hand_L', 'arm_fingers_L',
    'arm_shoulder_R', 'arm_upper_R', 'arm_fore_R', 'arm_hand_R', 'arm_fingers_R',
    'leg_thigh_L', 'leg_calf_L', 'leg_foot_L', 'leg_toes_L',
    'leg_thigh_R', 'leg_calf_R', 'leg_foot_R', 'leg_toes_R',
    'torso_chest', 'torso_belly', 'torso_back', 'torso_hips'];
  const SUBLIST = SUB.concat(['extra']);
  const SUB_IDX = Object.fromEntries(SUBLIST.map((s, i) => [s, i]));
  const SUB_PARENT = { head_face: 'head', head_hair: 'head', head_beard: 'head', head_hat: 'head', neck_front: 'head', neck_back: 'head',
    arm_shoulder_L: 'arm_L', arm_upper_L: 'arm_L', arm_fore_L: 'arm_L', arm_hand_L: 'arm_L', arm_fingers_L: 'arm_L',
    arm_shoulder_R: 'arm_R', arm_upper_R: 'arm_R', arm_fore_R: 'arm_R', arm_hand_R: 'arm_R', arm_fingers_R: 'arm_R',
    leg_thigh_L: 'leg_L', leg_calf_L: 'leg_L', leg_foot_L: 'leg_L', leg_toes_L: 'leg_L',
    leg_thigh_R: 'leg_R', leg_calf_R: 'leg_R', leg_foot_R: 'leg_R', leg_toes_R: 'leg_R',
    torso_chest: 'torso', torso_belly: 'torso', torso_back: 'torso', torso_hips: 'torso' };
  const SUB_TYPE = {}; for (const s of SUB) SUB_TYPE[s] = s.startsWith('head_') ? 'head' : s.startsWith('neck_') ? 'neck' : s.startsWith('arm_') ? 'arm' : s.startsWith('leg_') ? 'leg' : 'torso';
  const SUB_NAME = { head_face: 'Mặt', head_hair: 'Tóc', head_beard: 'Râu', head_hat: 'Mũ', neck_front: 'Trước cổ', neck_back: 'Gáy',
    arm_shoulder_L: 'Vai trái', arm_upper_L: 'Cánh tay trái', arm_fore_L: 'Cẳng tay trái', arm_hand_L: 'Bàn tay trái', arm_fingers_L: 'Ngón tay trái',
    arm_shoulder_R: 'Vai phải', arm_upper_R: 'Cánh tay phải', arm_fore_R: 'Cẳng tay phải', arm_hand_R: 'Bàn tay phải', arm_fingers_R: 'Ngón tay phải',
    leg_thigh_L: 'Đùi trái', leg_calf_L: 'Cẳng chân trái', leg_foot_L: 'Bàn chân trái', leg_toes_L: 'Ngón chân trái',
    leg_thigh_R: 'Đùi phải', leg_calf_R: 'Cẳng chân phải', leg_foot_R: 'Bàn chân phải', leg_toes_R: 'Ngón chân phải',
    torso_chest: 'Ngực', torso_belly: 'Bụng', torso_back: 'Lưng', torso_hips: 'Hông' };
  const SUB_COL = { head_face: [1, 0.82, 0.25], head_hair: [0.45, 0.3, 0.15], head_beard: [0.85, 0.85, 0.85], head_hat: [0.65, 0.25, 0.85],
    neck_front: [1, 0.62, 0.35], neck_back: [0.8, 0.45, 0.12],
    arm_shoulder_L: [0.25, 0.7, 1], arm_upper_L: [0.15, 0.5, 0.9], arm_fore_L: [0.45, 0.8, 1], arm_hand_L: [0.75, 0.9, 1], arm_fingers_L: [0.95, 0.97, 1],
    arm_shoulder_R: [1, 0.45, 0.3], arm_upper_R: [0.9, 0.3, 0.2], arm_fore_R: [1, 0.65, 0.45], arm_hand_R: [1, 0.85, 0.7], arm_fingers_R: [1, 0.95, 0.9],
    leg_thigh_L: [0.45, 0.4, 1], leg_calf_L: [0.35, 0.3, 0.85], leg_foot_L: [0.6, 0.55, 1], leg_toes_L: [0.8, 0.78, 1],
    leg_thigh_R: [1, 0.35, 0.75], leg_calf_R: [0.85, 0.25, 0.6], leg_foot_R: [1, 0.55, 0.85], leg_toes_R: [1, 0.75, 0.9],
    torso_chest: [0.35, 0.8, 0.45], torso_belly: [0.2, 0.62, 0.32], torso_back: [0.6, 0.88, 0.62], torso_hips: [0.12, 0.45, 0.25] };
  const SUB_DEFAULT = { head: 'head_face', torso: 'torso_belly', arm_L: 'arm_upper_L', arm_R: 'arm_upper_R', leg_L: 'leg_thigh_L', leg_R: 'leg_thigh_R', extra: null };
  const FINGER_RE = /index|middle|ring|pinky|thumb|finger/i;
  const HAIR_RE = /hair|toc\b|tóc/i, BEARD_RE = /beard|goatee|moustache|mustache|râu/i, HAT_RE = /hat|helmet|\bmu\b|nón/i;
  const FACE_BONE_RE = /jaw|eye|ear|nose|mouth|lip|brow|cheek|face/i;
  const mirrorSubId = s => /_L$/.test(s) ? s.slice(0, -1) + 'R' : /_R$/.test(s) ? s.slice(0, -1) + 'L' : s;
  /* xương → vùng con (cache theo _partVer của v6: đổi gán tay → apply() tăng _partVer → tính lại) */
  function subClassify(sc) {
    if (sc._subParts && sc._subCacheVer === sc._partVer) return { sub: sc._subParts, why: sc._subWhy, jointSet: sc._subJointSet };
    const { part } = classify(sc); const R = SK.roles(sc); const W = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const sub = new Map(), why = new Map(); const put = (j, s, w) => { sub.set(j, s); why.set(j, w); };
    const y = j => j != null ? M.m4pos(W[j])[1] : null;
    const ROLE_SUB = { head: 'head_face', neck: 'neck_front', hips: 'torso_hips', spine: 'torso_belly', chest: 'torso_chest',
      shoulder_L: 'arm_shoulder_L', upperarm_L: 'arm_upper_L', lowerarm_L: 'arm_fore_L', hand_L: 'arm_hand_L',
      shoulder_R: 'arm_shoulder_R', upperarm_R: 'arm_upper_R', lowerarm_R: 'arm_fore_R', hand_R: 'arm_hand_R',
      upperleg_L: 'leg_thigh_L', lowerleg_L: 'leg_calf_L', foot_L: 'leg_foot_L', toe_L: 'leg_toes_L',
      upperleg_R: 'leg_thigh_R', lowerleg_R: 'leg_calf_R', foot_R: 'leg_foot_R', toe_R: 'leg_toes_R' };
    for (const [r, j] of Object.entries(R)) if (j != null && ROLE_SUB[r]) put(j, ROLE_SUB[r], 'vai trò ' + r);
    // tên tóc/râu/mũ ghi đè vai trò (xương “HeadHair” vẫn mang vai trò head)
    for (const j of sc.joints) { const nm = sc.nodes[j].name;
      if (HAIR_RE.test(nm)) put(j, 'head_hair', 'tên tóc'); else if (BEARD_RE.test(nm)) put(j, 'head_beard', 'tên râu'); else if (HAT_RE.test(nm)) put(j, 'head_hat', 'tên mũ'); }
    // ngón: theo tên; không có tên thì xương con của bàn tay có tên ngón
    for (const j of sc.joints) { const nm = sc.nodes[j].name; if (!FINGER_RE.test(nm)) continue; const sd = SK.sideOf(nm) || (sc.nodes[j].parent != null ? (sub.get(sc.nodes[j].parent) || '').slice(-1) : '');
      if (sd === 'L' || sd === 'R') put(j, 'arm_fingers_' + sd, 'tên ngón'); }
    const js = new Set(sc.joints); const kids = j => sc.nodes[j].children.filter(c => js.has(c));
    const order = []; const roots = sc.joints.filter(j => !js.has(sc.nodes[j].parent)); const st = [...roots]; while (st.length) { const j = st.shift(); order.push(j); st.push(...kids(j)); }
    // lan xuống con (cha trước con sau): chi/bàn tay/đầu kế thừa; thân/cổ không kế thừa (chia theo cao độ)
    for (const j of order) { if (sub.has(j)) continue; const par = sc.nodes[j].parent, ps = js.has(par) ? sub.get(par) : null, pp = js.has(par) ? part.get(par) : null;
      if (ps && (ps.startsWith('arm_') || ps.startsWith('leg_'))) { put(j, ps, 'con của ' + SUB_NAME[ps]); continue; }
      if (ps && ps.startsWith('head_')) { put(j, FACE_BONE_RE.test(sc.nodes[j].name) ? 'head_face' : ps, 'con của đầu'); continue; }
      if (pp === 'head' && ps === 'neck_front') { put(j, FACE_BONE_RE.test(sc.nodes[j].name) ? 'head_face' : 'neck_front', 'con của cổ'); continue; }
      if (part.get(j) === 'extra') continue; }
    // thân còn lại: chia theo cao độ giữa hông và ngực (xương cột sống không vai trò, vd Spine1 → ngực)
    const hipsY = y(R.hips), chestY = y(R.chest); const tLo = hipsY ?? 0, tHi = chestY ?? (tLo + 0.3 * H);
    for (const j of sc.joints) { if (sub.has(j) || part.get(j) !== 'torso') continue; const yy = M.m4pos(W[j])[1];
      if (yy <= tLo + 0.02 * H) put(j, 'torso_hips', 'thân dưới'); else put(j, yy < (tLo + tHi) / 2 ? 'torso_belly' : 'torso_chest', 'cao độ thân'); }
    // đầu còn lại (rig lạ): xương đầu thấp nhất → cổ, còn lại → mặt
    const headBones = sc.joints.filter(j => part.get(j) === 'head' && !sub.has(j)).sort((a, b) => M.m4pos(W[a])[1] - M.m4pos(W[b])[1]);
    headBones.forEach((j, i) => put(j, i === 0 && headBones.length > 1 ? 'neck_front' : 'head_face', 'hình học đầu'));
    // tay/chân còn lại (rig lạ, không vai trò): chia đoạn theo chuỗi xương dài nhất của nhánh
    const hasRoles = ['upperarm_L', 'upperarm_R', 'upperleg_L', 'upperleg_R'].some(r => R[r] != null);
    if (!hasRoles) for (const p of ['arm_L', 'arm_R', 'leg_L', 'leg_R']) {
      const bones = sc.joints.filter(j => part.get(j) === p && !sub.has(j)); if (!bones.length) continue;
      const bset = new Set(bones); const root = bones.find(j => !bset.has(sc.nodes[j].parent)) || bones[0];
      const chain = [root]; for (let cur = root; ;) { const nx = kids(cur).filter(c => bset.has(c)).sort((a, b) => subChainLen(b) - subChainLen(a))[0]; if (nx == null) break; chain.push(nx); cur = nx; }
      function subChainLen(j) { let n = 0; for (const c of kids(j)) if (bset.has(c)) n = Math.max(n, 1 + subChainLen(c)); return n; }
      const frac = new Map(chain.map((j, i) => [j, chain.length > 1 ? i / (chain.length - 1) : 0]));
      const fill = (j, f0, d) => { if (!frac.has(j)) frac.set(j, Math.min(1, f0 + 0.08 * d)); kids(j).filter(c => bset.has(c)).forEach(c => fill(c, frac.get(j), d + 1)); };
      chain.forEach(j => fill(j, frac.get(j), 0));
      const sd = p.slice(-1), isArm = p.startsWith('arm');
      for (const j of bones) { const f = frac.get(j) ?? 0; const s = isArm ? (f < 0.3 ? 'arm_shoulder_' : f < 0.55 ? 'arm_upper_' : f < 0.8 ? 'arm_fore_' : f < 0.92 ? 'arm_hand_' : 'arm_fingers_') + sd
        : (f < 0.35 ? 'leg_thigh_' : f < 0.7 ? 'leg_calf_' : f < 0.88 ? 'leg_foot_' : 'leg_toes_') + sd; put(j, s, 'hình học nhánh'); } }
    // gán tay v6 (partOverride) mà lệch vùng cha → về vùng con mặc định của vùng v6 đó
    for (const j of sc.joints) { const s = sub.get(j); if (s && SUB_PARENT[s] !== part.get(j)) { const d = SUB_DEFAULT[part.get(j)]; if (d) put(j, d, 'gán tay v6'); else sub.delete(j); } }
    // tập xương theo vùng con: vùng dùng chung (gáy, lưng) lấy cùng xương với vùng chính
    const jointSet = new Map(SUB.map(s => [s, new Set()]));
    for (const j of sc.joints) { const s = sub.get(j); if (s) jointSet.get(s).add(j); }
    for (const j of jointSet.get('neck_front')) jointSet.get('neck_back').add(j);
    for (const j of jointSet.get('torso_chest')) jointSet.get('torso_back').add(j);
    for (const j of jointSet.get('torso_belly')) jointSet.get('torso_back').add(j);
    sc._subParts = sub; sc._subWhy = why; sc._subJointSet = jointSet; sc._subCacheVer = sc._partVer;
    return { sub, why, jointSet }; }
  const subPartsOf = sc => subClassify(sc).sub;
  const subJointSet = (sc, s) => subClassify(sc).jointSet.get(s) || new Set();
  /* mốc hình học cho phân vùng con theo đỉnh (tính 1 lần / lần gọi, từ vai trò + tư thế nghỉ) */
  function subAnchors(sc) {
    const R = SK.roles(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1; const part = partsOf(sc);
    const yj = p => sc.joints.filter(j => part.get(j) === p).map(j => M.m4pos(W[j])[1]);
    const headYs = yj('head');
    const hatBone = j => /hat|helmet|\bmu\b|nón/i.test(sc.nodes[j].name) || /hair|toc\b|tóc/i.test(sc.nodes[j].name);
    const headNoHat = sc.joints.filter(j => part.get(j) === 'head' && !hatBone(j)).map(j => M.m4pos(W[j])[1]);
    const topY = headNoHat.length ? Math.max(...headNoHat) : (R.head != null ? M.m4pos(W[R.head])[1] + 0.35 * H : 0.85 * H);
    const headY = R.head != null ? M.m4pos(W[R.head])[1] : (headYs.length ? topY - 0.35 * H : 0.85 * H);
    const neckY = R.neck != null ? M.m4pos(W[R.neck])[1] : (headYs.length ? Math.min(...headYs) : headY - 0.03 * H);
    const neckZ = R.neck != null ? M.m4pos(W[R.neck])[2] : (R.head != null ? M.m4pos(W[R.head])[2] : 0);
    const hipsY = R.hips != null ? M.m4pos(W[R.hips])[1] : 0.5 * H;
    const spineY = R.spine != null ? M.m4pos(W[R.spine])[1] : hipsY + 0.1 * H;
    const chestY = R.chest != null ? M.m4pos(W[R.chest])[1] : spineY + 0.2 * H;
    const zAt = j => j != null ? M.m4pos(W[j])[2] : 0;
    const pts = [[hipsY, zAt(R.hips)], [spineY, zAt(R.spine)], [chestY, zAt(R.chest)], [neckY, neckZ]].sort((a, b) => a[0] - b[0]);
    const spineZ = yy => { if (yy <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (yy <= pts[i][0]) { const d = pts[i][0] - pts[i - 1][0]; if (d < 1e-9) return pts[i][1]; const t = (yy - pts[i - 1][0]) / d; return pts[i - 1][1] + t * (pts[i][1] - pts[i - 1][1]); } return pts[pts.length - 1][1]; };
    return { H, topY, headY, neckY, neckZ, hipsY, spineY, chestY, spineZ }; }
  /* đỉnh → vùng con (chỉ số vào SUBLIST; 'extra' cho vùng phụ kiện) */
  function vertexSubs(sc, m) {
    const part = partsOf(sc), sub = subPartsOf(sc), jointSet = subClassify(sc).jointSet;
    const { part: vp } = vertexParts(sc, m); const { P } = RIG.restPN(sc, m); const A = subAnchors(sc);
    const nv = m.pos.length / 3, out = new Uint8Array(nv), mix = new Float32Array(nv);
    const acc = new Float32Array(SUBLIST.length);
    for (let v = 0; v < nv; v++) {
      const reg = LIST[vp[v]]; acc.fill(0);
      let dom = -1, dw = -1, anyW = 0;
      for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= 0) continue; const j = sc.joints[m.jnt[v * 4 + c]]; const s = sub.get(j); if (s) acc[SUB_IDX[s]] += w;
        if (part.get(j) === reg && w > dw) { dw = w; dom = j; } anyW += w; }
      let s;
      if (reg === 'extra') s = 'extra';
      else if (dom < 0 || anyW <= 0) s = SUB_DEFAULT[reg];
      else s = sub.get(dom) || SUB_DEFAULT[reg];
      const x = P[v * 3], yy = P[v * 3 + 1], z = P[v * 3 + 2];
      if (reg === 'head' && s !== 'extra') {
        if (yy > A.topY + 0.005 * A.H) s = 'head_hat';
        else if (yy >= A.neckY - 0.03 * A.H && yy <= A.headY) s = z > A.neckZ ? 'neck_front' : 'neck_back';
      } else if (reg === 'torso') {
        if (yy < A.spineY) s = 'torso_hips';
        else if (z < A.spineZ(yy)) s = 'torso_back';
        else if (yy < A.chestY) s = 'torso_belly';
        else s = 'torso_chest';
      }
      out[v] = SUB_IDX[s]; let inside = 0; const set = jointSet.get(s);
      if (set) for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > 0 && set.has(sc.joints[m.jnt[v * 4 + c]])) inside += w; }
      mix[v] = 1 - inside; }
    return { sub: out, mix }; }
  /* thống kê theo vùng con (+ 'extra' ngoài 5 loại) */
  function subStats(sc) {
    const sub = subPartsOf(sc), res = {}; for (const s of SUBLIST) res[s] = { bones: 0, verts: 0, mixed: 0, ymin: Infinity, ymax: -Infinity };
    for (const j of sc.joints) { const s = sub.get(j); if (s) res[s].bones++; else res.extra.bones++; }
    for (const m of sc.meshes) { const { P } = RIG.restPN(sc, m); const { sub: vs, mix } = vertexSubs(sc, m); const nv = P.length / 3;
      for (let v = 0; v < nv; v++) { const r = res[SUBLIST[vs[v]]]; r.verts++; if (mix[v] > 0.2) r.mixed++; r.ymin = Math.min(r.ymin, P[v * 3 + 1]); r.ymax = Math.max(r.ymax, P[v * 3 + 1]); } }
    return res; }
  /* hộp bao từng vùng con theo đỉnh (tư thế nghỉ) — dùng để focus camera / nhãn */
  function subBoxes(sc) {
    const out = {}; for (const m of sc.meshes) { const { P } = RIG.restPN(sc, m); const { sub: vs } = vertexSubs(sc, m); const nv = P.length / 3;
      for (let v = 0; v < nv; v++) { const s = SUBLIST[vs[v]]; const q = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; const b = out[s] || (out[s] = { min: q.slice(), max: q.slice(), c: [0, 0, 0], n: 0 });
        for (let i = 0; i < 3; i++) { b.min[i] = Math.min(b.min[i], q[i]); b.max[i] = Math.max(b.max[i], q[i]); b.c[i] += q[i]; } b.n++; } }
    for (const s in out) out[s].c = M.scl(out[s].c, 1 / out[s].n); return out; }
  /* rò weight mức vùng con: vùng cha bị cấm (FORBID v6) → rò; cùng vùng cha khác vùng con
     (tay ↔ cẳng tay) là pha trộn bình thường, không tính. Vẫn giữ ngoại lệ đường giữa. */
  function leaksSub(sc, thr = 0.02) {
    const part = partsOf(sc), sub = subPartsOf(sc); const out = []; let n = 0; const byPair = {}, byType = {};
    sc.meshes.forEach((m, mi) => { const { sub: vs } = vertexSubs(sc, m); const nv = m.pos.length / 3; const mid = midOK(sc, m);
      for (let v = 0; v < nv; v++) { const own = SUBLIST[vs[v]]; let bad = 0; const who = new Set();
        for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= thr) continue; const j = sc.joints[m.jnt[v * 4 + c]]; const fs = sub.get(j) || 'extra'; const fp = SUB_PARENT[fs] || 'extra';
          if (FORBID(SUB_PARENT[own] || 'extra', fp) && !(mid[v] && sideOnly(SUB_PARENT[own] || 'extra', fp))) { bad += w; who.add(fs); } }
        if (bad > 0) { n++; for (const wsub of who) { const k = own + ' ← ' + wsub; byPair[k] = (byPair[k] || 0) + 1; const tk = (SUB_TYPE[own] || own) + ' ← ' + (SUB_TYPE[wsub] || wsub); byType[tk] = (byType[tk] || 0) + 1; }
          if (out.length < 2000) out.push({ mi, v, own, bad, who: [...who] }); } } });
    return { count: n, byPair, byType, list: out }; }
  /* gỡ rò weight chỉ trong 1 vùng con (cùng luật FORBID v6, không động đỉnh ngoài vùng) */
  function fixLeaksSub(sc, s, thr = 0.0) {
    const part = partsOf(sc); const si = SUB_IDX[s]; if (si == null) return 0; let n = 0;
    for (const m of sc.meshes) { const { part: vp } = vertexParts(sc, m); const { sub: vs } = vertexSubs(sc, m); const nv = m.pos.length / 3; const mid = midOK(sc, m);
      for (let v = 0; v < nv; v++) { if (vs[v] !== si) continue; const own = LIST[vp[v]]; let sm = 0, hit = false;
        for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; const p = part.get(sc.joints[m.jnt[v * 4 + c]]); if (w > thr && FORBID(own, p) && !(mid[v] && sideOnly(own, p))) { m.wgt[v * 4 + c] = 0; hit = true; } sm += m.wgt[v * 4 + c]; }
        if (hit) { n++; if (sm > 1e-9) for (let c = 0; c < 4; c++) m.wgt[v * 4 + c] /= sm; } } }
    if (n) { sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; } return n; }
  /* bảng tổng hợp 5 loại: đỉnh / xương riêng / đỉnh rò / trạng thái */
  function typeSummary(sc) {
    const st = subStats(sc), lk = leaksSub(sc); const res = {};
    for (const t of TYPES) res[t] = { verts: 0, bones: 0, leaks: 0, status: 'OK' };
    const boneSet = {}; TYPES.forEach(t => boneSet[t] = new Set());
    for (const j of sc.joints) { const s = subPartsOf(sc).get(j); if (s) boneSet[SUB_TYPE[s]].add(j); }
    for (const s of SUB) { res[SUB_TYPE[s]].verts += st[s].verts; }
    for (const t of TYPES) res[t].bones = boneSet[t].size;
    for (const k of Object.keys(lk.byType)) { const t = k.split(' ← ')[0]; if (res[t]) res[t].leaks += lk.byType[k]; }
    for (const t of TYPES) if (res[t].leaks > 0) res[t].status = 'WARN';
    res.extra = { verts: st.extra.verts, bones: st.extra.bones, leaks: 0, status: st.extra.verts ? 'INFO' : 'OK' };
    return res; }
  /* độ hoạt động từng vùng con (xương tính cho vùng con chính của nó) */
  function subActivity(sc, anim) {
    const sub = subPartsOf(sc), fps = anim.fps || 30, res = {}; for (const s of SUB) res[s] = { speed: 0, jerk: 0, n: 0, peakJoint: null, peak: 0 };
    const P = []; for (let k = 0; k < anim.n; k++) P.push(POSE.sample(sc, anim, k));
    for (const j of sc.joints) { const s = sub.get(j); if (!s) continue; const r = res[s]; let sm = 0, a = 0;
      for (let k = 1; k < P.length; k++) { sm += M.qangle(P[k - 1].r[j], P[k].r[j]); if (k > 1) { const w1 = M.qangle(P[k - 2].r[j], P[k - 1].r[j]), w2 = M.qangle(P[k - 1].r[j], P[k].r[j]); a += Math.abs(w2 - w1); } }
      const sp = P.length > 1 ? sm / (P.length - 1) * fps * M.R2D : 0; r.speed += sp; r.jerk += P.length > 2 ? a / (P.length - 2) * fps * fps * M.R2D : 0; r.n++; if (sp > r.peak) { r.peak = sp; r.peakJoint = sc.nodes[j].name; } }
    for (const s of SUB) if (res[s].n) { res[s].speed /= res[s].n; res[s].jerk /= res[s].n; } return res; }
  /* weight trong 1 vùng con: xương nào ảnh hưởng bao nhiêu (để xem/sửa weight riêng) */
  function subWeightStats(sc, s) {
    const si = SUB_IDX[s]; if (si == null) return { verts: 0, bones: [] }; const set = subJointSet(sc, s); const acc = new Map(); let verts = 0;
    for (const m of sc.meshes) { const { sub: vs } = vertexSubs(sc, m); const nv = m.pos.length / 3;
      for (let v = 0; v < nv; v++) { if (vs[v] !== si) continue; verts++;
        for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= 0) continue; const j = sc.joints[m.jnt[v * 4 + c]]; const e = acc.get(j) || { joint: j, name: sc.nodes[j].name, sum: 0, n: 0, max: 0 }; e.sum += w; e.n++; e.max = Math.max(e.max, w); acc.set(j, e); } } }
    const bones = [...acc.values()].sort((a, b) => b.sum - a.sum).map(e => ({ ...e, avg: verts ? e.sum / verts : 0, own: set.has(e.joint) }));
    return { verts, bones }; }
  /* lọc danh sách cọ vẽ [[mesh, đỉnh, falloff]] chỉ giữ đỉnh trong vùng con — cọ live
     (13_ui_rig.js, TOOLS.paint) chạy trong IIFE khác nên chưa nối trực tiếp được: điều
     phối viên cần 1 dòng hook ở đó gọi PARTS.filterPaintVerts; hàm này đã sẵn sàng. */
  function filterPaintVerts(sc, s, verts) {
    const si = SUB_IDX[s]; if (si == null) return verts; const cache = new Map();
    return verts.filter(([mi, v]) => { if (!cache.has(mi)) cache.set(mi, vertexSubs(sc, sc.meshes[mi]).sub); return cache.get(mi)[v] === si; }); }
  /* ---------- màu / ẩn / cô lập theo vùng con (mức khớp — renderer tô/ẩn theo khớp trội) ----------
     Giới hạn trung thực: vùng dùng chung xương (gáy, lưng) không có khớp riêng nên ẩn/cô lập
     chúng không ẩn được đỉnh (xem INTEGRATION-R.md); các vùng còn lại ẩn đúng theo khớp. */
  function applySub(sc) { const sub = subPartsOf(sc), part = partsOf(sc); const hidden = sc._subHidden || new Set(); const pc = new Float32Array(sc.joints.length * 4);
    sc.joints.forEach((j, k) => { const s = sub.get(j), c = (s && SUB_COL[s]) || COL[part.get(j)]; pc.set([c[0], c[1], c[2], s && hidden.has(s) ? 0 : 1], k * 4); });
    sc._partCol = pc; sc._partHide = hidden.size > 0; sc._partVer = (sc._partVer || 0) + 1; sc._partMode = 'sub'; return sub; }
  function setSubHidden(sc, set) { sc._subHidden = new Set(set); applySub(sc); }
  function isolateSub(sc, s) { setSubHidden(sc, SUB.filter(x => x !== s)); }
  /* gương animation 1 vùng: sel = vùng v6 ('arm'/'leg') | vùng con ('arm_hand_L') | loại ('arm') */
  function mirrorPart(sc, anim, sel, from = 'L', o = {}) {
    if (!anim) return 0; const to = from === 'L' ? 'R' : 'L'; let tgt;
    if (sel === 'arm' || sel === 'leg') tgt = jointsIn(sc, [sel + '_' + to]);
    else if (SUB.includes(sel)) { const ms = mirrorSubId(sel); if (ms === sel) return 0; tgt = [...subJointSet(sc, ms)]; }
    else if (TYPES.includes(sel)) tgt = sc.joints.filter(j => { const s = subPartsOf(sc).get(j); return s && SUB_TYPE[s] === sel && s.endsWith('_' + to); });
    else tgt = jointsIn(sc, [sel]);
    if (!tgt.length) return 0;
    const n = anim.n, sh = o.phase ? Math.round(o.phase * n) : 0; const P = []; for (let k = 0; k < n; k++) P.push(POSE.sample(sc, anim, k));
    const out = P.map((p, k) => { const mm = POSE.mirrorPose(POSE.sample(sc, anim, ((k + sh) % n + n) % n)); for (const j of tgt) { p.r[j] = mm.r[j]; p.t[j] = mm.t[j]; } return p; });
    out.forEach((p, k) => POSE.writeFrame(anim, k, p, tgt)); return tgt.length; }
  /* gương weight 1 vùng con trái↔phải: chép weight đỉnh nguồn sang đỉnh đích soi gương
     (lưới 0,02·H như RIG.mirrorWeights; chỉ đỉnh trong 2 vùng con; khớp đổi theo mirrorMap) */
  function mirrorSubWeights(sc, s, dir = 'L2R') {
    const srcSub = dir === 'L2R' ? s : mirrorSubId(s), dstSub = dir === 'L2R' ? mirrorSubId(s) : s;
    if (srcSub === dstSub) return { error: 'Vùng con không có bên trái/phải: ' + s };
    const si = SUB_IDX[srcSub], di = SUB_IDX[dstSub]; if (si == null || di == null) return { error: 'Vùng con lạ: ' + s };
    const R = SK.roles(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1, mm = RIG.mirrorMap(sc);
    const hp = R.hips != null ? M.m4pos(W[R.hips]) : [0, 0, 0];
    let lat = R.upperleg_L != null && R.upperleg_R != null ? M.norm(M.sub(M.m4pos(W[R.upperleg_L]), M.m4pos(W[R.upperleg_R]))) : [1, 0, 0]; lat = M.norm([lat[0], 0, lat[2]]);
    const refl = p => { const d = M.dot(M.sub(p, hp), lat); return M.sub(p, M.scl(lat, 2 * d)); };
    let copied = 0, missed = 0, nSrc = 0, nDst = 0;
    for (const m of sc.meshes) { const { sub: vs } = vertexSubs(sc, m); const nv = m.pos.length / 3, P = m.pos;
      const cell = 0.02 * H, grid = new Map(); const key = (x, y, z) => x + ',' + y + ',' + z;
      for (let v = 0; v < nv; v++) if (vs[v] === di) { nDst++; const g = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]].map(x => Math.floor(x / cell)); const kk = key(...g); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(v); }
      const nearest = p => { const g = p.map(x => Math.floor(x / cell)); let best = -1, bd = 1e9;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const L = grid.get(key(g[0] + dx, g[1] + dy, g[2] + dz)); if (!L) continue;
          for (const v of L) { const d = (P[v * 3] - p[0]) ** 2 + (P[v * 3 + 1] - p[1]) ** 2 + (P[v * 3 + 2] - p[2]) ** 2; if (d < bd) { bd = d; best = v; } } } return bd < (0.02 * H) ** 2 ? best : -1; };
      const J = Uint16Array.from(m.jnt), Wt = Float32Array.from(m.wgt);
      for (let v = 0; v < nv; v++) { if (vs[v] !== si) continue; nSrc++;
        const src = nearest(refl([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]])); if (src < 0) { missed++; continue; }
        for (let c = 0; c < 4; c++) { J[v * 4 + c] = mm[m.jnt[src * 4 + c]]; Wt[v * 4 + c] = m.wgt[src * 4 + c]; } copied++; }
      m.jnt = J; m.wgt = Wt; }
    if (copied || missed) { sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; }
    return { copied, missed, src: nSrc, dst: nDst }; }
  /* gương vị trí nghỉ 1 vùng con trái↔phải: chỉ tịnh tiến khớp (giữ xoay cục bộ — vị trí
     đích khớp đúng điểm soi gương tới sai số số học; xoay thế giới giữ nguyên như cũ). */
  function mirrorSubRest(sc, s, dir = 'L2R') {
    const srcSub = dir === 'L2R' ? s : mirrorSubId(s), dstSub = dir === 'L2R' ? mirrorSubId(s) : s;
    if (srcSub === dstSub) return { error: 'Vùng con không có bên trái/phải: ' + s };
    const mm = RIG.mirrorMap(sc), W0 = SK.worldRest(sc), R = SK.roles(sc);
    const hp = R.hips != null ? M.m4pos(W0[R.hips]) : [0, 0, 0];
    let lat = R.upperleg_L != null && R.upperleg_R != null ? M.norm(M.sub(M.m4pos(W0[R.upperleg_L]), M.m4pos(W0[R.upperleg_R]))) : [1, 0, 0]; lat = M.norm([lat[0], 0, lat[2]]);
    const refl = p => { const d = M.dot(M.sub(p, hp), lat); return M.sub(p, M.scl(lat, 2 * d)); };
    const targets = new Map();
    for (const j of subJointSet(sc, srcSub)) { const k = sc.joints.indexOf(j); const mj = sc.joints[mm[k]]; if (mj === j) continue; targets.set(mj, refl(M.m4pos(W0[j]))); }
    if (!targets.size) return { moved: 0 };
    const Wnew = new Map(); let moved = 0; const js = new Set(sc.joints);
    const order = []; const roots = sc.joints.filter(j => !js.has(sc.nodes[j].parent)); const st = [...roots];
    while (st.length) { const j = st.shift(); order.push(j); st.push(...sc.nodes[j].children.filter(c => js.has(c))); }
    for (const j of order) { if (!targets.has(j)) continue; const Wt = M.m4trs(targets.get(j), M.m32q(M.m4rot3(W0[j])), sc.nodes[j].s || [1, 1, 1]);
      const p = sc.nodes[j].parent; const Wp = (p != null && Wnew.has(p)) ? Wnew.get(p) : (p != null ? W0[p] : null);
      const L = Wp ? M.m4mul(M.m4inv(Wp), Wt) : Wt; sc.nodes[j].t = M.m4pos(L); Wnew.set(j, Wt); moved++; }
    if (moved) { sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; }
    return { moved }; }
  /* xuất riêng 1 vùng con: BVH chỉ khớp của vùng (gốc = khớp cao nhất của vùng) */
  function exportBVHSub(sc, anim, s, opts = {}) {
    const js = [...subJointSet(sc, s)];
    if (!js.length) return { error: 'Vùng con không có xương: ' + SUB_NAME[s] || s };
    const subSc = { nodes: sc.nodes, joints: js, ibm: sc.ibm, name: sc.name };
    return { text: BVH.write(subSc, anim, opts), joints: js.length, bones: js.map(j => sc.nodes[j].name), name: (sc.name || 'rig') + '_' + s }; }
  /* xuất riêng 1 vùng con: GLB mới chỉ khớp + đỉnh + tam giác của vùng (khớp cha gần nhất
     còn lại làm gốc, tư thế nghỉ giữ nguyên theo world; animation chỉ track của vùng) */
  function exportGLBSub(sc, s, opts = {}) {
    const kept = [...subJointSet(sc, s)];
    if (!kept.length) return { error: 'Vùng con không có xương: ' + (SUB_NAME[s] || s) };
    const si = SUB_IDX[s]; const W0 = SK.worldRest(sc);
    const newIdx = new Map(kept.map((j, k) => [j, k]));
    const decomp = L => { const c0 = [L[0], L[1], L[2]], c1 = [L[4], L[5], L[6]], c2 = [L[8], L[9], L[10]];
      const ss = [Math.max(M.len(c0), 1e-9), Math.max(M.len(c1), 1e-9), Math.max(M.len(c2), 1e-9)];
      const Rm = [c0[0] / ss[0], c1[0] / ss[1], c2[0] / ss[2], c0[1] / ss[0], c1[1] / ss[1], c2[1] / ss[2], c0[2] / ss[0], c1[2] / ss[1], c2[2] / ss[2]];
      return { t: M.m4pos(L), r: M.m32q(Rm), s: ss }; };
    const nodes = kept.map(j => {
      let p = sc.nodes[j].parent; while (p != null && !newIdx.has(p)) p = sc.nodes[p].parent;
      const d = p == null ? { t: M.m4pos(W0[j]), r: M.m32q(M.m4rot3(W0[j])), s: [1, 1, 1] } : decomp(M.m4mul(M.m4inv(W0[p]), W0[j]));
      return { name: sc.nodes[j].name, parent: p == null ? null : newIdx.get(p), children: [], t: [...d.t], r: [...d.r], s: [...d.s] }; });
    nodes.forEach((n, k) => { if (n.parent != null) nodes[n.parent].children.push(k); });
    const joints = nodes.map((_, k) => k);
    const ibm = kept.map(j => sc.ibm[sc.joints.indexOf(j)]);
    const meshes = []; let totV = 0, totT = 0, totDrop = 0;
    for (const m of sc.meshes) {
      const { sub: vs } = vertexSubs(sc, m); const nv0 = m.pos.length / 3;
      const keep = new Map(); const pos = [], nrm = [], uv = [], jnt = [], wgt = []; let nv = 0;
      for (let v = 0; v < nv0; v++) { if (vs[v] !== si) continue; keep.set(v, nv++);
        pos.push(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]);
        if (m.nrm) nrm.push(m.nrm[v * 3], m.nrm[v * 3 + 1], m.nrm[v * 3 + 2]);
        if (m.uv) uv.push(m.uv[v * 2], m.uv[v * 2 + 1]);
        let wsum = 0; const w4 = [];
        for (let c = 0; c < 4; c++) { const ok = sc.joints[m.jnt[v * 4 + c]]; if (newIdx.has(ok)) { w4.push([newIdx.get(ok), m.wgt[v * 4 + c]]); wsum += m.wgt[v * 4 + c]; } }
        if (!w4.length) w4.push([0, 1]), wsum = 1; // đỉnh biên chỉ ăn khớp ngoài vùng → dồn cho khớp 0 của vùng
        for (let c = 0; c < 4; c++) { jnt.push(c < w4.length ? w4[c][0] : 0); wgt.push(c < w4.length ? w4[c][1] / wsum : 0); } }
      if (!nv) continue;
      const idx = []; let dropped = 0;
      for (let t = 0; t < m.idx.length; t += 3) { const a = m.idx[t], b = m.idx[t + 1], c = m.idx[t + 2];
        if (keep.has(a) && keep.has(b) && keep.has(c)) idx.push(keep.get(a), keep.get(b), keep.get(c)); else dropped++; }
      const nm = nrm.length === nv * 3 ? Float32Array.from(nrm) : GLTF.computeNormals(Float32Array.from(pos), Uint32Array.from(idx));
      meshes.push({ name: (m.name || 'mesh') + '_' + s, pos: Float32Array.from(pos), nrm: nm, uv: uv.length ? Float32Array.from(uv) : null, jnt: Uint16Array.from(jnt), wgt: Float32Array.from(wgt), idx: nv < 65535 ? Uint16Array.from(idx) : Uint32Array.from(idx), color: m.color, image: m.image });
      totV += nv; totT += idx.length / 3; totDrop += dropped; }
    if (!meshes.length) return { error: 'Vùng con không có đỉnh mesh: ' + (SUB_NAME[s] || s), joints: kept.length };
    const anims = (opts.anims || sc.anims || []).map(an => { const tracks = new Map();
      for (const [node, tr] of an.tracks) if (newIdx.has(node)) tracks.set(newIdx.get(node), tr);
      return { ...an, tracks }; });
    const subSc = { name: (sc.name || 'rig') + '_' + s, nodes, joints, ibm, meshes, anims, extra: {} };
    return { bytes: GLTF.write(subSc, { anims, keepOriginal: false }), joints: kept.length, verts: totV, tris: totT, trisDropped: totDrop, name: subSc.name }; }
  /* animation theo bộ phận */
  /* khớp thuộc các vùng đã chọn: vùng v6 ('arm', 'arm_L') | vùng con ('arm_hand_L') | loại ('neck').
     'head'/'torso' giữ nguyên nghĩa v6 (gồm cả cổ) để test cũ không đổi. */
  const jointsIn = (sc, parts) => { const set = new Set(parts); const sub = subPartsOf(sc), part = partsOf(sc);
    return sc.joints.filter(j => { const p = part.get(j), s = sub.get(j);
      if (set.has(p) || set.has(REGION[p])) return true;
      if (s && (set.has(s) || set.has(SUB_TYPE[s]))) return true;
      if (set.has('neck_back') && s === 'neck_front') return true;
      if (set.has('torso_back') && (s === 'torso_chest' || s === 'torso_belly')) return true;
      return false; }); };
  function cloneAnim(a, name) { const tracks = new Map(); for (const [j, t] of a.tracks) tracks.set(j, { r: t.r ? Float32Array.from(t.r) : null, t: t.t ? Float32Array.from(t.t) : null, s: t.s ? Float32Array.from(t.s) : null }); return { ...a, name: name || a.name, tracks }; }
  /* ghép: lấy bộ phận `parts` từ clip B, còn lại từ A (độ dài = A; B lặp nếu ngắn hơn). Hông: chỉ xoay nếu lấy “thân”. */
  function mix(sc, A, B, parts, o = {}) { const out = cloneAnim(A, o.name || `${A.name}+${B.name}[${parts.map(p => NAME[p]).join(',')}]`); const js = jointsIn(sc, parts); const R = SK.roles(sc);
    for (let k = 0; k < out.n; k++) { const p = POSE.sample(sc, out, k), q = POSE.sample(sc, B, o.loopB === false ? Math.min(k, B.n - 1) : k % B.n); for (const j of js) { p.r[j] = q.r[j]; if (j !== R.hips) p.t[j] = q.t[j]; } POSE.writeFrame(out, k, p, js); }
    return out; }
  /* đóng băng bộ phận: về tư thế nghỉ hoặc tư thế frame k0 */
  function freeze(sc, anim, parts, o = {}) { const js = jointsIn(sc, parts); const ref = o.rest ? POSE.fromRest(sc) : POSE.sample(sc, anim, o.k0 ?? 0); const R = SK.roles(sc);
    for (let k = 0; k < anim.n; k++) { const p = POSE.sample(sc, anim, k); for (const j of js) { p.r[j] = ref.r[j].slice(); if (j !== R.hips) p.t[j] = ref.t[j].slice(); } POSE.writeFrame(anim, k, p, js); } return js.length; }
  /* phóng đại / giảm biên độ: xoay so với tư thế trung bình của clip × hệ số */
  function amplify(sc, anim, parts, f = 1.3) { const js = jointsIn(sc, parts).filter(j => j !== SK.roles(sc).hips); const P = []; for (let k = 0; k < anim.n; k++) P.push(POSE.sample(sc, anim, k));
    for (const j of js) { const acc = [0, 0, 0, 0]; for (const p of P) { let q = p.r[j]; if (M.qdot(q, P[0].r[j]) < 0) q = q.map(v => -v); for (let c = 0; c < 4; c++) acc[c] += q[c]; } const mean = M.qnorm(acc);
      for (const p of P) { let q = p.r[j]; if (M.qdot(q, mean) < 0) q = q.map(v => -v); const d = M.qmul(M.qconj(mean), q); const ang = 2 * Math.acos(M.clamp(d[3], -1, 1)); if (ang < 1e-6) continue; const s = Math.sin(ang / 2), ax = [d[0] / s, d[1] / s, d[2] / s], na = ang * f;
        p.r[j] = M.qnorm(M.qmul(mean, [ax[0] * Math.sin(na / 2), ax[1] * Math.sin(na / 2), ax[2] * Math.sin(na / 2), Math.cos(na / 2)])); } }
    P.forEach((p, k) => POSE.writeFrame(anim, k, p, js)); return js.length; }
  function smooth(sc, anim, parts, sg = 1.5) { const js = jointsIn(sc, parts); const n = anim.n; if (n < 3) return 0; const P = []; for (let k = 0; k < n; k++) P.push(POSE.sample(sc, anim, k)); const r = Math.ceil(sg * 2.5);
    for (const j of js) { const Q = P.map(p => p.r[j].slice()); for (let k = 1; k < n; k++) if (M.qdot(Q[k], Q[k - 1]) < 0) Q[k] = Q[k].map(v => -v);
      for (let k = 0; k < n; k++) { const a = [0, 0, 0, 0]; for (let i = -r; i <= r; i++) { const w = Math.exp(-0.5 * (i / sg) ** 2), q = Q[M.clamp(k + i, 0, n - 1)]; for (let c = 0; c < 4; c++) a[c] += q[c] * w; } P[k].r[j] = M.qnorm(a); } }
    P.forEach((p, k) => POSE.writeFrame(anim, k, p, js)); return js.length; }
  /* soi gương: bộ phận bên `from` (L/R) chép sang bên kia (đối xứng, lệch pha tuỳ chọn) —
     giữ tên cũ cho code v6; vùng con/loại mới đi qua mirrorPart. */
  function mirrorSide(sc, anim, region, from = 'L', o = {}) { return mirrorPart(sc, anim, region, from, o); }
  /* độ hoạt động (°/s trung bình) + rung (gia tốc góc) từng bộ phận */
  function activity(sc, anim) { const part = partsOf(sc), fps = anim.fps || 30, res = {}; for (const p of LIST) res[p] = { speed: 0, jerk: 0, n: 0, peakJoint: null, peak: 0 };
    const P = []; for (let k = 0; k < anim.n; k++) P.push(POSE.sample(sc, anim, k));
    for (const j of sc.joints) { const r = res[part.get(j)]; let s = 0, a = 0; for (let k = 1; k < P.length; k++) { s += M.qangle(P[k - 1].r[j], P[k].r[j]); if (k > 1) { const w1 = M.qangle(P[k - 2].r[j], P[k - 1].r[j]), w2 = M.qangle(P[k - 1].r[j], P[k].r[j]); a += Math.abs(w2 - w1); } }
      const sp = P.length > 1 ? s / (P.length - 1) * fps * M.R2D : 0; r.speed += sp; r.jerk += P.length > 2 ? a / (P.length - 2) * fps * fps * M.R2D : 0; r.n++; if (sp > r.peak) { r.peak = sp; r.peakJoint = sc.nodes[j].name; } }
    for (const p of LIST) if (res[p].n) { res[p].speed /= res[p].n; res[p].jerk /= res[p].n; } return res; }
  /* tâm + hộp bao từng bộ phận ở tư thế W */
  function boxes(sc, W) { const part = partsOf(sc), out = {}; for (const j of sc.joints) { const p = part.get(j), q = M.m4pos(W[j]); const b = out[p] || (out[p] = { min: q.slice(), max: q.slice(), c: [0, 0, 0], n: 0 }); for (let i = 0; i < 3; i++) { b.min[i] = Math.min(b.min[i], q[i]); b.max[i] = Math.max(b.max[i], q[i]); b.c[i] += q[i]; } b.n++; }
    for (const p in out) out[p].c = M.scl(out[p].c, 1 / out[p].n); return out; }
  function boxLines(b, col, pad = 0) { const a = b.min.map(v => v - pad), z = b.max.map(v => v + pad); const C = [[a[0], a[1], a[2]], [z[0], a[1], a[2]], [z[0], z[1], a[2]], [a[0], z[1], a[2]], [a[0], a[1], z[2]], [z[0], a[1], z[2]], [z[0], z[1], z[2]], [a[0], z[1], z[2]]];
    const E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]; return E.map(([i, k]) => [[...C[i], ...col], [...C[k], ...col]]); }
  /* định nghĩa bộ phận: xuất / nhập theo tên */
  function exportDef(sc) { const part = partsOf(sc); const o = {}; for (const j of sc.joints) o[sc.nodes[j].name] = part.get(j); return { version: 1, parts: o }; }
  function importDef(sc, def) { const names = new Set(sc.joints.map(j => sc.nodes[j].name)); sc.partOverride = {}; let n = 0; for (const [k, v] of Object.entries(def.parts || {})) if (names.has(k) && LIST.includes(v)) { sc.partOverride[k] = v; n++; } apply(sc); return n; }
  function assign(sc, j, p, withKids = true) { sc.partOverride = sc.partOverride || {}; const go = x => { sc.partOverride[sc.nodes[x].name] = p; if (withKids) sc.nodes[x].children.forEach(c => { if (sc.joints.includes(c)) go(c); }); }; go(j); apply(sc); }
  /* ---------- nhóm kiểm thử P ---------- */
  async function runTests(rows, row) { const A = window.BVHAPP; const qd = (a, b) => Math.min(M.len(a.map((v, i) => v - b[i])), M.len(a.map((v, i) => v + b[i])));
    const symOK = sc => { const pt = classify(sc).part; const c = p => sc.joints.filter(j => pt.get(j) === p).length; const sideBad = sc.joints.filter(j => { const s = SK.sideOf(sc.nodes[j].name), p = pt.get(j); return s && /_[LR]$/.test(p) && p.slice(-1) !== s; }).length;
      return { ok: c('arm_L') === c('arm_R') && c('leg_L') === c('leg_R') && c('arm_L') > 0 && c('leg_L') > 0 && c('head') > 0 && sideBad === 0, txt: LIST.map(p => NAME[p] + ' ' + c(p)).join(' · '), sideBad }; };
    // 1. nhân vật chuẩn
    const monk = A.monkScene ? A.monkScene() : null; if (monk) { const pt = classify(monk).part, R = SK.roles(monk); const s = symOK(monk);
      rows.push(row('P', 'Hòa thượng: đủ 5 vùng, trái/phải cân, mọi xương có bộ phận, đầu/hông đúng chỗ', s.ok && pt.size === monk.joints.length && pt.get(R.head) === 'head' && pt.get(R.hips) === 'torso' ? 'PASS' : 'FAIL', s.txt));
      const st = stats(monk); const cov = LIST.reduce((a, p) => a + st[p].vertShare, 0); rows.push(row('P', 'Hòa thượng: mọi đỉnh mesh thuộc 1 bộ phận; đầu chibi ≥ 12% đỉnh', Math.abs(cov - 1) < 1e-9 && st.head.vertShare >= 0.12 ? 'PASS' : 'FAIL', `đầu ${(st.head.vertShare * 100).toFixed(1)}% · phủ ${(cov * 100).toFixed(1)}%`));
      const asym = Math.abs(st.leg_L.vertShare - st.leg_R.vertShare); rows.push(row('P', 'Hòa thượng: weight chân trái / phải cân (phát hiện lệch vạt áo)', asym < 0.03 ? 'PASS' : 'WARN', `${(st.leg_L.vertShare * 100).toFixed(1)}% / ${(st.leg_R.vertShare * 100).toFixed(1)}%`, 'lệch > 3% = áo bị gắn lệch về một chân'));
      const ac = {}; for (const a of monk.anims) ac[a.name] = activity(monk, a); const w = ac.Walk, r = ac.Run, k = ac.ToanPhongCuoc_FBX;
      rows.push(row('P', 'Độ hoạt động: đi/chạy chân > đầu & thân; bài quyền tay hoạt động mạnh', w && r && k && w.leg_L.speed > w.head.speed && r.leg_L.speed > r.torso.speed && k.arm_L.speed > 10 ? 'PASS' : 'FAIL', w ? `Walk chân ${w.leg_L.speed.toFixed(0)} / đầu ${w.head.speed.toFixed(0)} °/s · quyền tay ${k ? k.arm_L.speed.toFixed(0) : '?'} °/s` : '—'));
      // ghép / đóng băng / phóng đại / soi gương
      const Wk = monk.anims.find(a => a.name === 'Walk'), Kf = monk.anims.find(a => a.name === 'ToanPhongCuoc_FBX'); const mx = mix(monk, Wk, Kf, ['arm']); let eA = 0, eL = 0;
      for (let f = 0; f < mx.n; f++) { const p = POSE.sample(monk, mx, f), qa = POSE.sample(monk, Kf, f % Kf.n), qw = POSE.sample(monk, Wk, f); for (const j of jointsIn(monk, ['arm'])) eA = Math.max(eA, qd(p.r[j], qa.r[j])); for (const j of jointsIn(monk, ['leg'])) eL = Math.max(eL, qd(p.r[j], qw.r[j])); }
      rows.push(row('P', 'Ghép clip theo bộ phận: tay từ bài quyền, chân giữ clip đi', eA < 1e-5 && eL < 1e-5 ? 'PASS' : 'FAIL', `tay ${eA.toExponential(1)} · chân ${eL.toExponential(1)}`, mx.name));
      const fz = cloneAnim(Wk); freeze(monk, fz, ['head']); let ef = 0; const p0 = POSE.sample(monk, fz, 0); for (let f = 1; f < fz.n; f++) { const p = POSE.sample(monk, fz, f); for (const j of jointsIn(monk, ['head'])) ef = Math.max(ef, qd(p.r[j], p0.r[j])); }
      rows.push(row('P', 'Đóng băng đầu: đầu đứng yên cả clip, phần khác giữ nguyên', ef < 1e-6 ? 'PASS' : 'FAIL', ef.toExponential(1)));
      const a1 = cloneAnim(Wk); amplify(monk, a1, ['arm'], 1); let e1 = 0; for (let f = 0; f < a1.n; f++) { const p = POSE.sample(monk, a1, f), q = POSE.sample(monk, Wk, f); for (const j of jointsIn(monk, ['arm'])) e1 = Math.max(e1, qd(p.r[j], q.r[j])); }
      const a2 = cloneAnim(Wk); amplify(monk, a2, ['arm'], 1.6); const sp0 = activity(monk, Wk).arm_L.speed, sp2 = activity(monk, a2).arm_L.speed;
      rows.push(row('P', 'Phóng đại biên độ: ×1 không đổi, ×1,6 tay vung mạnh hơn', e1 < 1e-4 && sp2 > sp0 * 1.3 ? 'PASS' : 'FAIL', `×1: ${e1.toExponential(1)} · tay ${sp0.toFixed(0)} → ${sp2.toFixed(0)} °/s`));
      const sm = cloneAnim(Kf); const j0 = activity(monk, sm).arm_L.jerk; smooth(monk, sm, ['arm'], 2); const j1 = activity(monk, sm).arm_L.jerk;
      rows.push(row('P', 'Làm mượt riêng vùng tay: rung giảm', j1 < j0 * 0.8 ? 'PASS' : 'FAIL', `${j0.toFixed(0)} → ${j1.toFixed(0)} °/s²`));
      const mr = cloneAnim(Wk); mirrorSide(monk, mr, 'arm', 'L', { phase: 0.5 }); const am = activity(monk, mr); rows.push(row('P', 'Soi gương tay trái → phải lệch ½ nhịp: hai tay cùng độ hoạt động', Math.abs(am.arm_L.speed - am.arm_R.speed) < 0.1 * am.arm_L.speed + 1 ? 'PASS' : 'FAIL', `${am.arm_L.speed.toFixed(1)} / ${am.arm_R.speed.toFixed(1)} °/s`));
      const def = exportDef(monk), m2 = A.monkScene(); importDef(m2, JSON.parse(JSON.stringify(def))); const same = m2.joints.every(j => partsOf(m2).get(j) === def.parts[m2.nodes[j].name]);
      assign(m2, R.hand_L, 'extra'); rows.push(row('P', 'Định nghĩa bộ phận xuất/nhập + gán tay (kèm xương con)', same && partsOf(m2).get(R.hand_L) === 'extra' && partsOf(m2).get(m2.nodes[R.hand_L].children.find(c => m2.joints.includes(c))) === 'extra' ? 'PASS' : 'FAIL', Object.keys(def.parts).length + ' xương'));
      // viewport: ẩn đầu + tô màu
      if (typeof VIEW !== 'undefined' && typeof CAP !== 'undefined') { const it = await VIEW.add(monk, {}); try { const r = CAP.withCam(() => { VIEW.pose(it, null, 0); VIEW.setView('front'); VIEW.frameAll(it); VIEW.cam.dist *= 1.3; apply(monk); const full = CAP.mask(it); setHidden(monk, ['head']); const nh = CAP.mask(it); setHidden(monk, []);
            let on = 0; for (const v of full.m) on += v; let on2 = 0; for (const v of nh.m) on2 += v; const c0 = VIEW.drawWith({ only: [it], grid: false, skeleton: false, overlays: false, read: true }); VIEW.opts.partColor = true; const c1 = VIEW.drawWith({ only: [it], grid: false, skeleton: false, overlays: false, read: true }); VIEW.opts.partColor = false;
            let diff = 0; for (let i = 0; i < c0.px.length; i += 4) if (Math.abs(c0.px[i] - c1.px[i]) + Math.abs(c0.px[i + 1] - c1.px[i + 1]) > 30) diff++; return { iou: CAP.iou(full, nh), share: 1 - on2 / on, diff: diff / (c0.px.length / 4) }; });
          rows.push(row('P', 'Viewport: ẩn đầu làm mất đúng phần đầu (bóng còn lại < 90%)', r.iou < 0.9 && r.share > 0.1 ? 'PASS' : 'FAIL', `IoU ${(r.iou * 100).toFixed(1)}% · đầu ${(r.share * 100).toFixed(1)}% bóng`));
          rows.push(row('P', 'Viewport: tô màu theo bộ phận đổi màu điểm ảnh', r.diff > 0.02 ? 'PASS' : 'FAIL', (r.diff * 100).toFixed(1) + '% điểm ảnh')); } finally { VIEW.remove(it); } } }
    // 2. preset rig dựng sẵn + chibi + module phụ kiện
    const pres = Object.keys(SK.PRESETS); const bad = []; for (const k of pres) { const sc = SK.buildSkeleton(k, 1.78, false); const s = symOK(sc); if (!s.ok) bad.push(k + ': ' + s.txt); }
    rows.push(row('P', `Preset xương (${pres.length}: Mixamo, Tripo, Unreal, BVH…): phân vùng đối xứng, không lẫn trái/phải`, bad.length ? 'FAIL' : 'PASS', `${pres.length - bad.length}/${pres.length}`, bad.join('; ')));
    { const p = RIG.defaults('chibi3'); p.fingers = true; p.tail = 4; p.ears = true; const sc = RIG.build(p, 'tripo', true); const pt = classify(sc).part; const tail = sc.joints.filter(j => /tail/i.test(sc.nodes[j].name)), ears = sc.joints.filter(j => /ear/i.test(sc.nodes[j].name) && !/forearm/i.test(sc.nodes[j].name));
      rows.push(row('P', 'Chibi Tripo có đuôi + tai: đuôi → phụ kiện, tai → đầu, ngón → tay', tail.length && tail.every(j => pt.get(j) === 'extra') && ears.every(j => pt.get(j) === 'head') && symOK(sc).ok ? 'PASS' : 'FAIL', `đuôi ${tail.length} · tai ${ears.length} · ${symOK(sc).txt}`)); }
    // 3. rig tên lạ: đổi tên toàn bộ xương → phân theo hình học
    { const ref = SK.buildSkeleton('mixamo', 1.78, false); const pr = classify(ref).part; const sc = SK.buildSkeleton('mixamo', 1.78, false); sc.joints.forEach((j, i) => { sc.nodes[j].name = 'b' + i; }); sc.roleMap = {}; delete sc._roles;
      const pg = classify(sc).part; const agree = sc.joints.filter(j => pg.get(j) === pr.get(j)).length / sc.joints.length; rows.push(row('P', 'Rig tên lạ (b0, b1…): phân vùng theo vai trò tự đoán / hình học khớp bản có tên', agree >= 0.8 ? 'PASS' : agree >= 0.6 ? 'WARN' : 'FAIL', (agree * 100).toFixed(0) + '%')); }
    // 4. rò weight: tiêm lỗi → phát hiện → sửa
    { const sc = SK.buildSkeleton('mixamo', 1.78, true); const R = SK.roles(sc); const n0 = leaks(sc).count; const m = sc.meshes[0]; const { part: vp } = vertexParts(sc, m); const kArm = sc.joints.indexOf(R.lowerarm_R); let inj = 0;
      for (let v = 0; v < vp.length && inj < 20; v++) if (LIST[vp[v]] === 'leg_L') { m.jnt[v * 4 + 3] = kArm; m.wgt[v * 4 + 3] = 0.3; const s = m.wgt[v * 4] + m.wgt[v * 4 + 1] + m.wgt[v * 4 + 2] + 0.3; for (let c = 0; c < 4; c++) m.wgt[v * 4 + c] /= s; inj++; }
      const n1 = leaks(sc).count; const fx = fixLeaks(sc); const n2 = leaks(sc).count; let ws = 0; for (let v = 0; v < m.wgt.length / 4; v++) ws = Math.max(ws, Math.abs(m.wgt[v * 4] + m.wgt[v * 4 + 1] + m.wgt[v * 4 + 2] + m.wgt[v * 4 + 3] - 1));
      rows.push(row('P', 'Rò weight chân trái ← tay phải: tiêm 20 đỉnh → bắt được → sửa sạch, weight đủ 1', n1 - n0 >= 20 && n2 === 0 && ws < 1e-5 ? 'PASS' : 'FAIL', `${n0} → ${n1} → ${n2}`, `sửa ${fx} đỉnh`)); }
    if (monk) { const n = leaks(monk).count; rows.push(row('P', 'Hòa thượng: rò weight giữa bộ phận cấm (tay↔chân, trái↔phải, đầu↔chân)', n === 0 ? 'PASS' : 'WARN', n + ' đỉnh', 'nút “Sửa rò weight” gỡ được')); }
  }
  return { runTests, LIST, REGION, REGIONS, NAME, COL, classify, apply, partsOf, bonesOf, setHidden, isolate, vertexParts, stats, leaks, fixLeaks, FORBID, jointsIn, cloneAnim, mix, freeze, amplify, smooth, mirrorSide, activity, boxes, boxLines, exportDef, importDef, assign,
    TYPES, TYPE_NAME, SUB, SUBLIST, SUB_PARENT, SUB_TYPE, SUB_NAME, SUB_COL, mirrorSubId, subClassify, subPartsOf, subJointSet, vertexSubs, subStats, subBoxes, leaksSub, fixLeaksSub, typeSummary, subActivity, subWeightStats, filterPaintVerts, applySub, setSubHidden, isolateSub, mirrorPart, mirrorSubWeights, mirrorSubRest, exportBVHSub, exportGLBSub };
})();
if (window.BVHAPP) window.BVHAPP.PARTS = PARTS;
