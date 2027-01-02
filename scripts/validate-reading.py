#!/usr/bin/env python3
"""Quality gate validator for src/data/readingPassages.json and src/data/readingSentences.json."""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
PASSAGES_PATH = REPO_ROOT / 'src' / 'data' / 'readingPassages.json'
SENTENCES_PATH = REPO_ROOT / 'src' / 'data' / 'readingSentences.json'

VALID_BANDS = {'4.5', '5.0', '5.5', '6.0'}
VALID_SENTENCE_BANDS = {'4.5', '5.0', '5.5', '6.0', '6.5'}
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
    'science',
    'history',
    'nature',
}
VALID_QTYPES = {'tfng', 'gap_fill', 'heading_match', 'mcq_detail'}
VALID_TFNG_TRAPS = {
    'direct_contradiction',
    'false_vs_not_given',
    'qualifier_extreme',
    'cause_effect_swap',
    'time_or_scope_shift',
    'paraphrase_true',
}
VALID_PARAPHRASE_RELATIONS = {'paraphrase', 'contradiction'}
EXTREME_QUALIFIER_RE = re.compile(
    r'\b(all|every|only|never|always|sole|purely|completely|entire|permanently|alone|most)\b',
    flags=re.IGNORECASE,
)
INTERROGATIVE_YNNG_RE = re.compile(
    r'^\s*(Does the writer|Does the passage|Do the )\b',
    flags=re.IGNORECASE,
)
VALID_TFNG_ANS = {'TRUE', 'FALSE', 'NOT GIVEN'}
VALID_YNNG_ANS = {'YES', 'NO', 'NOT GIVEN'}
VALID_SENTENCE_TYPES = {'sentence_paraphrase', 'pronoun_reference'}
VALID_TRANSFORM_TAGS = {
    'active_passive',
    'nominalization',
    'cause_effect',
    'concession_comparison',
    'pronoun_this',
    'pronoun_they_it',
    'pronoun_former_latter',
}


def count_words(text: str) -> int:
    return len(re.findall(r"[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*", text))


def contains_whole_phrase(haystack: str, needle: str) -> bool:
    pattern = r'(?<![A-Za-z0-9])' + re.escape(needle.strip()) + r'(?![A-Za-z0-9])'
    return re.search(pattern, haystack, flags=re.IGNORECASE) is not None


def validate_passages(errors: list[str]) -> None:
    if not PASSAGES_PATH.exists():
        errors.append(f'Missing {PASSAGES_PATH}')
        return

    passages = json.loads(PASSAGES_PATH.read_text(encoding='utf-8'))
    if not isinstance(passages, list) or len(passages) < 36:
        errors.append(f'Expected >= 36 passages, got {len(passages) if isinstance(passages, list) else type(passages)}')
        return

    seen_pids: set[str] = set()
    seen_qids: set[str] = set()
    topic_counts = Counter()
    band_counts = Counter()
    qtype_counts = Counter()
    tfng_ans_counts = Counter()
    total_questions = 0

    for idx, p in enumerate(passages):
        pid = p.get('id', '')
        if not pid or pid in seen_pids:
            errors.append(f'Passage[{idx}] invalid/duplicate id: {pid!r}')
        seen_pids.add(pid)

        topic = p.get('topic')
        band = p.get('band')
        if topic not in VALID_TOPICS:
            errors.append(f'{pid}: invalid topic {topic!r}')
        else:
            topic_counts[topic] += 1
        if band not in VALID_BANDS:
            errors.append(f'{pid}: invalid band {band!r}')
        else:
            band_counts[band] += 1

        if not str(p.get('title', '')).strip():
            errors.append(f'{pid}: empty title')

        sentences = p.get('sentences', [])
        if not isinstance(sentences, list) or len(sentences) < 4:
            errors.append(f'{pid}: expected >= 4 sentences')
            continue

        sent_map: dict[str, str] = {}
        for s in sentences:
            sid = s.get('id', '')
            stext = str(s.get('text', '')).strip()
            if not sid or sid in sent_map or not stext:
                errors.append(f'{pid}: invalid sentence {s!r}')
            sent_map[sid] = stext

        full_text = ' '.join(sent_map.values())
        actual_wc = count_words(full_text)
        declared_wc = p.get('wordCount', 0)
        if not (110 <= actual_wc <= 240):
            errors.append(f'{pid}: wordCount {actual_wc} outside [110, 240]')
        if abs(actual_wc - declared_wc) > 3:
            errors.append(f'{pid}: declared wordCount {declared_wc} != actual {actual_wc}')

        questions = p.get('questions', [])
        if not isinstance(questions, list) or not (3 <= len(questions) <= 4):
            errors.append(f'{pid}: expected 3-4 questions, got {len(questions)}')
            continue

        local_types = set()
        for q in questions:
            total_questions += 1
            qid = q.get('id', '')
            if not qid or qid in seen_qids:
                errors.append(f'{pid}: duplicate/empty question id {qid!r}')
            seen_qids.add(qid)

            qtype = q.get('type')
            if qtype not in VALID_QTYPES:
                errors.append(f'{qid}: invalid type {qtype!r}')
                continue
            local_types.add(qtype)
            qtype_counts[qtype] += 1

            if not str(q.get('prompt', '')).strip():
                errors.append(f'{qid}: empty prompt')
            if not str(q.get('explanationVi', '')).strip():
                errors.append(f'{qid}: empty explanationVi')

            ev_ids = q.get('evidenceSentenceIds', [])
            if not isinstance(ev_ids, list) or len(ev_ids) == 0:
                errors.append(f'{qid}: empty evidenceSentenceIds')
                continue
            bad_ev = [eid for eid in ev_ids if eid not in sent_map]
            if bad_ev:
                errors.append(f'{qid}: unknown evidenceSentenceIds {bad_ev}')
                continue
            ev_text = ' '.join(sent_map[eid] for eid in ev_ids)

            ev_quote = str(q.get('evidenceQuote', '')).strip()
            if not ev_quote or ev_quote.lower() not in ev_text.lower():
                errors.append(f'{qid}: evidenceQuote {ev_quote!r} not found in {ev_ids}')

            pmap = q.get('paraphraseMap')
            if pmap is not None:
                if not isinstance(pmap, list):
                    errors.append(f'{qid}: paraphraseMap must be a list')
                else:
                    for b_idx, bridge in enumerate(pmap):
                        if not isinstance(bridge, dict):
                            errors.append(f'{qid}: paraphraseMap[{b_idx}] must be an object')
                            continue
                        pp = str(bridge.get('passagePhrase', '')).strip()
                        qp = str(bridge.get('questionPhrase', '')).strip()
                        rel = bridge.get('relation')
                        if not pp or not qp:
                            errors.append(f'{qid}: paraphraseMap[{b_idx}] has empty phrase')
                        if rel is not None and rel not in VALID_PARAPHRASE_RELATIONS:
                            errors.append(f'{qid}: paraphraseMap[{b_idx}] invalid relation {rel!r}')

            if qtype == 'tfng':
                mode = q.get('mode')
                ans = q.get('answer')
                trap = q.get('trapType')
                prompt_text = str(q.get('prompt', '')).strip()
                if mode == 'tfng' and ans not in VALID_TFNG_ANS:
                    errors.append(f'{qid}: invalid tfng answer {ans!r}')
                elif mode == 'ynng' and ans not in VALID_YNNG_ANS:
                    errors.append(f'{qid}: invalid ynng answer {ans!r}')
                elif mode not in ('tfng', 'ynng'):
                    errors.append(f'{qid}: invalid mode {mode!r}')
                else:
                    tfng_ans_counts[ans] += 1
                if trap not in VALID_TFNG_TRAPS:
                    errors.append(f'{qid}: invalid trapType {trap!r}')
                if ans in ('TRUE', 'YES') and trap != 'paraphrase_true':
                    errors.append(f'{qid}: TRUE/YES must use trapType paraphrase_true, got {trap!r}')
                if ans not in ('TRUE', 'YES') and trap == 'paraphrase_true':
                    errors.append(f'{qid}: non-TRUE/YES cannot use trapType paraphrase_true')
                if ans == 'NOT GIVEN' and trap != 'false_vs_not_given':
                    errors.append(f'{qid}: NOT GIVEN must use trapType false_vs_not_given, got {trap!r}')
                if ans in ('FALSE', 'NO') and trap == 'false_vs_not_given':
                    errors.append(f'{qid}: FALSE/NO cannot use trapType false_vs_not_given')
                if trap == 'qualifier_extreme' and not EXTREME_QUALIFIER_RE.search(prompt_text):
                    errors.append(f'{qid}: qualifier_extreme missing extreme qualifier in prompt')
                if ans in ('FALSE', 'NO'):
                    has_contradiction = isinstance(pmap, list) and any(
                        isinstance(b, dict)
                        and b.get('relation') == 'contradiction'
                        and str(b.get('passagePhrase', '')).strip()
                        and str(b.get('questionPhrase', '')).strip()
                        for b in pmap
                    )
                    if not has_contradiction:
                        errors.append(f'{qid}: FALSE/NO missing contradiction entry in paraphraseMap')
                if mode == 'ynng':
                    if prompt_text.endswith('?') or INTERROGATIVE_YNNG_RE.search(prompt_text):
                        errors.append(f'{qid}: ynng prompt must be a declarative statement, got {prompt_text!r}')
            elif qtype == 'gap_fill':
                max_w = q.get('maxWords')
                if max_w not in (1, 2):
                    errors.append(f'{qid}: invalid maxWords {max_w!r}')
                accepted = q.get('acceptedAnswers', [])
                if not isinstance(accepted, list) or len(accepted) == 0:
                    errors.append(f'{qid}: empty acceptedAnswers')
                else:
                    seen_ans: set[str] = set()
                    for a_idx, raw_ans in enumerate(accepted):
                        ans_str = str(raw_ans).strip()
                        awc = count_words(ans_str)
                        if awc == 0 or (max_w in (1, 2) and awc > max_w):
                            errors.append(f'{qid}: acceptedAnswers[{a_idx}] {ans_str!r} invalid for maxWords={max_w}')
                        ans_key = ans_str.lower()
                        if ans_key in seen_ans:
                            errors.append(f'{qid}: duplicate acceptedAnswer {ans_str!r}')
                        seen_ans.add(ans_key)
                    primary = str(accepted[0]).strip()
                    if primary and not contains_whole_phrase(ev_text, primary):
                        errors.append(f'{qid}: primary answer {primary!r} not found verbatim in evidence {ev_ids}')
                if not str(q.get('expectedPosHint', '')).strip():
                    errors.append(f'{qid}: missing expectedPosHint')
            elif qtype in ('heading_match', 'mcq_detail'):
                opts = q.get('options', [])
                if not isinstance(opts, list) or len(opts) != 4:
                    errors.append(f'{qid}: expected 4 options')
                elif len({str(o).strip().lower() for o in opts if str(o).strip()}) != 4:
                    errors.append(f'{qid}: options must be 4 unique non-empty strings')
                ci = q.get('correctIndex')
                ti = q.get('detailTrapIndex' if qtype == 'heading_match' else 'distractorIndex')
                if ci not in (0, 1, 2, 3) or ti not in (0, 1, 2, 3) or ci == ti:
                    errors.append(f'{qid}: invalid correctIndex={ci} / trapIndex={ti}')

        if 'tfng' not in local_types:
            errors.append(f'{pid}: missing tfng question')
        if 'gap_fill' not in local_types:
            errors.append(f'{pid}: missing gap_fill question')
        if not ({'heading_match', 'mcq_detail'} & local_types):
            errors.append(f'{pid}: missing heading_match or mcq_detail question')

        kv = p.get('keyVocab', [])
        if not isinstance(kv, list) or not (3 <= len(kv) <= 4):
            errors.append(f'{pid}: expected 3-4 keyVocab items')
        else:
            for item in kv:
                if not str(item.get('word', '')).strip() or not str(item.get('meaningVi', '')).strip():
                    errors.append(f'{pid}: invalid keyVocab item {item!r}')

    for t in sorted(VALID_TOPICS):
        if topic_counts[t] < 3:
            errors.append(f'Topic {t!r} has {topic_counts[t]} passages (min 3)')

    low_band = band_counts['4.5'] + band_counts['5.0']
    if low_band < 10:
        errors.append(f'Band 4.5-5.0 has {low_band} passages (min 10)')
    if band_counts['5.5'] < 10:
        errors.append(f'Band 5.5 has {band_counts["5.5"]} passages (min 10)')
    if band_counts['6.0'] < 10:
        errors.append(f'Band 6.0 has {band_counts["6.0"]} passages (min 10)')

    print(f'[Passages] total={len(passages)}, questions={total_questions}')
    print(f'  bands={dict(sorted(band_counts.items()))}')
    print(f'  topics={dict(sorted(topic_counts.items()))}')
    print(f'  qtypes={dict(sorted(qtype_counts.items()))}')
    print(f'  tfng_answers={dict(sorted(tfng_ans_counts.items()))}')


def validate_sentences(errors: list[str]) -> None:
    if not SENTENCES_PATH.exists():
        errors.append(f'Missing {SENTENCES_PATH}')
        return

    items = json.loads(SENTENCES_PATH.read_text(encoding='utf-8'))
    if not isinstance(items, list) or len(items) < 64:
        errors.append(f'Expected >= 64 sentence items, got {len(items) if isinstance(items, list) else type(items)}')
        return

    seen_ids: set[str] = set()
    type_counts = Counter()
    band_counts = Counter()

    for idx, item in enumerate(items):
        iid = item.get('id', '')
        if not iid or iid in seen_ids:
            errors.append(f'Sentence[{idx}] invalid/duplicate id: {iid!r}')
        seen_ids.add(iid)

        stype = item.get('type')
        band = item.get('band')
        topic = item.get('topic')
        tag = item.get('transformTag')
        if stype not in VALID_SENTENCE_TYPES:
            errors.append(f'{iid}: invalid type {stype!r}')
        else:
            type_counts[stype] += 1
        if band not in VALID_SENTENCE_BANDS:
            errors.append(f'{iid}: invalid band {band!r}')
        else:
            band_counts[band] += 1
        if topic not in VALID_TOPICS:
            errors.append(f'{iid}: invalid topic {topic!r}')
        if tag not in VALID_TRANSFORM_TAGS:
            errors.append(f'{iid}: invalid transformTag {tag!r}')

        sent = str(item.get('sentenceEn', '')).strip()
        target = str(item.get('targetPhrase', '')).strip()
        if not sent or not target or target.lower() not in sent.lower():
            errors.append(f'{iid}: targetPhrase {target!r} not found in sentenceEn')

        opts = item.get('options', [])
        if not isinstance(opts, list) or len(opts) != 4:
            errors.append(f'{iid}: expected 4 options')
        elif len({str(o).strip().lower() for o in opts if str(o).strip()}) != 4:
            errors.append(f'{iid}: options must be 4 unique non-empty strings')

        ci = item.get('correctIndex')
        ti = item.get('distractorTrapIndex')
        if ci not in (0, 1, 2, 3) or ti not in (0, 1, 2, 3) or ci == ti:
            errors.append(f'{iid}: invalid correctIndex={ci} / distractorTrapIndex={ti}')

        if not str(item.get('prompt', '')).strip() or not str(item.get('explanationVi', '')).strip():
            errors.append(f'{iid}: missing prompt or explanationVi')

        attr = item.get('sourceAttribution')
        if attr is not None:
            if not isinstance(attr, dict):
                errors.append(f'{iid}: sourceAttribution must be an object')
            else:
                if not str(attr.get('source', '')).strip():
                    errors.append(f'{iid}: sourceAttribution missing non-empty source')
                if not str(attr.get('license', '')).strip():
                    errors.append(f'{iid}: sourceAttribution missing non-empty license')

    if type_counts['sentence_paraphrase'] < 38:
        errors.append(f'sentence_paraphrase too few: {type_counts["sentence_paraphrase"]} (min 38)')
    if type_counts['pronoun_reference'] < 26:
        errors.append(f'pronoun_reference too few: {type_counts["pronoun_reference"]} (min 26)')

    print(f'[Sentences] total={len(items)}, types={dict(sorted(type_counts.items()))}, bands={dict(sorted(band_counts.items()))}')


def main() -> None:
    errors: list[str] = []
    validate_passages(errors)
    validate_sentences(errors)
    if errors:
        print(f'\n[READING QUALITY GATE FAILED] {len(errors)} errors:')
        for e in errors[:50]:
            print('  -', e)
        sys.exit(1)
    print('\n[READING QUALITY GATE PASSED]')


if __name__ == '__main__':
    main()
