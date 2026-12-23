import type { HandPose } from "../shared/types";

/** Camera readings arrive 30 times a second; glide between them. */
const FOLLOW_TAU = 0.05;
/** A hand that vanishes mid-pinch may come back still pinching for this long. */
const TRUST_SECONDS = 1;
/** Hands wobble; ignore this much change in the gap between them before zooming. */
const ZOOM_SLACK = 0.07;
const ZOOM_STRENGTH = 1.3;
const MIN_GAP = 0.15;
/** Click mode: fingers must have been open this long for a pinch to count as a new one. */
const REOPEN_SECONDS = 0.12;
/** Opening your fingers shifts the point between them; ignore movement meanwhile. */
const OPENING_SECONDS = 0.15;
/** Click mode: how long something stays picked up after the camera loses your hand. */
const LOST_SECONDS = 1.5;

/**
 * "hold" keeps something only while you pinch. "click" picks it up with one
 * pinch, leaves your hand free to open and move it, and drops it with the next.
 */
export type GrabMode = "hold" | "click";

interface Point {
  x: number;
  y: number;
}

export interface Gestures {
  /** Where each hand is on the screen, smoothed. */
  hands: Array<(Point & { pinching: boolean }) | null>;
  /** The one hand that may point at and hold things. Null while zooming. */
  hand: (Point & { stepX: number; stepY: number; seen: boolean }) | null;
  /** Which of `hands` that is. */
  active: number;
  holding: boolean;
  /** Holding with an open hand, in click mode. */
  carrying: boolean;
  /** Set when a second hand joined, or a carrying hand left: drop what was held, without throwing it. */
  interrupted: boolean;
  /** While both hands pinch: zoom since they closed, 1 for none. */
  zoom: number | null;
  /** And where the two are between them, and how far that has moved. */
  middle: (Point & { stepX: number; stepY: number }) | null;
}

/**
 * Decides what your hands mean, so that only one thing can happen at a time.
 * One hand pinching holds something; both pinching zooms. After a zoom, both
 * have to open before either can take hold again, so letting go one hand at a
 * time doesn't drag anything.
 */
export const createGestures = () => {
  const slots = [0, 1].map(() => ({
    point: null as Point | null,
    stepX: 0,
    stepY: 0,
    pinching: false,
    began: false,
    /** Seen open lately. A hand that arrives closed is resting, not pinching. */
    trust: 0,
    openFor: Infinity,
    arrived: false,
    last: { x: 0, y: 0 } as Point,
  }));
  // "dropped" and "spent" both wait for every hand to open; only the first can still become a zoom.
  let mode: "free" | "one" | "zoom" | "dropped" | "spent" = "free";
  let lostFor = 0;
  let active = 0;
  let startGap = 1;

  const gap = (aspect: number): number => {
    const [a, b] = [slots[0]!.point!, slots[1]!.point!];
    return Math.max(Math.hypot((a.x - b.x) * aspect, a.y - b.y), MIN_GAP);
  };

  return {
    update(dt: number, poses: ReadonlyArray<HandPose | null>, aspect: number, grabMode: GrabMode): Gestures {
      const click = grabMode === "click";
      const ease = 1 - Math.exp(-dt / FOLLOW_TAU);
      slots.forEach((slot, i) => {
        const pose = poses[i] ?? null;
        const was = slot.pinching;
        slot.stepX = slot.stepY = 0;
        slot.trust = pose && (!pose.pinching || was) ? TRUST_SECONDS : slot.trust - dt;
        slot.pinching = pose !== null && pose.pinching && (was || slot.trust > 0);
        slot.began = slot.pinching && !was && (!click || slot.openFor > REOPEN_SECONDS);
        if (slot.pinching || (!pose && was)) slot.openFor = 0;
        else if (pose) slot.openFor += dt;
        slot.arrived = pose !== null && slot.point === null;
        if (!pose) {
          slot.point = null;
          return;
        }
        slot.point ??= { x: pose.x, y: pose.y };
        slot.stepX = (pose.x - slot.point.x) * ease;
        slot.stepY = (pose.y - slot.point.y) * ease;
        slot.point.x += slot.stepX;
        slot.point.y += slot.stepY;
        slot.last = { ...slot.point };
      });

      const [first, second] = [slots[0]!, slots[1]!];
      const both = first.pinching && second.pinching;
      const none = !first.pinching && !second.pinching;
      let interrupted = false;

      if (mode === "zoom" && !both) mode = "spent";
      if (mode === "one" && !click && !slots[active]!.pinching) mode = "spent";
      if (mode === "one" && click && !both) {
        const other = 1 - active;
        lostFor = slots[active]!.point ? 0 : lostFor + dt;
        // A hand that drops out of view may come back as the other one.
        if (lostFor > 0 && slots[other]!.arrived) active = other;
        else if (lostFor > LOST_SECONDS) {
          interrupted = true;
          mode = "spent";
        } else if (slots[active]!.began) mode = "dropped";
      }
      if ((mode === "spent" || mode === "dropped") && none) mode = "free";
      if ((mode === "free" || mode === "one" || mode === "dropped") && both) {
        interrupted = mode === "one";
        mode = "zoom";
        startGap = gap(aspect);
      } else if (mode === "free") {
        const starting = slots.findIndex((slot) => slot.began);
        if (starting >= 0) {
          mode = "one";
          active = starting;
          lostFor = 0;
        } else if (!slots[active]!.point) {
          active = slots[0]!.point ? 0 : 1;
        }
      }

      let zoom: number | null = null;
      if (mode === "zoom") {
        const change = Math.log(gap(aspect) / startGap);
        zoom = Math.exp(Math.sign(change) * Math.max(Math.abs(change) - ZOOM_SLACK, 0) * ZOOM_STRENGTH);
      }

      const slot = slots[active]!;
      const carrying = mode === "one" && !slot.pinching;
      const point = slot.point ?? (carrying ? slot.last : null);
      const still = slot.point === null || (carrying && slot.openFor < OPENING_SECONDS);
      const usable = point && mode !== "zoom" && mode !== "spent";
      return {
        hands: slots.map((s) => s.point && { ...s.point, pinching: s.pinching }),
        hand: usable
          ? {
              ...point,
              stepX: still ? 0 : slot.stepX,
              stepY: still ? 0 : slot.stepY,
              seen: poses[active]?.seen ?? false,
            }
          : null,
        active,
        holding: mode === "one",
        carrying,
        interrupted,
        zoom,
        middle: mode === "zoom" ? {
          x: (first.point!.x + second.point!.x) / 2, y: (first.point!.y + second.point!.y) / 2,
          stepX: (first.stepX + second.stepX) / 2, stepY: (first.stepY + second.stepY) / 2,
        } : null,
      };
    },
  };
};
