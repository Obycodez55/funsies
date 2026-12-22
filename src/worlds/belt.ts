import {
  InstancedBufferAttribute,
  Quaternion,
  Vector3,
  type InstancedMesh,
  type Object3D,
  type PerspectiveCamera,
} from "three";
import { DEFAULT_HEAD_Z_CM } from "../shared/constants";
import { clamp } from "../shared/math";
import { DISC_EDGE, type Streak } from "./space-sights";

/**
 * The asteroid belt: a river of rubble streaming past underneath. It parts around
 * your hand or the mouse, and near the black hole rocks are pulled out of it, spiral
 * in, are torn into glowing streaks, and are gone.
 */

const CALM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Cm a second, for a rock of middling speed. */
const FLOW = CALM ? 0.22 : 1.9;

/** How near a hand has to pass, as a share of half the screen's height. */
const STIR_REACH = 0.3;
/** What pulls a rock back into the stream, and how soon it stops swinging. */
const REJOIN = 1.6;
const REJOIN_DRAG = 1.5;

/** Rocks a second that fall in by themselves, while you hold on, and after a click. */
const FALL_RATE = CALM ? 0 : 1.3;
const HELD_RATE = 9;
const FED_RATE = 14;
const MAX_FALLING = 48;
/** In black hole radii, as are all distances from it. */
const FAR_ENOUGH = 26;
const TORN_FROM = 9.6;
const TORN_BY = 7.4;
const SWALLOWED = 1.15;

interface Falling {
  /** Which piece of rubble, or -1 for one of the big rocks. */
  index: number;
  rock: { object: Object3D; scale: number; eaten: () => void } | null;
  r: number;
  angle: number;
  height: number;
  age: number;
  streak: Streak | null;
}

export interface BeltView {
  camera: PerspectiveCamera;
  /** Where hands or the mouse are on the screen, from -1 to 1. */
  hands: ReadonlyArray<{ x: number; y: number } | null>;
  /** How far space has been moved, in cm at Saturn's depth. */
  movedX: number;
  dropY: number;
  /** 0 to 1: how much of the view the black hole has. */
  hunger: number;
  holdingHole: boolean;
}

export const createBelt = (
  mesh: InstancedMesh,
  /** Half the width each rock drifts across before coming round again. */
  edges: number[],
  heroDistance: number,
  hole: { object: Object3D; streaks: Streak[]; flare: { value: number } },
) => {
  const count = mesh.count;
  const matrices = mesh.instanceMatrix.array as Float32Array;
  const shapes = matrices.slice();
  const heat = new InstancedBufferAttribute(new Float32Array(count), 1);
  mesh.geometry.setAttribute("aHeat", heat);

  const along = new Float32Array(count);
  const pace = Float32Array.from({ length: count }, (_, i) => 0.45 + 1.3 * ((i * 0.618034) % 1) ** 2);
  const offset = new Float32Array(count * 3);
  const speed = new Float32Array(count * 3);
  const isFalling = new Uint8Array(count);

  const falling: Falling[] = [];
  let time = 0;
  let due = 0;
  let fed = 0;
  let lastHands: Array<{ x: number; y: number } | null> = [];

  const p = new Vector3();
  const before = new Vector3();
  const facing = new Quaternion();
  /** One black hole radius, in the scene's own cm. */
  const unit = (): number => hole.object.scale.x / DISC_EDGE;

  const put = (i: number, at: Vector3, towards: Vector3 | null, stretch: number, size: number): void => {
    const m = i * 16;
    const thin = size / Math.sqrt(stretch);
    const extra = size * stretch - thin;
    for (let column = 0; column < 12; column += 4) {
      const x = shapes[m + column]!, y = shapes[m + column + 1]!, z = shapes[m + column + 2]!;
      const share = towards ? (x * towards.x + y * towards.y + z * towards.z) * extra : 0;
      matrices[m + column] = x * thin + (towards?.x ?? 0) * share;
      matrices[m + column + 1] = y * thin + (towards?.y ?? 0) * share;
      matrices[m + column + 2] = z * thin + (towards?.z ?? 0) * share;
    }
    matrices[m + 12] = at.x;
    matrices[m + 13] = at.y;
    matrices[m + 14] = at.z;
  };

  const startFalling = (at: Vector3, index: number, rock: Falling["rock"]): void => {
    p.copy(at).sub(hole.object.position).applyQuaternion(facing.copy(hole.object.quaternion).invert()).divideScalar(unit());
    falling.push({
      index, rock, r: Math.max(Math.hypot(p.x, p.z), TORN_FROM * 0.9), angle: Math.atan2(p.z, p.x), height: p.y, age: 0, streak: null,
    });
  };

  /** Take a piece of rubble that is close enough to see it go. */
  const pluckOne = (): boolean => {
    for (let tries = 0; tries < 40; tries++) {
      const i = Math.floor(Math.random() * count);
      const m = i * 16;
      if (isFalling[i] || Math.abs(matrices[m + 12]!) > edges[i]! * 0.85) continue;
      p.set(matrices[m + 12]!, matrices[m + 13]!, matrices[m + 14]!);
      if (p.distanceTo(hole.object.position) > FAR_ENOUGH * unit()) continue;
      isFalling[i] = 1;
      startFalling(before.copy(p), i, null);
      return true;
    }
    return false;
  };

  /** Follows everything on its way in. Returns the size of the largest thing swallowed. */
  const fall = (dt: number): number => {
    let swallowed = 0;
    for (let n = falling.length - 1; n >= 0; n--) {
      const f = falling[n]!;
      f.age += dt;
      const eager = Math.min(f.age / 1.4, 1);
      f.angle -= 12 * Math.pow(f.r, -1.5) * eager * dt;
      // Down to the disc first, then in.
      f.r -= ((1.1 + 8 / f.r) / (1 + f.height * f.height * 0.5)) * eager * dt;
      f.height *= Math.exp(-(1 + 4 / f.r) * eager * dt);
      const away = Math.hypot(f.r, f.height);
      const big = f.rock !== null;

      const torn = clamp((TORN_FROM - away) / (TORN_FROM - TORN_BY), 0, 1);
      if (torn > 0) {
        f.streak ??= hole.streaks.find((s) => !s.taken) ?? null;
        if (f.streak) {
          f.streak.taken = true;
          // Longer and hotter the further in it is.
          f.streak.shape.set(f.angle, f.r, 0.25 + 2.6 * clamp((9 - f.r) / 6, 0, 1), torn * (big ? 2.6 : 1));
        }
      }
      if (f.r <= SWALLOWED) {
        if (f.streak) {
          f.streak.taken = false;
          f.streak.shape.set(0, 0, 1, 0);
        }
        hole.flare.value = Math.min(hole.flare.value + (big ? 1.3 : 0.1), 2);
        swallowed = Math.max(swallowed, big ? 1 : 0.2);
        falling.splice(n, 1);
        f.rock?.eaten();
        if (f.index >= 0) {
          // Another comes into the belt from out of sight in its place.
          isFalling[f.index] = 0;
          offset.fill(0, f.index * 3, f.index * 3 + 3);
          speed.fill(0, f.index * 3, f.index * 3 + 3);
          heat.array[f.index] = 0;
          along[f.index] = NaN;
        }
        continue;
      }

      const place = (into: Vector3, r: number, angle: number): Vector3 =>
        into.set(Math.cos(angle) * r, f.height, Math.sin(angle) * r)
          .multiplyScalar(unit()).applyQuaternion(hole.object.quaternion).add(hole.object.position);
      place(p, f.r, f.angle);
      const left = Math.max(1 - torn, 0.0001);
      if (f.rock) {
        f.rock.object.position.copy(p);
        f.rock.object.scale.setScalar(f.rock.scale * left);
      } else {
        place(before, f.r + 0.03, f.angle + 0.03);
        const stretch = 1 + 3.5 * clamp((12.5 - away) / 4.5, 0, 1);
        put(f.index, p, before.sub(p).normalize(), stretch, left);
        heat.array[f.index] = clamp((12.5 - away) / 4, 0, 1) ** 2;
      }
    }
    return swallowed;
  };

  return {
    /** Send in a handful. */
    feed(): void {
      fed = Math.min(fed + 12, 30);
    },

    /** One of the big rocks has been let go near the black hole. */
    drop(object: Object3D, eaten: () => void): void {
      startFalling(before.copy(object.position), -1, { object, scale: object.scale.x, eaten });
    },

    update(dt: number, { camera, hands, movedX, dropY, hunger, holdingHole }: BeltView): number {
      time += dt;
      // Moving hands stir hard; one held still just makes a gap.
      const stirring = hands.flatMap((hand, i) => {
        if (!hand) return [];
        const last = lastHands[i];
        const moved = last && dt > 0 ? Math.hypot(hand.x - last.x, hand.y - last.y) / dt : 0;
        return [{ x: hand.x, y: hand.y, force: 14 + 26 * Math.min(moved, 3) }];
      });
      lastHands = hands.map((hand) => hand && { x: hand.x, y: hand.y });

      const scale = mesh.parent!.getWorldScale(before).x;
      const e = camera.projectionMatrix.elements;
      const aspect = e[5]! / e[0]!;
      const eye = camera.position;
      const settle = Math.exp(-REJOIN_DRAG * dt);

      for (let i = 0; i < count; i++) {
        if (isFalling[i]) continue;
        const m = i * 16;
        const o = i * 3;
        const z = shapes[m + 14]!;
        const edge = edges[i]!;
        const k = (DEFAULT_HEAD_Z_CM - z) / heroDistance;
        if (Number.isNaN(along[i]!)) along[i] = -shapes[m + 12]! - edge + movedX * k;
        along[i]! += FLOW * pace[i]! * k * dt;
        const slid = shapes[m + 12]! + along[i]! - movedX * k + edge;
        const x = slid - Math.floor(slid / (2 * edge)) * 2 * edge - edge;
        const y = shapes[m + 13]! - dropY * k + Math.sin(time * 0.5 * pace[i]! + i) * 0.22 * k;

        for (const hand of stirring) {
          const depth = eye.z - (z + offset[o + 2]!) * scale;
          if (depth < 5) continue;
          const dx = ((e[0]! * ((x + offset[o]!) * scale - eye.x)) / depth - e[8]! - hand.x) * aspect;
          const dy = (e[5]! * ((y + offset[o + 1]!) * scale - eye.y)) / depth - e[9]! - hand.y;
          const away = Math.hypot(dx, dy);
          if (away > STIR_REACH) continue;
          const push = (1 - away / STIR_REACH) * hand.force * k * dt;
          speed[o]! += (dx / (away + 0.02)) * push;
          speed[o + 1]! += (dy / (away + 0.02)) * push;
          speed[o + 2]! -= push * 0.6;
        }
        for (let axis = o; axis < o + 3; axis++) {
          speed[axis] = (speed[axis]! - offset[axis]! * REJOIN * dt) * settle;
          offset[axis]! += speed[axis]! * dt;
        }
        put(i, p.set(x + offset[o]!, y + offset[o + 1]!, z + offset[o + 2]!), null, 1, 1);
      }

      hole.flare.value *= Math.exp(-dt / 0.9);
      due += dt * (holdingHole ? HELD_RATE : FALL_RATE * clamp((hunger - 0.5) * 2, 0, 1));
      if (fed > 0) {
        const now = Math.min(fed, dt * FED_RATE);
        fed -= now;
        due += now;
      }
      while (due >= 1) {
        due--;
        if (falling.length >= MAX_FALLING || !pluckOne()) break;
      }
      const swallowed = fall(dt);
      mesh.instanceMatrix.needsUpdate = true;
      heat.needsUpdate = true;
      return swallowed;
    },
  };
};
