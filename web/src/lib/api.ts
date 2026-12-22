export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init?.method ?? (init?.body ? 'POST' : 'GET'),
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'server');
  return data as T;
}

export type Me = { user: { id: number; username: string; name: string | null; avatar: string | null } | null; balance?: string; canMint?: boolean; isAdmin?: boolean };
export type Packet = {
  code: string; kind: 'lucky' | 'equal'; title: string; total: string; count: number; left: number;
  openAt: string; expiresAt: string; over: boolean; hasPassword: boolean;
  sender: { username: string; name: string | null; avatar: string | null };
  mine: string | null;
  takers: { username: string; avatar: string | null; amount: string; at: string }[];
};
export type SquareItem = { code: string; kind: 'lucky' | 'equal'; title: string; total: string; count: number; left: number; openAt: string; sender: string };

export function loginUrl(back = location.pathname) {
  return `/api/auth/login?back=${encodeURIComponent(back)}`;
}

/** LINUX DO avatar templates look like /user_avatar/.../{size}/x.png */
export function avatar(url: string | null, size = 96) {
  if (!url) return null;
  const u = url.replace('{size}', String(size));
  return u.startsWith('http') ? u : `https://linux.do${u}`;
}
