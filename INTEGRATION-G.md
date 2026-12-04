# INTEGRATION-G — Cổng "chốt xương AI" + báo cáo sai số đặt khớp từng khớp (Đội G, v8)

- Ngày: 2026-12-04. Repo: Bvh, vòng v8-import. **KHÔNG đẩy GitHub.**
- File sửa (chỉ 2 file, sửa phẫu thuật, không viết lại toàn file):
  - `src/57_ui_skelai.js` — giao diện tab 🤖 Skeleton AI (panel cổng, nút Chốt, bảng sai số).
  - `src/59_ui_import2.js` — chỉ phần hiển thị kết quả rig (nhánh `{blocked:true}` + nút mở tab Skeleton AI).
- Không sửa: `src/56_skelai.js` (đội F), `src/11_tests.js` (đội H), `src/58_import2.js`, file khác, cây v6/v7.
- `node --check` cả hai file: OK. Build chung `bvh.html` md5 vẫn `8a63c271…` (không chạy `build.py` trong thư mục chung).

## 1. Luồng cổng chốt (đã kiểm bằng trình duyệt thật)

1. Bấm **Auto Gen Skeleton AI** → `renderPlan` hiện trạng thái cổng ngay trong ghi chú xem trước
   (bao nhiêu khớp chặn, tên + % từng khớp) + panel đỏ `#skGate` bên dưới.
2. Panel đỏ liệt kê **từng khớp chặn**: tên khớp, % tin cậy, bộ phận, lý do ngắn
   (vd "Tay trái: không thấy hình học bàn tay — bàn tay mitten",
   "Gối trái: áo dài che chân — không đo được gối"), kèm **mỗi khớp một checkbox**
   "Tôi đã kiểm tra và xác nhận khớp này".
3. Nút **"Chốt dù có khớp thấp (đã xác nhận từng khớp)"** chỉ bật khi tick đủ tất cả
   khớp chặn (đã kiểm: dãy disabled `true×7, false` ở tick cuối). **Không có nút "chốt tất cả" một bấm.**
4. Bấm **"Chốt xương AI"** khi chưa tick đủ → hiện panel chặn, **không gọi commit**,
   không đổi target, ghost preview còn nguyên (đã kiểm: `skinChanged=false, targetSame=true, previewAlive=true`).
5. Tick đủ → chốt gọi `K.commit(TS(), {...opts(), forceLow: [tên canon các khớp đã tick]})`.
6. Nếu commit trả `{blocked:true}` → hiện lại panel chặn từ `res.lowJoints`/`res.warnJoints`,
   **giữ nguyên ghost** (không gọi `renderPlan(null)`, không `K.cancel()`), không xóa cây xương.
7. Chốt thành công → render như cũ + bảng sai số đặt khớp (mục 3) trong `#skSkin`.

## 2. Hình dạng `forceLow` / `blocked` / `jointErrors` UI giả định (theo hợp đồng đội F)

- `forceLow`: mảng tên canon khớp, vd `["LeftHand","LeftHandEnd","LeftUpLeg","LeftLeg","RightHand","RightHandEnd","RightUpLeg","RightLeg"]`.
- Khớp chặn = `JOINT_PART` thuộc `{Shoulders, Arms, Elbows, Wrists, Hands, Pelvis, Legs, Knees, Ankles, Feet}`
  VÀ tin cậy < 50 VÀ không có trong `forceLow`. Khớp thấp ngoài tập chặn (ngón/ngón chân/đầu/cột sống) chỉ cảnh báo.
  Bản đồ canon → bộ phận UI tự có trong 57 (`GATE_JOINT_PART`, sao y 56): `LeftHand/RightHand → Wrists`,
  `LeftHandEnd/RightHandEnd → Hands`, `LeftUpLeg/RightUpLeg → Legs`, `LeftLeg/RightLeg → Knees`,
  `LeftFoot/RightFoot → Ankles`, `LeftToeBase → Feet`, ngón tay → `Fingers`, đầu → `Head`.
- `commit` bị chặn: `{ok:false, blocked:true, lowJoints:[{name, conf, part}], warnJoints:[...], missing:[...]}`.
  UI chấp nhận cả `lowJoints` dạng chuỗi (`["LeftHand", …]`) lẫn object.
- `planJoints` thêm `placement` và `gate: {blockedBy:[...]}` — UI hợp `plan.gate.blockedBy`
  (nếu có) với tự tính từ `plan.lowJoints` + `plan.jointConf`; lấy hợp (union) để không bao giờ chặn thiếu.
- Sau chốt thành công, `res.jointErrors = {ok, H, handBody:[{side, joint, clearanceMm, inside}], legAxis:[{side, kneeDevMm, kneeDevDeg, ankleDxMm, footFwdDeg, kneeFwdMm}], jointSurface:[{name, distMm}], notes}`.
- Ngưỡng UI áp đúng hợp đồng: tay clearance OK ≥ 10 mm, WARN 0–10 mm, FAIL < 0 (trong capsule thân);
  gối lệch trục OK ≤ 15 mm, WARN 15–25 mm, FAIL > 25 mm; cổ chân |Δx| > 15 mm hoặc bàn chân |hướng| > 30° so với +Z
  thì nâng tối thiểu lên WARN. Hàng chỉ có `jointSurface` (không có ngưỡng trong hợp đồng) hiển thị trạng thái `—`, không bịa ngưỡng.
- Dòng tóm tắt trong `#skSkin`: "Tay cách thân nhỏ nhất: X mm (khớp) · Gối lệch trục lớn nhất: Y mm (Z°)".
- Nếu `res.jointErrors` chưa có (bản build cũ): hiện đúng dòng
  "Chưa có số đo sai số đặt khớp (cần bản build mới)." thay vì bịa số.

## 3. Kiểm chứng trình duyệt thật (bản build TEST, không phải build chung)

- Cách kiểm: copy cây v8-import sang `~/workspace/.shot-v8-g/`, chạy `build.py` ở đó
  (build test md5 `6c48ca99…` trước sửa lỗi tick; bản cuối rebuild sau sửa), chạy
  `~/workspace/.shot-v8-g/run_gate_verify.js` (Playwright, Chromium headless + `--enable-unsafe-swiftshader`).
  Hòa thượng mẫu trong trang (`loadMonk`): Auto Gen ra **27 khớp, hồ sơ Basic 35, đúng 8 khớp chặn**
  như mô tả nhiệm vụ — `LeftHand 5%, LeftHandEnd 0%, LeftUpLeg 35%, LeftLeg 10%, RightHand 5%, RightHandEnd 0%, RightUpLeg 35%, RightLeg 10%`
  — và test rig điểm **93** (18 PASS / 3 WARN / 0 FAIL) dù 8 khớp thấp, đúng vấn đề đã nêu.
- Kết quả (`~/workspace/.shot-v8-g/g-verify.json`, 0 pageerror):
  - Panel chặn hiện sau Auto Gen, đủ 8 checkbox; nút force disabled trước khi tick đủ, bật ở tick thứ 8.
  - Bấm Chốt khi chưa tick: không chốt, ghost còn nguyên.
  - Chốt sau tick đủ: thành công 27 khớp, 3109 ms, gắn da 14948/14948 đỉnh; hiện dòng fallback
    "Chưa có số đo sai số đặt khớp (cần bản build mới)." (56 v7 chưa trả `jointErrors`).
  - Mô phỏng đội F (monkey-patch `SKELAI.commit` trong trang, không sửa 56):
    commit trả `{blocked:true}` → panel chặn hiện lại (2 khớp + 1 cảnh báo ngón), `previewAlive=true`,
    không tạo xương mới; commit trả `jointErrors` giả theo đúng hợp đồng → bảng sai số vẽ đủ:
    tay nhỏ nhất 4,2 mm (LeftHand, WARN), gối lệch lớn nhất 28,4 mm / 6,1° (FAIL), đủ OK/WARN/FAIL.
  - Luồng import (monkey-patch `IMPORT2.rigWithAI` trả `{blocked:true}`):
    panel chặn + nút "Mở tab Skeleton AI để xác nhận từng khớp"; bấm nút chuyển đúng sang tab Skeleton AI.
- Ảnh chụp màn hình (`~/workspace/.shot-v8-g/`):
  - `g-shot-gate-panel.png` — ghost + nhãn ⚠ trên viewport, panel cổng ở dưới (cần cuộn xuống mới thấy hết panel).
  - `g-shot-error-table-fallback.png` — sau chốt thật, dòng fallback jointErrors.
  - `g-shot-error-table.png` — bảng sai số với `jointErrors` mô phỏng (tóm tắt + 5 hàng OK/WARN/FAIL).
  - `g-shot-blocked-return.png` — panel chặn sau khi commit trả `{blocked:true}`.
  - `g-shot-import-blocked.png`, `g-shot-import-to-skelai.png` — luồng import bị chặn + chuyển tab.

## 4. Chênh lệch so với hợp đồng đội F / lỗi còn lại

1. **56 hiện tại (v7, md5 build `8a63c271…`) CHƯA implement hợp đồng**: không có `plan.gate`,
   `opts.forceLow` bị bỏ qua, `commit` không bao giờ trả `{blocked:true}`, không có `res.jointErrors`.
   UI đã tự tính cổng chặn + chặn trước ở nút Chốt nên luồng chặn vẫn hoạt động trên bản hiện tại,
   nhưng: (a) `forceLow` gửi đi hiện vô hiệu cho tới khi đội F implement; (b) bảng sai số thật
   chỉ hiện sau khi đội F trả `jointErrors` — hiện chỉ có dòng fallback. Hai nhánh `{blocked:true}`
   (57 + 59) và bảng `jointErrors` mới chỉ được kiểm bằng **commit/rigWithAI giả lập trong trang**
   (monkey-patch, không sửa file), chưa kiểm với 56 thật của đội F — điều phối viên đối chiếu lại
   sau khi đội F đẩy xong, đặc biệt tên trường `jointErrors.handBody[].joint` (canon) và
   `legAxis[].side` (`'L'`/`'R'`).
2. **`src/58_import2.js` (`rigWithAI`) chưa chuyển tiếp `{blocked:true}`**: khi `K.commit` trả blocked,
   58 hiện gộp thành `{ok:false, missing:[...]}` nên nhánh chặn của 59 chưa bao giờ nhận được
   `{blocked:true}` từ đường rig thật. Cần đội A/F sửa 58 để trả nguyên `res` khi `res.blocked`
   (đội G không được sửa 58 — ghi ở đây để điều phối viên giao).
3. **Lỗi đã sửa trong vòng này**: tick checkbox từng khớp ban đầu vẽ lại toàn bộ panel
   (`innerHTML`) sau mỗi lần tick → các checkbox chưa tick bị detach, nút force không bao giờ bật
   (phát hiện khi kiểm trình duyệt thật). Đã sửa: tick chỉ cập nhật nút + số đếm tại chỗ
   (`#skGateCount`), không vẽ lại panel; kiểm lại dãy disabled `true×7, false` PASS.
4. Panel cổng nằm dưới phần xem trước — user phải cuộn xuống mới thấy hết panel trên điện thoại
   (ảnh `g-shot-gate-panel.png` chỉ thấy phần đầu). Chưa tự cuộn tới panel khi nó hiện — cân nhắc
   thêm `scrollIntoView` ở vòng sau (không tự thêm vì ngoài phạm vi sửa phẫu thuật đã giao).
5. `hasFallbackLine` trong `g-verify.json` ghi `false` là lỗi regex của script kiểm
   (so khớp `chưa…` thường với chữ `Chưa…` hoa đầu câu); văn bản fallback có thật trong
   `skinAfterForceCommit` — không phải lỗi UI.
6. Chưa kiểm trên điện thoại thật; chưa chạy lại bộ test tổng (đội H giữ `11_tests.js`).
