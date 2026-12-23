import { clamp } from "../shared/math";

/** After this long without input, the push slips back. */
const HOLD_SECONDS = 0.3;
const SLIP_TAU = 0.22;
/** A gap this long means the next scroll is a new one, not a flick still running out. */
const FRESH_SECONDS = 0.14;
/** Where you must stop first, it has to be a clear stop: a slow computer can leave gaps in one long scroll. */
const CLEAR_STOP_SECONDS = 0.27;
/** Scrolling on without a gap for this long is no flick either. */
const STEADY_SECONDS = 1.1;
/** A flick can lean on the edge this far, but not get through. */
const FLICK_LIMIT = 0.45;

/**
 * The resistance at the edge of a place, so nobody goes through by accident.
 * Amounts are zoom, as logarithms, past where zooming stops. With `pauseFirst`,
 * however long you scroll, you have to stop and start again to get through.
 */
export const createPush = (needed: number, pauseFirst = false) => {
  const stop = pauseFirst ? CLEAR_STOP_SECONDS : FRESH_SECONDS;
  let pushed = 0;
  let idle = Infinity;
  let steady = 0;
  let fresh = false;

  return {
    /** One scroll or key press, and how much of it went past the edge: 0 for none. */
    nudge(by: number): void {
      if (idle > stop) {
        fresh = by > 0;
        steady = 0;
      }
      if (steady > STEADY_SECONDS && !pauseFirst) fresh = true;
      idle = 0;
      if (by <= 0) return;
      pushed = clamp(pushed + by, 0, fresh ? needed : needed * FLICK_LIMIT);
    },
    /** Two hands or fingers, held this far past the edge since they closed. */
    hold(by: number): void {
      idle = 0;
      pushed = clamp(by, 0, needed);
    },
    /** How far through, 0 to 1. At 1 you are through. */
    update(dt: number): number {
      idle += dt;
      if (idle < stop && pushed > 0) steady += dt;
      if (idle > HOLD_SECONDS) pushed *= Math.exp(-dt / SLIP_TAU);
      if (idle > 1.5) {
        pushed = steady = 0;
        fresh = false;
      }
      return pushed >= needed * 0.999 ? 1 : pushed / needed;
    },
    reset(): void {
      pushed = steady = 0;
      idle = Infinity;
      fresh = false;
    },
  };
};
