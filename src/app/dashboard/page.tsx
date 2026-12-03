import { Dashboard } from "@/components/Dashboard";
import { requirePageUser } from "../session";

export default async function DashboardPage() {
  const user = await requirePageUser();
  return (
    <div className="space-y-8">
      <header>
        <p className="kicker kicker-dot">Dashboard</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-balance text-ink">Your contributions</h1>
        <p className="mt-2 text-muted">Saved issues and pull requests, in one place.</p>
      </header>
      <Dashboard publicProfile={user.publicProfile} login={user.login} />
    </div>
  );
}
