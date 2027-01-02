export const READING_HISTORY_STORAGE_KEY = 'vf_reading_history_v1';

export type ReadingLastResult = 'correct' | 'wrong';
export type ReadingItemKind = 'paraphrase' | 'sentence' | 'passage' | 'question';

export interface ReadingItemHistoryEntry {
  kind: ReadingItemKind;
  attempts: number;
  correct: number;
  lastResult: ReadingLastResult;
  lastSeenAt: number;
  questionType?: string;
  band?: string;
}

export type ReadingHistoryMap = Record<string, ReadingItemHistoryEntry>;

export interface ReadingProgressStats {
  total: number;
  seen: number;
  mastered: number;
  missed: number;
}

export type ReadingAnalyticsSkillKey =
  | 'tfng'
  | 'gap_fill'
  | 'heading_match'
  | 'mcq_detail'
  | 'paraphrase'
  | 'sentence';

export interface ReadingLaunchConfig {
  workspace: 'passage' | 'drill';
  drillSubMode?: 'paraphrase' | 'sentence';
  bandFilter?: 'all' | '4.5-5.0' | '5.5' | '6.0';
  questionTypeFilter?: 'all' | 'tfng' | 'gap_fill' | 'heading_match' | 'mcq_detail';
  paraphraseBandFilter?: 'all' | '4.5-5.0' | '5.5' | '6.0' | '6.5';
}

export interface ReadingSkillMetric {
  key: ReadingAnalyticsSkillKey;
  label: string;
  attempts: number;
  correct: number;
  accuracyPct: number | null;
}

export interface ReadingBandProgress {
  bandKey: '4.5-5.0' | '5.5' | '6.0';
  label: string;
  seen: number;
  mastered: number;
  total: number;
}

export interface ReadingRecommendation {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  severity: 'info' | 'warning' | 'success';
  launchConfig: ReadingLaunchConfig;
}

export interface ReadingAnalyticsSummary {
  passagesSeen: number;
  passagesMastered: number;
  passagesTotal: number;
  overallAttempts: number;
  overallAccuracyPct: number | null;
  bandProgress: ReadingBandProgress[];
  skillMetrics: ReadingSkillMetric[];
  recommendation: ReadingRecommendation;
}

export const READING_BAND_PASSAGE_TOTALS: Record<'4.5-5.0' | '5.5' | '6.0', number> = {
  '4.5-5.0': 12,
  '5.5': 12,
  '6.0': 12
};

const SKILL_META_LIST: ReadonlyArray<{ key: ReadingAnalyticsSkillKey; label: string }> = [
  { key: 'tfng', label: 'T/F/NG' },
  { key: 'gap_fill', label: 'Điền từ' },
  { key: 'heading_match', label: 'Heading' },
  { key: 'mcq_detail', label: 'Chi tiết' },
  { key: 'paraphrase', label: 'Paraphrase' },
  { key: 'sentence', label: 'Câu phức' }
];

export interface RecordReadingMeta {
  kind?: ReadingItemKind;
  questionType?: string;
  band?: string;
}

const VALID_KINDS = new Set<ReadingItemKind>(['paraphrase', 'sentence', 'passage', 'question']);

function getSafeStorage(explicit?: Storage): Storage | null {
  if (explicit) return explicit;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function readReadingHistory(storage?: Storage): ReadingHistoryMap {
  const target = getSafeStorage(storage);
  if (!target) return {};
  try {
    const raw = target.getItem(READING_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ReadingHistoryMap = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const obj = entry as Record<string, unknown>;
      const attempts =
        typeof obj.attempts === 'number' && Number.isFinite(obj.attempts)
          ? Math.max(0, Math.floor(obj.attempts))
          : 0;
      const rawCorrect =
        typeof obj.correct === 'number' && Number.isFinite(obj.correct)
          ? Math.max(0, Math.floor(obj.correct))
          : 0;
      const correct = Math.min(attempts, rawCorrect);
      const lastResult: ReadingLastResult | null =
        obj.lastResult === 'correct' || obj.lastResult === 'wrong' ? obj.lastResult : null;
      const lastSeenAt =
        typeof obj.lastSeenAt === 'number' && Number.isFinite(obj.lastSeenAt)
          ? obj.lastSeenAt
          : 0;
      const kind: ReadingItemKind =
        typeof obj.kind === 'string' && VALID_KINDS.has(obj.kind as ReadingItemKind)
          ? (obj.kind as ReadingItemKind)
          : 'paraphrase';
      if (attempts > 0 && lastResult !== null) {
        const clean: ReadingItemHistoryEntry = {
          kind,
          attempts,
          correct,
          lastResult,
          lastSeenAt
        };
        if (typeof obj.questionType === 'string' && obj.questionType.trim()) {
          clean.questionType = obj.questionType.trim();
        }
        if (typeof obj.band === 'string' && obj.band.trim()) {
          clean.band = obj.band.trim();
        }
        result[id] = clean;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function recordReadingItemResult(
  itemId: string,
  isCorrect: boolean,
  meta?: RecordReadingMeta,
  now: number = Date.now(),
  storage?: Storage
): ReadingHistoryMap {
  const current = readReadingHistory(storage);
  const existing = current[itemId];
  const nextEntry: ReadingItemHistoryEntry = {
    kind: meta?.kind ?? existing?.kind ?? 'paraphrase',
    attempts: (existing?.attempts ?? 0) + 1,
    correct: (existing?.correct ?? 0) + (isCorrect ? 1 : 0),
    lastResult: isCorrect ? 'correct' : 'wrong',
    lastSeenAt: now
  };
  const questionType = meta?.questionType ?? existing?.questionType;
  if (questionType && questionType.trim()) {
    nextEntry.questionType = questionType.trim();
  }
  const band = meta?.band ?? existing?.band;
  if (band && band.trim()) {
    nextEntry.band = band.trim();
  }

  const next: ReadingHistoryMap = {
    ...current,
    [itemId]: nextEntry
  };
  const target = getSafeStorage(storage);
  if (target) {
    try {
      target.setItem(READING_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / private mode errors
    }
  }
  return next;
}

export function computeReadingProgressStats(
  items: readonly { id: string }[],
  history: ReadingHistoryMap
): ReadingProgressStats {
  let seen = 0;
  let mastered = 0;
  let missed = 0;

  for (const item of items) {
    const entry = history[item.id];
    if (!entry) continue;
    seen += 1;
    if (entry.lastResult === 'correct') {
      mastered += 1;
    } else {
      missed += 1;
    }
  }

  return {
    total: items.length,
    seen,
    mastered,
    missed
  };
}

function normalizeBandBucket(band?: string): '4.5-5.0' | '5.5' | '6.0' {
  if (band === '6.0') return '6.0';
  if (band === '5.5') return '5.5';
  return '4.5-5.0';
}

export function computeReadingAnalytics(history: ReadingHistoryMap): ReadingAnalyticsSummary {
  const bandSeen: Record<'4.5-5.0' | '5.5' | '6.0', number> = {
    '4.5-5.0': 0,
    '5.5': 0,
    '6.0': 0
  };
  const bandMastered: Record<'4.5-5.0' | '5.5' | '6.0', number> = {
    '4.5-5.0': 0,
    '5.5': 0,
    '6.0': 0
  };

  const skillTotals: Record<ReadingAnalyticsSkillKey, { attempts: number; correct: number }> = {
    tfng: { attempts: 0, correct: 0 },
    gap_fill: { attempts: 0, correct: 0 },
    heading_match: { attempts: 0, correct: 0 },
    mcq_detail: { attempts: 0, correct: 0 },
    paraphrase: { attempts: 0, correct: 0 },
    sentence: { attempts: 0, correct: 0 }
  };

  let passagesSeen = 0;
  let passagesMastered = 0;
  let overallAttempts = 0;
  let overallCorrect = 0;

  for (const entry of Object.values(history)) {
    if (!entry || entry.attempts <= 0) continue;

    if (entry.kind === 'passage') {
      passagesSeen += 1;
      const bucket = normalizeBandBucket(entry.band);
      bandSeen[bucket] += 1;
      if (entry.lastResult === 'correct') {
        passagesMastered += 1;
        bandMastered[bucket] += 1;
      }
      continue;
    }

    overallAttempts += entry.attempts;
    overallCorrect += entry.correct;

    if (entry.kind === 'paraphrase') {
      skillTotals.paraphrase.attempts += entry.attempts;
      skillTotals.paraphrase.correct += entry.correct;
    } else if (entry.kind === 'sentence') {
      skillTotals.sentence.attempts += entry.attempts;
      skillTotals.sentence.correct += entry.correct;
    } else if (entry.kind === 'question') {
      const qt = entry.questionType;
      if (
        qt === 'tfng' ||
        qt === 'gap_fill' ||
        qt === 'heading_match' ||
        qt === 'mcq_detail'
      ) {
        skillTotals[qt].attempts += entry.attempts;
        skillTotals[qt].correct += entry.correct;
      }
    }
  }

  const bandProgress: ReadingBandProgress[] = (['4.5-5.0', '5.5', '6.0'] as const).map(
    (bandKey) => ({
      bandKey,
      label: `Band ${bandKey === '4.5-5.0' ? '4.5–5.0' : bandKey}`,
      seen: bandSeen[bandKey],
      mastered: bandMastered[bandKey],
      total: READING_BAND_PASSAGE_TOTALS[bandKey]
    })
  );

  const skillMetrics: ReadingSkillMetric[] = SKILL_META_LIST.map(({ key, label }) => {
    const t = skillTotals[key];
    return {
      key,
      label,
      attempts: t.attempts,
      correct: t.correct,
      accuracyPct: t.attempts > 0 ? Math.round((t.correct / t.attempts) * 100) : null
    };
  });

  const passagesTotal =
    READING_BAND_PASSAGE_TOTALS['4.5-5.0'] +
    READING_BAND_PASSAGE_TOTALS['5.5'] +
    READING_BAND_PASSAGE_TOTALS['6.0'];

  const overallAccuracyPct =
    overallAttempts > 0 ? Math.round((overallCorrect / overallAttempts) * 100) : null;

  // Choose highest-impact actionable recommendation
  let recommendation: ReadingRecommendation;

  const passageQuestionKeys: ReadonlyArray<'tfng' | 'gap_fill' | 'heading_match' | 'mcq_detail'> = [
    'tfng',
    'gap_fill',
    'heading_match',
    'mcq_detail'
  ];
  const weakPassageSkills = skillMetrics
    .filter(
      (m): m is ReadingSkillMetric & { key: 'tfng' | 'gap_fill' | 'heading_match' | 'mcq_detail'; accuracyPct: number } =>
        passageQuestionKeys.includes(m.key as 'tfng' | 'gap_fill' | 'heading_match' | 'mcq_detail') &&
        m.attempts >= 2 &&
        m.accuracyPct !== null &&
        m.accuracyPct < 70
    )
    .sort((a, b) => a.accuracyPct - b.accuracyPct);

  const sentenceMetric = skillMetrics.find((m) => m.key === 'sentence');
  const paraphraseMetric = skillMetrics.find((m) => m.key === 'paraphrase');

  if (passagesSeen === 0) {
    recommendation = {
      id: 'start_foundation',
      title: 'Bắt đầu với đoạn đọc Band 4.5–5.0',
      description:
        'Làm 1 đoạn ngắn 120–140 từ (3–5 phút) để làm quen highlight bằng chứng, T/F/NG và điền từ.',
      actionLabel: 'Đọc đoạn đầu tiên →',
      severity: 'info',
      launchConfig: { workspace: 'passage', bandFilter: '4.5-5.0' }
    };
  } else if (weakPassageSkills.length > 0) {
    const weakest = weakPassageSkills[0];
    recommendation = {
      id: `weak_${weakest.key}`,
      title: `Củng cố dạng ${weakest.label} (${weakest.accuracyPct}%)`,
      description: `Bạn đã làm ${weakest.attempts} câu ${weakest.label}. Luyện thêm 1 đoạn có dạng này và đọc kỹ bảng Paraphrase Bridge sau mỗi câu.`,
      actionLabel: `Luyện ${weakest.label} ngay →`,
      severity: 'warning',
      launchConfig: { workspace: 'passage', questionTypeFilter: weakest.key }
    };
  } else if (
    sentenceMetric &&
    sentenceMetric.attempts >= 3 &&
    sentenceMetric.accuracyPct !== null &&
    sentenceMetric.accuracyPct < 70
  ) {
    recommendation = {
      id: 'weak_sentence',
      title: `Nâng kỹ năng đọc câu phức (${sentenceMetric.accuracyPct}%)`,
      description:
        'Luyện thêm câu bị động, danh từ hóa và quy chiếu đại từ để đọc nhanh và chính xác hơn.',
      actionLabel: 'Mở Câu phức & Quy chiếu →',
      severity: 'warning',
      launchConfig: { workspace: 'drill', drillSubMode: 'sentence' }
    };
  } else if (
    paraphraseMetric &&
    paraphraseMetric.attempts >= 3 &&
    paraphraseMetric.accuracyPct !== null &&
    paraphraseMetric.accuracyPct < 70
  ) {
    recommendation = {
      id: 'weak_paraphrase',
      title: `Tăng tốc nhận diện Paraphrase (${paraphraseMetric.accuracyPct}%)`,
      description:
        'Chơi 1 lượt 10 câu Paraphrase Match để bắt nhanh cụm đồng nghĩa giữa câu hỏi và đoạn văn.',
      actionLabel: 'Luyện Paraphrase →',
      severity: 'warning',
      launchConfig: { workspace: 'drill', drillSubMode: 'paraphrase' }
    };
  } else if (bandMastered['4.5-5.0'] < 8) {
    recommendation = {
      id: 'build_foundation',
      title: `Xây nền Band 4.5–5.0 (${bandMastered['4.5-5.0']}/12 đoạn)`,
      description:
        'Hoàn thành tối thiểu 8 đoạn nền tảng trước khi đẩy tốc độ ở nhóm Band 5.5–6.0.',
      actionLabel: 'Đọc tiếp Band 4.5–5.0 →',
      severity: 'info',
      launchConfig: { workspace: 'passage', bandFilter: '4.5-5.0' }
    };
  } else if (bandMastered['5.5'] < 8) {
    recommendation = {
      id: 'push_55',
      title: `Bứt tốc Band 5.5 (${bandMastered['5.5']}/12 đoạn)`,
      description:
        'Nền tảng ổn định! Chuyển sang nhóm đoạn Band 5.5 để xử lý thành thạo bẫy False vs Not Given.',
      actionLabel: 'Luyện Band 5.5 →',
      severity: 'info',
      launchConfig: { workspace: 'passage', bandFilter: '5.5' }
    };
  } else {
    recommendation = {
      id: 'master_60',
      title: `Chinh phục mục tiêu Band 6.0 (${bandMastered['6.0']}/12 đoạn)`,
      description:
        'Độ chính xác các dạng bài đang rất tốt! Thử bật chế độ Canh giờ với đoạn Band 6.0.',
      actionLabel: 'Thử sức Band 6.0 →',
      severity: 'success',
      launchConfig: { workspace: 'passage', bandFilter: '6.0' }
    };
  }

  return {
    passagesSeen,
    passagesMastered,
    passagesTotal,
    overallAttempts,
    overallAccuracyPct,
    bandProgress,
    skillMetrics,
    recommendation
  };
}
