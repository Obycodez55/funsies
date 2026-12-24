import { FIRST_DAY, realHour } from "../shared/clock";
import { isDeep, prayerAt, PRAYERS } from "./room-prayer";
import { hasFound } from "../shared/finds";
import type { SisterStart } from "./sister";

/** What you find when you look in. */
export type VisitName = "quran" | "teach" | "pray" | "asleep" | "tent" | "away" | "clap" | "draw" | "story";
export interface Visit {
  name: VisitName;
  ade: "praying" | "reading" | "teaching" | "book" | "drum" | "idle" | "asleep" | "abed";
  sister: SisterStart;
  /** Washing hung across the room. */
  washing: boolean;
  /** The light goes, as it does, and there is only the lantern. */
  outage: boolean;
  /** How many drawings she has done for the wall. */
  drawings: number;
  /** Something that shouldn't be in here is. */
  goat: boolean;
  /** Coming straight back: how far into it he is by now. */
  into?: number;
  /** The prayer he has already prayed, if it is still that time. */
  prayed: number | null;
}

const KEPT_AS = "funsies.room";
/** How it was when you left. */
export interface Left {
  /** By the real clock, in milliseconds, and by theirs, in hours. */
  at: number;
  hour: number;
  what: VisitName;
  into: number;
  sister: boolean;
  /** Counted so it means the same tomorrow. */
  prayed: number | null;
}
interface Kept {
  left?: Left;
  name?: VisitName;
  extra?: string;
  goat?: boolean;
  drawings?: number;
}
const recall = (): Kept => {
  try {
    return JSON.parse(localStorage.getItem(KEPT_AS) ?? "{}") as Kept;
  } catch {
    return {};
  }
};
const keep = (what: Kept): void => {
  try {
    localStorage.setItem(KEPT_AS, JSON.stringify(what));
  } catch {
    // Somewhere it can't be kept, every visit is a first one.
  }
};

/** For looking at one of them on purpose: "tent", or "story+washing". */
const asked = new URLSearchParams(window.location.search).get("visit");

/** Gone for no longer than this, you come back to the same thing, further on. */
export const SOON_SECONDS = 120;
/** She stays asleep if you were not away long. */
const NAP_SECONDS = 2400;
/** Seconds away, if the time there has only run on by as much. */
export const awayFrom = (left: { at: number; hour: number }, hour: number): number => {
  const away = Math.max((Date.now() - left.at) / 1000, 0);
  const moved = hour - left.hour - away / 3600;
  return Math.abs(moved - 24 * Math.round(moved / 24)) < 0.4 ? away : Infinity;
};
/** For the next time, even if that is after the page has been closed. */
export const leaveOff = (what: Omit<Left, "at">): void => {
  const real = Math.abs(what.hour - realHour()) < 0.4;
  keep({ ...recall(), left: { ...what, at: Date.now(), hour: what.hour, prayed: real && what.prayed !== null ? what.prayed + FIRST_DAY * PRAYERS.length : null } });
};

const pick = <T,>(from: ReadonlyArray<readonly [T, number]>): T => {
  let at = Math.random() * from.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [one, weight] of from) if ((at -= weight) <= 0) return one;
  return from[0]![0];
};

/** By the hour and by chance, and never the same twice running. */
export const chooseVisit = (hour: number): Visit => {
  const before = recall();
  const h = ((hour % 24) + 24) % 24;
  const night = h > 21.3 || h < 5;
  const dark = h > 18.9 || h < 6;
  /** Both in bed; or, in the last of the night, him alone at a prayer of his own while she sleeps. */
  const deep = isDeep(hour);
  const weights: ReadonlyArray<readonly [VisitName, number]> = deep ? [["asleep", 5], ["pray", h > 3 && h < 4.7 ? 1.2 : 0]] : night
    ? [["asleep", 3], ["quran", 2], ["tent", 2.4], ["story", 1.5]]
    : [["quran", 2.6], ["teach", 2.2], ["away", 1.6], ["clap", 1.5], ["draw", 1.5], ["story", 1.2], ["tent", dark ? 1.6 : 0.7], ["asleep", h > 13.4 && h < 15.6 ? 1.6 : 0]];
  const { left } = before;
  const away = left && !asked ? awayFrom(left, hour) : Infinity;
  const due = prayerAt(hour);
  const last = left?.prayed == null ? null : left.prayed - FIRST_DAY * PRAYERS.length;
  const done = due !== null && last === due;
  // He is up off the mat by about then.
  const into = left && left.what === "pray" ? left.into + away : 0;
  const still = left && away < SOON_SECONDS && !(left.what === "pray" && into > 46) ? left.what : left?.what === "asleep" && night && away < NAP_SECONDS ? "asleep" : null;
  const [want, ...extras] = (asked ?? "").split("+");
  const name = (want || still || (due !== null && !done ? "pray" : pick(weights.filter(([one]) => deep || one !== before.name && one !== left?.what).map(([one, weight]) => [one, one === "quran" && done ? weight * 3 : weight] as const)))) as VisitName;
  const extra = asked ? extras.join("+") : still ? before.extra ?? "" : pick((["", "washing", "outage"] as const).map((one) => [one, one === before.extra && one ? 0 : one === "" ? 1.2 : one === "outage" ? (dark && !deep && name !== "tent" ? (hasFound("nepa") ? 1.3 : 2.6) : 0) : one === "washing" ? (night ? 0.3 : 1) : 1] as const));
  const company = still ? left!.sister : Math.random() < 0.94;
  const [ade, sister] = ({
    quran: ["reading", "out"],
    teach: ["teaching", "learning"],
    pray: ["praying", due === null || (!company && dark) ? "abed" : company ? "praying" : "out"],
    asleep: [deep ? "abed" : "book", "abed"],
    tent: ["book", "tent"],
    away: ["idle", "out"],
    clap: ["drum", "here"],
    draw: ["idle", "drawing"],
    story: ["book", "here"],
  } as const)[name];
  const drawings = Math.min((before.drawings ?? 1) + (name === "draw" && !still ? 1 : 0), 6);
  // Never where anyone is praying, reading the Qur'an or asleep.
  const mayHaveGoat = name === "away" || name === "clap" || name === "draw" || name === "story";
  const goat = mayHaveGoat && (asked ? extra.includes("goat") : still ? before.goat ?? false : !extra && Math.random() < (hasFound("room-goat") ? 0.35 : 0.7));
  keep({ ...before, name, extra, goat, drawings });
  return { into: still === "pray" ? into : undefined, prayed: done || still === "pray" ? due : null, name, ade, sister, washing: extra.includes("washing"), outage: extra.includes("outage"), drawings, goat };
};
