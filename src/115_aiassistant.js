"use strict";
/* ===================================================================================
   115_aiassistant.js — AI ASSISTANT §16 (Đội 9)
   Trợ lý nhận lệnh text, thực thi bằng THUẬT TOÁN LOCAL THẬT (gọi đúng hàm của
   các module khác) — KHÔNG phải AI, KHÔNG gọi API (xem AIPROVIDER: Text LLM
   hiện "chưa kết nối"). Parser khớp từ khóa + tham số (số frame, hướng...).
   Lệnh nào chưa làm được thật thì trả lời "chưa làm được" + lý do — CẤM trả
   kết quả giả. Mọi sửa clip đều qua snapshot/restore khi ctx.apply=false
   (đo thử), và chỉ ghi thật khi ctx.apply=true (UI chụp snapshot hoàn tác
   trước khi gọi). Lệnh tạo clip mới (generate) trả về anim để UI đưa vào
   S.clips; lệnh retarget cần nhân vật đích (ctx.dstSc) mới làm được.
   Không chạm DOM.
   =================================================================================== */
const AIASSISTANT = (() => {
  const MM = 1000;
  const mm = v => +(v * MM).toFixed(1);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  const NOT_DONE = (why) => 'Chưa làm được — ' + why;

  /* ---------------- parser ---------------- */
  const RULES = [
    { intent: 'help', re: /help|tro giup|giup toi|cac lenh|lenh nao|huong dan/ },
    { intent: 'ai_status', re: /ai.*(that|real|key|ket noi|co khong)|dung ai|co ai khong|model ai/ },
    { intent: 'analyze_rig', re: /analy|phan tich.*rig|kiem tra rig|check rig|rig.*(tot|on dinh|co van de)/ },
    { intent: 'fix_balance', re: /balance|can bang|thang bang|mat can bang/ },
    { intent: 'realistic_jump', re: /jump.*(realistic|that|thuc|tu nhien|dep hon)|nhay.*(that|thuc|tu nhien|dep hon)|make.*jump/ },
    { intent: 'remove_foot_slide', re: /foot slid|sliding|truot chan|chan truot|truot ban chan/ },
    { intent: 'improve_sword_attack', re: /(sword|kiem).*(improv|cai thien|tot hon|hay hon|manh hon)|improv.*(sword|kiem)/ },
    { intent: 'heavy_landing', re: /(landing|tiep dat).*(heav|nang|manh|dam|chan that)|landing.*feel/ },
    { intent: 'generate_idle', re: /(idle|dung tho|dung yen).*(generat|tao|create)|generat.*(idle|dung tho)/ },
    { intent: 'run_4dir', re: /4[- ]?direction|4 huong|four direction|4-direction|chay 4 huong/ },
    { intent: 'retarget', re: /retarget|chuyen.*(animation|chuyen dong).*sang|chuyen doi.*animation/ },
    { intent: 'optimize_skeleton', re: /optim.*(skeleton|xuong|khung xuong)|toi uu.*(xuong|khung xuong|skeleton)|skeleton.*game/ },
  ];
  const COMMANDS = [
    'Analyze my character rig — kiểm rig, trả báo cáo số',
    'Fix the character\'s balance — sửa cân bằng (ZMP)',
    'Make this jump more realistic — physics correction + cleanup cho clip nhảy',
    'Remove foot sliding — khử trượt chân',
    'Improve the sword attack — cải thiện clip chém kiếm đang mở',
    'Make the landing feel heavier — tiếp đất nặng hơn (hạ hông thêm)',
    'Generate a 30-frame idle animation — tạo Idle procedural 30 frame',
    'Create a 4-direction running animation — tạo 4 clip chạy 4 hướng',
    'Retarget this animation to another character — cần mở thêm nhân vật đích',
    'Optimize the skeleton for game animation — báo cáo xương thừa/thiếu',
  ];
  function parseCommand(text) {
    const n = norm(text);
    let intent = 'unknown';
    for (const r of RULES) if (r.re.test(n)) { intent = r.intent; break; }
    const fm = n.match(/(\d+)\s*-?\s*frame/);
    const frames = fm ? clamp(Math.round(+fm[1]), 8, 600) : null;
    return { intent, frames, raw: text || '', normalized: n };
  }
  function helpText() {
    return 'Tôi là trợ lý local (không phải AI — Text LLM hiện chưa kết nối). Tôi làm được các lệnh sau bằng thuật toán local thật:\n' +
      COMMANDS.map((c, i) => (i + 1) + '. ' + c).join('\n') +
      '\nLệnh nào chưa làm được thật, tôi sẽ nói rõ "chưa làm được" thay vì bịa kết quả.';
  }

  /* ---------------- tiện ích ---------------- */
  // Chạy fn trên clip rồi hoàn lại (đo thử) khi apply=false; ghi thật khi apply=true.
  function withClip(anim, sc, apply, fn) {
    if (apply || !hasPOSE()) return fn();
    const snap = POSE.snapshot(anim, sc.joints);
    try { return fn(); }
    finally { POSE.restore(anim, snap); }
  }
  function needAnim(anim) {
    if (!anim || !anim.n) return { ok: false, answer: NOT_DONE('chưa có clip đang mở — mở hoặc tạo 1 clip trước rồi thử lại.') };
    return { ok: true };
  }

  /* ---------------- thực thi từng lệnh ---------------- */
  function doAnalyze(sc) {
    if (!sc || !sc.nodes) return { ok: false, answer: NOT_DONE('chưa có rig để phân tích — import nhân vật trước.') };
    const lines = [];
    const R = hasSK() ? SK.roles(sc) : {};
    const expected = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'shoulder_R', 'upperarm_L', 'lowerarm_L', 'hand_L', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'upperleg_R', 'lowerleg_R', 'foot_R'];
    const missingRoles = expected.filter(r => R[r] == null);
    const H = hasSK() ? SK.height(sc) : { h: 0, lo: 0 };
    lines.push('Rig "' + (sc.name || '?') + '": ' + sc.joints.length + ' xương / ' + sc.nodes.length + ' nút · ' + sc.meshes.length + ' mesh · cao ' + (H.h || 0).toFixed(2) + ' m · ' + (sc.anims ? sc.anims.length : 0) + ' clip.');
    lines.push('Vai trò: đủ ' + (expected.length - missingRoles.length) + '/' + expected.length + (missingRoles.length ? ' — thiếu: ' + missingRoles.join(', ') : ' (đủ).'));
    try {
      const rep = (typeof RIGCHECK !== 'undefined') ? RIGCHECK.report(sc) : null;
      if (rep) {
        lines.push('Cấu trúc: sâu nhất ' + rep.depth + ' tầng · gốc: ' + (rep.roots || []).join(', ') + ' · xương mồ côi: ' + (rep.orphans || []).length + ' · vòng lặp cha-con: ' + (rep.cycles || []).length + ' · trùng tên: ' + (rep.names.dup || []).length + '.');
        if (rep.symmetry && rep.symmetry.pairs) lines.push('Đối xứng trái/phải: ' + rep.symmetry.pairs + ' cặp · lệch lớn nhất ' + rep.symmetry.maxMm + ' mm ở ' + rep.symmetry.worst + ' · trung bình ' + rep.symmetry.meanMm + ' mm.');
        if (rep.skin) lines.push('Skin: ' + rep.skin.verts + ' đỉnh · chưa gắn da: ' + rep.skin.unweighted + ' · tổng weight lệch tối đa ' + rep.skin.sumErr + ' · tối đa ' + rep.skin.maxInf + ' xương/đỉnh · xương không kéo đỉnh nào: ' + (rep.skin.deadBones || []).length + ((rep.skin.deadBones || []).length ? ' (' + rep.skin.deadBones.slice(0, 5).join(', ') + ')' : '') + '.');
      }
    } catch (e) { lines.push('Báo cáo RIGCHECK không chạy được: ' + e.message); }
    if (hasPOSE() && typeof RIGIFY !== 'undefined') {
      try {
        const p = POSE.fromRest(sc);
        const b = RIGIFY.balanceFromPose(p, sc, {});
        if (b.ok) lines.push('Cân bằng tư thế nghỉ: CoM [' + b.com.join(', ') + '] · margin ZMP ' + b.zmpMarginMm + ' mm (' + (b.zmpInside ? 'trong biên hỗ trợ' : 'NGOÀI biên hỗ trợ') + ').');
      } catch (e) { lines.push('Không đo được cân bằng: ' + e.message); }
    }
    if (hasPOSE() && typeof FOOTLOCK !== 'undefined') {
      try {
        const pen = FOOTLOCK.measurePenetration(sc, POSE.fromRest(sc));
        if (pen.ok) lines.push('Lún sàn tư thế nghỉ: tối đa ' + pen.maxMm + ' mm (sàn y = ' + pen.floorYMm + ' mm).');
      } catch (e) { lines.push('Không đo được lún sàn: ' + e.message); }
    }
    return { ok: true, intent: 'analyze_rig', answer: 'Phân tích rig (đo thật trên rig hiện tại):\n' + lines.join('\n'), data: { joints: sc.joints.length, missingRoles, height: H.h } };
  }
  function doFixBalance(sc, anim, ctx) {
    if (!hasPOSE() || typeof RIGIFY === 'undefined') return { ok: false, intent: 'fix_balance', answer: NOT_DONE('thiếu module POSE/RIGIFY — chưa sửa cân bằng được.') };
    if (!sc || !sc.nodes) return { ok: false, intent: 'fix_balance', answer: NOT_DONE('chưa có rig.') };
    if (!anim || !anim.n) {
      const p = POSE.fromRest(sc);
      const b0 = RIGIFY.balanceFromPose(p, sc, {});
      if (!b0.ok) return { ok: false, intent: 'fix_balance', answer: NOT_DONE('không tính được cân bằng: ' + (b0.missing || []).join('; ')) };
      const r = RIGIFY.correctBalance(p, sc, { minMarginMm: 10 });
      return { ok: true, intent: 'fix_balance', applied: false,
        answer: 'Chưa có clip nên chỉ đo trên tư thế nghỉ (không ghi vào đâu): margin ZMP ' + b0.zmpMarginMm + ' mm → sau sửa thử ' + (r.ok ? r.afterMm : '—') + ' mm (dời hông ' + (r.ok ? r.shiftMm : 0) + ' mm). Mở 1 clip để sửa cả clip.',
        data: r };
    }
    const res = withClip(anim, sc, ctx.apply, () => {
      let worstBefore = Infinity, worstAfter = Infinity, fixed = 0;
      for (let k = 0; k < anim.n; k++) {
        const p = POSE.sample(sc, anim, k);
        const b0 = RIGIFY.balanceFromPose(p, sc, {});
        if (b0.ok) worstBefore = Math.min(worstBefore, b0.zmpMarginMm);
        let changed = false;
        if (b0.ok && b0.zmpMarginMm < 10) { const r = RIGIFY.correctBalance(p, sc, { minMarginMm: 10 }); if (r.ok) changed = true; }
        const b1 = RIGIFY.balanceFromPose(p, sc, {});
        if (b1.ok) worstAfter = Math.min(worstAfter, b1.zmpMarginMm);
        if (changed) { POSE.writeFrame(anim, k, p, sc.joints); fixed++; }
      }
      return { worstBeforeMm: worstBefore === Infinity ? null : +worstBefore.toFixed(1), worstAfterMm: worstAfter === Infinity ? null : +worstAfter.toFixed(1), fixedFrames: fixed, frames: anim.n };
    });
    return { ok: true, intent: 'fix_balance', applied: !!ctx.apply,
      answer: 'Sửa cân bằng clip "' + anim.name + '" (' + anim.n + ' frame): margin ZMP nhỏ nhất ' + res.worstBeforeMm + ' → ' + res.worstAfterMm + ' mm; sửa ' + res.fixedFrames + ' frame.' + (ctx.apply ? '' : ' (MỚI ĐO THỬ — chưa ghi vào clip; bấm lại với chế độ áp dụng để ghi thật.)'),
      data: res };
  }
  function doRealisticJump(sc, anim, ctx) {
    const na = needAnim(anim);
    if (!na.ok) return { ok: false, intent: 'realistic_jump', answer: na.answer };
    if (typeof AIGEN === 'undefined') return { ok: false, intent: 'realistic_jump', answer: NOT_DONE('thiếu module AIGEN.') };
    const res = withClip(anim, sc, ctx.apply, () => {
      const pc = AIGEN.physicsCorrect(sc, anim, {});
      const cl = AIGEN.cleanup(sc, anim, {});
      return { physics: pc, cleanup: cl };
    });
    if (!res.physics.ok) return { ok: false, intent: 'realistic_jump', answer: NOT_DONE((res.physics.missing || []).join('; ')) };
    return { ok: true, intent: 'realistic_jump', applied: !!ctx.apply,
      answer: 'Làm clip nhảy "' + anim.name + '" thực hơn (physics + cleanup, local thật): lún sàn tối đa ' + res.physics.maxPenBeforeMm + ' → ' + res.physics.maxPenAfterMm + ' mm; margin ZMP nhỏ nhất ' +
        res.physics.minZmpBeforeMm + ' → ' + res.physics.minZmpAfterMm + ' mm; sửa ' + res.physics.correctedFrames + '/' + anim.n + ' frame; cleanup bỏ ' + (res.cleanup.ok ? res.cleanup.spikesRemoved : 0) + ' gai.' +
        (ctx.apply ? '' : ' (MỚI ĐO THỬ — chưa ghi vào clip.)'),
      data: res };
  }
  function doRemoveFootSlide(sc, anim, ctx) {
    const na = needAnim(anim);
    if (!na.ok) return { ok: false, intent: 'remove_foot_slide', answer: na.answer };
    if (typeof AIGEN === 'undefined' || typeof FOOTLOCK === 'undefined') return { ok: false, intent: 'remove_foot_slide', answer: NOT_DONE('thiếu module AIGEN/FOOTLOCK.') };
    const res = withClip(anim, sc, ctx.apply, () => AIGEN.removeFootSlide(sc, anim, {}));
    if (!res.ok) return { ok: false, intent: 'remove_foot_slide', answer: NOT_DONE((res.missing || []).join('; ')) };
    return { ok: true, intent: 'remove_foot_slide', applied: !!ctx.apply,
      answer: 'Khử trượt chân clip "' + anim.name + '": trượt tối đa ' + res.beforeMaxMm + ' → ' + res.afterMaxMm + ' mm (trái ' + res.beforeMm.L + ' → ' + res.afterMm.L + ' mm, phải ' + res.beforeMm.R + ' → ' + res.afterMm.R + ' mm); ' + res.segments + ' đoạn tiếp xúc, ' + res.lockedFrames + ' frame đã khóa chân trụ.' + (ctx.apply ? '' : ' (MỚI ĐO THỬ — chưa ghi vào clip.)'),
      data: res };
  }
  function doImproveSword(sc, anim, ctx) {
    const na = needAnim(anim);
    if (!na.ok) return { ok: false, intent: 'improve_sword_attack', answer: na.answer };
    if (!/sword|kiem|attack|chem|slash|combo/i.test(anim.name || '')) return { ok: false, intent: 'improve_sword_attack', answer: NOT_DONE('clip đang mở là "' + anim.name + '" — không phải clip chém kiếm/tấn công. Mở clip Sword Attack (hoặc dùng Generator tạo) rồi thử lại.') };
    if (typeof AIGEN === 'undefined') return { ok: false, intent: 'improve_sword_attack', answer: NOT_DONE('thiếu module AIGEN.') };
    const res = withClip(anim, sc, ctx.apply, () => {
      const pc = AIGEN.physicsCorrect(sc, anim, {});
      const cl = AIGEN.cleanup(sc, anim, {});
      return { physics: pc, cleanup: cl };
    });
    if (!res.physics.ok) return { ok: false, intent: 'improve_sword_attack', answer: NOT_DONE((res.physics.missing || []).join('; ')) };
    return { ok: true, intent: 'improve_sword_attack', applied: !!ctx.apply,
      answer: 'Cải thiện clip chém kiếm "' + anim.name + '": lún sàn tối đa ' + res.physics.maxPenBeforeMm + ' → ' + res.physics.maxPenAfterMm + ' mm; sửa ' + res.physics.correctedFrames + '/' + anim.n + ' frame; cleanup bỏ ' + (res.cleanup.ok ? res.cleanup.spikesRemoved : 0) + ' gai (despike + làm mượt).' + (ctx.apply ? '' : ' (MỚI ĐO THỬ — chưa ghi vào clip.)'),
      data: res };
  }
  function doHeavyLanding(sc, anim, ctx) {
    const na = needAnim(anim);
    if (!na.ok) return { ok: false, intent: 'heavy_landing', answer: na.answer };
    if (!hasPOSE() || !hasSK()) return { ok: false, intent: 'heavy_landing', answer: NOT_DONE('thiếu module POSE/SK.') };
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, intent: 'heavy_landing', answer: NOT_DONE('rig thiếu xương hông.') };
    // frame tiếp đất = frame hông thấp nhất trong 1/3 cuối clip (hoặc toàn clip nếu clip ngắn)
    let landF = 0, minY = Infinity;
    for (let k = 0; k < anim.n; k++) { const y = POSE.world(POSE.sample(sc, anim, k))[R.hips][13]; if (y < minY) { minY = y; landF = k; } }
    const res = withClip(anim, sc, ctx.apply, () => {
      let penBefore = 0, penAfter = 0;
      const extraMm = 40;
      for (let k = landF; k < Math.min(anim.n, landF + 9); k++) {
        const p = POSE.sample(sc, anim, k);
        if (typeof FOOTLOCK !== 'undefined') { try { const m = FOOTLOCK.measurePenetration(sc, p); if (m.ok) penBefore = Math.max(penBefore, m.maxMm); } catch (e) {} }
        const W = POSE.world(p);
        const hip = [W[R.hips][12], W[R.hips][13], W[R.hips][14]];
        const fall = 1 - (k - landF) / 9;
        POSE.setWorldPos(p, R.hips, [hip[0], hip[1] - (extraMm / MM) * fall, hip[2]]);
        if (typeof FOOTLOCK !== 'undefined') { try { const fc = FOOTLOCK.floorClamp(sc, p, {}); if (fc.ok) penAfter = Math.max(penAfter, fc.maxPenAfterMm); } catch (e) {} }
        POSE.writeFrame(anim, k, p, [R.hips].concat(sc.joints.filter(j => j !== R.hips)));
      }
      return { landFrame: landF, extraMm, penBeforeMm: +penBefore.toFixed(1), penAfterMm: +penAfter.toFixed(1) };
    });
    return { ok: true, intent: 'heavy_landing', applied: !!ctx.apply,
      answer: 'Tiếp đất nặng hơn: frame tiếp đất (hông thấp nhất) là frame ' + res.landFrame + '/' + anim.n + '; hạ thêm hông ' + res.extraMm + ' mm rồi giảm dần trong 9 frame, chân chống lún sàn (lún tối đa trước ' + res.penBeforeMm + ' mm → sau ' + res.penAfterMm + ' mm).' + (ctx.apply ? '' : ' (MỚI ĐO THỬ — chưa ghi vào clip.)'),
      data: res };
  }
  function doGenerateIdle(sc, parsed, ctx) {
    if (typeof AIGEN === 'undefined') return { ok: false, intent: 'generate_idle', answer: NOT_DONE('thiếu module AIGEN.') };
    const frames = parsed.frames || 30;
    const r = AIGEN.generate(sc, 'idle', { frames, physics: true });
    if (!r.ok) return { ok: false, intent: 'generate_idle', answer: NOT_DONE((r.missing || []).join('; ')) };
    if (ctx.onNewClip) ctx.onNewClip(r.anim);
    return { ok: true, intent: 'generate_idle', anim: r.anim,
      answer: 'Đã tạo Idle (đứng thở, procedural — không phải AI): "' + r.name + '" — ' + r.frames + ' frame @ ' + r.fps + ' fps, ' + r.keyframes + ' key tư thế.' + (r.physics && r.physics.ok ? ' Physics: lún ' + r.physics.maxPenBeforeMm + ' → ' + r.physics.maxPenAfterMm + ' mm.' : ''),
      data: r };
  }
  function doRun4Dir(sc, parsed, ctx) {
    if (typeof AIGEN === 'undefined') return { ok: false, intent: 'run_4dir', answer: NOT_DONE('thiếu module AIGEN.') };
    const dirs = [0, 90, 180, 270];
    const made = [];
    for (const yaw of dirs) {
      const r = AIGEN.generate(sc, 'run', { frames: parsed.frames || 40, yawDeg: yaw, name: 'Run_' + yaw + 'deg_Procedural', physics: true });
      if (!r.ok) return { ok: false, intent: 'run_4dir', answer: NOT_DONE('tạo clip hướng ' + yaw + '° lỗi: ' + (r.missing || []).join('; ')) };
      if (ctx.onNewClip) ctx.onNewClip(r.anim);
      made.push({ yaw, name: r.name, frames: r.frames });
    }
    return { ok: true, intent: 'run_4dir',
      answer: 'Đã tạo 4 clip chạy 4 hướng (procedural, in-place, hướng = yaw hông): ' + made.map(m => m.name + ' (' + m.yaw + '°)').join(', ') + ' — mỗi clip ' + made[0].frames + ' frame, loop.',
      data: { clips: made } };
  }
  function doRetarget(sc, anim, ctx) {
    const na = needAnim(anim);
    if (!na.ok) return { ok: false, intent: 'retarget', answer: na.answer };
    const dst = ctx.dstSc;
    if (!dst || dst === sc || !dst.nodes) return { ok: false, intent: 'retarget', answer: NOT_DONE('chưa có nhân vật đích — mở thêm 1 file nhân vật nữa (nhân vật đích) rồi thử lại. Adapter Motion Retargeting Model AI cũng chưa hỗ trợ (xem khối AI Provider).') };
    if (typeof SOLVE === 'undefined' || typeof MOCAP === 'undefined') return { ok: false, intent: 'retarget', answer: NOT_DONE('thiếu module SOLVE/MOCAP — chưa retarget được.') };
    try {
      const tk = SOLVE.animToTake(sc, anim);
      const res = SOLVE.solve(dst, tk, {});
      if (!res || !res.anim) return { ok: false, intent: 'retarget', answer: NOT_DONE('SOLVE.solve không trả về clip (xem log).') };
      res.anim.name = anim.name + '_retargeted';
      if (!dst.anims) dst.anims = [];
      dst.anims.push(res.anim);
      if (ctx.onNewClip) ctx.onNewClip(res.anim, dst);
      return { ok: true, intent: 'retarget', anim: res.anim,
        answer: 'Đã retarget clip "' + anim.name + '" sang nhân vật "' + (dst.name || '?') + '" bằng solver local (animToTake → SOLVE.solve): ' + res.anim.n + ' frame, ' + res.anim.tracks.size + ' track.' + (res.warn && res.warn.length ? ' Cảnh báo: ' + res.warn.join('; ') : ''),
        data: { frames: res.anim.n, tracks: res.anim.tracks.size } };
    } catch (e) {
      return { ok: false, intent: 'retarget', answer: NOT_DONE('retarget lỗi: ' + e.message) };
    }
  }
  function doOptimize(sc) {
    if (!sc || !sc.nodes) return { ok: false, intent: 'optimize_skeleton', answer: NOT_DONE('chưa có rig.') };
    const lines = [];
    lines.push('Xương: ' + sc.joints.length + ' xương / ' + sc.nodes.length + ' nút.');
    let dead = [], tiny = [];
    try {
      if (typeof RIG !== 'undefined') {
        const ws = RIG.weightStats(sc);
        dead = ws.noWeightBones || [];
        lines.push('Xương biến dạng không kéo đỉnh nào: ' + dead.length + (dead.length ? ' (' + dead.slice(0, 8).join(', ') + (dead.length > 8 ? ', …' : '') + ')' : ' (không có).'));
        lines.push('Đỉnh chưa gắn da: ' + ws.unweighted + '/' + ws.verts + ' · tối đa ' + ws.maxInf + ' xương/đỉnh.');
      }
    } catch (e) { lines.push('Không đo được weight: ' + e.message); }
    if (hasSK()) {
      try {
        const W0 = SK.worldRest(sc);
        for (const j of sc.joints) {
          const p = sc.nodes[j].parent;
          if (p == null) continue;
          const a = [W0[j][12], W0[j][13], W0[j][14]], b = [W0[p][12], W0[p][13], W0[p][14]];
          const len = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
          if (len < 0.002) tiny.push(sc.nodes[j].name + ' (' + mm(len).toFixed(1) + ' mm)');
        }
        lines.push('Xương rất ngắn (<2 mm): ' + tiny.length + (tiny.length ? ' (' + tiny.slice(0, 8).join(', ') + ')' : ' (không có).'));
      } catch (e) { lines.push('Không đo được độ dài xương: ' + e.message); }
    }
    const removable = dead.length + tiny.length;
    lines.push('Ước tính gọn được: ' + removable + ' xương (' + sc.joints.length + ' → ' + (sc.joints.length - removable) + ') nếu bỏ xương không kéo đỉnh + xương <2 mm.');
    lines.push('LƯU Ý: đây là BÁO CÁO phân tích — chưa xóa xương nào. Xóa xương cần vòng riêng (chưa có chức năng xóa xương an toàn + cập nhật weight).');
    return { ok: true, intent: 'optimize_skeleton', answer: 'Tối ưu skeleton cho game (phân tích thật, chưa xóa):\n' + lines.join('\n'), data: { joints: sc.joints.length, deadBones: dead, tinyBones: tiny, removable } };
  }
  function doAiStatus() {
    if (typeof AIPROVIDER === 'undefined') return { ok: false, intent: 'ai_status', answer: NOT_DONE('chưa nạp module AI Provider.') };
    const list = AIPROVIDER.listAdapters();
    const lines = list.map(a => '- ' + a.label + ': ' + a.statusVi + ' — ' + a.detail);
    return { ok: true, intent: 'ai_status', answer: 'Trạng thái AI thật (Part 10.4):\n' + lines.join('\n') + '\nKết luận: hiện KHÔNG dùng được AI thật — mọi tính năng "AI" trong bản này đều là procedural/local, ghi rõ như vậy.', data: { adapters: list } };
  }

  /* ---------------- điều phối ---------------- */
  function execute(sc, anim, text, ctx) {
    ctx = ctx || {};
    const parsed = parseCommand(text);
    const base = { intent: parsed.intent, raw: text || '', applied: !!ctx.apply };
    if (!sc || !sc.nodes) {
      if (parsed.intent === 'help') return Object.assign(base, { ok: true, answer: helpText() });
      if (parsed.intent === 'ai_status') return Object.assign(base, doAiStatus());
      return Object.assign(base, { ok: false, answer: NOT_DONE('chưa có rig — import nhân vật trước.') });
    }
    try {
      switch (parsed.intent) {
        case 'help': return Object.assign(base, { ok: true, answer: helpText() });
        case 'ai_status': return Object.assign(base, doAiStatus());
        case 'analyze_rig': return Object.assign(base, doAnalyze(sc));
        case 'fix_balance': return Object.assign(base, doFixBalance(sc, anim, ctx));
        case 'realistic_jump': return Object.assign(base, doRealisticJump(sc, anim, ctx));
        case 'remove_foot_slide': return Object.assign(base, doRemoveFootSlide(sc, anim, ctx));
        case 'improve_sword_attack': return Object.assign(base, doImproveSword(sc, anim, ctx));
        case 'heavy_landing': return Object.assign(base, doHeavyLanding(sc, anim, ctx));
        case 'generate_idle': return Object.assign(base, doGenerateIdle(sc, parsed, ctx));
        case 'run_4dir': return Object.assign(base, doRun4Dir(sc, parsed, ctx));
        case 'retarget': return Object.assign(base, doRetarget(sc, anim, ctx));
        case 'optimize_skeleton': return Object.assign(base, doOptimize(sc));
        default: return Object.assign(base, { ok: false, answer: 'Tôi chưa hiểu lệnh này. ' + helpText() });
      }
    } catch (e) {
      return Object.assign(base, { ok: false, answer: NOT_DONE('lỗi khi thực thi (' + parsed.intent + '): ' + e.message) });
    }
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc, o = {}) {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const rowInfo = (name, value, detail) => checks.push({ name, st: 'INFO', value: String(value), detail: detail || '' });
    try {
      const samples = [
        ['Analyze my character rig', 'analyze_rig'], ["Fix the character's balance", 'fix_balance'],
        ['Make this jump more realistic', 'realistic_jump'], ['Remove foot sliding', 'remove_foot_slide'],
        ['Improve the sword attack', 'improve_sword_attack'], ['Make the landing feel heavier', 'heavy_landing'],
        ['Generate a 30-frame idle animation', 'generate_idle'], ['Create a 4-direction running animation', 'run_4dir'],
        ['Retarget this animation to another character', 'retarget'], ['Optimize the skeleton for game animation', 'optimize_skeleton'],
      ];
      for (const [text, want] of samples) {
        const p = parseCommand(text);
        row('0 · Parse "' + text + '" → ' + want, p.intent === want, 'intent=' + p.intent);
      }
      const pu = parseCommand('do something magical with AI please');
      row('0 · Lệnh lạ → unknown (không bịa intent)', pu.intent === 'unknown', 'intent=' + pu.intent);
      const pf = parseCommand('Generate a 45-frame idle animation');
      row('0 · Parse số frame "45-frame" → frames=45', pf.frames === 45, 'frames=' + pf.frames);
      if (!sc || !sc.nodes) { rowInfo('1 · Thực thi', 'không có rig — bỏ qua phần thực thi', ''); }
      else {
        // analyze: phải trả số thật
        const an = execute(sc, null, 'Analyze my character rig', {});
        row('1 · Analyze rig: ok + có số xương thật', an.ok === true && /xương/.test(an.answer), (an.answer || '').split('\n')[0]);
        // generate idle 30f thật (apply, tạo clip)
        const n0 = sc.anims.length;
        const gi = execute(sc, null, 'Generate a 30-frame idle animation', { apply: true });
        row('1 · Generate 30-frame idle: tạo clip thật 30f (procedural)',
          gi.ok === true && gi.anim && gi.anim.n === 30 && sc.anims.length === n0 + 1, gi.ok ? '"' + gi.anim.name + '" ' + gi.anim.n + 'f' : gi.answer);
        const anim = gi.ok ? gi.anim : null;
        // fix balance đo thử (apply=false) → không đổi clip
        if (anim) {
          const before = JSON.stringify(Array.from(anim.tracks.values()).map(t => Array.from(t.r || []).slice(0, 4)));
          const fb = execute(sc, anim, "Fix the character's balance", { apply: false });
          const after = JSON.stringify(Array.from(anim.tracks.values()).map(t => Array.from(t.r || []).slice(0, 4)));
          row('2 · Fix balance đo thử (apply=false): trả số + KHÔNG đổi clip',
            fb.ok === true && before === after, fb.ok ? 'margin ' + (fb.data ? fb.data.worstBeforeMm + ' → ' + fb.data.worstAfterMm : '?') + ' mm · clip nguyên vẹn: ' + (before === after) : fb.answer);
          const rf = execute(sc, anim, 'Remove foot sliding', { apply: false });
          row('2 · Remove foot sliding đo thử: trả số trượt trước/sau',
            rf.ok === true || (rf.ok === false && /thiếu module/.test(rf.answer || '')), rf.ok ? 'trượt ' + rf.data.beforeMaxMm + ' → ' + rf.data.afterMaxMm + ' mm' : rf.answer);
          const hl = execute(sc, anim, 'Make the landing feel heavier', { apply: false });
          row('2 · Heavy landing đo thử: tìm được frame tiếp đất + số hạ hông',
            hl.ok === true, hl.ok ? 'frame tiếp đất ' + hl.data.landFrame + ' · hạ thêm ' + hl.data.extraMm + ' mm' : hl.answer);
        }
        // improve sword khi clip không phải kiếm → phải nói "chưa làm được"
        const sw = execute(sc, anim, 'Improve the sword attack', { apply: false });
        row('3 · Improve sword attack khi clip là Idle: trả "chưa làm được", KHÔNG bịa kết quả',
          sw.ok === false && /Chưa làm được/.test(sw.answer || ''), (sw.answer || '').slice(0, 80) + '…');
        // retarget khi không có nhân vật đích → "chưa làm được"
        const rt = execute(sc, anim, 'Retarget this animation to another character', {});
        row('3 · Retarget khi không có nhân vật đích: trả "chưa làm được"',
          rt.ok === false && /Chưa làm được/.test(rt.answer || ''), (rt.answer || '').slice(0, 80) + '…');
        // realistic jump khi không có clip → "chưa làm được"
        const rj = execute(sc, null, 'Make this jump more realistic', {});
        row('3 · Realistic jump khi không có clip: trả "chưa làm được"',
          rj.ok === false && /Chưa làm được/.test(rj.answer || ''), (rj.answer || '').slice(0, 80) + '…');
        // optimize: báo cáo thật, không xóa xương
        const n1 = sc.joints.length;
        const op = execute(sc, null, 'Optimize the skeleton for game animation', {});
        row('3 · Optimize skeleton: báo cáo thật + KHÔNG xóa xương nào',
          op.ok === true && sc.joints.length === n1 && /chưa xóa/.test(op.answer || ''), op.ok ? 'gọn được ~' + op.data.removable + ' xương · joints vẫn ' + sc.joints.length : op.answer);
        // run 4 hướng: tạo 4 clip thật
        const r4 = execute(sc, null, 'Create a 4-direction running animation', { apply: true });
        row('4 · 4-direction run: tạo đủ 4 clip (yaw 0/90/180/270)',
          r4.ok === true && r4.data && r4.data.clips.length === 4, r4.ok ? r4.data.clips.map(c => c.name).join(', ') : r4.answer);
      }
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }

  const HOOK_SPEC = [
    '1. Nạp file: như HOOK_SPEC của 113 (sửa build.py glob → src/[0-9]*_*.js); hoặc thêm tay <script src="src/115_aiassistant.js"> + <script src="src/116_ui_aiassistant.js"> sau 114_ui_aigen.js (logic trước UI).',
    '2. Panel: 116_ui_aiassistant.js tự gắn khối #asstbox vào #p-pose lúc khởi tạo. UI gọi AIASSISTANT.execute(sc, S.anim, text, { apply, onNewClip, dstSc }) — xem file UI.',
    '3. Sửa clip (apply=true) phải qua clipEdit snapshot ở UI (116 đã làm) — AIASSISTANT KHÔNG tự chụp undo. Đo thử (apply=false) tự snapshot/restore trong module.',
    '4. Retarget cần nhân vật đích: UI truyền ctx.dstSc (scene đã import làm nguồn, S.animSrc) — chưa có thì assistant trả "chưa làm được".',
    '5. Test Node: node test-team9-node.js — AIASSISTANT.selfCheck(mannequin) phải PASS hết (trừ INFO khi thiếu rig).',
  ];

  return { RULES, COMMANDS, parseCommand, helpText, execute, selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AI_ASSISTANT = AIASSISTANT;
