import { LIGHT_SET } from "../shared/device";
import { fileAt } from "../shared/files";

/** What has to be here before space can be shown. Anything left out is only fetched when it is asked for. */
const SEEN_FIRST = ["saturn", "saturn-ring", "neptune", "jupiter", "earth-day", "earth-night", "sun", "mars", "earth-clouds", "moon"];
const early = new Map<string, Promise<Blob>>();

const bring = async (name: string, priority: RequestPriority = "auto"): Promise<Blob> => {
  const answer = await fetch(fileAt(`/textures/planets/${LIGHT_SET ? "light/" : ""}${name}.webp`), { priority });
  if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
  return answer.blob();
};

/** Have the pictures on their way before there is anything to put them on. Done once they are all here, or have failed. */
export const fetchSpaceEarly = async (): Promise<void> => {
  for (const name of SEEN_FIRST) {
    if (early.has(name)) continue;
    const coming = bring(name, "low");
    // Asked for again when it is needed.
    coming.catch(() => {});
    early.set(name, coming);
  }
  await Promise.allSettled(early.values());
};

/** Unpacked in the background. */
export const pictureOf = async (name: string): Promise<ImageBitmap> => {
  const coming = early.get(name);
  early.delete(name);
  const file = await (coming ? coming.catch(() => bring(name)) : bring(name));
  return createImageBitmap(file, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
};
