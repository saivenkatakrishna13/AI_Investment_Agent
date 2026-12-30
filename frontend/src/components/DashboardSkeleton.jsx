const CARD = 'rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5';

function Bar({ className = '' }) {
  return <div className={`rounded bg-[var(--surface-2)] ${className}`} />;
}

function ResearchOrbit() {
  return (
    <div className="research-orbit">
      <svg viewBox="-190 -125 380 250" fill="none" aria-hidden="true">
        {[-24, 24, 90].map((angle, index) => (
          <g key={angle} transform={'rotate(' + angle + ')'}>
            <ellipse rx={index === 2 ? 97 : 150} ry="48" stroke="var(--brand-line)" />
            <ellipse className="orbit-packet" rx={index === 2 ? 97 : 150} ry="48" pathLength="100"
              stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 99"
              style={{ animationDelay: '-' + index * 1.4 + 's' }} />
          </g>
        ))}
      </svg>
      <span><i className="brand-mark" /></span>
    </div>
  );
}

/** Mirrors the real dashboard: company row, six metrics, wide chart, AI panel, coverage. */
export default function DashboardSkeleton() {
  return (
    <div className="animate-pulse motion-reduce:animate-none" aria-hidden="true">
      <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
        <div className="space-y-2">
          <Bar className="h-5 w-16" />
          <Bar className="h-8 w-52" />
          <Bar className="h-3 w-24" />
        </div>
        <div className="space-y-2 md:flex md:flex-col md:items-end">
          <Bar className="h-11 w-40" />
          <Bar className="h-7 w-32" />
        </div>
      </div>

      <div className="mt-6">
        <Bar className="h-3 w-40" />
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className={CARD}>
              <Bar className="h-2.5 w-16" />
              <Bar className="mt-2.5 h-4 w-20" />
              <Bar className="mt-2 h-2 w-24" />
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        <div className="space-y-4 lg:col-span-8">
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <Bar className="h-4 w-36" />
              <Bar className="h-7 w-24" />
            </div>
            <ResearchOrbit />
          </div>

          <div className="space-y-3">
            <Bar className="h-3.5 w-32" />
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-1.5 border-t border-[var(--line)] pt-3">
                <Bar className="h-4 w-full" />
                <Bar className="h-4 w-4/5" />
                <Bar className="h-2.5 w-40" />
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-4">
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <Bar className="h-3 w-24" />
              <Bar className="h-6 w-20 rounded-full" />
            </div>
            <Bar className="mt-4 h-3 w-28" />
            <Bar className="mt-3 h-1 w-full rounded-full" />
            <div className="mt-5 space-y-2">
              <Bar className="h-3 w-full" />
              <Bar className="h-3 w-11/12" />
              <Bar className="h-3 w-4/5" />
              <Bar className="h-3 w-full" />
            </div>
            <Bar className="mt-5 h-10 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}
