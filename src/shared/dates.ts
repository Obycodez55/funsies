import { smooth } from "./math";

/**
 * A few days of the year look different. Try one with ?date=2027-01-01, or
 * ?date=2027-01-01T00:00 for a time of day as well.
 */
const asked = new URLSearchParams(window.location.search).get("date");
const from = asked ? new Date(asked.includes("T") ? asked : `${asked}T12:00`) : null;
/** How far the date you asked for is from now. */
const ahead = from && !Number.isNaN(from.getTime()) ? from.getTime() - Date.now() : 0;
const now = (): Date => new Date(Date.now() + ahead);

const DAY = 86_400_000;
const fraction = (n: number): number => n - Math.floor(n);

/** How many fireworks there are over Lagos: none on most nights, 1 as the year turns. */
export const fireworks = (): number => {
  const at = now();
  const [month, day] = [at.getMonth(), at.getDate()];
  const last = month === 11 && day === 31;
  if (!last && !(month === 0 && day === 1)) return 0;
  const midnight = new Date(at.getFullYear() + (last ? 1 : 0), 0, 1).getTime();
  const minutes = (at.getTime() - midnight) / 60_000;
  return minutes > -1 && minutes < 25 ? 1 : 0.3;
};

/** The dust that blows down from the Sahara around the turn of the year, on some days and not on others: 0 to 1. Half a day of it would only look like rain. */
export const harmattan = (): number => {
  const at = now();
  const year = at.getFullYear() - (at.getMonth() < 6 ? 1 : 0);
  const since = (at.getTime() - new Date(year, 11, 1).getTime()) / DAY;
  const season = smooth(-6, 14, since) * (1 - smooth(62, 82, since));
  const today = Math.floor(since);
  return smooth(0.2, 0.8, season) * smooth(0.46, 0.52, fraction(Math.sin(today * 12.9898 + year) * 43758.5453));
};

/** The three days of either Eid, by the calendar most of the world goes by. The moon may put it a day later. */
export const isEid = (): boolean => {
  try {
    const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { month: "numeric", day: "numeric" }).formatToParts(now());
    const [month, day] = (["month", "day"] as const).map((type) => Number(parts.find((part) => part.type === type)?.value));
    return (month === 10 && day! <= 3) || (month === 12 && day! >= 10 && day! <= 12);
  } catch {
    return false;
  }
};
