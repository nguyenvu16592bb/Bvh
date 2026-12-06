# 04 · Cascadeur Integration Plan — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #4 (mới viết; trước đây chỉ có `ARCHITECTURE.md` + header `98_cascadeur.js`).
- **Quy tắc trung thực (bắt buộc): CHỈ dùng API Cascadeur ĐÃ XÁC MINH; không có API → file exchange / bán tự động; KHÔNG điều khiển UI bằng tọa độ chuột cố định; không ghi đè file gốc.**

## 1. Vai trò của Cascadeur trong studio (đã xác minh)

Cascadeur là **phần mềm chỉnh sửa animation bên ngoài** (app độc lập), không phải thư viện nhúng trong trang. Trang CaRong.html là **static page (Vanilla JS, không server)** — không có process nào gọi trực tiếp vào Cascadeur. Vì vậy tích hợp Cascadeur trong vòng này có đúng 2 kênh đã xác minh:

| Kênh | Bằng chứng code | Trạng thái |
|---|---|---|
| **A. File exchange (chính)** — FBX / GLB / BVH qua lại giữa CaRong ↔ Cascadeur ↔ Blender | `109_export.js` (FBX 7.4 / GLB / BVH + validation 7 nhóm), `05_fbx.js`, `03_gltf.js`, `04_bvh.js`, preset 305/306 | **LIVE** — Blender reimport 16/16 PASS (theo 109); FBX TimeMode còn lỗi T17 (chưa merge fix videomocap) |
| **B. Thuật toán "Cascadeur-style" chạy local trong trang** — physics-based posing, COM/balance, retarget | `98_cascadeur.js` (2.287 dòng): COM/balance + retargetV2 delta-from-rest + limb-length-aware + foot-lock; `111_secondary.js` spring/verlet | **LIVE, là phân tích gần đúng — KHÔNG phải mô phỏng vật lý thật, KHÔNG phải Cascadeur thật** (audit §8) |

**Không có kênh C.** Không có API call, không có plugin Cascadeur, không có remote control. Mọi tài liệu/claim nói "gọi API Cascadeur" mà không chỉ ra hàm + bằng chứng đo đều là **chưa xác minh** và không được ghi là đã làm.

## 2. API Cascadeur đã xác minh — danh sách đóng

> Danh sách này là *đóng*: chỉ những mục dưới đây được coi là "API đã xác minh". Thêm mục mới phải có bằng chứng code + đo thật rồi mới sửa tài liệu này.

| API / khả năng | Nguồn xác minh | Ghi chú |
|---|---|---|
| Retarget v2 (delta-from-rest, limb-length-aware, foot-lock, contactPreserve) | `98_cascadeur.js` retargetPoseFrame/retargetClip; đo p95 0° (audit videomocap §9) | Thuật toán local trong trang, không gọi app Cascadeur |
| COM / balance analysis | `98_cascadeur.js` | Phân tích gần đúng |
| Physics-based posing presets (kiếm: sword_horiz/vert_wind/hit, spin 90/180/270…) | `98` PRESETS | Preset tư thế, không phải mô phỏng |
| Secondary motion spring-damper + Verlet/PBD | `111_secondary.js` (457 dòng) | Giới hạn ghi rõ: "chuỗi Verlet chưa va chạm sàn/mesh" |
| FBX 7.4 export/import (file exchange) | `05_fbx.js` + `109` | Xem §3 — giới hạn T17 |
| GLB/glTF export/import | `03_gltf.js` + `109` | Giữ GLB gốc + thay animation |
| BVH export/import | `04_bvh.js` + `24_bvhexport.js` | Đã kiểm lại (verify PASS) |

**Chưa xác minh / KHÔNG có:** API điều khiển Cascadeur từ xa; auto-physics solver có collision/contact solver thật; import trực tiếp file `.casc` (định dạng project Cascadeur — 0 parser trong repo); đồng bộ 2 chiều tự động CaRong ↔ Cascadeur.

## 3. File exchange — luồng làm việc chuẩn (fallback chính thức)

```
Blender / Cascadeur (app ngoài)
  → FBX / GLB / BVH ──import──▶ CaRong (import/rig/anim/physics/QA)
  → FBX / GLB / BVH ──export──▶ Blender (kiểm nhập lại) / Cascadeur (chỉnh tay) / Unity / Unreal / Three.js
```

- **Xuất:** dùng Export Presets 305/306 (Blender / Three.js / Unity / Unreal / Generic FBX / Generic GLB) + validation preset trước khi xuất; kèm JSON motion metadata khi preset yêu cầu.
- **Nhập lại kiểm:** `EXPORTX.verifyFile()` đọc lại file vừa xuất (FBX async, GLB sync, BVH parse); Blender headless reimport 16/16 PASS là chuẩn kiểm (theo 109).
- **Giới hạn đã biết:**
  - **T17 — FBX FPS:** writer bản này ghi TimeMode cố định I(6) (= 30 fps) + CustomFrameRate = fps clip; parse cũng hardcode 30 fps. Clip 24 fps xuất FBX rồi mở ở app đọc theo TimeMode sẽ phát 30 fps. Fix đã có ở bản `05_fbx.js` của videomocap, **chưa merge** — merge bước 3 (INTEGRATION-PLAN-5VONG.md). Preset 305 ghi WARN này cho tới khi merge.
  - **USD/Alembic:** NOT SUPPORTED (0 writer) — xem 305 `supportMatrix()`.
  - **Event/metadata tùy chỉnh (hitbox, cancel window…):** FBX/GLB không tự mang event tùy chỉnh — metadata đi kèm dạng JSON riêng (schema 291/292, master) — xem doc 12.
  - **Constraint:** chỉ sống trong trang; muốn xuất phải bật Bake (109 `unsupported-constraints` WARN).

## 4. Integration rules (5 lớp — §24, bắt buộc)

1. **Chỉ dùng API đã xác minh** (§2). Không giả định API Python công khai; không có API → file exchange / bán tự động.
2. **Không điều khiển UI bằng tọa độ chuột cố định** (cấm automation click theo pixel).
3. **Không ghi đè file gốc:** mọi sửa (repair 129, variation 293, retarget) làm trên bản sao; bản gốc giữ nguyên + version history (117) + snapshot trước khi apply (285/286 cho rig).
4. **Logging + recovery:** mọi thao tác qua event bus CORE (117) + `A.log`; lỗi ghi rõ + undo được (command pattern 117, redo mặc định = do()).
5. **Kiểm tra phiên bản:** `VERSION` + `selfCheck()` mỗi module; loader báo `missing: []` + `loaded/total` sau merge; module thiếu thì pane ghi "chờ module", không crash.
6. **Adapter độc lập:** thêm/bớt 1 adapter (113 AIPROVIDER) không sửa code adapter khác; fallback khi AI service mất kết nối → procedural/local + ghi rõ.
7. **Không đổi viewport sang Three.js thật** (audit §24): viewport là renderer WebGL2 tự viết; Three.js runtime chỉ làm QA harness ngoài trang (171/172).

## 5. Lộ trình tích hợp Cascadeur (sau vòng master)

| Bước | Việc | Điều kiện chấp nhận |
|---|---|---|
| 1 | Merge fix T17 (`05_fbx.js` videomocap + loader 173/174) | FBX 24 fps xuất → đọc lại (parser đã fix) = 24 fps |
| 2 | Kiểm tay workflow file exchange CaRong → Cascadeur → CaRong | 1 clip đi-về không mất khớp/frame (đo bằng verifyFile + Blender reimport) |
| 3 | Combat metadata JSON (291/292) đi kèm FBX/GLB | Schema có startup/active/recovery/hitbox/cancel window; Cascadeur đọc được tay |
| 4 | (Tùy chọn, cần quyết) Parser `.casc` hoặc Cascadeur Python API | Chỉ làm khi có tài liệu API chính thức + user duyệt (câu hỏi audit §8.3 tương tự) |

## 6. Tiêu chí chấp nhận

- [ ] Mọi claim "tích hợp Cascadeur" trong UI/doc đều trỏ được tới mục §2 hoặc luồng §3.
- [ ] Không có code nào gọi API Cascadeur chưa xác minh; không có automation click theo tọa độ.
- [ ] File gốc không bị ghi đè trong mọi luồng repair/retarget/export (kiểm bằng version history + snapshot).
- [ ] FBX/GLB xuất ra đọc lại được (verifyFile) + Blender reimport PASS.
