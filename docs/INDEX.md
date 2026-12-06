# INDEX — 20 Deliverable Master §27 (CASCADEUR AI STUDIO)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7.
- **Ngày:** 2026-12-06.
- **Cách đọc:** `✅ ĐÃ CÓ (nháp trong repo)` = file đã có sẵn từ vòng trước, ghi rõ đường dẫn; `🆕 MỚI (Đội 7)` = tài liệu Đội 7 viết mới trong `docs/` ở vòng này. Tổng: **8 đã có + 12 mới = 20/20**.

| # | Deliverable §27 | Trạng thái | File |
|---|---|---|---|
| #1 | Product Architecture | ✅ ĐÃ CÓ (nháp) | `ARCHITECTURE.md` (467 dòng, gốc repo) — đối chiếu kiến trúc 5 lớp §24 + module thật; cập nhật thêm ở vòng master (311/312 code + doc 04) |
| #2 | Feature Specification | ✅ ĐÃ CÓ (nháp) | `MAPPING-AUTOPOSE.md` (535 dòng) — đối chiếu Checklist 230 + 12 Module Studio + Test T01–T20 |
| #3 | AI Model Integration Plan | 🆕 MỚI (Đội 7) | `docs/03-ai-model-integration-plan.md` — adapter/registry AIPROVIDER 6 adapter, 0 connected; kế hoạch nối model thật |
| #4 | Cascadeur Integration Plan | 🆕 MỚI (Đội 7) | `docs/04-cascadeur-integration-plan.md` — chỉ API đã xác minh; file exchange fallback; integration rules 5 lớp |
| #5 | AI Animation Pipeline | 🆕 MỚI (Đội 7) | `docs/05-ai-animation-pipeline.md` — pipeline 13 bước (prompt → pose → IK → physics → cleanup → repair → QA → export → verify) |
| #6 | Video Mocap Pipeline | ✅ ĐÃ CÓ (nháp) | `SPEC-VIDEO-MOCAP.md` (76 dòng) — Part 22 Video Motion Capture Studio + Part 23 workflow; code 161–182 videomocap đã build, chưa nối loader |
| #7 | Auto Rigging Pipeline | 🆕 MỚI (Đội 7) | `docs/07-auto-rigging-pipeline.md` — engine 96/34/56/46 + cửa duyệt 285/286 (pending) + quy tắc an toàn rig |
| #8 | Motion Repair Pipeline | ✅ ĐÃ CÓ (nháp) | `SPEC-QA-REPAIR.md` (48 dòng) — QA & Repair Phase 10–17 (cùng file với #9, #17); engine 129/137/177 |
| #9 | Python QA Pipeline | ✅ ĐÃ CÓ (nháp) | `SPEC-QA-REPAIR.md` (48 dòng) — cùng file với #8, #17; RigClaude 730 luật + testlab 201/202 + Pyodide |
| #10 | FBX/GLB Export Pipeline | ✅ ĐÃ CÓ (nháp) | `MOCAP-EXPORT-REPORT.md` (446 dòng) — Đội 8: Mocap + Retargeting UI + Export + QA & Repair + Video Mocap; lõi 109 + preset 305/306 (vòng này) |
| #11 | UI/UX Design | 🆕 MỚI (Đội 7) | `docs/11-ui-ux-design.md` — layout 4 vùng, 9 section AI Studio, 10 cửa sổ phụ, workspace, trạng thái/progress/undo/autosave |
| #12 | Database & Motion Asset Schema | 🆕 MỚI (Đội 7) | `docs/12-database-motion-asset-schema.md` — project bundle, motion metadata JSON, schema chờ build (combat/motion profile/variation) |
| #13 | API Specification | 🆕 MỚI (Đội 7) | `docs/13-api-specification.md` — namespace `window.BVHAPP.<KEY>`, event bus CORE, loader contract, kiểu trả về chuẩn |
| #14 | Error Handling | 🆕 MỚI (Đội 7) | `docs/14-error-handling.md` — phân loại CRITICAL/ERROR/WARN/NOT TESTED/NOT SUPPORTED, chặn xuất, phục hồi, lỗi đã biết |
| #15 | Security | 🆕 MỚI (Đội 7) | `docs/15-security.md` — API key an toàn (không ghi key vào code/log), local-only, quyền repo, checklist |
| #16 | Performance Optimization | 🆕 MỚI (Đội 7) | `docs/16-performance-optimization.md` — ngân sách 121_perf (30 fps / 200k tris / 256 MB VRAM…), quy tắc theo tác vụ |
| #17 | Testing Strategy | ✅ ĐÃ CÓ (nháp) | `SPEC-QA-REPAIR.md` (48 dòng) + `AUDIT-*.md` (AUDIT-AISTUDIO.md, AUDIT-AUTOPOSE.md, AUDIT-CARONG.md, AUDIT-IKFK.md) — cùng file với #8, #9; T01–T25 xem audit §25 |
| #18 | Installation Guide | 🆕 MỚI (Đội 7) | `docs/18-installation-guide.md` — mở qua GitHub Pages / server tĩnh / file; kiểm sau mở; chạy test; sự cố |
| #19 | User Guide | 🆕 MỚI (Đội 7) | `docs/19-user-guide.md` — luồng 7 bước (nhập → rig → tạo anim → sửa/kiểm → xem trước → xuất preset → lưu), workspace, FAQ |
| #20 | Production Roadmap | ✅ ĐÃ CÓ (nháp) | `MASTER-PLAN.md` (142 dòng) — Master Development Plan; roadmap 7 Phase §26 đối chiếu trạng thái hiện tại xem `INTEGRATION-PLAN-5VONG.md` |

## Tài liệu liên quan (không thuộc 20 nhưng cần đọc kèm)

- `AUDIT-AISTUDIO.md` — bảng phủ master spec 27 mục (Đội 1): 0 ĐÃ CÓ / 21 MỘT PHẦN / 6 MỚI; 8 câu hỏi cần quyết (§8).
- `INTEGRATION-PLAN-5VONG.md` — kế hoạch tích hợp 5 vòng thành 1 CaRong.html (Đội 7): bản đồ module, thứ tự merge, 3 file hợp nhất thủ công, thứ tự ưu tiên §27, roadmap 7 Phase, đề xuất trả lời 8 câu hỏi audit.
- `TEAM7-EXPORT-UI-DOCS-REPORT.md` — báo cáo Đội 7 (module 305–308 + 12 tài liệu + bằng chứng kiểm chứng).
- `SPEC-CASCADEUR-AI-PRO-STUDIO.md` (76 dòng) — spec gốc Cascadeur AI Pro Studio.
- `MOCAP-EXPORT-REPORT.md`, `MAPPING-AUTOPOSE.md`, `ARCHITECTURE.md` — xem bảng trên.
