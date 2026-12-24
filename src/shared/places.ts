/** The places with an address of their own. */
export type Where = "space" | "island" | "sea" | "room";

const PATHS: Record<Where, string> = { space: "/", island: "/island", sea: "/sea", room: "/ade" };
/** How many steps in from space each one is. */
export const DEPTH: Record<Where, number> = { space: 0, island: 1, sea: 2, room: 2 };
/** While you wait for it. */
export const GETTING_READY: Record<Where, string> = {
  space: "Getting space ready…",
  island: "Getting the island ready…",
  sea: "Getting the sea ready…",
  room: "Getting Ade's room ready…",
};

/** In the tab, and on a link someone is sent. Nothing here gives away what there is to find. */
export const TITLES: Record<Where, string> = {
  space: "Funsies",
  island: "An island off Lagos",
  sea: "Under the island",
  room: "Ade's room",
};

export const pathTo = (place: Where): string => PATHS[place];
/** Space, for any address that isn't one of them. */
export const placeAt = (path: string): Where => {
  const plain = path.toLowerCase().replace(/\/+$/, "") || "/";
  return (Object.keys(PATHS) as Where[]).find((place) => PATHS[place] === plain) ?? "space";
};
