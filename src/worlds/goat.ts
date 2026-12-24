import { BufferAttribute, BufferGeometry, Color, Group, Matrix4, Mesh, Quaternion, SphereGeometry, Vector3, type Material } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clamp, smooth } from "../shared/math";
import { egg, join, limb, sculpt, type Point3, type Shape } from "./sculpt";

/** The goat. Always somewhere a goat can't be, always chewing, always looking at you. */

/** Its back is 1 above its feet. It stands at the origin, facing +z. */
const NECK = new Vector3(0, 1.26, 0.56);
/** Where the jaw hangs from, in the head's own space. */
const JAW = new Vector3(0, -0.04, 0.10);

const torso: Shape = (x, y, z) => {
  const s = Math.abs(x);
  let d = egg(x, y, z, [0, 0.74, -0.06], [0.235, 0.25, 0.47]);
  d = join(d, egg(x, y, z, [0, 0.66, -0.12], [0.26, 0.21, 0.32]), 0.10);
  d = join(d, limb(x, y, z, [0, 0.82, 0.26], [0, 1.25, 0.55], 0.155, 0.092), 0.16);
  for (const [top, foot] of [[0.25, 0.27], [-0.36, -0.40]] as const) {
    d = join(d, limb(s, y, z, [0.13, 0.62, top], [0.135, 0.30, foot + (top < 0 ? -0.05 : 0.02)], 0.105, 0.052), 0.07);
    d = join(d, limb(s, y, z, [0.135, 0.30, foot + (top < 0 ? -0.05 : 0.02)], [0.14, 0.05, foot], 0.050, 0.044), 0.03);
  }
  return join(d, limb(x, y, z, [0, 0.90, -0.46], [0, 1.10, -0.58], 0.055, 0.022), 0.05);
};
const skull: Shape = (x, y, z) => {
  const s = Math.abs(x);
  let d = egg(x, y, z, [0, 0.03, 0.05], [0.105, 0.12, 0.17]);
  d = join(d, egg(x, y, z, [0, -0.015, 0.24], [0.066, 0.062, 0.13]), 0.09);
  // Ears straight out to the sides, a little low.
  d = join(d, egg(s, y, z, [0.20, 0.035, -0.02], [0.13, 0.030, 0.050]), 0.04);
  d = Math.min(d, limb(s, y, z, [0.045, 0.12, 0.02], [0.075, 0.27, -0.05], 0.036, 0.027));
  return join(d, limb(s, y, z, [0.075, 0.27, -0.05], [0.105, 0.31, -0.19], 0.027, 0.009), 0.03);
};
/** In the jaw's own space. */
const chin: Shape = (x, y, z) => join(
  egg(x, y, z, [0, -0.045, 0.12], [0.050, 0.030, 0.115]),
  limb(x, y, z, [0, -0.06, 0.12], [0, -0.23, 0.08], 0.032, 0.006), 0.04,
);

const [WHITE, BROWN, DARK, HORN, HOOF, YELLOW, BLACK, PINK] = [0xd8cdb8, 0x7a4526, 0x3a2216, 0x6d6250, 0x1c1714, 0xe0a72c, 0x080706, 0x9c6a5c].map((hex) => new Color(hex));
const patchy = (x: number, y: number, z: number): number => Math.sin(x * 7 + 1.2) * 0.4 + Math.sin(y * 6 + z * 3) * 0.35 + Math.sin(z * 8.5 - x * 3 + 0.6) * 0.5;

const skin = (shape: Shape, low: Point3, high: Point3, cell: number, paint: (x: number, y: number, z: number) => Color): BufferGeometry => {
  const { position, normal, index } = sculpt(shape, low, high, cell);
  const color = new Float32Array(position.length);
  for (let i = 0; i < position.length; i += 3) paint(position[i]!, position[i + 1]!, position[i + 2]!).toArray(color, i);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setAttribute("color", new BufferAttribute(color, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
};
const bead = (radius: number, shape: Point3, at: Point3, colour: Color, turn = 0): BufferGeometry => {
  const geometry = new SphereGeometry(radius, 14, 10);
  geometry.deleteAttribute("uv");
  geometry.applyMatrix4(new Matrix4().makeRotationY(turn).multiply(new Matrix4().makeScale(...shape)).setPosition(...at));
  const { count } = geometry.attributes.position!;
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(Array.from({ length: count }, () => colour.toArray()).flat()), 3));
  return geometry;
};

let shaped: { body: BufferGeometry; head: BufferGeometry; jaw: BufferGeometry } | null = null;
/** Made once, however many places it turns up in. */
const shapes = () => shaped ??= {
  body: skin(torso, [-0.36, -0.02, -0.74], [0.36, 1.42, 0.76], 0.027, (x, y, z) => (y < 0.055 ? HOOF : y < 0.32 ? (z > 0 ? WHITE : DARK) : patchy(x, y, z) + (z - 0.1) * 0.9 > 0.12 ? BROWN : WHITE)),
  head: mergeGeometries([
    skin(skull, [-0.38, -0.12, -0.26], [0.38, 0.38, 0.42], 0.016, (x, y, z) => (y > 0.135 && Math.abs(x) < 0.16 ? HORN : z > 0.335 ? PINK : Math.abs(x) < 0.030 + 0.05 * smooth(0.15, 0.3, z) && z > 0 ? WHITE : z < 0.0 && Math.abs(x) > 0.12 ? DARK : BROWN)),
    ...[-1, 1].flatMap((s) => [
      bead(0.034, [1, 1, 1], [s * 0.088, 0.062, 0.125], YELLOW),
      // Pupils that lie on their sides, as a goat's do.
      bead(0.019, [1.05, 0.40, 0.5], [s * 0.103, 0.064, 0.152], BLACK, s * 0.5),
      bead(0.010, [1, 1, 1], [s * 0.026, 0.005, 0.362], BLACK),
    ]),
  ])!,
  jaw: skin(chin, [-0.08, -0.26, -0.03], [0.08, 0.02, 0.26], 0.014, (_x, y) => (y < -0.085 ? WHITE : BROWN)),
};

/** Its shape as the standard materials want it. */
export const plainly = (shape: BufferGeometry): BufferGeometry => shape.clone();
/** As the island's surfaces want it. */
export const forIsland = (shape: BufferGeometry): BufferGeometry => {
  const geometry = shape.clone();
  geometry.setAttribute("aColor", geometry.getAttribute("color"));
  geometry.deleteAttribute("color");
  geometry.setAttribute("aKind", new BufferAttribute(new Float32Array(geometry.getAttribute("position").count * 2), 2));
  return geometry;
};
/** As the room's things want it, made of `kind`. */
export const forRoom = (kind: number) => (shape: BufferGeometry): BufferGeometry => {
  const geometry = shape.clone();
  const color = geometry.getAttribute("color");
  const { count } = color;
  const tint = new Float32Array(count * 4).fill(1);
  for (let i = 0; i < count; i++) tint.set([color.getX(i), color.getY(i), color.getZ(i)], i * 4);
  geometry.deleteAttribute("color");
  geometry.setAttribute("tint", new BufferAttribute(tint, 4));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setAttribute("kind", new BufferAttribute(new Float32Array(count).fill(kind), 1));
  return geometry;
};

/** `material` is given where the part is, for surfaces that have to be told; it is kept up to date from `within`. */
export const createGoat = (dress: (shape: BufferGeometry) => BufferGeometry, material: (place: Matrix4) => Material, within: Group | null = null) => {
  const root = new Group();
  const [neck, chew] = [new Group(), new Group()];
  neck.position.copy(NECK);
  chew.position.copy(JAW);
  const { body, head, jaw } = shapes();
  const parts = [[body, root], [head, neck], [jaw, chew]].map(([shape, to]) => {
    const place = new Matrix4();
    const mesh = new Mesh(dress(shape as BufferGeometry), material(place));
    (to as Group).add(mesh);
    return { mesh, place };
  });
  root.add(neck);
  neck.add(chew);
  const [eye, inverse] = [new Vector3(), new Matrix4()];
  const [wanted, turn] = [new Quaternion(), new Quaternion()];
  let time = Math.random() * 9;
  /** Seconds since it last said anything. */
  let said = 9;
  /** It stops chewing now and then, to think. */
  let pause = 0;
  let rate = 1;

  return {
    root,
    meshes: parts.map(({ mesh }) => mesh),
    neck,
    jaw: chew,
    /** It says what goats say. */
    bleat(): void {
      said = 0;
    },
    /** `from` is where you are, in the world. */
    update(dt: number, from: Vector3): void {
      time += dt;
      said += dt;
      if (said < 1.1 || (pause -= dt) < -11) pause = Math.max(pause, said < 1.1 ? 0.9 : 1.6);
      rate += ((pause > 0 ? 0 : 1) - rate) * (1 - Math.exp(-dt / 0.08));
      root.updateWorldMatrix(true, true);
      eye.copy(from).applyMatrix4(inverse.copy(root.matrixWorld).invert()).sub(NECK);
      const side = clamp(Math.atan2(eye.x, eye.z), -2.2, 2.2);
      const up = clamp(Math.atan2(eye.y, Math.hypot(eye.x, eye.z)), -0.7, 0.9);
      wanted.setFromAxisAngle(eye.set(0, 1, 0), side).multiply(turn.setFromAxisAngle(eye.set(1, 0, 0), -up)).multiply(turn.setFromAxisAngle(eye.set(0, 0, 1), 0.10 * Math.sin(time * 0.31)));
      neck.quaternion.slerp(wanted, 1 - Math.exp(-dt / 0.35));
      // Round and round, as they do: down, across, and up on the other side.
      const round = time * 8.2;
      const call = said < 0.95 ? smooth(0, 0.08, said) * (1 - smooth(0.7, 0.95, said)) : 0;
      chew.rotation.set(rate * (0.12 + 0.12 * Math.sin(round)) + call * (0.42 + 0.06 * Math.sin(said * 60)), 0, 0);
      chew.position.x = rate * 0.016 * Math.cos(round);
      neck.position.y = NECK.y + 0.05 * call;
      root.updateWorldMatrix(false, true);
      if (within) for (const { mesh, place } of parts) place.copy(within.matrixWorld).invert().multiply(mesh.matrixWorld);
    },
    dispose(): void {
      for (const { mesh } of parts) {
        mesh.geometry.dispose();
        (mesh.material as Material).dispose();
      }
    },
  };
};
export type Goat = ReturnType<typeof createGoat>;
