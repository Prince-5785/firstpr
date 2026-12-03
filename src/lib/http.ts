import { ZodError, type z } from "zod";
import { getContainer, type Container } from "../container";
import { adminGithubIds } from "./config";
import { AppError, badRequest, forbidden, unauthorized } from "./errors";
import type { User } from "../repositories/users";
import type { GitHubClient } from "./github/client";

export function json(data: unknown, init?: ResponseInit): Response {
  return Response.json(data, init);
}

interface ApiErrorBody {
  code: string;
  message: string;
  [detail: string]: unknown;
}

/** Maps a thrown error to the status and `{ error }` body the client gets; unknown errors are logged here. */
function toApiError(err: unknown, c?: Container): { status: number; error: ApiErrorBody } {
  if (err instanceof AppError) {
    return { status: err.status, error: { code: err.code, message: err.message, ...err.details } };
  }
  if (err instanceof ZodError) {
    const issues = err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    return { status: 400, error: { code: "bad_request", message: "Invalid input", issues } };
  }
  c?.logger.error("unhandled error", { err });
  if (!c) console.error(err);
  return { status: 500, error: { code: "internal", message: "Something went wrong" } };
}

type Handler<P> = (req: Request, ctx: { c: Container; params: P }) => Promise<Response>;

/** Wraps a route handler: container injection, centralized error mapping, request logging. */
export function route<P = Record<string, never>>(handler: Handler<P>) {
  return async (req: Request, ctx?: { params?: Promise<P> }): Promise<Response> => {
    const started = performance.now();
    let c: Container | undefined;
    let res: Response;
    let error: ApiErrorBody | undefined;
    try {
      c = await getContainer();
      const params = (await ctx?.params) ?? ({} as P);
      res = await handler(req, { c, params });
    } catch (err) {
      const mapped = toApiError(err, c);
      error = mapped.error;
      res = json({ error }, { status: mapped.status });
    }
    // One line per request: p95 per route comes from the log platform (e.g. Vercel log drains). Failed
    // requests carry the error the client saw, so a 429 says whether GitHub or the AI was busy.
    c?.logger.info("request", {
      method: req.method,
      path: new URL(req.url).pathname,
      status: res.status,
      durationMs: Math.round(performance.now() - started),
      error,
    });
    return res;
  };
}

export async function requireUser(c: Container): Promise<{ user: User; gh: GitHubClient }> {
  const id = await c.sessionUserId();
  if (!id) throw unauthorized();
  const user = await c.repos.users.getById(id);
  if (!user) throw unauthorized();
  return { user, gh: c.githubFor(user) };
}

export async function requireAdmin(c: Container): Promise<User> {
  const id = await c.sessionUserId();
  if (!id) throw unauthorized();
  const user = await c.repos.users.getById(id);
  if (!user) throw unauthorized();
  if (!adminGithubIds(c.config).has(user.githubId)) throw forbidden();
  return user;
}

/** Cron routes: Vercel sends `Authorization: Bearer $CRON_SECRET`. */
export function requireCron(req: Request, c: Container): void {
  const secret = c.config.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) throw unauthorized();
}

/**
 * Parses a JSON body against a schema. Requiring `application/json` also blocks cross-site form
 * posts (they can't set this content type without a CORS preflight), which is our CSRF guard.
 */
export async function readJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new AppError("bad_request", "Content-Type must be application/json");
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw badRequest("Body is not valid JSON");
  }
  return schema.parse(body);
}

export function searchParams(req: Request): Record<string, string> {
  return Object.fromEntries(new URL(req.url).searchParams.entries());
}
