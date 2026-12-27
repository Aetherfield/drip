# Drip

给 [LINUX DO](https://linux.do) 佬友用的红包站：<https://drip.abnt.it>。余额叫「雨额」，1💧 = 1 LDC。

- 前端：Svelte 5 + Vite，纯静态，`web/`
- 后端：Cloudflare Worker（Hono），`worker/`
- 数据库：Postgres（Supabase），`db/migrations/`
- 整个站跑在一个 Durable Object 里（`worker/site.ts`）：到数据库的几条连接一直开着，大家看的同一样东西几秒内只查一次（`worker/memo.ts`），谁改了谁负责作废
- 数据库平时走 Hyperdrive，它连不上或当天额度用完就换到自己的备用连接，页面上会写「降级运行中」，恢复了自己换回来（`worker/lines.ts`）
- 备用连接的 TLS 是自己做的（`worker/tls.ts`、`tls/`）：Workers 只认公共 CA，Supabase 用自家的，所以把 rustls 编成 wasm，只信 Supabase 的两张根证书
- 实时：每个红包一个 Durable Object，WebSocket 推剩余份数，页面不轮询

## 钱怎么动

金额一律存整数分。所有改余额的操作都在 `worker/core.ts`，每个操作是一条 SQL：

- **发红包**：扣余额（余额不够就什么都不发生）→ 建红包 → 一次性把每一份金额切好写进 `shares` → 记流水
- **抢红包**：`FOR UPDATE SKIP LOCKED` 拿一份空的 → 记到抢的人名下 → 加余额 → 记流水。同一个人同时点两次，第二次撞唯一索引失败
- **过期退回**：cron 每 10 分钟把过期红包剩下的份数退给发红包的人
- **转入**：按 Credit 实际到账算，付 100、费率 12% 就加 88。回调验签，并且只入账一次
- **转出**：先扣雨额再请求 Credit。没得到明确答复就挂着，cron 去查单：查到付了就完成，确认没有这笔单才退回
- **争议**：cron 盯着 15 天内的转入。订单不再是「已付」就按原价扣回（Credit 退款也是按原价从商户扣），不够扣的记欠款并冻结发红包和转出；撤销争议会自动还原
- **LDC 红包**：发的人填自己的 Credit 应用，抢到就从他的号直接付，不碰雨额、钱包和流水，记在 `payouts`
  - 每份一个固定单号，Credit 对同一个单号只认一次，重试不会付两遍
  - 发的人付不出（余额、限额、密钥）：这份留着，红包暂停，约每半小时重试，最多 14 天
  - 抢的人没有 Credit 账号：这份放回去给别人抢
  - 密钥加密存库，红包结束并付清后，红包里的那份副本会清掉
- **拼手气**：二倍均值 / 均值 ±x% / 随机切，在 `worker/money.ts`，发红包页的例子跑的是同一份代码。切完会打乱，先抢后抢期望一样
- **金额能自己核对**（`worker/draw.ts`、`Proof.svelte`）：每批份从一个种子算出来，发出时公开封存值 `SHA-256(drip/seal/v1、红包编号、批次、种子，各占一行)`，这批没人能再抢时公开种子，页面用同一份代码重算。能证明金额和先后没改过；证明不了站长没提前看过种子，也证明不了他没挑过种子
- **排行榜**（`/rank`、`worker/rank.ts`）：发得最多、抢得最多，7 天或全部。只算真被别人抢走的，加注算加的人，LDC 等 Credit 确认了才算，三方积分不算。每个人能把自己的名字藏起来
- **转入的争议**（`worker/trace.ts`）：付款人在 Credit 争议一笔转入，先从他自己的余额扣，不够的记为欠款
  - 他已经转走的，顺着流水找到现在在谁手里，那部分冻结：不能发红包、付款、转出。收款人会看到原因和相关订单
  - 争议前，被争议的雨额算最先花出去；红包按各人抢到的比例分。冻结后花的都算自己的
  - 冻结不落库，每次要花雨额时现算。付款人还清、撤销争议、站长在 Credit 拒绝争议，或在后台放行，就解开
  - 站长在 Credit 拒绝争议后要在后台点一下：Credit 查单不会再变回已付款，程序看不出来
- **收款的争议**（`worker/open.ts`）：规则同 Credit。买家付款后 7 天内可以发起，卖家退款或拒绝，7 天没处理自动退款；期间那笔在卖家钱包里冻结
- **私信**（`worker/letters.ts`）：登录时 LINUX DO Connect 会给一个隐私邮箱，往那里发信就变成一条社区私信。「有新红包私信我」也走这里：一次，发红包时就开始叫，每 21 秒一封，一天最多 20 封，要紧的先发；只叫公开、不要口令、还剩 10 份以上、平均每份 0.10 以上的普通红包
  - 发件人是站长的 `名字@linux.do`，`MAIL_FROM` 写在 `wrangler.jsonc`，`MAIL_TOKEN` 是机密（webmail.linux.do 的认证令牌），少一个就不发
  - 社区邮箱 24 小时最多 50 封，这里用到 45；两封隔 21 秒，太近社区会丢。站长不能给自己发
  - 只发争议、冻结、争议结果、LDC 红包暂停，同一件事一封。不带别的用户写的内容
- **接入**（`worker/open.ts`）：人与人之间的每一笔记在 `transfers`，两边流水都指向它
  - **密钥**：实现 lafish 红包站的三方积分协议第一版，接口地址 `https://drip.abnt.it/api/hb`。库里只存哈希；可设每日上限；同一账号的同一单号只转一次
  - **收款应用**：形状同 LINUX DO Credit 的易支付，`/epay/pay/submit.php`、`/epay/api.php`（查单、全额退款），通知失败会重试 5 次。不收手续费
  - **收银台**（`worker/cashier.ts`、`/pay/:id`）：买家自己选。付雨额；付 LDC，直接进卖家自己的 Credit 应用，Drip 只带路和传通知，不用登录；或者先把缺的那点用 LDC 换成雨额，到账自动付。同一单付重了，多出来的 LDC 自动退
  - **取消**：没付的单，拿着付款链接就能取消（`cancelled_at`），订单过期前能反悔，商家用同一个单号重新下单也会恢复。取消前会先问一遍 Credit；取消后才到的 LDC 仍算付好
  - **new-api**：`web/public/new-api.sh` 给它的源码加一个 `drip` 付款方式，跟原来的易支付并排，能撤。v0.8.6.0 到 v1.0.0-rc.53 每个版本都试过打上和撤掉
- **比代码**（`worker/contest.ts`）：红包的每一份就是一个名次的奖金，截止后按榜发，没人拿的名次退给发的人。现在原生跑，见「判定器和比代码」
- **判题机更新**：`npm run build` 生成 `judge/version.json`（`tools/judge-version.ts`），后台「判题」里点「更新」，机器自己下载、核对、自检，不行就退回（`web/public/judge/update.py`）。改了给机器跑的东西，就在 `web/public/judge/news.txt` 第一行写一句；改了 `judge.sh` 里的系统部分，把 `SETUP` 加一，后台会提示重跑命令
  - 程序由站长自己的机器判（`web/public/judge/`），它只报「过了几个、多少条指令」，名次和钱都在 Worker 里算
  - 装一台：Ubuntu 24.04 上 `curl -fsSL https://drip.abnt.it/judge.sh | sudo sh`，再到后台「判题」对四位数点允许。再跑一遍是更新，`| sudo sh -s remove` 是卸载
  - 旧的比代码（`native=false`）：每份代码编译成 WebAssembly，在一次性的 systemd 沙箱里跑：没网、看不到密钥、只读系统、限内存和时间。指令数每次跑都一样
  - `judge/build.sh` 重新编 `js.wasm`，`judge/try.py` 是一组捣乱的程序
- 任何时候，每个钱包的余额 = 它所有流水之和

转入转出在 `/admin` 的「商户」里配置，密钥用 `SESSION_SECRET` 派生的密钥加密存库，所以换了 `SESSION_SECRET` 要重新填一次。只要还开着 `ALLOW_MINT` 或账上有测试雨额，这两个开关就打不开。

## 卡、邀请、管理员

- **卡**：每人一张，12 位卡号，别人能照着转账。CVV 6 位，系统随机生成，加密存库，第一次点开才有，换新的旧的就作废
- **签名**（`SignPad.svelte`、`sign.ts`）：手写或打字，在浏览器里画成透明底的 PNG（最宽 1600，最大 256 KB），存在 `signs`，只给本人看，付款不认。手写笔有压感就用压感，手指和鼠标按快慢变粗细；手机竖着拿时画板转 90 度。打字只用这台设备上有的字体，别的设备看到的是图，所以不缺字体。最早按笔画存的（`cards.sign`）照样显示，重签后就换成图
- **用卡付**：付款页没登录时，用户名（或卡号）加 CVV 就能付。单笔最多 20 雨额，一天最多 50。同一张卡错 5 次停 1 小时；同一个网络一小时最多错 10 次，全站一小时最多错 100 次（后两个只在内存里数）
- **邀请**：Pro 能带 3 个 Pro，Max 能带 10 个 Pro 和 2 个 Max，管理员不限。没用掉的名额，邀请结束后退回。退回普通版随时可以，以后还能自己开回来
- **管理员**：站长写在 `ADMIN_IDS` 里，谁也移不掉。其他管理员靠指定到人的邀请，权限和站长一样，做的每一步先记进 `admin_log` 再执行。Max 不等于管理员
- **用户脚本**（`web/public/drip-credit.user.js`）：站长在 Credit 上看自己能花多少。密钥在后台「商户」里生成，只能读 `/api/spare`
- **余额容器**（`tools/credit-box`）：站长家里一直登录着 Credit 的浏览器，每 5 分钟把余额报到 `/api/purse`。不够留，或者读不到了，私信站长。密钥只能报余额

## 判定器和比代码

**判定器**是一份 `judge.js`，决定谁能拿、拿多少。写一次，谁都能拿去发红包。写法就是 [lafish 红包站](https://github.com/LeUKi/hb/blob/main/kit/AGENTS.md)的代码协议第五版，那边的判定器基本能直接搬过来；自己带网页的，把 SDK 换成 `https://drip.abnt.it/sdk/v1.js`，后端验令牌时把 `iss` 换成 `https://drip.abnt.it`。

- **写**（`/judges/new`）：代码加 `tests.json`，测试全过才能存，每存一次是一个新版本。可以带一个自己的页面，页面里有 `hb`（`web/src/lib/sdk.js`、`frame.ts`）
- **用 Python 写**：存成 `judge.py`，写法一样，返回字典。随机数、金额、`fetch()` 都由 `box.mjs` 那边算，两种语言结果一致；`random` 和 `time.time()` 也接上了（`judge/hb/box.py`）
- **发**（`/send`）：挑一个判定器，填奖池和变量。`check()`、`explain()` 边填边算，`setup()` 在塞进红包前跑。红包一直用发的时候那一版
- **变量**：默认「展示」；`revealAtEnd: true` 是「结束后展示」，先公布封存值；`reveal: "never"` 是「秘密」，只有发的人看得到，这个是 Drip 加的
- **交代码**：`export const drip = { takes: "code" }`，交的程序先跑一遍，`submission.output` 是它打印的。这个也是 Drip 加的
- **钱**（`worker/riddle.ts`、`core.ts` 的 `settlePlayers`）：代码只说加减多少、什么时候结算，钱在 Worker 里动。每人攒着的加起来不会超过奖池，结算只有一次，红包结束时一起结。发的人自己玩不给钱，写判定器的人不能领别人用它发的
- **广场**（`/judges`）：列发过红包的。上广场的代码必须公开。站长能放进精选、能下架
- **快在哪**：同一个红包只能一个接一个判，所以省的是中间的等待。判题机留着跟 Drip 的连接；提前开好一个箱子，Node 和运行时都加载好，等题来（`run.py` 的 `Early`，每个箱子仍然只判一次，90 秒换新）；`/api/judge/did` 的回话里带着下一道题。机器每次报上手里有哪些（`have`），半路丢了的 15 秒后重新给
- **联网**（`worker/net.ts`）：`network` 列地址，判定时 `fetch()`。箱子里没网，请求经判题机交给 Worker，由 Worker 核对地址、数次数（每次判定 3 个）、加上发红包的人的密钥和 `X-Hb-Token`，再发出去。判题机看不到密钥。密钥加密存库，红包结束就删。联网的判定有单独的两只手，慢的网站拖不住别人
- **附带网页**（`Attached.svelte`、`page.svelte.ts`、`worker/page.ts`，接入写在 [docs/page.md](docs/page.md)）：所有红包都能带，判定器自带的（`meta.page` 或存在这里的 HTML）替发的人填好。电脑是第二扇窗，能拖、全屏、收成一条；手机是底部抽屉。切去别的页面它还在跑，关了才停。第一次打开某个网站要点「打开」，因为那边会看到 IP。`hb.identity()` 和替人提交要本人点允许。令牌是 ES256，10 分钟，公钥在 `/api/page-identity/keys`，由 `SESSION_SECRET` 派生；判定器红包的信息在 `/api/hongbao/<code>`
- **加注**（`worker/raise.ts`）：每种红包都能加。拼手气和均分是往后面多加几份，原来的份不动，抢完了也能加；比代码是每个名次按比例变多；判定器是奖池变大，要它的代码写了 `meta.raise`。发的人随时能加，「大家都能加注」开着谁都能加。LDC 和三方积分是从发的人自己的账户付，所以只有他自己能加。每次至少 1，每人 10 次，一个红包 100 次、最多 1000 份。没发完的都归发的人。争议追踪按各人放进去的比例算
- **链接参数**：代码写 `player.param`，他分享的链接就带 `?p=`，别人从那里进来交的 `submission.param` 就是它

**三方积分**（`worker/points.ts`）：别的网站的积分，普通红包和写了 `meta.points` 的判定器能用。协议是 lafish 那套第一版。站长在后台「三方积分」里加，真跑一遍接口测试才能开。发的人填自己在那边的密钥，抢到或结算时从他的账户直接转，走的是 LDC 红包那条路（`payouts`、同一单号、重试）。对方没有账户：普通红包放回去，判定器赢的留着，开好账户再领

**内嵌图**（`worker/picture.ts`）：`/r/<code>.svg`，贴在帖子里显示还剩多少，最多缓存 1 分钟。红包页「贴到帖子里」复制的是 `<picture><source srcset>`：用 `![]()` 的话，Discourse 会存一份自己的，数字不再变，头像也会被删掉

**判题机的 root 终端**（`judge/root.py`、`worker/shell.ts`）：默认没有，装的时候带 `--allow-root-rce` 才开，`--no-root-rce` 关掉。站长在后台「判题」里跑命令，命令在浏览器里用机器生成的钥匙签名（HMAC），机器核对了才执行，每条只认一次、10 分钟内有效。钥匙在 `/etc/drip-judge/root-key`，Drip 不知道；谁有它又能用站长账号，谁就是那台机器的 root

**比代码**：原生跑 C、C++、Rust、JS、Python。按谁先做出来排，之前每错一次多算 20 分钟（编译不过不算），或者比代码长短。

**在哪跑**：判题机的 `run.py`，每次一个新箱子。systemd 那层没网、独立用户、看不到钥匙；`run.py` 再禁掉起进程、开连接、建文件、读别的进程的内存。`judge/hb/` 是 lafish 的运行时（MIT），一个字没改，Drip 的入口是里面的 `box.mjs`。判题机要重跑一次 `judge.sh`（`SETUP=2`）才认得这些。

**功能开关**（`worker/flags.ts`）：新功能先给 Max，再给 Pro，再给所有人。现在写判定器和比代码给 Max，用判定器发给 Pro，在后台「功能」里改，不用部署。

## API

个人令牌能让自己的程序看、领、发红包，见 [docs/api.md](docs/api.md)。

## UI 预览

[drip.abnt.it/ui](https://drip.abnt.it/ui) 不用登录就能看到每个页面的每种状态。框里跑的是真页面，数据来自 `web/src/demo/world.ts`。加了新状态，就在 `web/src/demo/scenes.ts` 里添一行。

## 本地跑

```sh
npm install
createdb drip_dev && cat db/migrations/*.sql | psql drip_dev
cp .dev.vars.example .dev.vars   # 填 SESSION_SECRET 等；DB_HOST 留空就连本机的库
npx wrangler dev                  # API + 静态文件，8787
npm run dev                       # 前端热更新，5173，/api 代理到 8787
```

测试（要一个空库，会清空 public schema）：

```sh
DATABASE_URL=postgres://localhost/drip_test npm test
```

## 部署

1. 建 Postgres，跑 `db/migrations/*.sql`
2. 建一个登录用的角色：`create role drip_direct login bypassrls in role drip_app`，把 `wrangler.jsonc` 里的 `DB_HOST`、`DB_USER` 换成自己的（Supabase 的 session pooler，5432）。密码不用想：部署后站点从 `SESSION_SECRET` 算出来，连不上时会在日志里写出要执行的那句 `alter role`。换了 `SESSION_SECRET` 要再执行一次
3. 在 LINUX DO Connect 建应用，回调地址 `https://<域名>/api/auth/callback`
4. `npx wrangler secret put LD_CLIENT_ID` / `LD_CLIENT_SECRET` / `SESSION_SECRET`
5. `npm run deploy`

`ALLOW_MINT=1` 会开放「领 100 测试雨额」，只写在本地的 `.dev.vars` 里，线上没有。

## 致谢

- 社区：[LINUX DO](https://linux.do)，本项目认可并感谢 LINUX DO 社区
- 图标：[Framework7 Icons](https://framework7.io/icons/)、[Ionicons](https://ionic.io/ionicons)、[Phosphor](https://phosphoricons.com)，都是 MIT；另外几个是自己画的
- 字体：苹果设备用系统自带的，其他设备用 [Inter](https://rsms.me/inter/)，SIL OFL 1.1
- 会折射的玻璃和按下去的手感：想法来自 [glassy-liquid](https://github.com/9und30/glassy-liquid)，MIT；代码是自己写的
- 人机验证：[Cap](https://github.com/tiagozip/cap)（Apache-2.0，自己算，不找第三方），也能在后台换成 Turnstile 或 hCaptcha
- 判定器的协议、运行时和三个模板：[lafish 的 hb](https://github.com/LeUKi/hb/tree/main/kit)，MIT
- 首页背景图：[Pexels](https://www.pexels.com)

## 许可证

[AGPL-3.0](LICENSE)。拿 drip 改了以后架站对外服务，要把改过的源码公开给用户。
