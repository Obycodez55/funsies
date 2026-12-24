/** Something small moves by itself, one at a time, and only once you have gone quiet. It returns false if it can't just now. */
export type Fidget = () => boolean;

/** Beyond the few seconds it takes to count as quiet at all. */
const FIRST_AFTER = 2.5;
const BETWEEN = [9, 15] as const;

export const createFidgets = (all: Fidget[]) => {
  let left = FIRST_AFTER;
  let queue: Fidget[] = [];
  return {
    update(dt: number, quiet: boolean): void {
      if (!quiet) {
        left = FIRST_AFTER;
        return;
      }
      if ((left -= dt) > 0) return;
      left = BETWEEN[0] + (BETWEEN[1] - BETWEEN[0]) * Math.random();
      // All of them once, in any order, before any of them again.
      for (let tries = all.length; tries > 0; tries--) {
        if (!queue.length) queue = all.map((fidget) => ({ fidget, k: Math.random() })).sort((a, b) => a.k - b.k).map(({ fidget }) => fidget);
        if (queue.pop()!()) return;
      }
      left = 1.5;
    },
  };
};
