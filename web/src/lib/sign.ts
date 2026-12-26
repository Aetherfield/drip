// A signature: strokes and typed pieces on one sheet, in the order they came, and the picture made of them.
// The sheet is 1000 by 400 whatever the screen is, so turning the phone half way changes nothing.
export const SHEET = { w: 1000, h: 400 }, INK = '#16213a', PEN = 9;
/** x, y, and how wide the ink is there. */
export type Dot = [number, number, number];
export type Step = { dots: Dot[] } | { text: string; font: string };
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

/** The typed pieces stand in one line, each in its own font, as large as fits. */
function words(c: CanvasRenderingContext2D, list: { text: string; font: string }[]) {
  if (!list.length) return;
  const B = 100, M = list.map((p) => { c.font = face(p.font, B); return c.measureText(p.text); });
  // Script letters reach out of their own width.
  const left = Math.max(0, M[0].actualBoundingBoxLeft), last = M[M.length - 1], wide = left + M.reduce((s, m) => s + m.width, 0) + Math.max(0, last.actualBoundingBoxRight - last.width);
  const up = Math.max(...M.map((m) => m.actualBoundingBoxAscent)), low = Math.max(...M.map((m) => m.actualBoundingBoxDescent));
  const k = Math.min((SHEET.w - 80) / Math.max(1, wide), (SHEET.h - 60) / Math.max(1, up + low), 2.4), y = SHEET.h / 2 + ((up - low) / 2) * k;
  let x = (SHEET.w - wide * k) / 2 + left * k;
  list.forEach((p, i) => { c.font = face(p.font, B * k); c.fillText(p.text, x, y); x += M[i].width * k; });
}

export function paint(c: CanvasRenderingContext2D, steps: Step[]) {
  c.strokeStyle = c.fillStyle = INK; c.lineCap = c.lineJoin = 'round'; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  words(c, steps.filter((s): s is { text: string; font: string } => 'text' in s && !!s.text.trim()));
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
export function fontsHere(): Font[] {
  const c = sheet(1, 1).getContext('2d')!, S = 'mmmWWWlli@&gjQ', w = (f: string) => { c.font = f; return c.measureText(S).width; };
  const base = ['monospace', 'serif', 'sans-serif'], plain = base.map((b) => w(`72px ${b}`));
  return KNOWN.filter(([f]) => base.some((b, i) => w(`72px "${f}", ${b}`) !== plain[i])).map(([font, zh]) => ({ font, name: zh || font }));
}
type Local = { family: string };
const ask = (globalThis as { queryLocalFonts?: () => Promise<Local[]> }).queryLocalFonts;
/** Chrome and Edge on a computer tell all of them, once allowed. */
export const canAsk = !!ask;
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
