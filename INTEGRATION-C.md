# INTEGRATION-C.md — Nối đội C (v8) vào trang chính

Đội C đã làm xong, **chưa nối**: `src/63_fbx2.js` (global `FBX2`), `src/64_ui_fbx2.js`
(tab "FBX nâng cao"), fixture `samples/fbx_ascii_cube.fbx` +
`samples/fbx_ascii_rig.fbx`. Tài liệu này ghi **chính xác từng chỗ cần sửa** để
nối — mọi tên hàm, tên biến, số dòng đều đã kiểm tra trong code thật
(head v7 `154d1f29`, cây `~/workspace/Bvh/v8-import/`).
**Không bịa tên hàm nào**: mọi hàm `FBX2.*` dưới đây đều tồn tại trong
`src/63_fbx2.js` và đã chạy PASS trong test nhóm AL (xem báo cáo đội C).

## API thật của FBX2 (để đối chiếu — không dùng tên khác)

| Hàm | Chữ ký | Trả về |
|---|---|---|
| `FBX2.parseAsciiTree(buf)` (= `FBX2.parseAscii`, = `FBX2.parseAsciiText(text)` khi nhận chuỗi) | `buf`: `ArrayBuffer` / `Uint8Array` / chuỗi | `{version, top}` — đúng cấu trúc `FBX.parseTree` trả về: node `{name, props, kids}`; id kiểu `Number`; `Vertices`/`Normals`/`UV`/`Weights`/`Transform`/`KeyTime`/`KeyValueFloat` là `Float64Array`; `PolygonVertexIndex`/`Indexes`/`UVIndex`/`NormalsIndex` là `Int32Array` |
| `FBX2.isAscii(buf)` / `FBX2.detectFormat(buf)` | như trên | `isAscii` → boolean; `detectFormat` → `'binary'` \| `'ascii'` \| `'unknown'` (`'binary'` khi bắt đầu bằng `"Kaydara FBX Binary"`, `'ascii'` khi chứa `"FBXHeaderExtension"`) |
| `FBX2.describeTree(tree)` | cây `{version, top}` | `{kind, kindVi, mesh, joints, verts, tris, skinned, clips, models, geometries}` |
| `FBX2.classify(sc)` | scene đã parse (`FBX.parse` / `GLTF.parse`) | `{kind, kindVi, mesh, joints, verts, tris, skinned, skinnedMeshes, clips}` |
| `FBX2.kindOf(o)` | `{mesh, joints, skinned, clips}` | 1 trong 6 kind (xem dưới) |
| `FBX2.KIND_VI` | — | nhãn tiếng Việt của 6 kind |
| `FBX2.hashBuffer(buf)` | `ArrayBuffer` / `Uint8Array` | chuỗi hex 8 ký tự (FNV-1a 32-bit) |
| `FBX2.checkSize(size, maxBytes?)` | byte | `{ok: true, maxBytes}` hoặc ném lỗi tiếng Việt vượt giới hạn |
| `FBX2.MAX_BYTES` / `FBX2.MAX_MB` | — | `52428800` / `50` — bằng `IMPORT.MAX_BYTES` / `IMPORT.MAX_MB` (`src/36_import.js` dòng 11–12) |
| `FBX2.addHistory(e)` / `listHistory()` / `removeHistory(i)` / `clearHistory()` / `findDuplicate(name, size, hash)` | — | lịch sử **chỉ trong bộ nhớ** (tên, dung lượng, hash, thời gian, loại tổ hợp, kết quả); không lưu file binary, không đụng `localStorage` |
| `FBX2.runTests(rows, row)` | như các đội khác | đẩy 16 hàng nhóm `AL` (15 kiểm + 1 TỔNG); tự lưu/khôi phục lịch sử nên không làm bẩn lịch sử thật |

6 kind (`FBX2.kindOf`, thứ tự ưu tiên): `empty` (0 mesh, 0 xương, 0 clip) →
`full` (mesh + xương + da) → `anim-no-skin` (có clip, không da) →
`bones-no-skin` (xương + mesh, không da, không clip) → `rig-only` (xương,
không mesh) → `mesh-only` (mesh, không xương).

**Giới hạn đã biết** (ghi trong code 63 + báo cáo đội C): mesh skin thật vào
đúng **1 xương duy nhất** sẽ bị `classify()` xếp là "không da", vì
`FBX.parse`/`GLTF.parse` đều điền weight dự phòng `[1,0,0,0]` vào 1 xương cho
mesh không skin nên 2 trường hợp này không phân biệt được ở tầng scene
(`describeTree` trên cây ASCII thì phân biệt đúng nhờ có `Deformer`/`Skin`).

---

## (a) Sửa `src/05_fbx.js` — `parse()` đọc được FBX ASCII

**Vị trí**: hàm `parse(buf)` ở **dòng 52–53**. Code cũ (dòng 53):

```js
    const { version, top } = await parseTree(buf); const T = Object.fromEntries(top.map(n => [n.name, n]));
```

Code mới — chỉ thay nửa đầu dòng 53, giữ nguyên phần còn lại:

```js
    const { version, top } = FBX2.isAscii(buf) ? FBX2.parseAsciiTree(buf) : await parseTree(buf); const T = Object.fromEntries(top.map(n => [n.name, n]));
```

Vì sao đúng:

- `FBX2` là global `const` trong `src/63_fbx2.js`, nạp **sau** `05_fbx.js`
  (build nối file theo thứ tự số). `parse()` chỉ chạy khi người dùng nhập file,
  lúc đó mọi script đã nạp xong nên tham chiếu `FBX2` có hiệu lực. Không cần
  `await` trước `FBX2.parseAsciiTree` vì nó đồng bộ (trả thẳng `{version, top}`).
- `FBX2.parseAsciiTree` trả đúng hình dạng `parseTree` trả về nên toàn bộ code
  dựng scene phía dưới dòng 53 (đọc `GlobalSettings`, `Objects`, `Connections`,
  `Geometry`, `Deformer`/`Cluster`, `AnimationStack`…) chạy nguyên vẹn, không
  sửa thêm dòng nào.
- Nhánh báo lỗi ở **dòng 20** trong `parseTree` (`'FBX dạng văn bản (ASCII) chưa
  hỗ trợ…'`) sau khi nối sẽ không bao giờ tới với file ASCII nữa (đã rẽ sang
  `FBX2` trước) — cứ để nguyên làm lưới an toàn, không cần xoá.

**Đã kiểm chứng**: harness đội C áp đúng snippet trên (verbatim) lên bản copy
của `05_fbx.js` trong bộ nhớ rồi chạy `FBX.parse` thật trên 2 fixture ASCII:
hộp → 1 mesh, 24 đỉnh tách, 12 tam giác, 0 xương; rig → 1 mesh, 2 xương
(`Hips`, `Spine`), 1 clip `"Take 001"` 31 frame, Spine xoay đúng 0°→30,00°.
Nghĩa là cây parser trả về cắm được vào `parse()` không cần sửa gì thêm.

---

## (b) Sửa `src/36_import.js` — phân loại + lịch sử + cảnh báo trùng file

**Vị trí**: hàm `parseBuffer(buf, name, opts = {})` ở **dòng 102–130**.

### b1. Sau khi parse xong: phân loại, hash, cảnh báo trùng, ghi lịch sử

Code cũ (dòng 127–129):

```js
    const sum = summarize(sc, { name, size: buf.byteLength });
    report(3, 1); await yieldUI(); checkAbort(sig);
    return { sc, summary: sum, warns };
```

Code mới — chèn khối phân loại/lịch sử giữa dòng 127 và dòng 128, và thêm
`combo, duplicate` vào `return`:

```js
    const sum = summarize(sc, { name, size: buf.byteLength });
    const combo = FBX2.classify(sc);
    const hash = FBX2.hashBuffer(buf);
    const duplicate = FBX2.findDuplicate(name, buf.byteLength, hash);
    if (duplicate) warns.push(`File này đã nhập lúc ${duplicate.timeVi} (${duplicate.kindVi}) — nhập lại?`);
    if (!opts.skipHistory) FBX2.addHistory({ name, size: buf.byteLength, hash, kind: combo.kind, mesh: combo.mesh, joints: combo.joints, verts: combo.verts, tris: combo.tris, skinned: combo.skinned, clips: combo.clips, result: 'ok' });
    report(3, 1); await yieldUI(); checkAbort(sig);
    return { sc, summary: sum, warns, combo, duplicate };
```

Lưu ý:

- **Cảnh báo, không chặn**: file trùng vẫn nhập bình thường; cảnh báo chỉ nằm
  trong `warns` (tab "Nhập file" `37_ui_import.js` đã hiển thị `warns` ở hàng
  "Cảnh báo" nên không cần sửa 37).
- **Không sửa dòng 105** (kiểm tra dung lượng bằng `IMPORT.MAX_BYTES`): đó đã
  là cùng giới hạn 50 MB với `FBX2.MAX_BYTES`; `FBX2.checkSize` chỉ dùng cho
  tab FBX nâng cao (64) kiểm tra trước khi đọc.
- **Không sửa dòng 111** (`sc = /\.fbx$/i.test(name) ? await FBX.parse(buf) :
  GLTF.parse(buf);`): sau bước (a), `FBX.parse` tự đọc được ASCII nên nhánh
  này không cần đổi.
- **File mesh-only vẫn lỗi như cũ**: `parseBuffer` ném lỗi ở dòng 122
  (`if (!sc.joints.length) throw …`) **trước** khối chèn trên, nên file chỉ có
  mesh nhập qua tab "Nhập file" vẫn bị từ chối làm rig đích và **không** ghi
  lịch sử ở đây (đúng hợp đồng của `IMPORT`: rig đích cần xương). File
  mesh-only vẫn được ghi lịch sử khi nhập qua tab "FBX nâng cao" (64) vì tab
  đó tự parse bằng `FBX.parse`/`FBX2.parseAscii` chứ không qua `parseBuffer`.
- `classify(sc)` dùng cho cả GLB lẫn FBX (scene nào cũng có `meshes`/`joints`/
  `anims`), nên không cần rẽ nhánh theo đuôi file.

### b2. Trả `combo` ra ngoài qua `importFile`

**Dòng 143** — code cũ:

```js
    const { sc, summary, warns } = await parseBuffer(buf, file.name, { signal: sig, onProgress: opts.onProgress });
```

Code mới:

```js
    const { sc, summary, warns, combo } = await parseBuffer(buf, file.name, { signal: sig, onProgress: opts.onProgress });
```

**Dòng 168** — code cũ:

```js
    const out = { ...summary, warns, rigtest, rigtestNote, tree: treeRows(sc) };
```

Code mới:

```js
    const out = { ...summary, warns, rigtest, rigtestNote, tree: treeRows(sc), combo };
```

(`importFile` không cần sửa gì thêm; lịch sử đã ghi 1 lần trong `parseBuffer`,
không ghi lần 2 ở đây.)

### b3. `selfCheck` không được làm bẩn lịch sử — truyền `skipHistory: true`

Hàm `selfCheck(opts = {})` ở **dòng 176**. Dòng 182 — code cũ:

```js
        const { sc, summary, warns } = await parseBuffer(u.buffer, 'hoathuong2.glb');
```

Code mới:

```js
        const { sc, summary, warns } = await parseBuffer(u.buffer, 'hoathuong2.glb', { skipHistory: true });
```

(Lệnh gọi ở dòng 188 với file hỏng cố ý thì ném lỗi trước khi tới khối ghi
lịch sử nên không cần sửa; 2 lệnh gọi ở dòng 191/195 với `opts.fbxBuf`/
`opts.glbBuf` cũng nên thêm `{ skipHistory: true }` nếu đội tích hợp muốn
chạy chúng trong kiểm thử mà không ghi lịch sử.)

### b4. (Khuyến nghị, 1 token) Giữ nguyên thông báo lỗi chi tiết của FBX2

Regex `known` ở **dòng 115** — code cũ:

```js
      const known = /^(Không phải GLB|GLB thiếu|Không phải FBX|FBX dạng|FBX:)/.test(e.message || '');
```

Lỗi cú pháp của FBX2 bắt đầu bằng `"FBX ASCII lỗi cú pháp tại dòng …"` nên
không khớp `known` → sẽ bị gắn thêm hậu tố chung `" — file có thể bị hỏng hoặc
cắt dở…"`. Hậu tố này không sai, nhưng để giữ nguyên thông báo có vị trí dòng
của FBX2, đổi thành:

```js
      const known = /^(Không phải GLB|GLB thiếu|Không phải FBX|FBX dạng|FBX ASCII|FBX:)/.test(e.message || '');
```

---

## (c) Nối `FBX2.runTests` vào `src/11_tests.js` (nhóm AL)

### c1. Thêm 1 dòng mô tả nhóm AL vào header comment

**Dòng 21** hiện là:

```
   T. Mocap video   U. Viewport   V. Rig trên viewport   W. Import GLB/FBX
```

Chèn thêm 1 dòng ngay sau dòng 21 (trước dòng 22 `Y. Mobile panels …`):

```
   AL. FBX nâng cao (Đội C, v8): parser FBX ASCII, phân loại tổ hợp, lịch sử import
```

### c2. Gọi test trong `runAll`

**Dòng 1043** hiện là:

```js
    try { await runW(rows); } catch (e) { rows.push(row('W', 'Bộ kiểm thử Import GLB/FBX lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

Chèn thêm ngay sau dòng 1043 (theo đúng mẫu các đội khác — `PARTS`/`ARMS`/
`runW` đều gọi kiểu này):

```js
    try { await FBX2.runTests(rows, row); } catch (e) { rows.push(row('AL', 'Bộ kiểm thử FBX nâng cao lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

Lưu ý: `FBX2.runTests(rows, row)` nhận đúng 2 tham số như `PARTS.runTests`/
`ARMS.runTests` (`rows` là mảng hàng, `row` là hàm tạo hàng `(group, name,
status, value, detail)`); hàm là `async` nên `await` được. Test tự lưu và
khôi phục lịch sử import nên chạy `runAll` không làm bẩn lịch sử thật.
Baseline v7 là 768 hàng (729 PASS / 9 WARN / 0 FAIL / 30 INFO); nhóm AL thêm
16 hàng mới, không sửa hàng cũ nào.

---

## Những thứ KHÔNG cần sửa

- **`build.py`**: glob `src/[0-9][0-9]_*.js` đã tự nhặt `63_fbx2.js` và
  `64_ui_fbx2.js` (đã kiểm: chạy `python3 build.py` ra `bvh.html` 4701 KB,
  chứa chuỗi `"FBX2"`).
- **`src/37_ui_import.js`** (tab "Nhập file"): không cần sửa — cảnh báo trùng
  đi qua `warns` sẵn có; `combo` chỉ thêm vào `out` của `importFile` (b2) để
  đội khác dùng sau nếu muốn.
- **`src/64_ui_fbx2.js`** sau khi nối (a): tab này hiện đọc ASCII bằng
  `FBX2.parseAscii` + `describeTree` và đọc nhị phân bằng `FBX.parse` trực
  tiếp. Sau khi (a) xong, nhánh ASCII có thể gọn lại thành `FBX.parse(buf)` +
  `FBX2.classify(sc)` như nhánh nhị phân (dọn dẹp tùy chọn, không bắt buộc —
  nhánh hiện tại vẫn đúng).
- **`index.html`**: `build.py` chỉ ghi `bvh.html`, không ghi `index.html`
  (hành vi có từ v7: ở cây v7, `index.html` = bản copy của `bvh.html`). Sau
  khi các đội v8 nối xong, cần copy `bvh.html` → `index.html` ở bước đẩy
  (vòng này chưa copy, và `index.html` hiện tại trong cây v8 vẫn là bản v7).
