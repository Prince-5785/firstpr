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
    <div className="mx-auto max-w-2xl space-y-8">
      <header>
        <p className="kicker kicker-dot">Public profile</p>
        <div className="mt-3 flex items-center gap-4">
          {profile.avatarUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.avatarUrl}
              alt=""
              width={64}
              height={64}
              className="rounded-full border border-line"
            />
          )}
          <h1 className="min-w-0 text-3xl font-bold tracking-tight text-balance break-words text-ink">
            @{profile.login}
          </h1>
        </div>
        <p className="sr-only">
          {profile.mergedCount} merged pull requests in {profile.repos.length} repositories
        </p>
      </header>
      <dl className="grid grid-cols-2 gap-3" aria-hidden>
        <div className="card">
          <dt className="kicker">Merged PRs</dt>
          <dd className="mt-2 text-3xl font-bold text-ink tabular-nums">{profile.mergedCount}</dd>
        </div>
        <div className="card">
          <dt className="kicker">Repositories</dt>
          <dd className="mt-2 text-3xl font-bold text-ink tabular-nums">{profile.repos.length}</dd>
        </div>
      </dl>
      <ul className="space-y-3">
        {profile.prs.map((p) => (
          <li key={p.url} className="card card-hover">
            <a
              href={p.url}
              className="link-quiet font-medium wrap-anywhere [word-break:break-word]"
              target="_blank"
              rel="noreferrer"
            >
              {p.title}
            </a>
            <p className="mt-1 font-mono text-xs text-muted tabular-nums">
              {p.repo}
              {p.mergedAt ? ` · merged ${p.mergedAt.slice(0, 10)}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
