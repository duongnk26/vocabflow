---
name: ielts-cambridge-audit
description: >-
  Audit VocabFlow IELTS datasets (src/data/*), external-book answer-key DBs,
  AI grading/feedback prompts (server/*Feedback*, api/*feedback*), listening
  scripts/TTS pipelines, and practice features for Cambridge IELTS academic
  accuracy, licensing/copyright compliance, mobile UX fit, and asset/PWA bloat.
  Use whenever creating, editing, importing, digitizing, or reviewing any IELTS
  learning material or assessment logic in this repository.
---

# IELTS Cambridge Academic Audit Skill

VocabFlow serves real IELTS candidates whose exam thinking is directly shaped by the material and grading inside the app. **Never silently ship unverified, ambiguous, or miscalibrated IELTS content.**

## When to Activate & Hard Stop Rule

Activate this skill **before** writing, editing, importing, digitizing, or shipping:
- Any dataset under `src/data/*` (reading, listening, writing, speaking, vocabulary, enrichment).
- Any external-book **Answer-Key & Metadata DB** digitized from user-purchased books or photos.
- Any AI examiner rubric or prompt (`server/*Feedback*`, `api/*feedback*`, `src/domain/*Feedback*`).
- Any Listening script, TTS pipeline (`scripts/generate-tts-audio.mjs`), or audio manifest.
- Any new IELTS practice workflow or UI view.

**Hard Stop Rule:** If any Gate below flags a **Cao (High)** risk—or if a Cambridge construct, answer key, or photo transcription is ambiguous—**STOP before writing/committing the affected content** and emit the structured risk alert from **Gate 4** so the user can decide.

---

## Gate 1 — Provenance & Licensing Tiering

Classify every item/source into one of four tiers before proceeding:

- **Tier 1 (Gold — External Official Material + App Answer-Key DB):**
  User-owned licensed books (e.g., *Cambridge IELTS 15–20*, *The Official Cambridge Guide to IELTS*).
  - **Allowed in repo:** structured metadata only — book/test/passage/question numbers, question type, official answer key, accepted variants, word limits, paraphrase/vocab tags, and original concise explanation notes.
  - **Forbidden in repo:** copyrighted full Reading passages, scanned pages/figures, or official audio files.
- **Tier 2 (Verified Open / Academic Sources):**
  Oxford 3000/5000 lists, AWL (Coxhead), NAWL, Pearson Academic Collocation List, Wiktionary / `open-dict-data/ipa-dict`, official free samples from IELTS.org / British Council / IDP, or CC-licensed academic texts (e.g., *The Conversation* CC BY-ND — respect ND, never alter text; *OpenStax*).
  - **Requirement:** document every upstream source and license in [`ATTRIBUTION.md`](../../../ATTRIBUTION.md).
- **Tier 3 (Controlled Synthetic Micro-Drills Only):**
  Permitted **only** for short, easily auditable drills: Error Hunt (1–2 sentences), word-form / collocation drills, Sentence Lab paraphrases, or short 1–3 turn Listening distractors.
  - **Requirement:** pass Gate 2 + Gate 3 and disclose explicitly in metadata/UI or notes that it is synthetic practice, not official Cambridge material.
- **Tier 4 (High-Risk — Flag & Stop Before Building):**
  - Synthetic full-length Reading passages (500–900w) with `T/F/NG`, `Y/N/NG`, or `Matching Info`.
  - Synthetic long TTS lectures/dialogues (3–6 min) presented as authentic Part 3/4 mock tests.
  - Unverified scraped "free IELTS" websites.
  - Self-drawn SVG Task 1 charts/maps/processes without 100% numerical/logical cross-check against `visualSummary`.

---

## Gate 2 — Cambridge Construct Audit (Per Skill)

Read [`./references/cambridge-standards.md`](./references/cambridge-standards.md) for full checklists. Core red lines:

- **Reading:** Strict `FALSE/NO` vs `NOT GIVEN` boundary (zero world-knowledge inference); unique `Matching Info` paragraph mapping (must not plausibly match 2 paragraphs); verbatim Gap Fill respecting exact word limit; genuine non-trivial paraphrase; calibrated Passage 1/2/3 complexity.
- **Listening:** Authentic spoken discourse (not written prose); natural Part 3 distractors & self-correction (explicitly flag TTS prosody gap); complete `acceptedAnswers` covering US/UK spelling, singular/plural, optional articles, and digits vs words; exact word/number limit.
- **Writing:** Strict IELTS 4-criteria alignment (`TA/TR`, `CC`, `LR`, `GRA`) calibrated to the target band (never push forced C2 vocabulary for Band 6.0); 100% visual ↔ `visualSummary` numeric consistency for Task 1; disclose ±0.5 band variance for AI grading on full essays; ensure Error Hunt items do not reject valid alternative fixes.
- **Speaking:** Authentic Part 1/2/3 timing and natural spoken register (avoid stiff written-essay clichés).
- **Vocabulary:** Verified CEFR/IELTS band calibration, accurate POS, IPA, collocations, and Vietnamese sense; **never mutate existing `cardId` formats** (`g11:...`, `ox3k:<slug>`, `ielts:<topic>:<slug>`, `custom:...`).
- **Book Answer-Key Digitization (from user photos):** Double-check every transcribed answer against the image, preserve Cambridge bracket/slash notation (`(the) bridge`, `19 / nineteen`), verify word limits, and **flag any blurry/illegible item** for user confirmation instead of guessing.

---

## Gate 3 — Technical & Practical Guardrails

1. **Run repo validators & checks** (as applicable to touched files):
   - `python3 scripts/validate-reading.py`
   - `python3 scripts/validate-ielts4to6.py`
   - `npm run typecheck`
   - `npm test`
2. **Mobile-first fit:** Flag any workflow that forces desktop/paper tasks onto phone keyboards (e.g., 800-word split-screen exams, 250–400w essay typing, note completion covered by soft keyboard during live audio).
3. **Asset & PWA bloat:** Check `public/audio` growth (currently ~49 MB) and `vite.config.ts` `VitePWA` `globPatterns: ['**/*.{js,css,...}']` (dynamic imports built to `.js` chunks are still precached unless excluded via `globIgnores`). Do not add tens of MB of MP3s to git without flagging it first.

---

## Gate 4 — Mandatory Risk Alert Format

Whenever a Gate raises a risk (especially **Cao**), stop and report using this concise Vietnamese template:

```markdown
> ⚠️ **Cảnh báo chuẩn học thuật Cambridge**
> - **Hạng mục:** <tên file / dataset / tính năng>
> - **Nguồn / Tier:** <Tier 1 / 2 / 3 / 4 + nguồn cụ thể>
> - **Mức rủi ro:** Cao | Trung bình | Thấp
> - **Điểm dễ lệch chuẩn Cambridge:** <mô tả ngắn gọn rủi ro học thuật / bản quyền / UX mobile / dung lượng>
> - **Tác động tới tư duy học viên:** <hậu quả cụ thể nếu học phải>
> - **Đề xuất xử lý an toàn:** <cách giữ chuẩn hoặc chuyển sang tài liệu chính hãng / Answer-Key DB / micro-drill>
```
