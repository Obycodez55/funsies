import type { Material, Object3D, PerspectiveCamera, Scene, ShaderMaterial, Vector4, WebGLRenderer, WebGLRenderTarget } from "three";
import type { Audio } from "../core/audio";
import type { Where } from "./places";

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

/** What the keyboard can touch, on the island and in the room. */
export type Touchable = "head" | "tummy" | "nose" | "hand" | "foot" | "ball" | "orange" | "drum" | "book" | "shadow" | "ear" | "cap" | "door" | "water" | "canoe" | "window" | "birds" | "palm" | "crab" | "fire" | "lantern" | "dolphin" | "star" | "falls" | "basket" | "board" | "goat" | "washing" | "shutters" | "danfo" | "telescope";

/** One-off requests from the mouse, fingers or keyboard. Positions run from -1 to 1. */
export type Command =
  | { type: "visit"; x: number; y: number }
  /** `again` while the key is held down. */
  | { type: "hop"; x: number; y: number; again?: boolean }
  /** `at` is where the mouse is, if that is what zoomed. */
  | { type: "zoom"; by: number; at?: { x: number; y: number } }
  /** Swiping sideways: round whatever you are looking at. */
  | { type: "around"; x: number }
  /** Move the time by some hours, or on to another of the day's best moments. */
  | { type: "time"; hours?: number; moment?: number }
  | { type: "home" }
  /** Go into whatever is in the middle, or back out. */
  | { type: "enter" }
  /** Touch something without pointing at it. */
  | { type: "touch"; thing: Touchable }
  | { type: "back" };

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

export type Skill = "look" | "travel" | "visit" | "spin" | "zoom" | "hop" | "feed" | "leave" | "day" | "touch" | "around" | "dive" | "meet" | "still" | "inside" | "sky";

/** A place's own tips and list of controls. */
export interface Guide {
  /** Goes before each tip it remembers you have learned, so places don't share them. */
  name: string;
  /** In the order you'd want them. "look" waits for the camera, "feed" for the black hole. */
  hints: Array<{ skill: Skill; text: string }>;
  keys: Array<[string, string]>;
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
  /** No graphics card to draw with, so keep big one-off jobs small. */
  software: boolean;
  setBloom(profile: BloomProfile | null): void;
  /** null restores the default (space) grade. */
  setGrade(profile: GradeProfile | null): void;
  /**
   * Lays something over the finished scene, before the glow: it gets the picture as `tScene`.
   * If it only shows some of the scene, `part` says which, from 0 to 1 (left, bottom, width, height), and the rest is never drawn.
   */
  setLens(material: ShaderMaterial, part?: Vector4): void;
  /** Takes it off again, unless something else has been laid over the scene since. */
  clearLens(material: ShaderMaterial): void;
  /**
   * Get something ready to draw ahead of time, so it doesn't hold up the frame it first
   * shows in. A graphics card gets ready afresh for each kind of target, so if it will be
   * drawn anywhere but in the scene, call again with something small of the same kind.
   */
  warm(object: Object3D, ...into: WebGLRenderTarget[]): Promise<void>;
  /** Only builds the materials, for what is drawn in some way of its own. */
  build(...things: Array<Material | Object3D>): Promise<void>;
  audio: Audio;
}

export interface SceneModule {
  /** May return a promise for anything that has to be ready before the first picture. */
  init(ctx: AppContext): Promise<void> | void;
  /** Returns what the player just managed to do, so hints can stop explaining it. */
  update(dt: number, frameState: FrameState): Skill[] | void;
  resize(size: ViewportSize): void;
  /** Something you can do right here that is worth a tip now. */
  readonly offers?: Skill | null;
  /** Draw nothing and keep quiet, but stay ready to come back. */
  sleep?(asleep: boolean): void;
  /** Something is moving by itself, so draw every frame. */
  readonly moving?: boolean;
  /** Not the moment for a tip about getting around. */
  readonly quiet?: boolean;
  readonly guide?: Guide;
  /** Where you are, or are on your way to. */
  readonly place?: Where;
  /** Set off for another place, the same way you would go yourself. */
  go?(to: Where): void;
  /** Come in from the first page. `answered` says whether the camera question has been dealt with. */
  enter?(answered: () => boolean, arrived: () => void): void;
  dispose(): void;
}
