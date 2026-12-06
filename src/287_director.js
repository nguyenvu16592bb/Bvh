"use strict";
/* ===================================================================================
   287_director.js — AI ANIMATION DIRECTOR (§17 MASTER — Đội 4, vòng aistudio)
   "Animation Director" cấp độ CẢNH (cao hơn cấp clip): user mô tả 1 cảnh bằng
   lời → Director chạy 12 bước của spec (§17) rồi ghép thành 1 animation
   sequence có dữ liệu thật (danh sách clip + timing + transition đã tính),
   không phải mô tả chữ.

   QUY TẮC TRUNG THỰC (bắt buộc, kế thừa từ AUDIT-AISTUDIO.md §17 + SPEC):
   HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI. Director chạy bằng prompt
   interpreter (regex tiếng Việt + Anh, có strip dấu) + procedural synthesis
   + dữ liệu library thật (Clipset12 159/160, Pose Library 153/154, AIGEN 113).
   Mọi output ghi rõ via: 'procedural' + aiModel: 'NOT CONNECTED'.
   - Generator vòng aigen (241+) HIỆN CHƯA GIAO FILE NÀO (0 file — audit §2):
     khi 1 giai đoạn không có clip trong library, Director GHI RÕ
     generatorStatus: 'chua-san-sang' + fallback pose (nếu có), KHÔNG bịa clip.
   - AIGEN 113 (generate/generateFromPrompt) là fallback procedural thật
     (key-pose → IK), chỉ dùng khi loại motion có bảng tư thế; ghi rõ nguồn.
   - Mọi con số timing đều tính từ duration thật của clip def (CLIPSET12.CLIPS
     durationS / AIGEN TABLES frames); chỗ nào ước lượng (VD khoảng cách chạy
     user chưa cho) đều ghi estimated: true + lý do, không giả vờ đo được.

   12 BƯỚC (§17) — Director là ORCHESTRATOR, không viết lại engine:
     (1) phân tích kịch bản      → parseScene (prompt interpreter)
     (2) chia giai đoạn          → splitPhases
     (3) chọn animation         → selectClips (library index thật)
     (4) tạo pose đầu           → openingPose (POSELIB seed / CASCADEUR PRESETS)
     (5) keyframe chính         → keyframesFor (frame bắt đầu/kết thúc mỗi clip)
     (6) inbetweening           → inbetweenPlan (TIMELINE.crossfadeClips khi có anim thật)
     (7) transition             → transitionPlan (nối AnimEdit 155–158 / TIMELINE 103)
     (8) kiểm tra vật lý        → validatePhysics (CASCADEUR 98 + QAREPAIR 129, cần anim thật)
     (9) kiểm tra tiếp xúc      → validateContact (QAREPAIR measureSlide/Penetration)
     (10) tạo camera preview    → cameraPlan (dữ liệu shot; preview cần trình duyệt + QAVIDEO 131)
     (11) ghép sequence         → assembleSequence (placement table + motion layer)
     (12) xuất sequence         → exportSequence (JSON thật) / buildSequence (merge anim thật)

   Không chạm DOM. Gắn window.BVHAPP.DIRECTOR khi có. UI ở 288.
   =================================================================================== */
const DIRECTOR = (() => {
  const VERSION = '1.0-director';
  const FPS_DEFAULT = 30;
  const PROCEDURAL_NOTE = 'AI Animation Director — PROCEDURAL (prompt interpreter + library thật + crossfade). KHÔNG có model AI thật, KHÔNG gọi API nào, KHÔNG phải mocap.';
  const AI_MODEL_STATUS = 'NOT CONNECTED';
  const SAMPLE_SCENE = 'chibi võ hiệp chạy đến trước đối thủ, rút kiếm, 3 nhát chém, nhảy lùi, về tư thế thủ';
  const TRANSITION_FRAMES = 6;       // crossfade giữa 2 giai đoạn (frame @30fps)
  const INTRA_PHASE_FRAMES = 4;      // crossfade giữa 2 clip trong cùng 1 giai đoạn
  const DRAW_DEFAULT_FRAMES = 15;    // rút kiếm: chưa có clip → 0,5 s ước lượng
  const GENERATOR_NOTE = 'Generator vòng aigen (241+) chưa giao file nào — Director chọn từ library; giai đoạn này ghi rõ generator chưa sẵn sàng, không bịa clip.';

  const hasCLIPSET = () => typeof CLIPSET12 !== 'undefined' && !!CLIPSET12.CLIPS;
  const hasAIGEN = () => typeof AIGEN !== 'undefined' && typeof AIGEN.listTypes === 'function';
  const hasPOSELIB = () => typeof POSELIB !== 'undefined' && !!POSELIB.SEED_AUTOPOSES;
  const hasTIMELINE = () => typeof TIMELINE !== 'undefined' && typeof TIMELINE.crossfadeClips === 'function';
  const hasCASCADEUR = () => typeof CASCADEUR !== 'undefined';
  const hasQAREPAIR = () => typeof QAREPAIR !== 'undefined';
  const hasQAVIDEO = () => typeof QAVIDEO !== 'undefined';

  /* ---------------- prompt interpreter ---------------- */
  function norm(s) {
    return (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  }
  /* Thứ tự ưu tiên: intent đặc thù trước, chung chung sau. Pattern viết trên text đã strip dấu. */
  const INTENT_RULES = [
    { intent: 'draw', label: 'Rút kiếm', re: /rut\s*kiem|tuot\s*kiem|rut\s*dao|rut\s*vu\s*khi|draw\s*(sword|blade|weapon|katana)|unsheath/ },
    { intent: 'attack', label: 'Tấn công / chém', re: /chem|slash|attack|tan\s*cong|danh|strike|hit\b/ },
    { intent: 'retreat', label: 'Nhảy lùi', re: /nhay\s*lui|nhay\s*ra\s*sau|lui\s*lai|nhay\s*ve\s*sau|jump\s*back|leap\s*back|retreat|fall\s*back|back\s*away/ },
    { intent: 'guard', label: 'Tư thế thủ', re: /tu\s*the\s*thu|thu\s*the|ve\s*thu|ve\s*the\s*thu|guard|ready\s*stance|defensive\s*stance|battle\s*stance|fighting\s*stance/ },
    { intent: 'dodge', label: 'Né tránh', re: /ne\s*tranh|ne\s*don|dodge|evade|sidestep/ },
    { intent: 'block', label: 'Đỡ đòn', re: /do\s*don|chan\s*don|block/ },
    { intent: 'parry', label: 'Gạt đòn', re: /gat\s*don|parry/ },
    { intent: 'approach', label: 'Tiếp cận đối thủ', re: /chay\s*den|chay\s*toi|tien\s*den|tien\s*toi|di\s*den|di\s*toi|lao\s*(den|toi|ve\s*phia)|chay\s*lai|tien\s*ve\s*phia|run\s*(to|toward|towards|at)|walk\s*to|approach/ },
    { intent: 'jump', label: 'Nhảy', re: /nhay|jump|leap/ },
    { intent: 'run', label: 'Chạy', re: /chay|run|sprint/ },
    { intent: 'walk', label: 'Đi bộ', re: /di\s*bo|walk/ },
    { intent: 'punch', label: 'Đấm', re: /dam|punch/ },
    { intent: 'kick', label: 'Đá', re: /\bda\b|kick/ },
    { intent: 'roll', label: 'Lộn nhào', re: /lon\s*nhao|nhao\s*lon|cuon\s*nguoi|roll|tumble/ },
    { intent: 'death', label: 'Ngã gục', re: /nga\s*xuong|chet|chet|death|die|collapse/ },
    { intent: 'hit', label: 'Trúng đòn', re: /trung\s*don|bi\s*danh|hit\s*reaction/ },
    { intent: 'victory', label: 'Chiến thắng', re: /chien\s*thang|victory|win\b/ },
    { intent: 'idle', label: 'Đứng chờ', re: /dung\s*cho|dung\s*tho|dung\s*yen|idle|wait|stand/ },
  ];
  function attackCount(segNorm) {
    let m = segNorm.match(/(\d+)\s*nhat/);
    if (m) return parseInt(m[1], 10);
    m = segNorm.match(/(\d+)\s*(slash|strike|hit|don|chem)/);
    if (m) return parseInt(m[1], 10);
    m = segNorm.match(/chem\s*(\d+)/);
    if (m) return parseInt(m[1], 10);
    return 1;
  }
  function parseIntent(segText) {
    const n = norm(segText);
    for (const r of INTENT_RULES) {
      if (r.re.test(n)) {
        const out = { intent: r.intent, label: r.label, matched: segText.trim() };
        if (r.intent === 'attack') out.count = Math.max(1, Math.min(10, attackCount(n)));
        return out;
      }
    }
    return { intent: 'unknown', label: 'Không nhận diện được', matched: segText.trim() };
  }
  /* Tách cảnh thành đoạn: dấu câu + liên từ chỉ trình tự. */
  function splitSegments(text) {
    return (text || '').split(/[.;\n]+|,\s*| rồi | sau đó | tiếp theo | tiếp đó | then | after that /i)
      .map(s => s.trim()).filter(s => s.length > 0);
  }
  function parseScene(text) {
    const segments = splitSegments(text);
    const parsed = segments.map((s, i) => {
      const p = parseIntent(s);
      return { index: i, segment: s, intent: p.intent, label: p.label, count: p.count || null };
    });
    return { ok: segments.length > 0, text: text || '', segments: parsed, via: 'procedural' };
  }

  /* ---------------- library index (đọc từ module thật, không hardcode clip) ---------------- */
  function buildLibraryIndex() {
    const lib = { clipset12: null, aigen: null, poselib: null, clips: {}, clipIds: [] };
    if (hasCLIPSET()) {
      lib.clipset12 = { count: CLIPSET12.CLIPS.length, rig: CLIPSET12.RIG ? { file: CLIPSET12.RIG.file, joints: CLIPSET12.RIG.joints, heightM: CLIPSET12.RIG.heightM } : null };
      CLIPSET12.CLIPS.forEach(d => {
        /* Quy ước frame của engine: CASCADEUR.buildClip (98:1635) làm n = round(durationS*fps)+1
           (frame đầu + frame cuối bao hàm) — đã đo thật: idle 2,0 s → 61f, attack01 1,2 s → 37f.
           Dùng đúng số này thì placement khớp số frame merge ở buildSequence. */
        lib.clips[d.id] = { clipId: d.id, label: d.label, vi: d.vi || null, kind: d.kind, loop: d.kind === 'loop',
          durationS: d.durationS, frames: Math.round(d.durationS * FPS_DEFAULT) + 1, fps: FPS_DEFAULT, source: 'clipset12' };
      });
    }
    if (hasAIGEN()) {
      let types = [];
      try { types = AIGEN.listTypes() || []; } catch (e) { types = []; }
      lib.aigen = { count: types.length, typeIds: types.map(t => t.id) };
      types.forEach(t => {
        /* AIGEN.generate dùng POSE.restAnim(sc, frames) → n = frames đúng số (không +1). */
        if (!lib.clips[t.id] && t.frames) {
          lib.clips[t.id] = { clipId: t.id, label: t.label, vi: null, kind: t.loop ? 'loop' : 'oneshot', loop: !!t.loop,
            durationS: +(t.frames / FPS_DEFAULT).toFixed(3), frames: t.frames, fps: FPS_DEFAULT, source: 'aigen', procedural: true };
        }
      });
    }
    if (hasPOSELIB()) {
      lib.poselib = { count: POSELIB.SEED_AUTOPOSES.length, poseIds: POSELIB.SEED_AUTOPOSES.map(p => p.id) };
    }
    lib.clipIds = Object.keys(lib.clips);
    return lib;
  }
  function clipRef(lib, clipId) {
    const c = lib.clips[clipId];
    return c ? { clipId: c.clipId, label: c.label, source: c.source, kind: c.kind, loop: c.loop, frames: c.frames, durationS: c.durationS, fps: c.fps } : null;
  }

  /* ---------------- (3) chọn animation cho 1 giai đoạn ---------------- */
  function selectClips(intent, segNorm, lib) {
    const pick = id => clipRef(lib, id);
    const aigenFallback = (typeId, label) => {
      const c = pick(typeId);
      return c ? { clips: [c], status: 'ok', note: 'Không có clip này trong Clipset12 — dùng AIGEN 113 procedural (key-pose → IK), ghi rõ procedural.' }
        : { clips: [], status: 'generator-chua-san-sang', note: GENERATOR_NOTE };
    };
    switch (intent) {
      case 'approach': {
        const c = pick('run') || pick('walk');
        if (c) return { clips: [c], status: 'ok', estimated: true, note: 'Thời lượng = 1 vòng clip ' + c.clipId + ' (' + c.durationS + ' s). User chưa cho khoảng cách nên chưa tính được số vòng chạy thật — mặc định 1 vòng, chỉnh được ở Timeline.' };
        return aigenFallback('run', 'Run');
      }
      case 'draw':
        return { clips: [], status: 'generator-chua-san-sang', note: GENERATOR_NOTE + ' Fallback: pose tĩnh tay cầm kiếm (seed-combat) trong lúc chờ generator.',
          fallbackPose: lib.poselib ? { poseId: 'seed-combat', source: 'poselib' } : null };
      case 'attack': {
        const n = Math.max(1, Math.min(10, (segNorm && segNorm.count) || 1));
        const segTxt = (segNorm && (segNorm.segment || segNorm.matched)) || '';
        const isVert = /doc|vertical|chem\s*doc|bo\s*xuong/i.test(segTxt);
        const isSpin = /xoay|spin|lien\s*hoan/i.test(segTxt);
        const seq = [];
        if (n === 1) seq.push(isVert ? 'attack02' : isSpin ? 'attack03' : 'attack01');
        else if (n === 2) seq.push('attack01', 'attack02');
        else { const base = ['attack01', 'attack02', 'attack03']; for (let i = 0; i < n; i++) seq.push(base[i % 3]); }
        const clips = seq.map(pick).filter(Boolean);
        if (clips.length === n) return { clips, status: 'ok', note: n + ' nhát chém = ' + clips.map(c => c.clipId).join(' + ') + ' (clip thật Clipset12, mỗi clip 1 nhát).' };
        if (clips.length > 0) return { clips, status: 'partial', note: 'Chỉ tìm được ' + clips.length + '/' + n + ' clip chém trong library — thiếu ' + (n - clips.length) + ' nhát (' + GENERATOR_NOTE + ')' };
        return aigenFallback('combo_attack', 'Combo Attack');
      }
      case 'retreat': {
        const a = pick('jump_start'), b = pick('jump_land');
        if (a && b) return { clips: [Object.assign({}, a, { role: 'takeoff' }), Object.assign({}, b, { role: 'landing' })], status: 'ok',
          direction: 'backward', note: 'Nhảy lùi = jump_start + jump_land (clip thật). Hướng lùi ghi ở phase.direction = backward — clip nhảy gốc không có bản lùi riêng, hướng áp lúc phát (root motion −Z) chứ không bịa clip mới.' };
        return aigenFallback('dodge', 'Dodge');
      }
      case 'guard': {
        const c = pick('idle');
        if (c) return { clips: [c], status: 'ok', note: 'Tư thế thủ = Idle loop (đứng thở, KHÔNG đứng tấn — theo quyết user 2026-12-02) + pose guard tay.' };
        return aigenFallback('idle', 'Idle');
      }
      case 'dodge': return aigenFallback('dodge', 'Dodge');
      case 'block': return aigenFallback('block', 'Block');
      case 'parry': return aigenFallback('parry', 'Parry');
      case 'jump': {
        const a = pick('jump_start'), m = pick('jump_loop'), b = pick('jump_land');
        if (a && m && b) return { clips: [a, m, b], status: 'ok', note: 'Nhảy đủ 3 pha: bật (jump_start) + trên không (jump_loop) + tiếp đất (jump_land).' };
        return aigenFallback('jump', 'Jump');
      }
      case 'run': { const c = pick('run'); return c ? { clips: [c], status: 'ok' } : aigenFallback('run', 'Run'); }
      case 'walk': { const c = pick('walk'); return c ? { clips: [c], status: 'ok' } : aigenFallback('walk', 'Walk'); }
      case 'punch': return aigenFallback('punch', 'Punch');
      case 'kick': return aigenFallback('kick', 'Kick');
      case 'roll': return aigenFallback('roll', 'Roll');
      case 'death': { const c = pick('death'); return c ? { clips: [c], status: 'ok' } : aigenFallback('death', 'Death'); }
      case 'hit': { const c = pick('hit'); return c ? { clips: [c], status: 'ok' } : aigenFallback('hit_reaction', 'Hit Reaction'); }
      case 'victory': return aigenFallback('victory', 'Victory');
      case 'idle': { const c = pick('idle'); return c ? { clips: [c], status: 'ok' } : aigenFallback('idle', 'Idle'); }
      default:
        return { clips: [], status: 'khong-nhan-dien-duoc', note: 'Không nhận diện được hành động trong đoạn này — Director giữ nguyên đoạn + ghi rõ, không tự bịa clip. Thử: idle, walk, run, jump, punch, kick, sword attack, dodge, block, guard.' };
    }
  }

  /* ---------------- (2) chia giai đoạn ---------------- */
  function splitPhases(parsed, lib) {
    return parsed.segments.map((s, i) => {
      const sel = selectClips(s.intent, s, lib);
      let durationFrames;
      if (s.intent === 'draw' && sel.clips.length === 0) durationFrames = DRAW_DEFAULT_FRAMES;
      else if (sel.clips.length) durationFrames = sel.clips.reduce((a, c) => a + c.frames, 0);
      else durationFrames = 0;
      return {
        index: i, kind: s.intent, label: s.label, sourceText: s.segment, count: s.count || null,
        clips: sel.clips, status: sel.status, note: sel.note || null,
        direction: sel.direction || null, fallbackPose: sel.fallbackPose || null,
        estimated: !!sel.estimated || (s.intent === 'draw' && sel.clips.length === 0),
        durationFrames, durationS: +(durationFrames / FPS_DEFAULT).toFixed(3), fps: FPS_DEFAULT,
      };
    });
  }

  /* ---------------- (4) pose đầu ---------------- */
  function openingPose(lib) {
    if (hasPOSELIB()) {
      try {
        const r = POSELIB.fromPreset ? POSELIB.fromPreset('idle_breath') : null;
        if (r && r.ok) return { ok: true, source: 'poselib', poseId: 'seed-stand', preset: 'idle_breath', pose: r.pose, note: 'Pose mở đầu = seed-stand (Đứng thở) từ Pose Library 153.' };
      } catch (e) { /* rơi xuống fallback dưới */ }
      return { ok: true, source: 'poselib', poseId: 'seed-stand', preset: 'idle_breath', pose: null, note: 'Pose mở đầu = seed-stand (POSELIB.SEED_AUTOPOSES) — chưa apply lên rig (cần sc).' };
    }
    if (hasCASCADEUR() && CASCADEUR.PRESETS && CASCADEUR.PRESETS.idle_breath)
      return { ok: true, source: 'cascadeur-preset', preset: 'idle_breath', pose: null, note: 'Pose mở đầu = CASCADEUR PRESETS idle_breath (98).' };
    return { ok: false, missing: ['không có POSELIB (153) hay CASCADEUR PRESETS (98) để lấy pose đầu'], note: 'Chưa có pose đầu — Director vẫn ghép sequence, pose đầu để trống.' };
  }

  /* ---------------- (5) keyframe chính + (11) placement ---------------- */
  function assembleSequence(phases, lib) {
    const placement = [];
    let cursor = 0;
    phases.forEach(ph => {
      ph.clips.forEach((c, ci) => {
        const overlapIn = placement.length === 0 ? 0 : (ci === 0 ? TRANSITION_FRAMES : INTRA_PHASE_FRAMES);
        const startFrame = cursor - overlapIn;
        const endFrame = startFrame + c.frames - 1;
        placement.push({ clipId: c.clipId, label: c.label, source: c.source, kind: c.kind, loop: c.loop,
          phaseIndex: ph.index, phaseKind: ph.kind, role: c.role || null,
          startFrame, endFrame, frames: c.frames, startS: +(startFrame / FPS_DEFAULT).toFixed(3), endS: +((endFrame + 1) / FPS_DEFAULT).toFixed(3),
          transitionInFrames: overlapIn, direction: ph.direction || null });
        cursor = endFrame + 1;
      });
      if (ph.clips.length === 0) {
        /* giai đoạn không clip (VD rút kiếm chờ generator): giữ 1 slot thời gian ước lượng để timeline không vỡ */
        placement.push({ clipId: null, label: ph.label + ' (chờ generator)', source: 'generator', kind: 'placeholder',
          phaseIndex: ph.index, phaseKind: ph.kind, role: null,
          startFrame: cursor, endFrame: cursor + ph.durationFrames - 1, frames: ph.durationFrames,
          startS: +(cursor / FPS_DEFAULT).toFixed(3), endS: +((cursor + ph.durationFrames) / FPS_DEFAULT).toFixed(3),
          transitionInFrames: 0, direction: null, generatorStatus: 'chua-san-sang', estimated: true });
        cursor += ph.durationFrames;
      }
    });
    const totalFrames = placement.length ? placement[placement.length - 1].endFrame + 1 : 0;
    const layers = {
      base: placement.filter(p => ['approach', 'run', 'walk', 'jump', 'retreat'].includes(p.phaseKind)).map(p => p.clipId).filter(Boolean),
      upper: placement.filter(p => ['attack', 'draw', 'guard', 'block', 'parry', 'punch', 'kick'].includes(p.phaseKind)).map(p => p.clipId).filter(Boolean),
      note: 'Motion layer (kế hoạch): base = locomotion, upper = combat. Layering thật bằng ANIMEDIT2.bakeLayers khi có anim — Director chỉ ghi lớp, không tự bake.',
    };
    return { placement, totalFrames, totalS: +(totalFrames / FPS_DEFAULT).toFixed(3), fps: FPS_DEFAULT, layers };
  }
  function keyframesFor(placement, openPose) {
    const keys = [];
    if (openPose && openPose.ok) keys.push({ frame: 0, kind: 'opening', poseRef: openPose.poseId || openPose.preset, source: openPose.source });
    placement.forEach(p => {
      if (!p.clipId) { keys.push({ frame: p.startFrame, kind: 'phase-start', phaseKind: p.phaseKind, note: 'placeholder — chờ generator' }); return; }
      keys.push({ frame: p.startFrame, kind: 'clip-start', clipId: p.clipId, phaseIndex: p.phaseIndex });
      keys.push({ frame: p.endFrame, kind: 'clip-end', clipId: p.clipId, phaseIndex: p.phaseIndex });
    });
    keys.sort((a, b) => a.frame - b.frame);
    return keys;
  }

  /* ---------------- (6) inbetweening + (7) transition ---------------- */
  function inbetweenPlan(placement) {
    const plan = [];
    for (let i = 1; i < placement.length; i++) {
      const a = placement[i - 1], b = placement[i];
      plan.push({ from: a.clipId, to: b.clipId, fromPhase: a.phaseKind, toPhase: b.phaseKind,
        overlapFrames: b.transitionInFrames, startFrame: b.startFrame,
        method: hasTIMELINE() ? 'TIMELINE.crossfadeClips (thật, smoothstep)' : 'planned-crossfade (chưa bake — cần TIMELINE 103)',
        baked: false, note: 'Inbetween = crossfade trong vùng chồng ' + b.transitionInFrames + 'f; không tự sinh keyframe giả.' });
    }
    return plan;
  }
  function transitionPlan(placement) {
    return inbetweenPlan(placement).map(t => ({
      from: t.from, to: t.to, type: 'crossfade', overlapFrames: t.overlapFrames,
      blend: 'smoothstep', qualityScore: null, qualityStatus: 'chua-do',
      note: 'Quality score cần 2 anim thật để so pose ở biên (POSELIB.comparePoses) — chưa đo ở cấp kế hoạch.',
    }));
  }

  /* ---------------- (10) camera preview (dữ liệu shot) ---------------- */
  const CAMERA_SHOTS = {
    approach: { shot: 'tracking-wide', distanceM: 4.5, heightM: 1.6, sideM: 1.5, fov: 50 },
    draw: { shot: 'medium', distanceM: 2.5, heightM: 1.5, sideM: 0.8, fov: 50 },
    attack: { shot: 'medium-close', distanceM: 2.0, heightM: 1.4, sideM: 0.6, fov: 50 },
    retreat: { shot: 'wide', distanceM: 4.0, heightM: 1.6, sideM: -1.5, fov: 50 },
    guard: { shot: 'medium', distanceM: 2.5, heightM: 1.5, sideM: -0.8, fov: 50 },
    jump: { shot: 'medium-wide', distanceM: 3.5, heightM: 1.8, sideM: 1.0, fov: 50 },
    default: { shot: 'medium', distanceM: 3.0, heightM: 1.5, sideM: 0.8, fov: 50 },
  };
  function cameraPlan(phases, placement) {
    const shots = phases.map(ph => {
      const s = CAMERA_SHOTS[ph.kind] || CAMERA_SHOTS.default;
      const pl = placement.filter(p => p.phaseIndex === ph.index);
      const f0 = pl.length ? pl[0].startFrame : 0, f1 = pl.length ? pl[pl.length - 1].endFrame : 0;
      return { phaseIndex: ph.index, phaseKind: ph.kind, shot: s.shot, fov: s.fov,
        pos: [+s.sideM.toFixed(2), s.heightM, -s.distanceM], lookAt: [0, 1.0, 0],
        startFrame: f0, endFrame: f1,
        note: 'Vị trí tương đối so với nhân vật tại gốc, hướng +Z (về phía đối thủ). Preview thật cần trình duyệt + VIEW/QAVIDEO (131) — Node chỉ xuất dữ liệu shot.' +
          (ph.kind === 'attack' ? ' Chưa có camera shake thật — không giả vờ rung máy.' : '') };
    });
    return { shots, previewAvailable: hasQAVIDEO(), note: hasQAVIDEO() ? 'QAVIDEO (131) có — UI có thể quay preview WebM/PNG sequence.' : 'QAVIDEO (131) chưa nạp — chỉ xuất kế hoạch camera, chưa quay được preview.' };
  }

  /* ---------------- (8)+(9) kiểm vật lý / tiếp xúc (cần anim thật) ---------------- */
  function validateSequence(sc, plan, animsById) {
    const out = { physics: [], contact: [], loop: [], status: 'chua-do', note: '' };
    if (!sc || !animsById) {
      out.note = 'Chưa có anim thật (clip đã bake) — Director chỉ kiểm ở cấp kế hoạch. Nạp clip (CLIPSET12.buildAll) rồi gọi validateSequence(sc, plan, animsById) để đo.';
      return out;
    }
    const getAnim = id => (animsById instanceof Map ? animsById.get(id) : animsById[id]) || null;
    const clips = plan.sequence.placement.filter(p => p.clipId);
    out.status = 'measured';
    clips.forEach(p => {
      const anim = getAnim(p.clipId);
      if (!anim) { out.physics.push({ clipId: p.clipId, status: 'thieu-anim' }); out.contact.push({ clipId: p.clipId, status: 'thieu-anim' }); return; }
      /* vật lý: cân bằng ZMP (QAREPAIR 129 → RIGIFY.balanceFromPose, 80_rigify.js:771).
         Trong harness Node này 80_rigify.js KHÔNG được nạp nên measureBalance
         trả missing; fallback sang CASCADEUR.analyzeClip (98) đo thật qua
         balanceOf/comOf/supportPolygon từng frame. Trong trình duyệt (CaRong.html
         nạp 80_rigify.js ở dòng 709) measureBalance chạy trực tiếp. Ghi rõ nguồn đo. */
      if (hasQAREPAIR()) {
        try {
          const bal = QAREPAIR.measureBalance(sc, anim);
          let balance = null;
          if (bal.ok) balance = { minZmpMm: bal.minZmpMm, worstFrame: bal.worstFrame, via: 'QAREPAIR.measureBalance (ZMP margin)' };
          else if (hasCASCADEUR() && typeof CASCADEUR.analyzeClip === 'function') {
            const a = CASCADEUR.analyzeClip(sc, anim);
            if (a && a.ok) balance = { balanceFailFrames: a.summary.balanceFailFrames, contactFrames: a.summary.contactFrames,
              maxSinkMm: a.summary.maxSinkMm, maxSlideMm: a.summary.maxSlideMm, popMaxDeg: a.summary.popMaxDeg,
              via: 'CASCADEUR.analyzeClip (fallback — RIGIFY chưa nạp trong sandbox Node này; có trong trình duyệt qua 80_rigify.js)' };
          }
          if (!balance) balance = { status: 'chua-do', missing: (bal.missing || []).concat(['CASCADEUR.analyzeClip cũng không chạy được']) };
          const pen = QAREPAIR.measurePenetration(sc, anim);
          out.physics.push({ clipId: p.clipId, balance,
            penetration: pen.ok ? { maxMm: pen.maxMm, badFrames: pen.badFrames } : { status: 'loi', missing: pen.missing }, via: 'QAREPAIR.measurePenetration' });
        } catch (e) { out.physics.push({ clipId: p.clipId, status: 'loi', error: e.message }); }
        try {
          const sl = QAREPAIR.measureSlide(sc, anim);
          const pen = QAREPAIR.measurePenetration(sc, anim);
          out.contact.push({ clipId: p.clipId, slide: sl.ok ? { maxMm: sl.maxMm } : { status: 'loi', missing: sl.missing },
            penetration: pen.ok ? { maxMm: pen.maxMm, badFrames: pen.badFrames } : { status: 'loi', missing: pen.missing }, via: 'QAREPAIR.measureSlide + measurePenetration' });
        } catch (e) { out.contact.push({ clipId: p.clipId, status: 'loi', error: e.message }); }
        try {
          const lp = QAREPAIR.measureLoop(sc, anim);
          out.loop.push({ clipId: p.clipId, loop: lp.ok ? { worstDeg: lp.worstDeg, hipsMm: lp.hipsMm } : { status: 'loi', missing: lp.missing } });
        } catch (e) { out.loop.push({ clipId: p.clipId, status: 'loi', error: e.message }); }
      } else if (hasCASCADEUR() && typeof CASCADEUR.analyzeClip === 'function') {
        try { const a = CASCADEUR.analyzeClip(sc, anim); out.physics.push({ clipId: p.clipId, analyzeClip: a }); out.contact.push({ clipId: p.clipId, status: 'chua-do', note: 'QAREPAIR (129) chưa nạp — cần measureSlide/Penetration.' }); }
        catch (e) { out.physics.push({ clipId: p.clipId, status: 'loi', error: e.message }); }
      } else {
        out.physics.push({ clipId: p.clipId, status: 'chua-do', note: 'Thiếu QAREPAIR (129) + CASCADEUR.analyzeClip (98).' });
        out.contact.push({ clipId: p.clipId, status: 'chua-do', note: 'Thiếu QAREPAIR (129).' });
      }
    });
    return out;
  }

  /* ---------------- (11)+(12) ghép + xuất ---------------- */
  function planScene(text, opts = {}) {
    const lib = buildLibraryIndex();
    const parsed = parseScene(text);
    const phases = splitPhases(parsed, lib);
    const openPose = openingPose(lib);
    const sequence = assembleSequence(phases, lib);
    const keyframes = keyframesFor(sequence.placement, openPose);
    const inbetween = inbetweenPlan(sequence.placement);
    const transitions = transitionPlan(sequence.placement);
    const camera = cameraPlan(phases, sequence.placement);
    const plan = {
      format: 'director-plan-v1', version: VERSION, via: 'procedural', aiModel: AI_MODEL_STATUS,
      scene: text || '', fps: FPS_DEFAULT,
      library: { clipset12: lib.clipset12 ? lib.clipset12.count + ' clip' : 'chua-nap', aigen: lib.aigen ? lib.aigen.count + ' loại' : 'chua-nap', poselib: lib.poselib ? lib.poselib.count + ' pose' : 'chua-nap' },
      phases, openingPose: openPose, keyframes, inbetween, transitions, camera, sequence,
      validation: { status: 'chua-do', note: 'Chưa có anim thật — gọi validateSequence(sc, plan, animsById) sau khi build clip.' },
      generator: { status: 'chua-san-sang', note: GENERATOR_NOTE },
      steps: ['(1) phan-tich-kich-ban', '(2) chia-giai-doan', '(3) chon-animation', '(4) pose-dau', '(5) keyframe-chinh', '(6) inbetweening', '(7) transition', '(8) kiem-tra-vat-ly', '(9) kiem-tra-tiep-xuc', '(10) camera-preview', '(11) ghep-sequence', '(12) xuat-sequence'],
    };
    return plan;
  }
  /* Lấp 1 slot placeholder (giai đoạn chưa có clip thật) bằng hold-frame:
     đóng băng pose cuối của clip trước trong đúng số frame của slot — kỹ thuật
     biên tập chuẩn, ghi rõ trong kết quả (không tự sinh keyframe giả). */
  function extendHold(sc, anim, holdFrames) {
    const out = { name: anim.name, fps: anim.fps, n: anim.n + holdFrames, tracks: new Map() };
    for (let k = 0; k < out.n; k++) {
      const src = Math.min(k, anim.n - 1);
      POSE.writeFrame(out, k, POSE.sample(sc, anim, src), sc.joints);
    }
    return out;
  }
  /* Ghép các anim thật thành 1 anim sequence duy nhất (TIMELINE.crossfadeClips).
     Slot placeholder được lấp bằng hold-frame để tổng frame khớp placement. */
  function buildSequence(sc, plan, animsById) {
    if (!sc) return { ok: false, missing: ['thiếu sc (scene nhân vật)'] };
    if (!hasTIMELINE()) return { ok: false, missing: ['thiếu TIMELINE (103) — chưa crossfade được'] };
    if (typeof POSE === 'undefined' || typeof POSE.sample !== 'function' || typeof POSE.writeFrame !== 'function')
      return { ok: false, missing: ['thiếu POSE.sample/writeFrame (10_pose.js) — chưa lấp được slot placeholder'] };
    const getAnim = id => (animsById instanceof Map ? animsById.get(id) : animsById[id]) || null;
    const placed = plan.sequence.placement;
    const realPlaced = placed.filter(p => p.clipId);
    if (!realPlaced.length) return { ok: false, missing: ['sequence không có clip thật nào để ghép (toàn placeholder chờ generator)'] };
    const missing = realPlaced.filter(p => !getAnim(p.clipId)).map(p => p.clipId);
    if (missing.length) return { ok: false, missing: ['thiếu anim thật cho clip: ' + missing.join(', ') + ' — chạy CLIPSET12.buildAll(sc) trước'] };
    try {
      let merged = null;
      const holds = [];
      let leadingPlaceholderFrames = 0;
      for (let i = 0; i < placed.length; i++) {
        const p = placed[i];
        if (!p.clipId) {
          if (!merged) { leadingPlaceholderFrames += p.frames; continue; }
          merged = extendHold(sc, merged, p.frames);
          holds.push({ phaseKind: p.phaseKind, frames: p.frames, method: 'hold-last-frame', note: 'Slot chờ generator — đóng băng pose cuối clip trước, không sinh keyframe giả.' });
          continue;
        }
        const anim = getAnim(p.clipId);
        if (!merged) {
          merged = { name: anim.name, fps: anim.fps, n: anim.n, tracks: new Map(anim.tracks), meta: anim.meta ? JSON.parse(JSON.stringify(anim.meta)) : undefined };
        } else {
          merged = TIMELINE.crossfadeClips(sc, merged, anim, p.transitionInFrames, 'DirectorSeq_' + p.clipId);
        }
      }
      merged.name = 'Director_Sequence';
      const expectFrames = plan.sequence.totalFrames;
      const note = [];
      if (leadingPlaceholderFrames > 0) note.push('Bỏ ' + leadingPlaceholderFrames + 'f placeholder đầu sequence (chưa có clip trước đó để hold) — sequence ngắn hơn kế hoạch đúng số này.');
      if (merged.n !== expectFrames) note.push('Số frame merge (' + merged.n + ') lệch tổng placement (' + expectFrames + ') — kiểm lại overlap (crossfadeClips kẹp overlap ≤ n−1).');
      return { ok: true, anim: merged, frames: merged.n, expectedFrames: expectFrames, framesMatch: merged.n === expectFrames,
        holds, placement: plan.sequence.placement, via: 'TIMELINE.crossfadeClips (thật) + hold-last-frame cho slot chờ generator',
        note: note.join(' ') };
    } catch (e) { return { ok: false, missing: ['buildSequence lỗi: ' + e.message] }; }
  }
  function exportSequence(plan, opts = {}) {
    const data = JSON.parse(JSON.stringify(plan));
    data.exportedAt = new Date().toISOString();
    data.format = 'director-sequence-v1';
    if (opts.validation) data.validation = opts.validation;
    if (opts.baked) data.baked = { frames: opts.baked.frames, expectedFrames: opts.baked.expectedFrames, framesMatch: opts.baked.framesMatch };
    return { ok: true, json: JSON.stringify(data, null, 2), bytes: JSON.stringify(data).length, format: 'director-sequence-v1', via: 'procedural', aiModel: AI_MODEL_STATUS };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck() {
    const checks = [];
    const row = (name, ok, detail) => checks.push({ name, st: ok ? 'PASS' : 'FAIL', detail: detail || '' });
    const lib = buildLibraryIndex();
    row('Library: Clipset12 đủ 12 clip thật', !!lib.clipset12 && lib.clipset12.count === 12, lib.clipset12 ? lib.clipset12.count + ' clip' : 'chưa nạp CLIPSET12');
    row('Library: AIGEN 113 có bảng loại', !!lib.aigen && lib.aigen.count >= 20, lib.aigen ? lib.aigen.count + ' loại' : 'chưa nạp AIGEN');
    row('Library: PoseLib có seed pose', !!lib.poselib && lib.poselib.count >= 5, lib.poselib ? lib.poselib.count + ' pose' : 'chưa nạp POSELIB');
    const plan = planScene(SAMPLE_SCENE);
    row('Cảnh mẫu: đủ 5 giai đoạn', plan.phases.length === 5, plan.phases.map(p => p.kind).join(' → '));
    row('Cảnh mẫu: đúng thứ tự approach/draw/attack/retreat/guard',
      plan.phases.map(p => p.kind).join(',') === 'approach,draw,attack,retreat,guard', plan.phases.map(p => p.kind).join(','));
    const atk = plan.phases[2];
    row('Attack: 3 nhát = attack01+attack02+attack03 (clip thật)',
      atk.clips.length === 3 && atk.clips.map(c => c.clipId).join(',') === 'attack01,attack02,attack03' && atk.clips.every(c => c.source === 'clipset12'),
      atk.clips.map(c => c.clipId + '(' + c.source + ')').join(' + '));
    const drw = plan.phases[1];
    row('Draw: KHÔNG bịa clip — ghi rõ generator chưa sẵn sàng',
      drw.clips.length === 0 && drw.status === 'generator-chua-san-sang', 'status=' + drw.status + ', clips=' + drw.clips.length);
    row('Timing: totalFrames = tổng phase − overlap',
      plan.sequence.totalFrames === plan.phases.reduce((a, p) => a + p.durationFrames, 0) - plan.transitions.reduce((a, t) => a + t.overlapFrames, 0),
      'total=' + plan.sequence.totalFrames + 'f, phases=' + plan.phases.map(p => p.durationFrames).join('+') + ', overlap=' + plan.transitions.map(t => t.overlapFrames).join('+'));
    let contiguous = true;
    for (let i = 1; i < plan.sequence.placement.length; i++) {
      if (plan.sequence.placement[i].startFrame !== plan.sequence.placement[i - 1].endFrame + 1 - plan.sequence.placement[i].transitionInFrames) { contiguous = false; break; }
    }
    row('Placement: các clip nối liên tục (không hở/không chồng sai)', contiguous, plan.sequence.placement.map(p => (p.clipId || 'placeholder') + '[' + p.startFrame + '–' + p.endFrame + ']').join(' '));
    row('Keyframe: có keyframe mở đầu frame 0', plan.keyframes.length > 0 && plan.keyframes[0].frame === 0 && plan.keyframes[0].kind === 'opening', plan.keyframes.length + ' keyframe');
    row('Camera: đủ shot cho 5 giai đoạn', plan.camera.shots.length === 5, plan.camera.shots.map(s => s.shot).join(', '));
    const ex = exportSequence(plan);
    row('Export: JSON ghi rõ procedural + NOT CONNECTED', ex.ok && ex.json.indexOf('"via": "procedural"') >= 0 && ex.json.indexOf('NOT CONNECTED') >= 0, ex.bytes + ' byte');
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, checks };
  }

  const api = { VERSION, FPS_DEFAULT, PROCEDURAL_NOTE, AI_MODEL_STATUS, SAMPLE_SCENE,
    GENERATOR_NOTE, TRANSITION_FRAMES, INTRA_PHASE_FRAMES,
    norm, parseScene, splitSegments, parseIntent, buildLibraryIndex,
    selectClips, splitPhases, openingPose, assembleSequence, keyframesFor,
    inbetweenPlan, transitionPlan, cameraPlan, planScene,
    validateSequence, buildSequence, exportSequence, selfCheck,
    HOOK_SPEC: 'DIRECTOR.planScene(text) → plan 12 bước (dữ liệu thật, không DOM). DIRECTOR.buildSequence(sc, plan, animsById) → 1 anim merge bằng TIMELINE.crossfadeClips. DIRECTOR.validateSequence(sc, plan, animsById) → đo vật lý/tiếp xúc thật (cần anim đã bake). DIRECTOR.exportSequence(plan) → JSON director-sequence-v1.',
    PANEL_SPEC: 'UI 288_ui_director.js tự mount panel #directorBox vào #aiMount trong pane #p-ai. Global: window.BVHAPP.DIRECTOR. Tích hợp: thêm 2 entry vào NEW_MODULES trong build-carong.py (sau entry 160) — { file: "src/287_director.js", key: "DIRECTOR", label: "Animation Director — scene → sequence (Master §17)" } và { file: "src/288_ui_director.js", key: null, label: "UI Animation Director (tab AI)" } — rồi chạy python3 build-carong.py.' };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.DIRECTOR = api;
  return api;
})();
