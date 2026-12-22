import type { PerspectiveCamera } from "three";
import { CSS_PX_PER_CM, DEFAULT_HEAD_Z_CM } from "../shared/constants";
import type { HeadPose, ScreenDimensionsCm, ViewportSize, WindowFeel } from "../shared/types";

/**
 * Feel test (F key, or ?feel=depth): how the window should respond to your
 * head, judged on its own before any new visuals.
 *
 * "depth" looks into a shallow box behind the screen. Things at the glass hold
 * still, things in front swing against your movement and things behind follow it.
 * Strength multiplies head movement: 1 is physically exact.
 */
export const WINDOW_FEELS: Record<WindowFeel, string> = {
  current: "Old motion",
  depth: "Look around",
};

const ORDER: WindowFeel[] = ["current", "depth"];
export const nextFeel = (feel: WindowFeel): WindowFeel =>
  ORDER[(ORDER.indexOf(feel) + 1) % ORDER.length]!;
export const parseFeel = (value: string | null): WindowFeel =>
  ORDER.find((f) => f === value) ?? "current";

/** Built-in MacBook Pro panels: 254 pixels per inch at 2x, so 50 CSS px per cm. */
const MACBOOK_PRO_WIDTHS = [1512, 1728];

/**
 * True size of the viewport. Browsers claim 96 px per inch whatever the screen,
 * which is 32% too big on a MacBook Pro and would break one-to-one motion.
 * Override with ?screencm=<width of the whole screen in cm>.
 */
export const physicalScreenCm = (size: ViewportSize): ScreenDimensionsCm => {
  const given = Number(new URLSearchParams(window.location.search).get("screencm"));
  let pxPerCm = CSS_PX_PER_CM;
  if (given > 0) pxPerCm = window.screen.width / given;
  else if (MACBOOK_PRO_WIDTHS.includes(window.screen.width)) pxPerCm = 50;
  return { width: size.width / pxPerCm, height: size.height / pxPerCm };
};

/**
 * How much the picture grows as you lean in. 0 is a pure window, where things
 * behind the glass shrink on screen as you approach; 1 is a plain zoom.
 */
const LEAN_GROWTH = 0.4;

/** Stay clear of the things floating in front of the screen. */
const MIN_EYE_Z = 30;

// Tuned on a recorded webcam session: cuts tracker-to-camera lag from 90ms to
// about 30ms. More lead than this overshoots when you change direction.
const LEAD_SECONDS = 0.04;
const MAX_HOLD_SECONDS = 0.05;
const VELOCITY_TAU = 0.08;
const FOLLOW_TAU = 0.04;
const RETURN_TAU = 0.45;

/** Follows one head axis, looking slightly ahead to hide the tracking delay. */
const createAxis = (neutral: number) => {
  let value = neutral;
  let last: number | null = null;
  let velocity = 0;
  let sinceSample = 0;
  return (sample: number | null, isNew: boolean, dt: number): number => {
    sinceSample += dt;
    if (sample === null) {
      last = null;
      velocity = 0;
      value += (neutral - value) * (1 - Math.exp(-dt / RETURN_TAU));
      return value;
    }
    if (isNew) {
      if (last !== null && sinceSample > 0 && sinceSample < 0.25) {
        const k = 1 - Math.exp(-sinceSample / VELOCITY_TAU);
        velocity += ((sample - last) / sinceSample - velocity) * k;
      } else {
        velocity = 0;
      }
      last = sample;
      sinceSample = 0;
    }
    const target = sample + velocity * (LEAD_SECONDS + Math.min(sinceSample, MAX_HOLD_SECONDS));
    value += (target - value) * (1 - Math.exp(-dt / FOLLOW_TAU));
    return value;
  };
};

export const createRealWindowCamera = () => {
  const axisX = createAxis(0);
  const axisY = createAxis(0);
  const axisZ = createAxis(DEFAULT_HEAD_Z_CM);
  let lastPose: HeadPose | null = null;

  return (
    camera: PerspectiveCamera,
    pose: HeadPose | null,
    size: ViewportSize,
    strength: number,
    near: number,
    far: number,
    dt: number,
  ): void => {
    const isNew = pose !== lastPose;
    lastPose = pose;
    const x = axisX(pose?.x ?? null, isNew, dt) * strength;
    const y = axisY(pose?.y ?? null, isNew, dt) * strength;
    const z = Math.max(axisZ(pose?.z ?? null, isNew, dt), MIN_EYE_Z);

    const screen = physicalScreenCm(size);
    const lean = Math.pow(z / DEFAULT_HEAD_Z_CM, LEAN_GROWTH);
    const halfW = (screen.width / 2) * lean;
    const halfH = (screen.height / 2) * lean;
    const k = near / z;
    camera.position.set(x, y, z);
    camera.rotation.set(0, 0, 0);
    camera.projectionMatrix.makePerspective(
      (-halfW - x) * k, (halfW - x) * k, (halfH - y) * k, (-halfH - y) * k, near, far,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  };
};
