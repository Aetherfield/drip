#!/bin/sh
# Builds worker/tls.wasm. Needs rustup's wasm32-wasip1 target and clang (ring has some C in it).
set -eu
cd "$(dirname "$0")"
export CC_wasm32_wasip1="${CC:-clang}" RUSTFLAGS="--remap-path-prefix=$HOME=/home --remap-path-prefix=$PWD=/tls"
cargo build --locked --release --target wasm32-wasip1
cp target/wasm32-wasip1/release/drip_tls.wasm ../worker/tls.wasm
