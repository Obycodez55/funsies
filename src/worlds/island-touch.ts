import { Box3, Matrix4, Ray as Line, Vector3, type Object3D, type PerspectiveCamera } from "three";
import { IS_TOUCH } from "../shared/device";
import { clamp } from "../shared/math";
import type { Touchable } from "../shared/types";
import { SEA_Y, type Rig } from "./fall-path";
import { HALF_LONG } from "./island-canoe";
import { HOUSE_PLACE, HOUSE_SIZE, land, WINDOW_SIZE } from "./island-land";

/**
 * What lies under your hand. The window and the water are also the next two
 * ways in: whatever opens them later can ask here what you are pointing at.
 */
export type Thing = Touchable;
export interface Hit {
  thing: Thing;
  /** Where, in the island's own space. */
  at: Vector3;
  /** Which one, where there are several. */
  which: number;
}
/** What is there besides things: only the sky turns the day. */
export type Place = "sky" | "land" | "sea";

/** A line of sight. */
export interface Ray {
  from: Vector3;
  toward: Vector3;
}
/** Fingers are wider than a mouse, and a hand in the air wobbles. As a share of the distance. */
export const SLACK = IS_TOUCH ? 0.0095 : 0.0058;
/** How far along the ray it passes a ball, or Infinity for a miss. */
export const passes = ({ from, toward }: Ray, x: number, y: number, z: number, radius: number, slack = SLACK): number => {
  const [dx, dy, dz] = [x - from.x, y - from.y, z - from.z];
  const along = dx * toward.x + dy * toward.y + dz * toward.z;
  if (along < 1) return Infinity;
  const reach = radius + along * slack;
  return dx * dx + dy * dy + dz * dz - along * along < reach * reach ? along : Infinity;
};
/** Something that can say whether a line of sight meets it. */
export interface Pickable {
  thing: Thing;
  /** The nearest one, and how far off it is. */
  hit(ray: Ray): { far: number; which: number } | null;
}

const CANOE_BOX = { wide: 0.95, low: -0.3, high: 1.0 };
/** Water further off than this is touched here instead: beyond, a splash is too small to see. */
const FURTHEST = 230;
/** The land all lies within this far of here. */
const MIDDLE = { x: -4, z: -31, reach: 48 };
const HIGHEST = SEA_Y + 20;
/** The wood on the hill stands this high above the ground. */
const WOOD = 3;

export const createPicker = (rig: Rig, pane: () => Object3D | null, canoe: Object3D, others: Pickable[]) => {
  const ray: Ray = { from: rig.eye, toward: new Vector3() };
  const { toward } = ray;
  const inverse = new Matrix4();
  const from = new Vector3();
  const along = new Vector3();

  const aim = (x: number, y: number, camera: PerspectiveCamera): void => {
    camera.updateMatrixWorld();
    toward.set(x, y, 0.5).unproject(camera).applyMatrix4(rig.inverse).sub(rig.eye).normalize();
  };
  /** Where the line of sight meets level water, or anything as high as `lift` above it. */
  const level = (lift: number): Vector3 | null => {
    if (toward.y > -0.0004) return null;
    return toward.clone().multiplyScalar((SEA_Y + lift - rig.eye.y) / toward.y).add(rig.eye);
  };
  /** Into something's own space. */
  const enter = (object: Object3D): void => {
    inverse.copy(object.matrix).invert();
    from.copy(rig.eye).applyMatrix4(inverse);
    along.copy(toward).transformDirection(inverse);
  };
  /** How far off the ground is that way, or Infinity over open water. */
  const ground = (): number => {
    // Only the stretch that passes over the island.
    const [dx, dz] = [rig.eye.x - MIDDLE.x, rig.eye.z - MIDDLE.z];
    const flat = Math.max(toward.x ** 2 + toward.z ** 2, 1e-6);
    const half = (dx * toward.x + dz * toward.z) / flat;
    const root = half * half - (dx * dx + dz * dz - MIDDLE.reach ** 2) / flat;
    if (root <= 0) return Infinity;
    let end = -half + Math.sqrt(root);
    if (toward.y < 0) end = Math.min(end, (SEA_Y - rig.eye.y) / toward.y);
    let t = Math.max(-half - Math.sqrt(root), 1);
    if (toward.y > 0) end = Math.min(end, (HIGHEST - rig.eye.y) / toward.y);
    while (t < end) {
      const here = land(rig.eye.x + toward.x * t, rig.eye.z + toward.z * t);
      const over = rig.eye.y + toward.y * t - SEA_Y - here - (here > 2.4 ? WOOD : 0);
      if (here > -0.04 && over < 0.04) return t;
      t += clamp(over * 0.6, 0.25, 2.5);
    }
    return Infinity;
  };

  const look = (x: number, y: number, camera: PerspectiveCamera): { hit: Hit | null; place: Place; at: Vector3 | null } => {
    aim(x, y, camera);
    const solid = ground();
    const sea = level(0);
    const flat = sea ? sea.distanceTo(rig.eye) : Infinity;
    let best = Math.min(solid + 1.2, flat + 0.6);
    let hit: Hit | null = null;
    const take = (thing: Thing, far: number, which = 0): void => {
      if (far >= best) return;
      best = far;
      hit = { thing, at: toward.clone().multiplyScalar(far).add(rig.eye), which };
    };

    const glass = pane();
    if (glass) {
      enter(glass);
      const t = -from.z / along.z;
      const slack = t * SLACK;
      // Not from behind the house.
      if (t > 0 && from.z > 0 && Math.abs(from.x + along.x * t) < WINDOW_SIZE.width / 2 + slack && Math.abs(from.y + along.y * t) < WINDOW_SIZE.height / 2 + slack) take("window", t);
    }
    enter(canoe);
    const slack = from.length() * SLACK * 0.5;
    const low = [-CANOE_BOX.wide - slack, CANOE_BOX.low, -HALF_LONG];
    const high = [CANOE_BOX.wide + slack, CANOE_BOX.high + slack, HALF_LONG];
    let [near, far] = [0, Infinity];
    for (let i = 0; i < 3; i++) {
      const [a, b] = [(low[i]! - from.getComponent(i)) / along.getComponent(i), (high[i]! - from.getComponent(i)) / along.getComponent(i)];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    if (near < far) take("canoe", near);
    for (const other of others) {
      const found = other.hit(ray);
      if (found) take(other.thing, found.far, found.which);
    }
    if (solid < Infinity) return { hit, place: "land", at: toward.clone().multiplyScalar(solid).add(rig.eye) };
    if (!sea) return { hit, place: "sky", at: null };
    if (flat > FURTHEST) sea.sub(rig.eye).multiplyScalar(FURTHEST / flat).add(rig.eye).setY(SEA_Y);
    return { hit: hit ?? { thing: "water", at: sea, which: 0 }, place: "sea", at: sea };
  };

  /** Its walls and roof, near enough. */
  const house = new Box3(new Vector3(-HOUSE_SIZE.width / 2, -0.3, -HOUSE_SIZE.depth / 2), new Vector3(HOUSE_SIZE.width / 2, HOUSE_SIZE.height + 0.7, HOUSE_SIZE.depth / 2));
  const line = new Line();
  const unplace = HOUSE_PLACE.clone().invert();

  return {
    look,
    /** What you would come closer to: whatever is really there, the house and its window included. */
    towards(x: number, y: number, camera: PerspectiveCamera): Vector3 | null {
      const { hit, at } = look(x, y, camera);
      const found = hit as Hit | null;
      if (found && (found.thing === "window" || found.thing === "goat" || found.thing === "crab" || found.thing === "canoe" || found.thing === "washing" || found.thing === "shutters")) return found.at;
      line.origin.copy(rig.eye);
      line.direction.copy(toward);
      const met = line.applyMatrix4(unplace).intersectBox(house, new Vector3())?.applyMatrix4(HOUSE_PLACE) ?? null;
      return met && (!at || met.distanceTo(rig.eye) < at.distanceTo(rig.eye)) ? met : at;
    },
    /** Which way a point on the screen lies, from where you are. */
    way(x: number, y: number, camera: PerspectiveCamera): Vector3 {
      aim(x, y, camera);
      return toward.clone();
    },
    /** Where a hand already holding something is, at that height above the water. It can't run off to the horizon. */
    follow(x: number, y: number, camera: PerspectiveCamera, lift: number): Vector3 | null {
      aim(x, y, camera);
      const at = level(lift);
      if (!at) return null;
      const far = at.distanceTo(rig.eye);
      if (far > FURTHEST) at.sub(rig.eye).multiplyScalar(FURTHEST / far).add(rig.eye).setY(SEA_Y + lift);
      return at;
    },
  };
};
