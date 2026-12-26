import { t } from './i18n.svelte';
import numberJs from '../games/number.js?raw';
import numberPage from '../games/number.html?raw';
import breakJs from '../games/break.js?raw';
import breakPage from '../games/break.html?raw';
import guessJs from '../games/guess.js?raw';
export { default as PLAIN } from '../games/plain.html?raw';

export type Game = {
  about: string; page: string; open: boolean; hash: string; state: 'waiting' | 'running' | 'over'; people: number; given: string; /** A machine is there. */ up: boolean; why: string | null;
  source: string | null; seed: number[] | null; /** What last went wrong in the code: for the sender. */ wrong: string | null;
};
export const samples = () => [
  { id: 'number', name: t('读数淘汰'), about: t('每轮每人头上一个数，时间到**最小的出局**，活到最后的人拿走奖池。\n\n- 重掷：换一个数，两次\n- 交换：跟别人换，一次\n\n3 个人就开，中途进来的只能看。'), source: numberJs, page: numberPage, open: true },
  { id: 'break', name: t('弄炸我的代码'), about: t('我写了个函数，你来喂东西。第一个让它**报错或者死循环**的人拿走奖池。每人 5 次机会。'), source: breakJs, page: breakPage, open: true },
  { id: 'guess', name: t('猜数字'), about: t('1 到 1000 里猜一个数，我会告诉你大了还是小了。'), source: guessJs, page: '', open: false },
];
const HOOKS = ['onStart', 'onJoin', 'onOpen', 'onLeave', 'onAct', 'onTick', 'onEnd', 'onBoom'];
const safe = (s: string) => JSON.stringify(s).replaceAll('</', '<\\/').replaceAll('<!--', '<\\!--');
/** 试玩: a page that is the machine. The code runs in a worker of the browser's, with the same words around it (judge/game.js). */
export function machine(engine: string, source: string, pot: number): string {
  const seed = JSON.stringify([...crypto.getRandomValues(new Uint32Array(4))]);
  const before = `const __post=postMessage.bind(self),__later=setTimeout.bind(self);for(const k of ['setTimeout','setInterval','fetch','XMLHttpRequest','WebSocket','importScripts','indexedDB','caches','Worker','BroadcastChannel'])try{Object.defineProperty(self,k,{value:undefined})}catch{}\n${engine}\n;__game('["seed",${pot},${seed}]');`;
  const after = `\n;__hooks({${HOOKS.map((k) => `${k}:typeof ${k}==='function'?${k}:null`).join(',')}});__game('["start"]');__later(()=>__post(__take()));onmessage=(e)=>{__game(e.data);__later(()=>__post(__take()))};`;
  // Two scripts would not share their let and const, so it is one, and lines are counted back.
  const skip = before.split('\n').length;
  return `<script>const w=new Worker(URL.createObjectURL(new Blob([${safe(before)}+'\\n'+${safe(source)}+${safe(after)}])));let h;
const wait=()=>{clearTimeout(h);h=setTimeout(()=>{w.terminate();drip.send({dead:1})},1500)};wait();
w.onmessage=(e)=>{clearTimeout(h);drip.send({r:JSON.parse(e.data)})};w.onerror=(e)=>{clearTimeout(h);drip.send({bad:e.message+(e.lineno>${skip}?' ('+(e.lineno-${skip})+')':'')})};
drip.on=(e)=>{wait();w.postMessage(JSON.stringify(e))}<\/script>`;
}
