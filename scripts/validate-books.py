#!/usr/bin/env python3
"""Validate external-book Answer-Key & Metadata DB files under src/data/books/*.json.

Enforces Cambridge IELTS audit rules (Section 6 of cambridge-standards.md):
- Metadata & official answer keys ONLY (zero copyrighted passages, transcripts, or audio).
- Valid book/test/section schema and unique IDs.
- Continuous question numbers matching official passage/part/full ranges.
- Valid answer sets per questionType (blocks FALSE/NO cross-contamination, invalid Roman numerals,
  and gap-fill answers exceeding wordLimit).

Usage:
  python3 scripts/validate-books.py
  python3 scripts/validate-books.py --file path/to/pack.json
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sys
from typing import Any

ALLOWED_QUESTION_TYPES = {
    "tfng",
    "ynng",
    "matching_info",
    "matching_features",
    "heading_match",
    "mcq",
    "gap_fill",
    "note_completion",
    "summary_bank",
}

ALLOWED_SKILLS = {"reading", "listening"}
ALLOWED_TIERS = {"tier1_external_book", "demo_synthetic"}
ALLOWED_ROMAN = {"i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"}
TFNG_SET = {"TRUE", "FALSE", "NOT GIVEN", "T", "F", "NG"}
YNNG_SET = {"YES", "NO", "NOT GIVEN", "Y", "N", "NG"}

# Copyright guard: forbid any fields that could accidentally hold copyrighted book content
FORBIDDEN_CONTENT_KEYS = {
    "passage",
    "passagetext",
    "fulltext",
    "paragraphs",
    "transcript",
    "audioscript",
    "audiourl",
    "imageurl",
    "scanurl",
    "body",
    "content",
}

ALLOWED_SLICE_IDS = {"r-p1", "r-p2", "r-p3", "r-p12", "r-full", "l-p12", "l-p34", "l-full"}
UK_POSTCODE_RE = re.compile(r"^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$", re.IGNORECASE)
PHONE_NUMBER_RE = re.compile(r"^\+?\d[\d\s\-()]{5,}\d$")
UNICODE_FRACTION_RE = re.compile(r"^(?:\d+\s*)?[¼½¾]$")

MAX_NOTE_VI_CHARS = 420
MAX_STRATEGY_TIP_CHARS = 450
MAX_PARAPHRASE_TAG_CHARS = 120
MAX_EXPANSIONS = 16


def split_outside_parens(raw: str, delimiter: str) -> list[str]:
    parts: list[str] = []
    depth = 0
    buf: list[str] = []
    for ch in raw:
        if ch == "(":
            depth += 1
        elif ch == ")" and depth > 0:
            depth -= 1
        if ch == delimiter and depth == 0:
            parts.append("".join(buf))
            buf = []
        else:
            buf.append(ch)
    parts.append("".join(buf))
    return parts


def expand_notation(raw: str) -> list[str]:
    branches = [b.strip() for b in split_outside_parens(raw.strip(), "/") if b.strip()]
    out: list[str] = []
    seen: set[str] = set()
    for branch in branches:
        queue = [branch]
        while queue and len(out) < MAX_EXPANSIONS:
            cur = queue.pop(0)
            m = re.search(r"\(([^()]+)\)", cur)
            if not m:
                cleaned = re.sub(r"\s+", " ", cur).strip()
                if cleaned and cleaned not in seen:
                    seen.add(cleaned)
                    out.append(cleaned)
                continue
            before = cur[: m.start()]
            inside = m.group(1)
            after = cur[m.end() :]
            queue.append(before + after)
            choices = [c.strip() for c in inside.split("/") if c.strip()] or [""]
            for c in choices:
                queue.append(before + c + after)
    return out


LIMIT_WORD_TO_INT = {"one": 1, "two": 2, "three": 3, "four": 4, "1": 1, "2": 2, "3": 3, "4": 4}


def parse_word_limit(word_limit: str | None) -> tuple[int, bool, int, bool] | None:
    if not word_limit:
        return None
    upper = re.sub(r"\s+", " ", word_limit.strip().upper())
    if upper in {"A NUMBER ONLY", "ONE NUMBER ONLY"}:
        return (0, True, 1, True)
    allow_num = "AND/OR A NUMBER" in upper or "OR A NUMBER" in upper
    m = re.search(r"(?:NO MORE THAN\s+)?(ONE|TWO|THREE|FOUR|1|2|3|4)\s+WORDS?", upper)
    if m:
        max_words = LIMIT_WORD_TO_INT[m.group(1).lower()]
        return (max_words, allow_num, 1 if allow_num else 0, False)
    return None


def is_numeric_token(token: str) -> bool:
    clean = token.replace(",", "").replace("(", "").replace(")", "")
    return bool(
        re.match(
            r"^(?:£|\$|€)?\d+(?:[.:/]\d+)?(?:%|st|nd|rd|th|am|pm|kg|km|cm|mm|m|g|l|p)?$",
            clean,
            re.IGNORECASE,
        )
    )


def count_tokens(raw: str) -> tuple[int, int]:
    cleaned = raw.strip().strip(".,!?;:\"'()[]{}")
    if not cleaned:
        return (0, 0)
    if UK_POSTCODE_RE.match(cleaned) or PHONE_NUMBER_RE.match(cleaned) or UNICODE_FRACTION_RE.match(cleaned):
        return (0, 1)
    words = 0
    nums = 0
    for part in cleaned.split():
        tok = part.strip(".,!?;:\"'()[]{}")
        if not tok:
            continue
        if is_numeric_token(tok):
            nums += 1
        else:
            words += 1
    return (words, nums)


def check_forbidden_keys(obj: Any, ctx: str, errors: list[str]) -> None:
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k.lower() in FORBIDDEN_CONTENT_KEYS:
                errors.append(
                    f"{ctx}: forbidden field '{k}' (copyright guard: metadata & answer keys only)"
                )
            check_forbidden_keys(v, f"{ctx}.{k}", errors)
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            check_forbidden_keys(item, f"{ctx}[{i}]", errors)


def is_continuous_valid_range(nums: list[int], skill: str, is_demo: bool) -> bool:
    if not nums:
        return False
    expected = list(range(nums[0], nums[0] + len(nums)))
    if nums != expected:
        return False
    if is_demo:
        return True
    start, end = nums[0], nums[-1]
    if skill == "reading":
        return (start, end) in {(1, 40), (1, 13), (14, 26), (27, 40)} or (1 <= start <= end <= 40)
    return (start, end) in {(1, 40), (1, 10), (11, 20), (21, 30), (31, 40)} or (1 <= start <= end <= 40)


def validate_pack(path: str, data: Any) -> list[str]:
    errors: list[str] = []
    if not isinstance(data, dict):
        return [f"{path}: root must be a JSON object"]

    check_forbidden_keys(data, path, errors)

    for key in ("bookId", "bookTitle", "tier", "sections"):
        if key not in data:
            errors.append(f"{path}: missing required top-level field '{key}'")

    book_id = data.get("bookId", "")
    tier = data.get("tier", "")
    if tier not in ALLOWED_TIERS:
        errors.append(f"{path}: invalid tier '{tier}' (allowed: {sorted(ALLOWED_TIERS)})")

    sections = data.get("sections")
    if not isinstance(sections, list) or not sections:
        errors.append(f"{path}: 'sections' must be a non-empty list")
        return errors

    seen_section_ids: set[str] = set()
    for s_idx, sec in enumerate(sections):
        s_ctx = f"{path}.sections[{s_idx}]"
        if not isinstance(sec, dict):
            errors.append(f"{s_ctx}: section must be an object")
            continue

        sec_id = sec.get("sectionId")
        if not isinstance(sec_id, str) or not sec_id.strip():
            errors.append(f"{s_ctx}: missing/empty 'sectionId'")
        elif sec_id in seen_section_ids:
            errors.append(f"{s_ctx}: duplicate sectionId '{sec_id}'")
        else:
            seen_section_ids.add(sec_id)

        if sec.get("bookId") != book_id:
            errors.append(f"{s_ctx}: section.bookId '{sec.get('bookId')}' != pack.bookId '{book_id}'")

        skill = sec.get("skill")
        if skill not in ALLOWED_SKILLS:
            errors.append(f"{s_ctx}: invalid skill '{skill}'")

        test_num = sec.get("testNumber")
        if not isinstance(test_num, int) or test_num < 1:
            errors.append(f"{s_ctx}: testNumber must be an integer >= 1")

        rec_min = sec.get("recommendedMinutes")
        if not isinstance(rec_min, (int, float)) or rec_min <= 0 or rec_min > 120:
            errors.append(f"{s_ctx}: invalid recommendedMinutes '{rec_min}'")

        strat_tip = sec.get("strategyTipVi")
        if strat_tip is not None and (
            not isinstance(strat_tip, str) or len(strat_tip) > MAX_STRATEGY_TIP_CHARS
        ):
            errors.append(
                f"{s_ctx}: strategyTipVi must be a string <= {MAX_STRATEGY_TIP_CHARS} chars"
            )

        slice_tips = sec.get("sliceStrategyTipsVi")
        if slice_tips is not None:
            if not isinstance(slice_tips, dict):
                errors.append(f"{s_ctx}: sliceStrategyTipsVi must be an object")
            else:
                for sk, sv in slice_tips.items():
                    if sk not in ALLOWED_SLICE_IDS:
                        errors.append(f"{s_ctx}: invalid sliceStrategyTipsVi key '{sk}'")
                    if not isinstance(sv, str) or len(sv) > MAX_STRATEGY_TIP_CHARS:
                        errors.append(
                            f"{s_ctx}: sliceStrategyTipsVi['{sk}'] must be <= {MAX_STRATEGY_TIP_CHARS} chars"
                        )

        items = sec.get("items")
        if not isinstance(items, list) or not items:
            errors.append(f"{s_ctx}: 'items' must be a non-empty list")
            continue

        is_demo = bool(sec.get("isDemo"))
        q_nums: list[int] = []
        either_order_groups: dict[str, list[tuple[int, list[str]]]] = {}
        for i_idx, item in enumerate(items):
            i_ctx = f"{s_ctx}.items[{i_idx}]"
            if not isinstance(item, dict):
                errors.append(f"{i_ctx}: item must be an object")
                continue

            q_num = item.get("questionNumber")
            if not isinstance(q_num, int) or q_num < 1:
                errors.append(f"{i_ctx}: invalid questionNumber '{q_num}'")
            else:
                q_nums.append(q_num)

            q_type = item.get("questionType")
            if q_type not in ALLOWED_QUESTION_TYPES:
                errors.append(f"{i_ctx} (Q{q_num}): invalid questionType '{q_type}'")
                continue

            accepted = item.get("acceptedAnswers")
            if not isinstance(accepted, list) or not accepted or not all(
                isinstance(a, str) and a.strip() for a in accepted
            ):
                errors.append(f"{i_ctx} (Q{q_num}): acceptedAnswers must be a non-empty string list")
                continue

            note_vi = item.get("noteVi")
            if note_vi is not None:
                if not isinstance(note_vi, str) or len(note_vi) > MAX_NOTE_VI_CHARS:
                    errors.append(
                        f"{i_ctx} (Q{q_num}): noteVi must be <= {MAX_NOTE_VI_CHARS} chars (copyright guard)"
                    )

            ptag = item.get("paraphraseTag")
            if ptag is not None:
                if not isinstance(ptag, str) or len(ptag) > MAX_PARAPHRASE_TAG_CHARS:
                    errors.append(
                        f"{i_ctx} (Q{q_num}): paraphraseTag must be <= {MAX_PARAPHRASE_TAG_CHARS} chars"
                    )

            multi_select = item.get("multiSelect")
            word_limit = item.get("wordLimit")
            either_order_group = item.get("eitherOrderGroup")
            if either_order_group is not None:
                if not isinstance(either_order_group, str) or not either_order_group.strip():
                    errors.append(f"{i_ctx} (Q{q_num}): eitherOrderGroup must be a non-empty string")
                elif multi_select:
                    errors.append(
                        f"{i_ctx} (Q{q_num}): cannot combine eitherOrderGroup with multiSelect"
                    )
                else:
                    norm_letters = [a.strip().upper() for a in accepted]
                    if not all(re.match(r"^[A-Z]$", l) for l in norm_letters):
                        errors.append(
                            f"{i_ctx} (Q{q_num}): eitherOrderGroup acceptedAnswers must be single letters A-Z"
                        )
                    either_order_groups.setdefault(either_order_group.strip(), []).append(
                        (q_num, sorted(norm_letters))
                    )

            for ans in accepted:
                ans_clean = ans.strip()
                ans_upper = re.sub(r"\s+", " ", ans_clean.upper())

                if q_type == "tfng":
                    if ans_upper not in TFNG_SET:
                        errors.append(
                            f"{i_ctx} (Q{q_num}): tfng answer '{ans}' invalid (never use YES/NO here)"
                        )
                elif q_type == "ynng":
                    if ans_upper not in YNNG_SET:
                        errors.append(
                            f"{i_ctx} (Q{q_num}): ynng answer '{ans}' invalid (never use TRUE/FALSE here)"
                        )
                elif q_type == "heading_match":
                    if ans_clean.lower() not in ALLOWED_ROMAN:
                        errors.append(
                            f"{i_ctx} (Q{q_num}): heading_match answer '{ans}' must be Roman numeral i..xii"
                        )
                elif q_type in {"matching_info", "matching_features", "summary_bank", "mcq"}:
                    if multi_select and isinstance(multi_select, int) and multi_select > 1:
                        letters = [t for t in re.split(r"[\s,/&+]+", ans_upper) if t]
                        if len(letters) != multi_select or not all(
                            re.match(r"^[A-Z]$", l) for l in letters
                        ):
                            errors.append(
                                f"{i_ctx} (Q{q_num}): multiSelect={multi_select} answer '{ans}' invalid"
                            )
                    elif not re.match(r"^[A-Z]$", ans_upper):
                        errors.append(
                            f"{i_ctx} (Q{q_num}): {q_type} answer '{ans}' must be a single letter A-Z"
                        )
                elif q_type in {"gap_fill", "note_completion"}:
                    parsed_limit = parse_word_limit(word_limit)
                    if word_limit and parsed_limit is None:
                        errors.append(f"{i_ctx} (Q{q_num}): unrecognized wordLimit '{word_limit}'")
                    elif parsed_limit is not None:
                        max_words, allow_num, max_nums, numbers_only = parsed_limit
                        for exp in expand_notation(ans_clean):
                            w_cnt, n_cnt = count_tokens(exp)
                            if numbers_only:
                                if n_cnt > 1 or (n_cnt == 0 and w_cnt > 3):
                                    errors.append(
                                        f"{i_ctx} (Q{q_num}): answer '{exp}' exceeds '{word_limit}'"
                                    )
                            elif not allow_num:
                                if n_cnt > 0 or w_cnt > max_words:
                                    errors.append(
                                        f"{i_ctx} (Q{q_num}): answer '{exp}' ({w_cnt}w/{n_cnt}n) exceeds '{word_limit}'"
                                    )
                            else:
                                if w_cnt > max_words or n_cnt > max_nums:
                                    errors.append(
                                        f"{i_ctx} (Q{q_num}): answer '{exp}' ({w_cnt}w/{n_cnt}n) exceeds '{word_limit}'"
                                    )

        if len(q_nums) != len(set(q_nums)):
            errors.append(f"{s_ctx}: duplicate questionNumber detected")
        elif not is_continuous_valid_range(q_nums, skill, is_demo):
            errors.append(f"{s_ctx}: questionNumbers must be continuous valid sequence (got {q_nums})")

        for g_key, g_entries in either_order_groups.items():
            first_set = g_entries[0][1]
            if any(entry[1] != first_set for entry in g_entries):
                errors.append(
                    f"{s_ctx}: eitherOrderGroup '{g_key}' items must share identical acceptedAnswers"
                )
            if len(g_entries) != len(set(first_set)):
                errors.append(
                    f"{s_ctx}: eitherOrderGroup '{g_key}' has {len(g_entries)} items but {len(set(first_set))} unique letters"
                )

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate src/data/books/*.json Answer-Key DBs.")
    parser.add_argument("--file", help="Validate a single JSON file path instead of scanning src/data/books/")
    args = parser.parse_args()

    if args.file:
        paths = [args.file]
    else:
        repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        paths = sorted(glob.glob(os.path.join(repo_root, "src", "data", "books", "*.json")))

    if not paths:
        print(
            "OK: 0 commercial book JSON packs present in src/data/books/ "
            "(validator ready for Đợt 1–3 Cambridge 16–21 Answer-Key DBs)."
        )
        return 0

    all_errors: list[str] = []
    total_sections = 0
    total_questions = 0

    for p in paths:
        try:
            with open(p, "r", encoding="utf-8") as f:
                data = json.load(f)
        except Exception as exc:
            all_errors.append(f"{p}: failed to parse JSON: {exc}")
            continue

        errs = validate_pack(p, data)
        all_errors.extend(errs)
        if isinstance(data, dict) and isinstance(data.get("sections"), list):
            total_sections += len(data["sections"])
            for sec in data["sections"]:
                if isinstance(sec, dict) and isinstance(sec.get("items"), list):
                    total_questions += len(sec["items"])

    if all_errors:
        print(f"FAIL: {len(all_errors)} error(s) found across {len(paths)} file(s):", file=sys.stderr)
        for err in all_errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"OK: validated {len(paths)} book pack(s), {total_sections} section(s), "
        f"{total_questions} question(s) — 0 errors."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
