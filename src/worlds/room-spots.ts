import { Vector3 } from "three";
import { BED_AT, CHEST_AT, CORNER, DESK_AT, FLOOR, HERS, SEAT, scopeAt, SUWE } from "./room-set";

type Spot = [number, number];

/** Where everything happens. On a narrow screen it is all drawn in to where you can see it. */
export const spots = {
  narrow: false,
  /** Where each of them stands on their mat. */
  pray: [CORNER.x, CORNER.z] as Spot,
  prayHer: [CORNER.x - 9, CORNER.z - 6] as Spot,
  /** Where he kneels to read, where the Qur'an is open, and where the two of them are when he teaches her. */
  read: [CORNER.x, CORNER.z] as Spot,
  book: new Vector3(CORNER.x, FLOOR + 0.1, CORNER.z + 6.8),
  teach: [CORNER.x + 4, CORNER.z] as Spot,
  learn: [CORNER.x - 4.6, CORNER.z + 1.2] as Spot,
  /** Beside his stool, for whoever wants to be near him. */
  beside: [-5.4, -13.5] as Spot,
  /** Behind him, for copying him. */
  behind: [-3.4, -19.5] as Spot,
  /** Where he unrolls his mattress. */
  bed: [-2, -22] as Spot,
  /** At her low table. */
  table: [HERS.x, HERS.z] as Spot,
  /** Right up to the glass, one for each of them. */
  glass: [8.5, -5.4] as Spot,
  glassHer: [-6.5, -4.6] as Spot,
  /** Where the ball is kicked about. */
  pitch: [12, -27] as Spot,
  pitchHer: [-13, -25] as Spot,
  window: [9.6, -46] as Spot,
  /** The far end of the chalk, and this end. */
  hopFrom: [SUWE.x, SUWE.z - 10.5] as Spot,
  hopTo: [SUWE.x, SUWE.z + 10.5] as Spot,
  /** Where he throws his shadows from: the middle of the wall behind. */
  stage: new Vector3(-9, 6.5, 0),
};

export const drawIn = (narrow: boolean): void => {
  spots.narrow = narrow;
  const { x } = SEAT;
  const set = (to: Spot, wide: Spot, thin: Spot): void => void ([to[0], to[1]] = narrow ? thin : wide);
  set(spots.pray, [CORNER.x, CORNER.z], [x - 0.8, -19]);
  set(spots.prayHer, [CORNER.x - 9, CORNER.z - 6], [x - 5.5, -29]);
  set(spots.read, [CORNER.x, CORNER.z], [x, -17]);
  if (narrow) spots.book.set(x, FLOOR + 0.1, -10.2);
  else spots.book.set(CORNER.x, FLOOR + 0.1, CORNER.z + 6.8);
  set(spots.teach, [CORNER.x + 4, CORNER.z], [x + 3.2, -17]);
  set(spots.learn, [CORNER.x - 4.6, CORNER.z + 1.2], [x - 3.8, -16]);
  set(spots.beside, [-5.4, -13.5], [x - 6.2, -16.5]);
  set(spots.behind, [-3.4, -19.5], [x - 4.4, -21]);
  set(spots.bed, [-2, -22], [x + 7.5, -23]);
  set(spots.glass, [8.5, -5.4], [x + 3.2, -4.6]);
  set(spots.glassHer, [-6.5, -4.6], [x - 3.4, -4.4]);
  set(spots.pitch, [12, -27], [x + 5, -30]);
  set(spots.pitchHer, [-13, -25], [x - 7, -26]);
  [scopeAt.x, scopeAt.z] = narrow ? [13.4, -43.5] : [16.6, -42.5];
  [scopeWay.x, scopeWay.z] = [scopeAt.x, scopeAt.z];
};

const scopeWay = { x: scopeAt.x, z: scopeAt.z, r: 3.4 };
/** What they walk round: the middle of each, and how wide it is to someone on foot. */
export const inTheWay: Array<{ x: number; z: number; r: number; gone?: boolean }> = [
  { x: SEAT.x, z: SEAT.z, r: 6.3 },
  { x: HERS.x, z: HERS.z + 5, r: 6.6 },
  { x: DESK_AT.x, z: DESK_AT.z, r: 7.4 },
  { x: BED_AT.x, z: BED_AT.z + 4, r: 8.5 },
  { x: BED_AT.x, z: BED_AT.z - 5, r: 8.5 },
  { x: CHEST_AT.x, z: CHEST_AT.z, r: 5.6 },
  scopeWay,
];
/** His stool, which moves. */
export const stoolAt = inTheWay[0]!;
