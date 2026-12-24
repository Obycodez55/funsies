import { Vector3 } from "three";
import { clamp, lerp, smooth } from "../shared/math";

/**
 * The time of day on the island, and all the light that goes with it. Hours run
 * past 24 without starting over, so the sun never jumps.
 */

/** Where the sun goes down: ahead and a little to the right, over open water. */
export const SUNSET_TURN = 0.2;
export const SUNRISE = 6.2;
export const SUNSET = 18.45;
/** You arrive with the sun low over the water. */
export const ARRIVE_AT = 18.08;
/** The hour the clouds above are painted for, so the way down and up always joins. */
export const CLOUD_HOUR = 18.9;

type Rgb = [number, number, number];
interface Look {
  /** The sky: overhead, lower down, the band above the horizon, and the fire around the sun. */
  top: Rgb; mid: Rgb; band: Rgb; fire: Rgb;
  /** Clouds, where the light catches them and where it doesn't. */
  cloud: Rgb; shade: Rgb;
  /** What falls on things: straight from the sun or moon, from the sky, off the ground, and round the edges from a low sun. */
  key: Rgb; up: Rgb; down: Rgb; rim: Rgb;
  /** The sea where it is deep, and over sand. */
  deep: Rgb; shallow: Rgb;
  star: number;
  /** How much the lamps count for against everything else. */
  lamp: number;
}

const NIGHT: Look = {
  top: [0.006, 0.013, 0.040], mid: [0.014, 0.030, 0.078], band: [0.022, 0.034, 0.064], fire: [0, 0, 0],
  cloud: [0.085, 0.110, 0.170], shade: [0.012, 0.018, 0.040],
  key: [0.34, 0.46, 0.72], up: [0.050, 0.074, 0.150], down: [0.016, 0.020, 0.036], rim: [0.05, 0.07, 0.12],
  deep: [0.0016, 0.0055, 0.013], shallow: [0.006, 0.026, 0.036], star: 1, lamp: 1,
};
const BLUE: Look = {
  top: [0.010, 0.022, 0.070], mid: [0.030, 0.058, 0.150], band: [0.125, 0.070, 0.115], fire: [0.30, 0.10, 0.04],
  cloud: [0.14, 0.070, 0.085], shade: [0.020, 0.026, 0.060],
  key: [0, 0, 0], up: [0.095, 0.115, 0.235], down: [0.032, 0.030, 0.050], rim: [0.28, 0.11, 0.09],
  deep: [0.0022, 0.008, 0.018], shallow: [0.010, 0.040, 0.052], star: 0.62, lamp: 0.95,
};
const DUSK: Look = {
  top: [0.016, 0.028, 0.086], mid: [0.055, 0.074, 0.175], band: [0.36, 0.135, 0.150], fire: [0.85, 0.28, 0.07],
  cloud: [0.66, 0.20, 0.120], shade: [0.055, 0.040, 0.082],
  key: [0, 0, 0], up: [0.170, 0.165, 0.310], down: [0.075, 0.055, 0.072], rim: [0.98, 0.34, 0.15],
  deep: [0.003, 0.012, 0.022], shallow: [0.020, 0.070, 0.078], star: 0.16, lamp: 0.85,
};
const SUNDOWN: Look = {
  top: [0.034, 0.070, 0.235], mid: [0.105, 0.105, 0.245], band: [0.98, 0.270, 0.070], fire: [1.90, 0.54, 0.03],
  cloud: [1.75, 0.55, 0.22], shade: [0.24, 0.120, 0.190],
  key: [1.15, 0.40, 0.12], up: [0.390, 0.330, 0.470], down: [0.200, 0.130, 0.115], rim: [1.25, 0.48, 0.18],
  deep: [0.005, 0.022, 0.036], shallow: [0.045, 0.140, 0.140], star: 0, lamp: 0.62,
};
const GOLDEN: Look = {
  top: [0.036, 0.120, 0.370], mid: [0.095, 0.185, 0.340], band: [0.88, 0.370, 0.045], fire: [1.60, 0.62, 0.03],
  cloud: [1.75, 0.92, 0.42], shade: [0.40, 0.250, 0.290],
  key: [2.60, 1.28, 0.42], up: [0.500, 0.450, 0.540], down: [0.300, 0.205, 0.140], rim: [1.10, 0.50, 0.16],
  deep: [0.006, 0.040, 0.062], shallow: [0.070, 0.270, 0.260], star: 0, lamp: 0.42,
};
const AFTERNOON: Look = {
  top: [0.050, 0.165, 0.480], mid: [0.150, 0.330, 0.680], band: [0.46, 0.400, 0.310], fire: [0.30, 0.20, 0.09],
  cloud: [1.40, 1.25, 1.05], shade: [0.46, 0.50, 0.600],
  key: [2.30, 1.90, 1.32], up: [0.410, 0.520, 0.740], down: [0.300, 0.265, 0.205], rim: [0.10, 0.07, 0.04],
  deep: [0.005, 0.060, 0.115], shallow: [0.070, 0.430, 0.430], star: 0, lamp: 0.2,
};
const NOON: Look = {
  top: [0.040, 0.165, 0.540], mid: [0.125, 0.345, 0.780], band: [0.42, 0.420, 0.360], fire: [0, 0, 0],
  cloud: [1.38, 1.35, 1.30], shade: [0.50, 0.57, 0.690],
  key: [2.30, 2.12, 1.80], up: [0.400, 0.540, 0.800], down: [0.320, 0.300, 0.245], rim: [0, 0, 0],
  deep: [0.004, 0.066, 0.135], shallow: [0.065, 0.480, 0.490], star: 0, lamp: 0.12,
};
const MORNING: Look = {
  top: [0.055, 0.165, 0.440], mid: [0.170, 0.330, 0.620], band: [0.50, 0.420, 0.370], fire: [0.12, 0.08, 0.05],
  cloud: [1.42, 1.20, 1.00], shade: [0.44, 0.48, 0.600],
  key: [2.20, 1.72, 1.15], up: [0.360, 0.450, 0.660], down: [0.260, 0.225, 0.185], rim: [0, 0, 0],
  deep: [0.005, 0.054, 0.095], shallow: [0.070, 0.390, 0.380], star: 0, lamp: 0.25,
};
const DAWN: Look = {
  top: [0.034, 0.066, 0.190], mid: [0.105, 0.130, 0.290], band: [0.43, 0.220, 0.280], fire: [0.32, 0.15, 0.13],
  cloud: [0.95, 0.46, 0.44], shade: [0.17, 0.135, 0.230],
  key: [0.72, 0.34, 0.23], up: [0.270, 0.250, 0.410], down: [0.110, 0.090, 0.110], rim: [0.22, 0.11, 0.12],
  deep: [0.004, 0.022, 0.042], shallow: [0.034, 0.130, 0.150], star: 0.06, lamp: 0.7,
};

const DAY: Array<[number, Look]> = [
  [0, NIGHT], [4.5, NIGHT], [5.5, BLUE], [6.3, DAWN], [7.8, MORNING], [11, NOON], [14, NOON], [16.2, AFTERNOON],
  [17.75, GOLDEN], [18.42, SUNDOWN], [18.95, DUSK], [19.7, BLUE], [20.7, NIGHT], [24, NIGHT],
];
const COLOURS = ["top", "mid", "band", "fire", "cloud", "shade", "key", "up", "down", "rim", "deep", "shallow"] as const;

/** Round the horizon from straight ahead, to the right. */
const heading = (turn: number, lift: number, to: Vector3): Vector3 =>
  to.set(Math.sin(turn) * Math.cos(lift), Math.sin(lift), -Math.cos(turn) * Math.cos(lift));
/** It comes up behind you, over your right shoulder, and goes down ahead. */
const RISE_TURN = SUNSET_TURN + 2.4;

export const createHours = () => {
  const colour = Object.fromEntries(COLOURS.map((name) => [name, { value: new Vector3() }])) as Record<(typeof COLOURS)[number], { value: Vector3 }>;
  const star = { value: 0 };
  const lamp = { value: 0 };
  /** Whatever is lighting the place: which way it is, for shading, then where you see it. */
  const keyDir = { value: new Vector3(0, 1, 0) };
  const orbDir = { value: new Vector3(0, 1, 0) };
  /** Along the horizon to the sun, wherever it has got to. */
  const sunFlat = { value: new Vector3(0, 0, -1) };
  const orb = { value: new Vector3() };
  /** 1 while it is the moon. */
  const moon = { value: 0 };
  /** How hard it is raining, and how much of a rainbow it left. */
  const wet = { value: 0 };
  const bow = { value: 0 };
  let day = 0;
  /** Under a low grey sky: every colour nearer to grey, and the sun hardly there. */
  const cloudOver = (rain: number): void => {
    wet.value = rain;
    if (rain <= 0) return;
    const grey = (name: (typeof COLOURS)[number], from: (typeof COLOURS)[number], bright: number, most: number): void => {
      const { x, y, z } = colour[from].value;
      const level = (0.3 * x + 0.5 * y + 0.2 * z) * bright;
      colour[name].value.lerp(cool.set(0.88, 0.99, 1.13).multiplyScalar(level), rain * most);
    };
    grey("top", "mid", 0.78, 0.9);
    grey("band", "mid", 1.08, 0.9);
    grey("mid", "mid", 0.95, 0.88);
    grey("cloud", "cloud", 0.42, 0.9);
    grey("shade", "shade", 0.55, 0.85);
    grey("up", "up", 0.92, 0.6);
    grey("down", "down", 0.85, 0.5);
    grey("deep", "deep", 0.75, 0.6);
    grey("shallow", "shallow", 0.7, 0.55);
    colour.fire.value.multiplyScalar(1 - 0.94 * rain);
    colour.rim.value.multiplyScalar(1 - 0.85 * rain);
    colour.key.value.multiplyScalar(1 - lerp(0.88, 0.6, moon.value) * rain);
    orb.value.multiplyScalar(1 - 0.98 * rain);
    star.value *= 1 - rain;
    // Dim enough for a lit window to look warm.
    lamp.value = lerp(lamp.value, Math.max(lamp.value, 0.42), rain);
  };
  const cool = new Vector3();
  /** Dust on the wind: the blue goes milky, the far side of everything pale and tan, and the sun a soft disc. */
  const dustOver = (dust: number): void => {
    if (dust <= 0) return;
    const tan = (name: (typeof COLOURS)[number], bright: number, most: number): void => {
      const { x, y, z } = colour[name].value;
      const level = (0.3 * x + 0.5 * y + 0.2 * z) * bright;
      colour[name].value.lerp(cool.set(1.38, 1.0, 0.5).multiplyScalar(level), dust * most);
    };
    tan("top", 1.7, 0.92);
    tan("mid", 1.35, 0.95);
    tan("band", 1.2, 0.95);
    tan("cloud", 0.8, 0.75);
    tan("shade", 1.05, 0.85);
    tan("up", 1.0, 0.5);
    tan("deep", 0.95, 0.35);
    colour.fire.value.multiplyScalar(1 - 0.3 * dust);
    colour.key.value.multiplyScalar(1 - 0.22 * dust);
    orb.value.multiplyScalar(1 - 0.72 * dust);
    star.value *= 1 - 0.45 * dust;
  };

  return {
    uniforms: {
      uTop: colour.top, uMid: colour.mid, uBand: colour.band, uFire: colour.fire, uCloud: colour.cloud, uShade: colour.shade,
      uKey: colour.key, uUp: colour.up, uDown: colour.down, uRim: colour.rim, uDeep: colour.deep, uShallow: colour.shallow,
      uStar: star, uLamp: lamp, uKeyDir: keyDir, uOrbDir: orbDir, uSunFlat: sunFlat, uOrb: orb, uMoon: moon, uRain: wet, uBow: bow,
    },
    keyDir: keyDir.value,
    star,
    /** 0 in the dark, 1 in full sun. */
    get day(): number {
      return day;
    },
    set(time: number, rain = 0, rainbow = 0, dust = 0): void {
      const hour = ((time % 24) + 24) % 24;
      let i = 0;
      while (hour > DAY[i + 1]![0]) i++;
      const [from, a] = DAY[i]!;
      const [to, b] = DAY[i + 1]!;
      const k = (hour - from) / (to - from);
      for (const name of COLOURS) {
        colour[name].value.set(lerp(a[name][0], b[name][0], k), lerp(a[name][1], b[name][1], k), lerp(a[name][2], b[name][2], k));
      }
      star.value = lerp(a.star, b.star, k);
      lamp.value = lerp(a.lamp, b.lamp, k);
      day = smooth(6.2, 8.5, hour) * (1 - smooth(18.2, 19.3, hour));

      const along = clamp((hour - SUNRISE) / (SUNSET - SUNRISE), -0.05, 1.05);
      const turn = lerp(RISE_TURN, SUNSET_TURN, smooth(0.35, 0.93, along));
      const isMoon = hour > 19.4 || hour < 5.6;
      moon.value = isMoon ? 1 : 0;
      if (isMoon) {
        // It climbs out of the sea on the right and crosses low, where you can see it.
        const night = (((hour - 19.4) + 24) % 24) / 10.2;
        const seen = smooth(0, 0.12, night) * (1 - smooth(0.93, 1, night));
        const [at, lift] = [lerp(0.27, 0.09, night), 0.108 * Math.sin(Math.PI * clamp(night * 0.9 + 0.06, 0, 1)) - 0.004];
        heading(at, lift, orbDir.value);
        // Things are lit from higher than it hangs, or the ground would see nothing of it.
        heading(at + 0.5, 0.62, keyDir.value);
        colour.key.value.multiplyScalar(seen);
        orb.value.set(0.86, 0.90, 0.95).multiplyScalar(seen);
      } else {
        const lift = 1.15 * Math.sin(Math.PI * along);
        heading(turn, lift, orbDir.value);
        heading(turn, Math.max(lift, 0.05), keyDir.value);
        const up = smooth(-0.022, 0.012, lift);
        colour.key.value.multiplyScalar(up);
        // Redder and dimmer as it sinks into the haze.
        const low = 1 - smooth(0.06, 0.5, lift);
        orb.value.set(14, lerp(12.5, 4.6, low), lerp(10.5, 0.55, low)).multiplyScalar(lerp(1, 0.32, low));
      }
      // All the way round behind you overnight, while there is nothing to see of it.
      const late = hour > SUNSET ? hour - SUNSET : hour < SUNRISE ? hour + 24 - SUNSET : 0;
      heading(late > 0 ? lerp(SUNSET_TURN, RISE_TURN, smooth(3, 9, late)) : turn, 0, sunFlat.value);
      bow.value = rainbow * day * (1 - rain);
      // You mostly see it by daylight.
      dustOver(dust * (1 - rain) * lerp(0.35, 1, day));
      cloudOver(rain);
    },
  };
};
export type Hours = ReturnType<typeof createHours>;

/** "6:05 pm" */
export const clockText = (time: number): string => {
  const minutes = Math.round((((time % 24) + 24) % 24) * 12) * 5 % 1440;
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
};
