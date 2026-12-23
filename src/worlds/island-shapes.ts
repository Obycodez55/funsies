import { CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, Quaternion, SphereGeometry, Vector3, type BufferGeometry, type Material } from "three";
import { KIND, type Solid } from "./island-land";

/** Small pieces that animals are put together from. */

/** A ball drawn out along each axis. */
export const addBall = (solid: Solid, at: [number, number, number], size: [number, number, number], colour: number, detail = 10): void =>
  solid.add(new SphereGeometry(1, detail, Math.ceil(detail * 0.7)), new Matrix4().makeScale(...size).setPosition(...at), colour, KIND.plain);

const UP = new Vector3(0, 1, 0);
/** A rod from one place to another, thicker at one end if you like. */
export const addRod = (solid: Solid, a: [number, number, number], b: [number, number, number], wide: number, narrow: number, colour: number, sides = 6): void => {
  const [from, to] = [new Vector3(...a), new Vector3(...b)];
  const way = to.clone().sub(from);
  const turn = new Quaternion().setFromUnitVectors(UP, way.clone().normalize());
  solid.add(new CylinderGeometry(narrow, wide, way.length(), sides), new Matrix4().compose(from.lerp(to, 0.5), turn, new Vector3(1, 1, 1)), colour, KIND.plain);
};

/** Many of one thing, each moved on its own. */
export const createHerd = (geometry: BufferGeometry, material: Material, count: number): InstancedMesh => {
  const herd = new InstancedMesh(geometry, material, count);
  herd.frustumCulled = false;
  herd.instanceMatrix.setUsage(DynamicDrawUsage);
  for (let i = 0; i < count; i++) herd.setMatrixAt(i, NOWHERE);
  return herd;
};
/** Shrunk to nothing. */
export const NOWHERE = new Matrix4().makeScale(0, 0, 0);

const [right, over, ahead] = [new Vector3(), new Vector3(), new Vector3()];
const [lean, size] = [new Matrix4(), new Vector3()];
/** Stands something at a place, facing along `x, y, z`, leaning over by `roll`. Things are built facing +z. */
export const face = (to: Matrix4, at: Vector3, x: number, y: number, z: number, scale: number, roll = 0): Matrix4 => {
  ahead.set(x, y, z).normalize();
  right.crossVectors(UP, ahead).normalize();
  over.crossVectors(ahead, right);
  to.makeBasis(right, over, ahead);
  if (roll) to.multiply(lean.makeRotationZ(roll));
  return to.scale(size.setScalar(scale)).setPosition(at);
};

/** The same numbers every time. */
export const createRandom = (seed: number) => (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
  return (seed >>> 8) / 0xffffff;
};
