import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";

export type TrackerStatus =
  | "idle"
  | "initializing"
  | "tracking"
  | "no-face"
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

/** One-off requests from the mouse, fingers or keyboard. Positions run from -1 to 1. */
export type Command =
  | { type: "visit"; x: number; y: number }
  | { type: "hop"; x: number; y: number }
  | { type: "zoom"; by: number }
  | { type: "home" };

export interface FrameState {
  rawHeadPose: HeadPose | null;
  headPose: HeadPose | null;
  trackerStatus: TrackerStatus;
  /** Up to two hands; each keeps its place while it stays in view. */
  hands?: Array<HandPose | null>;
  /** The hands are really a mouse or fingers on the screen. */
  pointer?: boolean;
  /** Someone is using the mouse, screen or keyboard, even if the camera sees nobody. */
  active?: boolean;
  commands?: Command[];
}

export type Skill = "look" | "travel" | "visit" | "spin" | "zoom" | "hop" | "feed";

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
  /** No graphics card to draw with, so keep big one-off jobs small. */
  software: boolean;
  setBloom(profile: BloomProfile | null): void;
  /** null restores the default (space) grade. */
  setGrade(profile: GradeProfile | null): void;
}

export interface SceneModule {
  /** May return a promise for anything that has to be ready before the first picture. */
  init(ctx: AppContext): Promise<void> | void;
  /** Returns what the player just managed to do, so hints can stop explaining it. */
  update(dt: number, frameState: FrameState): Skill[] | void;
  resize(size: ViewportSize): void;
  /** Something you can do right here that is worth a tip now. */
  readonly offers?: Skill | null;
  dispose(): void;
}
