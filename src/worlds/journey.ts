import { createWindEngine } from "../core/wind-sound";
import type { Voice } from "../core/audio";
import { clamp, smooth } from "../shared/math";
import type { AppContext, FrameState, SceneModule, Skill } from "../shared/types";
import { createArrival } from "./arrival";
import { createClouds } from "./clouds";
import { COVERED_AT, createRig } from "./fall-path";
import { createGestures } from "./gestures";
import { ISLAND_GUIDE, SPACE_GUIDE } from "./guides";
import { createIslandWorld } from "./island";
import { createPassage } from "./passage";
import { createPush } from "./push";
import { createSpaceWorld } from "./space";
import { physicalScreenCm } from "../core/camera";

/** Try others with ?fall=<seconds>. */
const FALL_SECONDS = clamp(Number(new URLSearchParams(window.location.search).get("fall")) || 5, 1, 20);
/** How far to pull back before you leave the island, as zoom. */
const PULL_NEEDED = Math.log(1.5);
/** Turning round mid-fall takes less. */
const TURN_NEEDED = Math.log(1.25);
/** The next place is made ready once things have settled down after loading. */
const PREPARE_AFTER_SECONDS = 2.5;
/** On the way in: how long to stay among the stars for the camera question, and for a slow connection. */
const ANSWER_SECONDS = 12;
const LOADING_SECONDS = 20;
const FAR_OFF = 9000;
/** A press that comes too soon still counts for this long. */
const REMEMBER_SECONDS = 4;

/** Space and the island, and the fall between them. */
export const createJourney = (fromFirstPage = false): SceneModule => {
  let ctx: AppContext | null = null;
  let size = { width: 1, height: 1, dpr: 1 };
  let ready = false;
  let preparing = false;
  let age = 0;
  /** When you last asked to go down before it was ready. */
  let askedAt = -Infinity;

  const rig = createRig();
  const clock = { value: 0 };
  let clouds: ReturnType<typeof createClouds> | null = null;
  let wind: Voice<ReturnType<typeof createWindEngine>> | null = null;
  let island: ReturnType<typeof createIslandWorld> | null = null;
  const passage = createPassage(FALL_SECONDS, COVERED_AT);
  const gestures = createGestures();
  const pull = createPush(PULL_NEEDED);
  let turnPull = 0;
  let strain = 0;
  let below = false;
  /** Coming in from the first page; null once you are here. */
  let arrival = fromFirstPage ? createArrival() : null;
  let answered = (): boolean => true;
  let onArrived = (): void => {};
  let waited = 0;
  let left = false;

  const space = createSpaceWorld(() => {
    if (!ready) {
      askedAt = clock.value;
      return false;
    }
    passage.go(1);
    return true;
  });

  const prepare = async (): Promise<void> => {
    if (!ctx || preparing) return;
    preparing = true;
    const { scene } = ctx;
    clouds ??= createClouds(rig, ctx.camera, clock);
    const next = createIslandWorld();
    next.init(ctx);
    next.sleep(true);
    next.resize(size);
    next.arrive(1, { x: 0, y: 0 });
    next.update(0, { rawHeadPose: null, headPose: null, trackerStatus: "idle" });
    scene.add(clouds.mesh);
    clouds.draw(ctx.renderer, 1, 0);
    clouds.mesh.visible = false;
    await Promise.all([ctx.warm(clouds.mesh), ctx.warm(next.root)]);
    preparing = false;
    if (!ctx) return next.dispose();
    island = next;
    ready = true;
  };

  /** Zooming while on the way, or while below: which way you want to go. */
  const steer = (dt: number, { commands = [], hands = [] }: FrameState): void => {
    const { zoom } = gestures.update(dt, hands, window.innerWidth / window.innerHeight, "hold");
    const travelling = passage.way > 0 && passage.way < 1;
    let out = false;
    for (const command of commands) {
      if (command.type === "back") out = true;
      else if (command.type === "enter" && travelling) passage.go(1);
      else if (command.type === "zoom") {
        const by = -Math.log(command.by);
        if (travelling) turnPull = Math.max(turnPull, 0) + by;
        else if (by > 0) pull.nudge(by);
      }
    }
    if (zoom !== null) {
      const by = -Math.log(zoom);
      if (travelling) turnPull = by;
      else if (by > 0) pull.hold(by);
    } else turnPull *= Math.exp(-dt / 0.35);

    const pulled = pull.update(dt);
    strain += ((travelling ? 0 : pulled) - strain) * (1 - Math.exp(-dt / 0.12));
    if (pulled === 1 || (travelling && turnPull > TURN_NEEDED)) out = true;
    if (travelling && turnPull < -TURN_NEEDED) passage.go(1);
    if (out) {
      if (passage.way === 1) left = true;
      passage.go(-1);
      pull.reset();
      turnPull = 0;
    }
  };

  const NOTHING: FrameState = { rawHeadPose: null, headPose: null, trackerStatus: "idle" };

  /** The dark, the rush of stars, then everything coming up to the glass. */
  const comeIn = (dt: number, state: FrameState): void => {
    if (!arrival) return;
    if (arrival.going) waited += dt;
    const notYet = !space.ready ? waited < LOADING_SECONDS : !answered() && waited < ANSWER_SECONDS;
    if (passage.fades) {
      // Go dark, change over, and open up again.
      if (arrival.going) fadeIn += fadeIn < 1 ? dt / 0.7 : notYet ? 0 : dt / 0.9;
      arrival.update(0, true);
      space.approach(fadeIn > 1 ? 0 : FAR_OFF, fadeIn > 1 ? 1 : 0);
      if (fadeIn > 1) arrival.mesh.visible = false;
      passage.cover(1 - Math.abs(Math.min(fadeIn, 2) - 1));
    } else {
      arrival.update(dt, notYet);
      space.approach(arrival.away, smooth(0.45, 0.95, arrival.along));
    }
    space.update(dt, { ...NOTHING, trackerStatus: state.trackerStatus, active: arrival.going });
    wind?.rest(arrival.speed < 0.01);
    // There is no air out here: only a low rumble you feel more than hear.
    wind?.playing?.update(dt, { rush: arrival.speed * 0.45, muffle: 0.9, sea: 0 });
    if (arrival.along < 1 && fadeIn < 2) return;
    space.approach(0, 1);
    arrival.dispose();
    arrival = null;
    age = 0;
    onArrived();
  };
  let fadeIn = 0;

  const swap = (toBelow: boolean): void => {
    below = toBelow;
    space.sleep(toBelow);
    island?.sleep(!toBelow);
  };

  return {
    init(context) {
      ctx = context;
      const painted = space.init(context);
      wind = context.audio.add(createWindEngine);
      wind.rest(true);
      if (!arrival) return painted;
      context.scene.add(arrival.mesh);
      space.approach(FAR_OFF, 0);
      return painted;
    },

    enter(isAnswered, arrived) {
      if (!arrival) return arrived();
      answered = isAnswered;
      onArrived = arrived;
      arrival.go();
    },

    get guide() {
      return below ? ISLAND_GUIDE : SPACE_GUIDE;
    },

    get moving() {
      return passage.travelling || arrival?.going === true;
    },
    get offers() {
      return below || passage.travelling ? null : space.offers ?? null;
    },

    get quiet() {
      return passage.travelling || arrival !== null;
    },

    update(dt, state): Skill[] | void {
      if (!ctx) return;
      age += dt;
      clock.value += dt;
      if (arrival) {
        // Nothing moves while you read the first page, so use the time.
        if (!arrival.going && space.ready && !ready && !preparing && age > PREPARE_AFTER_SECONDS) void prepare();
        return comeIn(dt, state);
      }
      const asked = clock.value - askedAt < REMEMBER_SECONDS;
      if (!ready && !preparing && (asked || age > PREPARE_AFTER_SECONDS)) void prepare();
      if (state.commands?.some(({ type }) => type !== "enter" && type !== "visit")) askedAt = -Infinity;
      else if (ready && asked) {
        askedAt = -Infinity;
        passage.go(1);
      }

      if (passage.way === 0 && !passage.travelling) {
        space.depart(0);
        return space.update(dt, state);
      }

      steer(dt, state);
      passage.update(dt);
      const { way, fade } = passage;
      if (way >= passage.coveredAt !== below) swap(!below);

      // The passage uses the hands and keys; the scene still gets your head.
      const watching: FrameState = { ...state, hands: [], commands: [] };
      const seen = passage.fades ? (below ? 1 : 0) : way;
      const rough = Math.exp(-Math.pow((seen - COVERED_AT) / 0.13, 2)) * Math.min(Math.abs(passage.speed), 1);
      const t = clock.value;
      const shake = {
        x: (Math.sin(t * 13.1) + Math.sin(t * 21.7 + 1)) * 0.0045 * rough,
        y: (Math.sin(t * 15.3 + 2) + Math.sin(t * 24.9)) * 0.0040 * rough,
      };
      // Pulling back lifts you a little before it lets you go.
      const lifted = seen === 1 ? 1 - 0.05 * strain : seen;
      if (below) {
        island!.arrive(lifted, shake);
        island!.update(dt, watching);
      } else {
        space.depart(seen);
        space.update(dt, watching);
      }

      if (clouds) {
        rig.place(seen, ctx.camera, shake);
        const through = !passage.fades && seen < 0.8;
        clouds.draw(
          ctx.renderer,
          through ? smooth(0.25, 0.4, seen) : 0,
          through ? smooth(COVERED_AT - 0.09, COVERED_AT - 0.015, seen) * (1 - smooth(COVERED_AT + 0.015, COVERED_AT + 0.09, seen)) : 0,
        );
      }
      passage.cover(fade);

      const speed = Math.abs(passage.speed);
      wind?.rest(way === 0);
      wind?.playing?.update(dt, {
        rush: passage.fades ? 0 : speed * smooth(0.03, 0.34, seen) * (1 - 0.75 * smooth(0.72, 0.97, seen)),
        muffle: Math.exp(-Math.pow((seen - COVERED_AT) / 0.1, 2)) * 0.85,
        sea: smooth(0.7, 1, seen),
      });

      const done: Skill[] = left ? ["leave"] : [];
      left = false;
      if (way > 0 || passage.travelling) return done;
      space.depart(0);
      // Home again: let the island go, and make a fresh one once things are calm.
      island?.dispose();
      island = null;
      ready = false;
      age = 0;
      return done;
    },

    resize(to) {
      size = to;
      const screen = physicalScreenCm(to);
      rig.fit(Math.max(screen.width, screen.height * 0.6) / 30);
      space.resize(to);
      island?.resize(to);
    },

    dispose() {
      ctx = null;
      arrival?.dispose();
      passage.dispose();
      space.dispose();
      island?.dispose();
      clouds?.dispose();
      wind?.dispose();
    },
  };
};
