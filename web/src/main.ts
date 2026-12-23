import './app.css';
import { mount, unmount } from 'svelte';
import App from './App.svelte';
import { useLang } from './lib/i18n.svelte';

const target = document.getElementById('app')!;
await useLang();
let app = mount(App, { target });
addEventListener('drip:lang', () => { unmount(app); app = mount(App, { target }); });
