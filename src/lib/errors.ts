export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "upstream_error"
  | "internal";

const statusByCode: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  upstream_error: 502,
  internal: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
    this.status = statusByCode[code];
  }
}

export const badRequest = (msg: string, details?: Record<string, unknown>) =>
  new AppError("bad_request", msg, details);
export const unauthorized = () => new AppError("unauthorized", "Sign in required");
export const forbidden = (msg = "Not allowed") => new AppError("forbidden", msg);
export const notFound = (msg = "Not found") => new AppError("not_found", msg);
