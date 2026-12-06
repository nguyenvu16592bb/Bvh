"use strict";
/* 308_ui_aistudio_ui.js — giao diện tab "🤖 AI Studio (§23)" (Đội 7, vòng MASTER)
   IIFE, tạo tab + pane bằng JS, không sửa shell/CSS layout (mẫu 110_ui_export.js).
   Right panel (aside) gồm 9 section AI Studio + launcher 10 cửa sổ phụ + workspace
   presets + undo/redo UI + autosave + progress/error/warning states.
   QUY TẮC: panel/cửa sổ nào nối tới vòng chưa giao thì hiển thị trạng thái
   "đang phát triển ở vòng X" thay vì nút chết; cửa live mở overlay dialog (inline
   style, không đụng 00_shell.css) với nút nhảy tới tab thật khi tab đã nạp.
   Dark professional: chỉ dùng class/var CSS đã có của shell (.row/.btn/.note/.mono/
   .st/.pane, var(--panel)/var(--line)/var(--txt)). Realtime preview = xem trước
   ngay trong viewport khi đổi section/clip (không render giả). */
(() => {
  const A = window.BVHAPP; if (!A || !A.AISTUDIOUI) return;
  const U = A.AISTUDIOUI, S = A.S, $ = id => document.getElementById(id);
  if ($('p-aistudio')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const btn = document.createElement('button');
  btn.dataset.t = 'aistudio'; btn.textContent = '🤖 AI Studio';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  /* Tab nhảy tới của từng section/cửa sổ (tab nào chưa nạp thì nút báo rõ, không chết). */
  const GOTO = {
    assistant: ['ai'], text_to_motion: ['pose'], video_to_motion: ['videomocap', 'mocapx'],
    image_to_pose: [], auto_rig: ['accurig'], motion_repair: ['qarepair'],
    retarget: ['mocapx'], model_manager: [], generation_settings: ['pose'],
    prompt_editor: ['pose'], generation_queue: [], motion_comparison: [],
    video_mocap_studio: ['videomocap', 'mocapx'], rig_analysis: ['analyzer'],
    physics_analysis: ['physics'], frame_test_lab: [], python_test_report: ['qatest'],
    export_manager: ['exportpreset'], model_settings: [],
  };
  const sections = U.listSections();
  const wins = U.listWindows();
  const workspaces = U.listWorkspaces();
  const ms = U.modelStatus();
  const esc = A.esc;

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-aistudio';
  pane.innerHTML = `
  <h3>🤖 AI Studio (§23) — Right panel</h3>
  <div class="note">Panel AI Studio thống nhất: assistant, text-to-motion, video-to-motion, image-to-pose, auto rig, motion repair, retarget, model manager, generation settings. <b>HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI</b> — mọi "AI" trong studio là procedural/local, ghi rõ ở từng mục. Layout 4 vùng: Left (project/assets) · Center (viewport) · Right (panel này) · Bottom (timeline). <b>Không sửa CSS layout — vòng layout owns 00_shell.css.</b></div>
  <div id="asStatus" class="note"></div>
  <div id="asProgress" style="display:none"><div class="mono" id="asProgressLabel"></div>
    <div style="height:8px;background:var(--panel2);border:1px solid var(--line);border-radius:4px;overflow:hidden"><div id="asProgressBar" style="height:100%;width:0%;background:var(--acc)"></div></div></div>

  <h3>1 · AI Studio sections</h3>
  <div id="asSections">
  ${sections.map(s => `<div class="row" style="align-items:flex-start"><div style="flex:1"><b>${esc(s.label)}</b> <span class="st ${s.status === 'live' ? 'PASS' : 'WARN'}">${s.status === 'live' ? 'LIVE' : 'ĐANG PHÁT TRIỂN'}</span><br><span class="note" style="display:block;margin:2px 0">${esc(s.note)}</span><span class="mono">${esc(s.module)}</span></div>
    ${(GOTO[s.id] || []).length ? `<button class="btn sec" data-goto="${esc(s.id)}">Mở →</button>` : `<button class="btn sec" disabled title="Chưa có tab/module để mở">Chờ vòng khác</button>`}</div>`).join('')}
  </div>

  <h3>2 · Model Manager — trạng thái adapter thật (AIPROVIDER 113)</h3>
  <div class="note">Đã kết nối: <b>${ms.ok ? ms.connected + '/' + ms.total : '—'}</b> — ${esc(ms.note)}</div>
  <table>${(ms.adapters || []).map(a => `<tr><td><b>${esc(a.label)}</b></td><td><span class="st ${a.status === 'connected' ? 'PASS' : 'WARN'}">${esc(a.statusVi)}</span></td><td>${esc(a.id)}</td></tr>`).join('') || '<tr><td>AIPROVIDER chưa nạp trong phiên này.</td></tr>'}</table>

  <h3>3 · Cửa sổ phụ (10 cửa — live mở dialog, pending hiện trạng thái)</h3>
  <div id="asWins">
  ${wins.map(w => `<div class="row" style="align-items:flex-start"><div style="flex:1"><b>${esc(w.label)}</b> <span class="st ${w.live ? 'PASS' : 'WARN'}">${w.live ? 'LIVE' : w.status}</span><br><span class="note" style="display:block;margin:2px 0">${esc(w.note)}</span></div>
    ${w.live ? `<button class="btn sec" data-win="${esc(w.id)}">Mở cửa sổ</button>` : `<button class="btn sec" disabled title="${esc(w.note)}">Đang phát triển</button>`}</div>`).join('')}
  </div>

  <h3>4 · Workspace presets</h3>
  <div class="row"><label>Workspace</label><select id="asWs" style="flex:1">
    ${workspaces.map(w => `<option value="${esc(w.id)}">${esc(w.label)}${w.builtin ? '' : ' (tự lưu)'}</option>`).join('')}
  </select><button class="btn sec" id="asWsApply">Áp dụng</button></div>
  <div class="row"><input type="text" id="asWsName" placeholder="tên workspace mới (a-z 0-9 _ -)" style="flex:1"><button class="btn sec" id="asWsSave">💾 Lưu workspace hiện tại</button></div>
  <div id="asWsOut" class="note"></div>

  <h3>5 · Undo / Redo (thao tác UI) · Save / Autosave</h3>
  <div class="btns"><button class="btn sec" id="asUndo">↩ Undo UI</button>
    <button class="btn sec" id="asRedo">↪ Redo UI</button>
    <button class="btn sec" id="asSave">💾 Lưu trạng thái UI</button></div>
  <div id="asUndoOut" class="note"></div>
  <div id="asSaveOut" class="note"></div>
  <div class="row"><label><input type="checkbox" id="asRealtime" checked> Realtime preview (xem trước ngay trong viewport khi đổi section/clip)</label></div>

  <h3>6 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="asSelf">✓ Chạy tự kiểm (AISTUDIOUI.selfCheck)</button></div>
  <div class="mono" id="asSelfOut" style="white-space:pre-wrap"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ---- helpers ---- */
  const out = (id, h) => { $(id).innerHTML = h; };
  function setStatus(msg, kind) {
    out('asStatus', (kind === 'error' ? '<span class="st FAIL">LỖI</span> ' : kind === 'warn' ? '<span class="st WARN">CẢNH BÁO</span> ' : '') + esc(msg));
    if (kind === 'error') U.setError(msg); else if (kind === 'warn') U.setWarning(msg);
  }
  function setProgressUI(p) {
    const bar = $('asProgress'), lbl = $('asProgressLabel'), fill = $('asProgressBar');
    if (!p) { bar.style.display = 'none'; return; }
    bar.style.display = 'block';
    lbl.textContent = p.label + ' — ' + p.done + '/' + p.total + ' (' + p.pct + '%)';
    fill.style.width = p.pct + '%';
  }
  function refreshUndo() {
    const st = U.stateSnapshot();
    out('asUndoOut', 'Undo UI: ' + st.undoDepth + ' · Redo UI: ' + st.redoDepth +
      ' · Tab: ' + esc(st.activeTab) + ' · Cửa mở: ' + (Object.keys(st.openWindows).join(', ') || 'không có') +
      ' · Bottom: ' + esc(st.bottomPane));
  }
  function refreshSave() {
    const a = U.autosaveStatus();
    out('asSaveOut', 'Autosave: <b>' + esc(a.status) + '</b> — ' + esc(a.note));
  }
  function jumpTo(key) {
    const cands = GOTO[key] || [];
    for (const t of cands) {
      const b = document.querySelector('#tabs button[data-t="' + t + '"]');
      if (b) {
        b.click();
        if (U.listSections().some(s => s.id === key)) U.setActiveSection(key);
        return true;
      }
    }
    setStatus('Tab "' + (cands.join('" / "') || '—') + '" chưa có trong trang này — module chưa nạp (kiểm loader).', 'warn');
    return false;
  }
  /* Overlay dialog cho cửa sổ live — inline style, không đụng shell CSS. */
  function openDialog(id) {
    const w = U.listWindows().find(x => x.id === id);
    if (!w) return;
    const r = U.openWindow(id);
    if (!r.ok) { setStatus(r.error, 'warn'); return; }
    closeDialog(id);
    const d = document.createElement('div');
    d.id = 'asDlg-' + id;
    d.style.cssText = 'position:fixed;right:24px;top:72px;width:360px;max-width:92vw;max-height:72vh;overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:10px;z-index:60;box-shadow:0 8px 30px rgba(0,0,0,.5);padding:10px 12px 16px';
    d.innerHTML = `<div class="row"><h3 style="flex:1;margin:0">${esc(w.label)}</h3>
      <button class="btn sec" data-dock="${esc(id)}" title="Dock/undock (trạng thái UI)">⇱ Dock</button>
      <button class="btn sec" data-closedlg="${esc(id)}">✕</button></div>
      <div class="note">${esc(w.note)}</div>
      <div class="mono">Module: ${esc(w.module)}</div>
      <div class="btns"><button class="btn sec" data-goto="${esc(id)}">Mở tab thật →</button>
      <button class="btn sec" data-closedlg="${esc(id)}">Đóng</button></div>`;
    document.body.appendChild(d);
    // Kéo dialog bằng header (drag, không dùng toạ độ cố định của shell)
    const head = d.querySelector('h3');
    head.style.cursor = 'move';
    head.addEventListener('mousedown', ev => {
      const r0 = d.getBoundingClientRect();
      const dx = ev.clientX - r0.left, dy = ev.clientY - r0.top;
      const mv = e2 => { d.style.left = (e2.clientX - dx) + 'px'; d.style.top = (e2.clientY - dy) + 'px'; d.style.right = 'auto'; };
      const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    });
    refreshUndo();
  }
  function closeDialog(id) {
    const d = $('asDlg-' + id);
    if (d) d.remove();
    U.closeWindow(id);
    refreshUndo();
  }

  /* ---- events (delegation trong pane) ---- */
  pane.addEventListener('click', ev => {
    const g = ev.target.closest('[data-goto]');
    if (g) { jumpTo(g.dataset.goto); return; }
    const w = ev.target.closest('[data-win]');
    if (w) { openDialog(w.dataset.win); return; }
    const c = ev.target.closest('[data-closedlg]');
    if (c) { closeDialog(c.dataset.closedlg); return; }
    const dk = ev.target.closest('[data-dock]');
    if (dk) {
      const cur = U.stateSnapshot().openWindows[dk.dataset.dock];
      const r = U.setDocked(dk.dataset.dock, !(cur && cur.docked));
      setStatus(r.ok ? 'Dock: ' + (r.docked ? 'docked' : 'floating') : r.error, r.ok ? '' : 'warn');
      refreshUndo();
    }
  });
  $('asWsApply').onclick = () => {
    const r = U.applyWorkspace($('asWs').value);
    if (!r.ok) { setStatus(r.error, 'error'); return; }
    out('asWsOut', 'Đã áp workspace <b>' + esc(r.label) + '</b> — tab: ' + esc(r.activeTab) + ' · cửa mở: ' + (r.openWindows.join(', ') || 'không có') +
      (r.skipped.length ? '<br><span class="st WARN">Bỏ qua cửa đang phát triển: ' + esc(r.skipped.join(', ')) + '</span>' : ''));
    // Chuyển sang tab của workspace (tab id, không phải GOTO key)
    const tb = document.querySelector('#tabs button[data-t="' + r.activeTab + '"]');
    if (tb) tb.click();
    else setStatus('Tab workspace "' + r.activeTab + '" chưa có trong trang này — module chưa nạp.', 'warn');
    refreshUndo();
  };
  $('asWsSave').onclick = () => {
    const name = ($('asWsName').value || '').trim();
    const st = U.stateSnapshot();
    const r = U.saveWorkspace(name, { label: name, activeTab: st.activeTab,
      openWindows: Object.keys(st.openWindows), bottomPane: st.bottomPane });
    out('asWsOut', r.ok ? 'Đã lưu workspace <b>' + esc(r.id) + '</b> (' + esc(r.label) + ').' : 'Lưu lỗi: ' + esc(r.error));
    if (r.ok) {
      const o = document.createElement('option'); o.value = r.id; o.textContent = r.label + ' (tự lưu)';
      $('asWs').appendChild(o); $('asWs').value = r.id;
    }
  };
  $('asUndo').onclick = () => {
    const r = U.undoUi();
    setStatus(r.ok ? 'Undo UI: ' + r.label : r.error, r.ok ? '' : 'warn');
    refreshUndo();
  };
  $('asRedo').onclick = () => {
    const r = U.redoUi();
    setStatus(r.ok ? 'Redo UI: ' + r.label : r.error, r.ok ? '' : 'warn');
    refreshUndo();
  };
  $('asSave').onclick = () => {
    const r = U.saveState();
    out('asSaveOut', r.ok ? 'Đã lưu trạng thái UI (' + esc(r.via) + ') — tab/cửa sổ/workspace sẽ khôi phục khi mở lại trang.' : 'Lưu lỗi: ' + esc(r.error));
    refreshSave();
  };
  $('asRealtime').onchange = () => {
    const st = U.stateSnapshot();
    st.realtimePreview = $('asRealtime').checked;
    U.saveState();
    setStatus('Realtime preview: ' + ($('asRealtime').checked ? 'BẬT — đổi section/clip xem trước ngay trong viewport.' : 'TẮT — chỉ cập nhật khi bấm chạy.'));
  };
  $('asSelf').onclick = () => {
    setProgressUI(U.setProgress({ label: 'AISTUDIOUI.selfCheck', done: 0, total: 8 }));
    setTimeout(() => {
      try {
        const r = U.selfCheck();
        setProgressUI(U.setProgress({ label: 'AISTUDIOUI.selfCheck', done: 8, total: 8 }));
        $('asSelfOut').textContent = r.pass + ' PASS / ' + r.fail + ' FAIL\n' +
          r.checks.map(c => '[' + c.st + '] ' + c.name + ' — ' + c.value).join('\n');
        setTimeout(() => setProgressUI(U.setProgress(null)), 1200);
      } catch (e) {
        setProgressUI(U.setProgress(null));
        $('asSelfOut').textContent = 'Tự kiểm lỗi: ' + e.message;
      }
      refreshUndo();
    }, 30);
  };
  // Khôi phục state UI đã lưu (chỉ cửa live; cửa pending bị bỏ qua kèm ghi chú)
  const ld = U.loadState();
  if (ld.ok && ld.skippedPending && ld.skippedPending.length)
    setStatus('Khôi phục state: bỏ qua cửa đang phát triển ' + ld.skippedPending.join(', ') + '.', 'warn');
  refreshUndo();
  refreshSave();
  setStatus('AI Studio sẵn sàng — Right panel: 9 section · 10 cửa sổ phụ (5 live / 5 đang phát triển) · 5 workspace.');
})();
