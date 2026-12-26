"""Turns an engine's WebAssembly into this machine's own code and writes it to stdout: build.py js | game. Run as nobody
of importance (update.py)."""
import os, sys
HERE = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, HERE)
import wasmtime as W

if sys.argv[1] == 'js':
    import box
    e = box.engine()[1]
else:
    import game
    e = game.engine(W)
sys.stdout.buffer.write(W.Module.from_file(e, f'{HERE}/{sys.argv[1]}.wasm').serialize())
