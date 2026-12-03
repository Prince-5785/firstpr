import { Watchlist } from "@/components/Watchlist";
import { requirePageUser } from "../session";

export default async function WatchlistPage() {
  const user = await requirePageUser();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">Watchlist</h1>
      <Watchlist email={user.email} digestOptIn={user.digestOptIn} />
    </div>
  );
}
