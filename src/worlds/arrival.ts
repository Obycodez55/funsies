import {
  AdditiveBlending, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Mesh, ShaderMaterial, Vector2,
  type WebGLRenderer,
} from "three";
import { smooth } from "../shared/math";
import { IS_TOUCH } from "../shared/device";

/** From the press to the opening view. */
const SECONDS = 4.6;
/** Out among the stars, where it waits for the camera to be answered. */
const CRUISE = 0.3;
/** How far away everything starts, in cm. */
const FAR_AWAY = 9000;
const STAR_SPEED = 620;
const COUNT = IS_TOUCH ? 700 : 1300;
/** The share of stars you see while it waits. */
const FEW = 0.1;

/** Stars you fly through: dots when still, streaks at speed. */
const createStarTunnel = () => {
  const geometry = new InstancedBufferGeometry();
  geometry.instanceCount = COUNT;
  // Across, and along from tail to head.
  geometry.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
  const stars = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    const turn = Math.random() * Math.PI * 2;
    const out = 5 + 125 * Math.pow(Math.random(), 0.75);
    stars.set([Math.cos(turn) * out, Math.sin(turn) * out, Math.random(), Math.random()], i * 4);
  }
  geometry.setAttribute("star", new InstancedBufferAttribute(stars, 4));
  const uniforms = {
    uTravel: { value: 0 }, uStretch: { value: 0 }, uShown: { value: FEW }, uLight: { value: 1 },
    uScreen: { value: new Vector2(1, 1) }, uRatio: { value: 1 },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 star;
      uniform float uTravel, uStretch, uShown, uLight, uRatio;
      uniform vec2 uScreen;
      varying vec2 vAt;
      varying float vLong;
      varying vec3 vColor;
      void main() {
        const float DEEP = 620.0;
        float z = mod(star.z * DEEP + uTravel, DEEP) - DEEP + 44.0;
        vec4 head = projectionMatrix * modelViewMatrix * vec4(star.xy, z, 1.0);
        vec4 tail = projectionMatrix * modelViewMatrix * vec4(star.xy, z - uStretch, 1.0);
        vec2 a = tail.xy / tail.w * uScreen * 0.5, b = head.xy / head.w * uScreen * 0.5;
        float near = smoothstep(-560.0, 20.0, z);
        float wide = (1.1 + 2.0 * near * near + 1.2 * step(0.93, star.w)) * uRatio;
        vec2 along = b - a;
        float length_ = length(along);
        along = length_ > 0.01 ? along / length_ : vec2(1.0, 0.0);
        vec2 at = mix(a - along * wide, b + along * wide, position.y) + vec2(-along.y, along.x) * position.x * wide;
        vAt = vec2(position.x, (position.y * (length_ + 2.0 * wide) - wide) / wide);
        vLong = length_ / wide;
        float fresh = smoothstep(-576.0, -420.0, z) * (1.0 - smoothstep(20.0, 44.0, z));
        float shown = smoothstep(0.0, 0.06, uShown - fract(star.w * 7.31));
        vec3 tint = mix(vec3(0.62, 0.76, 1.0), vec3(1.0, 0.83, 0.62), smoothstep(0.72, 1.0, fract(star.w * 3.7)));
        // The same light spread along a streak is fainter at each point.
        vColor = tint * fresh * shown * uLight * (0.45 + 1.5 * near) * (0.35 + star.w) * 1.9 / (1.0 + vLong * 0.045);
        gl_Position = vec4(at / (uScreen * 0.5), head.z / head.w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying float vLong;
      varying vec3 vColor;
      void main() {
        float beyond = max(max(-vAt.y, vAt.y - vLong), 0.0);
        float r2 = vAt.x * vAt.x + beyond * beyond;
        float tail = vLong > 1.0 ? mix(0.08, 1.0, clamp(vAt.y / vLong, 0.0, 1.0)) : 1.0;
        gl_FragColor = vec4(vColor * exp(-r2 * 3.5) * (1.0 - smoothstep(0.7, 1.0, r2)) * tail, 1.0);
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.onBeforeRender = (renderer: WebGLRenderer) => {
    renderer.getDrawingBufferSize(uniforms.uScreen.value);
    uniforms.uRatio.value = renderer.getPixelRatio();
  };
  return { mesh, uniforms, geometry, material };
};

/** The way in from the first page: a dark with a few stars, a rush of them, then everything coming up to the glass. */
export const createArrival = () => {
  const { mesh, uniforms, geometry, material } = createStarTunnel();
  let along = 0;
  let going = false;
  let speed = 0;

  return {
    mesh,
    /** Set off. */
    go(): void {
      going = true;
    },
    get going(): boolean {
      return going;
    },
    /** 0 while waiting, 1 once you are there. */
    get along(): number {
      return along;
    },
    /** 0 to 1. */
    get speed(): number {
      return speed;
    },
    /** How far off everything still is, in cm. */
    get away(): number {
      return FAR_AWAY * Math.pow(1 - along, 3);
    },
    /** `hold` keeps you among the stars. */
    update(dt: number, hold: boolean): void {
      if (going) {
        const next = along + dt / SECONDS;
        along = hold ? Math.min(next, Math.max(along, CRUISE)) : Math.min(next, 1);
      }
      const slowing = 1 - smooth(CRUISE, 1, along);
      const wanted = going ? smooth(0, 0.24, along) * slowing : 0;
      speed += (wanted - speed) * (1 - Math.exp(-dt / 0.12));
      uniforms.uTravel.value += (1.5 + speed * STAR_SPEED) * dt;
      uniforms.uStretch.value = speed * speed * 75;
      uniforms.uShown.value = FEW + (1.06 - FEW) * smooth(0, 0.22, along);
      uniforms.uLight.value = 1 - smooth(0.62, 0.95, along);
    },
    dispose(): void {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
};
