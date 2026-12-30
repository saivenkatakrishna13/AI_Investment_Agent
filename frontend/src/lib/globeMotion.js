import { gsap } from 'gsap';
import { globeRenderer, projection, spherePoint, TILT } from './globe';
import { lightStream } from './lightStream';

const HOME = { lon: 9, lat: 22 };
const clampLat = gsap.utils.clamp(-70, 70);
const wrap = gsap.utils.wrap(-180, 180);

export function globeMotion({ stage, markets, onSelect, paused }) {
  const art = stage.querySelector('.globe-art');
  const canvas = art.querySelector('.globe-webgl');
  const fallback = art.querySelector('.globe-fallback');
  const markers = [...stage.querySelectorAll('.globe-pin')];
  const points = markets.map(m => spherePoint(m.lat, m.lon));
  const flat = globeRenderer(fallback, markets);
  const hero = stage.closest('.hero');
  const ribbon = hero.querySelector('.light-stream');
  const background = lightStream(ribbon);
  const view = { ...HOME };
  const tilt = { x: 0, y: 0 };
  const target = { x: 0, y: 0 };
  const events = new AbortController();
  const listen = (node, type, callback) => node.addEventListener(type, callback, { signal: events.signal });
  let scene, selected = null, turn, drag;
  let frame = 0, elapsed = 0, last = 0, step, scale;
  let velocity = 0, hovering = false, visible = true, lost = false;
  let dark = document.documentElement.classList.contains('dark');

  function draw() {
    const gpu = scene && !lost;
    if (gpu) scene.draw(view, selected, elapsed, tilt);
    else flat(view, selected);
    background.draw(elapsed, tilt, dark);
    const project = projection(view);
    markers.forEach((pin,i) => {
      const [x,y,z] = project(points[i]);
      const px = Math.cos(TILT)*x + Math.sin(TILT)*y;
      const py = Math.cos(TILT)*y - Math.sin(TILT)*x;
      // Hide labels as they go over the horizon, or behind the foreground ring.
      const show = selected ? markets[i] === selected && !turn : z > .36 && py + .4*px < 86;
      if (pin.hidden === show) pin.hidden = !show;
      if (!show) return;
      pin.style.transform = `translate3d(${px * scale}px, ${py * scale}px, 0)`;
    });
  }

  function schedule() {
    if (!frame && visible && !document.hidden && !events.signal.aborted) frame = requestAnimationFrame(tick);
  }

  function tick(now) {
    frame = 0;
    if (document.hidden || !visible) return;
    const delta = now - last;
    if (delta < step - 1 && !paused && !drag) { schedule(); return; }
    const dt = Math.min(delta / 1000, .06);
    last = now;
    if (!paused) {
      elapsed += dt;
      for (const axis of ['x','y']) tilt[axis] += (target[axis]-tilt[axis]) * (1 - Math.exp(-dt*5));
      if (turn) {
        turn.t = Math.min(1, turn.t + dt / 1.05);
        const f = 1 - (1-turn.t)**4;
        view.lon = turn.lon + turn.dx*f;
        view.lat = turn.lat + turn.dy*f;
        if (turn.t === 1) turn = null;
      } else if (!drag && !selected) {
        velocity *= Math.exp(-dt * 4.5);
        view.lon = wrap(view.lon + (velocity + (hovering ? 0 : 2.65))*dt);
      }
    }
    draw();
    if (!paused) schedule();
  }

  function focus(market) {
    const goal = market || HOME;
    selected = market;
    velocity = 0;
    if (paused) {
      Object.assign(view, {lon:goal.lon, lat:goal.lat});
      turn = null;
    } else {
      turn = { ...view, dx:wrap(goal.lon - view.lon), dy:goal.lat-view.lat, t:0 };
    }
    schedule();
  }

  function manual() {
    turn = null;
    velocity = 0;
    if (selected) {
      selected = null;
      onSelect(null);
    }
  }

  function reset() {
    onSelect(null);
    focus(null);
  }

  listen(art,'pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
    art.setPointerCapture(e.pointerId);
    drag = {id:e.pointerId, x:e.clientX, y:e.clientY, last:e.timeStamp, active:false};
    velocity = 0;
  });
  listen(art,'pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.active) {
      if (Math.hypot(dx,dy) < 4) return;
      manual();
      drag.active = true;
      stage.classList.add('turning');
    }
    const angle = 220 / (720 * scale);
    view.lon = wrap(view.lon - dx*angle);
    view.lat = clampLat(view.lat + dy*angle);
    const speed = -dx*angle*1000 / Math.max(8,e.timeStamp-drag.last);
    velocity = gsap.utils.clamp(-200,200,velocity*.5 + speed*.5);
    Object.assign(drag, {x:e.clientX, y:e.clientY, last:e.timeStamp});
    schedule();
  });
  listen(art,'lostpointercapture', e => {
    if (drag?.id !== e.pointerId) return;
    if (paused || e.timeStamp-drag.last > 85) velocity = 0;
    drag = null;
    stage.classList.remove('turning');
  });
  listen(art,'dblclick', e => { if (!e.target.closest('button')) reset(); });
  listen(art,'keydown', e => {
    if (e.target !== art) return;
    if (e.key === 'Home') { e.preventDefault(); reset(); return; }
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    manual();
    view.lon = wrap(view.lon + (e.key === 'ArrowLeft' ? -12 : e.key === 'ArrowRight' ? 12 : 0));
    view.lat = clampLat(view.lat + (e.key === 'ArrowDown' ? -8 : e.key === 'ArrowUp' ? 8 : 0));
    schedule();
  });
  listen(art,'pointerenter', e => { hovering = e.pointerType === 'mouse'; });
  listen(art,'pointerleave', () => { hovering = false; });
  listen(hero, 'pointermove', e => {
    if (e.pointerType !== 'mouse' || paused) return;
    target.x = e.clientX / window.innerWidth * 2 - 1;
    target.y = e.clientY / window.innerHeight * 2 - 1;
  });
  listen(hero, 'pointerleave', () => { target.x = target.y = 0; });

  const resize = () => {
    const mobile = window.innerWidth < 900;
    const ratio = Math.min(mobile ? 1.5 : 2, window.devicePixelRatio || 1);
    scale = Math.max(1,art.clientWidth) / 720;
    step = 1000 / (mobile ? 24 : 30);
    const width = Math.max(1,Math.round(art.clientWidth * ratio));
    for (const layer of [canvas, fallback]) {
      if (layer.width === width) continue;
      layer.width = width;
      layer.height = Math.round(width * 8/9);
    }
    background.resize();
    schedule();
  };
  const resizer = new ResizeObserver(resize);
  resizer.observe(art);
  resizer.observe(ribbon);
  const theme = new MutationObserver(() => {
    dark = document.documentElement.classList.contains('dark');
    schedule();
  });
  theme.observe(document.documentElement,{ attributes:true, attributeFilter:['class'] });
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) schedule();
  });
  observer.observe(stage);
  listen(document, 'visibilitychange', schedule);
  listen(canvas, 'webglcontextlost', e => {
    e.preventDefault();
    lost = true;
    stage.classList.remove('gpu-ready');
    schedule();
  });
  listen(canvas, 'webglcontextrestored', () => {
    lost = false;
    if (scene) stage.classList.add('gpu-ready');
    schedule();
  });

  resize();
  draw();
  if (!navigator.connection?.saveData && window.WebGL2RenderingContext) {
    import('./marketScene').then(({ createScene }) => {
      if (events.signal.aborted || !canvas.getContext('webgl2', {alpha:true, antialias:true, powerPreference:'low-power'})) return;
      scene = createScene(canvas, markets);
      draw();
      stage.classList.add('gpu-ready');
      schedule();
    }).catch(() => {
      scene?.dispose();
      scene = null;
      schedule();
    });
  }
  return {
    select(city) {
      if (city !== selected) focus(city);
    },
    reset,
    pause(value) {
      paused = value;
      if (paused && turn) focus(selected);
      schedule();
    },
    dispose() {
      events.abort();
      cancelAnimationFrame(frame);
      observer.disconnect();
      resizer.disconnect();
      theme.disconnect();
      scene?.dispose();
      stage.classList.remove('gpu-ready','turning');
    },
  };
}
