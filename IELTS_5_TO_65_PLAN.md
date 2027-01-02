# Kế hoạch Học tập & Nâng cấp VocabFlow — Lộ trình IELTS 5.0 → 6.5 (R/L 6.5 · W 6.0 · S 5.0)

> **Trạng thái:** Kế hoạch vận hành học tập & Roadmap nâng cấp sản phẩm  
> **Hồ sơ học sinh mục tiêu:** Nguyễn Anh Tuấn (Báo cáo khóa Core 242 — ngày 30/11/2026)  
> **Điểm hiện tại:** Overall **5.0** — Listening **4.5** · Reading **5.0** · Writing **5.0** · Speaking **4.5** *(thiếu BTVN 7/35 buổi)*  
> **Mục tiêu 6 tháng (24 tuần):** **Reading 6.5 · Listening 6.5 · Writing 6.0 · Speaking 5.0** *(Overall **6.0**)*

---

## 1. Tổng quan & Đánh giá Mức độ Đáp ứng Hiện tại (Executive Summary)

VocabFlow hiện được thiết kế vững chắc cho chặng **IELTS 4.0 → 6.0** với kiến trúc **local-first (`Dexie`)**, **FSRS v6 (`ts-fsrs`)**, **Hardcore Streak** (chống học đối phó), **Weekly IELTS Goal** (`6đ/tuần`, cap `3đ/ngày`), và bộ công cụ luyện 4 kỹ năng có AI phản hồi.

### Bảng đối chiếu khoảng cách (Gap) & mức đáp ứng hiện tại của VocabFlow

| Mảng / Kỹ năng | Hiện tại | Điểm yếu chính (theo báo cáo giáo viên) | Aim 6 tháng | Gap | Mức đáp ứng của app | Kiểm toán thực tế trong codebase |
| :--- | :---: | :--- | :---: | :---: | :---: | :--- |
| **Từ vựng & Kỷ luật học** | Thiếu BTVN 7/35 buổi (20%) | Hay quên bài tập, cần duy trì đều mỗi ngày | Duy trì 24 tuần | Rất quan trọng | **~90%** | `src/data/oxford3000.json` (**3.446 từ**: A1–A2 `1.821`, B1 `853`, B2 `772`) + `src/data/ielts4to6.json` (**682 mục**: 495 band 5.5, 155 band 6.0; 100% có `collocations` & `synonyms`, 319 có `wordFamily`). Có `Hardcore Streak`, `Weekly IELTS 6đ/tuần`, `ExamPlannerCard.tsx`, Push Reminder, `PersonalSentenceBox.tsx`. |
| **Speaking** | **4.5** *(giữ vững)* | Part 2 & 3 ngắt quãng, bí ý, chưa quen lập dàn ý 1 phút | **5.0** | **+0.5** | **~85–90%** | `src/data/speakingCueCards.json` (**24 Cue Cards** + **72 câu Part 3**, 96 audio tĩnh). `SpeakingView.tsx` có 2 chế độ: *Nói 3 lượt (2:30→2:00→1:30)* và *Thi thử (1p dàn ý + 2p nói + Part 3)*, AI chấm audio (`api/speaking-feedback.ts`), `ShadowingBar.tsx`, tải file ghi âm gửi thầy cô. |
| **Writing** | **5.0** *(+0.2)* | Ý chưa liên kết chặt, còn lỗi từ loại, cần ôn chủ động/bị động & tự soát lỗi | **6.0** | **+1.0** | **~70–75%** | `src/data/writingTask2.json` (**105 drills**: `connector` 35 / `avoid_repeat` 35 / `sentence_build` 35), `src/data/writingTask1.json` (**30 drills**: `line` 11 / `bar` 12 / `table` 7), `src/data/writingGuided.json` (**25 đề**), `src/data/writingParagraphs.json` (**18 đề** PEEL/Overview nhưng chỉ **60–95 từ**), `lexicalDrill.ts` (`word_form`), AI chấm (`api/writing-feedback.ts`, `MAX_WRITING_CHARS = 1500`) & Portfolio revision. **Thiếu Full Essay (150–250+ từ), Pie/Process/Map/Mixed, và Error Hunt.** |
| **Reading** | **5.0** *(+0.5)* | Yếu T/F/NG, **Matching Information**, đặc biệt **Passage 3** & chia thời gian | **6.5** | **+1.5** | **~55–60%** | `src/data/readingPassages.json` (**36 micro-passages**, 111–135 từ, TB 122 từ; **144 câu**: `tfng` 72, `gap_fill` 36, `heading_match` 17, `mcq_detail` 19; chỉ **12 đoạn band 6.0**). `src/data/readingSentences.json` (**40 câu** phân tích câu dài/quy chiếu), `ParaphraseMatchView.tsx`. **Thiếu Passage dài 550–850 từ, Matching Information, Yes/No/Not Given, Summary Bank, band 6.5.** |
| **Listening** | **4.5** *(+1.0)* | Chậm ở Part 3, Part 4 khi gặp từ đồng nghĩa và **đoạn nói dài** | **6.5** | **+2.0** | **~35–40%** | `src/data/listeningDistractors.json` (**45 câu** bẫy Distractor: Part 3 `27`, Part 4 `18`; dài **42–67 từ**, 1–3 lượt nói; chỉ **7 câu band 6.0**). Dictation từ đơn ở `StudyView.tsx`. **Thiếu đoạn nghe dài 5–7 phút, Part 4 Note Completion, Part 3 Matching, Part 2 Map Labelling, band 6.5.** |

### Tóm tắt 2 phần trong tài liệu này

- **PHẦN I — Hướng A (Lộ trình học 6 tháng cho Tuấn):** Khung học tập 24 tuần, phân bổ lịch Thứ 2 → Chủ Nhật, checklist nghiệm thu tối Chủ Nhật và chiến lược thuê gia sư có chọn lọc (*Hybrid Coach*) ở đúng điểm nghẽn.
- **PHẦN II — Kiến trúc Hybrid A + B & Lộ trình triển khai 2 Giai đoạn:**
  - **Giữ lõi học ngắn hằng ngày (30–40 phút/ngày trên mobile):** Vocab FSRS + Micro-drills 4 kỹ năng giúp học sinh mở app là có việc cụ thể, dễ duy trì Streak.
  - **Kết hợp App điều phối + Sách Cambridge chính hãng** cho các bài dài nâng band & bài không hợp mobile *(chủ động không nhồi Reading dài 550–850w, Listening dài bằng TTS, hay gõ Full Essay vào app)* qua 2 chế độ: **Chụp ảnh nộp bài** và **Phiếu trả lời tương tác (Answer-Key DB)**.
  - **Triển khai tuần tự 2 Giai đoạn:** *(1)* Kiểm toán học thuật & chuẩn hóa dữ liệu app hiện tại bằng nguồn mở uy tín; *(2)* Mở rộng theo mục tiêu mới (tách **Luồng 2A làm ngay** và **Luồng 2B số hóa DB đáp án sách cuốn chiếu** khi bạn gửi tư liệu).

---

# PHẦN I — HƯỚNG A: KẾ HOẠCH VẬN HÀNH 6 THÁNG TRÊN APP HIỆN TẠI

## A.1. Thiết lập VocabFlow ngay ngày đầu (15 phút)

1. **Cấu hình `ExamPlannerCard.tsx`:**
   - Chọn ngày thi cách đúng **6 tháng (180 ngày)**.
   - Giai đoạn 1 (Tháng 1–2): chọn phạm vi **`ielts_only`** (682 từ `ielts4to6`), hạn mức **12–15 từ mới/ngày** để kịp ăn sâu trước khi chuyển sang `ielts_full` (bổ sung `oxford3000` tầng B1–B2) từ Tháng 3.
2. **Chế độ học & thói quen câu ví dụ:**
   - Bật chế độ **`mixed_smart`** (tự xoay vòng `flashcard` → `cloze`/`dictation` → `vi_to_en` theo lịch FSRS v6).
   - Bật **Push Reminder** vào **1 khung giờ cố định mỗi tối** (khuyến nghị 20:00 hoặc 20:30, trước giờ ngủ ≥ 90 phút).
   - Quy định viết **5 câu cá nhân/ngày** ngay trong `PersonalSentenceBox.tsx` với 5 từ trọng tâm (khớp đúng lời dặn của thầy cô: *"Học 5 từ mới theo chủ đề, đặt câu với mỗi từ"*).
3. **Tạo sẵn 2 Custom Deck hứng lỗi sai từ Cambridge:**
   - `Cam Reading — Paraphrases`: lưu cặp từ đề bài ↔ từ trong bài đọc mỗi khi sai hoặc ngập ngừng.
   - `Cam Listening — Spelling & Traps`: lưu từ nghe nhầm, sai chính tả (Part 1 & Part 4), hoặc bẫy `pivotPhrase`.
4. **Luật nghiệm thu cuối tuần & 3 mức thưởng độc lập (từ `v2.7.3` — trị bệnh thiếu BTVN 7/35 buổi):**
   - **21:00 tối Chủ Nhật hằng tuần**, Tuấn xuất **Coach Snapshot** gửi người kèm/phụ huynh với **3 đường ray thưởng tách biệt 100% (không cộng chéo)**:
     - **Mức 1 — 🔥 Streak ngày (Từ vựng FSRS):** Ôn FSRS + 5 câu/ngày → mốc thưởng **30 ngày Streak** *(Combo Khiên hỗ trợ bảo vệ ngày bận)*.
     - **Mức 2 — ⭐ Sao tuần (Luyện App hằng ngày):** **Chỉ tính bài ngắn trong app** đạt tối thiểu **`6/6 điểm/tuần`** *(tối đa 3đ/ngày, không cày dồn)* → **+1 ⭐ Sao cộng dồn** + Chuỗi tuần App.
     - **Mức 3 — 🏆 Cúp tuần (Thử thách Đề thật: Sách Cam + Full Writing giấy):** **Tách riêng khỏi vòng `6đ` App**; tự tính mục tiêu theo lộ trình 6 tháng (**GĐ 1: `2 bài/tuần`** · **GĐ 2: `3 bài/tuần`** · **GĐ 3: `4 bài/tuần`**), mỗi bài hợp lệ đạt **tối thiểu `≥ 30 phút`** → **+1 🏆 Cúp cộng dồn** + Chuỗi tuần Cúp.
   - Kèm thống kê `ReadingProgressCard` / `ParagraphWriteView` + danh sách bài Đề thật đã hoàn thành trong tuần.

---

## A.2. Lộ trình 3 giai đoạn (24 tuần · 5 buổi chính 1 skill/buổi · 2 ngày ôn từ nhẹ · ~9–11 giờ/tuần)

> **Nguyên tắc chống quá tải:** Không ép cày đề dài 7/7 ngày. Duy trì **5 buổi chính/tuần (mỗi buổi 1 kỹ năng, 1,5–2 giờ)** + **2 ngày nhẹ (15–20 phút chỉ ôn thẻ FSRS đến hạn, nghỉ đề dài)** để giữ kỷ luật bền vững qua 24 tuần.  
> **Bộ sách lõi 4 cuốn:** **`Cambridge 18–21` (16 đề)** là vừa khít lộ trình 6 tháng (tiết kiệm chi phí & công số hóa); **`Cambridge 16–17`** chỉ dùng làm gói dự phòng nếu học viên làm hết sớm.

### Giai đoạn 1 (Tháng 1–2 | Tuần 1–8): Xây nền & Vá lỗ hổng cốt lõi

> **Tỷ trọng:** **70% VocabFlow · 30% Tài liệu ngoài (`Cambridge 18` — bộ lõi 4 cuốn `Cam 18–21`)**  
> **Mục tiêu Cúp Đề thật (tự tính từ `v2.7.3`):** **`2 bài/tuần`** *(mỗi buổi tối thiểu `≥ 30 phút` — ghép 2 phần ngắn thành 1 block)*  
> **Mục tiêu đầu ra cuối Tháng 2:** Listening **5.5** *(~19–20/40)* · Reading **5.5** *(~20–21/40)* · Writing **5.5** · Speaking **5.0**

- **Từ vựng (25–30p/ngày trên VocabFlow):**
  - Hoàn tất **682 mục `ielts4to6`** (12 chủ đề IELTS + Task 1 + Linking + AWL).
  - Chỉ số cần giữ trên `ReadinessDashboard.tsx`: **True Retention ≥ 85%** và **Spelling Accuracy ≥ 80%**.
- **Listening (30–40p/buổi):**
  - *Trên VocabFlow:* Hoàn thành **72 câu Distractor** (`ListeningDistractorView.tsx`, 45 lõi + 27 mở rộng `v2.5`) trong các tuần đầu để hình thành phản xạ bắt cụm chuyển hướng (`pivotPhrase`) và né 3 bẫy `self_correction`, `speaker_disagreement`, `criteria_elimination`.
  - *Ngoài app (tính suất Cúp Đề thật ≥ 30p):* Làm **`Cambridge 18` ghép `Part 1 + Part 2`** (tổng ~30–35p kể cả nghe lại/soát lỗi) trên `Book Answer Sheet`.
  - **Quy trình bắt buộc 5 bước:** *(1) Nghe làm bài → (2) Nghe lại đoạn sai không xem chữ → (3) Mở transcript gạch chân paraphrase → (4) Đọc nhại (shadowing) 2 lượt → (5) Nạp từ sai/nghe trượt vào `Cam Listening — Spelling & Traps`.*
- **Reading (35–45p/buổi):**
  - *Trên VocabFlow:* Quét hết **36 Micro-passages** (ưu tiên lọc `tfng` và `heading_match`), **64 câu Sentence Lab** (`active_passive`, `nominalization`, quy chiếu `this/they/former-latter`), và **Paraphrase Match**.
  - *Ngoài app (tính suất Cúp Đề thật ≥ 30p, từ Tuần 3–5):* Làm ghép **`Passage 1 + Passage 2` của `Cambridge 18`** (~35–40p; chưa ép 60p full test; yêu cầu Tuấn giải thích được *dẫn chứng ở câu nào & vì sao các phương án khác sai*).
- **Writing (30–40p/buổi):**
  - *Trên VocabFlow:* Quét hết **105 Task 2 Drills** (`connector`, `avoid_repeat`, `sentence_build`) + **30 Task 1 Drills** + **60 câu `Writing Error Hunt`** + **Lexical Drill (`word_form`)** để sửa dứt điểm lỗi từ loại & liên kết yếu.
  - Viết **1–2 đoạn/tuần** trong `ParagraphWriteView.tsx` (12 đề Task 2 PEEL + 6 đề Task 1 Overview). Sau khi bấm **AI chấm**, bắt buộc viết **Revision 2** trong Portfolio để sửa triệt để lỗi AI chỉ ra.
- **Speaking (15–20p/buổi · Thứ 7 nhẹ):**
  - *Trên VocabFlow:* Hoàn thành **12/24 Cue Cards**. Tuần 1–4 ưu tiên chế độ **Nói 3 lượt (2:30 → 2:00 → 1:30)** để bỏ tật ngắt quãng; Tuần 5–8 chuyển sang chế độ **Thi thử (1p dàn ý + 2p nói + 3 câu Part 3)** kèm AI chấm audio và nghe lại bản ghi âm.

---

### Giai đoạn 2 (Tháng 3–4 | Tuần 9–16): Lên bài dài & Xử lý dạng bài khó

> **Tỷ trọng:** **35% VocabFlow · 65% `Cambridge 18` (phần còn lại) + `Cambridge 19` + Full Essay giấy**  
> **Mục tiêu Cúp Đề thật (tự tính từ `v2.7.3`):** **`3 bài/tuần`** *(mỗi buổi tối thiểu `≥ 30 phút` — gồm bài Cam + Full Writing giấy)*  
> **Mục tiêu đầu ra cuối Tháng 4:** Listening **6.0** *(~23–25/40)* · Reading **6.0** *(~24–26/40)* · Writing **5.5–6.0** · Speaking **5.0**

- **Từ vựng (20p/ngày trên VocabFlow):**
  - Bật **`Target Band 6.5`** (nạp **270 mục `ielts6to65`**) & chuyển `ExamPlannerCard.tsx` sang **`ielts_full`** (bổ sung **Oxford 3000 tầng B1–B2**, ưu tiên 772 từ B2) + ôn đều 2 Custom Decks Cambridge.
- **Listening (35–45p/buổi — trọng tâm nhảy band):**
  - **Chiến thuật phân bổ điểm số để chạm 6.0 → 6.5:** Part 1 (**8–9/10**) + Part 2 (**7–8/10**) + Part 4 (**6/10**) + Part 3 (**4–5/10**) = **25–28/40**.
  - Làm **`Cambridge 18` phần còn lại (`Part 3 + Part 4`)**, rồi chuyển sang trọn bộ **`Cambridge 19`** (30–40p/buổi trên `Book Answer Sheet`).
  - **Rèn chuyên đề Part 4 Note Completion (5–7 phút liên tục):** đọc trước 10 chỗ trống trong 45s, đánh dấu *loại từ cần điền (N/V/Adj/số)*, bắt **signpost words** (*however, moving on to, another key factor, in addition to...*) để không bị trôi mạch.
  - Bổ sung luyện riêng **Map/Plan Labelling (Part 2)** và **Matching (Part 3)** từ bộ chuyên đề.
- **Reading (45–60p/buổi):**
  - Hoàn tất **`Passage 3` của `Cambridge 18`** (ghép kèm câu phức `Sentence Lab` / phân tích lỗi để đạt ≥ 30–40p) rồi chuyển hoàn toàn sang **Passage dài (750–900 từ)** trong **`Cambridge 19`**, bấm đồng hồ **20 phút/Passage** (ghép `P2 + P3` = 40p hoặc 3 bài).
  - **Tuần 9–12 — Chuyên đề 3 phần yếu nhất của Tuấn:**
    1. **Matching Information:** làm sau cùng (sau khi đã scan chi tiết làm Gap-fill/T/F/NG) để tiết kiệm thời gian và đã nắm sơ đồ bài đọc.
    2. **Yes/No/Not Given:** rèn phân biệt quan điểm tác giả (`claim/view`) và từ cực đoan (`all, only, never, most`).
    3. **Passage 3:** tập đọc kỹ câu phức/nhiều mệnh đề quan hệ, không cố hiểu 100% từ hiếm.
  - Sau mỗi bài bấm nút **Vá lỗi ngay trên app** (từ `v2.7.3`) & đẩy tối thiểu 5–8 cặp paraphrase mới thẳng vào `Cam Reading — Paraphrases`.
- **Writing (45–60p/buổi — tính suất Cúp Đề thật):**
  - Chuyển sang viết **Full Task 2 (250–280 từ, 40 phút)** và **Full Task 1 (150–180 từ, 20 phút)** trên giấy hoặc Google Docs *(tắt spellcheck/autocorrect)* → chụp **`Photo Proof`** nộp vào app.
  - Bổ sung học các dạng biểu đồ app chưa có: **Pie chart, Process, Map, Mixed charts**.
  - **Checklist 5 phút cuối bắt buộc tự soát 4 lỗi cố hữu của Tuấn:**
    1. Lỗi từ loại (`N / V / Adj / Adv`).
    2. Chia động từ S–V và thì.
    3. Thể chủ động / bị động.
    4. Lặp từ & thiếu từ nối giữa các câu/đoạn.
  - Duy trì `LexicalDrillView` chế độ `word_form` & `Writing Error Hunt` trên VocabFlow.
- **Speaking (20p/buổi · Thứ 7 nhẹ):**
  - Hoàn thành **12 Cue Cards còn lại** trên VocabFlow ở chế độ **Thi thử (1p dàn ý + Part 2 + Part 3)** kèm AI chấm. Mục tiêu giữ vững **5.0–5.5** (không dồn quá nhiều thời gian ở đây để ưu tiên L/R/W).

---

### Giai đoạn 3 (Tháng 5–6 | Tuần 17–24): Full Test áp lực thời gian & Chốt điểm

> **Tỷ trọng:** **20% VocabFlow · 80% Full Mock Test (`Cambridge 20–21` — 8 Full Test nguyên vẹn mới nhất)**  
> **Mục tiêu Cúp Đề thật (tự tính từ `v2.7.3`):** **`4 bài/tuần`** *(2 Full Test L+R 90p + 2 Full Writing 60p)*  
> **Mục tiêu đầu ra cuối Tháng 6:** Listening **6.5** *(26–29/40)* · Reading **6.5** *(27–29/40)* · Writing **6.0** · Speaking **5.0+**

- **Lịch tuần chuẩn (Tuần 17–22 — giữ nhịp 5 buổi chính + 2 ngày nhẹ):**
  - **2 buổi Full Test L + R liền mạch (90 phút không nghỉ — tính 2 suất Cúp):** Reading chia giờ nghiêm ngặt **15p (P1) – 20p (P2) – 25p (P3)**; không cố nán lại câu khó quá 90 giây.
  - **2 buổi Full Writing 60 phút (tính 2 suất Cúp):** viết liền mạch Task 1 (20p) + Task 2 (40p) trên giấy nộp `Photo Proof`, rèn sức bền và kiểm soát thời gian.
  - **1 buổi "mổ xẻ đề" sâu (60p) + Vá lỗi trên app:** ghi bảng thống kê mọi câu sai theo nguyên nhân gốc (*thiếu từ vựng / trượt paraphrase / sập bẫy distractor / hết giờ / sai chính tả*), bấm **Vá lỗi ngay trên app**. **Bước này mới là đòn bẩy kéo từ 6.0 lên 6.5.**
  - **Thứ 7 nhẹ (20p):** Speaking Mock chủ đề khó (*Technology, Environment, Economy, Society*) + ôn từ FSRS.
- **2 tuần cuối trước thi (Tuần 23–24):**
  - Chỉnh **`dailyNewLimit = 0`** trên VocabFlow; chỉ ôn thẻ đến hạn (FSRS due) và 2 Custom Decks lỗi sai.
  - Làm **2 đề Full Test chuẩn giờ thi thật (9:00 sáng)**, không nhồi kiến thức mới, giữ giấc ngủ và tâm lý ổn định.

---

## A.3. Thời khóa biểu mẫu 1 tuần & Checklist nghiệm thu cuối tuần

### Thời khóa biểu mẫu (5 buổi chính 1 skill/buổi + 2 ngày nhẹ · ~9–11 giờ/tuần)

> **Lưu ý:** Ký hiệu **`🏆`** đánh dấu các buổi **Đề thật `≥ 30 phút`** được tính vào **Cúp tuần** (*GĐ 1: `2/2` · GĐ 2: `3/3` · GĐ 3: `4/4`*). Các buổi còn lại là nhịp luyện ngắn trên app (tích **`6/6đ` → `1 ⭐ Sao tuần`**) và ôn từ FSRS hằng ngày (giữ **`🔥 Streak`**).

| Ngày | Giai đoạn 1 (Tháng 1–2 · `🏆 2 bài`) | Giai đoạn 2 (Tháng 3–4 · `🏆 3 bài`) | Giai đoạn 3 (Tháng 5–6 · `🏆 4 bài`) |
| :--- | :--- | :--- | :--- |
| **Thứ 2** *(Listening)* | Từ vựng (`mixed_smart` + 5 câu) · App Listening Distractor ngắn | Từ vựng (B1–B2) · **`🏆` Cam 18 P3–4 / Cam 19 L (35p)** | Từ vựng (ôn due) · **`🏆` Full Test L+R #1 (90p, Cam 20)** |
| **Thứ 3** *(Reading)* | Từ vựng · App Micro-passage + Sentence Lab | Từ vựng · **`🏆` Cam 18 P3 / Cam 19 R (40–45p)** + Vá lỗi App | Từ vựng · **Mổ xẻ đề #1 (60p)** + Vá lỗi trên App |
| **Thứ 4** *(Writing)* | Từ vựng · App Writing Drills + Error Hunt + đoạn PEEL (Rev 2) | Từ vựng · **`🏆` Full Writing Task 2 + Task 1 giấy (60p, Photo Proof)** | Từ vựng · **`🏆` Full Writing 60p #1 (Photo Proof)** |
| **Thứ 5** *(Listening)* | Từ vựng · **`🏆` Cam 18 Listening Part 1+2 (30–35p)** | Từ vựng · App Listening Distractor 6.5 + Soát transcript | Từ vựng · **`🏆` Full Test L+R #2 (90p, Cam 21)** |
| **Thứ 6** *(Reading)* | Từ vựng · **`🏆` Cam 18 Reading Passage 1+2 (35–40p)** | Từ vựng · App Sentence Lab / Paraphrase 6.5 (chuyên đề yếu) | Từ vựng · **`🏆` Full Writing 60p #2 (Photo Proof)** |
| **Thứ 7** *(Ngày nhẹ · Speaking)* | Ôn từ FSRS (15p) · Speaking 2 Cue Cards (3 lượt, 20p) | Ôn từ FSRS (15p) · Speaking 1 đề Thi thử (20p) | Ôn từ FSRS (15p) · Speaking Mock chủ đề khó (20p) |
| **Chủ Nhật** *(Nghỉ đề dài)* | Chỉ ôn từ FSRS (15p) · **Xuất `Coach Snapshot` 21:00** | Chỉ ôn Custom Deck (15p) · **Xuất `Coach Snapshot` 21:00** | Chỉ ôn nhẹ từ Leech (15p) · **Xuất `Coach Snapshot` 21:00** |

### Checklist nghiệm thu tối Chủ Nhật (dành cho người kèm / phụ huynh)

- [ ] **Mức 1 — 🔥 Streak ngày (Từ vựng):** Còn sống (không đứt chuỗi; hướng mốc **30 ngày**)?
- [ ] **Mức 2 — ⭐ Sao tuần (Luyện App):** Đạt **`6/6 điểm`** *chỉ tính bài ngắn trong app* và chạm đủ 4 trụ L–S–R–W?
- [ ] **Mức 3 — 🏆 Cúp tuần (Đề thật ≥ 30p):** Đạt đủ **`2/2` (GĐ 1) · `3/3` (GĐ 2) · `4/4` (GĐ 3)** bài Sách Cam / Full Writing giấy?
- [ ] **True Retention 7 ngày** trên `ReadinessDashboard` đạt **≥ 85%**? (nếu thấp hơn → hạ `dailyNewLimit` xuống 10)
- [ ] **Spelling Accuracy 7 ngày** đạt **≥ 80%**? (nếu thấp hơn → làm bài tập "Top từ hay gõ sai")
- [ ] Đã nạp ít nhất **15–25 từ/cụm paraphrase mới** từ đề Cambridge vào Custom Deck?
- [ ] Đã viết và **sửa lại Revision 2** cho ít nhất 1 bài Writing trong tuần?

---

## A.4. Chiến lược thuê gia sư có chọn lọc (Hybrid Coach Model)

> **Kết luận thẳng thắn:** **KHÔNG cần thuê gia sư học full 6 tháng** (tốn chi phí mà không giải quyết được gốc rễ là giờ tự nghe/đọc của học sinh). Nên thuê theo mô hình **"bác sĩ chuyên khoa"** ở đúng điểm nghẽn sau khi qua cổng kỷ luật.

| Kỹ năng | Có cần gia sư? | Lý do thực tế với hồ sơ Tuấn | Phương án tối ưu chi phí |
| :--- | :---: | :--- | :--- |
| **Writing** *(5.0 → 6.0)* | **NÊN (Tháng 3–6)** | Tháng 1–2 dùng VocabFlow AI chấm đoạn là đủ. Nhưng từ Tháng 3 khi viết **Full Essay (250+ từ)** và **Map/Process**, học sinh khó tự phát hiện lỗi *lập luận hụt ý (Task Response)* và *lỗi ngữ pháp lặp hệ thống*. | Thuê **1 buổi chữa bài/tuần (60p)** hoặc **gói chấm chi tiết 2 bài/tuần** trong 3 tháng cuối (~12–16 Task 2 + ~12 Task 1). |
| **Reading** *(5.0 → 6.5)* | **Tùy chọn (4–6 buổi đầu Tháng 3)** | Nếu hết Tháng 2 Tuấn vẫn kẹt ở **Matching Information, Y/N/NG và Passage 3**, tự mò rất dễ mất 1–2 tháng sai phương pháp. | Chỉ cần **4–6 buổi chiến thuật 1-1** đầu Tháng 3 để chốt quy trình xử lý 3 dạng khó + chia giờ; sau đó tự cày Cambridge 18–21. |
| **Listening** *(4.5 → 6.5)* | **KHÔNG** *(trừ khi cuối Tháng 3 kẹt ≤ 5.0)* | Gia sư không nghe hộ được; nhảy +2.0 band bắt buộc đến từ **tự nghe sâu + soi transcript + dictation + nạp từ vựng** hằng ngày. | Tự cày theo lộ trình trên. Chỉ nhờ gia sư gỡ phương pháp 2–3 buổi nếu cuối Tháng 3 vẫn dưới **18/40**. |
| **Speaking** *(4.5 → 5.0)* | **KHÔNG học dài hạn** *(chỉ Mock cuối)* | Aim **5.0** khá nhẹ; VocabFlow (3 lượt + 1p dàn ý + AI chấm audio) hoàn toàn kéo được lên **5.0–5.5**. | Đăng ký **2–3 buổi Mock Test Speaking 1-1** ở Tháng 5–6 để làm quen áp lực đối diện giám khảo thật. |

### 2 quy tắc "sống còn" trước khi chi tiền gia sư

1. **Cổng kiểm tra kỷ luật 4 tuần đầu:** Vì Tuấn từng thiếu 7/35 buổi BTVN, **không thuê gia sư ngay Tháng 1 để "nhắc học"** (dễ tạo tâm lý ỷ lại vào giờ học với thầy/cô). Chỉ bắt đầu chi tiền gia sư ở Tháng 3 nếu 4 tuần đầu Tuấn giữ được đủ cả 3 chỉ số: **`🔥 Hardcore Streak`** + **`⭐ Sao tuần App (6đ)`** + **`🏆 Cúp tuần Đề thật`**.
2. **Nếu bạn không có thời gian soát bài mỗi tối Chủ Nhật:** Thứ cần thuê ở Tháng 1–2 không phải gia sư kiến thức giá cao, mà là **1 buổi check-in kỷ luật 20–30 phút/tuần** (trợ giảng/mentor giá mềm) chỉ để kiểm tra Streak, nghe thử 1 bản ghi âm Speaking, và xác nhận Tuấn đã làm đúng bài Cambridge.

---

# PHẦN II — KIẾN TRÚC HYBRID A + B & LỘ TRÌNH TRIỂN KHAI 2 GIAI ĐOẠN

> **Định hướng chốt:** *“App điều phối, rèn phản xạ ngắn & chấm bài — Sách Cambridge là nguồn đề dài chuẩn.”*  
> Thay vì nhồi toàn bộ đề dài vào điện thoại (làm phình repo/audio, kém trải nghiệm mobile và rất dễ lệch chuẩn học thuật), VocabFlow giữ vững thế mạnh **30–40 phút micro-learning mỗi ngày** và kết nối mượt mà với tài liệu chính hãng bên ngoài.

---

## B.1. Nguyên lý phân vai: Lõi 30–40p Mobile vs Tài liệu Sách chuẩn

### 1. Lõi học ngắn hằng ngày trên App (30–40 phút/ngày — Mobile-first)
Giữ nguyên và nâng chuẩn toàn bộ các bài luyện ngắn để học sinh **mở app mỗi ngày là biết ngay hôm nay cần làm gì**, hoàn thành gọn trên điện thoại và giữ Streak:
- **Từ vựng FSRS v6** (`mixed_smart` + `PersonalSentenceBox`): 15–20 phút/ngày.
- **Micro-drills 4 kỹ năng:** Reading micro-passages & Sentence Lab, Listening Distractors ngắn (1–3 lượt nói), Writing drills + đoạn ngắn PEEL/Overview + Error Hunt, Speaking 3 lượt / Exam Mode (1p dàn ý + Part 2 + Part 3): 15–20 phút/ngày.

### 2. Bài dài nâng band & bài không hợp mobile (Kết hợp App + Sách ngoài)
App vẫn là **trung tâm giao việc & theo dõi** duy nhất nhưng **giữ tách biệt lối vào UX** giữa bài ngắn trên điện thoại (30–40p/ngày) và buổi ngồi bàn mở sách (`≥ 30p/buổi`). Với mọi bài dài (Passage 1+2 / 2–3, full 60p Reading, Listening audio thật, Full Essay Writing), mục học trên app hiển thị rõ: *“Làm bài XX ở tài liệu YY”*, kèm 2 chế độ trả kết quả:
- **Chế độ 1 — Chụp ảnh nộp bài (`photo_proof` + Score Log):** Dùng cho **Writing Full Essay**, bài làm giấy, hoặc sách chưa có Answer-Key DB. Học sinh làm trên giấy/laptop → chụp ảnh bài làm + tự nhập điểm/số câu sai → tính vào báo cáo tuần và *(từ `v2.7.3`)* cộng suất **`🏆 Cúp tuần Đề thật`** riêng biệt (yêu cầu `≥ 30p/bài`, không tính đúp vào vòng `6đ` App).
- **Chế độ 2 — Phiếu trả lời tương tác (`answer_sheet` / Answer-Key DB):** Dùng cho các cuốn bạn mua chính hãng và chụp trang đáp án gửi lên. Học sinh đọc/nghe trực tiếp trên sách → bấm giờ & chọn `A/B/C/D`, `T/F/NG`, `Y/N/NG`, `Matching A–F`, điền từ ngay trên app → app chấm tự động, phân tích dạng câu còn yếu, đẩy từ vựng/paraphrase sai về **Custom FSRS Deck**, và *(từ `v2.7.3`)* mở nút **1 chạm "Vá lỗi ngay trên app"** nối ngược về đúng bài drill cần luyện.

### 3. Các hạng mục chủ động CẮT BỎ khỏi App (so với bản Hướng B cũ)
| Hạng mục cũ (đã cắt) | Lý do loại bỏ | Giải pháp thay thế trong Hybrid A + B |
| :--- | :--- | :--- |
| **Listening Part 3–4 dài bằng TTS** *(20–24 lectures + 16–20 dialogues)* | Ước tính thực tế **~45–55 MB** MP3 (kéo `public/audio` từ 49 MB lên ~100 MB+); TTS thiếu ngắt nghỉ, ngập ngừng, đổi giọng tự sửa ý & đa giọng Anh/Úc thật; bàn phím ảo mobile che mất ô Note Completion. | Luyện bằng **audio Cambridge chính hãng** + **Phiếu trả lời tương tác** trên app. |
| **Reading Long Passage 550–850 từ tự sinh & Mini-Exam 60p** | Rất dễ sai học thuật ở `T/F/NG`, `Y/N/NG`, `Matching Info` (sai tư duy loại trừ `NG`); không thể split-screen đọc song song trên màn hình điện thoại nhỏ. | Đọc trên **sách Cambridge giấy** (hoặc màn hình lớn) + **Đồng hồ & Phiếu trả lời trên app**. |
| **Gõ Full Essay 250–400 từ & SVG `Map / Process / Mixed` phức tạp** | Gõ bài dài trên bàn phím điện thoại rất chậm, khó tự nhìn tổng thể 4 đoạn; tự vẽ SVG phức tạp tốn công bảo trì và dễ lệch số liệu so với `visualSummary` AI chấm. | Viết **giấy / laptop** → **Chụp ảnh nộp bài** (+ AI chấm/gia sư soát định kỳ). Trong app chỉ giữ viết câu, viết đoạn & **Error Hunt**. |
| **Bảng DB chia sẻ coach realtime (`coach_share_tokens`)** | Thêm migration, token, thu hồi quyền, gánh bảo mật khi quy mô học sinh còn nhỏ. | Dùng **Coach Snapshot tuần** (xuất text Zalo/Messenger + ảnh PNG 1 chạm, 0 chi phí DB). |

### 4. Nguyên tắc kỹ thuật & kiểm chứng học thuật bắt buộc
- **Cổng kiểm định Cambridge:** Mọi thao tác tạo/sửa dữ liệu (`src/data/*`), số hóa đáp án sách, chỉnh prompt AI chấm (`server/*Feedback*`, `api/*feedback*`), hay script TTS đều **bắt buộc** đi qua skill [`.agents/skills/ielts-cambridge-audit/SKILL.md`](.agents/skills/ielts-cambridge-audit/SKILL.md) và rule [`AGENTS.md`](AGENTS.md). Khi phát hiện rủi ro lệch chuẩn (hoặc ảnh đáp án mờ), phải **dừng và cảnh báo ngay**.
- **Không lưu nội dung bản quyền:** Answer-Key DB chỉ lưu metadata, mã bài, dạng câu hỏi, đáp án chuẩn + biến thể, giới hạn từ, tag paraphrase/từ vựng và ghi chú giải thích ngắn. **Tuyệt đối cấm** commit toàn văn bài đọc, trang scan hay audio bản quyền vào repo.
- **Bảo toàn kiến trúc & dung lượng PWA:**
  - Giữ nguyên **100% `cardId`** cũ (`g11:...`, `ox3k:<slug>`, `ielts:<topic>:<slug>`, `custom:...`).
  - Mọi dataset mới bắt buộc **lazy-load** qua dynamic `import()` và kiểm tra `vite.config.ts` (`VitePWA` `globPatterns` hiện đang precache toàn bộ `**/*.js` — cần thêm `globIgnores` cho các chunk dữ liệu lớn khi mở rộng).
  - Mọi nguồn dữ liệu mở mới đều ghi rõ giấy phép trong [`ATTRIBUTION.md`](ATTRIBUTION.md).

---

## B.2. Tổng quan 2 Giai đoạn triển khai (Không bị nghẽn khi chờ tư liệu sách)

| Giai đoạn | Phụ thuộc tư liệu sách? | Mục tiêu cốt lõi | Đầu ra chính |
| :--- | :---: | :--- | :--- |
| **Giai đoạn 1:** Kiểm toán & Chuẩn hóa dữ liệu hiện có | **Không** *(làm ngay)* | Đảm bảo **100% lõi học ngắn 30–40p/ngày** hiện có trên app đạt chuẩn Cambridge; sửa/thay thế chỗ yếu hoặc sai bằng nguồn mở uy tín. | Báo cáo Audit 5 mảng + bộ dữ liệu đã làm sạch/giàu + `ATTRIBUTION.md` + bộ validator `reading / ielts4to6 / listening / writing`. |
| **Giai đoạn 2A:** Nâng cấp App & Micro-drill mới | **Không** *(làm ngay sau GĐ1)* | Biến app thành **Trung tâm giao bài & giám sát kỷ luật**, bổ sung micro-drill đúng điểm yếu Tuấn và mở trần từ vựng `6.0 → 6.5`. | `Study Assignments + Photo Proof`, `Coach Snapshot tuần`, `Writing Error Hunt` (60 câu), mở rộng nhẹ `Listening Distractors` & `Sentence Lab`, `ielts6to65` tinh gọn. |
| **Giai đoạn 2B:** Phiếu trả lời sách & DB đáp án | **Có** *(cuốn chiếu từng cuốn bạn mua)* | Kết nối trực tiếp sách Cambridge chính hãng vào app để làm bài dài chuẩn thi, chấm tự động và đẩy từ sai về FSRS. | `BookAnswerSheetView` + DB metadata đáp án trong `src/data/books/*.json` (nhập cuốn chiếu Đợt 1 → 2 → 3). |

---

## B.3. GIAI ĐOẠN 1 — Kiểm toán học thuật & Chuẩn hóa dữ liệu hiện có (bằng nguồn mở chuẩn)

### Mục tiêu
Rà soát toàn bộ dữ liệu ngắn hiện có trong `src/data/*` và prompt AI chấm trong `server/*Feedback*` theo đúng **Gate 1–4** của `ielts-cambridge-audit`. Phân loại từng mục thành 3 nhãn: **`Đạt chuẩn`** · **`Cần sửa`** · **`Cần thay/bổ sung bằng nguồn mở`**.

### Kế hoạch kiểm toán & làm giàu theo 5 mảng hiện có

1. **Reading (`src/data/readingPassages.json` — 36 bài / 144 câu & `src/data/readingSentences.json` — 40 câu):**
   - Kiểm tra toàn bộ **72 câu `tfng`**: loại bỏ hoặc viết lại các câu ranh giới `FALSE` vs `NOT GIVEN` mơ hồ, câu cần suy luận kiến thức ngoài bài, hoặc bẫy cực đoan gượng ép.
   - Kiểm tra `heading_match` (không trùng ý với đoạn khác), `gap_fill` (đáp án có mặt verbatim + đúng `wordLimit`), `mcq_detail` và tính chân thực của `paraphraseMap`.
   - Làm giàu `readingSentences.json` bằng **cấu trúc câu học thuật chuẩn từ nguồn mở** (vd: câu nguyên văn theo giấy phép CC BY-ND của *The Conversation* hoặc học liệu mở *OpenStax*, tuyệt đối tôn trọng điều khoản không chỉnh sửa nội dung ND; ghi nguồn vào `ATTRIBUTION.md`).
2. **Từ vựng (`src/data/ielts4to6.json` — 682 mục & `src/data/oxford3000Enrichment.json` — ~300 mục):**
   - Đối chiếu chéo với nguồn học thuật chuẩn: **Oxford 3000/5000 CEFR**, **Academic Word List (Coxhead)**, **NAWL**, **Pearson Academic Collocation List**, và **Wiktionary / `open-dict-data/ipa-dict`**.
   - Sửa các mục có POS/nghĩa Việt chưa sát ngữ cảnh học thuật, `collocations` chưa tự nhiên, `wordFamily` sai dạng từ; hiệu chỉnh lại `bandTarget` trung thực (không gán `6.0` cho từ A2–B1 dễ hoặc ngược lại).
   - **Bất biến:** giữ nguyên 100% `cardId`.
3. **Listening (`src/data/listeningDistractors.json` — 45 câu):**
   - Audit văn phong nói tự nhiên (sửa các lượt thoại bị viết kiểu văn Reading), tính hợp lý của bẫy `self_correction`, `speaker_disagreement`, `criteria_elimination`.
   - Kiểm tra đầy đủ `acceptedAnswers` (biến thể US/UK, số ít/nhiều, mạo từ tùy chọn, chữ số vs chữ viết).
   - Gắn nhãn minh bạch trong UI/tài liệu rằng đây là **drill phản xạ bẫy ngắn (TTS)** — không thay thế audio thi thật.
4. **Writing (`writingTask1.json`, `writingTask2.json`, `writingGuided.json`, `writingParagraphs.json`, `server/writingFeedback.ts`):**
   - Kiểm tra **100% khớp số liệu** giữa biểu đồ SVG Task 1 (11 line, 12 bar, 7 table) và dữ liệu/đáp án.
   - Rà soát các câu `connector` / `avoid_repeat` / `sentence_build` tránh trường hợp có >1 đáp án đúng nhưng bị chấm sai.
   - Hiệu chỉnh prompt chấm AI trong `server/writingFeedback.ts` theo đúng tiêu chí Cambridge Band `5.0–6.0` (ưu tiên collocation tự nhiên sạch lỗi, không ép từ C2 gượng gạo) và chuẩn hóa thống kê 4 nhóm lỗi cố hữu của Tuấn: **`word_form`**, **`active_passive`**, **`cohesion`**, **`grammar_accuracy`**.
5. **Speaking (`speakingCueCards.json` — 24 Cue Cards + 72 câu Part 3, `server/speakingFeedback.ts`):**
   - Kiểm tra tính tự nhiên của ngôn ngữ nói (tránh câu mẫu kiểu bài luận viết sẵn), độ phù hợp của đề gợi ý với Band `4.5–5.5`.
   - Hiệu chỉnh rubric phản hồi trong `server/speakingFeedback.ts` để ưu tiên phản xạ lưu loát, dàn ý 1 phút và từ nối cơ bản cho mục tiêu **5.0** của Tuấn.

### Đầu ra kỹ thuật Giai đoạn 1
- Báo cáo **Kiểm toán Học thuật Giai đoạn 1** (ghi rõ tổng số mục đạt / sửa / thay và mọi cảnh báo Gate 4).
- Cập nhật [`ATTRIBUTION.md`](ATTRIBUTION.md) cho mọi nguồn mở mới bổ sung.
- Hoàn thiện bộ script kiểm tra chất lượng tự động:
  - Nâng cấp `scripts/validate-reading.py` & `scripts/validate-ielts4to6.py`.
  - Bổ sung `scripts/validate-listening.py` & `scripts/validate-writing.py`.

### Tiêu chí nghiệm thu (Acceptance Criteria — Giai đoạn 1)
- [ ] **100%** các câu `tfng` trong `readingPassages.json` qua checklist `FALSE` vs `NOT GIVEN` không mơ hồ (mục rủi ro cao đã được báo cáo và xử lý).
- [ ] `ielts4to6.json` & `oxford3000Enrichment.json` đã đối chiếu chéo danh sách nguồn mở chuẩn; **0** `cardId` cũ bị thay đổi.
- [ ] **100%** biểu đồ Task 1 khớp số liệu tuyệt đối; prompt AI Writing & Speaking đã hiệu chỉnh theo Band 5.0–6.0 (không ép từ C2).
- [ ] `listeningDistractors.json` đã rà soát `acceptedAnswers` và văn nói; gắn rõ disclaimer TTS ngắn.
- [ ] `ATTRIBUTION.md`, toàn bộ script `validate-*.py`, `npm run typecheck` và `npm test` pass 100%.

---

## B.4. GIAI ĐOẠN 2 — Mở rộng theo mục tiêu R/L 6.5 · W 6.0 · S 5.0 (2 luồng 2A & 2B)

---

### Luồng 2A — Nâng cấp App & Micro-drill làm ngay (0 phụ thuộc tư liệu sách)

#### 1. Trung tâm Giao bài & Nộp bài ngoài (`Study Assignments & Photo Proof`)
Giải quyết yêu cầu *"mọi việc học sinh cần làm đều theo dõi được trên app"* và trị triệt để bệnh **thiếu BTVN 7/35 buổi**.
- **Domain mới (`src/domain/studyAssignments.ts`):** cấu trúc giao nhiệm vụ ngày/tuần gộp chung việc **trong app** lẫn **tài liệu ngoài**:
  - `id`, `title`, `skill` (`vocab | listening | reading | writing | speaking`), `targetMinutes`, `weekIndex` / `dueDate`.
  - `sourceType`: `'in_app' | 'external_book'` (kèm `bookRef`, vd: `"Cambridge 18 · Test 2 · Reading P1–P2"`).
  - `submissionMode`: `'in_app' | 'answer_sheet' | 'photo_proof'`.
  - `completion`: `{ completedAt, scoreText?, correctCount?, totalCount?, errorTags?, photoNote?, selfReflection? }`.
- **Nộp ảnh bài làm giấy (Photo Proof):**
  - Cho phép chụp/chọn ảnh bài làm giấy từ điện thoại → **nén client-side** (WebP/JPEG nhẹ, không đẩy ảnh gốc nặng vào Neon hay localStorage) → lưu thumbnail cục bộ + tùy chọn đính kèm/xuất khi gửi báo cáo tuần cho giáo viên/phụ huynh.
- **Kết nối động lực:**
  - *(Ở `v2.4` đã phát hành)*: hoàn thành bài ngoài tạm cộng vào `Weekly IELTS Goal` (cap `3đ/ngày`).
  - *(Nâng cấp ở `v2.7.3`)*: **tách độc lập 100%** để chống tính đúp — vòng `6đ/tuần` + **`⭐ Sao tuần`** **chỉ tính bài ngắn trong app**; toàn bộ bài sách Cambridge + Full Writing giấy (`≥ 30p/bài`) chuyển sang đường ray riêng **`🏆 Cúp tuần Đề thật`** (tự tính mục tiêu `2 / 3 / 4 bài/tuần` theo kế hoạch 6 tháng mặc định).

#### 2. Coach Snapshot tuần (Báo cáo giáo viên / phụ huynh — 0 chi phí DB)
- Tận dụng `computeWeeklyDigest` (`src/domain/weeklyDigest.ts`) & `WeeklyRecapCard.tsx`.
- Tạo `src/domain/coachExport.ts`: nút **"Xuất báo cáo tuần"** 1 chạm sinh:
  - **Bản text gọn chuẩn Zalo/Messenger** (copy 1 chạm): Tuần báo cáo, **3 mức thưởng độc lập** (`🔥 Streak ngày` · `⭐ Sao tuần App` · `🏆 Cúp tuần Đề thật`), số ngày học, **True Retention**, **Spelling Accuracy**, danh sách bài **sách ngoài / Full Writing đã hoàn thành**, và **Top 5 từ Leech / hay gõ sai**.
  - **Ảnh thẻ PNG summary** (render client-side canvas/SVG) gửi nhóm phụ huynh / giáo viên tối Chủ Nhật.

#### 3. Mở rộng Micro-drills hợp mobile (giữ nhịp 30–40p/ngày, nâng trần 6.0 → 6.5)
- **Writing Error Hunt (`src/data/writingErrorHunt.json`, `WritingErrorHuntView.tsx`):**
  - **60 câu ngắn** (1–2 câu/bài) gắn tag 4 lỗi cố hữu của Tuấn: `word_form` (20), `active_passive` (15), `cohesion` (15), `agreement_tense` (10).
  - Chạm đúng từ/cụm sai để sửa (trắc nghiệm hoặc tự gõ); mọi câu bắt buộc qua **audit Cambridge** để không từ chối cách sửa đúng khác.
- **Mở rộng nhẹ Listening Distractors & Sentence Lab:**
  - `listeningDistractors.json`: thêm **20–30 câu ngắn Band `6.0–6.5`** (tổng ~65–75 câu, chỉ tăng thêm **~3–4 MB** MP3 mono).
  - `readingSentences.json`: thêm **20–30 câu phức học thuật chuẩn Passage 3** (trích từ nguồn mở đã kiểm định trong GĐ1) luyện phân tích mệnh đề, `nominalization`, và quy chiếu `this/former/latter`.
- **Bộ từ tinh gọn `ielts6to65` (`src/data/ielts6to65.json`):**
  - **~250–300 mục chọn lọc** từ **AWL / NAWL / Pearson Academic Collocation List** tập trung khoảng hụt `6.0 → 6.5`: *Academic Hedging & Stance*, *Abstract Academic Nouns*, *Paraphrase Pairs P3/P4*.
  - `cardId` ổn định dạng **`ielts65:<topic>:<slug>`**, 100% có `ipa`, `meaning`, `exampleEn`, `exampleVi`, `collocations`, `synonyms`, `wordFamily`, `bandTarget: '6.5'`.
  - **Tránh phình repo audio:** dùng **Web Speech API / on-demand `/api/tts`** thay vì commit thêm ~20 MB MP3 tĩnh.
  - Bổ sung `targetBand?: '6.0' | '6.5'` trên `UserSettings` (mặc định `'6.0'`) để cập nhật nấc thứ 5 trên `ReadinessDashboard.tsx` và phạm vi `examPlanner.ts`.

---

### Luồng 2B — Phiếu trả lời tương tác & Số hóa DB đáp án sách (cuốn chiếu theo tiến độ mua sách)

#### 1. Engine Phiếu trả lời tương tác (`Book Answer Sheet`)
- **Domain & dữ liệu:**
  - `src/domain/bookAnswerSheet.ts` + `src/data/books/*.json` (lazy-load theo từng cuốn và loại trừ khỏi SW precache nếu cần qua `globIgnores` trong `vite.config.ts`).
  - **Schema metadata siêu nhẹ (0 bản quyền nội dung bài đọc/audio):**
    ```ts
    export interface BookAnswerKeyItem {
      questionNumber: number;
      questionType:
        | 'tfng' | 'ynng' | 'matching_info' | 'matching_features'
        | 'heading_match' | 'mcq' | 'gap_fill' | 'note_completion' | 'summary_bank';
      wordLimit?: string;          // vd: "ONE WORD ONLY"
      acceptedAnswers: string[];   // đã bung ký hiệu (the) / US-UK / chữ số-chữ
      paraphraseTag?: string;      // ghi chú ngắn cặp từ đề ↔ bài
      vocabToSave?: Array<{ word: string; meaningVi: string }>;
      noteVi?: string;             // giải thích ngắn tự biên soạn
    }

    export interface BookSectionSheet {
      bookId: string;              // vd: "cambridge-18"
      bookTitle: string;
      testNumber: number;
      skill: 'reading' | 'listening';
      sectionId: string;           // vd: "r-p1-p2", "r-full", "l-full"
      label: string;               // vd: "Reading Passage 1 + 2"
      recommendedMinutes: number;  // ≥ 30 để tính suất Cúp tuần (35 / 40 / 60 hoặc 30+10)
      items: BookAnswerKeyItem[];
    }
    ```
- **UX trên mobile (`src/components/BookAnswerSheetView.tsx` & `v2.7.3`):**
  - **Giữ tách biệt lối vào** khỏi 4 kỹ năng ngắn trên app; từ `v2.7.3` nâng thành thẻ **`Thử thách Đề thật (🏆 Cúp tuần)`** riêng biệt trên `PracticeHubView.tsx` (tách khỏi mục *Bổ trợ*).
  - Đồng hồ bấm giờ chuẩn thi (khối ghép ≥ 30–40p, Full Reading 60p có cảnh báo mốc, Full Listening 30p + 10p chuyển đáp án).
  - Giao diện danh sách câu gọn nhẹ, chọn nhanh `T/F/NG`, `Y/N/NG`, `A–F`, `A–D` hoặc ô điền từ; tự động lưu WIP tránh mất bài khi khóa màn hình.
  - Chấm điểm tự động tái sử dụng `areUsUkVariants` & `normalizeAnswer` (`src/domain/studyModes.ts`).
  - Màn kết quả: hiện **% đúng theo từng dạng bài** (`Matching Info`, `Y/N/NG`, `Part 4`, ...), nút **1 chạm lưu từ/paraphrase sai vào Custom FSRS Deck**, và *(từ `v2.7.3`)* nút **1 chạm "Vá lỗi ngay trên app"** điều hướng từ dạng câu yếu nhất sang đúng bài drill tương ứng (`Reading` / `Sentence Lab` / `Paraphrase Match 6.5` / `Listening Distractors Part 3–4` / `Dictation`).

#### 2. Quy trình số hóa cuốn chiếu theo đợt (4 cuốn lõi `Cam 18–21` + 2 cuốn dự phòng)
| Đợt | Version | Thời điểm dự kiến | Tài liệu | Cách phối hợp |
| :---: | :---: | :---: | :--- | :--- |
| **Đợt 1A** | `v2.7.1` | Tháng 1–2 | *Cambridge 18* *(4 đề lõi GĐ 1)* | Bạn chụp bảng đáp án + mục lục dạng bài → agent số hóa theo Checklist Mục 6 của `cambridge-standards.md`, dừng hỏi lại mọi chữ mờ. |
| **Đợt 1B** | `v2.7.2` | Tháng 3–4 | *Cambridge 19* *(hoàn tất 8 đề nền & bài dài)* | Bổ sung vào `src/data/books/` + kiểm tra chéo bằng `validate-books.py`. |
| **Nâng cấp UX/Cúp** | `v2.7.3` | Sau `v2.7.1` | *Không cần ảnh sách* | Tách 3 mức thưởng độc lập (**Streak · Sao · Cúp**), ngưỡng `≥ 30p/bài`, nút **Vá lỗi Cam→App**, lịch 5 buổi chính. |
| **Đợt 2** | `v2.8.1` | Tháng 5–6 | *Cambridge 20–21* *(8 Full Test mới nhất)* | Hoàn thiện bộ Full Mock Test 90p sát đề thi thật 2026–2027. |
| **Dự phòng** | `v2.8.2` | *Tùy chọn* | *Cambridge 16–17* | Chỉ số hóa thêm nếu học viên hoàn thành sớm hết 16 đề lõi Cam 18–21. |

> **Cam kết an toàn khi số hóa ảnh:** Mọi ký tự, số thứ tự câu, dấu ngoặc tùy chọn `(the)` hoặc phân biệt `FALSE` vs `NO` bị mờ/che khuất trên ảnh sẽ **bị dừng lại và liệt kê hỏi bạn xác nhận** — tuyệt đối không tự suy đoán đáp án chính thức.

### Tiêu chí nghiệm thu (Acceptance Criteria — Giai đoạn 2A & 2B)
- [ ] **2A:** Học sinh xem & nộp được cả nhiệm vụ *trong app* và *tài liệu ngoài* (`photo_proof` / điểm số), cộng đúng vào **Streak & Weekly IELTS Goal**.
- [ ] **2A:** Xuất được **Coach Snapshot tuần** (text Zalo/Messenger + PNG) khớp 100% với `WeeklyRecapCard.tsx`.
- [ ] **2A:** **60 câu Writing Error Hunt** + mở rộng nhẹ `Listening Distractors` / `Sentence Lab` + **`ielts6to65`** (250–300 từ, `cardId` `ielts65:...`) đều qua audit Cambridge và không làm phình `public/audio` quá ngưỡng kiểm soát.
- [ ] **2B:** `BookAnswerSheetView` chạy mượt trên mobile, hỗ trợ đầy đủ 9 `questionType`, chấm biến thể US/UK & `(optional)`, thống kê lỗi theo dạng bài và đẩy từ sai vào Custom FSRS Deck.
- [ ] **2B:** `src/data/books/*.json` **chỉ chứa metadata & đáp án** (0 bài đọc gốc, 0 scan ảnh, 0 audio bản quyền).

---

## B.5. Quản trị Rủi ro, Kiểm thử & KPI

### Bảng rủi ro & biện pháp giảm thiểu

| Rủi ro | Mức độ | Biện pháp giảm thiểu |
| :--- | :---: | :--- |
| Sai lệch chuẩn học thuật Cambridge ở câu `T/F/NG`, `Y/N/NG`, `Error Hunt` | **Cao** | Bắt buộc đi qua skill `.agents/skills/ielts-cambridge-audit/SKILL.md` (Hard Stop + cảnh báo Gate 4) trước khi commit. |
| Sai sót OCR/số hóa khi nhập đáp án từ ảnh sách (lệch dòng, nhầm `FALSE`/`NO`) | **Cao** | Đối soát từng số câu theo Checklist Mục 6 `cambridge-standards.md`; dừng hỏi user ngay khi ảnh mờ; viết validator kiểm tra số thứ tự liên tục và tập đáp án hợp lệ. |
| Rủi ro bản quyền nếu lưu nội dung sách thương mại | **Cao** | Chỉ lưu metadata, mã bài, dạng câu, đáp án + ghi chú tự soạn; **cấm** lưu full passage, ảnh scan, hoặc audio chính thức vào repo. |
| Chunk JSON mới vẫn bị PWA Service Worker precache xuống máy | **Trung bình** | `vite.config.ts` đang dùng `globPatterns: ['**/*.{js,css,...}']` — phải cấu hình `globIgnores` cho các chunk `books-data` / `ielts6to65` lớn khi thêm dữ liệu. |
| Phình dung lượng `public/audio` (hiện ~49 MB) | **Trung bình** | Cắt Listening dài TTS; mở rộng nhẹ Distractors chỉ tốn ~3–4 MB; `ielts6to65` dùng Web Speech / on-demand `/api/tts`. |
| Tràn bộ nhớ trình duyệt khi lưu nhiều ảnh `photo_proof` | **Trung bình** | Nén ảnh client-side (giới hạn kích thước/chất lượng) hoặc dùng lưu tạm có nút xóa / tải về trước khi gửi Zalo cho giáo viên. |
| Đứt gãy tiến trình cũ của học viên | **Cao** | **Cấm đổi `cardId` cũ**; mọi trường mới trên `UserSettings` / progress đều là optional; tương thích ngược backup/sync. |

### Kế hoạch Kiểm thử sau mỗi đợt triển khai
1. **Tự động (bắt buộc):**
   - `python3 scripts/validate-reading.py`
   - `python3 scripts/validate-ielts4to6.py`
   - `python3 scripts/validate-listening.py` & `python3 scripts/validate-writing.py` *(bổ sung từ GĐ1)*
   - `python3 scripts/validate-books.py` *(bổ sung từ GĐ2B)*
   - `npm run typecheck` (cả `tsconfig.json` & `tsconfig.api.json`)
   - `npm test` & `npm run build` (kiểm tra kích thước chunk và precache manifest của Workbox)
2. **Thủ công trên PWA Mobile (iOS Safari / Android Chrome):**
   - Kiểm tra luồng học 30–40p/ngày trên mobile mượt, không vướng bàn phím ảo.
   - Kiểm tra chụp/nén ảnh `photo_proof`, đồng hồ & tự lưu WIP trên `BookAnswerSheetView` khi khóa màn hình.
   - Kiểm tra copy text & xuất ảnh PNG **Coach Snapshot tuần** gửi qua Zalo/Messenger.

### Chỉ số Đo lường Thành công (KPI)

#### Cho Hướng A (Học viên Nguyễn Anh Tuấn — sau 24 tuần)
- **Kỷ luật học tập (3 mức thưởng độc lập):**
  - **Mức 1 (`🔥 Streak ngày`):** Duy trì **≥ 85% số ngày có Streak** trong 24 tuần (các mốc **30 ngày** liên tiếp).
  - **Mức 2 (`⭐ Sao tuần App`):** **≥ 20/24 tuần** đạt **`6/6đ` bài ngắn trong app** (cộng dồn Tổng Sao).
  - **Mức 3 (`🏆 Cúp tuần Đề thật`):** **≥ 20/24 tuần** đạt đủ target tự tính **`2/3/4 bài ≥ 30p`** (*Sách Cam 18–21 + Full Writing giấy*, cộng dồn Tổng Cúp).
- **Chỉ số từ vựng:** Hoàn thành `ielts4to6` (682 từ) trong Tháng 1–2; giữ `True Retention 30d ≥ 85%`, `Spelling Accuracy ≥ 85%`.
- **Mốc điểm thi thử (Mock Test Cambridge):**
  - Cuối Tháng 2: L **5.5** · R **5.5** · W **5.5** · S **5.0**
  - Cuối Tháng 4: L **6.0** · R **6.0** · W **5.5–6.0** · S **5.0**
  - Cuối Tháng 6: L **6.5** *(26–29/40)* · R **6.5** *(27–29/40)* · W **6.0** · S **5.0+**

#### Cho VocabFlow Hybrid A + B (2 Giai đoạn)
- **Giai đoạn 1:** 100% lõi dữ liệu ngắn hiện tại qua kiểm toán Cambridge; 0 `cardId` cũ bị ảnh hưởng; 4 validator tự động pass 100%; cập nhật đủ `ATTRIBUTION.md`.
- **Giai đoạn 2A:** Có `Study Assignments + Photo Proof`, `Coach Snapshot tuần` 1 chạm, **60 câu `Error Hunt`**, mở rộng nhẹ `Listening Distractors` / `Sentence Lab`, **`250–300` mục `ielts6to65`** (không đẩy `public/audio` vượt quá ~55 MB).
- **Giai đoạn 2B:** `BookAnswerSheetView` vận hành ổn định trên mobile; hoàn tất số hóa Answer-Key DB cuốn chiếu theo đúng tiến độ sách bạn cung cấp (0 vi phạm bản quyền).
