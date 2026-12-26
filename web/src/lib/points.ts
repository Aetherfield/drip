/** 三方积分. `step`: the smallest amount, in 0.01. `account`: whose key I have there, if I have one. */
export type Points = { id: string; name: string; unit: string; step: number; host: string; account: string | null };
/** What a packet says of them. */
export type About = { name: string; unit: string; step: number; host: string };
/** Cents in words: with as many decimals as they have. */
export const inPoints = (cents: number, step: number) => (cents / 100).toFixed(step % 100 === 0 ? 0 : step % 10 === 0 ? 1 : 2);
