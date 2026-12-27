// A signature: strokes and typed pieces on one sheet, in the order they came, and the picture made of them.
// The sheet is 1000 by 400 whatever the screen is, so turning the phone half way changes nothing.
export const SHEET = { w: 1000, h: 400 }, INK = '#16213a', PEN = 9;
/** x, y, and how wide the ink is there. */
export type Dot = [number, number, number];
/** Where a typed piece stands: its left end on the line, and the size. Without: in a row with the others, as large as fits. */
export type Spot = { x: number; y: number; size: number };
export type Piece = { text: string; font: string; at?: Spot };
export type Step = { dots: Dot[] } | Piece;
export const isPiece = (s: Step): s is Piece => 'text' in s;
export const SIZES = { min: 30, max: 420 };
export const MAX_PNG = 262_144;

const face = (font: string, px: number) => `${px}px ${/^(cursive|serif|sans-serif)$/.test(font) ? font : `"${font.replace(/["\\]/g, '')}"`}, cursive`;

function stroke(c: CanvasRenderingContext2D, d: Dot[]) {
  if (d.length < 3) {
    const [a] = d, z = d[d.length - 1];
    c.lineWidth = Math.max(a[2], z[2]); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(z[0] + 0.01, z[1]); c.stroke();
    return;
  }
  // Round through the middles, in pieces short enough for the width to swell and thin without steps.
  const mid = (a: Dot, b: Dot): Dot => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  let from = d[0];
  for (let i = 1; i < d.length; i++) {
    const p = d[i], to = i === d.length - 1 ? p : mid(p, d[i + 1]), n = Math.max(1, Math.ceil((Math.hypot(p[0] - from[0], p[1] - from[1]) + Math.hypot(to[0] - p[0], to[1] - p[1])) / 4));
    let was = from;
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t, at = [0, 1, 2].map((j) => u * u * from[j] + 2 * u * t * p[j] + t * t * to[j]) as Dot;
      c.lineWidth = (was[2] + at[2]) / 2; c.beginPath(); c.moveTo(was[0], was[1]); c.lineTo(at[0], at[1]); c.stroke();
      was = at;
    }
    from = to;
  }
}

export type Placed = { spot: Spot; /** What the letters cover. */ l: number; t: number; w: number; h: number };
let ruler: CanvasRenderingContext2D | null = null;
/** Where every typed piece is; null for the strokes. */
export function place(steps: Step[]): (Placed | null)[] {
  const c = (ruler ??= sheet(1, 1).getContext('2d')!), B = 100, list = steps.filter(isPiece), M = new Map(list.map((p) => { c.font = face(p.font, B); return [p, c.measureText(p.text)] as const; }));
  const row = list.filter((p) => !p.at), spots = new Map(list.filter((p) => p.at).map((p) => [p, p.at!] as const));
  if (row.length) {
    // Script letters reach out of their own width.
    const m = row.map((p) => M.get(p)!), last = m[m.length - 1], left = Math.max(0, m[0].actualBoundingBoxLeft), wide = left + m.reduce((s, x) => s + x.width, 0) + Math.max(0, last.actualBoundingBoxRight - last.width);
    const up = Math.max(...m.map((x) => x.actualBoundingBoxAscent)), low = Math.max(...m.map((x) => x.actualBoundingBoxDescent));
    const k = Math.min((SHEET.w - 80) / Math.max(1, wide), (SHEET.h - 60) / Math.max(1, up + low), 2.4), y = SHEET.h / 2 + ((up - low) / 2) * k;
    let x = (SHEET.w - wide * k) / 2 + left * k;
    row.forEach((p, i) => { spots.set(p, { x, y, size: B * k }); x += m[i].width * k; });
  }
  return steps.map((p) => {
    if (!isPiece(p)) return null;
    const m = M.get(p)!, spot = spots.get(p)!, k = spot.size / B, l = Math.min(0, -m.actualBoundingBoxLeft), r = Math.max(m.width, m.actualBoundingBoxRight);
    return { spot, l: spot.x + l * k, t: spot.y - m.actualBoundingBoxAscent * k, w: (r - l) * k, h: (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) * k };
  });
}
/** Another size, about its own middle; and never out of reach. */
export function resize(p: Placed, size: number): Spot {
  const to = Math.min(SIZES.max, Math.max(SIZES.min, size)), k = to / p.spot.size, x = p.l + p.w / 2, y = p.t + p.h / 2;
  return { x: x + (p.spot.x - x) * k, y: y + (p.spot.y - y) * k, size: to };
}
export function move(p: Placed, dx: number, dy: number): Spot {
  const x = Math.min(SHEET.w, Math.max(0, p.l + p.w / 2 + dx)), y = Math.min(SHEET.h, Math.max(0, p.t + p.h / 2 + dy));
  return { ...p.spot, x: p.spot.x + x - p.l - p.w / 2, y: p.spot.y + y - p.t - p.h / 2 };
}

export function paint(c: CanvasRenderingContext2D, steps: Step[]) {
  c.strokeStyle = c.fillStyle = INK; c.lineCap = c.lineJoin = 'round'; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  place(steps).forEach((p, i) => { const s = steps[i]; if (p && isPiece(s)) { c.font = face(s.font, p.spot.size); c.fillText(s.text, p.spot.x, p.spot.y); } });
  for (const s of steps) if ('dots' in s) stroke(c, s.dots);
}

const sheet = (w: number, h: number) => { const e = document.createElement('canvas'); e.width = Math.ceil(w); e.height = Math.ceil(h); return e; };
/** Only the ink, on nothing, cut to size and up to 1600 wide. null: there is none. */
export async function toPng(steps: Step[]): Promise<Blob | null> {
  const a = sheet(SHEET.w, SHEET.h), c = a.getContext('2d', { willReadFrequently: true })!;
  paint(c, steps);
  const px = c.getImageData(0, 0, a.width, a.height).data;
  let l = a.width, t = a.height, r = -1, b = -1;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) if (px[(y * a.width + x) * 4 + 3] > 8) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
  if (r < 0) return null;
  // A single dot is not blown up to fill the card.
  const w = Math.max(r - l + 1, 160) + 16, h = Math.max(b - t + 1, 60) + 16, x = (l + r + 1 - w) / 2, y = (t + b + 1 - h) / 2;
  for (let k = Math.min(1600 / w, 640 / h, 5); k > 0.4; k *= 0.75) {
    const e = sheet(w * k, h * k), g = e.getContext('2d')!;
    g.setTransform(k, 0, 0, k, -x * k, -y * k); paint(g, steps);
    const blob = await new Promise<Blob | null>((ok) => e.toBlob(ok, 'image/png'));
    if (blob && blob.size <= MAX_PNG) return blob;
  }
  return null;
}
export const base64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(b); });

// ---------- the fonts of this device ----------
/** Those that look written, by the systems that come with them. A page may not ask for the list, but it can tell whether one is there. */
const KNOWN: [string, string][] = [
  ['Snell Roundhand', ''], ['Savoye LET', ''], ['Zapfino', ''], ['Apple Chancery', ''], ['SignPainter', ''], ['Bradley Hand', ''], ['Noteworthy', ''], ['Brush Script MT', ''], ['Party LET', ''], ['Marker Felt', ''], ['Chalkduster', ''],
  ['Segoe Script', ''], ['Ink Free', ''], ['Gabriola', ''], ['Lucida Handwriting', ''], ['Freestyle Script', ''], ['French Script MT', ''], ['Edwardian Script ITC', ''], ['Mistral', ''], ['Vladimir Script', ''], ['Segoe Print', ''],
  ['Xingkai SC', '行楷'], ['HanziPen SC', '翩翩体'], ['Hannotate SC', '手札体'], ['Kaiti SC', '楷体'], ['Libian SC', '隶变'], ['Baoli SC', '报隶'], ['Weibei SC', '魏碑'], ['Yuppy SC', '雅痞'], ['Wawati SC', '娃娃体'], ['LingWai SC', '凌慧体'],
  ['STXingkai', '华文行楷'], ['FZShuTi', '方正舒体'], ['FZYaoti', '方正姚体'], ['STXinwei', '华文新魏'], ['STLiti', '华文隶书'], ['LiSu', '隶书'], ['STCaiyun', '华文彩云'], ['STHupo', '华文琥珀'], ['STKaiti', '华文楷体'], ['KaiTi', '楷体'], ['YouYuan', '幼圆'],
  ['Dancing Script', ''], ['Caveat', ''], ['Pacifico', ''], ['Great Vibes', ''], ['Coming Soon', ''], ['LXGW WenKai', '霞鹜文楷'], ['Ma Shan Zheng', '马善政'],
];
export type Font = { font: string; name: string };
/** Which of these are installed. */
function there(names: string[]): boolean[] {
  const c = sheet(1, 1).getContext('2d')!, S = 'mmmWWWlli@&gjQ永', w = (f: string) => { c.font = f; return c.measureText(S).width; };
  const base = ['monospace', 'serif', 'sans-serif'], plain = base.map((b) => w(`72px ${b}`));
  return names.map((f) => base.some((b, i) => w(`72px "${f.replace(/["\\]/g, '')}", ${b}`) !== plain[i]));
}
export function fontsHere(): Font[] { const on = there(KNOWN.map(([f]) => f)); return KNOWN.filter((_, i) => on[i]).map(([font, zh]) => ({ font, name: zh || font })); }
/** One whose name somebody knows: no permission is needed for that. */
export const isHere = (name: string) => there([name])[0];
/** One in a file, for as long as this page is open. What is signed with it is kept as a picture. */
export async function fromFile(f: File): Promise<Font> {
  const font = `drip-file-${f.name.replace(/\.[^.]*$/, '').replace(/["\\]/g, '')}`;
  document.fonts.add(await new FontFace(font, await f.arrayBuffer()).load());
  return { font, name: font.slice(10) };
}
type Local = { family: string };
const ask = (globalThis as { queryLocalFonts?: () => Promise<Local[]> }).queryLocalFonts;
/** Chrome and Edge on a computer tell all of them, once allowed. */
export const canAsk = !!ask;
/** What stands in the way. The browser throws nothing when it is not allowed: it answers with an empty list. */
export async function fontsMay(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> { try { return (await navigator.permissions.query({ name: 'local-fonts' as PermissionName })).state; } catch { return 'unknown'; } }
export async function allFonts(): Promise<Font[]> { return [...new Set((await ask!.call(globalThis)).map((f) => f.family))].sort((a, b) => a.localeCompare(b)).map((font) => ({ font, name: font })); }

// ---------- the first signatures, kept as lines ----------
type Line = [number, number][];
export const isLines = (s: string) => /^\d/.test(s);
export const unpack = (s: string): Line[] => s.split(';').map((k) => k.split(' ').map((p) => p.split(',').map(Number) as [number, number]));
export function line(k: Line): string {
  const [a] = k, z = k[k.length - 1];
  let d = `M${a[0]} ${a[1]}`;
  for (let i = 1; i < k.length - 1; i++) d += `Q${k[i][0]} ${k[i][1]} ${(k[i][0] + k[i + 1][0]) / 2} ${(k[i][1] + k[i + 1][1]) / 2}`;
  return `${d}L${z[0]} ${z[1]}`;
}
export function frameOf(s: Line[]): string {
  const xs = s.flat().map((p) => p[0]), ys = s.flat().map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  const w = Math.max(...xs) - x, h = Math.max(...ys) - y, W = Math.max(w, 120), H = Math.max(h, 50);
  return `${x - (W - w) / 2 - 10} ${y - (H - h) / 2 - 10} ${W + 20} ${H + 20}`;
}
