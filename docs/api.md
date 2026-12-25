# API

给自己的程序用（比如 [hb](https://github.com/Aetherfield/hb-cli)）。地址 `https://drip.abnt.it`，收发都是 JSON。

别的站要接 💧，用的是另外两套接口：lafish 三方积分（`/api/hb/*`）和易支付（`/epay/*`），在[接入页](https://drip.abnt.it/connect)。

## 令牌

在 [接入 → 令牌](https://drip.abnt.it/connect?tab=tokens) 建一个，每个请求都带上：

```
Authorization: Bearer drip_pat_…
```

令牌只能调下面这些接口。发红包要在建的时候打开，并填每日上限。

数量都是字符串，单位 💧，两位小数：`"12.30"`。时间是 ISO 8601。

## 我是谁，还有多少

`GET /api/me`

```json
{
  "user": { "id": 1, "username": "aether", "name": null, "avatar": "/user_avatar/…/{size}/1.png" },
  "balance": "67.94", "held": null, "owed": null, "banned": null,
  "token": { "name": "hb", "send": true, "limit": "20.00", "sentToday": "5.00" }
}
```

`held` 是因为别人的争议冻结的部分，包含在 `balance` 里。`owed` 不是 `null` 时不能发红包。`banned` 不是 `null`（是 `{"reason": "…"}`）时不能领也不能发。

## 找红包

| 请求 | 结果 |
|---|---|
| `GET /api/square` | 广场上还没结束的，每人一个，最新 30 人。`more` 是这个人还有几个能抢的 |
| `GET /api/square?by=用户名` | 这个人在广场上还能抢的，最新 100 个 |
| `GET /api/topic/{帖子 id}` | 关联到这个帖子的，最新 50 个 |
| `POST /api/lookup` `{"password": "口令"}` | 用这个口令能开的，最新 10 个 |

都返回 `{"items": [...]}`：

```json
{ "code": "2whg7njh", "currency": "drip", "kind": "lucky", "title": "冬至快乐", "total": "50.00", "count": 5, "left": 3,
  "openAt": "2026-12-24T04:00:00.000Z", "sender": "aether", "hasPassword": false, "minLevel": 0, "tokensOk": true }
```

- `currency`：`drip` 是 💧，`ldc` 是发的人用自己的 Credit 付 LDC
- `kind`：`lucky` 拼手气，`equal` 均分
- `minLevel`：要这个 LINUX DO 信任等级以上才能领
- `tokensOk`：`false` 时令牌领不了，得去网页

## 看一个红包

`GET /api/packets/{code}`

在上面那些字段之外还有：`expiresAt`、`over`（结束了）、`hint`（口令提示）、`mine`（我抢到的数量，没抢过是 `null`）、`tooLow`（我的等级不够）、`blocked`（发的人把我拉黑了）、`paused`（LDC 红包付不出去，暂停了）、`takers`（最近 30 个抢到的人）、`luckiest`、`fastest`（手气王、手速王）、`unluckiest`（手气亡，3 个人以上才有）。结束后还有 `slowest`（手速亡）和 `twins`（金额一样的两个人）。发的人自己抢的不参加评选。网页地址是 `https://drip.abnt.it/r/{code}`。

要实时的剩余数量，连 `wss://drip.abnt.it/api/packets/{code}/live`（这个不用令牌），每有人抢到推一条 `{"left": 2, "taker": {…}}`。

## 领

`POST /api/packets/{code}/grab`，有口令时带 `{"password": "口令"}`，没有就发 `{}`。

```json
{ "amount": "3.21", "balance": "71.15", "left": 2 }
```

有 `checks` 的红包，网页上抢要先过人机验证，令牌不用。发的人不想让程序领，会把 `tokensOk` 关掉。

LDC 红包返回的是 `{"amount", "left", "pay"}`，`pay`：`done` 付到了，`pending` 在等 Credit 答复，`failed` 发的人暂时付不出来，会自动补发。

每人每个红包只能领一次。响应丢了可以直接重试：领到过会得到 `already`，数量看 `GET /api/packets/{code}` 的 `mine`。

## 发

`POST /api/packets`

```json
{
  "requestId": "0b9f6c1e-6f0b-4a55-9d2b-3a7c5f1d2e90",
  "kind": "lucky", "total": "10.00", "count": 5, "title": "冬至快乐"
}
```

返回 `{"code": "2whg7njh", "again": false}`。

**`requestId` 必填**，8 到 64 个字母、数字、`-`、`_`。同一个 `requestId` 只会发出一个红包：再发一遍返回第一次那个，`again` 是 `true`。断网、超时了就用原来的 `requestId` 和原来的内容重试。内容变了会得到 `conflict`。

选填：

| 字段 | 默认 | |
|---|---|---|
| `rule` | `double` | 拼手气的算法：`double` 二倍均值，`band` 均值 ±`spread`%（1–100），`cut` 随机切 |
| `public` | `false` | 出现在广场 |
| `passwords` | `[]` | 口令，最多 32 个，每个 6–32 个字 |
| `hint` | | 口令提示，最多 100 字 |
| `openAt` | 马上 | 开抢时间，最晚 7 天后 |
| `ttlHours` | `24` | 开抢后多久退回没抢完的：`1` `6` `24` `72` `168` |
| `topicId` | | 关联的 LINUX DO 帖子 |
| `minLevel` | `0` | 最低信任等级，0–4 |
| `tokensOk` | `true` | 允许令牌领 |
| `checks` | `[]` | 网页上抢之前要过的人机验证，可以几个一起：`cap` `turnstile` `hcaptcha` `recaptcha` `geetest` `prosopo` `altcha` `drip`（拖水滴） `friendly` `yandex` `mtcaptcha` `tencent`。现在能选哪些看 `GET /api/checks`（不用令牌） |

`title` 最多 40 字，`count` 1–1000，每份至少 0.01。令牌只能发 💧。每日上限按北京时间算，后来退回的也占额度。

## 出错

HTTP 状态不是 2xx 时，内容是 `{"error": "代号"}`：

| 代号 | |
|---|---|
| `token_invalid` 401 | 令牌不对，或者删了 |
| `token_scope` 403 | 这个令牌不能做这件事 |
| `missing` 404 | 没有这个红包 |
| `bad_input` 400 | 有字段不对 |
| `check_off` 409 | 选的人机验证现在没开 |
| `need_request_id` 400 | 发红包没带 `requestId` |
| `gone` `already` `expired` `not_open` 409 | 抢完了、领过了、结束了、还没开抢 |
| `password` `level` `token` 409 | 口令不对、等级不够、不让令牌领 |
| `blocked` 409 | 发的人把你拉黑了 |
| `banned` 领是 409，发是 403 | 号被站长封了 |
| `own` `paused` `no_credit` 409 | LDC 红包：是自己发的、暂停了、你的 Credit 收不了 |
| `balance` `held` `frozen` 409 | 余额不够、有一部分冻结着、有争议没还清 |
| `limit` 409 | 令牌今天的上限不够发这个 |
| `conflict` 409 | 这个 `requestId` 发过别的内容 |
| `server` 500 | 我们的问题。领和发都能照原样重试 |
