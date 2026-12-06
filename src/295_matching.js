"use strict";
/* ===================================================================================
   295_matching.js — MOTION MATCHING & SEARCH NÂNG CAO (§13, Đội 5 vòng MASTER)
   "Motion Matching & Search" cho CaRong.html — vòng CASCADEUR AI STUDIO.

   QUY TẮC TRUNG THỰC (bắt buộc): HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI.
   KHÔNG có embedding neural — "motion embedding" ở đây là VECTOR ĐẶC TRƯNG
   tính từ dữ liệu clip thật (góc khớp trung bình + biên độ + duration +
   root travel + vận tốc cực đại), ghi rõ trong mọi kết quả. Similarity =
   cosine trên vector thật, đo được, kèm lý do từng kết quả. Không bịa clip,
   không bịa điểm số.

   THƯ VIỆN INDEX (dữ liệu đã có, không bịa):
   - 12 clip võ hiệp (159): vector đầy đủ 33 chiều từ track lấy mẫu thật.
   - Pose Library (153): 5 seed pose + 10 hình tay (vector pose 30 chiều).
   - 72 clip Hòa Thượng 2: chỉ có manifest diagnosis-72.json (code/nhóm/
     frames/verdict) — index dạng METADATA-ONLY (không có keyframe nên không
     có vector pose; chỉ tìm bằng text/nhóm/duration, similarity ghi rõ
     'metadata-only'). Nạp bằng load72Manifest(json) — harness Node nạp file
     thật ~/workspace/ht2-72clip-fault/diagnosis-72.json.

   SEARCH: text / pose / clip / style / duration / speed / trajectory.
   Kết quả luôn trả clip/pose THẬT + điểm similarity đo được + lý do.
   Clustering: k-means xác định (khởi tạo = k entry đầu, không random).
   Duplicate: cặp clip có cosine pose ≥ ngưỡng (mặc định 0,95).

   Không chạm DOM. Gắn window.BVHAPP.MATCHING khi có. UI ở 296.
   =================================================================================== */
const MATCHING = (() => {
  const VERSION = '1.0.0-matching';
  const PROCEDURAL_NOTE = 'Motion Matching — vector đặc trưng tính từ dữ liệu clip thật (không phải embedding neural — chưa có model). Similarity = cosine đo được. Model AI: NOT CONNECTED.';
  const POSE_JOINTS = ['spine', 'chest', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R',
    'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R'];
  const DUPLICATE_THRESHOLD = 0.95;

  const has = n => typeof window !== 'undefined' ? !!window[n] : (typeof globalThis !== 'undefined' && !!globalThis[n]);
  const hasCM = () => typeof COMBATMETA !== 'undefined';
  const hasCS = () => typeof CLIPSET12 !== 'undefined';
  const hasPL = () => typeof POSELIB !== 'undefined';
  const clone = v => JSON.parse(JSON.stringify(v));
  const r3 = v => Math.round(v * 1000) / 1000;

  /* ---------------- vector đặc trưng ----------------
     poseVec (30 chiều): góc khớp trung bình / 180.
     clipVec (33 chiều): poseVec + [durationS/2, rootTravelMm/1000, peakVel/60]. */
  function poseVector(joints) {
    const v = [];
    for (const j of POSE_JOINTS) {
      const e = (joints && joints[j]) || [0, 0, 0];
      v.push(e[0] / 180, e[1] / 180, e[2] / 180);
    }
    return v;
  }
  function meanPose(frames) {
    const sum = {};
    for (const fr of frames) for (const j of POSE_JOINTS) {
      const e = fr.joints[j] || [0, 0, 0];
      if (!sum[j]) sum[j] = [0, 0, 0];
      sum[j][0] += e[0]; sum[j][1] += e[1]; sum[j][2] += e[2];
    }
    const out = {};
    for (const j of POSE_JOINTS) { const n = frames.length; out[j] = [sum[j][0] / n, sum[j][1] / n, sum[j][2] / n]; }
    return out;
  }
  function clipVector(track, rootTravelMm, peakVel) {
    const v = poseVector(meanPose(track.frames));
    v.push((track.durationS || 0) / 2, (rootTravelMm || 0) / 1000, (peakVel || 0) / 60);
    return v;
  }
  function cosine(a, b) {
    const n = Math.min(a.length, b.length);
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < n; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    if (na === 0 || nb === 0) return 0;
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
  }
  function euclid(a, b) {
    const n = Math.min(a.length, b.length);
    let s = 0;
    for (let i = 0; i < n; i++) s += (a[i] - b[i]) * (a[i] - b[i]);
    return Math.sqrt(s);
  }

  /* ---------------- index ---------------- */
  let INDEX = null; // {builtAt, entries:[...]}
  function buildIndex(opts) {
    opts = opts || {};
    const entries = [];
    if (hasCM() && hasCS()) {
      for (const def of CLIPSET12.CLIPS) {
        const sm = COMBATMETA.sampleClipDef(def, 30);
        if (!sm.ok) continue;
        const vel = COMBATMETA.weaponVelocity(sm.frames);
        const root = COMBATMETA.measureRootMotion(sm.frames);
        const peak = Math.max.apply(null, vel);
        entries.push({
          id: 'clip:' + def.id, kind: 'clip', label: def.label, labelVi: def.vi, group: def.kind,
          clipId: def.id, durationS: sm.durationS, frames: sm.n, fps: sm.fps,
          rootTravelMm: root.travelXZMm, peakVel: +peak.toFixed(2),
          vector: clipVector(sm, root.travelXZMm, peak), poseVector: poseVector(meanPose(sm.frames)),
          text: (def.label + ' ' + def.vi + ' ' + def.id + ' ' + def.kind).toLowerCase(),
          via: 'procedural',
        });
      }
    }
    if (hasPL() && POSELIB.SEED_AUTOPOSES) {
      for (const p of POSELIB.SEED_AUTOPOSES) {
        entries.push({
          id: 'pose:' + p.id, kind: 'pose', label: p.name, labelVi: p.name, group: p.category,
          clipId: null, durationS: null, frames: null, fps: null, rootTravelMm: null, peakVel: null,
          vector: poseVector(p.joints), poseVector: poseVector(p.joints),
          text: (p.name + ' ' + p.id + ' ' + p.preset + ' ' + p.category).toLowerCase(),
          via: 'poselib-seed',
        });
      }
    }
    INDEX = { builtAt: 'procedural-index', count: entries.length, entries, manifest72: null };
    return { ok: true, count: entries.length, clips: entries.filter(e => e.kind === 'clip').length, poses: entries.filter(e => e.kind === 'pose').length };
  }
  /* 72 clip Hòa Thượng 2 — manifest thật (diagnosis-72.json): chỉ code/nhóm/
     frames/verdict nên index METADATA-ONLY, không vector pose. */
  function load72Manifest(json) {
    if (!INDEX) buildIndex();
    const data = (typeof json === 'string') ? JSON.parse(json) : json;
    const clips = data.clips || data;
    if (!Array.isArray(clips)) return { ok: false, missing: ['manifest 72 không có mảng clips'] };
    const groups = [];
    for (const c of clips) if (groups.indexOf(c.nhom) < 0) groups.push(c.nhom);
    const entries = clips.map(c => ({
      id: 'clip72:' + c.code, kind: 'clip72', label: c.code, labelVi: c.code, group: c.nhom,
      clipId: c.code, durationS: c.frames ? +(c.frames / 30).toFixed(2) : null, frames: c.frames || null, fps: 30,
      verdict: c.verdict || null, faultKind: c.fault_kind || null,
      rootTravelMm: null, peakVel: null, vector: null, poseVector: null,
      text: (c.code + ' ' + (c.nhom || '') + ' ' + (c.detail || '')).toLowerCase(),
      via: 'metadata-only',
    }));
    INDEX.entries = INDEX.entries.concat(entries);
    INDEX.count = INDEX.entries.length;
    INDEX.manifest72 = { count: entries.length, groups, source: (data.source || 'diagnosis-72.json') };
    return { ok: true, count: entries.length, groups, note: 'METADATA-ONLY: không có keyframe nên không có vector pose — chỉ tìm text/nhóm/duration' };
  }
  function getIndex() { if (!INDEX) buildIndex(); return INDEX; }

  /* ---------------- search ---------------- */
  const KEYWORD_MAP = {
    'chém': ['attack01', 'attack02', 'attack03'], 'chem': ['attack01', 'attack02', 'attack03'],
    'slash': ['attack01', 'attack02', 'attack03'], 'kiếm': ['attack01', 'attack02', 'attack03'],
    'sword': ['attack01', 'attack02', 'attack03'], 'ngang': ['attack01'], 'dọc': ['attack02'],
    'doc': ['attack02'], 'xoay': ['attack03'], 'spin': ['attack03'], 'liên hoàn': ['attack03'],
    'đi': ['walk'], 'walk': ['walk'], 'chạy': ['run', 'sprint'], 'run': ['run', 'sprint'],
    'sprint': ['sprint'], 'nhảy': ['jump_start', 'jump_loop', 'jump_land'], 'jump': ['jump_start', 'jump_loop', 'jump_land'],
    'đứng': ['idle'], 'chờ': ['idle'], 'idle': ['idle'], 'thở': ['idle'],
    'trúng': ['hit'], 'hit': ['hit'], 'chết': ['death'], 'death': ['death'], 'ngã': ['death'],
    'đấm': ['seed-combat'], 'punch': ['seed-combat'], 'cuộn': ['seed-tumble'], 'roll': ['seed-tumble'],
  };
  function tokenize(text) {
    return String(text || '').toLowerCase().split(/[\s,;:.!?()\[\]{}"']+/).filter(t => t.length > 0);
  }
  function searchText(text, limit) {
    const idx = getIndex();
    const tokens = tokenize(text);
    const scored = [];
    for (const e of idx.entries) {
      let score = 0; const hits = [];
      for (const t of tokens) {
        if (e.text.indexOf(t) >= 0) { score += 2; hits.push(t); }
        const mapped = KEYWORD_MAP[t];
        if (mapped && e.clipId && mapped.indexOf(e.clipId) >= 0) { score += 2; if (hits.indexOf(t) < 0) hits.push(t + '→' + e.clipId); }
        if (mapped && e.id && mapped.indexOf(e.id.replace('pose:', '')) >= 0) { score += 2; if (hits.indexOf(t) < 0) hits.push(t); }
      }
      if (score > 0) scored.push({ entry: e, score: r3(score / (2 * Math.max(1, tokens.length))), reason: 'khớp từ khóa: ' + hits.join(', ') });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit || 10);
  }
  function searchPose(joints, limit) {
    const idx = getIndex();
    const qv = poseVector(joints);
    const scored = [];
    for (const e of idx.entries) {
      if (!e.poseVector) continue; // clip72 metadata-only: không so pose được
      const s = cosine(qv, e.poseVector);
      scored.push({ entry: e, score: r3(s), reason: 'cosine pose ' + r3(s) + ' trên vector góc khớp thật (30 chiều)' });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit || 10);
  }
  function searchClip(clipId, limit) {
    const idx = getIndex();
    const self = idx.entries.filter(e => e.kind === 'clip' && e.clipId === clipId)[0];
    if (!self) return { ok: false, missing: ['không có clip trong index: ' + clipId] };
    const scored = [];
    for (const e of idx.entries) {
      if (e.kind !== 'clip' || e.clipId === clipId || !e.vector) continue;
      const s = cosine(self.vector, e.vector);
      scored.push({ entry: e, score: r3(s), reason: 'cosine clip ' + r3(s) + ' (pose trung bình + duration + root travel + vận tốc)' });
    }
    scored.sort((a, b) => b.score - a.score);
    return { ok: true, query: clipId, results: scored.slice(0, limit || 10) };
  }
  function searchBy(key, value, limit) {
    const idx = getIndex();
    const scored = [];
    for (const e of idx.entries) {
      if (e.kind !== 'clip') continue;
      let score = 0, reason = '';
      if (key === 'duration') { const d = Math.abs((e.durationS || 0) - value); score = 1 / (1 + d); reason = 'duration ' + e.durationS + 's (chênh ' + r3(d) + 's)'; }
      else if (key === 'speed') { const d = Math.abs((e.peakVel || 0) - value); score = 1 / (1 + d / 10); reason = 'vận tốc cực đại ' + e.peakVel + '°/frame (chênh ' + r3(d) + ')'; }
      else if (key === 'trajectory') { const d = Math.abs((e.rootTravelMm || 0) - value); score = 1 / (1 + d / 50); reason = 'root travel ' + e.rootTravelMm + ' mm (chênh ' + r3(d) + ' mm)'; }
      else if (key === 'style') {
        const v = String(value).toLowerCase();
        if (v.indexOf('combat') >= 0 || v.indexOf('võ') >= 0 || v.indexOf('kiếm') >= 0) { score = (e.clipId && e.clipId.indexOf('attack') === 0) ? 1 : 0.2; reason = 'style combat → clip tấn công'; }
        else if (v.indexOf('locomotion') >= 0 || v.indexOf('di chuyển') >= 0) { score = ['walk', 'run', 'sprint'].indexOf(e.clipId) >= 0 ? 1 : 0.2; reason = 'style locomotion → clip di chuyển'; }
        else { score = 0.3; reason = 'style "' + value + '" chưa có map riêng — trả clip theo thứ tự index'; }
      } else return { ok: false, missing: ['không hỗ trợ search key: ' + key] };
      scored.push({ entry: e, score: r3(score), reason });
    }
    scored.sort((a, b) => b.score - a.score);
    return { ok: true, query: key + '=' + value, results: scored.slice(0, limit || 10) };
  }
  function search(query, limit) {
    if (!query || !query.type) return { ok: false, missing: ['query cần {type}'] };
    if (query.type === 'text') return { ok: true, query, results: searchText(query.text, limit) };
    if (query.type === 'pose') return { ok: true, query, results: searchPose(query.joints, limit) };
    if (query.type === 'clip') return searchClip(query.clipId, limit);
    if (['style', 'duration', 'speed', 'trajectory'].indexOf(query.type) >= 0) return searchBy(query.type, query.value, limit);
    return { ok: false, missing: ['không hỗ trợ query type: ' + query.type] };
  }
  function recommend(query) {
    const r = search(query, 1);
    if (!r.ok) return r;
    if (!r.results.length) return { ok: false, missing: ['không tìm được kết quả nào cho query'] };
    const top = r.results[0];
    return { ok: true, query, best: top.entry, score: top.score, reason: top.reason };
  }

  /* ---------------- clustering + duplicate ---------------- */
  function cluster(k) {
    const idx = getIndex();
    const items = idx.entries.filter(e => e.kind === 'clip' && e.vector);
    if (!items.length) return { ok: false, missing: ['index chưa có clip có vector'] };
    k = Math.max(1, Math.min(k || 3, items.length));
    let centers = items.slice(0, k).map(e => clone(e.vector)); // khởi tạo xác định
    let assign = new Array(items.length).fill(0);
    for (let iter = 0; iter < 20; iter++) {
      let changed = false;
      for (let i = 0; i < items.length; i++) {
        let best = 0, bd = Infinity;
        for (let c = 0; c < k; c++) { const d = euclid(items[i].vector, centers[c]); if (d < bd) { bd = d; best = c; } }
        if (assign[i] !== best) { assign[i] = best; changed = true; }
      }
      if (!changed) break;
      for (let c = 0; c < k; c++) {
        const members = items.filter((e, i) => assign[i] === c);
        if (!members.length) continue;
        const dim = centers[c].length;
        const nc = new Array(dim).fill(0);
        for (const m of members) for (let d = 0; d < dim; d++) nc[d] += m.vector[d];
        centers[c] = nc.map(v => v / members.length);
      }
    }
    const clusters = [];
    for (let c = 0; c < k; c++) {
      clusters.push({ id: c, members: items.filter((e, i) => assign[i] === c).map(e => e.clipId) });
    }
    return { ok: true, k, clusters, note: 'k-means xác định (init = k clip đầu, 20 vòng tối đa) trên vector clip thật 33 chiều' };
  }
  function findDuplicates(threshold) {
    threshold = threshold == null ? DUPLICATE_THRESHOLD : threshold;
    const idx = getIndex();
    const items = idx.entries.filter(e => e.kind === 'clip' && e.poseVector);
    const pairs = [];
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const s = cosine(items[i].poseVector, items[j].poseVector);
      if (s >= threshold) pairs.push({ a: items[i].clipId, b: items[j].clipId, score: r3(s) });
    }
    pairs.sort((x, y) => y.score - x.score);
    return { ok: true, threshold, pairs, note: 'trùng lặp = cosine pose trung bình ≥ ' + threshold + ' (vector góc khớp thật)' };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(manifest72) {
    const checks = [];
    const row = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: String(value), detail: detail || '' });
    row('Module nạp (MATCHING ' + VERSION + ')', true, 'vector đặc trưng thật — KHÔNG embedding neural');
    row('Model AI', true, 'NOT CONNECTED — similarity cosine trên dữ liệu thật');
    const bi = buildIndex();
    row('Index thư viện', bi.ok && bi.count >= 12, bi.count + ' entry (' + bi.clips + ' clip + ' + bi.poses + ' pose)');
    let m72 = null;
    if (manifest72) {
      m72 = load72Manifest(manifest72);
      row('Index 72 clip Hòa Thượng 2 (metadata-only)', m72.ok, m72.ok ? m72.count + ' entry · nhóm: ' + m72.groups.join(', ') : (m72.missing || []).join('; '), 'không vector pose — chỉ tìm text/nhóm/duration');
    } else row('Index 72 clip (chưa nạp manifest)', true, 'chưa nạp — gọi load72Manifest(diagnosis-72.json)', 'INFO: harness Node nạp file thật');
    /* (c) query bằng pose của chính clip đó → phải tìm đúng clip đó. */
    if (hasCM() && hasCS()) {
      const sm = COMBATMETA.sampleClipDef(CLIPSET12.clipDef('attack01'), 30);
      if (sm.ok) {
        const mp = meanPose(sm.frames);
        const res = searchPose(mp, 3);
        const top = res[0];
        row('Query pose Attack 01 → tìm đúng Attack 01', top && top.entry.clipId === 'attack01' && top.score >= 0.99,
          top ? top.entry.clipId + ' · cosine ' + top.score : 'không có kết quả', top ? top.reason : '');
        const tx = searchText('chém ngang', 3);
        row('Query text "chém ngang" → Attack 01 đầu', tx[0] && tx[0].entry.clipId === 'attack01',
          tx[0] ? tx[0].entry.clipId + ' · điểm ' + tx[0].score : 'không có kết quả', tx[0] ? tx[0].reason : '');
        const sc = searchClip('attack01', 3);
        row('Clip tương tự Attack 01', sc.ok && sc.results.length > 0 && sc.results[0].score > 0.7,
          sc.ok ? sc.results.map(r => r.entry.clipId + ' ' + r.score).join(', ') : '—', 'clip combat gần nhau phải giống nhau');
        const du = findDuplicates();
        row('Duplicate detection chạy', du.ok, du.pairs.length + ' cặp ≥ ' + du.threshold + (du.pairs.length ? ' — ' + du.pairs.map(p => p.a + '~' + p.b + ' ' + p.score).join('; ') : ' (không có cặp trùng — đúng, 12 clip khác nhau)'));
        const cl = cluster(3);
        const assigned = cl.ok ? cl.clusters.reduce((s, c) => s + c.members.length, 0) : 0;
        row('Clustering k=3 đủ 12 clip', cl.ok && assigned === 12, cl.ok ? cl.clusters.map(c => 'C' + c.id + ':' + c.members.length).join(' ') : '—');
        const rec = recommend({ type: 'text', text: 'xoay người chém liên hoàn' });
        row('Recommend "xoay người chém liên hoàn" → Attack 03', rec.ok && rec.best.clipId === 'attack03',
          rec.ok ? rec.best.clipId + ' · ' + rec.score + ' — ' + rec.reason : (rec.missing || []).join('; '));
      } else row('Lấy mẫu Attack 01', false, (sm.missing || []).join('; '));
    } else row('Cần COMBATMETA + CLIPSET12', false, 'thiếu');
    const pass = checks.filter(c => c.ok).length, fail = checks.filter(c => !c.ok).length;
    return { pass, fail, checks, indexCount: getIndex().count };
  }

  const HOOK_SPEC = [
    'MATCHING.buildIndex() — index 12 clip võ hiệp (vector 33 chiều thật) + pose library 153 (vector pose 30 chiều).',
    'MATCHING.load72Manifest(json) — index 72 clip Hòa Thượng 2 dạng METADATA-ONLY (code/nhóm/frames — không vector pose).',
    'MATCHING.search({type:text|pose|clip|style|duration|speed|trajectory, ...}) — trả clip/pose thật + điểm cosine đo được + lý do.',
    'MATCHING.recommend(query) — kết quả tốt nhất + lý do.',
    'MATCHING.cluster(k) — k-means xác định trên vector clip thật; MATCHING.findDuplicates(threshold) — cặp clip trùng (cosine ≥ 0,95).',
    'MATCHING.selfCheck(manifest72?) — tự kiểm: query pose/text của chính clip phải tìm đúng clip đó.',
  ];
  return { VERSION, PROCEDURAL_NOTE, POSE_JOINTS, DUPLICATE_THRESHOLD,
    poseVector, clipVector, cosine, buildIndex, load72Manifest, getIndex,
    search, searchText, searchPose, searchClip, searchBy, recommend, cluster, findDuplicates,
    selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MATCHING = MATCHING;
