import { ShaderMaterial, Vector3 } from "three";
import { drawn } from "../shared/drawn";
import { smooth } from "../shared/math";
import { NOISE_MAP, noise } from "./space-look";

/** The curtain fills the glass here, so the island can be swapped for the room unseen. */
export const DRAWN_AT = 0.54;

/** A curtain blown across the glass from the right, and on past you. Laid over the finished scene. */
export const createCurtainGlass = () => {
  const uniforms = {
    tScene: { value: null }, uNoise: NOISE_MAP, uTime: { value: 0 }, uAspect: { value: 1 },
    /** Its two edges, across the screen from 0 to 1. */
    uFrom: { value: 2 }, uTo: { value: 3 },
    /** How far past you it has blown, and how hard. */
    uPast: { value: 0 }, uGust: { value: 0 },
    /** What shines through it, and what falls on it. */
    uThrough: { value: new Vector3() }, uOn: { value: new Vector3() },
  };
  const material = new ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform float uTime, uAspect, uFrom, uTo, uPast, uGust;
      uniform vec3 uThrough, uOn;
      varying vec2 vUv;
      ${noise(3)}
      /** How far the cloth stands out towards you: hanging folds, pulled about by the wind. */
      float folds(vec2 p) {
        float sway = fbm(vec3(p.x * 0.9, p.y * 0.8 - uTime * 0.5, uTime * 0.45));
        float x = p.x * 11.0 + sway * 7.0 + 0.8 * p.y * p.x;
        float deep = 0.5 + 0.5 * sin(x);
        return deep * deep * (3.0 - 2.0 * deep) * 0.7 + 0.22 * sin(x * 2.3 + 1.7 + 2.0 * sway) + 1.4 * sway * uGust;
      }
      void main() {
        vec2 at = vec2(vUv.x * uAspect, vUv.y);
        vec3 scene = texture2D(tScene, vUv).rgb;
        // The edges billow, more at the bottom where nothing holds them.
        float loose = 1.0 - 0.65 * vUv.y;
        float wave = 0.10 * sin(vUv.y * 4.2 + uTime * 3.1) + 0.05 * sin(vUv.y * 9.0 - uTime * 4.7) + 0.26 * (fbm(vec3(vUv.y * 1.6, uTime * 0.8, 3.0)) - 0.47);
        float from = uFrom + wave * loose - 0.10 * loose, to = uTo + wave * loose * 0.9 + 0.06 * loose;
        float inside = min(vUv.x - from, to - vUv.x) * uAspect;
        float cover = smoothstep(0.0, 0.006, inside);
        // It throws a soft shadow on what is behind it.
        scene *= 1.0 - 0.45 * smoothstep(-0.16, 0.0, inside) * (1.0 - cover);
        if (cover <= 0.0) { gl_FragColor = vec4(scene, 1.0); return; }
        // The cloth goes with its leading edge, and gets nearer as it goes by.
        vec2 p = vec2((vUv.x - from) * uAspect, vUv.y - 0.5) / (1.0 + 0.9 * uPast);
        float e = 0.004;
        float h = folds(p);
        vec2 slope = vec2(folds(p + vec2(e, 0.0)) - h, folds(p + vec2(0.0, e)) - h) / e * 0.15;
        vec3 n = normalize(vec3(-slope, 1.0));
        // Woven, a little unevenly, with two dyed bands by the hem and small dyed rings scattered over it.
        float weave = 0.93 + 0.07 * sin(p.x * 900.0) * sin(p.y * 900.0) * clamp(1.6 - 900.0 * fwidth(p.x) * 0.5, 0.0, 1.0);
        float slub = 0.88 + 0.24 * noise3(vec3(p.x * 9.0, p.y * 130.0, 2.0));
        vec3 dye = vec3(0.90, 0.80, 0.64);
        vec3 indigo = vec3(0.10, 0.17, 0.42);
        float aa = max(fwidth(p.x), 0.0005) * 1.5;
        float band = max(smoothstep(0.022 + aa, 0.022, abs(p.x - 0.13)), smoothstep(0.006 + aa, 0.006, abs(p.x - 0.175)));
        vec2 cell = vec2(p.x - 0.30, p.y) / 0.19;
        cell.y += 0.5 * mod(floor(cell.x), 2.0);
        float ring = length(fract(cell) - 0.5);
        float soft = aa / 0.19 + 0.02;
        float dyed = max(band, step(0.0, p.x - 0.30) * max(smoothstep(0.035 + soft, 0.035, abs(ring - 0.21)), smoothstep(0.07 + soft, 0.07, ring)));
        dye = mix(dye, indigo, dyed * 0.80 * (0.75 + 0.25 * slub));
        // Thin where one layer hangs, dim where the folds double up.
        float thick = 0.5 + 0.5 * clamp(length(slope) * 0.75, 0.0, 1.0);
        float glow = 0.55 + 0.75 * fbm(vec3(at * 0.8, uTime * 0.2 + 5.0));
        float side = clamp(dot(n, normalize(vec3(-0.55, 0.35, 0.75))), 0.0, 1.0);
        vec3 cloth = dye * weave * slub * (uThrough * glow * mix(1.25, 0.30, thick) + uOn * (0.25 + 0.85 * side) * (0.55 + 0.45 * smoothstep(-0.3, 0.8, h))) * mix(0.50, 1.18, smoothstep(0.0, 1.25, h));
        // The hem, turned over and sewn.
        float hem = smoothstep(0.024, 0.020, inside);
        cloth *= 1.0 - 0.28 * hem - 0.25 * smoothstep(0.003, 0.0, abs(inside - 0.022));
        gl_FragColor = vec4(mix(scene, max(cloth, vec3(0.0)), cover), 1.0);
      }`,
  });
  return {
    material,
    uniforms,
    /** False when none of it is on the glass. */
    update(dt: number, way: number, speed: number): boolean {
      uniforms.uTime.value += dt;
      uniforms.uAspect.value = drawn.width / Math.max(drawn.height, 1);
      // Room for the billowing at both ends.
      uniforms.uFrom.value = 1.45 - 1.95 * smooth(0.30, DRAWN_AT - 0.03, way);
      uniforms.uTo.value = 1.5 - 2.0 * smooth(DRAWN_AT + 0.03, 0.82, way);
      uniforms.uPast.value = smooth(0.32, 0.84, way);
      uniforms.uGust.value = 0.35 + 0.65 * Math.min(Math.abs(speed), 1);
      return way > 0.30 && way < 0.82;
    },
    dispose(): void {
      material.dispose();
    },
  };
};
