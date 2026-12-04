"use strict";
/* ===================================================================================
   82_bvhexport.js — BVH RIÊNG THEO ĐÍCH: MIXAMO / TRIPO (Đội BVH + HỌC RIGIFY, v8)
   Tab "📄 BVH Mixamo/Tripo" — lớp đích + cài đặt + hàng loạt + lịch sử + kiểm lại,
   GỌI writer đã có BVHEXPORT (24_bvhexport.js) — KHÔNG viết lại writer BVH:
     exportTarget/batch → BVHEXPORT.exportOne → BVH.write + verify (đọc lại,
     đếm khớp + frame + sai số mm, ngưỡng PASS < 0,5 mm / WARN < 5 mm của nhóm B).
   Chuẩn ≤ 0,03 mm là SỐ ĐO đội v7 đạt được khi kiểm lại (không phải ngưỡng mới):
   verify() ở đây trả thêm `withinV7` (worstMm ≤ 0,03) để đối chiếu, không đổi
   ngưỡng PASS/WARN của BVHEXPORT.
   LƯU Ý TRUNG THỰC về 2 preset trong cây này: SK.PRESETS.mixamo và tripo đều
   đổi tên xương qua 'mixamorig:' + tên (tripo chỉ khác metadata root:'Armature'
   mà BVH.write không xuất ra), nên 2 profile khác nhau ở cài đặt riêng +
   mẫu tên file + lịch sử riêng — cây xương đích xem trước (previewTree) là
   nguồn thật cho biết mỗi file chứa tên gì, không hardcode "65 khớp".
   =================================================================================== */
const BVHEXPORT2 = (() => {
  const hasBX = () => typeof BVHEXPORT !== 'undefined';
  const PROFILES = {
    mixamo: { id: 'mixamo', label: 'Mixamo', skeleton: 'mixamo', rotOrder: 'ZXY', unit: 'cm',
      fps: null, rootMotion: true, rootLock: 'xz', restPose: 'T', mirror: false, loopCut: false,
      channelFilter: 'full', noEnd: false, f0: null, f1: null,
      namePattern: '{base}_{clip}_mixamo',
      desc: 'Chuẩn Mixamo: tên xương mixamorig:, thứ tự xoay ZXY, đơn vị cm. Dùng cho Mixamo / Unity / Unreal (qua Mixamo).' },
    tripo: { id: 'tripo', label: 'Tripo', skeleton: 'tripo', rotOrder: 'ZXY', unit: 'cm',
      fps: null, rootMotion: true, rootLock: 'xz', restPose: 'T', mirror: false, loopCut: false,
      channelFilter: 'full', noEnd: false, f0: null, f1: null,
      namePattern: '{base}_{clip}_tripo',
      desc: 'Chuẩn Tripo: khớp theo skeleton Tripo, thứ tự xoay của Tripo (ZXY trong cây này), đơn vị cm. Dùng cho Tripo / công cụ nhận BVH Tripo.' },
  };
  const V7_MM = 0.03;   // số đo kiểm lại đội v7 đạt được (đối chiếu, không phải ngưỡng PASS mới)

  function profile(id) { return PROFILES[id] || PROFILES.mixamo; }
  function profileIds() { return Object.keys(PROFILES); }
  /* cài đặt hiệu lực của 1 đích = mặc định profile + ghi đè của user */
  function settingsFor(id, over = {}) {
    const p = profile(id);
    return { skeleton: p.skeleton, rotOrder: over.rotOrder || p.rotOrder, unit: over.unit || p.unit,
      fps: over.fps != null && over.fps !== '' ? +over.fps : p.fps,
      rootMotion: over.rootMotion != null ? !!over.rootMotion : p.rootMotion,
      rootLock: over.rootLock || p.rootLock, restPose: over.restPose || p.restPose,
      mirror: !!over.mirror, loopCut: !!over.loopCut,
      channelFilter: over.channelFilter || p.channelFilter, noEnd: !!over.noEnd,
      f0: over.f0 != null && over.f0 !== '' ? Math.max(0, +over.f0 | 0) : p.f0,
      f1: over.f1 != null && over.f1 !== '' ? Math.max(0, +over.f1 | 0) : p.f1,
      base: over.base || 'mocap', namePattern: over.namePattern || p.namePattern, nameSuffix: over.nameSuffix || '' };
  }

  /* ---------- xem trước cây xương đích (tên như sẽ ghi + số khớp) ---------- */
  function previewTree(sc, anim, profileId, over = {}) {
    if (!hasBX()) return { ok: false, missing: ['thiếu module BVHEXPORT (src/24)'] };
    if (!sc) return { ok: false, missing: ['chưa có rig đích'] };
    if (!anim) return { ok: false, missing: ['chưa có clip'] };
    const opts = settingsFor(profileId, over);
    const r = BVHEXPORT.preview(sc, anim, opts);
    const nameOf = BVHEXPORT.nameOfFor(opts.skeleton, sc);
    const order = BVHEXPORT.bvhOrder(sc);
    const jp = j => { let p = sc.nodes[j].parent; while (p != null && !sc.joints.includes(p)) p = sc.nodes[p].parent; return p; };
    const depth = j => { let d = 0, p = jp(j); while (p != null) { d++; p = jp(p); } return d; };
    const tree = order.map(j => ({ joint: j, name: sc.nodes[j].name, emitted: nameOf(sc.nodes[j]),
      depth: depth(j), role: (typeof SK !== 'undefined' && SK.roleOf) ? (SK.roleOf(sc.nodes[j].name) || '') : '' }));
    return { ok: true, profile: profileId, opts, meta: r.meta, head: r.head, tree,
      joints: r.meta.joints, endSites: r.meta.endSites, frames: r.meta.frames, fps: r.meta.fps,
      bytes: r.meta.bytes, applied: r.meta.applied, warnings: r.meta.warnings };
  }

  /* ---------- xuất 1 file theo 1 đích ---------- */
  function exportTarget(sc, anim, profileId, over = {}) {
    if (!hasBX()) return { ok: false, missing: ['thiếu module BVHEXPORT (src/24)'] };
    const p = profile(profileId), opts = settingsFor(profileId, over);
    const r = BVHEXPORT.exportOne(sc, anim, opts);
    const file = BVHEXPORT.fileName(opts.base, anim.name, { ...opts, fps: r.meta.fps });
    const v = r.verify || {};
    return { ok: v.status !== 'FAIL', profile: p.id, file, text: r.text, meta: r.meta,
      verify: { ...v, withinV7: typeof v.worstMm === 'number' ? v.worstMm <= V7_MM : false, v7mm: V7_MM } };
  }
  /* ---------- xuất hàng loạt: nhiều clip × 1 đích, hoặc 1 clip × cả 2 đích ---------- */
  function exportBatch(sc, clips, profileId, over = {}) {
    const list = (clips || []).filter(Boolean);
    const results = list.map(c => {
      try { return { clip: c.name, ...exportTarget(sc, c, profileId, over) }; }
      catch (e) { return { clip: c.name, ok: false, profile: profileId, file: '', error: e.message }; }
    });
    const ok = results.filter(r => r.ok).length;
    return { ok: ok === results.length && results.length > 0, total: results.length, passed: ok,
      failed: results.length - ok, results };
  }
  function exportBoth(sc, anim, overMix = {}, overTripo = {}) {
    const mix = (() => { try { return exportTarget(sc, anim, 'mixamo', overMix); } catch (e) { return { ok: false, profile: 'mixamo', file: '', error: e.message }; } })();
    const tri = (() => { try { return exportTarget(sc, anim, 'tripo', overTripo); } catch (e) { return { ok: false, profile: 'tripo', file: '', error: e.message }; } })();
    return { ok: mix.ok && tri.ok, mixamo: mix, tripo: tri };
  }

  /* ---------- lịch sử (chỉ metadata + opts trong bộ nhớ trang — theo mẫu v7) ---------- */
  const history = [];
  let _hid = 0;
  function addHistory(entry) { const e = { id: ++_hid, time: new Date().toISOString(), ...entry }; history.unshift(e); return e; }
  function listHistory() { return history.slice(); }
  function removeHistory(id) { const i = history.findIndex(h => h.id === id); if (i >= 0) history.splice(i, 1); return i >= 0; }
  function clearHistory() { history.length = 0; }
  /* tải lại 1 mục lịch sử: xuất lại từ clip + opts đã lưu (không lưu nội dung file) */
  function reExport(sc, clips, entry) {
    const clip = (clips || []).find(c => c.name === entry.clip);
    if (!clip) return { ok: false, missing: ['clip "' + entry.clip + '" không còn trong trang'] };
    return exportTarget(sc, clip, entry.profile, entry.opts || {});
  }

  /* ---------- tự kiểm (không cần file mẫu — rig + clip tổng hợp) ---------- */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      if (!hasBX() || typeof RIG === 'undefined' || typeof MOCAP === 'undefined' || typeof SOLVE === 'undefined' || typeof SK === 'undefined') {
        mk('BVH Mixamo/Tripo · có đủ module BVHEXPORT/RIG/MOCAP/SOLVE/SK', 'FAIL', 'thiếu module');
        return finish(checks);
      }
      mk('BVH Mixamo/Tripo · 2 profile đích có đủ', profileIds().length === 2 ? 'PASS' : 'FAIL', profileIds().join(' + '));
      const sc = RIG.build(RIG.defaults('normal'), 'mixamo', false);
      const mkAnim = kind => { const tk = MOCAP.synth(kind, { seed: 7 }); MOCAP.clean(tk, {}); const an = SOLVE.solve(sc, tk, {}).anim; an.name = kind; return an; };
      const walk = mkAnim('walk'), idle = mkAnim('idle');
      const pv = previewTree(sc, walk, 'mixamo');
      mk('BVH Mixamo/Tripo · xem trước cây xương đích (Mixamo)',
        pv.ok && pv.joints > 0 && pv.tree.length === pv.joints ? 'PASS' : 'FAIL',
        pv.ok ? pv.joints + ' khớp (+' + pv.endSites + ' End Site) · ' + pv.frames + ' frame' : (pv.missing || []).join('; '),
        pv.ok ? 'khớp gốc: ' + pv.tree[0].emitted : '');
      const pvT = previewTree(sc, walk, 'tripo');
      mk('BVH Mixamo/Tripo · xem trước cây xương đích (Tripo)',
        pvT.ok && pvT.joints === pv.joints ? 'PASS' : 'FAIL',
        pvT.ok ? pvT.joints + ' khớp · gốc: ' + pvT.tree[0].emitted : (pvT.missing || []).join('; '),
        'cùng rig nên cùng số khớp — khác nhau ở mẫu tên file + cài đặt riêng');
      const ex = exportTarget(sc, walk, 'mixamo');
      mk('BVH Mixamo/Tripo · xuất Mixamo + kiểm lại PASS',
        ex.ok && ex.verify.status === 'PASS' ? 'PASS' : 'FAIL',
        ex.ok ? ex.verify.joints.emitted + '/' + ex.verify.joints.expected + ' khớp · ' + ex.verify.frames.parsed + '/' + ex.verify.frames.expected + ' frame · lệch max ' + ex.verify.worstMm.toFixed(3) + ' mm' : (ex.error || ex.verify.reason || 'FAIL'),
        ex.ok ? ex.file : '');
      mk('BVH Mixamo/Tripo · sai số Mixamo ≤ 0,03 mm (chuẩn kiểm lại v7)',
        ex.ok && ex.verify.withinV7 ? 'PASS' : 'FAIL',
        ex.ok ? 'lệch max ' + ex.verify.worstMm.toFixed(3) + ' mm · TB ' + ex.verify.meanMm.toFixed(3) + ' mm' : '—');
      const exT = exportTarget(sc, walk, 'tripo');
      mk('BVH Mixamo/Tripo · xuất Tripo + kiểm lại PASS',
        exT.ok && exT.verify.status === 'PASS' ? 'PASS' : 'FAIL',
        exT.ok ? exT.verify.joints.emitted + '/' + exT.verify.joints.expected + ' khớp · lệch max ' + exT.verify.worstMm.toFixed(3) + ' mm' : (exT.error || exT.verify.reason || 'FAIL'),
        exT.ok ? exT.file : '');
      mk('BVH Mixamo/Tripo · tên file 2 đích tách biệt',
        ex.ok && exT.ok && ex.file !== exT.file && /_mixamo\.bvh$/.test(ex.file) && /_tripo\.bvh$/.test(exT.file) ? 'PASS' : 'FAIL',
        (ex.file || '?') + ' vs ' + (exT.file || '?'));
      const batch = exportBatch(sc, [walk, idle], 'mixamo');
      mk('BVH Mixamo/Tripo · xuất hàng loạt 2 clip → 2 file riêng',
        batch.ok && batch.total === 2 && batch.results.every(r => r.file) ? 'PASS' : 'FAIL',
        batch.passed + '/' + batch.total + ' file · ' + batch.results.map(r => r.file).join(', '));
      const both = exportBoth(sc, walk);
      mk('BVH Mixamo/Tripo · xuất 1 clip ra cả 2 đích cùng lúc',
        both.ok && both.mixamo.file !== both.tripo.file ? 'PASS' : 'FAIL',
        both.mixamo.file + ' + ' + both.tripo.file);
      const h0 = history.length;
      addHistory({ file: ex.file, clip: walk.name, profile: 'mixamo', skeleton: ex.meta.skeleton, unit: ex.meta.unit, fps: ex.meta.fps, frames: ex.meta.frames, bytes: ex.meta.bytes, opts: settingsFor('mixamo') });
      const hOk = listHistory().length === h0 + 1 && listHistory()[0].file === ex.file;
      const re = reExport(sc, [walk, idle], listHistory()[0]);
      mk('BVH Mixamo/Tripo · lịch sử: thêm + tải lại được từ opts đã lưu',
        hOk && re.ok ? 'PASS' : 'FAIL',
        listHistory().length + ' mục · tải lại: ' + (re.ok ? re.file + ' (' + re.verify.status + ')' : (re.missing || []).join('; ')));
      removeHistory(listHistory()[0].id);
      mk('BVH Mixamo/Tripo · lịch sử: xoá 1 mục được', listHistory().length === h0 ? 'PASS' : 'FAIL', listHistory().length + ' mục còn lại');
    } catch (e) {
      mk('BVH Mixamo/Tripo · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length, fail = cs.filter(c => c.st === 'FAIL').length;
      return { pass, fail, info: cs.filter(c => c.st === 'INFO').length, checks: cs };
    }
  }
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('AX', 'BVHEXPORT2.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('AX', 'BVH Mixamo/Tripo · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AX', 'BVH Mixamo/Tripo · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'BVHEXPORT2.selfCheck()'));
  }

  return { VERSION: 'v8-bvhexport2-1', PROFILES, V7_MM, profile, profileIds, settingsFor,
    previewTree, exportTarget, exportBatch, exportBoth,
    history, addHistory, listHistory, removeHistory, clearHistory, reExport,
    selfCheck, runTests };
})();
if (window.BVHAPP) window.BVHAPP.BVHEXPORT2 = BVHEXPORT2;
