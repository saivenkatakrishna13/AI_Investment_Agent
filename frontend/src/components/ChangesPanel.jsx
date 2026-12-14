import { ArrowRight, CircleAlert, Clock, Sparkles } from 'lucide-react';
import { describeChanges, snapshotLabel } from '../lib/changes';
import { formatMoney, formatPercent } from '../lib/metrics';

function DecisionRow({ decision }) {
  if (!decision) return null;

  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-[var(--brand-ink)]" />
      <span className="text-[var(--muted)]">AI decision</span>
      {decision.kind === 'changed' ? (
        <>
          <span className="num font-semibold text-[var(--ink-2)]">{decision.from}</span>
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 text-[var(--muted)]" />
          <span className="num font-semibold text-[var(--ink)]">{decision.to}</span>
        </>
      ) : (
        <span className="text-[var(--ink-2)]">{decision.text}</span>
      )}
    </li>
  );
}

const sameMoment = (a, b) => {
  if (!a || !b) return false;
  return Math.abs(new Date(a).getTime() - new Date(b).getTime()) < 1000;
};

export default function ChangesPanel({ current, previous, onOpenLatest }) {
  const changes = describeChanges(current, previous);

  if (!previous) {
    return (
      <section className="surface p-4" aria-labelledby="changes-heading">
        <div className="flex items-center gap-2">
          <Clock aria-hidden="true" className="h-3.5 w-3.5 text-[var(--brand-ink)]" />
          <h2 id="changes-heading" className="text-sm font-semibold text-[var(--ink)]">
            What changed since my last research
          </h2>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[var(--ink-2)]">
          <span className="font-semibold text-[var(--ink)]">First snapshot saved.</span> Refresh this company
          later to see what changed.
        </p>
      </section>
    );
  }

  return (
    <section className="surface p-4" aria-labelledby="changes-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-2">
          <Clock aria-hidden="true" className="h-3.5 w-3.5 text-[var(--brand-ink)]" />
          <h2 id="changes-heading" className="text-sm font-semibold text-[var(--ink)]">
            What changed since my last research
          </h2>
        </div>
        <p className="text-[11px] text-[var(--muted)]">
          {sameMoment(changes.currentRetrievedAt, changes.previousRetrievedAt) ? (
            <>Now {snapshotLabel(changes.currentRetrievedAt)} · earlier snapshot saved moments before</>
          ) : (
            <>
              Now {snapshotLabel(changes.currentRetrievedAt)} · earlier{' '}
              {snapshotLabel(changes.previousRetrievedAt)}
            </>
          )}
        </p>
      </div>

      {changes.price?.available ? (
        <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-1">
          <p className="num text-2xl font-semibold leading-none text-[var(--ink)]">
            {changes.price.amount > 0 ? '+' : changes.price.amount < 0 ? '−' : ''}
            {formatPercent(changes.price.percent).replace(/^[+−]/, '')}
          </p>
          <p className="text-sm text-[var(--ink-2)]">
            since your last snapshot
            <span className="ml-2 num text-[var(--muted)]">
              {formatMoney(changes.price.beforePrice, changes.price.currency)} →{' '}
              {formatMoney(changes.price.afterPrice, changes.price.currency)}
            </span>
          </p>
        </div>
      ) : (
        <p className="mt-3 flex items-start gap-2 text-sm text-[var(--ink-2)]">
          <CircleAlert aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warn)]" />
          Price change unavailable: {changes.price?.reason || 'no earlier price is available.'}
        </p>
      )}

      {changes.noMaterialChanges ? (
        <p className="mt-3 text-sm text-[var(--muted)]">
          No material changes. The AI decision, the available fundamentals and the company coverage are
          unchanged.
        </p>
      ) : (
        <ul className="mt-3 space-y-1.5 border-t border-[var(--line)] pt-3 text-sm text-[var(--ink-2)]">
          <DecisionRow decision={changes.decision} />
          {changes.fundamentals.map((item) => (
            <li key={item.text} className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-[var(--muted)]" />
              {item.text}
            </li>
          ))}
          {changes.headlines.length > 0 ? (
            <li className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-[var(--muted)]" />
              <span>
                New company coverage:{' '}
                {changes.headlines.map((article, index) => (
                  <span key={article.url || article.title}>
                    <a
                      href={article.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline decoration-[var(--line-strong)] underline-offset-2 hover:text-[var(--ink)]"
                    >
                      {article.title}
                    </a>
                    {index < changes.headlines.length - 1 ? '; ' : ''}
                  </span>
                ))}
              </span>
            </li>
          ) : null}
        </ul>
      )}

      {onOpenLatest && changes.previousRetrievedAt ? (
        <button type="button" onClick={onOpenLatest} className="btn mt-3">
          Open the earlier snapshot
        </button>
      ) : null}
    </section>
  );
}
