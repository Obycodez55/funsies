import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Euler, Group, ImageBitmapLoader, InstancedMesh, LinearFilter, LinearMipmapLinearFilter,
  Matrix4, NoColorSpace, Quaternion, ShaderMaterial, SRGBColorSpace, Texture, Vector3, type Material, type Mesh, type Object3D,
} from "three";
import { IS_TOUCH, LIGHT_SET } from "../shared/device";
import { fileAt } from "../shared/files";
import { clamp, smooth } from "../shared/math";
import type { AppContext } from "../shared/types";
import { SEA_Y } from "./fall-path";
import { free } from "./island-green";
import { BOULDERS, createSolid, FALLS, FIRE_AT, HOUSE_PLACE, land, PALMS, put } from "./island-land";
import { LIGHTING } from "./island-look";
import { addBall, createRandom } from "./island-shapes";
import { passes, type Pickable } from "./island-touch";

/**
 * Real things, scanned or modelled closely by others, from Poly Haven (CC0):
 * boulders, driftwood, ferns, broad leaves, and what stands outside the house.
 * Slimmed down for here, and lit by the island's own light.
 *
 * They come after the island is built. Drawn ones stand in for the biggest
 * until then, and stay if these never come.
 */

type Uniforms = Record<string, { value: unknown }>;

/** What each is made of. Wood and stone go dark where the sea wets them. */
const SKINS = {
  boulder: { bump: 1.5, wets: true },
  trunk: { bump: 1.3, wets: true },
  plant: { bump: 0.8, leafy: true, sway: 0.30, polish: 0.12 },
  fern: { bump: 0.7, leafy: true, sway: 0.42 },
  basket: { bump: 1.2 },
  shell: { bump: 0.8, polish: 0.30 },
  board: { bump: 1.0, polish: 0.16 },
  stool: { bump: 1.0 },
} satisfies Record<string, { bump: number; wets?: boolean; leafy?: boolean; sway?: number; polish?: number }>;
type Skin = keyof typeof SKINS;

/** Every shape in the file, and its skin. */
const PARTS = {
  boulder: "boulder", trunk: "trunk", plant0: "plant", plant1: "plant", plant2: "plant", fern0: "fern", fern1: "fern",
  basket: "basket", lid: "basket", shell: "shell", board: "board", seeds: "board", stool: "stool",
} as const satisfies Record<string, Skin>;
type Part = keyof typeof PARTS;

const FOLDER = `/models/island/${LIGHT_SET ? "light/" : ""}`;
/** How long they take to come in, if you are there to see it. */
const FADE_SECONDS = 1.4;
/** Each point: where it is, which way it faces, which loose piece it is part of, and its place on the picture. */
const POINT_BYTES = 16;

const createSkin = (uniforms: Uniforms, of: Skin, tone: Texture, bump: Texture, here: { value: number }, rattle: { value: number }): ShaderMaterial => {
  const { bump: rough, wets = false, leafy = false, sway = 0, polish = 0.05 }: { bump: number; wets?: boolean; leafy?: boolean; sway?: number; polish?: number } = SKINS[of];
  return new ShaderMaterial({
    side: DoubleSide,
    // Leaves are cut out by their picture: this keeps the cut edge smooth.
    alphaToCoverage: leafy,
    defines: leafy ? { LEAFY: 1 } : {},
    uniforms: {
      ...uniforms, uTone: { value: tone }, uBump: { value: bump }, uHere: here, uRattle: rattle,
      uRough: { value: rough }, uWets: { value: wets ? 1 : 0 }, uSway: { value: sway }, uPolish: { value: polish },
    },
    vertexShader: /* glsl */ `
      attribute float aPiece;
      uniform mat4 uShadowFrom;
      uniform float uTime, uCasting, uSway, uRattle;
      varying vec3 vPlace, vNormal;
      varying vec2 vAt;
      varying float vOwn;
      void main() {
        vec3 p = position;
        // Loose pieces jump about when it is knocked, each in its own time.
        if (uRattle > 0.0) {
          float beat = uTime * (15.0 + 9.0 * fract(aPiece * 7.31)) + aPiece * 40.0;
          p.y += uRattle * abs(sin(beat)) * (0.012 + 0.022 * fract(aPiece * 3.7));
          p.xz += uRattle * vec2(sin(beat * 0.7), cos(beat * 0.9)) * 0.004;
        }
        float bend = uSway * p.y;
        p = (instanceMatrix * vec4(p, 1.0)).xyz;
        float gust = 0.55 + 0.45 * sin(uTime * 0.31 + p.x * 0.05);
        float t = uTime * 1.6 + p.x * 0.9 + p.z * 0.7;
        p.xz += bend * gust * vec2(0.36 * sin(t) + 0.12, 0.22 * sin(t * 0.83 + 1.0));
        vPlace = p;
        vNormal = mat3(instanceMatrix) * normal;
        vAt = uv;
        vOwn = fract(sin(dot(instanceMatrix[3].xz, vec2(12.99, 78.23))) * 43758.5);
        gl_Position = uCasting > 0.5 ? uShadowFrom * vec4(p, 1.0) : projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTone, uBump;
      uniform float uHere, uRough, uWets, uPolish;
      varying vec3 vPlace, vNormal;
      varying vec2 vAt;
      varying float vOwn;
      ${LIGHTING}
      void main() {
        vec2 along = dFdx(vAt), down = dFdy(vAt);
        vec3 px = dFdx(vPlace), py = dFdy(vPlace);
        float high = vPlace.y - (${SEA_Y.toFixed(3)});
        // They come in a dot at a time.
        if (uHere < 1.0 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) >= uHere) discard;
        vec4 tone = texture2D(uTone, vAt);
        float solid_ = 1.0;
        #ifdef LEAFY
          // Thin leaves would melt away as they get further off, so they are filled out again.
          vec2 size = vec2(textureSize(uTone, 0));
          float far = max(0.5 * log2(max(dot(along * size, along * size), dot(down * size, down * size))), 0.0);
          float a = tone.a * (1.0 + 0.25 * far);
          solid_ = clamp((a - 0.5) / max(fwidth(a), 0.001) + 0.5, 0.0, 1.0);
          // The shadows and the reflection have no smooth edges to give.
          if (solid_ < (uCasting > 0.5 || uLooker.y < ${SEA_Y.toFixed(3)} ? 0.5 : 0.04)) discard;
        #endif
        if (uCasting > 0.5) { gl_FragColor = vec4(1.0); return; }
        if (high < 0.0) discard;
        vec3 look = uLooker - vPlace;
        float away = length(look);
        look /= away;
        vec3 normal = normalize(vNormal);
        float side = 1.0;
        #ifdef LEAFY
          // Leaves have two sides. Solid things only show one.
          if (dot(normal, look) < 0.0) side = -1.0;
          normal *= side;
        #endif
        vec3 flat_ = normal;
        // The picture's own across and up, found from how it lies on the shape.
        vec3 q1 = cross(py, normal), q0 = cross(normal, px);
        vec3 across = q1 * along.x + q0 * down.x, up = q1 * along.y + q0 * down.y;
        float size_ = max(dot(across, across), dot(up, up));
        if (size_ > 0.0) {
          vec2 lean = (texture2D(uBump, vAt).rg * 2.0 - 1.0) * uRough;
          normal = normalize(normal + (across * lean.x - up * lean.y) * inversesqrt(size_) * side);
        }
        vec3 base = tone.rgb;
        float wet = 0.0, open = 1.0;
        bool leafy = false;
        #ifdef LEAFY
          leafy = true;
          // No two quite the same green, and by moonlight more shape than colour.
          base *= mix(vec3(0.74, 0.84, 0.80), vec3(1.30, 1.14, 0.90), vOwn);
          base = mix(base, dot(base, vec3(0.3, 0.6, 0.1)) * vec3(0.62, 0.86, 0.92), 0.62 * uMoon);
        #else
          base *= 0.90 + 0.20 * vOwn;
          wet = uWets * smoothstep(0.42, 0.10, high + 0.5 * (tone.g - 0.4));
          base *= 1.0 - 0.5 * wet;
        #endif
        gl_FragColor = vec4(lit(base, normal, flat_, look, away, open, wet, uPolish + 0.26 * wet, leafy), solid_);
      }`,
  });
};

const at = (x: number, z: number, above = 0): Vector3 => new Vector3(x, SEA_Y + land(x, z) + above, z);
/** In the house's own space. The yard is a step below its floor. */
const YARD = -0.3;
const byHouse = (x: number, y: number, z: number, turn = new Euler(), size = 1): Matrix4 => HOUSE_PLACE.clone().multiply(put(x, y, z, turn, size));

/** Lying along the ground from one place to another. */
const lying = (from: Vector3, to: Vector3, roll: number, size: number): Matrix4 => {
  const turn = new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), to.clone().sub(from).normalize());
  turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), roll));
  return new Matrix4().compose(from.clone().lerp(to, 0.5), turn, new Vector3(size, size, size));
};

const BASKET = { x: 0.32, z: 2.98, size: 2.3, turn: 0.5 };
const BASKET_PLACE = byHouse(BASKET.x, YARD, BASKET.z, new Euler(0, BASKET.turn, 0), BASKET.size);
const BOARD = { x: -1.1, y: 0.22, z: 2.44, size: 1.35 };
/** Where each can be touched. */
export const BASKET_AT = new Vector3(BASKET.x, YARD + 0.24, BASKET.z).applyMatrix4(HOUSE_PLACE);
export const BOARD_AT = new Vector3(BOARD.x, BOARD.y, BOARD.z).applyMatrix4(HOUSE_PLACE);

/** Where every one of them goes. */
const arrange = (): Record<Part, Matrix4[]> => {
  const places: Record<Part, Matrix4[]> = { boulder: [], trunk: [], plant0: [], plant1: [], plant2: [], fern0: [], fern1: [], basket: [], lid: [], shell: [], board: [], seeds: [], stool: [] };
  BOULDERS.forEach(([x, z, size, sink = 0.35], i) => {
    const scale = size * 0.98;
    // Turned every way, so you don't see it is always the same one.
    const turn = new Euler(0.16 * Math.sin(i * 2.3), i * 2.4 + 0.6, 0.16 * Math.cos(i * 3.1));
    places.boulder.push(put(x, SEA_Y + Math.max(land(x, z), -0.5) - 0.10 * scale - sink * scale * 0.55, z, turn, scale));
  });

  places.trunk.push(
    lying(at(-9.5, -17.3, 0.02), at(-12.4, -18.1, 0.10), 0.4, 1.2),
    lying(at(-4.9, -17.9, -0.02), at(-2.2, -17.3, 0.02), 2.2, 0.95),
    // One to sit on, by the fire.
    lying(at(FIRE_AT.x - 2.0, FIRE_AT.z - 0.4, 0.06), at(FIRE_AT.x - 1.1, FIRE_AT.z - 2.0, 0.08), 1.2, 0.72),
    lying(at(-13.4, -8.6, 0), at(-15.4, -7.2, 0.02), 3.0, 0.9),
  );

  const random = createRandom(2027);
  const plant = (kinds: readonly Part[], x: number, z: number, size: number): void => {
    const kind = kinds[Math.floor(random() * kinds.length) % kinds.length]!;
    places[kind].push(put(x, SEA_Y + land(x, z) - 0.02, z, new Euler(0.10 * (random() - 0.5), random() * Math.PI * 2, 0.10 * (random() - 0.5)), size));
  };
  const LEAVES = ["plant0", "plant1", "plant2"] as const;
  const FERNS = ["fern0", "fern1"] as const;
  // Either side of the house, and at its corners.
  for (const [x, z, size] of [[-3.15, 1.75, 2.3], [-2.75, 2.5, 1.7], [-3.3, 0.6, 2.6], [-3.2, -0.6, 2.2], [2.95, 2.35, 1.9], [3.15, 1.5, 2.4], [-3.75, 2.2, 1.5], [3.6, 2.4, 1.4]] as const) {
    const foot = new Vector3(x, 0, z).applyMatrix4(HOUSE_PLACE);
    plant(LEAVES, foot.x, foot.z, size);
  }
  /** Tries places inside a box until so many suit. */
  const scatter = (kinds: readonly Part[], count: number, [x0, x1, z0, z1]: readonly [number, number, number, number], [low, high]: readonly [number, number], [small, big]: readonly [number, number]): void => {
    for (let i = 0, tries = 0; i < count && tries < count * 30; tries++) {
      const [x, z] = [x0 + (x1 - x0) * random(), z0 + (z1 - z0) * random()];
      const ground = land(x, z);
      if (ground < low || ground > high || !free(x, z, -0.2)) continue;
      plant(kinds, x, z, small + (big - small) * random());
      i++;
    }
  };
  const share = LIGHT_SET ? 0.6 : 1;
  // The foot of the hill, and along the edge of the grass.
  scatter(LEAVES, 22 * share, [-14, 1, -32, -21], [1.0, 2.6], [1.5, 2.8]);
  scatter(LEAVES, 8 * share, [8, 13, -30, -21], [1.0, 2.2], [1.4, 2.4]);
  scatter(FERNS, 14 * share, [-22, -17, -18, -4], [0.9, 2.2], [1.3, 2.2]);
  // Under the palms.
  for (const [x, z] of PALMS.slice(0, 5)) scatter(FERNS, 6 * share, [x - 2.2, x + 2.2, z - 1.6, z + 2.2], [0.75, 3.2], [1.2, 2.1]);
  // Beside the falls, where it is always wet, and round the pool.
  for (const s of [-1, 1]) {
    scatter(FERNS, 15 * share, [FALLS.x + s * 2.7, FALLS.x + s * 6.5, FALLS.lip - 3.4, FALLS.lip + 1.5], [0.3, 9], [1.5, 2.8]);
    scatter(LEAVES, 6 * share, [FALLS.x + s * 3.2, FALLS.x + s * 7, FALLS.lip - 4, FALLS.lip - 1], [0.5, 3], [1.6, 2.8]);
  }

  // Outside the house: the basket, and a game somebody has just got up from.
  places.basket.push(BASKET_PLACE);
  places.lid.push(BASKET_PLACE);
  for (const part of ["board", "seeds"] as const) places[part].push(byHouse(BOARD.x, BOARD.y, BOARD.z, new Euler(0, 0.05, 0), BOARD.size));
  places.stool.push(byHouse(-0.95, YARD, 3.22, new Euler(0, 0.5, 0), 1.0), byHouse(-1.85, YARD, 3.12, new Euler(0, -0.3, 0), 0.95));

  for (const [x, z, turn, size] of [[-1.0, -16.75, 0.8, 2.6], [-13.0, -6.2, 2.4, 2.2], [4.4, -17.2, -0.5, 2.0]] as const) places.shell.push(put(x, SEA_Y + land(x, z) - 0.01, z, new Euler(0.1, turn, 0.06), size));
  return places;
};

/** The lid on the basket, then resting against its side. In the basket's own space. */
const SHUT = { at: new Vector3(0, 0.186, 0), turn: new Quaternion() };
const OPEN = { at: new Vector3(0.149, 0.0994, -0.0351), turn: new Quaternion(0.3216, 0.6707, -0.4062, 0.5309) };
/** How far in front of these a bird can stand and not take the touch, in metres. */
const YIELDS = 2;
const LID_SECONDS = 0.75;
const RATTLE_SECONDS = 1.1;

/** Mangoes, for whoever looks inside. */
const buildFruit = (): BufferGeometry => {
  const solid = createSolid();
  for (const [i, [x, y, z]] of ([[-0.040, 0.112, 0.022], [0.036, 0.115, 0.034], [0.004, 0.118, -0.042], [-0.052, 0.096, -0.038], [0.055, 0.098, -0.028], [0.002, 0.142, 0.006]] as const).entries()) {
    addBall(solid, [x, y + 0.036, z], [0.034, 0.030, 0.042], [0xe39a24, 0xd8661f, 0xb9b02e, 0xe08a22, 0xc94f24, 0xeaa92c][i]!, 12);
  }
  return solid.finish();
};

export interface Models {
  /** What casts a shadow and is reflected. Empty until they come. */
  group: Group;
  /** Fetches them and gets them ready, a little at a time. */
  /** `practise` gets them ready for wherever else the island is drawn. */
  load(context: AppContext, practise: (things: Object3D) => Promise<void>): Promise<void>;
  tick(dt: number, seen: boolean): void;
  basket: Pickable;
  board: Pickable;
  readonly busy: boolean;
  /** Lifts the lid off, or puts it back. True if it is coming off. */
  lift(): boolean;
  rattle(): void;
  dispose(): void;
}

/** `standIns` is what makes way for them. */
export const createModels = (uniforms: Uniforms, surface: Material, standIns: Object3D, eye: Vector3): Models => {
  const group = new Group();
  const here = { value: 0 };
  const [still, rattling] = [{ value: 0 }, { value: 0 }];
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const textures: Texture[] = [];
  const meshes: InstancedMesh[] = [];
  let lid: InstancedMesh | null = null;
  let fruit: InstancedMesh | null = null;
  let ready = false;
  let gone = false;
  let open = false;
  let lifted = 0;
  let shaken = Infinity;
  const pause = (ms = 0): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

  const drop = (): void => {
    group.removeFromParent();
    for (const item of [...geometries, ...materials, ...meshes]) item.dispose();
    for (const texture of textures) {
      (texture.image as ImageBitmap | null)?.close?.();
      texture.dispose();
    }
  };

  const [spot, turn, size, inBasket] = [new Vector3(), new Quaternion(), new Vector3(1, 1, 1), new Matrix4()];
  const placeLid = (): void => {
    if (!lid) return;
    const k = smooth(0, 1, lifted);
    // Up and over the rim, never through it.
    spot.lerpVectors(SHUT.at, OPEN.at, smooth(0.25, 1, k));
    spot.y += 0.15 * Math.sin(k * Math.PI);
    turn.slerpQuaternions(SHUT.turn, OPEN.turn, smooth(0.2, 1, k));
    lid.setMatrixAt(0, inBasket.compose(spot, turn, size).premultiply(BASKET_PLACE));
    lid.instanceMatrix.needsUpdate = true;
    if (fruit) fruit.visible = lifted > 0;
  };

  /** From behind, the house is in the way. */
  const inverse = HOUSE_PLACE.clone().invert();
  const inFront = (): boolean => spot.copy(eye).applyMatrix4(inverse).z > 2;
  const pick = (thing: "basket" | "board", where: Vector3, reach: number): Pickable => ({
    thing,
    hit(ray) {
      if (!ready || !inFront()) return null;
      const far = passes(ray, where.x, where.y, where.z, reach);
      if (far === Infinity) return null;
      // Birds hop about just in front. Pointed at squarely, this is what was meant.
      const squarely = passes(ray, where.x, where.y, where.z, reach, 0) < Infinity;
      return { far: squarely ? far - YIELDS : far, which: 0 };
    },
  });

  const build = async (file: ArrayBuffer, skins: Map<string, ShaderMaterial>): Promise<void> => {
    const length = new DataView(file).getUint32(0, true);
    const parts = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length))) as Record<Part, { at: number; points: number; corners: number; low: number[]; size: number[] }>;
    const places = arrange();
    await pause();
    for (const name of Object.keys(PARTS) as Part[]) {
      const { at: from, points, corners, low, size: wide } = parts[name];
      if (!places[name].length) continue;
      const start = 4 + length + from;
      const [whole, bytes] = [new Uint16Array(file, start, points * (POINT_BYTES / 2)), new Int8Array(file, start, points * POINT_BYTES)];
      const [position, normal, uv, piece] = [new Float32Array(points * 3), new Int8Array(points * 4), new Uint16Array(points * 2), new Float32Array(points)];
      for (let i = 0; i < points; i++) {
        for (let k = 0; k < 3; k++) {
          position[i * 3 + k] = low[k]! + (whole[i * 8 + k]! / 65535) * wide[k]!;
          normal[i * 4 + k] = bytes[i * 16 + 8 + k]!;
        }
        piece[i] = bytes[i * 16 + 11]! / 128;
        uv[i * 2] = whole[i * 8 + 6]!;
        uv[i * 2 + 1] = whole[i * 8 + 7]!;
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(position, 3));
      geometry.setAttribute("normal", new BufferAttribute(normal, 4, true));
      geometry.setAttribute("uv", new BufferAttribute(uv, 2, true));
      geometry.setAttribute("aPiece", new BufferAttribute(piece, 1));
      geometry.setIndex(new BufferAttribute(new Uint16Array(file.slice(start + points * POINT_BYTES, start + points * POINT_BYTES + corners * 2)), 1));
      geometries.push(geometry);
      const mesh = new InstancedMesh(geometry, skins.get(name === "seeds" ? name : PARTS[name])!, places[name].length);
      mesh.userData.still = name !== "lid" && name !== "seeds";
      places[name].forEach((place, i) => mesh.setMatrixAt(i, place));
      mesh.frustumCulled = false;
      if (name === "lid") {
        lid = mesh;
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      }
      meshes.push(mesh);
      group.add(mesh);
      await pause();
    }
    fruit = new InstancedMesh(buildFruit(), surface, 1);
    fruit.setMatrixAt(0, BASKET_PLACE);
    fruit.frustumCulled = false;
    geometries.push(fruit.geometry);
    meshes.push(fruit);
    group.add(fruit);
    placeLid();
  };

  return {
    group,
    basket: pick("basket", BASKET_AT, 0.34),
    board: pick("board", BOARD_AT, 0.5),
    async load(context, practise) {
      const loader = new ImageBitmapLoader();
      loader.setOptions({ colorSpaceConversion: "none", premultiplyAlpha: "none" });
      const picture = async (name: Skin, part: "tone" | "bump"): Promise<Texture> => {
        const texture = new Texture();
        textures.push(texture);
        texture.magFilter = LinearFilter;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.colorSpace = part === "tone" ? SRGBColorSpace : NoColorSpace;
        texture.anisotropy = IS_TOUCH ? 1 : 4;
        texture.flipY = false;
        texture.image = await loader.loadAsync(fileAt(`${FOLDER}${name}-${part}.webp`));
        return texture;
      };
      const parent = standIns.parent;
      try {
        const names = Object.keys(SKINS) as Skin[];
        const [file, ...pairs] = await Promise.all([
          fetch(fileAt(`${FOLDER}shapes.bin`)).then((answer) => {
            // A missing file can come back as the page itself.
            if (!answer.ok || answer.headers.get("content-type")?.includes("text/html")) throw new Error("no shapes");
            return answer.arrayBuffer();
          }),
          ...names.map((name) => Promise.all([picture(name, "tone"), picture(name, "bump")])),
        ]);
        const skins = new Map<string, ShaderMaterial>();
        for (const [i, name] of names.entries()) {
          const [tone, bump] = pairs[i]!;
          for (const texture of [tone, bump]) {
            if (gone) return drop();
            texture.needsUpdate = true;
            context.renderer.initTexture(texture);
            await pause(20);
          }
          skins.set(name, createSkin(uniforms, name, tone, bump, here, still));
          // The seeds are painted with the board but jump about on their own.
          if (name === "board") skins.set("seeds", createSkin(uniforms, name, tone, bump, here, rattling));
        }
        materials.push(...skins.values());
        await build(file, skins);
        if (gone) return drop();
        await context.warm(group);
        await practise(group);
        if (gone) return drop();
        parent?.add(group);
        ready = true;
      } catch (error) {
        // The drawn rocks and driftwood do instead.
        console.info("[island] without its models:", error);
        gone = true;
        drop();
      }
    },
    tick(dt, seen) {
      if (!ready) return;
      if (here.value < 1) {
        here.value = seen ? clamp(here.value + dt / FADE_SECONDS, 0, 1) : 1;
        standIns.visible = here.value < 1;
      }
      const to = open ? 1 : 0;
      if (lifted !== to) {
        lifted = clamp(lifted + (open ? dt : -dt) / LID_SECONDS, 0, 1);
        placeLid();
      }
      shaken += dt;
      rattling.value = Math.max(1 - shaken / RATTLE_SECONDS, 0) ** 1.6;
    },
    get busy() {
      return ready && (rattling.value > 0 || lifted !== (open ? 1 : 0) || (here.value > 0 && here.value < 1));
    },
    lift: () => (open = !open),
    rattle() {
      shaken = 0;
    },
    dispose() {
      const waiting = !ready && !gone;
      gone = true;
      // Still loading: it clears up after itself.
      if (!waiting) drop();
    },
  };
};
