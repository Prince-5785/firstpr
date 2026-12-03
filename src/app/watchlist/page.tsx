import { Watchlist } from "@/components/Watchlist";
import { requirePageUser } from "../session";

export default async function WatchlistPage() {
  const user = await requirePageUser();
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header>
        <p className="kicker kicker-dot">Watchlist</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-balance text-ink">Repos you follow</h1>
        <p className="mt-2 text-muted">Follow up to 10 repos and get new beginner issues by email.</p>
      </header>
      <Watchlist email={user.email} digestOptIn={user.digestOptIn} />
    </div>
  );
}
