# INTEGRATION-T — Tay áo bị lẫn vào thân: gán lại weight tay áo theo xương tay (vòng v8, Đội T)

- Base: cây v7 đã đẩy + vòng import v8 (build `bvh.html` md5 `2526b6a7…` lúc nhận việc; **lưu ý: bản build chung đã được build lại lúc ~05:45 UTC (≈12:45 +07) thành md5 `1ab67ad7…` (5.174.631 B) do một vòng tích hợp khác — không chứa sửa đổi của Đội T; điều phối viên build lại sau khi gộp**).
- File sửa: **chỉ `src/42_aifix.js`** (thêm loại lỗi thứ 7 + fixer + đo chức năng; KHÔNG đụng 6 fixer cũ, không đổi ngưỡng cũ). **Không sửa** `src/43_ui_aifix.js`, `src/11_tests.js`, `src/22_parts.js`, `src/44_monkfix.js`, `src/09_rig.js`, repo, cây v6/v7.
- KHÔNG đẩy GitHub. Kiểm cú pháp: `node --check src/42_aifix.js` OK.
- Build kiểm thử riêng trong `~/workspace/.shot-v8/t-build/` (chạy `build.py` ở đó — KHÔNG chạy trong thư mục chung): `bvh.html` md5 `cc296c2a…` (5.092 KB, build từ `src/` hiện tại, đã gồm sửa đổi của các đội khác tới lúc build).
- **Build kiểm cuối (code cuối, đã gỡ tiêm lỗi tay áo — xem mục 2): `~/workspace/.shot-v8/t-build2/bvh.html` md5 `c41c75b0…` (5.144 KB, 27.041 dòng), build từ `src/` tại thời điểm ~07:1x UTC. Baseline đối chiếu: `~/workspace/.shot-v8/t-base2/bvh.html` md5 `9f1a84a2…` (5.129 KB, 26.818 dòng) — cùng `src/` đó nhưng `42_aifix.js` gốc (trích từ build chung, 38.001 B, không chứa "sleeve"); `diff -rq` hai cây `src/` chỉ khác đúng file 42. Bản gốc 42 giữ tại `~/workspace/.shot-v8/t-base2/src/42_aifix.js`.**
- Kiểm bằng trình duyệt thật (Chromium 1255 + `--enable-unsafe-swiftshader`, `file://…/bvh.html`), 0 pageerror ở mọi probe đo số (xem mục 3–4). Probe: `~/workspace/.shot-v8/t-probe-*.js`, kết quả JSON cùng thư mục (`t-before.json`, `t-deep*.json`, `t-lift-before.json`, `t-lift2-before.json`, `t-after.json`, `t-measure.json`).

## 1. Xác định vùng tay áo + đo TRƯỚC

**Nhân vật mẫu `assets/hoathuong2.glb` (hòa thượng chuẩn): 1 mesh Body duy nhất, 14.948 đỉnh, 33 khớp, cao 1.997,8 mm — tay áo KHÔNG phải mesh riêng.** Vùng tay áo xác định bằng HÌNH HỌC ở tư thế nghỉ: đỉnh quanh chuỗi xương vai→cánh tay→cẳng tay→cổ tay (`mixamorig:Left/RightShoulder → Left/RightArm → Left/RightForeArm → Left/RightHand`), tư thế nghỉ là T-pose (tay ngang, y ≈ 1.076 m). `s` = vị trí dọc chuỗi (0 = khớp vai, 1 = khớp cánh tay, 2 = khuỷu, 3 = cổ tay); `d` = khoảng cách tới đoạn xương gần nhất.

**Vì sao ngưỡng s ≥ 0,6 và bán kính 0,25·H (≈ 500 mm):**
- Xương thân dùng: `Hips, Spine, Spine1, Spine2, Neck` (đi từ cổ lên tới hông).
- Đỉnh **ăn weight thân** chỉ tồn tại ở s ∈ [0, 1,5]; từ s ≥ 1,5 đo được **0 đỉnh** (bảng 2D s×d, `t-deep2.json`).
- Đỉnh **thân trội** (ngực/vai) nằm trong vùng hình học: 232 đỉnh trong d ≤ 200 mm, tất cả ở **s ≤ 0,59** (226 đỉnh ở s < 0,5) — nên **s < 0,6 bị loại**: không bao giờ cướp nhầm ngực. Trong toàn vùng (s ≥ 0,6, d ≤ 500 mm) có **821 đỉnh thân trội** bị bộ lọc "weight tay trội hơn weight thân" loại ra — bộ lọc này làm việc thật.
- Tay áo là vạt rộng, không phải ống ôm tay: đỉnh tay áo (arm-trội) vươn tới d ≈ 400 mm khỏi chuỗi xương (vạt trước rủ xuống/trước ngực, z tới +0,20 m trong khi chuỗi tay ở z = −0,15 m). Bán kính 0,25·H = 500 mm bao hết đỉnh nhiễm (có 8 đỉnh nhiễm ở d > 400 mm, s 0,5–1).
- Tay áo mẫu: vạt trước ở s 0,7–1,0, d 277–374 mm, weight `LeftShoulder 0,50–0,71 + Spine2 0,12–0,34 + Spine1` — tay áo trước ngực ăn 20–45% weight thân: đúng cơ chế "dính sát/lẫn vào thân" khi tay vung trong Walk.
- Lưu ý (không thuộc phạm vi sửa): xương cánh tay trên của rig này chỉ dài **60 mm** (LeftArm→LeftForeArm), cẳng tay 245 mm, vai→cánh tay 238 mm — khuỷu nằm sát vai, là đặc điểm rig gốc, fixer không đụng tới.

**Bảng TRƯỚC — vùng tay áo (s ∈ [0,6, 3,0], d ≤ 0,25·H, đỉnh weight tay trội):**

| Bên | Đỉnh tay áo | Đỉnh ăn weight thân (> 0,02) | Tổng weight thân đã gỡ | Trung bình / đỉnh | Cao nhất |
|-----|------------|-------------------------------|------------------------|-------------------|----------|
| Trái | 1.972 | **512** | 87,7 | 0,171 | 0,49 |
| Phải | 1.956 | **315** | 47,7 | 0,151 | 0,48 |
| **Tổng** | **3.928** | **827** | **135,4** | — | — |

Chuyển nhiều nhất: `Spine2→LeftArm ×479`, `Spine2→RightArm ×297`, `Hips→LeftArm ×33`, `Hips→RightArm ×16`.

**Đo chức năng TRƯỚC (tay giơ 90° — xoay khớp vai, cả chuỗi tay đi lên; xem mục 2 về cách đo):**

| Bên | Tay áo dịch chuyển (trung vị) | Khớp cánh tay dịch chuyển | Tỉ lệ theo tay | Lag trung vị vs lý tưởng | Lag p90 |
|-----|-------------------------------|---------------------------|-----------------|--------------------------|---------|
| Trái | 277,5 mm | 336,4 mm | 0,82 | **27,4 mm** | 89,8 mm |
| Phải | 365,3 mm | 336,4 mm | 1,09 | **23,0 mm** | 81,8 mm |

Giải thích cách đo (đã thử 2 cách, chọn cách discriminating): giơ tay bằng twoBone (chỉ xoay khớp cánh tay, vai cố định) KHÔNG đo được — đỉnh tay áo trên đoạn vai không thể đi theo dù weight đúng, và khoảng cách tay áo–thân (min/trung vị tới đỉnh thân gần nhất) gần như không đổi trước/sau (trung vị ~100 mm cả trước lẫn sau, vì áo dài vốn rộng) nên **không dùng khoảng cách tới thân làm ngưỡng**. Cách đo chốt: xoay **khớp vai** 90° quanh trục trước (cả chuỗi tay đi lên, đúng chuyển động giơ tay thật) rồi đo **lag** = khoảng cách giữa vị trí thật của đỉnh tay áo và vị trí lý tưởng của nó (weight = kernel tay áo, xem mục 2). Lag đo đúng phần weight thân kéo tay áo về thân. Ngưỡng test: lag trung vị ≤ 10 mm, lag p90 ≤ 20 mm (trước sửa: 27,4/23,0 mm và 89,8/81,8 mm → FAIL; sau sửa: 0/0 mm và 0,2/1,0 mm → PASS).

## 2. Fixer mới trong AIFIX (`src/42_aifix.js`, chỉ thêm mới)

- Loại lỗi thứ 7: `sleeve` — "Tay áo dính thân", `TH.sleeve = { sMin: 0.6, sMax: 3.0, radiusFrac: 0.25, torsoWThr: 0.02, failCount: 100, lagMm: 10, lagP90Mm: 20 }`. `detect()` thêm mục (7): mỗi bên một issue `sleeve:L` / `sleeve:R`, FAIL khi ≥ 100 đỉnh ăn weight thân (> 0,02), WARN khi ≥ 1 đỉnh. Trên hòa thượng: 2 FAIL (512 + 315 đỉnh).
- `AIFIX.sleeveRegion(sc)` — trả vùng tay áo ở tư thế nghỉ `{L:[{mi,v,s,d,wT,wA,wO}], R:[...], torsoDomInside, radius}` (chỉ đọc, không đổi rig).
- `AIFIX.fixSleeveWeights(sc, opts)` — với mỗi đỉnh tay áo có weight thân > 0,02: weight thân → 0; weight tay gán lại bằng **kernel tam giác** dọc chuỗi vai/cánh tay/cẳng tay (khớp s = 0/1/2; s > 2 = thuần cẳng tay; nội suy mượt ở khớp vai/khuỷu, không gãy đột ngột); weight xương khác (không thân, không tay bên này) giữ nguyên; tối đa 4 xương/đỉnh; tổng weight chuẩn hoá = 1. Chỉ đụng đỉnh tay áo nhiễm weight thân — ngoài vùng không đổi weight nào (kiểm ở mục 3: 0 đỉnh ngoài vùng bị đổi). Có hoàn tác qua cơ chế snapshot của AIFIX (fixOne/fixAll đẩy undo trước khi sửa; `fixAll` sửa cả 2 bên trong 1 lần như loại `leak`).
- `AIFIX.measureSleeve(sc, opts)` — đo chức năng tay áo (giơ tay 90° xoay khớp vai; lag vs vị trí lý tưởng tính trên bản sao weight, không đổi `sc`): trả `{sides: {L|R: {nSleeve, nBand, nWithTorsoW, jointDispMm, dispMedianMm, dispRatio, lagMedianMm, lagP90Mm}}, summary}`. Dùng cho hàng test mới (mục 4).
- `report()` liệt kê thêm ngưỡng tay áo; `TYPE_VI` thêm `sleeve` nên bảng UI tự hiện tên loại. **Cố ý KHÔNG tiêm lỗi tay áo vào `AIFIX.injectFaults()`**: hàng test AA hiện tại (`src/11_tests.js` runAA) assert `undone.issuesBack === 5` (5 loại lỗi cũ) — tiêm thêm 1 loại sẽ làm hàng đó FAIL (đo được 6). Tay áo được kiểm bằng probe trực tiếp trên hòa thượng + hàng test AP mới (mục 4), không qua selfCheck-injection.

## 3. Kiểm lại bằng trình duyệt thật (bản build thử `t-build/bvh.html`, md5 `cc296c2a…`)

| Kiểm tra | TRƯỚC | SAU |
|----------|-------|-----|
| `AIFIX.detect()` trên hòa thượng | 6 lỗi (2 FAIL tay áo + 4 WARN cũ) | 4 lỗi (0 FAIL tay áo; 4 WARN cũ còn nguyên) |
| Đỉnh tay áo ăn weight thân (> 0,02) | L 512 / R 315 (tổng 827) | **L 0 / R 0** |
| `fixOne('sleeve:L')` | — | ok, sửa **827 đỉnh** (trái 512 · phải 315), weight thân gỡ tổng 135,4 → 0; detect sau: 0 lỗi tay áo |
| `measureSleeve` lag trung vị (tay giơ 90°) | L 27,4 mm / R 23,0 mm | **L 0 mm / R 0 mm** |
| `measureSleeve` lag p90 | L 89,8 mm / R 81,8 mm | **L 0,2 mm / R 1,0 mm** |
| `measureSleeve` tay áo dịch chuyển (trung vị) | L 277,5 mm / R 365,3 mm | L 325,8 mm / R 386,6 mm (khớp cánh tay dịch 336,4 mm) |
| Weight ngoài vùng tay áo bị đổi | — | **0 đỉnh** (827 đỉnh đổi đều trong vùng) |
| Tổng weight mọi đỉnh = 1 (sai số max) | — | 0 đỉnh lệch > 1e-5; max dev 4,84e-8 |
| `AIFIX.undo()` sau fixOne | — | ok, 2 lỗi tay áo quay lại (`sleeve:L`, `sleeve:R`) |
| `AIFIX.fixAll()` trên hòa thượng | — | sửa 6/6 lỗi, còn 0 lỗi (0 FAIL · 0 WARN) |
| `AIFIX.selfCheck()` (rig preset) | — | **pass: true** — clean rig 0 lỗi; đủ 5 loại cũ phát hiện + sửa hết + hoàn tác đúng; thiếu khớp 1, không tự bịa xương |
| `PARTS.leaks()` sau fixAll | 374 | 0 (do fixer rò weight có sẵn của fixAll, không phải sửa đổi của Đội T) |
| Pageerror / console-error | 0 | 0 |

**Kiểm lại trên code cuối (đã gỡ tiêm lỗi tay áo khỏi `injectFaults()`) — bản build thử `t-build2` (md5 `c41c75b0…`), probe `t-probe-final.js` → `t-final.json`, 0 pageerror:**
- `selfCheck()`: **pass: true**, `injected = [axis, roll, twist, broken, leak]` (chỉ 5 loại cũ), `cleanRigIssues = []`, `afterFix.remaining = []`, `undone.issuesBack = 5` → mô phỏng assert AA (`undone.issuesBack === 5`) **PASS**.
- `runChecks` trên hòa thượng: rigtest score **98 ≥ 90** (20 PASS / 1 WARN / 0 FAIL) → hàng AA "chạy lại kiểm tra trên hòa thượng" PASS.
- `measureSleeve` sau sửa (đo lại trên build mới, probe `t-probe-measure.js` → `t-measure.json`): lag trung vị **0/0 mm**, tay áo dịch chuyển 325,8/386,6 mm; `detectAfter`: 4 lỗi, 0 FAIL, `sleeveLeft = 0`.
- Lưu ý bẫy đã gặp: lần chạy `selfCheck` đầu tiên (trên build `cc296c2a…`, build TRƯỚC khi gỡ tiêm lỗi) cho `undone.issuesBack = 6` — do build thử cũ còn chứa code tiêm lỗi; đã build lại từ `src/` hiện tại và kiểm lại, số trên là số cuối.

Ảnh đối chiếu (chính diện + sau, tay giơ 90° xoay khớp vai + Walk frame 27) — chụp cùng tư thế trước/sau:
- TRƯỚC: `~/workspace/.shot-v8/t-before-front-raised2.png`, `t-before-back-raised2.png`, `t-before-front-walk27.png`, `t-before-back-walk27.png` (bản build chung gốc).
- SAU: `~/workspace/.shot-v8/t-after-front-raised2.png`, `t-after-back-raised2.png`, `t-after-front-walk27.png`, `t-after-back-walk27.png` (bản build thử + `fixSleeveWeights`).
- Ảnh cũ (tay giơ bằng twoBone, không dùng làm đối chiếu chính): `t-before-front-raised.png`, `t-before-back-raised.png`.

**Quan sát ảnh (đã xem trực tiếp 4 ảnh tay giơ, chính diện + sau):** tư thế giơ tay được giữ đúng cả trước/sau (timeline `0 / 0`, bàn tay lên 1.701 mm — đo bằng probe chẩn đoán `t-probe-diag.js`). **Khác biệt nhìn bằng mắt là nhỏ:** tay áo vốn là vạt rộng, khớp vai đã mang phần lớn weight tay áo ngay cả trước khi sửa nên khi giơ tay, tay áo đi lên theo tay ở cả hai ảnh; sau sửa tay áo ôm sát cánh tay giơ hơn một chút (nhất là nhìn từ sau, vạt tay áo không còn chùng về phía thân). Bằng chứng chính là số đo lag (mục 3, 27,4/23,0 mm → 0/0 mm), không phải ảnh. **Bẫy kỹ thuật khi chụp:** `page.evaluate` với chuỗi string `"() => {...}"` KHÔNG gọi hàm (chỉ tạo function object rồi bỏ) — loạt ảnh đầu (`t-probe-shots.js` v1) vì thế vẫn hiện clip Walk đang phát; đã chụp lại bằng function thật (`t-probe-shots2.js`, ảnh v2, đã kiểm timeline `0 / 0` + `S.anim = 'Raised'`).

**Hồi quy bộ test đầy đủ — SO SÁNH SẠCH trên cùng một snapshot `src/` (build `t-build2` có sửa đổi của Đội T vs `t-base2` chỉ khác đúng file 42 gốc):**

| | Bản có sửa đổi (t-build2) | Baseline (t-base2, 42 gốc) |
|---|---|---|
| Tổng hàng | 861 (862 dòng) | 861 (862 dòng) |
| PASS / WARN / FAIL / INFO | **807 / 9 / 10 / 35** | **807 / 9 / 10 / 35** |
| Điểm | 98 | 98 |
| Danh sách FAIL | K, W-270, Z-loco, Z-TỔNG, AH-grip, AH-TỔNG, AJ-rig, AJ-TỔNG, AQ-bàn-chân-Walk, AQ-TỔNG | **y hệt (10/10)** |

→ **0 FAIL mới, 0 PASS tụt.** 10 FAIL đều có sẵn ở baseline (nhóm K, W, Z, AH, AJ, AQ — không nhóm nào gọi AIFIX; không có hàng AA/AP nào FAIL). Kết quả: `~/workspace/.shot-v8/t-suite2.json` (mine) và `t-suite2-base.json` (baseline); 4 console-error `ERR_FILE_NOT_FOUND` giống nhau ở cả hai bản (tài nguyên file:// thiếu sẵn, không do Đội T).

**Vụ lật hàng AB đã điều tra xong (không phải do Đội T):** ở lần so sánh đầu (build `t-build` cũ vs `t-base` chụp sau), hàng AB "Không đổi weight ngoài vùng râu" FAIL ở bản có sửa đổi (2/3) nhưng PASS ở baseline (3/3), lặp lại ổn định 3/3 vs 2/2 lần. Nguyên nhân thật: **đội N đã sửa `src/44_monkfix.js` lúc 06:31, giữa 2 lần build** — `diff` cho thấy họ tự viết lại cách chọn đỉnh đối chứng (ngưỡng `dw > 0,8` + `break` → chọn đỉnh trội lớn nhất, bỏ ngưỡng) và đổi cách kiểm (qua `applyFix` → kiểm riêng bước râu). Trên cặp build sạch cùng snapshot (`t-build2` vs `t-base2`), probe AB riêng (`t-probe-ab.js`) cho kết quả **y hệt nhau: 3/3, pass 20/21 ở cả hai bản**. Bài học: so sánh hồi quy chỉ có nghĩa khi 2 bản build từ cùng một snapshot `src/` — cây chung đang đổi từng phút (trong lúc làm đã có `11_tests.js` 06:41, `12_ui.js` 06:40, `13_ui_rig.js` 06:50, `74_weapons.js` 06:54, `09_rig.js` 06:58, `23_ui_parts.js` 06:58, `35_ui_rigcheck.js` 06:58 sửa sau thời điểm Đội T build).

## 4. Hàng test mới + nút UI (VIẾT SẴN — điều phối viên / đội H áp dụng, Đội T KHÔNG sửa `11_tests.js` / `43_ui_aifix.js`)

### 4a. Hàng test mới — nhóm `AP` (3 hàng), chèn vào `src/11_tests.js` (gần `runAA`, sau `runAA` hoặc trong danh sách chạy test)

```js
async function runAP(rows) {
  const A = window.BVHAPP;
  if (!A.AIFIX || !A.AIFIX.measureSleeve) { rows.push(row('AP', 'Tay áo dính thân · AIFIX chưa có fixer tay áo', 'INFO', 'chưa tích hợp 42_aifix.js (sleeve)')); return; }
  const FX = A.AIFIX;
  // Bản sao mới (không đụng rig đang nạp): đo TRƯỚC, sửa, đo SAU
  const fresh = () => A.monkScene();
  const m0 = FX.measureSleeve(fresh());
  const sc = fresh();
  // (a) số đỉnh tay áo ăn weight thân = 0 sau sửa
  const fix = FX.fixSleeveWeights(sc, {});
  const m1 = FX.measureSleeve(sc);
  const after0 = Object.values(m1.sides).every(x => x.nWithTorsoW === 0);
  rows.push(row('AP', 'Tay áo: số đỉnh ăn weight thân = 0 sau sửa', after0 ? 'PASS' : 'FAIL',
    'trước ' + Object.values(m0.sides).map(x => x.nWithTorsoW).join('/') + ' → sau ' + Object.values(m1.sides).map(x => x.nWithTorsoW).join('/') + ' đỉnh',
    'đã gán lại ' + fix.fixed + ' đỉnh · ' + fix.detail));
  // (b) tay giơ 90° (xoay khớp vai): lag trung vị ≤ 10 mm, lag p90 ≤ 20 mm
  const lagOK = Object.values(m1.sides).every(x => x.lagMedianMm <= FX.TH.sleeve.lagMm && x.lagP90Mm <= FX.TH.sleeve.lagP90Mm);
  const lagBefore = Object.values(m0.sides).map(x => x.lagMedianMm + '/' + x.lagP90Mm).join(' · ');
  const lagAfter = Object.values(m1.sides).map(x => x.lagMedianMm + '/' + x.lagP90Mm).join(' · ');
  rows.push(row('AP', 'Tay áo: tay giơ 90° thì tay áo theo tay (lag trung vị ≤ 10 mm, lag p90 ≤ 20 mm)', lagOK ? 'PASS' : 'FAIL',
    'lag trung vị/p90 trước ' + lagBefore + ' mm → sau ' + lagAfter + ' mm',
    'đo bằng AIFIX.measureSleeve: xoay khớp vai 90° quanh trục trước, lag = khoảng cách tới vị trí lý tưởng (weight = kernel tay áo)'));
  // (c) ngoài vùng tay áo không đổi weight nào; tổng weight mọi đỉnh = 1
  const ref = fresh(), reg = FX.sleeveRegion(ref);
  const inReg = new Set(); for (const s of ['L', 'R']) for (const sv of reg[s]) inReg.add(sv.mi + ':' + sv.v);
  let changedOutside = 0, badSum = 0;
  for (let mi = 0; mi < sc.meshes.length; mi++) { const m = sc.meshes[mi], r = ref.meshes[mi], nv = m.pos.length / 3;
    for (let v = 0; v < nv; v++) { let diff = false;
      for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] !== r.wgt[v * 4 + c] || m.jnt[v * 4 + c] !== r.jnt[v * 4 + c]) { diff = true; break; }
      if (diff && !inReg.has(mi + ':' + v)) changedOutside++;
      const s = m.wgt[v * 4] + m.wgt[v * 4 + 1] + m.wgt[v * 4 + 2] + m.wgt[v * 4 + 3];
      if (Math.abs(s - 1) > 1e-5) badSum++; } }
  rows.push(row('AP', 'Tay áo: ngoài vùng tay áo không đổi weight nào; tổng weight mọi đỉnh = 1', changedOutside === 0 && badSum === 0 ? 'PASS' : 'FAIL',
    'đổi ngoài vùng: ' + changedOutside + ' đỉnh · tổng weight lệch: ' + badSum + ' đỉnh',
    'so bản đã sửa với hòa thượng mới nạp (monkScene)'));
}
```

Kết quả chạy thử logic đo trong trình duyệt thật (probe `t-probe-measure.js` trên bản build thử):
- (a) TRƯỚC: L 512 / R 315 đỉnh → SAU: **0 / 0 → PASS**.
- (b) lag trung vị/p90 TRƯỚC: L 27,4/89,8 mm · R 23,0/81,8 mm → SAU: L 0/0,2 mm · R 0/1,0 mm → **PASS** (ngưỡng 10/20 mm).
- (c) đổi ngoài vùng: **0 đỉnh** · tổng weight lệch: **0 đỉnh → PASS**.

### 4b. Nút UI cho tab sửa lỗi — chèn vào `src/43_ui_aifix.js` (đội L / điều phối viên áp dụng)

Chỉ 2 chỗ (logic sửa đã có sẵn trong `42_aifix.js`; nút "Sửa" từng dòng + "Sửa hết" + "Hoàn tác" chạy tự động qua `FX.fixOne` / `FX.fixAll` / `FX.undo`, không cần handler mới):

```html
<!-- 1) Trong <select id="afxFilter">, sau <option value="leak">Weight rò</option>: -->
<option value="sleeve">Tay áo dính thân</option>
```

```html
<!-- 2) Trong <div class="note"> đầu pane (dòng "Tự phát hiện 6 loại lỗi…"): đổi "6 loại lỗi" thành "7 loại lỗi" và thêm "· tay áo dính thân" vào cuối danh sách loại. -->
```

### 4c. Rủi ro hồi quy đã kiểm (để đội H đối chiếu khi chạy bộ test đầy đủ)

- `runAA` (`src/11_tests.js:894-906`) là nhóm duy nhất gọi AIFIX: `selfCheck()` + `runChecks()`. `selfCheck()` vẫn `pass: true` (đã chạy thật). Hàng "hoàn tác khôi phục đúng số lỗi ban đầu" assert `undone.issuesBack === 5` — vẫn = 5 vì Đội T **không** tiêm lỗi tay áo vào `injectFaults()` (xem mục 2). Hàng "chạy lại kiểm tra trên hòa thượng" chỉ assert `rigtest.score >= 90` (RIGCHECK, không chạm AIFIX) — không ảnh hưởng. Không hàng nào assert tổng số issue của `detect()` trên hòa thượng.

## 5. Còn lại / nhờ điều phối viên

1. **Build lại `bvh.html` chung** (gộp `src/42_aifix.js` này + sửa đổi các đội khác), rồi **chạy lại toàn bộ bộ test** kiểm PASS cũ không tụt, 0 FAIL mới — Đội T đã chạy so sánh sạch trên snapshot `src/` tại ~07:1x UTC (mục 3: 861 hàng, 807 PASS, 10 FAIL y hệt baseline), nhưng cây chung vẫn đổi từng phút nên sau khi build lại vẫn cần chạy lại một lượt để chốt.
2. Áp dụng mục 4a (hàng test AP vào `11_tests.js`, đội H) + mục 4b (2 dòng UI vào `43_ui_aifix.js`).
3. **Cảnh báo về cây chung đang đổi liên tục:** trong lúc Đội T làm, các đội khác đã sửa `09_rig.js` (05:58), `11_tests.js` + `12_ui.js` (05:48), `22_parts.js` (05:54), `23_ui_parts.js` (05:46), `43_ui_aifix.js` (05:48), `44_monkfix.js` (05:54) và build chung đã đổi md5 `2526b6a7…` → `1ab67ad7…` lúc ~05:45; sau đó tiếp tục `44_monkfix.js` (06:31), `12_ui.js` (06:40), `11_tests.js` (06:41), `13_ui_rig.js` (06:50), `74_weapons.js` (06:54), `09_rig.js` + `23_ui_parts.js` + `35_ui_rigcheck.js` (06:58). Số đo của Đội T đã kiểm lại trên bản build thử từ `src/` mới nhất (md5 `cc296c2a…`) — các số TRƯỚC/SAU ở mục 3 giống hệt nhau giữa 2 lần build thử (`f2009652…` và `cc296c2a…`), nên fixer không nhạy với thay đổi của đội khác; và so sánh hồi quy cuối dùng cặp build cùng snapshot (`c41c75b0…` vs `9f1a84a2…`). Nhưng nếu `09_rig.js` (`RIG.restPN`) hay `02_skel.js` (`SK.roles/worldRest`) đổi sau thời điểm này, cần đo lại mục 1 trước khi kết luận.
4. **Giới hạn đã biết:**
   - Vùng vai gốc (s < 0,6) KHÔNG sửa — tay áo sát vai vẫn giữ một phần weight thân (đây là đường may vai, đổi sẽ cướp nhầm ngực: 821 đỉnh thân trội trong vùng). Nếu user vẫn thấy dính ở sát nách, cần vòng riêng với định nghĩa vùng khác (vd. theo tam giác mesh, không theo bán kính).
   - Đỉnh tay áo có weight thân ≤ 0,02 không đổi — lag p90 sau sửa còn 0,2–1,0 mm (không đáng kể).
   - Đỉnh tay áo ăn weight vai (clavicle) nhiều vẫn theo vai chứ không theo cánh tay khi chỉ xoay khớp cánh tay — đó là weight xương tay đúng nghĩa, không phải lỗi; test giơ tay dùng xoay khớp vai nên không bị ảnh hưởng.
   - Rig gốc có cánh tay trên chỉ 60 mm (khuỷu sát vai) — không phải do fixer, không sửa trong vòng này.
   - Chưa kiểm trên điện thoại thật / Chrome cũ Win7 (chỉ Chromium headless VM).
   - Ảnh đối chiếu: xem mục 3 (đường dẫn PNG trong `~/workspace/.shot-v8/`).
