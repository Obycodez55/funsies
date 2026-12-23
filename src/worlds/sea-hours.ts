import { Vector3 } from "three";
import { clamp, lerp, smooth } from "../shared/math";
import { createHours } from "./island-hours";

/**
 * The light under water at each hour. By day it comes from above and the
 * jellyfish are lit through; by night most of it comes from them.
 */
type Rgb = [number, number, number];
interface Look {
  /** The water looking up, level, and down into the deep. */
  high: Rgb; mid: Rgb; low: Rgb;
  /** Shafts from the sun or moon, and the sky as seen through the surface. */
  beam: Rgb; sky: Rgb;
}
const NIGHT: Look = { high: [0.014, 0.070, 0.230], mid: [0.0035, 0.019, 0.092], low: [0.0012, 0.0048, 0.034], beam: [0.085, 0.20, 0.42], sky: [0.09, 0.20, 0.42] };
const BLUE: Look = { high: [0.060, 0.085, 0.330], mid: [0.008, 0.030, 0.150], low: [0.0025, 0.007, 0.052], beam: [0.14, 0.12, 0.26], sky: [0.36, 0.22, 0.50] };
const SUNDOWN: Look = { high: [0.340, 0.130, 0.235], mid: [0.018, 0.060, 0.205], low: [0.003, 0.012, 0.070], beam: [1.15, 0.46, 0.20], sky: [1.75, 0.62, 0.30] };
const GOLDEN: Look = { high: [0.170, 0.330, 0.340], mid: [0.006, 0.125, 0.250], low: [0.0015, 0.022, 0.085], beam: [1.45, 0.80, 0.26], sky: [1.95, 1.10, 0.42] };
const NOON: Look = { high: [0.034, 0.330, 0.560], mid: [0.0045, 0.120, 0.330], low: [0.001, 0.020, 0.105], beam: [0.80, 1.05, 0.98], sky: [0.90, 1.55, 1.80] };
const DAWN: Look = { high: [0.260, 0.270, 0.430], mid: [0.020, 0.100, 0.260], low: [0.005, 0.022, 0.095], beam: [0.62, 0.46, 0.44], sky: [0.95, 0.60, 0.60] };
const DAY: Array<[number, Look]> = [
  [0, NIGHT], [4.6, NIGHT], [5.6, BLUE], [6.4, DAWN], [8.5, NOON], [15.6, NOON], [17.5, GOLDEN], [18.4, SUNDOWN], [19.4, BLUE], [20.6, NIGHT], [24, NIGHT],
];
const COLOURS = ["high", "mid", "low", "beam", "sky"] as const;

export const createSeaHours = () => {
  const colour = Object.fromEntries(COLOURS.map((name) => [name, { value: new Vector3() }])) as Record<(typeof COLOURS)[number], { value: Vector3 }>;
  const above = createHours();
  /** Towards the sun or moon, bent by the surface. */
  const sun = { value: new Vector3(0, 1, 0) };
  const night = { value: 0 };
  const risen = { value: 0 };
  return {
    uniforms: { uHigh: colour.high, uMid: colour.mid, uLow: colour.low, uBeam: colour.beam, uSky: colour.sky, uSunIn: sun, uNight: night, uRisen: risen },
    set(time: number): void {
      const hour = ((time % 24) + 24) % 24;
      let i = 0;
      while (hour > DAY[i + 1]![0]) i++;
      const [from, a] = DAY[i]!;
      const [to, b] = DAY[i + 1]!;
      const k = (hour - from) / (to - from);
      for (const name of COLOURS) colour[name].value.set(lerp(a[name][0], b[name][0], k), lerp(a[name][1], b[name][1], k), lerp(a[name][2], b[name][2], k));
      above.set(time);
      const { x, y, z } = above.keyDir;
      // However low the sun, under water its light comes down steeply. Kept a little ahead of you, so you see the shafts.
      sun.value.set(clamp(x * 0.5, -0.3, 0.3), 0, clamp(z * 0.5, -0.45, 0.12));
      sun.value.y = Math.sqrt(Math.max(1 - sun.value.lengthSq(), 0.2)) + 0.2 * Math.max(y, 0);
      sun.value.normalize();
      night.value = Math.max(smooth(17.9, 19.6, hour), 1 - smooth(5.2, 7, hour));
      // They come up as the light goes, and sink away again with the first of it.
      risen.value = Math.max(smooth(17.6, 20.2, hour), 1 - smooth(4.8, 7.2, hour));
    },
  };
};
export type SeaHours = ReturnType<typeof createSeaHours>;
