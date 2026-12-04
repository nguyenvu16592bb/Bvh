"use strict";
/* ===================================================================================
   67_autogenmesh.js — "AUTO GEN MESH": LÀM LẠI MESH SAU TEST (Đội K, v8)
   Tính năng MỚI HOÀN TOÀN — trong src/ KHÔNG có sẵn code remesh/decimate/retopo nào.
   Tham khảo (chỉ đọc, không copy): js/mesh/retopology.js của repo 3D-Model
   (cổng lệch hình học, mesh <200 tris không giảm, collapse theo chunk).
   • API: AUTOGENMESH = {analyzeMesh, extractFlaggedRegions, genMesh,
       preview, apply, undo, undoDepth, getPreview, retest, selfCheck,
       MAX_DEV_MM, P95_DEV_MM, MIN_TRIS}
   (genMesh là async — có yield giữa các chunk để UI cập nhật tiến trình và
   huỷ được; selfCheck dùng await genMesh(). Không có bản đồng bộ.)
   • Thuật toán decimate đã chọn: EDGE-COLLAPSE THAM LAM theo chi phí
     "độ dài cạnh × (1 + 2·độ gập mặt kề)" — KHÔNG phải quadric error đầy đủ
     (quadric cần ma trận 4×4/đỉnh + heap, nặng cho trang 1 file; edge-collapse
     theo cạnh + độ cong đủ giữ dáng ở mức target 25–100% và đo được bằng cổng
     lệch bên dưới). Cạnh biên (chỉ 1 tam giác kề) bị phạt ×1.5 để khỏi co biên.
     Đỉnh mới = trung điểm 2 đầu mút (không chọn đầu mút tốt hơn — trung điểm
     giữ đối xứng, cổng lệch sẽ chặn nếu lệch quá).
   • CỔNG LỆCH HÌNH HỌC (học cổng Retopology của studio 3D-Model):
     collapse theo chunk 400 cạnh; sau mỗi chunk đo lại đỉnh mới so với mặt gốc
     (khoảng cách điểm–tam giác gần nhất, qua lưới không gian): chunk nào vượt
     max > 10 mm hoặc p95 > 3 mm thì HOÀN LẠI chunk đó và DỪNG giảm lưới,
     giữ output tới trước chunk đó. Mesh < 200 tris KHÔNG BAO GIỜ giảm.
     Component < 16 tris không được bảo vệ riêng (khác 3D-Model — ghi rõ giới hạn).
   • VÙNG LỖI: genMesh NHẬN testResults làm đầu vào (KHÔNG tự chạy test lén).
     Chỉ các test weight mới xác định được vị trí đỉnh (xem extractFlaggedRegions);
     test xuyên / biến dạng KHÔNG có trong bộ test hiện tại (RIGTESTS + ADV.analyze
     không có test xuyên thân nào, không trả vị trí đỉnh) nên ghi rõ
     "không xác định được vùng" thay vì bịa vùng. Vùng lỗi xác định được thì
     được BẢO VỆ khi giảm lưới (không collapse cạnh chạm đỉnh đó) + làm mượt
     Laplacian CHỈ trong vùng đó (mỗi vòng dời tối đa 2 mm).
   • WEIGHT: đỉnh mới = gộp weight 2 đầu mút (cộng theo xương, giữ tối đa 4
     xương lớn nhất, chuẩn hoá tổng = 1); đỉnh weld gộp tương tự. Đỉnh chưa
     có weight thì giữ nguyên chưa có weight (không bịa weight).
   • WELD: chỉ gộp đỉnh trùng cả vị trí + UV + normal — đỉnh tách UV seam /
     cạnh cứng KHÔNG gộp (gộp sẽ loang texture + mịn cạnh cứng).
     Đo lệch dùng chỉ mục tam giác theo bbox (nở 1 ô) + danh sách tam giác
     lớn; đỉnh không đo được thì cổng lệch coi như vượt và hoàn lại chunk.
   • XƯƠNG + CLIP KHÔNG ĐỤNG: chỉ thay mảng sc.meshes; skeleton, IBM, anims
     giữ nguyên (clip nằm trên xương nên giữ nguyên) — selfCheck đếm khớp/clip
     trước/sau. UV giữ (trung bình khi gộp); color/image giữ nguyên theo mesh.
   • GIỚI HẠN TRUNG THỰC: không phải remesh đẳng hướng thật (không tạo lại
     lưới đều theo kích thước ô, không sửa topology thành quad); không sửa
     được biến dạng do xương sai / tỉ lệ sai; không sửa được xuyên thân do
     tư thế (chỉ giữ mật độ + làm mượt nhẹ vùng lỗi); cổng lệch đo theo mặt
     gốc ở tư thế nghỉ, không đo ở tư thế uốn.
   • Không chạm DOM. Giao diện ở 68_ui_autogenmesh.js. Không sửa file khác.
   =================================================================================== */
const AUTOGENMESH = (() => {
  const MAX_DEV_MM = 10, P95_DEV_MM = 3, MIN_TRIS = 200, CHUNK = 400, MAX_INF = 4;
  const DEGEN_AREA = 1e-9;   // tam giác diện tích < 1 mm² coi là suy biến
  const hasSK = () => typeof SK !== 'undefined', hasRIG = () => typeof RIG !== 'undefined';
  const hasRC = () => typeof RIGCHECK !== 'undefined';
  const tick = () => new Promise(r => setTimeout(r, 0));
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

  /* ================= tiện ích vector (tự chứa, không phụ thuộc M) ================= */
  const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vlen = a => Math.hypot(a[0], a[1], a[2]);
  const hyp3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);   // nhanh hơn Math.hypot ~3×; an toàn vì tọa độ cỡ mét, không tràn số
  const triArea2 = (P, a, b, c) => {   // = 2 × diện tích (scalar, không cấp phát)
    const abx = P[b * 3] - P[a * 3], aby = P[b * 3 + 1] - P[a * 3 + 1], abz = P[b * 3 + 2] - P[a * 3 + 2];
    const acx = P[c * 3] - P[a * 3], acy = P[c * 3 + 1] - P[a * 3 + 1], acz = P[c * 3 + 2] - P[a * 3 + 2];
    return hyp3(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx); };
  /* khoảng cách điểm–tam giác (closest point, Ericson 5.1.5), dạng scalar không cấp phát mảng
     (đường nóng của cổng lệch: mỗi chunk gọi ~10⁵ lần — bản dùng mảng vsub/vcross làm GC thrash,
     tab trình duyệt chết khi decimate hòa thượng 14.500 tris). Tam giác suy biến (diện tích ~0)
     làm các phép chia d1/(d1-d3)… thành 0/0 = NaN → trả khoảng cách tới 3 cạnh thay vì chạy công thức chung. */
  function ptdXYZ(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) {
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const apx = px - ax, apy = py - ay, apz = pz - az;
    const crx = aby * acz - abz * acy, cry = abz * acx - abx * acz, crz = abx * acy - aby * acx;
    if (crx * crx + cry * cry + crz * crz < 1e-24) return Math.min(segXYZ(px, py, pz, ax, ay, az, bx, by, bz), segXYZ(px, py, pz, bx, by, bz, cx, cy, cz), segXYZ(px, py, pz, cx, cy, cz, ax, ay, az));
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
    if (d1 <= 0 && d2 <= 0) return hyp3(apx, apy, apz);
    const bpx = px - bx, bpy = py - by, bpz = pz - bz;
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) return hyp3(bpx, bpy, bpz);
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return hyp3(apx - abx * v, apy - aby * v, apz - abz * v); }
    const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
    const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
    if (d6 >= 0 && d5 <= d6) return hyp3(cpx, cpy, cpz);
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return hyp3(apx - acx * w, apy - acy * w, apz - acz * w); }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
      return hyp3(bpx - (cx - bx) * w, bpy - (cy - by) * w, bpz - (cz - bz) * w); }
    const denom = 1 / (va + vb + vc), v = vb * denom, w = vc * denom;
    return hyp3(apx - abx * v - acx * w, apy - aby * v - acy * w, apz - abz * v - acz * w);
  }
  function pointTriDist(p, a, b, c) { return ptdXYZ(p[0], p[1], p[2], a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); }
  const segXYZ = (px, py, pz, ax, ay, az, bx, by, bz) => { const abx = bx - ax, aby = by - ay, abz = bz - az;
    const l2 = abx * abx + aby * aby + abz * abz || 1e-12;
    let t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    return hyp3(px - ax - abx * t, py - ay - aby * t, pz - az - abz * t); };
  const segDist = (p, a, b) => segXYZ(p[0], p[1], p[2], a[0], a[1], a[2], b[0], b[1], b[2]);
  /* ================= sao chép / đếm mesh ================= */
  function cloneMesh(m) {
    return { name: m.name, pos: Float32Array.from(m.pos), nrm: Float32Array.from(m.nrm),
      uv: m.uv ? Float32Array.from(m.uv) : null,
      jnt: m.jnt ? Uint16Array.from(m.jnt) : new Uint16Array(m.pos.length / 3 * 4),
      wgt: m.wgt ? Float32Array.from(m.wgt) : new Float32Array(m.pos.length / 3 * 4),
      idx: Uint32Array.from(m.idx), color: m.color ? m.color.slice() : [0.8, 0.8, 0.8, 1], image: m.image || null };
  }
  const meshEqual = (a, b) => {
    if (!a || !b) return false;
    if (a.pos.length !== b.pos.length || a.idx.length !== b.idx.length || a.jnt.length !== b.jnt.length || a.wgt.length !== b.wgt.length) return false;
    for (let i = 0; i < a.pos.length; i++) if (a.pos[i] !== b.pos[i]) return false;
    for (let i = 0; i < a.idx.length; i++) if (a.idx[i] !== b.idx[i]) return false;
    for (let i = 0; i < a.jnt.length; i++) if (a.jnt[i] !== b.jnt[i]) return false;
    for (let i = 0; i < a.wgt.length; i++) if (a.wgt[i] !== b.wgt[i]) return false;
    return true;
  };
  const meshesEqual = (A, B) => A.length === B.length && A.every((m, i) => meshEqual(m, B[i]));
  function sceneHeight(sc) {
    let h = 0;
    try { if (hasSK()) h = SK.height(sc).h || 0; } catch (e) { h = 0; }
    if (!(h > 1e-6)) { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (const m of sc.meshes) for (let i = 0; i < m.pos.length; i += 3)
        for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], m.pos[i + c]); hi[c] = Math.max(hi[c], m.pos[i + c]); }
      h = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); }
    return h > 1e-6 ? h : 1;
  }
  /* gộp weight: cộng theo xương, giữ tối đa 4 xương lớn nhất, chuẩn hoá tổng = 1.
     Tổng = 0 thì giữ nguyên chưa có weight (không bịa weight). */
  function mergeWeights(list) {   // list: [{j:Uint16Array(4), w:Float32Array(4)}...] hoặc [{bone, w}...]
    const map = new Map();
    for (const it of list) {
      if (it.bone != null) { if (it.w > 1e-6) map.set(it.bone, (map.get(it.bone) || 0) + it.w); continue; }
      for (let c = 0; c < 4; c++) { const w = it.w[c]; if (w > 1e-6) map.set(it.j[c], (map.get(it.j[c]) || 0) + w); }
    }
    const top = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_INF);
    const sum = top.reduce((s, x) => s + x[1], 0);
    const j = new Uint16Array(4), w = new Float32Array(4);
    if (sum <= 0) return { j, w };
    top.forEach(([bone, ww], i) => { j[i] = bone; w[i] = ww / sum; });
    return { j, w };
  }
  function vertWeightSum(m, v) { let s = 0; for (let c = 0; c < 4; c++) s += m.wgt[v * 4 + c]; return s; }
  function vertInfCount(m, v) { let n = 0; for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] > 1e-4) n++; return n; }

  /* khoá weld: vị trí + UV + normal (cùng vị trí nhưng khác UV/normal là đỉnh
     tách seam / cạnh cứng — KHÔNG được gộp, gộp sẽ loang texture + mịn cạnh cứng).
     UV lượng tử hoá 1e-4, normal 0.01 (đỉnh tách seam có normal y hệt nhau). */
  function weldKey(m, v, eps) {
    let k = Math.round(m.pos[v * 3] / eps) + ',' + Math.round(m.pos[v * 3 + 1] / eps) + ',' + Math.round(m.pos[v * 3 + 2] / eps);
    if (m.uv && m.uv.length >= (v + 1) * 2) k += '|' + Math.round(m.uv[v * 2] / 1e-4) + ',' + Math.round(m.uv[v * 2 + 1] / 1e-4);
    if (m.nrm && m.nrm.length >= (v + 1) * 3) k += '|' + Math.round(m.nrm[v * 3] / 0.01) + ',' + Math.round(m.nrm[v * 3 + 1] / 0.01) + ',' + Math.round(m.nrm[v * 3 + 2] / 0.01);
    return k;
  }
  /* ================= 1 · PHÂN TÍCH MESH ================= */
  function analyzeMesh(sc) {
    if (!sc || !sc.meshes) throw new Error('Chưa có mesh để phân tích (sc null hoặc không có meshes)');
    const H = sceneHeight(sc);
    const eps = Math.max(1e-6, 1e-5 * H);
    let segs = null;
    try { if (hasRIG() && sc.joints.length) segs = RIG.segments(sc).filter(s => s.deform); } catch (e) { segs = null; }
    const meshes = [], tot = { verts: 0, tris: 0, dupVerts: 0, dupPosVerts: 0, degenerateTris: 0, unusedVerts: 0, unweightedVerts: 0, leakVerts: 0 };
    for (const m of sc.meshes) {
      const nv = m.pos.length / 3, nt = m.idx.length / 3;
      const groups = new Map(), posGroups = new Map();
      for (let v = 0; v < nv; v++) {
        const key = weldKey(m, v, eps);
        groups.set(key, (groups.get(key) || 0) + 1);
        const pk = Math.round(m.pos[v * 3] / eps) + ',' + Math.round(m.pos[v * 3 + 1] / eps) + ',' + Math.round(m.pos[v * 3 + 2] / eps);
        posGroups.set(pk, (posGroups.get(pk) || 0) + 1);
      }
      let dup = 0; for (const [, n] of groups) dup += n - 1;
      let dupPos = 0; for (const [, n] of posGroups) dupPos += n - 1;
      let degen = 0; for (let t = 0; t < nt; t++) { const a = m.idx[t * 3], b = m.idx[t * 3 + 1], c = m.idx[t * 3 + 2];
        if (a === b || b === c || a === c || triArea2(m.pos, a, b, c) < 2 * DEGEN_AREA) degen++; }
      const used = new Uint8Array(nv); for (let i = 0; i < m.idx.length; i++) if (m.idx[i] < nv) used[m.idx[i]] = 1;
      let unused = 0; for (let v = 0; v < nv; v++) if (!used[v]) unused++;
      let unw = 0, maxSumErr = 0, maxInf = 0;
      for (let v = 0; v < nv; v++) { const s = vertWeightSum(m, v); if (s < 0.5) unw++; maxSumErr = Math.max(maxSumErr, Math.abs(s - 1)); maxInf = Math.max(maxInf, vertInfCount(m, v)); }
      /* weight rò (tiêu chí TƯƠNG ĐỐI, không ngưỡng tuyệt đối mới của bộ test):
         xương ảnh hưởng mạnh nhất (w > 0.3) nhưng đỉnh cách đoạn xương đó xa gấp
         đôi khoảng cách tới đoạn xương gần nhất, và xa hơn 2% chiều cao —
         tức weight kéo về xương xa trong khi có xương khác sát đỉnh hơn. */
      let leak = 0; const leakByBone = {};
      if (segs && segs.length > 1) {
        for (let v = 0; v < nv; v++) {
          let dom = -1, dw = 0; for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] > dw) { dw = m.wgt[v * 4 + c]; dom = m.jnt[v * 4 + c]; }
          if (dom < 0 || dw <= 0.3) continue;
          const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
          let dDom = Infinity, dMin = Infinity;
          for (const s of segs) { const d = segDist(p, s.a, s.b); if (s.k === dom) dDom = d; if (d < dMin) dMin = d; }
          if (dDom > 2 * dMin && dDom > 0.02 * H) { leak++; const nm = sc.nodes[sc.joints[dom]] ? sc.nodes[sc.joints[dom]].name : ('xương ' + dom); leakByBone[nm] = (leakByBone[nm] || 0) + 1; }
        }
      }
      meshes.push({ name: m.name || 'mesh', verts: nv, tris: nt, dupVerts: dup, dupPosVerts: dupPos, degenerateTris: degen,
        unusedVerts: unused, unweightedVerts: unw, maxSumErr: +maxSumErr.toFixed(5), maxInf, leakVerts: leak, leakByBone });
      tot.verts += nv; tot.tris += nt; tot.dupVerts += dup; tot.dupPosVerts += dupPos; tot.degenerateTris += degen; tot.unusedVerts += unused; tot.unweightedVerts += unw; tot.leakVerts += leak;
    }
    let noWeightBones = [];
    try { if (hasRIG()) noWeightBones = RIG.weightStats(sc).noWeightBones || []; } catch (e) { /* không đo được thì để rỗng */ }
    return { ok: true, H: +H.toFixed(3), meshes, totals: tot, noWeightBones,
      note: 'dupVerts = đỉnh trùng vị trí + UV + normal (gộp được, không loang texture); dupPosVerts = trùng vị trí nhưng khác UV/normal (tách seam / cạnh cứng — giữ nguyên, không gộp). Weight rò đo bằng tiêu chí tương đối (xương mạnh nhất xa gấp đôi xương gần nhất) — bộ test hiện tại không có ngưỡng rò chuẩn nên đây là ngưỡng heuristic của đội K, ghi rõ để khỏi nhầm với ngưỡng bộ test.' };
  }

  /* ================= 2 · VÙNG LỖI TỪ KẾT QUẢ TEST TRUYỀN VÀO =================
     testResults chấp nhận 3 dạng (không tự chạy test lén):
     • mảng ADV.analyze: [{id, level, msg}]
     • kết quả RIGCHECK.runRigTests: {results:[{id, status, ...}]}
     • kết quả SKELAI.runRigTest: {fails:[{id}], warns:[{id}]}
     Chỉ test weight mới xác định được vị trí đỉnh. Test xuyên / biến dạng
     KHÔNG có trong bộ test hiện tại nên mọi id khác đều ghi rõ
     "không xác định được vùng" — không bịa vùng. */
  const WEIGHT_KINDS = {
    weight_rò: ['t_skin_unweighted', 'tr_skin', 'unw'],
    weight_lệch: ['t_skin_sum', 'wsum'],
    weight_quá_4_xương: ['t_skin_maxinf'],
  };
  function extractFlaggedRegions(sc, testResults) {
    const items = [];   // {id, status}
    if (Array.isArray(testResults)) for (const it of testResults) {
      if (it && it.id) items.push({ id: it.id, status: it.level === 'FAIL' ? 'FAIL' : it.level === 'WARN' ? 'WARN' : 'PASS' });
    } else if (testResults && Array.isArray(testResults.results)) for (const r of testResults.results) {
      if (r && r.id) items.push({ id: r.id, status: r.status || 'WARN' });
    } else if (testResults && (Array.isArray(testResults.fails) || Array.isArray(testResults.warns))) {
      for (const f of testResults.fails || []) if (f && f.id) items.push({ id: f.id, status: 'FAIL' });
      for (const f of testResults.warns || []) if (f && f.id) items.push({ id: f.id, status: 'WARN' });
    }
    if (!testResults) return { regions: [], sourceNote: 'không có kết quả test truyền vào — không xác định được vùng lỗi (genMesh không tự chạy test lén)' };
    if (!items.length) return { regions: [], sourceNote: 'kết quả test truyền vào không có mục nào đọc được (không phải dạng ADV / runRigTests / runRigTest)' };
    const byKind = new Map();
    const addRegion = (kind, status, note) => { if (!byKind.has(kind)) byKind.set(kind, { kind, status, verts: 0, note: note || '' }); };
    for (const it of items) {
      if (it.status === 'PASS') continue;
      let kind = null;
      for (const k in WEIGHT_KINDS) if (WEIGHT_KINDS[k].includes(it.id)) kind = k;
      if (kind === 'weight_quá_4_xương') addRegion(kind, it.status, 'không xác định được vùng: định dạng mesh của trang chỉ chứa tối đa 4 xương/đỉnh nên không có đỉnh nào vượt 4 trong dữ liệu này');
      else if (kind) addRegion(kind, it.status, kind === 'weight_rò' ? 'đỉnh chưa gắn da (tổng weight < 0,5) + đỉnh weight rò theo tiêu chí tương đối của analyzeMesh' : 'đỉnh có tổng weight lệch khỏi 1 quá 0,05');
      else addRegion('test:' + it.id, it.status, 'không xác định được vùng đỉnh từ kết quả test này (test không trả vị trí đỉnh; vd. lỗi cây xương / vai trò / đối xứng, không phải lỗi mesh)');
    }
    const regions = [...byKind.values()];
    if (!regions.length) return { regions, sourceNote: 'mọi mục test truyền vào đều PASS — không có vùng lỗi nào' };
    return { regions, sourceNote: 'vùng lỗi lấy từ ' + items.filter(i => i.status !== 'PASS').length + ' mục test FAIL/WARN truyền vào; vùng xuyên thân / biến dạng: KHÔNG có test nào trong bộ test hiện tại xác định được vị trí đỉnh nên không có vùng này (không bịa)' };
  }
  /* tập đỉnh lỗi trên 1 mesh đã làm sạch, theo kind đã xác định được */
  function flaggedVertsFor(m, kinds, leakSet) {
    const out = new Set(), nv = m.pos.length / 3;
    if (kinds.has('weight_rò')) for (let v = 0; v < nv; v++) if (vertWeightSum(m, v) < 0.5 || (leakSet && leakSet.has(v))) out.add(v);
    if (kinds.has('weight_lệch')) for (let v = 0; v < nv; v++) if (Math.abs(vertWeightSum(m, v) - 1) > 0.05) out.add(v);
    return out;
  }
  function leakVertsOf(m, sc, H) {   // tập đỉnh rò trên mesh m (tiêu chí như analyzeMesh)
    const out = new Set(); if (!hasRIG() || !sc.joints.length) return out;
    let segs = null; try { segs = RIG.segments(sc).filter(s => s.deform); } catch (e) { return out; }
    if (!segs || segs.length < 2) return out;
    const nv = m.pos.length / 3;
    for (let v = 0; v < nv; v++) {
      let dom = -1, dw = 0; for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] > dw) { dw = m.wgt[v * 4 + c]; dom = m.jnt[v * 4 + c]; }
      if (dom < 0 || dw <= 0.3) continue;
      const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
      let dDom = Infinity, dMin = Infinity;
      for (const s of segs) { const d = segDist(p, s.a, s.b); if (s.k === dom) dDom = d; if (d < dMin) dMin = d; }
      if (dDom > 2 * dMin && dDom > 0.02 * H) out.add(v);
    }
    return out;
  }

  /* ================= LÀM SẠCH 1 MESH ================= */
  function cleanMesh(m, H) {
    const nv = m.pos.length / 3, eps = Math.max(1e-6, 1e-5 * H);
    const groups = new Map();
    for (let v = 0; v < nv; v++) {
      const key = weldKey(m, v, eps);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(v);
    }
    const repOf = new Int32Array(nv); const P = [], J = [], W = [], UV = m.uv ? [] : null;
    let welded = 0;
    for (const members of groups.values()) {
      const ni = P.length / 3; welded += members.length - 1;
      let px = 0, py = 0, pz = 0;
      const wlist = [];
      for (const v of members) {
        px += m.pos[v * 3]; py += m.pos[v * 3 + 1]; pz += m.pos[v * 3 + 2];
        wlist.push({ j: m.jnt.subarray(v * 4, v * 4 + 4), w: m.wgt.subarray(v * 4, v * 4 + 4) });
        if (UV) for (let c = 0; c < 2; c++) { UV[ni * 2 + c] = (UV[ni * 2 + c] || 0) + m.uv[v * 2 + c] / members.length; }
        repOf[v] = ni;
      }
      const n = members.length; P.push(px / n, py / n, pz / n);
      const mg = mergeWeights(wlist); J.push(mg.j[0], mg.j[1], mg.j[2], mg.j[3]); W.push(mg.w[0], mg.w[1], mg.w[2], mg.w[3]);
    }
    let idx = [], removedDegenerate = 0;
    for (let t = 0; t < m.idx.length; t += 3) {
      const a = repOf[m.idx[t]], b = repOf[m.idx[t + 1]], c = repOf[m.idx[t + 2]];
      if (a === b || b === c || a === c) { removedDegenerate++; continue; }
      if (triArea2(P, a, b, c) < 2 * DEGEN_AREA) { removedDegenerate++; continue; }
      idx.push(a, b, c);
    }
    // bỏ đỉnh không dùng + nén lại
    const used = new Uint8Array(P.length / 3); for (const i of idx) used[i] = 1;
    const remap = new Int32Array(P.length / 3).fill(-1); let n2 = 0;
    for (let v = 0; v < P.length / 3; v++) if (used[v]) remap[v] = n2++;
    const removedUnused = P.length / 3 - n2;
    const P2 = new Float32Array(n2 * 3), J2 = new Uint16Array(n2 * 4), W2 = new Float32Array(n2 * 4), UV2 = UV ? new Float32Array(n2 * 2) : null;
    for (let v = 0; v < P.length / 3; v++) { const r = remap[v]; if (r < 0) continue;
      P2.set(P.slice(v * 3, v * 3 + 3), r * 3);
      for (let c = 0; c < 4; c++) { J2[r * 4 + c] = J[v * 4 + c]; W2[r * 4 + c] = W[v * 4 + c]; }
      if (UV2) for (let c = 0; c < 2; c++) UV2[r * 2 + c] = UV[v * 2 + c];
    }
    idx = idx.map(i => remap[i]);
    const out = { name: m.name, pos: P2, nrm: new Float32Array(0), uv: UV2,
      jnt: J2, wgt: W2, idx: Uint32Array.from(idx), color: m.color ? m.color.slice() : [0.8, 0.8, 0.8, 1], image: m.image || null };
    out.nrm = computeNormals(out.pos, out.idx);
    return { mesh: out, welded, removedDegenerate, removedUnused };
  }
  function computeNormals(P, idx) {
    const nv = P.length / 3, N = new Float32Array(nv * 3);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const u = vsub([P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]]);
      const v = vsub([P[c * 3], P[c * 3 + 1], P[c * 3 + 2]], [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]]);
      const cr = vcross(u, v);
      for (const x of [a, b, c]) { N[x * 3] += cr[0]; N[x * 3 + 1] += cr[1]; N[x * 3 + 2] += cr[2]; }
    }
    for (let v = 0; v < nv; v++) { const l = Math.hypot(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
      if (l > 1e-12) { N[v * 3] /= l; N[v * 3 + 1] /= l; N[v * 3 + 2] /= l; } else { N[v * 3] = 0; N[v * 3 + 1] = 1; N[v * 3 + 2] = 0; } }
    return N;
  }

  /* ================= CHỈ MỤC MẶT GỐC (đo cổng lệch) =================
     Index tam giác theo các ô lưới mà BOUNDING BOX của tam giác (nở 1 ô) phủ —
     KHÔNG index theo ô của đỉnh (sai: điểm trên tam giác lớn có thể cách xa
     mọi đỉnh của nó theo ô; v2t cũ còn lưu nhầm offset idx thay vì số tam giác).
     Tam giác có bbox phủ > 256 ô thì vào danh sách bigTris (luôn kiểm tra).
     query(p): min khoảng cách điểm–tam giác trong ô chứa p + bigTris; nếu
     không có tam giác nào trong tầm thì dùng đỉnh gốc gần nhất trong bán
     kính 2 ô làm ước lượng trên; vẫn không có thì trả Infinity (không đo được). */
  function makeSurfIndex(pos, idx, H) {
    const cell = Math.max(0.01, 0.02 * H);   // ô 0,02·H: cân bằng giữa số mục grid (~800k với hòa thượng) và độ dài danh sách ô mỗi query (~40 tri); ô to hơn làm query chậm hơn, ô nhỏ hơn làm build nặng hơn
    const grid = new Map(), bigTris = [], vgrid = new Map();
    // Khóa ô dạng SỐ NGUYÊN (pack 3 chỉ số ô vào 1 số < 2^49, chính xác tuyệt đối):
    // Map với khóa chuỗi chậm hơn hẳn khi build ~800k mục. Chỉ số ô trong ±32768
    // (với ô ≥ 0,01 m là ±327 m quanh gốc — thừa cho nhân vật).
    const keyC = (cx, cy, cz) => (cx + 32768) * 4294967296 + (cy + 32768) * 65536 + (cz + 32768);
    const key = (x, y, z) => keyC(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell));
    const nv = pos.length / 3, nt = idx.length / 3;
    for (let v = 0; v < nv; v++) { const k = key(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      if (!vgrid.has(k)) vgrid.set(k, []); vgrid.get(k).push(v); }
    for (let t = 0; t < nt; t++) {
      let mnx = 1e9, mny = 1e9, mnz = 1e9, mxx = -1e9, mxy = -1e9, mxz = -1e9;
      for (let e = 0; e < 3; e++) { const v = idx[t * 3 + e];
        mnx = Math.min(mnx, pos[v * 3]); mny = Math.min(mny, pos[v * 3 + 1]); mnz = Math.min(mnz, pos[v * 3 + 2]);
        mxx = Math.max(mxx, pos[v * 3]); mxy = Math.max(mxy, pos[v * 3 + 1]); mxz = Math.max(mxz, pos[v * 3 + 2]); }
      const x0 = Math.floor(mnx / cell) - 1, x1 = Math.floor(mxx / cell) + 1;
      const y0 = Math.floor(mny / cell) - 1, y1 = Math.floor(mxy / cell) + 1;
      const z0 = Math.floor(mnz / cell) - 1, z1 = Math.floor(mxz / cell) + 1;
      const span = (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1);
      if (span > 256) { bigTris.push(t); continue; }
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) for (let cz = z0; cz <= z1; cz++) {
        const k = keyC(cx, cy, cz);
        if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t);
      }
    }
    const triDist = (p, t) => {
      const ia = idx[t * 3] * 3, ib = idx[t * 3 + 1] * 3, ic = idx[t * 3 + 2] * 3;
      return ptdXYZ(p[0], p[1], p[2], pos[ia], pos[ia + 1], pos[ia + 2], pos[ib], pos[ib + 1], pos[ib + 2], pos[ic], pos[ic + 1], pos[ic + 2]);
    };
    return { cell, grid, bigTris, vgrid, pos, idx, key,
      query(p) { // khoảng cách (m) từ p tới mặt gốc; Infinity nếu không tìm được gì trong tầm
        let best = Infinity;
        const L = grid.get(key(p[0], p[1], p[2]));
        if (L) for (const t of L) { const d = triDist(p, t); if (Number.isFinite(d)) best = Math.min(best, d); }
        for (const t of bigTris) { const d = triDist(p, t); if (Number.isFinite(d)) best = Math.min(best, d); }
        if (best === Infinity) { // không có tam giác trong tầm: đỉnh gốc gần nhất (bán kính 2 ô) làm ước lượng trên
          const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell), cz = Math.floor(p[2] / cell);
          let bd = Infinity;
          for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) {
            const V = vgrid.get(keyC(cx + dx, cy + dy, cz + dz)); if (!V) continue;
            for (const v of V) bd = Math.min(bd, Math.hypot(pos[v * 3] - p[0], pos[v * 3 + 1] - p[1], pos[v * 3 + 2] - p[2]));
          }
          best = bd;
        }
        return best;
      } };
  }
  function deviationStats(surf, P, verts) {   // verts: chỉ số đỉnh cần đo; trả {maxMm, p95Mm, n, skipped}
    const ds = []; let skipped = 0;
    for (const v of verts) { const d = surf.query([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
      if (Number.isFinite(d)) ds.push(d * 1000); else skipped++; }
    if (!ds.length) return { maxMm: null, p95Mm: null, n: 0, skipped };
    ds.sort((a, b) => a - b);
    return { maxMm: +ds[ds.length - 1].toFixed(3), p95Mm: +ds[Math.min(ds.length - 1, Math.floor(0.95 * (ds.length - 1)))].toFixed(3), n: ds.length, skipped };
  }

  /* ================= DECIMATE: edge-collapse theo chunk, có cổng lệch ================= */
  function makeDecimator(w, targetTris, prot, surf, hooks) {
    let collapsedTotal = 0, gateStopped = false, chunks = 0, lastGateHit = null;
    const stats = () => ({ collapsed: collapsedTotal, gateStopped, chunks });
    function buildEdges() {
      const nt = w.idx.length / 3, triN = new Float32Array(nt * 3);
      for (let t = 0; t < nt; t++) {
        const a = w.idx[t * 3], b = w.idx[t * 3 + 1], c = w.idx[t * 3 + 2];
        const ux = w.P[b * 3] - w.P[a * 3], uy = w.P[b * 3 + 1] - w.P[a * 3 + 1], uz = w.P[b * 3 + 2] - w.P[a * 3 + 2];
        const vx = w.P[c * 3] - w.P[a * 3], vy = w.P[c * 3 + 1] - w.P[a * 3 + 1], vz = w.P[c * 3 + 2] - w.P[a * 3 + 2];
        const crx = uy * vz - uz * vy, cry = uz * vx - ux * vz, crz = ux * vy - uy * vx, l = hyp3(crx, cry, crz) || 1;
        triN[t * 3] = crx / l; triN[t * 3 + 1] = cry / l; triN[t * 3 + 2] = crz / l;
      }
      const map = new Map();
      for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) {
        const a = w.idx[t * 3 + e], b = w.idx[t * 3 + (e + 1) % 3];
        if (a === b) continue;
        const lo = Math.min(a, b), hi = Math.max(a, b), k = lo * 4294967296 + hi;
        let en = map.get(k); if (!en) { en = { a: lo, b: hi, tris: [] }; map.set(k, en); }
        en.tris.push(t);
      }
      const out = [];
      for (const en of map.values()) {
        if (prot.has(en.a) || prot.has(en.b)) continue;   // bảo vệ vùng lỗi
        const la = hyp3(w.P[en.a * 3] - w.P[en.b * 3], w.P[en.a * 3 + 1] - w.P[en.b * 3 + 1], w.P[en.a * 3 + 2] - w.P[en.b * 3 + 2]);
        if (la < 1e-9) continue;
        let cost = la;
        if (en.tris.length >= 2) { const t0 = en.tris[0], t1 = en.tris[1];
          const d = triN[t0 * 3] * triN[t1 * 3] + triN[t0 * 3 + 1] * triN[t1 * 3 + 1] + triN[t0 * 3 + 2] * triN[t1 * 3 + 2];
          cost = la * (1 + 2 * (1 - clamp(d, -1, 1))); }
        else cost = la * 1.5;   // cạnh biên: phạt để khỏi co biên
        out.push({ a: en.a, b: en.b, cost });
      }
      out.sort((x, y) => x.cost - y.cost);
      return out;
    }
    function step() {   // 1 chunk ≤ 400 collapse; trả {done, cancelled}
      if (gateStopped) return { done: true, cancelled: false };
      if (w.idx.length / 3 <= targetTris) return { done: true, cancelled: false };
      if (hooks && hooks.isCancelled && hooks.isCancelled()) return { done: true, cancelled: true };
      const edges = buildEdges();
      if (!edges.length) return { done: true, cancelled: false };
      // Giới hạn chunk cuối: không gộp nhiều cạnh hơn số tris còn thừa (mỗi collapse
      // xóa ≥1 tri) để khỏi vượt quá đích — vd. còn thừa 18 tris thì chỉ gộp ≤18 cạnh.
      const remain = w.idx.length / 3 - targetTris, limit = Math.min(CHUNK, Math.max(1, Math.ceil(remain)));
      // snapshot chunk (để hoàn lại nếu vượt cổng lệch)
      const snap = { P: Float32Array.from(w.P), J: Uint16Array.from(w.J), W: Float32Array.from(w.W),
        UV: w.UV ? Float32Array.from(w.UV) : null, idx: w.idx.slice(), alive: Uint8Array.from(w.alive) };
      const used = new Set(), rep = new Map(), moved = [];
      let collapsed = 0;
      for (const e of edges) {
        if (collapsed >= limit) break;
        if (used.has(e.a) || used.has(e.b) || !w.alive[e.a] || !w.alive[e.b]) continue;
        const mx = (w.P[e.a * 3] + w.P[e.b * 3]) / 2, my = (w.P[e.a * 3 + 1] + w.P[e.b * 3 + 1]) / 2, mz = (w.P[e.a * 3 + 2] + w.P[e.b * 3 + 2]) / 2;
        const mg = mergeWeights([
          { j: w.J.subarray(e.a * 4, e.a * 4 + 4), w: w.W.subarray(e.a * 4, e.a * 4 + 4) },
          { j: w.J.subarray(e.b * 4, e.b * 4 + 4), w: w.W.subarray(e.b * 4, e.b * 4 + 4) }]);
        w.P[e.a * 3] = mx; w.P[e.a * 3 + 1] = my; w.P[e.a * 3 + 2] = mz;
        for (let c = 0; c < 4; c++) { w.J[e.a * 4 + c] = mg.j[c]; w.W[e.a * 4 + c] = mg.w[c]; }
        if (w.UV) for (let c = 0; c < 2; c++) w.UV[e.a * 2 + c] = (w.UV[e.a * 2 + c] + w.UV[e.b * 2 + c]) / 2;
        w.alive[e.b] = 0; rep.set(e.b, e.a); used.add(e.a); used.add(e.b); moved.push(e.a); collapsed++;
      }
      if (!collapsed) return { done: true, cancelled: false };
      // dựng lại idx qua rep, bỏ tam giác suy biến
      const idx2 = [];
      for (let t = 0; t < w.idx.length; t += 3) {
        const a = rep.get(w.idx[t]) ?? w.idx[t], b = rep.get(w.idx[t + 1]) ?? w.idx[t + 1], c = rep.get(w.idx[t + 2]) ?? w.idx[t + 2];
        if (a === b || b === c || a === c) continue;
        if (triArea2(w.P, a, b, c) < 2 * DEGEN_AREA) continue;
        idx2.push(a, b, c);
      }
      w.idx = idx2; chunks++;
      // CỔNG LỆCH: đo đỉnh mới dời so với mặt gốc
      const dev = deviationStats(surf, w.P, moved);
      if (dev.maxMm == null || dev.skipped > 0 || dev.maxMm > MAX_DEV_MM || dev.p95Mm > P95_DEV_MM) {
        w.P = snap.P; w.J = snap.J; w.W = snap.W; w.UV = snap.UV; w.idx = snap.idx; w.alive = snap.alive;
        gateStopped = true; lastGateHit = dev;
        if (hooks && hooks.onProgress) hooks.onProgress(1, 'Cổng lệch chặn: chunk vượt ' + (dev.maxMm == null ? 'không đo được' : dev.maxMm + ' mm') + (dev.skipped ? ' · ' + dev.skipped + ' đỉnh không đo được' : '') + ' (giới hạn ' + MAX_DEV_MM + ' mm) — giữ lưới tới trước chunk này');
        return { done: true, cancelled: false, gateHit: dev };
      }
      collapsedTotal += collapsed;
      if (hooks && hooks.onProgress) hooks.onProgress(0, 'Đang giảm lưới: đã gộp ' + collapsedTotal + ' cạnh · còn ' + (w.idx.length / 3) + ' tris (đích ' + targetTris + ')');
      return { done: w.idx.length / 3 <= targetTris, cancelled: false };
    }
    return { step, stats: () => ({ ...stats(), lastGateHit }) };
  }
  /* làm mượt Laplacian CHỈ trong vùng lỗi (mỗi vòng dời tối đa 2 mm) */
  function smoothFlagged(w, flagged, strength, rounds) {
    if (!flagged.size || rounds <= 0 || strength <= 0) return 0;
    const nv = w.P.length / 3, adj = Array.from({ length: nv }, () => []);
    const seen = new Set();
    for (let t = 0; t < w.idx.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = w.idx[t * 3 + e], b = w.idx[t * 3 + (e + 1) % 3];
      const k = Math.min(a, b) * 4294967296 + Math.max(a, b);
      if (seen.has(k)) continue; seen.add(k); adj[a].push(b); adj[b].push(a);
    }
    let smoothed = 0;
    for (let r = 0; r < rounds; r++) {
      const nP = Float32Array.from(w.P);
      for (const v of flagged) {
        if (!w.alive[v] || !adj[v].length) continue;
        let ax = 0, ay = 0, az = 0, n = 0;
        for (const u of adj[v]) { if (!w.alive[u]) continue; ax += w.P[u * 3]; ay += w.P[u * 3 + 1]; az += w.P[u * 3 + 2]; n++; }
        if (!n) continue;
        let dx = (ax / n - w.P[v * 3]) * strength, dy = (ay / n - w.P[v * 3 + 1]) * strength, dz = (az / n - w.P[v * 3 + 2]) * strength;
        const l = Math.hypot(dx, dy, dz);
        if (l > 0.002) { const s = 0.002 / l; dx *= s; dy *= s; dz *= s; }
        if (l > 1e-9) smoothed++;
        nP[v * 3] += dx; nP[v * 3 + 1] += dy; nP[v * 3 + 2] += dz;
      }
      w.P = nP;
    }
    return smoothed;
  }
  /* nén work → mesh cuối (bỏ đỉnh chết) */
  function finalizeWork(w, orig) {
    const nv = w.P.length / 3, remap = new Int32Array(nv).fill(-1); let n2 = 0;
    for (let v = 0; v < nv; v++) if (w.alive[v]) remap[v] = n2++;
    const P = new Float32Array(n2 * 3), J = new Uint16Array(n2 * 4), W = new Float32Array(n2 * 4), UV = w.UV ? new Float32Array(n2 * 2) : null;
    for (let v = 0; v < nv; v++) { const r = remap[v]; if (r < 0) continue;
      P.set(w.P.subarray(v * 3, v * 3 + 3), r * 3);
      for (let c = 0; c < 4; c++) { J[r * 4 + c] = w.J[v * 4 + c]; W[r * 4 + c] = w.W[v * 4 + c]; }
      if (UV) for (let c = 0; c < 2; c++) UV[r * 2 + c] = w.UV[v * 2 + c];
    }
    const idx = Uint32Array.from(w.idx.map(i => remap[i]));
    const out = { name: orig.name, pos: P, nrm: computeNormals(P, idx), uv: UV, jnt: J, wgt: W, idx,
      color: orig.color ? orig.color.slice() : [0.8, 0.8, 0.8, 1], image: orig.image || null };
    return out;
  }

  /* ================= 3 · GEN MESH ================= */
  function resolveTarget(totalTris, opts) {
    if (opts.targetTris != null && Number.isFinite(+opts.targetTris) && +opts.targetTris > 0) return Math.round(+opts.targetTris);
    const pct = opts.targetPercent != null ? +opts.targetPercent : 100;
    return Math.max(1, Math.round(totalTris * clamp(pct, 1, 100) / 100));
  }
  async function genMesh(sc, opts = {}, testResults, hooks = {}) {
    if (!sc || !sc.meshes || !sc.meshes.length) return { ok: false, missing: ['không có mesh để làm lại'] };
    const H = sceneHeight(sc);
    const o = { targetTris: opts.targetTris ?? null, targetPercent: opts.targetPercent ?? 100,
      smoothRegions: opts.smoothRegions !== false, protectFlagged: opts.protectFlagged !== false,
      smoothStrength: opts.smoothStrength ?? 0.3, smoothRounds: opts.smoothRounds ?? 2 };
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const jointsBefore = sc.joints.length, animsBefore = (sc.anims || []).map(a => a.name);
    const trisBefore = sc.meshes.reduce((s, m) => s + m.idx.length / 3, 0);
    const vertsBefore = sc.meshes.reduce((s, m) => s + m.pos.length / 3, 0);
    const flagInfo = extractFlaggedRegions(sc, testResults);
    const kinds = new Set(flagInfo.regions.filter(r => r.verts !== 0 || r.kind === 'weight_rò' || r.kind === 'weight_lệch').map(r => r.kind));
    const regions = flagInfo.regions.map(r => ({ kind: r.kind, status: r.status, verts: 0, note: r.note }));
    const totalTarget = resolveTarget(trisBefore, o);
    const report = { trisBefore, vertsBefore, targetTris: totalTarget, trisAfter: 0, vertsAfter: 0,
      welded: 0, removedDegenerate: 0, removedUnused: 0, collapsed: 0, protectedVerts: 0, smoothedVerts: 0,
      regions, maxDeviationMm: 0, p95DeviationMm: 0, devSkipped: 0, gateStopped: false, gateHit: null, cancelled: false,
      jointsBefore, jointsAfter: jointsBefore, animsBefore, animsAfter: animsBefore,
      sourceNote: flagInfo.sourceNote, ms: 0 };
    const origMeshes = sc.meshes.map(cloneMesh);
    const newMeshes = [];
    // target từng mesh theo tỉ lệ tris (mesh < 200 tris không giảm)
    for (let mi = 0; mi < sc.meshes.length; mi++) {
      const m = sc.meshes[mi];
      if (hooks.onProgress) hooks.onProgress(mi / sc.meshes.length, 'Làm sạch mesh ' + (mi + 1) + '/' + sc.meshes.length + ' (' + (m.name || 'mesh') + ')');
      const surf = makeSurfIndex(m.pos, m.idx, H);
      const cl = cleanMesh(m, H);
      report.welded += cl.welded; report.removedDegenerate += cl.removedDegenerate; report.removedUnused += cl.removedUnused;
      const cm = cl.mesh, nv = cm.pos.length / 3;
      const leakSet = kinds.has('weight_rò') ? leakVertsOf(cm, sc, H) : null;
      const flagged = flaggedVertsFor(cm, kinds, leakSet);
      if (flagged.size) {
        // đếm verts theo từng kind (rò / lệch riêng)
        for (const r of regions) {
          if (r.kind === 'weight_rò') r.verts += [...flagged].filter(v => vertWeightSum(cm, v) < 0.5 || (leakSet && leakSet.has(v))).length;
          if (r.kind === 'weight_lệch') r.verts += [...flagged].filter(v => Math.abs(vertWeightSum(cm, v) - 1) > 0.05).length;
        }
      }
      const w = { P: Float32Array.from(cm.pos), J: Uint16Array.from(cm.jnt), W: Float32Array.from(cm.wgt),
        UV: cm.uv ? Float32Array.from(cm.uv) : null, idx: Array.from(cm.idx), alive: new Uint8Array(nv).fill(1) };
      const meshTris = cm.idx.length / 3;
      const meshTarget = meshTris >= MIN_TRIS ? Math.max(Math.round(totalTarget * meshTris / Math.max(trisBefore, 1)), Math.min(MIN_TRIS, meshTris)) : meshTris;
      if (meshTris > meshTarget && meshTris >= MIN_TRIS) {
        const prot = o.protectFlagged ? flagged : new Set();
        report.protectedVerts += prot.size;
        const dec = makeDecimator(w, meshTarget, prot, surf, {
          isCancelled: hooks.isCancelled,
          onProgress: (f, label) => { if (hooks.onProgress) hooks.onProgress((mi + (1 - w.idx.length / 3 / Math.max(meshTris, 1))) / sc.meshes.length, label); },
        });
        let r;
        do { r = dec.step(); if (!r.done && hooks.tick !== false) await tick(); } while (!r.done);
        const st = dec.stats();
        report.collapsed += st.collapsed; report.gateStopped = report.gateStopped || st.gateStopped;
        if (st.lastGateHit) report.gateHit = st.lastGateHit;
        if (r.cancelled) { report.cancelled = true; break; }
      }
      let smoothed = 0;
      if (o.smoothRegions && flagged.size) {
        // flagged tính trên mesh đã làm sạch; sau decimate chỉ số đỉnh vẫn giữ (work dùng cùng chỉ số) — lọc lại đỉnh còn sống
        const live = new Set([...flagged].filter(v => w.alive[v]));
        smoothed = smoothFlagged(w, live, clamp(o.smoothStrength, 0, 1), Math.max(0, Math.round(o.smoothRounds)));
        report.smoothedVerts += smoothed;
      }
      newMeshes.push(finalizeWork(w, m));
      if (hooks.isCancelled && hooks.isCancelled()) { report.cancelled = true; break; }
      await tick();
    }
    if (report.cancelled) return { ok: false, cancelled: true, missing: ['người dùng đã huỷ giữa chừng'], report, meshes: newMeshes, mesh: newMeshes, undo: { meshes: origMeshes } };
    // đo lệch cuối: lấy mẫu tối đa 2000 đỉnh/mesh so với mặt gốc
    let devMax = 0, devP95 = 0, devSkipped = 0;
    for (let mi = 0; mi < sc.meshes.length; mi++) {
      const surf = makeSurfIndex(sc.meshes[mi].pos, sc.meshes[mi].idx, H);
      const nm = newMeshes[mi], nv = nm.pos.length / 3, stride = Math.max(1, Math.floor(nv / 2000));
      const sample = []; for (let v = 0; v < nv; v += stride) sample.push(v);
      const d = deviationStats(surf, nm.pos, sample);
      if (d.maxMm != null) { devMax = Math.max(devMax, d.maxMm); devP95 = Math.max(devP95, d.p95Mm); }
      devSkipped += d.skipped;
    }
    report.maxDeviationMm = devMax; report.p95DeviationMm = devP95; report.devSkipped = devSkipped;
    report.trisAfter = newMeshes.reduce((s, m) => s + m.idx.length / 3, 0);
    report.vertsAfter = newMeshes.reduce((s, m) => s + m.pos.length / 3, 0);
    report.ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    return { ok: true, meshes: newMeshes, mesh: newMeshes, report, undo: { meshes: origMeshes } };
  }
  /* ================= 4 · PREVIEW / APPLY / UNDO ================= */
  const state = { preview: null, undoStack: [], lastResult: null, lastRetest: null };
  function meshFingerprint(meshes) { return meshes.map(m => m.pos.length + '/' + m.idx.length).join(';'); }
  async function preview(sc, opts = {}, testResults, hooks = {}) {
    if (!sc || !sc.meshes || !sc.meshes.length) return { ok: false, missing: ['chưa có mesh/rig — nạp nhân vật trước'] };
    const res = await genMesh(sc, opts, testResults, hooks);
    if (!res.ok) { state.preview = null; return res; }
    state.preview = { sc, res, at: Date.now(), before: meshFingerprint(sc.meshes) };
    state.lastResult = res;
    return res;
  }
  function getPreview() { return state.preview ? state.preview.res : null; }
  function apply() {
    const pv = state.preview;
    if (!pv) return { ok: false, missing: ['chưa có mesh mới xem trước — bấm “Xem trước mesh mới” trước'] };
    const sc = pv.sc;
    state.undoStack.push({ sc, meshes: sc.meshes.map(cloneMesh), label: 'Trước Auto Gen Mesh (' + (sc.name || 'mesh') + ')', at: Date.now() });
    if (state.undoStack.length > 5) state.undoStack.shift();
    sc.meshes = pv.res.meshes;
    sc._autogenmesh = { at: Date.now(), report: pv.res.report };
    state.preview = null;
    return { ok: true, sc, report: pv.res.report, label: 'Đã áp dụng mesh mới' };
  }
  function undo() {
    const top = state.undoStack.pop();
    if (!top) return { ok: false, missing: ['không còn gì để hoàn tác'] };
    top.sc.meshes = top.meshes;
    delete top.sc._autogenmesh;
    return { ok: true, sc: top.sc, label: top.label, depth: state.undoStack.length };
  }
  function undoDepth() { return state.undoStack.length; }
  function isApplied(sc) { return !!(sc && sc._autogenmesh); }

  /* ================= 5 · KIỂM LẠI BẰNG BỘ TEST RIG ================= */
  function retest(sc) {
    if (!hasRC()) return { ok: false, missing: ['chưa có module kiểm tra rig (RIGCHECK)'], summary: 'Chưa chạy được bộ test rig — thiếu module RIGCHECK.' };
    try {
      RIGCHECK.createCandidate(sc);
      const chk = RIGCHECK.check(sc, {});
      const tr = RIGCHECK.runRigTests(sc);
      const fails = tr.results.filter(r => r.status === 'FAIL'), warns = tr.results.filter(r => r.status === 'WARN');
      const out = { ok: true, score: tr.score, pass: tr.pass, warn: tr.warn, fail: tr.fail, type: tr.type,
        fails: fails.map(f => ({ id: f.id, label: f.label, detail: f.detail })),
        warns: warns.map(f => ({ id: f.id, label: f.label, detail: f.detail })),
        panelOk: chk.ok, panelReview: chk.review,
        summary: `Bộ test rig: ${tr.pass} PASS / ${tr.warn} WARN / ${tr.fail} FAIL (điểm ${tr.score}) · panel: ${chk.ok} OK / ${chk.review} REVIEW` };
      state.lastRetest = out;
      return out;
    } catch (e) { return { ok: false, missing: ['chạy bộ test rig lỗi: ' + e.message], summary: 'Chạy bộ test rig lỗi: ' + e.message }; }
  }

  /* ================= 6 · TỰ KIỂM (async — genMesh có yield) ================= */
  function gridMesh(cols, rows, size, yBase) {
    const P = [], J = [], W = [], I = [];
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const x = (c / cols - 0.5) * size, z = (r / rows - 0.5) * size;
      P.push(x, yBase + 0.1 * Math.sin(c * 0.7) * Math.cos(r * 0.5), z);
      J.push(0, 0, 0, 0); W.push(1, 0, 0, 0);
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
      I.push(a, d, b, b, d, e);
    }
    return { name: 'Grid', pos: new Float32Array(P), nrm: new Float32Array(P.length),
      uv: null, jnt: new Uint16Array(J), wgt: new Float32Array(W), idx: new Uint32Array(I),
      color: [0.78, 0.76, 0.82, 1], image: null };
  }
  async function selfCheck() {
    const checks = [];
    const t = (id, name, ok, value, detail) => checks.push({ id, name, st: ok ? 'PASS' : 'FAIL', value: String(value), detail: String(detail || '') });
    const finish = () => { const pass = checks.filter(c => c.st === 'PASS').length;
      return { pass, fail: checks.length - pass, total: checks.length, checks }; };
    try {
      if (!hasSK() || !hasRIG()) { t('mods', 'module SK/RIG có mặt', false, 'thiếu', 'AUTOGENMESH cần SK + RIG'); return finish(); }
      const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
      // --- mẫu lưới 20×20 (800 tris) + cố tình làm bẩn: 20 đỉnh trùng, 3 tam giác suy biến, 2 đỉnh không dùng
      const g = gridMesh(20, 20, 1.0, 1.0);
      const nv0 = g.pos.length / 3;
      const P = Array.from(g.pos), J = Array.from(g.jnt), W = Array.from(g.wgt), I = Array.from(g.idx);
      for (let v = 0; v < 20; v++) { P.push(g.pos[v * 3], g.pos[v * 3 + 1], g.pos[v * 3 + 2]); J.push(0, 0, 0, 0); W.push(1, 0, 0, 0); }
      for (let k = 0; k < 20; k++) I[k * 3] = nv0 + k;   // 20 tam giác đầu trỏ sang bản sao trùng vị trí
      I.push(0, 0, 1, 2, 2, 3, 4, 4, 4);                 // 3 tam giác suy biến
      P.push(5, 5, 5, 6, 6, 6); J.push(0, 0, 0, 0, 0, 0, 0, 0); W.push(1, 0, 0, 0, 1, 0, 0, 0); // 2 đỉnh không dùng
      const dirty = { name: 'GridDirty', pos: new Float32Array(P), nrm: new Float32Array(P.length),
        uv: null, jnt: new Uint16Array(J), wgt: new Float32Array(W), idx: new Uint32Array(I),
        color: [0.78, 0.76, 0.82, 1], image: null };
      const sc = { name: 'selfcheck_grid', source: 'test', nodes: base.nodes, joints: base.joints, ibm: base.ibm,
        meshes: [dirty], anims: [{ name: 'Idle', fps: 30, n: 2, tracks: new Map() }], extra: {} };
      const jointsBefore = sc.joints.length, animsBefore = sc.anims.map(a => a.name);
      const an = analyzeMesh(sc);
      t('analyze-dup', 'phân tích: đếm được đỉnh trùng vị trí', an.totals.dupVerts >= 20, an.totals.dupVerts + ' đỉnh trùng', 'đã chèn 20 đỉnh trùng');
      t('analyze-degen', 'phân tích: đếm được tam giác suy biến', an.totals.degenerateTris >= 3, an.totals.degenerateTris + ' tam giác', 'đã chèn 3 tam giác suy biến');
      t('analyze-unused', 'phân tích: đếm được đỉnh không dùng', an.totals.unusedVerts >= 2, an.totals.unusedVerts + ' đỉnh', 'đã chèn 2 đỉnh không dùng');
      // --- gen về 50%
      const res = await genMesh(sc, { targetPercent: 50, smoothRegions: false, protectFlagged: false });
      if (!res.ok) { t('gen-ok', 'gen mesh về 50% chạy được', false, 'lỗi', (res.missing || []).join('; ')); return finish(); }
      const target = res.report.targetTris, after = res.report.trisAfter;
      t('gen-ok', 'gen mesh về 50% chạy được', true, after + ' tris', 'đích ' + target + ' tris · ' + res.report.ms + ' ms');
      t('gen-target', 'decimate về đúng target (±5%)', Math.abs(after - target) <= 0.05 * target, after + '/' + target + ' tris', 'lệch ' + (Math.abs(after - target) / target * 100).toFixed(1) + '%');
      t('gen-weld', 'weld xoá được đỉnh trùng', res.report.welded >= 20, 'đã gộp ' + res.report.welded + ' đỉnh', '');
      t('gen-degen', 'xoá tam giác suy biến + đỉnh không dùng', res.report.removedDegenerate >= 3 && res.report.removedUnused >= 2,
        'suy biến ' + res.report.removedDegenerate + ' · không dùng ' + res.report.removedUnused, '');
      t('gen-dev', 'cổng lệch: lệch tối đa ≤ 10 mm', res.report.maxDeviationMm <= MAX_DEV_MM, 'max ' + res.report.maxDeviationMm + ' mm · p95 ' + res.report.p95DeviationMm + ' mm', 'cổng ' + MAX_DEV_MM + ' mm / p95 ' + P95_DEV_MM + ' mm');
      // --- weight sau gen: tổng = 1, tối đa 4 xương/đỉnh
      let wBad = 0, wMax = 0;
      for (const m of res.meshes) { const n = m.pos.length / 3;
        for (let v = 0; v < n; v++) { const s = vertWeightSum(m, v); if (Math.abs(s - 1) > 1e-4) wBad++; wMax = Math.max(wMax, vertInfCount(m, v)); } }
      t('gen-weight', 'weight sau gen: tổng = 1, tối đa 4 xương/đỉnh', wBad === 0 && wMax <= 4, wBad + ' đỉnh lệch tổng · tối đa ' + wMax + ' xương/đỉnh', '');
      // --- khớp/clip không đổi
      t('gen-rig', 'khớp + clip không đổi sau gen', sc.joints.length === jointsBefore && sc.anims.map(a => a.name).join() === animsBefore.join(),
        sc.joints.length + ' khớp · ' + sc.anims.length + ' clip (' + animsBefore.join(', ') + ')', '');
      // --- preview → apply → undo khôi phục byte-identical
      const beforeMeshes = sc.meshes.map(cloneMesh);
      const pv = await preview(sc, { targetPercent: 50, smoothRegions: false, protectFlagged: false });
      t('preview', 'xem trước tính được mesh mới (chưa thay)', pv.ok && sc.meshes[0].idx.length === beforeMeshes[0].idx.length, pv.ok ? pv.report.trisAfter + ' tris' : 'lỗi', 'mesh gốc chưa đổi khi xem trước');
      const ap = apply();
      t('apply', 'áp dụng thay sc.meshes', ap.ok && sc.meshes[0].idx.length / 3 === pv.report.trisAfter, ap.ok ? sc.meshes[0].idx.length / 3 + ' tris' : 'lỗi', '');
      const un = undo();
      t('undo', 'hoàn tác khôi phục byte-identical', un.ok && meshesEqual(sc.meshes, beforeMeshes), un.ok ? 'khôi phục đúng mảng gốc' : 'lỗi', '');
      // --- mesh < 200 tris không bao giờ giảm
      const small = gridMesh(5, 5, 0.5, 1.0);   // 50 tris
      const scS = { name: 'selfcheck_small', source: 'test', nodes: base.nodes, joints: base.joints, ibm: base.ibm,
        meshes: [small], anims: [], extra: {} };
      const rs = await genMesh(scS, { targetPercent: 25, smoothRegions: false });
      t('small', 'mesh < 200 tris không giảm', rs.ok && rs.report.trisAfter === 50, rs.ok ? rs.report.trisAfter + ' tris (gốc 50)' : 'lỗi', 'cổng MIN_TRIS = ' + MIN_TRIS);
      // --- vùng lỗi từ test giả: t_skin_unweighted FAIL → xác định được đỉnh; id lạ → không xác định được vùng
      const fakeTest = { results: [
        { id: 't_skin_unweighted', status: 'FAIL', label: 'Đỉnh chưa gắn da', detail: 'x đỉnh chưa gắn' },
        { id: 't_hierarchy', status: 'FAIL', label: 'Cây xương', detail: 'vòng lặp' } ] };
      const fr = extractFlaggedRegions(scS, fakeTest);
      const leakReg = fr.regions.find(r => r.kind === 'weight_rò');
      const hierReg = fr.regions.find(r => r.kind === 'test:t_hierarchy');
      t('regions', 'vùng lỗi: weight xác định được, lỗi xương ghi rõ không xác định được vùng',
        !!leakReg && !!hierReg && /không xác định được vùng/.test(hierReg.note),
        'vùng: ' + fr.regions.map(r => r.kind).join(', '), hierReg ? hierReg.note : '');
    } catch (e) {
      t('exception', 'selfCheck chạy trọn vẹn', false, e.message, (e.stack || '').split('\n').slice(1, 2).join(' '));
    }
    return finish();
  }

  const api = { analyzeMesh, extractFlaggedRegions, genMesh, preview, getPreview, apply, undo, undoDepth,
    isApplied, retest, selfCheck, MAX_DEV_MM, P95_DEV_MM, MIN_TRIS, CHUNK };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AUTOGENMESH = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = AUTOGENMESH;
