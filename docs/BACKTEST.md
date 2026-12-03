# Score backtest

Generated 2026-12-02 by `npm run backtest`. Raw data: `data/backtest.csv`.

**Question:** if FirstPR had existed a few months ago, would high-score issues have been merged more often?

## Method

- Closed beginner issues (`label:"good first issue"`, closed 2026-03-01..2026-08-31) across 8 languages, at most 3 per repo.
- For each issue, `t = created_at + 3 days`. Every score input uses only data from before `t` (PRs closed in the 180 days before `t`, comments and reviews dated before `t`, the last commit before `t`). A guard throws if any input timestamp is at or after `t`.
- Outcome = 1 when a PR in the same repo that references the issue was merged and its author was not OWNER/MEMBER/COLLABORATOR.
- Issues already closed before `t` are dropped (a user would never have seen them).
- Split 70/30 **by repo**. Weights were tuned on the 70% only; every number below is from the 30% test repos.

## Results (test split: 293 issues, 269 repos)

Overall newcomer merge rate (baseline): **44%**

### Spec weights

| Score band | Issues | Merged by newcomer |
|---|---|---|
| 0–80 | 125 | 18% |
| 80–92 | 90 | 62% |
| 92–100 | 78 | 63% |

AUC: **0.727**

### Weights tuned on the training split

| Score band | Issues | Merged by newcomer |
|---|---|---|
| 0–80 | 101 | 16% |
| 80–92 | 83 | 43% |
| 92–100 | 109 | 70% |

AUC: **0.772** (train AUC 0.721 → 0.763)

### Baselines and single signals (test split)

| Ranking by | AUC |
|---|---|
| Stars alone | 0.709 |
| newcomerMergeRate alone | 0.716 |
| responseTime alone | 0.675 |
| repoActivity alone | 0.532 |
| issueFreshness alone | 0.500 |
| communityFiles alone | 0.662 |
| noRecentClaim alone | 0.426 |
| Full score (spec weights) | 0.727 |
| Full score (tuned weights) | 0.772 |
| Full score (app weights: tuned, rounded; `src/domain/score.ts`) | 0.770 |

### Weights

| | newcomerMergeRate | responseTime | repoActivity | issueFreshness | communityFiles | noRecentClaim |
|---|---|---|---|---|---|---|
| Spec | 35 | 25 | 15 | 10 | 5 | 10 |
| Tuned | 24 | 25.5 | 5.7 | 35.2 | 9.6 | 0 |
| App | 24 | 25 | 6 | 35 | 10 | 0 |

## Experiments (one change at a time, test split)

Each row changes one thing on top of the tuned weights. A changed signal gets its weights re-tuned on the training split.

| Change | Before | After | Kept? |
|---|---|---|---|
| Claim signal counts only first-time claimers (no PR in the repo before `t`): 23 of 42 claimed issues | claim-signal AUC 0.426, score AUC 0.772 | claim-signal AUC 0.466, score AUC 0.772 | no |
| Add log10(stars) as a signal (weight 10, tuned on train) | score AUC 0.772 | score AUC 0.775 | no |

**Band cut points.** The old 40 / 70 edges (tuned score, test split):

| Score band | Issues | Merged by newcomer |
|---|---|---|
| 0–40 | 0 | – |
| 40–70 | 52 | 12% |
| 70–100 | 241 | 51% |

Edges at the training split's tertiles (80 / 92). The app's `BAND_CUTS` are 80 / 92, and the result tables above use them:

| Score band | Issues | Merged by newcomer |
|---|---|---|
| 0–80 | 101 | 16% |
| 80–92 | 83 | 43% |
| 92–100 | 109 | 70% |

## Totals

1000 issues from 930 repos; 468 (47%) were fixed by a merged newcomer PR.

1898 of 3896 sampled-window issues (49%) were closed within 3 days of being opened, before `t`, and are excluded: by the time a newcomer would find them, they were gone.

Which weights the app uses, and why: `docs/DECISIONS.md` #17 (update it after every re-run).

## Known limitations

- Community files (CONTRIBUTING, license, code of conduct) and star counts use today's values: GitHub has no history API for them.
- `author_association` is reported as of today, so a first-timer whose PR was merged now shows as CONTRIBUTOR. Newcomer = anyone who is not OWNER/MEMBER/COLLABORATOR.
- Repo signals are computed once per repo at the earliest `t` among its sampled issues, which is before every issue's own `t`.
- The timeline API returns the first 100 events per issue.
- Only PRs that cross-reference the issue count as fixes; fixes that never mention the issue are labelled 0.
