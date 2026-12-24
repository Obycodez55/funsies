import {
  HalfFloatType, LinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Vector2, WebGLRenderTarget,
  type PerspectiveCamera, type WebGLRenderer,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { IS_TOUCH } from "../shared/device";
import { drawn } from "../shared/drawn";
import { SCREEN_VERTEX, screenUniforms, type Rig } from "./fall-path";
import { noise, NOISE_MAP, type Clock } from "./space-look";

/** Drawn this many times smaller, then stretched: cloud has no hard edges to lose. */
const SHRINK = 3;
const STEPS = IS_TOUCH ? 30 : 48;
const GROWTH = IS_TOUCH ? 1.105 : 1.062;

/**
 * Cloud with real depth: each pixel looks into the same solid banks of it, so
 * moving your head looks round them. Costs a little, so it is only ever drawn
 * on the way through.
 */
export const createClouds = (rig: Rig, camera: PerspectiveCamera, clock: Clock) => {
  const target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter,
  });
  const uniforms = {
    ...screenUniforms(rig, camera),
    uNoise: NOISE_MAP, uTime: clock,
    uAmount: { value: 0 }, uFog: { value: 0 }, uJitter: { value: 0 },
  };
  const march = new ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: SCREEN_VERTEX,
    fragmentShader: /* glsl */ `
      uniform vec3 uEye;
      uniform float uTime, uAmount, uFog, uJitter;
      varying vec3 vRay;
      ${noise(3)}
      const float TOP = 1010.0, BOTTOM = 236.0;

      float density(vec3 p, bool fine) {
        // A torn high layer, a clear gap, then the thick one.
        float thick = smoothstep(BOTTOM, 330.0, p.y) * (1.0 - smoothstep(500.0, 690.0, p.y));
        float high = smoothstep(800.0, 860.0, p.y) * (1.0 - smoothstep(900.0, TOP, p.y));
        float cut = min(mix(0.86, 0.33, thick), mix(0.86, 0.50, high));
        if (cut > 0.8) return 0.0;
        vec3 q = p * 0.0085 + vec3(0.0, 0.0, uTime * 0.02);
        // Bent out of shape first, or it billows too evenly.
        q += 0.55 * (noise3(q * 1.7 + 11.0) - 0.5) + vec3(0.0, high * 0.4, 0.0);
        float n = 0.56 * noise3(q) + 0.27 * noise3(q * 2.3 + 7.1) + 0.17 * noise3(q * 5.1 + 3.7);
        if (fine) n += 0.20 * (noise3(q * 11.3 + 1.3) - 0.5) + 0.11 * (noise3(q * 26.0) - 0.5);
        return clamp((n - cut) * 6.5, 0.0, 1.0);
      }

      void main() {
        vec3 dir = normalize(vRay);
        float t = dir.y < 0.0 ? max((uEye.y - TOP) / -dir.y, 0.0) : 0.0;
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uJitter);
        float stride = 5.0;
        t += stride * jitter;
        vec3 color = vec3(0.0);
        float clear = 1.0;
        vec3 sun = normalize(vec3(-0.2, 0.38, -0.9));
        for (int i = 0; i < ${STEPS}; i++) {
          vec3 p = uEye + dir * t;
          if (p.y < BOTTOM && dir.y < 0.0) break;
          float d = density(p, t < 1100.0) * uAmount;
          if (d > 0.002) {
            float shade = density(p + sun * 34.0, false) + 0.6 * density(p + sun * 90.0, false);
            float lit = exp(-shade * 3.0);
            float up = smoothstep(260.0, 700.0, p.y);
            // Last light catches the tops; underneath it is only slate, warmed from the horizon.
            // The high layer is still in the night, lit only by the moon.
            float night = smoothstep(640.0, 860.0, p.y);
            vec3 tone = mix(vec3(0.012, 0.014, 0.030), vec3(0.018, 0.027, 0.066), up)
              + mix(mix(vec3(0.10, 0.045, 0.030), vec3(0.72, 0.30, 0.20), up), vec3(0.15, 0.20, 0.36), night) * lit;
            tone = mix(tone, vec3(0.030, 0.032, 0.066), 1.0 - exp(-t * 0.0007));
            float gone = exp(-d * 0.040 * stride);
            color += clear * (1.0 - gone) * tone;
            clear *= gone;
            if (clear < 0.02) break;
          }
          t += stride;
          stride *= ${GROWTH.toFixed(3)};
        }
        // Deep inside there is no seeing out at all, only the murk rushing by.
        float murk = noise3(uEye * 0.02 + dir * 5.0) * 0.5 + noise3(uEye * 0.05 + dir * 11.0) * 0.5;
        color += clear * uFog * mix(vec3(0.030, 0.031, 0.056), vec3(0.085, 0.074, 0.110), murk);
        gl_FragColor = vec4(color, 1.0 - clear * (1.0 - uFog));
      }`,
  });
  const marchQuad = new FullScreenQuad(march);

  const geometry = new PlaneGeometry(2, 2);
  const material = new ShaderMaterial({
    uniforms: { uCloud: { value: target.texture } },
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform sampler2D uCloud;
      varying vec2 vUv;
      void main() {
        // A small blur as it is stretched hides the speckle from taking so few steps.
        vec2 texel = 1.0 / vec2(textureSize(uCloud, 0));
        vec4 sum = texture2D(uCloud, vUv) * 0.25;
        for (int i = 0; i < 4; i++) {
          vec2 side = i < 2 ? vec2(float(i) * 2.0 - 1.0, 0.0) : vec2(0.0, float(i) * 2.0 - 5.0);
          sum += texture2D(uCloud, vUv + side * texel * 1.2) * 0.125;
          sum += texture2D(uCloud, vUv + vec2(side.x + side.y, side.x - side.y) * texel * 1.2) * 0.0625;
        }
        gl_FragColor = sum;
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.visible = false;
  const size = new Vector2();

  return {
    mesh,
    /** Drawn into a little picture of its own, which `mesh` then lays over everything. */
    march,
    /** `amount` thickens the cloud from nothing; `fog` closes the view completely. */
    draw(renderer: WebGLRenderer, amount: number, fog: number): void {
      mesh.visible = amount > 0.001 || fog > 0.001;
      if (!mesh.visible) return;
      size.set(drawn.width, drawn.height).divideScalar(SHRINK).ceil();
      if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
      uniforms.uAmount.value = amount;
      uniforms.uFog.value = fog;
      uniforms.uJitter.value = (uniforms.uJitter.value + 0.618034) % 1;
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      marchQuad.render(renderer);
      renderer.setRenderTarget(before);
    },
    dispose(): void {
      mesh.removeFromParent();
      marchQuad.dispose();
      march.dispose();
      geometry.dispose();
      material.dispose();
      target.dispose();
    },
  };
};
