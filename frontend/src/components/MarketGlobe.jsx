import { memo, useLayoutEffect, useRef, useState } from 'react';
import { MoveHorizontal, Pause, Play, RotateCcw } from 'lucide-react';
import { globeMotion } from '../lib/globeMotion';

const reduced = '(prefers-reduced-motion: reduce)';

// Keep a manual pause across searches for the lifetime of the current tab.
let pauseRequested = false;

function MarketGlobe({ market, markets, onSelect, now }) {
  const stage = useRef(null);
  const controls = useRef(null);
  const [paused, setPaused] = useState(() => pauseRequested || window.matchMedia(reduced).matches || Boolean(navigator.connection?.saveData));

  useLayoutEffect(() => {
    const media = window.matchMedia(reduced);
    const adapt = () => setPaused(pauseRequested || media.matches || Boolean(navigator.connection?.saveData));
    media.addEventListener('change', adapt);
    const controller = globeMotion({ stage:stage.current, markets, onSelect, paused:media.matches });
    controls.current = controller;
    return () => {
      media.removeEventListener('change', adapt);
      controller.dispose();
    };
  }, [markets, onSelect]);

  useLayoutEffect(() => {
    controls.current.pause(paused);
    document.documentElement.classList.toggle('motion-paused', paused);
  }, [paused]);
  useLayoutEffect(() => {
    controls.current.select(market);
  }, [market]);

  function select(city) {
    if (city === market) controls.current.reset();
    else onSelect(city);
  }

  return (
    <div className="globe-stage" ref={stage}>
      <div className="globe-art" tabIndex={0} role="group" aria-label="Interactive market globe"
        aria-describedby="globe-instructions">
        <div className="globe-halo" />
        <div className="orbit orbit-one" />
        <div className="orbit orbit-two" />
        <canvas className="globe-fallback" aria-hidden="true" />
        <canvas className="globe-webgl" aria-hidden="true" />
        {markets.map(city => (
          <button key={city.name} type="button" tabIndex={-1} className="globe-pin"
            aria-label={'Focus ' + city.exchange} aria-pressed={city === market}
            onClick={() => select(city)}>
            <span>{city.exchange}</span>
            {city === market && <span>{city.name} · {city.clock.format(now)}</span>}
          </button>
        ))}
      </div>
      <div className="globe-tools">
        <span className="drag-hint"><MoveHorizontal size={15}/> Drag to rotate</span>
        <button type="button" aria-label={paused ? 'Play animation' : 'Pause animation'}
          title={paused ? 'Play animation' : 'Pause animation'} onClick={() => {
            pauseRequested = !paused;
            setPaused(!paused);
          }}>
          {paused ? <Play size={15}/> : <Pause size={15}/>}
        </button>
        <button type="button" title="Reset globe" aria-label="Reset globe" onClick={() => controls.current.reset()}>
          <RotateCcw size={15}/>
        </button>
      </div>
      <span className="sr-only" id="globe-instructions">
        Use arrow keys to rotate and Home to reset, or choose a market clock. The moving candles are decorative.
      </span>
    </div>
  );
}

export default memo(MarketGlobe);
