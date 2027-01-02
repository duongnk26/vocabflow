import type { BookPack, BookPackManifestItem } from '../../domain/bookAnswerSheet.js';

/**
 * Planned Tier 1 official Cambridge Answer-Key packs (metadata & answer keys ONLY).
 * Packs remain `available: false` until digitized from photos of user-purchased books.
 * Never fabricate official Cambridge answer keys.
 */
export const BOOK_PACK_MANIFEST: readonly BookPackManifestItem[] = [
  {
    bookId: 'cambridge-18',
    bookTitle: 'Cambridge IELTS 18 Academic',
    subtitle: '4 đề Reading & Listening · Kèm giải thích gia sư',
    tier: 'tier1_external_book',
    sectionCount: 8,
    available: true,
    batchLabel: 'Đợt 1A · Đã nạp'
  },
  {
    bookId: 'cambridge-19',
    bookTitle: 'Cambridge IELTS 19 Academic',
    subtitle: '4 đề Reading & Listening · Kèm giải thích gia sư',
    tier: 'tier1_external_book',
    sectionCount: 8,
    available: true,
    batchLabel: 'Đợt 1B · Đã nạp'
  },
  {
    bookId: 'cambridge-20',
    bookTitle: 'Cambridge IELTS 20 Academic',
    subtitle: '4 đề Reading & Listening · Kèm giải thích gia sư',
    tier: 'tier1_external_book',
    sectionCount: 8,
    available: true,
    batchLabel: 'Đợt 2B · Đã nạp'
  },
  {
    bookId: 'cambridge-21',
    bookTitle: 'Cambridge IELTS 21 Academic',
    subtitle: '4 đề Reading & Listening · Kèm giải thích gia sư',
    tier: 'tier1_external_book',
    sectionCount: 8,
    available: true,
    batchLabel: 'Đợt 2A · Đã nạp'
  },
  {
    bookId: 'cambridge-16',
    bookTitle: 'Cambridge IELTS 16 Academic',
    subtitle: '4 đề Reading & Listening · Gói dự phòng',
    tier: 'tier1_external_book',
    sectionCount: 0,
    available: false,
    batchLabel: 'Dự phòng'
  },
  {
    bookId: 'cambridge-17',
    bookTitle: 'Cambridge IELTS 17 Academic',
    subtitle: '4 đề Reading & Listening · Gói dự phòng',
    tier: 'tier1_external_book',
    sectionCount: 0,
    available: false,
    batchLabel: 'Dự phòng'
  }
];

/**
 * Synthetic calibration pack solely for verifying the 9-type Book Answer Sheet engine.
 * Explicitly disclosed as NOT official Cambridge material.
 */
export const DEMO_CALIBRATION_PACK: BookPack = {
  bookId: 'demo-calibration',
  bookTitle: 'Phiếu mẫu thử nghiệm (9 dạng câu)',
  edition: 'Demo v2.7',
  tier: 'demo_synthetic',
  disclaimerVi:
    'Phiếu mẫu tổng hợp để thử nghiệm quy trình bấm giờ, chấm tự động 9 dạng câu và đẩy từ sai vào FSRS — không phải đề thi Cambridge thật.',
  sections: [
    {
      bookId: 'demo-calibration',
      bookTitle: 'Phiếu mẫu thử nghiệm',
      testNumber: 1,
      skill: 'reading',
      sectionId: 'demo-9-types',
      label: 'Thử nghiệm 9 dạng câu (10 câu mẫu)',
      recommendedMinutes: 10,
      isDemo: true,
      items: [
        {
          questionNumber: 1,
          questionType: 'tfng',
          groupLabel: 'Q1–2 · Demo T/F/NG & Y/N/NG',
          options: ['TRUE', 'FALSE', 'NOT GIVEN'],
          acceptedAnswers: ['NOT GIVEN'],
          paraphraseTag: 'compare cost vs no cost data',
          vocabToSave: [
            {
              word: 'allocation',
              meaningVi: 'sự phân bổ (nguồn lực, ngân sách)',
              paraphraseInQuestion: 'distribution of resources'
            }
          ],
          noteVi: 'Bài mẫu không đề cập thông tin so sánh nên chọn NOT GIVEN.'
        },
        {
          questionNumber: 2,
          questionType: 'ynng',
          groupLabel: 'Q1–2 · Demo T/F/NG & Y/N/NG',
          options: ['YES', 'NO', 'NOT GIVEN'],
          acceptedAnswers: ['NO'],
          paraphraseTag: 'writer rejects universal solution',
          noteVi: 'Phân biệt rõ Y/N/NG dùng YES/NO thay vì TRUE/FALSE.'
        },
        {
          questionNumber: 3,
          questionType: 'matching_info',
          groupLabel: 'Q3–5 · Demo Matching & Headings',
          options: ['A', 'B', 'C', 'D', 'E', 'F'],
          acceptedAnswers: ['D'],
          vocabToSave: [
            {
              word: 'discrepancy',
              meaningVi: 'sự chênh lệch, không khớp',
              paraphraseInQuestion: 'gap between figures'
            }
          ],
          noteVi: 'Gợi ý: thử nhập đáp án D hoặc đáp án khác để xem thống kê lỗi theo dạng.'
        },
        {
          questionNumber: 4,
          questionType: 'matching_features',
          groupLabel: 'Q3–5 · Demo Matching & Headings',
          options: ['A', 'B', 'C', 'D'],
          acceptedAnswers: ['B'],
          noteVi: 'Đối chiếu nhận định với đúng nhân vật/nhóm nghiên cứu.'
        },
        {
          questionNumber: 5,
          questionType: 'heading_match',
          groupLabel: 'Q3–5 · Demo Matching & Headings',
          options: ['i', 'ii', 'iii', 'iv', 'v', 'vi'],
          acceptedAnswers: ['iv'],
          noteVi: 'Matching Headings dùng chữ số La Mã thường (i, ii, iii, iv...).'
        },
        {
          questionNumber: 6,
          questionType: 'mcq',
          groupLabel: 'Q6–7 · Demo MCQ đơn & chọn 2 đáp án',
          options: ['A', 'B', 'C', 'D'],
          acceptedAnswers: ['C'],
          noteVi: 'MCQ 1 đáp án đúng (thử chọn C hoặc A).'
        },
        {
          questionNumber: 7,
          questionType: 'mcq',
          groupLabel: 'Q6–7 · Demo MCQ đơn & chọn 2 đáp án',
          options: ['A', 'B', 'C', 'D', 'E'],
          multiSelect: 2,
          acceptedAnswers: ['B,D'],
          noteVi: 'Chọn ĐÚNG 2 đáp án — không phân biệt thứ tự (B,D hay D,B đều đúng).'
        },
        {
          questionNumber: 8,
          questionType: 'gap_fill',
          groupLabel: 'Q8–9 · Demo Điền từ (US/UK, ngoặc & số)',
          wordLimit: 'ONE WORD ONLY',
          acceptedAnswers: ['colour'],
          vocabToSave: [
            {
              word: 'pigment',
              meaningVi: 'sắc tố, chất tạo màu',
              paraphraseInQuestion: 'colour'
            }
          ],
          noteVi: 'Thử gõ "color" (Anh–Mỹ vẫn đúng) hoặc 2 từ để xem cảnh báo word limit.'
        },
        {
          questionNumber: 9,
          questionType: 'note_completion',
          groupLabel: 'Q8–9 · Demo Điền từ (US/UK, ngoặc & số)',
          wordLimit: 'NO MORE THAN TWO WORDS AND/OR A NUMBER',
          acceptedAnswers: ['(the) library', '19 / nineteen'],
          noteVi: 'Hỗ trợ ngoặc tùy chọn ("library" / "the library") và chữ số/chữ viết ("19" / "nineteen").'
        },
        {
          questionNumber: 10,
          questionType: 'summary_bank',
          groupLabel: 'Q10 · Demo Summary Word Bank',
          options: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
          acceptedAnswers: ['F'],
          paraphraseTag: 'long-term viability ↔ sustainability',
          noteVi: 'Chọn chữ cái tương ứng từ bảng từ gợi ý.'
        }
      ]
    }
  ]
};

/**
 * Lazy-load a BookPack by bookId. Commercial JSON packs placed in `src/data/books/*.json`
 * are automatically split into `books-<slug>-data` chunks excluded from SW precache.
 */
export async function loadBookPack(bookId: string): Promise<BookPack | null> {
  if (bookId === DEMO_CALIBRATION_PACK.bookId) {
    return DEMO_CALIBRATION_PACK;
  }

  // Register lazy imports for digitized packs as each batch is added from user photos.
  const loaders: Record<string, () => Promise<{ default: BookPack }>> = {
    'cambridge-18': () => import('./cambridge-18.json') as unknown as Promise<{ default: BookPack }>,
    'cambridge-19': () => import('./cambridge-19.json') as unknown as Promise<{ default: BookPack }>,
    'cambridge-20': () => import('./cambridge-20.json') as unknown as Promise<{ default: BookPack }>,
    'cambridge-21': () => import('./cambridge-21.json') as unknown as Promise<{ default: BookPack }>
  };
  const loader = loaders[bookId];
  if (!loader) return null;
  const mod = await loader();
  return mod.default;
}
