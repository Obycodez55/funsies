/** The time where you are, in hours since midnight on the day you came. It runs on past 24. */
const midnight = new Date();
midnight.setHours(0, 0, 0, 0);
export const realHour = (): number => (Date.now() - midnight.getTime()) / 3_600_000;
/** Which day that was, counted so that it is the same tomorrow. */
export const FIRST_DAY = Math.round((midnight.getTime() - midnight.getTimezoneOffset() * 60_000) / 86_400_000);
