import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, IcosahedronGeometry, Matrix4, Quaternion, SphereGeometry, Vector3,
} from "three";
import { clamp, smooth } from "../shared/math";
import { LIGHT_AT, SEA_Y } from "./fall-path";

/**
 * Everything solid on the island, at about 1 cm to 80 cm. Heights here are
 * above the sea; x and z are the rig's own.
 */

/** What a surface is made of. The shader knows how each one takes the light. */
export const KIND = { plain: 0, land: 1, leaf: 2, tin: 3, glow: 4, wall: 5, stone: 6, bark: 7 } as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/** The house looks a little to the right, so you see its left side as well. */
export const HOUSE_TURN = 0.22;
export const HOUSE_FRONT = new Vector3(Math.sin(HOUSE_TURN), 0, Math.cos(HOUSE_TURN));
const HOUSE = { width: 5.4, height: 2.9, depth: 4, window: { x: -1.05, y: 1.6, width: 1, height: 1.15 } };
export const WINDOW_SIZE = HOUSE.window;
export const HOUSE_SIZE = HOUSE;
/** The middle of its floor. */
export const HOUSE_AT = LIGHT_AT.clone().sub(
  new Vector3(HOUSE.window.x, HOUSE.window.y, HOUSE.depth / 2 - 0.12).applyAxisAngle(new Vector3(0, 1, 0), HOUSE_TURN),
);
/** From the house's own space to the island's: its floor at 0, its front towards +z. */
export const HOUSE_PLACE = new Matrix4().makeRotationY(HOUSE_TURN).setPosition(HOUSE_AT);
const YARD = HOUSE_AT.y - SEA_Y - 0.3;
const DOOR = new Vector3(1.25, 0, HOUSE.depth / 2 + 0.7).applyAxisAngle(new Vector3(0, 1, 0), HOUSE_TURN).add(HOUSE_AT);

/** Where the water's edge can be stepped into: the end of the jetty. */
export const JETTY = { from: new Vector3(8.4, 0.85, -17.6), to: new Vector3(9.4, 0.8, -6.5) };
/** It hangs from the last post, out over the deepest water. */
export const LANTERN_AT = new Vector3(JETTY.to.x + 0.42, SEA_Y + 2.05, JETTY.to.z - 0.12);
/** A ring of stones on the sand, for a fire. */
export const FIRE_AT = new Vector3(1.6, SEA_Y + 0.65, -18.6);
export const CANOE_AT = { x: 6.1, z: -2.4, turn: -0.24 };

const bump = (x: number, z: number, cx: number, cz: number, rx: number, rz: number): number =>
  Math.exp(-(((x - cx) / rx) ** 2) - ((z - cz) / rz) ** 2);
const rough = (x: number, z: number): number =>
  Math.sin(x * 0.9 + z * 0.5 + 1) * 0.5 + Math.sin(x * 1.7 - z * 1.3) * 0.28 + Math.sin(z * 2.9 + x * 0.7) * 0.16 + Math.sin(x * 4.3 + z * 3.1) * 0.08;
/** Sharp-topped folds, for the hill. */
const crags = (x: number, z: number): number =>
  1 - Math.abs(Math.sin(x * 0.62 + 0.8 * Math.sin(z * 0.7))) * 0.7 - Math.abs(Math.sin(z * 0.95 + x * 0.55 + 1)) * 0.5 - Math.abs(Math.sin(x * 1.9 - z * 1.4)) * 0.2;
/** How far outside a rough oval you are; less than 0 inside it. */
const outside = (x: number, z: number, [cx, cz, rx, rz]: readonly [number, number, number, number]): number => {
  const [u, v] = [(x - cx) / rx, (z - cz) / rz];
  const turn = Math.atan2(v, u);
  return (Math.hypot(u, v) * (1 + 0.06 * Math.sin(turn * 3 + 1) + 0.045 * Math.sin(turn * 5 + cx) + 0.02 * Math.sin(turn * 11)) - 1) * Math.min(rx, rz);
};
/** The smaller of two, with the corner between them rounded off: that makes the coves. */
const blend = (a: number, b: number, round: number): number => {
  const k = Math.max(round - Math.abs(a - b), 0) / round;
  return Math.min(a, b) - (k * k * round) / 4;
};
/** The house's shore, the arm round the left of the bay, its near end by the glass, and the hill behind. */
const SHORES = [[0.5, -27, 14.5, 11], [-21.5, -19, 6.6, 13], [-18.6, -6, 6, 5], [-14, -49, 22, 15], [11, -36, 11, 8]] as const;
const ISLET = [26, -60, 6.5, 4.4] as const;

/** How far inland of the water's edge, or out from it. */
const inland = (x: number, z: number): number => {
  let d = outside(x, z, SHORES[0]);
  for (let i = 1; i < SHORES.length; i++) d = blend(d, outside(x, z, SHORES[i]!), 5);
  return -Math.min(d, outside(x, z, ISLET));
};

/** Round the back a stream drops off the hill into a small cove. The lip, then the foot. */
export const FALLS = { x: -13.4, lip: -58.0, foot: -59.5 };

/** Cuts the cliff and the pool under it into the hill. */
const cove = (x: number, z: number, ground: number): number => {
  if (z > FALLS.lip + 2.5) return ground;
  const off = Math.abs(x - FALLS.x);
  if (off > 11) return ground;
  // The rock stands in beds, each with a ledge to it.
  const beds = (1 - smooth(5.5, 10.5, off)) * smooth(-FALLS.lip - 2.5, -FALLS.lip - 1, -z) * smooth(0.5, 1.6, ground);
  if (beds > 0) {
    // The same all the way across where the water runs, so it falls clean.
    const over = FALLS.x + Math.sign(x - FALLS.x) * Math.max(off - 2.4, 0);
    const level = ground * 0.62 + 0.45 * Math.sin(over * 0.8 + 1) + 0.22 * Math.sin(over * 2.3);
    ground += ((Math.floor(level) + smooth(0.45, 0.95, level - Math.floor(level)) - level) / 0.62) * 0.75 * beds;
  }
  if (z > FALLS.lip) return ground;
  // It bows in where the water comes down, and the pool runs out to the sea.
  const bow = 0.10 * off * off * (1 - smooth(3, 6, off));
  const wide = 3.4 - 1.5 * smooth(61, 64, -z) + 0.4 * Math.sin(z * 1.7 + x * 0.3);
  const gone = smooth(-FALLS.lip, -FALLS.foot, -z - bow) * (1 - smooth(wide - 0.6, wide + 1.6, off));
  return gone > 0 ? ground + (Math.min(ground, -0.75 + 0.05 * off) - ground) * gone : ground;
};

/** Height of the ground above the sea. Below it, too: the shallows show through the water. */
export const land = (x: number, z: number): number => {
  const d = inland(x, z);
  if (d < 0) return Math.max(0.17 * d + 0.42 * Math.min(d + 10, 0), -7);
  const beach = 1.45 * (1 - Math.exp(-d / 4.4));
  const rise = smooth(1.5, 8, d);
  if (rise === 0) return cove(x, z, beach);
  const hill = bump(x, z, -15, -53, 11, 7.5) * 12.5 + bump(x, z, -25, -47, 7, 7) * 6 + bump(x, z, -3.5, -48, 8, 6) * 5.2 + bump(x, z, 9, -39, 7, 4.5) * 2.6;
  let ground = beach + rise * (
    hill + bump(x, z, -7.4, -31.8, 4.6, 3.6) * 2.4 + rough(x, z) * 0.34
      + crags(x, z) * (bump(x, z, -7.4, -31.8, 4.4, 3.6) * 1.1 + Math.min(hill, 6) * 0.16)
      + bump(x, z, -22.5, -13, 4, 7) * 1.5 + bump(x, z, 26.5, -60.5, 3.4, 2.6) * 3.4
  );
  const yard = 1 - smooth(3.2, 6, Math.hypot(x - HOUSE_AT.x, (z - HOUSE_AT.z) * 1.1));
  if (yard > 0) ground += (YARD - ground) * yard;
  return cove(x, z, ground);
};

/** Where the height map lies, for the water to know how deep it is. */
export const LAND_MAP = { x: -59, z: -88, width: 114, depth: 114, size: 384 };

/** Collects shapes into one piece, so the whole island is drawn in a single go. */
export const createSolid = () => {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const kind: number[] = [];
  const index: number[] = [];
  const at = new Vector3();
  const tint = new Color();
  return {
    /** `sway` is how far the wind moves each point. */
    add(geometry: BufferGeometry, place: Matrix4 | null, colour: number | ((i: number) => [number, number, number]), of: Kind, sway: (p: Vector3) => number = () => 0): void {
      const first = position.length / 3;
      const p = geometry.getAttribute("position");
      const n = geometry.getAttribute("normal");
      for (let i = 0; i < p.count; i++) {
        at.fromBufferAttribute(p, i);
        const bend = sway(at);
        if (place) at.applyMatrix4(place);
        position.push(at.x, at.y, at.z);
        at.fromBufferAttribute(n, i);
        if (place) at.transformDirection(place);
        normal.push(at.x, at.y, at.z);
        if (typeof colour === "number") color.push(...tint.set(colour).toArray());
        else color.push(...colour(i));
        kind.push(of, bend);
      }
      if (geometry.index) for (const i of geometry.index.array) index.push(first + i);
      else for (let i = 0; i < p.count; i++) index.push(first + i);
      geometry.dispose();
    },
    finish(): BufferGeometry {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
      geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
      geometry.setAttribute("aColor", new BufferAttribute(new Float32Array(color), 3));
      geometry.setAttribute("aKind", new BufferAttribute(new Float32Array(kind), 2));
      geometry.setIndex(new BufferAttribute(new Uint32Array(index), 1));
      return geometry;
    },
  };
};
export type Solid = ReturnType<typeof createSolid>;

export const put = (x: number, y: number, z: number, turn = new Euler(), size = 1): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(turn), new Vector3(size, size, size));

/** How far a point is from the trodden path between the jetty and the door. */
export const toPath = (x: number, z: number): number => {
  const [a, b] = [JETTY.from, DOOR];
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const k = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
  const bow = Math.sin(k * Math.PI) * 0.7;
  return Math.hypot(x - a.x - dx * k + bow, z - a.z - dz * k);
};

/** Steps from one place to another, finer wherever `step` says. */
const lines = (from: number, to: number, step: (at: number) => number): number[] => {
  const all = [from];
  while (all[all.length - 1]! < to) all.push(all[all.length - 1]! + step(all[all.length - 1]!));
  return all;
};

/** The whole ground as one sheet, finest where you look closest. */
const addGround = async (solid: Solid, pause: () => Promise<void>, coarse: number): Promise<void> => {
  const xs = lines(-38, 34, (x) => (Math.abs(x) < 17 ? 0.28 : Math.abs(x) < 28 ? 0.42 : 0.6) * coarse);
  const zs = lines(-68, 2, (z) => coarse * (z > -38 ? 0.26 : z < FALLS.lip + 1.8 && z > FALLS.foot - 1 ? 0.24 : 0.26 + (-38 - z) * 0.022));
  const [across, along] = [xs.length, zs.length];
  const heights = new Float32Array(across * along);
  for (let j = 0, i = 0; j < along; j++) {
    for (let k = 0; k < across; k++, i++) heights[i] = land(xs[k]!, zs[j]!);
    if (j % 8 === 7) await pause();
  }
  // Only what stands above the water, and the first step below it.
  const place = new Int32Array(heights.length).fill(-1);
  const kept: number[] = [];
  const index: number[] = [];
  const keep = (i: number): number => {
    if (place[i]! < 0) place[i] = kept.push(i) - 1;
    return place[i]!;
  };
  for (let j = 0; j < along - 1; j++) {
    for (let k = 0; k < across - 1; k++) {
      const a = j * across + k;
      const [b, c, d] = [a + 1, a + across, a + across + 1];
      if (Math.max(heights[a]!, heights[b]!, heights[c]!, heights[d]!) <= 0) continue;
      const [e, f, g, h] = [keep(a), keep(b), keep(c), keep(d)];
      index.push(e, g, f, f, g, h);
    }
    if (j % 40 === 39) await pause();
  }
  const points = new Float32Array(kept.length * 3);
  const normals = new Float32Array(kept.length * 3);
  const shade: Array<[number, number, number]> = [];
  const normal = new Vector3();
  const local = new Vector3();
  const up = new Vector3(0, 1, 0);
  for (const [n, i] of kept.entries()) {
    const [j, k] = [Math.floor(i / across), i % across];
    const at = (dk: number, dj: number): number => heights[clamp(j + dj, 0, along - 1) * across + clamp(k + dk, 0, across - 1)]!;
    const [x, z] = [xs[k]!, zs[j]!];
    points.set([x, SEA_Y + heights[i]!, z], n * 3);
    const [wide, long] = [xs[Math.min(k + 1, across - 1)]! - xs[Math.max(k - 1, 0)]!, zs[Math.min(j + 1, along - 1)]! - zs[Math.max(j - 1, 0)]!];
    normal.set((at(-1, 0) - at(1, 0)) / wide, 1, (at(0, -1) - at(0, 1)) / long).normalize().toArray(normals, n * 3);
    // Hollows, and the ground against the house, see less of the sky.
    const hollow = (at(-3, 0) + at(3, 0) + at(0, -3) + at(0, 3)) / 4 - heights[i]!;
    local.set(x - HOUSE_AT.x, 0, z - HOUSE_AT.z).applyAxisAngle(up, -HOUSE_TURN);
    const beside = Math.hypot(Math.max(Math.abs(local.x) - HOUSE.width / 2, 0), Math.max(Math.abs(local.z) - HOUSE.depth / 2, 0));
    shade.push([clamp(1 - hollow * 1.4, 0.45, 1.15) * (0.35 + 0.65 * smooth(0, 1.6, beside)), 1 - smooth(0.25, 0.75, toPath(x, z)), 0]);
    if (n % 1500 === 1499) await pause();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(points, 3));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setIndex(index);
  await pause();
  solid.add(geometry, null, (i) => shade[i]!, KIND.land);
};

/** Other islands, a long way out. The air between turns them blue. */
const addFarIsland = (solid: Solid, x: number, z: number, wide: number, tall: number, seed: number): void => {
  const [across, along] = [90, 8];
  const points: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= along; j++) {
    for (let k = 0; k <= across; k++) {
      const [u, v] = [(k / across) * 2 - 1, (j / along) * 2 - 1];
      const ridge = 0.55 + 0.25 * Math.sin(u * 3.1 + seed) + 0.14 * Math.sin(u * 7.7 + seed * 2) + 0.05 * Math.sin(u * 19 + seed) + 0.03 * Math.sin(u * 43 + v * 3);
      points.push(x + u * wide, SEA_Y - 0.4 + tall * ridge * (1 - u * u) ** 0.7 * (1 - v * v), z + v * wide * 0.25);
      if (j < along && k < across) {
        const a = j * (across + 1) + k;
        index.push(a, a + across + 1, a + 1, a + 1, a + across + 1, a + across + 2);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  solid.add(geometry, null, 0x46583a, KIND.plain);
};

/** A palm from the ground up. `lean` is where its crown ends up, from its foot. Those `near` you are drawn more finely. */
export const addPalm = async (pause: () => Promise<void>, solid: Solid, x: number, z: number, tall: number, lean: [number, number], fronds: number, seed: number, ground = SEA_Y + land(x, z) - 0.15, near = true): Promise<void> => {
  const foot = new Vector3(x, ground, z);
  const spine = (k: number): Vector3 => new Vector3(lean[0] * k * k, tall * k, lean[1] * k * k).add(foot);
  const points: number[] = [];
  const index: number[] = [];
  const [rings, sides] = [26, 7];
  for (let i = 0; i <= rings; i++) {
    const k = i / rings;
    const at = spine(k);
    // Old leaf scars ring the trunk, and it swells at the foot.
    const wide = tall * (0.0165 - 0.006 * k + 0.011 * Math.exp(-k * 14)) * (i % 2 ? 1.08 : 0.94);
    for (let s = 0; s < sides; s++) {
      const turn = (s / sides) * Math.PI * 2;
      points.push(at.x + Math.cos(turn) * wide, at.y, at.z + Math.sin(turn) * wide);
      if (i < rings) {
        const [a, b] = [i * sides + s, i * sides + ((s + 1) % sides)];
        index.push(a, a + sides, b, b, a + sides, b + sides);
      }
    }
  }
  const trunk = new BufferGeometry();
  trunk.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  trunk.setIndex(index);
  trunk.computeVertexNormals();
  const bark = [0x7a6653, 0x5c4a3b].map((of) => new Color(of).toArray() as [number, number, number]);
  solid.add(trunk, null, (i) => bark[Math.floor(i / sides) % 2]!, KIND.bark, (p) => ((p.y - foot.y) / tall) ** 2 * 0.35);

  const top = spine(1);
  const random = (i: number): number => {
    const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const up = new Vector3(0, 1, 0);
  let leaves: number[] = [];
  let facing: number[] = [];
  let shade: number[] = [];
  let corners: number[] = [];
  /** Hands over the fronds made so far. */
  const hang = (): void => {
    const crown = new BufferGeometry();
    crown.setAttribute("position", new BufferAttribute(new Float32Array(leaves), 3));
    crown.setAttribute("normal", new BufferAttribute(new Float32Array(facing), 3));
    crown.setIndex(corners);
    const light = shade;
    solid.add(crown, null, (i) => [light[i * 3]!, light[i * 3 + 1]!, light[i * 3 + 2]!], KIND.leaf, (p) => 0.35 + 0.16 * p.distanceTo(top));
    [leaves, facing, shade, corners] = [[], [], [], []];
  };
  const [young, old, dry] = [new Color(0x6b8a35), new Color(0x365a2b), new Color(0x54432e)];
  const [green, tint] = [new Color(), new Color()];
  const point = (p: Vector3, n: Vector3, light: number): void => {
    leaves.push(p.x, p.y, p.z);
    facing.push(n.x, n.y, n.z);
    tint.copy(green).multiplyScalar(light);
    shade.push(tint.r, tint.g, tint.b);
  };
  // Each leaflet, as how far along, how wide there, and how bright.
  const shape = near ? [[0, 0.45, 0.62], [0.28, 1, 0.92], [0.66, 0.78, 1.08], [1, 0, 1.25]] as const : [[0, 0.7, 0.7], [0.42, 1, 1], [1, 0, 1.2]] as const;
  for (let f = 0; f < fronds; f++) {
    const turn = f * 2.39996 + seed + 0.5 * (random(f + 90) - 0.5);
    // The newest stand up in the middle; the oldest hang, and the last of them have died.
    const age = (f + 0.5) / fronds;
    const long = tall ** 0.62 * (0.86 + 0.30 * random(f)) * (f === fronds - 1 && near && Math.floor(seed * 10) % 3 === 0 ? 0.6 : 1);
    const rise = 1.05 - 1.35 * age + 0.25 * (random(f + 40) - 0.5);
    const twist = 0.5 * (random(f + 60) - 0.5);
    const dead = near && Math.floor(seed * 10) % 3 === 0 && f === fronds - 1;
    green.copy(young).lerp(old, smooth(0, 0.55, age));
    if (dead) green.copy(dry);
    const out = new Vector3(Math.cos(turn), 0, Math.sin(turn));
    const flat = new Vector3(-out.z, 0, out.x);
    const fall = dead ? 1.05 : 0.42 + 0.35 * age;
    const along = (k: number): Vector3 => top.clone()
      .addScaledVector(out, long * (k * Math.cos(rise * 0.9) * (dead ? 0.6 : 1) - 0.12 * k * k))
      .addScaledVector(flat, long * twist * 0.35 * k * k)
      .addScaledVector(up, long * (Math.sin(rise * 0.9) * k - fall * k * k));
    const pairs = near ? 36 : 22;
    for (let i = 0; i < pairs; i++) {
      const k = 0.1 + 0.9 * (i / pairs);
      const [a, b] = [along(k), along(k + 0.9 / pairs)];
      const ahead = b.clone().sub(a).normalize();
      const over = flat.clone().cross(ahead).normalize();
      if (over.y < 0) over.negate();
      // It turns about its own rib as it goes out.
      const side = flat.clone().applyAxisAngle(ahead, twist * 2.2 * k);
      const crown = over.clone().applyAxisAngle(ahead, twist * 2.2 * k);
      const rib = 0.030 * (1 - k * 0.75);
      const [la, ra, lb, rb] = [a.clone().addScaledVector(side, -rib), a.clone().addScaledVector(side, rib), b.clone().addScaledVector(side, -rib), b.clone().addScaledVector(side, rib)];
      const root = leaves.length / 3;
      for (const p of [la, lb, rb, ra]) point(p, crown, 1.35);
      corners.push(root, root + 1, root + 2, root, root + 2, root + 3);
      const reach = long * 0.27 * Math.sin(Math.PI * Math.min(k * 0.86 + 0.16, 1)) ** 0.7 * (0.9 + 0.2 * random(f * 31 + i));
      for (const s of [-1, 1]) {
        const start = a.clone().lerp(b, 0.5 + 0.35 * (random(f * 70 + i * 3 + s) - 0.5));
        const droop = 0.30 + 0.35 * random(f * 50 + i + s * 7) + age * 0.35 + (dead ? 0.6 : 0);
        const lightness = 0.86 + 0.28 * random(f * 17 + i * 5 + s);
        const wide = (near ? 0.043 : 0.062) + 0.0052 * long;
        const at = (q: number): Vector3 => start.clone()
          .addScaledVector(side, s * reach * 0.80 * q)
          .addScaledVector(ahead, reach * (0.62 * q - 0.10 * q * q))
          .addScaledVector(crown, reach * 0.16 * q)
          .addScaledVector(up, -reach * droop * q * q);
        const lean = crown.clone().multiplyScalar(0.8).addScaledVector(side, s * 0.45);
        const first = leaves.length / 3;
        shape.forEach(([q, w, lit], j) => {
          const middle = at(q);
          const n = crown.clone().lerp(lean, q).addScaledVector(up, 0.15).normalize();
          const v = first + j * 2;
          point(middle.clone().addScaledVector(ahead, -wide * w), n, lit * lightness);
          if (j) corners.push(v - 2, v - 1, v);
          if (w === 0) return;
          point(middle.addScaledVector(ahead, wide * w), n, lit * lightness);
          if (j) corners.push(v - 1, v + 1, v);
        });
      }
    }
    if (f % 3 === 2) {
      hang();
      await pause();
    }
  }
  if (leaves.length) hang();
  if (!near) return;
  // Coconuts, tucked in under the leaves.
  for (let i = 0; i < 7; i++) {
    const turn = i * 2.4 + seed;
    const size = tall * (0.016 + 0.005 * random(i + 200));
    solid.add(new SphereGeometry(1, 10, 8), new Matrix4().makeScale(size, size * 1.2, size).setPosition(top.x + Math.cos(turn) * tall * 0.026, top.y - tall * (0.018 + 0.012 * random(i + 210)), top.z + Math.sin(turn) * tall * 0.026), i % 3 ? 0x71843a : 0x7a5a34, KIND.plain, () => 0.35);
  }
};

/** An even ball to break rocks from, its triangles sharing their corners so it shades smoothly. */
const roundStone = (detail: number): BufferGeometry => {
  const loose = new IcosahedronGeometry(1, detail);
  const from = loose.getAttribute("position").array;
  const known = new Map<number, number>();
  const points: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < from.length; i += 3) {
    const [x, y, z] = [from[i]!, from[i + 1]!, from[i + 2]!];
    const key = (Math.round((x + 1) * 5000) * 10007 + Math.round((y + 1) * 5000)) * 10007 + Math.round((z + 1) * 5000);
    let at = known.get(key);
    if (at === undefined) {
      at = points.length / 3;
      known.set(key, at);
      points.push(x, y, z);
    }
    index.push(at);
  }
  loose.dispose();
  const ball = new BufferGeometry();
  ball.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  ball.setIndex(index);
  return ball;
};

const addRock = (solid: Solid, ball: BufferGeometry, x: number, z: number, size: number, seed: number, sink = 0.35): void => {
  const rock = ball.clone();
  const p = rock.getAttribute("position");
  const at = new Vector3();
  const faces = Array.from({ length: 13 }, (_, i) => {
    const [turn, y] = [i * 2.39996 + seed * 5, 1 - (2 * (i + 0.5)) / 13];
    const v = Math.abs(Math.sin(i * 57.3 + seed * 91.7) * 4375.5) % 1;
    return { way: new Vector3(Math.cos(turn) * Math.sqrt(1 - y * y), y + 0.5 * (v - 0.5), Math.sin(turn) * Math.sqrt(1 - y * y)).normalize(), reach: 0.62 + 0.26 * v };
  });
  for (let i = 0; i < p.count; i++) {
    at.fromBufferAttribute(p, i);
    // Broken along flat faces first, then worn, so it has planes and edges.
    for (const { way, reach } of faces) {
      const over = at.dot(way) - reach;
      if (over > 0) at.addScaledVector(way, -over * 0.97);
    }
    const lump = 1.12 + 0.03 * Math.sin(at.x * 2.7 + seed) * Math.sin(at.y * 3.1 + seed * 2) + 0.012 * Math.sin(at.z * 6.3 + at.x * 5 + seed) + 0.008 * Math.sin(at.y * 13 + at.z * 9 + at.x * 7);
    p.setXYZ(i, at.x * lump * 1.2, at.y * lump * 0.78, at.z * lump * 1.05);
  }
  rock.computeVertexNormals();
  solid.add(rock, put(x, SEA_Y + Math.max(land(x, z), -0.5) + size * (0.6 - sink), z, new Euler(0, seed * 2, 0.15), size), 0x6b635c, KIND.stone);
};

const addHouse = (solid: Solid): void => {
  const { width, height, depth, window } = HOUSE;
  const house = HOUSE_PLACE;
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: number, turn = new Euler(), of: Kind = KIND.plain): void =>
    solid.add(new BoxGeometry(w, h, d), house.clone().multiply(put(x, y, z, turn)), colour, of);
  const [left, right] = [window.x - window.width / 2, window.x + window.width / 2];
  const [low, high] = [window.y - window.height / 2, window.y + window.height / 2];
  const front = depth / 2 - 0.1;
  // Just short of the roof, or its ribs would let the wall show through.
  const top = height - 0.12;
  const paint = 0xd9c7a4;
  box(width + 0.3, 0.7, depth + 0.3, 0, -0.35, 0, 0x7d746b);
  box(width, top, 0.2, 0, top / 2, -front, paint, new Euler(), KIND.wall);
  for (const s of [-1, 1]) box(0.2, height, depth - 0.4, s * (width / 2 - 0.1), height / 2, 0, paint, new Euler(), KIND.wall);
  box(left + width / 2, top, 0.2, (left - width / 2) / 2, top / 2, front, paint, new Euler(), KIND.wall);
  box(width / 2 - right, top, 0.2, (right + width / 2) / 2, top / 2, front, paint, new Euler(), KIND.wall);
  box(window.width, low, 0.2, window.x, low / 2, front, paint, new Euler(), KIND.wall);
  box(window.width, top - high, 0.2, window.x, (top + high) / 2, front, paint, new Euler(), KIND.wall);

  // The frame and a sill. The shutters hang loose, so they are made apart.
  const wood = 0x5d4a3a;
  const face = depth / 2;
  for (const s of [-1, 1]) {
    box(0.1, window.height + 0.2, 0.14, window.x + s * (window.width / 2 + 0.03), window.y, face, wood);
  }
  box(window.width + 0.2, 0.1, 0.14, window.x, high + 0.03, face, wood);
  box(window.width + 0.5, 0.09, 0.34, window.x, low - 0.03, face + 0.1, wood);
  box(0.045, window.height, 0.05, window.x, window.y, face - 0.04, wood);
  box(window.width, 0.045, 0.05, window.x, window.y + 0.14, face - 0.04, wood);
  box(1.05, 2.05, 0.08, 1.25, 1.03, face + 0.02, 0x3a6664);
  box(1.25, 0.1, 0.14, 1.25, 2.12, face + 0.02, wood);
  box(1.5, 0.22, 0.6, 1.25, -0.12, face + 0.4, 0x8a8077);
  box(1.8, 0.2, 0.5, 1.25, -0.32, face + 0.75, 0x8a8077);

  // A tin roof, ribbed down its slope.
  const [eave, rise, over] = [height - 0.12, 1.55, 0.55];
  const [half, run] = [width / 2 + over, depth / 2 + over];
  const ribs = 84;
  for (const s of [-1, 1]) {
    const points: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= ribs; i++) {
      const x = -half + (2 * half * i) / ribs;
      const lift = Math.sin((i / ribs) * Math.PI * 2 * 21) * 0.045;
      points.push(x, eave + rise + 0.1 + lift, 0, x, eave - (rise * over) / (depth / 2) + 0.1 + lift, s * run);
      if (i < ribs) {
        const a = i * 2;
        if (s > 0) index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
        else index.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
      }
    }
    const sheet = new BufferGeometry();
    sheet.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
    sheet.setIndex(index);
    sheet.computeVertexNormals();
    solid.add(sheet, house, 0x8b7468, KIND.tin);
    // The gable under it.
    const gable = new BufferGeometry();
    const x = s * (width / 2);
    gable.setAttribute("position", new BufferAttribute(new Float32Array([x, eave, -depth / 2, x, eave, depth / 2, x, eave + rise, 0]), 3));
    gable.setAttribute("normal", new BufferAttribute(new Float32Array([s, 0, 0, s, 0, 0, s, 0, 0]), 3));
    solid.add(gable, house, paint, KIND.wall);
  }
};

const addJetty = (solid: Solid): void => {
  const { from, to } = JETTY;
  const way = to.clone().sub(from);
  const turn = Math.atan2(way.x, way.z);
  const planks = Math.round(way.length() / 0.36);
  const random = (i: number): number => Math.abs(Math.sin(i * 91.7) * 4375.5) % 1;
  for (let i = 0; i <= planks; i++) {
    const at = from.clone().addScaledVector(way, i / planks);
    const shade = 0.75 + 0.45 * random(i);
    const wood = new Color(0x76695c).multiplyScalar(shade).getHex();
    solid.add(new BoxGeometry(1.75 + 0.18 * random(i + 9), 0.09, 0.3), put(at.x + 0.05 * (random(i + 4) - 0.5), SEA_Y + at.y + 0.03 * random(i + 2), at.z, new Euler(0, turn + 0.05 * (random(i + 1) - 0.5), 0)), wood, KIND.plain);
  }
  const side = new Vector3(Math.cos(turn), 0, -Math.sin(turn));
  for (let i = 0; i <= 4; i++) {
    for (const s of [-1, 1]) {
      const at = from.clone().addScaledVector(way, 0.02 + (i / 4) * 0.96).addScaledVector(side, s * 0.8);
      const above = i === 4 ? 0.75 : 0.12;
      solid.add(new CylinderGeometry(0.1, 0.12, at.y + above + 0.6, 7), put(at.x, SEA_Y + (at.y + above - 0.6) / 2, at.z, new Euler(0.03 * s, i, 0.04 * s)), 0x54483d, KIND.plain);
    }
  }
};

/** The things of whoever lives here. */
const addBelongings = (solid: Solid, standIns: Solid): void => {
  const random = (i: number): number => Math.abs(Math.sin(i * 57.3 + 1.7) * 9371.3) % 1;
  const house = HOUSE_PLACE;
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: number, turn = new Euler()): void =>
    solid.add(new BoxGeometry(w, h, d), house.clone().multiply(put(x, y, z, turn)), colour, KIND.plain);
  const tube = (from: Vector3, to: Vector3, wide: number, colour: number, sides = 6, into = solid): void => {
    const way = to.clone().sub(from);
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize());
    into.add(new CylinderGeometry(wide, wide, way.length(), sides), new Matrix4().compose(from.clone().lerp(to, 0.5), turn, new Vector3(1, 1, 1)), colour, KIND.plain);
  };
  const on = (x: number, z: number, above = 0): Vector3 => new Vector3(x, SEA_Y + land(x, z) + above, z);

  // Washing on a line, between the house and the trees.
  const [a, b] = [on(-1.2, -20.4, 2.1), on(-6.2, -21.6, 2.1)];
  for (const post of [a, b]) tube(post.clone().setY(post.y - 2.4), post.clone().setY(post.y + 0.1), 0.05, 0x5d4a3a);
  const sag = (k: number): Vector3 => a.clone().lerp(b, k).add(new Vector3(0, -0.9 * k * (1 - k), 0));
  for (let i = 0; i < 12; i++) tube(sag(i / 12), sag((i + 1) / 12), 0.012, 0xb9ac96, 3);
  const cloths: Array<[number, number, number, number]> = [[0.10, 0.17, 1.15, 0xd8d2c4], [0.31, 0.10, 0.75, 0xb8452f], [0.45, 0.15, 1.0, 0x3d7f8c], [0.64, 0.09, 0.62, 0xd9a441], [0.77, 0.13, 0.95, 0xe6dfd0]];
  for (const [from, wide, long, colour] of cloths) {
    const points: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= 6; j++) {
      for (let k = 0; k <= 10; k++) {
        const at = sag(from + (wide * k) / 10);
        points.push(at.x + 0.05 * Math.sin(k * 1.9 + j * 0.5), at.y - (long * j) / 6, at.z + (0.03 + 0.012 * j) * Math.sin(k * 1.5 + from * 20));
        if (j < 6 && k < 10) {
          const n = j * 11 + k;
          index.push(n, n + 11, n + 1, n + 1, n + 11, n + 12);
        }
      }
    }
    const cloth = new BufferGeometry();
    cloth.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
    cloth.setIndex(index);
    cloth.computeVertexNormals();
    solid.add(cloth, null, colour, KIND.plain, (p) => clamp((sag(from + wide / 2).y - p.y) / long, 0, 1) * 1.1);
  }

  // A water tank on legs beside the house, fed from the roof.
  const tank = new Vector3(3.75, 0, -0.5);
  for (const [x, z] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const) box(0.1, 1.5, 0.1, tank.x + x, 0.6, tank.z + z, 0x54483d);
  box(1.4, 0.1, 1.4, tank.x, 1.36, tank.z, 0x6a5847);
  solid.add(new CylinderGeometry(0.62, 0.66, 1.15, 20), house.clone().multiply(put(tank.x, 1.98, tank.z)), 0x2f4a52, KIND.plain);
  solid.add(new CylinderGeometry(0.2, 0.62, 0.16, 20), house.clone().multiply(put(tank.x, 2.63, tank.z)), 0x2b444b, KIND.plain);

  // A bench under the window, a pot by the door, a paddle and a bicycle-wheel of rope on the wall.
  box(1.5, 0.08, 0.42, -1.1, 0.18, 2.42, 0x7a6148);
  for (const x of [-1.7, -0.5]) box(0.09, 0.48, 0.36, x, -0.08, 2.42, 0x5d4a3a);
  for (const [x, z, size] of [[2.25, 2.45, 0.24], [0.42, 2.35, 0.19]] as const) {
    solid.add(new CylinderGeometry(size, size * 0.72, size * 1.7, 12), house.clone().multiply(put(x, size * 0.85 - 0.3, z)), 0xa14f32, KIND.plain);
  }
  box(0.07, 2.1, 0.05, 2.42, 1.15, 2.06, 0x9a8260, new Euler(0, 0, 0.13));
  box(0.24, 0.62, 0.045, 2.30, 2.0, 2.07, 0x9a8260, new Euler(0, 0, 0.13));

  // Fish traps and floats stacked on the sand near the jetty.
  for (const [i, [x, z, y]] of ([[6.2, -18.3, 0], [7.0, -18.8, 0], [6.55, -18.5, 0.5]] as const).entries()) {
    const at = on(x, z, y);
    const [w, h, d] = [0.72, 0.46, 0.52];
    const turn = new Euler(0, i * 0.5, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      solid.add(new BoxGeometry(0.045, h, 0.045), put(at.x, at.y + h / 2, at.z, turn).multiply(put((sx * w) / 2, 0, (sz * d) / 2)), 0x6f5b43, KIND.plain);
    }
    for (let k = 0; k < 5; k++) for (const s of [-1, 1]) {
      solid.add(new BoxGeometry(w, 0.026, 0.026), put(at.x, at.y + (h * k) / 4, at.z, turn).multiply(put(0, 0, (s * d) / 2)), 0x8d7756, KIND.plain);
      solid.add(new BoxGeometry(0.026, 0.026, d), put(at.x, at.y + (h * k) / 4, at.z, turn).multiply(put((s * w) / 2, 0, 0)), 0x8d7756, KIND.plain);
    }
    for (let k = 0; k < 6; k++) solid.add(new BoxGeometry(0.026, 0.026, d), put(at.x, at.y + h, at.z, turn).multiply(put(((k / 5) * 2 - 1) * (w / 2), 0, 0)), 0x8d7756, KIND.plain);
  }
  for (const [i, colour] of [0xc8512f, 0xe0b23e, 0xc8512f, 0xe8e0cf].entries()) {
    const at = on(5.2 + 0.32 * i, -17.9 + 0.22 * Math.sin(i * 2), 0.15);
    solid.add(new IcosahedronGeometry(0.17, 2), put(at.x, at.y, at.z), colour, KIND.plain);
  }

  // Logs leaning together in a ring of stones, and one to sit on.
  for (let i = 0; i < 9; i++) {
    const turn = (i / 9) * Math.PI * 2;
    solid.add(new IcosahedronGeometry(0.15 + 0.05 * random(i + 60), 1), put(FIRE_AT.x + Math.cos(turn) * 0.62, on(FIRE_AT.x + Math.cos(turn) * 0.62, FIRE_AT.z + Math.sin(turn) * 0.62, 0.05).y, FIRE_AT.z + Math.sin(turn) * 0.62), 0x6b635c, KIND.plain);
  }
  for (let i = 0; i < 6; i++) {
    const turn = i * 1.05 + 0.3;
    tube(on(FIRE_AT.x + Math.cos(turn) * 0.42, FIRE_AT.z + Math.sin(turn) * 0.42, 0.02), on(FIRE_AT.x - Math.cos(turn) * 0.08, FIRE_AT.z - Math.sin(turn) * 0.08, 0.62), 0.065, i % 2 ? 0x3a2c22 : 0x54402f);
  }
  tube(on(FIRE_AT.x - 1.9, FIRE_AT.z - 0.7, 0.17), on(FIRE_AT.x - 1.2, FIRE_AT.z - 1.8, 0.19), 0.2, 0x7a6550, 9, standIns);

  // An old boat pulled up under the palms on the left, and what the tide left behind.
  const boat = buildCanoe();
  const beached = on(-15.6, -14.2, 0.32);
  const colours = boat.getAttribute("aColor");
  solid.add(boat, put(beached.x, beached.y, beached.z, new Euler(0.05, 0.62, 0.24), 0.82), (i) => [colours.getX(i) * 0.75 + 0.05, colours.getY(i) * 0.6 + 0.05, colours.getZ(i) * 0.55 + 0.04], KIND.plain);
  tube(on(-9.8, -17.6, 0.1), on(-12.2, -18.3, 0.28), 0.14, 0x9c8e7c, 8, standIns);
  tube(on(-11.0, -17.9, 0.2), on(-10.5, -18.5, 0.62), 0.06, 0x9c8e7c, 6, standIns);
  for (let i = 0; i < 9; i++) {
    const at = on(-9 + 17 * random(i), -18.6 - 2.2 * random(i + 20), 0.08);
    solid.add(new IcosahedronGeometry(0.13 + 0.05 * random(i + 9), 2), put(at.x, at.y, at.z), i % 3 ? 0x6a4a2e : 0x7d8a3a, KIND.plain);
  }
  // Flat stones up to the door.
  for (let i = 0; i < 8; i++) {
    const k = i / 7;
    const at = JETTY.from.clone().lerp(DOOR, k);
    const x = at.x - Math.sin(k * Math.PI) * 0.7 + 0.2 * (random(i + 3) - 0.5);
    solid.add(new CylinderGeometry(0.34 + 0.08 * random(i), 0.38, 0.1, 9), put(x, SEA_Y + land(x, at.z) + 0.02, at.z, new Euler(0, i, 0)), 0x9a9084, KIND.plain);
  }

  // The lantern at the end of the jetty.
  const post = new Vector3(JETTY.to.x + 0.75, SEA_Y + 2.4, JETTY.to.z - 0.12);
  tube(post.clone().setY(SEA_Y + 0.4), post, 0.06, 0x54483d);
  tube(post, LANTERN_AT.clone().setY(post.y), 0.035, 0x54483d);
  tube(LANTERN_AT.clone().setY(post.y), LANTERN_AT.clone().setY(LANTERN_AT.y + 0.16), 0.012, 0x2a2622, 4);
  solid.add(new CylinderGeometry(0.085, 0.085, 0.2, 10), put(LANTERN_AT.x, LANTERN_AT.y, LANTERN_AT.z), 0xffa850, KIND.glow);
  for (const [y, wide] of [[0.13, 0.12], [-0.12, 0.11]] as const) solid.add(new CylinderGeometry(wide * (y > 0 ? 0.5 : 1), wide, 0.06, 10), put(LANTERN_AT.x, LANTERN_AT.y + y, LANTERN_AT.z), 0x2a2622, KIND.plain);
};

/** The palms that stand where you look: foot, height, lean, fronds. */
export const PALMS: Array<[number, number, number, [number, number], number]> = [
  [-16.8, -5.6, 13.6, [4.4, 3.4], 20],
  [-1.7, -28, 12.2, [2.4, 0.6], 19], [-3.6, -29.6, 9, [-2.2, 0.4], 17],
  [10.6, -25.8, 9.6, [3.2, 0.9], 17], [-11.6, -25, 6.6, [-2.4, 0.8], 15], [26, -60, 7.4, [-2.2, 0.5], 15],
  // Round the sides and the back.
  [-27.4, -20.5, 9.4, [-3.0, 0.8], 17], [-25.6, -24, 7.2, [-1.8, -1.2], 15], [16.6, -39.5, 9.8, [3.4, -1.0], 17], [13.8, -42.4, 7.6, [1.6, -2.0], 15],
  [-5.6, -60.4, 9.2, [1.4, -3.0], 17], [-22.6, -61.4, 8.4, [-1.6, -2.6], 16],
];
/** One of the pair on the lit window, from its hinge out to the left (-1) or right. */
export const buildShutter = (side: number): BufferGeometry => {
  const solid = createSolid();
  solid.add(new BoxGeometry(0.52, HOUSE.window.height + 0.08, 0.06), new Matrix4().makeTranslation(side * 0.26, 0, 0), 0x3f7a78, KIND.plain);
  return solid.finish();
};

/** The top of each: where the coconuts hang. */
export const CROWNS = PALMS.map(([x, z, tall, [dx, dz]]) => new Vector3(x + dx, SEA_Y + land(x, z) - 0.15 + tall, z + dz));

type Rock = [x: number, z: number, size: number, sink?: number];
const ROCKS: Rock[] = [
  [-6.2, -31.4, 1.6, 0.75], [-8.8, -30.4, 1.4, 0.8], [-4.4, -31, 1.0, 0.7], [-9.4, -18.6, 1.3], [-11.4, -19.4, 1.7], [-7.4, -17.4, 0.7], [-13, -20, 1.2], [-6, -16.8, 0.4, 0.55],
  [14.2, -21.5, 0.9], [15.4, -23.5, 1.2], [-12.6, -3.2, 0.9], [-11.4, -4.6, 0.55], [-13.8, -1.8, 0.6], [3.4, -16.6, 0.3, 0.62], [-1.8, -17.4, 0.4, 0.62],
  [20.5, -33, 1.5], [22.4, -35, 1.0], [19.6, -30.4, 0.7], [6.5, -52, 1.8], [9, -50, 1.1], [31.5, -58, 1.0],
  // Either side of the falls, and scattered along the far shore.
  [-17.9, -61.0, 1.7, 0.6], [-9.0, -61.2, 1.5, 0.6], [-16.0, -60.7, 0.8, 0.45], [-10.9, -60.6, 0.6, 0.4], [-15.4, -62.6, 0.5, 0.35], [-19.4, -62.6, 0.8, 0.5], [-7.4, -62.4, 0.7, 0.5],
  // The stream comes out between these.
  [-14.7, -56.6, 0.85, 0.75], [-12.1, -56.5, 0.75, 0.75],
  [-29.8, -57, 1.4], [-32, -54.6, 0.9], [-1.5, -60.6, 1.2], [1.2, -58.4, 0.8], [-30, -12.5, 1.2], [-29, -9.8, 0.7],
];
/** The ones you see best: real ones take their place once they come. */
const SHOWN = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 21, 22, 23, 24]);
export const BOULDERS = ROCKS.filter((_, i) => SHOWN.has(i));

/**
 * Built in pieces, with a pause between them, so nothing else on screen has to wait.
 * `standIns` are the drawn things that make way for real ones.
 */
export const buildIsland = async (pause: () => Promise<void>, simple = false): Promise<{ ground: BufferGeometry; standIns: BufferGeometry }> => {
  const [solid, standIns] = [createSolid(), createSolid()];
  await addGround(solid, pause, simple ? 1.6 : 1);
  await pause();
  addHouse(solid);
  await pause();
  addJetty(solid);
  await pause();
  addBelongings(solid, standIns);
  await pause();
  for (const [i, [x, z, tall, lean, fronds]] of PALMS.entries()) {
    await addPalm(pause, solid, x, z, tall, lean, fronds, i * 1.7 + 0.4, undefined, !simple && i < 6);
    await pause();
  }
  const pebble = roundStone(7);
  await pause();
  const boulder = roundStone(11);
  await pause();
  for (const [i, [x, z, size, sink]] of ROCKS.entries()) {
    addRock(SHOWN.has(i) ? standIns : solid, size < 0.75 ? pebble : boulder, x, z, size, i * 1.3 + 0.7, sink);
    await pause();
  }
  for (const [x, z, wide, tall, seed] of [[-96, -250, 62, 25, 1.2], [66, -285, 40, 15.5, 3.4], [110, -230, 26, 14, 5.1], [-14, -330, 30, 11, 2.2],
    // What you see from the sides and the back.
    [70, 330, 58, 21, 4.6], [-60, 390, 34, 12, 0.7]] as const) {
    addFarIsland(solid, x, z, wide, tall, seed);
    await pause();
  }
  return { ground: solid.finish(), standIns: standIns.finish() };
};

/** A painted fishing canoe, its middle at the waterline. */
export const buildCanoe = (): BufferGeometry => {
  const solid = createSolid();
  const [long, beam] = [4.7, 0.92];
  const paint = (of: number): [number, number, number] => new Color(of).toArray() as [number, number, number];
  const stations = 44;
  // Rows round the hull, set where one colour of paint stops and the next starts.
  const half = [0.2, 0.4, 0.55, 0.655, 0.695, 0.80, 0.905, 0.94, 1];
  const rows = [...half.map((v) => -v).reverse(), 0, ...half];
  const around = rows.length - 1;
  for (const inside of [false, true]) {
    const points: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= stations; i++) {
      const u = (i / stations) * 2 - 1;
      const wide = beam * Math.pow(Math.max(1 - Math.abs(u) ** 2.4, 0), 0.75) * (inside ? 0.88 : 1);
      const rim = 0.72 + 0.85 * Math.abs(u) ** 3.2;
      // The floor stays above the sea however far it rocks.
      const keel = (inside ? 0.17 : -0.34) + 0.75 * Math.abs(u) ** 5;
      for (let j = 0; j <= around; j++) {
        const v = rows[j]!;
        const up = Math.abs(v) ** 2.2;
        points.push(wide * Math.sign(v) * Math.sin(Math.abs(v) ** 0.7 * Math.PI / 2), keel + (rim - keel) * up, u * long);
        if (i < stations && j < around) {
          const a = i * (around + 1) + j;
          const [b, d, e] = [a + 1, a + around + 1, a + around + 2];
          if (inside) index.push(a, d, b, b, d, e);
          else index.push(a, b, d, b, e, d);
        }
      }
    }
    const hull = new BufferGeometry();
    hull.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
    hull.setIndex(index);
    hull.computeVertexNormals();
    // Painted a triangle at a time, so every edge is crisp: a red belly, a white
    // line, a band of teeth, and a yellow rail.
    solid.add(hull.toNonIndexed(), null, (i) => {
      const triangle = Math.floor(i / 3);
      const quad = Math.floor(triangle / 2);
      const row = quad % around;
      const v = Math.abs(rows[row]! + rows[row + 1]!) / 2;
      const teeth = triangle % 2 === (row < around / 2 ? 0 : 1);
      return paint(inside ? 0x6d5540 : v > 0.94 ? 0x5b3a24 : v > 0.905 ? 0xe2dccb : v > 0.80 ? 0xd9a32e : v > 0.695 ? (teeth ? 0xd9a32e : 0x1f7480) : v > 0.655 ? 0xe2dccb : 0x8f2f22);
    }, KIND.plain);
  }
  for (const u of [-0.5, 0.02, 0.5]) {
    const wide = beam * Math.pow(1 - Math.abs(u) ** 2.4, 0.75) * 1.84;
    solid.add(new BoxGeometry(wide, 0.08, 0.36), put(0, 0.5, u * long), 0x846a4e, KIND.plain);
  }
  // A paddle left lying across the seats.
  solid.add(new CylinderGeometry(0.035, 0.035, 3.4, 6), put(0.25, 0.6, 0.3, new Euler(Math.PI / 2, 0, 0.14)), 0x9a8260, KIND.plain);
  solid.add(new BoxGeometry(0.3, 0.04, 0.8), put(0.02, 0.6, 2.2, new Euler(0, -0.14, 0)), 0x9a8260, KIND.plain);
  return solid.finish();
};
