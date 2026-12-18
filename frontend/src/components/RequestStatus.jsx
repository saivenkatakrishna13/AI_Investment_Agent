import { useEffect, useState } from 'react';
import { Timer, X } from 'lucide-react';

export default function RequestStatus({ startedAt, term, refresh, retry, onCancel, suggestions = false }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    // Use the original start time across retries and throttled background tabs.
    const update = () => setSeconds(Math.floor((performance.now() - startedAt) / 1000));
    update();
    const timer = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [startedAt]);

  const minutes = Math.floor(seconds / 60);
  const elapsed = (
    <span className="num" role="timer" aria-label="Elapsed time">
      {minutes}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );

  if (suggestions) {
    if (seconds < 2) return null;
    return (
      <div className="suggestion-wait surface absolute inset-x-0 top-[calc(100%+8px)] flex items-center gap-3 p-3 text-sm">
        <p role="status" className="flex-1 text-[var(--ink-2)]">
          Looking for matches. You can submit your search now.
        </p>
        {elapsed}
      </div>
    );
  }

  const message = seconds < 60
    ? 'After a break, the server can take about a minute to wake up.'
    : 'This is taking longer than usual. We’re still waiting for a response.';

  return (
    <div className="research-wait">
      <div className="wait-inner">
        <span className="wait-icon" aria-hidden="true"><Timer size={20} /></span>
        <div className="wait-info min-w-0">
          <p className="wait-title">{refresh ? 'Refreshing' : 'Researching'} {term}</p>
          <p className="wait-copy" role="status">
            {retry && <strong>{retry} · </strong>}{message}
          </p>
        </div>
        <div className="wait-time">
          {elapsed}
          <span aria-hidden="true">Elapsed</span>
        </div>
        <button type="button" className="btn" onClick={onCancel} aria-label="Cancel research">
          <X size={15} aria-hidden="true" /> Cancel
        </button>
      </div>
    </div>
  );
}
