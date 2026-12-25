import { IS_TOUCH } from "../shared/device";
import type { Detail } from "./detail";

const FILES: Record<Detail, URL> = {
  fine: new URL("../kept/children-fine.bin", import.meta.url),
  touch: new URL("../kept/children-touch.bin", import.meta.url),
  plain: new URL("../kept/children-plain.bin", import.meta.url),
};
const early = new Map<Detail, Promise<ArrayBuffer | undefined>>();

const bring = async (detail: Detail): Promise<ArrayBuffer | undefined> => {
  try {
    const response = await fetch(FILES[detail]);
    if (!response.ok) throw new Error(`the server said ${response.status}`);
    return await response.arrayBuffer();
  } catch (error) {
    console.warn("[room] no kept shapes, so shaping them here:", error);
    return undefined;
  }
};

/** How finely to shape the children for this screen. */
export const detailFor = (software: boolean): Detail => (software ? "plain" : IS_TOUCH ? "touch" : "fine");

/** Have the children's shapes on their way before there is anything to do with them. */
export const fetchKeptEarly = (detail: Detail): Promise<unknown> => {
  const coming = early.get(detail) ?? bring(detail);
  early.set(detail, coming);
  return coming;
};

/** Yours to give away. Without it, everything is shaped on the spot. */
export const fetchKept = (detail: Detail): Promise<ArrayBuffer | undefined> => {
  const coming = early.get(detail) ?? bring(detail);
  early.delete(detail);
  return coming;
};
