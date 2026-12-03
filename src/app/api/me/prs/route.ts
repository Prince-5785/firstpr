import { json, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** The user's PRs grouped by status, plus saved issues with auto-detected PR state (SPEC F6). */
export const GET = route(async (_req, { c }) => {
  const { user, gh } = await requireUser(c);
  return json(await c.services.tracker.dashboard(user, gh));
});
