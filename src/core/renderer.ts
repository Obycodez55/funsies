import {
  ACESFilmicToneMapping,
  HalfFloatType,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { createBloom } from "./bloom";
import { IS_TOUCH } from "../shared/device";
import { defaultGradeProfile } from "../shared/postfx";
import type { AppContext, ViewportSize } from "../shared/types";

// The one full-resolution pass after the scene: adds the glow, develops linear
// light into screen colour, then grades it with film grain, vignette, and a cold
// shadow tint. Subtle by design — it should be felt, not seen.
const FinishShader = {
  uniforms: {
    tScene: { value: null },
    tBloom: { value: null },
    uBloom: { value: 0 },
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
    uniform sampler2D tScene;
    uniform sampler2D tBloom;
    uniform float uBloom;
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uCold;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      gl_FragColor = vec4(texture2D(tScene, vUv).rgb, 1.0);
      if (uBloom > 0.0) gl_FragColor.rgb += texture2D(tBloom, vUv).rgb;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>

      vec4 color = gl_FragColor;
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

/**
 * The most pixels to draw. Beyond this a denser screen looks no better in motion
 * but costs heat: a full-size retina laptop would draw nearly twice as many.
 */
const MAX_PIXELS = IS_TOUCH ? 1_100_000 : 3_000_000;

export interface RendererRuntime {
  ctx: AppContext;
  size: ViewportSize;
  /** Main-thread time spent on the last frame (update + draw calls). */
  stats: { cpuMs: number };
  setFrameHandler(handler: (dt: number) => void): void;
  /** Most frames to draw a second. Fast screens ask for twice what anyone needs. */
  setPace(fps: number): void;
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
  // The canvas only ever receives a finished picture, so it needs no smoothing of
  // its own; that happens once, in sceneTarget.
  const renderer = new WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setClearColor(0x06090f);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const sceneTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
  const bloom = createBloom();
  let bloomOn = false;
  const finish = new ShaderMaterial(FinishShader);
  finish.depthTest = finish.depthWrite = false;
  finish.uniforms.tScene!.value = sceneTarget.texture;
  finish.uniforms.tBloom!.value = bloom.texture;
  const finishQuad = new FullScreenQuad(finish);

  const draw = (): void => {
    renderer.setRenderTarget(sceneTarget);
    renderer.render(scene, camera);
    if (bloomOn) bloom.render(renderer, sceneTarget.texture);
    renderer.setRenderTarget(null);
    finishQuad.render(renderer);
  };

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

  let pace = 60;

  // Resolution governor: start sharp, step down if the machine can't hold ~45fps.
  let maxDpr = 2;
  let slowTime = 0;
  const governResolution = (dt: number): void => {
    if (dt <= 0 || dt > 0.25 || pace < 60) return; // tab was hidden, first frame, or resting
    slowTime = dt > 1 / 43 ? slowTime + dt : Math.max(0, slowTime - dt * 2);
    if (slowTime > 1.5 && size.dpr > 1) {
      maxDpr = Math.max(1, size.dpr - 0.25);
      slowTime = 0;
      syncSize();
    }
  };

  const syncSize = (): void => {
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const dpr = Math.min(
      window.devicePixelRatio || 1,
      maxDpr,
      Math.max(1, Math.sqrt(MAX_PIXELS / Math.max(width * height, 1))),
    );

    size.width = width;
    size.height = height;
    size.dpr = dpr;

    camera.aspect = width / Math.max(height, 1);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    const pixelWidth = Math.max(1, Math.floor(width * dpr));
    const pixelHeight = Math.max(1, Math.floor(height * dpr));
    sceneTarget.setSize(pixelWidth, pixelHeight);
    bloom.setSize(pixelWidth, pixelHeight);
  };

  const loop = (ts: number): void => {
    // The margin lets a screen refresh that is a touch early still count.
    if (lastTs !== 0 && ts - lastTs < 800 / pace) {
      rafId = window.requestAnimationFrame(loop);
      return;
    }
    const dt = lastTs === 0 ? 0 : (ts - lastTs) / 1000;
    lastTs = ts;
    governResolution(dt);
    // Static grain under reduced motion — the flicker is the motion.
    if (!reducedMotion) {
      finish.uniforms.uTime!.value = ts / 1000;
    }
    try {
      const startedAt = performance.now();
      frameHandler?.(dt);
      draw();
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
    bloomOn = profile !== null;
    finish.uniforms.uBloom!.value = bloomOn ? 1 : 0;
    if (profile) bloom.setProfile(profile);
  };

  const setGrade: AppContext["setGrade"] = (profile) => {
    const p = profile ?? defaultGradeProfile;
    finish.uniforms.uGrain!.value = p.grain;
    finish.uniforms.uVignette!.value = p.vignette;
    finish.uniforms.uCold!.value = p.cold;
    renderer.toneMappingExposure = p.exposure;
  };

  return {
    ctx: { scene, camera, renderer, setBloom, setGrade },
    size,
    stats,
    setFrameHandler(handler) {
      frameHandler = handler;
    },
    setPace(fps) {
      pace = fps;
    },
    resize() {
      syncSize();
    },
    renderOnce(dt) {
      finish.uniforms.uTime!.value += dt;
      frameHandler?.(dt);
      draw();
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
      sceneTarget.dispose();
      bloom.dispose();
      finish.dispose();
      finishQuad.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
};
