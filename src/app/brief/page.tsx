import { BriefView } from "@/components/BriefView";
import { requirePageUser } from "../session";

export default async function BriefPage({ searchParams }: { searchParams: Promise<{ url?: string }> }) {
  await requirePageUser();
  const { url } = await searchParams;
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-3">
        <p className="kicker kicker-dot">Briefing</p>
        <h1 className="text-3xl font-bold tracking-tight text-balance text-ink sm:text-4xl">
          Issue briefing
        </h1>
        <p className="text-muted">Paste an issue URL to get the files, setup and plan before you start.</p>
      </header>
      <BriefView initialUrl={typeof url === "string" ? url : ""} />
    </div>
  );
}
