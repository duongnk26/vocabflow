#!/usr/bin/env python3
"""Quality gate validator for src/data/listeningDistractors.json and its audio manifest."""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
ITEMS_PATH = REPO_ROOT / 'src' / 'data' / 'listeningDistractors.json'
MANIFEST_PATH = REPO_ROOT / 'src' / 'data' / 'listeningAudioManifest.json'
PUBLIC_DIR = REPO_ROOT / 'public'

VALID_PARTS = {'part3', 'part4'}
VALID_BANDS = {'5.0', '5.5', '6.0', '6.5'}
VALID_TRAPS = {'self_correction', 'speaker_disagreement', 'criteria_elimination'}
VALID_SPEAKERS = {'A', 'B'}

COMMA_SPLICE_RE = re.compile(
    r',\s+(however|therefore|moreover|furthermore|nevertheless)\b',
    flags=re.IGNORECASE,
)
FORMAL_LINKER_RE = re.compile(r'\b(Furthermore|Moreover|Nevertheless|Therefore)\b')
WORD_RE = re.compile(r"[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*")


def count_words(text: str) -> int:
    return len(WORD_RE.findall(text))


def check_pivot_boundary(text: str, pivot: str) -> str | None:
    """Verify pivot appears without causing mid-word/mid-clause SSML break risk."""
    idx = text.lower().find(pivot.lower())
    if idx == -1:
        return None
    if idx == 0:
        return None
    prefix = text[:idx].rstrip()
    if prefix and prefix[-1] in '.!?—–:;,':
        return None
    # If pivot sits mid-clause right after an alphanumeric character, flag if it looks like a split word
    before_raw = text[idx - 1]
    if before_raw.isalnum():
        return f'pivotPhrase {pivot!r} starts mid-word in {text[max(0, idx - 10):idx + len(pivot) + 10]!r}'
    return None


def main() -> None:
    errors: list[str] = []

    if not ITEMS_PATH.exists():
        print(f'Missing {ITEMS_PATH}')
        sys.exit(1)
    if not MANIFEST_PATH.exists():
        print(f'Missing {MANIFEST_PATH}')
        sys.exit(1)

    items = json.loads(ITEMS_PATH.read_text(encoding='utf-8'))
    manifest_raw = json.loads(MANIFEST_PATH.read_text(encoding='utf-8'))
    manifest_entries = manifest_raw.get('entries', {}) if isinstance(manifest_raw, dict) else {}

    if not isinstance(items, list) or len(items) < 72:
        errors.append(f'Expected >= 72 items, got {len(items) if isinstance(items, list) else type(items)}')

    seen_ids: set[str] = set()
    expected_keys: set[str] = set()
    part_counts = Counter()
    band_counts = Counter()
    trap_counts = Counter()
    total_turns = 0

    for idx, item in enumerate(items if isinstance(items, list) else []):
        iid = str(item.get('id', '')).strip()
        if not iid or iid in seen_ids:
            errors.append(f'Item[{idx}] invalid/duplicate id: {iid!r}')
        seen_ids.add(iid)

        part = item.get('part')
        band = item.get('band')
        trap = item.get('trapType')
        if part not in VALID_PARTS:
            errors.append(f'{iid}: invalid part {part!r}')
        else:
            part_counts[part] += 1
        if band not in VALID_BANDS:
            errors.append(f'{iid}: invalid band {band!r}')
        else:
            band_counts[band] += 1
        if trap not in VALID_TRAPS:
            errors.append(f'{iid}: invalid trapType {trap!r}')
        else:
            trap_counts[trap] += 1

        for field in ('question', 'topic', 'pivotPhrase', 'explanationVi'):
            if not str(item.get(field, '')).strip():
                errors.append(f'{iid}: empty {field}')

        turns = item.get('turns', [])
        if not isinstance(turns, list) or len(turns) == 0:
            errors.append(f'{iid}: empty turns')
            continue

        speakers = set()
        total_words = 0
        pivot = str(item.get('pivotPhrase', '')).strip()
        pivot_found = False

        for tidx, turn in enumerate(turns):
            total_turns += 1
            speaker = turn.get('speaker')
            label = str(turn.get('speakerLabel', '')).strip()
            text = str(turn.get('text', '')).strip()
            if speaker not in VALID_SPEAKERS:
                errors.append(f'{iid}[t{tidx}]: invalid speaker {speaker!r}')
            else:
                speakers.add(speaker)
            if not label:
                errors.append(f'{iid}[t{tidx}]: empty speakerLabel')
            if not text:
                errors.append(f'{iid}[t{tidx}]: empty text')
                continue

            total_words += count_words(text)
            if pivot and pivot.lower() in text.lower():
                pivot_found = True
                boundary_err = check_pivot_boundary(text, pivot)
                if boundary_err:
                    errors.append(f'{iid}[t{tidx}]: {boundary_err}')

            if COMMA_SPLICE_RE.search(text):
                errors.append(f'{iid}[t{tidx}]: comma splice conjunctive adverb found')
            if FORMAL_LINKER_RE.search(text):
                errors.append(f'{iid}[t{tidx}]: formal essay linker found in spoken script')

            audio_key = f'listening:{iid}:{tidx}'
            expected_keys.add(audio_key)
            entry = manifest_entries.get(audio_key)
            if not isinstance(entry, dict):
                errors.append(f'{iid}[t{tidx}]: missing manifest entry {audio_key!r}')
            else:
                url = str(entry.get('url', '')).strip()
                if not url:
                    errors.append(f'{iid}[t{tidx}]: manifest entry missing url')
                else:
                    audio_path = PUBLIC_DIR / url.lstrip('/')
                    if not audio_path.exists():
                        errors.append(f'{iid}[t{tidx}]: missing audio file {audio_path}')
                    elif audio_path.stat().st_size <= 0:
                        errors.append(f'{iid}[t{tidx}]: empty audio file {audio_path}')

        if part == 'part3' and (len(turns) < 2 or not {'A', 'B'}.issubset(speakers)):
            errors.append(f'{iid}: part3 must have >= 2 turns with speakers A and B')
        if part == 'part4' and len(turns) != 1:
            errors.append(f'{iid}: part4 must have exactly 1 turn, got {len(turns)}')
        if total_words < 40:
            errors.append(f'{iid}: total word count {total_words} < 40')
        if pivot and not pivot_found:
            errors.append(f'{iid}: pivotPhrase {pivot!r} not found in any turn')

        opts = item.get('options', [])
        if not isinstance(opts, list) or len(opts) != 4:
            errors.append(f'{iid}: expected 4 options')
        elif len({str(o).strip().lower() for o in opts if str(o).strip()}) != 4:
            errors.append(f'{iid}: options must be 4 unique non-empty strings')

        ci = item.get('correctIndex')
        di = item.get('distractorIndex')
        if ci not in (0, 1, 2, 3) or di not in (0, 1, 2, 3) or ci == di:
            errors.append(f'{iid}: invalid correctIndex={ci} / distractorIndex={di}')

    orphan_keys = sorted(set(manifest_entries.keys()) - expected_keys)
    for ok in orphan_keys:
        errors.append(f'Orphan manifest entry: {ok!r}')

    print(f'[Listening] items={len(seen_ids)}, turns={total_turns}, manifest={len(manifest_entries)}')
    print(f'  parts={dict(sorted(part_counts.items()))}')
    print(f'  bands={dict(sorted(band_counts.items()))}')
    print(f'  traps={dict(sorted(trap_counts.items()))}')

    if errors:
        print(f'\n[LISTENING QUALITY GATE FAILED] {len(errors)} errors:')
        for e in errors[:50]:
            print('  -', e)
        sys.exit(1)

    print('\n[LISTENING QUALITY GATE PASSED]')


if __name__ == '__main__':
    main()
