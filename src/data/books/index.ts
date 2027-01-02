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

export type CoreCambridgeBookId =
  | 'cambridge-18'
  | 'cambridge-19'
  | 'cambridge-20'
  | 'cambridge-21';

export const CORE_CAMBRIDGE_BOOK_IDS: readonly CoreCambridgeBookId[] = [
  'cambridge-18',
  'cambridge-19',
  'cambridge-20',
  'cambridge-21'
];

export interface BookTestOutline {
  reading: readonly [string, string, string];
  listening: readonly [string, string, string, string];
}

export interface BookPartOutlineItem {
  tag: string;
  title: string;
}

/**
 * Lightweight static passage/part title index for the 4 core printed Cambridge booklets (Cam 18–21).
 * Metadata titles only (Tier 1 compliant, ~2 KB) so the printed-booklet locator renders instantly
 * before lazy-loading the full answer-key JSON chunk.
 */
export const BOOK_TEST_OUTLINES: Record<CoreCambridgeBookId, Record<1 | 2 | 3 | 4, BookTestOutline>> = {
  'cambridge-18': {
    1: {
      reading: ['Urban farming in Paris', 'Forest management', 'Space junk'],
      listening: [
        'Transport survey',
        'Becoming a volunteer for ACE',
        'Talk on jobs in fashion design',
        'Elephant translocation'
      ]
    },
    2: {
      reading: ['Stonehenge', 'Living with artificial intelligence', 'An ideal city'],
      listening: [
        "Working at Milo's Restaurants",
        'Housing development',
        'Laki eruption',
        'Microplastics'
      ]
    },
    3: {
      reading: [
        'Materials to take us beyond concrete',
        'The steam car',
        'The case for mixed-ability classes'
      ],
      listening: [
        'Wayside Camera Club',
        'Mushroom picking advice',
        'Opinions about Luddites',
        'Space debris'
      ]
    },
    4: {
      reading: ['Green roofs', 'The growth mindset', 'Alfred Wegener'],
      listening: [
        'Job details from employment agency',
        'Museum of Farming Life',
        'Educational skills in origami video',
        'Victor Hugo'
      ]
    }
  },
  'cambridge-19': {
    1: {
      reading: [
        'How tennis rackets have changed',
        'The pirates of the ancient Mediterranean',
        'The persistence and peril of misinformation'
      ],
      listening: [
        'Hinchingbrooke Country Park',
        'Stanthorpe Twinning Association',
        'Bread reuse project',
        'Céide Fields'
      ]
    },
    2: {
      reading: [
        "Britain's Industrial Revolution",
        'Athletes and stress',
        'Maryam Mirzakhani'
      ],
      listening: [
        'Guitar Group',
        'Working as a lifeboat volunteer',
        'Recycling footwear',
        'Tardigrades'
      ]
    },
    3: {
      reading: [
        'Prehistoric island settlers',
        'The global importance of wetlands',
        'Artificial speech translation'
      ],
      listening: [
        'Local food shops',
        'Festival workshops',
        'Science experiment for Year 12 students',
        'Microplastics'
      ]
    },
    4: {
      reading: ['Butterflies in Britain', 'Deep-sea mining', 'The Unselfish Gene'],
      listening: [
        'First day at work',
        'Problems with training programmes',
        'Packing and valuing books',
        'Tree planting'
      ]
    }
  },
  'cambridge-20': {
    1: {
      reading: ['The kākāpō', 'Return of the elm', 'How stress affects our judgement'],
      listening: [
        'Restaurant Recommendations',
        'Edelman Pottery',
        'Causes of Loneliness',
        'Reclaiming Urban Rivers'
      ]
    },
    2: {
      reading: ['Manatees', 'Procrastination', 'Invasion of the Robot Umpires'],
      listening: [
        'Help for carers',
        'Role of volunteers',
        'Aspects of human geography',
        'Developing food trends'
      ]
    },
    3: {
      reading: [
        'The history of frozen food',
        "Can the planet's coral reefs be saved?",
        'Robots and us'
      ],
      listening: [
        'Furniture Rental Companies',
        'Bidcaster Community Archaeology Project',
        'Project on Theatre Programmes',
        'Inclusive design'
      ]
    },
    4: {
      reading: [
        "The life and work of Georgia O'Keeffe",
        'Adapting to the effects of climate change',
        'A new role for livestock guard dogs'
      ],
      listening: [
        'Advice on family visit',
        'Visiting the football stadium with children',
        'Surprising benefits of learning to write',
        'Research around Chembe Bird Sanctuary'
      ]
    }
  },
  'cambridge-21': {
    1: {
      reading: ['The Davies Sisters', 'Why we need silence', 'The World of Sugar'],
      listening: [
        'Oyster Bay Sailing Club Courses',
        'Working as a makeup trainee',
        'Ocean biodiversity lecture',
        'Sources of rubber'
      ]
    },
    2: {
      reading: ['Research into sleep and dreaming', 'Mapungubwe', 'Artificial Intelligence'],
      listening: [
        'One-day classes at Steynford College',
        'Marsden Coastal Walk',
        'Food safety sessions',
        'Challenges facing the cruise ship industry'
      ]
    },
    3: {
      reading: ['Saving the saiga', 'Dar es Salaam transport', 'Rethinking the Past'],
      listening: [
        'Ferry to Shetland Islands',
        'Street food popularity',
        'Ethical vs sustainable fashion',
        'Invasive species'
      ]
    },
    4: {
      reading: ['Water hyacinth in Kenya', 'Multilingualism in Delhi', 'A birthday gift'],
      listening: [
        'Survey about shopping in Broadbeach',
        'Business exhibition areas last year',
        'Presentation on houses of the future',
        'Music therapy for surgical patients'
      ]
    }
  }
};

export function isCoreCambridgeBookId(bookId: string): bookId is CoreCambridgeBookId {
  return (CORE_CAMBRIDGE_BOOK_IDS as readonly string[]).includes(bookId);
}

export function getBookTestPartOutlines(
  bookId: string,
  testNumber: number,
  skill: 'reading' | 'listening',
  sliceId?: string
): BookPartOutlineItem[] {
  if (!isCoreCambridgeBookId(bookId)) return [];
  const book = BOOK_TEST_OUTLINES[bookId];
  const test = book[testNumber as 1 | 2 | 3 | 4];
  if (!test) return [];

  if (skill === 'reading') {
    const all: BookPartOutlineItem[] = [
      { tag: 'Bài 1 (1–13)', title: test.reading[0] },
      { tag: 'Bài 2 (14–26)', title: test.reading[1] },
      { tag: 'Bài 3 (27–40)', title: test.reading[2] }
    ];
    if (sliceId === 'r-p1') return [all[0]];
    if (sliceId === 'r-p2') return [all[1]];
    if (sliceId === 'r-p3') return [all[2]];
    if (sliceId === 'r-p12') return [all[0], all[1]];
    return all;
  }

  const allL: BookPartOutlineItem[] = [
    { tag: 'Phần 1 (1–10)', title: test.listening[0] },
    { tag: 'Phần 2 (11–20)', title: test.listening[1] },
    { tag: 'Phần 3 (21–30)', title: test.listening[2] },
    { tag: 'Phần 4 (31–40)', title: test.listening[3] }
  ];
  if (sliceId === 'l-p12') return [allL[0], allL[1]];
  if (sliceId === 'l-p34') return [allL[2], allL[3]];
  return allL;
}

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
