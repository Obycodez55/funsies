import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Matrix4, Points, Quaternion, ShaderMaterial, Vector3,
  type WebGLRenderer,
} from "three";
import { clamp } from "../shared/math";
import { COVERED_AT, DUSK_TURN } from "./fall-path";
import { SUN_DIRECTION } from "./space-look";

/** Just off Lagos. */
const LATITUDE = (5.3 * Math.PI) / 180;
const LONGITUDE = (3.4 * Math.PI) / 180;
/** The light sits this far from the sun, just past the line where night begins. */
const DUSK = (99 * Math.PI) / 180;
/** Leans the way Earth really does, by about as much. */
const POLE = new Vector3(0.4, 0.917, 0).normalize();

/** The light's place on the globe, before the globe is turned. */
export const LIGHT_ON_GLOBE = new Vector3(
  Math.cos(LATITUDE) * Math.cos(LONGITUDE), Math.sin(LATITUDE), -Math.cos(LATITUDE) * Math.sin(LONGITUDE),
);

const basis = (first: Vector3, second: Vector3): Quaternion => {
  const x = first.clone().normalize();
  const y = second.clone().addScaledVector(x, -second.dot(x)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)));
};
const turnBetween = (a: Quaternion, b: Quaternion): Quaternion => b.clone().multiply(a.clone().invert());

/** Where the light is as seen from space: on the dark side, but still facing you. */
const LIGHT_SEEN = (() => {
  const across = SUN_DIRECTION.clone().addScaledVector(POLE, -SUN_DIRECTION.dot(POLE));
  const reach = across.length();
  across.divideScalar(reach);
  const sideways = new Vector3().crossVectors(POLE, across);
  const cos = (Math.cos(DUSK) - Math.sin(LATITUDE) * SUN_DIRECTION.dot(POLE)) / (Math.cos(LATITUDE) * reach);
  const angle = Math.acos(clamp(cos, -1, 1));
  return [1, -1]
    .map((side) => POLE.clone().multiplyScalar(Math.sin(LATITUDE))
      .addScaledVector(across, Math.cos(LATITUDE) * Math.cos(angle))
      .addScaledVector(sideways, side * Math.cos(LATITUDE) * Math.sin(angle)))
    .sort((a, b) => b.z - a.z)[0]!;
})();

/** How Earth is turned so you can find the light. */
export const EARTH_FACING = turnBetween(basis(LIGHT_ON_GLOBE, new Vector3(0, 1, 0)), basis(LIGHT_SEEN, POLE));

/** Flying round to the night side: the ground tips away ahead of you, with dusk along the horizon. */
const LEAN = 1.0;
const ROUND = (() => {
  const ground = new Vector3(0, Math.sin(LEAN), Math.cos(LEAN));
  const ahead = new Vector3(0, Math.cos(LEAN), -Math.sin(LEAN));
  const sun = ground.clone().multiplyScalar(Math.cos(DUSK))
    .addScaledVector(ahead, Math.sin(DUSK) * Math.cos(DUSK_TURN))
    .addScaledVector(new Vector3(-1, 0, 0), Math.sin(DUSK) * Math.sin(DUSK_TURN));
  return turnBetween(basis(LIGHT_SEEN, SUN_DIRECTION), basis(ground, sun));
})();

const GROUND_AT = new Vector3(0, -1.5, -22);
const FINAL_RADIUS = 330;

/** Earth's place, size and turn part-way down, from wherever it was when you set off. */
export const createEarthDive = () => {
  const still = new Quaternion();
  const round = new Quaternion();
  const ground = new Vector3();
  const from = new Vector3();
  return {
    /** How far round you have flown: turns the globe, the sun and the sky together. */
    round,
    centre: new Vector3(),
    radius: 1,
    update(way: number, start: Vector3, startRadius: number): void {
      const k = clamp(way / COVERED_AT, 0, 1);
      const turned = k * k * (3 - 2 * k);
      round.slerpQuaternions(still, ROUND, Math.min(turned * 1.15, 1));
      this.radius = startRadius * Math.pow(FINAL_RADIUS / startRadius, Math.pow(k, 0.92));
      from.copy(LIGHT_SEEN).multiplyScalar(startRadius).add(start);
      ground.lerpVectors(from, GROUND_AT, Math.min(1, turned * 1.3));
      this.centre.copy(LIGHT_SEEN).applyQuaternion(round).multiplyScalar(-this.radius).add(ground);
    },
  };
};

/** One warm light on the dark side. */
export const createBeacon = () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(LIGHT_ON_GLOBE.clone().multiplyScalar(1.004).toArray()), 3));
  const uniforms = { uSize: { value: 1 }, uGlow: { value: 0 }, uRatio: { value: 1 } };
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uSize, uRatio;
      varying float vFacing;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vFacing = smoothstep(0.0, 0.25, dot(normalize(normalMatrix * normalize(position)), normalize(-view.xyz)));
        gl_PointSize = uSize * uRatio;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uGlow;
      varying float vFacing;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float shape = exp(-r * r * 55.0) * 3.2 + exp(-r * 6.0) * 0.5 * (1.0 - smoothstep(0.6, 1.0, r));
        gl_FragColor = vec4(vec3(1.0, 0.55, 0.2) * shape * uGlow * vFacing, 1.0);
      }`,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.onBeforeRender = (renderer: WebGLRenderer) => {
    uniforms.uRatio.value = renderer.getPixelRatio();
  };
  return {
    points, geometry, material,
    /** Sizes in screen pixels; `glow` is brightness. */
    set(size: number, glow: number): void {
      uniforms.uSize.value = size;
      uniforms.uGlow.value = glow;
    },
  };
};
