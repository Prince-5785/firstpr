import { json, requireCron, route } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Every 6 h: recompute stats for the 500 most-viewed repos with the app token (SPEC §6). */
export const GET = route(async (req, { c }) => {
  requireCron(req, c);
  const result = await c.services.statsRefresh.run();
  c.logger.info("cron refresh-stats", result);
  return json(result);
});
