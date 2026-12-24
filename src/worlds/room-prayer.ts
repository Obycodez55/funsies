import { type BufferAttribute, type BufferGeometry, Mesh, PlaneGeometry, type ShaderMaterial, Vector3 } from "three";
import { clamp, smooth } from "../shared/math";
import type { Ade } from "./ade";
import type { Step } from "./ade-feet";
import { SUNSET } from "./island-hours";
import { createStock, FLOOR, KIND, SEAT } from "./room-set";
import { stoolAt } from "./room-spots";

/**
 * When he prays, by the sun over Lagos: before sunrise, past noon, mid-afternoon,
 * just after sunset, and once it is dark.
 */
export const PRAYERS = [5.2, 12.9, 16.1, SUNSET + 0.05, 19.75];
/** Come in this long after, and you still find him at it. */
const WITHIN_HOURS = 0.6;
/** Mecca from here is 63 degrees east of north. The far window looks just south of west, so it lies behind you, a little to the right. */
export const QIBLA = 0.28;

/** Which prayer it is time for, counted from the start of the first day, or null between them. */
export const prayerAt = (hour: number): number | null => {
  const day = Math.floor(hour / 24);
  const i = PRAYERS.findIndex((at) => hour - day * 24 >= at && hour - day * 24 < at + WITHIN_HOURS);
  return i < 0 ? null : day * PRAYERS.length + i;
};

const ofDay = (hour: number): number => ((hour % 24) + 24) % 24;
/** The middle of the night, when both of them are in bed. */
export const isDeep = (hour: number): boolean => ofDay(hour) > 22.6 || ofDay(hour) < PRAYERS[0]!;
/** Nobody is still in bed for the night by now. */
export const isDay = (hour: number): boolean => ofDay(hour) > 5.95 && ofDay(hour) < 21;

/** Where something held in both hands is. */
export const held = (child: Ade, out: Vector3, high = 3.45, ahead = 4.1): Vector3 => child.root.localToWorld(out.set(0, high, ahead));

// ─── The mat ─────────────────────────────────────────────────────────────────

const LONG = 15.2;
const WIDE = 8.8;
const THICK = 0.27;
const CORE = 0.4;
const STEPS = 72;

export interface Mat {
  mesh: Mesh;
  /** Rolled up at 0, flat at 1. It opens away from whoever lays it. */
  lay(k: number): void;
  dispose(): void;
}
export const createMat = (material: ShaderMaterial, size = 1): Mat => {
  const stock = createStock();
  stock.add(new PlaneGeometry(WIDE, LONG, 6, STEPS), null, 0xffffff, KIND.rug);
  const shape: BufferGeometry = stock.finish();
  const at = shape.getAttribute("position") as BufferAttribute;
  const across = Float32Array.from({ length: at.count }, (_, i) => at.getX(i));
  const along = Float32Array.from({ length: at.count }, (_, i) => at.getY(i) + LONG / 2);
  const mesh = new Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.scale.setScalar(size);
  let laid = -1;
  return {
    mesh,
    lay(k) {
      if (k === laid) return;
      laid = k;
      const flat = k * LONG;
      const outer = Math.sqrt(CORE * CORE + ((LONG - flat) * THICK) / Math.PI);
      for (let i = 0; i < at.count; i++) {
        const s = along[i]!;
        if (s <= flat) at.setXYZ(i, across[i]!, 0.02 * Math.sin(s * 1.7) * Math.sin(across[i]!), -s);
        else {
          const r = Math.sqrt(Math.max(outer * outer - ((s - flat) * THICK) / Math.PI, CORE * CORE * 0.5));
          const turn = (6.2832 * (outer - r)) / THICK;
          at.setXYZ(i, across[i]!, outer - r * Math.cos(turn), -flat - r * Math.sin(turn));
        }
      }
      at.needsUpdate = true;
      shape.computeVertexNormals();
    },
    dispose: () => shape.dispose(),
  };
};

/** Where one of them prays, and where the mat is the rest of the time. */
export interface PrayerPlace {
  mat: Mat;
  /** Where they stand on it. */
  on: readonly [number, number];
  kept: Vector3;
  keptTurn: number;
  /** Where to stand to take it, and which way to face. */
  from: readonly [number, number];
  face: number;
}
const DIR = [Math.sin(QIBLA), Math.cos(QIBLA)] as const;
const back = ([x, z]: readonly [number, number], by: number): [number, number] => [x - DIR[0] * by, z - DIR[1] * by];

/** Everything about praying but the prayer: fetching the mat, laying it out, and putting it away after. */
export const createPrayerSteps = (child: Ade, place: PrayerPlace) => {
  const { mat, on, kept, keptTurn, from, face } = place;
  /** The near end of the mat, just behind their heels. */
  const flat = new Vector3();
  const stand = (): [number, number] => back(on, 7.0 * child.scale);
  const mark = (): void => {
    const [x, z] = back(on, 3.4 * child.scale);
    flat.set(x, FLOOR + 0.1, z);
  };
  const spare = new Vector3();
  const carry = (): void => {
    held(child, mat.mesh.position, 2.6, 4.3);
    mat.mesh.rotation.y = child.root.rotation.y + Math.PI;
  };
  /** Between where it is kept and his hands. */
  const lift = (k: number): void => {
    held(child, spare, 2.6, 4.3);
    mat.mesh.position.lerpVectors(kept, spare, smooth(0, 1, k));
    const turn = child.root.rotation.y + Math.PI;
    mat.mesh.rotation.y = keptTurn + Math.atan2(Math.sin(turn - keptTurn), Math.cos(turn - keptTurn)) * smooth(0, 1, k);
  };
  /** From his hands to flat on the floor. */
  const spread = (k: number): void => {
    held(child, spare, 2.6, 4.3);
    mat.mesh.position.lerpVectors(spare, flat, smooth(0, 0.35, k));
    mat.mesh.rotation.y = QIBLA + Math.PI;
    mat.lay(smooth(0.3, 1, k));
  };
  const store = (): void => {
    mat.lay(0);
    mat.mesh.position.copy(kept);
    mat.mesh.rotation.y = keptTurn;
  };
  store();
  return {
    on, store,
    ready(): void {
      mark();
      spread(1);
      mat.mesh.position.copy(flat);
    },
    down: (): Step[] => [
      { go: from, run: mark }, { face }, { wait: 0.6, arms: "hold", during: lift },
      { go: stand(), during: carry }, { face: QIBLA, during: carry },
      { wait: 1.5, arms: "down", during: spread },
      { go: [on[0], on[1]], arms: "swing", pace: 9 }, { face: QIBLA }, { wait: 0.7 },
    ],
    up: (): Step[] => [
      { as: "stand" }, { go: stand(), pace: 9, backwards: true }, { face: QIBLA },
      { wait: 1.4, arms: "down", during: (k) => spread(1 - k) },
      { go: from, arms: "hold", during: carry }, { face, during: carry },
      { wait: 0.6, during: (k) => (k < 1 ? lift(1 - k) : store()) }, { wait: 0.1, arms: "swing" },
    ],
  };
};
export type PrayerSteps = ReturnType<typeof createPrayerSteps>;

// ─── The stool ───────────────────────────────────────────────────────────────

/** How far back it goes to clear the floor. */
const CLEAR = [7.0, -24.0] as const;
const BY = [SEAT.x, SEAT.z + 4.5] as const;
const END = [BY[0] + CLEAR[0], BY[1] + CLEAR[1]] as const;
const AWAY = Math.atan2(CLEAR[0], CLEAR[1]);

/** He pushes it out of the way to use the floor, and drags it back to sit down. */
export const createStool = (mesh: Mesh, child: Ade) => {
  let away = false;
  const at = (k: number): void => {
    mesh.position.set(CLEAR[0] * k, 0, CLEAR[1] * k);
    [stoolAt.x, stoolAt.z] = [SEAT.x + mesh.position.x, SEAT.z + mesh.position.z];
  };
  const follow = (): void => {
    const k = clamp((child.root.position.z - BY[1]) / CLEAR[1], 0, 1);
    at(k);
  };
  return {
    offset: mesh.position,
    get away(): boolean {
      return away;
    },
    put(to: boolean): void {
      away = to;
      at(to ? 1 : 0);
    },
    /** Off it, and out of the way where there isn't room for both. */
    leave: (clear: boolean): Step[] => (child.base.stand ? [] : away || !clear ? [{ as: "stand", at: away ? undefined : BY }] : [
      { as: "stand", at: BY }, { face: AWAY, run: () => (away = true) }, { wait: 0.3, arms: "push" },
      { go: END, pace: 10, during: follow }, { wait: 0.15, arms: "swing" },
    ]),
    /** And sits down. */
    fetch: (): Step[] => !away ? [{ go: BY }, { face: 0 }, { as: "sit", at: [SEAT.x, SEAT.z] }] : [
      { go: END }, { face: AWAY }, { wait: 0.3, arms: "push" },
      { go: BY, pace: 10, backwards: true, during: follow }, { wait: 0.1, arms: "swing", run: () => (away = false) },
      { face: 0 }, { as: "sit", at: [SEAT.x, SEAT.z] },
    ],
  };
};
export type Stool = ReturnType<typeof createStool>;
