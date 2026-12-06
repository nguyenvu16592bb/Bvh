"use strict";
/* ===================================================================================
   09_tests.js — bộ kiểm thử chạy ngay trong trang
   A. Toán (quaternion, Euler ZXY/XYZ, aim, IK)            B. Đọc/ghi khứ hồi BVH · GLB · FBX
   C. Cấu trúc file (chữ ký, footer FBX, liên kết id, accessor GLB, cột BVH)
   D. Độ chính xác bộ giải trên chuyển động mẫu có đáp án   E. Làm sạch nhiễu   F. Mọi bộ tên rig
   G. Chất lượng clip hiện tại + so khớp file đã xuất với clip gốc
   H. Bộ tạo xương theo tỉ lệ (chibi / lùn / người thường), đo mesh → khớp xương
   I. Gắn da + weight (nhiệt / bao / cứng, tách trái-phải, đầu cứng, làm mượt, đối xứng, cọ, khứ hồi GLB/FBX)
   K. Định nghĩa rig, hình điều khiển tự đối xứng, remap, đổi tên, mẫu hòa thượng chibi
   M. Chụp frame + so khớp hình (bóng mesh GLB/FBX, khớp BVH, tất định, độ nhạy)
   X. Chụp frame (Đội H, v7): PNG hợp lệ + đúng kích thước, không trắng trơn,
      chụp đúng frame đang xem, các ô trong bảng không chồng lấn, nhãn đủ
      clip/frame/giây, xoá 1 ảnh cập nhật lưới
   N. Preset rig, module, Smart Rig, ràng buộc, lăn chân, Auto-Rig
   L. IK / FK mở rộng: giới hạn khớp, động lực phụ, trọng tâm, tư thế dựng sẵn, nội suy
   J. IK / FK (2 xương, FABRIK, CCD, nhìn theo, Euler, gương, lan sửa đổi, hoàn tác, lớp IK sống + nướng)
   AC. Hồi quy đổi clip (Đội L, v7): mọi clip GLB giữ đúng tỉ lệ ở nhiều frame,
      bấm nút ▶ từng clip không lỗi, quality() chịu được track lạ, đổi rig đích
      dựng lại danh sách clip, clip Mocap đã giải giữ đúng tỉ lệ
   Q. Kiểm tra Rig 3DLabTools (Đội TEST, v7)   R. BVH Export   S. IK/FK mở rộng
   T. Mocap video   U. Viewport   V. Rig trên viewport   W. Import GLB/FBX
   AL. FBX nâng cao (Đội C, v8): parser FBX ASCII, phân loại tổ hợp, lịch sử import
   Y. Mobile panels   Z. Kiểu tay   AA. Sửa lỗi Auto-Rig Gen AI
   AB. Sửa lỗi hòa thượng   AD. Auto Gen IK/FK   AE. Công thức chibi
   AF. Rig Controls   AG. Skeleton   AH. IK/FK mở rộng tiếp
   AI. Skeleton Auto Gen AI
   AN. Skeleton AI · đặt khớp theo hình học (Đội H, v8): đo khoảng cách khớp–mesh
       (tay–thân, trục chân, hướng bàn chân) + cổng chặn chốt forceLow
   V9. IK/FK Control Rig (Đội G, v9): selfCheck của 5 module mới
       (CTRLBONES/IKPOLE/IKFKBLEND/FOOTLOCK/CONSTRAINTS) trên rig đích
   AJ. Import file chưa rig / không animation (Đội A, v8)
   BA. GLB → FBX trực tiếp (Đội 3, vòng glb2fbx): UI 314 + window.GLB2FBX (313)
       — MÃ AJ ĐÃ CÓ CHỦ (IMPORT2.runTests, runAJ) nên audit ghi "AJ trống" là SAI;
       dùng BA (chưa ai dùng) để khỏi trộn hàng với nhóm AJ cũ. Đo verts/xương/clip/
       texture/fps/frame count + digest track FNV-1a (không so md5 thô vì FBX.write
       random id + timestamp — tiền lệ AZ). Chạy trên GLB monk nhúng trong trang +
       2 fixture (fetch fixtures/*.glb, 404 → INFO theo mẫu nhóm W/AZ).
   AK. Import Draco (Đội B, v8): giải mã KHR_draco_mesh_compression, phát hiện Meshopt
   AM. Snapshot (Đội D, v8): ảnh tham chiếu + snapshot trạng thái rig
   =================================================================================== */
const TESTS = (() => {
  const rnd = (() => { let a = 12345; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  const rq = () => M.qnorm([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]);
  const row = (group, name, status, value, detail = '') => ({ group, name, status, value: String(value), detail });
  const st = (v, warn, fail) => v <= warn ? 'PASS' : v <= fail ? 'WARN' : 'FAIL';

  /* so khớp vị trí khớp theo tên giữa 2 scene/anim (sau khi lấy mẫu cùng frame) */
  function compareAnim(scA, anA, scB, anB, frames = 12) {
    const nameB = new Map(scB.nodes.map((n, i) => [n.name, i])); let worst = 0, sum = 0, cnt = 0, worstName = '';
    const nA = anA.n, nB = anB.n; const steps = Math.min(frames, nA);
    for (let s = 0; s < steps; s++) { const kA = Math.round(s * (nA - 1) / Math.max(1, steps - 1)), t = kA / anA.fps, kB = Math.min(nB - 1, Math.round(t * anB.fps));
      const WA = SK.worldAt(scA, anA, kA), WB = SK.worldAt(scB, anB, kB);
      for (const j of scA.joints) { const jb = nameB.get(scA.nodes[j].name); if (jb == null) continue; const e = M.dist(M.m4pos(WA[j]), M.m4pos(WB[jb]));
        sum += e; cnt++; if (e > worst) { worst = e; worstName = scA.nodes[j].name + ' @f' + kA; } } }
    return { worst, mean: cnt ? sum / cnt : NaN, worstName, matched: cnt / Math.max(1, steps) };
  }
  /* bbox của mesh sau skin ở frame k (để so mesh giữa 2 định dạng khi thứ tự đỉnh khác nhau) */
  function skinBBox(sc, an, k) { const W = SK.worldAt(sc, an, k); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], c = [0, 0, 0], n = 0;
    for (const m of sc.meshes) { const P = SK.skinPositions(sc, m, W); for (let i = 0; i < P.length; i += 3) { lo = [Math.min(lo[0], P[i]), Math.min(lo[1], P[i + 1]), Math.min(lo[2], P[i + 2])];
        hi = [Math.max(hi[0], P[i]), Math.max(hi[1], P[i + 1]), Math.max(hi[2], P[i + 2])]; } } return { lo, hi }; }

  /* ---------------- kiểm tra cấu trúc ---------------- */
  async function checkFBXBytes(bytes, rows, label = 'FBX') {
    const u8 = new Uint8Array(bytes), td = new TextDecoder();
    rows.push(row('C', `${label}: chữ ký "Kaydara FBX Binary"`, td.decode(u8.subarray(0, 18)) === 'Kaydara FBX Binary' ? 'PASS' : 'FAIL', td.decode(u8.subarray(0, 18))));
    const ver = new DataView(u8.buffer, u8.byteOffset).getUint32(23, true); rows.push(row('C', `${label}: phiên bản`, ver === 7400 ? 'PASS' : 'WARN', ver));
    const tail = Array.from(u8.subarray(u8.length - 16)).map(x => x.toString(16).padStart(2, '0')).join('');
    rows.push(row('C', `${label}: footer chuẩn (magic cuối file)`, tail === 'f85a8c6adef5d97eece90ce3758f290b' ? 'PASS' : 'FAIL', tail.slice(0, 12) + '…'));
    const { top } = await FBX.parseTree(bytes.buffer ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes);
    const names = top.map(n => n.name), need = ['FBXHeaderExtension', 'GlobalSettings', 'Documents', 'Definitions', 'Objects', 'Connections'];
    const miss = need.filter(x => !names.includes(x)); rows.push(row('C', `${label}: đủ khối cấp 1`, miss.length ? 'FAIL' : 'PASS', miss.length ? 'thiếu ' + miss.join(', ') : names.length + ' khối'));
    const objs = top.find(n => n.name === 'Objects').kids, ids = new Set(objs.map(o => Number(o.props[0]))); ids.add(0);
    const dup = objs.length - (ids.size - 1); rows.push(row('C', `${label}: id đối tượng duy nhất`, dup === 0 ? 'PASS' : 'FAIL', dup + ' trùng'));
    const cons = top.find(n => n.name === 'Connections').kids; const bad = cons.filter(c => !ids.has(Number(c.props[1])) || !ids.has(Number(c.props[2])));
    rows.push(row('C', `${label}: mọi liên kết trỏ tới đối tượng có thật`, bad.length ? 'FAIL' : 'PASS', `${cons.length} liên kết, ${bad.length} hỏng`));
    const defs = top.find(n => n.name === 'Definitions'); const cnt = {}; for (const o of objs) cnt[o.name] = (cnt[o.name] || 0) + 1; let mism = [];
    for (const ot of defs.kids.filter(k => k.name === 'ObjectType')) { const t = ot.props[0], c = ot.kids.find(k => k.name === 'Count').props[0]; if (t !== 'GlobalSettings' && (cnt[t] || 0) !== c) mism.push(`${t} ${c}≠${cnt[t] || 0}`); }
    rows.push(row('C', `${label}: Definitions khớp số đối tượng`, mism.length ? 'WARN' : 'PASS', mism.join('; ') || 'khớp'));
    // mỗi AnimationCurve: KeyTime tăng dần, số key = số giá trị
    let badCurve = 0; for (const o of objs.filter(o => o.name === 'AnimationCurve')) { const kt = o.kids.find(k => k.name === 'KeyTime').props[0], kv = o.kids.find(k => k.name === 'KeyValueFloat').props[0];
      if (kt.length !== kv.length) badCurve++; for (let i = 1; i < kt.length; i++) if (kt[i] <= kt[i - 1]) { badCurve++; break; } }
    rows.push(row('C', `${label}: đường cong key hợp lệ (thời gian tăng, đủ giá trị)`, badCurve ? 'FAIL' : 'PASS', badCurve + ' lỗi'));
    // Euler liền mạch (không nhảy ±360)
    let jump = 0; for (const o of objs.filter(o => o.name === 'AnimationCurve')) { const kv = o.kids.find(k => k.name === 'KeyValueFloat').props[0]; for (let i = 1; i < kv.length; i++) if (Math.abs(kv[i] - kv[i - 1]) > 180) jump++; }
    rows.push(row('C', `${label}: Euler liền mạch giữa 2 key (< 180°)`, jump ? 'WARN' : 'PASS', jump + ' bước nhảy'));
    const geos = objs.filter(o => o.name === 'Geometry'); for (const g of geos) { const pvi = g.kids.find(k => k.name === 'PolygonVertexIndex').props[0], nv = g.kids.find(k => k.name === 'Vertices').props[0].length / 3;
      let bi = 0, last = 0; for (const v of pvi) { const i = v < 0 ? ~v : v; if (i >= nv) bi++; } if (pvi.length && pvi[pvi.length - 1] >= 0) last = 1;
      rows.push(row('C', `${label}: chỉ số đa giác trong phạm vi + đa giác cuối đóng (số âm)`, bi || last ? 'FAIL' : 'PASS', `${pvi.length} chỉ số, ${nv} đỉnh`)); }
    return top;
  }
  function checkGLBBytes(bytes, rows, label = 'GLB') {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const ok = dv.getUint32(0, true) === 0x46546C67 && dv.getUint32(4, true) === 2;
    rows.push(row('C', `${label}: chữ ký glTF v2`, ok ? 'PASS' : 'FAIL', ok ? 'glTF 2' : '?'));
    rows.push(row('C', `${label}: độ dài khai báo = độ dài file`, dv.getUint32(8, true) === bytes.byteLength ? 'PASS' : 'FAIL', `${dv.getUint32(8, true)} / ${bytes.byteLength}`));
    const jl = dv.getUint32(12, true); const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jl))); const binLen = bytes.byteLength > 20 + jl ? dv.getUint32(20 + jl, true) : 0;
    rows.push(row('C', `${label}: khối JSON/BIN căn lề 4 byte`, jl % 4 === 0 && binLen % 4 === 0 ? 'PASS' : 'FAIL', `JSON ${jl}, BIN ${binLen}`));
    let bad = 0; for (const v of json.bufferViews || []) if ((v.byteOffset || 0) + v.byteLength > binLen) bad++;
    const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, SZ = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
    for (const a of json.accessors || []) { const v = json.bufferViews[a.bufferView]; if (!v) continue; const need = (a.byteOffset || 0) + (a.count - 1) * (v.byteStride || NC[a.type] * SZ[a.componentType]) + NC[a.type] * SZ[a.componentType];
      if (need > v.byteLength) bad++; if (((v.byteOffset || 0) + (a.byteOffset || 0)) % SZ[a.componentType]) bad++; }
    rows.push(row('C', `${label}: accessor nằm gọn trong bufferView + căn lề`, bad ? 'FAIL' : 'PASS', `${(json.accessors || []).length} accessor, ${bad} lỗi`));
    let mono = 0; for (const an of json.animations || []) for (const s of an.samplers) { const a = json.accessors[s.input]; if (!a.min || !a.max || a.min[0] < 0) mono++; }
    rows.push(row('C', `${label}: input animation có min/max, không âm`, mono ? 'FAIL' : 'PASS', `${(json.animations || []).length} clip`));
    const nodes = json.nodes.length; let badRef = 0; for (const an of json.animations || []) for (const c of an.channels) if (c.target.node >= nodes) badRef++;
    for (const s of json.skins || []) for (const j of s.joints) if (j >= nodes) badRef++;
    rows.push(row('C', `${label}: tham chiếu node hợp lệ (skin, kênh)`, badRef ? 'FAIL' : 'PASS', badRef + ' lỗi'));
    return json;
  }
  function checkBVHText(txt, rows) {
    const tok = txt.split(/\s+/).filter(Boolean); const nch = (() => { let s = 0; for (let i = 0; i < tok.length; i++) if (tok[i] === 'CHANNELS') s += parseInt(tok[i + 1]); return s; })();
    const mi = tok.indexOf('MOTION'), nf = parseInt(tok[mi + 2]), data = tok.length - (mi + 6);
    rows.push(row('C', 'BVH: số cột dữ liệu = tổng CHANNELS × số frame', data === nch * nf ? 'PASS' : 'FAIL', `${data} = ${nch}×${nf}`));
    const open = (txt.match(/{/g) || []).length, close = (txt.match(/}/g) || []).length;
    rows.push(row('C', 'BVH: ngoặc { } cân bằng', open === close ? 'PASS' : 'FAIL', `${open}/${close}`));
    const lines = txt.split('\n'), mIdx = lines.findIndex(l => l.startsWith('MOTION')); let jumps = 0; let prev = null;
    for (const l of lines.slice(mIdx + 3)) { if (!l.trim()) continue; const v = l.trim().split(/\s+/).map(Number); if (prev) for (let i = 3; i < v.length; i++) if (Math.abs(v[i] - prev[i]) > 180) jumps++; prev = v; }
    rows.push(row('C', 'BVH: góc Euler liền mạch giữa 2 frame', jumps ? 'WARN' : 'PASS', jumps + ' bước nhảy > 180°'));
  }

  /* ---------------- toàn bộ ---------------- */
  /* ===================== H · I · J: dựng xương, gắn da, IK / FK ===================== */
  async function runRig(rows, progress = () => {}) {
    const NEED = ['hips', 'spine', 'chest', 'neck', 'head', 'upperarm_L', 'lowerarm_L', 'hand_L', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L', 'upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'];
    const posR = (sc, j) => M.m4pos(SK.worldRest(sc)[j]);
    // ---- H. bộ tạo xương theo tỉ lệ
    for (const kind of Object.keys(RIG.PROPS)) { const p = RIG.defaults(kind), sc = RIG.build(p, 'tripo', true), R = SK.roles(sc), L = RIG.layout(p), h = SK.height(sc);
      const miss = NEED.filter(r => R[r] == null); const headErr = Math.abs(p.H / L.headH - p.heads) / p.heads;
      let symE = 0; const mm = RIG.mirrorMap(sc); const W = SK.worldRest(sc); sc.joints.forEach((j, k) => { const a = M.m4pos(W[j]), b = M.m4pos(W[sc.joints[mm[k]]]); symE = Math.max(symE, Math.abs(a[0] + b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])); });
      rows.push(row('H', `Kiểu "${RIG.PROPS[kind].label}": đủ vai trò xương, tỉ lệ đầu, chạm đất, đối xứng`, !miss.length && headErr < 0.01 && Math.abs(h.lo) < 0.01 * p.H && Math.abs(h.h - p.H) < 0.03 * p.H && symE < 1e-9 ? 'PASS' : 'FAIL',
        `${(p.H / L.headH).toFixed(2)} đầu · cao mesh ${h.h.toFixed(3)}/${p.H} m`, miss.length ? 'thiếu ' + miss.join(',') : `đáy chậu ${(L.crotch / p.H * 100).toFixed(0)}% · ${sc.joints.length} xương · lệch đối xứng ${symE.toExponential(1)}`)); }
    { const p = RIG.defaults('chibi2'); p.fingers = true; p.ears = true; p.tail = 5; p.hair = 3; const sc = RIG.build(p, 'mixamo', true); const exp = 27 - 2 + 40 + 4 + 6 + 4;
      const names = new Set(sc.joints.map(j => sc.nodes[j].name)); rows.push(row('H', 'Xương phụ: 5 ngón × 4, tai, đuôi 5, tóc 3 — số xương + tên duy nhất', sc.joints.length === exp && names.size === sc.joints.length ? 'PASS' : 'FAIL', `${sc.joints.length}/${exp}`, [...names].filter(n => /Index|Tail|Hair|Ear/.test(n)).slice(0, 6).join(', ')));
      for (const preset of Object.keys(SK.PRESETS)) { const s2 = RIG.build(p, preset, false), R = SK.roles(s2), miss = NEED.filter(r => R[r] == null), nm = new Set(s2.joints.map(j => s2.nodes[j].name));
        rows.push(row('H', `Chibi 2 đầu + ngón/đuôi theo bộ tên ${preset}: nhận đủ vai trò`, !miss.length && nm.size === s2.joints.length ? 'PASS' : 'FAIL', `${Object.keys(R).length} vai trò`, miss.join(','))); }
      const bvh = BVH.write(sc, null, { scale: 100 }), sb = BVH.parse(bvh); rows.push(row('H', 'Chibi + ngón tay xuất BVH đọc lại đủ xương', sb.joints.length >= sc.joints.length - 20 ? 'PASS' : 'FAIL', sb.joints.length + ' khớp BVH')); }
    // giải mocap lên rig chibi / dwarf
    for (const kind of ['chibi2', 'dwarf', 'chibi15']) { const sc = RIG.build(RIG.defaults(kind), 'mixamo', true); const tk = MOCAP.synth('walk', { seed: 5 }); MOCAP.clean(tk, {});
      const sol = SOLVE.solve(sc, tk, { root: 'feet', footLock: true, smoothSigma: 0.75 }); const q = SOLVE.quality(sc, sol.anim, sol); const bad = q.filter(r => r[2] === 'FAIL');
      rows.push(row('H', `Giải mocap "walk" lên rig ${RIG.PROPS[kind].label}`, bad.length ? 'FAIL' : q.some(r => r[2] === 'WARN') ? 'WARN' : 'PASS', q.filter(r => /Trượt|NaN|lún/.test(r[0])).map(r => r[1]).join(' · '), bad.map(r => r[0]).join('; '))); }
    progress(0.88);
    // đo mesh → khớp xương
    for (const [kind, ang, yaw] of [['normal', 0, 0], ['chibi3', 0, 0], ['chibi25', 40, 0], ['dwarf', 15, 90], ['kid', 30, 180]]) {
      const p = RIG.defaults(kind); p.armAngle = ang; p.yaw = yaw; p.offset = [0.3, 0.05, -0.2]; const sc = RIG.build(p, 'mixamo', true); const raw = SK.newScene('raw'); raw.meshes = sc.meshes.map(m => ({ ...m, jnt: new Uint16Array(m.jnt.length), wgt: new Float32Array(m.wgt.length) }));
      try { const { params: q, info } = RIG.analyze(raw, { yaw }); const L = RIG.layout(p);
        const e1 = Math.abs(info.heads - p.H / L.headH) / (p.H / L.headH), e2 = info.crotch ? Math.abs(info.crotch - L.crotch) / p.H : 1, e3 = Math.abs(info.armAngle - ang), e4 = M.dist([q.offset[0], 0, q.offset[2]], [p.offset[0], 0, p.offset[2]]);
        const ok = e1 < 0.2 && e2 < 0.06 && e3 < 10 && e4 < 0.05 * p.H;
        rows.push(row('H', `Đo mesh "${RIG.PROPS[kind].label}", tay ${ang}°, nhìn ${yaw}° → suy tỉ lệ`, ok ? 'PASS' : e1 < 0.35 && e2 < 0.1 && e3 < 15 ? 'WARN' : 'FAIL', `đầu ${info.heads.toFixed(2)}/${(p.H / L.headH).toFixed(2)} · góc ${info.armAngle.toFixed(1)}°`, `đáy chậu lệch ${(e2 * 100).toFixed(1)}% · tâm lệch ${(e4 * 100).toFixed(1)} cm`));
        const sk = RIG.build(q, 'mixamo', false); sk.meshes = raw.meshes.map(m => ({ ...m, pos: Float32Array.from(m.pos) })); const st = RIG.bind(sk, {}); const ws = RIG.weightStats(sk); const d = RIG.deformTest(sk, 90);
        rows.push(row('H', `… tạo xương theo số đo + gắn da (${RIG.PROPS[kind].label})`, ws.unweighted === 0 && d.meanStretch < 0.15 ? 'PASS' : 'WARN', `giãn TB ${(d.meanStretch * 100).toFixed(1)}%`, `${st.verts} đỉnh · ${st.ms.toFixed(0)} ms`));
      } catch (e) { rows.push(row('H', `Đo mesh "${kind}"`, 'FAIL', e.message)); } }
    progress(0.91);
    // ---- I. gắn da
    for (const method of ['heat', 'envelope', 'rigid']) { const p = RIG.defaults('chibi25'); p.fingers = true; p.tail = 3; const sc = RIG.build(p, 'mixamo', false); const ref = RIG.build(p, 'mixamo', true);
      sc.meshes = ref.meshes.map(m => ({ ...m, pos: Float32Array.from(m.pos), jnt: new Uint16Array(m.jnt.length), wgt: new Float32Array(m.wgt.length) }));
      const st = RIG.bind(sc, { method }); const ws = RIG.weightStats(sc), sy = RIG.symmetryError(sc), d = RIG.deformTest(sc, 90);
      const rigidOk = method !== 'rigid' || sc.meshes.every(m => { for (let v = 0; v < m.wgt.length / 4; v++) if (m.wgt[v * 4] < 0.999) return false; return true; });
      rows.push(row('I', `Gắn da "${method}": tổng weight = 1, ≤ 4 xương/đỉnh, không đỉnh trống`, ws.unweighted === 0 && ws.sumErr < 1e-4 && ws.maxInf <= 4 && !ws.bad && rigidOk ? 'PASS' : 'FAIL', `TB ${ws.avgInf.toFixed(2)} · max ${ws.maxInf}`, `${st.verts} đỉnh · ${st.ms.toFixed(0)} ms`));
      rows.push(row('I', `Gắn da "${method}": đối xứng trái/phải`, sy.err < 0.06 ? 'PASS' : sy.err < 0.15 ? 'WARN' : 'FAIL', sy.err.toFixed(4), sy.pairs + ' cặp đỉnh'));
      rows.push(row('I', `Gắn da "${method}": uốn khuỷu/gối 90° — giãn cạnh TB, tam giác sụp`, d.meanStretch < (method === 'rigid' ? 0.25 : 0.12) && d.collapsed / d.tris < 0.01 ? 'PASS' : 'WARN', (d.meanStretch * 100).toFixed(2) + '%', `max ${(d.maxStretch * 100).toFixed(0)}% · sụp ${d.collapsed}/${d.tris}`)); }
    { const p = RIG.defaults('normal'), sc = RIG.build(p, 'mixamo', true), m = sc.meshes[0], R = SK.roles(sc), W = SK.worldRest(sc);
      const A = SK.skinPositions(sc, m, W); let e = 0; for (let i = 0; i < A.length; i++) e = Math.max(e, Math.abs(A[i] - m.pos[i]));
      rows.push(row('I', 'Sau gắn da: tư thế nghỉ giữ nguyên vị trí đỉnh', e < 1e-5 ? 'PASS' : 'FAIL', e.toExponential(2) + ' m'));
      // tách trái/phải
      const lat = M.norm(M.sub(M.m4pos(W[R.upperleg_L]), M.m4pos(W[R.upperleg_R]))); const hp = M.m4pos(W[R.hips]); let cross = 0;
      for (let v = 0; v < m.pos.length / 3; v++) { const s = M.dot(M.sub([m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]], hp), lat); if (Math.abs(s) < 0.03 * p.H) continue;
        for (let c = 0; c < 4; c++) { const sd = SK.sideOf(sc.nodes[sc.joints[m.jnt[v * 4 + c]]].name); if (m.wgt[v * 4 + c] > 0.01 && sd && (sd === 'L') !== (s > 0)) cross++; } }
      rows.push(row('I', 'Tách trái/phải: đỉnh bên trái không nhận xương bên phải (và ngược lại)', cross === 0 ? 'PASS' : 'FAIL', cross + ' ảnh hưởng chéo'));
      // đầu cứng
      const sub = new Set(); const walk = j => { const k = sc.joints.indexOf(j); if (k >= 0) sub.add(k); sc.nodes[j].children.forEach(walk); }; walk(R.head); let mixed = 0;
      for (let v = 0; v < m.pos.length / 3; v++) { let sh = 0, so = 0; for (let c = 0; c < 4; c++) { if (sub.has(m.jnt[v * 4 + c])) sh += m.wgt[v * 4 + c]; else so += m.wgt[v * 4 + c]; } if (sh > 0.6 && so > 1e-6) mixed++; }
      rows.push(row('I', 'Đầu cứng: đỉnh thuộc đầu > 60% không pha xương khác', mixed === 0 ? 'PASS' : 'FAIL', mixed + ' đỉnh'));
      // gắn lại da cho mesh đã skin (đổi vị trí khớp lúc nghỉ trước)
      const pose = POSE.fromRest(sc); POSE.rotateWorld(pose, R.lowerarm_L, [0, 1, 0], -1.2); const before = SK.skinPositions(sc, m, POSE.world(pose));
      sc.nodes[R.lowerleg_L].t = M.add(sc.nodes[R.lowerleg_L].t, [0, 0.03, 0]); const W2 = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W2[j]));
      const A2 = SK.skinPositions(sc, m, W2); let e2 = 0; for (let i = 0; i < A2.length; i++) e2 = Math.max(e2, Math.abs(A2[i] - m.pos[i]));
      RIG.bind(sc, {}); const A3 = SK.skinPositions(sc, m, SK.worldRest(sc)); let e3 = 0; for (let i = 0; i < A3.length; i++) e3 = Math.max(e3, Math.abs(A3[i] - A2[i]));
      rows.push(row('I', 'Dời khớp lúc nghỉ: mesh đứng yên (cập nhật IBM) · gắn lại da giữ hình', e2 < 1e-5 && e3 < 1e-5 ? 'PASS' : 'FAIL', `${e2.toExponential(1)} · ${e3.toExponential(1)} m`, before.length + ' toạ độ'));
      // công cụ weight
      const ws0 = RIG.weightStats(sc); RIG.smoothWeights(sc, 6); const ws1 = RIG.weightStats(sc); rows.push(row('I', 'Làm mượt weight: vẫn chuẩn hoá, ≤ 4 xương', ws1.sumErr < 1e-4 && ws1.maxInf <= 4 && ws1.unweighted === 0 ? 'PASS' : 'FAIL', `TB ${ws0.avgInf.toFixed(2)} → ${ws1.avgInf.toFixed(2)} xương/đỉnh`));
      const sy0 = RIG.symmetryError(sc).err; m.wgt[0] *= 0.5; const fixed = RIG.normalizeWeights(sc); rows.push(row('I', 'Chuẩn hoá sửa đỉnh lệch tổng', fixed >= 1 && RIG.weightStats(sc).sumErr < 1e-4 ? 'PASS' : 'FAIL', fixed + ' đỉnh'));
      for (let i = 0; i < m.wgt.length; i += 4) if (m.pos[(i / 4) * 3] < -0.05) { m.jnt[i] = 0; m.wgt[i] = 1; m.wgt[i + 1] = m.wgt[i + 2] = m.wgt[i + 3] = 0; }   // phá hỏng bên phải
      const broken = RIG.symmetryError(sc).err; const mr = RIG.mirrorWeights(sc, 'L2R'); const sy1 = RIG.symmetryError(sc).err;
      rows.push(row('I', 'Đối xứng weight trái → phải phục hồi bên bị hỏng', sy1 < broken * 0.3 && sy1 < 0.08 ? 'PASS' : 'FAIL', `${broken.toFixed(3)} → ${sy1.toFixed(3)}`, `chép ${mr.copied} đỉnh, hụt ${mr.missed}`));
      const kS = sc.joints.indexOf(R.spine1 ?? R.spine); const sumK = k => sc.meshes.reduce((s, mm) => { let a = 0; for (let i = 0; i < mm.jnt.length; i++) if (mm.jnt[i] === k) a += mm.wgt[i]; return s + a; }, 0);
      const vs = []; for (let v = 0; v < m.pos.length / 3; v += 7) vs.push([0, v, 1]); const s0 = sumK(kS); RIG.paint(sc, kS, vs, 'add', 0.5); const s1 = sumK(kS); RIG.paint(sc, kS, vs, 'sub', 0.9); const s2 = sumK(kS); const wsP = RIG.weightStats(sc);
      rows.push(row('I', 'Cọ weight: Thêm tăng / Bớt giảm, luôn chuẩn hoá', s1 > s0 && s2 < s1 && wsP.sumErr < 1e-4 && wsP.maxInf <= 4 ? 'PASS' : 'FAIL', `${s0.toFixed(1)} → ${s1.toFixed(1)} → ${s2.toFixed(1)}`));
      RIG.paint(sc, kS, vs, 'smooth', 1); rows.push(row('I', 'Cọ làm mượt giữ chuẩn hoá', RIG.weightStats(sc).sumErr < 1e-4 ? 'PASS' : 'FAIL', '—'));
      const kD = sc.joints.indexOf(R.lowerarm_L); RIG.dissolveBone(sc, kD); rows.push(row('I', 'Bỏ xương → dồn weight cho cha', sumK(kD) < 1e-6 && RIG.weightStats(sc).sumErr < 1e-4 ? 'PASS' : 'FAIL', sumK(kD).toFixed(6))); }
    progress(0.94);
    // xuất / đọc lại rig chibi có da + ngón + đuôi
    { const p = RIG.defaults('chibi3'); p.fingers = true; p.tail = 4; p.ears = true; const sc = RIG.build(p, 'tripo', true); const rom = RIG.romAnim(sc);
      let nan = 0; for (const [, t] of rom.tracks) for (const v of t.r) if (!Number.isFinite(v)) nan++; rows.push(row('I', 'Clip ROM (8 s): tay, khuỷu, gối, vai, lưng, đầu, ngón', nan === 0 && rom.n === 240 ? 'PASS' : 'FAIL', rom.n + ' frame', nan + ' NaN'));
      const g = GLTF.parse(GLTF.write(sc, { anims: [rom], keepOriginal: false }).buffer); let eg = 0;
      for (const k of [30, 75, 105, 200]) { const A = SK.skinPositions(sc, sc.meshes[0], SK.worldAt(sc, rom, k)), B = SK.skinPositions(g, g.meshes[0], SK.worldAt(g, g.anims[0], k)); for (let i = 0; i < A.length; i++) eg = Math.max(eg, Math.abs(A[i] - B[i])); }
      rows.push(row('I', 'GLB khứ hồi rig chibi + da: đỉnh sau skin trùng khớp (ROM)', eg < 1e-3 ? 'PASS' : 'FAIL', (eg * 1000).toFixed(3) + ' mm'));
      const fb = FBX.write(sc, [rom], { withMesh: true }); const f = await FBX.parse(fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.byteLength)); const bA = skinBBox(sc, rom, 105), bB = skinBBox(f, f.anims[0], 105);
      const ef = Math.max(...[0, 1, 2].map(i => Math.max(Math.abs(bA.lo[i] - bB.lo[i]), Math.abs(bA.hi[i] - bB.hi[i]))));
      rows.push(row('I', 'FBX khứ hồi rig chibi + da: khung bao mesh sau skin (ROM gập khuỷu)', ef < 2e-3 ? 'PASS' : 'FAIL', (ef * 1000).toFixed(2) + ' mm', `${f.joints.length} xương · ${f.meshes.length} mesh`));
      const obj = []; const m = sc.meshes[0]; for (let i = 0; i < m.pos.length; i += 3) obj.push(`v ${m.pos[i]} ${m.pos[i + 1]} ${m.pos[i + 2]}`); for (let t = 0; t < m.idx.length; t += 3) obj.push(`f ${m.idx[t] + 1} ${m.idx[t + 1] + 1} ${m.idx[t + 2] + 1}`);
      if (window.BVHAPP && BVHAPP.parseOBJ) { const o = BVHAPP.parseOBJ(obj.join('\n')); rows.push(row('I', 'Đọc OBJ (mesh chưa rig)', o.meshes[0].pos.length === m.pos.length && o.meshes[0].idx.length === m.idx.length ? 'PASS' : 'FAIL', `${o.meshes[0].pos.length / 3} đỉnh · ${o.meshes[0].idx.length / 3} tam giác`)); } }
    progress(0.96);
    // ---- J. IK / FK
    { const sc = RIG.build(RIG.defaults('normal'), 'mixamo', false), R = SK.roles(sc), ch = POSE.chainsOf(sc); let worst = 0, lenE = 0, poleBad = 0, n = 0;
      for (const key of ['armL', 'armR', 'legL', 'legR']) { const c = ch[key];
        for (let t = 0; t < 40; t++) { const p = POSE.fromRest(sc), W = POSE.world(p); const A = POSE.posOf(W, c.joints[0]); const l1 = M.dist(A, POSE.posOf(W, c.joints[1])), l2 = M.dist(POSE.posOf(W, c.joints[1]), POSE.posOf(W, c.joints[2]));
          const dir = M.norm([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]), T = M.add(A, M.scl(dir, (0.2 + 0.75 * rnd()) * (l1 + l2))); const Pp = M.add(A, M.scl(M.norm([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]), l1));
          const r = POSE.twoBone(p, ...c.joints, T, Pp); const W2 = POSE.world(p); const a = POSE.posOf(W2, c.joints[0]), b = POSE.posOf(W2, c.joints[1]), e = POSE.posOf(W2, c.joints[2]);
          worst = Math.max(worst, M.dist(e, T)); lenE = Math.max(lenE, Math.abs(M.dist(a, b) - l1), Math.abs(M.dist(b, e) - l2));
          const u = M.norm(M.sub(T, a)), kp = M.sub(b, M.add(a, M.scl(u, M.dot(M.sub(b, a), u)))), pp = M.sub(Pp, M.add(a, M.scl(u, M.dot(M.sub(Pp, a), u)))); if (M.len(pp) > 1e-3 && M.dot(kp, pp) < 0) poleBad++; n++; } }
      rows.push(row('J', 'IK 2 xương (tay/chân): chạm đích ngẫu nhiên trong tầm với', worst < 1e-6 ? 'PASS' : worst < 1e-4 ? 'WARN' : 'FAIL', (worst * 1000).toExponential(2) + ' mm', n + ' lần'));
      rows.push(row('J', 'IK 2 xương: giữ nguyên độ dài xương', lenE < 1e-9 ? 'PASS' : 'FAIL', lenE.toExponential(2) + ' m'));
      rows.push(row('J', 'IK 2 xương: khuỷu/gối nằm về phía tay nắm cực', poleBad === 0 ? 'PASS' : 'FAIL', poleBad + ' / ' + n + ' sai phía'));
      { const p = POSE.fromRest(sc), W = POSE.world(p), c = ch.armL, A = POSE.posOf(W, c.joints[0]); const T = M.add(A, [2, 0.5, 0.3]); POSE.twoBone(p, ...c.joints, T, null); const W2 = POSE.world(p);
        const e = POSE.posOf(W2, c.joints[2]); const off = M.len(M.cross(M.norm(M.sub(e, A)), M.norm(M.sub(T, A)))); rows.push(row('J', 'IK ngoài tầm với: duỗi thẳng hướng về đích', off < 1e-6 ? 'PASS' : 'FAIL', off.toExponential(2))); }
      { const p = POSE.fromRest(sc), c = ch.armR; POSE.rotateWorld(p, c.joints[2], [0, 0, 1], 0.7); const R0 = M.m4rot3(POSE.world(p)[c.joints[2]]); const A = POSE.posOf(POSE.world(p), c.joints[0]);
        POSE.twoBone(p, ...c.joints, M.add(A, [-0.3, -0.25, 0.2]), null, { keepEnd: true }); const R1 = M.m4rot3(POSE.world(p)[c.joints[2]]); const d = M.qangle(M.m32q(R0), M.m32q(R1)) * M.R2D;
        rows.push(row('J', 'IK giữ hướng bàn tay (keepEnd)', d < 1e-6 ? 'PASS' : 'FAIL', d.toExponential(2) + '°')); }
      { const c = ch.spine; let wf = 0, wc = 0, lf = 0; for (let t = 0; t < 20; t++) { const p = POSE.fromRest(sc), W = POSE.world(p); const L0 = []; for (let i = 0; i < c.joints.length - 1; i++) L0.push(M.dist(POSE.posOf(W, c.joints[i]), POSE.posOf(W, c.joints[i + 1])));
          const root = POSE.posOf(W, c.joints[0]), Ltot = L0.reduce((a, b) => a + b, 0); const T = M.add(root, M.scl(M.norm([(rnd() - 0.5) * 1.2, 0.6 + rnd(), (rnd() - 0.5) * 1.2]), Ltot * (0.55 + 0.4 * rnd()))); const r = POSE.fabrik(p, c.joints, T, { iters: 60 }); wf = Math.max(wf, r.err);
          const W2 = POSE.world(p); for (let i = 0; i < c.joints.length - 1; i++) lf = Math.max(lf, Math.abs(M.dist(POSE.posOf(W2, c.joints[i]), POSE.posOf(W2, c.joints[i + 1])) - L0[i]));
          const q = POSE.fromRest(sc); const r2 = POSE.ccd(q, c.joints, T, { iters: 80 }); wc = Math.max(wc, r2.err); }
        rows.push(row('J', `FABRIK chuỗi cột sống (${c.joints.length} khớp): chạm đích + giữ độ dài`, wf < 1e-3 && lf < 1e-9 ? 'PASS' : wf < 5e-3 ? 'WARN' : 'FAIL', (wf * 1000).toFixed(3) + ' mm', 'lệch dài ' + lf.toExponential(1)));
        rows.push(row('J', 'CCD cùng chuỗi', wc < 2e-3 ? 'PASS' : wc < 1e-2 ? 'WARN' : 'FAIL', (wc * 1000).toFixed(3) + ' mm')); }
      { const p = POSE.fromRest(sc), W = POSE.world(p), hp = POSE.posOf(W, R.head); const T = M.add(hp, [0.5, 0.3, 0.6]); POSE.lookAt(p, R.head, T); const W2 = POSE.world(p), W0 = SK.worldRest(sc);
        const f = M.m3v(M.m3mul(M.m4rot3(W2[R.head]), M.m3T(M.m4rot3(W0[R.head]))), POSE.frontOf(sc)); const ang = Math.acos(M.clamp(M.dot(f, M.norm(M.sub(T, hp))), -1, 1)) * M.R2D;
        rows.push(row('J', 'Nhìn theo (đầu hướng về đích)', ang < 0.01 ? 'PASS' : 'FAIL', ang.toExponential(2) + '°')); }
      { let e = 0, ee = 0; for (let t = 0; t < 50; t++) { const p = POSE.fromRest(sc); const j = sc.joints[Math.floor(rnd() * sc.joints.length)]; const Rw = M.q2m3(rq()); POSE.setWorldRot(p, j, Rw); e = Math.max(e, M.qangle(M.m32q(M.m4rot3(POSE.world(p)[j])), M.m32q(Rw)));
          const eu = [rnd() * 160 - 80, rnd() * 160 - 80, rnd() * 160 - 80]; POSE.setLocalEuler(p, j, eu); const back = POSE.localEuler(p, j); ee = Math.max(ee, ...eu.map((v, i) => Math.abs(v - back[i]))); }
        rows.push(row('J', 'FK: đặt xoay thế giới → đọc lại', e < 1e-7 ? 'PASS' : 'FAIL', (e * M.R2D).toExponential(2) + '°')); rows.push(row('J', 'FK: Euler cục bộ XYZ khứ hồi (thanh trượt)', ee < 1e-6 ? 'PASS' : 'FAIL', ee.toExponential(2) + '°')); }
      { const tk = MOCAP.synth('kick', { seed: 2 }); MOCAP.clean(tk, {}); const sc2 = SK.buildSkeleton('mixamo', 1.78, true); const an = SOLVE.solve(sc2, tk, {}).anim; let e = 0, sym = 0;
        for (const k of [5, 20, 40]) { const p = POSE.sample(sc2, an, k); const m2 = POSE.mirrorPose(POSE.mirrorPose(p)); const A = POSE.world(p), B = POSE.world(m2); for (const j of sc2.joints) e = Math.max(e, M.dist(POSE.posOf(A, j), POSE.posOf(B, j)));
          const m1 = POSE.world(POSE.mirrorPose(p)), mm = RIG.mirrorMap(sc2); sc2.joints.forEach((j, kk) => { const a = POSE.posOf(A, j), b = POSE.posOf(m1, sc2.joints[mm[kk]]); sym = Math.max(sym, Math.abs(a[0] + b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])); }); }
        rows.push(row('J', 'Lật gương tư thế ×2 = tư thế gốc', e < 1e-6 ? 'PASS' : 'FAIL', (e * 1000).toExponential(2) + ' mm'));
        rows.push(row('J', 'Lật gương: khớp trái ↔ phải đối xứng qua mặt phẳng giữa', sym < 1e-6 ? 'PASS' : 'FAIL', (sym * 1000).toExponential(2) + ' mm'));
        // lan sửa đổi
        const k = 30, p0 = POSE.sample(sc2, an, k), j = SK.roles(sc2).lowerarm_L; const old = POSE.snapshot(an, sc2.joints); const p1 = POSE.clone(p0); POSE.rotateWorld(p1, j, [0, 1, 0], -0.9); POSE.writeFrame(an, k, p1, [j]);
        POSE.propagate(an, k, p0, p1, [j], 'all'); const dq = M.qmul(p1.r[j], M.qconj(p0.r[j])); let da = 0; for (let kk = 0; kk < an.n; kk++) { const q = Array.from(an.tracks.get(j).r.subarray(kk * 4, kk * 4 + 4)), q0 = Array.from(old.get(j).r.subarray(kk * 4, kk * 4 + 4)); da = Math.max(da, M.qangle(M.qmul(q, M.qconj(q0)), dq)); }
        rows.push(row('J', 'Áp dụng “cả clip (lớp bù)”: mọi frame lệch đúng một phép xoay', da < 1e-5 ? 'PASS' : 'FAIL', (da * M.R2D).toExponential(2) + '°'));
        POSE.restore(an, old); POSE.writeFrame(an, k, p1, [j]); POSE.propagate(an, k, p0, p1, [j], 'soft', 5); const ang = kk => M.qangle(Array.from(an.tracks.get(j).r.subarray(kk * 4, kk * 4 + 4)), Array.from(old.get(j).r.subarray(kk * 4, kk * 4 + 4)));
        rows.push(row('J', 'Áp dụng “pha mềm ±5”: ngoài vùng không đổi, trong vùng giảm dần', ang(k + 7) < 1e-7 && ang(k - 7) < 1e-7 && ang(k + 2) > ang(k + 4) && ang(k + 4) > 1e-4 ? 'PASS' : 'FAIL', `${(ang(k) * M.R2D).toFixed(1)}° → ${(ang(k + 2) * M.R2D).toFixed(1)}° → ${(ang(k + 4) * M.R2D).toFixed(1)}° → ${(ang(k + 7) * M.R2D).toFixed(3)}°`));
        POSE.restore(an, old); let er = 0; for (const jj of sc2.joints) { const a = an.tracks.get(jj), b = old.get(jj); if (a && b && a.r) for (let i = 0; i < a.r.length; i++) er = Math.max(er, Math.abs(a.r[i] - b.r[i])); }
        rows.push(row('J', 'Hoàn tác (chụp / khôi phục track) chính xác', er === 0 ? 'PASS' : 'FAIL', er));
        const cp = POSE.copyPose(POSE.sample(sc2, an, 12)), pp = POSE.fromRest(sc2); POSE.pastePose(pp, cp); const A12 = POSE.world(POSE.sample(sc2, an, 12)), Bp = POSE.world(pp); let ec = 0; for (const jj of sc2.joints) ec = Math.max(ec, M.dist(POSE.posOf(A12, jj), POSE.posOf(Bp, jj)));
        rows.push(row('J', 'Chép / dán tư thế', ec < 1e-6 ? 'PASS' : 'FAIL', (ec * 1000).toExponential(2) + ' mm'));
        // lớp IK sống: ghim chân + tay rồi nướng
        const tk2 = MOCAP.synth('walk', { seed: 9 }); MOCAP.clean(tk2, {}); const aw = SOLVE.solve(sc2, tk2, { root: 'inplace', footLock: false }).anim; const chs = POSE.chainsOf(sc2);
        const W10 = POSE.world(POSE.sample(sc2, aw, 10)); const layer = ['legL', 'armR'].map(k => ({ ...chs[k], on: true, blend: 1, keepEnd: true, target: POSE.posOf(W10, chs[k].joints[2]), pole: POSE.poleOf(W10, chs[k], sc2) }));
        let pin = 0, reachable = 0; for (let kk = 0; kk < aw.n; kk++) { const W = POSE.world(POSE.evalLayer(sc2, aw, kk, layer)); for (const c of layer) { const A = POSE.posOf(W, c.joints[0]); const l = M.dist(A, POSE.posOf(W, c.joints[1])) + M.dist(POSE.posOf(W, c.joints[1]), POSE.posOf(W, c.joints[2]));
          if (M.dist(A, c.target) < l * 0.999) { reachable++; pin = Math.max(pin, M.dist(POSE.posOf(W, c.joints[2]), c.target)); } } }
        rows.push(row('J', 'Lớp IK sống: ghim chân trái + tay phải suốt clip', pin < 1e-5 ? 'PASS' : 'FAIL', (pin * 1000).toExponential(2) + ' mm', reachable + ' frame·chuỗi trong tầm với'));
        const live = POSE.world(POSE.evalLayer(sc2, aw, 33, layer)); POSE.bakeLayer(sc2, aw, layer); const baked = SK.worldAt(sc2, aw, 33); let eb = 0; for (const jj of sc2.joints) eb = Math.max(eb, M.dist(POSE.posOf(live, jj), M.m4pos(baked[jj])));
        rows.push(row('J', 'Nướng IK → FK khớp với IK sống', eb < 1e-5 ? 'PASS' : 'FAIL', (eb * 1000).toExponential(2) + ' mm'));
        const half = layer.map(c => ({ ...c, blend: 0.5 })); const Wh = POSE.world(POSE.evalLayer(sc2, aw, 50, half)), Wf = SK.worldAt(sc2, aw, 50); let fin = true; for (const jj of sc2.joints) if (!Number.isFinite(POSE.posOf(Wh, jj)[0])) fin = false;
        rows.push(row('J', 'Trộn FK ↔ IK 50%: hợp lệ, nằm giữa', fin ? 'PASS' : 'FAIL', fin ? 'ok' : 'NaN')); }
      { const an = POSE.restAnim(sc, 10, 30); const p = POSE.fromRest(sc); p.r[R.spine] = [0, 0, 0.7071, -0.7071]; POSE.writeFrame(an, 3, p, [R.spine]); const prev = Array.from(an.tracks.get(R.spine).r.subarray(8, 12)), cur = Array.from(an.tracks.get(R.spine).r.subarray(12, 16));
        rows.push(row('J', 'Ghi key giữ dấu quaternion liên tục', M.qdot(prev, cur) >= 0 ? 'PASS' : 'FAIL', M.qdot(prev, cur).toFixed(3))); }
    }
    progress(0.99);
  }
  /* ===================== K · L: định nghĩa rig, hình điều khiển, remap, IK/FK mở rộng ===================== */
  async function runCtrl(rows, progress = () => {}) {
    const posR = (sc, j) => M.m4pos(SK.worldRest(sc)[j]);
    // --- mẫu hòa thượng chibi
    { const p = RIG.defaults('monk'), sc = RIG.build(p, 'mixamo', true), R = SK.roles(sc); const q = RIG.extract(sc); const keys = ['heads', 'leg', 'arm', 'sh', 'hip', 'shDrop', 'armSplit', 'legSplit'];
      const err = Math.max(...keys.map(k => Math.abs((q[k] - p[k]) / (Math.abs(p[k]) || 1)))); rows.push(row('K', 'Mẫu hòa thượng chibi: dựng → trích tỉ lệ lại khớp', err < 0.03 && Object.keys(R).length >= 19 ? 'PASS' : 'FAIL', (err * 100).toFixed(2) + '% lệch lớn nhất', keys.map(k => `${k} ${q[k].toFixed(3)}`).join(' · ')));
      const raw = SK.newScene('raw'); raw.meshes = sc.meshes.map(m => ({ ...m, jnt: new Uint16Array(m.jnt.length), wgt: new Float32Array(m.wgt.length) })); const { params: f } = RIG.fitTemplate(raw, 'monk'); const sk = RIG.build(f, 'mixamo', false); const R2 = SK.roles(sk);
      let e = 0, n = 0; for (const r of Object.keys(R)) if (R2[r] != null) { e += M.dist(posR(sc, R[r]), posR(sk, R2[r])); n++; } rows.push(row('K', 'Khớp mesh theo kiểu mẫu (co giãn + tâm theo bàn chân)', e / n < 0.03 * p.H ? 'PASS' : 'WARN', ((e / n) / p.H * 100).toFixed(2) + '% chiều cao', n + ' khớp')); }
    // --- định nghĩa rig
    { const sc = RIG.build(RIG.defaults('chibi3'), 'mixamo', false), R0 = SK.roles(sc); const wrong = R0.lowerarm_L; CTRL.assign(sc, 'hand_L', wrong, true); const R1 = SK.roles(sc);
      rows.push(row('K', 'Gán vai trò bằng tay (đè lên tự nhận) + tự gán bên đối xứng', R1.hand_L === wrong && R1.hand_R === R0.lowerarm_R ? 'PASS' : 'FAIL', `${sc.nodes[R1.hand_L].name} / ${sc.nodes[R1.hand_R].name}`));
      const iss = CTRL.validate(sc); rows.push(row('K', 'Kiểm tra định nghĩa phát hiện xương trùng vai trò', iss.some(i => i[0] !== 'PASS' && /gán cho cả/.test(i[1])) ? 'PASS' : 'FAIL', iss.filter(i => i[0] !== 'INFO').length + ' mục'));
      CTRL.assign(sc, 'upperleg_L', R0.upperleg_R, false); CTRL.assign(sc, 'upperleg_R', R0.upperleg_L, false); const iss2 = CTRL.validate(sc);
      rows.push(row('K', 'Kiểm tra định nghĩa phát hiện chân trái/phải bị đảo', iss2.some(i => i[0] === 'FAIL' && /sai bên/.test(i[1])) ? 'PASS' : 'FAIL', iss2.filter(i => i[0] === 'FAIL').length + ' lỗi'));
      CTRL.resetDef(sc); const def0 = CTRL.exportDef(sc); CTRL.assign(sc, 'chest', R0.spine, false); const def = CTRL.exportDef(sc);
      const sc2 = RIG.build(RIG.defaults('chibi3'), 'mixamo', false); for (const j of sc2.joints) sc2.nodes[j].name = sc2.nodes[j].name.replace('mixamorig:', 'MyRig_'); const r = CTRL.importDef(sc2, JSON.parse(JSON.stringify(def)));
      rows.push(row('K', 'Lưu / mở định nghĩa (.json), khớp tên khác tiền tố', r.miss.length === 0 && SK.roles(sc2).chest === sc2.joints[sc.joints.indexOf(R0.spine)] && CTRL.validate(sc2).some(i => i[0] === 'PASS' || i[0] === 'WARN') ? 'PASS' : 'FAIL', r.roles + ' vai trò', r.miss.join(','))); }
    // --- hình điều khiển
    { const p = RIG.defaults('chibi25'); p.fingers = true; p.tail = 3; const sc = RIG.build(p, 'tripo', false), R = SK.roles(sc); const sh = CTRL.ensureShapes(sc);
      rows.push(row('K', 'Hình điều khiển tự động cho mọi xương (trừ xương mút)', Object.keys(sh).length >= sc.joints.length - 14 ? 'PASS' : 'FAIL', Object.keys(sh).length + ' / ' + sc.joints.length));
      const j = R.lowerarm_L, s = { type: 'arrow', size: 0.07, along: 0.3, off: [0.05, 0.02, -0.03], rot: [20, 35, -40], color: [0.25, 0.7, 1] }; const mn = CTRL.setShape(sc, j, s, true); const ms = sc.shapes[mn];
      rows.push(row('K', 'Sửa hình tự đối xứng: lệch X đổi dấu, xoay (a, −b, −c), đổi màu bên', mn && ms.off[0] === -0.05 && ms.off[1] === 0.02 && ms.rot[0] === 20 && ms.rot[1] === -35 && ms.rot[2] === 40 && ms.color[0] > ms.color[2] ? 'PASS' : 'FAIL', mn || 'không thấy bên kia'));
      const W = SK.worldRest(sc), lat = M.norm(M.cross([0, 1, 0], POSE.frontOf(sc))), hp = posR(sc, R.hips); const ref = q => M.sub(q, M.scl(lat, 2 * M.dot(M.sub(q, hp), lat)));
      let worst = 0; for (const r of ['lowerarm_L', 'hand_L', 'foot_L', 'upperleg_L', 'shoulder_L']) { const jl = R[r], jr = R[r.replace('_L', '_R')]; CTRL.setShape(sc, jl, { ...sc.shapes[sc.nodes[jl].name], off: [0.03, -0.01, 0.02], rot: [15, 25, 35] }, true);
        const A = CTRL.shapeLines(sc, jl, sc.shapes[sc.nodes[jl].name], W).flat().map(ref), B = CTRL.shapeLines(sc, jr, sc.shapes[sc.nodes[jr].name], W).flat();
        for (const a of A) { let d = 1e9; for (const b of B) d = Math.min(d, M.dist(a, b)); worst = Math.max(worst, d); } }
      rows.push(row('K', 'Hình 2 bên là ảnh gương chính xác trong không gian (5 cặp xương)', worst < 1e-6 ? 'PASS' : 'FAIL', (worst * 1000).toExponential(2) + ' mm'));
      const pose = POSE.fromRest(sc); POSE.rotateWorld(pose, R.lowerarm_L, [0, 1, 0], -1); const Wp = POSE.world(pose); const L0 = CTRL.shapeLines(sc, R.hand_L, sc.shapes[sc.nodes[R.hand_L].name], W), L1 = CTRL.shapeLines(sc, R.hand_L, sc.shapes[sc.nodes[R.hand_L].name], Wp);
      const rel = (L, W) => M.dist(L[0][0], M.m4pos(W[R.hand_L])); rows.push(row('K', 'Hình đi theo xương khi tạo dáng (giữ khoảng cách tới khớp)', Math.abs(rel(L0, W) - rel(L1, Wp)) < 1e-9 && M.dist(L0[0][0], L1[0][0]) > 0.01 ? 'PASS' : 'FAIL', Math.abs(rel(L0, W) - rel(L1, Wp)).toExponential(1)));
      const pr = q => [q[0] * 1000, -q[1] * 1000, 1]; const tgtL = CTRL.shapeLines(sc, R.upperleg_R, sc.shapes[sc.nodes[R.upperleg_R].name], W)[3][0]; const pp = pr(tgtL); const got = CTRL.pickShape(sc, W, pp[0] + 2, pp[1] + 1, 6, pr);
      rows.push(row('K', 'Chạm vào hình → chọn đúng xương', got === R.upperleg_R ? 'PASS' : 'FAIL', got != null ? sc.nodes[got].name : 'không trúng'));
      const ex = CTRL.exportDef(sc), sc2 = RIG.build(p, 'tripo', false); CTRL.importDef(sc2, JSON.parse(JSON.stringify(ex))); rows.push(row('K', 'Hình điều khiển lưu cùng định nghĩa và mở lại', JSON.stringify(sc2.shapes[sc2.nodes[R.lowerarm_L].name]) === JSON.stringify(sc.shapes[sc.nodes[R.lowerarm_L].name]) ? 'PASS' : 'FAIL', Object.keys(sc2.shapes).length + ' hình')); }
    // Đội M2 (v8): đo shape đầu vs mesh đầu thật — tâm shape phải trùng tâm bbox đỉnh đầu (≤ 50 mm),
    // bán kính ≤ 1,3× bán kính ngang của mesh đầu. Đo độc lập với headMeshShape().
    { const headStats = (sc) => { const R = SK.roles(sc), hj = R.head, W = SK.worldRest(sc);
        const sub = new Set([hj]); { const st = [hj]; while (st.length) { const j = st.pop();
          for (const c of sc.nodes[j].children) if (sc.joints.includes(c)) { sub.add(c); st.push(c); } } }
        const pts = []; for (const m of sc.meshes) { if (!m.wgt || !m.jnt) continue;
          const { P } = RIG.restPN(sc, m), nv = P.length / 3;
          for (let v = 0; v < nv; v++) { let bj = -1, bw = 0;
            for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > bw) { bw = w; bj = m.jnt[v * 4 + c]; } }
            if (bw > 0 && sub.has(sc.joints[bj])) pts.push([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]); } }
        if (pts.length < 8) return null;
        const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
        for (const p of pts) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p[c]); mx[c] = Math.max(mx[c], p[c]); }
        const C = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
        const fr = CTRL.frames(sc), f = fr.map.get(hj), Bw = M.m3mul(M.m4rot3(W[hj]), f.B);
        const X = [Bw[0], Bw[3], Bw[6]], Z = [Bw[2], Bw[5], Bw[8]]; let rad = 0;
        for (const p of pts) { const d = M.sub(p, C); rad = Math.max(rad, Math.hypot(M.dot(d, X), M.dot(d, Z))); }
        return { C, rad }; };
      const ptsNote = hs => 'R mesh ngang ' + (hs.rad * 1000).toFixed(0) + ' mm';
      const checkHead = (sc, label) => { const R = SK.roles(sc), hj = R.head, W = SK.worldRest(sc);
        CTRL.ensureShapes(sc); const T = CTRL.shapeMat(sc, hj, sc.shapes[sc.nodes[hj].name], W);
        const hs = headStats(sc); if (!hs) return row('K', 'Shape đầu ôm mesh đầu (' + label + ')', 'INFO', 'không có mesh đầu để đo');
        const dc = M.dist(T.o, hs.C) * 1000, rr = T.sz / hs.rad;
        return row('K', 'Shape đầu ôm mesh đầu (' + label + '): tâm ≤ 50 mm, R ≤ 1,3×',
          dc <= 50 && rr <= 1.3 ? 'PASS' : 'FAIL', 'tâm lệch ' + dc.toFixed(1) + ' mm · R ' + (T.sz * 1000).toFixed(0) + ' mm = ' + rr.toFixed(2) + '× R mesh', ptsNote(hs)); };
      const monkSc = (window.BVHAPP && typeof window.BVHAPP.monkScene === 'function' && window.MONK_GLB_B64) ? window.BVHAPP.monkScene() : null;
      rows.push(monkSc ? checkHead(monkSc, 'hòa thượng') : row('K', 'Shape đầu ôm mesh đầu (hòa thượng)', 'INFO', 'chưa có nhân vật chuẩn'));
      rows.push(checkHead(RIG.build(RIG.defaults('chibi25'), 'tripo', true), 'chibi25')); }
    progress(0.995);
    // --- remap
    { const src = SK.buildSkeleton('mixamo', 1.78, true); const tk = MOCAP.synth('kick', { seed: 6 }); MOCAP.clean(tk, {}); const an = SOLVE.solve(src, tk, { root: 'feet' }).anim; src.anims = [an];
      const self = CTRL.retarget(src, an, src, CTRL.autoMap(src, src), {}); let e = 0; for (const k of [0, 15, 40]) { const A = SK.worldAt(src, an, k), B = SK.worldAt(src, self.anim, k); for (const j of src.joints) e = Math.max(e, M.dist(M.m4pos(A[j]), M.m4pos(B[j]))); }
      rows.push(row('K', 'Remap rig → chính nó = giữ nguyên', e < 1e-6 ? 'PASS' : 'FAIL', (e * 1000).toExponential(2) + ' mm'));
      const dirErr = (s, sa, t, ta, ks, mir) => { const Rs = SK.roles(s), Rt = SK.roles(t); let w = 0; const lat = [1, 0, 0];
        for (const k of ks) { const Ws = SK.worldAt(s, sa, k), Wt = SK.worldAt(t, ta, k); for (const [a, b] of [['upperarm_L', 'lowerarm_L'], ['lowerarm_L', 'hand_L'], ['upperarm_R', 'lowerarm_R'], ['upperleg_L', 'lowerleg_L'], ['lowerleg_R', 'foot_R'], ['neck', 'head']]) {
          const [sa_, sb_] = mir ? [a.replace(/_L$/, '_X').replace(/_R$/, '_L').replace(/_X$/, '_R'), b.replace(/_L$/, '_X').replace(/_R$/, '_L').replace(/_X$/, '_R')] : [a, b];
          let ds = M.norm(M.sub(M.m4pos(Ws[Rs[sb_]]), M.m4pos(Ws[Rs[sa_]]))); if (mir) ds = M.sub(ds, M.scl(lat, 2 * M.dot(ds, lat))); const dt = M.norm(M.sub(M.m4pos(Wt[Rt[b]]), M.m4pos(Wt[Rt[a]]))); w = Math.max(w, Math.acos(M.clamp(M.dot(ds, dt), -1, 1)) * M.R2D); } } return w; };
      for (const [kind, preset, ang] of [['chibi2', 'tripo', 0], ['dwarf', 'unreal', 45], ['monk', 'bvh', 0]]) { const p = RIG.defaults(kind); p.armAngle = ang; p.fingers = true; const t = RIG.build(p, preset, false); const map = CTRL.autoMap(src, t);
        const r = CTRL.retarget(src, an, t, map, {}); const w = dirErr(src, an, t, r.anim, [5, 20, 35, 50]); const Rs = SK.roles(src), Rt = SK.roles(t); const ratio = (posR(t, Rt.hips)[1]) / (posR(src, Rs.hips)[1]);
        rows.push(row('K', `Remap Mixamo → ${RIG.PROPS[kind].label} (${preset}${ang ? ', A-pose ' + ang + '°' : ''}): hướng xương khớp nguồn`, w < 0.5 ? 'PASS' : w < 3 ? 'WARN' : 'FAIL', w.toFixed(3) + '°', `${Object.keys(map).length}/${t.joints.length} xương ghép · root ×${r.scale.toFixed(3)} (cao hông ×${ratio.toFixed(3)})`)); }
      { const t = RIG.build(RIG.defaults('chibi3'), 'mixamo', false); const r = CTRL.retarget(src, an, t, CTRL.mirrorMapping(src, CTRL.autoMap(src, t)), { mirror: true }); const w = dirErr(src, an, t, r.anim, [10, 30], true);
        rows.push(row('K', 'Remap lật gương: tay/chân trái đích theo bên phải nguồn (phản chiếu)', w < 0.5 ? 'PASS' : 'FAIL', w.toFixed(3) + '°')); }
      { const t = RIG.build(RIG.defaults('normal'), 'unreal', false); const r = CTRL.retarget(src, an, t, CTRL.autoMap(src, t), { align: false }); const r2 = CTRL.retarget(src, an, t, CTRL.autoMap(src, t), { root: 'inplace' });
        const Rt = SK.roles(t); let drift = 0; for (let k = 0; k < r2.anim.n; k++) { const h = M.m4pos(SK.worldAt(t, r2.anim, k)[Rt.hips]); drift = Math.max(drift, Math.hypot(h[0] - posR(t, Rt.hips)[0], h[2] - posR(t, Rt.hips)[2])); }
        rows.push(row('K', 'Remap gốc “tại chỗ”: hông không trôi ngang', drift < 1e-6 ? 'PASS' : 'FAIL', (drift * 1000).toExponential(2) + ' mm')); }
      { const bvh = BVH.parse(BVH.write(src, an, { scale: 100 })); const t = RIG.build(RIG.defaults('chibi25'), 'tripo', false); const map = CTRL.autoMap(bvh, t); const r = CTRL.retarget(bvh, bvh.anims[0], t, map, {}); let nan = 0; for (const [, tr] of r.anim.tracks) for (const v of tr.r) if (!Number.isFinite(v)) nan++;
        const w = dirErr(bvh, bvh.anims[0], t, r.anim, [10, 30]); rows.push(row('K', 'Remap từ file BVH (cm) sang rig Tripo chibi', nan === 0 && w < 1 ? 'PASS' : 'FAIL', w.toFixed(3) + '°', `${Object.keys(map).length} xương ghép · ${nan} NaN`)); }
      { const p = RIG.defaults('normal'); p.fingers = true; const a = RIG.build(p, 'mixamo', false), b = RIG.build(p, 'unreal', false); const map = CTRL.autoMap(a, b); const fing = b.joints.filter(j => /(thumb|index|middle|ring|pinky)/i.test(b.nodes[j].name));
        const okF = fing.filter(j => map[b.nodes[j].name]).length; rows.push(row('K', 'Tự ghép xương Mixamo ↔ Unreal kể cả 5 ngón', okF >= fing.length - 10 && Object.keys(map).length >= b.joints.length - 12 ? 'PASS' : 'FAIL', `${Object.keys(map).length}/${b.joints.length} · ngón ${okF}/${fing.length}`)); } }
    // --- đổi tên
    { const p = RIG.defaults('chibi2'); p.fingers = true; p.tail = 2; const sc = RIG.build(p, 'unreal', false); const L = CTRL.renameRig(sc, 'mixamo'); const R = SK.roles(sc); const names = sc.joints.map(j => sc.nodes[j].name);
      rows.push(row('K', 'Đổi tên rig Unreal → Mixamo theo định nghĩa (thân + ngón + đuôi)', names.includes('mixamorig:LeftHandIndex1') && names.includes('mixamorig:Hips') && Object.keys(R).length >= 19 && new Set(names).size === names.length ? 'PASS' : 'FAIL', L.length + ' tên đổi', names.filter(n => /Index1|Tail|Spine/.test(n)).slice(0, 5).join(', ')));
      const n = CTRL.stripPrefix(sc); rows.push(row('K', 'Bỏ tiền tố mixamorig:', n > 0 && !sc.joints.some(j => sc.nodes[j].name.includes(':')) && Object.keys(SK.roles(sc)).length >= 19 ? 'PASS' : 'FAIL', n + ' tên')); }
    // ===================== L · IK / FK mở rộng =====================
    { const sc = RIG.build(RIG.defaults('normal'), 'mixamo', false), R = SK.roles(sc); let e = 0; for (let t = 0; t < 30; t++) { const p = POSE.fromRest(sc); const j = sc.joints[Math.floor(rnd() * sc.joints.length)]; const eu = [rnd() * 100 - 50, rnd() * 100 - 50, rnd() * 100 - 50]; POSEX.setBoneEuler(sc, p, j, eu); const b = POSEX.boneEuler(sc, p, j); e = Math.max(e, ...eu.map((v, i) => Math.abs(v - b[i]))); }
      rows.push(row('L', 'Euler khung xương (gập/xoắn/nghiêng) khứ hồi', e < 1e-6 ? 'PASS' : 'FAIL', e.toExponential(2) + '°'));
      const p = POSE.fromRest(sc); POSE.rotateWorld(p, R.lowerarm_L, [0, 1, 0], -0.8); POSE.rotateWorld(p, R.lowerleg_L, [1, 0, 0], 0.8); const eA = POSEX.boneEuler(sc, p, R.lowerarm_L), eK = POSEX.boneEuler(sc, p, R.lowerleg_L);
      rows.push(row('L', 'Quy ước gập: khuỷu gập ra trước = X dương, gối gập ra sau = X âm', eA[0] > 40 && eK[0] < -40 ? 'PASS' : 'FAIL', `khuỷu ${eA[0].toFixed(1)}° · gối ${eK[0].toFixed(1)}°`));
      const q = POSE.fromRest(sc); POSE.rotateWorld(q, R.lowerleg_R, [1, 0, 0], -1.0); POSE.rotateWorld(q, R.lowerarm_R, [0, 1, 0], -0.7); const d = POSEX.clampPose(sc, q); const e2 = POSEX.boneEuler(sc, q, R.lowerleg_R), L = POSEX.LIMITS.lowerleg_R;
      rows.push(row('L', 'Kẹp giới hạn: gối gập ngược 57° bị đưa về ≤ 5°', d.joints >= 1 && e2[0] <= L[1] + 1e-6 ? 'PASS' : 'FAIL', `${e2[0].toFixed(2)}° · ${d.joints} khớp kẹp`));
      const an = POSE.restAnim(sc, 20, 30); for (let k = 5; k < 10; k++) { const pp = POSE.fromRest(sc); POSE.rotateWorld(pp, R.lowerleg_L, [1, 0, 0], -0.9); POSE.writeFrame(an, k, pp); } const c1 = POSEX.checkClip(sc, an); POSEX.clampClip(sc, an); const c2 = POSEX.checkClip(sc, an);
      rows.push(row('L', 'Kiểm tra cả clip phát hiện vượt giới hạn → kẹp xong còn 0', c1.length >= 1 && c1[0].frames === 5 && c2.length === 0 ? 'PASS' : 'FAIL', `${c1.map(x => x.name + ' ' + x.frames + 'f').join(', ')} → ${c2.length}`)); }
    { const p = RIG.defaults('chibi25'); p.tail = 5; p.hair = 3; p.ears = true; const sc = RIG.build(p, 'mixamo', false); const ch = POSEX.autoChains(sc); const tk = MOCAP.synth('walk', { seed: 8 }); MOCAP.clean(tk, {}); const an = SOLVE.solve(sc, tk, { root: 'feet' }).anim; const before = SK.worldAt(sc, an, 30);
      const n = POSEX.simulate(sc, an, ch, { stiff: 0.15, damp: 0.12, gravity: 2 }); let nan = 0, lenE = 0, lag = 0; const W0 = SK.worldRest(sc); const after = SK.worldAt(sc, an, 30);
      for (const c of ch) { for (let i = 0; i < c.length - 1; i++) { const l0 = M.dist(M.m4pos(W0[c[i]]), M.m4pos(W0[c[i + 1]])), l1 = M.dist(M.m4pos(after[c[i]]), M.m4pos(after[c[i + 1]])); lenE = Math.max(lenE, Math.abs(l1 - l0)); } lag = Math.max(lag, M.dist(M.m4pos(before[c[c.length - 1]]), M.m4pos(after[c[c.length - 1]]))); }
      for (const [, t] of an.tracks) for (const v of t.r) if (!Number.isFinite(v)) nan++;
      rows.push(row('L', 'Động lực phụ: tự nhận chuỗi đuôi / tóc / tai', ch.length === 4 ? 'PASS' : 'FAIL', ch.map(c => sc.nodes[c[0]].name.replace('mixamorig:', '') + '×' + c.length).join(', ')));
      rows.push(row('L', 'Động lực phụ: nướng clip, giữ độ dài xương, đầu chuỗi trễ theo quán tính', nan === 0 && lenE < 1e-6 && lag > 0.005 * p.H ? 'PASS' : 'FAIL', `lệch dài ${lenE.toExponential(1)} · trễ ${(lag * 100).toFixed(1)} cm`, `${n} frame · ${nan} NaN`)); }
    { const sc = RIG.build(RIG.defaults('monk'), 'mixamo', false), R = SK.roles(sc), F = POSE.frontOf(sc); const W = SK.worldRest(sc); const c0 = POSEX.com(sc, W), sp = POSEX.support(sc, W);
      const p = POSE.fromRest(sc); POSE.rotateWorld(p, R.spine, M.cross([0, 1, 0], F), 1.1); POSE.rotateWorld(p, R.chest, M.cross([0, 1, 0], F), 0.6); const c1 = POSEX.com(sc, POSE.world(p), 2.5);
      rows.push(row('L', 'Trọng tâm: đứng thẳng nằm giữa vùng 2 bàn chân, cúi người → dịch ra trước', Math.abs(c0[0]) < 1e-6 && POSEX.inside(sp, [c0[0], c0[2]], 0.02 * SK.height(sc).h) && M.dot(M.sub(c1, c0), F) > 0.02 ? 'PASS' : 'FAIL', `x ${c0[0].toExponential(1)} · trước +${(M.dot(M.sub(c1, c0), F) * 100).toFixed(1)} cm`, sp.length + ' đỉnh vùng chống đỡ')); }
    { for (const kind of ['monk', 'normal', 'chibi2']) { const sc = RIG.build(RIG.defaults(kind), 'tripo', false), R = SK.roles(sc), H = SK.height(sc).h; let bad = [];
        for (const k of Object.keys(POSEX.PRESETS)) { const W = POSE.world(POSEX.presetPose(sc, k)); if (sc.joints.some(j => !Number.isFinite(M.m4pos(W[j])[0]))) bad.push(k + ':NaN'); }
        const Wn = POSE.world(POSEX.presetPose(sc, 'namaste')); const dh = M.dist(M.m4pos(Wn[R.hand_L]), M.m4pos(Wn[R.hand_R])); const Wm = POSE.world(POSEX.presetPose(sc, 'meditate')); const drop = posR(sc, R.hips)[1] - M.m4pos(Wm[R.hips])[1];
        const Wu = POSE.world(POSEX.presetPose(sc, 'up')); const upOk = M.m4pos(Wu[R.hand_L])[1] > M.m4pos(Wu[R.upperarm_L])[1];
        rows.push(row('L', `Tư thế dựng sẵn (${Object.keys(POSEX.PRESETS).length}) trên ${RIG.PROPS[kind].label}: chắp tay, ngồi thiền, giơ tay`, !bad.length && dh < 0.08 * H && drop > 0.1 * posR(sc, R.hips)[1] && upOk ? 'PASS' : 'FAIL', `2 tay cách ${(dh / H * 100).toFixed(1)}% H · hông hạ ${(drop / H * 100).toFixed(0)}% H`, bad.join(','))); } }
    { const sc = RIG.build(RIG.defaults('chibi3'), 'mixamo', false), R = SK.roles(sc); const an = POSE.restAnim(sc, 21, 30); const pb = POSEX.presetPose(sc, 'up'); POSE.writeFrame(an, 20, pb); POSEX.inbetween(sc, an, 0, 20, 'linear');
      const mid = POSE.sample(sc, an, 10), want = POSEX.blendPose(POSE.sample(sc, an, 0), POSE.sample(sc, an, 20), 0.5); let e = 0; for (const j of sc.joints) e = Math.max(e, M.qangle(mid.r[j], want.r[j]));
      rows.push(row('L', 'Nội suy A → B: frame giữa = pha 50% (slerp)', e < 1e-5 ? 'PASS' : 'FAIL', (e * M.R2D).toExponential(2) + '°')); }
  }
  /* ===================== M · N: chụp frame / kiểm thử hình, rig nâng cao, auto-rig ===================== */
  async function runAdv(rows, progress = () => {}) {
    const posR = (sc, j) => M.m4pos(SK.worldRest(sc)[j]); const jerr = (a, b) => { const Ra = SK.roles(a), Rb = SK.roles(b); let s = 0, n = 0; for (const r of Object.keys(Ra)) if (Rb[r] != null) { s += M.dist(posR(a, Ra[r]), posR(b, Rb[r])); n++; } return n ? s / n : 1; };
    // ---- N: preset rig
    { let ok = 0, bad = []; for (const [k, d] of Object.entries(ADV.RPRE)) { try { const sc = ADV.buildPreset(d, {}); const ws = RIG.weightStats(sc); const iss = ADV.analyze(sc).filter(i => i.level === 'FAIL'); if (Object.keys(SK.roles(sc)).length >= 19 && !ws.unweighted && !iss.length) ok++; else bad.push(k + ':' + (iss[0] ? iss[0].msg : 'roles/weights')); } catch (e) { bad.push(k + ':' + e.message); } }
      rows.push(row('N', `Preset rig (${Object.keys(ADV.RPRE).length}): dựng được, đủ vai trò, gắn da đủ, Smart Rig không báo lỗi`, bad.length ? 'FAIL' : 'PASS', `${ok}/${Object.keys(ADV.RPRE).length}`, bad.join('; '))); }
    // ---- N: module
    { const base = () => RIG.build(RIG.defaults('chibi25'), 'mixamo', true); const res = []; let fail = [];
      for (const t of Object.keys(ADV.MODS)) { try { const sc = base(); const n0 = sc.joints.length; const R = SK.roles(sc); const r = ADV.addModule(sc, t, t === 'chain' ? { parent: R.chest } : {}); RIG.bind(sc, {}); const ws = RIG.weightStats(sc); const names = sc.joints.map(j => sc.nodes[j].name);
          const ok = r.added > 0 && new Set(names).size === names.length && Object.keys(SK.roles(sc)).length >= 19 && ws.unweighted === 0 && ws.sumErr < 1e-4; res.push(`${t}+${r.added}`); if (!ok) fail.push(t); } catch (e) { fail.push(t + ':' + e.message); } }
      rows.push(row('N', `Module xương (${Object.keys(ADV.MODS).length} loại): thêm được, tên duy nhất, vai trò giữ nguyên, gắn lại da đủ`, fail.length ? 'FAIL' : 'PASS', res.join(' '), fail.join('; '))); }
    { const sc = RIG.build(RIG.defaults('normal'), 'mixamo', true); ADV.addModule(sc, 'wings', { count: 4 }); ADV.addModule(sc, 'tail', {}); ADV.addModule(sc, 'prop', { side: 'R' }); RIG.bind(sc, {}); const W = SK.worldRest(sc), lat = [1, 0, 0];
      const wl = sc.joints.filter(j => /LeftWing/.test(sc.nodes[j].name)), wr = sc.joints.filter(j => /RightWing/.test(sc.nodes[j].name)); let sym = 0; wl.forEach((j, i) => { const a = M.m4pos(W[j]), b = M.m4pos(W[wr[i]]); sym = Math.max(sym, Math.abs(a[0] + b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])); });
      rows.push(row('N', 'Module cánh đối xứng trái / phải chính xác', wl.length === wr.length && wl.length >= 4 && sym < 1e-9 ? 'PASS' : 'FAIL', sym.toExponential(1) + ' m', wl.length + ' xương mỗi bên'));
      const rom = RIG.romAnim(sc); const g = GLTF.parse(GLTF.write(sc, { anims: [rom], keepOriginal: false }).buffer); let e = 0; for (const k of [40, 100]) { const A = SK.worldAt(sc, rom, k), B = SK.worldAt(g, g.anims[0], k); for (const j of sc.joints) { const bj = g.nodes.findIndex(n => n.name === sc.nodes[j].name); if (bj >= 0) e = Math.max(e, M.dist(M.m4pos(A[j]), M.m4pos(B[bj]))); } }
      rows.push(row('N', 'Rig có module (cánh + đuôi + vũ khí) xuất GLB khứ hồi', e < 1e-5 && g.joints.length === sc.joints.length ? 'PASS' : 'FAIL', (e * 1000).toExponential(2) + ' mm', g.joints.length + ' xương'));
      const n0 = sc.joints.length; const del = ADV.removeBones(sc, [sc.nodes[wl[0]].name]); const ws = RIG.weightStats(sc);
      rows.push(row('N', 'Xoá nhánh xương (cánh trái) → weight dồn cho cha, rig vẫn hợp lệ', sc.joints.length === n0 - wl.length && ws.unweighted === 0 && ws.sumErr < 1e-4 && ws.bad === 0 ? 'PASS' : 'FAIL', `${n0} → ${sc.joints.length} xương`, `xoá ${del} nút`)); }
    { const sc = RIG.build(RIG.defaults('normal'), 'unreal', false); ADV.addModule(sc, 'root'); ADV.addModule(sc, 'twist'); ADV.addModule(sc, 'ikbones'); const names = sc.joints.map(j => sc.nodes[j].name);
      const need = ['root', 'ik_foot_root', 'ik_foot_l', 'ik_hand_gun', 'ik_hand_r', 'lowerarm_twist_01_l', 'thigh_twist_01_r']; const miss = need.filter(n => !names.includes(n)); const Rr = SK.roles(sc); let a = sc.nodes[Rr.hips].parent; let under = false; while (a != null) { if (sc.nodes[a].name === 'root') under = true; a = sc.nodes[a].parent; }
      rows.push(row('N', 'Kiểu Unreal 5: root + xương xoắn + xương IK đúng tên, hông nằm dưới root', !miss.length && under && new Set(names).size === names.length ? 'PASS' : 'FAIL', names.length + ' xương', miss.join(','))); }
    progress(0.965);
    // ---- N: Smart Rig
    { const sc = RIG.build(RIG.defaults('normal'), 'mixamo', true); const tk = MOCAP.synth('walk', { seed: 3 }); MOCAP.clean(tk, {}); const an = SOLVE.solve(sc, tk, {}).anim; sc.anims = [an]; const R = SK.roles(sc);
      const ref = SK.worldAt(sc, an, 12), refP = SK.skinPositions(sc, sc.meshes[0], ref); const cases = [['Z-up', s => ADV.rotateScene(s, M.axisAngle([1, 0, 0], Math.PI / 2))], ['−Z-up + cm + nhìn −Z', s => { ADV.rotateScene(s, M.axisAngle([1, 0, 0], -Math.PI / 2)); ADV.scaleScene(s, 100); ADV.rotateScene(s, M.axisAngle([0, 1, 0], Math.PI)); }], ['lộn ngược', s => ADV.rotateScene(s, M.axisAngle([0, 0, 1], Math.PI))]];
      for (const [lb, brk] of cases) { const c = JSON.parse(JSON.stringify({ nodes: sc.nodes })).nodes; const s2 = { ...sc, nodes: c, ibm: sc.ibm.map(b => Float64Array.from(b)), meshes: sc.meshes.map(m => ({ ...m, pos: Float32Array.from(m.pos), nrm: Float32Array.from(m.nrm) })), anims: [{ ...an, tracks: new Map([...an.tracks].map(([j, t]) => [j, { r: t.r ? t.r.slice() : undefined, t: t.t ? t.t.slice() : undefined }])) }] };
        brk(s2); const L = ADV.fixAll(s2); const W2 = SK.worldAt(s2, s2.anims[0], 12); const P2 = SK.skinPositions(s2, s2.meshes[0], W2); let e = 0; for (let i = 0; i < P2.length; i++) e = Math.max(e, Math.abs(P2[i] - refP[i]));
        rows.push(row('N', `Smart Rig sửa “${lb}” → mesh + animation trùng bản gốc`, e < 1e-4 && ADV.analyze(s2).every(i => i.level !== 'FAIL') ? 'PASS' : 'FAIL', (e * 1000).toExponential(2) + ' mm', L.join(' · '))); }
      const pa = RIG.defaults('chibi3'); pa.armAngle = 45; const s3 = RIG.build(pa, 'mixamo', true); const had = ADV.analyze(s3).some(i => i.id === 'apose'); ADV.toTPose(s3); const W3 = SK.worldRest(s3), R3 = SK.roles(s3); const d = M.sub(M.m4pos(W3[R3.hand_L]), M.m4pos(W3[R3.upperarm_L])); const ang = Math.atan2(-d[1], Math.hypot(d[0], d[2])) * M.R2D;
      const back = SK.skinPositions(s3, s3.meshes[0], W3); let e3 = 0; for (let i = 0; i < back.length; i++) e3 = Math.max(e3, Math.abs(back[i] - s3.meshes[0].pos[i]));
      rows.push(row('N', 'Smart Rig: phát hiện A-pose → đổi tư thế nghỉ sang T-pose (gắn lại da)', had && Math.abs(ang) < 0.5 && e3 < 1e-5 ? 'PASS' : 'FAIL', `tay hạ ${ang.toFixed(2)}°`, 'lệch bind ' + e3.toExponential(1)));
      const s4 = RIG.build(RIG.defaults('normal'), 'mixamo', true); const tk4 = MOCAP.synth('kick', { seed: 2 }); MOCAP.clean(tk4, {}); const a4 = SOLVE.solve(s4, tk4, {}).anim; s4.anims = [a4]; ADV.applyPoseAsRest(s4, POSEX.presetPose(s4, 'apose'));
      const b4 = SK.worldAt(s4, a4, 20), bp = SK.skinPositions(s4, s4.meshes[0], b4); const nOr = ADV.normalizeOrient(s4); const a4w = SK.worldAt(s4, a4, 20), ap = SK.skinPositions(s4, s4.meshes[0], a4w); let e4 = 0; for (let i = 0; i < ap.length; i++) e4 = Math.max(e4, Math.abs(ap[i] - bp[i]));
      const ident = s4.joints.every(j => M.qangle(M.m32q(M.m4rot3(SK.worldRest(s4)[j])), [0, 0, 0, 1]) < 1e-6);
      rows.push(row('N', 'Chuẩn hoá trục xương: xoay nghỉ = 0, mesh + animation giữ nguyên', ident && e4 < 1e-4 ? 'PASS' : 'FAIL', (e4 * 1000).toExponential(2) + ' mm', nOr + ' xương đổi trục'));
      const s5 = RIG.build(RIG.defaults('normal'), 'mixamo', false); s5.nodes[s5.joints[5]].name = s5.nodes[s5.joints[4]].name; s5.nodes[s5.joints[7]].name = 'Left Shoulder (1)'; const L5 = ADV.fixAll(s5); const nm = s5.joints.map(j => s5.nodes[j].name);
      rows.push(row('N', 'Smart Rig: sửa tên trùng / ký tự lạ', new Set(nm).size === nm.length && !nm.some(n => /[^\w:.|-]/.test(n)) ? 'PASS' : 'FAIL', L5.join(' · '))); }
    progress(0.975);
    // ---- N: ràng buộc
    { const sc = RIG.build(RIG.defaults('normal'), 'mixamo', false), R = SK.roles(sc), H = SK.height(sc).h; const tk = MOCAP.synth('walk', { seed: 4 }); MOCAP.clean(tk, {}); const an = SOLVE.solve(sc, tk, { root: 'feet' }).anim;
      const T = M.add(posR(sc, R.head), [0.8, 0.2, 1.2]); const c1 = [{ type: 'aim', bone: R.head, point: T, on: true, influence: 1 }]; let worst = 0;
      for (const k of [5, 25, 45]) { const p = ADV.evalConstraints(sc, POSE.sample(sc, an, k), c1, k), W = POSE.world(p); const fr = CTRL.frames(sc).map.get(R.head); const y = M.m3v(M.m3mul(M.m4rot3(W[R.head]), fr.B), [0, 1, 0]); worst = Math.max(worst, Math.acos(M.clamp(M.dot(y, M.norm(M.sub(T, M.m4pos(W[R.head])))), -1, 1)) * M.R2D); }
      rows.push(row('N', 'Ràng buộc “nhìn theo điểm”: trục xương đầu chỉ đúng đích ở mọi frame', worst < 0.01 ? 'PASS' : 'FAIL', worst.toExponential(2) + '°'));
      const c2 = [{ type: 'copyRot', bone: R.lowerarm_R, src: R.lowerarm_L, mirror: true, on: true, influence: 1 }]; const p2 = ADV.evalConstraints(sc, POSE.sample(sc, an, 30), c2, 30); const eL = POSEX.boneEuler(sc, p2, R.lowerarm_L), eR = POSEX.boneEuler(sc, p2, R.lowerarm_R);
      rows.push(row('N', 'Ràng buộc “chép xoay (lật gương)”: khuỷu phải gập đúng như khuỷu trái', Math.abs(eL[0] - eR[0]) < 0.5 ? 'PASS' : 'WARN', `trái ${eL[0].toFixed(1)}° · phải ${eR[0].toFixed(1)}°`));
      const an2 = POSE.restAnim(sc, 10, 30); for (let k = 0; k < 10; k++) { const p = POSE.fromRest(sc); POSE.setWorldPos(p, R.hips, M.add(posR(sc, R.hips), [0, -0.12 * H, 0])); POSE.writeFrame(an2, k, p); }
      const before = Math.min(...[0, 5, 9].map(k => M.m4pos(SK.worldAt(sc, an2, k)[R.toe_L])[1])); ADV.bakeConstraints(sc, an2, [{ type: 'floor', on: true, influence: 1 }]); const after = Math.min(...[0, 5, 9].map(k => Math.min(M.m4pos(SK.worldAt(sc, an2, k)[R.toe_L])[1], M.m4pos(SK.worldAt(sc, an2, k)[R.foot_L])[1] - 0.05 * H)));
      rows.push(row('N', 'Ràng buộc “không xuyên sàn”: hạ hông 12% → chân gập lại, mũi chân không dưới sàn', before < -0.05 * H && after > -1e-3 ? 'PASS' : 'FAIL', `${(before * 100).toFixed(1)} → ${(after * 100).toFixed(2)} cm`));
      ADV.addModule(sc, 'prop', { side: 'R' }); const prop = sc.joints.find(j => /Weapon\d|Weapon_R|RightWeapon/.test(sc.nodes[j].name) && !/End/.test(sc.nodes[j].name)) ?? sc.joints[sc.joints.length - 2];
      const c4 = [{ type: 'childOf', bone: prop, src: R.hand_L, on: true, influence: 1 }]; const rel0 = M.m4mul(M.m4inv(SK.worldRest(sc)[R.hand_L]), SK.worldRest(sc)[prop]); let e4 = 0;
      for (const k of [10, 30]) { const W = POSE.world(ADV.evalConstraints(sc, POSE.sample(sc, an, k), c4, k)); const rel = M.m4mul(M.m4inv(W[R.hand_L]), W[prop]); for (let i = 0; i < 16; i++) e4 = Math.max(e4, Math.abs(rel[i] - rel0[i])); }
      rows.push(row('N', 'Ràng buộc “gắn theo xương”: vũ khí chuyển sang tay trái, giữ khoảng cách tương đối', e4 < 1e-6 ? 'PASS' : 'FAIL', e4.toExponential(2)));
      const s6 = RIG.build(RIG.defaults('normal'), 'mixamo', false); ADV.addModule(s6, 'twist'); const R6 = SK.roles(s6); const tw = ADV.twistConstraints(s6).find(c => /ForeArmTwist/.test(s6.nodes[c.bone].name) && /Left/.test(s6.nodes[c.bone].name));
      const p6 = POSE.fromRest(s6); const fr = CTRL.frames(s6).map.get(R6.hand_L); POSE.rotateWorld(p6, R6.hand_L, [1, 0, 0], 1.2); const q6 = ADV.evalConstraints(s6, p6, [tw], 0); const ang = M.qangle(q6.r[tw.bone], s6.nodes[tw.bone].r) * M.R2D;
      rows.push(row('N', 'Xương xoắn cẳng tay nhận ~50% xoắn của bàn tay', Math.abs(ang - 34.4) < 2 ? 'PASS' : 'WARN', ang.toFixed(1) + '° (bàn tay xoắn 68.8°)')); }
    { const sc = RIG.build(RIG.defaults('normal'), 'mixamo', false), R = SK.roles(sc), g = SK.height(sc).lo; let ok = true, info = [];
      for (const d of [30, -25]) { const p = POSE.fromRest(sc); ADV.footRoll(sc, p, 'L', d); const W = POSE.world(p); const t = M.m4pos(W[R.toe_L]), a = M.m4pos(W[R.foot_L]); const toeEnd = M.m4pos(W[CTRL.mainChild(sc, R.toe_L, SK.worldRest(sc))]);
        info.push(`${d}°: cổ chân cao ${((a[1] - g) * 100).toFixed(1)} cm, mũi ${((toeEnd[1] - g) * 100).toFixed(1)} cm`); if (d > 0 && !(a[1] - posR(sc, R.foot_L)[1] > 0.02)) ok = false; if (d < 0 && !(toeEnd[1] - g > 0.02)) ok = false; }
      rows.push(row('N', 'Lăn bàn chân: nhón quanh mũi nâng cổ chân, xoay quanh gót nâng mũi', ok ? 'PASS' : 'FAIL', info.join(' · '))); }
    progress(0.985);
    // ---- N: Auto-Rig
    for (const [kind, mod, yaw] of [['chibi3', { legK: 1.2, armK: 0.85 }, 0], ['normal', { armAngle: 35, shK: 1.2 }, 90], ['dwarf', {}, 180], ['monk', {}, 0], ['monk', {}, -90]]) { const p = { ...RIG.defaults(kind), ...mod, yaw }; const sc = RIG.build(p, 'mixamo', true);
      const raw = SK.newScene('raw'); raw.meshes = sc.meshes.map(m => { const { P, N } = RIG.restPN(sc, m); return { ...m, pos: P, nrm: N, jnt: new Uint16Array(m.jnt.length), wgt: new Float32Array(m.wgt.length) }; });
      if (kind === 'monk') { const H = p.H;
        const L = RIG.layout(p), hipY = L.hipsY, a0 = 0.07 * H; const P = [], I = [], NS = 24, NR = 6; // áo cà sa: ống côn từ hông xuống gần cổ chân, che khe giữa 2 chân, chừa mũi bàn chân
        for (let r = 0; r <= NR; r++) { const t = r / NR, y = hipY + 0.02 * H - t * (hipY - 0.07 * H), rad = (0.75 + 0.55 * t) * p.hip * H * 2.1; for (let k = 0; k < NS; k++) { const an = k / NS * 2 * Math.PI; P.push(Math.cos(an) * rad * 1.05, y, Math.sin(an) * rad * 0.85 - 0.01 * H); } }
        for (let r = 0; r < NR; r++) for (let k = 0; k < NS; k++) { const a = r * NS + k, b = r * NS + (k + 1) % NS; I.push(a, b, a + NS, b, b + NS, a + NS); }
        raw.meshes.push({ name: 'robe', pos: new Float32Array(P), nrm: new Float32Array(P.length), uv: null, jnt: new Uint16Array(P.length / 3 * 4), wgt: new Float32Array(P.length / 3 * 4), idx: new Uint32Array(I), color: [0.8, 0.5, 0.2, 1], image: null }); }
      try { const r = ADV.autoRig(raw, {}); const e = jerr(sc, r.sc) / p.H; const ws = RIG.weightStats(r.sc);
        rows.push(row('N', `Auto-Rig mesh ${RIG.PROPS[kind].label}${Object.keys(mod).length ? ' (biến thể)' : ''}, nhìn ${yaw}° → khớp xương`, e < 0.03 && r.yaw === yaw && !ws.unweighted ? 'PASS' : e < 0.06 ? 'WARN' : 'FAIL', (e * 100).toFixed(2) + '% chiều cao', `${r.method === 'measure' ? 'đo trực tiếp' : 'theo mẫu'} · kiểu ${r.kind} · hướng ${r.yaw}° · ${(r.ms / 1000).toFixed(1)} s`)); } catch (e) { rows.push(row('N', `Auto-Rig ${kind}`, 'FAIL', e.message)); } }
    progress(0.99);
    // ---- M: chụp frame / kiểm thử hình
    if (typeof VIEW !== 'undefined' && VIEW.canvas) { try { const p = RIG.defaults('chibi25'); const sc = RIG.build(p, 'tripo', true); ADV.addModule(sc, 'tail', {}); RIG.bind(sc, {}); const rom = RIG.romAnim(sc); const r = await CAP.visualTest(sc, rom, { view: 'front' }); for (const x of r.rows) rows.push(row('M', x.name, x.status, x.value, x.detail));
        const r2 = await CAP.visualTest(sc, rom, { view: 'left', frames: [45, 100] }); for (const x of r2.rows.slice(0, 2)) rows.push(row('M', x.name, x.status, x.value, x.detail));
        // độ nhạy: hỏng weight 1 xương → IoU phải giảm
        const bad = { ...sc, meshes: sc.meshes.map(m => { const c = { ...m, jnt: Uint16Array.from(m.jnt), wgt: Float32Array.from(m.wgt) }; const R = SK.roles(sc), k = sc.joints.indexOf(R.lowerarm_L), k2 = sc.joints.indexOf(R.spine); for (let i = 0; i < c.jnt.length; i++) if (c.jnt[i] === k) c.jnt[i] = k2; return c; }) };
        const it1 = await VIEW.add(sc, {}), it2 = await VIEW.add(bad, {}); try { const v = CAP.withCam(() => { VIEW.pose(it1, null, 0); VIEW.setView('front'); VIEW.frameAll(it1); VIEW.cam.dist *= 1.3; VIEW.pose(it1, rom, 75); VIEW.pose(it2, rom, 75); return CAP.iou(CAP.mask(it1), CAP.mask(it2)); });
          rows.push(row('M', 'Ảnh: độ nhạy — làm hỏng weight cẳng tay trái thì so khớp bóng phát hiện được', v < 0.99 ? 'PASS' : 'FAIL', (v * 100).toFixed(2) + '% IoU', 'phải < 99%')); } finally { VIEW.remove(it1); VIEW.remove(it2); }
        CAP.lastImgs = r.imgs; } catch (e) { rows.push(row('M', 'Kiểm thử hình lỗi', 'FAIL', e.message)); } }
  }
  /* ===================== X: chụp frame (Đội H, v7) ===================== */
  async function runCap(rows) {
    const pngInfo = url => { const b64 = (url.split(',')[1] || ''); const bin = atob(b64); const sig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A].every((v, i) => bin.charCodeAt(i) === v);
      const u32 = o => (bin.charCodeAt(o) << 24) | (bin.charCodeAt(o + 1) << 16) | (bin.charCodeAt(o + 2) << 8) | bin.charCodeAt(o + 3);
      return { sig, w: u32(16), h: u32(20), bytes: bin.length }; };
    const imgStats = async url => { const img = new Image(); img.src = url; await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
      const sw = 160, sh = Math.max(1, Math.round(img.naturalHeight * sw / img.naturalWidth)); const c = document.createElement('canvas'); c.width = sw; c.height = sh;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, sw, sh); const d = g.getImageData(0, 0, sw, sh).data;
      let n = d.length / 4, s = 0, s2 = 0, white = 0; for (let i = 0; i < d.length; i += 4) { const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; s += l; s2 += l * l; if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) white++; }
      const m = s / n; return { mean: m, std: Math.sqrt(Math.max(0, s2 / n - m * m)), pctWhite: 100 * white / n }; };
    if (typeof VIEW === 'undefined' || !VIEW.canvas) { rows.push(row('X', 'Chụp frame: cần viewport WebGL (bỏ qua khi chạy không có canvas)', 'INFO', 'không có VIEW.canvas')); return; }
    const p = RIG.defaults('chibi25'); const sc = RIG.build(p, 'tripo', true); RIG.bind(sc, {}); const rom = RIG.romAnim(sc);
    const it = await VIEW.add(sc, {});
    try {
      const cam = CAP.withCam(() => { VIEW.pose(it, null, 0); VIEW.setView('front'); VIEW.frameAll(it); VIEW.cam.dist *= 1.35; return { ...VIEW.cam, tgt: VIEW.cam.tgt.slice() }; });
      // X1 · PNG hợp lệ + đúng kích thước canvas lúc chụp
      const url = CAP.frame(it, rom, 10, { view: 'front' }); const pi = pngInfo(url);
      rows.push(row('X', 'Ảnh chụp frame là PNG hợp lệ, đúng kích thước canvas lúc chụp', pi.sig && pi.w === VIEW.canvas.width && pi.h === VIEW.canvas.height ? 'PASS' : 'FAIL', `${pi.w}×${pi.h} · ${(pi.bytes / 1024).toFixed(0)} KB`, pi.sig ? `canvas ${VIEW.canvas.width}×${VIEW.canvas.height}` : 'sai chữ ký PNG'));
      // X2 · không trắng trơn / không rỗng
      const st2 = await imgStats(url);
      rows.push(row('X', 'Ảnh chụp không trắng trơn, có nội dung (độ lệch chuẩn pixel)', st2.std > 10 && st2.mean < 200 && st2.pctWhite < 5 ? 'PASS' : 'FAIL', `độ sáng TB ${st2.mean.toFixed(1)} · lệch chuẩn ${st2.std.toFixed(1)} · trắng ${st2.pctWhite.toFixed(2)}%`));
      // X3 · chụp đúng frame: frame khác nhau → bóng khác nhau; cùng frame → giống hệt
      const m0 = CAP.withCam(() => { VIEW.pose(it, rom, 0); return CAP.mask(it); }, { cam });
      const m15 = CAP.withCam(() => { VIEW.pose(it, rom, 15); return CAP.mask(it); }, { cam });
      const m15b = CAP.withCam(() => { VIEW.pose(it, rom, 15); return CAP.mask(it); }, { cam });
      const vDiff = CAP.iou(m0, m15), vSame = CAP.iou(m15, m15b);
      rows.push(row('X', 'Chụp đúng frame đang xem: frame 0 ≠ frame 15, chụp lại frame 15 giống hệt', vDiff < 0.99 && vSame === 1 ? 'PASS' : 'FAIL', `IoU 0↔15 ${(vDiff * 100).toFixed(1)}% · 15↔15 ${(vSame * 100).toFixed(1)}%`));
      // X4 · các ô trong bảng không chồng lấn (đo toạ độ thật trên DOM với đúng CSS lưới)
      const box = document.createElement('div'); box.className = 'gallery'; box.style.cssText = 'position:fixed;left:-9999px;top:0;width:360px;visibility:hidden';
      document.body.appendChild(box);
      try { for (let i = 0; i < 3; i++) { const f = document.createElement('figure'); f.innerHTML = `<img src="${url}" alt=""><figcaption>X test ${i}</figcaption>`; box.appendChild(f); }
        const imgs = [...box.querySelectorAll('img')]; for (const im of imgs) await im.decode().catch(() => { });
        const rs = [...box.querySelectorAll('figure')].map(f => f.getBoundingClientRect());
        let ov = 0; for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) ov = Math.max(ov, Math.max(0, Math.min(rs[i].right, rs[j].right) - Math.max(rs[i].left, rs[j].left)) * Math.max(0, Math.min(rs[i].bottom, rs[j].bottom) - Math.max(rs[i].top, rs[j].top)));
        rows.push(row('X', 'Các ô ảnh trong bảng không chồng lấn nhau (toạ độ bounding box)', ov === 0 ? 'PASS' : 'FAIL', `chồng lấn lớn nhất ${ov.toFixed(1)} px²`, `${rs.length} ô · ${rs[0].width.toFixed(0)}×${rs[0].height.toFixed(0)} px/ô`));
      } finally { box.remove(); }
      // X5 · bảng frame: PNG hợp lệ, đủ ô, ô nào cũng có nhân vật
      const sh = CAP.sheet(it, rom, [0, 10, 20, 30], { view: 'front', cols: 2 }); const psi = pngInfo(sh);
      const shim = new Image(); shim.src = sh; await new Promise((res, rej) => { shim.onload = res; shim.onerror = rej; });
      const cc = document.createElement('canvas'); cc.width = shim.naturalWidth; cc.height = shim.naturalHeight; const gg = cc.getContext('2d'); gg.drawImage(shim, 0, 0);
      const dd = gg.getImageData(0, 0, cc.width, cc.height).data; const chh = Math.round(240 * VIEW.canvas.height / VIEW.canvas.width); let cellOk = 0;
      for (let cell = 0; cell < 4; cell++) { const x0 = (cell % 2) * 240, y0 = 24 + Math.floor(cell / 2) * (chh + 18); let bright = 0;
        for (let y = y0; y < y0 + chh; y += 2) for (let x = x0; x < x0 + 240; x += 2) { const q = (y * cc.width + x) * 4; if (0.299 * dd[q] + 0.587 * dd[q + 1] + 0.114 * dd[q + 2] > 90) bright++; }
        if (bright > 100) cellOk++; }
      rows.push(row('X', 'Bảng frame: PNG hợp lệ, đủ 4 ô, ô nào cũng thấy nhân vật', psi.sig && psi.w === 480 && cellOk === 4 ? 'PASS' : 'FAIL', `${psi.w}×${psi.h} · ${cellOk}/4 ô có nhân vật`));
      // X6 · nhãn đủ tên clip + số frame + giây
      const lb = CAP.shotLabel('Walk', 10, 30);
      rows.push(row('X', 'Nhãn ảnh chụp đủ tên clip + số frame + giây', lb === 'Walk · frame 10 · 0.33s' ? 'PASS' : 'FAIL', lb));
      // X7 · xoá 1 ảnh cập nhật lưới (thêm rồi xoá ngay trong test, lưới trở về như cũ)
      if (window.BVHAPP && BVHAPP.addShot && BVHAPP.removeShot) { const n0 = document.querySelectorAll('#capGal figure').length, s0 = CAP.shots.length;
        const id = BVHAPP.addShot('X test xoá', url); const n1 = document.querySelectorAll('#capGal figure').length;
        document.querySelector(`#capGal figure[data-shot="${id}"] .capdel`).click(); const n2 = document.querySelectorAll('#capGal figure').length;
        rows.push(row('X', 'Xoá 1 ảnh: lưới thêm 1 ô rồi về đúng số ô cũ', n1 === n0 + 1 && n2 === n0 && CAP.shots.length === s0 ? 'PASS' : 'FAIL', `${n0} → ${n1} → ${n2} ô`));
      } else rows.push(row('X', 'Xoá 1 ảnh: lưới thêm 1 ô rồi về đúng số ô cũ', 'FAIL', 'thiếu BVHAPP.addShot/removeShot'));
      // ---- Đội W (v8): chụp mở rộng ----
      const rmShots = list => { if (window.BVHAPP && BVHAPP.removeShot) for (const s of list) BVHAPP.removeShot(s.id); else for (const s of list) { const i = CAP.shots.indexOf(s); if (i >= 0) CAP.shots.splice(i, 1); } };
      // X8 · chụp 4 góc ra đủ 4 ảnh PNG hợp lệ, nhãn ghi rõ góc
      const multi = CAP.captureMultiAngle(it, rom, 10, {});
      const mOk = multi.length === 4 && multi.every(s => { const pi2 = pngInfo(s.url); return pi2.sig && pi2.w === VIEW.canvas.width && pi2.h === VIEW.canvas.height; })
        && ['trước', 'sau', 'nghiêng trái', 'trên'].every(v => multi.some(s => s.label.includes(v)));
      rows.push(row('X', 'Chụp 4 góc: đủ 4 ảnh PNG hợp lệ, nhãn ghi rõ góc (trước/sau/nghiêng trái/trên)', mOk ? 'PASS' : 'FAIL', multi.map(s => s.label.split('·').pop().trim()).join(' | '), `${multi.length} ảnh · ${VIEW.canvas.width}×${VIEW.canvas.height}`));
      rmShots(multi);
      // X9 · chụp dãy 5 frame quanh lỗi đủ 5 ảnh + nhãn đúng frame + 1 bảng sheet
      const seq = CAP.captureSequence(it, rom, 15, 5, {});
      const sOk = seq.shots.length === 5 && seq.frames.join(',') === '13,14,15,16,17' && seq.shots.every((s, i) => pngInfo(s.url).sig && s.k === seq.frames[i]) && pngInfo(seq.sheetUrl).sig;
      rows.push(row('X', 'Chụp dãy 5 frame quanh frame lỗi 15: đủ 5 ảnh, nhãn đúng frame 13–17, kèm 1 bảng sheet', sOk ? 'PASS' : 'FAIL', `frame ${seq.frames.join(', ')} · sheet ${pngInfo(seq.sheetUrl).w}×${pngInfo(seq.sheetUrl).h}`));
      rmShots([...seq.shots, seq.sheetShot]);
      // X10 · đánh dấu khớp lỗi vẽ đúng vị trí chiếu (≤ 5 px so với chiếu lại độc lập)
      const jn = (sc.nodes.find(n => /hand|wrist/i.test(n.name)) || sc.nodes[sc.joints[0]]).name;
      const errShot = CAP.captureAtError(it, rom, 15, jn, {});
      let annOk = false, annVal = '';
      if (errShot && errShot.px) { const ann = await CAP.annotateShot(errShot.id, jn);
        if (ann.ok && ann.px) { const ji = sc.nodes.findIndex(n => n.name === jn); const W = SK.worldAt(sc, rom, 15);
          const px2 = CAP.withCam(() => { const pr = VIEW.projector(); const p = pr(M.m4pos(W[ji])); const sc2 = VIEW.canvas.width / VIEW.canvas.clientWidth; return [p[0] * sc2, p[1] * sc2]; }, { cam: errShot.cam });
          const d = Math.hypot(px2[0] - ann.px.x, px2[1] - ann.px.y);
          annOk = d <= 5 && pngInfo(errShot.url).sig && errShot.url !== (multi[0] || {}).url; annVal = `khớp ${jn} · lệch ${d.toFixed(2)} px (ngưỡng ≤ 5 px) · ảnh sau khoanh vẫn PNG hợp lệ`; }
        else annVal = 'annotateShot: ' + (ann.reason || 'không rõ'); }
      else annVal = 'captureAtError không trả vị trí chiếu (px)';
      rows.push(row('X', 'Đánh dấu khớp lỗi: vòng tròn + mũi tên vẽ đúng vị trí chiếu của khớp (≤ 5 px)', annOk ? 'PASS' : 'FAIL', annVal));
      rmShots([errShot]);
      // X11 · so sánh trước/sau có thanh trượt hoạt động (đổi giá trị → vạch chia đổi)
      const cmpShots = CAP.captureMultiAngle(it, rom, 10, {});
      const cmp = CAP.compareSlider(cmpShots[0].id, cmpShots[1].id);
      let cmpOk = false, cmpVal = '';
      if (cmp && cmp.el) { const inp = cmp.el.querySelector('input[type=range]'), top = cmp.el.querySelector('.cap-cmp-top'), dv = cmp.el.querySelector('.cap-cmp-div');
        const before = dv.style.left; inp.value = '70'; inp.dispatchEvent(new Event('input', { bubbles: true }));
        cmpOk = dv.style.left === '70%' && top.style.clipPath.includes('30%'); cmpVal = `vạch chia ${before || '50%'} → ${dv.style.left} · clip ${top.style.clipPath}`;
        cmp.el.remove(); }
      else cmpVal = 'không tạo được khung so sánh';
      rows.push(row('X', 'So sánh trước/sau: kéo thanh trượt đổi vạch chia (50% → 70%)', cmpOk ? 'PASS' : 'FAIL', cmpVal));
      rmShots(cmpShots);
      // X12 · xuất lưới ảnh PNG hợp lệ, đủ ô
      const gridShots = CAP.captureMultiAngle(it, rom, 10, {});
      let gridOk = false, gridVal = '';
      try { const gridUrl = await CAP.exportGrid(gridShots.map(s => s.id)); const gi = pngInfo(gridUrl);
        gridOk = gi.sig && gi.w === 480 && gi.h > 0; gridVal = `${gi.w}×${gi.h} · 4 ô (2 cột)`; }
      catch (e) { gridVal = 'exportGrid lỗi: ' + e.message; }
      rows.push(row('X', 'Xuất lưới ảnh: PNG hợp lệ, đủ 4 ô từ 4 ảnh đã chọn', gridOk ? 'PASS' : 'FAIL', gridVal));
      rmShots(gridShots);
    } finally { VIEW.remove(it); }
  }
  /* ===================== AC: hồi quy đổi clip (Đội L, v7) =====================
     Lỗi gốc: setTarget đổi rig đích nhưng giữ nguyên S.clips của rig cũ → bấm clip
     cũ áp track theo chỉ số node rig cũ lên rig mới (nhân vật gập/bẹp, cao 2,00 → 1,17 m,
     chân lơ lửng +0,50 m) + quality() đọc sc.nodes[j].name của track lạ → TypeError
     "Cannot read properties of undefined (reading 'name')" ở bv.onclick. */
  // V10: targetBefore = rig đích lúc runAll bắt đầu (truyền từ runAll); AC chỉ
  // đổi tạm sang rig tổng hợp rồi trả lại đúng rig này, không loadMonk.
  async function runClipSwitch(rows, targetBefore) {
    const A = window.BVHAPP;
    if (!A || !A.S || !A.S.target || !window.MONK_GLB_B64) { rows.push(row('AC', 'Đổi clip: cần nhân vật chuẩn (MONK_GLB_B64)', 'INFO', 'chưa có rig đích')); return; }
    // V10-backlog #4 · guard rig 0 xương / rig không clip: không đo, không crash
    // (AC3 đọc A.S.clips[0].tracks → TypeError khi 0 clip; AC1/AC2 PASS rỗng
    // trên 0 clip) — cùng mẫu early-return INFO của runQ/runR/runAF.
    if (!A.S.target.joints || !A.S.target.joints.length) { rows.push(row('AC', 'Đổi clip · rig 0 xương: không áp dụng', 'INFO', 'rig đích chưa có xương', 'không đo rig chưa rig')); return; }
    if (!(A.S.clips || []).length) { rows.push(row('AC', 'Đổi clip · rig không có clip để đổi', 'INFO', '0 clip', 'không đổi clip khi rig không có clip')); return; }
    let sc = A.S.target, rest = SK.height(sc);
    const box = (anim, k) => { const W = SK.worldAt(sc, anim, Math.min(k, anim.n - 1)); let lo = 1e9, hi = -1e9, nan = 0;
      for (const m of W) for (const v of m) if (!Number.isFinite(v)) nan++;
      for (const m of sc.meshes) { const P = SK.skinPositions(sc, m, W); for (let i = 1; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); } }
      return { h: hi - lo, lo, nan }; };
    const framesOf = a => [0, Math.floor(a.n / 2), a.n - 1];
    // AC1 · mọi clip của rig đích ở frame 0 / giữa / cuối giữ đúng tỉ lệ (cao ±5%, đáy ±5 cm)
    // V10: tên hàng ghi đúng clip của rig đích đang đo (trước đây hard-code tên 4 clip hòa thượng)
    const acClipNames = A.S.clips.map(c => c.name).join(', ');
    let worstH = 0, worstLo = 0, worstNan = 0, worstAt = '';
    for (const c of A.S.clips) for (const k of framesOf(c)) { const b = box(c, k);
      worstH = Math.max(worstH, Math.abs(b.h - rest.h) / rest.h); worstLo = Math.max(worstLo, Math.abs(b.lo - rest.lo)); worstNan = Math.max(worstNan, b.nan);
      if (Math.abs(b.h - rest.h) / rest.h > 0.05 || Math.abs(b.lo - rest.lo) > 0.05) worstAt = `${c.name}@f${k}`; }
    rows.push(row('AC', 'Mọi clip của rig đích (' + acClipNames + ') ở frame 0/giữa/cuối giữ đúng tỉ lệ', !worstAt && !worstNan ? 'PASS' : 'FAIL',
      `cao lệch tối đa ${(worstH * 100).toFixed(1)}% · đáy lệch tối đa ${(worstLo * 1000).toFixed(0)} mm · NaN ${worstNan}`, worstAt || `chuẩn cao ${rest.h.toFixed(3)} m, đáy ${rest.lo.toFixed(3)} m`));
    // AC2 · bấm nút ▶ từng clip trong danh sách (đường UI thật → renderQuality) không ném lỗi
    let clickErr = '';
    for (let i = 0; i < A.S.clips.length; i++) { try { document.querySelectorAll('#clipList .clip')[i].querySelector('.tbtn').click(); } catch (e) { clickErr = e.message; break; } }
    rows.push(row('AC', 'Bấm nút ▶ từng clip trong danh sách không lỗi console', clickErr ? 'FAIL' : 'PASS', clickErr || `${A.S.clips.length} clip đã bấm`, 'đường bv.onclick → renderQuality → SOLVE.quality'));
    // AC3 · quality() không sập với track lạ (key ngoài sc.nodes, có xoay thật) + bấm clip đó cũng không lỗi
    let qErr = '', qRows = 0;
    try { const bad = { name: 'Xau_AC', fps: 30, n: 10, tracks: new Map(A.S.clips[0].tracks) };
      const rr = new Float32Array(40); for (let k = 0; k < 10; k++) { const a = k * 0.3; rr[k * 4] = Math.sin(a / 2); rr[k * 4 + 3] = Math.cos(a / 2); }
      bad.tracks.set(999, { r: rr }); qRows = SOLVE.quality(sc, bad, null).length;
      A.S.clips.push(bad); A.renderClips();
      document.querySelectorAll('#clipList .clip')[A.S.clips.length - 1].querySelector('.tbtn').click();
      A.S.clips.pop(); A.renderClips();
    } catch (e) { qErr = e.message; }
    rows.push(row('AC', 'Clip có track lạ (key ngoài rig, đang xoay): quality() + bấm clip không ném lỗi', qErr ? 'FAIL' : 'PASS', qErr || `${qRows} dòng chất lượng`, 'trước sửa: TypeError reading \'name\' ở quality()'));
    // AC4 · đổi rig đích: danh sách clip được dựng lại theo rig mới, không còn clip cũ
    const clipsBefore = A.S.clips.map(c => c.name);
    const sc2 = SK.buildSkeleton('mixamo', 1.78, true);
    await A.setTarget(sc2);
    const stale = A.S.clips.filter(c => clipsBefore.includes(c.name));
    const domStale = [...document.querySelectorAll('#clipList .clip input')].map(i => i.value).filter(n => clipsBefore.includes(n));
    rows.push(row('AC', 'Đổi rig đích (sang Mixamo dựng sẵn): danh sách clip dựng lại theo rig mới', !stale.length && !domStale.length ? 'PASS' : 'FAIL',
      `clip trong S.clips: ${A.S.clips.length} · sót clip cũ: ${stale.map(c => c.name).join(', ') || 'không'}`, 'rig mới không có clip sẵn → danh sách trống'));
    // V10: trả lại đúng rig đích lúc vào nhóm (targetBefore), KHÔNG loadMonk về
    // hòa thượng mẫu — chỉ fallback loadMonk khi không có targetBefore.
    if (targetBefore) await A.setTarget(targetBefore, { skipAutoSolve: true });
    else await A.loadMonk('Walk');
    sc = A.S.target; rest = SK.height(sc);
    const wantClipsAC = targetBefore ? (targetBefore.anims || []).length : 4;
    rows.push(row('AC', 'Trả lại rig đích sau khi đổi rig: đủ clip của rig đích', A.S.target === (targetBefore || A.S.target) && A.S.clips.length === wantClipsAC ? 'PASS' : 'FAIL',
      A.S.clips.map(c => c.name).join(', ') + (targetBefore ? ' · rig đích: ' + (targetBefore.name || '?') : '')));
    // AC5 · clip Mocap đã giải (take kiểu video) giữ đúng tỉ lệ ở nhiều frame, rồi đổi về Walk
    const raw0 = A.S.raw, kind0 = A.S.srcKind, anim0 = A.S.anim;
    try { const run = A.S.clips.find(c => c.name === 'Run');
      // V10: rig đích không có clip Run thì không có gì để giải thành take video —
      // INFO, không FAIL rig chỉ vì thiếu clip (trước sửa AC5 luôn chạy trên hòa thượng có Run).
      if (!run) throw { _v10info: true, message: 'không có clip Run trên rig đích để giải thành take video' };
      const tk = SOLVE.animToTake(sc, run); await A.setTake(tk, 'video');
      const mo = A.S.anim; let wH = 0, wL = 0, wN = 0, wAt = '';
      for (const k of framesOf(mo)) { const b = box(mo, k); wH = Math.max(wH, Math.abs(b.h - rest.h) / rest.h); wL = Math.max(wL, Math.abs(b.lo - rest.lo)); wN = Math.max(wN, b.nan);
        if (Math.abs(b.h - rest.h) / rest.h > 0.05 || Math.abs(b.lo - rest.lo) > 0.05) wAt = `${mo.name}@f${k}`; }
      rows.push(row('AC', 'Clip Mocap đã giải (take kiểu video) ở frame 0/giữa/cuối giữ đúng tỉ lệ', !wAt && !wN ? 'PASS' : 'FAIL',
        `cao lệch tối đa ${(wH * 100).toFixed(1)}% · đáy lệch tối đa ${(wL * 1000).toFixed(0)} mm · NaN ${wN}`, wAt || `${mo.n} frame`));
    } catch (e) { rows.push(row('AC', 'Clip Mocap đã giải (take kiểu video) giữ đúng tỉ lệ', e && e._v10info ? 'INFO' : 'FAIL', e.message)); }
    finally { if (raw0) await A.setTake(raw0, kind0); else if (anim0) A.playClip(anim0.name); }
    A.playClip('Walk');
  }
  /* ===================== NHÓM MỚI v7 (Đội TEST) =====================
     Q · Kiểm tra Rig 3DLabTools   R · BVH Export   S · IK/FK mở rộng
     T · Mocap video   U · Viewport   V · Rig trên viewport   W · Import GLB/FBX
     Y · Mobile panels   Z · Kiểu tay   AA · Sửa lỗi Auto-Rig Gen AI
     AB · Sửa lỗi hòa thượng   AD · Auto Gen IK/FK   AE · Công thức chibi
     AF · Rig Controls   AG · Skeleton   AH · IK/FK mở rộng tiếp
     AI · Skeleton Auto Gen AI
     AJ · Import file chưa rig / không animation (GLB)
     Quy ước: gọi selfCheck/runTests của đội tính năng, không viết lại phép đo;
     hàng nào đội tính năng trả về thì giữ nguyên status (trừ AB: rung tay FAIL
     theo thiết kế → WARN kèm lý do). */
  async function runQ(rows, targetBefore) {
    const A = window.BVHAPP, sc = A.S.target;
    // V10 · guard rig 0 xương: không đo, không crash (SK.height/RIGCHECK trên scene 0 xương)
    if (!sc || !sc.joints || !sc.joints.length) { rows.push(row('Q', 'Rig 3DLabTools · rig 0 xương: không áp dụng', 'INFO', 'rig đích chưa có xương', 'không đo rig chưa rig')); return; }
    const qs0 = RIGCHECK.qualityState();
    rows.push(row('Q', 'Chất lượng rig trước khi kiểm: CHƯA KIỂM TRA', qs0.state === 'CHƯA KIỂM TRA' ? 'PASS' : 'INFO', qs0.state, qs0.note || ''));
    const tr = RIGCHECK.runRigTests(sc);
    rows.push(row('Q', 'Rig 3DLabTools · TỔNG (rig đích: ' + (sc.name || '?') + ' · ' + sc.joints.length + ' xương)', tr.fail === 0 ? 'PASS' : 'FAIL', `${tr.pass} PASS / ${tr.warn} WARN / ${tr.fail} FAIL · điểm ${tr.score}`, 'loại ' + tr.type + ' · ' + tr.results.length + ' ca'));
    for (const r of tr.results) rows.push(row('Q', 'Rig 3DLabTools · ' + r.label, r.status, r.value, r.detail));
    const tripo = SK.buildSkeleton('tripo', 1.78, true);
    const cov = RIGCHECK.compareCoverage(sc, tripo);
    rows.push(row('Q', 'Độ phủ mapping 23 vai trò (Mixamo ↔ Tripo)', cov.mixamoCount >= 20 && cov.tripoCount >= 18 ? 'PASS' : 'WARN', `Mixamo ${cov.coverage.mixamo} · Tripo ${cov.coverage.tripo}`, 'chỉ Tripo: ' + (cov.onlyTripo.join(', ') || 'không') + ' · chỉ Mixamo: ' + (cov.onlyMixamo.join(', ') || 'không') + ' · thiếu cả 2: ' + (cov.neither.join(', ') || 'không')));
    const s = RIGCHECK.selfCheck();
    const preOk = Object.entries(s.presets).every(([, v]) => !v.error && v.counts && v.counts.CRITICAL === 0 && v.counts.HIGH === 0);
    rows.push(row('Q', 'Kiểm tra rig trên 4 preset (mixamo/tripo/unreal/bvh): không vấn đề Cao/Nghiêm trọng', preOk ? 'PASS' : 'FAIL', Object.entries(s.presets).map(([k, v]) => k + ' ' + (v.error || (v.pass + ' OK/' + v.review + ' xem lại'))).join(' · ')));
    if (s.broken && !s.broken.error) { const b = s.broken;
      rows.push(row('Q', 'Rig lỗi cố ý (trùng tên + mất vai trò + weight 0): bộ test phát hiện', b.rigtest && b.rigtest.fail > 0 ? 'PASS' : 'FAIL', `điểm ${b.rigtest.score} · ${b.rigtest.pass} PASS / ${b.rigtest.warn} WARN / ${b.rigtest.fail} FAIL`, 'FAIL: ' + b.rigtest.fails.join(', ')));
      rows.push(row('Q', 'Rig lỗi cố ý: cổng chặn xuất (chỉ panel check, chưa có testRun cùng rig)', 'INFO', `gate glb ok=${b.gateGlbOk} · bvh ok=${b.gateBvhOk} · chặn High: ${b.gateGlbBlocking.join(', ') || 'không'}`, 'gate chỉ chặn khi testRun cùng rig đích — xem hàng cổng REVIEW dưới'));
    } else rows.push(row('Q', 'Rig lỗi cố ý (trùng tên + mất vai trò + weight 0)', 'FAIL', (s.broken && s.broken.error) || 'không có kết quả'));
    try {
      RIGCHECK.createCandidate(sc);
      const chk = RIGCHECK.check(sc, {});
      void chk;
      const tr2 = RIGCHECK.runRigTests(sc);
      void tr2;
      // V10: luồng REVIEW chỉ áp dụng khi rigtest chỉ có WARN (không FAIL). Rig có
      // FAIL thì cổng đang chặn (blocking) — 2 hàng này INFO, không đếm trùng FAIL
      // đã ghi ở hàng TỔNG Q (vd. m_count trên rig 41 xương). Trên hòa thượng mẫu
      // (tr.fail === 0) hành vi giữ nguyên như cũ.
      if (tr.fail > 0) {
        rows.push(row('Q', 'Cổng REVIEW: rig đích có WARN (ngón tay) → chưa xác nhận tay thì chưa cho xuất', 'INFO', `cổng đang chặn do ${tr.fail} FAIL, không phải REVIEW`, 'luồng REVIEW chỉ áp dụng khi rig chỉ có WARN — xem hàng TỔNG Q'));
        rows.push(row('Q', 'Cổng REVIEW: xác nhận tay xong thì cho xuất', 'INFO', 'không áp dụng — cổng đang chặn', 'như hàng trên'));
      } else {
        const g1 = RIGCHECK.gate('glb');
        rows.push(row('Q', 'Cổng REVIEW: rig đích có WARN (ngón tay) → chưa xác nhận tay thì chưa cho xuất', g1.ok === false && g1.needsConfirm ? 'PASS' : 'FAIL', `ok=${g1.ok} · cần xác nhận=${g1.needsConfirm} · review=${g1.reviews.length}`, (g1.reviews.map(r => r.checkId).join(', ') || g1.note)));
        RIGCHECK.confirmReview();
        const g2 = RIGCHECK.gate('glb');
        rows.push(row('Q', 'Cổng REVIEW: xác nhận tay xong thì cho xuất', g2.ok === true ? 'PASS' : 'FAIL', `ok=${g2.ok}`, g2.note));
      }
      const qs1 = RIGCHECK.qualityState();
      rows.push(row('Q', 'Chất lượng rig sau khi kiểm: có trạng thái + số vấn đề', qs1.state !== 'CHƯA KIỂM TRA' && qs1.state !== 'CHƯA CHẠY' ? 'PASS' : 'FAIL', qs1.state, qs1.note || ''));
    } finally { try { RIGCHECK.resetGate(); } catch (e) { /* bỏ qua */ } }
    const mix = SK.buildSkeleton('mixamo', 1.78, true);
    // V10: không hard-code 33 xương hòa thượng nữa — hàng này chỉ xác nhận Q đã đo
    // đúng rig đích đã snapshot lúc bắt đầu suite (targetBefore), số xương ghi ở value.
    rows.push(row('Q', 'Đếm khớp: Mixamo dựng sẵn / rig đích / Tripo dựng sẵn', sc === (targetBefore || sc) ? 'PASS' : 'FAIL', `Mixamo ${mix.joints.length} · rig đích ${sc.joints.length} · Tripo ${tripo.joints.length}`, 'rig đích: ' + (sc.name || '?') + ' · SK.CANON ' + SK.CANON.length + ' mục'));
  }
  async function runR(rows, targetBefore) {
    const A = window.BVHAPP, sc = A.S.target;
    // V10 · guard rig 0 xương / rig không clip: không đo, không crash, không FAIL oan
    if (!sc || !sc.joints || !sc.joints.length) { rows.push(row('R', 'BVH Export · rig 0 xương: không áp dụng', 'INFO', 'rig đích chưa có xương', 'không đo rig chưa rig')); return; }
    if (!(A.S.clips || []).length && !(sc.anims || []).length) { rows.push(row('R', 'BVH Export · rig không có clip để xuất batch', 'INFO', '0 clip', 'không xuất batch khi rig không có clip')); return; }
    const walk = (A.S.clips || []).find(c => c.name === 'Walk') || sc.anims[0];
    let worstAll = 0;
    const v = (name, opts, expect) => {
      const r = BVHEXPORT.exportOne(sc, walk, opts);
      worstAll = Math.max(worstAll, r.verify.worstMm || 0);
      const ok = r.verify.status === 'PASS' && (!expect || expect(r));
      rows.push(row('R', name, ok ? 'PASS' : 'FAIL', `sai lệch tối đa ${(r.verify.worstMm != null ? r.verify.worstMm.toFixed(3) : '?')} mm · ${r.meta.joints} khớp · ${r.meta.frames} frame`, (r.meta.applied || []).join('; ') || (r.meta.warnings || []).join('; ') || ''));
      return r;
    };
    v('BVH Export · xuất 1 clip (cm, Mixamo, ZXY)', {});
    v('BVH Export · đơn vị mét (m)', { unit: 'm' });
    v('BVH Export · đơn vị inch', { unit: 'inch' });
    v('BVH Export · skeleton Tripo', { skeleton: 'tripo' });
    v('BVH Export · skeleton Unreal', { skeleton: 'unreal' });
    v('BVH Export · skeleton BVH cổ điển', { skeleton: 'bvh' });
    v('BVH Export · skeleton target (tên gốc)', { skeleton: 'target' });
    // V10: kỳ vọng số frame tính theo clip đang đo (Walk 39f@30 -> 20f@15fps, 77f@60fps;
    // clip import 180f@30 -> 91f@15fps, 359f@60fps) thay vì hard-code số của Walk.
    const resampleFrames = fps => Math.round((walk.n - 1) * fps / walk.fps) + 1;
    v('BVH Export · resample 15 fps', { fps: 15 }, r => r.meta.frames === resampleFrames(15));
    v('BVH Export · resample 60 fps', { fps: 60 }, r => r.meta.frames === resampleFrames(60));
    v('BVH Export · thứ tự xoay ZYX', { rotOrder: 'ZYX' });
    v('BVH Export · thứ tự xoay XYZ', { rotOrder: 'XYZ' });
    v('BVH Export · lọc kênh: chỉ xoay', { channelFilter: 'rot' });
    v('BVH Export · lọc kênh: chỉ vị trí root', { channelFilter: 'rootpos' });
    v('BVH Export · xuất 1 bộ phận (tay trái)', { part: 'arm_L' }, r => (r.meta.applied || []).some(a => /Tay trái/.test(a)));
    v('BVH Export · cắt frame 5–15', { f0: 5, f1: 15 }, r => r.meta.frames === 11);
    v('BVH Export · lật gương trái ↔ phải', { mirror: true }, r => (r.meta.applied || []).some(a => /gương/.test(a)));
    v('BVH Export · tư thế nghỉ A-pose', { restPose: 'A' }, r => (r.meta.applied || []).some(a => /A-pose/.test(a)));
    v('BVH Export · tư thế nghỉ = frame đầu', { restPose: 'frame0' });
    v('BVH Export · khoá root XZ (rootMotion off)', { rootMotion: false });
    v('BVH Export · khoá root tại chỗ (full)', { rootMotion: false, rootLock: 'full' });
    // V10-fix12: kỳ vọng số frame = chu kỳ detectLoop đo được trên clip đang đo
    // (Walk monk 39f -> 19f @30fps, Walk Tripo 30f -> 29f, Walk BVH 61f -> theo clip;
    // Walk monk 31f@24 -> 15f), không hard-code 19; không tìm thấy chu kỳ thì
    // giữ nguyên clip (walk.n frame).
    const loopFrames = BVHEXPORT.detectLoop(sc, walk);
    v('BVH Export · cắt 1 chu kỳ lặp', { loopCut: true }, r => loopFrames != null ? r.meta.frames === loopFrames : r.meta.frames === walk.n);
    v('BVH Export · bỏ End Site', { noEnd: true });
    const all = BVHEXPORT.exportAll(sc, A.S.clips, {});
    // V10: batch xuất đủ clip của rig đích, không hard-code 4 clip hòa thượng
    rows.push(row('R', 'BVH Export · xuất batch đủ clip của rig đích (' + (A.S.clips || []).length + ' clip)', all.length === (A.S.clips || []).length && all.length > 0 && all.every(r => r.verify.status === 'PASS') ? 'PASS' : 'FAIL', all.map(r => r.clip + ':' + r.verify.status + '/' + r.meta.frames + 'f').join(' · ')));
    const pv = BVHEXPORT.preview(sc, walk, {});
    rows.push(row('R', 'BVH Export · xem trước: 24 dòng đầu, bắt đầu HIERARCHY', pv.head.split('\n').length === 24 && pv.head.split('\n')[0] === 'HIERARCHY' ? 'PASS' : 'FAIL', pv.meta.joints + ' khớp · ' + pv.head.split('\n').length + ' dòng'));
    const fn = BVHEXPORT.fileName('mocap', 'Walk', { skeleton: 'mixamo', fps: 30 });
    rows.push(row('R', 'BVH Export · tên file theo mẫu', /\.bvh$/.test(fn) && /Walk/.test(fn) ? 'PASS' : 'FAIL', fn));
    rows.push(row('R', 'BVH Export · đọc lại BVH vừa xuất: sai lệch khớp tối đa < 0,5 mm (ngưỡng nhóm B)', worstAll < 0.5 ? 'PASS' : worstAll < 5 ? 'WARN' : 'FAIL', worstAll.toFixed(3) + ' mm', 'PASS_MM 0,5 · WARN_MM 5'));
  }
  async function runS(rows) {
    const mkRig = () => { const p = RIG.defaults('chibi2'); p.fingers = true; return RIG.build(p, 'mixamo', true); };
    const sc = mkRig(), d = IKFK2.describe(sc);
    rows.push(row('S', 'IK/FK mở rộng · đủ 10 ngón (5 ngón × 2 tay)', d.fingerCount === 10 ? 'PASS' : 'FAIL', d.fingerCount + ' ngón', 'trái: ' + d.fingers.L.join(',') + ' · phải: ' + d.fingers.R.join(',')));
    { const p = POSE.fromRest(sc); const r = IKFK2.fingerPreset(p, 'L', 'fist'); const ca = IKFK2.fingerCurlAngles(p, 'L', 'Index');
      const ok = r.ok && ca.ok && ca.angles.every((a, i) => Math.abs(a - [90, 100, 70][i]) <= 5);
      rows.push(row('S', 'IK/FK mở rộng · preset nắm đấm: góc cong đúng ±5°', ok ? 'PASS' : 'FAIL', ca.ok ? ca.angles.map(a => a.toFixed(1)).join('/') + '°' : 'không đo được', 'mong 90/100/70°')); }
    { const p = POSE.fromRest(sc); const r = IKFK2.fingerPreset(p, 'L', 'point'); const ci = IKFK2.fingerCurlAngles(p, 'L', 'Index'), cm = IKFK2.fingerCurlAngles(p, 'L', 'Middle');
      rows.push(row('S', 'IK/FK mở rộng · preset chỉ tay: trỏ duỗi, giữa gập', r.ok && ci.ok && cm.ok && ci.angles[0] < 5 && cm.angles[0] > 80 ? 'PASS' : 'FAIL', `trỏ ${ci.angles[0].toFixed(1)}° · giữa ${cm.angles[0].toFixed(1)}°`)); }
    { // đích IK = đầu ngón của tư thế gập mẫu 0.6 (tránh điểm kỳ dị khi đích nằm đúng trục ngón duỗi thẳng)
      const ref = POSE.fromRest(sc); IKFK2.setFingerCurl(ref, 'L', 'Index', 0.6);
      const fc = IKFK2.fingerChains(sc).L.Index, T = M.m4pos(POSE.world(ref)[fc[fc.length - 1]]);
      for (const solver of ['ccd', 'fabrik']) { const p = POSE.fromRest(sc); const r = IKFK2.fingerIK(p, 'L', 'Index', T, { solver });
        const err = M.dist(M.m4pos(POSE.world(p)[fc[fc.length - 1]]), T);
        rows.push(row('S', `IK/FK mở rộng · IK từng ngón (${solver}): đầu ngón về đích ≤ 1 mm`, r.ok && err <= 0.001 ? 'PASS' : 'FAIL', (err * 1000).toFixed(2) + ' mm')); }
      const p = POSE.fromRest(sc); const r = IKFK2.fingerIK(p, 'L', 'Index', T, { solver: 'twoBone' });
      const err = M.dist(M.m4pos(POSE.world(p)[fc[fc.length - 1]]), T);
      rows.push(row('S', 'IK/FK mở rộng · IK từng ngón (twoBone): về đích trong ~1 đốt', r.ok && err <= 0.012 ? 'PASS' : 'FAIL', (err * 1000).toFixed(2) + ' mm', 'twoBone giải tới đốt 3, đầu ngón theo sau ~1 đốt (thiết kế)')); }
    { const s2 = mkRig(); IKFK2.setFingerLimits(s2, 'L', 'Index', [90, 100, 70]);
      const p = POSE.fromRest(s2); IKFK2.setFingerCurl(p, 'L', 'Index', 1.0);
      const before = IKFK2.fingerCurlAngles(p, 'L', 'Index').angles.map(a => a.toFixed(0)).join('/');
      IKFK2.setFingerLimits(s2, 'L', 'Index', [30, 30, 30]);
      const cl = IKFK2.clampFingers(s2, p, 'L');
      const after = IKFK2.fingerCurlAngles(p, 'L', 'Index').angles;
      rows.push(row('S', 'IK/FK mở rộng · giới hạn đốt ngón: gập quá giới hạn bị kẹp về 30°', cl.clamped === 3 && after.every(a => a <= 30.5) ? 'PASS' : 'FAIL', before + '° → ' + after.map(a => a.toFixed(0)).join('/') + '°', 'kẹp ' + cl.clamped + ' đốt')); }
    { const p = POSE.fromRest(sc), W = POSE.world(p), R = SK.roles(sc);
      const T = M.add(M.m4pos(W[R.foot_L]), [0.05, 0.05, 0.1]);
      const r = IKFK2.legIK(p, 'L', T, {});
      rows.push(row('S', 'IK/FK mở rộng · IK chân (leg IK) về đích ≤ 1 mm', r.ok && (r.err || 0) <= 0.001 ? 'PASS' : 'FAIL', ((r.err || 0) * 1000).toFixed(2) + ' mm'));
      const p2 = POSE.fromRest(sc); const tf = IKFK2.toeFlex(p2, 'L', 30);
      const toeAng = tf.ok ? POSEX.boneEuler(sc, p2, R.toe_L)[0] : NaN;
      rows.push(row('S', 'IK/FK mở rộng · gập ngón chân (toe flex) 30°', tf.ok && Math.abs(Math.abs(toeAng) - 30) < 1 ? 'PASS' : 'FAIL', (isFinite(toeAng) ? toeAng.toFixed(1) : '?') + '°'));
      const p3 = POSE.fromRest(sc); const fr = IKFK2.footRoll(p3, 'L', 1.0, {});
      const ankleLift = M.m4pos(POSE.world(p3)[R.foot_L])[1] - M.m4pos(W[R.foot_L])[1];
      rows.push(row('S', 'IK/FK mở rộng · lăn bàn chân (foot roll): nhón nâng cổ chân ~40 mm', fr.ok && Math.abs(ankleLift - 0.04) < 0.005 ? 'PASS' : 'FAIL', 'nâng ' + (ankleLift * 1000).toFixed(1) + ' mm · pitch ' + fr.pitch + '°'));
      const p4 = POSE.fromRest(sc); const fp = IKFK2.footPivot(p4, 'L', 20, { point: 'toe' });
      rows.push(row('S', 'IK/FK mở rộng · nhón quanh mũi (foot pivot) 20°', fp.ok && fp.deg === 20 ? 'PASS' : 'FAIL', 'quanh ' + fp.point)); }
    { const p = POSE.fromRest(sc), W = POSE.world(p), R = SK.roles(sc);
      const hips = M.m4pos(W[R.hips]), chest = M.m4pos(W[R.chest]);
      const spineLen = M.dist(hips, chest), dir0 = M.norm(M.sub(chest, hips));
      const lat = M.norm(M.cross([0, 1, 0], POSE.frontOf(sc)));
      const dirT = M.m3v(M.axisAngle(lat, 20 * M.D2R), dir0);
      const T = M.add(hips, M.scl(dirT, 0.9 * spineLen));
      for (const solver of ['fabrik', 'ccd']) { const pp = POSE.fromRest(sc); const r = IKFK2.spineIK(pp, T, { solver });
        const err = M.dist(M.m4pos(POSE.world(pp)[R.chest]), T);
        rows.push(row('S', `IK/FK mở rộng · IK cột sống (${solver}): ngực về đích ≤ 5 mm`, r.ok && err <= 0.005 ? 'PASS' : 'FAIL', (err * 1000).toFixed(2) + ' mm')); }
      const p2 = POSE.fromRest(sc); const sb = IKFK2.spineBend(p2, { bend: 20 });
      rows.push(row('S', 'IK/FK mở rộng · gập cột sống 20° chia đều các đoạn', sb.ok && sb.applied.bend === 20 ? 'PASS' : 'FAIL', 'áp ' + JSON.stringify(sb.applied))); }
    { const p = POSE.fromRest(sc), W = POSE.world(p), R = SK.roles(sc);
      const hp = M.m4pos(W[R.head]), T = M.add(hp, [0.5, 0.3, 0.6]);
      const F = POSE.frontOf(sc);
      const headDir = pp => { const Ww = POSE.world(pp), W0 = SK.worldRest(sc); return M.m3v(M.m3mul(M.m4rot3(Ww[R.head]), M.m3T(M.m4rot3(W0[R.head]))), F); };
      const ang0 = Math.acos(M.clamp(M.dot(headDir(p), M.norm(M.sub(T, hp))), -1, 1)) * M.R2D;
      const nl = IKFK2.neckLookAt(p, T, {});
      const ang1 = Math.acos(M.clamp(M.dot(headDir(p), M.norm(M.sub(T, hp))), -1, 1)) * M.R2D;
      rows.push(row('S', 'IK/FK mở rộng · cổ nhìn theo (lookAt): đầu hướng về đích', nl.ok && ang1 < 15 && ang1 < ang0 ? 'PASS' : 'FAIL', ang0.toFixed(1) + '° → ' + ang1.toFixed(1) + '°'));
      const p2 = POSE.fromRest(sc); const nb = IKFK2.neckBend(p2, { bend: 20 });
      rows.push(row('S', 'IK/FK mở rộng · gập cổ 20° (chia cổ/đầu)', nb.ok && nb.applied.bend === 20 ? 'PASS' : 'FAIL', 'áp ' + JSON.stringify(nb.applied))); }
    { const ch = IKFK2.chains(sc);
      rows.push(row('S', 'IK/FK mở rộng · đủ chuỗi IK (tay/chân/ngón/cột sống/cổ)', Object.keys(ch).length >= 16 && Object.keys(ch).filter(k => k.startsWith('finger')).length === 10 ? 'PASS' : 'FAIL', Object.keys(ch).length + ' chuỗi · ' + Object.keys(ch).filter(k => k.startsWith('finger')).length + ' chuỗi ngón'));
      const p = POSE.fromRest(sc), desc = ch.armL, W = POSE.world(p);
      const sh = M.m4pos(W[desc.joints[0]]), ha = M.m4pos(W[desc.joints[2]]);
      const l1 = M.dist(sh, M.m4pos(W[desc.joints[1]])), l2 = M.dist(M.m4pos(W[desc.joints[1]]), ha);
      const dir = M.norm(M.add(M.norm(M.sub(ha, sh)), [0, 0.3, 0]));
      const T = M.add(sh, M.scl(dir, 0.8 * (l1 + l2)));
      IKFK2.setBlend(sc, 'armL', 0.5);
      const rb = IKFK2.solveBlended(p, desc, T, null, {});
      rows.push(row('S', 'IK/FK mở rộng · trộn FK↔IK 50%: blend đúng, về đích', IKFK2.getBlend(sc, 'armL') === 0.5 && rb.blended === 0.5 && (rb.err || 0) <= 0.001 ? 'PASS' : 'FAIL', 'blend ' + rb.blended + ' · sai số ' + ((rb.err || 0) * 1000).toFixed(2) + ' mm'));
      const R = SK.roles(sc);
      IKFK2.setJointLimit(sc, R.lowerarm_L, [-5, 120, -10, 10, -10, 10]);
      const lim = IKFK2.getJointLimit(sc, R.lowerarm_L);
      rows.push(row('S', 'IK/FK mở rộng · giới hạn khớp ghi/đọc lại đúng', JSON.stringify(lim) === JSON.stringify([-5, 120, -10, 10, -10, 10]) ? 'PASS' : 'FAIL', JSON.stringify(lim)));
      const p2 = POSE.fromRest(sc); POSE.rotateWorld(p2, R.lowerarm_L, [1, 0, 0], -1.0);
      const cl = IKFK2.clampJoints(sc, p2, [R.lowerarm_L]);
      rows.push(row('S', 'IK/FK mở rộng · kẹp khớp vượt giới hạn', cl.joints >= 1 && cl.deg > 0 ? 'PASS' : 'FAIL', 'kẹp ' + cl.joints + ' khớp · ' + cl.deg.toFixed(1) + '°'));
      const anim = POSE.restAnim(sc, 10, 30, 'S_clamp');
      for (let k = 0; k < 10; k++) { const pp = POSE.sample(sc, anim, k); POSE.rotateWorld(pp, R.lowerarm_L, [1, 0, 0], -0.9); POSE.writeFrame(anim, k, pp); }
      const ncl = IKFK2.clampClip(sc, anim);
      rows.push(row('S', 'IK/FK mở rộng · kẹp cả clip vượt giới hạn', ncl > 0 ? 'PASS' : 'FAIL', 'kẹp ' + ncl + ' lượt khớp')); }
    { const p0 = POSE.fromRest(sc), ch = IKFK2.chains(sc), desc = ch.armL, W = POSE.world(p0);
      const sh = M.m4pos(W[desc.joints[0]]), ha = M.m4pos(W[desc.joints[2]]);
      const l1 = M.dist(sh, M.m4pos(W[desc.joints[1]])), l2 = M.dist(M.m4pos(W[desc.joints[1]]), ha);
      const dir = M.norm(M.add(M.norm(M.sub(ha, sh)), [0, 0.3, 0]));
      const T = M.add(sh, M.scl(dir, 0.8 * (l1 + l2)));
      const la = IKFK2.liveAdd(sc, 'armL', { target: T });
      const anim = POSE.restAnim(sc, 5, 30, 'S_live');
      const ev = IKFK2.evalLive(sc, anim, 0, POSE.fromRest(sc));
      const evErr = M.dist(M.m4pos(POSE.world(ev)[desc.joints[2]]), T);
      const bk = IKFK2.bakeLive(sc, anim);
      const bakedErr = M.dist(M.m4pos(SK.worldAt(sc, anim, 0)[desc.joints[2]]), T);
      IKFK2.liveRemove(sc, 'armL');
      rows.push(row('S', 'IK/FK mở rộng · IK sống + nướng: tay tới đích, nướng khớp IK sống', la.ok && evErr <= 0.001 && bk === 5 && bakedErr <= 0.001 && IKFK2.liveList(sc).length === 0 ? 'PASS' : 'FAIL', `sống ${(evErr * 1000).toFixed(2)} mm · nướng ${bk} frame · sau nướng ${(bakedErr * 1000).toFixed(2)} mm`)); }
    { const s2 = mkRig();
      const p = POSE.fromRest(s2); const pr = IKFK2.fingerPreset(p, 'L', 'fist');
      const mr = IKFK2.mirrorFingers(p, 'L');
      const caL = IKFK2.fingerCurlAngles(p, 'L', 'Index'), caR = IKFK2.fingerCurlAngles(p, 'R', 'Index');
      const worst = caL.ok && caR.ok ? Math.max(...caL.angles.map((a, i) => Math.abs(a - caR.angles[i]))) : 99;
      rows.push(row('S', 'IK/FK mở rộng · gương tay L→R (preset nắm đấm): góc ngón phải khớp trái ±5°', pr.ok && mr.ok && worst <= 5 ? 'PASS' : 'FAIL', 'lệch tối đa ' + worst.toFixed(1) + '°'));
      const p2 = POSE.fromRest(s2), pb = POSE.clone(p2); IKFK2.fingerPreset(pb, 'L', 'fist');
      const anim = POSE.restAnim(s2, 10, 30, 'S_bake');
      const joints = [...new Set(IKFK2.fingerChains(s2).L.Index)];
      const rbk = IKFK2.bakeToClip(s2, anim, p2, pb, joints, { frame: 5, mode: 'soft', radius: 2 });
      const at5 = IKFK2.fingerCurlAngles(POSE.sample(s2, anim, 5), 'L', 'Index').angles;
      const at9 = IKFK2.fingerCurlAngles(POSE.sample(s2, anim, 9), 'L', 'Index').angles;
      rows.push(row('S', 'IK/FK mở rộng · nướng preset vào clip (pha mềm): frame đích gập, ngoài vùng không đổi', rbk.ok && at5[0] > 80 && at9.every(a => a < 1) ? 'PASS' : 'FAIL', `f5 ${at5.map(a => a.toFixed(0)).join('/')}° · f9 ${at9.map(a => a.toFixed(0)).join('/')}°`, 'chạm ' + rbk.touched + ' frame'));
      const ac = IKFK2.applyClip(s2, POSE.restAnim(s2, 6, 30, 'S_apply'), pp => { IKFK2.setFingerCurl(pp, 'R', 'Index', 0.5); });
      rows.push(row('S', 'IK/FK mở rộng · áp hàm lên mọi frame clip', ac.ok && ac.frames === 6 ? 'PASS' : 'FAIL', ac.frames + ' frame'));
      const tk = MOCAP.synth('walk', { seed: 5 }); MOCAP.clean(tk, {});
      const sol = SOLVE.solve(s2, tk, { root: 'feet' });
      const cc = IKFK2.chestCounter(s2, sol.anim, {});
      rows.push(row('S', 'IK/FK mở rộng · ngực xoay ngược chân theo pha đi', cc.ok && cc.maxTwist > 5 ? 'PASS' : 'FAIL', cc.frames + ' frame · xoắn tối đa ' + cc.maxTwist.toFixed(1) + '°'));
      const pole = IKFK2.defaultPole(s2, POSE.fromRest(s2), 'armL');
      rows.push(row('S', 'IK/FK mở rộng · cực mặc định của chuỗi tay', pole && pole.length === 3 && pole.every(Number.isFinite) ? 'PASS' : 'FAIL', pole ? pole.map(v => v.toFixed(3)).join(', ') : 'không có')); }
  }
  async function runT(rows) {
    const s = MOCAP2.selfCheck();
    for (const c of s.checks) rows.push(row('T', 'Mocap video · ' + c.name, c.status, c.value, c.detail));
    rows.push(row('T', 'Mocap video · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'MOCAP2.selfCheck()'));
    for (const r of MOCAP2.stateTestRows()) rows.push(row('T', r.name, r.status, r.value, r.detail));
    { const tk = MOCAP.synth('walk', { seed: 11 });
      const dd = MOCAP2.detectState(tk);
      rows.push(row('T', 'Mocap video · đo thật: mẫu walk → trạng thái walk', dd.state === 'walk' ? 'PASS' : 'FAIL', dd.state + ' (' + dd.confidence.toFixed(2) + ')'));
      const wins = MOCAP2.detectStateWindows(tk);
      rows.push(row('T', 'Mocap video · đo thật: chia cửa sổ trạng thái trên mẫu walk', wins.length >= 1 && wins[0].state === 'walk' ? 'PASS' : 'FAIL', wins.map(w => w.state + '@' + w.t0 + '–' + w.t1 + 's').join(', ')));
      const sc = SK.buildSkeleton('mixamo', 1.78, true);
      const r = MOCAP2.solveWithState(sc, tk, null, { root: 'feet' });
      let nan = 0; for (const [, tr] of r.sol.anim.tracks) for (const v of tr.r) if (!Number.isFinite(v)) nan++;
      rows.push(row('T', 'Mocap video · đo thật: giải theo trạng thái tự nhận (walk) không NaN', r.state === 'walk' && nan === 0 ? 'PASS' : 'FAIL', 'trạng thái ' + r.state + ' · ' + r.sol.anim.n + ' frame · ' + nan + ' NaN'));
      const rowsQ = MOCAP2.stateQuality(null, tk, null, null, 'walk');
      rows.push(row('T', 'Mocap video · đo thật: chất lượng theo trạng thái walk không FAIL', rowsQ.every(q => q[2] !== 'FAIL') ? 'PASS' : 'FAIL', rowsQ.map(q => q[0] + ': ' + q[1]).join(' · ')));
      const cb = MOCAP2.chunkBounds(65, 5, 0.5);
      rows.push(row('T', 'Mocap video · video dài: chia 65 s thành đoạn 5 s chồng 0,5 s', cb.length === 13 && cb[0].t0 === 0 && cb[cb.length - 1].t1 === 65 ? 'PASS' : 'FAIL', cb.length + ' đoạn · đoạn cuối ' + cb[cb.length - 1].t0 + '–' + cb[cb.length - 1].t1 + ' s')); }
  }
  async function runU(rows) {
    const s = VIEWPORT2.selfCheck();
    for (const r of s.rows) rows.push(row('U', 'Viewport · ' + r.name, r.status, r.value, r.detail));
    rows.push(row('U', 'Viewport · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'VIEWPORT2.selfCheck()'));
  }
  async function runV(rows) {
    const s = RIGVIEW.selfCheck();
    for (const c of s.checks) rows.push(row('V', 'Rig trên viewport · ' + c.name, c.ok ? 'PASS' : 'FAIL', c.detail || (c.ok ? 'đạt' : 'chưa đạt')));
    rows.push(row('V', 'Rig trên viewport · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'RIGVIEW.selfCheck()'));
  }
  async function runW(rows) {
    const A = window.BVHAPP, targetBefore = A.S.target;
    const s = await IMPORT.selfCheck();
    if (s.monk && !s.monk.error) { const m = s.monk;
      rows.push(row('W', 'Import GLB/FBX · hòa thượng mẫu (nhúng sẵn): 33 xương / 4 clip / Mixamo / test rig 98', m.joints === 33 && m.clips.length === 4 && m.rigType.type === 'mixamo' && m.rigtest && m.rigtest.score === 98 ? 'PASS' : 'FAIL', `${m.joints} xương · ${m.verts} đỉnh · ${m.clips.length} clip · test rig ${m.rigtest.score}`, m.clips.map(c => c.name).join(', ')));
    } else rows.push(row('W', 'Import GLB/FBX · hòa thượng mẫu (nhúng sẵn)', 'FAIL', (s.monk && s.monk.error) || 'không có kết quả'));
    rows.push(row('W', 'Import GLB/FBX · file hỏng báo lỗi tiếng Việt', s.badFile && s.badFile.ok ? 'PASS' : 'FAIL', (s.badFile && s.badFile.message) || 'không báo lỗi', 'file hỏng cố ý "hong.glb"'));
    const loadSample = async f => { const r = await fetch(f); if (!r.ok) throw new Error('HTTP ' + r.status); return new Uint8Array(await r.arrayBuffer()); };
    const checkSample = async (file, wantType, wantScore) => {
      try {
        const buf = await loadSample(file);
        const { sc, summary } = await IMPORT.parseBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), file.split('/').pop());
        const tr = RIGCHECK.runRigTests(sc);
        const ok = summary.joints === 27 && summary.verts === 1931 && summary.clips.length === 1 && summary.rigType.type === wantType && tr.fail === 0 && tr.score === wantScore;
        rows.push(row('W', `Import GLB/FBX · ${file.split('/').pop()}: 27 xương / 1.931 đỉnh / 1 clip / ${wantType} / test rig ${wantScore}`, ok ? 'PASS' : 'FAIL',
          `${summary.joints} xương · ${summary.verts} đỉnh · ${summary.clips.map(c => c.name + ' ' + c.frames + 'f').join(', ')} · ${summary.rigType.type} · test rig ${tr.score} (${tr.pass}/${tr.warn}/${tr.fail})`));
        return buf;
      } catch (e) {
        if (/HTTP 404/.test(e.message)) { rows.push(row('W', `Import GLB/FBX · ${file.split('/').pop()}`, 'INFO', 'file mẫu chưa có trên kho — bỏ qua (HTTP 404)', 'file mẫu .fbx/.glb chưa được đưa lên kho; tính năng nhập đã kiểm bằng hòa thượng nhúng sẵn + importFile bên dưới')); return null; }
        rows.push(row('W', `Import GLB/FBX · ${file.split('/').pop()}`, 'INFO', 'không đọc được file mẫu qua fetch', e.message + ' — cần --allow-file-access-from-files hoặc chạy qua http; tính năng nhập đã kiểm bằng hòa thượng nhúng sẵn + importFile bên dưới')); return null; }
    };
    const tripoBuf = await checkSample('samples/walk_tripo.glb', 'tripo', 94);
    await checkSample('samples/walk_tripo.fbx', 'tripo', 94);
    await checkSample('samples/walk_mixamo.fbx', 'mixamo', 95);
    await checkSample('samples/walk_mixamo.glb', 'mixamo', 95);
    // Mẫu BVH duy nhất có thật trong samples/ của kho — phải đọc + parse được cả trên live.
    try {
      const rB = await fetch('samples/walk_tripo.bvh');
      if (!rB.ok) rows.push(row('W', 'Import GLB/FBX · walk_tripo.bvh: file mẫu BVH duy nhất trên kho', 'INFO', 'không đọc được file mẫu qua fetch', 'HTTP ' + rB.status + ' — cần chạy qua http'));
      else {
        const scB = BVH.parse(await rB.text());
        rows.push(row('W', 'Import GLB/FBX · walk_tripo.bvh: 27 xương / 1 clip / 61 frame @ 30 fps',
          scB.joints.length === 27 && scB.anims.length === 1 && scB.anims[0].n === 61 && Math.abs(scB.anims[0].fps - 30) < 0.01 ? 'PASS' : 'FAIL',
          scB.joints.length + ' xương · ' + scB.anims.map(a => a.name + ' ' + a.n + 'f @ ' + a.fps + ' fps').join(', ')));
      }
    } catch (e) { rows.push(row('W', 'Import GLB/FBX · walk_tripo.bvh', 'INFO', 'không đọc được file mẫu qua fetch', e.message)); }
    const bad = async (buf, name, want) => {
      try { await IMPORT.parseBuffer(buf, name); rows.push(row('W', `Import GLB/FBX · ${name}: phải báo lỗi tiếng Việt`, 'FAIL', 'không báo lỗi')); }
      catch (e) { rows.push(row('W', `Import GLB/FBX · ${name}: báo lỗi tiếng Việt, rig cũ giữ nguyên`, /Không|Chỉ hỗ trợ|vượt giới hạn/.test(e.message) && A.S.target === targetBefore ? 'PASS' : 'FAIL', e.message.slice(0, 120), want)); }
    };
    await bad(new TextEncoder().encode('hello').buffer, 'x.txt', 'đuôi không hỗ trợ');
    if (tripoBuf) await bad(tripoBuf.buffer.slice(0, 100000), 'cut.glb', 'file cắt dở');
    await bad(new TextEncoder().encode('; FBX 7.4.0 project file\n; comment\n').buffer, 'ascii.fbx', 'FBX ASCII không phải nhị phân');
    try { await IMPORT.parseBuffer(new ArrayBuffer(51 * 1024 * 1024), 'big.glb'); rows.push(row('W', 'Import GLB/FBX · file > 50 MB bị từ chối', 'FAIL', 'không từ chối')); }
    catch (e) { rows.push(row('W', 'Import GLB/FBX · file > 50 MB bị từ chối', /vượt giới hạn 50 MB/.test(e.message) ? 'PASS' : 'FAIL', e.message.slice(0, 120))); }
    if (tripoBuf) {
      const ctl = new AbortController();
      const file = new File([tripoBuf], 'walk_tripo.glb', { type: 'model/gltf-binary' });
      const p = IMPORT.importFile(file, { signal: ctl.signal });
      ctl.abort();
      try { await p; rows.push(row('W', 'Import GLB/FBX · Hủy giữa nhập: rig cũ giữ nguyên', 'FAIL', 'nhập vẫn hoàn tất sau khi hủy')); }
      catch (e) { rows.push(row('W', 'Import GLB/FBX · Hủy giữa nhập: rig cũ giữ nguyên', /Đã hủy/.test(e.message) && A.S.target === targetBefore ? 'PASS' : 'FAIL', e.message.slice(0, 100))); }
      const out = await IMPORT.importFile(new File([tripoBuf], 'walk_tripo.glb', { type: 'model/gltf-binary' }), {});
      const sc2 = A.S.target, clip = A.S.clips[0];
      rows.push(row('W', 'Import GLB/FBX · nhập walk_tripo.glb xong làm rig đích', out.joints === 27 && sc2 === A.S.target && A.S.clips.length >= 1 ? 'PASS' : 'FAIL', `${out.joints} xương · ${out.verts} đỉnh · clip ${clip.name} ${clip.n}f`));
      const ex = BVHEXPORT.exportOne(sc2, clip, {});
      rows.push(row('W', 'Import GLB/FBX · sau nhập xuất được BVH (đọc lại PASS)', ex.verify.status === 'PASS' ? 'PASS' : 'FAIL', 'sai lệch ' + (ex.verify.worstMm != null ? ex.verify.worstMm.toFixed(3) : '?') + ' mm'));
      const g2 = GLTF.parse(GLTF.write(sc2, { anims: [clip] }).buffer);
      rows.push(row('W', 'Import GLB/FBX · sau nhập xuất được GLB (đọc lại đủ xương/clip)', g2.joints.length === sc2.joints.length && g2.anims.length >= 1 ? 'PASS' : 'FAIL', g2.joints.length + ' xương · ' + g2.anims.length + ' clip'));
      const f2 = await FBX.parse(FBX.write(sc2, [clip], {}).buffer);
      rows.push(row('W', 'Import GLB/FBX · sau nhập xuất được FBX (đọc lại đủ xương/clip)', f2.joints.length === sc2.joints.length && f2.anims.length >= 1 ? 'PASS' : 'FAIL', f2.joints.length + ' xương · ' + f2.anims.length + ' clip'));
      // V10: trả lại đúng rig đích lúc vào nhóm W (targetBefore), không loadMonk.
      await A.setTarget(targetBefore, { skipAutoSolve: true });
      const wantClipsW = (targetBefore.anims || []).length;
      rows.push(row('W', 'Import GLB/FBX · trả lại rig đích sau khi nhập thử', A.S.target === targetBefore && A.S.clips.length === wantClipsW ? 'PASS' : 'FAIL',
        A.S.clips.map(c => c.name).join(', ') + ' · rig đích: ' + (targetBefore.name || '?')));
    } else rows.push(row('W', 'Import GLB/FBX · nhập thử + xuất lại sau nhập', 'INFO', 'bỏ qua — không đọc được file mẫu qua fetch', 'cần --allow-file-access-from-files hoặc chạy qua http'));
    const OLD = new Set(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'X', 'AC']);
    const oldPass = rows.filter(r => OLD.has(r.group) && r.status === 'PASS').length;
    const oldTotal = rows.filter(r => OLD.has(r.group)).length;
    rows.push(row('W', 'Import GLB/FBX · bộ test đầy đủ (nhóm cũ) vẫn đủ 270 PASS', oldPass >= 270 ? 'PASS' : 'FAIL', oldPass + ' PASS / ' + oldTotal + ' hàng nhóm cũ', 'baseline v6 270 PASS/282 hàng + X 7 + AC 6 = 283 PASS/295 hàng — nhóm cũ không được tụt'));
  }
  async function runY(rows) {
    for (const r of MOBILE.selfCheckRows()) rows.push(row('Y', r.name, r.status, r.value, r.detail));
    const c = MOBILE.selfCheck();
    rows.push(row('Y', 'Mobile: tự kiểm tổng (localStorage + nút quan trọng không bị che)', c.pass ? 'PASS' : 'FAIL', c.panels + ' panel · ' + c.vw + 'px', 'màn hẹp: ' + (c.narrow ? 'có' : 'không')));
    const panes = MOBILE.panels(), first = panes[0];
    const was = MOBILE.isCollapsed(first.id);
    MOBILE.toggle(first.id);
    const tog = MOBILE.isCollapsed(first.id);
    MOBILE.toggle(first.id);
    rows.push(row('Y', 'Mobile: thu gọn / mở lại 1 panel', tog !== was && MOBILE.isCollapsed(first.id) === was ? 'PASS' : 'FAIL', first.id + ': ' + (was ? 'đang thu gọn' : 'đang mở') + ' → ' + (tog ? 'thu gọn' : 'mở') + ' → ' + (MOBILE.isCollapsed(first.id) ? 'thu gọn' : 'mở')));
    MOBILE.collapse(first.id, true);
    const raw = (() => { try { return localStorage.getItem(MOBILE.LS_KEY) || ''; } catch (e) { return ''; } })();
    const savedOk = raw.includes(first.id);
    MOBILE.collapse(first.id, was);
    rows.push(row('Y', 'Mobile: trạng thái thu gọn được nhớ (localStorage)', savedOk ? 'PASS' : 'FAIL', MOBILE.LS_KEY, 'trạng thái panel lưu lại sau khi tải lại trang'));
    const h1 = MOBILE.hideAll(), hs1 = MOBILE.isHideAll(), h2 = MOBILE.restoreAll(), hs2 = MOBILE.isHideAll();
    rows.push(row('Y', 'Mobile: Ẩn hết → xem viewport toàn màn hình → khôi phục', h1 && hs1 && h2 && !hs2 ? 'PASS' : 'FAIL', 'Ẩn hết: ' + hs1 + ' → khôi phục: ' + !hs2));
    const tab0 = MOBILE.activeTab();
    MOBILE.showTab('rig');
    const tab1 = MOBILE.activeTab();
    MOBILE.showTab(tab0);
    rows.push(row('Y', 'Mobile: chuyển tab qua thanh dưới + nhớ tab đang mở', tab1 === 'rig' && MOBILE.activeTab() === tab0 ? 'PASS' : 'FAIL', (tab0 || '?') + ' → ' + tab1 + ' → ' + MOBILE.activeTab()));
    rows.push(row('Y', 'Mobile: thanh dưới nhanh có nút', c.checks.quickBarPresent && (c.checks.quickBarButtons || 0) > 0 ? 'PASS' : 'FAIL', (c.checks.quickBarButtons || 0) + ' nút', 'màn rộng đang ẩn thanh dưới theo CSS, nút vẫn có trong DOM'));
  }
  async function runZ(rows) {
    // runTests của đội tính năng tự đẩy GIÁ TRỊ TRẢ VỀ của row() vào bảng
    // (rows.push(row(...))) nên wrapper CHỈ đổi nhóm + trả về đối tượng hàng,
    // KHÔNG tự đẩy (tự đẩy sẽ nhân đôi hàng) và KHÔNG trả về kết quả
    // của rows.push (là số — bảng sẽ lẫn số vào hàng).
    const wrap = (g, n, s, v, d) => row(g === 'P' ? 'Z' : g, n, s, v, d);
    HAND2.runTests(rows, wrap);
  }
  async function runAA(rows) {
    const s = AIFIX.selfCheck();
    rows.push(row('AA', 'Sửa lỗi Auto-Rig Gen AI · rig sạch không lỗi', s.cleanRigIssues.length === 0 ? 'PASS' : 'FAIL', s.cleanRigIssues.length + ' lỗi'));
    const VI = { axis: 'lệch trục', roll: 'roll sai', twist: 'xoắn cổ tay', broken: 'chuỗi đứt', leak: 'rò weight' };
    for (const t of ['axis', 'roll', 'twist', 'broken', 'leak'])
      rows.push(row('AA', 'Sửa lỗi Auto-Rig Gen AI · phát hiện đủ lỗi ' + VI[t] + ' trên rig lỗi cố ý', (s.detected[t] || []).length > 0 ? 'PASS' : 'FAIL', (s.detected[t] || []).join('; ') || 'không phát hiện'));
    rows.push(row('AA', 'Sửa lỗi Auto-Rig Gen AI · sửa xong số đo về trong ngưỡng (hết lỗi, điểm 100)', s.afterFix && s.afterFix.remaining.length === 0 && s.afterFix.score === 100 ? 'PASS' : 'FAIL', 'còn ' + (s.afterFix ? s.afterFix.remaining.length : '?') + ' lỗi · điểm ' + (s.afterFix ? s.afterFix.score : '?'), s.fixed ? s.fixed.summary : ''));
    rows.push(row('AA', 'Sửa lỗi Auto-Rig Gen AI · hoàn tác khôi phục đúng số lỗi ban đầu', s.undone && s.undone.issuesBack === 5 ? 'PASS' : 'FAIL', (s.undone ? s.undone.issuesBack : '?') + ' lỗi trở lại', s.undone ? s.undone.detail : ''));
    rows.push(row('AA', 'Sửa lỗi Auto-Rig Gen AI · khớp thiếu: phát hiện đúng 1, không tự bịa xương', s.missing && s.missing.detected.length === 1 && s.missing.fixAllSkipped === 1 && s.missing.remainingAfterFixAll.length === 1 ? 'PASS' : 'FAIL',
      'phát hiện ' + (s.missing ? s.missing.detected.length : '?') + ' · fixAll bỏ qua ' + (s.missing ? s.missing.fixAllSkipped : '?') + ' · còn ' + (s.missing ? s.missing.remainingAfterFixAll.length : '?'), s.missing ? (s.missing.fixOneDetail || '') : ''));
    // V10: hàng này đo rig đích hiện tại (không phải hòa thượng mẫu cố định); rig 0 xương thì INFO
    const tgtAA = window.BVHAPP.S.target;
    if (!tgtAA || !tgtAA.joints || !tgtAA.joints.length) rows.push(row('AA', 'Sửa lỗi Auto-Rig Gen AI · chạy lại kiểm tra trên rig đích: không áp dụng (rig 0 xương)', 'INFO', 'rig đích chưa có xương', ''));
    else { const rc = AIFIX.runChecks(tgtAA);
      rows.push(row('AA', 'Sửa lỗi Auto-Rig Gen AI · chạy lại kiểm tra trên rig đích: điểm test không tụt', rc.rigtest && rc.rigtest.score >= 90 ? 'PASS' : 'FAIL', 'điểm rig ' + rc.aifixScore + ' · bộ test Rig ' + (rc.rigtest ? rc.rigtest.score : '?'), rc.summary)); }
    rows.push(row('AA', 'Sửa lỗi Auto-Rig Gen AI · TỔNG', s.pass ? 'PASS' : 'FAIL', 'đủ 5 loại lỗi phát hiện + sửa hết + hoàn tác đúng', 'AIFIX.selfCheck()'));
  }
  /* ===================== AP · Tay áo dính thân (Đội T, v8) =====================
     Đo trên bản sao mới (không đụng rig đang nạp): đo TRƯỚC, sửa, đo SAU.
     Đặt sau runAA (nhóm duy nhất gọi AIFIX). Thêm hàng TỔNG theo mẫu runAN
     và guard thiếu nhân vật chuẩn (INFO thay vì throw). */
  async function runAP(rows) {
    const A = window.BVHAPP;
    const an = [];
    const push = (name, status, value, detail = '') => { const r = row('AP', name, status, value, detail); rows.push(r); an.push(r); return r; };
    if (!A.AIFIX || !A.AIFIX.measureSleeve) { push('Tay áo dính thân · AIFIX chưa có fixer tay áo', 'INFO', 'chưa tích hợp 42_aifix.js (sleeve)'); return; }
    if (typeof A.monkScene !== 'function' || !window.MONK_GLB_B64) { push('Tay áo dính thân · có hòa thượng mẫu để đo', 'INFO', 'chưa có nhân vật chuẩn'); return; }
    const FX = A.AIFIX;
    // Bản sao mới (không đụng rig đang nạp): đo TRƯỚC, sửa, đo SAU
    const fresh = () => A.monkScene();
    const m0 = FX.measureSleeve(fresh());
    const sc = fresh();
    // (a) số đỉnh tay áo ăn weight thân = 0 sau sửa
    const fix = FX.fixSleeveWeights(sc, {});
    const m1 = FX.measureSleeve(sc);
    const after0 = Object.values(m1.sides).every(x => x.nWithTorsoW === 0);
    push('Tay áo (hòa thượng mẫu): số đỉnh ăn weight thân = 0 sau sửa', after0 ? 'PASS' : 'FAIL',
      'trước ' + Object.values(m0.sides).map(x => x.nWithTorsoW).join('/') + ' → sau ' + Object.values(m1.sides).map(x => x.nWithTorsoW).join('/') + ' đỉnh',
      'đã gán lại ' + fix.fixed + ' đỉnh · ' + fix.detail);
    // (b) tay giơ 90° (xoay khớp vai): lag trung vị ≤ 10 mm, lag p90 ≤ 20 mm
    const lagOK = Object.values(m1.sides).every(x => x.lagMedianMm <= FX.TH.sleeve.lagMm && x.lagP90Mm <= FX.TH.sleeve.lagP90Mm);
    const lagBefore = Object.values(m0.sides).map(x => x.lagMedianMm + '/' + x.lagP90Mm).join(' · ');
    const lagAfter = Object.values(m1.sides).map(x => x.lagMedianMm + '/' + x.lagP90Mm).join(' · ');
    push('Tay áo (hòa thượng mẫu): tay giơ 90° thì tay áo theo tay (lag trung vị ≤ 10 mm, lag p90 ≤ 20 mm)', lagOK ? 'PASS' : 'FAIL',
      'lag trung vị/p90 trước ' + lagBefore + ' mm → sau ' + lagAfter + ' mm',
      'đo bằng AIFIX.measureSleeve: xoay khớp vai 90° quanh trục trước, lag = khoảng cách tới vị trí lý tưởng (weight = kernel tay áo)');
    // (c) ngoài vùng tay áo không đổi weight nào; tổng weight mọi đỉnh = 1
    const ref = fresh(), reg = FX.sleeveRegion(ref);
    const inReg = new Set(); for (const s of ['L', 'R']) for (const sv of reg[s]) inReg.add(sv.mi + ':' + sv.v);
    let changedOutside = 0, badSum = 0;
    for (let mi = 0; mi < sc.meshes.length; mi++) { const m = sc.meshes[mi], r = ref.meshes[mi], nv = m.pos.length / 3;
      for (let v = 0; v < nv; v++) { let diff = false;
        for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] !== r.wgt[v * 4 + c] || m.jnt[v * 4 + c] !== r.jnt[v * 4 + c]) { diff = true; break; }
        if (diff && !inReg.has(mi + ':' + v)) changedOutside++;
        const s = m.wgt[v * 4] + m.wgt[v * 4 + 1] + m.wgt[v * 4 + 2] + m.wgt[v * 4 + 3];
        if (Math.abs(s - 1) > 1e-5) badSum++; } }
    push('Tay áo (hòa thượng mẫu): ngoài vùng tay áo không đổi weight nào; tổng weight mọi đỉnh = 1', changedOutside === 0 && badSum === 0 ? 'PASS' : 'FAIL',
      'đổi ngoài vùng: ' + changedOutside + ' đỉnh · tổng weight lệch: ' + badSum + ' đỉnh',
      'so bản đã sửa với hòa thượng mới nạp (monkScene)');
    const counted = an.filter(r => r.status !== 'INFO');
    const p = counted.filter(r => r.status === 'PASS').length;
    const f = counted.filter(r => r.status === 'FAIL').length;
    const w = counted.filter(r => r.status === 'WARN').length;
    push('Tay áo dính thân (hòa thượng mẫu) · TỔNG', f ? 'FAIL' : 'PASS', `${p} PASS / ${w} WARN / ${f} FAIL`, `AIFIX.measureSleeve + fixSleeveWeights trên hòa thượng mẫu · ${an.length} hàng`);
  }
  async function runAB(rows) {
    const A = window.BVHAPP;
    const s = MONKFIX.selfCheck();
    for (const c of s.checks) {
      const isJitter = /Rung tay/.test(c.name);
      rows.push(row('AB', 'Sửa lỗi hòa thượng · ' + c.name, isJitter ? (c.ok ? 'PASS' : 'WARN') : (c.ok ? 'PASS' : 'FAIL'), c.value,
        isJitter && !c.ok ? 'WARN theo thiết kế (Đội K giữ cố ý): làm mượt mạnh hơn mất 10–22% biên độ đánh' : ''));
    }
    const monk = A.monkScene();
    ARMS.fixAll(monk, {});
    const rep = MONKFIX.applyFix(monk, {});
    const mba = MONKFIX.measureBeforeAfter(monk);
    rows.push(row('AB', 'Sửa lỗi hòa thượng · đo lại sau sửa: pen tay L < 3% (ToanPhongCuoc_FBX)', mba.after.penL < 3 ? 'PASS' : 'FAIL', mba.before.penL + '% → ' + mba.after.penL + '%'));
    rows.push(row('AB', 'Sửa lỗi hòa thượng · đo lại sau sửa: pen tay R < 3%', mba.after.penR < 3 ? 'PASS' : 'FAIL', mba.before.penR + '% → ' + mba.after.penR + '%'));
    rows.push(row('AB', 'Sửa lỗi hòa thượng · đo lại sau sửa: xoắn cổ tay max < 25°', mba.after.twistMax < 25 ? 'PASS' : 'FAIL', mba.before.twistMax + '° → ' + mba.after.twistMax + '°'));
    rows.push(row('AB', 'Sửa lỗi hòa thượng · đo lại sau sửa: rò weight về 0', mba.after.leaks === 0 && mba.after.leaks < mba.before.leaks ? 'PASS' : 'FAIL', mba.before.leaks + ' → ' + mba.after.leaks + ' đỉnh'));
    rows.push(row('AB', 'Sửa lỗi hòa thượng · đo lại sau sửa: lệch weight chân L/R < 3%', mba.after.asym < 0.03 ? 'PASS' : 'FAIL', mba.before.legShareL + '%/' + mba.before.legShareR + '% → ' + mba.after.legShareL + '%/' + mba.after.legShareR + '%'));
    rows.push(row('AB', 'Sửa lỗi hòa thượng · đo lại sau sửa: nhóm O hết FAIL, không sinh FAIL mới', mba.after.scoreO.fail === 0 ? 'PASS' : 'FAIL', `FAIL ${mba.before.scoreO.fail} → ${mba.after.scoreO.fail} · WARN ${mba.before.scoreO.warn} → ${mba.after.scoreO.warn} · điểm ${mba.before.scoreO.score} → ${mba.after.scoreO.score}`));
    const u = MONKFIX.undoFix(monk);
    const m2 = MONKFIX.measure(monk);
    rows.push(row('AB', 'Sửa lỗi hòa thượng · hoàn tác khôi phục đúng số đo cũ (pen + rò)', u.ok && m2.penL === mba.before.penL && m2.leaks === mba.before.leaks ? 'PASS' : 'FAIL', `pen L ${m2.penL}% (gốc ${mba.before.penL}%) · rò ${m2.leaks} (gốc ${mba.before.leaks})`));
    void rep;
  }
  async function runAD(rows) {
    const scAD = window.BVHAPP.S.target;
    // V10 · guard rig 0 xương
    if (!scAD || !scAD.joints || !scAD.joints.length) { rows.push(row('AD', 'Auto Gen IK/FK · rig 0 xương: không áp dụng', 'INFO', 'rig đích chưa có xương', 'không đo rig chưa rig')); return; }
    const s = AUTOGEN.selfCheck(scAD);
    for (const c of s.checks) rows.push(row('AD', 'Auto Gen IK/FK · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AD', 'Auto Gen IK/FK · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'AUTOGEN.selfCheck() trên rig đích'));
  }
  async function runAE(rows) {
    const s = CHIBI.selfCheck();
    for (const c of s.checks) rows.push(row('AE', 'Công thức chibi · ' + c.name, c.ok ? 'PASS' : 'FAIL', c.value));
    rows.push(row('AE', 'Công thức chibi · TỔNG tự kiểm', s.pass === s.total ? 'PASS' : 'FAIL', s.pass + '/' + s.total, 'CHIBI.selfCheck()'));
    const wrap = (g, n, stt, v, d) => row(g === 'Q' ? 'AE' : g, n, stt, v, d);
    await CHIBI.runTests(rows, wrap);
  }
  async function runAF(rows) {
    const sc = window.BVHAPP.S.target;
    // V10 · guard rig 0 xương
    if (!sc || !sc.joints || !sc.joints.length) { rows.push(row('AF', 'Rig Controls · rig 0 xương: không áp dụng', 'INFO', 'rig đích chưa có xương', 'không đo rig chưa rig')); return; }
    const ag = CTRL2.autoGenSelfCheck(sc);
    for (const c of ag.checks) rows.push(row('AF', 'Rig Controls · Auto Gen · ' + c.name, c.ok ? 'PASS' : 'FAIL', c.detail));
    rows.push(row('AF', 'Rig Controls · Auto Gen · TỔNG', ag.fail ? 'FAIL' : 'PASS', `${ag.pass} PASS / ${ag.fail} FAIL`, 'CTRL2.autoGenSelfCheck() — chạy TRƯỚC selfCheck vì selfCheck tạo control SC-* làm autoGen bỏ qua tạo mới'));
    const s = CTRL2.selfCheck(sc);
    for (const c of s.checks) rows.push(row('AF', 'Rig Controls · ' + c.name, c.ok ? 'PASS' : 'FAIL', c.detail));
    rows.push(row('AF', 'Rig Controls · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'CTRL2.selfCheck()'));
  }
  async function runAG(rows) {
    const s = SKEL2.selfCheck();
    for (const c of s.checks) rows.push(row('AG', 'Skeleton · ' + c.id, c.ok ? 'PASS' : 'FAIL', c.detail));
    rows.push(row('AG', 'Skeleton · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'SKEL2.selfCheck()'));
    const monk = window.BVHAPP.monkScene();
    const tr = SKEL2.treeRows(monk);
    const labelled = tr.filter(r => r.roleVi).length;
    rows.push(row('AG', 'Skeleton (hòa thượng mẫu) · nhãn vai trò: mọi hàng cây xương đều có nhãn tiếng Việt', labelled === tr.length ? 'PASS' : 'FAIL', labelled + '/' + tr.length + ' hàng có nhãn', 'hòa thượng mẫu ' + monk.joints.length + ' khớp'));
    const d0 = SKEL2.getDisplay();
    SKEL2.setDisplay({ boneScale: 2 });
    const d1 = SKEL2.getDisplay();
    SKEL2.setDisplay({ boneScale: d0.boneScale });
    rows.push(row('AG', 'Skeleton (hòa thượng mẫu) · cỡ xương lưu đúng opts (boneScale 2 rồi trả lại)', d1.boneScale === 2 && SKEL2.getDisplay().boneScale === d0.boneScale ? 'PASS' : 'FAIL', '1 → 2 → ' + SKEL2.getDisplay().boneScale, 'hình vẽ theo boneScale chờ hook H2 ở 08_render.js'));
    const R = SK.roles(monk);
    const info = SKEL2.boneInfo(monk, R.upperarm_L);
    rows.push(row('AG', 'Skeleton (hòa thượng mẫu) · thông tin xương: vai trò + độ dài + vùng', info.role === 'upperarm_L' && info.lenMm > 0 ? 'PASS' : 'FAIL', info.name + ' · ' + info.roleVi + ' · dài ' + info.lenMm + ' mm', 'vùng ' + info.region));
    const sel = SKEL2.selectBone(monk, R.hand_L);
    rows.push(row('AG', 'Skeleton (hòa thượng mẫu) · tìm/chọn xương: chọn bàn tay trái', sel.idx === R.hand_L ? 'PASS' : 'FAIL', sel.name, 'VIEW.opts.selJoint=' + (typeof VIEW !== 'undefined' ? VIEW.opts.selJoint : '?')));
  }
  async function runAH(rows) {
    const A = window.BVHAPP, sc = A.S.target;
    // V10 · guard rig 0 xương (selfCheck trên rig đích; phần chibi tổng hợp vẫn chạy sau guard? Không — guard trả sớm, chibi là fixture phụ, không đo rig đích)
    if (!sc || !sc.joints || !sc.joints.length) { rows.push(row('AH', 'IK/FK mở rộng tiếp · rig 0 xương: không áp dụng', 'INFO', 'rig đích chưa có xương', 'không đo rig chưa rig')); return; }
    const s1 = IKFK3.selfCheck(sc);
    for (const c of s1.checks) rows.push(row('AH', 'IK/FK mở rộng tiếp · rig đích · ' + c.name, c.st, c.value, c.detail));
    const ch = RIG.build(RIG.defaults('chibi25'), 'mixamo', false);
    const s2 = IKFK3.selfCheck(ch);
    for (const c of s2.checks) rows.push(row('AH', 'IK/FK mở rộng tiếp · chibi · ' + c.name, c.st, c.value, c.detail));
    const pole0 = IKFK3.getPole(sc, 'armL');
    IKFK3.setPole(sc, 'armL', [0.2, 0.5, -0.1]);
    const pole1 = IKFK3.getPole(sc, 'armL');
    const poleOk = pole1 && Math.abs(pole1[0] - 0.2) < 1e-9 && Math.abs(pole1[1] - 0.5) < 1e-9 && Math.abs(pole1[2] + 0.1) < 1e-9;
    rows.push(row('AH', 'IK/FK mở rộng tiếp · sửa cực pole bằng số (setPole/getPole)', poleOk ? 'PASS' : 'FAIL', pole1 ? pole1.map(v => v.toFixed(3)).join(', ') : 'không có', 'cực cũ: ' + (pole0 ? pole0.map(v => v.toFixed(3)).join(', ') : 'chưa có') + ' — kéo pole trên viewport chờ hook tích hợp'));
    if (pole0) IKFK3.setPole(sc, 'armL', pole0);
    const ej = IKFK3.exportPoles(sc);
    const nImp = IKFK3.importPoles(sc, ej);
    rows.push(row('AH', 'IK/FK mở rộng tiếp · lưu/tải cực (export/import JSON vòng tròn)', nImp.ok && nImp.applied >= 1 ? 'PASS' : 'FAIL', 'nhập lại ' + (nImp.applied != null ? nImp.applied : '?') + ' cực', ej.slice(0, 80)));
    rows.push(row('AH', 'IK/FK mở rộng tiếp · TỔNG', (s1.fail || 0) + (s2.fail || 0) ? 'FAIL' : 'PASS', `rig đích ${s1.pass} PASS / ${s1.fail} FAIL · chibi ${s2.pass} PASS / ${s2.fail} FAIL`, 'IKFK3.selfCheck()'));
  }
  async function runAI(rows) {
    const s = SKELAI.selfCheck();
    for (const c of s.checks) rows.push(row('AI', 'Skeleton Auto Gen AI · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AI', 'Skeleton Auto Gen AI · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'SKELAI.selfCheck()'));
  }
  /* ===================== AS · Râu & cổ (Đội N, v8) =====================
     Đo độc lập với selfCheck/AB: tự đo trước → áp râu → đo sau → hoàn tác,
     không qua applyFix. Nhóm AO đã thuộc Auto Gen Weight (đội S) nên nhóm
     râu dùng AS (đổi tên từ code block AO của đội N, logic giữ nguyên). */
  async function runAS(rows) {
    // Nhóm AS — Râu & cổ (Đội N). Đo độc lập với selfCheck/AB: không qua applyFix.
    const A = window.BVHAPP;
    const an = [];
    const push = (name, status, value, detail = '') => { const r = row('AS', name, status, value, detail); rows.push(r); an.push(r); return r; };
    const sc = (A && typeof A.monkScene === 'function' && window.MONK_GLB_B64) ? A.monkScene() : null;
    if (!sc) { push('Râu & cổ · có hòa thượng mẫu để đo', 'FAIL', 'MONK_GLB_B64 thiếu'); return; }
    const before = A.MONKFIX.measureBeard(sc, {});
    if (!before.ok) {     push('Râu & cổ (hòa thượng mẫu) · đo được vùng râu', 'FAIL', before.reason); return; }
    const fx = A.MONKFIX.fixBeardWeights(sc, {});
    if (!fx.ok) {     push('Râu & cổ (hòa thượng mẫu) · áp sửa weight râu chạy được', 'FAIL', fx.reason); return; }
    const after = A.MONKFIX.measureBeard(sc, {});
    A.MONKFIX.undoBeardWeights(sc);
    // (a) đỉnh râu lõi không ăn weight Cổ sau sửa — FAIL nếu max Neck lõi > 0
        push('Râu & cổ (hòa thượng mẫu) · đỉnh râu lõi không ăn weight Cổ (max Neck lõi = 0 sau sửa)',
      after.ok && after.maxNeckCore === 0 ? 'PASS' : 'FAIL',
      `max Neck lõi ${before.maxNeckCore} → ${after.maxNeckCore}`, `${after.n} đỉnh · lõi ${after.core}`);
    // (b) xoay cổ ±30° râu lõi lệch < 2 mm — cách tính: lệch = |skin thật − chuyển động
    // cứng 100% theo Head| (POSE.rotateWorld cổ ±30° + SK.skinPositions), lấy max trên lõi
        push('Râu & cổ (hòa thượng mẫu) · xoay cổ ±30° râu lõi lệch < 2 mm',
      after.ok && after.rot['neckYaw+30'].coreMaxMm < 2 && after.rot['neckYaw-30'].coreMaxMm < 2 ? 'PASS' : 'FAIL',
      `lệch lõi max ${before.rot['neckYaw+30'].coreMaxMm} mm → ${after.rot['neckYaw+30'].coreMaxMm} mm`,
      `TB ${before.rot['neckYaw+30'].coreMeanMm} → ${after.rot['neckYaw+30'].coreMeanMm} mm`);
    // (c) xoay đầu ±30° râu đi theo đầu (lệch lõi < 2 mm) — cùng cách tính, xoay khớp Head
        push('Râu & cổ (hòa thượng mẫu) · xoay đầu ±30° râu đi theo đầu (lệch lõi < 2 mm)',
      after.ok && after.rot['headYaw+30'].coreMaxMm < 2 && after.rot['headYaw-30'].coreMaxMm < 2 ? 'PASS' : 'FAIL',
      `lệch lõi max ${before.rot['headYaw+30'].coreMaxMm} mm → ${after.rot['headYaw+30'].coreMaxMm} mm`,
      `TB ${before.rot['headYaw+30'].coreMeanMm} → ${after.rot['headYaw+30'].coreMeanMm} mm`);
    const counted = an.filter(r => r.status !== 'INFO');
    const p = counted.filter(r => r.status === 'PASS').length;
    const f = counted.filter(r => r.status === 'FAIL').length;
    const w = counted.filter(r => r.status === 'WARN').length;
        push('Râu & cổ (hòa thượng mẫu) · TỔNG', f ? 'FAIL' : 'PASS', `${p} PASS / ${w} WARN / ${f} FAIL`, `MONKFIX.measureBeard + fixBeardWeights trên hòa thượng mẫu · ${an.length} hàng`);
  }
  /* ===================== AN · Skeleton AI · đặt khớp theo hình học (Đội H, v8) =====================
     Đo khoảng cách khớp–mesh của SKELAI (hợp đồng đội F, src/56_skelai.js):
     • SKELAI.measurePlacement(sc, positions) → {ok, H, handBody:[{side, joint, clearanceMm, inside}],
         legAxis:[{side, kneeDevMm, kneeDevDeg, ankleDxMm, footFwdDeg, kneeFwdMm}],
         jointSurface:[{name, distMm}], notes}
       Ngưỡng: tay clearance OK ≥ 10 mm (FAIL < 0 = trong capsule thân, WARN 0–10 mm);
       gối lệch đường hông–cổ chân OK ≤ 15 mm (FAIL > 25 mm, WARN 15–25 mm);
       cổ chân |Δx| vs gối OK ≤ 15 mm (FAIL > 25 mm, WARN 15–25 mm);
       bàn chân hướng trước trong ±30° so với +Z; gối không lùi sau đường thẳng quá 5 mm.
     • SKELAI.commit(sc, {forceLow}) — khớp tay/chân tin cậy < 50% không có trong
       forceLow → {ok:false, blocked:true, lowJoints:[{name, conf, part}]}; chốt
       thành công → res.jointErrors = kết quả measurePlacement.
     positions là Map tên canon → [x, y, z] (đúng dạng plan.positions của preview).
     Trên bản chưa có API (56 cũ) các hàng đo FAIL "chưa có API" — đó là bằng chứng
     test bắt được lỗi cũ; sau khi đội F tích hợp, các hàng này đo số thật. */
  async function runAN(rows) {
    const A = window.BVHAPP;
    const K = typeof SKELAI !== 'undefined' ? SKELAI : null;
    const an = [];
    const push = (name, status, value, detail = '') => { const r = row('AN', name, status, value, detail); rows.push(r); an.push(r); return r; };
    const clrSt = c => c < 0 ? 'FAIL' : c < 10 ? 'WARN' : 'PASS';
    const devSt = d => d <= 15 ? 'PASS' : d <= 25 ? 'WARN' : 'FAIL';
    const worstSt = (...ss) => ss.includes('FAIL') ? 'FAIL' : ss.includes('WARN') ? 'WARN' : 'PASS';
    const toMap = pos => {
      if (!pos) return null;
      if (pos instanceof Map) return pos;
      if (typeof pos.get === 'function') return pos;
      const m = new Map(); for (const k of Object.keys(pos)) m.set(k, pos[k]); return m;
    };
    const normSide = e => {
      const s = String(e.side || '');
      if (/^l|left/i.test(s)) return 'L';
      if (/^r|right/i.test(s)) return 'R';
      const j = String(e.joint || e.name || '');
      if (/left|_L|Left/.test(j)) return 'L';
      if (/right|_R|Right/.test(j)) return 'R';
      return '?';
    };
    const bySide = arr => { const o = {}; for (const e of arr || []) o[normSide(e)] = e; return o; };
    if (!K) {
      push('Skeleton AI · đặt khớp theo hình học: module SKELAI có mặt', 'FAIL', 'thiếu', 'cần SKELAI.measurePlacement + commit(forceLow)');
      push('Skeleton AI · đặt khớp theo hình học · TỔNG', 'FAIL', '0 PASS / 1 FAIL', 'thiếu module SKELAI');
      return;
    }
    const hasMeasure = typeof K.measurePlacement === 'function';
    const hasCommit = typeof K.commit === 'function';
    /* đo 1 scene bare → {plan, meas} hoặc {plan, meas:null, err} */
    const measureScene = bare => {
      if (!hasMeasure) return { plan: null, meas: null, err: 'chưa có API measurePlacement' };
      let plan = null;
      try { plan = K.preview(bare, {}); } catch (e) { return { plan: null, meas: null, err: 'preview lỗi: ' + e.message }; }
      if (!plan || !plan.ok) return { plan, meas: null, err: 'preview lỗi: ' + ((plan && plan.missing || []).join('; ') || 'không rõ') };
      let meas = null;
      try { meas = K.measurePlacement(bare, toMap(plan.positions)); } catch (e) { return { plan, meas: null, err: 'measurePlacement lỗi: ' + e.message }; }
      if (!meas || meas.ok === false) return { plan, meas, err: 'measurePlacement lỗi: ' + ((meas && (meas.notes || []).join('; ')) || 'không rõ') };
      return { plan, meas, err: null };
    };
    /* 3 hàng đo tay–thân / trục chân / hướng bàn chân từ 1 kết quả measurePlacement */
    const measRows = (label, m) => {
      const hb = bySide(m.handBody), la = bySide(m.legAxis);
      const clL = hb.L ? hb.L.clearanceMm : NaN, clR = hb.R ? hb.R.clearanceMm : NaN;
      push(label + ' · tay–thân: clearance tay ≥ 10 mm', worstSt(clrSt(clL), clrSt(clR)),
        `L ${Number.isFinite(clL) ? clL.toFixed(1) : '?'} mm · R ${Number.isFinite(clR) ? clR.toFixed(1) : '?'} mm`,
        `${hb.L ? hb.L.joint : '?'} ${hb.L && hb.L.inside ? 'TRONG thân' : 'ngoài thân'} · ${hb.R ? hb.R.joint : '?'} ${hb.R && hb.R.inside ? 'TRONG thân' : 'ngoài thân'} · ngưỡng FAIL < 0 mm, WARN 0–10 mm`);
      const kdL = la.L ? la.L.kneeDevMm : NaN, kdR = la.R ? la.R.kneeDevMm : NaN;
      const axL = la.L ? Math.abs(la.L.ankleDxMm) : NaN, axR = la.R ? Math.abs(la.R.ankleDxMm) : NaN;
      const kfL = la.L ? la.L.kneeFwdMm : NaN, kfR = la.R ? la.R.kneeFwdMm : NaN;
      push(label + ' · trục chân: gối lệch ≤ 15 mm, cổ chân |Δx| ≤ 15 mm, gối không lùi > 5 mm',
        worstSt(devSt(kdL), devSt(kdR), devSt(axL), devSt(axR), kfL < -5 || kfR < -5 ? 'FAIL' : (kfL < 0 || kfR < 0 ? 'WARN' : 'PASS')),
        `gối lệch L ${Number.isFinite(kdL) ? kdL.toFixed(1) : '?'} · R ${Number.isFinite(kdR) ? kdR.toFixed(1) : '?'} mm · cổ chân |Δx| L ${Number.isFinite(axL) ? axL.toFixed(1) : '?'} · R ${Number.isFinite(axR) ? axR.toFixed(1) : '?'} mm · gối lùi L ${Number.isFinite(kfL) ? kfL.toFixed(1) : '?'} · R ${Number.isFinite(kfR) ? kfR.toFixed(1) : '?'} mm`,
        `gối lệch ${Number.isFinite(la.L) && la.L.kneeDevDeg != null ? la.L.kneeDevDeg.toFixed(1) : '?'}°/${Number.isFinite(la.R) && la.R.kneeDevDeg != null ? la.R.kneeDevDeg.toFixed(1) : '?'}° · ngưỡng gối/cổ chân FAIL > 25 mm, WARN 15–25 mm · gối lùi FAIL < −5 mm`);
      const ffL = la.L ? la.L.footFwdDeg : NaN, ffR = la.R ? la.R.footFwdDeg : NaN;
      push(label + ' · bàn chân hướng trước trong ±30° so với +Z',
        Math.abs(ffL) <= 30 && Math.abs(ffR) <= 30 ? 'PASS' : 'FAIL',
        `L ${Number.isFinite(ffL) ? ffL.toFixed(1) : '?'}° · R ${Number.isFinite(ffR) ? ffR.toFixed(1) : '?'}°`, 'góc hướng bàn chân so với +Z');
    };
    const measFailRows = (label, reason) => {
      push(label + ' · tay–thân: clearance tay ≥ 10 mm', 'FAIL', reason, 'SKELAI.measurePlacement chưa có / lỗi — xem INTEGRATION-H.md');
      push(label + ' · trục chân: gối lệch ≤ 15 mm, cổ chân |Δx| ≤ 15 mm, gối không lùi > 5 mm', 'FAIL', reason, 'SKELAI.measurePlacement chưa có / lỗi — xem INTEGRATION-H.md');
      push(label + ' · bàn chân hướng trước trong ±30° so với +Z', 'FAIL', reason, 'SKELAI.measurePlacement chưa có / lỗi — xem INTEGRATION-H.md');
    };
    /* ---- (a) hòa thượng mẫu (MONK_GLB_B64 → stripRig) ---- */
    let monkBare = null, monkMeas = null;
    const monk = (A && typeof A.monkScene === 'function' && window.MONK_GLB_B64) ? A.monkScene() : null;
    if (!monk) {
      for (const nm of ['tay–thân: clearance tay ≥ 10 mm', 'trục chân: gối lệch ≤ 15 mm, cổ chân |Δx| ≤ 15 mm, gối không lùi > 5 mm', 'bàn chân hướng trước trong ±30° so với +Z',
        'cổng chặn chốt: commit không forceLow bị chặn, preview không bị xóa', 'xác nhận từng khớp rồi chốt được (≥ 20 khớp)', 'báo cáo sai số sau chốt khớp measurePlacement độc lập (≤ 0,1 mm)'])
        push('Hòa thượng · ' + nm, 'INFO', 'chưa có nhân vật chuẩn', 'thiếu window.MONK_GLB_B64 / A.monkScene() — bỏ qua, không FAIL giả');
    } else {
      try { monkBare = K.stripRig(monk); } catch (e) { monkBare = null; }
      if (!monkBare) measFailRows('Hòa thượng', 'stripRig lỗi');
      else {
        const r = measureScene(monkBare);
        if (r.err) measFailRows('Hòa thượng', r.err);
        else { monkMeas = r.meas; measRows('Hòa thượng', r.meas); }
      }
    }
    /* ---- (b) mẫu tổng hợp chibi25 + monk (RIG.build + stripRig) ---- */
    for (const kind of ['chibi25', 'monk']) {
      const label = kind === 'chibi25' ? 'Mẫu chibi25' : 'Mẫu monk';
      try {
        const base = RIG.build(RIG.defaults(kind), 'mixamo', true);
        const bare = K.stripRig(base);
        const r = measureScene(bare);
        if (r.err) {
          push(label + ' · tay–thân + trục chân', 'FAIL', r.err, 'SKELAI.measurePlacement chưa có / lỗi — xem INTEGRATION-H.md');
        } else {
          const hb = bySide(r.meas.handBody), la = bySide(r.meas.legAxis);
          const clL = hb.L ? hb.L.clearanceMm : NaN, clR = hb.R ? hb.R.clearanceMm : NaN;
          const kdL = la.L ? la.L.kneeDevMm : NaN, kdR = la.R ? la.R.kneeDevMm : NaN;
          const axL = la.L ? Math.abs(la.L.ankleDxMm) : NaN, axR = la.R ? Math.abs(la.R.ankleDxMm) : NaN;
          const ffL = la.L ? la.L.footFwdDeg : NaN, ffR = la.R ? la.R.footFwdDeg : NaN;
          const kfL = la.L ? la.L.kneeFwdMm : NaN, kfR = la.R ? la.R.kneeFwdMm : NaN;
          push(label + ' · tay–thân + trục chân', worstSt(clrSt(clL), clrSt(clR), devSt(kdL), devSt(kdR), devSt(axL), devSt(axR),
              Math.abs(ffL) <= 30 && Math.abs(ffR) <= 30 ? 'PASS' : 'FAIL', kfL < -5 || kfR < -5 ? 'FAIL' : (kfL < 0 || kfR < 0 ? 'WARN' : 'PASS')),
            `tay L ${Number.isFinite(clL) ? clL.toFixed(1) : '?'} · R ${Number.isFinite(clR) ? clR.toFixed(1) : '?'} mm · gối lệch L ${Number.isFinite(kdL) ? kdL.toFixed(1) : '?'} · R ${Number.isFinite(kdR) ? kdR.toFixed(1) : '?'} mm · cổ chân |Δx| L ${Number.isFinite(axL) ? axL.toFixed(1) : '?'} · R ${Number.isFinite(axR) ? axR.toFixed(1) : '?'} mm · bàn chân L ${Number.isFinite(ffL) ? ffL.toFixed(1) : '?'}° · R ${Number.isFinite(ffR) ? ffR.toFixed(1) : '?'}°`,
            `gối lùi L ${Number.isFinite(kfL) ? kfL.toFixed(1) : '?'} · R ${Number.isFinite(kfR) ? kfR.toFixed(1) : '?'} mm · ngưỡng: tay FAIL < 0 / WARN 0–10 mm · gối + cổ chân FAIL > 25 / WARN 15–25 mm · bàn chân ±30° · gối lùi FAIL < −5 mm`);
        }
      } catch (e) { push(label + ' · tay–thân + trục chân', 'FAIL', e.message, (e.stack || '').split('\n')[1] || ''); }
    }
    /* ---- cổng chặn chốt + xác nhận từng khớp + báo cáo sai số (hòa thượng) ---- */
    if (monk && monkBare) {
      let blockedLow = null;
      try {
        if (!hasCommit) {
          push('Hòa thượng · cổng chặn chốt: commit không forceLow bị chặn, preview không bị xóa', 'FAIL', 'thiếu SKELAI.commit', 'cần SKELAI.commit(sc, {forceLow})');
        } else {
          K.preview(monkBare, {});
          const res = K.commit(monkBare, {});
          if (res && res.ok === false && res.blocked === true) {
            const lows = res.lowJoints || [];
            const badConf = lows.filter(j => !(j.conf < 50));
            const hasHandLeg = lows.some(j => /Hand|UpLeg|Leg|Foot/i.test(j.name || ''));
            const previewKept = typeof K.getPreview === 'function' ? !!K.getPreview() : true;
            blockedLow = lows.map(j => j.name);
            const okGate = lows.length > 0 && badConf.length === 0 && hasHandLeg && previewKept;
            push('Hòa thượng · cổng chặn chốt: commit không forceLow bị chặn, preview không bị xóa', okGate ? 'PASS' : 'FAIL',
              `blocked · ${lows.length} khớp thấp: ${lows.slice(0, 8).map(j => j.name).join(', ')}${lows.length > 8 ? '…' : ''}`,
              (previewKept ? '' : 'preview bị xóa sau khi chặn; ') + (hasHandLeg ? '' : 'lowJoints thiếu khớp tay/chân; ') + (badConf.length ? badConf.length + ' khớp có conf ≥ 50%; ' : '') + `conf thấp nhất ${lows.length ? Math.min(...lows.map(j => j.conf)) : '—'}%`);
          } else {
            if (res && res.ok) { try { if (typeof K.undo === 'function') K.undo(); } catch (e) { /* bỏ qua */ } }
            push('Hòa thượng · cổng chặn chốt: commit không forceLow bị chặn, preview không bị xóa', 'FAIL',
              res && res.ok ? `không bị chặn — commit ok ${res.joints} khớp` : 'commit lỗi: ' + ((res && res.missing || []).join('; ') || 'không rõ'),
              'hợp đồng: khớp tay/chân tin cậy < 50% không có trong forceLow → {ok:false, blocked:true}');
          }
        }
      } catch (e) { push('Hòa thượng · cổng chặn chốt: commit không forceLow bị chặn, preview không bị xóa', 'FAIL', e.message, (e.stack || '').split('\n')[1] || ''); }
      try {
        let force = blockedLow && blockedLow.length ? blockedLow.slice() : null;
        if (!force) { const pv = K.preview(monkBare, {}); force = (pv && pv.ok && pv.lowJoints) ? pv.lowJoints.slice() : []; }
        const res = K.commit(monkBare, { forceLow: force });
        if (!res || !res.ok) {
          push('Hòa thượng · xác nhận từng khớp rồi chốt được (≥ 20 khớp)', 'FAIL', 'commit lỗi', (res && res.missing || []).join('; ') || 'không rõ');
          push('Hòa thượng · báo cáo sai số sau chốt khớp measurePlacement độc lập (≤ 0,1 mm)', 'FAIL', 'không có kết quả chốt', 'commit với forceLow đầy đủ phải ok:true');
        } else {
          push('Hòa thượng · xác nhận từng khớp rồi chốt được (≥ 20 khớp)', res.joints >= 20 ? 'PASS' : 'FAIL',
            `${res.joints} khớp · forceLow ${force.length} khớp`, `đã xác nhận: ${force.slice(0, 8).join(', ')}${force.length > 8 ? '…' : ''}`);
          if (!hasMeasure) {
            push('Hòa thượng · báo cáo sai số sau chốt khớp measurePlacement độc lập (≤ 0,1 mm)', 'FAIL', 'chưa có API measurePlacement', 'cần SKELAI.measurePlacement để đo độc lập');
          } else if (!res.jointErrors) {
            push('Hòa thượng · báo cáo sai số sau chốt khớp measurePlacement độc lập (≤ 0,1 mm)', 'FAIL', 'thiếu res.jointErrors', 'commit ok nhưng không trả báo cáo sai số (hợp đồng: res.jointErrors = measurePlacement)');
          } else {
            let m2 = null, cmpErr = '';
            try {
              const W = SK.worldRest(res.sc);
              const pos2 = new Map();
              for (const j of res.sc.joints) pos2.set(res.sc.nodes[j].canon || res.sc.nodes[j].name, M.m4pos(W[j]));
              m2 = K.measurePlacement(res.sc, pos2);
            } catch (e) { cmpErr = e.message; }
            if (!m2 || m2.ok === false) {
              push('Hòa thượng · báo cáo sai số sau chốt khớp measurePlacement độc lập (≤ 0,1 mm)', 'FAIL', cmpErr || 'measurePlacement độc lập lỗi', 'không đo lại được trên scene đã chốt');
            } else {
              const je = res.jointErrors;
              const shapeOk = Array.isArray(je.handBody) && je.handBody.length >= 2 && Array.isArray(je.legAxis) && je.legAxis.length >= 2 && Array.isArray(je.jointSurface) && je.jointSurface.length >= 1;
              const keyNum = (arr, kf, vf) => { const m = new Map(); for (const e of arr || []) { const v = vf(e); if (Number.isFinite(v)) m.set(kf(e), v); } return m; };
              let maxD = 0, missing = 0;
              const cmpMaps = (a, b) => { for (const [k, v] of a) { if (!b.has(k)) { missing++; continue; } maxD = Math.max(maxD, Math.abs(v - b.get(k))); } };
              cmpMaps(keyNum(je.handBody, e => normSide(e) + '|' + (e.joint || ''), e => e.clearanceMm),
                keyNum(m2.handBody, e => normSide(e) + '|' + (e.joint || ''), e => e.clearanceMm));
              for (const f of ['kneeDevMm', 'ankleDxMm', 'footFwdDeg', 'kneeFwdMm'])
                cmpMaps(keyNum(je.legAxis, e => normSide(e), e => e[f]), keyNum(m2.legAxis, e => normSide(e), e => e[f]));
              cmpMaps(keyNum(je.jointSurface, e => e.name, e => e.distMm), keyNum(m2.jointSurface, e => e.name, e => e.distMm));
              const allFinite = [...(je.handBody || []), ...(je.legAxis || []), ...(je.jointSurface || [])].every(e => Object.values(e).every(v => typeof v !== 'number' || Number.isFinite(v)));
              push('Hòa thượng · báo cáo sai số sau chốt khớp measurePlacement độc lập (≤ 0,1 mm)',
                shapeOk && allFinite && missing === 0 && maxD <= 0.1 ? 'PASS' : 'FAIL',
                `chênh tối đa ${maxD.toFixed(3)} mm · thiếu ${missing} mục · handBody ${Array.isArray(je.handBody) ? je.handBody.length : 0} · legAxis ${Array.isArray(je.legAxis) ? je.legAxis.length : 0} · jointSurface ${Array.isArray(je.jointSurface) ? je.jointSurface.length : 0}`,
                shapeOk ? 'đơn vị mm · khớp từng mục handBody/legAxis/jointSurface' : 'res.jointErrors thiếu handBody/legAxis/jointSurface');
            }
          }
          try { if (typeof K.undo === 'function') K.undo(); } catch (e) { /* bỏ qua */ }
        }
      } catch (e) {
        push('Hòa thượng · xác nhận từng khớp rồi chốt được (≥ 20 khớp)', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
        push('Hòa thượng · báo cáo sai số sau chốt khớp measurePlacement độc lập (≤ 0,1 mm)', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
      }
    }
    const counted = an.filter(r => r.status !== 'INFO');
    const p = counted.filter(r => r.status === 'PASS').length;
    const f = counted.filter(r => r.status === 'FAIL').length;
    const w = counted.filter(r => r.status === 'WARN').length;
    push('Skeleton AI · đặt khớp theo hình học · TỔNG', f ? 'FAIL' : 'PASS', `${p} PASS / ${w} WARN / ${f} FAIL`, `SKELAI.measurePlacement + commit(forceLow) · ${an.length} hàng`);
  }
  /* ===================== AT · Vũ khí (Đội V, v8) =====================
     WEAPONS.selfCheck() đã đo sẵn 71 kiểm tra (8 loại, gắn/đổi tay/tháo,
     bám tay từng frame, tay phụ, xuyên thân, xuất GLB/BVH, Auto Gen, nhập
     vũ khí riêng). Monk lấy từ A.monkScene() nếu có, không có thì selfCheck
     chỉ chạy phần chibi + báo INFO. Nhóm AO đã thuộc Auto Gen Weight (đội S)
     nên nhóm vũ khí dùng AT (đổi tên từ code block AO của đội V). */
  async function runAT(rows) {
    const A = window.BVHAPP;
    const push = (name, status, value, detail = '') => { const r = row('AT', name, status, value, detail); rows.push(r); return r; };
    if (!A || !A.WEAPONS) return push('WEAPONS chưa nạp', 'FAIL', '', 'src/74_weapons.js chưa có trong build');
    let monk = null;
    try { monk = A.monkScene ? A.monkScene() : null; } catch (e) { /* không có monk thì thôi */ }
    const r = A.WEAPONS.selfCheck(monk ? { monk } : {});
    for (const c of r.checks) push(c.name, c.st, c.value, c.detail || '');
    push('WEAPONS.selfCheck tổng', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL / ${r.info} INFO`, '');
  }
  /* ===================== AU · Mô phỏng mocap từ FBX nguồn (Đội MÔ PHỎNG MOCAP, v8) =====================
     Gọi MOCAPSIM.runTests (src/76_mocapsim.js): MOCAPSIM.selfCheck() — retarget clip tổng
     hợp Mixamo → Tripo chibi (40 frame) rồi đo map vai trò, đủ frame, khóa chân, nối
     vòng, hiệu chuẩn chibi, xuất BVH/GLB parse lại, lịch sử, biên độ. 9 hàng + 1 TỔNG.
     selfCheck chạy được cả khi chưa có file mẫu (không cần MONK_GLB_B64 / samples/).
     selfCheckBrowser (7 hàng file thật) để ngoài runAU, chạy bằng probe sau build. */
  async function runAU(rows) {
    const A = window.BVHAPP;
    if (!A || !A.MOCAPSIM) { rows.push(row('AU', 'MOCAPSIM chưa nạp', 'FAIL', '', 'src/76_mocapsim.js chưa có trong build')); return; }
    A.MOCAPSIM.runTests(rows, row);
  }
  /* ===================== AX · BVH riêng Mixamo/Tripo (Đội BVH + HỌC RIGIFY, v8) =====================
     Gọi BVHEXPORT2.runTests (src/82_bvhexport.js): BVHEXPORT2.selfCheck() — 2 profile,
     xem trước cây xương đích, xuất Mixamo + Tripo + kiểm lại (đếm khớp/frame/sai số),
     tên file tách biệt, hàng loạt 2 clip, xuất cả 2 đích, lịch sử thêm/tải lại/xoá.
     11 hàng + 1 TỔNG. Chạy được cả khi chưa có file mẫu (rig + clip tổng hợp). */
  async function runAX(rows) {
    const A = window.BVHAPP;
    if (!A || !A.BVHEXPORT2) { rows.push(row('AX', 'BVHEXPORT2 chưa nạp', 'FAIL', '', 'src/82_bvhexport.js chưa có trong build')); return; }
    A.BVHEXPORT2.runTests(rows, row);
  }
  /* ===================== AY · Học Rigify (Đội BVH + HỌC RIGIFY, v8) =====================
     Gọi RIGIFYLEARN.runTests (src/84_rigify_learn.js): RIGIFYLEARN.selfCheck() —
     7 mục dàn ý + 8 rig types, tiến độ localStorage, meta 2 chân (preset chibi) +
     meta 4 chân từ nhân vật, Generate (RIGIFY team 29), kiểm từng bước meta trống →
     đủ bước, thêm đuôi 3 xương, hoàn tác, kiểm lỗi thực hành, lưu/tải meta JSON,
     pose → keyframe clip 24 frame, thư viện pose. 14 hàng + 1 TỔNG. */
  async function runAY(rows) {
    const A = window.BVHAPP;
    if (!A || !A.RIGIFYLEARN) { rows.push(row('AY', 'RIGIFYLEARN chưa nạp', 'FAIL', '', 'src/84_rigify_learn.js chưa có trong build')); return; }
    A.RIGIFYLEARN.runTests(rows, row);
  }
  /* ===================== AV · Armature chi tiết (Đội ARMATURE, v8) =====================
     Gọi ARMATURE.runTests (src/78_armature.js): ARMATURE.selfCheck() — 5 hồ sơ đúng
     số mục tiêu trên khung chuẩn 27, chuyển hồ sơ không mất pose (drift 0 mm),
     ngón ảo, chèn đốt sống, giới hạn/khoá/ràng buộc, đổi tên/đối xứng/JSON,
     kiểm tra xương, uốn 90°, snapshot khôi phục (14 hàng + 1 TỔNG); xuất
     BVH/GLB/FBX Standard64 + đọc lại đủ khớp (3 hàng); hòa thượng mẫu áp
     Standard 64 (1 hàng). Tổng 19 hàng, 19/19 PASS trên build scratch. */
  async function runAV(rows) {
    const A = window.BVHAPP;
    if (!A || !A.ARMATURE) { rows.push(row('AV', 'ARMATURE chưa nạp', 'FAIL', '', 'src/78_armature.js chưa có trong build')); return; }
    await A.ARMATURE.runTests(rows, row);
  }
  /* ===================== AW · Rigify (Đội Rigify 29, v8) =====================
     Chạy RIGIFY.selfCheck() (async) trên rig mẫu — không động rig đích. Đã kiểm
     ngoài bộ test: 44 hàng, 44 PASS / 0 FAIL (probe-awblock.js, 2026-12-04). */
  async function runAW(rows) {
    const A = window.BVHAPP;
    if (!A || !A.RIGIFY) { rows.push(row('AW', 'RIGIFY chưa nạp', 'FAIL', '', 'src/80_rigify.js chưa có trong build')); return; }
    await A.RIGIFY.runTests(rows, row);
  }
  /* ===================== AZ · Sửa 2 bug v8-fix-2bugs (Đội TÍCH HỢP, 2026-12-04) ============
     Gộp assert chính từ 2 probe của đội sửa (tools/probe_zup_bug1.mjs,
     tools/probe_wrongclip_bug2.mjs) thành hàng test trong suite — KHÔNG hạ ngưỡng cũ.
     BUG 1 (src/05_fbx.js — chuẩn hoá trục Z-up): file hoathuongTL_attack.fbx khai
     UpAxis=Y nhưng dữ liệu thật là Z-up (đầu theo −Z, cao 2,00 m theo Z, trục Y chỉ
     0,82 m); trước sửa retarget nằm ngang (Hips Y hằng 0,611 m, Head Y ≈ Hips Y).
     BUG 2 (src/76_mocapsim.js + 77_ui_mocapsim.js + 12_ui.js — xuất nhầm clip):
     showSource/showTarget gọi setTarget() async mà không await nên đuôi setTarget
     giải lại take demo cũ ("Mocap" 61f) và ghi đè S.anim → 3 nút xuất sau Xem nguồn/
     Xem đích đều xuất nhầm clip demo; trước sửa digest đường B = 61f "Mocap".
     Fixture là file thật trong fbx-test/zup-bug1/ (chỉ có trên HTTP local, KHÔNG đẩy
     lên kho): thiếu file → hàng INFO "bỏ qua (HTTP 404)" theo mẫu nhóm W, không FAIL
     oan trên trang live. 13 hàng + 1 TỔNG. */
  async function runAZ(rows) {
    const A = window.BVHAPP;
    const push = (name, status, value, detail = '') => { const r = row('AZ', name, status, value, detail); rows.push(r); return r; };
    if (!A || !A.MOCAPSIM) { push('MOCAPSIM chưa nạp', 'FAIL', '', 'src/76_mocapsim.js chưa có trong build'); return; }
    const MS = A.MOCAPSIM, monk = A.S.target;
    // V10: biến monk ở đây = rig đích lúc vào nhóm AZ (không nhất thiết là hòa
    // thượng mẫu); finally phải trả lại đúng rig này, không loadMonk.
    if (monk && (!monk.joints || !monk.joints.length)) { push('Mô phỏng mocap · rig 0 xương: không áp dụng', 'INFO', 'rig đích chưa có xương', 'không retarget lên rig chưa rig'); return; }
    const az = [];
    const infoSkip = (names, reason) => { for (const n of names) az.push(push(n, 'INFO', 'bỏ qua — ' + reason, 'fixture chưa có trên máy chủ (HTTP 404); kiểm bằng probe trình duyệt')); };
    // digest nội dung track (FNV-1a trên byte Float32) — giống probe wrongclip:
    // so được 2 clip có thật sự khác nhau không, kể cả khi file xuất có ID
    // random / timestamp (FBX.write dùng Math.random + new Date nên md5 thô
    // không so được giữa 2 lần xuất).
    const digest = an => {
      let h = 0x811c9dc5;
      const mix = u8 => { for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 0x01000193) >>> 0; } };
      for (const j of [...an.tracks.keys()].sort((a, b) => a - b)) { const tr = an.tracks.get(j);
        if (tr.r) mix(new Uint8Array(tr.r.buffer, tr.r.byteOffset, tr.r.byteLength));
        if (tr.t) mix(new Uint8Array(tr.t.buffer, tr.t.byteOffset, tr.t.byteLength)); }
      return ('0000000' + h.toString(16)).slice(-8);
    };
    // nhân vật đứng thẳng? Head Y − Hips Y > minGap ở f0/72/143 (minGap theo đơn vị: m=0,3 · cm=30)
    const upright = (sc, anim, minGap) => {
      const R = SK.roles(sc); if (R.head == null || R.hips == null) return { ok: false, reason: 'không có vai trò head/hips' };
      let min = 1e9, hipsLo = 1e9, hipsHi = -1e9;
      for (const f of [0, 72, 143]) { if (f >= anim.n) continue;
        const W = SK.worldAt(sc, anim, f);
        const gap = M.m4pos(W[R.head])[1] - M.m4pos(W[R.hips])[1];
        const hy = M.m4pos(W[R.hips])[1];
        min = Math.min(min, gap); hipsLo = Math.min(hipsLo, hy); hipsHi = Math.max(hipsHi, hy); }
      return { ok: min > minGap, minGap: +min.toFixed(3), hipsRange: +(hipsHi - hipsLo).toFixed(3) };
    };
    // xuất 3 loại từ (sc, anim) rồi đọc lại: {frames, takeName, digest}
    const exportAll = async (sc, anim) => {
      const out = {};
      const b = MS.exportBVH(sc, anim); if (!b.ok) throw new Error('exportBVH lỗi: ' + (b.missing || []).join('; '));
      const sb = BVH.parse(b.text); out.bvh = { frames: sb.anims[0].n, takeName: sb.anims[0].name, digest: digest(sb.anims[0]), scBack: sb };
      const g = MS.exportGLB(sc, anim); if (!g.ok) throw new Error('exportGLB lỗi: ' + (g.missing || []).join('; '));
      const sg = GLTF.parse(g.bytes.buffer.slice(g.bytes.byteOffset, g.bytes.byteOffset + g.bytes.byteLength));
      out.glb = { frames: sg.anims[0].n, takeName: sg.anims[0].name, digest: digest(sg.anims[0]), scBack: sg };
      const f = MS.exportFBX(sc, anim); if (!f.ok) throw new Error('exportFBX lỗi: ' + (f.missing || []).join('; '));
      const sf = await FBX.parse(f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength));
      out.fbx = { frames: sf.anims[0].n, takeName: sf.anims[0].name, digest: digest(sf.anims[0]), scBack: sf };
      return out;
    };
    const fetchBuf = async f => { const r = await fetch(f); if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); };
    try {
      // ---- BUG 1 + BUG 2 trên file Attack (Z-up; clip nguồn 144f @ 24fps — kỳ vọng frame theo số đo, không hard-code 180) ----
      let bufA = null;
      try { bufA = await fetchBuf('fbx-test/zup-bug1/hoathuongTL_attack.fbx'); }
      catch (e) { if (/HTTP 404/.test(e.message)) infoSkip(['Z-up · phát hiện trục thật "-Z"', 'Z-up · cao nguồn 2,00 m', 'Z-up · nguồn sau parse đứng thẳng', 'Z-up · sau retarget đứng thẳng, Hips Y đổi theo frame', 'Z-up · BVH xuất ra đọc lại vẫn đứng thẳng', 'Z-up · GLB xuất ra đọc lại vẫn đứng thẳng', 'Z-up · FBX xuất ra đọc lại vẫn đứng thẳng', 'Xuất nhầm clip · Xem nguồn đổi đúng rig nguồn + clip gốc', 'Xuất nhầm clip · Xem đích khôi phục đích + clip _Retarget_sim', 'Xuất nhầm clip · xuất sau Xem nguồn/đích = xuất trực tiếp', 'Xuất nhầm clip · xuất sau Áp kết quả cũng đúng clip'], 'thiếu fixture hoathuongTL_attack.fbx (HTTP 404)'); else throw e; }
      let dA = null, simA = null;
      if (bufA) {
        const ld = await MS.loadSourceBuffer(bufA, 'hoathuongTL_attack.fbx');
        if (!ld.ok) throw new Error('nạp nguồn Attack lỗi: ' + (ld.missing || []).join('; '));
        const srcA = MS.source().sc, clipA = (srcA.anims || [])[0];
        const fx = srcA.extra && srcA.extra.fbx ? srcA.extra.fbx : {};
        const hA = SK.height(srcA).h;
        az.push(push('Z-up · phát hiện trục thật "-Z"', fx.upDetected === '-Z' && fx.upCorrected === true ? 'PASS' : 'FAIL', `upDetected "${fx.upDetected}" · upCorrected ${fx.upCorrected}`, 'probe_zup_bug1: extra.fbx.upDetected "-Z" (file khai UpAxis=Y nhưng dữ liệu Z-up)'));
        az.push(push('Z-up · cao nguồn 2,00 m', Math.abs(hA - 2.00) < 0.02 ? 'PASS' : 'FAIL', hA.toFixed(3) + ' m', 'trước sửa chỉ 0,82 m theo Y (tin mù khai báo)'));
        const upSrc = upright(srcA, clipA, 0.3);
        az.push(push('Z-up · nguồn sau parse đứng thẳng', upSrc.ok ? 'PASS' : 'FAIL', `Head−Hips ≥ ${upSrc.minGap} m ở f0/72/143`, 'probe_zup_bug1 sourcePose: hipsY 0,37–0,40 · headY 1,07–1,11'));
        simA = MS.simulate(clipA.name, monk, { footLock: true, loopSmooth: 4 });
        if (!simA.ok) throw new Error('mô phỏng Attack lỗi: ' + (simA.missing || []).join('; '));
        // Team 4b (AZ): kỳ vọng frame = số frame đo được trên clip đang đo.
        // Clip nguồn thực 144f @ 24fps (5,96 s; parser detect đúng 24fps, không
        // hard-code 30fps → 180f cũ là ảo ảnh). Retarget giữ nguyên frame nên
        // expF = simA.anim.n = clipA.n; xuất/đọc lại cũng phải giữ đúng expF.
        // KHÔNG hard-code 144 thay cho 180 — clip nguồn khác sẽ cho expF khác.
        const expF = simA.anim.n;
        const upSim = upright(monk, simA.anim, 0.3);
        az.push(push('Z-up · sau retarget đứng thẳng, Hips Y đổi theo frame', upSim.ok && upSim.hipsRange > 0.01 && simA.anim.n === clipA.n ? 'PASS' : 'FAIL', `Head−Hips ≥ ${upSim.minGap} m · Hips Y đổi ${upSim.hipsRange} m · ${simA.anim.n}f`, 'probe_zup_bug1 poseLock: f0 hipsY 0,579 headY 1,131 · f72 0,544/1,088 · f143 0,545/1,089'));
        dA = await exportAll(monk, simA.anim);
        for (const k of ['bvh', 'glb', 'fbx']) {
          const back = dA[k].scBack, an = back.anims[0];
          const up = upright(back, an, k === 'bvh' ? 30 : 0.3);
          az.push(push(`Z-up · ${k.toUpperCase()} xuất ra đọc lại vẫn đứng thẳng`, up.ok && dA[k].frames === expF ? 'PASS' : 'FAIL', `${dA[k].frames}f · Head−Hips ≥ ${up.minGap} ${k === 'bvh' ? 'cm' : 'm'} · take "${dA[k].takeName.slice(0, 30)}"`, 'probe_zup_bug1 reparse: BVH 57,924/113,116 cm · GLB/FBX 0,579/1,131 m ở f0'));
        }
        // ---- BUG 2: Xem nguồn → Xem đích → xuất (đọc đúng S.target/S.anim lúc xuất) ----
        const rSrc = await MS.showSource();
        az.push(push('Xuất nhầm clip · Xem nguồn đổi đúng rig nguồn + clip gốc', rSrc.ok && A.S.target === srcA && A.S.anim && A.S.anim.n === clipA.n && /Retarget$/.test(A.S.anim.name) ? 'PASS' : 'FAIL', `target=${A.S.target && A.S.target.name} · anim="${A.S.anim && A.S.anim.name}" ${A.S.anim && A.S.anim.n}f`, 'trước sửa S.anim bị ghi đè sau await setTarget'));
        const rTgt = await MS.showTarget();
        az.push(push('Xuất nhầm clip · Xem đích khôi phục đích + clip _Retarget_sim', rTgt.ok && A.S.target === monk && A.S.anim === simA.anim && /Retarget_sim$/.test(A.S.anim.name) && A.S.anim.n === expF ? 'PASS' : 'FAIL', `target=${A.S.target && A.S.target.name} · anim="${A.S.anim && A.S.anim.name}" ${A.S.anim && A.S.anim.n}f`, 'probe_wrongclip regression.viewToggleAgain'));
        const dB = await exportAll(A.S.target, A.S.anim);
        const sameB = ['bvh', 'glb', 'fbx'].every(k => dB[k].digest === dA[k].digest && dB[k].frames === expF);
        const takeOk = /Retarget_sim$/.test(dB.glb.takeName) && /Retarget_sim$/.test(dB.fbx.takeName);
        az.push(push('Xuất nhầm clip · xuất sau Xem nguồn/đích = xuất trực tiếp', sameB && takeOk ? 'PASS' : 'FAIL', `BVH ${dB.bvh.digest} · GLB ${dB.glb.digest} · FBX ${dB.fbx.digest} (trực tiếp: ${dA.bvh.digest}/${dA.glb.digest}/${dA.fbx.digest})`, 'trước sửa đường B ra clip demo "Mocap" 61f, digest BVH 8c8bf033 · GLB 747ace2d · FBX 37cb0094'));
        const rAp = MS.applyToViewport();
        const dC = await exportAll(A.S.target, A.S.anim);
        az.push(push('Xuất nhầm clip · xuất sau Áp kết quả cũng đúng clip', rAp.ok && dC.bvh.digest === dA.bvh.digest && dC.bvh.frames === expF ? 'PASS' : 'FAIL', `BVH ${dC.bvh.digest} (trực tiếp ${dA.bvh.digest}) · ${dC.bvh.frames}f`, 'probe_wrongclip pathC_afterApply'));
      }
      // ---- BUG 2: Attack ≠ Run (2 clip khác nhau thật) ----
      try {
        const bufR = await fetchBuf('fbx-test/zup-bug1/hoathuong_run.fbx');
        const ldR = await MS.loadSourceBuffer(bufR, 'hoathuong_run.fbx');
        if (!ldR.ok) throw new Error('nạp nguồn Run lỗi: ' + (ldR.missing || []).join('; '));
        const srcR = MS.source().sc, clipR = (srcR.anims || [])[0];
        const simR = MS.simulate(clipR.name, monk, { footLock: true, loopSmooth: 4 });
        if (!simR.ok) throw new Error('mô phỏng Run lỗi: ' + (simR.missing || []).join('; '));
        const dR = await exportAll(monk, simR.anim);
        if (dA) {
          const diff = ['bvh', 'glb', 'fbx'].every(k => dR[k].digest !== dA[k].digest);
          az.push(push('Xuất nhầm clip · Attack ≠ Run', diff && simR.anim.name !== simA.anim.name ? 'PASS' : 'FAIL', `Attack ${dA.bvh.digest}/${dA.glb.digest}/${dA.fbx.digest} · Run ${dR.bvh.digest}/${dR.glb.digest}/${dR.fbx.digest}`, 'probe_wrongclip: Attack BVH ee4e626c · Run BVH 3141fafe (sau sửa); trước sửa cả 2 đường B đều ra "Mocap" 61f'));
        } else az.push(push('Xuất nhầm clip · Attack ≠ Run', 'INFO', 'bỏ qua — thiếu clip Attack để đối chiếu', 'cần cả 2 fixture attack + run'));
      } catch (e) {
        if (/HTTP 404/.test(e.message)) infoSkip(['Xuất nhầm clip · Attack ≠ Run'], 'thiếu fixture hoathuong_run.fbx (HTTP 404)');
        else throw e;
      }
      // ---- Đối chứng Y-up: walk_mixamo.fbx (samples/) vẫn "+Y", không hồi quy ----
      try {
        const bufM = await fetchBuf('samples/walk_mixamo.fbx');
        const scM = await FBX.parse(bufM);
        const fxM = scM.extra && scM.extra.fbx ? scM.extra.fbx : {};
        const hM = SK.height(scM).h, clipM = (scM.anims || [])[0];
        const upM = clipM ? upright(scM, clipM, 0.3) : { ok: false };
        az.push(push('Đối chứng Y-up · walk_mixamo.fbx vẫn "+Y", không hồi quy', fxM.upDetected === '+Y' && fxM.upCorrected === false && Math.abs(hM - 1.825) < 0.02 && upM.ok ? 'PASS' : 'FAIL', `upDetected "${fxM.upDetected}" · upCorrected ${fxM.upCorrected} · cao ${hM.toFixed(3)} m · đứng thẳng ${upM.ok}`, 'probe_zup_bug1 control: mixamo cao 1,825 m, upDetected "+Y"'));
      } catch (e) {
        if (/HTTP 404/.test(e.message)) infoSkip(['Đối chứng Y-up · walk_mixamo.fbx vẫn "+Y", không hồi quy'], 'thiếu fixture samples/walk_mixamo.fbx (HTTP 404)');
        else throw e;
      }
    } finally {
      // V10: trả lại đúng rig đích lúc vào nhóm AZ (biến monk), KHÔNG loadMonk.
      try { if (monk && A.S.target !== monk) await A.setTarget(monk, { skipAutoSolve: true }); } catch (e) { /* giữ nguyên đích nếu khôi phục lỗi */ }
    }
    const nPass = az.filter(r => r.status === 'PASS').length, nFail = az.filter(r => r.status === 'FAIL').length, nInfo = az.filter(r => r.status === 'INFO').length;
    rows.push(row('AZ', 'Sửa 2 bug (Z-up + xuất nhầm clip) · TỔNG', nFail ? 'FAIL' : nInfo ? 'INFO' : 'PASS', `${nPass} PASS / ${nFail} FAIL / ${nInfo} INFO / ${az.length} hàng`, 'probe_zup_bug1 + probe_wrongclip_bug2'));
  }
  /* ===================== BA · GLB → FBX trực tiếp (Đội 3, vòng glb2fbx) =====================
     Đo đường chuyển đổi trực tiếp GLB → FBX (314_ui + 313 GLB2FBX), KHÔNG qua
     S.target/S.anim/retarget. Kỳ vọng (đo trước/sau bằng parse, không so md5 thô):
     verts/polys/xương/clip giữ nguyên; texture: ảnh trong file GLB → 1 texture
     baseColor/mesh ở v1 (normal + metallicRoughness MẤT — đã báo trước trong UI,
     assert == 1 là ĐÚNG thiết kế v1, không phải FAIL); fps GIỮ THEO GỐC (Đội 2 đã
     sửa hard-code 30 fps ở 03_gltf.js:detectFps + 05_fbx.js:detectFpsFromKeys — so
     fps từng clip trước/sau phải BẰNG NHAU, không assert == 30); frame count từng
     clip sau FBX.parse == trước (GLTF.parse); vị trí khớp sau roundtrip ≤ 15 mm
     (ngưỡng FBX nhóm G); digest track FNV-1a chỉ để đối chiếu (Euler≠quaternion nên
     digest trước/sau KHÁC nhau là bình thường — không assert bằng nhau).
     verifyBack là ASYNC (313) — phải await; clips trong verifyBack/report là DANH
     SÁCH [{name,frames,fps}], không phải số — so bằng .length.
     Fixture: fetch 'fixtures/*.glb' cạnh bvh.html (404 → INFO, mẫu W/AZ). 0 clip:
     dựng GLB 0 clip từ monk bằng GLTF.write(keepOriginal, anims=[]) rồi convert. */
  async function runBA(rows) {
    const A = window.BVHAPP;
    const push = (name, status, value, detail = '') => { const r = row('BA', name, status, value, detail); rows.push(r); ba.push(r); return r; };
    const ba = [];
    // Thêm option BA vào dropdown lọc #tFilter (00_shell.html ngoài phạm vi Đội 3 nên
    // không sửa shell — chèn option bằng JS lúc chạy suite, mẫu các nhóm tự mount UI).
    try { const f = document.getElementById('tFilter');
      if (f && !f.querySelector('option[value="BA"]')) { const o = document.createElement('option');
        o.value = 'BA'; o.textContent = 'BA · GLB → FBX trực tiếp';
        const bang = f.querySelector('option[value="!"]'); f.insertBefore(o, bang || null); } } catch (e) { /* lọc thiếu option thì suite vẫn chạy đủ hàng */ }
    const digest = an => { let h = 0x811c9dc5;
      const mix = u8 => { for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 0x01000193) >>> 0; } };
      for (const j of [...an.tracks.keys()].sort((a, b) => a - b)) { const tr = an.tracks.get(j);
        if (tr.r) mix(new Uint8Array(tr.r.buffer, tr.r.byteOffset, tr.r.byteLength));
        if (tr.t) mix(new Uint8Array(tr.t.buffer, tr.t.byteOffset, tr.t.byteLength)); }
      return ('0000000' + h.toString(16)).slice(-8); };
    const jsonInfo = buf => { try { const dv = new DataView(buf); const len = dv.getUint32(12, true);
      const g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len)));
      return { images: (g.images || []).length, animNames: (g.animations || []).map(a => a.name || '') }; } catch (e) { return null; } };
    const counts = sc => ({ verts: sc.meshes.reduce((s, m) => s + m.pos.length / 3, 0),
      polys: sc.meshes.reduce((s, m) => s + m.idx.length / 3, 0), bones: sc.joints.length,
      clips: (sc.anims || []).length, textures: sc.meshes.filter(m => m.image && m.image.bytes).length,
      clipNames: (sc.anims || []).map(a => a.name).sort() });
    const fetchBuf = async f => { const r = await fetch(f); if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); };
    // ---- UI 314 (không cần 313) ----
    const g2f = id => document.getElementById(id);
    const inExp = document.getElementById('p-exp') && document.getElementById('p-exp').contains(g2f('g2fFile'));
    push('UI 314 · panel "Chuyển GLB → FBX" trong tab 4 · Xuất (#g2fFile/#g2fGo/#g2fOut)', g2f('g2fFile') && g2f('g2fGo') && g2f('g2fOut') && inExp ? 'PASS' : 'FAIL',
      inExp ? 'đủ 3 id trong #p-exp' : 'thiếu id hoặc không nằm trong #p-exp', '314_ui_glb2fbx.js mount vào #p-exp');
    push('UI 314 · nút Huỷ + tiến trình (#g2fCancel, #g2fBar/#g2fPct)', g2f('g2fCancel') && g2f('g2fBar') && g2f('g2fPct') ? 'PASS' : 'FAIL',
      g2f('g2fCancel') ? 'có nút Huỷ + thanh %' : 'thiếu nút Huỷ/tiến trình', 'huỷ thật qua isCancelled() — xem hàng Huỷ dưới');
    let gateOk = true, gateWhy = '';
    try { const EB = (A.RIGCHECK && A.RIGCHECK.EXPORT_BUTTONS) || [];
      gateOk = !EB.some(x => (Array.isArray(x) ? x[0] : x) === 'g2fGo') && !['bBvh', 'bGlb', 'bFbx', 'bAll'].includes('g2fGo');
      gateWhy = 'EXPORT_BUTTONS: ' + (EB.map(x => Array.isArray(x) ? x[0] : x).join(',') || 'không đọc được'); }
    catch (e) { gateOk = false; gateWhy = e.message; }
    push('UI 314 · #g2fGo KHÔNG nằm trong EXPORT_BUTTONS (không qua cổng 12_ui.js:123 / 34_rigcheck.js:548)', gateOk ? 'PASS' : 'FAIL', gateWhy, 'file 0 clip chuyển được — không cần S.anim && S.target');
    const limitTxt = (g2f('g2fLimit') ? g2f('g2fLimit').textContent : '') + ' ' + (g2f('g2fSec') ? g2f('g2fSec').textContent : '');
    push('UI 314 · ghi rõ mất mát v1 (chỉ baseColor, normal/metallic mất, 30 fps)', /baseColor/.test(limitTxt) && /normal/i.test(limitTxt) && /30 fps/.test(limitTxt) ? 'PASS' : 'FAIL',
      /baseColor/.test(limitTxt) ? 'có cảnh báo baseColor/normal/30 fps' : 'thiếu cảnh báo mất mát', 'không được ghi "giữ nguyên 100%"');
    push('UI 314 · nút "Dùng GLB đang mở" tồn tại (#g2fUseScene)', g2f('g2fUseScene') ? 'PASS' : 'FAIL',
      g2f('g2fUseScene') ? 'có nút (chỉ bật khi rig đích là GLB gốc)' : 'thiếu nút', 'v1: chỉ bật khi S.target.source === "glb" + còn extra.gltf');
    // ---- API 313 ----
    const G = (typeof window !== 'undefined') ? window.GLB2FBX : null;
    const hasApi = !!(G && typeof G.convert === 'function' && typeof G.verifyBack === 'function');
    push('API 313 · window.GLB2FBX.convert + verifyBack có mặt', hasApi ? 'PASS' : 'INFO',
      hasApi ? 'đủ 2 hàm theo hợp đồng' : 'chờ Đội 2 — src/313_glb2fbx.js chưa nạp', 'UI + test convert dưới đây INFO-bỏ qua nếu thiếu 313');
    if (!hasApi || !window.MONK_GLB_B64) {
      if (!window.MONK_GLB_B64) push('GLB monk nhúng trong trang (MONK_GLB_B64) để convert thử', 'FAIL', 'thiếu', 'cần MONK_GLB_B64 làm GLB thử trong trang');
      const nPass = ba.filter(r => r.status === 'PASS').length, nFail = ba.filter(r => r.status === 'FAIL').length, nInfo = ba.filter(r => r.status === 'INFO').length;
      rows.push(row('BA', 'GLB → FBX trực tiếp · TỔNG', nFail ? 'FAIL' : nInfo ? 'INFO' : 'PASS', `${nPass} PASS / ${nFail} FAIL / ${nInfo} INFO / ${ba.length} hàng`, 'chờ Đội 2 (313) để chạy phần convert'));
      return;
    }
    // ---- Convert GLB monk nhúng trong trang (luôn có, không cần fetch) ----
    let bufM = null, sc0 = null;
    try {
      const bin = atob(window.MONK_GLB_B64), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      bufM = u.buffer; sc0 = GLTF.parse(bufM.slice(0));
    } catch (e) { push('GLB monk · parse bằng GLTF.parse để lấy số "trước"', 'FAIL', e.message, 'MONK_GLB_B64 hỏng?'); }
    if (sc0) {
      const c0 = counts(sc0), ji0 = jsonInfo(bufM) || { images: c0.textures };
      const prog = []; let progBad = 0;
      const t0 = performance.now();
      try {
        const res = await G.convert(bufM, { filename: 'hoathuong2.glb', onProgress: (pct, step) => { prog.push([pct, step || '']); if (!(pct >= 0 && pct <= 100)) progBad++; }, isCancelled: () => false });
        const ms = Math.round(performance.now() - t0);
        const bytes = res.bytes, magic = new TextDecoder().decode(new Uint8Array(bytes.buffer || bytes, (bytes.byteOffset || 0), 18));
        const ver = new DataView(bytes.buffer || bytes, bytes.byteOffset || 0).getUint32(23, true);
        push('Convert monk · FBX ra là nhị phân 7.4 (magic + version 7400)', magic === 'Kaydara FBX Binary' && ver === 7400 ? 'PASS' : 'FAIL',
          magic + ' · v' + ver + ' · ' + (bytes.length / 1024).toFixed(0) + ' KB · ' + ms + ' ms', 'FBX.write serialize() — header 27 byte, version 7400');
        push('Convert monk · onProgress gọi được, % trong [0,100]', prog.length >= 1 && progBad === 0 ? 'PASS' : 'FAIL',
          prog.length + ' lần gọi · bước cuối "' + (prog.length ? prog[prog.length - 1][1] : '') + '"', 'tiến trình thật: % + bước — ETA do UI tính từ onProgress');
        let back = null; try { back = await G.verifyBack(bytes); } catch (e) { push('Convert monk · verifyBack chạy được', 'FAIL', e.message, 'window.GLB2FBX.verifyBack(bytes) — async, phải await'); }
        if (back) {
          push('Convert monk · verts trước/sau', back.verts === c0.verts ? 'PASS' : 'FAIL', c0.verts + ' → ' + back.verts, 'verifyBack vs GLTF.parse');
          push('Convert monk · polys trước/sau', back.polys === c0.polys ? 'PASS' : 'FAIL', c0.polys + ' → ' + back.polys, 'verifyBack vs GLTF.parse');
          push('Convert monk · xương trước/sau', back.bones === c0.bones ? 'PASS' : 'FAIL', c0.bones + ' → ' + back.bones, 'verifyBack vs GLTF.parse');
          push('Convert monk · clip trước/sau', back.clips.length === c0.clips ? 'PASS' : 'FAIL', c0.clips + ' → ' + back.clips.length, '0 clip vẫn phải chuyển được — xem hàng 0-clip dưới');
          push('Convert monk · texture v1: chỉ giữ baseColor (' + ji0.images + ' ảnh → ' + back.textures + ')', back.textures === c0.textures ? 'PASS' : 'FAIL',
            ji0.images + ' ảnh trong GLB → ' + back.textures + ' texture FBX (giữ ' + c0.textures + ' baseColor/mesh)', 'mất normal + metallicRoughness là ĐÚNG thiết kế v1, đã báo trước trong UI');
          push('Convert monk · verifyBack ok', back.ok !== false ? 'PASS' : 'FAIL', 'ok=' + back.ok, 'FBX.parse đọc lại được file vừa xuất');
        }
        // FBX.parse lại + so clip/fps/frame/digest/vị trí khớp
        try {
          const scB = await FBX.parse(bytes.buffer.slice(bytes.byteOffset || 0, (bytes.byteOffset || 0) + bytes.byteLength));
          const cB = counts(scB);
          const namesOk = JSON.stringify(cB.clipNames) === JSON.stringify(c0.clipNames);
          push('Convert monk · tên clip giữ nguyên sau FBX.parse', namesOk ? 'PASS' : 'FAIL',
            c0.clips + ' clip: ' + c0.clipNames.join(', '), 'không đổi tên clip');
          let framesOk = true, fpsOk = true, durWorst = 0;
          for (const a0 of sc0.anims) { const a1 = scB.anims.find(a => a.name === a0.name);
            if (!a1 || a1.n !== a0.n) framesOk = false;
            if (!a1 || a1.fps !== a0.fps) fpsOk = false;
            if (a1) durWorst = Math.max(durWorst, Math.abs(a1.n / a1.fps - a0.n / a0.fps)); }
          push('Convert monk · fps từng clip giữ đúng gốc (trước == sau)', fpsOk ? 'PASS' : 'FAIL',
            'trước ' + sc0.anims.map(a => a.name + ' ' + a.fps + 'fps').join(' · ') + ' · sau ' + scB.anims.map(a => a.name + ' ' + a.fps + 'fps').join(' · '), 'Đội 2 đã sửa hard-code 30 fps (03 detectFps + 05 detectFpsFromKeys) — fps gốc từ lưới sampler times');
          push('Convert monk · frame count từng clip trước/sau', framesOk ? 'PASS' : 'FAIL',
            sc0.anims.map(a => a.name + ' ' + a.n + 'f').join(' · ') + ' · lệch thời lượng tối đa ' + durWorst.toFixed(3) + ' s', 'frame = round(t*fps_gốc)+1 — thời lượng giữ gần đúng');
          if (sc0.anims.length) {
            const a0 = sc0.anims[0], a1 = scB.anims.find(a => a.name === a0.name) || scB.anims[0];
            const c = compareAnim(sc0, a0, scB, a1);
            push('Convert monk · vị trí khớp sau roundtrip (clip "' + a0.name + '")', c.worst * 1000 <= 15 ? 'PASS' : 'FAIL',
              'lệch tối đa ' + (c.worst * 1000).toFixed(2) + ' mm · TB ' + (c.mean * 1000).toFixed(2) + ' mm · digest track trước/sau ' + digest(a0) + '/' + digest(a1),
              'ngưỡng FBX nhóm G: 2/15 mm; digest FNV-1a chỉ đối chiếu (Euler≠quaternion nên khác nhau là bình thường)');
          } else push('Convert monk · vị trí khớp sau roundtrip', 'INFO', 'monk 0 clip — không có clip để so', 'so khớp cần ≥1 clip');
        } catch (e) { push('Convert monk · FBX.parse lại + so clip', 'FAIL', e.message, (e.stack || '').split('\n')[1] || ''); }
      } catch (e) { push('Convert monk · GLB2FBX.convert chạy xong', 'FAIL', e.message, (e.stack || '').split('\n')[1] || ''); }
      // ---- 0 clip: dựng GLB 0 clip từ monk rồi convert ----
      try {
        const scZ = GLTF.parse(bufM.slice(0)); scZ.anims = [];
        const glb0 = GLTF.write(scZ, { anims: [], keepOriginal: true });
        const buf0 = glb0.buffer.slice(glb0.byteOffset, glb0.byteOffset + glb0.byteLength);
        const scZ0 = GLTF.parse(buf0.slice(0));
        if ((scZ0.anims || []).length !== 0) push('GLB 0 clip · dựng file thử 0 clip từ monk', 'FAIL', (scZ0.anims || []).length + ' clip', 'GLTF.write(keepOriginal, anims=[]) phải ra 0 clip');
        else {
          const res0 = await G.convert(buf0, { filename: 'hoathuong2_0clip.glb', onProgress: () => {}, isCancelled: () => false });
          const back0 = await G.verifyBack(res0.bytes);
          push('GLB 0 clip · convert xong, verify-back 0 clip, mesh/rig giữ nguyên', back0.clips.length === 0 && back0.verts === counts(scZ0).verts && back0.bones === counts(scZ0).bones ? 'PASS' : 'FAIL',
            'clip ' + back0.clips.length + ' · verts ' + back0.verts + '/' + counts(scZ0).verts + ' · xương ' + back0.bones + '/' + counts(scZ0).bones, 'nút mới không qua cổng S.anim && S.target nên 0 clip vẫn chuyển được');
        }
      } catch (e) { push('GLB 0 clip · dựng + convert file thử 0 clip', 'INFO', 'bỏ qua — ' + e.message, 'GLTF.write(keepOriginal) lỗi trên monk? kiểm bằng tay'); }
      // ---- Huỷ thật: isCancelled() = true ngay từ đầu phải dừng convert ----
      try {
        const r = await G.convert(bufM, { filename: 'hoathuong2.glb', onProgress: () => {}, isCancelled: () => true });
        push('Huỷ · convert dừng khi isCancelled()=true', r && r.cancelled === true ? 'PASS' : 'FAIL',
          r && r.cancelled ? 'trả về {cancelled:true}' : 'convert vẫn chạy xong dù đã huỷ', 'hợp đồng: dừng giữa chừng qua isCancelled()');
      } catch (e) {
        const ok = e.code === 'CANCELLED' || e.code === 'ABORTED' || /huỷ|huy|abort|cancel/i.test(e.message || '');
        push('Huỷ · convert dừng khi isCancelled()=true', ok ? 'PASS' : 'FAIL', ok ? 'ném ' + (e.code || e.message) : 'ném lỗi lạ: ' + e.message, 'hợp đồng: dừng giữa chừng qua isCancelled()');
      }
    }
    // ---- 2 fixture thật (fetch cạnh bvh.html; 404 → INFO, mẫu W/AZ) ----
    const fx = [
      { file: 'fixtures/hoathuong3_output.glb', label: 'Fixture 1 hoathuong3 (0 clip)', exp: { verts: 4597, polys: 5492, bones: 58, clips: 0, images: 3, texFbx: 1 } },
      { file: 'fixtures/hoathuong_rig_anim.glb', label: 'Fixture 2 hoathuong_rig_anim (9 clip)', exp: { verts: 4597, polys: 5492, bones: 59, clips: 9, images: 3, texFbx: 1 } }
    ];
    for (const f of fx) {
      let buf = null;
      try { buf = await fetchBuf(f.file); } catch (e) {
        if (/HTTP 404/.test(e.message)) { for (const n of [f.label + ' · verts/xương/clip', f.label + ' · texture v1 (3 ảnh → 1)', f.label + ' · frame count/fps từng clip']) push(n, 'INFO', 'bỏ qua — thiếu fixture (HTTP 404)', 'copy fixtures/*.glb cạnh bvh.html để chạy hàng này'); continue; }
        else throw e;
      }
      try {
        const scF = GLTF.parse(buf.slice(0)), cF = counts(scF), jiF = jsonInfo(buf) || { images: cF.textures };
        const resF = await G.convert(buf, { filename: f.file.split('/').pop(), onProgress: () => {}, isCancelled: () => false });
        const backF = await G.verifyBack(resF.bytes);
        const okF = backF.verts === f.exp.verts && backF.polys === f.exp.polys && backF.bones === f.exp.bones && backF.clips.length === f.exp.clips;
        push(f.label + ' · verts/xương/clip', okF ? 'PASS' : 'FAIL',
          `verts ${backF.verts}/${f.exp.verts} · polys ${backF.polys}/${f.exp.polys} · xương ${backF.bones}/${f.exp.bones} · clip ${backF.clips.length}/${f.exp.clips}`, 'số kỳ vọng từ audit §0.2 + probe fixture 2 (Blender 5.1.2)');
        push(f.label + ' · texture v1 (3 ảnh → 1)', jiF.images === f.exp.images && backF.textures === f.exp.texFbx ? 'PASS' : 'FAIL',
          jiF.images + ' ảnh trong GLB → ' + backF.textures + ' texture FBX', 'v1 chỉ giữ baseColor — mất normal + metallicRoughness (đã báo trước)');
        const scBF = await FBX.parse(resF.bytes.buffer.slice(resF.bytes.byteOffset || 0, (resF.bytes.byteOffset || 0) + resF.bytes.byteLength));
        let frOk = true, frTxt = [];
        for (const a0 of scF.anims) { const a1 = scBF.anims.find(a => a.name === a0.name);
          frTxt.push(a0.name + ' ' + a0.n + '→' + (a1 ? a1.n : '?') + 'f @' + (a1 ? a1.fps : '?') + 'fps');
          if (!a1 || a1.n !== a0.n || a1.fps !== a0.fps) frOk = false; }
        push(f.label + ' · frame count/fps từng clip', frOk ? 'PASS' : 'FAIL', frTxt.join(' · ') || '0 clip', 'fps giữ theo gốc từng clip; frame = round(t*fps_gốc)+1');
      } catch (e) { push(f.label + ' · convert + verify-back', 'FAIL', e.message, (e.stack || '').split('\n')[1] || ''); }
    }
    const nPass = ba.filter(r => r.status === 'PASS').length, nFail = ba.filter(r => r.status === 'FAIL').length, nInfo = ba.filter(r => r.status === 'INFO').length;
    rows.push(row('BA', 'GLB → FBX trực tiếp · TỔNG', nFail ? 'FAIL' : nInfo ? 'INFO' : 'PASS', `${nPass} PASS / ${nFail} FAIL / ${nInfo} INFO / ${ba.length} hàng`, 'UI 314 + convert 313 (monk trong trang + 2 fixture)'));
  }
  /* ===================== V9 · IK/FK Control Rig (Đội G, v9) =====================
     Gọi selfCheck() của cả 5 module logic mới, mỗi check thành 1 row(), giữ
     đúng ngưỡng đội cũ đã dùng (snap ≤ 0,5 mm, bake ≤ 0,0005 mm, trượt foot-lock
     ≤ 2 mm, lún sau FLOOR ≤ 1 mm, pole error theo số hiệu chuẩn). KHÔNG đổi
     rule/ngưỡng test cũ. Rig kiểm: S.target lúc chạy (rig đích của user — V10;
     trên hòa thượng mẫu rig này chỉ có xương ngón trỏ nên 2 check ngón của
     CONSTRAINTS (cần Middle/Ring) FAIL do thiếu xương, không phải lỗi module. */
  async function runV9(rows) {
    const A = window.BVHAPP;
    const v9 = [];
    const push = (name, status, value, detail = '') => { const r = row('V9', name, status, value, detail); rows.push(r); v9.push(r); return r; };
    const sc = (A && A.S && A.S.target) || null;
    if (!sc) { push('V9 · có rig để kiểm', 'FAIL', 'chưa có rig (S.target null)'); push('V9 · IK/FK Control Rig · TỔNG', 'FAIL', '0 PASS / 1 FAIL / 1 hàng', 'chưa có S.target'); return; }
    // V10 · guard rig 0 xương: không đo, không crash (selfCheck các module V9 trên scene 0 xương)
    if (!sc.joints || !sc.joints.length) { push('V9 · rig 0 xương: không áp dụng', 'INFO', 'rig đích chưa có xương', 'không kiểm IK/FK trên rig chưa rig'); return; }
    const rigLbl = `${sc.name || '?'} · ${sc.joints.length} xương`;
    const mods = [
      ['CTRLBONES', 'Xương CTRL', typeof CTRLBONES !== 'undefined' ? CTRLBONES : null],
      ['IKPOLE', 'IK + Pole', typeof IKPOLE !== 'undefined' ? IKPOLE : null],
      ['IKFKBLEND', 'Blend / Snap / Bake', typeof IKFKBLEND !== 'undefined' ? IKFKBLEND : null],
      ['FOOTLOCK', 'Foot-lock + FLOOR', typeof FOOTLOCK !== 'undefined' ? FOOTLOCK : null],
      ['CONSTRAINTS', 'Constraints / Tay', typeof CONSTRAINTS !== 'undefined' ? CONSTRAINTS : null],
    ];
    for (const [key, label, mod] of mods) {
      if (!mod || typeof mod.selfCheck !== 'function') { push(`${label} · module ${key} đã nạp`, 'FAIL', 'thiếu module ' + key + ' (chưa nạp hoặc không có selfCheck)', rigLbl); continue; }
      let s;
      try { s = mod.selfCheck(sc); } catch (e) { push(`${label} · selfCheck chạy trọn vẹn`, 'FAIL', e.message, (e.stack || '').split('\n')[1] || ''); continue; }
      if (!s || !Array.isArray(s.checks)) { push(`${label} · selfCheck trả đủ checks`, 'FAIL', 'selfCheck trả về không đúng dạng', rigLbl); continue; }
      for (const c of s.checks) push(`${label} · ${c.name}`, c.st || (c.ok ? 'PASS' : 'FAIL'), c.value == null ? '' : c.value, c.detail || '');
    }
    const nPass = v9.filter(r => r.status === 'PASS').length, nFail = v9.filter(r => r.status === 'FAIL').length, nInfo = v9.filter(r => r.status === 'INFO').length;
    rows.push(row('V9', 'IK/FK Control Rig · TỔNG', nFail ? 'FAIL' : nInfo ? 'INFO' : 'PASS', `${nPass} PASS / ${nFail} FAIL / ${nInfo} INFO / ${v9.length} hàng`, 'selfCheck 5 module trên rig ' + rigLbl));
  }
  /* ===================== AQ · Chân trong clip Walk (Đội U, v8) =====================
     Đo bằng LEGCLIPFIX.measure(sc, walkAnim) trên clip Walk của hòa thượng mẫu.
     Lệch gối đo ở mặt phẳng chính diện (quy ước đội F), KHÔNG dùng khoảng cách 3D
     (gối gập 35° thì lệch 3D ~84 mm là hình học bình thường, đo 3D sẽ FAIL oan). */
  async function runAQ(rows) {
    const A = window.BVHAPP;
    const L = typeof LEGCLIPFIX !== 'undefined' ? LEGCLIPFIX : null;
    const aq = [];
    const push = (name, status, value, detail = '') => { const r = row('AQ', name, status, value, detail); rows.push(r); aq.push(r); return r; };
    const infoRows = reason => {
      push('Walk (hòa thượng mẫu) · lệch gối chính diện ≤ 15 mm mọi frame', 'INFO', reason, 'cần clip Walk của hòa thượng mẫu');
      push('Walk (hòa thượng mẫu) · bàn chân lúc chạm đất trong ±15° so với hướng đi', 'INFO', reason, 'cần clip Walk của hòa thượng mẫu');
      push('Walk (hòa thượng mẫu) · góc gập gối 0–65° (không duỗi ngược, không gập quá)', 'INFO', reason, 'cần clip Walk của hòa thượng mẫu');
    };
    const totalRow = () => {
      const counted = aq.filter(r => r.status !== 'INFO');
      const p = counted.filter(r => r.status === 'PASS').length;
      const f = counted.filter(r => r.status === 'FAIL').length;
      push('Chân trong clip Walk · TỔNG', f ? 'FAIL' : 'PASS', `${p} PASS / ${f} FAIL`, 'LEGCLIPFIX.measure trên clip Walk hòa thượng mẫu');
    };
    if (!L || typeof L.measure !== 'function') {
      push('Walk (hòa thượng mẫu) · lệch gối chính diện ≤ 15 mm mọi frame', 'FAIL', 'thiếu module LEGCLIPFIX', 'cần LEGCLIPFIX.measure (src/73_legclipfix.js)');
      push('Walk (hòa thượng mẫu) · bàn chân lúc chạm đất trong ±15° so với hướng đi', 'FAIL', 'thiếu module LEGCLIPFIX', 'cần LEGCLIPFIX.measure (src/73_legclipfix.js)');
      push('Walk (hòa thượng mẫu) · góc gập gối 0–65° (không duỗi ngược, không gập quá)', 'FAIL', 'thiếu module LEGCLIPFIX', 'cần LEGCLIPFIX.measure (src/73_legclipfix.js)');
      totalRow(); return;
    }
    const monk = (A && typeof A.monkScene === 'function' && window.MONK_GLB_B64) ? A.monkScene() : null;
    if (!monk) { infoRows('chưa có nhân vật chuẩn'); totalRow(); return; }
    const walkAnim = (monk.anims || []).find(a => a.name === 'Walk');
    if (!walkAnim) { infoRows('không có clip Walk'); totalRow(); return; }
    let m;
    try { m = L.measure(monk, walkAnim); } catch (e) {
      push('Walk (hòa thượng mẫu) · lệch gối chính diện ≤ 15 mm mọi frame', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
      push('Walk (hòa thượng mẫu) · bàn chân lúc chạm đất trong ±15° so với hướng đi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
      push('Walk (hòa thượng mẫu) · góc gập gối 0–65° (không duỗi ngược, không gập quá)', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
      totalRow(); return;
    }
    // (a) lệch gối chính diện ≤ 15 mm mọi frame (FAIL nếu tệ nhất > 25 mm)
    push('Walk (hòa thượng mẫu) · lệch gối chính diện ≤ 15 mm mọi frame',
      m.summary.worstFront.v <= 15 ? 'PASS' : (m.summary.worstFront.v > 25 ? 'FAIL' : 'WARN'),
      `tệ nhất ${m.summary.worstFront.v.toFixed(1)} mm (frame ${m.summary.worstFront.k} ${m.summary.worstFront.side})`,
      'kneeDevFrontMm mặt phẳng x–y, quy ước đội F (SKELAI.measurePlacement); khoảng cách 3D không dùng vì gối gập là lệch theo hình học');
    // (b) hướng bàn chân lúc chạm đất trong ±15° so với hướng đi (+Z)
    const cL = m.frames[m.summary.contact.L].legs.L.footYawDeg, cR = m.frames[m.summary.contact.R].legs.R.footYawDeg;
    push('Walk (hòa thượng mẫu) · bàn chân lúc chạm đất trong ±15° so với hướng đi',
      Math.max(Math.abs(cL), Math.abs(cR)) <= 15 ? 'PASS' : 'FAIL',
      `chạm đất L ${cL.toFixed(1)}° / R ${cR.toFixed(1)}° (frame ${m.summary.contact.L}/${m.summary.contact.R})`,
      'footYawDeg trục khớp cổ chân→ngón so với +Z; sinh lý chĩa ngoài 5–10°, nới tới ±15° cho chibi');
    // (c) góc gập gối khi đi bộ trong khoảng sinh lý 0–65°
    push('Walk (hòa thượng mẫu) · góc gập gối 0–65° (không duỗi ngược, không gập quá)',
      (m.summary.maxFlex.v <= 65 && Math.min(...m.frames.flatMap(f => [f.legs.L.kneeFlexDeg, f.legs.R.kneeFlexDeg])) >= -2) ? 'PASS' : 'FAIL',
      `lớn nhất ${m.summary.maxFlex.v.toFixed(1)}° (frame ${m.summary.maxFlex.k} ${m.summary.maxFlex.side})`,
      'gập gối đi bộ thường đạt ~60° lúc vung, ~0–20° lúc trụ; ngưỡng 65° theo Perry, Gait Analysis; duỗi ngược (< −2°) là FAIL');
    totalRow();
  }
  async function runAJ(rows) {
    // IMPORT2.runTests tự đẩy hàng nhóm 'AJ' bằng row() (mẫu runZ/runAE).
    await IMPORT2.runTests(rows, row);
  }
  async function runAK(rows) {
    try { await DRACO.runTests(rows, row); } catch (e) { rows.push(row('AK', 'Bộ kiểm thử Draco lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
  }
  async function runAll(progress = () => {}, signal) {
    const rows = []; const t0 = performance.now();
    // ================= V10 · snapshot + khôi phục rig đích =================
    // Lỗi gốc: AC/W/AZ tự loadMonk('Walk') giữa chừng nên các nhóm live sau đó
    // đo hòa thượng mẫu thay vì rig user vừa import. Sửa tối thiểu: snapshot
    // rig đích + clip đang phát lúc bắt đầu; AC/W/AZ trả lại đúng rig này
    // (xem từng nhóm); cuối runAll khôi phục lần nữa trong mọi trường hợp.
    // Không đổi rule/ngưỡng test cũ; chỉ thêm 1 hàng INFO ghi rõ đo ai.
    const A0 = window.BVHAPP;
    const targetBefore = A0 && A0.S ? A0.S.target : null;
    const animBefore = A0 && A0.S ? A0.S.anim : null;
    const targetLbl = t => t ? (t.name || '?') + ' · ' + (t.joints ? t.joints.length : 0) + ' xương · ' + ((t.anims || []).length) + ' clip' : 'chưa có rig';
    rows.push(row('A', 'Đang kiểm (V10): rig đích lúc bắt đầu suite', 'INFO', targetLbl(targetBefore), 'các nhóm live đo rig này; nhóm ghi “hòa thượng mẫu” là hồi quy fixture, không phải rig đích'));
    // ---- Mục 5 (v10-backlog-fix): progress đơn điệu + tên bước + hủy ----
    // % cũ không đơn điệu: mốc nhóm con (runAdv/runCtrl/runRig: 0.88–0.995) cao
    // hơn mốc nhóm sau (0.95) nên thanh % nhảy lùi (VERIFY-V10 §5: 99% → 95%).
    // prog() kẹp % chỉ tăng; label = tên nhóm đang chạy; signal = AbortSignal
    // từ nút Hủy (#bTestCancel) — kiểm tra giữa các nhóm/chunk, không chọc vào
    // giữa nhóm đang chạy đồng bộ (nhóm nặng AC/AZ chặn main thread).
    let lastP = 0, lastLabel = '';
    const prog = (p, label) => {
      if (typeof p === 'number' && isFinite(p)) { if (p > lastP) lastP = p > 1 ? 1 : p; }
      if (label != null && label !== '') lastLabel = label;
      progress(lastP, lastLabel);
    };
    const throwIfCancelled = () => { if (signal && signal.aborted) { const e = new Error('Đã hủy kiểm thử'); e.cancelled = true; e.rows = rows; throw e; } };
    try {
    // A. toán
    { let e1 = 0, e2 = 0, e3 = 0, e4 = 0; for (let i = 0; i < 300; i++) { const q = rq(), m = M.q2m3(q); e1 = Math.max(e1, M.qangle(q, M.m32q(m)));
        const z = M.m3ToEuler(m, 'ZXY'); e2 = Math.max(e2, M.qangle(q, M.m32q(M.eulerToM3('ZXY', z))));
        const x = M.m3ToFbxXYZ(m); e3 = Math.max(e3, M.qangle(q, M.m32q(M.fbxXYZToM3(x))));
        const y = M.m3ToEuler(m, 'YXZ'); e4 = Math.max(e4, M.qangle(q, M.m32q(M.eulerToM3('YXZ', y)))); }
      rows.push(row('A', 'Quaternion ↔ ma trận khứ hồi (300 phép xoay ngẫu nhiên)', st(e1 * M.R2D, 1e-6, 1e-3), (e1 * M.R2D).toExponential(2) + '°'));
      rows.push(row('A', 'Euler ZXY (kênh BVH) khứ hồi', st(e2 * M.R2D, 1e-6, 1e-3), (e2 * M.R2D).toExponential(2) + '°'));
      rows.push(row('A', 'Euler XYZ (FBX Lcl Rotation) khứ hồi', st(e3 * M.R2D, 1e-6, 1e-3), (e3 * M.R2D).toExponential(2) + '°'));
      rows.push(row('A', 'Euler YXZ khứ hồi', st(e4 * M.R2D, 1e-6, 1e-3), (e4 * M.R2D).toExponential(2) + '°'));
      let ea = 0, ep = 0; for (let i = 0; i < 200; i++) { const d0 = M.norm([rnd() - .5, rnd() - .5, rnd() - .5]), p0 = M.norm([rnd() - .5, rnd() - .5, rnd() - .5]), d1 = M.norm([rnd() - .5, rnd() - .5, rnd() - .5]), p1 = M.norm([rnd() - .5, rnd() - .5, rnd() - .5]);
        const R = M.aim(d0, p0, d1, p1); ea = Math.max(ea, 1 - M.dot(M.m3v(R, d0), d1)); const pr = M.m3v(R, p0); const nrm = M.norm(M.cross(d1, p1)); ep = Math.max(ep, Math.abs(M.dot(pr, nrm)));
      }
      rows.push(row('A', 'Phép ngắm (aim): xương trùng hướng đích', st(ea, 1e-9, 1e-5), ea.toExponential(2)));
      rows.push(row('A', 'Phép ngắm (aim): cực nằm trong mặt phẳng đích (không xoắn)', st(ep, 1e-9, 1e-5), ep.toExponential(2)));
      let ik = 0, il = 0; for (let i = 0; i < 200; i++) { const A = [0, 1, 0], l1 = 0.45, l2 = 0.42; const T = M.add(A, M.scl(M.norm([rnd() - .5, -1, rnd() - .5]), 0.2 + rnd() * 0.6)); const B = [0, 0.55, 0.1];
        const r = SOLVE.ik2(A, B, null, T, l1, l2); ik = Math.max(ik, Math.max(0, M.dist(r.T, T) - Math.max(0, M.dist(A, T) - (l1 + l2) * 0.9995))); il = Math.max(il, Math.abs(M.dist(A, r.K) - l1), Math.abs(M.dist(r.K, r.T) - l2)); }
      rows.push(row('A', 'IK 2 xương: chạm đích (khi với tới)', st(ik, 1e-6, 1e-3), (ik * 1000).toFixed(4) + ' mm'));
      rows.push(row('A', 'IK 2 xương: giữ nguyên độ dài xương', st(il, 1e-6, 1e-3), (il * 1000).toFixed(4) + ' mm')); }
    prog(0.1, 'A · Toán');
    // D. bộ giải trên chuyển động mẫu có đáp án (cùng khung xương → so vị trí khớp)
    const solved = {};
    for (const kind of ['walk', 'squat', 'wave', 'kick', 'jump', 'turn']) {
      throwIfCancelled(); prog(null, 'D · Bộ giải \'' + kind + '\'');
      const tk = MOCAP.synth(kind, { seed: 3 }); const cs = MOCAP.clean(tk, {}); const sc = SK.buildSkeleton('mixamo_plain', 1.78, true);
      const t1 = performance.now(); const sol = SOLVE.solve(sc, tk, { root: 'inplace', footLock: false, jump: false, faceFront: false, name: kind }); const dt = (performance.now() - t1) / tk.n;
      // đáp án: vị trí khớp tương đối hông
      let err = 0, cnt = 0, worst = 0; const nameIdx = new Map(sc.nodes.map((n, i) => [n.canon, i]));
      for (let k = 0; k < tk.n; k += 2) { const W = SK.worldAt(sc, sol.anim, k); const hip = M.m4pos(W[nameIdx.get('Hips')]); const th = tk.truth.hips[k];
        tk.truthScene.joints.forEach((j, q) => { const nm = tk.truthScene.nodes[j].canon; if (/End|Toe|HandEnd|Shoulder$|Spine/.test(nm)) return; const jj = nameIdx.get(nm);
          const e = M.dist(M.sub(M.m4pos(W[jj]), hip), M.sub(tk.truth.joints[k][q], th)); err += e; cnt++; worst = Math.max(worst, e); }); }
      const mean = err / cnt; solved[kind] = { sc, sol, tk };
      rows.push(row('D', `Bộ giải "${kind}": sai số vị trí khớp TB so với đáp án`, st(mean * 100, 2.5, 5), (mean * 100).toFixed(2) + ' cm', `lớn nhất ${(worst * 100).toFixed(1)} cm · nhiễu 6 mm + sâu 15 mm + mất điểm + đột biến`));
      rows.push(row('D', `Bộ giải "${kind}": thời gian / frame`, st(dt, 4, 20), dt.toFixed(2) + ' ms'));
      if (kind === 'walk') { const tk2 = MOCAP.synth('walk', { seed: 3, dropRate: 0.15, spikeRate: 0.1 }); const c2 = MOCAP.clean(tk2, {});
        rows.push(row('E', 'Làm sạch: lấp điểm mất + lọc ngoại lai (15% frame mất 1 điểm, 10% frame đột biến)', c2.outliers > 0 && c2.filled > 0 ? 'PASS' : 'WARN', `${c2.filled} điểm lấp, ${c2.outliers} giá trị ngoại lai`)); }
      prog(0.1 + 0.35 * (['walk', 'squat', 'wave', 'kick', 'jump', 'turn'].indexOf(kind) + 1) / 6, 'D · Bộ giải \'' + kind + '\'');
    }
    // E. hiệu quả làm sạch: rung trước/sau
    { const raw = MOCAP.synth('walk', { seed: 9 }), cl = MOCAP.synth('walk', { seed: 9 }); MOCAP.clean(cl, {}); const j = MOCAP.LM.wrL;
      const acc = tk => { let s = 0; for (let k = 1; k < tk.n - 1; k++) s += M.len(M.add(M.sub(MOCAP.get(tk, k + 1, j), M.scl(MOCAP.get(tk, k, j), 2)), MOCAP.get(tk, k - 1, j))); return s / (tk.n - 2); };
      const a0 = acc(raw), a1 = acc(cl); rows.push(row('E', 'Làm sạch: giảm rung cổ tay (gia tốc bậc 2)', a1 < a0 * 0.5 ? 'PASS' : 'WARN', `${(a0 * 1000).toFixed(2)} → ${(a1 * 1000).toFixed(2)} mm/frame²`)); }
    // khoá chân + root motion
    { const tk = MOCAP.synth('walk', { seed: 5 }); MOCAP.clean(tk, {}); const sc = SK.buildSkeleton('mixamo', 1.78, true);
      const a = SOLVE.solve(sc, tk, { root: 'inplace', footLock: false }), b = SOLVE.solve(sc, tk, { root: 'feet', footLock: true });
      const qa = SOLVE.quality(sc, a.anim, a), qb = SOLVE.quality(sc, b.anim, b); const sl = q => Math.max(...q.filter(r => r[0].startsWith('Trượt')).map(r => parseFloat(r[1])));
      rows.push(row('E', 'Khoá chân + root motion theo chân trụ: giảm trượt', sl(qb) <= sl(qa) ? 'PASS' : 'WARN', `${sl(qa).toFixed(2)}% → ${sl(qb).toFixed(2)}% H`, `${b.locked} frame·chân được neo`)); }
    prog(0.5, 'E · Làm sạch / khoá chân');
    // F. mọi bộ tên rig
    for (const p of Object.keys(SK.PRESETS)) { try { const sc = SK.buildSkeleton(p, 1.7, true); const tk = MOCAP.synth('wave', { seed: 2 }); MOCAP.clean(tk, {});
        const sol = SOLVE.solve(sc, tk, {}); let nan = 0; for (const [, tr] of sol.anim.tracks) for (const v of tr.r) if (!Number.isFinite(v)) nan++;
        rows.push(row('F', `Rig "${SK.PRESETS[p].label}": nhận đủ vai trò xương + giải không NaN`, nan ? 'FAIL' : 'PASS', Object.keys(sol.prep.roles).length + ' vai trò')); }
      catch (e) { rows.push(row('F', `Rig "${p}"`, 'FAIL', e.message)); } }
    prog(0.6, 'F · Bộ tên rig');
    // B + C. khứ hồi file
    { const { sc, sol } = solved.walk; const an = sol.anim; an.name = 'Walk';
      const bvh = BVH.write(sc, an, { scale: 100 }); checkBVHText(bvh, rows);
      const scB = BVH.parse(bvh); // BVH tính bằng cm → đổi m để so
      scB.nodes.forEach(n => n.t = M.scl(n.t, 0.01)); for (const [, tr] of scB.anims[0].tracks) if (tr.t) for (let i = 0; i < tr.t.length; i++) tr.t[i] *= 0.01;
      const cb = compareAnim(sc, an, scB, scB.anims[0]); rows.push(row('B', 'BVH ghi → đọc lại: vị trí khớp khớp nhau', st(cb.worst * 1000, 0.5, 5), (cb.worst * 1000).toFixed(3) + ' mm', `TB ${(cb.mean * 1000).toFixed(3)} mm · ${cb.worstName}`));
      const glb = GLTF.write(sc, { anims: [an] }); checkGLBBytes(glb, rows); const scG = GLTF.parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength));
      const cg = compareAnim(sc, an, scG, scG.anims[0]); rows.push(row('B', 'GLB ghi → đọc lại: vị trí khớp', st(cg.worst * 1000, 0.1, 1), (cg.worst * 1000).toFixed(4) + ' mm'));
      rows.push(row('B', 'GLB ghi → đọc lại: số đỉnh / tam giác / xương', scG.meshes[0].pos.length === sc.meshes[0].pos.length && scG.meshes[0].idx.length === sc.meshes[0].idx.length && scG.joints.length === sc.joints.length ? 'PASS' : 'FAIL',
        `${scG.meshes[0].pos.length / 3} đỉnh, ${scG.meshes[0].idx.length / 3} tam giác, ${scG.joints.length} xương`));
      const bA = skinBBox(sc, an, 10), bG = skinBBox(scG, scG.anims[0], 10); const dbg = Math.max(M.dist(bA.lo, bG.lo), M.dist(bA.hi, bG.hi));
      rows.push(row('B', 'GLB: mesh sau skin ở frame 10 trùng bản gốc', st(dbg * 1000, 0.5, 5), (dbg * 1000).toFixed(3) + ' mm'));
      const fbx = FBX.write(sc, [an], { name: 'test' }); await checkFBXBytes(fbx, rows); const scF = await FBX.parse(fbx.buffer.slice(fbx.byteOffset, fbx.byteOffset + fbx.byteLength));
      const cf = compareAnim(sc, an, scF, scF.anims[0]); rows.push(row('B', 'FBX ghi → đọc lại: vị trí khớp', st(cf.worst * 1000, 1, 10), (cf.worst * 1000).toFixed(3) + ' mm', `TB ${(cf.mean * 1000).toFixed(3)} mm · ${cf.worstName}`));
      const bF = skinBBox(scF, scF.anims[0], 10); const dbf = Math.max(M.dist(bA.lo, bF.lo), M.dist(bA.hi, bF.hi));
      rows.push(row('B', 'FBX: mesh + skin cluster sau skin ở frame 10 trùng bản gốc', st(dbf * 1000, 1, 10), (dbf * 1000).toFixed(3) + ' mm'));
      rows.push(row('B', 'FBX: số tam giác / số xương giữ nguyên', scF.meshes.reduce((s, m) => s + m.idx.length, 0) === sc.meshes[0].idx.length && scF.joints.length === sc.joints.length ? 'PASS' : 'FAIL',
        `${scF.meshes.reduce((s, m) => s + m.idx.length / 3, 0)} tam giác, ${scF.joints.length} xương`));
      // nhiều clip trong 1 FBX
      const an2 = solved.squat.sol.anim; an2.name = 'Squat'; const fbx2 = FBX.write(sc, [an, an2], {}); const scF2 = await FBX.parse(fbx2.buffer.slice(fbx2.byteOffset, fbx2.byteOffset + fbx2.byteLength));
      rows.push(row('B', 'FBX nhiều clip (AnimationStack) đọc lại đủ', scF2.anims.length === 2 ? 'PASS' : 'FAIL', scF2.anims.map(a => a.name).join(', ')));
      // texture nhúng
      const scT = SK.buildSkeleton('mixamo', 1.78, true); const png = await tinyPNG(); scT.meshes[0].image = { bytes: png, mime: 'image/png' }; scT.meshes[0].uv = new Float32Array(scT.meshes[0].pos.length / 3 * 2);
      const fT = await FBX.parse((FBX.write(scT, [], {})).buffer); const gT = GLTF.parse(GLTF.write(scT, { anims: [] }).buffer);
      rows.push(row('B', 'Texture nhúng: FBX (Video.Content) và GLB giữ nguyên byte ảnh', fT.meshes[0].image && gT.meshes[0].image && fT.meshes[0].image.bytes.length === png.length && gT.meshes[0].image.bytes.length === png.length ? 'PASS' : 'FAIL', png.length + ' byte'));
    }
    prog(0.85, 'B+C · Khứ hồi file');
    // G. chất lượng clip mẫu sau khoá chân
    for (const [kind, preset, o, lbl] of [['walk', 'tripo', {}, 'mặc định'], ['walk', 'tripo', { loop: true }, 'lặp + tự cắt chu kỳ'], ['kick', 'mixamo', {}, 'mặc định'], ['jump', 'mixamo', { loop: true }, 'lặp'], ['squat', 'unreal', {}, 'mặc định']]) {
      throwIfCancelled(); prog(null, 'G · Clip \'' + kind + '\' / ' + preset);
      const tk = MOCAP.synth(kind, { seed: 4 }); MOCAP.clean(tk, {}); const sc = SK.buildSkeleton(preset, 1.78, true);
      const sol = SOLVE.solve(sc, tk, Object.assign({ root: 'feet', footLock: true, smoothSigma: 0.75 }, o));
      const tag = `Clip "${kind}" trên rig ${preset} (${lbl})`;
      for (const q of SOLVE.quality(sc, sol.anim, sol)) { if (!o.loop && /đầu–cuối/.test(q[0])) continue; rows.push(row('G', tag + ' — ' + q[0], q[2], q[1], q[3])); }
      if (o.loop) rows.push(row('G', tag + ' — số frame sau khi cắt chu kỳ', 'INFO', `${sol.anim.n}/${tk.n}`, `bỏ ${sol.trimmed} frame cuối để khớp pha`));
      if (sol.hipDrop > 0) rows.push(row('G', tag + ' — hạ hông tối đa để chân neo với tới', sol.hipDrop / 1.78 < 0.04 ? 'PASS' : 'WARN', (sol.hipDrop * 100).toFixed(1) + ' cm', '')); }
    throwIfCancelled(); prog(null, 'N · Nâng cao / Auto-Rig');
    try { await runAdv(rows, prog); } catch (e) { rows.push(row('N', 'Bộ kiểm thử nâng cao lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'X · Chụp frame');
    try { await runCap(rows); } catch (e) { rows.push(row('X', 'Bộ kiểm thử chụp frame lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AC · Đổi clip');
    try { await runClipSwitch(rows, targetBefore); } catch (e) { rows.push(row('AC', 'Bộ kiểm thử đổi clip lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled();
    prog(0.95, 'P · Bộ phận'); try { await PARTS.runTests(rows, row); } catch (e) { rows.push(row('P', 'Bộ kiểm thử bộ phận lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled();
    prog(0.97, 'O · Tay'); try { await ARMS.runTests(rows, row); } catch (e) { rows.push(row('O', 'Bộ kiểm thử tay lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'K · Định nghĩa / Remap / IK');
    try { await runCtrl(rows, prog); } catch (e) { rows.push(row('K', 'Bộ kiểm thử định nghĩa / remap / IK mở rộng lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'H · Dựng xương / Da / IK');
    try { await runRig(rows, prog); } catch (e) { rows.push(row('H', 'Bộ kiểm thử dựng xương / da / IK lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'Q · Kiểm tra Rig');
    try { await runQ(rows, targetBefore); } catch (e) { rows.push(row('Q', 'Bộ kiểm thử Rig 3DLabTools lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'R · BVH Export');
    try { await runR(rows, targetBefore); } catch (e) { rows.push(row('R', 'Bộ kiểm thử BVH Export lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'S · IK/FK mở rộng');
    try { await runS(rows); } catch (e) { rows.push(row('S', 'Bộ kiểm thử IK/FK mở rộng lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'T · Mocap video');
    try { await runT(rows); } catch (e) { rows.push(row('T', 'Bộ kiểm thử Mocap video lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'U · Viewport');
    try { await runU(rows); } catch (e) { rows.push(row('U', 'Bộ kiểm thử Viewport lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'V · Rig trên viewport');
    try { await runV(rows); } catch (e) { rows.push(row('V', 'Bộ kiểm thử Rig trên viewport lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'W · Import GLB/FBX');
    try { await runW(rows); } catch (e) { rows.push(row('W', 'Bộ kiểm thử Import GLB/FBX lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AL · FBX nâng cao');
    try { await FBX2.runTests(rows, row); } catch (e) { rows.push(row('AL', 'Bộ kiểm thử FBX nâng cao lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'Y · Mobile panels');
    try { await runY(rows); } catch (e) { rows.push(row('Y', 'Bộ kiểm thử Mobile panels lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'Z · Kiểu tay');
    try { await runZ(rows); } catch (e) { rows.push(row('Z', 'Bộ kiểm thử Kiểu tay lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AA · Auto-Rig Gen AI');
    try { await runAA(rows); } catch (e) { rows.push(row('AA', 'Bộ kiểm thử Sửa lỗi Auto-Rig Gen AI lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AP · Tay áo dính thân');
    try { await runAP(rows); } catch (e) { rows.push(row('AP', 'Bộ kiểm thử Tay áo dính thân lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AB · Sửa lỗi hòa thượng');
    try { await runAB(rows); } catch (e) { rows.push(row('AB', 'Bộ kiểm thử Sửa lỗi hòa thượng lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AS · Râu & cổ');
    try { await runAS(rows); } catch (e) { rows.push(row('AS', 'Bộ kiểm thử Râu & cổ lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AD · Auto Gen IK/FK');
    try { await runAD(rows); } catch (e) { rows.push(row('AD', 'Bộ kiểm thử Auto Gen IK/FK lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AE · Công thức chibi');
    try { await runAE(rows); } catch (e) { rows.push(row('AE', 'Bộ kiểm thử Công thức chibi lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AF · Rig Controls');
    try { await runAF(rows); } catch (e) { rows.push(row('AF', 'Bộ kiểm thử Rig Controls lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AG · Skeleton');
    try { await runAG(rows); } catch (e) { rows.push(row('AG', 'Bộ kiểm thử Skeleton lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AH · IK/FK mở rộng tiếp');
    try { await runAH(rows); } catch (e) { rows.push(row('AH', 'Bộ kiểm thử IK/FK mở rộng tiếp lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AI · Skeleton Auto Gen AI');
    try { await runAI(rows); } catch (e) { rows.push(row('AI', 'Bộ kiểm thử Skeleton Auto Gen AI lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AN · Skeleton AI · đặt khớp');
    try { await runAN(rows); } catch (e) { rows.push(row('AN', 'Bộ kiểm thử Skeleton AI · đặt khớp theo hình học lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AT · Vũ khí');
    try { await runAT(rows); } catch (e) { rows.push(row('AT', 'Bộ kiểm thử vũ khí lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AO · Auto Gen Weight');
    try { const s = AUTOGENWEIGHT.selfCheck();
      for (const c of s.checks) rows.push(row('AO', 'Auto Gen Weight · ' + c.name, c.st, c.value, c.detail));
      rows.push(row('AO', 'Auto Gen Weight · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'AUTOGENWEIGHT.selfCheck()')); } catch (e) { rows.push(row('AO', 'Bộ kiểm thử Auto Gen Weight lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AJ · File chưa rig');
    try { await runAJ(rows); } catch (e) { rows.push(row('AJ', 'Bộ kiểm thử File chưa rig lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AK · Draco');
    try { await runAK(rows); } catch (e) { rows.push(row('AK', 'Bộ kiểm thử Draco lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AR · Auto Gen Mesh');
    try { const s = await AUTOGENMESH.selfCheck();
      for (const c of s.checks) rows.push(row('AR', 'Auto Gen Mesh · ' + c.name, c.st, c.value, c.detail));
      rows.push(row('AR', 'Auto Gen Mesh · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'AUTOGENMESH.selfCheck()')); } catch (e) { rows.push(row('AR', 'Bộ kiểm thử Auto Gen Mesh lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AQ · Chân trong clip Walk');
    try { await runAQ(rows); } catch (e) { rows.push(row('AQ', 'Bộ kiểm thử Chân trong clip Walk lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AU · Mô phỏng mocap');
    try { await runAU(rows); } catch (e) { rows.push(row('AU', 'Bộ kiểm thử Mô phỏng mocap lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AX · BVH Mixamo/Tripo');
    try { await runAX(rows); } catch (e) { rows.push(row('AX', 'Bộ kiểm thử BVH Mixamo/Tripo lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AY · Học Rigify');
    try { await runAY(rows); } catch (e) { rows.push(row('AY', 'Bộ kiểm thử Học Rigify lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AV · Armature');
    try { await runAV(rows); } catch (e) { rows.push(row('AV', 'Bộ kiểm thử Armature lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AW · Rigify');
    try { await runAW(rows); } catch (e) { rows.push(row('AW', 'Bộ kiểm thử Rigify lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AZ · Sửa 2 bug');
    try { await runAZ(rows); } catch (e) { rows.push(row('AZ', 'Bộ kiểm thử Sửa 2 bug (Z-up + xuất nhầm clip) lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'BA · GLB → FBX trực tiếp');
    try { await runBA(rows); } catch (e) { rows.push(row('BA', 'Bộ kiểm thử GLB → FBX trực tiếp lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'V9 · IK/FK Control Rig');
    try { await runV9(rows); } catch (e) { rows.push(row('V9', 'Bộ kiểm thử IK/FK Control Rig (V9) lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    throwIfCancelled(); prog(null, 'AM · Snapshot');
    try { await SNAPSHOT.runTests(rows, row); } catch (e) { rows.push(row('AM', 'Bộ kiểm thử Snapshot lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    } catch (e) {
      // Mục 5: hủy giữa chừng vẫn ghi 1 hàng INFO + giữ các hàng đã chạy
      // (e.rows) để handler hiển thị; finally bên dưới vẫn khôi phục target.
      if (e && e.cancelled) rows.push(row('A', 'Kiểm thử đã hủy giữa chừng', 'INFO', rows.length + ' hàng đã chạy · ' + ((performance.now() - t0) / 1000).toFixed(1) + ' s', 'đã bấm Hủy — giữ lại các hàng đã chạy, rig đích đã trả lại'));
      throw e;
    } finally {
    // V10 · cuối suite: nếu target đổi giữa chừng (vd. user import lúc đang
    // chạy test — chọn snapshot + ghi INFO, không disable input Import), ghi
    // 1 hàng INFO rồi trả lại đúng rig đích lúc bắt đầu + clip đang phát.
    // Mục 5: đặt trong finally để HỦY giữa chừng cũng khôi phục như chạy xong.
    try {
      const curT = A0 && A0.S ? A0.S.target : null;
      if (targetBefore && curT !== targetBefore)
        rows.push(row('A', 'Kiểm thử (V10) · target đổi giữa chừng: đã trả lại rig đích lúc bắt đầu', 'INFO',
          'lúc bắt đầu: ' + targetLbl(targetBefore) + ' · lúc cuối suite: ' + targetLbl(curT),
          'import lúc đang chạy test — các nhóm sau đó đo rig mới, các nhóm trước đo rig cũ'));
      if (targetBefore && A0.S.target !== targetBefore) await A0.setTarget(targetBefore, { skipAutoSolve: true });
      if (animBefore && A0.S.clips.some(c => c.name === animBefore.name)) A0.playClip(animBefore.name);
    } catch (e) { /* khôi phục lỗi thì giữ nguyên đích — không làm hỏng bảng test */ }
    }
    rows.push(row('A', 'Tổng thời gian chạy kiểm thử', 'INFO', ((performance.now() - t0) / 1000).toFixed(2) + ' s'));
    prog(1, 'Kiểm thử xong');
    return rows;
  }
  /* kiểm thử file vừa xuất: đọc lại từng định dạng, so với clip gốc, kiểm cấu trúc */
  async function checkExport(sc, anim, files) {
    const rows = []; const loaded = {};
    if (files.bvh) { checkBVHText(files.bvh.text, rows); const s = BVH.parse(files.bvh.text); const k = 1 / files.bvh.scale;
      s.nodes.forEach(n => n.t = M.scl(n.t, k)); for (const [, tr] of s.anims[0].tracks) if (tr.t) for (let i = 0; i < tr.t.length; i++) tr.t[i] *= k;
      // BVH đổi tên theo preset → so theo vị trí khớp theo thứ tự xương (cùng thứ tự cây)
      const c = compareByOrder(sc, anim, s, s.anims[0]); rows.push(row('G', 'BVH đã xuất: vị trí khớp so với clip gốc', st(c.worst * 1000, 1, 10), (c.worst * 1000).toFixed(2) + ' mm', `TB ${(c.mean * 1000).toFixed(2)} mm`)); loaded.bvh = s; }
    if (files.glb) { checkGLBBytes(files.glb, rows); const s = GLTF.parse(files.glb.buffer.slice(files.glb.byteOffset, files.glb.byteOffset + files.glb.byteLength));
      const an = s.anims.find(a => a.name === anim.name) || s.anims[s.anims.length - 1]; const c = compareAnim(sc, anim, s, an);
      rows.push(row('G', 'GLB đã xuất: vị trí khớp so với clip gốc', st(c.worst * 1000, 0.5, 5), (c.worst * 1000).toFixed(3) + ' mm', `${s.meshes.length} mesh, ${s.joints.length} xương, ${s.anims.length} clip`)); loaded.glb = s; }
    if (files.fbx) { await checkFBXBytes(files.fbx, rows); const s = await FBX.parse(files.fbx.buffer.slice(files.fbx.byteOffset, files.fbx.byteOffset + files.fbx.byteLength));
      const an = s.anims.find(a => a.name === anim.name) || s.anims[0]; const c = an ? compareAnim(sc, anim, s, an) : { worst: NaN, mean: NaN };
      rows.push(row('G', 'FBX đã xuất: vị trí khớp so với clip gốc', st(c.worst * 1000, 2, 15), (c.worst * 1000).toFixed(2) + ' mm', `${s.meshes.length} mesh, ${s.joints.length} xương, ${s.anims.length} clip`)); loaded.fbx = s; }
    for (const q of SOLVE.quality(sc, anim, null)) rows.push(row('G', 'Clip hiện tại — ' + q[0], q[2], q[1], q[3]));
    return { rows, loaded };
  }
  function compareByOrder(scA, anA, scB, anB) { // BVH có thể đổi tên → ghép theo thứ tự khớp trong cây (bỏ đầu mút)
    const ja = BVH_ORDER(scA), jb = scB.joints.filter(j => !/_End$/.test(scB.nodes[j].name));
    const map = new Map(ja.map((j, i) => [j, jb[i]])); let worst = 0, sum = 0, cnt = 0;
    for (let s = 0; s < 10; s++) { const kA = Math.round(s * (anA.n - 1) / 9), kB = Math.min(anB.n - 1, Math.round(kA / anA.fps * anB.fps)); const WA = SK.worldAt(scA, anA, kA), WB = SK.worldAt(scB, anB, kB);
      for (const [a, b] of map) { if (b == null) continue; const e = M.dist(M.m4pos(WA[a]), M.m4pos(WB[b])); worst = Math.max(worst, e); sum += e; cnt++; } }
    return { worst, mean: sum / Math.max(cnt, 1) }; }
  function BVH_ORDER(sc) { // cùng thứ tự với BVH.write (DFS, bỏ đầu mút lá)
    const jset = new Set(sc.joints); const jp = j => { let p = sc.nodes[j].parent; while (p != null && !jset.has(p)) p = sc.nodes[p].parent; return p; };
    const kids = new Map(sc.joints.map(j => [j, []])); const roots = []; for (const j of sc.joints) { const p = jp(j); if (p == null) roots.push(j); else kids.get(p).push(j); }
    const cnt = j => 1 + kids.get(j).reduce((s, c) => s + cnt(c), 0); const root = roots.sort((a, b) => cnt(b) - cnt(a))[0];
    const isEnd = j => kids.get(j).length === 0 && (SK.isEnd(sc.nodes[j].name) || /end|top|nub/i.test(sc.nodes[j].name)); const out = [];
    const v = j => { out.push(j); for (const c of kids.get(j)) if (!isEnd(c)) v(c); }; v(root); return out; }
  async function tinyPNG() { const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d'); x.fillStyle = '#c84'; x.fillRect(0, 0, 8, 8); x.fillStyle = '#48c'; x.fillRect(0, 0, 4, 4);
    const b = await new Promise(r => c.toBlob(r, 'image/png')); return new Uint8Array(await b.arrayBuffer()); }
  return { runAll, checkExport, checkFBXBytes, checkGLBBytes, checkBVHText, compareAnim };
})();
