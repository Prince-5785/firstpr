/** Merge glyph: two commits on a branch joined by a curve into a third (teal). Decorative; text carries the name. */
export function LogoMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" fill="var(--brand)" />
      <g fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round">
        <path d="M11 11.5v9" />
        <path d="M11 12.5c0 5 3.5 7.5 9.5 7.5" />
      </g>
      <circle cx="11" cy="9" r="2.6" fill="#fff" />
      <circle cx="11" cy="23" r="2.6" fill="#fff" />
      <circle cx="22.5" cy="20" r="2.9" fill="var(--teal)" stroke="#fff" strokeWidth="1.6" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark />
      <span className="text-lg font-bold tracking-tight text-ink">
        First<span className="text-brand">PR</span>
      </span>
    </span>
  );
}
