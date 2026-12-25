const LEGACY_VARIANT_MEANING_RE = /^dạng từ thông dụng của ".+" \(#\d+\)$/i;
const LEGACY_STEM_MEANING_RE = /^từ vựng thông dụng #\d+\s*\(chạm Sửa để thêm nghĩa cá nhân\)$/i;

/**
 * Returns true if a meaning matches one of the auto-generated v1/v2 placeholder strings.
 */
export function isLegacyPlaceholderMeaning(meaning: string | null | undefined): boolean {
  const m = String(meaning || '').trim();
  if (!m) return false;
  return LEGACY_VARIANT_MEANING_RE.test(m) || LEGACY_STEM_MEANING_RE.test(m);
}

/**
 * Returns true if exampleEn matches one of the exact v1/v2 auto-generated English templates.
 */
export function isLegacyTemplateExampleEn(
  word: string,
  exampleEn: string | null | undefined
): boolean {
  const ex = String(exampleEn || '').trim();
  if (!ex) return false;
  const w = String(word || '').trim();
  const candidates = [
    `We should ${w} this carefully in daily practice.`,
    `This is a very ${w} example in real life.`,
    `She responded ${w} during the discussion.`,
    `Understanding "${w}" helps you read more naturally.`,
    `Practice using "${w}" in a clear English sentence.`,
    `The word "${w}" often appears in everyday English.`,
    `Commonly used word in English: "${w}".`
  ];
  const lowerEx = ex.toLowerCase();
  return candidates.some((c) => c.toLowerCase() === lowerEx);
}

/**
 * Returns true if exampleVi matches one of the exact v1/v2 auto-generated Vietnamese templates.
 */
export function isLegacyTemplateExampleVi(
  word: string,
  exampleVi: string | null | undefined
): boolean {
  const ex = String(exampleVi || '').trim();
  if (!ex) return false;
  const w = String(word || '').trim().toLowerCase();
  const lowerEx = ex.toLowerCase();

  if (lowerEx.startsWith(`ví dụ minh họa cho từ "${w}" (`) && lowerEx.endsWith(').')) {
    return true;
  }

  const exact = [
    `luyện đặt câu tiếng anh với từ "${w}".`,
    `từ "${w}" thường xuất hiện trong tiếng anh hằng ngày.`,
    `từ tiếng anh thông dụng: "${w}".`
  ];
  return exact.includes(lowerEx);
}

/**
 * Returns true ONLY when a card still carries an untouched legacy placeholder meaning
 * and the user has NOT added a personal note.
 */
export function isUntouchedLegacyPlaceholderCard(card: {
  meaning?: string | null;
  note?: string | null;
}): boolean {
  return isLegacyPlaceholderMeaning(card.meaning) && !String(card.note || '').trim();
}
