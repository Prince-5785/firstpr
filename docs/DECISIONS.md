# Architecture decisions

Decisions the spec left open, and why.

1. **Newcomer = not OWNER/MEMBER/COLLABORATOR.** The spec defines the newcomer merge rate with
   `FIRST_TIME_CONTRIBUTOR`/`FIRST_TIMER`. GitHub reports `author_association` as of *today*, so a
   first-timer whose PR was merged shows as `CONTRIBUTOR` afterwards and the strict definition would
   count almost every merge as a non-newcomer. We use the PROOF_PLAN's outcome definition instead.
   Bots are excluded.
2. **Response time when nobody commented.** If a newcomer PR was closed by a maintainer without any
   comment or review, the close counts as the first response.
3. **Linked PRs.** Search uses `-linked:pr` (closing-keyword links), and the finder also reads each
   candidate's timeline for `cross-referenced` events from open PRs in the same repo. Timelines are
   cached for 30 minutes and only fetched for the top 40 candidates by repo-level score.
4. **"No commit in 90 days"** uses the repo's `pushed_at`, as in the spec's signal table.
5. **Very large repo (> 5k files)** is approximated by repo size > 200 MB, because a full tree fetch
   per issue is too expensive. The briefing path knows the exact file count.
6. **For You tab** keeps repos with at least one of the user's starred topics; if none match, it shows
   all issues and says so.
7. **Anti-swarm mixing.** Issues saved by 3+ users in 7 days lose 25 points of rank (not of displayed
   score); crowded issues lose 10. A per-user hash adds up to 8 points of jitter, so users with the same
   stack get different top 10s while clearly better issues still win.
8. **Label set.** Default labels: good first issue, beginner, easy, first-timers-only. "help wanted"
   is behind a filter (spec open question, default off).
9. **Shared caches in Postgres** (`search_cache` 10 min, `issue_signals` 30 min, `repo_stats` 24 h,
   `briefings` by `(issue_url, updated_at)`), because serverless instances don't share memory. ETags are
   cached in-process; a 304 costs no rate limit.
10. **Auth.js JWT sessions** carry only the user id. The GitHub token is AES-256-GCM encrypted in
    `users.access_token_enc` at sign-in.
11. **CSRF.** Mutating JSON routes require `Content-Type: application/json`; browsers can't send that
    cross-site without a CORS preflight, which the app never grants. Auth.js protects its own routes.
12. **LLM.** Claude (`claude-opus-5-5` by default, `LLM_MODEL` to change) behind the single
    `BriefingLlm.generate` function, with structured output validated by zod, server-side refusal
    fallbacks enabled, and medium effort. Repo content is wrapped in tags and declared untrusted.
13. **Email.** The OAuth scope is `read:user`, which doesn't expose private emails, so the digest uses the
    public profile email or one the user types on `/watchlist`. Resend is called over HTTP. Unsubscribe
    links are HMAC-signed and support RFC 8058 one-click POST.
14. **Events.** `events` records sign-up, saved, claimed, PR opened, merged, briefed (PROOF_PLAN §3);
    "issue shown" lives in `issue_impressions`.
15. **MCP server** runs locally on PGlite (`~/.firstpr/db`), so users need only a GitHub token.
16. **Backtest sampling.** Issues are sampled per language and per creation month. Sorting a whole window
    by newest picks issues created at its end, which by construction closed within days. Repo signals are
    computed once per repo at the earliest cut-off among its sampled issues.
17. **Score weights and bands after the backtest (re-run on 1,000 issues, 2026-12-02).** First run (449
    issues, 138 held out): tuned weights reached AUC 0.764 vs 0.731 for the spec weights, but put 135 of 138
    test issues in the top band. That looked like overfitting, so the app kept the spec weights. The re-run
    used 1,000 issues from 930 repos (at most 3 per repo); 293 issues from 269 repos are held out. Results:
    - **Weights:** tuned on the 70% and rounded, they reach test AUC 0.770, against 0.727 for the spec
      weights and 0.709 for stars alone. The gain held up on more data, so the app now uses
      `DEFAULT_WEIGHTS` = 24 / 25 / 6 / 35 / 10 / 0. `SPEC_WEIGHTS` remains the backtest baseline.
    - **Caveat:** issue freshness gets 35 points while scoring AUC 0.50 alone. Re-tuning with a different
      claim signal moved those points to merge rate and repo activity at about the same AUC (0.765). The
      split between those signals is not well pinned down; the total ranking is.
    - **Claim signal:** weight 0. "Any recent claim" ranks issues worse than chance (AUC 0.426). Counting
      only claimers with no earlier PR in the repo raises that to 0.466 but leaves the score AUC at 0.772.
      Not kept: it would cost a search call per claimed issue for no gain. Claims still show on the card.
    - **log10(stars):** +0.003 AUC (0.772 → 0.775), below the 0.005 bar. Not kept.
    - **Bands:** with 40/70 edges, the 0–40 band was empty, because hard filters remove the worst repos
      before scoring. `BAND_CUTS` are now 80/92, the training split's score tertiles. Test merge rates by
      band with the app weights: 16% / 44% / 69% (101 / 84 / 108 issues).
    - Re-run `npm run backtest` and revisit these numbers when the data window moves.
18. **Free LLM option: Gemini.** Briefings can run on Google Gemini's free tier (`GEMINI_API_KEY`,
    default `gemini-3.5-flash-lite`) as well as Claude. Groq and GitHub Models were rejected because their free
    tiers cap tokens per minute or per request below one briefing prompt (15k–40k tokens); a local model was
    rejected because the dev machine has 8 GB RAM. Both providers get the same prompt and JSON schema, and the
    same validation removes invented paths. Gemini is called over REST with the key in a header, not the URL.
    Free-tier content may be used by Google; FirstPR only sends public repo data.
19. **Retrieval changes were kept only when the eval improved.** Measured one at a time on the 50 eval
    cases (docs/EVAL.md): keyword clean-up (+1 case), 20 keywords for name matching instead of 8 (+5),
    files named in the issue first (recall +1 pt), files changed in the same past commits as the top file
    (+1). Folder-name matching lowered recall and was reverted. Test-to-source mapping changed nothing on
    this set and is kept because it is cheap and covers a common issue shape.
20. **Finder computes 6 repos before the first response, not 20.** Measured cold: 20 repos took ~25 s
    before anything showed, mostly PR comments and reviews used for response time. Now the first response
    computes 6 and the browser fills the rest 4 at a time, then reloads. The daily cron already keeps the
    most-viewed repos warm. Every API request logs `durationMs`, so p95 per route comes from the logs.
    Measured with `scripts/measure-finder.ts TypeScript`: cold search 25.4 s → 14.6 s to first results.
    Warm search: 6.9 s. What's left: one GitHub issue search (7.1 s on this run) and 40 issue-timeline fetches
    for claim checks. Lighthouse has not been run yet.
21. **Gemini key rotation and exponential backoff.** `GEMINI_API_KEY` may hold several comma-separated keys.
    Requests take turns across them. A 429 moves on to the next key at once; a rejected key (401, 403, or
    400 `API_KEY_INVALID`) is skipped for the rest of that request. When every key is busy, Gemini is
    overloaded (503) or the network drops, the call waits with full-jitter exponential backoff (random up to
    1 s, then 2 s, capped at 8 s), never less than Gemini's own `retryDelay`. If Gemini asks for longer than
    8 s, the app gives up and says "AI is busy" rather than leave a user waiting. The eval script wraps the
    LLM with longer waits (15 s, 30 s, … 4 min). Caveat: Google applies free-tier limits per project, so extra
    keys from the same project add no capacity. They help as failover, or across projects within Google's
    terms. Claude needs no change: its SDK already retries with backoff.
22. **Confirmed digest addresses; admins by GitHub id.** The digest goes only to an address the user has
    confirmed. The email GitHub returns at sign-in is already verified by GitHub, so it counts as confirmed.
    An address typed into /watchlist gets a signed link (HMAC with `AUTH_SECRET`, valid 3 days, bound to the
    user id and that exact address); changing the address clears the confirmation. Before this, anyone could
    sign up a stranger's address for weekly mail. Admin access used GitHub logins, which can be renamed and
    then re-registered by someone else; it now uses the numeric id (`ADMIN_GITHUB_IDS`), which never changes.
23. **Finder answers twice: fast, then full.** The browser first asks `/api/issues?phase=fast`: searches up to
    26 h old, cached repo stats and cached claim checks only, so no GitHub calls when the cache is warm. Cards
    that are not checked yet say "checking for claims…" and may include an issue that the full answer hides
    (linked PR, dead repo). The browser fills missing repo stats, then asks `phase=full`, which is the old
    complete answer; API clients that send no phase get that one. The daily cron (Hobby's limit) re-runs the default
    search for the 10 languages users pick most, with the app token, so the fast answer rarely waits for
    GitHub search. Measured with `scripts/measure-finder.ts TypeScript`: first cards in 6.5 s with an empty
    cache (6.2 s of it the GitHub search), so about 0.3 s once the cron has run; 10 ms on a repeat visit.
    The full answer still takes about 6–7 s cold; it now replaces cards the user can already read.
24. **Production on Vercel Hobby in Seoul.** Functions run in `icn1`, the same region as the Supabase
    database, so each query is a local round trip. Hobby allows crons at most once a day and silently drops
    deploys that ask for more, so the stats refresh is daily and the fast finder accepts searches up to 26 h
    old (24 h plus Hobby's up-to-an-hour jitter, plus margin). The database connection verifies the server
    with `DATABASE_CA_CERT` when it is set; without it TLS stays on but unverified, which the code marks as a
    shortcut. The deploy steps and gotchas are in the README.
25. **Audit fixes (2026-12-04).** A whole-repo audit found 13 problems; each fix took the option with the
    least new code:
    - **Stale finder answers.** Changing filters quickly could let an older, slower answer overwrite the
      newer one. Each run now aborts the previous one with an `AbortController` and ignores late results.
    - **Renamed GitHub logins.** When a user renames and someone else takes the old login, the unique login
      column blocked the new user's sign-in. Sign-in now frees a login held by a different GitHub id
      (`login#id`) before the upsert; the id stays the real key.
    - **Impressions counted twice.** The fast and full answers both recorded "shown". The fast answer now
      records only when it is already complete (no pending repos, fresh searches, every card checked).
    - **One failed timeline read failed the whole list.** Each read now fails alone: the card stays
      "checking for claims…" and a warning is logged. A concurrency cap of 8 was tried and dropped: it made
      the cold full answer 9.2 s instead of 6.5 s, and callers pass at most 40 issues, well under GitHub's
      100 concurrent requests.
    - **Same score, three copies.** The finder, tracker and repo-stats route built score inputs separately;
      they now share `scoreFromStats`.
    - **Repeated work.** The briefing passes the issue it already fetched to the live re-check (one request
      less), finds CONTRIBUTING in the tree it already has instead of guessing paths, and fetches DeepWiki
      in parallel with the other repo stats.
    - **Failed startup cached forever.** The container is a shared promise that is cleared when building
      fails, so concurrent requests build it once and the next request retries after a failure.
    - **Browser errors.** `api()` no longer crashes on a non-JSON error page (Vercel's 504 timeout page) and
      shows "Request failed (504)". The watchlist clears old messages and shows every action's error.
    - **Logs without the reason.** The request log line now includes `{ code, message }` for failed
      requests, so a 429 or 500 in Vercel's logs says why.
26. **Finder timings after the audit** (`scripts/measure-finder.ts TypeScript`, 2026-12-04): repeat visit
    about 12 ms; cold fast answer about 5 s, almost all of it the GitHub search; cold full answer 6.1–6.5 s.
27. **Open items.** `GITHUB_APP_TOKEN` should belong to a separate bot account, because GitHub's limits are
    per account and the cron otherwise competes with the owner's own browsing. The digest needs a verified
    Resend domain before it can mail anyone but the Resend account owner. Some `/api/brief` 429s were seen
    in production before the error was logged; the new log line will show whether they come from GitHub,
    Gemini or the daily briefing limit.
