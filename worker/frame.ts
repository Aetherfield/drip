// The page that a game brings along runs in here: a frame in a frame. The outer one is ours. It has no origin of its own, so
// no cookies and no storage, and its policy, which the inner one inherits, lets nothing in or out of the network. The game's
// page can only talk to us, and we pass it on.
const BRIDGE = `<script>(()=>{for(const k of ['RTCPeerConnection','webkitRTCPeerConnection','WebTransport'])try{Object.defineProperty(window,k,{value:undefined})}catch{};let f=null,q=[];const up=(m)=>parent.postMessage(m,'*');
window.drip={me:null,pot:null,send(d){up({send:d===undefined?null:d})},height(n){up({height:Number(n)})},get on(){return f},set on(g){f=g;if(typeof g==='function')for(const d of q.splice(0))g(d)}};
addEventListener('message',(e)=>{if(e.source!==parent)return;const m=e.data;if(m.me)drip.me=m.me;if('pot'in m)drip.pot=m.pot;if('d'in m)typeof f==='function'?f(m.d):q.push(m.d)});
addEventListener('error',(e)=>up({error:(e.message||'error')+(e.lineno?' ('+e.lineno+')':'')}));up({ready:1})})()</script>`;
const PAGE = `<!doctype html><meta charset="utf-8"><title>game</title><style>html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style><script>
let inner=null,wait=[];
addEventListener('message',(e)=>{
  if(e.source===parent){
    if(typeof e.data.page==='string'){wait=[];inner?.remove();inner=document.createElement('iframe');inner.sandbox='allow-scripts allow-forms allow-pointer-lock';inner.srcdoc=${JSON.stringify(BRIDGE).replaceAll('</', '<\\/')}+e.data.page;document.body.append(inner);inner.ok=false}
    else if(inner?.ok)inner.contentWindow.postMessage(e.data,'*');else wait.push(e.data)
  }else if(inner&&e.source===inner.contentWindow){
    if(e.data.ready){inner.ok=true;for(const m of wait.splice(0))inner.contentWindow.postMessage(m,'*')}
    parent.postMessage(e.data,'*')
  }
});
parent.postMessage({frame:1},'*');
</script><body></body>`;
export const frame = () => new Response(PAGE, { headers: {
  'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'public, max-age=300',
  'Content-Security-Policy': "sandbox allow-scripts allow-forms allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), clipboard-read=(), clipboard-write=()',
} });
