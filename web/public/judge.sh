#!/bin/sh
# Makes this computer a judge machine for Drip (比代码, 判定器):   curl -fsSL https://drip.abnt.it/judge.sh | sudo sh
# New versions of the program come when the 站长 presses 更新 in the admin page. This is run again only if that page says so.
# Root commands from the admin page as well:   curl -fsSL https://drip.abnt.it/judge.sh | sudo sh -s -- --allow-root-rce
#   (stays on when this is run again; --no-root-rce turns it off. What guards it: web/public/judge/root.py)
# Off: curl -fsSL https://drip.abnt.it/judge.sh | sudo sh -s remove
# Ubuntu 24.04. What it does is all below; the program is in https://github.com/Aetherfield/drip (web/public/judge).
set -eu
URL=${DRIP_URL:-https://drip.abnt.it}
# Goes up when something below changes that the machine cannot fetch by itself (update.py): then this has to be run again.
SETUP=2
DIR=/opt/drip-judge ETC=/etc/drip-judge UNITS=/etc/systemd/system

say() { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\n\033[1;31m装不下去：\033[0m%s\n' "$*" >&2; exit 1; }

main() {
  [ "$(id -u)" = 0 ] || die '要 root，在 sh 前面加 sudo'
  [ -d /run/systemd/system ] || die '这台机器没有 systemd'

  ROOT=
  case ${1:-} in
    ''|remove) ;;
    --allow-root-rce) ROOT=on ;;
    --no-root-rce) ROOT=off ;;
    *) die "不认识 $1" ;;
  esac
  if [ "${1:-}" = remove ] || [ "$ROOT" = off ]; then
    systemctl disable --now drip-judge-root.path drip-judge-root.timer 2>/dev/null || true
    rm -f "$UNITS"/drip-judge-root.path "$UNITS"/drip-judge-root.timer "$UNITS"/drip-judge-root.service "$DIR/root.py" "$DIR/root-last" "$ETC/root-key"
    systemctl daemon-reload
    [ "$ROOT" != off ] || { say '后台的 root 终端关掉了，别的没动'; exit 0; }
  fi
  if [ "${1:-}" = remove ]; then
    systemctl disable --now drip-judge-update.path drip-judge.service drip-judge-box.socket drip-judge-run.socket drip-judge-game.socket 2>/dev/null || true
    rm -rf "$DIR" "$ETC" /var/lib/drip-judge "$UNITS"/drip-judge-update.path "$UNITS"/drip-judge-update.service "$UNITS"/drip-judge-game.socket "$UNITS"/drip-judge-game@.service "$UNITS"/drip-judge.service "$UNITS"/drip-judge-box.socket "$UNITS"/drip-judge-box@.service "$UNITS"/drip-judge-run.socket "$UNITS"/drip-judge-run@.service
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
    libc++-dev-wasm32 libc++abi-18-dev-wasm32 libclang-rt-dev-wasm32 rustc-1.97 libstd-rust-1.97-dev-wasm32 gcc g++ nodejs python3 </dev/null >/tmp/drip-judge-apt.log 2>&1 || {
    tail -15 /tmp/drip-judge-apt.log >&2; die '编译器没装上，上面是原因'; }

  say '装 Python 库和更新器'
  mkdir -p "$DIR/v" "$ETC"
  curl -fsSL --retry 5 --retry-delay 2 "$URL/judge/update.py" -o "$DIR/update.new" </dev/null || die '下不动更新器，网络不稳的话再跑一遍'
  mv "$DIR/update.new" "$DIR/update.py"
  if [ "$ROOT" = on ] || [ -s "$ETC/root-key" ]; then
    curl -fsSL --retry 5 --retry-delay 2 "$URL/judge/root.py" -o "$DIR/root.new" </dev/null || die '下不动 root.py，网络不稳的话再跑一遍'
    mv "$DIR/root.new" "$DIR/root.py"
  fi
  echo $SETUP >"$DIR/setup"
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
  chown -R root:root "$DIR"; chmod -R a+rX,go-w "$DIR"

  id drip-judge >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin drip-judge
  # Its own key. Only its hash is known to Drip.
  [ -s "$ETC/key" ] || (umask 077; od -An -tx1 -N32 /dev/urandom | tr -d ' \n' >"$ETC/key")
  chown -R root:drip-judge "$ETC"; chmod 750 "$ETC"; chmod 640 "$ETC/key"
  # What a root command has to be signed with. Not even the program here may read it.
  if [ "$ROOT" = on ] && [ ! -s "$ETC/root-key" ]; then (umask 077; od -An -tx1 -N16 /dev/urandom | tr -d ' \n' >"$ETC/root-key"); fi
  [ ! -s "$ETC/root-key" ] || { chown root:root "$ETC/root-key"; chmod 600 "$ETC/root-key"; }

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
ExecStart=$DIR/env/bin/python -I $DIR/current/box.py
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

  cat >"$UNITS/drip-judge-run.socket" <<UNIT
[Unit]
Description=Drip judge: a connection makes a box for a program as it is

[Socket]
ListenStream=/run/drip-judge/run.sock
SocketUser=root
SocketGroup=drip-judge
SocketMode=0660
DirectoryMode=0755
Accept=yes
MaxConnections=5

[Install]
WantedBy=sockets.target
UNIT

  # The same for programs that run as they are, not as WebAssembly. run.py takes more away from them than what stands here.
  cat >"$UNITS/drip-judge-run@.service" <<UNIT
[Unit]
Description=Drip judge: one program, run as it is
CollectMode=inactive-or-failed

[Service]
ExecStart=$DIR/env/bin/python -I $DIR/current/run.py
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
ExecStart=$DIR/env/bin/python -I $DIR/current/game.py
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
After=network-online.target drip-judge-box.socket drip-judge-run.socket drip-judge-game.socket
Wants=network-online.target
Requires=drip-judge-box.socket drip-judge-run.socket drip-judge-game.socket

[Service]
ExecStart=$DIR/env/bin/python -I $DIR/current/judge.py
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
  # 更新: the program leaves the version that the 站长 asked for in "want", and this one, which it cannot touch, fetches it.
  cat >"$UNITS/drip-judge-update.path" <<UNIT
[Unit]
Description=Drip judge: a new version is wanted

[Path]
PathExists=/var/lib/drip-judge/want

[Install]
WantedBy=multi-user.target
UNIT
  cat >"$UNITS/drip-judge-update.service" <<UNIT
[Unit]
Description=Drip judge: fetch a new version, try it, or go back
StartLimitIntervalSec=0

[Service]
Type=oneshot
ExecStart=$DIR/env/bin/python -I $DIR/update.py
Environment=DRIP_URL=$URL PATH=/usr/bin:/bin
TimeoutStartSec=900
ProtectSystem=strict
ReadWritePaths=$DIR /var/lib/drip-judge
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
NoNewPrivileges=yes
CapabilityBoundingSet=CAP_SETUID CAP_SETGID CAP_CHOWN CAP_DAC_OVERRIDE CAP_FOWNER
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
UNIT
  if [ -s "$ETC/root-key" ]; then
    cat >"$UNITS/drip-judge-root.path" <<UNIT
[Unit]
Description=Drip judge: the 站长 has a command

[Path]
PathExists=/var/lib/drip-judge/root

[Install]
WantedBy=multi-user.target
UNIT
    # Also without being called, so that it can still be reached when the program is broken.
    cat >"$UNITS/drip-judge-root.timer" <<UNIT
[Unit]
Description=Drip judge: ask for commands now and then

[Timer]
OnActiveSec=1
OnBootSec=60
OnUnitInactiveSec=120

[Install]
WantedBy=timers.target
UNIT
    # Not shut in on purpose: whoever signs is root here. What it leaves running stays.
    cat >"$UNITS/drip-judge-root.service" <<UNIT
[Unit]
Description=Drip judge: run signed commands as root
StartLimitIntervalSec=0

[Service]
Type=exec
ExecStart=/usr/bin/python3 -I $DIR/root.py
Environment=DRIP_URL=$URL
KillMode=process
UNIT
  fi
  systemctl daemon-reload
  systemctl enable -q drip-judge-box.socket drip-judge-run.socket drip-judge-game.socket drip-judge.service drip-judge-update.path
  systemctl stop drip-judge.service 2>/dev/null || true
  systemctl restart drip-judge-box.socket drip-judge-run.socket drip-judge-game.socket

  say '下判题程序，试一遍：C、C++、Rust、JS、Python 各跑一份，试一次判定器，再确认箱子里上不了网、看不到钥匙'
  DRIP_URL=$URL "$DIR/env/bin/python" -I "$DIR/update.py" first </dev/null || { journalctl -n 30 --no-pager -u 'drip-judge-box@*' -u 'drip-judge-run@*' -u 'drip-judge-game@*' >&2; die '没装成，把上面这些贴给我'; }
  # Where the program lived before it could be updated.
  rm -rf "$DIR"/inc "$DIR"/box.py "$DIR"/judge.py "$DIR"/games.py "$DIR"/game.py "$DIR"/game.js "$DIR"/js.*wasm "$DIR"/game.*wasm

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
  systemctl start drip-judge-update.path
  sleep 3
  systemctl is-active -q drip-judge.service || { journalctl -n 20 --no-pager -u drip-judge >&2; die '没跑起来，把上面这些贴给我'; }
  if [ -s "$ETC/root-key" ]; then
    systemctl enable -q drip-judge-root.path drip-judge-root.timer
    systemctl start drip-judge-root.path drip-judge-root.timer
    # Only to a screen: through the admin page it would end up at Drip.
    if [ "$ROOT" = on ] && [ -t 1 ]; then printf '\n    后台能在这台上跑 root 命令了。第一次用时填这个钥匙，Drip 不会知道它：\n    \033[1;32m%s\033[0m\n' "$(cat "$ETC/root-key")"; fi
  fi
  say '好了，这台已经在判题了。看日志：journalctl -fu drip-judge'
}

main "$@"
