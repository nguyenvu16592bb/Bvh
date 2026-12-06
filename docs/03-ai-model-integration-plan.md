# 03 · AI Model Integration Plan — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #3 (mới viết; trước đây chỉ có dạng code ở `113_aigen.js` AIPROVIDER).
- **Quy tắc trung thực (bắt buộc): HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI.** Mọi "AI" trong repo = đọc dữ liệu project thật + prompt interpreter + procedural synthesis, ghi rõ `procedural` / `NOT CONNECTED`. Tài liệu này định nghĩa *cách nối model thật sau này* — không claim model nào đã nối.

## 1. Trạng thái hiện tại (đo thật 2026-12-06, audit §2.3)

| Thành phần | File | Trạng thái đo được |
|---|---|---|
| Provider adapter registry | `src/113_aigen.js:553-613` (`AIPROVIDER`) | **6 adapter, 0 connected** (`connectedCount() === 0`, selfCheck PASS). `request()` luôn từ chối trung thực kèm fallback procedural; `routeTextToMotion()` luôn về procedural + ghi lý do. |
| Model registry (videomocap) | `src/` vòng videomocap `169_model_registry.js` / `170_ui_model_registry.js` (51.597 + 23.491 dòng) | Code đã build, **chưa nối loader** trong thư mục này → chưa live. Master KHÔNG viết registry thứ hai; Model Manager UI 283/284 sẽ nối 169/170. |
| Model Manager UI | `283/284` (master, Đội khác) | Chưa build. Trạng thái adapter tạm đọc trực tiếp từ AIPROVIDER qua `AISTUDIOUI.modelStatus()` (307) + hiển thị ở tab 🤖 AI Studio (308 §2). |
| MediaPipe (video pose) | `src/107_mocap.js` (tasks-vision 0.10.14, CDN jsDelivr) | 1 backend thật duy nhất trong repo, nhưng **không verify được trên VM do proxy tunnel** (audit videomocap §19) — cần kiểm trên điện thoại user. Ngón tay là overlay tĩnh (`135:863`), 2D không có độ sâu 3D chính xác. |
| Three.js runtime QA | `171/172` (videomocap) | Harness ngoài trang, chưa nối loader. Viewport chính vẫn là renderer WebGL2 tự viết, 0 `AnimationMixer`/`GLTFLoader`. |

## 2. Bảng adapter (AIPROVIDER — 6 adapter, trạng thái thật)

| # | Adapter id | Kind | Status | Fallback hiện tại |
|---|---|---|---|---|
| 1 | `text_llm` | Hiểu prompt / phân tích ý định chuyển động | `not_connected` | `parsePrompt()` regex (113) — tiếng Việt + Anh, 23 loại |
| 2 | `image_pose` | Ảnh → tư thế (keypoint 2D/3D) | `not_supported` | Chưa có — chỉ import chuỗi ảnh (`135:91` validate ≥2 ảnh) |
| 3 | `video_pose` | Video / webcam → motion | `not_supported` | MediaPipe local (107) + pipeline 13 bước (135) |
| 4 | `motion_gen` | Text → motion (model AI thật) | `not_connected` | AIGEN Procedural Generator (bảng tư thế 113) |
| 5 | `motion_retarget` | Retarget motion bằng model AI | `not_supported` | Solver local `SOLVE.solve` + retargetV2 (98/107) |
| 6 | `motion_cleanup` | Làm sạch motion bằng model AI | `not_supported` | Hampel despike + làm mượt + physics correction (local) |

`STATUS_VI`: `not_connected` = "Chưa kết nối", `not_supported` = "Chưa hỗ trợ", `connected` = "Đã kết nối", `error` = "Lỗi". Không adapter nào được phép báo `connected` khi chưa có key/model thật (113:536 cấm bịa trạng thái).

## 3. Kiến trúc adapter / registry (đón model thật)

```
Prompt / Ảnh / Video
  → AIPROVIDER.request(adapterId, payload)     // 113: từ chối trung thực nếu chưa nối
  → AIPROVIDER.routeTextToMotion(text)         // luôn ghi via: 'procedural' khi fallback
  → Fallback local: AIGEN (113) / MOCAPX (107) / SOLVE (07) / POSE (10)
  → (sau này) Model Registry 169/170: provider / version / input-output / limit /
        inference time / memory / local-cloud / API key / test kết nối / benchmark
  → Model Manager UI 283/284: hiển thị + test + benchmark, KHÔNG tự đổi status
```

Quy ước bắt buộc (kế thừa audit §7):

- Core logic thuần + UI riêng; đăng ký `window.BVHAPP.<KEY>`; `selfCheck()` chạy được bằng Node.
- Mọi output ghi rõ `via: 'procedural'` khi dùng fallback, `via: '<model-id>'` chỉ khi model thật đã chạy và trả kết quả.
- Adapter độc lập: thêm/bớt 1 adapter không sửa code adapter khác.
- Fallback khi AI service mất kết nối: về procedural/local + ghi rõ lý do, không crash, không treo tiến trình (progress + hủy).

## 4. Kế hoạch nối model thật (khi user quyết + có key)

1. **User tạo key** qua connector flow của Muse (không gõ key vào chat/code/log — xem doc 15 Security). Key lưu ở Secure Vault / connector, không vào repo.
2. **Nối 1 adapter trước** (`motion_gen` — Text-to-Motion là ưu tiên #1 theo §27): implement `request('motion_gen', {prompt, params})` gọi model thật; giữ nguyên fallback procedural khi lỗi mạng/key.
3. **Test kết nối + benchmark** trong Model Manager UI (283/284): latency, thời gian inference, bộ nhớ, tỉ lệ lỗi; ghi vào registry 169/170 (version, limit).
4. **Đổi status** `not_connected` → `connected` CHỈ sau khi test kết nối thật PASS; `routeTextToMotion()` lúc đó mới được trả `via: '<model-id>'`.
5. **Ghi manifest**: mỗi clip sinh bởi model thật ghi `via`, `model`, `modelVersion`, `prompt`, `params`, `seed` để tái tạo (như Variation 293/294 yêu cầu).
6. Các adapter còn lại (`text_llm`, `image_pose`, `video_pose`, `motion_retarget`, `motion_cleanup`) nối theo thứ tự ưu tiên §27, mỗi cái 1 vòng kiểm riêng. Không nối ồ ạt 6 adapter cùng lúc.

## 5. Model nào NOT CONNECTED — và vì sao chưa nối

- **Text LLM (Claude/Meta):** user đã quyết **không tạo Meta Model API key** cho AutoClaw (2026-11-23, MEMORY.md) — thread này đóng, không hỏi lại. Claude API key vẫn đang chờ (113: `NO_KEY`). Không bịa key, không giả vờ gọi API.
- **Image/Video Pose model:** chưa có model keypoint nào được chọn + nối; MediaPipe chỉ là pipeline local qua CDN, chưa verify trên VM.
- **Motion Generation / Retarget / Cleanup model:** chưa có model, chưa có endpoint, chưa có benchmark. Mọi clip hiện tại là procedural (bảng tư thế + key-pose → IK → interpolation) và phải ghi rõ như vậy trong manifest + UI.

## 6. Tiêu chí chấp nhận (acceptance)

- [ ] `AIPROVIDER.connectedCount()` vẫn = 0 cho tới khi có test kết nối thật PASS cho adapter đó.
- [ ] Mọi clip sinh ra ghi đúng `via` (procedural hoặc model-id thật) — kiểm bằng cách đọc manifest, không tin nhãn UI.
- [ ] Mất mạng / mất key → fallback procedural + thông báo rõ, không crash, không treo.
- [ ] Không key nào xuất hiện trong code, log, metadata xuất ra (xem doc 15).
- [ ] Model Manager UI (283/284) hiển thị đúng 6 adapter + trạng thái + benchmark sau khi nối 169/170.
