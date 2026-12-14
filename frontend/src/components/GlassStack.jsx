import { useEffect, useRef, useState } from 'react';

const PLATES = [
  { key: 'back', ty: '46px', tz: '-44px', delay: '0ms', scale: '0.93' },
  { key: 'middle', ty: '0px', tz: '0px', delay: '70ms', scale: '0.97' },
  { key: 'front', ty: '-46px', tz: '44px', delay: '140ms', scale: '1' },
];

/**
 * The InvestIQ object. Pointer tilt is written straight to CSS variables in a
 * rAF loop, so pointer movement never touches React state. Static angle on
 * touch, final composition under prefers-reduced-motion.
 */
export default function GlassStack() {
  const stageRef = useRef(null);
  const frameRef = useRef(0);
  const targetRef = useRef({ rx: 0, ry: 0, mx: 0.28, my: 0.18 });
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => setInView(entry.isIntersecting));
      },
      { threshold: 0.05 }
    );
    observer.observe(stage);

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(pointer: fine)');
    if (reduced.matches || !finePointer.matches) {
      return () => observer.disconnect();
    }

    const apply = () => {
      frameRef.current = 0;
      const { rx, ry, mx, my } = targetRef.current;
      stage.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
      stage.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
      stage.style.setProperty('--mx', mx.toFixed(3));
      stage.style.setProperty('--my', my.toFixed(3));
    };

    const queue = () => {
      if (frameRef.current) return;
      frameRef.current = window.requestAnimationFrame(apply);
    };

    const onPointerMove = (event) => {
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      const ny = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));

      // About four degrees each way, plus a small sheen shift.
      targetRef.current = {
        rx: (0.5 - ny) * 7,
        ry: (nx - 0.5) * 9,
        mx: 0.12 + nx * 0.76,
        my: 0.08 + ny * 0.72,
      };
      stage.dataset.tilting = 'true';
      queue();
    };

    const onPointerLeave = () => {
      targetRef.current = { rx: 0, ry: 0, mx: 0.28, my: 0.18 };
      stage.dataset.tilting = 'false';
      queue();
    };

    stage.addEventListener('pointermove', onPointerMove, { passive: true });
    stage.addEventListener('pointerleave', onPointerLeave);
    stage.addEventListener('pointercancel', onPointerLeave);

    return () => {
      observer.disconnect();
      stage.removeEventListener('pointermove', onPointerMove);
      stage.removeEventListener('pointerleave', onPointerLeave);
      stage.removeEventListener('pointercancel', onPointerLeave);
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current);
    };
  }, []);

  return (
    <div
      ref={stageRef}
      className="stack-stage"
      data-inview={inView ? 'true' : 'false'}
      data-tilting="false"
      aria-hidden="true"
    >
      <div className="stack-glow" />
      <div className="stack-floor" />
      <div className="stack-tilt">
        {PLATES.map((plate, index) => (
          <div
            key={plate.key}
            className="stack-plate"
            style={{ '--ty': plate.ty, '--tz': plate.tz, '--delay': plate.delay, '--scale': plate.scale }}
          >
            <div className="stack-plate__glass">
              <div className="stack-plate__grid" />
              <div className="stack-plate__reflection" />
              <div className="stack-plate__ticks" />
              <div className="stack-plate__sheen" />
              <div className="stack-plate__seam" />
              {index === PLATES.length - 1 ? (
                <span className="stack-plate__etch">InvestIQ · 001</span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
