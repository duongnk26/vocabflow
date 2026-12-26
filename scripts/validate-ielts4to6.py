#!/usr/bin/env python3
"""Quality gate validator for src/data/ielts4to6.json."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
IELTS_PATH = REPO_ROOT / 'src' / 'data' / 'ielts4to6.json'
OXFORD_PATH = REPO_ROOT / 'src' / 'data' / 'oxford3000.json'

VALID_TOPICS = {
    'education',
    'environment',
    'work',
    'health',
    'technology',
    'society',
    'cities',
    'economy',
    'culture',
    'task1',
    'linking',
    'awl',
}

VALID_POS = {
    'noun',
    'verb',
    'adj',
    'adv',
    'noun phrase',
    'verb phrase',
    'phrasal verb',
    'adj phrase',
    'phrase',
    'conj',
    'prep',
}


def slugify_word(word: str) -> str:
    s = str(word or '').lower().strip()
    s = re.sub(r"['’‘]", '', s)
    s = re.sub(r'[^a-z0-9]+', '-', s)
    return s.strip('-')


def main() -> None:
    if not IELTS_PATH.exists():
        print(f'[ERROR] Missing {IELTS_PATH}')
        sys.exit(1)

    rows = json.loads(IELTS_PATH.read_text(encoding='utf-8'))
    oxford_rows = json.loads(OXFORD_PATH.read_text(encoding='utf-8'))
    oxford_words = {r[0].lower().strip() for r in oxford_rows}

    errors: list[str] = []
    if not (600 <= len(rows) <= 820):
        errors.append(f'Expected 600-820 entries, got {len(rows)}')

    seen_words: set[str] = set()
    seen_ids: set[str] = set()
    topic_counts: dict[str, int] = {t: 0 for t in VALID_TOPICS}
    phrase_count = 0
    single_overlap = 0
    single_total = 0

    for idx, row in enumerate(rows):
        if not isinstance(row, list) or len(row) != 7:
            errors.append(f'Row {idx} invalid length: {row}')
            continue
        word, pos, ipa, meaning, ex_en, ex_vi, topic = row
        w_clean = str(word).strip()
        w_key = w_clean.lower()

        if not w_clean:
            errors.append(f'Row {idx} empty word')
            continue
        if w_key in seen_words:
            errors.append(f'Duplicate word: {w_clean!r}')
        seen_words.add(w_key)

        if topic not in VALID_TOPICS:
            errors.append(f'Invalid topic {topic!r} for {w_clean!r}')
        else:
            topic_counts[topic] += 1

        cid = f'ielts:{slugify_word(topic)}:{slugify_word(w_clean)}'
        if cid in seen_ids:
            errors.append(f'Duplicate cardId: {cid}')
        seen_ids.add(cid)

        if pos not in VALID_POS:
            errors.append(f'Invalid pos {pos!r} for {w_clean!r}')
        if not re.match(r'^/.+/$', str(ipa)):
            errors.append(f'Invalid IPA {ipa!r} for {w_clean!r}')
        if not meaning or ';' in meaning or meaning.count(',') >= 4 or len(meaning) > 75:
            errors.append(f'Invalid meaning for {w_clean!r}: {meaning!r}')
        if not ex_en or not str(ex_en).isascii() or '_' in str(ex_en):
            errors.append(f'Invalid exampleEn for {w_clean!r}: {ex_en!r}')
        if not ex_vi or not str(ex_vi).strip():
            errors.append(f'Missing exampleVi for {w_clean!r}')

        if ' ' in w_clean or '-' in w_clean:
            phrase_count += 1
        else:
            single_total += 1
            if w_key in oxford_words:
                single_overlap += 1

    for t, cnt in sorted(topic_counts.items()):
        if cnt < 45:
            errors.append(f'Topic {t!r} has too few entries: {cnt} (min 45)')

    phrase_ratio = phrase_count / max(1, len(rows))
    if phrase_ratio < 0.35:
        errors.append(f'Phrase/collocation ratio too low: {phrase_ratio:.1%} (min 35%)')

    print(f'Total entries: {len(rows)}')
    print(f'Phrases/collocations: {phrase_count}/{len(rows)} ({phrase_ratio:.1%})')
    print(f'Single words overlapping Oxford 3000: {single_overlap}/{single_total}')
    print('Topic distribution:', dict(sorted(topic_counts.items())))

    if errors:
        print(f'\n[IELTS QUALITY GATE FAILED] {len(errors)} errors:')
        for e in errors[:40]:
            print('  -', e)
        sys.exit(1)

    print('\n[IELTS QUALITY GATE PASSED]')


if __name__ == '__main__':
    main()
