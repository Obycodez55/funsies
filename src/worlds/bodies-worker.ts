import type { BufferGeometry, TypedArray } from "three";
import { buildAde, buildSister, createBones } from "./ade-body";
import type { Packed, PackedBodies } from "./bodies";
import { DETAIL, type Detail } from "./detail";
import { openShelf } from "./kept-shapes";

/** Puts both children together away from the page, so nothing you are looking at stops for it. */
const buffers = new Set<ArrayBuffer>();
const take = <T extends TypedArray>(array: T): T => {
  buffers.add(array.buffer as ArrayBuffer);
  return array;
};
const pack = (geometry: BufferGeometry): Packed => ({
  attributes: Object.entries(geometry.attributes).map(([name, { array, itemSize, normalized }]) => ({ name, array: take(array as TypedArray), itemSize, normalized })),
  index: geometry.index ? take(geometry.index.array as TypedArray) : null,
});
const straightOn = async (): Promise<void> => undefined;

self.onmessage = async ({ data }: MessageEvent<{ detail: Detail; file: ArrayBuffer | undefined }>) => {
  const coarse = DETAIL[data.detail];
  const shelf = data.file && openShelf(data.file);
  const { skin, shirt, ...ade } = await buildAde(createBones(), coarse, straightOn, shelf);
  const { sleeves, gown, veil } = await buildSister(createBones(), coarse * 1.1, straightOn, shelf);
  const packed: PackedBodies = {
    ade: {
      head: pack(ade.head), hair: pack(ade.hair), cap: pack(ade.cap), teeth: pack(ade.teeth), tongue: pack(ade.tongue), brow: pack(ade.brow),
      trousers: pack(ade.trousers), skin: skin.map(pack), shirt: shirt.map(pack),
    },
    sister: { gown: pack(gown), veil: pack(veil), sleeves: sleeves.map(pack) },
  };
  self.postMessage(packed, { transfer: [...buffers] });
};
