import { SUNSET } from "./island-hours";

/**
 * When he prays, by the sun over Lagos: before sunrise, past noon, mid-afternoon,
 * just after sunset, and once it is dark.
 */
export const PRAYERS = [5.2, 12.9, 16.1, SUNSET + 0.05, 19.75];
/** Come in this long after, and you still find him at it. */
const WITHIN_HOURS = 0.6;

/** Which prayer it is time for, counted from the start of the first day, or null between them. */
export const prayerAt = (hour: number): number | null => {
  const day = Math.floor(hour / 24);
  const i = PRAYERS.findIndex((at) => hour - day * 24 >= at && hour - day * 24 < at + WITHIN_HOURS);
  return i < 0 ? null : day * PRAYERS.length + i;
};

const ofDay = (hour: number): number => ((hour % 24) + 24) % 24;
/** The middle of the night, when both of them are in bed. */
export const isDeep = (hour: number): boolean => ofDay(hour) > 22.6 || ofDay(hour) < PRAYERS[0]!;
/** Nobody is still in bed for the night by now. */
export const isDay = (hour: number): boolean => ofDay(hour) > 5.95 && ofDay(hour) < 21;
