# 16 · Performance Optimization — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #16 (mới viết; code perf đã có ở 121_perf.js, chưa có doc).
- **Ngân sách đo:** VM 1.5 CPU / 6 GB RAM (runtime). Mọi tối ưu phải đo được bằng `PERF` (121), không tối ưu bằng cảm tính.

## 1. Ngân sách mặc định (121_perf.js:38 — `DEFAULT_BUDGETS`)

| Chỉ số | Ngân sách | Đo bằng |
|---|---|---|
| FPS | 30 (`frameMs` 33,3 ms) | `PERF.newSampler(30)` — `avgMs()`, `fps()`, `overBudgetMs()` |
| Triangles | 200.000 | `PERF.checkBudgets(stats, budgets)` |
| Draw calls | 100 | `checkBudgets` |
| Vertices | 100.000 | `checkBudgets` |
| VRAM | 256 MB | `checkBudgets` + `estimateTextureMB` |
| Bones | 128 | `checkBudgets` |

Vượt ngân sách → `checkBudgets` báo rõ từng chỉ số vượt; UI hiển thị WARN, không tự hạ chất lượng âm thầm.

## 2. Công cụ đã có (121_perf.js, 350 dòng)

| Hàm | Dùng cho |
|---|---|
| `newSampler(budgetFps)` / `checkBudgets(stats, budgets)` | Đo FPS + kiểm ngân sách |
| `planesFromVP`, `sphereVisible`, `cull`, `lodSelect` | Culling + LOD theo viewport |
| `compressQuatTrack`, `compressScalarTrack` | Nén track animation (quaternion/scalar) |
| `newPoseCache`, `newBoneUpdater` | Cache pose + cập nhật xương |
| `newFixedStepper` | Bước thời gian cố định (tránh spiral of death) |
| `newSpatialHash`, `aabbOverlap` | Kiểm va chạm gần đúng (không phải solver vật lý thật) |
| `estimateTextureMB`, `compressedEstimateMB` | Ước lượng VRAM texture (gốc + nén) |
| `supportsWorker` | Kiểm Worker có dùng được không |
| `selfCheck` | Tự kiểm perf |

## 3. Quy tắc tối ưu theo tác vụ

- **Nạp trang:** loader nạp tuần tự 61 + 65 entry (sau merge đủ 5 vòng: 61 + 20 + 2 + N + 36); file thiếu ghi "chờ module", không crash, không nạp lại. Không nạp 2 lần `123_video_mocap`/`124_ui_video_mocap` (dead-backup).
- **Viewport:** renderer WebGL2 tự viết; culling + LOD (121) trước khi vẽ; skeleton overlay/trajectory/ghost chỉ vẽ khi bật.
- **Animation:** bake 1 lần (`prepareAnims` bake) thay vì tính IK mỗi frame khi xuất; `compressQuatTrack` cho track dài; resample về fps đích 1 lần (không resample nhiều lần).
- **Export:** `keepOriginal` GLB giữ GLB gốc thay vì rebuild mesh; texture kèm theo chỉ khi preset yêu cầu (`textures: false` cho PixiJS data); xuất nhiều clip theo lô có nghỉ 350 ms giữa file (110 `exBatchOne`) để tránh treo UI.
- **Texture:** texture 8K downscale khi import (tiền lệ: dongnhan import, commit 34267206); `estimateTextureMB` trước khi nhận texture lớn.
- **QA/test:** multi-pass preset Quick 1 / Standard 3 / Professional 5 / Ultimate 10 / Extreme 20 (201); stress tối đa theo tài nguyên VM (testlab: tới 1000 clip là giới hạn thiết kế, không cam kết trên VM 1.5 CPU).
- **Tác vụ nặng:** luôn có progress thật + hủy (quy tắc repo: "tác vụ nặng có progress + hủy"); không giả lập tiến trình; chia nhỏ theo frame/batch, không block UI 1 lần quá dài.

## 4. Những gì KHÔNG làm (ghi rõ để khỏi tối ưu sai chỗ)

- Không đổi viewport sang Three.js thật để "nhanh hơn" — rủi ro phá toàn bộ render (audit §24).
- Không dùng Worker cho tác vụ chưa đo được lợi ích (`supportsWorker` kiểm trước).
- Không nén mất dữ liệu (lossy) cho track xuất FBX/GLB — nén chỉ dùng cho preview/cache nội bộ.
- Không hạ fps clip âm thầm để "nhẹ": fps là dữ liệu, đổi fps phải qua `prepareAnims` có ghi `applied[]` + user xác nhận (lỗi T17 là bài học).

## 5. Tiêu chí chấp nhận

- [ ] Mở trang + nạp đủ module trong ngân sách frame (sampler không vượt `frameMs` liên tục).
- [ ] Clip 72 kỹ thuật / 1000 clip stress (nếu chạy) có progress + hủy + không treo trang.
- [ ] Xuất FBX/GLB clip dài không block UI quá 1 frame dài không báo trước.
- [ ] Mọi con số perf trong báo cáo đều từ `PERF` đo thật, không ước lượng miệng.
