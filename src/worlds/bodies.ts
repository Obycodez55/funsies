import { BufferAttribute, BufferGeometry, type TypedArray } from "three";
import { type AdeParts, buildAde, buildSister, createBones, type SisterParts } from "./ade-body";
import { DETAIL, type Detail } from "./detail";
import { fetchKept } from "./kept-files";
import { openShelf } from "./kept-shapes";

export interface Bodies {
  ade: AdeParts;
  sister: SisterParts;
}
export interface Packed {
  attributes: { name: string; array: TypedArray; itemSize: number; normalized: boolean }[];
  index: TypedArray | null;
}
type PackedParts<T> = { [K in keyof T]: T[K] extends BufferGeometry[] ? Packed[] : Packed };
export interface PackedBodies {
  ade: PackedParts<AdeParts>;
  sister: PackedParts<SisterParts>;
}

const unpack = ({ attributes, index }: Packed): BufferGeometry => {
  const geometry = new BufferGeometry();
  for (const { name, array, itemSize, normalized } of attributes) geometry.setAttribute(name, new BufferAttribute(array, itemSize, normalized));
  if (index) geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
};

const elsewhere = (detail: Detail): Promise<Bodies> => new Promise((resolve, reject) => {
  const worker = new Worker(new URL("./bodies-worker.ts", import.meta.url), { type: "module" });
  worker.onerror = (event) => {
    worker.terminate();
    reject(new Error(event.message || "the worker would not start"));
  };
  worker.onmessage = ({ data: { ade, sister } }: MessageEvent<PackedBodies>) => {
    worker.terminate();
    resolve({
      ade: {
        head: unpack(ade.head), hair: unpack(ade.hair), cap: unpack(ade.cap), teeth: unpack(ade.teeth), tongue: unpack(ade.tongue), brow: unpack(ade.brow),
        trousers: unpack(ade.trousers), skin: ade.skin.map(unpack), shirt: ade.shirt.map(unpack),
      },
      sister: { gown: unpack(sister.gown), veil: unpack(sister.veil), sleeves: sister.sleeves.map(unpack) },
    });
  };
  void fetchKept(detail).then((file) => worker.postMessage({ detail, file }, file ? [file] : []));
});

/** Both children, put together in the background where the browser allows it. */
export const shapeBodies = async (detail: Detail, breathe: () => Promise<void>): Promise<Bodies> => {
  try {
    return await elsewhere(detail);
  } catch (error) {
    console.warn("[room] shaping them here instead:", error);
    const file = await fetchKept(detail);
    const shelf = file && openShelf(file);
    return { ade: await buildAde(createBones(), DETAIL[detail], breathe, shelf), sister: await buildSister(createBones(), DETAIL[detail] * 1.1, breathe, shelf) };
  }
};
