import { Mesh, PlaneGeometry, type Vector3 } from "three";
import { createWindEngine } from "../core/wind-sound";
import type { Voice } from "../core/audio";
import { comesFirst } from "../core/deliveries";
import { clamp, smooth } from "../shared/math";
import type { Where } from "../shared/places";
import type { AppContext, FrameState, SceneModule, Skill } from "../shared/types";
import { createArrival } from "./arrival";
import { createClouds } from "./clouds";
import { COVERED_AT, createRig } from "./fall-path";
import { createGestures, type Gestures } from "./gestures";
import { createHandCursors } from "./hand-cursors";
import type { Dive } from "./dive";
import { CLEAR_SECONDS, createEyepiece } from "./eyepiece";
import { ISLAND_GUIDE, SEA_GUIDE, SPACE_GUIDE } from "./guides";
import type { createIslandWorld, Grip } from "./island";
import { detailFor, fetchKeptEarly } from "./kept-files";
import { createPassage } from "./passage";
import { createPush } from "./push";
import { spaceBloomProfile } from "../shared/postfx";
import { createSpaceWorld } from "./space";
import { fetchSpaceEarly } from "./space-pictures";
import type { WayIn } from "./way-in";
import { physicalScreenCm } from "../core/camera";

/** Try others with ?fall=<seconds>. */
const FALL_SECONDS = clamp(Number(new URLSearchParams(window.location.search).get("fall")) || 5, 1, 20);
/** How far to pull back before you leave the island, as zoom. */
const PULL_NEEDED = Math.log(1.5);
/** Turning round mid-fall takes less. */
const TURN_NEEDED = Math.log(1.25);
/** The next place is made ready once things have settled down after loading. */
const PREPARE_AFTER_SECONDS = 2.5;
/** If its code could not be fetched, how long before trying again. */
const RETRY_SECONDS = 5;
/** Putting your eye to the telescope: the room goes dark, and is let go of a piece at a time once you are through. */
const CLOSING_SECONDS = 0.5;
const OPENING_SECONDS = 0.6;
/** A slow frame, while things are drawn for the first time in the dark. */
const SLOW_FRAME = 0.045;
const PEER_AFTER_SECONDS = 1;
const fetchBeyond = () => import("./beyond");
/** On the way in: how long to stay among the stars for the camera question, and for a slow connection. */
const ANSWER_SECONDS = 12;
const LOADING_SECONDS = 20;
const FAR_OFF = 9000;
/** By a link, the stars go dark over this much of the way in, and it changes over behind them. */
const DARK_FROM = 0.34;
const DARK_BY = 0.5;
/** Then the first pictures are drawn in the dark, until they come on time or this long is up. */
const STEADY_FRAMES = 4;
const STEADY_SECONDS = 1.5;
const LIFT_SECONDS = 0.8;
/** Space follows on once you have had a moment to look round. */
const SPACE_AFTER_SECONDS = 1.5;
const LINGER_SECONDS = 1.5;
const SEA_LIMIT_SECONDS = 12;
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
/** As close as you can come to the water; and how much further two hands go before that starts to count. */
const CLOSE_ENOUGH = 5.99;
const REST_BEFORE_DIVING = 0.2;
/** A press has to move this far first, so a tap or a trembling hand changes nothing. */
const DRAG_SLACK = 0.035;
/** Scrolling has stopped once it has been still for this long. */
const SCROLL_PAUSE = 0.3;
/** A click is over sooner than this. */
const CLICK_SECONDS = 0.6;
/** A press that comes too soon still counts for this long. */
const REMEMBER_SECONDS = 4;

/** Space and the island, and the fall between them. `start` is where a link brings you. */
export const createJourney = (fromFirstPage = false, start: Where = "space"): SceneModule => {
  let ctx: AppContext | null = null;
  let size = { width: 1, height: 1, dpr: 1 };
  let ready = false;
  let preparing = false;
  let age = 0;
  let retryAt = 0;
  let fetching = false;
  let cameraSettled = false;
  /** When you last asked to go down before it was ready. */
  let askedAt = -Infinity;

  const rig = createRig();
  const clock = { value: 0 };
  let clouds: ReturnType<typeof createClouds> | null = null;
  let wind: Voice<ReturnType<typeof createWindEngine>> | null = null;
  let island: ReturnType<typeof createIslandWorld> | null = null;
  /** The way on from the island, into the sea. */
  let dive: Dive | null = null;
  /** And the other one, through the lit window. */
  let wayIn: WayIn | null = null;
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
  let arrival = fromFirstPage || start !== "space" ? createArrival() : null;
  /** Somewhere the browser's own buttons asked for, until you are on the way there. */
  let wanted: Where | null = null;
  /** Came by a link, and the light hasn't come up yet: how dark it still is. */
  let landing: { dark: number; age: number; steady: number; off: boolean } | null = null;
  /** Began further in, so space has yet to be made. */
  let spaceless = start !== "space";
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
  /** The jellyfish under the hand when it pressed. Let go of it without moving and you go down to it. */
  let lured: Vector3 | null = null;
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
    const beyond = await fetchBeyond().catch((error: unknown) => {
      console.warn("[journey] could not fetch the island yet:", error);
      return null;
    });
    if (!beyond || !ctx) {
      preparing = false;
      retryAt = age + RETRY_SECONDS;
      return;
    }
    clouds ??= createClouds(rig, ctx.camera, clock);
    const next = beyond.createIslandWorld();
    await Promise.all([next.init(ctx), ctx.build(clouds.march)]);
    if (!ctx) return next.dispose();
    next.sleep(true);
    next.resize(size);
    next.arrive(1, { x: 0, y: 0 });
    next.update(0, { rawHeadPose: null, headPose: null, trackerStatus: "idle" });
    scene.add(clouds.mesh);
    clouds.draw(ctx.renderer, 1, 0);
    clouds.mesh.visible = false;
    await Promise.all([ctx.warm(clouds.mesh), next.rehearse()]);
    preparing = false;
    if (!ctx) return next.dispose();
    island = next;
    dive = beyond.createDive(ctx, next, pointers);
    dive.resize(size);
    wayIn = beyond.createWayIn(ctx, next);
    wayIn.resize(size);
    ready = true;
  };

  /** The first knock brings someone to the window. Knock again and you are let in. */
  const knockedAgain = (): boolean => {
    wayIn?.wonder();
    if (!island?.answering) return false;
    wayIn?.start();
    return wayIn?.active ?? false;
  };
  const holdingNow = ({ holding, hand }: Gestures): boolean => holding && hand !== null;
  let carried = false;
  let scrolledAt = -Infinity;
  /** Zooming while on the way, or while below: which way you want to go. */
  const steer = (dt: number, state: FrameState): void => {
    const { commands = [], hands = [], pointer = false } = state;
    const meant = gestures.update(dt, hands, window.innerWidth / window.innerHeight, "hold");
    if (dive?.active) {
      if (grip) island?.release(false);
      grip = null;
      wasHolding = holdingNow(meant);
      pull.reset();
      return dive.steer(dt, state, meant);
    }
    if (wayIn?.active) {
      if (grip) island?.release(false);
      grip = null;
      wasHolding = holdingNow(meant);
      pull.reset();
      // Inside, the room shows your hands itself.
      pointers.show([], 0, false);
      if (!wayIn.inside && ctx) ctx.renderer.domElement.style.cursor = "";
      return wayIn.steer(dt, state, meant);
    }
    const { zoom, middle, hand, holding, hands: seen, active } = meant;
    const travelling = passage.way > 0 && passage.way < 1;
    let out = false;
    const settled = below && passage.way === 1 && !passage.travelling;
    const grips = holding && hand !== null && settled;
    if (grips && !wasHolding) {
      pressedAt = clock.value;
      const { thing = null } = island?.over(hand.x, hand.y) ?? {};
      lured = island?.lureAt(hand.x, hand.y) ?? null;
      if (thing === "window" && knockedAgain()) return;
      grip = island?.press(hand.x, hand.y) ?? null;
      touched ||= thing !== null;
    } else if (!grips && grip) {
      const still = !moved && settled && zoom === null;
      island?.release(still);
      grip = null;
      if (still && lured) dive?.start(lured);
      lured = null;
    }
    wasHolding = grips;
    const over = settled && hand && !grip ? island?.over(hand.x, hand.y) ?? null : null;
    island?.tempt(settled && hand && zoom === null ? hand : null);
    const lit = over?.place === "sea" && hand !== null && !!island?.lureAt(hand.x, hand.y);
    pointers.show(settled && !pointer ? seen : [], active, grip === "thing" || lit || !!over?.thing);
    if (ctx) {
      const cursor = grip ? (grip === "sky" ? "ew-resize" : "grabbing") : over?.thing || lit ? "pointer" : over?.place === "sky" ? "ew-resize" : "grab";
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
      else if (command.type === "enter" && settled) {
        if (island?.facingWindow) return wayIn?.start();
        dive?.start(null);
      }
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
        if (command.thing === "window" && knockedAgain()) return;
        island?.touch(command.thing);
        touched = true;
      } else if (command.type === "visit" && settled) {
        // Too quick a click to have been seen as a press.
        if (clock.value - pressedAt < CLICK_SECONDS || !island) continue;
        touched ||= island.over(command.x, command.y).thing !== null;
        const to = island.lureAt(command.x, command.y);
        if (island.over(command.x, command.y).thing === "window" && knockedAgain()) return;
        island.press(command.x, command.y);
        island.release(true);
        if (to) dive?.start(to);
      }
      else if (command.type === "zoom") {
        const by = -Math.log(command.by);
        // The scroll that brought you down ends when you arrive. Pause, and the next one brings you closer.
        carried = travelling || (carried && clock.value - scrolledAt < SCROLL_PAUSE);
        scrolledAt = clock.value;
        if (travelling) turnPull = Math.max(turnPull, 0) + by;
        else if (carried) continue;
        else if (settled && island && !sideways) {
          const at = command.at ?? { x: 0, y: -0.3 };
          const atWindow = by < 0 && island.over(at.x, at.y).thing === "window";
          if (atWindow) wayIn?.wonder();
          if (atWindow && island.zoom >= CLOSE_ENOUGH) wayIn?.press(-by);
          else if (by < 0 && island.zoom >= CLOSE_ENOUGH && island.waterAt(at.x, at.y)) dive?.press(-by, at);
          else if (by < 0 || island.zoom > 1.001) {
            island.comeCloser(island.zoom * command.by, by < 0 ? command.at : undefined);
            zoomed = true;
            // One long scroll out stops here. The next one can take you home.
            if (by > 0) pull.nudge(0);
            // Nor does one long scroll in take you under.
            else if (atWindow) wayIn?.press(0);
            else dive?.press(0, at);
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
        const past = Math.log(close / CLOSE_ENOUGH) - (spread.zoom < CLOSE_ENOUGH * 0.95 ? REST_BEFORE_DIVING : 0);
        if (past > 0 && island.over(middle.x, middle.y).thing === "window") wayIn?.press(past, true);
        else if (past > 0 && island.waterAt(middle.x, middle.y)) dive?.press(past, middle, true);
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
    if (out) goHome();
  };
  const goHome = (): void => {
    pull.reset();
    turnPull = 0;
    // Came by a link, and space isn't here yet. It won't be long.
    if (!space.ready) {
      wanted = "space";
      return;
    }
    if (passage.way === 1) left = true;
    passage.go(-1);
  };

  const heading = (): Where => (!passage.bound ? "space" : dive?.bound ? "sea" : wayIn?.bound ? "room" : "island");
  /** One step at a time towards somewhere the browser asked for. */
  const seek = ({ commands = [], hands = [] }: FrameState): void => {
    if (!wanted) return;
    // Do something yourself, and that is what you want instead.
    const goingOut = commands.every((command) => command.type === "back" || (command.type === "zoom" && command.by < 1));
    if (hands.some((hand) => hand?.pinching) || (commands.length > 0 && !(wanted === "space" && goingOut))) wanted = null;
    if (wanted === null || heading() === wanted) {
      wanted = null;
      return;
    }
    if (!passage.bound) {
      if (passage.way > 0 || (ready && space.toEarth())) passage.go(1);
    } else if (dive?.bound) dive.leave();
    else if (wayIn?.bound) wayIn.leave();
    else if (dive?.active) {
      // Halfway out of the water, it can turn round. For anywhere else, come up first.
      if (wanted === "sea") dive.start(null);
    } else if (wayIn?.active) {
      if (wanted === "room") wayIn.start();
    } else if (wanted === "space") {
      if (space.ready) goHome();
    } else if (passage.way < 1 || passage.travelling) return;
    else if (wanted === "sea") {
      if (dive?.ready) dive.start(null);
      else void dive?.prepare();
    } else if (wayIn?.ready) wayIn.start();
    else void wayIn?.prepare();
  };

  /** What a link needs before you can arrive: the island, then whatever is past it. */
  const prepareStart = async (): Promise<void> => {
    if (start === "room" && ctx) {
      // You can't come in without the children. Then the telescope is right there, with all of space to fetch before it shows anything.
      const children = comesFirst(fetchKeptEarly(detailFor(ctx.software)));
      void comesFirst(children.then(fetchSpaceEarly));
    }
    await prepare();
    if (start === "sea") await dive?.prepare();
    else if (start === "room") await wayIn?.prepare();
    startReady = ready;
  };
  let startReady = false;
  const bringSpace = (): void => {
    if (!ctx || !spaceless) return;
    spaceless = false;
    space.follow(ctx, size).catch((error: unknown) => console.error("[journey] space could not be made ready:", error));
  };
  let lingered = 0;
  /** By a link: the dark and the stars, then the last of the way to wherever it goes. */
  const comeByLink = (dt: number): void => {
    if (!arrival || !ctx) return;
    if (!ready && !preparing && retryAt > 0 && age > retryAt) void prepareStart();
    if (arrival.going) waited += dt;
    // Still reading the first page with everything ready: nobody will notice space being made now.
    else if (startReady && (lingered += dt) > LINGER_SECONDS) bringSpace();
    arrival.update(dt, !startReady || (!answered() && waited < ANSWER_SECONDS));
    const dark = smooth(DARK_FROM, DARK_BY, arrival.along);
    passage.cover(dark);
    wind?.rest(arrival.speed < 0.01);
    wind?.playing?.update(dt, { rush: arrival.speed * 0.45 * (1 - dark), muffle: 0.9 });
    if (arrival.along < DARK_BY) return;
    arrival.dispose();
    arrival = null;
    age = 0;
    // To the island you come out of the cloud. Anywhere else begins with the island in front of you.
    passage.jump(start === "island" && !passage.fades ? COVERED_AT : 1);
    swap(true);
    landing = { dark: 1, age: 0, steady: 0, off: false };
  };
  /** The first pictures are drawn in the dark, then you set off as the light comes up. */
  const land = (dt: number): void => {
    if (!landing) return;
    landing.age += dt;
    if (!landing.off) {
      landing.steady = dt < 0.03 ? landing.steady + 1 : 0;
      if (landing.steady < STEADY_FRAMES && landing.age < STEADY_SECONDS) return;
      landing.off = true;
      if (start === "sea") dive?.arrive();
      else if (start === "room") wayIn?.arrive();
      else passage.go(1);
      return;
    }
    landing.dark = Math.max(landing.dark - dt / LIFT_SECONDS, 0);
    if (landing.dark > 0 || passage.travelling || dive?.travelling || wayIn?.travelling) return;
    landing = null;
    age = 0;
    onArrived();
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
  let divedWith: Skill[] = [];
  let wasUnder = false;
  let wasIn = false;

  let eyepiece: ReturnType<typeof createEyepiece> | null = null;
  let eyeReady = false;
  let insideFor = 0;
  /** At the telescope, or on the way to it or back: how dark it is, and how long that has gone on smoothly. */
  let eyeing: { stage: "closing" | "waking" | "looking" | "opening"; dark: number; age: number; steady: number } | null = null;
  /** What is left of the ground to let go of, now that you are in space. */
  const leftovers: Array<() => void> = [];

  const prepareEyepiece = async (): Promise<void> => {
    if (!ctx || eyepiece) return;
    eyepiece = createEyepiece();
    const glass = new Mesh(new PlaneGeometry(2, 2), eyepiece.material);
    glass.frustumCulled = false;
    await ctx.warm(glass);
    glass.geometry.dispose();
    eyeReady = true;
  };
  /** Drawn on time in the dark for long enough to show. */
  const steadied = (dt: number): boolean => {
    if (!eyeing) return true;
    eyeing.age += dt;
    eyeing.steady = dt > 0 && dt < SLOW_FRAME ? eyeing.steady + 1 : 0;
    return eyeing.steady >= STEADY_FRAMES || eyeing.age > STEADY_SECONDS;
  };
  /** From the room to the telescope and through it. True while there is nothing else to draw. */
  const lookThrough = (dt: number, state: FrameState): boolean => {
    if (!ctx) return false;
    insideFor = wayIn?.inside && !wayIn.travelling ? insideFor + dt : 0;
    if (insideFor > PEER_AFTER_SECONDS) void prepareEyepiece();
    if (!eyeing) {
      if (!wayIn?.peering || wayIn.travelling) return false;
      void prepareEyepiece();
      bringSpace();
      // Came by a link, and space isn't here yet. You stay where you are until it is.
      if (!eyeReady || !space.ready) return false;
      wayIn.lookIn();
      eyeing = { stage: "closing", dark: 0, age: 0, steady: 0 };
    }
    if (eyeing.stage === "closing") {
      eyeing.dark = Math.min(eyeing.dark + dt / CLOSING_SECONDS, 1);
      if (eyeing.dark < 1) return false;
      passage.cover(1);
      const { air, quiet } = wayIn!;
      wayIn!.away(true);
      space.sleep(false);
      space.depart(0);
      // Nothing plays about while he is praying, reading or asleep.
      space.toSaturn(quiet ? null : Math.max(air.day, air.rain) > 0.05 ? CLEAR_SECONDS : 0);
      ctx.setBloom(spaceBloomProfile);
      ctx.setGrade(null);
      eyepiece!.look(air);
      eyeing = { stage: "waking", dark: 1, age: 0, steady: 0 };
    }
    if (eyeing.stage === "opening") {
      if (eyeing.dark === 1 && !steadied(dt)) return false;
      eyeing.dark = Math.max(eyeing.dark - dt / OPENING_SECONDS, 0);
      if (eyeing.dark === 0) eyeing = null;
      return false;
    }
    const waking = eyeing.stage === "waking";
    // The browser's own buttons ask for somewhere else: out one way, or the other.
    const { commands = [] } = state;
    const asked = wanted === null || wanted === "room" ? commands : [...commands, { type: wanted === "space" ? "enter" as const : "back" as const }];
    if (wanted === "room") wanted = null;
    const meant = gestures.update(dt, state.hands ?? [], window.innerWidth / window.innerHeight, "hold");
    space.approach(eyepiece!.away, eyepiece!.glow);
    space.update(dt, { ...NOTHING, trackerStatus: state.trackerStatus, active: true });
    const done = eyepiece!.update(waking ? 0 : dt, ctx.camera, space.size, waking ? NOTHING : { ...state, commands: asked }, meant);
    if (done === "through") {
      space.approach(0, 1);
      ctx.clearLens(eyepiece!.material);
      eyeing = null;
      comeOut();
      return true;
    }
    if (done === "left") {
      space.approach(0, 1);
      ctx.clearLens(eyepiece!.material);
      space.sleep(true);
      passage.cover(1);
      wayIn?.away(false);
      eyeing = { stage: "opening", dark: 1, age: 0, steady: 0 };
      return true;
    }
    ctx.setLens(eyepiece!.material, eyepiece!.part);
    if (waking && steadied(dt)) {
      eyeing.stage = "looking";
      passage.cover(0);
    }
    return true;
  };
  /** Out among the planets, with everything below still to be let go of, a piece a frame so that none of it shows. */
  const comeOut = (): void => {
    passage.jump(0);
    below = false;
    ready = false;
    age = 0;
    left = true;
    wanted = null;
    wasIn = false;
    island?.sleep(true);
    const [sea, room, land] = [dive, wayIn, island];
    dive = wayIn = island = null;
    leftovers.push(() => sea?.dispose(), () => room?.dispose(), () => land?.dispose());
  };

  const swap = (toBelow: boolean): void => {
    below = toBelow;
    space.sleep(toBelow);
    island?.sleep(!toBelow);
  };

  return {
    init(context) {
      ctx = context;
      wind = context.audio.add(createWindEngine);
      wind.rest(true);
      if (spaceless) {
        context.renderer.shadowMap.enabled = true;
        context.setBloom(spaceBloomProfile);
        context.scene.add(arrival!.mesh);
        if (!fromFirstPage) arrival!.go();
        return prepareStart();
      }
      const painted = space.init(context);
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

    get place() {
      return wanted ?? (arrival || (landing && !landing.off) ? start : heading());
    },
    go(to) {
      wanted = to;
    },

    get guide() {
      return wayIn?.inside ? wayIn.guide : dive?.below ? SEA_GUIDE : below ? ISLAND_GUIDE : SPACE_GUIDE;
    },

    get moving() {
      return passage.travelling || arrival?.going === true || landing !== null || (eyeing !== null && (!eyepiece?.resting || space.crossing)) || (below && (wayIn?.active ? wayIn.moving : dive?.below ? dive.moving : island?.moving === true || dive?.moving === true));
    },
    get offers() {
      if (passage.travelling) return null;
      if (below) return !dive?.active && !wayIn?.active && island?.luring ? "dive" : null;
      return space.offers ?? null;
    },

    get quiet() {
      return passage.travelling || dive?.travelling === true || wayIn?.travelling === true || (wayIn?.inside === true && wayIn.quiet) || arrival !== null || landing !== null || eyeing !== null;
    },

    update(dt, state): Skill[] | void {
      if (!ctx) return;
      age += dt;
      clock.value += dt;
      if (!cameraSettled && state.trackerStatus !== "idle" && state.trackerStatus !== "initializing") {
        cameraSettled = true;
        ctx.audio.cameraSettled();
      }
      if (!fetching && space.ready) {
        // Nothing else is coming in now, so this can. If it fails, `prepare` asks again.
        fetching = true;
        fetchBeyond().catch(() => undefined);
      }
      if (arrival && start !== "space") return comeByLink(dt);
      if (arrival) {
        // Nothing moves while you read the first page, so use the time.
        if (!arrival.going && space.ready && !ready && !preparing && age > Math.max(PREPARE_AFTER_SECONDS, retryAt)) void prepare();
        return comeIn(dt, state);
      }
      // Not all at once, and not while anything is coming in.
      if (leftovers.length > 0 && age > 0.3) {
        leftovers.shift()!();
        age = leftovers.length > 0 ? 0.15 : 0;
      }
      if (lookThrough(dt, state)) return;
      // Nothing you do counts while it is going dark, or getting light again.
      if (eyeing) state = { ...state, hands: [], commands: [] };
      // On the island the sea comes first, then space, then the room, so none of them trips over another.
      const seaFirst = heading() === "island" && !dive?.ready && age < SEA_LIMIT_SECONDS;
      if (spaceless && !landing && ((age > SPACE_AFTER_SECONDS && !seaFirst) || wanted === "space")) bringSpace();
      if (landing) land(dt);
      else if (!eyeing) seek(state);
      const asked = wanted !== null || clock.value - askedAt < REMEMBER_SECONDS;
      if (!ready && !preparing && age > Math.max(asked ? 0 : PREPARE_AFTER_SECONDS, retryAt)) void prepare();
      if (state.commands?.some(({ type }) => type !== "enter" && type !== "visit")) askedAt = -Infinity;
      else if (ready && clock.value - askedAt < REMEMBER_SECONDS) {
        askedAt = -Infinity;
        passage.go(1);
      }

      if (passage.way === 0 && !passage.travelling) {
        space.depart(0);
        const came: Skill[] = left ? ["leave"] : [];
        left = false;
        return [...came, ...(space.update(dt, state) ?? [])];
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
        const learned = dive?.update(dt, way === 1 && !passage.travelling && !dive.active && !wayIn?.active) ?? [];
        learned.push(...(wayIn?.update(dt, way === 1 && !passage.travelling && !wayIn.active && !dive?.active, (dive?.ready ?? true) && space.ready) ?? []));
        island!.update(dt, watching);
        dive?.draw(dt);
        wayIn?.draw(dt, state);
        if (wayIn?.inside && !wasIn) divedWith.push("inside");
        wasIn = wayIn?.inside === true;
        divedWith.push(...learned);
        if (dive?.below && !wasUnder) {
          divedWith.push("dive");
          wayIn?.sawSea();
        }
        wasUnder = dive?.below === true;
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
      passage.cover(Math.max(fade, landing ? smooth(0, 1, landing.dark) : eyeing ? smooth(0, 1, eyeing.dark) : 0));

      const speed = Math.abs(passage.speed);
      wind?.rest(way === 0 || (way === 1 && !passage.travelling));
      wind?.playing?.update(dt, {
        rush: passage.fades ? 0 : speed * smooth(0.03, 0.34, seen) * (1 - 0.75 * smooth(0.72, 0.97, seen)),
        muffle: Math.exp(-Math.pow((seen - COVERED_AT) / 0.1, 2)) * 0.85,
      });

      const done: Skill[] = [...divedWith, ...(left ? ["leave" as const] : [])];
      divedWith = [];
      if (turnedDay) done.push("day");
      if (touched) done.push("touch");
      if (island?.wished()) done.push("sky");
      if (wentRound) done.push("around");
      if (zoomed) done.push("zoom");
      left = turnedDay = touched = wentRound = zoomed = false;
      if (way > 0 || passage.travelling) return done;
      space.depart(0);
      // Home again: let the island go, and make a fresh one once things are calm.
      dive?.dispose();
      dive = null;
      wayIn?.dispose();
      wayIn = null;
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
      dive?.resize(to);
      wayIn?.resize(to);
    },

    dispose() {
      if (ctx) ctx.renderer.domElement.style.cursor = "";
      ctx = null;
      arrival?.dispose();
      pointers.dispose();
      passage.dispose();
      space.dispose();
      dive?.dispose();
      wayIn?.dispose();
      island?.dispose();
      eyepiece?.dispose();
      leftovers.forEach((letGo) => letGo());
      clouds?.dispose();
      wind?.dispose();
    },
  };
};
