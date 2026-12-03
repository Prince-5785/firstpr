import { json, requireCron, route } from "@/lib/http";
import { WARM_LANGUAGES } from "@/services/finder";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Daily (Vercel Hobby allows one run a day), with the app token: re-run the default issue search for the most common languages (so the
 * Finder's first response skips GitHub search), then recompute stats for the 500 most-viewed repos (SPEC §6).
 */
export const GET = route(async (req, { c }) => {
  requireCron(req, c);
  const search = await c.services.finder.warm(
    c.github(c.config.GITHUB_APP_TOKEN),
    await c.repos.users.topLanguages(WARM_LANGUAGES),
  );
  const result = { ...(await c.services.statsRefresh.run()), search };
  c.logger.info("cron refresh-stats", result);
  return json(result);
});
