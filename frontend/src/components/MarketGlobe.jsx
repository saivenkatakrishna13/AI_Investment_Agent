import { memo, useLayoutEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { globeRenderer } from '../lib/globe';

const HOME = { lon: 9, lat: 22 };

function MarketGlobe({ market, markets }) {
  const canvas = useRef(null);
  const camera = useRef({ lon: -29, lat: 13 });

  useLayoutEffect(() => {
    const element = canvas.current;
    const draw = globeRenderer(element, markets);
    // GSAP reverts its target on cleanup. Keep the last drawn position so
    // switching clocks mid-turn starts from the frame already on screen.
    const view = { ...camera.current };
    const render = () => {
      camera.current.lon = view.lon;
      camera.current.lat = view.lat;
      draw(view, market);
    };
    const resize = () => {
      const ratio = Math.min(2.5, Math.max(1.5, window.devicePixelRatio));
      const width = Math.round(element.clientWidth * ratio);
      if (element.width === width && element.height === Math.round(width * 8 / 9)) return;
      element.width = width;
      element.height = Math.round(element.width * 8 / 9);
      render();
    };
    resize();
    render();
    const observer = new ResizeObserver(resize);
    observer.observe(element);

    const target = market || HOME;
    const media = gsap.matchMedia();
    media.add({
      reduced: '(prefers-reduced-motion: reduce)',
      hover: '(hover: hover) and (pointer: fine)',
      all: 'all',
    }, ({ conditions }) => {
      if (conditions.reduced) {
        view.lon = target.lon;
        view.lat = target.lat;
        render();
        return;
      }

      function turn(dx, dy, duration) {
        const delta = gsap.utils.wrap(-180, 180, target.lon + dx - view.lon);
        gsap.to(view, {
          lon: view.lon + delta, lat: target.lat + dy, duration,
          ease: 'power3.out', overwrite: true, onUpdate: render,
        });
      }

      const move = (event) => {
        const bounds = element.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width - 0.5;
        const y = (event.clientY - bounds.top) / bounds.height - 0.5;
        turn(26 * x, -18 * y, 0.65);
      };
      const reset = () => turn(0, 0, 1.1);
      reset();
      if (conditions.hover && !market) {
        element.addEventListener('pointermove', move);
        element.addEventListener('pointerleave', reset);
      }
      return () => {
        gsap.killTweensOf(view);
        element.removeEventListener('pointermove', move);
        element.removeEventListener('pointerleave', reset);
      };
    });

    return () => {
      observer.disconnect();
      media.revert();
    };
  }, [market, markets]);

  return (
    <div className="globe-stage" aria-hidden="true">
      <div className="globe-art">
        <div className="globe-halo" />
        <div className="orbit orbit-one" />
        <div className="orbit orbit-two" />
        <canvas ref={canvas} />
        {market && <span className="location" key={market.name}>{market.name}</span>}
      </div>
    </div>
  );
}

export default memo(MarketGlobe);
