// Is it the database that is away, rather than a mistake of ours? Then the page says so, and when it is back if we know.
const GONE = new Set(['CONNECT_TIMEOUT', 'CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE']);
/** null: something else. `until`: when Hyperdrive's day begins again, as it says itself. */
export function downOf(e: unknown): { until: string | null } | null {
  const x = e as { code?: unknown; message?: unknown } | null, code = String(x?.code ?? ''), text = String(x?.message ?? '');
  if (/usage limit .*exceeded/i.test(text)) {
    const m = /renews at (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) UTC/.exec(text);
    return { until: m ? `${m[1]}T${m[2]}Z` : null };
  }
  // 08 connection, 28 our login, 53 too many of them, 57P shutting down, 58 Hyperdrive's own.
  return GONE.has(code) || /^(?:08...|28...|53...|57P..|58...)$/.test(code) || /failed to acquire a connection|connection attempt failed|^tls: |does not offer TLS|tenant or user not found|EAUTHQUERY|proxy request failed|Network connection lost/i.test(text) ? { until: null } : null;
}
