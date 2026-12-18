import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { gsap } from 'gsap';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import AppHeader from './components/AppHeader';
import DashboardSkeleton from './components/DashboardSkeleton';
import ErrorState from './components/ErrorState';
import Landing from './components/Landing';
import PrintView from './components/PrintView';
import RequestStatus from './components/RequestStatus';
import WatchlistView from './components/WatchlistView';
import { researchCompany } from './lib/api';
import { SearchError } from './lib/errors';
import { downloadBrief } from './lib/export';
import { navigate, useHashRoute } from './lib/router';
import { formatDateTime } from './lib/metrics';
import * as store from './lib/watchlist';

const Dashboard = lazy(() => import('./components/Dashboard'));
const CompareView = lazy(() => import('./components/CompareView'));

const THEME_KEY = 'investiq-theme';
const REQUEST_TIMEOUT_MS = 95000;
const MAX_ATTEMPTS = 3;

function waitForRetry(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(finish, ms);
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    signal.addEventListener('abort', finish);
  });
}

function useReportMotion(enabled, view) {
  const main = useRef(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from(main.current, { y: 10, opacity: 0.35, duration: 0.32, ease: 'power2.out', clearProps: 'transform,opacity' });
    });
    media.add('(min-width: 900px) and (pointer: fine) and (prefers-reduced-motion: no-preference)', () => {
      const scroll = new Lenis({ lerp: 0.19, allowNestedScroll: true });
      const tick = (seconds) => scroll.raf(seconds * 1000);
      gsap.ticker.add(tick);
      return () => {
        gsap.ticker.remove(tick);
        scroll.destroy();
      };
    });
    return () => media.revert();
  }, [enabled, view]);
  return main;
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [query, setQuery] = useState('');
  const [phase, setPhase] = useState('idle'); // idle | loading | ready | error
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [refreshError, setRefreshError] = useState(null);
  const [pending, setPending] = useState(null);
  const [announcement, setAnnouncement] = useState('');

  const requestRef = useRef(null);
  const reportRef = useRef(null);

  const storeState = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const { path, params } = useHashRoute();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage can be blocked; the theme still applies for this session */
    }
  }, [theme]);

  useEffect(() => () => {
    requestRef.current?.controller.abort();
    requestRef.current = null;
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  /** Runs one research request. Returns true when fresh data was stored. */
  const runSearch = useCallback(async (rawTerm, watchlistKey = null) => {
    const term = String(rawTerm || '').trim();
    if (!term || requestRef.current?.term === term) return false;

    const keepReport = Boolean(reportRef.current);
    const refresh = Boolean(watchlistKey) || term.toUpperCase() === reportRef.current?.symbol;
    requestRef.current?.controller.abort();
    const controller = new AbortController();
    const request = { term, controller };
    requestRef.current = request;
    const progress = { term, watchlistKey, refresh, startedAt: performance.now() };
    setPending(progress);

    setQuery(term);
    setPhase(keepReport ? 'ready' : 'loading');
    setError(null);
    setRefreshError(null);
    setAnnouncement(`Loading research for ${term}.`);

    const stale = () => requestRef.current !== request;
    let timedOut = false;

    try {
      let data = null;

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        if (stale()) return false;

        if (attempt > 1) {
          setPending({ ...progress, retry: `Attempt ${attempt} of ${MAX_ATTEMPTS}` });
        }
        const timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, REQUEST_TIMEOUT_MS);

        try {
          data = await researchCompany(term, { signal: controller.signal });
          break;
        } catch (err) {
          if (stale()) return false;

          if (timedOut) {
            throw new SearchError('The request took too long. The server may still be starting up.', {
              timedOut: true,
              retryable: false,
            });
          }
          if (err.name === 'AbortError') return false;

          if (!err.retryable || attempt === MAX_ATTEMPTS) throw err;
        } finally {
          clearTimeout(timer);
        }
        setPending({ ...progress, retry: 'Retrying shortly' });
        await waitForRetry(attempt * 2500, controller.signal);
      }

      if (stale()) return false;
      if (!data) throw new SearchError('The server returned no data for that company.');

      const { snapshot } = store.recordSnapshot(data);
      if (!snapshot) throw new SearchError('The response has no instrument identity, so it cannot be saved.');

      setReport({ ...snapshot, origin: 'live' });
      setPhase('ready');
      navigate('/company');

      const price = data.financialMetrics?.currentPrice;
      setAnnouncement(
        `Results ready for ${data.company?.name || term}. ${
          price && price !== 'Unavailable' ? `Latest price ${price}.` : 'No verified quote was returned.'
        }`
      );
      return true;
    } catch (err) {
      if (stale()) return false;
      const message =
        err instanceof SearchError
          ? err.message
          : 'Something went wrong while fetching the analysis. Please try again.';
      if (keepReport) {
        setRefreshError(message);
        setPhase('ready');
        setAnnouncement(`Refresh failed. ${message} The earlier snapshot is still available.`);
        return false;
      }

      setError({ message, term, timedOut: err.timedOut || timedOut });
      setPhase('error');
      setAnnouncement(`Search failed. ${message}`);
      return false;
    } finally {
      if (!stale()) {
        requestRef.current = null;
        setPending(null);
      }
    }
  }, []);

  // Dev-only deep link for design QA: /?demo=__apple (fixtures must be on).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const demo = new URLSearchParams(window.location.search).get('demo');
    if (!demo) return;
    const key = demo.startsWith('__') ? demo : `__${demo}`;
    runSearch(key);
    setQuery(key === '__fail' ? 'Apple' : 'AAPL');
  }, [runSearch]);

  // Keep the header field in step with the report on screen.
  const savedId = path.startsWith('/report/') ? decodeURIComponent(path.slice('/report/'.length)) : null;
  const printId = path.startsWith('/print/') ? decodeURIComponent(path.slice('/print/'.length)) : null;
  const savedSnapshot = savedId ? store.getSnapshotById(savedId) : null;
  const savedReport = savedSnapshot ? { ...savedSnapshot, origin: 'saved' } : null;
  const activeReport = savedId ? savedReport : path === '/company' ? report : null;
  const activeSymbol = activeReport?.symbol;

  useLayoutEffect(() => {
    reportRef.current = activeReport;
  }, [activeReport]);

  useEffect(() => {
    if (activeSymbol) setQuery(activeSymbol);
  }, [activeSymbol, activeReport?.id]);

  const cancelRequest = useCallback(() => {
    requestRef.current?.controller.abort();
    requestRef.current = null;
    setPending(null);
    setPhase(report ? 'ready' : 'idle');
    setQuery(activeSymbol || '');
    setAnnouncement('Research cancelled.');
  }, [activeSymbol, report]);

  const goHome = useCallback(() => {
    cancelRequest();
    setPhase('idle');
    setReport(null);
    setError(null);
    setRefreshError(null);
    setQuery('');
    setAnnouncement('Search cleared.');
    navigate('/');
  }, [cancelRequest]);

  const previous = activeReport
    ? store.getPreviousSnapshot(activeReport.key, activeReport.id)
    : null;
  const saved = activeReport ? store.isSaved(activeReport.key) : false;
  const watchlist = store.watchlistEntries();

  const toggleSave = useCallback(() => {
    if (!activeReport) return;
    if (store.isSaved(activeReport.key)) {
      store.removeCompany(activeReport.key);
      setAnnouncement('Removed from the watchlist.');
      return;
    }
    const outcome = store.saveCompany(activeReport.payload);
    setAnnouncement(
      outcome.duplicate ? 'This company is already in the watchlist.' : 'Saved to the watchlist.'
    );
  }, [activeReport]);

  const handleExport = useCallback(() => {
    if (!activeReport) return;
    downloadBrief({
      report: activeReport,
      previous: store.getPreviousSnapshot(activeReport.key, activeReport.id),
    });
    setAnnouncement('Research brief downloaded as Markdown.');
  }, [activeReport]);

  const handlePrint = useCallback(() => {
    if (!activeReport) return;
    navigate(`/print/${encodeURIComponent(activeReport.id)}`);
  }, [activeReport]);

  const openCompare = useCallback(
    (symbol, extraSelected = []) => {
      const others = watchlist
        .filter((entry) => entry.latest.symbol !== symbol)
        .slice(0, 2)
        .map((entry) => entry.latest.symbol);
      const symbols = [symbol, ...new Set(extraSelected.filter(Boolean)), ...others].filter(Boolean);
      const unique = [...new Set(symbols)].slice(0, 3);
      navigate(`/compare?symbols=${unique.map(encodeURIComponent).join(',')}`);
    },
    [watchlist]
  );

  const handleOpenSnapshot = useCallback((snapshot) => {
    navigate(`/report/${encodeURIComponent(snapshot.id)}`);
  }, []);

  const handleRemoveEntry = useCallback((entry) => {
    store.removeCompany(entry.key);
    setAnnouncement(`${entry.latest.name} removed from the watchlist.`);
  }, []);

  const compareSymbols = (params.get('symbols') || '')
    .split(',')
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
  const compareSnapshots = compareSymbols.map((symbol) => store.findLatestBySymbol(symbol)).filter(Boolean);
  const addable = watchlist.filter((entry) => !compareSymbols.includes(entry.latest.symbol));

  const navCompare = () => {
    const symbols = compareSymbols.length > 0 ? compareSymbols : watchlist.slice(0, 3).map((entry) => entry.latest.symbol);
    navigate(`/compare${symbols.length ? `?symbols=${symbols.join(',')}` : ''}`);
  };

  const isWatchlistView = path === '/watchlist';
  const isCompareView = path === '/compare';
  const showLanding =
    !savedId &&
    !printId &&
    !isWatchlistView &&
    !isCompareView &&
    !activeReport &&
    phase !== 'error' &&
    phase !== 'loading';

  const main = useReportMotion(!showLanding && !printId && phase !== 'loading', savedId || activeSymbol || path);

  if (printId) {
    const printReport = store.getSnapshotById(printId);
    return (
      <PrintView
        report={printReport}
        previous={printReport ? store.getPreviousSnapshot(printReport.key, printReport.id) : null}
        onClose={() => navigate(savedId ? '/report/' : '/watchlist')}
      />
    );
  }

  const header = (
    <AppHeader
      landing={showLanding}
      query={query}
      onValueChange={setQuery}
      onSubmit={runSearch}
      theme={theme}
      onToggleTheme={toggleTheme}
      onHome={goHome}
      onWatchlist={() => navigate('/watchlist')}
      onCompare={navCompare}
      active={isWatchlistView ? 'watchlist' : isCompareView ? 'compare' : undefined}
      watchlistCount={storeState.watchlist.length}
    >
      {pending && (
        <RequestStatus key={pending.startedAt} {...pending} onCancel={cancelRequest} />
      )}
    </AppHeader>
  );

  return (
    <div className={showLanding ? 'landing' : 'workspace'}>
      <a
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-[var(--surface)] focus:px-3 focus:py-2 focus:text-sm focus:font-semibold"
      >
        Skip to content
      </a>

      {header}
      <main
        id="main"
        ref={main}
        tabIndex={-1}
        className={showLanding ? 'landing-main' : 'mx-auto w-full max-w-page px-4 pb-16 pt-8 sm:px-6'}
      >
        {showLanding && <Landing query={query} onValueChange={setQuery} onSubmit={runSearch} />}
        {(isWatchlistView || isCompareView) && error && (
          <div className="surface mb-5 flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm [overflow-wrap:anywhere]">{error.term} · {error.message}</p>
            <button type="button" className="btn" onClick={() => runSearch(error.term)}>Try again</button>
          </div>
        )}
        {isWatchlistView ? (
          <WatchlistView
            entries={watchlist}
            onOpen={(entry) => handleOpenSnapshot(entry.latest)}
            onRefresh={(entry) => runSearch(entry.latest.symbol, entry.key)}
            onRemove={handleRemoveEntry}
            onCompare={(entries) => {
              navigate(`/compare?symbols=${entries.map((entry) => encodeURIComponent(entry.latest.symbol)).join(',')}`);
            }}
            refreshingKey={pending?.watchlistKey}
            storageOk={store.storageIsPersistent()}
          />
        ) : null}

        <Suspense fallback={<DashboardSkeleton />}>
          {isCompareView ? (
            <CompareView
              snapshots={compareSnapshots}
              addable={addable}
              onAdd={(symbol) => {
                const next = [...new Set([...compareSymbols, symbol])].slice(0, 3);
                navigate(`/compare?symbols=${next.map(encodeURIComponent).join(',')}`);
              }}
              onRemoveSymbol={(symbol) => {
                const next = compareSymbols.filter((item) => item !== symbol);
                navigate(`/compare${next.length ? `?symbols=${next.map(encodeURIComponent).join(',')}` : ''}`);
              }}
              onOpenReport={(column) => handleOpenSnapshot(column)}
              onBack={() => navigate('/watchlist')}
            />
          ) : null}

          {savedId && !activeReport && (
            <div className="surface mx-auto max-w-lg p-6 text-center">
              <p className="text-sm font-semibold text-[var(--ink)]">That saved report is not in this browser.</p>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Saved research lives in local storage on this device. It may have been removed or saved in
                another browser.
              </p>
              <button type="button" className="btn mt-3" onClick={() => navigate('/watchlist')}>
                Open watchlist
              </button>
            </div>
          )}

          {!showLanding && !isWatchlistView && !isCompareView ? (
            <>
              {!savedId && phase === 'loading' ? <DashboardSkeleton /> : null}

              {(savedId || phase === 'ready') && activeReport ? (
                <Dashboard
                  report={activeReport}
                  previous={previous}
                  saved={saved}
                  onToggleSave={toggleSave}
                  onRefresh={() => runSearch(activeReport.symbol)}
                  refreshing={Boolean(pending?.refresh)}
                  refreshError={refreshError}
                  onExport={handleExport}
                  onPrint={handlePrint}
                  onCompare={() => openCompare(activeReport.symbol)}
                  onOpenEarlier={previous ? () => handleOpenSnapshot(previous) : null}
                />
              ) : null}

              {!savedId && phase === 'error' && error ? (
                <ErrorState
                  message={error.message}
                  timedOut={error.timedOut}
                  onRetry={() => runSearch(error.term)}
                  onHome={goHome}
                />
              ) : null}
            </>
          ) : null}
        </Suspense>
      </main>

      {!showLanding ? (
        <footer className="mx-auto w-full max-w-page px-4 pb-8 sm:px-6">
          <p className="border-t border-[var(--line)] pt-4 text-[11px] leading-relaxed text-[var(--muted)]">
            Quotes and fundamentals may be delayed. The AI assessment is not investment advice. Saved
            research stays in this browser.
          </p>
        </footer>
      ) : null}

      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <div className="sr-only" aria-live="polite">
        {savedId && activeReport
          ? `Saved snapshot retrieved ${formatDateTime(activeReport.retrievedAt) || ''}.`
          : ''}
      </div>
    </div>
  );
}
