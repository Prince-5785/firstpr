import { BriefView } from "@/components/BriefView";
import { requirePageUser } from "../session";

export default async function BriefPage({ searchParams }: { searchParams: Promise<{ url?: string }> }) {
  await requirePageUser();
  const { url } = await searchParams;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold">Issue briefing</h1>
      <BriefView initialUrl={typeof url === "string" ? url : ""} />
    </div>
  );
}
