/** How finely the children are shaped: 1 is the finest, and bigger is lighter. */
export const DETAIL = { fine: 1, touch: 1.3, plain: 1.9 } as const;
export type Detail = keyof typeof DETAIL;
