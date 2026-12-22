import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";

export type TrackerStatus =
  | "idle"
  | "initializing"
  | "tracking"
  | "no-face"
  | "multi-face"
  | "permission-denied"
  | "error";

export interface HeadPose {
  x: number;
  y: number;
  z: number;
  confidence: number;
  faceCount: number;
}

export interface HandPose {
  /** Position on the screen: -1 to 1, left to right and bottom to top. */
  x: number;
  y: number;
  pinching: boolean;
  /** False for the moment after the camera loses sight of it. */
  seen: boolean;
}

export interface FrameState {
  rawHeadPose: HeadPose | null;
  headPose: HeadPose | null;
  trackerStatus: TrackerStatus;
  /** Up to two hands; each keeps its place while it stays in view. */
  hands?: Array<HandPose | null>;
}

export interface ViewportSize {
  width: number;
  height: number;
  dpr: number;
}

export interface ScreenDimensionsCm {
  width: number;
  height: number;
}

export interface BloomProfile {
  strength: number;
  radius: number;
  threshold: number;
}

export interface GradeProfile {
  grain: number;
  vignette: number;
  /** 0 = neutral, 1 = shadows pulled hard toward blue. */
  cold: number;
  exposure: number;
}

export interface AppContext {
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  setBloom(profile: BloomProfile | null): void;
  /** null restores the default (space) grade. */
  setGrade(profile: GradeProfile | null): void;
}

export interface SceneModule {
  init(ctx: AppContext): void;
  update(dt: number, frameState: FrameState): void;
  resize(size: ViewportSize): void;
  dispose(): void;
}
