import { Vector3, Vector4 } from "three";
import { clamp, lerp, smooth } from "../shared/math";
import { SEA_Y } from "./fall-path";
import { land } from "./island-land";
import { passes, type Ray } from "./island-touch";

export const BELLS = 4;
/** Where each keeps to, as shares of the water they have: clear of the canoe. */
const HOMES = [[0.52, 0.1], [-0.9, 0.0], [0.22, 0.5], [1.05, -0.3]] as const;
const SIZES = [1.15, 1.0, 0.9, 1.05];
/** One comes up every so often, for about this long. */
const RISE_EVERY = 8;
const RISE_SECONDS = 5;
const DEEP_ENOUGH = -1.2;
/** They come to a hand this near to where they live. */
const NOTICES = 11;

/** The jellyfish just under the water off the jetty: they are the way into the sea. */
export const createLure = () => {
  const at = HOMES.map(() => new Vector3(0, SEA_Y, 0));
  const uniforms = {
    uLure: { value: 0 },
    /** Where, how big, and how bright. */
    uBells: { value: HOMES.map(() => new Vector4()) },
    /** The middle of them, and how far they reach. */
    uBellsAt: { value: new Vector3() },
  };
  const flash = HOMES.map(() => 0);
  let on = false;
  let size = 1;
  let standing = 60;
  const middle = { x: 8, z: -3, wide: 6, long: 2.5 };
  let since = 0;
  let turn = 0;
  let hand: { x: number; z: number } | null = null;
  let placed = false;

  return {
    uniforms,
    at,
    set on(is: boolean) {
      on = is;
    },
    get on() {
      return on;
    },
    /** `eye` and `near` are how far off you stand, and the nearest water you see. A tall screen sees more of it, from further away. */
    fit(eye: number, near: number): void {
      const tall = smooth(15, 60, near);
      Object.assign(middle, { x: lerp(8, 0, tall), z: lerp(-2.6, 46, tall), wide: lerp(6, 4.6, tall), long: lerp(1.5, 9, tall) });
      standing = eye - middle.z;
      size = standing / (61 + 14 * tall);
      placed = false;
    },
    /** A hand over the water there, or none. */
    tempt(to: { x: number; z: number } | null): void {
      hand = on && to && Math.hypot(to.x - middle.x, to.z - middle.z) < NOTICES * size && land(to.x, to.z) < DEEP_ENOUGH ? to : null;
    },
    /** Which one that line of sight meets, or -1. */
    find(ray: Ray): number {
      if (!on) return -1;
      let [best, nearest] = [-1, Infinity];
      at.forEach(({ x, y, z }, i) => {
        const far = passes(ray, x, y, z, uniforms.uBells.value[i]!.z * 1.15);
        if (far < nearest) [best, nearest] = [i, far];
      });
      return best;
    },
    flash(which: number): void {
      flash.forEach((_, i) => (flash[i] = i === which ? 1 : 0.45));
    },
    /** `eye` is where you look from: coming closer doesn't make them giants. */
    update(dt: number, time: number, eye: Vector3): void {
      uniforms.uLure.value += ((on ? 1 : 0) - uniforms.uLure.value) * (1 - Math.exp(-dt / 1.6));
      if (on) since += dt;
      if (since > RISE_EVERY) {
        since = 0;
        turn = (turn + 1) % BELLS;
      }
      const up = smooth(0, 0.3, since / RISE_SECONDS) * (1 - smooth(0.6, 1, since / RISE_SECONDS));
      // The nearest comes right under the hand, so that it is there to touch.
      const away = at.map(({ x, z }) => (hand ? Math.hypot(x - hand.x, (z - hand.z) * 0.3) : 0));
      const first = away.indexOf(Math.min(...away));
      at.forEach((spot, i) => {
        const [x, z] = HOMES[i]!;
        const phase = time * (0.13 + 0.02 * i) + i * 2.4;
        let toX = middle.x + x * middle.wide + 1.3 * size * Math.sin(phase);
        let toZ = middle.z + z * middle.long + 0.6 * size * Math.cos(phase * 0.8 + i);
        if (hand) {
          // Round about it, not all in one place.
          const round = time * 0.35 + (i * Math.PI * 2) / BELLS;
          const apart = i === first ? 0 : size;
          toX = lerp(toX, hand.x + 3.3 * apart * Math.cos(round), i === first ? 1 : 0.85);
          toZ = lerp(toZ, hand.z + 7 * apart * Math.sin(round), i === first ? 1 : 0.85);
        }
        const k = placed ? 1 - Math.exp(-dt / (hand ? 1.1 + 0.25 * i : 2.5)) : 1;
        spot.x += (toX - spot.x) * k;
        spot.z += (toZ - spot.z) * k;
        flash[i]! *= Math.exp(-dt / 0.9);
        const risen = clamp((i === turn ? up : 0) + (hand ? 0.35 : 0), 0, 1);
        uniforms.uBells.value[i]!.set(spot.x, spot.z, SIZES[i]! * size * (1 + 0.28 * risen) * clamp(spot.distanceTo(eye) / standing, 0.35, 1), 0.62 + 0.38 * risen + 0.9 * flash[i]!);
      });
      placed = true;
      const reach = Math.max(...at.map(({ x, z }) => Math.hypot(x - middle.x, z - middle.z)));
      uniforms.uBellsAt.value.set(middle.x, middle.z, reach + 5 * size);
    },
  };
};
