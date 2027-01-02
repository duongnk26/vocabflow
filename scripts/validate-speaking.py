#!/usr/bin/env python3
"""Quality gate validator for src/data/speakingCueCards.json and its audio manifest."""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
CARDS_PATH = REPO_ROOT / 'src' / 'data' / 'speakingCueCards.json'
MANIFEST_PATH = REPO_ROOT / 'src' / 'data' / 'speakingAudioManifest.json'
PUBLIC_DIR = REPO_ROOT / 'public'

CLICHE_RE = re.compile(
    r'\b(plethora|ubiquitous|myriad|double-edged sword|in conclusion|moreover|furthermore|nevertheless|consequently)\b',
    flags=re.IGNORECASE,
)


def main() -> None:
    errors: list[str] = []

    if not CARDS_PATH.exists():
        print(f'Missing {CARDS_PATH}')
        sys.exit(1)
    if not MANIFEST_PATH.exists():
        print(f'Missing {MANIFEST_PATH}')
        sys.exit(1)

    cards = json.loads(CARDS_PATH.read_text(encoding='utf-8'))
    manifest_raw = json.loads(MANIFEST_PATH.read_text(encoding='utf-8'))
    manifest_entries = manifest_raw.get('entries', {}) if isinstance(manifest_raw, dict) else {}

    if not isinstance(cards, list) or len(cards) < 24:
        errors.append(f'Expected >= 24 cue cards, got {len(cards) if isinstance(cards, list) else type(cards)}')

    seen_card_ids: set[str] = set()
    seen_p3_ids: set[str] = set()
    expected_keys: set[str] = set()
    topic_counts = Counter()
    total_p3 = 0

    for idx, card in enumerate(cards if isinstance(cards, list) else []):
        cid = str(card.get('id', '')).strip()
        if not cid or cid in seen_card_ids:
            errors.append(f'Card[{idx}]: invalid/duplicate id {cid!r}')
        seen_card_ids.add(cid)

        topic_id = str(card.get('topicId', '')).strip()
        if not topic_id:
            errors.append(f'{cid}: empty topicId')
        else:
            topic_counts[topic_id] += 1

        for field in ('titleEn', 'titleVi', 'prompt'):
            if not str(card.get(field, '')).strip():
                errors.append(f'{cid}: empty {field}')

        bullets = card.get('bullets', [])
        if not isinstance(bullets, list) or len(bullets) != 4 or not all(str(b).strip() for b in bullets):
            errors.append(f'{cid}: expected 4 non-empty bullets')

        hints = card.get('ideaHintsVi', [])
        if not isinstance(hints, list) or len(hints) < 3 or not all(str(h).strip() for h in hints):
            errors.append(f'{cid}: expected >= 3 non-empty ideaHintsVi')

        collocs = card.get('fallbackCollocations', [])
        if not isinstance(collocs, list) or len(collocs) < 4:
            errors.append(f'{cid}: expected >= 4 fallbackCollocations')
        else:
            low_c = [str(c).strip().lower() for c in collocs if str(c).strip()]
            if len(low_c) != len(collocs) or len(set(low_c)) != len(collocs):
                errors.append(f'{cid}: fallbackCollocations must be unique non-empty strings')

        # Check spoken-register hygiene for Part 2
        for field_label, text in (
            ('prompt', str(card.get('prompt', ''))),
            ('bullets', ' '.join(str(b) for b in bullets)),
            ('fallbackCollocations', ' '.join(str(c) for c in collocs)),
        ):
            match = CLICHE_RE.search(text)
            if match:
                errors.append(f'{cid} ({field_label}): essay cliché {match.group(0)!r} found')

        p2_key = f'speaking:p2:{cid}'
        expected_keys.add(p2_key)
        raw_url = manifest_entries.get(p2_key)
        url = raw_url.get('url', '') if isinstance(raw_url, dict) else (raw_url if isinstance(raw_url, str) else '')
        url = str(url).strip()
        audio_path = PUBLIC_DIR / url.lstrip('/')
        if not url:
            errors.append(f'{cid}: missing manifest entry {p2_key!r}')
        elif not audio_path.exists() or audio_path.stat().st_size <= 0:
            errors.append(f'{cid}: missing or empty audio file for {p2_key!r} ({url!r})')

        part3 = card.get('part3', [])
        if not isinstance(part3, list) or len(part3) != 3:
            errors.append(f'{cid}: expected exactly 3 part3 questions, got {len(part3) if isinstance(part3, list) else type(part3)}')
            continue

        for q in part3:
            total_p3 += 1
            qid = str(q.get('id', '')).strip()
            if not qid or qid in seen_p3_ids:
                errors.append(f'{cid}: invalid/duplicate part3 id {qid!r}')
            seen_p3_ids.add(qid)
            for field in ('questionEn', 'questionVi', 'frameEn', 'keyIdeaVi'):
                if not str(q.get(field, '')).strip():
                    errors.append(f'{qid}: empty {field}')
            for field in ('questionEn', 'frameEn'):
                match = CLICHE_RE.search(str(q.get(field, '')))
                if match:
                    errors.append(f'{qid} ({field}): essay cliché {match.group(0)!r} found')

            p3_key = f'speaking:p3:{qid}'
            expected_keys.add(p3_key)
            p3_raw_url = manifest_entries.get(p3_key)
            p3_url = p3_raw_url.get('url', '') if isinstance(p3_raw_url, dict) else (p3_raw_url if isinstance(p3_raw_url, str) else '')
            p3_url = str(p3_url).strip()
            p3_audio_path = PUBLIC_DIR / p3_url.lstrip('/')
            if not p3_url:
                errors.append(f'{qid}: missing manifest entry {p3_key!r}')
            elif not p3_audio_path.exists() or p3_audio_path.stat().st_size <= 0:
                errors.append(f'{qid}: missing or empty audio file for {p3_key!r} ({p3_url!r})')

    orphan_keys = sorted(set(manifest_entries.keys()) - expected_keys)
    for ok in orphan_keys:
        errors.append(f'Orphan manifest entry: {ok!r}')

    print(f'[Speaking] cards={len(seen_card_ids)}, part3={total_p3}, manifest={len(manifest_entries)}')
    print(f'  topics={dict(sorted(topic_counts.items()))}')

    if errors:
        print(f'\n[SPEAKING QUALITY GATE FAILED] {len(errors)} errors:')
        for e in errors[:50]:
            print('  -', e)
        sys.exit(1)

    print('\n[SPEAKING QUALITY GATE PASSED]')


if __name__ == '__main__':
    main()
