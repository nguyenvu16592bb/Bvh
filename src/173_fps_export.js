"use strict";
/* ===================================================================================
   173_fps_export.js — FPS + Export Hardening, luật kiểm T17 (Đội 173/174, vòng Video Mocap)
   Module BVHAPP.FPSX — logic thuần, KHÔNG chạm DOM.
   Vấn đề gốc (AUDIT-VIDEOMOCAP.md §3, ưu tiên 1): FBX writer hardcode 30 fps
   (05_fbx.js:177 lấy mẫu 30fps lúc đọc, :189 const fps = 30, :348 TimeMode = 6)
   → clip 240f@24fps xuất ra thành 300f@30fps trong mọi file FBX. Đội này sửa 05,
   module này là luật kiểm + gate + guard đi kèm.
   Nội dung:
     · timeModeForFps / fpsFromTimeMode — bảng map FBX TimeMode (FBX SDK FbxTime::EMode),
       dùng chung với 05_fbx.js (05 export 2 hàm này; ở đây có bản mirror để chạy
       được cả khi 05 chưa nạp — test-173 kiểm 2 bản khớp nhau).
     · checkFpsExport — luật T17: fps khai báo của clip lúc xuất (RigClaude chưa có).
     · attachFpsMetadata — ghi fps vào metadata từng định dạng. LƯU Ý QUAN TRỌNG:
       GLB/glTF KHÔNG có trường fps — chỉ lưu thời gian key bằng giây; fps chỉ ghi
       trong metadata kèm theo file (meta trả về + asset.extras nếu writer hỗ trợ),
       KHÔNG bịa fps vào trong file GLB. FBX ghi TimeMode + CustomFrameRate + fps
       từng clip ở stack (CarongFPS). BVH ghi Frame Time = 1/fps (04_bvh.js đã đúng).
     · formatGate / availableFormats — DAE/USD gate: chỉ hiện định dạng đã implement
       + verify thật. USD hiện CHƯA CÓ (109 exportUSD), DAE không có writer trong repo
       → cả hai đều {available:false, status:'CHƯA CÓ'} + lý do, cấm giả vờ.
     · guardExportPath / checkExportPaths / forbidDeleteSource — luật "không ghi đè
       video gốc / không xóa nguồn" thành guard + test (test-173).
   Bẫy: KHÔNG gọi 98.solveTwoBoneFixB, KHÔNG gọi VIDMOCAPX.* (123/124 chết).
   =================================================================================== */
const FPSX = (() => {
  const VERSION = '173-fpsx-1';
  /* Tra cứu module khác: cùng mẫu 109_export.js (const top-level trong classic
     script chỉ sống trong global LEXICAL scope — globalThis[n] KHÔNG thấy). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'BVH': return typeof BVH !== 'undefined' ? BVH : undefined;
    case 'FBX': return typeof FBX !== 'undefined' ? FBX : undefined;
    case 'GLTF': return typeof GLTF !== 'undefined' ? GLTF : undefined;
    case 'EXPORTX': return typeof EXPORTX !== 'undefined' ? EXPORTX : undefined;
    case 'BVHEXPORT': return typeof BVHEXPORT !== 'undefined' ? BVHEXPORT : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };

  const FPS_STANDARD = [12, 24, 25, 30, 60, 120];
  const FPS_MIN = 1, FPS_MAX = 240;
  /* FBX TimeMode (FbxTime::EMode): mode → fps. 7 = 30 drop-frame (hiển thị 30),
     8/9 = NTSC 29.97, 12 = 1000fps (hiếm), 0 = Default (đọc CustomFrameRate nếu có). */
  const TIME_MODE_FPS = { 1: 120, 2: 100, 3: 60, 4: 50, 5: 48, 6: 30, 7: 30, 8: 29.97, 9: 29.97, 10: 25, 11: 24, 12: 1000, 14: 96, 15: 72, 16: 59.94 };
  const TIME_MODE_LABEL = { 0: 'Default', 1: 'Frames120', 2: 'Frames100', 3: 'Frames60', 4: 'Frames50', 5: 'Frames48', 6: 'Frames30', 7: 'Frames30Drop', 8: 'FramesNTSCDrop', 9: 'FramesNTSCFull', 10: 'FramesPAL', 11: 'FramesCinema (24)', 12: 'Frames1000', 13: 'Custom', 14: 'Frames96', 15: 'Frames72', 16: 'Frames59.94' };
  const SNAP_TOL = 0.02; // |fps - chuẩn| ≤ 0.02 thì coi là fps chuẩn đó (BVH 1/0.0416667 = 23,99998 → 24)
  /* Thứ tự ưu tiên khi snap: 29.97 → mode 9 (NTSCFull, không drop) thay vì mode 8
     (NTSCDrop, cùng 29.97) — tránh kết quả phụ thuộc thứ tự duyệt key object. */
  const STANDARD_MODES = [[120, 1], [100, 2], [96, 14], [72, 15], [60, 3], [59.94, 16], [50, 4], [48, 5], [30, 6], [29.97, 9], [25, 10], [24, 11]];

  /* fps → {mode, fps (đã snap nếu khớp chuẩn), custom, label}. Ưu tiên FBX (05) khi có. */
  function timeModeForFps(fps) {
    const F = has('FBX');
    if (F && F.timeModeForFps) return F.timeModeForFps(fps);
    if (!isFinite(fps) || fps <= 0) return { mode: 6, fps: 30, custom: false, label: TIME_MODE_LABEL[6], note: 'fps không hợp lệ → mặc định 30' };
    let best = null;
    for (const [f, m] of STANDARD_MODES) {
      if (Math.abs(fps - f) <= SNAP_TOL && (!best || Math.abs(fps - f) < Math.abs(fps - best.fps))) best = { mode: m, fps: f };
    }
    if (best) return { mode: best.mode, fps: best.fps, custom: false, label: TIME_MODE_LABEL[best.mode] };
    if (fps >= FPS_MIN && fps <= FPS_MAX) return { mode: 13, fps: +fps, custom: true, label: TIME_MODE_LABEL[13] };
    return { mode: 6, fps: 30, custom: false, label: TIME_MODE_LABEL[6], note: 'fps ngoài 1–240 → mặc định 30' };
  }
  /* TimeMode (+ CustomFrameRate khi mode 13/0) → fps. Ưu tiên FBX (05) khi có. */
  function fpsFromTimeMode(mode, customRate) {
    const F = has('FBX');
    if (F && F.fpsFromTimeMode) return F.fpsFromTimeMode(mode, customRate);
    if (mode === 13 || mode === 0) {
      const c = +customRate;
      return (isFinite(c) && c > 0) ? c : 30;
    }
    return TIME_MODE_FPS[mode] || 30;
  }
  const fmtFps = f => (f == null || !isFinite(f)) ? '—' : (+f.toFixed(3)).toString();

  /* ================= T17 — luật kiểm FPS metadata lúc xuất ================= */
  /* checkFpsExport(sc, anims, opts)
     opts: {sourceFps (fps khai báo của nguồn — video/BVH/gốc), sourcePath,
            exportFps (fps đích nếu người dùng chủ động đổi qua prepareAnims),
            sourceDurationSec, format ('fbx'|'glb'|'gltf'|'bvh'|...)}
     Trả {id:'T17', ok, pass, warn, fail, checks:[{id,name,st,value,detail}], verdict}
     st: PASS | WARN | FAIL (khớp format checks của EXPORTX.validateExport). */
  function checkFpsExport(sc, anims, opts = {}) {
    const checks = [];
    const mk = (id, name, st, value, detail) => { checks.push({ id, name, st, value, detail: detail || '' }); };
    const list = Array.isArray(anims) ? anims : [];
    const srcFps = (opts.sourceFps != null && isFinite(+opts.sourceFps)) ? +opts.sourceFps : null;
    const expFps = (opts.exportFps != null && isFinite(+opts.exportFps)) ? +opts.exportFps : null;

    // T17.1 — mọi clip phải khai fps hợp lệ (số > 0). Thiếu fps = FAIL (không đoán mò).
    const noFps = list.filter(a => a == null || !isFinite(a.fps) || a.fps <= 0);
    mk('fps-declared', 'FPS khai báo', noFps.length ? 'FAIL' : 'PASS',
      list.length ? list.map(a => a.name + ': ' + fmtFps(a.fps) + 'fps').join(' · ') : 'không có clip',
      noFps.length ? 'Clip thiếu fps hợp lệ: ' + noFps.map(a => (a && a.name) || '?').join(', ') + ' — không xuất được, phải gán fps từ nguồn trước.' : '');

    // T17.2 — fps chuẩn (12/24/25/30/60/120) hay fps lẻ hợp lệ (1–240)? Lẻ → WARN (app đích có thể phát sai tốc độ).
    const fpsSet = [...new Set(list.filter(a => a && isFinite(a.fps)).map(a => a.fps))];
    const odd = fpsSet.filter(f => !FPS_STANDARD.some(s => Math.abs(f - s) <= SNAP_TOL) && !(f >= FPS_MIN && f <= FPS_MAX));
    const nonStd = fpsSet.filter(f => !FPS_STANDARD.some(s => Math.abs(f - s) <= SNAP_TOL) && f >= FPS_MIN && f <= FPS_MAX);
    mk('fps-standard', 'FPS chuẩn', odd.length ? 'FAIL' : (nonStd.length ? 'WARN' : 'PASS'),
      'fps: ' + (fpsSet.map(fmtFps).join(', ') || '—'),
      odd.length ? 'FPS ngoài 1–240: ' + odd.map(fmtFps).join(', ') + '.' : (nonStd.length ? 'FPS lẻ ' + nonStd.map(fmtFps).join(', ') + ' — hợp lệ nhưng không chuẩn; một số app đích phát sai tốc độ (TimeMode Custom).' : ''));

    // T17.3 — các clip cùng fps? Khác nhau → WARN (FBX GlobalSettings chỉ giữ 1 TimeMode;
    // fps từng clip vẫn ghi ở stack CarongFPS, nhưng app đọc TimeMode chung có thể lệch).
    mk('fps-consistent', 'FPS đồng nhất', fpsSet.length > 1 ? 'WARN' : 'PASS',
      fpsSet.length > 1 ? 'nhiều fps: ' + fpsSet.map(fmtFps).join(', ') : 'cùng fps: ' + (fpsSet.map(fmtFps).join(', ') || '—'),
      fpsSet.length > 1 ? 'Nối sequence / FBX nhiều clip khác fps: GlobalSettings chỉ giữ TimeMode của clip đầu.' : '');

    // T17.4 — fps xuất so với fps nguồn. Đổi fps theo yêu cầu (exportFps) thì báo rõ, không FAIL.
    // Không khai báo đổi mà lệch khỏi nguồn → FAIL (đây chính là lỗi 240f@24 → 300f@30).
    if (srcFps == null) {
      mk('fps-source-match', 'FPS xuất = FPS nguồn', 'WARN', 'không rõ fps nguồn',
        'Không có fps nguồn để đối chiếu (video/BVH gốc chưa khai fps) — kiểm bằng tay trước khi giao file.');
    } else {
      const bad = list.filter(a => a && isFinite(a.fps) && Math.abs(a.fps - srcFps) > SNAP_TOL);
      if (!bad.length) {
        mk('fps-source-match', 'FPS xuất = FPS nguồn', 'PASS',
          'nguồn ' + fmtFps(srcFps) + ' fps · xuất ' + fpsSet.map(fmtFps).join(', ') + ' fps', '');
      } else if (expFps != null && bad.every(a => Math.abs(a.fps - expFps) <= SNAP_TOL)) {
        mk('fps-source-match', 'FPS xuất = FPS nguồn', 'WARN',
          'nguồn ' + fmtFps(srcFps) + ' fps → xuất ' + fmtFps(expFps) + ' fps theo yêu cầu',
          'Đổi fps có chủ đích (prepareAnims resample). Số frame đổi theo: n_mới ≈ n_cũ × ' + fmtFps(expFps) + '/' + fmtFps(srcFps) + '.');
      } else {
        mk('fps-source-match', 'FPS xuất = FPS nguồn', 'FAIL',
          'nguồn ' + fmtFps(srcFps) + ' fps · xuất ' + bad.map(a => a.name + ' ' + fmtFps(a.fps) + 'fps').join(', '),
          'FPS xuất khác fps nguồn mà không khai báo đổi — file xuất sẽ chạy sai tốc độ / sai số frame. Sửa: giữ fps nguồn, hoặc chọn FPS đích rõ ràng ở cài đặt xuất.');
      }
    }

    // T17.5 — thời lượng: (n−1)/fps phải khớp thời lượng nguồn (nếu biết) trong 1 frame.
    if (opts.sourceDurationSec != null && isFinite(+opts.sourceDurationSec) && list.length) {
      const tol = 1 / (srcFps || list[0].fps || 30) + 0.001;
      const bad = list.filter(a => a && isFinite(a.fps) && a.n > 1 && Math.abs((a.n - 1) / a.fps - opts.sourceDurationSec) > tol);
      mk('fps-duration', 'Thời lượng khớp nguồn', bad.length ? 'FAIL' : 'PASS',
        'nguồn ' + (+opts.sourceDurationSec).toFixed(3) + ' s · clip ' + list.map(a => ((a.n - 1) / a.fps).toFixed(3) + ' s').join(', '),
        bad.length ? 'Clip lệch thời lượng quá 1 frame: ' + bad.map(a => a.name).join(', ') + ' — số frame đã bị đổi khi xuất.' : '');
    } else {
      mk('fps-duration', 'Thời lượng khớp nguồn', 'PASS',
        list.length ? list.map(a => a.name + ': ' + ((a.n - 1) / a.fps).toFixed(3) + ' s @ ' + fmtFps(a.fps) + 'fps').join(' · ') : 'không có clip',
        'Không có thời lượng nguồn để đối chiếu — chỉ ghi thời lượng clip xuất.');
    }

    // T17.6 — ghi chú định dạng: GLB không lưu fps (INFO, không tính PASS/FAIL).
    const fmt = (opts.format || 'fbx').toLowerCase();
    if (fmt === 'glb' || fmt === 'gltf') {
      mk('fps-format-note', 'Ghi chú định dạng', 'PASS',
        'GLB/glTF KHÔNG lưu fps — chỉ lưu thời gian key bằng giây',
        'fps ' + fpsSet.map(fmtFps).join(', ') + ' chỉ ghi trong metadata kèm theo file (meta trả về), không có trong file GLB. App đọc GLB phải tự lấy fps từ metadata này, không đoán 30.');
    } else if (fmt === 'fbx') {
      const tm = list.length ? timeModeForFps(list[0].fps) : null;
      mk('fps-format-note', 'Ghi chú định dạng', 'PASS',
        tm ? 'FBX TimeMode = ' + tm.mode + ' (' + tm.label + ') · CustomFrameRate = ' + tm.fps : 'không có clip',
        'fps từng clip còn ghi ở AnimationStack (CarongFPS); TimeMode chung lấy clip đầu.');
    } else if (fmt === 'bvh') {
      mk('fps-format-note', 'Ghi chú định dạng', 'PASS',
        'BVH Frame Time = 1/fps' + (fpsSet.length ? ' (' + fpsSet.map(f => (1 / f).toFixed(7)).join(', ') + ')' : ''),
        '');
    } else {
      mk('fps-format-note', 'Ghi chú định dạng', 'PASS', 'định dạng ' + fmt, 'fps ghi trong metadata kèm theo file.');
    }

    const pass = checks.filter(c => c.st === 'PASS').length;
    const warn = checks.filter(c => c.st === 'WARN').length;
    const fail = checks.filter(c => c.st === 'FAIL').length;
    return { id: 'T17', ok: fail === 0, pass, warn, fail, checks,
      verdict: fail ? 'FAIL — sửa ' + fail + ' mục FPS trước khi xuất' : (warn ? 'WARN — xuất được, xem ghi chú FPS' : 'PASS — FPS khớp nguồn') };
  }

  /* ================= Metadata fps theo định dạng ================= */
  /* attachFpsMetadata(sc, anims, format, opts) → object metadata để trả kèm kết quả
     xuất (UI 174 hiển thị + lưu cùng file). KHÔNG sửa bytes file đã xuất. */
  function attachFpsMetadata(sc, anims, format, opts = {}) {
    const fmt = (format || 'fbx').toLowerCase();
    const list = Array.isArray(anims) ? anims : [];
    const clips = list.map(a => {
      const tm = timeModeForFps(a.fps);
      const c = { name: a.name, fps: a.fps == null ? null : +(+a.fps).toFixed(5), n: a.n,
        durationSec: (a.fps && a.n > 1) ? +(((a.n - 1) / a.fps).toFixed(4)) : null };
      if (fmt === 'fbx') { c.timeMode = tm.mode; c.timeModeLabel = tm.label; c.customFrameRate = tm.fps; }
      if (fmt === 'bvh') c.frameTime = (a.fps && a.fps > 0) ? +(1 / a.fps).toFixed(7) : null;
      return c;
    });
    const srcFps = (opts.sourceFps != null && isFinite(+opts.sourceFps)) ? +opts.sourceFps : null;
    let fpsNote = '';
    if (fmt === 'glb' || fmt === 'gltf') {
      fpsNote = 'GLB/glTF không lưu fps — chỉ lưu thời gian key bằng giây. fps nguồn ' +
        (srcFps != null ? fmtFps(srcFps) : 'không rõ') + ' fps, clip xuất ' +
        clips.map(c => c.name + ' ' + c.n + 'f @ ' + fmtFps(c.fps) + 'fps').join(', ') +
        ' — chỉ ghi ở metadata này, app đọc phải dùng metadata, không đoán 30.';
    } else if (fmt === 'fbx') {
      fpsNote = 'FBX ghi fps ở GlobalSettings (TimeMode + CustomFrameRate, lấy clip đầu) + fps từng clip ở AnimationStack (CarongFPS).';
    } else if (fmt === 'bvh') {
      fpsNote = 'BVH ghi fps ở MOTION / Frame Time = 1/fps.';
    } else {
      fpsNote = 'fps ghi trong metadata kèm theo file xuất (' + fmt + ').';
    }
    return { format: fmt, sourceFps: srcFps, clips, fpsNote,
      checkedAt: new Date().toISOString(), checker: 'FPSX T17 v' + VERSION };
  }

  /* ================= DAE/USD gate ================= */
  /* Chỉ hiển thị định dạng khi đã implement + verify thật. Kiểm bằng sự hiện diện
     của writer thật trong trang (không tin nhãn, không tin cấu hình). */
  function formatGate() {
    const X = has('EXPORTX');
    const fbxOk = !!(has('FBX') && has('FBX').write);
    const gltfOk = !!(has('GLTF') && has('GLTF').write);
    const bvhOk = !!(has('BVH') && has('BVH').write);
    const jsonOk = !!(X && X.exportAnimJSON && X.exportSkeleton && X.exportMotionData);
    let usdStatus = { ok: false, status: 'CHƯA CÓ', reason: 'Chưa có writer USD/USDA trong repo — EXPORTX chưa nạp để hỏi.' };
    if (X && X.exportUSD) { try { const u = X.exportUSD(); usdStatus = { ok: !!u.ok, status: u.status || (u.ok ? 'CÓ' : 'CHƯA CÓ'), reason: u.reason || '' }; } catch (e) { usdStatus = { ok: false, status: 'CHƯA CÓ', reason: 'exportUSD() lỗi: ' + e.message }; } }
    const rows = [
      { id: 'fbx', label: 'FBX 7.4 binary', ext: '.fbx', available: fbxOk, status: fbxOk ? 'CÓ' : 'CHƯA CÓ', reason: fbxOk ? 'FBX.write (05_fbx.js) — TimeMode map từ fps clip (T17).' : 'Thiếu FBX.write (05_fbx.js chưa nạp).', verified: fbxOk ? 'round-trip write→read + Blender headless (test-173)' : '' },
      { id: 'glb', label: 'GLB (glTF binary)', ext: '.glb', available: gltfOk, status: gltfOk ? 'CÓ' : 'CHƯA CÓ', reason: gltfOk ? 'GLTF.write (03_gltf.js). Lưu ý: GLB không lưu fps, chỉ thời gian key.' : 'Thiếu GLTF.write (03_gltf.js chưa nạp).', verified: gltfOk ? 'round-trip GLTF.parse (test-173)' : '' },
      { id: 'gltf', label: 'glTF JSON + .bin', ext: '.gltf', available: gltfOk, status: gltfOk ? 'CÓ' : 'CHƯA CÓ', reason: gltfOk ? 'Tách từ GLB (EXPORTX.exportGLTF).' : 'Thiếu GLTF.write (03_gltf.js chưa nạp).', verified: '' },
      { id: 'bvh', label: 'BVH', ext: '.bvh', available: bvhOk, status: bvhOk ? 'CÓ' : 'CHƯA CÓ', reason: bvhOk ? 'BVH.write (04_bvh.js) — Frame Time = 1/fps.' : 'Thiếu BVH.write (04_bvh.js chưa nạp).', verified: bvhOk ? 'BVH.parse đọc lại (test-173)' : '' },
      { id: 'animjson', label: 'Animation JSON', ext: '.anim.json', available: jsonOk, status: jsonOk ? 'CÓ' : 'CHƯA CÓ', reason: jsonOk ? 'EXPORTX.exportAnimJSON — ghi fps + frame bằng số.' : 'Thiếu EXPORTX (109_export.js chưa nạp).', verified: '' },
      { id: 'skeleton', label: 'Skeleton Data (JSON)', ext: '.skeleton.json', available: jsonOk, status: jsonOk ? 'CÓ' : 'CHƯA CÓ', reason: jsonOk ? 'EXPORTX.exportSkeleton.' : 'Thiếu EXPORTX (109_export.js chưa nạp).', verified: '' },
      { id: 'motion', label: 'Motion Data (JSON)', ext: '.motion.json', available: jsonOk, status: jsonOk ? 'CÓ' : 'CHƯA CÓ', reason: jsonOk ? 'EXPORTX.exportMotionData — ghi fps + thời gian từng frame.' : 'Thiếu EXPORTX (109_export.js chưa nạp).', verified: '' },
      { id: 'motioncsv', label: 'Motion Data (CSV)', ext: '.motion.csv', available: jsonOk, status: jsonOk ? 'CÓ' : 'CHƯA CÓ', reason: jsonOk ? 'EXPORTX.exportMotionData dạng CSV.' : 'Thiếu EXPORTX (109_export.js chưa nạp).', verified: '' },
      { id: 'rootmotion', label: 'Root Motion (JSON)', ext: '.rootmotion.json', available: jsonOk, status: jsonOk ? 'CÓ' : 'CHƯA CÓ', reason: jsonOk ? 'EXPORTX.extractRootMotion.' : 'Thiếu EXPORTX (109_export.js chưa nạp).', verified: '' },
      { id: 'usd', label: 'USD / USDA', ext: '.usda', available: usdStatus.ok, status: usdStatus.status, reason: usdStatus.reason || 'Chưa có writer USD/USDA trong repo (grep: 0 file). Cần viết USDA (skeleton + timeSamples) rồi kiểm bằng Blender headless (usd_import) trước khi ghi là làm được — vòng sau.', verified: '' },
      { id: 'dae', label: 'Collada DAE', ext: '.dae', available: false, status: 'CHƯA CÓ', reason: 'Không có writer DAE (Collada) trong repo (grep: 0 file). Cần viết writer + kiểm nhập lại bằng Blender headless trước khi hiện nút.', verified: '' },
    ];
    return rows;
  }
  function availableFormats() { return formatGate().filter(g => g.available).map(g => g.id); }
  function gateFor(id) { return formatGate().find(g => g.id === String(id).toLowerCase()) || null; }

  /* ================= Guard: không ghi đè video gốc / không xóa nguồn ================= */
  /* Chuẩn hoá đường dẫn để so sánh (không cần fs — chạy được trong trình duyệt):
     \ → /, bỏ ./, gọn ../, bỏ / cuối, so sánh thêm 1 lần không phân biệt hoa/thường
     (Windows/macOS không phân biệt hoa/thường — đè nguồn khác case vẫn là đè). */
  function normalizePath(p) {
    if (p == null) return '';
    let s = String(p).replace(/\\/g, '/');
    const drive = /^[A-Za-z]:/.test(s) ? s.slice(0, 2) : '';
    if (drive) s = s.slice(2);
    const abs = s.startsWith('/');
    const parts = [];
    for (const seg of s.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') { if (parts.length && parts[parts.length - 1] !== '..') parts.pop(); else if (!abs) parts.push('..'); continue; }
      parts.push(seg);
    }
    return drive + (abs ? '/' : '') + parts.join('/');
  }
  function samePath(a, b) {
    const na = normalizePath(a), nb = normalizePath(b);
    if (!na || !nb) return false;
    return na === nb || na.toLowerCase() === nb.toLowerCase();
  }
  /* guardExportPath(sourcePath, exportPath) → {ok, blocked, reason}
     ok=false = CHẶN xuất (đường dẫn xuất trùng nguồn, hoặc rỗng). */
  function guardExportPath(sourcePath, exportPath) {
    if (exportPath == null || String(exportPath).trim() === '')
      return { ok: false, blocked: true, reason: 'Đường dẫn xuất rỗng — chưa chọn nơi lưu.' };
    if (sourcePath != null && String(sourcePath).trim() !== '' && samePath(sourcePath, exportPath))
      return { ok: false, blocked: true, reason: 'CHẶN: đường dẫn xuất trùng file nguồn (' + normalizePath(exportPath) + ') — xuất sẽ ghi đè video/bvh gốc. Đổi tên hoặc thư mục khác.' };
    return { ok: true, blocked: false, reason: '' };
  }
  function checkExportPaths(sourcePaths, exportPaths) {
    const srcs = Array.isArray(sourcePaths) ? sourcePaths : [sourcePaths];
    const exps = Array.isArray(exportPaths) ? exportPaths : [exportPaths];
    return exps.map(ep => {
      const hit = srcs.find(sp => sp != null && String(sp).trim() !== '' && samePath(sp, ep));
      if (ep == null || String(ep).trim() === '')
        return { exportPath: ep, ok: false, blocked: true, reason: 'Đường dẫn xuất rỗng.' };
      if (hit)
        return { exportPath: ep, ok: false, blocked: true, reason: 'CHẶN: trùng nguồn ' + normalizePath(hit) + '.' };
      return { exportPath: ep, ok: true, blocked: false, reason: '' };
    });
  }
  /* forbidDeleteSource — luật "không xóa nguồn": xuất KHÔNG BAO GIỜ xóa file nguồn.
     Mọi lời gọi xóa nguồn đều đi qua đây và luôn bị chặn (ghi rõ lý do). */
  function forbidDeleteSource(sourcePath) {
    return { ok: false, blocked: true,
      reason: 'CHẶN: không xóa file nguồn (' + (sourcePath ? normalizePath(sourcePath) : '—') + ') — quy tắc xuất: nguồn chỉ đọc, không ghi đè, không xóa.' };
  }

  /* ================= selfCheck (chạy trong trang + Node) ================= */
  function selfCheck() {
    const checks = [];
    const mk = (name, st, value, detail) => checks.push({ name, st, value, detail: detail || '' });
    try {
      const cases = [[120, 1], [100, 2], [60, 3], [50, 4], [48, 5], [30, 6], [29.97, 9], [25, 10], [24, 11], [96, 14], [72, 15], [59.94, 16]];
      const badMap = cases.filter(([f, m]) => timeModeForFps(f).mode !== m);
      mk('map TimeMode: 12 fps chuẩn', badMap.length ? 'FAIL' : 'PASS', cases.length + ' fps → mode đúng', badMap.length ? 'sai: ' + badMap.map(([f]) => f).join(',') : '');
      mk('map TimeMode: fps lẻ → Custom 13', timeModeForFps(23.976).mode === 13 && Math.abs(timeModeForFps(23.976).fps - 23.976) < 0.001 ? 'PASS' : 'FAIL', '23.976 → mode ' + timeModeForFps(23.976).mode);
      mk('map TimeMode: BVH 23,99998 ≈ 24', timeModeForFps(23.99998).mode === 11 ? 'PASS' : 'FAIL', '23,99998 → mode ' + timeModeForFps(23.99998).mode + ' (snap ±0,02)');
      const rt = cases.every(([f, m]) => Math.abs(fpsFromTimeMode(m, f) - f) < 0.001);
      mk('map ngược TimeMode → fps', rt ? 'PASS' : 'FAIL', '12/12 mode về đúng fps');
      const F = has('FBX');
      mk('đồng bộ bảng với 05_fbx.js', !F || !F.timeModeForFps ? 'PASS' : (cases.every(([f, m]) => F.timeModeForFps(f).mode === m) ? 'PASS' : 'FAIL'),
        F && F.timeModeForFps ? '05 export timeModeForFps, khớp bảng 173' : '05 chưa nạp — dùng bảng mirror của 173');
      const g = guardExportPath('/a/video.mp4', '/a/video.mp4');
      mk('guard: trùng nguồn → chặn', g.ok === false ? 'PASS' : 'FAIL', g.reason.slice(0, 40));
      mk('guard: khác nguồn → cho', guardExportPath('/a/video.mp4', '/b/out.fbx').ok === true ? 'PASS' : 'FAIL', 'ok');
      mk('guard: không xóa nguồn', forbidDeleteSource('/a/video.mp4').ok === false ? 'PASS' : 'FAIL', 'luôn chặn');
      const gate = formatGate();
      mk('gate: USD/DAE CHƯA CÓ', gate.find(x => x.id === 'usd').available === false && gate.find(x => x.id === 'dae').available === false ? 'PASS' : 'FAIL', 'usd + dae đều CHƯA CÓ');
      mk('gate: FBX/GLB/BVH theo writer thật', ['fbx', 'glb', 'bvh'].every(id => gate.find(x => x.id === id).available === !!(id === 'fbx' ? has('FBX') : id === 'glb' ? has('GLTF') : has('BVH'))) ? 'PASS' : 'FAIL', 'khớp trạng thái writer đã nạp');
      const t = checkFpsExport(null, [{ name: 'c', fps: 24, n: 240, tracks: new Map() }], { sourceFps: 24 });
      mk('T17: clip 240f@24 khớp nguồn → PASS', t.fail === 0 ? 'PASS' : 'FAIL', t.verdict);
    } catch (e) {
      mk('selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, checks };
  }

  return { VERSION, FPS_STANDARD, FPS_MIN, FPS_MAX, TIME_MODE_FPS, TIME_MODE_LABEL,
    timeModeForFps, fpsFromTimeMode, checkFpsExport, attachFpsMetadata,
    formatGate, availableFormats, gateFor,
    normalizePath, samePath, guardExportPath, checkExportPaths, forbidDeleteSource,
    selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.FPSX = FPSX;
