/**
 * For long jobs on the page: call it between pieces of work, and it steps aside
 * for the picture whenever `most` milliseconds have gone by. Browsers make every
 * step aside last at least 4, so stepping aside after each piece, however small,
 * makes a job take several times longer than it needs.
 */
export const createBreather = (most = 6): (() => Promise<void>) => {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < most) return;
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    since = performance.now();
  };
};
