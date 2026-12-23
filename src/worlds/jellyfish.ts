import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix3, Matrix4, Mesh,
  Points, Quaternion, ShaderMaterial, Vector3, Vector4, type Material,
} from "three";
import { IS_TOUCH } from "../shared/device";
import { clamp, lerp } from "../shared/math";
import { CLEAR, STIRS, WATER, WET, type Uniforms } from "./sea-look";
import { PASSING } from "./whale";
import { noise } from "./space-look";

/** Where a jellyfish has just been, for its arms to follow. */
const TRAIL = 14;
const TRAIL_TAU = 0.15;

/** How far the bell is squeezed: quickly in, slowly out, once for each whole number. */
const SQUEEZE = /* glsl */ `
  float squeeze(float at) {
    float f = fract(at);
    return smoothstep(0.0, 0.20, f) * (1.0 - smoothstep(0.22, 0.88, f));
  }`;
const squeeze = (at: number): number => {
  const f = at - Math.floor(at);
  const s = (a: number, b: number): number => {
    const k = clamp((f - a) / (b - a), 0, 1);
    return k * k * (3 - 2 * k);
  };
  return s(0, 0.2) * (1 - s(0.22, 0.88));
};

/** The bell for a jellyfish of radius 1. a goes round, v from the top to the rim and on underneath. */
const BELL = /* glsl */ `
  uniform float uPhase, uTime;
  ${SQUEEZE}
  vec3 bell(float a, float v) {
    float c = squeeze(uPhase - v * 0.13);
    float th = v * 1.66;
    float skirt = smoothstep(0.62, 1.0, v);
    float lobes = abs(cos(a * 8.0));
    float r = sin(th) * (1.0 - 0.30 * c * v * v);
    r += skirt * (0.17 - 0.30 * c) + 0.012 * (1.0 - lobes) * smoothstep(0.15, 0.6, v);
    float y = cos(th) * 0.66 * (1.0 + 0.20 * c) + 0.05 * exp(-v * v * 30.0);
    float rim = skirt * skirt;
    y -= rim * (0.10 + 0.21 * sqrt(lobes)) * (1.0 - 0.35 * c);
    // The rim never quite holds still.
    r += rim * 0.045 * sin(a * 16.0 + uTime * 1.3) + rim * 0.03 * sin(a * 3.0 - uTime * 0.8);
    y += rim * 0.030 * sin(a * 5.0 + uTime * 0.9);
    return vec3(cos(a) * r, y, sin(a) * r);
  }`;

const BODY = /* glsl */ `
  uniform vec3 uBody, uTrail[${TRAIL}];
  uniform mat3 uTurn;
  uniform float uSize;
  uniform vec4 uStirs[${STIRS}];
  /** Where the body was, this share of the way back along its trail. */
  vec3 trail(float s) {
    float at = clamp(s, 0.0, 1.0) * ${(TRAIL - 1).toFixed(1)};
    int i = int(min(floor(at), ${(TRAIL - 2).toFixed(1)}));
    return mix(uTrail[i], uTrail[i + 1], at - float(i));
  }
  vec3 stirred(vec3 p, float free) {
    for (int i = 0; i < ${STIRS}; i++) {
      vec3 off = p - uStirs[i].xyz;
      p += off * exp(-dot(off, off) * 0.14) * uStirs[i].w * 0.35 * free;
    }
    return p;
  }`;

const bellGeometry = (around: number, down: number): BufferGeometry => {
  const at = new Float32Array((around + 1) * (down + 1) * 3);
  const index: number[] = [];
  for (let j = 0; j <= down; j++) for (let i = 0; i <= around; i++) {
    at.set([(i / around) * Math.PI * 2, (j / down) ** 0.85, 0], (j * (around + 1) + i) * 3);
    if (i === around || j === down) continue;
    const a = j * (around + 1) + i;
    index.push(a, a + 1, a + around + 1, a + 1, a + around + 2, a + around + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(at, 3));
  geometry.setIndex(index);
  return geometry;
};

/** Strips, each `long` pieces by `wide`: x along, y across from -1 to 1, z which one. */
const strips = (count: number, long: number, wide: number): BufferGeometry => {
  const at: number[] = [];
  const index: number[] = [];
  for (let n = 0; n < count; n++) for (let j = 0; j <= long; j++) for (let i = 0; i <= wide; i++) {
    const a = at.length / 3;
    at.push(j / long, (i / wide) * 2 - 1, n);
    if (i < wide && j < long) index.push(a, a + 1, a + wide + 1, a + 1, a + wide + 2, a + wide + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  geometry.setIndex(index);
  return geometry;
};

/** Light passing into and through soft clear flesh. */
const FLESH = /* glsl */ `
  uniform vec3 uEye, uTint, uDeep, uShine;
  uniform float uGlowing;
  uniform vec4 uFlash;
  /** A ring of light running out from where it was touched. */
  float flash(vec3 p) {
    float gone = distance(p, uFlash.xyz) - uFlash.w * 17.0;
    return 0.62 * exp(-gone * gone * 0.16) * exp(-uFlash.w * 1.5) * step(0.0, uFlash.w) + 0.20 * exp(-uFlash.w * 2.4) * step(0.0, uFlash.w);
  }
  vec3 daylight(vec3 n, vec3 p) {
    float into = 0.55 + 0.45 * dot(n, uSunIn);
    return mix(uMid, uHigh, 0.5 + 0.5 * n.y) * 1.1 + uBeam * (0.30 + 0.75 * into * into) * (0.75 + 0.7 * shaft(p));
  }`;

const ARMS = 4;
const LINES = IS_TOUCH ? 20 : 32;
interface Shapes { bell: BufferGeometry; arms: BufferGeometry; lines: BufferGeometry }
export const createShapes = (): Shapes => ({
  bell: IS_TOUCH ? bellGeometry(96, 26) : bellGeometry(160, 44),
  arms: strips(ARMS * 2, IS_TOUCH ? 60 : 110, 6),
  lines: strips(LINES, IS_TOUCH ? 34 : 56, 1),
});

export interface JellyLook {
  size: number;
  /** Its flesh, the marks on it, and its own light, as linear colours. */
  tint: [number, number, number];
  deep: [number, number, number];
  shine: [number, number, number];
  arms: number;
  lines: number;
  beat: number;
}

/** One jellyfish worth looking at closely, drawn in the sea's own space. */
export const createJelly = (shared: Uniforms, shapes: Shapes, look: JellyLook, home: Vector3, seed: number, order: number) => {
  const body = home.clone();
  const speed = new Vector3();
  const push = new Vector3();
  const spin = new Quaternion();
  const lean = new Quaternion();
  const [up, toward] = [new Vector3(0, 1, 0), new Vector3()];
  const twist = new Quaternion();
  const matrix = new Matrix4();
  const trail = Array.from({ length: TRAIL }, () => home.clone());
  const turn = new Matrix3();
  let beat = seed;
  let began = false;
  let hurry = 0;
  let old = seed * 10;
  /** A hand held out to it: where, from its own place, and how much it minds. */
  const call = new Vector3();
  let called = false;
  let heed = 0;
  const uniforms = {
    ...shared,
    uBody: { value: body }, uTurn: { value: turn }, uTrail: { value: trail }, uSize: { value: look.size }, uPhase: { value: 0 },
    uTint: { value: new Vector3(...look.tint) }, uDeep: { value: new Vector3(...look.deep) }, uShine: { value: new Vector3(...look.shine) },
    uGlowing: { value: 0 }, uFlash: { value: new Vector4(0, 0, 0, -1) }, uLong: { value: new Vector3(look.arms, look.lines, seed) },
  };
  const bellMaterial = (side: typeof FrontSide | typeof BackSide): ShaderMaterial => new ShaderMaterial({
    ...CLEAR, side, uniforms,
    vertexShader: /* glsl */ `
      ${BELL}
      ${BODY}
      ${WET}
      varying vec3 vAt, vNormal, vOwn;
      varying vec2 vOn;
      varying float vWet;
      void main() {
        float a = position.x, v = position.y, e = 0.012;
        vec3 p = bell(a, v);
        vec3 da = bell(a + e, v) - bell(a - e, v), dv = bell(a, v + e) - bell(a, max(v - e, 0.0));
        // At the very top going round goes nowhere.
        vec3 n = v < 0.02 ? vec3(0.0, 1.0, 0.0) : normalize(cross(dv, da));
        if (dot(n, vec3(p.x, p.y + 0.35, p.z)) < 0.0) n = -n;
        vOwn = p;
        vOn = vec2(a, v);
        vNormal = uTurn * n;
        vAt = uBody + uTurn * p * uSize;
        vAt = mix(vAt, stirred(vAt, 1.0), v * 0.6);
        vec4 world = modelMatrix * vec4(vAt, 1.0);
        vWet = wetTo(vAt, world);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      ${WATER}
      ${FLESH}
      ${noise(3)}
      uniform float uPhase;
      varying vec3 vAt, vNormal, vOwn;
      varying vec2 vOn;
      varying float vWet;
      void main() {
        vec3 look = normalize(vAt - uEye);
        vec3 n = unit(vNormal);
        float inside = ${side === BackSide ? "1.0" : "0.0"};
        float facing = abs(dot(n, look));
        float v = vOn.y, k = abs(fract(vOn.x * 16.0 / 6.2831853) - 0.5) * 2.0;
        // Sixteen marks that open out towards the rim, like the spokes of a compass.
        float grain = fbm(vOwn * 7.0);
        float wide = 0.05 + 0.36 * smoothstep(0.22, 0.95, v);
        float mark = (1.0 - smoothstep(wide * 0.45, wide, k + 0.22 * (grain - 0.45))) * smoothstep(0.20, 0.42, v) * (1.0 - smoothstep(0.90, 1.0, v) * 0.6);
        float freckle = smoothstep(0.60, 0.74, noise3(vOwn * 26.0)) * smoothstep(0.02, 0.3, v) * 0.45;
        float line = exp(-pow(k * 13.0, 2.0)) * smoothstep(0.1, 0.35, v);
        float rim = smoothstep(0.90, 1.0, v);
        // Fine canals fork on their way out, and rings of muscle cross them.
        float fork = abs(fract(vOn.x * 64.0 / 6.2831853 + 0.10 * sin(v * 17.0)) - 0.5) * 2.0;
        float canal = exp(-pow((1.0 - fork) * 7.0, 2.0)) * smoothstep(0.44, 0.70, v) * (0.55 + 0.45 * grain);
        float muscle = (0.5 + 0.5 * sin(v * 190.0 + 5.0 * grain)) * smoothstep(0.50, 0.66, v) * smoothstep(0.94, 0.84, v);
        // Four pale horseshoes near its top: where it keeps its eggs.
        float quarter = (fract(vOn.x / 1.5707963 + 0.12) - 0.5) * 1.5707963 * sin(v * 1.66) * 1.25;
        vec2 shoe = vec2(quarter, v - 0.33);
        float bow = abs(length(shoe) - 0.125 - 0.020 * (grain - 0.5) - 0.004 * sin(atan(shoe.y, shoe.x) * 9.0));
        float eggs = smoothstep(0.044, 0.006, bow) * 0.8 * smoothstep(-0.115, -0.05, shoe.y);
        // A bead at each notch of the rim, which is how it knows up from down.
        float bead = exp(-k * k * 90.0 - (v - 0.955) * (v - 0.955) * 2600.0);
        // Looking along the skin you see through much more of it.
        float thick = 1.0 / (facing + 0.13);
        float dense = 0.085 + 0.05 * grain + 0.55 * mark + 0.22 * freckle + 0.22 * rim + 0.13 * canal + 0.05 * muscle + 0.46 * eggs + 0.6 * bead + 0.10 * (1.0 - smoothstep(0.0, 0.25, v));
        float alpha = 1.0 - exp(-dense * thick * mix(1.0, 0.75, inside));
        vec3 flesh = mix(uTint, uDeep, clamp(mark * 0.85 + freckle * 0.7 + line * 0.3 + canal * 0.35 + eggs * 0.55 + bead, 0.0, 1.0));
        vec3 color = flesh * daylight(n, vAt) * mix(1.25, 0.85, inside);
        // Light carried round inside the bell and let out at its edges.
        float edge = pow(max(1.0 - facing, 0.0), 3.0);
        color += (uTint * 0.45 + 0.35) * (uHigh * 0.8 + uBeam * 0.45) * edge;
        float beat = 0.62 + 0.38 * sin((uPhase - v * 0.35) * 6.2831853 - 1.0);
        float own = 0.10 + 0.75 * mark + 0.9 * edge + 1.2 * rim + 0.6 * line + 0.45 * canal + 0.18 * muscle + 0.9 * eggs + 1.5 * bead + 0.35 * exp(-v * v * 14.0);
        color += uShine * uGlowing * own * beat * 2.1;
        float lit = flash(vAt);
        color += (uShine * 1.6 + 0.35) * lit * (0.25 + own);
        // The world behind, bent by its curve.
        vec3 bent = refract(look, dot(n, look) > 0.0 ? -n : n, 0.86);
        color = mix(color, water(bent) * 1.35 + color * 0.55, 0.30 * (1.0 - mark));
        vec3 glint = reflect(look, dot(n, look) > 0.0 ? -n : n);
        color = seen(color, look, vWet);
        vec3 add = uBeam * (pow(max(dot(glint, uSunIn), 0.0), 90.0) * 1.1 * (0.25 + 1.5 * net(vAt * 2.0)) + 0.06 * pow(max(dot(glint, uSunIn), 0.0), 7.0)) * (1.0 - inside);
        add += uHigh * 0.22 * smoothstep(0.55, 1.0, glint.y) * (1.0 - inside) * (0.4 + 0.6 * net(vAt));
        gl_FragColor = vec4(color * alpha + add * exp(-max(vWet, 0.0) * 0.012), alpha);
      }`,
  });
  const arms = new ShaderMaterial({
    ...CLEAR, side: DoubleSide, uniforms,
    vertexShader: /* glsl */ `
      ${BELL}
      ${BODY}
      ${WET}
      uniform vec3 uLong;
      varying vec3 vAt, vOwn;
      varying vec2 vOn;
      varying float vWet;
      void main() {
        float s = position.x, w = position.y, n = position.z;
        // Two frills to each arm, crossed, so it is full from every side.
        float arm = floor(n * 0.5), second = mod(n, 2.0);
        float a = (arm + 0.13 * uLong.z) * 1.5707963 + 0.4;
        float c = squeeze(uPhase - 0.18 - s * 0.55);
        vec3 root1 = vec3(cos(a) * 0.17, 0.20, sin(a) * 0.17);
        float span = uLong.x * (0.82 + 0.30 * fract(arm * 0.618 + uLong.z));
        vec3 back = trail(s * 0.85) - uBody;
        vec3 p = uBody + uTurn * root1 * uSize + back * (0.25 + 0.75 * s) * smoothstep(0.0, 0.25, s);
        vec3 down = normalize(mix(uTurn * vec3(0.0, -1.0, 0.0), vec3(0.0, -1.0, 0.0), smoothstep(0.0, 0.5, s)));
        p += down * span * s * (1.0 + 0.10 * c);
        float t = uTime * 0.55 + arm * 1.9 + uLong.z * 7.0;
        p += vec3(cos(a) * 0.55 + 0.9 * sin(t - s * 5.0) * s, 0.0, sin(a) * 0.55 + 0.9 * cos(t * 0.83 - s * 4.3) * s) * uSize * 0.36 * smoothstep(0.0, 0.5, s);
        float round_ = a + s * (5.5 + arm) + second * 1.5707963 + 0.4 * sin(t * 0.7);
        vec3 across = vec3(cos(round_), 0.0, sin(round_)), out1 = vec3(-sin(round_), 0.0, cos(round_));
        float breadth = uSize * 0.27 * smoothstep(-0.02, 0.10, s) * pow(1.0 - s, 0.55) * (1.0 - 0.25 * second);
        float frill = w * w;
        float f = s * span * 3.3 / uSize * 4.8;
        p += across * w * breadth * (0.75 + 0.25 * sin(f * 0.9 + w));
        p += (out1 * sin(f * 1.7 + w * 1.4 + t) + across * 0.5 * cos(f * 2.3 - t)) * breadth * 0.62 * frill;
        p.y += sin(f * 2.1 + w * 2.0) * breadth * 0.35 * frill;
        p = stirred(p, s);
        vAt = p;
        vOwn = vec3(s * span, w * breadth * 2.0, n);
        vOn = vec2(s, w);
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWet = wetTo(p, world);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      ${WATER}
      ${FLESH}
      ${noise(3)}
      varying vec3 vAt, vOwn;
      varying vec2 vOn;
      varying float vWet;
      void main() {
        vec3 look = normalize(vAt - uEye);
        vec3 n = unit(cross(dFdx(vAt), dFdy(vAt)));
        if (dot(n, look) > 0.0) n = -n;
        float facing = abs(dot(n, look)), edge = abs(vOn.y);
        float lace = noise3(vOwn * vec3(5.0, 6.0, 3.0));
        // Torn and holed towards the edges, like wet lace.
        float knit = noise3(vOwn * vec3(13.0, 17.0, 3.0) + 5.0);
        float cut = smoothstep(1.0, 0.86, edge + (0.55 * (lace - 0.42) + 0.30 * (knit - 0.45)) * edge) * mix(1.0, smoothstep(0.27, 0.40, knit), 0.65 * edge);
        float vein = 1.0 - smoothstep(0.02, 0.07, abs(knit - 0.5));
        float dense = (0.10 + 0.22 * lace + 0.13 * vein + 0.42 * pow(edge, 6.0) + 0.30 * exp(-edge * edge * 30.0)) / (facing + 0.24);
        float alpha = (1.0 - exp(-dense)) * cut * smoothstep(1.0, 0.86, vOn.x) * smoothstep(-0.01, 0.05, vOn.x);
        vec3 flesh = mix(uTint * 0.6 + 0.42, uDeep * 0.7 + uTint * 0.3, exp(-edge * edge * 24.0) * 0.55);
        vec3 color = flesh * daylight(n, vAt) * 1.35;
        float own = 0.22 + 0.9 * pow(edge, 5.0) + 0.45 * exp(-edge * edge * 30.0);
        color += (uShine * 0.8 + 0.10) * 1.7 * uGlowing * own * (0.75 + 0.25 * sin(uTime * 1.1 - vOn.x * 9.0)) * (1.0 - 0.5 * vOn.x);
        color += (uShine * 1.6 + 0.35) * flash(vAt) * own;
        color = seen(color, look, vWet);
        gl_FragColor = vec4(color * alpha, alpha * 0.92);
      }`,
  });
  const lines = new ShaderMaterial({
    ...CLEAR, side: DoubleSide, uniforms,
    vertexShader: /* glsl */ `
      ${BELL}
      ${BODY}
      ${WET}
      uniform vec3 uLong;
      uniform float uTall;
      varying vec3 vAt;
      varying vec3 vOn;
      varying float vWet, vThin;
      vec3 line(float s, float n) {
        float odd = fract(n * 0.6180339 + uLong.z), odd2 = fract(n * 0.7548776 + uLong.z * 3.0);
        float a = (n + 0.5) * 6.2831853 / ${LINES.toFixed(1)};
        vec3 from = bell(a, 0.945);
        float span = uLong.y * (0.55 + 0.75 * odd);
        vec3 hang = uTurn * from * uSize;
        vec3 back = trail(s) - uBody;
        // Drawn in under the bell a little, then hanging free.
        vec3 p = uBody + hang * (1.0 - 0.34 * smoothstep(0.0, 0.7, s)) + back * smoothstep(0.0, 0.2, s);
        p.y -= span * s;
        float t = uTime * (0.42 + 0.2 * odd2) + odd * 40.0;
        float c = squeeze(uPhase - 0.1 - s * 0.9);
        p.xz += vec2(sin(t - s * 6.5) + 0.45 * sin(t * 1.7 - s * 14.0), cos(t * 0.9 - s * 5.6) + 0.45 * cos(t * 1.5 + s * 12.0)) * uSize * 0.30 * pow(s, 0.8) * (0.5 + odd2) * (1.0 - 0.3 * c);
        // Each hangs in its own slow curls, tighter towards the end.
        p += vec3(sin(s * s * 26.0 + odd * 30.0 + t), 0.35 * sin(s * 19.0 + odd2 * 20.0), cos(s * s * 23.0 + odd2 * 30.0 - t)) * uSize * 0.11 * s;
        p += normalize(hang + 0.001) * uSize * 0.06 * sin(s * 11.0 - uPhase * 6.2831853) * s * (1.0 - s);
        return stirred(p, s);
      }
      void main() {
        float s = position.x, n = position.z;
        vec3 p = line(s, n), next = line(s + 0.012, n);
        vec4 world = modelMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * viewMatrix * world;
        vec3 side = normalize(cross(next - p, p - uEye));
        // Never thinner than a pixel, only fainter, or it would break up into dots.
        float pixel = 1.7 * gl_Position.w / (projectionMatrix[1][1] * uTall) / length(modelMatrix[0].xyz) * 1.0;
        float width = uSize * (0.0036 + 0.0050 * exp(-s * 5.0) + 0.0070 * exp(-s * 60.0)) * (1.0 - 0.6 * s), drawn1 = max(width, pixel);
        vThin = width / drawn1;
        p += side * position.y * drawn1;
        vAt = p;
        vOn = vec3(s, position.y, n);
        world = modelMatrix * vec4(p, 1.0);
        vWet = wetTo(p, world);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      ${WATER}
      ${FLESH}
      varying vec3 vAt, vOn;
      varying float vWet, vThin;
      void main() {
        vec3 look = normalize(vAt - uEye);
        float s = vOn.x, round_ = sqrt(max(1.0 - vOn.y * vOn.y, 0.0));
        float bead = 0.62 + 0.38 * sin(s * 150.0 + vOn.z * 5.0);
        vec3 flesh = mix(uDeep, uTint, 0.45 + 0.35 * s);
        vec3 color = flesh * daylight(vec3(0.0, 0.4, 0.0), vAt) * 1.5;
        float running = pow(0.5 + 0.5 * sin(uTime * 1.6 - s * 7.0 + vOn.z * 2.4), 6.0);
        color += uShine * 1.9 * uGlowing * (0.30 + 0.9 * running) * bead * (1.0 - 0.6 * s);
        color += (uShine * 1.6 + 0.35) * flash(vAt) * 1.2;
        color = seen(color, look, vWet);
        float alpha = (0.35 + 0.4 * round_) * vThin * smoothstep(1.0, 0.55, s) * smoothstep(0.0, 0.022, s);
        gl_FragColor = vec4(color * alpha, alpha);
      }`,
  });
  const root = new Group();
  const parts: Array<[BufferGeometry, Material]> = [[shapes.bell, bellMaterial(BackSide)], [shapes.lines, lines], [shapes.arms, arms], [shapes.bell, bellMaterial(FrontSide)]];
  parts.forEach(([geometry, material], i) => {
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order + i * 0.1;
    root.add(mesh);
  });

  return {
    root,
    body,
    home,
    size: look.size,
    /** How bright it is just now: its own light, and any flash. */
    get light(): number {
      const { w } = uniforms.uFlash.value;
      return uniforms.uGlowing.value + (w >= 0 ? 2.2 * Math.exp(-w * 1.8) : 0);
    },
    /** Startled from there: lights up, and swims off. */
    touch(at: Vector3, strength = 1): void {
      uniforms.uFlash.value.set(at.x, at.y, at.z, 0);
      toward.copy(body).sub(at);
      toward.z = -Math.abs(toward.z) * 0.6;
      toward.y = Math.abs(toward.y) * 0.4 + 1.2;
      push.add(toward.normalize().multiplyScalar(5.5 * strength));
      hurry = Math.min(hurry + strength, 1.6);
      if (squeeze(beat) < 0.35) beat = Math.ceil(beat - 0.02);
    },
    /** Only the light, as it passes from one to the next. */
    glow(at: Vector3): void {
      if (uniforms.uFlash.value.w < 0 || uniforms.uFlash.value.w > 1.2) uniforms.uFlash.value.set(at.x, at.y, at.z, 0);
    },
    /** Carried along by moving water. */
    carry(by: Vector3): void {
      push.add(by);
    },
    /** Drawn to a hand, as far as it will go from its place. */
    beckon(at: Vector3 | null): void {
      called = at !== null;
      if (at) call.copy(at).sub(home).clampLength(0, look.size * 0.75 + 2.2);
    },
    get heed(): number {
      return heed;
    },
    /** True once, as each squeeze begins. */
    squeezed(): boolean {
      const was = began;
      began = false;
      return was;
    },
    update(dt: number, glowing: number): void {
      old += dt;
      heed += ((called ? 1 : 0) - heed) * (1 - Math.exp(-dt / (called ? 0.9 : 2.2)));
      hurry *= Math.exp(-dt / 1.4);
      uniforms.uGlowing.value = glowing + heed * 0.28;
      const before = squeeze(beat);
      const last = Math.floor(beat);
      beat += dt * look.beat * (1 + 1.5 * hurry + 0.45 * heed);
      if (Math.floor(beat) !== last) began = true;
      uniforms.uPhase.value = beat % 1000;
      const kick = Math.max(squeeze(beat) - before, 0);
      up.set(0, 1, 0).applyQuaternion(lean);
      // Each squeeze sends it on its way; in between it sinks and drifts back towards its place.
      speed.addScaledVector(up, kick * look.size * 0.85);
      speed.addScaledVector(push, 1 - Math.exp(-dt / 0.12));
      push.multiplyScalar(Math.exp(-dt / 0.12));
      const wander = look.size * 0.42 * (1 - 0.7 * heed);
      toward.set(
        home.x + wander * (Math.sin(old * 0.11) + 0.5 * Math.sin(old * 0.23 + seed)),
        home.y + wander * 0.6 * Math.sin(old * 0.15 + seed * 2),
        home.z + wander * 0.8 * Math.sin(old * 0.09 + seed * 5),
      ).addScaledVector(call, heed).sub(body);
      speed.addScaledVector(toward, dt * (0.35 + 0.55 * heed));
      speed.y -= dt * look.size * 0.20;
      speed.multiplyScalar(Math.exp(-dt * 0.95));
      body.addScaledVector(speed, dt);
      // It leans the way it is going, and turns slowly about itself.
      toward.set(speed.x * 0.10 + 0.13 * Math.sin(old * 0.17 + seed), 1, speed.z * 0.10 + 0.11 * Math.cos(old * 0.14 + seed)).normalize();
      lean.slerp(spin.setFromUnitVectors(up.set(0, 1, 0), toward), 1 - Math.exp(-dt / 0.7));
      twist.setFromAxisAngle(up.set(0, 1, 0), old * 0.05);
      turn.setFromMatrix4(matrix.makeRotationFromQuaternion(spin.copy(lean).multiply(twist)));
      trail[0]!.copy(body);
      const k = 1 - Math.exp(-dt / TRAIL_TAU);
      for (let i = TRAIL - 1; i > 0; i--) trail[i]!.lerp(trail[i - 1]!, k);
      if (uniforms.uFlash.value.w >= 0) uniforms.uFlash.value.w += dt;
    },
    dispose(): void {
      for (const [, material] of parts) material.dispose();
    },
  };
};
export type Jelly = ReturnType<typeof createJelly>;

/** A simpler one, for when there are hundreds. aPart: 0 bell, 1 arms, 2 tentacles. */
const smallJelly = (): InstancedBufferGeometry => {
  const at: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  const grid = (across: number, along: number, put: (u: number, v: number) => [number, number, number], kind: number): void => {
    const from = part.length;
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) {
      at.push(...put(i / across, j / along));
      part.push(kind);
      if (i === across || j === along) continue;
      const a = from + j * (across + 1) + i;
      index.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
    }
  };
  grid(20, 8, (u, v) => [u * Math.PI * 2, v, 0], 0);
  for (let n = 0; n < 3; n++) grid(1, 12, (u, v) => [v, u * 2 - 1, n], 1);
  for (let n = 0; n < 8; n++) grid(1, 9, (u, v) => [v, u * 2 - 1, n], 2);
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  geometry.setAttribute("aPart", new BufferAttribute(new Float32Array(part), 1));
  geometry.setIndex(index);
  return geometry;
};

/** The ones that rise at dusk, and the living sparks among them. */
export const createSwarm = (shared: Uniforms) => {
  const count = IS_TOUCH ? 150 : 420;
  const place = new Float32Array(count * 4);
  const kind = new Float32Array(count * 4);
  let seed = 11;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) / 0xffffff;
  };
  const order = Array.from({ length: count }, (_, i) => {
    // Spread evenly over the view at every distance, so the far ones make a crowd.
    const far = 34 + 330 * random() ** 0.85;
    const wide = (far + 60) * 0.34;
    let x = (random() * 2 - 1) * wide - far * 0.05;
    const y = (random() * 1.8 - 0.98) * (far + 60) * 0.19 + 1;
    // Not through the rock on the right.
    if (x > 12 && y < 6) x = -x;
    // The hero has the middle to itself; only the far crowd shows behind it.
    if (far < 130 && Math.abs((x * 60) / (far + 60) + 1.4) < 6.5) x -= ((far + 60) / 60) * (x < 0 ? 9 : -9);
    // Some hang far down the drop, for whoever looks over the edge.
    if (i % 5 === 4) {
      const down = 24 + 105 * random();
      return { x: -44 + 40 * random(), y: -down, z: -8 - 85 * random(), size: lerp(0.7, 2.2, random() ** 2), early: i < count * 0.09 ? -1 : random() * 0.6 };
    }
    return { x, y: Math.min(y, 17), z: -far, size: lerp(0.5, 1.75, random() ** 2.6) * (1 + far * 0.004), early: i < count * 0.09 ? -1 : random() };
  }).sort((a, b) => a.z - b.z);
  order.forEach(({ x, y, z, size, early }, i) => {
    place.set([x, y, z, size], i * 4);
    kind.set([random(), random(), early, random()], i * 4);
  });
  const geometry = smallJelly();
  geometry.instanceCount = count;
  geometry.setAttribute("aPlace", new InstancedBufferAttribute(place, 4));
  geometry.setAttribute("aKind", new InstancedBufferAttribute(kind, 4));
  const wave = { value: new Vector4(0, 0, 0, -1) };
  const uniforms = { ...shared, uWave: wave };
  /** Cool colours mostly, with a warm one here and there. */
  const COLOURS = /* glsl */ `
    vec3 shine(float k) {
      vec3 c = mix(vec3(0.015, 0.40, 1.00), vec3(0.02, 0.85, 0.75), smoothstep(0.15, 0.45, k));
      c = mix(c, vec3(0.30, 0.12, 1.00), smoothstep(0.50, 0.62, k));
      c = mix(c, vec3(1.00, 0.08, 0.46), smoothstep(0.76, 0.84, k));
      return mix(c, vec3(1.00, 0.40, 0.07), smoothstep(0.92, 0.95, k));
    }
    uniform vec4 uWave;
    float passing(vec3 p) {
      if (uWave.w < 0.0) return 0.0;
      float gone = distance(p, uWave.xyz) - uWave.w * 46.0;
      return exp(-gone * gone * (gone > 0.0 ? 0.02 : 0.0022)) * exp(-uWave.w * 0.28);
    }`;
  const mesh = new Mesh(geometry, new ShaderMaterial({
    ...CLEAR, side: DoubleSide, uniforms,
    vertexShader: /* glsl */ `
      attribute float aPart;
      attribute vec4 aPlace, aKind;
      uniform float uTime, uRisen, uTall, uNight;
      varying vec3 vAt, vNormal, vShine;
      varying vec3 vOn;
      varying float vWet, vPart, vLit, vThin, vBeat;
      ${SQUEEZE}
      ${COLOURS}
      ${WET}
      ${PASSING}
      void main() {
        float size = aPlace.w, t = uTime * (0.20 + 0.16 * aKind.w) / sqrt(size) + aKind.x * 50.0;
        float up = aKind.z < 0.0 ? 1.0 : smoothstep(aKind.z * 0.62, aKind.z * 0.62 + 0.38, uRisen);
        if (up <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        vec3 at = aPlace.xyz;
        at.y -= (1.0 - up) * (70.0 + 60.0 * aKind.y);
        // Forever swimming up a little and sinking back.
        float swim = uTime * 0.07 * (0.6 + aKind.w) + aKind.y * 20.0;
        at += vec3(sin(swim), 0.9 * sin(swim * 1.7 + 1.0), cos(swim * 0.8)) * size * vec3(2.4, 2.0, 2.4);
        at.y += size * 0.34 * squeeze(t - 0.1);
        vec3 aside;
        float brushed = past(at, aside);
        at += aside;
        float c = squeeze(t);
        vec3 lean = vec3(cos(swim) * 0.28, 1.0, -sin(swim * 0.8) * 0.28 + 0.12 * sin(aKind.x * 9.0));
        vec3 y1 = normalize(lean), x1 = normalize(cross(y1, vec3(0.0, 0.0, 1.0))), z1 = cross(x1, y1);
        mat3 turn = mat3(x1, y1, z1);
        vec3 p, n = vec3(0.0, 0.0, 1.0);
        vThin = 1.0;
        if (aPart < 0.5) {
          float v = position.y, th = v * 1.70, a = position.x, tall = mix(0.62, 1.05, aKind.y);
          c = squeeze(t - v * 0.12);
          float r = sin(th) * (1.0 - 0.34 * c * v * v) + 0.10 * smoothstep(0.7, 1.0, v) * (1.0 - 2.0 * c);
          p = vec3(cos(a) * r, cos(th) * tall * (1.0 + 0.2 * c), sin(a) * r);
          n = normalize(vec3(cos(a) * sin(th), cos(th) / tall + 0.001, sin(a) * sin(th)));
          p = at + turn * p * size;
          n = turn * n;
        } else {
          float s = position.x, k = position.z, arms = 2.0 - aPart;
          float a = k * (arms > 0.5 ? 2.0944 : 0.7854) + aKind.x * 6.0;
          float span = size * (arms > 0.5 ? 2.6 : 4.6) * (0.7 + 0.6 * fract(k * 0.618 + aKind.w));
          vec3 from = vec3(cos(a), 0.0, sin(a)) * (arms > 0.5 ? 0.16 : 0.92 - 0.3 * c);
          p = at + turn * (from * size) - mix(y1, vec3(0.0, 1.0, 0.0), 0.5 * s) * span * s;
          p.xz += vec2(sin(t * 3.0 - s * 5.0 + k), cos(t * 2.6 - s * 4.4 + k * 2.0)) * size * 0.26 * s;
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), p - uEye));
          float w = size * (arms > 0.5 ? 0.20 * (1.0 - s) * (0.7 + 0.3 * sin(s * 26.0 + k)) : 0.012);
          vec4 clip = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
          float pixel = 1.5 * clip.w / (projectionMatrix[1][1] * uTall) / length(modelMatrix[0].xyz);
          float wide = max(w, pixel);
          vThin = w / wide;
          p += side * position.y * wide;
        }
        vAt = p; vNormal = n; vPart = aPart;
        vOn = position;
        vShine = shine(aKind.x);
        vBeat = 0.72 + 0.28 * sin(t * 6.2831853 - 1.0);
        vLit = passing(at) + brushed * 0.55;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWet = wetTo(p, world);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uEye;
      varying vec3 vAt, vNormal, vShine;
      varying vec3 vOn;
      varying float vWet, vPart, vLit, vThin, vBeat;
      ${WATER}
      void main() {
        vec3 look = normalize(vAt - uEye);
        vec3 pale = mix(vec3(0.95), vShine, 0.30);
        vec3 light = (uHigh * 1.2 + uBeam * 0.5) * (1.0 - 0.45 * uNight);
        float alpha, own;
        if (vPart < 0.5) {
          float facing = abs(dot(unit(vNormal), look)), v = vOn.y;
          float ribs = 0.5 + 0.5 * cos(vOn.x * 8.0);
          float edge = pow(max(1.0 - facing, 0.0), 2.2);
          alpha = 0.05 + 0.40 * edge + 0.10 * smoothstep(0.86, 1.0, v) + 0.10 * ribs * v;
          own = 0.16 + 0.95 * edge + 0.55 * smoothstep(0.84, 1.0, v) + 0.30 * ribs * v + 0.75 * exp(-v * v * 9.0);
        } else if (vPart < 1.5) {
          alpha = 0.26 * (1.0 - vOn.x) * vThin;
          own = 0.8 * (1.0 - vOn.x);
        } else {
          alpha = 0.30 * (1.0 - vOn.x) * vThin;
          own = 0.75 * (1.0 - vOn.x);
        }
        // Stronger than life, so that far off they still shine like stars.
        alpha *= 1.0 - 0.35 * uNight;
        vec3 color = pale * light + vShine * (own * own * 1.15 + 0.22 * own) * vBeat * uNight * 0.85 / max(alpha, 0.03);
        color += (vShine * 2.6 + 0.6) * vLit * own * mix(0.8, 2.6, uNight);
        float clear = exp(-max(vWet, 0.0) * 0.0072);
        gl_FragColor = vec4(mix(water(look), color, clear) * alpha, alpha);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;

  const sparks = IS_TOUCH ? 900 : 2600;
  const spot = new Float32Array(sparks * 4);
  for (let i = 0; i < sparks; i++) spot.set([random(), random(), random(), random()], i * 4);
  const dust = new BufferGeometry();
  dust.setAttribute("position", new BufferAttribute(new Float32Array(sparks * 3), 3));
  dust.setAttribute("aAt", new BufferAttribute(spot, 4));
  const galaxy = new Points(dust, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aAt;
      uniform float uTime, uRisen, uNight, uTall, uRatio;
      varying vec3 vColor;
      ${COLOURS}
      ${WET}
      ${PASSING}
      void main() {
        // Two loose arms, seen from a little above, turning too slowly to notice until you look back.
        float r = 7.0 + 130.0 * pow(aAt.x, 0.75);
        float a = floor(aAt.y * 2.0) * 3.14159 + r * 0.034 + (fract(aAt.y * 2.0) - 0.5) * (0.9 + 1.4 * aAt.z) - uTime * 0.012 * (1.4 - aAt.x * 0.7);
        vec3 p = vec3(cos(a) * r, (aAt.z + aAt.w - 1.0) * (5.0 + 0.13 * r), sin(a) * r);
        p = vec3(p.x, p.y - p.z * 0.30, p.z * 0.95) + vec3(-26.0, -8.0, -150.0);
        // A third of them never came up: city lights at the bottom of the drop.
        bool sunk = fract(aAt.y * 13.0) < 0.36;
        if (sunk) {
          float k = fract(aAt.y * 91.0);
          p = vec3(-52.0 + 50.0 * aAt.w + 5.0 * sin(aAt.x * 20.0), -30.0 - 125.0 * sqrt(aAt.x), -4.0 - 100.0 * k);
          // Drawn together in threads.
          p.xz += 7.0 * vec2(sin(p.y * 0.09 + floor(aAt.w * 6.0) * 2.1), cos(p.y * 0.07 + floor(k * 5.0) * 1.7));
        }
        float up = smoothstep(aAt.w * 0.5, aAt.w * 0.5 + 0.5, uRisen);
        p.y -= (1.0 - up) * 110.0;
        p += 1.4 * vec3(sin(uTime * 0.2 + aAt.z * 50.0), cos(uTime * 0.17 + aAt.w * 50.0), 0.0);
        vec3 aside;
        float brushed = past(p, aside);
        p += aside;
        vec4 world = modelMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * viewMatrix * world;
        float size = mix(0.16, 0.62, pow(aAt.z, 5.0));
        float px = size * length(modelMatrix[0].xyz) * projectionMatrix[1][1] * uTall * 0.5 / gl_Position.w;
        gl_PointSize = clamp(px * 2.0, 1.6 * uRatio, 16.0 * uRatio);
        float wink = 0.55 + 0.45 * sin(uTime * (0.4 + aAt.w) + aAt.y * 80.0);
        vColor = mix(shine(fract(aAt.y * 7.0) * 0.72 + 0.1), vec3(0.75, 0.9, 1.0), 0.25) * up * uNight * wink * exp(-wetTo(p, world) * 0.0045) * (0.9 + 1.6 * pow(aAt.z, 5.0)) * 1.5;
        if (sunk) vColor *= 2.2;
        vColor *= 1.0 + 3.0 * passing(p) + 4.0 * brushed;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * (smoothstep(1.0, 0.0, r) * 0.35 + smoothstep(0.45, 0.1, r)), 1.0);
      }`,
  }));
  galaxy.frustumCulled = false;
  galaxy.renderOrder = 6;
  const root = new Group();
  root.add(galaxy, mesh);
  const at = new Vector3();
  const offset = new Vector3();
  return {
    root,
    /** The one nearest the line of sight, if any is under your hand. */
    find(eye: Vector3, way: Vector3, time: number, risen: number): Vector3 | null {
      let best: Vector3 | null = null;
      let least = 1;
      for (let i = 0; i < count; i++) {
        const [k0, k1, early, k3] = kind.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
        const size = place[i * 4 + 3]!;
        if (early >= 0 && risen < early * 0.62 + 0.3) continue;
        const swim = time * 0.07 * (0.6 + k3) + k1 * 20;
        at.set(place[i * 4]! + Math.sin(swim) * size * 2.4, place[i * 4 + 1]! + 0.9 * Math.sin(swim * 1.7 + 1) * size * 2, place[i * 4 + 2]! + Math.cos(swim * 0.8) * size * 2.4);
        const along = offset.copy(at).sub(eye).dot(way);
        const miss = offset.addScaledVector(way, -along).length() / (size * 1.3 + along * 0.010);
        if (miss > least || k0 < 0) continue;
        least = miss;
        best = at.clone();
      }
      return best;
    },
    /** Sends light through all of them, from one to the next. */
    flash(at: Vector3): void {
      wave.value.set(at.x, at.y, at.z, 0);
    },
    get flashing(): boolean {
      return wave.value.w >= 0;
    },
    update(dt: number): void {
      if (wave.value.w >= 0) wave.value.w += dt;
      if (wave.value.w > 9) wave.value.w = -1;
    },
    dispose(): void {
      geometry.dispose();
      dust.dispose();
      mesh.material.dispose();
      galaxy.material.dispose();
    },
  };
};
