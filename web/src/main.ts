import './app.css';
import { mount, unmount, type Component } from 'svelte';
import App from './App.svelte';
import './lib/slide';
import { useLang } from './lib/i18n.svelte';

const target = document.getElementById('app')!;
await useLang();
let Root: Component = App;
let ready = () => {};
// /ui is the preview of every screen, /ui/<name> one of them. Nobody else downloads it.
const ui = /^\/ui(?:\/([a-z0-9-]*))?\/?$/.exec(location.pathname);
if (ui) {
  const stage = ui[1] ? await import('./demo/stage') : null;
  if (stage?.start(ui[1])) ready = stage.ready;
  else Root = (await import('./demo/Gallery.svelte')).default;
}
let app = mount(Root, { target }); ready();
addEventListener('drip:lang', () => { unmount(app); app = mount(Root, { target }); ready(); });
