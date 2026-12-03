import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getContainer } from "@/container";
import { AppError } from "@/lib/errors";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ login: string }>;
}): Promise<Metadata> {
  return { title: `@${(await params).login} on FirstPR` };
}

/** Opt-in public profile: merged PR count, repos contributed to, list of merged PRs (SPEC F6). */
export default async function PublicProfilePage({ params }: { params: Promise<{ login: string }> }) {
  const { login } = await params;
  if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) notFound();
  const c = await getContainer();
  const profile = await c.services.profile
    .publicProfile(c.github(c.config.GITHUB_APP_TOKEN), login)
    .catch((e) => {
      if (e instanceof AppError && e.status === 404) return null;
      throw e;
    });
  if (!profile) notFound();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="flex items-center gap-4">
        {profile.avatarUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.avatarUrl} alt="" width={64} height={64} className="rounded-full" />
        )}
        <div>
          <h1 className="text-2xl font-bold">@{profile.login}</h1>
          <p className="text-zinc-600 dark:text-zinc-400">
            {profile.mergedCount} merged pull requests in {profile.repos.length} repositories
          </p>
        </div>
      </header>
      <ul className="space-y-2">
        {profile.prs.map((p) => (
          <li key={p.url} className="card">
            <a href={p.url} className="font-medium hover:underline" target="_blank" rel="noreferrer">
              {p.title}
            </a>
            <p className="text-xs text-zinc-500">
              {p.repo}
              {p.mergedAt ? ` · merged ${p.mergedAt.slice(0, 10)}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
