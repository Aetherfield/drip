// Buttons as gel: under the finger they swell, lean after it, and light up where it is.
import { reduced } from './motion';
import { Spring, loop, rubber, PRESS, RELEASE, FOLLOW, LIGHT } from './spring';

let now: { drop: () => void } | null = null;

addEventListener('pointerdown', (e) => {
  const el = (e.target as Element).closest?.<HTMLElement>('.btn');
  if (!el || e.button || reduced() || el.matches('[disabled], [aria-disabled=true]')) return;
  now?.drop();
  const w = el.offsetWidth, h = el.offsetHeight, long = Math.max(w, h), box = el.getBoundingClientRect();
  const swell = new Spring(0), light = new Spring(0), x = new Spring(0), y = new Spring(0);
  const limit = long <= 80 ? 4 + 0.14 * long : Math.min(10, 3 + 0.035 * long), grow = Math.min(0.16, 7.5 / long);
  const glow = (p: PointerEvent) => { el.style.setProperty('--gx', `${p.clientX - box.left}px`); el.style.setProperty('--gy', `${p.clientY - box.top}px`); };
  const clear = () => { for (const p of ['transform', '--glow', '--gx', '--gy']) el.style.removeProperty(p); };
  let held = true;
  const run = loop((dt) => {
    for (const s of [swell, light, x, y]) s.step(dt);
    if (!held && swell.still && light.still && x.still && y.still) { clear(); return false; }
    // Pulled one way it gets longer that way and thinner the other.
    const ex = 1 + Math.min(0.14, (0.5 * Math.abs(x.x)) / w), ey = 1 + Math.min(0.14, (0.5 * Math.abs(y.x)) / h), k = 1 + grow * swell.x;
    el.style.transform = `translate(${x.x.toFixed(2)}px, ${y.x.toFixed(2)}px) scale(${((k * ex) / Math.sqrt(ey)).toFixed(4)}, ${((k * ey) / Math.sqrt(ex)).toFixed(4)})`;
    el.style.setProperty('--glow', Math.max(0, light.x).toFixed(3));
    return el.isConnected;
  });
  const move = (p: PointerEvent) => {
    if (p.pointerId !== e.pointerId) return;
    glow(p); x.aim(rubber(p.clientX - e.clientX, limit), FOLLOW); y.aim(rubber(p.clientY - e.clientY, limit), FOLLOW);
  };
  const up = (p?: PointerEvent) => {
    if (p && p.pointerId !== e.pointerId) return;
    held = false;
    swell.aim(0, RELEASE); x.aim(0, RELEASE); y.aim(0, RELEASE); light.aim(0, LIGHT);
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
  };
  now = { drop() { up(); run.stop(); clear(); } };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  glow(e); swell.aim(1, PRESS); light.aim(1, PRESS); run.wake();
});
