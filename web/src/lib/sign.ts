// A signature as it is kept: strokes parted by ";", each a run of "x,y" in whole steps on a sheet of 600 by 260.
// Only digits, so there is nothing in it but a line. The server checks the same (worker/cards.ts, SIGN).
export const SHEET = { w: 600, h: 260 }, MAX_SIGN = 6000;
export type Stroke = [number, number][];
export const pack = (s: Stroke[]) => s.map((k) => k.map(([x, y]) => `${x},${y}`).join(' ')).join(';');
export const unpack = (s: string): Stroke[] => s.split(';').map((k) => k.split(' ').map((p) => p.split(',').map(Number) as [number, number]));
/** Round through the middles, so that it does not show from where to where the pen was asked. */
export function line(k: Stroke): string {
  const [a] = k, z = k[k.length - 1];
  let d = `M${a[0]} ${a[1]}`;
  for (let i = 1; i < k.length - 1; i++) d += `Q${k[i][0]} ${k[i][1]} ${(k[i][0] + k[i + 1][0]) / 2} ${(k[i][1] + k[i + 1][1]) / 2}`;
  return `${d}L${z[0]} ${z[1]}`;
}
/** Just what is written, with a little room: a small signature fills its place as a big one does. */
export function frameOf(s: Stroke[]): string {
  const xs = s.flat().map((p) => p[0]), ys = s.flat().map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  const w = Math.max(...xs) - x, h = Math.max(...ys) - y, W = Math.max(w, 120), H = Math.max(h, 50);
  return `${x - (W - w) / 2 - 10} ${y - (H - h) / 2 - 10} ${W + 20} ${H + 20}`;
}
