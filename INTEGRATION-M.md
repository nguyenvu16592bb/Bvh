# INTEGRATION-M — Xương màu vàng không khớp nhân vật (Đội M, v8)

- Repo: Bvh, vòng v8-import. **KHÔNG đẩy GitHub. KHÔNG chạy `build.py` trong thư mục chung** (điều phối viên build lại sau).
- File này tiếp quản từ đội điều tra ghost (giữ nguyên kết quả ghost §5) + bổ sung điều tra chuỗi vàng/điểm mocap và 2 sửa đã làm (§1–§4, §6–§8).
- Build gốc kiểm chứng: `bvh.html` md5 `8a63c271…`. Build scratch sau sửa (chỉ để kiểm, không thay build chung): `~/workspace/.shot-v8/M-build/bvh.html` md5 `55bd9cab…`.
- Đối tượng: hòa thượng mẫu nhúng sẵn (`MONK_GLB_B64`, 33 xương, clip Idle / Run / ToanPhongCuoc_FBX / Walk). Ảnh user: timeline **29/60 · 0,97 s**, vừa hoàn tác về “Trước Auto Gen Skeleton AI (hoathuong_chuan)”, ô “Điểm mocap” (`#vLm`) đang bật.

## 1. Kết luận — chuỗi vàng trong ảnh user là ĐIỂM MOCAP, không phải ghost

Ảnh user (29/60) là trạng thái **sau hoàn tác**, không phải trạng thái đang xem trước ghost:

| Lớp | Màu | Trạng thái sau hoàn tác | Bằng chứng |
|---|---|---|---|
| **Điểm mocap** (33 chấm + dây nối) | vàng `[1,1,0.3]` / `[1,0.95,0.3]` | **HIỆN** — `setTarget` → `solveNow()` (vì `S.take` còn) → `S.sol` có, `S.activeClip = -1`, `S.anim` = clip đã giải 61 frame → tick vẽ landmark khi `#vLm` bật | Tắt `#vLm` → chuỗi dưới chân biến mất (`M2-nolm-right.png`); bật lại → hiện lại. Đo: bàn chân điểm mocap **−102…−290 mm dưới đất** (§3) |
| **Ghost SKELAI** | cyan `[0.2,0.9,1]` + điểm hổ phách | **KHÔNG CÓ** — hoàn tác gọi `A.setTarget(sc)` → hook `S.onTarget` trong `57_ui_skelai.js` gọi `K.cancel()` → `state.preview = null` → hook ghost không vẽ | Đếm `overlay.lines` sau hoàn tác: **0 dòng cyan `[0.2,0.9,1]`** (chỉ có landmark 29 + control shapes 761). Timeline ghost là 29/**38** (clip Walk GLB), không phải 29/**60** của ảnh user |
| **Xương** (octa) | giữa vàng, tay chân cyan/cam | Hiện, **ĐÚNG** — vẽ từ `it.W` (world matrices ở frame hiện tại), cùng ma trận với skin mesh | Tắt `#vSkel` → thoi đầu + xương bát diện biến mất, chuỗi vàng + vòng tròn còn lại. Khớp trong thể tích mesh 13/17 (ray-cast; cẳng tay/bàn tay ngoài áo choàng rộng là đúng giải phẫu — tay thò ra ngoài tay áo) |
| **Hình điều khiển** (control shapes) | vàng `[1,0.85,0.25]` | Hiện (`#sShow` mặc định bật) — **vòng tròn vàng quanh đầu là hình này**, không phải landmark | Tắt `#sShow` → vòng tròn to quanh đầu + các vòng nhỏ ở cổ/ngực/hông biến mất; chuỗi vàng + thoi đầu còn lại |

→ Chuỗi vàng “từ đầu đi xuống xuyên qua thân rồi chìa ra dưới bàn chân” = **điểm mocap** (§3, đã sửa §6). Vòng tròn vàng quanh đầu = **control shape đầu** (§4, chưa sửa — ngoài phạm vi file). Thoi vàng dọc đầu = xương `Head → HeadTop_End` (0,716 m, đúng theo rig, không phải lỗi). **Ghost là một lỗi thứ hai, có thật, ở trạng thái TRƯỚC hoàn tác** (đang xem trước AI trên clip Walk) — cùng nguyên nhân rest-vs-posed (§5, đã sửa tối thiểu §7).

## 2. Tái hiện đúng trạng thái ảnh user (trình duyệt thật, Playwright)

Probe `~/workspace/.shot-v8/M-repro.js` + `M-repro2.js` + `M-repro3.js` (chromium-1255, `--enable-unsafe-swiftshader`, `file://…/bvh.html`): `await BVHAPP.setTarget(BVHAPP.monkScene())` (= `skUndo`) → `pause()`, frame 29, view phải, `frameAll()`. Trạng thái đo được: `animName "Mocap", animN 61, activeClip -1, hasSol true` — đúng timeline **29/60 · 0,97 s** của ảnh user. Ảnh gốc: `M-base-right.png` (khớp ảnh user: chuỗi vàng dưới chân + vòng tròn vàng quanh đầu). 0 pageerror ở các probe chính.

## 3. Số đo TRƯỚC sửa — điểm mocap (frame 29, clip đã giải)

Công thức cũ (`12_ui.js` tick): `P(i) = hp + Ry·((lm_i − hipsLM)·(H/1.7))` — một tỉ lệ chung quanh hông, giả định tỉ lệ cơ thể take (người 1,78 m, dựng bằng `MOCAP.synth('walk')`) trùng rig đích. Hòa thượng cao 1,998 m nhưng **chân ngắn, hông rộng, đầu to chìa trước**: đùi 0,332 m (take 0,42), cẳng chân 0,233 m (take 0,43), hông→cổ chân 0,65 m (take 0,82), vai rộng 0,239 m (take 0,347), hông rộng 0,429 m (take 0,178), mũi cách hông 0,557 m về trước (take 0,143 m). Không tỉ lệ chung nào căn được cả chân lẫn đầu.

| Điểm mocap | Trước sửa (mm) | Ghi chú |
|---|---|---|
| Cổ chân 27 / 28 | **−102 / −160 dưới đất** (cách mesh gần nhất 232 / 264) | chìm dưới đất |
| Gót 29 / 30 | **−142 / −249 dưới đất** (cách mesh 316 / 337) | chìm dưới đất |
| Mũi chân 31 / 32 | **−290 / −236 dưới đất** (cách mesh 312 / 342) | chìm dưới đất |
| Vòng đầu (11 điểm 0–10) | tâm cao hơn tâm đầu mesh **+134**, sau **−103**; cách mesh 178–282; mũi cách chóp mũi thật **455** (sau 410, cao 196) | vòng nhỏ (r = 65 mm) lơ lửng sau–trên mặt |
| Ngón tay 17–22 | cách mesh 41–97 | — |
| Vai/khuỷu/cổ tay/hông/gối 11–16, 23–26 | cách mesh 10–76 | đã khớp, không được phá |

## 4. Vòng tròn vàng quanh đầu — control shape (chưa sửa)

`14_ctrl.js` `autoShapes`: đầu = `{type:'circle', size: max(0.08, L·0.8), along: 0.55}` với `L = len(xương đầu)/H`. Xương đầu hòa thượng dài 0,716 m (từ khớp đầu tới `HeadTop_End`, gồm cả mũ) → `size = 0,287` → **bán kính vòng 573 mm, tâm cao hơn khớp đầu 394 mm** (0,55 × 0,716), tức ~2,3× bán kính đầu thật (~250 mm) và tâm cao hơn tâm đầu ~230 mm — nhìn như vầng hào lệch trục đầu. Công thức này đúng với người thường (xương đầu ~0,15 m → vòng ~160 mm) nên chỉ hỏng ở rig đầu dài. **Chưa sửa vì `14_ctrl.js` ngoài phạm vi file được giao** — vị trí sửa: `autoShapes` trường hợp `head`: lấy bán kính/tâm theo mesh đầu thật thay vì độ dài xương. Ảnh sau sửa vẫn còn vòng này (`M-after-right.png`).

## 5. Ghost SKELAI — kết quả đội điều tra ghost (giữ nguyên)

Ghost là khung xương **tĩnh, vẽ ở tư thế layout** (`57_ui_skelai.js` hook: `pv.positions` từ `SKELAI.planJoints`/`RIG.layout`, không nhân frame/clip) trong khi mesh **posed theo clip** (`12_ui.js` tick: `VIEW.pose(targetItem, S.anim, f)`). Nút `#skGo` cũ không dừng clip (`S.playing` vẫn `true`).

| Trạng thái | Ghost–mesh tay trái (mm) | Ghost–mesh tay phải (mm) |
|---|---|---|
| Đang phát Walk (frame 21–36) | 654–689 | 611–648 |
| Tạm dừng frame **29** | **658,6** | **655,1** |
| Mesh về tư thế nghỉ (`anim=null`) | **302,5** | **224,9** |

→ **Tạm dừng KHÔNG đủ** (frame 29 dừng vẫn lệch ~659 mm). Có 2 lớp lệch: (1) ghost tĩnh vs mesh posed (~570–720 mm khi Walk chạy); (2) ghost layout vs rest thật (~225–303 mm ngay cả ở rest: tay ghost cao hơn rest ~95 mm, chìa ra ngoài hơn ~236/123 mm, lệch trái–phải 113 mm, tay ghost dài 749,6 mm). Ảnh: `m-ghost-paused-frame29.png` (29/38), `m-ghost-playing-frame29.png`, `m-ghost-rest-pose.png`; số liệu: `m-probe.json`, 0 pageerror. (Lưu ý: timeline ghost 29/38 ≠ 29/60 của ảnh user — ghost là trạng thái trước hoàn tác.)

## 6. Sửa 1 — điểm mocap neo theo khớp đã giải (`src/12_ui.js`, khối landmark trong `tick()`)

Thay công thức tỉ lệ chung bằng **neo từng điểm vào khớp đã giải**: điểm trùng khớp giải phẫu đặt đúng vị trí khớp; đầu/ngón/gót–mũi lấy offset của take so với khớp neo, tỉ lệ theo đoạn xương nghỉ của đích / đoạn tương ứng của take (kẹp để nhân vật thường ~1,0 không đổi); gót/mũi đặt trên mặt đất (`y = ground + độ nhấc của take`, giữ dáng nhấc gót khi vung chân). Điểm nào thiếu vai trò thì dự phòng bằng công thức cũ. Không giấu layer, không tắt checkbox.

- Vai/khuỷu/cổ tay/hông/gối/cổ chân (11–16, 23–28) → đúng khớp đã giải.
- Đầu (0–10) → khớp đầu + nâng `0,08 m × sHead`, `sHead = clamp(len(xương đầu)/0,15; 0,8; 3)` (≈1,0 người thường, ≈3,0 hòa thượng).
- Ngón tay (17–22) → cổ tay + offset take × `sHand = clamp(len(bàn tay)/0,10; 0,8; 2,5)`.
- Gót/mũi (29–32) → cổ chân + offset ngang take × `sFoot = len(bàn chân đích)/len(bàn chân take)`, `y = ground + lift×sFoot`.

**Số đo SAU sửa** (cùng frame 29, cùng thước; `M-measure-after.json`):

| Điểm mocap | Sau sửa (mm) | Trước → Sau |
|---|---|---|
| Cổ chân 27 / 28 | **+240 / +199 trên đất** (= đúng khớp cổ chân, sai số 0,0) | −102/−160 → trên đất, đúng khớp |
| Gót 29 / 30 | **+156 / +43 trên đất** (gót trái nhấc khi đẩy chân — đúng dáng đi) | −142/−249 → trên đất |
| Mũi chân 31 / 32 | **0 / +57 trên đất** | −290/−236 → trên đất |
| 12 điểm trùng khớp (11–16, 23–28) | **sai số so với khớp đã giải = 0,0 mm tất cả** | — |
| Vòng đầu | tâm cao hơn tâm đầu **+46** (trước +134), trước–sau **+4** (trước −103); bán kính 167 mm (trước 65 mm); tai cách mesh **41–48** (trước 178–183) | khớp đầu rõ rệt |
| Ngón tay 17–22 | cách mesh **18–48** (trước 41–97) | cải thiện ~2× |
| Vai/khuỷu/cổ tay/hông/gối | không đổi (10–76 mm, độ rộng áo choàng) | không phá cái đã đúng |

Còn lại: mũi điểm mocap cách chóp mũi thật **258 mm** (trước 455 mm) — mặt hòa thượng không phải mặt người tỉ lệ (mũi chìa 0,40 m trước khớp đầu so với take 0,11 m, mặt nằm thấp trên đầu+mũ cao 0,716 m); một tỉ lệ đầu duy nhất (kẹp 3,0) không vừa cả 3 trục. Cần tỉ lệ đầu theo từng trục đo từ mesh nếu muốn khít hẳn — vòng riêng.

## 7. Sửa 2 — ghost: tạm dừng + về rest khi bật xem trước (`src/57_ui_skelai.js`, CHỈ `$('skGo').onclick`)

Khi `plan.ok`: `A.pause()` + `S.anim = null; S.frame = 0` (mesh về tư thế nghỉ; timeline hiện “tư thế nghỉ”) + ghi chú vào `#skPlan` và `A.status` rằng ghost chỉ đúng ở rest và vẫn có thể lệch ~200–300 mm so với rest thật của nhân vật đã rig (không quảng cáo là “khớp”). Không sửa phần khác của 57; không sửa `56_skelai.js`.

**Kiểm thật** (build scratch, Walk đang phát → bấm `#skGo`, `M-ghost-after.json`, 0 pageerror):
trước: `playing true, anim Walk`; sau: `playing false, hasAnim false, frame 0`, nút ▶, `tcode "tư thế nghỉ"`, **ghost cyan 26 dòng hiện**, **mesh lệch rest tối đa 0,0 mm**, ghi chú + status đều có “tư thế nghỉ”. Bấm `#skCancel` → ghost biến mất (0 dòng cyan). Ảnh: `M-after-ghost.png` (ghost cyan bám sát thân/chân mesh ở rest; tay ghost vẫn chìa ra ngoài tay mesh ~225–303 mm như §5 — đã ghi rõ trên UI).

## 8. Ảnh đối chiếu 3 góc (sau sửa, frame 29, clip đã giải 61 frame)

- Phải: `~/workspace/.shot-v8/M-after-right.png` — chuỗi vàng bám thân, bàn chân điểm mocap ở đúng bàn chân trên đất, không còn que vàng dưới chân; vòng tròn đầu (control shape) và thoi đầu (xương) còn lại.
- Trước: `~/workspace/.shot-v8/M-after-front.png` — điểm vàng ở vai/khuỷu/cổ tay/hông/gối/cổ chân/bàn chân trùng nhân vật; điểm đầu trên mặt.
- Trên: `~/workspace/.shot-v8/M-after-top.png` — điểm vàng nằm trong footprint cơ thể.
- Trước sửa để so: `M-base-right.png` (chuỗi vàng chìa dưới chân), `M-base-front.png`, `M-base-top.png`.

## 9. File đã sửa / không sửa

- **Sửa:** `src/12_ui.js` (khối landmark trong `tick()`, §6); `src/57_ui_skelai.js` (chỉ `$('skGo').onclick`, §7). `node --check` cả 2 file OK.
- **Không sửa:** `src/08_render.js` (xương vẽ đúng từ `it.W` — không có gì để sửa); `src/11_tests.js`, `src/56_skelai.js`, `src/35_ui_rigcheck.js` (cấm); `src/14_ctrl.js` (vòng tròn đầu — ngoài phạm vi, xem §4).
- **Không đẩy GitHub, không build lại `bvh.html` chung.** Build scratch kiểm chứng: `~/workspace/.shot-v8/M-build/bvh.html` (md5 `55bd9cab…`).

## 10. Kiểm thử + còn lại

- Probe trình duyệt thật sau sửa: đo điểm mocap (§6) + ghost (§7) + ảnh 3 góc (§8), **0 pageerror** trong mọi probe chạy xong (`M-verify.log`, `M-ghost.log`).
- Bộ test tích hợp 802 hàng **chưa chạy lại sau sửa** — chờ điều phối viên build lại + chạy probe đầy đủ. Lý do an toàn: `grep` cho thấy `11_tests.js` không đọc `overlay.points`/`overlay.lines`/`landmarks` ở bất cứ đâu, và sửa `skGo` nằm trong handler `onclick` (test gọi `K.preview`/`K.commit` trực tiếp, không qua handler) — 2 sửa không chạm được dữ liệu test. Tuy vậy vẫn phải chạy đủ bộ sau build để xác nhận PASS không tụt / 0 FAIL mới.
- Còn lại: (a) vòng tròn đầu control shape (§4, `14_ctrl.js` — vòng riêng); (b) mũi điểm mocap còn lệch chóp mũi thật 258 mm (§6); (c) sau khi xem trước ghost, muốn phát lại clip phải bấm ▶ của clip trong danh sách (vì `S.anim=null`; nút ▶ chính không phát khi không có clip — khôi phục tự động khi huỷ ghost cần chạm `skCancel`, ngoài phạm vi); (d) VM quá tải lúc kiểm (load ~17–18 do các đội chạy trình duyệt song song): vài lần chạy probe chết giữa chừng (launch/screenshot timeout) — các số đo chính đã lấy đủ và chụp lại được, không ảnh hưởng kết luận.
- Probe + số liệu: `~/workspace/.shot-v8/M-repro.js`, `M-repro2.js`, `M-repro3.js`, `M-measure-before.json`, `M-measure2.json`, `M-measure-after.json`, `M-verify.js`, `M-ghost.js`, `M-ghost-after.json`, `M-build/` (build scratch).
