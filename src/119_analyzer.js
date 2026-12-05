"use strict";
/* ===================================================================================
   119_analyzer.js — CHARACTER ANALYZER (Part 03) + hỗ trợ đo round-trip (Part 13.2)
   Đội 11, Phase 08 — CASCADEUR AI PRO STUDIO (CaRong.html).
   Logic thuần (không chạm DOM), chạy được cả trong trình duyệt lẫn Node
   (harness test-cascadeur-node.js). Dùng đúng API đã có: SK (roles, worldRest,
   skinPositions, height), M (toán), GLTF.parse / FBX.parse / BVH.parse,
   BVHAPP.parseOBJ khi có (fallback parser OBJ tối thiểu nội bộ).

   ĐẦU VÀO HỖ TRỢ (Part 03.1 — GHI RÕ, cấm giả vờ):
     GLB / GLTF — parser GLTF.parse (03_gltf.js) — OK trong trình duyệt.
     FBX        — parser FBX.parse (05_fbx.js, async) — OK trong trình duyệt.
     OBJ        — BVHAPP.parseOBJ (13_ui_rig.js) hoặc parser tối thiểu nội bộ — OK.
     BVH        — parser BVH.parse (04_bvh.js) — OK (chỉ skeleton + clip, không mesh).
     DAE        — CHƯA CÓ parser trong trình duyệt. Chuyển qua Blender add-on
                  (blender-addon/, Blender import DAE native → xuất GLB/FBX).
     Alembic (.abc) — CHƯA CÓ parser trong trình duyệt. Chuyển qua Blender
                  add-on (Blender import Alembic native → xuất GLB/FBX).
     VRM        — CHƯA CÓ. Không parser trong trình duyệt, Blender cũng cần
                  add-on VRM ngoài (chưa cài) → ghi "chưa có", không giả vờ đọc.
   Thứ tự ưu tiên làm chắc: GLB / FBX / BVH trước (Part 03).

   ĐẦU RA: analyzeScene(sc) → Character Analysis Report (object JSON được):
     meta · bbox/size · counts (mesh/vertex/polygon/material/texture) ·
     skeleton (bones, root, hierarchy, bone lengths) · animations ·
     connectivity · proportions · orientation · ground · bodyParts (15 bộ phận) ·
     validation[] (issues có code + severity) · score 0–100 + grade.
   roundTripCompare(repA, repB): đo khớp % xương / clip / bbox giữa 2 báo cáo
     (dùng cho pipeline Blender Part 13.2: xuất từ CaRong → nhập Blender → so).
   =================================================================================== */
const ANALYZER = (() => {
  const hasSK = () => typeof SK !== 'undefined';
  const hasM = () => typeof M !== 'undefined';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const r2 = v => Math.round(v * 100) / 100;
  const r1 = v => Math.round(v * 10) / 10;
  const mm = v => Math.round(v * 1000); // m → mm

  /* ================= 0 · ĐỊNH DẠNG ĐẦU VÀO ================= */
  const FORMATS = {
    glb: { label: 'GLB', via: 'browser', status: 'ok', note: 'GLTF.parse (03_gltf.js) — mesh + skeleton + clip' },
    gltf: { label: 'GLTF', via: 'browser', status: 'ok', note: 'GLTF.parse — như GLB (cần file .bin/texture kèm theo)' },
    fbx: { label: 'FBX', via: 'browser', status: 'ok', note: 'FBX.parse (05_fbx.js, async) — mesh + skeleton + clip' },
    obj: { label: 'OBJ', via: 'browser', status: 'ok', note: 'parseOBJ (13_ui_rig.js) / parser tối thiểu nội bộ — mesh tĩnh, không xương/clip' },
    bvh: { label: 'BVH', via: 'browser', status: 'ok', note: 'BVH.parse (04_bvh.js) — chỉ skeleton + clip, không mesh' },
    dae: { label: 'DAE (Collada)', via: 'blender', status: 'chưa có', note: 'CHƯA CÓ parser trong trình duyệt — chuyển qua Blender add-on (Blender import DAE native → xuất GLB/FBX rồi nhập lại)' },
    abc: { label: 'Alembic (.abc)', via: 'blender', status: 'chưa có', note: 'CHƯA CÓ parser trong trình duyệt — chuyển qua Blender add-on (Blender import Alembic native → xuất GLB/FBX rồi nhập lại)' },
    vrm: { label: 'VRM', via: 'none', status: 'chưa có', note: 'CHƯA CÓ — không parser trong trình duyệt; Blender cũng cần add-on VRM ngoài (chưa cài). Không giả vờ đọc được.' },
  };
  function detectFormat(filename) {
    const m = String(filename || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }
  const formatInfo = ext => FORMATS[detectFormat('x.' + ext)] || null;

  /* ================= 1 · PARSER OBJ TỐI THIỂU (fallback khi không có parseOBJ) ================= */
  function parseOBJMinimal(text) {
    const V = [], I = [], key = new Map();
    const lines = String(text).split('\n');
    for (const ln of lines) {
      const p = ln.trim().split(/\s+/);
      if (p[0] === 'v' && p.length >= 4) V.push(+p[1], +p[2], +p[3]);
      else if (p[0] === 'f' && p.length >= 4) {
        const vs = p.slice(1).map(s => { const i = parseInt(s.split('/')[0], 10); return i > 0 ? i - 1 : V.length / 3 + i; });
        for (let k = 1; k < vs.length - 1; k++) I.push(vs[0], vs[k], vs[k + 1]);
      }
    }
    const sc = SK.newScene('obj'); sc.source = 'obj';
    sc.meshes.push({ pos: new Float32Array(V), nrm: null, uv: null, jnt: null, wgt: null, idx: new Uint32Array(I), color: [0.8, 0.8, 0.8, 1], image: null });
    return sc;
  }

  /* ================= 2 · PHÂN TÍCH FILE (dispatch theo đuôi file) ================= */
  async function analyzeFile(bytes, filename) {
    const ext = detectFormat(filename);
    const info = FORMATS[ext];
    if (!info) return { ok: false, filename, format: ext || '(không rõ)', reason: 'Định dạng không hỗ trợ: .' + (ext || '?') + ' — chỉ nhận GLB, GLTF, FBX, OBJ, BVH (trình duyệt) + DAE/Alembic qua Blender add-on; VRM chưa có.' };
    if (info.status === 'chưa có') return { ok: false, filename, format: ext, reason: info.note };
    try {
      let sc = null;
      if (ext === 'glb' || ext === 'gltf') {
        if (typeof GLTF === 'undefined' || !GLTF.parse) return { ok: false, filename, format: ext, reason: 'GLTF.parse chưa nạp (03_gltf.js)' };
        const buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer;
        sc = GLTF.parse(buf);
      } else if (ext === 'fbx') {
        if (typeof FBX === 'undefined' || !FBX.parse) return { ok: false, filename, format: ext, reason: 'FBX.parse chưa nạp (05_fbx.js)' };
        const buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer;
        sc = await FBX.parse(buf);
      } else if (ext === 'bvh') {
        if (typeof BVH === 'undefined' || !BVH.parse) return { ok: false, filename, format: ext, reason: 'BVH.parse chưa nạp (04_bvh.js)' };
        sc = BVH.parse(new TextDecoder().decode(bytes instanceof ArrayBuffer ? bytes : bytes.buffer));
      } else if (ext === 'obj') {
        const text = new TextDecoder().decode(bytes instanceof ArrayBuffer ? bytes : bytes.buffer);
        if (typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.parseOBJ) sc = window.BVHAPP.parseOBJ(text);
        else sc = parseOBJMinimal(text);
      }
      if (!sc) return { ok: false, filename, format: ext, reason: 'Parser trả về rỗng' };
      sc.sourceFile = filename;
      const report = analyzeScene(sc);
      report.ok = true; report.filename = filename; report.format = ext;
      return report;
    } catch (e) {
      return { ok: false, filename, format: ext, reason: 'Lỗi đọc file: ' + (e && e.message ? e.message : String(e)) };
    }
  }

  /* ================= 3 · TIỆN ÍCH ĐO ================= */
  /* Kiểm hierarchy trước khi gọi worldRest (worldRest đệ quy vô hạn nếu có chu trình). */
  function checkHierarchy(sc) {
    const n = sc.nodes.length, bad = [];
    let cycles = 0;
    for (let i = 0; i < n; i++) {
      const p = sc.nodes[i].parent;
      if (p != null && (p < 0 || p >= n || !Number.isInteger(p))) bad.push('node #' + i + ' (' + sc.nodes[i].name + '): parent=' + p + ' ngoài khoảng');
    }
    for (let i = 0; i < n; i++) {
      const seen = new Set(); let cur = i, hops = 0;
      while (cur != null && hops <= n + 1) { if (seen.has(cur)) { cycles++; break; } seen.add(cur); cur = sc.nodes[cur].parent; hops++; }
      if (hops > n + 1) cycles++;
    }
    return { ok: bad.length === 0 && cycles === 0, bad, cycles };
  }
  function skinnedPoints(sc, W, maxPts) {
    const pts = [];
    if (!hasSK()) return pts;
    const stride = (total, max) => Math.max(1, Math.ceil(total / max));
    for (const m of sc.meshes) {
      const n = m.pos.length / 3, st = stride(n, maxPts);
      if (sc.joints.length && m.jnt && m.wgt) {
        const Pk = SK.skinPositions(sc, m, W);
        for (let v = 0; v < n; v += st) pts.push([Pk[v * 3], Pk[v * 3 + 1], Pk[v * 3 + 2]]);
      } else {
        for (let v = 0; v < n; v += st) pts.push([m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]);
      }
    }
    return pts;
  }
  function bboxOf(pts) {
    if (!pts.length) return null;
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const p of pts) for (let i = 0; i < 3; i++) { if (p[i] < mn[i]) mn[i] = p[i]; if (p[i] > mx[i]) mx[i] = p[i]; }
    return { min: mn, max: mx, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], center: [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2] };
  }
  /* Union-find trên tam giác (giới hạn số tri để khỏi treo trên mesh lớn).
     Hàn đỉnh trùng vị trí trước (lượng tử 0,1 mm): nhiều file xuất mesh dạng
     triangle-soup không index (vd. XBot FBX: 84.816 đỉnh = 3×28.272 tri, mỗi
     tri tưởng như rời nhau) — không hàn thì đếm nhầm thành 28.272 mảnh. */
  function connectivity(mesh) {
    const idx = mesh.idx, nV = mesh.pos.length / 3;
    const out = { components: 0, largestShare: 1, isolatedVerts: 0, degenerateSampled: 0, degenerateTotal: 0, sampled: false, welded: false };
    if (!idx || !idx.length) { out.components = nV ? 1 : 0; out.isolatedVerts = nV; return out; }
    const rep = new Int32Array(nV);
    const seen = new Map();
    for (let v = 0; v < nV; v++) {
      const k = Math.round(mesh.pos[v * 3] * 10000) + ',' + Math.round(mesh.pos[v * 3 + 1] * 10000) + ',' + Math.round(mesh.pos[v * 3 + 2] * 10000);
      let r = seen.get(k);
      if (r === undefined) { r = v; seen.set(k, v); }
      rep[v] = r;
    }
    out.welded = seen.size < nV;
    const nTri = idx.length / 3, MAX_TRI = 400000;
    const use = Math.min(nTri, MAX_TRI); out.sampled = nTri > MAX_TRI;
    const parent = new Int32Array(nV); for (let i = 0; i < nV; i++) parent[i] = i;
    const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
    const used = new Uint8Array(nV);
    let degen = 0; const DS = Math.max(1, Math.floor(use / 20000));
    for (let t = 0; t < use; t++) {
      const a = rep[idx[t * 3]], b = rep[idx[t * 3 + 1]], c = rep[idx[t * 3 + 2]];
      if (a >= nV || b >= nV || c >= nV) continue;
      used[a] = 1; used[b] = 1; used[c] = 1;
      union(a, b); union(b, c);
      if (t % DS === 0) {
        const ax = mesh.pos[b * 3] - mesh.pos[a * 3], ay = mesh.pos[b * 3 + 1] - mesh.pos[a * 3 + 1], az = mesh.pos[b * 3 + 2] - mesh.pos[a * 3 + 2];
        const bx = mesh.pos[c * 3] - mesh.pos[a * 3], by = mesh.pos[c * 3 + 1] - mesh.pos[a * 3 + 1], bz = mesh.pos[c * 3 + 2] - mesh.pos[a * 3 + 2];
        const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
        if (Math.sqrt(cx * cx + cy * cy + cz * cz) < 1e-12) degen++;
      }
    }
    const roots = new Map();
    for (let v = 0; v < nV; v++) { if (!used[rep[v]]) continue; const r = find(rep[v]); roots.set(r, (roots.get(r) || 0) + 1); }
    let largest = 0, usedCount = 0;
    for (const c of roots.values()) { largest = Math.max(largest, c); usedCount += c; }
    out.components = roots.size;
    out.largestShare = usedCount ? largest / usedCount : 1;
    out.isolatedVerts = nV - usedCount;
    out.degenerateSampled = degen; out.degenerateTotal = Math.round(degen * (use / Math.max(1, Math.ceil(use / DS))));
    return out;
  }
  function weightStats(sc) {
    const out = { sampledVerts: 0, unnormalized: 0, unweighted: 0, rigid: 0, maxWeight: 0, avgBonesPerVert: 0 };
    if (!sc.joints.length) return out; // mesh chưa rig — không có weight để đo
    let boneSum = 0;
    for (const m of sc.meshes) {
      if (!m.jnt || !m.wgt) continue;
      const nV = m.pos.length / 3, st = Math.max(1, Math.floor(nV / 5000));
      for (let v = 0; v < nV; v += st) {
        let sum = 0, nb = 0, mx = 0;
        for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > 0) { sum += w; nb++; if (w > mx) mx = w; } }
        out.sampledVerts++; boneSum += nb;
        if (sum <= 0) out.unweighted++;
        else if (Math.abs(sum - 1) > 0.01) out.unnormalized++;
        if (mx > 0.95 && nb === 1) out.rigid++;
        if (mx > out.maxWeight) out.maxWeight = mx;
      }
    }
    out.avgBonesPerVert = out.sampledVerts ? r2(boneSum / out.sampledVerts) : 0;
    return out;
  }

  /* ================= 4 · BODY DETECTION (15 bộ phận — Part 03.3) ================= */
  const FINGER_PAT = /index|middle|ring|pinky|thumb|finger/i;
  const TOE_PAT = /toe|ball/i;
  function detectBodyParts(sc, roles) {
    const jointNames = sc.joints.map(j => sc.nodes[j].name);
    const hasRole = r => roles[r] != null;
    const countPat = (pat, side) => jointNames.filter(nm => {
      if (!pat.test(nm)) return false;
      if (!side) return true;
      const s = SK.sideOf(nm);
      return s === side || s === '';
    }).length;
    const part = (id, label, detected, bones, method, note) => ({ id, label, detected: !!detected, bones: bones || [], method: method || (detected ? 'name' : 'missing'), note: note || '' });
    const sideBones = role => { const out = []; for (const s of ['L', 'R']) if (roles[role + '_' + s] != null) out.push(sc.nodes[roles[role + '_' + s]].name); return out; };
    const fingerL = countPat(FINGER_PAT, 'L'), fingerR = countPat(FINGER_PAT, 'R');
    const toeL = countPat(TOE_PAT, 'L'), toeR = countPat(TOE_PAT, 'R');
    return [
      part('head', 'Head (đầu)', hasRole('head'), hasRole('head') ? [sc.nodes[roles.head].name] : []),
      part('neck', 'Neck (cổ)', hasRole('neck'), hasRole('neck') ? [sc.nodes[roles.neck].name] : []),
      part('chest', 'Chest (ngực)', hasRole('chest'), hasRole('chest') ? [sc.nodes[roles.chest].name] : []),
      part('spine', 'Spine (cột sống)', hasRole('spine'), hasRole('spine') ? [sc.nodes[roles.spine].name] : []),
      part('pelvis', 'Pelvis (xương chậu)', hasRole('hips'), hasRole('hips') ? [sc.nodes[roles.hips].name] : []),
      part('shoulder', 'Shoulder (vai)', hasRole('shoulder_L') || hasRole('shoulder_R'), sideBones('shoulder'), 'name', (!hasRole('shoulder_L') || !hasRole('shoulder_R')) ? 'thiếu 1 bên vai (suy từ cha của cánh tay khi có)' : ''),
      part('upperarm', 'Upper Arm (cánh tay trên)', hasRole('upperarm_L') || hasRole('upperarm_R'), sideBones('upperarm')),
      part('lowerarm', 'Lower Arm (cẳng tay)', hasRole('lowerarm_L') || hasRole('lowerarm_R'), sideBones('lowerarm')),
      part('hand', 'Hand (bàn tay)', hasRole('hand_L') || hasRole('hand_R'), sideBones('hand')),
      part('finger', 'Finger (ngón tay)', fingerL + fingerR > 0, [], fingerL + fingerR > 0 ? 'name' : 'missing',
        fingerL + fingerR > 0 ? ('trái ' + fingerL + ' xương ngón · phải ' + fingerR + ' xương ngón') : 'không có xương ngón — bàn tay mitten (không làm được hình tay)'),
      part('hip', 'Hip (hông/chân trên)', hasRole('upperleg_L') || hasRole('upperleg_R'), sideBones('upperleg')),
      part('upperleg', 'Upper Leg (đùi)', hasRole('upperleg_L') || hasRole('upperleg_R'), sideBones('upperleg')),
      part('lowerleg', 'Lower Leg (cẳng chân)', hasRole('lowerleg_L') || hasRole('lowerleg_R'), sideBones('lowerleg')),
      part('foot', 'Foot (bàn chân)', hasRole('foot_L') || hasRole('foot_R'), sideBones('foot')),
      part('toe', 'Toe (ngón chân)', toeL + toeR > 0, [], toeL + toeR > 0 ? 'name' : 'missing',
        toeL + toeR > 0 ? ('trái ' + toeL + ' · phải ' + toeR + ' xương ngón chân') : 'không có xương ngón chân'),
    ];
  }

  /* ================= 5 · TỈ LỆ CƠ THỂ (người thật — tham chiếu) ================= */
  /* Tham chiếu người trưởng thành (phần của chiều cao H): đầu 1/7,5 ≈ 0,133;
     chân (hông→đế) 0,53; tay (vai→đầu ngón) 0,44; thân (hông→cổ) 0,30.
     Vai/hông đo theo KHOẢNG CÁCH KHỚP (không phải bề rộng ngoài cơ thể):
     vai (khớp vai trái→phải) ≈ 0,21×H, hông (khớp hông trái→phải) ≈ 0,11×H.
     Chibi/tượng stylized lệch nhiều là BÌNH THƯỜNG — chỉ cảnh báo (warn),
     không kết luận sai, trừ khi lệch > 50%. */
  const REF_RATIOS = { head: 0.133, leg: 0.53, arm: 0.44, shoulderW: 0.21, hipW: 0.11, torso: 0.30 };
  function measureProportions(sc, roles, W, heightM) {
    const P = j => (j != null && W[j] ? [W[j][12], W[j][13], W[j][14]] : null);
    const d = (a, b) => (a && b && hasM()) ? M.dist(a, b) : null;
    const out = [];
    const H = heightM > 0 ? heightM : null;
    const push = (id, label, valueM, refKey) => {
      if (valueM == null || !H) { out.push({ id, label, valueM: null, ratio: null, ref: REF_RATIOS[refKey], status: 'missing', note: 'không đo được (thiếu xương)' }); return; }
      const ratio = valueM / H, ref = REF_RATIOS[refKey], dev = Math.abs(ratio - ref) / ref;
      out.push({ id, label, valueM: r2(valueM), ratio: r2(ratio), ref, status: dev > 0.5 ? 'error' : dev > 0.2 ? 'warn' : 'ok',
        note: dev > 0.2 ? ('lệch ' + Math.round(dev * 100) + '% so với người thật (' + ref + '×H) — chibi/stylized có thể lệch thật, chỉ cảnh báo') : '' });
    };
    const headTop = roles.head != null ? sc.nodes[roles.head].children.map(c => P(c)).find(p => p) : null;
    const headLen = d(P(roles.neck), P(roles.head));
    push('head', 'Đầu (cổ→đỉnh đầu ước lượng)', headLen != null ? headLen * 1.9 : (headTop && P(roles.neck) ? d(P(roles.neck), headTop) : null), 'head');
    const hipsP = P(roles.hips), footL = P(roles.foot_L), footR = P(roles.foot_R);
    const legLen = hipsP && (footL || footR) ? Math.abs(hipsP[1] - (footL || footR)[1]) : null;
    push('leg', 'Chân (hông→mắt cá)', legLen, 'leg');
    const shL = P(roles.upperarm_L), shR = P(roles.upperarm_R), haL = P(roles.hand_L), haR = P(roles.hand_R);
    const armLen = (shL && haL) ? d(shL, haL) * 1.3 : (shR && haR) ? d(shR, haR) * 1.3 : null; // vai→cổ tay + bàn tay ≈ 30% độ dài vai→cổ tay
    push('arm', 'Tay (vai→đầu ngón ước lượng)', armLen, 'arm');
    push('shoulderW', 'Vai rộng (vai trái→vai phải)', (shL && shR) ? d(shL, shR) : null, 'shoulderW');
    const hipL = P(roles.upperleg_L), hipR = P(roles.upperleg_R);
    push('hipW', 'Hông rộng (hông trái→hông phải)', (hipL && hipR) ? d(hipL, hipR) : null, 'hipW');
    push('torso', 'Thân (hông→cổ)', d(hipsP, P(roles.neck)), 'torso');
    return out;
  }

  /* ================= 6 · PHÂN TÍCH SCENE (hàm chính) ================= */
  function analyzeScene(sc, opts) {
    opts = opts || {};
    const issues = [];
    const issue = (code, severity, part, message, value) => issues.push({ code, severity, part, message, value: value == null ? '' : String(value) });
    const report = { version: 1, name: sc.name || '(không tên)', source: sc.source || '', sourceFile: sc.sourceFile || '',
      at: new Date().toISOString(), errors: [], ok: true };
    try {
      /* --- hierarchy trước (tránh worldRest treo khi có chu trình) --- */
      const hier = checkHierarchy(sc);
      if (!hier.ok) {
        issue('HIERARCHY_INVALID', 'error', 'skeleton', 'Bone hierarchy không hợp lệ: ' + hier.bad.slice(0, 3).join('; ') + (hier.cycles ? (' · ' + hier.cycles + ' chu trình cha–con') : ''), hier.bad.length + ' lỗi');
        report.hierarchyOk = false;
      } else report.hierarchyOk = true;

      /* --- counts --- */
      let verts = 0, tris = 0, mats = 0, texs = 0;
      const matNames = [];
      for (const m of sc.meshes) {
        verts += m.pos.length / 3;
        tris += m.idx ? m.idx.length / 3 : m.pos.length / 9;
        if (m.color || m.image) { mats++; if (m.name) matNames.push(m.name); }
        if (m.image && m.image.bytes) texs++;
      }
      report.counts = { meshes: sc.meshes.length, vertices: verts, polygons: tris, materials: mats, textures: texs, materialNames: matNames.slice(0, 12) };
      if (!sc.meshes.length) issue('NO_MESH', 'error', 'mesh', 'Không có mesh nào — file chỉ có skeleton/animation hoặc rỗng', '0 mesh');
      if (!sc.joints.length) issue('NO_SKELETON', 'error', 'skeleton', 'Không có skeleton (0 xương) — nhân vật chưa rig, cần Auto-Rig (AccuRIG) trước khi làm animation', '0 bones');
      if (sc.meshes.length && !texs) issue('TEXTURE_MISSING', 'info', 'material', 'Không có texture nhúng — nhân vật dùng màu trơn/vertex color (bình thường với stylized/chibi)', mats + ' material · 0 texture');

      /* --- skeleton --- */
      const roles = hasSK() ? SK.roles(sc) : {};
      const jointSet = new Set(sc.joints);
      const topJoints = sc.joints.filter(j => sc.nodes[j].parent == null || !jointSet.has(sc.nodes[j].parent));
      let rootOk = false, rootName = '';
      if (topJoints.length) {
        const tj = topJoints[0];
        rootName = sc.nodes[tj].name;
        const p = sc.nodes[tj].parent;
        rootOk = p == null || /root|armature/i.test(sc.nodes[p] ? sc.nodes[p].name : '');
      }
      if (sc.joints.length && !rootOk) issue('NO_ROOT', 'error', 'skeleton', 'Skeleton không có Root — xương trên cùng "' + rootName + '" có cha là node thường (không phải Root/Armature), retarget/export có thể lệch gốc', rootName);
      let maxDepth = 0;
      const depth = j => { let d = 0, cur = j, seen = new Set(); while (cur != null && !seen.has(cur) && d <= sc.nodes.length) { seen.add(cur); cur = sc.nodes[cur].parent; d++; } return d; };
      for (const j of sc.joints) maxDepth = Math.max(maxDepth, depth(j));
      const Wraw = report.hierarchyOk && hasSK() ? SK.worldRest(sc) : null;
      /* BVH: offsets trong file là cm (04_bvh.js write dùng scale 100 m→cm,
         parse giữ nguyên số cm) → mọi số đo phải ×0,01 mới ra mét. GLB/FBX/OBJ
         đã là mét (FBX parse chuẩn hoá theo UnitScaleFactor).
         BVH rest = offsets-only (gốc ở 0, xương thõng xuống dưới gốc) nên đo
         bbox/ground ở FRAME 0 của clip đầu (tư thế đứng thật), không đo rest. */
      const unitScale = sc.source === 'bvh' ? 0.01 : 1;
      let W = Wraw;
      if (sc.source === 'bvh' && sc.anims.length && hasSK()) {
        try { W = SK.worldAt(sc, sc.anims[0], 0); report.poseSource = 'BVH frame 0 (rest offsets thõng xuống gốc nên không đo rest)'; }
        catch (e) { W = Wraw; }
      }
      if (W && unitScale !== 1) W = W.map(m => { const c = Array.from(m); c[12] *= unitScale; c[13] *= unitScale; c[14] *= unitScale; return c; });
      if (unitScale !== 1) report.units = { source: 'bvh', note: 'BVH offsets là cm — đã ×0,01 về mét khi đo' };
      const bones = [];
      if (W) {
        for (const j of sc.joints) {
          const n = sc.nodes[j], p = n.parent;
          const wp = [W[j][12], W[j][13], W[j][14]];
          let lenM = null;
          if (p != null && W[p]) lenM = M.dist(wp, [W[p][12], W[p][13], W[p][14]]);
          bones.push({ name: n.name, parent: p != null ? sc.nodes[p].name : null, pos: wp.map(r2), lengthM: lenM == null ? null : r2(lenM) });
          if (lenM != null && lenM < 0.001) issue('BONE_MISPLACED', 'warn', n.name, 'Bone dài ~0 mm — xương trùng vị trí với cha (có thể là bone phụ/helper hoặc lỗi xuất)', '0 mm');
        }
      }
      report.skeleton = { bones: sc.joints.length, hasRoot: rootOk, rootName, topJoints: topJoints.map(j => sc.nodes[j].name), maxDepth, boneList: bones.slice(0, 200), boneListTruncated: bones.length > 200 };

      /* --- bbox / kích thước / ground / hướng --- */
      let bbox = null, heightM = 0;
      if (W && sc.meshes.length) {
        const pts = skinnedPoints(sc, W, 200000);
        bbox = bboxOf(pts);
      }
      if (!bbox && W && sc.joints.length) {
        const pts = sc.joints.map(j => [W[j][12], W[j][13], W[j][14]]);
        bbox = bboxOf(pts);
      }
      if (bbox) {
        heightM = bbox.size[1];
        report.bbox = { min: bbox.min.map(r2), max: bbox.max.map(r2), size: bbox.size.map(r2), center: bbox.center.map(r2),
          heightM: r2(bbox.size[1]), widthM: r2(bbox.size[0]), depthM: r2(bbox.size[2]) };
        report.ground = { soleMm: mm(bbox.min[1]), status: bbox.min[1] > 0.005 ? 'floating' : bbox.min[1] < -0.005 ? 'sinking' : 'on-ground',
          note: bbox.min[1] > 0.005 ? ('đế chân lơ lửng ' + mm(bbox.min[1]) + ' mm trên mặt đất') : bbox.min[1] < -0.005 ? ('đế chân chìm ' + mm(-bbox.min[1]) + ' mm dưới mặt đất') : 'đế chân chạm đất (≈0 mm)' };
        if (bbox.min[1] > 0.005) issue('GROUND_FLOAT', 'warn', 'ground', 'Nhân vật lơ lửng trên mặt đất', '+' + mm(bbox.min[1]) + ' mm');
        if (bbox.min[1] < -0.005) issue('GROUND_SINK', 'warn', 'ground', 'Nhân vật chìm dưới mặt đất', mm(bbox.min[1]) + ' mm');
      } else {
        report.bbox = null; report.ground = { soleMm: null, status: 'unknown', note: 'không đo được (không mesh, không xương)' };
      }
      /* hướng: trục cột sống + hướng mặt */
      if (W && roles.hips != null && roles.head != null) {
        const hips = [W[roles.hips][12], W[roles.hips][13], W[roles.hips][14]];
        const head = [W[roles.head][12], W[roles.head][13], W[roles.head][14]];
        const spineDir = M.norm(M.sub(head, hips));
        const upness = Math.abs(spineDir[1]);
        let facing = 'unknown', fwd = null;
        const shL = roles.upperarm_L != null ? [W[roles.upperarm_L][12], W[roles.upperarm_L][13], W[roles.upperarm_L][14]] : null;
        const shR = roles.upperarm_R != null ? [W[roles.upperarm_R][12], W[roles.upperarm_R][13], W[roles.upperarm_R][14]] : null;
        if (shL && shR) {
          const right = M.norm(M.sub(shR, shL));
          fwd = M.norm(M.cross(spineDir, right));
          const ax = Math.abs(fwd[0]) > Math.abs(fwd[2]) ? (fwd[0] > 0 ? '+X' : '-X') : (fwd[2] > 0 ? '+Z' : '-Z');
          facing = ax + ' (' + fwd.map(v => r1(v)).join(', ') + ')';
        } else if (roles.foot_L != null && roles.toe_L != null) {
          const f = [W[roles.foot_L][12], W[roles.foot_L][13], W[roles.foot_L][14]];
          const t = [W[roles.toe_L][12], W[roles.toe_L][13], W[roles.toe_L][14]];
          fwd = M.norm(M.sub(t, f)); fwd[1] = 0; fwd = M.norm(fwd);
          facing = (Math.abs(fwd[0]) > Math.abs(fwd[2]) ? (fwd[0] > 0 ? '+X' : '-X') : (fwd[2] > 0 ? '+Z' : '-Z')) + ' (theo hướng ngón chân)';
        }
        const upAxis = bbox ? (['X', 'Y', 'Z'])[bbox.size.indexOf(Math.max(bbox.size[0], bbox.size[1], bbox.size[2]))] : 'Y';
        report.orientation = { upAxis, facing, spineUpness: r2(upness), spineDir: spineDir.map(r1),
          lyingHorizontal: upness < 0.5 };
        if (upness < 0.5) issue('LYING_HORIZONTAL', 'error', 'orientation', 'Nhân vật NẰM NGANG — trục cột sống gần như nằm ngang (upness ' + r2(upness) + ' < 0,5), cần xoay về đứng thẳng trước khi rig/animate', 'upness ' + r2(upness));
        else if (upness < 0.8) issue('SKELETON_WRONG_DIR', 'warn', 'orientation', 'Skeleton nghiêng — trục cột sống lệch khỏi trục đứng (upness ' + r2(upness) + ' < 0,8)', 'upness ' + r2(upness));
        if (upAxis !== 'Y') issue('SKELETON_WRONG_DIR', 'warn', 'orientation', 'Trục cao nhất là ' + upAxis + ' (không phải Y) — file có thể Z-up hoặc nhân vật nằm ngang; kiểm tra lại khi import', 'up=' + upAxis);
      } else report.orientation = { upAxis: 'unknown', facing: 'unknown', spineUpness: null, lyingHorizontal: false };

      /* --- connectivity + weights --- */
      const conn = [];
      for (const m of sc.meshes) { const c = connectivity(m); conn.push({ components: c.components, largestShare: r2(c.largestShare), isolatedVerts: c.isolatedVerts, degenerateTrisEst: c.degenerateTotal, sampled: c.sampled }); }
      const totalComp = conn.reduce((s, c) => s + c.components, 0);
      const worstShare = conn.length ? Math.min(...conn.map(c => c.largestShare)) : 1;
      const totalIso = conn.reduce((s, c) => s + c.isolatedVerts, 0);
      report.connectivity = { meshes: conn, totalComponents: totalComp, worstLargestShare: worstShare, isolatedVerts: totalIso };
      if (totalComp > sc.meshes.length && worstShare < 0.9) issue('MESH_DISCONNECTED', 'warn', 'mesh', 'Mesh không liên kết — ' + totalComp + ' mảnh rời (mảnh lớn nhất chỉ ' + Math.round(worstShare * 100) + '% đỉnh), có thể là nhiều mảnh rời thật (phụ kiện) hoặc mesh vỡ', totalComp + ' components');
      if (totalIso > 0) issue('MESH_DISCONNECTED', 'warn', 'mesh', totalIso + ' đỉnh rời (không thuộc tam giác nào)', totalIso + ' verts');
      report.weights = weightStats(sc);
      if (sc.joints.length && report.weights.sampledVerts) {
        const uw = report.weights.unweighted / report.weights.sampledVerts;
        if (report.weights.unweighted > 0) issue('WEIGHT_UNNORMALIZED', uw > 0.05 ? 'error' : 'warn', 'weights',
          Math.round(uw * 100) + '% đỉnh mẫu không có weight (sum=0) — đỉnh đó không theo xương nào, sẽ đứng yên khi animate', report.weights.unweighted + '/' + report.weights.sampledVerts + ' verts');
        const un = report.weights.unnormalized / report.weights.sampledVerts;
        if (un > 0.02) issue('WEIGHT_UNNORMALIZED', 'warn', 'weights', Math.round(un * 100) + '% đỉnh mẫu có tổng weight ≠ 1 (±0,01) — skin có thể co/giãn sai', report.weights.unnormalized + ' verts');
      }

      /* --- body parts + proportions --- */
      report.bodyParts = detectBodyParts(sc, roles);
      const missingParts = report.bodyParts.filter(p => !p.detected).map(p => p.label);
      if (sc.joints.length) {
        if (!report.bodyParts.find(p => p.id === 'finger').detected) issue('FINGER_MISSING', 'info', 'hand', 'Không có xương ngón tay — bàn tay mitten, không làm được hình tay/ngón (cần rebuild tay nếu muốn)', '0 finger bones');
        if (!report.bodyParts.find(p => p.id === 'toe').detected) issue('TOE_MISSING', 'info', 'foot', 'Không có xương ngón chân', '0 toe bones');
      }
      report.proportions = measureProportions(sc, roles, W, heightM);
      for (const pr of report.proportions) {
        if (pr.status === 'warn') issue('RATIO_ABNORMAL', 'warn', 'proportions', pr.label + ' lệch so với người thật (' + pr.ratio + '×H vs chuẩn ' + pr.ref + '×H)', pr.label);
        else if (pr.status === 'error') issue('RATIO_ABNORMAL', 'error', 'proportions', pr.label + ' lệch NẶNG so với người thật (' + pr.ratio + '×H vs chuẩn ' + pr.ref + '×H)', pr.label);
      }

      /* --- animations --- */
      report.animations = [];
      for (const a of sc.anims) {
        const info2 = { name: a.name, fps: a.fps, frames: a.n, durationS: a.fps > 0 ? r2(a.n / a.fps) : null, tracks: a.tracks ? a.tracks.size : 0, bonesAnimated: 0, hasNaN: false, rootMotionMm: 0, empty: false };
        if (!a.n || !a.tracks || !a.tracks.size) { info2.empty = true; issue('ANIM_BROKEN', 'error', 'animation', 'Clip "' + a.name + '" rỗng (0 frame hoặc 0 track)', a.name); }
        else {
          info2.bonesAnimated = a.tracks.size;
          let nanFound = false;
          const step = Math.max(1, Math.floor(a.n / 20));
          for (const [ji, tr] of a.tracks) {
            for (let k = 0; k < a.n; k += step) {
              if (tr.r) for (let c = 0; c < 4; c++) { const v = tr.r[k * 4 + c]; if (v != null && !Number.isFinite(v)) nanFound = true; }
              if (tr.t) for (let c = 0; c < 3; c++) { const v = tr.t[k * 3 + c]; if (v != null && !Number.isFinite(v)) nanFound = true; }
            }
            if (nanFound) break;
          }
          info2.hasNaN = nanFound;
          if (nanFound) issue('ANIM_NAN', 'error', 'animation', 'Clip "' + a.name + '" có giá trị NaN/Infinity trong track', a.name);
          /* root motion: hông dịch chuyển ngang tối đa so với frame 0 */
          const hipsTr = roles.hips != null ? a.tracks.get(roles.hips) : null;
          if (hipsTr && hipsTr.t) {
            let mx = 0;
            for (let k = 0; k < a.n; k++) { const dx = hipsTr.t[k * 3] - hipsTr.t[0], dz = hipsTr.t[k * 3 + 2] - hipsTr.t[2]; mx = Math.max(mx, Math.hypot(dx, dz)); }
            info2.rootMotionMm = mm(mx * unitScale);
          }
        }
        if (a.fps <= 0) issue('ANIM_BROKEN', 'error', 'animation', 'Clip "' + a.name + '" có fps không hợp lệ (' + a.fps + ')', a.name);
        report.animations.push(info2);
      }
      if (!sc.anims.length && sc.joints.length) issue('NO_ANIMS', 'info', 'animation', 'Rigged nhưng không có animation clip nào — nhân vật tĩnh, cần tạo clip (Idle/Walk/…) sau', '0 clips');

      /* --- điểm --- */
      const nErr = issues.filter(i => i.severity === 'error').length;
      const nWarn = issues.filter(i => i.severity === 'warn').length;
      const nInfo = issues.filter(i => i.severity === 'info').length;
      const score = clamp(100 - nErr * 12 - nWarn * 5 - nInfo * 1, 0, 100);
      report.validation = issues;
      report.summary = { errors: nErr, warns: nWarn, infos: nInfo, missingParts, score,
        grade: score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F',
        verdict: nErr === 0 && nWarn === 0 ? 'Sẵn sàng rig/animate' : nErr === 0 ? 'Dùng được — có cảnh báo cần xem' : 'Chưa dùng được — phải sửa lỗi error trước' };
    } catch (e) {
      report.errors.push('analyzeScene lỗi: ' + (e && e.message ? e.message : String(e)));
      report.validation = issues;
      report.summary = { errors: issues.filter(i => i.severity === 'error').length + 1, warns: 0, infos: 0, missingParts: [], score: 0, grade: 'F', verdict: 'Lỗi phân tích — xem report.errors' };
    }
    return report;
  }

  /* ================= 7 · SO SÁNH ROUND-TRIP (Part 13.2) ================= */
  /* So 2 báo cáo (trước/sau 1 vòng xuất→nhập, vd. CaRong → Blender → CaRong):
     khớp xương theo tên, khớp clip theo tên, lệch bbox, lệch weight. */
  function roundTripCompare(repA, repB) {
    const namesA = new Set((repA.skeleton ? repA.skeleton.boneList : []).map(b => b.name));
    const namesB = new Set((repB.skeleton ? repB.skeleton.boneList : []).map(b => b.name));
    let inter = 0; for (const n of namesA) if (namesB.has(n)) inter++;
    const union = new Set([...namesA, ...namesB]).size;
    const boneMatchPct = union === 0 ? 100 : r1(inter / union * 100);
    const clipsA = new Map((repA.animations || []).map(a => [a.name, a]));
    const clipsB = new Map((repB.animations || []).map(a => [a.name, a]));
    let clipInter = 0; const clipFrames = [];
    for (const [n, a] of clipsA) if (clipsB.has(n)) { clipInter++; clipFrames.push({ name: n, framesA: a.frames, framesB: clipsB.get(n).frames, framesMatch: a.frames === clipsB.get(n).frames }); }
    const clipUnion = new Set([...clipsA.keys(), ...clipsB.keys()]).size;
    const clipMatchPct = clipUnion ? r1(clipInter / clipUnion * 100) : (clipsA.size === 0 && clipsB.size === 0 ? 100 : 0);
    let bboxDiffMm = null;
    if (repA.bbox && repB.bbox) {
      bboxDiffMm = 0;
      for (let i = 0; i < 3; i++) bboxDiffMm = Math.max(bboxDiffMm, Math.abs(repA.bbox.size[i] - repB.bbox.size[i]));
      bboxDiffMm = mm(bboxDiffMm);
    }
    const wA = repA.weights || {}, wB = repB.weights || {};
    const weightDiff = (wA.avgBonesPerVert != null && wB.avgBonesPerVert != null) ? r2(Math.abs(wA.avgBonesPerVert - wB.avgBonesPerVert)) : null;
    const overallPct = r1((boneMatchPct + clipMatchPct + (bboxDiffMm != null && bboxDiffMm <= 1 ? 100 : bboxDiffMm != null && bboxDiffMm <= 10 ? 80 : bboxDiffMm != null ? 40 : 100)) / 3);
    return { boneMatchPct, bonesA: namesA.size, bonesB: namesB.size, bonesOnlyA: [...namesA].filter(n => !namesB.has(n)).slice(0, 10), bonesOnlyB: [...namesB].filter(n => !namesA.has(n)).slice(0, 10),
      clipMatchPct, clipsA: clipsA.size, clipsB: clipsB.size, clipFrames,
      bboxDiffMm, weightAvgBonesDiff: weightDiff, overallPct,
      verdict: overallPct >= 95 ? 'Round-trip khớp gần như hoàn toàn' : overallPct >= 80 ? 'Round-trip khớp tốt — xem mục lệch' : 'Round-trip LỆCH NHIỀU — kiểm tra xương/clip/bbox' };
  }

  /* ================= 8 · XUẤT / TÓM TẮT ================= */
  function exportJSON(report) { return JSON.stringify(report, null, 2); }
  function summaryText(r) {
    if (!r || r.ok === false) return 'Phân tích thất bại: ' + (r ? r.reason : 'không có báo cáo');
    const s = r.summary, c = r.counts, b = r.bbox;
    const lines = ['CHARACTER ANALYSIS REPORT — ' + r.name + ' (' + (r.format || r.source || '?') + ')',
      'Điểm: ' + s.score + '/100 (' + s.grade + ') — ' + s.verdict,
      'Kích thước: cao ' + (b ? b.heightM : '?') + ' m · rộng ' + (b ? b.widthM : '?') + ' m · sâu ' + (b ? b.depthM : '?') + ' m',
      'Mesh: ' + c.meshes + ' · đỉnh: ' + c.vertices + ' · polygon: ' + c.polygons + ' · material: ' + c.materials + ' · texture: ' + c.textures,
      'Xương: ' + r.skeleton.bones + ' · root: ' + (r.skeleton.hasRoot ? r.skeleton.rootName : 'KHÔNG CÓ') + ' · sâu tối đa: ' + r.skeleton.maxDepth,
      'Clip: ' + r.animations.length + ' (' + r.animations.map(a => a.name + ' ' + a.frames + 'f').join(', ') + ')',
      'Đế chân: ' + (r.ground ? r.ground.note : '?') + ' · hướng mặt: ' + (r.orientation ? r.orientation.facing : '?'),
      'Validation: ' + s.errors + ' error · ' + s.warns + ' warn · ' + s.infos + ' info'];
    for (const i of r.validation) lines.push('  [' + i.severity.toUpperCase() + '] ' + i.code + ' — ' + i.message + (i.value ? ' (' + i.value + ')' : ''));
    return lines.join('\n');
  }

  /* ================= 9 · TỰ KIỂM (Node + trình duyệt) ================= */
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: value == null ? '' : String(value), detail: detail || '' });
    try {
      if (!hasSK()) { ck('Cần module SK (02_skel.js)', false, 'SK chưa nạp'); return { pass: 0, fail: 1, total: 1, checks }; }
      /* 1 · mannequin chuẩn (không mesh): cao 1,76 m theo khớp (khớp thấp nhất
         Toe_End ở 0,02 m, đỉnh đầu 1,78 m); lỗi duy nhất là NO_MESH — skeleton-only
         là đầu vào hợp lệ, không phải lỗi xương */
      const mq = SK.buildSkeleton('mixamo', 1.78, false);
      const r1rep = analyzeScene(mq);
      const r1errs = r1rep.validation.filter(i => i.severity === 'error');
      ck('Mannequin 1,78 m: cao theo khớp 1,76 m ±1 cm, lỗi duy nhất là NO_MESH',
        Math.abs((r1rep.bbox ? r1rep.bbox.heightM : 0) - 1.76) <= 0.01 && r1errs.length === 1 && r1errs[0].code === 'NO_MESH',
        'cao ' + (r1rep.bbox ? r1rep.bbox.heightM : '?') + ' m · xương ' + r1rep.skeleton.bones + ' · error ' + r1rep.summary.errors + ' (' + r1errs.map(i => i.code).join(',') + ') · điểm ' + r1rep.summary.score,
        'buildSkeleton mixamo 1,78m, không mesh');
      /* 2 · mesh-only (không xương) → NO_SKELETON error */
      const mo = SK.newScene('meshonly');
      mo.meshes.push({ pos: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), nrm: null, uv: null, jnt: null, wgt: null, idx: new Uint32Array([0, 1, 2]), color: [1, 1, 1, 1], image: null });
      const r2rep = analyzeScene(mo);
      ck('Mesh-only: phát hiện NO_SKELETON (error)', r2rep.validation.some(i => i.code === 'NO_SKELETON' && i.severity === 'error'),
        r2rep.summary.errors + ' error · ' + r2rep.summary.verdict, '1 tam giác, 0 xương');
      /* 3 · nằm ngang (đổi Y↔Z của mọi t cục bộ — rest quay identity nên world cũng đổi) → LYING_HORIZONTAL */
      const ly = SK.buildSkeleton('mixamo', 1.78, false);
      for (const n of ly.nodes) { const t = n.t; n.t = [t[0], t[2], -t[1]]; }
      const r3rep = analyzeScene(ly);
      ck('Nằm ngang: phát hiện LYING_HORIZONTAL (error)', r3rep.validation.some(i => i.code === 'LYING_HORIZONTAL'),
        'upness ' + (r3rep.orientation ? r3rep.orientation.spineUpness : '?') + ' · ' + r3rep.validation.filter(i => i.code === 'LYING_HORIZONTAL').map(i => i.message).join('; ').slice(0, 120),
        'đổi Y↔Z mọi node t');
      /* 4 · chu trình cha–con không treo (hierarchy check trước worldRest) */
      const cy = SK.newScene('cycle');
      cy.nodes.push({ name: 'A', parent: 1, children: [], t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
      cy.nodes.push({ name: 'B', parent: 0, children: [], t: [0, 1, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
      cy.joints = [0, 1];
      let r4rep = null, threw = false;
      try { r4rep = analyzeScene(cy); } catch (e) { threw = true; }
      ck('Chu trình cha–con: HIERARCHY_INVALID, không treo/crash', !threw && r4rep && r4rep.validation.some(i => i.code === 'HIERARCHY_INVALID'),
        threw ? 'ném lỗi' : (r4rep ? r4rep.validation.filter(i => i.code === 'HIERARCHY_INVALID').length + ' issue' : 'không có báo cáo'), 'A↔B trỏ nhau');
      /* 5 · clip có NaN → ANIM_NAN */
      const na = SK.buildSkeleton('mixamo', 1.78, false);
      const tr = new Map();
      const rr = new Float32Array(8); rr[0] = NaN;
      tr.set(0, { r: rr, t: null });
      na.anims.push({ name: 'BrokenClip', fps: 30, n: 2, tracks: tr });
      const r5rep = analyzeScene(na);
      ck('Clip NaN: phát hiện ANIM_NAN (error)', r5rep.validation.some(i => i.code === 'ANIM_NAN'),
        r5rep.animations.map(a => a.name + ' hasNaN=' + a.hasNaN).join(', '), 'track r[0]=NaN');
      /* 6 · format chưa có: VRM/DAE trả "chưa có", không giả vờ */
      ck('VRM: formatInfo status "chưa có"', formatInfo('vrm') && formatInfo('vrm').status === 'chưa có', formatInfo('vrm') ? formatInfo('vrm').note.slice(0, 60) : 'không có', '');
      ck('DAE: via blender, status "chưa có"', formatInfo('dae') && formatInfo('dae').via === 'blender' && formatInfo('dae').status === 'chưa có', 'via ' + (formatInfo('dae') ? formatInfo('dae').via : '?'), '');
      /* 7 · round-trip: 2 báo cáo giống nhau → 100% */
      const rt = roundTripCompare(r1rep, r1rep);
      ck('Round-trip giống hệt nhau → 100%', rt.overallPct === 100 && rt.boneMatchPct === 100,
        'bone ' + rt.boneMatchPct + '% · clip ' + rt.clipMatchPct + '% · overall ' + rt.overallPct + '%', '');
      /* 8 · weight mannequin có mesh: tổng weight ≈ 1 */
      const mqw = SK.buildSkeleton('mixamo', 1.78, true);
      const r8rep = analyzeScene(mqw);
      ck('Mannequin có mesh: weight mẫu không unweighted', r8rep.weights.sampledVerts > 0 && r8rep.weights.unweighted === 0,
        r8rep.weights.sampledVerts + ' verts mẫu · avg ' + r8rep.weights.avgBonesPerVert + ' xương/đỉnh · unweighted ' + r8rep.weights.unweighted,
        'buildSkeleton withMesh=true');
    } catch (e) { checks.push({ name: 'selfCheck crash', ok: false, value: e.message, detail: '' }); }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { FORMATS, detectFormat, formatInfo, analyzeScene, analyzeFile, parseOBJMinimal,
    detectBodyParts, measureProportions, roundTripCompare, exportJSON, summaryText, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.ANALYZER = ANALYZER;
if (typeof module !== 'undefined' && module.exports) module.exports = ANALYZER;
