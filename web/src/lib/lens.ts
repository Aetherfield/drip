// Glass that bends what is behind it, as the held controls of iOS 26 do. The idea and the feel come from
// glassy-liquid (MIT, github.com/9und30/glassy-liquid). Only Chromium can bend a backdrop; elsewhere the glass is plain.
const NS = 'http://www.w3.org/2000/svg';
export const bends = (() => {
  const brands = (navigator as { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands;
  const chromium = brands?.length ? brands.some((b) => /Chromium/.test(b.brand)) : /Chrome\//.test(navigator.userAgent);
  return chromium && CSS.supports('backdrop-filter', 'url(#a)') && !matchMedia('(prefers-reduced-transparency: reduce)').matches;
})();
document.documentElement.classList.toggle('bends', bends);

let defs: SVGSVGElement | undefined;
const made = new Set<string>();
const node = (name: string, attrs: Record<string, string | number>) => { const e = document.createElementNS(NS, name); for (const k in attrs) e.setAttribute(k, String(attrs[k])); return e; };

/** A capsule of glass w by h. `bend`: how many px the rim shifts what it shows. `bezel`: how wide the rim is. */
export function lens(w: number, h: number, bend: number, bezel: number, zoom: number): string {
  if (!bends || w < 4 || h < 4) return 'none';
  w = Math.round(w); h = Math.round(h);
  const id = `lens-${w}-${h}-${bend}-${bezel}-${Math.round(zoom * 100)}`;
  if (made.has(id)) return `url(#${id})`;
  const f = node('filter', { id, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB', x: 0, y: 0, width: w, height: h });
  // Where each point looks: red is left and right, green is up and down, the middle grey is straight through.
  const map = (name: string, look: (px: number, py: number) => [number, number]) => {
    const far: number[] = []; let most = 1e-6;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = look(x + 0.5, y + 0.5); far.push(...v); most = Math.max(most, Math.abs(v[0]), Math.abs(v[1])); }
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!, img = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) img.data.set([Math.round(127.5 + (127.5 * far[i * 2]) / most), Math.round(127.5 + (127.5 * far[i * 2 + 1]) / most), 128, 255], i * 4);
    g.putImageData(img, 0, 0);
    f.append(node('feImage', { href: c.toDataURL(), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: name }));
    return 2 * most;
  };
  const shift = (from: string, by: string, scale: number, result: string) => f.append(node('feDisplacementMap', { in: from, in2: by, xChannelSelector: 'R', yChannelSelector: 'G', scale: scale.toFixed(2), result }));
  // The whole of it magnifies; then the rim bends, red a little more than blue: a thin line of colour, and none on the words.
  const r = h / 2, k = 1 - 1 / zoom;
  shift('SourceGraphic', 'near', map('near', (x, y) => [(w / 2 - x) * k, (r - y) * k]), 'big');
  const rim = map('rim', (x, y) => {
    const dx = x - Math.max(r, Math.min(w - r, x)), dy = y - r, d = Math.hypot(dx, dy) || 1e-6;
    const a = bend * (1 - Math.max(0, Math.min(1, (r - d) / bezel))) ** 2.4;
    return [-(dx / d) * a, -(dy / d) * a];
  });
  ['1 0 0 0 0  0 0 0 0 0  0 0 0 0 0', '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0', '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0'].forEach((only, i) => {
    shift('big', 'rim', rim * (1.12 - i * 0.12), `d${i}`);
    f.append(node('feColorMatrix', { in: `d${i}`, type: 'matrix', values: `${only}  0 0 0 1 0`, result: `c${i}` }));
  });
  f.append(node('feBlend', { in: 'c0', in2: 'c1', mode: 'screen', result: 'rg' }), node('feBlend', { in: 'rg', in2: 'c2', mode: 'screen' }));
  if (!defs) { defs = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }) as SVGSVGElement; document.body.append(defs); }
  defs.append(f); made.add(id);
  return `url(#${id})`;
}
