import { z } from "zod";
import { json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** The link in the confirmation email. Lands on /watchlist with the result; the target is fixed. */
export const GET = route(async (req, { c }) => {
  const q = new URL(req.url).searchParams;
  const id = Number(q.get("u"));
  const ok =
    Number.isInteger(id) &&
    id > 0 &&
    (await c.services.profile.confirmEmail(id, q.get("e") ?? "", Number(q.get("x")), q.get("t") ?? ""));
  return Response.redirect(
    new URL(`/watchlist?email=${ok ? "confirmed" : "invalid"}`, c.config.APP_URL),
    303,
  );
});

/** "Resend the link" for the signed-in user's current, unconfirmed address. */
export const POST = route(async (req, { c }) => {
  const { user } = await requireUser(c);
  await readJson(req, z.object({}).strict());
  await c.services.profile.sendConfirmation(user);
  return json({ sent: true });
});
