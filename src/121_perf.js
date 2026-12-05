"use strict";
/* ===================================================================================
   121_perf.js — PERFORMANCE (Part 17) · Đội 12, CaRông / CASCADEUR AI PRO STUDIO
   Logic thuần (không chạm DOM, không cần WebGL để test) — mọi hàm đều đo được
   bằng Node (xem tests/unit-perf.js). UI đọc số liệu thật ở 122_ui_perf.js.

   GHI RÕ THEO three r128 + renderer hiện có (không bịa):
   · Frustum Culling — toán thuần ở đây (mặt phẳng từ ma trận view-proj);
     viewport 08_render.js hiện VẼ HẾT items (không culling) → áp dụng culling
     là việc tích hợp sau (đặt visible=false cho item ngoài frustum).
   · Instancing — three r128 CÓ InstancedMesh; renderer custom 08_render.js
     KHÔNG dùng instancing (mỗi item 1 draw call) → chỉ dùng được khi vẽ qua THREE.
   · LOD — three r128 CÓ THREE.LOD; ở đây chỉ có bộ chọn mức thuần (lodSelect).
   · Efficient Skeleton Updates — dirty-flag ở đây (newBoneUpdater).
   · GPU Skinning — CÓ SẴN: 08_render.js skin trên GPU (ma trận xương qua
     texture RGBA32F, WebGL2); three r128 SkinnedMesh cũng skin trên GPU qua
     boneTexture. Không cần viết thêm shader.
   · Optimized Materials / Texture Compression — chỉ ước tính VRAM ở đây
     (estimateTextureMB); nén thật (KTX2/Basis) CHƯA CÓ trong repo → ghi rõ.
   · Animation Sampling / Keyframe Compression — nén tham lam ở đây
     (compressQuatTrack/compressScalarTrack), đo sai số tái tạo.
   · Quaternion Interpolation — dùng M.qslerp đã có (01_math.js).
   · Bone Update Optimization / Cached Pose — pose cache + dirty-flag ở đây.
   · Background Processing (Web Workers) — supportsWorker() probe thật:
     trình duyệt có Worker; Node test KHÔNG có Worker toàn cục → báo rõ
     "cần trình duyệt", không giả vờ chạy Worker trong Node.
   · Physics Fixed Time Step / Iterative Solver / Broad-Narrow Phase /
     Spatial Partitioning / Cached Simulation — fixed stepper + spatial hash
     (broad phase) ở đây; narrow phase dùng đo khoảng cách AABB/sphere thật.
   · Lazy Loading / Asset Streaming / Memory Management — budget + ước tính
     VRAM ở đây; streaming thật thuộc về loader (chưa có) → ghi rõ.
   =================================================================================== */
const PERF = (() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const MM = 1000;

  /* ---------- ngân sách + đo khung hình ---------- */
  const DEFAULT_BUDGETS = { fps: 30, frameMs: 1000 / 30, tris: 200000, drawCalls: 100, verts: 100000, vramMB: 256, bones: 128 };
  function newSampler(budgetFps) {
    const cap = 240, buf = [];
    return {
      budgetFps: budgetFps || 30, buf,
      push(dtMs) { buf.push(dtMs); if (buf.length > cap) buf.shift(); },
      get n() { return buf.length; },
      avgMs() { return buf.length ? buf.reduce((a, b) => a + b, 0) / buf.length : 0; },
      fps() { const a = this.avgMs(); return a > 0 ? 1000 / a : 0; },
      p95Ms() { if (!buf.length) return 0; const s = buf.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]; },
      worstMs() { return buf.length ? Math.max(...buf) : 0; },
      overBudgetMs() { const lim = 1000 / this.budgetFps; return buf.filter(v => v > lim).length; },
    };
  }
  function checkBudgets(stats, budgets) {
    const b = { ...DEFAULT_BUDGETS, ...(budgets || {}) };
    const v = [];
    if (stats.fps != null && stats.fps < b.fps) v.push({ key: 'fps', got: +stats.fps.toFixed(1), limit: b.fps, msg: 'FPS dưới ngân sách' });
    if (stats.frameMs != null && stats.frameMs > b.frameMs) v.push({ key: 'frameMs', got: +stats.frameMs.toFixed(1), limit: +b.frameMs.toFixed(1), msg: 'frame chậm hơn ngân sách' });
    if (stats.tris != null && stats.tris > b.tris) v.push({ key: 'tris', got: stats.tris, limit: b.tris, msg: 'quá nhiều tam giác' });
    if (stats.drawCalls != null && stats.drawCalls > b.drawCalls) v.push({ key: 'drawCalls', got: stats.drawCalls, limit: b.drawCalls, msg: 'quá nhiều draw call' });
    if (stats.vramMB != null && stats.vramMB > b.vramMB) v.push({ key: 'vramMB', got: +stats.vramMB.toFixed(1), limit: b.vramMB, msg: 'VRAM ước tính vượt ngân sách' });
    if (stats.bones != null && stats.bones > b.bones) v.push({ key: 'bones', got: stats.bones, limit: b.bones, msg: 'quá nhiều xương cho 1 skin' });
    return { ok: v.length === 0, violations: v };
  }

  /* ---------- frustum culling (mặt phẳng từ ma trận view-proj cột-major) ---------- */
  function planesFromVP(vp) {
    // vp: Float64Array(16) cột-major (như M.m4mul). 6 mặt: left/right/bottom/top/near/far.
    const rows = [];
    for (let r = 0; r < 4; r++) rows.push([vp[r], vp[4 + r], vp[8 + r], vp[12 + r]]);
    const mk = (a, b, s) => {
      const n = [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      return { n: [n[0] / l, n[1] / l, n[2] / l], d: (a[3] + s * b[3]) / l };
    };
    const c3 = rows[3];
    return [mk(c3, rows[0], 1), mk(c3, rows[0], -1), mk(c3, rows[1], 1), mk(c3, rows[1], -1), mk(c3, rows[2], 1), mk(c3, rows[2], -1)];
  }
  function sphereVisible(center, r, planes) {
    for (const pl of planes) {
      if (pl.n[0] * center[0] + pl.n[1] * center[1] + pl.n[2] * center[2] + pl.d < -r) return false;
    }
    return true;
  }
  function cull(items, planes) {
    // items: [{id, center:[x,y,z], radius}] → {visible:[id], culled:[id]}
    const visible = [], culled = [];
    for (const it of items) (sphereVisible(it.center, it.radius, planes) ? visible : culled).push(it.id);
    return { visible, culled };
  }

  /* ---------- LOD ---------- */
  function lodSelect(dist, thresholds) {
    const t = thresholds || [3, 8]; // <3 m: mức 0 (đủ chi tiết); 3–8 m: mức 1; >8 m: mức 2
    if (dist < t[0]) return 0;
    if (dist < t[1]) return 1;
    return 2;
  }

  /* ---------- keyframe compression (tham lam, đo sai số tái tạo) ---------- */
  // Quay: giữ key khi nội suy slerp giữa 2 key giữ lại lệch > tolDeg.
  function compressQuatTrack(times, quats, tolDeg) {
    if (!times.length) return { kept: [], removed: 0, maxErrDeg: 0 };
    const q = quats, n = times.length, kept = [0];
    const qangle = (a, b) => {
      let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
      d = Math.min(1, Math.abs(d));
      return 2 * Math.acos(d);
    };
    const slerp = (a, b, t) => {
      let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
      let bb = b;
      if (d < 0) { d = -d; bb = [-b[0], -b[1], -b[2], -b[3]]; }
      if (d > 0.9995) { const out = [0, 0, 0, 0]; for (let c = 0; c < 4; c++) out[c] = a[c] + (bb[c] - a[c]) * t; const l = Math.hypot(...out) || 1; return out.map(v => v / l); }
      const th = Math.acos(Math.min(1, d)), s = Math.sin(th);
      const w1 = Math.sin((1 - t) * th) / s, w2 = Math.sin(t * th) / s;
      return [a[0] * w1 + bb[0] * w2, a[1] * w1 + bb[1] * w2, a[2] * w1 + bb[2] * w2, a[3] * w1 + bb[3] * w2];
    };
    let maxErr = 0, last = 0;
    for (let i = 1; i < n; i++) {
      let worst = 0;
      for (let k = last + 1; k < i; k++) {
        const u = (times[k] - times[last]) / (times[i] - times[last] || 1);
        const err = qangle(q[k], slerp(q[last], q[i], u)) * 180 / Math.PI;
        worst = Math.max(worst, err);
      }
      if (worst > tolDeg) { kept.push(i - 1); last = i - 1; }
    }
    if (kept[kept.length - 1] !== n - 1) kept.push(n - 1);
    // sai số tái tạo tối đa trên toàn track với bộ key đã giữ
    for (let s = 0; s < kept.length - 1; s++) {
      const a = kept[s], b = kept[s + 1];
      for (let k = a + 1; k < b; k++) {
        const u = (times[k] - times[a]) / (times[b] - times[a] || 1);
        maxErr = Math.max(maxErr, qangle(q[k], slerp(q[a], q[b], u)) * 180 / Math.PI);
      }
    }
    return { kept, removed: n - kept.length, maxErrDeg: +maxErr.toFixed(4) };
  }
  function compressScalarTrack(times, vals, tol) {
    if (!times.length) return { kept: [], removed: 0, maxErr: 0 };
    const n = times.length, kept = [0];
    let maxErr = 0, last = 0;
    for (let i = 1; i < n; i++) {
      let worst = 0;
      for (let k = last + 1; k < i; k++) {
        const u = (times[k] - times[last]) / (times[i] - times[last] || 1);
        worst = Math.max(worst, Math.abs(vals[k] - (vals[last] + (vals[i] - vals[last]) * u)));
      }
      if (worst > tol) { kept.push(i - 1); last = i - 1; }
    }
    if (kept[kept.length - 1] !== n - 1) kept.push(n - 1);
    for (let s = 0; s < kept.length - 1; s++) {
      const a = kept[s], b = kept[s + 1];
      for (let k = a + 1; k < b; k++) {
        const u = (times[k] - times[a]) / (times[b] - times[a] || 1);
        maxErr = Math.max(maxErr, Math.abs(vals[k] - (vals[a] + (vals[b] - vals[a]) * u)));
      }
    }
    return { kept, removed: n - kept.length, maxErr: +maxErr.toFixed(6) };
  }

  /* ---------- cached pose + dirty-flag bone update ---------- */
  function newPoseCache(maxEntries) {
    const max = maxEntries || 64, map = new Map();
    let hits = 0, misses = 0;
    return {
      get hits() { return hits; }, get misses() { return misses; },
      key(animName, frame) { return animName + ':' + frame; },
      get(animName, frame) { const v = map.get(animName + ':' + frame); if (v !== undefined) { hits++; return v; } misses++; return null; },
      set(animName, frame, world) {
        const k = animName + ':' + frame;
        if (map.has(k)) map.delete(k);
        map.set(k, world);
        while (map.size > max) map.delete(map.keys().next().value);
      },
      get size() { return map.size; },
      clear() { map.clear(); hits = 0; misses = 0; },
    };
  }
  function newBoneUpdater(nJoints, parent) {
    const dirty = new Uint8Array(nJoints);
    return {
      markDirty(j) { if (j >= 0 && j < nJoints) dirty[j] = 1; },
      markSubtree(j, children) {
        // children: Map<j, [con]> — đánh dấu j + toàn bộ con cháu
        const stack = [j];
        while (stack.length) { const c = stack.pop(); if (c < 0 || c >= nJoints) continue; dirty[c] = 1; (children.get(c) || []).forEach(k => stack.push(k)); }
      },
      // Trả danh sách khớp cần cập nhật theo thứ tự cha-trước-con (chỉ khớp bẩn
      // hoặc có tổ tiên bẩn), kèm số khớp bỏ qua được.
      updateList() {
        const out = [];
        let skipped = 0;
        for (let j = 0; j < nJoints; j++) {
          let need = !!dirty[j];
          if (!need) { let p = parent[j]; while (p != null && p >= 0) { if (dirty[p]) { need = true; break; } p = parent[p]; } }
          if (need) out.push(j); else skipped++;
        }
        dirty.fill(0);
        return { update: out, skipped };
      },
    };
  }

  /* ---------- physics: fixed time step + spatial hash (broad phase) ---------- */
  function newFixedStepper(stepS) {
    let acc = 0;
    return {
      get remainder() { return acc; },
      accumulate(dtS, fn) {
        acc += Math.min(dtS, stepS * 5); // kẹp tránh spiral of death
        let steps = 0;
        while (acc >= stepS) { fn(stepS); acc -= stepS; steps++; }
        return steps;
      },
      reset() { acc = 0; },
    };
  }
  function newSpatialHash(cellSize) {
    const cell = cellSize || 0.5, map = new Map();
    const key = (x, y, z) => Math.floor(x / cell) + ',' + Math.floor(y / cell) + ',' + Math.floor(z / cell);
    const items = new Map();
    return {
      insert(id, min, max) {
        items.set(id, { min, max });
        for (let x = Math.floor(min[0] / cell); x <= Math.floor(max[0] / cell); x++)
          for (let y = Math.floor(min[1] / cell); y <= Math.floor(max[1] / cell); y++)
            for (let z = Math.floor(min[2] / cell); z <= Math.floor(max[2] / cell); z++) {
              const k = x + ',' + y + ',' + z;
              if (!map.has(k)) map.set(k, new Set());
              map.get(k).add(id);
            }
      },
      clear() { map.clear(); items.clear(); },
      get size() { return items.size; },
      // Cặp ứng viên broad-phase (cùng ô) — narrow phase (đo thật) do caller làm.
      queryPairs() {
        const pairs = new Set();
        for (const set of map.values()) {
          const arr = [...set];
          for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
            const a = arr[i], b = arr[j];
            pairs.add(a < b ? a + '|' + b : b + '|' + a);
          }
        }
        return [...pairs].map(s => s.split('|'));
      },
    };
  }
  // Narrow phase: 2 AABB có giao nhau không (đo thật, không ước lượng).
  function aabbOverlap(aMin, aMax, bMin, bMax) {
    return aMin[0] <= bMax[0] && aMax[0] >= bMin[0] && aMin[1] <= bMax[1] && aMax[1] >= bMin[1] && aMin[2] <= bMax[2] && aMax[2] >= bMin[2];
  }

  /* ---------- texture / VRAM ---------- */
  function estimateTextureMB(o) {
    const w = o.w, h = o.h, ch = o.channels || 4, bpc = o.bytesPerChannel || 1;
    let bytes = w * h * ch * bpc;
    if (o.mipmaps !== false) bytes *= 4 / 3; // chuỗi mipmap ≈ +33%
    if (o.faces) bytes *= o.faces; // cubemap ×6
    return +(bytes / (1024 * 1024)).toFixed(2);
  }
  function compressedEstimateMB(o, format) {
    // Block compression: DXT1/BC1 4bpp, DXT5/BC3 + ETC2 8bpp, ASTC 4×4 8bpp.
    const bpp = { dxt1: 4, bc1: 4, dxt5: 8, bc3: 8, etc2: 8, astc4x4: 8 }[String(format || 'dxt1').toLowerCase()] || 4;
    let bytes = Math.ceil(o.w / 4) * Math.ceil(o.h / 4) * 16 * (bpp / 8);
    if (o.mipmaps !== false) bytes *= 4 / 3;
    return +(bytes / (1024 * 1024)).toFixed(2);
  }

  /* ---------- workers: probe thật, không giả vờ ---------- */
  function supportsWorker() {
    let browserWorker = false, nodeWorkerThreads = false;
    try { browserWorker = typeof Worker !== 'undefined'; } catch (e) { browserWorker = false; }
    try {
      if (typeof require === 'function') { require('worker_threads'); nodeWorkerThreads = true; }
    } catch (e) { nodeWorkerThreads = false; }
    return {
      browserWorker, nodeWorkerThreads,
      usable: browserWorker || nodeWorkerThreads,
      note: browserWorker ? 'Worker chạy được trong trình duyệt này'
        : nodeWorkerThreads ? 'worker_threads chạy được trong Node (không phải Worker trình duyệt)'
        : 'Môi trường test Node này KHÔNG có Worker toàn cục — background processing cần kiểm trong trình duyệt thật',
    };
  }

  /* ---------- self-check (Node) ---------- */
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value) => checks.push({ name, ok: !!ok, value: String(value == null ? '' : value) });
    try {
      const s = newSampler(30);
      for (let i = 0; i < 60; i++) s.push(1000 / 60);
      ck('Sampler 60fps: fps ≈ 60', Math.abs(s.fps() - 60) < 0.5, 'fps=' + s.fps().toFixed(1));
      ck('Sampler p95 ≈ 16.7 ms', Math.abs(s.p95Ms() - 1000 / 60) < 0.1, 'p95=' + s.p95Ms().toFixed(2) + ' ms');
      ck('checkBudgets: FPS 20 < 30 → violation', checkBudgets({ fps: 20 }, {}).violations.some(v => v.key === 'fps'), '1 violation fps');
      ck('checkBudgets: FPS 60 → ok', checkBudgets({ fps: 60, tris: 1000, drawCalls: 5 }, {}).ok, 'ok');
      // Frustum: camera nhìn −Z từ gốc, fov 90° — cầu trước mặt thấy, cầu sau lưng không.
      const vp = new Float64Array(16); // ma trận chiếu 90°, aspect 1, near 0.1 far 100, view = I (nhìn −Z)
      const t = 1 / Math.tan(Math.PI / 4); vp[0] = t; vp[5] = t; vp[10] = (100 + 0.1) / (0.1 - 100); vp[11] = -1; vp[14] = 2 * 100 * 0.1 / (0.1 - 100); vp[15] = 0;
      const planes = planesFromVP(vp);
      ck('Frustum: cầu (0,0,−5) thấy được', sphereVisible([0, 0, -5], 0.5, planes), 'thấy');
      ck('Frustum: cầu (0,0,+5) sau camera bị loại', !sphereVisible([0, 0, 5], 0.5, planes), 'loại');
      ck('Frustum: cầu (0,0,−5) r=0.1 vẫn thấy', sphereVisible([0, 0, -5], 0.1, planes), 'thấy');
      const culled = cull([{ id: 'a', center: [0, 0, -5], radius: 0.5 }, { id: 'b', center: [0, 0, 5], radius: 0.5 }], planes);
      ck('cull(): 1 thấy / 1 loại', culled.visible.length === 1 && culled.culled.length === 1, '1/1');
      ck('LOD: 2 m → 0, 5 m → 1, 20 m → 2', lodSelect(2) === 0 && lodSelect(5) === 1 && lodSelect(20) === 2, '0/1/2');
      // Nén keyframe: quay đều 0→90° trong 10 key — sai số tái tạo ≤ tol.
      const times = Array.from({ length: 11 }, (_, i) => i);
      const quats = times.map(i => { const a = (i / 10) * Math.PI / 2 / 2; return [0, Math.sin(a), 0, Math.cos(a)]; });
      const comp = compressQuatTrack(times, quats, 1);
      ck('Nén quat: bớt key, sai số tái tạo ≤ 1°', comp.removed > 0 && comp.maxErrDeg <= 1, 'bớt ' + comp.removed + ' key, maxErr ' + comp.maxErrDeg + '°');
      const comp2 = compressScalarTrack(times, times.map(i => i * i), 2);
      ck('Nén scalar: bớt key, sai số ≤ 2', comp2.removed > 0 && comp2.maxErr <= 2, 'bớt ' + comp2.removed + ' key');
      const cache = newPoseCache(2);
      cache.set('Idle', 0, [1]); cache.set('Idle', 1, [2]); cache.set('Idle', 2, [3]);
      ck('Pose cache LRU: quá 2 mục thì mục cũ nhất bị đẩy', cache.size === 2 && cache.get('Idle', 0) === null && cache.get('Idle', 2) !== null, 'size=2');
      const upd = newBoneUpdater(4, [null, 0, 1, 1]);
      upd.markDirty(1);
      const ul = upd.updateList();
      ck('Dirty-flag: đổi khớp 1 → cập nhật 1,2,3 (không cập nhật 0)', ul.update.join(',') === '1,2,3' && ul.skipped === 1, 'cập nhật ' + ul.update.join(','));
      const st = newFixedStepper(1 / 60);
      let n = 0;
      const steps = st.accumulate(0.05, () => n++);
      ck('Fixed step 1/60 s: 0.05 s → 3 bước', steps === 3 && n === 3, steps + ' bước, dư ' + st.remainder.toFixed(4) + ' s');
      const sh = newSpatialHash(1);
      sh.insert('a', [0, 0, 0], [0.5, 0.5, 0.5]); sh.insert('b', [0.4, 0, 0], [0.9, 0.5, 0.5]); sh.insert('c', [5, 5, 5], [5.5, 5.5, 5.5]);
      const pairs = sh.queryPairs();
      ck('Spatial hash: chỉ cặp a–b là ứng viên (c xa)', pairs.length === 1 && pairs[0][0] === 'a' && pairs[0][1] === 'b', '1 cặp');
      ck('AABB overlap: a–b giao, a–c không', aabbOverlap([0, 0, 0], [0.5, 0.5, 0.5], [0.4, 0, 0], [0.9, 0.5, 0.5]) && !aabbOverlap([0, 0, 0], [0.5, 0.5, 0.5], [5, 5, 5], [5.5, 5.5, 5.5]), 'giao/không');
      ck('Texture 1024² RGBA+mipmap ≈ 5.33 MB', Math.abs(estimateTextureMB({ w: 1024, h: 1024 }) - 5.33) < 0.01, estimateTextureMB({ w: 1024, h: 1024 }) + ' MB');
      ck('DXT1 1024² ≈ 0.67 MB (nén ~8×)', Math.abs(compressedEstimateMB({ w: 1024, h: 1024 }, 'dxt1') - 0.67) < 0.02, compressedEstimateMB({ w: 1024, h: 1024 }, 'dxt1') + ' MB');
      const w = supportsWorker();
      ck('Worker probe: trả kết quả thật (không crash)', typeof w.usable === 'boolean', w.note);
    } catch (e) {
      checks.push({ name: 'selfCheck crash', ok: false, value: e.message });
    }
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { DEFAULT_BUDGETS, newSampler, checkBudgets,
    planesFromVP, sphereVisible, cull, lodSelect,
    compressQuatTrack, compressScalarTrack,
    newPoseCache, newBoneUpdater,
    newFixedStepper, newSpatialHash, aabbOverlap,
    estimateTextureMB, compressedEstimateMB, supportsWorker,
    selfCheck };
})();

if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.PERF = PERF;
