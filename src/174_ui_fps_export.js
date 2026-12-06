"use strict";
/* ===================================================================================
   174_ui_fps_export.js — UI panel FPS + Export Hardening (Đội 173/174, vòng Video Mocap)
   Module BVHAPP.FPSUI — giao diện, KHÔNG sửa UI export hiện có (109/110).
   Hiển thị trong panel export: fps nguồn vs fps xuất + kết quả kiểm T17 (173) +
   gate định dạng (DAE/USD CHƯA CÓ, nút tắt kèm lý do).
   Quy tắc nối (đội tích hợp làm sau — KHÔNG sửa CaRong.html tay):
     · Nạp sau 173 trong loader (xem FPS-EXPORT-REPORT.md § loader).
     · Từ 110_ui_export.js, sau khi chạy EXPORTX.validateExport / trước khi xuất,
       gọi FPSUI.renderFor(sc, anims, opts) rồi FPSUI.mount('fpsExportPanel', ...)
       hoặc FPSUI.autoMount(...) để chèn panel vào cuối pane #p-exportx (chỉ append,
       không đụng nút/tab hiện có).
   Trong Node (không có document): chỉ dùng được panelHTML/formatBadge/renderFor
   (phần thuần); mount/autoMount trả false, không ném lỗi.
   =================================================================================== */
const FPSUI = (() => {
  const VERSION = '174-fpsui-1';
  const hasFPSX = () => { try { return typeof FPSX !== 'undefined' ? FPSX : undefined; } catch (e) { return undefined; } };
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtFps = f => (f == null || !isFinite(f)) ? '—' : (+f.toFixed(3)).toString();
  const stClass = st => st === 'PASS' ? 'fps-ok' : st === 'FAIL' ? 'fps-bad' : st === 'WARN' ? 'fps-warn' : 'fps-info';

  /* Nút định dạng theo gate: khả dụng → nút bật; CHƯA CÓ → nút tắt + lý do (không giả vờ). */
  function formatBadge(id) {
    const X = hasFPSX();
    const g = X && X.gateFor ? X.gateFor(id) : null;
    const label = g ? g.label : String(id).toUpperCase();
    const ext = g ? g.ext : '';
    if (!g) return '<button class="btn sec" disabled title="Không rõ trạng thái định dạng ' + esc(String(id)) + '">⬇ ' + esc(label) + ' — ?</button>';
    if (g.available) return '<button class="btn" data-ex="' + esc(g.id) + '">⬇ ' + esc(label) + '</button>';
    return '<button class="btn sec" disabled title="' + esc(g.reason) + '">⬇ ' + esc(label) + ' — ' + esc(g.status) + '</button>';
  }
  function gateHTML(gate) {
    const X = hasFPSX();
    const rows = gate || (X && X.formatGate ? X.formatGate() : []);
    return '<table class="fps-table"><tr><th>Định dạng</th><th>Trạng thái</th><th>Ghi chú</th></tr>' +
      rows.map(g => '<tr><td>' + esc(g.label) + ' <span class="mono">' + esc(g.ext) + '</span></td>' +
        '<td class="' + (g.available ? 'fps-ok' : 'fps-bad') + '"><b>' + esc(g.status) + '</b></td>' +
        '<td>' + esc(g.reason) + (g.verified ? ' <i>Kiểm: ' + esc(g.verified) + '.</i>' : '') + '</td></tr>').join('') + '</table>';
  }

  /* panelHTML(t17, opts) — thuần, không cần DOM. t17 = FPSX.checkFpsExport(...).
     opts: {sourceFps, exportFps, sourcePath, format, meta (attachFpsMetadata), gate} */
  function panelHTML(t17, opts = {}) {
    const X = hasFPSX();
    const srcFps = opts.sourceFps != null ? fmtFps(opts.sourceFps) : '—';
    const expFps = opts.exportFps != null ? fmtFps(opts.exportFps) : (t17 && t17.checks ? '—' : '—');
    const clips = (opts.meta && opts.meta.clips) || [];
    const fmt = (opts.format || 'fbx').toUpperCase();
    const verdict = t17 ? t17.verdict : 'Chưa chạy kiểm T17.';
    const vClass = t17 ? (t17.fail ? 'fps-bad' : t17.warn ? 'fps-warn' : 'fps-ok') : '';
    const rows = (t17 ? t17.checks : []).map(c =>
      '<tr><td class="mono">' + esc(c.id) + '</td><td>' + esc(c.name) + '</td>' +
      '<td class="' + stClass(c.st) + '"><b>' + esc(c.st) + '</b></td>' +
      '<td>' + esc(c.value) + (c.detail ? '<br><i>' + esc(c.detail) + '</i>' : '') + '</td></tr>').join('');
    const clipRows = clips.map(c =>
      '<tr><td>' + esc(c.name) + '</td><td>' + c.n + 'f</td><td>' + fmtFps(c.fps) + ' fps</td>' +
      '<td>' + (c.durationSec != null ? c.durationSec + ' s' : '—') + '</td>' +
      '<td>' + (c.timeMode != null ? 'TimeMode ' + c.timeMode + ' (' + esc(c.timeModeLabel || '') + ')' : c.frameTime != null ? 'Frame Time ' + c.frameTime : '—') + '</td></tr>').join('');
    return '<div id="fpsExportPanel" class="fps-panel">' +
      '<h3>🎞️ FPS xuất (T17 — Đội 173/174)</h3>' +
      '<div class="row"><span>FPS nguồn: <b>' + esc(srcFps) + '</b>' + (opts.sourcePath ? ' <span class="mono">' + esc(opts.sourcePath) + '</span>' : '') + '</span>' +
      '<span> → FPS xuất (' + esc(fmt) + '): <b>' + esc(expFps) + '</b></span></div>' +
      (clips.length ? '<table class="fps-table"><tr><th>Clip</th><th>Frame</th><th>FPS</th><th>Thời lượng</th><th>Ghi vào file</th></tr>' + clipRows + '</table>' : '') +
      ((opts.meta && opts.meta.fpsNote) ? '<div class="note">' + esc(opts.meta.fpsNote) + '</div>' : '') +
      '<div class="row"><span class="' + vClass + '"><b>' + esc(verdict) + '</b></span>' +
      (t17 ? '<span>' + t17.pass + ' PASS / ' + t17.warn + ' WARN / ' + t17.fail + ' FAIL</span>' : '') + '</div>' +
      (rows ? '<table class="fps-table"><tr><th>ID</th><th>Kiểm</th><th>Kết quả</th><th>Chi tiết</th></tr>' + rows + '</table>' : '<div class="note">Chưa chạy kiểm T17 — bấm “Kiểm validation” ở panel Xuất rồi nối FPSUI.renderFor (xem FPS-EXPORT-REPORT.md).</div>') +
      '<h3>Định dạng xuất — chỉ hiện khi implement + verify thật</h3>' +
      gateHTML(opts.gate) +
      '<div class="btns">' + formatBadge('fbx') + ' ' + formatBadge('glb') + ' ' + formatBadge('bvh') + ' ' + formatBadge('usd') + ' ' + formatBadge('dae') + '</div>' +
      '<div class="note">USD/DAE: CHƯA CÓ writer — nút tắt kèm lý do, không giả vờ xuất được. GLB không lưu fps (chỉ thời gian key bằng giây) — fps xem ở bảng trên, lấy từ metadata kèm theo file.</div>' +
      '</div>';
  }

  /* renderFor(sc, anims, opts) — chạy T17 + metadata rồi trả {t17, meta, html}.
     Đội tích hợp gọi từ 110 (sau validateExport, trước khi xuất thật). */
  function renderFor(sc, anims, opts = {}) {
    const X = hasFPSX();
    if (!X) throw new Error('FPSUI cần FPSX (173_fps_export.js) — chưa nạp');
    const t17 = X.checkFpsExport(sc, anims, opts);
    const meta = X.attachFpsMetadata(sc, anims, opts.format || 'fbx', opts);
    const expFps = opts.exportFps != null ? opts.exportFps : (anims && anims[0] ? anims[0].fps : null);
    const html = panelHTML(t17, { ...opts, exportFps: expFps, meta, gate: X.formatGate() });
    return { t17, meta, html };
  }

  /* mount(elOrId, t17, opts) — chèn panel HTML vào phần tử có sẵn. Không DOM → false. */
  function mount(elOrId, t17, opts = {}) {
    try {
      if (typeof document === 'undefined') return false;
      const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
      if (!el) return false;
      el.innerHTML = panelHTML(t17, opts);
      return true;
    } catch (e) { return false; }
  }
  /* autoMount(t17, opts) — chèn panel vào cuối pane Xuất (#p-exportx) nếu có;
     chỉ append 1 div #fpsExportPanel, không đụng nút/tab hiện có. */
  function autoMount(t17, opts = {}) {
    try {
      if (typeof document === 'undefined') return false;
      const pane = document.getElementById('p-exportx');
      if (!pane) return false;
      let box = document.getElementById('fpsExportPanel');
      if (!box) { box = document.createElement('div'); box.id = 'fpsExportPanel'; pane.appendChild(box); }
      box.innerHTML = panelHTML(t17, opts);
      return true;
    } catch (e) { return false; }
  }

  return { VERSION, panelHTML, formatBadge, gateHTML, renderFor, mount, autoMount };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.FPSUI = FPSUI;
