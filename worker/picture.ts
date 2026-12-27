// 内嵌图: a 红包 as a picture that says how it stands, for posts elsewhere. Drawn anew each time it is asked for.
/** As [data-cover] in web/src/app.css: the flap, what is behind it, and the coin when there is nothing more to open. */
const COLOURS: Record<string, [string, string, string]> = { red: ['#dc372b', '#b3241a', '#ee5145'], wine: ['#8f2439', '#6b1728', '#a8344b'], gold: ['#9f6512', '#74480a', '#b87a1c'], night: ['#244a7e', '#15305a', '#315d9a'], steel: ['#4a525b', '#2d3339', '#626c77'], rain: ['#1d2532', '#0a0e14', '#3a4557'] };
/** 彩雨: a few streaks behind the flap, each of one colour. */
const RAIN = [[430, -10, '#7fd0ff'], [476, 26, '#a99bff'], [566, -16, '#ffc3e1'], [606, 40, '#ffe3a8'], [588, 118, '#8ff0d0'], [622, 126, '#7fd0ff'], [420, 156, '#ffc3e1'], [250, -14, '#a99bff'], [356, -22, '#8ff0d0']].map(([x, y, c]) => `<path d="M${x} ${y}l-9 40" stroke="${c}" stroke-width="4" stroke-linecap="round" opacity=".55"/>`).join('');
const esc = (s: string) => s.replace(/[\0-\x1f\x7f\ufffe\uffff]/g, ' ').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** How wide it is about, in letters as wide as they are high. No font can be asked here. */
const wide = (c: string) => (/[\u1100-\u11ff\u2e80-\uffef]|[\u{1f000}-\u{3ffff}]/u.test(c) ? 1 : /[A-Z0-9@#%&mwMW]/.test(c) ? 0.64 : /[ .,:;!|'ijlI]/.test(c) ? 0.3 : 0.54);
export function lines(s: string, width: number, most: number): string[] {
  const out: string[] = ['']; let at = 0;
  const all = [...s];
  for (const [i, c] of all.entries()) {
    const w = wide(c);
    if (at + w > width) {
      if (out.length === most) { out[most - 1] = `${[...out[most - 1]].slice(0, -1).join('')}…`; return out; }
      // Not in the middle of a word, if the word is not longer than the line.
      const last = out[out.length - 1], cut = /[\w]/.test(c) && /[\w]/.test(all[i - 1] ?? '') ? last.lastIndexOf(' ') : -1, rest = cut > 0 ? last.slice(cut + 1) : '';
      if (rest) out[out.length - 1] = last.slice(0, cut);
      out.push(rest); at = [...rest].reduce((n, x) => n + wide(x), 0);
      if (c === ' ' && !rest) continue;
    }
    out[out.length - 1] += c; at += w;
  }
  return out;
}
const DROP = 'M12 2.2c-.4 0-.8.2-1 .5C8.600 5.900 5 10.900 5 14.600a7 7 0 0 0 14 0c0-3.700-3.600-8.700-6-11.900-.200-.300-.600-.500-1-.500z';

/** Discourse takes every <image> out of an SVG that it copies, so the first letter always stands behind the face; unless that is
 *  not solid, as the letter would show through. */
const seeThrough = (face: string) => !face.startsWith('data:image/jpeg') && !(face.startsWith('data:image/png') && [0, 2].includes(Buffer.from(face.slice(22, 62), 'base64')[25]));

export type Shown = { title: string; kind: string; cover: string; currency: string; unit: string | null; sender: string; /** As data:, or null. */ face: string | null; amount: string; password: boolean; count: number; left: number; pool: string | null; openAt: Date; expiresAt: Date; over: boolean };
const width = (s: string, px: number) => [...s].reduce((n, c) => n + wide(c), 0) * px;
const text = (x: number, y: number, px: number, s: string, more = '') => `<text x="${x}" y="${y}" font-size="${px}" ${more}>${esc(s)}</text>`;
/** 横着的信封: the flap closes to the right, and the coin on it says what can be done. 640 wide, read at half of that on a phone. */
export function picture(p: Shown, now = Date.now()): string {
  const day = (d: Date) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', ...(+d - now < 72000_000 ? {} : { month: 'numeric', day: 'numeric' }), hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  const share = p.kind === 'lucky' || p.kind === 'equal', early = +p.openAt > now, gone = !p.over && share && p.left === 0, done = p.over || gone;
  const say = p.over ? '结束了' : gone ? '抢完了' : early ? `${day(p.openAt)} 开抢` : p.kind === 'riddle' ? `还剩 ${p.pool}` : p.kind === 'code' ? `前 ${p.count} 名分` : `还剩 ${p.left} 份`;
  const coin = p.over ? '完' : gone ? '空' : early ? '等' : p.kind === 'riddle' ? '玩' : p.kind === 'code' ? '赛' : p.password ? '令' : '拆', what = p.kind === 'riddle' ? '判定器红包' : p.kind === 'code' ? '比赛' : '红包';
  const [c, deep, light] = COLOURS[p.cover] ?? COLOURS.red, unit = p.currency === 'drip' ? '' : p.currency === 'ldc' ? 'LDC' : p.unit ?? '', big = width(p.title, 42) <= 400, rows = big ? [p.title] : lines(p.title, 400 / 34, 2), at = 32 + width(p.amount, 40);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="260" viewBox="0 0 640 260" role="img" aria-label="${esc(`${p.sender} 的${what}：${p.title}，${p.amount} ${unit || '雨额'}，${say}`)}" font-family="system-ui,-apple-system,'PingFang SC','Noto Sans CJK SC','Microsoft YaHei',sans-serif" fill="#fff">
<clipPath id="a"><rect width="640" height="260" rx="30"/></clipPath><clipPath id="b"><circle cx="54" cy="54" r="22"/></clipPath>
<g clip-path="url(#a)"><rect width="640" height="260" fill="${deep}"/><path d="M-30 -60H380C462 10 494 60 494 112S462 214 380 284H-30Z" fill="${c}"/>${p.cover === 'rain' ? RAIN : ''}</g>
${`<circle cx="54" cy="54" r="22" fill="${light}"/>${p.face && seeThrough(p.face) ? '' : text(54, 62, 22, ([...p.sender][0] ?? '').toUpperCase(), 'text-anchor="middle" font-weight="700"')}`}${p.face ? `<image href="${p.face}" x="32" y="32" width="44" height="44" clip-path="url(#b)"/>` : ''}
${text(88, 63, 25, lines(`${p.sender} 的${what}`, 330 / 25, 1)[0], 'opacity=".9"')}
${rows.map((s, i) => text(32, (rows.length === 1 ? 142 : 122) + i * 43, big ? 42 : 34, s, 'font-weight="700"')).join('')}
${text(32, 226, 40, p.amount, 'font-weight="700"')}${unit ? text(Math.round(at + 14), 226, 20, unit, 'font-weight="600" opacity=".8"') : `<path transform="translate(${Math.round(at + 8)} 196) scale(1.43)" d="${DROP}"/>`}
<circle cx="506" cy="106" r="56" fill="${done ? light : '#f6d594'}"/>${text(506, 125, 52, coin, `text-anchor="middle" font-weight="700"${done ? '' : ' fill="#7a3d08"'}`)}
${text(612, 226, 27, say, 'text-anchor="end" font-weight="700"')}
</svg>`;
}
