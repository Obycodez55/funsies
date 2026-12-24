import { BoxGeometry, CircleGeometry, Color, CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry, type BufferGeometry, type ShaderMaterial } from "three";
import { hasFound } from "../shared/finds";
import { CLOTHS, washingNow } from "../shared/washing";
import { hung, PLAIN, SHIRT, washingLine } from "./room-extras";
import { carved, createStock, FLOOR, KIND, spot } from "./room-set";
import { smooth } from "../shared/math";

/** What you saved from the rain outside is folded in the basin. What you didn't hangs dripping all over the room. */

const LINE = { y: 19.5, z: -37 };
/** Where each one hangs, and what it turns out to be. */
const HANGS = [
  { x: -25, shape: PLAIN, wide: 6.6, tall: 8.4 },
  { x: -17, shape: SHIRT, wide: 5.6, tall: 6.2 },
  { x: -8.6, shape: PLAIN, wide: 6.2, tall: 7.6 },
  { x: 0.4, shape: SHIRT, wide: 5.2, tall: 5.2 },
  { x: 16, shape: SHIRT, wide: 6.4, tall: 6.4 },
] as const;
/** Against the back wall, out from under everyone's feet. */
const BASIN = { x: -6.5, z: -48.5 };
const FALLS = 0.75;

export const createRoomWashing = async (things: ShaderMaterial, solid: Group, drip: () => void, breathe: () => Promise<void>) => {
  const shapes: BufferGeometry[] = [];
  const add = (shape: BufferGeometry, to: Group): Mesh => {
    shapes.push(shape);
    const mesh = new Mesh(shape, things);
    to.add(mesh);
    return mesh;
  };
  const [wet, dry, floor] = [new Group(), new Group(), new Group()];
  solid.add(wet, dry, floor);
  wet.position.set(0, LINE.y, LINE.z);
  let stock = createStock();
  const drop = washingLine(stock);
  add(stock.finish(), wet);

  const soaked: Array<{ cloth: Mesh; puddle: Mesh; bead: Mesh; x: number; hem: number; next: number; fell: number }> = [];
  for (const [i, [, , , colour]] of CLOTHS.entries()) {
    await breathe();
    const { x, shape, wide, tall } = HANGS[i]!;
    const own = createStock();
    hung(own, shape, wide, tall, x, drop(x), 0.05, new Color(colour).multiplyScalar(0.55).getHex(), KIND.cloth, i + 5);
    for (const side of [-0.32, 0.32]) own.add(new BoxGeometry(0.16, 0.6, 0.22), spot(x + side * wide * (shape === SHIRT ? 0.5 : 1), drop(x), 0.05), 0xa87b4a, KIND.wood);
    const cloth = add(own.finish(), wet);
    const under = createStock();
    under.add(new CircleGeometry(1.9, 24), spot(x, FLOOR + 0.05, LINE.z, -Math.PI / 2, 0, i, 1), 0x3c3a3c, KIND.clay);
    const puddle = add(under.finish(), floor);
    const bead = createStock();
    bead.add(new SphereGeometry(0.17, 8, 6).scale(1, 1.5, 1), null, 0x9fb4bd, KIND.clay);
    const drop_ = add(bead.finish(), floor);
    soaked.push({ cloth, puddle, bead: drop_, x, hem: LINE.y + drop(x) - tall, next: 1 + i * 0.7, fell: Infinity });
  }

  stock = createStock();
  stock.add(new CylinderGeometry(4.0, 3.0, 1.9, 36, 1, true), spot(BASIN.x, FLOOR + 1.0, BASIN.z), 0xe6e2d6, KIND.paint);
  stock.add(new TorusGeometry(4.0, 0.16, 8, 40), spot(BASIN.x, FLOOR + 1.95, BASIN.z, Math.PI / 2), 0x2a4f9a, KIND.paint);
  add(stock.finish(), dry);
  const folded: Mesh[] = [];
  for (const [i, [, , , colour]] of CLOTHS.entries()) {
    await breathe();
    const own = createStock();
    const [w, d] = [2.35 - 0.1 * (i % 2), 1.75 - 0.08 * (i % 3)];
    // Thicker at the fold, along the front.
    own.add(carved((x, y, z) => {
      const [dx, dy, dz] = [Math.abs(x) - w, Math.abs(y) - 0.2, Math.abs(z) - d];
      return Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dy, dz), 0) - 0.18 + 0.04 * Math.sin(x * 2 + i) * Math.sin(z * 1.7);
    }, [-2.8, -0.6, -2.3], [2.8, 0.6, 2.3], 0.2), null, colour, KIND.cloth);
    const one = add(own.finish(), dry);
    one.rotation.y = 0.12 * Math.sin(i * 2.3 + 1);
    folded.push(one);
  }

  let time = 0;
  let drips = false;
  return {
    /** Looks at how it went out there. True if any of it hangs in here. */
    refresh(): boolean {
      const fates = washingNow();
      drips = fates.includes("wet");
      wet.visible = floor.visible = drips;
      dry.visible = hasFound("washing") && fates.includes("dry");
      soaked.forEach(({ cloth, puddle, bead }, i) => {
        cloth.visible = puddle.visible = fates[i] === "wet";
        bead.visible = false;
      });
      let high = FLOOR + 2.0;
      folded.forEach((one, i) => {
        one.visible = fates[i] === "dry";
        if (!one.visible) return;
        one.position.set(BASIN.x, high, BASIN.z);
        high += 0.72;
      });
      return drips;
    },
    /** `hushed`, it drips without a sound. */
    update(dt: number, hushed: boolean): void {
      if (!drips) return;
      time += dt;
      wet.rotation.x = 0.012 * Math.sin(time * 0.8);
      for (const one of soaked) {
        if (!one.cloth.visible) continue;
        if (time > one.next) {
          one.next = time + 1.6 + 2.6 * Math.random();
          one.fell = 0;
        }
        const before = one.fell;
        one.fell += dt;
        const k = one.fell / FALLS;
        one.bead.visible = k < 1;
        one.bead.position.set(one.x + 0.8 * Math.sin(one.next * 3), one.hem + (FLOOR - one.hem) * k * k, LINE.z + 0.2);
        one.bead.scale.setScalar(smooth(-0.1, 0.12, k));
        if (before < FALLS && one.fell >= FALLS && !hushed) drip();
      }
    },
    dispose(): void {
      for (const shape of shapes) shape.dispose();
    },
  };
};
