import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  Material,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
} from "three";
import {
  COMET_INTERVAL_MAX,
  COMET_INTERVAL_MIN,
  CSS_PX_PER_CM,
  DEFAULT_HEAD_Z_CM,
  HEAD_STILL_DURATION,
  MOON_ORBIT_PERIOD,
  SPACE_WORLD_CONFIG,
  SUPERNOVA_INTERVAL_MAX,
  SUPERNOVA_INTERVAL_MIN,
  WARP_INTERVAL_MAX,
  WARP_INTERVAL_MIN,
  WINDOW_CLOSE_LEAN_CM,
  WINDOW_REFERENCE_CM,
  WINDOW_SCALE,
} from "../shared/constants";
import { physicalScreenCm } from "../core/window-feel";
import { createSpaceAudio } from "../core/audio";
import { createSpaceDiorama } from "./space-diorama";
import type { EventPanner } from "../core/audio";
import { spaceBloomProfile } from "../shared/postfx";
import type { AppContext, FrameState, SceneModule, ViewportSize, WindowFeel } from "../shared/types";

// ─── Shaders ─────────────────────────────────────────────────────────────────

const STAR_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacityScale;
  uniform float uSizeScale;
  attribute float aPhase;
  attribute float aSize;
  varying float vOpacity;

  void main() {
    float twinkle = 0.6 + 0.4 * sin(uTime * 2.4 + aPhase);
    vOpacity = twinkle * uOpacityScale;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = min(aSize * twinkle * (uSizeScale / -mvPosition.z), 26.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vOpacity;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;
    float alpha = pow(smoothstep(1.0, 0.0, d), 1.8) * vOpacity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

// Layered value-noise nebula with slow domain-warped drift.
const NEBULA_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const NEBULA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uOpacity;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(in vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = vUv - 0.5;
    float r = length(uv) * 2.0;
    float falloff = smoothstep(1.0, 0.2, r);
    vec2 q = vec2(
      fbm(uv * 3.0 + uTime * 0.012),
      fbm(uv * 3.0 + vec2(5.2, 1.3) - uTime * 0.009)
    );
    float n = fbm(uv * 2.4 + q * 1.7);
    float density = smoothstep(0.24, 0.8, n) * falloff;
    vec3 col = mix(uColorB, uColorA, smoothstep(0.3, 0.85, n));
    gl_FragColor = vec4(col, density * uOpacity);
  }
`;

// Fresnel rim used for planet atmospheres (rendered on a BackSide shell).
const ATMO_VERT = /* glsl */ `
  uniform float uPower;
  varying float vFresnel;
  void main() {
    vec3 n = normalize(normalMatrix * normal);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 viewDir = normalize(-mvPosition.xyz);
    vFresnel = pow(1.0 - abs(dot(n, viewDir)), uPower);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const ATMO_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying float vFresnel;
  void main() {
    gl_FragColor = vec4(uColor, vFresnel * uIntensity);
  }
`;

// ─── Helpers ──────────────────────────────────────────────────────────────────

const rnd = (min: number, max: number): number => min + Math.random() * (max - min);

const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const makeCometTailTexture = (): CanvasTexture => {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(0.7, "rgba(200,230,255,0.6)");
  grad.addColorStop(1, "rgba(255,255,255,0.95)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 32);
  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
};

type StarKind = "deep" | "shallow" | "warm" | "dust";

const createStarGeometry = (count: number, kind: StarKind): BufferGeometry => {
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);
  const halfW = WINDOW_REFERENCE_CM.width / 2;
  const halfH = WINDOW_REFERENCE_CM.height / 2;
  for (let i = 0; i < count; i++) {
    const idx = i * 3;
    if (kind === "deep" || kind === "warm") {
      positions[idx] = rnd(-480, 480);
      positions[idx + 1] = rnd(-300, 300);
      positions[idx + 2] = rnd(SPACE_WORLD_CONFIG.deepStarZMin, SPACE_WORLD_CONFIG.deepStarZMax);
    } else if (kind === "shallow") {
      // Edge stars: just outside the neutral view, discovered by peeking.
      positions[idx + 2] = rnd(SPACE_WORLD_CONFIG.shallowStarZMin, SPACE_WORLD_CONFIG.shallowStarZMax);
      let sx: number, sy: number;
      do {
        sx = rnd(-halfW * 1.9, halfW * 1.9);
        sy = rnd(-halfH * 1.9, halfH * 1.9);
      } while (Math.abs(sx) < halfW * 0.95 && Math.abs(sy) < halfH * 0.95);
      positions[idx] = sx;
      positions[idx + 1] = sy;
    } else {
      // Near-field dust floating just behind the glass — the parallax seller.
      positions[idx] = rnd(-100, 100);
      positions[idx + 1] = rnd(-65, 65);
      positions[idx + 2] = rnd(-40, -8);
    }
    phases[i] = Math.random() * Math.PI * 2;
    const r = Math.random();
    if (kind === "deep") {
      sizes[i] = r < 0.82 ? rnd(0.5, 1.4) : r < 0.96 ? rnd(1.4, 2.6) : rnd(2.6, 3.4);
    } else if (kind === "shallow") {
      sizes[i] = r < 0.72 ? rnd(1.0, 2.0) : rnd(2.0, 3.2);
    } else if (kind === "warm") {
      sizes[i] = rnd(0.9, 2.8);
    } else {
      sizes[i] = rnd(0.4, 1.2);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setAttribute("aPhase", new BufferAttribute(phases, 1));
  geo.setAttribute("aSize", new BufferAttribute(sizes, 1));
  return geo;
};

const makeStarMaterial = (color: number, sizeScale: number): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new Color(color) },
      uOpacityScale: { value: 1.0 },
      uSizeScale: { value: sizeScale },
    },
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    transparent: true,
    depthWrite: false,
  });

// Shutter behaviour
const SHUTTER_OPEN_SECONDS = 1.8;
const SHUTTER_CLOSE_SECONDS = 1.1;
const ABSENT_GRACE_SECONDS = 2.0;
const BOOT_HOLD_SECONDS = 0.8;

// ─── World ────────────────────────────────────────────────────────────────────

export const createSpaceWorld = (): SceneModule => {
  let sceneCtx: AppContext | null = null;
  let time = 0;
  let reducedMotion = false;

  // Everything created in init gets tracked here and torn down in dispose.
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const textures: Texture[] = [];

  const track = <T extends Mesh | Points>(obj: T): T => {
    geometries.push(obj.geometry as BufferGeometry);
    if (Array.isArray(obj.material)) {
      materials.push(...obj.material);
    } else {
      materials.push(obj.material);
    }
    return obj;
  };

  // Scene graph roots
  let sceneGroup: Group | null = null;
  let skybox: Mesh | null = null;
  let ambient: AmbientLight | null = null;
  let lights: Group | null = null;

  // ── The window (wall, well, shutters, glass) ────────────────────────────────
  let windowGroup: Group | null = null;
  const windowGeometries: BufferGeometry[] = [];
  const windowMaterials: Material[] = [];
  let shutterTop: Mesh | null = null;
  let shutterBottom: Mesh | null = null;
  let seamMaterial: MeshStandardMaterial | null = null;
  let stripMaterial: MeshStandardMaterial | null = null;
  let shutterClosedY = 0;
  let shutterParkedY = 0;

  // Shutter state: continuous progress eased toward a presence-driven target.
  let shutterProgress = 0; // 0 = closed, 1 = open
  let shutterTarget = 0;
  let absentTimer = 0;
  let bootHold = BOOT_HOLD_SECONDS;
  let stripFlashTimer = 0;

  // Stars & dust
  let deepStars: Points | null = null;
  let shallowStars: Points | null = null;
  let warmStars: Points | null = null;
  let dustMotes: Points | null = null;

  // Nebula
  let nebulaLayers: Mesh[] = [];

  // Planets & props
  let jupiter: Mesh | null = null;
  let saturn: Mesh | null = null;
  let mars: Mesh | null = null;
  let earth: Mesh | null = null;
  let earthClouds: Mesh | null = null;
  let moon: Mesh | null = null;
  let moonOrbitAngle = 0;
  let beaconStar: Mesh | null = null;
  let station: Group | null = null;

  // Events
  let warpPool: Array<{ mesh: Mesh; state: "idle" | "animating"; elapsed: number; duration: number }> = [];
  let warpSpawnTimer = 0;
  let warpNextSpawn = rnd(WARP_INTERVAL_MIN, WARP_INTERVAL_MAX);

  let cometGroup: Group | null = null;
  let cometNucleus: Mesh | null = null;
  let cometActive = false;
  let cometElapsed = 0;
  let cometDuration = 5;
  let cometTimer = 0;
  let cometNextAt = rnd(COMET_INTERVAL_MIN, COMET_INTERVAL_MAX);
  const cometStartPos = new Vector3();
  const cometEndPos = new Vector3();

  let supernovaMesh: Mesh | null = null;
  let supernovaElapsed = -1;
  let supernovaTimer = 0;
  let supernovaNextAt = rnd(SUPERNOVA_INTERVAL_MIN, SUPERNOVA_INTERVAL_MAX);

  let shootingStarMesh: Mesh | null = null;
  let shootingStarActive = false;
  let shootingStarElapsed = 0;
  let headStillTimer = 0;
  let prevHeadX = 0;
  let prevHeadY = 0;

  // Audio
  let audio: ReturnType<typeof createSpaceAudio> | null = null;
  let cometPanner: EventPanner | null = null;
  let supernovaPanner: EventPanner | null = null;
  let shootingPanner: EventPanner | null = null;
  let warpPanner: EventPanner | null = null;

  const MOON_ORBIT_R = 32;

  // Feel test: "depth" swaps the whole scene for a shallow box behind the screen.
  let feel: WindowFeel = "current";
  let diorama: ReturnType<typeof createSpaceDiorama> | null = null;

  // ─── Builders ───────────────────────────────────────────────────────────────

  const makeAtmosphere = (
    radius: number,
    color: number,
    power: number,
    intensity: number,
  ): Mesh => {
    const mesh = new Mesh(
      new SphereGeometry(radius, 48, 48),
      new ShaderMaterial({
        uniforms: {
          uColor: { value: new Color(color) },
          uPower: { value: power },
          uIntensity: { value: intensity },
        },
        vertexShader: ATMO_VERT,
        fragmentShader: ATMO_FRAG,
        transparent: true,
        blending: AdditiveBlending,
        side: BackSide,
        depthWrite: false,
      }),
    );
    return track(mesh);
  };

  const makeNebulaLayer = (
    size: number,
    colorA: number,
    colorB: number,
    opacity: number,
    position: [number, number, number],
    rotationZ: number,
  ): Mesh => {
    const mesh = new Mesh(
      new PlaneGeometry(size, size),
      new ShaderMaterial({
        uniforms: {
          uTime: { value: Math.random() * 100 },
          uColorA: { value: new Color(colorA) },
          uColorB: { value: new Color(colorB) },
          uOpacity: { value: opacity },
        },
        vertexShader: NEBULA_VERT,
        fragmentShader: NEBULA_FRAG,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
      }),
    );
    mesh.position.set(...position);
    mesh.rotation.z = rotationZ;
    return track(mesh);
  };

  const createStation = (): Group => {
    const g = new Group();
    const hullMat = new MeshStandardMaterial({ color: 0x4a5060, roughness: 0.8, metalness: 0.55 });
    materials.push(hullMat);
    const hull = new Mesh(new CylinderGeometry(2.5, 2.5, 20, 10), hullMat);
    geometries.push(hull.geometry);
    g.add(hull);

    const armMat = new MeshStandardMaterial({ color: 0x3a4050, roughness: 0.85, metalness: 0.5 });
    materials.push(armMat);
    [0, Math.PI / 2].forEach((ry) => {
      const arm = new Mesh(new CylinderGeometry(0.9, 0.9, 16, 8), armMat);
      geometries.push(arm.geometry);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = ry;
      g.add(arm);
    });

    const panelMat = new MeshStandardMaterial({ color: 0x1a2c4a, roughness: 0.7, metalness: 0.45 });
    materials.push(panelMat);
    [-10, 10].forEach((px) => {
      const p = new Mesh(new BoxGeometry(0.3, 7, 12), panelMat);
      geometries.push(p.geometry);
      p.position.set(px, 0, 0);
      g.add(p);
    });

    const winMat = new MeshStandardMaterial({
      color: 0xffaa22,
      emissive: 0xffaa22,
      emissiveIntensity: 3.5,
    });
    materials.push(winMat);
    const winGeo = new BoxGeometry(0.35, 0.35, 0.2);
    geometries.push(winGeo);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const w = new Mesh(winGeo, winMat);
      w.position.set(Math.cos(a) * 2.65, rnd(-8, 8), Math.sin(a) * 2.65);
      g.add(w);
    }

    g.position.set(95, -28, -140);
    g.rotation.y = 0.4;
    g.scale.setScalar(1.5);
    return g;
  };

  /**
   * The physical window: a matte wall with a recessed well (a rectangular
   * tunnel with real thickness), an emissive light strip lining the far inner
   * edge, heavy shutter plates that slide apart, and a whisper of glass.
   * Rebuilt whenever the viewport (and so the aperture) changes.
   */
  const rebuildWindow = (W: number, H: number): void => {
    if (!sceneCtx) return;

    if (windowGroup) {
      sceneCtx.scene.remove(windowGroup);
      windowGeometries.forEach((g) => g.dispose());
      windowMaterials.forEach((m) => m.dispose());
      windowGeometries.length = 0;
      windowMaterials.length = 0;
      windowGroup = null;
      shutterTop = null;
      shutterBottom = null;
      seamMaterial = null;
      stripMaterial = null;
    }

    const t = 5; // frame thickness
    const depth = 9; // well depth
    const zMid = -depth / 2 + 0.5;

    windowGroup = new Group();

    const wget = <T extends Mesh>(mesh: T): T => {
      windowGeometries.push(mesh.geometry as BufferGeometry);
      windowMaterials.push(mesh.material as Material);
      windowGroup!.add(mesh);
      return mesh;
    };

    // Room wall around the window — what you see when you lean back.
    const wallMat = new MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.95, metalness: 0.1 });
    windowMaterials.push(wallMat);
    const wallSlabs: Array<[number, number, number, number]> = [
      // [width, height, x, y]
      [900, 320, 0, H / 2 + t + 160],
      [900, 320, 0, -(H / 2 + t + 160)],
      [320, H + 2 * t, -(W / 2 + t + 160), 0],
      [320, H + 2 * t, W / 2 + t + 160, 0],
    ];
    for (const [w, h, x, y] of wallSlabs) {
      const slab = new Mesh(new PlaneGeometry(w, h), wallMat);
      windowGeometries.push(slab.geometry);
      slab.position.set(x, y, 0.5);
      windowGroup.add(slab);
    }

    // Well walls: a rectangular tunnel from the room face into space.
    const wellMat = new MeshStandardMaterial({ color: 0x1c2026, roughness: 0.5, metalness: 0.7 });
    windowMaterials.push(wellMat);
    const wellWalls: Array<[number, number, number, number, number]> = [
      // [width, height, depth(z-size) → via Box args below] handled inline
      [W + 2 * t, t, 0, H / 2 + t / 2, zMid],
      [W + 2 * t, t, 0, -(H / 2 + t / 2), zMid],
      [t, H, -(W / 2 + t / 2), 0, zMid],
      [t, H, W / 2 + t / 2, 0, zMid],
    ];
    for (const [w, h, x, y, z] of wellWalls) {
      const wall = new Mesh(new BoxGeometry(w, h, depth), wellMat);
      windowGeometries.push(wall.geometry);
      wall.position.set(x, y, z);
      windowGroup.add(wall);
    }

    // Emissive strip lining the far inner edge of the well.
    stripMaterial = new MeshStandardMaterial({
      color: 0x0a2030,
      emissive: 0x35b0ff,
      emissiveIntensity: 1.6,
      roughness: 0.4,
      metalness: 0.2,
    });
    windowMaterials.push(stripMaterial);
    const stripZ = -depth + 0.9;
    const strips: Array<[number, number, number, number]> = [
      [W - 0.6, 0.28, 0, H / 2 - 0.35],
      [W - 0.6, 0.28, 0, -(H / 2 - 0.35)],
      [0.28, H - 0.6, -(W / 2 - 0.35), 0],
      [0.28, H - 0.6, W / 2 - 0.35, 0],
    ];
    for (const [w, h, x, y] of strips) {
      const strip = new Mesh(new BoxGeometry(w, h, 0.28), stripMaterial);
      windowGeometries.push(strip.geometry);
      strip.position.set(x, y, stripZ);
      windowGroup.add(strip);
    }

    // Shutter plates — heavy metal, meeting at the horizontal midline.
    const plateH = H / 2 + 3;
    const plateMat = new MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.5, metalness: 0.8 });
    seamMaterial = new MeshStandardMaterial({
      color: 0x081820,
      emissive: 0x2fa8ff,
      emissiveIntensity: 1.0,
      roughness: 0.4,
      metalness: 0.3,
    });
    windowMaterials.push(plateMat, seamMaterial);

    shutterClosedY = plateH / 2;
    shutterParkedY = H / 2 + 0.6 + plateH / 2;

    const makePlate = (isTop: boolean): Mesh => {
      const plate = new Mesh(new BoxGeometry(W + 8, plateH, 0.9), plateMat);
      windowGeometries.push(plate.geometry);
      const seam = new Mesh(new BoxGeometry(W + 8, 0.3, 1.0), seamMaterial!);
      windowGeometries.push(seam.geometry);
      seam.position.y = isTop ? -plateH / 2 + 0.15 : plateH / 2 - 0.15;
      plate.add(seam);
      plate.position.z = -3.5;
      windowGroup!.add(plate);
      return plate;
    };
    shutterTop = makePlate(true);
    shutterBottom = makePlate(false);

    // Glass: a whisper of blue at the aperture.
    const glass = wget(
      new Mesh(
        new PlaneGeometry(W, H),
        new MeshBasicMaterial({
          color: 0x88bbff,
          transparent: true,
          opacity: 0.035,
          depthWrite: false,
        }),
      ),
    );
    glass.position.z = 0.02;
    glass.renderOrder = 50;

    sceneCtx.scene.add(windowGroup);
    applyShutterProgress();
  };

  const applyShutterProgress = (): void => {
    if (!shutterTop || !shutterBottom) return;
    const eased = easeInOutCubic(shutterProgress);
    shutterTop.position.y = MathUtils.lerp(shutterClosedY, shutterParkedY, eased);
    shutterBottom.position.y = -MathUtils.lerp(shutterClosedY, shutterParkedY, eased);
  };

  const spawnComet = (): void => {
    const fromLeft = Math.random() < 0.5;
    cometStartPos.set(
      fromLeft ? rnd(-260, -160) : rnd(160, 260),
      rnd(-40, 50),
      rnd(-280, -160),
    );
    cometEndPos.set(
      fromLeft ? rnd(160, 260) : rnd(-260, -160),
      rnd(-40, 30),
      rnd(-220, -110),
    );
    cometDuration = rnd(4.5, 6.5);
    cometElapsed = 0;
    cometActive = true;
    if (cometGroup) {
      cometGroup.position.copy(cometStartPos);
      cometGroup.visible = true;
      cometGroup.lookAt(cometEndPos);
    }
    cometPanner?.playBurst("comet");
  };

  // ──────────────────────────────────────────────────────────────────────────

  return {
    init(ctx) {
      sceneCtx = ctx;
      time = 0;
      reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      moonOrbitAngle = rnd(0, Math.PI * 2);
      headStillTimer = 0;
      prevHeadX = 0;
      prevHeadY = 0;
      warpSpawnTimer = 0;
      warpNextSpawn = rnd(WARP_INTERVAL_MIN, WARP_INTERVAL_MAX);
      stripFlashTimer = 0;
      shutterProgress = 0;
      shutterTarget = 0;
      absentTimer = 0;
      bootHold = BOOT_HOLD_SECONDS;

      ctx.setBloom(spaceBloomProfile);
      ctx.scene.background = new Color(0x04060c);

      // Audio
      audio = createSpaceAudio();
      audio.resumeOnInteraction();
      audio.setWindowMix(0);
      cometPanner = audio.createEventPanner();
      supernovaPanner = audio.createEventPanner();
      shootingPanner = audio.createEventPanner();
      warpPanner = audio.createEventPanner();

      sceneGroup = new Group();
      ctx.scene.add(sceneGroup);

      // Textures — all shipped in /public/textures, loaded directly.
      const loader = new TextureLoader();
      const loadTex = (name: string, srgb: boolean): Texture => {
        const tex = loader.load(`/textures/${name}`, undefined, undefined, () => {
          console.warn(`[space] texture failed to load: ${name}`);
        });
        if (srgb) tex.colorSpace = SRGBColorSpace;
        textures.push(tex);
        return tex;
      };

      const skyTexture = loadTex("2k_stars_milky_way.jpg", true);
      const jupiterTexture = loadTex("2k_jupiter.jpg", true);
      const saturnTexture = loadTex("2k_saturn.jpg", true);
      const ringTexture = loadTex("2k_saturn_ring_alpha.png", true);
      const marsTexture = loadTex("2k_mars.jpg", true);
      const moonTexture = loadTex("2k_moon.jpg", true);
      const earthDayTexture = loadTex("2k_earth_daymap.jpg", true);
      const earthNightTexture = loadTex("2k_earth_nightmap.jpg", true);
      const cloudTexture = loadTex("2k_earth_clouds.jpg", false);

      // Lighting: warm key from the upper right (an unseen sun just off-frame),
      // cool fill from the lower left, low ambient lift.
      const keyLight = new DirectionalLight(0xffe9cc, 2.8);
      keyLight.position.set(140, 90, 80);
      const fillLight = new DirectionalLight(0x4a66b0, 0.3);
      fillLight.position.set(-120, -40, -60);
      // Kept out of sceneGroup: moving that would swing the sunlight around.
      lights = new Group();
      lights.add(keyLight, fillLight);
      ctx.scene.add(lights);
      ambient = new AmbientLight(0x1a2033, 0.35);
      ctx.scene.add(ambient);

      // Milky Way sky sphere (scene root — no parallax, it's at infinity).
      skybox = track(
        new Mesh(
          new SphereGeometry(900, 48, 48),
          new MeshBasicMaterial({
            color: 0xd8d8e4,
            map: skyTexture,
            side: BackSide,
            depthWrite: false,
          }),
        ),
      );
      skybox.renderOrder = -1;
      skybox.rotation.z = 0.7;
      ctx.scene.add(skybox);

      // Stars & dust
      deepStars = track(
        new Points(
          createStarGeometry(SPACE_WORLD_CONFIG.deepStarCount, "deep"),
          makeStarMaterial(0xdce8ff, 520),
        ),
      );
      shallowStars = track(
        new Points(
          createStarGeometry(SPACE_WORLD_CONFIG.shallowStarCount, "shallow"),
          makeStarMaterial(0xe8f4ff, 130),
        ),
      );
      warmStars = track(
        new Points(
          createStarGeometry(SPACE_WORLD_CONFIG.warmStarCount, "warm"),
          makeStarMaterial(0xffd9a0, 520),
        ),
      );
      dustMotes = track(
        new Points(createStarGeometry(700, "dust"), makeStarMaterial(0xaabbdd, 280)),
      );
      (dustMotes.material as ShaderMaterial).uniforms.uOpacityScale.value = 0.5;
      sceneGroup.add(deepStars, shallowStars, warmStars, dustMotes);

      // Nebulae — deep purple heart, teal drift, faint ember.
      nebulaLayers = [
        makeNebulaLayer(560, 0xa055d5, 0x2a1060, 0.75, [-70, 25, -340], 0.15),
        makeNebulaLayer(420, 0x40c8b0, 0x0c3a4a, 0.55, [120, -20, -280], -0.35),
        makeNebulaLayer(460, 0xe09055, 0x50200e, 0.36, [-150, -55, -400], 0.6),
      ];
      nebulaLayers.forEach((l) => sceneGroup!.add(l));

      // The window itself (aperture from the reference size until first resize).
      rebuildWindow(WINDOW_REFERENCE_CM.width, WINDOW_REFERENCE_CM.height);

      // ── Planets ──────────────────────────────────────────────────────────
      jupiter = track(
        new Mesh(
          new SphereGeometry(22, 64, 64),
          new MeshStandardMaterial({ map: jupiterTexture, roughness: 0.85, metalness: 0.0 }),
        ),
      );
      jupiter.position.set(-38, 8, -60);
      jupiter.rotation.z = 0.06;
      jupiter.add(makeAtmosphere(22 * 1.025, 0xd8a86c, 4.5, 0.22));

      saturn = track(
        new Mesh(
          new SphereGeometry(15, 64, 64),
          new MeshStandardMaterial({ map: saturnTexture, roughness: 0.8, metalness: 0.0 }),
        ),
      );
      saturn.position.set(85, -18, -175);
      saturn.rotation.z = 0.47;
      saturn.add(makeAtmosphere(15 * 1.025, 0xd9c79a, 4.5, 0.18));

      const ringInnerRadius = 15 * 1.35;
      const ringOuterRadius = 15 * 2.4;
      const ringGeo = new RingGeometry(ringInnerRadius, ringOuterRadius, 128);
      const ringPos = ringGeo.attributes.position;
      const ringUV = ringGeo.attributes.uv;
      const ringVec = new Vector3();
      for (let i = 0; i < ringPos.count; i++) {
        ringVec.fromBufferAttribute(ringPos, i);
        const normalised = (ringVec.length() - ringInnerRadius) / (ringOuterRadius - ringInnerRadius);
        ringUV.setXY(i, normalised, 0.5);
      }
      ringGeo.attributes.uv.needsUpdate = true;
      const saturnRing = track(
        new Mesh(
          ringGeo,
          new MeshBasicMaterial({
            map: ringTexture,
            color: 0xcfc4ae,
            side: DoubleSide,
            transparent: true,
            depthWrite: false,
            opacity: 0.96,
          }),
        ),
      );
      saturnRing.rotation.x = Math.PI * 0.42;
      saturn.add(saturnRing);

      mars = track(
        new Mesh(
          new SphereGeometry(7, 48, 48),
          new MeshStandardMaterial({ map: marsTexture, roughness: 0.95, metalness: 0.0 }),
        ),
      );
      mars.position.set(-110, 36, -250);
      mars.add(makeAtmosphere(7 * 1.03, 0xc07048, 4.2, 0.15));

      earth = track(
        new Mesh(
          new SphereGeometry(6.5, 48, 48),
          new MeshStandardMaterial({
            map: earthDayTexture,
            roughness: 0.65,
            metalness: 0.05,
            emissive: new Color(0xffb658),
            emissiveIntensity: 0.85,
            emissiveMap: earthNightTexture,
          }),
        ),
      );
      earth.position.set(55, 40, -280);
      earthClouds = track(
        new Mesh(
          new SphereGeometry(6.62, 48, 48),
          new MeshStandardMaterial({
            color: 0xffffff,
            alphaMap: cloudTexture,
            transparent: true,
            depthWrite: false,
            roughness: 0.9,
            metalness: 0.0,
          }),
        ),
      );
      earth.add(earthClouds);
      earth.add(makeAtmosphere(6.5 * 1.06, 0x5f9fe8, 3.2, 0.8));

      moon = track(
        new Mesh(
          new SphereGeometry(2.6, 32, 32),
          new MeshStandardMaterial({ map: moonTexture, roughness: 0.95, metalness: 0.0 }),
        ),
      );

      // A brilliant far star — the scene's bloom focal point.
      beaconStar = track(
        new Mesh(new SphereGeometry(8, 16, 16), new MeshBasicMaterial({ color: 0xffffff })),
      );
      beaconStar.position.set(-170, 100, -760);

      sceneGroup.add(jupiter, saturn, mars, earth, moon, beaconStar);

      station = createStation();
      sceneGroup.add(station);

      // ── Warp streak pool ────────────────────────────────────────────────
      warpPool = Array.from({ length: 3 }).map(() => {
        const mesh = track(
          new Mesh(
            new PlaneGeometry(34, 0.6),
            new MeshBasicMaterial({
              color: 0xd8ecff,
              transparent: true,
              opacity: 0,
              blending: AdditiveBlending,
              depthWrite: false,
            }),
          ),
        );
        mesh.visible = false;
        mesh.position.set(0, 0, -120);
        sceneGroup!.add(mesh);
        return { mesh, state: "idle" as const, elapsed: 0, duration: 0.45 };
      });

      // ── Comet ────────────────────────────────────────────────────────────
      const cometTailTex = makeCometTailTexture();
      textures.push(cometTailTex);
      cometNucleus = track(
        new Mesh(
          new SphereGeometry(1.4, 12, 12),
          new MeshStandardMaterial({ color: 0xeef8ff, emissive: 0x88ccff, emissiveIntensity: 3.0 }),
        ),
      );
      const cometTail = track(
        new Mesh(
          new PlaneGeometry(38, 2.4),
          new MeshBasicMaterial({
            map: cometTailTex,
            transparent: true,
            opacity: 0.7,
            blending: AdditiveBlending,
            depthWrite: false,
            side: DoubleSide,
          }),
        ),
      );
      cometTail.position.x = -19;
      cometGroup = new Group();
      cometGroup.add(cometNucleus, cometTail);
      cometGroup.visible = false;
      sceneGroup.add(cometGroup);

      // ── Supernova ────────────────────────────────────────────────────────
      supernovaMesh = track(
        new Mesh(
          new SphereGeometry(1, 16, 16),
          new MeshBasicMaterial({
            color: 0xffeedd,
            transparent: true,
            opacity: 0,
            blending: AdditiveBlending,
            depthWrite: false,
          }),
        ),
      );
      supernovaMesh.visible = false;
      sceneGroup.add(supernovaMesh);

      // ── Shooting star ────────────────────────────────────────────────────
      shootingStarMesh = track(
        new Mesh(
          new PlaneGeometry(60, 0.3),
          new MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0,
            blending: AdditiveBlending,
            depthWrite: false,
          }),
        ),
      );
      shootingStarMesh.visible = false;
      sceneGroup.add(shootingStarMesh);
    },

    update(dt: number, frameState: FrameState) {
      if (!sceneCtx || !sceneGroup) return;
      time += dt;
      if (feel === "depth") diorama?.update(dt);
      audio?.update(dt);
      if (frameState.headPose) {
        audio?.setHeadDistance(frameState.headPose.z);
      }

      // ── Presence → shutter state ────────────────────────────────────────
      const status = frameState.trackerStatus;
      const present =
        status === "tracking"
          ? (frameState.headPose?.z ?? 0) < WINDOW_CLOSE_LEAN_CM
          : status === "error" || status === "permission-denied";

      if (present) absentTimer = 0;
      else absentTimer += dt;
      if (bootHold > 0) bootHold -= dt;

      const prevTarget = shutterTarget;
      if (bootHold > 0) {
        shutterTarget = 0;
      } else if (present) {
        shutterTarget = 1;
      } else if (absentTimer > ABSENT_GRACE_SECONDS) {
        shutterTarget = 0;
      }
      if (shutterTarget !== prevTarget && shutterProgress !== shutterTarget) {
        audio?.playShutter(shutterTarget === 1);
      }

      if (shutterProgress < shutterTarget) {
        shutterProgress = Math.min(shutterTarget, shutterProgress + dt / SHUTTER_OPEN_SECONDS);
        applyShutterProgress();
      } else if (shutterProgress > shutterTarget) {
        shutterProgress = Math.max(shutterTarget, shutterProgress - dt / SHUTTER_CLOSE_SECONDS);
        applyShutterProgress();
      }
      audio?.setWindowMix(easeInOutCubic(shutterProgress));

      // Seam glow: gentle invitation pulse while closed, steady when open.
      if (seamMaterial) {
        seamMaterial.emissiveIntensity =
          shutterProgress < 0.05 ? 0.9 + 0.5 * Math.sin(time * 1.4) : 1.2;
      }

      // Strip glow: steady with a soft breath, flash when a warp streak passes.
      if (stripMaterial) {
        const base =
          stripFlashTimer > 0 ? MathUtils.lerp(2.8, 1.6, 1 - stripFlashTimer / 0.5) : 1.6;
        if (stripFlashTimer > 0) stripFlashTimer = Math.max(0, stripFlashTimer - dt);
        stripMaterial.emissiveIntensity = base + 0.18 * Math.sin(time * 0.9);
      }

      // ── Ambient motion ──────────────────────────────────────────────────
      for (const pts of [deepStars, shallowStars, warmStars, dustMotes]) {
        if (pts) (pts.material as ShaderMaterial).uniforms.uTime.value = time;
      }
      nebulaLayers.forEach((l) => {
        (l.material as ShaderMaterial).uniforms.uTime.value += dt;
      });

      if (deepStars) deepStars.rotation.z += dt * 0.003;
      if (shallowStars) shallowStars.rotation.z -= dt * 0.004;
      if (dustMotes) {
        dustMotes.rotation.z += dt * 0.0015;
        dustMotes.position.x = Math.sin(time * 0.03) * 1.6;
        dustMotes.position.y = Math.cos(time * 0.021) * 1.1;
      }

      if (jupiter) jupiter.rotation.y += dt * 0.04;
      if (saturn) saturn.rotation.y += dt * 0.025;
      if (mars) mars.rotation.y += dt * 0.018;
      if (earth) earth.rotation.y += dt * 0.012;
      if (earthClouds) earthClouds.rotation.y += dt * 0.016;
      if (station) station.rotation.y += dt * 0.03;

      if (moon && jupiter) {
        moonOrbitAngle += ((Math.PI * 2) / MOON_ORBIT_PERIOD) * dt;
        const moonTilt = Math.PI / 10;
        moon.position.set(
          jupiter.position.x + Math.cos(moonOrbitAngle) * MOON_ORBIT_R,
          jupiter.position.y + Math.sin(moonOrbitAngle) * Math.sin(moonTilt) * MOON_ORBIT_R,
          jupiter.position.z + Math.sin(moonOrbitAngle) * Math.cos(moonTilt) * MOON_ORBIT_R,
        );
        moon.rotation.y += dt * 0.01;
      }

      // ── Warp streaks ────────────────────────────────────────────────────
      warpSpawnTimer += dt;
      if (!reducedMotion && feel === "current" && warpSpawnTimer >= warpNextSpawn) {
        const idle = warpPool.find((e) => e.state === "idle");
        if (idle) {
          idle.state = "animating";
          idle.elapsed = 0;
          idle.duration = rnd(0.3, 0.55);
          idle.mesh.visible = true;
          idle.mesh.position.set(rnd(-80, 80), rnd(-50, 50), rnd(-180, -70));
          idle.mesh.rotation.z = rnd(-0.3, 0.3);
          (idle.mesh.material as MeshBasicMaterial).opacity = 0;
          idle.mesh.scale.set(1, 1, 1);
          const wp = new Vector3();
          idle.mesh.getWorldPosition(wp);
          warpPanner?.setPosition(wp.x * 0.05, wp.y * 0.05, wp.z * 0.05);
          warpPanner?.playBurst("warpStreak");
        }
        warpSpawnTimer = 0;
        warpNextSpawn = rnd(WARP_INTERVAL_MIN, WARP_INTERVAL_MAX);
      }

      warpPool.forEach((entry) => {
        if (entry.state !== "animating") return;
        entry.elapsed += dt;
        const t = Math.min(entry.elapsed / entry.duration, 1);
        (entry.mesh.material as MeshBasicMaterial).opacity = Math.sin(t * Math.PI) * 0.92;
        entry.mesh.scale.x = MathUtils.lerp(1, 2.8, t);
        const prevZ = entry.mesh.position.z;
        entry.mesh.position.z += dt * 230;
        const wp = new Vector3();
        entry.mesh.getWorldPosition(wp);
        warpPanner?.setPosition(wp.x * 0.05, wp.y * 0.05, wp.z * 0.05);
        if (prevZ < -12 && entry.mesh.position.z >= -12 && stripFlashTimer <= 0) {
          stripFlashTimer = 0.5;
        }
        if (t >= 1) {
          entry.state = "idle";
          entry.mesh.visible = false;
          entry.mesh.position.z = -120;
          (entry.mesh.material as MeshBasicMaterial).opacity = 0;
        }
      });

      // ── Comet ────────────────────────────────────────────────────────────
      cometTimer += dt;
      if (feel === "current" && !cometActive && cometTimer >= cometNextAt) {
        cometTimer = 0;
        cometNextAt = rnd(COMET_INTERVAL_MIN, COMET_INTERVAL_MAX);
        spawnComet();
      }
      if (cometActive && cometGroup) {
        cometElapsed += dt;
        const t = MathUtils.clamp(cometElapsed / cometDuration, 0, 1);
        cometGroup.position.lerpVectors(cometStartPos, cometEndPos, t);
        const fadeOpacity = Math.sin(t * Math.PI);
        if (cometNucleus) {
          (cometNucleus.material as MeshStandardMaterial).emissiveIntensity = 3.0 * fadeOpacity;
        }
        const tmp = new Vector3();
        cometGroup.getWorldPosition(tmp);
        cometPanner?.setPosition(tmp.x * 0.05, tmp.y * 0.05, tmp.z * 0.05);
        if (t >= 1) {
          cometActive = false;
          cometGroup.visible = false;
        }
      }

      // ── Supernova ────────────────────────────────────────────────────────
      supernovaTimer += dt;
      if (feel === "current" && supernovaElapsed < 0 && supernovaTimer >= supernovaNextAt) {
        supernovaTimer = 0;
        supernovaNextAt = rnd(SUPERNOVA_INTERVAL_MIN, SUPERNOVA_INTERVAL_MAX);
        supernovaElapsed = 0;
        if (supernovaMesh) {
          supernovaMesh.position.set(rnd(-260, 260), rnd(-160, 160), rnd(-380, -160));
          supernovaMesh.visible = true;
          supernovaMesh.scale.setScalar(1);
          const tmp2 = new Vector3();
          supernovaMesh.getWorldPosition(tmp2);
          supernovaPanner?.setPosition(tmp2.x * 0.05, tmp2.y * 0.05, tmp2.z * 0.05);
          supernovaPanner?.playBurst("supernova");
        }
      }
      if (supernovaElapsed >= 0) {
        supernovaElapsed += dt;
        const t = MathUtils.clamp(supernovaElapsed / 4.0, 0, 1);
        if (t >= 1) {
          supernovaElapsed = -1;
          if (supernovaMesh) {
            supernovaMesh.visible = false;
            (supernovaMesh.material as MeshBasicMaterial).opacity = 0;
          }
        } else {
          const scale = 1 + t * 30;
          const opacity = t < 0.15 ? t / 0.15 : (1 - t) * 0.65;
          if (supernovaMesh) {
            supernovaMesh.scale.setScalar(scale);
            (supernovaMesh.material as MeshBasicMaterial).opacity = opacity;
          }
        }
      }

      // ── Shooting star (reward for holding still) ─────────────────────────
      const head = frameState.headPose;
      if (head) {
        const moved = Math.abs(head.x - prevHeadX) > 2 || Math.abs(head.y - prevHeadY) > 2;
        if (moved) {
          headStillTimer = 0;
          prevHeadX = head.x;
          prevHeadY = head.y;
        } else {
          headStillTimer += dt;
          if (feel === "current" && headStillTimer >= HEAD_STILL_DURATION && !shootingStarActive) {
            shootingStarActive = true;
            shootingStarElapsed = 0;
            headStillTimer = 0;
            if (shootingStarMesh) {
              shootingStarMesh.position.set(rnd(-80, 0), rnd(20, 48), -130);
              shootingStarMesh.rotation.z = rnd(-0.4, 0.1);
              shootingStarMesh.visible = true;
              const sp = new Vector3();
              shootingStarMesh.getWorldPosition(sp);
              shootingPanner?.setPosition(sp.x * 0.05, sp.y * 0.05, sp.z * 0.05);
              shootingPanner?.playBurst("shootingStar");
            }
          }
        }
      }
      if (shootingStarActive && shootingStarMesh) {
        shootingStarElapsed += dt;
        const t = MathUtils.clamp(shootingStarElapsed / 0.65, 0, 1);
        shootingStarMesh.position.x += (140 * dt) / 0.65;
        shootingStarMesh.position.y -= (35 * dt) / 0.65;
        (shootingStarMesh.material as MeshBasicMaterial).opacity = Math.sin(t * Math.PI) * 0.9;
        const sp = new Vector3();
        shootingStarMesh.getWorldPosition(sp);
        shootingPanner?.setPosition(sp.x * 0.05, sp.y * 0.05, sp.z * 0.05);
        if (t >= 1) {
          shootingStarActive = false;
          shootingStarMesh.visible = false;
          (shootingStarMesh.material as MeshBasicMaterial).opacity = 0;
        }
      }
    },

    resize(size: ViewportSize) {
      rebuildWindow(
        (size.width / CSS_PX_PER_CM) * WINDOW_SCALE,
        (size.height / CSS_PX_PER_CM) * WINDOW_SCALE,
      );
      if (windowGroup) windowGroup.visible = feel === "current";
      diorama?.fit(physicalScreenCm(size).width);
    },

    setFeel(next: WindowFeel, size: ViewportSize) {
      feel = next;
      const depth = feel === "depth";
      if (depth && !diorama && sceneCtx) {
        sceneCtx.renderer.shadowMap.enabled = true;
        diorama = createSpaceDiorama(sceneCtx.renderer);
        sceneCtx.scene.add(diorama.group);
      }
      if (diorama) diorama.group.visible = depth;
      for (const part of [sceneGroup, skybox, lights, ambient]) {
        if (part) part.visible = !depth;
      }
      this.resize(size);
    },

    dispose() {
      if (!sceneCtx) return;
      diorama?.dispose();
      diorama = null;

      if (windowGroup) {
        sceneCtx.scene.remove(windowGroup);
        windowGeometries.forEach((g) => g.dispose());
        windowMaterials.forEach((m) => m.dispose());
        windowGeometries.length = 0;
        windowMaterials.length = 0;
        windowGroup = null;
        shutterTop = null;
        shutterBottom = null;
        seamMaterial = null;
        stripMaterial = null;
      }
      if (skybox) {
        sceneCtx.scene.remove(skybox);
        skybox = null;
      }
      if (lights) {
        sceneCtx.scene.remove(lights);
        lights = null;
      }
      if (ambient) {
        sceneCtx.scene.remove(ambient);
        ambient = null;
      }
      if (sceneGroup) {
        sceneCtx.scene.remove(sceneGroup);
        sceneGroup = null;
      }

      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      geometries.length = 0;
      materials.length = 0;
      textures.length = 0;

      deepStars = null;
      shallowStars = null;
      warmStars = null;
      dustMotes = null;
      nebulaLayers = [];
      jupiter = null;
      saturn = null;
      mars = null;
      earth = null;
      earthClouds = null;
      moon = null;
      beaconStar = null;
      station = null;
      warpPool = [];
      cometGroup = null;
      cometNucleus = null;
      supernovaMesh = null;
      shootingStarMesh = null;

      cometPanner?.dispose();
      supernovaPanner?.dispose();
      shootingPanner?.dispose();
      warpPanner?.dispose();
      cometPanner = null;
      supernovaPanner = null;
      shootingPanner = null;
      warpPanner = null;
      audio?.dispose();
      audio = null;

      sceneCtx.setBloom(null);
      sceneCtx = null;
    },
  };
};
