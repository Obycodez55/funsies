import { clamp } from "../shared/math";

interface Spot {
  x: number;
  y: number;
}

/** How close to the middle something must be before it starts coming forward. */
const NEARNESS = 13;
/** Let go within this of a planet and it settles in the middle; further out, you stay put. */
const MAGNET = 8;
const SPEED_TAU = 0.09;
const MAX_SPEED = 90;
/** How far a flick carries, in seconds of its speed at release. */
const GLIDE_SECONDS = 0.35;
/** Stiffness of the glide into place. */
const SETTLE = 4.5;
/** How far past the outermost planets you can go. */
const MARGIN = 4;

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.4;
/** Let go this close to normal size, as a share, and it returns to exactly that. */
const ZOOM_MAGNET = 0.12;
const ZOOM_TAU = 0.08;
/** How far the picture gives when you push past the limit. */
const STRAIN_ZOOM = 0.22;

/**
 * Where you have moved space to, on a flat map of its planets. Drag it, let go,
 * and it glides on, coming to rest on a planet if there is one nearby.
 */
export const createTravel = (stops: Spot[], start: Spot) => {
  const minX = Math.min(...stops.map((s) => s.x)) - MARGIN;
  const maxX = Math.max(...stops.map((s) => s.x)) + MARGIN;
  const minY = Math.min(...stops.map((s) => s.y)) - MARGIN;
  const maxY = Math.max(...stops.map((s) => s.y)) + MARGIN;
  const at = { ...start };
  const velocity = { x: 0, y: 0 };
  let target: Spot = { ...start };
  let dragging = false;
  let zoom = 1;
  let zoomTarget = 1;
  let zoomStart: number | null = null;
  let strain = 0;
  /** Zoom past the limit, as a logarithm. */
  const beyond = (wanted: number): number => Math.max(Math.log(wanted / MAX_ZOOM), 0);

  const land = (): Spot => {
    const x = clamp(at.x + velocity.x * GLIDE_SECONDS, minX, maxX);
    const y = clamp(at.y + velocity.y * GLIDE_SECONDS, minY, maxY);
    let best: Spot = { x, y };
    let bestDistance = MAGNET;
    for (const stop of stops) {
      const distance = Math.hypot(stop.x - x, stop.y - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = stop;
      }
    }
    return best;
  };

  return {
    at,

    get zoom(): number {
      return zoom * (1 + STRAIN_ZOOM * strain);
    },

    /** Leaning on the limit, 0 to 1: it gives a little. */
    set strain(value: number) {
      strain = value;
    },

    /** `by` is the zoom since both hands closed, or null when they aren't zooming. Returns how far past the limit that is. */
    updateZoom(dt: number, by: number | null): number {
      let past = 0;
      if (by !== null) {
        zoomStart ??= zoomTarget;
        past = beyond(zoomStart * by);
        zoomTarget = clamp(zoomStart * by, MIN_ZOOM, MAX_ZOOM);
      } else if (zoomStart !== null) {
        zoomStart = null;
        if (Math.abs(Math.log(zoomTarget)) < ZOOM_MAGNET) zoomTarget = 1;
      }
      zoom += (zoomTarget - zoom) * (1 - Math.exp(-dt / ZOOM_TAU));
      if (Math.abs(zoomTarget - zoom) < 0.0005) zoom = zoomTarget;
      return past;
    },

    visit(stop: Spot): void {
      target = stop;
    },

    /** Go to the nearest stop in a direction. Counts from where you are heading, so presses add up. */
    hop(x: number, y: number): void {
      let best: Spot | null = null;
      let bestCost = Infinity;
      for (const stop of stops) {
        const dx = stop.x - target.x;
        const dy = stop.y - target.y;
        const distance = Math.hypot(dx, dy);
        const along = (dx * x + dy * y) / Math.max(distance, 0.001);
        if (distance < 1 || along < 0.35) continue;
        const cost = distance * (1 + 2 * (1 - along));
        if (cost < bestCost) {
          bestCost = cost;
          best = stop;
        }
      }
      if (best) target = best;
    },

    /** Be there already. */
    put(stop: Spot): void {
      target = stop;
      at.x = stop.x;
      at.y = stop.y;
      velocity.x = velocity.y = 0;
    },

    home(): void {
      target = start;
      zoomTarget = 1;
    },

    /** Returns how far past the limit that would have gone. */
    zoomBy(factor: number): number {
      const past = beyond(zoomTarget * factor);
      zoomTarget = clamp(zoomTarget * factor, MIN_ZOOM, MAX_ZOOM);
      return past;
    },

    /** Forget any speed, so letting go now doesn't fling space away. */
    halt(): void {
      velocity.x = velocity.y = 0;
    },

    /** `drag` is how far the hand pulled space this frame, or null when it isn't holding it. */
    update(dt: number, drag: (Spot & { seen: boolean }) | null): void {
      if (dt <= 0) return;
      if (drag) {
        if (!dragging) velocity.x = velocity.y = 0;
        dragging = true;
        at.x = clamp(at.x - drag.x, minX, maxX);
        at.y = clamp(at.y - drag.y, minY, maxY);
        // If the hand blurred out mid-flick, keep the speed it had.
        const fresh = drag.seen ? 1 - Math.exp(-dt / SPEED_TAU) : 0;
        velocity.x += (clamp(-drag.x / dt, -MAX_SPEED, MAX_SPEED) - velocity.x) * fresh;
        velocity.y += (clamp(-drag.y / dt, -MAX_SPEED, MAX_SPEED) - velocity.y) * fresh;
        return;
      }
      if (dragging) {
        dragging = false;
        target = land();
      }
      // A spring that never overshoots from rest, solved exactly so any frame rate agrees.
      const decay = Math.exp(-SETTLE * dt);
      for (const axis of ["x", "y"] as const) {
        const offset = at[axis] - target[axis];
        const push = velocity[axis] + SETTLE * offset;
        at[axis] = target[axis] + (offset + push * dt) * decay;
        velocity[axis] = (velocity[axis] - SETTLE * push * dt) * decay;
      }
    },

    /** 1 when a stop is in the middle, falling smoothly to 0 as it moves away. */
    nearness(stop: Spot): number {
      const k = clamp(1 - Math.hypot(stop.x - at.x, stop.y - at.y) / NEARNESS, 0, 1);
      return k * k * (3 - 2 * k);
    },
  };
};
