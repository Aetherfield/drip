#!/bin/sh
# 给 new-api 加一个付款方式：💧（Drip，1💧 = 1 LDC）。原来的易支付一点不动，两个并排。
#
#   curl -fsSLO https://drip.abnt.it/new-api.sh
#   less new-api.sh               # 先看看，不长
#   sh new-api.sh /你的/new-api    # 源码目录，不写就是当前目录
#   sh new-api.sh undo /你的/new-api
#
# 它只碰源码，不联网、不用 root、不动数据库、不重启任何东西：
#   新建 controller/drip.go
#   改   controller/topup.go 两行（充值），有套餐的版本再改 controller/subscription_payment_epay.go 三行（买套餐）
#        下单时按付款方式、回调时按商户号，决定用哪一套配置
# 官方版本 v0.8.6.0 到 v1.0.0-rc.53 都能打。自己改过的版本，只要那几行还在就行；不在就什么都不改，直接退出。
set -eu

mode=do
if [ "${1:-}" = undo ]; then mode=undo; shift; fi
cd "${1:-.}" || exit 1
top=controller/topup.go sub=controller/subscription_payment_epay.go new=controller/drip.go mark='// Drip: 由 https://drip.abnt.it/new-api.sh 生成'
no() { echo "✗ $*" >&2; echo "  什么都没有改。" >&2; exit 1; }
[ -f "$top" ] && [ -f go.mod ] || no "这里不是 new-api 的源码目录（没找到 $top）。用官方镜像的话，要先 git clone 源码，打完再自己构建镜像。"

# 函数 $1 里，把一整行 $2 换成 $3（缩进留着）；换的不是正好一行就算失败。
swap() {
  awk -v fn="func $1(" -v from="$2" -v to="$3" '
    index($0, fn) == 1 { inside = 1 }
    { line = $0; cr = sub(/\r$/, "", line) ? "\r" : ""; text = line; sub(/^[ \t]+/, "", text) }
    inside && text == from { print substr(line, 1, length(line) - length(text)) to cr; n++; next }
    { print }
    line == "}" { inside = 0 }
    END { exit n == 1 ? 0 : 9 }'
}
old='client := GetEpayClient()' order='client := epayClientFor(req.PaymentMethod)' notify='client := epayClientOf(params)'
tmp=$(mktemp -d) && trap 'rm -rf "$tmp"' EXIT

# 先在临时目录里把所有要改的都改好，全成了才写回去。$1 是 do 或 undo。
change() {
  cp "$top" "$tmp/topup"
  one "$1" topup RequestEpay "$order" && one "$1" topup EpayNotify "$notify" || return 1
  [ -f "$sub" ] || return 0
  cp "$sub" "$tmp/sub"
  one "$1" sub SubscriptionRequestEpay "$order" && one "$1" sub SubscriptionEpayNotify "$notify" && one "$1" sub SubscriptionEpayReturn "$notify"
}
one() {
  if [ "$1" = do ]; then set -- "$2" "$3" "$old" "$4"; else set -- "$2" "$3" "$4" "$old"; fi
  swap "$2" "$3" "$4" <"$tmp/$1" >"$tmp/out" || { echo "✗ $2 里没找到这一行：$3" >&2; return 1; }
  mv "$tmp/out" "$tmp/$1"
}
# 不用 mv：文件的权限和属主留着。
save() { cat "$tmp/topup" >"$top"; [ ! -f "$sub" ] || cat "$tmp/sub" >"$sub"; }

if [ "$mode" = undo ]; then
  [ -f "$new" ] && grep -qF "$mark" "$new" || no "没找到打过的补丁。"
  change undo || no "那一行后来又被改过，请手动改回 $old，再删掉 $new。"
  save; rm "$new"
  echo "✓ 撤掉了。先去后台把付款方式里 drip 那一项删掉，再重新构建、重启。"
  exit 0
fi

[ ! -e "$new" ] || { grep -qF "$mark" "$new" && no "已经打过了。想重来先跑 undo。"; no "$new 已经有了，而且不是我写的。"; }
# 易支付那个库在不同版本里换过名字，跟着源码走。
lib=$(sed -n 's/^[[:space:]]*\(epay[[:space:]]\{1,\}\)\{0,1\}"\([^"]*go-epay[^"]*\)".*/\2/p' "$top" | head -1)
[ -n "$lib" ] || no "$top 没有用到 go-epay，这个版本的易支付写法不一样。"
grep -q 'ContainsPayMethod(req.PaymentMethod)' "$top" || no "版本太旧（v0.8.6.0 以前），付款方式还不能自己加。"
change do || no "这份源码跟官方的不一样，得手动改。"

cat >"$tmp/drip.go" <<GO
$mark
package controller

import (
	"os"
	"strings"

	epay "$lib"
)

// 后台「付款方式」里 type 填这个的那一项，走 Drip；其他的照旧。
const dripPayMethod = "drip"

func dripPartner() string { return strings.TrimSpace(os.Getenv("DRIP_PID")) }

// 没配好就是 nil，跟没配易支付时一样，会提示管理员没有配置。
func dripClient() *epay.Client {
	pid, key := dripPartner(), strings.TrimSpace(os.Getenv("DRIP_KEY"))
	if pid == "" || key == "" {
		return nil
	}
	address := strings.TrimSpace(os.Getenv("DRIP_ADDRESS"))
	if address == "" {
		address = "https://drip.abnt.it/epay"
	}
	client, err := epay.NewClient(&epay.Config{PartnerID: pid, Key: key}, address)
	if err != nil {
		return nil
	}
	return client
}

// 下单：看用户点的是哪个。
func epayClientFor(method string) *epay.Client {
	if method == dripPayMethod {
		return dripClient()
	}
	return GetEpayClient()
}

// 回调：看是哪个商户号，再用它自己的 key 验签。冒用商户号过不了验签。
func epayClientOf(params map[string]string) *epay.Client {
	if pid := dripPartner(); pid != "" && params["pid"] == pid {
		return dripClient()
	}
	return GetEpayClient()
}
GO

echo "改动："
diff -u "$top" "$tmp/topup" || true
[ ! -f "$sub" ] || diff -u "$sub" "$tmp/sub" || true
cat "$tmp/drip.go" >"$new"
save

cat <<'NEXT'

✓ 打好了，新文件是 controller/drip.go。还差三步：

1. 在 https://drip.abnt.it/connect 的「收款应用」建一个应用，拿到 pid 和 key
     通知地址   https://你的站/api/user/epay/notify
     付完回到   https://你的站
2. 照你平时的办法重新构建、重启，多给它两个环境变量（docker compose 写在 environment 里）
     DRIP_PID=…
     DRIP_KEY=…
3. 后台 设置 → 支付 →「充值方式」的 JSON 里加一项（别动原来的）
     {"name": "💧 雨额", "type": "drip", "color": "#0a84ff"}

价格和最低充值都跟着你现在的走：1💧 = 1 LDC。先自己充一笔最小的试试。
买家付完 7 天内可以发起争议，你 7 天不处理就会自动退款，而 new-api 不会自己扣回额度。有争议记得去 Drip 的雨额页处理。
想先停掉就把第 3 步那一项删了；彻底撤掉用 undo。
NEXT
