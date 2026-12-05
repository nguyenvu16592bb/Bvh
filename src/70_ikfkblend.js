"use strict";
/* ===================================================================================
   70_ikfkblend.js — IK/FK BLEND + SNAP + BAKE + HOOK PHÁT LẠI (Đội D, v9)
   Logic thuần (không chạm DOM), xây TRÊN API đã có, không viết lại solver, không
   sửa file cũ nào:
     - Solver / chuỗi / cực: POSE.twoBone / fabrik / ccd / solveChain / chainsOf /
       evalLayer / bakeLayer / sample / world / clone / fromRest / writeFrame.
     - Blend 1 frame + lớp sống: IKFK2.setBlend / getBlend / solveBlended / chains /
       liveOn / evalLive / bakeLive / defaultPole / st(sc).blends / st(sc).poles.
     - Blend keyframe / ghim / auto-IK / snap: IKFK3.getBlendAt / evalBlendFrame /
       applyBlendKeys / applyPins / pinAt / applyAutoIK / snapIKtoFK / snapFKtoIK /
       solveOne / descOf / getTarget / getPole / st(sc).blendKeys/pins/autoIK/targets.
     - Control rig: CTRL2.setFKIK / getFKIK / st(sc).fkik.
     - Rigify: RIGIFY.blendFKIK là one-shot, KHÔNG lưu blend — chỉ ghi nhận ở đây,
       không đồng bộ được (xem getBlend() / INTEGRATION-NEEDED).
   Vấn đề gốc (audit §2 gap 2, 10, 12): blend nằm rải ở 4 chỗ không đồng bộ
   (A.U.layer[].blend, sc.ikfk2.blends, sc.ikfk3.blendKeys, sc.ctrl2.fkik), không
   có công tắc tổng IK_FK / Use_CTRL, auto-IK + blend key + ghim chỉ nướng được
   chứ chưa nối phát lại, xuất file không ép bake trước.
   Module này giữ MỘT trạng thái duy nhất sc.ikfkblend = { master, useCtrl,
   blends, autoBakeBeforeExport } và đồng bộ nó XUỐNG 4 chỗ cũ (ghi qua API
   công khai của chúng, không sửa code cũ). Mọi hàm kiểm tra module/xương tồn
   tại trước khi dùng (typeof-guard): thiếu thì trả { ok:false, missing:[...] }.
   Đơn vị: mét cho vị trí, mm cho sai số hiển thị (errorMm), độ cho góc hiển thị.
   Thứ tự đánh giá pose sống (evalLivePose, dùng chung cho phát lại + bake):
     sample FK -> POSE.evalLayer (tab 8) -> IKFK2.evalLive -> IKFK3.applyAutoIK
     -> ghim IKFK3 (pinAt, theo IKFK3.applyAll: ghim trước) -> blendKeys IKFK3
     (blend key thắng trong khoảng của nó, theo IKFK3.applyAll).
   =================================================================================== */
const IKFKBLEND = (() => {
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasM = () => typeof M !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasIKFK3 = () => typeof IKFK3 !== 'undefined';
  const hasCTRL2 = () => typeof CTRL2 !== 'undefined';
  const hasRIGIFY = () => typeof RIGIFY !== 'undefined';
  const hasA = () => typeof window !== 'undefined' && !!window.BVHAPP;
  const getA = () => (hasA() ? window.BVHAPP : null);
  const clamp01 = v => (hasM() ? M.clamp(+v || 0, 0, 1) : Math.max(0, Math.min(1, +v || 0)));
  const mm = v => +(v * 1000).toFixed(3);   // m -> mm, 3 chữ số thập phân
  const MAIN_CHAINS = ['armL', 'armR', 'legL', 'legR', 'spine', 'spine2', 'look', 'neck2'];

  /* ---------------- trạng thái duy nhất theo scene ---------------- */
  function st(sc) {
    if (!sc.ikfkblend) sc.ikfkblend = {
      master: true,            // công tắc tổng IK: false = mọi IK sống tắt, về FK thuần
      useCtrl: true,           // Use_CTRL: true = đồng bộ cả CTRL2.fkik; false = bỏ qua CTRL2
      blends: {},              // blend MONG MUỐN theo chuỗi (0..1), giữ nguyên khi master OFF
      autoBakeBeforeExport: true, // tự bake trước khi xuất (mặc định BẬT)
      _hookFn: null,           // fn hook phát lại đã đăng ký vào S.hooks (runtime-only)
      _preExportFn: null,      // fn hook bake-trước-xuất đã đăng ký vào S.preExport
    };
    if (sc.ikfkblend.blends == null) sc.ikfkblend.blends = {};
    return sc.ikfkblend;
  }
  /* chuỗi đang có trên rig này (theo IKFK3.descOf / IKFK2.chains / POSE.chainsOf) */
  function descOf(sc, key) {
    if (hasIKFK3() && typeof IKFK3.descOf === 'function') { const d = IKFK3.descOf(sc, key); if (d) return d; }
    if (hasIKFK2() && typeof IKFK2.chains === 'function') { const d = IKFK2.chains(sc)[key]; if (d) return d; }
    if (hasPOSE() && typeof POSE.chainsOf === 'function') { const d = POSE.chainsOf(sc)[key]; if (d) return { ...d, key }; }
    return null;
  }
  function chainKeys(sc, o = {}) {
    const keys = [];
    for (const k of MAIN_CHAINS) if (descOf(sc, k)) keys.push(k);
    if (o.includeFingers && hasIKFK2()) for (const k of Object.keys(IKFK2.chains(sc))) if (k.indexOf('finger') === 0 && keys.indexOf(k) < 0) keys.push(k);
    return keys;
  }
  function layerEntries() {
    const A = getA();
    if (A && A.U && Array.isArray(A.U.layer)) return A.U.layer;
    return [];
  }
  function layerEntry(key) { return layerEntries().find(c => c.key === key) || null; }
  function endPos(p, desc) {
    const W = POSE.world(p);
    return M.m4pos(W[desc.joints[desc.joints.length - 1]]);
  }
  function requireCore(sc) {
    const missing = [];
    if (!sc || !sc.nodes) missing.push('không có rig (sc null)');
    if (!hasPOSE()) missing.push('thiếu module POSE (10_pose.js chưa nạp)');
    if (!hasM()) missing.push('thiếu module M (01_math.js chưa nạp)');
    if (!hasSK()) missing.push('thiếu module SK (02_skel.js chưa nạp)');
    return missing;
  }

  /* ---------------- 1 · CÔNG TẮC TỔNG IK_FK / Use_CTRL (gap 2) ---------------- */
  /* Ghi 1 blend xuống cả 4 chỗ cũ (qua API công khai của chúng). IKFK3 không có
     blend tĩnh theo chuỗi — chỉ có blendKeys theo frame; nhưng IKFK3.getBlendAt
     fallback về IKFK2.getBlend khi chuỗi chưa có key, nên ghi IKFK2 là đủ để
     IKFK3 thấy. RIGIFY không lưu blend (blendFKIK one-shot) nên không ghi. */
  function writeBlendDown(sc, key, v) {
    const S = st(sc), written = [], skipped = [];
    if (hasIKFK2() && typeof IKFK2.setBlend === 'function') { IKFK2.setBlend(sc, key, v); written.push('ikfk2'); }
    else skipped.push('ikfk2 (chưa nạp)');
    if (S.useCtrl && hasCTRL2() && typeof CTRL2.setFKIK === 'function') { CTRL2.setFKIK(sc, key, v); written.push('ctrl2'); }
    else if (!S.useCtrl) skipped.push('ctrl2 (Use_CTRL đang TẮT — bỏ qua theo cờ)');
    else skipped.push('ctrl2 (chưa nạp)');
    const le = layerEntry(key);
    if (le) { le.blend = v; written.push('layer(tab8)'); }
    else skipped.push('layer(tab8) (chuỗi chưa có trong bảng IK tab 8)');
    return { written, skipped };
  }
  function readBlendUp(sc, key, frame, anim) {
    const out = { ikfk2: null, ctrl2: null, layer: null, ikfk3: null, rigify: null };
    if (hasIKFK2() && typeof IKFK2.getBlend === 'function') out.ikfk2 = IKFK2.getBlend(sc, key);
    if (hasCTRL2() && typeof CTRL2.getFKIK === 'function') { try { out.ctrl2 = CTRL2.getFKIK(sc, key); } catch (e) { out.ctrl2 = null; } }
    const le = layerEntry(key);
    if (le) out.layer = le.blend;
    if (hasIKFK3() && typeof IKFK3.getBlendAt === 'function') {
      try { out.ikfk3 = (anim && frame != null) ? IKFK3.getBlendAt(sc, key, frame) : (IKFK3.getBlendKeys(sc, key).length ? IKFK3.getBlendAt(sc, key, 0) : null); }
      catch (e) { out.ikfk3 = null; }
    }
    /* RIGIFY: không có blend lưu sẵn để đọc — blendFKIK() là one-shot, cần đích
       đã snap + pose truyền vào. Ghi rõ null + lý do, không bịa số. */
    out.rigify = null;
    return out;
  }
  /* Đặt blend mong muốn cho 1 chuỗi (0..1). Ghi xuống các module cũ ngay khi
     master đang BẬT; khi master TẮT thì chỉ lưu mong muốn (giữ FK thuần). */
  function setBlend(sc, key, v) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const S = st(sc), val = clamp01(v);
    S.blends[key] = val;
    if (!S.master) return { ok: true, key, blend: val, applied: false, note: 'Master IK đang TẮT — chỉ lưu blend mong muốn, chưa ghi xuống module cũ (bật master để áp)' };
    const w = writeBlendDown(sc, key, val);
    return { ok: true, key, blend: val, applied: true, written: w.written, skipped: w.skipped };
  }
  /* Đọc trạng thái hiện tại TỪ các module cũ (không tin riêng state của mình).
     Không key -> toàn bộ; có key -> 1 chuỗi. blends = mong muốn (state mình),
     active = giá trị đang có hiệu lực trong module cũ, mismatches = chuỗi lệch. */
  function getBlend(sc, key, o = {}) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    const S = st(sc), frame = o.frame, anim = o.anim;
    const keys = key ? [key] : chainKeys(sc);
    const blends = {}, active = {}, sources = {}, mismatches = [];
    for (const k of keys) {
      const want = S.blends[k] != null ? S.blends[k] : (hasIKFK2() ? IKFK2.getBlend(sc, k) : 1);
      blends[k] = want;
      const src = readBlendUp(sc, k, frame, anim);
      sources[k] = src;
      const live = [src.ikfk2, src.layer, src.ctrl2].filter(v => v != null);
      active[k] = S.master ? (live.length ? live[0] : want) : 0;
      if (S.master) {
        for (const [name, v] of Object.entries(src)) {
          if (v == null || name === 'rigify' || name === 'ikfk3') continue;
          if (name === 'ctrl2' && !S.useCtrl) continue;
          if (Math.abs(v - want) > 1e-9) mismatches.push(k + ':' + name + '=' + v + ' (muốn ' + want + ')');
        }
      }
    }
    const r = { ok: true, master: S.master, useCtrl: S.useCtrl, blends, active, sources, mismatches,
      rigifyNote: 'RIGIFY không lưu blend (blendFKIK one-shot) nên không có trong so sánh' };
    if (key) { r.key = key; r.blend = blends[key]; r.activeBlend = active[key]; r.source = sources[key]; }
    return r;
  }
  /* Đồng bộ lại toàn bộ blend mong muốn xuống module cũ (dùng sau khi đổi rig,
     sau khi load file, hoặc khi phát hiện mismatches từ getBlend()). */
  function syncBlends(sc) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    const S = st(sc), keys = chainKeys(sc), written = [], skipped = [];
    for (const k of keys) {
      const v = S.blends[k] != null ? S.blends[k] : (hasIKFK2() ? IKFK2.getBlend(sc, k) : 1);
      S.blends[k] = v;
      if (!S.master) continue;
      const w = writeBlendDown(sc, k, v);
      written.push(...w.written.map(x => k + ':' + x)); skipped.push(...w.skipped.map(x => k + ':' + x));
    }
    const after = getBlend(sc);
    return { ok: true, master: S.master, written, skipped, mismatches: after.mismatches };
  }
  /* Công tắc tổng. TẮT: ghi 0 xuống mọi chỗ cũ (IK sống tắt, về FK thuần) nhưng
     GIỮ blends mong muốn trong sc.ikfkblend để bật lại là về như cũ. BẬT: ghi
     lại blends mong muốn xuống mọi chỗ cũ. */
  function setMaster(sc, on) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    const S = st(sc);
    S.master = !!on;
    const keys = chainKeys(sc);
    if (!S.master) {
      for (const k of keys) { if (S.blends[k] == null) S.blends[k] = hasIKFK2() ? IKFK2.getBlend(sc, k) : 1; writeBlendDown(sc, k, 0); }
      for (const le of layerEntries()) if (le.key) le.blend = 0;
      return { ok: true, master: false, note: 'IK tổng TẮT — mọi IK sống về 0, pose về FK thuần; blend mong muốn vẫn giữ trong sc.ikfkblend.blends' };
    }
    const w = [];
    for (const k of keys) { const v = S.blends[k] != null ? S.blends[k] : 1; S.blends[k] = v; const r = writeBlendDown(sc, k, v); w.push(...r.written.map(x => k + ':' + x)); }
    return { ok: true, master: true, written: w, note: 'IK tổng BẬT — blend mong muốn đã ghi lại xuống các module cũ' };
  }
  /* Use_CTRL: false = từ nay setBlend/sync bỏ qua CTRL2.fkik (control rig tắt,
     IKFK2 + layer tab 8 làm chủ); true = đồng bộ lại cả CTRL2. */
  function setUseCtrl(sc, on) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    const S = st(sc);
    S.useCtrl = !!on;
    if (S.useCtrl && S.master) syncBlends(sc);
    return { ok: true, useCtrl: S.useCtrl, note: S.useCtrl ? 'Use_CTRL BẬT — CTRL2.fkik được đồng bộ cùng blend' : 'Use_CTRL TẮT — CTRL2.fkik bị bỏ qua (không ghi, không đọc), IKFK2 + layer tab 8 làm chủ' };
  }
  function setAutoBakeBeforeExport(sc, on) {
    if (!sc) return { ok: false, missing: ['không có rig (sc null)'] };
    st(sc).autoBakeBeforeExport = !!on;
    return { ok: true, autoBakeBeforeExport: !!on };
  }
  function status(sc) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    const g = getBlend(sc);
    return { ok: true, master: g.master, useCtrl: g.useCtrl, blends: g.blends, active: g.active,
      mismatches: g.mismatches, chains: chainKeys(sc), autoBakeBeforeExport: st(sc).autoBakeBeforeExport,
      modules: { pose: hasPOSE(), ikfk2: hasIKFK2(), ikfk3: hasIKFK3(), ctrl2: hasCTRL2(), rigify: hasRIGIFY() },
      playbackHookInstalled: !!st(sc)._hookFn, preExportHookInstalled: !!st(sc)._preExportFn };
  }

  /* ---------------- 2 · BLEND IK/FK TỪNG CHI ---------------- */
  /* Giải 1 chuỗi với blend của nó (0 = giữ FK, 1 = IK hẳn). Master OFF -> không
     giải gì, trả blended 0. Ưu tiên IKFK2.solveBlended; thiếu IKFK2 thì fallback
     POSE.twoBone + nội suy góc FK/IK (chỉ chuỗi 2 xương; chuỗi dài fallback
     FABRIK/CCD qua POSE.solveChain + slerp). */
  function solveBlended(p, key, T, pole, o = {}) {
    const sc = p && p.sc;
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    const d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    if (!T || T.length !== 3 || T.some(v => !Number.isFinite(v))) return { ok: false, missing: ['đích IK phải là [x, y, z] số'] };
    const S = st(sc);
    const blend = o.blend != null ? clamp01(o.blend) : (S.blends[key] != null ? S.blends[key] : (hasIKFK2() ? IKFK2.getBlend(sc, key) : 1));
    if (!S.master || blend <= 0) return { ok: true, key, blended: 0, skipped: S.master ? 'blend = 0' : 'master IK đang TẮT', joints: d.joints.slice() };
    const P = pole || (hasIKFK3() ? IKFK3.getPole(sc, key) : null) || (hasIKFK2() ? IKFK2.st(sc).poles[key] : null) || null;
    if (hasIKFK2() && typeof IKFK2.solveBlended === 'function') {
      const r = IKFK2.solveBlended(p, { ...d, key }, T, P, { ...o, blend });
      return { ok: !!r.ok, key, blended: r.blended != null ? r.blended : blend, err: r.err, reached: r.reached, joints: d.joints.slice(), via: 'IKFK2.solveBlended' };
    }
    /* fallback: giải IK hẳn rồi slerp từng khớp theo blend */
    const p0 = POSE.clone(p);
    let res;
    if (d.type === 'two') res = POSE.twoBone(p, ...d.joints, T, P, { keepEnd: o.keepEnd !== false, twist: o.twist ?? 0 });
    else res = POSE.solveChain(p, d, T, P, { keepEnd: o.keepEnd !== false, solver: o.solver });
    if (blend < 1) for (const j of d.joints) p.r[j] = M.qslerp(p0.r[j], p.r[j], blend);
    return { ok: true, key, blended: blend, err: res.err, reached: res.reached, joints: d.joints.slice(), via: 'fallback POSE + slerp (IKFK2 chưa nạp)' };
  }

  /* ---------------- 5 · ĐÁNH GIÁ POSE SỐNG (dùng chung phát lại + bake) -------- */
  /* jobs phát lại: chuỗi có đích lưu trong IKFK3.targets (đặt bằng snap FK→IK
     hoặc IKFK3.setTarget). */
  function playbackJobs(sc) {
    if (!hasIKFK3()) return [];
    const S3 = IKFK3.st(sc);
    return Object.keys(S3.targets || {}).map(k => ({ key: k, target: S3.targets[k].slice() })).filter(j => descOf(sc, j.key));
  }
  /* Pose ở frame f với MỌI IK sống đã áp (thứ tự xem header). Master OFF -> trả
     đúng pose FK gốc (POSE.sample), không áp gì thêm. */
  function evalLivePose(sc, anim, f) {
    const p = POSE.sample(sc, anim, f);
    if (!st(sc).master) return p;
    /* 1) lớp IK tab 8 (A.U.layer) */
    const layer = layerEntries().filter(c => c.on && c.blend > 0 && c.target);
    if (layer.length && typeof POSE.evalLayer === 'function') POSE.evalLayer(sc, anim, f, layer, p);
    /* 2) lớp sống riêng IKFK2 */
    if (hasIKFK2() && typeof IKFK2.evalLive === 'function') {
      try { const p2 = IKFK2.evalLive(sc, anim, f, p); p.r = p2.r; p.t = p2.t; } catch (e) { /* evalLive tự guard chuỗi thiếu */ }
    }
    if (!hasIKFK3()) return p;
    const S3 = IKFK3.st(sc);
    /* 3) auto-IK (chuỗi bật + đã có đích lưu) */
    if (typeof IKFK3.applyAutoIK === 'function') { try { IKFK3.applyAutoIK(p, sc); } catch (e) { /* thiếu đích thì applyAutoIK báo missing, không crash */ } }
    /* 4) ghim IK theo khoảng frame (ghim trước, blend key thắng sau) */
    for (const key of Object.keys(S3.pins || {})) {
      const pin = IKFK3.pinAt(sc, key, f);
      if (!pin) continue;
      const d = descOf(sc, key); if (!d) continue;
      const p0 = POSE.clone(p);
      IKFK3.solveOne(p, d, pin.target, pin.pole || IKFK3.getPole(sc, key) || null, {});
      if (pin.blend < 1) for (const j of d.joints) p.r[j] = M.qslerp(p0.r[j], p.r[j], pin.blend);
    }
    /* 5) blend keyframe theo thời gian */
    for (const j of playbackJobs(sc)) {
      const d = descOf(sc, j.key); if (!d) continue;
      const blend = IKFK3.getBlendAt(sc, j.key, f);
      if (blend <= 0) continue;
      const p0 = POSE.clone(p);
      IKFK3.solveOne(p, d, j.target, j.pole || IKFK3.getPole(sc, j.key) || null, {});
      if (blend < 1) for (const jj of d.joints) p.r[jj] = M.qslerp(p0.r[jj], p.r[jj], blend);
    }
    /* 6) V9 TÍCH HỢP (đội C, IKPOLE.HOOK_SPEC 3): IK pole 2-bone cho chuỗi đang
       bật (force:true). Đặt ở đây vì hook phát lại 71 gọi evalLivePose rồi vẽ
       lại pose — nếu chỉ nối ở hook 27 thì pose này ghi đè mất. Chưa đặt đích
       thì đích = đầu mút hiện tại, cực mặc định tính từ tư thế hiện tại → gần
       như giữ nguyên tư thế. */
    if (typeof IKPOLE !== 'undefined' && IKPOLE.chainKeys) { try { for (const key of IKPOLE.chainKeys(sc)) if (IKPOLE.isEnabled(sc, key)) IKPOLE.solveChain(sc, p, key, { force: true }); } catch (e) { /* pole lỗi thì giữ pose đã giải */ } }
    /* 7) V9 TÍCH HỢP (đội F): constraints (copy/limit) sau cùng — kẹp thắng mọi IK sống — trước khi vẽ/bake. */
    if (typeof CONSTRAINTS !== 'undefined' && CONSTRAINTS.applyConstraints) { try { CONSTRAINTS.applyConstraints(sc, p); } catch (e) { /* constraints lỗi thì giữ pose đã giải */ } }
    return p;
  }

  /* ---------------- 3 · SNAP IK↔FK (đo sai số thật, mm) ---------------- */
  /* Snap IK→FK: pose IK hiện tại (p) được lưu làm FK của chuỗi (qua
     IKFK3.snapIKtoFK). Đo 2 số: (a) áp góc đã lưu lên BẢN SAO của chính pose p
     (cha/mẹ giữ nguyên) — phải khớp gần như tuyệt đối vì snap chỉ chép quat;
     (b) áp lên pose NGHỈ (cách đo của IKFK3.selfCheck) — số này lộ lệch do
     hông/cha khác tư thế nghỉ. Báo cả 2, không giấu số nào. */
  function snapIKtoFK(sc, p, key) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    if (!p || !p.r) return { ok: false, missing: ['chưa có pose p để snap (truyền POSE.sample(sc, anim, frame))'] };
    if (!hasIKFK3()) return { ok: false, missing: ['thiếu module IKFK3 (54_ikfk3.js chưa nạp)'] };
    const d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const endBefore = endPos(p, d);
    const r = IKFK3.snapIKtoFK(p, key);
    if (!r.ok) return r;
    const saved = IKFK3.st(sc).fkPose[key];
    if (!saved) return { ok: false, missing: ['snap xong nhưng không thấy fkPose lưu cho ' + key] };
    const pClone = POSE.clone(p);
    for (const j of d.joints) { pClone.r[j] = saved.r[j].slice(); pClone.t[j] = saved.t[j].slice(); }
    const errCloneMm = mm(M.dist(endBefore, endPos(pClone, d)));
    const pRest = POSE.fromRest(sc);
    for (const j of d.joints) { pRest.r[j] = saved.r[j].slice(); pRest.t[j] = saved.t[j].slice(); }
    const errRestMm = mm(M.dist(endBefore, endPos(pRest, d)));
    return { ok: true, key, joints: d.joints.slice(), errorMm: errCloneMm, errorRestMm: errRestMm,
      targetMm: 0.5, pass: errCloneMm <= 0.5,
      note: 'errorMm = áp góc FK đã snap lên bản sao pose IK (chuẩn ≤0,5 mm); errorRestMm = áp lên pose nghỉ (cách đo IKFK3.selfCheck, lộ lệch hông/cha)' };
  }
  /* Snap FK→IK: đặt đích IK tại đầu mút FK hiện tại (qua IKFK3.snapFKtoIK),
     rồi giải lại IK từ pose NGHỈ tới đích đó và đo sai số giải (mm). Đích =
     đầu mút FK nên sai số đặt đích = 0 theo định nghĩa; số đo thật là sai số
     khi giải lại từ nghỉ (solver có tới được đích không). */
  function snapFKtoIK(sc, p, key) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    if (!p || !p.r) return { ok: false, missing: ['chưa có pose p để snap (truyền POSE.sample(sc, anim, frame))'] };
    if (!hasIKFK3()) return { ok: false, missing: ['thiếu module IKFK3 (54_ikfk3.js chưa nạp)'] };
    const d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key] };
    const endBefore = endPos(p, d);
    const r = IKFK3.snapFKtoIK(p, key);
    if (!r.ok) return r;
    const target = IKFK3.getTarget(sc, key);
    const placeErrMm = mm(M.dist(endBefore, target));
    let solveErrMm = 0, solveNote = '';
    if (d.type === 'two' || d.type === 'fabrik' || d.type === 'finger') {
      const pRest = POSE.fromRest(sc);
      const s = IKFK3.solveOne(pRest, d, target, IKFK3.getPole(sc, key) || null, {});
      solveErrMm = mm(s.err != null ? s.err : M.dist(endPos(pRest, d), target));
      solveNote = 'giải lại từ pose nghỉ tới đích đã snap';
    } else solveNote = 'chuỗi look/hips: đầu mút không dịch khi giải nên sai số giải = 0 theo định nghĩa';
    return { ok: true, key, joints: d.joints.slice(), target: target.slice(), placeErrMm, errorMm: solveErrMm,
      targetMm: 0.5, pass: solveErrMm <= 0.5, solveNote,
      note: 'placeErrMm = đích so với đầu mút FK (luôn 0 vì đích đặt tại đó); errorMm = sai số giải lại từ nghỉ (chuẩn ≤0,5 mm)' };
  }
  function snapIKtoFKFrame(sc, anim, f, key) {
    if (!anim) return { ok: false, missing: ['chưa có clip (anim null)'] };
    return snapIKtoFK(sc, evalLivePose(sc, anim, f), key);
  }
  function snapFKtoIKFrame(sc, anim, f, key) {
    if (!anim) return { ok: false, missing: ['chưa có clip (anim null)'] };
    return snapFKtoIK(sc, POSE.sample(sc, anim, f), key);
  }
  function snapAll(sc, p, dir, o = {}) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    const keys = chainKeys(sc, o);
    const per = {}, errs = [], missing2 = [];
    for (const k of keys) {
      const r = dir === 'fkToIk' ? snapFKtoIK(sc, p, k) : snapIKtoFK(sc, p, k);
      per[k] = r;
      if (r.ok) errs.push(r.errorMm);
      else missing2.push(...(r.missing || []));
    }
    const maxErr = errs.length ? Math.max(...errs) : null;
    return { ok: errs.length > 0, dir, per, maxErrorMm: maxErr, targetMm: 0.5,
      pass: maxErr != null && maxErr <= 0.5, missing: missing2 };
  }
  function snapAllFrames(sc, anim, f, dir, o = {}) {
    if (!anim) return { ok: false, missing: ['chưa có clip (anim null)'] };
    const p = dir === 'fkToIk' ? POSE.sample(sc, anim, f) : evalLivePose(sc, anim, f);
    return snapAll(sc, p, dir, o);
  }

  /* ---------------- 4 · BAKE IK→FK KHI XUẤT (gap 12) ---------------- */
  /* Đo sai số 1 frame: pose sống (live) so với pose sau khi nướng + đọc lại. */
  function measureFrameError(sc, anim, k, joints) {
    const pLive = evalLivePose(sc, anim, k);
    const WL = POSE.world(pLive);
    const pAfter = POSE.sample(sc, anim, k);
    const WA = POSE.world(pAfter);
    let max = 0, sum = 0, worst = null;
    for (const j of joints) {
      const e = M.dist(M.m4pos(WL[j]), M.m4pos(WA[j]));
      sum += e; if (e > max) { max = e; worst = j; }
    }
    return { maxMm: mm(max), meanMm: mm(sum / Math.max(1, joints.length)), worstJoint: worst };
  }
  function liveSources(sc, anim) {
    const src = [];
    if (layerEntries().some(c => c.on && c.blend > 0 && c.target)) src.push('layer(tab8)');
    if (hasIKFK2() && IKFK2.liveOn(sc).length) src.push('ikfk2-live(' + IKFK2.liveOn(sc).map(c => c.key).join(',') + ')');
    if (hasIKFK3()) {
      const S3 = IKFK3.st(sc);
      if (IKFK3.autoIKKeys(sc).length) src.push('autoIK(' + IKFK3.autoIKKeys(sc).join(',') + ')');
      if (Object.keys(S3.blendKeys || {}).some(k => (S3.blendKeys[k] || []).length)) src.push('blendKeys');
      if (Object.keys(S3.pins || {}).some(k => (S3.pins[k] || []).length)) src.push('pins');
      if (Object.keys(S3.targets || {}).length && Object.keys(S3.blendKeys || {}).length === 0) src.push('targets(đã lưu, chưa có blendKey — chỉ áp qua auto-IK/pin nếu bật)');
    }
    return src;
  }
  /* Nướng toàn bộ IK sống về keyframe FK thuần, ĐO sai số thật từng frame.
     Không đổi clip khi không có IK sống nào (trả frames 0, error 0). Ghi bằng
     POSE.writeFrame cho mọi xương (giữ cả t của hông/chi co giãn). Clip sau
     bake: đọc lại từng frame và so với pose sống TRƯỚC bake — max error là
     sai số bake thật (mục tiêu 0,0 mm; thực tế chỉ còn sai số Float32). */
  function bakeToFK(sc, clip, o = {}) {
    const missing = requireCore(sc);
    if (missing.length) return { ok: false, missing };
    if (!clip || !clip.n) return { ok: false, missing: ['chưa có clip (clip null hoặc 0 frame)'] };
    if (!st(sc).master && !o.force) return { ok: true, frames: 0, skipped: true, errorMm: 0, note: 'Master IK đang TẮT — clip đã là FK thuần, không có gì để bake (truyền force:true để bake ép)' };
    const joints = (o.joints || sc.joints).slice();
    const src = liveSources(sc, clip);
    if (!src.length && !o.force) return { ok: true, frames: 0, skipped: true, errorMm: 0, sources: src, note: 'Không có IK sống nào đang bật (layer/live/auto-IK/blendKey/pin đều trống) — clip giữ nguyên' };
    /* Chụp pose sống TRƯỚC bake để so sánh (không đọc lại từ clip đã ghi).
       Chụp 1 lần duy nhất rồi dùng lại cho cả ghi + đo (tránh đánh giá live
       2–3 lần/frame). */
    const livePoses = [];
    for (let k = 0; k < clip.n; k++) livePoses.push(evalLivePose(sc, clip, k));
    const liveWorld = livePoses.map(p => POSE.world(p));
    for (let k = 0; k < clip.n; k++) POSE.writeFrame(clip, k, livePoses[k], joints);
    let maxErr = 0, sumErr = 0, worstFrame = 0;
    const perFrame = [];
    for (let k = 0; k < clip.n; k++) {
      const pAfter = POSE.sample(sc, clip, k), WA = POSE.world(pAfter), WL = liveWorld[k];
      let m = 0;
      for (const j of joints) m = Math.max(m, M.dist(M.m4pos(WL[j]), M.m4pos(WA[j])));
      const eMm = mm(m);
      perFrame.push(eMm); sumErr += eMm;
      if (eMm > maxErr) { maxErr = eMm; worstFrame = k; }
    }
    return { ok: true, frames: clip.n, errorMm: maxErr, meanErrorMm: +(sumErr / Math.max(1, clip.n)).toFixed(3),
      worstFrame, maxPerFrame: perFrame, joints: joints.length, sources: src,
      targetMm: 0, pass: maxErr <= 0.0005,
      note: 'errorMm = sai số vị trí khớp lớn nhất (mọi xương, mọi frame) giữa pose sống trước bake và clip sau bake đọc lại' };
  }
  /* Bake chia nhỏ theo chunk để UI hiện tiến trình + hủy được. Trả Promise.
     o = { chunkFrames (mặc định 8), onProgress({done,total,pct,step,etaMs}),
     signal (AbortSignal) hoặc cancelled ({cancelled:true} để hủy) }. Hủy giữa
     chừng thì KHÔI PHỤC clip về snapshot trước bake (không để clip nướng dở). */
  function bakeToFKAsync(sc, clip, o = {}) {
    return new Promise(resolve => {
      const missing = requireCore(sc);
      if (missing.length) return resolve({ ok: false, missing });
      if (!clip || !clip.n) return resolve({ ok: false, missing: ['chưa có clip (clip null hoặc 0 frame)'] });
      const snap = (typeof POSE.snapshot === 'function') ? POSE.snapshot(clip, sc.joints) : null;
      const joints = (o.joints || sc.joints).slice();
      const src = liveSources(sc, clip);
      if (!src.length && !o.force) return resolve({ ok: true, frames: 0, skipped: true, errorMm: 0, sources: src, note: 'Không có IK sống nào đang bật — clip giữ nguyên' });
      const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const now = () => ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now());
      const livePoses = [];
      for (let k = 0; k < clip.n; k++) livePoses.push(evalLivePose(sc, clip, k));
      const liveWorld = livePoses.map(p => POSE.world(p));
      const chunk = Math.max(1, o.chunkFrames || 8);
      let done = 0;
      const isCancelled = () => (o.signal && o.signal.aborted) || (o.cancelled && o.cancelled.cancelled);
      const step = () => {
        if (isCancelled()) {
          if (snap && typeof POSE.restore === 'function') POSE.restore(clip, snap);
          return resolve({ ok: false, cancelled: true, framesDone: done, frames: clip.n, note: 'Đã hủy — clip đã khôi phục về trước bake' });
        }
        const end = Math.min(clip.n, done + chunk);
        for (let k = done; k < end; k++) POSE.writeFrame(clip, k, livePoses[k], joints);
        done = end;
        const el = now() - t0, per = el / Math.max(1, done), etaMs = Math.round(per * (clip.n - done));
        if (typeof o.onProgress === 'function') {
          try { o.onProgress({ done, total: clip.n, pct: Math.round(done / clip.n * 100), step: 'Đang nướng frame ' + done + '/' + clip.n, etaMs }); } catch (e) { /* progress lỗi thì vẫn nướng tiếp */ }
        }
        if (done < clip.n) { setTimeout(step, 0); return; }
        let maxErr = 0, sumErr = 0, worstFrame = 0;
        const perFrame = [];
        for (let k = 0; k < clip.n; k++) {
          const WA = POSE.world(POSE.sample(sc, clip, k)), WL = liveWorld[k];
          let m = 0;
          for (const j of joints) m = Math.max(m, M.dist(M.m4pos(WL[j]), M.m4pos(WA[j])));
          const eMm = mm(m);
          perFrame.push(eMm); sumErr += eMm;
          if (eMm > maxErr) { maxErr = eMm; worstFrame = k; }
        }
        resolve({ ok: true, frames: clip.n, errorMm: maxErr, meanErrorMm: +(sumErr / Math.max(1, clip.n)).toFixed(3),
          worstFrame, maxPerFrame: perFrame, joints: joints.length, sources: src, targetMm: 0, pass: maxErr <= 0.0005,
          ms: Math.round(now() - t0) });
      };
      setTimeout(step, 0);
    });
  }
  /* Hàm để đội tích hợp nối vào đường xuất: chạy bake đồng bộ NGAY (S.preExport
     là vòng lặp đồng bộ, xem 12_ui.js preExport()). Chỉ bake khi cờ tự-bake
     đang BẬT và có clip hiện tại. KHÔNG tự đăng ký — đội tích hợp gọi
     installPreExportHook() 1 lần lúc khởi tạo UI (71) hoặc ghi INTEGRATION. */
  function preExportBake(sc, anim) {
    const A = getA();
    const clip = anim || (A && A.S ? A.S.anim : null);
    if (!sc) return { ok: false, missing: ['không có rig (sc null)'] };
    if (!clip) return { ok: true, frames: 0, skipped: true, errorMm: 0, note: 'Chưa có clip — không bake gì trước xuất' };
    if (!st(sc).autoBakeBeforeExport) return { ok: true, frames: 0, skipped: true, errorMm: 0, note: 'Tự bake trước khi xuất đang TẮT — xuất clip nguyên trạng (có thể còn IK sống)' };
    const r = bakeToFK(sc, clip);
    if (A && A.log) { try { A.log('IKFKBLEND bake trước xuất: ' + r.frames + ' frame · sai số tối đa ' + r.errorMm + ' mm'); } catch (e) { /* log lỗi thì thôi */ } }
    return r;
  }
  /* Đăng ký preExportBake vào S.preExport (đường xuất chung của makeBVH/makeGLB/
     makeFBX ở 12_ui.js). Idempotent: gọi 2 lần cũng chỉ đăng ký 1 fn. Trả hàm
     gỡ để UI tắt cờ có thể gỡ hook. */
  function installPreExportHook(sc) {
    const A = getA();
    if (!A || !A.S || !Array.isArray(A.S.preExport)) return { ok: false, missing: ['S.preExport chưa sẵn sàng (12_ui.js chưa nạp hoặc chưa tạo S) — xem INTEGRATION-NEEDED'] };
    const S = st(sc);
    if (S._preExportFn) return { ok: true, already: true, note: 'Hook bake-trước-xuất đã đăng ký từ trước' };
    const fn = () => { try { preExportBake(sc); } catch (e) { if (A.log) A.log('IKFKBLEND preExport lỗi: ' + e.message); } };
    S._preExportFn = fn;
    A.S.preExport.push(fn);
    return { ok: true, note: 'Đã đăng ký bake-trước-xuất vào S.preExport (chạy trước BVH.write / GLTF.write / FBX.write trong makeBVH/makeGLB/makeFBX)' };
  }
  function removePreExportHook(sc) {
    const A = getA();
    const S = st(sc);
    if (!S._preExportFn) return { ok: true, already: false, note: 'Chưa đăng ký hook bake-trước-xuất' };
    if (A && A.S && Array.isArray(A.S.preExport)) {
      const i = A.S.preExport.indexOf(S._preExportFn);
      if (i >= 0) A.S.preExport.splice(i, 1);
    }
    S._preExportFn = null;
    return { ok: true, note: 'Đã gỡ hook bake-trước-xuất khỏi S.preExport' };
  }

  /* ---------------- 5 · HOOK PHÁT LẠI (gap 10) ---------------- */
  /* Đăng ký 1 hook vào S.hooks (chạy mỗi frame trong tick(), 12_ui.js l.251,
     SAU khi tick đã gọi VIEW.pose(targetItem, anim, f) với pose FK). Hook này
     đánh giá lại pose sống bằng evalLivePose rồi vẽ lại bằng VIEW.poseW — nên
     auto-IK / blend keyframe / ghim IK có tác dụng NGAY lúc phát lại, không
     cần nướng trước. Đăng ký sau hook IKFK2 (27) nên pose của hook này thắng
     (nó bao gồm cả evalLive của IKFK2). Hook tự try/catch + guard null: lỗi
     không làm sập tick (tick tắt tiếng hook lỗi sau lần đầu — xem 12_ui.js). */
  function installPlaybackHooks(sc) {
    const A = getA();
    if (!A || !A.S || !Array.isArray(A.S.hooks)) return { ok: false, missing: ['S.hooks chưa sẵn sàng (12_ui.js chưa nạp hoặc chưa tạo S) — xem INTEGRATION-NEEDED'] };
    if (!A.VIEW || typeof A.VIEW.poseW !== 'function') return { ok: false, missing: ['VIEW.poseW chưa sẵn sàng (08_render.js chưa nạp)'] };
    const S = st(sc);
    if (S._hookFn) return { ok: true, already: true, note: 'Hook phát lại đã đăng ký từ trước' };
    let logged = false;
    const fn = f => {
      try {
        const target = A.S.target, it = A.S.targetItem;
        if (!target || !it || it.sc !== target) return;
        if (target !== sc) return;   /* hook này chỉ phục vụ rig đã đăng ký */
        const anim = A.S.anim;
        if (!anim) return;
        if (!st(target).master) return;   /* master OFF: để nguyên pose FK của tick */
        const p = evalLivePose(target, anim, f);
        A.VIEW.poseW(it, POSE.world(p));
      } catch (e) {
        if (!logged) { logged = true; try { A.log('IKFKBLEND hook phát lại lỗi: ' + e.message); } catch (err) { /* bỏ qua */ } }
      }
    };
    S._hookFn = fn;
    A.S.hooks.push(fn);
    return { ok: true, note: 'Đã đăng ký hook phát lại vào S.hooks (chạy sau hook IKFK2, pose sống thắng pose FK của tick)' };
  }
  function removePlaybackHooks(sc) {
    const A = getA();
    const S = st(sc);
    if (!S._hookFn) return { ok: true, already: false, note: 'Chưa đăng ký hook phát lại' };
    if (A && A.S && Array.isArray(A.S.hooks)) {
      const i = A.S.hooks.indexOf(S._hookFn);
      if (i >= 0) A.S.hooks.splice(i, 1);
    }
    S._hookFn = null;
    return { ok: true, note: 'Đã gỡ hook phát lại khỏi S.hooks' };
  }
  function playbackHookStatus(sc) {
    const A = getA();
    const S = st(sc);
    return { installed: !!S._hookFn,
      inHooksArray: !!(A && A.S && Array.isArray(A.S.hooks) && S._hookFn && A.S.hooks.indexOf(S._hookFn) >= 0),
      master: S.master, autoIK: hasIKFK3() ? IKFK3.autoIKKeys(sc) : [],
      blendKeyChains: hasIKFK3() ? Object.keys(IKFK3.st(sc).blendKeys || {}).filter(k => (IKFK3.st(sc).blendKeys[k] || []).length) : [],
      pinChains: hasIKFK3() ? Object.keys(IKFK3.st(sc).pins || {}).filter(k => (IKFK3.st(sc).pins[k] || []).length) : [],
      liveChains: hasIKFK2() ? IKFK2.liveOn(sc).map(c => c.key) : [] };
  }

  /* ---------------- tự kiểm (rig mẫu, không đổi clip gốc) ---------------- */
  function selfCheck(sc, o = {}) {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const missing = requireCore(sc);
    if (missing.length) { row('Có đủ module lõi (POSE/M/SK)', false, missing.join('; ')); return { pass: 0, fail: 1, checks }; }
    const keys = chainKeys(sc);
    row('Có chuỗi tay/chân/cột sống để kiểm', keys.length >= 4, keys.join(', ') || 'không có chuỗi nào');
    /* 1 · master OFF -> solveBlended không giải, blend hiệu lực 0 */
    const p0 = POSE.fromRest(sc);
    const armKey = keys.indexOf('armL') >= 0 ? 'armL' : keys[0];
    const dArm = armKey ? descOf(sc, armKey) : null;
    if (dArm) {
      const W0 = POSE.world(p0), root = M.m4pos(W0[dArm.joints[0]]), end = M.m4pos(W0[dArm.joints[dArm.joints.length - 1]]);
      const dir = M.norm(M.sub(end, root));
      let restLen = 0; for (let i = 0; i < dArm.joints.length - 1; i++) restLen += M.dist(M.m4pos(W0[dArm.joints[i]]), M.m4pos(W0[dArm.joints[i + 1]]));
      const T = M.add(root, M.scl(dir, 0.8 * restLen));
      const prevMaster = st(sc).master;
      setMaster(sc, false);
      const rOff = solveBlended(POSE.clone(p0), armKey, T, null, {});
      row('1 · Master OFF: solveBlended không giải IK (blended 0)', rOff.ok && rOff.blended === 0, 'blended ' + rOff.blended);
      const gOff = getBlend(sc, armKey);
      row('1 · Master OFF: blend hiệu lực đọc từ module cũ = 0', gOff.activeBlend === 0, 'active ' + gOff.activeBlend);
      setMaster(sc, prevMaster);
      /* 2 · setBlend đồng bộ xuống IKFK2 + CTRL2 + layer */
      setBlend(sc, armKey, 0.5);
      const g = getBlend(sc, armKey);
      const syncOk = g.mismatches.length === 0;
      row('2 · setBlend 0.5: IKFK2/CTRL2/layer đồng bộ (không lệch)', syncOk, 'mismatches: ' + (g.mismatches.join('; ') || 'không có'), JSON.stringify(g.source));
      setBlend(sc, armKey, 1);
      /* 3 · snap 2 chiều trên chuỗi mẫu */
      const pIK = POSE.clone(p0);
      if (hasIKFK3()) IKFK3.solveOne(pIK, dArm, T, IKFK3.getPole(sc, armKey) || null, {});
      else if (dArm.type === 'two') POSE.twoBone(pIK, ...dArm.joints, T, null, {});
      const s1 = snapIKtoFK(sc, pIK, armKey);
      row('3 · Snap IK→FK ' + armKey + ': sai số ≤ 0,5 mm', s1.ok && s1.errorMm <= 0.5, s1.ok ? ('errorMm ' + s1.errorMm + ' · errorRestMm ' + s1.errorRestMm) : (s1.missing || []).join('; '));
      const s2 = snapFKtoIK(sc, POSE.clone(p0), armKey);
      row('3 · Snap FK→IK ' + armKey + ': sai số giải lại ≤ 0,5 mm', s2.ok && s2.errorMm <= 0.5, s2.ok ? ('errorMm ' + s2.errorMm + ' · placeErrMm ' + s2.placeErrMm) : (s2.missing || []).join('; '));
      /* 4 · bake 1 clip mẫu có IK sống (auto-IK armL tới đích T) */
      if (hasIKFK3()) {
        const anim = POSE.restAnim(sc, 31, 30, 'IKFKBLEND_check');
        const S3 = IKFK3.st(sc);
        const savedAuto = S3.autoIK[armKey], savedTgt = S3.targets[armKey] ? S3.targets[armKey].slice() : undefined;
        IKFK3.setTarget(sc, armKey, T);
        IKFK3.setAutoIK(sc, armKey, true);
        const b = bakeToFK(sc, anim);
        row('4 · Bake clip mẫu 31 frame (auto-IK): sai số tối đa ≤ 0,0005 mm', b.ok && b.errorMm <= 0.0005, b.ok ? ('errorMm ' + b.errorMm + ' · mean ' + b.meanErrorMm + ' mm · frame ' + b.frames) : (b.missing || []).join('; '), 'nguồn: ' + (b.sources || []).join(', '));
        if (savedTgt) S3.targets[armKey] = savedTgt; else delete S3.targets[armKey];
        IKFK3.setAutoIK(sc, armKey, !!savedAuto);
        setMaster(sc, prevMaster);
      } else row('4 · Bake clip mẫu', false, 'thiếu IKFK3 để tạo IK sống');
    } else row('1–4 · Snap/bake', false, 'không có chuỗi tay/chân nào để kiểm');
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, checks };
  }

  return { st, chainKeys, descOf, setMaster, setUseCtrl, setBlend, getBlend, syncBlends,
    setAutoBakeBeforeExport, status, solveBlended, evalLivePose, playbackJobs,
    snapIKtoFK, snapFKtoIK, snapIKtoFKFrame, snapFKtoIKFrame, snapAll, snapAllFrames,
    bakeToFK, bakeToFKAsync, preExportBake, installPreExportHook, removePreExportHook,
    installPlaybackHooks, removePlaybackHooks, playbackHookStatus, liveSources,
    measureFrameError, selfCheck, MAIN_CHAINS };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.IKFKBLEND = IKFKBLEND;
