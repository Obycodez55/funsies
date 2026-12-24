import {
  AdditiveBlending, Box3, BoxGeometry, CanvasTexture, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, LatheGeometry, LinearMipmapLinearFilter, Quaternion, Vector2, Color, ExtrudeGeometry, Group, Matrix4, Mesh,
  Path, Ray, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { IS_TOUCH } from "../shared/device";
import { smooth } from "../shared/math";
import { noise } from "./space-look";
import { WATER, WET, type Uniforms } from "./sea-look";

/** The sand the danfo rests on, and how far down the rock goes. */
export const SHELF = -8.6;
const DEEP = -170;

const hash = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
const value = (x: number, y: number, z: number): number => {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [x - i, y - j, z - k].map((t) => t * t * (3 - 2 * t)) as [number, number, number];
  let sum = 0;
  for (let n = 0; n < 8; n++) {
    const [a, b, c] = [n & 1, (n >> 1) & 1, n >> 2];
    sum += hash(i + a, j + b, k + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
  }
  return sum;
};
const rugged = (x: number, y: number, z: number): number => {
  let [sum, size, f] = [0, 0.5, 1];
  for (let i = 0; i < 4; i++) {
    sum += size * (1 - Math.abs(value(x * f, y * f, z * f) * 2 - 1));
    size *= 0.5;
    f *= 2.1;
  }
  return sum;
};

/** Where the ledge ends and the water goes down for ever: it runs away from you to the left. */
export const edgeAt = (z: number): number => 4.6 + 0.075 * z + 3.2 * Math.sin(z * 0.075 + 0.6) + 1.3 * Math.sin(z * 0.21);

type Place = (u: number, v: number, to: Vector3) => void;
type Breathe = () => Promise<void>;
const p = new Vector3();
const row = (at: Float32Array, across: number, along: number, place: Place, j: number): void => {
  for (let i = 0; i <= across; i++) {
    place(i / across, j / along, p);
    p.toArray(at, (j * (across + 1) + i) * 3);
  }
};
const sewn = (at: Float32Array, across: number, along: number): BufferGeometry => {
  const index: number[] = [];
  for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) {
    const a = j * (across + 1) + i;
    index.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(at, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
};
export const sheet = (across: number, along: number, place: Place): BufferGeometry => {
  const at = new Float32Array((across + 1) * (along + 1) * 3);
  for (let j = 0; j <= along; j++) row(at, across, along, place, j);
  return sewn(at, across, along);
};
/** The same for the big ones, which would hold the picture up if they were made in one go. */
type Sheet = readonly [across: number, along: number, place: Place];
const broad = async ([across, along, place]: Sheet, breathe: Breathe): Promise<BufferGeometry> => {
  const at = new Float32Array((across + 1) * (along + 1) * 3);
  for (let j = 0; j <= along; j++) {
    row(at, across, along, place, j);
    await breathe();
  }
  return sewn(at, across, along);
};

/** How high the ground is on the ledge. Past its edge it falls away. */
export const floorAt = (x: number, z: number, edge = edgeAt(z)): number => {
  const out = x - edge;
  if (out < 0) return SHELF - 0.5 + out * 2.5;
  const near = Math.exp(-out / 2.2);
  let y = SHELF + 0.55 * (value(x * 0.10, 0, z * 0.10) - 0.5) + near * (rugged(x * 0.35, 0, z * 0.35) - 0.62) * 1.5 * smooth(2, -5, z);
  // Rock stands up out of the sand further off, and closes the right side in.
  const bank = smooth(15, 38, out - 6 * smooth(30, 0, -z)) * (0.35 + 0.65 * value(z * 0.045, 7, 1));
  y += bank * (4 + 15 * rugged(x * 0.045, 2, z * 0.055)) * smooth(-14, -34, z);
  const heads = Math.sqrt(Math.max(0, value(x * 0.15 + 40, 4, z * 0.15) - 0.69)) * 5.2 * smooth(2, 5, out) * smooth(-1, -6, z) * smooth(8, 16, Math.hypot(x - 11, z + 24));
  return y + heads * (0.6 + 0.6 * rugged(x * 0.4, 1, z * 0.4));
};

const ledge = (coarse: boolean): Sheet => {
  const fine = coarse ? 0.6 : IS_TOUCH ? 0.8 : 1;
  return [Math.round(190 * fine), Math.round(230 * fine), (u, v, to) => {
    const z = 13 - 303 * v ** 1.6;
    // It turns the corner on your side of the glass, or a tall screen would look into the rock.
    const edge = edgeAt(z) + 0.45 * Math.max(z - 1.5, 0) ** 2;
    // Down the wall first, then over the lip and away to the right.
    const lip = 0.46;
    if (u < lip) {
      const down = (1 - u / lip) ** 1.7;
      const y = SHELF - 0.5 + (DEEP - SHELF) * down;
      const rock = rugged(edge * 0.05 + 3, y * 0.085, z * 0.085);
      const shelves = Math.max(0, Math.sin(y * 0.23 + 2.5 * value(z * 0.05, 1, 2))) ** 3;
      to.set(edge - 1.0 + (rock - 0.55) * 11 * smooth(0, 0.05, down) + down * 14 - shelves * 4.5 * smooth(0.02, 0.08, down), y, z);
      to.z += (value(y * 0.2, z * 0.2, 9) - 0.5) * 3 * smooth(0, 0.05, down);
      return;
    }
    const out = ((u - lip) / (1 - lip)) ** 1.6 * 150;
    const x = edge + out;
    to.set(x, floorAt(x, z, edge), z);
  }];
};

/** A spire of rock standing in the open water, for something to look past. */
const spire = (cx: number, cz: number, top: number, wide: number, seed: number, coarse: boolean): Sheet => [coarse ? 40 : IS_TOUCH ? 56 : 64, coarse ? 50 : IS_TOUCH ? 76 : 90, (u, v, to) => {
  const turn = -u * Math.PI * 2;
  const y = top - 130 * v ** 1.5;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const rock = rugged(c * 1.6 + seed, y * 0.055, s * 1.6 + seed);
  const r = wide * (Math.min(v * 9, 1) ** 0.6) * (0.45 + 0.9 * rock + 1.2 * v);
  to.set(cx + c * r, y + (rock - 0.5) * 5, cz + s * r);
}];

/** The octopus's rock again, finely made: it is right behind the glass. Sinks into the coarse one at its edges. */
const NEAR = { left: 5.4, right: 19, back: -13, front: 0.5 };
const nearAt = (x: number, z: number): number => {
  const inside = Math.min(x - NEAR.left, NEAR.right - x, z - NEAR.back, NEAR.front - z);
  const floor = floorAt(x, z);
  const proud = smooth(0.3, 1.4, floor - SHELF);
  const knobs = rugged(x * 0.9 + 5, floor * 0.9, z * 0.9) - 0.6;
  return floor - 0.35 + 0.42 * smooth(0, 1.2, inside) + proud * 0.30 * Math.min(knobs, 0.22);
};
const nearRock = (coarse: boolean): Sheet => {
  const [across, along] = coarse || IS_TOUCH ? [64, 64] : [118, 118];
  return [across, along, (u, v, to) => {
    const x = NEAR.left + (NEAR.right - NEAR.left) * u;
    const z = NEAR.front + (NEAR.back - NEAR.front) * v;
    to.set(x, nearAt(x, z), z);
  }];
};

/** What lives on the rock and doesn't move: barnacles, urchins and a few tube sponges. Few, so each one is worth finding. */
const settled = async (danfo: Matrix4, breathe: Breathe): Promise<BufferGeometry> => {
  const parts: BufferGeometry[] = [];
  const up = new Vector3(0, 1, 0);
  const random = (i: number): number => hash(i, 3, 8);
  const slope = (x: number, z: number): Vector3 => new Vector3(nearAt(x - 0.15, z) - nearAt(x + 0.15, z), 0.3, nearAt(x, z - 0.15) - nearAt(x, z + 0.15)).normalize();
  const add = (geometry: BufferGeometry, at: Vector3, to: Vector3, size: number, colour: Color): void => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    flat.deleteAttribute("uv");
    flat.applyMatrix4(new Matrix4().compose(at, new Quaternion().setFromUnitVectors(up, to), new Vector3(size, size, size)));
    const { count } = flat.attributes.position!;
    flat.setAttribute("aKind", new BufferAttribute(new Float32Array(count).fill(4), 1));
    flat.setAttribute("aOwn", new BufferAttribute(new Float32Array(Array.from({ length: count }, () => colour.toArray()).flat()), 3));
    parts.push(flat);
  };
  const lathe = (points: Array<[number, number]>, round: number): BufferGeometry => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), round);
  // Barnacles keep together, in crowds, where the rock is steep.
  const crowds = [[7.6, -4.4], [8.7, -3.6], [13.2, -4.0], [14.4, -5.3], [12.1, -3.3]] as const;
  for (let i = 0; i < (IS_TOUCH ? 50 : 150); i++) {
    await breathe();
    const [cx, cz] = crowds[i % crowds.length]!;
    const [turn, far] = [random(i) * 6.28, 0.62 * random(i + 300)];
    const [x, z] = [cx + Math.cos(turn) * far, cz + Math.sin(turn) * far];
    if (nearAt(x, z) < SHELF + 0.7) continue;
    const pale = 0.20 + 0.20 * random(i + 600);
    add(lathe([[1.15, 0], [0.98, 0.25], [0.62, 0.72], [0.50, 0.74], [0.36, 0.30], [0, 0.22]], 8), new Vector3(x, nearAt(x, z) - 0.015, z), slope(x, z), 0.04 + 0.11 * random(i + 900) ** 2, new Color(pale, pale * 0.92, pale * 0.84));
  }
  for (const [x, z, size, n] of [[7.0, -2.9, 0.42, 1], [15.4, -3.8, 0.50, 2], [15.0, -8.3, 0.46, 3]] as const) {
    const [at, to] = [new Vector3(x, nearAt(x, z) + size * 0.25, z), slope(x, z)];
    const dark = new Color(0.050, 0.018, 0.070);
    add(new SphereGeometry(0.55, 14, 10), at, to, size, dark);
    const spines = IS_TOUCH ? 50 : 110;
    await breathe();
    for (let i = 0; i < spines; i++) {
      const y = 1 - (i / spines) * 1.35;
      const [r, turn] = [Math.sqrt(1 - y * y), i * 2.39996];
      const way = new Vector3(Math.cos(turn) * r, y, Math.sin(turn) * r).applyQuaternion(new Quaternion().setFromUnitVectors(up, to));
      add(new ConeGeometry(0.035, 0.95 + 0.35 * random(i + n * 50), 4, 1, true).translate(0, 0.75, 0), at, way, size, new Color(0.11, 0.035, 0.15));
    }
  }
  const tube = (at: Vector3, to: Vector3, tall: number, wide: number, colour: Color): void =>
    add(lathe([[0.62, 0], [0.70, tall * 0.35], [0.88, tall * 0.7], [1.0, tall * 0.95], [0.94, tall], [0.80, tall * 0.95], [0.62, tall * 0.6], [0, tall * 0.45]], 16), at, to, wide, colour);
  const clump = (seed: number, count: number, wide: number, colour: Color, ground: (dx: number, dz: number) => Vector3): void => {
    for (let i = 0; i < count; i++) {
      const [turn, far] = [i * 2.4 + seed, wide * 1.5 * Math.sqrt(i)];
      const [dx, dz] = [Math.cos(turn) * far, Math.sin(turn) * far];
      tube(ground(dx, dz), new Vector3(dx * 0.45 / (wide * 3), 1, dz * 0.45 / (wide * 3)).normalize(), 3.2 + 3.4 * random(seed + i), wide * (0.75 + 0.4 * random(seed + i + 40)), colour.clone().multiplyScalar(0.8 + 0.4 * random(seed + i + 80)));
    }
  };
  const onRock = (x: number, z: number) => (dx: number, dz: number): Vector3 => new Vector3(x + dx, nearAt(x + dx, z + dz) - 0.06, z + dz);
  clump(1, 6, 0.21, new Color(0.66, 0.22, 0.50), onRock(13.6, -6.9));
  clump(5, 4, 0.16, new Color(1.0, 0.44, 0.10), onRock(6.7, -5.6));
  await breathe();
  // The sea's garden on the danfo's roof.
  clump(9, 6, 0.26, new Color(1.0, 0.40, 0.12), (dx, dz) => new Vector3(-3.6 + dx, 4.55, -1.1 + dz).applyMatrix4(danfo));
  clump(13, 4, 0.22, new Color(0.70, 0.22, 0.50), (dx, dz) => new Vector3(0.4 + dx, 4.55, -1.5 + dz).applyMatrix4(danfo));
  return mergeGeometries(parts)!;
};

/** Words painted along its side by hand, as every danfo has. */
export const paintSign = (): CanvasTexture => {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [512, 96];
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, 512, 96);
  pen.fillStyle = "#fff";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.font = "italic 900 76px Georgia, 'Times New Roman', serif";
  pen.fillText("NO SHAKING", 256, 52, 488);
  const sign = new CanvasTexture(canvas);
  sign.minFilter = LinearMipmapLinearFilter;
  sign.anisotropy = 4;
  return sign;
};

/** Everything solid down there. aKind: 0 rock and sand, 1 the danfo's paint, 2 dark, 3 its lamps, 4 what grows (aOwn is its colour). */
export const createSeabed = (uniforms: Uniforms, software: boolean): ShaderMaterial => new ShaderMaterial({
  side: DoubleSide, uniforms,
  defines: { ...(IS_TOUCH || software ? { LIGHT: "" } : {}), ...(software ? { BARE: "" } : {}) },
  vertexShader: /* glsl */ `
    attribute float aKind;
    attribute vec3 aOwn;
    varying vec3 vAt, vNormal, vOwn;
    varying float vKind, vWet;
    ${WET}
    void main() {
      vAt = position;
      vNormal = normal;
      vKind = aKind;
      vOwn = aOwn;
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWet = wetTo(position, world);
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uEye, uHero, uHeroGlow, uLampAt, uLampTo;
    uniform float uLampOn;
    uniform sampler2D uSign;
    varying vec3 vAt, vNormal, vOwn;
    varying float vKind, vWet;
    ${WATER}
    ${noise(4)}
    /** Each finer layer is turned against the last, or their grids line up and the rock looks built of little blocks. */
    const mat3 TURN = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
    float coarse(vec3 p) { return 0.5 * noise3(p) + 0.25 * noise3(TURN * p * 2.03 + 17.1); }
    const mat3 TURN2 = TURN * TURN * 4.1209, TURN3 = TURN * TURN * TURN * 8.3654;
    float layers(vec3 p) { return coarse(p) + 0.125 * noise3(TURN2 * p + 31.7) + 0.0625 * noise3(TURN3 * p + 57.3); }
    /** The shape of the rock's bumps; the finest are left out on lighter machines. */
    float bumps(vec3 p) {
      #ifdef LIGHT
      return coarse(p);
      #else
      return layers(p);
      #endif
    }
    float pocks(vec3 p) { return noise3(TURN * p * 15.0); }
    void main() {
      vec3 look = normalize(vAt - uEye);
      vec3 n = unit(vNormal);
      if (dot(n, look) > 0.0) n = -n;
      float big = fbm(vAt * 0.33), fine = noise3(vAt * 2.6), grit = noise3(vAt * 7.1);
      vec3 base;
      float open = 1.0, gloss = 0.0;
      // Right behind the glass, all the small things a rock is made of.
      float close = smoothstep(105.0, 74.0, distance(vAt, uEye));
      float pore = 0.5, speck = 0.5, hole = 0.5;
      if (close > 0.0) {
        hole = pocks(vAt);
        pore = mix(0.5, 0.5 + 1.2 * (0.62 * hole + 0.38 * noise3(vAt.zxy * TURN * 24.7) - 0.5), close);
        speck = mix(0.5, noise3(TURN * (TURN * vAt) * 33.0), close);
      }
      if (vKind < 0.5) {
        float flat_ = smoothstep(0.74, 0.93, n.y + 0.16 * (big - 0.5)) * smoothstep(${(SHELF + 2.4).toFixed(1)}, ${(SHELF + 0.6).toFixed(1)}, vAt.y) * step(${(SHELF - 3).toFixed(1)}, vAt.y);
        float here = layers(vAt * 1.3);
        float wander = 5.0 * noise3(vAt * 0.35);
        vec3 rock = vec3(0.0);
        // Under clean sand none of it would show.
        if (flat_ < 1.0) {
          // Bumps too small to build.
          vec3 e = vec3(0.16, 0.0, 0.0), q = vAt * 1.3;
          float level = bumps(q);
          vec3 dent = vec3(bumps(q + e.xyy) - level, bumps(q + e.yxy) - level, bumps(q + e.yyx) - level) / 0.16;
          n = normalize(n - dent * 1.15 * (1.0 - flat_));
          if (close > 0.0) {
            vec3 pits = vec3(0.0);
            #ifndef BARE
            vec3 s = vec3(0.028, 0.0, 0.0);
            pits = vec3(pocks(vAt + s.xyy), pocks(vAt + s.yxy), pocks(vAt + s.yyx)) - hole;
            #endif
            n = normalize(n - (pits * 1.5 + (vec3(speck, fract(speck * 7.0), pore) - 0.5) * 0.22) * close * (1.0 - 0.7 * flat_));
          }
          rock = mix(vec3(0.055, 0.062, 0.070), mix(vec3(0.235, 0.215, 0.200), vec3(0.32, 0.29, 0.27), close), here * 0.9 + 0.3 * (fine - 0.5) + 0.5 * (pore - 0.5) + 0.35 * (speck - 0.5));
          // What grows on it: pinks, rusts and ochres in patches.
          float crust = smoothstep(mix(0.50, 0.56, close), mix(0.68, 0.61, close), layers(vAt * 0.8 + 9.0) + 0.16 * (pore - 0.5) + 0.08 * (speck - 0.5));
          vec3 grown = mix(vec3(0.40, 0.095, 0.16), vec3(0.46, 0.25, 0.070), smoothstep(0.4, 0.6, noise3(vAt * 0.45 + 4.0) + 0.3 * (pore - 0.5)));
          grown = mix(grown, vec3(0.10, 0.22, 0.13), smoothstep(0.52, 0.66, noise3(vAt * 0.31 + 20.0) + 0.3 * (pore - 0.5)));
          rock = mix(rock, grown * (0.55 + 0.9 * fine) * (0.55 + 0.9 * pore), crust * mix(0.72, 0.86, close));
        }
        open = mix(0.42, 1.0, smoothstep(0.30, 0.62, here)) * mix(1.0, smoothstep(0.12, 0.40, pore), 0.42 * close * (1.0 - flat_));
        float ripple = sin(vAt.x * 3.1 + vAt.z * 1.5 + wander) * 0.5 + 0.5;
        n = normalize(n + flat_ * vec3(cos(vAt.x * 3.1 + vAt.z * 1.5 + wander) * 0.16, 0.0, 0.05));
        vec3 sand = vec3(0.50, 0.44, 0.34) * (0.72 + 0.20 * ripple + 0.22 * grit + 0.35 * (speck - 0.5)) * (0.8 + 0.4 * big);
        base = mix(rock, sand, flat_);
      } else if (vKind > 3.5) {
        base = vOwn * (0.62 + 0.45 * fine + 0.5 * (pore - 0.5) + 0.3 * (speck - 0.5));
        n = normalize(n + (vec3(pore, speck, grit) - 0.5) * 0.35);
      } else {
        // Rust eats in from the edges with a hard border, and runs down from the windows and the seams.
        vec3 o = vOwn;
        float chip = noise3(o * 5.5), flake = noise3(o * 13.0);
        float runs = noise3(vec3(o.x * 6.5, o.y * 0.45, o.z * 6.5));
        float rot = fbm(o * 0.75 + 3.0) + 0.15 * (chip - 0.5) + 0.09 * (flake - 0.5) + 0.10 * smoothstep(1.35, 0.6, o.y);
        float rust = smoothstep(0.535, 0.575, rot);
        float stain = smoothstep(0.52, 0.74, runs) * smoothstep(0.6, 2.6, o.y) * step(o.y, 2.62) * (0.35 + 0.65 * smoothstep(0.42, 0.56, rot));
        float low = vOwn.y;
        vec3 paint = vec3(1.15, 0.52, 0.018);
        // The two black bands every danfo wears.
        float band = smoothstep(0.05, 0.0, abs(low - 1.72) - 0.10) + smoothstep(0.05, 0.0, abs(low - 2.10) - 0.10);
        paint = mix(paint, vec3(0.018), clamp(band, 0.0, 1.0));
        float flank = smoothstep(${(WIDE / 2 - 0.12).toFixed(2)}, ${(WIDE / 2 - 0.04).toFixed(2)}, abs(o.z));
        // Painted by hand on both sides, reading forwards from each.
        vec2 word = vec2(0.5 - sign(-o.z) * (o.x - 0.35) / 4.3, (o.y - 0.78) / 0.80);
        float sign_ = flank * step(abs(word.x - 0.5), 0.5) * step(abs(word.y - 0.5), 0.5) * smoothstep(0.35, 0.65, texture2D(uSign, word).r);
        paint = mix(paint, vec3(0.62, 0.030, 0.018), sign_ * smoothstep(0.30, 0.42, chip + 0.25 * flake));
        // Seams: a door that slides, a door for the driver, a flap for the fuel.
        float seam = 9.0;
        for (int i = 0; i < 4; i++) seam = min(seam, abs(o.x - vec4(-2.52, 0.12, 2.55, 4.34)[i]));
        seam = mix(9.0, seam, step(0.8, o.y) * step(o.y, 4.05));
        seam = min(seam, mix(9.0, abs(o.y - 2.44), step(-2.52, o.x) * step(o.x, 0.12)));
        vec2 flap = abs(o.xy - vec2(-4.75, 2.42 - 0.95)) - vec2(0.26, 0.20);
        seam = min(seam, abs(max(flap.x, flap.y)));
        float groove = flank * smoothstep(0.045, 0.012, seam);
        // The black rubber round each window.
        float rubber = 9.0;
        for (int i = 0; i < 4; i++) {
          vec2 w = vec4[4](vec4(-3.85, 1.15, 0.0, 0.0), vec4(-1.20, 1.15, 0.0, 0.0), vec4(1.35, 1.05, 0.0, 0.0), vec4(3.45, 0.75, 0.0, 0.0))[i].xy;
          vec2 q = abs(o.xy - vec2(w.x, 3.26)) - vec2(w.y, 0.64) + 0.22;
          rubber = min(rubber, abs(length(max(q, 0.0)) - 0.22));
        }
        float rim_ = flank * smoothstep(0.13, 0.09, rubber);
        // Rivets along the gutter and the sill.
        vec2 stud = vec2((fract(o.x * 2.6) - 0.5) / 2.6, min(abs(o.y - 4.28), abs(o.y - 0.98 + 0.30)));
        float rivet = flank * smoothstep(0.050, 0.030, length(stud));
        base = vKind < 1.5 ? mix(paint * (0.7 + 0.4 * fine), mix(vec3(0.075, 0.030, 0.018), vec3(0.36, 0.125, 0.040), 0.65 * chip + 0.35 * flake), max(rust, stain * 0.62)) : vec3(0.030, 0.032, 0.036) * (0.7 + fine);
        if (vKind < 1.5) {
          base = mix(base, vec3(0.012), max(groove * 0.9, rim_ * 0.95));
          base *= 1.0 + 0.5 * rivet;
          // The paint has lifted where the rust gets under it.
          n = normalize(n + vec3(chip - 0.5, runs - 0.5, flake - 0.5) * (0.18 + 0.9 * rust));
          gloss = (1.0 - rust) * (1.0 - rim_) * 0.5;
        }
        // The sea is taking it back, from the top and the bottom.
        float grown = smoothstep(0.55, 0.62, fbm(vOwn * 0.9 + 14.0) + 0.14 * (chip - 0.5) + 0.10 * (flake - 0.5) + 0.16 * max(n.y, 0.0) + 0.12 * smoothstep(1.2, 0.0, low));
        base = mix(base, mix(vec3(0.10, 0.17, 0.10), vec3(0.42, 0.13, 0.17), smoothstep(0.4, 0.62, noise3(vOwn * 1.1))) * (0.35 + 0.7 * fine + 0.6 * flake), grown * 0.88);
        gloss *= 1.0 - grown;
        n = normalize(n + (vec3(fine, grit, big) - 0.5) * 0.35);
        base = mix(base, vec3(0.42, 0.37, 0.28), smoothstep(0.75, 0.95, n.y) * smoothstep(0.42, 0.62, big) * 0.6);
      }
      float depth = max(TOP - vAt.y, 0.0);
      float reach = exp(-depth * 0.020);
      vec3 around = mix(uLow * 1.5 + uMid * 0.35, uHigh, 0.5 + 0.5 * n.y) * 1.15 * exp(-max(-vAt.y - 8.0, 0.0) * 0.016);
      float facing = max(dot(n, uSunIn), 0.0);
      vec3 direct = uBeam * facing * reach * (0.20 + 1.7 * net(vAt) + 0.9 * shaft(vAt));
      if (vKind > 0.5 && vKind < 1.5) {
        // The paint keeps its yellow in all that blue: it is what your eye looks for.
        around = mix(around, vec3(dot(around, vec3(0.3, 0.5, 0.2))) * vec3(1.35, 1.0, 0.7), 0.75);
        direct = mix(direct, vec3(dot(direct, vec3(0.4, 0.4, 0.2))) * vec3(1.15, 1.0, 0.8), 0.5);
      }
      if (vKind > 3.5) {
        around = mix(around, vec3(dot(around, vec3(0.3, 0.5, 0.2))) * vec3(1.35, 1.0, 0.8), 0.7);
        direct = mix(direct, vec3(dot(direct, vec3(0.4, 0.4, 0.2))) * vec3(1.15, 1.0, 0.85), 0.6);
      }
      vec3 color = base * open * (around + direct);
      color += gloss * (uHigh * 0.5 + uBeam * 0.35) * pow(max(1.0 - abs(dot(n, look)), 0.0), 4.0) + gloss * uBeam * 0.5 * pow(max(dot(reflect(look, n), uSunIn), 0.0), 40.0);
      // What glows down here lights the rock.
      vec3 to = uHero - vAt;
      float d2 = dot(to, to);
      color += base * open * uHeroGlow * (0.25 + 0.75 * max(dot(n, to / sqrt(max(d2, 1e-4))), 0.0)) * 26.0 / (12.0 + d2);
      vec3 beam = vAt - uLampAt;
      float along = length(beam);
      color += base * vec3(1.0, 0.76, 0.40) * uLampOn * smoothstep(0.80, 0.97, dot(beam / along, uLampTo)) * (0.2 + max(dot(n, -beam / along), 0.0)) * 26.0 / (8.0 + along * along * 0.35);
      color = seen(color, look, vWet * (vKind > 0.5 && vKind < 1.5 ? 0.3 : vKind > 3.5 ? 0.45 : 1.0));
      if (vKind > 2.5 && vKind < 3.5) color = seen(vec3(5.5, 3.9, 1.9) * uLampOn + base * around, look, vWet * 0.6);
      gl_FragColor = vec4(color, 1.0);
    }`,
});

/** The danfo's own space: x runs from tail to nose, y up from the ground, z across. */
export const LONG = 11.4, TALL = 4.6, WIDE = 4.3;
const dressed = (geometry: BufferGeometry, kind: number): BufferGeometry => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute("uv");
  const { count } = flat.attributes.position!;
  flat.setAttribute("aKind", new BufferAttribute(new Float32Array(count).fill(kind), 1));
  return flat;
};
const rounded = (path: Path, x: number, y: number, w: number, h: number, r: number): void => {
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y); path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + h - r); path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  path.lineTo(x + r, y + h); path.quadraticCurveTo(x, y + h, x, y + h - r);
  path.lineTo(x, y + r); path.quadraticCurveTo(x, y, x + r, y);
};
/** aKind as below: 1 its paint, 2 dark, 3 the lamp that works. */
export const buildDanfo = (): BufferGeometry => {
  const parts: BufferGeometry[] = [];
  const add = (geometry: BufferGeometry, kind: number, at = new Matrix4()): void => void parts.push(dressed(geometry.applyMatrix4(at), kind));
  const side = new Shape();
  const [l, floor] = [LONG / 2, 0.62];
  side.moveTo(-l, floor + 0.2);
  // Over the wheels.
  side.lineTo(-l + 1.5, floor); side.absarc(-l + 2.5, floor, 1.0, Math.PI, 0, true);
  side.lineTo(l - 3.0, floor); side.absarc(l - 2.0, floor, 1.0, Math.PI, 0, true);
  side.lineTo(l - 0.1, floor + 0.1); side.lineTo(l, 1.9);
  side.quadraticCurveTo(l - 0.1, 2.5, l - 0.5, 2.9); side.lineTo(l - 1.35, TALL - 0.35);
  side.quadraticCurveTo(l - 1.6, TALL, l - 2.2, TALL); side.lineTo(-l + 0.7, TALL);
  side.quadraticCurveTo(-l, TALL, -l, TALL - 0.7); side.closePath();
  for (const [x, w] of [[-l + 0.7, 2.3], [-l + 3.35, 2.3], [-l + 6.0, 2.1], [-l + 8.4, 1.5]] as const) {
    const window = new Path();
    rounded(window, x, 2.62, w, 1.28, 0.22);
    side.holes.push(window);
  }
  for (const z of [-WIDE / 2, WIDE / 2 - 0.14]) add(new ExtrudeGeometry(side, { depth: 0.14, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2, curveSegments: 10 }), 1, new Matrix4().makeTranslation(0, 0, z));
  /** A panel between the sides, from one point of the profile to the next. */
  const panel = (x0: number, y0: number, x1: number, y1: number, kind = 1, narrow = 0): void => {
    const long = Math.hypot(x1 - x0, y1 - y0);
    add(new BoxGeometry(long + 0.05, 0.12, WIDE - narrow, 1, 1, 1), kind, new Matrix4().makeRotationZ(Math.atan2(y1 - y0, x1 - x0)).setPosition((x0 + x1) / 2, (y0 + y1) / 2, 0));
  };
  panel(-l + 0.5, TALL - 0.02, l - 2.1, TALL - 0.02);
  panel(l - 2.15, TALL - 0.03, l - 1.35, TALL - 0.4);
  panel(l - 0.05, floor + 0.1, l - 0.02, 1.9);
  panel(l - 0.02, 1.9, l - 0.5, 2.88);
  panel(-l + 0.05, floor + 0.2, -l + 0.05, 2.5);
  panel(-l + 0.05, 3.9, -l + 0.45, TALL - 0.06);
  panel(-l + 0.2, floor + 0.15, l - 0.2, floor + 0.15, 2, 0.3);
  for (const z of [-WIDE / 2 + 0.1, 0, WIDE / 2 - 0.1]) add(new BoxGeometry(0.12, 1.95, 0.16), 1, new Matrix4().makeRotationZ(0.53).setPosition(l - 0.93, 3.55, z));
  // Benches, a bumper, wheels, and the rack on the roof.
  for (const x of [-3.7, -1.3, 1.1]) {
    add(new BoxGeometry(0.9, 0.25, WIDE - 0.7), 2, new Matrix4().makeTranslation(x, 1.6, 0));
    add(new BoxGeometry(0.2, 1.2, WIDE - 0.7), 2, new Matrix4().makeRotationZ(0.12).setPosition(x - 0.45, 2.2, 0));
  }
  add(new BoxGeometry(0.3, 0.34, WIDE + 0.2), 2, new Matrix4().makeTranslation(l + 0.14, 0.92, 0));
  const upright = new Matrix4().makeRotationX(Math.PI / 2);
  for (const [x, z] of [[-l + 2.5, -1.85], [-l + 2.5, 1.85], [l - 2.0, -1.85], [l - 2.0, 1.85]] as const) {
    add(new TorusGeometry(0.62, 0.26, 10, 22), 2, new Matrix4().makeTranslation(x, 0.72, z));
    add(new CylinderGeometry(0.42, 0.42, 0.3, 16), 1, upright.clone().setPosition(x, 0.72, z));
  }
  for (const z of [-1.5, 0, 1.5]) add(new BoxGeometry(6.4, 0.08, 0.08), 2, new Matrix4().makeTranslation(-1.2, TALL + 0.35, z));
  for (const x of [-4.2, -1.2, 1.8]) add(new BoxGeometry(0.08, 0.38, 3.2), 2, new Matrix4().makeTranslation(x, TALL + 0.18, 0));
  // A gutter along the roof, the rail its door slides on, handles, mirrors, and the wipers stopped halfway.
  for (const s of [-1, 1]) {
    add(new BoxGeometry(8.6, 0.09, 0.12), 1, new Matrix4().makeTranslation(-0.75, TALL - 0.16, s * (WIDE / 2 + 0.08)));
    add(new BoxGeometry(3.1, 0.07, 0.07), 2, new Matrix4().makeTranslation(-3.6, 2.42, s * (WIDE / 2 + 0.08)));
    add(new BoxGeometry(0.30, 0.09, 0.10), 2, new Matrix4().makeTranslation(-0.15, 2.28, s * (WIDE / 2 + 0.10)));
    add(new BoxGeometry(0.30, 0.09, 0.10), 2, new Matrix4().makeTranslation(2.85, 2.28, s * (WIDE / 2 + 0.10)));
    add(new BoxGeometry(0.06, 0.06, 0.62), 2, new Matrix4().makeRotationX(s * 0.25).setPosition(l - 1.15, 3.05, s * (WIDE / 2 + 0.32)));
    add(new BoxGeometry(0.10, 0.62, 0.36), 2, new Matrix4().makeRotationY(s * 0.3).setPosition(l - 1.12, 3.28, s * (WIDE / 2 + 0.62)));
    add(new BoxGeometry(0.05, 1.15, 0.05), 2, new Matrix4().makeRotationZ(0.53).multiply(new Matrix4().makeRotationX(0.7)).setPosition(l - 0.74, 3.32, s * 0.9 - 0.2));
  }
  for (const z of [-1.45, 1.45]) {
    add(new TorusGeometry(0.40, 0.07, 8, 22), 2, new Matrix4().makeRotationY(Math.PI / 2).setPosition(l + 0.05, 1.42, z));
    // Only one still works.
    add(new SphereGeometry(0.36, 14, 10), z > 0 ? 3 : 2, new Matrix4().makeScale(0.4, 1, 1).setPosition(l + 0.02, 1.42, z));
  }
  return mergeGeometries(parts.map((part) => part))!;
};

export const DANFO_AT = new Vector3(14, SHELF - 0.35, -31);
export const DANFO_PLACE = new Matrix4().makeRotationY(-2.62).multiply(new Matrix4().makeRotationX(0.13)).multiply(new Matrix4().makeRotationZ(0.07)).setPosition(DANFO_AT);
const danfoBox = new Box3(new Vector3(-LONG / 2 - 0.2, 0.3, -WIDE / 2 - 0.3), new Vector3(LONG / 2 + 0.3, TALL + 0.4, WIDE / 2 + 0.3));
const sight = new Ray();
/** Whether you are looking at it from there. */
export const meetsDanfo = (() => {
  const inverse = DANFO_PLACE.clone().invert();
  return (eye: Vector3, toward: Vector3): boolean => {
    sight.origin.copy(eye);
    sight.direction.copy(toward);
    return sight.applyMatrix4(inverse).intersectsBox(danfoBox);
  };
})();
export const createSeaLand = async (uniforms: Uniforms, software: boolean, breathe: Breathe) => {
  const root = new Group();
  const place = DANFO_PLACE;
  const lampAt = new Vector3(LONG / 2 + 0.3, 1.42, 1.45).applyMatrix4(place);
  const lampTo = new Vector3(1, 0.06, 0).transformDirection(place);
  const sign = paintSign();
  const all = { ...uniforms, uSign: { value: sign }, uLampAt: { value: lampAt }, uLampTo: { value: lampTo } };
  const material = createSeabed(all, software);
  const own = (geometry: BufferGeometry): BufferGeometry => {
    const flat = geometry;
    flat.setAttribute("aKind", new BufferAttribute(new Float32Array(flat.attributes.position!.count), 1));
    flat.setAttribute("aOwn", new BufferAttribute(new Float32Array(flat.attributes.position!.count * 3), 3));
    return flat;
  };
  const danfo = buildDanfo();
  await breathe();
  danfo.setAttribute("aOwn", danfo.attributes.position!.clone());
  danfo.applyMatrix4(place);
  const shapes = [await settled(place, breathe)];
  for (const one of [nearRock(software), ledge(software), spire(-46, -92, 1, 9, 2, software), spire(-92, -165, 14, 15, 7, software)]) shapes.push(own(await broad(one, breathe)));
  const meshes = [...shapes, danfo].map((geometry) => new Mesh(geometry, material));
  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  // The headlight, showing in the water.
  const cone = new ConeGeometry(7.6, 26, 40, 1, true).translate(0, -13, 0).rotateZ(Math.PI / 2);
  const light = new Mesh(cone, new ShaderMaterial({
    uniforms: all, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vAt, vNormal;
      varying float vAlong, vWet;
      ${WET}
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vAt = (inverse(viewMatrix) * viewMatrix * world).xyz;
        vAlong = position.x / 26.0;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vWet = 1.0;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLampOn;
      varying vec3 vAt, vNormal;
      varying float vAlong, vWet;
      void main() {
        float edge = abs(dot(normalize(vNormal), normalize(cameraPosition - vAt)));
        gl_FragColor = vec4(vec3(1.0, 0.72, 0.36) * uLampOn * 0.16 * pow(edge, 2.2) * pow(1.0 - vAlong, 2.0), 1.0);
      }`,
  }));
  light.position.copy(lampAt);
  light.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), lampTo);
  light.renderOrder = 5;
  light.frustumCulled = false;
  root.add(light);
  return {
    root,
    dispose(): void {
      for (const mesh of [...meshes, light]) mesh.geometry.dispose();
      material.dispose();
      light.material.dispose();
      sign.dispose();
    },
  };
};
