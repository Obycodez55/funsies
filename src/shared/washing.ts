import { recall, remember } from "./memory";

/** What became of the washing in the last shower: outside it hangs on the line, and in the house it is wherever it ended up. */

/** Along the line from the house: from where, how wide, how long, and in what colour. */
export const CLOTHS = [
  [0.10, 0.17, 1.15, 0xd8d2c4],
  [0.31, 0.10, 0.75, 0xb8452f],
  [0.45, 0.15, 1.0, 0x3d7f8c],
  [0.64, 0.09, 0.62, 0xd9a441],
  [0.77, 0.13, 0.95, 0xe6dfd0],
] as const;

/** Still out there, brought in dry, or brought in too late. */
export type Fate = "out" | "dry" | "wet";
const KEPT_AS = "washing";
/** After this long it has all been put away. */
const LASTS_MS = 25 * 60_000;

export const keepWashing = (fates: Fate[]): void => remember(KEPT_AS, `${fates.join(",")}|${Date.now()}`);

export const washingNow = (): Fate[] => {
  const [fates = "", when = "0"] = (recall(KEPT_AS) ?? "").split("|");
  const all = fates.split(",");
  const fresh = Date.now() - Number(when) < LASTS_MS;
  return CLOTHS.map((_, i) => (fresh && (all[i] === "dry" || all[i] === "wet") ? all[i] : "out"));
};
