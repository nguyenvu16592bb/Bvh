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
   N. Preset rig, module, Smart Rig, ràng buộc, lăn chân, Auto-Rig
   L. IK / FK mở rộng: giới hạn khớp, động lực phụ, trọng tâm, tư thế dựng sẵn, nội suy
   J. IK / FK (2 xương, FABRIK, CCD, nhìn theo, Euler, gương, lan sửa đổi, hoàn tác, lớp IK sống + nướng)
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
  async function runAll(progress = () => {}) {
    const rows = []; const t0 = performance.now();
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
    progress(0.1);
    // D. bộ giải trên chuyển động mẫu có đáp án (cùng khung xương → so vị trí khớp)
    const solved = {};
    for (const kind of ['walk', 'squat', 'wave', 'kick', 'jump', 'turn']) {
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
      progress(0.1 + 0.35 * (['walk', 'squat', 'wave', 'kick', 'jump', 'turn'].indexOf(kind) + 1) / 6);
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
    progress(0.5);
    // F. mọi bộ tên rig
    for (const p of Object.keys(SK.PRESETS)) { try { const sc = SK.buildSkeleton(p, 1.7, true); const tk = MOCAP.synth('wave', { seed: 2 }); MOCAP.clean(tk, {});
        const sol = SOLVE.solve(sc, tk, {}); let nan = 0; for (const [, tr] of sol.anim.tracks) for (const v of tr.r) if (!Number.isFinite(v)) nan++;
        rows.push(row('F', `Rig "${SK.PRESETS[p].label}": nhận đủ vai trò xương + giải không NaN`, nan ? 'FAIL' : 'PASS', Object.keys(sol.prep.roles).length + ' vai trò')); }
      catch (e) { rows.push(row('F', `Rig "${p}"`, 'FAIL', e.message)); } }
    progress(0.6);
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
    progress(0.85);
    // G. chất lượng clip mẫu sau khoá chân
    for (const [kind, preset, o, lbl] of [['walk', 'tripo', {}, 'mặc định'], ['walk', 'tripo', { loop: true }, 'lặp + tự cắt chu kỳ'], ['kick', 'mixamo', {}, 'mặc định'], ['jump', 'mixamo', { loop: true }, 'lặp'], ['squat', 'unreal', {}, 'mặc định']]) {
      const tk = MOCAP.synth(kind, { seed: 4 }); MOCAP.clean(tk, {}); const sc = SK.buildSkeleton(preset, 1.78, true);
      const sol = SOLVE.solve(sc, tk, Object.assign({ root: 'feet', footLock: true, smoothSigma: 0.75 }, o));
      const tag = `Clip "${kind}" trên rig ${preset} (${lbl})`;
      for (const q of SOLVE.quality(sc, sol.anim, sol)) { if (!o.loop && /đầu–cuối/.test(q[0])) continue; rows.push(row('G', tag + ' — ' + q[0], q[2], q[1], q[3])); }
      if (o.loop) rows.push(row('G', tag + ' — số frame sau khi cắt chu kỳ', 'INFO', `${sol.anim.n}/${tk.n}`, `bỏ ${sol.trimmed} frame cuối để khớp pha`));
      if (sol.hipDrop > 0) rows.push(row('G', tag + ' — hạ hông tối đa để chân neo với tới', sol.hipDrop / 1.78 < 0.04 ? 'PASS' : 'WARN', (sol.hipDrop * 100).toFixed(1) + ' cm', '')); }
    try { await runAdv(rows, progress); } catch (e) { rows.push(row('N', 'Bộ kiểm thử nâng cao lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    progress(0.95); try { await PARTS.runTests(rows, row); } catch (e) { rows.push(row('P', 'Bộ kiểm thử bộ phận lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    progress(0.97); try { await ARMS.runTests(rows, row); } catch (e) { rows.push(row('O', 'Bộ kiểm thử tay lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    try { await runCtrl(rows, progress); } catch (e) { rows.push(row('K', 'Bộ kiểm thử định nghĩa / remap / IK mở rộng lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    try { await runRig(rows, progress); } catch (e) { rows.push(row('H', 'Bộ kiểm thử dựng xương / da / IK lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    rows.push(row('A', 'Tổng thời gian chạy kiểm thử', 'INFO', ((performance.now() - t0) / 1000).toFixed(2) + ' s'));
    progress(1);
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
