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

export interface FrameState {
  rawHeadPose: HeadPose | null;
  headPose: HeadPose | null;
  trackerStatus: TrackerStatus;
}

export type WindowFeel = "current" | "depth";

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
  /** Override the physical-size mapping, e.g. to keep a composed scene framed. */
  screenCm?(size: ViewportSize): ScreenDimensionsCm;
  update(dt: number, frameState: FrameState): void;
  resize(size: ViewportSize): void;
  /** Switch how the window responds to your head (feel test). */
  setFeel?(feel: WindowFeel, size: ViewportSize): void;
  dispose(): void;
}
