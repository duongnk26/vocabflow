# Cambridge IELTS Standards & Audit Checklists

Detailed reference for [`.agents/skills/ielts-cambridge-audit/SKILL.md`](../SKILL.md). Consult the relevant section before approving, editing, or digitizing any IELTS content.

---

## 1. Reading Audit Checklist

### `TRUE / FALSE / NOT GIVEN` vs `YES / NO / NOT GIVEN`
Use this decision rule for every statement:

| Verdict | `T/F/NG` (Facts in passage) | `Y/N/NG` (Writer's views / claims) | Red-flag check |
| :--- | :--- | :--- | :--- |
| **TRUE / YES** | Statement matches passage information without adding unstated claims. | Statement agrees with the writer's explicitly stated claim/opinion. | Does it rely on a synonym/paraphrase that actually alters scope (e.g., *some* → *all*, *may* → *will*)? If yes, not TRUE/YES. |
| **FALSE / NO** | Passage directly **contradicts** the statement (cannot both be true). | Passage states a view directly **opposite** to the statement. | Mere absence of confirmation is **NOT** FALSE/NO. Common traps: qualifier extremes, cause–effect reversal, time/scope shift. |
| **NOT GIVEN** | Passage neither confirms nor contradicts the specific claim/comparison/reason. | Passage does not reveal the writer's opinion on that point. | **Stop if** the answer requires outside/common-sense knowledge to defend. Rewrite or remove ambiguous items. |

### `Matching Information` (Paragraph A–F)
- **Uniqueness test:** Check every other paragraph in the passage to confirm the target detail/function (e.g., *a contrast between two methods*, *an example of failure*) does **not** plausibly fit a second paragraph.
- **Label clarity:** Ensure `paragraphLabels` match exact order in the source (`A`, `B`, `C`, ...).
- **Avoid lexical giveaway:** Target statement should paraphrase the paragraph rather than copy a rare 3-word phrase verbatim (unless intentionally Band 4.5–5.0).

### `Matching Features` & `Summary Completion`
- **Matching Features:** Distinguish clearly who said/did what; ensure no unattributed sentence is assigned to a researcher by guessing.
- **Summary Completion (no bank):** Answer must appear **verbatim** in the passage and obey the exact word/number limit (`ONE WORD ONLY`, `NO MORE THAN TWO WORDS`).
- **Summary Completion (with bank):** Distractors must be grammatically plausible (matching POS) so students cannot solve purely by grammar elimination; avoid two semantically interchangeable choices.

### Passage Calibration
- **Passage 1 (Band ~5.0–5.5):** Factual, concrete topic, straightforward chronological/descriptive structure.
- **Passage 2 (Band ~6.0):** Semi-academic, moderate abstract vocabulary, clear paragraph themes, mixed question types.
- **Passage 3 (Band ~6.5+):** Discursive/argumentative academic text, hedging (*ostensibly, tentative, arguably*), complex referencing (`this phenomenon`, `the former/latter`), implicit writer stance (`Y/N/NG`).

---

## 2. Listening Audit Checklist

### Part 1–4 Construct Differences
- **Part 1:** Everyday transactional dialogue (2 speakers) — names, dates, postcodes, prices, spelling.
- **Part 2:** Everyday monologue — directions/map, tour, local facilities.
- **Part 3:** Academic discussion (2–3 speakers) — agreement/disagreement, **distractors & self-correction**, hedging, shifting opinions.
- **Part 4:** Academic monologue/lecture — signpost phrases (*turning now to*, *equally significant*, *in contrast*), dense paraphrasing between audio and notes.

### Answer-Key & Variant Notation
- Preserve Cambridge optional-word notation where applicable, e.g.:
  - `(the) library` → accept both `library` and `the library`.
  - `19 / nineteen` → accept digits and written words when `AND/OR A NUMBER` applies.
  - US/UK spelling equivalents (e.g., `color`/`colour`, `centre`/`center`, `analyse`/`analyze`).
  - Currency/date formats when not fixed by the surrounding prompt (`£15`/`15 pounds`, `14 June`/`June 14`).
- Check singular vs plural grammatical agreement inside the note/sentence gap. If both are grammatically valid and semantically accurate, document both or fix the prompt.
- Verify **exact word limit** (`ONE WORD ONLY`, `NO MORE THAN TWO WORDS AND/OR A NUMBER`). Reject any `acceptedAnswers` entry exceeding the limit.

### TTS / Synthetic Audio Disclosure
- Always flag that neural TTS lacks authentic exam prosody: spontaneous hesitation, overlap, subtle stress shifts during self-correction, and regional accent variety (British, Australian, New Zealand, North American, Irish).
- Scripts written in essay prose rather than spoken academic register must be rewritten or flagged before generating audio.

---

## 3. Writing Audit Checklist

### Band Boundary Calibration (5.0 vs 6.0 vs 6.5)
- **TA/TR (Task Achievement / Response):**
  - *Task 1:* Clear overview + accurate key features/comparisons. Band 6.0 covers key features with occasional mechanical/detail slips; Band 5.0 often misses a clear overview or gets bogged down in raw lists.
  - *Task 2:* Addresses all parts of the prompt with a clear position. Don't penalize a Band 6.0 essay for lacking nuanced C1 counter-arguments if the position and main ideas are clear and supported.
- **CC (Coherence & Cohesion):** Check logical paragraphing and natural referencing/linkers. Do **not** reward mechanical overuse of `Firstly, Secondly, Moreover, Furthermore` at the start of every sentence.
- **LR (Lexical Resource):** Prioritize **accurate, natural collocations** for Band 6.0 (e.g., *raise awareness, reduce emissions, financial burden*) over forced rare C2 words (*plethora, ubiquitous, myriad*) that cause unnatural usage or word-form errors.
- **GRA (Grammatical Range & Accuracy):** Target clean mix of simple + complex sentences, accurate active/passive voice, articles, subject–verb agreement, and word forms.
- **AI Grading Variance:** Always disclose that LLM band scores on full essays can drift by **±0.5 band** and must be treated as diagnostic guidance, not official IELTS results.

### Task 1 Visual ↔ `visualSummary` Consistency
Before shipping any Task 1 chart/table/map/process:
- Verify **every data point, unit, axis label, time period, and legend** matches `visualSummary` 100%.
- For **Pie charts:** percentages must sum to **100%** (or explicitly explain rounding ±1%).
- For **Process diagrams:** directional arrows must be unambiguous, cyclical vs linear clearly marked, and stage names consistent between SVG and summary.
- For **Maps:** compass direction (`N/S/E/W`), scale/labels, and `Before` vs `After` changes must match every statement in `visualSummary` with zero invented landmarks.

### Error Hunt Drills (Synthetic Tier 3)
- Every item must have **one clear intended error** per target span (avoid sentences that are merely "stylistically improvable").
- Check whether alternative valid corrections exist (e.g., changing tense vs changing adverb, or two valid synonyms/voice rewrites). Either list all valid options or tighten the prompt so the intended grammar rule is unambiguous.

---

## 4. Speaking Audit Checklist

- **Part 1 (4–5 min):** Familiar personal topics; answers should model natural 2–4 sentence spoken replies (not memorized mini-essays).
- **Part 2 (1 min prep + 1–2 min talk):** Cue card with bullet prompts covering concrete everyday experiences. Sample ideas should stay accessible at target band (e.g., Band 5.0–6.0 uses clear basic linkers and topic vocabulary, not academic prose).
- **Part 3 (4–5 min):** Abstract follow-up questions linked to Part 2 topic; model spoken hedging (*I suppose*, *it depends on*) and simple reason–example structure.

---

## 5. Vocabulary & Dictionary Audit Checklist

- **Preferred source hierarchy:** Official Oxford 3000/5000 CEFR lists, Academic Word List (Coxhead), NAWL, Pearson Academic Collocation List, Wiktionary / `open-dict-data/ipa-dict`.
- **Entry quality:** Verify POS matches the target Vietnamese meaning and example sentence; IPA wrapped in `/.../`; collocations are genuinely idiomatic (check word-order and preposition correctness); word-family tags (`n`, `v`, `adj`, `adv`) are accurate.
- **Immutability invariant:** Never rename, delete, or alter existing `cardId` formats (`g11:...`, `ox3k:<slug>`, `ielts:<topic>:<slug>`, `custom:...`).
- **Attribution:** Record every newly added open-licensed source in [`ATTRIBUTION.md`](../../../../ATTRIBUTION.md).

---

## 6. External Book Answer-Key Digitization Checklist

When building an Answer-Key & Metadata DB from photos of user-purchased books (e.g., *Cambridge IELTS 15–20*):
1. **Confirm legal scope:** Store metadata & answer keys only — **never** transcribe/store full copyrighted passages, diagrams, or audio files in a public repo.
2. **Double-check every question number & answer:** Match row-by-row against the photo (common OCR mistakes: `I`/`l`/`1`, `O`/`0`, `vii`/`viii`, `FALSE` vs `NO`, skipped numbers shifting all subsequent rows).
3. **Preserve optional/alternative answers:** Convert book notation faithfully (e.g., `(the) museum` → `['museum', 'the museum']`; `colour/color` → both accepted).
4. **Capture metadata for diagnostics:** `bookId`, `testNumber`, `sectionOrPassage`, `questionNumber`, `questionType` (`tfng`, `ynng`, `matching_info`, `gap_fill`, `note_completion`, `mcq`, etc.), `wordLimit`, optional `paraphraseNotes` & `vocabTags` (to push missed words into FSRS Custom Deck).
5. **Handle illegible photos safely:** If any character, number, or bracket in the photo is blurry, cropped, or shadowed, **STOP and list the exact question numbers** for the user to confirm. Never guess an official answer key.
