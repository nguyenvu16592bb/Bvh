"use strict";
/* ===================================================================================
   61_draco.js — Đội B (v8): NHẬP FILE GLB NÉN DRACO (KHR_draco_mesh_compression)
   + phát hiện Meshopt (EXT_meshopt_decoder — chỉ phát hiện, KHÔNG giải mã).

   • Decoder là file 60_draco_decoder.js (decoder JS-only chính thức của three r128,
     copy nguyên văn — KHÔNG nhúng .wasm; wasm là tuỳ chọn qua upload riêng, như
     studio 3D-Model ở commit 028df00a).
   • Trang dùng parser GLB tự viết (03_gltf.js, đọc accessor trực tiếp, KHÔNG hỗ trợ
     Draco) nên đội này KHÔNG sửa 03_gltf.js: giải mã từng primitive nén rồi dựng lại
     buffer GLB đã giải nén (JSON + BIN không còn extension Draco) và đưa vào
     GLTF.parse hiện có — xem INTEGRATION-B.md (nối ở 36_import.js).
   • API chính: DRACO.parseAsync(buf, {onProgress, signal}) → {buffer, stats}.
   • Fail-open: giải mã lỗi → ném lỗi TIẾNG VIỆT rõ ràng, KHÔNG treo, KHÔNG để lại
     rig dở (hàm này chỉ trả buffer hoặc ném lỗi — việc cài rig nằm ở IMPORT).
   • Giới hạn: morph target nén Draco chưa hỗ trợ; Meshopt chưa hỗ trợ (chỉ báo);
     Hủy chỉ cắt được giữa các primitive (giải mã 1 primitive là khối đồng bộ).
   =================================================================================== */
const DRACO = (() => {
  const DRACO_EXT = 'KHR_draco_mesh_compression';
  const MESHOPT_EXT = 'EXT_meshopt_decoder';
  const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const td = new TextDecoder(), te = new TextEncoder();
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const yieldUI = () => new Promise(r => setTimeout(r, 0));

  /* ---------------- đọc khối GLB ---------------- */
  function toArrayBuffer(buf) {
    if (buf instanceof ArrayBuffer) return buf;
    if (buf && buf.buffer instanceof ArrayBuffer) return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    throw new Error('Không đọc được file: dữ liệu không phải ArrayBuffer.');
  }
  function readGLB(buf) {
    const ab = toArrayBuffer(buf), dv = new DataView(ab);
    if (ab.byteLength < 20) throw new Error('Không phải GLB (file quá ngắn, có thể bị cắt dở) — hãy xuất lại file rồi nhập lại.');
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('Không phải GLB (thiếu chữ ký glTF) — file có thể không phải .glb hoặc đã bị hỏng.');
    if (dv.getUint32(4, true) !== 2) throw new Error('File glTF không phải phiên bản 2 — trang chỉ hỗ trợ GLB glTF 2.0.');
    let o = 12, json = null, bin = null;
    while (o + 8 <= ab.byteLength) {
      const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
      if (o + 8 + len > ab.byteLength) throw new Error('File GLB bị cắt dở (khối JSON/BIN khai dài hơn file thật) — hãy xuất lại file rồi nhập lại.');
      if (type === 0x4E4F534A) { try { json = JSON.parse(td.decode(new Uint8Array(ab, o + 8, len))); } catch (e) { throw new Error('Khối JSON của GLB hỏng (không đọc được) — file có thể bị hỏng, hãy xuất lại file rồi nhập lại.'); } }
      else if (type === 0x004E4942) bin = new Uint8Array(ab, o + 8, len);
      o += 8 + len;
    }
    if (!json) throw new Error('GLB thiếu khối JSON — file có thể bị hỏng, hãy xuất lại file rồi nhập lại.');
    return { json, bin, byteLength: ab.byteLength };
  }
  /* Tìm extension theo tên trong toàn bộ JSON (trả về danh sách đường dẫn tìm thấy). */
  function findExtension(json, name, maxPaths = 10) {
    const paths = [];
    const walk = (v, path) => {
      if (paths.length >= maxPaths) return;
      if (v && typeof v === 'object') {
        if (Array.isArray(v)) { v.forEach((x, i) => walk(x, path + '[' + i + ']')); return; }
        for (const k of Object.keys(v)) {
          if (k === name) paths.push(path ? path + '.' + k : k);
          else walk(v[k], path ? path + '.' + k : k);
        }
      }
    };
    walk(json, '');
    return paths;
  }
  /* Thông tin nén của 1 GLB (không ném lỗi với file không phải GLB). */
  function inspect(buf) {
    let parsed;
    try { parsed = readGLB(buf); } catch (e) { return { ok: false, draco: false, meshopt: false, dracoPrimitives: [], meshoptPaths: [], json: null, error: e.message }; }
    const json = parsed.json;
    const dracoPrimitives = [];
    (json.meshes || []).forEach((m, mi) => (m.primitives || []).forEach((p, pi) => {
      const ext = p.extensions && p.extensions[DRACO_EXT];
      if (ext) dracoPrimitives.push({ meshIndex: mi, primIndex: pi, ext });
    }));
    const meshoptPaths = findExtension(json, MESHOPT_EXT);
    return { ok: true, draco: dracoPrimitives.length > 0, meshopt: meshoptPaths.length > 0,
      dracoPrimitives, meshoptPaths, json, error: null };
  }
  function isDraco(buf) { try { return inspect(buf).draco; } catch (e) { return false; } }
  function isMeshopt(buf) { try { return inspect(buf).meshopt; } catch (e) { return false; } }
  function meshoptMessage() {
    return 'File này nén bằng Meshopt (EXT_meshopt_decoder) — trang chưa hỗ trợ giải mã Meshopt, chỉ hỗ trợ Draco. Hãy xuất lại file không nén Meshopt (trong Blender: tắt nén Meshopt, dùng Draco hoặc không nén) rồi nhập lại.';
  }

  /* ---------------- khởi tạo decoder (1 lần, dùng chung) ----------------
     CẢNH BÁO (bẫy thật, đã gặp khi kiểm thử): đối tượng Module của Draco là
     THENABLE (typeof mod.then === 'function' — Emscripten; chính DRACOLoader
     của three cũng ghi chú "Module is Promise-like. Wrap before resolving to
     avoid loop"). Vì vậy KHÔNG BAO GIỜ resolve/reject promise bằng Module thô:
     Promise sẽ gọi mod.then(...) rồi lại resolve bằng chính nó → vòng lặp
     assimilation vô hạn, microtask chiếm hết event loop, timer không chạy nữa
     (trang treo cứng, không báo lỗi). Cách làm: giữ Module trong biến _mod,
     promise chỉ resolve(true); ai cần Module thì đọc qua getModule(). */
  let _mod = null, _initPromise = null;
  function getModule() { return _mod; }
  function ensureDecoder(opts = {}) {
    const timeoutMs = opts.timeoutMs || 30000;
    if (_mod) return Promise.resolve(true);
    if (_initPromise) return _initPromise;
    _initPromise = new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; _initPromise = null;
        reject(new Error('Không khởi tạo được bộ giải mã Draco sau ' + Math.round(timeoutMs / 1000) + ' giây — hãy tải lại trang rồi thử lại.')); } }, timeoutMs);
      const finish = m => { if (done) return; done = true; clearTimeout(timer); _mod = m; resolve(true); };
      const fail = e => { if (done) return; done = true; clearTimeout(timer); _initPromise = null;
        reject(e instanceof Error ? e : new Error('Không khởi tạo được bộ giải mã Draco: ' + e)); };
      try {
        if (typeof DracoDecoderModule !== 'function') throw new Error('Bộ giải mã Draco chưa được nạp (thiếu file 60_draco_decoder.js trong trang) — hãy tải lại trang.');
        const mod = DracoDecoderModule({ onModuleLoaded: m => finish(m || mod) });
        // Dự phòng: runtime JS-only thường đã sẵn sàng đồng bộ ngay sau khi gọi
        // factory (Decoder đã có); nếu onModuleLoaded không bắn thì poll này chốt.
        const t0 = Date.now();
        const poll = () => {
          if (done) return;
          if (mod && typeof mod.Decoder === 'function' && typeof mod.DecoderBuffer === 'function') finish(mod);
          else if (Date.now() - t0 < timeoutMs) setTimeout(poll, 20);
        };
        poll();
      } catch (e) { fail(new Error('Không khởi tạo được bộ giải mã Draco: ' + (e && e.message ? e.message : e))); }
    });
    return _initPromise;
  }
  function status() {
    return { loaded: !!_mod, loading: !!_initPromise && !_mod, decoder: 'JS-only (draco_decoder.js, three r128)', wasm: false,
      note: _mod ? 'Bộ giải mã Draco sẵn sàng.' : 'Bộ giải mã Draco chưa nạp — sẽ tự nạp khi nhập file Draco (không cần file .wasm).' };
  }

  /* ---------------- giải mã 1 primitive ---------------- */
  function dracoDataType(mod, componentType) {
    const map = { 5126: mod.DT_FLOAT32, 5123: mod.DT_UINT16, 5121: mod.DT_UINT8, 5125: mod.DT_UINT32, 5122: mod.DT_INT16, 5120: mod.DT_INT8, 5124: mod.DT_INT32 };
    return map[componentType];
  }
  function decodePrimitive(mod, json, bin, primInfo) {
    const prim = json.meshes[primInfo.meshIndex].primitives[primInfo.primIndex];
    const ext = primInfo.ext;
    if (prim.targets && prim.targets.some(t => t.extensions && t.extensions[DRACO_EXT]))
      throw new Error('morph target nén Draco chưa hỗ trợ — hãy xuất lại file không nén morph target rồi nhập lại.');
    if (!bin) throw new Error('GLB thiếu khối BIN (không có dữ liệu Draco) — file có thể bị hỏng.');
    const bv = (json.bufferViews || [])[ext.bufferView];
    if (!bv) throw new Error('không tìm thấy bufferView Draco (số ' + ext.bufferView + ') — file có thể bị hỏng.');
    const off = bv.byteOffset || 0, len = bv.byteLength;
    if (off + len > bin.length) throw new Error('dữ liệu Draco vượt khỏi khối BIN — file có thể bị cắt dở.');
    const chunk = bin.slice(off, off + len);
    const decoder = new mod.Decoder();
    const dBuf = new mod.DecoderBuffer();
    let geom = null;
    try {
      dBuf.Init(new Int8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength), chunk.byteLength);
      const type = decoder.GetEncodedGeometryType(dBuf);
      if (type === mod.POINT_CLOUD) throw new Error('dữ liệu Draco là point cloud, không phải mesh tam giác — chưa hỗ trợ.');
      if (type !== mod.TRIANGULAR_MESH) throw new Error('dữ liệu Draco không phải mesh tam giác (loại ' + type + ') — file có thể bị hỏng.');
      geom = new mod.Mesh();
      const st = decoder.DecodeBufferToMesh(dBuf, geom);
      if (!st.ok() || geom.ptr === 0) { let m = ''; try { m = st.error_msg(); } catch (e) { /* bỏ qua */ } throw new Error('bộ giải mã Draco báo lỗi' + (m ? ': ' + m : '') + '.'); }
      const nPts = geom.num_points();
      if (!nPts) throw new Error('mesh Draco không có đỉnh nào.');
      const attrs = {};
      for (const sem of Object.keys(ext.attributes || {})) {
        const accIdx = prim.attributes ? prim.attributes[sem] : null;
        if (accIdx == null) continue;   // extension liệt kê thuộc tính không có trong primitive: bỏ qua
        const acc = (json.accessors || [])[accIdx];
        if (!acc) throw new Error('không tìm thấy accessor cho thuộc tính ' + sem + '.');
        const attr = decoder.GetAttributeByUniqueId(geom, ext.attributes[sem]);
        if (!attr || attr.ptr === 0) throw new Error('không tìm thấy thuộc tính ' + sem + ' trong dữ liệu Draco (id ' + ext.attributes[sem] + ').');
        const nComp = attr.num_components();
        if (nComp !== NC[acc.type]) throw new Error('thuộc tính ' + sem + ' có ' + nComp + ' thành phần, khác khai báo glTF (' + acc.type + ').');
        if (acc.count != null && acc.count !== nPts) throw new Error('số đỉnh giải mã được (' + nPts + ') khác số đỉnh khai báo (' + acc.count + ') ở thuộc tính ' + sem + '.');
        const TA = CT[acc.componentType];
        if (!TA) throw new Error('thuộc tính ' + sem + ' dùng componentType lạ (' + acc.componentType + ').');
        const dt = dracoDataType(mod, acc.componentType);
        if (dt == null) throw new Error('không có kiểu dữ liệu Draco cho componentType ' + acc.componentType + '.');
        const numValues = nPts * nComp, byteLength = numValues * TA.BYTES_PER_ELEMENT;
        const ptr = mod._malloc(byteLength);
        try {
          decoder.GetAttributeDataArrayForAllPoints(geom, attr, dt, byteLength, ptr);
          const arr = new TA(mod.HEAPF32.buffer, ptr, numValues).slice();
          attrs[sem] = { array: arr, componentType: acc.componentType, type: acc.type, count: nPts, normalized: !!acc.normalized, min: acc.min, max: acc.max };
        } finally { mod._free(ptr); }
        // Kiểm tra trong khoảng min/max đã khai báo (nếu có) — bắt dữ liệu giải mã hỏng.
        const a = attrs[sem];
        if (a.min && a.max) {
          for (let c = 0; c < nComp; c++) {
            const range = (a.max[c] - a.min[c]) || 1, tol = range * 0.01 + 1e-6;
            for (let v = 0; v < nPts; v++) { const x = a.array[v * nComp + c];
              if (!Number.isFinite(x) || x < a.min[c] - tol || x > a.max[c] + tol) throw new Error('giá trị giải mã của ' + sem + ' nằm ngoài khoảng khai báo — dữ liệu Draco có thể đã hỏng.'); }
          }
        }
      }
      if (!attrs.POSITION) throw new Error('mesh Draco không có thuộc tính POSITION.');
      const nFaces = geom.num_faces();
      const idxLen = nFaces * 3, idxBytes = idxLen * 4;
      const iptr = mod._malloc(idxBytes);
      let indices;
      try { decoder.GetTrianglesUInt32Array(geom, idxBytes, iptr); indices = new Uint32Array(mod.HEAPF32.buffer, iptr, idxLen).slice(); }
      finally { mod._free(iptr); }
      for (let i = 0; i < indices.length; i++) if (indices[i] >= nPts) throw new Error('chỉ số tam giác vượt số đỉnh — dữ liệu Draco có thể đã hỏng.');
      return { attrs, indices, verts: nPts, tris: nFaces };
    } finally {
      try { if (geom) mod.destroy(geom); } catch (e) { /* bỏ qua */ }
      try { mod.destroy(dBuf); } catch (e) { /* bỏ qua */ }
      try { mod.destroy(decoder); } catch (e) { /* bỏ qua */ }
    }
  }

  /* ---------------- dựng lại GLB đã giải nén ----------------
     Giữ nguyên BIN gốc (mọi bufferView/accessor cũ còn hiệu lực: skin IBM,
     animation, ảnh…) rồi nối thêm dữ liệu đã giải mã vào cuối BIN; chỉ viết lại
     attributes/indices của primitive nén và xoá extension Draco. */
  function packGLB(json, binU8) {
    let js = te.encode(JSON.stringify(json));
    const jpad = (4 - js.length % 4) % 4;
    if (jpad) { const t = new Uint8Array(js.length + jpad); t.set(js); t.fill(0x20, js.length); js = t; }
    const blen = binU8 ? binU8.length : 0, total = 12 + 8 + js.length + (blen ? 8 + blen : 0);
    const out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4E4F534A, true); out.set(js, 20);
    if (blen) { const o = 20 + js.length; dv.setUint32(o, blen, true); dv.setUint32(o + 4, 0x004E4942, true); out.set(binU8, o + 8); }
    return out;
  }
  function rebuildGLB(json, bin, decoded) {
    const g = JSON.parse(JSON.stringify(json));
    if ((g.buffers || []).length > 1) throw new Error('file GLB có nhiều hơn 1 buffer — chưa hỗ trợ.');
    const parts = [new Uint8Array(bin)];
    let len = bin.length;
    const views = g.bufferViews || (g.bufferViews = []);
    const accs = g.accessors || (g.accessors = []);
    const addBytes = typed => {
      const pad = (4 - (len % 4)) % 4;
      if (pad) { parts.push(new Uint8Array(pad)); len += pad; }
      const u8 = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
      parts.push(u8);
      views.push({ buffer: 0, byteOffset: len, byteLength: u8.byteLength });
      len += u8.byteLength;
      return views.length - 1;
    };
    const addAccessor = (typed, type, componentType, opts = {}) => {
      const view = addBytes(typed);
      const a = { bufferView: view, componentType, count: typed.length / NC[type], type };
      if (opts.normalized) a.normalized = true;
      if (opts.minmax) {
        const nc = NC[type], mn = new Array(nc).fill(Infinity), mx = new Array(nc).fill(-Infinity);
        for (let i = 0; i < typed.length; i++) { const c = i % nc; mn[c] = Math.min(mn[c], typed[i]); mx[c] = Math.max(mx[c], typed[i]); }
        a.min = mn; a.max = mx;
      }
      accs.push(a);
      return accs.length - 1;
    };
    for (const [key, dec] of decoded) {
      const sep = key.indexOf('/');
      const mi = +key.slice(0, sep), pi = +key.slice(sep + 1);
      const prim = g.meshes[mi].primitives[pi];
      const orig = json.meshes[mi].primitives[pi];
      for (const sem of Object.keys(dec.attrs)) {
        const a = dec.attrs[sem];
        prim.attributes[sem] = addAccessor(a.array, a.type, a.componentType, { normalized: a.normalized, minmax: sem === 'POSITION' });
      }
      // Thuộc tính có trong primitive.attributes nhưng KHÔNG nằm trong extension
      // Draco: giữ nguyên accessor gốc (chỉ được khi nó có bufferView thật).
      for (const sem of Object.keys(orig.attributes || {})) {
        if (dec.attrs[sem]) continue;
        const oa = (json.accessors || [])[orig.attributes[sem]];
        if (!oa || oa.bufferView == null) throw new Error('thuộc tính ' + sem + ' không nằm trong dữ liệu Draco và cũng không có dữ liệu thường — file không đúng chuẩn Draco.');
      }
      let ct = 5125;
      if (orig.indices != null && json.accessors[orig.indices]) ct = json.accessors[orig.indices].componentType;
      let maxIdx = 0;
      for (let i = 0; i < dec.indices.length; i++) if (dec.indices[i] > maxIdx) maxIdx = dec.indices[i];
      if (ct === 5123 && maxIdx >= 65535) ct = 5125;
      const typed = ct === 5123 ? Uint16Array.from(dec.indices) : Uint32Array.from(dec.indices);
      prim.indices = addAccessor(typed, 'SCALAR', ct, {});
      if (prim.extensions) { delete prim.extensions[DRACO_EXT]; if (!Object.keys(prim.extensions).length) delete prim.extensions; }
    }
    for (const k of ['extensionsUsed', 'extensionsRequired']) {
      if (Array.isArray(g[k])) { g[k] = g[k].filter(e => e !== DRACO_EXT); if (!g[k].length) delete g[k]; }
    }
    const total = len + ((4 - len % 4) % 4);
    const outBin = new Uint8Array(total);
    let o = 0;
    for (const p of parts) { outBin.set(p, o); o += p.byteLength; }
    g.buffers = [{ byteLength: outBin.length }];
    return packGLB(g, outBin);
  }

  /* ---------------- API chính ---------------- */
  async function parseAsync(buf, opts = {}) {
    const sig = opts.signal, t0 = now();
    const elapsed = () => (now() - t0) / 1000;
    const report = (pct, label, stage) => {
      if (typeof opts.onProgress !== 'function') return;
      const e = elapsed(), eta = pct > 2 ? e * (100 - pct) / pct : null;
      opts.onProgress({ stage: stage || 'decode', label, pct: Math.round(pct), elapsed: +e.toFixed(1), eta: eta == null ? null : +eta.toFixed(1) });
    };
    const checkAbort = () => {
      if (sig && sig.aborted) { const e = new Error('Đã hủy giải mã Draco — rig cũ giữ nguyên, không có rig dở nào được cài.'); e.code = 'ABORTED'; throw e; }
    };
    checkAbort();
    const { json, bin } = readGLB(buf);
    if (findExtension(json, MESHOPT_EXT).length) throw new Error(meshoptMessage());
    const list = inspect(buf).dracoPrimitives;
    if (!list.length) {
      return { buffer: toArrayBuffer(buf), decoded: false, draco: false, meshopt: false,
        primitives: 0, verts: 0, tris: 0, initMs: 0, decodeMs: 0, totalMs: Math.round(now() - t0),
        note: 'File không nén Draco — giữ nguyên, không cần giải mã.' };
    }
    report(2, 'Đang khởi tạo bộ giải mã Draco…', 'init');
    const tInit = now();
    await ensureDecoder({ timeoutMs: opts.initTimeoutMs || 30000 });
    const mod = _mod;
    if (!mod) throw new Error('Không khởi tạo được bộ giải mã Draco — hãy tải lại trang rồi thử lại.');
    const initMs = Math.round(now() - tInit);
    checkAbort(); await yieldUI();
    const decoded = new Map();
    let verts = 0, tris = 0;
    const tDec = now();
    for (let i = 0; i < list.length; i++) {
      checkAbort();
      report(5 + 85 * i / list.length, 'Đang giải mã mesh ' + (list[i].meshIndex + 1) + ' (primitive ' + (i + 1) + '/' + list.length + ')…', 'decode');
      await yieldUI(); checkAbort();
      let dec;
      try { dec = decodePrimitive(mod, json, bin, list[i]); }
      catch (e) {
        throw new Error('Không giải mã được Draco ở mesh ' + (list[i].meshIndex + 1) + ', primitive ' + (list[i].primIndex + 1) + ': ' + (e && e.message ? e.message : e) + ' — file có thể bị hỏng hoặc cắt dở, hãy xuất lại file rồi nhập lại.');
      }
      decoded.set(list[i].meshIndex + '/' + list[i].primIndex, dec);
      verts += dec.verts; tris += dec.tris;
      report(5 + 85 * (i + 1) / list.length, 'Đã giải mã primitive ' + (i + 1) + '/' + list.length + ' (' + dec.verts + ' đỉnh)…', 'decode');
      await yieldUI(); checkAbort();
    }
    const decodeMs = Math.round(now() - tDec);
    report(92, 'Đang dựng lại file GLB đã giải nén…', 'rebuild');
    await yieldUI(); checkAbort();
    let outBuf;
    try { outBuf = rebuildGLB(json, bin, decoded); }
    catch (e) { throw new Error('Không dựng lại được file GLB sau khi giải mã Draco: ' + (e && e.message ? e.message : e) + ' — file có thể bị hỏng, hãy xuất lại file rồi nhập lại.'); }
    const totalMs = Math.round(now() - t0);
    report(100, 'Giải mã Draco xong (' + verts + ' đỉnh, ' + tris + ' tam giác).', 'done');
    return { buffer: outBuf.buffer, decoded: true, draco: true, meshopt: false,
      primitives: list.length, verts, tris, initMs, decodeMs, totalMs,
      note: 'Đã giải mã ' + list.length + ' primitive Draco (' + verts + ' đỉnh / ' + tris + ' tam giác) trong ' + decodeMs + ' ms.' };
  }

  /* ---------------- fixture thật (Blender 5.1.2 xuất, xem .shot-draco/) ----------------
     Cube 2 m (24 đỉnh, 36 chỉ số): cube_draco.glb (1.140 B, buffer Draco 260 B) và
     cube_skin_draco.glb (1.812 B, 2 xương, buffer Draco 378 B) + ground-truth
     POSITION / NORMAL / TEXCOORD_0 / JOINTS_0 / WEIGHTS_0 từ bản xuất không nén.
     KHÔNG dùng model.glb của user làm fixture. */
  const FIX = {
    cubeGLB: 'Z2xURgIAAAB0BAAAVAMAAEpTT057ImFzc2V0Ijp7ImdlbmVyYXRvciI6Iktocm9ub3MgZ2xURiBCbGVuZGVyIEkvTyB2NS4xLjIwIiwidmVyc2lvbiI6IjIuMCJ9LCJleHRlbnNpb25zVXNlZCI6WyJLSFJfZHJhY29fbWVzaF9jb21wcmVzc2lvbiJdLCJleHRlbnNpb25zUmVxdWlyZWQiOlsiS0hSX2RyYWNvX21lc2hfY29tcHJlc3Npb24iXSwic2NlbmUiOjAsInNjZW5lcyI6W3sibmFtZSI6IlNjZW5lIiwibm9kZXMiOlswXX1dLCJub2RlcyI6W3sibWVzaCI6MCwibmFtZSI6IkN1YmVEcmFjbyIsInRyYW5zbGF0aW9uIjpbMCwxLDBdfV0sIm1lc2hlcyI6W3sibmFtZSI6IkN1YmUiLCJwcmltaXRpdmVzIjpbeyJhdHRyaWJ1dGVzIjp7IlBPU0lUSU9OIjowLCJOT1JNQUwiOjEsIlRFWENPT1JEXzAiOjJ9LCJleHRlbnNpb25zIjp7IktIUl9kcmFjb19tZXNoX2NvbXByZXNzaW9uIjp7ImJ1ZmZlclZpZXciOjAsImF0dHJpYnV0ZXMiOnsiUE9TSVRJT04iOjAsIk5PUk1BTCI6MSwiVEVYQ09PUkRfMCI6Mn19fSwiaW5kaWNlcyI6MywibW9kZSI6NH1dfV0sImFjY2Vzc29ycyI6W3siY29tcG9uZW50VHlwZSI6NTEyNiwiY291bnQiOjI0LCJtYXgiOlsxLDEsMV0sIm1pbiI6Wy0xLC0xLC0xXSwidHlwZSI6IlZFQzMifSx7ImNvbXBvbmVudFR5cGUiOjUxMjYsImNvdW50IjoyNCwidHlwZSI6IlZFQzMifSx7ImNvbXBvbmVudFR5cGUiOjUxMjYsImNvdW50IjoyNCwidHlwZSI6IlZFQzIifSx7ImNvbXBvbmVudFR5cGUiOjUxMjMsImNvdW50IjozNiwidHlwZSI6IlNDQUxBUiJ9XSwiYnVmZmVyVmlld3MiOlt7ImJ1ZmZlciI6MCwiYnl0ZUxlbmd0aCI6MjYwLCJieXRlT2Zmc2V0IjowfV0sImJ1ZmZlcnMiOlt7ImJ5dGVMZW5ndGgiOjI2MH1dfSAEAQAAQklOAERSQUNPAgIBAQAAABgMAgwAAAXf933fB/8CZkD/AmZA/wJmQAP/AAAAAAABAAABAAkDAAACAQEJAwABAwEDCQIAAgIBAQEBAgMhJ3EMcQwPfNHt7G/PFvdaSQygNIuAAAAAAP8/AAAAAIC/AACAvwAAgL8AAABADgADAQALAwEwGwEIAQgGAArxc22A/wEA/gMA/P8P/AcAAAAg4D+AAP8DAAD/AQAACgEBAQEDrBVZGf///////////////////////////////////////////////////////59VDQEYVQEMapDLzGaXVC+Ete+fAAAAAP8PAAAKlIgxAAAAAAAAgD8M',
    cubePos: 'AACAvwAAgL8AAIA/AACAvwAAgL8AAIA/AACAvwAAgL8AAIA/AACAvwAAgD8AAIA/AACAvwAAgD8AAIA/AACAvwAAgD8AAIA/AACAvwAAgL8AAIC/AACAvwAAgL8AAIC/AACAvwAAgL8AAIC/AACAvwAAgD8AAIC/AACAvwAAgD8AAIC/AACAvwAAgD8AAIC/AACAPwAAgL8AAIA/AACAPwAAgL8AAIA/AACAPwAAgL8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgL8AAIC/AACAPwAAgL8AAIC/AACAPwAAgL8AAIC/AACAPwAAgD8AAIC/AACAPwAAgD8AAIC/AACAPwAAgD8AAIC/',
    cubeNrm: 'AAAAAAAAAAAAAIA/AAAAAAAAgL8AAAAAAACAvwAAAAAAAAAAAAAAAAAAAAAAAIA/AAAAAAAAgD8AAAAAAACAvwAAAAAAAAAAAAAAAAAAAAAAAIC/AAAAAAAAgL8AAAAAAACAvwAAAAAAAAAAAAAAAAAAAAAAAIC/AAAAAAAAgD8AAAAAAACAvwAAAAAAAAAAAAAAAAAAAAAAAIA/AAAAAAAAgL8AAAAAAACAPwAAAAAAAAAAAAAAAAAAAAAAAIA/AAAAAAAAgD8AAAAAAACAPwAAAAAAAAAAAAAAAAAAAAAAAIC/AAAAAAAAgL8AAAAAAACAPwAAAAAAAAAAAAAAAAAAAAAAAIC/AAAAAAAAgD8AAAAAAACAPwAAAAAAAAAA',
    cubeUv: 'q6oqP6qqKj+NUfoyrKqqPqmqqj6rqio/rKqqPqqqKj+sqqo+AACAM5BRejKsqio/qaqqPqqqqj6qqqo+qqqqPqqqqj4AAIA/x00fMqyqqj6qqio/AAAAAKmqKjMAAIA/qqoqP6qqqj4KlIgxAACAM6qqKj///38/q6qqPqyqqj6tqqo+qqqqPqyqqj4AAIA/qqqqPqqqKj+pqqo+AACAM6qqKj+rqio/t+kTM6qqKj+rqio/qqqqPquqqj6sqio/',
    cubeIdx: 'AgAFAAsAAgALAAgABgAJABUABgAVABIAFAAXABEAFAARAA4ADAAPAAMADAADAAAABwATAA0ABwANAAEAFgAKAAQAFgAEABAA',
    cubeSkinGLB: 'Z2xURgIAAAAUBwAA/AQAAEpTT057ImFzc2V0Ijp7ImdlbmVyYXRvciI6Iktocm9ub3MgZ2xURiBCbGVuZGVyIEkvTyB2NS4xLjIwIiwidmVyc2lvbiI6IjIuMCJ9LCJleHRlbnNpb25zVXNlZCI6WyJLSFJfZHJhY29fbWVzaF9jb21wcmVzc2lvbiJdLCJleHRlbnNpb25zUmVxdWlyZWQiOlsiS0hSX2RyYWNvX21lc2hfY29tcHJlc3Npb24iXSwic2NlbmUiOjAsInNjZW5lcyI6W3sibmFtZSI6IlNjZW5lIiwibm9kZXMiOlszXX1dLCJub2RlcyI6W3sibmFtZSI6IkJvbmUuMDAxIiwidHJhbnNsYXRpb24iOlswLDEsMF19LHsiY2hpbGRyZW4iOlswXSwibmFtZSI6IkJvbmUifSx7Im1lc2giOjAsIm5hbWUiOiJDdWJlU2tpbiIsInNraW4iOjB9LHsiY2hpbGRyZW4iOlsyLDFdLCJuYW1lIjoiQXJtYXR1cmUifV0sIm1lc2hlcyI6W3sibmFtZSI6IkN1YmUiLCJwcmltaXRpdmVzIjpbeyJhdHRyaWJ1dGVzIjp7IlBPU0lUSU9OIjowLCJOT1JNQUwiOjEsIlRFWENPT1JEXzAiOjIsIkpPSU5UU18wIjozLCJXRUlHSFRTXzAiOjR9LCJleHRlbnNpb25zIjp7IktIUl9kcmFjb19tZXNoX2NvbXByZXNzaW9uIjp7ImJ1ZmZlclZpZXciOjAsImF0dHJpYnV0ZXMiOnsiUE9TSVRJT04iOjAsIk5PUk1BTCI6MSwiVEVYQ09PUkRfMCI6MiwiSk9JTlRTXzAiOjMsIldFSUdIVFNfMCI6NH19fSwiaW5kaWNlcyI6NSwibW9kZSI6NH1dfV0sInNraW5zIjpbeyJpbnZlcnNlQmluZE1hdHJpY2VzIjo2LCJqb2ludHMiOlsxLDBdLCJuYW1lIjoiQXJtYXR1cmUifV0sImFjY2Vzc29ycyI6W3siY29tcG9uZW50VHlwZSI6NTEyNiwiY291bnQiOjI0LCJtYXgiOlsxLDIsMV0sIm1pbiI6Wy0xLDAsLTFdLCJ0eXBlIjoiVkVDMyJ9LHsiY29tcG9uZW50VHlwZSI6NTEyNiwiY291bnQiOjI0LCJ0eXBlIjoiVkVDMyJ9LHsiY29tcG9uZW50VHlwZSI6NTEyNiwiY291bnQiOjI0LCJ0eXBlIjoiVkVDMiJ9LHsiY29tcG9uZW50VHlwZSI6NTEyMSwiY291bnQiOjI0LCJ0eXBlIjoiVkVDNCJ9LHsiY29tcG9uZW50VHlwZSI6NTEyNiwiY291bnQiOjI0LCJ0eXBlIjoiVkVDNCJ9LHsiY29tcG9uZW50VHlwZSI6NTEyMywiY291bnQiOjM2LCJ0eXBlIjoiU0NBTEFSIn0seyJidWZmZXJWaWV3IjoxLCJjb21wb25lbnRUeXBlIjo1MTI2LCJjb3VudCI6MiwidHlwZSI6Ik1BVDQifV0sImJ1ZmZlclZpZXdzIjpbeyJidWZmZXIiOjAsImJ5dGVMZW5ndGgiOjM3OCwiYnl0ZU9mZnNldCI6MH0seyJidWZmZXIiOjAsImJ5dGVMZW5ndGgiOjEyOCwiYnl0ZU9mZnNldCI6MzgwfV0sImJ1ZmZlcnMiOlt7ImJ5dGVMZW5ndGgiOjUwOH1dfSAg/AEAAEJJTgBEUkFDTwICAQEAAAAYDAQMAAAF3/d93wf/AmZA/wJmQP8CZkD/AmZA/wJmQAX/AAAAAAABAAACAAADAAABAAkDAAACAQEJAwABAwEDCQIAAgIBBAIEAAMBAQQJBAAEAgEBAQECAyEncQxxDA980e3sb88W91pJDKA0i4AAAAAA/z8AAAAAgL8AAAAAAACAvwAAAEAOAAMBAAsDATAbAQgBCAYACvFzbYD/AQD+AwD8/w/8BwAAACDgP4AA/wMAAP8BAAAKAQEBAQOsFVkZ////////////////////////////////////////////////////////n1UNARhVAQxqkMvMZpdUL4S1758AAAAA/w8AAAqUiDEAAAAAAACAPwwBAQEBAgJVL60QDEj16+Dr4Ou4unfuogAAAAABAAAAAQEBAQIDrSwBClUJERL4puqniuhRJolSwxPF74WAAAAAAP8PAADkbFg/KK4PPgAAAAAAAAAAgORpPAwAAAAAgD8AAACAAAAAAAAAAIAAAACAAACAPwAAAIAAAAAAAAAAAAAAAIAAAIA/AAAAgAAAAIAAAAAAAAAAgAAAgD8AAIA/AAAAgAAAAAAAAACAAAAAgAAAgD8AAACAAAAAAAAAAAAAAACAAACAPwAAAIAAAACAAACAvwAAAIAAAIA/',
    cubeSkinPos: 'AACAvwAAAAAAAIA/AACAvwAAAAAAAIA/AACAvwAAAAAAAIA/AACAvwAAAEAAAIA/AACAvwAAAEAAAIA/AACAvwAAAEAAAIA/AACAvwAAAAAAAIC/AACAvwAAAAAAAIC/AACAvwAAAAAAAIC/AACAvwAAAEAAAIC/AACAvwAAAEAAAIC/AACAvwAAAEAAAIC/AACAPwAAAAAAAIA/AACAPwAAAAAAAIA/AACAPwAAAAAAAIA/AACAPwAAAEAAAIA/AACAPwAAAEAAAIA/AACAPwAAAEAAAIA/AACAPwAAAAAAAIC/AACAPwAAAAAAAIC/AACAPwAAAAAAAIC/AACAPwAAAEAAAIC/AACAPwAAAEAAAIC/AACAPwAAAEAAAIC/',
    cubeSkinJoints: 'AAEAAAABAAAAAQAAAQAAAAEAAAABAAAAAAEAAAABAAAAAQAAAQAAAAEAAAABAAAAAAEAAAABAAAAAQAAAQAAAAEAAAABAAAAAAEAAAABAAAAAQAAAQAAAAEAAAABAAAA',
    cubeSkinWeights: 'dhRcPyiuDz4AAAAAAAAAAHYUXD8org8+AAAAAAAAAAB2FFw/KK4PPgAAAAAAAAAA5GxYP25MHj4AAAAAAAAAAORsWD9uTB4+AAAAAAAAAADkbFg/bkwePgAAAAAAAAAA5GxYP25MHj4AAAAAAAAAAORsWD9uTB4+AAAAAAAAAADkbFg/bkwePgAAAAAAAAAAdhRcPyiuDz4AAAAAAAAAAHYUXD8org8+AAAAAAAAAAB2FFw/KK4PPgAAAAAAAAAA5GxYP25MHj4AAAAAAAAAAORsWD9uTB4+AAAAAAAAAADkbFg/bkwePgAAAAAAAAAAdhRcPyiuDz4AAAAAAAAAAHYUXD8org8+AAAAAAAAAAB2FFw/KK4PPgAAAAAAAAAAdhRcPyiuDz4AAAAAAAAAAHYUXD8org8+AAAAAAAAAAB2FFw/KK4PPgAAAAAAAAAA5GxYP25MHj4AAAAAAAAAAORsWD9uTB4+AAAAAAAAAADkbFg/bkwePgAAAAAAAAAA'
  };
  function b64ToU8(s) {
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') return new Uint8Array(Buffer.from(s, 'base64'));
    const bin = atob(s), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  const b64ToF32 = s => { const u = b64ToU8(s); return new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4); };
  const b64ToU16 = s => { const u = b64ToU8(s); return new Uint16Array(u.buffer, u.byteOffset, u.byteLength / 2); };
  const b64ToU8Arr = s => b64ToU8(s);

  /* Đọc 1 accessor (POSITION / JOINTS_0 / …) từ GLB đã giải nén — dùng cho test. */
  function readAccessorFromGLB(ab, sem) {
    const { json, bin } = readGLB(ab);
    const prim = json.meshes[0].primitives[0];
    const ai = prim.attributes[sem];
    const a = json.accessors[ai], v = json.bufferViews[a.bufferView];
    const off = (v.byteOffset || 0) + (a.byteOffset || 0);
    const TA = CT[a.componentType], nc = NC[a.type];
    const bytes = bin.slice(off, off + a.count * nc * TA.BYTES_PER_ELEMENT);
    return { array: new TA(bytes.buffer, bytes.byteOffset, a.count * nc), accessor: a, json };
  }
  function sortedTriples(f32) {
    const out = [];
    for (let i = 0; i < f32.length; i += 3) out.push([f32[i], f32[i + 1], f32[i + 2]]);
    out.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    return out;
  }
  function maxTripleDev(a, b) {
    let m = 0;
    for (let i = 0; i < a.length; i++) for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(a[i][c] - b[i][c]));
    return m;
  }

  /* ---------------- nhóm test AK ---------------- */
  async function runTests(rows, row) {
    // AK-1 · decoder nạp + khởi tạo (lấy Module qua getModule, KHÔNG resolve bằng Module thô)
    try {
      const t0 = now();
      await ensureDecoder({ timeoutMs: 30000 });
      const mod = getModule();
      const ms = Math.round(now() - t0);
      const ok = mod && typeof mod.Decoder === 'function' && typeof mod.DecoderBuffer === 'function' && typeof mod.Mesh === 'function';
      rows.push(row('AK', 'Draco · bộ giải mã JS-only nạp được và khởi tạo OK', ok ? 'PASS' : 'FAIL', 'khởi tạo ' + ms + ' ms', 'DracoDecoderModule (60_draco_decoder.js, three r128) · Decoder/DecoderBuffer/Mesh có đủ · Module là thenable nên promise chỉ resolve(true), Module đọc qua getModule()'));
    } catch (e) { rows.push(row('AK', 'Draco · bộ giải mã JS-only nạp được và khởi tạo OK', 'FAIL', e.message)); }
    // AK-2 · phát hiện Draco trên JSON mẫu
    try {
      const dracoJson = { asset: { version: '2.0' }, extensionsUsed: [DRACO_EXT], extensionsRequired: [DRACO_EXT],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, extensions: { [DRACO_EXT]: { bufferView: 0, attributes: { POSITION: 0 } } } }] }],
        accessors: [{ componentType: 5126, count: 3, type: 'VEC3' }, { componentType: 5123, count: 3, type: 'SCALAR' }],
        bufferViews: [{ buffer: 0, byteLength: 10 }], buffers: [{ byteLength: 10 }] };
      const plainJson = { asset: { version: '2.0' },
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
        bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteLength: 6, byteOffset: 36 }], buffers: [{ byteLength: 42 }] };
      const a = inspect(packGLB(dracoJson, new Uint8Array(10)).buffer);
      const b = inspect(packGLB(plainJson, new Uint8Array(42)).buffer);
      const ok = a.draco && a.dracoPrimitives.length === 1 && !b.draco;
      rows.push(row('AK', 'Draco · phát hiện đúng file nén Draco, không nhận nhầm file thường', ok ? 'PASS' : 'FAIL',
        'Draco: ' + a.draco + ' (1 primitive) · thường: ' + b.draco, 'dựng JSON tối thiểu trong test (extensionsUsed/Required + primitive.extensions)'));
    } catch (e) { rows.push(row('AK', 'Draco · phát hiện đúng file nén Draco, không nhận nhầm file thường', 'FAIL', e.message)); }
    // AK-3 · meshopt: phát hiện + báo chưa hỗ trợ
    try {
      const mhJson = { asset: { version: '2.0' }, extensionsUsed: [MESHOPT_EXT], extensionsRequired: [MESHOPT_EXT],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
        bufferViews: [{ buffer: 0, byteLength: 36, extensions: { [MESHOPT_EXT]: { mode: 'TRIANGLES' } } }, { buffer: 0, byteLength: 6, byteOffset: 36 }],
        buffers: [{ byteLength: 42 }] };
      const buf = packGLB(mhJson, new Uint8Array(42)).buffer;
      const insp = inspect(buf);
      let threw = '';
      try { await parseAsync(buf); } catch (e) { threw = e.message || ''; }
      const ok = insp.meshopt && /chưa hỗ trợ/i.test(threw) && /meshopt/i.test(threw);
      rows.push(row('AK', 'Meshopt · phát hiện EXT_meshopt_decoder và báo “chưa hỗ trợ” (không tự thêm decoder)', ok ? 'PASS' : 'FAIL',
        'phát hiện: ' + insp.meshopt + ' · báo lỗi: ' + (threw ? '“' + threw.slice(0, 60) + '…”' : 'không báo lỗi'), 'decoder meshopt KHÔNG có trong trang — chỉ phát hiện, không giải mã'));
    } catch (e) { rows.push(row('AK', 'Meshopt · phát hiện EXT_meshopt_decoder và báo “chưa hỗ trợ” (không tự thêm decoder)', 'FAIL', e.message)); }
    // AK-4 · buffer Draco hỏng → lỗi tiếng Việt, không treo
    try {
      const good = b64ToU8(FIX.cubeGLB).buffer;
      const bad = new Uint8Array(good);
      const { json } = readGLB(good);
      const bv = json.bufferViews[0];
      // Cắt ngắn 60% dữ liệu Draco trong BIN (giữ JSON nguyên): tìm offset BIN = 20 + độ dài JSON đã đệm
      let jsLen = 0;
      { const dv = new DataView(good); jsLen = dv.getUint32(12, true); }
      const binStart = 20 + jsLen + 8, cut = Math.floor(bv.byteLength * 0.4);
      bad.fill(0, binStart + cut, binStart + bv.byteLength);
      const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT: giải mã treo quá 15 s')), 15000));
      let msg = '';
      try { await Promise.race([parseAsync(bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.byteLength)), timeout]); }
      catch (e) { msg = e.message || ''; }
      const ok = /Không giải mã được Draco/.test(msg) && !/TIMEOUT/.test(msg);
      rows.push(row('AK', 'Draco · buffer Draco hỏng (cắt dở) → lỗi tiếng Việt, không treo', ok ? 'PASS' : 'FAIL',
        msg ? '“' + msg.slice(0, 110) + '…”' : 'không báo lỗi', 'cắt 60% dữ liệu Draco trong BIN + race timeout 15 s'));
    } catch (e) { rows.push(row('AK', 'Draco · buffer Draco hỏng (cắt dở) → lỗi tiếng Việt, không treo', 'FAIL', e.message)); }
    // AK-5 · giải mã thật: cube tĩnh, đo sai lệch đỉnh so với bản không nén
    try {
      const t0 = now();
      const r = await parseAsync(b64ToU8(FIX.cubeGLB).buffer);
      const ms = Math.round(now() - t0);
      const { array: pos, json } = readAccessorFromGLB(r.buffer, 'POSITION');
      const { array: nrm } = readAccessorFromGLB(r.buffer, 'NORMAL');
      const { array: uv } = readAccessorFromGLB(r.buffer, 'TEXCOORD_0');
      const prim = json.meshes[0].primitives[0];
      const idxAcc = json.accessors[prim.indices];
      const noDracoLeft = !JSON.stringify(json).includes(DRACO_EXT);
      const gt = sortedTriples(b64ToF32(FIX.cubePos));
      const got = sortedTriples(pos);
      const devMm = maxTripleDev(gt, got) * 1000;
      let nrmErr = 0;
      for (let i = 0; i < nrm.length; i += 3) nrmErr = Math.max(nrmErr, Math.abs(Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) - 1));
      let uvBad = 0;
      for (let i = 0; i < uv.length; i++) if (uv[i] < -1e-6 || uv[i] > 1 + 1e-6) uvBad++;
      const ok = r.decoded && noDracoLeft && pos.length === 72 && idxAcc.count === 36 && devMm < 1 && nrmErr < 0.01 && uvBad === 0;
      rows.push(row('AK', 'Draco · giải mã thật (cube 24 đỉnh): lệch đỉnh so với bản không nén < 1 mm', ok ? 'PASS' : 'FAIL',
        'lệch lớn nhất ' + devMm.toFixed(3) + ' mm · 24 đỉnh · 36 chỉ số · giải mã ' + r.decodeMs + ' ms (tổng ' + ms + ' ms)',
        'không còn extension Draco: ' + noDracoLeft + ' · pháp tuyến lệch ' + nrmErr.toFixed(4) + ' · UV ngoài [0,1]: ' + uvBad));
    } catch (e) { rows.push(row('AK', 'Draco · giải mã thật (cube 24 đỉnh): lệch đỉnh so với bản không nén < 1 mm', 'FAIL', e.message)); }
    // AK-6 · giải mã thật: cube có skin — JOINTS_0 / WEIGHTS_0 giữ nguyên
    try {
      const r = await parseAsync(b64ToU8(FIX.cubeSkinGLB).buffer);
      const { array: pos, json } = readAccessorFromGLB(r.buffer, 'POSITION');
      const { array: jnt } = readAccessorFromGLB(r.buffer, 'JOINTS_0');
      const { array: wgt } = readAccessorFromGLB(r.buffer, 'WEIGHTS_0');
      const gtPos = sortedTriples(b64ToF32(FIX.cubeSkinPos));
      const devMm = maxTripleDev(gtPos, sortedTriples(pos)) * 1000;
      const gtJ = b64ToU8Arr(FIX.cubeSkinJoints), gtW = b64ToF32(FIX.cubeSkinWeights);
      // JOINTS/WEIGHTS: so theo đa tập (multiset) vì Draco được phép đổi thứ tự đỉnh
      const keyJ = a => Array.from(a).join(',');
      const keyW = a => Array.from(a, v => v.toFixed(4)).join(',');
      const rowsOf = (J, W) => { const o = []; for (let i = 0; i < J.length; i += 4) o.push(keyJ(J.subarray(i, i + 4)) + '|' + keyW(W.subarray(i, i + 4))); return o.sort(); };
      const gotRows = rowsOf(jnt, wgt), gtRows = rowsOf(gtJ, gtW);
      let jwBad = gotRows.length !== gtRows.length ? 1 : 0;
      for (let i = 0; i < gtRows.length && !jwBad; i++) if (gotRows[i] !== gtRows[i]) jwBad++;
      let wSumErr = 0;
      for (let i = 0; i < wgt.length; i += 4) wSumErr = Math.max(wSumErr, Math.abs(wgt[i] + wgt[i + 1] + wgt[i + 2] + wgt[i + 3] - 1));
      const skinsOk = (json.skins || []).length === 1 && (json.skins[0].joints || []).length === 2;
      const ok = r.decoded && devMm < 1 && jwBad === 0 && wSumErr < 1e-4 && skinsOk;
      rows.push(row('AK', 'Draco · giải mã thật (cube có skin): JOINTS_0/WEIGHTS_0 giữ nguyên, skin còn đủ', ok ? 'PASS' : 'FAIL',
        'lệch đỉnh ' + devMm.toFixed(3) + ' mm · khớp/weight sai ' + jwBad + ' hàng · tổng weight lệch ' + wSumErr.toExponential(1),
        'so khớp/weight theo đa tập (Draco được đổi thứ tự đỉnh) · skin: ' + (json.skins || []).length + ' skin / ' + ((json.skins || [])[0] ? (json.skins[0].joints || []).length : 0) + ' khớp'));
    } catch (e) { rows.push(row('AK', 'Draco · giải mã thật (cube có skin): JOINTS_0/WEIGHTS_0 giữ nguyên, skin còn đủ', 'FAIL', e.message)); }
    // AK-7 · hủy giữa chừng: signal đã hủy trước → lỗi ABORTED, không cài rig dở
    try {
      const ctl = new AbortController();
      ctl.abort();
      let code = '', msg = '';
      try { await parseAsync(b64ToU8(FIX.cubeGLB).buffer, { signal: ctl.signal }); }
      catch (e) { code = e.code || ''; msg = e.message || ''; }
      const ok = code === 'ABORTED' && /Đã hủy/.test(msg);
      rows.push(row('AK', 'Draco · Hủy trước khi giải mã → lỗi ABORTED tiếng Việt, không có rig dở', ok ? 'PASS' : 'FAIL',
        code + ' · “' + msg.slice(0, 60) + '…”', 'Hủy chỉ cắt được trước/giữa các primitive (giải mã 1 primitive là khối đồng bộ)'));
    } catch (e) { rows.push(row('AK', 'Draco · Hủy trước khi giải mã → lỗi ABORTED tiếng Việt, không có rig dở', 'FAIL', e.message)); }
  }

  const api = { parseAsync, inspect, isDraco, isMeshopt, ensureDecoder, getModule, status, runTests, packGLB, readGLB,
    DRACO_EXT, MESHOPT_EXT, meshoptMessage };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.DRACO = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = DRACO;
