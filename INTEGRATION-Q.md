# INTEGRATION-Q — Nút "Auto Gen Rig" trong tab Xương mở rộng (vòng v8)

- **Repo:** Bvh · **File sửa duy nhất:** `src/53_ui_skel2.js` (274 → 474 dòng; `node --check` OK)
- **Không sửa:** `src/56_skelai.js` (đội F), `src/46_autogen.js`, `src/52_skel2.js`,
  `src/11_tests.js`, file khác. **KHÔNG đẩy GitHub.**
- **Build chung:** điều phối viên đã build lại sau khi tôi sửa xong — `bvh.html`
  hiện tại (05:45) đã chứa code cuối (kiểm: `sk2AutoGen` ×18, panel chặn mới ×1,
  không còn lỗi `secs} s`).
- **Kiểm chứng:** trình duyệt thật (Playwright, Chromium 1255, `--enable-unsafe-swiftshader`)
  trên **bản build scratch** `~/workspace/.shot-q/build/bvh.html` (copy `src/` + `assets/`
  + `build.py` từ cây v8, build riêng — không động vào `bvh.html` chung lúc kiểm).
  Probe: `~/workspace/.shot-q/run_q_verify.js`, `run_q_verify2.js`, `run_q_verify3.js`.
  **0 pageerror / 0 console-error trong mọi probe chạy xong.**

## 1. Vị trí nút

Tab **"🦴 Xương mở rộng"** (`button[data-t=skel2]`, pane `#p-skel2`), mục mới **"0 · 🤖 Auto
Gen Rig — tạo rig đầy đủ 1 bấm"** đặt ngay đầu pane (sau hàng Hoàn tác chung, trước mục
"1 · Hiển thị xương"):

| ID | Vai trò |
|---|---|
| `#sk2AutoGen` | Nút chính "🤖 Auto Gen Rig (xương + da + control)" |
| `#sk2AutoGenUndo` | "↩ Hoàn tác Auto Gen Rig" (mờ cho tới khi có lần gen xong/hủy-sau-tạo-xương) |
| `#sk2AgMode` (ẩn mặc định) | 2 radio khi nhân vật **đã có rig**: `ctrl` "Chỉ thêm control lên rig hiện có" (mặc định) / `regen` "Tạo lại từ đầu" |
| `#sk2AgProgRow` + `#sk2AgBar` + `#sk2AgPct` | Thanh tiến trình: %, bước, thời gian đã chạy, nút `#sk2AgCancel` (✕ Hủy) |
| `#sk2AgStatus` | Dòng trạng thái từng bước |
| `#sk2AgGate` | Panel đỏ cổng chặn + nút `#sk2AgOpenSkelai` "Mở tab Skeleton AI để xác nhận" |
| `#sk2AutoGenOut` | Bảng kết quả (chế độ / xương / gắn da / control / test rig / khớp tin cậy thấp còn lại / thời gian) |

Chưa có target → nút báo "Chưa có mesh/rig — nạp nhân vật trước", không crash.
Chưa có mesh (`meshes` rỗng) → báo nạp file GLB/FBX có mesh trước.

## 2. Luồng từng bước

**Lần bấm đầu khi đã có rig:** chỉ hiện hộp chọn chế độ + hướng dẫn, CHƯA chạy
(đã kiểm: hòa thượng 33 khớp, bấm 1 → `modeVisible: true`, chưa đổi gì).
Bấm lần 2 chạy theo radio đã chọn. Chưa có rig → chạy thẳng chế độ tạo lại.

**Chế độ "tạo lại từ đầu" (regen), 5 bước:**
1. `SKELAI.preview(sc)` — phân tích mesh, xem trước ghost (chưa tạo xương thật).
2. Nếu `plan.gate.blockedBy` rỗng → `SKELAI.commit(sc)` (tạo xương + gắn da).
   `SKEL2.pushUndo(sc, ...)` chụp scene nguồn TRƯỚC khi commit.
3. `A.setTarget(res.sc)` — đặt rig mới làm target.
4. `AUTOGEN.autoGen(newSc)` — control + chuỗi IK + cực.
5. `RIGCHECK.runRigTests(newSc)` — báo điểm.

**Chế độ "chỉ thêm control" (ctrl), 3 bước:**
1. `RIGCHECK.runRigTests(sc)` — đo test rig TRƯỚC (baseline).
2. `SKEL2.pushUndo(sc, ...)` rồi `AUTOGEN.autoGen(sc)` (idempotent: nếu đã áp
   dụng thì tự hoàn tác bản cũ rồi gen mới).
3. `RIGCHECK.runRigTests(sc)` — đo test rig SAU, báo trước → sau.

**Tiến trình / hủy:** mỗi bước cập nhật `% + tên bước + thời gian đã chạy (s)` rồi
`await` 30 ms để UI vẽ + nhận nút Hủy. Hủy chỉ có tác dụng ở điểm dừng giữa các
bước (commit/bind là đồng bộ, không hủy được giữa chừng — ghi rõ trong code).
Hủy trước khi tạo xương → chưa đổi gì. Hủy sau khi đã tạo xương → rig mới đã
tạo (có thể chưa áp dụng / chưa thêm control), vẫn hoàn tác được, nút Hoàn tác
được bật.

**Báo cáo kết quả:** số khớp trước → sau, gắn da (đỉnh có weight / chưa weight /
sai số tổng, hoặc lỗi bind), control theo kết quả trả về — số chuỗi theo loại
(tay/chân/ngón tay/ngón chân/cột sống/cổ-đầu), số cực đã tính, giới hạn khớp,
IK sống, chuỗi bị bỏ qua + lý do; test rig PASS/WARN/FAIL + điểm (+ danh sách
FAIL); khớp tin cậy thấp còn lại (tên + % từ `commitRes.jointConf` hoặc
`sc._skelaiLow/_skelaiConf`); tổng thời gian.

## 3. Cổng chặn của SKELAI — tôn trọng, không force

- Cả `preview` và `commit` đều kiểm tra `blocked`: `preview` thì đọc
  `plan.gate.blockedBy`; `commit` thì đọc `res.blocked` + `res.lowJoints`.
  Gặp chặn → **DỪNG**, hiện panel đỏ liệt kê từng khớp (tên + % tin cậy),
  rig cũ giữ nguyên. **Không bao giờ truyền `forceLow`.**
- Phát hiện quan trọng khi kiểm chứng: trạng thái xác nhận từng khớp
  (`confirmedLow`) chỉ sống trong closure của tab Skeleton AI (57), nút này
  không đọc được — nên sau khi xác nhận ở tab Skeleton AI, user phải **chốt
  xương ngay ở tab đó** ("Chốt xương AI"), rồi quay lại đây chọn
  **"Chỉ thêm control"** để thêm control + chạy test. Panel chặn ghi rõ đúng
  2 bước này (nút mở tab Skeleton AI gọi `button[data-t="skelai"].click()`).

## 4. Cơ chế hoàn tác

| Chế độ | Hoàn tác chính | Kiểm chứng |
|---|---|---|
| Tạo lại | `SKELAI.undo()` → trả scene cũ → `A.setTarget(sc cũ)`; kiểm `sc === prevSc` và số khớp/mesh khớp lúc trước khi chạy, báo ✓/⚠ | Xem §6 — nhánh này chưa chạy được tới cùng trên trình duyệt (cổng chặn, xem §7); riêng `SKELAI.undo()` đã kiểm qua nút Hoàn tác của tab Skeleton AI: chibi 27 khớp → về 0 khớp (mesh chưa rig) ✓ |
| Chỉ control | `AUTOGEN.undo(sc)` — khôi phục limits/live đã chụp trước; kiểm `AUTOGEN.isApplied(sc) === false` | Hòa thượng: limits 26 → 0, live 6 → 0, xương giữ 33 ✓; chibi: limits 20 → 0, live 4 → 0, xương giữ 27 ✓ |

- `SKEL2.pushUndo` chỉ là **bản ghi phụ** chụp scene nguồn trước khi đổi (hiện
  trong bộ đếm Hoàn tác chung); nút Hoàn tác Auto Gen Rig **KHÔNG gọi
  `SKEL2.undo()`** vì stack đó là LIFO chung — pop mù sẽ hoàn tác nhầm thao
  tác khác mới hơn (ghi rõ trong comment code).
- Đổi target bằng tay sau khi gen → lần gen trước hết hiệu lực: `S.onTarget`
  ẩn lại hộp chọn chế độ và vô hiệu nút Hoàn tác nếu `TS() !== last.newSc`
  (tránh hoàn tác nhầm sang rig khác). Nút Hoàn tác cũng tự kiểm identity
  này trước khi chạy.

## 5. Số đo thật — hòa thượng mẫu (đã rig, 33 khớp, 1 mesh)

| Thao tác | Kết quả |
|---|---|
| Bấm lần 1 (đã có rig) | Hiện hộp chọn chế độ, chưa chạy, chưa đổi gì |
| Chỉ thêm control | **33 → 33 khớp** · 10 chuỗi (tay ×2, chân ×2, ngón chân ×2, ngón tay ×2, cột sống ×1, cổ/đầu ×1) · 6 cực · giới hạn khớp 26 · IK sống 6 · bỏ qua 8 ngón tay (rig không có xương ngón) · test rig **trước 20 PASS / 1 WARN / 0 FAIL (điểm 98) → sau y hệt** · khớp tin cậy thấp còn lại: không có · **21,6 s** |
| Hoàn tác chỉ-control | limits 26 → 0, live 6 → 0, `autogen: false`, xương giữ 33 khớp ✓ |
| Tạo lại từ đầu | **BỊ CHẶN** — 8 khớp <50%: LeftHand 5%, LeftHandEnd 0%, LeftUpLeg 35%, LeftLeg 10%, RightHand 5%, RightHandEnd 0%, RightUpLeg 35%, RightLeg 10% · dừng ở 6,4 s, rig cũ giữ nguyên 33 khớp |

## 6. Số đo thật — chibi chưa rig A-pose (`samples/chibi_chua_rig_A_pose.glb`)

| Thao tác | Kết quả |
|---|---|
| Nhập file | `unrigged` · **0 khớp** · 1 mesh |
| Auto Gen Rig | **BỊ CHẶN** — 2 khớp: LeftHandEnd 3%, RightHandEnd 3% · dừng 1,5 s, 0 khớp giữ nguyên |
| Sang tab Skeleton AI → xem trước → tick đủ 2 checkbox → "Chốt dù có khớp thấp" | Chốt thành công: **0 → 27 khớp** · test rig **18 PASS / 3 WARN / 0 FAIL (điểm 93)** |
| Về tab Xương mở rộng → Auto Gen Rig → chỉ thêm control | **27 → 27 khớp** · 8 chuỗi (tay ×2, chân ×2, ngón chân ×2, cột sống ×1, cổ/đầu ×1) · 4 cực · giới hạn 20 · IK sống 4 · bỏ qua 10 ngón tay · test rig **trước 18/3/0 (93) → sau y hệt** · khớp thấp còn lại: LeftHandEnd / RightHandEnd 3% · **4,0 s** |
| Hoàn tác chỉ-control | limits 20 → 0, live 4 → 0, `autogen: false`, xương giữ 27 khớp ✓ |
| Thử tạo lại từ đầu (trên rig 27 khớp) | **BỊ CHẶN** lại đúng 2 khớp trên (3%) · dừng 6,1 s, rig giữ nguyên |
| Hoàn tác Skeleton AI (tab Skeleton AI) | **27 khớp → 0 khớp**, về đúng mesh chưa rig ✓ |

**Tripo đã rig (`samples/walk_tripo.glb`, 27 khớp):** thử tạo lại → **BỊ CHẶN**
đúng 2 khớp LeftHandEnd/RightHandEnd 3%, dừng 3,2 s, rig giữ nguyên.

## 7. Lỗi còn lại / chưa kiểm được

1. **Nhánh regen-thành-công của nút này (commit ok → setTarget → autoGen →
   test → SKELAI.undo qua nút Hoàn tác) chưa chạy được tới cùng trên trình
   duyệt thật**, vì cổng chặn SKELAI chặn trên cả 4 đối tượng đã thử (hòa
   thượng 8 khớp, chibi 2, Tripo 2, Mixamo chưa thử xong do VM hết tài
   nguyên lúc load). Đây là hành vi ĐÚNG theo thiết kế cổng chặn, không phải
   lỗi nút. Từng bước trong nhánh đó đã được kiểm riêng: `setTarget` với
   scene SKELAI (probe 2 bước 3), `AUTOGEN.autoGen` trên scene SKELAI
   (probe 2 bước 4), `runRigTests` (mọi probe), `SKELAI.undo()` (probe 2
   bước 6, qua tab Skeleton AI). Chỉ còn đoạn nối (3 dòng gán `commitRes` /
   `newSc` + handler hoàn tác regen) chưa thực thi trong trình duyệt —
   **cần chạy lại probe đầy đủ sau khi build, trên mesh nào cổng không
   chặn** (hoặc sau khi đội F đổi ngưỡng), để xác nhận nhánh này.
2. **PASS cũ không tụt: chưa đo lại bộ test 802 hàng** — vòng này chỉ kiểm
   cú pháp + probe trình duyệt riêng; probe đầy đủ của điều phối viên sau
   khi build lại mới kết luận. Code mới chỉ thêm UI + gọi API có sẵn, không
   chạm logic cũ; pane cũ render y hệt (ảnh `q-monk-tab.png`).
3. Lỗi nhỏ đã sửa trong lúc kiểm: kết quả từng ghi "21,6 s s" (thừa đơn vị)
   → đã sửa thành "21,6 s"; bản build chung 05:45 đã gồm bản sửa.
4. Môi trường kiểm không ổn định: VM 1,5 CPU chia sẻ + nhiều đội chạy
   Chrome cùng lúc — renderer sập ngẫu nhiên lúc load trang/nạp file
   (4 lần load fail liên tiếp ở probe Mixamo). Probe phải retry launch
   (tối đa 4 lần) + dừng clip Walk tự chạy để nhẹ máy. Không phải lỗi app.

## 8. Ảnh đối chiếu

Trong `~/workspace/.shot-q/` (bản build scratch, viewport 1280×900):

- `q-monk-tab.png` — tab Xương mở rộng, mục Auto Gen Rig mới (đầu pane).
- `q-monk-mode.png` — hộp chọn 2 chế độ khi đã có rig.
- `q-monk-ctrl-after.png` — hòa thượng sau "chỉ thêm control": bảng kết quả
  33 → 33 khớp, test 20/1/0 điểm 98, tay cầm control hiện trên viewport.
- `q-monk-ctrl-undo.png`, `q-monk-regen-after.png` — hoàn tác / panel chặn 8 khớp.
- `q2-chibi-gate.png` — panel chặn 2 khớp chibi + hướng dẫn 2 bước.
- `q2-chibi-committed.png` — chibi sau khi chốt ở tab Skeleton AI (27 khớp).
- `q2-chibi-ctrl-after.png` — chibi sau "chỉ thêm control": 27 → 27 khớp,
  test 18/3/0 điểm 93, nhãn ⚠ LeftHandEnd/RightHandEnd 3% trên viewport.
- `q2-chibi-regen-after.png`, `q2-chibi-skelai-undo.png` — chặn tạo lại / về 0 khớp.
- `q3-tripo-regen-after.png` — Tripo bị chặn 2 khớp.

JSON số đo: `~/workspace/.shot-q/q-verify.json` (probe 1: hòa thượng + chibi),
`q-verify2.json` (probe 2: hành trình chibi đầy đủ), `q-verify3.json` (probe 3: Tripo).
Probe: `run_q_verify.js`, `run_q_verify2.js`, `run_q_verify3.js`
(+ `run_q_verify4.js` Mixamo — dở dang do VM hết tài nguyên).
