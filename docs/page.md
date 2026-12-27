# 附带网页

发红包时填一个 `https://` 网址，它就跟红包放在一起：电脑上是旁边的第二扇窗，手机上是底部的抽屉。所有红包都能带。判定器用 `meta.page` 带自己的网页，用它发红包时替发的人填好，能改能删。

网址不能带端口和用户名，不能是 IP、linux.do 或 Drip 自己。发出去就不能改了。

说明（判定器、比代码）里写 `[文字](#附带网页)`，会变成打开它的按钮。

## 让网站能嵌进来

返回头里写：

```
Content-Security-Policy: frame-ancestors 'self' https://drip.abnt.it
```

不要发 `X-Frame-Options`。填网址时 Drip 会去看一次返回头，不让嵌就提醒。

## 接上 `hb`

```html
<script src="https://drip.abnt.it/sdk/v1.js"></script>
<script>
  const { hongbao, viewer, theme, param } = await hb.ready(); // 单独打开网页时会报错
  hb.on('hongbao', (h) => {}); // 剩余份数、奖池变了
  await hb.fill('芝麻开门');     // 填进口令框（判定器是答案框），由看的人自己交
  await hb.identity();         // 认人，第一次要本人同意
</script>
```

写法跟 [lafish 红包站的 SDK](https://github.com/LeUKi/hb/blob/main/kit/page/hb.d.ts) 一样。`hb.submit()` 只有判定器红包能用，别的红包得到 `not_code`。红包页切走以后网页还在跑，这时候 `submit`、`fill`、`identity` 得到 `away`。

`hb.identity()` 的令牌交给自己的后端验：ES256，10 分钟，公钥在 `/api/page-identity/keys`，`iss` 是 `https://drip.abnt.it`，`aud` 是你网站的来源，`hongbao` 是红包编号，`sub` 是 LINUX DO 编号。判定器红包还有 `judge` 和 `judgeVersion`。

## 看的人这边

- 第一次打开某个网站先问，点了才加载，之前对方什么都收不到
- 网页能运行脚本、开新窗口、下载、全屏、写剪贴板；拿不到摄像头、麦克风、定位、支付，也不能把整个页面带走
- 网页能从 `Referer` 知道自己在哪个红包里
- 自己收起过的，下次不自动打开。这些只记在这个浏览器里
- 站长能停用某个红包的网页
