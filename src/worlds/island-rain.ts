import { BufferAttribute, CustomBlending, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector3 } from "three";
import { IS_TOUCH } from "../shared/device";
import { SEA_Y } from "./fall-path";

type Uniforms = Record<string, { value: unknown }>;
/** The drops fill a box this big, which goes where you go. Each stays put in the world, so moving your head shows how deep it is. */
const BOX = new Vector3(34, 20, 34);

export const createRain = (uniforms: Uniforms, software: boolean) => {
  const count = software ? 260 : IS_TOUCH ? 800 : 1500;
  const geometry = new InstancedBufferGeometry();
  geometry.instanceCount = count;
  geometry.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute("aSeed", new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => Math.random()), 4));
  const middle = { value: new Vector3() };
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms: { ...uniforms, uMiddle: middle },
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform vec3 uMiddle, uEye, uUp, uMid;
      uniform float uTime, uRain, uTall, uGlass;
      varying float vAcross, vAlong, vShow;
      varying vec3 vColour;
      const vec3 BOX = vec3(${BOX.toArray().map((n) => n.toFixed(1)).join(", ")});
      void main() {
        float quick = 15.0 + 5.0 * aSeed.w;
        // A little across the wind, and never the same place twice running.
        vec3 fall = vec3(-1.5, -quick, 0.7);
        vec3 p = aSeed.xyz * BOX + fall * uTime;
        p = mod(p - uMiddle + 0.5 * BOX, BOX) - 0.5 * BOX + uMiddle;
        vec3 tail = p - fall * (0.030 + 0.018 * aSeed.w);
        vec4 a = projectionMatrix * modelViewMatrix * vec4(p, 1.0), b = projectionMatrix * modelViewMatrix * vec4(tail, 1.0);
        vec4 at = mix(a, b, position.y);
        float away = distance(p, uEye) - uGlass;
        // Lighter rain is fewer drops, not fainter ones.
        bool gone = aSeed.w * 0.97 > uRain || p.y < ${SEA_Y.toFixed(2)} || min(a.w, b.w) < 0.05 || away < 0.5;
        vShow = smoothstep(0.5, 3.0, away) * (1.0 - smoothstep(16.0, 34.0, away)) * smoothstep(0.0, 0.25, uRain);
        vAcross = position.x;
        vAlong = position.y;
        vColour = uUp * 0.75 + uMid * 0.35 + 0.012;
        vec2 way = b.xy / max(b.w, 0.05) - a.xy / max(a.w, 0.05);
        way = normalize(way + vec2(0.0, 1e-5));
        float thick = max(0.011 * projectionMatrix[1][1] * length(modelViewMatrix[0].xyz) / max(at.w, 0.05), 1.3 / max(uTall, 1.0));
        at.xy += vec2(-way.y, way.x) * position.x * thick * at.w * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0);
        gl_Position = gone ? vec4(2.0, 2.0, 2.0, 1.0) : at;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAcross, vAlong, vShow;
      varying vec3 vColour;
      void main() {
        float a = (1.0 - vAcross * vAcross) * smoothstep(0.0, 0.15, vAlong) * (1.0 - vAlong) * vShow * 0.62;
        gl_FragColor = vec4(vColour * a, a * 0.55);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 600;
  mesh.visible = false;
  return {
    mesh,
    /** Where you are, which way you look, and whether there is any. */
    update(eye: Vector3, forward: Vector3, glass: number, rain: number): void {
      mesh.visible = rain > 0.004;
      if (mesh.visible) middle.value.copy(eye).addScaledVector(forward, glass + BOX.z * 0.42);
    },
  };
};
