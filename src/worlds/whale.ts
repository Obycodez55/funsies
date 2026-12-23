import { BufferAttribute, BufferGeometry, CatmullRomCurve3, DoubleSide, Group, Mesh, ShaderMaterial, SphereGeometry, Vector3, Vector4 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { IS_TOUCH } from "../shared/device";
import { clamp, lerp, smooth, track } from "../shared/math";
import { WATER, WET, type Uniforms } from "./sea-look";
import { noise } from "./space-look";

/** A humpback. Modelled straight, nose at x = 0, then laid along the way it swims. */
const LONG = 84;
const SPINE = 15;
const EYE_AT = 0.198;
const EYE_SIZE = 0.95;
const FIN_AT = new Vector3(0.275 * LONG, -0.050 * LONG, 0.060 * LONG);

/** Over the rocks from the right, past the glass, and down into the deep. */
const PATH = new CatmullRomCurve3([
  [104, 16, -84], [66, 15, -72], [34, 10.5, -56], [6, 6, -45], [-19, 2.5, -39], [-43, -1.5, -46], [-64, -7, -66], [-74, -14, -98], [-68, -22, -142], [-54, -32, -196], [-42, -46, -260],
].map(([x, y, z]) => new Vector3(x, y, z)), false, "centripetal");
const PATH_LONG = PATH.getLength();
/** Where its eye is level with the gap beside the jellyfish: it slows there, to look. */
const MEET = (() => {
  let best = 0;
  for (let i = 0; i <= 400; i++) if (PATH.getPointAt(i / 400).x > -8.6) best = (i / 400) * PATH_LONG;
  return best + EYE_AT * LONG;
})();

const top = track([[0, 0.002], [0.02, 0.012], [0.08, 0.027], [0.18, 0.042], [0.29, 0.059], [0.40, 0.069], [0.52, 0.067], [0.64, 0.055], [0.77, 0.036], [0.90, 0.020], [0.95, 0.011], [1, 0.0004]]);
const under = track([[0, 0.004], [0.02, 0.026], [0.08, 0.053], [0.18, 0.079], [0.29, 0.088], [0.40, 0.083], [0.52, 0.069], [0.64, 0.050], [0.77, 0.032], [0.90, 0.019], [0.95, 0.010], [1, 0.0004]]);
const wide = track([[0, 0.004], [0.02, 0.022], [0.08, 0.039], [0.18, 0.053], [0.29, 0.068], [0.40, 0.076], [0.52, 0.071], [0.64, 0.054], [0.77, 0.031], [0.90, 0.013], [1, 0.006]]);

const sheet = (across: number, along: number, put: (u: number, v: number) => [number, number, number]): BufferGeometry => {
  const at: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) {
    at.push(...put(i / across, j / along));
    if (i === across || j === along) continue;
    const a = j * (across + 1) + i;
    index.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
};
/** Turns a closed shape right side out, going by the way it is thin. */
const outward = (geometry: BufferGeometry, thin: "y" | "z" | "round"): BufferGeometry => {
  const [at, normal] = [geometry.attributes.position!, geometry.attributes.normal!];
  const { count } = at;
  let [y, z, sum] = [0, 0, 0];
  for (let i = 0; i < count; i++) [y, z] = [y + at.getY(i) / count, z + at.getZ(i) / count];
  for (let i = 0; i < count; i++) sum += (thin === "z" ? 0 : normal.getY(i) * (at.getY(i) - y)) + (thin === "y" ? 0 : normal.getZ(i) * (at.getZ(i) - z));
  if (sum < 0) for (let i = 0; i < count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  return geometry;
};
/** aKind: 0 body, 1 the long arms, 2 flukes and back fin, 3 eyes. */
const marked = (geometry: BufferGeometry, kind: number): BufferGeometry => {
  geometry.deleteAttribute("uv");
  geometry.setAttribute("aKind", new BufferAttribute(new Float32Array(geometry.attributes.position!.count).fill(kind), 1));
  return geometry;
};
/** A flat fin from its root outwards: where it starts and how deep it is at each point, and how thick. */
const blade = (steps: number, lead: (v: number) => number, chord: (v: number) => number, thick: number, put: (x: number, y: number, v: number) => [number, number, number]): BufferGeometry =>
  sheet(IS_TOUCH ? 12 : 18, steps, (u, v) => {
    const a = u * Math.PI * 2;
    const k = 0.5 - 0.5 * Math.cos(a);
    return put(lead(v) + chord(v) * k, Math.sin(a) * thick * chord(v) * (1 - 0.55 * k), v);
  });

const buildWhale = (): BufferGeometry => {
  const fine = IS_TOUCH ? 0.6 : 1;
  const parts: BufferGeometry[] = [];
  parts.push(marked(outward(sheet(Math.round(72 * fine), Math.round(150 * fine), (u, v) => {
    const s = v ** 1.35;
    const a = u * Math.PI * 2 - Math.PI / 2;
    const [c, n] = [Math.cos(a), Math.sin(a)];
    // The head is flat on top; its throat hangs full below.
    const flat = 1 - 0.30 * smooth(0.26, 0.05, s);
    const z = Math.sign(c) * Math.abs(c) ** (n > 0 ? flat : 0.94) * wide(s) * LONG;
    const lip = 0.006 * LONG * smooth(0.27, 0.15, s) * smooth(0, 0.03, s) * Math.exp(-(((n + 0.12) / 0.14) ** 2));
    return [s * LONG, n * (n > 0 ? top(s) : under(s)) * LONG, z + Math.sign(c) * lip];
  }), "round"), 0));
  // The knobs on its head.
  const knobs: Array<[number, number, number]> = [];
  for (let i = 0; i < 7; i++) for (const [y, from] of [[0.94, 0.03], [0.62, 0.045], [-0.42, 0.03]] as const) knobs.push([from + i * 0.0215 + (y === 0.62 ? 0.01 : 0), y, 0.30 + 0.16 * Math.abs(Math.sin(i * 7.3 + y * 5))]);
  for (const [s, n, r] of knobs) for (const side of [-1, 1]) {
    const y = n * (n > 0 ? top(s) : under(s)) * LONG;
    const z = side * Math.sqrt(1 - n * n) ** (n > 0 ? 0.75 : 1) * wide(s) * LONG;
    parts.push(marked(new SphereGeometry(r, 10, 7).scale(1.2, 0.8, 0.8).translate(s * LONG, y, z), 0));
  }
  for (const side of [-1, 1]) {
    // Arms a third as long as the whale, knobbed along the front.
    parts.push(marked(outward(blade(Math.round(44 * fine), (v) => 7.5 * v ** 1.5 - 0.34 * Math.max(Math.sin(v * 31), 0) * (1 - v), (v) => 5.0 * Math.sin(Math.PI * (0.24 + 0.72 * v)) ** 0.75 * (1 - 0.35 * v) * Math.sqrt(1 - v ** 7) + 0.04, 0.12,
      (x, y, v) => [FIN_AT.x + x, FIN_AT.y + y, side * (FIN_AT.z - 1.2 + v * 25)]), "y"), 1));
    parts.push(marked(outward(blade(Math.round(26 * fine), (v) => LONG - 5.2 + 9.6 * v ** 1.2, (v) => 6.2 * (1 - v) ** 0.72 * (1 + 0.45 * Math.sin(v * Math.PI)) + 0.12 + 0.10 * Math.sin(v * 40), 0.075,
      (x, y, v) => [x, y, side * (0.2 + v * 13.5)]), "y"), 2));
    const s = EYE_AT;
    const y = -0.021 * LONG;
    const z = wide(s) * LONG * Math.sqrt(1 - (y / (under(s) * LONG)) ** 2);
    parts.push(marked(new SphereGeometry(EYE_SIZE, 40, 28).translate(s * LONG, y, side * (z - EYE_SIZE * 0.42)), 3));
  }
  parts.push(marked(outward(blade(12, (v) => 0.60 * LONG + 4.6 * v ** 0.9, (v) => 6.5 * (1 - v) ** 0.8 + 0.1, 0.10, (x, z, v) => [x, top(0.64) * LONG * 0.90 + v * 2.5, z]), "z"), 2));
  const whole = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return whole;
};
const EYE_CENTRE = new Vector3(EYE_AT * LONG, -0.021 * LONG, wide(EYE_AT) * LONG * Math.sqrt(1 - (0.021 / under(EYE_AT)) ** 2) - EYE_SIZE * 0.42);
const vec = (v: Vector3): string => `vec3(${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)})`;

/** For everything it swims past: they part, and by night they light up. Needs at least one uPass above 0. */
export const PASSING = /* glsl */ `
  uniform vec4 uPass[3];
  float past(vec3 p, out vec3 aside) {
    aside = vec3(0.0);
    if (uPass[0].w <= 0.0) return 0.0;
    vec3 best = vec3(1e4);
    for (int i = 0; i < 2; i++) {
      vec3 a = uPass[i].xyz, d = uPass[i + 1].xyz - a, off = p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0);
      if (dot(off, off) < dot(best, best)) best = off;
    }
    float far = length(best);
    aside = best / max(far, 0.1) * 11.0 * exp(-far * far * 0.0075) * uPass[0].w;
    return exp(-far * far * 0.0045) * uPass[0].w;
  }`;
export const createPass = () => Array.from({ length: 3 }, () => new Vector4());

export type WhaleEvent = "song" | "near" | "tail" | "answer";

export const createWhale = (shared: Uniforms, pass: Vector4[]) => {
  const root = new Group();
  const spine = Array.from({ length: SPINE }, () => new Vector3());
  const gaze = new Vector3(0, 0, 1);
  const touched = new Vector3();
  const own = {
    uSpine: { value: spine }, uGaze: { value: gaze }, uOpen: { value: 1 }, uFlap: { value: 0 }, uTuck: { value: 0 }, uRoll: { value: 0 }, uTwist: { value: 0 },
    uTouched: { value: touched }, uSince: { value: -1 },
  };
  const geometry = buildWhale();
  const material = new ShaderMaterial({
    uniforms: { ...shared, ...own }, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aKind;
      uniform vec3 uSpine[${SPINE}];
      uniform float uFlap, uTuck, uRoll, uTwist;
      varying vec3 vAt, vNormal, vOn, vFlat;
      varying float vKind, vWet;
      ${WET}
      vec3 along(float s) {
        float at = clamp(s, 0.0, 1.0) * ${(SPINE - 1).toFixed(1)};
        int i = int(min(floor(at), ${(SPINE - 2).toFixed(1)}));
        float f = at - float(i);
        vec3 b = uSpine[i], c = uSpine[i + 1];
        vec3 a = i > 0 ? uSpine[i - 1] : b * 2.0 - c;
        vec3 d = i < ${SPINE - 2} ? uSpine[i + 2] : c * 2.0 - b;
        return 0.5 * (2.0 * b + (c - a) * f + (2.0 * a - 5.0 * b + 4.0 * c - d) * f * f + (3.0 * b - a - 3.0 * c + d) * f * f * f);
      }
      mat2 turned(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
      void main() {
        vec3 p = position, n = normal;
        vOn = p;
        vFlat = n;
        vKind = aKind;
        if (aKind > 0.5 && aKind < 1.5) {
          // Held down and back, sculling slowly.
          vec3 root_ = ${vec(FIN_AT)};
          float side = sign(p.z);
          root_.z *= side;
          vec3 q = p - root_;
          float out_ = clamp(abs(q.z) / 25.0, 0.0, 1.0);
          mat2 back = turned(-side * (0.62 + 0.50 * uTuck));
          mat2 down = turned(side * (0.80 + 0.28 * uFlap + 0.25 * uFlap * out_));
          q.xz = back * q.xz; n.xz = back * n.xz;
          q.yz = down * q.yz; n.yz = down * n.yz;
          p = root_ + q;
        }
        float s = clamp(p.x / ${LONG.toFixed(1)}, 0.0, 1.0);
        vec3 mid = along(s);
        vec3 b = normalize(along(min(s + 0.03, 1.0)) - along(max(s - 0.03, 0.0)));
        vec3 side = normalize(cross(b, vec3(0.0, 1.0, 0.0)));
        vec3 up = cross(side, b);
        float roll = mix(uRoll, uTwist, s * s), c = cos(roll), r = sin(roll);
        vec3 up2 = up * c + side * r;
        side = side * c - up * r;
        up = up2;
        vAt = mid + b * (p.x - s * ${LONG.toFixed(1)}) + up * p.y + side * p.z;
        vNormal = b * n.x + up * n.y + side * n.z;
        vec4 world = modelMatrix * vec4(vAt, 1.0);
        vWet = wetTo(vAt, world);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uEye, uHero, uHeroGlow, uGaze, uTouched;
      uniform float uOpen, uSince;
      varying vec3 vAt, vNormal, vOn, vFlat;
      varying float vKind, vWet;
      ${WATER}
      ${noise(4)}
      void main() {
        vec3 look = normalize(vAt - uEye);
        vec3 n = unit(vNormal);
        // At its very edge a smooth normal can point away from you: lay it flat there.
        n = normalize(n - look * max(dot(n, look) + 0.01, 0.0));
        vec3 q = vOn;
        float s = q.x / ${LONG.toFixed(1)};
        vec3 middle = ${vec(EYE_CENTRE)};
        vec3 fromEye = vec3(q.xy, abs(q.z)) - middle;
        float big = fbm(q * vec3(0.10, 0.17, 0.17)), fine = noise3(q * 1.7), grit = noise3(q * 5.5);
        vec3 dark = mix(vec3(0.050, 0.062, 0.078), vec3(0.125, 0.145, 0.165), smoothstep(0.3, 0.7, big + 0.35 * (fine - 0.5)));
        vec3 pale = vec3(0.66, 0.68, 0.66) * (0.78 + 0.3 * fine);
        vec3 base = dark;
        float wetSkin = 1.0;
        if (vKind < 0.5) {
          float mouth = -0.9 - 9.5 * s + 26.0 * s * s - 16.0 * pow(max(s - 0.13, 0.0) / 0.07, 2.0) * 0.16;
          float throat = smoothstep(0.0, -1.0, q.y - mouth) * smoothstep(0.56, 0.44, s + 0.05 * (big - 0.5));
          float belly = smoothstep(-1.2, -4.8, q.y + 3.4 * (big - 0.5)) * smoothstep(0.80, 0.55, s);
          base = mix(base, pale, clamp(belly * smoothstep(0.42, 0.56, big + 0.35 * smoothstep(-2.0, -6.0, q.y)), 0.0, 1.0));
          // Pleats from its chin to its middle.
          float ring = atan(q.y, abs(q.z) + 0.01);
          float pleat = ring * 13.0;
          float groove = smoothstep(0.55, 0.98, cos(pleat * 6.2831853 * 0.5));
          float fold = throat * smoothstep(0.02, 0.06, s) * smoothstep(-0.2, -0.45, ring);
          base *= 1.0 - 0.72 * groove * fold;
          n = normalize(n + vec3(0.0, 1.0, 0.0) * sin(pleat * 3.14159) * 0.38 * fold);
          // The long line of its mouth.
          float line = smoothstep(0.26, 0.05, abs(q.y - mouth)) * smoothstep(0.196, 0.178, s) * smoothstep(0.002, 0.012, s);
          base *= 1.0 - 0.80 * line;
          base += 0.05 * smoothstep(0.5, 0.15, abs(q.y - mouth - 0.42)) * step(s, 0.19);
          // Barnacles where they like to sit, and old scratches.
          float crust = smoothstep(0.66, 0.78, noise3(q * 1.15 + 5.0)) * smoothstep(0.24, 0.05, s) + smoothstep(0.74, 0.84, noise3(q * 0.9 + 15.0)) * 0.6;
          base = mix(base, vec3(0.52, 0.50, 0.43) * (0.45 + 0.9 * grit), clamp(crust, 0.0, 1.0) * 0.75);
          vec2 rake = mat2(0.82, 0.57, -0.57, 0.82) * q.xy;
          float scratch = smoothstep(0.045, 0.0, abs(fract(rake.y * 0.42 + 0.35 * noise3(vec3(rake.x * 0.12, rake.y * 0.3, 3.0))) - 0.5) - 0.012) * smoothstep(0.60, 0.74, noise3(vec3(rake.x * 0.34, floor(rake.y * 0.42), 30.0)));
          base = mix(base, vec3(0.40, 0.43, 0.44), scratch * 0.28);
          // Folds of skin round its eye.
          float d = length(fromEye.xy * vec2(0.82, 1.15));
          float lids = sin(d * 7.5 - 1.0 + 0.8 * fine) * exp(-max(d - 0.8, 0.0) * 0.85) * smoothstep(0.7, 1.1, d) * smoothstep(4.0, 2.5, d);
          base *= 1.0 + 0.45 * lids;
          n = normalize(n + vec3(fromEye.x, fromEye.y, 0.0) / max(d, 0.3) * lids * 0.28);
          base *= mix(0.45, 1.0, smoothstep(0.75, 1.5, d));
        } else if (vKind < 1.5) {
          // White along the front, and nearly all underneath.
          float edge = smoothstep(0.50, 0.62, big + 0.3 * step(q.y, ${FIN_AT.y.toFixed(3)}) + 0.18 * (fine - 0.5) + 0.12 * abs(q.z) / 25.0);
          base = mix(base * 1.2, pale, edge * 0.9);
          base = mix(base, vec3(0.5, 0.47, 0.4), smoothstep(0.70, 0.82, noise3(q * 1.3)) * 0.6);
        } else if (vKind < 2.5) base = mix(base, pale, step(q.y, 0.0) * smoothstep(0.42, 0.52, fbm(q * vec3(0.30, 1.0, 0.36) + 11.0)) * step(0.9, s));

        n = normalize(n + (vec3(fine, grit, big) - 0.5) * 0.14);
        float reach = exp(-max(TOP - vAt.y, 0.0) * 0.020);
        vec3 around = mix(uLow * 1.6 + uMid * 0.55, uHigh, 0.5 + 0.5 * n.y) * 1.35;
        float facing = max(dot(n, uSunIn) * 0.8 + 0.2, 0.0);
        vec3 direct = uBeam * facing * reach * (0.30 + 2.1 * net(vAt * 0.62) + 1.3 * shaft(vAt));
        // Light comes back up off the sand to its pale side.
        around += (uMid * 0.9 + uHigh * 0.35) * smoothstep(0.1, -0.7, n.y);
        around = mix(around, vec3(dot(around, vec3(0.3, 0.5, 0.2))), 0.28);
        vec3 color = base * (around + direct) * 1.45;
        vec3 shine = reflect(look, n);
        color += (uHigh * 0.45 + uBeam * 0.35) * pow(max(dot(shine, uSunIn), 0.0), 14.0) * 0.5;
        float rim = pow(max(1.0 - abs(dot(n, look)), 0.0), 3.0);
        color += (uHigh * 0.55 + uBeam * 0.10) * rim * (0.25 + 0.75 * max(n.y, 0.0));
        vec3 to = uHero - vAt;
        float d2 = dot(to, to);
        color += (base + 0.02) * uHeroGlow * (0.3 + 0.7 * max(dot(n, to / sqrt(max(d2, 1e-4))), 0.0)) * 240.0 / (160.0 + d2);

        if (vKind > 2.5) {
          vec3 ball = normalize(fromEye);
          vec3 g = normalize(uGaze);
          float off = acos(clamp(dot(ball, g), -1.0, 1.0));
          // Brown, with a wide dark pupil.
          float a = atan(ball.y - g.y, ball.x - g.x);
          vec3 iris = mix(vec3(0.23, 0.105, 0.040), vec3(0.055, 0.026, 0.016), smoothstep(0.25, 0.62, off)) * (0.7 + 0.6 * noise3(vec3(a * 5.0, off * 4.0, 1.0)));
          vec3 e = mix(iris, vec3(0.30, 0.27, 0.25), smoothstep(0.62, 0.72, off) * 0.6);
          vec2 slot = (ball.xy - g.xy) * vec2(1.0, 1.35);
          e = mix(e, vec3(0.002), smoothstep(0.30, 0.24, length(slot)));
          e *= mix(vec3(dot(uHigh, vec3(0.33)) * 2.6 + 0.16), vec3(1.0), 0.25);
          vec3 mirror = reflect(look, normalize(vNormal));
          e += (uSky * 0.6 + 0.5) * smoothstep(0.93, 0.965, dot(mirror, normalize(vec3(-0.30, 0.60, 0.74))));
          float bow = 0.10 * ball.x * ball.x;
          float lid = max(ball.y + bow - (-0.30 + 0.84 * uOpen), (-0.34 - 0.24 * uOpen) - ball.y + bow);
          e *= 0.35 + 0.65 * smoothstep(0.0, -0.24, lid);
          color = mix(e, color * (0.8 + 0.5 * sin(lid * 16.0) * exp(-max(lid, 0.0) * 3.0)), smoothstep(-0.02, 0.02, lid));
        }
        // By night the small lights of the sea stream off its skin.
        vec3 flow = vec3(q.x * 0.75 - uTime * 1.3, q.y * 1.1, q.z * 1.1);
        float spark = 0.0;
        for (int i = 0; i < 2; i++) {
          vec3 k = flow * (i == 0 ? 0.95 : 2.3) + float(i) * 7.0, cell = floor(k);
          vec3 own = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
          float d = length(fract(k) - 0.3 - 0.4 * own);
          spark += step(0.25, own.z) * (smoothstep(0.17, 0.02, d) * 1.7 + 0.35 * exp(-d * d * 22.0)) * (0.35 + 0.65 * sin(uTime * (0.7 + own.x) + own.y * 40.0) * sin(uTime * 0.6 + own.x * 30.0));
        }
        spark = max(spark, 0.0);
        // Thickest where the water breaks over it.
        float where = 0.35 + 0.75 * smoothstep(0.42, 0.66, fbm(vec3(q.x * 0.07 - uTime * 0.12, q.y * 0.16, q.z * 0.16)));
        color += vec3(0.03, 0.42, 0.75) * uNight * (0.60 * rim + 1.25 * spark * where + 0.05 * where) * (vKind > 2.5 ? 0.0 : 1.0);
        float gone = distance(vAt, uTouched) - uSince * 22.0;
        float wave = exp(-gone * gone * 0.05) * exp(-uSince * 0.9) * step(0.0, uSince);
        color += mix(uHigh * 0.8 + 0.1, vec3(0.05, 0.75, 1.1), uNight) * wave * (0.35 + 1.2 * fine);
        gl_FragColor = vec4(seen(color, look, vWet * 0.60), 1.0);
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  root.add(mesh);

  let going = false;
  let far = 0;
  let speed = 0;
  let phase = 0;
  let roll = 0;
  let blinkIn = 1;
  let blink = 0;
  let answering = 0;
  let sung = 0;
  let passed = false;
  let greeted = false;
  let events: WhaleEvent[] = [];
  const [a, b, c, side, up, eyeAt] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const ahead = new Vector3(-0.55, -0.05, 0.8);
  const [first, last] = [PATH.getTangentAt(0), PATH.getTangentAt(1)];

  const onPath = (at: number, to: Vector3): Vector3 => {
    if (at < 0) return to.copy(PATH.points[0]!).addScaledVector(first, at);
    if (at > PATH_LONG) return to.copy(PATH.points.at(-1)!).addScaledVector(last, at - PATH_LONG);
    return PATH.getPointAt(at / PATH_LONG, to);
  };
  const lay = (): void => {
    for (let i = 0; i < SPINE; i++) {
      const s = i / (SPINE - 1);
      onPath(far - s * LONG, spine[i]!);
      spine[i]!.y += Math.sin(phase - s * 3.4) * (0.5 + 6.0 * s ** 2.1);
    }
    pass[0]!.set(spine[1]!.x, spine[1]!.y, spine[1]!.z, 0);
    pass[1]!.set(spine[7]!.x, spine[7]!.y, spine[7]!.z, 0);
    pass[2]!.set(spine[SPINE - 1]!.x, spine[SPINE - 1]!.y, spine[SPINE - 1]!.z, 0);
  };
  lay();

  return {
    root,
    get here(): boolean {
      return going;
    },
    /** Where its eye is, in the water. */
    eyeAt,
    /** 0 far off, 1 when it is right behind the glass. */
    get near(): number {
      return going ? smooth(20, 75, far) * smooth(PATH_LONG + LONG * 0.2, MEET + 60, far) : 0;
    },
    come(): void {
      if (going) return;
      going = true;
      far = -14;
      speed = 12;
      sung = 0;
      passed = greeted = false;
      own.uSince.value = -1;
      events.push("song");
    },
    go(): void {
      going = false;
      root.visible = false;
      pass[0]!.w = 0;
      events = [];
    },
    take(): WhaleEvent[] {
      const was = events;
      events = [];
      return was;
    },
    find(eye: Vector3, way: Vector3): Vector3 | null {
      if (!going) return null;
      let best = Infinity;
      for (let i = 0; i < SPINE - 1; i++) for (const f of [0, 0.5]) {
        a.copy(spine[i]!).lerp(spine[i + 1]!, f);
        const s = (i + f) / (SPINE - 1);
        const depth = b.copy(a).sub(eye).dot(way);
        const miss = b.addScaledVector(way, -depth).length();
        if (miss < Math.max(top(s), 0.02) * LONG * 1.05 && depth < best) best = depth - wide(s) * LONG * 0.8;
      }
      return best < Infinity ? eye.clone().addScaledVector(way, best) : null;
    },
    /** It answers: a slow blink, a word, and it rolls a little towards you. */
    touch(at: Vector3): void {
      touched.copy(at);
      own.uSince.value = 0;
      if (answering <= 0) events.push("answer");
      answering = 3.2;
      blink = 1;
    },
    /** `still` is how quiet you are keeping, 0 to 1. */
    update(dt: number, eye: Vector3, still: number): void {
      root.visible = going;
      if (!going) return;
      // Slower where it can see you, and slower yet if you let it look.
      const meeting = Math.exp(-(((far - MEET) / 15) ** 2));
      const wants = lerp(13.5, lerp(4.6, 1.9, still), meeting) * (answering > 0 ? 0.75 : 1);
      speed += (wants - speed) * (1 - Math.exp(-dt / 1.6));
      far += speed * dt;
      phase += dt * (0.55 + speed * 0.055);
      answering -= dt;
      roll += ((-0.20 * meeting - (answering > 0 ? 0.16 : 0)) - roll) * (1 - Math.exp(-dt / 1.8));
      own.uRoll.value = roll;
      // It banks as it turns away, and shows you the white under its tail.
      own.uTwist.value = -0.85 * smooth(MEET + 12, MEET + 62, far);
      own.uFlap.value = Math.sin(phase * 0.7 + 1);
      own.uTuck.value = smooth(105, 40, far) + 0.5 * smooth(MEET + 30, MEET + 90, far);
      if (own.uSince.value >= 0) own.uSince.value += dt;
      lay();
      pass[0]!.w = smooth(-10, 30, far) * smooth(PATH_LONG + LONG, PATH_LONG, far);

      // Its eye, and where it looks.
      const at = EYE_AT * (SPINE - 1);
      const i = Math.floor(at);
      a.copy(spine[i]!).lerp(spine[i + 1]!, at - i);
      b.copy(spine[i + 1]!).sub(spine[i]!).normalize();
      side.crossVectors(b, up.set(0, 1, 0)).normalize();
      up.crossVectors(side, b);
      const turn = lerp(roll, own.uTwist.value, EYE_AT ** 2);
      c.copy(up).multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn));
      side.multiplyScalar(Math.cos(turn)).addScaledVector(up, -Math.sin(turn));
      up.copy(c);
      eyeAt.copy(a).addScaledVector(up, EYE_CENTRE.y).addScaledVector(side, EYE_CENTRE.z + EYE_SIZE);
      c.copy(eye).sub(eyeAt).normalize();
      // It looks ahead until it comes level with you.
      const sees = smooth(MEET - 46, MEET - 16, far);
      a.set(c.dot(b), c.dot(up), Math.max(c.dot(side), 0.2)).lerp(ahead, 1 - sees);
      a.x = clamp(a.x, -0.62, 0.62);
      a.y = clamp(a.y, -0.30, 0.34);
      gaze.lerp(a.normalize(), 1 - Math.exp(-dt / 0.22)).normalize();
      blinkIn -= dt;
      if (blinkIn < 0) {
        blink = 1;
        blinkIn = 4 + 3 * Math.random();
      }
      blink = Math.max(blink - dt / (answering > 0 ? 1.5 : 0.75), 0);
      own.uOpen.value = 1 - Math.sin(Math.PI * blink) ** 1.4 * 0.98;

      if (!greeted && far > MEET - 14) {
        greeted = true;
        events.push("near");
      }
      if (sung < 1 && far > MEET + 70) {
        sung = 1;
        events.push("song");
      }
      if (!passed && far > MEET + LONG * 0.72) {
        passed = true;
        events.push("tail");
      }
      if (far > PATH_LONG + LONG + 20) this.go();
    },
    /** What the water it moves does to something there, centimetres a second each second. */
    wake(p: Vector3, to: Vector3): Vector3 {
      to.set(0, 0, 0);
      if (!going) return to;
      let least = Infinity;
      let at = 0;
      for (let i = 0; i < SPINE; i++) {
        const d = spine[i]!.distanceToSquared(p);
        if (d < least) [least, at] = [d, i];
      }
      const gap = Math.sqrt(least) - wide(at / (SPINE - 1)) * LONG;
      const hard = Math.exp(-Math.max(gap, 0) / 7);
      // Aside from its body, then drawn after its tail.
      to.copy(p).sub(spine[at]!).normalize().multiplyScalar(7 * hard);
      return to.addScaledVector(a.copy(spine[Math.max(at - 1, 0)]!).sub(spine[Math.min(at + 1, SPINE - 1)]!).normalize(), hard * (1.5 + (4 * at) / SPINE));
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
    },
  };
};
