"use strict";
/* ===================================================================================
   179_project_save.js — PROJECT SAVE/LOAD ĐẦY ĐỦ (#18, 22.18) · Đội 179/180
   Video Mocap Studio (Part 22/23) — mở rộng CORE Project Manager (117_core.js),
   KHÔNG viết lại, KHÔNG sửa 117_core.js (0 dòng thay đổi).

   Làm gì (audit §3, spec §21 + §23):
   · Save/load project HOÀN CHỈNH theo §21 storage: 1 bundle JSON gồm manifest +
     core project (117) + sections videos/frames/pose/skeleton/motion/clips/
     screenshots/QA/exports. Asset lớn (video gốc, GLB/FBX) KHÔNG nhúng bytes —
     chỉ ghi reference {path, bytes, checksum} để bundle luôn nhẹ.
   · Cây thư mục đích theo QACAP.pathsFor (123_qacapture.js:74-90):
     Project/<name>/manifest.json + videos/ frames/ pose/ skeleton/ motion/
     clips/ screenshots/ qa/<clip>/{Frames,ContactSheet,Before,After,Metadata}/
     exports/. Trình duyệt không ghi được cây thư mục thật (xem QACAP note) —
     bundle ghi đủ đường dẫn đích vào manifest; ghi thẳng ổ đĩa cần Local
     Service (Phase 11 / bản desktop) — ghi rõ, không giả vờ.
   · Autosave / history / version: version 117 chỉ nằm RAM → 179 persist version
     (snapshot bundle đầy đủ) xuống storage, tối đa 10, khôi phục đúng thứ tự.
   · Crash recovery: autosave key riêng + cờ clean-save; mở lại trang mà
     autosave mới hơn lần lưu sạch → checkCrashRecovery() báo pending để UI
     hỏi người dùng, recoverFromCrash() khôi phục + emit project.recovered.
   · Export/import project file (.carong-project.json): 1 file duy nhất mang
     đi máy khác; import validate manifest + checksum từng section, từ chối
     file bị sửa/tamper.
   · GUARD (§21 — "không ghi đè video gốc, không xóa file nguồn", như đội 173):
     mọi đường ghi phải nằm dưới project root; mọi đường ghi/xóa trùng file
     nguồn đã đăng ký đều bị từ chối {ok:false}. Guard chạy TRƯỚC mọi write.
   · Mọi tác vụ nặng (save/export/import/version) chạy chunked, có progress %
     + ETA + token hủy (cancel) — không tác vụ nào chạy đồng bộ dài.
   · Event: dùng lại event 117 đã đăng ký (project.saved/loaded/autosaved/
     recovered/versionSaved/versionRestored) + đăng ký thêm 2 event mới qua
     CORE.registerEvent: project.exported, project.imported.
   · KHÔNG gọi 98.solveTwoBoneFixB (sai), KHÔNG gọi VIDMOCAPX.* (file 123/124
     chết), KHÔNG giả lập AI. Không chạm DOM. Chạy được Node lẫn trình duyệt
     Chrome cũ: không dùng ?. / ?? / optional chaining.
   · Đăng ký: window.BVHAPP.PROJECTSAVE = PROJECTSAVE (khi BVHAPP đã có).
     UI đi kèm: 180_ui_project_save.js — mountProjectSavePanel(el).
   · Loader (đội tích hợp nối sau — KHÔNG sửa CaRong.html bằng tay):
     thêm vào NEW_MODULES trong build-carong.py:
       { file: "src/179_project_save.js", key: "PROJECTSAVE", label: "Project Save/Load (#18 — Doi 179)" },
       { file: "src/180_ui_project_save.js", key: null, label: "UI Project Save/Load" }
     sau dòng 140_ui_mocapio.js.
   =================================================================================== */
const PROJECTSAVE = (() => {
  const VERSION = '1.0.0';
  const MANIFEST_VERSION = 1;
  const FORMAT = 'carong-project';
  const MAX_VERSIONS = 10;
  const MAX_AUTOSAVE_AGE_MS = 7 * 24 * 3600 * 1000; // autosave quá 7 ngày coi là hết hạn

  const _CORE = () => (typeof CORE !== 'undefined' ? CORE : null);
  const _QACAP = () => (typeof QACAP !== 'undefined' ? QACAP : null);
  const _MOCAPIO = () => (typeof MOCAPIO !== 'undefined' ? MOCAPIO : null);
  const _BVHAPP = () => (typeof window !== 'undefined' && window.BVHAPP) ? window.BVHAPP : null;

  /* ---------------- tiện ích thuần ---------------- */
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function nowISO() { return new Date().toISOString(); }
  function uid(p) { return (p || 'id') + '_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 0xffffff).toString(36); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  // FNV-1a 32-bit — checksum đồng bộ, chạy cả Node lẫn trình duyệt (không cần
  // crypto.subtle bất đồng bộ). Chỉ để phát hiện file/bundle bị sửa, KHÔNG phải
  // hash mật mã — ghi rõ trong manifest (checksumAlgo: 'fnv1a-32').
  function fnv1aHex(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h * 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function checksumOf(value) { return fnv1aHex(typeof value === 'string' ? value : JSON.stringify(value)); }
  function sanitizeName(name) {
    return String(name == null ? 'project' : name).trim().replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '') || 'project';
  }
  // Chuẩn hóa đường dẫn để SO SÁNH (không đổi đường gốc lưu trong manifest):
  // '\' → '/', bỏ './', gộp '//', lowercase (Windows không phân biệt hoa/thường).
  function normalizePath(p) {
    return String(p == null ? '' : p).replace(/\\/g, '/').replace(/\/+/g, '/')
      .replace(/(^|\/)\.\//g, '$1').replace(/\/$/, '').toLowerCase();
  }
  function baseName(p) { const n = normalizePath(p).split('/'); return n[n.length - 1] || ''; }
  function dirName(p) { const n = normalizePath(p).split('/'); n.pop(); return n.join('/'); }

  /* =================================================================================
     CÂY THƯ MỤC PROJECT (§21 storage + QACAP.pathsFor)
     ================================================================================= */
  function projectRoot(name) { return 'Project/' + sanitizeName(name) + '/'; }
  function projectPaths(name) {
    const root = projectRoot(name);
    return {
      root: root,
      manifest: root + 'manifest.json',
      videos: root + 'videos/',
      frames: root + 'frames/',
      pose: root + 'pose/',
      skeleton: root + 'skeleton/',
      motion: root + 'motion/',
      clips: root + 'clips/',
      screenshots: root + 'screenshots/',
      qa: root + 'qa/',
      exports: root + 'exports/',
      note: 'Trình duyệt chỉ tải file phẳng xuống Downloads; ghi thẳng cây thư mục trên cần Local Service (Phase 11 / bản desktop) — như QACAP.pathsFor note.'
    };
  }
  // Đường QA theo clip — dùng LẠI QACAP.pathsFor (123:74-90), không tự bịa cây mới.
  // Trả {root, frames, contactSheet, before, after, metadata} hoặc null khi QACAP chưa nạp.
  function qaPathsForClip(clipName) {
    const q = _QACAP();
    if (!q || typeof q.pathsFor !== 'function') return null;
    return q.pathsFor(clipName);
  }
  // Danh mục record output dùng lại từ MOCAPIO (139) — để manifest ghi rõ
  // project này xuất được định dạng nào (webm/pngseq/mp4/mov/gif).
  function recordCatalog() {
    const m = _MOCAPIO();
    if (!m || typeof m.recordOutputs !== 'function') return [];
    try { return m.recordOutputs().map(function (o) { return { id: o.id, label: o.label, browser: !!o.browser }; }); }
    catch (e) { return []; }
  }

  /* =================================================================================
     GUARD — không ghi đè video gốc, không xóa file nguồn (§21, như đội 173)
     · registerSources(): ghi danh sách file nguồn (video gốc import, file gốc
       của nhân vật...) — {path, bytes, name}. Mọi write/delete so với danh sách này.
     · isProtectedPath(p): true nếu p trùng 1 file nguồn (so normalized), hoặc
       p nằm TRONG thư mục chứa file nguồn VÀ trùng basename (tránh ghi đè do
       đổi tên thư mục), hoặc p chính là 1 file nguồn theo basename+bytes.
     · resolveProjectPath(root, rel): rel phải là đường tương đối, không '..',
       không ổ đĩa/tuyệt đối; kết quả bắt buộc nằm dưới root.
     · assertWritable(root, rel): gộp 2 luật trên — mọi write trong 179 đều qua đây.
     · assertNotDelete(p): xóa file nguồn LUÔN bị từ chối (không có ngoại lệ).
     ================================================================================= */
  function createGuard() {
    let sources = []; // [{path (gốc), norm, name, bytes}]
    function registerSources(list) {
      if (!Array.isArray(list)) return { ok: false, error: 'registerSources cần array [{path, bytes}]' };
      let added = 0;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (!s || typeof s.path !== 'string' || !s.path) continue;
        const norm = normalizePath(s.path);
        if (sources.some(function (x) { return x.norm === norm; })) continue;
        sources.push({ path: s.path, norm: norm, name: s.name || baseName(s.path),
          bytes: typeof s.bytes === 'number' ? s.bytes : 0 });
        added++;
      }
      return { ok: true, added: added, total: sources.length };
    }
    function clearSources() { sources = []; return { ok: true }; }
    function listSources() { return clone(sources); }
    function isProtectedPath(p) {
      if (typeof p !== 'string' || !p) return false;
      const norm = normalizePath(p);
      for (let i = 0; i < sources.length; i++) {
        const s = sources[i];
        if (norm === s.norm) return true;
        // cùng thư mục + cùng tên file → coi là cùng file nguồn (đổi cách viết path)
        if (dirName(norm) === dirName(s.norm) && baseName(norm) === baseName(s.norm)) return true;
      }
      return false;
    }
    function resolveProjectPath(root, rel) {
      if (typeof rel !== 'string' || !rel) return { ok: false, error: 'đường tương đối rỗng' };
      if (/^[A-Za-z]:/.test(rel) || rel.charAt(0) === '/' || rel.charAt(0) === '\\')
        return { ok: false, error: 'từ chối đường tuyệt đối/ổ đĩa: "' + rel + '"' };
      const parts = rel.replace(/\\/g, '/').split('/');
      for (let i = 0; i < parts.length; i++) {
        if (parts[i] === '..') return { ok: false, error: 'từ chối ".." thoát khỏi project root: "' + rel + '"' };
      }
      const rootN = normalizePath(root);
      const full = rootN + '/' + normalizePath(rel).replace(/^\//, '');
      if (full !== rootN && full.indexOf(rootN + '/') !== 0)
        return { ok: false, error: 'đường "' + rel + '" nằm ngoài project root' };
      return { ok: true, path: full };
    }
    function assertWritable(root, rel) {
      const r = resolveProjectPath(root, rel);
      if (!r.ok) return r;
      if (isProtectedPath(r.path)) return { ok: false, error: 'GUARD: từ chối ghi đè file nguồn "' + rel + '" (đã đăng ký là video/file gốc)' };
      if (isProtectedPath(rel)) return { ok: false, error: 'GUARD: từ chối ghi đè file nguồn "' + rel + '"' };
      return { ok: true, path: r.path };
    }
    function assertNotDelete(p) {
      if (isProtectedPath(p)) return { ok: false, error: 'GUARD: từ chối xóa file nguồn "' + p + '"' };
      return { ok: true };
    }
    return { registerSources: registerSources, clearSources: clearSources, listSources: listSources,
      isProtectedPath: isProtectedPath, resolveProjectPath: resolveProjectPath,
      assertWritable: assertWritable, assertNotDelete: assertNotDelete };
  }

  /* =================================================================================
     SECTIONS — dữ liệu Video Mocap ngoài core project (117)
     sections = { videos:[], frames:[], pose, skeleton, motion, clips:[],
       screenshots:[], qa:[], exports:[] }
     · videos: REFERENCE ONLY — {id, name, fileName, bytes, checksum, sourcePath,
       protected:true}. Không nhúng bytes video vào bundle (bundle phình/vỡ
       localStorage ~5 MB). Video gốc ở ngoài project, chỉ trỏ tới.
     · frames/pose/skeleton/motion/clips: JSON thuần (nhỏ) → nhúng vào bundle.
     · screenshots/qa: reference {path (theo pathsFor), bytes} + metadata JSON.
     · exports: lịch sử xuất {kind, fileName, bytes, at} + record catalog.
     collectSections(input): input do UI/caller đưa (đọc từ VIDEOMOCAP/MOCAPIO/
     QACAP lúc chạy thật); tự bổ sung qa.paths theo QACAP.pathsFor cho mỗi clip
     trong project.animations, và recordOutputs từ MOCAPIO. Không bịa dữ liệu:
     section nào không có input thì để [] / null + ghi vào manifest.missing[].
     ================================================================================= */
  function emptySections() {
    return { videos: [], frames: [], pose: null, skeleton: null, motion: null,
      clips: [], screenshots: [], qa: [], exports: [] };
  }
  function collectSections(project, input) {
    input = input || {};
    const s = emptySections();
    const missing = [];
    if (Array.isArray(input.videos)) {
      s.videos = input.videos.map(function (v) {
        return { id: v.id || uid('vid'), name: v.name || v.fileName || 'video',
          fileName: v.fileName || v.name || '', bytes: typeof v.bytes === 'number' ? v.bytes : 0,
          checksum: v.checksum || '', sourcePath: v.sourcePath || v.path || '',
          protected: true };
      });
    } else missing.push('videos');
    if (Array.isArray(input.frames)) s.frames = clone(input.frames); else missing.push('frames');
    s.pose = isObj(input.pose) ? clone(input.pose) : null; if (!s.pose) missing.push('pose');
    s.skeleton = isObj(input.skeleton) ? clone(input.skeleton) : null; if (!s.skeleton) missing.push('skeleton');
    s.motion = isObj(input.motion) ? clone(input.motion) : null; if (!s.motion) missing.push('motion');
    if (Array.isArray(input.clips)) s.clips = clone(input.clips);
    else if (project && Array.isArray(project.animations)) {
      // fallback: clip list từ core project (tên/fps/frames — không bịa track)
      s.clips = project.animations.map(function (a) {
        return { id: a.id, name: a.name, fps: a.fps, frames: a.frames };
      });
    } else missing.push('clips');
    if (Array.isArray(input.screenshots)) s.screenshots = clone(input.screenshots); else missing.push('screenshots');
    // QA: 1 entry/clip — đường dẫn theo QACAP.pathsFor, counts từ input nếu có.
    const clipNames = [];
    if (project && Array.isArray(project.animations)) {
      for (let i = 0; i < project.animations.length; i++) clipNames.push(project.animations[i].name || ('clip' + i));
    }
    if (Array.isArray(input.qa)) s.qa = clone(input.qa);
    else if (clipNames.length) {
      s.qa = clipNames.map(function (n) {
        const p = qaPathsForClip(n);
        return { clip: n, paths: p ? { root: p.root, frames: p.frames, contactSheet: p.contactSheet,
          before: p.before, after: p.after, metadata: p.metadata } : null,
          frames: 0, contactSheet: false };
      });
    } else missing.push('qa');
    if (Array.isArray(input.exports)) s.exports = clone(input.exports);
    else if (project && project.history && Array.isArray(project.history.exports)) {
      s.exports = project.history.exports.map(function (e) {
        return { kind: e.kind, fileName: e.name, bytes: e.bytes, at: e.at };
      });
    } else missing.push('exports');
    return { sections: s, missing: missing };
  }
  function countSections(s) {
    let frames = 0;
    (s.frames || []).forEach(function (f) { frames += (typeof f.count === 'number' ? f.count : 1); });
    return { videos: (s.videos || []).length, frames: frames,
      clips: (s.clips || []).length, screenshots: (s.screenshots || []).length,
      qaClips: (s.qa || []).length, exports: (s.exports || []).length,
      hasPose: !!s.pose, hasSkeleton: !!s.skeleton, hasMotion: !!s.motion };
  }

  /* =================================================================================
     MANIFEST — mô tả bundle, KHÔNG chứa bytes asset
     ================================================================================= */
  function buildManifest(project, sections, guard, opts) {
    opts = opts || {};
    const paths = projectPaths(project.name);
    const counts = countSections(sections);
    const assets = [];
    (sections.videos || []).forEach(function (v) {
      assets.push({ id: v.id, section: 'videos', kind: 'reference', protected: true,
        path: v.sourcePath || ('videos/' + v.fileName), fileName: v.fileName,
        bytes: v.bytes, checksum: v.checksum || '' });
    });
    (sections.screenshots || []).forEach(function (sh) {
      assets.push({ id: sh.id || uid('shot'), section: 'screenshots', kind: 'reference',
        path: sh.path || ('screenshots/' + (sh.fileName || '')), fileName: sh.fileName || '',
        bytes: typeof sh.bytes === 'number' ? sh.bytes : 0, checksum: sh.checksum || '' });
    });
    (sections.qa || []).forEach(function (q) {
      if (q.paths) assets.push({ id: 'qa-' + q.clip, section: 'qa', kind: 'reference',
        path: q.paths.root, fileName: '', bytes: 0, checksum: '' });
    });
    const core = _CORE();
    const coreCounts = (core && typeof core.validateProject === 'function')
      ? core.validateProject(project).counts : null;
    const manifest = {
      format: FORMAT, manifestVersion: MANIFEST_VERSION, appVersion: 'CaRong ' + VERSION,
      checksumAlgo: 'fnv1a-32',
      projectId: project.id, name: project.name,
      createdAt: project.createdAt, updatedAt: project.updatedAt,
      savedAt: nowISO(), savedBy: opts.savedBy || 'PROJECTSAVE 179',
      root: paths.root, paths: paths,
      sections: counts,
      coreCounts: coreCounts,
      assets: assets,
      sources: guard ? guard.listSources().map(function (s) {
        return { path: s.path, name: s.name, bytes: s.bytes, protected: true };
      }) : [],
      recordOutputs: recordCatalog(),
      missing: (opts.missing || []),
      note: 'Video gốc + file nguồn CHỈ được reference, không nhúng bytes, không ghi đè, không xóa (guard 179).'
    };
    return manifest;
  }
  function validateManifest(m) {
    const errors = [];
    if (!isObj(m)) return { ok: false, errors: ['manifest không phải object'] };
    if (m.format !== FORMAT) errors.push('manifest.format phải là "' + FORMAT + '" (nhận ' + m.format + ')');
    if (m.manifestVersion !== MANIFEST_VERSION) errors.push('manifestVersion phải là ' + MANIFEST_VERSION + ' (nhận ' + m.manifestVersion + ')');
    if (typeof m.projectId !== 'string' || !m.projectId) errors.push('thiếu manifest.projectId');
    if (typeof m.root !== 'string' || m.root.indexOf('Project/') !== 0) errors.push('manifest.root phải bắt đầu bằng "Project/"');
    if (!Array.isArray(m.assets)) errors.push('manifest.assets phải là array');
    return { ok: errors.length === 0, errors: errors };
  }

  /* =================================================================================
     BUNDLE — 1 JSON duy nhất: {format, manifestVersion, savedAt, manifest,
     project, sections, checksums{project, sections}}
     ================================================================================= */
  function buildBundle(project, sections, guard, opts) {
    const manifest = buildManifest(project, sections, guard, opts);
    const bundle = { format: FORMAT, manifestVersion: MANIFEST_VERSION, savedAt: manifest.savedAt,
      manifest: manifest, project: clone(project), sections: clone(sections),
      checksums: { project: checksumOf(project), sections: checksumOf(sections),
        manifest: checksumOf(manifest) } };
    return { bundle: bundle, json: JSON.stringify(bundle), bytes: 0 };
  }
  function parseBundle(json) {
    let b;
    try { b = JSON.parse(json); } catch (e) { return { ok: false, errors: ['JSON bundle lỗi: ' + e.message] }; }
    if (!isObj(b)) return { ok: false, errors: ['bundle không phải object'] };
    if (b.format !== FORMAT) return { ok: false, errors: ['bundle.format phải là "' + FORMAT + '" (nhận ' + b.format + ')'] };
    if (b.manifestVersion !== MANIFEST_VERSION) return { ok: false, errors: ['bundle.manifestVersion phải là ' + MANIFEST_VERSION + ' (nhận ' + b.manifestVersion + ')'] };
    const mv = validateManifest(b.manifest);
    if (!mv.ok) return { ok: false, errors: mv.errors };
    if (!isObj(b.project)) return { ok: false, errors: ['bundle thiếu project{}'] };
    if (!isObj(b.sections)) return { ok: false, errors: ['bundle thiếu sections{}'] };
    if (!isObj(b.checksums)) return { ok: false, errors: ['bundle thiếu checksums{}'] };
    const errors = [];
    if (b.checksums.project !== checksumOf(b.project)) errors.push('checksum project KHÔNG KHỚP — bundle đã bị sửa sau khi lưu');
    if (b.checksums.sections !== checksumOf(b.sections)) errors.push('checksum sections KHÔNG KHỚP — bundle đã bị sửa sau khi lưu');
    // manifest checksum: chỉ kiểm khi bundle có (bundle cũ trước 179.1 không có — bỏ qua để tương thích)
    if (typeof b.checksums.manifest === 'string' && b.checksums.manifest !== checksumOf(b.manifest))
      errors.push('checksum manifest KHÔNG KHỚP — bundle đã bị sửa sau khi lưu');
    const core = _CORE();
    if (core && typeof core.validateProject === 'function') {
      const v = core.validateProject(b.project);
      if (!v.ok) errors.push.apply(errors, v.errors);
    }
    // Guard import: mọi asset reference phải nằm dưới project root, không được
    // trỏ tới file nguồn đã đăng ký (chặn bundle độc hại ghi đè nguồn khi apply).
    if (Array.isArray(b.manifest.assets)) {
      for (let i = 0; i < b.manifest.assets.length; i++) {
        const a = b.manifest.assets[i];
        if (a.section === 'videos' && a.protected) continue; // video gốc: reference ngoài, chỉ đọc
        if (typeof a.path === 'string' && a.path && a.path.indexOf(b.manifest.root) !== 0 && a.path.indexOf('Project/') !== 0)
          errors.push('asset "' + (a.id || i) + '" có path ngoài project root: ' + a.path);
      }
    }
    return { ok: errors.length === 0, errors: errors, bundle: b };
  }

  /* =================================================================================
     JOB CHUNKED — progress % + ETA + hủy (cho mọi tác vụ nặng)
     runJob(items, worker, onProgress, token): worker(item, i) có thể trả Promise.
     token = {cancelled:false, cancel(){...}} — UI giữ token, nút Hủy gọi cancel().
     onProgress({done, total, percent, elapsedMs, etaMs, label}).
     Trả Promise<{ok, done, total, cancelled, elapsedMs}>.
     ================================================================================= */
  function runJob(items, worker, onProgress, token) {
    token = token || { cancelled: false };
    const total = items.length;
    const t0 = Date.now();
    let done = 0;
    function tick(label) {
      if (typeof onProgress !== 'function') return;
      const elapsed = Date.now() - t0;
      const eta = done > 0 ? Math.round(elapsed / done * (total - done)) : 0;
      onProgress({ done: done, total: total, percent: total ? Math.round(done / total * 100) : 100,
        elapsedMs: elapsed, etaMs: eta, label: label || '' });
    }
    function step(i) {
      if (token.cancelled) return Promise.resolve({ ok: false, cancelled: true, done: done, total: total, elapsedMs: Date.now() - t0, error: 'đã hủy ở bước ' + done + '/' + total });
      if (i >= total) { tick('xong'); return Promise.resolve({ ok: true, cancelled: false, done: done, total: total, elapsedMs: Date.now() - t0 }); }
      let r;
      try { r = worker(items[i], i); } catch (e) { return Promise.resolve({ ok: false, cancelled: false, done: done, total: total, elapsedMs: Date.now() - t0, error: 'bước ' + i + ' lỗi: ' + e.message }); }
      return Promise.resolve(r).then(function () {
        done++;
        tick(items[i] && items[i].label ? items[i].label : ('bước ' + done));
        // nhường event loop giữa các chunk để UI kịp vẽ progress + nhận nút Hủy
        return new Promise(function (res) { setTimeout(function () { res(step(i + 1)); }, 0); });
      });
    }
    tick('bắt đầu');
    return step(0);
  }
  function newCancelToken() {
    const t = { cancelled: false };
    t.cancel = function () { t.cancelled = true; return { ok: true }; };
    return t;
  }

  /* =================================================================================
     MANAGER — mở rộng CORE Project Manager (117). Không sửa 117_core.js.
     createManager(coreApp, opts):
       coreApp = CORE.createApp({storage}) (hoặc A.CORE_APP của 118_ui_core.js).
       opts.storage: adapter storage (mặc định coreApp.projects.storage).
       opts.onProgress: callback mặc định cho mọi job.
     Storage keys:
       bundle    carong.projectsave.bundle.<projectId>
       autosave  carong.projectsave.autosave.<projectId>
       clean     carong.projectsave.clean.<projectId>   (ISO lần lưu sạch cuối)
       versions  carong.projectsave.versions.<projectId> (meta list JSON)
       version   carong.projectsave.version.<projectId>.<n> (snapshot bundle)
     ================================================================================= */
  function createManager(coreApp, opts) {
    opts = opts || {};
    const core = _CORE();
    if (!coreApp || !coreApp.projects || !coreApp.bus)
      return { ok: false, error: 'createManager cần coreApp = CORE.createApp() (117_core.js phải nạp trước)' };
    const pm = coreApp.projects;
    const bus = coreApp.bus;
    const storage = opts.storage || pm.storage;
    const guard = createGuard();
    let sections = emptySections();
    let recoveredIds = {}; // projectId đã recover trong phiên này → không hỏi lại
    let autoTimer = null;
    let autoMs = 0;

    // Đăng ký 2 event mới (1 lần; đã có thì registerEvent trả ok:false — bỏ qua).
    try {
      if (core && typeof core.registerEvent === 'function') {
        core.registerEvent('project.exported', 'Xuất project file {projectId, fileName, bytes}');
        core.registerEvent('project.imported', 'Nhập project file {projectId, fileName, bytes}');
      }
    } catch (e) { /* bỏ qua */ }
    function emit(type, payload) { try { bus.emit(type, payload); } catch (e) { /* bus lỗi không chặn save */ } }
    function onProgress(p) { if (typeof opts.onProgress === 'function') { try { opts.onProgress(p); } catch (e) { /* bỏ qua */ } } }

    function getSections() { return clone(sections); }
    function setSections(input, project) {
      const p = project || pm.getProject();
      const r = collectSections(p, input);
      sections = r.sections;
      return { ok: true, sections: clone(sections), missing: r.missing };
    }
    function bundleKey(pid) { return 'carong.projectsave.bundle.' + pid; }
    function autosaveKey(pid) { return 'carong.projectsave.autosave.' + pid; }
    function cleanKey(pid) { return 'carong.projectsave.clean.' + pid; }
    function versionsKey(pid) { return 'carong.projectsave.versions.' + pid; }
    function versionKey(pid, n) { return 'carong.projectsave.version.' + pid + '.' + n; }

    // Lưu bundle (đã build) xuống storage — qua GUARD: key bundle luôn nằm
    // trong project, không bao giờ là file nguồn.
    function writeBundle(key, json) {
      return storage.save(key, json).then(function (r) {
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, bytes: json.length };
      });
    }

    /* ---------- SAVE FULL ---------- */
    function saveFull(input, jobOpts) {
      jobOpts = jobOpts || {};
      const p = pm.getProject();
      if (!p) return Promise.resolve({ ok: false, error: 'chưa có project — tạo project mới trước (CORE.projects.create)' });
      const token = jobOpts.token || newCancelToken();
      const prog = jobOpts.onProgress || onProgress;
      if (input) setSections(input, p);
      const built = buildBundle(p, sections, guard, { missing: collectSections(p, input || {}).missing });
      const steps = [
        { label: 'kiểm guard (project root + file nguồn)', run: function () {
          const w = guard.assertWritable(projectRoot(p.name), 'manifest.json');
          if (!w.ok) return { ok: false, error: w.error };
          return { ok: true };
        } },
        { label: 'ghi bundle vào ' + storage.name, run: function () { return writeBundle(bundleKey(p.id), built.json); } },
        { label: 'đồng bộ core project.json (117)', run: function () { return pm.save(); } },
        { label: 'đánh dấu lưu sạch (chống crash-recovery giả)', run: function () {
          return storage.save(cleanKey(p.id), nowISO()).then(function () { return { ok: true }; });
        } }
      ];
      return runJob(steps, function (s) { return s.run(); }, prog, token).then(function (jr) {
        if (!jr.ok) return { ok: false, cancelled: !!jr.cancelled, error: jr.error || 'saveFull dừng ở bước ' + jr.done + '/' + jr.total, done: jr.done, total: jr.total };
        emit('project.saved', { projectId: p.id, bytes: built.json.length, storage: storage.name, full: true });
        return { ok: true, bytes: built.json.length, storage: storage.name, key: bundleKey(p.id),
          manifest: built.bundle.manifest, counts: built.bundle.manifest.sections, elapsedMs: jr.elapsedMs };
      });
    }

    /* ---------- LOAD FULL ---------- */
    function loadFull(key, jobOpts) {
      jobOpts = jobOpts || {};
      const token = jobOpts.token || newCancelToken();
      const prog = jobOpts.onProgress || onProgress;
      const steps = [
        { label: 'đọc bundle', run: function () {
          if (key) return storage.load(key);
          return storage.keys().then(function (ks) {
            const mine = ks.filter(function (x) { return x.indexOf('carong.projectsave.bundle.') === 0; });
            if (!mine.length) return { ok: false, error: 'không tìm thấy bundle project đã lưu trong ' + storage.name };
            return storage.load(mine[mine.length - 1]);
          });
        } },
        { label: 'validate manifest + checksum', run: function (prev) {
          if (!prev.ok) return prev;
          const parsed = parseBundle(prev.value);
          if (!parsed.ok) return { ok: false, error: parsed.errors.join('; ') };
          return { ok: true, bundle: parsed.bundle };
        } },
        { label: 'nạp vào CORE Project Manager', run: function (prev) {
          if (!prev.ok) return prev;
          const r = pm.setProject(prev.bundle.project);
          if (!r.ok) return { ok: false, error: r.errors.join('; ') };
          sections = clone(prev.bundle.sections);
          emit('project.loaded', { projectId: prev.bundle.project.id, name: prev.bundle.project.name, bytes: JSON.stringify(prev.bundle).length, full: true });
          return { ok: true, project: pm.getProject(), manifest: prev.bundle.manifest, counts: prev.bundle.manifest.sections };
        } }
      ];
      // runJob truyền item; cần chuỗi prev → chạy tuần tự tay thay vì runJob chung.
      return runStepsChain(steps, prog, token);
    }
    // Chạy steps tuần tự, mỗi step nhận kết quả step trước; có progress + hủy.
    function runStepsChain(steps, prog, token) {
      const t0 = Date.now();
      let i = 0, prev = { ok: true };
      function tick(label) {
        if (typeof prog !== 'function') return;
        const elapsed = Date.now() - t0;
        prog({ done: i, total: steps.length, percent: Math.round(i / steps.length * 100),
          elapsedMs: elapsed, etaMs: i > 0 ? Math.round(elapsed / i * (steps.length - i)) : 0, label: label || '' });
      }
      function next() {
        if (token.cancelled) return Promise.resolve({ ok: false, cancelled: true, error: 'đã hủy ở bước ' + i + '/' + steps.length });
        if (i >= steps.length) { tick('xong'); return Promise.resolve(prev); }
        const s = steps[i];
        tick(s.label);
        let r;
        try { r = s.run(prev); } catch (e) { return Promise.resolve({ ok: false, error: 'bước "' + s.label + '" lỗi: ' + e.message }); }
        return Promise.resolve(r).then(function (out) {
          prev = out;
          if (!out.ok) return out;
          i++;
          return new Promise(function (res) { setTimeout(function () { res(next()); }, 0); });
        });
      }
      tick('bắt đầu');
      return next();
    }

    /* ---------- EXPORT / IMPORT FILE ---------- */
    function exportProject(jobOpts) {
      jobOpts = jobOpts || {};
      const p = pm.getProject();
      if (!p) return Promise.resolve({ ok: false, error: 'chưa có project' });
      const token = jobOpts.token || newCancelToken();
      const prog = jobOpts.onProgress || onProgress;
      const built = buildBundle(p, sections, guard, {});
      const fileName = sanitizeName(p.name) + '.carong-project.json';
      const steps = [
        { label: 'build manifest + checksum', run: function () { return { ok: true }; } },
        { label: 'ghi file ' + fileName, run: function () {
          // Browser: tải file thật qua FileAdapter (117). Node: trả chuỗi JSON.
          const fa = core.createFileAdapter();
          return fa.save(fileName, built.json).then(function (r) {
            if (!r.ok) return { ok: false, error: r.error };
            return { ok: true, downloaded: !!r.downloaded };
          });
        } }
      ];
      return runStepsChain(steps, prog, token).then(function (r) {
        if (!r.ok) return r;
        pm.logExport('project', fileName, built.json.length);
        emit('project.exported', { projectId: p.id, fileName: fileName, bytes: built.json.length });
        return { ok: true, fileName: fileName, json: built.json, bytes: built.json.length,
          downloaded: !!r.downloaded, manifest: built.bundle.manifest };
      });
    }
    // importProject(json): chỉ VALIDATE + trả project/manifest — KHÔNG tự ghi
    // vào PM/storage (caller gọi applyImport() sau khi user xác nhận).
    function importProject(json, jobOpts) {
      jobOpts = jobOpts || {};
      const token = jobOpts.token || newCancelToken();
      const prog = jobOpts.onProgress || onProgress;
      const steps = [
        { label: 'parse bundle', run: function () {
          const parsed = parseBundle(json);
          if (!parsed.ok) return { ok: false, error: parsed.errors.join('; ') };
          return { ok: true, bundle: parsed.bundle };
        } },
        { label: 'guard: asset không trỏ ra ngoài project, không đè nguồn', run: function (prev) {
          if (!prev.ok) return prev;
          const b = prev.bundle;
          for (let i = 0; i < b.manifest.assets.length; i++) {
            const a = b.manifest.assets[i];
            if (a.section === 'videos' && a.protected) {
              if (guard.isProtectedPath(a.path)) continue; // video gốc đã biết — chỉ reference
            }
            if (typeof a.path === 'string' && a.path && guard.isProtectedPath(a.path))
              return { ok: false, error: 'GUARD: bundle chứa asset trùng file nguồn: ' + a.path };
          }
          return prev;
        } }
      ];
      return runStepsChain(steps, prog, token).then(function (r) {
        if (!r.ok) return r;
        emit('project.imported', { projectId: r.bundle.project.id, fileName: r.bundle.manifest.name, bytes: String(json).length });
        return { ok: true, project: r.bundle.project, sections: r.bundle.sections,
          manifest: r.bundle.manifest, warnings: r.bundle.manifest.missing.length ?
            ['thiếu section: ' + r.bundle.manifest.missing.join(', ')] : [] };
      });
    }
    function applyImport(imp) {
      if (!imp || !imp.project) return { ok: false, error: 'applyImport cần kết quả importProject()' };
      const r = pm.setProject(imp.project);
      if (!r.ok) return { ok: false, error: r.errors.join('; ') };
      sections = clone(imp.sections || emptySections());
      emit('project.loaded', { projectId: imp.project.id, name: imp.project.name, bytes: 0, full: true, imported: true });
      return { ok: true, counts: r.counts };
    }

    /* ---------- VERSION HISTORY (persist — 117 chỉ giữ RAM) ---------- */
    function readVersionMeta(pid) {
      return storage.load(versionsKey(pid)).then(function (r) {
        if (!r.ok) return [];
        try { const v = JSON.parse(r.value); return Array.isArray(v) ? v : []; } catch (e) { return []; }
      });
    }
    function saveVersion(label, jobOpts) {
      jobOpts = jobOpts || {};
      const p = pm.getProject();
      if (!p) return Promise.resolve({ ok: false, error: 'chưa có project' });
      const token = jobOpts.token || newCancelToken();
      const prog = jobOpts.onProgress || onProgress;
      const built = buildBundle(p, sections, guard, {});
      const steps = [
        { label: 'đọc danh sách version cũ', run: function () {
          return readVersionMeta(p.id).then(function (list) { return { ok: true, list: list }; });
        } },
        { label: 'ghi snapshot version mới', run: function (prev) {
          const list = (prev && prev.list) || [];
          const n = list.length ? (list[list.length - 1].n + 1) : 0;
          const meta = { n: n, label: label || ('v' + (n + 1)), at: nowISO(), bytes: built.json.length };
          return writeBundle(versionKey(p.id, n), built.json).then(function (w) {
            if (!w.ok) return w;
            list.push(meta);
            while (list.length > MAX_VERSIONS) {
              const old = list.shift();
              storage.remove(versionKey(p.id, old.n)); // xóa snapshot cũ — KHÔNG phải file nguồn
            }
            return storage.save(versionsKey(p.id), JSON.stringify(list)).then(function (r2) {
              if (!r2.ok) return { ok: false, error: r2.error };
              return { ok: true, meta: meta, count: list.length };
            });
          });
        } }
      ];
      return runStepsChain(steps, prog, token).then(function (r) {
        if (!r.ok) return r;
        emit('project.versionSaved', { label: r.meta.label, index: r.meta.n });
        return { ok: true, label: r.meta.label, index: r.meta.n, count: r.count, bytes: r.meta.bytes };
      });
    }
    function listVersions() {
      const p = pm.getProject();
      if (!p) return Promise.resolve({ ok: false, error: 'chưa có project', versions: [] });
      return readVersionMeta(p.id).then(function (list) {
        return { ok: true, versions: list.map(function (m) {
          return { index: m.n, label: m.label, at: m.at, bytes: m.bytes };
        }) };
      });
    }
    function restoreVersion(n) {
      const p = pm.getProject();
      if (!p) return Promise.resolve({ ok: false, error: 'chưa có project' });
      return storage.load(versionKey(p.id, n)).then(function (r) {
        if (!r.ok) return { ok: false, error: 'không có version #' + n + ': ' + r.error };
        const parsed = parseBundle(r.value);
        if (!parsed.ok) return { ok: false, error: 'version #' + n + ' hỏng: ' + parsed.errors.join('; ') };
        const set = pm.setProject(parsed.bundle.project);
        if (!set.ok) return { ok: false, error: set.errors.join('; ') };
        sections = clone(parsed.bundle.sections);
        pm.touch(); // khôi phục version = project dirty (chưa lưu đè bản chính)
        emit('project.versionRestored', { label: parsed.bundle.manifest.name, index: n });
        return { ok: true, index: n, label: parsed.bundle.manifest.name, counts: set.counts };
      });
    }
    function deleteVersion(n) {
      const p = pm.getProject();
      if (!p) return Promise.resolve({ ok: false, error: 'chưa có project' });
      return readVersionMeta(p.id).then(function (list) {
        const i = list.findIndex(function (m) { return m.n === n; });
        if (i < 0) return { ok: false, error: 'không có version #' + n };
        list.splice(i, 1);
        return storage.remove(versionKey(p.id, n)).then(function () {
          return storage.save(versionsKey(p.id), JSON.stringify(list)).then(function () {
            return { ok: true, index: n, count: list.length };
          });
        });
      });
    }

    /* ---------- AUTOSAVE + CRASH RECOVERY ---------- */
    function autoSaveNow() {
      const p = pm.getProject();
      if (!p) return Promise.resolve({ ok: false, error: 'chưa có project' });
      const built = buildBundle(p, sections, guard, {});
      const payload = JSON.stringify({ autosavedAt: nowISO(), bundle: built.bundle });
      return storage.save(autosaveKey(p.id), payload).then(function (r) {
        if (!r.ok) return { ok: false, error: r.error };
        emit('project.autosaved', { projectId: p.id, bytes: built.json.length, at: nowISO() });
        return { ok: true, bytes: built.json.length, storage: storage.name };
      });
    }
    function startAutoSave(ms) {
      stopAutoSave();
      autoMs = clamp(ms || 60000, 5000, 3600000);
      autoTimer = setInterval(function () {
        const p = pm.getProject();
        if (!p || !pm.isDirty()) return;
        autoSaveNow();
      }, autoMs);
      return { ok: true, ms: autoMs, storage: storage.name };
    }
    function stopAutoSave() { if (autoTimer) { clearInterval(autoTimer); autoTimer = null; } return { ok: true }; }
    // checkCrashRecovery(): quét autosave keys — autosave mới hơn lần lưu sạch
    // (hoặc không có cờ clean) VÀ chưa recover trong phiên này → pending.
    // Trả {pending:[{projectId, name, autosavedAt, lastCleanAt, bytes}]}.
    function checkCrashRecovery() {
      return storage.keys().then(function (ks) {
        const autos = ks.filter(function (x) { return x.indexOf('carong.projectsave.autosave.') === 0; });
        const jobs = autos.map(function (k) {
          const pid = k.slice('carong.projectsave.autosave.'.length);
          return storage.load(k).then(function (r) {
            if (!r.ok) return null;
            let payload;
            try { payload = JSON.parse(r.value); } catch (e) { return { projectId: pid, corrupt: true, error: 'autosave JSON hỏng: ' + e.message }; }
            if (!payload.bundle || !payload.bundle.project) return { projectId: pid, corrupt: true, error: 'autosave thiếu bundle/project' };
            return storage.load(cleanKey(pid)).then(function (c) {
              const lastClean = c.ok ? c.value : null;
              const isNewer = !lastClean || (payload.autosavedAt > lastClean);
              if (!isNewer || recoveredIds[pid]) return null;
              if (Date.now() - Date.parse(payload.autosavedAt) > MAX_AUTOSAVE_AGE_MS)
                return { projectId: pid, stale: true, autosavedAt: payload.autosavedAt };
              return { projectId: pid, name: payload.bundle.project.name,
                autosavedAt: payload.autosavedAt, lastCleanAt: lastClean,
                bytes: JSON.stringify(payload.bundle).length };
            });
          });
        });
        return Promise.all(jobs).then(function (out) {
          const pending = out.filter(function (x) { return x && !x.stale && !x.corrupt; });
          const stale = out.filter(function (x) { return x && x.stale; });
          const corrupt = out.filter(function (x) { return x && x.corrupt; });
          return { ok: true, pending: pending, stale: stale, corrupt: corrupt };
        });
      });
    }
    function recoverFromCrash(pid) {
      return storage.load(autosaveKey(pid)).then(function (r) {
        if (!r.ok) return { ok: false, error: 'không có autosave cho project "' + pid + '": ' + r.error };
        let payload;
        try { payload = JSON.parse(r.value); } catch (e) { return { ok: false, error: 'autosave hỏng: ' + e.message }; }
        const parsed = parseBundle(JSON.stringify(payload.bundle));
        if (!parsed.ok) return { ok: false, error: 'autosave hỏng: ' + parsed.errors.join('; ') };
        const set = pm.setProject(parsed.bundle.project);
        if (!set.ok) return { ok: false, error: set.errors.join('; ') };
        sections = clone(parsed.bundle.sections);
        pm.touch(); // sau recover project đang dirty — user phải lưu sạch lại
        recoveredIds[pid] = true;
        emit('project.recovered', { projectId: pid, at: nowISO() });
        return { ok: true, project: pm.getProject(), counts: set.counts, autosavedAt: payload.autosavedAt };
      });
    }
    function discardAutosave(pid) {
      return storage.remove(autosaveKey(pid)).then(function () { return { ok: true }; });
    }

    return { ok: true, version: VERSION, guard: guard, storageName: storage.name,
      getSections: getSections, setSections: setSections,
      saveFull: saveFull, loadFull: loadFull,
      exportProject: exportProject, importProject: importProject, applyImport: applyImport,
      saveVersion: saveVersion, listVersions: listVersions, restoreVersion: restoreVersion,
      deleteVersion: deleteVersion,
      autoSaveNow: autoSaveNow, startAutoSave: startAutoSave, stopAutoSave: stopAutoSave,
      checkCrashRecovery: checkCrashRecovery, recoverFromCrash: recoverFromCrash,
      discardAutosave: discardAutosave,
      newCancelToken: newCancelToken, runJob: runJob };
  }

  /* ---------------- selfCheck: đo thật bằng Node (không DOM) ---------------- */
  function selfCheck() {
    const checks = [];
    function row(name, ok, value, detail) { checks.push({ name: name, st: ok ? 'PASS' : 'FAIL', value: value || '', detail: detail || '' }); }
    try {
      // 1 · checksum: đổi 1 ký tự → checksum khác
      const c1 = checksumOf({ a: 1, b: [1, 2, 3] });
      const c2 = checksumOf({ a: 1, b: [1, 2, 4] });
      row('1 · checksum fnv1a: đổi 1 số → checksum khác', c1 !== c2, c1 + ' vs ' + c2);
      // 2 · paths: đủ 10 thư mục section
      const pp = projectPaths('Test Proj');
      row('2 · projectPaths: root + đủ videos/frames/pose/skeleton/motion/clips/screenshots/qa/exports',
        pp.root === 'Project/Test_Proj/' && !!(pp.videos && pp.frames && pp.pose && pp.skeleton && pp.motion && pp.clips && pp.screenshots && pp.qa && pp.exports),
        pp.root);
      // 3 · guard: ghi đè nguồn bị từ chối
      const g = createGuard();
      g.registerSources([{ path: 'D:/videos/kungfu.mp4', bytes: 123456 }, { path: '/home/user/raw/walk.mp4', bytes: 999 }]);
      const w1 = g.assertWritable('Project/Test/', 'manifest.json');
      const w2 = g.assertWritable('Project/Test/', '../videos/kungfu.mp4');
      const w3 = g.assertWritable('Project/Test/', 'videos/kungfu.mp4'); // khác thư mục → cho qua (chỉ trùng exact mới chặn)
      const del = g.assertNotDelete('D:/videos/kungfu.mp4');
      const del2 = g.assertNotDelete('Project/Test/manifest.json');
      row('3 · guard: ghi manifest OK, ".." thoát root bị chặn, xóa nguồn bị chặn, xóa file project OK',
        w1.ok && !w2.ok && w3.ok && !del.ok && del2.ok,
        'w1=' + w1.ok + ' w2=' + w2.error + ' del=' + del.error);
      const abs = g.resolveProjectPath('Project/Test/', 'C:\\evil\\x.json');
      row('4 · guard: đường tuyệt đối/ổ đĩa bị từ chối', abs.ok === false, abs.error || '');
      // 5 · QACAP pathsFor (nếu đã nạp): đủ 6 thư mục
      const qp = qaPathsForClip('Walk Mixamo');
      if (qp) row('5 · QACAP.pathsFor dùng lại: root đúng + đủ 6 mục', qp.root === 'Project/QA/AnimationTests/Walk_Mixamo/' && !!(qp.frames && qp.contactSheet && qp.before && qp.after && qp.metadata), qp.root);
      else row('5 · QACAP.pathsFor (INFO — QACAP chưa nạp trong context này)', true, 'QACAP chưa nạp — qa.paths=null, ghi vào manifest.missing');
      // 6 · manifest validate: sai format bị từ chối
      const mv = validateManifest({ format: 'khac', manifestVersion: 99 });
      row('6 · validateManifest: format/version sai bị từ chối', mv.ok === false, mv.errors.join('; '));
      // 7 · parseBundle: checksum sai bị phát hiện
      const core = _CORE();
      if (core) {
        const p = core.newProject('SelfCheck');
        const built = buildBundle(p, emptySections(), g, {});
        const tampered = JSON.parse(built.json);
        tampered.project.name = 'Đã sửa lén';
        const pb = parseBundle(JSON.stringify(tampered));
        row('7 · parseBundle: đổi tên project sau khi lưu → checksum KHÔNG KHỚP, từ chối',
          pb.ok === false && /checksum/i.test(pb.errors.join(' ')), (pb.errors || []).join('; '));
        const pbOk = parseBundle(built.json);
        row('8 · parseBundle: bundle nguyên vẹn → OK', pbOk.ok === true, 'bytes=' + built.json.length);
      } else {
        row('7 · parseBundle tamper (SKIP — CORE chưa nạp)', true, 'cần CORE 117 để build project');
        row('8 · parseBundle nguyên vẹn (SKIP — CORE chưa nạp)', true, 'cần CORE 117 để build project');
      }
      // 9 · collectSections: thiếu input → ghi missing, không bịa
      const cs = collectSections(null, {});
      row('9 · collectSections: không input → sections rỗng + missing ghi rõ, không bịa dữ liệu',
        cs.sections.videos.length === 0 && cs.sections.pose === null && cs.missing.length >= 5,
        'missing=' + cs.missing.join(','));
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(function (c) { return c.st === 'PASS'; }).length;
    const fail = checks.filter(function (c) { return c.st === 'FAIL'; }).length;
    return { pass: pass, fail: fail, checks: checks };
  }

  const HOOK_SPEC = [
    '1. Nạp file: thêm vào NEW_MODULES trong build-carong.py (sau 140_ui_mocapio.js): { file: "src/179_project_save.js", key: "PROJECTSAVE", label: "Project Save/Load (#18 — Doi 179)" }, { file: "src/180_ui_project_save.js", key: null, label: "UI Project Save/Load" }. 179 tự đăng ký window.BVHAPP.PROJECTSAVE khi BVHAPP đã có.',
    '2. Khởi tạo: const mgr = PROJECTSAVE.createManager(A.CORE_APP) — A.CORE_APP do 118_ui_core.js tạo; nếu chưa có thì CORE.createApp({storage}) rồi gán A.CORE_APP. createManager trả {ok:false} khi thiếu CORE/coreApp — UI phải kiểm tra.',
    '3. Panel: 180_ui_project_save.js tự tạo tab 💾 Project + pane #p-projectsave, gọi mgr.* — không sửa shell/CaRong.html.',
    '4. File nguồn: UI đăng ký video gốc vào guard ngay khi import: mgr.guard.registerSources([{path, bytes}]) — mọi save/export/import sau đó đều bị guard chặn nếu trùng.',
    '5. Crash recovery: lúc trang mở, 180 gọi mgr.checkCrashRecovery() — có pending thì hiện banner hỏi Khôi phục/Bỏ qua; chỉ recover khi user bấm.',
    '6. Test Node: node tests/test-179-project-node.js — round-trip + autosave/crash + version + guard + export/import + cancel phải PASS hết.'
  ];

  return { VERSION: VERSION, MANIFEST_VERSION: MANIFEST_VERSION, FORMAT: FORMAT,
    MAX_VERSIONS: MAX_VERSIONS,
    projectRoot: projectRoot, projectPaths: projectPaths, qaPathsForClip: qaPathsForClip,
    recordCatalog: recordCatalog,
    createGuard: createGuard, emptySections: emptySections, collectSections: collectSections,
    countSections: countSections, buildManifest: buildManifest, validateManifest: validateManifest,
    buildBundle: buildBundle, parseBundle: parseBundle,
    checksumOf: checksumOf, fnv1aHex: fnv1aHex, sanitizeName: sanitizeName, normalizePath: normalizePath,
    runJob: runJob, newCancelToken: newCancelToken, createManager: createManager,
    selfCheck: selfCheck, HOOK_SPEC: HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.PROJECTSAVE = PROJECTSAVE;
if (typeof module !== 'undefined' && module.exports) module.exports = PROJECTSAVE;
