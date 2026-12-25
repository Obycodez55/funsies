import { Mesh, PlaneGeometry, Vector3 } from "three";
import { IS_TOUCH } from "../shared/device";
import { clamp, smooth } from "../shared/math";
import { recall, remember } from "../shared/memory";
import { rainNow } from "../shared/weather";
import type { AppContext, Command, FrameState, Skill, ViewportSize } from "../shared/types";
import { createCurtainGlass, DRAWN_AT } from "./curtain-glass";
import type { Air } from "./eyepiece";
import type { Gestures } from "./gestures";
import type { createIslandWorld } from "./island";
import { harmattan } from "../shared/dates";
import { createHours } from "./island-hours";
import { createPassage } from "./passage";
import { createPush } from "./push";
import { createRoom } from "./room";

/** Try others with ?visiting=<seconds>. */
const IN_SECONDS = clamp(Number(new URLSearchParams(window.location.search).get("visiting")) || 4.4, 1, 20);
/** How far past the closest you can come before you are let in, and how far to pull back to leave. */
const IN_NEEDED = Math.log(1.45);
const OUT_NEEDED = Math.log(1.45);
const TURN_NEEDED = Math.log(1.25);
const SCROLL_PAUSE = 0.3;
/** An early wish to come in still counts for this long, while the room is being made. */
const REMEMBER_SECONDS = 45;
/** After the sea, so that neither trips over the other. */
const PREPARE_AFTER_SECONDS = 4;
/** Kept, so he knows what you have seen on any visit. */
const SEEN_SEA = "seen-sea";

type Island = ReturnType<typeof createIslandWorld>;

/** Ade's room behind the lit window, and the way in and out of it. */
export const createWayIn = (ctx: AppContext, island: Island) => {
  const passage = createPassage(IN_SECONDS, DRAWN_AT);
  const curtain = createCurtainGlass();
  const hours = createHours();
  const room = createRoom();
  room.sleep!(true);
  const [into, out] = [createPush(IN_NEEDED, true), createPush(OUT_NEEDED, true)];
  let size: ViewportSize = { width: 1, height: 1, dpr: 1 };
  let time = 0;
  let settledFor = 0;
  let making = false;
  let ready = false;
  let gone = false;
  let askedAt = -Infinity;
  /** You have shown an interest in the window. */
  let curious = false;
  let inside = false;
  let brushed = 0;
  let turnPull = 0;
  let strain = 0;
  let scrolledAt = -Infinity;
  let carried = false;
  let spread: { zoom: number } | null = null;
  let lit = false;
  let skills: Skill[] = [];
  let kept: Command[] = [];

  const makeIt = async (): Promise<void> => {
    making = true;
    try {
      await room.init(ctx);
      if (gone) return room.dispose();
      room.resize(size);
      await room.warm();
      const glass = new Mesh(new PlaneGeometry(2, 2), curtain.material);
      glass.frustumCulled = false;
      await ctx.warm(glass);
      glass.geometry.dispose();
      if (gone) return room.dispose();
      ready = true;
    } catch (error) {
      console.error("[room] could not be made ready:", error);
    }
  };
  let made: Promise<void> | null = null;
  const make = (): Promise<void> => made ??= makeIt();
  const start = (): void => {
    if (!ready) {
      askedAt = time;
      void make();
      return;
    }
    askedAt = -Infinity;
    into.reset();
    if (passage.way === 0) {
      room.setHour(island.hour);
      room.knows(["bird", "saturn", ...(recall(SEEN_SEA) ? ["octopus" as const, "whale" as const] : [])]);
      room.arrive();
      island.expect();
    }
    passage.go(1);
  };
  const leave = (): void => {
    if (passage.way === 1) skills.push("leave");
    passage.go(-1);
    out.reset();
    turnPull = 0;
  };

  return {
    /** On the way in or out, or in there: this has the hands and keys. */
    get active(): boolean {
      return passage.way > 0 || passage.travelling;
    },
    get ready(): boolean {
      return ready;
    },
    /** In there, or on the way in. */
    get bound(): boolean {
      return passage.bound;
    },
    get inside(): boolean {
      return inside;
    },
    get travelling(): boolean {
      return passage.travelling;
    },
    get moving(): boolean {
      return passage.travelling || (inside && room.moving === true);
    },
    get quiet(): boolean {
      return room.quiet ?? false;
    },
    get guide() {
      return room.guide!;
    },
    /** You want to put your eye to the telescope. */
    get peering(): boolean {
      return inside && room.peering;
    },
    /** There is something to see through it now, so come closer. */
    lookIn(): void {
      room.lookIn();
    },
    /** What the telescope looks through: the sky as it is at this hour. */
    get air(): Air {
      const rain = rainNow();
      hours.set(island.hour, rain, 0, harmattan());
      const { uMid, uUp } = hours.uniforms;
      // It points well above the dust along the horizon.
      const colour = new Vector3().copy(uUp.value).addScaledVector(uMid.value, 0.25);
      return { colour: colour.multiplyScalar(0.55 / Math.max(colour.x, colour.y, colour.z, 0.55)).addScalar(0.02 * rain), day: hours.day, rain };
    },
    /** Your eye is at the telescope: nothing in here is seen or heard until you take it away. */
    away(on: boolean): void {
      room.sleep!(on);
      // It all went on without you.
      if (!on) room.arrive();
    },
    start,
    leave,
    /** Have the room ready without waiting for things to settle. */
    prepare: make,
    /** Come straight in from the first page. */
    arrive(): void {
      start();
      if (passage.fades && ready) passage.jump(1);
    },
    /** Someone is interested in the window, so have the room ready. */
    wonder(): void {
      curious = true;
    },
    /** Leaning on the window, as close as you can come. */
    press(by: number, held = false): void {
      curious = true;
      if (held) into.hold(by);
      else into.nudge(by);
    },
    /** He can make shadows of what you have seen. */
    sawSea(): void {
      remember(SEEN_SEA, "1");
    },

    steer(dt: number, { commands = [] }: FrameState, { zoom }: Gestures): void {
      const travelling = passage.travelling || passage.way < 1;
      kept = [];
      const sideways = commands.some(({ type }) => type === "around");
      for (const command of commands) {
        if (command.type === "back") leave();
        else if (command.type === "enter") {
          if (travelling) passage.go(1);
        } else if (command.type === "zoom") {
          const by = -Math.log(command.by);
          carried = travelling || (carried && time - scrolledAt < SCROLL_PAUSE);
          scrolledAt = time;
          if (travelling) turnPull += by;
          else if (carried || sideways) continue;
          else if (by < 0 || room.zoom > 1.001) {
            kept.push(command);
            if (by > 0) out.nudge(0);
          } else out.nudge(by);
        } else if (travelling) continue;
        else if (command.type === "time") {
          if (command.moment) island.skip(command.moment);
          else island.turn(command.hours ?? 0);
          skills.push("day");
        } else kept.push(command);
      }
      if (zoom !== null) {
        const by = -Math.log(zoom);
        if (travelling) turnPull = by;
        else {
          spread ??= { zoom: room.zoom };
          const beyond = -Math.log(spread.zoom * zoom) - (spread.zoom > 1.05 ? 0.35 : 0);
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
    update(dt: number, settled: boolean, seaReady: boolean): Skill[] {
      time += dt;
      settledFor = settled ? settledFor + dt : 0;
      // A phone has less room to spare, so only once you look at the window.
      if (settledFor > (curious ? 0.2 : PREPARE_AFTER_SECONDS) && (curious || (seaReady && !IS_TOUCH))) void make();
      if (ready && settled && time - askedAt < (ctx.software ? 4 : 1) * REMEMBER_SECONDS) start();

      const was = inside;
      passage.update(dt);
      const { way, speed } = passage;
      inside = way >= passage.coveredAt;
      if (was !== inside) {
        island.under(inside);
        room.sleep!(!inside);
      }
      if (into.update(dt) === 1 && settled && !passage.travelling) start();
      const pulled = out.update(dt);
      if (pulled === 1 && way === 1) leave();
      strain += ((way === 1 && !passage.travelling ? pulled : 0) - strain) * (1 - Math.exp(-dt / 0.12));
      if (way === 0 && !passage.travelling && !lit) {
        if (was) island.nearWindow(0);
        return hand();
      }

      if (passage.fades) island.sink(0, inside ? 1 : passage.fade);
      else {
        island.nearWindow(way / DRAWN_AT);
        island.sink(0, smooth(0.22, DRAWN_AT, way));
        const showing = curtain.update(dt, way, speed);
        if (showing && !lit) ctx.setLens(curtain.material);
        else if (lit && !showing) ctx.clearLens(curtain.material);
        lit = showing;
        if (lit) {
          hours.set(island.hour, rainNow(), 0, harmattan());
          const { uUp, uKey } = hours.uniforms;
          const { day } = hours;
          const lamp = room.alight * (1 - 0.8 * day);
          curtain.uniforms.uThrough.value.set(1.0, 0.52, 0.21).multiplyScalar(0.95 * lamp).addScaledVector(uUp.value, 0.35).addScaledVector(uKey.value, 0.12 * day);
          curtain.uniforms.uOn.value.copy(uUp.value).multiplyScalar(0.75).addScaledVector(uKey.value, 0.22 * day);
          curtain.uniforms.uOn.value.x += 0.030 + 0.16 * lamp;
          curtain.uniforms.uOn.value.y += 0.032 + 0.085 * lamp;
          curtain.uniforms.uOn.value.z += 0.045 + 0.04 * lamp;
        }
        // It brushes past twice: over the glass, and off it again.
        const stage = way < 0.32 ? 0 : way < DRAWN_AT ? 1 : way < 0.80 ? 2 : 3;
        if (stage !== brushed && passage.travelling) room.brush();
        brushed = stage;
      }
      passage.cover(passage.fade);
      return hand();
    },
    /** After the island's update, which keeps the time for both. */
    draw(dt: number, state: FrameState): void {
      if (!ready) return;
      // A lantern you blew out stays out, and the window with it.
      island.darken(room.darkened);
      if (!inside) {
        if (passage.travelling) room.catchUp();
        return;
      }
      const settled = passage.way === 1 && !passage.travelling;
      room.setHour(island.hour);
      room.approach(passage.fades ? 1 : smooth(DRAWN_AT, 1, passage.way) - 0.35 * strain);
      const done = room.update(dt, settled ? { ...state, commands: kept } : { ...state, hands: [], commands: [] }) ?? [];
      kept = [];
      skills.push(...done);
    },
    resize(to: ViewportSize): void {
      size = to;
      room.resize(to);
    },
    dispose(): void {
      gone = true;
      ctx.clearLens(curtain.material);
      curtain.dispose();
      passage.dispose();
      // Still being made: it lets itself go when it is done.
      if (ready || !making) room.dispose();
    },
  };

  function hand(): Skill[] {
    const done = skills;
    skills = [];
    return done;
  }
};
export type WayIn = ReturnType<typeof createWayIn>;
