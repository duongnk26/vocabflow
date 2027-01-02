# Attribution & Third-Party Data Sources

VocabFlow's built-in **Oxford 3000** vocabulary dataset ([`src/data/oxford3000.json`](src/data/oxford3000.json)) is compiled from the following open-source linguistic resources and curated entries:

## 1. Skypedia English–Vietnamese Dictionary
- **Repository:** https://github.com/skypediacode/english-vietnamese-dictionary
- **License:** [Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/)
- **Upstream credits (via Skypedia & MinhQND Dictionary):**
  - MinhQND Dictionary (https://github.com/minhqnd/dictionary)
  - OVDP – Open Vietnamese Dictionary Project (https://sourceforge.net/projects/ovdp/)
  - Wiktionary (https://www.wiktionary.org) — CC BY-SA
  - `vntk/dictionary` — CC BY-SA
  - Hồ Ngọc Đức's Vietnamese Dictionary Project
  - WikDict and `open-dict-data/ipa-dict` (https://github.com/open-dict-data/ipa-dict) — CC BY-SA
- **Usage in VocabFlow:** Primary source for Vietnamese definitions, fallback IPA transcriptions, and learner-friendly English example sentences.

## 2. Vocabulary Flashcard Dataset (`dnizfor`)
- **Repository:** https://github.com/dnizfor/vocabulary-flashcard-dataset
- **License:** MIT License (Copyright © 2026 Dnizfor)
- **Usage in VocabFlow:** Concise Vietnamese translation cross-check and fallback for core Oxford vocabulary.

## 3. English–Vietnamese Dictionary (`anhviet109k` / FVDP)
- **Repository:** https://github.com/manhminno/English-Vietnamese-Dictionary
- **Usage in VocabFlow:** Filtered bilingual English–Vietnamese example sentences and fallback Vietnamese meanings.

## 4. Oxford 3000/5000 Structured Wordlists
- **Repositories:**
  - https://github.com/chenka/english-vocabulary-word-list-json (headword list)
  - https://github.com/tyypgzl/Oxford-5000-words (CEFR levels, parts of speech, US/UK IPA, and example sentences)
- **Usage in VocabFlow:** CEFR level classification (`A1–A2`, `B1`, `B2`), parts of speech, phonetic transcriptions, and example sentences.

## Changes Made
- Combined the 1,103 existing curated VocabFlow entries (preserving exact `ox3k:<slug>` stable IDs and original curated meanings) with the remaining Oxford 3000 headwords (excluding PDF artifacts).
- Normalized parts of speech, CEFR level buckets (`a1-a2`, `b1`, `b2`), and IPA transcriptions wrapped in `/.../`.
- Filtered out archaic/obscure domain senses, cross-references, underscores, OCR artifacts, and auto-generated placeholder/template strings.
- Added curated manual meanings, IPA, and natural example sentences for function words, contractions, and multi-word expressions.

The compiled dataset (`src/data/oxford3000.json`) is generated reproducibly via [`scripts/build-oxford3000.py`](scripts/build-oxford3000.py). Any adapted dictionary data derived from CC BY-SA 4.0 sources remains subject to the terms of CC BY-SA 4.0.

---

# IELTS Reading & Listening Datasets

## 1. OpenStax Textbooks (CC BY 4.0) — Used in `src/data/readingSentences.json`
Selected Band 5.5–6.0 academic sentences in VocabFlow's Sentence Lab ([`src/data/readingSentences.json`](src/data/readingSentences.json)) are excerpted from the following open-licensed textbooks published by **OpenStax (Rice University)** under the [Creative Commons Attribution 4.0 International License (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/):

- **OpenStax, *Introduction to Sociology 3e*** — Section 20.2 *Urbanization* (`rs:sp:10`, verbatim excerpt)
  - URL: https://openstax.org/books/introduction-to-sociology-3e/pages/20-2-urbanization
- **OpenStax, *Biology 2e*** — Section 47.3 *Threats to Biodiversity* (`rs:sp:13`, `rs:sp:18`, `rs:sp:24`, `rs:pr:10`, verbatim excerpts)
  - URL: https://openstax.org/books/biology-2e/pages/47-3-threats-to-biodiversity
- **OpenStax, *Principles of Economics 3e*** — Section 22.4 *The Confusion Over Inflation* (`rs:sp:17`, minor trim omitting trailing `", as Figure 22.6 shows."`), Section 15.4 *Income Inequality: Measurement and Causes* (`rs:sp:25`, verbatim), International Trade (`rs:sp:31`, verbatim), Chapter 14 *Labor Markets* (`rs:pr:17`, verbatim), Chapter 21 *Unemployment* (`rs:pr:18`, lightly adapted)
  - Verified Section 15.4 URL: https://openstax.org/books/principles-economics-3e/pages/15-4-income-inequality-measurement-and-causes
  - Verified Section 22.4 URL: https://openstax.org/books/principles-economics-3e/pages/22-4-the-confusion-over-inflation
- **OpenStax, *Introduction to Sociology 3e*** (additional Band 6.5 excerpts added in `v2.5`) — Chapter 13 *Aging and the Elderly* (`rs:sp:28`, verbatim), Chapter 14 *Marriage and Family* (`rs:sp:30`, trailing citation trimmed), Chapter 21 *Social Change* (`rs:sp:27`, `rs:sp:33`, verbatim)
- **OpenStax, *Psychology 2e*** (Band 6.0–6.5 excerpts added in `v2.5`) — Section 14.1 *What Is Stress?* (`rs:sp:26`, verbatim), Section 4.2 *Sleep and Why We Sleep* (`rs:sp:29`, adapted synthesis of two adjacent phrases), Section 12.3 *Attitudes and Persuasion* (`rs:sp:32`, verbatim)

Each attributed item carries an explicit `sourceAttribution` object (`source`, `license`, `url`, `adapted`). Multiple-choice paraphrase options, distractor traps, and Vietnamese explanations are original instructional material authored for VocabFlow and do not imply endorsement by OpenStax or Rice University.

## 2. Controlled Synthetic Micro-Drills (Tier 3 — Internal Practice Material)
- [`src/data/readingPassages.json`](src/data/readingPassages.json) (36 short micro-passages, 144 questions) and the remaining unattributed entries in [`src/data/readingSentences.json`](src/data/readingSentences.json) are **original synthetic micro-drills** authored for short mobile reflex practice.
- [`src/data/listeningDistractors.json`](src/data/listeningDistractors.json) (72 short Part 3–4 distractor drills with neural TTS audio in `public/audio/listening/` — expanded +27 Band 6.0–6.5 items in `v2.5`) are **original synthetic micro-drills**, not official Cambridge IELTS exams or recordings. Learners are explicitly advised in the UI to pair these drills with official Cambridge audio.

---

# IELTS Vocabulary, Writing & Speaking Datasets

## 1. Academic Alignment — `src/data/ielts4to6.json`, `src/data/ielts6to65.json` & `src/data/oxford3000Enrichment.json`
- [`src/data/ielts4to6.json`](src/data/ielts4to6.json) (682 entries, immutable `ielts:<topic>:<slug>` IDs) and [`src/data/oxford3000Enrichment.json`](src/data/oxford3000Enrichment.json) (320 B1/B2 sidecar entries keyed to `ox3k:<slug>`) are curated learner datasets cross-checked against:
  - Oxford 3000/5000 CEFR tier classification (`src/data/oxford3000.json`)
  - Academic Word List (Coxhead) topic principles and academic collocation usage
  - Phonetic transcriptions aligned with `open-dict-data/ipa-dict` (CC BY-SA) conventions
- Audited in `v2.2` to remove synthetic template/truncated collocations, align `wordFamily` format (`word (pos)`), and recalibrate CEFR-to-band targets (`effectively`, `meanwhile` → `5.5`).
- [`src/data/ielts6to65.json`](src/data/ielts6to65.json) (270 entries added in `v2.6`, immutable `ielts65:<topic>:<slug>` IDs across `hedging` 90, `abstract` 90, `paraphrase` 90; 0 headword overlap with `ielts4to6.json`) is a curated Band 6.0→6.5 academic dataset aligned with:
  - Academic Word List (Coxhead) and New Academic Word List (NAWL) academic vocabulary selection principles
  - Pearson Academic Collocation List natural collocation patterns
  - Phonetic transcriptions aligned with `open-dict-data/ipa-dict` (CC BY-SA) conventions
  - **Audio:** 0 MB static MP3s bundled (on-demand Dictionary API / `/api/tts` cached locally in IndexedDB with Web Speech API fallback).

## 2. Controlled Synthetic Micro-Drills (Tier 3 — Writing & Speaking)
- [`src/data/writingTask1.json`](src/data/writingTask1.json) (30 drills), [`src/data/writingTask2.json`](src/data/writingTask2.json) (105 drills), [`src/data/writingGuided.json`](src/data/writingGuided.json) (25 prompts), [`src/data/writingParagraphs.json`](src/data/writingParagraphs.json) (18 PEEL/Overview prompts), [`src/data/writingErrorHunt.json`](src/data/writingErrorHunt.json) (60 two-beat Error Hunt drills added in `v2.5`: `word_form` 20, `active_passive` 15, `cohesion` 15, `agreement_tense` 10), and [`src/data/speakingCueCards.json`](src/data/speakingCueCards.json) (24 Cue Cards + 72 Part 3 prompts with neural TTS audio in `public/audio/speaking/`) are **original synthetic practice materials**, not official Cambridge IELTS exams.
- AI feedback endpoints (`server/writingFeedback.ts`, `server/speakingFeedback.ts`) provide diagnostic guidance only (disclosed ±0.5 band variance on Writing essays/paragraphs).
