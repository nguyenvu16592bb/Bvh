"use strict";
/* ===================================================================================
   283_model_manager.js — AI MODEL MANAGER §2.3 (Đội 2 — vòng MASTER)
   UI quản lý model thống nhất trên NỀN REGISTRY ĐÃ CÓ — KHÔNG viết registry mới:
   - Ưu tiên MODELREGISTRY (169/170, vòng videomocap) khi nó đã nạp: listBackends,
     backendStatus, checkBackend, setupGuide, benchmark, recordInference.
   - Trong vòng aistudio này 169/170 CHƯA merge vào loader → fallback sang
     AIPROVIDER (113: 6 adapter, 0 connected) làm danh sách model.
   Mọi model đều có: tên, provider, version, capability, input/output format,
   giới hạn, trạng thái kết nối, thời gian inference, bộ nhớ, local/cloud.
   HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI: model chưa kết nối hiển thị
   NOT CONNECTED + hướng dẫn cấu hình, KHÔNG giả lập kết nối/inference.
   API KEY: không bao giờ ghi key vào code/file/localStorage/log — chỉ giữ trong
   RAM của phiên (session-only), tải lại trang là mất; có clearKey().
   Logic thuần, KHÔNG chạm DOM — chạy được bằng Node. Đăng ký window.BVHAPP.MODELMGR.
   =================================================================================== */
const MODELMGR = (() => {
  const VERSION = '283-modelmgr-1.0';
  const has = n => { try { return new Function('return typeof ' + n + ' !== "undefined" ? ' + n + ' : undefined')(); } catch (e) { return undefined; } };
  const clone = o => JSON.parse(JSON.stringify(o));

  /* 10 nhóm capability theo master spec §2.3 */
  const CAPABILITIES = [
    { id: 'text-to-motion', label: 'Text-to-Motion', desc: 'Prompt text → chuyển động' },
    { id: 'video-to-motion', label: 'Video-to-Motion', desc: 'Video/webcam → motion 3D' },
    { id: 'image-to-pose', label: 'Image-to-Pose', desc: '1 ảnh → tư thế 3D' },
    { id: 'pose-estimation', label: 'Pose Estimation', desc: 'Ước lượng keypoints 2D/3D' },
    { id: 'motion-prediction', label: 'Motion Prediction', desc: 'Dự đoán frame/khung hình tiếp theo' },
    { id: 'inbetweening', label: 'Inbetweening', desc: 'Nội suy frame giữa 2 keyframe' },
    { id: 'diffusion', label: 'Diffusion', desc: 'Sinh motion bằng diffusion model' },
    { id: 'retargeting', label: 'Retargeting', desc: 'Chuyển motion sang skeleton khác' },
    { id: 'vision', label: 'Vision', desc: 'Nhận diện người/vật thể trong ảnh/video' },
    { id: 'local-cloud', label: 'Local / Cloud', desc: 'Chạy local trong trình duyệt hay gọi cloud API' },
  ];

  /* Key phiên: chỉ RAM, không persist, không log giá trị. */
  const sessionKeys = new Set();

  function registrySource() {
    const MR = has('MODELREGISTRY');
    if (MR && typeof MR.listBackends === 'function')
      return { source: 'modelregistry-169', present: true,
        note: 'Dùng registry lõi 169/170 (videomocap) — MODELMGR chỉ làm UI + benchmark, không viết registry thứ hai.' };
    const AP = has('AIPROVIDER');
    if (AP && typeof AP.listAdapters === 'function')
      return { source: 'aiprovider-113-fallback', present: false,
        note: 'Registry 169/170 CHƯA merge vào vòng aistudio (chưa nối loader — xem AUDIT §6 bước 3) nên dùng tạm AIPROVIDER 6 adapter (113) làm danh sách model. Khi merge 169/170, MODELMGR tự chuyển sang registry lõi.' };
    return { source: 'none', present: false, note: 'Không có registry nào nạp trong trang — chưa liệt kê được model.' };
  }

  /* Ánh xạ adapter 113 → capability (dựa trên kind/detail đã ghi trong 113). */
  const ADAPTER_CAPS = {
    text_llm: ['text-to-motion'],
    image_pose: ['image-to-pose', 'pose-estimation', 'vision'],
    video_pose: ['video-to-motion', 'pose-estimation', 'vision'],
    motion_gen: ['text-to-motion', 'diffusion', 'motion-prediction'],
    motion_retarget: ['retargeting'],
    motion_cleanup: ['inbetweening', 'motion-prediction'],
  };
  const ADAPTER_LOCAL_CLOUD = {
    text_llm: 'cloud (cần API key)', motion_gen: 'cloud (cần API key)',
    image_pose: 'local (MediaPipe trong trình duyệt)', video_pose: 'local (MediaPipe trong trình duyệt)',
    motion_retarget: 'local (solver SOLVE)', motion_cleanup: 'local (thuật toán Hampel + làm mượt)',
  };
  const ADAPTER_IO = {
    text_llm: { input: 'text (prompt)', output: 'ý định chuyển động (intent)' },
    image_pose: { input: 'image (png/jpg)', output: 'keypoints 2D/3D' },
    video_pose: { input: 'video/webcam', output: 'motion 3D (BVH/FBX)' },
    motion_gen: { input: 'text (prompt)', output: 'clip animation (FBX/GLB/BVH)' },
    motion_retarget: { input: 'clip + skeleton đích', output: 'clip đã retarget' },
    motion_cleanup: { input: 'clip thô', output: 'clip đã làm sạch' },
  };

  function fromAiprovider() {
    const AP = has('AIPROVIDER');
    return AP.listAdapters().map(a => ({
      id: a.id, name: a.label, provider: a.id === 'text_llm' || a.id === 'motion_gen' ? 'Chưa chọn provider (cần API key)' : 'Local / MediaPipe',
      version: 'chưa có dữ liệu', kind: a.kind, capabilities: ADAPTER_CAPS[a.id] || [],
      inputFormat: (ADAPTER_IO[a.id] || {}).input || 'chưa có dữ liệu',
      outputFormat: (ADAPTER_IO[a.id] || {}).output || 'chưa có dữ liệu',
      limits: a.detail || 'chưa có dữ liệu',
      status: a.status === 'connected' ? 'connected' : (a.status === 'not_supported' ? 'not-supported' : 'not-connected'),
      statusLabel: a.statusVi, connected: a.status === 'connected',
      inferenceMs: null, inferenceNote: 'chưa đo — model chưa kết nối nên không có inference thật để đo',
      memoryMB: null, memoryNote: 'chưa có dữ liệu',
      localOrCloud: ADAPTER_LOCAL_CLOUD[a.id] || 'chưa có dữ liệu',
      apiKeyConfigured: sessionKeys.has(a.id), keyStored: 'never',
      setupGuide: a.detail + ' Xem Model Manager UI để cấu hình.',
      registry: 'aiprovider-113-fallback',
    }));
  }

  function fromModelRegistry() {
    const MR = has('MODELREGISTRY');
    return MR.listBackends().map(d => {
      let bench = null;
      try { if (typeof MR.benchmarkSummary === 'function') bench = MR.benchmarkSummary(d.id); } catch (e) { bench = null; }
      let mem = null;
      try { if (typeof MR.estimateMemory === 'function') { const m = MR.estimateMemory(d.id); if (m && m.ok) mem = m; } } catch (e) { mem = null; }
      const caps = [];
      if (/pose-3d|pose-2d/.test(d.kind || '')) caps.push('pose-estimation');
      if (d.kind === 'pose-3d') caps.push('video-to-motion', 'image-to-pose');
      if (d.kind === 'pose-2d') caps.push('image-to-pose', 'vision');
      if (d.kind === 'mesh-3d') caps.push('image-to-pose', 'vision');
      caps.push('local-cloud');
      return {
        id: d.id, name: d.label, provider: d.provider, version: d.version, kind: d.kind,
        capabilities: caps,
        inputFormat: d.kind === 'pose-3d' ? 'video/image → world landmarks' : (d.kind === 'mesh-3d' ? 'image/video → tham số thân SMPL' : 'image/video → keypoints 2D'),
        outputFormat: d.output || 'chưa có dữ liệu',
        limits: 'keypoints: ' + (d.keypoints != null ? d.keypoints : 'chưa có dữ liệu') + ' · implemented: ' + (d.implemented ? 'có code inference' : 'CHƯA có code inference'),
        status: d.status, statusLabel: d.statusLabel, connected: !!d.connected,
        inferenceMs: (bench && bench.summary && bench.summary.mean != null) ? bench.summary.mean : null,
        inferenceNote: (bench && bench.summary) ? ('đo thật ' + bench.runs + ' lần chạy') : 'chưa đo — chưa chạy benchmark thật',
        memoryMB: (d.modelSizeMB != null ? d.modelSizeMB : (mem && mem.modelSizeMB != null ? mem.modelSizeMB : null)),
        memoryNote: d.modelSizeMB != null ? 'đo bằng HEAD content-length' : 'chưa có dữ liệu',
        localOrCloud: d.implemented ? 'local (chạy trong trình duyệt)' : 'chưa có dữ liệu',
        apiKeyConfigured: sessionKeys.has(d.id), keyStored: 'never',
        setupGuide: (d.setupSteps || []).join('\n') || 'chưa có dữ liệu',
        registry: 'modelregistry-169',
      };
    });
  }

  function listModels() {
    const src = registrySource();
    if (src.source === 'modelregistry-169') return { ok: true, registry: src.source, models: fromModelRegistry(), note: src.note };
    if (src.source === 'aiprovider-113-fallback') return { ok: true, registry: src.source, models: fromAiprovider(), note: src.note };
    return { ok: false, registry: 'none', models: [], error: src.note };
  }

  function getModel(id) {
    const l = listModels();
    const m = (l.models || []).find(x => x.id === id);
    if (!m) return { ok: false, error: 'Không có model "' + id + '" (có: ' + (l.models || []).map(x => x.id).join(', ') + ')' };
    return { ok: true, model: m };
  }

  function statusSummary() {
    const l = listModels();
    const ms = l.models || [];
    return { ok: l.ok, registry: l.registry, total: ms.length,
      connected: ms.filter(m => m.connected).length,
      notConnected: ms.filter(m => m.status === 'not-connected').length,
      notSupported: ms.filter(m => m.status === 'not-supported').length,
      note: 'HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI.' };
  }

  async function testConnection(id) {
    const g = getModel(id);
    if (!g.ok) return g;
    const MR = has('MODELREGISTRY');
    if (MR && typeof MR.checkBackend === 'function') {
      try { const r = await MR.checkBackend(id); return { ok: true, id, via: 'modelregistry-169', result: r }; }
      catch (e) { return { ok: false, id, error: 'checkBackend lỗi: ' + e.message }; }
    }
    const AP = has('AIPROVIDER');
    if (AP && typeof AP.request === 'function') {
      const r = AP.request(id, { test: true });
      return { ok: false, id, via: 'aiprovider-113-fallback', status: r.status, statusLabel: r.statusVi,
        error: r.error, fallback: r.fallback,
        note: 'Registry 169/170 chưa có trong vòng này nên test kết nối chỉ trả trạng thái thật từ AIPROVIDER — không giả lập kiểm tra mạng.' };
    }
    return { ok: false, id, error: 'Không có registry/provider nào để kiểm tra kết nối.' };
  }

  async function benchmark(id, items, inferFn) {
    const g = getModel(id);
    if (!g.ok) return g;
    const MR = has('MODELREGISTRY');
    if (MR && typeof MR.benchmark === 'function') {
      try { return await MR.benchmark(id, items, inferFn); }
      catch (e) { return { ok: false, id, error: 'benchmark lỗi: ' + e.message }; }
    }
    return { ok: false, id, error: 'Không benchmark được — model "' + id + '" chưa CONNECTED và registry 169/170 chưa có trong vòng này. Benchmark chỉ chạy trên inference thật, không đo giả.' };
  }

  /* Key chỉ giữ trong RAM phiên — không ghi file/localStorage/log, không trả lại giá trị. */
  function configureKey(id, key) {
    const g = getModel(id);
    if (!g.ok) return g;
    if (typeof key !== 'string' || !key.trim()) return { ok: false, id, error: 'Key rỗng — nhập key thật vào ô cấu hình.' };
    sessionKeys.add(id);
    return { ok: true, id, apiKeyConfigured: true, keyStored: 'session-memory-only',
      note: 'Key chỉ giữ trong RAM của phiên này (không ghi file/localStorage/log, không hiện lại giá trị). Tải lại trang là mất — khi có connector flow của Muse thì đổi sang flow đó, không dùng cách này lâu dài.' };
  }
  function clearKey(id) {
    const had = sessionKeys.delete(id);
    return { ok: true, id, cleared: had, apiKeyConfigured: false, note: had ? 'Đã xoá key khỏi RAM phiên.' : 'Không có key nào trong RAM cho model này.' };
  }
  function hasKey(id) { return sessionKeys.has(id); }

  function setupGuide(id) {
    const g = getModel(id);
    if (!g.ok) return g;
    const MR = has('MODELREGISTRY');
    if (MR && typeof MR.setupGuide === 'function') {
      try { return MR.setupGuide(id); } catch (e) { /* rơi xuống fallback */ }
    }
    return { ok: true, id, label: g.model.name, provider: g.model.provider, version: g.model.version,
      steps: [g.model.setupGuide, 'Khi có key/model thật: cấu hình qua connector flow của Muse (không dán key vào code/file).'],
      note: 'Hướng dẫn từ AIPROVIDER 113 (fallback) — registry 169/170 chưa merge nên chưa có setupSteps đầy đủ.' };
  }

  function selfCheck() {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const src = registrySource();
    row('0 · registry source xác định được', src.source !== 'none', src.source, src.note);
    const l = listModels();
    row('1 · liệt kê được model', l.ok && l.models.length >= 6, l.ok ? l.models.length + ' model' : (l.error || ''), 'fallback AIPROVIDER = 6 adapter; registry 169 = 6 backend');
    if (!l.ok || !l.models.length) {
      row('2 · 0 model CONNECTED (trung thực)', false, 'không liệt kê được model', 'không có registry/provider nào nạp — xem registrySource');
      const pass = checks.filter(c => c.st === 'PASS').length;
      return { pass, fail: checks.length - pass, total: checks.length, checks };
    }
    const sum = statusSummary();
    row('2 · 0 model CONNECTED (trung thực)', sum.connected === 0, sum.connected + ' connected / ' + sum.total, 'hiện không có model AI nào được kết nối');
    row('3 · mọi model đều có trạng thái + hướng dẫn cấu hình', l.models.every(m => m.statusLabel && m.setupGuide), l.models.length + ' model', 'không model nào thiếu status/setupGuide');
    row('4 · mọi model đều ghi rõ inference chưa đo khi chưa kết nối', l.models.every(m => m.connected || m.inferenceMs == null), 'inferenceMs=null cho ' + l.models.filter(m => !m.connected).length + ' model chưa kết nối', 'không đo giả');
    row('5 · không model nào claim đã cấu hình key', l.models.every(m => m.apiKeyConfigured === false && m.keyStored === 'never'), '0 key đã cấu hình', 'key không ghi vào code/file/log');
    const k = configureKey(l.models[0].id, 'sk-test-fake-key');
    row('6 · configureKey chỉ giữ RAM phiên, không trả lại giá trị', k.ok && k.keyStored === 'session-memory-only' && !('key' in k) && !JSON.stringify(k).includes('sk-test-fake-key'), k.keyStored, 'giá trị key không xuất hiện trong kết quả trả về');
    const c = clearKey(l.models[0].id);
    row('7 · clearKey xoá key khỏi RAM', c.ok && c.cleared === true && !hasKey(l.models[0].id), 'cleared=' + c.cleared, 'sau clear, hasKey=false');
    const g = getModel('khong-co-model-nay');
    row('8 · model không tồn tại báo lỗi rõ, không bịa', g.ok === false && /Không có model/.test(g.error), g.error || '', '');
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { VERSION, CAPABILITIES, registrySource, listModels, getModel, statusSummary,
    testConnection, benchmark, configureKey, clearKey, hasKey, setupGuide, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MODELMGR = MODELMGR;
