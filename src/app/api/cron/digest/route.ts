import { json, requireCron, route } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Weekly watchlist digest (SPEC F7). */
export const GET = route(async (req, { c }) => {
  requireCron(req, c);
  const result = await c.services.digest.run();
  c.logger.info("cron digest", result);
  return json(result);
});
