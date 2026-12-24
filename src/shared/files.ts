/**
 * Where to fetch something in public/, marked with what is in there now. A marked
 * file can be kept by the browser for good (see vercel.json), so a second visit
 * downloads nothing, and any change to public/ gives every file a new mark.
 */
export const fileAt = (path: string): string => `${path}?v=${__FILES__}`;
