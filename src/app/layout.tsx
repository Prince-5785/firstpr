import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Lexend } from "next/font/google";
import Link from "next/link";
import Script from "next/script";
import { connection } from "next/server";
import { signIn, signOut } from "@/auth";
import { Logo } from "@/components/Logo";
import { DesktopNav, MobileNav, type NavItem } from "@/components/MobileNav";
import { pageUser } from "./session";
import "./globals.css";

const lexend = Lexend({ subsets: ["latin"], variable: "--font-lexend", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: "FirstPR: find an issue that will actually get merged",
  description: "Predicts whether your first open-source PR will get merged, and shows you where to start.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7fafa" },
    { media: "(prefers-color-scheme: dark)", color: "#0c1211" },
  ],
};

const navFor = (signedIn: boolean): NavItem[] => [
  { href: "/issues", label: "Find issues" },
  { href: "/brief", label: "Brief an issue" },
  ...(signedIn
    ? [
        { href: "/dashboard", label: "Dashboard" },
        { href: "/watchlist", label: "Watchlist" },
      ]
    : []),
  { href: "/guide", label: "First PR guide" },
  { href: "/how-it-works", label: "How it works" },
];

const footer: { title: string; links: NavItem[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/issues", label: "Find issues" },
      { href: "/brief", label: "Brief an issue" },
      { href: "/dashboard", label: "Dashboard" },
      { href: "/watchlist", label: "Watchlist" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/guide", label: "First PR guide" },
      { href: "/how-it-works", label: "How it works" },
    ],
  },
  {
    title: "Project",
    links: [
      { href: "/guide#ai", label: "Using AI responsibly" },
      { href: "/onboarding", label: "Your preferences" },
    ],
  },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The header shows who is signed in, so every page renders per request.
  await connection();
  const user = await pageUser().catch(() => null);
  const nav = navFor(!!user);
  const plausible = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN;
  return (
    <html lang="en" className={`${lexend.variable} ${jetbrains.variable}`}>
      <body className="flex min-h-screen flex-col">
        {plausible && (
          <Script
            defer
            data-domain={plausible}
            src="https://plausible.io/js/script.js"
            strategy="afterInteractive"
          />
        )}
        <a
          href="#main"
          className="sr-only rounded-control bg-surface px-4 py-2 text-sm font-medium text-brand-ink shadow-card-hover focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
        >
          Skip to content
        </a>
        <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur-md">
          <div className="container-page relative flex h-16 items-center gap-4">
            <Link href="/" aria-label="FirstPR home" className="shrink-0 rounded-control">
              <Logo />
            </Link>
            <div className="flex flex-1 justify-center">
              <DesktopNav items={nav} />
            </div>
            <div className="flex items-center gap-2 text-sm">
              {user ? (
                <>
                  <span className="hidden font-mono text-xs text-muted sm:inline">@{user.login}</span>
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
                <form
                  action={async () => {
                    "use server";
                    await signIn("github", { redirectTo: "/onboarding" });
                  }}
                >
                  <button className="btn-primary" type="submit">
                    Sign in
                  </button>
                </form>
              )}
              <MobileNav items={nav} />
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
          {children}
        </main>
        <footer className="mt-16 border-t border-line bg-surface/60">
          <div className="container-page grid grid-cols-2 gap-8 py-12 sm:grid-cols-[1.5fr_repeat(3,1fr)] sm:gap-10">
            <div className="col-span-2 space-y-3 sm:col-span-1">
              <Logo />
              <p className="max-w-xs text-sm text-muted">
                FirstPR never writes code for you and never posts to GitHub on your behalf.
              </p>
            </div>
            {footer.map((col) => (
              <nav key={col.title} aria-label={col.title}>
                <h2 className="kicker mb-3">{col.title}</h2>
                <ul className="space-y-2 text-sm">
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="text-body transition-colors hover:text-brand-ink">
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          <div className="container-page">
            <div className="border-t border-line py-5 text-xs text-muted">
              © {new Date().getFullYear()} FirstPR
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
