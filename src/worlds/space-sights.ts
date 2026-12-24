import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  type Material,
  type MeshStandardMaterial,
} from "three";
import { drawn } from "../shared/drawn";
import { noise, NOISE_MAP, SUN_DIRECTION, type Clock } from "./space-look";

/** The rarer things out past the planets, and the stars behind everything. */

export type Random = () => number;

export interface Sight {
  object: Group | Mesh;
  geometries: BufferGeometry[];
  materials: Material[];
}

// ─── Stars ────────────────────────────────────────────────────────────────────

/** Roughly how often each colour of star turns up to the naked eye. */
const STAR_COLORS = [0x9db4ff, 0xbfd0ff, 0xe6ecff, 0xfff6ee, 0xffe3c2, 0xffc890].map((c) => new Color(c));

export interface StarPlace {
  position: Vector3;
  /** Share of its full brightness. */
  strength: number;
}

/**
 * Pin-sharp stars, sized in pixels. Most are barely there and a few are bright,
 * as in a real sky. With `wrap`, they slide with `shift` and come round again.
 */
export const createStars = (count: number, random: Random, place: () => StarPlace, wrap: { shift: Vector2; width: number; height: number; eyeZ: number } | null, light = { value: 1 }) => {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const color = new Color();
  for (let i = 0; i < count; i++) {
    const { position, strength } = place();
    position.toArray(positions, i * 3);
    const flux = Math.min(0.11 / Math.pow(random() + 0.012, 0.95), 9) * strength;
    sizes[i] = 1.05 + Math.min(Math.sqrt(flux) * 0.75, 2.1);
    color.copy(STAR_COLORS[Math.floor(random() * STAR_COLORS.length)]!).multiplyScalar(Math.min(flux, 2.6));
    color.toArray(colors, i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uLight: light,
      uRatio: { value: 1 },
      uShift: { value: wrap?.shift ?? new Vector2() },
      uHalf: { value: new Vector2(wrap?.width ?? 1, wrap?.height ?? 1) },
      uEyeZ: { value: wrap?.eyeZ ?? 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      uniform float uRatio, uEyeZ;
      uniform vec2 uShift, uHalf;
      varying vec3 vColor;
      void main() {
        vec3 p = position;
        ${wrap ? `
        vec2 edge = uHalf * (uEyeZ - p.z) / uEyeZ;
        p.xy = mod(p.xy - uShift + edge, 2.0 * edge) - edge;` : ""}
        vColor = aColor;
        gl_PointSize = aSize * uRatio * 1.6;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLight;
      varying vec3 vColor;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * uLight * exp(-r * r * 4.5) * (1.0 - smoothstep(0.8, 1.0, r)), 1.0);
      }`,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.onBeforeRender = () => {
    material.uniforms.uRatio!.value = drawn.ratio;
  };
  return { points, geometry, material };
};

// ─── Moons painted in code ────────────────────────────────────────────────────

const MOON_SURFACE = {
  /** Europa: old ice, veined with rusty cracks. */
  ice: /* glsl */ `
    vec3 q = vUnit * 2.2;
    vec3 bend = vec3(fbm(q), fbm(q + 4.7), fbm(q + 8.1)) - 0.45;
    float patches = fbm(vUnit * 3.1 + bend);
    vec3 ground = mix(vec3(0.38, 0.31, 0.24), vec3(0.62, 0.61, 0.59), smoothstep(0.30, 0.56, patches));
    float cracks = 0.0;
    for (int i = 0; i < 6; i++) {
      float n = float(i);
      vec3 way = normalize(vec3(sin(n * 2.4), cos(n * 1.7), sin(n * 4.1 + 1.0)));
      float line = abs(sin(dot(vUnit + bend * 0.32, way) * (5.0 + n * 2.1) + n * 1.9));
      cracks = max(cracks, (1.0 - smoothstep(0.0, 0.030 + 0.006 * n, line)) * smoothstep(0.34, 0.52, noise3(vUnit * 2.6 + n * 5.0)));
    }
    ground = mix(ground, vec3(0.33, 0.17, 0.10), cracks * 0.72);
    ground *= 0.88 + 0.26 * fbm(vUnit * 46.0);`,
  /** Io: sulphur plains, and volcanoes ringed by their own fallout. */
  sulphur: /* glsl */ `
    vec3 q = vUnit * 2.6;
    vec3 bend = vec3(fbm(q), fbm(q + 4.7), fbm(q + 8.1)) - 0.45;
    float patches = fbm(vUnit * 3.4 + bend * 1.6);
    vec3 ground = mix(vec3(0.36, 0.20, 0.06), vec3(0.58, 0.44, 0.15), smoothstep(0.26, 0.48, patches));
    ground = mix(ground, vec3(0.64, 0.58, 0.42), smoothstep(0.50, 0.70, patches));
    ground = mix(ground, vec3(0.34, 0.20, 0.10), smoothstep(0.72, 0.98, abs(vUnit.y) + bend.x * 0.4) * 0.8);
    vec3 where = vUnit * 2.7 + bend * 0.7;
    vec3 cell = floor(where);
    vec3 shove = vec3(hash31(cell), hash31(cell + 3.1), hash31(cell + 6.7)) - 0.5;
    float size = 0.25 + 1.1 * pow(hash31(cell + 11.0), 3.0);
    float ragged = (noise3(vUnit * 19.0) - 0.5) * 0.10 + (noise3(vUnit * 43.0) - 0.5) * 0.05;
    float vent = length(fract(where) - 0.5 - shove * 0.5) / size + ragged;
    float live = step(0.35, hash31(cell + 14.0));
    ground = mix(ground, vec3(0.46, 0.17, 0.06), live * smoothstep(0.30, 0.10, vent) * 0.6 * hash31(cell + 21.0));
    float crater = live * (1.0 - smoothstep(0.045, 0.08, vent));
    ground = mix(ground, vec3(0.04, 0.028, 0.02), crater * 0.9);
    lava = crater * smoothstep(0.52, 0.72, noise3(vUnit * 40.0 + uTime * 0.12)) * step(0.6, hash31(cell + 17.0));
    ground *= 0.80 + 0.42 * fbm(vUnit * 38.0);`,
  /** Enceladus: fresh snow, with blue cracks where its sea leaks out. */
  frost: /* glsl */ `
    vec3 q = vUnit * 2.4;
    vec3 bend = vec3(fbm(q), fbm(q + 4.7), fbm(q + 8.1)) - 0.45;
    vec3 ground = mix(vec3(0.50, 0.53, 0.57), vec3(0.66, 0.67, 0.68), smoothstep(0.28, 0.6, fbm(vUnit * 4.0 + bend)));
    float cracks = 0.0;
    for (int i = 0; i < 5; i++) {
      float n = float(i);
      vec3 way = normalize(vec3(sin(n * 1.9 + 0.6), 0.5 * cos(n * 2.3), sin(n * 3.7 + 2.0)));
      float line = abs(sin(dot(vUnit + bend * 0.24, way) * (6.0 + n * 2.3) + n * 2.6));
      cracks = max(cracks, (1.0 - smoothstep(0.0, 0.035, line)) * smoothstep(0.40, 0.58, noise3(vUnit * 2.2 + n * 4.0)));
    }
    ground = mix(ground, vec3(0.20, 0.36, 0.46), cracks * 0.75);
    ground *= 0.86 + 0.28 * fbm(vUnit * 40.0);`,
  /** Pluto: tan and rusty, with its pale heart of ice. */
  heart: /* glsl */ `
    vec3 q = vUnit * 2.3;
    vec3 bend = vec3(fbm(q), fbm(q + 4.7), fbm(q + 8.1)) - 0.45;
    vec3 ground = mix(vec3(0.17, 0.085, 0.05), vec3(0.50, 0.37, 0.25), smoothstep(0.30, 0.56, fbm(vUnit * 2.6 + bend)));
    ground = mix(ground, vec3(0.15, 0.07, 0.045), smoothstep(0.24, 0.10, abs(vUnit.y + 0.62 + 0.2 * bend.x)) * 0.8);
    vec2 h = vec2(vUnit.x, vUnit.y - 0.03) * 1.55 + bend.xy * 0.10;
    h.y -= 0.62 * sqrt(abs(h.x) + 0.004) - 0.16;
    float heart = smoothstep(0.76, 0.68, length(h)) * step(0.0, vUnit.z);
    ground = mix(ground, vec3(0.74, 0.68, 0.60) * (0.92 + 0.16 * fbm(vUnit * 9.0)), heart);
    ground *= 0.84 + 0.32 * fbm(vUnit * 38.0);`,
} as const;

export const paintMoon = (material: MeshStandardMaterial, kind: keyof typeof MOON_SURFACE, clock: Clock): void => {
  material.customProgramCacheKey = () => `moon-${kind}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.uniforms.uNoise = NOISE_MAP;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vUnit;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvUnit = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vUnit;\nuniform float uTime;\n${noise(4)}`)
      .replace("#include <map_fragment>", `float lava = 0.0;\n${MOON_SURFACE[kind]}\ndiffuseColor.rgb *= ground;`)
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vec3(1.6, 0.42, 0.06) * lava;");
  };
};

// ─── Black hole ───────────────────────────────────────────────────────────────

/** The radius of the ball it is drawn in, in black hole radii. */
export const DISC_EDGE = 9;
const STREAKS = 8;

/** Something being torn apart as it circles in. */
export interface Streak {
  taken: boolean;
  /** Angle round the disc, distance from the middle, length in radians, brightness. */
  shape: Vector4;
}

/**
 * A black hole and its disc of hot gas. Light is followed step by step as
 * gravity bends it, which is what lifts the far side of the disc into view over
 * the top. It lives inside a ball, so turning the ball turns the disc.
 */
export const createBlackHole = (sphere: SphereGeometry, clock: Clock): Sight & { streaks: Streak[]; flare: { value: number } } => {
  const streaks = Array.from({ length: STREAKS }, (): Streak => ({ taken: false, shape: new Vector4(0, 0, 1, 0) }));
  const flare = { value: 0 };
  const material = new ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    uniforms: { uTime: clock, uNoise: NOISE_MAP, uFlare: flare, uStreaks: { value: streaks.map((s) => s.shape) } },
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      varying vec3 vEye;
      void main() {
        vLocal = position;
        vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uFlare;
      uniform vec4 uStreaks[${STREAKS}];
      varying vec3 vLocal;
      varying vec3 vEye;
      ${noise(4)}
      const float EDGE = ${DISC_EDGE.toFixed(1)};
      const float INNER = 2.7;
      const float OUTER = 8.4;

      float swirl(float r, float angle, float age) {
        float a = angle + age * 5.2 * pow(r, -1.5);
        vec3 p = vec3(cos(a) * 2.3, sin(a) * 2.3, r * 2.6);
        return fbm(p) * 0.6 + fbm(vec3(cos(a) * 4.0, sin(a) * 4.0, r * 9.0) + 7.0) * 0.55;
      }

      vec4 gas(vec3 p, vec3 ray) {
        float r = length(p.xz);
        float angle = atan(p.z, p.x);
        // Gas coming towards you looks brighter than gas going away.
        vec3 flow = normalize(vec3(p.z, 0.0, -p.x)) * 0.62 * sqrt(INNER / max(r, INNER));
        float beam = pow(1.0 / (1.0 + dot(flow, ray)), 3.0);
        beam /= 1.0 + beam * 0.11; // or its glare would fill the dark middle

        // Whatever fell in, drawn out behind itself.
        vec3 torn = vec3(0.0);
        for (int i = 0; i < ${STREAKS}; i++) {
          vec4 s = uStreaks[i];
          if (s.w <= 0.0) continue;
          float behind = mod(angle - s.x + 0.35, 6.2832) - 0.35;
          float across = (r - s.y - max(behind, 0.0) * 0.22) / (0.10 + 0.035 * s.y);
          float shape = exp(-across * across) * smoothstep(-0.34, 0.25, behind) * exp(-max(behind, 0.0) * 1.6 / s.z);
          torn += mix(vec3(1.0, 0.80, 0.58), vec3(1.0, 0.36, 0.08), smoothstep(2.5, 8.5, r)) * shape * s.w * (0.8 + 2.2 / r);
        }
        torn *= 1.0 - smoothstep(8.0, 8.9, r);
        float glow = min(torn.r, 1.0);
        torn *= 0.6 + 0.6 * beam;
        if (r < INNER || r > OUTER) return vec4(torn, glow * 0.9);
        // Inner gas laps outer gas; two ages in turn keep it from winding up tight.
        float beat = uTime * 0.045;
        float old = fract(beat), young = fract(beat + 0.5);
        float streaks = mix(swirl(r, angle, old * 22.0), swirl(r, angle, young * 22.0 + 40.0), abs(old * 2.0 - 1.0));
        float body = smoothstep(INNER, INNER + 0.5, r) * (1.0 - smoothstep(4.2, OUTER, r));
        float density = body * smoothstep(0.30, 0.78, streaks);
        float heat = pow(INNER / r, 1.5);
        vec3 color = mix(vec3(0.75, 0.15, 0.025), vec3(1.0, 0.62, 0.30), smoothstep(0.12, 0.65, heat));
        color = mix(color, vec3(1.0, 0.90, 0.78), smoothstep(0.6, 1.0, heat));
        // A meal lights up the inside of the disc first.
        float fed = 1.0 + uFlare * (0.35 + 1.1 * heat);
        return vec4(color * density * (0.10 + 0.42 * heat) * beam * fed + torn, clamp(max(density * 1.25, glow), 0.0, 0.94));
      }

      void main() {
        vec3 ray = normalize(vLocal - vEye);
        vec3 p = vLocal * EDGE;
        vec3 spin = cross(p, ray);
        float h2 = dot(spin, spin);
        vec3 light = vec3(0.0);
        float through = 1.0;
        bool caught = false;
        for (int i = 0; i < 110; i++) {
          float r = length(p);
          if (r < 1.0) { caught = true; break; }
          if (r > EDGE * 1.02 || through < 0.03) break;
          float dt = clamp((r - 0.9) * 0.16, 0.035, 0.7);
          vec3 last = p;
          ray += -1.5 * h2 * p / pow(r, 5.0) * dt;
          p += ray * dt;
          if (last.y * p.y < 0.0) {
            vec4 found = gas(mix(last, p, last.y / (last.y - p.y)), normalize(ray));
            light += through * found.rgb;
            through *= 1.0 - found.a;
          }
        }
        gl_FragColor = vec4(light, caught ? 1.0 : 1.0 - through);
      }`,
  });
  return { object: new Mesh(sphere, material), geometries: [], materials: [material], streaks, flare };
};

// ─── Galaxy ───────────────────────────────────────────────────────────────────

export const createGalaxy = (random: Random, clock: Clock, light = { value: 1 }): Sight => {
  const object = new Group();
  const discGeometry = new CircleGeometry(1, 96);
  const disc = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: { uTime: clock, uNoise: NOISE_MAP },
    vertexShader:
      "varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vAt;
      ${noise(5)}
      void main() {
        float r = length(vAt);
        float turn = uTime * 0.012;
        vec2 at = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * vAt;
        float cloud = fbm(vec3(at * 7.0, 1.0));
        float fine = fbm(vec3(at * 23.0, 4.0));
        float wind = atan(at.y, at.x) * 2.0 - log(r + 0.03) * 6.4 + (cloud - 0.45) * 2.2;
        float arm = pow(0.5 + 0.5 * cos(wind), 2.2);
        float lane = pow(0.5 + 0.5 * cos(wind + 0.95), 7.0) * smoothstep(0.08, 0.2, r);
        float falls = exp(-r * 3.6) * (1.0 - smoothstep(0.55, 1.0, r));
        vec3 color = mix(vec3(1.0, 0.78, 0.52), vec3(0.50, 0.66, 1.0), smoothstep(0.06, 0.45, r));
        vec3 light = color * falls * (0.10 + 1.25 * arm * (0.35 + 1.1 * fine));
        light += vec3(0.95, 0.25, 0.35) * arm * falls * smoothstep(0.56, 0.70, fbm(vec3(at * 16.0, 9.0))) * 1.3;
        light *= 1.0 - 0.8 * lane * smoothstep(0.3, 0.6, fine + 0.12);
        light += vec3(1.0, 0.80, 0.55) * (0.85 * exp(-r * 17.0) + 0.7 * exp(-r * r * 900.0));
        gl_FragColor = vec4(light * 0.8, 1.0);
      }`,
  });
  object.add(new Mesh(discGeometry, disc));

  // Its brighter stars, thick in the middle and thin at the rim.
  const place = (): StarPlace => {
    const r = Math.min(0.03 + Math.pow(random(), 1.5) * 0.92, 0.95);
    const arm = random() < 0.75 ? Math.floor(random() * 2) * Math.PI + (random() + random() - 1) * 0.6 : random() * 6.283;
    const angle = Math.log(r + 0.03) * 3.2 + arm;
    const thick = (random() + random() - 1) * (0.012 + 0.07 * Math.exp(-r * 9));
    return { position: new Vector3(Math.cos(angle) * r, Math.sin(angle) * r, thick), strength: 0.5 * (1 - r * 0.6) };
  };
  const stars = createStars(5000, random, place, null, light);
  const turn = stars.points;
  const align = turn.onBeforeRender;
  turn.onBeforeRender = (...args) => {
    align.apply(turn, args);
    turn.rotation.z = clock.value * 0.012;
  };
  object.add(turn);
  return { object, geometries: [discGeometry, stars.geometry], materials: [disc, stars.material] };
};

// ─── Comet ────────────────────────────────────────────────────────────────────

/** The tails always point away from the Sun, whichever way the comet itself turns. */
export const createComet = (nucleus: Mesh, sphere: SphereGeometry, clock: Clock): Sight => {
  const object = new Group();
  const length = 17;
  const geometry = new PlaneGeometry(length, length * 0.62);
  geometry.translate(length / 2 - 0.8, 0, 0);
  const tail = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: { uTime: clock, uNoise: NOISE_MAP },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      ${noise(4)}
      void main() {
        float x = max(vUv.x * 1.078 - 0.078, 0.0);
        float y = (vUv.y - 0.5) * 2.0;
        float fade = pow(1.0 - x, 2.0) * smoothstep(0.0, 0.08, vUv.x);
        // Dust lags behind in a broad curve.
        float bow = y + x * x * 0.52 + 0.02;
        float dustWidth = 0.085 + x * 0.42;
        float grain = fbm(vec3(x * 4.0 - uTime * 0.10, bow / dustWidth * 3.2, uTime * 0.03));
        float dust = exp(-pow(bow / dustWidth, 2.0) * 2.6) * (0.35 + 1.1 * grain);
        // Gas is blown straight back by the solar wind, in thin ropes.
        float ropeWidth = 0.032 + x * 0.10;
        float sway = (fbm(vec3(x * 3.0 - uTime * 0.35, 2.0, 0.0)) - 0.45) * 0.12 * x;
        float rope = (y - x * 0.13 + sway) / ropeWidth;
        float strands = 0.35 + 1.3 * pow(fbm(vec3(x * 5.0 - uTime * 0.55, rope * 3.0, 5.0)), 1.6);
        float gas = exp(-rope * rope * 1.7) * strands;
        vec3 light = vec3(0.95, 0.80, 0.60) * dust * 0.6 + vec3(0.25, 0.52, 1.0) * gas * 0.95;
        gl_FragColor = vec4(light * fade * (1.0 - smoothstep(0.85, 1.0, abs(y))), 1.0);
      }`,
  });
  const tails = new Mesh(geometry, tail);
  tails.rotation.z = Math.atan2(-SUN_DIRECTION.y, -SUN_DIRECTION.x);

  const haze = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: BackSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vToEye;
      void main() {
        vNormalView = normalize(normalMatrix * normal);
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vToEye = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vToEye;
      void main() {
        float middle = abs(dot(normalize(vNormalView), normalize(vToEye)));
        gl_FragColor = vec4(vec3(0.55, 0.74, 0.74) * (pow(middle, 16.0) * 0.55 + pow(middle, 5.0) * 0.12 + middle * middle * 0.02), 1.0);
      }`,
  });
  const coma = new Mesh(sphere, haze);
  coma.scale.setScalar(3.6);
  object.add(nucleus, coma, tails);
  return { object, geometries: [geometry], materials: [tail, haze] };
};

// ─── Shooting stars ───────────────────────────────────────────────────────────

/** Now and then, one thin streak a long way off. */
export const createMeteors = () => {
  const geometry = new PlaneGeometry(1, 1);
  geometry.translate(-0.5, 0, 0);
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uGlow: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform float uGlow;
      varying vec2 vUv;
      void main() {
        float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
        gl_FragColor = vec4(vec3(0.85, 0.93, 1.0) * pow(vUv.x, 3.0) * across * across * uGlow, 1.0);
      }`,
  });
  const object = new Mesh(geometry, material);
  object.visible = false;
  let wait = 6;
  let age = 0;
  let life = 1;
  let speed = 0;
  return {
    object,
    geometry,
    material,
    update(dt: number): void {
      if (!object.visible) {
        wait -= dt;
        if (wait > 0) return;
        const angle = -0.35 - Math.random() * 0.5;
        object.visible = true;
        object.position.set(-45 + Math.random() * 60, 8 + Math.random() * 20, -150);
        object.rotation.z = Math.random() < 0.5 ? angle : Math.PI - angle;
        object.scale.set(9 + Math.random() * 9, 0.22, 1);
        speed = 55 + Math.random() * 45;
        life = 0.7 + Math.random() * 0.5;
        age = 0;
      }
      age += dt;
      object.position.x += Math.cos(object.rotation.z) * speed * dt;
      object.position.y += Math.sin(object.rotation.z) * speed * dt;
      material.uniforms.uGlow!.value = Math.sin(Math.min(age / life, 1) * Math.PI) * 1.5;
      if (age >= life) {
        object.visible = false;
        wait = 12 + Math.random() * 20;
      }
    },
  };
};
