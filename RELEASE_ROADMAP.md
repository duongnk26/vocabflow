# VocabFlow Release Roadmap — IELTS 5.0 → 6.5 (`v2.0` → `v2.8.x`)

> **Nguồn hoạch định:** [IELTS_5_TO_65_PLAN.md](IELTS_5_TO_65_PLAN.md)  
> **Cập nhật lần cuối:** 2027-01-02  
> **Kiến trúc:** Hybrid A + B (*App điều phối, rèn phản xạ ngắn & chấm bài — Sách Cambridge là nguồn đề dài chuẩn*)

---

## 1. Nguyên tắc phát hành & Ranh giới kỹ thuật cứng

1. **Không để việc code làm chậm ngày bắt đầu học:** Học viên vận hành Hướng A ngay trên `v2.0.0`. Các version tiếp theo phát hành cuốn chiếu **Just-in-Time** đón đầu lịch 24 tuần.
2. **Tách nhỏ để dễ review & rollback (Zero Big-Bang PR):** Mỗi version giải quyết 1 mục tiêu rõ ràng; không gom Audit + Migration DB + UI mới vào cùng 1 PR.
3. **Không bị nghẽn bởi tư liệu sách:** Toàn bộ `v2.1` → `v2.6` có **0 phụ thuộc** vào ảnh đáp án sách; `v2.7`–`v2.8.x` tách riêng Engine và Content Packs (`data-only releases`).
4. **3 ranh giới kỹ thuật bất biến:**
   - **Audio Budget:** `public/audio` hiện ở mức **49 MB** → đặt trần cứng **≤ 55 MB** (`v2.5` tối đa ~3–4 MB; `v2.6` dùng on-demand `/api/tts` / Web Speech = 0 MB).
   - **PWA Precache:** `vite.config.ts` đang dùng `globPatterns: ['**/*.{js,css,...}']` — bắt buộc bổ sung `globIgnores` trước khi nạp các chunk dữ liệu lớn ở `v2.5`–`v2.7`.
   - **Local-only Media & Backward Compatibility:** Ảnh `photo_proof` nén client-side và chỉ lưu cục bộ trong IndexedDB (**không** đẩy vào `api/sync.ts` / Neon); giữ nguyên **100% `cardId` cũ** (`g11:...`, `ox3k:<slug>`, `ielts:<topic>:<slug>`, `custom:...`).

---

## 2. Bảng theo dõi các Version

| Version | Tên bản phát hành | Giai đoạn | Phụ thuộc sách | Thời điểm khớp lịch | Trạng thái | Ghi chú |
| :--- | :--- | :---: | :---: | :--- | :---: | :--- |
| **`v2.0`** | Vận hành Hướng A | Vận hành | Không | Tuần 1 | `Done` | `ExamPlanner`, `mixed_smart`, 2 Custom Decks, Push 20:00 |
| **`v2.1`** | Quality Gates & Kiểm toán Lõi Đọc–Nghe | GĐ 1 | Không | Tuần 1–2 | `Done` | Nhánh `feat/v2.1-audit-reading-listening` — 4 validator, OpenStax CC BY 4.0, audit R/L & disclaimer TTS |
| **`v2.2`** | Audit Từ vựng, Viết–Nói & AI Rubric | GĐ 1 | Không | Tuần 2–3 | `Done` | Nhánh `feat/v2.2-audit-vocab-writing-speaking` — hoàn tất GĐ1, `validate-speaking.py`, fix `w-t1-01`/`00s`, cleaned 82+86 collocations, calibrated AI rubrics |
| **`v2.3`** | Coach Snapshot Tuần (1 chạm) | GĐ 2A | Không | Tuần 3 | `Done` | Nhánh `feat/v2.3-coach-snapshot` — `coachExport.ts` + `CoachSnapshotModal.tsx` (text Zalo/Messenger + PNG Canvas 2D 1080×1350, 0 chi phí DB) |
| **`v2.4`** | Study Assignments & Photo Proof | GĐ 2A | Không | Tuần 4–5 | `Done` | Nhánh `feat/v2.4-study-assignments` — Dexie `v4`, giao bài trong/ngoài app + nạp lịch mẫu tuần, nén ảnh local, nối Weekly IELTS/Combo Shield & Coach Snapshot |
| **`v2.5`** | Micro-drills 6.5 & PWA Guardrails | GĐ 2A | Không | Tuần 5–6 | `Done` | Nhánh `feat/v2.5-microdrills-65-pwa-guardrails` — 60 câu `Writing Error Hunt` + +27 Distractors (72 câu, 131 audio) + +24 Sentence Lab Band 6.0–6.5 (64 câu) + `globIgnores` & runtime `CacheFirst` |
| **`v2.6`** | Bộ từ `ielts6to65` & Target Band 6.5 | GĐ 2A | Không | Tuần 7–8 | `Done` | Nhánh `feat/v2.6-ielts6to65-target-band-65` — 270 mục `ielts65:...` (0 MB MP3 mới, lazy chunk), nấc Band 6.5 trên `ReadinessDashboard`, `ExamPlanner`, `Settings` |
| **`v2.7`** | Engine `Book Answer Sheet` + Cam 16–21 Roadmap | GĐ 2B | Không *(Engine xong; Sách Đợt 1 chờ ảnh)* | Tuần 8–9 | `Done` | Nhánh `feat/v2.7-book-answer-sheet-engine` — Phiếu trắng bấm giờ + 9 dạng câu + `validate-books.py` + demo pack |
| **`v2.7.1`** | Content Pack: Sách Đợt 1 (Cam 16–17) | GĐ 2B | Có *(Đợt 1)* | Tuần 8–9 | `Planned` | Data-only release (`src/data/books/`) từ ảnh đáp án user cung cấp |
| **`v2.8.1`** | Content Pack: Sách Đợt 2 (Cam 18–19) | GĐ 2B | Có *(Đợt 2)* | Tháng 3–4 | `Planned` | Data-only release (`src/data/books/`) |
| **`v2.8.2`** | Content Pack: Sách Đợt 3 (Cam 20–21) | GĐ 2B | Có *(Đợt 3)* | Tháng 5–6 | `Planned` | Data-only release + preset lịch Full Mock Test 90p |

---

## 3. Chi tiết phạm vi & Checklist từng Version

### `v2.1` — Quality Gates & Kiểm toán Lõi Đọc–Nghe (`Done`)
- [x] Nâng cấp `scripts/validate-reading.py` (đồng bộ `direct_contradiction`, kiểm tra chuẩn `ynng` trần thuật, `gap_fill`, `paraphraseMap`, `sourceAttribution`).
- [x] Tạo `scripts/validate-listening.py` (đối soát 45 câu, 89 entries manifest & file MP3, văn nói & SSML).
- [x] Tạo `scripts/validate-writing.py` (chuẩn bị sẵn bệ phóng cho `v2.2`).
- [x] Kiểm toán & sửa lỗi chuẩn Cambridge trong `src/data/readingPassages.json` (36 đoạn / 144 câu; giữ nguyên 100% ID).
- [x] Kiểm toán & nâng chuẩn `src/data/readingSentences.json` (giữ nguyên 40 ID, bổ sung câu học thuật xác minh từ OpenStax CC BY 4.0).
- [x] Kiểm toán `src/data/listeningDistractors.json` & tái sinh TTS tăng dần cho các lượt bị sửa.
- [x] Thêm disclaimer minh bạch TTS trong `src/components/ListeningDistractorView.tsx`.
- [x] Cập nhật `ATTRIBUTION.md`, bổ sung unit test khóa chuẩn mới và xuất báo cáo Audit GĐ1 (phần Đọc–Nghe).

### `v2.2` — Audit Từ vựng, Viết–Nói & AI Rubric (`Done`)
- [x] Nâng cấp `scripts/validate-ielts4to6.py`; tạo `scripts/validate-speaking.py`; đối soát `ielts4to6.json` & `oxford3000Enrichment.json` (dọn sạch 82 + 86 collocations lỗi template/cắt cụt, 0 đổi `cardId`).
- [x] Sửa `w-t1-01` (`percentage points`), hiển thị `unit: '00s'` (`7,500`), kiểm toán `writingTask1/2/Guided/Paragraphs.json` & `speakingCueCards.json` (24 cards / 72 Part 3 / 96 audio).
- [x] Hiệu chỉnh prompt `server/writingFeedback.ts` (Band 5.0–6.0, không ép từ C2, không lạm dụng liên từ cơ học, thêm `errorTags`, ghi rõ `±0.5 band`) & `server/speakingFeedback.ts` (`targetBand`, ưu tiên lưu loát & dàn ý 1p).
- [x] Cập nhật `ATTRIBUTION.md`, unit tests và chốt báo cáo Audit GĐ1.

### `v2.3` — Coach Snapshot Tuần (`Done`)
- [x] Tạo `src/domain/coachExport.ts` sinh text Zalo/Messenger 1 chạm + thẻ ảnh PNG (Canvas 2D 1080×1350) tái sử dụng `weeklyDigest.ts`.
- [x] Tạo `src/components/CoachSnapshotModal.tsx`, tích hợp vào `WeeklyRecapCard.tsx` (100% khớp số liệu, hỗ trợ Web Share / tải PNG / nhấn giữ iOS Safari).

### `v2.4` — Trung tâm Giao bài & Nộp ảnh Bài làm giấy (`Done`)
- [x] Tạo `src/domain/studyAssignments.ts` (`in_app | external_book`, `in_app | answer_sheet | photo_proof`, 3 bộ lịch mẫu tuần GĐ 1/2/3) & `src/domain/photoProof.ts` (nén ảnh client-side WebP/JPEG + thumbnail).
- [x] Nâng cấp Dexie `version(4)`: bảng `studyAssignments` & `localPhotoProofs` (nén client-side, tuyệt đối local-only, dọn ảnh cũ > 30 ngày giữ nguyên điểm & lịch sử).
- [x] Nối hoàn thành bài ngoài vào `PracticeSessionLog` idempotent (`isExternalProof: true`, tôn trọng cap 3đ/ngày, kích hoạt Combo Khiên) + UI Senior Mobile (`StudyAssignmentsCard`, `AssignmentEditorSheet`, `AssignmentSubmitSheet`, `StudyAssignmentsSheet` + Lightbox).
- [x] Hiển thị danh sách bài ngoài đã hoàn thành trên `WeeklyRecapCard.tsx` và trong `coachExport.ts` / `CoachSnapshotModal.tsx`.

### `v2.5` — Micro-drills 6.5 & PWA Guardrails (`Done`)
- [x] Thêm `src/data/writingErrorHunt.json` (60 câu: `word_form` 20, `active_passive` 15, `cohesion` 15, `agreement_tense` 10) + `WritingErrorHuntView.tsx`.
- [x] Mở rộng nhẹ `listeningDistractors.json` (+27 câu Band `6.0–6.5`, 42 MP3 mới, tổng `public/audio` ≤ 55 MB) & `readingSentences.json` (+24 câu phức Passage 3 nguồn mở OpenStax CC BY 4.0 & Tier 3).
- [x] Cấu hình `manualChunks` + `globIgnores` trong `vite.config.ts` & runtime `CacheFirst` trong `src/sw.ts` để chặn precache các chunk dữ liệu lớn.

### `v2.6` — Bộ từ `ielts6to65` & Target Band 6.5 (`Done`)
- [x] Tạo `src/data/ielts6to65.json` (270 mục: `hedging` 90, `abstract` 90, `paraphrase` 90; `cardId` `ielts65:<topic>:<slug>`, lazy chunk `ielts6to65-data`, audio on-demand `/api/tts` / Web Speech = 0 MB MP3) + `scripts/validate-ielts6to65.py`.
- [x] Mở rộng `BuiltInDeckId`, `IeltsBandTarget`, `UserSettings.targetBand?: '6.0' | '6.5'`, `catalogLoader.ts`, `examPlanner.ts`, `ReadinessDashboard.tsx`, `SettingsView.tsx`, `ParaphraseMatchView.tsx`.

### `v2.7` — Engine `Book Answer Sheet` + Cam 16–21 Roadmap (`Done`)
- [x] Tạo `src/domain/bookAnswerSheet.ts` (9 `questionType`, biến thể US/UK & `(optional)` & số/ngày/tiền tệ, `wordLimit`, phiếu trắng bấm giờ `Blank Timed Sheet`, WIP wall-clock, chỉ metadata & đáp án).
- [x] Tạo `src/components/BookAnswerSheetView.tsx` (bấm giờ chuẩn thi, lưu WIP chống lệch khi khóa màn hình, tự chấm siêu tốc hoặc chấm tự động, thống kê lỗi yếu nhất trước, đẩy từ sai vào `Cam Reading — Paraphrases` / `Cam Listening — Spelling & Traps`).
- [x] Tạo `src/data/books/index.ts` (registry Cam 16–21 + phiếu mẫu thử nghiệm 9 dạng câu) & `scripts/validate-books.py` (kèm cổng chống bản quyền) & chunk rule `books-<slug>-data` trong `vite.config.ts`.
- [x] Nối `submissionMode: 'answer_sheet'` trên `AssignmentEditorSheet`, `StudyAssignmentsCard`, `PracticeHubView` & cập nhật lộ trình sách sang **Cambridge 16–21**.

### `v2.7.1` & `v2.8.x` — Content Packs Sách Cuốn chiếu (`Planned`)
- [ ] `v2.7.1`: Số hóa *Cambridge 16–17* (Đợt 1) từ ảnh đáp án user cung cấp (Hard Stop mọi chữ mờ).
- [ ] `v2.8.1`: Số hóa *Cambridge 18–19* (`src/data/books/`).
- [ ] `v2.8.2`: Số hóa *Cambridge 20–21* + preset lịch Full Mock Test 90p.

---

## 4. Cổng phát hành chung (Definition of Done)

Trước khi merge/deploy bất kỳ version nào từ `v2.1` → `v2.8.x`:
1. **Audit Gate:** Đi qua [`.agents/skills/ielts-cambridge-audit/SKILL.md`](.agents/skills/ielts-cambridge-audit/SKILL.md) — 0 cảnh báo rủi ro **Cao** chưa xử lý.
2. **Automated Checks:** Pass 100% `python3 scripts/validate-*.py`, `npm run typecheck`, `npm test`, `npm run build`.
3. **Budget Check:** `du -sh public/audio` ≤ **55 MB** và kiểm tra precache manifest trong `dist/`.
4. **Mobile Smoke Test** *(với bản có UI/Storage/Audio)*: Kiểm tra trên iOS Safari / Android Chrome (bàn phím ảo, khóa màn hình, chia sẻ Zalo/Messenger).
