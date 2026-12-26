#!/bin/sh
# Builds web/public/judge/js.wasm (比代码) and game.wasm (游戏). On Ubuntu 24.04:
#   apt install clang lld wasi-libc libclang-rt-dev-wasm32
#   git clone --depth 1 --branch v0.19.0 https://github.com/quickjs-ng/quickjs && judge/build.sh quickjs
set -eu
here=$(cd "$(dirname "$0")" && pwd)
cp "$here/js.c" "$1/drip-js.c"; cp "$here/game.c" "$1/drip-game.c"
cd "$1"
[ "${2:-}" = game ] || \
clang --target=wasm32-wasi -O2 -flto -D_GNU_SOURCE -DNDEBUG -D_WASI_EMULATED_PROCESS_CLOCKS -D_WASI_EMULATED_SIGNAL -I. \
  drip-js.c dtoa.c libregexp.c libunicode.c quickjs.c -o "$here/../web/public/judge/js.wasm" \
  -lwasi-emulated-process-clocks -lwasi-emulated-signal -Wl,-z,stack-size=1048576,--strip-all

clang --target=wasm32-wasi -O2 -flto -mexec-model=reactor -D_GNU_SOURCE -DNDEBUG -D_WASI_EMULATED_PROCESS_CLOCKS -D_WASI_EMULATED_SIGNAL -I. \
  drip-game.c dtoa.c libregexp.c libunicode.c quickjs.c -o "$here/../web/public/judge/game.wasm" \
  -lwasi-emulated-process-clocks -lwasi-emulated-signal -Wl,-z,stack-size=1048576,--strip-all,--export=__stack_pointer
# js.wasm must stay as it is while a contest counts its instructions; `build.sh quickjs game` leaves it alone.
