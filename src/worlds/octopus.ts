import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector3, Vector4 } from "three";
import { IS_TOUCH } from "../shared/device";
import { clamp, lerp, smooth } from "../shared/math";
import { floorAt } from "./sea-land";
import { CLEAR, WATER, WET, type Uniforms } from "./sea-look";
import { noise } from "./space-look";

/** The rock it lives on, close behind the glass. */
export const OCTOPUS_AT = new Vector3(10.4, floorAt(10.4, -6.3), -6.3);
const SIZE = 1.22;
const ARMS = 8;
/** Points along each arm. The curve between them is worked out on the graphics card. */
const POINTS = 14;
const ARM_THICK = 0.45 * SIZE;
/** The arm it keeps its treasure in. */
const KEEPER = 6;
/** As far as an arm will stretch. */
const REACH = 9.5;
/** How much nearer than usual you have to come before it looks up, and before it is sure of you. */
const NOTICED = 0.07;
const CLOSE = 0.24;
/** Coming at it faster than this, in shares of your usual distance a second, frightens it. */
const TOO_FAST = 1.15;
/** How slowly it gets used to where you sit. Moving away counts sooner. */
const USED_TO_NEARER = 45;
const USED_TO_FURTHER = 3;

const EYES = [new Vector3(-0.47, 1.05, 0.60), new Vector3(0.47, 1.05, 0.60)];
const EYE_SIZE = 0.285;

const mixTo = (now: number, to: number, dt: number, tau: number): number => now + (to - now) * (1 - Math.exp(-dt / tau));

// ─── Its body: soft shapes run together once, then only bent and squeezed ───

const armAngle = (i: number): number => ((i + 0.5) / ARMS) * Math.PI * 2;
const together = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const between = (p: Vector3, a: Vector3, b: Vector3, ra: number, rb: number): number => {
  const [abx, aby, abz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / (abx * abx + aby * aby + abz * abz), 0, 1);
  return Math.hypot(p.x - a.x - abx * t, p.y - a.y - aby * t, p.z - a.z - abz * t) - lerp(ra, rb, t);
};
const HEAD = [new Vector3(0, 0.35, 0.05), new Vector3(0, 0.92, 0.12)] as const;
const MANTLE = [new Vector3(0, 1.15, -0.25), new Vector3(0, 2.15, -1.15)] as const;
const ROOTS = Array.from({ length: ARMS }, (_, i) => [new Vector3(0, 0.15, 0), new Vector3(Math.sin(armAngle(i)) * 0.92, -0.16, Math.cos(armAngle(i)) * 0.92)] as const);
const flesh = (p: Vector3): number => {
  let d = between(p, HEAD[0], HEAD[1], 0.62, 0.60);
  d = together(d, between(p, MANTLE[0], MANTLE[1], 0.66, 0.98), 0.45);
  for (const eye of EYES) d = together(d, p.distanceTo(eye) - 0.30, 0.22);
  for (const [a, b] of ROOTS) d = together(d, between(p, a, b, 0.46, 0.22), 0.50);
  return d;
};
const buildBody = async (breathe: () => Promise<void>): Promise<BufferGeometry> => {
  const geometry: BufferGeometry = new SphereGeometry(1, IS_TOUCH ? 72 : 128, IS_TOUCH ? 56 : 96);
  geometry.deleteAttribute("uv");
  const at = geometry.attributes.position as BufferAttribute;
  const normal = geometry.attributes.normal as BufferAttribute;
  const centre = new Vector3(0, 0.75, -0.08);
  const [way, p, n] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < at.count; i++) {
    if (i % 64 === 0) await breathe();
    way.fromBufferAttribute(at, i).normalize();
    let far = 0.2;
    for (let step = 0; step < 60; step++) {
      const d = flesh(p.copy(centre).addScaledVector(way, far));
      if (d > -0.002) break;
      far += Math.max(-d * 0.6, 0.004);
    }
    at.setXYZ(i, p.x, p.y, p.z);
    const e = 0.01;
    const here = flesh(p);
    n.set(flesh(p.clone().setX(p.x + e)) - here, flesh(p.clone().setY(p.y + e)) - here, flesh(p.clone().setZ(p.z + e)) - here).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
};
const buildArms = (): BufferGeometry => {
  const [long, round] = IS_TOUCH ? [44, 10] : [84, 16];
  const at: number[] = [];
  const index: number[] = [];
  for (let n = 0; n < ARMS; n++) for (let j = 0; j <= long; j++) for (let i = 0; i <= round; i++) {
    const a = at.length / 3;
    at.push(j / long, (i / round) * Math.PI * 2, n);
    if (i < round && j < long) index.push(a, a + 1, a + round + 1, a + 1, a + round + 2, a + round + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  geometry.setIndex(index);
  return geometry;
};

/** The rock around it, measured once: asking for it afresh each time is slow. */
const mapGround = (): ((x: number, z: number) => number) => {
  const [step, count] = [0.25, 49];
  const [left, back] = [OCTOPUS_AT.x - 6, OCTOPUS_AT.z - 6];
  const heights = new Float32Array(count * count);
  for (let j = 0; j < count; j++) for (let i = 0; i < count; i++) heights[j * count + i] = floorAt(left + i * step, back + j * step);
  return (x, z) => {
    const [u, v] = [clamp((x - left) / step, 0, count - 1.001), clamp((z - back) / step, 0, count - 1.001)];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const at = j * count + i;
    return lerp(lerp(heights[at]!, heights[at + 1]!, u - i), lerp(heights[at + count]!, heights[at + count + 1]!, u - i), v - j);
  };
};

const VARYINGS = /* glsl */ `varying vec3 vAt, vNormal, vSkin; varying vec4 vArm; varying float vWet;`;
/** vSkin moves with the flesh. vArm: along, across the suckers, how far underneath, and 1 for an arm. */
const SKIN = /* glsl */ `
  uniform vec3 uEye, uHeroGlow, uTouched;
  uniform float uAwake, uFear, uJoy, uSince, uLit;
  ${VARYINGS}
  ${WATER}
  ${noise(4)}
  void main() {
    vec3 look = normalize(vAt - uEye);
    vec3 n = unit(vNormal);
    if (dot(n, look) > 0.0) n = -n;
    float hidden = 1.0 - max(uAwake, uFear);
    float big = fbm(vSkin * 0.9), fine = noise3(vSkin * 5.2), grit = noise3(vSkin * 12.0);
    // Hiding, its skin stands up in points like the rock. Awake, it smooths out.
    vec3 e = vec3(0.09, 0.0, 0.0), q = vSkin * 2.3;
    float here = fbm(q);
    vec3 dent = vec3(fbm(q + e.xyy) - here, fbm(q + e.yxy) - here, fbm(q + e.yyx) - here) / 0.09;
    n = normalize(n - dent * (0.20 + 0.85 * hidden) + (vec3(fine, grit, big) - 0.5) * 0.16);

    vec3 rock = mix(vec3(0.075, 0.066, 0.064), vec3(0.36, 0.27, 0.215), smoothstep(0.30, 0.72, here + 0.22 * (fine - 0.5)));
    rock = mix(rock, vec3(0.38, 0.11, 0.15), smoothstep(0.52, 0.66, big) * 0.6);
    vec3 warm = mix(vec3(0.44, 0.055, 0.020), vec3(0.98, 0.33, 0.085), smoothstep(0.25, 0.75, big + 0.35 * (fine - 0.5)));
    float spots = smoothstep(0.60, 0.80, noise3(vSkin * 5.0 + 7.0) + 0.25 * (grit - 0.5));
    warm = mix(warm, vec3(1.0, 0.76, 0.52), spots * 0.50);
    // It flushes from the eyes outwards, not all at once.
    float from = vArm.w > 0.5 ? 0.35 + 0.65 * vArm.x : 0.0;
    float flush = smoothstep(from * 0.6, from * 0.6 + 0.4, uAwake + 0.22 * (big - 0.5));
    vec3 base = mix(rock, warm, flush);
    // The little sacs of colour in its skin: crowded and dark when it hides, open and warm when it doesn't.
    float sacs = noise3(vSkin * 27.0) * 0.65 + noise3(vSkin * 49.0 + 3.0) * 0.35;
    base *= mix(1.0, mix(0.62, 1.30, smoothstep(0.36, 0.60, sacs)), 0.85 - 0.35 * flush);
    // Rings: round ones, each of its own size.
    vec3 cells = vSkin * 1.75 + 5.0, cell = floor(cells);
    vec3 own = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
    float away = length(fract(cells) - 0.36 - 0.28 * own);
    float girth = 0.17 + 0.11 * own.x;
    float ringed = smoothstep(0.050, 0.018, abs(away - girth)) * step(0.22, own.y);
    float heart = smoothstep(girth, girth * 0.4, away) * step(0.22, own.y);
    base = mix(base, base * 0.45, (0.55 * heart + 0.5 * ringed) * (1.0 - 0.6 * uFear));
    // Hiding, it raises soft points with pale tips.
    vec3 tips = vSkin * 3.6, tip = floor(tips);
    float high = fract(sin(dot(tip, vec3(12.99, 78.23, 37.72))) * 43758.5);
    float point = smoothstep(0.34, 0.05, length(fract(tips) - 0.5)) * step(0.42, high) * hidden;
    base = mix(base, base * 1.7 + 0.035, point * 0.8);
    base = mix(base, mix(vec3(0.34, 0.27, 0.27), vec3(0.62, 0.53, 0.49), smoothstep(0.3, 0.7, big + 0.4 * (fine - 0.5))), uFear * 0.9);
    // Bands of dark run down it when it is pleased.
    float run = 0.5 + 0.5 * sin((vArm.w > 0.5 ? 2.0 + vArm.x * 9.0 : 2.4 - vSkin.y) * 2.6 - uTime * 5.0 + 3.0 * big);
    base = mix(base, base * vec3(0.42, 0.20, 0.42), uJoy * run * 0.75);

    float under = vArm.w * smoothstep(0.30, 0.62, vArm.z);
    if (under > 0.0) {
      vec3 pale = mix(vec3(0.60, 0.42, 0.36), vec3(0.98, 0.72, 0.60), 0.4 + 0.6 * max(flush, uFear));
      base = mix(base, pale * (0.85 + 0.3 * fine) * (1.0 - 0.55 * hidden), under);
      // Two rows of suckers, smaller towards the tip.
      float row = abs(vArm.y) - 0.40;
      float along = 30.0 * vArm.x * (1.0 + 0.55 * vArm.x) + step(0.0, vArm.y) * 0.5;
      float d = length(vec2(row / 0.34, (fract(along) - 0.5) * 2.1));
      float ring = smoothstep(0.95, 0.78, d) * smoothstep(0.38, 0.58, d);
      float cup = smoothstep(0.55, 0.20, d);
      base = mix(base, vec3(1.0, 0.86, 0.78), ring * under * 0.9);
      base = mix(base, vec3(0.30, 0.10, 0.10), cup * under * 0.8);
    }

    float reach = exp(-max(TOP - vAt.y, 0.0) * 0.020);
    vec3 around = mix(uLow * 1.6 + uMid * 0.5, uHigh, 0.5 + 0.5 * n.y) * 1.25;
    // Its own colour has to live through all that blue.
    around = mix(around, vec3(dot(around, vec3(0.3, 0.5, 0.2))) * vec3(1.35, 1.0, 0.80), 0.55 * max(flush, uFear));
    float facing = dot(n, uSunIn);
    float soft = max(facing * 0.75 + 0.25, 0.0);
    vec3 direct = uBeam * soft * reach * (0.34 + 1.2 * net(vAt) + 0.8 * shaft(vAt));
    float rim = pow(max(1.0 - abs(dot(n, look)), 0.0), 3.0);
    vec3 color = base * (around + direct);
    color += (uHigh * 0.55 + uBeam * 0.18) * rim * (0.35 + 0.65 * n.y * n.y);
    vec3 shine = reflect(look, n);
    color += (uBeam * 0.5 + uHigh * 0.4) * pow(max(dot(shine, uSunIn), 0.0), 26.0) * (1.0 - 0.8 * hidden) * 0.7;
    // The jellyfish next door.
    color += base * uHeroGlow * (0.35 + 0.65 * max(-n.x * 0.8 + n.y * 0.5, 0.0)) * 0.20;

    // By night its rings are alive with light.
    float lit = uLit * (1.0 - under * 0.7) * (0.65 + 0.35 * sin(uTime * 1.7 - vSkin.y * 2.0 + vArm.x * 8.0));
    vec3 blue = mix(vec3(0.010, 0.30, 1.0), vec3(0.32, 0.05, 1.0), uJoy * run);
    color += blue * (ringed * 1.25 + 0.16 * heart) * lit + base * lit * vec3(0.26, 0.20, 0.34) * 0.75;
    // Where you touched it: a wave of light through the skin.
    float gone = distance(vAt, uTouched) - uSince * 7.0;
    float wave = exp(-gone * gone * 1.5) * exp(-uSince * 1.3) * step(0.0, uSince);
    color += (mix(vec3(1.0, 0.62, 0.30), vec3(0.04, 0.50, 1.0), uNight) * (0.22 + 1.0 * ringed)) * wave * 0.45;
    gl_FragColor = vec4(seen(color, look, vWet), 1.0);
  }`;

const BODY_VERTEX = /* glsl */ `
  uniform mat4 uPlace;
  uniform float uBreath, uPoke;
  uniform vec3 uTouched;
  ${VARYINGS}
  ${WET}
  void main() {
    vec3 p = position;
    // Only the bag behind its head fills and empties.
    float bag = smoothstep(1.0, 2.0, p.y) ;
    vec3 middle = vec3(0.0, 1.85, -0.9);
    p += (p - middle) * bag * uBreath;
    p.x += bag * (p.y - 1.2) * 0.06 * sin(uBreath * 20.0);
    vSkin = position;
    vArm = vec4(0.0);
    vAt = (uPlace * vec4(p, 1.0)).xyz;
    vec3 off = vAt - uTouched;
    vAt += mat3(uPlace) * normal * -0.35 * uPoke * exp(-dot(off, off) * 0.9);
    vNormal = mat3(uPlace) * normal;
    vec4 world = modelMatrix * vec4(vAt, 1.0);
    vWet = wetTo(vAt, world);
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;
const ARM_VERTEX = /* glsl */ `
  uniform vec4 uArms[${ARMS * POINTS}];
  uniform vec3 uSides[${ARMS * POINTS}];
  ${VARYINGS}
  ${WET}
  vec4 armAt(int arm, float s) {
    float at = clamp(s, 0.0, 1.0) * ${(POINTS - 1).toFixed(1)};
    int i = int(min(floor(at), ${(POINTS - 2).toFixed(1)}));
    float f = at - float(i);
    int o = arm * ${POINTS};
    vec4 b = uArms[o + i], c = uArms[o + i + 1];
    vec4 a = i > 0 ? uArms[o + i - 1] : b * 2.0 - c;
    vec4 d = i < ${POINTS - 2} ? uArms[o + i + 2] : c * 2.0 - b;
    return 0.5 * (2.0 * b + (c - a) * f + (2.0 * a - 5.0 * b + 4.0 * c - d) * f * f + (3.0 * b - a - 3.0 * c + d) * f * f * f);
  }
  void main() {
    float s = position.x, round_ = position.y;
    int arm = int(position.z + 0.5);
    vec4 c = armAt(arm, s);
    vec3 along = normalize(armAt(arm, min(s + 0.012, 1.0)).xyz - armAt(arm, max(s - 0.012, 0.0)).xyz + 1e-5);
    float at = s * ${(POINTS - 1).toFixed(1)};
    int i = int(min(floor(at), ${(POINTS - 2).toFixed(1)})) + arm * ${POINTS};
    vec3 side = mix(uSides[i], uSides[i + 1], at - float(i - arm * ${POINTS}));
    side = normalize(side - along * dot(side, along));
    vec3 under = cross(side, along);
    float r = ${ARM_THICK.toFixed(3)} * (pow(1.0 - s, 0.85) * 0.93 + 0.07) * (1.0 - smoothstep(0.985, 1.0, s));
    float down = -sin(round_);
    vec3 n = cos(round_) * side + down * under;
    // Flat underneath, flatter still where it holds on to the glass.
    vec3 out_ = cos(round_) * side * (1.0 + 0.22 * clamp(c.w, 0.0, 1.0)) + down * under * (down > 0.0 ? 0.62 : 0.95);
    vAt = c.xyz + out_ * r;
    vNormal = n;
    vSkin = vec3(cos(round_) * 0.5, down * 0.5 + position.z * 3.7, s * 6.0);
    vArm = vec4(s, cos(round_), down, 1.0);
    vec4 world = modelMatrix * vec4(vAt, 1.0);
    vWet = wetTo(vAt, world);
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;
const EYE_VERTEX = /* glsl */ `
  uniform mat4 uPlace;
  varying vec3 vAt, vBall, vNormal;
  varying float vWet;
  ${WET}
  void main() {
    vBall = normal;
    vAt = (uPlace * vec4(position, 1.0)).xyz;
    vNormal = normalize(mat3(uPlace) * normal);
    vec4 world = modelMatrix * vec4(vAt, 1.0);
    vWet = wetTo(vAt, world);
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;
const EYE = /* glsl */ `
  uniform vec3 uEye, uGaze;
  uniform float uAwake, uFear, uOpen, uWide, uLit;
  varying vec3 vAt, vBall, vNormal;
  varying float vWet;
  ${WATER}
  ${noise(3)}
  void main() {
    vec3 look = normalize(vAt - uEye);
    vec3 b = normalize(vBall);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), uGaze));
    vec3 up = cross(uGaze, right);
    vec2 p = vec2(dot(b, right), dot(b, up));
    float front = dot(b, uGaze);
    float r = length(p);
    float fibres = noise3(vec3(atan(p.y, p.x) * 5.0, r * 3.0, 2.0));
    vec3 iris = mix(vec3(0.95, 0.50, 0.07), vec3(1.0, 0.84, 0.36), smoothstep(0.25, 0.75, fibres)) * (0.65 + 0.5 * smoothstep(0.75, 0.25, r));
    iris = mix(iris, vec3(0.10, 0.030, 0.015), smoothstep(0.66, 0.80, r));
    // A bar on its side, opening round when it is taken with you.
    vec2 bar = vec2(mix(0.50, 0.44, uWide), mix(0.10, 0.36, uWide));
    vec2 q = abs(p) - (bar - bar.y);
    float hole = length(max(q, 0.0)) - bar.y;
    iris *= smoothstep(-0.02, 0.03, hole);
    vec3 color = front > 0.0 ? iris : vec3(0.10, 0.030, 0.015);
    float light = dot(uHigh, vec3(0.4)) + dot(uBeam, vec3(0.25)) * (0.4 + 0.6 * max(dot(vNormal, uSunIn), 0.0));
    color *= light * 1.5 + 0.55 * uLit + 0.06;
    // Lids close from above and below, and meet a little low.
    float lid = max(b.y - (-0.12 + 1.14 * uOpen), (-0.14 - 0.90 * uOpen) - b.y);
    float patch_ = fbm(vBall * 2.4 + 2.0);
    vec3 skin = mix(mix(vec3(0.10, 0.085, 0.08), vec3(0.40, 0.31, 0.25), smoothstep(0.32, 0.66, patch_)), vec3(0.72, 0.19, 0.055), uAwake);
    skin = mix(skin, vec3(0.62, 0.56, 0.52), uFear * 0.85) * (0.55 + 0.9 * noise3(vBall * 9.0)) * (1.0 - 0.45 * smoothstep(0.10, 0.0, lid));
    vec3 dim = mix(uMid, uHigh, 0.5 + 0.5 * vNormal.y) * 1.2;
    dim = mix(dim, vec3(dot(dim, vec3(0.3, 0.5, 0.2))) * vec3(1.35, 1.0, 0.80), 0.7 * max(uAwake, uFear));
    vec3 lidded = skin * (dim + uBeam * 0.4 * max(vNormal.y, 0.0) + vec3(0.10, 0.075, 0.11) * uLit);
    float shut = smoothstep(-0.015, 0.015, lid);
    color *= 0.45 + 0.55 * smoothstep(0.0, -0.22, lid);
    color = mix(color, lidded, shut);
    // The surface, caught in its eye.
    vec3 mirror = reflect(look, normalize(vNormal));
    vec3 sky = normalize(vec3(-0.35, 0.62, 0.72));
    float glint = smoothstep(0.952, 0.972, dot(mirror, sky)) + 0.35 * smoothstep(0.965, 0.98, dot(mirror, normalize(vec3(0.45, 0.10, 0.9))));
    color += (uSky * 0.75 + 0.45) * glint * (1.0 - shut);
    gl_FragColor = vec4(seen(color, look, vWet), 1.0);
  }`;

export const createOctopus = async (shared: Uniforms, breathe: () => Promise<void>) => {
  const root = new Group();
  const place = new Matrix4();
  const arms = Array.from({ length: ARMS * POINTS }, () => new Vector4());
  /** Across each arm, level with whatever it lies on. */
  const sides = Array.from({ length: ARMS * POINTS }, () => new Vector3(1, 0, 0));
  const ground = mapGround();
  const glass = new Vector3(0, 0, 1);
  const touched = new Vector3();
  const gaze = new Vector3(0, 0, 1);
  const own = {
    uPlace: { value: place }, uArms: { value: arms }, uSides: { value: sides }, uTouched: { value: touched }, uGaze: { value: gaze },
    uAwake: { value: 0 }, uFear: { value: 0 }, uJoy: { value: 0 }, uSince: { value: -1 }, uLit: { value: 0 }, uBreath: { value: 0 }, uPoke: { value: 0 },
    uOpen: { value: 0.3 }, uWide: { value: 0 },
  };
  const uniforms = { ...shared, ...own };
  const skin = new ShaderMaterial({ uniforms, vertexShader: BODY_VERTEX, fragmentShader: SKIN });
  const armSkin = new ShaderMaterial({ uniforms, vertexShader: ARM_VERTEX, fragmentShader: SKIN });
  const eyeSkin = new ShaderMaterial({ uniforms, vertexShader: EYE_VERTEX, fragmentShader: EYE });
  const cloud = new ShaderMaterial({
    ...CLEAR, uniforms: { uNoise: shared.uNoise!, uTime: shared.uTime!, uAge: { value: 9 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uAge, uTime;
      varying vec2 vUv;
      ${noise(4)}
      void main() {
        vec3 q = vec3(vUv * (2.2 - 0.25 * uAge), uTime * 0.12 + uAge * 0.3);
        float curl = fbm(q + 3.0);
        float n = fbm(q + vec3(curl * 1.6, -curl * 1.2, 0.0));
        float a = smoothstep(1.0, 0.45, length(vUv) + 1.3 * (n - 0.45)) * smoothstep(3.4, 0.4, uAge) * smoothstep(0.0, 0.12, uAge);
        gl_FragColor = vec4(vec3(0.010, 0.008, 0.022) * a, a * 0.96);
      }`,
  });
  const body = new Mesh(await buildBody(breathe), skin);
  await breathe();
  const limbs = new Mesh(buildArms(), armSkin);
  const eyes = EYES.map((at) => {
    // Set a little out of the head, turned out as well as forward.
    const ball = new SphereGeometry(EYE_SIZE, 36, 28).translate(at.x * 1.10, at.y + 0.035, at.z + 0.105);
    return new Mesh(ball, eyeSkin);
  });
  const ink = new Mesh(new PlaneGeometry(1, 1), cloud);
  ink.renderOrder = 11;
  ink.visible = true;
  const meshes = [body, limbs, ...eyes, ink];
  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    root.add(mesh);
  }

  let time = 0;
  let breathed = 0;
  let usual = 0;
  let last = 0;
  let speed = 0;
  let near = 0;
  let sureFor = 0;
  let knows = false;
  let hideFor = 0;
  let fear = 0;
  let joy = 0;
  let awake = 0;
  /** Still having a look at you, for this long. */
  let peep = 0;
  let since = -1;
  let pokes = 0;
  let blinkIn = 2;
  let blink = 0;
  let glanceIn = 0;
  let inkAge = 9;
  let holding = -1;
  let holdFor = 0;
  let restFor = 0;
  let stuck = false;
  let roll = 0;
  let busy = 0;
  const glance = new Vector3(-0.5, 0.1, 1);
  const at = OCTOPUS_AT.clone().add(new Vector3(0, 0.5, 0));
  const pace = new Vector3();
  const turn = new Quaternion();
  const back = new Quaternion();
  const target = new Vector3();
  const watching = new Vector3();
  const reaching = Array.from({ length: ARMS }, () => 0);
  /** Kept for the arm that is letting go. */
  const aims = Array.from({ length: ARMS }, () => new Vector3());
  /** What it has an arm round, how big that is, and how firmly it holds it. */
  const treasure = { at: new Vector3(), r: 1, held: 0 };
  const legs = Array.from({ length: ARMS }, (_, i) => ({
    long: 3.0 + 0.9 * Math.abs(Math.sin(i * 2.7 + 1)), curl: (i % 2 ? 1 : -1) * (1.3 + 0.9 * Math.abs(Math.sin(i * 5.1))), sway: i * 1.9,
  }));
  const [a, b, c, d, root3, out3, push3, quat] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Quaternion()];
  const events: Array<"notice" | "hold" | "loose" | "fright" | "touch"> = [];

  const frighten = (): void => {
    if (hideFor > 0) return;
    hideFor = 2.6;
    fear = 1;
    pokes = 0;
    joy = 0;
    inkAge = 0;
    ink.position.copy(at).add(a.set(-0.6, 1.6, 1.2));
    events.push("fright");
  };

  const layArms = (): void => {
    for (let i = 0; i < ARMS; i++) {
      const leg = legs[i]!;
      const angle = armAngle(i);
      out3.set(Math.sin(angle), 0, Math.cos(angle)).applyQuaternion(turn);
      root3.set(Math.sin(angle) * 0.42, 0.02, Math.cos(angle) * 0.42).applyMatrix4(place);
      const held = reaching[i]!;
      const aim = aims[i]!;
      const pull = 1 - 0.35 * fear;
      for (let j = 0; j < POINTS; j++) {
        const s = j / (POINTS - 1);
        // Out along the rock, then curling round on itself at the end.
        const out = Math.min(s, 0.64);
        const end = Math.max(s - 0.64, 0) / 0.36;
        const hand = Math.sign(leg.curl);
        const way = angle + leg.curl * out * out * 0.42 + 0.12 * Math.sin(time * 0.55 + leg.sway + out * 3) * out * (1 + 2 * joy) + fear * 0.3 * out;
        const far = SIZE * (0.75 + (leg.long - 0.6) * out) * pull;
        const bend = end * (2.9 + 0.5 * Math.sin(time * 0.7 + leg.sway * 1.7) + joy) * hand;
        const loop = 0.62 * SIZE * (1 - 0.45 * end) * hand;
        const [ahead, across] = [loop * Math.sin(bend) , loop * (1 - Math.cos(bend))];
        const thick = ARM_THICK * (1 - s) ** 0.85;
        a.set(OCTOPUS_AT.x + Math.sin(way) * (far + ahead) + Math.cos(way) * across, 0, OCTOPUS_AT.z + Math.cos(way) * (far + ahead) - Math.sin(way) * across);
        // Never through the glass.
        a.z = Math.min(a.z, -0.7);
        const tip = smooth(0.75, 1, s) * (0.15 + 0.35 * Math.sin(time * 0.8 + leg.sway * 2)) * (0.6 + 0.8 * awake);
        a.y = ground(a.x, a.z) + 0.10 + thick * 0.55 + tip;
        // Over the edge an arm hangs, it doesn't drop to the bottom.
        a.y = Math.max(a.y, OCTOPUS_AT.y - 1.9 * s * SIZE);
        b.copy(root3).addScaledVector(out3, s * 4.6).addScaledVector(push3.set(0, 1, 0), -s * 0.9);
        a.lerp(b, 1 - smooth(0.05, 0.52, s));
        let flat = 0;
        if (held > 0) {
          const k = smooth(s * 0.4, s * 0.4 + 0.6, held);
          const land = 0.70;
          if (s <= land) {
            const t = s / land;
            c.copy(root3).addScaledVector(out3, 1.5);
            c.y += 0.6;
            d.copy(aim).addScaledVector(glass, -1.9);
            d.y -= 0.9;
            const u = 1 - t;
            b.copy(root3).multiplyScalar(u * u * u).addScaledVector(c, 3 * u * u * t).addScaledVector(d, 3 * u * t * t).addScaledVector(aim, t * t * t);
          } else {
            // The end of it flat against the glass, curling.
            const t = (s - land) / (1 - land);
            const bend = t * (3.6 + 0.5 * Math.sin(time * 1.3)) * (i < ARMS / 2 ? -1 : 1);
            const r = 1.05 * (1 - 0.45 * t);
            b.copy(aim);
            b.x += (i < ARMS / 2 ? -1 : 1) * r * (1 - Math.cos(bend)) * 0.75;
            b.y += r * Math.abs(Math.sin(bend * 0.62));
          }
          a.lerp(b, k);
          flat = k * smooth(0.25, 0.7, s);
        } else if (i === KEEPER && treasure.held > 0) {
          const near = 0.42;
          // On to its far side, then round and round under it, so you can see what it has.
          const t = Math.max(s - near, 0) / (1 - near);
          const round_ = 2.4 - t * 5.6;
          const [up, off] = [treasure.r * (-0.34 - 0.5 * t), treasure.r * 1.02 + thick * 0.6];
          const level = Math.sqrt(Math.max(1 - (up / off) ** 2, 0)) * off;
          b.copy(treasure.at).add(d.set(Math.sin(round_) * level, up, Math.cos(round_) * level));
          if (s < near) {
            const u = s / near;
            c.copy(root3).addScaledVector(out3, 1.1);
            c.y += 0.5;
            const v = 1 - u;
            b.multiplyScalar(u * u).addScaledVector(c, 2 * u * v).addScaledVector(root3, v * v);
          }
          a.lerp(b, treasure.held);
        }
        arms[i * POINTS + j]!.set(a.x, a.y, a.z, flat);
      }
      // No bones: nothing in it can bend sharply.
      for (let pass = 0; pass < 2; pass++) for (let j = 1; j < POINTS - 1; j++) {
        const [before, here, after] = [arms[i * POINTS + j - 1]!, arms[i * POINTS + j]!, arms[i * POINTS + j + 1]!];
        const ease = 0.24 * (1 - 0.6 * held * smooth(7, 10, j));
        here.set(here.x + ease * (before.x + after.x - 2 * here.x), here.y + ease * (before.y + after.y - 2 * here.y), here.z + ease * (before.z + after.z - 2 * here.z), here.w);
      }
      // Carried along from the shoulder, so an arm never twists over at once, and eased round to face what it lies on.
      for (let j = 0; j < POINTS; j++) {
        const o = i * POINTS + j;
        const [from, to] = [arms[j > 0 ? o - 1 : o]!, arms[j < POINTS - 1 ? o + 1 : o]!];
        a.set(to.x - from.x, to.y - from.y, to.z - from.z).normalize();
        const { x, z, w } = arms[o]!;
        b.set(ground(x + 0.3, z) - ground(x - 0.3, z), -0.6, ground(x, z + 0.3) - ground(x, z - 0.3)).normalize().lerp(glass, w);
        c.crossVectors(a, b);
        const sure = c.length();
        const side = sides[o]!;
        if (j === 0) side.copy(c);
        else {
          side.copy(sides[o - 1]!);
          side.addScaledVector(a, -side.dot(a)).normalize();
          if (c.dot(side) < 0 && j > 3) c.negate();
          side.lerp(c.normalize(), 0.45 * sure);
        }
        side.addScaledVector(a, -side.dot(a)).normalize();
      }
    }
  };

  return {
    root,
    /** Where its head is. */
    at,
    /** Told apart from its rock. */
    get awake(): number {
      return awake;
    },
    get busy(): boolean {
      return busy > 0;
    },
    /** Which way the arm it holds you with goes, and where the end of it is. Null while it holds nothing. */
    grip(to: Vector3): -1 | 1 | null {
      if (!stuck || holding < 0) return null;
      const { x, y, z } = arms[holding * POINTS + POINTS - 3]!;
      to.set(x, y, z);
      return holding === 0 ? 1 : -1;
    },
    /** Lifts its head for a look at you, when it thinks you aren't looking. False if it is up already. */
    peek(): boolean {
      if (awake > 0.15 || hideFor > 0) return false;
      peep = 2.6;
      blinkIn = 1.1;
      return true;
    },
    /** Flat behind its rock. */
    get afraid(): number {
      return fear;
    },
    /** Pleased with itself. */
    delight(): void {
      joy = 1;
      busy = 3;
    },
    take(): typeof events {
      return events.splice(0);
    },
    /** As you first find it: used to nobody. */
    forget(): void {
      usual = 0;
      near = 0;
      knows = false;
    },
    /** Does this line of sight meet it? */
    find(eye: Vector3, toward: Vector3): Vector3 | null {
      a.copy(at).addScaledVector(b.set(0, 1, 0), 0.9 * SIZE).sub(eye);
      const along = a.dot(toward);
      const miss = Math.sqrt(Math.max(a.lengthSq() - along * along, 0));
      const size = 1.75 * SIZE;
      return miss < size ? eye.clone().addScaledVector(toward, along - Math.sqrt(size * size - miss * miss) * 0.8) : null;
    },
    touch(where: Vector3): void {
      touched.copy(where);
      since = 0;
      own.uPoke.value = 1;
      busy = 3;
      // Poked again and again, it has had enough.
      pokes += 1;
      if (pokes > 3.2) return frighten();
      joy = 1;
      knows = true;
      sureFor = Math.max(sureFor, 1);
      events.push("touch");
    },
    /**
     * `closeness`: your distance now, in the same units throughout. `finger`: a hand
     * near it, on the glass. `face`: the point of the glass in front of you. `carry`:
     * where it is taking something it has hold of.
     */
    update(dt: number, { eye, distance, closer, finger, face, front, night, carry, keeps }: { keeps: { at: Vector3; r: number } | null; carry: Vector3 | null; eye: Vector3; distance: number; closer: number; finger: Vector3 | null; face: Vector3; front: Vector3; night: number }): void {
      time += dt;
      busy = Math.max(busy - dt, 0);
      if (keeps) {
        treasure.at.copy(keeps.at);
        treasure.r = keeps.r;
      }
      treasure.held = clamp(treasure.held + (keeps ? dt / 0.2 : -dt / 0.9), 0, 1);
      if (usual === 0) usual = last = distance;
      const rate = dt > 0 ? (last - distance) / dt / usual : 0;
      last = distance;
      speed = mixTo(speed, rate, dt, 0.07);
      usual = mixTo(usual, distance, dt, distance > usual ? USED_TO_FURTHER : USED_TO_NEARER);
      // Leaning in, or bringing the view closer without a camera: it is all the same to it.
      const lean = 1 - distance / usual + closer;
      near = mixTo(near, smooth(NOTICED, CLOSE, lean), dt, 0.18);
      if (speed > TOO_FAST && lean > 0.12 && hideFor <= 0) frighten();
      pokes = Math.max(pokes - dt * 0.55, 0);
      hideFor = Math.max(hideFor - dt, 0);
      fear = mixTo(fear, hideFor > 0.9 ? 1 : 0, dt, hideFor > 0.9 ? 0.06 : 0.7);
      joy = mixTo(joy, 0, dt, 1.6);

      const interest = hideFor > 0 ? 0 : Math.max(near, finger || carry ? 0.8 : 0);
      if (interest > 0.35 && !knows) {
        knows = true;
        busy = 3;
        blinkIn = 0.35;
        events.push("notice");
      } else if (interest < 0.05 && awake < 0.12) knows = false;
      peep = hideFor > 0 ? 0 : Math.max(peep - dt, 0);
      awake = mixTo(awake, Math.max(interest, joy * 0.8, peep > 0 ? 0.4 : 0), dt, interest > awake ? 0.35 : peep > 0 ? 0.6 : 1.9);
      if (interest > 0.15 || awake > 0.2 || fear > 0.05 || inkAge < 3) busy = Math.max(busy, 0.5);
      sureFor = interest > 0.55 ? sureFor + dt : Math.max(sureFor - dt * 2, 0);

      // Up on its arms and out towards you, or flat down behind the rock.
      breathed += dt * (1.25 + 0.8 * awake + 2.5 * fear);
      const breath = Math.sin(breathed);
      own.uBreath.value = 0.045 * breath + 0.02 * joy;
      a.copy(OCTOPUS_AT);
      a.y += SIZE * lerp(0.30, 0.80, awake) + 0.06 * breath;
      b.copy(carry ?? finger ?? face).sub(a);
      a.x += clamp(b.x * 0.16, -1.5, 1.2) * awake;
      a.y += clamp(b.y * 0.10, -0.2, 0.9) * awake;
      a.z += 1.5 * awake;
      a.addScaledVector(b.set(0.5, -0.30 * SIZE, -1.1), fear);
      // A soft spring: it overshoots a little, and settles.
      const stiff = fear > 0.5 ? 60 : 16;
      const steps = Math.max(1, Math.ceil(dt / 0.02));
      for (let n = 0; n < steps; n++) {
        const h = dt / steps;
        pace.addScaledVector(b.copy(a).sub(at), stiff * h).multiplyScalar(Math.exp(-h * 1.35 * Math.sqrt(stiff)));
        at.addScaledVector(pace, h);
      }

      // Its eyes go first, then its head.
      glanceIn -= dt;
      if (glanceIn < 0) {
        glanceIn = 1.2 + 3 * Math.random();
        glance.set(Math.random() * 1.6 - 1.1, Math.random() * 0.5 - 0.1, 1).normalize();
      }
      const looks = smooth(0.06, 0.3, Math.max(near, finger || carry || peep > 0 ? 1 : 0, awake, fear));
      c.copy(hideFor <= 0 ? carry ?? finger ?? eye : eye);
      watching.lengthSq() === 0 ? watching.copy(c) : watching.lerp(c, 1 - Math.exp(-dt / 0.08));
      d.copy(watching).sub(b.set(0, 1.1 * SIZE, 0.6 * SIZE).add(at)).normalize();
      c.copy(d).lerp(glance, 1 - looks).normalize();
      const yaw = Math.atan2(c.x, c.z);
      roll = mixTo(roll, awake * clamp(-(eye.x - at.x) * 0.014, -0.30, 0.30) + 0.05 * Math.sin(time * 0.6), dt, 0.35);
      const pitch = -0.30 * awake * clamp(c.y + 0.35, -0.3, 0.6) + 0.16 * (1 - awake) + 0.05 * Math.sin(time * 0.43);
      quat.setFromAxisAngle(b.set(0, 1, 0), clamp(yaw, -0.9, 0.9) * lerp(0.35, 0.85, awake));
      quat.multiply(back.setFromAxisAngle(b.set(1, 0, 0), pitch)).multiply(back.setFromAxisAngle(b.set(0, 0, 1), roll));
      turn.slerp(quat, 1 - Math.exp(-dt / 0.22));
      const squash = 1 - 0.13 * fear - 0.10 * (1 - awake) * (1 - fear) + 0.05 * joy * Math.sin(time * 9);
      place.compose(at, turn, b.set(SIZE / Math.sqrt(squash), SIZE * squash, SIZE / Math.sqrt(squash)));
      gaze.copy(c).applyQuaternion(back.copy(turn).invert());
      gaze.z = Math.max(gaze.z, 0.45);
      gaze.normalize();

      blinkIn -= dt;
      if (blinkIn < 0) {
        blink = 1;
        blinkIn = 2.2 + 4 * Math.random();
      }
      blink = Math.max(blink - dt / 0.20, 0);
      const open = hideFor > 1.3 ? 0.12 : lerp(0.34, 0.86, Math.max(awake, looks * 0.7)) * (1 - 0.15 * joy);
      own.uOpen.value = mixTo(own.uOpen.value, open * (1 - Math.sin(blink * Math.PI)), dt, 0.035);
      own.uWide.value = mixTo(own.uWide.value, clamp(awake * 0.55 + joy * 0.5 + 0.25 * night, 0, 1), dt, 0.25);

      // One arm for you: to your finger, or to the glass in front of your face.
      glass.copy(front);
      holdFor -= dt;
      restFor -= dt;
      // Stroking its head is nice as it is. No need to put an arm in the way.
      const stroked = !carry && finger !== null && Math.hypot(finger.x - at.x, finger.y - at.y - 1) < 2.3;
      const wants = hideFor <= 0 && !stroked && (carry !== null || finger !== null || (sureFor > 1.1 && restFor < 0));
      if (wants) {
        a.copy(carry ?? finger ?? face);
        b.copy(at).addScaledVector(d.set(0, 1, 0), 0.3);
        a.sub(b);
        a.setLength(Math.min(a.length(), REACH)).add(b);
        a.z = Math.min(a.z, Math.max(face.z, finger?.z ?? -Infinity));
        if (holding < 0) {
          // The front arm on that side.
          holding = a.x < at.x ? ARMS - 1 : 0;
          holdFor = 5 + 4 * Math.random();
          target.copy(a);
          aims[holding]!.copy(a);
        }
        target.lerp(a, 1 - Math.exp(-dt / (carry ? 0.16 : finger ? 0.13 : 0.6)));
        aims[holding]!.copy(target);
      }
      // It lets go now and then, and takes hold again.
      if (holding >= 0 && (!wants || (!finger && !carry && holdFor < 0))) {
        holding = -1;
        restFor = 1.6 + 2 * Math.random();
      }
      let held = false;
      for (let i = 0; i < ARMS; i++) {
        reaching[i] = clamp(reaching[i]! + dt * (i === holding ? 1 / 0.85 : fear > 0.3 ? -4 : -1 / 1.1), 0, 1);
        if (i === holding && reaching[i]! > 0.97) held = true;
      }
      if (held !== stuck) events.push(held ? "hold" : "loose");
      stuck = held;
      layArms();

      if (since >= 0) since = since > 5 ? -1 : since + dt;
      inkAge = Math.min(inkAge + dt, 9);
      ink.quaternion.identity();
      ink.scale.setScalar(3.0 + 8.0 * (1 - Math.exp(-inkAge * 1.6)));
      ink.position.y += dt * 0.25;
      cloud.uniforms.uAge!.value = inkAge;
      own.uPoke.value *= Math.exp(-dt / 0.22);
      own.uSince.value = since;
      own.uAwake.value = awake;
      own.uFear.value = fear;
      own.uJoy.value = joy;
      own.uLit.value = night * (0.22 + 0.78 * Math.max(awake, joy)) * (1 - 0.8 * fear);
    },
    dispose(): void {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const material of [skin, armSkin, eyeSkin, cloud]) material.dispose();
    },
  };
};
export type Octopus = Awaited<ReturnType<typeof createOctopus>>;
