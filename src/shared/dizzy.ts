/** Spin the Earth hard enough in space, and whoever lives on it feels it. */

/** Slower than this, in radians a second, is only turning it to look. */
const HARD = 2.6;
/** Two or three hard flicks, one after another. */
const ENOUGH = 2.5;
/** It wears off, if you take your time coming down. */
const LASTS_MS = 180_000;

let turned = 0;
let spunAt = -Infinity;

/** Earth has turned this far in so many seconds. */
export const spun = (angle: number, seconds: number): void => {
  // More than this at once was put there, not spun.
  if (seconds <= 0 || angle > 1.5 || angle / seconds < HARD) return;
  if (performance.now() - spunAt > LASTS_MS) turned = 0;
  turned += angle;
  spunAt = performance.now();
};
/** Whether they are still reeling. Only true once for each time. */
export const takeDizzy = (): boolean => {
  const dizzy = turned > ENOUGH && performance.now() - spunAt < LASTS_MS;
  turned = 0;
  return dizzy;
};
