# Human rating rubric for briefings (PROOF_PLAN §2)

Rate the summary and plan of 20 briefings from `eval/cases.json`, 1–5 each, then save
`eval/human-scores.json` as `[{ "issue_url": "...", "score": 4 }]`. `npm run eval` prints the average.

| Score | Summary | Plan |
|---|---|---|
| 5 | Correct, specific to this issue, a newcomer understands what to change | Steps lead to the actual fix area; nothing wrong or invented |
| 4 | Correct with minor vagueness | Mostly right order and places; one step generic |
| 3 | Roughly right but generic or missing a key detail | Plausible but would need the maintainer's help |
| 2 | Partly wrong | Points at the wrong place or misses the main step |
| 1 | Wrong or misleading | Would waste the newcomer's time |

Automatic 1: the briefing contains code that implements the fix.
