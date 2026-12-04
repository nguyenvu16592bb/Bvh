# INTEGRATION-I — Kiểm chứng Skeleton AI TRƯỚC/SAU sửa (vòng v8, Đội I)

- **Repo:** Bvh · **Build trước:** `bvh.html` md5 `8a63c271…`, 4.916.256 B · **Build sau (thực đo):** md5 `1ab67ad75bd6c6ae6a53588a2f22d6f9`, 5.174.631 B, 24.625 dòng — tích hợp đội F đặt khớp 56, đội G cổng chốt UI 57 + hiển thị chặn 59, đội H nhóm test AN, chuyển tiếp `{blocked:true}` ở 58.
- ⚠️ **LƯU Ý BUILD:** bản build được giao lúc bắt đầu giai đoạn 2 là md5 `2526b6a7a9ea3ade53e1856467be8c2c` (5.085.713 B, 23.606 dòng), đã xác minh có mặt lúc ~05:24. Nhưng file `bvh.html` **bị ghi đè lúc 05:45:33** (5.174.631 B, 24.625 dòng, md5 `1ab67ad7…`) — **trước** các lần chạy thành công (monk 05:59, chibi 06:03, tripo 06:08). **Mọi số đo SAU trong báo cáo này đo trên build `1ab67ad7…`, không phải bản `2526b6a7…` được giao.** Số preview chibi ở lần chạy toàn cục lúc ~05:26–05:35 (có thể vẫn trên bản cũ) khớp hệt số sau này, gợi ý bản rebuild không đổi hành vi SKELAI, nhưng đó chỉ là gợi ý — muốn khẳng định cho đúng bản `2526b6a7…` thì phải chạy lại trên đúng file đó (hiện không còn trên đĩa).
- **Cách kiểm:** cùng một script, chạy bằng trình duyệt thật (Playwright headless, Chromium 1255, `--enable-unsafe-swiftshader`, viewport 1280×900), bấm UI thật: tab Skeleton AI → `#skGo` → `#skCommit` → tick cổng → `#skForceCommit`. Ảnh chính diện + bên hông ở trạng thái ghost preview và sau khi chốt (`VIEW.setView('front'/'left')` + `frameAll()`), mesh về tư thế nghỉ trước khi chụp.
- **Script:** `~/workspace/.shot-v8/run_skelai_verify1.js` (chạy 1 đối tượng / 1 browser; bản giai đoạn 1 `run_skelai_verify.js` chạy cả 3 trong 1 browser hay chết giữa chừng khi nhiều probe song song — xem mục Môi trường).
- **Dữ liệu:** baseline `~/workspace/.shot-v8/skelai-baseline.json` · sau sửa `~/workspace/.shot-v8/skelai-verify-after.json` (gộp từ `skelai-after-{monk,chibi,tripo}.json`) · ảnh `~/workspace/.shot-v8/skelai-base-*.png` / `skelai-after-*.png`.
- **Pageerror / console error: 0** ở cả 2 vòng, cả 3 đối tượng.

## 1 · Bảng TRƯỚC / SAU theo đối tượng

Số đo tay–thân / trục chân / hướng bàn chân / cổ chân–gối dưới đây là **số tự tính độc lập** (cùng công thức 2 vòng, để so sánh công bằng). Cột `measurePlacement` là API chính thức mới của đội F — khớp với số tự tính (xem mục 3).

### Hòa thượng mẫu nhúng sẵn (tái-gen trên rig đã có — đúng trường hợp user chụp)

| Chỉ số | TRƯỚC | SAU | Ngưỡng AN | Kết luận |
|---|---|---|---|---|
| Khớp preview | 27, Basic 35, mixamo | 27, Basic 35, mixamo | — | Không đổi |
| Khớp tin cậy < 50% | **8**: LeftHand 5%, LeftHandEnd 0%, RightHand 5%, RightHandEnd 0%, LeftUpLeg 35%, RightUpLeg 35%, LeftLeg 10%, RightLeg 10% | **8, y hệt tên + %** | — | Không đổi — nhưng giờ **bị chặn chốt** (mục 2) |
| Tay–thân L / R (clearance capsule, mm) | +358,9 / +319,6 | +352,2 / +308,9 | ≥ 10 | Đạt, dư lớn. Tay hơi gần thân thêm ~7–11 mm so với trước (vị trí tay đổi nhẹ) nhưng vẫn cách xa |
| Lệch trục chân L / R (gối tới đường hông–cổ chân) | **34,0 mm / 14,65°** | **5,7 mm / 2,12°** | ≤ 15 mm | **Sửa rõ rệt** — gối gần như thẳng (lệch ngang 0 mm, chỉ còn lệch trước 5,7 mm, xem mục 3) |
| Hướng bàn chân L / R (so với +Z) | −2° / +2° | 0° / 0° | ±30° | Đạt, nay thẳng hẳn |
| Cổ chân so với gối Δx L / R | +7 / −7 mm | 0 / 0 mm | \|Δx\| ≤ 15 mm | Đạt |
| Điểm test rig sau chốt | 93 (18 PASS / 3 WARN / 0 FAIL) | 93 (18 / 3 / 0) | — | Không đổi (điểm test không phản ánh vị trí khớp — đúng như cảnh báo trong panel cổng) |
| Gắn da | 14.948 đỉnh, 0 chưa gắn | 14.948 đỉnh, 0 chưa gắn | — | Không đổi |

### Chibi chưa rig A-pose (`samples/chibi_chua_rig_A_pose.glb`, 3.021 đỉnh)

| Chỉ số | TRƯỚC | SAU | Ngưỡng AN | Kết luận |
|---|---|---|---|---|
| Khớp preview | 27, Basic 35, mixamo | 27, Basic 35, mixamo | — | Không đổi |
| Khớp tin cậy < 50% | 2: LeftHandEnd 3%, RightHandEnd 3% | 2, y hệt | — | Không đổi — giờ bị chặn chốt (mục 2) |
| Tay–thân L / R (mm) | +76,5 / +74,5 | +82,7 / +80,6 | ≥ 10 | Đạt, tay xa thân hơn trước ~6 mm |
| Lệch trục chân L / R | 11,9 mm / 10,41° | 7,4 mm / 6,5° | ≤ 15 mm | Cải thiện (lệch ngang ~0 mm, chỉ còn lệch trước 7,5 mm) |
| Hướng bàn chân L / R | +10,7° / −10,7° | 0° / 0° | ±30° | **Sửa rõ rệt** — bàn chân nay hướng thẳng trước |
| Cổ chân so với gối Δx L / R | +5,7 / −5,7 mm | −3,0 / +3,0 mm | \|Δx\| ≤ 15 mm | Đạt (độ lớn giảm; dấu đổi do đối xứng qua mặt phẳng giữa thân) |
| Điểm test rig sau chốt | 93 (18 / 3 / 0) | 93 (18 / 3 / 0) | — | Không đổi |
| Gắn da | 3.021 đỉnh, 0 chưa gắn | 3.021 đỉnh, 0 chưa gắn | — | Không đổi |

### Tripo rig (`samples/walk_tripo.glb`)

| Chỉ số | TRƯỚC | SAU | Ngưỡng AN | Kết luận |
|---|---|---|---|---|
| Khớp preview | 27, Basic 35, tripo | 27, Basic 35, tripo | — | Không đổi |
| Khớp tin cậy < 50% | 2: LeftHandEnd 3%, RightHandEnd 3% | 2, y hệt | — | Không đổi — giờ bị chặn chốt (mục 2) |
| Tay–thân L / R (mm) | +516,3 / +535,6 | +516,3 / +535,6 | ≥ 10 | Đạt, không đổi |
| Lệch trục chân L / R | 21,1 mm / 8,79° | 7,5 mm / 3,13° | ≤ 15 mm | Cải thiện (lệch ngang ~0 mm, chỉ còn lệch trước 7,5 mm) |
| Hướng bàn chân L / R | +18,6° / −18,6° | 0° / 0° | ±30° | **Sửa rõ rệt** — bàn chân nay hướng thẳng trước (trước chĩa ra ngoài gần 19°) |
| Cổ chân so với gối Δx L / R | +8 / −8 mm | −3,0 / +3,0 mm | \|Δx\| ≤ 15 mm | Đạt |
| Điểm test rig sau chốt | 94 (16 / 2 / 0) | 94 (16 / 2 / 0) | — | Không đổi |
| Gắn da | 1.931 đỉnh, 0 chưa gắn | 1.931 đỉnh, 0 chưa gắn | — | Không đổi |

**Số đo sau chốt = số đo preview, giống hệt cả 3 đối tượng** — commit tái hiện đúng vị trí khớp đã xem trước.

## 2 · Cổng chốt (đội G) — lỗi gốc "8 khớp thấp vẫn chốt" ĐÃ ĐƯỢC CHẶN

| Kiểm tra | Hòa thượng | Chibi | Tripo |
|---|---|---|---|
| Bấm `#skCommit` trực tiếp khi còn khớp chặn | **Bị chặn** — không tạo xương, không xóa preview | **Bị chặn** | **Bị chặn** |
| Panel đỏ `#skGate` hiện | Có: "⛔ Cổng chốt xương AI: 8 khớp chưa đủ tin cậy — chưa chốt được (0/8 đã xác nhận)", liệt kê từng khớp + % + lý do (vd. "Cổ tay trái: không đo được cổ tay — bàn tay thiếu hình học") | Có: 2 khớp (0/2), lý do "không thấy hình học bàn tay — bàn tay mitten" | Có: 2 khớp (0/2), lý do như chibi |
| Ghost preview còn nguyên sau khi bị chặn | Có (`SKELAI.getPreview()` còn sống) | Có | Có |
| Nút `#skForceCommit` | Disabled cho tới khi tick đủ 8/8 | Disabled tới khi tick đủ 2/2 | Disabled tới khi tick đủ 2/2 |
| Tick từng checkbox `.skGateChk` qua UI → bấm `#skForceCommit` | Chốt được: 27 khớp, test 93 | Chốt được: 27 khớp, test 93 | Chốt được: 27 khớp, test 94 |
| Không có nút "chốt tất cả một bấm" | Đúng — phải tick từng khớp | Đúng | Đúng |

Kết luận: **đúng thiết kế mới, không bypass** — script chỉ tick checkbox qua UI thật rồi bấm nút force của UI; không gọi `SKELAI.commit` trực tiếp, không sửa `forceLow` bằng tay.

## 3 · Đối chiếu chéo: số tự tính vs `SKELAI.measurePlacement` (đội F, mới có ở bản sau)

- API `SKELAI.measurePlacement(sc, positions)` **đã có** ở bản sau (`hasMeasure: true`; bản trước `false`). Trả `handBody[]`, `legAxis[]`, `jointSurface[]`, `notes`.
- **Tay–thân khớp ≤ 0,1 mm:** monk LeftHand 352,181 (API) vs 352,2 (tự tính); RightHand 308,853 vs 308,9. Chibi 82,712 vs 82,7; 80,595 vs 80,6. Tripo 516,279 vs 516,3; 535,623 vs 535,6.
- **Trục chân — hai cách đo tách thành phần khác nhau nhưng nhất quán:** API đo lệch gối trong mặt phẳng XY (`kneeDevMm`) + lệch trước theo Z (`kneeFwdMm`) riêng; tự tính đo khoảng cách 3D tới đoạn hông–cổ chân. Cả 3 đối tượng: `kneeDevMm ≈ 0`, `kneeFwdMm` = 5,72 (monk) / 7,5 (chibi, tripo) — và số tự tính 3D = √(kneeDev² + kneeFwd²): 5,7 / 7,4 / 7,5 mm. **Gối nay chỉ còn lệch về phía trước, lệch ngang = 0.** Giá trị 7,5 mm giống hệt ở chibi và tripo (và 5,72 mm ở monk) cho thấy layout đặt gối chìa trước một hằng số — là lựa chọn thiết kế, không phải đo từ mesh; vẫn trong ngưỡng (gối không lùi > 5 mm; ở đây gối chìa *trước*).
- **Báo cáo sai số sau chốt:** `res.jointErrors` (trả từ commit) **bằng đúng** kết quả `measurePlacement` độc lập trên rig đã chốt, cả 3 đối tượng.
- Ngưỡng AN: tay clearance ≥ 10 mm ✓ (nhỏ nhất là chibi 80,6 mm); `kneeDevMm` ≤ 15 mm ✓ (0); `|ankleDxMm|` ≤ 15 mm ✓ (0–3,0); `footFwdDeg` trong ±30° ✓ (0° cả 3); `kneeFwdMm` ≥ −5 mm ✓ (+5,7 / +7,5).

## 4 · Nhận xét ảnh đối chiếu

- **Monk chính diện (preview + committed, trước/sau):** ghost khớp đúng tay mesh ở cả 2 bản; tư thế T-pose, tay dang ngang, tay không đè vào thân ở tư thế nghỉ — giống kết luận giai đoạn 1. Sau chốt, nhãn `mixamorig:… 0%/5%/35%/10%` vẫn đánh dấu hổ phách trên rig mới, đúng thiết kế. Ảnh sau sửa không khác biệt rõ bằng mắt so với trước ở tay; khác biệt chính là ở chân (số đo) và ở cổng chốt (panel đỏ).
- **Monk bên hông:** xương nằm trong silhouette áo dài, chân thẳng đứng, bàn chân chĩa trước; sau sửa không thấy gối gập rõ như trước (trước gối lệch 34 mm).
- **Chibi / Tripo chính diện:** ghost khớp mesh; bàn chân sau sửa hướng thẳng trước (trước chĩa ra ngoài, rõ nhất ở tripo ±18,6°).
- **Ảnh cổng (`skelai-after-*-gate.png`):** chụp ở góc bên hông (góc xem cuối trước khi bấm commit) và panel đỏ nằm dưới nếp gấp của pane phải nên **trong ảnh chỉ thấy dòng trạng thái trên cùng** ("Chưa chốt: còn 8/8 khớp chặn chưa được xác nhận…") — nội dung đầy đủ của panel đã ghi trong JSON (`gate.gateText`, `gate.outText`) ở `skelai-verify-after.json`.
- **Còn tồn (không đổi so với trước):** mesh Tripo sau chốt vẫn render gần như đen (chỉ thấy rõ khung xương) — quan sát ảnh, chưa đo, không tính là lỗi chặn; cần đội render xem lại chất liệu sau commit nếu muốn. Dòng log nhập chibi "Bộ phân lỗi: Cannot read properties of undefined (reading 'children')" ở giai đoạn 1 không xuất hiện lại trong vòng này.

## 5 · Môi trường / độ tin cậy của lần chạy này

- Vòng 2 gặp khó khăn lớn về môi trường, đã khắc phục và ghi lại để lần sau tránh: (1) chạy cả 3 đối tượng trong 1 browser thì browser chết giữa chừng khi nhiều probe song song (tới 7–9 Chromium cùng lúc, RAM trống có lúc 148 MB) — chuyển sang **1 browser / 1 đối tượng + retry tối đa 6 lần**; (2) **nghi ngờ lớn nhất: profile Chromium mặc định nằm ở `/tmp`, mà `/tmp` bị dọn giữa session** — chuyển sang `launchPersistentContext` với profile bền dưới `~/workspace/.shot-v8/pw-profile-<đối tượng>` thì các lần chạy sau đó đều sống sót tới `done` ngay attempt 1; (3) `page.click` từng treo 30 s ở tab Skeleton AI khi main thread bận — chuyển sang evaluate-click + poll trực tiếp trạng thái hiển thị của `#skGo`, thử lại tối đa 3 lần.
- Số đo preview của chibi/tripo ở vòng 2 đã tái hiện giống hệt qua 2 lần chạy độc lập (run 3 toàn cục + run 1 theo đối tượng), và số đo monk tái hiện giống hệt qua 2 lần chạy — kết quả ổn định, không phải nhiễu.

## Kết luận

- **Đặt khớp (đội F): cải thiện thật, đo được:** lệch trục chân giảm mạnh ở cả 3 đối tượng (monk 34,0 → 5,7 mm, 14,65° → 2,12°; chibi 11,9 → 7,4 mm; tripo 21,1 → 7,5 mm); hướng bàn chân về 0° ở cả 3 (tripo trước chĩa ngoài 18,6°); cổ chân–gối về ≤ 3 mm. Tay–thân vẫn đạt với biên lớn. `measurePlacement` chính thức khớp số tự tính ≤ 0,1 mm.
- **Cổng chốt (đội G): hoạt động đúng thiết kế** — 8 khớp thấp của hòa thượng không còn chốt lọt được nữa; phải tick từng khớp mới chốt được, ghost giữ nguyên khi bị chặn.
- **Không thay đổi:** số khớp (27), danh sách khớp thấp + % tin cậy, điểm test rig (93/93/94), gắn da (0 đỉnh chưa gắn).
- **Chưa sửa / còn tồn:** độ tin cậy các khớp tay/chân thấp vẫn y nguyên (5%/0%/35%/10% ở monk) — cổng chỉ chặn chốt chứ không nâng được độ tin cậy; mesh Tripo sau chốt vẫn tối đen; gối còn chìa trước cố định 5,7–7,5 mm (trong ngưỡng nhưng là hằng số layout, không phải đo từ mesh).
