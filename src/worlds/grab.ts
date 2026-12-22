import { Quaternion, Raycaster, Vector2, Vector3, type Object3D, type PerspectiveCamera } from "three";
import { clamp } from "../shared/math";
import { recall, remember } from "../shared/memory";
import type { HandPose } from "../shared/types";
import { createGestures, type GrabMode } from "./gestures";

const SPEED_TAU = 0.09;
/** How long a flick keeps turning before friction wins. */
const FRICTION_TAU = 2.8;
const MAX_SPIN = 12;
/** Small things still get a target this big, as a share of half the screen's height. */
const MIN_REACH = 0.13;
/** Small planets turn no faster under your hand than if they were this big. */
const MIN_TURN_REACH = 0.4;

const MAX_THROW = 70;
/** Click mode: pinching to let go nudges things a little; below these speeds, they stay put. */
const NUDGE_SPIN = 0.8;
const NUDGE_THROW = 5;
/** A thrown rock also sails away from you, so it doesn't just leave the screen. */
const THROW_DEPTH = 0.7;
const DRAG = 0.35;
/** Thrown rocks drift for a while, then find their way back. */
const RETURN_AFTER_SECONDS = 2.5;
const RETURN_RAMP_SECONDS = 4;
const RETURN_STIFFNESS = 0.9;

/** A label under your hand goes away after this long, whether or not you followed it. */
const LABEL_SECONDS = 7;

export interface Grabbable {
  object: Object3D;
  /** Planets turn in place; loose things come with your hand and can be thrown. */
  loose: boolean;
  /** Radius of the solid part, in the object's own units. */
  solid: number;
  /** How far from its middle you can grab it, in the same units. */
  reach: number;
  /** Rings and the like, which count only where you can see them. */
  extra?: Object3D;
  /** It is out of your hands for now: falling into the black hole, or gone. */
  away?: () => boolean;
}

export interface GrabEvents {
  /** Radians a second of the fastest-turning planet, and where it is, -1 to 1. */
  spin: { speed: number; pan: number };
  /** Set on the frame you take hold: the thing's size in cm. */
  grabbed: { size: number; pan: number } | null;
  /** What you are holding. */
  held: Object3D | null;
  /** Set on the frame you let go of something loose: how hard, 0 to 1. */
  thrown: { object: Object3D; force: number; pan: number } | null;
  /** While you hold empty space: how far you pulled it this frame, in screen units. */
  space: { x: number; y: number; seen: boolean } | null;
  /** While both hands pinch: how much to zoom since they closed. */
  zoom: number | null;
  /** A second hand joined in: whatever was moving under the first should stop. */
  interrupted: boolean;
  /** Something is within reach. */
  near: boolean;
  /** Holding a thing, or space itself. */
  holding: "thing" | "space" | null;
}

/**
 * Lets a pinching hand take hold of things. Planets turn like a ball under your
 * fingertips and keep spinning when you let go; rocks can be moved and thrown;
 * pinching where there is nothing takes hold of space itself. Both hands zoom.
 */
export const createGrab = (grabbables: Grabbable[]) => {
  const cursors = [0, 1].map(() => {
    const cursor = document.createElement("div");
    cursor.className = "hand-cursor";
    document.body.appendChild(cursor);
    return cursor;
  });
  const gestures = createGestures();

  const items = grabbables.map((item) => ({
    ...item,
    home: item.object.position.clone(),
    /** Radians a second around the screen's own axes. */
    spin: new Vector3(),
    velocity: new Vector3(),
    freeFor: Infinity,
    // Where it is on the screen, refreshed each frame there is a hand to compare.
    x: 0,
    y: 0,
    distance: 1,
    solidOnScreen: 0,
    reachOnScreen: 0,
  }));
  type Item = (typeof items)[number];

  const at = new Vector3();
  const size = new Vector3();
  const axis = new Vector3();
  const turn = new Quaternion();
  let held: Item | null = null;
  let holdingSpace = false;
  let wasHolding = false;
  const ray = new Raycaster();
  const rayPoint = new Vector2();
  /** What to tell you, until you have done each once, on any visit. */
  const hints: Record<string, string> = { thing: "Pinch to grab", space: "Pinch and drag to move space", zoom: "Pinch with both hands to zoom", drop: "Pinch again to let go" };
  const labelTime: Record<string, number> = {};
  for (const id in hints) if (recall(`hand-${id}`)) hints[id] = "";
  const learn = (id: string): void => {
    if (!hints[id]) return;
    hints[id] = "";
    remember(`hand-${id}`, "1");
  };

  const locate = (item: Item, camera: PerspectiveCamera): void => {
    item.object.getWorldPosition(at).sub(camera.position);
    item.distance = -at.z;
    const scale = (item.object.getWorldScale(size).x * camera.projectionMatrix.elements[5]!) / item.distance;
    item.solidOnScreen = item.solid * scale;
    item.reachOnScreen = Math.max(item.reach * scale, MIN_REACH);
    at.applyMatrix4(camera.projectionMatrix);
    item.x = at.x;
    item.y = at.y;
  };

  /** Whatever is directly under the hand, nearest first; failing that, the closest thing in reach. */
  const pick = (hand: { x: number; y: number }, aspect: number, camera: PerspectiveCamera): Item | null => {
    let under: Item | null = null;
    let beside: Item | null = null;
    let bestShare = 1;
    for (const item of items) {
      if (item.distance <= 0 || item.away?.()) continue;
      const away = Math.hypot((hand.x - item.x) * aspect, hand.y - item.y);
      if (away < item.solidOnScreen && (!under || item.distance < under.distance)) under = item;
      if (away / item.reachOnScreen < bestShare) {
        bestShare = away / item.reachOnScreen;
        beside = item;
      }
    }
    if (under || beside) return under ?? beside;
    ray.setFromCamera(rayPoint.set(hand.x, hand.y), camera);
    return items.find((item) => item.extra && ray.intersectObject(item.extra, false).length > 0) ?? null;
  };

  const rotate = (object: Object3D, x: number, y: number): void => {
    const angle = Math.hypot(x, y);
    if (angle > 0) object.quaternion.premultiply(turn.setFromAxisAngle(axis.set(x / angle, y / angle, 0), angle));
  };

  const drift = (item: Item, dt: number): void => {
    const { object, spin, velocity, home } = item;
    if (item.away?.()) {
      spin.set(0, 0, 0);
      velocity.set(0, 0, 0);
      item.freeFor = Infinity;
      return;
    }
    if (spin.lengthSq() > 1e-6) {
      rotate(object, spin.x * dt, spin.y * dt);
      spin.multiplyScalar(Math.exp(-dt / FRICTION_TAU));
    }
    if (!item.loose || item.freeFor === Infinity) return;
    item.freeFor += dt;
    const pull = clamp((item.freeFor - RETURN_AFTER_SECONDS) / RETURN_RAMP_SECONDS, 0, 1) * RETURN_STIFFNESS;
    velocity.addScaledVector(at.copy(home).sub(object.position), pull * pull * dt);
    velocity.multiplyScalar(Math.exp(-(DRAG + 2 * pull) * dt));
    object.position.addScaledVector(velocity, dt);
    if (pull === RETURN_STIFFNESS && object.position.distanceTo(home) < 0.02) {
      object.position.copy(home);
      velocity.set(0, 0, 0);
      item.freeFor = Infinity;
    }
  };

  return {
    /** What is at a point on the screen, from -1 to 1. */
    at(x: number, y: number, camera: PerspectiveCamera): Object3D | null {
      for (const item of items) locate(item, camera);
      return pick({ x, y }, window.innerWidth / window.innerHeight, camera)?.object ?? null;
    },

    update(
      dt: number, camera: PerspectiveCamera, poses: ReadonlyArray<HandPose | null>, mode: GrabMode, pointer: boolean,
    ): GrabEvents {
      const aspect = window.innerWidth / window.innerHeight;
      const { hands, hand, active, holding, carrying, interrupted, zoom } = gestures.update(dt, poses, aspect, mode);
      const events: GrabEvents = {
        spin: { speed: 0, pan: 0 }, grabbed: null, thrown: null, space: null, zoom, interrupted,
        near: false, holding: null, held: null,
      };
      const { stepX, stepY } = hand ?? { stepX: 0, stepY: 0 };
      let near: Item | null = null;

      if (hand) {
        for (const item of items) locate(item, camera);
        near = held ?? (holdingSpace ? null : pick(hand, aspect, camera));
      }
      if (interrupted && held) {
        held.spin.set(0, 0, 0);
        held.velocity.set(0, 0, 0);
      }
      const wasHeld = held;

      // What you hold is decided as your fingers close, not by what you pass over later.
      if (!holding) {
        if (held && mode === "click") {
          if (held.spin.length() < NUDGE_SPIN) held.spin.set(0, 0, 0);
          if (held.velocity.length() < NUDGE_THROW) held.velocity.set(0, 0, 0);
        }
        if (wasHolding && mode === "click") learn("drop");
        held = null;
        holdingSpace = false;
      } else if (!wasHolding) {
        held = near;
        holdingSpace = near === null;
      }
      wasHolding = holding;
      if (holdingSpace) events.space = { x: stepX, y: stepY, seen: hand!.seen };

      if (held && held !== wasHeld) {
        held.spin.set(0, 0, 0);
        held.velocity.set(0, 0, 0);
        events.grabbed = { size: held.object.getWorldScale(size).x * held.solid, pan: held.x };
      }
      if (wasHeld?.loose && !held) {
        const force = clamp(wasHeld.velocity.length() / MAX_THROW, 0, 1);
        wasHeld.velocity.z = -wasHeld.velocity.length() * THROW_DEPTH;
        wasHeld.freeFor = 0;
        events.thrown = { object: wasHeld.object, force, pan: wasHeld.x };
      }

      if (held && dt > 0) {
        const { object, spin, velocity } = held;
        // How much of its last speed to keep. If the hand blurred out mid-flick, all of it.
        const fresh = hand!.seen ? 1 - Math.exp(-dt / SPEED_TAU) : 0;
        // Pushing right turns the near side right; pushing up rolls it up.
        const turnReach = Math.max(held.reachOnScreen, MIN_TURN_REACH);
        const turnX = -stepY / turnReach;
        const turnY = (stepX * aspect) / turnReach;
        rotate(object, turnX, turnY);
        spin.lerp(at.set(turnX / dt, turnY / dt, 0).clampLength(0, MAX_SPIN), fresh);
        if (held.loose) {
          const parentScale = object.parent!.getWorldScale(size).x;
          const reachX = held.distance / camera.projectionMatrix.elements[0]! / parentScale;
          const reachY = held.distance / camera.projectionMatrix.elements[5]! / parentScale;
          object.position.x += stepX * reachX;
          object.position.y += stepY * reachY;
          velocity.lerp(at.set((stepX * reachX) / dt, (stepY * reachY) / dt, 0).clampLength(0, MAX_THROW), fresh);
        }
      }

      for (const item of items) {
        if (item !== held) drift(item, dt);
        const speed = item.spin.length();
        if (!item.loose && speed > events.spin.speed) events.spin = { speed, pan: item.x };
      }

      events.near = near !== null;
      events.held = held?.object ?? null;
      events.holding = held ? "thing" : holdingSpace ? "space" : null;
      if (!pointer) {
        if (held) learn("thing");
        if (holdingSpace) learn("space");
        if (zoom !== null && Math.abs(zoom - 1) > 0.1) learn("zoom");
      }
      cursors.forEach((cursor, i) => {
        const at = pointer ? null : hands[i];
        const pointing = i === active && hand !== null;
        cursor.classList.toggle("visible", !!at);
        cursor.classList.toggle("near", pointing && near !== null && !held);
        cursor.classList.toggle("holding", !!at?.pinching);
        cursor.classList.toggle("carrying", i === active && carrying);
        if (at) {
          cursor.style.translate = `${((at.x + 1) / 2) * window.innerWidth}px ${((1 - at.y) / 2) * window.innerHeight}px`;
        }
        const id = i !== active ? "zoom" : carrying ? "drop" : near ? "thing" : "space";
        if (at && hints[id]) labelTime[id] = (labelTime[id] ?? 0) + dt;
        const hint = (labelTime[id] ?? 0) < LABEL_SECONDS ? hints[id]! : "";
        if (cursor.dataset.hint !== hint) cursor.dataset.hint = hint;
      });

      return events;
    },

    dispose(): void {
      for (const cursor of cursors) cursor.remove();
    },
  };
};
