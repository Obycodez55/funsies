import { Vector3, type Matrix4 } from "three";
import { clamp } from "../shared/math";
import { WIDE } from "./sea-land";

/** The danfo still runs. They line up beside it, climb in by the window at its door, and the biggest hangs out of it. */

/** Out through the window, in the danfo's own space. We see it from this side. */
const DOOR = new Vector3(-3.85, 3.25, -WIDE / 2 - 1.3);
const INSIDE = new Vector3(-3.75, 3.25, -1.0);
/** The driver first. x, z, and how far each turns to look out at you. */
const SEATS: ReadonlyArray<readonly [number, number, number]> = [
  [3.35, -1.3, 0.05], [1.85, -1.4, 0.3], [0.55, -1.4, 0.15], [-0.8, -1.4, 0.35], [-1.95, -1.4, 0.1],
  [1.2, 0.3, 0.2], [-1.3, 0.3, 0.2], [-3.2, -0.2, 0.3], [3.3, 0.5, 0.3],
];
const GAP = 1.35;
/** Seconds before the first gets in, at most, and between one and the next. */
const WAITS = 6;
const APART = 0.55;
const RIDES = 16;

type Step = "queue" | "door" | "inside" | "seat" | "out";
interface Rider {
  /** Which fish. */
  of: number;
  /** Its place in the line, and its seat. Past the last seat is the door. */
  seat: number;
  step: Step;
  since: number;
}

export const createBus = (place: Matrix4) => {
  const unplace = place.clone().invert();
  let riders: Rider[] = [];
  let since = 0;
  let boarded = 0;
  let next = 0;
  let full = 0;
  let leaving = false;
  let event: "aboard" | "off" | null = null;
  const local = new Vector3();
  const conductor = ({ seat }: Rider): boolean => seat === SEATS.length;

  return {
    get running(): boolean {
      return riders.length > 0;
    },
    get full(): boolean {
      return full > 0 && !leaving;
    },
    take(): "aboard" | "off" | null {
      const was = event;
      event = null;
      return was;
    },
    /** All aboard: the smallest that fit, and the biggest for the door. */
    call(sizes: number[]): void {
      const order = sizes.map((size, i) => ({ size, i })).sort((a, b) => a.size - b.size);
      riders = [...order.slice(0, SEATS.length), order[order.length - 1]!].map(({ i }, seat) => ({ of: i, seat, step: "queue", since: 0 }));
      since = boarded = next = full = 0;
      leaving = false;
    },
    /** Everybody out, or `now`: every fish for itself. */
    empty(now = false): void {
      if (now) riders = [];
      else if (!leaving && riders.length) {
        leaving = true;
        next = 0;
        event = "off";
      }
    },
    drop(of: number): void {
      riders = riders.filter((rider) => rider.of !== of);
    },
    update(dt: number): void {
      if (!riders.length) return;
      since += dt;
      next -= dt;
      if (leaving) {
        if (next > 0) return;
        const last = [...riders].reverse().find(({ step }) => step !== "out");
        if (last) Object.assign(last, { step: last.step === "seat" && !conductor(last) ? "inside" : "out", since: 0 });
        next = 0.28;
        return;
      }
      if (boarded < riders.length) {
        const first = riders[boarded]!;
        if (next <= 0 && first.step === "queue" && (first.since > 0.4 || since > WAITS)) {
          first.step = "door";
          first.since = 0;
          boarded++;
          next = APART;
        }
        return;
      }
      if (full === 0 && !riders.every(({ step }) => step === "seat")) return;
      if (full === 0) event = "aboard";
      full += dt;
      if (full > RIDES) this.empty();
    },
    /**
     * Where that fish should be and which way it should look, or null if it has nothing to do with the danfo.
     * `hold` is how firmly it is kept there.
     */
    guide(of: number, at: Vector3, time: number, dt: number, to: Vector3, facing: Vector3): { hold: number } | null {
      const n = riders.findIndex((rider) => rider.of === of);
      if (n < 0) return null;
      const rider = riders[n]!;
      local.copy(at).applyMatrix4(unplace);
      const hangs = conductor(rider);
      let hold = 0;
      if (rider.step === "queue") {
        // Down through the open water over the door, one behind the other, shuffling up as the line gets shorter.
        const k = Math.max(n - boarded, 0);
        to.set(DOOR.x + 0.3 + k * GAP * 0.62, DOOR.y + 1.6 + k * GAP * 0.72 + 0.10 * Math.sin(time * 2.1 + n * 1.7), DOOR.z - 0.4 + 0.10 * Math.sin(n * 2.4));
        facing.set(-0.8, -0.45, 0);
        if (local.distanceTo(to) < 1.1) rider.since += dt;
        hold = 0.5;
      } else if (rider.step === "door") {
        to.copy(DOOR);
        facing.set(0, 0, 1);
        if (local.distanceTo(to) < 0.7) rider.step = hangs ? "seat" : leaving ? "out" : "inside";
      } else if (rider.step === "inside") {
        to.copy(INSIDE);
        facing.set(0, 0, leaving ? -1 : 1);
        if (Math.abs(local.x - to.x) < 0.6 && Math.abs(local.z - to.z) < 0.6) rider.step = leaving ? "out" : "seat";
        hold = 0.4;
      } else if (rider.step === "out") {
        rider.since += dt;
        to.copy(DOOR).add(facing.set(-1, 1.5, -2.5));
        facing.set(0, 0.2, -1);
        if (local.distanceTo(to) < 1.4 || rider.since > 2.5) {
          riders.splice(n, 1);
          return null;
        }
      } else if (hangs) {
        // Half out of the door, leaning into the wind.
        const swing = Math.sin(time * 2.6);
        to.set(DOOR.x - 0.5 + 0.15 * swing, DOOR.y + 0.45 + 0.16 * Math.sin(time * 5.2), -WIDE / 2 - 0.9);
        facing.set(1, 0.45 + 0.25 * swing, -0.15);
        hold = 1;
      } else {
        const [x, z, turn] = SEATS[rider.seat]!;
        // The road is no better down here.
        to.set(x, 3.18 + 0.09 * Math.sin(time * 5.2 + x * 0.4) * clamp(full, 0, 1), z);
        facing.set(Math.cos(turn), 0, -Math.sin(turn));
        hold = 1;
      }
      to.applyMatrix4(place);
      facing.transformDirection(place);
      return { hold };
    },
  };
};
