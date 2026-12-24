import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DataTexture, DataUtils, DoubleSide, HalfFloatType, LinearFilter,
  LinearMipmapLinearFilter, RedFormat, RepeatWrapping, RGBAFormat, ShaderMaterial, Vector3, type Matrix4, type Texture,
} from "three";
import { BACKDROP_VERTEX, LIGHT_AT, SEA_Y } from "./fall-path";
import { lerp, smooth } from "../shared/math";
import { FALLS, FIRE_AT, HOUSE_FRONT, KIND, land, LAND_MAP, LANTERN_AT, WINDOW_SIZE, type Kind } from "./island-land";
import { PHOTOS } from "./island-photos";
import { noise } from "./space-look";

type Pause = () => Promise<void>;
type Uniforms = Record<string, { value: unknown }>;

const vec = (v: Vector3): string => `vec3(${v.toArray().map((n) => n.toFixed(4)).join(", ")})`;
const SEA = SEA_Y.toFixed(3);

/** The light of the hour, from `createHours`. */
const HOUR = /* glsl */ `
  uniform vec3 uTop, uMid, uBand, uFire, uCloud, uShade, uKey, uUp, uDown, uRim, uDeep, uShallow;
  uniform vec3 uKeyDir, uOrbDir, uSunFlat, uOrb;
  uniform float uStar, uLamp, uMoon, uRain, uBow;`;

/** Lagos lies along the horizon to the right. */
export const CITY_TURN = 0.25;
const CITY = `const vec3 CITY = ${vec(new Vector3(Math.sin(CITY_TURN), 0, -Math.cos(CITY_TURN)))};`;

const SKY = /* glsl */ `
  ${CITY}
  /** The clear sky. Cheap, because the water asks for it too. */
  vec3 air(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 level = normalize(vec3(d.x, 0.0, d.z));
    float toward = max(dot(level, uSunFlat), 0.0);
    toward *= toward * toward * toward;
    vec3 color = mix(uMid, uTop, smoothstep(0.0, 0.5, h));
    color += uBand * exp(-h * 10.0) * (0.42 + 0.58 * toward);
    // A low sun burns the blue out of the sky around it.
    color *= mix(vec3(1.0), vec3(1.10, 0.80, 0.42), toward * min(uFire.r, 1.0) * 0.9);
    color += uFire * exp(-h * 21.0) * toward;
    // The city's own glow.
    color += vec3(0.16, 0.082, 0.035) * exp(-h * 17.0) * smoothstep(0.80, 1.0, dot(level, CITY)) * (0.06 + 0.94 * uStar);
    // And round the sun or the moon.
    float near = max(dot(d, uOrbDir), 0.0);
    color += uKey * mix(vec3(1.0), vec3(1.0, 0.72, 0.42), min(uFire.r, 1.0)) * (0.15 * pow(near, 60.0) + 0.25 * pow(near, 700.0)) * (1.0 - 0.72 * uMoon);
    return color;
  }`;
const CLOUDS = /* glsl */ `
  float heap(float turn, float h) {
    vec3 p = vec3(turn * 13.0 + uTime * 0.0035, h * 30.0, uTime * 0.012);
    // Drawn aside by its own coarser shapes, so it billows.
    p.xy += 0.9 * vec2(noise3(p * 0.7 + 9.0), noise3(p * 0.7 + 21.0));
    float sum = 0.0, size = 0.5;
    for (int i = 0; i < 5; i++) { sum += size * noise3(p); p = p * 2.13 + 7.3; size *= 0.52; }
    return sum;
  }
  // Straight behind, where the turn starts over, one end is drawn across the other so there is no seam.
  float swellAt(float turn) { return noise3(vec3(turn * 3.1 + 7.4 + uTime * 0.0008, 0.5, 0.5)) * 0.7 + noise3(vec3(turn * 8.3, 2.5, 0.5)) * 0.3; }
  vec3 sky(vec3 d) {
    vec3 color = air(d);
    float h = d.y;
    vec3 level = normalize(vec3(d.x, 0.0, d.z));
    float toward = 0.5 + 0.5 * dot(level, uSunFlat);
    // The sun, or the moon with its seas.
    float off = acos(min(dot(d, uOrbDir), 1.0));
    float size = mix(0.0125, 0.0150, uMoon);
    // It glows through the air around it, most when it is low.
    color += (uFire * vec3(0.60, 0.62, 1.0) * exp(-off * 13.0) + uKey * vec3(0.9, 0.62, 0.30) * 0.55 * exp(-off * 70.0)) * (1.0 - uMoon) * smoothstep(-0.03, 0.02, uOrbDir.y);
    float disc = 1.0 - smoothstep(size - mix(0.0022, 0.0007, uMoon), size + mix(0.0012, 0.0005, uMoon), off);
    disc *= 1.0 - uRain;
    if (disc > 0.0) {
      // Dimmer and redder towards its rim, and lower down where the air is thicker.
      float rim = sqrt(max(1.0 - off * off / (size * size), 0.0));
      vec3 face = uOrb * mix(vec3(1.0), mix(vec3(0.62, 0.40, 0.16), vec3(1.0, 1.12, 1.5), rim), 1.0 - uMoon);
      if (uMoon > 0.5) face *= (0.30 + 0.62 * smoothstep(0.34, 0.58, fbm((d - uOrbDir) * 105.0 + 3.0))) * (0.72 + 0.28 * rim);
      color = mix(color, face, disc * smoothstep(-0.002, 0.006, h));
    }
    // Rain hides all of this once it has set in.
    if (h > 0.002 && uRain < 0.97) {
      // High, thin cloud drawn out by the wind.
      vec2 p = d.xz / (h + 0.045);
      vec3 q = vec3(p * vec2(0.50, 0.85), uTime * 0.010);
      float n = fbm(q);
      float thin = smoothstep(0.46, 0.80, n) * smoothstep(0.03, 0.14, h) * 0.6;
      color = mix(color, mix(uCloud, uShade, smoothstep(0.55, 0.78, n) * 0.6 + 0.3 * (1.0 - toward)), thin);
      // Heaped clouds standing along the horizon, lit from whichever side the sun is.
      if (h < 0.24) {
        float turn = atan(d.x, -d.z);
        float swell = swellAt(turn);
        float join = 0.5 * smoothstep(2.75, 3.14159, abs(turn)), other = turn - sign(turn) * 6.28319;
        if (join > 0.0) swell = mix(swell, swellAt(other), join);
        float top = 0.012 + 0.20 * smoothstep(0.28, 0.85, swell);
        float puff = heap(turn, h);
        if (join > 0.0) puff = mix(puff, heap(other, h), join);
        // Solid low down, breaking up towards the top.
        float edge = puff - 0.36 - 0.42 * (h / top - 0.62) - 0.10 * smoothstep(0.012, 0.0, h);
        float body = smoothstep(0.0, 0.16, edge);
        if (body > 0.0) {
          vec2 way = vec2(dot(uKeyDir, vec3(-level.z, 0.0, level.x)), uKeyDir.y + 0.25);
          way *= 0.013 / max(length(way), 0.3);
          float between = heap(turn + way.x, h + way.y);
          if (join > 0.0) between = mix(between, heap(other + way.x, h + way.y), join);
          float lit = clamp(0.50 + (puff - between) * 2.6 + 0.34 * (h / top - 0.45) - 0.5 * smoothstep(0.1, 0.5, edge) * (1.0 - h / top), 0.0, 1.0);
          vec3 tone = mix(uShade, uCloud, lit * (0.55 + 0.45 * toward));
          // Thin places let the sun through.
          tone += uCloud * (1.0 - body) * pow(toward, 12.0) * 0.5;
          color = mix(color, mix(tone, air(d), exp(-h * 26.0) * 0.8), body * 0.92);
        }
      }
    }
    if (uRain > 0.001) {
      // One low ceiling over everything, torn underneath, with the rain hanging from it in sheets.
      float up = max(h, 0.0), turn = atan(d.x, -d.z);
      vec2 p = d.xz / (up + 0.13);
      float n = fbm(vec3(p * 0.62 + uTime * vec2(0.022, 0.008), uTime * 0.012));
      vec3 lid = mix(uShade * 0.9, mix(uCloud, uMid, 0.45), smoothstep(0.25, 0.72, n));
      vec3 low = mix(lid, air(d), 0.85 * exp(-up * 11.0));
      vec3 hung = vec3(turn * 7.0 + up * 3.0 + uTime * 0.03, up * 1.5, uTime * 0.05);
      float sheet = noise3(hung), join = 0.5 * smoothstep(2.75, 3.14159, abs(turn));
      // The far ends of the circle are blended, or they meet in a hard line.
      if (join > 0.0) sheet = mix(sheet, noise3(hung - vec3(sign(turn) * 6.28319 * 7.0, 0.0, 0.0)), join);
      low *= 1.0 - 0.34 * smoothstep(0.42, 0.72, sheet) * exp(-up * 5.0) * smoothstep(0.0, 0.03, up);
      color = mix(color, low, smoothstep(0.0, 0.97, uRain));
    }
    if (uBow > 0.001 && h > 0.0) {
      // Red outside, violet inside, and the sky a little lighter within.
      float k = (acos(clamp(-dot(d, uOrbDir), -1.0, 1.0)) - 0.672) / 0.075;
      float stripe = smoothstep(0.0, 0.25, k) * smoothstep(1.0, 0.78, k);
      vec3 hue = clamp(vec3(smoothstep(0.40, 0.80, k), 1.0 - abs(k - 0.50) * 2.9, smoothstep(0.52, 0.12, k)) + vec3(0.30, 0.0, 0.0) * smoothstep(0.22, 0.02, k), 0.0, 1.0);
      color += uBow * (hue * stripe * 0.20 + 0.022 * smoothstep(0.6, -0.4, k)) * smoothstep(0.0, 0.05, h) * (0.35 + 0.65 * smoothstep(0.9, 0.2, h));
    }
    return color;
  }`;

/** One big lamp behind the window, and a small one at the end of the jetty. */
const LAMPS = /* glsl */ `
  const vec3 LIGHT = ${vec(LIGHT_AT.clone().addScaledVector(HOUSE_FRONT, 0.35))};
  const vec3 FRONT = ${vec(HOUSE_FRONT)};
  const vec3 LANTERN = ${vec(LANTERN_AT)};
  const vec3 FIRE = ${vec(FIRE_AT.clone().setY(FIRE_AT.y + 0.6))};`;

const SHADOWS = /* glsl */ `
  uniform highp sampler2DShadow uShadow;
  uniform mat4 uShadowFrom;
  /** How much of the sun gets here. Nine looks, weighed so the edge is one smooth slope: no dots, no steps. */
  float sunlit(vec3 p) {
    vec3 at = (uShadowFrom * vec4(p, 1.0)).xyz * 0.5 + 0.5;
    if (min(at.x, at.y) < 0.0 || max(at.x, at.y) > 1.0 || at.z > 1.0) return 1.0;
    vec2 size = vec2(textureSize(uShadow, 0));
    // The smallest map is for machines with no graphics card: one look is all they can spare.
    if (size.x < 600.0) return texture(uShadow, at);
    vec2 uv = at.xy * size, cell = floor(uv + 0.5), f = uv + 0.5 - cell;
    vec2 w0 = 4.0 - 3.0 * f, w2 = 1.0 + 3.0 * f;
    vec2 a = (3.0 - 2.0 * f) / w0 - 2.0, b = (3.0 + f) / 7.0, c = f / w2 + 2.0;
    cell -= 0.5;
    #define TAP(x, y) texture(uShadow, vec3((cell + vec2(x, y)) / size, at.z))
    return (w0.y * (w0.x * TAP(a.x, a.y) + 7.0 * TAP(b.x, a.y) + w2.x * TAP(c.x, a.y))
      + 7.0 * (w0.x * TAP(a.x, b.y) + 7.0 * TAP(b.x, b.y) + w2.x * TAP(c.x, b.y))
      + w2.y * (w0.x * TAP(a.x, c.y) + 7.0 * TAP(b.x, c.y) + w2.x * TAP(c.x, c.y))) / 144.0;
  }`;

/** Everything that lights a solid thing at `vPlace`, and the air in front of it. "look" points back at you, "flat_" is the normal without its bumps. */
const LIT = /* glsl */ `
  vec3 lit(vec3 base, vec3 normal, vec3 flat_, vec3 look, float away, float open, float wet, float polish, bool leafy) {
    vec3 view = -look;
    vec3 light = mix(uDown, uUp, normal.y * 0.5 + 0.5) * open;
    // Straight from the sun or the moon.
    float facing = dot(normal, uKeyDir);
    float sun = (leafy || facing > 0.0) ? sunlit(vPlace + (leafy ? uKeyDir * 0.16 : flat_ * 0.12 + uKeyDir * 0.05)) : 0.0;
    light += uKey * sun * (leafy ? max(facing * 0.6 + 0.4, 0.0) * 0.8 : max(facing, 0.0));
    // Leaves glow when it is behind them.
    if (leafy) light += uKey * vec3(0.95, 0.90, 0.30) * sun * (0.24 + 0.76 * pow(max(dot(view, uKeyDir), 0.0), 4.0)) * 0.95 * (1.0 - 0.9 * uMoon);
    // The glow behind comes round the edges of things.
    vec3 low = normalize(uSunFlat + vec3(0.0, 0.22, 0.0));
    float round = max(dot(normal, low) * 0.62 + 0.38, 0.0);
    light += uRim * round * round * (leafy ? 0.34 : 0.85) * open * smoothstep(-0.55, 0.15, normal.y);

    // The lamps.
    vec3 to = LIGHT - vPlace;
    float near = length(to);
    to /= near;
    float spill = smoothstep(-0.12, 0.45, dot(-to, FRONT)) * (0.55 + 0.45 * uGlow);
    light += vec3(1.0, 0.44, 0.13) * uLamp * spill * 7.5 * max(dot(normal, to) * 0.75 + 0.25, 0.0) * mix(open, 1.0, 0.5) / (1.0 + near * near * 0.36);
    to = LANTERN - vPlace;
    near = length(to);
    light += vec3(1.0, 0.50, 0.17) * uLamp * uLantern * 2.4 * max(dot(normal, to / near) * 0.7 + 0.3, 0.0) / (1.0 + near * near * 0.9);

    to = FIRE - vPlace;
    near = length(to);
    light += vec3(1.0, 0.36, 0.08) * uBlaze * (0.12 + 0.88 * uLamp) * 2.8 * max(dot(normal, to / near) * 0.7 + 0.3, 0.0) / (1.0 + near * near * 0.30);

    vec3 color = base * light;
    // Wet and metal things catch the sky.
    float edge = pow(1.0 - max(dot(normal, look), 0.0), 4.0);
    if (polish > 0.06) color += air(normalize(reflect(view, normal) + vec3(0.0, 0.06, 0.0))) * edge * polish * open;
    if (sun > 0.0) color += uKey * sun * pow(max(dot(reflect(view, normal), uKeyDir), 0.0), mix(18.0, 60.0, wet)) * (leafy ? 0.10 : polish * 0.7);
    // Distance: things go the colour of the air in front of them. Counted from
    // the glass, or a narrow screen, seen from further back, would fog over.
    float beyond = max(away - uGlass, 0.0);
    float mist = (1.0 - exp(-max(beyond - 10.0, 0.0) * 0.0027 * (1.0 + 3.0 * uRain))) * pow(1.0 - max(look.y, 0.0), 9.0);
    // Near things stand in the cool air higher up, not in the fire along the
    // horizon, which would turn every green to mud. Only far ones melt into that.
    float lifted = mix(0.24, 0.02, smoothstep(70.0, 230.0, beyond));
    vec3 veil = air(normalize(vec3(view.x, lifted, view.z)));
    color = mix(color, veil, mist);
    return color;
  }`;

/** For anything else solid that should stand in the same light. It wants `vPlace`, and the surface's uniforms. */
export const LIGHTING = /* glsl */ `
  uniform vec3 uLooker;
  uniform float uGlow, uTime, uCasting, uGlass, uBlaze, uLantern;
  ${HOUR}
  ${SKY}
  ${LAMPS}
  ${SHADOWS}
  ${LIT}`;

/** Waves that tile, as slopes across and along, then height. Looked up at several sizes, it makes a whole sea. */
export const makeWaves = async (pause: Pause): Promise<Texture> => {
  const size = 256;
  const table = Float32Array.from({ length: size }, (_, i) => Math.sin((i / size) * Math.PI * 2));
  let seed = 7;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) / 0xffffff;
  };
  const waves = Array.from({ length: 54 }, () => {
    const count = 2 + 26 * random() ** 1.7;
    // Mostly rolling in towards the island, but from all around.
    const turn = Math.PI / 2 + (random() + random() + random() - 1.5) * 1.9;
    const [x, y] = [Math.round(Math.cos(turn) * count), Math.round(Math.sin(turn) * count)];
    const long = Math.max(Math.hypot(x, y), 1);
    return { x, y, offset: Math.floor(random() * size), tall: long ** -1.35 };
  });
  const values = new Float32Array(size * size * 3);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let [sx, sy, h] = [0, 0, 0];
      for (const { x, y, offset, tall } of waves) {
        const at = (((x * i + y * j + offset) % size) + size) % size;
        const slope = table[(at + size / 4) % size]! * tall;
        sx += slope * x;
        sy += slope * y;
        h += table[at]! * tall;
      }
      values.set([sx, sy, h], (j * size + i) * 3);
    }
    if (j % 8 === 7) await pause();
  }
  const most = [0, 1, 2].map((c) => {
    let sum = 0;
    for (let i = c; i < values.length; i += 3) sum += values[i]! ** 2;
    return Math.sqrt(sum / (size * size)) * 3.2;
  });
  const bytes = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    for (let c = 0; c < 3; c++) bytes[i * 4 + c] = Math.min(Math.max(127.5 + (127.5 * values[i * 3 + c]!) / most[c]!, 0), 255);
    bytes[i * 4 + 3] = 255;
  }
  const texture = new DataTexture(bytes, size, size, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
};

/** The height of the ground, for the water to know how deep it is and where it meets the land. */
export const makeLandMap = async (pause: Pause): Promise<Texture> => {
  const { x, z, width, depth, size } = LAND_MAP;
  const heights = new Uint16Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const [u, v] = [(i + 0.5) / size, (j + 0.5) / size];
      const ground = land(x + u * width, z + v * depth);
      // Deep all round the edge, because the edge is what the rest of the sea goes by.
      const edge = Math.min(u, 1 - u, v, 1 - v) * width;
      heights[j * size + i] = DataUtils.toHalfFloat(ground < 0 ? lerp(-7, ground, smooth(0.3, 8, edge)) : ground);
    }
    if (j % 5 === 4) await pause();
  }
  const texture = new DataTexture(heights, size, size, RedFormat, HalfFloatType);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
};

/** The sea and the sky, worked out per pixel, so they reach the horizon from any height. */
export const createHorizon = (uniforms: Uniforms): ShaderMaterial => new ShaderMaterial({
  uniforms,
  depthWrite: false,
  vertexShader: BACKDROP_VERTEX,
  fragmentShader: /* glsl */ `
    uniform vec3 uEye;
    uniform mat4 uMirrorFrom;
    uniform float uTime, uGlow, uStirred, uBlaze, uLantern, uLure, uGlass;
    uniform vec4 uBells[4];
    uniform vec3 uBellsAt;
    uniform vec4 uPoolAt;
    uniform sampler2D uWaves, uLand, uMirror, uPool;
    varying vec3 vRay;
    ${HOUR}
    ${noise(4)}
    ${SKY}
    ${CLOUDS}
    ${LAMPS}
    ${SHADOWS}
    const float SEA = ${SEA};
    /** The shore in front of the house. */
    const vec3 MIDDLE = vec3(-2.0, SEA, -27.0);

    /** Jellyfish just under the water, beating: pale by day, alight at night. Drawn the way they face you, and bent by the waves. */
    vec3 bells(vec3 color, vec2 p, vec3 dir, vec2 slope, vec3 day) {
      float night = smoothstep(0.30, 0.95, uLamp);
      vec2 ahead = normalize(dir.xz), across = vec2(-ahead.y, ahead.x);
      for (int i = 0; i < 4; i++) {
        vec4 bell = uBells[i];
        vec2 off = p - bell.xy;
        float k = float(i), beat = 0.5 + 0.5 * sin(uTime * (1.7 + 0.2 * k) + k * 2.0);
        vec2 s = vec2(dot(off, across), dot(off, ahead) * -dir.y) / bell.z + slope * vec2(0.55, 0.30);
        if (abs(s.x) > 2.4 || abs(s.y) > 2.6) continue;
        s.y -= 0.15 + 0.10 * beat;
        vec2 q = vec2(s.x * (1.0 + 0.16 * beat), s.y * (1.25 - 0.18 * beat));
        float r = length(q), edge = -0.10 + 0.05 * cos(q.x * 15.0);
        float dome = smoothstep(1.0, 0.93, r) * smoothstep(edge - 0.05, edge + 0.04, q.y);
        float side = clamp(q.x / sqrt(max(1.0 - q.y * q.y, 0.05)), -1.0, 1.0);
        float ribs = pow(0.5 + 0.5 * cos(asin(side) * 9.0), 6.0);
        float skin = dome * (0.22 + 0.60 * r * r * r * r + 0.50 * ribs * smoothstep(0.05, 0.5, r));
        // What trails below it.
        float down = max(edge - q.y, 0.0), sway = 0.13 * down * sin(down * 4.2 - uTime * 1.9 + k * 2.0);
        float x = (s.x + sway) * (1.0 + 0.22 * down);
        float hang = step(q.y, edge) * smoothstep(0.86, 0.72, abs(x)) * exp(-down * 1.15) * smoothstep(2.1, 1.3, down);
        float frill = exp(-x * x * 16.0) * (0.55 + 0.45 * sin(down * 17.0 + x * 9.0 - uTime * 2.0));
        float trail = hang * (0.62 * pow(abs(cos(x * 10.5)), 14.0) + 0.75 * frill);
        float body = skin + trail;
        float halo = exp(-dot(s, s) * 1.1);
        vec3 own = i == 0 ? vec3(1.0, 0.40, 0.16) : i == 1 ? vec3(0.10, 0.72, 1.0) : i == 2 ? vec3(0.95, 0.22, 0.75) : vec3(0.52, 0.30, 1.0);
        vec3 pale = day * mix(vec3(0.80), own, 0.55) * 0.72;
        float light = uLure * bell.w;
        color = mix(color, pale, (1.0 - night) * clamp(light * (body * 0.95 + halo * 0.10), 0.0, 0.85));
        color += night * light * own * (body * (0.42 + 0.26 * beat) + halo * (0.05 + 0.05 * beat));
      }
      return color;
    }

    vec2 waves(vec2 p, float size, float turn, vec2 drift) {
      float c = cos(turn), s = sin(turn);
      vec2 q = mat2(c, -s, s, c) * p / size + drift * uTime;
      vec2 slope = texture2D(uWaves, q).xy * 2.0 - 1.0;
      return mat2(c, s, -s, c) * slope;
    }
    /** Rings where drops land: one after another in each square of water, never two in the same spot running. */
    vec3 pocks(vec2 p, float k) {
      vec2 q = p * 0.85 + k * vec2(3.7, 8.1), cell = floor(q);
      float own = fract(sin(dot(cell, vec2(12.99, 78.23)) + k) * 43758.5);
      float beat = uTime * (1.0 + 0.5 * own) + own * 9.0, t = fract(beat), turn = floor(beat);
      vec2 spot = vec2(fract(own * 91.7 + turn * 0.618), fract(own * 47.3 + turn * 0.755));
      vec2 off = fract(q) - 0.28 - 0.44 * spot;
      float r = length(off), edge = r - t * 0.27;
      float ring = sin(edge * 50.0) * smoothstep(0.095, 0.0, abs(edge)) * (1.0 - t) * step(own, 0.25 + uRain);
      return vec3(off / max(r, 0.01) * ring, smoothstep(0.045, 0.0, r) * smoothstep(0.16, 0.0, t));
    }
    void main() {
      vec3 dir = normalize(vRay);
      // Worked out for every pixel, sky as well, so the textures know how far apart neighbours are.
      float far = (uEye.y - SEA) / max(-dir.y, 0.0004);
      vec3 p = uEye + dir * far;
      vec2 slope = waves(p.xz, 71.0, 0.25, vec2(0.004, 0.016)) * 0.10
        + waves(p.xz, 27.0, -0.40, vec2(-0.010, 0.030)) * 0.13
        + waves(p.xz, 9.7, 0.9, vec2(0.030, 0.052)) * 0.10
        + waves(p.xz, 3.9, -1.3, vec2(-0.07, 0.10)) * 0.055;
      vec2 onMap = (p.xz - vec2(${LAND_MAP.x.toFixed(1)}, ${LAND_MAP.z.toFixed(1)})) / vec2(${LAND_MAP.width.toFixed(1)}, ${LAND_MAP.depth.toFixed(1)});
      float ground = texture2D(uLand, onMap).r;
      // Light bent by the waves draws bright nets on the sand.
      float net = texture2D(uWaves, p.xz / 7.0 + uTime * vec2(0.021, 0.013)).b + texture2D(uWaves, p.zx / 5.3 - uTime * vec2(0.017, 0.024)).b;
      vec3 color;
      if (dir.y > -0.0004) {
        color = sky(dir);
      } else {
        float depth = max(-ground, 0.0);
        // The sea lies calmer over the shallows.
        slope *= 0.34 + 0.66 * smoothstep(0.0, 2.2, depth);
        float spat = 0.0;
        if (uRain > 0.001) {
          slope *= 1.0 + 0.55 * uRain;
          float close = uRain * smoothstep(75.0, 20.0, far - uGlass);
          if (close > 0.0) {
            vec3 drops = pocks(p.xz, 0.0) + pocks(p.zx, 1.0) + pocks(p.xz * 1.6, 2.0) * 0.7;
            slope += drops.xy * 0.34 * close;
            spat = drops.z * close;
          }
        }
        // Ripples you made, and the light they woke.
        vec3 stir = vec3(0.0);
        vec2 ripple = vec2(0.0);
        if (uStirred > 0.0) {
          vec2 in1 = (p.xz - uPoolAt.xy) / uPoolAt.zw;
          if (min(in1.x, in1.y) > 0.0 && max(in1.x, in1.y) < 1.0) {
            vec2 next = 1.0 / vec2(textureSize(uPool, 0));
            stir = texture2D(uPool, in1).rgb * uStirred;
            vec2 rise = vec2(texture2D(uPool, in1 + vec2(next.x, 0.0)).r - texture2D(uPool, in1 - vec2(next.x, 0.0)).r,
              texture2D(uPool, in1 + vec2(0.0, next.y)).r - texture2D(uPool, in1 - vec2(0.0, next.y)).r);
            // The same steepness however finely the water is worked out.
            ripple = clamp(rise / (uPoolAt.zw * next) * uStirred * 0.30, -0.5, 0.5);
            slope += ripple;
          }
        }
        vec3 up = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 straight = reflect(dir, up);
        vec3 bounce = straight;
        // Waves too small to see from here still turn some of it up to the higher sky.
        float rough = 0.10 * (1.0 - exp(-far * 0.004));
        bounce.y = rough + sqrt(bounce.y * bounce.y + 0.0006);
        float facing = clamp(dot(up, -dir), 0.0, 1.0);
        float shine = 0.02 + 0.98 * pow(1.0 - facing, 5.0) / (1.0 + 2.2 * rough);
        vec3 mirrored = air(normalize(bounce));
        // What stands in the water or beside it, from the same view upside down. That may be the last frame's view, where
        // it stood a little elsewhere. So follow the glance on from the water to about as far off as the island.
        vec3 beyond = p + vec3(dir.x, -dir.y, dir.z) * max(distance(uEye, MIDDLE) - far, 0.0);
        vec4 was = uMirrorFrom * vec4(beyond, 1.0);
        vec2 at = was.xy / was.w * 0.5 + 0.5;
        vec2 shift = vec2(slope.x * 0.10, slope.y * 0.42) * smoothstep(0.0, 1.6, depth);
        vec4 solid = 0.5 * (texture2D(uMirror, at + shift) + texture2D(uMirror, at + shift * 0.55));
        mirrored = mirrored * (1.0 - solid.a) + solid.rgb;

        // Under the surface: sand in the shallows, then only the colour of the water.
        float sun = depth < 4.0 ? mix(sunlit(p - vec3(0.0, min(depth * 0.55, 1.2), 0.0)), 1.0, smoothstep(1.6, 3.8, depth)) : 1.0;
        float high = max(uKeyDir.y, 0.0);
        vec3 fall = uUp * 0.9 + uKey * high * sun;
        float grain = noise3(vec3(p.xz * 5.0, 1.0));
        float weed = smoothstep(0.52, 0.70, noise3(vec3(p.xz * 0.42, 4.0)) * 0.7 + noise3(vec3(p.xz * 1.7, 2.0)) * 0.3) * smoothstep(0.7, 1.6, depth);
        vec3 bed = mix(vec3(0.42, 0.345, 0.24) * (0.82 + 0.34 * grain), vec3(0.055, 0.080, 0.045), weed * 0.8);
        float bright = pow(1.0 - min(abs(net - 1.0) * 2.4, 1.0), 4.0) * smoothstep(0.08, 0.5, depth) * exp(-depth * 0.5);
        vec3 sand = bed * (fall * (1.0 + clamp(stir.r * 1.4, -0.45, 0.8)) + uKey * high * sun * bright * 0.9);
        vec3 to = LIGHT - p;
        float near = length(to);
        float lit = smoothstep(-0.1, 0.5, dot(-to / near, FRONT)) * (0.4 + 0.6 * uGlow) * uLamp;
        vec3 hang = LANTERN - p;
        float close = dot(hang, hang);
        vec3 lamps = vec3(1.0, 0.44, 0.14) * (lit * 2.6 / (1.0 + near * near * 0.10) + uLantern * uLamp * 1.5 / (1.0 + close * 0.55));
        vec3 burn = FIRE - p;
        float warm = uBlaze * uLamp / (1.0 + dot(burn, burn) * 0.12);
        lamps += vec3(1.0, 0.36, 0.08) * warm * 1.6;
        sand += bed * lamps * 0.5;
        vec3 water = mix(uDeep, uShallow, exp(-depth * 0.42)) * (0.72 + 0.28 * sun);
        water += vec3(0.05, 0.16, 0.13) * uLantern * uLamp / (1.0 + close * 0.35);
        vec3 below = mix(water, sand, exp(-depth * vec3(1.55, 0.62, 0.70)));
        color = below * (1.0 - shine) + mirrored * shine;
        if (uLure > 0.0 && distance(p.xz, uBellsAt.xy) < uBellsAt.z * 3.0) color = mix(color, bells(color, p.xz, dir, slope, fall), smoothstep(0.02, 0.22, depth));
        // A ripple's near side looks down into the water and its far side up to the sky; its sunny side is the brighter.
        float dark = smoothstep(0.30, 0.95, uLamp);
        float bank = dot(ripple, normalize(uKeyDir.xz + vec2(1e-4)) * 0.6 + normalize(dir.xz) * 0.8);
        color += (1.0 - dark) * (max(bank, 0.0) * (uUp * 0.55 + uKey * high * sun * 0.30) - color * min(max(-bank, 0.0) * 1.5, 0.45));

        color += spat * (uUp * 0.55 + uMid * 0.25 + 0.01);
        // Small waves run up the beach and slide back.
        float wander = noise3(vec3(p.xz * 0.55, uTime * 0.13));
        float lap = 0.10 + 0.085 * sin(uTime * 0.75 + wander * 9.0);
        float lace = noise3(vec3(p.xz * 3.1, uTime * 0.25)) * 0.6 + noise3(vec3(p.xz * 7.7, uTime * 0.4)) * 0.4;
        float foam = smoothstep(0.060, 0.0, abs(depth - lap)) * smoothstep(0.30, 0.62, lace)
          + 0.45 * smoothstep(0.26, 0.05, depth) * smoothstep(0.52, 0.72, lace);
        color = mix(color, 0.72 * (uUp + uKey * (0.35 + 0.65 * high) * sun * 0.8 + lamps * 0.4), clamp(foam, 0.0, 1.0) * 0.8 * step(ground, 0.0));

        // Tiny creatures light up where the water is stirred: cold sparks in a soft glow, lost in full daylight.
        if (stir.b > 0.004) {
          float spark = noise3(vec3(p.xz * 6.5 + slope * 3.0, uTime * 0.9)) * 0.6 + noise3(vec3(p.xz * 15.0, uTime * 1.7)) * 0.4;
          color += vec3(0.015, 0.62, 0.52) * stir.b * (0.35 + 2.6 * smoothstep(0.50, 0.78, spark)) * dark * dark * 1.3;
          // By day what you see is the froth.
          color = mix(color, 0.7 * (uUp + uKey * (0.35 + 0.65 * high) * sun * 0.8), smoothstep(0.15, 0.75, stir.b) * smoothstep(0.48, 0.64, spark) * (1.0 - dark) * 0.7);
        }

        // The window's path across the water, and the sun's or the moon's.
        vec3 glance = normalize(vec3(straight.x, abs(straight.y), straight.z));
        float path = pow(max(dot(glance, to / near), 0.0), 700.0);
        color += vec3(1.0, 0.46, 0.14) * path * lit * 1.15 * min(shine * 4.0, 0.7);
        color += vec3(1.0, 0.38, 0.09) * pow(max(dot(glance, normalize(burn)), 0.0), 500.0) * uBlaze * uLamp * 1.3 * min(shine * 4.0, 0.7);
        float glint = max(dot(glance, uOrbDir), 0.0);
        float spread = exp(-far * 0.010);
        glint = pow(glint, mix(260.0, 1500.0, spread)) * mix(1.3, 4.0, spread) + pow(glint, 60.0) * mix(0.07, 0.015, uMoon);
        color += uKey * glint * min(shine * 3.2 + 0.03, 0.9) * (1.0 - solid.a) * mix(1.0, 0.8, uMoon);

        vec3 haze = air(normalize(vec3(dir.x, 0.012, dir.z)));
        // Haze gathers towards the horizon; straight down the sea keeps its own colour.
        float murk = 1.0 - exp(-far * (0.00055 + 0.0040 * uRain));
        color = mix(color, uDeep + 0.10 * uMid, murk * 0.6);
        color = mix(color, haze, murk * pow(1.0 + dir.y, 7.0));
      }
      // From high up the window is smaller than a pixel, but you can still see it.
      vec3 there = LIGHT - uEye;
      float away = length(there);
      float off = length(cross(dir, there / away)) * 60.0;
      float beacon = exp(-off * off * 90.0) * 5.0 + 0.30 * exp(-off * 4.0) + 0.05 * exp(-off * 0.9);
      color += vec3(1.0, 0.50, 0.18) * beacon * (0.35 + 0.65 * uGlow) * smoothstep(75.0, 210.0, away) * step(0.0, dot(dir, there));
      gl_FragColor = vec4(color, 1.0);
    }`,
});

/**
 * Everything solid. `place` takes a piece from its own space to the rig's. The
 * same material draws the shadows, as `uCasting`, so there is only one to get ready.
 * Say if it is `only` for some kinds: the graphics card then never has to make
 * room for the rest, which every pixel of every leaf would pay for.
 */
export const createSurface = (uniforms: Uniforms, place: Matrix4, only?: readonly Kind[]): ShaderMaterial => new ShaderMaterial({
  side: DoubleSide,
  uniforms: { ...uniforms, uPlace: { value: place } },
  vertexShader: /* glsl */ `
    attribute vec3 aColor;
    attribute vec2 aKind;
    uniform mat4 uPlace, uShadowFrom;
    uniform float uTime, uCasting;
    uniform vec3 uShake;
    varying vec3 vPlace, vNormal, vColor, vStill;
    varying float vKind;
    void main() {
      vec3 p = position;
      vec3 n = normal;
      vColor = aColor;
      #ifdef USE_INSTANCING
        p = (instanceMatrix * vec4(p, 1.0)).xyz;
        n = mat3(instanceMatrix) * n;
        // No two plants quite the same green.
        float own = fract(sin(dot(instanceMatrix[3].xz, vec2(12.99, 78.23))) * 43758.5);
        if (abs(aKind.x - 2.0) < 0.5) vColor *= mix(vec3(0.78, 0.86, 0.80), vec3(1.30, 1.12, 0.95), own);
      #endif
      vStill = (uPlace * vec4(p, 1.0)).xyz;
      // Slow gusts, and a quicker flutter at the tips.
      float gust = 0.55 + 0.45 * sin(uTime * 0.31 + p.x * 0.05);
      float t = uTime * 1.15 + p.x * 0.22 + p.z * 0.13;
      p.x += aKind.y * gust * (0.20 * sin(t) + 0.10);
      p.z += aKind.y * gust * 0.10 * sin(t * 0.83 + 1.0);
      p.y += step(1.5, aKind.x) * step(aKind.x, 2.5) * aKind.y * gust * 0.055 * sin(uTime * 3.7 + p.x * 2.3 + p.z * 1.9);
      // Something has hold of a tree here.
      vec2 held = p.xz - uShake.xy;
      p.xz += aKind.y * uShake.z * exp(-dot(held, held) * 0.07) * vec2(sin(uTime * 19.0 + p.y * 1.4), cos(uTime * 15.0 + p.y)) * 0.32;
      vPlace = (uPlace * vec4(p, 1.0)).xyz;
      vNormal = mat3(uPlace) * n;
      vKind = aKind.x;
      gl_Position = uCasting > 0.5 ? uShadowFrom * vec4(vPlace, 1.0) : projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    /** Where it stands with no wind, so bark moves with its tree. */
    varying vec3 vPlace, vNormal, vColor, vStill;
    varying float vKind;
    ${noise(3)}
    ${LIGHTING}
    ${PHOTOS}
    #define IS(which) (${only ? `(${only.map((kind) => `which == ${kind}`).join(" || ")}) && ` : ""}kind == which)
    void main() {
      float high = vPlace.y - (${SEA});
      vec3 along = dFdx(vPlace), down = dFdy(vPlace);
      if (uCasting > 0.5) { gl_FragColor = vec4(1.0); return; }
      if (high < 0.0) discard;
      vec3 look = uLooker - vPlace;
      float away = length(look);
      look /= away;
      vec3 normal = normalize(vNormal);
      ${only?.length === 1 ? `const int kind = ${only[0]}` : "int kind = int(vKind + 0.5)"};
      if (IS(${KIND.glow})) {
        gl_FragColor = vec4(vColor * (0.12 + (0.38 + 5.0 * uLamp) * uLantern), 1.0);
        return;
      }
      if (!IS(${KIND.land}) && !IS(${KIND.leaf}) && dot(normal, look) < 0.0) normal = -normal;
      vec3 flat_ = normal;
      vec3 base = vColor;
      float open = 1.0, wet = 0.0;
      // Detail finer than a pixel can only sparkle, so it fades to its average first.
      float dot_ = sqrt(length(along) * length(down));
      #define SEEN(fine) (1.0 - smoothstep(0.40, 1.30, dot_ * (fine)))
      // Once the photographs are in, whatever they cover isn't worked out by hand as well.
      bool drawn = uReal < 1.0, pictured = !drawn && (IS(${KIND.stone}) || IS(${KIND.bark}));
      float mottle = fbm(vPlace * 1.4), grain = pictured ? 0.5 : mix(0.5, noise3(vPlace * 9.0), SEEN(9.0));
      if (IS(${KIND.land})) {
        open = vColor.r;
        bool sandy = high < 0.6;
        float fine = drawn || !sandy ? mix(0.5, noise3(vPlace * 27.0), SEEN(27.0)) : 0.5;
        vec3 earth = mix(vec3(0.15, 0.10, 0.065), vec3(0.24, 0.18, 0.115), mottle);
        vec3 grass = mix(vec3(0.050, 0.092, 0.026), vec3(0.150, 0.190, 0.056), sandy ? 0.5 : fbm(vPlace * 6.5 + 3.0)) * (0.75 + 0.5 * fine);
        vec3 stone = mix(vec3(0.10, 0.09, 0.085), vec3(0.28, 0.25, 0.225), mottle) * (0.8 + 0.4 * grain);
        vec3 sand = mix(vec3(0.42, 0.33, 0.22), vec3(0.56, 0.455, 0.315), mottle + 0.12 * (grain - 0.5)) * (0.90 + 0.20 * fine);
        vec3 lean = vec3(0.0);
        // Dry sand from one picture at two sizes, so it never repeats, and packed damp sand by the water.
        float damp = smoothstep(0.62, 0.22, high + 0.25 * (mottle - 0.5));
        if (uReal > 0.0 && high < 3.0) {
          const mat2 ASKEW = mat2(0.8, 0.6, -0.6, 0.8);
          vec2 at = vPlace.xz, big = ASKEW * at;
          vec3 tone = TONE(uSandTone, at / 6.0, along.xz / 6.0, down.xz / 6.0);
          tone *= mix(vec3(1.0), TONE(uSandTone, big / 17.0, ASKEW * along.xz / 17.0, ASKEW * down.xz / 17.0), 0.55);
          vec2 bump = BUMP(uSandBump, at / 6.0, along.xz / 6.0, down.xz / 6.0);
          if (damp > 0.0) {
            tone = mix(tone, TONE(uDampTone, at / 2.6, along.xz / 2.6, down.xz / 2.6), damp);
            bump = mix(bump, BUMP(uDampBump, at / 2.6, along.xz / 2.6, down.xz / 2.6), damp);
          }
          sand = mix(sand, mix(vec3(0.44, 0.35, 0.235), vec3(0.535, 0.43, 0.295), mottle) * tone, uReal);
          lean = vec3(bump.x, 0.0, -bump.y) * uReal;
        }
        base = mix(earth, grass, smoothstep(0.26, 0.40, mottle + 0.12 * (normal.y - 0.8)));
        vec3 broken = vec3(0.0);
        float steep = smoothstep(0.70, 0.52, normal.y + 0.18 * (mottle - 0.5));
        // The cliff round the back is bare rock: laid down in beds, split from top to bottom, green where the falls keep it wet.
        vec2 cove = vec2(vPlace.x - (${FALLS.x.toFixed(2)}), vPlace.z - (${FALLS.lip.toFixed(2)}));
        float cliff = smoothstep(6.0, 3.0, cove.y) * smoothstep(11.5, 7.5, abs(cove.x)) * smoothstep(0.90, 0.76, normal.y + 0.10 * (mottle - 0.5)) * smoothstep(0.1, 0.5, high);
        vec3 face = vec3(1.0), jut = vec3(0.0);
        if (uReal > 0.0 && max(steep, cliff) > 0.01) wrap(uStoneTone, uStoneBump, vPlace / 3.0, along / 3.0, down / 3.0, flat_, face, jut);
        if (uReal > 0.0 && cliff > 0.01) {
          // The great cracks and blocks, much bigger. Only a little of its lichen, or the whole face turns to speckle.
          vec3 tone, lean;
          wrap(uCliffTone, uCliffBump, vPlace.yzx / 7.5 + 0.37, along.yzx / 7.5, down.yzx / 7.5, flat_.yzx, tone, lean);
          face *= mix(vec3(1.0), tone, 0.42);
          jut = jut * 0.9 + lean.zxy * 2.6;
        }
        base = mix(base, mix(stone, mix(vec3(0.13, 0.115, 0.105), vec3(0.22, 0.195, 0.175), mottle) * face, uReal), steep);
        if (cliff > 0.01) {
          float beds = noise3(vec3(vPlace.x * 0.35, vPlace.y * 3.4 + mottle * 1.6, 2.0)), fineBeds = drawn ? noise3(vec3(vPlace.x * 0.9, vPlace.y * 11.0 + mottle * 3.0, 5.0)) : 0.5;
          float crack = abs(noise3(vec3(vPlace.x * 1.5 + mottle, vPlace.y * 0.45, vPlace.z * 1.5)) - 0.5);
          vec3 rock = mix(vec3(0.030, 0.031, 0.033), vec3(0.125, 0.120, 0.114), 0.10 + 0.55 * beds + 0.35 * mix(0.5, fineBeds, SEEN(11.0)) + 0.25 * (grain - 0.5));
          rock = mix(rock, mix(vec3(0.050, 0.050, 0.051), vec3(0.108, 0.103, 0.097), 0.2 + 0.6 * beds) * face, uReal);
          // Ledges: each bed is lit along its top and dark underneath.
          float under = noise3(vec3(vPlace.x * 0.35, (vPlace.y + 0.16) * 3.4 + mottle * 1.6, 2.0)) - beds;
          rock *= 1.0 - uReal * clamp(under * 1.1, -0.25, 0.32);
          broken.y = -under * 1.6 * uReal;
          rock *= 1.0 - 0.40 * smoothstep(0.05, 0.0, crack) * smoothstep(0.45, 0.65, mottle);
          float moss = smoothstep(0.42, 0.62, mottle + 0.35 * smoothstep(3.4, 1.0, abs(cove.x)) + 0.25 * normal.y - 0.12);
          rock = mix(rock, mix(vec3(0.026, 0.050, 0.014), vec3(0.075, 0.110, 0.030), grain) * mix(vec3(1.0), face, 0.7 * uReal), moss * 0.85);
          rock *= 1.0 - 0.45 * smoothstep(2.6, 0.9, abs(cove.x) + 0.8 * (mottle - 0.5));
          base = mix(base, rock, cliff);
          if (drawn) {
            // Every bed sticks out a little over the one below, and the face is broken into blocks.
            vec3 q = vec3(vPlace.x * 1.1, vPlace.y * 2.6 + mottle * 1.2, vPlace.z * 1.1), e = vec3(0.10, 0.0, 0.0);
            #define FACE(at) (abs(noise3(at) - 0.5) * 1.5 + 0.55 * abs(noise3((at) * 2.7) - 0.5))
            float here = FACE(q);
            vec3 dent = vec3(FACE(q + e.xyy) - here, FACE(q + e.yxy) - here, FACE(q + e.yyx) - here) / 0.10;
            broken += dent * 0.55 * (1.0 - uReal) * cliff;
            base *= mix(1.0, 0.45 + 1.1 * smoothstep(0.0, 0.40, here), cliff * (1.0 - uReal));
          }
        }
        float soil = max(smoothstep(0.95, 1.40, high + 0.7 * (mottle - 0.5)), cliff);
        lean = lean * 0.75 * (1.0 - soil) + jut * 0.95 * uReal * max(steep * soil, cliff);
        base = mix(sand, base, soil);
        base = mix(base, sand * 0.8, vColor.g * 0.8);
        wet = smoothstep(0.30, 0.08, high + 0.12 * (mottle - 0.5));
        // A line of dried weed where the last tide stopped.
        base *= 1.0 - 0.45 * smoothstep(0.045, 0.0, abs(high - 0.50 + 0.22 * (mottle - 0.5))) * smoothstep(0.45, 0.65, grain);
        // Small bumps, so it isn't smooth as clay. Closer to, smaller ones.
        float inland = smoothstep(0.7, 1.6, high);
        vec3 q = vPlace * mix(2.3, 3.6, inland), r = vPlace * 11.0;
        vec2 tip = vec2(0.0), dip = vec2(0.0);
        if (drawn || soil > 0.0) {
          tip = vec2(noise3(q + vec3(0.35, 0.0, 0.0)) - noise3(q - vec3(0.35, 0.0, 0.0)), noise3(q + vec3(0.0, 0.0, 0.35)) - noise3(q - vec3(0.0, 0.0, 0.35)));
          dip = vec2(noise3(r + vec3(0.4, 0.0, 0.0)) - noise3(r - vec3(0.4, 0.0, 0.0)), noise3(r + vec3(0.0, 0.0, 0.4)) - noise3(r - vec3(0.0, 0.0, 0.4)));
          tip = (tip * mix(0.22, 0.75, inland) + dip * 0.16 * SEEN(11.0)) * (1.0 - uReal * (1.0 - soil));
        }
        normal = normalize(normal - (1.0 - 0.7 * wet) * vec3(tip.x, 0.0, tip.y) - broken + lean * (1.0 - 0.6 * wet));
      } else if (IS(${KIND.leaf})) {
        // New growth is yellower, old growth bluer, in drifts across the whole wood.
        base *= mix(vec3(0.72, 0.88, 1.02), vec3(1.32, 1.16, 0.72), smoothstep(0.25, 0.75, noise3(vPlace * 0.55 + 4.0))) * (0.72 + 0.56 * mottle);
        // By moonlight you see their shape more than their colour.
        base = mix(base, dot(base, vec3(0.3, 0.6, 0.1)) * vec3(0.62, 0.86, 0.92), 0.62 * uMoon);
      } else if (IS(${KIND.tin})) {
        base = mix(base, vec3(0.36, 0.145, 0.065), smoothstep(0.40, 0.62, fbm(vPlace * vec3(2.2, 0.9, 0.9) + 5.0)));
      } else if (IS(${KIND.wall})) {
        // Old paint: streaked by rain, damp at the foot, and gone in places.
        float run = fbm(vPlace * vec3(5.0, 0.55, 5.0) + 2.0), chip = fbm(vPlace * 2.6 + 11.0);
        float floor_ = vPlace.y - (${(LIGHT_AT.y - WINDOW_SIZE.y).toFixed(3)});
        base *= 0.80 + 0.35 * mottle;
        base *= 1.0 - 0.42 * smoothstep(0.42, 0.68, run) * smoothstep(0.6, 3.2, floor_);
        base = mix(base, vec3(0.30, 0.255, 0.205) * (0.8 + 0.4 * grain), 0.75 * smoothstep(0.61, 0.66, chip + 0.12 * smoothstep(1.1, 0.0, floor_)));
        base = mix(base, vec3(0.17, 0.155, 0.11), 0.7 * smoothstep(0.75, 0.05, floor_ + 0.6 * (run - 0.5)));
      } else if (IS(${KIND.stone})) {
        // Split and pitted, with pale crusts of lichen, darker where the sea reaches.
        if (uReal < 1.0) {
          vec3 q = vPlace * vec3(2.0, 2.9, 2.0);
          vec3 e = vec3(0.12, 0.0, 0.0);
        #define PITS(at) (abs(fbm(at) - 0.44) * 1.7 + 0.10 * noise3((at) * 4.0))
          float here = PITS(q);
          vec3 dent = vec3(PITS(q + e.xyy) - here, PITS(q + e.yxy) - here, PITS(q + e.yyx) - here) / 0.12;
          normal = normalize(normal - 0.34 * dent);
          base = mix(vec3(0.115, 0.10, 0.09), vec3(0.29, 0.26, 0.23), mottle * 0.7 + 0.45 * grain) * (0.80 + 0.35 * smoothstep(0.0, 0.22, here));
          // Splits running one way through it, each opening and closing along its length.
          float split = vPlace.x * 0.9 + vPlace.y * 0.55 - vPlace.z * 0.5 + 0.9 * mottle;
          float open_ = smoothstep(0.50, 0.68, noise3(vPlace * 1.3 + 17.0));
          base *= 1.0 - 0.55 * open_ * smoothstep(0.045, 0.0, abs(fract(split) - 0.5));
          base = mix(base, vec3(0.36, 0.35, 0.26), 0.6 * smoothstep(0.58, 0.70, fbm(vPlace * 3.1 + 7.0)) * smoothstep(0.5, 1.1, high) * smoothstep(0.1, 0.6, normal.y));
        }
        if (uReal > 0.0) {
          vec3 tone, lean;
          wrap(uStoneTone, uStoneBump, vPlace / 2.4, along / 2.4, down / 2.4, flat_, tone, lean);
          // Granite close to; cracks and lichen, from the cliff's picture, further off.
          vec3 old, split;
          wrap(uCliffTone, uCliffBump, vPlace / 4.6 + 0.21, along / 4.6, down / 4.6, flat_, old, split);
          tone *= mix(vec3(1.0), old, 0.62);
          base = mix(base, mix(vec3(0.150, 0.136, 0.122), vec3(0.265, 0.240, 0.213), mottle) * tone, uReal);
          normal = normalize(mix(normal, normalize(flat_ + 1.2 * lean + 1.7 * split), uReal));
        }
        wet = smoothstep(0.40, 0.10, high + 0.3 * (mottle - 0.5));
        // Beds in the stone, and dirt gathered low down.
        base *= mix(0.80, 0.90, uReal) + mix(0.34, 0.17, uReal) * noise3(vec3(vPlace.x * 0.8, vPlace.y * 6.5 + mottle * 3.0, vPlace.z * 0.8));
      } else {
        // Sun-bleached and scuffed, down to bare wood in places.
        float scuff = pictured ? 0.0 : fbm(vPlace * vec3(5.0, 9.0, 5.0) + 6.0);
        base *= 0.74 + 0.30 * mottle + 0.22 * grain;
        base = mix(base, vec3(dot(base, vec3(0.34))) * vec3(1.25, 1.08, 0.88) + 0.03, 0.28 * smoothstep(0.55, 0.66, scuff));
        wet = smoothstep(0.35, 0.05, high);
        if (IS(${KIND.bark}) && uReal > 0.0) {
          vec3 tone, lean;
          wrap(uBarkTone, uBarkBump, vStill / 1.3, along / 1.3, down / 1.3, flat_, tone, lean);
          base = mix(base, vColor * (0.85 + 0.25 * mottle) * tone, uReal);
          normal = normalize(normal + 0.9 * lean * uReal);
        }
      }
      base *= 1.0 - 0.5 * wet;
      bool leafy = IS(${KIND.leaf});
      // Rained on, things are darker, and what faces up shines.
      base *= 1.0 - (leafy ? 0.10 : 0.26) * uRain * (1.0 - wet);
      float polish = IS(${KIND.tin}) ? 0.55 : leafy ? 0.05 : 0.05 + (IS(${KIND.stone}) ? 0.26 : 0.6) * wet;
      polish += leafy || IS(${KIND.tin}) ? 0.0 : 0.20 * uRain * max(flat_.y, 0.0) * (1.0 - wet);
      gl_FragColor = vec4(lit(base, normal, flat_, look, away, open, wet, polish, leafy), 1.0);
    }`,
});

/** The lit window. There is a room behind it with real depth, so leaning lets you peer further in. */
export const createPane = (uniforms: Uniforms): ShaderMaterial => new ShaderMaterial({
  uniforms,
  side: DoubleSide,
  vertexShader: /* glsl */ `
    varying vec3 vPlace, vLooker;
    void main() {
      vPlace = position;
      vLooker = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uGlow, uTime, uDip;
    /** Someone in the room: where they stand, how far they have drawn the curtain, and whether they are there at all. */
    uniform vec3 uSomeone;
    ${HOUR}
    varying vec3 vPlace, vLooker;
    const vec3 LOW = vec3(-1.5, -1.5, -2.6), HIGH = vec3(2.6, 1.2, 0.0), LAMP = vec3(0.42, 0.62, -1.25);
    void main() {
      vec3 dir = normalize(vPlace - vLooker);
      vec3 reach = (mix(LOW, HIGH, step(0.0, dir)) - vPlace) / dir;
      float t = min(min(reach.x, reach.y), reach.z);
      vec3 p = vPlace + dir * t;
      vec3 wall = vec3(0.78, 0.56, 0.36);
      if (t == reach.y) wall = dir.y < 0.0 ? vec3(0.30, 0.17, 0.10) : vec3(0.55, 0.42, 0.30);
      else if (t == reach.x) wall = vec3(0.52, 0.40, 0.30);
      else {
        // A picture on the far wall, and a shelf.
        vec2 picture = abs(p.xy - vec2(-0.45, 0.25));
        if (picture.x < 0.26 && picture.y < 0.20) wall = mix(vec3(0.12, 0.22, 0.24), vec3(0.42, 0.20, 0.10), step(0.02, p.y - 0.2));
        if (abs(p.y + 0.95) < 0.05 && p.x < 0.9) wall = vec3(0.14, 0.08, 0.05);
      }
      vec3 to = LAMP - p;
      vec3 color = wall * vec3(1.0, 0.56, 0.23) * 2.3 / (0.45 + dot(to, to));
      vec3 lamp = LAMP - vPlace;
      float off = length(cross(dir, lamp));
      color += vec3(1.0, 0.62, 0.28) * (6.0 * smoothstep(0.085, 0.06, off) + 0.55 * exp(-off * 7.0));
      color *= 1.0 - 0.88 * uDip;
      // Whoever lives here, a dark shape against the lamp.
      vec2 q = vPlace.xy + dir.xy * (0.38 / max(-dir.z, 0.2)) - vec2(uSomeone.x, 0.0);
      float head = length((q - vec2(0.0, 0.20)) * vec2(1.16, 0.90)) - 0.145;
      float neck = length(q - vec2(0.0, clamp(q.y, -0.20, 0.10))) - 0.056;
      vec2 chest = abs(q - vec2(0.0, -0.49)) - vec2(0.17, 0.26);
      float trunk = length(max(chest, 0.0)) - 0.15;
      // Joined softly, with nothing sharp about them.
      float shape = -0.028 * log(exp(-head / 0.028) + exp(-neck / 0.028) + exp(-trunk / 0.028));
      shape = (1.0 - smoothstep(-0.012, 0.03, shape + 0.012)) * uSomeone.z;
      color *= 1.0 - 0.93 * shape;
      // Thin curtains, drawn back.
      float fold = 0.5 + 0.5 * sin(vPlace.x * 62.0 + sin(vPlace.y * 3.0 + uTime * 0.6) * 0.8);
      float drawn = smoothstep(0.26, 0.29, abs(vPlace.x + 0.02 * sin(vPlace.y * 5.0 + uTime * 0.7)) + 0.07 * vPlace.y - 0.13 * uSomeone.y * step(0.0, vPlace.x));
      color = mix(color, vec3(1.0, 0.50, 0.20) * (0.42 + 0.50 * fold) * (1.0 - 0.66 * shape) * (1.0 - 0.80 * uDip), drawn * 0.86);
      // By day the glass shows more of the sky than of the room.
      float day = 1.0 - smoothstep(0.1, 0.6, uLamp);
      color = color * (1.05 + 0.45 * uGlow) * mix(1.0, 0.62, day) + (uMid * 0.30 + uBand * 0.12) * day * (0.4 + 0.6 * smoothstep(-0.6, 0.6, vPlace.x + vPlace.y));
      gl_FragColor = vec4(color, 1.0);
    }`,
});
export const PANE = { width: WINDOW_SIZE.width, height: WINDOW_SIZE.height };

/** Stars, the lights of Lagos and a ship or two: too far off to shift as you move. */
export const createFarLights = (uniforms: Uniforms): { geometry: BufferGeometry; material: ShaderMaterial } => {
  let seed = 41;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) / 0xffffff;
  };
  const toward: number[] = [];
  const color: number[] = [];
  const style: number[] = []; // size, twinkle offset, 1 for a star
  for (let i = 0; i < 1650; i++) {
    const turn = (random() - 0.5) * Math.PI * 2;
    const h = 0.03 + 0.95 * random() ** 1.3;
    toward.push(Math.sin(turn), h * 1.2, -Math.cos(turn));
    const bright = 0.22 + 2.4 * random() ** 6;
    const warm = random();
    color.push(bright * (0.75 + 0.25 * warm), bright * 0.85, bright * (1.05 - 0.3 * warm));
    style.push(1.7 + 1.7 * Math.min(bright, 1), random() * 6.28, 1);
  }
  for (let i = 0; i < 300; i++) {
    // Thickest in the middle of the city, thinning out along the coast.
    const spread = (random() + random() + random() - 1.5) / 1.5;
    const turn = CITY_TURN + 0.03 + spread * 0.20;
    const tall = Math.exp(-((spread / 0.35) ** 2)) * random() ** 3 * 0.011;
    toward.push(Math.sin(turn), 0.0007 + tall, -Math.cos(turn));
    const bright = 0.18 + 1.1 * random() ** 3;
    const cool = random() > 0.8;
    color.push(bright, bright * (cool ? 0.86 : 0.55), bright * (cool ? 0.8 : 0.2));
    style.push(1.3 + 1.1 * random(), random() * 6.28, 0);
  }
  for (const [turn, bright] of [[-0.13, 1.3], [-0.127, 0.6], [0.025, 0.9]] as const) {
    toward.push(Math.sin(turn), 0.0016, -Math.cos(turn));
    color.push(bright, bright * 0.8, bright * 0.55);
    style.push(2, 0, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(toward), 3));
  geometry.setAttribute("aColor", new BufferAttribute(new Float32Array(color), 3));
  geometry.setAttribute("aStyle", new BufferAttribute(new Float32Array(style), 3));
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aColor, aStyle;
      uniform vec3 uEye;
      uniform float uTime, uStar, uRatio;
      varying vec3 vColor;
      void main() {
        float twinkle = 0.78 + 0.22 * sin(uTime * (1.3 + fract(aStyle.y * 7.0)) + aStyle.y);
        float out_ = aStyle.z > 0.5 ? smoothstep(0.10, 0.95, uStar + 0.30 * position.y * step(0.02, uStar)) * smoothstep(0.02, 0.25, position.y) : 0.02 + 0.98 * smoothstep(0.0, 0.6, uStar);
        vColor = aColor * twinkle * out_;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(uEye + normalize(position) * 300.0, 1.0);
        gl_Position.z = gl_Position.w * 0.99999;
        gl_PointSize = aStyle.x * uRatio;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * (1.0 - smoothstep(0.35, 1.0, r)), 1.0);
      }`,
  });
  return { geometry, material };
};

/** The window's glow from above, where the roof would hide it: the light you follow down. */
export const createFlare = (uniforms: Uniforms): { geometry: BufferGeometry; material: ShaderMaterial } => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(LIGHT_AT.toArray()), 3));
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uRatio;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = 120.0 * uRatio;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uFlare, uGlow;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float shape = exp(-r * r * 260.0) * 4.0 + exp(-r * 9.0) * 0.55 * (1.0 - smoothstep(0.5, 1.0, r));
        gl_FragColor = vec4(vec3(1.0, 0.52, 0.19) * shape * uFlare * (0.45 + 0.55 * uGlow), 1.0);
      }`,
  });
  return { geometry, material };
};
