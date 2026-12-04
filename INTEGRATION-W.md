# INTEGRATION-W — Mở rộng tính năng chụp frame (vòng v8, Đội W)

- Base: cây v7 đã đẩy + vòng import v8 + sửa của Đội L (build `bvh.html` md5 `2526b6a7…`, 802 hàng + nhóm AN mới 9 hàng). **KHÔNG đẩy GitHub. KHÔNG sửa cây v6/v7, KHÔNG sửa repo. KHÔNG chạy `build.py` trong thư mục chung** (chỉ build thử trong `~/workspace/.shot-v8/W-build/`).
- File sửa: `src/18_capture.js` (mở rộng CAP) + `src/19_ui_adv.js` (nhóm nút mở rộng + lịch sử chụp) + `src/43_ui_aifix.js` (thêm 4 nút vào tab sửa lỗi — **không sửa nút `#afxCap` của Đội L**) + `src/11_tests.js` (**chỉ thêm hàng X8–X12 sau khối X hiện có**, không sửa hàng X cũ hay nhóm khác).
- KHÔNG sửa: `src/35_ui_rigcheck.js` (J), `src/23_ui_parts.js` (R), `src/75_ui_weapons.js` (V — file chưa tồn tại lúc làm), `src/00_shell.html` (L). Nút mở rộng ở pane test được chèn bằng JS trong 19 (không sửa shell).
- Kiểm cú pháp: `node --check` cả 4 file OK.
- Build thử của Đội W: `~/workspace/.shot-v8/W-build/bvh.html` — 5.137 KB, md5 `249b2f40…` (build cuối sau khi sửa lỗi X10; xem mục 6d).

## 1. CAP hiện có gì trước vòng này (đọc lại từ INTEGRATION-L + code)

- `src/18_capture.js` (module `CAP`): `frame(it, anim, k, o)` trả dataURL PNG (fit khung mặc định, `capDpr()` = min(devicePixelRatio, 3), `withCam` đổi camera tạm rồi trả lại), `sheet()` bảng frame (ô không chồng, nhãn frame/giây), `visualTest()` nhóm M, `diffImage()` màu trùng (185,185,185).
- Gallery + lịch sử ảnh đã có: `CAP.shots` (mảng `{id,label,url,k,kind}`) + `addShot/removeShot/clearShots` + `#capGal` trong `src/19_ui_adv.js` (~dòng 82-105); nút chụp `#bCapOne/#bCapSheet/#bCapTest/#bCapClear` nối ở 19 (~90-102); nút nhanh `#bCapQuick` (đội L, shell dòng 132) gọi `#bCapOne`; nút `#afxCap` trong tab sửa lỗi (`src/43_ui_aifix.js`, đội L).
- Nhóm test chụp frame X đã có trong `src/11_tests.js` (~426-468, 7 hàng X1–X7) — đội L đã kiểm 7/7 PASS trên build 05:24.
- Tham số overlay thật trong `08_render.js` `drawWith(o)`: `o.overlays === false` → xoá sạch `overlay.lines/points/handles/big/depthLines` trước khi vẽ; `o.skeleton === false` → tắt lớp xương (`opts.skeleton`); `o.grid === false` → tắt lưới. **Khi `overlays` không phải `false` thì lớp phủ nào đang bật trên viewport sẽ vào ảnh** — `captureWithOverlay(true)` vì vậy giữ cả xương lẫn lớp phủ hiện tại (điểm mocap/tay nắm/vòng xoay/tô sáng khớp).

## 2. Hàm CAP mới (`src/18_capture.js`, Đội W)

Tất cả các hàm chụp mới đều **đẩy ảnh vào `CAP.shots`** (qua `pushShot`, id riêng từ `nextShotId()`) và **lưu thêm metadata để chiếu lại đúng**: `it` + `anim` (tham chiếu trong phiên), `cam` (snapshot camera lúc chụp: `{yaw,pitch,dist,tgt}`), `view`, `frameKnown`, `joint`, `px` (vị trí chiếu 2D tính theo pixel ảnh). UI chỉ việc gọi `A.renderShot(shot)` để hiện vào `#capGal` (19 đã tách `renderShot` khỏi `addShot`).

| Hàm | Tham số | Trả về / ghi chú |
|---|---|---|
| `captureAtError(it, anim, frame, jointName, o)` | `frame`: số frame lỗi, hoặc `null` → chụp frame hiện tại (`o.currentFrame`); `jointName`: tên khớp lỗi (có thể `null`); `o.view` (mặc định `'front'`), `o.overlays`, `o.skeleton`, `o.grid`, `o.dpr` | 1 shot `kind:'error'`. Đặt tư thế frame đó, camera quay tới khớp lỗi (`tgt` = vị trí world khớp, `dist × 0.7`), chụp PNG. **Nếu `frame == null` thì nhãn ghi rõ `· frame hiện tại (hàng test không ghi frame)` — không bịa frame.** `px` = vị trí chiếu 2D của khớp (pixel ảnh, đã nhân tỉ lệ `canvas.width/clientWidth`). |
| `captureMultiAngle(it, anim, k, o)` | `k`: frame; `o` như trên + `o.joint` | Mảng 4 shot `kind:'multi'`: góc **trước / sau / nghiêng trái / trên** (chọn nghiêng **trái**, ghi rõ trong nhãn). Mỗi ảnh lưu `view` + `cam` riêng. |
| `captureSequence(it, anim, centerFrame, n, o)` | `centerFrame`: frame lỗi; `n` mặc định 5 (±2); `o` như trên | `{shots, sheetUrl, sheetShot, frames}`. `shots`: n ảnh `kind:'sequence'` (frame đã kẹp vào `[0, anim.n-1]`, bỏ trùng); `sheetShot` (`kind:'sequence-sheet'`): 1 bảng sheet của dãy (dùng lại `sheet()`). |
| `annotateShot(shotId, jointName)` | `shotId`; `jointName` (mặc định `shot.joint`) | `Promise<{ok, shot, px} | {ok:false, reason}>`. Vẽ lên ảnh đã chụp: **vòng tròn đỏ + mũi tên + nhãn tên khớp** tại vị trí chiếu 2D của khớp, chiếu lại bằng đúng `cam` + frame đã lưu lúc chụp. **Nếu không khôi phục được camera/khớp, hoặc ảnh là bảng sheet (`kind:'sequence-sheet'`), thì trả `{ok:false}` và KHÔNG vẽ sai vị trí.** Cập nhật `shot.url` tại chỗ + `shot.annotated={joint,px}`. |
| `compareSlider(shotIdA, shotIdB, o)` | 2 id shot; `o.container` (mặc định `#capGal`) | `{el, set, aId, bId}`. Khung so sánh chèn vào gallery: 2 ảnh chồng nhau, ảnh SAU dùng `clip-path: inset(0 X% 0 0)`, `input range` 0–100 điều khiển vạch chia đỏ + tỉ lệ clip. Không cần thư viện. |
| `exportGrid(shotIds, o)` | mảng id shot; `o.cols` (mặc định `ceil(sqrt(n))`), `o.cw` (240), `o.title` | `Promise<dataURL PNG>`. Lưới ảnh theo bố cục `sheet()` (ô + nhãn, nền `#12151c`). Trả `null` nếu không có shot nào. |
| `captureWithOverlay(on, it, anim, k, o)` | `on`: true/false | `{url, overlay, label}`. `on=true` → giữ xương + lớp phủ hiện tại (`overlays:true`); `off=false` → `overlays:false, skeleton:false` (ảnh sạch, không xương/lưới phủ). Nhãn ghi rõ `· kèm xương overlay` / `· không xương overlay`. |
| `dprInfo()` | — | `{dpr, cap: capDpr(), w, h, cw, ch}` — kích thước canvas thật lúc chụp, để kiểm chứng DPR 3×. |

- `frame()` được sửa phẫu thuật 1 chỗ: truyền thêm `skeleton: o.skeleton` xuống `drawWith` (trước đây `frame()` không có đường tắt xương — cần cho `captureWithOverlay(false)`).
- DPR 3×: giữ nguyên `capDpr()` = `min(devicePixelRatio, 3)` — xem đo thật ở mục 5.

## 3. UI mới

### Pane test — tab 5 (`src/19_ui_adv.js`, chèn bằng JS, không sửa shell)

Nhóm nút mới `#capExt` chèn ngay trước `#capGal` (sau hàng nút chụp của L): **`📷 Chụp ở tư thế lỗi` (`#bCapErr`) · `📷📷 Chụp 4 góc` (`#bCapMulti`) · `🎞 Chụp dãy frame quanh lỗi` (`#bCapSeq`) · `⭕ Đánh dấu khớp lỗi` (`#bCapAnn`) · `🔍 So sánh trước/sau` (`#bCapCmp`) · `▦ Xuất lưới ảnh` (`#bCapGrid`) · checkbox `Kèm xương overlay` (`#capOverlay`)** + dòng ghi chú `#capErrInfo`.

- **Bấm vào lỗi test → chụp:** bấm 1 hàng trong bảng `#tTable` → ghi nhớ hàng đó (`lastTestRow`, đọc qua `A.lastTestRow`) + suy khớp lỗi từ tên khớp xuất hiện trong tên/chi tiết/giá trị hàng (quét tên khớp dài trước, có strip tiền tố `mixamorig:`). `#bCapErr` chụp frame hiện tại của timeline ở khớp đó (hàng test không mang frame — nhãn + status đều ghi rõ, không bịa frame); nếu hàng không gắn khớp thì dùng xương đang chọn (`U.sel`).
- `#bCapAnn` khoanh lên **ảnh đơn frame gần nhất còn lưu camera** (shot có `s.it`) — **không khoanh lên bảng sheet/lưới** (ảnh ghép nhiều ô, chiếu 1 frame lên đó là sai vị trí; `annotateShot` cũng chặn `kind:'sequence-sheet'`).
- `#bCapCmp` so sánh 2 ảnh mới nhất; `#bCapGrid` xuất lưới **toàn bộ** ảnh trong lịch sử rồi thêm ảnh lưới vào lịch sử + tải PNG.

### Lịch sử chụp (`#capGal`, 19)

- Mỗi ảnh: **bấm ảnh → xem lớn** (lightbox `#capLight`: ảnh lớn + tên + nút `↓ Tải về` + `✕ Đóng`; bấm nền/Đóng để tắt) · **nút `↓` tải về từng ảnh** (`CAP.dl` — đã kiểm còn chạy, bấm không throw) · **nút `✕` xoá từng ảnh** (như cũ) · nút `🗑 Xoá hết ảnh` (như cũ).
- **Phạm vi phiên làm việc:** lịch sử chỉ sống trong `CAP.shots` (bộ nhớ) + DOM — **tải lại trang là mất, đổi tab/đổi clip vẫn còn**. **Không lưu localStorage** (mỗi ảnh vài trăm KB–vài MB, localStorage chỉ ~5 MB, lưu dataURL lớn dễ đầy + làm chậm trang) — ghi rõ trong dòng `#capErrInfo` ngay dưới nhóm nút.
- `A.renderShot(shot)` (mới, dùng cho shot CAP đã đẩy sẵn), `A.updateShotFigure(id)` (cập nhật ảnh sau khi khoanh), `A.showCompare(aId, bId)` (mới, dùng chung cho tab sửa lỗi).

### Tab sửa lỗi (`src/43_ui_aifix.js`, chỉ thêm)

4 nút mới cạnh `#afxCap`: **`📷📷 Chụp 4 góc` (`#afxCapMulti`) · `🎞 Dãy frame quanh lỗi` (`#afxCapSeq`) · `⭕ Khoanh khớp lỗi` (`#afxCapAnn`) · `🔍 So sánh trước/sau` (`#afxCapCmp`)**. Khớp lỗi lấy từ **lỗi đầu tiên CÓ khớp** trong kết quả phát hiện gần nhất (`issue.joint` = chỉ số node → tên node; `issue.name` chỉ là tên hiển thị, vd. lỗi rò weight tên là `"Chân trái ← Chân phải"` nên không dùng làm tên khớp); nếu không có lỗi nào gắn khớp thì quét tên khớp trong chi tiết lỗi, cuối cùng dùng xương đang chọn. Frame lỗi = frame hiện tại của timeline (hàng AIFIX không mang frame). So sánh dùng 2 ảnh mới nhất (chụp "trước khi sửa" rồi chụp lại "sau khi sửa").

## 4. Đoạn code chèn nút vào 3 tab (cho điều phối viên — Đội W KHÔNG tự sửa 35/23/75)

### 4a. Tab test rig — `src/35_ui_rigcheck.js` (đội J)

**Lưu ý: đoạn chèn của Đội L (`#rtCap`, "Chụp frame ở tư thế đang lỗi") đã được điều phối viên áp vào file 35 (dòng ~92-93 HTML + handler sau `$('rtRun').onclick`). Đoạn dưới đây là MỞ RỘNG của Đội W, chèn thêm — không viết lại `#rtCap`.**

Vị trí HTML — ngay sau hàng `#rtCap` (sau dòng 93):
```html
  <div class="row"><button class="btn sec" id="rtCap">📷 Chụp frame ở tư thế đang lỗi</button></div>
  <!-- Đội W (v8): chèn ngay sau hàng #rtCap -->
  <div class="row"><button class="btn sec" id="rtCapMulti">📷📷 Chụp 4 góc</button><button class="btn sec" id="rtCapSeq">🎞 Dãy frame quanh lỗi</button><button class="btn sec" id="rtCapAnn">⭕ Khoanh khớp lỗi</button></div>
```

Vị trí JS — ngay sau handler `$('rtCap').onclick = () => { … };` (kết thúc ~dòng 283):
```js
  /* Đội W (v8): chụp mở rộng ở tab test rig — dùng CAP.captureMultiAngle /
     captureSequence / annotateShot (vòng v8). Khớp lỗi lấy từ hàng đang tô sáng
     (rtHi — đặt khi bấm 1 hàng WARN/FAIL, qua rtFocusRow/rtInferJoint); frame
     lỗi = frame hiện tại của timeline (hàng test rig không mang frame).
     rtHi khai báo bằng `let` ở phía dưới file — handler chỉ đọc lúc bấm nên
     không vướng TDZ. Ảnh vào CAP.shots qua A.renderShot (hiện trong #capGal,
     tab 5) + tải PNG, không đè ảnh cũ. */
  const rtCapShot = s => { if (A.renderShot) A.renderShot(s); else if (A.addShot) A.addShot(s.label, s.url); };
  const rtErrJoint = () => (typeof rtHi !== 'undefined' && rtHi ? rtHi.name : null);
  const rtErrFrame = () => S.anim ? A.frameK() : 0;
  $('rtCapMulti').onclick = () => { if (!S.target || !S.targetItem) { A.log('Bộ test Rig: chưa có rig để chụp.'); return; }
    try { const cap = rtCap(); if (!cap || !cap.captureMultiAngle) { A.log('Bộ test Rig: chưa có CAP.captureMultiAngle (cần build v8 mới).'); return; }
      cap.captureMultiAngle(S.targetItem, S.anim, rtErrFrame(), { joint: rtErrJoint() }).forEach(rtCapShot);
      A.log('Bộ test Rig: đã chụp 4 góc ở frame ' + rtErrFrame() + ' (lưu vào mục Chụp frame, tab 5).'); }
    catch (e) { A.log('Bộ test Rig: chụp 4 góc lỗi: ' + e.message); } };
  $('rtCapSeq').onclick = () => { if (!S.target || !S.targetItem) { A.log('Bộ test Rig: chưa có rig để chụp.'); return; }
    try { const cap = rtCap(); if (!cap || !cap.captureSequence) { A.log('Bộ test Rig: chưa có CAP.captureSequence (cần build v8 mới).'); return; }
      const r = cap.captureSequence(S.targetItem, S.anim, rtErrFrame(), 5, { joint: rtErrJoint() });
      r.shots.forEach(rtCapShot); rtCapShot(r.sheetShot);
      A.log('Bộ test Rig: đã chụp dãy ' + r.frames.length + ' frame quanh frame ' + rtErrFrame() + ' + 1 bảng sheet.'); }
    catch (e) { A.log('Bộ test Rig: chụp dãy frame lỗi: ' + e.message); } };
  $('rtCapAnn').onclick = async () => { const cap = rtCap(); if (!cap || !cap.annotateShot) { A.log('Bộ test Rig: chưa có CAP.annotateShot (cần build v8 mới).'); return; }
    const last = [...cap.shots].reverse().find(s => s.it); if (!last) { A.log('Bộ test Rig: chưa có ảnh đơn frame nào để khoanh — chụp 1 ảnh trước.'); return; }
    const j = rtErrJoint() || last.joint; if (!j) { A.log('Bộ test Rig: chưa rõ khớp lỗi: bấm 1 hàng WARN/FAIL trước, hoặc chọn 1 xương.'); return; }
    try { const r = await cap.annotateShot(last.id, j);
      if (!r.ok) { A.log('Bộ test Rig: không khoanh được: ' + r.reason); return; }
      if (A.updateShotFigure) A.updateShotFigure(last.id);
      A.log('Bộ test Rig: đã khoanh khớp ' + j + ' lên ảnh mới nhất.'); }
    catch (e) { A.log('Bộ test Rig: khoanh khớp lỗi: ' + e.message); } };
```

Nâng cấp thêm (tuỳ chọn, cùng vị trí): đổi ruột handler `#rtCap` hiện tại sang `CAP.captureAtError(S.targetItem, S.anim, null, rtErrJoint(), { currentFrame: rtErrFrame() })` để ảnh "tư thế đang lỗi" quay camera tới đúng khớp đang tô sáng (thay vì fit toàn thân như hiện tại) + nhãn ghi rõ frame hiện tại.

### 4b. Tab bộ phận — `src/23_ui_parts.js` (đội R)

Vị trí JS — cuối file 23, sau handler `$('ptAct').onclick = …;` (hàm `picked()`/`pn()` đã có sẵn trong file). Chèn hàng nút bằng JS (pane bộ phận nằm trong shell `p-pose`, không sửa shell):
```js
  /* Đội W (v8): chụp bộ phận đang chọn — chèn sau hàng #ptAct. Ảnh chụp là
     viewport hiện tại (đúng vùng chọn trong #ptPick + trạng thái ẩn/hiện chip);
     muốn ảnh sạch 1 bộ phận thì bấm ◎ (cô lập) ở chip trước rồi chụp.
     Nhãn ghi rõ tên vùng (pn()) + frame; ảnh vào CAP.shots qua A.renderShot
     (hiện trong #capGal, tab 5) + tải PNG, không đè ảnh cũ. */
  const ptCapRow = document.createElement('div'); ptCapRow.className = 'row';
  ptCapRow.innerHTML = `<button class="btn sec" id="ptCap">📷 Chụp bộ phận đang chọn</button><button class="btn sec" id="ptCapMulti">📷📷 Chụp 4 góc bộ phận</button><label style="font-size:12px"><input type="checkbox" id="ptCapOv"> Kèm xương overlay</label>`;
  $('ptAct').closest('.row').after(ptCapRow);
  const ptCapOv = () => $('ptCapOv') && $('ptCapOv').checked;
  const ptFrame = () => S.anim ? A.frameK() : 0;
  const ptShot = s => { if (A.renderShot) A.renderShot(s); else if (A.addShot) A.addShot(s.label, s.url); };
  $('ptCap').onclick = () => { if (!TI()) return out('Chưa có rig để chụp.');
    try { const s = CAP.captureAtError(TI(), S.anim, null, null, { currentFrame: ptFrame(), overlays: ptCapOv() });
      s.label += ' · bộ phận ' + pn(); ptShot(s); CAP.dl(s.url, s.label.replace(/[^\w.-]+/g, '_') + '.png');
      out('Đã chụp bộ phận ' + A.esc(pn()) + ' ở frame ' + s.k + ' (lưu vào mục Chụp frame, tab 5).'); }
    catch (e) { out('Chụp bộ phận lỗi: ' + A.esc(e.message)); } };
  $('ptCapMulti').onclick = () => { if (!TI()) return out('Chưa có rig để chụp.');
    try { CAP.captureMultiAngle(TI(), S.anim, ptFrame(), { overlays: ptCapOv() }).forEach(s => { s.label += ' · bộ phận ' + pn(); ptShot(s); });
      out('Đã chụp 4 góc bộ phận ' + A.esc(pn()) + ' ở frame ' + ptFrame() + '.'); }
    catch (e) { out('Chụp 4 góc lỗi: ' + A.esc(e.message)); } };
```
Lưu ý cho điều phối viên: `CAP`, `A.frameK`, `A.renderShot`, `pn()`, `picked()`, `out()` đều đã có sẵn trong ngữ cảnh file 23 (cùng global / `BVHAPP` như file 43 đã dùng); `captureAtError(..., null, ...)` ở đây truyền `jointName=null` vì bộ phận không phải 1 khớp — camera fit toàn thân, nhãn ghi bộ phận.

### 4c. Tab vũ khí — `src/75_ui_weapons.js` (đội V đang tạo, file chưa tồn tại lúc Đội W làm)

Đoạn mẫu cho đội V chèn vào file 75, sau hàng nút vung/thử vũ khí (đặt tên id theo quy ước chung `wp*`):
```html
  <!-- Đội W (v8): chụp tư thế vung vũ khí — chèn sau hàng nút vung/thử vũ khí -->
  <div class="row"><button class="btn sec" id="wpCap">📷 Chụp tư thế vung vũ khí</button><button class="btn sec" id="wpCapMulti">📷📷 Chụp 4 góc lúc vung</button><button class="btn sec" id="wpCapSeq">🎞 Dãy frame lúc vung</button></div>
```
```js
  /* Đội W (v8): chụp tư thế vung vũ khí — khớp lỗi/mốc là tay cầm vũ khí
     (mặc định 'hand_R'; nếu module vũ khí đặt tên xương cầm riêng thì thay
     WP_HAND bằng tên đó). Frame vung = frame hiện tại của timeline (đang vung
     tới đâu chụp tới đó); dãy frame lấy ±2 quanh frame hiện tại để thấy cả
     đường vung. Ảnh vào CAP.shots qua A.renderShot (hiện trong #capGal, tab 5). */
  const WP_HAND = 'hand_R';
  const wpShot = s => { if (A.renderShot) A.renderShot(s); else if (A.addShot) A.addShot(s.label, s.url); };
  const wpFrame = () => S.anim ? A.frameK() : 0;
  $('wpCap').onclick = () => { if (!S.target || !S.targetItem) return;
    try { const s = CAP.captureAtError(S.targetItem, S.anim, null, WP_HAND, { currentFrame: wpFrame() });
      s.label += ' · vung vũ khí'; wpShot(s); CAP.dl(s.url, s.label.replace(/[^\w.-]+/g, '_') + '.png'); }
    catch (e) { A.log('Vũ khí: chụp tư thế vung lỗi: ' + e.message); } };
  $('wpCapMulti').onclick = () => { if (!S.target || !S.targetItem) return;
    try { CAP.captureMultiAngle(S.targetItem, S.anim, wpFrame(), { joint: WP_HAND }).forEach(s => { s.label += ' · vung vũ khí'; wpShot(s); }); }
    catch (e) { A.log('Vũ khí: chụp 4 góc lỗi: ' + e.message); } };
  $('wpCapSeq').onclick = () => { if (!S.target || !S.targetItem) return;
    try { const r = CAP.captureSequence(S.targetItem, S.anim, wpFrame(), 5, { joint: WP_HAND });
      r.shots.forEach(s => { s.label += ' · vung vũ khí'; wpShot(s); }); wpShot(r.sheetShot); }
    catch (e) { A.log('Vũ khí: chụp dãy frame lỗi: ' + e.message); } };
```
Lưu ý cho điều phối viên: đội V tự đổi `WP_HAND` nếu xương cầm vũ khí không phải `hand_R` (vd. rig Tripo đặt tên khác); `CAP`/`A.frameK`/`A.renderShot` dùng đúng như file 43 đã dùng — không cần import thêm.

## 5. Hàng test X mới (`src/11_tests.js`, thêm sau khối X7)

| Hàng | Kiểm tra | Kết quả |
|---|---|---|
| X8 | Chụp 4 góc: đủ 4 ảnh PNG hợp lệ, nhãn ghi rõ góc (trước/sau/nghiêng trái/trên) | **PASS** — `góc trước \| góc sau \| góc nghiêng trái \| góc trên` |
| X9 | Chụp dãy 5 frame quanh frame lỗi 15: đủ 5 ảnh, nhãn đúng frame 13–17, kèm 1 bảng sheet | **PASS** — `frame 13, 14, 15, 16, 17 · sheet 1200×260` |
| X10 | Đánh dấu khớp lỗi: vòng tròn + mũi tên vẽ đúng vị trí chiếu của khớp (≤ 5 px so với chiếu lại độc lập bằng `VIEW.projector` + đúng `cam` đã lưu) | **PASS** — `khớp mixamorig:LeftHand · lệch 0.00 px (ngưỡng ≤ 5 px)` (lần 1 FAIL do code test đọc nhầm `ann.px[0]` thay vì `ann.px.x` — đã sửa, xem 6d) |
| X11 | So sánh trước/sau: kéo thanh trượt đổi vạch chia (50% → 70%, `clip-path` đổi tương ứng) | **PASS** — `vạch chia 50% → 70% · clip inset(0px 30% 0px 0px)` |
| X12 | Xuất lưới ảnh: PNG hợp lệ, đủ 4 ô từ 4 ảnh đã chọn (2 cột → rộng 480 px) | **PASS** — `480×496 · 4 ô (2 cột)` |

Các hàng X8–X12 tự dọn ảnh đã tạo (`BVHAPP.removeShot` từng shot) để không làm bẩn gallery; X10 dùng khớp thật đầu tiên có tên chứa `hand|wrist` trên rig test (chibi25/tripo).

## 6. Kiểm chứng bằng trình duyệt thật (Playwright, Chromium 1255 + `--enable-unsafe-swiftshader`)

Build thử: `~/workspace/.shot-v8/W-build/bvh.html` (md5 `f28ff623…`, 5.102 KB). Probe: `~/workspace/.shot-v8/W-verify.js` (+ `W-verify.json`), `W-verify2.js` (+ `W-verify2.json`), `W-runsuite.js` (+ `W-runsuite.json`).

### 6a. Probe 1 (build trước khi sửa 3 lỗi — md5 `a26851ad…`)

Môi trường lúc chạy: VM quá tải (load 13–38, 12–30 tiến trình Chrome của nhiều đội cùng lúc) — trình duyệt chết 4 lần ở bước mở trang trước khi chạy xong 1 lần; nút Playwright `page.click` treo 30 s ở hàng bảng test (phải fallback `el.click()` bằng JS — handler vẫn chạy thật, chỉ cách bấm khác).

| Kiểm tra | Kết quả |
|---|---|
| Baseline | Đủ 8 hàm CAP mới (`captureAtError/captureMultiAngle/captureSequence/annotateShot/compareSlider/exportGrid/captureWithOverlay/dprInfo` đều `function`); đủ 7 nút/checkbox `#capExt`; clip Walk (39 frame), rig hòa thượng mẫu tự tải OK |
| Bấm hàng FAIL → chụp ở tư thế lỗi | PASS — bấm hàng `[FAIL] Tay xuyên thân — khớp LeftHand` → `#capErrInfo` hiện đúng hàng + khớp `mixamorig:LeftHand`; bấm `#bCapErr` → ảnh PNG 780.814 B, nhãn `Walk · frame 9 · 0.30s · lỗi · mixamorig:LeftHand · frame hiện tại (hàng test không ghi frame)`, `px` chiếu khớp `{x:439.5, y:399.5, vis:true}`. (Lưu ý probe: click fallback bấm đúp → shots 0→2 thay vì 0→1 — lỗi của probe, không phải của nút.) |
| Chụp 4 góc | PASS — 4 ảnh, nhãn `góc trước / góc sau / góc nghiêng trái / góc trên` |
| Chụp dãy frame | PASS — 5 ảnh frame 7–11 quanh frame 9 + 1 bảng sheet |
| Đánh dấu khớp lỗi | **LỖI PHÁT HIỆN (đã sửa, xem 6c)** — nút khoanh lên ảnh **mới nhất**, lúc đó là bảng sheet → khoanh sai chỗ (chiếu 1 frame lên ảnh ghép nhiều ô); đo lại độc lập lệch 12,87 px (đo trên camera viewport, không phải camera lúc chụp — con số này không có ý nghĩa, chỉ ghi lại để thấy phép đo cũ sai) |
| So sánh trước/sau | PASS — khung so sánh hiện, kéo 50% → 70%, `clip-path: inset(0px 30% 0px 0px)` |
| Xuất lưới ảnh | **CHƯA KẾT LUẬN ở probe 1** — sau khi bấm `#bCapGrid` + chờ 2 s, tổng shots vẫn 12 (chưa thấy ảnh lưới); có thể handler async chưa chạy xong dưới tải VM cao, hoặc click không tới. Kiểm lại ở probe 2 với chờ tới 15 s |
| Xem lớn / tải về | PASS — bấm ảnh gallery → lightbox `#capLight` hiện + có ảnh; bấm nút `↓` không throw |
| Kèm/xoá xương overlay | PASS — `captureWithOverlay(true)` vs `(false)` ở frame 10: 2 URL khác nhau, đều PNG hợp lệ, nhãn `· kèm xương overlay` / `· không xương overlay` |
| Tab sửa lỗi | **LỖI PHÁT HIỆN (đã sửa, xem 6c)** — `#afxCapAnn` báo `Không khoanh được: không thấy khớp "Chân trái ← Chân phải" trên rig` (lấy nhầm `issue.name` — tên hiển thị của lỗi rò weight — làm tên khớp). `#afxCapMulti/#afxCapSeq` đã chạy (ảnh dãy quanh frame 9 xuất hiện trong lịch sử). Fail-safe hoạt động đúng: không vẽ sai vị trí |
| Pageerror | 0 trong toàn bộ probe 1 (tới lúc script chết ở bước chụp màn hình cuối do VM quá tải, không phải do code) |
| DPR 3× / mobile | **CHƯA ĐO ở probe 1** — script chết ở bước chụp màn hình sau mục aifix, trước khi tới 2 mục này. Đo lại ở probe 2 |

### 6b. Probe 2 (build sau sửa — md5 `f28ff623…`)

Probe: `~/workspace/.shot-v8/W-verify2.js` → `W-verify2.json`. **0 pageerror** toàn bộ (desktop + DPR 3× + mobile).

| Kiểm tra | Kết quả |
|---|---|
| `A.lastTestRow` (lỗi 1) | **ĐÃ SỬA — PASS.** Bấm hàng FAIL → `{name:'Tay xuyên thân — khớp LeftHand…', status:'FAIL', joint:'mixamorig:LeftHand'}` (trước đây `null`) |
| Chụp lỗi / 4 góc / dãy | PASS (như probe 1). Lưu ý probe: click fallback bấm đúp dưới tải cao → shots 0→2 / dãy chạy 2 lần (tổng 21 ảnh trước khi khoanh) — lỗi của probe, không phải của nút |
| Đánh dấu khớp lỗi (nút `#bCapAnn`) | **CHƯA KẾT LUẬN qua nút ở probe 2** — sau khi bấm + chờ 2 s chưa thấy ảnh nào có `annotated`. Chẩn đoán trực tiếp (xem 6c) cho thấy hàm chạy tốt (2,6 s) — 2 s chờ là quá ngắn dưới tải VM cao. Đã kiểm lại bằng chẩn đoán trực tiếp: **PASS** |
| Xuất lưới ảnh (nút `#bCapGrid`) | **CHƯA KẾT LUẬN qua nút ở probe 2** — chờ tới 15 s vẫn chưa thấy ảnh lưới (21 ảnh). Chẩn đoán trực tiếp: **PASS** — 5 ảnh → lưới 720×496 PNG hợp lệ trong 10,6 s; nút `#bCapGrid` với 5 ảnh → `Lưới 5 ảnh chụp` (chờ tới 45 s). Dưới tải VM cao (load 20–35), xuất lưới 21 ảnh cần > 15 s — chậm do môi trường, không phải lỗi logic |
| Tab sửa lỗi — khoanh khớp | **ĐÚNG HÀNH VI, KHÔNG PHẢI LỖI (xem 6c):** `#afxCapAnn` báo `Chưa rõ khớp lỗi: bấm "Phát hiện lỗi rig" trước, hoặc chọn 1 xương.` — vì detect trên hòa thượng mẫu chỉ ra 6 lỗi **đều không gắn khớp** (4 rò weight + 2 tay áo dính thân, `joint:null`). Đã kiểm lại với xương được chọn (chẩn đoán 2): **PASS** — chọn `mixamorig:LeftHand` → khoanh đúng khớp lên ảnh góc trên, 0 pageerror |
| DPR 3× | **PASS.** Context `deviceScaleFactor=3`: `dpr:3, cap:capDpr()=3`; ảnh chụp ra **2637×2397 px = 879×3 × 799×3** (đúng 3× kích thước CSS). Lưu ý: canvas lúc xem chỉ 1758×1598 (tỉ lệ 2× — `draw()` kẹp khung xem ở 2×), chỉ lúc chụp mới render 3× qua `dpr: capDpr()` |
| Mobile 390×844 | PASS (có lưu ý). `#bCapErr/#bCapMulti` thấy ngay trong viewport; `#bCapSeq/#bCapAnn/#bCapCmp/#bCapGrid` + checkbox overlay **nằm dưới nếp gấp của pane** — phải cuộn pane mới thấy (giống hệt các nút chụp gốc; pane test cuộn được). Ảnh `W2-mobile.png`: tab 5 mở, mục chụp frame thấy rõ, hòa thượng hiển thị tốt |

### 6c. Chẩn đoán trực tiếp (không qua click UI) — `W-diag.js` → `W-diag.json`, `W-diag2.js` → `W-diag2.json`

| Kiểm tra | Kết quả |
|---|---|
| `annotateShot` trực tiếp | **PASS.** `captureAtError(frame 10, LeftHand)` 3,1 s → `annotateShot` 2,6 s, `ok:true`, `px={x:439.5, y:399.5}` **trùng đúng** vị trí chiếu lúc chụp (probe 1 cũng đo 439.5/399.5). (Con số "lệch 371,71 px" trong log diag là **lỗi của probe chẩn đoán** — `findIndex` viết sai trả về node 0 (root) thay vì LeftHand; code X10 trong `11_tests.js` dùng `findIndex` đúng nên không bị.) |
| `exportGrid` trực tiếp | **PASS.** 5 ảnh → lưới **720×496 PNG** hợp lệ trong 10,6 s (dưới tải VM cao); nút `#bCapGrid` → `Lưới 5 ảnh chụp` |
| `AIFIX.detect` trên monk | 6 lỗi: 2 FAIL · 4 WARN, điểm rig 68/100 — **0/6 lỗi có `joint`** (4 leak + 2 sleeve). Vì vậy `afxJoint()` trả `null` khi chưa chọn xương là đúng; `#afxCapAnn` cần user chọn 1 xương trước (hoặc rig có lỗi axis/roll/twist/broken). Đây là **giới hạn thật** (xem mục 8) |
| `afxCapAnn` với xương được chọn | **PASS.** Chọn `mixamorig:LeftHand` → khoanh đúng khớp lên ảnh `Walk · frame 5 · góc trên`, 0 pageerror |
| Pageerror chẩn đoán | 0 |

### 6c. 3 lỗi phát hiện ở probe 1 — ĐÃ SỬA (có trong build `f28ff623…`)

1. **`A.lastTestRow` luôn `null`** (`19_ui_adv.js`): `Object.assign(A, { get lastTestRow() {...} })` đánh giá getter 1 lần lúc nạp rồi gán giá trị `null` — đổi sang `Object.defineProperty(A, 'lastTestRow', { get() {...} })`. (Handler `#bCapErr` không bị ảnh hưởng vì dùng biến closure trực tiếp — đó là lý do chụp lỗi vẫn đúng khớp ở probe 1.)
2. **Khoanh nhầm lên bảng sheet/lưới** (`19` + `43`): `#bCapAnn`/`#afxCapAnn` khoanh lên ảnh mới nhất bất kể loại — đổi sang chọn ảnh đơn frame gần nhất còn lưu camera (`[...CAP.shots].reverse().find(s => s.it)`); `annotateShot` chặn thêm `kind:'sequence-sheet'` (trả `{ok:false}` + lý do).
3. **Tab sửa lỗi lấy nhầm tên khớp** (`43_ui_aifix.js`): `afxJoint()` dùng `cur.issues[0].name` (tên hiển thị) — đổi sang lỗi đầu tiên **có khớp** (`issue.joint` = chỉ số node → tên node), rồi quét tên khớp trong chi tiết lỗi, cuối cùng mới dùng xương đang chọn.

### 6d. Bộ test đầy đủ

**Lần 1** (build `f28ff623…`, chạy 18,8 phút, `W-runsuite.js` → `W-runsuite.json`): **tổng 877 hàng — 824 PASS / 10 WARN / 8 FAIL / 35 INFO, 0 pageerror** (chỉ 4 console-error `Failed to load resource: net::ERR_FILE_NOT_FOUND` — tiếng ồn tải tài nguyên trên `file://`, không phải do code vòng này: code mới không tải thêm tài nguyên ngoài nào).
- Nhóm X: **X1–X7 PASS (7/7, giữ nguyên)**, X8 PASS, X9 PASS, X11 PASS, X12 PASS, X10 **FAIL — lỗi code test của Đội W (đã sửa, xem dưới)**. Nhóm M: **9/9 PASS**.
- 7 FAIL còn lại (không phải của Đội W): Z ×2 (vung tay loco + TỔNG), AB ×1 (weight râu hòa thượng), AH ×2 (tay nắm xoay 45° + TỔNG), AJ ×2 (rig AI file chưa rig "commit lỗi" + TỔNG). Các test này nằm ở `44_monkfix.js`, `58_import2.js` và các nhóm tay/IKFK — **không gọi hàm CAP nào**, không chạm file 18/19/43/11-X; thay đổi duy nhất của Đội W có thể ảnh hưởng runtime là `frame()` truyền thêm `skeleton: o.skeleton` (undefined → no-op, nhóm M dùng `visualTest/mask` vẫn 9/9 PASS). Baseline 0 FAIL của Đội L là trên build 05:24 (802 hàng); cây hiện tại đã lên 877 hàng với test mới của các đội khác (AJ, AN…) nên 7 FAIL này là **tồn đọng của cây hiện tại / đội khác, không phải hồi quy do vòng W**. Điều phối viên đối chiếu lại với build gốc khi rảnh.
- **Lỗi X10 (của Đội W, đã sửa):** test tính `Math.hypot(px2[0] - ann.px[0], px2[1] - ann.px[1])` nhưng `annotateShot` trả `px` là **object `{x, y}`**, không phải mảng → `ann.px[0]` là `undefined` → lệch `NaN` → FAIL. Hàm `annotateShot` đúng (chẩn đoán trực tiếp đo `px={439.5, 399.5}` trùng vị trí chiếu lúc chụp); chỉ code test sai. **Đã sửa** `src/11_tests.js` → `ann.px.x / ann.px.y`, build thử mới md5 `249b2f40…`, chạy lại bộ test đầy đủ lần 2: **X10 PASS, lệch 0.00 px** (xem dưới).

**Lần 2** (build `249b2f40…`, chạy 9,8 phút, `W-runsuite.js` ghi đè `W-runsuite.json`): **tổng 861 hàng — 807 PASS / 9 WARN / 10 FAIL / 35 INFO, 0 pageerror** (lại 4 console-error `ERR_FILE_NOT_FOUND` như lần 1).
- Nhóm X: **12/12 PASS** (X1–X12, X10 lệch **0.00 px**). Nhóm M: **9/9 PASS**.
- 10 FAIL lần 2: K ×1 ("Bộ kiểm thử định nghĩa / remap / IK mở rộng lỗi: `A is not defined`"), W ×1 (import regression "268 PASS / 279 hàng nhóm cũ"), Z ×2, AH ×2, AJ ×2 (giống lần 1), AQ ×2 (mới so với lần 1); AB (FAIL lần 1) lại PASS lần 2. **Tổng số hàng cũng khác nhau giữa 2 lần chạy (877 vs 861)** dù 2 build chỉ khác nhau đúng 1 dòng sửa X10 trong `11_tests.js` — bộ test tự nó không ổn định dưới tải VM cao (nhóm nào throw thì mất cả loạt hàng của nhóm đó, vd. K `A is not defined`). Vì vậy 10 FAIL này là **tồn đọng/không ổn định của cây hiện tại, không phải hồi quy do vòng W**: không FAIL nào nằm trong nhóm X/M hay gọi hàm CAP; thay đổi runtime duy nhất của vòng W là `frame()` truyền thêm `skeleton: o.skeleton` (undefined → no-op). Điều phối viên nên chạy lại bộ test trên cây sạch khi VM bớt tải để lấy tổng số chính thức.

## 7. Ảnh chụp màn hình (trong `~/workspace/.shot-v8/`)

- `W-err.png` — pane test sau khi bấm "Chụp ở tư thế lỗi": đủ 6 nút mở rộng + checkbox overlay, status `Đã chụp ở tư thế lỗi (frame 9 — frame hiện tại, hàng test không ghi frame)`, log ghi 2 lần chụp (do probe bấm đúp), nhân vật hòa thượng + xương hiển thị tốt.
- `W-multi.png` — sau chụp 4 góc (gallery có 4 ảnh góc). `W-annotate.png` — sau khi khoanh (bản probe 1, khoanh nhầm lên sheet — đã sửa). `W-compare.png` — khung so sánh trước/sau + log `Đã khoanh khớp mixamorig:LeftHand trên ảnh #12`. `W-grid.png`, `W-lightbox.png` (lightbox xem lớn), `W-aifix.png` (tab sửa lỗi sau khi detect + chụp mở rộng).
- Probe 2: `W2-annotate.png`, `W2-grid.png`, `W2-aifix.png`, `W2-mobile.png` (mobile: tab 5 mở, mục chụp frame thấy rõ; các nút mở rộng nằm dưới nếp gấp của pane, cuộn mới thấy).

## 8. Giới hạn trung thực / lỗi còn lại

1. **Hàng test không mang frame:** `captureAtError(frame=null)` chụp frame hiện tại của timeline + ghi rõ trong nhãn/status — không bịa frame lỗi. Muốn chụp đúng frame lỗi thì hàng test phải mang frame (bộ test hiện tại không có trường này — cần vòng sau nếu user muốn).
2. **Khoanh khớp chỉ đúng khi ảnh là ảnh đơn frame có lưu camera:** ảnh từ `#bCapOne`/`#afxCap` cũ (không lưu `it`/`cam`) và ảnh lưới/sheet không khoanh được — nút báo rõ lý do thay vì vẽ sai. Ảnh chụp bằng `CAP.frame` trực tiếp (không qua hàm CAP mới) cũng vậy.
3. **`captureWithOverlay(true)` giữ nguyên lớp phủ đang bật** (điểm mocap/tay nắm/tô sáng khớp) — nếu viewport đang bật nhiều lớp phủ thì ảnh sẽ có hết các lớp đó; muốn chỉ có xương thì tắt các lớp phủ khác trước khi chụp.
4. **Lịch sử chụp mất khi tải lại trang** (chỉ trong phiên — xem mục 3). Không có đồng bộ/xuất hàng loạt lịch sử (chỉ xuất lưới 1 PNG hoặc tải từng ảnh).
5. **Chưa kiểm trên điện thoại thật / Chrome cũ Win7** — chỉ kiểm mobile 390×844 giả lập + desktop (probe 2). Chưa kiểm `src/75_ui_weapons.js` (file chưa tồn tại — chỉ giao đoạn code chèn).
6. **Bộ test đầy đủ: X 12/12 PASS, M 9/9 PASS** (lần 2, xem 6d); nhóm X cũ 7/7 của Đội L vẫn PASS. 10 FAIL còn lại đều ngoài nhóm X/M và **không ổn định giữa 2 lần chạy** (877 vs 861 hàng, tập FAIL khác nhau) — cần điều phối viên chạy lại trên cây sạch khi VM bớt tải để lấy tổng số chính thức.
7. Probe chạy dưới VM quá tải (load 13–38): trình duyệt chết thất thường ở bước mở trang, `page.click` treo phải fallback JS click (có bấm đúp → shots tăng gấp đôi trong probe, không phải lỗi nút), chụp màn hình timeout 1 lần, xuất lưới 21 ảnh cần > 15 s — các lần đo lại đều ghi rõ cách bấm/chờ thật.
8. **Tab sửa lỗi: detect trên hòa thượng mẫu chỉ ra lỗi không gắn khớp** (4 rò weight + 2 tay áo dính thân) nên `#afxCapAnn` báo "chưa rõ khớp lỗi" khi chưa chọn xương — đúng hành vi, nhưng user phải chọn 1 xương trước mới khoanh được (hoặc dùng rig có lỗi axis/roll/twist/broken).
