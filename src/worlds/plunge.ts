import { ShaderMaterial, Vector2, Vector3 } from "three";
import { drawn } from "../shared/drawn";
import { smooth } from "../shared/math";
import { NOISE_MAP, noise } from "./space-look";

/** Bubbles hide everything here, so the island can be swapped for the sea unseen. */
export const UNDER_AT = 0.42;

/** The water climbing the glass, the rush of bubbles, and what runs off it afterwards. Laid over the finished scene. */
export const createPlunge = () => {
  const uniforms = {
    tScene: { value: null }, uNoise: NOISE_MAP, uTime: { value: 0 }, uAspect: { value: 1 }, uDot: { value: new Vector2(1, 1) },
    /** Where the water meets the glass: 0 at the bottom of the screen, 1 at the top. */
    uLine: { value: 0 },
    /** Which side of it you are drawn from: 1 once the sea has taken over. */
    uUnder: { value: 0 },
    uFroth: { value: 0 }, uCover: { value: 0 }, uWet: { value: 0 }, uRush: { value: 0 },
    uHigh: { value: new Vector3() }, uMid: { value: new Vector3() }, uFoam: { value: new Vector3() }, uNight: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform float uTime, uAspect, uLine, uUnder, uFroth, uCover, uWet, uRush, uNight;
      uniform vec3 uHigh, uMid, uFoam;
      varying vec2 vUv;
      ${noise(4)}
      vec4 random4(vec2 p) {
        vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
        q += dot(q, q.wzxy + 33.33);
        return fract((q.xxyz + q.yzzw) * q.zywx);
      }
      /** One sheet of bubbles going by. Gives how it bends the view, its bright edge, and its glint. */
      vec4 bubbles(vec2 p, float cell, float speed, float seed, float amount) {
        p.y -= uTime * speed;
        p.x += 0.12 * cell * sin(p.y / cell * 1.3 + seed);
        vec2 id = floor(p / cell);
        vec4 h = random4(id + seed * 17.0);
        if (h.x > amount) return vec4(0.0);
        float r = mix(0.07, 0.35, h.y * h.y * h.y);
        vec2 f = p / cell - id - 0.5 - (h.zw - 0.5) * (1.0 - 2.7 * r);
        // Never perfectly round on the way up.
        float wobble = sin(uTime * 9.0 + h.z * 40.0), big = smoothstep(0.012, 0.045, r * cell);
        f *= vec2(1.0 + 0.08 * wobble - 0.20 * big, 1.0 - 0.08 * wobble + 0.22 * big);
        // The big ones are domed on top and torn underneath.
        f.y += big * 0.28 * f.x * f.x / r + big * 0.06 * r * sin(f.x / r * 7.0 + uTime * 11.0 + h.w * 20.0);
        float d = length(f) / r;
        if (d > 1.05) return vec4(0.0);
        float edge = pow(smoothstep(0.45, 0.98, d), 2.2) * (1.0 - smoothstep(0.98, 1.05, d)) * (0.30 + 0.70 * smoothstep(-0.9, 0.8, f.y / r));
        float glint = smoothstep(0.30, 0.05, length(f / r - vec2(-0.36, 0.42))) + 0.4 * smoothstep(0.22, 0.05, length(f / r - vec2(0.34, -0.44)));
        return vec4(-f * cell * 0.9 * smoothstep(1.0, 0.7, d), edge, glint);
      }
      void main() {
        vec2 at = vec2(vUv.x * uAspect, vUv.y);
        // The surface against the glass, never flat.
        float slosh = 0.020 * sin(at.x * 5.0 + uTime * 5.1) + 0.013 * sin(at.x * 11.0 - uTime * 7.3) + 0.030 * (fbm(vec3(at.x * 2.2, uTime * 1.5, 1.0)) - 0.5);
        float line = uLine + slosh * (0.4 + uRush);
        float below = line - vUv.y;
        float wet = max(smoothstep(-0.0015, 0.0015, below), uUnder);
        vec2 uv = vUv;
        // Just after you come up, water still runs down the glass.
        if (uWet > 0.002) {
          float sheet = fbm(vec3(at.x * 6.0, at.y * 1.8 + uTime * 0.9, uTime * 0.25)) - 0.47;
          uv.x += sheet * 0.11 * uWet * (1.0 - wet);
          uv.y += (fbm(vec3(at.x * 9.0, at.y * 2.6 + uTime * 1.4, 7.0)) - 0.47) * 0.10 * uWet * (1.0 - wet);
          vec2 cell = vec2(0.032, 0.085);
          vec2 q = at / cell;
          float run = random4(vec2(floor(q.x), 3.0)).x;
          q.y += uTime * (0.4 + 2.6 * run * run);
          vec4 h = random4(floor(q));
          vec2 f = fract(q) - 0.5 - (h.xy - 0.5) * 0.5;
          float d = length(f * vec2(1.0, 0.62)) / (0.10 + 0.22 * h.z);
          if (h.w < 0.55 * uWet && d < 1.0) uv += f * cell * vec2(1.0 / uAspect, 1.0) * 1.7 * (1.0 - wet);
        }
        // Under the line the island bends and breaks up.
        float deep = max(below, 0.0);
        vec2 bend = vec2(fbm(vec3(at * 5.0, uTime * 1.1)) - 0.47, fbm(vec3(at * 5.0 + 9.0, uTime * 1.1)) - 0.47);
        uv += bend * wet * (1.0 - uUnder) * (0.05 + 0.16 * smoothstep(0.0, 0.5, deep));
        if (uUnder < 0.5) uv.y = mix(uv.y, line + 0.55 * deep + 0.02, wet * 0.8);

        vec3 shine = vec3(0.0);
        vec2 warp = vec2(0.0);
        float many = 0.0;
        if (uFroth > 0.003) {
          float under = smoothstep(-0.01, 0.10, below + uUnder * 2.0);
          // They come up in plumes, thick in places and clear in others.
          float plume = fbm(vec3(at.x * 2.6 + 0.35 * sin(at.y * 3.0 + uTime), at.y * 1.1 - uTime * (0.7 + uRush), 4.0));
          float amount = uFroth * under * (0.12 + 1.5 * smoothstep(0.36, 0.62, plume));
          for (int i = 0; i < 5; i++) {
            float k = float(i);
            float size = 0.030 + 0.042 * k * (0.6 + 0.4 * k * 0.5);
            vec4 b = bubbles(at + k * 3.7, size, (0.45 + 0.24 * k) * (0.5 + 0.8 * uRush), k + 1.0, amount * (0.85 - 0.11 * k));
            warp += b.xy;
            shine += vec3(b.z * 0.62 + b.w * 1.2) * (1.0 - 0.09 * k);
            many = max(many, b.z);
          }
        }
        uv += warp * vec2(1.0 / uAspect, 1.0);
        vec3 color = texture2D(tScene, clamp(uv, 0.002, 0.998)).rgb;
        vec3 sea = mix(uHigh * 1.05, uMid, 0.18 + 0.82 * smoothstep(0.0, 0.70, deep));
        color = mix(color, mix(color * vec3(0.30, 0.75, 0.85), sea, 0.50 + 0.45 * smoothstep(0.0, 0.45, deep)), wet * (1.0 - uUnder));
        // The bright lip where the water touches.
        float lip = exp(-pow((below - 0.004) * 105.0, 2.0)) * (1.0 - uUnder);
        color += (uFoam * 0.75 + uHigh * 0.4) * lip * (0.5 + 0.7 * noise3(vec3(at.x * 24.0, uTime * 3.0, 2.0)));
        color *= 1.0 - 0.35 * smoothstep(0.028, 0.006, below) * step(0.006, below) * (1.0 - uUnder);

        // White water, thick at first, torn open as you leave it.
        float churn = fbm(vec3(at * vec2(3.4, 2.4) - vec2(0.0, uTime * (0.6 + 1.2 * uRush)), uTime * 0.7));
        float fine = fbm(vec3(at * vec2(15.0, 11.0) - vec2(0.0, uTime * 2.6), uTime));
        float froth = smoothstep(1.05 - 1.35 * uCover, 1.45 - 1.35 * uCover, churn + 0.45 * fine) * max(wet, smoothstep(0.7, 1.0, uCover));
        froth = max(froth, smoothstep(0.90, 1.0, uCover));
        froth *= 1.0 - 0.1 * uNight;
        vec3 white = mix(uHigh * 0.9 * (1.0 - 0.55 * uNight), uFoam, clamp(0.12 + 1.1 * (churn - 0.28) + 0.8 * (fine - 0.40), 0.0, 1.2));
        color = mix(color, white, froth);
        color += shine * (uFoam * 0.85 + uHigh * 0.25);
        // At night every bubble wakes a spark.
        if (uNight > 0.01 && uFroth > 0.003) {
          vec3 sparks = vec3(0.0);
          // In swirls, with the dark of the deep between them.
          float crowd = smoothstep(0.40, 0.66, fbm(vec3((at + bend * 0.6) * vec2(2.8, 2.0) - vec2(0.0, uTime * (0.35 + 0.9 * uRush)), uTime * 0.35 + 5.0)));
          sparks += vec3(0.010, 0.10, 0.30) * crowd * crowd * uFroth;
          for (int i = 0; i < 3; i++) {
            float k = float(i), cell = 0.026 + 0.021 * k;
            vec2 q = (at + k * 1.3 + 0.35 * bend) / cell - vec2(0.0, uTime * (9.0 - 2.2 * k) * (0.35 + uRush));
            vec4 h = random4(floor(q) + k * 31.0);
            float d = length((fract(q) - 0.5 - (h.xy - 0.5) * 0.6) * vec2(1.0, 0.55 + 0.25 * k));
            float on = step(h.z, 0.62 * uFroth * crowd) * (0.4 + 0.6 * sin(uTime * 8.0 + h.w * 40.0));
            sparks += mix(vec3(0.02, 0.42, 1.5), vec3(0.12, 1.25, 1.35), h.w) * max(on, 0.0) * ((1.0 - smoothstep(0.0, 0.13, d)) * 1.9 + (1.0 - smoothstep(0.0, 0.40, d)) * 0.10);
          }
          color += sparks * uNight * smoothstep(-0.02, 0.05, below + uUnder * 2.0);
        }
        gl_FragColor = vec4(color, 1.0);
      }`,
  });
  let wet = 0;
  return {
    material,
    uniforms,
    /** `line` is where the water meets the glass, from the bottom, 0 to 1. False when there is nothing to draw. */
    update(dt: number, way: number, speed: number, line: number): boolean {
      uniforms.uTime.value += dt;
      uniforms.uAspect.value = drawn.width / Math.max(drawn.height, 1);
      const under = way >= UNDER_AT;
      uniforms.uUnder.value = under ? 1 : 0;
      uniforms.uLine.value = line;
      const off = (way - UNDER_AT) / (under ? 0.13 : 0.065);
      uniforms.uCover.value = Math.min(1.25 * Math.exp(-off * off), 1);
      uniforms.uFroth.value = under ? 1 - smooth(0.52, 0.90, way) : smooth(0.05, 0.36, way);
      uniforms.uRush.value = Math.min(Math.abs(speed), 1);
      // Wet from the moment it has been under, until it has all run off.
      if (!under && way > 0.05 && speed < 0) wet = 1;
      else if (speed > 0.2) wet = 0;
      else wet *= Math.exp(-dt / 0.75);
      uniforms.uWet.value = wet;
      return (way > 0 && way < 0.93) || wet > 0.01;
    },
    dispose(): void {
      material.dispose();
    },
  };
};
