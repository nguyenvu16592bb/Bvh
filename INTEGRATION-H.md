# INTEGRATION-H — Nhóm test mới AN: Skeleton AI · đặt khớp theo hình học (Đội H, v8)

- Repo: Bvh, vòng v8-import. **KHÔNG đẩy GitHub.**
- File sửa duy nhất: `src/11_tests.js` (dòng header nhóm AN, hàm `runAN`, dispatch sau `runAI`).
  Không sửa `src/56_skelai.js` (đội F), `src/57_ui_skelai.js` (đội G) hay file khác.
- `node --check src/11_tests.js`: OK.
- Build hiện tại (chưa có AN): `bvh.html` md5 `8a63c271…`, 802 hàng — 763 PASS / 9 WARN / 0 FAIL / 30 INFO, điểm 99.

## 1. Danh sách hàng AN (9 hàng) + ngưỡng

Nhóm `AN` = "Skeleton AI · đặt khớp theo hình học". Đối tượng: (a) hòa thượng mẫu
`MONK_GLB_B64` qua `A.monkScene()` + `SKELAI.stripRig`; (b) mẫu tổng hợp
`chibi25`, `monk` qua `RIG.build(RIG.defaults(kind),'mixamo',true)` + `stripRig`.
Nếu `MONK_GLB_B64` không có, 6 hàng (a) báo INFO "chưa có nhân vật chuẩn", không FAIL giả.

| # | Hàng | Ngưỡng |
|---|------|--------|
| 1 | Hòa thượng · tay–thân: clearance tay ≥ 10 mm | FAIL clearance < 0 mm (trong capsule thân), WARN 0–10 mm, PASS ≥ 10 mm. Ghi mm từng tay + cờ `inside`. |
| 2 | Hòa thượng · trục chân: gối lệch ≤ 15 mm, cổ chân \|Δx\| ≤ 15 mm, gối không lùi > 5 mm | Gối lệch / cổ chân \|Δx\|: PASS ≤ 15, WARN 15–25, FAIL > 25 mm. Gối lùi sau đường thẳng: FAIL < −5 mm, WARN −5–0 mm. Ghi mm từng chân + độ lệch gối. |
| 3 | Hòa thượng · bàn chân hướng trước trong ±30° so với +Z | PASS \|góc\| ≤ 30°, FAIL > 30°. Ghi độ từng chân. |
| 4 | Mẫu chibi25 · tay–thân + trục chân | Gộp toàn bộ ngưỡng trên, 1 hàng. |
| 5 | Mẫu monk · tay–thân + trục chân | Gộp toàn bộ ngưỡng trên, 1 hàng. |
| 6 | Hòa thượng · cổng chặn chốt: commit không forceLow bị chặn, preview không bị xóa | `commit(bare,{})` phải trả `{ok:false, blocked:true}`, `lowJoints` không rỗng, mọi `conf < 50`, có ít nhất 1 khớp tay/chân, và `SKELAI.getPreview()` vẫn còn sau khi bị chặn. |
| 7 | Hòa thượng · xác nhận từng khớp rồi chốt được (≥ 20 khớp) | `commit(bare,{forceLow: <toàn bộ tên khớp chặn>})` → `ok:true`, `joints ≥ 20`. |
| 8 | Hòa thượng · báo cáo sai số sau chốt khớp measurePlacement độc lập (≤ 0,1 mm) | `res.jointErrors` có đủ `handBody` (≥ 2) + `legAxis` (≥ 2) + `jointSurface` (≥ 1), số đo bằng mm, khớp với `measurePlacement` tính độc lập trên scene đã chốt (vị trí khớp từ `SK.worldRest`) với chênh tối đa ≤ 0,1 mm. |
| 9 | Skeleton AI · đặt khớp theo hình học · TỔNG | FAIL nếu có bất kỳ hàng AN nào FAIL (INFO không tính), ngược lại PASS. |

## 2. Bằng chứng FAIL-trước (bản cũ, 56 gốc — chưa có API đội F)

Cách chứng minh (a): copy cây v8-import sang `~/workspace/.shot-v8/skelai-before/`
(giữ nguyên `src/56_skelai.js` gốc, md5 `3b206492…`, + `src/11_tests.js` mới),
build riêng ở đó bằng `build.py` của bản copy (bvh.html md5 `572bf91d…`),
chạy probe `~/workspace/.shot-v8/run_probe.js` → `result-an-before.json`.
**KHÔNG build đè lên `~/workspace/Bvh/v8-import/bvh.html`.**

Kết quả probe bản copy: **811 hàng — 764 PASS / 9 WARN / 8 FAIL / 30 INFO, điểm 98, 0 pageerror.**
Nhóm AN: **9 hàng — 1 PASS / 0 WARN / 8 FAIL / 0 INFO.**
8 FAIL toàn bộ thuộc AN, **0 FAIL ngoài nhóm AN**; 9 WARN giữ nguyên như baseline
(G×2, P×2, O×2, H, Q, AB); nhóm AI 34/34 PASS.

8 hàng AN FAIL (verbatim từ probe):

- Tay–thân hòa thượng / trục chân hòa thượng / bàn chân hòa thượng / mẫu chibi25 /
  mẫu monk / báo cáo sai số sau chốt: `chưa có API measurePlacement`.
- Cổng chặn chốt: `không bị chặn — commit ok 27 khớp`.
- TỔNG: `1 PASS / 0 WARN / 7 FAIL`.

1 hàng AN PASS trên bản cũ (đúng dự kiến — đường chốt thành công vốn đã chạy):
xác nhận từng khớp rồi chốt được: commit với `forceLow` vẫn `ok:true`, 27 khớp.

### Số đo hình học độc lập trên bản cũ (cách b, script `~/workspace/.shot-v8/measure_old.js` → `measure-old.json`)

Đo trực tiếp từ `SKELAI.preview` (vị trí khớp cũ) + `RIG.analyze`, định nghĩa độc lập:
clearance tay = khoảng cách khớp tay tới đoạn Hips→Neck trừ bán kính thân
(`torsoHalf`); gối lệch = khoảng cách gối tới đường thẳng hông→cổ chân;
cổ chân |Δx| = |x_cổ chân − x_gối|; gối lùi = z_gối − z_điểm gần nhất trên đường
hông–cổ chân; hướng bàn chân = góc (mặt XZ) của vector Foot→ToeBase so với +Z.

| Đối tượng | Tay L / R (mm) | Gối lệch L / R (mm) | Cổ chân \|Δx\| L / R (mm) | Gối lùi L / R (mm) | Bàn chân L / R (°) |
|---|---|---|---|---|---|
| Hòa thượng (H = 1,998 m, torsoHalf = 466,5 mm) | **+368,9 / +329,6** | **34,0 / 34,0 → FAIL (> 25)** | 7,0 / 7,0 | +33,8 / +33,8 (không lùi) | −2 / +2 |
| Mẫu chibi25 (H = 0,999 m) | +100,0 / +94,9 | 11,4 / 11,4 | 5,8 / 5,8 | +6,4 / +6,4 | +10,2 / −10,2 |
| Mẫu monk (H = 0,999 m) | +188,9 / +188,6 | 8,4 / 8,4 | 5,5 / 5,5 | +8,1 / +8,1 | −11,5 / +11,5 |

Kết luận từ số đo độc lập:

- **Lỗi cũ bắt được thật: trục chân hòa thượng lệch 34,0 mm cả 2 gối** (ngưỡng FAIL
  > 25 mm) — khớp với báo cáo "chân trái lệch vẹo". Hai mẫu tổng hợp đều PASS hết
  các ngưỡng (nên sau khi đội F tích hợp API, hàng 4–5 được kỳ vọng PASS ngay).
- **Tay trái đè vào thân CHƯA tái hiện được bằng phép đo capsule này:** clearance tay
  hòa thượng +368,9 / +329,6 mm (đều PASS). Lưu ý: `torsoHalf` hòa thượng rất lớn
  (466,5 mm — áo choàng), và tay cách trục thân 835,4 / 796,2 mm. Khả năng: (1) lỗi
  nhìn thấy là tay đè vào **vạt áo choàng / tay áo**, không phải capsule thân;
  (2) lỗi chỉ xuất hiện sau khi chốt + gắn da hoặc ở clip cụ thể, không phải ở vị
  trí preview; (3) `measurePlacement` của đội F đo tới **bề mặt mesh thật** sẽ cho
  số khác phép xấp xỉ capsule này. Đề nghị đội F định nghĩa clearance theo bề mặt
  mesh (không phải capsule), và điều phối viên kiểm lại bằng mắt trên bản mới.
  Ngoài ra tay L xa trục hơn tay R 39,2 mm (835,4 so với 796,2 mm) — không đối xứng
  hoàn toàn dù đã cân đối xứng.
- Cổng chặn cũ: `commit(bare,{})` → `ok:true`, 27 khớp, `blocked:false`,
  `hasJointErrors:false`. Khớp thấp của hòa thượng (từ preview): 8 khớp —
  LeftHand 5%, LeftHandEnd 0%, LeftUpLeg 35%, LeftLeg 10%, RightHand 5%,
  RightHandEnd 0%, RightUpLeg 35%, RightLeg 10% — đúng các tên khớp tay/chân mà
  hàng cổng chặn yêu cầu liệt kê.

## 3. PASS-sau (sau khi đội F sửa) — CHƯA ĐO

Đội F chưa tích hợp API nên chưa có số PASS-sau. Sau khi đội F sửa + điều phối viên
build lại bản tích hợp, chạy lại probe đầy đủ và đối chiếu:

- Kỳ vọng theo số đo độc lập: hàng 4–5 (mẫu tổng hợp) PASS ngay; hàng 1, 3 (tay,
  bàn chân hòa thượng) PASS; **hàng 2 (trục chân hòa thượng) chỉ PASS khi đội F
  sửa cả vị trí đặt gối** (hiện 34,0 mm > 25 mm) — tích hợp API thôi chưa đủ.
- Hàng 6–8 PASS khi cổng `forceLow` + `res.jointErrors` làm đúng hợp đồng.
- Tổng kỳ vọng: 811 hàng, 0 FAIL ngoài AN, AN 9/9 PASS (WARN cho phép theo ngưỡng).

## 4. Chênh lệch API so với hợp đồng đội F (bản 56 hiện tại)

- `SKELAI.measurePlacement`: **CHƯA CÓ** (`typeof === 'function'` → false).
- `SKELAI.commit(sc, {forceLow})`: **CHƯA CÓ cổng chặn** — `commit` bỏ qua
  `opts.forceLow`, luôn `ok:true`; không trả `blocked`, không giữ preview khi chặn.
  (Result hiện tại có `lowJoints` dạng mảng tên — chưa phải dạng
  `[{name, conf, part}]` mà hợp đồng yêu cầu cho trường hợp bị chặn.)
- `res.jointErrors`: **CHƯA CÓ**.
- `SKELAI.preview(sc, {})` / `SKELAI.stripRig(sc)` / `SKELAI.getPreview()` /
  `SKELAI.undo()`: **CÓ**, khớp hợp đồng — test dùng đúng các API này.
- Giả định test đưa ra (cần đội F xác nhận): `measurePlacement(sc, positions)` nhận
  `positions` là **Map tên canon → [x, y, z]** (đúng dạng `plan.positions` của
  `preview`); test cũng truyền Map tương tự cho scene đã chốt (vị trí từ
  `SK.worldRest`, key = `node.canon`). Nếu đội F nhận object thường thay vì Map,
  test vẫn chạy được nhờ `toMap` ở phía gọi preview, nhưng phía đo độc lập trên
  scene đã chốt sẽ cần khớp lại.
- `lowJoints` trong kết quả chặn: test chấp nhận cả tên canon (`LeftHand`,
  `LeftUpLeg`…) — khớp với `plan.lowJoints` hiện tại.

## 5. Tổng hàng / PASS trước–sau

| | Tổng | PASS | WARN | FAIL | INFO | Điểm |
|---|---|---|---|---|---|---|
| Trước (build 8a63c271, chưa có AN) | 802 | 763 | 9 | 0 | 30 | 99 |
| Sau khi thêm AN, bản copy 56 gốc (probe) | 811 | 764 | 9 | 8 (toàn AN) | 30 | 98 |
| Sau khi đội F sửa + build lại (chưa đo) | 811 (kỳ vọng) | 811 − WARN/INFO (kỳ vọng) | 9 | 0 (kỳ vọng) | 30 | — |

## 6. Lỗi còn lại / việc cho điều phối viên

1. **Đội F chưa tích hợp**: `measurePlacement`, cổng `forceLow`, `res.jointErrors`
   (xem §4). Đây là nguyên nhân toàn bộ 8 FAIL AN hiện tại.
2. **Trục chân hòa thượng lệch 34,0 mm** — cần đội F sửa vị trí đặt gối (không chỉ
   thêm API đo), nếu không hàng AN-2 vẫn FAIL sau tích hợp.
3. **Tay trái đè vào thân chưa tái hiện bằng đo capsule** — cần đội F đo clearance
   theo bề mặt mesh thật và/hoặc kiểm bằng mắt; xem §2.
4. Chưa thêm option lọc `AN` vào dropdown `#tFilter` trong `src/00_shell.html`
   (nằm ngoài phạm vi "chỉ sửa `src/11_tests.js`" của đội H) — các hàng AN vẫn hiện
   khi lọc "Tất cả". Điều phối viên giao cho đội sở hữu shell nếu cần.
5. Sau khi đội F sửa: build lại bản tích hợp, chạy lại probe đầy đủ, cập nhật §3
   của file này với số PASS-sau thật.

## 7. Tài liệu / bản sao phục vụ đối chiếu

- `src/11_tests.js` (đã sửa): header nhóm AN, `runAN` (~dòng 963), dispatch sau
  `runAI` (~dòng 1271).
- `~/workspace/.shot-v8/skelai-before/` — cây copy v8-import (56 gốc + 11_tests mới),
  build riêng `bvh.html` md5 `572bf91d…`.
- `~/workspace/.shot-v8/result-an-before.json` — kết quả probe đầy đủ trên bản copy.
- `~/workspace/.shot-v8/measure-old.json` + `~/workspace/.shot-v8/measure_old.js` —
  số đo hình học độc lập trên bản cũ.
