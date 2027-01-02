#!/usr/bin/env python3
"""Quality gate validator for src/data/writing*.json datasets."""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / 'src' / 'data'

TASK1_PATH = DATA_DIR / 'writingTask1.json'
TASK2_PATH = DATA_DIR / 'writingTask2.json'
GUIDED_PATH = DATA_DIR / 'writingGuided.json'
PARAGRAPHS_PATH = DATA_DIR / 'writingParagraphs.json'
ERROR_HUNT_PATH = DATA_DIR / 'writingErrorHunt.json'

VALID_BANDS = {'4.5', '5.5', '6.0'}
VALID_ERROR_HUNT_BANDS = {'5.5', '6.0', '6.5'}
EXPECTED_ERROR_HUNT_CATEGORIES = {
    'word_form': 20,
    'active_passive': 15,
    'cohesion': 15,
    'agreement_tense': 10,
}
VALID_TASK1_FOCUS = {'trend_prep', 'overview', 'comparison', 'proportion'}
VALID_VISUAL_TYPES = {'bar', 'line', 'table'}
VALID_TASK2_MODES = {'connector', 'avoid_repeat', 'sentence_build'}
VALID_GUIDED_TOPICS = {
    'cities',
    'culture',
    'economy',
    'education',
    'environment',
    'health',
    'society',
    'technology',
    'work',
}
VALID_PARAGRAPH_TYPES = {'task2_peel', 'task1_overview'}
WORD_RE = re.compile(r"[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*")


def count_words(text: str) -> int:
    return len(WORD_RE.findall(text))


def is_number(val: object) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool)


def validate_visual(owner_id: str, visual: object, errors: list[str]) -> None:
    if not isinstance(visual, dict):
        errors.append(f'{owner_id}: visual must be an object')
        return
    if visual.get('type') not in VALID_VISUAL_TYPES:
        errors.append(f'{owner_id}: invalid visual.type {visual.get("type")!r}')
    if not str(visual.get('title', '')).strip():
        errors.append(f'{owner_id}: empty visual.title')
    if not str(visual.get('unit', '')).strip():
        errors.append(f'{owner_id}: empty visual.unit')
    points = visual.get('points')
    if not isinstance(points, list) or len(points) == 0:
        errors.append(f'{owner_id}: visual.points must be non-empty list')
        return
    series_labels = visual.get('seriesLabels')
    has_two_series = isinstance(series_labels, list) and len(series_labels) == 2
    if series_labels is not None and not (
        isinstance(series_labels, list)
        and len(series_labels) == 2
        and all(str(s).strip() for s in series_labels)
    ):
        errors.append(f'{owner_id}: invalid visual.seriesLabels {series_labels!r}')
    for pidx, pt in enumerate(points):
        if not isinstance(pt, dict):
            errors.append(f'{owner_id}: visual.points[{pidx}] must be an object')
            continue
        if not str(pt.get('label', '')).strip():
            errors.append(f'{owner_id}: visual.points[{pidx}] empty label')
        if not is_number(pt.get('value')):
            errors.append(f'{owner_id}: visual.points[{pidx}] non-numeric value {pt.get("value")!r}')
        if has_two_series and not is_number(pt.get('secondaryValue')):
            errors.append(f'{owner_id}: visual.points[{pidx}] missing numeric secondaryValue')


def validate_task1(errors: list[str]) -> None:
    items = json.loads(TASK1_PATH.read_text(encoding='utf-8'))
    if not isinstance(items, list) or len(items) < 30:
        errors.append(f'writingTask1: expected >= 30 items, got {len(items) if isinstance(items, list) else type(items)}')
        return

    seen: set[str] = set()
    vtypes = Counter()
    for idx, item in enumerate(items):
        iid = str(item.get('id', '')).strip()
        if not iid or iid in seen:
            errors.append(f'Task1[{idx}]: invalid/duplicate id {iid!r}')
        seen.add(iid)
        if item.get('mode') != 'task1_data':
            errors.append(f'{iid}: invalid mode {item.get("mode")!r}')
        if item.get('band') not in VALID_BANDS:
            errors.append(f'{iid}: invalid band {item.get("band")!r}')
        if item.get('focus') not in VALID_TASK1_FOCUS:
            errors.append(f'{iid}: invalid focus {item.get("focus")!r}')
        validate_visual(iid, item.get('visual'), errors)
        if isinstance(item.get('visual'), dict):
            vtypes[item['visual'].get('type')] += 1
        opts = item.get('options', [])
        if not isinstance(opts, list) or len(opts) != 4:
            errors.append(f'{iid}: expected 4 options')
        elif len({str(o).strip().lower() for o in opts if str(o).strip()}) != 4:
            errors.append(f'{iid}: options must be 4 unique non-empty strings')
        if item.get('correctIndex') not in (0, 1, 2, 3):
            errors.append(f'{iid}: invalid correctIndex {item.get("correctIndex")!r}')
        for f in ('promptEn', 'promptVi', 'fullSentenceEn', 'explainVi'):
            if not str(item.get(f, '')).strip():
                errors.append(f'{iid}: empty {f}')

    print(f'[WritingTask1] total={len(items)}, visuals={dict(sorted(vtypes.items()))}')


def validate_task2(errors: list[str]) -> None:
    items = json.loads(TASK2_PATH.read_text(encoding='utf-8'))
    if not isinstance(items, list) or len(items) < 105:
        errors.append(f'writingTask2: expected >= 105 items, got {len(items) if isinstance(items, list) else type(items)}')
        return

    seen: set[str] = set()
    modes = Counter()
    for idx, item in enumerate(items):
        iid = str(item.get('id', '')).strip()
        if not iid or iid in seen:
            errors.append(f'Task2[{idx}]: invalid/duplicate id {iid!r}')
        seen.add(iid)
        mode = item.get('mode')
        if mode not in VALID_TASK2_MODES:
            errors.append(f'{iid}: invalid mode {mode!r}')
            continue
        modes[mode] += 1
        if item.get('band') not in VALID_BANDS:
            errors.append(f'{iid}: invalid band {item.get("band")!r}')
        for f in ('promptEn', 'promptVi', 'fullSentenceEn', 'explainVi'):
            if not str(item.get(f, '')).strip():
                errors.append(f'{iid}: empty {f}')

        if mode in ('connector', 'avoid_repeat'):
            opts = item.get('options', [])
            if not isinstance(opts, list) or len(opts) != 4:
                errors.append(f'{iid}: expected 4 options')
            elif len({str(o).strip().lower() for o in opts if str(o).strip()}) != 4:
                errors.append(f'{iid}: options must be 4 unique non-empty strings')
            if item.get('correctIndex') not in (0, 1, 2, 3):
                errors.append(f'{iid}: invalid correctIndex {item.get("correctIndex")!r}')
        else:
            chunks = item.get('chunks', [])
            order = item.get('correctOrder', [])
            if not isinstance(chunks, list) or len(chunks) == 0:
                errors.append(f'{iid}: empty chunks')
            elif not isinstance(order, list) or len(order) != len(chunks):
                errors.append(f'{iid}: len(correctOrder) != len(chunks)')
            elif sorted(order) != list(range(len(chunks))):
                errors.append(f'{iid}: correctOrder must be a permutation of 0..{len(chunks) - 1}')

    print(f'[WritingTask2] total={len(items)}, modes={dict(sorted(modes.items()))}')


def validate_guided(errors: list[str]) -> None:
    items = json.loads(GUIDED_PATH.read_text(encoding='utf-8'))
    if not isinstance(items, list) or len(items) < 25:
        errors.append(f'writingGuided: expected >= 25 items, got {len(items) if isinstance(items, list) else type(items)}')
        return

    seen: set[str] = set()
    for idx, item in enumerate(items):
        iid = str(item.get('id', '')).strip()
        if not iid or iid in seen:
            errors.append(f'Guided[{idx}]: invalid/duplicate id {iid!r}')
        seen.add(iid)
        if item.get('mode') != 'guided_write':
            errors.append(f'{iid}: invalid mode {item.get("mode")!r}')
        if item.get('topicId') not in VALID_GUIDED_TOPICS:
            errors.append(f'{iid}: invalid topicId {item.get("topicId")!r}')
        if item.get('band') not in VALID_BANDS:
            errors.append(f'{iid}: invalid band {item.get("band")!r}')
        targets = item.get('fallbackTargets', [])
        if not isinstance(targets, list) or len(targets) == 0 or not all(str(t).strip() for t in targets):
            errors.append(f'{iid}: invalid fallbackTargets')
        sample = str(item.get('sampleAnswerEn', '')).strip()
        if count_words(sample) < 10:
            errors.append(f'{iid}: sampleAnswerEn < 10 words')
        for f in ('promptEn', 'promptVi', 'structureNameVi', 'structureHintEn', 'explainVi'):
            if not str(item.get(f, '')).strip():
                errors.append(f'{iid}: empty {f}')

    print(f'[WritingGuided] total={len(items)}')


def validate_paragraphs(errors: list[str]) -> None:
    items = json.loads(PARAGRAPHS_PATH.read_text(encoding='utf-8'))
    if not isinstance(items, list) or len(items) < 18:
        errors.append(f'writingParagraphs: expected >= 18 items, got {len(items) if isinstance(items, list) else type(items)}')
        return

    seen: set[str] = set()
    ttypes = Counter()
    for idx, item in enumerate(items):
        iid = str(item.get('id', '')).strip()
        if not iid or iid in seen:
            errors.append(f'Paragraph[{idx}]: invalid/duplicate id {iid!r}')
        seen.add(iid)
        ttype = item.get('taskType')
        if ttype not in VALID_PARAGRAPH_TYPES:
            errors.append(f'{iid}: invalid taskType {ttype!r}')
            continue
        ttypes[ttype] += 1
        if item.get('band') not in VALID_BANDS:
            errors.append(f'{iid}: invalid band {item.get("band")!r}')
        if ttype == 'task2_peel' and item.get('topicId') not in VALID_GUIDED_TOPICS:
            errors.append(f'{iid}: task2_peel invalid/missing topicId {item.get("topicId")!r}')
        if ttype == 'task1_overview':
            validate_visual(iid, item.get('visual'), errors)
        min_w = item.get('minWords', 0)
        max_w = item.get('maxWords', 0)
        min_s = item.get('minSentences', 0)
        if not (isinstance(min_w, int) and isinstance(max_w, int) and 0 < min_w < max_w):
            errors.append(f'{iid}: invalid minWords/maxWords ({min_w}, {max_w})')
        if not (isinstance(min_s, int) and min_s >= 2):
            errors.append(f'{iid}: invalid minSentences {min_s!r}')
        hints = item.get('peelHintsVi')
        if not isinstance(hints, dict):
            errors.append(f'{iid}: peelHintsVi must be an object')
        else:
            for k in ('point', 'explain', 'example', 'link'):
                if not str(hints.get(k, '')).strip():
                    errors.append(f'{iid}: peelHintsVi.{k} empty')
        targets = item.get('fallbackTargets', [])
        if not isinstance(targets, list) or len(targets) == 0 or not all(str(t).strip() for t in targets):
            errors.append(f'{iid}: invalid fallbackTargets')
        for f in ('promptEn', 'promptVi', 'sampleBand6En', 'sampleNotesVi'):
            if not str(item.get(f, '')).strip():
                errors.append(f'{iid}: empty {f}')
        swc = count_words(str(item.get('sampleBand6En', '')))
        if isinstance(min_w, int) and isinstance(max_w, int) and 0 < min_w < max_w:
            if not (min_w <= swc <= max_w):
                errors.append(f'{iid}: sampleBand6En wordCount={swc} outside [{min_w}, {max_w}]')

    print(f'[WritingParagraphs] total={len(items)}, taskTypes={dict(sorted(ttypes.items()))}')


def join_error_hunt_segments(segments: list[str]) -> str:
    joined = ' '.join(str(s).strip() for s in segments if str(s).strip())
    return re.sub(r'\s+([.,;:?!])', r'\1', joined)


def validate_error_hunt(errors: list[str]) -> None:
    items = json.loads(ERROR_HUNT_PATH.read_text(encoding='utf-8'))
    if not isinstance(items, list) or len(items) != 60:
        errors.append(
            f'writingErrorHunt: expected 60 items, got {len(items) if isinstance(items, list) else type(items)}'
        )
        return

    seen: set[str] = set()
    cats = Counter()
    bands = Counter()
    for idx, item in enumerate(items):
        iid = str(item.get('id', '')).strip()
        if not iid or iid in seen:
            errors.append(f'ErrorHunt[{idx}]: invalid/duplicate id {iid!r}')
        seen.add(iid)

        cat = item.get('category')
        if cat not in EXPECTED_ERROR_HUNT_CATEGORIES:
            errors.append(f'{iid}: invalid category {cat!r}')
        else:
            cats[cat] += 1

        band = item.get('band')
        if band not in VALID_ERROR_HUNT_BANDS:
            errors.append(f'{iid}: invalid band {band!r}')
        else:
            bands[band] += 1

        segs = item.get('segments')
        err_idx = item.get('errorSegmentIndex')
        if not isinstance(segs, list) or len(segs) < 3:
            errors.append(f'{iid}: segments must be a list of >= 3 strings')
            continue
        if not isinstance(err_idx, int) or not (0 <= err_idx < len(segs)):
            errors.append(f'{iid}: invalid errorSegmentIndex {err_idx!r}')
            continue

        opts = item.get('options')
        ci = item.get('correctIndex')
        if not isinstance(opts, list) or len(opts) != 4:
            errors.append(f'{iid}: expected 4 options')
            continue
        if len({str(o).strip().lower() for o in opts if str(o).strip()}) != 4:
            errors.append(f'{iid}: options must be 4 unique non-empty strings')
        if ci not in (0, 1, 2, 3):
            errors.append(f'{iid}: invalid correctIndex {ci!r}')
            continue

        primary = str(opts[ci]).strip()
        fixes = item.get('acceptedFixes')
        if not isinstance(fixes, list) or not all(str(f).strip() for f in fixes):
            errors.append(f'{iid}: acceptedFixes must be a non-empty list of strings')
        elif primary not in [str(f).strip() for f in fixes]:
            errors.append(f'{iid}: primary option {primary!r} missing from acceptedFixes')

        rebuilt_segs = list(segs)
        rebuilt_segs[err_idx] = primary
        rebuilt = join_error_hunt_segments(rebuilt_segs)
        expected_sentence = str(item.get('correctedSentenceEn', '')).strip()
        if rebuilt != expected_sentence:
            errors.append(
                f'{iid}: reconstructed sentence {rebuilt!r} != correctedSentenceEn {expected_sentence!r}'
            )

        for field in ('topic', 'ruleTipVi', 'explainVi'):
            if not str(item.get(field, '')).strip():
                errors.append(f'{iid}: empty {field}')

    for cat, req_count in EXPECTED_ERROR_HUNT_CATEGORIES.items():
        if cats[cat] != req_count:
            errors.append(f'writingErrorHunt: category {cat!r} has {cats[cat]}, expected {req_count}')

    print(f'[WritingErrorHunt] total={len(items)}, categories={dict(sorted(cats.items()))}, bands={dict(sorted(bands.items()))}')


def main() -> None:
    errors: list[str] = []
    for path in (TASK1_PATH, TASK2_PATH, GUIDED_PATH, PARAGRAPHS_PATH, ERROR_HUNT_PATH):
        if not path.exists():
            errors.append(f'Missing {path}')
    if not errors:
        validate_task1(errors)
        validate_task2(errors)
        validate_guided(errors)
        validate_paragraphs(errors)
        validate_error_hunt(errors)

    if errors:
        print(f'\n[WRITING QUALITY GATE FAILED] {len(errors)} errors:')
        for e in errors[:50]:
            print('  -', e)
        sys.exit(1)

    print('\n[WRITING QUALITY GATE PASSED]')


if __name__ == '__main__':
    main()
