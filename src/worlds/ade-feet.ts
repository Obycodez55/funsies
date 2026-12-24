import { clamp, smooth } from "../shared/math";
import type { Ade } from "./ade";
import { inTheWay } from "./room-spots";

export type Stance = "sit" | "kneel" | "stand";
type Arms = Ade["base"]["arms"];
/** One thing on the way: walk somewhere, turn to face something, get up or down, or stop to do something. */
export type Step = ({ go: readonly [number, number]; pace?: number; backwards?: boolean } | { face: number } | { as: Stance; at?: readonly [number, number] | undefined } | { wait: number })
  & { arms?: Arms; run?: () => void; during?: (k: number) => void };

const PACE = 15;
/** The same direction, as near as can be to the way he already faces. */
const nearest = (to: number, from: number): number => to + Math.round((from - to) / 6.28319) * 6.28319;

/** Getting about the room on foot. Whoever it is does each step in turn, and nothing else until they are done. */
export const createFeet = (child: Ade, at: readonly [number, number], stance: Stance, facing = 0) => {
  const { base, scale, root } = child;
  /** Whoever else is about. */
  let others: (() => { x: number; z: number; r: number }) | null = null;
  const queue: Step[] = [];
  let then: (() => void) | null = null;
  let t = 0;
  let from: readonly [number, number] = at;
  let busy = false;
  const put = (where: readonly [number, number], how: Stance, turn = 0): void => {
    root.position.x = where[0];
    root.position.z = where[1];
    base.turn = turn;
    base.stand = how === "stand" ? 1 : 0;
    base.kneel = how === "kneel" ? 1 : 0;
    base.stride = 0;
    base.arms = "swing";
    child.settle();
  };
  put(at, stance, facing);
  return {
    child,
    set avoid(who: () => { x: number; z: number; r: number }) {
      others = who;
    },
    get busy(): boolean {
      return busy;
    },
    get stance(): Stance {
      return base.stand ? "stand" : base.kneel ? "kneel" : "sit";
    },
    /** There at once, before anyone is looking. */
    put(where: readonly [number, number], how: Stance, turn = 0): void {
      queue.length = 0;
      then = null;
      busy = false;
      put(where, how, turn);
    },
    plan(steps: Step[], after: (() => void) | null = null): void {
      queue.push(...steps);
      then = after;
      busy = true;
      t = 0;
      from = [root.position.x, root.position.z];
      if (child.act !== "walk") child.start("walk");
    },
    update(dt: number): void {
      if (!busy) return;
      const step = queue[0];
      let done = !step;
      const first = t === 0;
      t += dt;
      if (step && child.act !== "walk") child.start("walk");
      if (step && first) {
        base.arms = step.arms ?? base.arms;
        step.run?.();
      }
      if (step && "go" in step) {
        const [dx, dz] = [step.go[0] - root.position.x, step.go[1] - root.position.z];
        const far = Math.hypot(dx, dz);
        const pace = (step.pace ?? PACE) * scale;
        if (far < Math.max(pace * dt, 0.08)) {
          [root.position.x, root.position.z] = step.go;
          done = true;
        } else {
          // Round whatever is in the way, unless that is where they are going.
          let [wx, wz] = [dx / far, dz / far];
          for (const { x, z, r } of others ? [...inTheWay, others()] : inTheWay) {
            const [ox, oz] = [x - root.position.x, z - root.position.z];
            const off = Math.hypot(ox, oz);
            if (off > r + 5 || Math.hypot(x - step.go[0], z - step.go[1]) < r * 0.9) continue;
            const ahead = (ox * dx + oz * dz) / far;
            if (ahead < 0 || ahead > far + r) continue;
            const side = (ox * dz - oz * dx) / far;
            const clear = Math.abs(side);
            if (clear > r) continue;
            const turn = (side > 0 ? 1 : -1) * smooth(r + 5, r * 0.85, off) * smooth(r, r * 0.55, clear) * 2.2;
            wx -= (dz / far) * turn;
            wz += (dx / far) * turn;
          }
          const whole = Math.hypot(wx, wz) || 1;
          [wx, wz] = [wx / whole, wz / whole];
          const way = nearest(Math.atan2(wx, wz) + (step.backwards ? Math.PI : 0), base.turn);
          const off = way - base.turn;
          base.turn += clamp(off, -dt * 7, dt * 7);
          // Slower until he is facing where he is going.
          const move = Math.min(pace * dt * clamp(1.25 - Math.abs(off), 0.12, 1) * smooth(0, 0.25, t), far);
          root.position.x += wx * move;
          root.position.z += wz * move;
          base.phase += (move * 0.62) / scale;
          base.stride += (Math.min(pace / PACE / scale, 1.6) - base.stride) * (1 - Math.exp(-dt * 9));
        }
      } else base.stride *= Math.exp(-dt * 9);
      if (step && "face" in step) {
        const off = nearest(step.face, base.turn) - base.turn;
        base.turn += clamp(off, -dt * 5, dt * 5);
        base.phase += Math.abs(off) > 0.05 ? dt * 7 : 0;
        if (Math.abs(off) > 0.05) base.stride = Math.max(base.stride, 0.35);
        done = Math.abs(off) < 0.01;
      }
      if (step && "as" in step) {
        base.stand = step.as === "stand" ? 1 : 0;
        base.kneel = step.as === "kneel" ? 1 : 0;
        const k = smooth(0, 0.5, t);
        if (step.at) {
          root.position.x = from[0] + (step.at[0] - from[0]) * k;
          root.position.z = from[1] + (step.at[1] - from[1]) * k;
        }
        done = t > 0.62;
      }
      if (step && "wait" in step) {
        done = t >= step.wait;
      }
      if (step?.during) {
        const whole = "go" in step ? Math.hypot(step.go[0] - from[0], step.go[1] - from[1]) : 0;
        const k = "wait" in step ? t / Math.max(step.wait, 0.001) : "go" in step ? Math.hypot(root.position.x - from[0], root.position.z - from[1]) / Math.max(whole, 0.01) : t;
        step.during(done ? 1 : Math.min(k, 1));
      }
      if (!done) return;
      queue.shift();
      t = 0;
      from = [root.position.x, root.position.z];
      if (queue.length) return;
      busy = false;
      base.stride = 0;
      base.arms = "swing";
      child.rest();
      const next = then;
      then = null;
      next?.();
    },
  };
};
export type Feet = ReturnType<typeof createFeet>;
