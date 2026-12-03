import { z } from "zod";
import { json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/brief { url } → generated or cached briefing (SPEC F5). */
export const POST = route(async (req, { c }) => {
  const { user, gh } = await requireUser(c);
  const { url } = await readJson(req, z.object({ url: z.string().max(300) }));
  return json(await c.services.briefing.brief(user, gh, url));
});
