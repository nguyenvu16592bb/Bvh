"use strict";
/* ===================================================================================
   58_import2.js — Đội A (v8): NHẬP FILE CHƯA RIG / KHÔNG ANIMATION (.glb)
   • Nhận scene đã parse (mesh nhưng 0 xương, 0 clip) — file tĩnh chưa rig.
   • Tóm tắt trạng thái "chưa rig", hiện mesh qua đúng luồng A.setTarget hiện có,
     rig bằng SKELAI (Auto Gen Skeleton AI), rồi chạy RIGCHECK lên rig mới.
   • KHÔNG chạm DOM. Giao diện ở 59_ui_import2.js. Không sửa file nào khác.
   • CHỈ nhận .glb ở đội này — FBX chưa rig là đội C (tab Nhập file, 36/37).
   -----------------------------------------------------------------------------------
   LƯU Ý ĐÃ ĐO THẬT (trình duyệt thật, GLB chưa rig 1 mesh tam giác, 2026-12-04):
   • GLTF.parse (03) đọc đúng mesh chưa rig: nhánh rigid/xf khi sc.joints rỗng
     đã nướng transform của node vào pos, đặt J=0 / W=1 cho mọi đỉnh, giữ nguyên
     color + image nhúng (m.image.bytes) + vật liệu.
   • NHƯNG A.setTarget (12_ui.js) NÉM LỖI trên scene đó: SK.height → skinPositions
     đọc S[0] trong khi sc.joints rỗng (S = []) → TypeError "Cannot read
     properties of undefined (reading '0')". Lỗi ném SAU khi VIEW.add đã chạy
     (S.target + S.targetItem đã đặt, mesh đã lên viewport) nhưng TRƯỚC khi
     rigInfo/roleTable/ground/pose/frameAll chạy.
   • TỆ HƠN: lỗi này còn giết chết vòng lặp vẽ — VIEW.draw (08_render.js) tự
     gọi SK.height(it.sc) ở mục vẽ khung xương; lỗi ném ra khỏi tick
     (12_ui.js:209, VIEW.draw() rồi mới requestAnimationFrame(tick)) nên
     requestAnimationFrame không được đăng ký lại → viewport ĐÓNG BĂNG hẳn
     trong khi target chưa rig. Hai hook trong tick (S.hooks: CTRL.allLines
     qua 14_ctrl.js frames/autoShapes, và hook RIGVIEW) cũng gọi SK.height
     mỗi khung — nhưng tick bọc hook bằng try/catch nên chỉ ồn ào console.
   • CÁCH XỬ LÝ TRONG FILE NÀY (không sửa file khác): trước khi setTarget,
     neutralizeSkinWeights() đưa weight về 0 trên scene chưa rig — đúng quy ước
     SKELAI.stripRig đã dùng (jnt/wgt toàn 0). Weight J=0/W=1 của GLTF.parse
     chỉ là placeholder để shader skin chạy, vô nghĩa khi không có xương;
     VIEW.upload đã tự thay weight toàn 0 bằng W=1 khi vẽ nên hình hiện y hệt,
     còn SK.height thì trả {lo:0,hi:0,h:0} thay vì ném lỗi → setTarget chạy hết,
     vòng lặp vẽ sống. File GLB gốc trên đĩa không đổi; lúc rig, SKELAI.commit
     dựng lại weight mới hoàn toàn (meshWorldCopy) nên không ảnh hưởng.
     Sửa gốc thuộc về 02_skel.js (skinPositions bỏ qua xương thiếu) /
     12_ui.js / 08_render.js — xem INTEGRATION-A.md; đội A KHÔNG tự sửa.
   • Scene bỏ xương bằng SKELAI.stripRig thì đã có wgt toàn 0 nên không cần
     bước này — nhưng showUnrigged vẫn chạy qua nó (không đổi gì).
   =================================================================================== */
const IMPORT2 = (() => {
  const MAX_BYTES = 50 * 1024 * 1024;   // 50 MB — cùng giới hạn IMPORT (36) trên điện thoại
  const MAX_MB = 50;
  const A = () => (typeof window !== 'undefined' && window.BVHAPP) || null;
  const log = (...a) => { const a0 = A(); if (a0 && a0.log) a0.log(...a); else console.log(...a); };
  const fmtMB = b => (b / 1048576).toFixed(1) + ' MB';
  const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const yieldUI = () => new Promise(r => setTimeout(r, 0));
  const isAborted = sig => !!(sig && sig.aborted);
  const abortErr = () => { const e = new Error('Đã hủy — rig cũ giữ nguyên, không có rig dở nào được cài.'); e.code = 'ABORTED'; return e; };
  const checkAbort = sig => { if (isAborted(sig)) throw abortErr(); };

  /* ---------------- nhận diện ---------------- */
  function isUnrigged(sc) {
    return !!(sc && Array.isArray(sc.meshes) && sc.meshes.length > 0 &&
      (!sc.joints || sc.joints.length === 0));
  }

  /* ---------------- hộp bao + chiều cao: tính thẳng từ pos ----------------
     KHÔNG dùng SK.height ở đây: với mesh chưa rig thật (W=1, J=0) SK.height ném
     lỗi (xem đầu file); với scene stripRig nó trả 0. pos của GLB chưa rig đã
     là tọa độ world (GLTF.parse đã nướng xf của node), nên bbox thô là đúng. */
  function bboxOf(sc) {
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], n = 0;
    for (const m of sc.meshes || []) {
      const P = m.pos; if (!P) continue;
      for (let i = 0; i < P.length; i += 3) {
        if (P[i] < lo[0]) lo[0] = P[i]; if (P[i + 1] < lo[1]) lo[1] = P[i + 1]; if (P[i + 2] < lo[2]) lo[2] = P[i + 2];
        if (P[i] > hi[0]) hi[0] = P[i]; if (P[i + 1] > hi[1]) hi[1] = P[i + 1]; if (P[i + 2] > hi[2]) hi[2] = P[i + 2];
        n++;
      }
    }
    if (!n) return null;
    const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    const radius = Math.hypot(size[0], size[1], size[2]) / 2;
    return { lo, hi, mid, size, height: size[1], radius };
  }

  /* ---------------- đưa weight về 0 trên scene chưa rig ----------------
     Xem đầu file: weight J=0/W=1 của GLTF.parse làm SK.height ném lỗi và giết
     vòng lặp vẽ. Đưa về 0 (quy ước stripRig) thì SK.height trả 0, VIEW.upload
     tự thay bằng W=1 khi vẽ nên hình không đổi; RIG.restPN cũng bỏ qua weight
     khi sc.joints rỗng (hasW = sc.joints.length && …) nên AI đo mesh không
     ảnh hưởng. Chỉ đổi scene trong bộ nhớ — file gốc không động. */
  function neutralizeSkinWeights(sc) {
    let changed = false;
    for (const m of sc.meshes || []) {
      if (m.wgt && m.wgt.some(x => x > 0)) { m.wgt.fill(0); changed = true; }
      if (m.jnt && m.jnt.some(x => x !== 0)) { m.jnt.fill(0); changed = true; }
    }
    return changed;
  }

  /* ---------------- tóm tắt trạng thái "chưa rig" ---------------- */
  function summarizeUnrigged(sc, file) {
    if (!sc) throw new Error('Chưa có scene để tóm tắt.');
    const verts = sc.meshes.reduce((s, m) => s + (m.pos ? m.pos.length / 3 : 0), 0);
    const tris = sc.meshes.reduce((s, m) => s + (m.idx ? m.idx.length / 3 : 0), 0);
    const bbox = bboxOf(sc);
    // vật liệu: scene chỉ giữ color + image từng mesh (03 matOf) — gộp theo
    // (màu + có/không texture) thành từng vật liệu riêng để đếm + liệt kê
    const matMap = new Map();
    const meshList = sc.meshes.map((m, i) => {
      const v = m.pos ? m.pos.length / 3 : 0, t = m.idx ? m.idx.length / 3 : 0;
      const hasImg = !!(m.image && m.image.bytes && m.image.bytes.length);
      const imgBytes = hasImg ? m.image.bytes.length : 0;
      const key = (m.color || [1, 1, 1, 1]).join(',') + '|' + (hasImg ? 'tex' : 'notex');
      if (!matMap.has(key)) matMap.set(key, { color: m.color ? m.color.slice() : [1, 1, 1, 1], textured: hasImg, meshes: 0 });
      matMap.get(key).meshes++;
      return { name: m.name || ('mesh_' + i), verts: v, tris: t,
        color: m.color ? m.color.slice() : [1, 1, 1, 1],
        hasTexture: hasImg, imgBytes, hasUV: !!(m.uv && m.uv.length),
        materialKey: key };
    });
    const texBytes = meshList.reduce((s, m) => s + m.imgBytes, 0);
    const texMeshes = meshList.filter(m => m.hasTexture).length;
    // texture nhúng phân biệt theo đúng từng khối bytes (nhiều mesh có thể chung 1 ảnh)
    const seenImg = new Set();
    for (const m of sc.meshes) if (m.image && m.image.bytes) seenImg.add(m.image.bytes);
    const warns = [];
    if (!sc.meshes.length) warns.push('File không có mesh nào — không có gì để rig.');
    if ((sc.anims || []).length) warns.push(`File có ${(sc.anims || []).length} clip animation nhúng nhưng không có xương — clip sẽ bị bỏ khi rig, chỉ giữ lại mesh.`);
    if (bbox) {
      if (bbox.height <= 0) warns.push('Không đo được chiều cao từ mesh (hộp bao dẹt) — kiểm tra lại file xuất.');
      else if (bbox.height < 0.3 || bbox.height > 2.5) warns.push(`Chiều cao ước tính ${bbox.height.toFixed(2)} m ngoài khoảng thường gặp (0,3–2,5 m) — có thể sai đơn vị (cm/inch) khi xuất file.`);
    } else warns.push('Không đo được hộp bao mesh.');
    for (const m of meshList) {
      if (m.tris === 0) warns.push(`Mesh "${m.name}" không có tam giác nào — sẽ không hiện hình.`);
      if (m.hasTexture && !m.hasUV) warns.push(`Mesh "${m.name}" có texture nhúng nhưng không có UV — texture có thể không hiện trên viewport.`);
    }
    if (sc.meshes.length > 20) warns.push(`${sc.meshes.length} mesh — rig AI sẽ gộp toàn bộ mesh thành một nhân vật; kiểm tra lại nếu file chứa nhiều vật rời.`);
    if (texMeshes === 0) warns.push('Không có texture nhúng — mesh chỉ có màu trơn, ảnh gốc (nếu có) không nằm trong file.');
    return { name: sc.name || (file && file.name ? file.name.replace(/\.[^.]+$/, '') : 'model'),
      source: sc.source || 'glb', fileName: file ? file.name : '', fileSize: file ? file.size : null,
      unrigged: true, joints: 0, nodes: sc.nodes ? sc.nodes.length : 0, meshes: sc.meshes.length,
      verts, tris, materials: matMap.size, materialList: [...matMap.values()],
      textures: seenImg.size, textureMeshes: texMeshes, textureBytes: texBytes,
      height: bbox ? +bbox.height.toFixed(3) : null, bbox,
      meshList, clips: (sc.anims || []).map(a => a.name || 'clip'),
      warns };
  }

  /* ---------------- tiến trình (cùng kiểu IMPORT 36) ---------------- */
  const STAGES_IMPORT = [
    ['read', 'Đọc file', 0.12], ['parse', 'Phân tích GLB', 0.55],
    ['check', 'Nhận diện chưa rig', 0.10], ['show', 'Hiện mesh', 0.08], ['finish', 'Hoàn tất', 0.15],
  ];
  const STAGES_RIG = [
    ['plan', 'AI lập kế hoạch khớp', 0.25], ['preview', 'Xem trước khung xương', 0.10],
    ['commit', 'Tạo xương + gắn da', 0.45], ['rigtest', 'Chạy bộ test rig', 0.10], ['finish', 'Cài làm rig đích', 0.10],
  ];
  function makeReporter(stages, onProgress, t0) {
    return (stageIdx, within) => {
      let base = 0; for (let i = 0; i < stageIdx; i++) base += stages[i][2];
      const pct = Math.min(1, base + stages[stageIdx][2] * (within == null ? 1 : within));
      const el = (performance.now() - t0) / 1000, eta = pct > 0.02 ? el * (1 - pct) / pct : null;
      if (typeof onProgress === 'function') onProgress({ stage: stages[stageIdx][0], label: stages[stageIdx][1],
        pct: Math.round(pct * 100), elapsed: +el.toFixed(1), eta: eta == null ? null : +eta.toFixed(1) });
    };
  }

  /* ---------------- hiện mesh chưa rig qua setTarget ----------------
     Đường chính: A.setTarget(sc) — S.target thành scene chưa rig, VIEW.add vẽ
     mesh + vật liệu + texture (VIEW.upload có sẵn đường dự phòng W=1 khi
     weight rỗng; VIEW.poseW đặt ma trận đơn vị khi 0 xương).
     Đường dự phòng: setTarget ném lỗi SK.height (xem đầu file) SAU khi VIEW.add
     xong — bắt lỗi, chạy nốt phần đuôi bằng bbox tự tính: ground, pose,
     focus theo hộp bao mesh (VIEW.frameAll chỉ khung theo khớp nên với
     0 xương nó đứng yên), enable, gọi các hook onTarget như setTarget vẫn làm.
     Nếu setTarget ném lỗi TRƯỚC khi VIEW.add (chưa có WebGL…), thử VIEW.add
     trực tiếp một lần; vẫn lỗi thì trả { ok:false } để UI báo. */
  async function showUnrigged(sc, summary) {
    if (!isUnrigged(sc)) throw new Error('Scene này không phải file chưa rig (đã có xương hoặc không có mesh).');
    const sum = summary || summarizeUnrigged(sc);
    const a0 = A();
    if (!a0 || typeof a0.setTarget !== 'function') throw new Error('Trang chưa sẵn sàng (thiếu setTarget) — tải lại trang rồi nhập lại.');
    const weightsNeutralized = neutralizeSkinWeights(sc);
    // khung camera theo hộp bao mesh: VIEW.frameAll chỉ khung theo vị trí KHỚP
    // nên với 0 xương nó đứng yên — focus theo bbox mới thấy được mesh.
    const frameMesh = () => { const VIEW = a0.VIEW, bb = sum.bbox;
      if (VIEW && bb && typeof VIEW.focus === 'function') VIEW.focus(bb.mid, Math.max(bb.radius, 0.3)); };
    try {
      await a0.setTarget(sc);
      frameMesh();
      return { ok: true, via: 'setTarget', summary: sum, weightsNeutralized };
    } catch (e) {
      // lỗi đã biết: SK.height trên scene 0 xương (GLB thật, W=1) — mesh đã lên viewport
      const S = a0.S, VIEW = a0.VIEW;
      try {
        if (S.target !== sc || !S.targetItem) {
          if (S.targetItem && VIEW && typeof VIEW.remove === 'function') VIEW.remove(S.targetItem);
          S.target = sc;
          S.targetItem = await VIEW.add(sc, { label: 'File chưa rig' });
        }
        S.anim = null; S.sol = null; S.activeClip = -1; S.frame = 0;
        S.clips = (sc.anims || []).map(a2 => ({ ...a2, name: a2.name }));
        if (typeof a0.renderClips === 'function') a0.renderClips();
        const bb = sum.bbox;
        if (VIEW && bb) {
          VIEW.overlay.ground = bb.lo[1];
          VIEW.pose(S.targetItem, null, 0);
          VIEW.focus(bb.mid, Math.max(bb.radius, 0.3));
        }
        if (typeof a0.enable === 'function') a0.enable();
        if (S.onTarget) for (const f of S.onTarget) try { f(sc); } catch (e2) { log('Lỗi cập nhật rig:', e2.message); }
        log(`Hiện file chưa rig "${sum.name}" qua đường dự phòng (setTarget lỗi: ${e.message})`);
        return { ok: true, via: 'setTarget-fallback', summary: sum, weightsNeutralized, setTargetError: e.message };
      } catch (e2) {
        return { ok: false, via: 'setTarget-fallback', summary: sum, weightsNeutralized, setTargetError: e.message, error: e2.message };
      }
    }
  }

  /* Hook cho tích hợp: parseBuffer (36) sau khi đổi sẽ gọi hàm này thay vì
     để importFile cài rig đích — xem INTEGRATION-A.md mục (a). */
  async function handleUnrigged(sc, summary, warns) {
    // Tích hợp v8: summary truyền vào có thể là summary của IMPORT (36) — dạng
    // khác, KHÔNG có warns/bbox/meshList — nên luôn dựng lại summary IMPORT2
    // đầy đủ ở đây, chỉ giữ lại tên file/dung lượng từ summary của IMPORT.
    const sum = summarizeUnrigged(sc);
    if (summary) {
      if (summary.fileName) sum.fileName = summary.fileName;
      if (summary.fileSize != null) sum.fileSize = summary.fileSize;
    }
    if (warns && warns.length) for (const w of warns) if (!sum.warns.includes(w)) sum.warns.push(w);
    const shown = await showUnrigged(sc, sum);
    return { sc, summary: sum, warns: sum.warns, unrigged: true, shown };
  }

  /* ---------------- nhập 1 file .glb chưa rig ---------------- */
  async function importUnriggedFile(file, opts = {}) {
    if (!file) throw new Error('Chưa chọn file.');
    const sig = opts.signal, report = makeReporter(STAGES_IMPORT, opts.onProgress, performance.now());
    if (!/\.glb$/i.test(file.name || '')) {
      if (/\.fbx$/i.test(file.name || '')) throw new Error(`File "${file.name}" là .fbx — đội này chỉ nhận .glb; file FBX chưa rig do đội C xử lý, hãy nhập qua tab "Nhập file".`);
      throw new Error(`Chỉ hỗ trợ file .glb ở tab này — file "${file.name}" có đuôi không hỗ trợ.${/\.gltf$/i.test(file.name || '') ? ' File .gltf (JSON) chưa hỗ trợ, hãy xuất .glb nhị phân trong Blender.' : ''}`);
    }
    if (file.size > MAX_BYTES) throw new Error(`File nặng ${fmtMB(file.size)}, vượt giới hạn ${MAX_MB} MB trên điện thoại — hãy tối ưu/giảm dung lượng rồi nhập lại.`);
    checkAbort(sig);
    report(0, 0); await yieldUI();
    let buf;
    try { buf = await file.arrayBuffer(); }
    catch (e) { throw new Error(`Không đọc được file "${file.name}": ${e.message}`); }
    checkAbort(sig);
    report(1, 0); await yieldUI();
    let sc;
    try { sc = GLTF.parse(buf); }
    catch (e) {
      const known = /^(Không phải GLB|GLB thiếu)/.test(e.message || '');
      throw new Error(`Không đọc được "${file.name}": ${e.message}${known ? '' : ' — file có thể bị hỏng hoặc cắt dở, hãy xuất lại file rồi nhập lại.'}`);
    }
    report(1, 1); await yieldUI(); checkAbort(sig);
    sc.name = (file.name || sc.name || 'model').replace(/\.[^.]+$/, '');
    if (!sc.meshes.length) throw new Error(`File "${file.name}" không có mesh nào — không dùng làm nhân vật được. Kiểm tra lại file xuất (có thể chỉ là scene rỗng).`);
    report(2, 0); await yieldUI();
    if (sc.joints.length) {
      const sum = summarizeUnrigged({ ...sc, joints: [] }, file); // chỉ để báo số mesh/đỉnh trong lỗi
      const err = new Error(`File "${file.name}" ĐÃ CÓ ${sc.joints.length} xương — không phải file chưa rig. Hãy nhập qua tab "Nhập file" (đã rig sẵn thì dùng được ngay).`);
      err.code = 'ALREADY_RIGGED'; err.joints = sc.joints.length; err.summary = sum;
      throw err;
    }
    const summary = summarizeUnrigged(sc, file);
    report(2, 1); await yieldUI(); checkAbort(sig);
    const shown = await showUnrigged(sc, summary);
    if (!shown.ok) throw new Error('Không hiện được mesh lên viewport: ' + (shown.error || shown.setTargetError || 'lỗi không rõ'));
    report(3, 1); await yieldUI(); checkAbort(sig);
    report(4, 1);
    log(`Nhập file chưa rig ${file.name}: ${summary.meshes} mesh, ${fmtInt(summary.verts)} đỉnh, ${fmtInt(summary.tris)} tam giác, ${summary.materials} vật liệu, ${summary.textures} texture nhúng, cao ~${summary.height} m (qua ${shown.via})`);
    return { ...summary, shown };
  }

  /* ---------------- rig bằng Auto Gen Skeleton AI ----------------
     planJoints → preview → commit (SKELAI 56, đã gắn da + chạy RIGCHECK trong
     commit) rồi cài rig mới làm rig đích qua A.setTarget. Sau bước này toàn bộ
     pipeline dùng được như nhân vật mẫu: mocap, retarget, xuất BVH/GLB/FBX,
     bộ test rig (rig mới có xương + da + clip rỗng, S.clips = [] và S.anim = null
     — V10: setTarget có skipAutoSolve nên không giải lại take demo cũ lên rig mới).
     Hủy chỉ chặn được GIỮA các bước — commit là một khối đồng bộ, Hủy bấm
     giữa lúc commit đang chạy sẽ chỉ có tác dụng sau khi commit xong (không
     cài rig dở), giống ghi chú của IMPORT (36). */
  async function rigWithAI(sc, opts = {}) {
    const a0 = A();
    const K = a0 && a0.SKELAI;
    if (!K) return { ok: false, missing: ['thiếu module Skeleton AI (SKELAI) — trang chưa nạp đủ, tải lại trang rồi thử lại'] };
    if (!isUnrigged(sc)) return { ok: false, missing: ['scene này không phải file chưa rig (đã có xương hoặc không có mesh)'] };
    const sig = opts.signal, report = makeReporter(STAGES_RIG, opts.onProgress, performance.now());
    checkAbort(sig);
    report(0, 0); await yieldUI();
    let plan;
    try { plan = K.preview(sc, { profile: opts.profile || 'auto', preset: opts.preset || 'auto', fingers: opts.fingers }); }
    catch (e) { return { ok: false, missing: ['AI lập kế hoạch khớp lỗi: ' + e.message] }; }
    if (!plan || !plan.ok) return { ok: false, missing: (plan && plan.missing) || ['AI không lập được kế hoạch khớp cho mesh này'], anatomy: plan && plan.anatomy };
    report(0, 1); report(1, 1); await yieldUI(); checkAbort(sig);
    let res;
    try { res = K.commit(sc, { profile: opts.profile || 'auto', preset: opts.preset || 'auto', fingers: opts.fingers }); }
    catch (e) { return { ok: false, missing: ['AI tạo xương lỗi: ' + e.message], plan: { joints: plan.joints.length, profile: plan.profile, preset: plan.preset } }; }
    if (res && res.blocked) return { ok: false, blocked: true, lowJoints: res.lowJoints || [], warnJoints: res.warnJoints || [],
      jointConf: (plan && plan.jointConf) || res.jointConf || {},
      missing: res.missing || ['Chốt xương AI bị chặn: khớp tay/chân tin cậy thấp chưa xác nhận'],
      plan: { joints: plan.joints.length, profile: plan.profile, preset: plan.preset } };
    if (!res || !res.ok) return { ok: false, missing: (res && res.missing) || ['AI tạo xương thất bại'], plan: { joints: plan.joints.length, profile: plan.profile, preset: plan.preset } };
    report(2, 1); await yieldUI(); checkAbort(sig);
    // texture nhúng giữ nguyên qua commit? SKELAI.commit sao chép m.image từng mesh
    const srcImgs = sc.meshes.map(m => (m.image && m.image.bytes) ? m.image.bytes.length : 0);
    const dstImgs = res.sc.meshes.map(m => (m.image && m.image.bytes) ? m.image.bytes.length : 0);
    const texKept = srcImgs.filter((b, i) => b > 0 && dstImgs[i] === b).length;
    const texTotal = srcImgs.filter(b => b > 0).length;
    // bộ test rig chuẩn lên rig mới (commit đã chạy một lần trong res.test;
    // chạy lại qua RIGCHECK để lấy đúng testRun hiện tại của trang)
    let rigtest = res.test || null, rigtestNote = '';
    const RC = a0 && a0.RIGCHECK;
    if (RC && typeof RC.runRigTests === 'function') {
      try { const tr = RC.runRigTests(res.sc);
        rigtest = { type: tr.type, score: tr.score, pass: tr.pass, warn: tr.warn, fail: tr.fail,
          fails: tr.results.filter(r => r.status === 'FAIL').map(r => ({ id: r.id, label: r.label, value: r.value, detail: r.detail })),
          warns: tr.results.filter(r => r.status === 'WARN').map(r => ({ id: r.id, label: r.label, value: r.value })) }; }
      catch (e) { rigtestNote = 'Chạy bộ test rig lỗi: ' + e.message; }
    } else rigtestNote = 'Chưa có module kiểm tra rig (RIGCHECK).';
    report(3, 1); await yieldUI(); checkAbort(sig);
    // V10 (D): skipAutoSolve + S.anim = null tường minh — rig mới chưa có clip,
    // không để solveNow() giải take demo cũ ("Mocap" 61f) lên rig mới rồi gán S.anim.
    if (a0 && typeof a0.setTarget === 'function') { await a0.setTarget(res.sc, { skipAutoSolve: true }); if (a0.S) { a0.S.anim = null; a0.S.activeClip = -1; } }
    else return { ok: false, missing: ['trang chưa sẵn sàng (thiếu setTarget) — rig mới đã tạo xong nhưng chưa cài làm rig đích'], joints: res.joints };
    report(4, 1);
    const warnings = [];
    if (texKept < texTotal) warnings.push(`Chỉ giữ được ${texKept}/${texTotal} texture nhúng khi rig — kiểm tra lại mesh mất texture.`);
    if (res.bindErr) warnings.push('Gắn da báo lỗi: ' + res.bindErr);
    if (res.weight && res.weight.unweighted > 0) warnings.push(`${res.weight.unweighted}/${res.weight.verts} đỉnh chưa gắn da.`);
    if (res.lowJoints && res.lowJoints.length) warnings.push(`${res.lowJoints.length} khớp tin cậy thấp (<50%): ${res.lowJoints.slice(0, 6).join(', ')}${res.lowJoints.length > 6 ? '…' : ''} — nên sửa tay ở tab Skeleton AI.`);
    if (rigtest && rigtest.fail > 0) warnings.push(`Bộ test rig còn ${rigtest.fail} FAIL: ${rigtest.fails.slice(0, 5).map(f => f.id).join(', ')}${rigtest.fails.length > 5 ? '…' : ''}.`);
    log(`Rig AI xong: ${res.joints} xương, hồ sơ ${res.profile.label}, test rig ${rigtest ? rigtest.score + ' điểm' : '?'}${warnings.length ? ' — cảnh báo: ' + warnings.join(' | ') : ''}`);
    return { ok: true, sc: res.sc, joints: res.joints, jointNames: res.jointNames,
      profile: res.profile, preset: res.preset, presetHow: res.presetHow, profileReason: res.profileReason,
      plan: { joints: plan.joints.length, lowJoints: plan.lowJoints.length, symBeforeMm: plan.symBeforeMm },
      bind: res.bind, bindErr: res.bindErr, weight: res.weight,
      lowJoints: res.lowJoints, lowIdx: res.lowIdx, snap: res.snap,
      test: rigtest, rigtestNote, texKept, texTotal, warnings, ms: res.ms };
  }

  /* ---------------- bộ test nhóm AJ (dữ liệu tổng hợp trong trang) ----------------
     Không cần file ngoài: lấy scene hòa thượng nhúng sẵn (A.monkScene) rồi bỏ
     xương bằng SKELAI.stripRig. Ngưỡng PASS/WARN/FAIL giữ nguyên như các nhóm
     khác, không nới lỏng để giấu lỗi (xem từng hàng bên dưới).
     LƯU Ý: AJ-2 dùng scene GLB thật (tạo trong bộ nhớ rồi GLTF.parse) để kiểm
     đúng đường showUnrigged trên file thật — stripRig cho wgt toàn 0 nên
     không kiểm được bước neutralizeSkinWeights. */
  function buildUnriggedGLB() {
    // GLB tối thiểu: 1 mesh 4 đỉnh / 2 tam giác, KHÔNG skin/xương, có vật liệu
    // + texture PNG 1x1 nhúng — đủ để GLTF.parse đi đúng nhánh rigid/xf.
    const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const png = Uint8Array.from(atob(pngB64), c => c.charCodeAt(0));
    const pos = new Float32Array([0, 0, 0, 1, 0, 0, 1, 2, 0, 0, 2, 0]);
    const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
    const pad4 = n => (4 - n % 4) % 4;
    const parts = []; let off = 0;
    const push = (u8, target) => { const p = pad4(off); if (p) { parts.push(new Uint8Array(p)); off += p; }
      parts.push(u8); const v = { buffer: 0, byteOffset: off, byteLength: u8.byteLength }; if (target) v.target = target; off += u8.byteLength; };
    push(new Uint8Array(pos.buffer), 34962); push(new Uint8Array(idx.buffer), 34963); push(png);
    // thứ tự push cố định: view 0 = pos, 1 = idx, 2 = png (48 và 12 đều chia hết cho 4 nên không có đệm)
    const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
      nodes: [{ name: 'Body', mesh: 0 }],
      meshes: [{ name: 'BodyMesh', primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
      materials: [{ name: 'Mat1', pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 0.2, 1], baseColorTexture: { index: 0 } } }],
      textures: [{ source: 0 }], images: [{ bufferView: 2, mimeType: 'image/png' }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [1, 2, 0] },
        { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 0 }, { buffer: 0, byteOffset: 0, byteLength: 0 }, { buffer: 0, byteOffset: 0, byteLength: 0 }],
      buffers: [{ byteLength: off }] };
    // ghi lại byteOffset thật của từng view theo đúng thứ tự push
    const offs = []; { let o2 = 0; for (const u of [new Uint8Array(pos.buffer), new Uint8Array(idx.buffer), png]) { o2 += pad4(o2); offs.push(o2); o2 += u.byteLength; } }
    json.bufferViews[0] = { buffer: 0, byteOffset: offs[0], byteLength: 48, target: 34962 };
    json.bufferViews[1] = { buffer: 0, byteOffset: offs[1], byteLength: 12, target: 34963 };
    json.bufferViews[2] = { buffer: 0, byteOffset: offs[2], byteLength: png.length };
    const js = new TextEncoder().encode(JSON.stringify(json)), jp = pad4(js.length);
    const total = 12 + 8 + js.length + jp + 8 + off;
    const out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, js.length + jp, true); dv.setUint32(16, 0x4E4F534A, true);
    out.set(js, 20); out.fill(0x20, 20 + js.length, 20 + js.length + jp);
    const bo = 20 + js.length + jp;
    dv.setUint32(bo, off, true); dv.setUint32(bo + 4, 0x004E4942, true);
    let o3 = bo + 8; for (const u of parts) { out.set(u, o3); o3 += u.byteLength; }
    return out.buffer;
  }

  async function runTests(rows, row) {
    const mkRow = row || ((g, n, s, v, d) => ({ group: g, name: n, status: s, value: String(v), detail: d || '' }));
    const a0 = A();
    const targetBefore = a0 ? a0.S.target : null;
    const checks = [];
    const t = (id, name, ok, value, detail) => { checks.push({ id, name, st: ok ? 'PASS' : 'FAIL', value: String(value), detail: String(detail || '') }); rows.push(mkRow('AJ', name, ok ? 'PASS' : 'FAIL', value, detail || '')); };
    try {
      if (!a0 || !a0.SKELAI || typeof a0.SKELAI.stripRig !== 'function') {
        t('mods', 'File chưa rig · module SKELAI có mặt', false, 'thiếu', 'IMPORT2.runTests cần SKELAI.stripRig + planJoints + commit');
        rows.push(mkRow('AJ', 'File chưa rig · TỔNG', 'FAIL', '0 PASS / 1 FAIL', 'thiếu module SKELAI'));
        return { pass: 0, fail: 1, total: 1, checks };
      }
      const K = a0.SKELAI;
      const monk = a0.monkScene();
      if (!monk) { t('monk', 'File chưa rig · mẫu hòa thượng trong trang', false, 'không có', 'thiếu A.monkScene()'); }
      else {
        const bare = K.stripRig(monk);
        // AJ-1 · tóm tắt scene không xương
        try {
          const sum = summarizeUnrigged(bare);
          const expVerts = monk.meshes.reduce((s, m) => s + m.pos.length / 3, 0);
          const expTris = monk.meshes.reduce((s, m) => s + m.idx.length / 3, 0);
          const ok1 = sum.joints === 0 && sum.meshes === monk.meshes.length && sum.verts === expVerts && sum.tris === expTris &&
            sum.textures === 1 && sum.height != null && sum.height > 1.5 && sum.height < 2.5 && sum.bbox != null;
          t('summary', 'File chưa rig · tóm tắt scene không xương đúng số mesh/đỉnh', ok1,
            `${sum.meshes} mesh · ${fmtInt(sum.verts)} đỉnh · ${fmtInt(sum.tris)} tam giác · ${sum.textures} texture · cao ${sum.height} m`,
            ok1 ? '' : `mong đợi ${monk.meshes.length} mesh / ${expVerts} đỉnh / ${expTris} tris / 1 texture / cao 1,5–2,5 m`);
        } catch (e) { t('summary', 'File chưa rig · tóm tắt scene không xương đúng số mesh/đỉnh', false, 'lỗi', e.message); }
        // AJ-2 · setTarget với scene 0 xương (GLB thật) không crash, viewport có mesh
        // + một khung VIEW.draw() chạy được (vòng lặp vẽ không bị giết — xem đầu file)
        try {
          const real = GLTF.parse(buildUnriggedGLB());
          const shown = await showUnrigged(real);
          const item = a0.S.targetItem;
          let drawOk = false, drawErr = '';
          try { if (a0.VIEW && typeof a0.VIEW.draw === 'function') { a0.VIEW.draw(); drawOk = true; } else drawErr = 'thiếu VIEW.draw'; }
          catch (e) { drawErr = e.message; }
          const ok2 = shown.ok && a0.S.target === real && !!item && item.gpu && item.gpu.length === real.meshes.length && drawOk;
          t('show', 'File chưa rig · setTarget scene 0 xương không crash, viewport có mesh', ok2,
            ok2 ? `S.target = file chưa rig · ${item.gpu.length} mesh trên viewport (qua ${shown.via}) · VIEW.draw() chạy được` : 'không hiện được',
            (shown.setTargetError ? `setTarget gốc lỗi (đã biết): ${shown.setTargetError} — đã chạy đường dự phòng. ` : '') + (drawErr ? 'VIEW.draw() lỗi: ' + drawErr : ''));
        } catch (e) { t('show', 'File chưa rig · setTarget scene 0 xương không crash, viewport có mesh', false, 'lỗi', e.message); }
        // AJ-3 · SKELAI planJoints trên mesh chưa rig
        let plan = null;
        try {
          plan = K.planJoints(bare, {});
          const keys = plan.ok ? [...plan.positions.keys()] : [];
          const hasHips = keys.some(k => /hips/i.test(k));
          const hasShoulder = keys.some(k => /shoulder/i.test(k));
          const ok3 = !!(plan.ok && plan.positions && plan.positions.size >= 20 && hasHips && hasShoulder);
          t('plan', 'File chưa rig · SKELAI lập kế hoạch khớp (>0 khớp, có hông/vai)', ok3,
            plan.ok ? `${plan.positions.size} khớp · hồ sơ ${plan.profile.id} · preset ${plan.preset}` : 'lỗi',
            plan.ok ? (hasHips ? '' : 'thiếu hông; ') + (hasShoulder ? '' : 'thiếu vai; ') + `khớp tin cậy thấp ${plan.lowJoints.length}` : (plan.missing || []).join('; '));
        } catch (e) { t('plan', 'File chưa rig · SKELAI lập kế hoạch khớp (>0 khớp, có hông/vai)', false, 'lỗi', e.message); }
        // AJ-4 · commit giả lập xong, RIGCHECK chạy được trên rig mới
        // (v8 · cổng chốt đội F/G: commit lần 1 không forceLow PHẢI chặn khi
        // còn khớp tay/chân tin cậy <50% — xác nhận từng khớp chặn (tên canon)
        // rồi chốt lại với forceLow, đúng luồng UI tab Skeleton AI; commit
        // thẳng chỉ khi không còn khớp chặn. Mẫu này đã kiểm trong 56 selfCheck.)
        try {
          let res = K.commit(bare, {});
          if (res && res.blocked) {
            const names = (res.lowJoints || []).map(j => (typeof j === 'string' ? j : j.name)).filter(Boolean);
            const gateOk = names.length > 0;
            res = K.commit(bare, { forceLow: names });
            t('gate', 'File chưa rig · cổng chốt chặn khớp thấp rồi chốt được sau xác nhận từng khớp', gateOk && res && res.ok,
              gateOk ? `chặn ${names.length} khớp (${names.join(', ')}) → chốt lại ${res && res.ok ? 'thành công' : 'lỗi'}` : 'không liệt kê được khớp chặn',
              res && !res.ok ? (res.missing || []).join('; ') : '');
          }
          if (!res || !res.ok) { t('commit', 'File chưa rig · rig bằng AI xong, RIGCHECK chạy được', false, 'commit lỗi', (res && res.missing || []).join('; ')); }
          else {
            const RC = a0.RIGCHECK;
            if (!RC || typeof RC.runRigTests !== 'function') { t('commit', 'File chưa rig · rig bằng AI xong, RIGCHECK chạy được', false, 'thiếu RIGCHECK', 'commit xong ' + res.joints + ' xương nhưng không có module kiểm tra rig'); }
            else {
              const tr = RC.runRigTests(res.sc);
              const ok4 = res.joints >= 20 && typeof tr.score === 'number' && tr.results.length > 0;
              t('commit', 'File chưa rig · rig bằng AI xong, RIGCHECK chạy được', ok4,
                `${res.joints} xương · test rig ${tr.score} điểm (${tr.pass} PASS / ${tr.warn} WARN / ${tr.fail} FAIL)`,
                tr.fail ? 'FAIL: ' + tr.results.filter(r => r.status === 'FAIL').map(r => r.id).join(', ') : 'không có mục FAIL');
              // AJ-5 · texture nhúng giữ nguyên khi rig
              const srcImg = bare.meshes.map(m => (m.image && m.image.bytes) ? m.image.bytes.length : 0);
              const dstImg = res.sc.meshes.map(m => (m.image && m.image.bytes) ? m.image.bytes.length : 0);
              const kept = srcImg.filter((b, i) => b > 0 && dstImg[i] === b).length, tot = srcImg.filter(b => b > 0).length;
              t('texture', 'File chưa rig · texture nhúng giữ nguyên sau khi rig', tot > 0 && kept === tot,
                tot ? `${kept}/${tot} texture giữ nguyên (${srcImg.filter(b => b > 0).join(', ')} byte)` : 'mesh gốc không có texture',
                kept < tot ? 'mất texture khi rig — xem lại SKELAI.commit/meshWorldCopy' : '');
              try { if (typeof K.undo === 'function') K.undo(); } catch (e) { /* bỏ qua */ }
            }
          }
        } catch (e) { t('commit', 'File chưa rig · rig bằng AI xong, RIGCHECK chạy được', false, 'lỗi', e.message); }
      }
    } catch (e) {
      t('exception', 'File chưa rig · runTests chạy trọn vẹn', false, e.message, (e.stack || '').split('\n').slice(1, 2).join(' '));
    } finally {
      // trả lại rig đích trước khi test (không để scene test nằm lại trên viewport)
      try { if (targetBefore && a0 && a0.S.target !== targetBefore && typeof a0.setTarget === 'function') await a0.setTarget(targetBefore, { skipAutoSolve: true }); }
      catch (e) { log('AJ: khôi phục rig đích lỗi:', e.message); }
    }
    const pass = checks.filter(c => c.st === 'PASS').length;
    rows.push(mkRow('AJ', 'File chưa rig · TỔNG', pass === checks.length ? 'PASS' : 'FAIL', `${pass} PASS / ${checks.length - pass} FAIL`, 'IMPORT2.runTests() trên mẫu hòa thượng bỏ xương + GLB chưa rig thật'));
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  const api = { VERSION: 'v8-A.1', MAX_BYTES, MAX_MB, STAGES_IMPORT: STAGES_IMPORT.map(s => s[0]), STAGES_RIG: STAGES_RIG.map(s => s[0]),
    isUnrigged, bboxOf, summarizeUnrigged, neutralizeSkinWeights, showUnrigged, handleUnrigged,
    importUnriggedFile, rigWithAI, buildUnriggedGLB, runTests };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.IMPORT2 = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = IMPORT2;
