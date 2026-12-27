// 拼手气 that anybody can work out again. Every batch of shares comes from one seed. Its seal is public from the moment the
// shares exist, and the seed follows once nobody can take any of them, so the amounts and their order cannot have been
// changed in between. The page runs this same file (web/src/lib/Proof.svelte). What it does not show: that the 站长 has not
// looked at the seed before, or thrown some away.
import { split, type Rule } from './money.ts';

export type Draw = { packet: string; n: number; total: number; count: number; step: number; rule: Rule };
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

export const newSeed = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const sealOf = async (packet: string, n: number, seed: string) => hex(await sha(`drip/seal/v1\n${packet}\n${n}\n${seed}`));

class Short extends Error {}
/** The numbers of a seed: SHA-256 of it and 0, 1, 2 …, each read as eight 32-bit numbers, high byte first. */
async function numbers(packet: string, n: number, seed: string, blocks: number): Promise<Uint32Array> {
  const all = await Promise.all(Array.from({ length: blocks }, (_, i) => sha(`drip/lucky/v1\n${packet}\n${n}\n${seed}\n${i}`))), out = new Uint32Array(blocks * 8);
  all.forEach((b, i) => { const v = new DataView(b.buffer); for (let k = 0; k < 8; k++) out[i * 8 + k] = v.getUint32(k * 4); });
  return out;
}
export async function drawn(d: Draw, seed: string): Promise<number[]> {
  // More than are ever used, but for a run of bad luck: then again with twice as many.
  for (let blocks = Math.ceil(d.count / 2) + 8; ; blocks *= 2) {
    const xs = await numbers(d.packet, d.n, seed, blocks);
    let at = 0;
    const next = () => { if (at >= xs.length) throw new Short(); return xs[at++]; };
    try { return split(d.total / d.step, d.count, 'lucky', d.rule, next).map((x) => x * d.step); } catch (e) { if (!(e instanceof Short)) throw e; }
  }
}
/** New shares, with what the table `draws` keeps of them. */
export async function draw(d: Draw): Promise<{ amounts: number[]; seed: string; seal: string }> {
  const seed = newSeed();
  return { amounts: await drawn(d, seed), seed, seal: await sealOf(d.packet, d.n, seed) };
}
