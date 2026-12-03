import { issueUrl } from "@/domain/urls";
import { badRequest, notFound } from "@/lib/errors";
import { json, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Live re-check: assignee, state, linked PRs, with the user's token (SPEC F2). */
export const GET = route<{ owner: string; repo: string; n: string }>(async (_req, { c, params }) => {
  const { gh } = await requireUser(c);
  if (!/^[1-9]\d{0,9}$/.test(params.n)) throw badRequest("Invalid issue number");
  const status = await c.services.signals.check(
    gh,
    issueUrl(`${params.owner}/${params.repo}`, Number(params.n)),
  );
  if (!status) throw notFound("Issue not found");
  return json(status);
});
