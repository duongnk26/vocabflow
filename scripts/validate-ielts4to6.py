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
OXFORD_ENRICH_PATH = REPO_ROOT / 'src' / 'data' / 'oxford3000Enrichment.json'

VALID_BANDS = {'4.5', '5.0', '5.5', '6.0'}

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
    if not IELTS_PATH.exists():
        print(f'[ERROR] Missing {IELTS_PATH}')
        sys.exit(1)

    rows = json.loads(IELTS_PATH.read_text(encoding='utf-8'))
    oxford_rows = json.loads(OXFORD_PATH.read_text(encoding='utf-8'))
    oxford_words = {r[0].lower().strip() for r in oxford_rows}
    oxford_cefr = {r[0].lower().strip(): r[6] for r in oxford_rows}

    errors: list[str] = []
    if not (600 <= len(rows) <= 820):
        errors.append(f'Expected 600-820 entries, got {len(rows)}')

    seen_words: set[str] = set()
    seen_ids: set[str] = set()
    topic_counts: dict[str, int] = {t: 0 for t in VALID_TOPICS}
    phrase_count = 0
    single_overlap = 0
    single_total = 0
    band_count = 0
    col_count = 0
    syn_count = 0
    wf_count = 0

    for idx, row in enumerate(rows):
        if not isinstance(row, list) or len(row) != 11:
            errors.append(f'Row {idx} invalid length (expected 11): {len(row) if isinstance(row, list) else type(row)}')
            continue
        word, pos, ipa, meaning, ex_en, ex_vi, topic, band, cols, syns, wf = row
        w_clean = str(word).strip()
        w_key = w_clean.lower()

        if band not in VALID_BANDS:
            errors.append(f'Invalid bandTarget {band!r} for {w_clean!r}')
        else:
            band_count += 1

        if not isinstance(cols, list) or len(cols) < 2:
            errors.append(f'Missing collocations (min 2) for {w_clean!r}')
        else:
            col_count += 1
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

        if isinstance(syns, list) and len(syns) > 0:
            syn_count += 1
            for s in syns:
                if not isinstance(s, str) or not s.strip() or not s.isascii():
                    errors.append(f'Invalid synonym {s!r} for {w_clean!r}')
                elif s.lower().strip() == w_key:
                    errors.append(f'Self-synonym {s!r} for {w_clean!r}')

        if isinstance(wf, list) and len(wf) > 0:
            wf_count += 1
            for item in wf:
                if not isinstance(item, str) or not item.strip() or not item.isascii():
                    errors.append(f'Invalid wordFamily {item!r} for {w_clean!r}')
                elif not WORD_FAMILY_RE.match(item.strip()):
                    errors.append(f'Malformed wordFamily {item!r} for {w_clean!r}')

        if ' ' not in w_clean and '-' not in w_clean and w_key in oxford_cefr:
            cefr = oxford_cefr[w_key]
            if cefr in ('a1-a2', 'b1') and band == '6.0':
                errors.append(f'CEFR/band mismatch: {w_clean!r} is Oxford {cefr} but bandTarget is 6.0')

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

    syn_ratio = syn_count / max(1, len(rows))
    wf_ratio = wf_count / max(1, len(rows))
    if syn_ratio < 0.80:
        errors.append(f'Synonyms coverage too low: {syn_ratio:.1%} (min 80%)')
    if wf_ratio < 0.45:
        errors.append(f'WordFamily coverage too low: {wf_ratio:.1%} (min 45%)')

    # Validate Oxford 3000 B1/B2 sidecar enrichment
    if not OXFORD_ENRICH_PATH.exists():
        errors.append(f'Missing {OXFORD_ENRICH_PATH}')
        ox_enrich_count = 0
    else:
        ox_enrich = json.loads(OXFORD_ENRICH_PATH.read_text(encoding='utf-8'))
        ox_b1b2 = {r[0].lower().strip() for r in oxford_rows if r[6] in ('b1', 'b2')}
        ox_enrich_count = len(ox_enrich)
        if ox_enrich_count < 250:
            errors.append(f'Oxford 3000 enrichment too small: {ox_enrich_count} (min 250)')
        for k, val in ox_enrich.items():
            if k not in ox_b1b2:
                errors.append(f'Oxford enrichment key not in B1/B2: {k!r}')
            if not isinstance(val, list) or len(val) != 4:
                errors.append(f'Oxford enrichment invalid tuple for {k!r}')
                continue
            b, cs, ss, wfs = val
            if b not in VALID_BANDS or not isinstance(cs, list) or len(cs) < 2:
                errors.append(f'Oxford enrichment invalid band/collocations for {k!r}')
            else:
                seen_ox_cols: set[str] = set()
                for c in cs:
                    if not isinstance(c, str) or not c.strip() or not c.isascii():
                        errors.append(f'Oxford enrichment invalid collocation {c!r} for {k!r}')
                        continue
                    c_key = c.strip().lower()
                    if c_key in seen_ox_cols:
                        errors.append(f'Oxford enrichment duplicate collocation {c!r} for {k!r}')
                    seen_ox_cols.add(c_key)
                    broken_reason = is_broken_template_collocation(k, c)
                    if broken_reason:
                        errors.append(f'Oxford enrichment collocation {c!r} for {k!r}: {broken_reason}')
            if isinstance(ss, list):
                for s in ss:
                    if isinstance(s, str) and s.strip().lower() == k:
                        errors.append(f'Oxford enrichment self-synonym {s!r} for {k!r}')
            if isinstance(wfs, list):
                for item in wfs:
                    if not isinstance(item, str) or not WORD_FAMILY_RE.match(item.strip()):
                        errors.append(f'Oxford enrichment malformed wordFamily {item!r} for {k!r}')

    print(f'Total entries: {len(rows)} (unique cardIds: {len(seen_ids)})')
    print(f'Phrases/collocations: {phrase_count}/{len(rows)} ({phrase_ratio:.1%})')
    print(f'Lexical enrichment: band={band_count}/{len(rows)}, collocations={col_count}/{len(rows)}, synonyms={syn_count}/{len(rows)} ({syn_ratio:.1%}), wordFamily={wf_count}/{len(rows)} ({wf_ratio:.1%})')
    print(f'Oxford 3000 B1/B2 sidecar enrichment: {ox_enrich_count} entries')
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
