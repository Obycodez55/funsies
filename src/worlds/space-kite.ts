import { DoubleSide, Group, Matrix4, Mesh, MeshStandardMaterial, type PerspectiveCamera, Vector3 } from "three";
import { jupiter } from "../shared/jupiter";
import { smooth } from "../shared/math";
import { addKite, createStock } from "./room-set";

/** The wind was right, in the end: Ade's kite, out past Saturn. It is held by Saturn, so it goes wherever that does. */

/** Seconds to go once round, and to loop the loop. */
const ROUND = 46;
const LOOP = 1.5;
const SIZE = 0.2;

export const createSpaceKite = () => {
  const root = new Group();
  const stock = createStock();
  addKite(stock, new Matrix4());
  const shape = stock.finish();
  shape.setAttribute("color", shape.getAttribute("tint"));
  const cloth = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: DoubleSide });
  const mesh = new Mesh(shape, cloth);
  mesh.castShadow = true;
  mesh.scale.setScalar(SIZE);
  root.add(mesh);
  root.visible = false;
  let time = 0;
  let looping = LOOP;
  const [spot, seen] = [new Vector3(), new Vector3()];

  return {
    root,
    /** Whether this point on the screen is on it. */
    at(x: number, y: number, camera: PerspectiveCamera): boolean {
      if (!root.visible) return false;
      mesh.getWorldPosition(spot);
      seen.copy(spot).project(camera);
      const reach = (1.5 * camera.projectionMatrix.elements[5]!) / Math.max(camera.position.z - spot.z, 1);
      return Math.hypot((seen.x - x) * camera.projectionMatrix.elements[5]! / camera.projectionMatrix.elements[0]!, seen.y - y) < reach && spot.z > -60;
    },
    /** Round to one side of Saturn, to come across the front of it in a few seconds, and `late` more. */
    cue(late: number): void {
      time = ((0.9 - 1.3) / (Math.PI * 2)) * ROUND + ROUND - late;
    },
    loop(): void {
      if (looping >= LOOP) looping = 0;
    },
    update(dt: number): void {
      root.visible = jupiter() === "hung";
      if (!root.visible) return;
      time += dt;
      looping = Math.min(looping + dt, LOOP);
      // Low across the front, and high round the back.
      const a = (time / ROUND) * Math.PI * 2 - 0.9;
      const over = smooth(0, 1, looping / LOOP) * Math.PI * 2;
      mesh.position.set(9.4 * Math.sin(a) + 1.5 * Math.sin(over), 3.1 - 1.3 * Math.cos(a) + 0.4 * Math.sin(time * 0.9) + 1.5 * (1 - Math.cos(over)), 7.6 * Math.cos(a));
      // It leans the way it is going, and never quite holds still.
      const way = Math.cos(a);
      mesh.rotation.set(-0.35 + 0.12 * Math.sin(time * 1.3), 0.45 * way + 0.15 * Math.sin(time * 0.8), -0.75 * way + 0.12 * Math.sin(time * 2.1) - over);
    },
    dispose(): void {
      shape.dispose();
      cloth.dispose();
    },
  };
};
