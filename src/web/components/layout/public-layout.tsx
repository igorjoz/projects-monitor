import { Link, Outlet } from 'react-router';
import { ThemeToggle } from '@/components/theme-toggle';
import { Wordmark } from '@/components/wordmark';

export function PublicLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="mx-auto flex w-full max-w-[1200px] items-center justify-between px-4 py-5 sm:px-6">
        <Wordmark />
        <nav className="flex items-center gap-1">
          <a href="https://igorjoz.com" className="rounded-sm px-2 text-muted text-sm hover:text-foreground">
            igorjoz.com ↗
          </a>
          <ThemeToggle />
        </nav>
      </header>
      <main id="main" className="mx-auto w-full max-w-[1200px] flex-1 px-4 sm:px-6">
        <Outlet />
      </main>
      <footer className="mx-auto mt-16 flex w-full max-w-[1200px] flex-col gap-2 border-border border-t px-4 py-8 text-muted text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <span>
          Designed &amp; developed by Igor Józefowicz{' '}
          <a href="https://igorjoz.com" className="text-foreground hover:underline">
            ↗ igorjoz.com
          </a>
        </span>
        <span className="flex items-center gap-4">
          <span>Kod, dane i ciekawość.</span>
          <Link to="/admin" className="text-subtle hover:text-foreground">
            Admin
          </Link>
        </span>
      </footer>
    </div>
  );
}
