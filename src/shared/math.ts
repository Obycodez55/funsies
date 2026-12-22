export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

export const lerp = (start: number, end: number, t: number): number =>
  start + (end - start) * t;

/**
 * 1-euro filter (Casiez et al.) — the standard low-latency smoothing filter for
 * human motion input. At low speeds it smooths aggressively (kills jitter while
 * the head is still); at high speeds it opens up (no perceptible lag on fast
 * moves). This replaces the old EMA + deadzone combo, which traded lag for
 * jitter and snapped at the deadzone boundary.
 */
export class OneEuroFilter {
  private xPrev: number | null = null;
  private dxPrev = 0;

  constructor(
    private minCutoff: number,
    private beta: number,
    private dCutoff: number,
  ) {}

  private static alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(value: number, dt: number): number {
    if (this.xPrev === null || dt <= 0) {
      this.xPrev = value;
      this.dxPrev = 0;
      return value;
    }
    const dx = (value - this.xPrev) / dt;
    const aD = OneEuroFilter.alpha(this.dCutoff, dt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;
    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = OneEuroFilter.alpha(cutoff, dt);
    const xHat = a * value + (1 - a) * this.xPrev;
    this.xPrev = xHat;
    this.dxPrev = dxHat;
    return xHat;
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
  }
}

export const smooth = (from: number, to: number, value: number): number => {
  const k = clamp((value - from) / (to - from), 0, 1);
  return k * k * (3 - 2 * k);
};

/** A smooth curve through [time, value] points, flat beyond the ends. */
export const track = (points: Array<[number, number]>) => {
  const slope = points.map((_, i) => {
    const a = points[i - 1];
    const b = points[i + 1];
    return a && b ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
  });
  return (t: number): number => {
    const last = points.length - 1;
    if (t <= points[0]![0]) return points[0]![1];
    if (t >= points[last]![0]) return points[last]![1];
    let i = 0;
    while (t > points[i + 1]![0]) i++;
    const [t0, v0] = points[i]!;
    const [t1, v1] = points[i + 1]!;
    const span = t1 - t0;
    const k = (t - t0) / span;
    const k2 = k * k;
    const k3 = k2 * k;
    return (2 * k3 - 3 * k2 + 1) * v0 + (k3 - 2 * k2 + k) * span * slope[i]! + (3 * k2 - 2 * k3) * v1 + (k3 - k2) * span * slope[i + 1]!;
  };
};
