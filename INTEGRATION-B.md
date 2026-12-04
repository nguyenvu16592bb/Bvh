# INTEGRATION-B.md — Đội B (v8): nối Import Draco vào trang

Tài liệu này ghi CHÍNH XÁC những gì người tích hợp phải sửa để bật tính năng
Draco. Đội B chỉ tạo mới `src/60_draco_decoder.js`, `src/61_draco.js`,
`src/62_ui_draco.js` + file này — KHÔNG sửa file nào khác. Mọi tên hàm dưới đây
đều tồn tại thật (đã kiểm bằng `grep` + chạy harness Node).

## 0. Tóm tắt

- `60_draco_decoder.js`: decoder JS-only chính thức three r128, copy nguyên văn.
- `61_draco.js`: global `DRACO` — phát hiện Draco/Meshopt, `DRACO.parseAsync`,
  `DRACO.isDraco`, `DRACO.inspect`, `DRACO.ensureDecoder`, `DRACO.getModule`,
  `DRACO.status`, `DRACO.runTests` (nhóm AK, 7 hàng), `DRACO.packGLB`,
  `DRACO.readGLB`. Đăng ký `window.BVHAPP.DRACO = api` ở cuối file.
- `62_ui_draco.js`: tab + pane “Draco” tự tạo bằng JS (theo mẫu 37_ui_import.js).
  Gọi `DRACO.parseAsync` rồi `IMPORT.importFile` trên buffer đã giải nén.
- `build.py` KHÔNG cần sửa: glob `src/[0-9][0-9]_*.js` tự nối 60–62 theo thứ
  tự số (60 decoder → 61 logic → 62 UI), sau 57, trước 63.
- Sau khi build: `bvh.html` mới 4.910.841 B (v7: 3.975.270 B; +935.571 B gồm
  đội B 805.819 B + các đội v8 khác 129.743 B + 9 newline nối). `index.html`
  vẫn là bản v7 — lúc đẩy phải copy `bvh.html` → `index.html` như v7 đã làm
  (commit `154d1f29`).

## 1. Sửa `src/36_import.js` — `parseBuffer` kiểm tra Draco trước khi parse

Vị trí: hàm `parseBuffer(buf, name, opts = {})`, dòng 102–129 (bản v7/v8 hiện
tại). Chỉ sửa BÊN TRONG hàm này, không đổi chữ ký, không đổi `STAGES`.

### 1a. Code cũ (dòng 108–117)

```js
    report(1, 0); await yieldUI();
    let sc;
    try {
      sc = /\.fbx$/i.test(name) ? await FBX.parse(buf) : GLTF.parse(buf);
    } catch (e) {
      // lỗi parser đã là tiếng Việt (vd. FBX ASCII, thiếu chữ ký glTF) — giữ nguyên, thêm tên file;
      // lỗi thô của JS (vd. typed array khi file bị cắt dở) thì thêm gợi ý tiếng Việt
      const known = /^(Không phải GLB|GLB thiếu|Không phải FBX|FBX dạng|FBX:)/.test(e.message || '');
      throw new Error(`Không đọc được "${name}": ${e.message}${known ? '' : ' — file có thể bị hỏng hoặc cắt dở, hãy xuất lại file rồi nhập lại.'}`);
    }
```

### 1b. Code mới (thay đúng đoạn trên)

```js
    report(1, 0); await yieldUI();
    let sc, dracoNote = '';
    try {
      let parseBuf = buf;
      // File .glb nén Draco: giải mã trước rồi mới đưa vào GLTF.parse hiện có.
      // DRACO chỉ có sau khi 61_draco.js đã nạp (luôn có trong bản build đầy đủ);
      // typeof kiểm tra để parseBuffer vẫn chạy được nếu thiếu file 61.
      if (/\.glb$/i.test(name) && typeof DRACO !== 'undefined' && DRACO.isDraco(buf)) {
        const d = await DRACO.parseAsync(buf, { signal: sig,
          onProgress: p => { if (typeof opts.onProgress === 'function') opts.onProgress({ stage: 'parse', label: 'Giải mã Draco: ' + p.label, pct: Math.round(12 + p.pct * 0.55), elapsed: p.elapsed, eta: p.eta }); } });
        parseBuf = d.buffer;
        if (d.decoded) dracoNote = 'File nén Draco — đã giải mã ' + d.primitives + ' primitive (' + fmtInt(d.verts) + ' đỉnh / ' + fmtInt(d.tris) + ' tam giác) trong ' + d.decodeMs + ' ms.';
      }
      sc = /\.fbx$/i.test(name) ? await FBX.parse(buf) : GLTF.parse(parseBuf);
    } catch (e) {
      if (e.code === 'ABORTED') throw e;   // Hủy giữa giải mã: ném nguyên, không bọc thành lỗi đọc file
      // lỗi parser đã là tiếng Việt (vd. FBX ASCII, thiếu chữ ký glTF) — giữ nguyên, thêm tên file;
      // lỗi thô của JS (vd. typed array khi file bị cắt dở) thì thêm gợi ý tiếng Việt
      const known = /^(Không phải GLB|GLB thiếu|Không phải FBX|FBX dạng|FBX:|Không giải mã được Draco|File này nén bằng Meshopt)/.test(e.message || '');
      throw new Error(`Không đọc được "${name}": ${e.message}${known ? '' : ' — file có thể bị hỏng hoặc cắt dở, hãy xuất lại file rồi nhập lại.'}`);
    }
```

### 1c. Thêm 1 dòng sau `const warns = [];` (dòng 120)

Code cũ (dòng 120):

```js
    const warns = [];
```

Code mới:

```js
    const warns = [];
    if (dracoNote) warns.push(dracoNote);
```

### 1d. Những điểm phải giữ đúng

- `DRACO.isDraco(buf)` / `DRACO.parseAsync(buf, {signal, onProgress})` là API
  thật của 61_draco.js — xem mục 2. `parseAsync` trả về
  `{buffer, decoded, draco, meshopt, primitives, verts, tris, initMs,
  decodeMs, totalMs, note}`; `buffer` là ArrayBuffer GLB đã giải nén.
- Lỗi Meshopt / Draco hỏng do `parseAsync` ném đã là tiếng Việt đầy đủ nên
  regex `known` ở 1b phải gồm 2 mẫu mới (`Không giải mã được Draco`,
  `File này nén bằng Meshopt`) để không gắn thêm đuôi “file có thể bị hỏng…”.
- `if (e.code === 'ABORTED') throw e;` là BẮT BUỘC: không có nó, Hủy giữa
  giải mã sẽ bị bọc thành lỗi “Không đọc được …” và UI báo sai.
- Ánh xạ tiến trình `12 + p.pct * 0.55`: giai đoạn `parse` của IMPORT chiếm
  12%–67% thanh tiến trình (`STAGES` dòng 88–92: read 0,12 + parse 0,55).
- `fmtInt` đã có sẵn trong 36_import.js (dòng ~16), dùng được ngay.
- `DRACO` là `const` khai báo ở 61_draco.js (nạp SAU 36 trong build nối) nhưng
  `parseBuffer` chỉ chạy khi user nhập file (sau khi toàn bộ script đã nạp)
  nên không vướng TDZ; `typeof DRACO !== 'undefined'` là lớp phòng thủ thêm.
- File `.fbx` không đi qua nhánh Draco. File `.glb` không nén Draco thì
  `isDraco` trả `false`, `parseBuf` giữ nguyên `buf` — hành vi cũ không đổi.
- `IMPORT.selfCheck()` (dòng ~200) không cần sửa: nó gọi `parseBuffer` nên
  sau tích hợp sẽ tự đi qua nhánh Draco.

## 2. Nối `DRACO.runTests` vào `src/11_tests.js` (nhóm AK)

### 2a. Thêm 1 dòng mô tả nhóm vào header comment (sau dòng 25)

Dòng 25 hiện tại:

```
   AI. Skeleton Auto Gen AI
```

Thêm ngay sau dòng 25:

```
   AK. Import Draco (Đội B, v8): giải mã KHR_draco_mesh_compression, phát hiện Meshopt
```

### 2b. Thêm hàm `runAK` sau `runAI` (dòng 936–940)

`runAI` hiện tại (dòng 936–940):

```js
  async function runAI(rows) {
    const s = SKELAI.selfCheck();
    for (const c of s.checks) rows.push(row('AI', 'Skeleton Auto Gen AI · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AI', 'Skeleton Auto Gen AI · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'SKELAI.selfCheck()'));
  }
```

Thêm ngay sau hàm `runAI`, trước `async function runAll` (dòng 941):

```js
  async function runAK(rows) {
    try { await DRACO.runTests(rows, row); } catch (e) { rows.push(row('AK', 'Bộ kiểm thử Draco lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
  }
```

(`DRACO.runTests(rows, row)` là hàm thật trong 61_draco.js — nó tự
`rows.push(row('AK', ...))` 7 hàng; xem mục 3. `DRACO` là global của file 61,
chỉ dùng lúc chạy test nên không vướng TDZ như mục 1d.)

### 2c. Thêm 1 dòng dispatch trong `runAll`, ngay sau dòng 1053

Dòng 1053 hiện tại:

```js
    try { await runAI(rows); } catch (e) { rows.push(row('AI', 'Bộ kiểm thử Skeleton Auto Gen AI lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

Thêm ngay sau dòng 1053:

```js
    try { await runAK(rows); } catch (e) { rows.push(row('AK', 'Bộ kiểm thử Draco lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

### 2d. Tác động số lượng test

- Baseline v7: 768 hàng (729 PASS / 9 WARN / 0 FAIL / 30 INFO).
- Sau tích hợp: 768 + 7 = **775 hàng** (nhóm AK thêm 7 PASS khi chạy tốt).
- Nhóm AK KHÔNG nằm trong tập `OLD` của `runW` (dòng ~806:
  `['A','B','C','D','E','F','G','H','I','J','K','L','M','N','O','P','X','AC']`)
  nên không ảnh hưởng hàng kiểm “bộ test đầy đủ (nhóm cũ) vẫn đủ 270 PASS”.
- Tuỳ chọn (không bắt buộc): thêm `<option value="AK">AK · Import Draco</option>`
  vào `<select id="tFilter">` trong `src/00_shell.html` (sau option AI) để lọc
  được nhóm AK; không thêm thì mặc định “Tất cả” vẫn hiện đủ 7 hàng.

## 3. API `DRACO` (61_draco.js) — tham chiếu nhanh cho người tích hợp

| Hàm | Chữ ký | Trả về / ném lỗi |
|---|---|---|
| `parseAsync` | `parseAsync(buf, {onProgress, signal, initTimeoutMs})` | `Promise<{buffer, decoded, draco, meshopt, primitives, verts, tris, initMs, decodeMs, totalMs, note}>`; lỗi tiếng Việt; `e.code === 'ABORTED'` khi hủy |
| `isDraco` | `isDraco(buf)` | `boolean` (không ném lỗi với file không phải GLB) |
| `isMeshopt` | `isMeshopt(buf)` | `boolean` |
| `inspect` | `inspect(buf)` | `{ok, draco, meshopt, dracoPrimitives, meshoptPaths, json, error}` |
| `ensureDecoder` | `ensureDecoder({timeoutMs})` | `Promise<true>` — xem cảnh báo thenable bên dưới |
| `getModule` | `getModule()` | Module Draco đã khởi tạo, hoặc `null` |
| `status` | `status()` | `{loaded, loading, decoder: 'JS-only (draco_decoder.js, three r128)', wasm: false, note}` |
| `runTests` | `runTests(rows, row)` | `Promise` — đẩy 7 hàng nhóm AK |
| `packGLB` / `readGLB` | `packGLB(json, binU8)` / `readGLB(buf)` | `Uint8Array` GLB / `{json, bin, byteLength}` |
| `meshoptMessage` | `meshoptMessage()` | Chuỗi lỗi tiếng Việt “chưa hỗ trợ Meshopt” |

**Cảnh báo thenable (bắt buộc đọc):** đối tượng Module của Draco có
`typeof mod.then === 'function'` (Emscripten; chính `DRACOLoader.js` của three
cũng ghi chú “Module is Promise-like. Wrap before resolving to avoid loop”).
Vì vậy `ensureDecoder` resolve `true` và Module giữ trong biến nội bộ `_mod`
(đọc qua `getModule()`). KHÔNG BAO GIỜ `resolve(mod)` / `return mod` từ một
promise — làm vậy gây vòng lặp assimilation vô hạn, microtask chiếm hết event
loop, trang treo cứng không báo lỗi (đã gặp thật khi kiểm thử, đã sửa trong
61_draco.js).

## 4. Những gì KHÔNG làm / giới hạn còn lại

- KHÔNG sửa `src/03_gltf.js`: Draco được giải mã rồi dựng lại GLB thường trước
  khi vào `GLTF.parse` — parser cũ không đổi.
- KHÔNG nhúng `.wasm`: chỉ dùng decoder JS-only (60). Muốn nhanh hơn, user
  upload `draco_decoder.wasm` qua web UI là việc riêng (như studio 3D-Model),
  trang hiện tại chưa có code chuyển sang wasm.
- Meshopt (`EXT_meshopt_decoder`): chỉ PHÁT HIỆN + báo “chưa hỗ trợ”, không có
  decoder meshopt trong trang, không tự thêm.
- Morph target nén Draco: `parseAsync` ném lỗi tiếng Việt “chưa hỗ trợ”.
- Hủy (`AbortSignal`) chỉ cắt được trước/giữa các primitive — giải mã 1
  primitive là khối đồng bộ, không cắt được giữa chừng (giống giới hạn của
  `IMPORT.parseBuffer` với khối parse GLB/FBX).
- Tab Draco (62) tự làm việc độc lập: nó gọi `DRACO.parseAsync` rồi
  `IMPORT.importFile` trên buffer đã giải nén — nên tab Draco chạy được cả
  TRƯỚC khi tích hợp mục 1; sau tích hợp, `parseBuffer` nhận buffer đã giải
  nén nên không giải mã 2 lần.
- `index.html` chưa đồng bộ với `bvh.html` mới — đồng bộ lúc đẩy (mục 0).

## 5. Kiểm chứng của đội B (đã chạy, xem báo cáo đội B)

- `node --check` cả 3 file: PASS.
- Harness Node `.shot-draco/harness.js` (chạy 01+02+03+60+61 nối chung, có
  `"use strict"` như build): nhóm AK **7/7 PASS** + vòng tròn
  `GLTF.parse` trên buffer đã giải nén **8/8 PASS** (cube tĩnh + cube có skin,
  đối chiếu bản plain, pass-through file thường, file hỏng, tiến trình,
  meshopt, inspect). Lệch đỉnh giải mã thật: **0,000 mm** (đỉnh cube nằm đúng
  góc bbox nên lượng tử hoá 14-bit cho ra đúng giá trị gốc).
- `python3 build.py`: `bvh.html` 4.910.841 B, 21.451 dòng; assert
  `'</script'` trong build PASS (decoder không chứa chuỗi đó, md5 khớp bản
  gốc 3D-Model `36602bd6…`).
