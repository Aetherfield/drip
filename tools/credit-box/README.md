# 余额容器

在家里开一个一直登录着 credit.linux.do 的浏览器，每 5 分钟看一次余额，报给 Drip。后台「总览」会显示你能花多少；不够留，或者读不到了，会私信你。

它只看余额。不会帮你登录，不会过人机验证，也不会转账。

## 装

要一台一直开着的机器，有 Docker。别放在判题机上：那台会跑别人的代码。

```sh
git clone https://github.com/Aetherfield/drip && cd drip/tools/credit-box
cat > .env <<'EOF'
BOX_PASSWORD=换成一个长密码
BOX_IP=这台机器的 ZeroTier 地址
EOF
chmod 600 .env
docker compose up -d
```

不写 `BOX_IP` 就只有这台机器自己能打开。

1. 用电脑打开 `https://那个地址:3001`。证书是它自己签的，浏览器会提醒，继续就行。用户名 `drip`，密码是上面那个。
2. 里面有两个标签页。在 Credit 那页登录你的号。
3. Drip 后台「商户 → 余额容器 → 生成密钥」，复制，粘贴到另一页，点保存。显示「已经报给 Drip」就好了。

那一页关掉了，点浏览器右上角拼图里的「Drip 余额」能再打开。

## 要知道的

- 打开这个页面的人就能用你的 Credit 号。`BOX_IP` 只写 ZeroTier 这种内网地址，别写 `0.0.0.0`，别转发到公网。
- 登录状态存在 `config/` 里，别发给别人，别提交。
- Credit 的登录会过期。过期后 20 分钟左右你会收到私信，进去重新登录一次，它自己接着读。
- 用户 id 不是 1000 的话，改 `compose.yaml` 里的 `PUID` 和 `PGID`。

## 开机时起不来

ZeroTier 比 Docker 慢的时候，那个地址还不存在，Docker 绑不上。让系统允许先绑：

```sh
echo 'net.ipv4.ip_nonlocal_bind=1' | sudo tee /etc/sysctl.d/90-credit-box.conf
sudo sysctl --system
```

## 更新和停用

```sh
docker compose pull && docker compose up -d
```

停用：先在后台点「停用」，再 `docker compose down`，删掉 `config/`。
