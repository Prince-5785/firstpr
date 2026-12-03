import { AppError } from "./errors";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

export interface Mailer {
  send(msg: EmailMessage): Promise<void>;
}

/** Resend HTTP API (no SDK needed for one POST). */
export function createResendMailer(apiKey: string, from: string, fetchImpl: typeof fetch = fetch): Mailer {
  return {
    async send(msg) {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [msg.to],
          subject: msg.subject,
          html: msg.html,
          text: msg.text,
          headers: msg.headers,
        }),
      });
      if (!res.ok) throw new AppError("upstream_error", `Email provider returned ${res.status}`);
    },
  };
}

export const disabledMailer: Mailer = {
  async send() {
    throw new AppError("upstream_error", "Email is not configured (RESEND_API_KEY)");
  },
};
