import { recall, remember } from "./memory";

/** One of the planets Ade made is missing: with the octopus, then with you, then back on its string. */
type Whereabouts = "sea" | "yours" | "hung";
const KEPT_AS = "jupiter";
const kept = recall(KEPT_AS);
let where: Whereabouts = kept === "yours" || kept === "hung" ? kept : "sea";

export const jupiter = (): Whereabouts => where;
export const moveJupiter = (to: Whereabouts): void => {
  where = to;
  remember(KEPT_AS, to);
};

/** How he painted it, from the top down: how much of the way each stripe goes, and its colour. */
export const STRIPES = [[0.16, 0x9c5f38], [0.30, 0xe6c79a], [0.42, 0xb5622e], [0.55, 0xf0d9b0], [0.66, 0xa8502a], [0.82, 0xe0b27c], [1, 0x8f5a3a]] as const;
export const SPOT = 0xb52f1c;
