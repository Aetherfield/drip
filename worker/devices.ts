// Where somebody is logged in. The cookie is signed, but it counts only while its device is not ended: so logging out
// ends it for good, copies included, and any device can end any other.
import { createHmac } from 'node:crypto';
import type { Sql } from 'postgres';

export const SESSION_DAYS = 30;
/** What the cookie says. `sid` is missing in cookies from before there were devices. */
export type Session = { uid: number; exp: number; sid?: string };
export type Seen = { browser: string; system: string; country: string | null; city: string | null };

/** "Chrome", "Windows": enough to know one's own. The rest of what a browser says about itself is not kept, nor is the IP. */
export function describe(ua: string): { browser: string; system: string } {
  const first = (of: [string, RegExp][]) => of.find(([, re]) => re.test(ua))?.[0] ?? '';
  return {
    browser: first([['微信', /MicroMessenger\//], ['QQ', /\bQQ\//], ['Edge', /\bEdg(?:e|A|iOS)?\//], ['Opera', /\bOPR\//], ['Samsung Internet', /SamsungBrowser\//], ['Firefox', /\b(?:Firefox|FxiOS)\//], ['Chrome', /\b(?:Chrome|CriOS)\//], ['Safari', /\bSafari\//]]),
    system: first([['iPhone', /iPhone/], ['iPad', /iPad/], ['Android', /Android/], ['ChromeOS', /CrOS/], ['Windows', /Windows/], ['Mac', /Macintosh/], ['Linux', /Linux/]]),
  };
}

export async function openDevice(sql: Sql, uid: number, s: Seen): Promise<string> {
  const id = crypto.randomUUID().replaceAll('-', '');
  await sql`insert into devices (id, user_id, browser, system, country, city, expires_at)
    values (${id}, ${uid}, ${s.browser}, ${s.system}, ${s.country}, ${s.city}, now() + make_interval(days => ${SESSION_DAYS}))`;
  return id;
}

export type Mark = { browser: string; fp: string; hw: string; net: string };
/** What promo.ts tells people apart by. */
export const markDevice = (sql: Sql, id: string, m: Mark) => sql`
  update devices set browser_id = ${m.browser}, fp = ${m.fp}, hw = ${m.hw}, net = ${m.net}
  where id = ${id} and (browser_id, fp, hw, net) is distinct from (${m.browser}, ${m.fp}, ${m.hw}, ${m.net})`;
/** A home or office: the first three numbers of an IPv4 address, the first four groups of an IPv6 one. Only its keyed hash is kept. */
export function netOf(secret: string, ip: string): string {
  let part = ip.split('.').slice(0, 3).join('.');
  if (ip.includes(':')) {
    const [a, b] = ip.toLowerCase().split('::'), x = a ? a.split(':') : [], y = b ? b.split(':') : [];
    part = [...x, ...(b === undefined ? [] : Array(Math.max(0, 8 - x.length - y.length)).fill('0')), ...y].slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
  }
  return createHmac('sha256', `net:${secret}`).update(part).digest('hex').slice(0, 32);
}

/** The device behind a cookie whose signature is good. null = it was ended. `stale`: worth writing down that it was here. */
export async function deviceOf(sql: Sql, s: Session, cookie: string, seen: () => Seen): Promise<{ id: string; stale: boolean } | null> {
  if (!Number.isSafeInteger(s.uid)) return null;
  // One from before: its own signature names it, so the same cookie is always the same device.
  const id = s.sid ?? `old_${cookie.split('.')[1].slice(0, 32)}`;
  for (let i = 0; i < 2; i++) {
    const [d] = await sql`select ended_at is null and expires_at > now() as ok, seen_at < now() - interval '1 minute' as stale from devices where id = ${id} and user_id = ${s.uid}`;
    if (d) return d.ok ? { id, stale: d.stale } : null;
    if (s.sid) return null;
    const x = seen();
    await sql`
      insert into devices (id, user_id, browser, system, country, city, created_at, expires_at)
      select ${id}, u.id, ${x.browser}, ${x.system}, ${x.country}, ${x.city}, t.exp - make_interval(days => ${SESSION_DAYS}), t.exp
      from users u, (select to_timestamp(${s.exp}::float8) as exp) t
      where u.id = ${s.uid} and (u.out_at is null or u.out_at < t.exp - make_interval(days => ${SESSION_DAYS}))
      on conflict do nothing`;
  }
  return null;
}
export async function touchDevice(sql: Sql, id: string, s: Seen) {
  await sql`update devices set seen_at = now(), browser = ${s.browser}, system = ${s.system}, country = ${s.country}, city = ${s.city} where id = ${id}`;
}

export type Device = { id: string; browser: string; system: string; country: string | null; city: string | null; created_at: Date; seen_at: Date; online: boolean; on: boolean; ended: Date | null };
/** Those logged in, then the last 20 that no longer are. */
export async function devicesOf(sql: Sql, uid: number): Promise<Device[]> {
  return sql<Device[]>`
    select * from (
      select id, browser, system, country, city, created_at, seen_at, seen_at > now() - interval '5 minutes' and ended_at is null as online,
        ended_at is null and expires_at > now() as on, case when ended_at is not null then ended_at when expires_at <= now() then expires_at end as ended,
        row_number() over (partition by ended_at is null and expires_at > now() order by coalesce(ended_at, seen_at) desc) as n
      from devices where user_id = ${uid}) d
    where n <= case when "on" then 100 else 20 end order by "on" desc, n`;
}
export async function endDevice(sql: Sql, uid: number, id: string): Promise<boolean> {
  return (await sql`update devices set ended_at = now() where id = ${id} and user_id = ${uid} and ended_at is null returning id`).length > 0;
}
/** All of them, or all but `keep`. */
export async function endDevices(sql: Sql, uid: number, keep: string | null) {
  await sql`
    with u as (update users set out_at = now() where id = ${uid})
    update devices set ended_at = now() where user_id = ${uid} and ended_at is null and expires_at > now() and id is distinct from ${keep}::text`;
}
/** Cron: what ended three months ago is nobody's business any more. */
export async function forgetDevices(sql: Sql) {
  await sql`delete from devices where expires_at < now() - interval '90 days' or ended_at < now() - interval '90 days'`;
}
