const say = document.getElementById('say'), field = document.getElementById('key');
const STATE = { nokey: '还没填密钥', login: 'Credit 没登录。打开 credit.linux.do 登录，读取会自己接上', shield: 'Credit 弹了人机验证。打开 credit.linux.do 自己过一下', other: '登录的不是站长的号', down: 'Credit 还没打开或者打不开，过一分钟再试' };
const DRIP = { key: '。Drip 不认这个密钥，去后台换一个', down: '。但是没报上去，Drip 连不上' };
function show(s) {
  if (!s?.state) return;
  say.textContent = (s.state === 'ok' ? `可用 ${s.available}，未来 ${s.soon}` : STATE[s.state]) + (s.drip === 'ok' ? (s.state === 'ok' ? '。已经报给 Drip' : '') : DRIP[s.drip] ?? '') + (s.at ? `（${new Date(s.at).toLocaleTimeString()}）` : '');
}
chrome.storage.local.get(['key', 'state', 'available', 'soon', 'at', 'drip']).then((s) => { if (s.key) field.placeholder = '已经填过了，要换再填'; show(s.key ? s : { state: 'nokey' }); });
chrome.storage.onChanged.addListener(async () => show(await chrome.storage.local.get(['state', 'available', 'soon', 'at', 'drip'])));
document.querySelector('form').onsubmit = async (e) => {
  e.preventDefault();
  const k = field.value.trim();
  if (k && !/^drip_purse_[0-9a-f]{64}$/.test(k)) { say.textContent = '不是这个密钥，应该以 drip_purse_ 开头'; return; }
  if (k) await chrome.storage.local.set({ key: k });
  field.value = ''; say.textContent = '在读…';
  show(await chrome.runtime.sendMessage('look'));
};
