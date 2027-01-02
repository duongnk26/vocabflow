# VocabFlow Workspace Rules

VocabFlow is an IELTS preparation PWA where **academic accuracy directly shapes student exam thinking**.

## Mandatory Cambridge Academic Audit

Whenever you create, edit, import, digitize, or review any of the following, **read and follow** [`.agents/skills/ielts-cambridge-audit/SKILL.md`](.agents/skills/ielts-cambridge-audit/SKILL.md):
- Datasets under `src/data/*` (reading, listening, writing, speaking, vocabulary, enrichment).
- External-book **Answer-Key & Metadata DBs** digitized from user-purchased books or photos.
- AI grading/feedback rubrics or prompts (`server/*Feedback*`, `api/*feedback*`, `src/domain/*Feedback*`).
- Listening scripts, audio manifests, or TTS pipelines (`scripts/generate-tts-audio.mjs`).
- New IELTS practice modules or exam workflows.

## Proactive Risk Alerting (Hard Stop)

- If any item risks **deviating from Cambridge IELTS standards** (e.g., ambiguous `T/F/NG` or `Y/N/NG`, duplicate `Matching Info` paragraphs, synthetic long TTS lectures/dialogues, unverified scraped sources, miscalibrated AI rubric, or unreadable photo answer keys), **stop and immediately report the risk breakdown** to the user using the alert format in `SKILL.md` before shipping or committing it.
- Never silently guess official book answers from blurry photos or present synthetic drills as official Cambridge material.
- Never commit copyrighted full passages, book scans, or official audio files from commercial books into this repository.

## Repository Invariants

- **Preserve `cardId` formats:** Never change existing `g11:...`, `ox3k:<slug>`, `ielts:<topic>:<slug>`, or `custom:...` IDs.
- **Lazy-load large datasets & watch PWA bloat:** Keep new datasets lazy-loaded and check `public/audio` growth and `vite.config.ts` `VitePWA` `globPatterns` (chunks emitted from dynamic imports are still precached unless excluded).
- **Attribution:** Record every new open-licensed data source and its license in `ATTRIBUTION.md`.
- **Verification:** After modifying datasets or logic, run applicable validators (`python3 scripts/validate-reading.py`, `python3 scripts/validate-ielts4to6.py`) plus `npm run typecheck` and `npm test`.
