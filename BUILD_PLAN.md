# FirstPR build plan

Every requirement from `SPEC.md` and `PROOF_PLAN.md`, as ordered vertical milestones. An item is
checked only when its code exists and its tests pass (`npm run check`). Test files are named per item.

## M0. Scaffolding and tooling
- [x] Next.js 16 App Router + TypeScript strict + Tailwind 4
- [x] ESLint (zero warnings) and Prettier config
- [x] zod-validated config (`src/lib/config.ts`), `.env.example` with every variable
- [x] Structured JSON logger, `AppError` + central error mapping (`src/lib/http.ts`)
- [x] Postgres adapter (pg) + PGlite adapter, ordered SQL migrations, `npm run db:migrate`
- [x] Vitest projects `unit` and `integration`; isolated PGlite DB per file, truncate between tests (`tests/helpers/db.ts`)
- [x] Baseline smoke test (`tests/integration/smoke.test.ts`)
- [x] Coverage thresholds (lines 90, branches 80) on lib/domain/repositories/services/api

## M1. Data model (SPEC §7)
- [x] users (languages, topics, difficulty, public_profile, digest_opt_in, encrypted token, email)
- [x] repo_stats (all spec columns + stars, topics, size, AI policy, assignment rule, DeepWiki)
- [x] briefings keyed by (issue_url, issue_updated_at)
- [x] saved_issues with statuses saved|claimed|pr_open|merged|closed|archived and claimed_at
- [x] issue_impressions (shown|saved) for anti-swarm
- [x] watchlist, brief_usage, events, briefing_feedback, search/signal caches
- [x] Repository tests incl. concurrency of the daily limit and the 10-repo cap (`repositories.test.ts`)

## M2. F1 Sign in + skill profile
- [x] GitHub OAuth via Auth.js, scope `read:user`, no write access (`src/auth.ts`)
- [x] Token encrypted at rest (AES-256-GCM), never in the session or browser
- [x] Sign-up event on first sign-in
- [x] Languages: top 5 from public repos (forks ignored); topics: top 10 from starred repos
- [x] `/onboarding` pre-fills detected values, user edits languages, topics, difficulty
- [x] `GET/PATCH /api/me/profile` with validation and normalisation (`me.api.test.ts`)

## M3. F2 Issue finder
- [x] Search open, unassigned beginner issues per language, updated in 60 days, labels good first issue / beginner / easy / first-timers-only (+ help wanted behind a filter)
- [x] Hard filters: assignee, linked open PR, archived, no push in 90 days, PR-restricted repos
- [x] Soft penalty for claim comments in the last 14 days; claim-comment detector
- [x] Competition signal: distinct claimants + age; "🔥 crowded" at 2+
- [x] AI policy badge, license badge ("No license"), "get assigned first" badge
- [x] Anti-swarm: impressions, demote at 3+ saves in 7 days, per-user mixing
- [x] Live re-check on open/save/brief with the user's token; "Just got taken"; "checked X min ago"
- [x] UI filters: language, topic, difficulty, min score, stars range, label set, hide crowded
- [x] "For You" tab (languages + starred topics) and "All" tab
- [x] Cards: title, repo, score with breakdown, difficulty with reasons, labels, last activity, competition, badges, Brief me, Open on GitHub
- [x] `GET /api/issues`, `GET /api/issue-status/{o}/{r}/{n}` (`finder.api.test.ts`)

## M4. F3 Repo stats + score
- [x] Newcomer merge rate (180 days), median first maintainer response, activity, freshness, community files, no recent claim, with spec weights
- [x] Normalisation curves from the spec; neutral 0.5 + "not enough data" under 5 PRs
- [x] Stored per repo: license, CoC, PR restriction, AI policy, DeepWiki
- [x] 24 h cache; at most 20 new repos per page load, rest "score pending" and filled lazily via `GET /api/repo-stats/{o}/{r}`
- [x] Fixture tests on recorded responses for an active, a slow and a dead repo (`repoStatsFixtures.test.ts`)
- [x] Cron refresh of the 500 most-viewed repos daily with the app token (`/api/cron/refresh-stats`, `vercel.json`)

## M5. F4 Difficulty
- [x] Rule-based Easy/Medium/Hard with reasons (`difficulty.test.ts`)

## M6. F5 Issue briefing
- [x] Strict URL validation before any fetch
- [x] Issue + comments, README, CONTRIBUTING, tree paths; keywords → code search + tree matches → top 10, first 150 lines of top 5
- [x] Claude call behind one function, fixed JSON schema, untrusted content wrapped
- [x] Validation drops invented paths; "couldn't find the files confidently" fallback; no code in plan
- [x] Claim comment always asks a real question; shown to copy, never posted
- [x] Similar merged PRs (commits?path= → associated PRs), contribution rules box, DeepWiki link, "AI-generated, verify" note
- [x] Cache by (issue_url, updated_at); 10 briefings per user per day with refund on failure
- [x] `POST /api/brief`, `POST /api/brief/feedback` (👍/👎) (`brief.api.test.ts`)

## M7. F6 Tracker + public profile
- [x] PRs grouped: waiting, changes requested, merged, closed
- [x] Saved issues: save, claim, archive, delete; auto-detected PR opened / merged / closed
- [x] Claim reminder after 7 days without a PR; review helper links to the guide
- [x] Public `/u/{login}`, opt-in, off by default
- [x] `GET /api/me/prs`, `GET/POST/PATCH/DELETE /api/me/saved` (`me.api.test.ts`)

## M8. F7 Watchlist digest
- [x] Follow up to 10 repos (`GET/POST/DELETE /api/me/watchlist`)
- [x] Weekly cron email of new beginner issues passing the hard filters, opt-in, one-click unsubscribe (`system.api.test.ts`)

## M9. F8 MCP server
- [x] `find_issues` and `brief_issue` over stdio, live re-check before returning, no code-generation tool (`mcp.test.ts`)

## M10. F9 First PR guide
- [x] `/guide` with workflow, claiming, PR description, reviews, silence, AI use; linked from briefing and tracker

## M11. Pages (SPEC §5)
- [x] `/`, `/onboarding`, `/issues`, `/brief`, `/dashboard`, `/u/[login]`, `/watchlist`, `/guide`, `/how-it-works`, `/admin/stats`

## M12. Security and privacy (SPEC §9)
- [x] Read-only scope, encrypted tokens, server-side only
- [x] Issue URL validator; repo name validator
- [x] Prompt-injection hardening (data tags + fixed, validated schema)
- [x] Public profile opt-in; admin page restricted to `ADMIN_GITHUB_IDS`; cron routes require `CRON_SECRET`
- [x] JSON content-type guard on mutations; security headers

## M13. Proof (PROOF_PLAN)
- [x] §1 backtest script: as-of-t features, no-future-data guard + test, by-repo split, tuning on train, AUC, stars baseline, bands → `docs/BACKTEST.md`
- [x] §1 backtest run on real data and results published (README, `/how-it-works`)
- [x] §2 eval: case builder (base SHA, 1–5 non-test files), runner with no-LLM baseline, hit@3, recall@5, invented paths, history in `docs/EVAL.md`, rubric
- [x] §2 eval set built and baseline run recorded
- [x] §3 funnel events + `/admin/stats`; optional Plausible; `docs/FEEDBACK.md`
- [x] §4 `docs/MY_PRS.md` log

## M14. Delivery
- [x] README with setup, env vars, architecture, results
- [x] Final audit against SPEC; `npm run check` green

## M15. Production
- [x] Deployed to Vercel Hobby (`icn1`) with Supabase Postgres (pooler) at https://firstpr-bay.vercel.app
- [x] Crons fit Hobby's daily limit; fast finder accepts searches up to 26 h old
- [x] Database TLS verified with `DATABASE_CA_CERT`
- [x] Request logs include the error code and message (`system.api.test.ts`)
- [x] Whole-repo audit: 13 fixes with tests (docs/DECISIONS.md #25)
- [ ] `GITHUB_APP_TOKEN` from a separate bot account
- [ ] Verified Resend domain for `DIGEST_FROM_EMAIL`
- [ ] Lighthouse run and demo GIF
