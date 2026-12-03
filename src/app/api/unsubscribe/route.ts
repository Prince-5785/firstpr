import { route } from "@/lib/http";
import { verifyUnsubscribe } from "@/services/watchlist";

export const dynamic = "force-dynamic";

async function unsubscribe(
  req: Request,
  c: Parameters<Parameters<typeof route>[0]>[1]["c"],
): Promise<Response> {
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("u"));
  const token = url.searchParams.get("t") ?? "";
  const secret = c.config.AUTH_SECRET ?? c.config.CRON_SECRET ?? "";
  if (!Number.isInteger(id) || id <= 0 || !secret || !verifyUnsubscribe(id, token, secret)) {
    return new Response("Invalid unsubscribe link.", {
      status: 400,
      headers: { "content-type": "text/plain" },
    });
  }
  await c.repos.users.unsubscribe(id);
  return new Response("You are unsubscribed from the FirstPR weekly digest.", {
    headers: { "content-type": "text/plain" },
  });
}

/** One-click unsubscribe: GET from the email link, POST from mail clients (RFC 8058). */
export const GET = route(async (req, { c }) => unsubscribe(req, c));
export const POST = route(async (req, { c }) => unsubscribe(req, c));
