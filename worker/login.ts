// The password of the Site's own database login. Nobody ever types or sees it: it follows from SESSION_SECRET.
const bytes = (s: string) => new TextEncoder().encode(s);
async function hmac(key: Uint8Array, text: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, bytes(text)));
}
const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
export const dbPassword = async (secret: string) => [...await hmac(bytes(secret), 'drip database login')].map((x) => x.toString(16).padStart(2, '0')).join('');
/** What Postgres stores instead of a password (RFC 5803). It can check one with this, but nobody can log in with it. */
export async function verifierOf(secret: string): Promise<string> {
  const salt = (await hmac(bytes(secret), 'drip database salt')).slice(0, 16), rounds = 4096;
  const k = await crypto.subtle.importKey('raw', bytes(await dbPassword(secret)), 'PBKDF2', false, ['deriveBits']);
  const salted = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, k, 256));
  const stored = new Uint8Array(await crypto.subtle.digest('SHA-256', await hmac(salted, 'Client Key') as BufferSource));
  return `SCRAM-SHA-256$${rounds}:${base64(salt)}$${base64(stored)}:${base64(await hmac(salted, 'Server Key'))}`;
}
