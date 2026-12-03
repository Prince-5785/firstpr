# FirstPR — Proof Plan

How to turn FirstPR from "an app I built" into "an app with numbers behind it".
Four pieces of proof, then how to present them.

| Proof | Target | Done when |
|---|---|---|
| 1. Score backtest | 300+ historical issues, held-out test set | Table of merge rate by score band in README |
| 2. Briefing accuracy | 50 issues with known answers | `npm run eval` prints hit@3, recall@5, invented paths = 0 |
| 3. Real users | 50 sign-ups, 15 weekly active, 10 PRs opened via the app | Numbers from your own DB, not guesses |
| 4. Your own merged PRs | 3 merged (keep 5–6 in progress) | Links on your public profile page |

Rule for everything below: **report the real number, even if it's bad.** A weak result explained honestly ("stars alone predicted merges as well as my score, so I changed X") is a better interview story than a perfect number nobody believes.

---

## 1. Score backtest

**Question it answers:** "If FirstPR had existed 6 months ago, would high-score issues actually have been merged more often?"

### Build the dataset
1. Search closed beginner issues from a past window, across ~8 languages:
   ```
   GET /search/issues?q=is:issue is:closed label:"good first issue"
       language:{lang} closed:2026-03-01..2026-08-31&per_page=100
   ```
2. Sample **300–500 issues from at least 100 repos**, at most 5 per repo (so one huge repo doesn't dominate).
3. Label each issue with the **outcome**: `1` if a PR that references or closes it (timeline `cross-referenced` / `connected` events) was **merged** and its author was not a maintainer (`author_association` not `OWNER`/`MEMBER`/`COLLABORATOR`). Otherwise `0`.
4. Save raw API responses to disk (`data/raw/*.json`) so re-runs cost no API calls, and commit the final CSV (`data/backtest.csv`) so anyone can check your work.

### Compute the score "as of then" (no peeking at the future)
For each issue, set `t = issue.created_at + 3 days` and use **only data from before `t`**:
- Newcomer merge rate and first-response time: repo PRs with `closed_at` between `t − 180 days` and `t`.
- Repo activity: last commit before `t` → `GET /repos/{o}/{r}/commits?until={t}&per_page=1`.
- Claim comments / issue freshness: issue comments with `created_at < t`.
- Community files: use today's value and note it as a known limitation (no history API).

Using anything after `t` (for example the repo's current `pushed_at`) leaks the answer and makes the result fake. Write one test that fails if any input timestamp is ≥ `t`.

### Analyse
1. Split 70% / 30% **by repo** (all issues of a repo go in the same half).
2. Tune weights on the 70% only. Report results on the 30%.
3. Report:
   - merge rate per score band (0–40 / 40–70 / 70–100) with issue counts
   - overall merge rate (the baseline)
   - **AUC** (a single number for "how well does the score rank issues")
   - comparison with a dumb baseline: ranking by stars alone. If your score doesn't beat stars, say so and find out why.
4. Output a markdown table into `docs/BACKTEST.md`. Example of the shape (fill with real numbers):

   | Score band | Issues | Merged by newcomer |
   |---|---|---|
   | 0–40 | ? | ?% |
   | 40–70 | ? | ?% |
   | 70–100 | ? | ?% |

### API budget
~400 issues × ~6 calls + ~120 repos × ~5 calls ≈ 3,000 calls. Fits in one hour of one token's 5,000/h limit. Search calls (30/min) are the bottleneck, so add a small sleep between them.

**Time:** 2–3 days (spec days 8–9, plus a day of analysis).

---

## 2. Briefing accuracy eval

**Question it answers:** "When FirstPR says 'look at these files', is it right?"

### Build the eval set (50 issues with known answers)
1. Find closed issues fixed by a merged PR (from the backtest dataset, or search `is:pr is:merged linked:issue`).
2. Keep PRs that change **1–5 non-test files** (bigger PRs aren't beginner-sized).
3. The **answer** = files changed in that PR: `GET /repos/{o}/{r}/pulls/{n}/files`.
4. Save as `eval/cases.json`: `{ issue_url, base_sha, expected_files[] }`.
5. Mix: at least 6 languages, at least 30 repos, a few docs-only issues.

### Run it fairly
- Run the briefing against the repo **as it was before the fix**: file tree at `base_sha`, not today's tree. Otherwise the answer may leak (new files, renamed paths).
- Known limit: GitHub code search only searches the current default branch. Write that limitation down, and only keep suggested paths that exist at `base_sha`.

### Metrics (`npm run eval`)
| Metric | Meaning | Rough target |
|---|---|---|
| hit@3 | at least one correct file in the top 3 | ≥ 70% |
| recall@5 | share of the correct files found in the top 5 | ≥ 50% |
| invented paths | suggested paths that don't exist | **0** (validation guarantees it) |
| human score | you rate summary + plan 1–5 on 20 cases, using a written rubric | ≥ 4 |

Also run a **baseline without the LLM** (keyword → code search → top hits). If the LLM doesn't beat it, that's important to know, and either result is a good interview point.

### Keep it running
- Re-run after every prompt or retrieval change. Append results to `docs/EVAL.md` with the date and what changed, e.g. "added similar merged PRs: hit@3 61% → 74%". That history shows engineering judgement.
- In the live app, add a "Were these the right files? 👍 / 👎" button and store it, which gives you a second, real-world accuracy number.

**Time:** 2 days to build the set + script, then minutes per re-run.

---

## 3. Real users

### Measure from day one
- Events already in the DB: sign-up, issue shown, saved, claimed, PR opened, merged. Add a `/admin/stats` page (only for you) that shows the funnel.
- Add privacy-friendly page analytics (e.g. Plausible or PostHog). No tracking beyond that.
- Funnel to report: **sign-ups → saved an issue → claimed → opened PR → merged**.

### Launch in three rounds
1. **Private beta (week 5): 5–10 people.** Friends, classmates, a college coding club. Watch 3 of them use it live over a call without helping. Write down every place they get stuck, then fix the top 5.
2. **Data launch (week 6).** Lead with the backtest, not the app: a post like *"I analysed 400 good first issues: here's what predicts whether your first PR gets merged"*, with the app as the "try it" link. Data posts spread; "I built a tool" posts mostly don't.
   - Where: dev.to / Hashnode, Hacker News "Show HN", r/opensource and r/github (read each subreddit's self-promotion rules first), LinkedIn, Peerlist, open-source newcomer Discords (e.g. First Contributions, EddieHub), college groups.
3. **Maintainers (week 7).** Message 3–5 maintainers of repos with many beginner issues. Ask: "Would this help or annoy you?" A maintainer saying "this is useful" is a strong, rare signal; their criticism goes in your write-up too.

### Talk to users
- 5 short (15 min) calls with real users. For each: what they tried, where they got stuck, did it lead to a PR.
- Keep `docs/FEEDBACK.md`: feedback → change you made. This is evidence you work from user data, not guesses.

**Targets (adjust honestly):** 50 sign-ups, 15 weekly active, 10 PRs opened through the app, a few merged.

---

## 4. Your own merged PRs — start this week, alongside building

Don't wait for the app to be done. Doing it by hand first also tells you what the app must do.

1. **Pick repos you're already using for this project**: Next.js ecosystem libraries, Auth.js, Supabase JS, Octokit, Tailwind plugins. "I fixed a bug in a library I depended on" is the best possible story.
2. Start small: a docs fix or type fix, then one real bug fix with a test.
3. Follow your own etiquette rules: read CONTRIBUTING, comment with a real question, **wait to be assigned**, keep the PR small, reply to reviews within 24 hours.
4. Keep **5–6 attempts going**: some will stall. Expect 3 merged in about 6–8 weeks.
5. Write the code yourself. You can use AI to understand code, but understand every line you submit. Maintainers spot unreviewed AI PRs, and it would contradict your project's whole message.
6. Log each attempt in `docs/MY_PRS.md`: repo, score FirstPR gave it, days to first reply, outcome. That's dogfooding data (does a high score match your experience?) and good material for the blog post.

---

## 5. Present the proof

### README (top of the repo)
1. One-line pitch: *"Predicts whether your first open-source PR will get merged, and shows you where to start."*
2. Live link + 30-second demo GIF.
3. **Three numbers**: backtest result, briefing hit@3, users / PRs opened.
4. "How the score works" → link to `docs/BACKTEST.md`.
5. "How accurate are the briefings" → link to `docs/EVAL.md`.
6. Architecture diagram + key trade-offs (why cache 24 h, why no code generation, why user tokens).

### Resume bullet (replace ? with your real numbers)
> Built FirstPR, a tool that ranks open-source issues by likelihood of merge (Next.js, GitHub API, LLM). Backtest on ? issues: top-band issues merged ?× more often than bottom band. Issue briefings point to the correct file in the top 3 for ?% of 50 test cases. ? developers signed up, ? PRs opened through it.

### Interview stories to prepare
- A decision the data changed (e.g. a weight you dropped after the backtest).
- How you stopped the backtest from using future data.
- How you kept the LLM from inventing files, and how you measured it.
- Why you refused to generate code, and the maintainer research behind that.
- Something that failed and what you did about it.

---

## Timeline (about 8 weeks)

| Week | Build (SPEC.md) | Proof work, in parallel |
|---|---|---|
| 1 | Auth, skills, finder | Pick 3 repos; first docs/type PR |
| 2 | Score, filters, badges | 2nd PR; start collecting backtest data |
| 3 | Backtest script + `/how-it-works`; start briefing | **Backtest results**; build eval set |
| 4 | Finish briefing, tracker, guide; deploy | **Eval running**; iterate prompt with eval |
| 5 | Fixes from beta | **Private beta**, 3 watched sessions |
| 6 | Polish | **Data blog post + launch** |
| 7 | Digest (F7) if users ask for it | Maintainer outreach, user calls |
| 8 | — | Final numbers into README, resume, blog update |
