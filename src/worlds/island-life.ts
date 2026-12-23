import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Mesh, Points, ShaderMaterial, Vector3 } from "three";
import { SEA_Y } from "./fall-path";
import { land } from "./island-land";

type Uniforms = Record<string, { value: unknown }>;

/** A few gulls wheeling over the water while it is light. */
export const createGulls = (uniforms: Uniforms): Mesh => {
  const corners: number[] = [];
  const path: number[] = []; // turn, how wide, how high, how fast
  for (let i = 0; i < 7; i++) {
    const of = [i * 2.4, 9 + ((i * 5.3) % 9), 3.2 + ((i * 2.7) % 5), (0.10 + ((i * 0.037) % 0.06)) * (i % 3 ? 1 : -1)];
    for (const side of [-1, 1]) {
      // Shoulder to elbow, elbow to tip: `x` is how far out along the wing.
      for (const [x, z] of [[0, -0.16], [0, 0.17], [0.45, -0.20], [0.45, -0.20], [0, 0.17], [0.45, 0.06], [0.45, -0.20], [0.45, 0.06], [1, 0.10]] as const) {
        corners.push(x * side, 0, z);
        path.push(...of);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(corners), 3));
  geometry.setAttribute("aPath", new BufferAttribute(new Float32Array(path), 4));
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms,
    side: DoubleSide,
    transparent: true,
    vertexShader: /* glsl */ `
      attribute vec4 aPath;
      uniform float uTime;
      varying float vOut;
      void main() {
        float speed = aPath.w, turn = aPath.x + uTime * speed;
        vec3 centre = vec3(13.0 + 5.0 * sin(aPath.x * 3.0 + uTime * 0.03), aPath.z + 0.8 * sin(uTime * 0.23 + aPath.x), -66.0);
        vec3 at = centre + vec3(cos(turn), 0.0, sin(turn)) * aPath.y;
        vec3 ahead = vec3(-sin(turn), 0.0, cos(turn)) * sign(speed), side = vec3(-ahead.z, 0.0, ahead.x);
        // Mostly gliding, with a few beats now and then.
        float beat = smoothstep(0.35, 0.75, sin(uTime * 0.41 + aPath.x * 5.0));
        float out_ = abs(position.x);
        float lift = out_ * 0.16 + beat * sin(uTime * 8.5 + aPath.x * 9.0 - out_ * 1.1) * out_ * 0.42 - 0.22 * out_ * out_;
        // Leaning into the turn.
        vec3 wing = normalize(side + vec3(0.0, 0.42 * sign(speed), 0.0));
        vOut = out_;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at + (wing * position.x + vec3(0.0, lift, 0.0) - ahead * position.z) * 0.72, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uUp, uDown;
      uniform float uStar;
      varying float vOut;
      void main() {
        gl_FragColor = vec4(mix(uUp * 0.75 + uDown * 0.4, vec3(0.02), smoothstep(0.72, 0.9, vOut)), 1.0 - smoothstep(0.02, 0.3, uStar));
      }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
};

/** Fireflies in the undergrowth after dark. */
export const createFireflies = (uniforms: Uniforms): Points => {
  const at: number[] = [];
  const own: number[] = [];
  const random = (i: number): number => Math.abs(Math.sin(i * 73.1 + 0.7) * 5731.9) % 1;
  for (let i = 0; own.length < 46 && i < 600; i++) {
    const [x, z] = [-24 + 38 * random(i), -34 + 28 * random(i + 700)];
    const height = land(x, z);
    if (height < 1) continue;
    at.push(...new Vector3(x, SEA_Y + height + 0.3 + 1.5 * random(i + 1400), z).toArray());
    own.push(random(i + 2100) * 40);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  geometry.setAttribute("aOwn", new BufferAttribute(new Float32Array(own), 1));
  const points = new Points(geometry, new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aOwn;
      uniform float uTime, uStar, uRatio;
      varying float vLit;
      void main() {
        float t = uTime * 0.35 + aOwn;
        vec3 p = position + vec3(sin(t) + 0.4 * sin(t * 2.7), 0.35 * sin(t * 1.7 + 2.0), cos(t * 0.8)) * 0.9;
        vLit = pow(max(sin(uTime * 0.9 + aOwn * 3.0), 0.0), 5.0) * smoothstep(0.45, 0.9, uStar);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = vLit < 0.01 ? 0.0 : 7.5 * uRatio * 80.0 / max(gl_Position.w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vLit;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vec3(0.75, 1.0, 0.28) * vLit * (exp(-r * r * 40.0) * 2.6 + exp(-r * 6.0) * 0.35 * (1.0 - r)) * step(r, 1.0), 1.0);
      }`,
  }));
  points.frustumCulled = false;
  return points;
};
