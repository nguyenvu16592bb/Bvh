# INTEGRATION-F — Sửa đặt khớp Skeleton AI theo hình học thật + hiệu chuẩn chibi (vòng v8, đội F)

- File sửa duy nhất: `src/56_skelai.js` (434 → 681 dòng; md5 `66c77997…`, `node --check` OK).
- Không đẩy GitHub. Không sửa file khác, không sửa `src/09_rig.js` (chỉ đọc), không chạy `build.py` — `bvh.html` vẫn là bản cũ md5 `8a63c271…`, điều phối viên build lại sau.
- Đo bằng node (nạp `01_math, 02_skel, 03_gltf, 09_rig, 10_pose, 34_rigcheck, 56_skelai` qua `vm`):
  đo TRƯỚC `measure-f-before.js` → `measure-f-before.json` (đo độc lập, không dùng code SKELAI);
  đo SAU `measure-f-after.js` → `measure-f-after.json` (dùng chính `SKELAI.measurePlacement` + cổng chốt);
  đường đẩy tay / kiểm gương `measure-f-push.js`.

## 1. Nguyên nhân gốc từng lỗi (đã đo, file `assets/hoathuong2.glb`, H = 1,998 m, 3,17 đầu, robe=true)

Fixture khớp đúng ảnh chụp của user: 27 khớp, đúng 8 khớp tin cậy thấp, đúng các giá trị
tin cậy tay/chân (LeftHand 5%, LeftHandEnd 0%, LeftUpLeg/RightUpLeg 35%, LeftLeg/RightLeg 10%).
(H trên node là 1,998 m; ảnh chụp live ~1,2 m là cùng file đã scale — tỉ lệ hình học như nhau.)

### LỖI 1 — Tay trái đè vào thân
- Cơ chế thật: lát cắt snap quanh bàn tay chứa cả điểm thân/áo (bán kính lát `latMax = 0,1·H` ≈ 200 mm,
  áo rộng, tay sát thân) → tâm lát bị kéo vào thân. Đo TRƯỚC: snap `RightHand` bị kéo **98,7 mm**
  và được áp dụng, trong khi `LeftHand` lệch **108,9 mm** bị từ chối (> 5% H = 99,9 mm) →
  **lệch đối xứng 98,7 mm** (tay phải bị kéo vào thân, tay trái ở nguyên layout). Ngưỡng 5% H quá lỏng.
- Sửa: (a) snap tay/cẳng tay loại điểm nằm trong capsule thân (trục Hips→Neck, r = torsoHalf + 10 mm)
  khỏi phép tính tâm lát; (b) ngưỡng snap tay hạ xuống **3% H**; (c) kiểm gương (mục 6);
  (d) đẩy tay ra khỏi thân tới clearance ≥ 10 mm (đích 10,5 mm, xem mục 3).
- Đo SAU: cả hai tay đều bị từ chối snap ở 3% H (L 108,9 / R 98,4 mm) → giữ layout đối xứng,
  **lệch đối xứng 98,7 → 0 mm**; clearance tay L 352,2 / R 308,9 mm (ngoài thân).

### LỖI 2 — Chân trái lệch vẹo
- Cơ chế thật: áo dài là hình nón rỗng — gối ước lượng nằm trong lòng áo, cách mặt vải > 60 mm,
  không có điểm nào gần gối. Đo TRƯỚC: snap `RightUpLeg` có **n = 0 điểm**, `LeftLeg`/`RightLeg`
  lệch 113,4 / 158,7 mm (bị từ chối); snap kéo gối về tâm áo. Layout cộng sẵn gối chệch trước
  `+0,015·H` = +30 mm → **gối chệch trước 33,9 mm** so với đường hông–cổ chân (zigzag hông–gối–cổ chân).
- Sửa: khi `robe=true`, KHÔNG snap khớp chân theo mặt áo — giữ trục chân template từ hông;
  thẳng trục chân (mục 4); bàn chân đặt ở cao độ mép áo.
- Đo SAU: gối lệch trục **3,6 → 0 mm**, gối chệch trước **33,9 → 5,7 mm** (mục tiêu 5–10 mm),
  cổ chân |Δx| vs gối **7 → 0 mm**, bàn chân hướng trước **±2° → 0°**; bàn chân y = 121 → **20 mm**
  (mép áo = điểm mesh thấp nhất + 1% H).

### LỖI 3 — Xương sai với nhân vật chibi
- Cơ chế thật: áo che khe chân → `crotch=null`, `legX=null` (đo thật) nên `p.leg`/`p.hip` rơi về
  template theo số đầu gần nhất (chibi3: leg 0,30, hip 0,06) — không khớp chân thật bị áo che;
  tay dài từ `reach` đo được nhưng không kẹp với bề rộng thân.
- Sửa: khi số đầu đo được ≤ 6,5: vai lấy đúng `shHalf` đo thật (không để template người thường lấn);
  độ dài tay từ `reach` nhưng kẹp để cổ tay ≥ torsoHalf + 15 mm; chân áo dài kết thúc ở mép áo,
  bàn chân không đặt dưới mép áo hay ngoài biên áo theo x; tin cậy thấp của khớp chân giữ nguyên
  trung thực (không nâng khống).

## 2. Hàm / tham số đã đổi + ngưỡng số

| Chỗ sửa | Nội dung |
|---|---|
| `snapToSection(pts, pos, axis, len, H, opts)` | Thêm `opts.maxDist` (mặc định 5% H), `opts.excludeCapsule {a, b, r}` — bỏ điểm trong capsule thân khỏi tâm lát |
| Snap tay (`HAND_SNAP` = ForeArm/Hand L/R) | `maxDist = 3% H` + loại điểm capsule thân (r = torsoHalf + 10 mm) |
| Snap chân khi `robe=true` (`LEG_JOINTS`) | Bỏ hẳn snap, ghi `reason: 'áo dài che chân — giữ trục chân template từ hông…'` |
| Đẩy tay (sau snap + cân đối xứng) | Bàn tay/cổ tay nào clearance < 10 mm thì dời CHỈ khớp tay (Hand + HandEnd, cùng offset) ra ngoài theo phương ngang xa tâm thân tới clearance **10,5 mm** (10 mm yêu cầu + 0,5 mm dự phòng sai số khi trục thân nghiêng); ghi `snap[name].pushedMm`; đẩy > 5% H → `jointConf ≤ 25` + ghi chú |
| Thẳng trục chân (mỗi chân) | Gối lên đường hông–cổ chân (mặt phẳng x–y, giữ y), z gối = z đường thẳng **+ 7,5 mm**; cổ chân về thẳng dưới gối (\|Δx\| ≤ 15 mm, thực tế ≈ 0); bàn chân hướng +Z (ngón trước cổ chân, x = x cổ chân, giữ độ dài bàn chân đo được, tối thiểu 0,05·H) |
| Bàn chân áo dài | y = điểm mesh thấp nhất + 1% H; x kẹp trong biên áo tại cao độ đó (p95 \|x\| − 10 mm); ngón y = minY + 0,5% H, hướng +Z |
| Hiệu chuẩn chibi (heads ≤ 6,5) | `p.sh = shHalf_đo/H`; `p.arm` ≥ (torsoHalf + 15 mm − shHalf)/cos(armAngle) để cổ tay không chui vào capsule thân |
| Kiểm gương (`plan.symDetail`) | Ghi độ lệch đối xứng TRƯỚC khi cân cho từng cặp (`{pair, errMm}`); một bên snap lệch gấp > 2 lần bên kia (chênh > 2 mm) → soi gương bên tốt (`snap[name].mirroredFrom`), kể cả khi một bên bị từ chối snap; không áp dụng cho khớp chân áo dài |
| `SKELAI.measurePlacement(sc, positions)` (mới, hợp đồng cố định) | Nhận scene + Map canon → [x,y,z] (world); trả `{ok, H, handBody:[{side, joint, clearanceMm, inside}], legAxis:[{side, kneeDevMm, kneeDevDeg, ankleDxMm, footFwdDeg, kneeFwdMm}], jointSurface:[{name, distMm}], notes}`. Capsule thân trục Hips→Neck, r = torsoHalf + 10 mm. Ngưỡng: tay OK ≥ 10 mm (FAIL < 0, WARN 0–10); gối lệch OK ≤ 15 mm (FAIL > 25, WARN 15–25); cổ chân \|Δx\| OK ≤ 15 mm (FAIL > 25, WARN 15–25); bàn chân ±30° so với +Z; gối không lùi sau đường thẳng quá 5 mm. Trả **số thô (không làm tròn)** để đo độc lập khớp ≤ 0,1 mm. `handBody` = cổ tay + đầu bàn tay mỗi bên (Hand, HandEnd) |
| Cổng chốt `commit(sc, opts)` | `opts.forceLow` = mảng tên canon user đã xác nhận. Khớp có `JOINT_PART` ∈ {Shoulders, Arms, Elbows, Wrists, Hands, Pelvis, Legs, Knees, Ankles, Feet} VÀ tin cậy < 50 VÀ không trong `forceLow` → trả `{ok:false, blocked:true, lowJoints:[{name, conf, part}], warnJoints:[...], missing:['Chốt xương AI bị chặn: N khớp tay/chân tin cậy <50% — xác nhận từng khớp ở tab Skeleton AI rồi chốt lại']}`; KHÔNG đẩy undo stack, KHÔNG tạo scene, KHÔNG xóa preview. Khớp thấp ngoài tập chặn (ngón, ngón chân, đầu, cột sống) chỉ cảnh báo |
| Sau chốt thành công | `res.jointErrors` = `measurePlacement` trên vị trí worldRest của scene vừa dựng + khoảng cách từng khớp tới mặt mesh |
| `planJoints` trả thêm | `placement` (measurePlacement của vị trí đã tính), `gate: {blockedBy:[...]}`, `symDetail` |
| `selfCheck()` | Thêm kiểm `measure-*` (tay–thân/trục chân) và `gate-*` (chặn đúng + preview còn) cho 3 mẫu; `commit-*` và `regen-commit` dùng `forceLow = plan.lowJoints` (cổng chốt mới chặn commit trần) |

## 3. Số đo trước / sau

### Hòa thượng thật `assets/hoathuong2.glb` (H = 1,998 m, 3,17 đầu, robe=true, 27 khớp)

| Chỉ số | TRƯỚC | SAU | Ngưỡng |
|---|---|---|---|
| Tay L clearance / Tay R clearance | 357,9 / 318,7 mm | 352,2 / 308,9 mm | ≥ 10 mm |
| Lệch đối xứng trước cân (tay) | 98,7 mm | **0 mm** | — |
| Gối lệch trục chân | 3,6 mm | **0 mm** | ≤ 15 mm |
| Gối chệch trước (kneeFwd) | 33,9 mm | **5,7 mm** | 5–10 mm, không lùi > 5 mm |
| Cổ chân \|Δx\| vs gối | 7 mm | **0 mm** | ≤ 15 mm |
| Bàn chân hướng trước | −2° / +2° | **0° / 0°** | ±30° |
| Bàn chân y | 121 mm | **20 mm** (mép áo) | — |
| Số khớp tin cậy < 50% | 8 | **8** (giữ trung thực, không nâng khống) | — |
| Cổng chốt không forceLow | (chưa có — chốt thẳng) | **blocked, 8 khớp, preview còn nguyên** | — |
| Chốt với forceLow đầy đủ | — | **27 khớp, jointErrors OK** | — |
| `jointErrors` vs đo độc lập lại | — | **chênh tối đa 0,0 mm** | ≤ 0,1 mm |
| Khoảng cách khớp–mặt mesh (hông/gối trong áo) | UpLeg n=0 / Leg 113–159 mm (snap hỏng) | UpLeg 138/228 mm, Leg 174/143 mm — ghi thật khoảng cách tới mặt vải (khớp nằm trong lòng áo rỗng) | — |

### Mẫu tổng hợp `RIG.build(RIG.defaults(kind),'mixamo',true)` → `stripRig` (đo bằng `measurePlacement`)

| Chỉ số | normal (H 1,778 m) TRƯỚC → SAU | chibi25 (H 0,999 m) TRƯỚC → SAU | monk (H 0,999 m) TRƯỚC → SAU |
|---|---|---|---|
| Tay clearance L/R | 547 / 562,6 → 546,5 / 562,1 | 90,4 / 85,3 → 90 / 84,9 | 179 / 178,7 → 179 / 178,6 |
| Gối lệch trục | 59,4 → **0** | 9,4 → **0** | 1,7 → **0** |
| Cổ chân \|Δx\| | 44,4 → **7,6** | 5,8 → **2** | 5,5 → **3,4** |
| Bàn chân hướng trước | ±15,4° → **0°** | ±10,2° → **0°** | ±11,5° → **0°** |
| Gối chệch trước | 11,4 → 7,5 | 6,5 → 7,5 | 8,3 → 7,5 |
| Khớp < 50% | 2 → 2 | 2 → 2 | 4 → 4 |

(Trước: đo độc lập trong `measure-f-before.js`; sau: `SKELAI.measurePlacement` trong `measure-f-after.js`.)

### Đường đẩy tay + kiểm gương (mẫu tay buông thõng, `measure-f-push.js`)
- monk `armAngle=70`: đẩy LeftHand 5,9 mm / RightHand 4,6 mm (cả HandEnd cùng offset) → clearance **10,5 mm** cả hai bên; `jointConf` giữ 82 (đẩy < 5% H).
- normal `armAngle=80`: đẩy 28,6 mm cả hai tay → clearance **10,2 mm**.
- chibi25 `armAngle=80`: kiểm gương kích hoạt — `LeftArm mirroredFrom RightArm` (snap lệch gấp > 2 lần).
- Nhánh hạ tin cậy (đẩy > 5% H): không ép được bằng fixture thường (analyze tự đo lại góc tay),
  đã xác minh bằng bản sao tạm với ngưỡng ép 0,001: `jointConf` LeftHand/RightHand **82 → 25**,
  `gate.blockedBy` gồm cả hai tay, ghi chú đầy đủ. (Bản sao ở `/tmp/f-test/`, không đưa vào repo.)

## 4. Kiểm lại
- `node --check src/56_skelai.js`: OK.
- `SKELAI.selfCheck()` (node): **39 PASS / 0 FAIL / 39** (thêm kiểm measure- và gate- cho 3 mẫu).
- Cổng chốt (node, cả 4 fixture): không forceLow → `blocked:true`, `previewKept:true`;
  forceLow đầy đủ → commit OK, 27 khớp, `jointErrors` khớp đo độc lập 0,0 mm.
- **Chưa chạy bộ test trình duyệt thật** (`~/workspace/.shot-v8/run_probe.js`): `bvh.html` hiện tại
  vẫn chứa `56_skelai.js` cũ — CHỈ chạy sau khi điều phối viên build lại. Khi đó kiểm:
  `node ~/workspace/.shot-v8/run_probe.js ~/workspace/Bvh/v8-import/bvh.html` — kỳ vọng nhóm AN
  (đo tay–thân/trục chân/bàn chân, cổng chốt, jointErrors ≤ 0,1 mm) PASS và tổng PASS không tụt
  khỏi 763, không FAIL mới. Chạy lại đo SAU: `node measure-f-after.js measure-f-after.json`
  (và `node measure-f-push.js` cho đường đẩy tay/kiểm gương).

## 5. Lỗi còn lại
- **Khuỷu tay chibi25**: `RightForeArm` (khuỷu) −1,6 mm trong capsule thân đo TRƯỚC — capsule dùng một
  `torsoHalf` đo ở thân dưới nên ước rộng quá ở cao độ khuỷu. Khuỷu không thuộc hợp đồng `handBody`
  (chỉ cổ tay + bàn tay) và không bị đẩy theo thiết kế (chỉ dời khớp tay, không dời cả cánh tay);
  ghi nhận để đội sau cân nhắc capsule thon theo cao độ.
- **Khoảng cách khớp–mặt mesh của hông/gối áo dài** (138–228 mm) là số thật — khớp nằm trong lòng áo
  rỗng, không phải lỗi đo; tin cậy chân thấp (35%/10%) được giữ nguyên trung thực và bị cổng chốt chặn
  cho tới khi user xác nhận từng khớp.
- **Snap tay chibi25 bị từ chối ở 3% H** (56,7 mm > 30 mm): tay mitten không có hình học cổ tay rõ
  để snap bám — giữ layout + cân đối xứng, clearance tay vẫn 85–90 mm nên không ảnh hưởng.
- Bộ test trình duyệt thật (nhóm AN của đội H) chưa chạy được cho tới khi build lại (mục 4).
