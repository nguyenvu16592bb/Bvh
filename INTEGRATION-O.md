# INTEGRATION-O — Tay mặc định hết xòe + kiểm 14 preset tay (vòng v8, Đội O)

Ngày: 2026-12-04 · Repo: Bvh · Thư mục làm việc: `~/workspace/Bvh/v8-import/`
File sửa: `src/09_rig.js`, `src/40_hand2.js` (chỉ 2 file này; `src/41_ui_hand2.js` KHÔNG sửa —
UI gọi đúng `HAND2.applyPreset`, không có bug ở tầng UI).
KHÔNG đẩy GitHub. KHÔNG sửa `11_tests.js`, `56_skelai.js`, `57_ui_skelai.js`, `08_render.js` hay file khác.
Build thử (scratch, không chạm build chung): `~/workspace/.shot-v8/O-build/bvh.html`, md5
`5219a87d7a0d47f247f3dcd7900c0174` (5.096 KB). Điều phối viên build lại từ `src/` sau.

## 1 · Kết quả tóm tắt

- **Tay mặc định hết xòe thật.** Sau SKELAI commit / RIG.build, ngón tay nghỉ cong tự nhiên
  tổng **40,4–43,2°** (đốt gốc 15° / giữa 15° / ngọn 10°), ngón cái **29,9°** ([10,10,8]);
  khe gốc ngón **19,6 → 7,8 mm** (hòa thượng SKELAI), **10,1 → 4 mm** (chibi); fan4 nghỉ = 0°.
  Ảnh cận tay đối chiếu ở mục 5 (chibi: ngón duỗi thẳng → cong xuống rõ bằng mắt).
- **14/14 preset đều đổi thật** trên cả hòa thượng SKELAI lẫn chibi (đo góc xoay từng đốt
  trước/sau khi bấm nút UI thật `#h2P_<key>`). Không preset nào thiếu định nghĩa.
- **Bug preset cộng dồn đã sửa (bug chính):** trước sửa, bấm fist → open → fist → fist cho
  trỏ L `[90,100,70] → [90,100,70] → [180,−162,138,1] → [−90,−59,3,−151,3]` (open không duỗi
  lại, fist bấm 2 lần cong gấp đôi, góc quấn). Sau sửa: `[90,100,70] → [0,0,0] → [90,100,70]
  → [90,100,70]` — tuyệt đối, bấm lại không đổi.
- **Hồi quy: 0 PASS tụt, 0 FAIL mới, 0 WARN mới.** Bộ test đầy đủ trên build thử:
  **827 hàng — 782 PASS / 9 WARN / 6 FAIL / 30 INFO, điểm 99**, giống hệt baseline thật
  (xem mục 6 — lưu ý: `bvh.html` cũ md5 `2526b6a7…` là bản build STALE, thiếu test mới nên
  không dùng làm baseline được).
- Trong lúc kiểm hồi quy đã phát hiện + sửa 2 hồi quy do chính vòng này gây ra
  (Z loco xoắn cổ tay 6,3°; AH tay nắm xoay 19,1°) — xem mục 6.2.

## 2 · Số đo rest pose TRƯỚC / SAU

Thước đo: góc cong hình học = góc giữa hướng các đốt liên tiếp so với duỗi thẳng (geo [gốc,
giữa, ngọn] + tổng); góc xoay = `HAND2.fingerCurlAboutAxis` (chiếu lên trục gập, tách xoè/đối
xứng); xoè = fan4 (góc giữa 4 ngón) + khe gốc ngón (mm) + tipMin (khoảng cách đầu ngón nhỏ nhất).
Đo bằng trình duyệt thật (Playwright, chromium-1255, `--enable-unsafe-swiftshader`), probe
`~/workspace/.shot-v8/O-measure-before.js`. Tay trái (L); tay phải đối xứng.

### 2.1 Subject B — hòa thượng mẫu sau SKELAI commit (Standard 64 + fingers on, 65 khớp)

| Thước (tay L) | TRƯỚC | SAU |
|---|---|---|
| Index geo [gốc,giữa,ngọn] / tổng | [24,5, 0, 0] / 24,5° | [18,2, 15, 10] / **43,2°** |
| Middle / Ring geo / tổng | [8,7, 0, 0] / 8,7° | [15,4, 15, 10] / **40,4°** |
| Pinky geo / tổng | [24,5, 0, 0] / 24,5° | [18,2, 15, 10] / **43,2°** |
| Thumb geo / tổng | [2,8, 0, 0] / 2,8° | [11,9, 10, 8] / **29,9°** |
| Góc xoay so với nghỉ (rot) | [0,0,0] | [0,0,0] (xoay nghỉ vẫn đơn vị) |
| Khe gốc ngón Index–Middle / Middle–Ring / Ring–Pinky | 19,6 mm | **7,8 mm** |
| fan4 (góc giữa 4 ngón) | 0° | 0° |
| tipMin | 20,1 mm | **9 mm** |
| thumbTipToPalm | 74,4 mm | 82,5 mm (xem ghi chú) |

Ghi chú: geo[0] TRƯỚC (24,5°/8,7°) là nghiêng ngang gốc ngón do offset, không phải cong về
lòng bàn tay — cong thật về lòng bàn tay TRƯỚC = 0°. `thumbTipToPalm` tăng 74,4 → 82,5 mm
không phải đối xứng tệ đi: thước này lẫn khoảng cách dọc tay (đầu ngón cái dịch xuống do cong);
đối xứng trục cái đo riêng ≈ 12,1°, trong band yêu cầu 10–15°. Commit: 65 khớp, bind
14948/14948 đỉnh, ~2,5 s (cổng chốt SKELAI: 6 khớp tay/chân tin cậy < 50% phải tick hết
`.skGateChk` rồi bấm `#skForceCommit` mới commit được).

### 2.2 Subject C — chibi rig `HAND2.chibiRig('mixamo','chibi25')` (65 xương, đủ 10 ngón)

| Thước (tay L) | TRƯỚC | SAU |
|---|---|---|
| Index / Pinky geo / tổng | [24,5, 0, 0] / 24,5° | [18,2, 15, 10] / **43,2°** |
| Middle / Ring geo / tổng | [8,7, 0, 0] / 8,7° | [15,4, 15, 10] / **40,4°** |
| Thumb geo / tổng | [2,8, 0, 0] / 2,8° | [11,9, 10, 8] / **29,9°** |
| rot | [0,0,0] | [0,0,0] |
| Khe gốc ngón | 10,1 mm | **4 mm** |
| fan4 | 0° | 0° |
| tipMin | 10,3 mm | **4,6 mm** |
| thumbTipToPalm | 38,3 mm | 42,5 mm (cùng ghi chú như trên) |

Kiểm toán học layout (Node, `O-layout-node.js`, chibi25/monk): 4 ngón geo đúng [18,2,15,10] /
[15,4,15,10] (góc giữa các đốt đúng 15/15/10; +~3° ở góc đầu do nghiêng ngang gốc ngón);
cái [11,9,10,8] tổng 29,9°.

### 2.3 Subject A — hòa thượng gốc nhúng sẵn (33 xương, chỉ có ngón trỏ 2 bên)

Rest KHÔNG đổi (rig nguồn, không qua `RIG.layout`): trỏ L geo [0,0,0,1] tổng 0,1° (duỗi thẳng);
trỏ R geo [0,0,20,9] tổng 20,9° — **ngón trỏ phải cong sẵn 20,9° ở đốt ngọn trong rig gốc
(quirk của file GLB nguồn, không phải do code, ngoài phạm vi sửa)**. Chuỗi bấm sau sửa đã
tuyệt đối như B/C. `open` trên A đổi geo L 0,1 → 15,1°, R 20,9 → 35,9° (+15° spread, thấy được);
`point` trên A không đổi (trỏ giữ thẳng là đúng thiết kế — rig chỉ có trỏ).

### 2.4 Lệch khỏi mục tiêu trong task (ghi rõ + lý do)

- **Khe gốc ngón 0,4 thay vì ~0,1:** task đặt xoè nghỉ ~0,1 (gần sát nhau). Hệ số đã dùng
  `REST_SPREAD_K = 0,4` (khe 4–7,8 mm). Đặt 0,1 sẽ dính hẳn tube ngón của mesh ma-nơ-canh
  vào nhau (không còn khe nhìn được) và ngón trỏ/út chạm nhau; 0,4 vẫn khép sát (giảm ~60%
  so với trước) mà giữ khe nhìn được. Ngón không còn xòe rộng — mục tiêu hình ảnh đã đạt.
- **Ngón cái cong 29,9° (không phải 40°):** cái cong ít hơn 4 ngón ([10,10,8]) để đối xứng về
  lòng bàn tay ở ~12,1° (trong band 10–15°); cong [15,15,10] đẩy đối xứng lên 17,2° (vượt band).

## 3 · Cơ chế sửa tư thế mặc định — `src/09_rig.js` (KHÔNG sửa `56_skelai.js`)

**Xác định bằng đo thật:** rest pose do `RIG.layout` trong `src/09_rig.js` quyết định.
Ngón dựng thẳng dọc hướng cánh tay `d`, gốc ngón lệch ngang theo `fz`. `SKELAI.commit` (56)
dựng lại qua `RIG.build` → layout, và snap không chạm ngón tay (`SNAP_JOINTS` không gồm ngón)
→ sửa 09 sửa cả RIG.build lẫn SKELAI commit. **Không cần sửa 56** (không có đoạn code nào cần
gửi điều phối viên cho 56).

**Vị trí code — `src/09_rig.js`, nhánh `p.fingers` trong `RIG.layout()`, dòng 50–77:**
- Dòng 60: `const REST_CURL = [15, 15, 10], REST_CURL_THUMB = [10, 10, 8], REST_SPREAD_K = 0.4;`
- Dòng 61–62: trục cong chung `curlAx = norm(cross(d, up))`; mỗi đốt xoay hướng đi thêm
  `-REST_CURL[i]` quanh trục đó (tổng cong 4 ngón ~40–43°).
- Dòng 64: gốc ngón khép lại (`off * 0.7 * REST_SPREAD_K`).
- Dòng 75–77: ngón cái dùng trục riêng `thAx = norm(cross(td, up))` — xoay quanh trục chung chỉ
  cong được ~60% (đo Node: 9,1°/6° thay vì 15°/10°) vì hướng cái chếch ~37° khỏi trục đó,
  phần còn lại thành vung ngang.
- Dòng 68: hướng cái `td` — thành phần `up` từ `-0.15` → `-0.20` (đối xứng trục cái ≈ 12,1°).
- Chỉ đổi VỊ TRÍ nghỉ của khớp, xoay nghỉ vẫn là đơn vị → đo xoay so với nghỉ ở rest vẫn = 0,
  góc preset không đổi (đã kiểm: bảng mục 4 giống hệt trước/sau); mesh nhập vào không đổi ở
  rest (IBM tính lại từ worldRest mới); mesh ma-nơ-canh (tube nối theo khớp) cong theo thật.

## 4 · Kiểm 14 preset — cơ chế bug + sửa (`src/40_hand2.js`)

**Bug (chứng minh bằng code + trình duyệt thật): preset xoay CỘNG DỒN.** `HAND2.applyCurlMap` /
`IKFK2.setFingerCurl` xoay `POSE.rotateWorld` với góc đích tuyệt đối tính từ tư thế hiện tại;
`quickEdit` bắt đầu từ frame hiện tại. Hậu quả: fist → open = không đổi; fist 2 lần = cong gấp
đôi, góc quấn. **Không preset nào thiếu định nghĩa** — bug là cơ chế cộng dồn chung, không phải
preset riêng lẻ.

**Sửa trong `src/40_hand2.js` (toàn quyền):**
- `applyCurlMap` (dòng 86): **về xoay nghỉ của chuỗi ngón trước rồi mới áp spread + cong**;
  khớp được reset tính vào `touched`. `applyPreset` (dòng 222): `noop` nay luôn false
  (đặt lại khớp cũng là áp preset), kèm comment.
- `setCurl` (dòng 104): xoè mặc định giữ theo state (`o.spread ?? st(sc).spread[s] ?? 0`).
- `setSpread` (dòng 117): đo cong hiện tại bằng `fingerCurlAboutAxis` rồi áp lại cùng spread
  mới (giữ cong, xoè tuyệt đối).
- `wristFlex` (dòng 198) + helper mới `wristFlexDeg` (dòng 174): tuyệt đối theo hiệu số đo
  được, nhưng có ngoại lệ chống phá hướng IK — xem mục 6.2. **Không reset khớp tay về nghỉ
  trong `applyPreset`** để không phá hướng cổ tay do IK đặt (quan trọng: `54_ikfk3.js` gọi
  `applyPreset` sau khi giải IK hướng nắm; các caller khác `46_autogen.js`, `74_weapons.js`
  đều dùng theo nghĩa "đặt tư thế tay", tương thích với reset ngón).
- `armSwing` (dòng 356): bỏ thành phần dọc trục cẳng tay khỏi trục vẩy cổ tay — xem mục 6.2.

**Bảng 14 preset (bấm nút UI thật, reset rest trước mỗi preset; maxΔ = góc xoay đốt lớn nhất,
tay L; fan4 = góc xoè 4 ngón trước → sau):**

| Preset | B (SKELAI monk) TRƯỚC maxΔ | B SAU maxΔ | B SAU fan4 | C (chibi) TRƯỚC maxΔ | C SAU maxΔ | C SAU fan4 |
|---|---|---|---|---|---|---|
| fist (nắm đấm) | 100° | 100° | 0→0° | 100° | 100° | 0→0° |
| open (mở) | 0° * | 0° * | 0→16,3° | 0° * | 0° * | 0→26,7° |
| sword (cầm kiếm) | 95° | 95° | 0→0° | 95° | 95° | 0→0° |
| staff (cầm gậy) | 80° | 80° | 0→1,6° | 80° | 80° | 0→2,7° |
| cup (cầm chén) | 55° | 55° | 0→4,9° | 55° | 55° | 0→8° |
| box (cầm hộp) | 45° | 45° | 0→8,2° | 45° | 45° | 0→13,4° |
| pinch (kẹp) | 100° | 100° | 0→53,8° | 100° | 100° | 0→53,6° |
| point (chỉ tay) | 100° | 100° | 0→89,2° | 100° | 100° | 0→89,2° |
| pray (chắp tay) | 9° | 9° | 0→0° | 9° | 9° | 0→0° |
| claw (vuốt) | 85° | 85° | 0→9,8° | 85° | 85° | 0→16° |
| hook (móc) | 90° | 90° | 0→2,4° | 90° | 90° | 0→4° |
| flat (phẳng) | 5° | 5° | 0→0° | 5° | 5° | 0→0° |
| thumbsup (giơ cái) | 100° | 100° | 0→3,3° | 100° | 100° | 0→5,3° |
| pen (cầm bút) | 94,9° | 94,9° | 0→26,9° | 94,9° | 94,9° | 0→26,9° |

\* `open`: maxΔ xoay = 0° là ĐÚNG thiết kế (curl 0 — duỗi hết), đổi thật qua độ xoè: fan4
0 → 16,3° (B) / 26,7° (C), tipMin 9 → 10,9 mm (B) / 4,6 → 8,9 mm (C). `flat` 5° là curl
0,05 × giới hạn (đúng thiết kế: ngón duỗi sát nhau). `point` trên monk A không đổi (trỏ giữ
thẳng là đúng — rig chỉ có trỏ). **Kết luận: 14/14 đều đổi thật; góc xoay preset giống hệt
trước/sau (đúng kỳ vọng: sửa rest không đổi góc preset).**

**Chuỗi bấm (tay L, trỏ [gốc,giữa,ngọn]):**
- TRƯỚC: fist `[90,100,70]` → open `[90,100,70]` → fist `[180,−162,138,1]` → fist nữa
  `[−90,−59,3,−151,3]` (đo giống hệt trên cả 3 subject).
- SAU: fist `[90,100,70]` → open `[0,0,0]` → fist `[90,100,70]` → fist nữa `[90,100,70]`.

## 5 · Ảnh cận tay đối chiếu

Ảnh chụp bằng trình duyệt thật, camera zoom sát khớp tay trái (dist 0,35 m), góc trước, clip
rest. File trong `INTEGRATION-O-shots/` (chỉ để đối chiếu, KHÔNG đẩy GitHub):

- `O-BEFORE-C-handL.png` → `O-AFTER-C-handL.png` (chibi, rõ nhất): TRƯỚC ngón duỗi thẳng
  ngang; SAU chuỗi xương ngón cong xuống rõ (đầu ngón chúc về lòng bàn tay). Đây là bằng
  chứng hình ảnh chính.
- `O-BEFORE-B-handL.png` → `O-AFTER-B-handL.png` (hòa thượng SKELAI): mesh hòa thượng là
  mitten (không có hình học ngón) nên chỉ thấy xương: TRƯỚC các khớp ngón xếp thẳng ngang;
  SAU các khớp ngón (Index/Middle/Ring/Pinky 1–4) võng xuống thành cung.
- `O-BEFORE-C-front.png` / `O-AFTER-C-front.png`: toàn thân trước (ngữ cảnh).

## 6 · Kiểm hồi quy (bộ test đầy đủ)

### 6.1 Baseline thật vs sau sửa — giống hệt

`bvh.html` cũ trong thư mục chung (md5 `2526b6a7…`) là **bản build STALE**: build.py nối
`src/*.js` không ghi dấu file, và bản cũ thiếu test mới (không có chuỗi "Chụp 4 góc" nhóm X,
không có "Tìm đúng vùng râu" nhóm AB) — chạy suite trên đó chỉ ra 816 hàng (775 PASS / 2 FAIL)
trong khi `src/11_tests.js` hiện tại có nhiều hàng hơn. So sánh với bản cũ sẽ lẫn thay đổi
của test với thay đổi của code. Vì vậy baseline thật được dựng lại: **build từ `src/` hiện
tại nhưng thay `09_rig.js` + `40_hand2.js` bằng bản gốc trích từ `bvh.html` cũ**
(`~/workspace/.shot-v8/O-build-base/bvh.html`, md5 `1470a68a…`; bản gốc đã xác minh bằng diff:
khác file hiện tại ĐÚNG bằng các sửa của vòng này, không khác gì thêm).

| Build | Tổng | PASS | WARN | FAIL | INFO | Điểm |
|---|---|---|---|---|---|---|
| Baseline thật (src hiện tại + 09/40 gốc) | 827 | 782 | 9 | 6 | 30 | 99 |
| Sau sửa (build thử `5219a87d…`) | 827 | 782 | 9 | 6 | 30 | 99 |

FAIL list giống hệt nhau (cùng 6 hàng, cùng giá trị): X "Đánh dấu khớp lỗi … LeftHand lệch
NaN px", AA "hoàn tác khôi phục đúng số lỗi ban đầu — 6 lỗi trở lại", AB "Tìm đúng vùng râu
(480 đỉnh, lõi > 100) — 426 đỉnh · lõi 75" + "Không đổi weight ngoài vùng râu — 0/3 đỉnh
đối chứng", AJ "rig bằng AI xong, RIGCHECK chạy được — commit lỗi" + "TỔNG — 3 PASS / 1 FAIL".
WARN list giống hệt. **Kết luận: 0 PASS tụt, 0 FAIL mới, 0 WARN mới. 6 FAIL là có sẵn trên
baseline (X/AA/AB/AJ — thuộc frame-capture, AIFIX, MONKFIX râu, SKELAI file chưa rig),
không liên quan tay, không thuộc phạm vi sửa của vòng này.**

Kiểm trực tiếp thêm (trình duyệt thật, `O-zcheck.js`): `HAND2.selfCheck()` 53 PASS / 0 FAIL;
`IKFK3.selfCheck` chibi 16/16, hòa thượng 16/16. Probe đo: 0 pageerror mọi lần chạy.

### 6.2 Hai hồi quy đã tìm + sửa trong lúc kiểm (đều do vòng này, đã sửa xong)

1. **Z loco — xoắn cổ tay 0° → 6,3° (giới hạn < 5°).** Nguyên nhân: ngón cong nghỉ làm
   `IKFK2.curlAxis` nghiêng — trục gập có thành phần dọc cẳng tay x ≈ −0,276 (trước đây = 0)
   — nên `armSwing` xoay cổ tay quanh trục đó rò xoắn cẳng tay. Đã đo bằng Node
   (`O-axis.js`, trục gập chibi L: cũ `[0,−0,94,−0,342]` → mới `[−0,276,−0,576,−0,77]`).
   Sửa ở `armSwing` (`40_hand2.js`, dòng ~403): bỏ thành phần dọc trục cẳng tay khỏi trục
   vẩy (tính sau khi xoay cánh tay ở frame đó, đúng trục cẳng tay hiện tại). Sau sửa:
   xoắn 0,0° → 0,0°, vung tối đa vẫn 17°.
2. **AH tay nắm xoay 45° — đo được 19,1°.** Nguyên nhân: `wristFlex` tuyệt đối theo hiệu số
   đo bằng chiếu xoay — phép chiếu lẫn xoay hướng do IK đặt (trục gập gần song song trục yaw
   Y; sau khi IK xoay nắm 45° yaw, chiếu đo ~31° "gập" giả → wristFlex xoay ngược −26°,
   phá hướng nắm). Đã chứng minh bằng probe `O-grip.js`: bản mới có preset sword → 19,1°,
   không preset → 45°; bản cũ có preset → 50°. Sửa ở `wristFlex` (`40_hand2.js`, dòng
   198–218): nếu gập đo được lệch state `st.wrist` > 15° thì phép đo đã lẫn xoay IK → xoay
   theo delta như v7; ngược lại tuyệt đối theo hiệu số. Sau sửa: 50° (như bản cũ), twist 0°.
   (Lưu ý cho điều phối viên: `wristFlex` tuyệt đối thuần túy bằng chiếu xoay là KHÔNG làm
   được khi trục gập song song trục xoay IK — state là thông tin duy nhất phân biệt được
   "gập thật" với "xoay hướng do IK đặt".)

## 7 · Lỗi còn lại / giới hạn

- 6 FAIL có sẵn trên baseline (mục 6.1: X NaN, AA undo, AB râu ×2, AJ ×2) — không thuộc
  vòng này, không sửa.
- Hòa thượng gốc: mesh mitten, xương ngón không kéo đỉnh nào — ngón tay chỉ thấy trên xương,
  không thấy trên mesh. Ngón trỏ phải cong sẵn 20,9° trong file GLB nguồn (mục 2.3).
- Khe ngón nghỉ 0,4 (không phải 0,1) + ngón cái 29,9° (không phải 40°) — đã ghi lý do ở mục 2.4.
- `thumbTipToPalm` tăng sau sửa là do thước lẫn khoảng cách dọc tay, không phải đối xứng tệ đi.
- Chưa kiểm trên điện thoại thật / Chrome cũ Win7 (chỉ VM + trình duyệt thật headless).
- Probe đo trước/sau + ảnh đã lưu ở `~/workspace/.shot-v8/` (`O-before*.json`, `O-after-B3.json`,
  `O-after-C3.json`, `O-suite-base.json`, `O-suite-after2.json`, `O-axis.js`, `O-zcheck.js`,
  `O-grip.js`, `O-fistdir.js`, `O-measure-before.js`, `O-shots.js`, `O-runsuite.js`,
  `O-09-orig.js`, `O-40-orig.js`).

## 8 · File giao

- `src/09_rig.js` (md5 `4a86d726003c891e9a80d6d96032b3f1`) — chỉ nhánh `p.fingers` trong
  `RIG.layout()`, dòng 50–77.
- `src/40_hand2.js` (md5 `4a36ab09d5b989878d0f8a30fadfd186`) — `applyCurlMap` (86),
  `setCurl` (104), `setSpread` (117), `wristFlexDeg` (174), `wristFlex` (198),
  `applyPreset` (222), `armSwing` (356). `node --check` cả 2 file OK.
- `INTEGRATION-O.md` (file này) + `INTEGRATION-O-shots/` (6 ảnh đối chiếu).
- `src/41_ui_hand2.js` không đổi. Điều phối viên build lại bằng `build.py` trong thư mục chung
  (đội O chỉ build thử ở scratch `~/workspace/.shot-v8/O-build/`).
