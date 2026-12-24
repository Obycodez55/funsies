import { clamp } from "../shared/math";

/** How quickly it gets going, or turns round if you change your mind. */
const TURN_TAU = 0.28;
const FADE_SECONDS = 1.4;

/**
 * The way from one place to another. It carries you along by itself, can be
 * turned round at any point, and swaps the scenes at `coveredAt`, when nothing
 * can be seen. For people who prefer less motion it is only a fade through dark.
 */
export const createPassage = (seconds: number, coveredAt: number) => {
  const fades = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dark = document.createElement("div");
  dark.className = "passage-dark";
  document.body.appendChild(dark);
  let way = 0;
  let speed = 0;
  let heading = 0;

  return {
    fades,
    coveredAt: fades ? 0.5 : coveredAt,
    /** 0 at the start, 1 when you are through. */
    get way(): number {
      return way;
    },
    /** 1 at full speed inwards, -1 outwards. */
    get speed(): number {
      return speed;
    },
    /** You are through, or on your way there. */
    get bound(): boolean {
      return heading > 0 || (heading === 0 && way === 1);
    },
    get travelling(): boolean {
      return heading !== 0;
    },
    get fade(): number {
      return fades ? 1 - Math.abs(way * 2 - 1) : 0;
    },
    go(direction: 1 | -1): void {
      if (direction === 1 ? way < 1 : way > 0) heading = direction;
    },
    /** Be this far along already, at rest. */
    jump(to: number): void {
      way = to;
      heading = speed = 0;
    },
    update(dt: number): void {
      if (heading === 0) return;
      speed += (heading - speed) * (1 - Math.exp(-dt / TURN_TAU));
      way = clamp(way + (speed * dt) / (fades ? FADE_SECONDS : seconds), 0, 1);
      if ((heading > 0 && way === 1) || (heading < 0 && way === 0)) heading = speed = 0;
    },
    cover(amount: number): void {
      dark.style.opacity = String(clamp(amount * 1.15, 0, 1));
    },
    dispose(): void {
      dark.remove();
    },
  };
};
