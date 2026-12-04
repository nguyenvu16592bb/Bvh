"use strict";
/* ===================================================================================
   39_ui_mobile.js — Đội H2: giao diện mobile — thanh dưới nhanh + nút nổi Ẩn hết.
   IIFE, theo mẫu 23_ui_parts.js. Chỉ tạo thêm DOM + nối vào API window.MOBILE
   (38_mobile.js); không sửa file khác, không đụng handler có sẵn.
   - Thanh dưới (#m-quickbar): chỉ hiện trên màn hẹp (CSS ở 38), nút ≥44px.
     Nút tab: bấm → mở menu + chuyển tab; bấm lại tab đang mở → ẩn menu.
     Nút ▶: gọi thẳng #bPlay (đồng bộ nhãn qua MutationObserver).
     Nút ⛶: Ẩn hết / khôi phục (MOBILE.toggleHideAll).
   - Nút nổi (#m-float): chỉ hiện khi đang Ẩn hết (CSS ở 38) để khôi phục; lúc đó
     dưới nó chỉ có canvas nên không che nút nào. Nhãn/icon đồng bộ bởi MOBILE.
   - Tab nào chưa tồn tại (đội khác chưa thêm / đã đổi tên) thì nút đó tự bỏ qua.
   =================================================================================== */
(() => {
  const M = window.MOBILE; if (!M) return; // 38_mobile.js phải chạy trước (build nối theo tên file)
  const $ = id => document.getElementById(id);
  if ($('m-quickbar')) return; // tránh tạo trùng khi build chạy 2 lần
  document.body.classList.add('m-hasqb');

  // nút tab hay dùng: [data-t của tab, nhãn ngắn vừa 390px, tên đầy đủ cho title].
  // Tab không có trong DOM → bỏ qua.
  const TABS = [
    ['src', 'Nguồn', 'Nguồn'],
    ['rig', 'Rig', 'Rig đích'],
    ['bvh', 'BVH', 'Xuất BVH'],
    ['pose', 'IK/FK', 'IK / FK'],
    ['rigcheck', 'Kiểm', 'Kiểm tra Rig'],
  ];
  const bar = document.createElement('div'); bar.id = 'm-quickbar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Thanh panel nhanh');
  const mkBtn = (label, title) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title; return b; };

  const playBtn = mkBtn('▶', 'Phát / dừng (như nút ▶ trên timeline)');
  playBtn.dataset.qplay = '1';
  playBtn.addEventListener('click', () => { const bp = $('bPlay'); if (bp) bp.click(); });
  bar.appendChild(playBtn);
  // đồng bộ nhãn ▶/❚❚ với nút phát gốc (12_ui.js đổi textContent của #bPlay)
  const bp0 = $('bPlay');
  if (bp0) {
    const syncPlay = () => { playBtn.textContent = (bp0.textContent || '').indexOf('❚') >= 0 ? '❚❚' : '▶'; };
    syncPlay();
    new MutationObserver(syncPlay).observe(bp0, { childList: true, characterData: true, subtree: true });
  }

  for (const [t, label, full] of TABS) {
    if (!document.querySelector('#tabs button[data-t="' + t + '"]')) continue;
    const b = mkBtn(label, 'Mở tab ' + full + ' (bấm lại để ẩn menu)');
    b.dataset.qtab = t;
    b.addEventListener('click', () => M.toggleTab(t));
    bar.appendChild(b);
  }

  /* Điều phối viên (v8, theo đề xuất Đội L): nút chụp nhanh trên thanh panel mobile —
     bấm là chụp frame hiện tại như nút #bCapOne (tab 5). Gọi lúc bấm nên không phụ
     thuộc thứ tự nối handler của 19_ui_adv.js. */
  const capBtn = mkBtn('📷', 'Chụp frame hiện tại (như nút 📷 trên thanh công cụ)');
  capBtn.addEventListener('click', () => { const b = $('bCapOne'); if (b) b.click(); });
  bar.appendChild(capBtn);

  const fsBtn = mkBtn('⛶', 'Ẩn hết panel để xem viewport toàn màn hình — bấm lại để khôi phục đúng trạng thái cũ');
  fsBtn.dataset.qfs = '1';
  fsBtn.addEventListener('click', () => M.toggleHideAll());
  bar.appendChild(fsBtn);
  document.body.appendChild(bar);

  const fl = document.createElement('button'); fl.type = 'button'; fl.id = 'm-float'; fl.textContent = '⛶';
  fl.title = 'Ẩn hết panel — xem viewport toàn màn hình';
  fl.addEventListener('click', () => M.toggleHideAll());
  document.body.appendChild(fl);

  // đồng bộ trạng thái nút ngay sau khi tạo (38 đã quét xong tab/pane)
  M.scan();
})();
