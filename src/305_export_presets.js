"use strict";
/* ===================================================================================
   305_export_presets.js — EXPORT PRESETS (§22) — Đội 7, vòng MASTER 'CASCADEUR AI STUDIO'
   Module EXPORTPRESET — logic thuần, KHÔNG chạm DOM. CHỈ là lớp preset mỏng trên lõi
   export đã có, KHÔNG viết lại writer nào:
     · EXPORTX (109) — preset 6 đích, export FBX/GLB/glTF/BVH/JSON, validation 7 nhóm
     · FBX.write (05) — FBX 7.4 binary; GLTF.write/packGLB (03) — GLB/glTF
     · BVH.write (04) + BVHEXPORT (24) — BVH
   Mỗi preset = bộ tham số + validation riêng (skeleton integrity, hierarchy, clips,
   duration, FPS, root motion, skinning, texture, material, scale, axis orientation,
   playback) + metadata JSON kèm theo khi preset yêu cầu.
   QUY TẮC TRUNG THỰC (audit §22): CHỈ liệt kê format backend thật sự hỗ trợ.
     · Alembic: NOT SUPPORTED — 0 writer Alembic trong repo (grep: 0 file).
     · USD: NOT SUPPORTED — EXPORTX.exportUSD() trả {ok:false, status:'CHƯA CÓ'}.
     · PixiJS: HỖ TRỢ DẠNG DỮ LIỆU 2D (Animation JSON / Skeleton / Motion Data) —
       PixiJS là 2D, KHÔNG nhận FBX/GLB/BVH (109 TARGETS.pixijs).
     · Spine (PixiJS Spine workflow): NOT SUPPORTED — chưa có bộ chuyển đổi sang
       định dạng Spine runtime (.json/.atlas/.skel) trong repo; chỉ khả thi khi có
       pipeline 2D phù hợp, chưa có ở vòng này.
     · MP4 preview: NOT SUPPORTED trong trình duyệt — cần FFmpeg offline (109).
   LƯU Ý FPS/FBX ĐÃ ĐO (bản 05_fbx.js trong thư mục này — CHƯA có fix T17):
     writer ghi TimeMode cố định I(6) (= 30 fps theo enum FBX SDK) + CustomFrameRate
     = fps clip đầu; key time dùng đúng fps clip. App đích đọc theo TimeMode sẽ
     phát 30 fps thay vì fps clip. Fix T17 (TimeMode theo fps clip + đọc fps từ
     TimeMode/CustomFrameRate) đã có ở bản 05_fbx.js của vòng videomocap nhưng
     CHƯA merge vào thư mục này — preset Blender/Unity/Unreal ghi WARN này cho tới
     khi merge bước 3 (xem INTEGRATION-PLAN-5VONG.md). Preset KHÔNG tự sửa writer.
   =================================================================================== */
const EXPORTPRESET = (() => {
  const VERSION = '1.0-exportpreset-305';
  /* Tra cứu module khác: classic script → global LEXICAL scope, dùng typeof + try/catch
     như 109_export.js (globalThis[n] KHÔNG thấy const top-level). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'EXPORTX': return typeof EXPORTX !== 'undefined' ? EXPORTX : undefined;
    case 'FBX': return typeof FBX !== 'undefined' ? FBX : undefined;
    case 'GLTF': return typeof GLTF !== 'undefined' ? GLTF : undefined;
    case 'BVH': return typeof BVH !== 'undefined' ? BVH : undefined;
    case 'BVHEXPORT': return typeof BVHEXPORT !== 'undefined' ? BVHEXPORT : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'RIG': return typeof RIG !== 'undefined' ? RIG : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'SOLVE': return typeof SOLVE !== 'undefined' ? SOLVE : undefined;
    case 'FPSX': return typeof FPSX !== 'undefined' ? FPSX : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('EXPORTPRESET cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const gX = () => need(has('EXPORTX'), 'EXPORTX (109_export.js)');
  const FPS_STANDARD = [12, 24, 25, 30, 60, 120];

  /* FPS fix T17: videomocap 173/174 + 05_fbx.js mới. Trong thư mục này loader chưa có
     173/174 và 05 vẫn là bản cũ → trạng thái đo lúc chạy, không hardcode "đã có". */
  function fpsFixStatus() {
    const fx = has('FPSX');
    return fx ? { status: 'CONNECTED', via: 'FPSX (173_fps_export.js)', note: 'Fix T17 đã nối — TimeMode theo fps clip.' }
      : { status: 'NOT CONNECTED', via: '05_fbx.js (bản aistudio, chưa fix T17)',
          note: 'FBX writer ghi TimeMode cố định I(6) + CustomFrameRate = fps clip. Merge bản 05_fbx.js của videomocap ở bước 3 (INTEGRATION-PLAN-5VONG.md).' };
  }

  /* ================= 1 · ĐỊNH NGHĨA PRESET ================= */
  /* supported:false = preset liệt kê để UI hiển thị rõ, KHÔNG xuất được. */
  const PRESETS = {
    blender: { id: 'blender', label: 'Blender', supported: true, target: 'blender',
      formats: ['fbx', 'glb', 'gltf', 'bvh'],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: true, textures: true, metadataJson: true },
      rules: { fpsPolicy: 'keep', maxDurationSec: 600, requireMesh: false, requireSkinning: false,
        requireTextures: false, scaleRange: [0.01, 100], axis: 'Y-up', unit: 'cm (FBX UnitScaleFactor 100)' },
      note: 'FBX 7.4 (Y-up, cm) hoặc GLB giữ nguyên mesh/texture; BVH cho motion thuần. Kiểm nhập lại bằng Blender headless ở vòng kiểm (16/16 PASS theo 109).' },
    threejs: { id: 'threejs', label: 'Three.js', supported: true, target: 'threejs',
      formats: ['glb', 'gltf', 'animjson', 'skeleton', 'motion'],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: true, textures: true, metadataJson: true },
      rules: { fpsPolicy: 'keep', maxDurationSec: 600, requireMesh: false, requireSkinning: false,
        requireTextures: false, scaleRange: [0.01, 100], axis: 'Y-up', unit: 'm (glTF)' },
      note: 'GLB/GLTF do parser riêng của studio (03_gltf.js) đọc; viewport dùng renderer WebGL2 tự viết — KHÔNG dùng GLTFLoader/AnimationMixer của Three.js (xem audit §24).' },
    unity: { id: 'unity', label: 'Unity', supported: true, target: 'unity',
      formats: ['fbx', 'bvh'],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: true, textures: true, metadataJson: true },
      rules: { fpsPolicy: 'keep', maxDurationSec: 300, requireMesh: true, requireSkinning: true,
        requireTextures: false, scaleRange: [0.01, 10], axis: 'Y-up', unit: 'm (đặt Scale Factor 1 khi import — file đã ở mét)' },
      note: 'FBX là chính (Humanoid nhận mixamorig:/Hips); BVH cho clip motion thuần. GLB không phải pipeline chuẩn của Unity. FBX TimeMode: xem cảnh báo FPS ở đầu file.' },
    unreal: { id: 'unreal', label: 'Unreal Engine', supported: true, target: 'unreal',
      formats: ['fbx'],
      defaults: { fps: null, rootMotion: 'keep', bake: true, scale: 1, withMesh: true, textures: true, metadataJson: true },
      rules: { fpsPolicy: 'keep', maxDurationSec: 300, requireMesh: true, requireSkinning: true,
        requireTextures: false, scaleRange: [0.01, 10], axis: 'Z-up (Unreal) — file xuất Y-up, cần xoay -90° X khi import hoặc dùng FBX Import rotation',
        unit: 'cm (Unreal FBX import mặc định cm)' },
      note: 'FBX là chính; tên xương nên đổi sang chuẩn Unreal (pelvis, spine_01…) trước khi xuất — xem CTRL.renameRig. Bake bật mặc định vì Unreal không đọc constraint của studio. FBX TimeMode: xem cảnh báo FPS ở đầu file.' },
    generic_fbx: { id: 'generic_fbx', label: 'Generic FBX', supported: true, target: 'blender',
      formats: ['fbx'],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: true, textures: true, metadataJson: true },
      rules: { fpsPolicy: 'keep', maxDurationSec: 600, requireMesh: false, requireSkinning: false,
        requireTextures: false, scaleRange: [0.01, 100], axis: 'Y-up', unit: 'cm (FBX UnitScaleFactor 100)' },
      note: 'FBX 7.4 chung cho mọi app đọc FBX. Không gắn giả định riêng của engine nào.' },
    generic_glb: { id: 'generic_glb', label: 'Generic GLB', supported: true, target: 'threejs',
      formats: ['glb', 'gltf'],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: true, textures: true, metadataJson: true },
      rules: { fpsPolicy: 'keep', maxDurationSec: 600, requireMesh: false, requireSkinning: false,
        requireTextures: false, scaleRange: [0.01, 100], axis: 'Y-up', unit: 'm (glTF)' },
      note: 'GLB/glTF chung cho mọi app đọc glTF (Blender, Godot, Three.js, web viewer).' },
    pixijs: { id: 'pixijs', label: 'PixiJS (2D data)', supported: true, target: 'pixijs',
      formats: ['animjson', 'skeleton', 'motion'],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: false, textures: false, metadataJson: true },
      rules: { fpsPolicy: 'keep', maxDurationSec: 600, requireMesh: false, requireSkinning: false,
        requireTextures: false, scaleRange: [0.01, 100], axis: '2D — không áp dụng trục 3D', unit: 'm (số liệu)' },
      note: 'PixiJS là 2D — KHÔNG nhận FBX/GLB/BVH. Chỉ xuất Animation JSON / Skeleton Data / Motion Data (dạng số liệu) để pipeline 2D tự dùng.' },
    alembic: { id: 'alembic', label: 'Alembic (.abc)', supported: false, status: 'NOT SUPPORTED', target: null,
      formats: [],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: true, textures: true, metadataJson: false },
      rules: { fpsPolicy: 'keep', maxDurationSec: 0, requireMesh: false, requireSkinning: false,
        requireTextures: false, scaleRange: [1, 1], axis: '—', unit: '—' },
      note: 'NOT SUPPORTED — chưa có writer Alembic trong repo (grep: 0 file). Cần viết writer .abc (Ogawa) + kiểm bằng Blender headless trước khi ghi là làm được — vòng sau.' },
    usd: { id: 'usd', label: 'USD / USDA', supported: false, status: 'NOT SUPPORTED', target: null,
      formats: [],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: true, textures: true, metadataJson: false },
      rules: { fpsPolicy: 'keep', maxDurationSec: 0, requireMesh: false, requireSkinning: false,
        requireTextures: false, scaleRange: [1, 1], axis: '—', unit: '—' },
      note: 'NOT SUPPORTED — EXPORTX.exportUSD() trả {ok:false, status:\'CHƯA CÓ\'}: chưa có writer USD/USDA trong repo.' },
    spine: { id: 'spine', label: 'Spine (PixiJS Spine workflow)', supported: false, status: 'NOT SUPPORTED', target: null,
      formats: [],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: false, textures: false, metadataJson: false },
      rules: { fpsPolicy: 'keep', maxDurationSec: 0, requireMesh: false, requireSkinning: false,
        requireTextures: false, scaleRange: [1, 1], axis: '—', unit: '—' },
      note: 'NOT SUPPORTED — chưa có bộ chuyển đổi sang định dạng Spine runtime (.json/.atlas/.skel) trong repo. Spine workflow chỉ khả thi khi có pipeline 2D phù hợp chuyển skeleton + animation sang Spine; chưa có ở vòng này.' },
    mp4: { id: 'mp4', label: 'MP4 Preview Video', supported: false, status: 'NOT SUPPORTED', target: null,
      formats: [],
      defaults: { fps: null, rootMotion: 'keep', bake: false, scale: 1, withMesh: true, textures: true, metadataJson: false },
      rules: { fpsPolicy: 'keep', maxDurationSec: 0, requireMesh: false, requireSkinning: false,
        requireTextures: false, scaleRange: [1, 1], axis: '—', unit: '—' },
      note: 'NOT SUPPORTED trong trình duyệt — MP4 cần FFmpeg offline ghép PNG Sequence; trong trình duyệt chỉ ghi được WebM (MediaRecorder, module 131).' },
  };
  function listPresets() {
    return Object.values(PRESETS).map(p => ({ id: p.id, label: p.label, supported: p.supported,
      status: p.supported ? 'SUPPORTED' : (p.status || 'NOT SUPPORTED'),
      target: p.target, formats: p.formats.slice(), note: p.note }));
  }
  function getPreset(id) {
    const p = PRESETS[id];
    if (!p) throw new Error('Preset chưa có: ' + id + ' (có: ' + Object.keys(PRESETS).join(', ') + ')');
    return p;
  }

  /* ================= 2 · BẢNG HỖ TRỢ FORMAT (trung thực) ================= */
  function supportMatrix() {
    const X = gX();
    const rows = [
      { format: 'fbx', label: 'FBX 7.4 binary', status: 'SUPPORTED', via: 'FBX.write (05_fbx.js) qua EXPORTX.exportFBX', note: 'TimeMode: xem fpsFixStatus() — bản này chưa có fix T17.' },
      { format: 'glb', label: 'GLB (glTF binary)', status: 'SUPPORTED', via: 'GLTF.write (03_gltf.js) qua EXPORTX.exportGLB', note: 'Giữ GLB gốc + thay animation khi có.' },
      { format: 'gltf', label: 'glTF JSON + .bin', status: 'SUPPORTED', via: 'EXPORTX.exportGLTF (tách GLB)', note: 'buffers[0].uri trỏ file .bin.' },
      { format: 'bvh', label: 'BVH', status: 'SUPPORTED', via: 'BVHEXPORT.exportOne/exportAll (24) qua EXPORTX.exportBVH', note: 'Đã kiểm lại (verify PASS trong selfCheck 109).' },
      { format: 'animjson', label: 'Animation JSON', status: 'SUPPORTED', via: 'EXPORTX.exportAnimJSON', note: 'Skeleton + clip, cho pipeline tự viết / PixiJS 2D.' },
      { format: 'skeleton', label: 'Skeleton Data (JSON)', status: 'SUPPORTED', via: 'EXPORTX.exportSkeleton', note: '' },
      { format: 'motion', label: 'Motion Data (JSON/CSV)', status: 'SUPPORTED', via: 'EXPORTX.exportMotionData', note: 'Vị trí thế giới từng khớp theo frame.' },
      { format: 'rootmotion', label: 'Root Motion (JSON)', status: 'SUPPORTED', via: 'EXPORTX.extractRootMotion', note: '' },
      { format: 'usd', label: 'USD / USDA', status: 'NOT SUPPORTED', via: '—', note: X.exportUSD().reason },
      { format: 'alembic', label: 'Alembic (.abc)', status: 'NOT SUPPORTED', via: '—', note: PRESETS.alembic.note },
      { format: 'spine', label: 'Spine runtime (.json/.atlas/.skel)', status: 'NOT SUPPORTED', via: '—', note: PRESETS.spine.note },
      { format: 'mp4', label: 'MP4 Preview Video', status: 'NOT SUPPORTED', via: '—', note: PRESETS.mp4.note },
    ];
    return { formats: rows, supported: rows.filter(r => r.status === 'SUPPORTED').length,
      notSupported: rows.filter(r => r.status !== 'SUPPORTED').length, fpsFix: fpsFixStatus() };
  }

  /* ================= 3 · VALIDATION RIÊNG CỦA PRESET ================= */
  /* Chạy EXPORTX.validateExport (7 nhóm) + kiểm riêng của preset. Trả về dạng chung
     {ok, pass, fail, warn, checks, preset, verdict} để UI 306 hiển thị 1 bảng. */
  function validatePreset(sc, anims, presetId, opts = {}) {
    const X = gX();
    const p = getPreset(presetId);
    const list = (anims || []).filter(Boolean);
    const checks = [];
    const mk = (id, name, stt, value, detail = '') => { checks.push({ id, name, st: stt, value, detail }); };
    if (!p.supported) {
      mk('preset-supported', 'Preset khả dụng', 'FAIL', p.label + ': ' + (p.status || 'NOT SUPPORTED'), p.note);
      return { ok: false, pass: 0, fail: 1, warn: 0, checks, preset: p.id,
        verdict: 'FAIL — preset ' + p.label + ' chưa hỗ trợ, không xuất được' };
    }
    // 1. Nền 7 nhóm của 109 (skeleton integrity / hierarchy / clips / FPS / root motion /
    //    joint orientation / constraints) — dùng lại, không viết lại.
    const base = X.validateExport(sc, list, opts);
    for (const c of base.checks) checks.push({ id: 'x109-' + c.id, name: '[109] ' + c.name, st: c.st, value: c.value, detail: c.detail || '' });
    const m = has('M'), sk = has('SK');
    // 2. Clips + duration (preset)
    {
      const over = list.filter(a => a.n && a.fps && ((a.n - 1) / a.fps) > p.rules.maxDurationSec);
      const empty = list.filter(a => !a.n || a.n < 2);
      mk('preset-clips', 'Clips + Duration (preset ' + p.label + ', tối đa ' + p.rules.maxDurationSec + ' s/clip)',
        list.length === 0 || empty.length || over.length ? 'FAIL' : 'PASS',
        list.length + ' clip · dài nhất ' + (list.length ? Math.max(...list.map(a => a.n && a.fps ? (a.n - 1) / a.fps : 0)).toFixed(2) : '0') + ' s',
        over.length ? 'Clip quá dài: ' + over.map(a => a.name).join(', ') : empty.length ? 'Clip rỗng: ' + empty.map(a => a.name).join(', ') : '');
    }
    // 3. FPS theo preset (giữ fps clip; fps phải chuẩn; khác fps nhau thì WARN)
    {
      const fpsSet = [...new Set(list.map(a => a.fps))];
      const bad = fpsSet.filter(f => !FPS_STANDARD.includes(f));
      mk('preset-fps', 'FPS (giữ fps clip · chuẩn 12/24/25/30/60/120 · các clip cùng fps)',
        bad.length ? 'FAIL' : fpsSet.length > 1 ? 'WARN' : 'PASS',
        'fps: ' + (fpsSet.join(', ') || '—'),
        bad.length ? 'FPS ' + bad.join(', ') + ' không chuẩn — app đích có thể phát sai tốc độ.' : fpsSet.length > 1 ? 'Các clip khác fps nhau — sequence nối sẽ lỗi; dùng FPS ở cài đặt để đổi về 1 fps.' : '');
    }
    // 4. FPS/FBX TimeMode — cảnh báo đã đo, chỉ áp cho preset xuất FBX
    if (p.formats.includes('fbx')) {
      const f = fpsFixStatus();
      mk('preset-fbx-fps', 'FBX TimeMode ↔ fps clip (T17)',
        f.status === 'CONNECTED' ? 'PASS' : 'WARN',
        f.status === 'CONNECTED' ? 'fix T17 đã nối' : 'writer bản này: TimeMode I(6) cố định + CustomFrameRate = fps clip',
        f.note);
    }
    // 5. Root motion — đo độ dời hông XZ + NaN (chính sách preset: keep = chỉ đo, không ép)
    {
      let worst = 0, nan = 0, noHip = false;
      if (sk) {
        const R = sk.roles ? sk.roles(sc) : {}, hj = R.hips;
        if (hj == null) noHip = true;
        for (const a of list) {
          const tr = a.tracks.get(hj);
          if (!tr || !tr.t) continue;
          for (let k = 0; k < a.n; k++) {
            for (let c = 0; c < 3; c++) if (!Number.isFinite(tr.t[k * 3 + c])) nan++;
            if (k > 0) worst = Math.max(worst, Math.hypot(tr.t[k * 3] - tr.t[(k - 1) * 3], tr.t[k * 3 + 2] - tr.t[(k - 1) * 3 + 2]) * 1000);
          }
        }
      }
      mk('preset-rootmotion', 'Root Motion (hông XZ · nhảy > 500 mm/frame = FAIL)',
        nan > 0 || worst > 500 ? 'FAIL' : 'PASS',
        noHip ? 'không tìm thấy hông' : (nan + ' NaN · nhảy tệ nhất ' + worst.toFixed(1) + ' mm/frame'),
        p.rules && p.id === 'unreal' ? 'Unreal: root motion giữ nguyên — kiểm lại trong engine sau import.' : '');
    }
    // 6. Skinning — mesh có weight?
    {
      const meshes = sc.meshes || [];
      const withW = meshes.filter(mm => mm.wgt).length;
      mk('preset-skinning', 'Skinning (mesh có weight)',
        p.rules.requireSkinning && meshes.length && withW === 0 ? 'WARN' : 'PASS',
        withW + '/' + meshes.length + ' mesh có weight',
        p.rules.requireSkinning && meshes.length && withW === 0 ? 'Preset ' + p.label + ' cần skinning — file motion-only vẫn xuất được nhưng nhân vật trong engine sẽ không biến dạng.' : '');
    }
    // 7. Texture / Material
    {
      const tex = X.listTextures ? X.listTextures(sc) : [];
      const mats = (sc.meshes || []).filter(mm => mm.material || mm.mat).length;
      mk('preset-texture', 'Texture / Material',
        p.rules.requireTextures && tex.length === 0 ? 'WARN' : 'PASS',
        tex.length + ' texture nhúng · ' + mats + '/' + (sc.meshes || []).length + ' mesh có material',
        tex.length === 0 ? 'Không có texture — mesh xuất ra chỉ có màu/material mặc định.' : '');
    }
    // 8. Scale — preset scale trong khoảng + chiều cao rig hợp lý
    {
      const s = (opts.transform && opts.transform.scale) ?? p.defaults.scale ?? 1;
      let hTxt = '—';
      if (sk && sk.height) { try { const H = sk.height(sc); hTxt = H.h.toFixed(3) + ' m'; } catch (e) { hTxt = 'không đo được'; } }
      const inRange = s >= p.rules.scaleRange[0] && s <= p.rules.scaleRange[1];
      mk('preset-scale', 'Scale (preset cho phép ×' + p.rules.scaleRange[0] + '–×' + p.rules.scaleRange[1] + ')',
        inRange ? 'PASS' : 'FAIL',
        'scale ×' + s + ' · cao rig ' + hTxt,
        inRange ? '' : 'Scale ngoài khoảng preset — đặt lại trong khoảng cho phép.');
    }
    // 9. Axis orientation — trang dùng Y-up; preset Unreal cần lưu ý Z-up
    mk('preset-axis', 'Axis Orientation (trang: Y-up, nhìn +Z)',
      'PASS', 'Y-up · ' + p.rules.axis,
      p.id === 'unreal' ? 'Unreal dùng Z-up: xoay -90° X khi import hoặc dùng FBX Import rotation.' : '');
    // 10. Playback — tổng thời lượng + số frame
    {
      const totalF = list.reduce((s, a) => s + (a.n || 0), 0);
      const totalS = list.reduce((s, a) => s + (a.n && a.fps ? (a.n - 1) / a.fps : 0), 0);
      mk('preset-playback', 'Playback (tổng frame / thời lượng)',
        totalF > 0 ? 'PASS' : 'FAIL',
        totalF + ' frame · ' + totalS.toFixed(2) + ' s · ' + list.length + ' clip',
        '');
    }
    // 11. Tên xương chuẩn Unreal (chỉ preset unreal)
    if (p.id === 'unreal') {
      const mix = (sc.joints || []).filter(j => /mixamorig/i.test(sc.nodes[j].name)).length;
      mk('preset-bonenames', 'Tên xương chuẩn Unreal (pelvis, spine_01…)',
        mix ? 'WARN' : 'PASS',
        mix ? mix + '/' + sc.joints.length + ' xương kiểu mixamorig:' : 'không có tên mixamorig:',
        mix ? 'Đổi tên xương sang chuẩn Unreal trước khi xuất (CTRL.renameRig) để tránh lỗi retarget trong Unreal.' : '');
    }
    const pass = checks.filter(c => c.st === 'PASS').length;
    const fail = checks.filter(c => c.st === 'FAIL').length;
    const warn = checks.filter(c => c.st === 'WARN').length;
    return { ok: fail === 0, pass, fail, warn, checks, preset: p.id,
      verdict: fail ? 'FAIL — sửa lỗi rồi xuất lại' : warn ? 'WARN — xuất được, xem cảnh báo' : 'PASS — đủ điều kiện xuất theo preset ' + p.label };
  }

  /* ================= 4 · MOTION METADATA JSON (kèm file xuất) ================= */
  function buildMotionMetadata(sc, anims, presetId, exportResult) {
    const X = gX();
    const p = getPreset(presetId);
    const m = has('M'), sk = has('SK');
    let heightM = null;
    if (sk && sk.height) { try { heightM = +sk.height(sc).h.toFixed(3); } catch (e) { heightM = null; } }
    const clips = (anims || []).filter(Boolean).map(a => {
      let root = null;
      try {
        const rm = X.extractRootMotion(sc, a, {});
        root = { totalPathM: rm.meta.totalPathM, displacementM: rm.meta.displacementM };
      } catch (e) { root = { error: e.message }; }
      return { name: a.name, fps: a.fps, frames: a.n, durationSec: a.n && a.fps ? +((a.n - 1) / a.fps).toFixed(3) : null, rootMotion: root };
    });
    return { format: 'carong-motion-metadata', version: 1, via: 'procedural',
      preset: p.id, presetLabel: p.label, target: p.target,
      generated: new Date().toISOString(),
      skeleton: { joints: sc.joints.length, heightM,
        names: sc.joints.map(j => sc.nodes[j].name) },
      clips,
      export: exportResult ? { format: exportResult.format, file: exportResult.file,
        bytes: exportResult.byteLength || null } : null,
      fpsFix: fpsFixStatus(),
      note: 'Metadata đi kèm file xuất để app đích / pipeline kiểm lại mà không cần mở file nhị phân. Không chứa key, không chứa dữ liệu nhạy cảm.' };
  }

  /* ================= 5 · XUẤT THEO PRESET ================= */
  function exportWithPreset(sc, anims, presetId, opts = {}) {
    const X = gX();
    const p = getPreset(presetId);
    if (!p.supported) return { ok: false, format: null, status: p.status || 'NOT SUPPORTED',
      reason: p.note, preset: p.id };
    const format = opts.format || p.formats[0];
    if (!p.formats.includes(format))
      return { ok: false, format, preset: p.id,
        reason: 'Preset ' + p.label + ' không xuất định dạng ' + format + ' (nhận: ' + p.formats.join(', ') + ')' };
    const merged = {
      fps: opts.fps !== undefined ? opts.fps : p.defaults.fps,
      f0: opts.f0 != null ? opts.f0 : null, f1: opts.f1 != null ? opts.f1 : null,
      name: opts.name || null, base: opts.base || 'export',
      rootMotion: opts.rootMotion || p.defaults.rootMotion,
      bake: opts.bake !== undefined ? opts.bake : p.defaults.bake,
      textures: opts.textures !== undefined ? opts.textures : p.defaults.textures,
      withMesh: opts.withMesh !== undefined ? opts.withMesh : p.defaults.withMesh,
      transform: opts.transform || { scale: p.defaults.scale, rotYDeg: 0, translate: [0, 0, 0] },
    };
    const v = validatePreset(sc, anims, presetId, merged);
    if (!v.ok) return { ok: false, format, preset: p.id, validation: v,
      reason: 'Validation FAIL — ' + v.verdict };
    const r = X.exportFormat(sc, anims, format, merged);
    if (!r.ok) return { ...r, preset: p.id, validation: v };
    const out = { ...r, preset: p.id, presetLabel: p.label, validation: v };
    const wantMeta = opts.metadataJson !== undefined ? opts.metadataJson : p.defaults.metadataJson;
    if (wantMeta) {
      const meta = buildMotionMetadata(sc, anims, presetId, r);
      const text = JSON.stringify(meta, null, 2);
      out.metadata = { text, byteLength: text.length,
        file: r.file.replace(/\.[^.]+$/, '') + '.motion-metadata.json', meta };
    }
    return out;
  }

  /* ================= 6 · LỊCH SỬ (metadata phiên này) ================= */
  const history = [];
  let _hid = 0;
  function addHistory(entry) { const e = { id: ++_hid, time: new Date().toISOString(), ...entry }; history.unshift(e); return e; }
  function listHistory() { return history.slice(); }
  function clearHistory() { history.length = 0; }

  /* ================= 7 · TỰ KIỂM ================= */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      const needAll = ['M', 'SK', 'EXPORTX', 'FBX', 'GLTF', 'BVH', 'MOCAP', 'SOLVE', 'POSE', 'RIG', 'BVHEXPORT'];
      const miss = needAll.filter(n => !has(n));
      mk('EXPORTPRESET · đủ module lõi', miss.length === 0 ? 'PASS' : 'FAIL',
        miss.length ? 'thiếu: ' + miss.join(', ') : 'đủ ' + needAll.length + ' module');
      if (miss.length) return finish(checks);
      const X = has('EXPORTX');
      // 1. Đủ 11 preset (7 hỗ trợ + 4 ghi NOT SUPPORTED), không preset nào claim sai
      const all = listPresets();
      const sup = all.filter(p => p.supported), unsup = all.filter(p => !p.supported);
      mk('EXPORTPRESET · 11 preset (7 SUPPORTED + 4 NOT SUPPORTED)',
        all.length === 11 && sup.length === 7 && unsup.length === 4 ? 'PASS' : 'FAIL',
        sup.length + ' hỗ trợ · ' + unsup.length + ' NOT SUPPORTED: ' + unsup.map(p => p.id).join(', '));
      // 2. Bảng hỗ trợ format: 8 SUPPORTED / 4 NOT SUPPORTED
      const sm = supportMatrix();
      mk('EXPORTPRESET · supportMatrix 8 SUPPORTED / 4 NOT SUPPORTED',
        sm.supported === 8 && sm.notSupported === 4 ? 'PASS' : 'FAIL',
        sm.supported + ' hỗ trợ · ' + sm.notSupported + ' NOT SUPPORTED · fpsFix: ' + sm.fpsFix.status);
      // 3. Scene thật: rig Mixamo + clip Walk synth @24fps (fps không chuẩn 30 để đo T17)
      const RIG = has('RIG'), MOCAP = has('MOCAP'), SOLVE = has('SOLVE');
      const sc = RIG.build(RIG.defaults('normal'), 'mixamo', true);
      const tk = MOCAP.synth('walk', { seed: 7 });
      MOCAP.clean(tk, {});
      const an = SOLVE.solve(sc, tk, { root: 'feet' }).anim;
      an.name = 'walk'; an.fps = 24;
      sc.anims = [an];
      // 4. Validate từng preset hỗ trợ → không FAIL (WARN về T17 được phép ở preset FBX)
      for (const pid of ['blender', 'threejs', 'unity', 'unreal', 'generic_fbx', 'generic_glb', 'pixijs']) {
        const v = validatePreset(sc, [an], pid, {});
        mk('EXPORTPRESET · validatePreset ' + pid,
          v.ok ? 'PASS' : 'FAIL',
          v.pass + ' PASS / ' + v.fail + ' FAIL / ' + v.warn + ' WARN — ' + v.verdict);
      }
      // 5. Xuất thật theo preset Blender (FBX @24fps) + đọc lại + đo TimeMode/CustomFrameRate
      const fb = exportWithPreset(sc, [an], 'blender', { format: 'fbx', base: 'test' });
      let tmInfo = 'không đọc được byte';
      if (fb.ok && fb.bytes) {
        const b = new Uint8Array(fb.bytes.buffer, fb.bytes.byteOffset, fb.bytes.byteLength);
        tmInfo = readFbxFpsBytes(b);
        const back = awaitVerifyFbx(fb);
        mk('EXPORTPRESET · export preset Blender → FBX @24fps',
          fb.ok && fb.metadata && fb.metadata.meta.preset === 'blender' ? 'PASS' : 'FAIL',
          (fb.byteLength / 1024).toFixed(1) + ' KB · metadata JSON kèm theo · ' + tmInfo + (back ? ' · ' + back : ''));
      } else {
        mk('EXPORTPRESET · export preset Blender → FBX @24fps', 'FAIL', fb.reason || 'không xuất được');
      }
      // 6. Xuất thật theo preset Three.js (GLB) + đọc lại
      const gl = exportWithPreset(sc, [an], 'threejs', { format: 'glb', base: 'test' });
      let glBack = null;
      if (gl.ok) { try { glBack = has('GLTF').parse(gl.bytes.buffer.slice(gl.bytes.byteOffset, gl.bytes.byteOffset + gl.bytes.byteLength)); } catch (e) { glBack = null; } }
      mk('EXPORTPRESET · export preset Three.js → GLB + đọc lại',
        gl.ok && glBack && glBack.joints.length === sc.joints.length && glBack.anims.length === 1 ? 'PASS' : 'FAIL',
        gl.ok ? (gl.byteLength / 1024).toFixed(1) + ' KB · đọc lại ' + (glBack ? glBack.joints.length + '/' + sc.joints.length + ' khớp · ' + glBack.anims.length + ' clip' : 'đọc lại lỗi') : (gl.reason || 'không xuất được'));
      // 7. Preset NOT SUPPORTED phải từ chối trung thực, không tạo file
      for (const pid of ['alembic', 'usd', 'spine', 'mp4']) {
        const r = exportWithPreset(sc, [an], pid, {});
        mk('EXPORTPRESET · preset ' + pid + ' từ chối NOT SUPPORTED',
          !r.ok && r.status === 'NOT SUPPORTED' && !r.bytes && !r.text ? 'PASS' : 'FAIL',
          r.status + ' — ' + (r.reason || '').slice(0, 60));
      }
      // 8. Metadata JSON parse được + đúng preset + đúng fps clip
      if (fb.ok && fb.metadata) {
        const mm = JSON.parse(fb.metadata.text);
        mk('EXPORTPRESET · motion metadata JSON đúng preset/fps',
          mm.preset === 'blender' && mm.clips[0].fps === 24 && mm.clips[0].frames === an.n ? 'PASS' : 'FAIL',
          'preset=' + mm.preset + ' · clip ' + mm.clips[0].name + ' ' + mm.clips[0].frames + 'f @ ' + mm.clips[0].fps + 'fps');
      }
    } catch (e) {
      mk('EXPORTPRESET · selfCheck lỗi ngoại lệ', 'FAIL', e.message);
    }
    return finish(checks);
  }
  function awaitVerifyFbx() { return ''; } // giữ chỗ: verify FBX async làm ở harness Node, không trong selfCheck đồng bộ
  /* Đọc TimeMode (int) + CustomFrameRate (double) từ byte FBX vừa ghi — đo thật lỗi T17.
     FBX binary: chuỗi = uint32 LE độ dài + byte; property P = S(name) S(type) S('') S('') + giá trị
     ('I' + int32 / 'D' + double LE). Quét tối đa 64 byte sau tên property để tìm marker. */
  function readFbxFpsBytes(b) {
    const findStr = s => {
      const needle = new TextEncoder().encode(s);
      outer: for (let i = 0; i + needle.length < b.length; i++) {
        for (let j = 0; j < needle.length; j++) if (b[i + j] !== needle[j]) continue outer;
        return i;
      }
      return -1;
    };
    const readAfter = (pos, marker, size, le) => {
      for (let i = pos; i < Math.min(pos + 64, b.length - size); i++) {
        if (b[i] === marker) {
          const dv = new DataView(b.buffer, b.byteOffset + i + 1, size);
          return size === 4 ? dv.getInt32(0, true) : dv.getFloat64(0, true);
        }
      }
      return null;
    };
    const tmPos = findStr('TimeMode');
    const cfPos = findStr('CustomFrameRate');
    const tm = tmPos >= 0 ? readAfter(tmPos, 0x49, 4, true) : null; // 'I'
    const cf = cfPos >= 0 ? readAfter(cfPos, 0x44, 8, true) : null; // 'D'
    return 'TimeMode=' + (tm == null ? '?' : tm) + ' · CustomFrameRate=' + (cf == null ? '?' : cf);
  }
  function finish(checks) {
    const pass = checks.filter(c => c.st === 'PASS').length;
    const fail = checks.filter(c => c.st === 'FAIL').length;
    return { ok: fail === 0, pass, fail, checks };
  }

  return { VERSION, PRESETS, listPresets, getPreset, supportMatrix, fpsFixStatus,
    validatePreset, buildMotionMetadata, exportWithPreset,
    addHistory, listHistory, clearHistory, selfCheck, readFbxFpsBytes };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.EXPORTPRESET = EXPORTPRESET;
if (typeof module !== 'undefined' && module.exports) module.exports = EXPORTPRESET;
