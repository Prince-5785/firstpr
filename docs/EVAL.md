# Briefing accuracy eval

`npm run eval` runs every case in `eval/cases.json` against the repo as it was before the fix
(the fix PR's base commit) and compares suggested files with the files the PR changed. Each run is
appended below with the date and what changed. Method: PROOF_PLAN §2. Rubric: `docs/EVAL_RUBRIC.md`.

Known limit: GitHub code search only indexes the default branch, so code-search hits are kept only if
the path also exists at the base commit.

## 2026-12-02: First run: 50 cases, no-LLM baseline

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 49 | 47% | 43% | 0 |
| LLM briefing | not run (no ANTHROPIC_API_KEY) | | | |

## 2026-12-02: Keywords: strip markdown escapes and :line suffixes (db/pool.py:95 → db/pool.py)

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 48% | 42% | 0 |
| LLM briefing | not run (no ANTHROPIC_API_KEY) | | | |

## 2026-12-02: Tree/name matching uses 20 issue keywords instead of 8 (code search still uses the top 3)

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 58% | 45% | 0 |
| LLM briefing | not run (no ANTHROPIC_API_KEY) | | | |

## 2026-12-02: Tried folder-name matching (+1 when a keyword equals a folder in the path): reverted

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 58% | 43% | 0 |

hit@3 unchanged, recall@5 down 2 points: folder words mostly pulled in neighbours of the right file. Not kept.

## 2026-12-02: Files named in the issue (full path or exact file name) ranked first

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 58% | 46% | 0 |
| LLM briefing | not run (no ANTHROPIC_API_KEY) | | | |

## 2026-12-02: Files tested by a matched test file are added as candidates (foo.test.ts → foo.ts): no change on this set

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 58% | 46% | 0 |
| LLM briefing | not run (no ANTHROPIC_API_KEY) | | | |

## 2026-12-02: Files changed together with the top file in its last 3 commits before the fix (similar merged work) added as candidates

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 60% | 46% | 0 |
| LLM briefing | not run (no ANTHROPIC_API_KEY) | | | |

## 2026-12-02: first Gemini run

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 25 | 52% | 41% | 0 |
| LLM briefing (gemini-3.5-flash-lite) | 25 | 60% | 58% | 0 |

The model proposed 4 paths that do not exist at the base commit; validation removed all of them.

Only 25 of 50 cases ran: the other 25 hit Gemini's free-tier rate limit (HTTP 429) and were skipped. The eval now spaces AI calls and retries 429s; see the next entry for all 50.

## 2026-12-02: Gemini run, all 50 cases (AI calls paced, 429s retried)

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 60% | 46% | 0 |
| LLM briefing (gemini-3.5-flash-lite) | 50 | 80% | 62% | 0 |

The model proposed 4 paths that do not exist at the base commit; validation removed all of them.

## 2026-12-02: Agent and status docs (CLAUDE.md, AGENTS.md, STATUS.md, ROADMAP.md, CHANGELOG.md, …) score halved unless the issue names them

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 60% | 47% | 0 |

Also tried halving README.md: recall@5 back to 46%, because README is the real answer for some docs issues. Not kept.

## 2026-12-02: When nothing in the issue matches a file, suggest the 5 files changed most in the last 10 commits before the fix

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 62% | 49% | 0 |

The two changes above were measured without the LLM (no extra Gemini calls). The last LLM run (80% / 62%) predates them.

## 2026-12-02: Agent/status docs halved + most-changed-files fallback; Gemini key rotation and backoff

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 62% | 49% | 0 |
| LLM briefing (gemini-3.5-flash-lite) | 50 | 76% | 61% | 0 |

The model proposed 4 paths that do not exist at the base commit; validation removed all of them.

## 2026-12-02: Same code as the previous entry, repeated to measure run-to-run noise

| Mode | Cases | hit@3 | recall@5 | invented paths shown |
|---|---|---|---|---|
| Baseline (keywords → code search → tree match, no LLM) | 50 | 62% | 49% | 0 |
| LLM briefing (gemini-3.5-flash-lite) | 50 | 78% | 63% | 0 |

The model proposed 4 paths that do not exist at the base commit; validation removed all of them.

Run-to-run noise: the same code scored 76% / 61% and 78% / 63% with Gemini, so differences of about 4 points
(2 cases) are noise at 50 cases. The two retrieval changes are kept: no measurable change with the LLM
(80% / 62% before is within the noise), +2 / +3 points without it.
