export interface DeckSubFilter {
  id: string;
  label: string;
}

export const GLOBAL_SUCCESS_11_UNITS: DeckSubFilter[] = [
  { id: 'unit 1', label: 'Unit 1' },
  { id: 'unit 2', label: 'Unit 2' },
  { id: 'unit 3', label: 'Unit 3' },
  { id: 'unit 4', label: 'Unit 4' },
  { id: 'unit 5', label: 'Unit 5' },
  { id: 'unit 6', label: 'Unit 6' },
  { id: 'unit 7', label: 'Unit 7' },
  { id: 'unit 8', label: 'Unit 8' },
  { id: 'unit 9', label: 'Unit 9' },
  { id: 'unit 10', label: 'Unit 10' }
];

export const OXFORD_3000_LEVELS: DeckSubFilter[] = [
  { id: 'a1-a2', label: 'A1 - A2' },
  { id: 'b1', label: 'B1' },
  { id: 'b2', label: 'B2' },
  { id: 'core 3000', label: 'Mở rộng 3000' }
];

export const IELTS_4_TO_6_TOPICS: DeckSubFilter[] = [
  { id: 'education', label: 'Giáo dục' },
  { id: 'environment', label: 'Môi trường' },
  { id: 'work', label: 'Công việc' },
  { id: 'health', label: 'Sức khỏe' },
  { id: 'technology', label: 'Công nghệ' },
  { id: 'society', label: 'Xã hội' },
  { id: 'cities', label: 'Đô thị' },
  { id: 'economy', label: 'Kinh tế' },
  { id: 'culture', label: 'Văn hóa' },
  { id: 'task 1', label: 'Task 1' },
  { id: 'linking', label: 'Từ nối' },
  { id: 'awl', label: 'AWL Core' }
];

export const IELTS_65_TOPICS: DeckSubFilter[] = [
  { id: 'hedging', label: 'Hedging & Lập trường' },
  { id: 'abstract', label: 'Danh từ học thuật' },
  { id: 'paraphrase', label: 'Paraphrase P3/P4' }
];

export function slugifyWord(word: string): string {
  return String(word || '')
    .toLowerCase()
    .trim()
    .replace(/['’‘]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function extractUnitNumber(tag: string): string | null {
  const match = String(tag || '').match(/unit\s+(\d+)/i);
  return match ? match[1] : null;
}

export function buildGrade11StableId(word: string, tag: string, fallbackIndex?: number): string {
  const unit = extractUnitNumber(tag);
  const slug = slugifyWord(word) || `word-${fallbackIndex ?? 0}`;
  return unit ? `g11:u${unit}:${slug}` : `g11:misc:${slug}`;
}

export function buildOxfordStableId(word: string, fallbackIndex?: number): string {
  const slug = slugifyWord(word) || `word-${fallbackIndex ?? 0}`;
  return `ox3k:${slug}`;
}

export function buildIeltsStableId(
  word: string,
  topicId: string,
  fallbackIndex?: number
): string {
  const topicSlug = slugifyWord(topicId) || 'core';
  const wordSlug = slugifyWord(word) || `word-${fallbackIndex ?? 0}`;
  return `ielts:${topicSlug}:${wordSlug}`;
}

export function buildIelts65StableId(
  word: string,
  topicId: string,
  fallbackIndex?: number
): string {
  const topicSlug = slugifyWord(topicId) || 'core';
  const wordSlug = slugifyWord(word) || `word-${fallbackIndex ?? 0}`;
  return `ielts65:${topicSlug}:${wordSlug}`;
}
