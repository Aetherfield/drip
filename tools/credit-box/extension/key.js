const say = document.getElementById('say'), field = document.getElementById('key');
const STATE = { nokey: '还没填密钥', login: '等你在 Credit 那页登录，登好会自己接着读', shield: 'Cloudflare 的验证没自己过去。在 Credit 那页点一下，过了会自己接着读', other: '登录的不是站长的号', down: '等了一分半，Credit 还是打不开。5 分钟后再试' };
const DRIP = { key: '。Drip 不认这个密钥，去后台换一个', down: '。但是没报上去，Drip 连不上' };
function show(s) {
  if (s?.wait === 'shield') { say.textContent = 'Cloudflare 在验证，等它自己过去…'; return; }
  if (!s?.state) return;
  say.textContent = (s.state === 'ok' ? `可用 ${s.available}，未来 ${s.soon}` : STATE[s.state]) + (s.drip === 'ok' ? (s.state === 'ok' ? '。已经报给 Drip' : '') : DRIP[s.drip] ?? '') + (s.at ? `（${new Date(s.at).toLocaleTimeString()}）` : '');
}
chrome.storage.local.get(['key', 'state', 'available', 'soon', 'at', 'drip', 'wait']).then((s) => { if (s.key) field.placeholder = '已经填过了，要换再填'; show(s.key ? s : { state: 'nokey' }); });
chrome.storage.onChanged.addListener(async () => show(await chrome.storage.local.get(['state', 'available', 'soon', 'at', 'drip', 'wait'])));
document.querySelector('form').onsubmit = async (e) => {
  e.preventDefault();
  const k = field.value.trim();
  if (k && !/^drip_purse_[0-9a-f]{64}$/.test(k)) { say.textContent = '不是这个密钥，应该以 drip_purse_ 开头'; return; }
  if (k) await chrome.storage.local.set({ key: k });
  field.value = ''; say.textContent = '在读，Credit 没打开完的话会等它…';
  show(await chrome.runtime.sendMessage('look'));
};
