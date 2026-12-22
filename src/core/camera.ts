import type { PerspectiveCamera } from "three";
import {
  CSS_PX_PER_CM,
  DEFAULT_HEAD_Z_CM,
  MAX_HEAD_Z_CM,
  MIN_HEAD_Z_CM,
  PARALLAX_GAIN,
  VIEW_SCALE_FAR,
  VIEW_SCALE_NEAR,
  VIEW_SCALE_NEUTRAL,
} from "../shared/constants";
import { clamp } from "../shared/math";
import type { HeadPose, ScreenDimensionsCm, ViewportSize } from "../shared/types";

/**
 * The window illusion: the browser viewport shows a virtual window into the
 * scene. World convention — 1 unit = 1 cm, the window sits in the z=0 plane
 * centred on the origin, and the scene lives behind it (z < 0).
 *
 * The virtual window is WINDOW_SCALE× the physical screen (an observation-deck
 * pane, not a peephole), and lateral head movement is exaggerated slightly by
 * PARALLAX_GAIN. Every frame the camera is placed at the (scaled) head
 * position and the frustum is skewed so the near plane maps exactly onto the
 * window rectangle (generalized/off-axis perspective, Kooima). Position and
 * frustum together produce true motion parallax; either alone breaks it.
 */

/** Physical size of the current viewport, assuming CSS reference density. */
export const viewportToScreenCm = (size: ViewportSize): ScreenDimensionsCm => ({
  width: size.width / CSS_PX_PER_CM,
  height: size.height / CSS_PX_PER_CM,
});

export interface CameraRig {
  /** Call once per rendered frame, before the world update. */
  update(
    camera: PerspectiveCamera,
    headPose: HeadPose | null,
    screen: ScreenDimensionsCm,
    nearPlane: number,
    farPlane: number,
    dt: number,
  ): void;
}

// Easing time constants (seconds). Tracking is already 1-euro filtered — the
// short tau only bridges the tracker's ~45Hz updates to the render rate.
// The long tau gives a gentle glide back to neutral when tracking drops,
// instead of a snap (always animate from the current value).
const TAU_TRACKING = 0.06;
const TAU_RETURN = 0.45;

// Piecewise-linear view-scale curve through the three constant knots.
const viewScaleFor = (z: number): number => {
  if (z <= DEFAULT_HEAD_Z_CM) {
    const t = clamp((z - MIN_HEAD_Z_CM) / (DEFAULT_HEAD_Z_CM - MIN_HEAD_Z_CM), 0, 1);
    return VIEW_SCALE_NEAR + (VIEW_SCALE_NEUTRAL - VIEW_SCALE_NEAR) * t;
  }
  const t = clamp((z - DEFAULT_HEAD_Z_CM) / (MAX_HEAD_Z_CM - DEFAULT_HEAD_Z_CM), 0, 1);
  return VIEW_SCALE_NEUTRAL + (VIEW_SCALE_FAR - VIEW_SCALE_NEUTRAL) * t;
};

export const createCameraRig = (): CameraRig => {
  let cx = 0;
  let cy = 0;
  let cz = DEFAULT_HEAD_Z_CM;

  return {
    update(camera, headPose, screen, nearPlane, farPlane, dt) {
      const tx = headPose?.x ?? 0;
      const ty = headPose?.y ?? 0;
      const tz = headPose?.z ?? DEFAULT_HEAD_Z_CM;

      const tau = headPose ? TAU_TRACKING : TAU_RETURN;
      const k = dt > 0 ? 1 - Math.exp(-dt / tau) : 1;
      cx += (tx - cx) * k;
      cy += (ty - cy) * k;
      cz += (tz - cz) * k;

      // Mapped view rectangle in the window plane: sized by the zoom curve,
      // in the aspect of the physical screen.
      const viewScale = viewScaleFor(cz);
      const halfW = (screen.width * viewScale) / 2;
      const halfH = (screen.height * viewScale) / 2;

      // Lateral offsets, gained and clamped so the frustum never degenerates
      // into a grazing angle at extreme zoom-in.
      const px = clamp(cx * PARALLAX_GAIN, -halfW * 0.75, halfW * 0.75);
      const py = clamp(cy * PARALLAX_GAIN, -halfH * 0.75, halfH * 0.75);

      // Eye position in world space. View axis stays perpendicular to the
      // window plane — the off-axis frustum does the "looking", not rotation.
      camera.position.set(px, py, cz);
      camera.rotation.set(0, 0, 0);

      const left = ((-halfW - px) * nearPlane) / cz;
      const right = ((halfW - px) * nearPlane) / cz;
      const top = ((halfH - py) * nearPlane) / cz;
      const bottom = ((-halfH - py) * nearPlane) / cz;

      camera.projectionMatrix.makePerspective(left, right, top, bottom, nearPlane, farPlane);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    },
  };
};
