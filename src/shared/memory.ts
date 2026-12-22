/** Small choices remembered between visits. Storage can be blocked; then they last until you leave. */
export const recall = (key: string): string | null => {
  try {
    return localStorage.getItem(`funsies:${key}`);
  } catch {
    return null;
  }
};

export const remember = (key: string, value: string): void => {
  try {
    localStorage.setItem(`funsies:${key}`, value);
  } catch {
    // As above.
  }
};
