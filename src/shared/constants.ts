export const APP_MODE = {
  TEST_WORLD: "test-world",
  SPACE: "space",
  ROOM: "room",
} as const;

export type AppMode = (typeof APP_MODE)[keyof typeof APP_MODE];

export const DEFAULT_MODE: AppMode = APP_MODE.SPACE;

// ─── Tracker ──────────────────────────────────────────────────────────────────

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

export const CAMERA_NEAR = 1;
export const CAMERA_FAR = 600;

export const MEDIAPIPE_WASM_BASE_URI =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.34/wasm";

export const BLOOM_RESOLUTION_SCALE = 0.5;
