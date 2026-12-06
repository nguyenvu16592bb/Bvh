"use strict";
/* ===================================================================================
   38_mobile.js — Đội H2: bật/tắt mọi cửa sổ/panel trên điện thoại (module MOBILE).
   - Quét DOM lúc chạy (không hardcode danh sách tab) → tự nhận cả tab/pane mà các đội
     khác thêm bằng JS sau này (Xuất BVH, Viewport 2, Kiểm tra Rig, Bộ test Rig, Nhập file…).
   - Mỗi panel có nút thu gọn/mở riêng; nút "Ẩn hết" nhớ đúng trạng thái từng panel.
   - Nhớ trạng thái qua localStorage (key bvh-mobile-panels-v1).
   - CHỈ thay đổi hành vi trên màn hẹp (matchMedia max-width 900px — cùng ngưỡng với
     media query sẵn có trong 00_shell.html). Trên màn rộng: mọi CSS thu gọn đều tắt,
     panel mở mặc định như cũ; nút thu gọn/quick bar/float đều display:none.
   - Không sửa file khác, không đụng handler có sẵn: nút thu gọn KHÔNG đặt trong #tabs
     (delegation ở 12_ui.js dùng closest('button') sẽ tắt hết pane nếu bấm nút lạ),
     nút trong #modes không có data-m (handler 13_ui_rig.js / 33_ui_rigview.js bỏ qua),
     nút trong #camv không có data-v (handler 13_ui_rig.js bỏ qua).
   =================================================================================== */
(() => {
  const $ = id => document.getElementById(id);
  const LS_KEY = 'bvh-mobile-panels-v1';
  const NARROW_PX = 900; // cùng ngưỡng media query (max-width:900px) trong 00_shell.html
  const mq = () => window.matchMedia('(max-width: ' + NARROW_PX + 'px)');
  const isNarrow = () => mq().matches;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- trạng thái bền (localStorage) ---------- */
  const blankState = () => ({ v: 1, collapsed: {}, asideHidden: false, hideAll: false });
  let state = blankState();
  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY); if (!raw) return;
      const o = JSON.parse(raw);
      if (!o || o.v !== 1 || typeof o.collapsed !== 'object') return;
      state = { v: 1, collapsed: o.collapsed || {}, asideHidden: !!o.asideHidden, hideAll: !!o.hideAll };
    } catch (e) { /* localStorage hỏng / bị chặn → dùng mặc định, không phá trang */ }
  }
  // ghi ngay (không debounce): JSON nhỏ, setItem <1ms; debounce từng làm timer
  // bị trễ qua lần tải lại khi main thread bận render WebGL (kiểm thử file://).
  function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {} }

  /* ---------- đăng ký panel ---------- */
  // kind: 'pane' (tab trong aside) | 'overlay' (lớp phủ viewport / timeline) | 'log' | 'aside'
  const OVERLAYS = [
    { id: 'tb', sel: '.tb', label: 'Lớp phủ xem' },
    { id: 'modes', sel: '#modes', label: 'Chế độ xem' },
    { id: 'camv', sel: '#camv', label: 'Góc nhìn' },
    { id: 'legend', sel: '#legend', label: 'Chú thích' },
    { id: 'vidbox', sel: '.vidbox', label: 'Video' },
    { id: 'timeline', sel: '.timeline', label: 'Timeline' },
  ];
  const panels = new Map(); // id -> {id, kind, label, el}
  function reg(id, kind, label, el) { if (el && !panels.has(id)) panels.set(id, { id, kind, label, el }); }

  function paneLabel(t) { const b = document.querySelector('#tabs button[data-t="' + t + '"]'); return b ? b.textContent.trim() : t; }
  function scan() {
    // tab/pane: quét DOM thật — tab thêm bằng JS sau này cũng được nhận
    document.querySelectorAll('aside .pane').forEach(p => {
      const t = (p.id || '').replace(/^p-/, ''); if (!t) return;
      reg('p-' + t, 'pane', paneLabel(t), p); ensurePaneHead(p, paneLabel(t));
    });
    for (const o of OVERLAYS) reg(o.id, 'overlay', o.label, document.querySelector(o.sel));
    const aside = document.querySelector('aside'); if (aside) reg('aside', 'aside', 'Menu phải', aside);
    ensureLogWrap(); ensureOverlayBtns(); ensureVidChip();
    applyState(); syncQuickBar();
  }

  /* ---------- nút thu gọn trên từng panel ---------- */
  function colBtn(label, title) { const b = document.createElement('button'); b.type = 'button'; b.className = 'm-colbtn';
    b.dataset.mpanel = '1'; b.title = title || ('Thu gọn / mở: ' + label); b.setAttribute('aria-label', b.title);
    b.textContent = '▾'; b.addEventListener('click', e => { e.stopPropagation(); toggle(b.dataset.pid); }); return b; }
  function ensurePaneHead(pane, label) {
    if (pane.firstElementChild && pane.firstElementChild.classList.contains('m-panehead')) { const b = pane.querySelector('.m-colbtn'); if (b) b.dataset.pid = pane.id; return; }
    const head = document.createElement('div'); head.className = 'm-panehead';
    const sp = document.createElement('span'); sp.className = 'm-panetitle'; sp.textContent = label;
    const b = colBtn(label, 'Thu gọn / mở tab ' + label); b.dataset.pid = pane.id;
    head.appendChild(sp); head.appendChild(b); pane.insertBefore(head, pane.firstChild);
  }
  function ensureOverlayBtns() {
    for (const o of OVERLAYS) {
      const p = panels.get(o.id); if (!p || o.id === 'vidbox') continue; // vidbox: nút khôi phục nằm ngoài (xem ensureVidChip)
      const el = p.el;
      if (el.querySelector(':scope > .m-colbtn')) continue;
      if (o.id === 'legend') { // chữ trong legend là text node → bọc vào span để CSS ẩn được
        if (!el.querySelector(':scope > span.m-legtxt')) { const s = document.createElement('span'); s.className = 'm-legtxt';
          while (el.firstChild) s.appendChild(el.firstChild); el.appendChild(s); } }
      const b = colBtn(o.label); b.dataset.pid = o.id; el.appendChild(b);
    }
  }
  function ensureVidChip() { // nút "▸ Video" nổi trong #views, chỉ hiện khi vidbox đang ẩn
    const views = $('views'); if (!views || $('m-vidchip')) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'm-vidchip'; b.className = 'm-colbtn';
    b.textContent = '▸ Video'; b.title = 'Hiện lại khung video';
    b.addEventListener('click', () => collapse('vidbox', false)); views.appendChild(b);
  }
  function ensureLogWrap() { // #log bị log() ghi đè textContent nên không gắn nút con được → bọc ngoài
    const log = $('log'); if (!log || log.parentElement.classList.contains('m-logwrap')) return;
    const w = document.createElement('div'); w.className = 'm-logwrap'; w.id = 'm-logwrap';
    log.parentNode.insertBefore(w, log); w.appendChild(log);
    const head = document.createElement('div'); head.className = 'm-panehead';
    const sp = document.createElement('span'); sp.className = 'm-panetitle'; sp.textContent = 'Nhật ký';
    const b = colBtn('Nhật ký'); b.dataset.pid = 'log'; head.appendChild(sp); head.appendChild(b);
    w.insertBefore(head, log); reg('log', 'log', 'Nhật ký', w);
  }

  /* ---------- áp trạng thái ---------- */
  function isCollapsed(id) { return !!state.collapsed[id]; }
  function applyState() {
    for (const [id, p] of panels) {
      const c = isCollapsed(id);
      p.el.classList.toggle('m-collapsed', c);
      const b = p.el.querySelector(':scope > .m-colbtn, :scope > .m-panehead .m-colbtn');
      if (b) b.textContent = c ? '▸' : '▾';
      const t = p.el.querySelector(':scope > .m-panehead .m-panetitle');
      if (t && c) t.textContent = p.label + ' (đã thu gọn)'; else if (t) t.textContent = p.label;
    }
    const views = $('views'); if (views) views.classList.toggle('m-novideo', isCollapsed('vidbox'));
    const chip = $('m-vidchip'); if (chip) chip.style.display = isCollapsed('vidbox') ? '' : 'none';
    document.body.classList.toggle('m-aside-hidden', !!state.asideHidden);
    document.body.classList.toggle('m-hideall', !!state.hideAll);
    document.body.classList.toggle('m-narrow', isNarrow());
  }
  function collapse(id, on) {
    const p = panels.get(id); if (!p) return false;
    if (id === 'aside') { state.asideHidden = on == null ? !state.asideHidden : !!on; }
    else state.collapsed[id] = on == null ? !isCollapsed(id) : !!on;
    applyState(); save(); syncQuickBar(); return true;
  }
  function toggle(id) { return collapse(id); }
  function isHidden(id) { // trạng thái hiệu dụng (kể cả khi đang Ẩn hết)
    if (state.hideAll) return true;
    if (id === 'aside') return !!state.asideHidden;
    return isCollapsed(id);
  }

  /* ---------- Ẩn hết / khôi phục ---------- */
  // state.collapsed + state.asideHidden KHÔNG bị đổi trong lúc Ẩn hết → chính là ảnh chụp
  // trạng thái trước đó; khôi phục chỉ cần tắt cờ hideAll.
  function hideAll() { if (state.hideAll) return false; state.hideAll = true; applyState(); save(); syncQuickBar(); return true; }
  function restoreAll() { if (!state.hideAll) return false; state.hideAll = false; applyState(); save(); syncQuickBar(); return true; }
  function toggleHideAll() { return state.hideAll ? restoreAll() : hideAll(); }
  function isHideAll() { return !!state.hideAll; }

  /* ---------- mở tab (dùng cho quick bar) ---------- */
  function showTab(t) {
    const btn = document.querySelector('#tabs button[data-t="' + t + '"]'); if (!btn) return false;
    if (state.hideAll) restoreAll();
    if (state.asideHidden) { state.asideHidden = false; }
    if (isCollapsed('p-' + t)) state.collapsed['p-' + t] = false;
    applyState(); save(); btn.click(); syncQuickBar(); return true;
  }
  function toggleTab(t) { // quick bar: bấm tab đang mở → ẩn menu; bấm tab khác → chuyển tab
    const btn = document.querySelector('#tabs button[data-t="' + t + '"]'); if (!btn) return false;
    const active = btn.classList.contains('on');
    if (!state.asideHidden && !state.hideAll && active) { state.asideHidden = true; applyState(); save(); syncQuickBar(); return true; }
    return showTab(t);
  }
  function activeTab() { const b = document.querySelector('#tabs button.on'); return b ? b.dataset.t : null; }

  /* ---------- đồng bộ quick bar (39_ui_mobile.js tạo, nếu có) ---------- */
  function syncQuickBar() {
    const qb = $('m-quickbar'); if (!qb) return;
    const act = activeTab();
    qb.querySelectorAll('[data-qtab]').forEach(b => {
      const on = b.dataset.qtab === act && !state.asideHidden && !state.hideAll;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const fs = qb.querySelector('[data-qfs]'); if (fs) { fs.classList.toggle('on', !!state.hideAll); fs.setAttribute('aria-pressed', state.hideAll ? 'true' : 'false'); }
    const fl = $('m-float'); if (fl) { fl.textContent = state.hideAll ? '↩' : '⛶'; fl.title = state.hideAll ? 'Khôi phục panel (Ẩn hết đang bật)' : 'Ẩn hết panel — xem viewport toàn màn hình'; fl.style.display = state.hideAll ? '' : 'none'; }
    const play = qb.querySelector('[data-qplay]'); if (play) { const bp = $('bPlay'); if (bp) play.textContent = (bp.textContent || '').indexOf('❚') >= 0 ? '❚❚' : '▶'; }
  }

  /* ---------- tự kiểm (cho đội kiểm thử) ---------- */
  function elVisible(el) { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; }
  function covered(el) { // nút có bị panel nào che không? chấm điểm giữa nút xem phần tử trên cùng là gì
    if (!el || !elVisible(el)) return null;
    const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
    // Team 4b (Y): tâm nút nằm ngoài viewport → elementFromPoint(x, y) luôn trả
    // null, đó không phải bằng chứng nút bị che — coi là không bị che.
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
    const hit = document.elementFromPoint(x, y);
    if (!hit) return 'không chấm được điểm';
    if (hit === el || el.contains(hit)) return null;
    return (hit.id ? '#' + hit.id : hit.className ? '.' + String(hit.className).split(' ')[0] : hit.tagName);
  }
  function selfCheck(opts) {
    // Team 4b (Y): quét lại DOM lúc kiểm để c.panels là số panel hiện tại
    // (56 pane + overlay = 64) thay vì snapshot 26 panel lúc nạp.
    scan();
    opts = opts || {};
    const out = { narrow: isNarrow(), vw: innerWidth, vh: innerHeight, thresholdPx: NARROW_PX, lsKey: LS_KEY,
      panels: panels.size, collapsed: Object.keys(state.collapsed).filter(k => state.collapsed[k]).length,
      asideHidden: !!state.asideHidden, hideAll: !!state.hideAll, activeTab: activeTab(), checks: {}, pass: true };
    const C = out.checks;
    const qb = $('m-quickbar');
    C.quickBarPresent = !!qb;
    C.quickBarVisible = !!qb && elVisible(qb);
    if (qb) { const btns = [...qb.querySelectorAll('button')];
      C.quickBarButtons = btns.length;
      C.quickBarMinTouchPx = btns.length ? Math.min(...btns.map(b => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); })) : 0;
      C.quickBarTouchOk = C.quickBarMinTouchPx >= 44 || !isNarrow(); }
    const fl = $('m-float');
    C.floatPresent = !!fl; C.floatVisibleWhenHideAll = !state.hideAll || (!!fl && elVisible(fl));
    // trạng thái lưu có đọc/ghi được không
    try { localStorage.setItem(LS_KEY + ':probe', '1'); C.storageOk = localStorage.getItem(LS_KEY + ':probe') === '1'; localStorage.removeItem(LS_KEY + ':probe'); }
    catch (e) { C.storageOk = false; }
    // nút quan trọng có bị che không (chỉ có ý nghĩa trên màn hẹp, khi panel đang mở)
    C.covered = {};
    for (const [name, el] of [['bPlay', $('bPlay')], ['bHideAllFloat', fl], ['quickBar', qb]])
      if (el && elVisible(el)) { const c = covered(el); if (c) C.covered[name] = c; }
    C.importantCovered = Object.keys(C.covered).length === 0;
    // đo viewport khi Ẩn hết (chỉ khi opts.probe — có đổi trạng thái rồi khôi phục lại)
    if (opts.probe && isNarrow()) {
      const views = $('views');
      const before = views ? views.getBoundingClientRect() : null;
      const wasHide = state.hideAll; if (!wasHide) hideAll();
      const during = views ? views.getBoundingClientRect() : null;
      if (!wasHide) restoreAll();
      out.hideAllProbe = { before: before ? [Math.round(before.width), Math.round(before.height)] : null,
        duringHideAll: during ? [Math.round(during.width), Math.round(during.height)] : null,
        grew: !!(before && during && during.height > before.height + 20) };
      C.hideAllGrowsViewport = out.hideAllProbe.grew;
    }
    out.pass = !!C.storageOk && C.importantCovered && (!isNarrow() || (C.quickBarVisible && C.quickBarTouchOk !== false));
    return out;
  }
  function selfCheckRows() { // hàng theo đúng định dạng TESTS (group/name/status/value/detail) để đội test gộp vào
    const c = selfCheck(); const rows = [];
    const row = (name, ok, value, detail) => rows.push({ group: 'O', name, status: ok ? 'PASS' : 'FAIL', value, detail: detail || '' });
    row('Mobile: quét được panel', c.panels >= 10, c.panels + ' panel', 'pane + overlay + aside + log');
    row('Mobile: trạng thái lưu localStorage', !!c.checks.storageOk, c.lsKey, c.checks.storageOk ? 'đọc/ghi OK' : 'localStorage không dùng được');
    if (c.narrow) {
      row('Mobile: thanh dưới hiện trên màn hẹp', !!c.checks.quickBarVisible, (c.checks.quickBarButtons || 0) + ' nút', '390px: quick bar phải hiện');
      row('Mobile: nút thanh dưới đủ to (≥44px)', c.checks.quickBarTouchOk !== false, (c.checks.quickBarMinTouchPx || 0).toFixed(0) + 'px', 'vùng chạm nhỏ nhất');
      row('Mobile: không nút quan trọng nào bị che', c.checks.importantCovered, JSON.stringify(c.checks.covered), 'bPlay / nút nổi / thanh dưới');
    } else row('Mobile: màn rộng — panel mở mặc định', !c.hideAll && !c.asideHidden, c.vw + 'px', 'desktop không áp trạng thái thu gọn');
    return rows;
  }

  /* ---------- CSS (chỉ có hiệu lực trên màn hẹp) ---------- */
  const css = document.createElement('style'); css.id = 'm-mobile-css'; css.textContent = [
    '/* Đội H2 — mobile panels: mặc định ẨN hết (desktop không đổi gì) */',
    '.m-panehead,.m-colbtn,#m-quickbar,#m-float,#m-vidchip{display:none}',
    '@media (max-width: ' + NARROW_PX + 'px){',
    '/* nút thu gọn: đủ to để bấm bằng tay */',
    '.m-colbtn{display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel2);color:var(--txt);font-size:15px;font-weight:700;cursor:pointer;flex:none}',
    '.m-panehead{display:flex;align-items:center;gap:8px;padding:2px 0 8px;border-bottom:1px solid var(--line);margin-bottom:8px}',
    '.m-panehead .m-panetitle{flex:1;font-weight:700;font-size:13px;color:#cfd5df;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.m-panehead .m-colbtn{min-height:40px}',
    '/* pane thu gọn: chỉ còn thanh tiêu đề + nút mở */',
    '.pane.m-collapsed>*:not(.m-panehead){display:none!important}',
    '.pane.m-collapsed{padding-bottom:10px}',
    '/* lớp phủ viewport thu gọn: chỉ còn nút (chip) */',
    '.tb.m-collapsed>*:not(.m-colbtn){display:none!important}',
    '.tb.m-collapsed{background:none;border:0;padding:0}',
    '.modes.m-collapsed>*:not(.m-colbtn){display:none!important}',
    '.modes.m-collapsed{background:none}',
    '.camv.m-collapsed>*:not(.m-colbtn){display:none!important}',
    '.camv.m-collapsed{background:none}',
    '.legend.m-collapsed>.m-legtxt{display:none}',
    '.legend.m-collapsed{background:none;padding:0}',
    '.legend.m-collapsed .m-colbtn{min-width:36px;min-height:36px}',
    '.timeline.m-collapsed>*:not(#bPlay):not(.m-colbtn){display:none!important}',
    '.timeline.m-collapsed .m-colbtn{margin-left:auto}',
    '.timeline .tbtn{min-height:40px}',
    '/* BUG NỀN: .timeline không cho con co lại (range/tcode giữ min-content) nên */',
    '/* scrollWidth ≈ 481px → Chrome mobile giãn layout viewport lên 481 (trang bị */',
    '/* zoom-out, thanh dưới fixed rơi xuống dưới nếp gấp, tap trượt). Cho phép co: */',
    '.timeline>*{min-width:0}',
    '.timeline .tbtn,.timeline .m-colbtn,.timeline select{flex:none}',
    '.timeline input[type=range]{min-width:0}',
    '.timeline .mono{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '/* lưới an toàn: không cho bất kỳ nội dung nào giãn viewport ngang trên màn hẹp */',
    'html,body{overflow-x:clip}',
    '/* video ẩn: lưới viewport về 1 cột */',
    '.vidbox.m-collapsed{display:none!important}',
    '#views.m-novideo.withvid{grid-template-columns:1fr;grid-template-rows:1fr}',
    '#m-vidchip{position:absolute;right:8px;top:8px;z-index:6;display:inline-flex}',
    '/* nhật ký thu gọn */',
    '.m-logwrap.m-collapsed #log{display:none}',
    '.m-logwrap .m-panehead{padding:4px 10px 4px;margin:0;border-bottom:1px solid var(--line)}',
    '.m-logwrap{flex:none}',
    '/* ẩn menu phải: stage chiếm hết chiều cao còn lại */',
    'body.m-aside-hidden aside,body.m-hideall aside{display:none!important}',
    'body.m-aside-hidden .stage,body.m-hideall .stage{height:auto!important;flex:1;min-height:0}',
    '/* Ẩn hết: ẩn cả lớp phủ + timeline, chỉ còn viewport + thanh dưới */',
    'body.m-hideall .tb,body.m-hideall #modes,body.m-hideall #camv,body.m-hideall .legend,body.m-hideall .vidbox,body.m-hideall .timeline,body.m-hideall #modeHint,body.m-hideall #brush{display:none!important}',
    'body.m-hideall #views.m-novideo.withvid{grid-template-columns:1fr;grid-template-rows:1fr}',
    'body.m-hideall .stage{padding-bottom:58px}',
    '/* chừa chỗ cho thanh dưới: log/menu không bị che */',
    'body.m-hasqb aside{padding-bottom:58px}',
    'body.m-hasqb #log{margin-bottom:0}',
    '/* thanh dưới nhanh: luôn hiện trên màn hẹp */',
    '#m-quickbar{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:70;gap:4px;padding:6px 8px calc(6px + env(safe-area-inset-bottom));background:rgba(23,26,33,.97);border-top:1px solid var(--line);overflow-x:auto;scrollbar-width:none}',
    '#m-quickbar button{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;min-height:44px;padding:8px 2px;border:1px solid var(--line);border-radius:9px;background:var(--panel2);color:var(--txt);font-size:12px;font-weight:650;cursor:pointer;white-space:nowrap}',
    '#m-quickbar button.on{background:var(--acc);color:#071425;border-color:var(--acc)}',
    '#m-quickbar button[data-qfs]{min-width:0}',
    '/* nút nổi Ẩn hết: CHỈ hiện khi đang Ẩn hết (lúc đó dưới nó chỉ có canvas) */',
    '#m-float{display:none;position:fixed;right:12px;bottom:68px;z-index:71;width:48px;height:48px;border-radius:50%;border:1px solid var(--line);background:var(--acc);color:#071425;font-size:22px;font-weight:700;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.5)}',
    'body.m-hideall #m-float{display:flex;align-items:center;justify-content:center}',
    '}',
  ].join('\n');
  document.head.appendChild(css);

  /* ---------- khởi động ---------- */
  load(); scan();
  let moT = null;
  const mo = new MutationObserver(() => { clearTimeout(moT); moT = setTimeout(scan, 400); });
  const tabsEl = $('tabs'), asideEl = document.querySelector('aside');
  if (tabsEl) mo.observe(tabsEl, { childList: true });
  if (asideEl) mo.observe(asideEl, { childList: true, subtree: true });
  mq().addEventListener ? mq().addEventListener('change', () => { document.body.classList.toggle('m-narrow', isNarrow()); syncQuickBar(); })
    : window.addEventListener('resize', () => { document.body.classList.toggle('m-narrow', isNarrow()); syncQuickBar(); });
  // khôi phục trạng thái Ẩn hết đã lưu (nếu tải lại lúc đang Ẩn hết)
  if (state.hideAll) applyState();

  const MOBILE = { NARROW_PX, LS_KEY, isNarrow, panels: () => [...panels.values()].map(p => ({ id: p.id, kind: p.kind, label: p.label, collapsed: isCollapsed(p.id), hidden: isHidden(p.id) })),
    scan, toggle, collapse, isCollapsed, isHidden, hideAll, restoreAll, toggleHideAll, isHideAll,
    showTab, toggleTab, activeTab, selfCheck, selfCheckRows,
    reset: () => { state = blankState(); try { localStorage.removeItem(LS_KEY); } catch (e) {} applyState(); syncQuickBar(); },
    _state: () => JSON.parse(JSON.stringify(state)) };
  window.MOBILE = MOBILE;
  if (window.BVHAPP) window.BVHAPP.MOBILE = MOBILE;
})();
