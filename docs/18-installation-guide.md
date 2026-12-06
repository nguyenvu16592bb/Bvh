# 18 · Installation Guide — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #18 (mới viết).
- **Tóm tắt 1 dòng:** không cần cài đặt gì — mở `CaRong.html` bằng trình duyệt (qua GitHub Pages hoặc server tĩnh local). Không build, không `package.json`, không server, không Blender trên máy user.

## 1. Yêu cầu

| Mục | Yêu cầu | Ghi chú |
|---|---|---|
| Trình duyệt | Chrome / Edge / Firefox bản mới, hỗ trợ WebGL2 | Kiểm: mở trang → không báo "Trình duyệt không hỗ trợ WebGL". Headless test dùng `--enable-unsafe-swiftshader` (xem AGENTS.md) |
| Mạng | Cần cho CDN lần đầu (three r128 + MediaPipe) | CDN lỗi vẫn chạy được phần lớn tính năng (renderer local); MediaPipe video cần mạng để tải model |
| Máy | Điện thoại Android (user dùng TECNO SPARK 20) hoặc PC | Test chính từ trình duyệt điện thoại qua GitHub Pages — **không hướng dẫn localhost/desktop-only** |
| Blender (tùy chọn, chỉ để kiểm nhập lại) | Blender 5.1.2 / 5.3.0 headless trên VM | Chỉ đội kiểm dùng; user không cần cài Blender |
| Node.js (tùy chọn, chỉ để chạy test) | Node 24 (VM có sẵn) | Chạy `node --check` + harness `node test-*.js` |

## 2. Cách mở (3 cách — chọn 1)

### Cách A — GitHub Pages (khuyên dùng, test từ điện thoại)

1. Đẩy thư mục lên repo (text-only push, có duyệt + kiểm remote head trước).
2. Bật GitHub Pages cho repo → mở link Pages trên điện thoại.
3. Mở `CaRong.html`. Dòng trạng thái cuối trang báo `Module moi …: X/Y da nap; cho module: khong co — du het`.

### Cách B — Server tĩnh local (chỉ đội kiểm trên VM)

```bash
cd ~/workspace/Bvh/carong-aistudio
python3 -m http.server 8000
# mở http://localhost:8000/CaRong.html (chỉ dùng trên VM kiểm, KHÔNG hướng dẫn user dùng localhost)
```

### Cách C — Mở file trực tiếp

Mở `CaRong.html` bằng trình duyệt (file://). Lưu ý: 1 số tính năng cần fetch (Pyodide, MediaPipe CDN) có thể bị hạn chế ở file:// — dùng cách A/B khi gặp lỗi tải CDN.

## 3. Kiểm tra sau khi mở (2 phút)

1. Dòng trạng thái module: đủ số lượng, `cho module: khong co — du het`. Nếu thiếu module: kiểm tên file trong `NEW_MODULES` (`CaRong.html:1016`) + file có trong `src/` không.
2. Tab `📦 Preset Xuất` + tab `🤖 AI Studio` xuất hiện (sau nút tab cũ, trước `Hướng dẫn`).
3. Tab 🤖 AI Studio → §2 Model Manager: `Đã kết nối: 0/6` (đúng — chưa có model AI nào được kết nối).
4. Tab 📦 Preset Xuất → §5: 4 preset/format NOT SUPPORTED (Alembic, USD, Spine, MP4) hiển thị rõ.
5. Mở 1 file mẫu: tab 1 · Nguồn → import `samples/walk_mixamo.glb` (hoặc clip mẫu có sẵn) → viewport hiện nhân vật.

## 4. Chạy test (đội kiểm, trên VM)

```bash
cd ~/workspace/Bvh/carong-aistudio
node --check src/305_export_presets.js && node --check src/306_ui_export_presets.js \
  && node --check src/307_aistudio_ui.js && node --check src/308_ui_aistudio_ui.js
node test-team7-node.js   # harness Đội 7: selfCheck 305/307 + xuất/validation thật trên walk_mixamo.glb/.fbx
```

Kết quả kỳ vọng: `node --check` 4/4 OK; harness in `TỔNG: N PASS / 0 FAIL` (xem `TEAM7-EXPORT-UI-DOCS-REPORT.md` để biết N + phần nào NOT TESTED).

## 5. Sự cố thường gặp

| Triệu chứng | Cách xử lý |
|---|---|
| "Trình duyệt không hỗ trợ WebGL" | Trình duyệt/headless thiếu WebGL2. Headless: dùng `--enable-unsafe-swiftshader` (đừng dùng `--disable-gpu --use-gl=swiftshader` cũ — đã hết tác dụng) |
| Module thiếu (`cho module: …`) | Kiểm file có trong `src/` + entry trong `NEW_MODULES`; không sửa số module (trùng số đóng băng 123/124/125/126) |
| Three r128 CDN lỗi | Trang vẫn chạy bằng renderer local; chỉ module cần THREE mới báo |
| MediaPipe không tải (proxy VM) | Cần kiểm trên điện thoại user; không kết luận "MediaPipe hỏng" từ VM |
| Tab AI Studio / Preset Xuất không hiện | Kiểm `BVHAPP.EXPORTPRESET` / `BVHAPP.AISTUDIOUI` đã nạp (loader `loaded/total`); 306/308 tự dừng nếu core chưa có (`if (!A || !A.EXPORTPRESET) return`) |
| Xuất FBX phát sai tốc độ | Lỗi T17 đã biết (TimeMode cố định 30 fps) — xem doc 04 §3; chờ merge fix videomocap |

## 6. Gỡ / cập nhật

- Không có gì để gỡ (không cài đặt). Cập nhật = lấy bản `CaRong.html` + `src/` mới (git pull / tải lại), mở lại trang, kiểm dòng trạng thái module.
- State UI cũ (workspace/tab) lưu ở localStorage key `carong.aistudio.workspace.v1` — muốn reset: xoá key này trong DevTools → Application → Local Storage.
