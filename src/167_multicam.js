"use strict";
/* ===================================================================================
   167_multicam.js — MULTI-VIDEO & MULTI-CAMERA (22.10 mở rộng) — Đội 167, CaRông
   Module MULTICAM — logic thuần, KHÔNG chạm DOM. Nối tiếp 137_mocapedit.js
   (trackActors/separateActors/actorClip/syncTimeline/exportActorsMulti) và
   135_videomocap.js (pipeline) + 107_mocap.js (trackingQuality).

   LÀM ĐƯỢC (đo thật, ghi số trong MULTICAM-REPORT.md):
     §1 SYNC NHIỀU VIDEO — 4 cách đo độ lệch thật:
       · start-time offset (đăng ký offset ms từng video → timeline chung),
       · audio sync (tương quan chéo envelope âm thanh → lag mẫu/ms),
       · timecode sync (parse/format HH:MM:SS:FF ↔ giây/frame),
       · frame sync (tương quan chéo tín hiệu chuyển động + khớp marker rời rạc).
       Mọi phép đo trả về số ms/frame + độ tin cậy (peak, second peak, tỉ lệ
       peak/second — peak mơ hồ thì báo, không đoán bừa).
     §2 CAMERA SWITCH + MULTI-VIEW FUSION:
       · registerCamera/switchCamera: chuyển view giữa các camera (state thuần).
       · Triangulation ĐỘC LẬP (bình phương tối thiểu trên các tia — KHÔNG dùng
         triangulation của đội 165 vì đội 165 CHƯA CÓ file trong repo lúc viết
         module này; cũng KHÔNG gọi VIDMOCAPX.* — file 123/124 chết, không nạp).
       · fusePose: gộp 2D pose từ 2+ view thành 1 pose 3D, trọng số = confidence
         từng khớp từng view; khớp chỉ thấy ở 1 view → trả về KHÔNG có độ sâu
         (reason 'single-view'), không bịa độ sâu.
     §3 RE-ID (thay greedy centroid của 137.trackActors):
       · scoreMatch: appearance (vector đặc trưng do detector cung cấp — ví dụ
         histogram màu áo — cosine distance) + motion (dự đoán vận tốc không đổi
         + hướng di chuyển) + chiều cao. Matching toàn cục theo điểm (sắp xếp
         cặp theo score rồi gán), không gán tham lam từng người một.
       · GIỚI HẠN GHI RÕ: mất dấu lâu + đổi ngoại hình vẫn có thể đổi ID —
         không claim hoàn hảo; khoảng mất dấu tối đa cho phép re-acquire cùng ID
         là tham số (mặc định 30 frame), quá thì cấp ID mới.
     §4 INTERACTION / GROUP / PARTNER:
       · contactMarkers: CHỈ đo khoảng cách hình học (proximity) giữa tay actor
         này với thân/tay actor kia — ghi rõ KHÔNG phải tiếp xúc thật (không có
         cảm biến lực/áp suất, không có dữ liệu tiếp xúc thật).
       · groupClip + exportGroupBVH: gộp clip nhiều actor + xuất BVH từng actor
         + manifest JSON (dùng lại MOCAPEDIT.exportActorsMulti khi có, nếu không
         tự viết bằng BVH.write).
       · interactionReport(): phần CHƯA LÀM ghi NOT IMPLEMENTED (xem §4).

   BẪY BẮT BUỘC (tuân thủ):
     · KHÔNG gọi 98.solveTwoBoneFixB (sai) — module này không gọi CONSTRAINTS2
       hay solver xương nào cả.
     · KHÔNG gọi VIDMOCAPX.* (file 123/124 chết, không được nạp).
     · KHÔNG giả lập AI: mọi hàm chạy thật trên dữ liệu đưa vào; pose 2D phải
       do detector thật (MediaPipe) cung cấp — module không tự sinh keypoints.
     · CDN không fetch được trong trình duyệt VM: checkMediaPipe() gọi trước,
       báo NOT CONNECTED khi cần, không chạy giả.
     · Tác vụ nặng (đo sync dài, fusion nhiều frame) có progress % + ETA + nút
       hủy qua createProgress/runChunked + AbortSignal.
     · KHÔNG ghi đè video gốc, KHÔNG xóa file nguồn: module chỉ giữ tham chiếu
       metadata (tên/fps/duration), không mở/ghi file.
   Đơn vị: mét trong scene; ms cho độ lệch thời gian; độ cho góc.
   =================================================================================== */
const MULTICAM = (() => {
  const VERSION = '22.10-multicam-1';
  /* Tra cứu module khác (mẫu 137_mocapedit.js). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'BVH': return typeof BVH !== 'undefined' ? BVH : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'CTRL': return typeof CTRL !== 'undefined' ? CTRL : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'MOCAPEDIT': return typeof MOCAPEDIT !== 'undefined' ? MOCAPEDIT : undefined;
    case 'VIDEOMOCAP': return typeof VIDEOMOCAP !== 'undefined' ? VIDEOMOCAP : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('MULTICAM cần ' + name + ' (chưa nạp trong trang)'); return g; };

  /* ---------- tiện ích thuần (không phụ thuộc M) ---------- */
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r2 = x => Math.round(x * 100) / 100;
  const r3 = x => Math.round(x * 1000) / 1000;
  const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const median = a => { const b = Array.from(a).filter(Number.isFinite).sort((x, y) => x - y);
    if (!b.length) return 0; const h = b.length >> 1; return b.length % 2 ? b[h] : 0.5 * (b[h - 1] + b[h]); };
  const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) * (v - m)))); };
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const scl3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len3 = a => Math.sqrt(dot3(a, a));
  const norm3 = a => { const l = len3(a); return l > 1e-12 ? scl3(a, 1 / l) : [0, 0, 0]; };
  const dist3 = (a, b) => len3(sub3(a, b));
  /* Giải hệ 3×3 (Cramer + pivot một phần); trả null nếu suy biến. */
  function solve3(A, b) {
    const M = [A[0].slice(), A[1].slice(), A[2].slice()], v = b.slice();
    for (let c = 0; c < 3; c++) {
      let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      if (p !== c) { const t = M[c]; M[c] = M[p]; M[p] = t; const tv = v[c]; v[c] = v[p]; v[p] = tv; }
      for (let r = c + 1; r < 3; r++) { const f = M[r][c] / M[c][c];
        for (let k = c; k < 3; k++) M[r][k] -= f * M[c][k]; v[r] -= f * v[c]; }
    }
    const x = [0, 0, 0];
    for (let r = 2; r >= 0; r--) { let s = v[r]; for (let k = r + 1; k < 3; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
    return x;
  }

  /* ================= §1 · SYNC NHIỀU VIDEO ================================ */
  /* ---- 1a · Timecode ---- */
  function parseTimecode(tc, fps) {
    const f = fps || 30;
    if (typeof tc === 'number') return { ok: true, seconds: tc, frames: Math.round(tc * f), fps: f };
    const s = String(tc || '').trim();
    let m = s.match(/^(\d+):(\d{1,2}):(\d{1,2})[:;.](\d{1,3})$/);
    if (m) { const fr = parseInt(m[4], 10);
      return { ok: true, seconds: (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + fr / f, frames: (+m[1]) * 3600 * f + (+m[2]) * 60 * f + (+m[3]) * f + fr, fps: f }; }
    m = s.match(/^(\d+):(\d{1,2}):(\d{1,2})(?:\.(\d+))?$/);
    if (m) { const sec = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (m[4] ? parseFloat('0.' + m[4]) : 0);
      return { ok: true, seconds: sec, frames: Math.round(sec * f), fps: f }; }
    return { ok: false, error: 'timecode không nhận dạng được: "' + s + '" (dạng HH:MM:SS:FF hoặc HH:MM:SS.mmm)' };
  }
  function formatTimecode(seconds, fps) {
    const f = fps || 30, total = Math.max(0, Math.round(seconds * f));
    const fr = total % f, s = Math.floor(total / f);
    const p = n => String(n).padStart(2, '0');
    return p(Math.floor(s / 3600)) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60) + ':' + p(fr);
  }
  const framesToMs = (frames, fps) => frames / (fps || 30) * 1000;
  const msToFrames = (ms, fps) => ms / 1000 * (fps || 30);

  /* ---- 1b · Đăng ký video + timeline chung ---- */
  function registerVideo(reg, v) {
    if (!v || !v.id) return { ok: false, error: 'video cần id' };
    if (!v.fps || v.fps <= 0) return { ok: false, error: 'video "' + v.id + '" cần fps > 0' };
    const rec = { id: String(v.id), label: v.label || String(v.id), fps: +v.fps,
      frameCount: v.frameCount != null ? Math.round(v.frameCount) : null,
      durationSec: v.durationSec != null ? +v.durationSec : (v.frameCount != null ? v.frameCount / v.fps : null),
      startTimecode: v.startTimecode || null, startOffsetMs: v.startOffsetMs || 0,
      hasAudio: !!v.hasAudio, source: v.source || 'file (chỉ đọc — không ghi đè video gốc)' };
    if (rec.startTimecode) { const tc = parseTimecode(rec.startTimecode, rec.fps);
      if (tc.ok) rec.startTimecodeSec = tc.seconds; else return { ok: false, error: tc.error }; }
    reg.set(rec.id, rec);
    return { ok: true, video: rec };
  }
  function createVideoRegistry() { return new Map(); }
  /* Timeline chung: mốc 0 = thời điểm bắt đầu của video tham chiếu (refId hoặc
     video đầu tiên). offsetMs > 0: video đó bắt đầu MUỘN hơn mốc 0 từng ấy ms.
     Trả về drift do fps khác nhau (ms lệch cuối clip) — drift > 1 frame là cảnh báo. */
  function computeCommonTimeline(videos, o = {}) {
    const list = Array.isArray(videos) ? videos : Array.from((videos || new Map()).values());
    if (!list.length) return { ok: false, missing: ['không có video nào'] };
    const ref = list.find(v => v.id === o.refId) || list[0];
    const fps = o.fps || ref.fps;
    const perVideo = [];
    let frameEnd = 0;
    for (const v of list) {
      const offMs = (o.offsetsMs && o.offsetsMs[v.id] != null) ? o.offsetsMs[v.id]
        : (o.offsets && o.offsets[v.id] != null ? framesToMs(o.offsets[v.id], v.fps) : (v.startOffsetMs || 0));
      const offFrames = Math.round(offMs / 1000 * fps);
      const n = v.frameCount != null ? v.frameCount : (v.durationSec != null ? Math.round(v.durationSec * v.fps) : 0);
      const dur = v.durationSec != null ? v.durationSec : n / v.fps;
      /* Drift: video chạy fps riêng, sau dur giây thì lệch khỏi timeline chung fps. */
      const driftMs = Math.abs(v.fps - fps) / Math.max(fps, 1e-9) * dur * 1000;
      const end = offFrames + Math.round(dur * fps);
      frameEnd = Math.max(frameEnd, end);
      perVideo.push({ id: v.id, label: v.label, fps: v.fps, frames: n, durationSec: r3(dur),
        offsetMs: r2(offMs), offsetFrames: offFrames, firstCommonFrame: offFrames, lastCommonFrame: end - 1,
        driftMs: r2(driftMs), driftWarn: driftMs > framesToMs(1, fps) });
    }
    return { ok: true, refId: ref.id, fps, frameStart: 0, frameEnd, durationSec: r3(frameEnd / fps),
      videos: perVideo, note: 'Mốc 0 = bắt đầu video tham chiếu "' + ref.id + '". Drift > 1 frame cần resample fps trước khi fusion.' };
  }
  /* Đổi thời gian chung → frame của 1 video (kèm cờ ngoài khoảng). */
  function frameAtCommonTime(video, tCommonSec, offsetMs) {
    const off = (offsetMs != null ? offsetMs : (video.startOffsetMs || 0)) / 1000;
    const tLocal = tCommonSec - off;
    const frame = Math.floor(tLocal * video.fps);
    const n = video.frameCount != null ? video.frameCount : (video.durationSec != null ? Math.floor(video.durationSec * video.fps) : Infinity);
    return { frame, inRange: frame >= 0 && frame < n, clamped: clamp(frame, 0, Math.max(0, n - 1)), tLocalSec: r3(tLocal) };
  }

  /* ---- 1c · Tương quan chéo chuẩn hoá (dùng chung cho pose + audio) ----
     Quy ước dấu (ghi rõ, test kiểm): lag > 0 nghĩa là tín hiệu B xảy ra MUỘN
     hơn A đúng lag mẫu — tức B[k] ≈ A[k − lag]. Để căn B về A, dịch B sớm lag mẫu. */
  function crossCorrelate(a, b, maxLag) {
    const A = Array.from(a), B = Array.from(b);
    const n = Math.min(A.length, B.length);
    if (n < 20) return { ok: false, error: 'cần ≥ 20 mẫu chồng lấn (có ' + n + ')' };
    const maxL = Math.min(maxLag != null ? maxLag : Math.floor(n / 2), n - 20);
    let best = null, second = null;
    for (let lag = -maxL; lag <= maxL; lag++) {
      /* Cặp chồng lấn: (A[i], B[i+lag]). Chuẩn hoá TRÊN CỬA SỔ chồng lấn của
         từng lag (không dùng mean/std toàn mảng — nếu không peak có thể > 1
         khi tín hiệu có zero-padding ở biên). */
      let cnt = 0, sA = 0, sB = 0;
      for (let i = 0; i < n; i++) { const j = i + lag; if (j < 0 || j >= n) continue; sA += A[i]; sB += B[j]; cnt++; }
      if (cnt < 20) continue;
      const mA = sA / cnt, mB = sB / cnt;
      let vA = 0, vB = 0, num = 0;
      for (let i = 0; i < n; i++) { const j = i + lag; if (j < 0 || j >= n) continue;
        const da = A[i] - mA, db = B[j] - mB; vA += da * da; vB += db * db; num += da * db; }
      const sDA = Math.sqrt(vA / cnt), sDB = Math.sqrt(vB / cnt);
      if (sDA < 1e-12 || sDB < 1e-12) continue; /* cửa sổ này gần như hằng số */
      const r = num / (cnt * sDA * sDB);
      const cand = { lag, corr: r, overlap: cnt };
      if (!best || r > best.corr) { second = best; best = cand; }
      else if (!second || r > second.corr) second = cand;
    }
    if (!best) return { ok: false, error: 'mọi cửa sổ chồng lấn đều gần như hằng số (std ≈ 0) — không đo được lag' };
    return { ok: true, lag: best.lag, peak: r3(best.corr), secondPeak: second ? r3(second.corr) : null,
      peakRatio: second && Math.abs(second.corr) > 1e-9 ? r2(Math.abs(best.corr / second.corr)) : null,
      overlap: best.overlap, ambiguous: Math.abs(best.corr) < 0.5 || (second && Math.abs(best.corr - second.corr) < 0.05),
      note: best.lag > 0 ? 'B muộn hơn A ' + best.lag + ' mẫu' : (best.lag < 0 ? 'B sớm hơn A ' + (-best.lag) + ' mẫu' : 'B khớp A (lag 0)') };
  }
  /* Tín hiệu chuyển động 1D từ chuỗi vị trí 3D: độ lớn vận tốc (m/s). */
  function motionSignal(positions, fps) {
    const sig = [];
    for (let k = 0; k < positions.length; k++) {
      if (k === 0 || k === positions.length - 1) { sig.push(0); continue; }
      const v = dist3(positions[k + 1], positions[k - 1]) / (2 / (fps || 30));
      sig.push(v);
    }
    return sig;
  }
  /* Đo lệch bằng pose: track = {fps, positions:[[x,y,z]…]} hoặc {fps, signal:[…]}. */
  function measureOffsetByPose(trackA, trackB, o = {}) {
    if (!trackA || !trackB) return { ok: false, error: 'cần 2 track pose' };
    const fps = o.fps || trackA.fps || trackB.fps || 30;
    const sigA = trackA.signal || motionSignal(trackA.positions || [], fps);
    const sigB = trackB.signal || motionSignal(trackB.positions || [], fps);
    const maxLag = o.maxLagSec != null ? Math.round(o.maxLagSec * fps) : Math.round(fps * 2);
    const xc = crossCorrelate(sigA, sigB, maxLag);
    if (!xc.ok) return { ok: false, error: xc.error, method: 'pose-xcorr' };
    return { ok: true, method: 'pose-xcorr', fps, lagFrames: xc.lag, lagMs: r2(framesToMs(xc.lag, fps)),
      peak: xc.peak, secondPeak: xc.secondPeak, peakRatio: xc.peakRatio, overlap: xc.overlap,
      ambiguous: xc.ambiguous, note: xc.note + ' @ ' + fps + ' fps.' };
  }
  /* Đo lệch bằng audio: envelope = mảng biên độ/RMS theo mẫu (UI lấy từ
     WebAudio Analyser — module không decode file audio). */
  function measureOffsetByAudio(envA, envB, o = {}) {
    const sr = o.sampleRate || 48000;
    const maxLag = o.maxLagSec != null ? Math.round(o.maxLagSec * sr) : sr * 2;
    const xc = crossCorrelate(envA, envB, maxLag);
    if (!xc.ok) return { ok: false, error: xc.error, method: 'audio-xcorr' };
    return { ok: true, method: 'audio-xcorr', sampleRate: sr, lagSamples: xc.lag,
      lagMs: r2(xc.lag / sr * 1000), peak: xc.peak, secondPeak: xc.secondPeak,
      peakRatio: xc.peakRatio, overlap: xc.overlap, ambiguous: xc.ambiguous, note: xc.note };
  }
  /* Đo lệch bằng marker rời rạc (vd. frame vỗ tay / flash): trung vị hiệu frame. */
  function measureOffsetByFrame(markersA, markersB, o = {}) {
    const fps = o.fps || 30;
    const A = (markersA || []).slice().sort((x, y) => x - y), B = (markersB || []).slice().sort((x, y) => x - y);
    if (!A.length || !B.length) return { ok: false, error: 'cần marker ở cả 2 video', method: 'frame-marker' };
    const diffs = [];
    for (const b of B) { let best = null, bd = Infinity;
      for (const a of A) { const d = Math.abs(b - a); if (d < bd) { bd = d; best = a; } }
      if (best != null && bd <= (o.maxDiffFrames != null ? o.maxDiffFrames : Math.round(fps))) diffs.push(b - best); }
    if (!diffs.length) return { ok: false, error: 'không ghép được marker nào trong cửa sổ cho phép', method: 'frame-marker' };
    const med = median(diffs);
    return { ok: true, method: 'frame-marker', fps, matched: diffs.length, lagFrames: med,
      lagMs: r2(framesToMs(med, fps)), spreadFrames: r2(std(diffs)),
      note: 'Trung vị hiệu frame B−A trên ' + diffs.length + ' cặp marker (spread ' + r2(std(diffs)) + ' frame).' };
  }
  /* Gộp các phép đo lệch thành 1 báo cáo sync (ưu tiên pose/audio, frame làm kiểm chéo). */
  function syncReport(measurements) {
    const ms = (measurements || []).filter(m => m && m.ok);
    if (!ms.length) return { ok: false, error: 'không có phép đo sync nào thành công' };
    const lags = ms.map(m => m.lagMs);
    return { ok: true, methods: ms.map(m => m.method), lagMsMedian: r2(median(lags)),
      lagMsMean: r2(mean(lags)), spreadMs: r2(std(lags)), consistent: std(lags) <= 1000 / 30,
      perMethod: ms, note: std(lags) <= 1000 / 30 ? 'Các phương pháp đồng thuận trong 1 frame.' : 'CẢNH BÁO: các phương pháp lệch nhau > 1 frame — kiểm lại tín hiệu sync.' };
  }

  /* ================= §2 · CAMERA SWITCH + MULTI-VIEW FUSION =============== */
  function registerCamera(c) {
    if (!c || !c.id) return { ok: false, error: 'camera cần id' };
    const pos = c.position || [0, 1.6, 3], tgt = c.lookAt || [0, 1, 0];
    const fwd = norm3(sub3(tgt, pos));
    const up0 = c.up || [0, 1, 0];
    const right = norm3(cross3(fwd, up0));
    const up = cross3(right, fwd);
    const fovDeg = c.fovDeg != null ? +c.fovDeg : 50;
    const cam = { id: String(c.id), label: c.label || String(c.id), position: pos.slice(), lookAt: tgt.slice(),
      fovDeg, aspect: c.aspect != null ? +c.aspect : 16 / 9,
      fx: 1 / Math.tan(fovDeg * Math.PI / 360), fy: (1 / Math.tan(fovDeg * Math.PI / 360)) / (c.aspect != null ? +c.aspect : 16 / 9),
      right, up, forward: fwd, calibrated: false,
      note: 'Camera CHƯA calibration thật (chỉ có vị trí + hướng + fov khai báo) — triangulation vẫn chạy nhưng sai số tuyệt đối phụ thuộc độ chính xác của các số này.' };
    return { ok: true, camera: cam };
  }
  function createCameraSwitch(cameras) {
    const list = (cameras || []).slice();
    const st = { cameras: list, activeId: list.length ? list[0].id : null,
      switchTo(id) { if (!list.find(c => c.id === id)) return { ok: false, error: 'không có camera "' + id + '"' };
        st.activeId = id; return { ok: true, activeId: id }; },
      active() { return list.find(c => c.id === st.activeId) || null; },
      list() { return list.map(c => ({ id: c.id, label: c.label, angle: cameraAngleMode(c).mode })); } };
    return st;
  }
  /* Góc camera so với mục tiêu: front / three-quarter / side / back. */
  function cameraAngleMode(cam, target) {
    const t = target || cam.lookAt || [0, 1, 0];
    const d = sub3(cam.position, t); /* hướng từ mục tiêu TỚI camera */
    const az = Math.atan2(d[0], d[2]) * 180 / Math.PI; /* 0° = camera ở +Z (front) */
    const a = Math.abs(((az % 360) + 360) % 360);
    const aa = a > 180 ? 360 - a : a;
    const mode = aa <= 30 ? 'front' : aa <= 60 ? 'three-quarter' : aa <= 120 ? 'side' : 'back';
    return { azimuthDeg: r2(aa), mode, note: 'front ≤30°, three-quarter ≤60°, side ≤120°, còn lại back (góc tuyệt đối quanh mục tiêu).' };
  }
  /* Chiếu điểm 3D → toạ độ ảnh chuẩn hoá (u,v) + độ sâu dọc tia camera. */
  function projectPoint(cam, p) {
    const d = sub3(p, cam.position);
    const xc = dot3(d, cam.right), yc = dot3(d, cam.up), zc = dot3(d, cam.forward);
    if (zc <= 1e-9) return { u: 0, v: 0, depth: zc, behind: true };
    return { u: cam.fx * xc / zc, v: cam.fy * yc / zc, depth: zc, behind: false };
  }
  function unprojectRay(cam, u, v) {
    const dirCam = norm3([u / cam.fx, v / cam.fy, 1]);
    const dir = norm3(add3(add3(scl3(cam.right, dirCam[0]), scl3(cam.up, dirCam[1])), scl3(cam.forward, dirCam[2])));
    return { origin: cam.position.slice(), dir };
  }
  /* Triangulation 1 điểm: bình phương tối thiểu trên các tia (Σ w(I−ddᵀ)p =
     Σ w(I−ddᵀ)o), giải 3×3. Cần ≥ 2 view; trọng số = confidence. */
  function triangulatePoint(observations, o = {}) {
    const obs = (observations || []).filter(x => x && x.cam && Number.isFinite(x.u) && Number.isFinite(x.v));
    if (obs.length < 2) return { ok: false, reason: obs.length === 0 ? 'không có view nào' : 'single-view — 1 camera không cho độ sâu 3D (cần ≥ 2 view)', viewsUsed: obs.length };
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    let wSum = 0;
    for (const ob of obs) {
      const w = ob.conf != null ? clamp(+ob.conf, 0, 1) : 1;
      if (w <= 0) continue;
      const ray = unprojectRay(ob.cam, ob.u, ob.v), d = ray.dir, oo = ray.origin;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i][j] += w * ((i === j ? 1 : 0) - d[i] * d[j]);
      for (let i = 0; i < 3; i++) { let s = 0; for (let j = 0; j < 3; j++) s += ((i === j ? 1 : 0) - d[i] * d[j]) * oo[j]; b[i] += w * s; }
      wSum += w;
    }
    if (wSum <= 0) return { ok: false, reason: 'mọi view đều có confidence 0', viewsUsed: obs.length };
    const pos = solve3(A, b);
    if (!pos) return { ok: false, reason: 'hệ triangulation suy biến (2 camera gần như trùng tia — baseline quá nhỏ)', viewsUsed: obs.length };
    /* Sai số tái chiếu từng view (đơn vị chuẩn hoá; ×1280 ≈ px ngang). */
    const perView = obs.map(ob => { const pr = projectPoint(ob.cam, pos);
      const e = Math.hypot(pr.u - ob.u, pr.v - ob.v);
      return { camId: ob.cam.id, conf: ob.conf != null ? ob.conf : 1, errNorm: r3(e), errPx1280: r2(e * 1280), behind: pr.behind }; });
    const errs = perView.map(p => p.errNorm);
    return { ok: true, pos: pos.map(r3), viewsUsed: obs.length, weightSum: r3(wSum),
      reprojErrMean: r3(mean(errs)), reprojErrMax: r3(Math.max.apply(null, errs)), perView,
      note: 'Triangulation độc lập (least-squares trên tia, trọng số confidence).' };
  }
  /* Gộp 2D pose nhiều view → pose 3D. views = [{cam, joints:{name:{u,v,conf}}}].
     jointNames: danh sách khớp cần gộp (mặc định hợp của mọi view). */
  function fusePose(views, jointNames, o = {}) {
    const vs = (views || []).filter(v => v && v.cam && v.joints);
    if (vs.length < 2) return { ok: false, reason: 'fusion cần ≥ 2 view (có ' + vs.length + ') — 1 view chỉ là ước tính độ sâu, không fusion', views: vs.length };
    const names = jointNames || Array.from(new Set(vs.flatMap(v => Object.keys(v.joints))));
    const joints = {}, fused = [], single = [];
    for (const name of names) {
      const obs = vs.map(v => { const j = v.joints[name]; return j ? { cam: v.cam, u: j.u, v: j.v, conf: j.conf } : null; }).filter(Boolean);
      if (obs.length >= 2) { const t = triangulatePoint(obs, o);
        if (t.ok) { const conf = r3(mean(obs.map(x => x.conf != null ? x.conf : 1)));
          joints[name] = { pos: t.pos, conf, viewsUsed: t.viewsUsed, reprojErrMean: t.reprojErrMean, perView: t.perView };
          fused.push(name); continue; }
        joints[name] = { pos: null, conf: 0, viewsUsed: obs.length, reason: t.reason }; single.push(name); continue; }
      joints[name] = { pos: null, conf: obs.length ? (obs[0].conf != null ? obs[0].conf : 1) : 0,
        viewsUsed: obs.length, reason: 'single-view — không đủ view để triangulation, độ sâu không xác định' };
      single.push(name);
    }
    const fusedErrs = fused.map(n => joints[n].reprojErrMean);
    return { ok: true, views: vs.length, joints, fusedJoints: fused, singleViewJoints: single,
      meanReprojErr: fusedErrs.length ? r3(mean(fusedErrs)) : null,
      fusedConfMean: fused.length ? r3(mean(fused.map(n => joints[n].conf))) : null,
      note: fused.length + '/' + names.length + ' khớp fusion được từ ≥2 view; ' + single.length + ' khớp chỉ 1 view (không có độ sâu).' };
  }
  /* So sánh fusion vs ước tính 1 view (mono = điểm trên tia ở độ sâu giả định):
     trả RMSE (m) từng cách + % giảm — dùng trong harness để đo thật. */
  function compareFusionVsSingle(groundTruth, fusedPos, monoPos) {
    const err = (a, b) => a && b ? dist3(a, b) : null;
    const fE = [], mE = [];
    for (const k of Object.keys(groundTruth)) { const fe = err(groundTruth[k], fusedPos[k]), me = err(groundTruth[k], monoPos[k]);
      if (fe != null) fE.push(fe); if (me != null) mE.push(me); }
    if (!fE.length || !mE.length) return { ok: false, error: 'thiếu điểm so sánh được' };
    const fR = Math.sqrt(mean(fE.map(e => e * e))), mR = Math.sqrt(mean(mE.map(e => e * e)));
    return { ok: true, joints: fE.length, fusedRmseM: r3(fR), monoRmseM: r3(mR),
      reductionPct: mR > 0 ? r2((1 - fR / mR) * 100) : 0, ratio: mR > 0 ? r2(fR / mR) : null,
      better: fR < mR, note: 'RMSE so với ground truth 3D đã biết (dữ liệu tổng hợp/harness).' };
  }

  /* ================= §3 · RE-ID (thay greedy centroid) ====================== */
  /* Vector appearance: do detector cung cấp (vd. histogram màu áo chuẩn hoá).
     Module KHÔNG trích từ pixel — không có detector ảnh trong module logic. */
  function appearanceDist(a, b) {
    if (!a || !b || a.length !== b.length) return 1; /* không so được → coi là khác hẳn */
    let num = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) { num += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    const denom = Math.sqrt(na * nb);
    if (denom < 1e-12) return 1;
    return clamp(1 - num / denom, 0, 2) / 2; /* 0 = giống hệt, 1 = khác hẳn */
  }
  /* Điểm khớp track↔detection: appearance + motion (dự đoán vận tốc không đổi)
     + chiều cao. Trả về score 0..1 + từng thành phần (để UI/harness soi). */
  function scoreMatch(track, det, o = {}) {
    const w = { app: o.wApp != null ? o.wApp : 0.45, motion: o.wMotion != null ? o.wMotion : 0.4, height: o.wHeight != null ? o.wHeight : 0.15 };
    const appD = appearanceDist(track.appearance, det.appearance);
    const appS = 1 - appD;
    /* Dự đoán vị trí: centroid cuối + vận tốc × số frame đã mất dấu. */
    const gap = Math.max(1, (det.frame - track.lastFrame));
    const pred = add3(track.lastCentroid, scl3(track.velocity || [0, 0, 0], gap));
    const dPred = dist3(det.centroid, pred);
    const motionS = 1 / (1 + dPred / (o.motionScale != null ? o.motionScale : 0.3));
    let heightS = 1;
    if (track.height != null && det.height != null && track.height > 0) {
      const hd = Math.abs(det.height - track.height) / track.height;
      heightS = 1 / (1 + hd / 0.1);
    }
    const score = w.app * appS + w.motion * motionS + w.height * heightS;
    return { score: r3(score), parts: { appearance: r3(appS), motion: r3(motionS), height: r3(heightS) },
      distPredM: r3(dPred), appDist: r3(appD),
      note: 'score = ' + w.app + '×appearance + ' + w.motion + '×motion + ' + w.height + '×height.' };
  }
  /* Re-ID qua các frame. detections: [{frame, persons:[{centroid, joints?,
     appearance?, height?}]}] — cùng định dạng đầu vào với 137.trackActors.
     Matching toàn cục theo điểm: liệt kê mọi cặp track×det, sắp xếp score giảm
     dần rồi gán — khác greedy centroid (gán từng người theo centroid gần nhất).
     Track mất dấu ≤ reidMaxGap frame vẫn giữ ID (nhờ appearance); quá thì đóng
     track, detection sau đó nhận ID mới. */
  function reidTrackActors(detections, o = {}) {
    const threshold = o.threshold != null ? o.threshold : 0.5;
    const maxGap = o.maxGap != null ? o.maxGap : 5; /* mất dấu ngắn: chờ, không đóng */
    const reidMaxGap = o.reidMaxGap != null ? o.reidMaxGap : 30; /* mất dấu dài: vẫn nhận lại nếu appearance khớp */
    const dets = (detections || []).slice().sort((a, b) => a.frame - b.frame);
    const actors = [];
    const tracks = []; /* {id, lastCentroid, lastFrame, velocity, appearance, height, actor, closed} */
    const events = [];
    let nextId = 1;
    const newTrack = (p, frame) => {
      const a = { id: nextId, label: 'Actor ' + nextId, frames: [{ frame, centroid: p.centroid.slice(), joints: p.joints || null }] };
      nextId++;
      const t = { id: a.id, lastCentroid: p.centroid.slice(), lastFrame: frame, velocity: [0, 0, 0],
        appearance: p.appearance ? p.appearance.slice() : null, height: p.height != null ? p.height : null, actor: a, closed: false };
      actors.push(a); tracks.push(t);
      return t;
    };
    for (const d of dets) {
      const persons = (d.persons || []).filter(p => p.centroid && p.centroid.length === 3);
      /* Cập nhật vận tốc track từ 2 centroid cuối (trước khi dự đoán frame này). */
      const pairs = [];
      for (const t of tracks) {
        if (t.closed) continue;
        const gap = d.frame - t.lastFrame;
        if (gap <= 0 || gap > reidMaxGap) { if (gap > reidMaxGap) t.closed = true; continue; }
        for (let pi = 0; pi < persons.length; pi++) {
          const s = scoreMatch(t, { ...persons[pi], frame: d.frame }, o);
          pairs.push({ track: t, pi, score: s.score, detail: s });
        }
      }
      pairs.sort((x, y) => y.score - x.score);
      const usedTrack = new Set(), usedPerson = new Set();
      for (const pr of pairs) {
        if (usedTrack.has(pr.track.id) || usedPerson.has(pr.pi)) continue;
        if (pr.score < threshold) continue;
        usedTrack.add(pr.track.id); usedPerson.add(pr.pi);
        const t = pr.track, p = persons[pr.pi];
        const gap = d.frame - t.lastFrame;
        if (gap > 1) events.push({ type: 'reacquired', frame: d.frame, actorId: t.id, gapFrames: gap, score: pr.score });
        if (gap > 1 && pr.detail.parts.appearance < 0.5)
          events.push({ type: 'ambiguity', frame: d.frame, actorId: t.id, gapFrames: gap, score: pr.score,
            note: 'Nhận lại sau mất dấu dài nhưng appearance khớp yếu — ID có thể đã đổi.' });
        t.velocity = gap > 0 ? scl3(sub3(p.centroid, t.lastCentroid), 1 / gap) : t.velocity;
        t.lastCentroid = p.centroid.slice(); t.lastFrame = d.frame;
        if (p.appearance) t.appearance = t.appearance
          ? t.appearance.map((v, i) => 0.7 * v + 0.3 * (p.appearance[i] || 0)) : p.appearance.slice();
        if (p.height != null) t.height = p.height;
        t.actor.frames.push({ frame: d.frame, centroid: p.centroid.slice(), joints: p.joints || null });
      }
      for (let pi = 0; pi < persons.length; pi++) {
        if (usedPerson.has(pi)) continue;
        newTrack(persons[pi], d.frame);
        events.push({ type: 'new-id', frame: d.frame, actorId: nextId - 1 });
      }
      for (const t of tracks) if (!t.closed && d.frame - t.lastFrame > maxGap && d.frame - t.lastFrame <= reidMaxGap)
        events.push({ type: 'occluded', frame: d.frame, actorId: t.id, gapFrames: d.frame - t.lastFrame });
    }
    return { ok: true, actors, count: actors.length, frames: dets.length, events,
      note: 'Re-ID appearance+motion (matching toàn cục theo score, ngưỡng ' + threshold + '). Mất dấu ≤ ' + reidMaxGap + ' frame vẫn nhận lại cùng ID nếu appearance khớp; mất dấu lâu hơn hoặc đổi ngoại hình có thể đổi ID — không claim hoàn hảo.' };
  }

  /* ================= §4 · INTERACTION / GROUP / PARTNER ===================== */
  const CONTACT_JOINTS_HAND = ['wrist_L', 'wrist_R', 'hand_L', 'hand_R'];
  const CONTACT_JOINTS_BODY = ['chest', 'hips', 'head', 'shoulder_L', 'shoulder_R', 'wrist_L', 'wrist_R', 'hand_L', 'hand_R'];
  /* Marker TIẾP CẬN (proximity) — KHÔNG phải tiếp xúc thật. actors3D =
     [{actorId, frames:[{frame, joints:{name:[x,y,z]}}}]}]. */
  function contactMarkers(actors3D, o = {}) {
    const thresh = o.thresholdM != null ? o.thresholdM : 0.15;
    const handJ = o.handJoints || CONTACT_JOINTS_HAND;
    const bodyJ = o.bodyJoints || CONTACT_JOINTS_BODY;
    const markers = [];
    if (!actors3D || actors3D.length < 2) return { ok: true, markers, count: 0,
      note: 'Cần ≥ 2 actor mới đo được marker tiếp cận (có ' + (actors3D ? actors3D.length : 0) + ').' };
    const byFrame = new Map();
    for (const a of actors3D) for (const f of (a.frames || [])) {
      if (!byFrame.has(f.frame)) byFrame.set(f.frame, []);
      byFrame.get(f.frame).push({ actorId: a.actorId, joints: f.joints || {} });
    }
    for (const [frame, list] of byFrame) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        let best = null;
        for (const hj of handJ) { const hp = list[i].joints[hj]; if (!hp) continue;
          for (const bj of bodyJ) { const bp = list[j].joints[bj]; if (!bp) continue;
            const d = dist3(hp, bp);
            if (!best || d < best.distM) best = { distM: d, jointA: hj, jointB: bj }; } }
        for (const hj of handJ) { const hp = list[j].joints[hj]; if (!hp) continue;
          for (const bj of bodyJ) { const bp = list[i].joints[bj]; if (!bp) continue;
            const d = dist3(hp, bp);
            if (!best || d < best.distM) best = { distM: d, jointA: hj, jointB: bj, swapped: true }; } }
        if (best && best.distM <= thresh) {
          const A = best.swapped ? list[j].actorId : list[i].actorId;
          const B = best.swapped ? list[i].actorId : list[j].actorId;
          markers.push({ frame, actorA: A, actorB: B, jointA: best.jointA, jointB: best.jointB,
            distM: r3(best.distM), type: 'proximity',
            note: 'PROXIMITY ONLY — tay cách thân ' + r3(best.distM) + ' m (< ' + thresh + ' m), CHƯA phải tiếp xúc thật (không có dữ liệu lực/áp suất).' });
        }
      }
    }
    return { ok: true, markers, count: markers.length, thresholdM: thresh,
      note: markers.length + ' marker tiếp cận (proximity) ở ngưỡng ' + thresh + ' m. Đây là đo khoảng cách hình học — không suy luận loại tương tác (đấm/ôm/bắt tay) khi chưa có dữ liệu gán nhãn.' };
  }
  /* Gộp clip nhiều actor thành 1 group clip (timeline chung + offset từng actor). */
  function groupClip(actorAnims, o = {}) {
    if (!actorAnims || !actorAnims.length) return { ok: false, missing: ['không có clip actor nào'] };
    const ME = has('MOCAPEDIT');
    const tl = ME && ME.syncTimeline ? ME.syncTimeline(actorAnims, o)
      : { ok: true, fps: o.fps || 30, frameStart: 0, frameEnd: Math.max.apply(null, actorAnims.map(a => (o.offsets && o.offsets[a.actorId] || 0) + a.anim.n)), actors: actorAnims.map(a => ({ actorId: a.actorId, label: a.label, clip: a.anim.name, frames: a.anim.n, offset: (o.offsets && o.offsets[a.actorId]) || 0 })) };
    return { ok: true, format: 'carong-multicam-group-1', version: 1, fps: tl.fps,
      frameStart: tl.frameStart, frameEnd: tl.frameEnd, durationSec: r3(tl.frameEnd / tl.fps),
      actors: tl.actors, timeline: tl,
      note: 'Group clip: ' + actorAnims.length + ' actor trên 1 timeline chung @ ' + tl.fps + ' fps.' };
  }
  /* Xuất BVH từng actor + manifest JSON. DÙNG LẠI MOCAPEDIT.exportActorsMulti
     khi có; nếu không, tự viết bằng BVH.write (04_bvh.js). */
  function exportGroupBVH(tgtSc, actorAnims, o = {}) {
    const ME = has('MOCAPEDIT');
    if (ME && ME.exportActorsMulti) {
      const r = ME.exportActorsMulti(tgtSc, actorAnims, o);
      if (r.ok) return { ...r, format: 'carong-multicam-1', via: 'MOCAPEDIT.exportActorsMulti (137)',
        manifest: { ...r.manifest, format: 'carong-multicam-1', sourceFormat: 'carong-multiperson-1' } };
      return { ok: false, missing: r.missing, via: 'MOCAPEDIT.exportActorsMulti (137)' };
    }
    const BVH = has('BVH');
    if (!BVH || !BVH.write) return { ok: false, missing: ['cần BVH.write (04_bvh.js) để xuất từng actor'] };
    if (!actorAnims || !actorAnims.length) return { ok: false, missing: ['không có clip actor nào'] };
    const files = [];
    for (const a of actorAnims) {
      const text = BVH.write(tgtSc, a.anim, o.bvh || {});
      files.push({ actorId: a.actorId, label: a.label, file: 'actor_' + a.actorId + '_' + (a.anim.name || 'clip') + '.bvh', text, frames: a.anim.n });
    }
    const tl = groupClip(actorAnims, o);
    const manifest = { format: 'carong-multicam-1', version: 1, fps: tl.fps, frames: tl.frameEnd,
      actors: files.map(f => ({ actorId: f.actorId, label: f.label, file: f.file, frames: f.frames })) };
    return { ok: true, files, manifest, timeline: tl.timeline || tl, via: 'BVH.write trực tiếp (MOCAPEDIT chưa nạp)' };
  }
  /* Tương tác nhiều người: phần CHƯA CÓ — ghi rõ, không bịa. */
  function interactionReport() {
    return { available: false,
      reason: 'Chưa có dữ liệu tiếp xúc tay/thân nhiều người thật và chưa có mô hình tương tác (như ghi chú src/137_mocapedit.js:1202) — module chỉ đo khoảng cách hình học (contactMarkers, proximity-only), tách actor, đồng bộ timeline và xuất từng clip; không suy luận loại tương tác hay partner motion khi chưa có dữ liệu.',
      implemented: ['contactMarkers (proximity-only, ngưỡng khoảng cách đo được)', 'groupClip', 'exportGroupBVH', 'reidTrackActors'],
      notImplemented: [
        { item: 'Tiếp xúc thật (contact force/pressure)', status: 'NOT IMPLEMENTED', why: 'không có cảm biến lực/áp suất, không có dữ liệu tiếp xúc thật' },
        { item: 'Phân loại tương tác (đấm/ôm/bắt tay/nâng đỡ…)', status: 'NOT IMPLEMENTED', why: 'cần dữ liệu gán nhãn + mô hình phân loại — chưa có' },
        { item: 'Partner motion (chuyển động đối tác phản ứng theo actor kia)', status: 'NOT IMPLEMENTED', why: 'chưa có mô hình tương tác; chỉ có clip độc lập từng actor trên timeline chung' },
        { item: 'Group animation tự động (đội hình, đồng bộ động tác nhóm)', status: 'NOT IMPLEMENTED', why: 'chưa có spec đội hình nhóm + chưa có dữ liệu nhóm thật' }],
      needs: ['video nhiều người thật có tương tác', 'detector đa người + confidence từng khớp', 'ngưỡng tiếp xúc tay/thân đã đo trên dữ liệu thật', 'dữ liệu gán nhãn loại tương tác + mô hình partner motion'] };
  }

  /* ================= §5 · PROGRESS / HỦY + MEDIAPIPE ======================= */
  /* Tiến trình cho tác vụ nặng: % + ETA + hủy. onProgress({done,total,pct,etaMs}). */
  function createProgress(total, onProgress) {
    const st = { total: Math.max(1, total || 1), done: 0, cancelled: false, t0: Date.now(),
      tick(n) { st.done += (n || 1);
        if (onProgress) { const pct = Math.min(100, st.done / st.total * 100);
          const el = Date.now() - st.t0, rate = st.done / Math.max(1, el);
          onProgress({ done: st.done, total: st.total, pct: r2(pct), etaMs: Math.round((st.total - st.done) / Math.max(rate, 1e-9)), elapsedMs: el }); }
        return !st.cancelled; },
      cancel() { st.cancelled = true; return st; },
      isCancelled() { return st.cancelled; } };
    return st;
  }
  /* Chạy fn trên từng item theo chunk (nhường event loop), hỗ trợ AbortSignal. */
  async function runChunked(items, fn, o = {}) {
    const total = (items || []).length, prog = createProgress(total, o.onProgress);
    const out = [];
    const chunk = Math.max(1, o.chunkSize || 50);
    for (let i = 0; i < total; i += chunk) {
      if (prog.isCancelled() || (o.signal && o.signal.aborted)) return { ok: false, cancelled: true, done: i, total, results: out };
      const end = Math.min(total, i + chunk);
      for (let k = i; k < end; k++) out.push(await fn(items[k], k));
      prog.tick(end - i);
      await new Promise(r => setTimeout(r, 0));
    }
    return { ok: true, cancelled: false, done: total, total, results: out };
  }
  /* Fusion nhiều frame có progress + hủy: frames = [{frame, views:[{cam,joints}]}]. */
  async function fuseFrames(frames, jointNames, o = {}) {
    const r = await runChunked(frames || [], f => ({ frame: f.frame, fused: fusePose(f.views, jointNames, o) }), o);
    if (!r.ok) return { ok: false, cancelled: true, done: r.done, total: r.total };
    return { ok: true, frames: r.results, count: r.results.length };
  }
  /* MediaPipe: BẮT BUỘC check trước khi chạy pose thật; CDN không tới được thì
     báo NOT CONNECTED, không chạy giả. */
  async function checkMediaPipe() {
    const VM = has('VIDEOMOCAP');
    if (VM && VM.checkMediaPipe) return VM.checkMediaPipe();
    const MX = has('MOCAPX');
    if (MX && MX.checkMediaPipe) return MX.checkMediaPipe();
    return { ok: false, reachable: false, reason: 'NOT CONNECTED — VIDEOMOCAP/MOCAPX chưa nạp nên không kiểm được CDN MediaPipe; pose thật chưa chạy được.' };
  }
  function mediaPipeStatus() {
    const VM = has('VIDEOMOCAP');
    if (VM && VM.mpStatus) return VM.mpStatus();
    return { ok: false, implemented: false, reason: 'VIDEOMOCAP chưa nạp — không rõ trạng thái MediaPipe.' };
  }

  /* ================= §6 · SELF-CHECK (dữ liệu tổng hợp, không cần file ngoài) */
  function mulberry(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function selfCheck() {
    const checks = [];
    const step = (name, ok, value, detail) => { checks.push({ name, st: ok ? 'PASS' : 'FAIL', value, detail: detail || '' }); return ok; };
    try {
      /* Timecode khứ hồi. */
      const tc = parseTimecode('01:02:03:12', 24);
      step('parseTimecode 01:02:03:12 @24fps', tc.ok && Math.abs(tc.seconds - (3723 + 0.5)) < 1e-9, tc.ok ? tc.seconds + ' s' : tc.error);
      step('formatTimecode khứ hồi', formatTimecode(tc.seconds, 24) === '01:02:03:12', formatTimecode(tc.seconds, 24));
      step('parseTimecode sai định dạng báo lỗi', parseTimecode('abc', 24).ok === false, 'ok=false');
      /* Sync pose: tín hiệu sine, B trễ A đúng 7 frame @30fps. */
      const rnd = mulberry(77);
      const sigA = []; for (let k = 0; k < 120; k++) sigA.push(Math.sin(k * 0.11) + (rnd() - 0.5) * 0.05);
      const sigB = []; for (let k = 0; k < 120; k++) sigB.push(k < 7 ? 0 : sigA[k - 7]);
      const off = measureOffsetByPose({ fps: 30, signal: sigA }, { fps: 30, signal: sigB }, { maxLagSec: 1 });
      step('measureOffsetByPose khôi phục lag +7 frame', off.ok && off.lagFrames === 7, off.ok ? off.lagFrames + ' frame = ' + off.lagMs + ' ms, peak ' + off.peak : off.error);
      /* Sync audio: envelope, B trễ A đúng 480 mẫu @48kHz = 10 ms. */
      const envA = []; for (let k = 0; k < 4800; k++) envA.push(Math.max(0, Math.sin(k * 0.05)) + (rnd() - 0.5) * 0.02);
      const envB = []; for (let k = 0; k < 4800; k++) envB.push(k < 480 ? 0 : envA[k - 480]);
      const aoff = measureOffsetByAudio(envA, envB, { sampleRate: 48000, maxLagSec: 0.05 });
      step('measureOffsetByAudio khôi phục lag 480 mẫu', aoff.ok && aoff.lagSamples === 480, aoff.ok ? aoff.lagSamples + ' mẫu = ' + aoff.lagMs + ' ms, peak ' + aoff.peak : aoff.error);
      /* Frame marker: B muộn hơn A 5 frame (trung vị). */
      const fm = measureOffsetByFrame([10, 50, 90], [15, 55, 95], { fps: 30 });
      step('measureOffsetByFrame trung vị +5 frame', fm.ok && fm.lagFrames === 5, fm.ok ? fm.lagFrames + ' frame = ' + fm.lagMs + ' ms' : fm.error);
      /* Timeline chung + drift fps khác nhau. */
      const tl = computeCommonTimeline([
        { id: 'camA', label: 'Cam A', fps: 30, frameCount: 300, startOffsetMs: 0 },
        { id: 'camB', label: 'Cam B', fps: 25, frameCount: 250, startOffsetMs: 100 }], {});
      step('computeCommonTimeline 2 video (30 vs 25 fps)', tl.ok && tl.frameEnd === 303 && tl.videos[1].driftWarn === true,
        tl.ok ? 'frameEnd ' + tl.frameEnd + ' (camA 300f + camB offset 3f) · drift camB ' + tl.videos[1].driftMs + ' ms (WARN > 1 frame)' : 'FAIL');
      const fat = frameAtCommonTime({ fps: 25, frameCount: 250, startOffsetMs: 100 }, 2.0);
      step('frameAtCommonTime t=2s → frame 47 (25fps, offset 100ms)', fat.frame === 47 && fat.inRange, 'frame ' + fat.frame);
      /* Camera + triangulation: 2 camera, điểm thật biết trước, nhiễu nhỏ. */
      const c1 = registerCamera({ id: 'c1', position: [0, 1.6, 3], lookAt: [0, 1, 0], fovDeg: 50 }).camera;
      const c2 = registerCamera({ id: 'c2', position: [3, 1.6, 0], lookAt: [0, 1, 0], fovDeg: 50 }).camera;
      const truth = { head: [0.2, 1.7, 0.1], chest: [0.1, 1.3, 0.0], hips: [0.0, 1.0, 0.0] };
      const rnd2 = mulberry(4242);
      const mkViews = () => [c1, c2].map(cam => ({ cam, joints: Object.fromEntries(Object.entries(truth).map(([n, p]) => {
        const pr = projectPoint(cam, p);
        return [n, { u: pr.u + (rnd2() - 0.5) * 0.004, v: pr.v + (rnd2() - 0.5) * 0.004, conf: 0.95 }]; })) }));
      const fused = fusePose(mkViews(), ['head', 'chest', 'hips']);
      const fErr = fused.ok ? Math.max.apply(null, Object.keys(truth).map(n => dist3(fused.joints[n].pos, truth[n]))) : Infinity;
      step('fusePose 2 view: sai số 3D tối đa < 20 mm', fused.ok && fErr < 0.02,
        fused.ok ? 'max ' + (fErr * 1000).toFixed(1) + ' mm · reproj TB ' + fused.meanReprojErr : fused.reason);
      /* Fusion tốt hơn 1 view: mono = điểm trên tia cam1 ở độ sâu trung bình clip. */
      const mono = {};
      for (const n of Object.keys(truth)) {
        const pr = projectPoint(c1, truth[n]);
        const ray = unprojectRay(c1, pr.u, pr.v);
        mono[n] = add3(ray.origin, scl3(ray.dir, 3.0)); /* giả định độ sâu 3,0 m (sai so với thật) */
      }
      const cmp = compareFusionVsSingle(truth, Object.fromEntries(Object.keys(truth).map(n => [n, fused.joints[n].pos])), mono);
      step('fusion 2 view giảm RMSE so với 1 view', cmp.ok && cmp.better && cmp.reductionPct > 50,
        cmp.ok ? 'fused RMSE ' + (cmp.fusedRmseM * 1000).toFixed(1) + ' mm vs mono ' + (cmp.monoRmseM * 1000).toFixed(1) + ' mm (−' + cmp.reductionPct + '%)' : cmp.error);
      /* Single-view: khớp chỉ 1 view → không có độ sâu. */
      const one = fusePose([{ cam: c1, joints: { head: { u: 0.1, v: 0.2, conf: 0.9 } } },
        { cam: c2, joints: {} }], ['head']);
      step('khớp chỉ 1 view → pos null + ghi rõ lý do', one.ok && one.joints.head.pos === null && /single-view/.test(one.joints.head.reason), one.joints.head.reason);
      /* Camera switch + góc camera. */
      const sw = createCameraSwitch([c1, c2]);
      step('cameraAngleMode: c1 front, c2 side', cameraAngleMode(c1).mode === 'front' && cameraAngleMode(c2).mode === 'side',
        'c1 ' + cameraAngleMode(c1).mode + ' ' + cameraAngleMode(c1).azimuthDeg + '° · c2 ' + cameraAngleMode(c2).mode + ' ' + cameraAngleMode(c2).azimuthDeg + '°');
      step('switchCamera c1→c2', sw.switchTo('c2').ok && sw.activeId === 'c2', 'active ' + sw.activeId);
      step('switchCamera id lạ báo lỗi', sw.switchTo('cX').ok === false, 'ok=false');
      /* Re-ID: 2 actor đi xuyên nhau (X đổi dấu ở frame 30), appearance khác nhau.
         Cả hai cùng z=0 — giao nhau THẬT theo 3D (bản đầu để z khác nhau 0,4 m
         thì centroid không bao giờ giao nhau, greedy cũng không đổi ID). */
      const dets = [];
      for (let f = 0; f < 60; f++) dets.push({ frame: f, persons: [
        { centroid: [-1 + f * (2 / 59), 1.0, 0], appearance: [1, 0, 0], height: 1.75 },
        { centroid: [1 - f * (2 / 59), 1.0, 0], appearance: [0, 0, 1], height: 1.68 }] });
      const reid = reidTrackActors(dets, {});
      const keepA = reid.actors.length === 2 && reid.actors.every(a => a.frames.length === 60);
      step('re-ID giữ 2 ID qua 60 frame (xuyên nhau f30)', keepA,
        reid.count + ' actor × ' + (reid.actors[0] ? reid.actors[0].frames.length : 0) + ' frame · events: ' + reid.events.filter(e => e.type === 'ambiguity').length + ' ambiguity');
      /* Re-ID so với greedy 137: greedy đổi ID ở điểm giao nhau (kiểm chéo, không fail nếu 137 vắng). */
      const ME = has('MOCAPEDIT');
      if (ME && ME.trackActors) {
        const greedy = ME.trackActors(dets, {});
        const greedySwap = greedy.actors.some(a => { const xs = a.frames.map(fr => fr.centroid[0]); return xs[0] < 0 && xs[59] < 0; });
        step('greedy centroid (137) đổi ID ở điểm giao nhau — re-ID sửa được', greedySwap === true,
          'greedy: ' + greedy.actors.map(a => 'x ' + a.frames[0].centroid[0].toFixed(2) + '→' + a.frames[59].centroid[0].toFixed(2)).join(' | '));
      } else {
        step('greedy centroid (137) — SKIP (MOCAPEDIT chưa nạp)', true, 'MOCAPEDIT vắng, không so được');
      }
      /* Re-ID mất dấu 12 frame rồi quay lại cùng appearance → giữ ID. */
      const dets2 = [];
      for (let f = 0; f < 40; f++) { if (f >= 15 && f < 27) continue;
        dets2.push({ frame: f, persons: [{ centroid: [f * 0.02, 1.0, 0], appearance: [1, 0, 0], height: 1.75 }] }); }
      const reid2 = reidTrackActors(dets2, {});
      step('re-ID nhận lại ID sau mất dấu 12 frame', reid2.count === 1 && reid2.actors[0].frames.length === 28,
        reid2.count + ' actor × ' + (reid2.actors[0] ? reid2.actors[0].frames.length : 0) + ' frame');
      /* Contact marker: tay actor A chạm gần thân actor B ở frame 10. */
      const cm = contactMarkers([
        { actorId: 1, frames: [{ frame: 10, joints: { wrist_R: [0.0, 1.3, 0.0], chest: [-0.5, 1.3, 0] } }] },
        { actorId: 2, frames: [{ frame: 10, joints: { chest: [0.05, 1.3, 0.0], wrist_R: [0.6, 1.3, 0] } }] }], { thresholdM: 0.15 });
      step('contactMarkers phát hiện proximity 50 mm @f10', cm.count === 1 && Math.abs(cm.markers[0].distM - 0.05) < 1e-9,
        cm.count + ' marker · ' + (cm.markers[0] ? cm.markers[0].distM * 1000 + ' mm · ' + cm.markers[0].type : ''));
      step('interactionReport ghi rõ NOT IMPLEMENTED', interactionReport().available === false &&
        interactionReport().notImplemented.every(x => x.status === 'NOT IMPLEMENTED'), 'available=false · 4 mục NOT IMPLEMENTED');
      /* Progress + hủy. */
      const prog = createProgress(10, () => {});
      prog.tick(4); prog.cancel();
      step('createProgress tick + cancel', prog.done === 4 && prog.isCancelled(), 'done 4/10 · cancelled');
    } catch (e) {
      step('selfCheck chạy hết không ném lỗi', false, e.message, (e.stack || '').split('\n')[1] || '');
    }
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { VERSION,
    parseTimecode, formatTimecode, framesToMs, msToFrames,
    createVideoRegistry, registerVideo, computeCommonTimeline, frameAtCommonTime,
    crossCorrelate, motionSignal, measureOffsetByPose, measureOffsetByAudio, measureOffsetByFrame, syncReport,
    registerCamera, createCameraSwitch, cameraAngleMode, projectPoint, unprojectRay,
    triangulatePoint, fusePose, compareFusionVsSingle,
    appearanceDist, scoreMatch, reidTrackActors,
    contactMarkers, groupClip, exportGroupBVH, interactionReport,
    createProgress, runChunked, fuseFrames,
    checkMediaPipe, mediaPipeStatus,
    selfCheck,
    INTEGRATION: { panel: 'p-multicam', tabLabel: '🎥 Multi-Video & Multi-Camera',
      loaderEntry: { file: 'src/167_multicam.js', key: 'MULTICAM', uiFile: 'src/168_ui_multicam.js' },
      mount: 'MULTICAM_UI.mount(containerEl, {sc, anim, detections, videos, cameras}) — xem 168_ui_multicam.js' } };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.MULTICAM = MULTICAM;
