# Kế hoạch Phát triển VocabFlow — Lộ trình IELTS 4.0 → 6.0

> **Trạng thái:** Đề xuất kỹ thuật & sản phẩm (Roadmap)  
> **Đối tượng mục tiêu:** Người học Việt Nam đang ở **IELTS 4.0 (low B1)** hướng tới **IELTS 6.0 (solid B2)**  
> **Thời lượng dự kiến:** 8 tuần (4 Phase × 2 tuần)

---

## 1. Tổng quan & Mục tiêu (Executive Summary)

VocabFlow hiện tại đã có nền tảng kỹ thuật vững chắc cho việc ghi nhớ dài hạn: **FSRS v6 (`ts-fsrs`)**, **Hardcore Streak** (chống học đối phó, có Khiên rèn 14 ngày & trả nợ 2×), **kiến trúc local-first (`Dexie` `VocabFlowDB_v2`)** và **đồng bộ Cloud tiết kiệm Neon Free Tier** (giữ static catalog trên client).

Tuy nhiên, để chuyển hóa vốn từ thành **điểm số thực ở cả 4 kỹ năng IELTS (4.0 → 6.0)**, ứng dụng cần lấp đầy 4 khoảng trống cốt lõi:

1. **Active Recall & Spelling (Listening Part 1 & 4):** Hiện chỉ có 1 chiều thẻ thụ động (Anh → Việt), người học nhận ra từ khi đọc nhưng dễ mất điểm vì gõ sai chính tả hoặc không tự bật ra được từ.
2. **Paraphrase & Synonyms (Reading):** Thiếu cấu trúc luyện nhận diện cụm đồng nghĩa và diễn đạt lại theo ngữ cảnh.
3. **Collocations & Word Family (Writing & Speaking):** Kho `Oxford 3000` mới có `9/3,446` mục là cụm từ; chưa có trường cấu trúc cho collocations và họ từ (`noun / verb / adj / adv`).
4. **Chất lượng & tổ chức dữ liệu cho band 4.0:** `3,362/3,446` từ (97.6%) trong `src/data/oxford3000.json` đang thiếu `exampleVi`, khoảng `379` từ (11%) có nghĩa tiếng Việt kiểu đổ từ điển thô, thứ tự mặc định xếp A→Z gây nhiễu trí nhớ, và thiếu một phần từ học thuật/AWL cốt lõi.

### Nguyên tắc thiết kế bắt buộc

- **Giữ nguyên kiến trúc local-first & static catalog trên client:** Nội dung học liệu chuẩn (`oxford3000`, `ielts4to6`) đóng gói ở client (có lazy-load), chỉ lưu tiến trình & thẻ tùy chỉnh của người dùng trong `Dexie` (`VocabFlowDB_v2`) và Neon Postgres để tối ưu Neon Free Tier.
- **Giữ nguyên động cơ FSRS v6 (`ts-fsrs`) & Hardcore Streak:** Các chế độ học mới chỉ thay đổi cách kiểm tra/hiển thị và gợi ý đánh giá `1–4`, không phá vỡ lịch ôn tập hoặc luật streak hiện có.
- **100% tương thích ngược (Backward-compatible):** Tuyệt đối **không đổi `cardId`** của các từ hiện có (`g11:...`, `ox3k:<slug>`, `custom:...`); mọi trường dữ liệu mới đều là optional để file Backup JSON v2 và Sync delta merge hoạt động an toàn.

---

## 2. Ma trận Ưu tiên & Lộ trình 4 Giai đoạn (8 tuần)

| Phase | Thời gian | Mục tiêu trọng tâm | Tác động tới IELTS 4.0 → 6.0 | Độ phức tạp kỹ thuật |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1** | Tuần 1–2 | Chế độ học chủ động: `dictation`, `cloze`, `vi_to_en`, `mixed_smart` | **Rất cao** — Khắc phục lỗi chính tả Listening, ép nhớ chủ động cho Writing/Speaking | Trung bình (chủ yếu client UI & domain logic) |
| **Phase 2** | Tuần 3–4 | Làm sạch `oxford3000.json`, thêm bộ `ielts4to6` (600–800 mục), Onboarding 1 bước & lazy-load JSON | **Rất cao** — Giải quyết trực tiếp điểm yếu dữ liệu band 4.0 & thiếu AWL/collocations | Trung bình (pipeline Python + catalog + code splitting) |
| **Phase 3** | Tuần 5–6 | Mở rộng thẻ chuẩn Lexical Resource (`collocations`, `synonyms`, `wordFamily`, `bandTarget`), **Custom Decks** & chế độ **Paraphrase Match** | **Cao** — Nâng trực tiếp tiêu chí *Lexical Resource* (Writing/Speaking) & kỹ năng Reading paraphrase | Cao (schema migration IndexedDB + Neon Drizzle + Sync + Backup) |
| **Phase 4** | Tuần 7–8 | Nâng cấp phát âm online/offline, **IELTS Readiness Dashboard** & **Import thông minh** (CSV/Quizlet/auto-fill) | **Trung bình – Cao** — Tăng chất lượng nghe, rõ tiến độ lên 6.0, tăng tốc tự nạp từ từ đề Cambridge | Trung bình (cache audio + analytics + parser) |

---

## 3. Phase 1 (Tuần 1–2): Chế độ Học Chủ Động (Active Recall, Dictation & Cloze)

### Mục tiêu
Biến dữ liệu thẻ sẵn có thành nhiều bài tập chủ động trên cùng một lịch ôn tập FSRS v6, giúp người học chuyển từ **nhớ thụ động (recognition)** sang **nhớ chủ động & gõ đúng chính tả (production & spelling)**.

### Thiết kế 5 chế độ học

Thêm tùy chọn `studyMode` vào `UserSettings` (và cho phép chuyển nhanh ngay trên thanh điều khiển của `StudyView.tsx`):

| Chế độ (`StudyMode`) | Hiển thị mặt trước (Prompt) | Tương tác người dùng | Kỹ năng IELTS mục tiêu |
| :--- | :--- | :--- | :--- |
| `flashcard` | Từ tiếng Anh + IPA + Phát âm (hiện tại) | Tự nhớ nghĩa → Lật thẻ → Chấm 1–4 | Reading / Nghe nhận diện |
| `dictation` | Nút phát âm (US/UK + `0.7×`) + gợi ý loại từ & số ký tự | **Gõ chính tả từ tiếng Anh** → So sánh diff ký tự sai | **Listening Part 1 & 4 (Spelling)** |
| `cloze` | Câu `exampleEn` đã che từ mục tiêu (`_____`) + dịch `exampleVi` (nếu có) | **Gõ từ cần điền** (hoặc lật xem đáp án) | Reading ngữ cảnh / Writing |
| `vi_to_en` | Nghĩa tiếng Việt + loại từ (`pos`) | **Gõ hoặc tự nhớ từ tiếng Anh** → Đối chiếu IPA & câu ví dụ | **Speaking & Writing (Production)** |
| `mixed_smart` | Tự động chọn theo tiến độ FSRS của từng thẻ | Như bảng quy tắc bên dưới | Toàn diện 4 kỹ năng |

#### Quy tắc chi tiết cho `mixed_smart`
- Thẻ `new` hoặc `learning` → **`flashcard`** (làm quen mặt chữ, âm thanh và nghĩa trước).
- Thẻ `review` có `interval < 14 ngày` → xoay vòng **`cloze` / `dictation`** (củng cố ngữ cảnh và chính tả).
- Thẻ `review` có `interval ≥ 14 ngày` (gần/đã thuộc vững) → xoay vòng **`vi_to_en` / `dictation`** (kiểm tra truy xuất chủ động ở độ khó cao).

#### Xử lý biên (Edge cases)
- **Dung sai chính tả Anh-Anh / Anh-Mỹ trong `dictation` / `cloze` / `vi_to_en`:** So khớp chuẩn hóa (lowercase, trim, bỏ dấu câu cuối), chấp nhận cặp biến thể US/UK (`color`/`colour`, `organise`/`organize`, `center`/`centre`, `analyse`/`analyze`, `behavior`/`behaviour`, ...). Khi có sai lệch chính tả, tô màu diff từng ký tự để người học thấy rõ lỗi (ví dụ thiếu chữ đôi `c`, nhầm `ie`/`ei`).
- **Tạo câu `cloze` an toàn:** Tạo regex che từ mục tiêu và các biến thể chia động từ/số nhiều cơ bản (`-s`, `-es`, `-ed`, `-ing`, đổi `y → ies/ied`, hỗ trợ cụm nhiều từ). Nếu `exampleEn` rỗng hoặc không khớp từ mục tiêu (ví dụ động từ bất quy tắc hiếm chưa liệt kê) → **fallback tự động sang `flashcard`**.
- **Tương thích `Practice Mode`:** Cả 5 chế độ hoạt động được trong cả phiên học chính lẫn chế độ Ôn tự do.

### Tích hợp FSRS v6 & Hardcore Streak
- Khi người dùng nộp đáp án gõ (`dictation`, `cloze`, `vi_to_en`), module `studyModes.ts` **gợi ý** nút đánh giá FSRS (không ép tự động chấm mà vẫn cho phép người dùng xác nhận/chỉnh lại `1–4` để tránh phạt oan do gõ nhầm phím trên điện thoại):
  - Đúng ngay không dùng gợi ý (hoặc khớp biến thể US/UK) → gợi ý **`3` (Tốt)** hoặc **`4` (Dễ)** nếu trả lời nhanh.
  - Đúng sau khi mở gợi ý chữ cái đầu / sửa 1 ký tự → gợi ý **`2` (Khó)**.
  - Sai ≥ 2 ký tự hoặc bỏ trống / bấm xem đáp án → gợi ý **`1` (Quên)**.
- Mọi thao tác chấm vẫn đi qua `repository.recordReview(...)`, giữ nguyên:
  - Lịch học FSRS v6 & `Leech` detection.
  - Luật **Hardcore Streak** (không tính `rating === 1` là qualifying pass).
  - Chức năng **`Undo`** (`Ctrl+Z` / nút Hoàn tác) hoạt động chính xác như cũ.
- Tùy chọn ghi lại metadata kết quả gõ (ví dụ `spellingCorrect?: boolean`, `mode?: StudyMode`) trong `ReviewLog` để phục vụ biểu đồ *Spelling Accuracy* ở Phase 4.

### File dự kiến chạm
- `src/types/vocab.ts`: thêm `StudyMode`, cập nhật `UserSettings` (`studyMode?: StudyMode`, `spellingTolerance?: 'strict' | 'us_uk'`), trường optional trên `ReviewLog`.
- `src/domain/studyModes.ts` *(mới)*: hàm chọn chế độ cho `mixed_smart`, hàm tạo câu `cloze` + fallback, bảng cặp US/UK, hàm chấm & tạo diff chính tả, hàm gợi ý `Rating`.
- `src/components/StudyView.tsx`: UI chuyển nhanh chế độ học, form gõ đáp án (tối ưu bàn phím mobile: `autoComplete="off"`, `autoCorrect="off"`, `spellCheck={false}`), hiển thị diff ký tự và nút gợi ý chữ cái.
- `src/components/SettingsView.tsx`: cấu hình chế độ học mặc định và dung sai chính tả US/UK.
- `src/hooks/useVocabStore.ts`: nối `studyMode`, truyền metadata chế độ khi gọi `rateCard`, reset input khi đổi thẻ hoặc `Undo`.
- `tests/study-modes.test.ts` *(mới)*: unit test cho regex `cloze`, fallback, cặp US/UK, diff chính tả và rule `mixed_smart`.

### Tiêu chí nghiệm thu (Acceptance Criteria)
- [ ] Người dùng chuyển đổi được giữa 5 chế độ học ngay trên `StudyView` và lưu được mặc định trong `SettingsView`.
- [ ] `dictation` đọc đúng giọng đã chọn (`en-US`/`en-GB`), có nút nghe chậm `0.7×` và hiển thị rõ ký tự gõ sai.
- [ ] `cloze` che đúng từ mục tiêu trong câu ví dụ (kể cả `-s/-ed/-ing`) và fallback mượt sang `flashcard` nếu không tìm thấy từ trong câu.
- [ ] `mixed_smart` phân loại đúng 3 tầng (`new/learning`, `review < 14d`, `review ≥ 14d`).
- [ ] `Undo`, `Bury`, `Suspend`, FSRS và Hardcore Streak không bị hồi quy (all existing tests pass).

---

## 4. Phase 2 (Tuần 3–4): Làm sạch Dữ liệu Oxford 3000 & Bổ sung Bộ IELTS Core 4.0 → 6.0

### Mục tiêu
Khắc phục điểm yếu lớn nhất của kho từ hiện tại đối với người học band 4.0 (thiếu dịch ví dụ, nghĩa từ điển thô, xếp A→Z, thiếu từ học thuật AWL/collocations) mà vẫn **bảo toàn 100% tiến trình FSRS của người dùng cũ**.

### A. Sửa & làm sạch dữ liệu hiện có

1. **Sửa lỗi dữ liệu `src/data/grade11.ts`:**
   - Rà soát chính tả và khoảng trắng thừa, ví dụ sửa `'sky scraper'` → `'skyscraper'` (dòng 55).
   - Giữ nguyên toàn bộ `cardId` (nếu cần sửa từ bị lệch slug, bổ sung alias map trong migration/catalog để không làm mất progress đã học).
2. **Nâng cấp `scripts/build-oxford3000.py` & `quality_gate()`:**
   - **Bổ sung `exampleVi`:** Dịch sạch toàn bộ **3,362/3,446** câu ví dụ đang rỗng → mục tiêu **100% có bản dịch tiếng Việt tự nhiên**, bám sát ngữ cảnh câu `exampleEn`.
   - **Rút gọn nghĩa tiếng Việt thô:** Xử lý **~379 mục** đang có nghĩa dài dạng đổ từ điển thô (chứa `;`, ≥ 4 dấu phẩy, nghĩa cổ/hiếm như `angry` có *"nhức nhối, viêm tấy"*, `about` có *"quanh quẩn, rải rác"*). Chuẩn hóa về **1–2 nghĩa cốt lõi phổ biến nhất** với người học band 4.0–6.0.
   - **Xử lý câu ví dụ chưa khớp thân từ:** Kiểm tra và thay thế **29 mục** mà câu ví dụ đang thiếu word stem hoặc khác chính tả US/UK.
   - **Sắp xếp lại `defaultOrder` (KHÔNG đổi `cardId`):**
     - **Bắt buộc giữ nguyên `cardId = ox3k:<slug>`** (sinh bởi `buildOxfordStableId`).
     - Thay vì xếp theo thứ tự A→Z (`abandon, ability, able, abroad, accept...`), gán lại `defaultOrder` theo **tần suất sử dụng thực tế & cụm chủ đề** để giảm nhiễu trí nhớ và giúp người học band 4.0 gặp ngay từ hữu ích trước.
   - **Siết `quality_gate()`:** Thêm kiểm tra bắt buộc `exampleVi` không rỗng, không chứa dấu `;` hoặc quá 3 dấu phẩy trong `meaning`, và không có duplicate `cardId`.

### B. Bổ sung bộ từ chuyên biệt `ielts4to6`

Tạo bộ dữ liệu mới **`src/data/ielts4to6.ts` + `src/data/ielts4to6.json`** (~**600–800 mục**), tập trung đúng vùng từ kéo điểm từ 4.0 lên 6.0 mà `oxford3000` đang thiếu (ví dụ nhóm từ AWL/IELTS như *consequently, proportion, urbanization, productivity, consumption, statistics, mitigate, alleviate, sustainable, infrastructure, obesity*, ...):

- Chia thành **10–12 chủ đề chuẩn IELTS:**
  1. Education & Learning
  2. Environment & Climate Change
  3. Work, Career & Workplace
  4. Health & Lifestyle
  5. Technology & Media
  6. Society, Family & Crime
  7. Cities & Urbanization
  8. Economy, Business & Consumption
  9. Culture, Travel & Heritage
  10. Writing Task 1 — Trends, Changes & Proportions
  11. Academic Linking Words & Stance Adverbs
  12. Essential Verbs & Adjectives (AWL Core)
- **Ưu tiên cụm từ & collocations** (vd: *make a significant contribution, pose a serious threat, address the issue, sharp increase, remain stable*) — không chỉ từ đơn.
- 100% mục có: `pos`, `ipa` (ưu tiên UK/US chuẩn), `meaning` (1–2 nghĩa gọn), `exampleEn`, `exampleVi`, `tag` theo chủ đề IELTS, và `cardId` ổn định dạng `ielts:<topic>:<slug>`.

### C. Onboarding 1 bước & Tối ưu Bundle PWA

- **Onboarding 1 bước lần đầu mở app:** Khi người dùng mới chưa chọn deck (lưu cờ vào `UserSettings` / `localStorage`), hiển thị modal gọn cho phép chọn mục tiêu chính:
  - 🎯 **Luyện IELTS 4.0 → 6.0** (mở mặc định `ielts4to6` hoặc `oxford3000` A1–A2/B1)
  - 📘 **Tiếng Anh 11 (Global Success)** (giữ nguyên cho học sinh phổ thông)
  - Người dùng cũ đã có dữ liệu giữ nguyên lựa chọn hiện tại.
- **Lazy-load các file JSON catalog lớn:**
  - Tách dynamic `import()` cho `src/data/oxford3000.json` và `src/data/ielts4to6.json` trong `src/data/catalog.ts` / `vite.config.ts` (`manualChunks`) để tránh phình bundle khởi động ban đầu, giữ tốc độ mở PWA nhanh trên mạng di động.

### File dự kiến chạm
- `src/data/grade11.ts` (sửa lỗi chính tả nhỏ).
- `scripts/build-oxford3000.py` & `src/data/oxford3000.json` (bổ sung `exampleVi`, làm sạch nghĩa, sắp xếp lại `defaultOrder`).
- `src/data/ielts4to6.json` *(mới)* & `src/data/ielts4to6.ts` *(mới)*.
- `src/data/decks.ts`: thêm `IELTS_4_TO_6_TOPICS`, `buildIeltsStableId`.
- `src/data/catalog.ts`: tích hợp deck `ielts4to6` và hỗ trợ lazy-load chunk.
- `src/types/vocab.ts`: mở rộng `DeckId` hỗ trợ `'ielts4to6'`.
- `src/domain/deckHelpers.ts`: cập nhật `inferDeck` và filter theo chủ đề IELTS.
- `src/components/StudyView.tsx`, `src/components/VocabView.tsx`, `src/components/SettingsView.tsx`: hiển thị deck thứ 3 và hạn mức riêng cho `ielts4to6`.
- `src/hooks/useVocabStore.ts`: bỏ mặc định cứng `'grade11'`, tích hợp onboarding 1 bước.
- `src/components/OnboardingModal.tsx` *(mới)*.
- `tests/catalog.test.ts`: kiểm tra tính ổn định `cardId` của `oxford3000`, `quality_gate` dữ liệu mới, và không trùng lặp ID giữa 3 deck.

### Tiêu chí nghiệm thu (Acceptance Criteria)
- [ ] `oxford3000.json` đạt **100% có `exampleVi`**, giảm số mục nghĩa từ điển thô (`;` hoặc ≥ 4 dấu phẩy) xuống **0**.
- [ ] Toàn bộ `cardId` dạng `ox3k:<slug>` giữ nguyên 100% so với bản trước (verify bằng unit test snapshot/so khớp trong `tests/catalog.test.ts`).
- [ ] Bộ `ielts4to6` có **600–800 mục**, chia rõ 10–12 chủ đề IELTS, 100% có `ipa`, `exampleEn`, `exampleVi`.
- [ ] Người dùng mới thấy bước chọn mục tiêu 1 lần khi mở app; người dùng cũ không bị reset tiến trình hay bị ép đổi deck.
- [ ] Initial JS bundle tải lần đầu không bị tăng đột biến (nhờ lazy-load các file JSON lớn).

---

## 5. Phase 3 (Tuần 5–6): Làm giàu Thẻ theo chuẩn Lexical Resource & Hỗ trợ Custom Decks

### Mục tiêu
Nâng cấp chiều sâu từ vựng để trực tiếp phục vụ tiêu chí **Lexical Resource** ở IELTS Writing/Speaking (collocation, word form) và kỹ năng **Paraphrase** ở Reading, đồng thời cho phép người học **tự tạo Custom Decks** thay vì bị bó trong 2–3 deck cố định.

### A. Mở rộng mô hình thẻ (Backward-compatible)

Bổ sung các trường tùy chọn trên `CatalogCard`, `UserCustomCard`, `EffectiveCard`:

```ts
export type IeltsBandTarget = '4.5' | '5.0' | '5.5' | '6.0';

export interface LexicalEnrichment {
  collocations?: string[];   // 2–3 cụm từ thông dụng (vd: ["pose a threat", "tackle a threat"])
  synonyms?: string[];       // cặp paraphrase cho Reading/Writing (vd: ["mitigate", "alleviate", "ease"])
  wordFamily?: string[];     // họ từ chống lỗi Word Form (vd: ["economy (n)", "economic (adj)", "economical (adj)"])
  bandTarget?: IeltsBandTarget;
}
```

- Hiển thị gọn gàng ở mặt sau thẻ trong `StudyView.tsx` (các chip/mục có thể thu gọn để không rối màn hình điện thoại).
- Cho phép người dùng thêm/sửa các trường này trong `WordModal.tsx`.

### B. Thiết kế lưu trữ, Drizzle Migration & Đồng bộ Cloud

1. **Với static catalog (`oxford3000`, `ielts4to6`, `grade11`):**
   - Giữ 100% phần enrichment ở client (trong JSON static catalog) → **không tốn dung lượng Neon Postgres**.
2. **Với thẻ người dùng tự thêm/sửa (`user_custom_cards`) & Custom Decks:**
   - **IndexedDB (`src/storage/db.ts`):** Nâng schema Dexie version mới (vd `this.version(2)`) thêm bảng `customDecks` (`id, updatedAt, isDeleted`) và giữ nguyên toàn bộ bảng hiện có.
   - **Neon Postgres (`server/db/schema.ts` + migration mới `drizzle/0003_ielts_enrichment.sql`):**
     - Thêm cột `metadata jsonb` (nullable/default `'{}'`) vào bảng `user_custom_cards` để lưu linh hoạt `collocations`, `synonyms`, `wordFamily`, `bandTarget` mà không cần ALTER bảng nhiều lần về sau.
     - Thêm bảng `user_decks` (id, userId, name, icon, description, dailyNewLimit, dailyReviewLimit, isDeleted, createdAt, updatedAt) cho **Custom Decks**.
     - Mở rộng `deck` của `user_custom_cards` chấp nhận cả deck built-in lẫn `customDeckId` (vì kiểu cột trong `server/db/schema.ts` hiện đã là `text`).
   - **Sync & Backup:**
     - Cập nhật `server/syncLogic.ts` (`mergeCustomCard` xử lý `metadata`, thêm `mergeCustomDeck`).
     - Cập nhật `src/storage/syncEngine.ts`, `api/sync.ts` và `src/storage/repository.ts` để đồng bộ delta cho `user_decks` và `metadata`.
     - Cập nhật `src/domain/backup.ts` (giữ khả năng import cả Backup v1, v2 cũ chưa có `metadata`/`customDecks` và bản mới).

### C. Tính năng Custom Decks

- Cho phép người dùng tạo, đổi tên, chọn icon/màu, đặt hạn mức `dailyNewLimit`/`dailyReviewLimit` và xóa (soft-delete để đồng bộ) các bộ từ riêng — ví dụ:
  - *Cambridge 16 — Reading*
  - *Writing Task 2 — Environment*
  - *Listening — Spelling Mistakes*
- Cập nhật `StudyView.tsx`, `VocabView.tsx`, `WordModal.tsx`, `BulkModal.tsx` để chọn deck linh hoạt thay vì hardcode 2 nút trên cùng (dùng thanh cuộn ngang hoặc bottom-sheet chọn deck).
- Thêm nút **"+ Tạo bộ từ mới"** ngay trong màn hình Kho từ / chọn deck.

### D. Chế độ luyện Paraphrase Match (tối ưu Reading)

- Thêm chế độ luyện nhanh **`paraphrase_match`** (từ các thẻ có trường `synonyms` trong deck `ielts4to6` và thẻ tùy chỉnh):
  - Hiển thị 1 câu hoặc từ mục tiêu → yêu cầu chọn/ghép **đúng cụm paraphrase đồng nghĩa** trong 4 phương án (gây nhiễu từ cùng chủ đề IELTS hoặc cùng loại từ).
  - Sau khi chọn, hiện giải thích nhanh sắc thái khác biệt hoặc câu ví dụ để người học hiểu cách đề Reading biến đổi từ vựng.
  - Có thể tích hợp vào `StudyView` hoặc mở như mini-game ôn nhanh từ màn hình chính.

### File dự kiến chạm
- `src/types/vocab.ts`: thêm `LexicalEnrichment`, `CustomDeck`, nới kiểu `DeckId` (phân biệt `BuiltInDeckId | string`).
- `src/data/ielts4to6.json` (và chọn lọc top từ B1/B2 trong `oxford3000`): bổ sung `collocations`, `synonyms`, `wordFamily`, `bandTarget`.
- `src/storage/db.ts`, `src/storage/repository.ts`, `src/storage/syncEngine.ts`.
- `server/db/schema.ts`, `server/syncLogic.ts`, `api/sync.ts`, `drizzle/0003_ielts_enrichment.sql` *(mới)*.
- `src/domain/backup.ts`, `src/domain/deckHelpers.ts`.
- `src/components/StudyView.tsx`, `src/components/VocabView.tsx`, `src/components/WordModal.tsx`, `src/components/BulkModal.tsx`, `src/components/DeckPickerModal.tsx` *(mới)*, `src/components/ParaphraseMatchView.tsx` *(mới)*.
- `tests/sync.test.ts`, `tests/backup.test.ts`, `tests/migration.test.ts`.

### Tiêu chí nghiệm thu (Acceptance Criteria)
- [ ] Thẻ có `collocations`, `synonyms`, `wordFamily`, `bandTarget` hiển thị rõ, gọn ở mặt sau `StudyView` và sửa được trong `WordModal`.
- [ ] Migration `drizzle/0003_ielts_enrichment.sql` chạy sạch (idempotent) trên DB cũ; Dexie nâng cấp giữ nguyên 100% dữ liệu v1/v2 hiện có.
- [ ] Người dùng tạo được Custom Deck, thêm/nhập từ vào đúng deck, đặt hạn mức học riêng và đồng bộ sang thiết bị thứ hai.
- [ ] Chế độ **Paraphrase Match** tạo được câu hỏi hợp lệ từ trường `synonyms` và hiển thị giải thích sau mỗi lượt.
- [ ] Import lại file Backup JSON v2 cũ (chưa có `metadata` và `customDecks`) hoạt động không lỗi.

---

## 6. Phase 4 (Tuần 7–8): Phát âm, Readiness Dashboard & Import Thông minh

### Mục tiêu
Hoàn thiện trải nghiệm nghe chuẩn hơn, cho người học thấy **mình đang cách band 6.0 bao xa**, và giảm ma sát khi nạp từ mới gặp trong quá trình giải đề Cambridge IELTS.

### A. Nâng cấp Phát âm (`src/domain/tts.ts`)
- Khi **online**: ưu tiên phát audio từ điển tự nhiên (hỗ trợ chọn giọng US/UK theo `settings.accent`), **cache nhẹ theo URL/LRU giới hạn dung lượng** trên thiết bị để phát lại tức thì mà không tốn băng thông lặp lại.
- Khi **offline hoặc audio lỗi**: fallback mượt sang **Web Speech API** hiện có (`en-US` / `en-GB`, tốc độ `1.0×` và `0.7×`).
- Hỗ trợ gợi ý chọn âm đọc theo **`pos`** để hạn chế đọc sai các từ đồng âm khác loại từ (*record, present, lead, object, increase*).
- Lưu ý: không bundle hàng nghìn file MP3 vào repo/app để giữ PWA nhẹ.

### B. IELTS 4.0 → 6.0 Readiness Dashboard
Bổ sung khu vực thống kê trực quan (trong `SettingsView.tsx` hoặc modal/tab riêng mở từ Header/Stats):
- **Tiến độ `Mastered` (`interval ≥ 21 ngày`) theo từng nấc:**
  - *A1–A2 Foundation* (mục tiêu nền tảng band 4.0–4.5)
  - *B1 Core* (mục tiêu band 5.0)
  - *B2 Academic* (mục tiêu band 5.5–6.0)
  - *IELTS Topics & Collocations* (từ bộ `ielts4to6`)
- **Spelling Accuracy (7 ngày / 30 ngày):** Tính từ lịch sử `ReviewLog` của chế độ `dictation` / `cloze`, kèm danh sách **"Top từ hay gõ sai"** để ôn nhanh hoặc đưa vào Custom Deck.
- **True Retention 7d / 30d** (tận dụng hàm `computeRetention` sẵn có trong `src/domain/stats.ts`) + **khuyến nghị hành động cụ thể**:
  - Nếu `True Retention < 85%` → gợi ý tăng `desiredRetention` hoặc giảm `dailyNewLimit`.
  - Nếu `Spelling Accuracy < 75%` → gợi ý chuyển sang chế độ `dictation` / `mixed_smart`.
  - Nếu `A1–A2` chưa xong nhưng đang học nhiều `B2` → gợi ý hoàn thành nền `A1–A2` và `B1` trước.

### C. Import thông minh (`src/components/BulkModal.tsx`)
- Hỗ trợ dán linh hoạt nhiều định dạng:
  - Định dạng hiện tại: `từ | phiên âm | nghĩa | ví dụ`
  - **Quizlet / TSV / CSV** (tách bằng tab `\t` hoặc dấu phẩy `,` có xử lý ngoặc kép).
- **Auto-fill từ catalog offline:** Khi người dùng chỉ dán danh sách từ tiếng Anh gặp trong đề Cambridge (mỗi dòng 1 từ, vd: *alleviate*, *deteriorate*, *urbanization*), app tự động tra cứu trong `STATIC_CATALOG` (`oxford3000`, `ielts4to6`, `grade11`) để điền sẵn `pos`, `ipa`, `meaning`, `exampleEn`, `exampleVi`, `collocations`, và cho người dùng **xem trước + tick chọn** trước khi nhập vào Custom Deck.

### File dự kiến chạm
- `src/domain/tts.ts` & `src/components/SettingsView.tsx` (tùy chọn ưu tiên audio online/offline, nút xóa cache audio).
- `src/domain/stats.ts`: thêm tính toán tiến độ theo tier (`A1-A2`, `B1`, `B2`, `ielts4to6`), `computeSpellingAccuracy`, danh sách từ hay gõ sai & rule khuyến nghị.
- `src/components/ReadinessDashboard.tsx` *(mới)* (hoặc mở rộng trong `src/components/SettingsView.tsx`).
- `src/domain/importParser.ts` *(mới)*: parser CSV/TSV/Quizlet + auto-fill đối chiếu `STATIC_CATALOG`.
- `src/components/BulkModal.tsx`: thêm bước xem trước (preview table) và chọn Custom Deck đích.
- `tests/stats.test.ts` *(mới)*, `tests/import-parser.test.ts` *(mới)*.

### Tiêu chí nghiệm thu (Acceptance Criteria)
- [ ] Audio tự nhiên phát được khi online, fallback về Web Speech API tức thì khi mất mạng (không treo UI).
- [ ] Readiness Dashboard hiển thị chính xác tỷ lệ `Mastered` theo 4 nấc, `Spelling Accuracy`, `True Retention` và đưa ra khuyến nghị đúng rule.
- [ ] Import được file/text từ Quizlet/TSV/CSV và tự động điền thông tin từ catalog offline cho danh sách chỉ có từ tiếng Anh.

---

## 7. Rủi ro Kỹ thuật, Bảo toàn Dữ liệu & Kế hoạch Kiểm thử

### Rủi ro chính & Cách kiểm soát

| Rủi ro | Mức độ | Biện pháp giảm thiểu |
| :--- | :--- | :--- |
| Mất tiến trình FSRS của người dùng cũ khi sắp xếp lại `oxford3000.json` | **Cao** | Chỉ thay đổi `defaultOrder`; **cấm đổi `cardId` (`ox3k:<slug>`)**. Có test kiểm tra diff `cardId` trước/sau build. |
| Lỗi đồng bộ hoặc lệch schema giữa Client (IndexedDB) và Server (Neon) | **Cao** | Dùng cột `metadata jsonb` optional + bảng `user_decks` với migration `drizzle/0003_ielts_enrichment.sql` idempotent; client luôn tolerate field thiếu. |
| Phình bundle JS làm chậm mở PWA trên 4G | **Trung bình** | Lazy-load (`import()`) cho `oxford3000.json` và `ielts4to6.json`; không đóng gói audio MP3 vào bundle. |
| Gây phiền toái cho học sinh lớp 11 đang dùng deck `Tiếng Anh 11` | **Trung bình** | Giữ nguyên deck `grade11`, chỉ sửa lỗi chính tả nhỏ; onboarding chỉ hỏi người dùng mới, không đổi deck của người dùng hiện tại. |
| Chấm gõ chính tả quá khắt khe làm tụt động lực người band 4.0 | **Trung bình** | Chấp nhận biến thể US/UK, hiển thị diff rõ ký tự sai, và **gợi ý** nút 1–4 thay vì tự động phạt cứng. |
| Phình dung lượng Neon Free Tier | **Thấp** | Toàn bộ nội dung enrichment của catalog tĩnh vẫn nằm ở client; DB chỉ lưu `user_decks` và `metadata` của thẻ do người dùng tự tạo/sửa. |

### Kế hoạch Kiểm thử

1. **Kiểm tra tự động sau mỗi Phase:**
   - `npm run typecheck` (kiểm tra cả `tsconfig.json` lẫn `tsconfig.api.json`).
   - `npm test` (chạy Vitest cho `study-modes`, `catalog`, `sm2-and-streak`, `hardcore-streak`, `study-queue`, `sync`, `backup`, `migration`, `stats`, `import-parser`).
   - `npm run build` (xác nhận bundle size và lazy-load chunks hợp lý).
2. **Kiểm thử thủ công trên thiết bị thật (PWA Mobile):**
   - Kiểm tra bàn phím ảo iOS Safari / Android Chrome khi gõ ở chế độ `dictation` / `cloze` / `vi_to_en` (không bị che nút nộp bài, không tự sửa chính tả).
   - Kiểm tra chế độ **offline** (bật Airplane Mode): học, gõ đáp án, chấm FSRS, fallback TTS, sau đó bật mạng lại để verify đồng bộ Cloud.
   - Kiểm tra luồng nâng cấp từ bản cũ (backup v2 cũ → import vào bản mới → verify giữ nguyên streak, progress, custom cards).

---

## 8. Chỉ số Đo lường Thành công (Success Metrics)

### Chất lượng dữ liệu (sau Phase 2 & 3)
- Tỷ lệ `exampleVi` đầy đủ trong `oxford3000.json`: **2.4% → 100%**.
- Số mục nghĩa tiếng Việt dạng đổ từ điển thô (`;` hoặc ≥ 4 dấu phẩy): **379 → 0**.
- Độ phủ bộ `ielts4to6`: **600–800 mục**, 100% có `ipa`, `exampleEn`, `exampleVi`, `collocations`, và tối thiểu 60% có `synonyms` / `wordFamily`.
- Số `cardId` cũ bị mất sau nâng cấp dữ liệu: **0**.

### Hiệu năng & Độ ổn định ứng dụng
- Bundle khởi động ban đầu (chưa gồm chunk catalog lazy-load): giữ nhẹ để load mượt trên 4G.
- Tỷ lệ lỗi migration / sync / import backup cũ: **0%** trên bộ test tích hợp.
- Tỷ lệ pass `npm test` & `npm run typecheck`: **100%**.

### Hiệu quả học tập cho người dùng 4.0 → 6.0
- Người dùng duy trì **True Retention 30 ngày** ở mức **85–92%**.
- **Spelling Accuracy** (trên chế độ `dictation` / `cloze`) cải thiện rõ rệt sau 4–6 tuần sử dụng (mục tiêu **≥ 85%** cho nhóm từ `interval ≥ 21 ngày`).
- Giảm thời gian tự nạp danh sách 20 từ từ đề Cambridge IELTS xuống dưới **30 giây** nhờ Import thông minh + auto-fill.
