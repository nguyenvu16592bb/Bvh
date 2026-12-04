"use strict";
/* 69_ui_topbar.js — Đội P (v8): nút "📂 Import" trên thanh trên cùng (topbar)
   Mẫu theo 57_ui_skelai.js: IIFE chạy sau các module UI đã nạp, chèn nút bằng
   JS, KHÔNG sửa 00_shell.html (đội L đang sửa CSS tab bar trong đó).
   - Nút chèn vào <header>, trước #status (pill), id "bTopImport".
   - Bấm nút → mở ĐÚNG hộp chọn file của đường import đã có: chuyển sang tab
     "Nhập file" (button[data-t="import"], để pane + tiến trình % hiện rõ) rồi
     gọi #imPick.click() — click lên <label> bọc input #imFile. BẮT BUỘC qua
     label: #imFile mang thuộc tính hidden (display:none) nên gọi thẳng
     input.click() KHÔNG mở được hộp chọn file trên Chromium (đã kiểm chứng
     bằng Playwright: input.click() timeout cả khi pane đã mở, còn label.click()
     mở chooser ngay). Click label kích hoạt đúng input đó nên onchange #imFile
     của 37_ui_import.js chạy y như user bấm label trong tab.
   - Sau khi user chọn file, luồng chạy Y NHƯ khi chọn file trong tab Nhập
     file: cùng onchange #imFile của 37_ui_import.js (cùng tiến trình %, cùng
     chuyển tab "File chưa rig" khi file chưa rig, cùng báo lỗi tiếng Việt) —
     KHÔNG viết đường import mới, KHÔNG cần expose thêm hàm nào từ 37
     (xem INTEGRATION-P.md mục 4).
   - CSS chèn bằng <style> từ JS (không sửa shell): desktop min-height 36px
     theo .btn có sẵn; mobile (<=900px) min-height 44px, chữ "📂 Import" vẫn
     đọc được, #status thu max-width để header không tràn.
   Toàn bộ chữ tiếng Việt. Không tự chạy gì lúc tải trang ngoài chèn nút. */
(() => {
  const A = window.BVHAPP; if (!A) return;
  const $ = id => document.getElementById(id);
  if ($('bTopImport')) return;

  /* CSS riêng của nút topbar — chỉ chạm header + #status trên mobile, không
     đụng tab bar / pane / viewport (đội L đang sửa CSS tab bar). */
  if (!$('topImportStyle')) {
    const st = document.createElement('style');
    st.id = 'topImportStyle';
    st.textContent = [
      '#bTopImport{background:var(--acc);color:#071425;border:0;border-radius:8px;',
      'padding:8px 12px;font-weight:650;cursor:pointer;flex:none;white-space:nowrap;',
      'min-height:36px;font-size:14px;line-height:1.2}',
      '#bTopImport:hover{filter:brightness(1.08)}',
      '#bTopImport:active{transform:translateY(1px)}',
      '#bTopImport:focus-visible{outline:2px solid var(--acc2);outline-offset:2px}',
      '@media (max-width:900px){',
      'header{gap:8px;padding:8px 10px}',
      'header h1{font-size:15px}',
      '#bTopImport{min-height:44px;padding:8px 10px;font-size:13px}',
      '.pill{max-width:30vw}',
      '}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function openImportPicker() {
    const input = $('imFile');
    const label = $('imPick') || (input && input.closest ? input.closest('label') : null);
    if (!input && !label) {
      if (A.status) A.status('Không tìm thấy ô chọn file nhập — tải lại trang rồi thử lại.');
      if (A.log) A.log('Nút Import trên topbar: chưa thấy #imFile/#imPick (tab Nhập file chưa nạp).');
      return false;
    }
    /* Mở tab "Nhập file" trước để pane + thanh tiến trình % hiện rõ khi import
       chạy; click tab là toggle class đồng bộ (12_ui.js) nên label đã hiện
       trước khi gọi .click() ngay sau đó trong cùng gesture bấm. */
    const tab = document.querySelector('button[data-t="import"]');
    const pane = $('p-import');
    if (tab && pane && !pane.classList.contains('on')) tab.click();
    /* Qua label (xem ghi chú đầu file): input hidden nên input.click() trực
       tiếp không mở được hộp chọn file trên Chromium. */
    if (label) label.click();
    else if (input) input.click();
    return true;
  }

  function install() {
    const header = document.querySelector('header');
    const status = $('status');
    if (!header || $('bTopImport')) return !!$('bTopImport');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'bTopImport';
    btn.textContent = '📂 Import';
    btn.title = 'Nhập file nhân vật .glb / .fbx (như tab “Nhập file”)';
    btn.setAttribute('aria-label', 'Nhập file GLB hoặc FBX');
    btn.addEventListener('click', openImportPicker);
    /* Chèn trước #status: pill đã có margin-left:auto nên nút nằm cạnh tiêu đề,
       pill vẫn bị đẩy sát mép phải, không bị nút che. */
    if (status) header.insertBefore(btn, status);
    else header.appendChild(btn);
    return true;
  }

  /* Header + #imFile có sẵn lúc script nối ở cuối body chạy (37 chạy trước 69
     theo thứ tự tên file), nhưng vẫn thử lại vài lần phòng khi thứ tự nạp đổi. */
  if (!install()) {
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      if (install() || tries >= 8) clearInterval(t);
    }, 250);
  }

  /* API cho kiểm thử / đội tích hợp: mở hộp chọn file bằng code (probe
     Playwright dùng filechooser; không dùng trong luồng user thường). */
  A.TOPBAR = { openImportPicker, button: () => $('bTopImport') };
})();
