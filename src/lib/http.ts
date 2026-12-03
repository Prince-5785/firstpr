import { ZodError, type z } from "zod";
import { getContainer, type Container } from "../container";
import { adminLogins } from "./config";
import { AppError, badRequest, forbidden, unauthorized } from "./errors";
import type { User } from "../repositories/users";
import type { GitHubClient } from "./github/client";

export function json(data: unknown, init?: ResponseInit): Response {
  return Response.json(data, init);
}

export function errorResponse(err: unknown, c?: Container): Response {
  if (err instanceof AppError) {
    return json({ error: { code: err.code, message: err.message, ...err.details } }, { status: err.status });
  }
  if (err instanceof ZodError) {
    return json(
      {
        error: {
          code: "bad_request",
          message: "Invalid input",
          issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 400 },
    );
  }
  c?.logger.error("unhandled error", { err });
  if (!c) console.error(err);
  return json({ error: { code: "internal", message: "Something went wrong" } }, { status: 500 });
}

type Handler<P> = (req: Request, ctx: { c: Container; params: P }) => Promise<Response>;

/** Wraps a route handler: container injection, centralized error mapping, request logging. */
export function route<P = Record<string, never>>(handler: Handler<P>) {
  return async (req: Request, ctx?: { params?: Promise<P> }): Promise<Response> => {
    const started = performance.now();
    let c: Container | undefined;
    let res: Response;
    try {
      c = await getContainer();
      const params = (await ctx?.params) ?? ({} as P);
      res = await handler(req, { c, params });
    } catch (err) {
      res = errorResponse(err, c);
    }
    // One line per request: p95 per route comes from the log platform (e.g. Vercel log drains).
    c?.logger.info("request", {
      method: req.method,
      path: new URL(req.url).pathname,
      status: res.status,
      durationMs: Math.round(performance.now() - started),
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
  if (!adminLogins(c.config).has(user.login.toLowerCase())) throw forbidden();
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
