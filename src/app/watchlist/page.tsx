import { Watchlist } from "@/components/Watchlist";
import { requirePageUser } from "../session";

const NOTICES = {
  confirmed: { ok: true, text: "Your email is confirmed. The weekly digest starts on its next run." },
  invalid: {
    ok: false,
    text: "That confirmation link is invalid or has expired. Use “Resend link” below to get a new one.",
  },
} as const;

export default async function WatchlistPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const user = await requirePageUser();
  const { email: result } = await searchParams;
  const notice = result === "confirmed" || result === "invalid" ? NOTICES[result] : null;
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header>
        <p className="kicker kicker-dot">Watchlist</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-balance text-ink">Repos you follow</h1>
        <p className="mt-2 text-muted">Follow up to 10 repos and get new beginner issues by email.</p>
      </header>
      {notice && (
        <p
          role="status"
          className={`card text-sm ${notice.ok ? "text-emerald-800 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300"}`}
        >
          {notice.text}
        </p>
      )}
      <Watchlist
        email={user.email}
        emailVerified={user.emailVerifiedAt !== null}
        digestOptIn={user.digestOptIn}
      />
    </div>
  );
}
