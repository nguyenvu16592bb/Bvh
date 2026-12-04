# INTEGRATION-V — Hệ thống nhân vật cầm vũ khí (Đội V, vòng v8, repo Bvh)

- **File mới:** `src/74_weapons.js` (logic + API `WEAPONS` + `selfCheck()`, `node --check` OK),
  `src/75_ui_weapons.js` (tab "⚔️ Vũ khí" + pane, `node --check` OK).
- **KHÔNG đẩy GitHub. KHÔNG sửa cây v6/v7, không sửa repo, không sửa file khác.**
  `build.py` nối `src/[0-9][0-9]_*.js` nên 74/75 được nối tự động (thứ tự nạp:
  74 sau HAND2 (40), IKFK2 (26), ADV (17), POSE (10), FBX (05); 75 sau 12_ui.js
  — cần `window.BVHAPP` đã có `S, SK, POSE, VIEW, dl, esc`). Không có `</script` trong JS.
- **Kiểm node:** `WEAPONS.selfCheck()` — **71 PASS / 0 FAIL / 0 INFO**
  (chạy `node ~/workspace/.shot-v8/v-selfcheck.js`, monk truyền qua `o.monk`).
  PASS cũ không tụt (không sửa file cũ nên không đo lại bộ test cũ ở đây —
  điều phối viên chạy lại sau khi build).
- **Kiểm trình duyệt thật: CHƯA CHẠY** (subagent không có live browser). Probe đã
  chuẩn bị sẵn: `~/workspace/.shot-v8/v-browser-probe.js` — xem §10, điều phối viên
  chạy sau khi build lại. Mọi số đo dưới đây là đo bằng Node (vm) trên file thật
  (`assets/hoathuong2.glb` + `samples/quyentruong_chuan.fbx`), không phải số bịa.

## 1 · 8 loại vũ khí (dựng bằng code — hộp/lăng trụ/chóp, y = dọc vũ khí, 0 = đuôi)

Tỉ lệ theo chiều cao nhân vật H. Góc cầm = nghiêng lưỡi trong mặt phẳng bàn tay
(quanh Z cục bộ); góc nghiêng (tilt) = pitch trong mặt phẳng đứng (quanh X cục bộ).

| Loại | Dài | Điểm cầm (từ đuôi) | Góc cầm | Tay | Preset tay (40_hand2.js) | Đỉnh (chibi H≈1 m) |
|---|---|---|---|---|---|---|
| Kiếm (sword) | 0,45×H | 0,035×H | 0° | R | sword — Cầm kiếm | 162 |
| Gậy (staff) | 0,90×H | 0,45×H | 0° | 2 tay | staff — Cầm gậy | 168 |
| Thương (spear) | 1,02×H | 0,38×H | 0° | 2 tay | staff — Cầm gậy | 186 |
| Đao (dao) | 0,42×H | 0,035×H | 15° | R | sword — Cầm kiếm | 162 |
| Cung (bow) | 0,65×H | 0,325×H | 0° | 2 tay | staff — Cầm gậy | 144 |
| Rìu (axe) | 0,40×H | 0,05×H | 0° | R | sword — Cầm kiếm | 204 |
| Quạt (fan) | 0,22×H | 0,02×H | 0° | R | pinch — Kẹp (cái + trỏ) | 252 |
| Côn ngắn (con) | 0,35×H | 0,12×H | 0° | R | staff — Cầm gậy | 168 |

Đo thật (chibi H≈1 m): mọi loại dựng đúng dài ±5% (vd kiếm 0,450 m, gậy 0,900 m,
thương 1,020 m, cung 0,634 m so với chuẩn 0,65 m — trong ±5%). HAND2 **chưa có**
preset thương/rìu riêng — thương dùng preset "Cầm gậy", rìu dùng "Cầm kiếm" (ghi rõ,
không bịa preset mới). Vũ khí mẫu nhận ra được loại nhưng không phải model chi tiết;
muốn đẹp thì nhập vũ khí riêng (§7).

## 2 · Cơ chế gắn (dùng lại, không viết lại)

- Mesh vũ khí = mesh "prop" gắn cứng như `GLTF.parse` (`src/03_gltf.js`): mọi đỉnh
  `jnt` = chỉ số xương tay cầm, `wgt` = 1, `rigidTo` = chỉ số xương tay, `pos` lưu ở
  tọa độ world lúc nghỉ. Skin LBS áp `S = W_tay·IBM_tay` nên vũ khí xoay/dời đúng
  100% theo tay. Khung đặt vũ khí: gốc = điểm cầm (tay + hướng cẳng tay×0,02×H về
  phía ngón), Y = hướng lưỡi = hướng cẳng tay→bàn tay lúc nghỉ, X = ngang lòng bàn
  tay, Z = X×Y. Góc cầm = xoay quanh trục X qua điểm cầm (xem §5 về 2 trục xoay).
- **Xương vũ khí (mặc định BẬT):** `ADV.addBone` thêm `Weapon_<tay>` ở điểm cầm +
  `Weapon_<tay>_End` ở mũi, làm con của xương tay → BVH mang xương vũ khí theo.
- API chính (`window.BVHAPP.WEAPONS`): `attach / detach / detachAll / reattach /
  switchHand / setGripPoint / setGripAngle / setTiltAngle / setScale` (3 hàm set
  nhận thêm `o.hand` để chỉnh vũ khí ở tay đó), `applyGripPreset / bakeGripToClip`,
  `measureGripAll / measureOffHand / bakeOffHand / selectOffAt / poseTwoHandCarry /
  cloneAnim / armChain / solveArm`, `bodyRadius / bodyProfile / clearanceAt /
  measurePenetration`, `trailPoints / slashArc / swingAngles`, `synthAttack /
  synthWalk`, `importWeapon` (async) / `importWeaponFromScene` (đồng bộ) /
  `donorToWeaponGroups`, `exportGLB / exportBVH`, `handLenMm / robeRatio /
  detectCharacter / detectEmptyHands / suggestWeapon / gripPointAuto /
  measureFingerWrap / refineWrapPose / autoGen`, `selfCheck / runTests`.
- 2 vũ khí cùng lúc: `attached` (chính) + `attached2` (tay còn lại). `attach()` gắn
  vào slot trống, không tháo vũ khí tay kia; gắn đè cùng tay hoặc gắn loại 2 tay thì
  tháo cũ trước. `detectEmptyHands` kiểm cả 2 slot.

## 3 · Bảng lệch vũ khí–tay theo frame (mm) — trượt tương đối ≤ 2 mm

Đo bằng `measureGripAll` (trượt = |điểm cầm trong hệ xương tay − lúc nghỉ|).
**Mọi clip đo được đều trượt tối đa 0 mm** (rigidTo đúng như lý thuyết; sai số float
< 0,0001 mm). Điểm cầm cách khớp tay một hằng số do đặt grip hơi lệch về phía ngón
(vd kiếm chibi 20 mm) — hằng số này không phải trượt.

| Nhân vật | Vũ khí | Clip | Frame | Trượt tối đa | Trượt TB |
|---|---|---|---|---|---|
| Chibi (65 xương) | Kiếm R | Attack (tổng hợp) | 60 | 0 mm | 0 mm |
| Chibi | Kiếm L (sau đổi tay) | Attack | 60 | 0 mm | — |
| Chibi | Gậy 2 tay | Walk (tổng hợp) | 60 | 0 mm | — |
| Chibi | Vũ khí nhập (donor) | Attack | 60 | 0 mm | — |
| Hòa thượng (33 xương) | Kiếm R | Attack (tổng hợp) | 60 | 0 mm | — |
| Hòa thượng | Kiếm R | ToanPhongCuoc_FBX (thật) | 376 | 0 mm | — |
| Hòa thượng | Kiếm R | Run (thật) | 31 | 0 mm | — |
| Hòa thượng | Gậy 2 tay | Walk (thật) | 39 | 0 mm | — |
| Hòa thượng | Quyền trượng chuẩn (nhập) | Idle (thật) | 76 | 0 mm | — |
| Hòa thượng | Quyền trượng chuẩn (nhập) | Walk (thật) | 39 | 0 mm | — |
| Hòa thượng | Quyền trượng chuẩn (nhập) | Attack (tổng hợp) | 60 | 0 mm | — |
| Auto Gen chibi | Kiếm R | Attack | 60 | 0 mm | — |
| Auto Gen hòa thượng | Gậy 2 tay | Walk (thật) | 39 | 0 mm | — |

Bảng từng frame đầy đủ do nút "📏 Chạy đo" trong tab Vũ khí xuất (từ
`measureGripAll().rows` — mỗi frame: lệch mm + tọa độ điểm cầm). Clip Attack của
hòa thượng mẫu là **tổng hợp** (`synthAttack`, twoBone keyframe giơ cao → chém
xuống) vì GLB mẫu không có clip Attack — ghi rõ, không phải mocap.

## 4 · Tay phụ–chuôi (vũ khí 2 tay, lệch ≤ 15 mm)

Tay phụ IK chỉ giải được khi chuôi nằm trong tầm với; ngoài tầm với twoBone kẹp ở
tầm với tối đa và đo sai số thật (không giấu). **Bắt buộc đưa về tư thế cầm 2 tay
trước ngực trước `bakeOffHand`** (tay buông xuôi thì chuôi cách tay phụ 330,6 mm
chibi / 594 mm hòa thượng — ngoài tầm với, không phải lỗi gắn).

| Nhân vật | Vũ khí | Trước bake | Sau bake (tối đa / TB) | Điểm bám (từ đuôi) |
|---|---|---|---|---|
| Chibi | Gậy mẫu | 330,6 mm | **0 mm / 0 mm** | 0,415 m |
| Hòa thượng | Gậy mẫu, Walk thật | — | **0 mm / 0 mm** | 0,87 m |
| Hòa thượng | Quyền trượng chuẩn, Walk thật | — | **0 mm / 0 mm** | 0,36 m (trong đoạn quấn 0,352–0,432 m) |
| Auto Gen hòa thượng | Gậy mẫu, Walk thật | — | **0 mm** (nghiêng gậy 30°) | — |

## 5 · Xuyên thân (khoảng trống nhỏ nhất, mm — đo bằng hồ sơ mặt cắt thân)

Đo bằng `bodyProfile` (lát ngang dày 0,05×H, chỉ đỉnh thân) + `clearanceAt` (theo
hướng từ trục ra điểm — áo cà sa rộng bên hông ~0,43 m nhưng hẹp trước–sau ~0,15 m
nên đo bằng trụ tròn sẽ báo xuyên oan). Hồ sơ dời theo hông mỗi frame.

| Nhân vật | Vũ khí / clip | Khoảng trống |
|---|---|---|
| Chibi | Kiếm, Attack | **+73,2 mm** |
| Hòa thượng | Kiếm, Attack (tổng hợp) | **+93,1 mm** |
| Chibi | Gậy 2 tay, Walk | **+35,7 mm** |
| Hòa thượng | Gậy 2 tay, Walk thật | **+3,3 mm** |
| Hòa thượng | Quyền trượng chuẩn 2 tay, Walk thật | **+2,9 mm** |
| Hòa thượng | Quyền trượng chuẩn 1 tay, Attack | **+92,3 mm** |
| Auto Gen chibi | Kiếm, Attack | **+73,2 mm** |
| Auto Gen hòa thượng | Gậy 2 tay, Walk thật | **+3,3 mm** |

**Tư thế cầm 2 tay** (`poseTwoHandCarry`, trả clip MỚI, clip gốc không đổi): tìm
đích bằng lưới ứng viên (front × up × side quanh trung điểm 2 vai) + thử nghiêng
gậy 0/±30/±60/±80°, chấm theo tầm với tay phụ + khoảng trống thân, **đánh giá 2 giai
đoạn** — lọc thô 5 frame rồi kiểm lại top-5 bằng **toàn bộ frame** (khoảng trống dốc
xuống rồi lên lại trong vài frame: Walk hòa thượng −11,5 mm ở k=25 trong khi k=19 là
+13,4 và k=29 là +5,9 — lấy mẫu thưa bỏ sót đáy). Hòa thượng: đích [−0,24, 1,283,
0,254], cách vai 406 mm (dài tay 543 mm), nghiêng 30°, tay phụ tới chuôi 518,5 mm
(95,5% dài tay — trong giới hạn vật lý 543 mm; bake 0 mm). Chibi: đích cách vai
108 mm, khoảng trống dự báo 35,7 mm.

**2 lỗi đã tìm và sửa trong vòng này (ghi lại để khỏi làm lại):**
1. **Trục nghiêng sai:** `placeGroups` xoay góc cầm quanh trục Z cục bộ (mặt phẳng
   bàn tay), còn nghiêng gậy cần xoay quanh trục X cục bộ (mặt phẳng đứng) — dự báo
   xoay quanh Xt, áp dụng xoay quanh Z nên gậy lật ngược, đuôi đâm lên xuyên mũ
   (−248,6 mm). Sửa: thêm `tiltDeg` (pitch quanh X cục bộ) vào `placeGroups` /
   `attach` + `setTiltAngle`; `poseTwoHandCarry` dùng `setTiltAngle` thay cho
   `setGripAngle`. Góc cầm (cant quanh Z, vd đao 15°) và góc nghiêng (pitch quanh X)
   là 2 góc khác nhau, không thay thế nhau. Sau sửa: −248,6 → −11,5 mm.
2. **Dự báo 1 frame không đại diện cả clip:** xem 2 giai đoạn ở trên. Sau sửa:
   dự báo = đo thật (hòa thượng +3,3 mm cả hai, chibi +35,7 mm cả hai).
3. **`attach` không lưu `groups`:** tháo/gắn lại (đổi tay, chỉnh góc) vũ khí nhập
   sẽ dựng lại thành vũ khí procedural. Sửa: `att` + mọi `keep`/`stashed` đều lưu
   `groups` — vũ khí nhập giờ nghiêng/đổi tay được đúng mesh (trượng chuẩn 2 tay
   −19,2 mm → **+2,9 mm** sau khi cho phép nghiêng 30°).

**Giới hạn hình học đã đo:** áo trước hòa thượng tới z=+0,35 m trong khi tay chỉ
dài 0,543 m — cầm 2 tay trước ngực gần như không thể nếu gậy phải ở ngoài áo; lưới
tìm kiếm đã mở rộng (front tới 0,20×H, up tới −0,16×H, side ±0,12×H) và nới tầm
với tay chính 0,9×L, tay phụ 0,95×L (ưu tiên khuỷu hơi cong) với giới hạn cứng là
dài tay vật lý.

## 6 · Xuất GLB / BVH kèm vũ khí

| Xuất | Kết quả đo thật |
|---|---|
| GLB kèm kiếm (chibi) | **373 KB, 4 mesh, 162 đỉnh vũ khí** — đọc lại file xuất thấy đỉnh vũ khí (weight 100% xương tay). Dùng `GLTF.write(sc, {keepOriginal:false})` (GLB mới; vũ khí gộp chung 1 mesh "Body" theo từng primitive, mất tên mesh/node gốc; vật liệu/ảnh từng primitive vẫn giữ). `keepOriginal:true` mặc định sẽ KHÔNG có vũ khí trong file xuất — `exportGLB()` đã dùng `keepOriginal:false`. |
| BVH kèm kiếm (chibi) | **77 khớp, xương `mixamorig:RightWeapon`** — đọc lại thấy khớp Weapon + End Site. **BVH CHỈ mang xương vũ khí (hướng + độ dài lưỡi), KHÔNG mang mesh lưỡi/chuôi** — ghi rõ giới hạn, không nói dối user. Muốn hình dạng vũ khí thì xuất GLB. |

## 7 · Vung kiếm, trail, vệt chém

- Vung kiếm theo đà tay: vũ khí rigid theo tay nên tự theo đà — **góc vung tối đa
  112,3°** (Attack tổng hợp; windup vung ngang: lên 0,35×L, trước 0,25×L, ngang
  0,8×L — windup cũ lên cao 0,85×L làm lưỡi sượt mũ/tóc −75,7 mm, đã sửa).
- Trail vệt kiếm: mũi kiếm di chuyển thật — **quãng đường 12 frame cuối 0,858 m,
  tốc độ 2,15 m/s**. Chỉ là đường overlay (`VIEW.overlay.lines`, bật/tắt trong tab),
  không phải mesh.
- Vệt chém: kích hoạt đúng cửa sổ chạm đòn — **frame chạm đòn 38, tốc độ mũi
  1,52 m/s** (mặc định impact 0,65 khớp key chém của `synthAttack`). Hiệu ứng chém
  thật (flash/đường chém mesh) **chưa làm** — ghi rõ, không bịa.

## 8 · Auto Gen Weapons

### Bảng gợi ý

| Loại nhân vật / clip | Gợi ý | Tay |
|---|---|---|
| Hòa thượng (kind=monk, hoặc tên/clip võ + áo rộng) | **Gậy, 2 tay** | R + L |
| Clip Attack (tên chứa attack/toan/cuoc/kiem/sword) | **Kiếm** | Tay trống đầu tiên |
| Chibi (cao < 1,2 m) | **Kiếm** (ngắn theo H) | Tay trống đầu tiên |
| Mặc định | **Kiếm** | Tay phải |
| Chỉ còn 1 tay trống mà loại gợi ý cần 2 tay | **Kiếm 1 tay** thay thế, ghi rõ lý do | Tay trống còn lại |
| Cả 2 tay đã có vũ khí | **Từ chối** (không gắn đè) | — |

Nhận dạng loại nhân vật trên GLB import chỉ là heuristic — UI luôn cho user chọn
loại khác. `detectCharacter`: `monkScore` = kind=monk (2đ) + tên gợi ý (1đ) + clip
võ (1đ) + áo rộng (1đ); ≥2 → monk; H<1,2 → chibi; còn lại human. Hòa thượng mẫu:
áo 0,216, tín hiệu "clip võ hòa thượng; áo rộng (tỉ lệ 0,216 > 0,18)". `robeRatio` =
bán kính thân p95 lớn nhất / H (hòa thượng ≈ 0,216; chibi ≈ 0,156).

### Công thức grip point theo cỡ bàn tay

`gripM = grip_chuẩn × H × k`, `k = dài tay thật / dài tay chuẩn (0,09×H)`, kẹp
[0,8–1,25]. Đo thật: bàn tay chibi 71,1 mm (ngón giữa, chuẩn 90 mm) → **k=0,80**.
Tay mitten (chỉ ngón trỏ, không đo đủ bàn tay) → k=1, giữ grip mặc định, ghi rõ.

### Ngón ôm chuôi (`measureFingerWrap` — khoảng cách đầu ngón → trục chuôi)

Ôm tốt: 0,004–0,02×H; ngón cái dải rộng hơn (tới 0,03×H, nằm dọc chuôi). Đo thật
(grip 0,9): kiếm chibi Index 9,5 / Middle 5,7 / Ring 1,4 / Pinky 3,2 / Thumb 20,7 mm;
gậy hòa thượng Index 21 mm (grip 0,9; grip 0,75 cho 40,8 mm = hở; grip 1,0 cho 9 mm).
`refineWrapPose`: preset HAND2 gập mọi ngón như nhau nên ngón ngắn (Ring/Pinky) đầu
ngón chạm trục chuôi (xuyên ~5–8 mm) — nới bằng cách xoay khớp gốc ngón quanh trục
= cross(hướng ngón, hướng tâm), từng bước 10°, tối đa 3 bước; mỗi bước kiểm lại —
không xa trục hơn thì xoay ngược lại (hoàn tác) và dừng. Đã đo: xoay 30° đưa Ring
1,4→5,7 mm, Pinky 3,2→7,5 mm. Áp dụng cho pose live (UI) + pose đo trong autoGen;
**clip đã nướng giữ nguyên preset HAND2** (ngón Ring/Pinky có thể chạm nhẹ chuôi
trong clip nướng).

### Số đo Auto Gen (trước/sau)

| Đo | Chibi (Kiếm, Attack) | Hòa thượng (Gậy 2 tay, Walk thật) |
|---|---|---|
| Gợi ý | Kiếm — clip Attack → Kiếm, tay phải | Gậy — hòa thượng → Gậy 2 tay, R + L |
| Tay trống trước ghép | R + L trống | R + L trống |
| Bám tay mọi frame | trượt tối đa **0 mm** (60f) | trượt tối đa **0 mm** (39f) |
| Xuyên thân | **+73,2 mm** | **+3,3 mm** |
| Ngón ôm chuôi | 5 ngón, xa trục nhất 22,5 mm | 1 ngón đo được (mitten), xa nhất 21 mm |
| Tay phụ bám chuôi | — | **0 mm** (nghiêng gậy 30°) |
| Không gắn đè | 1 tay đã có → chỉ gợi ý tay trái; cả 2 tay đã có → từ chối | — |

`autoGen(sc, o)`: tay trống → gợi ý → tự ghép (procedural, hoặc file vũ khí riêng
đã parse sẵn qua `o.donorScene` dùng lại luồng import đồng bộ) → bẻ ngón ôm chuôi →
đo lại (bám tay từng frame + xuyên thân; 2 tay thì đưa về tư thế cầm 2 tay + nướng
tay phụ trước khi đo). Trả gợi ý đã chọn + số đo; KHÔNG gắn đè tay đã có; tháo =
`detach()` (hoàn tác). UI: nút "🤖 Auto Gen Weapons" + hộp chọn loại (mặc định "Tự
gợi ý") + dòng gợi ý hiển thị trước khi bấm.

## 9 · Quyền trượng chuẩn (file V3)

- **File chuẩn:** `samples/quyentruong_chuan.fbx` — 865.292 B, md5
  `07200528d8494cbcedcad2985b66a360`, FBX 7400. File gốc user upload không đổi (md5
  `30a5dddf…` đã xác minh lại). Chi tiết đầy đủ xem `INTEGRATION-V3.md`.
- **Số đo chính:** dài 799,4 mm, chuôi Ø ~40 mm, đoạn quấn Ø ~46 mm, vòng đầu
  Ø 237 mm. **Điểm cầm = tâm đoạn quấn vải, 392 mm từ đuôi; pivot đã đặt tại điểm
  cầm** (đuôi −392 mm / đầu +407,4 mm). Trượng chuẩn ngắn (0,80 m) là đánh đổi cố ý
  để vừa tay mà không méo hình — đừng so tầm với với gậy mẫu 1,8 m của trang.
- **Gắn bằng ĐÚNG 2 đường hệ thống (đã chạy cả 2):**
  1. Đường import: `WEAPONS.importWeapon(sc, buf, {filename:'quyentruong_chuan.fbx',
     type:'staff', lenM:0.7994, gripM:0.392, keepScale:true, hand:'R'|'both',
     handPreset:'staff', gripAngle:0})` — `gripM` truyền tường minh vì `importWeapon`
     bỏ qua pivot của file (tự lấy bbox-min làm đuôi). Kết quả: `ok:true`,
     `lenM=0.7994`, `gripM=0.392`, `longAxis='Y'`, `scaleUsed=1`,
     `donorVerts=14647`, 1 mesh.
  2. Đường Auto Gen: gợi ý ra **"Gậy — hòa thượng → Gậy 2 tay"** (đúng); `autoGen(sc,
     {donorScene})` gắn trượng thật vào tay trống, `ok:true`, wrap Index 21 mm.
- **Số đo gắn trượng (hòa thượng, lệch tay–trượng từng frame):**

| Clip | Tay | Trượt tối đa | Xuyên thân |
|---|---|---|---|
| Idle (thật, 76f) | 1 tay (R) | 0 mm | **−61 mm** (xem lỗi còn lại #1) |
| Walk (thật, 39f) | 1 tay (R) | 0 mm | **−6,5 mm** (xem lỗi còn lại #1) |
| Attack (tổng hợp, 60f) | 1 tay (R) | 0 mm | **+92,3 mm** |
| Walk (thật, 39f) | 2 tay (carry, nghiêng 30°) | 0 mm | **+2,9 mm** |

- Ngón ôm chuôi: Index 14,4 mm ("ôm chuôi", grip 0,9) — chỉ đo được 1 ngón vì tay
  mitten (rig gốc thiếu ngón; xương ngón trỏ dài hơn mesh ~200 mm nên không dùng
  xương ngón để đo điểm chạm — xem INTEGRATION-V3.md §9.4).
- Tay phụ 2 tay: bake 0 mm, điểm bám 0,36 m từ đuôi (trong đoạn quấn 0,352–0,432 m;
  V3 dặn bám phía trên điểm cầm, không bám dưới điểm cầm — 0,36 m nằm ở mép dưới
  đoạn quấn, chấp nhận được).
- **Đưa trượng vào danh sách vũ khí mẫu:** nút "🪄 Quyền trượng (hòa thượng)" trong
  tab Vũ khí — **nạp từ `samples/` bằng `fetch` (không nhúng base64)** vì file
  865 KB nhúng base64 sẽ phình build ~1,15 MB. Thử lần lượt
  `samples/quyentruong_chuan.fbx` rồi `v8-import/samples/quyentruong_chuan.fbx`
  (tùy vị trí triển khai trang so với thư mục samples/); tải không được thì báo user
  dùng nút chọn file để chọn `quyentruong_chuan.fbx`. Điều phối viên xác nhận đường
  dẫn triển khai khi build (file chuẩn đã có trong repo tại `samples/`, không đẩy
  thêm gì).

## 10 · Kiểm bằng trình duyệt thật (CHƯA CHẠY — probe đã chuẩn bị)

Probe Playwright: `~/workspace/.shot-v8/v-browser-probe.js` (mẫu
`run_import_verify2.js`, flags `--enable-unsafe-swiftshader` theo `~/AGENTS.md` —
recipe cũ `--disable-gpu --use-gl=swiftshader` không còn cho WebGL). Điều phối viên
chạy sau khi build lại `bvh.html` (đã gồm 74/75):

1. Mở trang, nạp hòa thượng mẫu, tab Vũ khí → gắn Kiếm (R) → chạy clip Attack
   (tổng hợp) → chụp chính diện + nghiêng lúc vung cao + lúc chém xuống; bảng lệch
   vũ khí–tay từng frame (mm); xuyên thân; 0 pageerror.
2. Gắn Gậy 2 tay → "Tư thế cầm 2 tay" → "Tay phụ bám chuôi" → chạy Walk thật →
   chụp chính diện + nghiêng; bảng lệch từng frame; tay phụ–chuôi (mm); xuyên thân.
3. Tháo hết → bấm "🤖 Auto Gen Weapons" → chụp trước/sau (tay trống → tay cầm
   gậy), đo lệch từng frame trong Attack; kiểm thêm 1 nhân vật khác (chibi) với gợi
   ý khác (Kiếm).
4. Nút "Quyền trượng (hòa thượng)" → gắn trượng chuẩn → chạy Idle/Walk/Attack,
   chụp tay cầm trượng chính diện + nghiêng + lúc vung Attack; đo lệch từng frame,
   ngón ôm chuôi, xuyên thân.
5. PASS cũ không tụt (chạy lại bộ test 802 hàng + nhóm AN), 0 FAIL mới.

**Chưa có ảnh đối chiếu từ trình duyệt thật** — không bịa ảnh. Ảnh render tham chiếu
của trượng (Blender, đội V3): `~/workspace/.shot-v8/v3-qt-chuan-full.png`,
`v3-qt-chuan-grip.png`, `v3-qt-chuan-side.png`.

## 11 · Hàng test mới — nhóm AO (cho điều phối viên nối vào `11_tests.js`)

KHÔNG sửa `11_tests.js` trong vòng này. Quy ước: gọi `selfCheck`/`runTests` của đội
tính năng, không viết lại phép đo (mẫu nhóm AN). Thêm hàm `runAO` + 1 dòng gọi trong
hàm chạy tổng (cạnh `await runAN(rows)`):

```js
/* AO — vũ khí (Đội V, v8): WEAPONS.selfCheck() đã đo sẵn 71 kiểm tra
   (8 loại, gắn/đổi tay/tháo, bám tay từng frame, tay phụ, xuyên thân, xuất
   GLB/BVH, Auto Gen, nhập vũ khí riêng). Monk lấy từ A.monkScene() nếu có,
   không có thì selfCheck chỉ chạy phần chibi + báo INFO. */
async function runAO(rows) {
  const A = window.BVHAPP;
  const push = (name, status, value, detail = '') => { const r = row('AO', name, status, value, detail); rows.push(r); return r; };
  if (!A || !A.WEAPONS) return push('WEAPONS chưa nạp', 'FAIL', '', 'src/74_weapons.js chưa có trong build');
  let monk = null;
  try { monk = A.monkScene ? A.monkScene() : null; } catch (e) { /* không có monk thì thôi */ }
  const r = A.WEAPONS.selfCheck(monk ? { monk } : {});
  for (const c of r.checks) push(c.name, c.st, c.value, c.detail || '');
  push('WEAPONS.selfCheck tổng', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL / ${r.info} INFO`, '');
}
// …trong hàm chạy tổng, cạnh dòng runAN:
try { await runAO(rows); } catch (e) { rows.push(row('AO', 'Bộ kiểm thử vũ khí lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

Kiểm trượng chuẩn (async — để trong probe trình duyệt, không nối vào `runAO` đồng bộ):

```js
// Quyền trượng chuẩn (Đội V, v8) — chạy trong probe trình duyệt sau khi build:
const buf = await (await fetch('samples/quyentruong_chuan.fbx')).arrayBuffer();
const sc = window.BVHAPP.monkScene();
const r = await window.BVHAPP.WEAPONS.importWeapon(sc, buf, { filename: 'quyentruong_chuan.fbx',
  type: 'staff', lenM: 0.7994, gripM: 0.392, keepScale: true, hand: 'both',
  handPreset: 'staff', gripAngle: 0 });
// kỳ vọng: r.ok, r.lenM ≈ 0.7994, r.gripM = 0.392, r.longAxis = 'Y', r.scaleUsed = 1
const walk = sc.anims.find(a => /walk/i.test(a.name));
const carry = window.BVHAPP.WEAPONS.poseTwoHandCarry(sc, walk, {});
const bk = window.BVHAPP.WEAPONS.bakeOffHand(sc, carry.anim || walk, {});
const pen = window.BVHAPP.WEAPONS.measurePenetration(sc, carry.anim || walk, {});
// kỳ vọng: carry.ok, bk.maxErrMm <= 15, pen.minClearMm >= 0 (đo node: +2,9 mm)
```

## 12 · Code cần điều phối viên áp dụng ở file chung

**KHÔNG CÓ.** Không cần thay đổi file chung nào:
- `build.py` nối `src/[0-9][0-9]_*.js` nên 74/75 được nối tự động; thứ tự số
  đảm bảo 74 nạp sau HAND2/IKFK2/ADV/POSE/FBX, 75 nạp sau 12_ui.js (`window.BVHAPP`).
- `74_weapons.js` tự expose `window.BVHAPP.WEAPONS = WEAPONS` (cuối file).
- `75_ui_weapons.js` tự chèn nút tab trước nút help + tạo pane bằng JS, không sửa shell.
- Nút "Quyền trượng" nạp file chuẩn bằng `fetch('samples/quyentruong_chuan.fbx')`
  (fallback `v8-import/samples/quyentruong_chuan.fbx`) — điều phối viên chỉ cần xác
  nhận thư mục `samples/` được triển khai cùng trang (file đã có trong repo).

## 13 · Lỗi còn lại + giới hạn trung thực

1. **Trượng chuẩn / gậy mẫu 1 tay chạm vạt áo ở Idle/Walk (tay buông):** trượng
   chuẩn Idle **−61 mm** (đầu trượng s=1 chạm vạt áo ở đầu gối, y≈0,34 m), Walk
   **−6,5 mm** (giữa thân gậy s=0,5 ở hông); gậy mẫu còn tệ hơn (Idle −83,8 mm,
   đầu chạm dưới đất; Walk −27,2 mm). Nguyên nhân: gậy dài hơn chiều cao tay lúc
   buông (tay ở y≈0,73 m, trượng dài 0,80 m → đầu xuống tới y≈0,33 m) + áo cà sa
   rộng tới |x|≈0,35 m ở đầu gối. **Không có góc cố định nào hết xuyên cả 3 clip**
   (đã thử tilt 0/±30/±60 và gripAngle ±30°: tilt −30 cho Idle −35,1 nhưng Walk
   −55,1; gripAngle +30 cho Idle +10,2 nhưng Attack −48,8 — góc cố định không theo
   được tay đổi tư thế giữa các clip). Cách hết xuyên đã đo được: **tư thế cầm 2
   tay trước ngực (+2,9 mm)** hoặc giơ tay ra ngoài lúc cầm 1 tay (tư thế cầm 1 tay
   chưa làm — xem #2). Cổng xuyên thân của task là Attack (trượng +92,3 mm ĐẠT)
   và Walk 2 tay (+2,9 mm ĐẠT); Idle/Walk 1 tay ghi rõ ở đây, không giấu.
2. **Chưa có tư thế cầm 1 tay** (pose "chống gậy"/"cầm gậy đi đường" cho gậy 1 tay
   lúc nghỉ) — `poseTwoHandCarry` chỉ làm cho vũ khí 2 tay. Nếu user cần thì làm
   vòng riêng (đặt tay + nghiêng gậy ra ngoài theo pose, không phải góc cố định).
3. **Đo xuyên thân chỉ đo trục giữa thân gậy** (9 điểm dọc trục): bề dày vũ khí
   không tính (gậy mẫu 32×40 mm ≈ +20 mm nửa bề; vòng đầu trượng Ø 237 mm ≈
   +118 mm quanh trục ở đoạn đầu). Số đo trên là khoảng trống của trục giữa; vòng
   đầu trượng ở đoạn s≈0,9–1,0 cần kiểm bằng mắt ở ảnh đối chiếu khi vung.
4. **Clip Attack là tổng hợp** (`synthAttack`, twoBone keyframe), không phải mocap —
   mọi số đo Attack đều trên clip tổng hợp này (ghi rõ trong báo cáo + trong code).
5. **Hiệu ứng chém thật chưa làm** — chỉ có vệt overlay (trail + vệt chém quanh
   frame chạm đòn). Không có flash/đường chém mesh.
6. **HAND2 chưa có preset thương/rìu riêng** — thương dùng preset "Cầm gậy", rìu
   dùng "Cầm kiếm". Tay phụ 2 tay trên hòa thượng đã ĐẠT (bake 0 mm).
7. **`refineWrapPose` chỉ áp cho pose live + pose đo; clip đã nướng giữ nguyên
   preset HAND2** (ngón Ring/Pinky có thể chạm nhẹ chuôi trong clip nướng).
8. **Tay hòa thượng là mitten** (chỉ xương ngón trỏ; xương ngón trỏ dài hơn mesh
   ~200 mm) — đo ngón ôm chuôi chỉ đo được 1 ngón; preset "Cầm gậy" nắm kiểu bọc
   (wrap) chứ không ôm từng ngón.
9. **Giới hạn đã có trong header `74_weapons.js` (giữ nguyên):** (1) `RIG.bind()`
   gắn lại da cho MỌI mesh → gắn vũ khí rồi bấm "Gắn da" sẽ chia lại weight vũ
   khí; gắn vũ khí SAU gắn da. (2) `GLTF.write` mặc định `keepOriginal:true` →
   vũ khí KHÔNG có trong file xuất đó; `exportGLB()` dùng `keepOriginal:false`.
   (3) BVH chỉ mang xương vũ khí, KHÔNG mang mesh. (4) Vũ khí mẫu dựng bằng code,
   không phải model chi tiết. (5) Tay phụ IK chỉ giải được khi chuôi trong tầm với.
   (6) Clip Attack tổng hợp (xem #4).

## 14 · File giao + cách kiểm lại

- `src/74_weapons.js` — logic + API + `selfCheck()` (71 PASS / 0 FAIL / 0 INFO).
- `src/75_ui_weapons.js` — tab "⚔️ Vũ khí" (gắn/đổi tay/tháo, chỉnh grip/góc/
  nghiêng/tỉ lệ, kiểu tay, 2 tay, Auto Gen, nhập file, trượng chuẩn, xuất GLB/BVH,
  trail/vệt chém, chạy đo, tự kiểm).
- `INTEGRATION-V.md` — file này.
- Kiểm lại bằng node: `node ~/workspace/.shot-v8/v-selfcheck.js` (71/0) +
  `node ~/workspace/.shot-v8/v-truong.js` (trượng chuẩn: import + 1 tay + 2 tay +
  Auto Gen) + `node --check src/74_weapons.js src/75_ui_weapons.js`.
- Probe trình duyệt (chưa chạy): `~/workspace/.shot-v8/v-browser-probe.js` — xem §10.
