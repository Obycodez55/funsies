import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, HalfFloatType, LinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  PlaneGeometry, Points, ShaderMaterial, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { IS_TOUCH } from "../shared/device";
import { drawn } from "../shared/drawn";
import { noise } from "./space-look";

/** The surface, overhead. The sea's own space is in centimetres, with the glass at z = 0 and your eyes 60 behind it. */
export const TOP = 22;
/** The jetty's lamp and the fire on the beach, over the surface: where their light comes down through it. */
export const LAMP_OVER = [29, TOP + 3, -93] as const;
const FIRE_OVER = [45, -168] as const;
export type Uniforms = Record<string, { value: unknown }>;

/** See-through things add their own light and hide only part of what is behind. */
export const CLEAR = { transparent: true, depthWrite: false, premultipliedAlpha: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;

/** The colour of the water whichever way you look, and what it does to anything seen through it. */
export const WATER = /* glsl */ `
  uniform vec3 uHigh, uMid, uLow, uBeam, uSky, uSunIn;
  uniform float uNight, uTime;
  uniform sampler2D uWaves;
  const float TOP = ${TOP.toFixed(1)};
  /** Like normalize, but safe when a fold is so exactly edge-on that it faces nowhere. */
  vec3 unit(vec3 v) {
    float l = dot(v, v);
    return l > 1e-14 ? v * inversesqrt(l) : vec3(0.0, 0.0, 1.0);
  }
  vec3 water(vec3 d) {
    vec3 c = mix(uMid, uHigh, smoothstep(-0.02, 0.62, d.y));
    c = mix(c, uLow, smoothstep(0.03, -0.42, d.y));
    // Brightest towards the patch of surface the light comes through.
    float near = max(dot(d, normalize(vec3(-0.20, 0.42, -1.0))), 0.0);
    return c + uBeam * (0.022 * pow(near, 12.0) + 0.05 * pow(near, 60.0));
  }
  /** Red goes first, then green. wet is how much water you look through. */
  vec3 seen(vec3 color, vec3 d, float wet) {
    // The thinnest triangles overshoot their own edges, even to less than no water at all.
    vec3 clear = exp(-max(wet, 0.0) * vec3(0.021, 0.0098, 0.0082));
    return color * clear + water(d) * (1.0 - clear);
  }
  /** Where the waves gather the light: the same shafts wherever you ask. */
  float shaft(vec3 p) {
    vec2 q = p.xz + uSunIn.xz / uSunIn.y * (TOP - p.y);
    float a = texture2D(uWaves, q / 64.0 + uTime * vec2(0.0065, 0.004)).b;
    float b = texture2D(uWaves, q.yx / 41.0 - uTime * vec2(0.005, 0.0075)).b;
    float s = smoothstep(0.98, 1.44, a + b);
    return s * s;
  }
  /** The bright net it draws on whatever it reaches. */
  float net(vec3 p) {
    vec2 q = p.xz + uSunIn.xz / uSunIn.y * (TOP - p.y);
    float n = texture2D(uWaves, q / 13.0 + uTime * vec2(0.019, 0.012)).b + texture2D(uWaves, q.yx / 9.7 - uTime * vec2(0.015, 0.021)).b;
    return pow(1.0 - min(abs(n - 1.0) * 2.2, 1.0), 4.0);
  }`;

/** For the vertex shader of anything in the water: how far you look through it. Needs uEye. */
export const WET = /* glsl */ `
  uniform vec3 uEye;
  float wetTo(vec3 p, vec4 world) {
    // Your side of the glass is air.
    return length(p - uEye) * clamp(-world.z / max(cameraPosition.z - world.z, 0.01), 0.0, 1.0);
  }`;

/** Open water, and the surface seen from underneath. */
export const createOpenWater = (uniforms: Uniforms, vertexShader: string): ShaderMaterial => new ShaderMaterial({
  uniforms, depthTest: false, depthWrite: false, vertexShader,
  fragmentShader: /* glsl */ `
    uniform vec3 uEye;
    varying vec3 vRay;
    ${WATER}
    ${noise(3)}
    void main() {
      vec3 dir = normalize(vRay);
      vec3 color = water(dir);
      // Great soft differences in the water, or it would be as flat as paint.
      color *= 0.86 + 0.28 * fbm(vec3(dir.xy * 3.0, uTime * 0.02));
      float up = max(dir.y, 0.004);
      float far = (TOP - uEye.y) / up;
      vec2 p = uEye.xz + dir.xz * far;
      vec2 slope = (texture2D(uWaves, p / 93.0 + uTime * vec2(0.004, 0.011)).xy - 0.5) * 0.62
        + (texture2D(uWaves, p.yx / 37.0 + uTime * vec2(-0.013, 0.017)).xy - 0.5) * 0.58
        + (texture2D(uWaves, p / 14.0 + uTime * vec2(0.030, 0.021)).xy - 0.5) * 0.36;
      if (dir.y > 0.004) {
        vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
        float lean = dot(dir, n);
        float out2 = 1.77 * (1.0 - lean * lean);
        // Steeply enough you see the sky through it; otherwise it is a mirror over the deep.
        vec3 mirror = mix(uMid, uHigh, 0.10 + 1.15 * clamp(slope.y * 1.3 + 0.35, 0.0, 1.0));
        float open = 1.0 - smoothstep(0.72, 1.10, out2);
        vec3 sky = uSky + uBeam * 7.0 * pow(max(dot(normalize(dir + vec3(slope.x, 0.0, slope.y) * 0.9), uSunIn), 0.0), 34.0);
        vec3 top = mix(mirror, sky, open);
        float tip = clamp(0.5 + slope.y * 1.5 + slope.x * 0.7, 0.0, 1.0);
        top += uSky * 0.42 * pow(tip, 9.0);
        // The sun, broken up by the waves into a pool of moving light.
        vec2 pool = (p - vec2(-17.0, -100.0) + slope * 46.0) / vec2(17.0, 36.0);
        float sun = exp(-dot(pool, pool));
        top += (uSky + uBeam) * (sun * 0.14 + 2.2 * sun * pow(tip, 5.0) + 1.5 * exp(-dot(pool, pool) * 9.0));
        // After dark, the lamp on the jetty and the fire on the beach, spilling over the waves.
        vec2 lamp = (p - vec2(${LAMP_OVER[0].toFixed(1)}, ${LAMP_OVER[2].toFixed(1)}) + slope * 34.0) / vec2(6.5, 21.0);
        vec2 fire = (p - vec2(${FIRE_OVER[0].toFixed(1)}, ${FIRE_OVER[1].toFixed(1)}) + slope * 42.0) / vec2(9.0, 34.0);
        float burn = 0.82 + 0.10 * sin(uTime * 7.3) + 0.08 * sin(uTime * 12.7 + 1.0);
        top += uNight * (0.35 + 1.5 * tip * tip) * (vec3(2.3, 1.25, 0.42) * exp(-dot(lamp, lamp)) + vec3(1.9, 0.62, 0.13) * burn * exp(-dot(fire, fire)));
        float reach = exp(-max(far - 60.0, 0.0) * 0.0056);
        color = mix(color, top, reach * smoothstep(0.004, 0.06, dir.y));
      }
      gl_FragColor = vec4(color, 1.0);
    }`,
});

const SHRINK = 4;
/** Shafts of light hanging in the water. Soft, so a small picture of them will do. */
export const createBeams = (uniforms: Uniforms, vertexShader: string) => {
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  const march = new ShaderMaterial({
    uniforms: { ...uniforms, uGlassAt: { value: 60 } }, depthTest: false, depthWrite: false, vertexShader,
    fragmentShader: /* glsl */ `
      uniform vec3 uEye;
      uniform float uGlassAt;
      varying vec3 vRay;
      ${WATER}
      void main() {
        vec3 dir = normalize(vRay);
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float t = uGlassAt / max(-normalize(vRay).z, 0.3), start = t, stride = 4.2;
        t += stride * jitter;
        float sum = 0.0;
        for (int i = 0; i < ${IS_TOUCH ? 9 : 15}; i++) {
          vec3 p = uEye + dir * t;
          if (p.y < TOP) sum += shaft(p) * exp(-(TOP - p.y) * 0.030 - (t - start) * 0.010) * stride;
          t += stride;
          stride *= ${IS_TOUCH ? "1.24" : "1.12"};
        }
        // Clear shafts with clean water between them, not a haze.
        sum = pow(sum * 0.105, 1.7) * 5.2;
        gl_FragColor = vec4(uBeam * sum * 0.0115 * (0.25 + 1.6 * pow(max(dot(dir, normalize(vec3(-0.20, 0.34, -1.0))), 0.0), 14.0)), 0.0);
      }`,
  });
  const quad = new FullScreenQuad(march);
  const mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    ...CLEAR, depthTest: false, uniforms: { uBeams: { value: target.texture } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform sampler2D uBeams;
      varying vec2 vUv;
      void main() {
        // Even over a block of the little picture, which hides how few steps it took.
        vec2 one = 1.0 / vec2(textureSize(uBeams, 0));
        vec3 sum = vec3(0.0);
        for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) sum += texture2D(uBeams, vUv + one * 1.9 * (vec2(float(i), float(j)) - 1.0)).rgb;
        sum /= 9.0;
        gl_FragColor = vec4(sum, 0.0);
      }`,
  }));
  mesh.frustumCulled = false;
  return {
    mesh,
    quad: march,
    draw(renderer: WebGLRenderer, glass: number): void {
      const [w, h] = [Math.ceil(drawn.width / SHRINK), Math.ceil(drawn.height / SHRINK)];
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      march.uniforms.uGlassAt!.value = glass;
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      quad.render(renderer);
      renderer.setRenderTarget(before);
    },
    dispose(): void {
      quad.dispose();
      march.dispose();
      target.dispose();
      mesh.geometry.dispose();
      (mesh.material as ShaderMaterial).dispose();
    },
  };
};

/** How many places a hand has just been are remembered, for the light it leaves. */
export const STIRS = 10;
export const createStirs = () => Array.from({ length: STIRS }, () => new Vector4(0, 0, 0, 0));

/** Specks drifting everywhere. By night the ones you disturb light up. */
export const createSnow = (uniforms: Uniforms): Points => {
  const count = IS_TOUCH ? 700 : 1700;
  const at = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) at[i] = Math.random();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("aAt", new BufferAttribute(at, 4));
  const points = new Points(geometry, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aAt;
      uniform float uTime, uRatio, uNight, uTall;
      uniform vec3 uHigh, uBeam;
      uniform vec4 uStirs[${STIRS}];
      varying vec3 vColor;
      varying float vSoft;
      ${WET}
      void main() {
        // Most of them near, where you can see them pass one another.
        float deep = aAt.z * aAt.z;
        vec3 box = vec3(34.0 + 70.0 * deep, 24.0 + 40.0 * deep, 1.0);
        vec3 p = vec3(aAt.x, aAt.y, 0.0) + vec3(0.0016 * sin(aAt.w * 40.0), -0.0022 - 0.002 * aAt.w, 0.0) * uTime;
        p = (fract(p) - 0.5) * box;
        p.z = 7.0 - 95.0 * deep;
        p += vec3(sin(uTime * 0.23 + aAt.w * 30.0), sin(uTime * 0.19 + aAt.x * 40.0), 0.0) * 0.7;
        float woken = 0.0;
        for (int i = 0; i < ${STIRS}; i++) {
          vec3 off = p - uStirs[i].xyz;
          float near = exp(-dot(off, off) * 0.11) * uStirs[i].w;
          woken = max(woken, near);
          p += off * near * 0.16;
        }
        vec4 world = modelMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * viewMatrix * world;
        float size = mix(0.045, 0.13, aAt.w * aAt.w);
        float close = smoothstep(-1.0, 6.0, p.z);
        // Too close to be sharp.
        size *= 1.0 + 2.6 * close + woken * 1.4;
        gl_PointSize = clamp(size * length(modelMatrix[0].xyz) * projectionMatrix[1][1] * uTall * 0.5 / gl_Position.w * 1.5, 1.4 * uRatio, 26.0 * uRatio);
        float twinkle = 0.55 + 0.45 * sin(uTime * (0.6 + aAt.x) + aAt.w * 60.0);
        vec3 lit = (uHigh * 0.55 + uBeam * 0.16) * (0.35 + 0.65 * aAt.w);
        vColor = lit * exp(-wetTo(p, world) * 0.02) * mix(0.75, 0.16, close);
        vColor += vec3(0.05, 0.55, 0.75) * uNight * twinkle * step(0.72, aAt.x) * 0.55 * (1.0 - close);
        vColor += mix(vec3(0.5, 0.6, 0.6) * 0.5, vec3(0.10, 1.25, 1.35) * 1.5, uNight) * woken * woken;
        vSoft = 0.25 + 0.75 * close;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vSoft;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * smoothstep(1.0, 1.0 - max(vSoft, 0.35), r), 1.0);
      }`,
  }));
  points.frustumCulled = false;
  return points;
};
