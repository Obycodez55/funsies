import { Group, Mesh, type ShaderMaterial, Vector3 } from "three";
import { clamp, lerp, smooth } from "../shared/math";
import type { Ade } from "./ade";
import type { Step } from "./ade-feet";
import { held } from "./room-prayer";
import { createStock, KIND, type Kind, plank, SHELF, spot } from "./room-set";
import { spots } from "./room-spots";

/** How far the stand's leaves lean apart, how far the book is open, and how it lies. */
interface Rig {
  leaf: number;
  open: number;
  tilt: number;
  high: number;
}
const CROSS = 1.15;
const SHELVED: Rig = { leaf: 0.62, open: 0.02, tilt: 0.60, high: CROSS + 0.22 };
const READ: Rig = { leaf: 0.80, open: 0.98, tilt: 0, high: CROSS + 0.30 };
const CARRIED: Rig = { leaf: 1.50, open: 0.02, tilt: 1.5708, high: 0.75 };
const REACH = [-12.0, -48.4] as const;

/** His Qur'an, green and gold, and the carved stand that keeps it off the ground. */
export const createQuran = (material: ShaderMaterial) => {
  const root = new Group();
  const shapes: Array<{ dispose(): void }> = [];
  const mesh = (build: (stock: ReturnType<typeof createStock>) => void, to: Group): Mesh => {
    const stock = createStock();
    build(stock);
    const made = new Mesh(stock.finish(), material);
    made.frustumCulled = false;
    made.renderOrder = 1;
    shapes.push(made.geometry);
    to.add(made);
    return made;
  };
  const leaves = [-1, 1].map((side) => mesh((stock) => {
    // Slotted through each other, with a rounded top and feet cut out below.
    const tone = side < 0 ? 0x7a4a28 : 0x6e4122;
    plank(stock, 0.2, 2.5, 2.9, spot(0, 0.35, 0), tone);
    for (const z of [-1, 1]) plank(stock, 0.2, 0.7, 0.75, spot(0, -1.1, z * 1.05), tone);
    for (const z of [-0.75, 0, 0.75]) plank(stock, 0.06, 0.5, 0.5, spot(0.1, 0.95, z, Math.PI / 4), 0x4b2a14);
  }, root));
  const book = new Group();
  root.add(book);
  // Each half is a cover and its pages, hinged at the spine.
  const halves = [-1, 1].map((side) => mesh((stock) => {
    const slab = (w: number, h: number, d: number, x: number, y: number, tone: number, of: Kind, z = 0): void => plank(stock, w, h, d, spot(side * x, y, z), tone, of);
    slab(0.08, 2.2, 3.0, 0.32, 1.1, 0x14503a, KIND.paper);
    slab(0.27, 2.05, 2.84, 0.145, 1.06, 0xe2d6b4, KIND.paper);
    for (const z of [-1.3, 1.3]) slab(0.03, 1.95, 0.06, 0.37, 1.1, 0xc9983f, KIND.brass, z);
    for (const y of [0.16, 2.04]) slab(0.03, 0.06, 2.6, 0.37, y, 0xc9983f, KIND.brass);
    for (const turn of [0, Math.PI / 4]) plank(stock, 0.035, 0.72, 0.72, spot(side * 0.37, 1.1, 0, turn), 0xc9983f, KIND.brass);
  }, book));
  const spine = mesh((stock) => plank(stock, 0.72, 0.1, 3.0, spot(0, -0.02, 0), 0x14503a, KIND.paper), book);

  const set = (a: Rig, b: Rig, k: number): void => {
    const at = (key: keyof Rig): number => lerp(a[key], b[key], k);
    leaves.forEach((leaf, i) => {
      leaf.position.y = lerp(CROSS, 0.35 + 0.22 * i, smooth(0.8, 1.45, at("leaf")));
      leaf.rotation.z = (i ? -1 : 1) * at("leaf");
    });
    book.position.set(1.1 * smooth(1, 1.5, at("tilt")), at("high"), 0);
    book.rotation.z = at("tilt");
    halves.forEach((half, i) => (half.rotation.z = (i ? -1 : 1) * at("open")));
    spine.scale.x = lerp(1, 0.6, at("open"));
  };
  const spare = new Vector3();
  const store = (): void => {
    root.position.copy(SHELF);
    root.rotation.y = -Math.PI / 2;
    set(SHELVED, SHELVED, 0);
  };
  store();
  /** From one place to his hands, or back. */
  const between = (child: Ade, at: Vector3, turn: number, how: Rig) => (k: number): void => {
    held(child, spare, child.base.arms === "up" ? 7.6 : 3.45, child.base.arms === "up" ? 4.6 : 4.1);
    const e = smooth(0, 1, k);
    root.position.lerpVectors(at, spare, e);
    const to = child.root.rotation.y;
    root.rotation.y = turn + Math.atan2(Math.sin(to - turn), Math.cos(to - turn)) * e;
    set(how, CARRIED, e);
  };
  const carry = (child: Ade) => (): void => {
    held(child, root.position);
    root.rotation.y = child.root.rotation.y;
    set(CARRIED, CARRIED, 0);
  };
  const facing = Math.atan2(SHELF.x - REACH[0], SHELF.z - REACH[1]);
  return {
    root, store,
    /** Open in front of him. */
    ready(): void {
      root.position.copy(spots.book);
      root.rotation.y = 0;
      set(READ, READ, 0);
    },
    /** From standing, to kneeling at it. */
    fetch(child: Ade): Step[] {
      const shelf = between(child, SHELF, -Math.PI / 2, SHELVED);
      const floor = between(child, spots.book, 0, READ);
      return [
        { go: REACH }, { face: facing }, { wait: 0.9, arms: "up", during: (k) => shelf(clamp(k * 1.6 - 0.6, 0, 1)) },
        { wait: 0.35, arms: "hold", during: carry(child) },
        { go: [spots.read[0], spots.read[1]], during: carry(child), pace: 12 }, { face: 0, during: carry(child) }, { as: "kneel", during: carry(child) },
        { wait: 1.1, during: (k) => floor(1 - k) },
      ];
    },
    /** Closes it, takes it back to its shelf, and is left standing there. */
    away(child: Ade): Step[] {
      const shelf = between(child, SHELF, -Math.PI / 2, SHELVED);
      const floor = between(child, spots.book, 0, READ);
      return [
        { wait: 1.0, arms: "hold", during: floor }, { as: "stand", during: carry(child) },
        { go: REACH, during: carry(child), pace: 12 }, { face: facing, during: carry(child) },
        { wait: 0.9, arms: "up", during: (k) => (k < 1 ? shelf(1 - clamp(k * 1.5, 0, 1)) : store()) }, { wait: 0.15, arms: "swing" },
      ];
    },
    dispose(): void {
      for (const shape of shapes) shape.dispose();
    },
  };
};
export type Quran = ReturnType<typeof createQuran>;
