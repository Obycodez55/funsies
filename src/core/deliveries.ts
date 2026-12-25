/** What you came for has the connection to itself, instead of a share of it. */
const first = new Set<Promise<unknown>>();

/** Nothing that can wait is asked for until this is here, or has failed. */
export const comesFirst = <T>(coming: Promise<T>): Promise<T> => {
  const done = (): void => void first.delete(coming);
  first.add(coming);
  coming.then(done, done);
  return coming;
};

/** For anything that can wait. */
export const afterTheFirst = async (): Promise<void> => {
  while (first.size > 0) await Promise.allSettled(first);
};
