// The page a 判定器 brings along, in a frame. Either its HTML is with us: then it has no network, no storage and nothing of ours.
// Or it stands on a site of its own (meta.page): then it is that site's page, and gets to know somebody only if they say so.
// Both find `hb` (sdk.js), as pages written for lafish's site do, and through it hear of the 红包 and hand things in.
import SDK from './sdk.js?raw';

/** Transparent, and light or dark as the page around it, unless it paints itself. */
export const framed = (page: string, dark: boolean) => `<!doctype html><html style="color-scheme:${dark ? 'dark' : 'light'}"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html{height:auto}body{margin:0;font-family:system-ui,sans-serif;color:CanvasText}</style><script>${SDK.replaceAll('</', '<\\/')}</script>${page.replace(/<script[^>]*\ssrc=["'][^"']*\/sdk\/v1\.js["'][^>]*>\s*<\/script>/gi, '').replace(/^\s*<!doctype[^>]*>/i, '')}`;
export type Call = { hb: number; call: 'start' | 'mine' | 'submit' | 'fill' | 'login' | 'share' | 'identity'; args: unknown[] };
const box = () => { try { return localStorage; } catch { return null; } };
/** What somebody has said yes to, in this browser. */
export const said = (what: string) => box()?.getItem(`drip.yes.${what}`) === '1';
export const yes = (what: string) => { try { box()?.setItem(`drip.yes.${what}`, '1'); } catch {} };
