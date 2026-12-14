import type { ReactNode } from "react";
import { Link } from "react-router";

/** Three stacked rows of blocks: the strata view in miniature. */
function Mark() {
  return (
    <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
      <rect x="2" y="3" width="4" height="4" rx="1" className="fill-signal" />
      <rect x="2" y="9" width="4" height="4" rx="1" className="fill-signal" />
      <rect x="8" y="9" width="4" height="4" rx="1" className="fill-signal" />
      <rect x="2" y="15" width="4" height="4" rx="1" className="fill-signal" />
      <rect x="8" y="15" width="4" height="4" rx="1" className="fill-skip" />
      <rect x="14" y="15" width="4" height="4" rx="1" className="fill-signal" />
    </svg>
  );
}

export interface AppLayoutProps {
  /** Shown at the right of the header, e.g. who is signed in. */
  account?: ReactNode;
  children: ReactNode;
}

export function AppLayout({ account, children }: AppLayoutProps) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link
            to="/"
            className="flex items-center gap-2 rounded-sm text-lg font-bold tracking-tight"
          >
            <Mark />
            Crawler
          </Link>
          {account}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>
    </div>
  );
}
