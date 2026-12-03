"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export type NavItem = { href: string; label: string };

const isCurrent = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** Centred desktop links (lg and up), with aria-current on the active page. */
export function DesktopNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
      {items.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          aria-current={isCurrent(path, n.href) ? "page" : undefined}
          className="rounded-control px-3 py-1.5 text-sm text-muted transition-colors hover:bg-brand-weak hover:text-ink aria-[current=page]:text-ink aria-[current=page]:font-medium"
        >
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

/** Disclosure menu below lg: toggles a panel, closes on navigation and Escape. */
export function MobileNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        className="btn-ghost size-9 p-0"
        aria-expanded={open}
        aria-controls="mobile-nav"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
      </button>
      <nav
        id="mobile-nav"
        aria-label="Main"
        hidden={!open}
        className="absolute inset-x-0 top-full border-b border-line bg-surface shadow-card"
      >
        <ul className="container-page grid gap-1 py-3">
          {items.map((n) => (
            <li key={n.href}>
              <Link
                href={n.href}
                aria-current={isCurrent(path, n.href) ? "page" : undefined}
                onClick={() => setOpen(false)}
                className="block rounded-control px-3 py-2.5 text-base text-body transition-colors hover:bg-brand-weak hover:text-ink aria-[current=page]:bg-brand-weak aria-[current=page]:text-ink"
              >
                {n.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
