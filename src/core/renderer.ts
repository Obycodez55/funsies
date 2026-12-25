import {
  ACESFilmicToneMapping,
  Group,
  HalfFloatType,
  type Material,
  Mesh,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  type Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { createBloom } from "./bloom";
import { createQuality } from "./quality";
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
  const quality = createQuality(IS_TOUCH, software, () => syncSize());
  // How far things are is only needed while drawing. Copying that out as well costs time and heat.
  const sceneTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: quality.rung.samples, resolveDepthBuffer: false });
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
  /** All of the scene it shows, if that isn't everything. */
  let lensPart: Vector4 | null = null;
  const lensQuad = new FullScreenQuad();
  const setLens: AppContext["setLens"] = (material, part) => {
    lens = material;
    lensPart = part ?? null;
  };
  const clearLens: AppContext["clearLens"] = (material) => {
    if (lens !== material) return;
    lens = lensPart = null;
    lensTarget?.dispose();
    lensTarget = null;
  };

  const draw = (): void => {
    const glowing = bloomOn && quality.rung.bloom;
    finish.uniforms.uBloom!.value = glowing ? 1 : 0;
    sceneTarget.scissorTest = lensPart !== null;
    if (lensPart) {
      const { width, height } = sceneTarget;
      const [left, bottom] = [Math.floor(lensPart.x * width), Math.floor(lensPart.y * height)];
      sceneTarget.scissor.set(left, bottom, Math.ceil((lensPart.x + lensPart.z) * width) - left, Math.ceil((lensPart.y + lensPart.w) * height) - bottom);
    }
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
  const compile = (root: Object3D, among: Scene, target: WebGLRenderTarget | null): void => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.compile(root, camera, among);
    renderer.setRenderTarget(before);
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
   * Where anything that isn't in the scene yet is got ready. It has no lights: three
   * builds a version of each material for the lights around it, so getting one ready
   * by the scene's sun and drawing it here would build it twice, the second time with
   * the page held up until it is done.
   */
  const stage = new Scene();

  /**
   * Graphics cards do their last preparations when something is first drawn. Doing
   * that for the whole scene at once can stop a weak one for seconds, so draw each
   * kind of thing by itself first, where nobody sees it.
   */
  const rehearse = async (root: Object3D, current: () => boolean, into: WebGLRenderTarget[] = []): Promise<void> => {
    const HIDDEN_LAYER = 31;
    // Anything not in the scene yet gets a stage of its own.
    const elsewhere = root === scene ? null : stage;
    const small = elsewhere && !into.length ? new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: sceneTarget.samples }) : null;
    const parts = oneOfEach(root).flatMap((object) => (into.length ? into : [small ?? sceneTarget]).map((target) => ({ object, target })));
    for (const { object, target } of parts) {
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
      renderer.setRenderTarget(target);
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

  const prepareMaterials = async (root: Object3D, current: () => boolean, target: WebGLRenderTarget | null = sceneTarget): Promise<void> => {
    const among = root === scene ? scene : stage;
    if (gl.getExtension("KHR_parallel_shader_compile")) {
      // Not compileAsync: it breaks if the scene is thrown away while it waits.
      compile(root, among, target);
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
      compile(object, among, target);
      const programs = renderer.info.programs ?? [];
      if (programs.length === known) continue;
      programs.slice(known).forEach((program) => program.getUniforms());
      known = programs.length;
      await breathe();
    }
  };

  const build = async (things: Array<Material | Object3D>, target: WebGLRenderTarget | null = sceneTarget): Promise<void> => {
    const flat = new PlaneGeometry();
    const all = new Group();
    for (const thing of things) all.add("isMaterial" in thing ? new Mesh(flat, thing) : thing);
    await prepareMaterials(all, () => true, target);
  };
  /** What every picture goes through last. Left to the first picture, that would wait for each of them in turn. */
  const buildPasses = (): Promise<unknown> => Promise.all([build([finish], null), quality.rung.bloom && build(bloom.materials)]);

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  container.appendChild(renderer.domElement);

  let frameHandler: ((dt: number) => void) | null = null;
  let rafId = 0;
  const stats = { cpuMs: 0 };

  const size: ViewportSize = {
    width: 0,
    height: 0,
    dpr: 1,
  };

  /** Getting something ready holds frames up, which says nothing about how fast they are drawn. */
  let warming = 0;

  const syncSize = (): void => {
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const { samples, share, densest = Infinity } = quality.rung;
    const dense = window.devicePixelRatio || 1;
    const dpr = Math.min(densest, share * Math.min(dense, 2, Math.max(1, Math.sqrt(MAX_PIXELS / Math.max(width * height, 1)))));

    size.width = width;
    size.height = height;
    size.dpr = dpr;

    camera.aspect = width / Math.max(height, 1);
    if (sceneTarget.samples !== samples) {
      sceneTarget.dispose();
      sceneTarget.samples = samples;
    }
    drawn.ratio = dpr;
    // Stretching is ours to do well, unless even that is too much.
    const full = quality.lastResort ? 0 : Math.min(dense, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(width * height, 1)));
    renderer.setPixelRatio(Math.max(drawn.ratio, full));
    renderer.setSize(width, height, false);
    const pixelWidth = Math.max(1, Math.floor(width * dpr));
    const pixelHeight = Math.max(1, Math.floor(height * dpr));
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
    quality.pause();
  };
  document.addEventListener("visibilitychange", handleVisibility);

  const loop = (ts: number): void => {
    const dt = quality.turn(ts / 1000, !prepared || warming > 0);
    if (dt === null) {
      rafId = window.requestAnimationFrame(loop);
      return;
    }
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
  const warm: AppContext["warm"] = async (object, ...into) => {
    warming++;
    try {
      await prepareMaterials(object, () => true);
      await rehearse(object, () => true, into);
    } finally {
      warming--;
    }
  };

  return {
    ctx: { scene, camera, renderer, software, setBloom, setGrade, setLens, clearLens, warm, build: (...things) => build(things) },
    software,
    async prepare(world) {
      prepared = false;
      const mine = ++preparation;
      const current = (): boolean => mine === preparation;
      const materials = Promise.all([buildPasses(), prepareMaterials(scene, current)]).then(() => rehearse(scene, current));
      const limit = new Promise((resolve) => window.setTimeout(resolve, PREPARE_LIMIT_MS));
      try {
        await Promise.race([Promise.all([materials, world]), limit]);
      } catch (error) {
        console.error("[renderer] could not prepare in the background:", error);
      }
      if (mine !== preparation) return; // another scene has taken over
      quality.pause();
      prepared = true;
    },
    size,
    stats,
    setFrameHandler(handler) {
      frameHandler = handler;
    },
    setPace(fps) {
      quality.setPace(fps);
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
      quality.pause();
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
      if (lens) clearLens(lens);
      lensQuad.dispose();
      bloom.dispose();
      finish.dispose();
      finishQuad.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
};
