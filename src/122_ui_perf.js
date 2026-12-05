"use strict";
/* 122_ui_perf.js — panel Hiệu năng (Part 17) · Đội 12, CaRông.
   Tạo tab + pane bằng JS, không sửa shell (mẫu 102_ui_viewport.js).
   SỐ LIỆU THẬT, KHÔNG BỊA:
   · FPS / frame ms / p95 — đo thật bằng PERF.newSampler + requestAnimationFrame
     khi panel đang mở (chỉ đo khi đang đo, dừng khi tắt).
   · Draw calls / triangles — đọc renderer.info NẾU có THREE.WebGLRenderer thật
     (window.__THREE_RENDERER__ hoặc A.VIEW.renderer); không có thì hiển thị
     "— (chưa có renderer đo được)", KHÔNG tự chế số.
   · Bộ nhớ JS — performance.memory nếu trình duyệt expose, không thì "—".
   · VRAM — ước tính từ texture của scene NẾU đếm được (A.S.target meshes),
     ghi rõ là ước tính; không có scene thì "—".
   · Worker — PERF.supportsWorker() probe thật.
   · Xương / khớp — đếm từ scene đang mở (SK.roles) nếu có, không thì "—".
   Nút: Bật/Tắt đo · Đặt lại · Xuất JSON (tải file). Mobile: nút min-height 40px. */
(() => {
  const A = window.BVHAPP; if (!A || !A.PERF) return;
  const P = A.PERF;
  const $ = id => document.getElementById(id);
  if ($('p-perf')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const css = document.createElement('style'); css.textContent = `
#p-perf .row{flex-wrap:wrap}
#p-perf .perfbtn{min-height:40px}
#p-perf .perfgrid{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font:12px var(--mono)}
#p-perf .perfgrid b{text-align:right}
#p-perf .bad{color:#ff7a7a;font-weight:700}`;
  document.head.appendChild(css);

  const btn = document.createElement('button');
  btn.dataset.t = 'perf'; btn.textContent = 'Hiệu năng';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-perf';
  pane.innerHTML = `
  <h3>Hiệu năng — Part 17 (Đội 12)</h3>
  <div class="note">Số liệu thật từ renderer/trình duyệt — ô nào chưa đo được hiển thị "—", không bịa số. GPU skinning đã có sẵn ở 08_render.js (ma trận xương qua texture RGBA32F, WebGL2). Nén texture thật (KTX2/Basis) chưa có trong repo.</div>
  <div class="row"><button class="btn sec perfbtn" id="perfToggle">▶ Bắt đầu đo FPS</button><button class="btn sec perfbtn" id="perfReset">Đặt lại</button><button class="btn sec perfbtn" id="perfExport">Xuất JSON</button></div>
  <div class="perfgrid" id="perfGrid"></div>
  <div class="note" id="perfBudget">Ngân sách: FPS ≥ 30 · frame ≤ 33.4 ms · tris ≤ 200.000 · draw calls ≤ 100 · VRAM ước tính ≤ 256 MB.</div>
  <div class="note" id="perfWorker"></div>
  <div class="note" id="perfNote">Chưa đo. Bấm "Bắt đầu đo FPS" rồi xem viewport vài giây.</div>`;
  tabs.parentNode.appendChild(pane);

  const sampler = P.newSampler(30);
  let rafId = null, lastT = 0, measuring = false, frames = 0;

  function readRendererInfo() {
    // Nguồn thật duy nhất: THREE.WebGLRenderer.info (nếu app có renderer THREE).
    const r = (typeof window !== 'undefined' && window.__THREE_RENDERER__) || (A.VIEW && A.VIEW.renderer) || null;
    if (r && r.info && r.info.render) {
      return { drawCalls: r.info.render.calls, tris: r.info.render.triangles, geometries: r.info.memory ? r.info.memory.geometries : null, textures: r.info.memory ? r.info.memory.textures : null };
    }
    return null; // viewport custom 08_render.js không expose bộ đếm → ghi "—"
  }
  function readMemory() {
    if (typeof performance !== 'undefined' && performance.memory) {
      return { jsHeapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), jsHeapLimitMB: +(performance.memory.jsHeapSizeLimit / 1048576).toFixed(0) };
    }
    return null;
  }
  function readSceneStats() {
    try {
      const sc = A.S && A.S.target;
      if (!sc) return null;
      let tris = 0, verts = 0, texMB = 0;
      for (const m of sc.meshes || []) {
        verts += (m.pos ? m.pos.length / 3 : 0);
        tris += (m.idx ? m.idx.length / 3 : (m.pos ? m.pos.length / 9 : 0));
        if (m.image && m.image.bytes) texMB += m.image.bytes.length / 1048576;
      }
      return { joints: sc.joints.length, meshes: (sc.meshes || []).length, verts, tris: Math.round(tris), texMB: +texMB.toFixed(1) };
    } catch (e) { return null; }
  }
  function render() {
    const g = $('perfGrid'); if (!g) return;
    const info = readRendererInfo();
    const mem = readMemory();
    const sc = readSceneStats();
    const fps = sampler.n ? sampler.fps() : null;
    const chk = P.checkBudgets({
      fps: fps == null ? null : fps,
      frameMs: sampler.n ? sampler.avgMs() : null,
      tris: info ? info.tris : (sc ? sc.tris : null),
      drawCalls: info ? info.drawCalls : null,
      vramMB: sc ? sc.texMB : null,
      bones: sc ? sc.joints : null,
    }, {});
    const row = (k, v, bad) => '<span>' + k + '</span><b class="' + (bad ? 'bad' : '') + '">' + v + '</b>';
    const viol = {};
    chk.violations.forEach(v => { viol[v.key] = true; });
    g.innerHTML =
      row('FPS (đo thật)', fps == null ? '—' : fps.toFixed(1), viol.fps) +
      row('Frame trung bình', sampler.n ? sampler.avgMs().toFixed(1) + ' ms' : '—', viol.frameMs) +
      row('Frame p95', sampler.n ? sampler.p95Ms().toFixed(1) + ' ms' : '—') +
      row('Frame tệ nhất', sampler.n ? sampler.worstMs().toFixed(1) + ' ms' : '—') +
      row('Mẫu đã đo', sampler.n + ' frame') +
      row('Draw calls (THREE info)', info ? info.drawCalls : '— (chưa có renderer đo được)', viol.drawCalls) +
      row('Triangles (THREE info)', info ? info.tris : (sc ? sc.tris + ' (đếm từ mesh)' : '—'), viol.tris) +
      row('Geometries / Textures (THREE)', info ? (info.geometries + ' / ' + info.textures) : '—') +
      row('JS heap (performance.memory)', mem ? mem.jsHeapMB + ' / ' + mem.jsHeapLimitMB + ' MB' : '— (trình duyệt không expose)') +
      row('Xương (scene đang mở)', sc ? sc.joints : '—', viol.bones) +
      row('Mesh / đỉnh (scene)', sc ? sc.meshes + ' / ' + sc.verts : '—') +
      row('Texture (ước tính VRAM)', sc ? sc.texMB + ' MB (ảnh gốc, chưa nén)' : '—', viol.vramMB);
    $('perfBudget').textContent = chk.ok
      ? 'Ngân sách: ĐẠT — không có vi phạm (FPS ≥ 30 · frame ≤ 33.4 ms · tris ≤ 200.000 · draw calls ≤ 100 · VRAM ≤ 256 MB).'
      : 'Ngân sách: VI PHẠM — ' + chk.violations.map(v => v.key + ' ' + v.got + ' (giới hạn ' + v.limit + ')').join(' · ');
    const w = P.supportsWorker();
    $('perfWorker').textContent = 'Background processing: ' + w.note + '.';
    $('perfNote').textContent = measuring
      ? 'Đang đo… ' + frames + ' frame đã qua. Số FPS chỉ có ý nghĩa khi viewport đang hiển thị nhân vật.'
      : (sampler.n ? 'Đã dừng đo. ' + sampler.n + ' mẫu — bấm lại để đo tiếp.' : 'Chưa đo. Bấm "Bắt đầu đo FPS" rồi xem viewport vài giây.');
  }
  function tick(t) {
    if (!measuring) return;
    if (lastT) sampler.push(t - lastT);
    lastT = t; frames++;
    if (frames % 15 === 0) render();
    rafId = requestAnimationFrame(tick);
  }
  $('perfToggle').onclick = () => {
    measuring = !measuring;
    $('perfToggle').textContent = measuring ? '■ Dừng đo FPS' : '▶ Bắt đầu đo FPS';
    if (measuring) { lastT = 0; rafId = requestAnimationFrame(tick); }
    else if (rafId) cancelAnimationFrame(rafId);
    render();
  };
  $('perfReset').onclick = () => {
    sampler.buf.length = 0; frames = 0; render();
  };
  $('perfExport').onclick = () => {
    const data = {
      at: new Date().toISOString(), measuring,
      fps: sampler.n ? +sampler.fps().toFixed(2) : null,
      avgMs: sampler.n ? +sampler.avgMs().toFixed(2) : null,
      p95Ms: sampler.n ? +sampler.p95Ms().toFixed(2) : null,
      worstMs: sampler.n ? +sampler.worstMs().toFixed(2) : null,
      samples: sampler.n,
      rendererInfo: readRendererInfo(),
      memory: readMemory(),
      scene: readSceneStats(),
      budgets: P.DEFAULT_BUDGETS,
      worker: P.supportsWorker(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'carong-perf.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  render();
  return { ok: true, panel: 'p-perf', tab: 'Hiệu năng', api: 'window.BVHAPP.PERF', note: 'số liệu thật từ renderer/trình duyệt; ô chưa đo được hiển thị —' };
})();
