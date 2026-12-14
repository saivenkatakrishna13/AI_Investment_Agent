import { ArrowUpRight } from 'lucide-react';
import { formatDate } from '../lib/format';

function Meta({ article }) {
  const source = article.source?.name || article.source || null;
  const date = formatDate(article.publishedAt);

  if (!source && !date) return <p className="mt-1 text-[11px] text-[var(--muted)]">Source and date not given</p>;

  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[var(--muted)]">
      {source ? <span>{source}</span> : <span>Source not given</span>}
      {source && date ? <span aria-hidden="true">·</span> : null}
      {date ? <time dateTime={article.publishedAt}>{date}</time> : null}
    </p>
  );
}

function ArticleList({ articles, dense = false }) {
  return (
    <ul className="mt-2 divide-y divide-[var(--line)] border-t border-[var(--line)]">
      {articles.map((article, index) => {
        const inner = (
          <>
            <div className="flex items-start justify-between gap-3">
              <h3
                className={`font-semibold leading-snug text-[var(--ink)] [overflow-wrap:anywhere] group-hover:text-[var(--brand-ink)] ${
                  dense ? 'text-[13px]' : 'text-[15px] sm:text-base'
                }`}
              >
                {article.title}
              </h3>
              {article.url ? (
                <ArrowUpRight
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)] transition-transform group-hover:-translate-y-0.5 group-hover:text-[var(--brand-ink)]"
                />
              ) : null}
            </div>
            {article.description && !dense ? (
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--ink-2)] [overflow-wrap:anywhere]">
                {article.description}
              </p>
            ) : null}
            <Meta article={article} />
          </>
        );

        return (
          <li key={`${article.url || article.title}-${index}`} className={dense ? 'py-2.5' : 'py-3.5'}>
            {article.url ? (
              <a href={article.url} target="_blank" rel="noopener noreferrer" className="group block rounded-md">
                {inner}
              </a>
            ) : (
              <div className="group block">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Company coverage first. Broader market stories stay in their own labelled
 * section, so an unrelated headline never reads as company news.
 */
export default function NewsFeed({ newsData, marketNews, newsMeta }) {
  const company = (Array.isArray(newsData) ? newsData : []).filter((item) => item && item.title);
  const market = (Array.isArray(marketNews) ? marketNews : []).filter((item) => item && item.title);

  return (
    <div className="space-y-5">
      <section aria-labelledby="coverage-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="coverage-heading" className="text-sm font-semibold text-[var(--ink)]">
            Company coverage
          </h2>
          <span className="text-[11px] text-[var(--muted)]">
            {company.length} {company.length === 1 ? 'article' : 'articles'}
            {newsMeta?.duplicatesDropped
              ? ` · ${newsMeta.duplicatesDropped} duplicate${newsMeta.duplicatesDropped === 1 ? '' : 's'} removed`
              : ''}
          </span>
        </div>

        {company.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--muted)]">No company-specific coverage found.</p>
        ) : (
          <ArticleList articles={company} />
        )}
      </section>

      {market.length > 0 ? (
        <section aria-labelledby="market-heading">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="market-heading" className="text-sm font-semibold text-[var(--ink)]">
              Market coverage
            </h2>
            <span className="text-[11px] text-[var(--muted)]">
              {market.length} {market.length === 1 ? 'article' : 'articles'}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            Broader stories that did not mention this company by name or alias.
          </p>
          <ArticleList articles={market} dense />
        </section>
      ) : null}
    </div>
  );
}
