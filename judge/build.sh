#!/bin/sh
# Builds web/public/judge/js.wasm. On Ubuntu 24.04:
#   apt install clang lld wasi-libc libclang-rt-dev-wasm32
#   git clone --depth 1 --branch v0.19.0 https://github.com/quickjs-ng/quickjs && judge/build.sh quickjs
set -eu
here=$(cd "$(dirname "$0")" && pwd)
cp "$here/js.c" "$1/drip-js.c"
cd "$1"
clang --target=wasm32-wasi -O2 -flto -D_GNU_SOURCE -DNDEBUG -D_WASI_EMULATED_PROCESS_CLOCKS -D_WASI_EMULATED_SIGNAL -I. \
  drip-js.c dtoa.c libregexp.c libunicode.c quickjs.c -o "$here/../web/public/judge/js.wasm" \
  -lwasi-emulated-process-clocks -lwasi-emulated-signal -Wl,-z,stack-size=1048576,--strip-all
