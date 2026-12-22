import {
  ACESFilmicToneMapping,
  HalfFloatType,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { Vector2 } from "three";
import { BLOOM_RESOLUTION_SCALE } from "../shared/constants";
import { defaultGradeProfile } from "../shared/postfx";
import type { AppContext, ViewportSize } from "../shared/types";

// Final grade: animated film grain, vignette, and a cold shadow tint.
// Subtle by design — it should be felt, not seen.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uGrain: { value: 0.035 },
    uVignette: { value: 0.5 },
    uCold: { value: 0.6 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uCold;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      float luma = dot(color.rgb, vec3(0.299, 0.587, 0.114));

      // Cold grade: pull the shadows toward deep blue, leave highlights alone.
      float shadowMask = 1.0 - smoothstep(0.0, 0.45, luma);
      color.rgb *= mix(vec3(1.0), vec3(0.92, 0.96, 1.08), shadowMask * uCold);

      // Vignette
      vec2 v = vUv - 0.5;
      color.rgb *= clamp(1.0 - dot(v, v) * uVignette, 0.0, 1.0);

      // Grain, scaled by luminance so blacks stay clean.
      float g = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 7.13) - 0.5;
      color.rgb += g * uGrain * (0.35 + 0.65 * luma);

      gl_FragColor = color;
    }
  `,
};

export interface RendererRuntime {
  ctx: AppContext;
  size: ViewportSize;
  /** Main-thread time spent on the last frame (update + draw calls). */
  stats: { cpuMs: number };
  setFrameHandler(handler: (dt: number) => void): void;
  resize(): void;
  /** Render exactly one frame with a fixed timestep (offline capture). */
  renderOnce(dt: number): void;
  start(): void;
  stop(): void;
  dispose(): void;
}

export const createRendererRuntime = (container: HTMLElement): RendererRuntime => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 1, 0.1, 500);
  // Camera must be in the scene graph so camera-parented objects (overlays) render.
  scene.add(camera);
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setClearColor(0x06090f);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  // Multisampled HDR target: the canvas's own `antialias` does nothing once the
  // scene is rendered through a composer.
  const composer = new EffectComposer(
    renderer,
    new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }),
  );
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new Vector2(1, 1), 0, 0, 1);
  bloomPass.enabled = false;
  const gradePass = new ShaderPass(GradeShader);
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  // Tone mapping + sRGB encoding. Three skips both when rendering to a target,
  // so without this pass the image is raw linear light (dark and muddy).
  composer.addPass(new OutputPass());
  composer.addPass(gradePass);

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  container.appendChild(renderer.domElement);

  let frameHandler: ((dt: number) => void) | null = null;
  let rafId = 0;
  let lastTs = 0;
  const stats = { cpuMs: 0 };

  const size: ViewportSize = {
    width: 0,
    height: 0,
    dpr: 1,
  };

  // Resolution governor: start sharp, step down if the machine can't hold ~50fps.
  let maxDpr = 2;
  let slowTime = 0;
  const governResolution = (dt: number): void => {
    if (dt <= 0 || dt > 0.25) return; // tab was hidden, or first frame
    slowTime = dt > 1 / 48 ? slowTime + dt : Math.max(0, slowTime - dt * 2);
    if (slowTime > 1.5 && size.dpr > 1) {
      maxDpr = Math.max(1, size.dpr - 0.25);
      slowTime = 0;
      syncSize();
    }
  };

  const syncSize = (): void => {
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    size.width = width;
    size.height = height;
    size.dpr = dpr;

    camera.aspect = width / Math.max(height, 1);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    // Only the bloom chain runs at reduced resolution — it is a blur anyway.
    bloomPass.setSize(
      Math.max(1, Math.floor(width * dpr * BLOOM_RESOLUTION_SCALE)),
      Math.max(1, Math.floor(height * dpr * BLOOM_RESOLUTION_SCALE)),
    );
  };

  const loop = (ts: number): void => {
    const dt = lastTs === 0 ? 0 : (ts - lastTs) / 1000;
    lastTs = ts;
    governResolution(dt);
    // Static grain under reduced motion — the flicker is the motion.
    if (!reducedMotion) {
      gradePass.uniforms.uTime!.value = ts / 1000;
    }
    try {
      const startedAt = performance.now();
      frameHandler?.(dt);
      composer.render();
      stats.cpuMs = performance.now() - startedAt;
    } catch (error) {
      console.error("[renderer] frame loop crashed:", error);
      rafId = 0;
      return;
    }
    rafId = window.requestAnimationFrame(loop);
  };

  const handleResize = (): void => {
    syncSize();
  };

  window.addEventListener("resize", handleResize);
  syncSize();

  const setBloom: AppContext["setBloom"] = (profile) => {
    if (!profile) {
      bloomPass.enabled = false;
      return;
    }

    bloomPass.enabled = true;
    bloomPass.strength = profile.strength;
    bloomPass.radius = profile.radius;
    bloomPass.threshold = profile.threshold;
  };

  const setGrade: AppContext["setGrade"] = (profile) => {
    const p = profile ?? defaultGradeProfile;
    gradePass.uniforms.uGrain!.value = p.grain;
    gradePass.uniforms.uVignette!.value = p.vignette;
    gradePass.uniforms.uCold!.value = p.cold;
    renderer.toneMappingExposure = p.exposure;
  };

  return {
    ctx: { scene, camera, renderer, setBloom, setGrade },
    size,
    stats,
    setFrameHandler(handler) {
      frameHandler = handler;
    },
    resize() {
      syncSize();
    },
    renderOnce(dt) {
      gradePass.uniforms.uTime!.value += dt;
      frameHandler?.(dt);
      composer.render();
    },
    start() {
      if (rafId !== 0) {
        return;
      }
      lastTs = 0;
      rafId = window.requestAnimationFrame(loop);
    },
    stop() {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    dispose() {
      this.stop();
      window.removeEventListener("resize", handleResize);
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
};
