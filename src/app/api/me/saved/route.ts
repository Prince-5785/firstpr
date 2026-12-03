import { z } from "zod";
import { json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

const urlBody = z.object({ issueUrl: z.string().max(300) });

export const GET = route(async (_req, { c }) => {
  const { user } = await requireUser(c);
  return json({ saved: await c.repos.saved.list(user.id) });
});

/** Bookmark. Re-checks the issue live first; a taken issue is not saved. */
export const POST = route(async (req, { c }) => {
  const { user, gh } = await requireUser(c);
  const { issueUrl } = await readJson(req, urlBody);
  const result = await c.services.tracker.save(user, gh, issueUrl);
  return json(result, { status: result.saved ? 201 : 409 });
});

export const PATCH = route(async (req, { c }) => {
  const { user } = await requireUser(c);
  const body = await readJson(req, urlBody.extend({ status: z.enum(["saved", "claimed", "archived"]) }));
  return json({ saved: await c.services.tracker.setStatus(user, body.issueUrl, body.status) });
});

export const DELETE = route(async (req, { c }) => {
  const { user } = await requireUser(c);
  const { issueUrl } = await readJson(req, urlBody);
  await c.services.tracker.remove(user, issueUrl);
  return new Response(null, { status: 204 });
});
