import {
  ACESFilmicToneMapping,
  HalfFloatType,
  type Mesh,
  type Object3D,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { createBloom } from "./bloom";
import { IS_TOUCH } from "../shared/device";
import { drawn } from "../shared/drawn";
import { defaultGradeProfile } from "../shared/postfx";
import type { AppContext, ViewportSize } from "../shared/types";

// The one full-resolution pass after the scene: adds the glow, develops linear
// light into screen colour, then grades it with film grain, vignette, and a cold
// shadow tint. Subtle by design — it should be felt, not seen.
const FinishShader = {
  uniforms: {
    tScene: { value: null },
    tBloom: { value: null },
    uDot: { value: new Vector2(1, 1) },
    uSharpen: { value: 0 },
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
    uniform vec2 uDot;
    uniform float uSharpen;
    uniform float uBloom;
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uCold;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    // Bright light is squeezed first, so one hot pixel can't outweigh its neighbours.
    vec3 squeezed(vec2 at) {
      vec3 c = max(texture2D(tScene, at).rgb, 0.0);
      return c / (1.0 + max(c.r, max(c.g, c.b)));
    }

    // Stretched to a denser screen the picture goes soft. This brings the edges
    // back, never past what is already there, so nothing gets a halo.
    vec3 sharp() {
      vec3 c = squeezed(vUv);
      vec3 n = squeezed(vUv + vec2(0.0, uDot.y)), s = squeezed(vUv - vec2(0.0, uDot.y));
      vec3 e = squeezed(vUv + vec2(uDot.x, 0.0)), w = squeezed(vUv - vec2(uDot.x, 0.0));
      vec3 low = min(c, min(min(n, s), min(e, w))), high = max(c, max(max(n, s), max(e, w)));
      c = clamp(c + uSharpen * (4.0 * c - n - s - e - w), low, high);
      return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.001);
    }

    void main() {
      gl_FragColor = vec4(uSharpen > 0.0 ? sharp() : texture2D(tScene, vUv).rgb, 1.0);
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

/** The most the finished picture is stretched to. That last step is cheap, so it can fill a dense screen. */
const MAX_CANVAS_PIXELS = IS_TOUCH ? 2_200_000 : 6_000_000;
/** How hard to sharpen a stretched picture. */
const SHARPEN = 0.22;

/**
 * What to give up, in order, once a screen's extra sharpness is gone: smooth
 * edges first, then detail, then glow. Shadows stay: turning them off would mean
 * preparing every material again, which is the very freeze this avoids.
 */
const SAVINGS = [
  { scale: 1, samples: 4, bloom: true },
  { scale: 0.85, samples: 0, bloom: true },
  { scale: 0.65, samples: 0, bloom: true },
  { scale: 0.45, samples: 0, bloom: false },
];
const MOST_SAVING = SAVINGS.length - 1;
/** A frame this slow means a long way to go, so don't take it one step at a time. */
const CRAWLING_SECONDS = 0.1;
/** Steady for this long, try one step sharper again. Each time that fails, wait longer. */
const RETRY_SECONDS = 4;
const LONGEST_RETRY_SECONDS = 300;
/** Give up waiting for materials after this long, and draw anyway. */
const PREPARE_LIMIT_MS = 30_000;

export interface RendererRuntime {
  ctx: Omit<AppContext, "audio">;
  /** The browser is drawing with the processor, because it can't use a graphics card. */
  software: boolean;
  /** Nothing is drawn until this has everything in the scene ready, without holding up the page. */
  prepare(world: Promise<void> | void): Promise<void>;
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
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const gpuInfo = gl.getExtension("WEBGL_debug_renderer_info");
  const software = gpuInfo !== null &&
    /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(gpuInfo.UNMASKED_RENDERER_WEBGL)));
  let saving = software ? MOST_SAVING : 0;
  const sceneTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: SAVINGS[saving]!.samples });
  const bloom = createBloom();
  let bloomOn = false;
  const finish = new ShaderMaterial(FinishShader);
  finish.depthTest = finish.depthWrite = false;
  finish.uniforms.tScene!.value = sceneTarget.texture;
  finish.uniforms.tBloom!.value = bloom.texture;
  const finishQuad = new FullScreenQuad(finish);

  /** Something laid over the scene for a while, such as water on the glass, and what it is drawn into. */
  let lens: ShaderMaterial | null = null;
  let lensTarget: WebGLRenderTarget | null = null;
  const lensQuad = new FullScreenQuad();
  const setLens: AppContext["setLens"] = (material) => {
    lens = material;
    if (material) return;
    lensTarget?.dispose();
    lensTarget = null;
  };

  const draw = (): void => {
    const glowing = bloomOn && SAVINGS[saving]!.bloom;
    finish.uniforms.uBloom!.value = glowing ? 1 : 0;
    renderer.setRenderTarget(sceneTarget);
    renderer.render(scene, camera);
    let picture = sceneTarget;
    if (lens) {
      lensTarget ??= new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
      if (lensTarget.width !== sceneTarget.width || lensTarget.height !== sceneTarget.height) lensTarget.setSize(sceneTarget.width, sceneTarget.height);
      lens.uniforms.tScene!.value = sceneTarget.texture;
      lensQuad.material = lens;
      renderer.setRenderTarget(lensTarget);
      lensQuad.render(renderer);
      picture = lensTarget;
    }
    finish.uniforms.tScene!.value = picture.texture;
    if (glowing) bloom.render(renderer, picture.texture);
    renderer.setRenderTarget(null);
    finishQuad.render(renderer);
  };

  /** Materials are built for where they will be drawn, so point there first. */
  const forScene = <T>(run: () => T): T => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(sceneTarget);
    const result = run();
    renderer.setRenderTarget(before);
    return result;
  };

  const breathe = (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 0));

  /** Resolves once the graphics card has done everything asked of it so far. */
  const caughtUp = async (): Promise<void> => {
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!fence) return;
    const giveUpAt = performance.now() + 5000;
    do await breathe();
    while (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED && performance.now() < giveUpAt);
    gl.deleteSync(fence);
  };

  /** One object for each material in there. */
  const oneOfEach = (root: Object3D): Object3D[] => {
    const seen = new Set<unknown>();
    const objects: Object3D[] = [];
    root.traverse((object) => {
      const { material } = object as Partial<Mesh>;
      if (!material || seen.has(material)) return;
      seen.add(material);
      objects.push(object);
    });
    return objects;
  };

  /**
   * Graphics cards do their last preparations when something is first drawn. Doing
   * that for the whole scene at once can stop a weak one for seconds, so draw each
   * kind of thing by itself first, where nobody sees it.
   */
  const rehearse = async (root: Object3D, current: () => boolean): Promise<void> => {
    const HIDDEN_LAYER = 31;
    // Anything not in the scene yet gets a stage of its own.
    const elsewhere = root === scene ? null : new Scene();
    const small = elsewhere && new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: sceneTarget.samples });
    for (const object of oneOfEach(root)) {
      if (!current()) break;
      // Everything is put back before the page gets its turn, in case the scene changes.
      const drawn: Array<{ other: Object3D; mask: number }> = [];
      const unseen: Object3D[] = [];
      root.traverse((other) => {
        if ((other as Partial<Mesh>).material) drawn.push({ other, mask: other.layers.mask });
        if (!other.visible) unseen.push(other);
      });
      const culled = object.frustumCulled;
      const { parent } = root;
      for (const { other } of drawn) if (other !== object) other.layers.set(HIDDEN_LAYER);
      for (const other of unseen) other.visible = true;
      object.frustumCulled = false;
      elsewhere?.add(root);
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(small ?? sceneTarget);
      renderer.render(elsewhere ?? scene, camera);
      renderer.setRenderTarget(before);
      if (elsewhere) {
        root.removeFromParent();
        parent?.add(root);
      }
      object.frustumCulled = culled;
      for (const other of unseen) other.visible = false;
      for (const { other, mask } of drawn) other.layers.mask = mask;
      await caughtUp();
    }
    small?.dispose();
  };

  const prepareMaterials = async (root: Object3D, current: () => boolean): Promise<void> => {
    if (gl.getExtension("KHR_parallel_shader_compile")) {
      // Not compileAsync: it breaks if the scene is thrown away while it waits.
      forScene(() => renderer.compile(root, camera, scene));
      type Program = { isReady(): boolean };
      const waiting = (): boolean =>
        ((renderer.info.programs ?? []) as unknown as Program[]).some((program) => !program.isReady());
      while (current() && waiting()) await breathe();
      return;
    }
    // Without that, the browser stops the page until everything asked for so far
    // is ready. Ask for one at a time, so the page can answer in between.
    let known = root === scene ? 0 : renderer.info.programs?.length ?? 0;
    for (const object of oneOfEach(root)) {
      if (!current()) return;
      forScene(() => renderer.compile(object, camera, scene));
      const programs = renderer.info.programs ?? [];
      if (programs.length === known) continue;
      programs.slice(known).forEach((program) => program.getUniforms());
      known = programs.length;
      await breathe();
    }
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

  // Quality governor: start sharp, step down if the machine can't keep up.
  let maxDpr = 2;
  let slowTime = 0;
  let steadyTime = 0;
  let sinceRaised = Infinity;
  let retryAfter = RETRY_SECONDS;
  /** Far too weak to try again. */
  let crawled = software;
  /** Getting something ready holds frames up, which says nothing about how fast they are drawn. */
  let warming = 0;
  const governResolution = (dt: number): void => {
    if (dt <= 0 || pace < 30 || warming > 0) return; // first frame, nobody there, or busy with something else
    // One long pause isn't a slow machine, so no single frame counts for much.
    slowTime = dt > 1.4 / pace ? slowTime + Math.min(dt, 0.4) : Math.max(0, slowTime - dt * 2);
    // A busy moment, like the camera starting, shouldn't leave the picture soft for good.
    const target = saving === MOST_SAVING ? Math.min(pace, 30) : pace;
    steadyTime = dt < 1.25 / target ? steadyTime + dt : Math.max(0, steadyTime - dt * 4);
    sinceRaised += dt;
    if (sinceRaised > 30 && sinceRaised < 1e6) {
      retryAfter = RETRY_SECONDS;
      sinceRaised = Infinity;
    }
    if (!crawled && steadyTime > retryAfter && (saving > 0 || maxDpr < 2)) {
      if (saving > 0) saving--;
      else maxDpr = Math.min(2, maxDpr + 0.25);
      steadyTime = slowTime = sinceRaised = 0;
      syncSize();
      return;
    }
    if (slowTime < 1.5) return;
    slowTime = steadyTime = 0;
    if (sinceRaised < 30) retryAfter = Math.min(retryAfter * 3, LONGEST_RETRY_SECONDS);
    sinceRaised = Infinity;
    if (dt > CRAWLING_SECONDS && saving < MOST_SAVING) {
      maxDpr = 1;
      saving = MOST_SAVING;
      crawled = true;
    } else if (size.dpr > 1) maxDpr = Math.max(1, size.dpr - 0.25);
    else if (saving < MOST_SAVING) saving++;
    else return;
    syncSize();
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
    const { scale, samples } = SAVINGS[saving]!;
    if (sceneTarget.samples !== samples) {
      sceneTarget.dispose();
      sceneTarget.samples = samples;
    }
    drawn.ratio = dpr * scale;
    // Stretching is ours to do well, unless even that is too much.
    const full = saving === MOST_SAVING ? 0 : Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(width * height, 1)));
    renderer.setPixelRatio(Math.max(drawn.ratio, full));
    renderer.setSize(width, height, false);
    const pixelWidth = Math.max(1, Math.floor(width * dpr * scale));
    const pixelHeight = Math.max(1, Math.floor(height * dpr * scale));
    drawn.width = pixelWidth;
    drawn.height = pixelHeight;
    (finish.uniforms.uDot!.value as Vector2).set(1 / pixelWidth, 1 / pixelHeight);
    finish.uniforms.uSharpen!.value = full > drawn.ratio * 1.02 ? SHARPEN : 0;
    sceneTarget.setSize(pixelWidth, pixelHeight);
    bloom.setSize(pixelWidth, pixelHeight);
  };

  let prepared = true;
  let preparation = 0;

  // Time spent hidden isn't a slow frame.
  const handleVisibility = (): void => {
    lastTs = 0;
  };
  document.addEventListener("visibilitychange", handleVisibility);

  const loop = (ts: number): void => {
    // The margin lets a screen refresh that is a touch early still count.
    // Struggling machines aim for fewer frames, leaving time for everything else.
    if (lastTs !== 0 && ts - lastTs < 800 / (saving === MOST_SAVING ? Math.min(pace, 30) : pace)) {
      rafId = window.requestAnimationFrame(loop);
      return;
    }
    const dt = lastTs === 0 ? 0 : (ts - lastTs) / 1000;
    lastTs = ts;
    if (prepared) governResolution(dt);
    // Static grain under reduced motion — the flicker is the motion.
    if (!reducedMotion) {
      finish.uniforms.uTime!.value = ts / 1000;
    }
    try {
      const startedAt = performance.now();
      frameHandler?.(dt);
      if (prepared) draw();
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
    if (profile) bloom.setProfile(profile);
  };

  const setGrade: AppContext["setGrade"] = (profile) => {
    const p = profile ?? defaultGradeProfile;
    finish.uniforms.uGrain!.value = p.grain;
    finish.uniforms.uVignette!.value = p.vignette;
    finish.uniforms.uCold!.value = p.cold;
    renderer.toneMappingExposure = p.exposure;
  };

  /** Gets something ready that isn't in the scene yet, without holding up what is. */
  const warm: AppContext["warm"] = async (object) => {
    warming++;
    try {
      await prepareMaterials(object, () => true);
      await rehearse(object, () => true);
    } finally {
      warming--;
    }
  };

  return {
    ctx: { scene, camera, renderer, software, setBloom, setGrade, setLens, warm },
    software,
    async prepare(world) {
      prepared = false;
      const mine = ++preparation;
      const current = (): boolean => mine === preparation;
      const materials = prepareMaterials(scene, current).then(() => rehearse(scene, current));
      const limit = new Promise((resolve) => window.setTimeout(resolve, PREPARE_LIMIT_MS));
      try {
        await Promise.race([Promise.all([materials, world]), limit]);
      } catch (error) {
        console.error("[renderer] could not prepare in the background:", error);
      }
      if (mine !== preparation) return; // another scene has taken over
      lastTs = 0;
      prepared = true;
    },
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
      document.removeEventListener("visibilitychange", handleVisibility);
      sceneTarget.dispose();
      setLens(null);
      lensQuad.dispose();
      bloom.dispose();
      finish.dispose();
      finishQuad.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
};
