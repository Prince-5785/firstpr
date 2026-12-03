import { json, requireAdmin, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Funnel for the owner only (PROOF_PLAN §3). */
export const GET = route(async (_req, { c }) => {
  await requireAdmin(c);
  return json(await c.services.admin.funnel());
});
