// Looks at the balance from an open Credit page, as that page does itself, and tells Drip.
// It never logs in and never answers a check: when Credit asks for either, it stops asking Credit
// until somebody has loaded the page again by hand, and only tells Drip what is in the way.
const CREDIT = 'https://credit.linux.do', DRIP = 'https://drip.abnt.it', OWNER = '468346';
const EVERY = 5; // minutes
const LEFT_ALONE = ['login', 'shield', 'other'];

chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(() => turn(false));
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onMessage.addListener((m, _from, answer) => { if (m === 'look') { turn(true).then(answer); return true; } });
// Somebody loaded a Credit page: perhaps he has just logged in.
chrome.tabs.onUpdated.addListener(async (_id, change, tab) => {
  if (change.status !== 'complete' || !tab.url?.startsWith(CREDIT + '/')) return;
  const { state, at = 0 } = await chrome.storage.local.get(['state', 'at']);
  if (LEFT_ALONE.includes(state) && Date.now() - at > 15_000) turn(true);
});

async function start() {
  if (!(await chrome.alarms.get('look'))) await chrome.alarms.create('look', { periodInMinutes: EVERY, delayInMinutes: 1 });
  if (!(await chrome.storage.local.get('key')).key) chrome.runtime.openOptionsPage();
}

let going = null;
function turn(byHand) { return (going ??= go(byHand).finally(() => (going = null))); }
async function go(byHand) {
  const { key, state } = await chrome.storage.local.get(['key', 'state']);
  if (!key) return { state: 'nokey' };
  let said = !byHand && LEFT_ALONE.includes(state) ? { state } : await look();
  const drip = await tell(key, said);
  const now = { ...said, at: Date.now(), drip };
  await chrome.storage.local.set(now);
  await chrome.action.setBadgeText({ text: said.state === 'ok' && drip === 'ok' ? '' : '!' });
  return now;
}

async function look() {
  const tabs = await chrome.tabs.query({ url: CREDIT + '/*' }), tab = tabs.find((t) => t.status === 'complete' && !t.discarded);
  // No page, or the browser put it away: get one, and look at it the next time.
  if (!tab) {
    if (!tabs.length) await chrome.tabs.create({ url: CREDIT + '/home', active: false });
    else if (tabs[0].discarded) await chrome.tabs.reload(tabs[0].id);
    return { state: 'down' };
  }
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: read, args: [OWNER] });
    return result ?? { state: 'down' };
  } catch {
    // The browser's own error page is there instead (started before the network was).
    await chrome.tabs.reload(tab.id);
    return { state: 'down' };
  }
}
/** Runs in the Credit page. */
async function read(owner) {
  try {
    const r = await fetch('/api/v1/oauth/user-info', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    if (r.headers.get('cf-mitigated') === 'challenge') return { state: 'shield' };
    if (r.status === 401) return { state: 'login' };
    if (!r.ok) return { state: 'down' };
    const me = (await r.json()).data;
    if (!me) return { state: 'login' };
    if (String(me.id) !== owner) return { state: 'other' };
    return { state: 'ok', available: String(me.available_balance), soon: String(me.pending_balance) };
  } catch { return { state: 'down' }; }
}

async function tell(key, said) {
  try {
    const r = await fetch(DRIP + '/api/purse', { method: 'POST', credentials: 'omit', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(said), signal: AbortSignal.timeout(20_000) });
    return r.ok ? 'ok' : r.status === 401 ? 'key' : 'down';
  } catch { return 'down'; }
}
