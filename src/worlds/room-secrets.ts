import { type BufferGeometry, Group, Matrix4, Mesh, type Scene, Shape, ShapeGeometry, type ShaderMaterial, Vector3 } from "three";
import { clamp, lerp, smooth } from "../shared/math";
import { hasFound, type Secret } from "../shared/finds";
import { createGoat, forRoom } from "./goat";
import { line, ringOf, YOU } from "./room-extras";
import { BED_AT, CHEST_AT, createStock, FLOOR, KIND, ROOM, type Stock } from "./room-set";

/** What Ajoke makes of the things you find, and who has been eating it. */

type Stroke = readonly [number, Array<[number, number]>];
const [YELLOW, BLACK, BROWN, RED, BLUE, GREEN, GREY, ORANGE] = [0xe0a01e, 0x1c1c22, 0x6b3a20, 0xc2375a, 0x2272b8, 0x2f8f3f, 0x77736c, 0xd0561c];

/** A goat, as she draws one. `s` is its size; it looks left, or right if `s` is less than 0 across. */
const goaty = (x: number, y: number, s: number, way = 1): Stroke[] => {
  const p = (points: Array<[number, number]>): Array<[number, number]> => points.map(([a, b]) => [x + a * s * way, y + b * s]);
  return [
    [BROWN, p(ringOf(0, 0, 0.52, 0.6))],
    ...[-0.36, -0.14, 0.16, 0.38].map((a): Stroke => [BROWN, p([[a, -0.24], [a * 1.08, -0.5], [a * 1.08, -0.78]])]),
    [BROWN, p([[-0.4, 0.18], [-0.56, 0.5]])],
    [BROWN, p(ringOf(-0.68, 0.62, 0.24, 0.8))],
    [GREY, p([[-0.6, 0.8], [-0.52, 1.02], [-0.34, 1.08]])],
    [GREY, p([[-0.74, 0.8], [-0.74, 1.04], [-0.6, 1.18]])],
    [GREY, p([[-0.76, 0.42], [-0.82, 0.26], [-0.78, 0.16]])],
    [BLACK, p([[-0.78, 0.66], [-0.68, 0.66]])],
    [BROWN, p([[0.5, 0.1], [0.68, 0.34]])],
  ];
};
const star = (x: number, y: number): Stroke[] => [[YELLOW, [[x - 0.13, y], [x + 0.13, y]]], [YELLOW, [[x, y - 0.13], [x, y + 0.13]]]];

/** `hint` is all there is of it until you have found it. In the order they hang. */
const SHEETS: ReadonlyArray<{ of: Secret; bitten?: boolean; hint: Stroke[]; done: Stroke[] }> = [
  {
    of: "danfo",
    hint: [[YELLOW, [[-0.75, 0.15], [-0.5, 0.35], [-0.3, 0.05], [-0.05, 0.36], [0.2, 0.06], [0.45, 0.34], [0.62, 0.1]]], [BLACK, [[-0.6, -0.1], [0, -0.14], [0.6, -0.08]]]],
    done: [
      [YELLOW, [[-1, -0.45], [-1, 0.45], [0.75, 0.45], [1.05, 0], [1.05, -0.45], [-1, -0.45]]],
      [YELLOW, [[-0.9, -0.3], [-0.6, 0.0], [-0.4, -0.35], [-0.1, 0.0], [0.15, -0.35], [0.45, 0.0], [0.7, -0.35], [0.9, -0.05]]],
      [BLACK, [[-0.98, 0.08], [0, 0.05], [1.0, 0.08]]],
      [BLACK, ringOf(-0.55, -0.52, 0.2)], [BLACK, ringOf(0.6, -0.52, 0.2)],
      [BLUE, [[-0.75, 0.18], [-0.75, 0.36], [-0.35, 0.36], [-0.35, 0.18]]], [BLUE, [[0.0, 0.18], [0.0, 0.36], [0.4, 0.36], [0.4, 0.18]]],
      [ORANGE, ringOf(0.65, 1.05, 0.24)], [GREY, ringOf(0.65, 1.05, 0.46, 0.22)], ...star(-0.8, 1.1), ...star(-0.1, 0.9), ...star(-0.6, -1.15), ...star(0.7, -1.1),
    ],
  },
  {
    of: "moon-goat",
    hint: [[GREY, [[-1.2, -0.9], [-0.6, -0.35], [0, -0.18], [0.6, -0.35], [1.2, -0.9]]], [BROWN, [[-0.16, -0.12], [-0.2, 0.2], [-0.4, 0.34]]], [BROWN, [[0.12, -0.12], [0.18, 0.2], [0.4, 0.32]]]],
    done: [[GREY, [[-1.3, -1.1], [-0.7, -0.6], [0, -0.42], [0.7, -0.6], [1.3, -1.1]]], [GREY, ringOf(-0.55, -0.98, 0.16)], [GREY, ringOf(0.4, -0.85, 0.12)], ...goaty(0.1, 0.18, 0.78), [BLUE, ringOf(0.9, 1.15, 0.24)], ...star(-1.0, 1.2), ...star(-0.2, 1.3), ...star(1.1, 0.35)],
  },
  {
    of: "thief",
    hint: [[RED, [[1.1, -1.2], [0.6, -0.8], [0.35, -0.2], [0.05, 0.2], [-0.35, 0.2], [-0.45, -0.1], [-0.2, -0.22]]]],
    done: [
      [RED, ringOf(0.35, 0.25, 0.55)], [BLACK, ringOf(0.17, 0.35, 0.1)], [BLACK, ringOf(0.55, 0.35, 0.1)],
      ...[0, 0.3, 0.6, 0.85].map((x): Stroke => [RED, [[x, -0.25], [x * 1.1, -0.65], [x * 0.95 + 0.05, -0.95], [x * 1.25, -1.25]]]),
      [RED, [[-0.12, 0.05], [-0.55, -0.1], [-0.85, 0.3]]],
      [BLACK, [[-1.05, 1.2], [-1.05, 0.35], [-0.85, 0.55], [-0.68, 0.25], [-0.56, 0.32], [-0.7, 0.62], [-0.42, 0.66], [-1.05, 1.2]]],
    ],
  },
  {
    of: "island-goat",
    hint: [[ORANGE, [[-1.1, -0.7], [0, 0.0], [1.1, -0.7]]], ...[-0.3, -0.12, 0.14, 0.32].map((x): Stroke => [BROWN, [[x, 0.05 - Math.abs(x) * 0.5], [x, 0.42]]])],
    done: [[BROWN, [[-0.8, -1.25], [-0.8, -0.65], [0.8, -0.65], [0.8, -1.25]]], [ORANGE, [[-1.15, -0.7], [0, -0.1], [1.15, -0.7], [-1.15, -0.7]]], [YELLOW, [[-0.2, -1.2], [-0.2, -0.85], [0.2, -0.85], [0.2, -1.2]]], ...goaty(0.12, 0.55, 0.7), [YELLOW, ringOf(1.0, 1.15, 0.22)]],
  },
  {
    of: "coconut-crab",
    hint: [[BROWN, ringOf(0, 0, 0.42, 0.85)], [ORANGE, [[-0.3, -0.36], [-0.55, -0.55], [-0.5, -0.75]]], [ORANGE, [[0.3, -0.36], [0.55, -0.55], [0.5, -0.75]]]],
    done: [
      [BROWN, ringOf(0, 0.3, 0.55, 0.85)], [BROWN, [[-0.35, 0.45], [-0.1, 0.15], [0.05, 0.55], [0.3, 0.2]]],
      [ORANGE, [[-0.75, -0.2], [0, -0.05], [0.75, -0.2], [0.5, -0.5], [-0.5, -0.5], [-0.75, -0.2]]],
      ...[-1, 1].flatMap((s): Stroke[] => [
        [ORANGE, [[s * 0.7, -0.2], [s * 1.1, 0.1], [s * 1.0, 0.4]]], [ORANGE, ringOf(s * 1.02, 0.52, 0.14)],
        [ORANGE, [[s * 0.5, -0.48], [s * 0.85, -0.65], [s * 0.9, -0.95]]], [ORANGE, [[s * 0.25, -0.5], [s * 0.4, -0.75], [s * 0.4, -1.0]]], [BLACK, ringOf(s * 0.18, -0.26, 0.05)],
      ]),
      [YELLOW, [[-1.3, -1.1], [0, -1.18], [1.3, -1.1]]],
    ],
  },
  {
    of: "washing",
    hint: [[GREY, [[-1.25, 0.5], [-0.4, 0.3], [0.4, 0.3], [1.25, 0.5]]], [BLUE, [[-0.8, 0.95], [-0.88, 0.75]]], [BLUE, [[-0.1, 1.0], [-0.18, 0.8]]], [BLUE, [[0.7, 0.95], [0.62, 0.75]]]],
    done: [
      [GREY, [[-1.3, 0.55], [-0.4, 0.35], [0.4, 0.35], [1.3, 0.55]]],
      [RED, [[-0.95, 0.42], [-0.95, -0.3], [-0.35, -0.35], [-0.35, 0.34]]], [YELLOW, [[0.35, 0.34], [0.35, -0.2], [0.95, -0.15], [0.95, 0.45]]],
      [GREY, [[-1.2, 1.0], [-0.9, 1.25], [-0.5, 1.1], [-0.1, 1.3], [0.3, 1.1], [0.0, 0.92], [-1.2, 1.0]]],
      ...[-1.0, -0.55, -0.1, 0.35, 0.8].map((x): Stroke => [BLUE, [[x, 0.86], [x - 0.08, 0.66]]]),
      [BROWN, ringOf(-0.05, -0.55, 0.17)], [BROWN, [[-0.05, -0.72], [-0.05, -1.05], [-0.2, -1.3]]], [BROWN, [[-0.05, -1.05], [0.12, -1.3]]], [BROWN, [[-0.35, -0.62], [-0.05, -0.85], [0.35, -0.5]]],
    ],
  },
  {
    of: "sea-danfo",
    hint: [[YELLOW, [[-1.0, -0.8], [-1.0, -0.2], [0.3, -0.2]]], [BLACK, [[-0.95, -0.5], [0.1, -0.5]]], [BLUE, ringOf(0.6, 0.2, 0.12)], [BLUE, ringOf(0.75, 0.65, 0.16)], [BLUE, ringOf(0.55, 1.1, 0.1)]],
    done: [
      [YELLOW, [[-1.1, -0.75], [-1.1, 0.2], [0.8, 0.2], [1.1, -0.25], [1.1, -0.75], [-1.1, -0.75]]], [BLACK, [[-1.08, -0.5], [0, -0.53], [1.08, -0.5]]],
      [BLACK, ringOf(-0.6, -0.85, 0.18)], [BLACK, ringOf(0.6, -0.85, 0.18)],
      ...[-0.7, -0.1, 0.5].flatMap((x): Stroke[] => [[ORANGE, ringOf(x, -0.12, 0.17, 0.7)], [ORANGE, [[x - 0.17, -0.12], [x - 0.3, -0.02], [x - 0.3, -0.22], [x - 0.17, -0.12]]]]),
      [BLUE, [[-1.3, 0.95], [-0.9, 1.1], [-0.5, 0.95], [-0.1, 1.1], [0.3, 0.95], [0.7, 1.1], [1.2, 0.95]]], [BLUE, ringOf(0.9, 0.5, 0.1)], [BLUE, ringOf(-0.8, 0.55, 0.12)],
    ],
  },
  {
    of: "sandal",
    hint: [[BLACK, ringOf(0, 0.1, 0.5)], [BLACK, ringOf(0, 0.1, 0.38)], [ORANGE, [[-1.2, 0.35], [-0.6, 0.0], [0, -0.12], [0.6, 0.0], [1.2, 0.35]]]],
    done: [
      [BLACK, ringOf(-0.4, 0.55, 0.45)], [BLACK, ringOf(-0.4, 0.55, 0.32)], [BLACK, ringOf(-0.4, 0.55, 0.18)], [ORANGE, [[-1.3, 0.8], [-0.8, 0.45], [-0.4, 0.33], [0.1, 0.45], [0.55, 0.8]]],
      [BLUE, [[0.2, 0.1], [0.35, -0.1]]], [BLUE, [[0.45, 0.25], [0.65, 0.05]]],
      [GREY, ringOf(0.45, -0.7, 0.62, 0.55)], [BLUE, [[0.15, -0.95], [0.6, -0.68], [0.25, -0.42]]], [BLUE, [[0.6, -0.68], [0.85, -0.68]]],
      ...star(1.05, 1.1), ...star(-1.1, -0.4),
    ],
  },
  {
    of: "nepa",
    hint: [[BLACK, [[0, 1.4], [0, 0.6]]], [GREY, ringOf(0, 0.22, 0.34, 1.1)], [GREY, [[-0.12, 0.55], [0.12, 0.55]]]],
    done: [
      [BLACK, [[0, 1.45], [0, 1.0]]], [YELLOW, ringOf(0, 0.7, 0.28, 1.1)],
      ...[-2.6, -2.0, -1.1, -0.5].map((a): Stroke => [YELLOW, [[0.45 * Math.cos(a), 0.7 + 0.45 * Math.sin(a)], [0.7 * Math.cos(a), 0.7 + 0.7 * Math.sin(a)]]]),
      ...([[-0.62, 1, BLUE], [0.62, 0.78, RED]] as const).flatMap(([x, s, tone]): Stroke[] => [
        [BROWN, ringOf(x, -0.35 * s - 0.05, 0.2 * s)], [tone, [[x, -0.6 * s], [x, -1.0 * s]]], [tone, [[x - 0.42 * s, 0.05], [x, -0.65 * s], [x + 0.42 * s, 0.05]]],
        [BROWN, [[x - 0.2 * s, -1.35 * s], [x, -1.0 * s], [x + 0.2 * s, -1.35 * s]]],
      ]),
    ],
  },
  {
    of: "peekaboo",
    // Two hands, and nobody.
    hint: [-0.42, 0.42].flatMap((x): Stroke[] => [[BROWN, ringOf(x, -0.1, 0.26, 1.1)], ...[-0.2, 0, 0.2].map((d): Stroke => [BROWN, [[x + d * 0.8, 0.16], [x + d * 1.3, 0.62]]])]),
    done: [
      [BROWN, ringOf(0, 0, 0.72, 1.05)], [BLUE, [[-0.72, 0.42], [-0.62, 0.95], [0.62, 0.95], [0.72, 0.42], [-0.72, 0.42]]],
      [BLACK, ringOf(-0.27, 0.1, 0.12)], [BLACK, ringOf(0.27, 0.1, 0.12)], [RED, ringOf(0, -0.38, 0.2, 0.8)],
      ...[-1, 1].flatMap((s): Stroke[] => [[BROWN, ringOf(s * 1.12, 0.1, 0.17, 1.1)], ...[-0.13, 0, 0.13].map((d): Stroke => [BROWN, [[s * 1.12 + d, 0.28], [s * 1.12 + d * 1.6, 0.58]]])]),
      [ORANGE, [[-0.9, 1.15], [-1.05, 1.38]]], [ORANGE, [[0, 1.15], [0, 1.42]]], [ORANGE, [[0.9, 1.15], [1.05, 1.38]]],
    ],
  },
  {
    of: "dizzy",
    hint: [[BLUE, ringOf(0, -0.45, 0.42)], [GREY, [[-0.75, -0.35], [-0.5, 0.2], [0, 0.4], [0.5, 0.2], [0.75, -0.35]]], [GREY, [[0.5, -0.2], [0.75, -0.35], [0.88, -0.08]]]],
    done: [
      [YELLOW, ringOf(-0.1, -0.35, 0.55, 0.8)], [YELLOW, ringOf(0.45, 0.2, 0.34)], [BLACK, [[0.76, 0.24], [1.1, 0.12], [0.76, 0.06]]],
      [BLACK, [[0.36, 0.3], [0.52, 0.14]]], [BLACK, [[0.52, 0.3], [0.36, 0.14]]], [BROWN, [[-0.6, -0.3], [-1.05, -0.05]]],
      [BLACK, [[-0.2, -0.78], [-0.3, -1.15]]], [BLACK, [[0.05, -0.78], [0.2, -1.12]]],
      [GREY, ringOf(0.45, 0.82, 0.55, 0.3)], ...star(0.0, 1.0), ...star(0.95, 1.0), ...star(0.45, 0.7),
      [BLUE, ringOf(-0.95, 0.95, 0.24)], [GREY, ringOf(-0.95, 0.95, 0.4, 0.4)],
    ],
  },
  {
    of: "shutters",
    hint: [[BLUE, [[-0.75, -0.8], [-0.75, 0.75], [-0.08, 0.75], [-0.08, -0.8], [-0.75, -0.8]]], [YELLOW, [[0.1, 0.6], [0.1, -0.65]]]],
    done: [
      [BLUE, [[-0.95, -0.85], [-0.95, 0.75], [-0.1, 0.75], [-0.1, -0.85], [-0.95, -0.85]]], [BLUE, [[0.35, 0.72], [1.0, 0.95], [1.0, -1.05], [0.35, -0.82], [0.35, 0.72]]],
      ...[-0.4, 0, 0.4].map((y): Stroke => [BLUE, [[-0.85, y], [-0.2, y]]]),
      [YELLOW, [[-0.02, 0.72], [0.27, 0.72]]], [YELLOW, [[-0.02, -0.82], [0.27, -0.82]]], [BLACK, ringOf(0.12, 0.1, 0.13)], [BLACK, [[0.0, 0.42], [0.24, 0.32]]],
      [RED, [[-1.2, 1.05], [-1.38, 1.3]]], [RED, [[-0.5, 1.05], [-0.5, 1.38]]], [RED, [[0.2, 1.05], [0.35, 1.32]]],
    ],
  },
  {
    of: "jupiter",
    // Four strings, and one with nothing on it.
    hint: [
      [GREY, [[-1.15, 1.05], [0, 1.15], [1.15, 1.05]]],
      ...([[-1.0, 0.35, 0.2, RED], [-0.35, 0.0, 0.26, YELLOW], [0.95, 0.3, 0.17, BLUE]] as const).flatMap(([x, y, r, tone]): Stroke[] => [[GREY, [[x, 1.08], [x, y + r]]], [tone, ringOf(x, y, r)]]),
      [GREY, [[0.35, 1.1], [0.35, 0.2], [0.42, -0.05]]],
    ],
    done: [...YOU],
  },
  {
    of: "pluto",
    hint: [[BROWN, ringOf(0.75, -0.95, 0.17)], ...star(-0.9, 1.0), ...star(-0.2, 0.4), ...star(0.8, 1.1), ...star(-0.8, -0.5)],
    done: [
      [BROWN, ringOf(0, -0.1, 0.72)], [ORANGE, [[0, -0.55], [-0.36, -0.16], [-0.3, 0.1], [-0.12, 0.12], [0, -0.02], [0.12, 0.12], [0.3, 0.1], [0.36, -0.16], [0, -0.55]]],
      [BLACK, [[-0.42, 0.42], [-0.16, 0.3]]], [BLACK, [[0.42, 0.42], [0.16, 0.3]]],
      [BLUE, [[0.62, 0.55], [0.72, 0.36], [0.6, 0.32], [0.62, 0.55]]], ...star(-1.0, 1.15), ...star(1.05, 1.1), ...star(-1.05, -1.1), ...star(1.0, -1.0),
    ],
  },
  { of: "room-goat", bitten: true, hint: [], done: [...goaty(0.2, -0.4, 0.85), [BLACK, [[-0.55, 0.02], [-0.78, -0.02], [-0.8, -0.32], [-0.56, -0.3], [-0.55, 0.02]]]] },
];

const [WIDE, TALL] = [3.0, 3.3];
/** How big they hang, and how many to a row. */
const [SCALE, ACROSS] = [0.78, 5];
/** Hangs from its top edge. */
const sheetShape = (bitten: boolean): BufferGeometry => {
  const shape = new Shape();
  const [w, h] = [WIDE / 2, TALL / 2];
  shape.moveTo(-w, -h);
  shape.lineTo(w, -h);
  if (bitten) {
    shape.lineTo(w, 0.35);
    // Three mouthfuls.
    shape.absarc(w - 0.1, 0.62, 0.3, -1.2, 2.6, true);
    shape.absarc(w - 0.62, 0.98, 0.3, -0.9, 2.9, true);
    shape.absarc(w - 1.12, 1.4, 0.32, -0.7, 2.4, true);
    shape.lineTo(0, h);
  } else shape.lineTo(w, h);
  shape.lineTo(-w, h);
  return new ShapeGeometry(shape, 8);
};
const strokes = (stock: Stock, all: readonly Stroke[], place: Matrix4): void => {
  for (const [tone, points] of all) stock.add(line(points), place.clone().multiply(new Matrix4().makeScale(1, 1, 0.35)), tone, KIND.paper);
};

/** A sheet for each thing there is to find: finished once you have, and until then only begun. */
export const createSecretsWall = (things: ShaderMaterial, say: (what: "paper", strong: number) => void) => {
  const root = new Group();
  const sheets = SHEETS.map(({ of, bitten = false, hint, done }, i) => {
    const mesh = new Mesh<BufferGeometry, ShaderMaterial>(undefined, things);
    const slant = 0.06 * Math.sin(i * 2.1 + 2);
    mesh.position.set(20.0 + (i % ACROSS) * 2.6 + 0.08 * Math.sin(i * 4), 9.5 - Math.floor(i / ACROSS) * 2.8 + 0.10 * Math.sin(i * 2.7), ROOM.back + 0.12);
    mesh.scale.setScalar(SCALE);
    mesh.rotation.z = slant;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    root.add(mesh);
    return { of, bitten, hint, done, mesh, finished: null as boolean | null, stir: 9 };
  });
  const middle = new Vector3();
  let time = 0;
  const flutter = (of: Secret): void => {
    const sheet = sheets.find((one) => one.of === of)!;
    if (sheet.stir > 1.5) sheet.stir = 0;
    say("paper", 0.4);
  };
  return {
    root,
    /** She has been busy while you were out. */
    refresh(): void {
      for (const sheet of sheets) {
        const finished = hasFound(sheet.of);
        if (sheet.finished === finished) continue;
        const stock = createStock();
        const place = new Matrix4().makeTranslation(0, -TALL / 2, 0);
        stock.add(sheetShape(sheet.bitten), place, 0xd9cdb0, KIND.paper);
        strokes(stock, finished ? sheet.done : sheet.hint, place);
        sheet.mesh.geometry.dispose();
        sheet.mesh.geometry = stock.finish();
        // The ones you haven't seen finished are the first to stir.
        if (sheet.finished === false) sheet.stir = 0;
        sheet.finished = finished;
      }
    },
    flutter,
    get busy(): boolean {
      return sheets.some(({ stir }) => stir < 1.5);
    },
    /** One still to be found, or null if there are none. */
    unfinished(): Secret | null {
      const left = sheets.filter(({ of }) => !hasFound(of));
      return left.length ? left[Math.floor(Math.random() * left.length)]!.of : null;
    },
    at(of: Secret): Vector3 {
      const { mesh } = sheets.find((one) => one.of === of)!;
      return middle.copy(mesh.position).setY(mesh.position.y - (TALL * SCALE) / 2);
    },
    /** The sheet you are pointing at. */
    find(eye: Vector3, way: Vector3): { of: Secret; at: Vector3; far: number } | null {
      const far = (ROOM.back - eye.z) / Math.min(way.z, -0.01);
      const [x, y] = [eye.x + way.x * far, eye.y + way.y * far];
      const met = sheets.find(({ mesh: { position: p } }) => Math.abs(x - p.x) < (WIDE * SCALE) / 2 && y < p.y && y > p.y - TALL * SCALE);
      return met ? { of: met.of, at: new Vector3(x, y, ROOM.back), far } : null;
    },
    update(dt: number): void {
      time += dt;
      sheets.forEach((sheet, i) => {
        sheet.stir += dt;
        const lifted = sheet.stir < 2.4 ? Math.exp(-sheet.stir * 1.5) * Math.abs(Math.sin(sheet.stir * 8)) * smooth(0, 0.1, sheet.stir) : 0;
        sheet.mesh.rotation.x = -0.02 - 0.008 * Math.sin(time * 0.9 + i) - 0.62 * lifted;
      });
    },
    dispose(): void {
      for (const { mesh } of sheets) mesh.geometry.dispose();
    },
  };
};
export type SecretsWall = ReturnType<typeof createSecretsWall>;

const SIZE = 4.7;
const HOP_SECONDS = 0.4;
const LANDS_SECONDS = 0.13;
type Place = readonly [number, number, number];
const BED_TOP: Place = [BED_AT.x + 0.4, FLOOR + 6.0, BED_AT.z + 4.5];
const CHEST_TOP: Place = [CHEST_AT.x + 1.3, FLOOR + 5.7, CHEST_AT.z + 2];
const FLOOR_BY_BED: Place = [-18.5, FLOOR, -29];
/** Out past the glass, under the bottom of it. */
const OUT: readonly Place[] = [[-17, FLOOR, -12], [-15, FLOOR - 9, 5]];

/** It has got in. It is on the bed, and that was her drawing. */
export const createRoomGoat = (things: ShaderMaterial, calls: () => { bleat(side?: number, loud?: number): void } | null) => {
  const goat = createGoat(forRoom(KIND.cloth), () => things);
  const { root } = goat;
  root.scale.setScalar(SIZE);
  root.visible = false;
  for (const mesh of goat.meshes) {
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
  }
  // What is left of the drawing, hanging out of its mouth.
  const stock = createStock();
  const small = new Matrix4().makeRotationZ(0.35).setPosition(0.02, -0.30, 0);
  const scale = new Matrix4().makeScale(0.17, 0.17, 0.17);
  stock.add(sheetShape(true), small.clone().multiply(scale), 0xe2d6ba, KIND.paper);
  stock.add(sheetShape(true).rotateY(Math.PI), small.clone().multiply(scale).multiply(new Matrix4().makeTranslation(0, 0, -0.05)), 0xcfc3a6, KIND.paper);
  strokes(stock, [[RED, ringOf(-0.4, 0.1, 0.5)], [BLUE, [[-1, -1], [-0.3, -0.8], [0.4, -1.05], [1, -0.8]]]], small.clone().multiply(scale));
  const paper = new Mesh(stock.finish(), things);
  paper.frustumCulled = false;
  paper.renderOrder = 1;
  paper.position.set(0, -0.04, 0.345);
  goat.neck.add(paper);

  const head = new Vector3(0, -99, 0);
  const [from, to] = [new Vector3(), new Vector3()];
  let path: Place[] = [];
  let into = 0;
  let going = false;
  let perch: "bed" | "chest" = "bed";
  let time = 0;
  let bounce = 9;
  const facing = (): number => (perch === "bed" ? 0.95 : 1.25);
  let turn = facing();
  const bleat = (loud: number): void => {
    goat.bleat();
    calls()?.bleat(clamp(root.position.x / ROOM.half, -0.8, 0.8), loud);
  };
  const setOff = (along: Place[]): void => {
    path = along;
    into = 0;
    from.copy(root.position);
  };
  return {
    root,
    /** Where its head is, to be looked at. */
    head,
    get here(): boolean {
      return root.visible && !going;
    },
    get busy(): boolean {
      return path.length > 0 || bounce < 1;
    },
    /** How you find it. */
    put(here: boolean): void {
      path = [];
      going = false;
      perch = "bed";
      turn = facing();
      root.visible = here;
      root.position.set(...BED_TOP);
      if (!here) head.y = -99;
    },
    /** In over the sill, behind his back. */
    comeIn(): void {
      if (root.visible) return bleat(0.8);
      root.visible = true;
      going = false;
      perch = "bed";
      root.position.set(...OUT.at(-1)!);
      setOff([OUT[0]!, FLOOR_BY_BED, BED_TOP]);
    },
    /** Somewhere to be. */
    leave(): void {
      if (!root.visible || going) return;
      going = true;
      setOff([FLOOR_BY_BED, ...OUT]);
    },
    bleat,
    poke(): void {
      bleat(0.9);
      if (path.length) return;
      perch = perch === "bed" ? "chest" : "bed";
      setOff([perch === "bed" ? BED_TOP : CHEST_TOP]);
    },
    find(eye: Vector3, way: Vector3): { at: Vector3; far: number } | null {
      if (!root.visible) return null;
      let best: { at: Vector3; far: number } | null = null;
      for (const [up, r] of [[0.72, 0.5], [1.32, 0.34]] as const) {
        const at = root.position.clone().setY(root.position.y + up * SIZE);
        const far = to.copy(at).sub(eye).dot(way);
        if (to.addScaledVector(way, -far).length() < r * SIZE && (!best || far < best.far)) best = { at, far };
      }
      return best;
    },
    update(dt: number, you: Vector3): void {
      if (!root.visible) return;
      time += dt;
      bounce += dt;
      let want = facing();
      if (path.length) {
        into += dt;
        to.set(...path[0]!);
        const k = clamp(into / HOP_SECONDS, 0, 1);
        root.position.lerpVectors(from, to, k);
        // All four feet at once, and stiff about it.
        root.position.y = lerp(from.y, to.y, k) + (2.6 + Math.max(to.y - from.y, 0) * 0.35) * 4 * k * (1 - k);
        want = Math.atan2(to.x - from.x, to.z - from.z);
        if (into > HOP_SECONDS + LANDS_SECONDS) {
          path.shift();
          from.copy(to);
          into = 0;
          if (!path.length) {
            bounce = 0;
            if (going) {
              root.visible = going = false;
              head.y = -99;
              return;
            }
          }
        }
      }
      turn += Math.atan2(Math.sin(want - turn), Math.cos(want - turn)) * (1 - Math.exp(-dt * 12));
      root.rotation.y = turn;
      paper.rotation.set(0.12 * Math.sin(time * 8.2) - 0.1, 0.25 * Math.sin(time * 1.7), 0.10 * Math.sin(time * 4.1));
      goat.update(dt, you);
      goat.neck.getWorldPosition(head);
    },
    addTo(casts: Scene): void {
      casts.add(root);
    },
    dispose(): void {
      for (const mesh of goat.meshes) mesh.geometry.dispose();
      paper.geometry.dispose();
    },
  };
};
export type RoomGoat = ReturnType<typeof createRoomGoat>;
