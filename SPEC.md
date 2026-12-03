# FirstPR — Spec

> Help developers go from "I want to contribute" to a **merged first PR**: find issues that will actually get merged, understand them fast, and track progress.

Status: Draft v1 · 2026-12-02

---

## 1. Problem

- Finding a "good first issue" is solved (GitHub, goodfirstissue sites, CLIs). Finding one that **won't waste your time** is not: many are in dead repos, already claimed, or ignored by maintainers.
- The #1 barrier for newcomers is **understanding the codebase** — knowing which files to touch and how to set up the project.
- The first contribution is where most newcomers quit, usually after a slow or silent maintainer.

## 2. Goals / Non-goals

**Goals (v1)**
1. Show skill-matched issues ranked by a **Merge Likelihood score** (0–100) built from real GitHub data.
2. Hide issues that are already claimed or in inactive repos.
3. Generate an **Issue Briefing** for any GitHub issue: summary, likely files, setup steps, plan.
4. Track the user's open PRs and show a public profile of merged PRs.
5. **Be good for maintainers, not just for newcomers**: spread users across issues, respect each repo's rules, never generate code.
6. Prove the score works with a published backtest.

**Non-goals (v1)**
- Writing the code fix or opening PRs/comments for the user (it defeats the point and adds to the low-effort-PR flood maintainers complain about).
- GitLab / Bitbucket.
- Mobile app, push notifications. (The only email is the opt-in weekly digest, F7.)
- "Estimated time to fix" — there's no honest way to measure it.

**Design rules (from competitor research, §14)** — every feature must follow these:
1. Never show an issue as available without checking it live first (no stale listings).
2. Every number shown has a visible breakdown, and the score is backtested.
3. Never send many users to the same issue.
4. Never generate fix code, and never post to GitHub on the user's behalf.
5. Every AI output is grounded in real repo data and checked (file paths, PR links).
6. Repo rules (PR restrictions, AI policy, "get assigned first") are shown and respected.
7. Keep scope small enough that the app is still maintained after launch.

## 3. Users

- **Primary:** students and junior devs who know 1–2 languages and have never had a PR merged.
- **Secondary:** experienced devs new to open source who want a repo with responsive maintainers.

## 4. Features

### F1. Sign in + skill profile
- Sign in with GitHub OAuth (scope: `read:user`; no repo write access).
- Auto-detect skills: count languages across the user's public repos (`GET /users/{login}/repos` → `language`), top 5 pre-selected.
- Auto-detect interests: collect topics from the user's **starred repos** (`GET /users/{login}/starred` → `topics`), top 10 pre-selected. (Borrowed from IssueScout's "For You" tab.)
- User can edit: languages, topics (e.g. `react`, `cli`, `ml`), preferred difficulty.
- The finder opens on a **"For You"** tab (matches languages + starred topics) with an "All" tab beside it.

**Acceptance:** a new user sees their stack and interests pre-filled within 3 seconds of sign-in and can change them.

### F2. Issue Finder
- Query GitHub Search for open, unassigned beginner issues in the user's languages:
  ```
  GET /search/issues?q=is:issue is:open no:assignee
      label:"good first issue" language:{lang} updated:>{today-60d}
      &sort=updated&per_page=50
  ```
  Also query labels `"help wanted"`, `"beginner"`, `"easy"`, `"first-timers-only"`.
- For each result, look up the cached **Repo Stats** (F3) and compute **Merge Likelihood** and **Difficulty**.
- **Hard filters (hidden by default):**
  - issue has an assignee
  - issue has a linked open PR (timeline `cross-referenced` event from an open PR)
  - repo archived, or no commit to the default branch in 90 days
  - repo only accepts PRs from collaborators, or its CONTRIBUTING/README says outside PRs are closed
- **Soft penalty:** a comment like "I'd like to work on this" / "can I take this" in the last 14 days.
- **Competition signal:** number of distinct people who commented asking for the issue + how many hours old it is. Show "🔥 crowded" when 2+ people have asked. Brand-new good first issues get swarmed within hours, so a slightly older, quiet issue is often the better pick.
- **AI policy badge:** if CONTRIBUTING.md mentions AI-generated contributions, show the rule (e.g. "AI-assisted PRs only on pre-approved issues").
- **License badge:** warn "No license" on repos without one (contributions there are legally unclear).
- **Spread users out (anti-swarm):** record how many FirstPR users saw / saved each issue (`issue_impressions`). Demote an issue once 3+ users saved it in the last 7 days, and mix in quieter issues so the top 10 differ between users with the same stack.
- **Live re-check (no stale listings):** when a card is opened, saved, or briefed, re-fetch the issue's assignee, state, and linked PRs with the user's token. If it's taken, show "Just got taken" and remove it. Every card shows "checked X min ago".
- Filters in the UI: language, topic, difficulty, minimum score, repo stars range, label set (good first issue only / + help wanted), hide crowded.
- Each card shows: title, repo, score with a breakdown tooltip, difficulty with reasons, labels, last activity, competition, license and AI policy badges, "checked X min ago", "Brief me" button, "Open on GitHub" link.

**Acceptance:** for a user with `TypeScript`, the list loads in < 2 s from cache (< 6 s cold), contains no assigned, linked-PR, or PR-restricted issues, every card shows a score breakdown, and opening a card that was assigned in the meantime shows "Just got taken".

### F3. Repo Stats + Merge Likelihood score
Computed per repo, cached 24 h.

| Signal | Source | Weight |
|---|---|---|
| Newcomer merge rate — share of PRs merged in the last 180 days whose `author_association` is `FIRST_TIME_CONTRIBUTOR` or `FIRST_TIMER` | `GET /repos/{o}/{r}/pulls?state=closed&per_page=100` | 35 |
| Median time to first maintainer response on PRs (comment or review from `OWNER`/`MEMBER`/`COLLABORATOR`) | PR reviews + issue comments for the sampled PRs | 25 |
| Repo activity — days since last commit on the default branch | `GET /repos/{o}/{r}` → `pushed_at` | 15 |
| Issue freshness — days since the last comment on the issue | issue `updated_at` / comments | 10 |
| Community health files — CONTRIBUTING (3), license (1), code of conduct (1) | `GET /repos/{o}/{r}/community/profile` | 5 |
| No recent claim comments | issue comments, last 14 days | 10 |

Not in the score, but stored per repo and shown as badges/filters: license present, code of conduct present, PR restriction (from CONTRIBUTING/README text: "PRs from outside contributors are closed", "must be assigned"), AI policy text, DeepWiki page exists.

- Each signal is normalised to 0–1, multiplied by its weight, and the total is 0–100.
- Response time: ≤ 2 days → 1.0, ≥ 30 days → 0, linear in between. Same shape for repo activity (≤ 7 days → 1, ≥ 90 → 0) and issue freshness (≤ 14 → 1, ≥ 120 → 0).
- When there are fewer than 5 newcomer PRs in the window, use a neutral 0.5 for merge rate and label it "not enough data".
- The UI always shows the breakdown (e.g. "Maintainers reply in ~1.5 days · 72% of newcomer PRs merged").
- **Backtest (required before launch):** script `scripts/backtest.ts` takes ~300 beginner issues closed 3–9 months ago, recomputes each repo's score using only data from before the issue was opened, and checks whether a first-timer's PR on it was merged. Output: merge rate per score band (0–40 / 40–70 / 70–100). Publish the table in the README and on a `/how-it-works` page. If the bands don't separate, adjust weights and re-run.

### F4. Difficulty estimate
A rule-based score shown as Easy / Medium / Hard, with the reasons that produced it.
- Easier: labels `docs`, `typo`, `easy`, `first-timers-only`; short body; issue names exactly one file.
- Harder: labels `bug` + `needs-investigation`, `refactor`, `performance`; > 10 comments; body mentions several modules; repo is very large (> 5k files).
- v2 idea: calibrate the weights against real merged PRs (lines changed, files touched).

### F5. Issue Briefing (main differentiator)
Input: any GitHub issue URL (from the finder or pasted in).
Steps:
1. Fetch issue body + comments, repo README, CONTRIBUTING.md, and the file tree (`GET /repos/{o}/{r}/git/trees/{branch}?recursive=1`, paths only).
2. Pick candidate files: keywords from the issue (identifiers, error messages, file names) → GitHub code search (`GET /search/code?q={kw} repo:{o}/{r}`), plus matching tree paths. Keep the top 10, then fetch the first ~150 lines of the top 5.
3. Send it all to an LLM with a fixed JSON output schema:
   ```json
   {
     "summary": "plain-English explanation of what is asked",
     "likely_files": [{ "path": "...", "why": "..." }],
     "setup_steps": ["..."],
     "plan": ["step 1", "step 2"],
     "questions_to_ask_maintainer": ["..."],
     "claim_comment_draft": "..."
   }
   ```
4. Validate the JSON. Drop any `likely_files` path that is not in the real tree, so made-up paths never reach the user. If no path survives, say "couldn't find the files confidently" instead of guessing.
5. Cache by `(issue_url, issue.updated_at)`.

The `claim_comment_draft` must ask a real question about the issue (not just "can I work on this?") and is shown for the user to copy. The app never posts it.

- **Similar merged PRs:** list up to 3 merged PRs that touched the same `likely_files` (from `GET /repos/{o}/{r}/commits?path=` → associated PRs). Real examples of accepted changes are the best guide to the project's style, and are hard to get wrong.
- **Contribution rules box:** the repo's rules pulled out of CONTRIBUTING.md: "get assigned before opening a PR", test command, commit format, AI policy.
- Link to the repo's DeepWiki page (`https://deepwiki.com/{o}/{r}`) when it exists, for architecture-level reading.
- **Never generates the fix or a PR.** The briefing explains; the user writes the code. This keeps the app from becoming another source of the low-effort PRs maintainers are complaining about.
- Show a clear "AI-generated, verify before acting" note.
- Limit: 10 briefings per user per day (cost control).

**Acceptance:** for 10 sample issues, every `likely_files` path exists in the repo, and a briefing returns in < 20 s cold and < 1 s cached.

### F6. Contribution Tracker + public profile
- The dashboard lists the user's PRs (`GET /search/issues?q=is:pr author:{login}`) grouped as: Waiting for review · Changes requested · Merged · Closed.
- "Saved issues" list (bookmarked from the finder), with an Archive action for done or abandoned ones.
- Saved issue states: Saved → Claimed (user ticks "I commented to claim it") → PR opened (auto-detected) → Merged / Closed, or Archived.
- **Claim reminder:** if a saved issue was claimed by the user 7+ days ago and has no PR yet, show a banner nudging them to post an update or release the claim, so the issue doesn't stay blocked for others.
- **Review helper:** when a PR has "changes requested", link the review and show tips for responding (from the F9 guide).
- Public page `/u/{login}`: merged PR count, repos contributed to, list of merged PRs with links. Opt-in, off by default.

### F7. Watchlist digest (v1.1)
- Follow up to 10 repos. Get a weekly email (Vercel Cron + an email API) listing new beginner issues from those repos that pass the hard filters. Opt-in, one-click unsubscribe.
- Idea taken from CodeTriage's daily issue email, which keeps people coming back.

### F8. MCP server / CLI (stretch)
- Expose `find_issues` and `brief_issue` as an MCP server so users can call them from Claude Code, Cursor, etc., inside the repo they just cloned. GFI Scout already ships one, so it's a known pattern.
- Same rules apply: no code generation tool, live re-check before returning an issue.

### F9. First PR guide
Research shows newcomers also struggle with missing skills and the social side (fear of looking stupid, not knowing etiquette). A short static guide at `/guide`:
- fork → branch → commit → PR, with the exact git commands
- how to claim an issue politely and why to wait to be assigned
- how to write a PR description (template), link the issue (`Fixes #123`)
- how to respond to review comments, and what to do if nobody replies in 2 weeks
- the project's AI-use expectations: disclose AI help, understand every line you submit
The briefing and tracker link to the relevant section at the right moment.

## 5. Pages

| Route | Purpose |
|---|---|
| `/` | Landing page + sign in |
| `/onboarding` | Confirm or edit detected skills |
| `/issues` | Finder (F2) |
| `/brief?url=...` | Issue Briefing (F5) |
| `/dashboard` | Tracker + saved issues + claim reminders (F6) |
| `/u/[login]` | Public profile |
| `/watchlist` | Followed repos + digest settings (F7) |
| `/guide` | First PR guide (F9) |
| `/how-it-works` | Score formula + backtest results (F3) |

## 6. Architecture

- **Next.js (App Router) + Tailwind** on Vercel.
- **Auth:** GitHub OAuth through NextAuth/Auth.js. The user's token is stored server-side only and **never sent to the browser**.
- **API routes (server):** all GitHub and LLM calls happen here.
- **DB:** Supabase Postgres for the cache and user data.
- **Background refresh:** a Vercel Cron job every 6 h recomputes stats for the 500 most-viewed repos, using an app-level token.

```
Browser ──> Next.js API routes ──> GitHub REST API
                 │        └──────> LLM API
                 └──> Postgres (cache, users, saved issues)
```

### API routes
| Method | Route | Does |
|---|---|---|
| GET | `/api/issues?lang=&topic=&difficulty=&minScore=` | Search + score + filter |
| GET | `/api/repo-stats/{owner}/{repo}` | Cached stats + score parts |
| POST | `/api/brief` `{ url }` | Generate or return a cached briefing |
| GET | `/api/issue-status/{owner}/{repo}/{n}` | Live re-check: assignee, state, linked PRs |
| GET | `/api/me/prs` | The user's PRs grouped by status |
| POST/DELETE | `/api/me/saved` `{ issueUrl }` | Bookmark an issue |
| PATCH | `/api/me/saved` `{ issueUrl, status }` | Mark claimed / archived |
| PATCH | `/api/me/profile` | Skills, topics, public profile toggle |
| GET/POST/DELETE | `/api/me/watchlist` | Followed repos (F7) |
| GET | `/api/cron/refresh-stats` | Cron: refresh popular repo stats |
| GET | `/api/cron/digest` | Cron: send weekly digests (F7) |

## 7. Data model

```sql
users        (id, github_login, languages text[], topics text[],
              difficulty text, public_profile bool, created_at)
repo_stats   (repo text pk, newcomer_merge_rate real, newcomer_pr_sample int,
              median_first_response_hours real, pushed_at timestamptz,
              has_contributing bool, has_license bool, has_coc bool,
              pr_restricted bool, ai_policy text, has_deepwiki bool,
              computed_at timestamptz)
briefings    (issue_url text, issue_updated_at timestamptz, json jsonb,
              created_at, primary key (issue_url, issue_updated_at))
saved_issues (user_id, issue_url, status text  -- saved|claimed|pr_open|merged|closed|archived
              , claimed_at timestamptz, created_at,
              primary key (user_id, issue_url))
issue_impressions (issue_url, user_id, kind text -- shown|saved
              , at timestamptz)          -- for anti-swarm demotion
watchlist    (user_id, repo text, primary key (user_id, repo))
users.digest_opt_in bool                 -- add to users
brief_usage  (user_id, day date, count int, primary key (user_id, day))
```

## 8. Rate limits & cost

- GitHub: 5,000 REST requests per hour per token, **30 per minute for search** and **10 per minute for code search**. So:
  - cache repo stats for 24 h, and compute them for at most 20 new repos per page load (the rest show "score pending" and fill in lazily)
  - use the **user's** token for their own requests, so the limits scale with the number of users
  - use conditional requests (`If-None-Match`/ETag), which don't count against the limit when nothing changed
  - live re-checks are one cheap REST call per opened card, on the user's token
- LLM: send the tree as paths only and cap file snippets, to keep each briefing within a set budget. Cache aggressively and enforce the daily limit per user.

## 9. Security & privacy

- OAuth scope is read-only. Tokens are encrypted at rest and only used server-side.
- Validate that a briefing URL matches `^https://github.com/{owner}/{repo}/issues/{n}$` before fetching.
- Treat issue text and repo files as untrusted content in the LLM prompt (wrap them as data; the output schema is fixed and validated).
- The public profile is opt-in.

## 10. Testing

- Unit tests: score normalisation and weighting (edge cases: no data, 0 PRs, very old repo), difficulty rules, claim-comment detector, competition count, PR-restriction and AI-policy text detection, anti-swarm demotion, URL validator, removal of made-up file paths.
- Fixture tests: recorded GitHub API responses for 3 real repos (active, slow, dead) → expected score bands; an issue assigned after caching → live re-check removes it.
- Backtest script (F3) runs and its score bands separate merge rates. Method in [PROOF_PLAN.md](PROOF_PLAN.md) §1.
- **Briefing eval:** 50 closed issues whose fixing PR is known; `npm run eval` compares suggested files with the files the PR changed (hit@3, recall@5, invented paths = 0) against a no-LLM baseline. Method in [PROOF_PLAN.md](PROOF_PLAN.md) §2.
- Manual check: generate briefings for 10 real issues and confirm the files and "similar merged PRs" are correct and no fix code appears.

## 11. Milestones (≈ 4 weeks)

| When | Deliverable |
|---|---|
| Days 1–2 | Next.js + Auth.js GitHub login, Supabase, skill + starred-topic detection (F1) |
| Days 3–5 | Finder with hard filters, live re-check, repo stats + score + breakdown UI (F2, F3) |
| Days 6–7 | Difficulty rules (F4), competition/license/AI-policy badges, anti-swarm, caching, rate-limit handling |
| Days 8–9 | Backtest script + `/how-it-works` page; tune weights |
| Days 10–14 | Issue Briefing (F5): path validation, similar merged PRs, rules box, DeepWiki link, cache, daily limit |
| Days 15–17 | Tracker, claim states, claim reminder, public profile (F6) |
| Day 18 | First PR guide (F9) |
| Days 19–20 | Tests, polish, deploy, README with screenshots + backtest table |
| Days 21–23 | Watchlist digest (F7) |
| Days 24+ | MCP server (F8) |
| Bonus | Blog post: "I measured how fast 500 repos respond to first-time contributors" |

If time is short, ship after day 20; F7 and F8 are add-ons.

## 12. Success metrics

- Share of users who open "Brief me" → claim → open a PR (tracked via saved issue → PR found).
- Median score of issues users pick vs. their PR merge rate (does the score predict merges?).
- Maintainer health: share of claimed issues abandoned without a PR (target: falling over time), and no issue saved by more than 3 users in a week.
- Your own: at least 3 merged PRs found through the app, shown on your public profile.

## 13. Risks

| Risk | Mitigation |
|---|---|
| GitHub search rate limits | Cache, user tokens, lazy scoring |
| LLM suggests the wrong files | Path validation against the tree; show reasons; "verify" note |
| Score feels arbitrary | Always show the breakdown; publish the formula |
| Maintainers flooded by low-effort claims | Draft comment asks a real question; no auto-commenting |
| App adds to the "AI slop" PR problem | No code generation; show repo AI policy; push "get assigned first" |
| Stale data (competitors sync on a schedule and show taken issues) | Re-check assignee + linked PR live when a card is opened |
| Score claims nobody verified | Backtest the score (see §14, problem 2) and publish the result |

## 14. Competitor research (Dec 2026)

### What exists
| Tool | What it does | Worth borrowing |
|---|---|---|
| IssueScout | Good-first-issue list + 0–100 "Community Health Score" (CONTRIBUTING, license, CoC, activity, stars, response time, merge rate) | "For You" tab using **starred-repo topics**, bookmark + archive |
| GFI Scout | CLI + MCP server, filters abandoned repos and over-claimed issues | MCP server (F8) |
| CodeTriage | Emails you an open issue daily from repos you choose | Watchlist digest (F7) |
| goodfirstissue.dev / GitHub built-in | Lists of labelled issues; GitHub uses ML + labels | — (this is the commodity part) |
| Code Sherpa, Tissue.AI, DevOnboard AI (hackathon projects) | Paste an issue/repo → AI summary, files, fix steps | Proof the briefing idea resonates; they lack validation |
| DeepWiki | AI wiki for 50k+ popular repos | Link to it instead of rebuilding architecture docs |
| Research (arXiv 2511.03549) | Explains code using PRs, issues and commit messages | "Similar merged PRs" in the briefing |

### Problems to avoid
1. **Stale listings.** Indexers sync on a schedule, so users click issues that are already taken. → Live re-check on open.
2. **Unverified scores.** IssueScout's "80+ means someone will review your PR" is the author's claim, not measured. → Backtest: take issues from 6 months ago, compute the score as of then, check whether newcomer PRs on them were merged. Publish the result in the README. This is the strongest interview talking point.
3. **Feeding the swarm.** In 2026 maintainers (OpenStreetMap/iD, Godot, tldraw, Ghostty) report good first issues getting flooded with low-quality AI PRs within hours; some now auto-close outside PRs. A tool that pushes thousands of beginners at the same fresh issues makes this worse. → Competition signal, spread recommendations across many issues, prefer "get assigned first", no generated code.
4. **Hallucinated guidance.** Issue-explainer hackathon tools give fix steps with no grounding. → Path validation + real merged PR examples.
5. **Ignoring repo rules.** Some repos now restrict PRs to collaborators or have AI policies. → Hard filter + AI policy badge.
6. **Dead side projects.** Most finders stop updating after launch. → Keep scope small enough to maintain; cron refresh.

7. **Generic AI fix steps / AI writing the code.** → No code generation anywhere (F5, F8), app never posts to GitHub.
8. **Newcomers stuck on skills and etiquette, not just on finding issues.** → First PR guide (F9), review helper (F6).
9. **Unclear legal status.** → License badge (F2).

### Where each problem is handled
| Problem | Handled in |
|---|---|
| 1 Stale listings | F2 live re-check, `/api/issue-status`, "checked X min ago" |
| 2 Unverified score | F3 backtest, `/how-it-works`, §10 |
| 3 Swarming issues | F2 competition signal + anti-swarm, F6 claim reminder, F9 etiquette, §12 metric |
| 4 Hallucinated guidance | F5 path validation, similar merged PRs, "couldn't find" fallback |
| 5 Ignoring repo rules | F2 PR-restriction filter + AI policy badge, F5 rules box |
| 6 Dead side project | Design rule 7, §11 cut line, cron refresh |
| 7 AI writing code | Non-goals, F5, F8 |
| 8 Skills/etiquette | F9, F6 review helper |
| 9 No license | F2 license badge |

### Add-ons taken from competitors / research
| Add-on | From | Where |
|---|---|---|
| "For You" tab from starred-repo topics | IssueScout | F1, F2 |
| Bookmark + archive | IssueScout | F6 |
| License + code of conduct in health score | IssueScout | F3 |
| Abandoned-repo + over-claimed filters | GFI Scout | F2 |
| MCP server / CLI | GFI Scout | F8 |
| Email digest of issues from chosen repos | CodeTriage | F7 |
| Issue → summary, files, steps | Code Sherpa, Tissue.AI | F5 (plus validation they lack) |
| Architecture docs link | DeepWiki | F5 |
| Explain code via past PRs/commits | arXiv 2511.03549 | F5 similar merged PRs |
| Competition signal, rules box, claim reminder, backtest | Own ideas from the research above | F2, F5, F6, F3 |

Sources: [IssueScout](https://dev.to/axrisi/ever-spent-hours-looking-for-an-open-source-issue-to-contribute-to-those-days-are-over-5cn) · [gfi-scout](https://pypi.org/project/gfi-scout) · [CodeTriage](https://codetriage.com/what) · [GitHub: how we built good first issues](https://github.blog/open-source/maintainers/how-we-built-good-first-issues) · [OSM AI PR thread](https://lists.openstreetmap.org/pipermail/rails-dev/2026-April/049116.html) · [GitHub: Eternal September](https://github.blog/open-source/maintainers/welcome-to-the-eternal-september-of-open-source-heres-what-we-plan-to-do-for-maintainers/) · [The Register: Godot](https://www.theregister.com/2026/02/18/godot_maintainers_struggle_with_draining/) · [AI onboarding tools](https://scrimba.com/articles/best-ai-tools-for-onboarding-developers-2026/) · [Code Sherpa](https://builder.aws.com/content/3JavqhFKxKaTZbC8g2KrJBUCe2A/code-sherpa-team-meridian) · [Tissue.AI](https://devpost.com/software/tissue-ai) · [arXiv 2511.03549](https://arxiv.org/abs/2511.03549v1)

## 15. Open questions

- Which LLM provider to use, given budget? (pick one; keep the call behind a single function)
- Should "help wanted" issues be included by default, or only on request? (Spec default: off, toggle in filters.)
- Anti-swarm threshold (3 saves / 7 days) is a guess — tune after launch.
