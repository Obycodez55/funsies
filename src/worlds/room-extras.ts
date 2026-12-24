import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Group, LatheGeometry, Matrix4, Mesh, PlaneGeometry, Points, type Scene, ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, CatmullRomCurve3, Vector4 } from "three";
import { IS_TOUCH } from "../shared/device";
import { jupiter } from "../shared/jupiter";
import { clamp, lerp, smooth } from "../shared/math";
import type { Ade } from "./ade";
import { type Uniforms } from "./room-light";
import { addJupiter } from "./jupiter";
import { PRAYERS } from "./prayers";
import { spots, stoolAt } from "./room-spots";
import { egg } from "./sculpt";
import { BACK_WINDOW, carved, createStock, FLOOR, KIND, ROOM, SEAT, BED_AT, DESK_AT, spot, type Stock, tube } from "./room-set";

/** Everything in the room that comes and goes, or that has a life of its own. */

export const TENT = { x: -20, z: -17 };
const JAR = new Vector3(DESK_AT.x - 0.7, FLOOR + 8.7, DESK_AT.z + 2.2);
const BULB = new Vector3(2, 17.5, -25);
/** How far to the right a narrow screen looks, to have him in the middle. */
export const SHIFT = 3;
type Say = (what: "tick" | "slosh" | "clack" | "pop" | "flutter" | "roof", strong: number) => void;

const FLAT = /* glsl */ `
  varying vec2 vAt;
  varying vec3 vPlace;
  void main() {
    vAt = position.xy;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vPlace = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

export const line = (points: Array<[number, number]>, r = 0.075): TubeGeometry =>
  new TubeGeometry(new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0.03))), Math.max(points.length * 5, 6), r, 4);
export const ringOf = (x: number, y: number, r: number, squash = 1): Array<[number, number]> =>
  Array.from({ length: 13 }, (_, i) => [x + r * Math.cos((i / 12) * 6.2832), y + r * squash * Math.sin((i / 12) * 6.2832)]);

/** What she has drawn, in crayon: an octopus, home, her brother, a boat, the night, the two of them. */
const DRAWN: ReadonlyArray<ReadonlyArray<readonly [number, Array<[number, number]>]>> = [
  [[0xc2375a, ringOf(0, 0.55, 0.62)], ...[-0.5, -0.2, 0.15, 0.45].map((x) => [0xc2375a, [[x, 0], [x * 1.5, -0.45], [x * 1.1, -0.8], [x * 1.9, -1.15]]] as const), [0x1c1c22, ringOf(-0.2, 0.65, 0.09)], [0x1c1c22, ringOf(0.22, 0.65, 0.09)], [0x2272b8, [[-1.3, 1.2], [-0.9, 1.35], [-0.5, 1.2], [-0.1, 1.35]]]] as never,
  [[0xa34a22, [[-0.8, -1], [-0.8, 0.1], [0.5, 0.1], [0.5, -1]]], [0x3a3f8f, [[-1.1, 0.05], [-0.15, 0.85], [0.8, 0.05]]], [0xe0a01e, ringOf(0.9, 1.05, 0.28)], [0x2f8f3f, [[1.05, -1], [1.0, -0.1], [0.7, 0.2]]], [0x2f8f3f, [[1.0, -0.1], [1.35, 0.15]]], [0x2f8f3f, [[-1.35, -1.05], [0, -1.12], [1.4, -1.05]]]],
  [[0x6b3a20, ringOf(0, 0.35, 0.55)], [0x27304f, [[-0.5, 0.75], [-0.45, 1.2], [0.45, 1.2], [0.5, 0.75], [-0.5, 0.75]]], [0x1d3f9b, [[-0.35, -0.2], [-0.6, -1], [0.6, -1], [0.35, -0.2]]], [0x6b3a20, [[0.4, -0.3], [0.95, 0.1]]], [0x6b3a20, [[-0.4, -0.3], [-0.95, 0.05]]], [0xc23b22, [[-0.22, 0.2], [0, 0.08], [0.22, 0.2]]]],
  [[0x7a4a22, [[-1, -0.3], [-0.6, -0.8], [0.6, -0.8], [1, -0.3], [-1, -0.3]]], [0xd0561c, [[0, -0.3], [0, 1.1], [0.8, 0], [0, 0]]], [0x2272b8, [[-1.3, -0.95], [-0.8, -0.8], [-0.3, -0.98], [0.3, -0.8], [0.8, -0.98], [1.3, -0.82]]]],
  [[0xe0a01e, [[0.2, 1.1], [-0.45, 0.8], [-0.6, 0.15], [-0.2, -0.4], [0.4, -0.5], [-0.05, -0.1], [-0.15, 0.4], [0.2, 1.1]]], ...[[0.8, 0.7], [1.0, -0.3], [-1.05, 0.9], [-1.0, -0.8]].flatMap(([x, y]) => [[0x3a56b0, [[x! - 0.16, y!], [x! + 0.16, y!]]], [0x3a56b0, [[x!, y! - 0.16], [x!, y! + 0.16]]]])] as never,
  [[0x6b3a20, ringOf(-0.5, 0.5, 0.4)], [0x1d3f9b, [[-0.75, 0.1], [-0.9, -0.9], [-0.1, -0.9], [-0.25, 0.1]]], [0xe06a55, ringOf(0.55, 0.1, 0.38)], [0x9b1d3c, [[0.35, -0.25], [0.2, -0.9], [0.95, -0.9], [0.75, -0.25]]], [0x6b3a20, [[-0.25, -0.2], [0.05, -0.45], [0.35, -0.35]]], [0xc2375a, [[0, 1.3], [-0.2, 1.45], [-0.3, 1.2], [0, 0.95], [0.3, 1.2], [0.2, 1.45], [0, 1.3]]]],
];
/** Room for this many at once: a new one goes up over the oldest. The rest of the wall is for what you find. */
const ROOM_FOR = 3;
const drawings = (): { shape: BufferGeometry; ends: number[] } => {
  const stock = createStock();
  const ends: number[] = [0];
  DRAWN.forEach((strokes, i) => {
    const place = spot(20.8 + (i % 3) * 4.6 + 0.25 * Math.sin(i * 5), 11.75 + 0.25 * Math.sin(i * 3.1), ROOM.back + 0.12, 0, 0, 0.07 * Math.sin(i * 2.3 + 1), 1.3);
    const sheet = new PlaneGeometry(3.0, 3.3, 6, 6);
    const at = sheet.getAttribute("position");
    // Its corners lift, where they aren't stuck down.
    for (let k = 0; k < at.count; k++) at.setZ(k, 0.10 * Math.max(0, -at.getY(k) - 0.7) * Math.abs(at.getX(k)));
    sheet.computeVertexNormals();
    stock.add(sheet, place, 0xd9cdb0, KIND.paper);
    for (const [tone, points] of strokes) stock.add(line(points), place.clone().multiply(new Matrix4().makeScale(1, 1, 0.35)), tone, KIND.paper);
    ends.push(stock.length);
  });
  return { shape: stock.finish(), ends };
};

/** You, as she sees you, with what you found. */
export const YOU: ReadonlyArray<readonly [number, Array<[number, number]>]> = [
  [0x6b3a20, ringOf(-0.45, 0.75, 0.42)], [0x1c1c22, ringOf(-0.6, 0.85, 0.05)], [0x1c1c22, ringOf(-0.3, 0.85, 0.05)], [0xc2375a, [[-0.66, 0.65], [-0.45, 0.5], [-0.24, 0.65]]],
  [0x2f8f3f, [[-0.6, 0.3], [-0.85, -0.6], [-0.05, -0.6], [-0.3, 0.3]]], [0x6b3a20, [[-0.65, -0.62], [-0.7, -1.25]]], [0x6b3a20, [[-0.25, -0.62], [-0.2, -1.25]]],
  [0x6b3a20, [[-0.35, 0.1], [0.05, 0.05], [0.35, 0.3]]], [0x6b3a20, [[-0.65, 0.1], [-1.05, 0.45]]],
  [0xb5622e, ringOf(0.75, 0.55, 0.48)], [0xb5622e, [[0.35, 0.72], [0.75, 0.66], [1.15, 0.72]]], [0xe0a01e, [[0.29, 0.5], [0.75, 0.44], [1.21, 0.5]]], [0xb5622e, [[0.4, 0.28], [0.75, 0.22], [1.1, 0.28]]], [0xc2375a, ringOf(0.92, 0.36, 0.08, 0.7)],
  ...[[0.2, 1.3], [1.2, 1.25], [1.15, -0.6]].flatMap(([x, y]): Array<readonly [number, Array<[number, number]>]> => [[0xe0a01e, [[x! - 0.13, y!], [x! + 0.13, y!]]], [0xe0a01e, [[x!, y! - 0.13], [x!, y! + 0.13]]]]),
];
/** One of her drawings, to hold up. */
export const createSheet = (things: ShaderMaterial) => {
  const stock = createStock();
  const ends: number[] = [0];
  for (const strokes of [...DRAWN, YOU]) {
    const sheet = new PlaneGeometry(3.0, 3.3, 6, 6);
    const at = sheet.getAttribute("position");
    for (let k = 0; k < at.count; k++) at.setZ(k, 0.07 * at.getX(k) * at.getX(k) - 0.05 * Math.max(-at.getY(k), 0));
    sheet.computeVertexNormals();
    stock.add(sheet, null, 0xe2d6ba, KIND.paper);
    const back = sheet.clone().rotateY(Math.PI);
    stock.add(back, null, 0xcfc3a6, KIND.paper);
    for (const [tone, points] of strokes) stock.add(line(points), new Matrix4().makeTranslation(0, 0, 0.10), tone, KIND.paper);
    ends.push(stock.length);
  }
  const shape = stock.finish();
  const mesh = new Mesh(shape, things);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.visible = false;
  let which = Math.floor(Math.random() * DRAWN.length);
  /** The next one is of you. */
  let ofYou = false;
  return {
    mesh,
    /** A new one, straight off the table. */
    next(): void {
      which = (which + 1) % DRAWN.length;
      const one = ofYou ? DRAWN.length : which;
      ofYou = false;
      shape.setDrawRange(ends[one]!, ends[one + 1]! - ends[one]!);
      mesh.visible = true;
    },
    sitFor(): void {
      ofYou = true;
    },
    /** Still waiting for her to get round to drawing you. */
    get sitting(): boolean {
      return ofYou;
    },
    hide(): void {
      mesh.visible = false;
    },
    /** Between her two hands. */
    hold(child: Ade): void {
      child.palmAt("R", mesh.position, mesh.quaternion);
      child.palmAt("L", HAND, mesh.quaternion);
      mesh.position.add(HAND).multiplyScalar(0.5);
      mesh.quaternion.copy(child.root.quaternion);
      mesh.position.add(HAND.set(0, -0.1, 0.4).applyQuaternion(mesh.quaternion));
      mesh.scale.setScalar(1.75);
    },
    dispose: () => shape.dispose(),
  };
};
export type Sheet = ReturnType<typeof createSheet>;
const HAND = new Vector3();

/** A cloth on a line, pinned at its top. */
export const hung = (stock: Stock, outline: Array<[number, number]>, wide: number, tall: number, x: number, y: number, z: number, tone: number, of: typeof KIND.print | typeof KIND.cloth, seed: number): void => {
  const flat = new PlaneGeometry(1, 1, 18, 18);
  const at = flat.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const v = 0.5 - at.getY(i);
    let k = 0;
    while (k < outline.length - 2 && outline[k + 1]![1] < v) k++;
    const [a, b] = [outline[k]!, outline[k + 1]!];
    const half = lerp(a[0], b[0], clamp((v - a[1]) / Math.max(b[1] - a[1], 0.001), 0, 1));
    const u = at.getX(i) * 2 * half;
    at.setXYZ(i, u * wide, -v * tall - 0.25 * Math.sin(Math.abs(u) * 3), 0.28 * Math.sin(u * 9 + seed) * (0.3 + v) + 0.12 * Math.sin(u * 17 + v * 3 + seed));
  }
  flat.computeVertexNormals();
  stock.add(flat, spot(x, y, z), tone, of, () => 0.92, (p) => [p.x + seed * 5, p.y]);
};
export const SHIRT: Array<[number, number]> = [[0.16, 0], [0.5, 0.06], [0.5, 0.32], [0.31, 0.34], [0.33, 1]];
export const PLAIN: Array<[number, number]> = [[0.5, 0], [0.5, 1]];
/** A line right across the room. Gives back how far it sags there. */
export const washingLine = (stock: Stock): ((x: number) => number) => {
  const drop = (x: number): number => -1.6 * (1 - (x / ROOM.half) ** 2);
  stock.add(tube([[-33, 0, 0], [-16, drop(-16), 0], [0, drop(0), 0], [16, drop(16), 0], [33, 0, 0]], 0.05, 40, 5), null, 0xb9b0a0, KIND.cloth);
  return drop;
};

export const createExtras = async (things: ShaderMaterial, light: Uniforms, say: Say, breathe: () => Promise<void>) => {
  const trash: Array<{ dispose(): void }> = [];
  const [solid, still] = [new Group(), new Group()];
  const mesh = (shape: BufferGeometry, material: ShaderMaterial, to: Group, order = 1): Mesh => {
    const one = new Mesh(shape, material);
    one.frustumCulled = false;
    one.renderOrder = order;
    trash.push(shape);
    if (material !== things) trash.push(material);
    to.add(one);
    return one;
  };
  const glow = things.uniforms.uGlow as { value: number };

  // ─── The blanket she sleeps under ──────────────────────────────────────────
  let stock = createStock();
  stock.add(carved((x, y, z) => {
    const long = 6.2;
    const k = clamp((z + long) / (2 * long), 0, 1);
    const tall = 2.5 - 0.5 * k + 0.45 * Math.exp(-((k - 0.88) ** 2) * 90);
    const lump = (Math.hypot(x / (3.6 - 0.5 * k), y / tall) - 1) * 2.0;
    const ends = Math.abs(z) - long + 0.5;
    return Math.max(lump, ends, -y - 0.3) - 0.35 + 0.10 * Math.sin(x * 1.9 + z * 0.7) + 0.09 * Math.sin(z * 1.4 - x);
  }, [-4.8, -1, -7.2], [4.8, 3.6, 7.2], 0.36), null, 0xf0e6ff, KIND.print, (p) => 0.6 + 0.4 * clamp(p.y / 1.4, 0, 1), (p) => [p.x + 3, p.z - p.y]);
  const blanket = mesh(stock.finish(), things, solid);
  blanket.position.set(BED_AT.x + 0.2, FLOOR + 5.2, BED_AT.z + 5.6);

  await breathe();
  // ─── His bed: a mattress that rolls away, a pillow, and a blanket ───────────
  stock = createStock();
  stock.add(carved((x, y, z) => {
    const [ax, az] = [Math.abs(x) - 11.6, Math.abs(z) - 4.0];
    return Math.hypot(Math.max(ax, 0), Math.max(az, 0), Math.max(Math.abs(y) - 0.12, 0)) - 0.42 + 0.05 * Math.sin(x * 1.6) * Math.sin(z * 1.4);
  }, [-12.6, -1, -5], [12.6, 1, 5], 0.34), spot(12, 0.55, 0), 0x8fa6b8, KIND.cloth, (p) => 0.6 + 0.4 * clamp(p.y, 0, 1));
  const mattress = mesh(stock.finish(), things, solid);
  await breathe();
  stock = createStock();
  stock.add(carved((x, y, z) => {
    const pinch = 1 - 0.18 * Math.min(1, (Math.abs(x) / 2.8) * (Math.abs(z) / 3.4));
    // Pressed down where his head is.
    return egg(x, y, z, [0, 0, 0], [2.9 * pinch, 1.0, 3.6 * pinch]) + 0.35 * Math.exp(-(x * x + z * z) / 5) * (y > 0 ? 1 : 0) + 0.07 * Math.sin(z * 2 + x);
  }, [-3.4, -1.6, -4.2], [3.4, 1.6, 4.2], 0.28), spot(3.1, 1.75, 0, 0, 0.06, 0.05), 0xe2d6bd, KIND.cloth, () => 0.9);
  const pillow = mesh(stock.finish(), things, solid);
  await breathe();
  stock = createStock();
  stock.add(carved((x, y, z) => {
    // Over his shoulder, down to his waist, up over his hip, and along his legs, which are drawn up a little.
    const k = clamp(x / 15.5, 0, 1);
    const tall = 4.7 - 0.7 * Math.exp(-((k - 0.24) ** 2) * 90) - 2.0 * smooth(0.45, 0.95, k) + 0.5 * Math.exp(-((k - 0.98) ** 2) * 160);
    const middle = 1.3 * Math.exp(-((k - 0.62) ** 2) * 16);
    const wide = 3.5 - 0.7 * k;
    const lump = (Math.hypot((z - middle) / wide, y / tall) - 1) * 2.1;
    return Math.max(lump, Math.abs(x - 7.75) - 7.5, -y - 0.3) - 0.35 + 0.11 * Math.sin(z * 1.7 + x * 0.8) + 0.10 * Math.sin(x * 1.3 - z);
  }, [-1, -1, -5.2], [16.5, 5.8, 5.8], 0.36), null, 0xffc9b0, KIND.print, (p) => 0.55 + 0.45 * clamp(p.y / 1.6, 0, 1), (p) => [p.x * 0.9 + 9, p.z - p.y]);
  const cover = mesh(stock.finish(), things, solid);
  const kufi = new Group();
  solid.add(kufi);
  mattress.visible = pillow.visible = cover.visible = kufi.visible = false;
  let covered = 0;
  const bedding = {
    /** How high the middle of him is, lying on his side. */
    high: FLOOR + 3.3,
    /** Unrolled this much, from the end where his head goes. */
    lay(k: number): void {
      const [x, z] = spots.bed;
      mattress.visible = pillow.visible = k > 0.03;
      mattress.position.set(x - 13.2, FLOOR + 0.05, z);
      mattress.scale.set(Math.max(k, 0.03), 1 + 1.6 * (1 - k), 1);
      pillow.position.copy(mattress.position);
      pillow.scale.setScalar(smooth(0.1, 0.6, k) || 0.01);
    },
    under(k: number): void {
      covered = k;
      cover.visible = k > 0.02;
      cover.position.set(spots.bed[0] - 4.6, FLOOR + 0.8, spots.bed[1]);
      kufi.visible = k > 0.5;
      // On his stool, where he won't roll on it.
      kufi.position.set(stoolAt.x - 1.2, SEAT.y - 1.3, stoolAt.z - 0.3);
    },
    kufi,
  };

  await breathe();
  // ─── A tent, made of a bed cloth ───────────────────────────────────────────
  stock = createStock();
  const [peak, reach, deep] = [17.2, 7.0, 10.5];
  const cloth = new PlaneGeometry(2, 1, 56, 22);
  const at = cloth.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const [u, v] = [at.getX(i), at.getY(i) + 0.5];
    const a = Math.abs(u);
    const sag = 0.7 * Math.sin(Math.PI * v) * (1 - a) + 1.1 * Math.sin(Math.PI * a) * (0.6 + 0.4 * Math.sin(v * 5));
    const fold = 0.28 * Math.sin(v * 21 + a * 3) * a * a;
    // Its front edge is thrown back a little, so you can see in.
    at.setXYZ(i, u * reach + Math.sign(u) * fold - Math.sign(u) * sag * 0.15, peak * (1 - a ** 1.75) - sag * 0.6, (v - 0.5) * deep - 0.9 * a * v);
  }
  cloth.computeVertexNormals();
  stock.add(cloth, null, 0xffffff, KIND.print, () => 0.95, (p) => [p.x * 1.3 + p.y, p.z]);
  // And a second cloth across the back of it.
  const behind = new PlaneGeometry(2, 1, 40, 16);
  const from = behind.getAttribute("position");
  for (let i = 0; i < from.count; i++) {
    const [u, v] = [from.getX(i), from.getY(i) + 0.5];
    const a = Math.abs(u);
    from.setXYZ(i, u * reach * 0.97, v * peak * 0.985 * (1 - a ** 1.75), -deep / 2 + 0.35 + 0.22 * Math.sin(u * 17 + v * 2) * (1.1 - v));
  }
  behind.computeVertexNormals();
  stock.add(behind, null, 0xffe9d0, KIND.print, () => 0.9, (p) => [p.x + 4, p.y + 2]);
  stock.add(new CylinderGeometry(0.16, 0.16, deep + 1.6, 8), spot(0, peak - 0.25, 0.1, Math.PI / 2), 0x7a5232, KIND.wood);
  for (const z of [-deep / 2 + 0.3]) stock.add(new CylinderGeometry(0.2, 0.22, peak, 8), spot(0, peak / 2, z), 0x7a5232, KIND.wood);
  const tent = mesh(stock.finish(), things, solid);
  tent.position.set(TENT.x, FLOOR, TENT.z);
  tent.rotation.y = -0.16;

  await breathe();
  // ─── Washing ───────────────────────────────────────────────────────────────
  stock = createStock();
  const drop = washingLine(stock);
  hung(stock, PLAIN, 6.6, 7.4, -23.5, drop(-23.5), 0.05, 0xffffff, KIND.print, 1);
  hung(stock, SHIRT, 6.6, 6.2, -14.2, drop(-14.2), 0.05, 0xc9a23a, KIND.cloth, 2);
  hung(stock, SHIRT, 6.4, 6.8, 15.6, drop(15.6), 0.05, 0xd8d0c0, KIND.cloth, 3);
  hung(stock, PLAIN, 5.4, 5.8, 23.6, drop(23.6), 0.05, 0x9a3044, KIND.cloth, 4);
  for (const x of [-26.2, -20.8, -15.7, -12.7, 14.1, 17.1, 21.4, 25.8]) stock.add(new BoxGeometry(0.16, 0.6, 0.22), spot(x, drop(x), 0.05), 0xa87b4a, KIND.wood);
  const washing = mesh(stock.finish(), things, solid);
  washing.position.set(0, 19.5, -37);

  await breathe();
  // ─── Her drawings ──────────────────────────────────────────────────────────
  const drawn = drawings();
  const gallery = mesh(drawn.shape, things, still, 1);

  await breathe();
  // ─── A clock that is right ─────────────────────────────────────────────────
  stock = createStock();
  const [cx, cy, cz] = [BACK_WINDOW.x - 0.1, BACK_WINDOW.y + BACK_WINDOW.high + 3.6, ROOM.back + 0.3];
  stock.add(new TorusGeometry(1.75, 0.22, 10, 48), null, 0xb98a3c, KIND.brass);
  stock.add(new CylinderGeometry(1.75, 1.75, 0.2, 40), spot(0, 0, -0.1, Math.PI / 2), 0xe6dcc2, KIND.paper);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.2832;
    stock.add(new BoxGeometry(i % 3 ? 0.07 : 0.13, i % 3 ? 0.22 : 0.36, 0.05), spot(1.36 * Math.sin(a), 1.36 * Math.cos(a), 0.03, 0, 0, -a), 0x201812, KIND.paper);
  }
  // A green dot at each prayer.
  for (const hour of PRAYERS) {
    const a = ((hour % 12) / 12) * 6.2832;
    stock.add(new SphereGeometry(0.1, 8, 6), spot(1.58 * Math.sin(a), 1.58 * Math.cos(a), 0.05), 0x12724a, KIND.paint);
  }
  const clock = mesh(stock.finish(), things, still);
  clock.position.set(cx, cy, cz);
  const hand = (wide: number, long: number, tone: number, z: number): Mesh => {
    const own = createStock();
    own.add(new BoxGeometry(wide, long, 0.04), spot(0, long / 2 - 0.2, 0), tone, KIND.paper);
    const one = mesh(own.finish(), things, still);
    one.position.set(cx, cy, cz + z);
    return one;
  };
  const [hourHand, minuteHand, secondHand] = [hand(0.16, 1.05, 0x201812, 0.10), hand(0.11, 1.45, 0x201812, 0.14), hand(0.05, 1.5, 0x9b1d1d, 0.18)];

  await breathe();
  // ─── The planets he made, on a string ──────────────────────────────────────
  const mobile = new Group();
  still.add(mobile);
  const balls: Array<{ at: Vector3; r: number; mesh: Mesh }> = [];
  stock = createStock();
  stock.add(new CylinderGeometry(0.03, 0.03, 12, 5), spot(0, 6, 0), 0xb9b0a0, KIND.cloth);
  for (const turn of [0, 1.2]) stock.add(new CylinderGeometry(0.09, 0.09, 6.6 - turn, 7), spot(0, -turn * 0.12, 0, 0, turn, Math.PI / 2), 0x7a5232, KIND.wood);
  const arms = mesh(stock.finish(), things, mobile);
  const sun = 0xe08a1e;
  ([[3.15, 0, 2.6, 0.78, 0xb4502a], [-3.15, 0, 3.3, 1.02, 0xd8b06a], [2.6 * Math.cos(1.2), -2.6 * Math.sin(1.2), 4.4, 0.62, 0x2f7f9a], [-2.6 * Math.cos(1.2), 2.6 * Math.sin(1.2), 1.9, 0.5, 0x9a9088], [0, 0, 1.6, 1.0, sun]] as const).forEach(([x, z, down, r, tone], i) => {
    const own = createStock();
    own.add(new CylinderGeometry(0.022, 0.022, down, 4), spot(0, -down / 2, 0), 0xb9b0a0, KIND.cloth);
    own.add(new SphereGeometry(r, 28, 20), spot(0, -down - r * 0.9, 0), tone, KIND.lume);
    if (i === 1) for (const [wide, thick] of [[1.62, 0.07], [1.9, 0.045]] as const) own.add(new TorusGeometry(wide, thick, 6, 48), spot(0, -down - r * 0.9, 0, Math.PI / 2 - 0.42, 0.12, 0), 0xc9983f, KIND.brass);
    const one = mesh(own.finish(), things, mobile);
    one.position.set(x, 0, z);
    balls.push({ at: new Vector3(0, -down - r * 0.9, 0), r: Math.max(r, i === 1 ? 1.6 : 0.8), mesh: one });
  });
  // One string has nothing on it.
  const DOWN = 5.5;
  const JUPITER = 1.2;
  stock = createStock();
  const [gx, gz] = [-1.97, -3.01];
  stock.add(new CylinderGeometry(0.022, 0.022, DOWN, 4), spot(0, -DOWN / 2, 0), 0xb9b0a0, KIND.cloth);
  stock.add(new TorusGeometry(0.34, 0.06, 8, 28), spot(0, -DOWN - 0.32, 0), 0xc9983f, KIND.brass);
  const gap = mesh(stock.finish(), things, mobile);
  stock = createStock();
  stock.add(new CylinderGeometry(0.08, 0.08, 3.6, 7), spot(gx / 2, 0.1, gz / 2, 0, 2.15, Math.PI / 2), 0x7a5232, KIND.wood);
  arms.add(mesh(stock.finish(), things, mobile));
  stock = createStock();
  addJupiter(stock, JUPITER);
  const missing = mesh(stock.finish(), things, mobile);
  gap.add(missing);
  const home = new Vector3(0, -DOWN - 0.62 - JUPITER, 0);
  balls.push({ at: home, r: 1.6, mesh: gap });
  /** On its way up to its string: from where, and how far along it is. */
  const rising = { from: new Vector3(), k: 1 };
  const spin = { a: 0.4, v: 0.1 };

  await breathe();
  // ─── A jar of the sea ──────────────────────────────────────────────────────
  const shaken = { value: 0 };
  const jar = mesh(new LatheGeometry([[0, 0], [1.0, 0.02], [1.15, 0.2], [1.15, 2.3], [0.85, 2.75], [0.85, 3.1], [0.95, 3.15], [0.95, 3.3]].map(([r, y]) => new Vector2(r, y)), 40), new ShaderMaterial({
    uniforms: { uShaken: shaken, uTime: light.uTime!, uKeyColour: light.uKeyColour!, uFront: light.uFront!, uBack: light.uBack! },
    transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: "varying vec3 vPlace, vFacing, vRest; void main() { vRest = position; vec4 w = modelMatrix * vec4(position, 1.0); vPlace = w.xyz; vFacing = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */ `
      uniform float uShaken, uTime;
      uniform vec3 uKeyColour, uFront, uBack;
      varying vec3 vPlace, vFacing, vRest;
      float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main() {
        vec3 n = vFacing / max(length(vFacing), 0.001), v = normalize(cameraPosition - vPlace);
        float rim = pow(1.0 - abs(dot(n, v)), 2.0);
        float water = smoothstep(2.32, 2.26, vRest.y);
        // Each speck lights where the water moves.
        vec3 q = vRest * 3.2 + vec3(sin(uTime * 1.3 + vRest.y * 2.0), uTime * 0.35, cos(uTime * 1.1)) * (0.25 + uShaken);
        vec3 cell = floor(q), f = fract(q) - 0.5;
        float h = hash(cell);
        float spark = smoothstep(0.30, 0.0, length(f)) * step(0.45, h) * (0.5 + 0.5 * sin(uTime * (2.0 + 5.0 * h) + h * 40.0));
        vec3 sea = vec3(0.05, 0.62, 0.85) * (0.10 + 1.5 * uShaken) + vec3(0.30, 1.0, 0.95) * spark * (0.35 + 3.0 * uShaken);
        vec3 c = sea * water + (uKeyColour * 0.10 + uFront + uBack * 0.2 + 0.01) * (rim * 0.9 + 0.05);
        gl_FragColor = vec4(c, clamp(0.10 + 0.5 * rim + water * (0.35 + 0.4 * uShaken), 0.0, 1.0));
      }`,
  }), still, 6);
  jar.position.copy(JAR);

  await breathe();
  // ─── Nail holes in the roof ────────────────────────────────────────────────
  const HOLES: Array<[number, number, number]> = [[-15, -9, 1], [-11.5, -14, 0.7], [-13, -27, 1], [-7.6, -20, 0.8], [-4.5, -30, 0.7], [-9.5, -30.5, 1], [-1.5, -24, 0.8], [2.8, -19, 1], [4.6, -29, 0.7], [7.2, -22.5, 0.9], [8.4, -13, 1.1], [11.5, -28, 0.8], [13.2, -17, 1], [15.8, -24, 0.7], [16, -11, 0.9], [0.8, -31.5, 0.6]];
  const [corner, hole] = [[] as number[], [] as number[]];
  const order: number[] = [];
  HOLES.filter((_, i) => i % 2 === 0).map(([x, z, r]) => [x * 1.78, z * 1.54, r * 1.25] as const).forEach(([x, z, r], i) => {
    // Smoke shows up only a few of them on their way down.
    for (const sort of i === 1 || i === 3 || i === 5 ? [0, 1, 2] : [1, 2]) {
      const first = corner.length / 3;
      for (const [a, b] of [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const) {
        corner.push(a, b, sort);
        hole.push(x, ROOM.top - 0.12, z, r);
      }
      order.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  });
  const holes = new BufferGeometry();
  holes.setAttribute("position", new BufferAttribute(new Float32Array(corner), 3));
  holes.setAttribute("hole", new BufferAttribute(new Float32Array(hole), 4));
  holes.setIndex(order);
  const roof = { uSun: { value: new Vector4(0, 1, 0, 0) }, uSunColour: { value: new Vector3(1, 0.9, 0.7) }, uStars: { value: 0 }, uTime: light.uTime! };
  const beams = mesh(holes, new ShaderMaterial({
    uniforms: roof, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 hole;
      uniform vec4 uSun;
      varying vec3 vPlace;
      varying vec3 vAt;
      void main() {
        vAt = position;
        vec3 way = -uSun.xyz;
        float far = (${(ROOM.top - FLOOR - 0.2).toFixed(2)}) / max(uSun.y, 0.2);
        vec3 p = hole.xyz;
        if (position.z < 0.5) {
          p += way * far * position.y;
          vec3 side = cross(way, cameraPosition - p);
          p += side / max(length(side), 0.001) * position.x * hole.w * (0.30 + 1.15 * position.y);
        } else if (position.z < 1.5) {
          p += way * far + vec3(position.x * 0.62 * hole.w, 0.03, (position.y - 0.5) * 1.2 * hole.w / max(uSun.y, 0.3));
        } else p += vec3(position.x * 0.16 * hole.w, 0.0, (position.y - 0.5) * 0.36 * hole.w);
        vPlace = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec4 uSun;
      uniform vec3 uSunColour;
      uniform float uStars, uTime;
      varying vec3 vPlace, vAt;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        if (abs(vPlace.x) > ${ROOM.half.toFixed(1)} || vPlace.z < ${ROOM.back.toFixed(1)}) discard;
        vec3 c;
        if (vAt.z < 0.5) {
          float across = 1.0 - vAt.x * vAt.x;
          float smoke = 0.7 + 0.3 * sin(vPlace.y * 0.9 + uTime * 0.3 + vPlace.x) * sin(vPlace.y * 2.1 - uTime * 0.2);
          c = uSunColour * uSun.w * across * across * 0.13 * smoke * (1.0 - 0.72 * vAt.y);
        } else {
          float d = length(vec2(vAt.x, vAt.y * 2.0 - 1.0));
          float disc = smoothstep(1.0, 0.45, d);
          c = vAt.z < 1.5 ? uSunColour * uSun.w * disc * 1.5 : disc * (uSunColour * uSun.w * 5.0 + vec3(0.75, 0.85, 1.0) * uStars * (2.4 + 0.7 * sin(uTime * 1.7 + vPlace.x * 9.0)));
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  }), still, 7);

  await breathe();
  // ─── Dust in the light ─────────────────────────────────────────────────────
  const many = IS_TOUCH ? 40 : 90;
  const motes = new BufferGeometry();
  motes.setAttribute("position", new BufferAttribute(Float32Array.from({ length: many * 3 }, () => Math.random()), 3));
  const dusty = { uTime: light.uTime!, uSun: roof.uSun, uSunColour: roof.uSunColour, uKey: light.uKey!, uKeyColour: light.uKeyColour!, uDot: { value: 2 } };
  const dustLook = new ShaderMaterial({
    uniforms: dusty, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime, uDot;
      uniform vec4 uKey;
      uniform vec3 uKeyColour;
      varying vec3 vC;
      void main() {
        vec3 s = position;
        vec3 p = vec3(s.x + 0.012 * sin(uTime * 0.21 + s.y * 20.0), fract(s.y - uTime * 0.0035 * (0.5 + s.z)), s.z + 0.01 * sin(uTime * 0.17 + s.x * 30.0));
        float edge = smoothstep(0.0, 0.1, p.y) * smoothstep(1.0, 0.9, p.y);
        p = vec3((p.x - 0.5) * 60.0, mix(${FLOOR.toFixed(1)}, 23.0, p.y), mix(-50.0, -3.0, p.z));
        float near = uKey.w > 0.5 ? 60.0 / (60.0 + dot(uKey.xyz - p, uKey.xyz - p)) : 0.16;
        vC = uKeyColour * near * edge * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 0.8 + s.x * 50.0), 2.0)) * 0.5;
        vec4 v = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp(uDot * 95.0 / max(-v.z, 5.0), 1.0, 7.0);
      }`,
    fragmentShader: "varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vC * smoothstep(0.5, 0.1, d), 1.0); }",
  });
  const dust = new Points(motes, dustLook);
  dust.frustumCulled = false;
  dust.renderOrder = 7;
  still.add(dust);
  trash.push(motes, dustLook);

  await breathe();
  // ─── The mosquito net ──────────────────────────────────────────────────────
  const down = { value: 0 };
  const net = mesh(new CylinderGeometry(1, 1, 1, 72, 24, true), new ShaderMaterial({
    uniforms: { uDown: down, uTime: light.uTime!, uKey: light.uKey!, uKeyColour: light.uKeyColour!, uFront: light.uFront!, uBack: light.uBack! },
    transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uDown, uTime;
      varying vec3 vPlace, vFacing;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        float k = 1.0 - uv.y, a = uv.x * 6.2832;
        // Let down it stands round the bed; tied up it is a long knot.
        float open = 0.10 + 0.90 * smoothstep(0.0, 0.42, k);
        vec2 box = vec2(cos(a), sin(a)) / pow(pow(abs(cos(a)), 5.0) + pow(abs(sin(a)), 5.0), 0.2);
        float fold = 1.0 + 0.035 * sin(a * 23.0) + 0.02 * sin(a * 41.0 + 1.0);
        vec3 wide = vec3(box.x * 5.9 * open * fold, -k * ${(ROOM.top - FLOOR - 5.1).toFixed(1)}, box.y * 11.2 * open * fold);
        // Gathered up, twisted, and tucked into itself.
        float knot = 0.16 + 0.34 * smoothstep(0.0, 0.5, k) + 1.25 * smoothstep(0.40, 0.72, k) * (1.0 - 0.85 * smoothstep(0.78, 1.0, k));
        float twist = a + k * 2.6;
        vec3 tied = vec3(cos(twist) * knot * (1.0 + 0.17 * sin(a * 7.0) + 0.10 * sin(a * 2.0 + k * 5.0)) + 0.16 * sin(k * 6.0), -k * 7.6 + 0.25 * knot * sin(a * 3.0), sin(twist) * knot * (1.0 + 0.17 * sin(a * 7.0)));
        vec3 p = mix(tied, wide, uDown);
        p.x += 0.10 * sin(uTime * 0.7 + p.y * 0.3) * k;
        vFacing = mat3(modelMatrix) * normalize(vec3(cos(a + 0.5 * cos(a * 23.0)), 0.15, sin(a + 0.5 * cos(a * 23.0))));
        vec4 w = modelMatrix * vec4(p, 1.0);
        vPlace = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDown;
      uniform vec4 uKey;
      uniform vec3 uKeyColour, uFront, uBack;
      varying vec3 vPlace, vFacing;
      varying vec2 vUv;
      void main() {
        vec3 n = vFacing / max(length(vFacing), 0.001), v = normalize(cameraPosition - vPlace);
        float rim = pow(1.0 - abs(dot(n, v)), 1.6);
        vec3 to = uKey.w > 0.5 ? uKey.xyz - vPlace : uKey.xyz * 12.0;
        float l = abs(dot(n, to / max(length(to), 0.1)));
        vec3 c = vec3(0.62, 0.65, 0.68) * (uKeyColour * (uKey.w > 0.5 ? 430.0 / (430.0 + dot(to, to)) : 0.35) * (0.25 + 0.75 * l) + uFront * 0.55 + uBack * 0.15) * mix(0.62 + 0.38 * sin(vUv.x * 44.0), 1.0, uDown);
        gl_FragColor = vec4(c, mix(0.55, 0.10 + 0.34 * rim, uDown));
      }`,
  }), still, 5);
  net.position.set(BED_AT.x - 0.3, ROOM.top - 0.5, BED_AT.z);

  await breathe();
  // ─── A gecko on the glass, and the moths it is after ───────────────────────
  const gecko = { uStride: { value: 0 }, uBend: { value: 0 }, uTime: light.uTime!, uGlowing: { value: new Vector3() }, uDay: light.uFront!, uLeft: { value: 0 } };
  const lizard = mesh(new PlaneGeometry(4.6, 6.4), new ShaderMaterial({
    uniforms: gecko, transparent: true, depthWrite: false, vertexShader: FLAT,
    fragmentShader: /* glsl */ `
      uniform float uStride, uBend, uTime, uLeft;
      uniform vec3 uGlowing, uDay;
      varying vec2 vAt;
      varying vec3 vPlace;
      float bar(vec2 p, vec2 a, vec2 b, float ra, float rb) {
        vec2 q = p - a, d = b - a;
        float t = clamp(dot(q, d) / max(dot(d, d), 0.0001), 0.0, 1.0);
        return length(q - d * t) - mix(ra, rb, t);
      }
      float melt(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
      void main() {
        vec2 p = vAt - vec2(0.0, 0.7);
        float swim = sin(uStride + p.y * 1.5) * uBend;
        p.x += swim * (0.12 + 0.10 * abs(p.y)) + 0.35 * smoothstep(-0.9, -3.2, p.y) * sin(uTime * 0.6);
        float d = bar(p, vec2(0.0, 1.36), vec2(0.0, 1.62), 0.33, 0.20);
        d = melt(d, bar(p, vec2(0.0, 1.0), vec2(0.0, 0.6), 0.22, 0.32), 0.25);
        d = melt(d, bar(p, vec2(0.0, 0.5), vec2(0.0, -0.7), 0.36, 0.26), 0.3);
        d = melt(d, bar(p, vec2(0.0, -0.8), vec2(0.0, -3.1), 0.22, 0.02), 0.2);
        for (int i = 0; i < 4; i++) {
          float side = i < 2 ? 1.0 : -1.0, fore = mod(float(i), 2.0);
          float step_ = sin(uStride + (side > 0.0 ? 0.0 : 3.14) + fore * 3.14) * uBend * 0.32;
          vec2 a = vec2(side * 0.22, fore > 0.5 ? 0.70 : -0.62);
          vec2 b = a + vec2(side * 0.55, (fore > 0.5 ? 0.12 : -0.20) + step_ * 0.6);
          vec2 c = b + vec2(side * 0.28, (fore > 0.5 ? 0.46 : -0.40) + step_);
          d = melt(d, min(bar(p, a, b, 0.14, 0.10), bar(p, b, c, 0.10, 0.07)), 0.12);
          // Five toes, each with its pad flat on the glass.
          for (int k = 0; k < 5; k++) {
            float turn = (float(k) - 2.0) * 0.62 + (fore > 0.5 ? 1.05 : -1.05);
            vec2 e = c + vec2(side * cos(turn), sin(turn)) * 0.27;
            d = melt(d, min(bar(p, c, e, 0.035, 0.03), length(p - e) - 0.075), 0.03);
          }
        }
        float soft = max(fwidth(d), 0.004);
        float body = smoothstep(soft, -soft, d);
        if (body < 0.01) discard;
        float thick = clamp(-d / 0.32, 0.0, 1.0);
        // The lamp is behind it, so its thin parts glow and its insides show dark.
        vec3 skin = mix(vec3(1.0, 0.62, 0.42), vec3(0.62, 0.40, 0.29), thick);
        float insides = smoothstep(0.30, 0.0, length((p - vec2(0.02, 0.0)) * vec2(1.4, 0.55))) * 0.5;
        float ribs = 0.05 * sin(p.y * 38.0) * thick;
        vec3 c = skin * (uGlowing * mix(1.1, 0.42, thick) * (1.0 - insides) + uDay * 1.1 + 0.012) * (1.0 + ribs);
        float eyes = min(length(p - vec2(0.24, 1.42)), length(p - vec2(-0.24, 1.42)));
        c *= smoothstep(0.05, 0.10, eyes);
        gl_FragColor = vec4(c, body * 0.97 * (1.0 - uLeft));
      }`,
  }), still, 9);
  const lizardAt = { x: 17, y: 15, turn: 2.4, tx: 17, ty: 15, wait: 5, fled: 0 };
  const flown = new PlaneGeometry(1.5, 1.2);
  const mothLook = { uFlap: { value: 0 }, uGlowing: gecko.uGlowing };
  const moths = [0, 1].map((i) => ({
    seed: i * 7.3, on: 0, at: new Vector3(), landed: 0, gone: 0,
    mesh: mesh(flown, new ShaderMaterial({
      uniforms: { ...mothLook, uFlap: { value: 0 } }, transparent: true, depthWrite: false, vertexShader: FLAT,
      fragmentShader: /* glsl */ `
        uniform float uFlap;
        uniform vec3 uGlowing;
        varying vec2 vAt;
        varying vec3 vPlace;
        void main() {
          vec2 p = vec2(abs(vAt.x) / max(uFlap, 0.18), vAt.y);
          float fore = length((p - vec2(0.30, 0.10)) * vec2(1.0, 1.5 + p.x)) - 0.27;
          float hind = length((p - vec2(0.20, -0.14)) * vec2(1.1, 1.3)) - 0.19;
          float body = length(vAt * vec2(2.6, 0.9)) - 0.17;
          float d = min(min(fore, hind), body);
          float a = smoothstep(0.03, -0.02, d);
          if (a < 0.01) discard;
          float mark = smoothstep(0.03, 0.0, abs(length(p - vec2(0.34, 0.12)) - 0.07));
          vec3 c = mix(vec3(0.72, 0.60, 0.45), vec3(0.24, 0.15, 0.09), max(mark, smoothstep(0.02, -0.03, body)));
          gl_FragColor = vec4(c * (uGlowing * 0.9 + 0.02), a * 0.92);
        }`,
    }), still, 8),
  }));

  await breathe();
  // ─── A bare bulb ───────────────────────────────────────────────────────────
  const bright = { value: 0 };
  stock = createStock();
  stock.add(new CylinderGeometry(0.05, 0.05, ROOM.top - BULB.y - 1.6, 6), spot(0, (ROOM.top - BULB.y + 1.6) / 2, 0), 0x1c1814, KIND.cloth);
  stock.add(new CylinderGeometry(0.34, 0.40, 0.9, 16), spot(0, 1.2, 0), 0x17130f, KIND.paint);
  const wire = mesh(stock.finish(), things, still);
  const bulbShape = new LatheGeometry([[0, -0.95], [0.4, -0.85], [0.75, -0.45], [0.78, -0.05], [0.55, 0.45], [0.34, 0.85]].map(([r, y]) => new Vector2(r, y)), 28);
  const bulb = mesh(bulbShape, new ShaderMaterial({
    uniforms: { uBright: bright, uKeyColour: light.uKeyColour!, uFront: light.uFront! }, transparent: true, depthWrite: false,
    vertexShader: "varying vec3 vPlace, vFacing; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPlace = w.xyz; vFacing = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: "uniform float uBright; uniform vec3 uKeyColour, uFront; varying vec3 vPlace, vFacing; void main() { float f = abs(dot(vFacing / max(length(vFacing), 0.001), normalize(cameraPosition - vPlace))); vec3 c = vec3(1.0, 0.82, 0.55) * uBright * (1.6 + 6.0 * f * f) + (uKeyColour * 0.08 + uFront) * pow(1.0 - f, 2.0); gl_FragColor = vec4(c, clamp(0.12 + 0.5 * (1.0 - f) + uBright, 0.0, 1.0)); }",
  }), still, 6);
  wire.position.copy(BULB);
  bulb.position.copy(BULB);

  let time = 0;
  let ticked = -1;
  let night = false;
  let roofTick = 9;
  const [a, b] = [new Vector3(), new Vector3()];
  return {
    solid, still, jarAt: JAR, bulbAt: BULB,
    /** What is out this time. */
    set(what: { tent: boolean; washing: boolean; drawings: number; bulb: boolean }): void {
      tent.visible = what.tent;
      washing.visible = what.washing;
      const upTo = clamp(what.drawings, 0, DRAWN.length);
      const first = drawn.ends[Math.max(upTo - ROOM_FOR, 0)]!;
      gallery.geometry.setDrawRange(first, drawn.ends[upTo]! - first);
      wire.visible = bulb.visible = what.bulb;
    },
    /** Makes way for wetter things. */
    clearLine(): void {
      washing.visible = false;
    },
    narrow(on: boolean, half: number): void {
      mobile.position.set(on ? half * 0.52 + SHIFT : 19, on ? 22 : 22.5, on ? -12 : -19);
      mobile.scale.setScalar(on ? 0.8 : 1.45);
      lizardAt.x = lizardAt.tx = clamp(lizardAt.x, -half + 2, half - 2);
    },
    /** Where the missing one goes. */
    gapAt: (): Vector3 => gap.localToWorld(home.clone()),
    /** Up it goes, from where you are holding it. */
    hang(from: Vector3): void {
      rising.from.copy(from);
      rising.k = 0;
    },
    find(eye: Vector3, way: Vector3): { what: "jar" | "mobile" | "gap" | "gecko" | "bulb"; at: Vector3; far: number } | null {
      const near = (p: Vector3, r: number): number => {
        const t = b.copy(p).sub(eye).dot(way);
        return b.addScaledVector(way, -t).length() < r ? t : Infinity;
      };
      if (lizard.visible && lizardAt.fled <= 0) {
        const t = near(a.set(lizardAt.x, lizardAt.y, -0.4), 1.5);
        if (t < Infinity) return { what: "gecko", at: a.clone(), far: t };
      }
      for (const ball of balls) {
        const t = near(ball.mesh.localToWorld(a.copy(ball.at)), ball.r * 1.15);
        if (t < Infinity) return { what: ball.mesh === gap && jupiter() !== "hung" ? "gap" : "mobile", at: a.clone(), far: t };
      }
      if (bulb.visible) {
        const t = near(a.copy(BULB), 1.9);
        if (t < Infinity) return { what: "bulb", at: a.clone(), far: t };
      }
      const t = near(a.copy(JAR).setY(JAR.y + 1.5), 1.9);
      return t < Infinity ? { what: "jar", at: a.clone(), far: t } : null;
    },
    touch(what: "jar" | "mobile" | "gecko"): void {
      if (what === "jar") {
        shaken.value = 1;
        say("slosh", 0.8);
      } else if (what === "mobile") {
        spin.v += 1.9 * (spin.v < 0 ? -1 : 1);
        say("clack", 0.7);
      } else {
        lizardAt.fled = 14;
        say("flutter", 0.5);
      }
    },
    bedding,
    get shaken(): number {
      return shaken.value;
    },
    get moving(): boolean {
      return shaken.value > 0.05 || Math.abs(spin.v) > 0.3 || lizardAt.fled > 11;
    },
    /** `asleep` is whether someone is in the bed; `lamp` how bright the lantern is; `sunny` how much sun there is. */
    update(dt: number, now: { hour: number; asleep: boolean; under: number; lamp: number; lampAt: Vector3; sunny: number; dark: number; bulb: number; rain: number; dot: number }): void {
      time += dt;
      const h = ((now.hour % 24) + 24) % 24;
      dusty.uDot.value = now.dot;
      blanket.visible = now.under > 0.02;
      blanket.scale.set(1, now.under * (1 + 0.018 * Math.sin(time * 1.5)), 1);
      cover.scale.set(1, covered * (1 + 0.020 * Math.sin(time * 1.4)), 1);
      down.value += ((now.asleep ? 1 : 0) - down.value) * (1 - Math.exp(-dt * 1.8));
      washing.rotation.x = 0.035 * Math.sin(time * 0.8) + 0.02 * Math.sin(time * 1.31);

      hourHand.rotation.z = -(h / 12) * 6.2832;
      const minutes = (h % 1) * 60;
      minuteHand.rotation.z = -(minutes / 60) * 6.2832;
      const second = Math.floor(time);
      secondHand.rotation.z = -((second + 1 - Math.exp(-(time - second) * 22)) / 60) * 6.2832;
      if (second !== ticked) {
        ticked = second;
        say("tick", 0.5);
      }
      // The tin gives a knock now and then, as it cools after a day of sun.
      roofTick -= dt;
      if (roofTick < 0) {
        roofTick = 6 + 16 * Math.random();
        if (h > 17.5 && h < 21.5) say("roof", 0.4 + 0.5 * Math.random());
      }

      spin.v += (0.09 + 0.05 * Math.sin(time * 0.2) - spin.v) * (1 - Math.exp(-dt * 0.35));
      spin.a += spin.v * dt;
      arms.rotation.y = spin.a;
      for (let i = 0; i < balls.length; i++) {
        const { mesh: one } = balls[i]!;
        const [x, z] = ([[3.15, 0], [-3.15, 0], [0.94, -2.42], [-0.94, 2.42], [0, 0], [gx, gz]] as const)[i]!;
        const [c, s] = [Math.cos(spin.a), Math.sin(spin.a)];
        one.position.set(x * c + z * s, 0, z * c - x * s);
        // They swing out as they go round.
        const out = clamp(spin.v * spin.v * 0.10, 0, 0.5);
        one.rotation.set(0.03 * Math.sin(time * 1.1 + i) + (one.position.z * out) / 3.2 * -1, spin.a * 0.6 + i, 0.03 * Math.cos(time * 0.9 + i * 2) + (one.position.x * out) / 3.2);
      }
      missing.visible = jupiter() === "hung";
      if (rising.k < 1) {
        rising.k = Math.min(rising.k + dt / 1.7, 1);
        if (rising.k === 1) {
          spin.v += 2.4;
          say("clack", 0.8);
        }
      }
      missing.position.copy(home);
      if (rising.k < 1) {
        gap.updateWorldMatrix(true, false);
        missing.position.lerp(gap.worldToLocal(a.copy(rising.from)), 1 - smooth(0, 1, rising.k));
      }
      glow.value = 0.10 * now.dark;

      shaken.value *= Math.exp(-dt / 3.4);
      jar.rotation.z = 0.16 * Math.sin(time * 26) * smooth(0.82, 1, shaken.value);

      const sun = light.uKey!.value as Vector4;
      const high = sun.w < 0.5 ? sun.y : 0;
      roof.uSun.value.set(sun.x, Math.max(sun.y, 0.2), sun.z, now.sunny * smooth(0.42, 0.72, high) * (1 - now.rain));
      roof.uStars.value = now.dark * (1 - now.rain);
      beams.visible = roof.uSun.value.w > 0.01 || roof.uStars.value > 0.01 || now.sunny > 0.05;

      bright.value = now.bulb;
      night = h > 18.8 || h < 5.6;
      const lure = now.bulb > 0.5 ? BULB : now.lampAt;
      const strong = Math.max(now.lamp, now.bulb);
      gecko.uGlowing.value.set(1.0, 0.56, 0.25).multiplyScalar(strong * 0.52);
      // Moths, round whatever is burning.
      for (const moth of moths) {
        moth.on += ((night && strong > 0.4 && moth.gone <= 0 ? 1 : 0) - moth.on) * (1 - Math.exp(-dt * 0.8));
        moth.gone -= dt;
        moth.mesh.visible = moth.on > 0.03;
        if (!moth.mesh.visible) continue;
        const t = time * 1.7 + moth.seed;
        a.set(lure.x + (2.2 + 1.2 * Math.sin(t * 0.37)) * Math.sin(t * 1.9 + Math.sin(t * 0.9)), lure.y + 0.6 + 2.0 * Math.sin(t * 1.3 + moth.seed), lure.z + 2.4 * Math.cos(t * 1.6) + 0.6);
        a.lerp(b.set(lure.x * 0.4, 28, -4), 1 - moth.on);
        moth.landed -= dt;
        if (moth.landed < -14 - moth.seed * 2) moth.landed = 7;
        // Now and then one settles on the glass.
        if (moth.landed > 0) a.set(lizardAt.x + 3.6 * (moth.seed > 1 ? 1 : -1) * (lizardAt.x > 0 ? -1 : 1), lizardAt.y + 1.4 * Math.sin(moth.seed), -0.3);
        moth.at.lerp(a, 1 - Math.exp(-dt * (moth.landed > 0 ? 2.6 : 7)));
        moth.mesh.position.copy(moth.at);
        const still_ = moth.landed > 0 && moth.at.distanceTo(a) < 0.3;
        (moth.mesh.material as ShaderMaterial).uniforms.uFlap!.value = still_ ? 0.95 : 0.2 + 0.8 * Math.abs(Math.sin(time * 31 + moth.seed));
        moth.mesh.rotation.z = still_ ? 0.4 : 0.9 * Math.sin(t * 2.3);
      }

      // It keeps still, then all at once it is somewhere else.
      lizardAt.fled -= dt;
      lizardAt.wait -= dt;
      const prey = moths.find((moth) => moth.landed > 0 && moth.landed < 5 && moth.mesh.visible && moth.at.z > -1);
      if (lizardAt.fled > 0) [lizardAt.tx, lizardAt.ty] = [lizardAt.x > 0 ? 42 : -42, 22];
      else if (prey) [lizardAt.tx, lizardAt.ty] = [prey.at.x, prey.at.y - 1.4];
      else if (lizardAt.wait < 0) {
        lizardAt.wait = 7 + 12 * Math.random();
        const wide = Math.max(Math.abs(mobile.position.x) * 1.15, 5);
        lizardAt.tx = (Math.random() < 0.72 ? 1 : -1) * wide * (0.6 + 0.4 * Math.random());
        lizardAt.ty = 11 + 9 * Math.random();
      }
      const [dx, dy] = [lizardAt.tx - lizardAt.x, lizardAt.ty - lizardAt.y];
      const far = Math.hypot(dx, dy);
      const pace = far > 0.15 ? Math.min(far * 3, lizardAt.fled > 0 ? 44 : 12) * (0.55 + 0.45 * Math.sign(Math.sin(time * 5.2) + 0.55)) : 0;
      if (far > 0.15) {
        lizardAt.x += (dx / far) * pace * dt;
        lizardAt.y += (dy / far) * pace * dt;
        const want = Math.atan2(-dx, dy);
        lizardAt.turn += Math.atan2(Math.sin(want - lizardAt.turn), Math.cos(want - lizardAt.turn)) * (1 - Math.exp(-dt * 9));
      }
      if (prey && far < 0.7) {
        prey.landed = 0;
        prey.gone = 25;
        prey.on = 0;
        say("tick", 0.8);
      }
      gecko.uStride.value += pace * dt * 2.6;
      gecko.uBend.value += ((pace > 0.4 ? 1 : 0) - gecko.uBend.value) * (1 - Math.exp(-dt * 9));
      gecko.uLeft.value += ((night ? 0 : 1) - gecko.uLeft.value) * (1 - Math.exp(-dt * 0.8));
      lizard.visible = gecko.uLeft.value < 0.98 && Math.abs(lizardAt.x) < 38;
      if (!night && gecko.uLeft.value > 0.9) lizardAt.fled = 0;
      lizard.position.set(lizardAt.x, lizardAt.y, -0.15);
      lizard.rotation.z = lizardAt.turn;
    },
    addTo(casts: Scene, others: Group): void {
      casts.add(solid);
      others.add(still);
    },
    dispose(): void {
      for (const one of new Set(trash)) one.dispose();
    },
  };
};
export type Bedding = Extras["bedding"];
export type Extras = Awaited<ReturnType<typeof createExtras>>;
