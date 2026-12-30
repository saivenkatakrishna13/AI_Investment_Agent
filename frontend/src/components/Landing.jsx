import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { Globe2, Sparkles } from 'lucide-react';
import MarketGlobe from './MarketGlobe';
import SearchField from './SearchField';

const EXAMPLES = ['AAPL', 'NVDA', 'MSFT'];
const MARKETS = [
  { name: 'New York', exchange: 'NYSE', timeZone: 'America/New_York', lat: 40.71, lon: -74 },
  { name: 'London', exchange: 'LSE', timeZone: 'Europe/London', lat: 51.51, lon: -0.13 },
  { name: 'Mumbai', exchange: 'NSE', timeZone: 'Asia/Kolkata', lat: 19.08, lon: 72.88 },
  { name: 'Tokyo', exchange: 'TSE', timeZone: 'Asia/Tokyo', lat: 35.68, lon: 139.69 },
].map((market) => ({
  ...market,
  clock: new Intl.DateTimeFormat('en-GB', {
    timeZone: market.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }),
}));

function useClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer;
    const update = () => {
      const date = new Date();
      setNow(date);
      timer = window.setTimeout(update, 60000 - date.getTime() % 60000);
    };
    update();
    return () => window.clearTimeout(timer);
  }, []);

  return now;
}

function MarketClocks({ selected, onSelect, now }) {
  return (
    <section className="market-clocks" aria-label="Market clocks">
      <h2><Globe2 size={17} aria-hidden="true" /> Market clocks</h2>
      {MARKETS.map((market) => {
        const time = market.clock.format(now);
        const [hour, minute] = time.split(':').map(Number);
        return (
          <button
            key={market.name}
            type="button"
            aria-pressed={market === selected}
            title={selected === market ? 'Reset globe' : 'Locate ' + market.name}
            onClick={() => onSelect(selected === market ? null : market)}
          >
            <span className="clock-face" aria-hidden="true">
              <i style={{ transform: 'rotate(' + (hour * 30 + minute / 2) + 'deg)' }} />
              <i style={{ transform: 'rotate(' + minute * 6 + 'deg)' }} />
            </span>
            {market.name}
            <time className="num" dateTime={time}>{time}</time>
          </button>
        );
      })}
    </section>
  );
}

export default function Landing({ query, onValueChange, onSubmit }) {
  const [market, setMarket] = useState(null);
  const hero = useRef(null);
  const now = useClock();

  useLayoutEffect(() => {
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from(hero.current.querySelectorAll('[data-intro]'), {
        y: 14,
        opacity: 0,
        duration: 0.62,
        stagger: 0.075,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    });
    return () => media.revert();
  }, []);

  return (
    <>
      <div className="hero" ref={hero}>
        <canvas className="light-stream" aria-hidden="true" />
        <div className="hero-copy">
          <p data-intro className="eyebrow"><Sparkles size={16} aria-hidden="true" /> AI equity research</p>
          <h1>
            <span data-intro>Stock research,</span>
            <em data-intro>made clear.</em>
          </h1>
          <p className="hero-summary" data-intro>
            Get prices, financials and the latest company news in a single AI research brief.
          </p>
          <SearchField
            value={query}
            onValueChange={onValueChange}
            onSubmit={onSubmit}
            variant="hero"
            autoFocus
            label="Research a company or ticker"
          />
          <div className="examples" data-intro>
            <span>Try</span>
            {EXAMPLES.map((ticker) => (
              <button key={ticker} type="button" onClick={() => onSubmit(ticker)}>
                <span aria-hidden="true" className={'ticker-icon ticker-' + ticker} />
                {ticker}
              </button>
            ))}
          </div>
        </div>
        <MarketGlobe market={market} markets={MARKETS} onSelect={setMarket} now={now} />
      </div>
      <MarketClocks selected={market} onSelect={setMarket} now={now} />
    </>
  );
}
