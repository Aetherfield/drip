# Drip

Linux.DO 的红包站。余额叫「雨额」，1💧 = 1 LDC。

- 前端：Svelte 5 + Vite，纯静态，`web/`
- 后端：Cloudflare Worker（Hono），`worker/`
- 数据库：Postgres，经 Hyperdrive 连接，`db/migrations/`
- 实时：每个红包一个 Durable Object，WebSocket 推剩余份数，页面不轮询

## 钱怎么动

金额一律存整数分。所有改余额的操作都在 `worker/core.ts`，每个操作是一条 SQL：

- **发红包**：扣余额（余额不够就什么都不发生）→ 建红包 → 一次性把每一份金额切好写进 `shares` → 记流水
- **抢红包**：`FOR UPDATE SKIP LOCKED` 拿一份空的 → 记到抢的人名下 → 加余额 → 记流水。同一个人同时点两次，第二次撞唯一索引失败
- **过期退回**：cron 每 10 分钟把过期红包剩下的份数退给发红包的人
- 任何时候，每个钱包的余额 = 它所有流水之和

## 本地跑

```sh
npm install
createdb drip_dev && psql drip_dev -f db/migrations/0001_init.sql
cp .dev.vars.example .dev.vars   # 填 SESSION_SECRET 等
npx wrangler dev                  # API + 静态文件，8787
npm run dev                       # 前端热更新，5173，/api 代理到 8787
```

测试（要一个空库，会清空 public schema）：

```sh
DATABASE_URL=postgres://localhost/drip_test npm test
```

## 部署

1. 建 Postgres，跑 `db/migrations/*.sql`
2. `npx wrangler hyperdrive create drip-db --connection-string="postgres://..."`，把 id 填进 `wrangler.jsonc`
3. 在 LINUX DO Connect 建应用，回调地址 `https://<域名>/api/auth/callback`
4. `npx wrangler secret put LD_CLIENT_ID` / `LD_CLIENT_SECRET` / `SESSION_SECRET`
5. `npm run deploy`

`ALLOW_MINT=1` 会开放「领 100 测试雨额」，正式环境要去掉。

## 还没做

- Cap 人机验证
- 转入 / 转出 Credit、直接转账
- 内嵌图（SVG）
- lafish 三方积分接口

## 致谢

- 图标：[Font Awesome Free](https://fontawesome.com)，CC BY 4.0
- 数字字体：[JetBrains Mono](https://www.jetbrains.com/lp/mono/)，SIL OFL 1.1
- 首页背景图：[Pexels](https://www.pexels.com)

## 许可证

[AGPL-3.0](LICENSE)。拿 drip 改了以后架站对外服务，要把改过的源码公开给用户。
