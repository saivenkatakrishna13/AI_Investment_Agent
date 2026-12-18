import { Bookmark, GitCompareArrows, Moon, Sun } from 'lucide-react';
import SearchField from './SearchField';

export default function AppHeader({
  landing,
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
  children,
}) {
  const dark = theme === 'dark';

  return (
    <header className="app-header">
      <div className="header-inner">
        <button type="button" className="wordmark" onClick={onHome} aria-label="InvestIQ home">
          <i className="brand-mark" aria-hidden="true" />
          <span>InvestIQ</span>
        </button>

        {!landing && (
          <div className="header-search">
            <SearchField
              value={query}
              onValueChange={onValueChange}
              onSubmit={onSubmit}
              variant="compact"
              label="Search another company"
            />
          </div>
        )}

        <nav aria-label="Main">
          <button type="button" aria-current={active === 'watchlist' ? 'page' : undefined} onClick={onWatchlist}>
            <Bookmark aria-hidden="true" size={17} />
            Watchlist
            {watchlistCount > 0 && <span className="nav-count num">{watchlistCount}</span>}
          </button>
          <button type="button" aria-current={active === 'compare' ? 'page' : undefined} onClick={onCompare}>
            <GitCompareArrows aria-hidden="true" size={18} />
            Compare
          </button>
        </nav>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-pressed={dark}
          className="theme-toggle"
        >
          {dark ? <Sun aria-hidden="true" size={18} /> : <Moon aria-hidden="true" size={18} />}
        </button>
      </div>
      {children}
    </header>
  );
}
