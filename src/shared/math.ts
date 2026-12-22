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
