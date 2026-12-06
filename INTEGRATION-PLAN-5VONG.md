# KẾ HOẠCH TÍCH HỢP 5 VÒNG — 1 CaRong.html DUY NHẤT (CASCADEUR AI STUDIO)

> ## CẬP NHẬT MERGE 2026-12-06 — Đội 1 AUDIT-MERGE (`carong-merged/`, base = `carong-layout`)
> Bản này là bản COPY của `carong-aistudio/INTEGRATION-PLAN-5VONG.md`, cập nhật 4 điểm lỗi thời + 1 điểm bất thường phát hiện khi gộp. **Bản gốc trong `carong-aistudio/` không sửa.**
> 1. **(a) Aigen đã giao code, loader đích 127 entry:** aigen 241–254 (14 file) đã gộp vào `carong-merged/src/`; loader nối do đội loader làm, **đích = 61 baseline + 20 videomocap + 2 testlab + 14 aigen + 30 master = 127 entry** (số đích, chưa nối trong bản gộp này — `CaRong.html` trong `carong-merged/` vẫn 61 entry như bản base layout).
> 2. **(b) Layout ĐÃ giao:** bản base của merge này chính là `carong-layout` (diff sửa layout đã có): `CaRong.html` md5 `be33c6591f38dbe4b5c8c4ff21de7b5c`, `src/95_ui_constraints2.js` md5 `815f46d0447e99952016774718d5e8e7`, `src/158_ui_animedit_tools.js` md5 `0225c2ea325140323584b5aad6bc72b3` — đã xác minh sau copy.
> 3. **(c) Testlab đã gộp:** 201/202 đã có mặt trong `carong-merged/src/`; trong loader Master (aistudio, 91 entry) 201/202 CHƯA từng được nối — đội loader thêm 2 entry, đích 127.
> 4. **(d) Loader đích là 127, không phải 65/91:** 91 là số entry hiện tại của bản Master (aistudio); 65 là số cũ trong audit; đích sau merge = **127**.
> 5. **Bất thường — docs ít hơn kỳ vọng:** `carong-aistudio/docs/` thực tế chỉ có **13 file (12 doc + INDEX.md)**, không phải 20 doc + INDEX.md như kỳ vọng/như §2 bước 5 ghi "20/20". Đội docs đối chiếu lại; bản gộp copy nguyên 13 file, không bịa thêm.
> 6. **Master giao 30 module, không phải 36:** 281–308 + 311–312 đã gộp đủ; **309/310 BỎ theo quyết** (aigen đã có transition 249); **313/314 + 315/316 là khoảng trống chưa build**, giữ số.
> Chi tiết đầy đủ: `MERGE-MANIFEST.md` trong cùng thư mục.

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06.
- **Baseline duy nhất:** `carong-aistudio` — copy từ `carong-autopose`, commit `ff611aec`; `CaRong.html` md5 `b54bf81bfa9d775ec3498a144d1d02e2` (110.206 B / 1.120 dòng); `src/` 158 file `.js`; loader `NEW_MODULES` 61 entry (module 94–160). **Không merge ngược từ vòng khác — mỗi vòng chỉ lấy phần diff của mình.**
- **Quy tắc trung thực:** chỉ nối code đã đo thật (node --check + selfCheck + harness); vòng nào chưa giao code thì ghi PENDING, không claim đã phủ.

## 1. Bản đồ module (đo thật 2026-12-06)

| Dải số | Chủ sở hữu | Trạng thái đo được |
|---|---|---|
| 00–93 | Base (v1–v9) | Đã dùng. `70_ikfkblend.js` md5 giống hệt ở cả 6 thư mục — không xung đột đợt này |
| 94–140 | Cascadeur/AutoPose/QA/VideoMocap | Đã dùng. Trùng số đóng băng, KHÔNG đổi: 123×3, 124×3, 125×2, 126×2. **123_video_mocap + 124_ui_video_mocap KHÔNG được nạp** (bản dự phòng; bản chính là 135/136) |
| 141–148 | (trống) | Giữ cho fix base, không dùng cho vòng mới |
| 149–160 | AutoPose/AnimEdit/Clipset12 | Đã dùng |
| 161–182 | **videomocap** | 20 file mới, 10.269 dòng, node --check 20/20 (161/162 import, 165/166 pose 3D, 167/168 multi-camera, 169/170 model registry, 171/172 Three.js runtime QA, 173/174 FPS export, 175/176 editor video + 14-tab UI, 177/178 cleanup2, 179/180 project save, 181/182 library + retarget profiles). **Loader CHƯA nối: 0 lần nhắc `161_` trong `CaRong.html`** — 20 module chưa chạy. 163/164 còn trống (action recognition 28 loại + segmentation — thuộc videomocap, không ai khác được lấy) |
| 183–200 | **videomocap (giữ)** | Còn trống — 183/184 đã đặt trước (FastAPI service / clip mở rộng); 185–200 dự phòng videomocap |
| 201–202 | **testlab** | Đã dùng, **đã gộp vào `carong-merged/src/` (201/202)**. Registry `data/testlab-registry.json`: 730 case / 53 suite suy ra 1:1 từ `diagnosis_rules.json` — KHÔNG phải 6 suite của spec. 203–240 dự phòng testlab (luật M01–M14 + suite grouping). **CẬP NHẬT MERGE 2026-12-06:** trong loader Master (aistudio, 91 entry) 201/202 CHƯA từng được nối — đội loader thêm 2 entry, đích 127. |
| 241–280 | **aigen** | **Đã giao 14 file 241–254, đã gộp vào `carong-merged/src/`** (241/242 plan, 243/244 image, 245/246 poseplus, 247/248 motion, 249 transition, 250 combo, 251/252 physics batch, 253/254 match QC). Loader nối: đội loader, đích 127 entry. 255–280 còn trống, giữ cho aigen mở rộng. **CẬP NHẬT MERGE 2026-12-06:** aigen KHÔNG còn "0 file" — brief 24 mục đã thành code 241–254. |
| **281–316** | **MASTER (vòng này)** | **Đã giao đủ 30 module 281–308 + 311–312, đã gộp vào `carong-merged/src/`** (audit §4). Loader aistudio hiện 91 entry (61 baseline + 30 master); đích sau merge = **127 entry**. **309/310 BỎ theo quyết** (aigen đã có transition 249 — lấy aigen, không giữ 2 implementation). **313/314 + 315/316 là khoảng trống chưa build**, giữ số. |
| 317–320 | (dự phòng master) | Giữ trống cho phát sinh |

## 2. Thứ tự merge (rủi ro tăng dần, file chia sẻ merge sau cùng)

| Bước | Vòng | Lấy gì | Rủi ro / yêu cầu |
|---|---|---|---|
| 0 | **Baseline** | `carong-aistudio` (ff611aec) — gốc duy nhất | Không merge ngược từ vòng khác |
| 1 | **Layout** (CSS/layout only) | Chỉ `00_shell.css` + viewport CSS trong `CaRong.html` | Rủi ro thấp nhất. Yêu cầu: layout giao **diff riêng**, không sửa JS; giao **danh sách id/class tab đổi** trước khi master viết 307/308 (đã viết theo id/class hiện tại — nếu layout đổi tên thì 307/308 + 175/176 phải đổi theo). **CẬP NHẬT MERGE 2026-12-06: Layout ĐÃ giao — bản base của merge này chính là `carong-layout`** (`CaRong.html` md5 `be33c659…`, 95 md5 `815f46d0…`, 158 md5 `0225c2ea…`, đã xác minh sau copy). |
| 2 | **Videomocap** | Thêm **20 file 161–182** + **1 file chia sẻ đã sửa `05_fbx.js`** (fix T17: TimeMode theo fps clip, hết ép 30 fps — lấy nguyên bản videomocap, vì bản aistudio còn hardcode fps 30) + **20 entry loader** | Loader hiện thiếu — videomocap hoặc đội merge bổ sung, kèm node --check 20/20 đã đo. Không merge `CaRong.html` của videomocap (giống hệt baseline — không có gì để merge). Sau bước này: T17 + T20 live; preset 305 hết WARN TimeMode |
| 3 | **Testlab** | Thêm **201/202** + 2 entry loader (đã có sẵn trong `CaRong.html` của testlab — lấy đúng 2 dòng đó) | Không merge gì thêm (testlab không sửa file chia sẻ nào). Sau bước này: Test Lab live, `TESTLAB.fire()` dùng được từ 301/303/305 |
| 4 | **Aigen** (241–280) | Thêm file mới + entry loader — **đã giao code 241–254 (14 file), đã gộp** | **CẬP NHẬT MERGE 2026-12-06:** aigen đã giao 241–254; loader nối do đội loader (đích 127 entry). Aigen đã có transition 249 nên **dự phòng master 309/310 BỎ** (không giữ 2 implementation). Nếu aigen giao thêm 255–280 trùng tính năng với dự phòng master (313/314 inbetweening) thì **lấy aigen, bỏ dự phòng master**. |
| 5 | **Master (281–316)** | Thêm **30 module (281–308 + 311–312, đã gộp)** + entry loader + AI Studio shell 307/308 (đăng ký mount point, không sửa `00_shell.css`) + tài liệu §27 (docs/INDEX.md — **thực tế 13 file, xem ghi chú merge ở đầu file — không phải 20/20**) | **Merge cuối.** Đội 7 đã giao 305–308 trong thư mục này; các cặp còn lại do đội master khác giao theo cùng pattern (core thuần + UI riêng + selfCheck Node). **309/310 BỎ** (aigen 249); **313/314 + 315/316 chưa build**. |

**Sau mỗi bước:** kiểm `loaded/total` + `missing: []` ở dòng trạng thái cuối trang + chạy `node --check` toàn bộ file mới + chạy harness tương ứng (test-team7-node.js cho 305–308; harness riêng của từng vòng).

## 3. File hợp nhất thủ công (chỉ 3 file — đã đo)

| File | Ai sửa | Cách giải quyết |
|---|---|---|
| `CaRong.html` (loader `NEW_MODULES`) | testlab (+2 entry), videomocap (0 — thiếu), aigen (chưa), master (+4 entry 305–308 đã nối trong thư mục này; +32 entry còn lại khi giao) | **Một người merge tay duy nhất** (đề xuất: master): **loader cuối = 61 baseline + 20 videomocap + 2 testlab + 14 aigen + 30 master = 127 entry** (không phải 65/91 — 91 là số hiện tại của bản aistudio, 65 là số cũ trong audit), theo đúng thứ tự số tăng dần; kiểm `loaded/total` + `missing: []` sau merge; **không merge bằng copy nguyên file từ vòng khác** (mỗi vòng chỉ lấy phần diff của mình). **CẬP NHẬT MERGE 2026-12-06:** bản gộp này vẫn giữ loader 61 entry của base layout — đội loader mở rộng lên 127. |
| `src/00_shell.html` / `00_shell.css` | layout (CSS) + 175_editor_video (14-tab UI, videomocap) | Layout owns CSS; 175 chỉ thêm tab bằng JS mount, không sửa shell; nếu layout đổi tên class/id tab thì 175/176 + 307/308 phải đổi theo — **cần layout giao danh sách id/class đổi trước** |
| `src/05_fbx.js` | videomocap (fix T17 TimeMode) | Lấy nguyên bản videomocap; đội nào sau này sửa 05 phải rebase trên bản này, không lấy lại bản aistudio. Bản aistudio hiện tại: TimeMode I(6) cố định + CustomFrameRate = fps clip; parse hardcode 30 fps (đo thật bằng harness Đội 7: FBX xuất từ clip @24fps có `TimeMode=6 · CustomFrameRate=24`) |
| `src/70_ikfkblend.js` | Không vòng nào sửa đợt này (md5 giống hệt 6/6 thư mục) | Không đụng; nếu vòng sau cần sửa thì báo trước (từng có xung đột ở vòng trước) |
| `123_video_mocap.js` / `124_ui_video_mocap.js` | Không ai được nạp lại | Giữ nguyên trạng thái dead-backup; canonical là 135/136 |

## 4. Cách giải quyết xung đột

1. **Trùng số module:** dải số đã phân (bảng §1) là luật — đội nào lấy nhầm số ngoài dải thì đổi số trước khi merge, không merge đè.
2. **Cùng sửa 1 file chia sẻ:** lấy bản mới nhất theo thứ tự merge (§2); đội sửa sau rebase trên bản đã merge, không lấy lại bản baseline. Chỉ 3 file ở §3 được sửa chung; file khác đội nào sửa thì đội đó chịu trách nhiệm diff.
3. **Trùng tính năng (2 implementation):** lấy 1 — ưu tiên vòng chuyên trách (aigen > master dự phòng 309/310, 313/314; videomocap 169/170 > viết registry mới; 109 > viết writer mới). Bản bỏ đi xóa khỏi loader, không để 2 bản cùng chạy.
4. **Xung đột tab/pane id:** tab mới dùng `data-t` riêng (`exportpreset`, `aistudio`, …); pane `id="p-<t>"`; kiểm trùng bằng grep `dataset.t =` trước merge.
5. **Xung đột `window.BVHAPP.<KEY>`:** key đăng ký duy nhất theo bảng doc 13 §4; trùng key → đội sau đổi key + sửa UI gọi tới nó.
6. **CSS/layout:** layout round là chủ duy nhất của `00_shell.css`; vòng khác chỉ thêm tab/pane bằng JS mount + inline style cho dialog (như 308). Mâu thuẫn class/id → theo danh sách layout giao.

## 5. Thứ tự ưu tiên triển khai (§27) — đối chiếu trạng thái

Text-to-Motion (113 ✅ lõi) → Video-to-Motion (videomocap ✅ code, **chưa nối loader**) → AutoPose (149 ✅) → AutoKeyframe (155 ⚠️ lõi) → Inbetweening (⚠️ aigen chưa giao / dự phòng 313/314) → Motion Repair (129 ✅ engine + 301/302 staged flow pending) → AutoPhysics (98/111 ✅ phân tích gần đúng) → Retargeting (98 ✅ + 181 ⚠️ chưa nối) → Batch (❌ 303/304 mới) → Python QA (testlab ✅ khung + T17/T20 chờ nối) → FBX/GLB Export (109 ✅ + fix FPS chưa nối + preset 305/306 ✅ vòng này).

**Nút thắt hiện tại không phải engine — mà là nối loader + aigen chưa giao.**

## 6. Roadmap 7 Phase (§26) — đối chiếu trạng thái 2026-12-06

| Phase | Nội dung | Trạng thái |
|---|---|---|
| P1 AI Animation Foundation | AI Core, Model Manager, Text-to-Motion, Motion Import, Motion Preview, Basic Retarget | MỘT PHẦN — 113/115/98/107/135 có; Model Manager + Copilot là 281–284 (mới) |
| P2 AI Motion Capture | Video import, pose estimation, 3D reconstruction, cleanup, FBX/BVH export | MỘT PHẦN — videomocap 161–182 đã build, **chưa nối loader** |
| P3 AI Auto Animation | Auto pose, auto keyframe, inbetweening, variation, transition | MỘT PHẦN — 149/155 có lõi; variation/transition/inbetweening nâng cao thuộc aigen (**chưa giao code**) |
| P4 AI Motion Repair | Frame analyzer, foot sliding detection, balance, repair, before/after | MỘT PHẦN — 129/137/177 có engine; staged flow là 301/302 (mới) |
| P5 AI Combat Studio | Sword combat, combo, weapon trajectory, Hand IK, hit timing metadata | MỘT PHẦN — 159/74 có clip + IK; metadata schema là 291/292 (mới) |
| P6 AI Automation & QA | Python Test Lab, batch, regression, screenshot/video, automated reports | MỘT PHẦN — testlab 201/202 có khung; luật §8/§9 thiếu (M01–M14, thuộc testlab) |
| P7 Production Integration | Blender, FBX, GLB, Three.js, game animation library, production pipeline | MỘT PHẦN — 109/05/03 có; preset manager 305/306 ✅ vòng này + integration plan 311/312 (mới) |

## 7. Tám câu hỏi cần quyết (audit §8) — đề xuất trả lời của Đội 7

> Đây là **đề xuất, không tự quyết thay user**. Parent/user quyết từng câu; quyết xong ghi vào đây + cập nhật doc liên quan.

### Câu 1 — Aigen chưa giao code (0 file): master build lõi §7/§10/§16 ngay (309/310, 313/314) hay chỉ làm interface và chờ aigen?
**Đề xuất:** Chờ aigen **1 nhịp** (tới khi aigen giao báo cáo cuối hoặc parent ấn hạn). Trong lúc chờ, master giữ nguyên 309/310 + 313/314 ở trạng thái **dự phòng đã định nghĩa interface** (tên KEY `TRANSITIONX`/`INBETWEENX`, hợp đồng gọi 103/155 — doc 13 §4) để aigen đăng ký đúng. Nếu aigen quá hạn mà parent chưa gia hạn → bật dự phòng master, build tối thiểu: transition có pose/root/velocity/contact matching + quality score; inbetweening có gap filling + curve prediction + adaptive keyframe. **Không build 2 implementation** — khi aigen giao thì lấy aigen, bỏ dự phòng.
**CẬP NHẬT MERGE 2026-12-06: aigen ĐÃ giao (241–254, có transition 249) → 309/310 BỎ theo quyết, không bật dự phòng transition. 313/314 (inbetweening) + 315/316 vẫn chưa build, giữ số.**

### Câu 2 — Ai nối loader videomocap? 20 module 161–182 + fix `05_fbx.js` chưa nối — videomocap tự nối trong vòng mình hay đội merge (master) nối?
**Đề xuất:** **Videomocap tự nối trong vòng mình** (thêm 20 entry loader + báo cáo cuối BAO-CAO-VIDEOMOCAP.md) rồi giao cho đội merge kiểm lại. Lý do: chỉ videomocap biết rõ thứ tự phụ thuộc nội bộ 20 module + đã đo node --check 20/20. Đội merge (master) chỉ kiểm `loaded/total` + `missing: []` + chạy lại harness, không tự đoán thứ tự nạp. Nếu videomocap không nối được thì đội merge nối theo thứ tự số tăng dần (161→182) và ghi rõ trong báo cáo merge.

### Câu 3 — 163/164 (action recognition 28 loại + segmentation) và 183/184 (FastAPI service Python): có làm không, hay ghi chính thức NOT SUPPORTED?
**Đề xuất:** **163/164: làm ở vòng videomocap sau** (giữ số, ghi PENDING trong audit videomocap — action recognition là mảng thiếu lớn nhất của §4, không nên ghi NOT SUPPORTED vĩnh viễn khi chưa thử MediaPipe Gesture Recognizer qua CDN). **183/184 FastAPI: ghi chính thức NOT SUPPORTED** — đi ngược thiết kế trang tĩnh (không server, audit §24: "KHÔNG có FastAPI/OpenCV/server — đúng thiết kế trang tĩnh"). Python chỉ làm script kiểm/Blender + Pyodide trong trình duyệt; nếu sau này cần server thì đó là dự án riêng, không nhét vào CaRong.html.

### Câu 4 — Combat metadata lưu dạng nào?
**Đề xuất:** **File JSON riêng kèm FBX/GLB** (không nhét event tùy chỉnh vào FBX) — đúng như audit đề xuất. Lý do: FBX/GLB không tự hỗ trợ event tùy chỉnh (đã ghi trong doc 12 §4); JSON riêng đọc được bởi mọi engine + pipeline kiểm được mà không cần mở file nhị phân; schema 291/292 định nghĩa 1 lần, dùng chung cho mọi clip (Animation ID, duration, startup/active/recovery frames, root motion, hitbox, weapon trail, event, combo next state, cancel window, damage event timing). Cần user duyệt schema trước khi 291/292 khóa định dạng (không đổi format sau khi clip đã giao).

### Câu 5 — "AI Learning" §21 lưu ở đâu?
**Đề xuất:** **Profile riêng trong project bundle (179) + localStorage** (key riêng theo nhân vật/projectId), **không đụng clip đã duyệt, không training gốc**. Cụ thể: `MOTIONPROFILE` (289/290) lưu profile (tham số đo được: tỉ lệ, tốc độ đi-chạy, chiều cao nhảy, combat style…) + pose mẫu + motion library tham chiếu; learning = ghi thêm/cập nhật profile riêng khi user duyệt animation mới, kèm `approvedBy` + thời gian; **cấm** tự ghi đè dữ liệu training gốc và cấm sửa clip đã duyệt. Cần user duyệt trước khi 289/290 implement (vì liên quan dữ liệu user).

### Câu 6 — Three.js runtime thật: giữ viewport WebGL2 tự viết + QA harness 171/172 ngoài trang, hay yêu cầu viewport Three.js thật?
**Đề xuất:** **Giữ viewport WebGL2 tự viết + QA harness 171/172 ngoài trang.** Lý do: đổi sang `AnimationMixer`/`GLTFLoader` thật là rủi ro phá toàn bộ render (audit §24 — viewport hiện 0 AnimationMixer, 0 GLTFLoader; toàn bộ skeleton overlay/trajectory/ghost/contact viz viết tay trên renderer riêng). T24 (phát animation trong Three.js) định nghĩa lại: kiểm bằng harness 171/172 ngoài trang (đọc GLB bằng Three.js thật + phát bằng AnimationMixer) thay vì đổi viewport. Chỉ xem xét viewport Three.js thật khi có vòng riêng + ngân sách test hồi quy đầy đủ.

### Câu 7 — Ai merge `CaRong.html` cuối cùng?
**Đề xuất:** **1 đội merge duy nhất — master (Đội 7 / đội master tiếp theo)** — sau khi cả 4 vòng giao báo cáo cuối + diff riêng. Không merge bằng copy nguyên file (mỗi vòng chỉ lấy phần diff của mình, theo §2–§3). Đội merge chịu trách nhiệm: loader cuối đúng thứ tự số, `loaded/total` + `missing: []`, `node --check` toàn bộ file mới, chạy harness từng vòng, báo cáo merge riêng. Nếu master chưa đủ người thì parent chỉ định 1 người merge tay, không để 2 người cùng sửa `CaRong.html`.

### Câu 8 — Layout giao khi nào? 307/308 cần danh sách id/class tab layout đổi — layout chưa giao gì nên master chưa viết được phần này cho tới khi layout giao.
**Đề xuất:** **Layout giao diff riêng + danh sách id/class đổi trước, rồi master mới sửa 307/308 theo.** Trong lúc chờ, 307/308 viết theo id/class **hiện tại** (đã đo: `#tabs`, `button[data-t]`, `#p-<t>`, `#crLeft`, `#crBottom`, `.cr-bottom`) và **không sửa CSS** — nên trang vẫn chạy đúng dù layout chưa giao. Khi layout giao: (1) merge CSS trước (bước 1, §2); (2) master đối chiếu danh sách id/class đổi, sửa 307/308 (chỉ bảng `LAYOUT` + `GOTO`, không sửa logic) trong 1 patch nhỏ + kiểm lại trên 390×844. Nếu layout đổi nhiều tới mức 307/308 phải viết lại phần mount thì đó là 1 vòng fix riêng, không nhét vào merge.
**CẬP NHẬT MERGE 2026-12-06: Layout ĐÃ giao — bản base của merge này chính là `carong-layout` (xem ghi chú merge ở đầu file). Việc đối chiếu id/class đổi cho 307/308 + 175/176 vẫn cần làm ở vòng sau (danh sách đổi chưa kèm theo bản layout giao).**
