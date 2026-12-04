# INTEGRATION-P — Nút "📂 Import" trên topbar (Đội P, v8)

- Ngày: 2026-12-04. Repo: Bvh, vòng v8-import. **KHÔNG đẩy GitHub.**
- File mới duy nhất: `src/69_ui_topbar.js` (101 dòng, IIFE, theo mẫu `src/57_ui_skelai.js`).
- Không sửa: `src/00_shell.html` (đội L đang sửa CSS tab bar trong đó), `src/37_ui_import.js`,
  `src/11_tests.js`, hay bất kỳ file nào khác. **Không chạy `build.py` trong thư mục chung —
  điều phối viên đã tự build lại build chung lúc ~05:45 (md5 hiện tại `1ab67ad7…`) và đã gồm
  file 69 này (mục 6).** Lúc bắt đầu làm, build chung là md5 `8a63c271…`.
- `node --check src/69_ui_topbar.js`: OK. Không có chuỗi `</script` trong file.

## 1. Vị trí nút + cách mở hộp chọn file

- Nút chèn bằng JS vào `<header>`, trước `#status` (pill), id `bTopImport`, chữ `📂 Import`,
  class/style riêng `#bTopImport` (nền `var(--acc)` như `.btn`, chữ `#071425`).
  `#status` đã có `margin-left:auto` nên nút nằm cạnh tiêu đề, pill vẫn sát mép phải.
- Bấm nút → `openImportPicker()`:
  1. Mở tab "Nhập file" (`button[data-t="import"]`.click() — toggle class đồng bộ của `12_ui.js`,
     chỉ khi pane `#p-import` chưa mở) để pane + thanh tiến trình % hiện rõ khi import chạy.
  2. Gọi `#imPick.click()` — click lên `<label>` bọc input `#imFile` của tab Nhập file.
- Sau khi user chọn file, luồng chạy **y như khi chọn file trong tab Nhập file**: cùng sự kiện
  `onchange` của `#imFile` trong `37_ui_import.js` (cùng tiến trình %, cùng tự chuyển sang tab
  "📦 File chưa rig" khi file chưa rig, cùng báo lỗi tiếng Việt, cùng nút Hủy).
- **BẮT BUỘC đi qua label, không gọi thẳng `input.click()`:** `#imFile` mang thuộc tính `hidden`
  (`display:none`) nên gọi thẳng `input.click()` KHÔNG mở được hộp chọn file trên Chromium —
  đã kiểm chứng bằng Playwright trên bản build test: `input.click()` timeout cả khi pane đã mở,
  còn `label.click()` mở chooser ngay (xem `~/workspace/.shot-v8-p/p-diag2.js`,
  `p-diag2.log`: test 2 TIMEOUT, test 3 CHOOSER OPENED).
- API cho kiểm thử: `window.BVHAPP.TOPBAR = { openImportPicker, button }`.
- Nếu `#imFile`/`#imPick` chưa có lúc bấm (tab Nhập file chưa nạp): hiện `A.status(...)`
  "Không tìm thấy ô chọn file nhập — tải lại trang rồi thử lại" + ghi `A.log`, không crash.

## 2. Hiển thị (CSS chèn bằng `<style id="topImportStyle">` từ JS, không sửa shell)

- Desktop: `min-height:36px`, `padding:8px 12px`, `font-size:14px` (theo `.btn` có sẵn).
- Mobile (`@media max-width:900px`): `min-height:44px`, `padding:8px 10px`, `font-size:13px`;
  `header{gap:8px;padding:8px 10px}`, `header h1{font-size:15px}`, `.pill{max-width:30vw}`
  để header không tràn. Chữ "📂 Import" giữ nguyên cả hai cỡ (không thu thành icon-only —
  vẫn đủ chỗ: mobile 390px còn dư sau khi pill thu lại, xem ảnh mục 3).
- Chỉ chạm header + `#status` trên mobile; không đụng tab bar / pane / viewport.

## 3. Kiểm chứng trình duyệt thật (bản build TEST, không phải build chung)

- Cách kiểm: copy cây v8-import sang `~/workspace/.shot-v8-p/`, chạy `build.py` ở đó
  (build test md5 `22bfde24…` — snapshot cây lúc ~05:5x, gồm cả file mới của các đội khác
  đang sửa song song + file 69 này), chạy probe `~/workspace/.shot-v8/run_topbar_p.js`
  (Playwright chromium-1255, `--enable-unsafe-swiftshader`, `file://`).
  Kết quả đầy đủ: `~/workspace/.shot-v8-p/topbar-p.json`.
- Lưu ý về môi trường kiểm: VM dùng chung đang quá tải (load ~12–18 do nhiều đội chạy probe
  cùng lúc). Lần chạy đầu filechooser tới trễ ~30 s sau click thật; probe chính thức để
  timeout 120 s cho cả click lẫn filechooser. Đây là nhiễu do máy tải nặng, không phải lỗi nút
  (trang tối giản đối chứng mở chooser ngay; listener thường trực cũng đã bắt được sự kiện
  filechooser từ click thật — xem `p-diag10.log`).

| Kiểm tra | Desktop 1280×900 | Mobile 390×844 |
|---|---|---|
| Nút thấy được, đúng chữ "📂 Import" | ✅ | ✅ |
| boundingBox nút (x, y, w, h) | (425, 10, 94, 36) | (87, 8, 85, 44) |
| Điểm giữa nút chính là nút (`elementFromPoint`) | ✅ `centerIsBtn: true` | ✅ `centerIsBtn: true` |
| Chồng lấn với `#status` | ❌ không (`overlapStatus: false`; pill ở x=1078, w=188) | ❌ không (`overlapStatus: false`; pill ở x=263, w=117) |
| Header tràn ngang / body tràn ngang | ❌ không (scrollW = clientW) | ❌ không (scrollW = clientW) |
| min-height mobile ≥ 44px | — | ✅ 44px |
| Bấm nút → hộp chọn file mở (`filechooser`) | ✅ `true` | ✅ `true` |
| Sau bấm, tab "Nhập file" đang mở | ✅ `true` | ✅ `true` |
| Chọn `samples/chibi_chua_rig_A_pose.glb` qua filechooser → import | ✅ `unrigged` — `#imStep`: "File chưa rig — mở tab \"File chưa rig\" để rig bằng AI" | ✅ `unrigged` — cùng `#imStep` |
| Sau import, tab "📦 File chưa rig" tự mở | ✅ `import2TabOn: true` | ✅ `import2TabOn: true` |
| `#i2Status` | "Đã hiện mesh lên viewport qua setTarget. Xoay / thu phóng viewport để xem. Bấm “Rig ngay bằng Auto Gen Skeleton AI” bên dưới để tạo xương." | giống desktop |
| `#i2Meshes` | Body · 3.021 đỉnh · 5.896 tam giác | giống desktop |
| Pill `#status` sau import | "File chưa rig — cần rig bằng AI" | giống desktop |
| pageerror / console error | 0 | 0 |

- Ảnh header (clip đúng `<header>`):
  - Desktop: `~/workspace/.shot-v8-p/p-header-desktop.png` — tiêu đề đầy đủ + nút Import xanh, pill phải.
  - Mobile: `~/workspace/.shot-v8-p/p-header-mobile.png` — "bvh.html" + nút Import xanh đọc rõ, pill thu gọn.
  - Sau import: `~/workspace/.shot-v8-p/p-after-import-desktop.png`,
    `~/workspace/.shot-v8-p/p-after-import-mobile.png`.
- So với luồng tab Nhập file (vòng import, `run_import_verify2.js`): cùng file mẫu cho cùng
  kết quả "File chưa rig" + cùng `#i2Status`/`#i2Meshes` — nút topbar không tạo luồng mới.
- **Kiểm lại trên build chung (sau khi điều phối viên build ~05:45, md5 `1ab67ad7…`):**
  chạy `~/workspace/.shot-v8/run_topbar_p_shared.js`, kết quả
  `~/workspace/.shot-v8-p/topbar-p-shared.json` — desktop VÀ mobile đều:
  filechooser `true`, import `unrigged`, tab import2 `on`, 0 pageerror; nút desktop
  (425, 10, 94, 36), mobile (87, 8, 85, 44). Y hệt bản build test.

## 4. Đoạn code expose — KHÔNG CẦN

- Nút chỉ dùng DOM đã có (`#imPick` / `#imFile` / tab `data-t="import"`) — **không cần
  expose thêm hàm nào từ `37_ui_import.js`**, không cần điều phối viên sửa file 37.
- (Ghi chú để tránh hiểu lầm: bản nháp đầu của file 69 gọi thẳng `#imFile.click()` — đã bỏ
  sau khi kiểm chứng nó không mở được hộp chọn file; bản cuối dùng `#imPick.click()`.)

## 5. Bộ test toàn trang sau khi thêm nút

- Chạy `run_probe.js` trên bản build TEST (md5 `22bfde24…`) lúc ~06:06–06:20: **KHÔNG xong —
  timeout 600 s** (`page.waitForFunction: Timeout 600000ms exceeded`, exit 1, xem
  `~/workspace/.shot-v8-p/p-testsuite.log`). Nguyên nhân: VM dùng chung quá tải (load ~20–24,
  nhiều đội chạy probe cùng lúc), bộ test 802 hàng không chạy xong trong 10 phút — không phải
  FAIL của bộ test, và không có số PASS/FAIL nào từ lần chạy này.
- File 69 chỉ thêm 1 nút + 1 `<style>` (không đụng logic test/import), nên về lý thuyết không
  đổi điểm; nhưng **chưa có số đo xác nhận — điều phối viên chạy lại bộ test đầy đủ trên
  build chung sau khi build lại** (theo kế hoạch vòng v8).

## 6. Lỗi còn lại / việc cho điều phối viên

- **Build chung đã gồm file này:** điều phối viên build lại lúc ~05:45, `bvh.html` hiện tại
  md5 `1ab67ad7…` (5.174.631 B); đã kiểm chứng đoạn `69_ui_topbar.js` trong build chung
  **byte-identical với `src/69_ui_topbar.js`** (bản cuối dùng `#imPick.click()`), nên không
  cần build lại chỉ vì đội P — trừ khi các đội khác sửa thêm sau 05:45.
- Việc còn lại: chạy lại probe đầy đủ (bộ test + topbar) trên build chung để xác nhận PASS cũ
  không tụt, 0 FAIL mới (xem mục 5 — lần chạy của đội P trên bản test bị timeout do VM quá tải).
- Không có lỗi chức năng còn lại ở nút này.
- Lưu ý khi kiểm lại trên máy tải nặng: để timeout filechooser/click ≥ 120 s (xem mục 3);
  lần kiểm đầu của đội P từng thấy sự kiện filechooser tới trễ ~30 s chỉ vì VM quá tải.
- Không kiểm trên điện thoại thật / Chrome cũ Win7 (chỉ kiểm headless Chromium 1255 trên VM);
  user bấm thử trên điện thoại thật khi bản chung lên Pages.
