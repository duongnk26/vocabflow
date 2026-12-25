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
