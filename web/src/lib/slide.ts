// A switch can be flicked with the finger that holds it, not only tapped. The box itself stays a plain checkbox.
const RUN = 21; // how far the knob travels, as in app.css
let held: { el: HTMLInputElement; x: number; from: number; at: number; moved: boolean } | null = null;
let skip = 0;

addEventListener('pointerdown', (e) => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || !el.matches('.switch:not(:disabled)') || e.button) return;
  held = { el, x: e.clientX, from: el.checked ? RUN : 0, at: 0, moved: false };
  el.setPointerCapture(e.pointerId);
});
addEventListener('pointermove', (e) => {
  if (!held) return;
  const by = e.clientX - held.x;
  if (!held.moved && Math.abs(by) < 4) return;
  held.moved = true;
  held.at = Math.max(0, Math.min(RUN, held.from + by));
  held.el.classList.add('sliding');
  held.el.style.setProperty('--x', `${held.at}px`);
});
function end() {
  if (!held) return;
  const { el, moved, at } = held;
  held = null;
  if (!moved) return; // a tap: the browser's own click does it
  el.classList.remove('sliding'); el.style.removeProperty('--x');
  skip = performance.now() + 80;
  if (at > RUN / 2 !== el.checked) el.click();
}
addEventListener('pointerup', end);
addEventListener('pointercancel', end);
// The click the browser adds after a drag would undo it.
addEventListener('click', (e) => { if (e.isTrusted && performance.now() < skip) { skip = 0; e.preventDefault(); e.stopPropagation(); } }, true);
