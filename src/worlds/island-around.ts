import { Vector3 } from "three";
import { clamp, lerp, smooth } from "../shared/math";
import { HOME_FOCUS, SEA_Y, type Around } from "./fall-path";
import { HOUSE_AT, land } from "./island-land";

/** How close you may come, as zoom. */
const CLOSEST = 6;
const LOWEST = -0.03;
const HIGHEST = 0.95;
/** The hill stands in the way from behind, so you rise a little as you go round. */
const OVER_THE_HILL = 0.15;
/** Behind the hill you circle the hill instead, so the house isn't all you go round. */
const BEHIND = new Vector3(-9, 2.2, -24);
const FOLLOW_TAU = 0.16;
/** You can look closely at anything on the island or just off it. */
const ROOM = { left: -34, right: 30, back: -66, front: 4 };

/** How low your eyes may come over the land: above your own height, and clear of the trees and the roof. */
export const floorAt = (x: number, z: number): number => {
  const ground = land(x, z);
  if (ground < 0) return -Infinity;
  const roof = 5.2 * (1 - smooth(3.4, 7, Math.hypot(x - HOUSE_AT.x, z - HOUSE_AT.z)));
  return SEA_Y + ground + 1.3 + Math.max(roof, 3.6 * smooth(1.6, 4, ground));
};

/** What you circle, from that side. */
const middleFrom = (turn: number, to: Vector3): Vector3 => to.copy(HOME_FOCUS).addScaledVector(BEHIND, 0.5 - 0.5 * Math.cos(turn));

/** Moving round the island and coming closer, smoothly, however you ask. */
export const createAround = () => {
  const now = { focus: HOME_FOCUS.clone(), turn: 0, lift: 0, zoom: 1 };
  const wanted = { focus: HOME_FOCUS.clone(), turn: 0, lift: 0, zoom: 1 };
  /** What the rig gets, with the rise over the hill in it. */
  const seen: Around = { focus: now.focus, turn: 0, lift: 0, zoom: 1 };
  let restless = 0;
  const [middle, before] = [new Vector3(), new Vector3()];

  const comeCloser = (to: number, toward: Vector3 | null): void => {
    const zoom = clamp(to, 1, CLOSEST);
    const by = zoom / wanted.zoom;
    if (by > 1 && toward) {
      // Whatever is under your hand stays under it.
      wanted.focus.sub(toward).divideScalar(by).add(toward);
      wanted.focus.set(clamp(wanted.focus.x, ROOM.left, ROOM.right), Math.max(wanted.focus.y, SEA_Y + 0.5), clamp(wanted.focus.z, ROOM.back, ROOM.front));
    } else if (by < 1) wanted.focus.lerp(middleFrom(wanted.turn, middle), 1 - (zoom - 1) / (wanted.zoom - 1));
    wanted.zoom = zoom;
  };

  return {
    seen,
    get zoom(): number {
      return wanted.zoom;
    },
    get moving(): boolean {
      return restless > 0.001;
    },
    /** Round to the right or left, and up or down, in radians. */
    swing(turn: number, lift = 0): void {
      middleFrom(wanted.turn, before);
      wanted.turn += turn;
      // Once you have come close to something, it stays in the middle.
      if (wanted.zoom < 1.25) wanted.focus.add(middleFrom(wanted.turn, middle).sub(before));
      wanted.lift = clamp(wanted.lift + lift, LOWEST, HIGHEST);
    },
    comeCloser,
    /** Goes to look at something, the short way round. */
    visit(at: Vector3, turn: number, lift: number, zoom: number): void {
      wanted.turn = turn + Math.PI * 2 * Math.round((now.turn - turn) / (Math.PI * 2));
      wanted.lift = lift;
      wanted.zoom = zoom;
      wanted.focus.copy(at);
    },
    home(): void {
      wanted.focus.copy(HOME_FOCUS);
      wanted.zoom = 1;
      wanted.lift = 0;
      // The short way back.
      wanted.turn = Math.round(now.turn / (Math.PI * 2)) * Math.PI * 2;
    },
    /** Where you are looking from, or on your way to. */
    get wanted(): Readonly<Around> {
      return wanted;
    },
    /** Remembers where you are looking from. Call what it gives you to go back there. */
    keep(): () => void {
      const { focus, turn, lift, zoom } = { ...wanted, focus: wanted.focus.clone() };
      return () => {
        wanted.focus.copy(focus);
        Object.assign(wanted, { turn, lift, zoom });
      };
    },
    /** At once, while nobody is looking. */
    reset(): void {
      for (const at of [now, wanted]) {
        at.focus.copy(HOME_FOCUS);
        at.turn = at.lift = 0;
        at.zoom = 1;
      }
    },
    update(dt: number): void {
      const k = 1 - Math.exp(-dt / FOLLOW_TAU);
      const was = now.turn + now.lift + Math.log(now.zoom);
      now.turn = lerp(now.turn, wanted.turn, k);
      now.lift = lerp(now.lift, wanted.lift, k);
      now.zoom = Math.exp(lerp(Math.log(now.zoom), Math.log(wanted.zoom), k));
      now.focus.lerp(wanted.focus, k);
      restless = Math.abs(now.turn + now.lift + Math.log(now.zoom) - was) + now.focus.distanceTo(wanted.focus) * 0.02;
      // Swinging back on the way out goes the short way too.
      seen.turn = now.turn - Math.round(now.turn / (Math.PI * 2)) * Math.PI * 2;
      seen.lift = clamp(now.lift + OVER_THE_HILL * (0.5 - 0.5 * Math.cos(now.turn)) / now.zoom, LOWEST, HIGHEST);
      seen.zoom = now.zoom;
    },
  };
};
