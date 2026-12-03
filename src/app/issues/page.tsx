import { Finder } from "@/components/Finder";
import { requirePageUser } from "../session";

export default async function IssuesPage() {
  const user = await requirePageUser();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Issues for you</h1>
      <Finder languages={user.languages} topics={user.topics} />
    </div>
  );
}
