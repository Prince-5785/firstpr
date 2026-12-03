import { Dashboard } from "@/components/Dashboard";
import { requirePageUser } from "../session";

export default async function DashboardPage() {
  const user = await requirePageUser();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Your contributions</h1>
      <Dashboard publicProfile={user.publicProfile} login={user.login} />
    </div>
  );
}
