// Puts one scene on: the real app, with the world behind it made up.
import { mount } from 'svelte';
import { route } from '../lib/state.svelte';
import { page } from '../lib/visible.svelte';
import Badge from './Badge.svelte';
import { groups, type Scene } from './scenes';
import { fresh, serve } from './world';

let scene: Scene | undefined;

export function start(id: string): boolean {
  scene = groups().flatMap((g) => g.scenes).find((s) => s.id === id);
  if (!scene) return false;
  const world = fresh();
  scene.set?.(world);
  serve(world);
  route.path = scene.path;
  if (window === window.top) mount(Badge, { target: document.body });
  else rest();
  return true;
}

/** One frame among many: it only moves while the mouse is in it. */
function rest() {
  const root = document.documentElement;
  const still = (yes: boolean) => { page.visible = !yes; root.toggleAttribute('data-still', yes); };
  still(true);
  root.addEventListener('pointerenter', () => still(false));
  root.addEventListener('pointerleave', () => still(true));
}

/** After every mount: open the menu, the tab or the panel this scene is about. */
export async function ready() {
  for (const css of scene?.click ?? []) {
    for (let i = 0; i < 60; i++) {
      const el = document.querySelector<HTMLElement>(css);
      if (el && !el.matches(':disabled')) { el.click(); break; }
      await new Promise((ok) => setTimeout(ok, 50));
    }
  }
}
