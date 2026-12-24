import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, Matrix4, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, Vector3,
  type Material, CustomBlending, OneFactor, OneMinusSrcAlphaFactor } from "three";
import { clamp, lerp, smooth } from "../shared/math";
import { SEA_Y } from "./fall-path";
import { CROWNS, createSolid, FALLS, FIRE_AT, KIND, land, LANTERN_AT } from "./island-land";
import { addBall, addRod, createHerd, createRandom, face, NOWHERE } from "./island-shapes";
import { passes, type Pickable } from "./island-touch";
import type { Spray } from "./island-spray";

/** Things on and around the island that answer when you touch them. Birds have a place of their own. */

type Uniforms = Record<string, { value: unknown }>;

/* Palms and their coconuts ------------------------------------------------ */

const NUTS = 9;
const NUT_SIZE = 0.21;

export interface NutEvents {
  /** A coconut came down, on sand or in the water. */
  land(at: Vector3, hard: number, wet: boolean): void;
  /** One has stopped rolling. */
  rest(which: number, at: Vector3): void;
  /** One goes back up, to come down again. */
  reuse(which: number): void;
}

/** `shake` is where the leaves are being shaken, and how hard. Read by everything that grows. */
export const createPalms = (surface: Material, shake: { value: Vector3 }, events: NutEvents) => {
  const solid = createSolid();
  addBall(solid, [0, 0, 0], [1, 1.18, 1], 0x6f4d2b, 12);
  addBall(solid, [0, 1.08, 0], [0.42, 0.2, 0.42], 0x98845a, 7);
  const herd = createHerd(solid.finish(), surface, NUTS);
  const nuts = Array.from({ length: NUTS }, () => ({ at: new Vector3(), going: new Vector3(), spin: 0, rate: 0, age: Infinity, afloat: false, wait: 0, still: false, taken: false }));
  const [place, turn, size, tilt] = [new Matrix4(), new Quaternion(), new Vector3(), new Euler()];
  let next = 0;

  const pick: Pickable = {
    thing: "palm",
    hit(ray) {
      let best: { far: number; which: number } | null = null;
      CROWNS.forEach((crown, which) => {
        const far = passes(ray, crown.x, crown.y - 0.2, crown.z, 1.7);
        if (far < (best?.far ?? Infinity)) best = { far, which };
      });
      return best;
    },
  };
  return {
    ...pick,
    herd,
    get busy(): boolean {
      return shake.value.z > 0.01 || nuts.some(({ age }) => age < 6);
    },
    /** Leaves rustle, anywhere. */
    rustle(x: number, z: number, hard: number): void {
      shake.value.set(x, z, hard);
    },
    drop(which: number): void {
      const crown = CROWNS[which]!;
      const nut = nuts[next % NUTS]!;
      events.reuse(next++ % NUTS);
      nut.still = nut.taken = false;
      const way = Math.random() * Math.PI * 2;
      nut.at.set(crown.x + Math.cos(way) * 0.35, crown.y - 0.35, crown.z + Math.sin(way) * 0.35);
      nut.going.set(Math.cos(way) * (0.5 + 0.8 * Math.random()), 0, Math.sin(way) * (0.5 + 0.8 * Math.random()));
      nut.rate = 2 + 4 * Math.random();
      nut.age = 0;
      nut.afloat = false;
      nut.wait = 0.22;
    },
    /** Something has gone off with one. */
    carry(which: number, place: Matrix4): void {
      nuts[which]!.taken = true;
      herd.setMatrixAt(which, place);
      herd.instanceMatrix.needsUpdate = true;
    },
    update(dt: number, time: number): void {
      shake.value.z *= Math.exp(-dt / 0.55);
      const steps = Math.max(1, Math.ceil(dt / 0.012));
      const h = Math.min(dt, 0.1) / steps;
      nuts.forEach((nut, i) => {
        if (nut.age === Infinity || nut.taken) return;
        nut.age += dt;
        nut.wait -= dt;
        for (let s = 0; s < steps && nut.wait < 0 && h > 0; s++) {
          const { at, going } = nut;
          const ground = land(at.x, at.z);
          if (!nut.afloat && nut.age > 9 && going.lengthSq() < 0.001) break;
          going.y -= 22 * h;
          at.addScaledVector(going, h);
          if (ground < -0.12) {
            const under = SEA_Y - at.y + 0.06;
            if (under > 0) {
              if (!nut.afloat) {
                nut.afloat = true;
                events.land(at, clamp(-going.y / 14, 0.2, 1), true);
              }
              going.y += under * 190 * h;
              going.multiplyScalar(Math.exp(-3.2 * h));
              // The tide takes it along the shore, never up it.
              going.x += 0.10 * Math.sin(time * 0.11 + i) * h;
              going.z += 0.12 * h * (at.z > -30 ? 1 : -1);
            }
          } else if (at.y < SEA_Y + ground + NUT_SIZE * 0.9) {
            at.y = SEA_Y + ground + NUT_SIZE * 0.9;
            if (going.y < -2.5) events.land(at, clamp(-going.y / 16, 0.15, 1), false);
            going.y = going.y < -1.2 ? -going.y * 0.32 : 0;
            // It rolls downhill, and the sand soon stops it.
            going.x += (land(at.x - 0.15, at.z) - land(at.x + 0.15, at.z)) * 26 * h;
            going.z += (land(at.x, at.z - 0.15) - land(at.x, at.z + 0.15)) * 26 * h;
            const drag = Math.exp(-2.6 * h);
            going.x *= drag;
            going.z *= drag;
          }
          nut.spin += (nut.afloat ? 0.4 : going.y === 0 ? Math.hypot(going.x, going.z) / NUT_SIZE : nut.rate) * h;
        }
        if (!nut.still && !nut.afloat && nut.age > 1.2 && nut.going.lengthSq() < 0.03 && nut.at.y < SEA_Y + land(nut.at.x, nut.at.z) + NUT_SIZE) {
          nut.still = true;
          events.rest(i, nut.at);
        }
        const heading = Math.atan2(nut.going.x, nut.going.z);
        turn.setFromEuler(tilt.set(nut.spin, heading, 0, "YXZ"));
        herd.setMatrixAt(i, place.compose(nut.at, turn, size.setScalar(NUT_SIZE)));
      });
      herd.instanceMatrix.needsUpdate = true;
    },
  };
};

/* Crabs ------------------------------------------------------------------- */

const CRABS = 9;
export const createCrabs = (surface: Material) => {
  const solid = createSolid();
  addBall(solid, [0, 0.30, 0], [0.42, 0.20, 0.30], 0xa8472c, 12);
  addBall(solid, [0, 0.22, 0.02], [0.36, 0.13, 0.27], 0xf0b48a, 10);
  for (const s of [-1, 1]) {
    addRod(solid, [s * 0.12, 0.42, 0.22], [s * 0.15, 0.62, 0.27], 0.022, 0.018, 0x96402a, 5);
    addBall(solid, [s * 0.15, 0.65, 0.27], [0.05, 0.06, 0.05], 0x15100e, 7);
    addRod(solid, [s * 0.34, 0.28, 0.18], [s * 0.56, 0.34, 0.40], 0.05, 0.05, 0x96402a, 6);
    addBall(solid, [s * 0.52, 0.40, 0.54], [0.12, 0.10, 0.19], 0xc4603a, 8);
    for (let i = 0; i < 4; i++) {
      const z = 0.14 - i * 0.12;
      addRod(solid, [s * 0.34, 0.26, z], [s * 0.64, 0.38, z * 1.6], 0.035, 0.03, 0x9c4a30, 5);
      addRod(solid, [s * 0.64, 0.38, z * 1.6], [s * 0.84, 0.0, z * 2.0], 0.03, 0.012, 0x7f3a28, 5);
    }
  }
  const herd = createHerd(solid.finish(), surface, CRABS + 1);
  const random = createRandom(311);
  const crabs: Array<{ home: Vector3; at: Vector3; turn: number; toX: number; toZ: number; next: number; scared: number; size: number; deep: number }> = [];
  for (let tries = 0; crabs.length < CRABS && tries < 6000; tries++) {
    // Most of them on the beaches you see first.
    const front = crabs.length < 4;
    const [x, z] = front ? [-14 + 27 * random(), -21 + 6 * random()] : [-34 + 60 * random(), -64 + 56 * random()];
    const h = land(x, z);
    if (h < 0.22 || h > 0.75 || Math.hypot(x - FIRE_AT.x, z - FIRE_AT.z) < 1.4 || crabs.some(({ home }) => Math.hypot(home.x - x, home.z - z) < 3.4)) continue;
    const home = new Vector3(x, 0, z);
    crabs.push({ home, at: home.clone(), turn: random() * 0.8 - 0.4, toX: x, toZ: z, next: random() * 4, scared: 0, size: 0.34 + 0.12 * random(), deep: 0 });
  }
  const place = new Matrix4();
  const at = new Vector3();
  let running = false;
  const pick: Pickable = {
    thing: "crab",
    hit(ray) {
      let best: { far: number; which: number } | null = null;
      crabs.forEach((crab, which) => {
        if (crab.deep > 0.5) return;
        const far = passes(ray, crab.at.x, SEA_Y + land(crab.at.x, crab.at.z) + 0.15, crab.at.z, 0.34);
        if (far < (best?.far ?? Infinity)) best = { far, which };
      });
      return best;
    },
  };
  return {
    ...pick,
    herd,
    get busy(): boolean {
      return running;
    },
    where: (which: number): Vector3 => crabs[which]!.at.clone(),
    /** One more, that has plans of its own. */
    guest(place: Matrix4): void {
      herd.setMatrixAt(CRABS, place);
      herd.instanceMatrix.needsUpdate = true;
    },
    nearest(to: Vector3): number {
      let [best, least] = [0, Infinity];
      crabs.forEach((crab, i) => {
        const far = Math.hypot(crab.at.x - to.x, crab.at.z - to.z) + crab.scared * 10;
        if (far < least) [best, least] = [i, far];
      });
      return best;
    },
    /** They run for it, sideways, and dig themselves in. */
    scare(x: number, z: number, reach: number): number {
      let count = 0;
      for (const crab of crabs) {
        const far = Math.hypot(crab.at.x - x, crab.at.z - z);
        if (far > reach || crab.scared > 0) continue;
        crab.scared = 5.5 + 3 * random();
        const side = crab.at.x >= x ? 1 : -1;
        let run = 2.4;
        while (run > 0.4 && (land(crab.at.x + side * run, crab.at.z) < 0.15 || land(crab.at.x + side * run, crab.at.z) > 1.1)) run -= 0.3;
        crab.toX = crab.at.x + side * run;
        crab.toZ = crab.at.z;
        count++;
      }
      return count;
    },
    update(dt: number, time: number): void {
      running = false;
      crabs.forEach((crab, i) => {
        crab.next -= dt;
        crab.scared = Math.max(crab.scared - dt, 0);
        const [dx, dz] = [crab.toX - crab.at.x, crab.toZ - crab.at.z];
        const far = Math.hypot(dx, dz);
        const quick = crab.scared > 0;
        const step = Math.min((quick ? 5.2 : 0.75) * dt, far);
        if (far > 0.02) {
          crab.at.x += (dx / far) * step;
          crab.at.z += (dz / far) * step;
        } else if (!quick && crab.next < 0) {
          // A few steps to one side, a stop, and some of the way back.
          crab.next = 1 + 5 * random();
          const [x, z] = [crab.home.x + (random() - 0.5) * 2.6, crab.home.z + (random() - 0.5) * 0.6];
          const h = land(x, z);
          if (h > 0.14 && h < 0.95) [crab.toX, crab.toZ] = [x, z];
        }
        if (quick) running = true;
        crab.deep += ((quick && far < 0.05 && crab.scared > 0.6 ? 1 : 0) - crab.deep) * (1 - Math.exp(-dt / 0.16));
        const moving = far > 0.03;
        at.set(crab.at.x, SEA_Y + land(crab.at.x, crab.at.z) - 0.01 - crab.deep * crab.size * 0.8 + (moving ? 0.018 * Math.abs(Math.sin(time * 34 + i)) : 0), crab.at.z);
        face(place, at, Math.sin(crab.turn), 0, Math.cos(crab.turn), crab.size, (moving ? 0.07 * Math.sin(time * 31 + i) : 0) + 0.02 * Math.sin(time * 1.7 + i));
        herd.setMatrixAt(i, crab.deep > 0.97 ? NOWHERE : place);
      });
      herd.instanceMatrix.needsUpdate = true;
    },
  };
};

/* Dolphins ---------------------------------------------------------------- */

const POD = 3;
const LEAP_SECONDS = 1.35;
/** 2.7 long, curved as it is in the air. */
const makeDolphin = (): BufferGeometry => {
  const solid = createSolid();
  const [rings, sides] = [30, 14];
  const points: number[] = [];
  const index: number[] = [];
  const bend = (z: number): number => -0.085 * z * z;
  for (let i = 0; i <= rings; i++) {
    const k = i / rings;
    const z = -1.35 + 2.7 * k;
    // Tail stock, deep chest, melon, then the beak.
    const beak = smooth(0.875, 0.905, k);
    const wide = lerp(0.30 * Math.pow(Math.sin(Math.PI * Math.min(0.03 + k * 0.80, 1)), 0.9), 0.062 * Math.sqrt(Math.max(1 - (k - 0.9) / 0.1, 0.02)), beak);
    for (let j = 0; j < sides; j++) {
      const turn = (j / sides) * Math.PI * 2;
      points.push(Math.cos(turn) * wide * (k < 0.25 ? 0.7 + 1.2 * k : 1), bend(z) + Math.sin(turn) * wide * 1.06 - 0.05 * beak, z);
      if (i === rings) continue;
      const [a, b] = [i * sides + j, i * sides + ((j + 1) % sides)];
      index.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const body = new BufferGeometry();
  body.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  body.setIndex(index);
  body.computeVertexNormals();
  const [back, flank, belly] = [new Color(0x3c4d5c), new Color(0x7d909e), new Color(0xe8e6de)];
  const tint = new Color();
  solid.add(body, null, (i) => {
    const up = Math.sin(((i % sides) / sides) * Math.PI * 2);
    tint.copy(belly).lerp(flank, smooth(-0.62, -0.15, up)).lerp(back, smooth(0.0, 0.62, up));
    return [tint.r, tint.g, tint.b];
  }, KIND.plain);
  /** A fin as a flat curved blade: along its root, then out to its tip. */
  const fin = (root: [number, number, number], end: [number, number, number], tip: [number, number, number]): void => {
    const [a, b, c] = [new Vector3(...root), new Vector3(...end), new Vector3(...tip)];
    const middle = a.clone().lerp(c, 0.6).lerp(b, 0.12);
    const inside = b.clone().lerp(c, 0.5).lerp(a, 0.18);
    const blade = new BufferGeometry();
    blade.setAttribute("position", new BufferAttribute(new Float32Array([a, b, middle, inside, c].flatMap((v) => v.toArray())), 3));
    blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
    blade.computeVertexNormals();
    solid.add(blade, null, 0x3a4a58, KIND.plain);
  };
  fin([0, 0.27, 0.18], [0, 0.25, -0.24], [0, 0.62, -0.34]);
  for (const s of [-1, 1]) {
    fin([s * 0.21, -0.16, 0.52], [s * 0.21, -0.18, 0.28], [s * 0.60, -0.42, 0.10]);
    fin([0, bend(-1.30), -1.16], [0, bend(-1.36), -1.36], [s * 0.42, bend(-1.5) + 0.03, -1.58]);
  }
  return solid.finish();
};

export const createDolphins = (surface: Material, wet: (at: Vector3, strength: number, leaving: boolean) => void) => {
  const herd = createHerd(makeDolphin(), surface, POD);
  const pod = Array.from({ length: POD }, () => ({ from: new Vector3(), way: new Vector3(), t: Infinity, wait: 0, long: 7, tall: 2.4, roll: 0, out: false, back: true }));
  const [at, place] = [new Vector3(), new Matrix4()];
  let rest = 9;
  const deep = (x: number, z: number): boolean => land(x, z) < -1.0;
  const clear = (x: number, z: number, wx: number, wz: number, long: number): boolean => [-0.2, 0.2, 0.6, 1, 1.25].every((k) => deep(x + wx * long * k, z + wz * long * k));

  return {
    herd,
    get busy(): boolean {
      return pod.some(({ t }) => t < LEAP_SECONDS);
    },
    /** They come up out of deep water near a place, going across your view. False if it is too shallow, or they are still at it. */
    leap(near: Vector3, eye: Vector3, wait = 0.35): boolean {
      if (pod.some(({ t }) => t < LEAP_SECONDS)) return false;
      const [sx, sz] = [near.x - eye.x, near.z - eye.z];
      const far = Math.hypot(sx, sz);
      let side = Math.random() < 0.5 ? 1 : -1;
      for (const turn of [0, 0.4, -0.4, 0.9]) {
        for (const flip of [1, -1]) {
          const way = Math.atan2(sz, sx) + (Math.PI / 2 + turn) * side * flip;
          const [wx, wz] = [Math.cos(way), Math.sin(way)];
          if (!clear(near.x - wx * 3.5, near.z - wz * 3.5, wx, wz, 8)) continue;
          side *= flip;
          pod.forEach((one, i) => {
            const lag = (i - 1) * 1.7;
            one.way.set(wx, 0, wz);
            one.from.set(near.x - wx * (3.5 + i * 0.9) + (sx / far) * lag, 0, near.z - wz * (3.5 + i * 0.9) + (sz / far) * lag);
            one.t = -wait - i * 0.28 - 0.1 * Math.random();
            one.long = 6.2 + 1.2 * Math.random();
            one.tall = 2.1 + 1.0 * Math.random();
            one.roll = (Math.random() - 0.5) * 0.9;
            one.out = one.back = false;
          });
          rest = 22 + 20 * Math.random();
          return true;
        }
      }
      return false;
    },
    /** True when they would like to come up of their own accord. */
    update(dt: number): boolean {
      rest -= dt;
      const keen = rest < 0;
      if (keen) rest = 6;
      pod.forEach((one, i) => {
        if (one.t >= LEAP_SECONDS) return herd.setMatrixAt(i, NOWHERE);
        one.t += dt;
        if (one.t < 0) return herd.setMatrixAt(i, NOWHERE);
        const k = clamp(one.t / LEAP_SECONDS, 0, 1);
        const rise = one.tall * 4 + 4.4;
        at.copy(one.from).addScaledVector(one.way, one.long * k).setY(SEA_Y - 1.1 + rise * k * (1 - k));
        const climb = (rise * (1 - 2 * k)) / one.long;
        face(place, at, one.way.x, climb * 0.85, one.way.z, 1.15, one.roll * Math.sin(k * Math.PI));
        herd.setMatrixAt(i, place);
        if (!one.out && k > 0.13) {
          one.out = true;
          wet(at, 0.9, true);
        }
        if (!one.back && k > 0.88) {
          one.back = true;
          wet(at, 1.5, false);
        }
      });
      herd.instanceMatrix.needsUpdate = true;
      return keen;
    },
  };
};

/* The fire and the lantern ------------------------------------------------- */

export const createFire = (uniforms: Uniforms, spray: Spray) => {
  const blaze = uniforms.uBlaze as { value: number };
  /** Set by hand, or by the hour until then. */
  let lit: boolean | null = null;
  let burning = false;
  let flare = 0;
  let spark = 0;
  const flames = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform vec3 uEye;
      varying vec2 vAt;
      void main() {
        vAt = position.xy + vec2(0.0, 0.5);
        vec3 across = normalize(vec3(uEye.z - ${FIRE_AT.z.toFixed(2)}, 0.0, ${FIRE_AT.x.toFixed(2)} - uEye.x));
        vec3 p = vec3(${FIRE_AT.toArray().map((v) => v.toFixed(3)).join(", ")}) + across * position.x * 1.5 + vec3(0.0, vAt.y * 2.7, 0.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uBlaze, uLamp;
      varying vec2 vAt;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float soft(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
      }
      void main() {
        // Tongues that rise, lean and pinch off.
        vec2 p = vec2(vAt.x, vAt.y / max(0.35 + 0.65 * uBlaze, 0.05));
        float up = uTime * 2.6;
        float n = soft(vec2(p.x * 6.0, p.y * 4.0 - up)) * 0.6 + soft(vec2(p.x * 13.0 + 4.0, p.y * 8.5 - up * 1.8)) * 0.4;
        float lean = (soft(vec2(uTime * 1.3, p.y * 1.7 - uTime * 1.4)) - 0.5) * 0.42 * p.y;
        float wide = 0.40 * pow(max(1.0 - p.y, 0.0), 0.60) * smoothstep(-0.05, 0.12, p.y) + 0.01;
        float body = 1.0 - smoothstep(0.25, 1.05, abs(p.x + lean) / wide + (n - 0.40) * (0.9 + 2.6 * p.y));
        body *= 1.0 - smoothstep(0.70, 0.98, p.y + 0.5 * (n - 0.5));
        float heat = body * (1.10 - p.y) * (0.72 + 0.55 * n);
        vec3 color = mix(vec3(1.0, 0.13, 0.012), vec3(1.0, 0.62, 0.13), smoothstep(0.15, 0.75, heat)) * body * 1.05 + vec3(1.0, 0.72, 0.30) * smoothstep(0.55, 1.0, heat) * 0.75;
        // The air glows round it after dark.
        float r = length((vAt - vec2(0.0, 0.22)) * vec2(1.0, 0.75));
        color += vec3(1.0, 0.34, 0.07) * 0.14 * exp(-r * 7.0) * (1.0 - smoothstep(0.3, 0.5, r)) * uLamp;
        gl_FragColor = vec4(color * smoothstep(0.02, 0.25, uBlaze) * (0.55 + 0.45 * uLamp), 1.0);
      }`,
  }));
  flames.frustumCulled = false;
  flames.renderOrder = 400;
  const pick: Pickable = {
    thing: "fire",
    hit(ray) {
      const far = passes(ray, FIRE_AT.x, FIRE_AT.y + 0.55, FIRE_AT.z, 0.75);
      return far < Infinity ? { far, which: 0 } : null;
    },
  };
  const burst = (count: number): void => {
    for (let i = 0; i < count; i++) {
      const glow = 1.4 + 2 * Math.random();
      spray.throw({
        x: FIRE_AT.x + (Math.random() - 0.5) * 0.5, y: FIRE_AT.y + 0.4 + 0.5 * Math.random(), z: FIRE_AT.z + (Math.random() - 0.5) * 0.5,
        vx: (Math.random() - 0.4) * 1.5, vy: 1.6 + 3.4 * Math.random(), vz: (Math.random() - 0.5) * 1.2,
        life: 0.9 + 1.5 * Math.random(), size: 0.05 + 0.05 * Math.random(), colour: [glow, glow * 0.42, glow * 0.08], weight: 0,
      });
    }
  };
  return {
    ...pick,
    flames,
    blaze,
    /** Lights it or puts it out, and says which. */
    toggle(): boolean {
      lit = !burning;
      if (lit) {
        flare = 1;
        burst(26);
      } else for (let i = 0; i < 12; i++) spray.throw({ x: FIRE_AT.x, y: FIRE_AT.y + 0.4, z: FIRE_AT.z, vx: (Math.random() - 0.5) * 1.6, vy: 0.8 + 1.8 * Math.random(), vz: (Math.random() - 0.5) * 1.6, life: 1.8, size: 0.5 + 0.4 * Math.random(), weight: 0 });
      return lit;
    },
    update(dt: number, time: number, hour: number, calm = 1): void {
      // Whoever lives here lights it when the sun gets low.
      burning = lit ?? (hour > 17.4 || hour < 5.2);
      flare *= Math.exp(-dt / 0.5);
      const flicker = 0.86 + 0.08 * Math.sin(time * 11.3) + 0.06 * Math.sin(time * 17.9 + 1);
      blaze.value += ((burning ? (flicker + flare * 0.7) * calm : 0) - blaze.value) * (1 - Math.exp(-dt / (burning ? 0.09 : 0.35)));
      spark -= dt;
      if (burning && spark < 0 && dt > 0) {
        spark = 0.25 + 0.9 * Math.random();
        burst(1 + Math.floor(Math.random() * 2));
      }
    },
  };
};

export const createLantern = (lantern: { value: number }) => {
  let on = true;
  return {
    thing: "lantern" as const,
    hit: (ray: Parameters<Pickable["hit"]>[0]) => {
      const far = passes(ray, LANTERN_AT.x, LANTERN_AT.y, LANTERN_AT.z, 0.24);
      return far < Infinity ? { far, which: 0 } : null;
    },
    toggle(): boolean {
      return (on = !on);
    },
    update(dt: number): void {
      lantern.value += ((on ? 1 : 0) - lantern.value) * (1 - Math.exp(-dt / 0.09));
    },
  };
};

/* A shooting star ---------------------------------------------------------- */

const STAR_SECONDS = 1.15;
export const createStar = (uniforms: Uniforms) => {
  const [from, to, age] = [{ value: new Vector3(0, 1, 0) }, { value: new Vector3(1, 1, 0) }, { value: 2 }];
  const mesh = new Mesh(new PlaneGeometry(1, 1, 24, 1), new ShaderMaterial({
    uniforms: { ...uniforms, uFrom: from, uTo: to, uAge: age },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform vec3 uEye, uFrom, uTo;
      uniform float uAge;
      varying vec2 vAt;
      void main() {
        vAt = vec2(position.x + 0.5, position.y * 2.0);
        float head = 1.0 - pow(1.0 - clamp(uAge, 0.0, 1.0), 1.6), tail = max(head - 0.42 * smoothstep(0.0, 0.3, uAge), 0.0);
        vec3 dir = normalize(mix(uFrom, uTo, mix(tail, head, vAt.x)));
        vec3 side = normalize(cross(dir, uTo - uFrom));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(uEye + (dir + side * vAt.y * 0.0032) * 300.0, 1.0);
        gl_Position.z = gl_Position.w * 0.99995;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAge, uStar;
      varying vec2 vAt;
      void main() {
        float along = pow(vAt.x, 3.0), thin = exp(-pow(abs(vAt.y) / mix(0.12, 0.45, along), 2.0));
        gl_FragColor = vec4(mix(vec3(0.35, 0.65, 1.0), vec3(1.0, 0.97, 0.9), along) * along * thin * 3.4 * smoothstep(1.15, 0.7, uAge) * smoothstep(0.05, 0.4, uStar), 1.0);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  let rest = 12;
  const up = new Vector3(0, 1, 0);
  return {
    mesh,
    get busy(): boolean {
      return mesh.visible;
    },
    /** Falls through a place in the sky. */
    fall(through: Vector3): void {
      const side = new Vector3().crossVectors(through, up).normalize().multiplyScalar(Math.random() < 0.5 ? 1 : -1);
      const steep = 0.35 + 0.4 * Math.random();
      from.value.copy(through).addScaledVector(side, -0.17).addScaledVector(up, 0.17 * steep).normalize();
      to.value.copy(through).addScaledVector(side, 0.17).addScaledVector(up, -0.17 * steep).normalize();
      to.value.y = Math.max(to.value.y, 0.015);
      age.value = 0;
      mesh.visible = true;
      rest = 14 + 24 * Math.random();
    },
    update(dt: number, starry: number, forward: Vector3): void {
      age.value += dt / STAR_SECONDS;
      if (age.value > 1.2) mesh.visible = false;
      if (starry < 0.5) return;
      rest -= dt;
      if (rest < 0) this.fall(forward.clone().setY(0).normalize().addScaledVector(up, 0.10 + 0.12 * Math.random()).addScaledVector(new Vector3(-forward.z, 0, forward.x), (Math.random() - 0.5) * 0.3).normalize());
    },
  };
};

/* The falls at the back ---------------------------------------------------- */

export const FALLS_FOOT = new Vector3(FALLS.x, SEA_Y, FALLS.foot - 0.55);
export const createFalls = (uniforms: Uniforms, spray: Spray) => {
  const [across, along] = [22, 110];
  const points: number[] = [];
  const at: number[] = [];
  const index: number[] = [];
  const [from, to] = [FALLS.lip + 1.5, FALLS.foot - 0.35];
  const lip = land(FALLS.x, from);
  // It hangs over the rock from ledge to ledge, so it follows the ground, and spreads as it comes down.
  const rows = Array.from({ length: along + 1 }, (_, j) => {
    const z = lerp(from, to, j / along);
    return { z, high: Math.max(land(FALLS.x, z), 0) };
  });
  const lengths = rows.map(() => 0);
  for (let j = 1; j <= along; j++) lengths[j] = lengths[j - 1]! + Math.hypot(rows[j]!.high - rows[j - 1]!.high, rows[j]!.z - rows[j - 1]!.z);
  const long = lengths[along]!;
  for (let j = 0; j <= along; j++) {
    const { z } = rows[j]!;
    const k = lengths[j]! / long;
    // Ledges break it up: white where it lands.
    const flat = 1 - smooth(0.5, 2.2, Math.abs(rows[Math.min(j + 1, along)]!.high - rows[Math.max(j - 1, 0)]!.high) / ((from - to) / along) / 2);
    for (let i = 0; i <= across; i++) {
      const u = (i / across) * 2 - 1;
      const x = FALLS.x + u * (lerp(0.85, 2.35, smooth(0, 0.8, k)) + 0.10 * Math.sin(k * 13 + u)) + 0.18 * Math.sin(k * 6);
      points.push(x, SEA_Y + Math.max(land(x, z), land(x + 0.3, z) - 0.25, land(x - 0.3, z) - 0.25, rows[j]!.high - 0.3, -0.02) + 0.20 * (1 - 0.3 * u * u) + 0.05, z - 0.42 * smooth(0.03, 0.14, k) * (1 - smooth(0.9, 1, k)));
      at.push(u, k, flat);
      if (j < along && i < across) {
        const a = j * (across + 1) + i;
        index.push(a, a + across + 1, a + 1, a + 1, a + across + 1, a + across + 2);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute("aAt", new BufferAttribute(new Float32Array(at), 3));
  geometry.setIndex(index);
  const hand = { value: new Vector3(0, 0, 0) };
  const play = { value: 0 };
  const NOISE = /* glsl */ `
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float soft(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
      }`;
  const sheet = new Mesh(geometry, new ShaderMaterial({
    uniforms: { ...uniforms, uHand: hand },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aAt;
      uniform float uTime;
      varying vec3 vAt;
      void main() {
        vAt = aAt;
        // It comes down in pulses, and never hangs quite still.
        vec3 p = position;
        p.z -= (0.12 + 0.07 * sin(aAt.y * 34.0 - uTime * 9.0 + aAt.x * 2.0) + 0.05 * sin(aAt.y * 61.0 - uTime * 14.0)) * smoothstep(0.05, 0.3, aAt.y);
        p.x += 0.07 * sin(aAt.y * 11.0 - uTime * 2.7) * aAt.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLamp;
      uniform vec3 uUp, uKey, uKeyDir, uHand;
      varying vec3 vAt;
      ${NOISE}
      void main() {
        // Falling water speeds up, so its streaks grow longer on the way down.
        float fall = vAt.y * 6.0 - uTime * 2.1;
        float n = soft(vec2(vAt.x * 9.0, fall * 1.6)) * 0.5 + soft(vec2(vAt.x * 21.0 + 3.0, fall * 3.1)) * 0.3 + soft(vec2(vAt.x * 44.0, fall * 6.0)) * 0.2;
        float edge = 1.0 - smoothstep(0.55, 0.95, abs(vAt.x) + 0.7 * (n - 0.5) + 0.25 * (soft(vec2(vAt.x * 2.0 + 9.0, vAt.y * 9.0)) - 0.5));
        // It parts round a hand.
        vec2 off = (vAt.xy - uHand.xy) * vec2(1.4, ${long.toFixed(2)});
        off.x += 0.16 * (n - 0.5);
        // Below it the gap spreads, then the water closes again.
        float wide = 0.44 + 0.26 * smoothstep(0.0, 2.2, off.y);
        float down = max(off.y, 0.0), over = min(off.y, 0.0);
        float gap = length(vec2(off.x / wide, over / 0.42));
        float open = uHand.z * exp(-down * 0.30) * step(-1.6, off.y);
        float part = open * (1.0 - smoothstep(0.62, 1.0, gap));
        // It heaps up white where it is turned aside.
        float rim = open * smoothstep(0.62, 0.98, gap) * (1.0 - smoothstep(1.0, 1.7, gap));
        // Where it strikes a ledge it bursts, never in a straight line.
        float burst = vAt.z * smoothstep(0.30, 0.62, soft(vec2(vAt.x * 6.0, uTime * 3.4 + vAt.y * 40.0)));
        float thick = clamp(mix(0.22, 0.95, smoothstep(0.36, 0.66, n + 0.20 * burst)) * edge + 0.25 * smoothstep(0.86, 1.0, vAt.y) * edge + 0.55 * rim * edge, 0.0, 1.0) * (1.0 - part);
        vec3 light = uUp * 1.05 + uKey * (0.30 + 0.35 * max(uKeyDir.y, 0.0));
        vec3 color = mix(vec3(0.42, 0.62, 0.64), vec3(0.96, 0.98, 1.0), smoothstep(0.30, 0.72, n + 0.22 * burst)) * light;
        color = mix(color, light * 1.12, rim * 0.6);
        // The sun, or the moon, caught in it for a moment.
        float glint = smoothstep(0.80, 0.94, soft(vec2(vAt.x * 30.0, fall * 7.0))) * smoothstep(0.5, 0.9, soft(vec2(vAt.x * 5.0 + 7.0, vAt.y * 22.0 + uTime * 1.3)));
        color += uKey * glint * 0.9;
        // What glows in the sea glows here too, where the water is broken.
        float dark = smoothstep(0.30, 0.95, uLamp);
        color += vec3(0.02, 0.60, 0.52) * dark * (rim * 1.15 + 0.16 * smoothstep(0.55, 0.8, n) + 0.5 * uHand.z * exp(-dot(off, off) * 0.35));
        // Behind the water the rock is hollow, and little lights live there.
        vec2 cell = vec2(vAt.x * 7.0, vAt.y * ${(long * 5).toFixed(1)}), id = floor(cell);
        vec2 spot = fract(cell) - 0.16 - 0.68 * vec2(hash(id), hash(id + 9.0));
        float worm = step(0.45, hash(id + 3.0)) * exp(-dot(spot, spot) * 95.0) * (0.55 + 0.45 * sin(uTime * (1.0 + 2.0 * hash(id + 5.0)) + 6.3 * hash(id + 7.0)));
        vec3 hollow = uUp * vec3(0.035, 0.055, 0.055) + vec3(0.25, 1.0, 0.72) * worm * (1.1 + 1.3 * dark);
        float seen = part * smoothstep(1.0, 0.75, abs(vAt.x));
        float cover = thick * smoothstep(0.0, 0.05, vAt.y) * 0.94;
        gl_FragColor = vec4(mix(color, hollow, seen / max(seen + cover, 0.001)), max(cover, seen * 0.93));
      }`,
  }));
  sheet.frustumCulled = false;
  sheet.renderOrder = 300;

  // The pool boils under it, and rings of froth run out to the sea.
  const froth = new Mesh(new PlaneGeometry(8, 6.4).rotateX(-Math.PI / 2), new ShaderMaterial({
    uniforms: { ...uniforms, uPlay: play },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uLamp, uPlay;
      uniform vec3 uUp, uKey, uKeyDir;
      varying vec2 vAt;
      ${NOISE}
      void main() {
        vec2 p = vAt - vec2(0.2, 2.0);
        float far = length(p * vec2(0.72, 1.0)), turn = atan(p.y, p.x);
        float n = soft(p * 2.3 + vec2(0.0, uTime * 0.7)) * 0.55 + soft(p * 5.6 - vec2(uTime * 0.5, -uTime * 1.1)) * 0.45;
        float boil = smoothstep(1.7 + 0.5 * uPlay, 0.2, far + 1.1 * (n - 0.5)) * (0.45 + 0.75 * n);
        float ring = pow(0.5 + 0.5 * sin(far * 5.2 - uTime * 4.2 + 2.2 * n + sin(turn * 3.0)), 6.0) * smoothstep(0.42, 0.62, n) * exp(-far * 0.42);
        float white = clamp(boil + ring * (0.8 + 0.5 * uPlay), 0.0, 1.0) * smoothstep(4.0, 2.6, abs(vAt.x)) * smoothstep(3.2, 2.0, -vAt.y);
        float dark = smoothstep(0.30, 0.95, uLamp);
        vec3 color = 0.85 * (uUp + uKey * (0.30 + 0.5 * max(uKeyDir.y, 0.0))) + vec3(0.02, 0.60, 0.52) * dark * (0.12 + 0.9 * uPlay) * n;
        gl_FragColor = vec4(color, white * 0.86);
      }`,
  }));
  froth.position.set(FALLS_FOOT.x, SEA_Y + 0.05, FALLS.foot - 2.2);
  froth.renderOrder = 295;

  // Mist hangs over the pool, turned to face you, with a bow of colours in it.
  const veil = new Mesh(new PlaneGeometry(14, 7.5), new ShaderMaterial({
    uniforms: { ...uniforms, uPlay: play },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = position.xy + vec2(0.0, 3.75);
        vec4 middle = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 above = modelViewMatrix * vec4(0.0, vAt.y, 0.0, 1.0);
        gl_Position = projectionMatrix * (above + vec4(position.x * length(modelViewMatrix[0].xyz), 0.0, 0.0, 0.0));
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uPlay, uLamp;
      uniform vec3 uUp, uKey;
      varying vec2 vAt;
      ${NOISE}
      void main() {
        vec2 p = vAt;
        float n = soft(p * vec2(0.55, 0.8) - vec2(uTime * 0.10, uTime * 0.42)) * 0.6 + soft(p * vec2(1.3, 1.9) + vec2(uTime * 0.16, -uTime * 0.75)) * 0.4;
        float edge = smoothstep(7.0, 4.0, abs(p.x)) * smoothstep(7.4, 4.5, p.y);
        float body = exp(-pow(p.x / 3.0, 2.0) - p.y * 0.52) * smoothstep(-0.1, 0.5, p.y);
        float mist = clamp(body * smoothstep(0.22, 0.75, n) * (0.75 + 0.5 * uPlay), 0.0, 0.8) * edge;
        // Red outside, violet inside.
        float k = (length(p - vec2(1.3, -0.3)) - 3.9) / 1.0;
        vec3 bow = exp(-pow((k - vec3(0.78, 0.52, 0.27)) * 4.4, vec3(2.0))) + 0.10 * exp(-pow((k - 0.5) * 2.4, 2.0));
        // Broken by the mist it hangs in, and by moonlight nearly white.
        bow *= 0.35 + 0.9 * smoothstep(0.25, 0.7, n);
        bow = mix(bow, vec3(dot(bow, vec3(0.33))) * vec3(0.8, 0.95, 1.1), 0.72 * smoothstep(0.30, 0.95, uLamp));
        float shown = (0.10 + 0.20 * uPlay) * smoothstep(0.1, 1.2, p.y) * edge;
        gl_FragColor = vec4((uUp + uKey * 0.35) * mist + bow * (uKey * 0.30 + uUp * 0.25) * shown, mist);
      }`,
  }));
  veil.position.set(FALLS_FOOT.x, SEA_Y, FALLS.foot - 1.2);
  veil.renderOrder = 505;
  veil.frustumCulled = false;

  /** Where a hand is, across the water and down it. */
  const wet = new Vector3();
  const place = new Vector3();
  const reach = (at: Vector3): void => {
    let j = 0;
    while (j < along && SEA_Y + rows[j]!.high > at.y) j++;
    const k = lengths[j]! / long;
    wet.set(clamp((at.x - FALLS.x - 0.18 * Math.sin(k * 6)) / lerp(0.85, 2.35, smooth(0, 0.8, k)), -0.75, 0.75), clamp(k, 0.08, 0.92), 1);
    place.set(at.x, at.y, rows[j]!.z - 0.45);
  };
  let mist = 0;
  let held = false;
  let left = 0;
  let drip = 0;
  const middle = SEA_Y + lip * 0.5;
  const pick: Pickable = {
    thing: "falls",
    hit(ray) {
      let best = Infinity;
      for (let j = 6; j <= along; j += 13) best = Math.min(best, passes(ray, FALLS.x, SEA_Y + rows[j]!.high, rows[j]!.z, lerp(1.1, 2.1, j / along)));
      return best < Infinity ? { far: best, which: 0 } : null;
    },
  };
  return {
    ...pick,
    meshes: [froth, sheet, veil],
    middle,
    get busy(): boolean {
      return hand.value.z > 0.02;
    },
    /** Put a hand in it, for so many seconds, or until you let go. */
    part(at: Vector3, seconds = 0.5): void {
      reach(at);
      if (hand.value.z < 0.05) hand.value.set(wet.x, wet.y, 0);
      left = Math.max(left, seconds);
    },
    hold(on: boolean): void {
      held = on;
    },
    /** `near` is how much of it you can see and hear, 0 to 1. */
    update(dt: number, near: number): void {
      left -= dt;
      const inside = held || left > 0;
      if (inside) {
        const follow = 1 - Math.exp(-dt / 0.07);
        hand.value.x += (wet.x - hand.value.x) * follow;
        hand.value.y += (wet.y - hand.value.y) * follow;
        // Water flies off whatever is in its way.
        drip -= dt;
        if (drip < 0 && dt > 0) {
          drip = 0.035;
          for (const side of [-1, 1]) {
            spray.throw({ x: place.x + side * 0.4, y: place.y + 0.1, z: place.z, vx: side * (0.6 + 2.6 * Math.random()), vy: 1 + 3.4 * Math.random(), vz: -0.8 - 2.6 * Math.random(), life: 1.3, size: 0.07 + 0.09 * Math.random() });
          }
        }
      }
      hand.value.z += ((inside ? 1 : 0) - hand.value.z) * (1 - Math.exp(-dt / (inside ? 0.10 : 0.55)));
      play.value += ((inside ? 1 : 0) - play.value) * (1 - Math.exp(-dt / (inside ? 0.5 : 2.4)));
      for (const mesh of [froth, veil]) mesh.visible = near > 0.02;
      mist -= dt * near;
      if (mist > 0 || near < 0.05 || dt <= 0) return;
      mist = 0.045;
      const x = FALLS_FOOT.x + (Math.random() - 0.5) * 3.8;
      if (Math.random() < 0.45) spray.throw({ x, y: SEA_Y + 0.15, z: FALLS_FOOT.z, vx: (Math.random() - 0.5) * 1.2, vy: 0.6 + 1.0 * Math.random(), vz: -0.7 * Math.random(), life: 1.5, size: 0.45 + 0.5 * Math.random(), weight: 0 });
      else spray.throw({ x, y: SEA_Y + 0.05, z: FALLS_FOOT.z, vx: (Math.random() - 0.5) * 2.2, vy: 2 + 2.6 * Math.random(), vz: -1.6 * Math.random(), life: 0.7, size: 0.06 + 0.07 * Math.random() });
    },
  };
};
