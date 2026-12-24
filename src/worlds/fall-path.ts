import { Euler, Group, Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import { DEFAULT_HEAD_Z_CM } from "../shared/constants";
import { smooth, track } from "../shared/math";

/**
 * The way down from Earth to the island, shared by everything seen on it. The
 * clouds, the sea and the island are one place, in centimetres, with your eyes
 * at the origin's height when you arrive. `way` runs from 0, in space, to 1.
 */

/** Cloud fills the view here, so space can be swapped for the sea unseen. */
export const COVERED_AT = 0.47;

export const SEA_Y = -7.5;
/** The lit window. */
export const LIGHT_AT = new Vector3(3.6, -4.05, -21.6);
/** Where the sun went down: ahead and a little to the left. */
export const DUSK_TURN = 0.2;

/** How far above and behind your resting place you are, and how far down you look (radians). */
const height = track([[0.12, 1500], [0.3, 980], [0.46, 540], [0.6, 262], [0.74, 112], [0.88, 9], [0.94, 0.5], [1, 0]]);
const back = track([[0.12, 1900], [0.3, 1230], [0.46, 740], [0.6, 392], [0.74, 200], [0.88, 58], [0.95, 13], [1, 0]]);
const pitch = track([[0.12, 0.72], [0.3, 0.74], [0.46, 0.72], [0.6, 0.53], [0.74, 0.40], [0.88, 0.11], [1, 0]]);

/** Ade's own rhythm, in seconds: he signals it with his lantern, and beats it on his drum. Something in the sea has picked it up. */
export const BEATS = [0, 0.7, 1.12, 1.82] as const;
export const ROUND = 4.6;
/** The light, 0 to 1. The same from space as from the sea. */
export const blink = (time: number): number => {
  const t = ((time % ROUND) + ROUND) % ROUND;
  let lit = 0;
  for (const beat of BEATS) {
    // The last glow of a round runs into the next, and each comes on just before its beat.
    const since = ((t - beat + 0.1 + ROUND) % ROUND) - 0.1;
    lit = Math.max(lit, since < 0 ? smooth(-0.1, 0, since) : Math.exp(-((since / 0.26) ** 2)));
  }
  return lit;
};
/** Which beat fell in the last `dt` seconds, or -1. */
export const beatIn = (time: number, dt: number): number => {
  const t = ((time % ROUND) + ROUND) % ROUND;
  return BEATS.findIndex((beat) => (t - beat + ROUND) % ROUND < dt);
};

/** Never let a lowered head dip under the water. */
const CLEARANCE = 2.2;

/** Where you are around the island: what you circle, how far round and how high, and how close. */
export interface Around {
  focus: Vector3;
  turn: number;
  lift: number;
  zoom: number;
}
/** What you circle to begin with: the beach in front of the house. */
export const HOME_FOCUS = new Vector3(-2, SEA_Y + 3, -27);

/**
 * Holds things on the way down, and moves them as you fly. `floor` is how low
 * your eyes may come at a place, besides the water.
 */
export const createRig = (floor: (x: number, z: number) => number = () => -Infinity) => {
  const root = new Group();
  const tilt = new Group();
  const world = new Group();
  root.add(tilt);
  tilt.add(world);
  /** From where the camera is to that place. */
  const inverse = new Matrix4();
  const eye = new Vector3();
  const glass = { value: DEFAULT_HEAD_Z_CM };
  const spin = new Quaternion();
  const angles = new Euler();
  const [away, focus, up] = [new Vector3(), new Vector3(), new Vector3()];
  let fit = 1;

  return {
    root,
    world,
    inverse,
    eye,
    /** How far in front of you the glass is, by the island's own measure. */
    glass,
    fit(scale: number): void {
      fit = scale;
      root.scale.setScalar(scale);
    },
    place(way: number, camera: PerspectiveCamera, shake: { x: number; y: number }, around?: Around): void {
      // Climbing away, it all swings back to where the way down ends.
      const share = around ? smooth(0.72, 0.99, way) : 0;
      const zoom = around ? around.zoom ** share : 1;
      const first = DEFAULT_HEAD_Z_CM / fit;
      // Coming closer makes the island bigger, so it keeps its place behind the glass.
      root.scale.setScalar(fit * zoom);
      const rest = first / zoom;
      glass.value = rest;
      tilt.position.set(0, 0, rest);
      tilt.rotation.set(pitch(way) + shake.y, 0, shake.x);
      const y = height(way);
      world.quaternion.identity();
      if (around && share > 0) {
        world.quaternion.setFromEuler(angles.set(around.lift * share, 0, 0)).multiply(spin.setFromEuler(angles.set(0, -around.turn * share, 0)));
        focus.copy(HOME_FOCUS).lerp(around.focus, share);
        away.set(0, 0, first).sub(HOME_FOCUS).divideScalar(zoom);
        world.position.copy(focus).applyQuaternion(world.quaternion).add(away).negate();
        world.position.y -= y;
        world.position.z -= back(way);
      } else world.position.set(0, -y, -rest - back(way));
      root.updateMatrixWorld(true);
      eye.copy(camera.position).applyMatrix4(inverse.copy(world.matrixWorld).invert());
      const low = Math.max(SEA_Y + CLEARANCE, share > 0 ? floor(eye.x, eye.z) : -Infinity) - eye.y;
      const lift = low > 3 ? low : low < -3 ? 0 : ((low + 3) * (low + 3)) / 12;
      if (lift > 0) {
        world.position.sub(up.set(0, lift, 0).applyQuaternion(world.quaternion));
        root.updateMatrixWorld(true);
        eye.copy(camera.position).applyMatrix4(inverse.copy(world.matrixWorld).invert());
      }
    },
  };
};
export type Rig = ReturnType<typeof createRig>;

/** Draws over the whole screen, giving each pixel its line of sight in the rig's own space. */
const screenVertex = (depth: string): string => /* glsl */ `
  uniform mat4 uFromScreen;
  uniform mat4 uFromCamera;
  varying vec3 vRay;
  void main() {
    vec4 far = uFromScreen * vec4(position.xy, 1.0, 1.0);
    vRay = mat3(uFromCamera) * (far.xyz / far.w);
    gl_Position = vec4(position.xy, ${depth}, 1.0);
  }`;
export const SCREEN_VERTEX = screenVertex("0.0");
/** The same, but behind everything. Drawn last, it is only worked out where it shows. */
export const BACKDROP_VERTEX = screenVertex("1.0");

export const screenUniforms = (rig: Rig, camera: PerspectiveCamera) => ({
  uFromScreen: { value: camera.projectionMatrixInverse },
  uFromCamera: { value: rig.inverse },
  uEye: { value: rig.eye },
});
