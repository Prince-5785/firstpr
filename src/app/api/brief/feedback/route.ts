import { z } from "zod";
import { parseIssueUrl } from "@/domain/urls";
import { badRequest } from "@/lib/errors";
import { json, readJson, requireUser, route } from "@/lib/http";

/** "Were these the right files? 👍/👎" (PROOF_PLAN §2). */
export const POST = route(async (req, { c }) => {
  const { user } = await requireUser(c);
  const body = await readJson(req, z.object({ issueUrl: z.string().max(300), helpful: z.boolean() }));
  const ref = parseIssueUrl(body.issueUrl);
  if (!ref) throw badRequest("Invalid issue URL");
  await c.repos.feedback.put(user.id, ref.url, body.helpful, c.clock.now());
  return json({ ok: true });
});
