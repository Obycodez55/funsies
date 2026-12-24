import { BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Euler, LatheGeometry, Matrix4, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, type Texture, TorusGeometry, TubeGeometry, Vector2, Vector3, Vector4 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { lightOf, type Uniforms } from "./room-light";
import { egg, join, meet, sculpt, type Shape } from "./sculpt";

/** The room, in its own centimetres: the glass is at z = 0. Ade's seat is in the middle of it. */
export const SEAT = new Vector3(3, -5.4, -12);
export const FLOOR = SEAT.y - 5.75;
export const ROOM = { half: 33, top: 23, back: -54 };
export const BACK_WINDOW = { x: 13, y: 4.6, half: 4.4, high: 5.0 };
/** Where the big things stand, in the middle of each. */
export const BED_AT = { x: -25.4, z: -41.4, wide: 5.2, long: 10.5 };
export const DESK_AT = { x: 25.2, z: -48.6, wide: 4.9, long: 3.4 };
/** His corner for praying and reading, and hers for drawing. */
export const CORNER = { x: -8, z: -20 };
export const HERS = { x: 17.5, z: -21 };
export const CHEST_AT = { x: -28.4, z: -20, wide: 3.2, long: 5 };

export const KIND = { plaster: 0, wood: 1, print: 2, paint: 3, clay: 4, mat: 5, paper: 6, tin: 7, cloth: 8, brass: 9, rug: 10, lume: 11 } as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/** Gathers many plain things into one, so they are drawn together. */
export const createStock = () => {
  const [position, normal, tint, uv, kind, index]: number[][] = [[], [], [], [], [], []] as unknown as number[][];
  const at = new Vector3();
  const colour = new Color();
  return {
    add(geometry: BufferGeometry, place: Matrix4 | null, tone: number, of: Kind, dark: (p: Vector3) => number = () => 1, lay?: (p: Vector3) => [number, number]): void {
      const first = position!.length / 3;
      const p = geometry.getAttribute("position");
      const n = geometry.getAttribute("normal");
      const u = geometry.getAttribute("uv");
      colour.set(tone);
      for (let i = 0; i < p.count; i++) {
        at.fromBufferAttribute(p, i);
        const flat = lay ? lay(at) : u ? [u.getX(i), u.getY(i)] : [at.x, at.y];
        if (place) at.applyMatrix4(place);
        position!.push(at.x, at.y, at.z);
        tint!.push(colour.r, colour.g, colour.b, dark(at));
        uv!.push(flat[0]!, flat[1]!);
        kind!.push(of);
        at.fromBufferAttribute(n, i);
        if (place) at.transformDirection(place);
        normal!.push(at.x, at.y, at.z);
      }
      const order = geometry.getIndex();
      if (order) for (let i = 0; i < order.count; i++) index!.push(first + order.getX(i));
      else for (let i = 0; i < p.count; i++) index!.push(first + i);
      geometry.dispose();
    },
    /** How much there is of it so far, for showing only some. */
    get length(): number {
      return index!.length;
    },
    finish(): BufferGeometry {
      const geometry = new BufferGeometry();
      const set = (name: string, values: number[], size: number): void => void geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size));
      set("position", position!, 3);
      set("normal", normal!, 3);
      set("tint", tint!, 4);
      set("uv", uv!, 2);
      set("kind", kind!, 1);
      geometry.setIndex(new BufferAttribute(new Uint32Array(index!), 1));
      return geometry;
    },
  };
};
export type Stock = ReturnType<typeof createStock>;

export const spot = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, scale: number | [number, number, number] = 1): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), typeof scale === "number" ? new Vector3(scale, scale, scale) : new Vector3(...scale));

/** A plank or a block, its edges softened, with its grain along its longest side. */
export const plank = (stock: Stock, w: number, h: number, d: number, place: Matrix4, tone: number, of: Kind = KIND.wood, dark?: (p: Vector3) => number): void => {
  const r = Math.min(w, h, d) * 0.22;
  const [long] = [w, h, d].map((size, i) => ({ size, i })).sort((a, b) => b.size - a.size);
  const shift = Math.random() * 40;
  stock.add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, 0.25)), place, tone, of, dark, (p) => {
    const q = p.toArray() as [number, number, number];
    const [a, b] = [0, 1, 2].filter((i) => i !== long!.i);
    return [q[long!.i]! + shift, q[a!]! + q[b!]! * 1.3 + shift];
  });
};

export const tube = (points: Array<[number, number, number]>, r: number, steps = 24, round = 8): TubeGeometry =>
  new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), steps, r, round);
export const turned = (points: Array<[number, number]>, round = 40): LatheGeometry => new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), round);
export const carved = (shape: Shape, low: [number, number, number], high: [number, number, number], cell: number): BufferGeometry => {
  const { position, normal, index } = sculpt(shape, low, high, cell);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
};

/** The shadows on the walls that nothing in the room is throwing. */
export const createPuppets = () => ({ uPuppet: { value: new Vector4(0, 0, 1, 0) }, uPuppetMore: { value: new Vector4(1, 0, 1, 0) }, uHand: { value: new Vector4() }, uGlow: { value: 0 } });

/** One material for everything in the room that isn't Ade. */
export const createThings = (light: Uniforms, more: Uniforms, adire: Texture, software: boolean): ShaderMaterial => new ShaderMaterial({
  uniforms: { ...light, ...more, uMap: { value: adire } },
  vertexShader: /* glsl */ `
    attribute vec4 tint;
    attribute float kind;
    varying vec3 vPlace, vFacing, vRest;
    varying vec4 vTint;
    varying vec2 vUv;
    varying float vKind;
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vPlace = world.xyz;
      vRest = position;
      vFacing = mat3(modelMatrix) * normal;
      vTint = tint;
      vUv = uv;
      vKind = kind;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap;
    varying vec3 vPlace, vFacing, vRest;
    varying vec4 vTint;
    varying vec2 vUv;
    varying float vKind;
    uniform vec4 uPuppet;      // where its shadow falls on the walls laid flat, how big, and how far through its movement
    uniform vec4 uPuppetMore;  // which one, how dark, which way it faces, how it is turned
    uniform float uGlow;       // how much the paint on his planets gives back in the dark
    uniform vec4 uHand;        // the shadow of yours: where, how closed, how dark
    ${lightOf(software)}
    float bar(vec2 p, vec2 a, vec2 b, float ra, float rb) {
      vec2 q = p - a, d = b - a;
      float t = clamp(dot(q, d) / max(dot(d, d), 0.0001), 0.0, 1.0);
      return length(q - d * t) - mix(ra, rb, t);
    }
    float melt(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
    float oval(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
    /** An animal's shadow, about two across. */
    float puppet(vec2 p) {
      if (dot(p, p) > 4.0) return 0.0;
      p.x *= uPuppetMore.z;
      float c = cos(uPuppetMore.w), s = sin(uPuppetMore.w);
      p = mat2(c, -s, s, c) * p;
      float go = uPuppet.w, d = 9.0;
      if (uPuppetMore.x < 1.5) {
        // A bird: two hands for wings, thumbs for its head.
        float flap = sin(go);
        vec2 q = vec2(abs(p.x), p.y);
        vec2 elbow = vec2(0.46, 0.24 * flap + 0.10), tip = vec2(1.02, 0.52 * flap - 0.10);
        d = melt(bar(q, vec2(0.05, 0.0), elbow, 0.15, 0.13), bar(q, elbow, tip, 0.13, 0.035), 0.08);
        for (int i = 0; i < 3; i++) {
          float k = float(i) / 3.0;
          vec2 root = mix(elbow, tip, k * 0.7);
          d = melt(d, bar(q, root, root + vec2(0.20 + 0.10 * k, -0.24 + 0.10 * k), 0.065, 0.02), 0.03);
        }
        d = melt(d, bar(p, vec2(0.0, 0.06), vec2(0.0, -0.30), 0.12, 0.05), 0.08);
        d = melt(d, length(p - vec2(0.03, 0.20)) - 0.095, 0.05);
        d = min(d, bar(p, vec2(0.08, 0.22), vec2(0.19, 0.19), 0.035, 0.005));
      } else if (uPuppetMore.x < 2.5) {
        float squeeze = 0.5 + 0.5 * sin(go);
        d = oval(p - vec2(0.0, 0.38), vec2(0.36 - 0.05 * squeeze, 0.44 + 0.05 * squeeze));
        for (int i = 0; i < 6; i++) {
          float x = (float(i) - 2.5) / 2.5;
          vec2 a = vec2(x * 0.24, 0.08), b;
          for (int k = 1; k < 5; k++) {
            float t = float(k) / 4.0;
            b = vec2(x * (0.24 + (0.62 - 0.34 * squeeze) * t) + 0.09 * sin(go * 0.8 + t * 4.0 + float(i) * 1.7) * t, 0.08 - 0.95 * t);
            d = melt(d, bar(p, a, b, 0.10 - 0.075 * (t - 0.25), 0.10 - 0.075 * t), 0.04);
            a = b;
          }
        }
        d = max(d, 0.055 - length(vec2(abs(p.x) - 0.13, p.y - 0.30)));
      } else if (uPuppetMore.x < 3.5) {
        float bend = 0.10 * sin(go);
        vec2 q = vec2(p.x, p.y - bend * p.x * p.x + 0.04);
        d = oval(q - vec2(0.24, 0.0), vec2(0.72, 0.27));
        d = melt(d, bar(q, vec2(-0.1, 0.02), vec2(-0.86, 0.10 + 0.9 * bend), 0.21, 0.04), 0.14);
        vec2 tail = vec2(-0.86, 0.10 + 0.9 * bend);
        d = melt(d, bar(q, tail, tail + vec2(-0.24, 0.20), 0.07, 0.015), 0.05);
        d = melt(d, bar(q, tail, tail + vec2(-0.27, -0.08), 0.07, 0.015), 0.05);
        d = melt(d, bar(q, vec2(0.34, -0.16), vec2(0.06, -0.50 + bend), 0.09, 0.02), 0.06);
        d = max(d, 0.028 - length(q - vec2(0.70, 0.02)));
      } else if (uPuppetMore.x > 4.5) {
        // Hers. Too many legs, ears of two sizes, and an eye that wanders.
        float wob = sin(go);
        d = oval(p - vec2(0.05 * wob, 0.05), vec2(0.50 + 0.05 * wob, 0.34 - 0.04 * wob));
        d = melt(d, oval(p - vec2(0.55, 0.34 + 0.05 * wob), vec2(0.26, 0.24)), 0.12);
        d = melt(d, bar(p, vec2(0.48, 0.5), vec2(0.40 + 0.08 * wob, 1.05), 0.07, 0.05), 0.04);
        d = melt(d, bar(p, vec2(0.66, 0.5), vec2(0.86, 0.70 - 0.08 * wob), 0.05, 0.09), 0.04);
        for (int i = 0; i < 5; i++) {
          float x = -0.42 + 0.21 * float(i);
          float k = sin(go * 1.7 + float(i) * 2.1);
          d = melt(d, bar(p, vec2(x, -0.15), vec2(x + 0.16 * k, -0.62 - 0.08 * float(i - (i / 2) * 2)), 0.06, 0.045), 0.04);
        }
        d = melt(d, bar(p, vec2(-0.42, 0.12), vec2(-0.86, 0.42 + 0.22 * wob), 0.10, 0.03), 0.06);
        d = max(d, 0.05 - length(p - vec2(0.60 + 0.05 * wob, 0.38)));
      } else {
        d = length(p) - 0.42;
        vec2 q = mat2(0.94, 0.34, -0.34, 0.94) * p;
        float ring = abs(length(q * vec2(1.0, 3.6 + 0.8 * sin(go * 0.4))) - 0.80) - 0.13;
        d = min(d, ring * 0.45);
      }
      return smoothstep(0.045, -0.035, d);
    }
    float handOn(vec2 p) {
      if (dot(p, p) > 3.0) return 0.0;
      p.x = -p.x;
      float shut = uHand.z;
      float d = oval(p - vec2(0.0, -0.18), vec2(0.36, 0.40));
      for (int i = 0; i < 4; i++) {
        float k = float(i) - 1.5;
        vec2 a = vec2(k * 0.17, 0.10 - 0.03 * k * k);
        d = melt(d, bar(p, a, a + vec2(k * 0.10, 0.62 - 0.07 * k * k) * (1.0 - 0.72 * shut), 0.085, 0.07), 0.05);
      }
      d = melt(d, bar(p, vec2(0.24, -0.26), vec2(0.62, 0.06 - 0.1 * shut), 0.11, 0.075), 0.08);
      d = melt(d, bar(p, vec2(0.0, -0.4), vec2(0.08, -1.6), 0.21, 0.26), 0.15);
      return smoothstep(0.07, -0.05, d) * smoothstep(-1.5, -0.7, p.y);
    }
    void main() {
      vec3 facing = vFacing / max(length(vFacing), 0.0001);
      vec3 view = cameraPosition - vPlace;
      view /= max(length(view), 0.001);
      if (!gl_FrontFacing) facing = -facing;
      vec3 n = facing, colour = vTint.rgb;
      float rough = 0.75, shine = 0.4, fuzz = 0.0, height = 0.0;
      vec3 wrap = vec3(0.04);
      float shadowed = 1.0;
      int kind = int(vKind + 0.5);
      if (uPuppetMore.y + uHand.w > 0.01 && (kind == ${KIND.plaster} || (kind == ${KIND.paper} && vPlace.z < ${(ROOM.back + 1.2).toFixed(1)}))) {
        // The walls laid out flat, from the left of the glass round to the right, and whatever is pinned to them.
        vec2 flat_ = vPlace.xy;
        if (kind == ${KIND.plaster} && abs(vRest.x) > ${(ROOM.half - 0.01).toFixed(2)}) flat_.x = sign(vRest.x) * (${ROOM.half.toFixed(1)} + vRest.z - ${ROOM.back.toFixed(1)});
        float dark = 0.0;
        if (uPuppetMore.y > 0.01) dark = puppet((flat_ - uPuppet.xy) / uPuppet.z) * uPuppetMore.y;
        if (uHand.w > 0.01) dark = max(dark, handOn((flat_ - uHand.xy) / 5.2) * uHand.w);
        shadowed = 1.0 - 0.86 * dark;
      }
      if (kind == ${KIND.plaster}) {
        // Mud plaster under limewash, put on by hand, wearing through low down.
        float broad = fbm(vRest * 0.16), fine = fbm(vRest * 1.4 + 7.0), sweep = fbm(vRest * vec3(0.8, 1.3, 0.8) + fbm(vRest * 0.3) * 3.0);
        float worn = smoothstep(0.50, 0.62, broad + 0.16 * fine + 0.20 * smoothstep(${(FLOOR + 6).toFixed(1)}, ${FLOOR.toFixed(1)}, vPlace.y));
        colour *= 0.80 + 0.45 * fine;
        colour = mix(colour, vec3(0.36, 0.20, 0.11) * (0.7 + 0.7 * fine), worn * 0.75);
        height = sweep * 0.24 + fine * 0.14 - worn * 0.10;
        rough = 0.9; shine = 0.15;
      } else if (kind == ${KIND.wood}) {
        vec2 g = vUv;
        float wave = fbm(vec3(g.x * 0.11, g.y * 0.7, 3.0));
        float rings = 0.5 + 0.5 * sin((g.y * 3.2 + wave * 9.0) * 2.2);
        float grain = noise3(vec3(g.x * 0.7, g.y * 15.0, 1.0));
        colour *= 0.50 + 0.34 * rings * (0.6 + 0.4 * grain) + 0.46 * grain;
        height = grain * 0.035 + rings * 0.02;
        rough = 0.50 + 0.22 * grain; shine = 0.75;
      } else if (kind == ${KIND.print}) {
        vec2 thread = vUv * 11.0;
        float fine = clamp(1.4 - 2.2 * max(length(dFdx(thread)), length(dFdy(thread))), 0.0, 1.0);
        colour *= texture2D(uMap, vUv * 0.075).rgb * 1.25 * (1.0 + 0.3 * fine * sin(thread.x * 3.14) * sin(thread.y * 3.14));
        height = fbm(vRest * 0.7) * 0.4;
        rough = 0.85; shine = 0.3; fuzz = 1.0; wrap = vec3(0.14);
      } else if (kind == ${KIND.paint}) {
        // Enamel, chipped to rust.
        float chip = smoothstep(0.60, 0.66, fbm(vRest * 2.6) + 0.22 * noise3(vRest * 13.0));
        colour = mix(colour * (0.9 + 0.2 * noise3(vRest * 5.0)), vec3(0.11, 0.045, 0.022), chip);
        height = -chip * 0.03;
        rough = mix(0.30, 0.8, chip); shine = mix(1.6, 0.4, chip);
      } else if (kind == ${KIND.clay}) {
        colour *= 0.75 + 0.5 * fbm(vRest * 2.2);
        height = noise3(vRest * 9.0) * 0.02;
        rough = 0.55; shine = 0.7; wrap = vec3(0.08);
      } else if (kind == ${KIND.mat}) {
        // Raffia, over two and under two.
        vec2 g = vUv * 2.6;
        vec2 cell = floor(g), f = fract(g) - 0.5;
        float over = mod(cell.x + cell.y, 2.0);
        float strand = over > 0.5 ? f.y : f.x;
        float dyed = step(0.55, fract(cell.y * 0.0833)) * step(0.5, over);
        float away = clamp(1.3 - 2.0 * length(fwidth(g)), 0.0, 1.0);
        colour = mix(colour, vec3(0.30, 0.055, 0.045), dyed) * (0.75 + 0.5 * noise3(vec3(cell * 1.7, 2.0)));
        height = away * (0.25 - strand * strand) * 0.22;
        colour *= 1.0 - 0.5 * away * smoothstep(0.32, 0.5, max(abs(f.x), abs(f.y)));
        rough = 0.6; shine = 0.5; fuzz = 0.3;
      } else if (kind == ${KIND.paper}) {
        colour *= 0.88 + 0.24 * noise3(vRest * 3.0);
      } else if (kind == ${KIND.rug}) {
        // His prayer mat: a niche pointing to Mecca, inside two borders.
        vec2 g = vec2(abs(vUv.x - 0.5) * 7.4, vUv.y * 11.5);
        float edge = min(3.7 - g.x, min(g.y, 11.5 - g.y));
        vec3 red = vec3(0.24, 0.022, 0.026), cream = vec3(0.60, 0.47, 0.29), blue = vec3(0.020, 0.055, 0.105), gold = vec3(0.50, 0.27, 0.06);
        float soft = max(fwidth(edge), 0.015);
        vec3 c = red;
        if (gl_FrontFacing) {
          float arch = g.y < 7.4 ? 1.95 : 1.95 * sqrt(max(1.0 - pow((g.y - 7.4) / 2.5, 1.5), 0.0));
          float niche = max(g.x - arch, 1.75 - g.y);
          c = mix(blue, red, smoothstep(-soft, soft, niche));
          c = mix(c, gold, smoothstep(0.10 + soft, 0.10 - soft, abs(niche - 0.06)));
          // Small flowers scattered over the field, and a lamp hanging in the niche.
          vec2 cell = fract(vec2(g.x, g.y) / 1.05) - 0.5;
          float bloom = length(cell) - 0.13 - 0.06 * cos(atan(cell.y, cell.x + 1e-4) * 4.0);
          c = mix(c, niche > 0.25 ? cream : gold * 0.7, smoothstep(0.03, -0.03, bloom) * step(0.2, abs(niche)) * 0.75);
          float zig = abs(fract((abs(vUv.x - 0.5) * 7.4 > 3.0 ? g.y : g.x) * 1.6) - 0.5) * 0.5;
          c = mix(c, cream, smoothstep(0.80 + soft, 0.80 - soft, edge));
          c = mix(c, blue, smoothstep(0.80 + soft, 0.80 - soft, edge) * smoothstep(0.05, -0.05, abs(edge - 0.36 - zig) - 0.09));
          c = mix(c, red * 0.8, smoothstep(0.24 + soft, 0.24 - soft, edge));
        }
        // Knotted wool.
        float wool = noise3(vec3(vUv * vec2(74.0, 115.0), 1.0));
        colour = c * (0.72 + 0.5 * wool);
        height = wool * 0.05;
        rough = 0.95; shine = 0.12; fuzz = 1.2; wrap = vec3(0.18);
      } else if (kind == ${KIND.tin}) {
        float rust = smoothstep(0.48, 0.66, fbm(vRest * vec3(0.35, 1.0, 0.12) + 3.0));
        colour = mix(colour, vec3(0.17, 0.065, 0.028), rust * 0.8);
        rough = mix(0.42, 0.85, rust); shine = mix(1.2, 0.3, rust);
        height = 0.0;
      } else if (kind == ${KIND.cloth}) {
        float fine = clamp(1.4 - 2.2 * length(fwidth(vRest * 9.0)), 0.0, 1.0);
        colour *= 0.86 + 0.25 * fbm(vRest * 0.9) + 0.10 * fine * sin(vRest.x * 28.0) * sin(vRest.y * 28.0 + vRest.z * 28.0);
        height = fbm(vRest * 0.8) * 0.25;
        rough = 0.9; shine = 0.2; fuzz = 1.0; wrap = vec3(0.22);
      } else if (kind == ${KIND.lume}) {
        // Calabash, painted in bands.
        float band = fbm(vec3(vRest.y * 3.4, vRest.x * 0.5, vRest.z * 0.5));
        colour *= 0.62 + 0.8 * band;
        height = noise3(vRest * 12.0) * 0.012;
        rough = 0.5; shine = 0.7; wrap = vec3(0.08);
      } else {
        colour *= 0.7 + 0.5 * fbm(vRest * 3.0);
        rough = 0.30; shine = 5.0;
      }
      n = bump(vPlace, n, height);
      vec3 sum = lightOn(vPlace, n, facing, view, colour, wrap, rough, shine, fuzz, vTint.a);
      if (kind == ${KIND.brass}) sum += colour * (uFront + uBounce + uKeyColour * 0.10) * (0.4 + 0.6 * noise3(reflect(-view, n) * 3.0));
      if (kind == ${KIND.lume}) sum += (colour * 0.7 + vec3(0.05, 0.16, 0.12)) * uGlow * (0.5 + 0.8 * clamp(dot(n, view), 0.0, 1.0));
      gl_FragColor = vec4(sum * shadowed, 1.0);
    }`,
  side: DoubleSide,
});

/** The way in from the rest of the house, in the wall on the right. */
export const DOOR = { near: -23, far: -32.5, high: 12.4 };
const LIME = 0xb9a184;

/** Walls, floor and roof, with the hole the far window looks out of. */
const shell = (stock: Stock): void => {
  const { half, top, back } = ROOM;
  const deep = -back;
  const corner = (p: Vector3): number => {
    const near = Math.min(half - Math.abs(p.x), p.z - back);
    const low = p.y - FLOOR;
    return (0.5 + 0.5 * Math.min(1, low / 9)) * (0.55 + 0.45 * Math.min(1, (top - p.y) / 10)) * (0.62 + 0.38 * Math.min(1, Math.max(Math.abs(p.x) < half - 0.1 ? half - Math.abs(p.x) : near, p.z - back > 0.1 ? p.z - back : 12) / 11));
  };
  // The back wall, in pieces round the window.
  const { x, y, half: w, high: h } = BACK_WINDOW;
  const slab = (x0: number, x1: number, y0: number, y1: number): void => stock.add(new PlaneGeometry(x1 - x0, y1 - y0, 12, 12), spot((x0 + x1) / 2, (y0 + y1) / 2, back), LIME, KIND.plaster, corner);
  slab(-half, x - w, FLOOR, top);
  slab(x + w, half, FLOOR, top);
  slab(x - w, x + w, FLOOR, y - h);
  slab(x - w, x + w, y + h, top);
  // How thick the wall is.
  for (const [px, py, sx, sy] of [[x - w - 0.02, y, 0.1, h * 2], [x + w + 0.02, y, 0.1, h * 2], [x, y - h - 0.02, w * 2, 0.1], [x, y + h + 0.02, w * 2, 0.1]] as const) {
    stock.add(new BoxGeometry(sx, sy, 2), spot(px, py, back - 1), LIME, KIND.plaster, () => 0.8);
  }
  const flank = (side: number, z0: number, z1: number, y0: number, y1: number): void => stock.add(new PlaneGeometry(z1 - z0, y1 - y0, 14, 12), spot(side * half, (y0 + y1) / 2, (z0 + z1) / 2, 0, -side * Math.PI / 2, 0), LIME, KIND.plaster, corner);
  flank(-1, back, 0, FLOOR, top);
  const { near, far, high } = DOOR;
  flank(1, back, far, FLOOR, top);
  flank(1, near, 0, FLOOR, top);
  flank(1, far, near, high, top);
  // The passage behind the curtain.
  const dim = (p: Vector3): number => 0.42 - 0.30 * Math.min(1, (p.x - half) / 7);
  stock.add(new PlaneGeometry(26, top - FLOOR, 4, 4), spot(half + 7, (top + FLOOR) / 2, (near + far) / 2, 0, -Math.PI / 2, 0), 0x8a6a52, KIND.wood, dim);
  stock.add(new PlaneGeometry(8, 26, 4, 4), spot(half + 3.5, FLOOR, (near + far) / 2, -Math.PI / 2, 0, 0), 0x6b4a30, KIND.wood, dim);
  for (const [z, y, h, w] of [[near, (high + FLOOR) / 2, high - FLOOR, 1.6], [far, (high + FLOOR) / 2, high - FLOOR, 1.6]] as const) stock.add(new BoxGeometry(w, h, 0.05), spot(half + 0.8, y, z), LIME, KIND.plaster, () => 0.7);
  for (const z of [near + 0.35, far - 0.35]) plank(stock, 0.5, high - FLOOR + 0.8, 0.7, spot(half - 0.1, (high + FLOOR) / 2 + 0.2, z), 0x2c6f72, KIND.paint);
  plank(stock, 0.5, 0.7, near - far + 1.6, spot(half - 0.1, high + 0.35, (near + far) / 2), 0x2c6f72, KIND.paint);
  // Floorboards.
  for (let i = 0; i < 18; i++) {
    const wide = (half * 2) / 18;
    const tone = [0x6b4a30, 0x5d3f29, 0x735237, 0x644630][i % 4]!;
    plank(stock, wide - 0.07, 0.5, deep, spot(-half + wide * (i + 0.5), FLOOR - 0.25, back / 2), tone, KIND.wood, (p) => 0.55 + 0.45 * Math.min(1, Math.min(half - Math.abs(p.x), p.z - back) / 6));
  }
  // Rafters, with the tin roof over them.
  stock.add(new PlaneGeometry(half * 2, deep, 6, 10), spot(0, top - 0.06, back / 2, Math.PI / 2, 0, 0), 0x6d7276, KIND.tin, () => 0.5);
  for (let i = 0; i < 6; i++) plank(stock, half * 2, 1.3, 1.0, spot(0, top - 0.9, back + 4.5 + i * 9), 0x4a3323);
  plank(stock, half * 2, 0.7, 0.4, spot(0, FLOOR + 0.35, back + 0.2), 0x4a3323);
  // The window you look in at: its sill, the wall under it, and the beam and wall above.
  const [paint, brown] = [0x2c6f72, 0x6b4a30];
  plank(stock, half * 2 + 6, 1.1, 1.5, spot(0, FLOOR - 1.0, -0.2), paint, KIND.paint);
  plank(stock, half * 2 + 6, 0.8, 0.8, spot(0, FLOOR - 2.0, -0.6), brown);
  stock.add(new PlaneGeometry(half * 2 + 6, 44, 24, 24), spot(0, FLOOR - 24.2, -0.8), LIME, KIND.clay, (p) => 0.55 + 0.45 * Math.min(1, (FLOOR - 2.2 - p.y) / 5));
  plank(stock, half * 2 + 6, 2.6, 1.0, spot(0, top - 0.1, -0.4), brown);
  stock.add(new PlaneGeometry(half * 2 + 6, 40, 24, 24), spot(0, top + 21, -0.8), LIME, KIND.clay, () => 0.6);
};

/** The box stool he sits on, an àpótí. */
const stool = (stock: Stock): void => {
  const { x, y, z } = SEAT;
  const tone = 0x8a5a34;
  const under = (p: Vector3): number => 0.45 + 0.55 * Math.min(1, Math.max((y - 0.4 - p.y) / 3, p.y > y - 0.75 ? 1 : 0));
  plank(stock, 9.4, 0.75, 6.6, spot(x, y - 0.42, z), tone, KIND.wood);
  for (const side of [-1, 1]) plank(stock, 0.6, 5.1, 5.6, spot(x + side * 3.9, FLOOR + 2.5, z, 0, 0, side * 0.03), tone, KIND.wood, under);
  plank(stock, 7.6, 2.2, 0.5, spot(x, y - 1.95, z + 2.55), 0x7b4e2c, KIND.wood, under);
  plank(stock, 7.6, 0.6, 0.6, spot(x, FLOOR + 1.0, z), 0x7b4e2c, KIND.wood, under);
};

const bed = async (stock: Stock, breathe: () => Promise<void>): Promise<void> => {
  const { x, z } = BED_AT;
  const [long, wide] = [BED_AT.long * 2, BED_AT.wide * 2];
  const top = FLOOR + 4.4;
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) plank(stock, 0.8, 5 + (dz < 0 ? 3 : 1), 0.8, spot(x + dx * (wide / 2), FLOOR + 2.5 + (dz < 0 ? 1.5 : 0.5), z + dz * (long / 2)), 0x5a3a22);
  plank(stock, 0.5, 1.4, long, spot(x + wide / 2, top - 1.0, z), 0x5a3a22);
  plank(stock, wide, 1.4, 0.5, spot(x, top - 1.0, z + long / 2), 0x5a3a22);
  plank(stock, wide, 2.4, 0.4, spot(x, top + 1.6, z - long / 2), 0x5a3a22);
  await breathe();
  const soft = carved((px, py, pz) => {
    const [ax, ay, az] = [Math.abs(px) - wide / 2 + 0.7, Math.abs(py) - 0.55, Math.abs(pz) - long / 2 + 0.7];
    const box = Math.hypot(Math.max(ax, 0), Math.max(ay, 0), Math.max(az, 0)) + Math.min(Math.max(ax, ay, az), 0) - 0.65;
    return box + 0.13 * Math.sin(px * 0.9 + Math.sin(pz * 0.5) * 1.6) * Math.sin(pz * 0.62 + px * 0.3);
  }, [-6, -1.7, -11.2], [6, 1.7, 11.2], 0.42);
  stock.add(soft, spot(x, top + 0.45, z), 0xffffff, KIND.print, (p) => 0.55 + 0.45 * Math.min(1, (p.x + ROOM.half) / 5), (p) => [p.x + 5, p.z + p.y * 0.8]);
  await breathe();
  // Its edge hangs over the side.
  const hang = new PlaneGeometry(long - 1.5, 3.4, 60, 6);
  const at = hang.getAttribute("position");
  for (let i = 0; i < at.count; i++) at.setZ(i, (0.22 * Math.sin(at.getX(i) * 1.3) + 0.12 * Math.sin(at.getX(i) * 2.9)) * (0.4 + (1.7 - at.getY(i)) * 0.3));
  hang.computeVertexNormals();
  stock.add(hang, spot(x + wide / 2 + 0.38, top - 1.1, z + 0.2, 0, Math.PI / 2, 0), 0xe8ecff, KIND.print, () => 0.85, (p) => [p.y + 14, p.x]);
  const pillow = (tone: number, px: number, turn: number): void => stock.add(carved((ax, ay, az) => {
    const pinch = 1 - 0.18 * Math.min(1, (Math.abs(ax) / 3.4) * (Math.abs(az) / 1.9));
    return egg(ax, ay, az, [0, 0, 0], [3.7 * pinch, 1.05, 2.2 * pinch]) + 0.08 * Math.sin(ax * 2 + az);
  }, [-4.2, -1.6, -2.7], [4.2, 1.6, 2.7], 0.3), spot(px, top + 2.0, z - long / 2 + 2.9, -0.35, turn, 0.04), tone, KIND.cloth, () => 0.9);
  pillow(0xc9b79c, x - 0.6, 0.08);
};

const desk = (stock: Stock): void => {
  const { x, z } = DESK_AT;
  const top = FLOOR + 8.4;
  plank(stock, 9.8, 0.6, 7.4, spot(x, top, z), 0x7a5232);
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) plank(stock, 0.75, 8, 0.75, spot(x + dx * 4.3, FLOOR + 4, z + dz * 3), 0x6b4629);
  plank(stock, 8.4, 1.8, 0.4, spot(x, top - 1.2, z + 3.1), 0x6b4629);
  stock.add(new SphereGeometry(0.28, 16, 12), spot(x, top - 1.2, z + 3.45), 0xb98a3c, KIND.brass);
  // Books, a little out of line.
  let y = top + 0.3;
  for (const [w, h, d, tone, turn] of [[4.4, 0.75, 3.2, 0x274b52, 0.1], [4.0, 0.6, 3.0, 0x8c3b22, -0.12], [3.6, 0.85, 2.7, 0xb0822e, 0.25]] as const) {
    const lift = y + h / 2;
    plank(stock, w, h, d, spot(x + 2.2, lift, z - 0.5, 0, turn, 0), tone, KIND.paper);
    plank(stock, w - 0.18, h - 0.2, d, spot(x + 2.2 + 0.06, lift, z - 0.38, 0, turn, 0), 0xd8cba8, KIND.paper);
    y += h + 0.02;
  }
  // A tin mug of pencils.
  stock.add(turned([[0, 0], [0.8, 0], [0.8, 1.9], [0.86, 1.95], [0.74, 1.95], [0.72, 0.1], [0, 0.1]]), spot(x - 3.4, top + 0.3, z + 1.6), 0xb8c4c4, KIND.paint);
  for (const [tone, a, b] of [[0xc23b22, 0.18, 0.1], [0xd9a441, -0.15, 0.16], [0x2f6f8f, 0.05, -0.2]] as const) stock.add(new CylinderGeometry(0.12, 0.12, 3.2, 6), spot(x - 3.4 + a * 1.5, top + 2.1, z + 1.6 + b * 1.5, b, 0, -a), tone, KIND.paper);
  // A clay jar by the desk, for water.
  stock.add(turned([[0, 0], [0.9, 0.05], [1.7, 1.1], [1.75, 1.9], [1.1, 3.0], [0.7, 3.4], [1.0, 4.0], [0.8, 4.0], [0.5, 3.4], [0, 3.3]]), spot(19, FLOOR, -50.6, 0, 0, 0, 1.35), 0xa2512a, KIND.clay);
};

/** The shelf beside his bed, higher than anything else he keeps. His Qur'an lives on it. */
export const SHELF = new Vector3(-14.6, 6.9, ROOM.back + 1.75);
const shelf = (stock: Stock): void => {
  const { x, y, z } = SHELF;
  plank(stock, 6.2, 0.45, 3.4, spot(x, y - 0.225, z), 0x6b4629);
  for (const dx of [-2.2, 2.2]) plank(stock, 0.4, 1.3, 1.8, spot(x + dx, y - 1.02, ROOM.back + 1.0), 0x5a3a22);
  // His beads, hung from the bracket: thirty-three, and a tassel.
  const peg = [x - 2.2, y - 1.37, ROOM.back + 2.05] as const;
  for (let i = 0; i < 33; i++) {
    const a = ((i + 0.5) / 33) * 6.2832;
    stock.add(new SphereGeometry(0.115, 8, 6), spot(peg[0] + 0.52 * Math.sin(a) * (1 - 0.35 * Math.cos(a)), peg[1] - 1.35 + 1.35 * Math.cos(a), peg[2]), i % 11 === 10 ? 0xc9983f : 0x6e2f16, KIND.clay);
  }
  stock.add(new CylinderGeometry(0.05, 0.15, 0.7, 8), spot(peg[0], peg[1] - 3.1, peg[2]), 0x14503a, KIND.cloth);
};

const sandal = (stock: Stock, place: Matrix4 | null, sole: number, strap: number): void => {
  stock.add(carved((px, py, pz) => meet(join(egg(px, 0, pz, [0, 0, 0.85], [0.92, 1, 1.1]), egg(px, 0, pz, [0, 0, -0.8], [0.72, 1, 0.95]), 0.8), Math.abs(py) - 0.17, 0.12), [-1.3, -0.5, -2.2], [1.3, 0.5, 2.4], 0.12), place, sole, KIND.clay);
  stock.add(tube([[-0.8, 0.1, 0.5], [-0.35, 0.62, 0.75], [0, 0.42, 1.35], [0.35, 0.62, 0.75], [0.8, 0.1, 0.5]], 0.12, 20, 6), place, strap, KIND.clay);
};
/** A bathroom slipper. Nobody here owns it, and there is only the one. */
export const oddSandal = (stock: Stock, place: Matrix4 | null): void => sandal(stock, place, 0xd9dccf, 0x1d58c4);

const bits = async (stock: Stock, breathe: () => Promise<void>): Promise<void> => {
  // The window frame behind, and its shutters.
  const { x, y, half: w, high: h } = BACK_WINDOW;
  const z = ROOM.back + 0.2;
  for (const side of [-1, 1]) {
    plank(stock, 0.6, h * 2 + 1.2, 0.5, spot(x + side * (w + 0.2), y, z), 0x2c6f72, KIND.paint);
    plank(stock, w * 2 + 1.6, 0.6, side < 0 ? 1.4 : 0.5, spot(x, y + side * (h + 0.2), z + (side < 0 ? 0.4 : 0)), 0x2c6f72, KIND.paint);
  }
  plank(stock, 0.28, h * 2, 0.28, spot(x, y, z - 0.6), 0x2c6f72, KIND.paint);
  plank(stock, w * 2, 0.28, 0.28, spot(x, y, z - 0.6), 0x2c6f72, KIND.paint);
  // The mat.
  const mat = new PlaneGeometry(29, 20, 40, 28);
  const at = mat.getAttribute("position");
  for (let i = 0; i < at.count; i++) at.setZ(i, 0.05 + 0.05 * Math.sin(at.getX(i) * 0.8) * Math.sin(at.getY(i) * 0.7));
  mat.computeVertexNormals();
  stock.add(mat, spot(6, FLOOR + 0.06, -19, -Math.PI / 2, 0, 0.05), 0xa88850, KIND.mat, (p) => 0.45 + 0.55 * Math.min(1, Math.hypot((p.x - SEAT.x) / 7, (p.z - SEAT.z) / 5) / 1.2), (p) => [p.x, p.y]);
  // Sandals, kicked off.
  for (const [sx, sz, turn] of [[28.4, -18.6, -1.2], [29.2, -14.9, -2.2]] as const) {
    await breathe();
    sandal(stock, spot(sx, FLOOR + 0.25, sz, 0, turn, 0), 0x57331d, 0x8a2f1f);
  }
};

/** The hurricane lamp, hanging by its handle from the origin. */
export const buildLantern = (): BufferGeometry => {
  const stock = createStock();
  const blue = 0x1f5f6b;
  const y = -7.4;
  stock.add(turned([[0, 0], [1.35, 0], [1.5, 0.12], [1.55, 0.7], [1.35, 1.0], [0.7, 1.15], [0.62, 1.45], [0.85, 1.55], [0.85, 1.75], [0, 1.75]]), spot(0, y, 0), blue, KIND.paint);
  stock.add(turned([[0, 4.75], [0.95, 4.7], [0.95, 4.5], [0.72, 4.45], [0.72, 5.1], [0.9, 5.2], [0.9, 5.4], [0.5, 5.75], [0, 5.8]]), spot(0, y, 0), blue, KIND.paint);
  for (const side of [-1, 1]) stock.add(tube([[side * 1.3, 0.7, 0], [side * 1.95, 1.2, 0], [side * 1.95, 3, 0], [side * 1.75, 4.9, 0], [side * 0.8, 5.25, 0]], 0.17, 30), spot(0, y, 0), blue, KIND.paint);
  // Wires round the glass.
  for (const h of [2.35, 3.75]) stock.add(new TorusGeometry(h < 3 ? 1.24 : 1.08, 0.045, 6, 40), spot(0, y + h, 0, Math.PI / 2), 0xb0a892, KIND.brass);
  stock.add(tube([[-1.85, 4.4, 0], [-1.5, 6.3, 0], [0, 7.4, 0], [1.5, 6.3, 0], [1.85, 4.4, 0]], 0.06, 30, 6), spot(0, y, 0), 0xb0a892, KIND.brass);
  stock.add(new CylinderGeometry(0.17, 0.2, 0.3, 12), spot(-0.75, y + 1.25, 0.75), 0xb98a3c, KIND.brass);
  // The rope it hangs by.
  stock.add(new CylinderGeometry(0.09, 0.09, 26, 6), spot(0, 13, 0), 0x8a7450, KIND.cloth);
  return stock.finish();
};
/** The flame, below where the lantern hangs. */
export const FLAME = -4.55;

/** Glass and fire, seen from any side. */
export const createFlame = (light: Uniforms, lit: { value: number }): { glass: Mesh; flame: Mesh; dispose(): void } => {
  const glassShape = turned([[0.62, 1.75], [0.95, 2.1], [1.16, 2.8], [1.12, 3.4], [0.85, 4.1], [0.70, 4.5]], 48);
  const glass = new Mesh(glassShape, new ShaderMaterial({
    uniforms: { ...light, uLit: lit },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: "varying vec3 vPlace, vFacing; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPlace = w.xyz; vFacing = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */ `
      uniform float uLit;
      uniform vec3 uFront, uBack;
      varying vec3 vPlace, vFacing;
      void main() {
        vec3 n = vFacing / max(length(vFacing), 0.001), v = normalize(cameraPosition - vPlace);
        float rim = pow(1.0 - abs(dot(n, v)), 2.5);
        float streak = smoothstep(0.90, 0.97, abs(dot(n, normalize(vec3(-0.55, 0.1, 0.8)))));
        vec3 c = vec3(1.0, 0.58, 0.24) * uLit * (0.10 + 0.55 * rim) + (uFront + uBack * 0.3 + 0.01) * (rim * 0.8 + streak * 0.9);
        gl_FragColor = vec4(c, 0.10 + 0.5 * rim + 0.2 * streak);
      }`,
  }));
  const card = new PlaneGeometry(9, 9);
  const flame = new Mesh(card, new ShaderMaterial({
    uniforms: { uLit: lit, uTime: light.uTime! },
    transparent: true,
    depthWrite: false,
    blending: 2,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = position.xy;
        vec4 middle = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        gl_Position = projectionMatrix * (middle + vec4(position.xy, 0.0, 0.0));
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLit, uTime;
      varying vec2 vAt;
      void main() {
        vec2 p = vAt;
        p.x += 0.07 * sin(uTime * 7.0 + p.y * 3.0) * smoothstep(-0.2, 0.9, p.y);
        float tall = 0.74 + 0.05 * sin(uTime * 9.1) + 0.03 * sin(uTime * 23.0);
        float up = clamp((p.y + 0.42) / max(tall * 1.5, 0.01), 0.0, 1.0);
        float wide = 0.31 * sqrt(max(up, 0.0)) * (1.0 - up) * 1.9;
        float body = smoothstep(0.05, -0.05, abs(p.x) - wide) * step(-0.42, p.y);
        vec3 c = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.86, 0.52), smoothstep(0.9, 0.1, up)) * body * 7.0;
        c += vec3(0.15, 0.25, 0.9) * body * smoothstep(0.22, 0.0, up);
        float d = length(p * vec2(1.0, 0.85));
        c += vec3(1.0, 0.52, 0.20) * (0.34 * exp(-d * 2.1) + 0.10 * exp(-d * 0.85)) * smoothstep(4.4, 2.0, d);
        gl_FragColor = vec4(c * uLit, 1.0);
      }`,
  }));
  return {
    glass, flame,
    dispose(): void {
      glassShape.dispose();
      card.dispose();
      (glass.material as ShaderMaterial).dispose();
      (flame.material as ShaderMaterial).dispose();
    },
  };
};

/** What the far window looks out on: the palms, the sea and the sky at this hour. */
export const createOutside = (hours: Uniforms): Mesh<PlaneGeometry, ShaderMaterial> => {
  const { x, y, half, high } = BACK_WINDOW;
  const mesh = new Mesh(new PlaneGeometry(half * 2, high * 2), new ShaderMaterial({
    uniforms: hours,
    vertexShader: "varying vec3 vPlace; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPlace = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uMid, uBand, uFire, uDeep, uOrbDir, uOrb;
      uniform float uStar, uMoon, uBreeze, uRain;
      varying vec3 vPlace;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float palm(vec2 p, vec2 foot, float tall, float lean) {
        vec2 q = p - foot;
        float k = clamp(q.y / tall, 0.0, 1.0);
        float trunk = abs(q.x - lean * k * k) - 0.026 * tall * (1.2 - 0.5 * k);
        float d = q.y < 0.0 || q.y > tall ? 1.0 : trunk;
        vec2 c = q - vec2(lean, tall);
        for (int i = 0; i < 7; i++) {
          float a = 0.15 + float(i) * 0.47 + 0.05 * sin(uBreeze * 1.3 + float(i));
          vec2 way = vec2(cos(a), sin(a) * 0.75);
          float far = tall * 0.62;
          float t = clamp(dot(c, way) / far, 0.0, 1.0);
          vec2 leaf = way * far * t - vec2(0.0, far * 0.62 * t * t);
          float comb = 0.62 + 0.38 * fract(t * 26.0 + 9.0 * dot(c - leaf, vec2(way.y, -way.x)) / tall);
          d = min(d, length(c - leaf) - 0.15 * tall * sin(3.14 * min(t * 0.92 + 0.10, 1.0)) * comb);
        }
        return d;
      }
      void main() {
        vec3 dir = normalize(vPlace - cameraPosition);
        float up = dir.y - 0.012;
        float h = clamp(up * 6.5, 0.0, 1.0);
        vec3 c = mix(uBand, uMid, smoothstep(0.0, 0.20, h));
        c = mix(c, uTop, smoothstep(0.18, 0.75, h));
        float near = max(dot(dir, uOrbDir), 0.0);
        c += uFire * pow(near, 14.0) * 0.8;
        c += (uOrb * smoothstep(0.99993, 0.99996, near) + uOrb * (0.10 * pow(near, 5000.0) + 0.015 * pow(near, 600.0))) * (1.0 - uRain);
        vec2 grid = dir.xy * 330.0;
        float star = step(0.93, hash(floor(grid))) * smoothstep(0.24, 0.0, length(fract(grid) - 0.5));
        c += star * uStar * 0.7 * step(0.0, up) * (1.0 - uRain);
        if (up < 0.0) {
          c = mix(uBand * 0.55 + uMid * 0.1, uDeep * 1.4 + uMid * vec3(0.10, 0.34, 0.42), smoothstep(0.0, -0.022, up));
          // White where it breaks on the sand.
          c += (uBand + uMid) * 0.22 * smoothstep(0.004, 0.0, abs(up + 0.034 + 0.002 * sin(dir.x * 60.0 + uBreeze * 0.6)));
          float glint = pow(max(dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(uOrbDir.x, 0.0, uOrbDir.z))), 0.0), 6000.0);
          c += (1.0 - uRain) * uOrb * 0.16 * glint * step(0.45, hash(floor(vec2(dir.x * 520.0, up * 1900.0) + floor(uBreeze * 2.0))));
        }
        // Far away through a small window, so drawn as through a glass.
        vec2 p = vec2(dir.x / max(-dir.z, 0.2) - 0.055, up) * 4.6;
        float tree = min(palm(p, vec2(-0.05, -0.24), 0.31, 0.045), palm(p, vec2(0.12, -0.24), 0.22, -0.04));
        tree = min(tree, p.y + 0.175 + 0.012 * sin(p.x * 40.0) + 0.008 * sin(p.x * 97.0));
        c = mix(uDeep * 0.25 + uBand * 0.05, c, smoothstep(-0.0015, 0.0025, tree));
        if (uRain > 0.001) {
          // A shower: everything greys, and the drops come down past the window.
          c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.62, 0.68, 0.76), uRain * 0.88);
          vec2 at = vPlace.xy * vec2(3.6, 0.42);
          for (int i = 0; i < 3; i++) {
            float k = float(i);
            vec2 q = at * (1.0 + 0.7 * k) + vec2(k * 3.7 + at.y * 0.10, uBreeze * (9.0 + 2.0 * k));
            vec2 cell = floor(q), f = fract(q);
            float h = hash(cell);
            c += (uBand * 0.5 + uMid * 0.6 + 0.035) * uRain * step(0.45, h) * smoothstep(0.10, 0.0, abs(f.x - 0.2 - 0.6 * hash(cell + 3.0))) * smoothstep(0.0, 0.5, f.y) * smoothstep(1.0, 0.7, f.y) * 0.55;
          }
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  mesh.position.set(x, y, ROOM.back - 1.9);
  return mesh;
};

/** His kite, facing you, tail and all. */
export const addKite = (stock: Stock, place: Matrix4): void => {
  const sail = new BufferGeometry();
  sail.setAttribute("position", new BufferAttribute(new Float32Array([0, 4.6, 0, -3.3, 0.9, 0, 0, 0.9, 0.35, 3.3, 0.9, 0, 0, -4.8, 0]), 3));
  sail.setAttribute("uv", new BufferAttribute(new Float32Array([0.5, 1, 0, 0.6, 0.5, 0.6, 1, 0.6, 0.5, 0]), 2));
  sail.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3]);
  sail.computeVertexNormals();
  stock.add(sail, place, 0xc2452a, KIND.cloth);
  stock.add(tube([[0, -4.8, 0.1], [0.8, -6.4, 0.2], [-0.6, -8.2, 0.2], [0.5, -10, 0.2]], 0.06, 24, 5), place, 0xd8c8a0, KIND.cloth);
  for (const [bx, by, turn] of [[0.6, -6.3, 0.5], [-0.5, -8.1, -0.4], [0.4, -9.8, 0.7]] as const) plank(stock, 1.5, 0.5, 0.08, place.clone().multiply(spot(bx, by, 0.25, 0, 0, turn)), 0xe0a92e, KIND.cloth);
};
/** Where it hangs until the wind is right. */
export const KITE_AT = spot(-ROOM.half + 0.5, 11, -26, 0, Math.PI / 2, 0.2);

/** His telescope: how high it turns, and how far the tube reaches behind and in front of that. */
export const SCOPE = { high: FLOOR + 14.2, back: 5.6, front: 6.2 };
/** Where it stands, which a narrow screen moves. */
export const scopeAt = { x: 16.6, z: -42.5 };
/** Three legs, about the origin. */
export const tripod = (stock: Stock): void => {
  const top = SCOPE.high - 1.5;
  const tall = top - FLOOR;
  for (const turn of [0.5, 2.6, 4.7]) {
    const out = 3.1;
    const long = Math.hypot(tall, out);
    const place = new Matrix4().makeRotationY(turn).multiply(spot(0, top - tall / 2, out / 2 + 0.35, -Math.atan2(out, tall), 0, 0));
    plank(stock, 0.55, long, 0.55, place, 0x7b4a26);
    stock.add(new CylinderGeometry(0.24, 0.12, 0.7, 10), new Matrix4().makeRotationY(turn).multiply(spot(0, FLOOR + 0.35, out + 0.3, -Math.atan2(out, tall), 0, 0)), 0xb98a3c, KIND.brass);
    // A brace from each leg to the middle.
    plank(stock, 0.26, 0.26, 1.9, new Matrix4().makeRotationY(turn).multiply(spot(0, FLOOR + tall * 0.42, 1.1, 0, 0, 0)), 0x6b4629);
  }
  stock.add(new CylinderGeometry(0.2, 0.2, tall * 0.62, 10), spot(0, top - tall * 0.31, 0), 0xb98a3c, KIND.brass);
  stock.add(turned([[0, -0.5], [0.85, -0.45], [0.95, 0], [0.8, 0.3], [0.42, 0.5], [0.38, 1.0], [0, 1.0]], 24), spot(0, top, 0), 0xb98a3c, KIND.brass);
};
/** The tube, turning about the origin: the end you look in is towards you. */
export const addTelescope = (stock: Stock): void => {
  const along = spot(0, 0, 0, -Math.PI / 2);
  const { back, front } = SCOPE;
  const brass = (points: Array<[number, number]>): void => stock.add(turned(points, 32), along, 0xc3913c, KIND.brass);
  stock.add(turned([[0.98, -1.6], [1.12, front - 1.1]], 32), along, 0x7c2f1d, KIND.wood);
  // Two drawn tubes, each going into the next, and the cup for your eye.
  brass([[0.62, -back + 0.7], [0.62, -3.2]]);
  brass([[0.62, -3.35], [0.78, -3.35], [0.8, -3.2], [0.8, -1.6]]);
  for (const [y, r, wide] of [[-1.6, 1.0, 0.4], [1.1, 1.05, 0.28], [front - 1.1, 1.14, 0.3]] as const) brass([[r - 0.05, y - wide], [r + 0.13, y - wide + 0.05], [r + 0.13, y + wide - 0.05], [r - 0.05, y + wide]]);
  brass([[1.12, front - 1.0], [1.14, front - 0.2], [1.34, front - 0.05], [1.34, front], [1.05, front], [1.05, front - 0.6]]);
  stock.add(turned([[0.3, -back + 0.25], [0.42, -back], [0.86, -back], [0.92, -back + 0.12], [0.7, -back + 0.75], [0.6, -back + 0.8]], 28), along, 0x2a1a14, KIND.clay);
  // Dark glass at either end.
  stock.add(turned([[0, -back + 0.24], [0.32, -back + 0.24]], 20), along, 0x1b3350, KIND.brass);
  stock.add(turned([[0, front - 0.45], [1.08, front - 0.55]], 24), along, 0x1b3350, KIND.brass);
  // What it turns in, and the knob that sharpens it.
  stock.add(new SphereGeometry(0.52, 16, 12), spot(0, -1.25, 0), 0xb98a3c, KIND.brass);
  stock.add(new CylinderGeometry(0.34, 0.34, 0.5, 14), spot(0.95, 0, 2.6, 0, 0, Math.PI / 2), 0xb98a3c, KIND.brass);
};

/** What the rest of the room is used for: a chest of their things, her low table, and a game chalked on the boards. */
export const SUWE = { x: 9.4, z: -39, step: 4.2 };
const corners = (stock: Stock): void => {
  // The chest, with a cushion on it.
  const { x, z } = CHEST_AT;
  plank(stock, 5.8, 4.8, 9.6, spot(x, FLOOR + 2.6, z), 0x5f3c22);
  plank(stock, 6.3, 0.8, 10.1, spot(x, FLOOR + 5.3, z), 0x7a4f2c);
  for (const dz of [-3.4, 3.4]) plank(stock, 0.15, 5.6, 0.7, spot(x + 3.02, FLOOR + 2.9, z + dz), 0xb98a3c, KIND.brass);
  stock.add(new SphereGeometry(0.42, 16, 12), spot(x + 3.2, FLOOR + 4.1, z), 0xb98a3c, KIND.brass);
  stock.add(carved((ax, ay, az) => egg(ax, ay, az, [0, 0, 0], [2.6, 1.0, 3.2]) + 0.06 * Math.sin(ax * 2 + az), [-3, -1.4, -3.6], [3, 1.4, 3.6], 0.3), spot(x, FLOOR + 6.5, z + 1.5, 0, 0.3, 0.06), 0xb5622a, KIND.cloth);
  // Her table is low enough to kneel at, and never tidy.
  const [tx, tz] = [HERS.x, HERS.z + 5];
  plank(stock, 9, 0.5, 5.6, spot(tx, FLOOR + 2.6, tz), 0x2f7f7a, KIND.paint);
  for (const dx of [-3.9, 3.9]) for (const dz of [-2.2, 2.2]) plank(stock, 0.6, 2.4, 0.6, spot(tx + dx, FLOOR + 1.2, tz + dz), 0x2f7f7a, KIND.paint);
  for (const [px, pz, turn] of [[-2.7, 0.4, 0.25], [2.9, -0.7, -0.35]] as const) stock.add(new PlaneGeometry(2.4, 3.0), spot(tx + px, FLOOR + 2.88, tz + pz, -Math.PI / 2, 0, turn), 0xe3d8bc, KIND.paper);
  ([0xc23b22, 0xe0a01e, 0x2f6f8f, 0x2f8f4a, 0x9b3d8c] as const).forEach((tone, i) => stock.add(new CylinderGeometry(0.15, 0.15, 1.5, 7), spot(tx + 1.0 + 0.55 * i, FLOOR + 3.0, tz + 1.4 + 0.5 * Math.sin(i * 2.4), Math.PI / 2, 0, i * 1.3), tone, KIND.paper));
  // Suwe, hopped on one leg.
  const chalk = (cx: number, cz: number, w: number, d: number): void => stock.add(new PlaneGeometry(w, d), spot(cx, FLOOR + 0.03, cz, -Math.PI / 2), 0xcfcabb, KIND.paper, () => 0.8);
  const { step } = SUWE;
  for (const side of [-1, 1]) chalk(SUWE.x + side * step, SUWE.z, 0.17, step * 4);
  chalk(SUWE.x, SUWE.z, 0.17, step * 4);
  for (let i = 0; i <= 4; i++) chalk(SUWE.x, SUWE.z + (i - 2) * step, step * 2, 0.17);
};

/** Everything that stays where it is. */
export const buildRoom = async (breathe: () => Promise<void>, full: boolean): Promise<{ walls: BufferGeometry; things: BufferGeometry; stool: BufferGeometry }> => {
  const walls = createStock();
  shell(walls);
  await breathe();
  const things = createStock();
  const seat = createStock();
  stool(seat);
  if (full) {
    await breathe();
    await bed(things, breathe);
    await breathe();
    desk(things);
    await breathe();
    shelf(things);
    await breathe();
    await bits(things, breathe);
    await breathe();
    corners(things);
    await breathe();
  }
  return { walls: walls.finish(), things: things.finish(), stool: seat.finish() };
};
