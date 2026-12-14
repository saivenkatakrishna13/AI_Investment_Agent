import { RefreshCw, SearchX } from 'lucide-react';

export default function ErrorState({ message, onRetry, onHome, timedOut }) {
  return (
    <div className="mx-auto max-w-xl py-10">
      <div className="surface p-6 text-center sm:p-8">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface-2)] text-[var(--muted)]">
          <SearchX aria-hidden="true" className="h-5 w-5" />
        </div>

        <h1 className="mt-4 text-xl font-semibold text-[var(--ink)]">
          {timedOut ? 'That search timed out' : 'We could not finish that search'}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--ink-2)]">{message}</p>

        <div className="mt-6 flex flex-col items-center justify-center gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"
            style={{ background: 'var(--brand)', color: 'var(--canvas)' }}
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            Try again
          </button>
          <button
            type="button"
            onClick={onHome}
            className="rounded-lg border border-[var(--line)] px-4 py-2 text-sm font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
          >
            Back to search
          </button>
        </div>

        <p className="mt-5 text-[11px] text-[var(--muted)]">
          You can also search another company in the field above.
        </p>
      </div>
    </div>
  );
}
