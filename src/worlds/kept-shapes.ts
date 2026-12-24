import { clamp } from "../shared/math";
import type { Detail } from "./detail";
import { gridOf, openness, stitch, type Point3, type Sculpted, type Shape } from "./sculpt";

/**
 * Shapes worked out beforehand, because working them out takes seconds even on a
 * fast laptop and always comes to the same. `pnpm shapes` writes the files in
 * src/kept again after a shape has changed. Until then the changed one is noticed
 * here, and shaped on the spot as before.
 *
 * For each shape: which grid points are inside, as run lengths, then for each
 * point on its skin where it is within its cell, which way it faces, and how far
 * out in the open it is. Like is kept with like, so the files pack down small.
 */
export interface Shelf {
  /** The next shape, or null if it isn't there or isn't this one any more. */
  take(shape: Shape, low: Point3, high: Point3, cell: number): Sculpted | null;
  /** Only while writing the files. */
  put?(made: Sculpted, shape: Shape, around: Shape, reach: number, low: Point3, high: Point3, cell: number): void;
}

/** A point is pulled onto the surface from its cell, so it can lie this far outside it, in cells. */
const [LEAST, SPAN] = [-0.6, 2.2];
/** How many points to test against the shape, and how much further off than when it was kept, in cells. */
const TESTED = 500;
const LEEWAY = 0.03;
const TURNS = 1023;
const PLANES = 7;
/** Bytes before each shape: its grid, how many points, how many run lengths, and how far off its points are. */
const HEAD = 24;

/** How far the points are from the shape's surface at worst, in cells. Sharp edges are never quite on it. */
const farOff = (shape: Shape, position: Float32Array, cell: number): number => {
  const count = position.length / 3;
  const step = Math.max(Math.floor(count / TESTED), 1);
  let worst = 0;
  for (let i = 0; i < count; i += step) worst = Math.max(worst, Math.abs(shape(position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!)) / cell);
  return worst;
};

const seenCells = (inside: Uint8Array, [nx, ny, nz]: readonly [number, number, number], found: (i: number, j: number, k: number, at: number) => void): void => {
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const at = i + nx * (j + ny * k);
    const up = at + nx * ny;
    const sum = inside[at]! + inside[at + 1]! + inside[at + nx]! + inside[at + nx + 1]! + inside[up]! + inside[up + 1]! + inside[up + nx]! + inside[up + nx + 1]!;
    if (sum > 0 && sum < 8) found(i, j, k, at);
  }
};

export const pack = (made: Sculpted, shape: Shape, around: Shape, reach: number, low: Point3, high: Point3, cell: number): Uint8Array => {
  const grid = gridOf(low, high, cell);
  const { position, normal, inside } = made;
  const runs: number[] = [];
  let [value, run] = [0, 0];
  const end = (): void => {
    for (; run > 127; run = Math.floor(run / 128)) runs.push((run % 128) + 128);
    runs.push(run);
    run = 0;
  };
  for (const here of inside) {
    if (here !== value) {
      end();
      value = here;
    }
    run++;
  }
  end();

  const count = position.length / 3;
  const planes = Array.from({ length: PLANES }, () => new Uint8Array(count));
  let n = 0;
  let last = [0, 0, 0];
  seenCells(inside, grid, (i, j, k) => {
    const [x, y, z] = [position[n * 3]!, position[n * 3 + 1]!, position[n * 3 + 2]!];
    [(x - low[0]) / cell - i, (y - low[1]) / cell - j, (z - low[2]) / cell - k].forEach((at, c) => {
      planes[c]![n] = Math.round(clamp((at - LEAST) / SPAN, 0, 1) * 255);
    });
    // Which way it faces, as a point on an unfolded octahedron.
    const [nx, ny, nz] = [normal[n * 3]!, normal[n * 3 + 1]!, normal[n * 3 + 2]!];
    const size = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
    let [u, v] = [nx / size, ny / size];
    if (nz < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
    const [a, b] = [u, v].map((turn) => Math.round((turn * 0.5 + 0.5) * TURNS)) as [number, number];
    const open = Math.round(openness(around, x, y, z, nx, ny, nz, reach) * 255);
    // The next point is nearly the same as this one, so only the difference is kept.
    [a >> 2, b >> 2, open].forEach((now, c) => {
      planes[3 + c]![n] = now - last[c]!;
    });
    planes[6]![n] = (a & 3) | ((b & 3) << 2);
    last = [a >> 2, b >> 2, open];
    n++;
  });
  if (n !== count) throw new Error("a shape has points where its grid has none");

  const head = new DataView(new ArrayBuffer(HEAD));
  [...grid, count, runs.length].forEach((word, i) => head.setUint32(i * 4, word, true));
  head.setFloat32(20, farOff(shape, position, cell), true);
  return new Uint8Array([...new Uint8Array(head.buffer), ...runs, ...planes.flatMap((plane) => [...plane])]);
};

const FILES: Record<Detail, URL> = {
  fine: new URL("../kept/children-fine.bin", import.meta.url),
  touch: new URL("../kept/children-touch.bin", import.meta.url),
  plain: new URL("../kept/children-plain.bin", import.meta.url),
};
/** Without its file, everything is shaped on the spot. */
export const fetchShelf = async (detail: Detail): Promise<Shelf | undefined> => {
  try {
    const response = await fetch(FILES[detail]);
    if (!response.ok) throw new Error(`the server said ${response.status}`);
    return openShelf(await response.arrayBuffer());
  } catch (error) {
    console.warn("[room] no kept shapes, so shaping them here:", error);
    return undefined;
  }
};

/** A whole file, read in the order it was written. */
export const openShelf = (file: ArrayBuffer): Shelf => {
  const bytes = new Uint8Array(file);
  const words = new DataView(file);
  let at = 0;
  const outOfDate = (): null => {
    console.warn("[room] a kept shape is out of date, so shaping it here. Run `pnpm shapes`.");
    return null;
  };
  return {
    take(shape, low, high, cell) {
      if (at + HEAD > bytes.length) return null;
      const [nx, ny, nz, count, long] = [0, 1, 2, 3, 4].map((i) => words.getUint32(at + i * 4, true)) as [number, number, number, number, number];
      const off = words.getFloat32(at + 20, true);
      at += HEAD;
      const runs = bytes.subarray(at, (at += long));
      const planes = Array.from({ length: PLANES }, () => bytes.subarray(at, (at += count)));
      const grid = gridOf(low, high, cell);
      if (grid[0] !== nx || grid[1] !== ny || grid[2] !== nz) return outOfDate();

      const inside = new Uint8Array(nx * ny * nz);
      let [value, run, scale, to] = [0, 0, 1, 0];
      for (const byte of runs) {
        run += (byte & 127) * scale;
        scale *= 128;
        if (byte > 127) continue;
        if (value) inside.fill(1, to, to + run);
        to += run;
        value = 1 - value;
        [run, scale] = [0, 1];
      }

      const position = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const open = new Uint8Array(count);
      const corner = new Int32Array(inside.length).fill(-1);
      let [n, a, b, light] = [0, 0, 0, 0];
      seenCells(inside, grid, (i, j, k, cellAt) => {
        corner[cellAt] = n;
        position[n * 3] = low[0] + (i + LEAST + (planes[0]![n]! / 255) * SPAN) * cell;
        position[n * 3 + 1] = low[1] + (j + LEAST + (planes[1]![n]! / 255) * SPAN) * cell;
        position[n * 3 + 2] = low[2] + (k + LEAST + (planes[2]![n]! / 255) * SPAN) * cell;
        a = (a + planes[3]![n]!) & 255;
        b = (b + planes[4]![n]!) & 255;
        open[n] = light = (light + planes[5]![n]!) & 255;
        const fine = planes[6]![n]!;
        let u = ((a * 4 + (fine & 3)) / TURNS) * 2 - 1;
        let v = ((b * 4 + (fine >> 2)) / TURNS) * 2 - 1;
        const w = 1 - Math.abs(u) - Math.abs(v);
        if (w < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
        const size = Math.hypot(u, v, w);
        normal[n * 3] = u / size;
        normal[n * 3 + 1] = v / size;
        normal[n * 3 + 2] = w / size;
        n++;
      });

      // Is it still the same shape? Then its points are as close to the surface as they were.
      if (!(farOff(shape, position, cell) < off + LEEWAY)) return outOfDate();
      return { position, normal, index: stitch(inside, corner, grid), inside, open };
    },
  };
};
