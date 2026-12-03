import type { Metadata } from "next";
import Link from "next/link";
import Script from "next/script";
import { connection } from "next/server";
import { signOut } from "@/auth";
import { pageUser } from "./session";
import "./globals.css";

export const metadata: Metadata = {
  title: "FirstPR: find an issue that will actually get merged",
  description: "Predicts whether your first open-source PR will get merged, and shows you where to start.",
};

const nav = [
  { href: "/issues", label: "Find issues" },
  { href: "/brief", label: "Brief an issue" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/guide", label: "First PR guide" },
  { href: "/how-it-works", label: "How it works" },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The header shows who is signed in, so every page renders per request.
  await connection();
  const user = await pageUser().catch(() => null);
  const plausible = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN;
  return (
    <html lang="en">
      <body className="min-h-screen">
        {plausible && (
          <Script
            defer
            data-domain={plausible}
            src="https://plausible.io/js/script.js"
            strategy="afterInteractive"
          />
        )}
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:p-2">
          Skip to content
        </a>
        <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
            <Link href="/" className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
              FirstPR
            </Link>
            <nav aria-label="Main" className="flex flex-wrap gap-3 text-sm">
              {nav.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className="hover:text-emerald-700 hover:underline dark:hover:text-emerald-400"
                >
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-3 text-sm">
              {user ? (
                <>
                  <span className="text-zinc-500">@{user.login}</span>
                  <form
                    action={async () => {
                      "use server";
                      await signOut({ redirectTo: "/" });
                    }}
                  >
                    <button className="btn-ghost" type="submit">
                      Sign out
                    </button>
                  </form>
                </>
              ) : (
                <Link href="/" className="btn-primary">
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 py-8">
          {children}
        </main>
        <footer className="mx-auto max-w-6xl px-4 pb-10 text-xs text-zinc-500">
          FirstPR never writes code for you and never posts to GitHub on your behalf.
        </footer>
      </body>
    </html>
  );
}
