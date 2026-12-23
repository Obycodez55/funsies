import { createWindEngine } from "../core/wind-sound";
import type { Voice } from "../core/audio";
import { clamp, smooth } from "../shared/math";
import type { AppContext, FrameState, SceneModule, Skill } from "../shared/types";
import { createArrival } from "./arrival";
import { createClouds } from "./clouds";
import { COVERED_AT, createRig } from "./fall-path";
import { createGestures } from "./gestures";
import { createHandCursors } from "./hand-cursors";
import { ISLAND_GUIDE, SPACE_GUIDE } from "./guides";
import { createIslandWorld, type Grip } from "./island";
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
/** Dragging right across the view moves the time this many hours. */
const HOURS_ACROSS = 9;
/** A drag right across takes you this far round, in radians, and from top to bottom this far up. */
const TURN_ACROSS = 2.3;
const LIFT_ACROSS = 1.1;
/** An arrow key, then each time it repeats. */
const KEY_TURN = 0.17;
const KEY_AGAIN = 0.05;
/** Pinching back out to where you began goes this much further before it starts to count as leaving. */
const REST_BEFORE_LEAVING = 0.35;
/** A press has to move this far first, so a tap or a trembling hand changes nothing. */
const DRAG_SLACK = 0.035;
/** Scrolling has stopped once it has been still for this long. */
const SCROLL_PAUSE = 0.3;
/** A click is over sooner than this. */
const CLICK_SECONDS = 0.6;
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
  /** How far the hand holding the sky has moved. */
  let dragged = 0;
  let moved = false;
  let zoomed = false;
  let strain = 0;
  let below = false;
  /** Coming in from the first page; null once you are here. */
  let arrival = fromFirstPage ? createArrival() : null;
  let answered = (): boolean => true;
  let onArrived = (): void => {};
  let waited = 0;
  let left = false;
  let turnedDay = false;
  let touched = false;
  let wentRound = false;
  /** What the hand has hold of on the island. */
  let grip: Grip | null = null;
  /** Two hands on the island: how close you were when they closed, and what was between them. */
  let spread: { zoom: number; at: { x: number; y: number }; moved: number } | null = null;
  let wasHolding = false;
  /** When a press last took hold: the click it ends in is not another one. */
  let pressedAt = -Infinity;
  const pointers = createHandCursors();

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
    await next.init(ctx);
    if (!ctx) return next.dispose();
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

  let carried = false;
  let scrolledAt = -Infinity;
  /** Zooming while on the way, or while below: which way you want to go. */
  const steer = (dt: number, { commands = [], hands = [], pointer = false }: FrameState): void => {
    const { zoom, middle, hand, holding, hands: seen, active } = gestures.update(dt, hands, window.innerWidth / window.innerHeight, "hold");
    const travelling = passage.way > 0 && passage.way < 1;
    let out = false;
    const settled = below && passage.way === 1 && !passage.travelling;
    const grips = holding && hand !== null && settled;
    if (grips && !wasHolding) {
      pressedAt = clock.value;
      const { thing = null } = island?.over(hand.x, hand.y) ?? {};
      grip = island?.press(hand.x, hand.y) ?? null;
      touched ||= thing !== null;
    } else if (!grips && grip) {
      island?.release(!moved && settled && zoom === null);
      grip = null;
    }
    wasHolding = grips;
    const over = settled && hand && !grip ? island?.over(hand.x, hand.y) ?? null : null;
    pointers.show(settled && !pointer ? seen : [], active, grip === "thing" || !!over?.thing);
    if (ctx) {
      const cursor = grip ? (grip === "sky" ? "ew-resize" : "grabbing") : over?.thing ? "pointer" : over?.place === "sky" ? "ew-resize" : "grab";
      ctx.renderer.domElement.style.cursor = settled && pointer ? cursor : "";
    }
    if (!grips) {
      dragged = 0;
      moved = false;
    } else {
      if (moved) {
        if (grip === "sky" && hand.stepX !== 0) {
          island?.turn((hand.stepX / 2) * HOURS_ACROSS);
          turnedDay = true;
        } else if (grip === "island") {
          // The island follows your hand, so you go the other way.
          island?.swing((-hand.stepX / 2) * TURN_ACROSS, (-hand.stepY / 2) * LIFT_ACROSS);
          wentRound = true;
        }
      }
      dragged += Math.hypot(hand.stepX, hand.stepY);
      if (dragged > DRAG_SLACK) moved = true;
      if (grip === "thing") island?.drag(hand.x, hand.y);
    }
    // Swiping sideways also scrolls a little up or down. It only means one of them.
    const sideways = commands.some(({ type }) => type === "around");
    for (const command of commands) {
      if (command.type === "back") out = true;
      else if (command.type === "enter" && travelling) passage.go(1);
      else if (command.type === "hop" && settled) {
        const step = command.again ? KEY_AGAIN : KEY_TURN;
        island?.swing(command.x * step, command.y * step * 0.6);
        wentRound = true;
      } else if (command.type === "around" && settled) {
        island?.swing(command.x, 0);
        wentRound = true;
      } else if (command.type === "time" && settled) {
        if (command.moment) island?.skip(command.moment);
        else island?.turn(command.hours ?? 0);
        turnedDay = true;
      } else if (command.type === "home" && settled) island?.home();
      else if (command.type === "touch" && settled) {
        island?.touch(command.thing);
        touched = true;
      } else if (command.type === "visit" && settled) {
        // Too quick a click to have been seen as a press.
        if (clock.value - pressedAt < CLICK_SECONDS || !island) continue;
        touched ||= island.over(command.x, command.y).thing !== null;
        island.press(command.x, command.y);
        island.release(true);
      }
      // The next ways in start here: "enter", or zooming on once you are as close as you can come, while `over.thing` is the window or the water.
      else if (command.type === "zoom") {
        const by = -Math.log(command.by);
        // The scroll that brought you down ends when you arrive. Pause, and the next one brings you closer.
        carried = travelling || (carried && clock.value - scrolledAt < SCROLL_PAUSE);
        scrolledAt = clock.value;
        if (travelling) turnPull = Math.max(turnPull, 0) + by;
        else if (carried) continue;
        else if (settled && island && !sideways) {
          if (by < 0 || island.zoom > 1.001) {
            island.comeCloser(island.zoom * command.by, by < 0 ? command.at : undefined);
            zoomed = true;
            // One long scroll out stops here. The next one can take you home.
            if (by > 0) pull.nudge(0);
          } else pull.nudge(by);
        }
      }
    }
    if (zoom !== null) {
      const by = -Math.log(zoom);
      if (travelling) turnPull = by;
      else if (settled && island && middle) {
        spread ??= { zoom: island.zoom, at: { x: middle.x, y: middle.y }, moved: 0 };
        const close = spread.zoom * zoom;
        if (zoom !== 1) island.comeCloser(close, close > island.zoom ? spread.at : undefined);
        zoomed ||= Math.abs(by) > 0.1;
        // Both moving the same way: round it goes.
        spread.moved += Math.abs(middle.stepX) + Math.abs(middle.stepY);
        if (spread.moved > 0.12) {
          island.swing((-middle.stepX / 2) * TURN_ACROSS, (-middle.stepY / 2) * LIFT_ACROSS);
          wentRound = true;
        }
        const beyond = -Math.log(close) - (spread.zoom > 1.05 ? REST_BEFORE_LEAVING : 0);
        if (beyond > 0) pull.hold(beyond);
      }
    } else {
      turnPull *= Math.exp(-dt / 0.35);
      spread = null;
    }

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
    wind?.playing?.update(dt, { rush: arrival.speed * 0.45, muffle: 0.9 });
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
      return passage.travelling || arrival?.going === true || (below && island?.moving === true);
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
      wind?.rest(way === 0 || (way === 1 && !passage.travelling));
      wind?.playing?.update(dt, {
        rush: passage.fades ? 0 : speed * smooth(0.03, 0.34, seen) * (1 - 0.75 * smooth(0.72, 0.97, seen)),
        muffle: Math.exp(-Math.pow((seen - COVERED_AT) / 0.1, 2)) * 0.85,
      });

      const done: Skill[] = left ? ["leave"] : [];
      if (turnedDay) done.push("day");
      if (touched) done.push("touch");
      if (wentRound) done.push("around");
      if (zoomed) done.push("zoom");
      left = turnedDay = touched = wentRound = zoomed = false;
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
      if (ctx) ctx.renderer.domElement.style.cursor = "";
      ctx = null;
      arrival?.dispose();
      pointers.dispose();
      passage.dispose();
      space.dispose();
      island?.dispose();
      clouds?.dispose();
      wind?.dispose();
    },
  };
};
