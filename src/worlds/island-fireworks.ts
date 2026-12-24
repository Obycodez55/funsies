import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, Vector4, type Vector3 } from "three";
import { fireworks } from "../shared/dates";
import { CITY_TURN } from "./island-look";

type Uniforms = Record<string, { value: unknown }>;
const AT_ONCE = 9;
const SPARKS = 84;
/** Each spark is drawn a few times over, a little later each time, so it draws a line behind it. */
const TAIL = 7;
const EACH = SPARKS * TAIL;
/** Up, then out and down. */
const RISES = 1.1;
const LASTS = 3.2;
const COLOURS = [[1.0, 0.62, 0.20], [1.0, 0.18, 0.12], [0.20, 0.95, 0.40], [0.35, 0.55, 1.0], [0.95, 0.30, 0.95], [1.0, 0.92, 0.75]] as const;

/** Fireworks over Lagos, on the nights there are any. `heard` comes late: it is a long way off. */
export const createFireworks = (uniforms: Uniforms, heard: (loud: number) => void) => {
  /** Where along the horizon, how high, how long ago, how wide. */
  const bursts = Array.from({ length: AT_ONCE }, () => new Vector4(0, 0, 99, 1));
  /** Its colour, and whether it hangs and weeps gold instead of going out: 0 or 1. */
  const tints = Array.from({ length: AT_ONCE }, () => new Vector4());
  const geometry = new BufferGeometry();
  const [way, which] = [new Float32Array(AT_ONCE * EACH * 3), new Float32Array(AT_ONCE * EACH * 3)];
  for (let i = 0; i < AT_ONCE * EACH; i++) {
    const spark = Math.floor(i / TAIL);
    const y = 1 - (2 * ((spark % SPARKS) + 0.5)) / SPARKS;
    const round = spark * 2.39996;
    const flat = Math.sqrt(1 - y * y);
    way.set([Math.cos(round) * flat, y, Math.sin(round) * flat], i * 3);
    // The very first point of a burst is its flash.
    which.set([Math.floor(i / EACH), (spark * 0.618034) % 1, i % EACH === 0 ? -1 : (i % TAIL) / TAIL], i * 3);
  }
  geometry.setAttribute("position", new BufferAttribute(way, 3));
  geometry.setAttribute("aWhich", new BufferAttribute(which, 3));
  const mesh = new Points(geometry, new ShaderMaterial({
    uniforms: { ...uniforms, uBursts: { value: bursts }, uTints: { value: tints } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform vec3 uEye;
      uniform vec4 uBursts[${AT_ONCE}], uTints[${AT_ONCE}];
      uniform float uRatio, uStar;
      attribute vec3 aWhich;
      varying vec3 vColor;
      varying float vSoft;
      void main() {
        int i = int(aWhich.x + 0.5);
        vec4 burst = uBursts[i];
        float weeps = uTints[i].w, flash = step(aWhich.z, -0.5), tail = max(aWhich.z, 0.0);
        // One spark on its way up, then all of them.
        float t = burst.z - ${RISES.toFixed(2)};
        float since = max(t, 0.0), open = max(t - tail * (0.16 + 0.3 * weeps + 0.1 * since), 0.0);
        float out_ = burst.w * (1.0 - exp(-open * 2.4)) * (0.88 + 0.12 * aWhich.y) * (1.0 - flash);
        float up = 1.0 - pow(1.0 - clamp((burst.z - tail * 0.2) / ${RISES.toFixed(2)}, 0.0, 1.0), 2.0);
        float turn = burst.x + position.x * out_;
        float high = burst.y * up + position.y * out_ - burst.w * (0.07 + 0.09 * weeps) * open * open;
        vec3 dir = normalize(vec3(sin(turn), max(high, -0.01), -cos(turn)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(uEye + dir * 300.0, 1.0);
        gl_Position.z = gl_Position.w * 0.99994;
        float fade = t < 0.0 ? 0.35 * step(aWhich.y, 0.03) : exp(-since * (1.0 - 0.45 * weeps)) * smoothstep(${LASTS.toFixed(2)}, 1.6, since);
        // They glitter as they go out.
        fade *= t > 0.9 ? 0.5 + 1.1 * step(0.5, fract(aWhich.y * 37.0 + since * (4.0 + 4.0 * aWhich.y))) : 1.0;
        fade *= (1.0 - 0.85 * tail);
        vec3 tint = mix(uTints[i].rgb, vec3(1.0, 0.95, 0.85), t < 0.0 ? 0.6 : 0.7 * exp(-since * 8.0));
        vColor = tint * mix(fade * 2.4, step(0.0, t) * (0.7 * exp(-since * 7.0) + 0.16 * exp(-since * 1.3)), flash)
          * smoothstep(0.1, 0.5, uStar) * step(burst.z, ${(RISES + LASTS).toFixed(2)});
        vSoft = flash;
        gl_PointSize = mix((4.4 + 2.6 * exp(-since * 3.0)) * (1.0 - 0.5 * tail), 260.0 * burst.w / 0.05, flash) * uRatio;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vSoft;
      void main() {
        float from = 1.0 - length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * (vSoft > 0.5 ? pow(max(from, 0.0), 2.5) : smoothstep(0.0, 0.7, from)), 1.0);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  let next = 1.5;
  let turn = 0;
  let much = 0;
  let asked = 0;
  const bangs: number[] = [];
  return {
    mesh,
    /** `dark`: how much of the night there is to see them against. */
    update(dt: number, dark: number, forward: Vector3): void {
      if ((asked -= dt) < 0) {
        asked = 10;
        much = fireworks();
      }
      for (const burst of bursts) burst.z += dt;
      for (let i = bangs.length - 1; i >= 0; i--) {
        if ((bangs[i]! -= dt) > 0) continue;
        bangs.splice(i, 1);
        // The city is off to the right of the bay: with your back to it, you hear it all the same.
        heard(0.12 + 0.12 * Math.random());
      }
      mesh.visible = bursts.some((burst) => burst.z < RISES + LASTS);
      if (much === 0 || dark < 0.5 || (next -= dt) > 0) return;
      // Every so often a few go up together.
      next = Math.random() < 0.3 ? 0.14 : (0.3 + 1.2 * Math.random() ** 2) / much;
      const toCity = Math.sin(CITY_TURN) * forward.x - Math.cos(CITY_TURN) * forward.z > 0;
      const i = turn++ % AT_ONCE;
      bursts[i]!.set(CITY_TURN - 0.05 + (Math.random() - 0.5) * 0.32, 0.06 + 0.09 * Math.random(), 0, 0.026 + 0.03 * Math.random());
      const weeps = Math.random() < 0.25;
      const [r, g, b] = weeps ? COLOURS[0] : COLOURS[Math.floor(Math.random() * COLOURS.length)]!;
      tints[i]!.set(r, g, b, weeps ? 1 : 0);
      if (toCity || Math.random() < 0.5) bangs.push(RISES + 1.8);
    },
  };
};
