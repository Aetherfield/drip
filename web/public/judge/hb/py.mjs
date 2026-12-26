// Stands in for judge.js when the 判定器 is written in Python: what judge.py said of itself, and a way to call it (box.mjs, box.py).
const py = globalThis[Symbol.for("drip.py")];
if (py.about.error) throw new Error(py.about.error);
const is = (k) => py.about[k] ?? undefined;
const f = (k) => (py.about[k] ? (...args) => py.call(k, args) : undefined);
export const meta = is("meta"), params = is("params"), network = is("network"), hongbao = is("hongbao"), drip = is("drip");
export const judge = f("judge"), check = f("check"), setup = f("setup"), explain = f("explain");
