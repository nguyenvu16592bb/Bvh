# 14 · Error Handling — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #14 (mới viết; cơ chế lỗi đã có rải rác ở 109/117/129/201/307).

## 1. Phân loại lỗi (thống nhất toàn studio)

| Mức | Ý nghĩa | Hành vi chuẩn |
|---|---|---|
| `CRITICAL` | Lỗi chặn: dữ liệu hỏng, rig gãy, clip rỗng, mất khớp bắt buộc | Chặn thao tác (không xuất / không apply); báo đỏ; phải sửa hoặc phê duyệt mới tiếp tục |
| `ERROR` | Lỗi thao tác: file đọc lỗi, export lỗi, API từ chối | Báo đỏ + lý do + gợi ý sửa; thao tác dừng an toàn, dữ liệu gốc không đổi |
| `WARNING` / `WARN` | Cảnh báo: FPS không chuẩn, thiếu texture, TimeMode T17, tên xương mixamorig | Cho tiếp tục; ghi rõ cảnh báo trong kết quả + UI |
| `INFO` | Thông tin: số liệu đo, trạng thái | Hiển thị, không chặn |
| `NOT TESTED` | Chưa chạy test (không phải PASS, không phải FAIL) | Hiển thị riêng; không được tính là PASS (quy tắc testlab 201) |
| `NOT SUPPORTED` / `CHƯA CÓ` | Tính năng chưa có backend | Nút tắt + lý do + vòng phụ trách; không giả vờ làm được |

## 2. Lỗi chặn xuất (validation — 109 + 305)

`EXPORTX.validateExport` (7 nhóm) + `EXPORTPRESET.validatePreset` (preset riêng) trả `{ok, pass, fail, warn, checks, verdict}`. **FAIL → không xuất** (UI 306/110 dừng trước khi gọi writer, file chưa được tạo). Các FAIL thường gặp:

| Check | Nguyên nhân | Sửa bằng |
|---|---|---|
| missing-bones | Track trỏ xương không có trong rig | Kiểm lại clip/rig; xóa track lạ |
| invalid-hierarchy | Trùng tên / vòng lặp / cha lạ / ≠1 gốc | Sửa hierarchy (34_rigcheck, 96) |
| missing-animation | Không có clip / clip < 2 frame | Chọn clip khác |
| root-motion | NaN / hông nhảy > 500 mm/frame | Repair (129) / despike |
| joint-orientation | Xương dài ~0 / xoay nghỉ NaN | Sửa rig (96) |
| preset-clips / preset-fps | Clip quá dài / FPS không chuẩn | Cắt clip / đổi fps |
| preset-scale | Scale ngoài khoảng preset | Đặt lại scale |

## 3. Lỗi runtime (trang chạy)

| Lỗi | Cơ chế xử lý | File |
|---|---|---|
| Module chưa nạp | Loader ghi "chờ module"; pane ghi "chờ module…"; `has()` trả undefined → hàm `need()` throw với tên module rõ ràng | `CaRong.html` loader, `109/305` |
| Three.js CDN lỗi | `window.__THREE_CDN_FAILED`; viewport dùng renderer WebGL2 có sẵn; module cần THREE tự kiểm tra | `CaRong.html:628` |
| MediaPipe CDN không tải (proxy VM) | `checkMediaPipe()` báo rõ; pipeline video báo NOT CONNECTED, không treo | `107_mocap.js` |
| File import lỗi (GLB/FBX/BVH hỏng) | `parse` throw → UI bắt try/catch, báo lỗi + giữ scene cũ | `03/04/05` + UI |
| Export lỗi giữa chừng | Không ghi đè file cũ (tải xuống mới); history chỉ ghi khi thành công | `109/305/306` |
| Repair lỗi / undo lỗi | `QAREPAIR` undo trả đúng clip gốc (kiểm `tracksEqual`); `undo()` lỗi thì đẩy command lại stack + báo lỗi | `129`, `117` |

## 4. Phục hồi (recovery)

- **Undo/Redo dữ liệu:** CORE command pattern (117) — `{label, do(), undo()}`, redo = do(); tối đa theo `maxUndo`. QAREPAIR undo trả đúng clip gốc.
- **Undo/Redo UI:** 307 (mở/đóng/dock cửa, đổi workspace/section) — tối đa 50 bước; không lẫn với undo dữ liệu.
- **Version history:** CORE (117) `project.versionSaved` — lưu version trước thao tác lớn; repair lưu bản gốc + bản sửa riêng + ghi thay đổi (129).
- **Autosave + khôi phục:** CORE ProjectManager (117) + project save 179/180; UI state AI Studio lưu riêng localStorage (307) — khôi phục chỉ cửa live, cửa pending bỏ qua kèm ghi chú.
- **Không ghi đè file gốc:** mọi sửa làm trên bản sao (109 `shallowScene/cloneAnim`, 129, 285/286 snapshot rig gốc).

## 5. Logging

- `A.log(...)` (UI) + event bus CORE (117) ghi log thao tác (`project.*`, `command.*`).
- Testlab 201: history 50 run + import báo cáo VM (`origin: vm-cpython`).
- **Cấm ghi key/secret/token vào log** (doc 15). Log lỗi chỉ ghi message + tên module, không ghi nội dung file nhạy cảm.

## 6. Lỗi đã biết (không phải bug mới — ghi để khỏi sửa lại)

| Lỗi | Trạng thái | Ghi chú |
|---|---|---|
| FBX ép 30 fps (T17) | Đã có fix ở videomocap, chưa merge | Preset 305 ghi WARN; merge bước 3 |
| `123_video_mocap.js` + `124_ui_video_mocap.js` không nạp | Đóng băng (bản dự phòng) | Bản chính là 135/136; không nạp lại |
| Three.js r128 CDN fail trên VM proxy | Đã biết | Viewport không phụ thuộc CDN |
| Bộ đóng băng 718 crash trên file GLB 1 clip (`min_gap` None) | Chưa sửa (cần quyết vá hay ghi chỉ hỗ trợ ≥2 clip) | Bộ 730 đã sửa; xem BAO-CAO-CHAMDIEM/HIEUCHUAN |
| T17/T20 thiếu live | Có code (173/174, 171/172), chưa nối loader | Merge bước 3–4 |
| Flips 704 (mocap 72 clip) | ~85% có sẵn trong nguồn | Không sửa bằng cách nới ngưỡng |

## 7. Tiêu chí chấp nhận

- [ ] Mọi thao tác lỗi đều báo rõ lý do + mức + gợi ý, không crash trang, không mất dữ liệu gốc.
- [ ] FAIL chặn xuất/apply đúng chỗ; WARN không chặn nhưng hiển thị.
- [ ] Undo trả đúng trạng thái trước thao tác (kiểm `tracksEqual` với repair; snapshot với rig).
- [ ] Không có lỗi nào bị "nuốt" (catch rỗng) trong module mới 305–308.
