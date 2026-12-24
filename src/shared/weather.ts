import { smooth } from "./math";

/**
 * One sky over all of it. A shower comes by the real clock, so it goes on over the
 * island while you are in the house, and over the house while you are out.
 */
const KEPT_AS = "funsies.weather";
/** Seconds for it to come on and to go off. */
const EASE = 4;
const query = new URLSearchParams(window.location.search);
/** For looking at it on purpose. */
const asked = query.get("rain") === "1" || (query.get("visit") ?? "").includes("rain");

const minutes = (from: number, to: number): number => (from + (to - from) * Math.random()) * 60_000;
/** When it starts and stops, in milliseconds by the clock. */
let [from, until] = [Infinity, 0];
const plan = (start: number, lasts: number): void => {
  [from, until] = [start, start + lasts];
  try {
    localStorage.setItem(KEPT_AS, JSON.stringify({ from, until }));
  } catch {
    // Then the next page has weather of its own.
  }
};
const recall = (): { from: number; until: number } | null => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT_AS) ?? "null") as { from?: unknown; until?: unknown } | null;
    return typeof kept?.from === "number" && typeof kept.until === "number" ? { from: kept.from, until: kept.until } : null;
  } catch {
    return null;
  }
};
{
  const now = Date.now();
  const kept = recall();
  if (asked) plan(now, minutes(10, 10));
  // Whatever was on its way when you closed the page.
  else if (kept && kept.until > now && kept.from < now + minutes(20, 20)) [from, until] = [kept.from, kept.until];
  else plan(now + (Math.random() < 0.3 ? minutes(0.7, 1.6) : minutes(4, 11)), minutes(2.2, 4));
}

let level = Date.now() >= from && Date.now() < until ? 1 : 0;
let bow = 0;
let seen = Date.now();
let ended = -Infinity;
const look = (): void => {
  const now = Date.now();
  if (now === seen) return;
  const ease = 1 - Math.exp(-(now - seen) / 1000 / EASE);
  seen = now;
  const raining = now >= from && now < until;
  if (!raining && now >= until) {
    ended = until;
    plan(now + minutes(6, 15), minutes(2.2, 4));
  }
  level += ((raining ? 1 : 0) - level) * ease;
  if (level < 0.003 && !raining) level = 0;
  const since = (now - ended) / 1000;
  bow += ((raining ? 0 : smooth(1, 10, since) * (1 - smooth(60, 100, since))) - bow) * ease;
  if (bow < 0.003) bow = 0;
};

/** How hard it is raining, 0 to 1. */
export const rainNow = (): number => {
  look();
  return level;
};
/** The rainbow, if the sun is where it has to be: 0 to 1, for a while after a shower. */
export const bowNow = (): number => {
  look();
  return bow;
};
/** Brings a shower on, or sends it off. */
export const turnWeather = (): void => {
  const now = Date.now();
  if (now >= from && now < until) {
    until = now;
    look();
  } else plan(now, minutes(2.2, 4));
};
