# INTEGRATION-D.md — Đội D (v8): Snapshot (ảnh tham chiếu + snapshot trạng thái rig)

File đội D tạo mới (duy nhất 3 file, không sửa file nào khác):
- `src/65_snapshot.js` (23.606 B) — global `SNAPSHOT`: logic ảnh tham chiếu + snapshot rig JSON + `runTests` nhóm AM.
- `src/66_ui_snapshot.js` (8.455 B) — tab + pane "Snapshot" (tự tạo bằng JS, mẫu `37_ui_import.js`).
- `INTEGRATION-D.md` (file này).

Base: copy cây v7 đã đẩy, head repo `154d1f29`. Không đẩy GitHub. Không sửa cây v6/v7/repo.

## Ghi chú về tên gọi "snaptshot"

User gõ "snaptshot" không rõ nghĩa chính xác. Đội làm **cả 2 nghĩa hợp lý nhất**, ghi rõ ở đây:
- (a) **ảnh tham chiếu** (reference image) đè lên viewport để đối chiếu dáng;
- (b) **snapshot trạng thái rig** — file JSON `.rigsnapshot.json` lưu / mở lại xương + tư thế.

Nếu user ý khác (ví dụ file snapshot của tool khác) thì vòng sau làm thêm. Module này **không bịa thêm định dạng file snapshot lạ**.

---

## (a) Ảnh tham chiếu đè lên viewport — dùng thẻ `<img>` phủ trên canvas, KHÔNG sửa render

Tên thật đã kiểm tra trong code:
- Canvas viewport: `<canvas id="gl">` — `src/00_shell.html` dòng 120, nằm trong `<div class="vp">` (cùng dòng 120).
- CSS thật: `src/00_shell.html` dòng 19: `.vp{position:relative;min-height:0;min-width:0}` — đã `position:relative` sẵn nên `<img>` absolute bên trong sẽ căn theo đúng khung viewport, **không cần thêm CSS**.
- `src/08_render.js`: `VIEW.init(canvas)` nhận canvas `#gl` (gọi từ `12_ui.js`: `VIEW.init($('gl'))`); hàm vẽ là `VIEW.draw()` / `VIEW.drawWith(o)`; chụp canvas ra PNG là `VIEW.snapshot()` (`cv.toDataURL`) và `CAP.frame()` trong `18_capture.js`.

Cách đội D làm (trong `65_snapshot.js`, hàm `ensureOverlayEl()`):
- Tạo `<img id="snapOverlay">` bằng JS, chèn bằng `cv.parentNode.insertBefore(el, cv.nextSibling)` — tức **ngay sau canvas `#gl`, trước các thanh công cụ** (`.tb`, `.modes`, `.camv` là các thẻ sau trong `.vp`).
- Style: `position:absolute; left/top theo %; transform: translate(-50%,-50%) scaleX(flip?-1:1); width: (scale*100)% (theo chiều rộng viewport); height:auto; opacity: 0–1; z-index:0; pointer-events:none` mặc định.
- Vì `<img>` đứng **trước** `.tb`/`.modes`/`.camv` trong DOM và các thanh này cũng là phần tử position nên chúng vẫn vẽ phía trên và bấm được; `pointer-events:none` mặc định nên **không chặn kéo xoay viewport**. Chỉ khi người dùng bật ô "Kéo được ảnh" (`overlay.interactive = true`) thì `pointer-events` mới thành `auto` để kéo ảnh bằng pointer events trên chính `<img>` (pointerdown/move/up trong `ensureOverlayEl()`, cập nhật `overlay.x/y` theo % khung `.vp`).
- **Không cần hook vào bất kỳ hàm vẽ/render nào** của `08_render.js` (`draw`, `drawWith`, `snapshot`, `controls` đều không đổi). Overlay là DOM thuần, vẽ lại WebGL không ảnh hưởng tới nó. Cũng không dùng `CAP.frame()`/`VIEW.snapshot()` cho ảnh tham chiếu (ảnh này do người dùng nạp vào, không phải ảnh chụp từ canvas).
- Ảnh đọc bằng `FileReader.readAsDataURL` → downscale bằng canvas về tối đa **1024 px cạnh dài** (`fitSize`, `downscaleDataURL`) rồi mới hiện; ảnh hỏng / không phải ảnh → lỗi tiếng Việt (`readImageFile`).
- **Không lưu ảnh/binary vào localStorage.** Chỉ lưu cài đặt nhỏ vào key `bvh-snapshot-v1`: `{opacity, scale, flip, x, y, enabled, interactive}`.

## (b) Nối `SNAPSHOT.runTests` vào `src/11_tests.js` (nhóm AM)

Chỉ sửa `src/11_tests.js`, 2 chỗ:

1. Header comment — thêm 1 dòng sau dòng 25 (`AI. Skeleton Auto Gen AI`):
```
   AM. Snapshot (Đội D, v8): ảnh tham chiếu + snapshot trạng thái rig
```

2. Trong `runAll()` — thêm ngay sau dòng 1053 (dòng `try { await runAI(rows); } ...`):
```js
    try { await SNAPSHOT.runTests(rows, row); } catch (e) { rows.push(row('AM', 'Bộ kiểm thử Snapshot lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

Giải thích:
- `SNAPSHOT` là `const` global (khai báo ở `65_snapshot.js`, giống `ARMS`, `PARTS`, `HAND2`…) nên `runAll` gọi trực tiếp được, không cần qua `BVHAPP`.
- `runTests(rows, row)` là `async`, tự push 5 hàng nhóm `AM` (giống mẫu `ARMS.runTests` / `PARTS.runTests`).
- `65_snapshot.js` tự gắn `window.BVHAPP.SNAPSHOT = SNAPSHOT` ở cuối file (mẫu `20_arms.js` dòng 209: `if (window.BVHAPP) window.BVHAPP.ARMS = ARMS`) để `66_ui_snapshot.js` dùng — **không cần sửa `12_ui.js`**: `BVHAPP` đã được tạo trong `12_ui.js` và chạy trước file 65 theo thứ tự `build.py` nối file theo tên.
- Chưa nối vào `runAll` trong vòng này nên tổng baseline v7 (768 hàng: 729 PASS / 9 WARN / 0 FAIL / 30 INFO) chưa đổi; sau khi nối sẽ thành **773 hàng**.

## (c) KHÔNG cần sửa file nào khác

- `00_shell.html`: không sửa — tab + pane do `66_ui_snapshot.js` tự tạo (nút tab `data-t="snapshot"`, pane `id="p-snapshot"`, chèn trước nút `help`). Tùy chọn, không bắt buộc: thêm `<option value="AM">AM · Snapshot</option>` vào `#tFilter` trong tab Kiểm thử để lọc riêng nhóm AM (mặc định "Tất cả" vẫn hiện hàng AM).
- `08_render.js`, `10_pose.js`, `12_ui.js`, `18_capture.js`: không sửa.
- `build.py`: không sửa — đã tự nối `65_*`/`66_*` theo tên file; đã kiểm: `bvh.html` mới (4.604 KB) chứa chuỗi `SNAPSHOT` (13 lần).

## Định dạng file snapshot rig (`.rigsnapshot.json`) — đã chốt trong code

```json
{ "version": 1, "at": "<ISO>", "rigName": "<tên rig>", "rigType": "<sc.source: builtin|glb|fbx|bvh>",
  "heightM": 2.0,
  "joints": [ { "name": "<tên xương>", "parent": "<tên xương cha hoặc null>",
                "t": [x,y,z], "r": [x,y,z,w], "s": [x,y,z] } ],
  "pose": { "<tên xương>": [x,y,z,w] },
  "settings": { "overlay": { "opacity": 0.55, "scale": 0.8, "flip": false, "enabled": false } } }
```

- `joints[]`: lấy từ `sc.joints` (chỉ xương khớp, không gồm node lá/end); `t/r/s` là **tư thế nghỉ cục bộ** của node (`sc.nodes[j].t/r/s`).
- `pose{}`: **quaternion cục bộ** `[x,y,z,w]` của từng xương tại thời điểm lưu (lấy từ `POSE.sample(sc, S.anim, S.frame)` nếu đang có clip, ngược lại `POSE.fromRest(sc)`). Lúc mở, loader chấp nhận cả mảng Euler **độ** XYZ dài 3 (`M.eulerToM3` dùng độ).
- Ngữ nghĩa khớp theo **tên xương**:
  - **Thiếu** = rig hiện tại có mà snapshot không có → cảnh báo, liệt kê tên, không crash; tư thế của các khớp còn lại vẫn khôi phục.
  - **Thừa** = snapshot có mà rig hiện tại không có → bỏ qua, có báo trong `report.extraJoints`.
- `loadState(data, opts)`: `opts.restoreRest` mặc định `true` — khôi phục cả `t/r/s` lúc nghỉ theo tên rồi tính lại `sc.ibm = sc.joints.map(j => M.m4inv(SK.worldRest(sc)[j]))`. Áp lên app: tạo clip 1 frame tên `Snapshot <at>`, gán `S.anim` / `S.frame = 0` / `S.activeClip = -1`, **không sửa clip sẵn có**; vòng lặp vẽ (`tick` trong `12_ui.js`) tự đặt tư thế này lên viewport. Truyền `opts.pose` để ghi vào đối tượng POSE thay vì áp lên app (đường dùng trong test).
- Lỗi: JSON hỏng / sai version / thiếu `joints`/`pose` → `Error` tiếng Việt bắt đầu bằng `File này không phải snapshot rig (.rigsnapshot.json): …`.

## Kiểm thử nhóm AM (đã chạy, chưa nối vào `runAll`)

Chạy bằng harness Node với GLB hòa thượng thật (`assets/hoathuong2.glb`, 33 xương, 4 clip) — **5/5 PASS**:

| # | Hàng kiểm | Kết quả |
|---|-----------|---------|
| 1 | Snapshot rig khứ hồi (hòa thượng): đủ khớp, góc xoay từng khớp sai < 0,001 rad | PASS — 33/33 khớp · lệch lớn nhất 0,0000 mrad |
| 2 | Snapshot thiếu 1 xương: cảnh báo đúng tên, khớp còn lại vẫn khôi phục | PASS — thiếu: `mixamorig:Head` · lệch khớp còn lại 0,0000 mrad |
| 3 | JSON không phải snapshot rig → báo lỗi tiếng Việt | PASS — đã báo lỗi cả 2 trường hợp (thiếu trường / không phải JSON) |
| 4 | Ảnh tham chiếu: decode data URL PNG 1×1 đọc được kích thước 1×1 | PASS — 1×1 |
| 5 | Ảnh tham chiếu: downscale 2000×1000 → ≤1024 giữ đúng tỉ lệ | PASS — 2000×1000 → 1024×512 · 800×600 giữ nguyên · 100×3000 → 34×1024 |

Kiểm thêm bằng harness DOM giả lập: tab "Snapshot" + pane tạo đúng, đủ 2 mục (Ảnh tham chiếu / Snapshot trạng thái rig); bấm "Lưu snapshot rig" thật ra file `hoathuong_chuan.rigsnapshot.json` — 33 xương / 33 khớp có tư thế; nút lật ngang + thanh độ mờ/tỉ lệ đổi đúng state; localStorage chỉ chứa cài đặt nhỏ, không có data URL ảnh.

## Lỗi / việc còn lại

- **Chưa kiểm trên trình duyệt thật / điện thoại thật**: overlay `<img>` (kéo-thả, pointer-events), FileReader ảnh thật, và tải file `.rigsnapshot.json` mới chỉ kiểm bằng harness Node + DOM giả lập. Cần mở `bvh.html` trên trình duyệt thật để bấm thử.
- **Chưa nối `runTests` vào `runAll`** (chờ làm theo mục (b) ở trên — 2 dòng trong `11_tests.js`).
- `loadState` khi `restoreRest=true` đổi `t/r/s` lúc nghỉ của rig hiện tại: các clip sẵn có vẫn giữ nguyên góc xoay cục bộ nhưng vị trí thế giới có thể đổi theo xương nghỉ mới — đây là hành vi có chủ ý của "khôi phục trạng thái rig", UI có ô chọn "Khôi phục cả vị trí xương lúc nghỉ" để tắt.
