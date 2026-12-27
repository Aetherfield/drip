// Looks at the balance from an open Credit page, as that page does itself, and tells Drip.
// It presses nothing. When Cloudflare wants to look at the browser, the page is brought to the front and left alone to get
// through by itself; when Credit wants a login, its login page is brought to the front and waits for the 站长.
const CREDIT = 'https://credit.linux.do', DRIP = 'https://drip.abnt.it', OWNER = '468346';
const EVERY = 5; // minutes
const WAIT = 90_000, STEP = 5000;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(() => turn(false));
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onMessage.addListener((m, _from, answer) => { if (m === 'look') { turn(true).then(answer); return true; } });
// A Credit page has loaded: perhaps he has just logged in, or the check is over.
chrome.tabs.onUpdated.addListener(async (_id, change, tab) => {
  if (change.status !== 'complete' || !tab.url?.startsWith(CREDIT + '/') || atLogin(tab)) return;
  const { state, at = 0 } = await chrome.storage.local.get(['state', 'at']);
  if (state && state !== 'ok' && Date.now() - at > 3000) turn(false);
});
const atLogin = (tab) => new URL(tab.url).pathname.startsWith('/login');

async function start() {
  if (!(await chrome.alarms.get('look'))) await chrome.alarms.create('look', { periodInMinutes: EVERY, delayInMinutes: 1 });
  if (!(await chrome.storage.local.get('key')).key) chrome.runtime.openOptionsPage();
}

let going = null;
function turn(byHand) { return (going ??= go(byHand).finally(() => (going = null))); }
async function go(byHand) {
  const { key, state } = await chrome.storage.local.get(['key', 'state']);
  if (!key) return { state: 'nokey' };
  const said = await look(state, byHand), drip = await tell(key, said);
  const now = { ...said, at: Date.now(), drip, wait: null };
  await chrome.storage.local.set(now);
  await chrome.action.setBadgeText({ text: said.state === 'ok' && drip === 'ok' ? '' : '!' });
  return now;
}

/** The Credit page, once it has loaded. One that the browser put away is loaded again. */
async function page(until) {
  for (;;) {
    const tabs = await chrome.tabs.query({ url: CREDIT + '/*' }), tab = tabs.find((t) => t.status === 'complete' && !t.discarded);
    if (tab || Date.now() > until) return tab;
    if (!tabs.length) await chrome.tabs.create({ url: CREDIT + '/home', active: false });
    else if (tabs[0].discarded) await chrome.tabs.reload(tabs[0].id);
    await sleep(1500);
  }
}
async function front(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}
/** What is in the way is only told when waiting did not help. `was`: the state before; what was asked for then is not asked for again. */
async function look(was, byHand) {
  const until = Date.now() + WAIT;
  let said = { state: 'down' }, again = false, shown = false;
  for (;;) {
    const tab = await page(until);
    if (!tab) return said;
    if (atLogin(tab)) { if (was !== 'login' || byHand) await front(tab); return { state: 'login' }; }
    try {
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: read, args: [OWNER] });
      said = result ?? { state: 'down' };
    } catch {
      // The browser's own error page is there instead (started before the network was), or the page is just changing.
      said = { state: 'down' };
      if (!again) { again = true; await chrome.tabs.reload(tab.id).catch(() => {}); }
    }
    if (said.state === 'ok' || said.state === 'other') return said;
    if (said.state === 'login') {
      // Loaded once more, it goes to /login by itself, and that is where he logs in.
      if (was !== 'login' || byHand) { await chrome.tabs.update(tab.id, { url: CREDIT + '/login' }); await front(tab); }
      return said;
    }
    if (said.state === 'shield') {
      if (!shown) { shown = true; await chrome.storage.local.set({ wait: 'shield' }); await front(tab); }
      // The check only shows, and passes, on a page that is loaded; loaded over and over it would never come to its end.
      if (!again && was !== 'shield') { again = true; await chrome.tabs.reload(tab.id); }
    }
    if (Date.now() > until) return said;
    await sleep(STEP);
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
