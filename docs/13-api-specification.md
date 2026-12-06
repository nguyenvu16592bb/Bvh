# 13 · API Specification — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #13 (mới viết; API là các namespace `window.BVHAPP.<KEY>` trong trang, không phải HTTP API — trang là static page, không server).
- **Quy tắc:** chỉ liệt kê namespace/hàm **đã có trong code**. Namespace của vòng chưa giao ghi PENDING kèm số module.

## 1. Quy ước module (hợp đồng chung — bắt buộc mọi module 281+)

- Core logic thuần (không DOM) + UI riêng (IIFE, tạo tab/pane bằng JS, không sửa shell/CSS).
- Đăng ký `window.BVHAPP.<KEY>` (core) — UI module `key: null` trong loader (chỉ core có key).
- `selfCheck()` chạy được bằng Node (vm harness), trả `{ok, pass, fail, checks[]}`.
- Mọi output ghi rõ `via: 'procedural'` khi dùng fallback; model thật chỉ khi đã nối (doc 03).
- Tra cứu module khác bằng `typeof` + try/catch (classic script → global lexical scope; `globalThis[n]` không thấy `const` top-level) — mẫu `109_export.js` hàm `has()`.
- Module thiếu → pane ghi "chờ module", không crash (loader `NEW_MODULES` + `CARONG.missing`).

## 2. Event bus (CORE 117)

`CORE.createBus()` + `EVENT_NAMES` (đăng ký trước bằng `CORE.registerEvent()`). Event tiêu biểu: `project.autosaved`, `project.recovered`, `project.versionSaved`, `command.undone`, `command.redone`. Command pattern: `{label, do(), undo()}` qua `execute()` — mọi thao tác sửa rig/pose/keyframe phải đi qua `execute()` để undo được; `redo()` mặc định = `do()`.

## 3. Namespace lõi đã có (đối chiếu code — trích yếu)

| KEY | File | Hàm chính (input → output) |
|---|---|---|
| `M` | `01_math.js` | Toán vector/quaternion/matrix (`q2m3`, `qmul`, `m4pos`, `m4inv`…) |
| `SK` | `02_skel.js` | `height(sc)`, `roles(sc)`, `worldRest(sc)`, `worldAt(sc, anim, f)` |
| `GLTF` | `03_gltf.js` | `parse(buf) → scene`, `write(sc, {anims, keepOriginal}) → Uint8Array GLB` |
| `BVH` | `04_bvh.js` | `parse(text) → scene` |
| `FBX` | `05_fbx.js` | `parse(buf) → Promise<scene>` (hardcode fps 30 — T17), `write(sc, anims, opts) → Uint8Array FBX 7.4` |
| `MOCAPX` | `107_mocap.js` | `resampleClip`, `correctRootMotion`, `cloneAnim`, `detectSkeleton`, `animToJSON/animFromJSON`, `measureFootSlide`, retargetV2 |
| `BVHEXPORT` | `24_bvhexport.js` | `exportOne(sc, anim, opts)`, `exportAll`, `resampleAnim`, `sliceAnim`, `fileName` |
| `EXPORTX` | `109_export.js` | `exportFormat(sc, anims, format, opts)`, `exportFBX/GLB/GLTF/BVH/BVHAll/AnimJSON/Skeleton/MotionData`, `exportClips`, `exportSequence`, `extractRootMotion/stripRootMotion`, `exportSelectedBones/Anims`, `validateExport` (7 nhóm), `blenderCompatibility`, `verifyFile(kind, data)`, `exportQAReport`, `exportUSD()` → `{ok:false, status:'CHƯA CÓ'}`, `TARGETS`, `FORMATS`, history, `selfCheck` |
| `EXPORTPRESET` | `305_export_presets.js` | `listPresets()`, `getPreset(id)`, `supportMatrix()`, `fpsFixStatus()`, `validatePreset(sc, anims, presetId, opts)`, `buildMotionMetadata(sc, anims, presetId, exportResult)`, `exportWithPreset(sc, anims, presetId, opts)` (+ `.metadata`), history, `selfCheck`, `readFbxFpsBytes(bytes)` |
| `AISTUDIOUI` | `307_aistudio_ui.js` | `layoutModel()`, `listWindows()`, `windowStatus(id)`, `openWindow/closeWindow/toggleWindow/setDocked(id, docked)`, `listSections()`, `modelStatus()`, `listWorkspaces()`, `saveWorkspace/deleteWorkspace/applyWorkspace(name)`, `setActiveSection`, `setProgress/setError/setWarning`, `saveState/loadState`, `autosaveStatus()`, `stateSnapshot()`, `undoUi/redoUi`, `selfCheck` |
| `AIGEN` | `113_aigen.js` | `parsePrompt(text)`, `generate()`, `generateFromPrompt()`, `physicsCorrect()`, `TABLES` (23 loại), `AIPROVIDER` (xem doc 03) |
| `AI_ASSISTANT` | `115_aiassistant.js` | Command parser + 9 lệnh thật + `helpText()` ("trợ lý local, không phải AI") |
| `CORE` | `117_core.js` | `createScene/Project/Rig/AnimationClip`, `validateProject`, `serializeProject/deserializeProject`, `createProjectManager`, `createAIStaging`, `createApp`, storage adapters, `selfCheck`, `attach(app)` |
| `ANALYZER` | `119_analyzer.js` | `analyzeFile/checkHierarchy` (đọc file thật) |
| `PERF` | `121_perf.js` | `DEFAULT_BUDGETS`, `newSampler`, `checkBudgets`, `cull/lodSelect`, `compressQuatTrack/compressScalarTrack`, `newPoseCache/newBoneUpdater`, `newFixedStepper`, `newSpatialHash`, `estimateTextureMB/compressedEstimateMB`, `supportsWorker`, `selfCheck` |
| `QA` / `QAX` | `123_qa.js` / `125_qa.js` | QA engine + mirror |
| `QACAP` | `123_qacapture.js` | Capture plan, contact sheet, report HTML |
| `QATEST` | `127_qatest.js` | `runJsTests`, `parseRigclaudeJson`, Pyodide |
| `QAREPAIR` | `129_qarepair.js` | `REPAIR_KINDS`, `repairFrameRange/Jitter/Rotation/Trajectory/Loop/FootSliding/Ground/Balance`, undo trả đúng clip gốc, `retestAfterRepair` |
| `QAVIDEO` | `131_qavideo.js` | `composeSideBySide`, record WebM |
| `QADASH` | `133_qadash.js` | QA Dashboard |
| `VIDEOMOCAP` | `135_videomocap.js` | `runPipelineFromTake` (13 bước), `validateImageSequence` |
| `MOCAPEDIT` | `137_mocapedit.js` | Detect 12 loại lỗi + cleanup + multi-actor |
| `MOCAPIO` | `139_mocapio.js` | `workflow` 18 bước, frameSet/htmlReport |
| `AUTOPOSE` | `149_autopose.js` | AutoPose (tư thế → keyframe) |
| `POSELIB` | `153_poselib.js` | Pose Library 27 preset + 10 hình tay |
| `ANIMEDIT2` | `155_animedit2.js` | Loop close (blend / blend+snap), `bakeLayers` |
| `CLIPSET12` | `159_clipset12.js` | 12 clip võ hiệp procedural |
| `ACCURIG` | `96_accurig.js` | `analyzeCharacter`, `measureCrease`, Rig Validator 9 nhóm, Rig Repair |
| `CASCADEUR` | `98_cascadeur.js` | COM/balance, retargetV2, presets kiếm, physics-based posing |
| `SECONDARY` | `111_secondary.js` | Spring-damper + Verlet/PBD |
| `TIMELINE` | `103_timeline.js` | `blendPoses/blendClips/crossfadeClips/makeLoop`, `retime` |
| `TESTLAB` | `201_testlab.js` | `TESTLAB.fire(trigger)`, registry `data/testlab-registry.json` (730 case / 53 suite), multi-pass, history 50 run, import báo cáo VM (`origin: vm-cpython`) |

## 4. Namespace vòng khác (chỉ gọi, không sửa code họ)

| Vòng | KEY (khi nối loader) | Hợp đồng đã có trong code |
|---|---|---|
| videomocap (161–182) | `VIDEOIMPORT` (161), `POSE3D` (165), `MULTICAM` (167), `MODELREGISTRY` (169), `THREERUNTIME` (171), `FPSX` (173), `CLEANUP2` (177), project save (179), library/profiles (181) | Đăng ký `window.BVHAPP.<KEY>`; 20 module **chưa nối loader** → chưa live tới khi merge bước 3; `05_fbx.js` mới (fix T17) là bắt buộc |
| testlab (201/202) | `TESTLAB` (201) + `TESTLABUI` (202) | `TESTLAB.fire('After Export'/'After Retarget'/'After Repair')`; không tự giả lập trigger |
| aigen (241–280) | (chưa có — brief only) | Khi giao: Text/Image/Video-to-Motion + AutoKeyframe + Inbetweening + Transition + Combo + Batch + Style Transfer. Master định nghĩa trước tên KEY dự kiến (`AIGEN`, `STYLEX`, `TRANSITIONX`, `INBETWEENX`); nếu aigen đặt tên khác, master đổi interface lúc merge |
| master (281–316) | `AICORE` (281), `MODELMGR` (283), `RIGASSIST` (285), `DIRECTOR` (287), `MOTIONPROFILE` (289), `COMBATMETA` (291), `VARIATION` (293), `MATCHING` (295), `STYLETX` (297), `IMAGETOPOSE` (299), `FRAMEANALYZER` (301), `BATCHFACTORY` (303), `EXPORTPRESET` (305 ✅), `AISTUDIOUI` (307 ✅), `ARCH5` (311), `ACCEPTANCE` (315) | 305/307 đã giao ở vòng này; còn lại PENDING (đội khác) hoặc dự phòng (309/310, 313/314 — chỉ build khi aigen không giao) |

## 5. Loader contract (`CaRong.html` NEW_MODULES)

- Entry: `{ file: "src/<nnn>_<name>.js", key: "<KEY>" | null, label: "..." }` — core có key, UI `key: null`.
- Nạp tuần tự; file thiếu ghi "chờ module", không crash; cuối loader báo `loaded/total` + `missing: []`.
- Sau vòng này: 61 baseline + 4 master (305–308) = 65 entry. Merge đủ 5 vòng: 61 + 20 videomocap + 2 testlab + N aigen + 36 master (theo thứ tự số tăng dần) — xem INTEGRATION-PLAN-5VONG.md.
- **Bẫy đóng băng:** `123_video_mocap.js` + `124_ui_video_mocap.js` KHÔNG được nạp (bản dự phòng; bản chính là 135/136). Trùng số đóng băng, không đổi: 123×3, 124×3, 125×2, 126×2.

## 6. Kiểu trả về chuẩn

- Thành công: `{ok: true, ...dữ liệu}`. Lỗi: `{ok: false, error|reason, ...}` — không throw qua UI (UI bắt try/catch và hiển thị).
- Trạng thái: `PASS` / `WARN` / `FAIL` / `NOT TESTED` / `NOT SUPPORTED` / `CHƯA CÓ` — không dùng từ khác cho trạng thái hỗ trợ.
- Validation: `{ok, pass, fail, warn, checks: [{id, name, st, value, detail}], verdict}` (109 + 305).
- Self-check: `{ok, pass, fail, checks: [{name, st, value, detail}]}`.
