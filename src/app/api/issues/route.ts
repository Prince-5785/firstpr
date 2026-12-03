import { json, requireUser, route, searchParams } from "@/lib/http";
import { finderQuerySchema } from "@/services/finder";

export const dynamic = "force-dynamic";

/** GET /api/issues?tab=&lang=&topic=&difficulty=&minScore=&minStars=&maxStars=&labels=&hideCrowded= */
export const GET = route(async (req, { c }) => {
  const { user, gh } = await requireUser(c);
  const query = finderQuerySchema.parse(searchParams(req));
  return json(await c.services.finder.find(user, gh, query));
});
