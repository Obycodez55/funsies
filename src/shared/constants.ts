import type { ScreenDimensionsCm } from "./types";

export const APP_MODE = {
  TEST_WORLD: "test-world",
  SPACE: "space",
} as const;

export type AppMode = (typeof APP_MODE)[keyof typeof APP_MODE];

export const DEFAULT_MODE: AppMode = APP_MODE.SPACE;

// ─── Tracker ──────────────────────────────────────────────────────────────────

export const TRACKER_TARGET_FPS = 45;

/** Frames of stable tracking used to capture the neutral pose + baseline eye distance. */
export const TRACKER_CALIBRATION_FRAMES = 30;

/** Assumed horizontal field of view of the webcam. Typical laptop cams are 55–65°. */
export const WEBCAM_HFOV_DEG = 60;

// 1-euro filter tuning. minCutoff = smoothing floor while still (lower = smoother,
// more lag); beta = how quickly the filter opens up with speed (higher = snappier).
export const ONE_EURO_MIN_CUTOFF = 1.1;
export const ONE_EURO_BETA = 0.04;
export const ONE_EURO_D_CUTOFF = 1.0;

// ─── Head space (physical cm, screen plane at z=0) ───────────────────────────

export const MIN_HEAD_Z_CM = 25;
export const MAX_HEAD_Z_CM = 140;
export const DEFAULT_HEAD_Z_CM = 60;
export const HEAD_X_MAX_CM = 45;
export const HEAD_Y_MAX_CM = 30;

// ─── Screen mapping ───────────────────────────────────────────────────────────

/** CSS reference pixel density: 96 CSS px per inch. */
export const CSS_PX_PER_CM = 96 / 2.54;

/**
 * Fallback physical screen size. The live value is derived from the viewport
 * (see viewportToScreenCm) so the window illusion tracks the browser window;
 * this constant remains for world-building margins.
 */
export const SCREEN_DIMENSIONS_CM: ScreenDimensionsCm = {
  width: 53.0,
  height: 29.8,
};

/**
 * The virtual window (the physical frame/aperture geometry) is larger than the
 * physical screen. A screen-sized window is a peephole — head movement swings
 * the whole vista away. Scaling it up gives an observation-deck feel: a wide
 * view with parallax INSIDE it.
 */
export const WINDOW_SCALE = 2.3;

/** Slight exaggeration of lateral head movement. 1.0 = physically exact. */
export const PARALLAX_GAIN = 1.15;

/**
 * Zoom mapping: the frustum's mapped rectangle scales with head distance.
 * Lean IN → the mapped rect shrinks below the aperture → the vista fills the
 * screen and magnifies (zoom in). Lean BACK → the rect grows beyond the
 * aperture → the window recedes into the wall around it (zoom out).
 * Strict window physics does the opposite (telephoto on lean-back), which
 * feels inverted — so Z is eye-locked while X/Y stay pane-locked off-axis.
 * Knots: view scale at MIN_HEAD_Z_CM, DEFAULT_HEAD_Z_CM, MAX_HEAD_Z_CM.
 */
export const VIEW_SCALE_NEAR = 0.95;
export const VIEW_SCALE_NEUTRAL = 2.3;
export const VIEW_SCALE_FAR = 4.0;

/** Reference virtual-window size for world composition margins. */
export const WINDOW_REFERENCE_CM: ScreenDimensionsCm = {
  width: SCREEN_DIMENSIONS_CM.width * WINDOW_SCALE,
  height: SCREEN_DIMENSIONS_CM.height * WINDOW_SCALE,
};

/** Lean back to (or beyond) this distance and the window closes. */
export const WINDOW_CLOSE_LEAN_CM = 128;

export const CAMERA_NEAR = 0.1;
export const CAMERA_FAR = 1500;

export const MEDIAPIPE_WASM_BASE_URI =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.34/wasm";

// ─── Space world ──────────────────────────────────────────────────────────────

export const SPACE_WORLD_CONFIG = {
  deepStarCount: 9000,
  shallowStarCount: 1800,
  warmStarCount: 700,
  deepStarZMin: -450,
  deepStarZMax: -90,
  shallowStarZMin: -50,
  shallowStarZMax: -20,
} as const;

export const BLOOM_RESOLUTION_SCALE = 0.5;

export const MOON_ORBIT_RADIUS = 16;
export const MOON_ORBIT_PERIOD = 90;

export const COMET_INTERVAL_MIN = 60;
export const COMET_INTERVAL_MAX = 90;

export const SUPERNOVA_INTERVAL_MIN = 120;
export const SUPERNOVA_INTERVAL_MAX = 180;

export const HEAD_STILL_DURATION = 8;

export const WARP_INTERVAL_MIN = 4;
export const WARP_INTERVAL_MAX = 7;
