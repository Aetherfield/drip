// What tells that two accounts are one person, for 随机立减 (worker/promo.ts). Only hashes leave the browser, and only from the pay
// page and the page where one makes a shop.
import { api, demo } from './api';

const hash = async (parts: unknown[]) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts))))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');

function drawn(): string {
  const c = document.createElement('canvas'); c.width = 260; c.height = 70;
  const g = c.getContext('2d');
  if (!g) return '';
  g.fillStyle = '#f60'; g.fillRect(100, 5, 80, 40);
  g.font = '18px Arial, sans-serif'; g.fillStyle = '#069'; g.fillText('Drip 雨额 💧 Qgy,', 4, 26);
  g.font = 'italic 17px Georgia, serif'; g.fillStyle = 'rgba(80, 160, 20, 0.7)'; g.fillText('冬至快乐 fi 0Oo', 12, 52);
  g.globalCompositeOperation = 'multiply';
  for (const [x, col] of [[190, '#f0f'], [215, '#0ff']] as const) { g.fillStyle = col; g.beginPath(); g.arc(x, 38, 24, 0, 7); g.fill(); }
  return c.toDataURL();
}
function graphics(): string[] {
  const g = document.createElement('canvas').getContext('webgl');
  if (!g) return [];
  const x = g.getExtension('WEBGL_debug_renderer_info');
  const out = [x ? g.getParameter(x.UNMASKED_VENDOR_WEBGL) : '', x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER), g.getParameter(g.MAX_TEXTURE_SIZE), g.getParameter(g.MAX_VERTEX_UNIFORM_VECTORS), ...(g.getSupportedExtensions() ?? []).sort()].map(String);
  g.getExtension('WEBGL_lose_context')?.loseContext();
  return out;
}
async function sounds(): Promise<number> {
  const a = new OfflineAudioContext(1, 5000, 44100), o = a.createOscillator(), k = a.createDynamicsCompressor();
  o.type = 'triangle'; o.frequency.value = 10000; o.connect(k); k.connect(a.destination); o.start();
  const wait = new Promise<never>((_, no) => setTimeout(no, 800));
  return (await Promise.race([a.startRendering(), wait])).getChannelData(0).slice(4500).reduce((n, x) => n + Math.abs(x), 0);
}
const safe = async <T>(f: () => T | Promise<T>) => { try { return await f(); } catch { return null; } };

let done: Promise<void> | null = null;
/** Once per visit. Never throws: without it there is only no discount. */
export const mark = (): Promise<void> => (done ??= (async () => {
  if (demo.on) return;
  const gl = await safe(graphics), zone = Intl.DateTimeFormat().resolvedOptions().timeZone, size = [screen.width, screen.height].sort((a, b) => a - b);
  const os = /Windows|Android|iPhone|iPad|Mac|Linux/.exec(navigator.userAgent)?.[0] ?? '';
  const fp = await hash([await safe(drawn), gl, await safe(sounds), navigator.hardwareConcurrency, os]);
  // What two browsers on one computer agree on.
  const hw = await hash([size, navigator.hardwareConcurrency, zone, navigator.maxTouchPoints, os, /NVIDIA|AMD|Radeon|Intel|Apple|Adreno|Mali/i.exec(gl?.join(' ') ?? '')?.[0].toLowerCase() ?? '']);
  await api('/devices/mark', { body: { fp, hw } });
})().catch(() => { done = null; }));
