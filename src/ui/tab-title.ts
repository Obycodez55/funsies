import { TITLES, type Where } from "../shared/places";

/** What the tab says to itself while you are looking at another one. */

const LINES: Record<string, readonly string[]> = {
  "": ["Still spinning…", "It's very quiet out here", "Something just beeped its horn"],
  "island-": ["The tide is coming in", "Someone is at the window", "Something is eating the roof"],
  "sea-": ["Something is holding your place", "It has eight arms", "It's wearing your hat now"],
  "room-": ["Where did you go?", "Are you hiding?", "Found you. No. That's the curtain."],
};
/** Seconds after you leave that each one comes. */
const COMES = [2, 25, 90];

/** `place` is the name of wherever you are, or null when it should keep its thoughts to itself. */
export const createTabTitle = (place: () => string | null) => {
  let plain = document.title;
  let timers: number[] = [];
  const change = (): void => {
    timers.forEach((timer) => window.clearTimeout(timer));
    timers = [];
    document.title = plain;
    const where = document.hidden ? place() : null;
    if (where === null) return;
    timers = (LINES[where] ?? []).map((line, i) => window.setTimeout(() => (document.title = line), COMES[i]! * 1000));
  };
  document.addEventListener("visibilitychange", change);
  return {
    /** Name the tab after where you are, or are on your way to. */
    follow(at: Where): void {
      if (TITLES[at] === plain) return;
      plain = TITLES[at];
      if (!document.hidden) document.title = plain;
    },
    destroy(): void {
      document.removeEventListener("visibilitychange", change);
      timers.forEach((timer) => window.clearTimeout(timer));
      document.title = plain;
    },
  };
};
