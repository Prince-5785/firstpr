import type { Metadata } from "next";

export const metadata: Metadata = { title: "First PR guide · FirstPR" };

const toc = [
  ["workflow", "Fork → branch → commit → PR"],
  ["claim", "Claim an issue politely"],
  ["description", "Write the PR description"],
  ["review", "Respond to review comments"],
  ["silence", "If nobody replies in 2 weeks"],
  ["ai", "Using AI responsibly"],
];

/** Static guide (SPEC F9). The briefing and tracker link to its sections. */
export default function GuidePage() {
  return (
    <article className="prose-sm mx-auto max-w-3xl">
      <p className="kicker kicker-dot">Guide</p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-balance text-ink">
        Your first pull request
      </h1>
      <p className="mt-2 text-muted">
        Everyone was new once. Maintainers are glad to get careful, small contributions. This guide covers the
        mechanics and the etiquette.
      </p>
      <nav aria-label="Sections" className="card mt-6">
        <p className="kicker mb-2">In this guide</p>
        <ol className="list-decimal pl-5">
          {toc.map(([id, label]) => (
            <li key={id}>
              <a href={`#${id}`}>{label}</a>
            </li>
          ))}
        </ol>
      </nav>

      <h2 id="workflow" className="scroll-mt-20 text-balance text-ink">
        1. Fork → branch → commit → PR
      </h2>
      <p>Fork the repository on GitHub (the Fork button), then:</p>
      <pre>{`git clone https://github.com/YOUR-NAME/REPO.git
cd REPO
git remote add upstream https://github.com/OWNER/REPO.git
git checkout -b fix-issue-123
# make your change, then run the project's tests
git add -A
git commit -m "Fix date format in footer (#123)"
git push -u origin fix-issue-123`}</pre>
      <p>
        Open the link git prints, or go to your fork on GitHub and press{" "}
        <strong>Compare &amp; pull request</strong>. Before you push again later, update your branch:
      </p>
      <pre>{`git fetch upstream
git rebase upstream/main
git push --force-with-lease`}</pre>
      <p>
        Follow the commit format in CONTRIBUTING (some projects use Conventional Commits or need{" "}
        <code>git commit -s</code>).
      </p>

      <h2 id="claim" className="scroll-mt-20 text-balance text-ink">
        2. Claim an issue politely
      </h2>
      <ul className="list-disc pl-5">
        <li>
          Read CONTRIBUTING.md first. Many projects want you to be{" "}
          <strong>assigned before opening a PR</strong>.
        </li>
        <li>
          Comment with a real question that shows you read the issue, for example which approach they prefer.
          &ldquo;Can I work on this?&rdquo; alone is easy to ignore.
        </li>
        <li>
          <strong>Wait to be assigned</strong> if the project asks for it. Opening a PR on an issue someone
          else claimed wastes everyone&apos;s time.
        </li>
        <li>If you stop working on it, say so on the issue so someone else can take it.</li>
      </ul>

      <h2 id="description" className="scroll-mt-20 text-balance text-ink">
        3. Write the PR description
      </h2>
      <p>Link the issue with a closing keyword so it closes automatically when merged:</p>
      <pre>{`Fixes #123

## What
Short description of the change.

## Why
What was wrong and how this fixes it.

## How I tested it
- Added a test in tests/format.test.ts
- Ran npm test (all green)

## Notes
Anything the reviewer should look at closely.`}</pre>
      <p>
        Keep the PR small and about one thing. A 20-line PR gets reviewed this week; a 2,000-line PR may never
        be.
      </p>

      <p className="card my-6 text-sm">
        <span className="kicker mb-1 block">Tip</span>
        Small PRs get reviewed first. Aim for one issue, one change, and tests that show it works.
      </p>

      <h2 id="review" className="scroll-mt-20 text-balance text-ink">
        4. Respond to review comments
      </h2>
      <ul className="list-disc pl-5">
        <li>Reply within a day or two, even if only to say you&apos;ll look at it this weekend.</li>
        <li>Push new commits to the same branch; don&apos;t open a new PR.</li>
        <li>
          Reply to each comment: &ldquo;Done in abc123&rdquo;, or explain politely why you did it differently
          and ask what they prefer.
        </li>
        <li>
          &ldquo;Changes requested&rdquo; is normal and not a rejection. It means they want to merge it.
        </li>
        <li>Re-request review on GitHub when you&apos;ve addressed everything.</li>
      </ul>

      <h2 id="silence" className="scroll-mt-20 text-balance text-ink">
        5. If nobody replies in 2 weeks
      </h2>
      <ul className="list-disc pl-5">
        <li>Post one friendly ping on the PR: &ldquo;Hi! Is there anything I should change here?&rdquo;</li>
        <li>Check if the project has a Discord, forum or office hours, and ask there once.</li>
        <li>Make sure CI passes and the branch has no conflicts. Reviewers often skip red PRs.</li>
        <li>
          After another two weeks of silence, it&apos;s fine to move on. Leave the PR open; someone may pick
          it up later.
        </li>
      </ul>

      <h2 id="ai" className="scroll-mt-20 text-balance text-ink">
        6. Using AI responsibly
      </h2>
      <ul className="list-disc pl-5">
        <li>
          Read the project&apos;s AI policy. Some ban AI-generated code; some require you to disclose it.
        </li>
        <li>
          You may use AI to understand code. <strong>Understand every line you submit</strong> and be ready to
          explain it in review.
        </li>
        <li>Disclose AI help in the PR description when you used it.</li>
        <li>Never paste a maintainer&apos;s question into a chatbot and post the answer as your own.</li>
      </ul>
    </article>
  );
}
