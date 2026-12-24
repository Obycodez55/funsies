import {
  AmbientLight,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DirectionalLight,
  DoubleSide,
  Euler,
  Group,
  HalfFloatType,
  HemisphereLight,
  ImageBitmapLoader,
  InstancedMesh,
  Light,
  Material,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  Quaternion,
  RingGeometry,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from "three";
import type { PerspectiveCamera, WebGLRenderer } from "three";
import { createCalls } from "../core/calls";
import type { Voice } from "../core/audio";
import { createSpaceSound, type SoundPlaces } from "../core/space-sound";
import { physicalScreenCm } from "../core/camera";
import { DEFAULT_HEAD_Z_CM } from "../shared/constants";
import { LIGHT_SET } from "../shared/device";
import { fileAt } from "../shared/files";
import { clamp, smooth } from "../shared/math";
import { spun } from "../shared/dizzy";
import { find } from "../shared/finds";
import { spaceBloomProfile } from "../shared/postfx";
import type { AppContext, Command, HandPose, SceneModule, Skill, ViewportSize } from "../shared/types";
import { createBeacon, createEarthDive, EARTH_FACING } from "./earth-dive";
import { blink } from "./fall-path";
import { createPush } from "./push";
import { createGrab, type Grabbable, type GrabEvents } from "./grab";
import { createBelt } from "./belt";
import { createGrabSwitch } from "./grab-switch";
import {
  createAtmosphere, createNebula, createSun, dressPlanet, dressRock, driftPoints, GALAXY_POLE, SUN_DIRECTION,
  type PlanetLook,
} from "./space-look";
import {
  createBlackHole, createComet, createGalaxy, createMeteors, createStars, paintMoon, type Sight,
} from "./space-sights";
import { createTravel } from "./travel";
import { createFidgets } from "./fidgets";
import { createGoat, plainly } from "./goat";
import { createSpaceSandal } from "./space-sandal";
import { createCrossing, CROSSING_Z } from "./crossing";
import { createSpaceDanfo, DANFO_Z } from "./space-danfo";
import { createSpaceKite } from "./space-kite";
import { createPluto } from "./space-pluto";

/**
 * Space as a shallow box behind the screen, in real centimetres with the glass
 * at z = 0. Depth reads best when one large thing hangs just behind the glass,
 * the sides run from the screen's edge inwards, a few things come out in front,
 * and the rest is tucked behind. Mars hides behind Saturn's right side and
 * Neptune behind its left, so moving your head uncovers them.
 */

const DESIGN_WIDTH_CM = 30;
const DESIGN_HEIGHT_CM = 17;

/** Half the visible width and height at a depth, seen from the neutral position. */
const halfViewAt = (z: number): { w: number; h: number } => {
  const k = (DEFAULT_HEAD_Z_CM - z) / DEFAULT_HEAD_Z_CM;
  return { w: (DESIGN_WIDTH_CM / 2) * k, h: (DESIGN_HEIGHT_CM / 2) * k };
};

/** The real one takes 27 days. */
const MOON_ROUND_SECONDS = 150;
/** A swallowed rock is replaced after this long, and takes this long to grow into place. */
const ROCK_GONE_SECONDS = 5;
const ROCK_RETURN_SECONDS = 3;

/** Seeded, so the arrangement is the same on every visit. */
const createRandom = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const createScene = (renderer: WebGLRenderer, software: boolean) => {
  const random = createRandom(7);
  const range = (min: number, max: number): number => min + random() * (max - min);

  const group = new Group();
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const textures: Texture[] = [];
  const spinning: Array<{ object: Object3D; axis: Vector3; speed: number }> = [];

  const clock = { value: 0 };

  const pictures = new ImageBitmapLoader();
  pictures.setOptions({ colorSpaceConversion: "none", premultiplyAlpha: "none" });
  let disposed = false;
  let toLoad = 0;
  const outOfSight: Array<() => void> = [];
  /**
   * The files are upside down, the way the graphics chip wants them, so they can be
   * unpacked in the background. `later` is for what you can't see at first: it
   * waits for the rest, and nobody waits for it.
   */
  const load = (name: string, later = false): Texture => {
    const texture = new Texture();
    texture.flipY = false;
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    textures.push(texture);
    const fetchIt = async (): Promise<void> => {
      try {
        const picture = await pictures.loadAsync(fileAt(`/textures/planets/${LIGHT_SET ? "light/" : ""}${name}.webp`));
        if (disposed) return picture.close();
        texture.image = picture;
        texture.needsUpdate = true;
        // Sent to the graphics chip as soon as it lands, not when it is first seen.
        renderer.initTexture(texture);
      } catch {
        // It stays dark, and everything else carries on.
      }
    };
    if (later) outOfSight.push(() => void fetchIt());
    else {
      toLoad++;
      void fetchIt().then(() => {
        if (--toLoad === 0) for (const start of outOfSight.splice(0)) start();
      });
    }
    return texture;
  };
  const own = <G extends BufferGeometry, M extends Material>(geometry: G, material: M): [G, M] => {
    if (!geometries.includes(geometry)) geometries.push(geometry);
    if (!materials.includes(material)) materials.push(material);
    return [geometry, material];
  };

  // ─── Light: one hard sun from the upper left, almost nothing in the shade ───
  const sun = new DirectionalLight(0xfff1dc, SUNLIGHT);
  sun.target.position.set(0, 0, -45);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIRECTION, 98.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -66;
  sun.shadow.camera.right = sun.shadow.camera.top = 66;
  sun.shadow.camera.far = 230;
  sun.shadow.normalBias = 0.08;
  group.add(sun, sun.target, new HemisphereLight(0x6f8fd0, 0x2a1c30, 0.3));
  // Warm light from the Sun itself, for when you bring it close.
  const sunGlow = new PointLight(0xff9a4a, 0, 0, 1);
  group.add(sunGlow);

  // ─── Planets ────────────────────────────────────────────────────────────────
  const sphere = new SphereGeometry(1, 96, 64);
  const addPlanet = (name: string, radius: number, at: [number, number, number], look: PlanetLook, tilt = 0.2, relief = 0, later = false) => {
    const map = load(name, later);
    const planet = new Mesh(
      ...own(sphere, new MeshStandardMaterial({ map, roughness: 1, metalness: 0 })),
    );
    if (relief > 0) {
      planet.material.bumpMap = map;
      planet.material.bumpScale = relief;
    }
    dressPlanet(planet.material, look, clock);
    if (look.hazeAmount > 0.15) {
      const air = createAtmosphere(sphere, look.haze, look.hazeAmount * 0.9, look.clouds ? 0.07 : 0.05, look.sun, look.air);
      materials.push(air.material as Material);
      planet.add(air);
    }
    planet.scale.setScalar(radius);
    planet.position.set(...at);
    planet.rotation.set(0.1, 0, tilt);
    planet.castShadow = true;
    spinning.push({ object: planet, axis: new Vector3(0, 1, 0), speed: 0.03 });
    group.add(planet);
    return planet;
  };

  // Saturn and its rings turn as one when you grab them.
  const saturnSystem = new Group();
  saturnSystem.position.set(-1.2, 0.6, -26);
  const saturn = addPlanet("saturn", 4.2, [0, 0, 0], { haze: 0xe8c48a, hazeAmount: 0.22, grain: 0.14, banded: true, flow: 0.002 });
  // Only Saturn takes shadows, for its rings. On the others, a rock's shadow
  // looks like a hole as they slide past.
  saturn.receiveShadow = true;
  saturnSystem.add(saturn);
  group.add(saturnSystem);
  const mars = addPlanet("mars", 1.7, [2.15, 1.2, -62], { haze: 0xe0a184, hazeAmount: 0.3, grain: 0.5 }, 0.2, 5);
  mars.material.color.setRGB(0.84, 0.93, 1.1);
  const neptune = addPlanet("neptune", 1.5, [-5, 1.1, -48], { haze: 0x5b8cff, hazeAmount: 0.4, grain: 0.14, banded: true, flow: 0.004 });
  neptune.material.color.setRGB(3, 2.3, 1.6); // its texture is very dark
  const earthSun = { value: SUN_DIRECTION.clone() };
  const earthClose = { value: 0 };
  const earthAir = { value: 1 };
  const earth = addPlanet("earth-day", 2.8, [17, 8, -58], {
    haze: 0x4f9dff, hazeAmount: 0.75, grain: 0.35,
    clouds: load("earth-clouds"), lights: load("earth-night"), sun: earthSun, close: earthClose, air: earthAir,
  }, 0.4);
  const beacon = createBeacon();
  geometries.push(beacon.geometry);
  materials.push(beacon.material);
  earth.add(beacon.points);
  const jupiter = addPlanet("jupiter", 8, [-29, 12.5, -105], { haze: 0xd8b590, hazeAmount: 0.2, grain: 0.25, banded: true, flow: 0.0035 });
  // It goes round Earth: see "The Moon's path".
  const moon = addPlanet("moon", 0.76, [0, 0, 0], { haze: 0x000000, hazeAmount: 0, grain: 0.16 }, 0.1, 2.6);
  moon.material.color.setRGB(0.74, 0.76, 0.8);
  moon.rotateY(-Math.PI / 2); // start with the face we know from the ground
  spinning.pop(); // it only ever turns as fast as it goes round
  // Just out of sight until you move: right for Venus, down for Uranus.
  const venus = addPlanet("venus", 2.6, [-39, -7, -80], { haze: 0xffd98f, hazeAmount: 0.55, grain: 0.16, banded: true, flow: 0.004 }, 0.2, 0, true);
  const uranus = addPlanet("uranus", 2.6, [7, 23, -75], { haze: 0xa8f0ee, hazeAmount: 0.45, grain: 0.08, banded: true }, 0.2, 0, true);

  // The Sun sits where its light comes from: far off to the upper left.
  const star = createSun(sphere, load("sun"), clock);
  materials.push(star.surface.material as Material, star.corona.material as Material);
  star.surface.scale.setScalar(13);
  star.surface.position.set(-82, 46, -120);
  spinning.push({ object: star.surface, axis: new Vector3(0, 1, 0), speed: 0.02 });
  group.add(star.surface);

  // ─── Further out: nothing here shows until you go looking ────────────────────
  // Where each sits on the map of space (see "Moving space"), at depth `z`.
  const onMap = (x: number, y: number, z: number): [number, number, number] => {
    const k = (DEFAULT_HEAD_Z_CM - z) / (DEFAULT_HEAD_Z_CM - saturnSystem.position.z);
    return [x * k, y * k, z];
  };
  const mercury = addPlanet("mercury", 2, onMap(-23, 26, -70), { haze: 0x000000, hazeAmount: 0, grain: 0.6 }, 0.1, 7, true);
  const addMoon = (kind: "ice" | "sulphur" | "frost" | "heart", at: [number, number, number], radius = 2.2) => {
    const moon = new Mesh(...own(sphere, new MeshStandardMaterial({ roughness: kind === "sulphur" ? 1 : 0.62 })));
    paintMoon(moon.material, kind, clock);
    moon.scale.setScalar(radius);
    moon.position.set(...at);
    spinning.push({ object: moon, axis: new Vector3(0, 1, 0), speed: 0.03 });
    group.add(moon);
    return moon;
  };
  const io = addMoon("sulphur", onMap(-41, 4, -72));
  const europa = addMoon("ice", onMap(-44, -15, -76));
  // The one they stopped counting, as far from everybody as it can get.
  const pluto = addMoon("heart", onMap(-61, -31, -84), 0.4);
  spinning.pop(); // it turns when it feels like it
  const mood = createPluto(pluto);
  // Saturn's own snowball, close to the glass.
  const enceladus = addMoon("frost", [5.6, -2.6, -3], 0.9);
  enceladus.material.bumpMap = moon.material.bumpMap;
  enceladus.material.bumpScale = 5;
  enceladus.castShadow = true;
  const addSight = ({ object, geometries: g, materials: m }: Sight, scale: number, at: [number, number, number]): Object3D => {
    geometries.push(...g);
    materials.push(...m);
    object.scale.setScalar(scale);
    object.position.set(...at);
    group.add(object);
    return object;
  };
  const abyss = createBlackHole(sphere, clock);
  const blackHole = addSight(abyss, 9, onMap(54, 6, -80));
  blackHole.rotation.set(0.2, 0, -0.32);
  const galaxyLight = { value: 1 };
  const galaxy = addSight(createGalaxy(createRandom(11), clock, galaxyLight), 9, onMap(30, -31, -100));
  galaxy.rotation.set(-0.95, 0.3, 0.2);

  const inner = 5.4;
  const outer = 10.5;
  const ringGeometry = new RingGeometry(inner, outer, 256, 1);
  const ringPosition = ringGeometry.getAttribute("position");
  const ringUv = ringGeometry.getAttribute("uv");
  for (let i = 0; i < ringPosition.count; i++) {
    const r = Math.hypot(ringPosition.getX(i), ringPosition.getY(i));
    ringUv.setXY(i, (r - inner) / (outer - inner), 0.5);
  }
  const ringMap = load("saturn-ring");
  const ring = new Mesh(
    ...own(
      ringGeometry,
      new MeshStandardMaterial({
        map: ringMap,
        transparent: true,
        side: DoubleSide,
        roughness: 1,
        depthWrite: false,
      }),
    ),
  );
  ring.rotation.set(-Math.PI / 2 + 0.36, 0.2, 0);
  ring.receiveShadow = true;
  saturnSystem.add(ring);

  // ─── Asteroids ──────────────────────────────────────────────────────────────
  /** Everything loose around you, which rushes past when you fly on ahead. */
  const foreground = new Group();
  group.add(foreground);
  const rockMaterial = new MeshStandardMaterial({ roughness: 1 });
  dressRock(rockMaterial, clock);
  const makeRock = (detail: number): BufferGeometry => {
    const geometry = new SphereGeometry(1, detail, Math.round(detail * 0.7));
    const position = geometry.getAttribute("position");
    const waves = Array.from({ length: 14 }, (_, i) => ({
      direction: new Vector3(range(-1, 1), range(-1, 1), range(-1, 1)).normalize(),
      frequency: 0.5 + i * 0.32,
      phase: range(0, 6.28),
      size: 0.13 / (1 + i * 0.75),
    }));
    const craters = Array.from({ length: 9 }, () => ({
      centre: new Vector3(range(-1, 1), range(-1, 1), range(-1, 1)).normalize(),
      radius: range(0.2, 0.6),
    }));
    const p = new Vector3();
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).normalize();
      let r = 1;
      for (const w of waves) r += Math.sin(p.dot(w.direction) * w.frequency * 3 + w.phase) * w.size;
      for (const c of craters) {
        const d = p.distanceTo(c.centre) / c.radius;
        if (d < 1) r -= (1 - d * d) * c.radius * 0.3;
      }
      position.setXYZ(i, p.x * r, p.y * r * 0.82, p.z * r);
    }
    geometry.computeVertexNormals();
    return geometry;
  };
  const bigRocks = [makeRock(96), makeRock(96), makeRock(96)];
  const allRocks: Object3D[] = [];
  const addRock = (radius: number, at: [number, number, number]): Object3D => {
    const rock = new Mesh(...own(bigRocks[Math.floor(random() * bigRocks.length)]!, rockMaterial));
    rock.scale.setScalar(radius);
    rock.position.set(...at);
    rock.rotation.set(range(0, 6), range(0, 6), range(0, 6));
    rock.castShadow = rock.receiveShadow = true;
    spinning.push({
      object: rock,
      axis: new Vector3(range(-1, 1), range(-1, 1), range(-1, 1)).normalize(),
      speed: range(0.03, 0.14) / Math.max(radius, 0.5),
    });
    foreground.add(rock);
    allRocks.push(rock);
    return rock;
  };

  const nucleus = new Mesh(...own(bigRocks[1]!, rockMaterial));
  nucleus.scale.set(0.6, 0.42, 0.44);
  spinning.push({ object: nucleus, axis: new Vector3(0.3, 1, 0.2).normalize(), speed: 0.09 });
  const comet = addSight(createComet(nucleus, sphere, clock), 1, onMap(34, 24, -70));

  // The walls: big rocks from the screen's edge back into the distance.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const z = -5 - i * 7;
      const view = halfViewAt(z);
      const radius = range(1.5, 3.4) * (1 + i * 0.07);
      addRock(radius, [side * (view.w * range(1.03, 1.25) + radius * 0.35), view.h * range(-0.95, 0.6), z]);
    }
  }
  // A few out in front of the screen.
  const nearRocks = [
    addRock(0.55, [-7.4, -4.2, 7]),
    addRock(0.4, [4.2, 5, 9]),
    addRock(0.7, [-4.4, 5.6, 2]),
  ];

  // The floor: a stream of rubble running away from you underneath.
  const rubble = new InstancedMesh(...own(makeRock(20), rockMaterial), 700);
  const placer = new Object3D();
  const rubbleEdges: number[] = [];
  for (let i = 0; i < rubble.count; i++) {
    const z = -4 - Math.pow(random(), 0.8) * 100;
    const view = halfViewAt(z);
    placer.position.set(
      view.w * range(-1.3, 1.3),
      -view.h * (0.88 + Math.pow(random(), 1.6) * 0.45) + Math.sin(z * 0.16) * 0.8,
      z,
    );
    placer.rotation.set(range(0, 6), range(0, 6), range(0, 6));
    placer.scale.setScalar(0.1 + Math.pow(random(), 4) * 1.1);
    placer.updateMatrix();
    rubble.setMatrixAt(i, placer.matrix);
    rubbleEdges.push(view.w * 1.3);
  }
  rubble.castShadow = rubble.receiveShadow = true;
  rubble.frustumCulled = false;
  foreground.add(rubble);

  // ─── Stars, dust and the far sky ────────────────────────────────────────────
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, "rgba(255,255,255,1)");
  glow.addColorStop(0.25, "rgba(255,255,255,0.7)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  const dot = new CanvasTexture(canvas);
  textures.push(dot);

  const addPoints = (
    count: number, near: number, far: number, size: number, color: number, opacity: number,
  ): Points => {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const z = range(far, near);
      const view = halfViewAt(z);
      positions.set([view.w * range(-1.8, 1.8), view.h * range(-1.8, 1.8), z], i * 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    const material = new PointsMaterial({
      map: dot, size, color, opacity, transparent: true, depthWrite: false,
    });
    driftPoints(material, clock, 1.6);
    const points = new Points(...own(geometry, material));
    foreground.add(points);
    return points;
  };
  const starShift = new Vector2();
  /** Dark until you arrive. */
  const skyLight = { value: 1 };
  const nearStars = createStars(
    1300,
    random,
    () => {
      const z = range(-160, -110);
      const view = halfViewAt(z);
      return { position: new Vector3(view.w * range(-1.9, 1.9), view.h * range(-1.9, 1.9), z), strength: 1 };
    },
    { shift: starShift, width: (DESIGN_WIDTH_CM / 2) * 1.9, height: (DESIGN_HEIGHT_CM / 2) * 1.9, eyeZ: DEFAULT_HEAD_Z_CM },
    skyLight,
  );
  geometries.push(nearStars.geometry);
  materials.push(nearStars.material);
  group.add(nearStars.points);
  const dust = addPoints(300, 6, -70, 0.09, 0xc9b8a4, 0.35);

  const nebula = createNebula(renderer, software ? 1024 : 4096, skyLight);
  const sky = new Mesh(...own(new SphereGeometry(230, 48, 32), nebula.material));
  const skyPivot = new Group();
  skyPivot.position.z = 50;
  skyPivot.add(sky);
  // The far stars crowd together along the Milky Way.
  const farStars = createStars(16000, random, () => {
    const position = new Vector3();
    let band = 0;
    do {
      position.set(range(-1, 1), range(-0.75, 0.75), -1).normalize();
      band = Math.exp(-Math.pow(position.dot(GALAXY_POLE), 2) * 30);
    } while (random() > 0.22 + 0.78 * band);
    return { position: position.multiplyScalar(220), strength: 0.3 };
  }, null, skyLight);
  geometries.push(farStars.geometry);
  materials.push(farStars.material);
  skyPivot.add(farStars.points);
  group.add(skyPivot);

  const meteors = createMeteors();
  geometries.push(meteors.geometry);
  materials.push(meteors.material);
  group.add(meteors.object);

  // ─── Moving space ───────────────────────────────────────────────────────────
  // Every planet has a spot on a flat map, in cm as seen at Saturn's depth. The
  // one you bring to the middle comes forward to where Saturn starts, at `size`.
  // The opening view is arranged by hand, so planets only spread out to their
  // map spots as Saturn leaves the middle.
  const heroAt = saturnSystem.position.clone();
  const heroDistance = DEFAULT_HEAD_Z_CM - heroAt.z;
  const stop = (object: Object3D, x: number, y: number, size: number, z = heroAt.z) => {
    const home = object.position.clone();
    const scale = object.scale.x;
    const k = heroDistance / (DEFAULT_HEAD_Z_CM - home.z);
    return {
      object, x, y, size, z, scale,
      homeX: home.x * k, homeY: home.y * k, homeZ: home.z,
      awayZ: Math.min(home.z, -55), awayScale: object === saturnSystem ? 1 : Math.max(scale, 2),
    };
  };
  const saturnStop = { ...stop(saturnSystem, heroAt.x, heroAt.y, 1), awayZ: -75 };
  const sunStop = { ...stop(star.surface, -42, 24, 6), awayScale: 13 };
  const earthStop = stop(earth, 17, 7, 5);
  const holeStop = stop(blackHole, 54, 6, 14, -34);
  const plutoStop = { ...stop(pluto, -61, -31, 1.5), awayScale: 0.5 };
  const stops = [
    saturnStop,
    stop(jupiter, -19, 8, 6.4, -32),
    earthStop,
    stop(uranus, 6, 19, 4.6),
    stop(venus, -26, -7, 4.6),
    stop(neptune, -10, -15, 4.6),
    stop(enceladus, 8, -12, 3.6),
    stop(mars, 24, -8, 4.2),
    sunStop,
    stop(mercury, -23, 26, 4.2),
    stop(io, -41, 4, 4.4),
    stop(europa, -44, -15, 4.4),
    stop(comet, 34, 24, 1.8),
    holeStop,
    stop(galaxy, 30, -31, 15, -40),
    plutoStop,
  ];
  const travel = createTravel(stops, heroAt);
  let arrangedX = heroAt.x;
  let arrangedY = heroAt.y;
  let arrangedZoom = 1;

  const arrange = (force = false): void => {
    const { x, y } = travel.at;
    const { zoom } = travel;
    if (!force && x === arrangedX && y === arrangedY && zoom === arrangedZoom) return;
    arrangedZoom = zoom;
    arrangedX = x;
    arrangedY = y;
    const mix = (from: number, to: number, k: number): number => from + (to - from) * k;
    // Zooming out shows the whole map, so nothing stays hidden behind Saturn.
    const opening = travel.nearness(saturnStop) * clamp(2 * zoom - 1, 0, 1);
    for (const s of stops) {
      const near = travel.nearness(s);
      const isSaturn = s === saturnStop;
      const z = mix(isSaturn ? s.awayZ : mix(s.awayZ, s.homeZ, opening), s.z, near);
      const k = (DEFAULT_HEAD_Z_CM - z) / heroDistance;
      s.object.position.set(
        (heroAt.x + (mix(s.x, s.homeX, isSaturn ? 0 : opening) - x) * zoom) * k,
        (heroAt.y + (mix(s.y, s.homeY, isSaturn ? 0 : opening) - y) * zoom) * k,
        z,
      );
      s.object.scale.setScalar(mix(mix(s.awayScale, s.scale, opening), s.size, near) * zoom);
    }

    sunGlow.position.copy(star.surface.position);
    sunGlow.intensity = 45 * travel.nearness(sunStop);

    const movedX = x - heroAt.x;
    const movedY = y - heroAt.y;
    // Stars are further off, so they move less.
    starShift.set(movedX * 0.8, movedY * 0.8);
    skyPivot.rotation.set(-movedY * 0.004, movedX * 0.004, 0);
  };

  // ─── The Moon's path ────────────────────────────────────────────────────────
  // Far closer than the real one, which would be off the screen. The path leans,
  // so it passes over and under Earth more often than across it.
  const moonOffset = new Vector3();
  const moonPath = new Quaternion().setFromEuler(new Euler(0.42, 0, -0.2));
  let moonAngle = -0.55;
  const moveMoon = (dt: number): void => {
    const turned = (dt * Math.PI * 2) / MOON_ROUND_SECONDS;
    moonAngle += turned;
    // One turn each time round, like the real one, unless you have spun it yourself.
    moon.rotateY(turned);
    const reach = earth.scale.x * 2.9;
    moonOffset.set(Math.cos(moonAngle) * reach, 0, -Math.sin(moonAngle) * reach).applyQuaternion(moonPath);
    moon.position.copy(earth.position).add(moonOffset);
    moon.scale.setScalar(earth.scale.x * 0.273); // its real size next to Earth
  };

  // ─── What has no business being here ─────────────────────────────────────────
  const danfo = createSpaceDanfo(halfViewAt(DANFO_Z));
  foreground.add(danfo.root);
  const sandal = createSpaceSandal(halfViewAt(-13).w);
  group.add(sandal.root);
  const kite = createSpaceKite();
  saturnSystem.add(kite.root);
  // On the Moon's far side, with just its horns over the edge until the Moon comes round to you.
  moveMoon(0);
  const goat = createGoat(plainly, () => new MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  for (const mesh of goat.meshes) mesh.castShadow = true;
  const goatUp = new Vector3(0.62, 0.58, -0.62).normalize().applyQuaternion(moon.quaternion.clone().invert());
  goat.root.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), goatUp).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.9));
  goat.root.position.copy(goatUp).multiplyScalar(0.985);
  goat.root.scale.setScalar(0.5);
  moon.add(goat.root);
  const crossing = createCrossing(danfo, goat, kite, halfViewAt(CROSSING_Z).w * 1.2 + 3);
  foreground.add(crossing.path);
  const [goatAt, goatFacing] = [new Vector3(), new Vector3()];
  let goatSeen = 0;
  /** True once each time it comes round to face you, close enough to make out. */
  const meetGoat = (dt: number, camera: PerspectiveCamera): boolean => {
    if (crossing.goatOut) return false;
    goat.root.getWorldPosition(goatAt);
    moon.getWorldPosition(goatFacing).sub(goatAt).negate().normalize();
    const facing = goatFacing.dot(goatAt.sub(camera.position).normalize().negate());
    const before = goatSeen;
    goatSeen = facing > 0.12 && travel.nearness(earthStop) > 0.7 ? goatSeen + dt : 0;
    return before < 0.9 && goatSeen >= 0.9;
  };

  const belt = createBelt(rubble, rubbleEdges, heroDistance, { object: blackHole, streaks: abyss.streaks, flare: abyss.flare });
  /** Big rocks on their way into the black hole, or not yet back from it. */
  const lost = new Map<Object3D, { home: Vector3; size: number; backIn: number }>();
  const bringBack = (dt: number): void => {
    for (const [rock, { home, size, backIn }] of lost) {
      const left = backIn - dt;
      lost.set(rock, { home, size, backIn: left });
      if (left > 0) continue;
      // It comes back small and far off, so it never pops into view.
      const k = clamp(-left / ROCK_RETURN_SECONDS, 0, 1);
      const eased = k * k * (3 - 2 * k);
      rock.position.copy(home);
      rock.scale.setScalar(Math.max(size * eased, 0.0001));
      if (k === 1) lost.delete(rock);
    }
  };

  const flow = (dt: number, camera: PerspectiveCamera, hands: ReadonlyArray<HandPose | null> = [], holdingHole = false): number => {
    moveMoon(dt);
    bringBack(dt);
    if (moon.visible || crossing.goatOut) goat.update(dt, camera.position);
    const movedX = travel.at.x - heroAt.x;
    // Going down, the belt must not climb over what you came to see, and it
    // makes room for a planet that has grown past it.
    const dropY = Math.max(travel.at.y - heroAt.y, -8) * 0.2 + Math.max(travel.zoom - 1, 0) * 4;
    kite.update(dt);
    danfo.update(dt, movedX, dropY);
    crossing.update(dt, movedX, dropY);
    return belt.update(dt, {
      camera,
      hands,
      movedX,
      dropY,
      hunger: travel.nearness(holeStop),
      holdingHole,
    });
  };

  // ─── Going down to Earth ────────────────────────────────────────────────────
  const dive = createEarthDive();
  const diveFrom = new Vector3();
  const earthWas = new Quaternion();
  const noTurn = new Quaternion();
  const skyTurn = new Quaternion();
  let departed = 0;
  /** Seconds here without going down. */
  let searching = 0;
  /** How strongly Earth turns its dark side with the light towards you. */
  let turning = 0;
  let turnedByHand = 0;

  const faceLight = (dt: number, handled: boolean): void => {
    searching += dt;
    turnedByHand = handled ? 1.5 : Math.max(0, turnedByHand - dt);
    const near = travel.nearness(earthStop);
    const wanted = turnedByHand > 0 ? 0 : Math.max(near * near, smooth(50, 60, searching));
    turning += (wanted - turning) * (1 - Math.exp(-dt / 0.5));
    if (turning > 0.001) earth.quaternion.slerp(EARTH_FACING, 1 - Math.exp(-dt * 1.7 * turning));
    // Small at first; the longer it goes unnoticed, the more it stands out.
    const notice = smooth(20, 80, searching);
    const lit = blink(clock.value);
    beacon.set(26 + 26 * near + 34 * notice * lit, (0.16 + lit * (1 + 0.8 * notice)) * (0.75 + 0.45 * near));
  };

  /** Part-way to the ground: 0 leaves space as it was. */
  const depart = (way: number): void => {
    if (way === 0 && departed === 0) return;
    if (departed === 0) earthWas.copy(earth.quaternion);
    departed = way;
    arrange(true);
    moveMoon(0);
    dive.update(way, diveFrom.copy(earth.position), earth.scale.x);
    // The Moon keeps its place beside Earth as it grows, and is off the screen before the cloud.
    const grown = dive.radius / earth.scale.x;
    moon.visible = way < 0.26;
    moon.position.set(dive.centre.x + moonOffset.x * grown, dive.centre.y + moonOffset.y * grown, dive.centre.z + Math.min(moonOffset.z, 0));
    moon.scale.multiplyScalar(grown);
    earth.position.copy(dive.centre);
    earth.scale.setScalar(dive.radius);
    earth.quaternion.slerpQuaternions(earthWas, EARTH_FACING, smooth(0, 0.12, way)).premultiply(dive.round);
    // Lying flat on the ground this close, the light would be cut in half by it.
    beacon.material.depthTest = way < 0.1;
    earth.castShadow = way === 0;
    earthSun.value.copy(SUN_DIRECTION).applyQuaternion(dive.round);
    earthClose.value = smooth(0.12, 0.34, way);
    // The rim burns brighter as you skim it, and the day is behind you by the time you reach the cloud.
    const behind = 1 - smooth(0.25, 0.35, way);
    earthAir.value = (1 + 1.8 * smooth(0.06, 0.22, way)) * behind;
    sun.intensity = SUNLIGHT * behind;
    beacon.set(52 + 90 * smooth(0.05, 0.4, way), 0.5 + blink(clock.value) + 1.2 * smooth(0.05, 0.3, way));
    sun.position.copy(sun.target.position).addScaledVector(earthSun.value, 98.6);

    const speed = smooth(0, 0.36, way) * way;
    foreground.position.z = speed * 620;
    foreground.scale.set(1 + speed * 1.6, 1 + speed * 1.6, 1);
    for (const s of stops) {
      if (s === earthStop) continue;
      s.object.visible = way < 0.26;
      s.object.position.x += (s.object.position.x - diveFrom.x) * way * 14;
      s.object.position.y += (s.object.position.y - diveFrom.y) * way * 14;
    }
    skyPivot.quaternion.premultiply(skyTurn.slerpQuaternions(noTurn, dive.round, 0.3));
  };

  /**
   * Still this far off, in cm: everything is where it belongs, seen from further
   * back. Shrunk towards the middle rather than moved, so it stays in range.
   */
  const approach = (away: number, light: number): void => {
    arrange(true);
    moveMoon(0);
    skyLight.value = light;
    meteors.object.visible = away === 0;
    for (const object of [...stops.map((s) => s.object), moon]) {
      const { position } = object;
      const distance = DEFAULT_HEAD_Z_CM - position.z;
      const small = distance / (distance + away);
      object.visible = away < 4000;
      position.x *= small;
      position.y *= small;
      object.scale.multiplyScalar(small);
    }
    // Its stars never draw smaller than a dot, so they dim instead as they crowd together.
    galaxyLight.value = Math.pow(160 / (160 + away), 2);
    foreground.scale.setScalar(DEFAULT_HEAD_Z_CM / (DEFAULT_HEAD_Z_CM + away));
    foreground.visible = away < 4000;
    dust.visible = away < 40;
  };

  const places: SoundPlaces = {
    planets: [jupiter, saturn, earth, uranus, venus, mars, neptune, enceladus],
    hero: saturn,
    rocks: nearRocks,
  };

  const grabbables: Array<Grabbable & { home?: Vector3 }> = [
    { object: saturnSystem, loose: false, solid: saturn.scale.x, reach: 6, extra: ring },
    ...[jupiter, earth, uranus, venus, mars, neptune, moon, enceladus, star.surface, mercury, io, europa, pluto].map((object) => ({
      object, loose: false, solid: 1, reach: 1.15,
    })),
    { object: nucleus, loose: false, solid: 1.2, reach: 3.5 },
    { object: blackHole, loose: false, solid: 0.45, reach: 0.75 },
    { object: galaxy, loose: false, solid: 0.35, reach: 0.6 },
    ...allRocks.map((object) => ({ object, loose: true, solid: 1, reach: 1.15, home: object.position.clone(), away: () => lost.has(object) })),
    { object: danfo.object, loose: true, solid: 4.2, reach: 5.4, away: danfo.away },
    { object: sandal.object, loose: true, solid: 1.6, reach: 2.6, away: sandal.away },
  ];

  return {
    group,
    ready: nebula.painted,
    places,
    grabbables,
    /** Fit the box to the screen, so its walls start at the edges. Upright phones get a closer look. */
    fit(widthCm: number, heightCm: number): void {
      group.scale.setScalar(Math.max(widthCm, heightCm * 0.6) / DESIGN_WIDTH_CM);
    },
    kite,
    pluto,
    pokePluto: mood.poke,
    /** True when it has just turned its back on you. */
    sulk: (dt: number, held: boolean): boolean => mood.update(dt, travel.nearness(plutoStop), held),
    /** Fly to whatever this is, if it is a place on the map. */
    visit(object: Object3D): boolean {
      const place = stops.find((s) => s.object === object || (object === nucleus && s.object === comet));
      if (place) travel.visit(place);
      else if (object === moon) travel.visit(earthStop);
      return place !== undefined || object === moon;
    },
    get atPluto(): boolean {
      return travel.nearness(plutoStop) > 0.9;
    },
    /** The black hole is in the middle of the view. */
    get atHole(): boolean {
      return travel.nearness(holeStop) > 0.9;
    },
    blackHole,
    feed(): void {
      belt.feed();
      sandal.fill(1);
    },
    sandal,
    /** Let go of a big rock near the black hole, and it is gone. */
    letGo(rock: Object3D): void {
      if (travel.nearness(holeStop) < 0.6 || lost.has(rock)) return;
      const home = grabbables.find((g) => g.object === rock)?.home;
      // The danfo has survived worse.
      if (!home) return;
      lost.set(rock, { home, size: rock.scale.x, backIn: Infinity });
      belt.drop(rock, () => {
        lost.set(rock, { ...lost.get(rock)!, backIn: ROCK_GONE_SECONDS });
        sandal.fill(1.4);
      });
    },
    travel,
    earth,
    moon,
    danfo,
    goat,
    meetGoat,
    /** Earth is in the middle and has come to rest there. */
    get atEarth(): boolean {
      return travel.nearness(earthStop) > 0.985;
    },
    toEarth(): void {
      travel.visit(earthStop);
    },
    faceLight,
    /** The Moon and the belt keep going, whatever you are doing. */
    flow,
    depart,
    approach,
    get loaded(): boolean {
      return toLoad === 0;
    },
    /** Through the telescope it is Saturn you come to. */
    toSaturn(late: number | null): void {
      travel.put(saturnStop);
      if (late === null) crossing.stop();
      else crossing.begin(late, travel.at.x - heroAt.x);
    },
    crossing,
    /** For the way back: Earth is in the middle, already turned the right way. */
    settle(): void {
      travel.put(earthStop);
      earth.quaternion.copy(EARTH_FACING);
      earthWas.copy(EARTH_FACING);
      searching = 0;
    },
    update(dt: number): void {
      clock.value += dt;
      meteors.update(dt);
      for (const s of spinning) s.object.rotateOnAxis(s.axis, s.speed * dt);
    },
    /**
     * Pull space by a share of the screen, or zoom; left alone it glides to rest. Returns how far
     * past the closest zoom you went, and the size of anything the black hole swallowed.
     */
    move(dt: number, camera: PerspectiveCamera, hands: ReadonlyArray<HandPose | null>, { space: pull, zoom, interrupted, held }: GrabEvents) {
      const reach = heroDistance / group.scale.x / travel.zoom;
      if (interrupted) travel.halt();
      const past = travel.updateZoom(dt, zoom);
      travel.update(dt, pull && {
        x: (pull.x * reach) / camera.projectionMatrix.elements[0]!,
        y: (pull.y * reach) / camera.projectionMatrix.elements[5]!,
        seen: pull.seen,
      });
      arrange();
      const swallowed = flow(dt, camera, hands, held === blackHole);
      if (held === blackHole) sandal.fill(0.45 * dt);
      const burped = sandal.update(dt, blackHole.position, travel.nearness(holeStop));
      if (burped) abyss.flare.value = 2;
      return { past, swallowed, burped };
    },
    dispose(): void {
      disposed = true;
      group.removeFromParent();
      sun.shadow.map?.dispose();
      rubble.dispose();
      nebula.dispose();
      danfo.dispose();
      sandal.dispose();
      kite.dispose();
      goat.dispose();
      for (const item of [...geometries, ...materials, ...textures]) item.dispose();
    },
  };
};

const SOUND_FADE_SECONDS = 1.8;

const SUNLIGHT = 2.3;

/** How hard to push past the closest view of Earth before you fall, as zoom. */
const PUSH_NEEDED = Math.log(1.75);

/**
 * three draws every shadow with one material of its own, built afresh for one thing, for many,
 * for whatever has a picture on it, and again for whether the last picture had any lights.
 * Coming up from somewhere without them, that would stop the first picture of space. So have
 * each kind built in the background, then use it once on a tiny stage.
 */
const rehearseShadows = async ({ renderer, camera, build }: AppContext, group: Object3D, current: () => boolean): Promise<void> => {
  const lights: Object3D[] = [];
  group.traverse((object) => {
    if (!(object instanceof Light)) return;
    const light = object.clone(false);
    if (light instanceof DirectionalLight) light.shadow.mapSize.set(4, 4);
    lights.push(light);
  });
  const flat = new PlaneGeometry();
  // The same as three's own, so it finds these when it looks for them. Kept, or they would go too.
  const plain = new MeshDepthMaterial({ side: BackSide, shadowSide: BackSide });
  const pictured = new MeshDepthMaterial({ side: BackSide, shadowSide: BackSide, map: new Texture() });
  // In the first picture three knows something casts a shadow but has counted no lights. It never counts this kind.
  const unlit = new AmbientLight(0x000000);
  unlit.castShadow = true;
  const kinds = [new InstancedMesh(flat, plain, 1), new Mesh(flat, plain), new Mesh(flat, pictured)];
  for (const mesh of kinds) mesh.castShadow = true;
  await build(new Group().add(...kinds, unlit));
  await build(new Group().add(...kinds, ...lights));

  const small = new WebGLRenderTarget(4, 4, { type: HalfFloatType });
  for (const mesh of kinds) {
    mesh.frustumCulled = false;
    const stage = new Scene().add(mesh, ...lights);
    // A stage has no lights in its first picture and has them in its second.
    for (let picture = 0; picture < 2 && current(); picture++) {
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(small);
      renderer.render(stage, camera);
      renderer.setRenderTarget(before);
      await new Promise((resolve) => window.setTimeout(resolve, 30));
    }
  }
  for (const light of lights) if (light instanceof DirectionalLight) light.dispose();
  small.dispose();
};

export interface SpaceWorld extends SceneModule {
  /** Gets ready out of sight, instead of `init`, for someone who began further in. Asleep when it is done. */
  follow(ctx: AppContext, size: ViewportSize): Promise<void>;
  /** Move Earth to the middle. Says whether it is there. */
  toEarth(): boolean;
  /**
   * Be at Saturn already. Something you know may go across it, `late` seconds later than it would
   * through a clear sky; null for nothing at all.
   */
  toSaturn(late: number | null): void;
  /** Something is going across Saturn. */
  readonly crossing: boolean;
  sleep(asleep: boolean): void;
  /** Part-way down to Earth, 0 to 1. */
  depart(way: number): void;
  /** Still this far off, in cm, on the way in from the first page; `light` is how much of the sky shows. */
  approach(away: number, light: number): void;
  /** How big everything is drawn, to fit the screen. */
  readonly size: number;
  /** Every picture is here and ready to draw. */
  readonly ready: boolean;
}

/** `goIn` is called when you go down to Earth; it says whether you can yet. */
export const createSpaceWorld = (goIn: () => boolean): SpaceWorld => {
  let ctx: AppContext | null = null;
  let scene: ReturnType<typeof createScene> | null = null;
  let sound: ReturnType<typeof createSpaceSound> | null = null;
  let grab: ReturnType<typeof createGrab> | null = null;
  let grabSwitch: ReturnType<typeof createGrabSwitch> | null = null;
  let presence = 0;
  let way = 0;
  let away = 0;
  let light = 1;
  let approaching = false;
  /** Has been in the scene, and can be drawn without stopping anything. */
  let joined = false;
  let strain = 0;
  const push = createPush(PUSH_NEEDED);
  const earthWas = new Quaternion();
  let calls: Voice<ReturnType<typeof createCalls>> | null = null;
  const fidgets = createFidgets([
    () => {
      if (!scene || scene.danfo.away()) return false;
      scene.danfo.hoot();
      calls?.playing?.horn(-0.3, 0.16);
      return true;
    },
    () => {
      if (!scene?.moon.visible) return false;
      scene.goat.bleat();
      calls?.playing?.bleat(0.4, 0.14);
      return true;
    },
  ]);
  const hoot = (pan: number): void => {
    scene?.danfo.hoot();
    calls?.playing?.horn(pan, 0.8);
    find("danfo");
  };

  const make = (context: AppContext): ReturnType<typeof createScene> => {
    ctx = context;
    ctx.renderer.shadowMap.enabled = true;
    const made = scene = createScene(ctx.renderer, ctx.software);
    sound = createSpaceSound(ctx.audio, scene.places);
    calls = ctx.audio.add(createCalls);
    calls.rest(true);
    grab = createGrab(scene.grabbables);
    grabSwitch = createGrabSwitch();
    return made;
  };
  const sleep = (asleep: boolean): void => {
    if (!scene || !ctx) return;
    scene.group.visible = !asleep;
    grabSwitch?.hide(asleep);
    if (!asleep) return;
    scene.settle();
    presence = 0;
    sound?.hush();
    ctx.renderer.domElement.style.cursor = "";
  };

  return {
    init(context) {
      const made = make(context);
      context.setBloom(spaceBloomProfile);
      context.scene.add(made.group);
      joined = true;
      return made.ready;
    },

    async follow(context, size) {
      const made = make(context);
      this.resize(size);
      grabSwitch?.hide(true);
      await made.ready;
      // Not in the scene yet, or its lights would fall on where you are.
      if (scene === made) await rehearseShadows(context, made.group, () => scene === made);
      if (scene === made) await context.warm(made.group);
      if (scene !== made) return;
      sleep(true);
      context.scene.add(made.group);
      joined = true;
    },

    toEarth() {
      scene?.toEarth();
      return scene?.atEarth ?? false;
    },

    toSaturn(late) {
      scene?.toSaturn(late);
    },

    get crossing() {
      return scene?.crossing.showing ?? false;
    },

    get ready() {
      return joined && scene !== null && scene.loaded;
    },

    get size() {
      return scene?.group.scale.x ?? 1;
    },

    approach(to, showing) {
      away = to;
      light = showing;
      approaching = true;
    },

    update(dt, { trackerStatus, hands, pointer = false, active = false, commands = [] }) {
      const done: Skill[] = [];
      scene?.update(dt);

      // Sound swells when you arrive and falls away when you leave.
      const here = (trackerStatus !== "no-face" || active) && way < 0.25 && away < 3000;
      presence = Math.min(1, Math.max(0, presence + (here ? dt : -dt) / SOUND_FADE_SECONDS));
      if (ctx && grab && grabSwitch) {
        const events = grab.update(dt, ctx.camera, hands ?? [], pointer ? "hold" : grabSwitch.mode, pointer);
        const { spin, grabbed, thrown } = events;
        const run = (command: Command): void => {
          if (!scene || !grab || !ctx) return;
          if (command.type === "visit") {
            if (scene.kite.at(command.x, command.y, ctx.camera)) {
              scene.kite.loop();
              calls?.playing?.pop(command.x);
              return;
            }
            const object = grab.at(command.x, command.y, ctx.camera);
            if (object === scene.danfo.object) hoot(command.x);
            else if (object === scene.sandal.object) calls?.playing?.pop(command.x);
            else if (object === scene.earth && scene.atEarth) goIn();
            else if (object === scene.pluto && scene.atPluto) scene.pokePluto();
            else if (object === scene.blackHole && scene.atHole) {
              scene.feed();
              sound?.toss(0.7, 0);
              done.push("feed");
            } else if (object && scene.visit(object)) done.push("visit");
          } else if (command.type === "hop" && !command.again) {
            scene.travel.hop(command.x, command.y);
            done.push("hop");
          } else if (command.type === "zoom") {
            const past = scene.travel.zoomBy(command.by);
            if (command.by > 1) push.nudge(scene.atEarth ? past : 0);
            done.push("zoom");
          } else if (command.type === "enter") {
            if (scene.atEarth) goIn();
          } else if (command.type === "home") scene.travel.home();
        };
        commands.forEach(run);
        if (thrown) scene?.letGo(thrown.object);
        if (grabbed && scene && events.held === scene.danfo.object) hoot(grabbed.pan);
        fidgets.update(dt, way === 0 && away === 0 && !active && !hands?.some(Boolean));
        if (scene && way === 0 && away === 0 && scene.meetGoat(dt, ctx.camera)) {
          find("moon-goat");
          scene.goat.bleat();
          calls?.playing?.bleat(0.3, 0.55);
        }
        if (scene && way === 0 && away === 0 && scene.sulk(dt, events.held === scene.pluto)) {
          calls?.playing?.sigh(0, 0.6);
          find("pluto");
        }
        if (scene && way === 0) {
          spun(scene.earth.quaternion.angleTo(earthWas), dt);
          earthWas.copy(scene.earth.quaternion);
          const { past, swallowed, burped } = scene.move(dt, ctx.camera, hands ?? [], events);
          if (burped) {
            calls?.playing?.burp(0, 0.9);
            find("sandal");
          }
          if (swallowed > 0.5) {
            sound?.toss(1, 0);
            sound?.grab(12, 0);
          }
          scene.depart(0);
          if (approaching) {
            scene.approach(away, light);
            approaching = away > 0;
          }
          if (past > 0 && scene.atEarth) push.hold(past);
          const pushed = push.update(dt);
          if (pushed === 1 && goIn()) push.reset();
          // Eased, so it feels like leaning on something soft.
          strain += (pushed - strain) * (1 - Math.exp(-dt / 0.09));
          scene.travel.strain = strain < 0.001 ? 0 : strain;
          scene.faceLight(dt, events.holding === "thing" || spin.speed > 0.3);
        } else if (scene) {
          scene.flow(dt, ctx.camera);
          scene.depart(way);
        }
        ctx.renderer.domElement.style.cursor = events.holding ? "grabbing" : events.near ? "pointer" : "grab";
        if (events.space && Math.hypot(events.space.x, events.space.y) > 0.004) done.push("travel");
        if (events.holding === "thing" && spin.speed > 0.4) done.push("spin");
        if (events.zoom !== null && Math.abs(events.zoom - 1) > 0.1) done.push("zoom");
        if (grabbed) sound?.grab(grabbed.size, grabbed.pan);
        if (thrown) sound?.toss(thrown.force, thrown.pan);
        sound?.spin(spin.speed, spin.pan, dt);
      }
      if (ctx) sound?.update(dt, ctx.camera, presence * presence * (3 - 2 * presence));
      return done;
    },

    get offers() {
      return scene?.atHole ? "feed" as const : null;
    },

    depart(to) {
      way = to;
    },

    sleep,

    resize(size) {
      const screen = physicalScreenCm(size);
      scene?.fit(screen.width, screen.height);
    },

    dispose() {
      scene?.dispose();
      sound?.dispose();
      calls?.dispose();
      grab?.dispose();
      grabSwitch?.dispose();
      ctx?.setBloom(null);
      if (ctx) ctx.renderer.domElement.style.cursor = "";
      scene = sound = grab = grabSwitch = ctx = null;
    },
  };
};
