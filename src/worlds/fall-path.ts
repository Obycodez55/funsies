import { Group, Matrix4, Vector3, type PerspectiveCamera } from "three";
import { DEFAULT_HEAD_Z_CM } from "../shared/constants";
import { track } from "../shared/math";

/**
 * The way down from Earth to the island, shared by everything seen on it. The
 * clouds, the sea and the island are one place, in centimetres, with your eyes
 * at the origin's height when you arrive. `way` runs from 0, in space, to 1.
 */

/** Cloud fills the view here, so space can be swapped for the sea unseen. */
export const COVERED_AT = 0.47;

export const SEA_Y = -7.5;
/** The lit window. */
export const LIGHT_AT = new Vector3(3.6, -4.1, -67);
/** Where the sun went down: ahead and a little to the left. */
export const DUSK_TURN = 0.2;

/** How far above and behind your resting place you are, and how far down you look (radians). */
const height = track([[0.12, 1500], [0.3, 980], [0.46, 540], [0.6, 262], [0.74, 112], [0.88, 9], [0.94, 0.5], [1, 0]]);
const back = track([[0.12, 1900], [0.3, 1230], [0.46, 740], [0.6, 392], [0.74, 200], [0.88, 58], [0.95, 13], [1, 0]]);
const pitch = track([[0.12, 0.72], [0.3, 0.74], [0.46, 0.72], [0.6, 0.53], [0.74, 0.35], [0.88, 0.075], [1, 0]]);

/** The light's slow blink, 0 to 1. The same from space as from the sea. */
export const blink = (time: number): number => Math.pow(0.5 + 0.5 * Math.cos((time * Math.PI * 2) / 2.8), 3);

/** Never let a lowered head dip under the water. */
const CLEARANCE = 2.2;

/** Holds things on the way down, and moves them as you fly. */
export const createRig = () => {
  const root = new Group();
  const tilt = new Group();
  const world = new Group();
  root.add(tilt);
  tilt.add(world);
  /** From where the camera is to that place. */
  const inverse = new Matrix4();
  const eye = new Vector3();
  let fit = 1;

  return {
    root,
    world,
    inverse,
    eye,
    fit(scale: number): void {
      fit = scale;
      root.scale.setScalar(scale);
    },
    place(way: number, camera: PerspectiveCamera, shake: { x: number; y: number }): void {
      const rest = DEFAULT_HEAD_Z_CM / fit;
      tilt.position.set(0, 0, rest);
      tilt.rotation.set(pitch(way) + shake.y, 0, shake.x);
      const y = height(way);
      const z = rest + back(way);
      world.position.set(0, -y, -z);
      root.updateMatrixWorld(true);
      eye.copy(camera.position).applyMatrix4(inverse.copy(world.matrixWorld).invert());
      const low = SEA_Y + CLEARANCE - eye.y;
      const lift = low > 3 ? low : low < -3 ? 0 : ((low + 3) * (low + 3)) / 12;
      if (lift > 0) {
        world.position.y -= lift;
        root.updateMatrixWorld(true);
        eye.copy(camera.position).applyMatrix4(inverse.copy(world.matrixWorld).invert());
      }
    },
  };
};
export type Rig = ReturnType<typeof createRig>;

/** Draws over the whole screen, giving each pixel its line of sight in the rig's own space. */
export const SCREEN_VERTEX = /* glsl */ `
  uniform mat4 uFromScreen;
  uniform mat4 uFromCamera;
  varying vec3 vRay;
  void main() {
    vec4 far = uFromScreen * vec4(position.xy, 1.0, 1.0);
    vRay = mat3(uFromCamera) * (far.xyz / far.w);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

export const screenUniforms = (rig: Rig, camera: PerspectiveCamera) => ({
  uFromScreen: { value: camera.projectionMatrixInverse },
  uFromCamera: { value: rig.inverse },
  uEye: { value: rig.eye },
});
