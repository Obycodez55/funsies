import { Bone, BufferAttribute, type BufferGeometry, Vector3 } from "three";
import { lerp, smooth } from "../shared/math";
import type { Shelf } from "./kept-shapes";
import { along, ball, cut, egg, join, limb, meet, sculpt, toGeometry, type Point3, type Shape } from "./sculpt";

/**
 * Ade, a puppet about as big as your forearm, sitting down. In centimetres from
 * the middle of his seat: x to your right, y up, z towards you.
 */
export const HEAD_AT: Point3 = [0, 10.75, 0.35];
export const EYE_AT: Point3 = [1.34, -0.02, 1.88];
export const EYE_SIZE = 1.1;
export const MOUTH_AT = { y: -1.98, half: 1.0, high: 0.17 };

const SHOULDER: Point3 = [2.15, 5.75, -0.1];
const REACH: Point3 = [0.77, -0.638, 0];
const UPPER = 2.75;
const FORE = 2.6;
const on = (from: Point3, by: number): Point3 => [from[0] + REACH[0] * by, from[1] + REACH[1] * by, from[2] + REACH[2] * by];
const ELBOW = on(SHOULDER, UPPER);
const WRIST = on(ELBOW, FORE);
const HIP: Point3 = [1.3, 1.15, 0.3];
const KNEE: Point3 = [1.95, 1.0, 5.1];
const ANKLE: Point3 = [2.0, -3.3, 4.75];
const TOE: Point3 = [2.2, -4.05, 6.7];
export const ARM = { upper: UPPER, fore: FORE };

/** The hand, from the wrist: along the fingers, towards the thumb, and out of the palm. */
const FINGERS: Array<{ name: string; from: Point3; to: Point3; r: number }> = [
  { name: "thumb", from: [0.32, 0.52, 0.1], to: [1.12, 1.18, 0.22], r: 0.225 },
  { name: "index", from: [1.28, 0.53, 0], to: [2.36, 0.72, 0.02], r: 0.185 },
  { name: "middle", from: [1.36, 0.16, 0], to: [2.56, 0.20, 0.02], r: 0.19 },
  { name: "ring", from: [1.30, -0.2, 0], to: [2.40, -0.32, 0.02], r: 0.18 },
  { name: "little", from: [1.16, -0.53, 0], to: [2.02, -0.80, 0.02], r: 0.16 },
];
/** Out of the palm, on his arm at rest: down and in towards him. */
const PALM: Point3 = [-0.638, -0.77, 0];
const toHand = (x: number, y: number, z: number): Point3 => {
  const [px, py] = [x - WRIST[0], y - WRIST[1]];
  return [px * REACH[0] + py * REACH[1], z - WRIST[2], px * PALM[0] + py * PALM[1]];
};
const fromHand = ([a, b, c]: Point3): Point3 => [WRIST[0] + a * REACH[0] + c * PALM[0], WRIST[1] + a * REACH[1] + c * PALM[1], WRIST[2] + b];

const hand = (a: number, b: number, c: number): number => {
  let d = egg(a, b, c, [0.75, 0, 0], [0.92, 0.82, 0.36]);
  d = join(d, limb(a, b, c, [0.35, 0.3, 0.12], [0.75, 0.62, 0.14], 0.3, 0.26), 0.25); // the ball of the thumb
  for (const { from, to, r } of FINGERS) d = join(d, limb(a, b, c, from, to, r, r * 0.86), 0.13);
  return d;
};

const arm: Shape = (x, y, z) => {
  let d = limb(x, y, z, SHOULDER, ELBOW, 0.78, 0.6);
  d = join(d, limb(x, y, z, ELBOW, WRIST, 0.62, 0.42), 0.35);
  const [a, b, c] = toHand(x, y, z);
  return a > -0.9 ? join(d, hand(a, b, c), 0.35) : d;
};

const leg: Shape = (x, y, z) => {
  let d = limb(x, y, z, HIP, KNEE, 1.05, 0.86);
  d = join(d, ball(x, y, z, [KNEE[0], KNEE[1] - 0.1, KNEE[2] - 0.05], 0.84), 0.3);
  d = join(d, limb(x, y, z, KNEE, ANKLE, 0.74, 0.47), 0.4);
  d = join(d, egg(x, y, z, [1.97, -0.7, 4.55], [0.72, 1.5, 0.8]), 0.4); // calf
  d = join(d, ball(x, y, z, [ANKLE[0], ANKLE[1] - 0.35, ANKLE[2] - 0.25], 0.55), 0.4);
  d = join(d, limb(x, y, z, [ANKLE[0], ANKLE[1] - 0.4, ANKLE[2] + 0.1], TOE, 0.56, 0.42), 0.4);
  d = join(d, egg(x, y, z, [2.17, -3.98, 6.2], [0.82, 0.42, 0.75]), 0.3);
  for (let i = 0; i < 5; i++) {
    const k = i / 4;
    const at: Point3 = [1.62 + 1.22 * k, -4.05 - 0.05 * k, 7.12 - 0.62 * k * k];
    d = join(d, limb(x, y, z, [at[0], at[1] + 0.05, at[2] - 0.45], at, 0.22, i ? 0.2 - 0.02 * i : 0.29), 0.1);
  }
  return d;
};

const neck: Shape = (x, y, z) => join(limb(x, y, z, [0, 5.6, -0.15], [0, 8.4, 0.05], 1.05, 0.95), egg(x, y, z, [0, 5.4, 0], [2.3, 1, 1.3]), 0.8);

// ─── Head ─────────────────────────────────────────────────────────────────────

const mirror = (shape: Shape): Shape => (x, y, z) => shape(Math.abs(x), y, z);
/** How far off the edge of his mouth, seen from in front. */
export const offMouth = (x: number, y: number): number => {
  const across = Math.abs(x) / MOUTH_AT.half;
  const up = Math.abs(y - MOUTH_AT.y);
  return across > 1 ? Math.hypot((across - 1) * MOUTH_AT.half, up) : up - MOUTH_AT.high * (1 - across * across);
};

const skull = mirror((x, y, z) => {
  let d = egg(x, y, z, [0, 0.95, -0.35], [3.3, 3.25, 3.3]);
  d = join(d, egg(x, y, z, [0, -1.05, 0.3], [2.8, 2.2, 2.55]), 1.4);
  d = join(d, ball(x, y, z, [1.62, -1.35, 1.5], 1.22), 1.1); // cheeks
  d = join(d, ball(x, y, z, [0, -2.75, 1.7], 0.6), 1.0); // chin
  d = join(d, egg(x, y, z, [0, -1.85, 1.95], [1.2, 0.8, 0.9]), 0.9); // muzzle
  d = join(d, limb(x, y, z, [0.5, 1.3, 2.35], [1.9, 1.25, 1.7], 0.3, 0.3), 1.0); // brow
  return d;
});
const face = mirror((x, y, z) => {
  let d = skull(x, y, z);
  // A soft hollow for the eye, then the seat of the lids themselves.
  d = cut(d, egg(x, y, z, [EYE_AT[0] + 0.04, EYE_AT[1], 3.2], [1.15, 1.0, 0.52]), 0.7);
  d = cut(d, ball(x, y, z, EYE_AT, EYE_SIZE - 0.02), 0.17);
  // Nose.
  let nose = limb(x, y, z, [0, -0.1, 2.45], [0, -0.8, 2.86], 0.2, 0.34);
  nose = join(nose, ball(x, y, z, [0, -0.93, 2.98], 0.43), 0.28);
  nose = join(nose, ball(x, y, z, [0.38, -1.0, 2.76], 0.3), 0.16);
  d = join(d, nose, 0.3);
  d = cut(d, egg(x, y, z, [0.22, -1.33, 2.95], [0.12, 0.13, 0.16]), 0.1);
  d = cut(d, limb(x, y, z, [0, -1.36, 3.0], [0, -1.55, 3.05], 0.07, 0.1), 0.12);
  // Lips, pushed out all round the mouth, which is modelled a little open.
  if (z > 0.8) {
    const off = offMouth(x, y);
    const full = y > MOUTH_AT.y ? 0.10 : 0.14;
    d -= full * Math.exp(-(((off - 0.17) / 0.17) ** 2)) * smooth(1.3, 1.9, z);
    d = cut(d, Math.max(off * 0.94, 0.9 - z), 0.05);
  }
  // Ears.
  let ear = egg(x, y, z, [3.28, -0.05, -0.35], [0.42, 1.05, 0.8]);
  ear = join(ear, ball(x, y, z, [3.1, -0.95, -0.1], 0.36), 0.3);
  ear = cut(ear, egg(x, y, z, [3.72, 0.08, 0.02], [0.42, 0.68, 0.52]), 0.18);
  ear = join(ear, limb(x, y, z, [3.35, -0.2, 0.15], [3.45, 0.2, -0.35], 0.12, 0.1), 0.15);
  return join(d, ear, 0.28);
});

/** Where the face is, looked at from in front. */
export const frontAt = (x: number, y: number): number => {
  let z = 5;
  for (let i = 0; i < 60; i++) {
    const d = skull(x, y, z);
    if (d < 0.004 || z < -1) break;
    z -= d * 0.8;
  }
  return z;
};

const curls = (x: number, y: number, z: number): number => {
  let near = 1;
  const s = 3.1;
  const [ix, iy, iz] = [Math.floor(x * s), Math.floor(y * s), Math.floor(z * s)];
  for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
    const [qx, qy, qz] = [ix + a, iy + b, iz + c];
    const r = Math.sin(qx * 127.1 + qy * 311.7 + qz * 74.7) * 43758.5453;
    const f = r - Math.floor(r);
    near = Math.min(near, Math.hypot(qx + 0.5 + 0.35 * Math.sin(f * 40) - x * s, qy + 0.5 + 0.35 * Math.sin(f * 71) - y * s, qz + 0.5 + 0.35 * Math.cos(f * 53) - z * s));
  }
  return near;
};
const hairline = (x: number, y: number, z: number): number => {
  const side = Math.abs(x);
  // High on the forehead, down past the temple, round the ear and across the nape.
  const front = 2.42 - 0.10 * side * side;
  const back = -1.9;
  const low = lerp(back, front, smooth(-0.9, 1.4, z));
  return (low - y) * 0.75;
};
const hair: Shape = (x, y, z) => meet(skull(x, y, z) - 0.24 + 0.16 * curls(x, y, z), hairline(x, y, z), 0.14);

/** His kufi: straight sides, a flat crown gone a little soft. */
const cap: Shape = (x, y, z) => {
  const r = Math.hypot(x, (z + 0.45) * 1.01);
  const brim = 1.98 + 0.13 * z;
  const crown = 5.0 - 0.022 * r * r + 0.03 * Math.sin(x * 1.3 + 1) * Math.sin(z * 1.5);
  let d = meet(r - 3.62 + 0.05 * (y - 2), y - crown, 0.42);
  d = meet(d, brim - y, 0.14);
  // The band, and the seam round the crown.
  d = join(d, meet(r - 3.69, Math.abs(y - brim - 0.5) - 0.5, 0.12), 0.06);
  d = join(d, Math.hypot(r - 3.36, y - crown - 0.02) - 0.09, 0.1);
  return cut(d, egg(x, y, z, [0, 1.2, -0.45], [3.38, 3.5, 3.38]), 0.1);
};

// ─── Clothes ──────────────────────────────────────────────────────────────────

const folds = (x: number, y: number, z: number, deep: number): number =>
  deep * (Math.sin(x * 2.1 + y * 1.1 + 1.3 * Math.sin(y * 0.9 + z)) * 0.6 + Math.sin(x * 1.1 - y * 2.7 + 0.8 * Math.sin(x * 1.7)) * 0.4);

const trunk: Shape = (x, y, z) => {
  let d = egg(x, y, z, [0, 4.6, -0.1], [2.35, 2.1, 1.65]);
  d = join(d, egg(x, y, z, [0, 2.45, 0.15], [2.2, 2.2, 1.95]), 1.2);
  d = join(d, egg(x, y, z, [0, 1.0, -0.2], [2.35, 1.3, 1.9]), 0.9);
  return d;
};
const shirt: Shape = (x, y, z) => {
  const side = Math.abs(x);
  let d = trunk(x, y, z) - 0.2;
  d = join(d, limb(side, y, z, [1.2, 5.85, -0.1], [2.25, 5.65, -0.1], 0.98, 1.02), 0.7);
  // It falls loose from the chest and gathers on his lap.
  d = join(d, egg(x, y, z, [0, 1.35, 0.55], [2.95, 1.15, 2.15]), 0.8);
  d += folds(x, y, z, 0.075) * smooth(6.2, 2.5, y);
  d = meet(d, 0.55 - y + 0.12 * Math.sin(x * 2.6), 0.18);
  // Neck, with a short opening down the front.
  const whole = d;
  const round = Math.hypot(x, z - 0.12) - 1.34;
  d = cut(d, Math.max(round, 4.6 - y), 0.06);
    // The hem round it.
  const ring = Math.max(Math.hypot(round - 0.03, whole + 0.02) - 0.17, 4.6 - y);
  return join(d, ring, 0.08);
};
const sleeve: Shape = (x, y, z) => {
  const end = on(SHOULDER, 1.95);
  const start = on(SHOULDER, -0.7);
  const { t } = along(x, y, z, start, end);
  let d = limb(x, y, z, start, end, 1.05, 1.22) + folds(x, y, z, 0.07) * smooth(0.1, 0.6, t);
  const past = (x - end[0]) * REACH[0] + (y - end[1]) * REACH[1] - 0.15;
  d = meet(d, past, 0.12);
  d = join(d, meet(limb(x, y, z, start, end, 1.1, 1.29), Math.abs(past + 0.2) - 0.2, 0.08), 0.05);
  return cut(d, limb(x, y, z, SHOULDER, on(SHOULDER, 3), 0.86, 1.05), 0.08);
};
/** Where his trousers stop, above the ankle. */
const HEM = -2.55;
/** His sokoto: loose, and long enough to cover his knees however he sits. */
const trousers: Shape = (x, y, z) => {
  const side = Math.abs(x);
  let d = egg(x, y, z, [0, 0.95, 0], [2.5, 1.2, 2.0]);
  d = join(d, limb(side, y, z, HIP, [KNEE[0], KNEE[1], KNEE[2] - 0.1], 1.28, 1.16), 0.5);
  const low: Point3 = [ANKLE[0] + 0.02, -3.4, ANKLE[2] + 0.05];
  d = join(d, limb(side, y, z, KNEE, low, 1.12, 1.12), 0.35);
  // Creased behind the knee, and hanging in soft folds below it.
  d += folds(x * 0.8, z * 0.9 + y * 0.7, y, 0.085);
  const end = HEM - y + 0.06 * Math.sin(side * 3 + z * 2);
  d = meet(d, end, 0.1);
  d = join(d, meet(limb(side, y, z, KNEE, low, 1.17, 1.18), Math.abs(end + 0.24) - 0.22, 0.08), 0.05);
  return cut(d, limb(side, y, z, [ANKLE[0], -1.4, ANKLE[2] + 0.05], [ANKLE[0], -4.4, ANKLE[2] + 0.05], 0.8, 0.95), 0.08);
};

// ─── His sister's clothes ─────────────────────────────────────────────────────

/** Her gown: one piece from the shoulders down over her knees, wide at the hem. */
const gown: Shape = (x, y, z) => {
  const side = Math.abs(x);
  const wide = Math.max(side - 1.25, 0);
  let d = trunk(x, y, z) - 0.18;
  d = join(d, limb(side, y, z, [1.2, 5.85, -0.1], [2.25, 5.65, -0.1], 0.95, 0.98), 0.7);
  d = join(d, egg(x, y, z, [0, 1.0, 0], [2.8, 1.45, 2.25]), 0.8);
  d = join(d, limb(wide, y, z, [0.35, 1.05, 0.3], [0.7, 0.95, 5.0], 1.35, 1.24), 0.7);
  d = join(d, limb(wide, y, z, [0.7, 0.95, 5.0], [0.95, -3.4, 5.0], 1.22, 1.5), 0.4);
  // Gathered at the waist, and hanging in long folds from her knees.
  d += 0.085 * Math.sin(x * 3.3 + 0.8 * Math.sin(z + y * 0.4)) * smooth(2.2, 0.4, y) + folds(x, y, z, 0.05);
  const end = -3.0 - y + 0.08 * Math.sin(side * 3 + z);
  d = meet(d, end, 0.1);
  return cut(d, limb(wide, y, z, [0.7, -1.1, 5.0], [0.95, -4.6, 5.0], 0.9, 1.32), 0.08);
};
const longSleeve: Shape = (x, y, z) => {
  const start = on(SHOULDER, -0.6);
  const end = on(SHOULDER, UPPER + FORE - 0.25);
  const { t } = along(x, y, z, start, end);
  let d = limb(x, y, z, start, end, 1.0, 0.66) + folds(x, y, z, 0.05) * smooth(0.1, 0.4, t);
  const past = (x - end[0]) * REACH[0] + (y - end[1]) * REACH[1];
  d = meet(d, past, 0.1);
  return cut(d, limb(x, y, z, on(SHOULDER, 4.4), on(SHOULDER, 6.4), 0.5, 0.62), 0.06);
};
/** Her hijab: close round her face, then loose over her shoulders. */
const veil: Shape = (x, y, z) => {
  const [hy, hz] = [y - HEAD_AT[1], z - HEAD_AT[2]];
  const side = Math.abs(x);
  let d = skull(x, hy, hz) - 0.36;
  d = join(d, egg(side, hy, hz, [2.7, -0.15, -0.35], [1.22, 1.8, 1.55]), 0.9);
  const turn = Math.atan2(x, z + 0.4);
  const cape = limb(x, y, (z + 0.05) * 1.22, [0, 8.3, 0], [0, 4.9, 0], 2.05, 3.35);
  const hang = smooth(8.4, 5.2, y);
  d = join(d, cape + 0.11 * hang * Math.sin(turn * 8 + Math.sin(y * 0.7)), 1.1);
  // Wound across under her chin.
  d += 0.055 * Math.sin((y + x * 0.55) * 4.2) * smooth(6.0, 7.2, y) * smooth(9.2, 8.2, y);
  d = meet(d, 3.55 + 0.5 * Math.cos(turn) - 0.12 * side - y, 0.12);
  const face = egg(x, hy, hz, [0, -0.32, 3.5], [2.62, 2.66, 3.0]);
  const whole = d;
  d = cut(d, face, 0.16);
  // The edge is folded under, so it is thicker.
  if (hz > 0.4) d = join(d, Math.hypot(face - 0.05, whole + 0.03) - 0.15, 0.1);
  d = cut(d, skull(x, hy, hz) - 0.09, 0.05);
  return cut(d, limb(x, y, z * 1.2, [0, 6.6, 0], [0, 2.0, 0], 1.4, 2.7), 0.1);
};

// ─── Colours ──────────────────────────────────────────────────────────────────

const SKIN: Point3 = [0.265, 0.112, 0.052];
const mix = (a: Point3, b: Point3, t: number): Point3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const LIGHT_SKIN: Point3 = [0.52, 0.27, 0.165];
const DARK_SKIN: Point3 = [0.135, 0.050, 0.026];
const FLUSH: Point3 = [0.36, 0.105, 0.058];
const LIP: Point3 = [0.34, 0.105, 0.075];

const paintHead = (x: number, y: number, z: number): Point3 => {
  const side = Math.abs(x);
  let c = SKIN;
  c = mix(c, FLUSH, 0.55 * Math.exp(-(((side - 1.75) / 0.8) ** 2) - ((y + 1.05) / 0.7) ** 2) * smooth(0, 1.5, z));
  c = mix(c, FLUSH, 0.5 * Math.exp(-(x * x + (y + 0.95) ** 2) / 0.35) * smooth(2, 3, z));
  c = mix(c, FLUSH, 0.45 * smooth(2.9, 3.4, side));
  // Shadowed lids.
  c = mix(c, DARK_SKIN, 0.55 * smooth(1.35, 0.95, Math.hypot(side - EYE_AT[0], (y - EYE_AT[1]) * 1.15)) * smooth(0.8, 1.6, z));
  if (z > 1.2 && y < -1.2) {
    const off = offMouth(x, y);
    const lip = smooth(0.42, 0.26, off) * smooth(1.35, 1.0, side);
    c = mix(c, y > MOUTH_AT.y ? mix(LIP, DARK_SKIN, 0.45) : LIP, lip * 0.9);
    // Inside.
    if (off < 0.02) c = mix([0.26, 0.035, 0.030], [0.05, 0.006, 0.006], smooth(2.7, 1.6, z));
  }
  return c;
};
const paintArm = (x: number, y: number, z: number, nx: number, ny: number, nz: number): Point3 => {
  const [a, , c] = toHand(x, y, z);
  let colour = SKIN;
  colour = mix(colour, DARK_SKIN, 0.4 * Math.exp(-(((a + FORE) / 0.45) ** 2))); // elbow
  if (a > -0.3) {
    const inside = nx * PALM[0] + ny * PALM[1] + nz * PALM[2];
    colour = mix(colour, DARK_SKIN, 0.35 * smooth(0.2, -0.6, inside) * Math.exp(-(((a - 1.35) / 0.25) ** 2)));
    colour = mix(colour, LIGHT_SKIN, smooth(-0.1, 0.55, inside) * smooth(-0.25, 0.25, a) * smooth(-0.3, 0, c));
  }
  return colour;
};
const paintLeg = (x: number, y: number, z: number, _nx: number, ny: number): Point3 => {
  let colour = mix(SKIN, DARK_SKIN, 0.45 * Math.exp(-((x - KNEE[0]) ** 2 + (y - KNEE[1]) ** 2 + (z - KNEE[2] - 0.7) ** 2) / 0.7));
  if (y < -3) colour = mix(colour, LIGHT_SKIN, smooth(-0.2, -0.75, ny) * smooth(-3.6, -4.1, y));
  return colour;
};
const plain = (): Point3 => [1, 1, 1];

// ─── Skeleton ─────────────────────────────────────────────────────────────────

const flipped = ([x, y, z]: Point3): Point3 => [-x, y, z];

export const createBones = () => {
  const bones: Bone[] = [];
  const rest = new Map<Bone, Vector3>();
  const ends: Array<{ a: Point3; b: Point3 }> = [];
  const names = new Map<string, Bone>();
  const add = (name: string, at: Point3, parent: string | null, to: Point3): Bone => {
    const bone = new Bone();
    bone.name = name;
    const where = new Vector3(...at);
    const from = parent ? names.get(parent)! : null;
    bone.position.copy(where);
    if (from) {
      bone.position.sub(rest.get(from)!);
      from.add(bone);
    }
    rest.set(bone, where);
    bones.push(bone);
    names.set(name, bone);
    ends.push({ a: at, b: to });
    return bone;
  };
  add("hips", [0, 1.0, 0], null, [0, 2.0, 0]);
  add("spine", [0, 2.2, -0.1], "hips", [0, 3.8, 0]);
  add("chest", [0, 4.1, -0.1], "spine", [0, 6.0, 0]);
  add("neck", [0, 6.7, -0.1], "chest", [0, 7.4, 0]);
  add("head", [0, 7.7, 0], "neck", [0, 10, 0]);
  for (const side of ["R", "L"] as const) {
    const put = side === "R" ? (p: Point3): Point3 => p : flipped;
    add(`shoulder${side}`, put([0.7, 5.7, -0.1]), "chest", put([1.7, 5.75, -0.1]));
    add(`upper${side}`, put(SHOULDER), `shoulder${side}`, put(ELBOW));
    add(`fore${side}`, put(ELBOW), `upper${side}`, put(WRIST));
    add(`hand${side}`, put(WRIST), `fore${side}`, put(fromHand([1.2, 0, 0])));
    for (const { name, from, to } of FINGERS) {
      const half: Point3 = [lerp(from[0], to[0], 0.5), lerp(from[1], to[1], 0.5), lerp(from[2], to[2], 0.5)];
      add(`${name}0${side}`, put(fromHand(from)), `hand${side}`, put(fromHand(half)));
      add(`${name}1${side}`, put(fromHand(half)), `${name}0${side}`, put(fromHand(to)));
    }
    add(`thigh${side}`, put(HIP), "hips", put(KNEE));
    add(`shin${side}`, put(KNEE), `thigh${side}`, put(ANKLE));
    add(`foot${side}`, put(ANKLE), `shin${side}`, put(TOE));
  }
  return { bones, ends, names, rest };
};
type Skeleton = ReturnType<typeof createBones>;

/** Ties each point to the nearest bones, sharing it between them near the joints. */
const tie = (geometry: BufferGeometry, { bones, ends }: Skeleton, wanted: (name: string) => boolean, soft: number): BufferGeometry => {
  const p = geometry.getAttribute("position");
  const indices = new Uint16Array(p.count * 4);
  const weights = new Float32Array(p.count * 4);
  const chosen = bones.map((bone, i) => ({ i, ...ends[i]!, use: wanted(bone.name) })).filter(({ use }) => use);
  for (let v = 0; v < p.count; v++) {
    const [x, y, z] = [p.getX(v), p.getY(v), p.getZ(v)];
    const near = chosen.map(({ i, a, b }) => ({ i, d: along(x, y, z, a, b).off })).sort((m, n) => m.d - n.d).slice(0, 4);
    const least = near[0]!.d;
    const strength = near.map(({ d }) => Math.exp(-(d - least) / soft));
    const total = strength.reduce((sum, w) => sum + w, 0);
    near.forEach(({ i }, n) => {
      indices[v * 4 + n] = i;
      weights[v * 4 + n] = strength[n]! / total;
    });
  }
  geometry.setAttribute("skinIndex", new BufferAttribute(indices, 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(weights, 4));
  return geometry;
};

const reflectX = (geometry: BufferGeometry): BufferGeometry => {
  const twin = geometry.clone();
  for (const name of ["position", "normal"]) {
    const attribute = twin.getAttribute(name);
    for (let i = 0; i < attribute.count; i++) attribute.setX(i, -attribute.getX(i));
  }
  const index = twin.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  return twin;
};

/** The other arm or leg, on the other side's bones. */
const mirrored = (geometry: BufferGeometry, skeleton: Skeleton): BufferGeometry => {
  const twin = reflectX(geometry);
  const ids = twin.getAttribute("skinIndex");
  for (let i = 0; i < ids.count; i++) for (let n = 0; n < 4; n++) {
    const name = skeleton.bones[ids.getComponent(i, n)]!.name;
    ids.setComponent(i, n, skeleton.bones.indexOf(skeleton.names.get(name.replace(/R$/, "L"))!));
  }
  return twin;
};

export interface AdeParts {
  head: BufferGeometry;
  hair: BufferGeometry;
  cap: BufferGeometry;
  teeth: BufferGeometry;
  tongue: BufferGeometry;
  brow: BufferGeometry;
  skin: BufferGeometry[];
  shirt: BufferGeometry[];
  trousers: BufferGeometry;
}

/**
 * `coarse` is 1 for the finest; bigger is lighter. Whatever is on the `shelf` is
 * used as it is, and the rest is shaped here, which takes seconds.
 */
export const buildAde = async (skeleton: Skeleton, coarse: number, breathe: () => Promise<void>, shelf?: Shelf): Promise<AdeParts> => {
  const make = async (shape: Shape, low: Point3, high: Point3, cell: number, reach: number, paint: Parameters<typeof toGeometry>[3], around: Shape = shape, lay?: Parameters<typeof toGeometry>[4]): Promise<BufferGeometry> => {
    const box = [low, high, cell * coarse] as const;
    const made = shelf?.take(shape, ...box) ?? sculpt(shape, ...box);
    shelf?.put?.(made, shape, around, reach, ...box);
    await breathe();
    const geometry = toGeometry(made, around, reach, paint, lay);
    await breathe();
    return geometry;
  };
  const head = await make(face, [-4, -4, -4], [4, 4.6, 4], 0.074, 0.9, paintHead);
  const curly = await make(hair, [-4, -2.4, -4.2], [4, 4.7, 3.6], 0.1, 0.3, plain);
  // Round the sides and then in across the crown, so the stitching runs on over the top.
  const kufi = await make(cap, [-4.2, 0.9, -4.8], [4.2, 5.6, 3.9], 0.105, 0.8, plain, cap, (x, y, z) => [Math.atan2(x, z + 0.45) / 3.14159, (y - 1.4 + Math.max(3.45 - Math.hypot(x, z + 0.45), 0)) / 7]);

  const teeth = await make((x, y, z) => {
    const off = egg(x, y, z, [0, -1.72, 0.9], [1.12, 5, 1.72]);
    let d = meet(Math.abs(off) - 0.07, Math.max(Math.abs(y + 1.66) - 0.2, 1.5 - z), 0.08);
    d += 0.03 * Math.exp(-((Math.abs(Math.sin((x * Math.PI) / 0.44)) / 0.2) ** 2)); // between each
    return d;
  }, [-1.4, -2.1, 1.3], [1.4, -1.3, 2.9], 0.05, 0.2, () => [0.8, 0.75, 0.66]);
  const tongue = await make((x, y, z) => cut(egg(x, y, z, [0, -2.38, 1.75], [0.72, 0.26, 0.85]), limb(x, y, z, [0, -2.0, 1], [0, -2.05, 2.9], 0.06, 0.06), 0.2), [-1, -2.9, 0.7], [1, -2, 2.8], 0.07, 0.3, () => [0.48, 0.10, 0.095]);

  const line = [0, 1, 2, 3, 4].map((i): Point3 => {
    const x = 0.62 + 0.36 * i;
    const y = 1.44 + 0.24 * Math.sin((i / 4) * 2.4);
    return [x, y, frontAt(x, y) + 0.04];
  });
  const brow = await make((x, y, z) => {
    let d = 9;
    for (let i = 0; i < 4; i++) d = join(d, limb(x, y, z, line[i]!, line[i + 1]!, 0.14 - 0.02 * i, 0.14 - 0.02 * (i + 1)), 0.05);
    return d - 0.05 + 0.06 * curls(x * 1.7, y * 1.2, z * 1.7);
  }, [0.2, 1.1, 1], [2.5, 2.4, 3.6], 0.06, 0.2, plain);

  const armR = tie(await make(arm, [1.2, -1.4, -1.6], [8.8, 6.8, 1.8], 0.085, 0.5, paintArm), skeleton, (n) => /R$/.test(n) && !/thigh|shin|foot/.test(n), 0.22);
  const legR = tie(await make((x, y, z) => meet(leg(x, y, z), y + 1.3, 0.1), [0, -4.8, 3.4], [3.4, -1, 7.8], 0.1, 0.5, paintLeg), skeleton, (n) => /(thigh|shin|foot)R$/.test(n), 0.3);
  const throat = tie(await make(neck, [-2.6, 5, -1.7], [2.6, 8.6, 1.7], 0.14, 0.8, () => SKIN), skeleton, (n) => /^(chest|neck|head)$/.test(n), 0.4);
  const other = (geometry: BufferGeometry): BufferGeometry => mirrored(geometry, skeleton);

  // Clothes hide what is under them, so shade them with that in mind.
  const dressed: Shape = (x, y, z) => Math.min(shirt(x, y, z), trousers(x, y, z), egg(x, y, z, [0, 9.6, 0.4], [2.7, 2.3, 2.7]));
  const top = tie(await make(shirt, [-3.6, 0, -2.6], [3.6, 7.4, 3.2], 0.095, 1.4, plain, dressed, (x, y, z) => [Math.atan2(x, z + 1.2) * 3, y]), skeleton, (n) => /^(hips|spine|chest|shoulder.)$/.test(n), 0.7);
  const sleeveR = tie(await make(sleeve, [0.9, 2.4, -1.8], [5.2, 7.2, 1.6], 0.1, 0.7, plain, sleeve, (x, y, z) => {
    const a = (x - SHOULDER[0]) * REACH[0] + (y - SHOULDER[1]) * REACH[1];
    return [Math.atan2(-((x - SHOULDER[0]) * PALM[0] + (y - SHOULDER[1]) * PALM[1]), z) * 1.25 + 11, a];
  }), skeleton, (n) => n === "shoulderR" || n === "upperR", 0.45);
  const bottom = tie(await make(trousers, [-3.7, -3.1, -2.4], [3.7, 2.8, 6.7], 0.115, 1.0, plain, dressed, (x, y, z) => [x + z * 0.3, z - y]), skeleton, (n) => /^(hips|thigh.|shin.)$/.test(n), 0.34);

  return { head, hair: curly, cap: kufi, teeth, tongue, brow, skin: [armR, other(armR), legR, other(legR), throat], shirt: [top, sleeveR, other(sleeveR)], trousers: bottom };
};

export interface SisterParts {
  gown: BufferGeometry;
  sleeves: BufferGeometry[];
  veil: BufferGeometry;
}

/** What his little sister wears. The rest of her is made as he is, only smaller. */
export const buildSister = async (skeleton: Skeleton, coarse: number, breathe: () => Promise<void>, shelf?: Shelf): Promise<SisterParts> => {
  const make = async (shape: Shape, low: Point3, high: Point3, cell: number, reach: number, around: Shape, lay: Parameters<typeof toGeometry>[4]): Promise<BufferGeometry> => {
    const box = [low, high, cell * coarse] as const;
    const made = shelf?.take(shape, ...box) ?? sculpt(shape, ...box);
    shelf?.put?.(made, shape, around, reach, ...box);
    await breathe();
    const geometry = toGeometry(made, around, reach, plain, lay);
    await breathe();
    return geometry;
  };
  const dressed: Shape = (x, y, z) => Math.min(gown(x, y, z), veil(x, y, z));
  const long = tie(await make(gown, [-3.8, -3.5, -2.8], [3.8, 7.2, 7.0], 0.125, 1.2, dressed, (x, y, z) => [x, y - z * 0.8]), skeleton, (n) => /^(hips|spine|chest|shoulder.|thigh.|shin.)$/.test(n), 0.55);
  const right = tie(await make(longSleeve, [1.0, 1.4, -1.6], [7.4, 7.2, 1.5], 0.11, 0.6, longSleeve, (x, y, z) => {
    const a = (x - SHOULDER[0]) * REACH[0] + (y - SHOULDER[1]) * REACH[1];
    return [Math.atan2(-((x - SHOULDER[0]) * PALM[0] + (y - SHOULDER[1]) * PALM[1]), z) * 1.1 + 11, a];
  }), skeleton, (n) => n === "shoulderR" || n === "upperR" || n === "foreR", 0.35);
  const over = tie(await make(veil, [-4.4, 1.9, -4.4], [4.4, 15.4, 4.6], 0.115, 1.0, veil, (x, y, z) => [Math.atan2(x, z) * 3, y]), skeleton, (n) => /^(chest|neck|head|shoulder.|upper.)$/.test(n), 0.6);
  // Round her face it goes wherever her head goes.
  const [at, ids, shares] = [over.getAttribute("position"), over.getAttribute("skinIndex"), over.getAttribute("skinWeight")];
  const headBone = skeleton.bones.indexOf(skeleton.names.get("head")!);
  for (let i = 0; i < at.count; i++) {
    const k = smooth(6.9, 8.5, at.getY(i));
    for (let n = 0; n < 4; n++) shares.setComponent(i, n, shares.getComponent(i, n) * (1 - k));
    const own = [0, 1, 2, 3].find((n) => ids.getComponent(i, n) === headBone) ?? 3;
    const lost = ids.getComponent(i, own) === headBone ? 0 : shares.getComponent(i, own);
    ids.setComponent(i, own, headBone);
    shares.setComponent(i, own, (lost ? 0 : shares.getComponent(i, own)) + k + lost);
  }
  return { gown: long, sleeves: [right, mirrored(right, skeleton)], veil: over };
};

/** Where each hand is flat, the ways its palm and fingers point at rest. */
export const HAND_REST = (side: 1 | -1): { fingers: Vector3; palm: Vector3 } => ({
  fingers: new Vector3(REACH[0] * side, REACH[1], 0),
  palm: new Vector3(PALM[0] * side, PALM[1], 0),
});
