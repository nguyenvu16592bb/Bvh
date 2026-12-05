"use strict";
/* ===================================================================================
   117_core.js — CORE ENGINE §2 + PROJECT SYSTEM §16 (Đội 10 · Phase 01 Foundation)
   Application Core, Scene Manager, Event Manager, Command Manager + Undo/Redo,
   Project Manager. Mọi module giao tiếp qua Event System (CORE.bus) — KHÔNG gọi
   trực tiếp lẫn nhau. Animation độc lập Renderer (core chỉ giữ dữ liệu thuần
   JSON, không giữ THREE.Object3D). AI không chạm dữ liệu gốc khi chưa xác nhận:
   mọi đề xuất sửa của AI phải qua CORE.stageEdit() rồi mới applyStaged().
   Không chạm DOM. Chạy được Node (test) lẫn trình duyệt Chrome cũ:
   không dùng ?. / ?? / optional chaining. three r128 không cần ở đây.
   Đăng ký: window.BVHAPP.CORE = CORE (khi BVHAPP đã có).
   UI đi kèm: 118_ui_core.js — mountCorePanel(el) / tự gắn vào #p-carongio.
   =================================================================================== */
const CORE = (() => {
  const VERSION = '1.0.0';
  const SCHEMA_VERSION = 1;
  const MAX_UNDO = 100;
  const MAX_VERSIONS = 10;
  const MAX_EVENT_LOG = 100;

  /* ---------------- tiện ích thuần ---------------- */
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function deepEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function nowISO() { return new Date().toISOString(); }
  function uid(p) { return (p || 'id') + '_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 0xffffff).toString(36); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function countFields(obj, prefix, out) {
    // đếm đệ quy số field lá (để đo round-trip: số field khớp)
    out = out || { total: 0, paths: [] };
    if (Array.isArray(obj)) { for (let i = 0; i < obj.length; i++) countFields(obj[i], prefix + '[' + i + ']', out); return out; }
    if (isObj(obj)) { for (const k in obj) countFields(obj[k], prefix ? prefix + '.' + k : k, out); return out; }
    out.total++; out.paths.push(prefix); return out;
  }

  /* =================================================================================
     EVENT MANAGER — danh sách event chuẩn (Part 02.2). Emit event ngoài danh sách
     bị từ chối (ok:false) trừ khi đã registerEvent() trước — các đội khác mở rộng
     bằng CORE.registerEvent('ten.event', 'mô tả').
     ================================================================================= */
  const EVENT_NAMES = {
    'app.ready': 'Core khởi tạo xong, sẵn sàng nhận module',
    'app.error': 'Lỗi cấp ứng dụng {message, where}',
    'scene.characterAdded': 'Thêm nhân vật vào scene {characterId, name}',
    'scene.characterRemoved': 'Xóa nhân vật khỏi scene {characterId}',
    'scene.activeChanged': 'Đổi nhân vật đang sửa {characterId}',
    'scene.selectionChanged': 'Đổi lựa chọn {type, id} (bone/track/clip/...)',
    'project.created': 'Tạo project mới {projectId, name}',
    'project.loaded': 'Nạp project {projectId, name, bytes}',
    'project.saved': 'Lưu project {projectId, bytes, storage}',
    'project.autosaved': 'Auto-save {projectId, bytes, at}',
    'project.recovered': 'Khôi phục từ autosave {projectId, at}',
    'project.versionSaved': 'Lưu 1 version history {label, index}',
    'project.versionRestored': 'Khôi phục 1 version {label, index}',
    'project.dirtyChanged': 'Cờ dirty đổi {dirty}',
    'character.imported': 'Import xong 1 nhân vật {characterId, format, bytes}',
    'character.analyzed': 'Phân tích xong nhân vật {characterId, bones, height}',
    'character.rigged': 'Auto-rig xong {characterId, bones}',
    'character.rigValidated': 'Kiểm rig xong {characterId, pass, fail}',
    'rig.boneChanged': 'Sửa xương {bone, field, value}',
    'rig.weightsChanged': 'Sửa weight {bone, vertices}',
    'pose.changed': 'Tư thế đổi {bone, frame}',
    'pose.keyframeAdded': 'Thêm keyframe {bone, frame}',
    'pose.keyframeRemoved': 'Xóa keyframe {bone, frame}',
    'pose.keyframeMoved': 'Dời keyframe {bone, from, to}',
    'anim.clipCreated': 'Tạo clip {clipId, name, frames}',
    'anim.clipChanged': 'Clip đổi {clipId, name}',
    'anim.playbackChanged': 'Phát/dừng/tua {playing, frame}',
    'command.executed': 'Thực thi 1 command {label}',
    'command.undone': 'Hoàn tác 1 command {label}',
    'command.redone': 'Làm lại 1 command {label}',
    'ai.staged': 'AI đề xuất 1 sửa đổi (CHƯA chạm dữ liệu gốc) {id, label}',
    'ai.applied': 'Người dùng xác nhận, áp dụng sửa đổi của AI {id, label}',
    'ai.discarded': 'Hủy đề xuất của AI {id, label}',
    'export.started': 'Bắt đầu xuất {format, clipId}',
    'export.finished': 'Xuất xong {format, bytes}',
    'export.failed': 'Xuất lỗi {format, error}',
    'storage.unavailable': 'Cơ chế lưu không dùng được {storage, reason}'
  };
  const EVENT_IDS = Object.keys(EVENT_NAMES);
  function registerEvent(name, desc) {
    if (typeof name !== 'string' || !name) return { ok: false, error: 'tên event rỗng' };
    if (EVENT_NAMES[name]) return { ok: false, error: 'event "' + name + '" đã có' };
    EVENT_NAMES[name] = desc || '';
    return { ok: true, name: name };
  }

  function createBus() {
    const listeners = {};   // type -> [fn]
    const anyListeners = []; // fn(type, payload)
    const log = [];          // {at, type, payload}
    function on(type, fn) {
      if (!EVENT_NAMES[type]) return { ok: false, error: 'event chưa đăng ký: "' + type + '" — gọi CORE.registerEvent() trước' };
      if (typeof fn !== 'function') return { ok: false, error: 'listener phải là function' };
      (listeners[type] = listeners[type] || []).push(fn);
      return { ok: true };
    }
    function once(type, fn) {
      const r = on(type, function handler(payload) { off(type, handler); fn(payload); });
      return r;
    }
    function off(type, fn) {
      if (!listeners[type]) return { ok: false, error: 'không có listener cho "' + type + '"' };
      if (!fn) { listeners[type] = []; return { ok: true }; }
      const i = listeners[type].indexOf(fn);
      if (i < 0) return { ok: false, error: 'listener không tìm thấy' };
      listeners[type].splice(i, 1);
      return { ok: true };
    }
    function onAny(fn) { if (typeof fn === 'function') { anyListeners.push(fn); return { ok: true }; } return { ok: false, error: 'listener phải là function' }; }
    function emit(type, payload) {
      if (!EVENT_NAMES[type]) return { ok: false, error: 'event chưa đăng ký: "' + type + '"', delivered: 0 };
      payload = payload || {};
      log.push({ at: nowISO(), type: type, payload: clone(payload) });
      if (log.length > MAX_EVENT_LOG) log.shift();
      let delivered = 0;
      const arr = (listeners[type] || []).slice();
      for (let i = 0; i < arr.length; i++) { try { arr[i](clone(payload)); delivered++; } catch (e) { /* listener lỗi không chặn bus */ } }
      for (let j = 0; j < anyListeners.length; j++) { try { anyListeners[j](type, clone(payload)); } catch (e) { /* bỏ qua */ } }
      return { ok: true, delivered: delivered };
    }
    function getLog(n) { return clone(log.slice(-(n || MAX_EVENT_LOG))); }
    function listenerCount(type) { return (listeners[type] || []).length; }
    return { on: on, once: once, off: off, onAny: onAny, emit: emit, getLog: getLog, listenerCount: listenerCount };
  }

  /* =================================================================================
     COMMAND MANAGER + UNDO/REDO (Part 02.2)
     Mọi thao tác sửa rig/pose/keyframe phải đi qua execute() để undo được.
     Command = {label, do(), undo()} — redo() mặc định = do().
     ================================================================================= */
  function createCommands(bus, opts) {
    opts = opts || {};
    const maxUndo = opts.maxUndo || MAX_UNDO;
    const undoStack = [];
    const redoStack = [];
    function execute(cmd) {
      if (!cmd || typeof cmd.do !== 'function' || typeof cmd.undo !== 'function')
        return { ok: false, error: 'command cần {label, do(), undo()}' };
      cmd.label = cmd.label || 'command';
      try { cmd.do(); } catch (e) { return { ok: false, error: 'do() lỗi: ' + e.message }; }
      undoStack.push(cmd);
      if (undoStack.length > maxUndo) undoStack.shift();
      redoStack.length = 0;
      if (bus) bus.emit('command.executed', { label: cmd.label });
      return { ok: true, label: cmd.label, undoDepth: undoStack.length, redoDepth: 0 };
    }
    function undo() {
      const cmd = undoStack.pop();
      if (!cmd) return { ok: false, error: 'không còn gì để hoàn tác', undoDepth: 0, redoDepth: redoStack.length };
      try { cmd.undo(); } catch (e) { undoStack.push(cmd); return { ok: false, error: 'undo() lỗi: ' + e.message }; }
      redoStack.push(cmd);
      if (bus) bus.emit('command.undone', { label: cmd.label });
      return { ok: true, label: cmd.label, undoDepth: undoStack.length, redoDepth: redoStack.length };
    }
    function redo() {
      const cmd = redoStack.pop();
      if (!cmd) return { ok: false, error: 'không còn gì để làm lại', undoDepth: undoStack.length, redoDepth: 0 };
      try { if (typeof cmd.redo === 'function') cmd.redo(); else cmd.do(); } catch (e) { redoStack.push(cmd); return { ok: false, error: 'redo() lỗi: ' + e.message }; }
      undoStack.push(cmd);
      if (bus) bus.emit('command.redone', { label: cmd.label });
      return { ok: true, label: cmd.label, undoDepth: undoStack.length, redoDepth: redoStack.length };
    }
    function canUndo() { return undoStack.length > 0; }
    function canRedo() { return redoStack.length > 0; }
    function depth() { return { undo: undoStack.length, redo: redoStack.length }; }
    function clear() { undoStack.length = 0; redoStack.length = 0; return { ok: true }; }
    function labels() { return { undo: undoStack.map(function (c) { return c.label; }), redo: redoStack.map(function (c) { return c.label; }) }; }

    // Command sửa dữ liệu thuần (object JSON): chụp snapshot trước, sửa, undo = khôi phục.
    // Giữ nguyên tham chiếu object (đổi tại chỗ) để UI đang giữ object không bị rớt.
    function restoreInto(target, snap) {
      for (const k in target) delete target[k];
      const c = clone(snap);
      for (const k in c) target[k] = c[k];
    }
    function dataCommand(label, target, mutateFn) {
      if (!isObj(target) && !Array.isArray(target)) return { ok: false, error: 'dataCommand cần target là object/array' };
      if (typeof mutateFn !== 'function') return { ok: false, error: 'mutateFn phải là function' };
      const before = clone(target);
      return execute({
        label: label,
        do: function () { mutateFn(target); },
        undo: function () { restoreInto(target, before); }
      });
    }
    // Command sửa clip (POSE.snapshot/restore khi có POSE toàn cục, nếu không thì
    // tự chụp Map tracks: {r: slice, t: slice} — cùng định dạng POSE.snapshot).
    function snapshotTracks(anim, joints) {
      const snap = new Map();
      for (let i = 0; i < joints.length; i++) {
        const j = joints[i];
        const tr = anim.tracks ? anim.tracks.get(j) : null;
        snap.set(j, tr ? { r: tr.r ? tr.r.slice() : null, t: tr.t ? tr.t.slice() : null } : null);
      }
      return snap;
    }
    function restoreTracks(anim, snap) {
      if (typeof POSE !== 'undefined' && POSE && typeof POSE.restore === 'function') { POSE.restore(anim, snap); return; }
      snap.forEach(function (s, j) {
        if (!s) { if (anim.tracks) anim.tracks.delete(j); return; }
        const tr = (anim.tracks.get(j) || {});
        tr.r = s.r ? s.r.slice() : undefined;
        tr.t = s.t ? s.t.slice() : undefined;
        if (!tr.r) delete tr.r;
        if (!tr.t) delete tr.t;
        anim.tracks.set(j, tr);
      });
    }
    function clipCommand(label, anim, joints, mutateFn) {
      if (!anim || !anim.tracks || typeof anim.tracks.get !== 'function')
        return { ok: false, error: 'clipCommand cần anim.tracks là Map (POSE)' };
      if (!Array.isArray(joints) || !joints.length) return { ok: false, error: 'joints rỗng' };
      if (typeof mutateFn !== 'function') return { ok: false, error: 'mutateFn phải là function' };
      const before = (typeof POSE !== 'undefined' && POSE && typeof POSE.snapshot === 'function')
        ? POSE.snapshot(anim, joints) : snapshotTracks(anim, joints);
      return execute({
        label: label,
        do: function () { mutateFn(anim); },
        undo: function () { restoreTracks(anim, before); }
      });
    }
    // Cầu nối legacy: đẩy thêm 1 entry {anim, snap} kiểu A.U.undo (13_ui_rig.js)
    // để Ctrl+Z cũ trong tab Rig vẫn hoàn tác được thao tác mới. Không bắt buộc.
    function pushLegacy(legacyU, anim, snap) {
      if (!legacyU || !Array.isArray(legacyU.undo)) return { ok: false, error: 'legacyU không có undo[]' };
      legacyU.undo.push({ anim: anim, snap: snap });
      if (legacyU.undo.length > 60) legacyU.undo.shift();
      if (Array.isArray(legacyU.redo)) legacyU.redo = [];
      if (typeof legacyU.ver === 'number') legacyU.ver++;
      return { ok: true, depth: legacyU.undo.length };
    }
    return { execute: execute, undo: undo, redo: redo, canUndo: canUndo, canRedo: canRedo,
      depth: depth, clear: clear, labels: labels, dataCommand: dataCommand,
      clipCommand: clipCommand, snapshotTracks: snapshotTracks, restoreTracks: restoreTracks,
      pushLegacy: pushLegacy, restoreInto: restoreInto };
  }

  /* =================================================================================
     MODULE REGISTRY — đăng ký module theo tên (Part 02.2: thay được thuật toán mà
     không viết lại engine — module mới cùng tên API thay module cũ).
     ================================================================================= */
  function createRegistry() {
    const mods = {};
    function register(name, api, meta) {
      if (typeof name !== 'string' || !name) return { ok: false, error: 'tên module rỗng' };
      if (mods[name]) return { ok: false, error: 'module "' + name + '" đã đăng ký — dùng replace() để thay' };
      if (!api || typeof api !== 'object') return { ok: false, error: 'api phải là object' };
      mods[name] = { api: api, meta: meta || {}, registeredAt: nowISO() };
      return { ok: true, name: name };
    }
    function replace(name, api, meta) {
      if (!mods[name]) return register(name, api, meta);
      mods[name] = { api: api, meta: meta || {}, registeredAt: nowISO(), replaced: true };
      return { ok: true, name: name, replaced: true };
    }
    function get(name) { return mods[name] ? mods[name].api : null; }
    function has(name) { return !!mods[name]; }
    function list() { return Object.keys(mods).sort(); }
    function info(name) { return mods[name] ? clone(mods[name].meta) : null; }
    function unregister(name) { if (!mods[name]) return { ok: false, error: 'không có module "' + name + '"' }; delete mods[name]; return { ok: true }; }
    return { register: register, replace: replace, get: get, has: has, list: list, info: info, unregister: unregister };
  }

  /* =================================================================================
     SCENE MANAGER — chỉ giữ DỮ LIỆU scene (không giữ THREE.Object3D, không giữ
     renderer) để Animation độc lập Renderer (Part 02.2).
     ================================================================================= */
  function createScene(bus) {
    const scene = {
      characters: [],           // [{id, name}] — dữ liệu đầy đủ nằm ở ProjectManager
      activeId: null,
      selection: { type: null, id: null },
      viewport: { mode: 'perspective', showSkeleton: true, showGrid: true, showCOM: false }
    };
    function addCharacter(id, name) {
      if (scene.characters.some(function (c) { return c.id === id; })) return { ok: false, error: 'character "' + id + '" đã có trong scene' };
      scene.characters.push({ id: id, name: name || id });
      if (bus) bus.emit('scene.characterAdded', { characterId: id, name: name || id });
      return { ok: true, id: id };
    }
    function removeCharacter(id) {
      const i = scene.characters.findIndex(function (c) { return c.id === id; });
      if (i < 0) return { ok: false, error: 'không có character "' + id + '" trong scene' };
      scene.characters.splice(i, 1);
      if (scene.activeId === id) scene.activeId = scene.characters.length ? scene.characters[0].id : null;
      if (bus) bus.emit('scene.characterRemoved', { characterId: id });
      return { ok: true, id: id };
    }
    function setActive(id) {
      if (id !== null && !scene.characters.some(function (c) { return c.id === id; })) return { ok: false, error: 'không có character "' + id + '" trong scene' };
      scene.activeId = id;
      if (bus) bus.emit('scene.activeChanged', { characterId: id });
      return { ok: true, id: id };
    }
    function select(type, id) {
      scene.selection = { type: type || null, id: id || null };
      if (bus) bus.emit('scene.selectionChanged', { type: scene.selection.type, id: scene.selection.id });
      return { ok: true, selection: clone(scene.selection) };
    }
    function setViewport(patch) {
      if (!isObj(patch)) return { ok: false, error: 'patch phải là object' };
      for (const k in patch) { if (k in scene.viewport) scene.viewport[k] = patch[k]; }
      return { ok: true, viewport: clone(scene.viewport) };
    }
    function getState() { return clone(scene); }
    return { state: scene, addCharacter: addCharacter, removeCharacter: removeCharacter,
      setActive: setActive, select: select, setViewport: setViewport, getState: getState };
  }

  /* =================================================================================
     DATA STRUCTURES — dữ liệu nhân vật cấu trúc thống nhất (Part 02.2 + 16.1).
     project.json là JSON thuần, không chứa bytes GLB (xem Storage bên dưới).
     ================================================================================= */
  function newSkeleton(bones) {
    return { root: (bones && bones.length) ? bones[0].name : 'Root', height: 0, bones: bones || [] };
    // bone: {name, parent|null, position:[x,y,z], rotation:[x,y,z,w] quat, length}
  }
  function newRig(type) {
    return { type: type || 'humanoid', bones: [], limits: {}, ikChains: [], validated: null };
    // limits: {boneName:{min:[x,y,z] deg, max:[x,y,z] deg}}
    // ikChains: [{name, chain:[...boneNames], target, pole}]
  }
  function newWeights() { return { bones: {}, normalized: true, method: '' }; }
  // weights.bones: {boneName:{count, totalWeight}} (+ mảng đầy đủ chỉ khi nhỏ — xem validate)
  function newAnimationClip(name, fps, frames) {
    return { id: uid('clip'), name: name || 'Clip', fps: fps || 30, frames: frames || 0,
      duration: frames && fps ? +(frames / fps).toFixed(3) : 0, tracks: {}, rootMotion: false, events: [] };
    // tracks: {boneName:{r:[[x,y,z,w]...per frame], t:[[x,y,z]...per frame]}} — mảng số thuần
  }
  function newCharacter(id, name) {
    return { id: id || uid('char'), name: name || 'Character_A',
      sourceFile: '', sourceKind: '', sourceBytes: 0, importedAt: nowISO(),
      model: { fileName: '', format: '', bytes: 0, embedded: false },
      // model.embedded=false: bytes GLB/FBX KHÔNG nằm trong project.json — file gốc
      // giữ riêng (IndexedDB blob / thư mục Characters/) để project.json luôn nhẹ.
      analysis: { height: 0, bones: 0, meshes: 0, vertices: 0, warnings: [] },
      skeleton: newSkeleton([]), rig: newRig('humanoid'), weights: newWeights() };
  }
  function newProject(name) {
    const p = { schemaVersion: SCHEMA_VERSION, id: uid('proj'), name: name || 'Untitled',
      createdAt: nowISO(), updatedAt: nowISO(), appVersion: 'CaRong ' + VERSION,
      settings: { fps: 30, upAxis: 'Y', units: 'm' },
      viewport: null, // trạng thái viewport (VIEWPORTPRO.getViewportState(), §5 ARCHITECTURE.md) — null nếu chưa lưu
      characters: [], animations: [], poses: [], mocap: [],
      // animations: [clip] — clip chuẩn: Idle/Walk/Run/Jump/Combat (+tùy ý)
      // poses: [{id, name, bones:{boneName:{r:[...], t:[...]}}}]
      // mocap: [{id, name, source, frames, importedAt}]
      exports: [], history: { imports: [], exports: [] } };
    return p;
  }

  function validateProject(p) {
    const errors = [], warnings = [];
    if (!isObj(p)) return { ok: false, errors: ['project không phải object'], warnings: warnings, counts: null };
    if (p.schemaVersion !== SCHEMA_VERSION) errors.push('schemaVersion phải là ' + SCHEMA_VERSION + ' (nhận ' + p.schemaVersion + ')');
    if (typeof p.id !== 'string' || !p.id) errors.push('thiếu project.id');
    if (typeof p.name !== 'string' || !p.name) errors.push('thiếu project.name');
    if (!Array.isArray(p.characters)) errors.push('characters phải là array');
    if (!Array.isArray(p.animations)) errors.push('animations phải là array');
    let bones = 0, keyframes = 0;
    (p.characters || []).forEach(function (c, i) {
      if (!c.id) errors.push('characters[' + i + '] thiếu id');
      if (!c.skeleton || !Array.isArray(c.skeleton.bones)) errors.push('characters[' + i + '] thiếu skeleton.bones[]');
      else bones += c.skeleton.bones.length;
      if (c.skeleton && c.skeleton.bones && c.skeleton.bones.length === 0) warnings.push('characters[' + i + '] skeleton rỗng (chưa rig)');
      if (c.model && c.model.embedded) warnings.push('characters[' + i + '] model.embedded=true — GLB nhúng làm project.json phình to, nên để false');
    });
    (p.animations || []).forEach(function (a, i) {
      if (!a.id) errors.push('animations[' + i + '] thiếu id');
      if (!(a.fps > 0)) errors.push('animations[' + i + '] fps phải > 0');
      if (!(a.frames >= 0)) errors.push('animations[' + i + '] frames phải >= 0');
      if (!isObj(a.tracks)) errors.push('animations[' + i + '] thiếu tracks{}');
      else for (const b in a.tracks) { const tr = a.tracks[b]; if (tr.r) keyframes += tr.r.length; else if (tr.t) keyframes += tr.t.length; }
    });
    return { ok: errors.length === 0, errors: errors, warnings: warnings,
      counts: { characters: (p.characters || []).length, bones: bones,
        clips: (p.animations || []).length, keyframes: keyframes,
        poses: (p.poses || []).length, mocap: (p.mocap || []).length } };
  }

  function serializeProject(p) {
    const v = validateProject(p);
    if (!v.ok) return { ok: false, errors: v.errors };
    const json = JSON.stringify(p);
    return { ok: true, json: json, bytes: json.length, counts: v.counts, warnings: v.warnings };
  }
  function deserializeProject(json) {
    let p;
    try { p = JSON.parse(json); } catch (e) { return { ok: false, errors: ['JSON lỗi: ' + e.message] }; }
    const v = validateProject(p);
    if (!v.ok) return { ok: false, errors: v.errors, project: null };
    return { ok: true, project: p, counts: v.counts, warnings: v.warnings };
  }
  // Trích skeleton/rig từ scene đang mở (sc của BVHAPP: joints/nodes/bones).
  // Chỉ đọc — không sửa scene. Thiếu dữ liệu thì trả ok:false + missing[] (không bịa xương).
  function characterFromScene(sc, name) {
    const missing = [];
    if (!sc || typeof sc !== 'object') return { ok: false, missing: ['không có scene (sc null)'], character: null };
    let raw = null;
    if (Array.isArray(sc.nodes) && sc.nodes.length) raw = sc.nodes;
    else if (Array.isArray(sc.bones) && sc.bones.length) raw = sc.bones;
    else if (Array.isArray(sc.joints) && sc.joints.length && typeof sc.joints[0] === 'string') raw = sc.joints.map(function (n) { return { name: n }; });
    if (!raw) return { ok: false, missing: ['scene không có nodes[]/bones[]/joints[] để trích skeleton'], character: null };
    const c = newCharacter(null, name || sc.name || 'Character_A');
    c.skeleton.bones = raw.map(function (n, i) {
      return { name: n.name || ('bone_' + i),
        parent: (n.parent !== undefined && n.parent !== null) ? n.parent : null,
        position: Array.isArray(n.position) ? n.position.slice(0, 3) : (Array.isArray(n.pos) ? n.pos.slice(0, 3) : [0, 0, 0]),
        rotation: Array.isArray(n.rotation) ? n.rotation.slice(0, 4) : [0, 0, 0, 1],
        length: typeof n.length === 'number' ? n.length : 0 };
    });
    c.skeleton.root = c.skeleton.bones.length ? c.skeleton.bones[0].name : 'Root';
    c.analysis.bones = c.skeleton.bones.length;
    if (typeof sc.height === 'number') c.skeleton.height = sc.height;
    if (missing.length) c.analysis.warnings = missing;
    return { ok: true, character: c, missing: missing };
  }

  /* =================================================================================
     STORAGE ADAPTERS (Part 16.2) — cơ chế nào dùng THẬT:
     - Memory: Map trong RAM — dùng cho test Node + fallback khi trình duyệt chặn.
     - LocalStorage: CHỈ project.json (chuỗi JSON, thường < vài MB). KHÔNG chứa
       bytes GLB/FBX (localStorage giới hạn ~5 MB, chứa GLB sẽ đầy/vỡ).
     - IndexedDB: project.json + blob model (GLB/FBX) theo key — cơ chế CHÍNH
       trên trình duyệt. Node không có indexedDB → available()=false, báo rõ.
     - File: tải .carong.json xuống máy / đọc lại từ file — cơ chế CHÍNH để
       mang project sang máy khác. Node: trả chuỗi JSON (không download).
     ================================================================================= */
  function createMemoryStorage() {
    const map = new Map();
    return { name: 'memory', available: function () { return { ok: true }; },
      save: function (k, v) { map.set(k, v); return Promise.resolve({ ok: true, bytes: String(v).length }); },
      load: function (k) { return Promise.resolve(map.has(k) ? { ok: true, value: map.get(k) } : { ok: false, error: 'không có key "' + k + '"' }); },
      remove: function (k) { map.delete(k); return Promise.resolve({ ok: true }); },
      keys: function () { return Promise.resolve(Array.from(map.keys())); } };
  }
  function createLocalStorageAdapter() {
    function avail() {
      try {
        if (typeof window === 'undefined' || !window.localStorage) return { ok: false, reason: 'không có window.localStorage (Node hoặc trình duyệt chặn)' };
        window.localStorage.setItem('__carong_probe__', '1');
        window.localStorage.removeItem('__carong_probe__');
        return { ok: true };
      } catch (e) { return { ok: false, reason: 'localStorage bị chặn: ' + e.message }; }
    }
    return { name: 'localStorage', available: avail,
      save: function (k, v) { const a = avail(); if (!a.ok) return Promise.resolve({ ok: false, error: a.reason }); try { window.localStorage.setItem(k, v); return Promise.resolve({ ok: true, bytes: String(v).length }); } catch (e) { return Promise.resolve({ ok: false, error: 'localStorage đầy/lỗi: ' + e.message }); } },
      load: function (k) { const a = avail(); if (!a.ok) return Promise.resolve({ ok: false, error: a.reason }); const v = window.localStorage.getItem(k); return Promise.resolve(v === null ? { ok: false, error: 'không có key "' + k + '"' } : { ok: true, value: v }); },
      remove: function (k) { const a = avail(); if (!a.ok) return Promise.resolve({ ok: false, error: a.reason }); window.localStorage.removeItem(k); return Promise.resolve({ ok: true }); },
      keys: function () { const a = avail(); if (!a.ok) return Promise.resolve([]); const out = []; for (let i = 0; i < window.localStorage.length; i++) out.push(window.localStorage.key(i)); return Promise.resolve(out); } };
  }
  function createIDBAdapter(dbName, storeName) {
    dbName = dbName || 'carong'; storeName = storeName || 'projects';
    function avail() {
      if (typeof indexedDB === 'undefined') return { ok: false, reason: 'không có indexedDB (Node hoặc trình duyệt cũ)' };
      return { ok: true };
    }
    function open() {
      return new Promise(function (resolve, reject) {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName); };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(new Error(req.error ? req.error.message : 'mở IndexedDB lỗi')); };
      });
    }
    function tx(mode, fn) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          const t = db.transaction(storeName, mode);
          const s = t.objectStore(storeName);
          let out;
          try { out = fn(s); } catch (e) { db.close(); reject(e); return; }
          if (out && typeof out.then === 'function') { out.then(function (v) { db.close(); resolve(v); }, function (e) { db.close(); reject(e); }); return; }
          t.oncomplete = function () { db.close(); resolve(out); };
          t.onerror = function () { db.close(); reject(new Error(t.error ? t.error.message : 'IndexedDB transaction lỗi')); };
        });
      });
    }
    function reqP(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(new Error(r.error ? r.error.message : 'IndexedDB lỗi')); }; }); }
    return { name: 'indexedDB', available: avail,
      save: function (k, v) { const a = avail(); if (!a.ok) return Promise.resolve({ ok: false, error: a.reason }); return tx('readwrite', function (s) { return reqP(s.put(v, k)).then(function () { return { ok: true, bytes: String(v).length }; }); }).catch(function (e) { return { ok: false, error: e.message }; }); },
      load: function (k) { const a = avail(); if (!a.ok) return Promise.resolve({ ok: false, error: a.reason }); return tx('readonly', function (s) { return reqP(s.get(k)).then(function (v) { return v === undefined ? { ok: false, error: 'không có key "' + k + '"' } : { ok: true, value: v }; }); }).catch(function (e) { return { ok: false, error: e.message }; }); },
      remove: function (k) { const a = avail(); if (!a.ok) return Promise.resolve({ ok: false, error: a.reason }); return tx('readwrite', function (s) { return reqP(s.delete(k)).then(function () { return { ok: true }; }); }).catch(function (e) { return { ok: false, error: e.message }; }); },
      keys: function () { const a = avail(); if (!a.ok) return Promise.resolve([]); return tx('readonly', function (s) { return reqP(s.getAllKeys()); }).catch(function () { return []; }); } };
  }
  function createFileAdapter() {
    // Browser: tải file thật. Node (không có document): trả JSON để test/ghi tay.
    return { name: 'file', available: function () { return { ok: true, note: (typeof document === 'undefined') ? 'Node: không download, chỉ trả chuỗi JSON' : 'trình duyệt: tải file .carong.json' }; },
      save: function (fileName, json) {
        if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined')
          return Promise.resolve({ ok: true, bytes: String(json).length, downloaded: false, fileName: fileName });
        try {
          const blob = new Blob([json], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = fileName;
          document.body.appendChild(a); a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
          return Promise.resolve({ ok: true, bytes: json.length, downloaded: true, fileName: fileName });
        } catch (e) { return Promise.resolve({ ok: false, error: e.message }); }
      },
      load: function () { return Promise.resolve({ ok: false, error: 'đọc file dùng <input type=file> ở UI (118_ui_core.js), không đọc trực tiếp' }); },
      remove: function () { return Promise.resolve({ ok: false, error: 'file đã tải không xóa được từ trang' }); },
      keys: function () { return Promise.resolve([]); } };
  }

  /* =================================================================================
     PROJECT MANAGER (Part 16.2): Save / Auto Save / Recovery / Version History /
     Backup / Undo-Redo (qua CommandManager) / Import-Export History.
     ================================================================================= */
  function createProjectManager(bus, commands, storage) {
    storage = storage || createMemoryStorage();
    let current = null;
    let dirty = false;
    let versions = [];          // [{label, at, json, bytes}] — chỉ RAM (+IDB nếu dùng IDB)
    let autoTimer = null;
    let autoMs = 0;
    function setDirty(v) {
      if (dirty === v) return;
      dirty = v;
      if (bus) bus.emit('project.dirtyChanged', { dirty: dirty });
    }
    function touch() { if (current) current.updatedAt = nowISO(); setDirty(true); }
    function create(name) {
      current = newProject(name);
      versions = [];
      setDirty(false);
      if (commands) commands.clear();
      if (bus) bus.emit('project.created', { projectId: current.id, name: current.name });
      return { ok: true, project: current };
    }
    function getProject() { return current; }
    function isDirty() { return dirty; }
    function setProject(p) {
      const v = validateProject(p);
      if (!v.ok) return { ok: false, errors: v.errors };
      current = clone(p);
      setDirty(false);
      if (commands) commands.clear();
      return { ok: true, counts: v.counts };
    }
    function serialize() {
      if (!current) return { ok: false, errors: ['chưa có project — tạo project mới trước'] };
      return serializeProject(current);
    }
    function save(store) {
      if (!current) return Promise.resolve({ ok: false, error: 'chưa có project' });
      const s = serialize();
      if (!s.ok) return Promise.resolve({ ok: false, error: s.errors.join('; ') });
      const st = store || storage;
      const key = 'carong.project.' + current.id;
      return st.save(key, s.json).then(function (r) {
        if (!r.ok) { if (bus) bus.emit('storage.unavailable', { storage: st.name, reason: r.error }); return { ok: false, error: r.error, storage: st.name }; }
        current.updatedAt = nowISO();
        setDirty(false);
        if (bus) bus.emit('project.saved', { projectId: current.id, bytes: s.bytes, storage: st.name });
        return { ok: true, bytes: s.bytes, storage: st.name, key: key, counts: s.counts };
      });
    }
    function load(store, key) {
      const st = store || storage;
      const k = key || null;
      function doLoad(kk) {
        return st.load(kk).then(function (r) {
          if (!r.ok) return { ok: false, error: r.error };
          const d = deserializeProject(r.value);
          if (!d.ok) return { ok: false, error: d.errors.join('; ') };
          current = d.project;
          versions = [];
          setDirty(false);
          if (commands) commands.clear();
          if (bus) bus.emit('project.loaded', { projectId: current.id, name: current.name, bytes: String(r.value).length });
          return { ok: true, project: current, bytes: String(r.value).length, counts: d.counts, warnings: d.warnings };
        });
      }
      if (k) return doLoad(k);
      return st.keys().then(function (ks) {
        const mine = ks.filter(function (x) { return x.indexOf('carong.project.') === 0; });
        if (!mine.length) return { ok: false, error: 'không tìm thấy project đã lưu trong ' + st.name };
        return doLoad(mine[mine.length - 1]);
      });
    }
    // Backup: xuất toàn bộ project.json (chuỗi) — UI tải file / Node nhận chuỗi.
    function backup(fileAdapter) {
      const s = serialize();
      if (!s.ok) return Promise.resolve({ ok: false, error: s.errors.join('; ') });
      const fa = fileAdapter || createFileAdapter();
      const fn = (current.name || 'project').replace(/[^A-Za-z0-9_-]+/g, '_') + '.carong.json';
      return fa.save(fn, s.json).then(function (r) {
        if (!r.ok) return { ok: false, error: r.error };
        logExport('backup', fn, s.bytes);
        return { ok: true, bytes: s.bytes, fileName: fn, downloaded: !!r.downloaded, json: s.json };
      });
    }
    function restoreBackup(json) {
      const d = deserializeProject(json);
      if (!d.ok) return { ok: false, errors: d.errors };
      current = d.project;
      versions = [];
      setDirty(false);
      if (commands) commands.clear();
      if (bus) bus.emit('project.loaded', { projectId: current.id, name: current.name, bytes: String(json).length });
      return { ok: true, counts: d.counts, warnings: d.warnings };
    }
    function saveVersion(label) {
      const s = serialize();
      if (!s.ok) return { ok: false, error: s.errors.join('; ') };
      versions.push({ label: label || ('v' + (versions.length + 1)), at: nowISO(), json: s.json, bytes: s.bytes });
      if (versions.length > MAX_VERSIONS) versions.shift();
      if (bus) bus.emit('project.versionSaved', { label: versions[versions.length - 1].label, index: versions.length - 1 });
      return { ok: true, index: versions.length - 1, count: versions.length };
    }
    function listVersions() {
      return versions.map(function (v, i) { return { index: i, label: v.label, at: v.at, bytes: v.bytes }; });
    }
    function restoreVersion(index) {
      const v = versions[index];
      if (!v) return { ok: false, error: 'không có version #' + index };
      const d = deserializeProject(v.json);
      if (!d.ok) return { ok: false, error: d.errors.join('; ') };
      current = d.project;
      setDirty(true);
      if (bus) bus.emit('project.versionRestored', { label: v.label, index: index });
      return { ok: true, label: v.label, counts: d.counts };
    }
    function startAutoSave(ms, store) {
      stopAutoSave();
      autoMs = clamp(ms || 60000, 5000, 3600000);
      const st = store || storage;
      autoTimer = setInterval(function () {
        if (!current || !dirty) return;
        save(st).then(function (r) {
          if (r.ok && bus) bus.emit('project.autosaved', { projectId: current.id, bytes: r.bytes, at: nowISO() });
        });
      }, autoMs);
      return { ok: true, ms: autoMs, storage: st.name };
    }
    function stopAutoSave() { if (autoTimer) { clearInterval(autoTimer); autoTimer = null; } return { ok: true }; }
    function autoSaveNow(store) {
      if (!current) return Promise.resolve({ ok: false, error: 'chưa có project' });
      const s = serialize();
      if (!s.ok) return Promise.resolve({ ok: false, error: s.errors.join('; ') });
      const st = store || storage;
      return st.save('carong.autosave.' + current.id, s.json).then(function (r) {
        if (!r.ok) return { ok: false, error: r.error };
        if (bus) bus.emit('project.autosaved', { projectId: current.id, bytes: s.bytes, at: nowISO() });
        return { ok: true, bytes: s.bytes, storage: st.name };
      });
    }
    function recover(store) {
      if (current) {
        const st = store || storage;
        return st.load('carong.autosave.' + current.id).then(function (r) {
          if (!r.ok) return { ok: false, error: 'không có autosave cho project hiện tại: ' + r.error };
          const d = deserializeProject(r.value);
          if (!d.ok) return { ok: false, error: 'autosave hỏng: ' + d.errors.join('; ') };
          current = d.project;
          setDirty(true);
          if (bus) bus.emit('project.recovered', { projectId: current.id, at: nowISO() });
          return { ok: true, project: current, counts: d.counts };
        });
      }
      const st = store || storage;
      return st.keys().then(function (ks) {
        const autos = ks.filter(function (x) { return x.indexOf('carong.autosave.') === 0; });
        if (!autos.length) return { ok: false, error: 'không tìm thấy autosave nào trong ' + st.name };
        return st.load(autos[autos.length - 1]).then(function (r) {
          if (!r.ok) return { ok: false, error: r.error };
          const d = deserializeProject(r.value);
          if (!d.ok) return { ok: false, error: 'autosave hỏng: ' + d.errors.join('; ') };
          current = d.project;
          setDirty(true);
          if (bus) bus.emit('project.recovered', { projectId: current.id, at: nowISO() });
          return { ok: true, project: current, counts: d.counts };
        });
      });
    }
    function logImport(kind, name, bytes) {
      if (!current) return { ok: false, error: 'chưa có project' };
      current.history.imports.push({ at: nowISO(), kind: kind, name: name, bytes: bytes || 0 });
      setDirty(true);
      return { ok: true };
    }
    function logExport(kind, name, bytes) {
      if (!current) return { ok: false, error: 'chưa có project' };
      current.history.exports.push({ at: nowISO(), kind: kind, name: name, bytes: bytes || 0 });
      setDirty(true);
      return { ok: true };
    }
    function getHistory() {
      if (!current) return { imports: [], exports: [] };
      return clone(current.history);
    }
    // Viewport state (ARCHITECTURE.md §5): lưu kèm project, apply khi tải.
    // Chỉ giữ JSON thuần — việc apply do UI gọi VIEWPORTPRO.applyViewportState().
    function setViewportState(state) {
      if (!current) return { ok: false, error: 'chưa có project' };
      if (!isObj(state)) return { ok: false, error: 'viewport state phải là object' };
      current.viewport = clone(state);
      setDirty(true);
      return { ok: true };
    }
    function getViewportState() {
      if (!current || !current.viewport) return null;
      return clone(current.viewport);
    }
    return { create: create, getProject: getProject, setProject: setProject, isDirty: isDirty,
      touch: touch, serialize: serialize, save: save, load: load, backup: backup,
      restoreBackup: restoreBackup, saveVersion: saveVersion, listVersions: listVersions,
      restoreVersion: restoreVersion, startAutoSave: startAutoSave, stopAutoSave: stopAutoSave,
      autoSaveNow: autoSaveNow, recover: recover, logImport: logImport, logExport: logExport,
      getHistory: getHistory, setViewportState: setViewportState, getViewportState: getViewportState,
      storage: storage };
  }

  /* =================================================================================
     AI STAGING (Part 02.2: AI không chạm dữ liệu gốc khi chưa xác nhận).
     stageEdit() chỉ LƯU LẠI cặp apply/revert + preview — dữ liệu gốc không đổi.
     Chỉ applyStaged() (người dùng bấm xác nhận) mới chạy apply qua CommandManager
     (nên undo được). discardStaged() hủy.
     ================================================================================= */
  function createAIStaging(bus, commands) {
    const staged = new Map();
    function stageEdit(label, applyFn, revertFn, preview) {
      if (typeof applyFn !== 'function' || typeof revertFn !== 'function')
        return { ok: false, error: 'stageEdit cần applyFn + revertFn' };
      const id = uid('ai');
      staged.set(id, { id: id, label: label || 'AI edit', applyFn: applyFn, revertFn: revertFn, preview: preview || '', at: nowISO() });
      if (bus) bus.emit('ai.staged', { id: id, label: label || 'AI edit' });
      return { ok: true, id: id };
    }
    function listStaged() {
      const out = [];
      staged.forEach(function (s) { out.push({ id: s.id, label: s.label, preview: s.preview, at: s.at }); });
      return out;
    }
    function applyStaged(id) {
      const s = staged.get(id);
      if (!s) return { ok: false, error: 'không có đề xuất "' + id + '"' };
      const r = commands ? commands.execute({ label: 'AI: ' + s.label, do: s.applyFn, undo: s.revertFn })
        : (function () { try { s.applyFn(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } })();
      if (!r.ok) return r;
      staged.delete(id);
      if (bus) bus.emit('ai.applied', { id: id, label: s.label });
      return { ok: true, id: id, label: s.label };
    }
    function discardStaged(id) {
      const s = staged.get(id);
      if (!s) return { ok: false, error: 'không có đề xuất "' + id + '"' };
      staged.delete(id);
      if (bus) bus.emit('ai.discarded', { id: id, label: s.label });
      return { ok: true, id: id };
    }
    return { stageEdit: stageEdit, listStaged: listStaged, applyStaged: applyStaged, discardStaged: discardStaged };
  }

  /* ---------------- Application Core: ráp tất cả lại ---------------- */
  function createApp(opts) {
    opts = opts || {};
    const bus = createBus();
    const commands = createCommands(bus, { maxUndo: opts.maxUndo || MAX_UNDO });
    const registry = createRegistry();
    const scene = createScene(bus);
    const projects = createProjectManager(bus, commands, opts.storage || createMemoryStorage());
    const ai = createAIStaging(bus, commands);
    const app = { version: VERSION, schemaVersion: SCHEMA_VERSION, bus: bus, commands: commands,
      registry: registry, scene: scene, projects: projects, ai: ai };
    registry.register('eventBus', bus, { role: 'Event Manager (Part 02)' });
    registry.register('commands', commands, { role: 'Command Manager + Undo/Redo (Part 02)' });
    registry.register('scene', scene, { role: 'Scene Manager (Part 02)' });
    registry.register('projects', projects, { role: 'Project Manager (Part 16)' });
    registry.register('aiStaging', ai, { role: 'AI staging — xác nhận trước khi chạm dữ liệu gốc' });
    bus.emit('app.ready', { version: VERSION });
    return app;
  }

  /* ---------------- selfCheck: đo thật bằng Node (không DOM) ---------------- */
  function selfCheck() {
    const checks = [];
    function row(name, ok, value, detail) { checks.push({ name: name, st: ok ? 'PASS' : 'FAIL', value: value || '', detail: detail || '' }); }
    try {
      // 1 · Event bus
      const bus = createBus();
      let gotA = 0, gotB = 0, gotOnce = 0;
      bus.on('pose.changed', function () { gotA++; });
      bus.on('pose.changed', function () { gotB++; });
      bus.once('pose.changed', function () { gotOnce++; });
      bus.emit('pose.changed', { bone: 'Head', frame: 3 });
      bus.emit('pose.changed', { bone: 'Head', frame: 4 });
      row('1 · Event bus: 2 listener nhận đủ 2 emit, once chỉ chạy 1 lần',
        gotA === 2 && gotB === 2 && gotOnce === 1, 'A=' + gotA + ' B=' + gotB + ' once=' + gotOnce);
      const bad = bus.emit('khong.co.event', {});
      row('2 · Event bus: emit event chưa đăng ký bị từ chối', bad.ok === false, bad.error || '');
      const offFn = function () { gotA += 100; };
      bus.on('pose.changed', offFn);
      bus.off('pose.changed', offFn);
      bus.emit('pose.changed', {});
      row('3 · Event bus: off() gỡ đúng listener (không chạy nữa)', gotA === 3, 'A=' + gotA);
      row('4 · Event bus: log ghi đủ 3 emit hợp lệ', bus.getLog().length === 3, 'log=' + bus.getLog().length);

      // 2 · CommandManager: 10 thao tác, undo hết, redo hết
      const app = createApp();
      const state = { pose: { head: 0, arm: 0 }, count: 0 };
      for (let i = 0; i < 10; i++) {
        (function (n) {
          app.commands.dataCommand('set #' + n, state, function (t) { t.pose.head = n * 10; t.pose.arm = n; t.count = n + 1; });
        })(i);
      }
      const after10 = state.pose.head === 90 && state.count === 10;
      const headAfter10 = state.pose.head, countAfter10 = state.count;
      let undoOk = true;
      for (let i = 0; i < 10; i++) { const r = app.commands.undo(); if (!r.ok) undoOk = false; }
      const backToStart = state.pose.head === 0 && state.pose.arm === 0 && state.count === 0;
      const headAfterUndo = state.pose.head, countAfterUndo = state.count;
      const emptyUndo = app.commands.undo();
      let redoOk = true;
      for (let i = 0; i < 10; i++) { const r = app.commands.redo(); if (!r.ok) redoOk = false; }
      const backToEnd = state.pose.head === 90 && state.count === 10;
      row('5 · Undo/Redo: 10 thao tác → state cuối đúng', after10, 'head=' + headAfter10 + ' count=' + countAfter10);
      row('6 · Undo/Redo: undo hết 10 → trả đúng trạng thái ban đầu', undoOk && backToStart, 'head=' + headAfterUndo + ' count=' + countAfterUndo);
      row('7 · Undo/Redo: undo khi rỗng báo lỗi, redo hết 10 → đúng trạng thái cuối', emptyUndo.ok === false && redoOk && backToEnd, 'redoOk=' + redoOk + ' head=' + state.pose.head);
      const redoAfterNew = (function () {
        app.commands.undo();
        app.commands.dataCommand('mới', state, function (t) { t.count = 999; });
        return app.commands.redo();
      })();
      row('8 · Undo/Redo: thao tác mới xóa redo stack', redoAfterNew.ok === false && state.count === 999, 'redo.ok=' + redoAfterNew.ok);

      // 3 · Clip command (không cần POSE — fallback snapshot Map)
      const anim = { tracks: new Map() };
      anim.tracks.set(0, { r: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]), t: null });
      anim.tracks.set(1, { r: new Float32Array([0, 0, 0, 1]), t: new Float32Array([0, 0, 0]) });
      const clipR = app.commands.clipCommand('xoay xương 0', anim, [0, 1], function (a) {
        a.tracks.get(0).r[0] = 0.5; a.tracks.get(1).t[1] = 0.25;
      });
      const clipChanged = anim.tracks.get(0).r[0] === 0.5 && anim.tracks.get(1).t[1] === 0.25;
      app.commands.undo();
      const clipRestored = anim.tracks.get(0).r[0] === 0 && anim.tracks.get(1).t[1] === 0;
      app.commands.redo();
      const clipRedone = anim.tracks.get(0).r[0] === 0.5;
      row('9 · Clip command: sửa track → undo khôi phục → redo đúng', clipR.ok && clipChanged && clipRestored && clipRedone,
        'changed=' + clipChanged + ' restored=' + clipRestored + ' redone=' + clipRedone);

      // 4 · Project round-trip (memory storage)
      const pm = app.projects;
      pm.create('Test Project');
      const p = pm.getProject();
      const ch = newCharacter(null, 'Character_A');
      ch.sourceFile = 'coco.glb'; ch.sourceKind = 'glb'; ch.sourceBytes = 1760444;
      ch.model = { fileName: 'coco.glb', format: 'glb', bytes: 1760444, embedded: false };
      ch.skeleton.bones = [
        { name: 'Root', parent: null, position: [0, 0, 0], rotation: [0, 0, 0, 1], length: 0 },
        { name: 'Hips', parent: 'Root', position: [0, 0.95, 0], rotation: [0, 0, 0, 1], length: 0.1 },
        { name: 'Head', parent: 'Spine', position: [0, 1.55, 0], rotation: [0, 0, 0, 1], length: 0.2 }
      ];
      ch.skeleton.root = 'Root'; ch.skeleton.height = 1.7; ch.analysis = { height: 1.7, bones: 3, meshes: 1, vertices: 1200, warnings: [] };
      ch.rig.bones = ['Root', 'Hips', 'Head']; ch.rig.limits = { Head: { min: [-30, -30, -30], max: [30, 30, 30] } };
      ch.weights.bones = { Hips: { count: 400, totalWeight: 400 } };
      p.characters.push(ch);
      const clip = newAnimationClip('Idle', 30, 30);
      clip.tracks = { Hips: { r: [[0, 0, 0, 1]], t: [[0, 0.95, 0]] }, Head: { r: [[0, 0, 0, 1]] } };
      p.animations.push(clip, newAnimationClip('Walk', 30, 26));
      p.poses.push({ id: 'pose1', name: 'Idle', bones: { Hips: { r: [0, 0, 0, 1] } } });
      pm.touch();
      const before = countFields(p);
      const s = pm.serialize();
      row('10 · Project serialize: đúng schema, có byte + counts', s.ok === true && s.bytes > 0 && s.counts.characters === 1 && s.counts.clips === 2,
        s.ok ? (s.bytes + ' byte, chars=' + s.counts.characters + ' clips=' + s.counts.clips + ' bones=' + s.counts.bones) : s.errors.join('; '));
      const d = deserializeProject(s.json);
      const after = d.ok ? countFields(d.project) : { total: -1 };
      const matched = (function () {
        if (!d.ok) return 0;
        let m = 0;
        for (let i = 0; i < before.paths.length; i++) {
          const path = before.paths[i].split('.');
          let a = p, b = d.project, okA = true, okB = true;
          for (let j = 0; j < path.length; j++) {
            const seg = path[j];
            // segment có thể là "key", "key[0]" hay "key[0][1]" (track r/t là mảng 2 chiều)
            const keyPart = seg.match(/^([^\[\]]*)/)[1];
            if (keyPart) { a = a ? a[keyPart] : undefined; b = b ? b[keyPart] : undefined; }
            const idxs = seg.match(/\[(\d+)\]/g) || [];
            for (let q = 0; q < idxs.length; q++) { const n = +idxs[q].slice(1, -1); a = a ? a[n] : undefined; b = b ? b[n] : undefined; }
            if (a === undefined) okA = false; if (b === undefined) okB = false;
          }
          if (okA && okB && deepEqual(a, b)) m++;
        }
        return m;
      })();
      row('11 · Project round-trip: JSON → parse → mọi field lá khớp', d.ok === true && matched === before.total,
        'field lá ' + matched + '/' + before.total + ' khớp, bytes=' + s.bytes);
      const badJson = deserializeProject('{"schemaVersion": 99}');
      row('12 · Project validate: schema sai / thiếu field bị từ chối', badJson.ok === false, (badJson.errors || []).join('; '));

      // 5 · Version history + recovery (async — trả promise, kiểm ở test file)
      const v1 = pm.saveVersion('v1-baseline');
      p.name = 'Test Project v2';
      const v2 = pm.saveVersion('v2-đổi tên');
      row('13 · Version history: lưu 2 version', v1.ok && v2.ok && pm.listVersions().length === 2, 'count=' + pm.listVersions().length);
      const rv = pm.restoreVersion(0);
      row('14 · Version history: khôi phục v1 → tên về như cũ', rv.ok && pm.getProject().name === 'Test Project', 'name=' + pm.getProject().name);

      // 6 · AI staging: chưa xác nhận thì dữ liệu gốc không đổi
      const target = { x: 1 };
      const st = app.ai.stageEdit('AI: x=5', function () { target.x = 5; }, function () { target.x = 1; }, 'đổi x 1→5');
      const untouched = target.x === 1 && app.ai.listStaged().length === 1;
      const ap = app.ai.applyStaged(st.id);
      const applied = ap.ok && target.x === 5;
      app.commands.undo(); // undo của AI edit cũng qua CommandManager
      const undoneAI = target.x === 1;
      row('15 · AI staging: stage không chạm dữ liệu gốc; apply đổi; undo của AI trả lại', untouched && applied && undoneAI,
        'staged.x=' + target.x + ' applied=' + applied);

      // 7 · Registry + scene
      const reg = app.registry.register('fakeSolver', { solve: function () { return 1; } }, { part: 'test' });
      const dup = app.registry.register('fakeSolver', {});
      row('16 · Registry: đăng ký được, đăng ký trùng bị từ chối', reg.ok && dup.ok === false, 'list=' + app.registry.list().join(','));
      const sc = app.scene.addCharacter('c1', 'Character_A');
      const scDup = app.scene.addCharacter('c1', 'Character_A');
      const act = app.scene.setActive('c1');
      row('17 · Scene: thêm/active character; trùng id bị từ chối', sc.ok && scDup.ok === false && act.ok && app.scene.getState().activeId === 'c1', 'active=' + app.scene.getState().activeId);
      const fromSc = characterFromScene({ name: 'Test', nodes: [{ name: 'Root', parent: null, position: [0, 0, 0] }, { name: 'Hips', parent: 'Root', position: [0, 1, 0] }] }, 'Character_A');
      row('18 · characterFromScene: trích 2 xương từ nodes[]', fromSc.ok && fromSc.character.skeleton.bones.length === 2, 'bones=' + (fromSc.character ? fromSc.character.skeleton.bones.length : 0));
      const fromEmpty = characterFromScene({}, 'X');
      row('19 · characterFromScene: scene rỗng báo missing, không bịa xương', fromEmpty.ok === false && (fromEmpty.missing || []).length > 0, (fromEmpty.missing || []).join('; '));
      const lsAvail = createLocalStorageAdapter().available();
      const idbAvail = createIDBAdapter().available();
      checks.push({ name: '20 · Storage (INFO): localStorage/IndexedDB trong Node', st: 'INFO',
        value: 'localStorage=' + (lsAvail.ok ? 'có' : 'không (' + lsAvail.reason + ')') + ' · IndexedDB=' + (idbAvail.ok ? 'có' : 'không (' + idbAvail.reason + ')'),
        detail: 'Node không có 2 cơ chế này — kiểm thật trên trình duyệt (118_ui_core.js hiện trạng thái).' });
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(function (c) { return c.st === 'PASS'; }).length;
    const fail = checks.filter(function (c) { return c.st === 'FAIL'; }).length;
    return { pass: pass, fail: fail, info: checks.filter(function (c) { return c.st === 'INFO'; }).length, checks: checks };
  }

  const HOOK_SPEC = [
    '1. Nạp file: thêm <script src="src/117_core.js"> + <script src="src/118_ui_core.js"> vào CaRong.html SAU 93_ui_constraints.js (logic trước UI) HOẶC thêm 2 dòng vào NEW_MODULES trong build-carong.py: { file: "src/117_core.js", key: "CORE", label: "Core Engine" }, { file: "src/118_ui_core.js", key: null, label: "UI Core" }. 117_core.js tự đăng ký window.BVHAPP.CORE khi BVHAPP đã có; nếu nạp trước khi BVHAPP tồn tại, Đội 5 gọi CORE.attach(window.BVHAPP) — xem HOOK_SPEC cuối file.',
    '2. Panel: 118_ui_core.js tự gắn khối #corebox vào #p-carongio lúc khởi tạo (không sửa shell). Đội 5 có thể gọi BVHAPP.mountCorePanel(el) để gắn panel vào tab/pane mới thay vì #p-carongio.',
    '3. Undo/Redo: mọi sửa rig/pose/keyframe mới phải qua CORE.commands.dataCommand()/clipCommand() — KHÔNG push trực tiếp vào A.U.undo nữa. Nút Hoàn tác/Làm lại trong panel Core gọi CORE.commands trước, hết stack thì bấm hộ #bPUndo/#bPRedo (legacy).',
    '4. Project: lưu/tải qua CORE.projects (ProjectManager) — panel Core đã nối sẵn nút Lưu/Tải file + localStorage + autosave. Đội khác muốn lưu dữ liệu của mình thì gọi CORE.projects.touch() sau khi sửa project.',
    '5. Event: module khác gửi event qua CORE.bus.emit("ten.event", {...}) — chỉ event trong CORE.EVENT_IDS (hoặc đã registerEvent) mới được nhận. Xem event qua panel Core (nhật ký event).',
    '6. AI: đề xuất sửa của AI phải qua CORE.ai.stageEdit() + applyStaged() sau khi user bấm xác nhận — KHÔNG gọi trực tiếp hàm sửa dữ liệu.',
    '7. Test Node: node test-core-node.js — CORE.selfCheck() + save/load async phải PASS hết (trừ INFO).'
  ];

  // Gắn CORE vào BVHAPP đã có (khi 117 nạp sau 12_ui.js); nếu BVHAPP chưa có
  // (nạp sớm / test), Đội 5 gọi CORE.attach(app) sau.
  function attach(app) {
    if (!app || typeof app !== 'object') return { ok: false, error: 'attach cần BVHAPP object' };
    app.CORE = CORE;
    return { ok: true };
  }

  return { VERSION: VERSION, SCHEMA_VERSION: SCHEMA_VERSION, EVENT_NAMES: EVENT_NAMES, EVENT_IDS: EVENT_IDS,
    registerEvent: registerEvent, createBus: createBus, createCommands: createCommands,
    createRegistry: createRegistry, createScene: createScene,
    newProject: newProject, newCharacter: newCharacter, newSkeleton: newSkeleton,
    newRig: newRig, newWeights: newWeights, newAnimationClip: newAnimationClip,
    validateProject: validateProject, serializeProject: serializeProject,
    deserializeProject: deserializeProject, characterFromScene: characterFromScene,
    countFields: countFields, clone: clone, deepEqual: deepEqual,
    createMemoryStorage: createMemoryStorage, createLocalStorageAdapter: createLocalStorageAdapter,
    createIDBAdapter: createIDBAdapter, createFileAdapter: createFileAdapter,
    createProjectManager: createProjectManager, createAIStaging: createAIStaging,
    createApp: createApp, selfCheck: selfCheck, HOOK_SPEC: HOOK_SPEC, attach: attach };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.CORE = CORE;
if (typeof module !== 'undefined' && module.exports) module.exports = CORE;
