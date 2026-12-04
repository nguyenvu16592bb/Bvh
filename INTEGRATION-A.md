# INTEGRATION-A.md — Nối đội A (v8): Import file chưa rig / không animation (GLB)

Đội A chỉ tạo mới 3 file, không sửa file nào khác. Tài liệu này ghi chính xác
từng chỗ người tích hợp cần sửa, với số dòng + code cũ/mới đã kiểm tra trên cây
v8-import (base v7, head repo `154d1f29`). Tất cả tên hàm / biến dưới đây đều
là tên thật đã đọc trong code — không bịa.

## File đội A đã giao (đã build + kiểm bằng trình duyệt thật)

- `src/58_import2.js` — global `IMPORT2` (đăng ký `window.BVHAPP.IMPORT2`).
  API: `isUnrigged(sc)`, `bboxOf(sc)`, `summarizeUnrigged(sc, file)`,
  `neutralizeSkinWeights(sc)`, `showUnrigged(sc, summary)`,
  `handleUnrigged(sc, summary, warns)`, `importUnriggedFile(file, opts)`,
  `rigWithAI(sc, opts)`, `buildUnriggedGLB()`, `runTests(rows, row)`.
- `src/59_ui_import2.js` — tab `📦 File chưa rig` (`button[data-t="import2"]`,
  pane `#p-import2`); đăng ký thêm `window.BVHAPP.IMPORT2UI` với
  `showUnriggedResult(r)` (xem mục (c) dưới).
- Build: `python3 build.py` tự nối file theo thứ tự số — `58`/`59` đã vào build,
  không sửa `build.py`. `bvh.html` mới chứa `IMPORT2` (đã xác nhận).
  Chưa copy `bvh.html` → `index.html` (xem mục (d)).

## Vì sao cần nối (đã đo thật, không phải đoán)

1. `GLTF.parse` (03) đọc đúng mesh chưa rig: nhánh `rigid`/`xf` khi
   `sc.joints` rỗng đã nướng transform của node vào `pos`, đặt `J=0 / W=1`
   cho mọi đỉnh, giữ nguyên `color` + `image` nhúng + vật liệu.
2. Nhưng `A.setTarget` (12_ui.js, dòng 33) gọi `SK.height(sc)` → `skinPositions`
   đọc `S[0]` trong khi `sc.joints` rỗng (`S = []`) → ném
   `TypeError: Cannot read properties of undefined (reading '0')`. Lỗi ném
   SAU khi `VIEW.add` chạy xong (mesh đã lên viewport) nhưng TRƯỚC khi
   `rigInfo` / `roleTable` / `ground` / `pose` / `frameAll` chạy.
3. Tệ hơn: `VIEW.draw` (08_render.js, mục vẽ khung xương) cũng gọi
   `SK.height(it.sc)`; lỗi ném ra khỏi `tick` (12_ui.js dòng 209 —
   `VIEW.draw()` rồi mới `requestAnimationFrame(tick)`) nên vòng lặp vẽ
   KHÔNG đăng ký lại → viewport đóng băng hẳn trong khi target chưa rig.
   Hai hook trong `tick` (`CTRL.allLines` qua 14_ctrl.js `frames`/`autoShapes`,
   và hook RIGVIEW) cũng gọi `SK.height` mỗi khung, nhưng `tick` bọc hook
   bằng `try/catch` nên chỉ ồn ào console.
4. `IMPORT2.showUnrigged` xử lý trong phạm vi đội A (không sửa file khác):
   trước khi `setTarget`, `neutralizeSkinWeights()` đưa weight về 0 trên
   scene chưa rig — đúng quy ước `SKELAI.stripRig` đã dùng (`jnt`/`wgt` toàn 0).
   Weight `J=0/W=1` của `GLTF.parse` chỉ là placeholder để shader skin chạy,
   vô nghĩa khi không có xương; `VIEW.upload` đã tự thay weight toàn 0 bằng
   `W=1` khi vẽ nên hình hiện y hệt, còn `SK.height` thì trả `{lo:0,hi:0,h:0}`
   thay vì ném lỗi → `setTarget` chạy hết, vòng lặp vẽ sống. File GLB gốc
   trên đĩa không đổi; lúc rig, `SKELAI.commit` dựng lại weight mới hoàn toàn
   (`meshWorldCopy`) nên không ảnh hưởng. `RIG.restPN` cũng bỏ qua weight khi
   `sc.joints` rỗng (`hasW = sc.joints.length && …`) nên AI đo mesh không sai.
   Nếu `setTarget` vẫn ném lỗi vì lý do khác, `showUnrigged` còn đường dự
   phòng: chạy nốt phần đuôi bằng bbox tự tính (`VIEW.overlay.ground`,
   `VIEW.pose`, `VIEW.focus` thay cho `VIEW.frameAll` — `frameAll` chỉ khung
   theo vị trí KHỚP nên với 0 xương nó đứng yên), `enable()`, gọi các hook
   `S.onTarget` như `setTarget` vẫn làm. Trả về `{ ok, via:
   'setTarget' | 'setTarget-fallback', … }`.

---

## (a) Sửa `src/36_import.js` — `parseBuffer` không ném lỗi nữa khi file 0 xương

### (a1) `parseBuffer`, dòng 121–129 — thay câu ném lỗi bằng cờ `unrigged`

Hàm `parseBuffer` bắt đầu ở dòng 102. Code cũ (dòng 121–129):

```js
    if (!sc.joints.length && !sc.meshes.length) throw new Error(`File "${name}" không có xương và không có mesh — không dùng làm nhân vật được. Kiểm tra lại file xuất (có thể chỉ là scene rỗng).`);
    if (!sc.joints.length) throw new Error(`File "${name}" không có xương nào — chỉ có mesh tĩnh, không rig được. Hãy xuất lại file đã rig (Mixamo / Tripo / Blender).`);
    if (!sc.meshes.length) warns.push('File không có mesh — chỉ dùng làm rig chuyển động (retarget / xuất clip), không hiện hình người.');
    if (!sc.anims.length) warns.push('File không có clip animation nhúng.');
    report(2, 1); await yieldUI(); checkAbort(sig);
    const sum = summarize(sc, { name, size: buf.byteLength });
    report(3, 1); await yieldUI(); checkAbort(sig);
    return { sc, summary: sum, warns };
```

Code mới — chỉ đổi dòng 122 thành cờ, giữ nguyên mọi dòng còn lại:

```js
    if (!sc.joints.length && !sc.meshes.length) throw new Error(`File "${name}" không có xương và không có mesh — không dùng làm nhân vật được. Kiểm tra lại file xuất (có thể chỉ là scene rỗng).`);
    const unrigged = !sc.joints.length;   // Đội A (v8): file chưa rig — không ném lỗi nữa
    if (unrigged) warns.push('File chưa có xương nào — chỉ có mesh tĩnh, cần rig bằng Auto Gen Skeleton AI ở tab "File chưa rig" trước khi dùng cho mocap / retarget / xuất.');
    if (!sc.meshes.length) warns.push('File không có mesh — chỉ dùng làm rig chuyển động (retarget / xuất clip), không hiện hình người.');
    if (!sc.anims.length) warns.push('File không có clip animation nhúng.');
    report(2, 1); await yieldUI(); checkAbort(sig);
    const sum = summarize(sc, { name, size: buf.byteLength });
    report(3, 1); await yieldUI(); checkAbort(sig);
    return unrigged ? { sc, summary: sum, warns, unrigged: true } : { sc, summary: sum, warns };
```

An toàn vì `summarize` đã tự chống crash trên scene 0 xương: `SK.height`
nằm trong `try/catch` (`h = null` khi lỗi), `SK.roles` trả `{}` khi không có
xương, `detectRigType` chỉ đọc `sc.joints.map` (mảng rỗng) + `SK.roles`.
Trường hợp 0 xương + 0 mesh vẫn ném lỗi như cũ (dòng 121 không đổi).
Các test nhóm W gọi `parseBuffer` với file hỏng / đuôi sai / file cắt dở /
FBX ASCII / file > 50 MB đều ném lỗi ở các bước trước đó nên không đổi
kết quả. `IMPORT.selfCheck` (mẫu hòa thượng 33 xương) không đổi.

### (a2) `importFile`, dòng 143–144 — rẽ sang `IMPORT2.handleUnrigged`

Hàm `importFile` bắt đầu ở dòng 132. Code cũ (dòng 143–144):

```js
    const { sc, summary, warns } = await parseBuffer(buf, file.name, { signal: sig, onProgress: opts.onProgress });
    report(4, 0.3); await yieldUI(); checkAbort(sig);
```

Code mới — chèn nhánh ngay sau dòng 143, trước `report(4, 0.3)`:

```js
    const { sc, summary, warns, unrigged } = await parseBuffer(buf, file.name, { signal: sig, onProgress: opts.onProgress });
    if (unrigged) {
      // Đội A (v8): file chưa rig — không cài làm rig đích, không chạy RIGCHECK
      // lên scene 0 xương; giao cho IMPORT2 (hiện mesh + chờ rig bằng AI).
      // IMPORT2 đã nạp cùng build (src/58_import2.js, sau 36 theo thứ tự số).
      if (typeof IMPORT2 === 'undefined' || typeof IMPORT2.handleUnrigged !== 'function')
        throw new Error(`File "${file.name}" chưa có xương nào — cần rig bằng AI, nhưng module IMPORT2 chưa nạp (thiếu src/58_import2.js trong build).`);
      return IMPORT2.handleUnrigged(sc, summary, warns);
    }
    report(4, 0.3); await yieldUI(); checkAbort(sig);
```

`IMPORT2.handleUnrigged(sc, summary, warns)` (58, đã có sẵn) tóm tắt lại nếu
chưa có summary, gọi `IMPORT2.showUnrigged` (hiện mesh qua `setTarget` +
đường dự phòng, xem phần "Vì sao cần nối" mục 4), rồi trả về
`{ sc, summary, warns, unrigged: true, shown }` với
`shown = { ok, via: 'setTarget' | 'setTarget-fallback', summary,
weightsNeutralized, setTargetError? }`. `summary` của IMPORT2 có dạng khác
`summary` của IMPORT (36): `clips` là mảng tên (không có `dur`/`frames`/
`tracks`), không có `rolesFound`/`rolesMissing`/`rigType` — nên tab 37
KHÔNG được đưa kết quả này vào `renderResult` (xem mục (c)).

---

## (b) Nối `IMPORT2.runTests` vào `src/11_tests.js` (nhóm AJ)

Chữ ký thật (58): `async function runTests(rows, row)` — tự đẩy hàng bằng
`rows.push(row('AJ', …))`, trả về `{ pass, fail, total, checks }`; dùng dữ
liệu tổng hợp trong trang (mẫu hòa thượng bỏ xương bằng `SKELAI.stripRig` +
GLB chưa rig thật tạo trong bộ nhớ rồi `GLTF.parse`), không cần file ngoài;
cuối test tự khôi phục rig đích trước đó qua `A.setTarget(targetBefore)`.

### (b1) Header comment nhóm test, dòng 531 — thêm 1 dòng mô tả nhóm AJ

Khối comment bắt đầu ở dòng ~527 (`/* ===================== NHÓM MỚI v7 …`).
Dòng cũ 531:

```
     AI · Skeleton Auto Gen AI
```

Thêm ngay sau dòng 531:

```
     AJ · Import file chưa rig / không animation (GLB)
```

### (b2) Hàm `runAJ`, chèn sau `runAI` (dòng 936–940), trước `runAll` (dòng 941)

Code cũ (dòng 936–941):

```js
  async function runAI(rows) {
    const s = SKELAI.selfCheck();
    for (const c of s.checks) rows.push(row('AI', 'Skeleton Auto Gen AI · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AI', 'Skeleton Auto Gen AI · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'SKELAI.selfCheck()'));
  }
  async function runAll(progress = () => {}) {
```

Chèn giữa hai hàm (sau dòng 940, trước dòng 941):

```js
  async function runAJ(rows) {
    // IMPORT2.runTests tự đẩy hàng nhóm 'AJ' bằng row() (mẫu runZ/runAE:
    // đội tính năng tự đẩy giá trị trả về của row(), wrapper không tự đẩy).
    await IMPORT2.runTests(rows, row);
  }
```

### (b3) Gọi `runAJ` trong `runAll`, chèn sau lệnh gọi `runAI` (dòng 1053)

Code cũ (dòng 1053–1054):

```js
    try { await runAI(rows); } catch (e) { rows.push(row('AI', 'Bộ kiểm thử Skeleton Auto Gen AI lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    rows.push(row('A', 'Tổng thời gian chạy kiểm thử', 'INFO', ((performance.now() - t0) / 1000).toFixed(2) + ' s'));
```

Chèn giữa hai dòng trên (sau dòng 1053, trước dòng 1054):

```js
    try { await runAJ(rows); } catch (e) { rows.push(row('AJ', 'Bộ kiểm thử File chưa rig lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

Sau khi nối, bộ test tăng 6 hàng nhóm AJ (5 hàng kiểm + 1 hàng TỔNG).
Baseline v7 là 768 hàng — đội A không sửa test cũ nên số này chỉ tăng
thành 774, không được tụt.

---

## (c) Hook khác — tab "Nhập file" (`src/37_ui_import.js`)

### (c1) BẮT BUỘC: `run()` trong 37 phải rẽ nhánh khi `importFile` trả về `unrigged`

Code cũ (dòng 71–74):

```js
      const r = await IM.importFile(file, { signal: ctrl.signal,
        onProgress: p => setProg(p.pct, p.label + '… ' + p.pct + '%', p.eta) });
      setProg(100, 'Đã nhập xong ' + file.name, null); A.status('Đã nhập ' + file.name);
      renderResult(r);
```

Chèn nhánh ngay sau dòng 72, trước dòng 73:

```js
      const r = await IM.importFile(file, { signal: ctrl.signal,
        onProgress: p => setProg(p.pct, p.label + '… ' + p.pct + '%', p.eta) });
      if (r.unrigged) {
        // Đội A (v8): file chưa rig — summary của IMPORT2 không khớp dạng
        // renderResult (clips là tên, không có rolesFound/rigType) nên không
        // gọi renderResult; chuyển sang tab "File chưa rig" để xem + rig.
        setProg(100, 'File chưa rig — mở tab "File chưa rig" để rig bằng AI', null);
        A.status('File chưa rig — cần rig bằng AI');
        $('imOut').innerHTML = '<div class="note">File này chưa có xương — đã hiện mesh lên viewport và chuyển sang tab <b>“📦 File chưa rig”</b> để xem tóm tắt và rig bằng Auto Gen Skeleton AI.</div>';
        const tab2 = document.querySelector('button[data-t="import2"]');
        if (tab2) tab2.click();
        if (A.IMPORT2UI) A.IMPORT2UI.showUnriggedResult(r);
        return;
      }
      setProg(100, 'Đã nhập xong ' + file.name, null); A.status('Đã nhập ' + file.name);
      renderResult(r);
```

`A.IMPORT2UI.showUnriggedResult(r)` đã có sẵn trong 59 (cuối file): nhận
kết quả `handleUnrigged`, đặt `current = { sc, summary }`, vẽ lại tóm tắt +
bảng mesh bằng `renderSummary`, bật nút Rig. Không cần sửa 59 thêm.
Nếu `A.IMPORT2UI` chưa có (build cũ thiếu 59) thì chỉ chuyển tab, pane
"File chưa rig" vẫn hiện trạng thái từ `showUnrigged` đã chạy trong
`handleUnrigged` — nhưng nút Rig sẽ chưa bật cho tới khi người dùng nhập
lại file ở tab đó.

### (c2) KHÔNG cần sửa thêm

- `src/12_ui.js` (`fModel` mở file trực tiếp, dòng ~44–46): vẫn `GLTF.parse`
  rồi `setTarget` thẳng — file chưa rig mở từ tab Nguồn sẽ vẫn ném lỗi
  `SK.height` (đã biết, xem phần "Vì sao cần nối" mục 2–3). Đội A không sửa
  vì ngoài phạm vi; đường nhập chính cho file chưa rig là tab "File chưa rig"
  và tab "Nhập file" sau khi nối (a)+(c1).
- `src/57_ui_skelai.js`: không cần đổi — `SKELAI.preview/commit` đã dùng
  được trên scene chưa rig qua `IMPORT2.rigWithAI`; nút "Chốt xương AI" của
  tab Skeleton AI vẫn hoạt động độc lập trên mesh đang nạp.
- Không có hook nào khác bắt buộc.

---

## (d) Sửa gốc nên làm ở vòng sau (đội A đã workaround, KHÔNG tự sửa)

Các lỗi dưới đây nằm ngoài 2 file của đội A; ghi lại để vòng sau sửa đúng chỗ:

1. `src/02_skel.js` — `skinPositions` (dòng ~183): khi `sc.joints` rỗng mà
   mesh có weight > 0 thì `S[m.jnt[…]]` là `undefined` → `M.m4pt` ném lỗi.
   Sửa đúng: bỏ qua đỉnh có `S[k] == null` (coi như ma trận đơn vị), hoặc
   trả vị trí thô khi `!sc.joints.length`. Sau khi sửa, `SK.height` trên
   scene chưa rig trả đúng chiều cao bbox thay vì 0, và
   `IMPORT2.neutralizeSkinWeights` có thể bỏ (giữ lại cũng vô hại).
2. `src/12_ui.js` — `setTarget` (dòng 33): bọc `SK.height(sc)` bằng
   `try/catch` (cao = `null` khi lỗi) để một scene lạ không làm chết nửa sau
   của `setTarget`.
3. `src/08_render.js` — `draw`, mục vẽ khung xương: `SK.height(it.sc)` nên
   có `try/catch` hoặc dùng `it.hgt` đã cache an toàn, để lỗi đo chiều cao
   không giết vòng lặp `requestAnimationFrame`.
4. `src/22_parts.js` — `classify` (gọi từ `P.apply`, dòng 52): trên target
   0 xương vẫn ném `Cannot read properties of undefined (reading 'children')`,
   hiện chỉ được nuốt bởi `try/catch` trong hook `S.onTarget` của
   23_ui_parts.js (dòng 47) rồi ghi `Bộ phận lỗi: …` vào `#log`. Nên guard
   `sc.joints.length === 0` → trả phân loại rỗng.
5. `src/12_ui.js` — `setTarget` (dòng 39): `if (S.take) solveNow()` tự giải
   lại take đang có trên target 0 xương → `SOLVE.solve` ném `Rig đích thiếu
   xương: …` (đã được `solveNow` bắt và ghi `Giải lỗi:` vào log). Nên bỏ qua
   `solveNow` khi target chưa có xương.
6. Sau khi build: copy `bvh.html` → `index.html` như v7 đã làm (hiện
   `index.html` trong `v8-import` vẫn là bản v7 cũ, md5 `9217ba7c…`).

## Kiểm tra sau khi tích hợp

1. `node --check src/58_import2.js && node --check src/59_ui_import2.js`
2. `python3 build.py` → `bvh.html` chứa `IMPORT2` và `IMPORT2UI`.
3. Mở tab "Nhập file", nhập GLB chưa rig → tự chuyển sang tab
   "File chưa rig", mesh hiện trên viewport, không pageerror.
4. Bấm "Chạy bộ test" ở tab Kiểm thử → nhóm AJ có 6 hàng, 5 PASS + TỔNG;
   tổng toàn bộ test là 774 hàng (768 v7 + 6 AJ), không tụt hàng cũ.
