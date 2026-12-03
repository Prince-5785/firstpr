import { Finder } from "@/components/Finder";
import { requirePageUser } from "../session";

export default async function IssuesPage() {
  const user = await requirePageUser();
  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <p className="kicker kicker-dot">Issue finder</p>
        <h1 className="text-3xl font-bold tracking-tight text-balance text-ink sm:text-4xl">
          Issues for you
        </h1>
        <p className="text-muted">Beginner-friendly issues, ranked by how likely a PR is to be merged.</p>
      </header>
      <Finder languages={user.languages} topics={user.topics} />
    </div>
  );
}
