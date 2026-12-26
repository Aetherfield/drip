#!/bin/sh
# Makes this computer a judge machine for Drip (比代码, 游戏):   curl -fsSL https://drip.abnt.it/judge.sh | sudo sh
# Again: updates it. Off:                                 curl -fsSL https://drip.abnt.it/judge.sh | sudo sh -s remove
# Ubuntu 24.04. What it does is all below; the program is in https://github.com/Aetherfield/drip (web/public/judge).
set -eu
URL=${DRIP_URL:-https://drip.abnt.it}
DIR=/opt/drip-judge ETC=/etc/drip-judge UNITS=/etc/systemd/system

say() { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\n\033[1;31m装不下去：\033[0m%s\n' "$*" >&2; exit 1; }

main() {
  [ "$(id -u)" = 0 ] || die '要 root，在 sh 前面加 sudo'
  [ -d /run/systemd/system ] || die '这台机器没有 systemd'

  if [ "${1:-}" = remove ]; then
    systemctl disable --now drip-judge.service drip-judge-box.socket drip-judge-game.socket 2>/dev/null || true
    rm -rf "$DIR" "$ETC" /var/lib/drip-judge "$UNITS"/drip-judge-game.socket "$UNITS"/drip-judge-game@.service "$UNITS"/drip-judge.service "$UNITS"/drip-judge-box.socket "$UNITS"/drip-judge-box@.service
    systemctl daemon-reload
    say '卸掉了。编译器还留着，Drip 后台里也把它移除一下'
    exit 0
  fi

  . /etc/os-release
  [ "${ID:-}" = ubuntu ] && [ "${VERSION_ID:-}" = 24.04 ] || die "只认 Ubuntu 24.04，这台是 ${PRETTY_NAME:-别的系统}"
  [ "$(uname -m)" = x86_64 ] || die '只认 x86_64'
  free=$(df -Pk /usr | awk 'NR==2 {print int($4/1048576)}')
  [ "$free" -ge 4 ] || [ -x /usr/bin/rustc-1.97 ] || die "硬盘至少要空 4 GB，现在只有 $free GB"

  say '装编译器（第一次要下 500 MB 左右）'
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a NEEDRESTART_SUSPEND=1
  apt-get -o DPkg::Lock::Timeout=300 update -q >/dev/null || die '软件源更新失败'
  # From stdin comes this script: nothing here may read it.
  apt-get -o DPkg::Lock::Timeout=300 install -y -q --no-install-recommends ca-certificates curl python3-venv clang lld wasi-libc \
    libc++-dev-wasm32 libc++abi-18-dev-wasm32 libclang-rt-dev-wasm32 rustc-1.97 libstd-rust-1.97-dev-wasm32 </dev/null >/tmp/drip-judge-apt.log 2>&1 || {
    tail -15 /tmp/drip-judge-apt.log >&2; die '编译器没装上，上面是原因'; }

  say '下判题程序'
  mkdir -p "$DIR/inc/bits" "$ETC"
  for f in box.py judge.py games.py game.py game.js js.wasm game.wasm inc/stub.cpp inc/bits/stdc++.h; do
    curl -fsSL --retry 5 --retry-delay 2 "$URL/judge/$f" -o "$DIR/$f.new" </dev/null || die "下不动 $f，网络不稳的话再跑一遍"
    mv "$DIR/$f.new" "$DIR/$f"
  done
  [ -x "$DIR/env/bin/python" ] || python3 -m venv "$DIR/env" </dev/null
  ok=
  for from in ${PIP_INDEX_URL:-} http://mirrors.tencentyun.com/pypi/simple https://mirrors.cloud.tencent.com/pypi/simple https://pypi.tuna.tsinghua.edu.cn/simple https://pypi.org/simple; do
    host=${from#*://}; host=${host%%/*}
    if "$DIR/env/bin/pip" install -q --disable-pip-version-check --timeout 15 --retries 1 -i "$from" --trusted-host "$host" --only-binary :all: --require-hashes -r /dev/stdin <<REQ 2>/tmp/drip-judge-pip.log
wasmtime==51.0.0 --hash=sha256:cb4a48bae3de3c0ca99a67e05debbe4bfe48bea7f25ac71ee42fb3fd681ef93c
websockets==17.4 --hash=sha256:9ae1429ee9e52b139167ed0169757806a27ed7307e942e8c62037a9184e9843b
REQ
    then ok=1; break; fi
  done
  [ -n "$ok" ] || { tail -5 /tmp/drip-judge-pip.log >&2; die 'Python 库没装上，上面是原因'; }
  "$DIR/env/bin/python" -I -c "
import sys; sys.path.insert(0, '$DIR')
import box
W, e = box.engine()
open('$DIR/js.cwasm', 'wb').write(W.Module.from_file(e, '$DIR/js.wasm').serialize())
import game
open('$DIR/game.cwasm', 'wb').write(W.Module.from_file(game.engine(W), '$DIR/game.wasm').serialize())" </dev/null || die 'JS 引擎没编好'
  chown -R root:root "$DIR"; chmod -R a+rX,go-w "$DIR"

  id drip-judge >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin drip-judge
  # Its own key. Only its hash is known to Drip.
  [ -s "$ETC/key" ] || (umask 077; od -An -tx1 -N32 /dev/urandom | tr -d ' \n' >"$ETC/key")
  chown -R root:drip-judge "$ETC"; chmod 750 "$ETC"; chmod 640 "$ETC/key"

  cat >"$UNITS/drip-judge-box.socket" <<UNIT
[Unit]
Description=Drip judge: a connection makes a box

[Socket]
ListenStream=/run/drip-judge/box.sock
SocketUser=root
SocketGroup=drip-judge
SocketMode=0660
DirectoryMode=0755
Accept=yes
MaxConnections=2

[Install]
WantedBy=sockets.target
UNIT

  # Somebody else's program is compiled and run in here. New user, no network, no files of ours, gone when done.
  cat >"$UNITS/drip-judge-box@.service" <<UNIT
[Unit]
Description=Drip judge: one entry in its box
CollectMode=inactive-or-failed

[Service]
ExecStart=$DIR/env/bin/python -I $DIR/box.py
StandardInput=socket
StandardOutput=socket
StandardError=journal
Environment=PATH=/usr/bin HOME=/tmp LANG=C.UTF-8
DynamicUser=yes
WorkingDirectory=/tmp
RuntimeMaxSec=180
MemoryMax=1100M
MemorySwapMax=256M
TasksMax=64
CPUWeight=50
Nice=5
OOMScoreAdjust=800
LimitCORE=0
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
IPAddressDeny=any
PrivateTmp=yes
PrivateDevices=yes
PrivateUsers=yes
PrivateIPC=yes
ProtectSystem=strict
ProtectHome=yes
ProtectProc=invisible
ProcSubset=pid
ProtectClock=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
InaccessiblePaths=-$ETC -/run/drip-judge -/run/dbus -/run/systemd/private -/var/log -/var/lib -/root -/srv -/mnt -/media -/etc/ssh
NoNewPrivileges=yes
CapabilityBoundingSet=
AmbientCapabilities=
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
RemoveIPC=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources @mount @keyring @debug
SystemCallFilter=setrlimit prlimit64 sched_setaffinity sched_getaffinity
SystemCallErrorNumber=EPERM
UMask=0077
UNIT

  cat >"$UNITS/drip-judge-game.socket" <<UNIT
[Unit]
Description=Drip judge: a connection makes a box for a game

[Socket]
ListenStream=/run/drip-judge/game.sock
SocketUser=root
SocketGroup=drip-judge
SocketMode=0660
DirectoryMode=0755
Accept=yes
MaxConnections=8

[Install]
WantedBy=sockets.target
UNIT

  # The same for a game, which stays as long as it is played. Nothing is compiled in here, so it gets by with less.
  cat >"$UNITS/drip-judge-game@.service" <<UNIT
[Unit]
Description=Drip judge: one game in its box
CollectMode=inactive-or-failed

[Service]
ExecStart=$DIR/env/bin/python -I $DIR/game.py
StandardInput=socket
StandardOutput=socket
StandardError=journal
Environment=PATH=/usr/bin HOME=/tmp LANG=C.UTF-8
DynamicUser=yes
WorkingDirectory=/tmp
RuntimeMaxSec=26h
MemoryMax=300M
MemorySwapMax=64M
TasksMax=16
CPUQuota=60%
CPUWeight=40
Nice=5
OOMScoreAdjust=800
LimitCORE=0
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
IPAddressDeny=any
PrivateTmp=yes
PrivateDevices=yes
PrivateUsers=yes
PrivateIPC=yes
ProtectSystem=strict
ProtectHome=yes
ProtectProc=invisible
ProcSubset=pid
ProtectClock=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
InaccessiblePaths=-$ETC -/run/drip-judge -/run/dbus -/run/systemd/private -/var/log -/var/lib -/root -/srv -/mnt -/media -/etc/ssh
NoNewPrivileges=yes
CapabilityBoundingSet=
AmbientCapabilities=
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
RemoveIPC=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources @mount @keyring @debug
SystemCallFilter=setrlimit prlimit64 sched_setaffinity sched_getaffinity
SystemCallErrorNumber=EPERM
UMask=0077
UNIT

  cat >"$UNITS/drip-judge.service" <<UNIT
[Unit]
Description=Drip judge machine
After=network-online.target drip-judge-box.socket drip-judge-game.socket
Wants=network-online.target
Requires=drip-judge-box.socket drip-judge-game.socket

[Service]
ExecStart=$DIR/env/bin/python -I $DIR/judge.py
Environment=DRIP_URL=$URL
User=drip-judge
StateDirectory=drip-judge
StateDirectoryMode=0700
Restart=always
RestartSec=5
MemoryMax=500M
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable -q drip-judge-box.socket drip-judge-game.socket drip-judge.service
  systemctl stop drip-judge.service 2>/dev/null || true
  systemctl restart drip-judge-box.socket drip-judge-game.socket

  say '试一遍：C、C++、Rust、JS 各跑一份，开一局游戏，再确认箱子里上不了网、看不到钥匙'
  "$DIR/env/bin/python" -I - <<'PY' || { journalctl -n 30 --no-pager -u 'drip-judge-box@*' -u 'drip-judge-game@*' >&2; die '箱子不对劲，把上面这些贴给我'; }
import json, socket, sys, time
T = [{'in': '2 3\n', 'out': '5', 'show': True}]
def box(lang, source):
    s = socket.socket(socket.AF_UNIX); s.settimeout(200); s.connect('/run/drip-judge/box.sock')
    s.sendall(json.dumps({'lang': lang, 'source': source, 'tests': T}).encode() + b'\n')
    raw = b''
    while not raw.endswith(b'\n'):
        x = s.recv(65536)
        if not x: break
        raw += x
    s.close(); time.sleep(0.3)
    return json.loads(raw) if raw else {'why': 'no answer'}
ok = True
for name, lang, source, want in [
    ('C', 'c', '#include <stdio.h>\nint main(){int a,b;scanf("%d%d",&a,&b);printf("%d",a+b);}', None),
    ('C++', 'cpp', '#include <bits/stdc++.h>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}', None),
    ('Rust', 'rust', 'fn main(){let mut s=String::new();std::io::stdin().read_line(&mut s).unwrap();println!("{}",s.split_whitespace().map(|x|x.parse::<i32>().unwrap()).sum::<i32>());}', None),
    ('JS', 'js', 'print(input.split(" ").reduce((a,b)=>+a+ +b))', None),
    ('死循环会停', 'js', 'for(;;);', 'fuel'),
    ('看不到钥匙', 'c', '#include "/etc/drip-judge/key"\nint main(){}', 'compile')]:
    t = time.time(); r = box(lang, source); good = r.get('why') == want and (want != 'compile' or 'No such file' in r['detail'] or 'ermission' in r['detail'] or 'not found' in r['detail'])
    ok &= good
    print(f"  {'✓' if good else '✗'} {name}  {time.time() - t:.1f} 秒" + ('' if good else '  ' + json.dumps(r, ensure_ascii=False)[:600]), flush=True)
t = time.time(); s = socket.socket(socket.AF_UNIX); s.settimeout(60); s.connect('/run/drip-judge/game.sock'); f = s.makefile('rw')
def tell(m): f.write(json.dumps(m) + '\n'); f.flush(); return json.loads(f.readline() or '{}')
try:
    tell({'code': 'let n=0;function onAct(p,d){n+=d;if(d<0)for(;;);tell(p,n)}', 'seed': [1, 2, 3, 4], 'pot': 100, 't': 1})
    a = [tell({'e': e, 't': 2}) for e in (['open', 1, 'a'], ['act', 1, 2], ['act', 1, -1], ['act', 1, 3])]
    good = a[1].get('o') == [[1, '2']] and a[2] == {'undone': 'time'} and a[3].get('o') == [[1, '5']]
except (OSError, ValueError) as e: a, good = repr(e), False
ok &= good
print(f"  {'✓' if good else '✗'} 游戏  {time.time() - t:.1f} 秒" + ('' if good else f'  {a}'), flush=True)
sys.exit(not ok)
PY

  say '跟 Drip 打招呼'
  hello() { printf '{"key":"%s","name":"%s"}' "$(cat "$ETC/key")" "$(hostname | tr -cd 'A-Za-z0-9._-' | cut -c1-40)" | curl -fsS --retry 3 -m 30 -A drip-judge/1 -H 'Content-Type: application/json' --data-binary @- "$URL/api/judge/hello"; }
  shown=
  n=0
  while :; do
    a=$(hello) || a=
    case $a in
      *'"state":"ok"'*) break ;;
      *'"state":"waiting"'*)
        [ -n "$shown" ] || printf '\n    打开 %s/admin → 判题\n    看到 \033[1;32m%s\033[0m 就点「允许」。我在这等着\n' "$URL" "$(printf %s "$a" | sed 's/.*"pair":"\([0-9]*\)".*/\1/')"
        shown=1 ;;
      *'"state":"gone"'*) rm -f "$ETC/key"; die '这台被移除过。再跑一遍这个命令，会当成新机器重新加' ;;
      *'"state":"full"'*) die '等着被允许的机器太多了，一小时后再来，或者先去后台处理掉' ;;
      *) printf '  连不上 %s，再试\n' "$URL" ;;
    esac
    n=$((n + 1)); [ "$n" -lt 360 ] || die '等了半小时。允许以后再跑一遍这个命令'
    sleep 5
  done
  systemctl restart drip-judge.service
  sleep 3
  systemctl is-active -q drip-judge.service || { journalctl -n 20 --no-pager -u drip-judge >&2; die '没跑起来，把上面这些贴给我'; }
  say '好了，这台已经在判题了。看日志：journalctl -fu drip-judge'
}

main "$@"
