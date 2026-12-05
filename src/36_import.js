"use strict";
/* ===================================================================================
   36_import.js — Đội G: NHẬP FILE GLB / FBX làm rig đích
   • Chỉ bổ sung phần còn thiếu — KHÔNG viết lại parser: GLB dùng GLTF.parse (03),
     FBX nhị phân 7.x dùng FBX.parse (05). Cả hai đã đọc được mesh + xương + skin
     + clip nhúng + texture (xem báo cáo Đội G).
   • Nhập xong rig mới thành S.target qua đúng luồng A.setTarget hiện có (12_ui.js),
     clip nhúng được đưa vào S.clips để mocap / retarget / xuất dùng được ngay.
   • KHÔNG chạm DOM. Giao diện ở 37_ui_import.js. Không gán con số của user vào đâu.
   =================================================================================== */
const IMPORT = (() => {
  const MAX_BYTES = 50 * 1024 * 1024;   // 50 MB — giới hạn trên điện thoại
  const MAX_MB = 50;
  const A = () => (typeof window !== 'undefined' && window.BVHAPP) || null;
  const log = (...a) => { const a0 = A(); if (a0 && a0.log) a0.log(...a); else console.log(...a); };
  const fmtMB = b => (b / 1048576).toFixed(1) + ' MB';
  const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const yieldUI = () => new Promise(r => setTimeout(r, 0));
  const isAborted = sig => !!(sig && sig.aborted);
  const abortErr = () => { const e = new Error('Đã hủy nhập file — rig cũ giữ nguyên, không có rig dở nào được cài.'); e.code = 'ABORTED'; return e; };
  const checkAbort = sig => { if (isAborted(sig)) throw abortErr(); };

  /* ---------------- nhận diện loại rig ----------------
     Ưu tiên RIGCHECK.detectRigType của Đội F2 (34) nếu có; nếu chưa có thì dùng
     cùng luật dự phòng: tiền tố mixamorig: → Mixamo; nút Armature + 21–33 xương
     không ngón tay → Tripo; nhận đủ ≥10 vai trò → Tripo; còn lại không xác định. */
  function detectRigType(sc) {
    const RC = A() && A().RIGCHECK;
    if (RC && typeof RC.detectRigType === 'function') {
      try { const t = RC.detectRigType(sc); return { type: t, label: (RC.RIG_TYPE_VI && RC.RIG_TYPE_VI[t]) || t, via: 'RIGCHECK', evidence: evidenceFor(sc, t) }; }
      catch (e) { /* rơi xuống dự phòng */ }
    }
    const names = sc.joints.map(j => sc.nodes[j].name);
    const hasPrefix = names.some(n => n.indexOf('mixamorig:') === 0);
    const hasArmature = sc.nodes.some(n => n.name === 'Armature' && n.parent == null);
    const fingers = names.filter(n => /thumb|index|middle|ring|pinky|finger/i.test(n)).length;
    let type = 'unknown';
    if (hasPrefix) type = 'mixamo';
    else if (hasArmature && sc.joints.length >= 21 && sc.joints.length <= 33 && fingers === 0) type = 'tripo';
    else if (typeof SK !== 'undefined' && Object.keys(SK.roles(sc)).length >= 10) type = 'tripo';
    return { type, label: { mixamo: 'Mixamo', tripo: 'Tripo', unknown: 'Không xác định' }[type], via: 'IMPORT-dự-phòng', evidence: evidenceFor(sc, type) };
  }
  function evidenceFor(sc, type) {
    const ev = [], names = sc.joints.map(j => sc.nodes[j].name);
    if (names.some(n => n.indexOf('mixamorig:') === 0)) ev.push('có tiền tố mixamorig:');
    if (sc.nodes.some(n => n.name === 'Armature' && n.parent == null)) ev.push('có nút gốc Armature');
    if (typeof SK !== 'undefined') { const r = SK.roles(sc); ev.push(Object.keys(r).length + '/21 vai trò nhận ra'); }
    ev.push(sc.joints.length + ' xương');
    return ev;
  }

  /* ---------------- tóm tắt file / clip ---------------- */
  function listClips(sc) {
    return (sc.anims || []).map(a => ({ name: a.name, dur: +(a.n / a.fps).toFixed(2), frames: a.n, fps: a.fps,
      tracks: a.tracks ? a.tracks.size : 0 }));
  }
  function summarize(sc, file) {
    const verts = sc.meshes.reduce((s, m) => s + m.pos.length / 3, 0);
    const tris = sc.meshes.reduce((s, m) => s + m.idx.length / 3, 0);
    const tex = sc.meshes.filter(m => m.image && m.image.bytes).length;
    let h = null; try { h = SK.height(sc).h; } catch (e) { h = null; }
    const roles = typeof SK !== 'undefined' ? SK.roles(sc) : {};
    const want = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L',
      'shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L',
      'upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'];
    const missing = want.filter(r => !(r in roles));
    return { name: sc.name || (file && file.name) || 'model', source: sc.source || '',
      fileName: file ? file.name : '', fileSize: file ? file.size : null,
      joints: sc.joints.length, nodes: sc.nodes.length, meshes: sc.meshes.length,
      verts, tris, textures: tex, height: h != null ? +h.toFixed(2) : null,
      clips: listClips(sc), rolesFound: Object.keys(roles).length, rolesMissing: missing,
      rigType: detectRigType(sc) };
  }
  function treeRows(sc) {
    const RC = A() && A().RIGCHECK;
    if (RC && typeof RC.treeRows === 'function') { try { return RC.treeRows(sc); } catch (e) { /* dự phòng */ } }
    const rows = [], walk = (i, d) => { const n = sc.nodes[i]; rows.push({ name: n.name, depth: d, role: null, isJoint: sc.joints.includes(i) });
      for (const c of n.children || []) walk(c, d + 1); };
    sc.nodes.forEach((n, i) => { if (n.parent == null) walk(i, 0); });
    return rows;
  }

  /* ---------------- tiến trình ----------------
     Các bước có trọng số; ETA ước từ thời gian đã trôi theo % đã xong.
     Parse GLB/FBX là 1 khối đồng bộ (FBX.parse async nhưng inflate ở trong),
     nên Hủy không cắt được giữa chừng khối parse — Hủy chỉ chặn trước khi cài
     rig (không để lại rig dở) và giữa các bước; điều này ghi rõ trong UI. */
  const STAGES = [
    ['read', 'Đọc file', 0.12], ['parse', 'Phân tích file', 0.55],
    ['bones', 'Dựng xương', 0.10], ['skin', 'Kiểm tra mesh & da', 0.08], ['finish', 'Hoàn tất', 0.15],
  ];
  function progressReporter(onProgress, t0) {
    return (stageIdx, within) => {
      let base = 0; for (let i = 0; i < stageIdx; i++) base += STAGES[i][2];
      const pct = Math.min(1, base + STAGES[stageIdx][2] * (within == null ? 1 : within));
      const el = (performance.now() - t0) / 1000, eta = pct > 0.02 ? el * (1 - pct) / pct : null;
      if (typeof onProgress === 'function') onProgress({ stage: STAGES[stageIdx][0], label: STAGES[stageIdx][1],
        pct: Math.round(pct * 100), elapsed: +el.toFixed(1), eta: eta == null ? null : +eta.toFixed(1) });
    };
  }

  /* ---------------- lõi: phân tích buffer, chưa cài làm rig đích ---------------- */
  async function parseBuffer(buf, name, opts = {}) {
    const sig = opts.signal, report = progressReporter(opts.onProgress, performance.now());
    if (!/\.(glb|fbx)$/i.test(name || '')) throw new Error(`Chỉ hỗ trợ file .glb và .fbx — file "${name}" có đuôi không hỗ trợ.${/\.gltf$/i.test(name || '') ? ' File .gltf (JSON) chưa hỗ trợ, hãy xuất .glb nhị phân trong Blender.' : ''}`);
    if (buf.byteLength > MAX_BYTES) throw new Error(`File nặng ${fmtMB(buf.byteLength)}, vượt giới hạn ${MAX_MB} MB trên điện thoại — hãy tối ưu/giảm dung lượng (vd. nút “Tối ưu FBX < 1 MB” trong studio) rồi nhập lại.`);
    checkAbort(sig);
    report(0, 1); await yieldUI(); checkAbort(sig);   // buffer đã có trong RAM (importFile đọc ở bước này)
    report(1, 0); await yieldUI();
    let sc, dracoNote = '';
    try {
      let parseBuf = buf;
      // v8 Đội B: file .glb nén Draco — giải mã trước rồi mới đưa vào GLTF.parse hiện có.
      if (/\.glb$/i.test(name) && typeof DRACO !== 'undefined' && DRACO.isDraco(buf)) {
        const d = await DRACO.parseAsync(buf, { signal: sig,
          onProgress: p => { if (typeof opts.onProgress === 'function') opts.onProgress({ stage: 'parse', label: 'Giải mã Draco: ' + p.label, pct: Math.round(12 + p.pct * 0.55), elapsed: p.elapsed, eta: p.eta }); } });
        parseBuf = d.buffer;
        if (d.decoded) dracoNote = 'File nén Draco — đã giải mã ' + d.primitives + ' primitive (' + fmtInt(d.verts) + ' đỉnh / ' + fmtInt(d.tris) + ' tam giác) trong ' + d.decodeMs + ' ms.';
      }
      sc = /\.fbx$/i.test(name) ? await FBX.parse(buf) : GLTF.parse(parseBuf);
    } catch (e) {
      if (e.code === 'ABORTED') throw e;   // Hủy giữa giải mã: ném nguyên, không bọc thành lỗi đọc file
      // lỗi parser đã là tiếng Việt (vd. FBX ASCII, thiếu chữ ký glTF) — giữ nguyên, thêm tên file;
      // lỗi thô của JS (vd. typed array khi file bị cắt dở) thì thêm gợi ý tiếng Việt
      const known = /^(Không phải GLB|GLB thiếu|Không phải FBX|FBX dạng|FBX ASCII|FBX:|Không giải mã được Draco|File này nén bằng Meshopt)/.test(e.message || '');
      throw new Error(`Không đọc được "${name}": ${e.message}${known ? '' : ' — file có thể bị hỏng hoặc cắt dở, hãy xuất lại file rồi nhập lại.'}`);
    }
    report(1, 1); await yieldUI(); checkAbort(sig);
    sc.name = (name || sc.name || 'model').replace(/\.[^.]+$/, '');
    const warns = [];
    if (dracoNote) warns.push(dracoNote);
    if (!sc.joints.length && !sc.meshes.length) throw new Error(`File "${name}" không có xương và không có mesh — không dùng làm nhân vật được. Kiểm tra lại file xuất (có thể chỉ là scene rỗng).`);
    const unrigged = !sc.joints.length;   // v8 Đội A: file chưa rig — không ném lỗi nữa
    if (unrigged) warns.push('File chưa có xương nào — chỉ có mesh tĩnh, cần rig bằng Auto Gen Skeleton AI ở tab "File chưa rig" trước khi dùng cho mocap / retarget / xuất.');
    if (!sc.meshes.length) warns.push('File không có mesh — chỉ dùng làm rig chuyển động (retarget / xuất clip), không hiện hình người.');
    if (!sc.anims.length) warns.push('File không có clip animation nhúng.');
    report(2, 1); await yieldUI(); checkAbort(sig);
    const sum = summarize(sc, { name, size: buf.byteLength });
    const combo = FBX2.classify(sc);   // v8 Đội C: phân loại tổ hợp (mesh/xương/da/clip)
    const hash = FBX2.hashBuffer(buf);
    const duplicate = FBX2.findDuplicate(name, buf.byteLength, hash);
    if (duplicate) warns.push(`File này đã nhập lúc ${duplicate.timeVi} (${duplicate.kindVi}) — nhập lại?`);
    if (!opts.skipHistory) FBX2.addHistory({ name, size: buf.byteLength, hash, kind: combo.kind, mesh: combo.mesh, joints: combo.joints, verts: combo.verts, tris: combo.tris, skinned: combo.skinned, clips: combo.clips, result: 'ok' });
    report(3, 1); await yieldUI(); checkAbort(sig);
    return unrigged ? { sc, summary: sum, warns, combo, duplicate, unrigged: true } : { sc, summary: sum, warns, combo, duplicate };
  }

  /* ---------------- nhập 1 File (từ <input> hoặc kéo-thả) ---------------- */
  async function importFile(file, opts = {}) {
    if (!file) throw new Error('Chưa chọn file.');
    const sig = opts.signal, report = progressReporter(opts.onProgress, performance.now());
    if (!/\.(glb|fbx)$/i.test(file.name || '')) throw new Error(`Chỉ hỗ trợ file .glb và .fbx — file "${file.name}" có đuôi không hỗ trợ.${/\.gltf$/i.test(file.name || '') ? ' File .gltf (JSON) chưa hỗ trợ, hãy xuất .glb nhị phân trong Blender.' : ''}`);
    if (file.size > MAX_BYTES) throw new Error(`File nặng ${fmtMB(file.size)}, vượt giới hạn ${MAX_MB} MB trên điện thoại — hãy tối ưu/giảm dung lượng rồi nhập lại.`);
    checkAbort(sig);
    report(0, 0); await yieldUI();
    let buf;
    try { buf = await file.arrayBuffer(); }
    catch (e) { throw new Error(`Không đọc được file "${file.name}": ${e.message}`); }
    checkAbort(sig);
    const { sc, summary, warns, combo, unrigged } = await parseBuffer(buf, file.name, { signal: sig, onProgress: opts.onProgress });
    if (unrigged) {
      // v8 Đội A: file chưa rig — không cài làm rig đích, không chạy RIGCHECK
      // lên scene 0 xương; giao cho IMPORT2 (hiện mesh + chờ rig bằng AI).
      if (typeof IMPORT2 === 'undefined' || typeof IMPORT2.handleUnrigged !== 'function')
        throw new Error(`File "${file.name}" chưa có xương nào — cần rig bằng AI, nhưng module IMPORT2 chưa nạp (thiếu src/58_import2.js trong build).`);
      return IMPORT2.handleUnrigged(sc, summary, warns);
    }
    report(4, 0.3); await yieldUI(); checkAbort(sig);
    // chạy bộ test rig 3DLabTools lên rig vừa nhập (nếu Đội F2 đã nạp module)
    let rigtest = null, rigtestNote = '';
    const RC = A() && A().RIGCHECK;
    if (RC && typeof RC.runRigTests === 'function') {
      try { const tr = RC.runRigTests(sc); rigtest = { type: tr.type, score: tr.score, pass: tr.pass, warn: tr.warn, fail: tr.fail,
          fails: tr.results.filter(r => r.status === 'FAIL').map(r => ({ id: r.id, label: r.label, value: r.value, detail: r.detail })),
          warns: tr.results.filter(r => r.status === 'WARN').map(r => ({ id: r.id, label: r.label, value: r.value })) }; }
      catch (e) { rigtestNote = 'Chạy bộ test rig lỗi: ' + e.message; }
    } else rigtestNote = 'Chưa có module kiểm tra rig (RIGCHECK) — chỉ liệt kê tóm tắt rig bên dưới.';
    report(4, 0.6); await yieldUI(); checkAbort(sig);
    // cài làm rig đích qua đúng luồng hiện có — sau điểm này Hủy không còn tác dụng
    const a0 = A();
    if (a0 && typeof a0.setTarget === 'function') {
      // V10 (D): skipAutoSolve — setTarget mặc định giải lại take demo cũ
      // (S.take từ lúc mở trang) và ghi đè S.anim; importFile tự playClip
      // clip đầu ngay sau đó nên không cần giải lại ở đây.
      await a0.setTarget(sc, { skipAutoSolve: true });
      // clip nhúng thành clip dùng được ngay (mocap / retarget / xuất), như loadMonk
      const S = a0.S;
      if (S && sc.anims.length) {
        S.clips = sc.anims.map(a2 => ({ ...a2, name: a2.name }));
        if (typeof a0.renderClips === 'function') a0.renderClips();
        if (opts.playFirstClip !== false && typeof a0.playClip === 'function') a0.playClip(S.clips[0].name);
      } else if (S) { S.anim = null; S.activeClip = -1; }   // V10 (D): rig không clip → S.anim phải null, không để sót take demo cũ
    } else { throw new Error('Trang chưa sẵn sàng (thiếu setTarget) — tải lại trang rồi nhập lại.'); }
    report(4, 1);
    const out = { ...summary, warns, rigtest, rigtestNote, tree: treeRows(sc), combo };
    log(`Nhập ${file.name}: ${summary.joints} xương, ${fmtInt(summary.verts)} đỉnh, ${summary.clips.length} clip, loại ${summary.rigType.label}${rigtest ? `, test rig ${rigtest.score} điểm (${rigtest.pass} PASS / ${rigtest.warn} WARN / ${rigtest.fail} FAIL)` : ''}`);
    return out;
  }

  /* ---------------- tự kiểm tra bằng file mẫu có sẵn trong trang ----------------
     Dùng GLB hòa thượng nhúng sẵn (window.MONK_GLB_B64) + kiểm đường báo lỗi
     bằng buffer hỏng cố ý. Không cần mạng, không cần file ngoài. */
  async function selfCheck(opts = {}) {
    const out = { at: new Date().toISOString(), maxMB: MAX_MB, monk: null, badFile: null, fbx: null };
    if (typeof window !== 'undefined' && window.MONK_GLB_B64) {
      try {
        const bin = atob(window.MONK_GLB_B64), u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const { sc, summary, warns } = await parseBuffer(u.buffer, 'hoathuong2.glb', { skipHistory: true });
        const RC = A() && A().RIGCHECK; let rt = null;
        if (RC && typeof RC.runRigTests === 'function') { const tr = RC.runRigTests(sc); rt = { type: tr.type, score: tr.score, pass: tr.pass, warn: tr.warn, fail: tr.fail }; }
        out.monk = { ...summary, warns, rigtest: rt, rigtestNote: rt ? '' : 'chưa có module kiểm tra rig' };
      } catch (e) { out.monk = { error: e.message }; }
    } else out.monk = { error: 'Trang không nhúng mẫu hoathuong2.glb (thiếu window.MONK_GLB_B64)' };
    try { await parseBuffer(new TextEncoder().encode('day khong phai glb').buffer, 'hong.glb'); out.badFile = { error: 'KHÔNG báo lỗi khi parse file hỏng — BUG' }; }
    catch (e) { out.badFile = { ok: true, message: e.message }; }
    if (opts.fbxBuf) {
      try { const { summary, warns } = await parseBuffer(opts.fbxBuf, opts.fbxName || 'mau.fbx', { skipHistory: true }); out.fbx = { ...summary, warns }; }
      catch (e) { out.fbx = { error: e.message }; }
    }
    if (opts.glbBuf) {
      try { const { summary, warns } = await parseBuffer(opts.glbBuf, opts.glbName || 'mau.glb', { skipHistory: true }); out.glb = { ...summary, warns }; }
      catch (e) { out.glb = { error: e.message }; }
    }
    return out;
  }

  const api = { MAX_BYTES, MAX_MB, STAGES: STAGES.map(s => s[0]),
    importFile, parseBuffer, detectRigType, listClips, summarize, treeRows, selfCheck };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.IMPORT = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = IMPORT;
