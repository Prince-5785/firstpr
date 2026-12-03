import Link from "next/link";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { pageUser } from "./session";

export default async function Home() {
  const user = await pageUser().catch(() => null);
  if (user) redirect(user.onboarded ? "/issues" : "/onboarding");
  return (
    <div className="mx-auto max-w-3xl space-y-10 py-10">
      <section className="space-y-4">
        <h1 className="text-4xl font-bold tracking-tight">Find an issue that will actually get merged.</h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          FirstPR predicts whether your first open-source PR will get merged, and shows you where to start.
          Every issue is checked live, scored from real maintainer behaviour, and explained file by file.
        </p>
        <form
          action={async () => {
            "use server";
            await signIn("github", { redirectTo: "/onboarding" });
          }}
        >
          <button className="btn-primary px-5 py-2.5 text-base" type="submit">
            Sign in with GitHub
          </button>
        </form>
        <p className="text-xs text-zinc-500">
          Read-only access to your public profile. FirstPR never writes to GitHub.
        </p>
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        {[
          [
            "Merge Likelihood score",
            "How often newcomers get merged, how fast maintainers reply, how alive the repo is. Every number has a breakdown.",
          ],
          [
            "No stale listings",
            "Assigned issues, issues with an open PR, dead repos and repos that close outside PRs are hidden. Cards are re-checked when you open them.",
          ],
          [
            "Issue briefings",
            "A plain-English summary, the files to read, setup steps and questions for the maintainer. It never writes the fix.",
          ],
        ].map(([title, body]) => (
          <div key={title} className="card">
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{body}</p>
          </div>
        ))}
      </section>
      <p className="text-sm">
        Curious how the score is built and whether it works?{" "}
        <Link href="/how-it-works" className="text-emerald-700 underline">
          See the backtest
        </Link>
        .
      </p>
    </div>
  );
}
