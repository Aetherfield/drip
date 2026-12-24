// Springs in the terms Apple uses: how long, and how much it bounces.
export type Feel = readonly [seconds: number, bounce: number];
export const PRESS: Feel = [0.22, 0.18], RELEASE: Feel = [0.5, 0.38], FOLLOW: Feel = [0.16, 0], SETTLE: Feel = [0.42, 0.24], LIGHT: Feel = [0.4, 0];

export class Spring {
  v = 0; to: number; private k = 0; private c = 0;
  constructor(public x: number, feel: Feel = SETTLE) { this.to = x; this.feel(feel); }
  private feel([s, bounce]: Feel) { const w = (2 * Math.PI) / s; this.k = w * w; this.c = 2 * (1 - bounce) * w; }
  aim(to: number, feel?: Feel) { this.to = to; if (feel) this.feel(feel); }
  jump(x: number) { this.x = this.to = x; this.v = 0; }
  get still() { return this.x === this.to && this.v === 0; }
  step(dt: number) {
    for (let left = dt; left > 1e-6; left -= 1 / 480) {
      const h = Math.min(left, 1 / 480);
      this.v += ((this.to - this.x) * this.k - this.v * this.c) * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.x - this.to) < 5e-4 && Math.abs(this.v) < 5e-3) this.jump(this.to);
  }
}

/** Runs `frame` until it says it is done. The returned function starts it again. */
export function loop(frame: (dt: number) => boolean): { wake: () => void; stop: () => void } {
  let raf = 0, last = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.032, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    raf = frame(dt) ? requestAnimationFrame(tick) : 0;
  };
  return { wake() { if (!raf) { last = 0; raf = requestAnimationFrame(tick); } }, stop() { cancelAnimationFrame(raf); raf = 0; } };
}

/** Pulls back harder the further it is taken, and never goes past `limit`. */
export const rubber = (by: number, limit: number) => Math.sign(by) * limit * (1 - 1 / ((Math.abs(by) * 0.55) / limit + 1));
