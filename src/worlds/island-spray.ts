import { BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, OneFactor, OneMinusSrcAlphaFactor, Points, ShaderMaterial, type Vector3 } from "three";
import { SEA_Y } from "./fall-path";

type Uniforms = Record<string, { value: unknown }>;
const MOST = 360;

export interface Drop {
  x: number; y: number; z: number;
  /** How fast it goes, each way. */
  vx: number; vy: number; vz: number;
  life: number;
  size: number;
  /** Red, green and blue. Water takes the light of the hour; sparks have their own. */
  colour?: [number, number, number];
  /** 0 hangs in the air, 1 falls. */
  weight?: number;
}

/** Drops, sparks, dust and feathers: thrown once, then they follow their own way. */
export const createSpray = (uniforms: Uniforms) => {
  const geometry = new BufferGeometry();
  const make = (name: string, size: number): BufferAttribute => {
    const attribute = new BufferAttribute(new Float32Array(MOST * size), size);
    attribute.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  };
  const [from, speed, own, colour] = [make("position", 3), make("aSpeed", 4), make("aOwn", 3), make("aColour", 4)];
  const now = uniforms.uTime as { value: number };
  let next = 0;
  let last = -Infinity;
  const points = new Points(geometry, new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec4 aSpeed, aColour;
      attribute vec3 aOwn;
      uniform float uTime, uRatio;
      uniform vec3 uUp, uKey;
      varying vec4 vColour;
      void main() {
        float t = uTime - aOwn.x, k = t / max(aOwn.y, 0.001);
        vec3 p = position + aSpeed.xyz * (aSpeed.w > 0.5 ? t : (1.0 - exp(-t * 1.6)) / 1.6);
        p.y -= 0.5 * 17.0 * aSpeed.w * t * t;
        bool gone = k < 0.0 || k >= 1.0 || aOwn.y <= 0.0 || p.y < ${SEA_Y.toFixed(2)};
        float fade = 1.0 - k * k;
        // Water is lit by the day; anything with a colour glows, and covers nothing.
        vColour = aColour.a > 0.5 ? vec4(aColour.rgb * fade, 0.0) : vec4((uUp * 0.9 + uKey * 0.35) * fade * 0.8, fade * 0.55) * (aSpeed.w > 0.5 ? 1.0 : 0.22 * smoothstep(0.0, 0.25, k));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        // A centimetre here is this many on the glass.
        gl_PointSize = gone ? 0.0 : max(aOwn.z * projectionMatrix[1][1] * length(modelViewMatrix[0].xyz) / gl_Position.w * uTall * 0.5, 1.2 * uRatio);
        if (gone) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`.replace("uniform float uTime, uRatio;", "uniform float uTime, uRatio, uTall;"),
    fragmentShader: /* glsl */ `
      varying vec4 vColour;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vColour * (1.0 - smoothstep(0.25, 1.0, r));
      }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 500;
  return {
    points,
    get busy(): boolean {
      return now.value < last;
    },
    throw({ x, y, z, vx, vy, vz, life, size, colour: tint, weight = 1 }: Drop): void {
      const i = next++ % MOST;
      from.setXYZ(i, x, y, z);
      speed.setXYZW(i, vx, vy, vz, weight);
      own.setXYZ(i, now.value, life, size);
      colour.setXYZW(i, ...(tint ?? [0, 0, 0] as const), tint ? 1 : 0);
      last = Math.max(last, now.value + life);
      for (const attribute of [from, speed, own, colour]) attribute.needsUpdate = true;
    },
    /** Water thrown up. */
    splash(at: Vector3 | { x: number; y: number; z: number }, strength: number, count = 14, out = 1): void {
      for (let i = 0; i < count; i++) {
        const turn = Math.random() * Math.PI * 2;
        const wide = out * strength * (0.6 + 1.7 * Math.random());
        this.throw({
          x: at.x + Math.cos(turn) * 0.2 * strength, y: at.y + 0.05, z: at.z + Math.sin(turn) * 0.2 * strength,
          vx: Math.cos(turn) * wide, vy: (3.0 + 4.5 * Math.random()) * Math.sqrt(strength), vz: Math.sin(turn) * wide,
          life: 1.4, size: (0.10 + 0.13 * Math.random()) * Math.sqrt(strength),
        });
      }
    },
  };
};
export type Spray = ReturnType<typeof createSpray>;
