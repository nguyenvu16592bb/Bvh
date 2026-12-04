"use strict";
/* ===================================================================================
   72_autogenweight.js — Đội S, v8: AUTO GEN WEIGHT (module AUTOGENWEIGHT)
   Nút "✨ Auto Gen Weight" trong tab 7 · Da & weight: tự tạo weight da cho nhân vật
   đang nạp, dùng được cho cả nhân vật vừa import và nhân vật vừa Auto Gen Skeleton.
   KHÔNG viết lại thuật toán gắn da — LỚP BỌC + CẤU HÌNH + HẬU XỬ LÝ quanh RIG.bind:
   • Lõi: RIG.bind(sc, bindOpts) — bone heat / envelope theo khoảng cách tới đoạn
     xương + khuếch tán trên lưới (diffuse), tách trái/phải, đầu cứng (chibi),
     tối đa 4 xương/đỉnh (packTop), chuẩn hoá tổng = 1. Mọi tham số bind lấy từ
     đúng control đã có của tab Da & weight (wMethod/wPow/wIter/wMax/wThr/wSide/
     wHeadHard/wEnds/wWeld) — Auto Gen Weight KHÔNG có bộ tham số bind riêng.
   • Hậu xử lý (phần làm thêm duy nhất của module này, theo thứ tự):
     (1) làm mượt thêm RIG.smoothWeights(sc, smoothIters) — bind đã khuếch tán
         `iters` lượt trong lúc bind; đây là lượt làm mượt RIÊNG sau bind, mặc
         định 2 lượt, có thể đặt 0 để tắt;
     (2) gương trái↔phải RIG.mirrorWeights(sc,'L2R') rồi 'R2L' — chép 2 chiều để
         weight 2 bên đối xứng nhau (không chỉ 1 chiều như nút Đối xứng có sẵn);
     (3) chuẩn hoá lại RIG.normalizeWeights(sc) — packTop trong bind/smooth đã
         chuẩn hoá, bước này chỉ dọn sai số dư do chép gương (trả số đỉnh đã sửa).
   • Đo: RIG.weightStats + RIG.symmetryError + PARTS.leaks (nếu có module PARTS)
     — cùng hàm đo mà nút Thống kê / Kiểm tra rò weight đã dùng, không đo lại
     bằng công thức riêng.
   • Hoàn tác: chụp nhanh toàn bộ jnt/wgt (Uint16Array/Float32Array) TRƯỚC khi gen,
     khôi phục byte-identical (so từng phần tử trong selfCheck). Stack riêng của
     module; UI tab Da & weight còn đẩy cùng snapshot vào U.wUndo để nút
     "↶ Hoàn tác weight" có sẵn cũng hoàn tác được 1 lần gen.
   • Xem trước heatmap: previewHeat(sc, boneK) trả phân bố weight của 1 xương
     (histogram 10 ngăn + mean/max) để UI hiện số cạnh ảnh; ẢNH heatmap trước/sau
     do UI chụp bằng CAP.frame với #vHeat bật (viewport đã vẽ heat sẵn ở
     src/08_render.js: uMode=1 + uSel = xương đang chọn) — module không vẽ lại.
   • Tiến trình / huỷ: genWeightsAsync chạy từng bước với await giữa các bước
     (snapshot → bind → làm mượt → gương L2R → gương R2L → chuẩn hoá → đo);
     token.cancelled được kiểm tra TRƯỚC mỗi bước. Bước bind là 1 lệnh đồng bộ
     của RIG nên không huỷ được GIỮA chừng — bấm Huỷ trong lúc bind thì lệnh
     huỷ có hiệu lực ở bước kế tiếp (khôi phục weight cũ). Ghi rõ trong UI.
   • KHÔNG chạm DOM, KHÔNG tự chạy lúc tải trang. Giao diện ở src/13_ui_rig.js
     (nút #bAutoWeight) + src/00_shell.html. Không sửa 09_rig.js, 11_tests.js,
     22_parts.js, 23_ui_parts.js, 56_skelai.js.
   =================================================================================== */
const AUTOGENWEIGHT = (() => {
  const VERSION = '1.0.0';
  const hasRIG = () => typeof RIG !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const hasPARTS = () => typeof PARTS !== 'undefined';
  const hasSKELAI = () => typeof SKELAI !== 'undefined';
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const tick = () => new Promise(r => setTimeout(r, 0));

  /* stack hoàn tác riêng: [{sc, snap, label, at}] — snap = [{j,w}] / mesh */
  const state = { undoStack: [], lastResult: null };

  function snapshot(sc) {
    return sc.meshes.map(m => ({ j: Uint16Array.from(m.jnt), w: Float32Array.from(m.wgt) }));
  }
  function restore(sc, snap) {
    sc.meshes.forEach((m, i) => { m.jnt = Uint16Array.from(snap[i].j); m.wgt = Float32Array.from(snap[i].w); });
  }
  function sameSnapshot(sc, snap) {
    if (!sc || !snap || sc.meshes.length !== snap.length) return false;
    return sc.meshes.every((m, i) => m.jnt.length === snap[i].j.length && m.wgt.length === snap[i].w.length
      && m.jnt.every((v, k) => v === snap[i].j[k]) && m.wgt.every((v, k) => v === snap[i].w[k]));
  }
  function stripWeights(sc) {
    for (const m of sc.meshes) { m.jnt = new Uint16Array(m.pos.length / 3 * 4); m.wgt = new Float32Array(m.pos.length / 3 * 4); }
  }
  /* tham số bind: lấy đúng control tab Da & weight (UI truyền vào); mặc định = mặc định của tab */
  function bindOptsOf(o) {
    const method = o.method === 'envelope' ? 'envelope' : o.method === 'rigid' ? 'rigid' : 'heat';
    return { method, power: o.power ?? 4, iters: o.iters ?? (method === 'heat' ? 8 : 2),
      maxInf: o.maxInf ?? 4, thr: o.thr ?? 0.02,
      sideSplit: o.sideSplit !== false, hardHead: o.hardHead !== false,
      skipEnds: o.skipEnds !== false, weld: o.weld !== false };
  }
  /* đo bằng đúng hàm đo đã có: weightStats + symmetryError + PARTS.leaks */
  function statsOf(sc) {
    const ws = RIG.weightStats(sc);
    const sy = RIG.symmetryError(sc);
    let leaks = null;
    if (hasPARTS()) { try { const lk = PARTS.leaks(sc); leaks = { count: lk.count, top: topLeaks(lk) }; } catch (e) { leaks = { count: null, missing: e.message }; } }
    else leaks = { count: null, missing: 'chưa có module PARTS (22_parts.js)' };
    return { verts: ws.verts, unweighted: ws.unweighted, sumErr: ws.sumErr, avgInf: ws.avgInf,
      maxInf: ws.maxInf, bad: ws.bad, noWeightBones: ws.noWeightBones || [],
      symmetryErr: sy.err, symmetryPairs: sy.pairs, leaks };
  }
  function topLeaks(lk) {
    const by = {};
    for (const x of (lk.list || [])) { const k = x.own + ' ← ' + (x.who || []).join('+'); by[k] = (by[k] || 0) + 1; }
    return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => ({ pair: k, count: v }));
  }
  function resultOf(sc, o, ms, extra) {
    const st = statsOf(sc);
    return { ok: true, method: o.method, smoothIters: o.smoothIters, mirror: o.mirror,
      stats: st, ms: Math.round(ms * 10) / 10, ...(extra || {}) };
  }

  /* ================= GEN ĐỒNG BỘ (selfCheck + gọi trực tiếp) =================
     opts {method:'heat'|'envelope'|'rigid', smoothIters, mirror, power, iters,
     maxInf, thr, sideSplit, hardHead, skipEnds, weld}. Trả
     {ok, method, smoothIters, mirror, stats:{verts, unweighted, sumErr, avgInf,
     maxInf, bad, noWeightBones, symmetryErr, symmetryPairs, leaks:{count, top}},
     bind:{verts, unweighted, ms, method}, smoothed, mirrored:{copied, missed},
     normalized, ms} hoặc {ok:false, missing:[...]}. */
  function genWeights(sc, opts = {}) {
    const o = { method: opts.method || 'heat', smoothIters: opts.smoothIters ?? 2,
      mirror: opts.mirror !== false, ...opts };
    if (!hasRIG()) return { ok: false, missing: ['thiếu module RIG (09_rig.js)'] };
    if (!sc) return { ok: false, missing: ['chưa có nhân vật đang nạp'] };
    if (!sc.joints || !sc.joints.length) return { ok: false, missing: ['rig chưa có xương — tạo xương ở tab 6 hoặc Auto Gen Skeleton trước'] };
    if (!sc.meshes || !sc.meshes.length) return { ok: false, missing: ['rig không có mesh để gắn da'] };
    const t0 = now();
    const snap = snapshot(sc);
    try {
      const bind = RIG.bind(sc, bindOptsOf(o));
      let smoothed = null;
      if (o.smoothIters > 0) { RIG.smoothWeights(sc, o.smoothIters, 0.5); smoothed = o.smoothIters; }
      let mirrored = null;
      if (o.mirror) { const a = RIG.mirrorWeights(sc, 'L2R'), b = RIG.mirrorWeights(sc, 'R2L');
        mirrored = { copied: a.copied + b.copied, missed: a.missed + b.missed }; }
      const normalized = RIG.normalizeWeights(sc);
      const res = resultOf(sc, o, now() - t0, { bind, smoothed, mirrored, normalized });
      state.undoStack.push({ sc, snap, label: 'Trước Auto Gen Weight (' + o.method + ')', at: Date.now() });
      if (state.undoStack.length > 10) state.undoStack.shift();
      state.lastResult = res;
      return res;
    } catch (e) {
      try { restore(sc, snap); } catch (e2) { /* giữ nguyên lỗi gốc */ }
      return { ok: false, missing: ['Auto Gen Weight lỗi: ' + e.message], restored: true };
    }
  }

  /* ================= GEN BẤT ĐỒNG BỘ (UI: tiến trình % + nút Huỷ) =================
     opts như genWeights + {onProgress(pct, label), cancelToken:{cancelled}}.
     Huỷ chỉ có hiệu lực GIỮA các bước (bind là 1 lệnh đồng bộ, không ngắt giữa
     chừng); khi huỷ, weight cũ được khôi phục và trả {ok:false, cancelled:true}. */
  async function genWeightsAsync(sc, opts = {}) {
    const o = { method: opts.method || 'heat', smoothIters: opts.smoothIters ?? 2,
      mirror: opts.mirror !== false, ...opts };
    const prog = (p, label) => { try { if (typeof o.onProgress === 'function') o.onProgress(p, label); } catch (e) { /* UI lỗi không chặn gen */ } };
    const cancelled = () => !!(o.cancelToken && o.cancelToken.cancelled);
    if (!hasRIG()) return { ok: false, missing: ['thiếu module RIG (09_rig.js)'] };
    if (!sc) return { ok: false, missing: ['chưa có nhân vật đang nạp'] };
    if (!sc.joints || !sc.joints.length) return { ok: false, missing: ['rig chưa có xương — tạo xương ở tab 6 hoặc Auto Gen Skeleton trước'] };
    if (!sc.meshes || !sc.meshes.length) return { ok: false, missing: ['rig không có mesh để gắn da'] };
    const t0 = now();
    const snap = snapshot(sc);
    const abort = async label => { restore(sc, snap); await tick(); return { ok: false, cancelled: true, missing: ['Đã huỷ ' + label + ' — đã khôi phục weight cũ'] }; };
    try {
      prog(5, 'Lưu weight cũ để hoàn tác…'); await tick();
      if (cancelled()) return abort('trước khi bind');
      prog(10, 'Đang bind (' + o.method + ') — bước này chạy liền một mạch, bấm Huỷ sẽ có hiệu lực sau bước bind…'); await tick();
      const bind = RIG.bind(sc, bindOptsOf(o));
      if (cancelled()) return abort('sau bước bind');
      let smoothed = null;
      if (o.smoothIters > 0) { prog(62, 'Làm mượt thêm ' + o.smoothIters + ' lượt…'); await tick(); RIG.smoothWeights(sc, o.smoothIters, 0.5); smoothed = o.smoothIters; }
      if (cancelled()) return abort('sau bước làm mượt');
      let mirrored = null;
      if (o.mirror) { prog(72, 'Gương trái → phải…'); await tick(); const a = RIG.mirrorWeights(sc, 'L2R');
        if (cancelled()) return abort('giữa bước gương');
        prog(82, 'Gương phải → trái…'); await tick(); const b = RIG.mirrorWeights(sc, 'R2L');
        mirrored = { copied: a.copied + b.copied, missed: a.missed + b.missed }; }
      if (cancelled()) return abort('sau bước gương');
      prog(90, 'Chuẩn hoá tổng weight = 1…'); await tick();
      const normalized = RIG.normalizeWeights(sc);
      prog(95, 'Đo weight + rò weight…'); await tick();
      const res = resultOf(sc, o, now() - t0, { bind, smoothed, mirrored, normalized });
      state.undoStack.push({ sc, snap, label: 'Trước Auto Gen Weight (' + o.method + ')', at: Date.now() });
      if (state.undoStack.length > 10) state.undoStack.shift();
      state.lastResult = res;
      prog(100, 'Xong.');
      return res;
    } catch (e) {
      try { restore(sc, snap); } catch (e2) { /* giữ nguyên lỗi gốc */ }
      return { ok: false, missing: ['Auto Gen Weight lỗi: ' + e.message], restored: true };
    }
  }

  /* ================= XEM TRƯỚC HEATMAP (số liệu, ảnh do UI chụp bằng CAP.frame) =================
     previewHeat(sc, boneK): boneK = chỉ số skin (0..joints-1) hoặc id node. Trả
     {ok, bone, boneName, verts, meanW, maxW, covered (đỉnh có w > 0,05), hist[10]}.
     Ảnh heatmap trước/sau: UI bật #vHeat (viewport vẽ heat theo xương đang chọn,
     08_render.js uMode=1) rồi chụp CAP.frame — module không vẽ lại. */
  function previewHeat(sc, boneK) {
    if (!hasRIG()) return { ok: false, missing: ['thiếu module RIG'] };
    if (!sc || !sc.meshes || !sc.meshes.length) return { ok: false, missing: ['chưa có mesh'] };
    let k = typeof boneK === 'number' ? boneK : -1;
    if (k < 0 && boneK != null) { const j = sc.joints.indexOf(boneK); k = j; }
    if (k < 0 || k >= sc.joints.length) { const R = hasSK() ? SK.roles(sc) : {}; const rj = R.spine != null ? R.spine : sc.joints[0]; k = Math.max(0, sc.joints.indexOf(rj)); }
    const hist = new Array(10).fill(0); let verts = 0, sum = 0, maxW = 0, covered = 0;
    for (const m of sc.meshes) { const nv = m.pos.length / 3; verts += nv;
      for (let v = 0; v < nv; v++) { let w = 0; for (let c = 0; c < 4; c++) if (m.jnt[v * 4 + c] === k) w += m.wgt[v * 4 + c];
        sum += w; if (w > maxW) maxW = w; if (w > 0.05) covered++; hist[Math.min(9, Math.floor(w * 10))]++; } }
    return { ok: true, bone: k, boneName: sc.nodes[sc.joints[k]] ? sc.nodes[sc.joints[k]].name : '?',
      verts, meanW: verts ? sum / verts : 0, maxW, covered, hist };
  }

  /* ================= HOÀN TÁC ================= */
  function undo() {
    const top = state.undoStack.pop();
    if (!top) return { ok: false, missing: ['không còn gì để hoàn tác'] };
    restore(top.sc, top.snap);
    return { ok: true, sc: top.sc, label: top.label, depth: state.undoStack.length };
  }
  function undoDepth() { return state.undoStack.length; }
  function getLastResult() { return state.lastResult; }

  /* ================= TỰ KIỂM (cho đội test, chạy được cả trên node) =================
     Trên mẫu tổng hợp (người thường / chibi 2.5 đầu / hòa thượng áo dài) + hòa
     thượng stripRig rồi SKELAI commit: gen xong weight tổng = 1 (sumErr ≤ 1e-3),
     ≤ 4 xương/đỉnh, unweighted = 0, gương L↔R đối xứng (symmetryError ≤ 0,01),
     undo khôi phục byte-identical. Rò weight chỉ ĐO và báo số (hòa thượng áo dài
     có rò thật sau bind — nút "Sửa rò weight" đã có xử lý, không phải lỗi gen). */
  function selfCheck() {
    const checks = [];
    const t = (id, name, ok, value, detail) => checks.push({ id, name, st: ok ? 'PASS' : 'FAIL', value: String(value), detail: String(detail || '') });
    try {
      if (!hasSK() || !hasRIG()) { t('mods', 'module SK/RIG có mặt', false, 'thiếu', 'AUTOGENWEIGHT cần SK + RIG'); return finish(); }
      const assertGen = (tag, label, res) => {
        const s = res && res.ok ? res.stats : null;
        t('gen-' + tag, 'gen weight chạy được (' + label + ')', !!(res && res.ok), res && res.ok ? res.method + ' · ' + res.ms + ' ms' : (res && (res.missing || []).join('; ')) || 'lỗi',
          res && res.ok ? `bind ${res.bind.verts} đỉnh/${res.bind.ms.toFixed(0)} ms · làm mượt ${res.smoothed == null ? 'tắt' : res.smoothed + ' lượt'} · gương ${res.mirrored ? res.mirrored.copied + ' đỉnh chép' : 'tắt'} · chuẩn hoá sửa ${res.normalized} đỉnh` : '');
        if (!s) return;
        t('sum-' + tag, 'tổng weight = 1 (' + label + ')', s.sumErr <= 1e-3, 'lệch tổng lớn nhất ' + s.sumErr.toExponential(2), 'ngưỡng 1e-3');
        t('inf-' + tag, '≤ 4 xương/đỉnh (' + label + ')', s.maxInf <= 4, 'TB ' + s.avgInf.toFixed(2) + ' · tối đa ' + s.maxInf + ' xương/đỉnh', s.bad ? s.bad + ' giá trị lỗi' : '');
        t('unw-' + tag, 'không đỉnh mất weight (' + label + ')', s.unweighted === 0, s.unweighted + '/' + s.verts + ' đỉnh không weight',
          s.noWeightBones.length ? 'xương không kéo đỉnh: ' + s.noWeightBones.slice(0, 5).join(', ') : '');
        t('sym-' + tag, 'gương L↔R đối xứng (' + label + ')', s.symmetryErr <= 0.01, 'lệch TB |Δw| ' + s.symmetryErr.toFixed(4) + ' (' + s.symmetryPairs + ' cặp)',
          'ngưỡng 0,01 — đo bằng RIG.symmetryError, cùng hàm nút Thống kê dùng');
        t('leak-' + tag, 'rò weight đo được (' + label + ')', s.leaks && s.leaks.count != null, s.leaks && s.leaks.count != null ? s.leaks.count + ' đỉnh rò' : (s.leaks && s.leaks.missing) || 'không đo được',
          'chỉ đo + báo số (không chặn): hòa thượng áo dài có rò thật sau bind — dùng nút "Sửa rò weight" đã có');
      };
      const assertUndo = (tag, label, sc, snapBefore) => {
        const u = undo();
        const back = u.ok && sameSnapshot(sc, snapBefore);
        t('undo-' + tag, 'hoàn tác khôi phục byte-identical (' + label + ')', back, u.ok ? u.label : (u.missing || []).join('; '),
          back ? 'jnt/wgt khớp từng phần tử với snapshot trước gen' : 'snapshot sau undo KHÁC trước gen');
        return back;
      };
      for (const [kind, label] of [['normal', 'người thường'], ['chibi25', 'chibi 2.5 đầu'], ['monk', 'hòa thượng (áo dài)']]) {
        const tag = kind;
        let base; try { base = RIG.build(RIG.defaults(kind), 'mixamo', true); } catch (e) { t('build-' + tag, 'dựng mesh mẫu ' + label, false, 'lỗi', e.message); continue; }
        stripWeights(base);
        const snapBefore = snapshot(base);
        const res = genWeights(base, { method: 'heat', smoothIters: 2, mirror: true });
        assertGen(tag, label, res);
        if (res.ok) assertUndo(tag, label, base, snapBefore);
      }
      // phương pháp envelope trên hòa thượng
      try { const base = RIG.build(RIG.defaults('monk'), 'mixamo', true); stripWeights(base);
        const snapBefore = snapshot(base);
        const res = genWeights(base, { method: 'envelope', smoothIters: 2, mirror: true });
        assertGen('monk-env', 'hòa thượng · envelope', res);
        if (res.ok) assertUndo('monk-env', 'hòa thượng · envelope', base, snapBefore);
      } catch (e) { t('gen-monk-env', 'gen envelope (hòa thượng)', false, 'lỗi', e.message); }
      // đường SKELAI: stripRig hòa thượng → commit (forceLow) → gen trên scene vừa chốt
      if (hasSKELAI()) {
        try {
          const base = RIG.build(RIG.defaults('monk'), 'mixamo', true);
          const bare = SKELAI.stripRig(base);
          const pv = SKELAI.preview(bare, {});
          const r = SKELAI.commit(bare, { forceLow: pv.ok ? pv.lowJoints : [] });
          t('skelai-commit', 'SKELAI commit hòa thượng stripRig', !!(r && r.ok), r && r.ok ? r.joints + ' khớp' : (r && (r.missing || []).join('; ')) || 'lỗi', '');
          if (r && r.ok) {
            stripWeights(r.sc);
            const snapBefore = snapshot(r.sc);
            const res = genWeights(r.sc, { method: 'heat', smoothIters: 2, mirror: true });
            assertGen('skelai', 'hòa thượng sau SKELAI commit', res);
            if (res.ok) assertUndo('skelai', 'hòa thượng sau SKELAI commit', r.sc, snapBefore);
            try { SKELAI.undo(); } catch (e) { /* bỏ qua */ }
          }
          try { SKELAI.cancel(); } catch (e) { /* bỏ qua */ }
        } catch (e) { t('skelai', 'đường SKELAI commit → gen', false, 'lỗi', e.message); }
      } else t('skelai', 'đường SKELAI commit → gen', false, 'thiếu', 'chưa có module SKELAI (56_skelai.js)');
      // xem trước heatmap: phân bố weight của 1 xương đo được
      try { const base = RIG.build(RIG.defaults('monk'), 'mixamo', true);
        const ph = previewHeat(base, 0);
        t('heat', 'xem trước heatmap (phân bố weight 1 xương)', !!(ph && ph.ok) && ph.verts > 0 && ph.hist.reduce((a, b) => a + b, 0) === ph.verts,
          ph && ph.ok ? ph.boneName + ' · TB w ' + ph.meanW.toFixed(3) + ' · max ' + ph.maxW.toFixed(2) + ' · ' + ph.covered + ' đỉnh w>0,05' : 'lỗi',
          'ảnh heatmap trước/sau do UI chụp bằng CAP.frame với #vHeat bật');
      } catch (e) { t('heat', 'xem trước heatmap', false, 'lỗi', e.message); }
      // gen trên scene rỗng → báo thiếu, không crash; undo khi hết stack → báo thiếu
      const empty = genWeights({ name: 'rong', joints: [], meshes: [] }, {});
      t('empty', 'rig không xương/mesh báo thiếu (không crash)', !empty.ok, (empty.missing || []).join('; '), '');
      while (undoDepth() > 0) undo();
      const u0 = undo();
      t('undo-empty', 'hoàn tác khi hết stack báo thiếu', !u0.ok, (u0.missing || []).join('; '), '');
    } catch (e) {
      t('exception', 'selfCheck chạy trọn vẹn', false, e.message, (e.stack || '').split('\n').slice(1, 2).join(' '));
    }
    function finish() {
      const pass = checks.filter(c => c.st === 'PASS').length;
      return { pass, fail: checks.length - pass, total: checks.length, checks };
    }
    return finish();
  }

  const api = { VERSION, genWeights, genWeightsAsync, previewHeat, snapshot, restore, sameSnapshot,
    stripWeights, statsOf, undo, undoDepth, getLastResult, selfCheck };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AUTOGENWEIGHT = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = AUTOGENWEIGHT;
