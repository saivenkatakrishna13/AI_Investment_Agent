import { Bookmark, GitCompareArrows, Moon, Sun } from 'lucide-react';
import SearchField from './SearchField';

function NavLink({ active, onClick, children, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
        active
          ? 'bg-[var(--brand-soft)] text-[var(--brand-ink)]'
          : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]'
      }`}
    >
      {children}
      <span className="sr-only">{label}</span>
    </button>
  );
}

export default function AppHeader({
  query,
  onValueChange,
  onSubmit,
  theme,
  onToggleTheme,
  onHome,
  onWatchlist,
  onCompare,
  active,
  watchlistCount = 0,
}) {
  const dark = theme === 'dark';

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[color-mix(in_oklab,var(--canvas)_86%,transparent)] backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-page flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
        <button
          type="button"
          onClick={onHome}
          className="flex items-center gap-2 rounded-md py-1 pr-1 text-left"
          aria-label="InvestIQ home"
        >
          <span className="brand-mark flex h-7 w-7 items-center justify-center rounded-[9px] text-[12px] font-bold text-[var(--canvas)]">
            IQ
          </span>
          <span className="hidden text-sm font-semibold tracking-tight text-[var(--ink)] sm:inline">
            InvestIQ
          </span>
        </button>

        <nav aria-label="Main" className="flex items-center gap-0.5">
          <NavLink active={active === 'watchlist'} onClick={onWatchlist}>
            <span className="flex items-center gap-1.5">
              <Bookmark aria-hidden="true" className="h-3.5 w-3.5" />
              Watchlist
              {watchlistCount > 0 ? (
                <span className="num rounded-full bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]">
                  {watchlistCount}
                </span>
              ) : null}
            </span>
            <span className="sr-only">Saved companies</span>
          </NavLink>
          <NavLink active={active === 'compare'} onClick={onCompare}>
            <span className="flex items-center gap-1.5">
              <GitCompareArrows aria-hidden="true" className="h-3.5 w-3.5" />
              Compare
            </span>
            <span className="sr-only">Compare saved companies</span>
          </NavLink>
        </nav>

        <div className="order-4 w-full min-w-0 sm:order-none sm:ml-auto sm:w-auto sm:flex-1">
          <SearchField
            value={query}
            onValueChange={onValueChange}
            onSubmit={onSubmit}
            variant="compact"
            label="Search another company"
          />
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-pressed={dark}
          className="order-3 ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] sm:order-none sm:ml-0"
        >
          {dark ? (
            <Sun aria-hidden="true" className="h-4 w-4" />
          ) : (
            <Moon aria-hidden="true" className="h-4 w-4" />
          )}
        </button>
      </div>
    </header>
  );
}
