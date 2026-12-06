"use strict";
/* ===================================================================================
   307_aistudio_ui.js — AI STUDIO UI CORE (§23) — Đội 7, vòng MASTER 'CASCADEUR AI STUDIO'
   Module AISTUDIOUI — logic thuần, KHÔNG chạm DOM, KHÔNG sửa CSS/layout.
   Vòng layout owns CSS/viewport (00_shell.css + .cr-bottom/.cr-left/aside) — module này
   CHỈ đăng ký trạng thái + mount point qua JS (theo audit §23 + §6):
     · Layout model 4 vùng: Left (project/assets) / Center (viewport) / Right (AI Studio)
       / Bottom (timeline) — mô tả vùng + module nào mount ở đâu, không đổi DOM.
     · Sub-window registry: 10 cửa sổ phụ của spec §23. Cửa sổ nào nối tới vòng chưa
       giao (videomocap/aigen/testlab/master-301/283) thì status = 'pending:<vòng>' và
       UI 308 hiển thị "đang phát triển ở vòng X" thay vì nút chết — KHÔNG mở cửa rỗng.
     · Workspace presets: Default / Animation / Mocap / QA / Export (tab mở + cửa sổ
       mở + bottom pane). Lưu localStorage khi có (guarded), fallback bộ nhớ.
     · Undo/Redo: CHỈ cho thao tác UI (mở/đóng/dock/di chuyển cửa sổ, đổi workspace) —
       undo animation/rig vẫn thuộc CORE (117) + QAREPAIR (129), không đụng.
     · Save/Autosave: trạng thái lưu project qua CORE ProjectManager khi có (117);
       khi chưa có project mở thì báo rõ, không giả vờ đã lưu.
   Trạng thái model AI: đọc AIPROVIDER (113) khi có — 6 adapter, 0 connected (audit §2.3).
   Mọi "AI" trong studio hiện là procedural/local, ghi rõ ở UI 308.
   =================================================================================== */
const AISTUDIOUI = (() => {
  const VERSION = '1.0-aistudio-307';
  const has = n => { try { switch (n) {
    case 'CORE': return typeof CORE !== 'undefined' ? CORE : undefined;
    case 'AIGEN': return typeof AIGEN !== 'undefined' ? AIGEN : undefined;
    case 'AI_ASSISTANT': return typeof AI_ASSISTANT !== 'undefined' ? AI_ASSISTANT : undefined;
    case 'AIPROVIDER': return typeof AIPROVIDER !== 'undefined' ? AIPROVIDER : undefined;
    case 'EXPORTX': return typeof EXPORTX !== 'undefined' ? EXPORTX : undefined;
    case 'EXPORTPRESET': return typeof EXPORTPRESET !== 'undefined' ? EXPORTPRESET : undefined;
    case 'ACCURIG': return typeof ACCURIG !== 'undefined' ? ACCURIG : undefined;
    case 'CASCADEUR': return typeof CASCADEUR !== 'undefined' ? CASCADEUR : undefined;
    case 'QAREPAIR': return typeof QAREPAIR !== 'undefined' ? QAREPAIR : undefined;
    case 'QATEST': return typeof QATEST !== 'undefined' ? QATEST : undefined;
    case 'TESTLAB': return typeof TESTLAB !== 'undefined' ? TESTLAB : undefined;
    case 'VIDEOMOCAP': return typeof VIDEOMOCAP !== 'undefined' ? VIDEOMOCAP : undefined;
    case 'ANALYZER': return typeof ANALYZER !== 'undefined' ? ANALYZER : undefined;
    case 'SECONDARY': return typeof SECONDARY !== 'undefined' ? SECONDARY : undefined;
    case 'FRAMEANALYZER': return typeof FRAMEANALYZER !== 'undefined' ? FRAMEANALYZER : undefined;
    case 'BATCHFACTORY': return typeof BATCHFACTORY !== 'undefined' ? BATCHFACTORY : undefined;
    case 'MODELMGR': return typeof MODELMGR !== 'undefined' ? MODELMGR : undefined;
    case 'VIDEOIMPORT': return typeof VIDEOIMPORT !== 'undefined' ? VIDEOIMPORT : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const LS_KEY = 'carong.aistudio.workspace.v1';
  const store = (() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('__carong_probe__', '1');
        localStorage.removeItem('__carong_probe__');
        return { get: k => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v),
          del: k => localStorage.removeItem(k), kind: 'localStorage' };
      }
    } catch (e) { /* localStorage không dùng được (Node / private mode) → bộ nhớ */ }
    const mem = {};
    return { get: k => (k in mem ? mem[k] : null), set: (k, v) => { mem[k] = v; },
      del: k => { delete mem[k]; }, kind: 'memory' };
  })();

  /* ================= 1 · LAYOUT MODEL 4 VÙNG (§23) ================= */
  /* Mô tả, không đổi DOM. Vòng layout owns CSS; nếu layout đổi id/class thì đổi bảng này. */
  const LAYOUT = {
    left: { id: 'crLeft', label: 'Left — Project / Assets', mount: '#crLeft',
      contains: ['project tree (CORE 117)', 'skeleton tree', 'assets / samples'],
      owner: 'shell (CaRong.html:82) — layout round owns CSS' },
    center: { id: 'viewport', label: 'Center — Viewport 3D', mount: '#viewport',
      contains: ['renderer WebGL2 tự viết (08_render)', 'skeleton overlay', 'trajectory/ghost'],
      owner: 'VIEWPORTPRO (101/102) — KHÔNG đổi sang Three.js thật (audit §24)' },
    right: { id: 'aistudio', label: 'Right — AI Studio panel', mount: '#p-aistudio (tab 🤖 AI Studio, 308)',
      contains: ['assistant', 'text-to-motion', 'video-to-motion', 'image-to-pose', 'auto rig',
        'motion repair', 'retarget', 'model manager', 'generation settings'],
      owner: 'AISTUDIOUI (307/308) — thêm tab/pane mới, không phá tab hiện có' },
    bottom: { id: 'crBottom', label: 'Bottom — Timeline', mount: '#crBottom',
      contains: ['timeline (103/104)', 'dope sheet', 'graph editor'],
      owner: 'TIMELINE (103/104) — layout round sửa overlap .cr-bottom 2213px' },
  };
  function layoutModel() { return JSON.parse(JSON.stringify(LAYOUT)); }

  /* ================= 2 · SUB-WINDOW REGISTRY (10 cửa sổ phụ §23) ================= */
  /* status: 'live' = có module thật đã nối loader trong thư mục này;
     'pending:<vòng>' = chờ vòng khác giao / chờ loader — UI hiển thị trạng thái, không nút chết.
     Đối chiếu audit §2/§4 (trạng thái đo 2026-12-06 ~04:45). */
  const SUBWINDOWS = {
    prompt_editor: { id: 'prompt_editor', label: 'Prompt Editor', status: 'live',
      module: 'AIGEN (113/114)', tab: 'aigen',
      note: 'Soạn prompt text-to-motion (23 loại, 21 có bảng tư thế — 113). Sinh procedural, ghi rõ procedural; model thật NOT CONNECTED (AIPROVIDER 0/6).' },
    generation_queue: { id: 'generation_queue', label: 'Generation Queue', status: 'pending:aigen-batch',
      module: 'BATCHFACTORY (303/304, master) + AIGEN', tab: null,
      note: 'Đang phát triển ở vòng MASTER (303/304 Batch Factory) — queue manager pending/processing/completed/failed chưa có code trong thư mục này. Không mở cửa rỗng.' },
    motion_comparison: { id: 'motion_comparison', label: 'Motion Comparison', status: 'pending:master-301',
      module: 'FRAMEANALYZER (301/302, master)', tab: null,
      note: 'Đang phát triển ở vòng MASTER (301/302 Frame Analyzer) — compare before/after + staged repair flow chưa có code. Tạm dùng QAREPAIR retest (129) ở tab QA.' },
    video_mocap_studio: { id: 'video_mocap_studio', label: 'Video Mocap Studio', status: 'pending:videomocap-loader',
      module: 'VIDEOMOCAP (135/136) + VIDEOIMPORT (161/162)', tab: 'mocapx',
      note: 'Đang phát triển ở vòng videomocap: code 161–182 đã build (10.269 dòng, node --check 20/20) nhưng CHƯA nối loader trong thư mục này — interface chưa live cho tới khi merge bước 3.' },
    rig_analysis: { id: 'rig_analysis', label: 'Rig Analysis', status: 'live',
      module: 'ANALYZER (119/120) + ACCURIG (96/97)', tab: 'ai',
      note: 'Phân tích rig thật (hierarchy, ROM, weight). Mở tab Analyzer / AccuRIG.' },
    physics_analysis: { id: 'physics_analysis', label: 'Physics Analysis', status: 'live',
      module: 'CASCADEUR (98) + SECONDARY (111)', tab: 'physics',
      note: 'COM/balance (98) + spring/verlet (111) — phân tích gần đúng, KHÔNG mô phỏng vật lý thật (audit §8).' },
    frame_test_lab: { id: 'frame_test_lab', label: 'Frame Test Lab', status: 'pending:master-301',
      module: 'FRAMEANALYZER (301/302, master)', tab: null,
      note: 'Đang phát triển ở vòng MASTER (301/302) — báo cáo từng frame thống nhất + frame repair flow chưa có code. Tạm dùng QACAP (123) + QATEST (127) ở tab Kiểm thử.' },
    python_test_report: { id: 'python_test_report', label: 'Python Test Report', status: 'live',
      module: 'QATEST (127/128) + TESTLAB (201/202)', tab: 'test',
      note: 'Báo cáo RigClaude 730 luật (CPython/Pyodide) + Test Lab multi-pass. T17/T20 vẫn thiếu live cho tới khi nối 171/172/173/174 (merge bước 3–4).' },
    export_manager: { id: 'export_manager', label: 'Export Manager', status: 'live',
      module: 'EXPORTPRESET (305/306) + EXPORTX (109/110)', tab: 'exportpreset',
      note: 'Preset Blender/Three.js/Unity/Unreal/Generic + validation + metadata JSON. Alembic/USD/Spine/MP4: NOT SUPPORTED.' },
    model_settings: { id: 'model_settings', label: 'Model Settings', status: 'pending:master-283',
      module: 'MODELMGR (283/284, master)', tab: null,
      note: 'Đang phát triển ở vòng MASTER (283/284 Model Manager UI) — provider/version/limit/benchmark + test kết nối chưa có UI. Trạng thái adapter đọc trực tiếp từ AIPROVIDER (113): 6 adapter, 0 connected.' },
  };
  function listWindows() {
    return Object.values(SUBWINDOWS).map(w => ({ id: w.id, label: w.label, status: w.status,
      live: w.status === 'live', module: w.module, tab: w.tab, note: w.note }));
  }
  function windowStatus(id) {
    const w = SUBWINDOWS[id];
    if (!w) return { ok: false, error: 'Không có cửa sổ phụ: ' + id };
    const modLive = (() => {
      if (w.status !== 'live') return false;
      const key = (w.module.match(/^[A-Z_]+/) || [])[0];
      return key ? !!has(key) : true;
    })();
    return { ok: true, id: w.id, label: w.label, status: w.status,
      live: w.status === 'live', moduleLive: modLive,
      detail: w.status === 'live'
        ? (modLive ? 'Module đã nối, mở được.' : 'Khai live nhưng module chưa nạp trong phiên này — kiểm loader.')
        : 'Đang phát triển ở vòng ' + w.status.replace('pending:', '') + ' — ' + w.note };
  }
  /* Mở cửa sổ: live → {ok:true, action:'open'}; pending → {ok:false, status} để UI
     hiển thị trạng thái thay vì nút chết. KHÔNG bao giờ mở cửa rỗng. */
  function openWindow(id) {
    const s = windowStatus(id);
    if (!s.ok) return s;
    if (!s.live) return { ok: false, id, label: s.label, status: s.status,
      error: s.label + ': ' + s.detail };
    state.openWindows[id] = { openedAt: new Date().toISOString(), docked: state.openWindows[id] ? state.openWindows[id].docked : true };
    pushUiCommand({ label: 'Mở cửa sổ ' + s.label, do: () => { state.openWindows[id] = { openedAt: new Date().toISOString(), docked: true }; },
      undo: () => { delete state.openWindows[id]; } }, true);
    saveState();
    return { ok: true, id, label: s.label, status: 'live', tab: SUBWINDOWS[id].tab };
  }
  function closeWindow(id) {
    if (!state.openWindows[id]) return { ok: false, error: 'Cửa sổ chưa mở: ' + id };
    const label = (SUBWINDOWS[id] || {}).label || id;
    const prev = state.openWindows[id];
    delete state.openWindows[id];
    pushUiCommand({ label: 'Đóng cửa sổ ' + label,
      do: () => { delete state.openWindows[id]; },
      undo: () => { state.openWindows[id] = prev; } }, true);
    saveState();
    return { ok: true, id, label };
  }
  function toggleWindow(id) {
    return state.openWindows[id] ? closeWindow(id) : openWindow(id);
  }
  function setDocked(id, docked) {
    if (!state.openWindows[id]) return { ok: false, error: 'Cửa sổ chưa mở: ' + id };
    const prev = state.openWindows[id].docked;
    state.openWindows[id].docked = !!docked;
    pushUiCommand({ label: (docked ? 'Dock ' : 'Undock ') + ((SUBWINDOWS[id] || {}).label || id),
      do: () => { if (state.openWindows[id]) state.openWindows[id].docked = !!docked; },
      undo: () => { if (state.openWindows[id]) state.openWindows[id].docked = prev; } }, true);
    saveState();
    return { ok: true, id, docked: !!docked };
  }

  /* ================= 3 · AI STUDIO PANEL SECTIONS (Right) ================= */
  const SECTIONS = [
    { id: 'assistant', label: 'AI Assistant', module: 'AI_ASSISTANT (115/116)', status: 'live',
      note: 'Lệnh local thật (9 lệnh: cân bằng ZMP, jump, khử foot sliding…). Ghi rõ "trợ lý local, không phải AI".' },
    { id: 'text_to_motion', label: 'Text-to-Motion', module: 'AIGEN (113/114)', status: 'live',
      note: '23 loại procedural, 21 có bảng tư thế. Model thật NOT CONNECTED.' },
    { id: 'video_to_motion', label: 'Video-to-Motion', module: 'VIDEOMOCAP (135/136) + videomocap 161–182', status: 'pending:videomocap-loader',
      note: 'Code 161–182 đã build nhưng chưa nối loader — panel hiển thị trạng thái, không nút chết.' },
    { id: 'image_to_pose', label: 'Image-to-Pose', module: 'IMAGETOPOSE (299/300, master)', status: 'pending:master-299',
      note: 'Đang phát triển ở vòng MASTER (299/300) — estimator từ 1 ảnh + Pose Editor AI chưa có code.' },
    { id: 'auto_rig', label: 'Auto Rig', module: 'ACCURIG (96/97)', status: 'live',
      note: 'Auto-rig 1 click (Mixamo 41/64). Cửa duyệt propose→preview→approve là 285/286 (master, chưa build ở vòng này).' },
    { id: 'motion_repair', label: 'Motion Repair', module: 'QAREPAIR (129/130)', status: 'live',
      note: 'Repair + undo + retest. Staged flow 10 bước là 301/302 (master, pending).' },
    { id: 'retarget', label: 'Retarget', module: 'CASCADEUR (98) + MOCAPX (107) + profiles 181', status: 'live',
      note: 'Retarget v2 delta-from-rest + limb-length-aware. Profile 181 chưa nối loader.' },
    { id: 'model_manager', label: 'Model Manager', module: 'MODELMGR (283/284, master) + AIPROVIDER (113)', status: 'pending:master-283',
      note: 'UI quản lý model đang phát triển ở vòng MASTER (283/284). Trạng thái adapter hiện tại đọc từ AIPROVIDER: xem modelStatus().' },
    { id: 'generation_settings', label: 'Generation Settings', module: 'AIGEN (113)', status: 'live',
      note: 'Tham số sinh procedural: loại, tốc độ, số frame, seed. Không có tham số model AI thật vì chưa kết nối model.' },
  ];
  function listSections() { return SECTIONS.map(s => ({ ...s })); }
  function modelStatus() {
    const ap = has('AIPROVIDER');
    if (!ap) return { ok: false, status: 'NOT CONNECTED', adapters: [],
      note: 'AIPROVIDER (113) chưa nạp trong phiên này.' };
    const list = ap.listAdapters ? ap.listAdapters() : [];
    return { ok: true, connected: ap.connectedCount ? ap.connectedCount() : 0,
      total: list.length, status: 'NOT CONNECTED',
      adapters: list.map(a => ({ id: a.id, label: a.label, status: a.status, statusVi: a.statusVi })),
      note: 'HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI (user đã quyết không tạo key). Mọi "AI" = procedural/local, ghi rõ.' };
  }

  /* ================= 4 · WORKSPACE PRESETS ================= */
  const WORKSPACES = {
    default: { label: 'Default', activeTab: 'src', openWindows: [], bottomPane: 'timeline',
      note: 'Mặc định khi mở trang.' },
    animation: { label: 'Animation', activeTab: 'pose', openWindows: ['prompt_editor'], bottomPane: 'timeline',
      note: 'Làm animation: tab IK/FK + Prompt Editor.' },
    mocap: { label: 'Mocap', activeTab: 'mocapx', openWindows: ['video_mocap_studio'], bottomPane: 'timeline',
      note: 'Video mocap — cần merge videomocap loader (bước 3) mới live đủ.' },
    qa: { label: 'QA', activeTab: 'test', openWindows: ['python_test_report', 'frame_test_lab'], bottomPane: 'dope',
      note: 'QA: tab Kiểm thử + Python Test Report. Frame Test Lab vẫn pending 301/302.' },
    export: { label: 'Export', activeTab: 'exportpreset', openWindows: ['export_manager'], bottomPane: 'timeline',
      note: 'Xuất: tab Preset Xuất + Export Manager.' },
  };
  function listWorkspaces() {
    const custom = loadCustomWorkspaces();
    return Object.keys(WORKSPACES).map(id => ({ id, ...WORKSPACES[id], builtin: true }))
      .concat(Object.keys(custom).map(id => ({ id, ...custom[id], builtin: false })));
  }
  function loadCustomWorkspaces() {
    try { return JSON.parse(store.get(LS_KEY + ':custom') || '{}') || {}; } catch (e) { return {}; }
  }
  function saveWorkspace(name, spec) {
    if (!name || !/^[a-z0-9_-]{1,32}$/.test(name)) return { ok: false, error: 'Tên workspace chỉ a-z 0-9 _ - (tối đa 32 ký tự)' };
    if (WORKSPACES[name]) return { ok: false, error: 'Tên "' + name + '" là preset có sẵn, không ghi đè' };
    const custom = loadCustomWorkspaces();
    custom[name] = { label: spec.label || name, activeTab: spec.activeTab || 'src',
      openWindows: (spec.openWindows || []).filter(id => SUBWINDOWS[id]),
      bottomPane: spec.bottomPane || 'timeline', note: spec.note || 'Workspace tự lưu.' };
    try { store.set(LS_KEY + ':custom', JSON.stringify(custom)); } catch (e) { return { ok: false, error: 'Không lưu được workspace: ' + e.message }; }
    return { ok: true, id: name, ...custom[name] };
  }
  function deleteWorkspace(name) {
    if (WORKSPACES[name]) return { ok: false, error: 'Không xoá preset có sẵn' };
    const custom = loadCustomWorkspaces();
    if (!custom[name]) return { ok: false, error: 'Không có workspace: ' + name };
    delete custom[name];
    try { store.set(LS_KEY + ':custom', JSON.stringify(custom)); } catch (e) { return { ok: false, error: e.message }; }
    return { ok: true, id: name };
  }
  /* Áp workspace: chỉ đổi TRẠNG THÁI UI (tab + cửa sổ mở). Cửa sổ pending được BỎ QUA
     kèm cảnh báo trong kết quả — không mở cửa rỗng, không crash. */
  function applyWorkspace(name) {
    const all = {};
    for (const w of listWorkspaces()) all[w.id] = w;
    const ws = all[name];
    if (!ws) return { ok: false, error: 'Không có workspace: ' + name };
    const prev = { activeTab: state.activeTab, openWindows: { ...state.openWindows }, bottomPane: state.bottomPane };
    const skipped = [];
    state.activeTab = ws.activeTab;
    state.bottomPane = ws.bottomPane;
    state.openWindows = {};
    for (const id of ws.openWindows) {
      const s = windowStatus(id);
      if (s.live) state.openWindows[id] = { openedAt: new Date().toISOString(), docked: true };
      else skipped.push(id + ' (' + s.status + ')');
    }
    pushUiCommand({ label: 'Áp workspace ' + ws.label,
      do: () => { state.activeTab = ws.activeTab; state.bottomPane = ws.bottomPane; },
      undo: () => { state.activeTab = prev.activeTab; state.openWindows = prev.openWindows; state.bottomPane = prev.bottomPane; } }, true);
    saveState();
    return { ok: true, id: name, label: ws.label, activeTab: state.activeTab,
      openWindows: Object.keys(state.openWindows), skipped,
      note: skipped.length ? 'Bỏ qua cửa sổ đang phát triển: ' + skipped.join(', ') : 'Áp đủ workspace.' };
  }

  /* ================= 5 · STATE + UNDO/REDO (chỉ thao tác UI) + AUTOSAVE ================= */
  const state = { activeTab: 'src', activeSection: 'assistant', openWindows: {}, bottomPane: 'timeline',
    realtimePreview: true, progress: null, lastError: null, lastWarning: null };
  const undoStack = [], redoStack = [];
  const MAX_UI_UNDO = 50;
  function pushUiCommand(cmd, run) {
    if (!cmd || typeof cmd.do !== 'function' || typeof cmd.undo !== 'function') return { ok: false, error: 'command UI cần {label, do(), undo()}' };
    undoStack.push(cmd);
    if (undoStack.length > MAX_UI_UNDO) undoStack.shift();
    redoStack.length = 0;
    return { ok: true, label: cmd.label, undoDepth: undoStack.length, redoDepth: 0 };
  }
  function undoUi() {
    const cmd = undoStack.pop();
    if (!cmd) return { ok: false, error: 'không còn thao tác UI để hoàn tác', undoDepth: 0, redoDepth: redoStack.length };
    try { cmd.undo(); } catch (e) { undoStack.push(cmd); return { ok: false, error: 'undo() lỗi: ' + e.message }; }
    redoStack.push(cmd);
    saveState();
    return { ok: true, label: cmd.label, undoDepth: undoStack.length, redoDepth: redoStack.length };
  }
  function redoUi() {
    const cmd = redoStack.pop();
    if (!cmd) return { ok: false, error: 'không còn thao tác UI để làm lại', undoDepth: undoStack.length, redoDepth: 0 };
    try { cmd.do(); } catch (e) { redoStack.push(cmd); return { ok: false, error: 'redo() lỗi: ' + e.message }; }
    undoStack.push(cmd);
    saveState();
    return { ok: true, label: cmd.label, undoDepth: undoStack.length, redoDepth: redoStack.length };
  }
  function setActiveSection(id) {
    if (!SECTIONS.some(s => s.id === id)) return { ok: false, error: 'Không có section: ' + id };
    const prev = state.activeSection;
    state.activeSection = id;
    pushUiCommand({ label: 'Chọn section ' + id, do: () => { state.activeSection = id; },
      undo: () => { state.activeSection = prev; } }, true);
    saveState();
    return { ok: true, section: id };
  }
  function setProgress(p) {
    // p = null (xong/ẩn) hoặc {label, done, total} — UI 308 vẽ thanh tiến trình thật.
    state.progress = p ? { label: String(p.label || ''), done: +p.done || 0, total: +p.total || 0,
      pct: p.total ? Math.round(100 * (+p.done || 0) / p.total) : 0 } : null;
    return state.progress;
  }
  function setError(msg) { state.lastError = msg ? String(msg) : null; return state.lastError; }
  function setWarning(msg) { state.lastWarning = msg ? String(msg) : null; return state.lastWarning; }
  function saveState() {
    try {
      store.set(LS_KEY, JSON.stringify({ activeTab: state.activeTab, activeSection: state.activeSection,
        openWindows: state.openWindows, bottomPane: state.bottomPane,
        realtimePreview: state.realtimePreview, savedAt: new Date().toISOString() }));
      return { ok: true, via: store.kind };
    } catch (e) { return { ok: false, error: e.message }; }
  }
  function loadState() {
    try {
      const raw = store.get(LS_KEY);
      if (!raw) return { ok: false, error: 'chưa có state đã lưu' };
      const o = JSON.parse(raw);
      state.activeTab = o.activeTab || state.activeTab;
      state.activeSection = o.activeSection || state.activeSection;
      state.bottomPane = o.bottomPane || state.bottomPane;
      state.realtimePreview = o.realtimePreview !== false;
      state.openWindows = {};
      for (const id of Object.keys(o.openWindows || {})) {
        if (windowStatus(id).live) state.openWindows[id] = o.openWindows[id];
      }
      return { ok: true, via: store.kind, skippedPending: Object.keys(o.openWindows || {}).filter(id => !windowStatus(id).live) };
    } catch (e) { return { ok: false, error: e.message }; }
  }
  function autosaveStatus() {
    const core = has('CORE');
    if (!core) return { ok: false, status: 'CORE chưa nạp', note: 'Autosave project thuộc CORE (117) — chưa nạp trong phiên này.' };
    const hasPm = typeof core.createProjectManager === 'function';
    return { ok: hasPm, status: hasPm ? 'CORE ProjectManager sẵn sàng' : 'CORE không có ProjectManager',
      via: hasPm ? 'CORE.createProjectManager (117)' : '—',
      note: 'Autosave UI state (tab/cửa sổ/workspace) lưu riêng qua ' + store.kind + ' — không đụng file project gốc.' };
  }
  function stateSnapshot() {
    return { activeTab: state.activeTab, activeSection: state.activeSection,
      openWindows: { ...state.openWindows }, bottomPane: state.bottomPane,
      realtimePreview: state.realtimePreview, progress: state.progress,
      lastError: state.lastError, lastWarning: state.lastWarning,
      undoDepth: undoStack.length, redoDepth: redoStack.length, storeKind: store.kind };
  }

  /* ================= 6 · TỰ KIỂM ================= */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      // 1. Đủ 10 cửa sổ phụ, đúng 5 live / 5 pending (đối chiếu audit §23)
      const wins = listWindows();
      const live = wins.filter(w => w.live), pend = wins.filter(w => !w.live);
      mk('AISTUDIOUI · 10 cửa sổ phụ (5 live / 5 pending)',
        wins.length === 10 && live.length === 5 && pend.length === 5 ? 'PASS' : 'FAIL',
        live.length + ' live · ' + pend.length + ' pending: ' + pend.map(w => w.id).join(', '));
      // 2. Cửa pending mở phải từ chối kèm vòng — không nút chết, không cửa rỗng
      let pendOk = true;
      for (const w of pend) { const r = openWindow(w.id); if (r.ok || !/Đang phát triển/.test(r.error || '')) pendOk = false; }
      mk('AISTUDIOUI · cửa pending từ chối kèm vòng phát triển',
        pendOk ? 'PASS' : 'FAIL', pend.length + '/' + pend.length + ' cửa pending trả status rõ');
      // 3. Cửa live mở/đóng được + undo/redo UI hoạt động
      const o1 = openWindow('export_manager');
      const o2 = openWindow('rig_analysis');
      const u1 = undoUi();
      const r1 = redoUi();
      const c1 = closeWindow('export_manager');
      closeWindow('rig_analysis');
      mk('AISTUDIOUI · mở/đóng cửa live + undo/redo UI',
        o1.ok && o2.ok && u1.ok && r1.ok && c1.ok ? 'PASS' : 'FAIL',
        'open ' + (o1.ok && o2.ok) + ' · undo "' + (u1.label || u1.error) + '" · redo "' + (r1.label || r1.error) + '" · close ' + c1.ok);
      // 4. Workspace: đủ 5 preset có sẵn; áp workspace QA bỏ qua cửa pending kèm cảnh báo
      const ws = listWorkspaces();
      const qa = applyWorkspace('qa');
      const back = applyWorkspace('default');
      mk('AISTUDIOUI · 5 workspace preset + áp QA bỏ qua pending',
        ws.length >= 5 && qa.ok && qa.skipped.length >= 1 && back.ok ? 'PASS' : 'FAIL',
        ws.length + ' workspace · QA mở ' + qa.openWindows.join(', ') + ' · bỏ qua: ' + qa.skipped.join(', '));
      // 5. Layout model đủ 4 vùng, không vùng nào trỏ tới CSS của layout round
      const lm = layoutModel();
      mk('AISTUDIOUI · layout model 4 vùng (Left/Center/Right/Bottom)',
        ['left', 'center', 'right', 'bottom'].every(k => lm[k] && lm[k].mount) ? 'PASS' : 'FAIL',
        Object.keys(lm).map(k => k + '→' + lm[k].mount).join(' · '));
      // 6. Model status trung thực: 0 connected khi AIPROVIDER có; báo rõ khi chưa nạp
      const ms = modelStatus();
      const msOk = !ms.ok || ms.connected === 0;
      mk('AISTUDIOUI · modelStatus trung thực (0 connected)',
        msOk ? 'PASS' : 'FAIL',
        ms.ok ? ms.connected + '/' + ms.total + ' connected' : 'AIPROVIDER chưa nạp — ' + ms.note);
      // 7. Save/load state round-trip (memory fallback khi không có localStorage)
      saveWorkspace('team7test', { label: 'Team7 test', activeTab: 'exportpreset', openWindows: ['export_manager'], bottomPane: 'timeline' });
      const found = listWorkspaces().some(w => w.id === 'team7test');
      const del = deleteWorkspace('team7test');
      const sv = saveState();
      const ld = loadState();
      mk('AISTUDIOUI · save/load workspace + state (' + store.kind + ')',
        found && del.ok && sv.ok && ld.ok ? 'PASS' : 'FAIL',
        'custom workspace lưu/xoá OK · state save ' + sv.ok + ' · load ' + ld.ok + ' via ' + store.kind);
      // 8. Sections đủ 9 mục Right panel
      const secs = listSections();
      mk('AISTUDIOUI · 9 section Right panel',
        secs.length === 9 ? 'PASS' : 'FAIL', secs.map(s => s.id).join(', '));
    } catch (e) {
      mk('AISTUDIOUI · selfCheck lỗi ngoại lệ', 'FAIL', e.message);
    }
    const pass = checks.filter(c => c.st === 'PASS').length;
    const fail = checks.filter(c => c.st === 'FAIL').length;
    return { ok: fail === 0, pass, fail, checks };
  }

  return { VERSION, LAYOUT, SUBWINDOWS, SECTIONS, WORKSPACES,
    layoutModel, listWindows, windowStatus, openWindow, closeWindow, toggleWindow, setDocked,
    listSections, modelStatus,
    listWorkspaces, saveWorkspace, deleteWorkspace, applyWorkspace,
    setActiveSection, setProgress, setError, setWarning, saveState, loadState,
    autosaveStatus, stateSnapshot, undoUi, redoUi, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AISTUDIOUI = AISTUDIOUI;
if (typeof module !== 'undefined' && module.exports) module.exports = AISTUDIOUI;
