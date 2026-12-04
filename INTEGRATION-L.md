# INTEGRATION-L — Khôi phục tính năng chụp frame bị mất + gắn nút chụp vào tab test rig & tab sửa lỗi (vòng v8, Đội L)

- Base: cây v7 đã đẩy + vòng import v8 (build `bvh.html` md5 `8a63c271…`, 802 hàng — 763 PASS / 9 WARN / 0 FAIL / 30 INFO, điểm 99).
- File sửa: `src/00_shell.html` (CSS tab bar + nút chụp nhanh viewport + đưa nhóm chụp lên đầu pane test), `src/43_ui_aifix.js` (nút chụp trong tab sửa lỗi). **Không sửa** `src/18_capture.js` (không tìm ra lỗi thật trong logic chụp), `src/35_ui_rigcheck.js` (đội J), `src/11_tests.js`, `src/56_skelai.js`, `src/57_ui_skelai.js`.
- KHÔNG đẩy GitHub. Kiểm cú pháp: `node --check src/43_ui_aifix.js` OK (`00_shell.html` là HTML — kiểm bằng build thử + chạy trình duyệt thật, xem dưới).
- **Điều phối viên ĐÃ build lại `bvh.html` lúc 05:24 UTC (md5 `2526b6a7…`, 5.085.713 B)** — đã kiểm bằng grep: `bCapQuick` 1, `afxCap` 2, mask fade 1, khối chụp đứng trước "Bộ kiểm thử", `onclick` gọi `bCapOne` — sửa đổi của Đội L có mặt trong bản build hiện tại. Sửa đổi của Đội L vẫn nguyên trong `src/` hiện tại (shell có thêm mục Auto Gen Weight của đội khác lúc 05:34 + 3 file mới `68/69/72` — chưa vào bản build 05:24, chờ build sau; không xung đột với sửa đổi này).
- Build thử của Đội L (bản sao trong `~/workspace/.shot-v8/L-build/`, chạy `build.py` ở đó — KHÔNG chạy trong thư mục chung): `bvh.html` 4.817 KB, md5 `9ddb174e…` (build lúc 05:19, trước 3 file mới của đội khác — chỉ khác bản build chính ở các file mới đó, xem mục 4).

## 1. Nguyên nhân mất nút chụp (đo bằng trình duyệt thật, Chromium 1255 + `--enable-unsafe-swiftshader`, `file://…/bvh.html` gốc)

Chạy probe `~/workspace/.shot-v8/L-investigate.js` (desktop 1280×900 + mobile 390×844), 0 pageerror / 0 console-error lúc tải trang. Nút chụp **không hề mất khỏi code**: `#bCapOne/#bCapSheet/#bCapTest/#bCapClear` đều có trong DOM, `onclick` đều là `function` (nối ở `19_ui_adv.js:90-102`), `CAP` tồn tại, bấm thử `#bCapOne` bằng JS → gallery 0 → 1 ảnh, `CAP.shots` 0 → 1. Logic chụp không hỏng.

**Nguyên nhân chính — mobile (máy user dùng): tab "5 · Kiểm thử" nằm ngoài mép phải của thanh tab, không có dấu hiệu cuộn.**
- Tổng **23 tab** trên thanh tab. Mobile 390px: thanh tab `flex-wrap:nowrap; overflow-x:auto`, `scrollWidth 2363px` vs `clientWidth 390px`; tab 5 ở `offsetLeft 326px`, rộng 95px → mép phải 421px, **cần `scrollLeft ≥ 31px`** mới thấy trọn (ảnh `L-tabbar-mobile.png`: chỉ thấy "5 · Kiểm…" bị cắt dở ở mép phải). Thanh cuộn gần như vô hình (`scrollbar-width:thin`, không có nút cuộn/mũi tên/vệt mờ) — user không biết phải vuốt ngang. Handler chuyển tab ở `12_ui.js` cũng không tự cuộn tab được bấm vào tầm nhìn.
- Desktop 1280px: thanh tab `flex-wrap:wrap` thành **7 hàng** (~250px chiều cao), tab 5 thấy được ở hàng 2, bấm 1 cái là tới — không phải lỗi desktop.

**Nguyên nhân phụ 1 — nhóm nút chụp nằm cuối pane test dài:** mở tab 5 chỉ thấy "Chạy toàn bộ kiểm thử" ở đầu pane; phải cuộn pane mới tới mục "Chụp frame · kiểm thử hình ảnh" (ảnh `L-ptest-top-mobile.png` vs `L-ptest-cap-mobile.png`).

**Nguyên nhân phụ 2 — thanh nhanh mobile "Kiểm" mở nhầm tab:** quick bar dưới màn hình (`39_ui_mobile.js:26`) map nút `Kiểm` → tab `rigcheck` ("Kiểm tra Rig"), KHÔNG phải tab `test` ("5 · Kiểm thử"). User bấm "Kiểm" sẽ vào tab Kiểm tra Rig — nơi không có nút chụp — và càng tin là tính năng đã mất. (Không thuộc phạm vi file Đội L được sửa — đề xuất cho điều phối viên ở mục 5.)

**Không phải nguyên nhân:** không có module nào throw lúc tải (0 pageerror), handler đã nối xong, `CAP.frame/sheet/visualTest` chạy tốt (mục 4).

### Bổ sung: `#bCapQuick` có trên live v7 không? (theo yêu cầu bổ sung)

**KHÔNG — nút này chưa từng có trên live v7 / bản build v8 gốc. Nó là nút do chính Đội L thêm trong vòng này.**
- `bvh.html` gốc (md5 `8a63c271…`, chưa sửa) chứa **0 lần** chuỗi `bCapQuick`; không tài liệu v7 nào (`BAO-CAO-V7.md`, `INTEGRATION-*.md`, `README.md`) nhắc tới nó. Dòng 132 `src/00_shell.html` hiện tại là do Đội L chèn (kèm chú thích "Đội L (v8)").
- Probe bổ sung `~/workspace/.shot-v8/L3-orig-quick.js` trên bản build gốc: desktop + mobile đều `bCapQuick: {exists:false}`.
- Vì vậy giả thuyết "nút nhanh cũng không thấy được" **không áp dụng cho v7** — v7 không có nút nhanh nào để mà mất. Nguyên nhân vẫn chỉ nằm ở tab 5 / pane test (+ nhầm quick-bar "Kiểm" ở trên).
- Kiểm thêm thanh công cụ viewport `.tb` trên bản gốc (nơi nút nhanh sẽ đặt sau khi build lại): **thấy được, không bị che.** Desktop: `.tb` 790×27, cả 9 nhãn đều thấy trọn. Mobile: `.tb` 378px, `scrollWidth 778px` (cuộn ngang), 4 nhãn đầu thấy trọn (Mesh, Xương, Điểm mocap, Lưới), các nhãn sau phải vuốt; điểm góc trái-trên của `.tb` là nhãn đầu tiên (không có phần tử nào đè lên), `.camv` nằm dưới (y=82, `.tb` y=52 h=44) — không chồng lấn. Nút nhanh đặt **đầu** `.tb` nên luôn thấy ngay trên mobile (đã kiểm chứng ở mục 3).

## 2. Giải pháp khôi phục (đã sửa trong `src/`)

1. **Nút chụp nhanh trên viewport** (`00_shell.html:27` CSS + `:132` HTML): `<button id="bCapQuick" class="capquick" onclick="document.getElementById('bCapOne').click()">📷 Chụp frame</button>` đặt **đầu** thanh `.tb` (mobile `.tb` cuộn ngang — đặt cuối hàng sẽ lại bị khuất như tab 5). Gọi lại đúng handler `#bCapOne` nên không nhân đôi logic chụp/tải ảnh/`CAP.shots`. Mở trang → thấy ngay, **1 thao tác** là chụp được, không cần mở tab nào — desktop + mobile đều vậy (đo ở mục 3).
2. **Dấu hiệu cuộn cho thanh tab mobile** (`00_shell.html`, trong `@media max-width:900px`): thêm mặt nạ mờ mép phải cho `.tabs` (`mask-image:linear-gradient(90deg,#000 88%,transparent)`) để báo còn tab nữa. Chỉ CSS, không đổi hành vi cuộn, không đụng handler tab (`12_ui.js`).
3. **Nhóm chụp frame lên đầu pane test** (`00_shell.html`, `p-test`): toàn bộ mục "Chụp frame · kiểm thử hình ảnh" (góc chụp/số frame + 4 nút + `#capGal`) chuyển lên trước mục "Bộ kiểm thử". Nội dung + id giữ nguyên, chỉ đổi thứ tự — mở tab 5 thấy nút chụp ngay, `paneScrollTop = 0` (đo ở mục 3).
4. **Không sửa `18_capture.js`**: logic chụp đúng (mục 4 đo lại toàn bộ sửa lỗi v7 vẫn còn hiệu lực).

**Số thao tác đo được sau sửa (bản build thử):** mở trang → bấm `📷 Chụp frame` trên viewport = **1 thao tác** (cả desktop + mobile); mở tab 5 → nút chụp thấy ngay ở đầu pane, không cần cuộn = **1 thao tác mở tab + 0 cuộn**.

## 3. Kiểm chứng sau sửa (bản build thử `L-build/bvh.html`, probe `L-verify.js`)

| Kiểm tra | Desktop 1280×900 | Mobile 390×844 |
|---|---|---|
| `#bCapQuick` thấy được | rect (8,52) 104×27, trong viewport, đầu `.tb` | rect (6,52) 104×44, trong viewport, đầu `.tb` |
| Bấm `#bCapQuick` (click thật) | gallery 0 → 1, nhãn `Walk · frame 3 · 0.10s` | gallery 0 → 1, nhãn `Walk · frame 6 · 0.20s` |
| Mở tab 5, nút chụp ở đầu pane | `paneScrollTop 0`, nút thấy ngay, rect y=409 | `paneScrollTop 0`, nút thấy ngay, rect y=625 |
| Tab bar mobile | — (wrap, tab 5 thấy được) | mask fade đã áp (`linear-gradient(90deg,#000 88%,transparent)`); tab 5 vẫn cần `scrollLeft 65px` nếu đi đường tab — nhưng đã có nút nhanh 1 chạm nên không còn bắt buộc |
| Nút chụp tab sửa lỗi `#afxCap` | có, bấm → shots 1 → 2, nhãn `Walk · sửa lỗi · frame 9 · 0.30s` | có, bấm → shots 1 → 2, nhãn `Walk · sửa lỗi · frame 0 · 0.00s` |
| Ảnh so sánh, màu "trùng" | pixel giữa = **(185,185,185)**, 16/16 pixel giống nhau | như desktop |
| Kiểm thử hình nhóm M (`#bCapTest`) | **6/6 PASS** (GLB IoU 100.00%, FBX IoU 100.00%, BVH lệch 0.004px, tất định 100.000%, chuyển động 8.57%, trong khung 8186px) | **6/6 PASS** (GLB/FBX IoU 100.00%, BVH lệch 0.002px, tất định 100.000%, chuyển động 8.21%, trong khung 1480px) |
| Pageerror / console-error | 0 | 0 |

Ảnh chụp thật (đo trong trình duyệt + đo lại bằng PIL trên file PNG đã lưu):
- Frame đơn desktop: PNG hợp lệ `879×799`, mean 44.9, **stddev 40.2**, pixel trắng (>250) **0.01%** — không trắng trơn.
- Frame đơn mobile: PNG hợp lệ `390×339`, mean 45.4, **stddev 39.9**, pixel trắng **0.00%**.
- Bảng frame 6 ô (3 cột): đúng kích thước `720×478` mobile / `720×496` desktop = `3×240 × (2×(ch+18)+24)` như công thức; từng ô có nội dung riêng: `nonBgPct` 26.4–26.9% (mobile) / 21.2–21.7% (desktop), stddev mỗi ô 35–36 — các ô không chồng nhau (vị trí ô `x=(i%cols)*cw, y=24+floor(i/cols)*(ch+18)` + nhãn riêng từng ô; xem ảnh `L2-sheet-mobile.png` / `L2-sheet-desktop.png`).

## 4. Kiểm lại sửa lỗi chụp frame của v7 trên bản v8 — CÒN HIỆU LỰC

- `frame()` căn khung fit mặc định như `sheet()` (code `18_capture.js` không đổi; ảnh đơn và bảng cùng khung — frame đơn đo được nhân vật chiếm khung, stddev ~40, không trắng trơn).
- Chụp đúng devicePixelRatio tới 3× (`capDpr()`, `Math.min(dpr,3)`): ảnh desktop 879×799 trên viewport ~880px (DPR 1), mobile 390×339 — đúng tỉ lệ khung xem.
- Màu "trùng" trong ảnh so sánh = **185** (đo runtime qua `CAP.diffImage` với 2 mặt nạ giống hệt → pixel (185,185,185); source `18_capture.js:33` `[185,185,185]`), không còn khối trắng chói 235.
- `sheet()` vẽ ô ở `x=(i%cols)*cw, y=24+floor(i/cols)*(ch+18)` + nhãn `#k · s` từng ô — đo 6 ô ở mục 3, không chồng.
- Bộ test đầy đủ sau sửa: **chưa đo lại được tổng 802 hàng.** Đã thử chạy toàn bộ 3 lần (2 lần trên bản build thử, 1 lần trên bản build 05:24 của điều phối viên) — cả 3 lần trình duyệt chết giữa chừng với lỗi `page.evaluate: Target page, context or browser has been closed` (lần 2 chết ngay lúc mở trang). Nguyên nhân là VM quá tải lúc đó, không phải do sửa đổi: load average 8–17 trên VM 1,5 CPU, 30–67 tiến trình Chrome cùng lúc (nhiều đội đang probe song song), RAM trống chỉ ~0,5–1 GB. **Bù lại — hồi quy đúng nhóm bị ảnh hưởng (nhóm X chụp frame) đã chạy trực tiếp trên bản build 05:24, 7/7 PASS, 0 pageerror** (probe `L-xgroup.js`, logic sao y X1..X7 trong `11_tests.js`):
  - X1 PASS — PNG hợp lệ `623×667`, đúng kích thước canvas lúc chụp, 461 KB.
  - X2 PASS — độ sáng TB 60.8 · lệch chuẩn 49.3 · trắng 0.03% (ngưỡng: std > 10, mean < 200, trắng < 5%).
  - X3 PASS — chụp đúng frame: IoU 0↔15 = 87.5% (< 99%), 15↔15 = 100.0%.
  - X4 PASS — các ô không chồng: chồng lấn lớn nhất **0.0 px²** (3 ô · 176×209 px/ô, đo bounding box thật trên DOM).
  - X5 PASS — bảng frame PNG hợp lệ `480×574`, **4/4 ô có nhân vật**.
  - X6 PASS — nhãn `Walk · frame 10 · 0.33s` đúng định dạng.
  - X7 PASS — xoá 1 ảnh: lưới `0 → 1 → 0 ô`, `CAP.shots` về đúng số cũ.
  Nhóm M đã đo 6/6 PASS trên bản build thử (mục 3; code chụp `18_capture.js` không đổi giữa 2 bản). Nhóm AA không bị ảnh hưởng (sửa ở 43 chỉ thêm nút + handler; `runAA` dùng `AIFIX.runChecks`, không đụng DOM nút). **Điều phối viên chạy lại toàn bộ 802 hàng khi VM bớt tải để lấy tổng số chính thức.**

## 5. Tab sửa lỗi đã chọn + đoạn code chèn nút chụp vào tab test rig

**Tab sửa lỗi đã chọn: tab "Sửa lỗi Auto-Rig" (`src/43_ui_aifix.js`, pane `#p-aifix`).** Vì sao:
- Đây là tab sửa lỗi **chung** — phát hiện + sửa 6 loại lỗi rig (lệch trục, roll sai, xoắn, chuỗi đứt, thiếu khớp, weight rò) trên mọi rig đang nạp, đúng nơi user vào để sửa lỗi và cần soi tư thế đang lỗi.
- Tab còn lại (`src/45_ui_monkfix.js`) **không phải tab riêng** mà chỉ là 1 mục `<details>` trong tab 7 "Da & weight", **chỉ áp cho hòa thượng mẫu**, và **đã có sẵn** nút chụp `#mfShots` ("Chụp trước / sau") — gắn thêm nút nữa là trùng lặp.
- Đã gắn: nút **`📷 Chụp frame ở tư thế này` (`#afxCap`)** trong hàng nút đầu pane aifix (`43_ui_aifix.js:21`), handler `:80-90`: gọi `CAP.frame(S.targetItem, S.anim, frameK, {overlays:false, grid:true})` ở frame + tư thế hiện tại, nhãn `CAP.shotLabel(... + ' · sửa lỗi', …)`, thêm vào `CAP.shots` qua `BVHAPP.addShot` (hiện trong `#capGal`, tab 5) + tải PNG (`CAP.dl`) — **không đè ảnh cũ**. Chưa có rig thì báo "Chưa có rig đang nạp". Đo: bấm → shots +1 cả desktop + mobile (mục 3).

**Đoạn code chèn nút chụp vào tab "Bộ test Rig 3DLabTools" — ĐỂ ĐIỀU PHỐI VIÊN ÁP DỤNG vào `src/35_ui_rigcheck.js` sau khi đội J xong (Đội L KHÔNG tự sửa file 35):**

Vị trí HTML — trong `pane2.innerHTML` (tab 2), ngay sau hàng nút chạy test:
```html
  <div class="row"><button class="btn big" id="rtRun">Chạy bộ test rig</button></div>
  <!-- Đội L (v8): chèn ngay sau hàng #rtRun -->
  <div class="row"><button class="btn sec" id="rtCap">📷 Chụp frame ở tư thế đang lỗi</button></div>
```

Vị trí JS — ngay sau handler `$('rtRun').onclick = () => { … };` (khoảng dòng 229-235):
```js
  /* Đội L (v8): chụp frame ở tư thế đang lỗi để soi nhân vật — dùng đúng CAP.frame
     như nút gốc #bCapOne (fit khung, không lớp phủ debug); ảnh vào CAP.shots qua
     BVHAPP.addShot (hiện trong #capGal, tab 5) + tải PNG, không đè ảnh cũ. */
  $('rtCap').onclick = () => {
    if (!S.target) { A.log('Bộ test Rig: chưa có rig để chụp.'); return; }
    try { const it = S.targetItem; if (!it) return; const k = S.anim ? A.frameK() : 0; const a = S.anim;
      const url = CAP.frame(it, a, k, { overlays: false, grid: true });
      const label = CAP.shotLabel((a ? a.name : S.target.name) + ' · test rig', k, a ? a.fps : 0);
      if (A.addShot) A.addShot(label, url);
      CAP.dl(url, label.replace(/[^\w.-]+/g, '_') + '.png');
      A.log('Bộ test Rig: đã chụp frame ' + k + ' (lưu vào mục Chụp frame, tab 5).');
    } catch (e) { A.log('Bộ test Rig: chụp lỗi: ' + e.message); }
  };
```
Lưu ý cho điều phối viên: `CAP`, `A.frameK`, `A.addShot`, `S.targetItem` đều đã có sẵn trong ngữ cảnh của file 35 (cùng global lexical / `BVHAPP` như file 43 đã dùng) — đoạn trên đã kiểm chứng tương đương qua `#afxCap` ở tab aifix.

## 6. Lỗi còn lại / đề xuất cho điều phối viên

1. **Quick-bar "Kiểm" mở nhầm tab** (`39_ui_mobile.js:26`, ngoài phạm vi Đội L): đổi map `['rigcheck','Kiểm',…]` thành tab `test`, hoặc thêm nút quick-bar riêng "📷 Chụp" gọi `#bCapOne`. Đây là nguyên nhân phụ 2 ở mục 1 — nếu không sửa, user bấm "Kiểm" vẫn vào tab không có nút chụp.
2. **Thanh tab desktop thành 7 hàng** (~250px) vì 23 tab wrap trong aside 400px — không sửa trong vòng này (cần quyết thiết kế chung: gom nhóm tab / menu thả xuống).
3. **Nút nhanh phụ thuộc handler `#bCapOne` ở `19_ui_adv.js`**: nếu file 19 throw trước dòng nối handler thì cả nút gốc lẫn nút nhanh đều chết (probe hiện tại: 0 lỗi, handler đã nối). Không nhân đôi logic là chủ ý — tránh 2 bản logic chụp lệch nhau.
4. **Cần chạy lại sau khi VM bớt tải**: bộ test đầy đủ 802 hàng trên bản build 05:24 (PASS cũ không tụt, 0 FAIL mới) — Đội L đã thử 3 lần, trình duyệt chết giữa chừng do VM quá tải (mục 4); nhóm X đã 7/7 PASS trên bản build này, nhóm M 6/6 PASS trên bản build thử.

## 7. Bằng chứng (file probe + ảnh, trong `~/workspace/.shot-v8/`)

- Điều tra gốc: `L-investigate.js`, `L-investigate.json`, `L-tabbar-desktop.png`, `L-tabbar-mobile.png`, `L-ptest-top-mobile.png`, `L-ptest-cap-mobile.png`, `L-ptest-afterclick-mobile.png`.
- Bổ sung `#bCapQuick` trên bản gốc: `L3-orig-quick.js`, `L3-orig-quick.json`, `L3-orig-tb-desktop.png`, `L3-orig-tb-mobile.png`.
- Kiểm chứng sau sửa: `L-verify.js`, `L2-verify.json`, `L2-viewport-*.png`, `L2-tabbar-*.png`, `L2-ptest-top-*.png`, `L2-aifix-*.png`, `L2-visualtest-*.png`, `L2-frame-desktop.png`, `L2-frame-mobile.png`, `L2-sheet-desktop.png`, `L2-sheet-mobile.png`.
- Build thử: `L-build/bvh.html` (md5 `9ddb174e…`), `L-build/build.py` + `src/` + `assets/` (bản sao, không phải thư mục chung).
- Bộ test đầy đủ: `L-runsuite.js`, `L-runsuite.log`, `L-runsuite2.log`, `L-runsuite3.log` (cả 3 lần thử đều chết do VM quá tải — xem mục 4), `L2-suite.png` (không có — chưa chạy xong lần nào).
- Nhóm X trên bản build 05:24: `L-xgroup.js`, `L2-xgroup.json` (**7/7 PASS**).
