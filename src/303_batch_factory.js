"use strict";
/* ===================================================================================
   303_batch_factory.js — BATCH ANIMATION FACTORY (§20 · Đội 6 · vòng MASTER)
   Workflow: chọn character/skeleton/category → nhập prompt → chọn model →
   số lượng/FPS/duration/variations → chạy generation queue → preview → QA →
   approve → export. Queue manager: pending/processing/completed/failed/
   cancelled/retry/pause/resume/priority/progress/ETA.

   HÀNG ĐỢI CHẠY THẬT: xử lý TUẦN TỰ (1 job tại 1 thời điểm — giới hạn theo tài
   nguyên VM 1.5 CPU/6 GB), có progress + hủy (hủy có hiệu lực giữa các bước/
   job; bước generate đồng bộ không ngắt giữa chừng — ghi rõ). Không ghi đè clip
   đã tồn tại: trùng tên thì đổi tên (name_2, name_3…) + báo rõ renamedFrom.

   GENERATION = PROCEDURAL THẬT (AIGEN 113 generate/generateFromPrompt — key-pose
   → nội suy, ghi rõ via:'procedural'). Model duy nhất chạy được là
   'procedural-local'. Mọi adapter AI khác trong AIPROVIDER đều NOT_CONNECTED /
   NOT_SUPPORTED (không key) — chọn model đó thì job bị từ chối ngay lúc thêm
   với lý do rõ ràng, không chạy giả. QA nối QAREPAIR.detectErrors (129);
   approve là bước riêng của user (hoặc autoApprove); export nối EXPORTX (109)
   — KHÔNG viết lại engine nào.

   Không chạm DOM. Gắn window.BVHAPP.BATCHFACTORY khi có. UI ở 304.
   =================================================================================== */
const BATCHFACTORY = (() => {
  /* Truy cập module khác bằng bare identifier (typeof-guard): các module nạp bằng
     <script> classic / vm context đều khai báo const ở global lexical env nên
     window[n]/globalThis[n] KHÔNG thấy chúng — bắt buộc dùng typeof trực tiếp. */
  const _AIGEN = () => (typeof AIGEN !== 'undefined' ? AIGEN : undefined);
  const _QR = () => (typeof QAREPAIR !== 'undefined' ? QAREPAIR : undefined);
  const _EX = () => (typeof EXPORTX !== 'undefined' ? EXPORTX : undefined);
  const _PROV = () => (typeof AIPROVIDER !== 'undefined' ? AIPROVIDER : getB('AI_PROVIDER'));
  const getB = n => { try { if (typeof window !== 'undefined' && window.BVHAPP) return window.BVHAPP[n]; } catch (e) {} return undefined; };
  const hasAIGEN = () => !!_AIGEN();
  const hasQAREPAIR = () => !!_QR();
  const hasEXPORTX = () => !!_EX();
  const hasTESTLAB = () => !!getB('TESTLAB');

  const VERSION = '1.0-batchfactory';
  const MAX_JOBS_PER_QUEUE = 100;
  const MAX_RETRIES = 2;
  const PROCEDURAL_MODEL = 'procedural-local';

  function _sleep(ms) {
    if (typeof setTimeout === 'undefined') return Promise.resolve();
    return new Promise(function (res) { setTimeout(res, ms || 0); });
  }
  function _now() { return Date.now(); }
  function _etaText(ms) {
    if (ms == null || !isFinite(ms)) return '—';
    const s = Math.round(ms / 1000);
    if (s < 60) return s + ' s';
    return Math.floor(s / 60) + ' ph ' + (s % 60) + ' s';
  }
  function _rng(seed) { let a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ================= 1 · MODEL (chỉ procedural-local chạy được) ================= */
  function listModels() {
    const models = [{ id: PROCEDURAL_MODEL, label: 'Procedural Local (AIGEN 113)', kind: 'key-pose → nội suy (procedural)',
      connected: true, status: 'connected', detail: 'Chạy local, không cần key, không gọi mạng. Mọi clip sinh ra ghi via: procedural.' }];
    let provider = _PROV();
    if (provider) {
      const adapters = (typeof provider.listAdapters === 'function') ? provider.listAdapters()
        : (provider.ADAPTERS || provider.adapters || []);
      adapters.forEach(function (a) {
        models.push({ id: a.id, label: a.label || a.id, kind: a.kind || '',
          connected: false, status: a.status || 'not_connected',
          detail: a.detail || 'Chưa kết nối — cần API key / model thật (user đã quyết không tạo Meta Model API key).' });
      });
    }
    return { models: models, runnable: [PROCEDURAL_MODEL],
      note: 'Chỉ "procedural-local" chạy được. Adapter AI khác đều NOT_CONNECTED/NOT_SUPPORTED — chọn chúng thì job bị từ chối với lý do rõ ràng.' };
  }
  function listTypes() {
    if (hasAIGEN() && typeof _AIGEN().listTypes === 'function') return _AIGEN().listTypes();
    return [];
  }

  /* ================= 2 · QUEUE + JOB ================= */
  let _queueSeq = 0, _jobSeq = 0;
  function createQueue(opts) {
    opts = opts || {};
    _queueSeq++;
    return { id: 'q' + _queueSeq, name: opts.name || ('Batch ' + _queueSeq),
      jobs: [], status: 'idle', createdAt: new Date().toISOString(),
      character: opts.character || null, skeleton: opts.skeleton || null, category: opts.category || null,
      _ctl: { paused: false, cancelled: false, resolvers: [] },
      _stats: { startedAt: null, finishedAt: null, jobMs: [] } };
  }
  function _uniqueName(want, taken) {
    if (taken.indexOf(want) < 0) return { name: want, renamed: false };
    let i = 2;
    while (taken.indexOf(want + '_' + i) >= 0) i++;
    return { name: want + '_' + i, renamed: true };
  }
  /* Fallback prompt tiếng Việt — chỉ chạy khi AIGEN.parsePrompt đã thất bại.
     113 chuẩn hoá dấu nhưng chỉ nhận 1 số cách nói (idle = dung tho/dung yen/
     tho); "đứng nghỉ" → "dung nghi" không khớp quy tắc nào nên rớt. Alias này
     bù các cách nói thường gặp đó, và chỉ nhận type có thật trong AIGEN
     (kiểm qua listTypes khi có) — không bịa type mới. (Bổ sung 2026-12-06.) */
  function _normVi(s) { return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim(); }
  const VI_PROMPT_ALIASES = [
    [/dung nghi|nghi ngoi|\bnghi\b/, 'idle'],   // "đứng nghỉ", "nghỉ ngơi", "nghỉ" → Idle (đứng thở)
    [/dung yen|dung im/, 'idle']
  ];
  function _viAliasType(prompt) {
    const n = _normVi(prompt);
    if (!n) return null;
    let valid = null;
    if (hasAIGEN() && typeof _AIGEN().listTypes === 'function') {
      try { valid = _AIGEN().listTypes().map(function (t) { return t.id || t; }); } catch (e) { valid = null; }
    }
    for (let i = 0; i < VI_PROMPT_ALIASES.length; i++) {
      if (VI_PROMPT_ALIASES[i][0].test(n)) {
        const t = VI_PROMPT_ALIASES[i][1];
        if (!valid || valid.indexOf(t) >= 0) return t;
      }
    }
    return null;
  }
  function addJob(queue, spec, opts) {
    opts = opts || {};
    if (!queue || !Array.isArray(queue.jobs)) return { ok: false, error: 'không có queue (gọi createQueue trước)' };
    if (queue.jobs.length >= MAX_JOBS_PER_QUEUE) return { ok: false, error: 'queue đã đầy (' + MAX_JOBS_PER_QUEUE + ' job)' };
    spec = spec || {};
    const model = spec.model || PROCEDURAL_MODEL;
    if (model !== PROCEDURAL_MODEL) {
      const models = listModels().models;
      const m = models.find(function (x) { return x.id === model; });
      return { ok: false, error: 'model "' + model + '" CHƯA KẾT NỐI (' + (m ? m.status : 'không có adapter') + ') — chỉ "procedural-local" chạy được',
        model: model, status: (m && m.status) || 'unknown', detail: m ? m.detail : '' };
    }
    let type = spec.type || null, parsed = null;
    if (!type && spec.prompt && hasAIGEN() && typeof _AIGEN().parsePrompt === 'function') {
      parsed = _AIGEN().parsePrompt(spec.prompt);
      if (parsed.ok) type = parsed.type;
    }
    if (!type && spec.prompt) type = _viAliasType(spec.prompt);
    if (!type) return { ok: false, error: 'thiếu loại chuyển động (type) và prompt không phân tích được — nhập prompt rõ (vd. "đi bộ", "chạy", "đấm") hoặc chọn type trong danh sách AIGEN' };
    const fps = Math.round(spec.fps || 30);
    if (fps < 1 || fps > 120) return { ok: false, error: 'FPS phải 1–120 (nhận ' + fps + ')' };
    const durationS = spec.durationS != null ? +spec.durationS : (spec.frames ? spec.frames / fps : 2);
    if (!(durationS >= 0.25 && durationS <= 30)) return { ok: false, error: 'duration phải 0.25–30 s (nhận ' + durationS + ' s)' };
    const variations = Math.max(1, Math.min(100, Math.round(spec.variations || 1)));
    const baseName = spec.name || (type + '_' + (spec.prompt ? 'prompt' : 'batch'));
    const taken = queue.jobs.map(function (j) { return j.name; }).concat(opts.existingNames || []);
    const uniq = _uniqueName(baseName, taken);
    _jobSeq++;
    const job = { id: 'job-' + _jobSeq, name: uniq.name, renamedFrom: uniq.renamed ? baseName : null,
      prompt: spec.prompt || '', type: type, label: spec.label || type,
      character: spec.character || queue.character || null, skeleton: spec.skeleton || queue.skeleton || null,
      category: spec.category || queue.category || null, model: model,
      fps: fps, durationS: durationS, frames: Math.max(8, Math.round(durationS * fps)),
      variations: variations, priority: spec.priority != null ? Math.round(spec.priority) : 0,
      seed: spec.seed != null ? (spec.seed >>> 0) : (1000 + _jobSeq),
      status: 'pending', progress: 0, etaMs: null, attempts: 0, maxRetries: MAX_RETRIES,
      createdAt: new Date().toISOString(), startedAt: null, finishedAt: null,
      result: null, qa: null, approved: false, export: null, error: null };
    queue.jobs.push(job);
    return { ok: true, job: job, renamed: uniq.renamed,
      note: uniq.renamed ? ('Tên "' + baseName + '" đã tồn tại → đổi thành "' + uniq.name + '" (không ghi đè).') : '' };
  }
  function getJob(queue, jobId) {
    if (!queue) return null;
    for (let i = 0; i < queue.jobs.length; i++) if (queue.jobs[i].id === jobId) return queue.jobs[i];
    return null;
  }
  function queueStatus(queue) {
    if (!queue) return { ok: false, error: 'không có queue' };
    const c = { pending: 0, processing: 0, completed: 0, failed: 0, cancelled: 0, awaitingApproval: 0 };
    queue.jobs.forEach(function (j) {
      if (j.status === 'awaiting-approval') c.awaitingApproval++;
      else if (c[j.status] != null) c[j.status]++;
    });
    const done = c.completed + c.failed + c.cancelled;
    const total = queue.jobs.length;
    const avgMs = queue._stats.jobMs.length ? queue._stats.jobMs.reduce(function (s, v) { return s + v; }, 0) / queue._stats.jobMs.length : null;
    const remaining = total - done;
    const etaMs = avgMs != null && remaining > 0 ? Math.round(avgMs * remaining) : null;
    return { ok: true, queue: queue.id, name: queue.name, status: queue.status, total: total,
      counts: c, done: done, progressPct: total ? Math.round(done / total * 100) : 0,
      avgJobMs: avgMs != null ? Math.round(avgMs) : null, etaMs: etaMs, etaText: _etaText(etaMs) };
  }

  /* ================= 3 · ĐIỀU KHIỂN QUEUE ================= */
  function pauseQueue(queue) {
    if (!queue) return { ok: false, error: 'không có queue' };
    queue._ctl.paused = true; if (queue.status === 'running') queue.status = 'paused';
    return { ok: true, status: queue.status, note: 'Đã tạm dừng — job đang chạy sẽ dừng sau bước hiện tại; job chờ không bắt đầu.' };
  }
  function resumeQueue(queue) {
    if (!queue) return { ok: false, error: 'không có queue' };
    queue._ctl.paused = false;
    if (queue.status === 'paused') queue.status = 'running';
    const resolvers = queue._ctl.resolvers.splice(0);
    resolvers.forEach(function (r) { r(); });
    return { ok: true, status: queue.status };
  }
  function cancelQueue(queue) {
    if (!queue) return { ok: false, error: 'không có queue' };
    queue._ctl.cancelled = true; queue._ctl.paused = false;
    queue.jobs.forEach(function (j) { if (j.status === 'pending') { j.status = 'cancelled'; j.finishedAt = new Date().toISOString(); } });
    const resolvers = queue._ctl.resolvers.splice(0);
    resolvers.forEach(function (r) { r(); });
    if (queue.status === 'running' || queue.status === 'paused') queue.status = 'cancelled';
    return { ok: true, status: queue.status, note: 'Đã hủy queue — job đang chạy dừng sau bước hiện tại, job chờ chuyển cancelled.' };
  }
  function cancelJob(queue, jobId) {
    const job = getJob(queue, jobId);
    if (!job) return { ok: false, error: 'không có job "' + jobId + '"' };
    if (job.status === 'pending') { job.status = 'cancelled'; job.finishedAt = new Date().toISOString(); return { ok: true, job: job }; }
    if (job.status === 'processing') { job._cancel = true; return { ok: true, job: job, note: 'Job đang chạy — sẽ hủy sau bước hiện tại.' }; }
    return { ok: false, error: 'job "' + jobId + '" đang ở trạng thái ' + job.status + ' — không hủy được' };
  }
  function retryJob(queue, jobId) {
    const job = getJob(queue, jobId);
    if (!job) return { ok: false, error: 'không có job "' + jobId + '"' };
    if (job.status !== 'failed' && job.status !== 'cancelled') return { ok: false, error: 'chỉ retry job failed/cancelled (job đang ' + job.status + ')' };
    job.status = 'pending'; job.progress = 0; job.attempts = 0; job.error = null; job._cancel = false;
    job.startedAt = null; job.finishedAt = null; job.result = null; job.qa = null; job.export = null;
    return { ok: true, job: job };
  }
  function approveJob(queue, jobId, opts) {
    opts = opts || {};
    const job = getJob(queue, jobId);
    if (!job) return { ok: false, error: 'không có job "' + jobId + '"' };
    if (job.status !== 'awaiting-approval' && job.status !== 'completed') return { ok: false, error: 'job "' + jobId + '" đang ' + job.status + ' — chỉ duyệt job awaiting-approval/completed' };
    job.approved = true; job.approvedBy = opts.by || 'user'; job.approvedAt = new Date().toISOString();
    if (job.status === 'awaiting-approval') job.status = 'completed';
    return { ok: true, job: job };
  }

  /* ================= 4 · CHẠY QUEUE (tuần tự, thật) ================= */
  function _waitIfPaused(queue) {
    if (!queue._ctl.paused) return Promise.resolve();
    return new Promise(function (res) { queue._ctl.resolvers.push(res); });
  }
  function _existingAnimNames(sc) {
    if (!sc || !Array.isArray(sc.anims)) return [];
    return sc.anims.map(function (a) { return a.name; });
  }
  async function _runOneJob(queue, sc, job, opts) {
    const AIGEN = _AIGEN();
    const t0 = _now();
    job.status = 'processing'; job.startedAt = new Date().toISOString(); job.progress = 5;
    if (opts.onProgress) opts.onProgress(job, queue);
    const taken = _existingAnimNames(sc).concat(queue.jobs.filter(function (j) { return j !== job && j.result; }).map(function (j) { return j.result.clipName; }));
    // Không ghi đè: kiểm lại tên ngay trước khi sinh (clip có thể đã thêm từ job trước).
    if (taken.indexOf(job.name) >= 0) {
      const uniq = _uniqueName(job.name, taken);
      job.renamedFrom = job.renamedFrom || job.name; job.name = uniq.name;
    }
    const variants = [];
    const rnd = _rng(job.seed);
    for (let v = 0; v < job.variations; v++) {
      if (queue._ctl.cancelled || job._cancel) { job.status = 'cancelled'; job.finishedAt = new Date().toISOString(); return { ok: false, cancelled: true }; }
      await _waitIfPaused(queue);
      if (queue._ctl.cancelled || job._cancel) { job.status = 'cancelled'; job.finishedAt = new Date().toISOString(); return { ok: false, cancelled: true }; }
      const vName = job.variations > 1 ? job.name + '_v' + (v + 1) : job.name;
      const vFrames = Math.max(8, Math.round(job.frames * (0.9 + rnd() * 0.2)));
      let gen = null, attempt = 0, lastErr = null;
      while (attempt <= job.maxRetries) {
        attempt++;
        try {
          gen = job.prompt
            ? AIGEN.generateFromPrompt(sc, job.prompt, { frames: vFrames, fps: job.fps, name: vName, physics: opts.physics !== false })
            : AIGEN.generate(sc, job.type, { frames: vFrames, fps: job.fps, name: vName, physics: opts.physics !== false });
        } catch (e) { gen = { ok: false, missing: [String(e.message || e)] }; }
        // Fallback: prompt đã phân tích được ở addJob (job.type) nhưng
        // generateFromPrompt phân tích lại và rớt (vd. "đứng nghỉ" → idle qua
        // alias của 303, 113 không nhận) thì sinh bằng type đã chốt — không
        // để job failed oan (đã sửa 2026-12-06).
        if ((!gen || !gen.ok) && job.prompt && job.type) {
          try { gen = AIGEN.generate(sc, job.type, { frames: vFrames, fps: job.fps, name: vName, physics: opts.physics !== false }); } catch (e) { /* giữ gen lỗi cũ */ }
        }
        if (gen && gen.ok) break;
        lastErr = (gen && (gen.missing || []).join('; ')) || 'generate lỗi không rõ';
        job.attempts = attempt;
        if (attempt <= job.maxRetries) await _sleep(50);
      }
      if (!gen || !gen.ok) {
        job.status = 'failed'; job.error = lastErr; job.finishedAt = new Date().toISOString(); job.progress = 100;
        if (opts.onProgress) opts.onProgress(job, queue);
        return { ok: false, error: lastErr };
      }
      variants.push({ name: vName, frames: vFrames, fps: job.fps, type: job.type, via: gen.via || 'procedural',
        keyframes: gen.keyframes || null, missingRoles: gen.missingRoles || [] });
      job.progress = Math.round(5 + 55 * ((v + 1) / job.variations));
      if (opts.onProgress) opts.onProgress(job, queue);
      await _sleep(0);
    }
    job.result = { clipName: variants[0].name, variants: variants, count: variants.length, via: 'procedural',
      character: job.character, skeleton: job.skeleton, category: job.category, model: job.model };
    // QA từng clip sinh ra (nối QAREPAIR.detectErrors — không viết lại engine).
    if (opts.qa !== false && hasQAREPAIR()) {
      const Q = _QR();
      const qaRows = [];
      variants.forEach(function (vv) {
        const anim = (sc.anims || []).find(function (a) { return a.name === vv.name; });
        if (!anim) { qaRows.push({ clip: vv.name, ok: false, error: 'không tìm thấy clip vừa sinh trong sc.anims' }); return; }
        try {
          const det = Q.detectErrors(sc, anim, {});
          qaRows.push({ clip: vv.name, ok: !!det.ok, fail: det.fail || 0, warn: det.warn || 0, info: det.info || 0,
            errors: (det.errors || []).slice(0, 5).map(function (e) { return { type: e.type, severity: e.severity, value: e.value }; }) });
        } catch (e) { qaRows.push({ clip: vv.name, ok: false, error: String(e.message || e) }); }
      });
      job.qa = { ran: true, engine: 'QAREPAIR.detectErrors (129)', rows: qaRows,
        totalFail: qaRows.reduce(function (s, r) { return s + (r.fail || 0); }, 0),
        totalWarn: qaRows.reduce(function (s, r) { return s + (r.warn || 0); }, 0) };
    } else job.qa = { ran: false, reason: opts.qa === false ? 'user tắt QA' : 'thiếu QAREPAIR (129)' };
    job.progress = 85;
    if (opts.onProgress) opts.onProgress(job, queue);
    await _sleep(0);
    // Approve: auto hoặc chờ user duyệt (trạng thái riêng, không tự cho qua).
    if (opts.autoApprove) { job.approved = true; job.approvedBy = 'auto'; job.approvedAt = new Date().toISOString(); }
    job.progress = 90;
    if (opts.onProgress) opts.onProgress(job, queue);
    // Export (chỉ khi đã duyệt).
    if (opts.exportFormat && job.approved && hasEXPORTX()) {
      const ex = exportJob(queue, job.id, sc, opts.exportFormat);
      job.export = ex.ok ? { format: opts.exportFormat, byteLength: ex.byteLength, clips: ex.clips, file: ex.file } : { format: opts.exportFormat, ok: false, error: ex.error || (ex.missing || []).join(';') };
    }
    job.progress = 100; job.finishedAt = new Date().toISOString();
    job.status = job.approved ? 'completed' : 'awaiting-approval';
    queue._stats.jobMs.push(_now() - t0);
    if (opts.onProgress) opts.onProgress(job, queue);
    return { ok: true, job: job };
  }
  async function runQueue(queue, sc, opts) {
    opts = opts || {};
    if (!queue) return { ok: false, error: 'không có queue' };
    if (!sc || !sc.nodes) return { ok: false, error: 'không có rig (sc) — nạp GLB/FBX trước' };
    if (!hasAIGEN()) return { ok: false, error: 'thiếu AIGEN (113) — chưa có engine sinh procedural' };
    if (queue.status === 'running') return { ok: false, error: 'queue đang chạy rồi' };
    queue.status = 'running'; queue._ctl.cancelled = false; queue._ctl.paused = false;
    if (!queue._stats.startedAt) queue._stats.startedAt = new Date().toISOString();
    const ordered = queue.jobs.slice().sort(function (a, b) { return (b.priority - a.priority) || (a.id < b.id ? -1 : 1); });
    let completed = 0, failed = 0, cancelled = 0;
    for (const job of ordered) {
      if (queue._ctl.cancelled) break;
      if (job.status !== 'pending') continue;
      await _waitIfPaused(queue);
      if (queue._ctl.cancelled) break;
      const r = await _runOneJob(queue, sc, job, opts);
      if (r.cancelled) { cancelled++; continue; }
      if (r.ok) completed++; else failed++;
      await _sleep(0);
    }
    if (queue._ctl.cancelled) queue.status = 'cancelled';
    else if (queue.jobs.some(function (j) { return j.status === 'pending'; })) queue.status = 'paused';
    else queue.status = 'idle';
    queue._stats.finishedAt = new Date().toISOString();
    // Nối testlab: báo cáo QA sau batch (interface — không ép chạy).
    let testlab = null;
    if (hasTESTLAB() && typeof getB('TESTLAB').fire === 'function' && opts.fireTestlab !== false) {
      try { testlab = getB('TESTLAB').fire('After Export'); } catch (e) { testlab = { ok: false, error: String(e.message || e) }; }
    }
    return { ok: true, queue: queue.id, status: queue.status, completed: completed, failed: failed, cancelled: cancelled,
      total: queue.jobs.length, summary: queueStatus(queue), testlabFired: testlab,
      note: 'Queue chạy tuần tự (1 job/lần). Clip sinh ra là procedural (AIGEN 113); QA bằng QAREPAIR.detectErrors; export chỉ khi đã duyệt.' };
  }

  /* ================= 5 · EXPORT JOB ================= */
  function exportJob(queue, jobId, sc, format) {
    const job = getJob(queue, jobId);
    if (!job) return { ok: false, error: 'không có job "' + jobId + '"' };
    if (!job.result) return { ok: false, error: 'job "' + jobId + '" chưa có clip để xuất' };
    if (!job.approved) return { ok: false, error: 'job "' + jobId + '" chưa duyệt (approve trước khi xuất)' };
    if (!hasEXPORTX()) return { ok: false, missing: ['thiếu EXPORTX (109)'] };
    const EXPORTX = _EX();
    const anims = job.result.variants.map(function (vv) {
      return (sc.anims || []).find(function (a) { return a.name === vv.name; });
    }).filter(function (a) { return !!a; });
    if (!anims.length) return { ok: false, error: 'không tìm thấy clip của job trong sc.anims' };
    try {
      if (format === 'glb') {
        const r = EXPORTX.exportGLB(sc, anims, {});
        return { ok: !!r.ok, format: 'glb', byteLength: r.byteLength || 0, clips: anims.length, file: job.name + '.glb', bytes: r.bytes || null };
      }
      if (format === 'bvh') {
        const r = EXPORTX.exportBVH(sc, anims[0], {});
        return { ok: !!r.ok, format: 'bvh', text: r.text || '', clips: 1, file: job.name + '.bvh' };
      }
      if (format === 'fbx') {
        const r = EXPORTX.exportFBX(sc, anims, {});
        return { ok: !!r.ok, format: 'fbx', byteLength: r.byteLength || 0, clips: anims.length, file: job.name + '.fbx', bytes: r.bytes || null };
      }
      return { ok: false, error: 'format "' + format + '" chưa hỗ trợ (chỉ glb/bvh/fbx)' };
    } catch (e) { return { ok: false, error: 'export lỗi: ' + e.message }; }
  }

  /* ================= 6 · SELF-CHECK (Node, không DOM) ================= */
  function selfCheck() {
    const checks = [];
    const ck = function (name, ok, value, detail) { checks.push({ name: name, st: ok ? 'PASS' : 'FAIL', value: value, detail: detail || '' }); };
    const models = listModels();
    ck('listModels có procedural-local runnable', models.runnable.indexOf(PROCEDURAL_MODEL) >= 0, models.models.length + ' model');
    const q = createQueue({ name: 'selfcheck' });
    const a1 = addJob(q, { type: 'walk', fps: 30, durationS: 2, name: 'Walk_Batch' });
    ck('addJob walk OK', a1.ok && a1.job.status === 'pending', a1.job ? a1.job.name : (a1.error || ''));
    const a2 = addJob(q, { type: 'run', fps: 30, durationS: 1, name: 'Walk_Batch' });
    ck('addJob trùng tên → đổi tên + báo rõ', a2.ok && a2.job.name !== 'Walk_Batch' && a2.job.renamedFrom === 'Walk_Batch', a2.job ? a2.job.name : '');
    const a3 = addJob(q, { model: 'text_llm', type: 'walk' });
    ck('addJob model chưa kết nối → từ chối', !a3.ok && (a3.error || '').indexOf('CHƯA KẾT NỐI') >= 0, a3.error || '');
    const a4 = addJob(q, { type: 'walk', fps: 999 });
    ck('addJob FPS ngoài 1–120 → từ chối', !a4.ok, a4.error || '');
    const a5 = addJob(q, { prompt: 'đi bộ', fps: 30, durationS: 1 });
    ck('addJob từ prompt "đi bộ" → type walk', a5.ok && a5.job.type === 'walk', a5.ok ? a5.job.type : (a5.error || ''));
    const a6 = addJob(q, { prompt: 'đứng nghỉ', fps: 30, durationS: 1 });
    ck('addJob từ prompt "đứng nghỉ" → type idle (alias fallback)', a6.ok && a6.job.type === 'idle', a6.ok ? a6.job.type : (a6.error || ''));
    const expectTotal = [a1, a2, a5, a6].filter(function (a) { return a.ok; }).length;
    const st = queueStatus(q);
    ck('queueStatus đếm đúng', st.ok && st.total === expectTotal && st.counts.pending === expectTotal, st.total + ' job, ' + st.counts.pending + ' pending');
    const cj = cancelJob(q, q.jobs[0].id);
    ck('cancelJob pending → cancelled', cj.ok && q.jobs[0].status === 'cancelled', q.jobs[0].status);
    const rj = retryJob(q, q.jobs[0].id);
    ck('retryJob cancelled → pending', rj.ok && q.jobs[0].status === 'pending', q.jobs[0].status);
    const pq = pauseQueue(q);
    ck('pauseQueue đặt cờ', pq.ok && q._ctl.paused === true, '');
    const rq = resumeQueue(q);
    ck('resumeQueue gỡ cờ', rq.ok && q._ctl.paused === false, '');
    const pass = checks.filter(function (c) { return c.st === 'PASS'; }).length;
    return { pass: pass, fail: checks.length - pass, total: checks.length, checks: checks };
  }

  const api = { VERSION: VERSION, PROCEDURAL_MODEL: PROCEDURAL_MODEL, MAX_JOBS_PER_QUEUE: MAX_JOBS_PER_QUEUE, MAX_RETRIES: MAX_RETRIES,
    listModels: listModels, listTypes: listTypes,
    createQueue: createQueue, addJob: addJob, getJob: getJob, queueStatus: queueStatus,
    pauseQueue: pauseQueue, resumeQueue: resumeQueue, cancelQueue: cancelQueue,
    cancelJob: cancelJob, retryJob: retryJob, approveJob: approveJob,
    runQueue: runQueue, exportJob: exportJob, selfCheck: selfCheck };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.BATCHFACTORY = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = BATCHFACTORY;
