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
| **`v2.7.1`** | Content Pack: Sách Đợt 1A (Cam 18) | GĐ 2B | Có *(Đợt 1A)* | Tuần 8–9 | `Done` | Nhánh `feat/v2.7.1-cambridge-18-pack` — `cambridge-18.json` (8 sections, 320 câu + 13 cặp `eitherOrderGroup` + 98 từ vựng + ghi chú gia sư), slice `Passage/Part`, chọn Test/Skill |
| **`v2.7.2`** | Content Pack: Sách Đợt 1B (Cam 19) | GĐ 2B | Có *(Đợt 1B)* | Tháng 3–4 | `Done` | Nhánh `feat/v2.7.2-cambridge-19-pack` — `cambridge-19.json` (8 sections, 320 câu + 12 cặp `eitherOrderGroup` + ghi chú gia sư) + hỗ trợ SĐT/giờ `3.30` |
| **`v2.8.1`** | Content Pack: Sách Đợt 2A (Cam 21) | GĐ 2B | Có *(Đợt 2A)* | Tháng 5–6 | `Done` | Nhánh `feat/v2.8.1-cambridge-21-pack` — `cambridge-21.json` (8 sections, 320 câu + 14 cặp `eitherOrderGroup` + 82 từ vựng + ghi chú gia sư) |
| **`v2.8.2`** | Content Pack: Sách Đợt 2B (Cam 20) | GĐ 2B | Có *(Đợt 2B)* | Tháng 5–6 | `Done` | Nhánh `feat/v2.8.2-cambridge-20-pack` — `cambridge-20.json` (8 sections, 320 câu + 13 cặp `eitherOrderGroup` + ghi chú gia sư); hoàn tất trọn bộ **4 cuốn lõi Cam 18–21 (16 Full Test · 1,280 câu)** |
| **`v2.8.3`** | Content Pack Dự phòng (Cam 16–17) | GĐ 2B | Tùy chọn | Khi hết 16 đề | `Optional` | Data-only release dự phòng nếu học viên hoàn thành sớm 16 đề lõi Cam 18–21 |
| **`v2.9`** | 3 Mức Thưởng Độc lập (Streak · Sao · Cúp) & Vá lỗi Cam→App | GĐ 2B | Sau khi xong hết sách | Sau `v2.8.x` | `Planned` | *(Đẩy từ `v2.7.3` xuống sau khi nạp xong toàn bộ sách)* Tách độc lập ⭐ Sao tuần App (`6đ`) và 🏆 Cúp tuần Đề thật (Cam + Full Writing `≥30p`, tự tính `2/3/4 bài/tuần`); nút Vá lỗi Cam→App; nâng thẻ Đề thật; lịch 5 buổi chính |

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

### `v2.9` — 3 Mức Thưởng Độc lập, Vá lỗi Cam→App & Lịch 5 Buổi Chính (`Planned` — đẩy xuống sau khi xong hết sách)
- [ ] **Tách độc lập cơ chế điểm (`practiceMotivation.ts` & `repository.ts`):**
  - Vòng `6đ/tuần` (cap `3đ/ngày`) + **`⭐ Sao tuần` cộng dồn** (và Chuỗi tuần App) **chỉ tính bài ngắn trong app** (`listening`, `reading`, `writing`, `speaking`, `colloc`).
  - Bài `external_book` / `Book Answer Sheet` / `Photo Proof` **không** cộng vào vòng `6đ` này (chống tính đúp & chống lách bài app hằng ngày; vẫn giữ cơ chế Combo Khiên bảo vệ Streak khi cần).
- [ ] **Thêm cơ chế `🏆 Cúp tuần Đề thật` (cộng dồn Tổng Cúp + Chuỗi tuần Cúp):**
  - Phạm vi gộp chung: **Sách Cambridge (`Book Answer Sheet`) + Full Writing giấy (`Photo Proof`)**.
  - **Tự tính mục tiêu tuần** theo kế hoạch mặc định 6 tháng (suy ra từ `ExamPlanner` / tuần bắt đầu lộ trình 24 tuần, có tùy chọn chỉnh tay): **GĐ 1 (Tuần 1–8): `2 bài/tuần`** · **GĐ 2 (Tuần 9–16): `3 bài/tuần`** · **GĐ 3 (Tuần 17–24): `4 bài/tuần`**.
  - **Mỗi bài hợp lệ = 1 suất (`1/2`, `1/3`, `1/4`) với ngưỡng tối thiểu `≥ 30 phút/bài`:** bài tách ngắn (1 Passage 15–20p hoặc 1 Part Listening 15p) phải ghép 2 phần (vd: `Passage 1+2`, `Part 1+2` / `Part 3+4`) hoặc tăng số lượng câu để đạt `≥ 30p` mới tính 1 suất Cúp.
- [ ] **Hiển thị rõ 3 mức thưởng độc lập** trên `WeeklyIeltsCard.tsx`, `ProgressView.tsx`, `coachExport.ts` & `CoachSnapshotModal.tsx`:
  - **Mức 1:** `🔥 Streak ngày` (mốc 30 ngày từ vựng FSRS + 5 câu/ngày).
  - **Mức 2:** `⭐ Sao tuần App` (`x/6đ` · tổng Sao cộng dồn · Chuỗi tuần App).
  - **Mức 3:** `🏆 Cúp tuần Đề thật` (`x/target bài ≥ 30p` · tổng Cúp cộng dồn · Chuỗi tuần Cúp).
- [ ] **Giữ tách biệt lối vào UX & nâng thẻ Đề thật (`PracticeHubView.tsx`):** Đưa `Phiếu trả lời Sách Cambridge` ra khỏi mục *Bổ trợ* thành thẻ **Thử thách Đề thật (🏆 Cúp tuần)** riêng biệt (hiện tiến độ `x/target` tuần + badge *Đang làm dở*); không nhồi tab Cam vào màn luyện ngắn `ReadingView` / `ListeningDistractorView`.
- [ ] **Thêm nút 1 chạm "Vá lỗi ngay trên app" (`BookAnswerSheetView.tsx`):** ở màn kết quả sau khi chấm phiếu Cam, điều hướng thẳng từ dạng câu yếu nhất sang đúng bài drill trên app (`T/F/NG` / `Y/N/NG` → Reading micro-passage / `Sentence Lab`; `Matching / Heading / Summary` → `Paraphrase Match 6.5`; `Listening MCQ / Part 3–4` → `Listening Distractors` lọc Part 3–4; `Gap-fill / Spelling` → `Dictation` trên `Cam Listening — Spelling & Traps`).
- [ ] **Cập nhật lịch mẫu tuần (`studyAssignments.ts`):** Đồng bộ sang nhịp **5 buổi chính (1 skill/buổi, 1,5–2 giờ) + 2 ngày ôn từ nhẹ (15–20p, nghỉ đề dài)**, mặc định `submissionMode: 'answer_sheet'` cho bài Cam Reading/Listening, đảm bảo mọi buổi Đề thật trong preset đạt chuẩn **`targetMinutes ≥ 30`** và trỏ đúng bộ 4 cuốn lõi **Cambridge 18–21**.

### `v2.7.1`, `v2.7.2` & `v2.8.x` — Content Packs Sách Cuốn chiếu (`Core 18–21 Done`)
- [x] `v2.7.1`: Số hóa *Cambridge 18* (Đợt 1A — 4 đề Reading & 4 đề Listening = 320 câu, 13 cặp `eitherOrderGroup`, 98 mục `vocabToSave`, lời giải & chiến thuật gia sư, bộ chọn Test/Skill/Passage-Part + hỗ trợ postcode UK).
- [x] `v2.7.2`: Số hóa *Cambridge 19* (Đợt 1B — 4 đề Reading & 4 đề Listening = 320 câu, 12 cặp `eitherOrderGroup`, lời giải & chiến thuật gia sư, hỗ trợ SĐT có khoảng trắng & giờ `3.30`/`three thirty`).
- [x] `v2.8.1`: Số hóa *Cambridge 21* (Đợt 2A — 4 đề Reading & 4 đề Listening = 320 câu, 14 cặp `eitherOrderGroup`, 82 mục `vocabToSave`, lời giải & chiến thuật gia sư).
- [x] `v2.8.2`: Số hóa *Cambridge 20* (Đợt 2B — 4 đề Reading & 4 đề Listening = 320 câu, 13 cặp `eitherOrderGroup`, lời giải & chiến thuật gia sư — hoàn tất trọn bộ 4 cuốn lõi **Cam 18–21: 32 sections / 1,280 câu**).
- [ ] `v2.8.3` *(Tùy chọn)*: Dự phòng *Cambridge 16–17* nếu học viên làm hết sớm 16 đề lõi.

---

## 4. Cổng phát hành chung (Definition of Done)

Trước khi merge/deploy bất kỳ version nào từ `v2.1` → `v2.8.x`:
1. **Audit Gate:** Đi qua [`.agents/skills/ielts-cambridge-audit/SKILL.md`](.agents/skills/ielts-cambridge-audit/SKILL.md) — 0 cảnh báo rủi ro **Cao** chưa xử lý.
2. **Automated Checks:** Pass 100% `python3 scripts/validate-*.py`, `npm run typecheck`, `npm test`, `npm run build`.
3. **Budget Check:** `du -sh public/audio` ≤ **55 MB** và kiểm tra precache manifest trong `dist/`.
4. **Mobile Smoke Test** *(với bản có UI/Storage/Audio)*: Kiểm tra trên iOS Safari / Android Chrome (bàn phím ảo, khóa màn hình, chia sẻ Zalo/Messenger).
