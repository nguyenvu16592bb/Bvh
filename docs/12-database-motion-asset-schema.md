# 12 · Database & Motion Asset Schema — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #12 (mới viết; nền đã có: project bundle 117/179, metadata 305, registry testlab).
- **Quy tắc:** trang là **static page, không server, không FastAPI** (audit §24). "Database" ở đây = file JSON + localStorage/IndexedDB trong trình duyệt + file asset trên đĩa. Không có database server nào.

## 1. Project bundle (nguồn chính)

| Schema | File / hàm | Nội dung |
|---|---|---|
| Project | `CORE.serializeProject / deserializeProject` (117), `createProjectManager` (117) | Project: characters, skeletons, rigs, weights, animations, versions. `SCHEMA_VERSION` trong CORE; `validateProject` kiểm trước khi nạp |
| Project save | `179/180_project_save.js` (videomocap, chưa nối loader) | Lưu project bundle JSON đầy đủ + autosave + recovery |
| Storage adapters | `CORE.createMemoryStorage / createLocalStorageAdapter / createIDBAdapter / createFileAdapter` (117) | Memory (phiên) / localStorage (UI state) / IndexedDB (project lớn) / File (tải lên/xuống) |

## 2. Motion metadata JSON (xuất kèm file — 305, LIVE)

`carong-motion-metadata` v1 — `EXPORTPRESET.buildMotionMetadata()`:

```json
{
  "format": "carong-motion-metadata", "version": 1, "via": "procedural",
  "preset": "blender", "presetLabel": "Blender", "target": "blender",
  "generated": "2026-12-06T04:00:00.000Z",
  "skeleton": { "joints": 41, "heightM": 1.778, "names": ["Hips", "Spine", "..."] },
  "clips": [{ "name": "walk", "fps": 24, "frames": 61, "durationSec": 2.5,
              "rootMotion": { "totalPathM": 1.2, "displacementM": [0, 0, 1.1] } }],
  "export": { "format": "fbx", "file": "export_walk.fbx", "bytes": 123456 },
  "fpsFix": { "status": "NOT CONNECTED", "via": "05_fbx.js (bản aistudio, chưa fix T17)" },
  "note": "Metadata đi kèm file xuất... Không chứa key, không chứa dữ liệu nhạy cảm."
}
```

File: `<tên-file-xuất>.motion-metadata.json`. Mục đích: app đích/pipeline kiểm lại mà không cần mở file nhị phân.

## 3. Các schema JSON khác (đã có trong repo)

| Schema | File | Nội dung |
|---|---|---|
| Animation JSON | `EXPORTX.exportAnimJSON` (109) | `carong-animation-json` v1: skeleton (tên/cha/nghỉ) + clips (fps/frame/xoay từng khớp) |
| Skeleton Data | `EXPORTX.exportSkeleton` (109) | `carong-skeleton-data` v1: tên/cha/vị trí nghỉ/quaternion/độ dài/role/side + heightM |
| Motion Data | `EXPORTX.exportMotionData` (109) | `carong-motion-data` v1: vị trí thế giới từng khớp theo frame (stepFrames) + CSV |
| Root Motion | `EXPORTX.extractRootMotion` (109) | `carong-root-motion` v1: dx/dy/dz từng frame + totalPathM + displacementM |
| QA Report | `EXPORTX.exportQAReport` (109) | `carong-qa-report` v1: clip + summary + results[{group,id,name,status,value,frames,cls}] |
| TestLab registry | `data/testlab-registry.json` (201/202) | 730 case / 53 suite suy ra 1:1 từ `diagnosis_rules.json` (RigClaude) — KHÔNG phải 6 suite của spec (xem audit testlab §5) |
| RigClaude rules | `diagnosis_rules.json` | 730 luật / 53 nhóm (đóng băng 718, md5 khớp MANIFEST 9/9) |

## 4. Schema chờ build (master / vòng khác — ghi rõ trạng thái)

| Schema | Module | Trạng thái |
|---|---|---|
| Combat metadata (Animation ID, duration, startup/active/recovery frames, root motion, hitbox, weapon trail, event, combo next state, cancel window, damage event timing) | `COMBATMETA` 291/292 | **PENDING** — grep `startup\|hitbox\|cancelWindow\|comboNext` = 0 hit. Lưu file JSON riêng kèm FBX/GLB; **không nhét event tùy chỉnh vào FBX** |
| Character Motion Profile (tên/loại/chiều cao/tỉ lệ/cấu trúc xương/movement style/tốc độ đi-chạy/chiều cao nhảy/tốc độ đòn/cân nặng/exaggeration/combat style/weapon type) | `MOTIONPROFILE` 289/290 | **PENDING** — 181 là Retarget Profile, KHÔNG phải Motion Profile. Learning chỉ ghi thêm profile riêng, cấm ghi đè clip đã duyệt / dữ liệu training gốc |
| Variation record (seed + model version + prompt + params + output hash → tái tạo) | `VARIATION` 293/294 | **PENDING** |
| Motion Matching index (feature-vector, similarity, clustering, duplicate) | `MATCHING` 295/296 | **PENDING** — index trên clip/procedural library đã có, không bịa clip |
| Batch queue record (pending/processing/completed/failed/cancelled/retry/pause/resume/priority/progress/ETA) | `BATCHFACTORY` 303/304 | **PENDING** |

## 5. LocalStorage keys (UI state — không chứa dữ liệu nhạy cảm)

| Key | Nội dung |
|---|---|
| `carong.aistudio.workspace.v1` | State UI AI Studio (activeTab, activeSection, openWindows, bottomPane, realtimePreview, savedAt) — 307 |
| `carong.aistudio.workspace.v1:custom` | Workspace tự lưu — 307 |
| (CORE autosave) | Project autosave qua CORE ProjectManager (117) — key riêng theo projectId |

**Cấm:** lưu API key / secret / token vào localStorage, code, log, metadata (xem doc 15).

## 6. Asset trên đĩa (thư mục này)

- `samples/`: `walk_mixamo.glb/.fbx`, `walk_tripo.glb/.fbx/.bvh`, `chibi_chua_rig_A_pose.glb/.fbx`, `quyentruong_chuan.fbx`, `chibi_draco.glb`, `fbx_ascii_cube.fbx`, `fbx_ascii_rig.fbx` — file thật dùng cho test/verify (harness test-team7-node.js đo trên `walk_mixamo.glb/.fbx`).
- `src/`: 160 file `.js` + `00_shell.css` + `00_shell.html` (+ 305–308 mới).
- Không đẩy file nhị phân (GLB/FBX) lên GitHub — text-only push; binary giao bằng link tải trực tiếp (quy tắc repo).

## 7. Tiêu chí chấp nhận

- [ ] Mọi JSON xuất ra parse được + đúng `format` + `version` (kiểm bằng `JSON.parse` + kiểm trường format như `verifyFile`).
- [ ] Metadata không chứa key/secret/PII.
- [ ] Project bundle nạp lại được (`deserializeProject` + `validateProject` PASS).
- [ ] Schema mới (combat/motion profile/variation) khi build phải có version + ví dụ thật, không bịa trường.
