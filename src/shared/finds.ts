import { recall, remember } from "./memory";

/** The secrets, and everything that remembers them. Never listed anywhere but on Ajoke's wall, as drawings. */
export const SECRETS = ["danfo", "moon-goat", "island-goat", "thief", "coconut-crab", "room-goat", "washing", "sea-danfo", "sandal", "nepa", "peekaboo", "dizzy", "shutters", "jupiter", "pluto"] as const;
export type Secret = (typeof SECRETS)[number];

const KEPT_AS = "finds";
const known = new Set<Secret>((recall(KEPT_AS) ?? "").split(",").filter((name): name is Secret => (SECRETS as readonly string[]).includes(name)));

export const hasFound = (secret: Secret): boolean => known.has(secret);
/** True the first time. */
export const find = (secret: Secret): boolean => {
  if (known.has(secret)) return false;
  known.add(secret);
  remember(KEPT_AS, [...known].join(","));
  return true;
};
/** He has been seen somewhere, wherever it was. */
export const metGoat = (): boolean => hasFound("moon-goat") || hasFound("island-goat") || hasFound("room-goat");
