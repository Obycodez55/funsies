import {
  BufferAttribute, BufferGeometry, Color, InstancedMesh, Matrix4, Quaternion, Vector3, type Material,
} from "three";
import { IS_TOUCH } from "../shared/device";
import { smooth } from "../shared/math";
import { SEA_Y } from "./fall-path";
import { addPalm, createSolid, FALLS, FIRE_AT, HOUSE_AT, KIND, land, toPath } from "./island-land";

/**
 * Everything that grows, apart from the few palms with a place of their own. A
 * handful of plants, each drawn many times over in one go.
 */

type Pause = () => Promise<void>;

const createRandom = (seed: number) => (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
  return (seed >>> 8) / 0xffffff;
};

/**
 * A plant holds two sets of leaves: its own, and fewer, larger ones for its shadow
 * and its reflection, where nobody could count them.
 */
export const thin = (plant: BufferGeometry, on: boolean): void => {
  const { own, fewer } = plant.userData as { own?: number; fewer?: number };
  if (own && fewer) plant.setDrawRange(on ? own : 0, on ? fewer : own);
};

/** Collects leaves, each lit as part of the round of the plant, not as a flat scrap. */
const createLeaves = () => {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const kind: number[] = [];
  const index: number[] = [];
  /** Where each leaf begins, and the corners that make a simple one of it: foot, sides and tip. */
  const simple: Array<{ corners: [number, number, number, number]; grow: number }> = [];
  const [p, n] = [new Vector3(), new Vector3()];
  return {
    /**
     * A leaf from `at` to `tip`, folded a little along its middle, so each half
     * catches the light differently. `fine` ones are rounder, for close to.
     */
    leaf(at: Vector3, tip: Vector3, wide: Vector3, facing: Vector3, tint: Color, sway: number, bend = 0.12, fine = false): void {
      const first = position.length / 3;
      const across = wide.clone().normalize().multiplyScalar(0.6);
      const long = at.distanceTo(tip);
      const point = (k: number, side: number, lit: number): void => {
        p.copy(at).lerp(tip, k).addScaledVector(facing, long * bend * 4 * k * (1 - k)).addScaledVector(wide, side);
        n.copy(facing).addScaledVector(across, Math.sign(side)).normalize();
        position.push(p.x, p.y, p.z);
        normal.push(n.x, n.y, n.z);
        color.push(tint.r * lit, tint.g * lit, tint.b * lit * (2 - lit));
        kind.push(KIND.leaf, sway * (0.5 + 0.5 * k));
      };
      point(0, 0, 0.72);
      if (fine) {
        for (const [k, w, lit] of [[0.26, 0.86, 0.9], [0.60, 0.80, 1.08]] as const) for (const side of [w, -w]) point(k, side, lit);
        point(1, 0, 1.22);
        index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2, first + 2, first + 3, first + 4, first + 3, first + 5, first + 4);
        simple.push({ corners: [first, first + 1, first + 2, first + 5], grow: 1.6 });
      } else {
        point(0.42, 1, 1);
        point(0.42, -1, 1);
        point(1, 0, 1.2);
        index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
        simple.push({ corners: [first, first + 1, first + 2, first + 3], grow: Math.SQRT2 });
      }
    },
    /** One long leaf in a strip, bent up on both sides of its middle rib. */
    ribbon(row: Array<{ at: Vector3; facing: Vector3; side: Vector3; wide: number; k: number }>, tint: Color, sway: number): void {
      const first = position.length / 3;
      row.forEach(({ at, facing, side, wide, k }, j) => {
        for (const s of [-1, 0, 1]) {
          p.copy(at).addScaledVector(side, s * wide).addScaledVector(facing, Math.abs(s) * wide * 0.28);
          n.copy(facing).addScaledVector(side, -s * 0.5).normalize();
          const lit = (0.62 + 0.55 * k) * (s === 0 ? 1.35 : 1);
          position.push(p.x, p.y, p.z);
          normal.push(n.x, n.y, n.z);
          color.push(tint.r * lit, tint.g * lit, tint.b * lit);
          kind.push(KIND.leaf, sway * k * k);
        }
        if (j === 0) return;
        const b = first + j * 3;
        for (const c of [b, b + 1]) index.push(c - 3, c - 2, c, c - 2, c + 1, c);
      });
    },
    /** `fewer`: also with every second leaf alone, grown to cover for the one left out. */
    finish(fewer = false): BufferGeometry {
      const geometry = new BufferGeometry();
      if (fewer) {
        const own = index.length;
        const middle = new Vector3();
        for (let i = 0; i < simple.length; i += 2) {
          const { corners, grow } = simple[i]!;
          const first = position.length / 3;
          middle.fromArray(position, corners[0] * 3).add(p.fromArray(position, corners[3] * 3)).multiplyScalar(0.5);
          for (const corner of corners) {
            p.fromArray(position, corner * 3).sub(middle).multiplyScalar(grow).add(middle);
            position.push(p.x, p.y, p.z);
            for (let k = 0; k < 3; k++) {
              normal.push(normal[corner * 3 + k]!);
              color.push(color[corner * 3 + k]!);
            }
            kind.push(kind[corner * 2]!, kind[corner * 2 + 1]!);
          }
          index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
        }
        geometry.userData = { own, fewer: index.length - own };
        geometry.setDrawRange(0, own);
      }
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
      geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
      geometry.setAttribute("aColor", new BufferAttribute(new Float32Array(color), 3));
      geometry.setAttribute("aKind", new BufferAttribute(new Float32Array(kind), 2));
      geometry.setIndex(index);
      return geometry;
    },
  };
};

/** A round-headed tree or bush, 1 high, made of clumps. */
const makeTree = (seed: number, clumps: number, perClump: number, size: number, low: number, colour: number, bloom?: number, fine = false): BufferGeometry => {
  const random = createRandom(seed);
  const leaves = createLeaves();
  const dark = new Color(colour);
  const petal = bloom === undefined ? null : new Color(bloom);
  const tint = new Color();
  const heart = new Vector3(0, low + (1 - low) * 0.42, 0);
  for (let c = 0; c < clumps; c++) {
    const turn = c * 2.39996 + seed;
    const up = (c + 0.5) / clumps;
    const wide = 0.34 * Math.sqrt(1 - (up * 1.25 - 0.45) ** 2 * 0.8);
    const middle = new Vector3(Math.cos(turn) * wide, low + (1 - low) * (0.22 + 0.56 * up), Math.sin(turn) * wide);
    const round = 0.17 + 0.07 * random();
    for (let i = 0; i < perClump; i++) {
      const out = new Vector3(random() * 2 - 1, random() * 1.6 - 0.6, random() * 2 - 1).normalize();
      const at = middle.clone().addScaledVector(out, round * (0.65 + 0.35 * random()));
      // Leaves inside see less light.
      const depth = smooth(0.12, 0.46, at.distanceTo(heart)) * (0.65 + 0.35 * smooth(-0.6, 0.6, out.y));
      const facing = out.clone().multiplyScalar(0.6).add(at.clone().sub(heart).normalize()).normalize();
      const flower = petal !== null && depth > 0.6 && random() > 0.86;
      // Bright new leaves at the outside, and now and then one going over.
      tint.copy(flower ? petal : dark).multiplyScalar(flower ? 1 : 0.22 + 1.05 * depth * depth);
      if (!flower) tint.offsetHSL(0.035 * (random() - 0.6) - 0.02 * depth, 0, 0);
      const ahead = new Vector3(random() - 0.5, random() * 0.7 - 0.65, random() - 0.5).addScaledVector(out, 0.55).normalize();
      const side = ahead.clone().cross(out).normalize().multiplyScalar(size * 0.27);
      leaves.leaf(at, at.clone().addScaledVector(ahead, size * (0.8 + 0.4 * random())), side, facing, tint, 0.22 * at.y, 0.12, fine);
    }
  }
  return leaves.finish(true);
};

/** Long arching blades from one root. */
const makeTuft = (seed: number, blades: number, wide: number, spread: number, colour: number, parts: number): BufferGeometry => {
  const random = createRandom(seed);
  const leaves = createLeaves();
  const base = new Color(colour);
  const tint = new Color();
  for (let i = 0; i < blades; i++) {
    const turn = i * 2.39996 + random();
    const out = new Vector3(Math.cos(turn), 0, Math.sin(turn));
    const side = new Vector3(-out.z, 0, out.x);
    const [tall, lean] = [0.55 + 0.45 * random(), spread * (0.35 + 0.65 * random())];
    const along = (k: number): Vector3 => new Vector3(0, tall * (k * 1.25 - 0.25 * k * k - 0.35 * spread * k * k), 0).addScaledVector(out, lean * k * k + 0.05);
    for (let j = 0; j < parts; j++) {
      const [from, to] = [j / parts, (j + 1.25) / parts];
      const facing = new Vector3(0, 0.75, 0).addScaledVector(out, 0.45).normalize();
      tint.copy(base).multiplyScalar(0.45 + 0.75 * from + 0.25 * random());
      leaves.leaf(along(from), along(Math.min(to, 1.05)), side.clone().multiplyScalar(wide * (1 - 0.35 * from)), facing, tint, 0.28 * to, 0.02);
    }
  }
  return leaves.finish();
};

/** Broad, arching leaves with torn edges, folded along the middle: plantain. */
const makePlantain = (seed: number, blades: number, colour: number): BufferGeometry => {
  const random = createRandom(seed);
  const leaves = createLeaves();
  const base = new Color(colour);
  const tint = new Color();
  const [up, facing] = [new Vector3(0, 1, 0), new Vector3()];
  const rows = 9;
  for (let i = 0; i < blades; i++) {
    const turn = i * 2.39996 + random();
    const out = new Vector3(Math.cos(turn), 0, Math.sin(turn));
    const side = new Vector3(-out.z, 0, out.x);
    const [tall, lean, broad] = [0.62 + 0.38 * random(), 0.22 + 0.42 * random(), 0.085 + 0.035 * random()];
    const along = (k: number): Vector3 => new Vector3(0, tall * (1.5 * k - 0.72 * k * k), 0).addScaledVector(out, lean * (0.25 * k + k * k));
    tint.copy(base).multiplyScalar(0.8 + 0.4 * random());
    leaves.ribbon(Array.from({ length: rows + 1 }, (_, j) => {
      const k = j / rows;
      const ahead = along(k + 0.01).sub(along(k - 0.01)).normalize();
      facing.copy(side).cross(ahead).normalize();
      if (facing.dot(up) < 0) facing.negate();
      // A bare stalk first, then the blade.
      const blade = smooth(0.16, 0.34, k) * Math.sqrt(Math.max(1 - Math.max((k - 0.5) / 0.5, 0) ** 2.4, 0));
      return { at: along(k), facing: facing.clone(), side, wide: 0.008 + broad * blade * (0.90 + 0.18 * random()), k };
    }), tint, 0.30);
  }
  return leaves.finish();
};

/** Clear of the house, its yard, the way to the door, the fire and the falls. */
export const free = (x: number, z: number, room: number): boolean =>
  Math.hypot(x - HOUSE_AT.x, z - HOUSE_AT.z) > 3.4 + room && toPath(x, z) > 0.55 + room * 0.5 && Math.hypot((x + 3.7) / 3.4, (z + 21) / 1.3) > 1
  && Math.hypot(x - FIRE_AT.x, z - FIRE_AT.z) > 2.2 + room * 0.3 && (z > FALLS.lip + 3.5 || Math.abs(x - FALLS.x) > 2.3 + Math.max(room, 0) * 0.8);

interface Kind {
  make(pause: Pause): BufferGeometry | Promise<BufferGeometry>;
  count: number;
  /** Where to try: x from and to, z from and to. */
  area: [number, number, number, number];
  /** Height it grows at. */
  ground: [number, number];
  size: [number, number];
  room: number;
  seed: number;
  /** Too small to show in a shadow or a reflection. */
  fine?: boolean;
  /** Round the sides and the back: from in front, too far off for its shadow to matter. */
  far?: boolean;
  /** Not only leaves. */
  trunk?: boolean;
}

/** Behind the top of the hill, so out of sight from in front. */
const behindHill = (x: number, z: number): boolean => z < -54 && x > -27 && x < 0;

const palm = async (pause: Pause, seed: number, lean: number): Promise<BufferGeometry> => {
  const solid = createSolid();
  await addPalm(pause, solid, 0, 0, 8, [lean, 0.6], 15, seed, -0.2, false);
  return solid.finish();
};

const KINDS: Kind[] = [
  // The wood on the hill, in three kinds of tree.
  { make: () => makeTree(3, 15, 72, 0.080, 0.2, 0x37602a), count: 105, area: [-36, 8, -65, -36], ground: [2.0, 16], size: [3.2, 5.6], room: 3, seed: 5 },
  { make: () => makeTree(8, 12, 68, 0.088, 0.08, 0x4b732c), count: 85, area: [-36, 17, -64, -33], ground: [1.7, 16], size: [2.2, 3.9], room: 2.6, seed: 17 },
  { trunk: true, make: (pause) => palm(pause, 2.2, 2), count: 15, area: [-34, 16, -62, -32], ground: [1.2, 9], size: [0.75, 1.15], room: 2.5, seed: 23 },
  { trunk: true, make: (pause) => palm(pause, 5.1, -1.6), count: 7, area: [-27, -17, -28, -9], ground: [1.0, 5], size: [0.75, 1.2], room: 1, seed: 31 },
  // Bushes, some in flower, and broad-leaved plants round the clearing.
  { make: () => makeTree(21, 8, 66, 0.110, 0, 0x466f2b, undefined, true), count: 120, area: [-28, 20, -40, -3], ground: [1.15, 6], size: [0.8, 1.9], room: 0.6, seed: 41 },
  { make: () => makeTree(33, 7, 64, 0.108, 0, 0x3f682e, 0xd63a4e, true), count: 26, area: [-14, 14, -33, -20], ground: [1.15, 4], size: [0.8, 1.4], room: 0.3, seed: 57 },
  { make: () => makePlantain(4, 9, 0x5a8a30), count: 34, area: [-24, 15, -34, -5], ground: [1.1, 5], size: [1.3, 2.5], room: 0.5, seed: 63 },
  { make: () => makeTuft(9, 9, 0.022, 0.55, 0x748c3e, 2), count: 2100, area: [-27, 16, -36, -3], ground: [1.02, 5], size: [0.28, 0.72], room: -0.9, seed: 71, fine: true },
  // The same round the sides and the back.
  { make: () => makeTree(27, 8, 40, 0.142, 0, 0x4a7230, undefined, true), count: 85, area: [-36, 14, -65, -40], ground: [0.85, 7], size: [0.8, 2.0], room: 0.4, seed: 83, far: true },
  { make: () => makeTree(35, 7, 40, 0.136, 0, 0x3f682e, 0xf2b134, true), count: 26, area: [-34, 10, -64, -40], ground: [0.85, 5], size: [0.8, 1.5], room: 0.2, seed: 91, far: true },
  { make: () => makePlantain(12, 8, 0x5a8a30), count: 22, area: [-34, 6, -63, -42], ground: [0.9, 6], size: [1.3, 2.4], room: 0.2, seed: 97, far: true },
  { make: () => makeTuft(15, 8, 0.024, 0.55, 0x748c3e, 2), count: 1150, area: [-36, 14, -65, -36], ground: [0.8, 6], size: [0.3, 0.8], room: -0.9, seed: 103, fine: true },
  // Ferns and scrub that hold on to the cliff either side of the falls, and over the top of it.
  { make: () => makeTuft(31, 14, 0.075, 0.95, 0x4f8030, 4), count: 120, area: [-23, -4, -61, -54], ground: [1.0, 14], size: [0.7, 1.5], room: -0.2, seed: 109, fine: true },
  { make: () => makeTree(44, 7, 40, 0.148, 0, 0x426c2c, undefined, true), count: 55, area: [-23, -4, -60, -53.5], ground: [1.6, 14], size: [0.7, 1.7], room: 0.1, seed: 127, far: true },
];

/** Builds and plants it all. Fewer of everything where there is less to draw with. Each piece says if it is `fine`, and if it is `behind` the hill. */
export const plantIsland = async (leaves: Material, living: Material, software: boolean, pause: Pause): Promise<InstancedMesh[]> => {
  const share = software ? 0.2 : IS_TOUCH ? 0.65 : 1;
  const meshes: InstancedMesh[] = [];
  const up = new Vector3(0, 1, 0);
  const [at, size, turn] = [new Vector3(), new Vector3(), new Quaternion()];
  for (const kind of KINDS) {
    const geometry = await kind.make(pause);
    await pause();
    const wanted = Math.ceil(kind.count * share);
    const [near, behind]: [Matrix4[], Matrix4[]] = [[], []];
    const random = createRandom(kind.seed);
    const [x0, x1, z0, z1] = kind.area;
    for (let tries = 0; tries < wanted * 9 && near.length + behind.length < wanted; tries++) {
      if (tries % 100 === 99) await pause();
      const [x, z] = [x0 + (x1 - x0) * random(), z0 + (z1 - z0) * random()];
      const [keen, tall, way, broad] = [random(), random(), random(), random()];
      if (!free(x, z, kind.room)) continue;
      const height = land(x, z);
      if (height < kind.ground[0] || height > kind.ground[1]) continue;
      // They grow in company, with gaps between.
      if (keen > 0.45 + 0.55 * Math.sin(x * 0.75 + kind.seed) * Math.sin(z * 0.62 + kind.seed * 2) + 0.35) continue;
      const scale = kind.size[0] + (kind.size[1] - kind.size[0]) * tall * tall;
      at.set(x, SEA_Y + height - 0.04 * scale, z);
      turn.setFromAxisAngle(up, way * Math.PI * 2);
      size.set(scale * (0.85 + 0.4 * broad), scale, scale * (0.85 + 0.4 * broad));
      (behindHill(x, z) ? behind : near).push(new Matrix4().compose(at, turn, size));
    }
    for (const places of [near, behind]) {
      if (!places.length) continue;
      const mesh = new InstancedMesh(geometry, kind.trunk ? living : leaves, places.length);
      places.forEach((one, i) => mesh.setMatrixAt(i, one));
      mesh.frustumCulled = false;
      mesh.userData = { fine: !!kind.fine, far: !!kind.far, behind: places === behind, still: true };
      meshes.push(mesh);
    }
    await pause();
  }
  return meshes;
};
