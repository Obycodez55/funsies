import "./styles/base.css";
import {
  APP_MODE,
  type AppMode,
  CAMERA_FAR,
  CAMERA_NEAR,
  DEFAULT_HEAD_Z_CM,
  DEFAULT_MODE,
  MAX_HEAD_Z_CM,
  MIN_HEAD_Z_CM,
} from "./shared/constants";
import { clamp } from "./shared/math";
import { createRendererRuntime } from "./core/renderer";
import { HeadTracker } from "./core/tracker";
import { createCameraRig, viewportToScreenCm } from "./core/camera";
import { createRealWindowCamera, nextFeel, parseFeel, WINDOW_FEELS } from "./core/window-feel";
import { createTestWorld } from "./worlds/test-world";
import { createSpaceWorld } from "./worlds/space";
import { createOverlay } from "./ui/overlay";
import type { FrameState, SceneModule } from "./shared/types";

const appRoot = document.querySelector<HTMLDivElement>("#app");
if (!appRoot) {
  throw new Error("App root #app not found.");
}

const runtime = createRendererRuntime(appRoot);
const tracker = new HeadTracker();
const cameraRig = createCameraRig();
const realWindowCamera = createRealWindowCamera();

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__funsies = { runtime };
}

// ─── Mouse simulation (?sim=mouse) ───────────────────────────────────────────
// Dev aid: drives the head pose from the pointer (wheel = lean in/out) so the
// off-axis projection can be tested without a webcam.

const createMouseSim = (): { getFrameState(): FrameState } => {
  const pose = { x: 0, y: 0, z: DEFAULT_HEAD_Z_CM, confidence: 1, faceCount: 1 };
  let present = true;
  window.addEventListener("pointermove", (e) => {
    pose.x = (e.clientX / window.innerWidth - 0.5) * 60;
    pose.y = -(e.clientY / window.innerHeight - 0.5) * 40;
  });
  window.addEventListener(
    "wheel",
    (e) => {
      pose.z = clamp(pose.z + e.deltaY * 0.05, MIN_HEAD_Z_CM, MAX_HEAD_Z_CM);
    },
    { passive: true },
  );
  // Pointer leaving the page simulates leaving the window's view.
  document.documentElement.addEventListener("mouseleave", () => {
    present = false;
  });
  document.documentElement.addEventListener("mouseenter", () => {
    present = true;
  });
  return {
    getFrameState: () =>
      present
        ? {
            rawHeadPose: { ...pose },
            headPose: { ...pose },
            trackerStatus: "tracking",
          }
        : { rawHeadPose: null, headPose: null, trackerStatus: "no-face" },
  };
};

const urlParams = new URLSearchParams(window.location.search);
const mouseSim = urlParams.get("sim") === "mouse" ? createMouseSim() : null;

// ─── World factory ────────────────────────────────────────────────────────────

const worldFactory: Record<AppMode, () => SceneModule> = {
  [APP_MODE.TEST_WORLD]: createTestWorld,
  [APP_MODE.SPACE]: createSpaceWorld,
};

const parseModeFromUrl = (): AppMode => {
  const world = urlParams.get("world");
  if (world === APP_MODE.SPACE) return APP_MODE.SPACE;
  if (world === APP_MODE.TEST_WORLD) return APP_MODE.TEST_WORLD;
  return DEFAULT_MODE;
};

let activeMode: AppMode = parseModeFromUrl();
let world = worldFactory[activeMode]();
world.init(runtime.ctx);
world.resize(runtime.size);

// ─── Feel test (F key, up/down arrows for strength) ──────────────────────────

const REAL_WINDOW_NEAR = 1;
const REAL_WINDOW_FAR = 6000;
let feel = parseFeel(urlParams.get("feel"));
let strength = clamp(Number(urlParams.get("strength")) || 1.4, 0.4, 3);
const feelLabel = document.createElement("div");
feelLabel.className = "feel-label";
appRoot.appendChild(feelLabel);

const applyFeel = (): void => {
  world.setFeel?.(feel, runtime.size);
  feelLabel.textContent =
    feel === "depth"
      ? `${WINDOW_FEELS[feel]} · strength ${strength.toFixed(1)} (↑ more, ↓ less) · F to switch`
      : `${WINDOW_FEELS[feel]} · F to switch`;
};
applyFeel();

const overlay = createOverlay(appRoot, urlParams.get("debug") === "1");

let measurement: { update(dt: number, state: FrameState): void } | null = null;
if (import.meta.env.DEV && urlParams.get("measure") === "1") {
  void import("./dev/measure").then((m) => {
    measurement = m.createMeasurement(runtime, tracker);
  });
}

let fps = 0;
runtime.setFrameHandler((dt) => {
  const frameState = mouseSim ? mouseSim.getFrameState() : tracker.getFrameState();

  if (feel === "current") {
    cameraRig.update(
      runtime.ctx.camera,
      frameState.headPose,
      viewportToScreenCm(runtime.size),
      CAMERA_NEAR,
      CAMERA_FAR,
      dt,
    );
  } else {
    realWindowCamera(
      runtime.ctx.camera,
      frameState.headPose,
      runtime.size,
      strength,
      REAL_WINDOW_NEAR,
      REAL_WINDOW_FAR,
      dt,
    );
  }

  world.update(dt, frameState);
  fps = dt > 0 ? 1 / dt : fps;
  overlay.update(frameState, fps);
  measurement?.update(dt, frameState);
});

const switchWorld = (nextMode: AppMode): void => {
  if (nextMode === activeMode) return;
  world.dispose();
  activeMode = nextMode;
  world = worldFactory[activeMode]();
  world.init(runtime.ctx);
  world.resize(runtime.size);
  applyFeel();
};

const handleKeySwitch = (event: KeyboardEvent): void => {
  const key = event.key.toLowerCase();
  if (key === "s") switchWorld(APP_MODE.SPACE);
  else if (key === "t") switchWorld(APP_MODE.TEST_WORLD);
  else if (key === "d") overlay.toggleDebug();
  else if (key === "f") {
    feel = nextFeel(feel);
    applyFeel();
  } else if (feel === "depth" && (key === "arrowup" || key === "arrowdown")) {
    event.preventDefault();
    strength = clamp(Math.round((strength + (key === "arrowup" ? 0.2 : -0.2)) * 10) / 10, 0.4, 3);
    applyFeel();
  }
};

const handleResize = (): void => {
  world.resize(runtime.size);
};

window.addEventListener("keydown", handleKeySwitch);
window.addEventListener("resize", handleResize);

const boot = async (): Promise<void> => {
  // Draw first: the scene shouldn't wait for the camera prompt or the face model.
  runtime.start();
  if (!mouseSim) {
    try {
      await tracker.start();
    } catch (error) {
      console.error(error);
      console.info("Tip: append ?sim=mouse to drive the head pose with the pointer.");
    }
  }
};

void boot();

window.addEventListener("beforeunload", () => {
  runtime.stop();
  world.dispose();
  overlay.destroy();
  tracker.dispose();
  window.removeEventListener("keydown", handleKeySwitch);
  window.removeEventListener("resize", handleResize);
  runtime.dispose();
});
