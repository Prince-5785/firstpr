# FirstPR

**Predicts whether your first open-source PR will get merged, and shows you where to start.**

FirstPR finds beginner issues in your languages, hides the ones that waste your time (already assigned,
already have a PR, dead repo, repo that closes outside PRs), ranks the rest by a backtested
**Merge Likelihood** score with a visible breakdown, and briefs any issue file by file. It never
writes the fix and never posts to GitHub for you.

## The numbers

Real numbers, including the weak ones. Nothing here is estimated.

| Proof | Result | Details |
|---|---|---|
| Score backtest (1,000 closed good-first-issues, 930 repos, 8 languages; 30% held out by repo: 293 issues) | Top third of scores merged by a newcomer **69%** vs **16%** for the bottom third (4.4×). AUC **0.770** vs **0.709** for stars alone. | [docs/BACKTEST.md](docs/BACKTEST.md), [data/backtest.csv](data/backtest.csv) |
| Briefing accuracy (50 issues with known answers, run at the fix's base commit) | Gemini briefing: hit@3 **76–80%**, recall@5 **61–63%** over three runs, invented paths shown **0** (50 cases). No-LLM baseline: **62%** / **49%**, up from 47% / 43% after six measured retrieval changes. | [docs/EVAL.md](docs/EVAL.md) |
| Real users | 0 sign-ups, 0 PRs: not launched yet. `/admin/stats` reports the funnel from the DB. | [docs/FEEDBACK.md](docs/FEEDBACK.md) |

What the backtest changed ([decision #17](docs/DECISIONS.md)): on 449 issues, tuned weights looked overfit,
so the app kept the spec weights. On 1,000 issues the tuned weights held up (AUC 0.770 vs 0.727), so the app
now uses them. The claim signal ranked issues worse than chance and now has weight 0. Score bands are
tertiles (80/92), because with 40/70 edges no issue ever fell below 40. Live link and demo GIF: not deployed yet.

## Features

| Spec | What it does | Where |
|---|---|---|
| F1 | GitHub sign-in (`read:user`), languages from your repos, topics from your stars, editable | `/onboarding`, `src/services/profile.ts` |
| F2 | Finder: hard filters, claim/competition signals, AI-policy and license badges, anti-swarm ranking, live re-check, filters, For You / All | `/issues`, `src/services/finder.ts` |
| F3 | Repo stats + 0–100 score with breakdown, 24 h cache, cron refresh, backtest | `src/services/repoStats.ts`, `src/domain/score.ts`, `/how-it-works` |
| F4 | Rule-based difficulty with reasons | `src/domain/difficulty.ts` |
| F5 | Issue briefing: grounded files (validated against the tree), similar merged PRs, rules box, DeepWiki link, claim comment draft, 10/day | `/brief`, `src/services/briefing.ts` |
| F6 | PR tracker, saved issues with claim states and reminders, review helper, opt-in public profile | `/dashboard`, `/u/[login]` |
| F7 | Watchlist (10 repos) + weekly email digest with one-click unsubscribe | `/watchlist`, `/api/cron/digest` |
| F8 | MCP server with `find_issues` and `brief_issue` | `npm run mcp`, `src/mcp/server.ts` |
| F9 | First PR guide | `/guide` |
| Proof | Backtest, briefing eval, funnel at `/admin/stats` | `scripts/`, `docs/` |

## Setup

Requirements: Node 20.9+, a Postgres database (Supabase works), a GitHub OAuth app.

```bash
npm install
cp .env.example .env          # fill in the values below
npm run db:migrate
npm run dev                   # http://localhost:3000
```

GitHub OAuth app callback URL: `{APP_URL}/api/auth/callback/github`.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `DATABASE_CA_CERT` | recommended | The database's CA certificate (PEM). Without it TLS is on but the server isn't verified |
| `AUTH_SECRET` | yes | Auth.js session secret, also signs unsubscribe links |
| `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | yes | GitHub OAuth app |
| `TOKEN_ENCRYPTION_KEY` | yes | 32 bytes base64; encrypts users' GitHub tokens at rest |
| `APP_URL` | yes | Public URL, used in emails |
| `GEMINI_API_KEY` | for briefings (free) | Google AI Studio key: https://aistudio.google.com/apikey. Several keys, comma-separated, rotate |
| `ANTHROPIC_API_KEY` | for briefings (paid) | Claude API key; used first when both keys are set |
| `LLM_PROVIDER` | no | `gemini` or `claude`, to choose when both keys are set |
| `LLM_MODEL` | no | Defaults to `gemini-3.5-flash-lite` or `claude-opus-5-5` |
| `BRIEFING_DAILY_LIMIT` | no | Defaults to 10 per user per day |
| `CRON_SECRET` | for crons | Vercel sends it as a bearer token |
| `GITHUB_APP_TOKEN` | for crons | Read-only token for stats refresh, digest, public profiles |
| `RESEND_API_KEY`, `DIGEST_FROM_EMAIL` | for digest | Email sending (digest and the address-confirmation link) |
| `ADMIN_GITHUB_IDS` | no | Comma-separated numeric GitHub user ids allowed on `/admin/stats` (`gh api user --jq .id`) |
| `LOG_LEVEL` | no | `debug`, `info`, `warn`, `error`, `silent` |
| `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` | no | Privacy-friendly page analytics |

### Deploy

Deploy to Vercel with the variables above. `vercel.json` schedules the stats refresh daily (the most Vercel's Hobby plan allows)
and the digest on Mondays.

## Tests and checks

```bash
npm run test:unit          # pure logic, mocked I/O
npm run test:integration   # route handlers + real SQL on PGlite + fake/recorded GitHub
npm run test:coverage      # enforces 90% lines / 80% branches
npm run check              # format, lint, typecheck, all tests, production build
```

Integration tests need no Docker or network. They run the real migrations on PGlite (Postgres compiled
to WASM), call the Next.js route handlers directly, and replace GitHub with an in-memory fake or with
real responses recorded from three repos (`tests/fixtures/github`).

## Proof scripts

```bash
GITHUB_TOKEN=$(gh auth token) npm run backtest                 # docs/BACKTEST.md, data/backtest.csv
GITHUB_TOKEN=$(gh auth token) npm run eval:build               # eval/cases.json
GITHUB_TOKEN=$(gh auth token) GEMINI_API_KEY=... npm run eval -- --note "what changed"   # docs/EVAL.md
```

Raw GitHub responses are cached under `data/raw*`, so re-runs cost no API calls.

## Architecture

```
Browser ──> Next.js route handlers ──> services ──> GitHub REST (user's token, ETag cache)
                                           │   └──> Claude (briefings, one function)
                                           └──> repositories ──> Postgres (cache, users, saved issues)
Vercel Cron ──> /api/cron/refresh-stats, /api/cron/digest (app token)
```

- `src/domain`: pure rules (score, difficulty, claims, repo rules, anti-swarm, briefing validation).
- `src/services`: use cases with injected GitHub client, repositories, clock and LLM.
- `src/repositories`: SQL over a two-method `Db` interface (node-postgres in production, PGlite in tests and the MCP server).
- `src/app/api`: thin route handlers. Errors map centrally to `{ error: { code, message } }`.
- `src/container.ts`: composition root; tests swap it with `setContainer`.

### Key trade-offs

- **24 h repo-stats cache, live issue re-check.** Repo behaviour changes slowly; issue availability
  changes by the hour, so assignee and linked PRs are re-fetched whenever a card is opened, saved or briefed.
- **User tokens.** Each user's requests use their own token, so GitHub's 5,000 requests/hour scales with
  users. Tokens are AES-256-GCM encrypted and never reach the browser.
- **No code generation.** Maintainers are flooded with low-effort AI PRs. FirstPR explains and points
  to files and real merged PRs; the user writes the code.
- **Validated AI output.** Every suggested path is checked against the repo tree. If none survive, the
  briefing says so instead of guessing.

More decisions: `docs/DECISIONS.md`. Spec: `SPEC.md`. Proof plan: `PROOF_PLAN.md`.
