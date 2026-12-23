import { quintOut } from 'svelte/easing';
// Svelte's own transitions don't see the CSS reduced-motion rule, so they ask here.
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const dur = (ms: number) => (reduced() ? 0 : ms);
/** Opening and closing in place. */
export const unfold = () => ({ duration: dur(320), easing: quintOut });
/** A thing says "no". */
export function shake(el: Element | null | undefined) {
  if (!el || reduced()) return;
  el.animate({ transform: ['none', 'translateX(-9px)', 'translateX(7px)', 'translateX(-5px)', 'translateX(3px)', 'none'] }, { duration: 420, easing: 'ease-out' });
}
