import { z } from "zod";
import { json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

const body = z.object({ repo: z.string().min(3).max(140) });

export const GET = route(async (_req, { c }) => {
  const { user } = await requireUser(c);
  return json({ repos: await c.services.watchlist.list(user) });
});

export const POST = route(async (req, { c }) => {
  const { user, gh } = await requireUser(c);
  const { repo } = await readJson(req, body);
  return json({ repos: await c.services.watchlist.add(user, gh, repo) }, { status: 201 });
});

export const DELETE = route(async (req, { c }) => {
  const { user } = await requireUser(c);
  const { repo } = await readJson(req, body);
  return json({ repos: await c.services.watchlist.remove(user, repo) });
});
