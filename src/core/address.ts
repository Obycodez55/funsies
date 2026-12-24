import { DEPTH, pathTo, placeAt, type Where } from "../shared/places";

/** Going back in the browser takes a moment. If nothing has come of it by now, nothing will. */
const PATIENCE_MS = 1000;

const kept = (): Where[] => {
  const { behind } = (history.state ?? {}) as { behind?: Where[] };
  return Array.isArray(behind) ? behind : [];
};

/**
 * Keeps the address in step with where you are, or are on your way to. Going in adds a
 * step the browser's back button can undo; coming out again takes it away, so going in
 * and out doesn't pile them up. Come by a link, and going back still leaves the site.
 * `go` is called when the browser's own buttons ask for another place.
 */
export const createAddress = (go: (place: Where) => void) => {
  let at = placeAt(location.pathname);
  /** The places that going back in the browser would pass through. */
  let behind = kept();
  let askedAt = -Infinity;

  const write = (how: "pushState" | "replaceState", place: Where, passed: Where[]): void => {
    at = place;
    behind = passed;
    try {
      history[how]({ behind }, "", pathTo(place) + location.search);
    } catch {
      // Safari refuses if it is asked too often. The next change will do.
    }
  };
  const onMoved = (): void => {
    const ours = performance.now() - askedAt < PATIENCE_MS;
    askedAt = -Infinity;
    at = placeAt(location.pathname);
    behind = kept();
    if (!ours) go(at);
  };
  window.addEventListener("popstate", onMoved);

  return {
    follow(place: Where): void {
      if (place === at || performance.now() - askedAt < PATIENCE_MS) return;
      const back = behind.lastIndexOf(place);
      if (back >= 0) {
        askedAt = performance.now();
        history.go(back - behind.length);
      } else if (DEPTH[place] > DEPTH[at]) write("pushState", place, [...behind, at]);
      else write("replaceState", place, behind);
    },
    dispose(): void {
      window.removeEventListener("popstate", onMoved);
    },
  };
};
