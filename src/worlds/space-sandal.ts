import { BufferGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { clamp } from "../shared/math";
import { createStock, oddSandal } from "./room-set";

/** What the black hole can't keep down: one sandal, the left. */

/** Mouthfuls until it has had enough, how long it sits there afterwards, and how long one takes to go down. */
const ENOUGH = 4;
const SITS_FOR = 2.4;
const DIGESTS = 25;
/** Where it comes to a stop, from the hole, and how long you have it for. */
const REST = new Vector3(6.4, -4.6, 21);
const STAYS = 30;
const SIZE = 1.1;

/** `reach` is half of what can be seen across, about where it stops. */
export const createSpaceSandal = (reach: number) => {
  const root = new Group();
  const sandal = new Group();
  root.add(sandal);
  root.visible = false;
  const stock = createStock();
  oddSandal(stock, null);
  const made: BufferGeometry = stock.finish();
  made.setAttribute("color", made.getAttribute("tint"));
  const rubber = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const mesh = new Mesh(made, rubber);
  mesh.castShadow = true;
  sandal.add(mesh);
  const side = Math.min(REST.x, reach * 0.4);
  const tumble = new Vector3(0.7, 0.35, 0.6).normalize();
  const turn = new Quaternion();
  let eaten = 0;
  let since = 0;
  let age = Infinity;

  return {
    root,
    object: sandal,
    away: (): boolean => !root.visible,
    /** Something else has gone in. */
    fill(by: number): void {
      eaten += by;
      if (by >= 0.5 || eaten < ENOUGH) since = 0;
    },
    /** Follows the hole. True at the moment it comes back up. */
    update(dt: number, hole: Vector3, near: number): boolean {
      since += dt;
      eaten = near > 0.6 ? Math.max(eaten - dt / DIGESTS, 0) : 0;
      let burped = false;
      if (eaten >= ENOUGH - 0.4 && since > SITS_FOR) {
        burped = true;
        eaten = 0;
        age = 0;
        sandal.position.set(0, 0, 0);
        root.visible = true;
      }
      if (!root.visible) return burped;
      age += dt;
      root.visible = age < STAYS;
      // Out fast, then hardly moving, then off about its business.
      const out = 1 - Math.exp(-age / 0.7);
      const off = Math.max(age - 9, 0);
      root.position.set(hole.x + side * out + 0.05 * off * off, hole.y + REST.y * out + 0.12 * age, hole.z + REST.z * out);
      root.scale.setScalar(SIZE * clamp(age / 0.5, 0.02, 1));
      sandal.quaternion.premultiply(turn.setFromAxisAngle(tumble, (0.45 + 7 * Math.exp(-age / 0.9)) * dt));
      return burped;
    },
    dispose(): void {
      made.dispose();
      rubber.dispose();
    },
  };
};
