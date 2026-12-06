"use strict";
/* ===================================================================================
   311_layer_contract.js — 5-LAYER ARCHITECTURE CONTRACT §24 (Đội 2 — vòng MASTER)
   Contract/interface kiểm tra được giữa 5 lớp:
     L1 Cascadeur native · L2 AI Extension · L3 Python Backend · L4 Data Pipeline · L5 Game Runtime
   Mỗi lớp khai báo capability thật kèm verified/unverified + evidence; version check;
   fallback khi AI service mất kết nối; logging + recovery.
   QUY TẮC: chỉ dùng API Cascadeur ĐÃ XÁC MINH — trang này là web app, KHÔNG gọi
   Cascadeur desktop API (trao đổi qua file FBX/GLB/BVH); không có API phù hợp thì
   dùng file exchange/bán tự động; KHÔNG điều khiển UI bằng tọa độ chuột cố định;
   không ghi đè file gốc.
   Logic thuần, KHÔNG chạm DOM — chạy được bằng Node. Đăng ký window.BVHAPP.ARCH5.
   =================================================================================== */
const ARCH5 = (() => {
  const VERSION = '311-arch5-1.0';
  const has = n => { try { return new Function('return typeof ' + n + ' !== "undefined" ? ' + n + ' : undefined')(); } catch (e) { return undefined; } };
  const BVHAPP = () => { try { return (typeof window !== 'undefined' && window.BVHAPP) ? window.BVHAPP : null; } catch (e) { return null; } };

  const LAYERS = [
    { id: 'L1', key: 'cascadeur-native', name: 'L1 · Cascadeur Native',
      role: 'Chỉnh sửa animation trong Cascadeur (desktop) — vai trò chỉnh sửa, không phải AI.',
      version: 'chưa xác minh',
      capabilities: [
        { id: 'native-edit', label: 'Chỉnh sửa animation native', verified: false,
          evidence: 'Trang CaRong là web app — KHÔNG gọi Cascadeur desktop API (không có API công khai nào được xác minh trong repo). Trao đổi với Cascadeur qua file FBX/GLB/BVH (xuất từ 109/05/03, nhập lại Blender 16/16 PASS theo audit).' },
        { id: 'native-ikfk', label: 'IK/FK + physics-based posing', verified: false,
          evidence: 'Chỉ có bản re-implement local trong trang (98_cascadeur.js, 70–93 IK/FK V9) — KHÔNG phải API Cascadeur thật, ghi rõ là re-implement.' },
      ],
      fallback: 'Không có API Cascadeur → file exchange (xuất FBX/GLB/BVH, sửa trong Cascadeur desktop, nhập lại). Bán tự động, không điều khiển UI bằng tọa độ chuột.' },
    { id: 'L2', key: 'ai-extension', name: 'L2 · AI Extension (trang CaRong)',
      role: 'Extension JS trong trang: Copilot, Model Manager, generator procedural, QA.',
      version: '281/283/311-1.0 + base 94–160',
      capabilities: [
        { id: 'copilot', label: 'AI Core / Copilot đọc context thật', verified: true, evidence: 'AICORE 281 — BVHAPP.AICORE, selfCheck 14 check (fixture 33 xương + 1 clip).', key: 'AICORE' },
        { id: 'modelmgr', label: 'Model Manager UI + registry interface', verified: true, evidence: 'MODELMGR 283 — BVHAPP.MODELMGR, nối MODELREGISTRY 169/170 hoặc fallback AIPROVIDER 113.', key: 'MODELMGR' },
        { id: 'textgen', label: 'Text-to-Motion procedural', verified: true, evidence: 'AIGEN 113 — 23 loại, via procedural, AIPROVIDER 0 connected.', key: 'AIGEN' },
        { id: 'assistant', label: 'AI Assistant lệnh local thật', verified: true, evidence: 'AI_ASSISTANT 115 — 9+ lệnh, snapshot/restore.', key: 'AI_ASSISTANT' },
        { id: 'director', label: 'Animation Director (§17)', verified: false, evidence: 'DIRECTOR 287/288 thuộc Đội 4 — chưa có trong vòng này; AICORE chỉ nối interface.', key: 'DIRECTOR' },
      ],
      fallback: 'Mọi "AI" ở L2 đều có fallback procedural/local ghi rõ — không giả lập model.' },
    { id: 'L3', key: 'python-backend', name: 'L3 · Python Backend',
      role: 'Kiểm tra/QA bằng Python thật (RigClaude) + script Blender — KHÔNG có server.',
      version: 'RigClaude 730 luật / 53 nhóm',
      capabilities: [
        { id: 'rigclaude', label: 'RigClaude 730 luật chẩn đoán', verified: false,
          evidence: 'Chưa xác minh live trong trang này — luật chạy bằng CPython 3.12.3 trên VM / Pyodide 0.26.4 qua RigPython.html (theo audit testlab §2); trang tĩnh KHÔNG có FastAPI server (đúng thiết kế).' },
        { id: 'pytest', label: 'pytest / pytest-html / OpenCV / trimesh', verified: false,
          evidence: 'Chỉ có dạng script rời trong repo, chưa có runner thống nhất trong trang.' },
        { id: 'blender-verify', label: 'Blender reimport verify (G4)', verified: false,
          evidence: 'Chạy offline trên VM (Blender headless), không chạy trong trình duyệt — kết quả ghi trong báo cáo, không claim live.' },
      ],
      fallback: 'Không có Python live → dùng test JS trong trang (127_qatest.js, 201_testlab.js) và báo cáo VM đã chạy trước, ghi rõ origin: vm-cpython.' },
    { id: 'L4', key: 'data-pipeline', name: 'L4 · Data Pipeline',
      role: 'Trao đổi dữ liệu giữa các lớp bằng file: FBX/GLB/BVH/JSON — không ghi đè file gốc.',
      version: 'FBX 7.4 binary · glTF 2.0 · BVH · project JSON',
      capabilities: [
        { id: 'export', label: 'Export FBX/GLB/BVH + preset 6 đích', verified: true, evidence: 'EXPORTX 109 — preset blender/unity/unreal/threejs/godot/pixijs; FBX writer 05_fbx.js; GLB packer 03_gltf.js.', key: 'EXPORTX' },
        { id: 'fps-fix', label: 'FBX giữ FPS gốc (fix T17)', verified: false, evidence: 'Fix đã có ở videomocap (05_fbx.js TimeMode + 173/174) nhưng CHƯA nối loader vòng này — FBX hiện vẫn ép 30 fps khi xuất từ trang aistudio.' },
        { id: 'project-save', label: 'Project save/autosave/version', verified: true, evidence: 'CORE 117 — serialize/deserialize + version history 10 bản.', key: 'CORE' },
        { id: 'alembic-usd', label: 'Xuất Alembic / USD', verified: false, evidence: 'NOT SUPPORTED — 109 exportUSD() trả CHƯA CÓ, không giả vờ (AUDIT §22).' },
      ],
      fallback: 'Writer chưa có (Alembic/USD) → xuất FBX/GLB rồi convert offline bằng Blender; không nhét event tùy chỉnh vào FBX (ghi rõ giới hạn).' },
    { id: 'L5', key: 'game-runtime', name: 'L5 · Game Runtime',
      role: 'Chạy animation trong game/runtime thật (Three.js / Unity / Unreal).',
      version: 'chưa xác minh',
      capabilities: [
        { id: 'threejs-runtime', label: 'Three.js AnimationMixer + GLTFLoader', verified: false,
          evidence: 'Viewport trang là renderer WebGL2 tự viết — 0 AnimationMixer, 0 GLTFLoader (audit videomocap §18). Three.js runtime chỉ có QA harness 171/172 ở videomocap, chưa nối loader.' },
        { id: 'unity-unreal', label: 'Unity / Unreal import', verified: false,
          evidence: 'Chưa kiểm trong Unity/Unreal GUI — chỉ có Blender reimport headless 16/16 PASS (theo audit §22).' },
      ],
      fallback: 'Không có runtime thật trong trang → kiểm bằng Blender reimport + QA harness 171/172 (khi nối loader); không claim "chạy được trong game" khi chưa kiểm.' },
  ];

  const INTERFACES = [
    { from: 'L2', to: 'L1', name: 'L2→L1: xuất clip sang Cascadeur', transport: 'file FBX/GLB/BVH (xuất tay, mở trong Cascadeur desktop)', check: () => !!BVHAPP() && !!BVHAPP().EXPORTX },
    { from: 'L1', to: 'L2', name: 'L1→L2: nhập clip đã sửa từ Cascadeur', transport: 'file FBX/GLB/BVH (nhập tay qua tab Import)', check: () => true /* import tay qua UI có sẵn, không có API tự động */ },
    { from: 'L2', to: 'L3', name: 'L2→L3: gửi clip/project sang Python QA', transport: 'file JSON/project bundle + chạy RigClaude offline (không có HTTP API)', check: () => !!BVHAPP() && (!!BVHAPP().QATEST || !!BVHAPP().TESTLAB) },
    { from: 'L3', to: 'L2', name: 'L3→L2: trả báo cáo QA về trang', transport: 'import báo cáo JSON (origin: vm-cpython) qua testlab 201', check: () => !!BVHAPP() && !!BVHAPP().TESTLAB },
    { from: 'L2', to: 'L4', name: 'L2→L4: export qua preset', transport: 'EXPORTX 109 (FBX/GLB/BVH/animjson)', check: () => !!BVHAPP() && !!BVHAPP().EXPORTX },
    { from: 'L4', to: 'L5', name: 'L4→L5: GLB/FBX vào game runtime', transport: 'file GLB/FBX — runtime thật chưa kiểm (Three.js AnimationMixer thiếu)', check: () => false },
    { from: 'L2', to: 'L5', name: 'L2→L5: preview trong viewport', transport: 'renderer WebGL2 tự viết (không phải Three.js)', check: () => !!BVHAPP() && !!BVHAPP().VIEWPORTPRO },
    { from: 'L4', to: 'L3', name: 'L4→L3: project bundle sang Python verify', transport: 'file .carong.json / FBX — G4 verify export chạy Blender offline', check: () => !!BVHAPP() && !!BVHAPP().CORE },
  ];

  const FALLBACKS = [
    { service: 'Text-to-Motion (model AI)', whenDown: 'model_gen NOT CONNECTED', fallback: 'AIGEN Procedural Generator 113 (bảng tư thế, ghi rõ procedural)', engine: 'AIGEN' },
    { service: 'Video Pose Estimation (MediaPipe)', whenDown: 'CDN/model không tới được', fallback: 'KHÔNG CÓ fallback tự động — dùng clip procedural (113/159) hoặc import BVH có sẵn; ghi NOT TESTED', engine: 'MOCAPX' },
    { service: 'Image-to-Pose', whenDown: 'chưa có model pose-estimation ảnh', fallback: 'Pose Library 27 preset + AutoPose 149 (chọn tay, không ước lượng từ ảnh)', engine: 'POSELIB' },
    { service: 'Python QA (RigClaude)', whenDown: 'không có Python live trong trang', fallback: 'Test JS trong trang (127/201) + báo cáo VM đã chạy (origin: vm-cpython)', engine: 'QATEST/TESTLAB' },
    { service: 'Three.js runtime', whenDown: '0 AnimationMixer trong viewport', fallback: 'Renderer WebGL2 tự viết để preview + Blender reimport để verify file', engine: 'VIEWPORTPRO' },
    { service: 'AI service bất kỳ (cloud)', whenDown: 'mất mạng / hết key / service lỗi', fallback: 'Mọi tính năng đều chạy local/procedural — không tính năng nào bắt buộc phải có cloud mới dùng được', engine: 'AICORE' },
  ];

  function layerStatus() {
    const A = BVHAPP();
    return LAYERS.map(L => {
      const caps = L.capabilities.map(c => {
        let live = c.verified;
        if (c.key) live = !!(A && A[c.key]);
        return { id: c.id, label: c.label, verified: live, evidence: c.evidence + (c.key ? (' [key BVHAPP.' + c.key + ': ' + (A && A[c.key] ? 'CÓ' : 'CHƯA CÓ') + ']') : '') };
      });
      const verifiedCount = caps.filter(c => c.verified).length;
      return { id: L.id, key: L.key, name: L.name, role: L.role, version: L.version,
        capabilities: caps, verifiedCount, totalCount: caps.length, fallback: L.fallback };
    });
  }

  function checkVersions() {
    return layerStatus().map(L => ({ layer: L.id + ' ' + L.name, version: L.version,
      checked: L.verifiedCount + '/' + L.totalCount + ' capability verified',
      ok: L.verifiedCount === L.totalCount, detail: L.verifiedCount < L.totalCount ? 'Còn capability unverified — xem evidence từng mục.' : 'Mọi capability đã verified.' }));
  }

  function interfaceCheck() {
    return INTERFACES.map(i => {
      let ok = false, detail = '';
      try { ok = !!i.check(); } catch (e) { ok = false; detail = 'check lỗi: ' + e.message; }
      return { from: i.from, to: i.to, name: i.name, transport: i.transport, verified: ok,
        evidence: ok ? 'Endpoint local có mặt.' : 'Chưa verified — ' + (detail || 'endpoint/runtime thật chưa có trong trang này.') };
    });
  }

  function fallbackFor(service) {
    const f = FALLBACKS.find(x => x.service === service || x.service.toLowerCase().indexOf(service.toLowerCase()) >= 0);
    if (!f) return { ok: false, error: 'Không có fallback định nghĩa cho service "' + service + '" (có: ' + FALLBACKS.map(x => x.service).join(', ') + ')' };
    return { ok: true, service: f.service, whenDown: f.whenDown, fallback: f.fallback, engine: f.engine };
  }

  /* Logging: ring buffer trong RAM (tối đa 200 mục), không ghi file. */
  const LOG_MAX = 200;
  const _log = [];
  function logEvent(event, detail) {
    const entry = { t: new Date().toISOString(), event: String(event), detail: detail != null ? String(detail) : '' };
    _log.push(entry);
    if (_log.length > LOG_MAX) _log.splice(0, _log.length - LOG_MAX);
    return entry;
  }
  function getLog() { return _log.slice(); }
  function clearLog() { const n = _log.length; _log.length = 0; return { cleared: n }; }

  function recover() {
    const CORE = has('CORE');
    if (CORE && typeof CORE.loadAutosave === 'function') {
      try { const r = CORE.loadAutosave(); return { ok: !!r.ok, via: 'CORE.loadAutosave', result: r }; }
      catch (e) { return { ok: false, via: 'CORE.loadAutosave', error: e.message }; }
    }
    if (CORE) return { ok: false, via: 'CORE', error: 'CORE đã nạp nhưng không có API loadAutosave — recovery bằng tay: File → mở file .carong.json đã lưu gần nhất (autosave trong CORE version history, tối đa 10 bản).' };
    return { ok: false, via: 'none', error: 'Không có CORE (117) trong trang — không recovery tự động được. Mở lại file project đã lưu.' };
  }

  function validateContract() {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const layers = layerStatus();
    layers.forEach(L => row(L.id + ' ' + L.key + ': capability verified',
      L.verifiedCount > 0, L.verifiedCount + '/' + L.totalCount + ' verified', L.verifiedCount < L.totalCount ? 'Còn unverified — xem evidence (không claim đủ).' : 'Đủ.'));
    const ifs = interfaceCheck();
    ifs.forEach(i => row('interface ' + i.name, i.verified, i.verified ? 'verified' : 'UNVERIFIED', i.evidence));
    FALLBACKS.forEach(f => row('fallback: ' + f.service, !!f.fallback, f.fallback.slice(0, 60) + '…', ''));
    row('log ring buffer hoạt động', (() => { logEvent('selfcheck', 'test'); return getLog().length > 0; })(), getLog().length + ' mục', 'tối đa ' + LOG_MAX);
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, total: checks.length, checks, layers, interfaces: ifs };
  }

  function selfCheck() {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    row('0 · đủ 5 lớp L1–L5', LAYERS.length === 5, LAYERS.map(l => l.id).join(','), '');
    row('1 · L1 ghi rõ KHÔNG gọi Cascadeur desktop API', /KHÔNG gọi Cascadeur desktop API/.test(LAYERS[0].capabilities[0].evidence), 'file exchange', 'không claim API chưa xác minh');
    row('2 · L5 ghi rõ 0 AnimationMixer (viewport WebGL2 tự viết)', /0 AnimationMixer/.test(LAYERS[4].capabilities[0].evidence), 'NOT SUPPORTED', 'không claim runtime thật');
    row('3 · L3 ghi rõ KHÔNG có FastAPI server', /KHÔNG có FastAPI server/.test(LAYERS[2].capabilities[0].evidence), 'script offline', 'đúng thiết kế trang tĩnh');
    row('4 · đủ 8 interface liên lớp', INTERFACES.length === 8, INTERFACES.length + ' interface', 'L2→L1, L1→L2, L2→L3, L3→L2, L2→L4, L4→L5, L2→L5, L4→L3');
    row('5 · interface L4→L5 (GLB vào runtime thật) = UNVERIFIED', interfaceCheck().find(i => i.from === 'L4' && i.to === 'L5').verified === false, 'UNVERIFIED', 'không claim chạy được trong game khi chưa kiểm');
    const fb = fallbackFor('Text-to-Motion');
    row('6 · fallback Text-to-Motion → AIGEN procedural', fb.ok && /AIGEN Procedural/.test(fb.fallback), fb.fallback || '', '');
    const fb2 = fallbackFor('dich-vu-khong-co');
    row('7 · service không có fallback → báo lỗi rõ', fb2.ok === false, fb2.error || '', '');
    const rec = recover();
    row('8 · recover() không bịa kết quả khi thiếu CORE', typeof rec.ok === 'boolean' && (rec.ok || /không|Không/.test(rec.error || '')), rec.via, rec.error || 'ok');
    logEvent('arch5-selfcheck', 'pass pending');
    row('9 · log ring buffer ghi được', getLog().length > 0, getLog().length + ' mục', 'tối đa ' + LOG_MAX);
    const v = checkVersions();
    row('10 · checkVersions trả đủ 5 lớp', v.length === 5, v.length + ' lớp', v.map(x => x.layer.split(' ')[0] + ':' + x.checked).join(' '));
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { VERSION, LAYERS, INTERFACES, FALLBACKS, layerStatus, checkVersions, interfaceCheck,
    fallbackFor, logEvent, getLog, clearLog, recover, validateContract, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.ARCH5 = ARCH5;
