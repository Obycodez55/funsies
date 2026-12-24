import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, Vector3, type Material } from "three";
import { clamp, lerp, smooth } from "../shared/math";
import { CLOTHS, keepWashing, washingNow } from "../shared/washing";
import { LIGHT_AT } from "./fall-path";
import { KIND, WASHING_LINE } from "./island-land";
import type { Spray } from "./island-spray";
import { passes, type Pickable } from "./island-touch";

/** The washing on the line. It is no good once it is soaked, so somebody had better bring it in. */

const [ACROSS, DOWN] = [11, 7];
const EACH = ACROSS * DOWN;
/** Seconds in the rain until each is soaked. The first to go gives you time to see what is happening. */
const SOAKS = [30, 24, 38, 27, 34];
/** Wetter than this, there is no saving it. */
const TOO_WET = 0.85;
const FLIGHT = 1.15;
/** Seconds after the rain until it all goes out again, and between one and the next. */
const DRY_AGAIN = 95;
const APART = 0.8;
/** Seconds for a soaked one to dry on the line. */
const DRIES = 90;

export interface WashingEvents {
  /** The rain has come, and it is all still out there. */
  caught(): void;
  /** One is on its way in. */
  saved(at: Vector3): void;
  /** Safe through the window. `all` if there is nothing left to save. */
  home(all: boolean): void;
}

export const createWashing = (material: Material, spray: Spray, events: WashingEvents) => {
  const before = washingNow();
  const cloths = CLOTHS.map(([from, wide, long, colour], i) => ({
    from, wide, long, colour: new Color(colour), fate: before[i]!,
    middle: WASHING_LINE.at(from + wide / 2).add(new Vector3(0, -long / 2, 0)),
    /** 0 on the line, 1 in the house, and which it is on its way to. */
    off: before[i] === "out" ? 0 : 1, to: before[i] === "out" ? 0 : 1,
    wet: 0, flap: 0, dripAt: 0,
  }));
  type Cloth = (typeof cloths)[number];

  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(cloths.length * EACH * 3), 3).setUsage(DynamicDrawUsage);
  const colour = new BufferAttribute(new Float32Array(cloths.length * EACH * 3), 3).setUsage(DynamicDrawUsage);
  const kind = new BufferAttribute(new Float32Array(cloths.length * EACH * 2), 2).setUsage(DynamicDrawUsage);
  const index: number[] = [];
  cloths.forEach((_, i) => {
    for (let j = 0; j < DOWN - 1; j++) {
      for (let k = 0; k < ACROSS - 1; k++) {
        const n = i * EACH + j * ACROSS + k;
        index.push(n, n + ACROSS, n + 1, n + 1, n + ACROSS, n + ACROSS + 1);
      }
    }
  });
  geometry.setAttribute("position", position);
  geometry.setAttribute("aColor", colour);
  geometry.setAttribute("aKind", kind);
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;

  const at = new Vector3();
  const centre = new Vector3();
  const tint = new Color();
  let time = 0;
  /** Lays one out, wherever it has got to. */
  const lay = (cloth: Cloth, i: number): void => {
    const { from, wide, long, wet, flap, off, middle } = cloth;
    // Heavy with water, it hangs lower and hardly stirs.
    const drop = long * (1 + 0.12 * wet);
    const flying = off > 0;
    const size = off >= 1 ? 0 : 1 - 0.72 * smooth(0.25, 1, off);
    const turn = off * 5.5;
    const tip = 1.3 * Math.sin(Math.PI * off);
    centre.lerpVectors(middle, LIGHT_AT, off * off * (3 - 2 * off));
    centre.y += 1.5 * Math.sin(Math.PI * off);
    centre.z += 1.3 * Math.sin(Math.PI * off);
    tint.copy(cloth.colour).multiplyScalar(1 - 0.4 * wet);
    for (let j = 0; j < DOWN; j++) {
      const down = j / (DOWN - 1);
      for (let k = 0; k < ACROSS; k++) {
        const n = i * EACH + j * ACROSS + k;
        at.copy(WASHING_LINE.at(from + (wide * k) / (ACROSS - 1)));
        at.x += 0.05 * Math.sin(k * 1.9 + j * 0.5);
        at.y -= drop * down;
        at.z += (0.03 + 0.012 * j) * Math.sin(k * 1.5 + from * 20) + flap * 0.42 * down * Math.sin(time * 13 + k * 0.5 - j * 0.9);
        if (flying) {
          // Tumbling over and over, crumpling as it goes.
          at.sub(middle);
          at.z += 0.16 * Math.sin(time * 17 + k * 0.8 + j * 1.1);
          const [x, z] = [at.x * Math.cos(turn) - at.z * Math.sin(turn), at.x * Math.sin(turn) + at.z * Math.cos(turn)];
          const y = at.y * Math.cos(tip) - z * Math.sin(tip);
          at.set(x, y, at.y * Math.sin(tip) + z * Math.cos(tip)).multiplyScalar(size).add(centre);
        }
        position.setXYZ(n, at.x, at.y, at.z);
        colour.setXYZ(n, tint.r, tint.g, tint.b);
        kind.setXY(n, KIND.plain, flying ? 0 : down * 1.1 * (1 - 0.7 * wet));
      }
    }
  };
  const layAll = (): void => {
    cloths.forEach(lay);
    geometry.computeVertexNormals();
    for (const each of [position, colour, kind]) each.needsUpdate = true;
  };
  layAll();

  const keep = (): void => keepWashing(cloths.map(({ fate }) => fate));
  let raining = false;
  let caught = false;
  /** Seconds since it last rained. */
  let dryFor = before.some((fate) => fate !== "out") ? 0 : Infinity;
  let seen = Date.now();
  let laid = 0;
  const savable = (cloth: Cloth): boolean => raining && cloth.fate === "out" && cloth.to === 0 && cloth.off === 0 && cloth.wet < TOO_WET;

  const pick: Pickable = {
    thing: "washing",
    hit(ray) {
      let best: { far: number; which: number } | null = null;
      cloths.forEach(({ middle, wide, long, off }, which) => {
        if (off > 0) return;
        const half = Math.min(wide * 2.6, long / 2) * 0.92;
        // Two balls cover one that is longer than it is wide, or wider than it is long.
        const spread = Math.max(long / 2, wide * 2.6) - half;
        const far = long / 2 > wide * 2.6
          ? Math.min(passes(ray, middle.x, middle.y + spread, middle.z, half), passes(ray, middle.x, middle.y - spread, middle.z, half))
          : Math.min(passes(ray, middle.x + spread, middle.y, middle.z, half), passes(ray, middle.x - spread, middle.y, middle.z, half));
        if (far < (best?.far ?? Infinity)) best = { far, which };
      });
      return best;
    },
  };

  return {
    ...pick,
    mesh,
    geometry,
    /** Whether a tap would bring any of it in. */
    get urgent(): boolean {
      return cloths.some(savable);
    },
    get busy(): boolean {
      return cloths.some(({ off, to, flap }) => off !== to || flap > 0.02);
    },
    /** The next one worth saving, or any that hangs there. */
    next(): number {
      const wanted = cloths.findIndex(savable);
      return wanted >= 0 ? wanted : cloths.findIndex(({ off }) => off === 0);
    },
    savable: (which: number): boolean => savable(cloths[which]!),
    where: (which: number): Vector3 => cloths[which]!.middle,
    /** Off the line and in through the window, if it is raining and not too late. */
    pull(which: number): "saved" | "soaked" | "flapped" {
      const cloth = cloths[which]!;
      if (savable(cloth)) {
        cloth.to = 1;
        cloth.fate = "dry";
        keep();
        events.saved(cloth.middle);
        return "saved";
      }
      cloth.flap = Math.max(cloth.flap, cloth.wet > 0.5 ? 0.3 : 1);
      if (cloth.wet < TOO_WET) return "flapped";
      for (let n = 0; n < 9; n++) {
        const { x, y, z } = cloth.middle;
        spray.throw({ x: x + (Math.random() - 0.5) * cloth.wide * 5, y: y - cloth.long * 0.4, z, vx: (Math.random() - 0.5) * 1.4, vy: -0.2, vz: (Math.random() - 0.3) * 1.6, life: 0.7, size: 0.07 + 0.05 * Math.random() });
      }
      return "soaked";
    },
    /** Nobody is looking at it now. Whatever you left out in the rain is brought in as it is. */
    leave(): void {
      if (!raining && !cloths.some(({ wet, off }) => wet >= TOO_WET && off === 0)) return;
      for (const cloth of cloths) {
        if (cloth.fate === "out" && cloth.wet > 0.15) {
          cloth.fate = "wet";
          cloth.wet = 0;
        }
        if (cloth.fate !== "out") cloth.off = cloth.to = 1;
      }
      dryFor = 0;
      keep();
      layAll();
    },
    /** `here` once you are down on the island. */
    update(dt: number, rain: number, here: boolean): void {
      const now = Date.now();
      // The clock went on while you were away.
      const gone = Math.max((now - seen) / 1000, dt);
      const away = gone > 3;
      seen = now;
      time += dt;
      const wasRaining = raining;
      raining = rain > 0.3;
      if (raining) dryFor = 0;
      else dryFor += gone;
      if (!raining) caught = false;
      else if (here && !caught) {
        caught = true;
        if (cloths.some(({ fate }) => fate === "out")) {
          for (const cloth of cloths) if (cloth.off === 0) cloth.flap = 1;
          events.caught();
        }
      }
      let changed = wasRaining !== raining;
      cloths.forEach((cloth, i) => {
        const { off, wet, flap } = cloth;
        if (raining && here && cloth.fate === "out" && off === 0) cloth.wet = Math.min(cloth.wet + (dt * rain) / SOAKS[i]!, 1);
        else if (!raining && off === 0) cloth.wet = Math.max(cloth.wet - gone / DRIES, 0);
        // While it blows, now and then one lifts.
        if (raining && off === 0 && cloth.flap < 0.05 && Math.random() < dt * 0.35) cloth.flap = 0.55 * (1 - 0.8 * wet);
        cloth.flap = cloth.flap < 0.02 ? 0 : cloth.flap * Math.exp(-dt / 0.7);
        if (cloth.to === 1 && off === 1 && dryFor > DRY_AGAIN + i * APART) {
          cloth.to = 0;
          cloth.fate = "out";
          cloth.wet = 0;
          if (away) cloth.off = 0;
          keep();
        }
        if (cloth.off !== cloth.to) {
          cloth.off = clamp(cloth.off + Math.sign(cloth.to - cloth.off) * (dt / FLIGHT), 0, 1);
          if (cloth.off === 1) events.home(cloths.every(({ fate }) => fate === "dry"));
          if (cloth.off === 0) cloth.flap = 0.7;
        }
        if (cloth.wet > 0.35 && cloth.off === 0 && dryFor < 25 && time > cloth.dripAt) {
          cloth.dripAt = time + lerp(1.4, 0.35, cloth.wet) * (0.6 + 0.8 * Math.random());
          const { x, y, z } = cloth.middle;
          spray.throw({ x: x + (Math.random() - 0.5) * cloth.wide * 4.6, y: y - cloth.long * 0.56, z, vx: 0, vy: -0.1, vz: 0, life: 0.6, size: 0.06 + 0.03 * Math.random() });
        }
        if (off !== cloth.off || flap !== cloth.flap) changed = true;
        else if (wet !== cloth.wet && time - laid > 0.25) changed = true;
      });
      if (!changed) return;
      laid = time;
      layAll();
    },
  };
};
export type Washing = ReturnType<typeof createWashing>;
