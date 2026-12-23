import { LogIn } from 'lucide-react';
import { Link, Outlet } from 'react-router';
import { ThemeToggle } from '@/components/theme-toggle';
import { Wordmark } from '@/components/wordmark';

/** Public chrome (DESIGN §10.1): wordmark · Monitor, theme toggle, a discreet sign-in link, footer credit. */
export function PublicLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="border-border border-b">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Wordmark />
            <span aria-hidden className="hidden h-6 w-px bg-border sm:block" />
            <span className="hidden text-muted text-sm sm:block">Monitor</span>
          </div>
          <nav className="flex items-center gap-1" aria-label="Site">
            <ThemeToggle />
            <Link
              to="/login"
              className="hidden rounded-sm px-2 text-muted text-sm hover:text-foreground sm:inline"
            >
              Sign in
            </Link>
            <Link
              to="/login"
              aria-label="Sign in"
              className="inline-flex size-10 items-center justify-center rounded-md text-muted hover:text-foreground sm:hidden"
            >
              <LogIn className="size-4" aria-hidden />
            </Link>
          </nav>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-[1200px] flex-1 px-4 pb-16 sm:px-6">
        <Outlet />
      </main>
      <footer className="border-border border-t">
        <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-2 px-4 py-8 text-muted text-sm sm:px-6">
          <span>
            Designed &amp; developed by Igor Józefowicz ·{' '}
            <a
              href="https://igorjoz.com"
              target="_blank"
              rel="noopener"
              className="rounded-sm text-foreground hover:text-primary"
            >
              igorjoz.com ↗
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
