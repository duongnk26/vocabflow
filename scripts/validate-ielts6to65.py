#!/usr/bin/env python3
"""Quality gate validator for src/data/ielts6to65.json."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
IELTS65_PATH = REPO_ROOT / 'src' / 'data' / 'ielts6to65.json'
IELTS46_PATH = REPO_ROOT / 'src' / 'data' / 'ielts4to6.json'
OXFORD_PATH = REPO_ROOT / 'src' / 'data' / 'oxford3000.json'

VALID_TOPICS = {'hedging', 'abstract', 'paraphrase'}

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

BANNED_CLICHE_C2 = {
    'ubiquitous',
    'plethora',
    'myriad',
    'panacea',
    'ameliorate',
    'quintessential',
    'ephemeral',
    'esoteric',
}

WORD_FAMILY_RE = re.compile(r"^[A-Za-z][A-Za-z\s'-]+\s*\((n|v|adj|adv)\)$")
BROKEN_PV_RE = re.compile(
    r"^(help|effectively)\s+(drop out of|catch up with|keep pace with|brush up on)$",
    flags=re.IGNORECASE,
)
DANGLING_START_RE = re.compile(
    r"^(and|or|but|it|his|her|their|every)\s+",
    flags=re.IGNORECASE,
)
DANGLING_END_RE = re.compile(
    r"\s+(the|a|an|and|or|but|every|many|i|we|they|he|she)$",
    flags=re.IGNORECASE,
)


def is_broken_template_collocation(headword: str, collocation: str) -> str | None:
    low_c = collocation.strip().lower()
    low_w = headword.strip().lower()
    if low_c == low_w:
        return 'identical to headword'
    if re.match(r'^(affect|change)\s+' + re.escape(low_w) + r'$', low_c):
        return 'synthetic affect/change adverb template'
    if BROKEN_PV_RE.match(low_c):
        return 'broken phrasal-verb template'
    if DANGLING_START_RE.match(low_c):
        return 'truncated leading connector/pronoun'
    if DANGLING_END_RE.search(low_c):
        return 'truncated trailing article/conjunction/pronoun'
    return None


def slugify_word(word: str) -> str:
    s = str(word or '').lower().strip()
    s = re.sub(r"['’‘]", '', s)
    s = re.sub(r'[^a-z0-9]+', '-', s)
    return s.strip('-')


def main() -> None:
    if not IELTS65_PATH.exists():
        print(f'[ERROR] Missing {IELTS65_PATH}')
        sys.exit(1)

    rows = json.loads(IELTS65_PATH.read_text(encoding='utf-8'))
    i46_rows = json.loads(IELTS46_PATH.read_text(encoding='utf-8'))
    i46_words = {r[0].lower().strip() for r in i46_rows}
    oxford_rows = json.loads(OXFORD_PATH.read_text(encoding='utf-8'))
    oxford_cefr = {r[0].lower().strip(): r[6] for r in oxford_rows}

    errors: list[str] = []
    if not (250 <= len(rows) <= 300):
        errors.append(f'Expected 250-300 entries, got {len(rows)}')

    seen_words: set[str] = set()
    seen_ids: set[str] = set()
    topic_counts: dict[str, int] = {t: 0 for t in VALID_TOPICS}
    phrase_count = 0

    for idx, row in enumerate(rows):
        if not isinstance(row, list) or len(row) != 11:
            errors.append(
                f'Row {idx} invalid length (expected 11): {len(row) if isinstance(row, list) else type(row)}'
            )
            continue
        word, pos, ipa, meaning, ex_en, ex_vi, topic, band, cols, syns, wf = row
        w_clean = str(word).strip()
        w_key = w_clean.lower()

        if not w_clean:
            errors.append(f'Row {idx} empty word')
            continue

        if w_key in BANNED_CLICHE_C2:
            errors.append(f'Banned cliché C2 word in ielts6to65: {w_clean!r}')

        if w_key in seen_words:
            errors.append(f'Duplicate word inside ielts6to65: {w_clean!r}')
        seen_words.add(w_key)

        if w_key in i46_words:
            errors.append(f'Overlap with ielts4to6.json: {w_clean!r}')

        if topic not in VALID_TOPICS:
            errors.append(f'Invalid topic {topic!r} for {w_clean!r}')
        else:
            topic_counts[topic] += 1

        cid = f'ielts65:{slugify_word(topic)}:{slugify_word(w_clean)}'
        if cid in seen_ids:
            errors.append(f'Duplicate cardId: {cid}')
        seen_ids.add(cid)

        if band != '6.5':
            errors.append(f'Expected bandTarget "6.5", got {band!r} for {w_clean!r}')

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

        if not isinstance(cols, list) or len(cols) < 2:
            errors.append(f'Missing collocations (min 2) for {w_clean!r}')
        else:
            seen_cols: set[str] = set()
            for c in cols:
                if not isinstance(c, str) or not c.strip() or not c.isascii():
                    errors.append(f'Invalid collocation {c!r} for {w_clean!r}')
                    continue
                c_key = c.strip().lower()
                if c_key in seen_cols:
                    errors.append(f'Duplicate collocation {c!r} for {w_clean!r}')
                seen_cols.add(c_key)
                broken_reason = is_broken_template_collocation(w_clean, c)
                if broken_reason:
                    errors.append(f'Collocation {c!r} for {w_clean!r}: {broken_reason}')

        if not isinstance(syns, list) or len(syns) < 2:
            errors.append(f'Missing synonyms (min 2) for {w_clean!r}')
        else:
            seen_syns: set[str] = set()
            for s in syns:
                if not isinstance(s, str) or not s.strip() or not s.isascii():
                    errors.append(f'Invalid synonym {s!r} for {w_clean!r}')
                    continue
                s_key = s.strip().lower()
                if s_key == w_key:
                    errors.append(f'Self-synonym {s!r} for {w_clean!r}')
                if s_key in seen_syns:
                    errors.append(f'Duplicate synonym {s!r} for {w_clean!r}')
                seen_syns.add(s_key)

        if not isinstance(wf, list) or len(wf) < 1:
            errors.append(f'Missing wordFamily (min 1) for {w_clean!r}')
        else:
            seen_wf: set[str] = set()
            for item in wf:
                if not isinstance(item, str) or not item.strip() or not item.isascii():
                    errors.append(f'Invalid wordFamily {item!r} for {w_clean!r}')
                    continue
                item_clean = item.strip()
                if not WORD_FAMILY_RE.match(item_clean):
                    errors.append(f'Malformed wordFamily {item!r} for {w_clean!r}')
                wf_key = item_clean.lower()
                if wf_key in seen_wf:
                    errors.append(f'Duplicate wordFamily {item!r} for {w_clean!r}')
                seen_wf.add(wf_key)

        if ' ' in w_clean or '-' in w_clean:
            phrase_count += 1
        elif w_key in oxford_cefr and oxford_cefr[w_key] in ('a1-a2', 'b1'):
            errors.append(
                f'CEFR/band mismatch: {w_clean!r} is Oxford {oxford_cefr[w_key]} (too basic for Band 6.5)'
            )

    for t, cnt in sorted(topic_counts.items()):
        if cnt < 80:
            errors.append(f'Topic {t!r} has too few entries: {cnt} (min 80)')

    if errors:
        print(f'[FAIL] validate-ielts6to65.py found {len(errors)} error(s):')
        for err in errors[:60]:
            print(f'  - {err}')
        if len(errors) > 60:
            print(f'  ... and {len(errors) - 60} more')
        sys.exit(1)

    print(
        f'[PASS] ielts6to65.json: {len(rows)} entries '
        f'(hedging={topic_counts["hedging"]}, abstract={topic_counts["abstract"]}, '
        f'paraphrase={topic_counts["paraphrase"]}, phrases={phrase_count}, '
        f'0 overlap with ielts4to6.json)'
    )


if __name__ == '__main__':
    main()
