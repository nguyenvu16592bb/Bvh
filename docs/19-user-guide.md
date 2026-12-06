# 19 · User Guide — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #19 (mới viết).
- **Đối tượng:** user dùng điện thoại Android (TECNO SPARK 20), mở qua GitHub Pages. Hướng dẫn ngắn, làm được ngay, không dùng localhost/desktop-only.

## 1. Mở studio + kiểm nhanh

1. Mở link GitHub Pages → `CaRong.html`.
2. Cuối trang phải báo đủ module, `cho module: khong co — du het`.
3. Tab `🤖 AI Studio` (Right panel) cho biết trạng thái thật: model AI **0/6 đã kết nối** — mọi tính năng "AI" hiện là procedural/local, ghi rõ ở từng mục.

## 2. Luồng làm việc chuẩn (7 bước)

### Bước 1 — Nhập nhân vật (tab 1 · Nguồn)
Import GLB/FBX/BVH (file của bạn hoặc `samples/walk_mixamo.glb`). Kiểm viewport hiện nhân vật + skeleton.

### Bước 2 — Rig (tab AccuRIG / 10 · Nâng cao)
Auto-rig 1 click (Mixamo 41/64 xương). **Chú ý:** bản hiện tại auto-rig trực tiếp, chưa có cửa duyệt propose → preview → approve (sẽ có ở 285/286). Kiểm Rig Validator 9 nhóm trước khi tiếp tục.

### Bước 3 — Tạo animation
- **Gõ prompt** (tab 🤖 AI Studio → Text-to-Motion, hoặc tab Pose): ví dụ "đi bộ", "chém kiếm" — clip sinh **procedural** (23 loại, 21 có bảng tư thế).
- **Video → motion** (tab 🎥 Mocap & Retarget): quay video → MediaPipe → cleanup → clip. Lưu ý: ngón tay là overlay tĩnh, 2D không có độ sâu 3D chính xác.
- **Pose tay:** tab Pose → Pose Library 27 preset + 10 hình tay.

### Bước 4 — Sửa + kiểm (tab Kiểm thử / QA Repair)
- Chạy QA (RigClaude 730 luật / Test Lab): FAIL phải sửa, WARN xem xét, **chưa chạy = NOT TESTED (không phải PASS)**.
- Sửa lỗi: QA Repair (khử rung, khử trượt chân, sửa loop…) — luôn có Undo trả đúng clip gốc; bản gốc không bị ghi đè.

### Bước 5 — Xem trước (tab 🤖 AI Studio)
- Bật **Realtime preview** để đổi section/clip là xem ngay trong viewport.
- Mở cửa sổ phụ: Prompt Editor, Rig Analysis, Physics Analysis, Python Test Report, Export Manager (live). Cửa nào ghi "Đang phát triển" là vòng khác chưa giao — không phải lỗi của bạn.

### Bước 6 — Xuất (tab 📦 Preset Xuất)
1. Chọn **Preset** theo app đích: Blender / Three.js / Unity / Unreal / Generic FBX / Generic GLB (PixiJS chỉ xuất dữ liệu 2D).
2. Chọn định dạng, FPS (để trống = giữ fps clip), Root Motion, Bake (Unreal nên bật), Scale, tên file.
3. Bấm **✓ Kiểm validation preset** — phải PASS (hoặc WARN đã xem) mới xuất; FAIL thì sửa theo bảng.
4. Bấm **⬇ Xuất theo preset** → tải file + kèm **JSON motion metadata** (thông tin clip, skeleton, fps — không chứa key).
5. Bấm **↻ Đọc lại file vừa xuất** để kiểm file vừa tạo đọc lại đủ khớp/clip.
- **Lưu ý FPS/FBX:** clip 24 fps xuất FBX hiện có thể bị app đích phát thành 30 fps (lỗi T17 — writer ghi TimeMode cố định; fix đang chờ merge vòng videomocap). Preset sẽ ghi WARN này.

### Bước 7 — Lưu project
Save / Autosave ở CORE (tab ★ Nhập/Xuất): lưu project bundle JSON, có version history để quay lại. Trạng thái UI (tab/cửa/workspace) tự lưu riêng — mở lại trang sẽ khôi phục.

## 3. Workspace (tab 🤖 AI Studio §4)

- **Default / Animation / Mocap / QA / Export** — bấm Áp dụng để chuyển tab + cửa sổ theo việc đang làm.
- **Lưu workspace riêng:** gõ tên (a-z 0-9 _ -) → 💾 Lưu workspace hiện tại. Workspace tự lưu không ghi đè preset có sẵn.

## 4. Undo / Redo

- **Undo dữ liệu** (sửa rig/pose/keyframe/repair): nút Undo của studio (CORE) — trả đúng trạng thái trước đó.
- **Undo UI** (mở/đóng cửa sổ, đổi workspace): nút ↩/↪ ở tab 🤖 AI Studio §5 — chỉ hoàn tác thao tác giao diện, không đụng animation.

## 5. Những gì studio CHƯA làm được (đọc trước khi hỏi)

| Việc | Trạng thái thật |
|---|---|
| Model AI thật (Text LLM, Motion Gen…) | **NOT CONNECTED** — 0/6 adapter; chưa có key (user đã quyết không tạo Meta key) |
| Xuất Alembic / USD / Spine / MP4 | **NOT SUPPORTED** — chưa có writer/converter; nút tắt kèm lý do |
| Video mocap đầy đủ (161–182) | Code đã build, **chưa nối loader** — chờ merge |
| Cửa duyệt rig (propose → preview → approve) | Chờ module 285/286 |
| Animation Director (mô tả cảnh → sequence) | Chờ module 287/288 |
| Batch Factory / Variation / Style Transfer / Motion Matching | Chờ module 293–304 (master/aigen) |
| Idle | **Đứng thở, tay buông tự nhiên** — không phải đứng tấn (user đã đính chính) |
| Tay mitten / ngón bất động | Giới hạn của rig gốc — cần rebuild tay, không sửa bằng nút bấm |

## 6. Câu hỏi thường gặp

**Hỏi: Sao xuất FBX 24 fps mà mở lên thành 30 fps?**
Đáp: Lỗi T17 đã biết (xem §2 bước 6). Tạm dùng GLB hoặc chờ merge fix.

**Hỏi: Sao bấm 1 nút mà không có gì xảy ra?**
Đáp: Kiểm thanh trạng thái ở đầu tab 🤖 AI Studio — nút của tính năng chưa giao sẽ **tắt** kèm lý do "Đang phát triển ở vòng X", không phải nút chết.

**Hỏi: File xuất ra có dùng được trong Unity/Unreal/Blender không?**
Đáp: Có — preset Unity/Unreal/Blender sinh đúng định dạng từng engine + validation riêng. Unreal nhớ đổi tên xương sang chuẩn Unreal trước khi xuất (preset ghi WARN nếu còn tên mixamorig).

**Hỏi: Link tải file hết hạn thì sao?**
Đáp: Link tải trực tiếp có hạn (thường 48 giờ) — xin link mới; file trong máy bạn không mất.
