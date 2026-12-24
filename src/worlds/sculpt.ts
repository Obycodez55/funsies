import { BufferAttribute, BufferGeometry } from "three";
import { clamp } from "../shared/math";

/** How far a point is from a shape's surface: less than nothing inside it. */
export type Shape = (x: number, y: number, z: number) => number;
export type Point3 = readonly [number, number, number];

/** Two shapes pressed together like clay, over about `k`. */
export const join = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** Where both are, with the edge rounded. `cut` presses the second out of the first. */
export const meet = (a: number, b: number, k: number): number => -join(-a, -b, k);
export const cut = (a: number, b: number, k: number): number => -join(-a, b, k);

export const ball = (x: number, y: number, z: number, [cx, cy, cz]: Point3, r: number): number =>
  Math.hypot(x - cx, y - cy, z - cz) - r;

export const egg = (x: number, y: number, z: number, [cx, cy, cz]: Point3, [rx, ry, rz]: Point3): number => {
  const [px, py, pz] = [(x - cx) / rx, (y - cy) / ry, (z - cz) / rz];
  const out = Math.hypot(px, py, pz);
  const slope = Math.hypot(px / rx, py / ry, pz / rz);
  return slope < 1e-6 ? -Math.min(rx, ry, rz) : (out * (out - 1)) / slope;
};

/** How far along a line a point lies, 0 to 1, and how far off it. */
export const along = (x: number, y: number, z: number, a: Point3, b: Point3): { t: number; off: number } => {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
  const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return { t, off: Math.hypot(px - dx * t, py - dy * t, pz - dz * t) };
};
export const limb = (x: number, y: number, z: number, a: Point3, b: Point3, from: number, to: number): number => {
  const { t, off } = along(x, y, z, a, b);
  return off - (from + (to - from) * t);
};

export interface Sculpted {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
  /** Which points of the grid are inside, one each, x first. */
  inside: Uint8Array;
  /** How far out in the open each point is, if that is known already. */
  open?: Uint8Array;
}

const BLOCK = 4;

/** How many grid points it takes each way to fill a box. */
export const gridOf = (low: Point3, high: Point3, cell: number): [number, number, number] =>
  [0, 1, 2].map((i) => Math.ceil((high[i]! - low[i]!) / cell / BLOCK) * BLOCK + 1) as [number, number, number];

/** Joins up the points: `corner` says which one is in each cell of the grid, or -1. */
export const stitch = (inside: Uint8Array, corner: Int32Array, [nx, ny, nz]: readonly [number, number, number]): Uint32Array => {
  const id = (i: number, j: number, k: number): number => i + nx * (j + ny * k);
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const here = inside[id(i, j, k)]!;
    if (here !== inside[id(i + 1, j, k)]) quad(corner[id(i, j - 1, k - 1)]!, corner[id(i, j, k - 1)]!, corner[id(i, j, k)]!, corner[id(i, j - 1, k)]!, !here);
    if (here !== inside[id(i, j + 1, k)]) quad(corner[id(i - 1, j, k - 1)]!, corner[id(i - 1, j, k)]!, corner[id(i, j, k)]!, corner[id(i, j, k - 1)]!, !here);
    if (here !== inside[id(i, j, k + 1)]) quad(corner[id(i - 1, j - 1, k)]!, corner[id(i, j - 1, k)]!, corner[id(i, j, k)]!, corner[id(i - 1, j, k)]!, !here);
  }
  return new Uint32Array(index);
};

/**
 * Turns a shape into a smooth skin of triangles ("surface nets"). Most of the box
 * is nowhere near the surface, so it is tested in blocks first.
 */
export const sculpt = (shape: Shape, low: Point3, high: Point3, cell: number): Sculpted => {
  const count = gridOf(low, high, cell);
  const [nx, ny, nz] = count;
  const field = new Float32Array(nx * ny * nz).fill(1);
  const id = (i: number, j: number, k: number): number => i + nx * (j + ny * k);
  const reach = BLOCK * cell * 1.7;
  for (let k0 = 0; k0 < nz; k0 += BLOCK) for (let j0 = 0; j0 < ny; j0 += BLOCK) for (let i0 = 0; i0 < nx; i0 += BLOCK) {
    const middle = shape(low[0] + (i0 + BLOCK / 2) * cell, low[1] + (j0 + BLOCK / 2) * cell, low[2] + (k0 + BLOCK / 2) * cell);
    const far = Math.abs(middle) > reach;
    for (let k = k0; k < Math.min(k0 + BLOCK, nz); k++) for (let j = j0; j < Math.min(j0 + BLOCK, ny); j++) for (let i = i0; i < Math.min(i0 + BLOCK, nx); i++) {
      field[id(i, j, k)] = far ? middle : shape(low[0] + i * cell, low[1] + j * cell, low[2] + k * cell);
    }
  }

  const corner = new Int32Array(field.length).fill(-1);
  const points: number[] = [];
  const normals: number[] = [];
  const h = cell * 0.35;
  const slope = (x: number, y: number, z: number): [number, number, number, number] => {
    const gx = shape(x + h, y, z) - shape(x - h, y, z);
    const gy = shape(x, y + h, z) - shape(x, y - h, z);
    const gz = shape(x, y, z + h) - shape(x, y, z - h);
    const size = Math.hypot(gx, gy, gz) || 1;
    return [gx / size, gy / size, gz / size, size / (2 * h)];
  };
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let [sx, sy, sz, crossings] = [0, 0, 0, 0];
    const value = (a: number): number => field[id(i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2))]!;
    for (let a = 0; a < 8; a++) for (let axis = 0; axis < 3; axis++) {
      const b = a | (1 << axis);
      if (b === a) continue;
      const [va, vb] = [value(a), value(b)];
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      sx += (a & 1) + (axis === 0 ? t : 0);
      sy += ((a >> 1) & 1) + (axis === 1 ? t : 0);
      sz += (a >> 2) + (axis === 2 ? t : 0);
      crossings++;
    }
    if (!crossings) continue;
    let x = low[0] + (i + sx / crossings) * cell;
    let y = low[1] + (j + sy / crossings) * cell;
    let z = low[2] + (k + sz / crossings) * cell;
    // Pull it onto the true surface, but never out of its own neighbourhood.
    let facing = slope(x, y, z);
    const off = clamp(shape(x, y, z) / Math.max(facing[3], 0.3), -cell * 0.6, cell * 0.6);
    x -= facing[0] * off;
    y -= facing[1] * off;
    z -= facing[2] * off;
    facing = slope(x, y, z);
    corner[id(i, j, k)] = points.length / 3;
    points.push(x, y, z);
    normals.push(facing[0], facing[1], facing[2]);
  }

  const inside = Uint8Array.from(field, (value) => (value < 0 ? 1 : 0));
  return { position: new Float32Array(points), normal: new Float32Array(normals), index: stitch(inside, corner, count), inside };
};

/** How much a dent or a fold is hidden from the light around it: 1 is out in the open. */
export const openness = (shape: Shape, x: number, y: number, z: number, nx: number, ny: number, nz: number, reach: number): number => {
  let hidden = 0;
  let weight = 0.5;
  for (let i = 1; i <= 5; i++) {
    const d = (reach * i) / 5;
    hidden += weight * Math.max(d - shape(x + nx * d, y + ny * d, z + nz * d), 0) / d;
    weight *= 0.75;
  }
  return clamp(1 - hidden * 0.9, 0, 1);
};

/** `paint` gives each point its colour, and `lay` where it falls on a cloth. */
export const toGeometry = (
  { position, normal, index, open }: Sculpted,
  around: Shape,
  reach: number,
  paint: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => Point3,
  lay?: (x: number, y: number, z: number) => readonly [number, number],
): BufferGeometry => {
  const count = position.length / 3;
  const tint = new Float32Array(count * 4);
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!];
    const [nx, ny, nz] = [normal[i * 3]!, normal[i * 3 + 1]!, normal[i * 3 + 2]!];
    tint.set(paint(x, y, z, nx, ny, nz), i * 4);
    tint[i * 4 + 3] = open ? open[i]! / 255 : openness(around, x, y, z, nx, ny, nz, reach);
    if (lay) uv.set(lay(x, y, z), i * 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setAttribute("tint", new BufferAttribute(tint, 4));
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
};
