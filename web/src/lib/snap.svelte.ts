// A pointer in the manner of iPadOS: a small disc that takes the shape of the control it reaches, pulls it
// along a little, and turns into a bar over text. Only for a real mouse; the system's own arrow is one switch away.
import { reduced } from './motion';

const KEY = 'drip.pointer';
const mouse = () => matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(forced-colors: active)').matches;
export const pointer = $state({ on: (() => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } })(), possible: mouse() && !reduced(), /** The system's arrow for now. */ away: false });
addEventListener('storage', (e) => { if (e.key === KEY) pointer.on = e.newValue !== 'off'; });
export function setPointer(on: boolean) {
  pointer.on = on;
  try { on ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, 'off'); } catch {}
}

const DISC = 20;
/** How near counts as touching: controls pull the pointer in from this far. */
const REACH = 7;
/** Bigger things are content, not controls: the disc stays a disc over them. */
const MAX_W = 700, MAX_H = 84;
const IDLE_MS = 2600;
const CONTROL = 'button, a[href], input[type="checkbox"], [role="menuitem"], [role="radio"], summary, label:has(input[type="checkbox"])';
/** Things a finger can hold and slide. Held, they stand in for the pointer, and so do buttons. */
const SLIDES = '.seg, .switch, .range, .wheel';
const TEXT = 'input:not([type="datetime-local"]):not([type="checkbox"]):not([type="range"]):not([type="radio"]), textarea, .copy, label:has(input:not([type="checkbox"]):not([type="range"]))';

/** r: the upper corners, b: the lower ones. */
type Box = { x: number; y: number; w: number; h: number; r: number; b: number };

export function startPointer(dot: HTMLElement): () => void {
  const root = document.documentElement;
  dot.showPopover?.(); // Safari before 17 has none, and shows it anyway
  let mx = 0, my = 0, shown = false, down = false, grip = false, last = 0, moved = 0, raf = 0;
  let snap: HTMLElement | null = null, text: Element | null = null;
  let pull = { x: 0, y: 0 };                       // what the snapped control has been moved by
  let off = { x: 0, y: 0 };                        // how far the drawn pointer still is from where it belongs
  const cur: Box = { x: 0, y: 0, w: DISC, h: DISC, r: DISC / 2, b: DISC / 2 };
  const vel = { w: 0, h: 0, r: 0, b: 0 };

  function control(x: number, y: number): HTMLElement | null {
    const at = (px: number, py: number) => {
      const hit = document.elementFromPoint(px, py)?.closest<HTMLElement>(CONTROL) ?? null;
      if (!hit || hit.closest('[inert]')) return null;
      // A switch and the row it sits in do the same thing, so they are one target: the row.
      return fit(hit.matches('input') ? hit.closest('label') : null) ?? fit(hit);
    };
    const fit = (el: HTMLElement | null) => {
      if (!el || el.matches(':disabled, :has(> .switch:disabled)')) return null;
      // An icon with its name under it: the icon is what the pointer takes the shape of.
      const t = el.querySelector<HTMLElement>('[data-snap]') ?? el, r = t.getBoundingClientRect();
      return r.width <= MAX_W && r.height <= MAX_H ? t : null;
    };
    const here = at(x, y);
    if (here || document.elementFromPoint(x, y)?.closest(TEXT)) return here;
    for (const [dx, dy] of [[REACH, 0], [-REACH, 0], [0, REACH], [0, -REACH]]) { const el = at(x + dx, y + dy); if (el) return el; }
    return null;
  }

  /** The box that scrolls what is in it, such as a long menu. */
  function scroller(el: HTMLElement | null): HTMLElement | null {
    for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
      if ((p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1) && /auto|scroll/.test(getComputedStyle(p).overflow)) return p;
    }
    return null;
  }
  let within: HTMLElement | null = null;
  /** Half scrolled away, a control only lights up as far as it can be seen. */
  function seen(t: Box): Box {
    if (!within) return t;
    const g = within.getBoundingClientRect(), pad = parseFloat(getComputedStyle(within).paddingTop) || 0;
    const left = Math.max(t.x - t.w / 2, g.left), right = Math.min(t.x + t.w / 2, g.right), top = Math.max(t.y - t.h / 2, g.top + pad), bottom = Math.min(t.y + t.h / 2, g.bottom - pad);
    const w = Math.max(DISC, right - left), h = Math.max(4, bottom - top);
    return { x: (left + right) / 2, y: (top + bottom) / 2, w, h, r: Math.min(t.r, h / 2), b: Math.min(t.b, h / 2) };
  }

  function letGo() {
    if (!snap) return;
    if (pull.x || pull.y) snap.animate([{ translate: `${pull.x}px ${pull.y}px` }, { translate: '0px 0px' }], { duration: 380, easing: 'cubic-bezier(0.2, 1.5, 0.4, 1)' });
    snap.style.translate = '';
    snap = null; pull = { x: 0, y: 0 };
  }

  function look() {
    const el = shown && !grip ? control(mx, my) : null;
    if (el !== snap) { letGo(); snap = el; within = scroller(el); }
    text = snap || grip ? null : document.elementFromPoint(mx, my)?.closest(TEXT) ?? null;
  }

  /** Where the pointer belongs right now. */
  function aim(): Box {
    if (snap) {
      const b = snap.getBoundingClientRect(), w = b.width, h = b.height;
      const cx = b.left - pull.x + w / 2, cy = b.top - pull.y + h / 2;
      const nx = Math.max(-1, Math.min(1, (mx - cx) / (w / 2 || 1))), ny = Math.max(-1, Math.min(1, (my - cy) / (h / 2 || 1)));
      // A row in a list keeps its place and lights up from edge to edge, round only where its card is.
      const card = snap.closest('.group, .inner'), g = card?.getBoundingClientRect();
      if (card && g && w > g.width - 4) {
        const R = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
        const top = Math.max(b.top, g.top), bottom = Math.min(b.bottom, g.bottom);
        return { x: cx, y: (top + bottom) / 2, w, h: bottom - top, r: top - g.top < 2 ? R : 0, b: g.bottom - bottom < 2 ? R : 0 };
      }
      // A free-standing control leans towards the hand.
      const k = Math.min(4, h * 0.08); pull = { x: nx * k, y: ny * k }; snap.style.translate = `${pull.x.toFixed(2)}px ${pull.y.toFixed(2)}px`;
      const css = getComputedStyle(snap).borderTopLeftRadius, raw = parseFloat(css) || 0;
      const own = css.includes('%') ? (raw / 100) * Math.min(w, h) : raw;
      const pad = own > 0 ? 0 : 6;      // bare text and icons get some air around them
      const H = h + pad * 2, round = Math.min(H / 2, own > 0 ? own : 12);
      return seen({ x: cx + pull.x * 1.5, y: cy + pull.y * 1.5, w: w + pad * 2, h: H, r: round, b: round });
    }
    if (text) { const s = parseFloat(getComputedStyle(text).fontSize) || 17; return { x: mx, y: my, w: 3, h: Math.round(s * 1.35), r: 1.5, b: 1.5 }; }
    const d = down ? DISC * 0.78 : DISC;
    return { x: mx, y: my, w: d, h: d, r: d / 2, b: d / 2 };
  }

  function frame(now: number) {
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016); last = now;
    if (snap && !snap.isConnected) { snap = null; pull = { x: 0, y: 0 }; look(); }
    const before = snap, t = aim();
    const fade = Math.exp(-dt / (snap ? 0.06 : 0.035));
    off.x *= fade; off.y *= fade;
    cur.x = t.x + off.x; cur.y = t.y + off.y;
    let busy = Math.abs(off.x) + Math.abs(off.y) > 0.1;
    for (const k of ['w', 'h', 'r', 'b'] as const) {
      vel[k] += ((t[k] - cur[k]) * 520 - vel[k] * 36) * dt; // a little springy
      cur[k] += vel[k] * dt;
      if (Math.abs(t[k] - cur[k]) + Math.abs(vel[k]) > 0.2) busy = true; else { cur[k] = t[k]; vel[k] = 0; }
    }
    const idle = now - moved > IDLE_MS && !down;
    dot.style.transform = `translate3d(${(cur.x - cur.w / 2).toFixed(2)}px, ${(cur.y - cur.h / 2).toFixed(2)}px, 0)`;
    dot.style.width = `${Math.max(0, cur.w).toFixed(2)}px`; dot.style.height = `${Math.max(0, cur.h).toFixed(2)}px`;
    const r = `${Math.max(0, cur.r).toFixed(2)}px`, b = `${Math.max(0, cur.b).toFixed(2)}px`;
    dot.style.borderRadius = `${r} ${r} ${b} ${b}`;
    dot.dataset.on = snap ? 'control' : text ? 'text' : 'disc';
    dot.classList.toggle('down', down);
    dot.style.opacity = shown && !idle && !grip ? '1' : '0';
    if (idle && snap) letGo();
    // Something the pointer sits on can move by itself: keep going while it does.
    raf = busy || before || (shown && !idle) ? requestAnimationFrame(frame) : 0;
  }
  const wake = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  /** Change the goal without a jump: what is drawn stays put and drifts over. */
  function change(f: () => void) {
    const x = cur.x, y = cur.y, was = snap, wasText = text;
    f();
    if (snap !== was || text !== wasText) { const t = aim(); off = { x: x - t.x, y: y - t.y }; }
    wake();
  }

  // A framed page draws its own pointer. Turnstile hides its frame in a closed shadow root: all one sees is an element
  // of our box for such things.
  const framed = (t: EventTarget | null) => t instanceof HTMLIFrameElement || (t instanceof Element && !!t.closest('[data-frames] *') && !t.closest('[data-ours]') && !t.querySelector('[data-ours]'));
  // Once the mouse is in a frame of another site this page hears nothing more of it, not even that it left. So when the
  // last thing seen was a step towards one, and then silence, it is in there.
  let gone = 0;
  const headedIn = (vx: number, vy: number) => {
    if (!vx && !vy) return false;
    for (const f of document.querySelectorAll('iframe, [data-frames] > *')) {
      if (f.querySelector('[data-ours]')) continue; // the drop game: our own page
      const r = f.getBoundingClientRect();
      if (r.width && r.height && getComputedStyle(f).visibility !== 'hidden') for (let k = 0.5; k <= 4; k += 0.5) { const x = mx + vx * k, y = my + vy * k; if (x > r.left && x < r.right && y > r.top && y < r.bottom) return true; }
    }
    return false;
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || framed(e.target)) return hide();
    const vx = shown ? e.clientX - mx : 0, vy = shown ? e.clientY - my : 0;
    mx = e.clientX; my = e.clientY; moved = performance.now();
    clearTimeout(gone); if (headedIn(vx, vy)) gone = window.setTimeout(hide, 60);
    if (!shown) { shown = true; cur.x = mx; cur.y = my; off = { x: 0, y: 0 }; root.classList.add('ipad-pointer'); }
    change(look);
  };
  const press = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return hide(); down = true; const on = e.target as Element | null; grip = !!on?.closest?.(`${SLIDES}, .btn`); moved = performance.now(); wake(); };
  const release = () => { down = grip = false; moved = performance.now(); change(look); setTimeout(() => { if (shown) change(look); }, 90); }; // what the click opened may lie over it now
  // Typing: the pointer steps aside until the mouse moves again.
  const typed = (e: KeyboardEvent) => { if (shown && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Process') && (e.target as Element | null)?.matches?.('input, textarea')) hide(true); };
  const scroll = () => { if (shown) change(look); };
  /** `quiet`: keep the system arrow away too. */
  function hide(quiet: unknown = false) { shown = down = grip = false; letGo(); text = null; if (quiet !== true) root.classList.remove('ipad-pointer'); wake(); }
  const over = (e: PointerEvent) => { if (framed(e.target)) hide(); };
  // Not when a frame on this very page takes the focus: the mouse is still here.
  const blur = () => setTimeout(() => { if (!document.hasFocus()) hide(); });
  const out = (e: PointerEvent) => { if (!e.relatedTarget) hide(); };

  // Pulled in from just outside: the click lands beside the control, but it was meant for it.
  const click = (e: MouseEvent) => {
    if (!snap || !e.isTrusted || !e.detail || !shown || (snap.closest(CONTROL) ?? snap).contains(e.target as Node)) return;
    e.preventDefault(); e.stopPropagation();
    snap.click();
  };

  const o = { passive: true, capture: true };
  addEventListener('click', click, true); addEventListener('keydown', typed, true);
  addEventListener('pointermove', move, o); addEventListener('pointerdown', press, o);
  addEventListener('pointerup', release, o); addEventListener('pointercancel', release, o);
  addEventListener('scroll', scroll, o); addEventListener('blur', blur); document.addEventListener('pointerout', out); document.addEventListener('pointerover', over);
  return () => {
    clearTimeout(gone);
    removeEventListener('click', click, true); removeEventListener('keydown', typed, true); cancelAnimationFrame(raf); letGo(); root.classList.remove('ipad-pointer');
    removeEventListener('pointermove', move, o); removeEventListener('pointerdown', press, o);
    removeEventListener('pointerup', release, o); removeEventListener('pointercancel', release, o);
    removeEventListener('scroll', scroll, o); removeEventListener('blur', blur); document.removeEventListener('pointerout', out); document.removeEventListener('pointerover', over);
  };
}
