import "./styles/base.css";
import {
  APP_MODE,
  type AppMode,
  DEFAULT_HEAD_Z_CM,
  DEFAULT_MODE,
  MAX_HEAD_Z_CM,
  MIN_HEAD_Z_CM,
} from "./shared/constants";
import { clamp } from "./shared/math";
import { GETTING_READY, placeAt } from "./shared/places";
import { createAddress } from "./core/address";
import { createRendererRuntime } from "./core/renderer";
import { HandTracker } from "./core/hand-tracker";
import { HeadTracker } from "./core/tracker";
import { createAudio } from "./core/audio";
import { createWindowCamera } from "./core/camera";
import { createPointerControl } from "./core/pointer";
import { createJourney } from "./worlds/journey";
import { createLater } from "./worlds/later";
import { createControls } from "./ui/controls";
import { createHints } from "./ui/hints";
import { createEntrance } from "./ui/entrance";
import { createOverlay } from "./ui/overlay";
import { createTabTitle } from "./ui/tab-title";
import type { FrameState, HandPose, HeadPose, SceneModule, Skill } from "./shared/types";

const appRoot = document.querySelector<HTMLDivElement>("#app");
if (!appRoot) {
  throw new Error("App root #app not found.");
}

const startRenderer = (): ReturnType<typeof createRendererRuntime> => {
  try {
    return createRendererRuntime(appRoot);
  } catch (error) {
    const message = document.createElement("div");
    message.className = "hud-toast visible";
    message.textContent = "Funsies needs 3D graphics. Turn on graphics acceleration in your browser's settings, then reload.";
    appRoot.appendChild(message);
    throw error;
  }
};
const runtime = startRenderer();
const tracker = new HeadTracker();
const handTracker = new HandTracker();
const placeCamera = createWindowCamera();
const audio = createAudio();
const ctx = { ...runtime.ctx, audio };

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__funsies = { runtime, tracker, handTracker };
}

// ─── Mouse simulation (?sim=mouse) ───────────────────────────────────────────
// Dev aid: drives the head pose from the pointer (wheel = lean in/out) so the
// off-axis projection can be tested without a webcam. Holding the button pinches;
// with Shift, a second hand mirrors the first; with Alt, the hand stays in view
// when you let go of the button.

const createMouseSim = (): { getFrameState(): FrameState } => {
  const pose = { x: 0, y: 0, z: DEFAULT_HEAD_Z_CM, confidence: 1, faceCount: 1 };
  let hands: HandPose[] = [];
  let down = false;
  let present = true;
  const moveHands = (e: PointerEvent): void => {
    const x = (e.clientX / window.innerWidth) * 2 - 1;
    const y = 1 - (e.clientY / window.innerHeight) * 2;
    // Hands are seen open for a moment before they pinch.
    const at = (i: number, x: number, y: number): HandPose => ({
      x, y, pinching: hands[i]?.pinching ?? false, seen: true,
    });
    hands = e.shiftKey ? [at(0, x, y), at(1, -x, -y)] : [at(0, x, y)];
  };
  window.addEventListener("pointerdown", (e) => {
    down = true;
    moveHands(e);
  });
  window.addEventListener("pointerup", (e) => {
    down = false;
    if (!e.altKey) hands = [];
  });
  window.addEventListener("pointermove", (e) => {
    if (down || e.altKey) return moveHands(e);
    hands = [];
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
    getFrameState: () => {
      const now = hands;
      hands = hands.map((hand) => ({ ...hand, pinching: down }));
      return present
        ? {
            rawHeadPose: { ...pose },
            headPose: { ...pose },
            trackerStatus: "tracking",
            hands: now,
          }
        : { rawHeadPose: null, headPose: null, trackerStatus: "no-face" };
    },
  };
};

const urlParams = new URLSearchParams(window.location.search);
const mouseSim = urlParams.get("sim") === "mouse" ? createMouseSim() : null;

// ─── World factory ────────────────────────────────────────────────────────────

const worldFactory: Record<AppMode, () => SceneModule> = {
  [APP_MODE.TEST_WORLD]: () => createLater(async () => (await import("./worlds/test-world")).createTestWorld()),
  [APP_MODE.SPACE]: () => createJourney(false, placeAt(location.pathname)),
  [APP_MODE.ROOM]: () => createLater(async () => (await import("./worlds/room")).createRoom()),
};

const parseModeFromUrl = (): AppMode => {
  const world = urlParams.get("world");
  if (world === APP_MODE.SPACE) return APP_MODE.SPACE;
  if (world === APP_MODE.ROOM) return APP_MODE.ROOM;
  if (world === APP_MODE.TEST_WORLD) return APP_MODE.TEST_WORLD;
  return DEFAULT_MODE;
};

let activeMode: AppMode = parseModeFromUrl();
/** ?start=1 skips the first page. */
const withEntrance = activeMode === APP_MODE.SPACE && !mouseSim && urlParams.get("start") !== "1";
let world = withEntrance ? createJourney(true, placeAt(location.pathname)) : worldFactory[activeMode]();
const openWorld = (): Promise<void> => {
  const ready = world.init(ctx);
  world.resize(runtime.size);
  return runtime.prepare(ready);
};
const firstWorldReady = openWorld();

// ─── Strength ([ and ] keys, or ?strength=) ─────────────────────────────────

let strength = clamp(Number(urlParams.get("strength")) || 1.4, 0.4, 3);
const strengthLabel = document.createElement("div");
strengthLabel.className = "strength-label";
appRoot.appendChild(strengthLabel);
let hideLabelTimer = 0;

const changeStrength = (by: number): void => {
  strength = clamp(Math.round((strength + by) * 10) / 10, 0.4, 3);
  strengthLabel.textContent = `Strength ${strength.toFixed(1)}`;
  strengthLabel.classList.add("visible");
  window.clearTimeout(hideLabelTimer);
  hideLabelTimer = window.setTimeout(() => strengthLabel.classList.remove("visible"), 1500);
};

const overlay = createOverlay(appRoot, urlParams.get("debug") === "1");

const SOFTWARE_NOTICE_MS = 12_000;
const noticeSoftware = (): void => {
  overlay.setNotice(runtime.software
    ? "Your browser isn't using your graphics card, so this will be slow. Turn on graphics acceleration in its settings."
    : null);
  if (runtime.software) window.setTimeout(() => overlay.setNotice(null), SOFTWARE_NOTICE_MS);
};
if (!withEntrance) {
  const slowStart = window.setTimeout(() => overlay.setNotice(GETTING_READY[placeAt(location.pathname)]), 1000);
  void firstWorldReady.then(() => {
    window.clearTimeout(slowStart);
    noticeSoftware();
  });
}

let measurement: { update(dt: number, state: FrameState): void } | null = null;
if (import.meta.env.DEV && urlParams.get("measure") === "1") {
  void import("./dev/measure").then((m) => {
    measurement = m.createMeasurement(runtime, tracker);
  });
}

// ─── Mouse, fingers and keyboard ─────────────────────────────────────────────

const pointer = mouseSim ? null : createPointerControl(runtime.ctx.renderer.domElement);
const startHands = async (): Promise<void> => {
  try {
    if (tracker.video) await handTracker.start(tracker.video);
  } catch (error) {
    console.warn("Hands are unavailable; everything else still works.", error);
  }
};
const controls = mouseSim ? null : createControls(appRoot, (on) => {
  if (on) void startHands();
}, () => void startCamera());
const hints = mouseSim ? null : createHints(appRoot);

/** Your hands get the controls back this long after you last moved the mouse. */
const POINTER_SECONDS = 2.5;
/** With no face and no input for this long, nobody is there. */
const AWAY_SECONDS = 8;
let usingPointer = false;
let handsSeenAt = -Infinity;

const readInput = (): FrameState => {
  if (!pointer) return mouseSim!.getFrameState();
  const state = tracker.getFrameState();
  controls?.setCamera(overlay.cameraWanted && state.trackerStatus !== "permission-denied" && state.trackerStatus !== "error");
  const hands = handTracker.getHands();
  if (hands.some(Boolean)) handsSeenAt = performance.now();
  // A hand mid-pinch isn't interrupted by a nudged mouse, but a click always wins.
  const pinching = hands.some((hand) => hand?.pinching);
  const pointerIdle = pointer.pointerIdleFor();
  const pointing = pointerIdle === 0 || (pointerIdle < POINTER_SECONDS && !pinching);
  const switched = pointing !== usingPointer;
  usingPointer = pointing;
  return {
    ...state,
    // An empty moment in between, so nothing leaps from your hand to the mouse.
    hands: switched ? [] : pointing ? pointer.hands() : hands,
    pointer: pointing,
    active: pointer.idleFor() < AWAY_SECONDS,
    commands: pointer.takeCommands(),
  };
};

// ─── Pace: work only as hard as what is happening needs ──────────────────────

/** Moving things need every frame; a slow drift looks the same at half as many. */
const PACE = { moving: 60, calm: 30, away: 12 };
const MOVING_CM_PER_SECOND = 2.5;
const STAY_LIVELY_SECONDS = 0.8;
let livelyFor = 0;
let absentFor = 0;
let lastEye = { x: 0, y: 0, z: 0 };
let lookedFor = 0;

const setPace = (dt: number, state: FrameState): void => {
  if (dt <= 0) return;
  const { x, y, z } = runtime.ctx.camera.position;
  const speed = Math.hypot(x - lastEye.x, y - lastEye.y, z - lastEye.z) / dt;
  lastEye = { x, y, z };
  if (state.trackerStatus === "tracking" && speed > 8) lookedFor += dt;
  const inputIdle = pointer?.idleFor() ?? 0;
  const handsIdle = (performance.now() - handsSeenAt) / 1000;
  const lively = world.moving || speed > MOVING_CM_PER_SECOND || inputIdle < 2 || handsIdle < 2;
  livelyFor = lively ? STAY_LIVELY_SECONDS : livelyFor - dt;
  absentFor = state.trackerStatus === "no-face" ? absentFor + dt : 0;
  const away = absentFor > AWAY_SECONDS && inputIdle > AWAY_SECONDS;
  tracker.calm = livelyFor <= 0;
  runtime.setPace(away ? PACE.away : livelyFor > 0 ? PACE.moving : PACE.calm);
  // No point looking for hands with nobody there, or while you use the mouse.
  handTracker.setPaused(!controls?.hands || absentFor > 2 || inputIdle < POINTER_SECONDS);
};

let fps = 0;
let arriving = withEntrance;
/** The first page is still up, so nothing has begun. */
let reading = withEntrance;
const address = createAddress((place) => {
  // It is getting another place ready. Start again with the right one.
  if (reading) location.reload();
  else world.go?.(place);
});
const tabTitle = createTabTitle(() => (arriving || world.quiet ? null : world.guide?.name ?? null));
runtime.setFrameHandler((dt) => {
  const frameState = readInput();

  placeCamera(runtime.ctx.camera, frameState.headPose, runtime.size, strength, dt);
  setPace(dt, frameState);
  const done: Skill[] = world.update(dt, frameState) ?? [];
  if (lookedFor > 0.6) done.push("look");
  if (world.place) {
    address.follow(world.place);
    tabTitle.follow(world.place);
  }
  const { guide } = world;
  if (guide) {
    controls?.setGuide(guide);
    hints?.update(dt, guide, done, pointer!.idleFor(), frameState.trackerStatus === "tracking", overlay.busy || !!world.quiet || frameState.trackerStatus === "no-face", world.offers ?? null);
  }
  fps = dt > 0 ? 1 / dt : fps;
  if (!arriving) overlay.update(frameState, fps);
  measurement?.update(dt, frameState);
});

const switchWorld = (nextMode: AppMode): void => {
  if (nextMode === activeMode) return;
  world.dispose();
  activeMode = nextMode;
  world = worldFactory[activeMode]();
  void openWorld();
};

const handleKeySwitch = (event: KeyboardEvent): void => {
  if (event.metaKey || event.ctrlKey || arriving) return;
  // For building with. Held with Alt, since the letters alone do things on the island.
  if (event.altKey) {
    if (event.code === "KeyS") switchWorld(APP_MODE.SPACE);
    else if (event.code === "KeyT") switchWorld(APP_MODE.TEST_WORLD);
    else if (event.code === "KeyD") overlay.toggleDebug();
  } else if (event.key === "[") changeStrength(-0.2);
  else if (event.key === "]") changeStrength(0.2);
};

const handleResize = (): void => {
  world.resize(runtime.size);
};

window.addEventListener("keydown", handleKeySwitch);
window.addEventListener("resize", handleResize);

/** The only thing that asks for the camera, and only ever because you pressed something. */
const startCamera = async (): Promise<void> => {
  overlay.cameraWanted = true;
  try {
    await tracker.start();
  } catch (error) {
    console.error(error);
    return;
  }
  if (controls?.hands) await startHands();
};

const cameraAnswered = (): boolean => {
  const { trackerStatus } = tracker.getFrameState();
  return !overlay.cameraWanted || tracker.video?.srcObject != null || (trackerStatus !== "idle" && trackerStatus !== "initializing");
};

runtime.start();
if (withEntrance) {
  audio.wait();
  document.body.classList.add("unready");
  void firstWorldReady.then(() => document.body.classList.remove("unready"));
  const entrance = createEntrance(appRoot, GETTING_READY[placeAt(location.pathname)], (choice) => {
    reading = false;
    audio.begin();
    if (choice === "camera") void startCamera();
    // On a slow computer space may still be getting ready, and the page says so.
    void firstWorldReady.then(() => {
      entrance.leave();
      world.enter?.(cameraAnswered, () => {
        arriving = false;
        entrance.done();
        noticeSoftware();
      });
    });
  });
} else if (!mouseSim) {
  void startCamera();
}

// Leaving throws everything away, so a browser that kept the page for later has kept an empty one.
window.addEventListener("pageshow", ({ persisted }) => {
  if (persisted) location.reload();
});
window.addEventListener("beforeunload", () => {
  runtime.stop();
  world.dispose();
  audio.dispose();
  overlay.destroy();
  pointer?.dispose();
  controls?.destroy();
  hints?.destroy();
  tabTitle.destroy();
  address.dispose();
  handTracker.dispose();
  tracker.dispose();
  window.removeEventListener("keydown", handleKeySwitch);
  window.removeEventListener("resize", handleResize);
  runtime.dispose();
});
