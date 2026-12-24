/** A phone or tablet: fingers instead of a mouse, a small battery and nowhere for heat to go. */
export const IS_TOUCH = window.matchMedia("(hover: none) and (pointer: coarse)").matches;

/** Phones and small machines get lighter files: less to fetch, and less memory to keep them in. */
export const LIGHT_SET = IS_TOUCH || ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
