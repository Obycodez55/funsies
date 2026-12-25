import { Mesh, PlaneGeometry, type Texture, Vector3 } from "three";
import { physicalScreenCm } from "../core/camera";
import { createBreather } from "../shared/breathe";
import { IS_TOUCH } from "../shared/device";
import { clamp, smooth } from "../shared/math";
import type { AppContext, FrameState, Skill, ViewportSize } from "../shared/types";
import { createFidgets } from "./fidgets";
import type { Gestures } from "./gestures";
import type { createHandCursors } from "./hand-cursors";
import type { createIslandWorld } from "./island";
import { createPassage } from "./passage";
import { createPlunge, UNDER_AT } from "./plunge";
import { createPush } from "./push";
import { createSeaWorld, type SeaGrip } from "./sea";

/** Try others with ?dive=<seconds>. */
const DIVE_SECONDS = clamp(Number(new URLSearchParams(window.location.search).get("dive")) || 4.4, 1, 20);
/** How far past the closest you can come before the water lets you through, and how far to pull back to leave it. */
const IN_NEEDED = Math.log(1.45);
const OUT_NEEDED = Math.log(1.45);
const TURN_NEEDED = Math.log(1.25);
const HOURS_ACROSS = 9;
const TURN_ACROSS = 1.5;
const LIFT_ACROSS = 0.6;
const DRAG_SLACK = 0.035;
const SCROLL_PAUSE = 0.3;
const CLICK_SECONDS = 0.6;
/** An early wish to go under still counts for this long, while the sea is being made. */
const REMEMBER_SECONDS = 45;
/** Lets the island settle before the sea is made, so neither trips over the other. */
const PREPARE_AFTER_SECONDS = 1.5;

type Island = ReturnType<typeof createIslandWorld>;

/** The sea under the island, and the way in and out of it. */
export const createDive = (ctx: AppContext, island: Island, pointers: ReturnType<typeof createHandCursors>) => {
  const passage = createPassage(DIVE_SECONDS, UNDER_AT);
  const plunge = createPlunge();
  const sea = createSeaWorld();
  const [into, out] = [createPush(IN_NEEDED, true), createPush(OUT_NEEDED, true)];
  let size: ViewportSize = { width: 1, height: 1, dpr: 1 };
  let time = 0;
  let settledFor = 0;
  let making = false;
  let ready = false;
  let gone = false;
  let askedAt = -Infinity;
  let askedFor: Vector3 | null = null;
  let below = false;
  /** Back to where you were looking from. */
  let goBack: (() => void) | null = null;
  let turnPull = 0;
  let strain = 0;
  let grip: SeaGrip | null = null;
  let wasHolding = false;
  let pressedAt = -Infinity;
  let dragged = 0;
  let scrolledAt = -Infinity;
  let carried = false;
  let spread: { zoom: number } | null = null;
  let lit = false;
  let next = 0;
  let skills: Skill[] = [];

  const makeIt = async (waves: Texture): Promise<void> => {
    making = true;
    const breathe = createBreather();
    await sea.init(ctx, waves, breathe);
    if (gone) return sea.dispose();
    sea.sleep(true);
    sea.resize(size);
    sea.update(0, 1, island.hour, { rush: 0 });
    await sea.rehearse();
    if (gone) return sea.dispose();
    await breathe();
    await ctx.warm(sea.root);
    const glass = new Mesh(new PlaneGeometry(2, 2), plunge.material);
    glass.frustumCulled = false;
    await ctx.warm(glass);
    glass.geometry.dispose();
    if (gone) return sea.dispose();
    ready = true;
    island.lure(true);
  };

  let made: Promise<void> | null = null;
  const make = (): Promise<void> => (island.waves ? made ??= makeIt(island.waves) : Promise.resolve());

  const start = (at: Vector3 | null): void => {
    if (!ready) {
      askedAt = time;
      askedFor = at;
      return;
    }
    askedAt = -Infinity;
    goBack = island.leanOver(at);
    sea.reset();
    into.reset();
    passage.go(1);
  };
  const leave = (): void => {
    if (passage.way === 1) skills.push("leave");
    passage.go(-1);
    out.reset();
    turnPull = 0;
  };

  const fidgets = createFidgets([sea.peek]);

  return {
    /** On the way in or out, or down there: the dive has the hands and keys. */
    get active(): boolean {
      return passage.way > 0 || passage.travelling;
    },
    /** In the water, or on the way in. */
    get bound(): boolean {
      return passage.bound;
    },
    get ready(): boolean {
      return ready;
    },
    get below(): boolean {
      return below;
    },
    get travelling(): boolean {
      return passage.travelling;
    },
    get moving(): boolean {
      return passage.travelling || lit || (below && sea.moving);
    },
    /** How far you are leaning on the water. */
    get strain(): number {
      return strain;
    },
    start,
    leave,
    /** Have the sea ready without waiting for things to settle. */
    prepare: make,
    /** Come straight in from the first page. */
    arrive(): void {
      start(null);
      if (passage.fades && ready) passage.jump(1);
    },
    /** Leaning on the water, as close as you can come. Goes in once you have leaned hard enough. */
    press(by: number, at: { x: number; y: number }, held = false): void {
      if (held) into.hold(by);
      else into.nudge(by);
      askedFor = island.waterAt(at.x, at.y) ?? askedFor;
    },

    steer(dt: number, { commands = [], pointer = false, active: awake = false }: FrameState, { zoom, middle, hand, holding, hands: seen, active }: Gestures): void {
      const travelling = passage.travelling || passage.way < 1;
      const settled = !travelling;
      const grips = settled && holding && hand !== null;
      if (grips && !wasHolding) {
        pressedAt = time;
        dragged = 0;
        const found = sea.over(hand.x, hand.y);
        grip = sea.press(hand.x, hand.y);
        if (found === "jelly") skills.push("touch");
      } else if (!grips) {
        if (grip === "octopus") sea.letGo();
        grip = null;
      }
      if (grips && grip === "octopus") sea.lead(hand.x, hand.y);
      if (sea.greeted()) skills.push("meet");
      if (sea.befriended()) skills.push("still");
      wasHolding = grips;
      if (grips) {
        dragged += Math.hypot(hand.stepX, hand.stepY);
        if (dragged > DRAG_SLACK) {
          if (grip === "surface") {
            if (hand.stepX !== 0) island.turn((hand.stepX / 2) * HOURS_ACROSS);
            skills.push("day");
          } else if (grip === "water") {
            sea.swing((-hand.stepX / 2) * TURN_ACROSS, (-hand.stepY / 2) * LIFT_ACROSS);
            skills.push("around");
          }
        }
      }
      if (below) sea.feel(dt, zoom === null ? [seen[0] ?? null, seen[1] ?? null] : [null, null]);
      const over = settled && hand && !grip ? sea.over(hand.x, hand.y) : null;
      const alive = over === "jelly" || over === "octopus" || over === "whale" || over === "danfo";
      const open = !holding && zoom === null && hand !== null;
      // A mouse left lying still is still a mouse.
      const waiting = sea.stolen === "arrow" && !pointer && !seen.some(Boolean);
      sea.tempt(waiting ? "arrow" : !pointer ? (open ? "print" : null) : IS_TOUCH ? (grip === "octopus" ? "print" : null) : open ? "arrow" : null, settled);
      const stolen = sea.stolen;
      fidgets.update(dt, settled && !awake && !seen.some(Boolean));
      pointers.show(settled && !pointer ? seen.map((it, i) => (stolen && i === active ? null : it)) : [], active, alive);
      ctx.renderer.domElement.style.cursor = stolen === "arrow" ? "none" : !settled || !pointer ? "" : grip === "surface" || over === "surface" ? "ew-resize" : grip ? "grabbing" : alive ? "pointer" : "grab";

      const sideways = commands.some(({ type }) => type === "around");
      for (const command of commands) {
        if (command.type === "back") leave();
        else if (command.type === "enter" && travelling) passage.go(1);
        else if (command.type === "zoom") {
          const by = -Math.log(command.by);
          carried = travelling || (carried && time - scrolledAt < SCROLL_PAUSE);
          scrolledAt = time;
          if (travelling) turnPull += by;
          else if (carried || sideways) continue;
          else if (by < 0 || sea.zoom > 1.001) {
            sea.comeCloser(sea.zoom * command.by, command.at);
            skills.push("zoom");
            if (by > 0) out.nudge(0);
          } else out.nudge(by);
        } else if (!settled) continue;
        else if (command.type === "hop") {
          const step = command.again ? 0.045 : 0.14;
          sea.swing(command.x * step, command.y * step * 0.55);
          skills.push("around");
        } else if (command.type === "around") sea.swing(command.x * 0.6, 0);
        else if (command.type === "time") {
          if (command.moment) island.skip(command.moment);
          else island.turn(command.hours ?? 0);
          skills.push("day");
        } else if (command.type === "home") sea.home();
        else if (command.type === "touch" && command.thing === "basket") sea.call();
        else if (command.type === "touch" && command.thing === "dolphin") sea.summon();
        else if (command.type === "touch" && command.thing === "danfo") sea.honk();
        else if (command.type === "touch") {
          sea.touch(next++);
          skills.push("touch");
        } else if (command.type === "visit" && time - pressedAt > CLICK_SECONDS) {
          if (sea.over(command.x, command.y) === "jelly") skills.push("touch");
          sea.press(command.x, command.y);
        }
      }
      if (zoom !== null) {
        const by = -Math.log(zoom);
        if (travelling) turnPull = by;
        else {
          spread ??= { zoom: sea.zoom };
          const close = spread.zoom * zoom;
          if (zoom !== 1) sea.comeCloser(close, middle);
          const beyond = -Math.log(close) - (spread.zoom > 1.05 ? 0.35 : 0);
          if (beyond > 0) out.hold(beyond);
        }
      } else {
        spread = null;
        turnPull *= Math.exp(-dt / 0.35);
      }
      if (passage.travelling && turnPull > TURN_NEEDED) leave();
      else if (passage.travelling && turnPull < -TURN_NEEDED) {
        passage.go(1);
        turnPull = 0;
      }
    },

    /** Before the island's own update. `settled` when you are standing on the island with nothing else going on. */
    update(dt: number, settled: boolean): Skill[] {
      time += dt;
      settledFor = settled ? settledFor + dt : 0;
      if (settledFor > PREPARE_AFTER_SECONDS || (settled && time - askedAt < REMEMBER_SECONDS)) void make();
      if (ready && settled && time - askedAt < REMEMBER_SECONDS) start(askedFor);

      const was = below;
      passage.update(dt);
      const { way } = passage;
      below = way >= passage.coveredAt;
      if (was !== below) {
        island.under(below);
        sea.sleep(!below);
      }
      const leaning = into.update(dt);
      if (leaning === 1 && settled && !passage.travelling) {
        start(askedFor);
        askedFor = null;
      }
      const pulled = out.update(dt);
      if (pulled === 1 && way === 1) leave();
      strain += ((passage.travelling ? 0 : way > 0 ? pulled : leaning) - strain) * (1 - Math.exp(-dt / 0.12));

      const seen = passage.fades ? (below ? 1 : 0) : way;
      const screen = physicalScreenCm(size);
      const half = (screen.height / 2) * Math.pow(ctx.camera.position.z / 60, 0.4);
      const line = island.waterline();
      // Down until the water is well over the top of the glass. Leaning on it dips you a little.
      const climb = smooth(0.03, 0.37, seen);
      const by = seen > 0 ? Math.max(half * 1.35 - line, 0) * climb : 0;
      island.sink(by + (way === 0 ? strain * half * 0.10 : 0), passage.fades ? passage.fade : smooth(0.12, 0.38, way));
      if (!passage.fades) {
        // It comes into sight from below the glass, wherever the water was.
        const shown = (line + by) / half / 2 + 0.5;
        const showing = plunge.update(dt, way, passage.speed, Math.min(shown, 1.6) - (1 - smooth(0.0, 0.10, way)) * 1.2);
        if (showing && !lit) ctx.setLens(plunge.material);
        // The last drops may dry with the curtain already across.
        else if (lit && !showing) ctx.clearLens(plunge.material);
        lit = showing;
        if (lit) sea.lend(plunge.uniforms);
      }
      passage.cover(passage.fade);
      if (way < 0.24 && passage.speed < 0 && goBack) {
        goBack();
        goBack = null;
      }
      const done = skills;
      skills = [];
      return done;
    },
    /** After the island's update, which keeps the time for both. */
    draw(dt: number): void {
      if (!ready) return;
      const { way, speed } = passage;
      const rush = passage.fades ? 0 : Math.min(Math.abs(speed), 1) * Math.exp(-(((way - 0.40) / 0.17) ** 2));
      if (!below) {
        // The bubbles start before the sea is there to see.
        if (passage.travelling) sea.listen(dt, smooth(0.2, 0.42, way), rush, island.hour);
        else sea.quiet();
        return;
      }
      const seen = passage.fades ? 1 : smooth(UNDER_AT - 0.06, 1, way);
      sea.update(dt, seen - 0.045 * (way === 1 ? strain : 0), island.hour, { rush });
    },
    resize(to: ViewportSize): void {
      size = to;
      sea.resize(to);
    },
    dispose(): void {
      gone = true;
      ctx.clearLens(plunge.material);
      ctx.renderer.domElement.style.cursor = "";
      plunge.dispose();
      passage.dispose();
      // Still being made: it lets itself go when it is done.
      if (ready || !making) sea.dispose();
    },
  };
};
export type Dive = ReturnType<typeof createDive>;
