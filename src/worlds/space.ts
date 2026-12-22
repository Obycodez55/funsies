import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  InstancedMesh,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Points,
  PointLight,
  PointsMaterial,
  RingGeometry,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  Vector3,
} from "three";
import type { PerspectiveCamera, WebGLRenderer } from "three";
import { createSpaceSound, type SoundPlaces } from "../core/space-sound";
import { physicalScreenCm } from "../core/camera";
import { DEFAULT_HEAD_Z_CM } from "../shared/constants";
import { clamp } from "../shared/math";
import { spaceBloomProfile } from "../shared/postfx";
import type { AppContext, Command, SceneModule, Skill } from "../shared/types";
import { createGrab, type Grabbable, type GrabEvents } from "./grab";
import { createGrabSwitch } from "./grab-switch";
import {
  createAtmosphere, createNebula, createSun, dressPlanet, dressRock, driftPoints, GALAXY_POLE, SUN_DIRECTION,
  type PlanetLook,
} from "./space-look";
import {
  createBlackHole, createComet, createGalaxy, createMeteors, createStars, paintMoon, type Sight,
} from "./space-sights";
import { createTravel } from "./travel";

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

/** Cm a second. */
const RUBBLE_DRIFT = 0.22;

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

  const loader = new TextureLoader();
  const load = (file: string): Texture => {
    const texture = loader.load(`/textures/${file}`);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    textures.push(texture);
    return texture;
  };
  const own = <G extends BufferGeometry, M extends Material>(geometry: G, material: M): [G, M] => {
    if (!geometries.includes(geometry)) geometries.push(geometry);
    if (!materials.includes(material)) materials.push(material);
    return [geometry, material];
  };

  // ─── Light: one hard sun from the upper left, almost nothing in the shade ───
  const sun = new DirectionalLight(0xfff1dc, 2.3);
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
  const addPlanet = (file: string, radius: number, at: [number, number, number], look: PlanetLook, tilt = 0.2, relief = 0) => {
    const map = load(file);
    const planet = new Mesh(
      ...own(sphere, new MeshStandardMaterial({ map, roughness: 1, metalness: 0 })),
    );
    if (relief > 0) {
      planet.material.bumpMap = map;
      planet.material.bumpScale = relief;
    }
    dressPlanet(planet.material, look, clock);
    if (look.hazeAmount > 0.15) {
      const air = createAtmosphere(sphere, look.haze, look.hazeAmount * 0.9, look.clouds ? 0.07 : 0.05);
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
  const saturn = addPlanet("2k_saturn.jpg", 4.2, [0, 0, 0], { haze: 0xe8c48a, hazeAmount: 0.22, grain: 0.14, banded: true, flow: 0.002 });
  // Only Saturn takes shadows, for its rings. On the others, a rock's shadow
  // looks like a hole as they slide past.
  saturn.receiveShadow = true;
  saturnSystem.add(saturn);
  group.add(saturnSystem);
  const mars = addPlanet("2k_mars.jpg", 1.7, [2.15, 1.2, -62], { haze: 0xe0a184, hazeAmount: 0.3, grain: 0.5 }, 0.2, 5);
  mars.material.color.setRGB(0.84, 0.93, 1.1);
  const neptune = addPlanet("2k_neptune.jpg", 1.5, [-5, 1.1, -48], { haze: 0x5b8cff, hazeAmount: 0.4, grain: 0.14, banded: true, flow: 0.004 });
  neptune.material.color.setRGB(3, 2.3, 1.6); // its texture is very dark
  const earth = addPlanet("2k_earth_daymap.jpg", 2.8, [17, 8, -58], {
    haze: 0x4f9dff, hazeAmount: 0.75, grain: 0.35,
    clouds: load("2k_earth_clouds.jpg"), lights: load("2k_earth_nightmap.jpg"),
  }, 0.4);
  const jupiter = addPlanet("2k_jupiter.jpg", 8, [-29, 12.5, -105], { haze: 0xd8b590, hazeAmount: 0.2, grain: 0.25, banded: true, flow: 0.0035 });
  const moon = addPlanet("2k_moon.jpg", 0.9, [5.6, -2.6, -3], { haze: 0x000000, hazeAmount: 0, grain: 0.6 }, 0.2, 7);
  // Just out of sight until you move: right for Venus, down for Uranus.
  const venus = addPlanet("2k_venus_atmosphere.jpg", 2.6, [-39, -7, -80], { haze: 0xffd98f, hazeAmount: 0.55, grain: 0.16, banded: true, flow: 0.004 });
  const uranus = addPlanet("2k_uranus.jpg", 2.6, [7, 23, -75], { haze: 0xa8f0ee, hazeAmount: 0.45, grain: 0.08, banded: true });

  // The Sun sits where its light comes from: far off to the upper left.
  const star = createSun(sphere, load("2k_sun.jpg"), clock);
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
  const mercury = addPlanet("2k_mercury.jpg", 2, onMap(-23, 26, -70), { haze: 0x000000, hazeAmount: 0, grain: 0.6 }, 0.1, 7);
  const addMoon = (kind: "ice" | "sulphur", at: [number, number, number]): Mesh => {
    const moon = new Mesh(...own(sphere, new MeshStandardMaterial({ roughness: kind === "ice" ? 0.62 : 1 })));
    paintMoon(moon.material, kind, clock);
    moon.scale.setScalar(2.2);
    moon.position.set(...at);
    spinning.push({ object: moon, axis: new Vector3(0, 1, 0), speed: 0.03 });
    group.add(moon);
    return moon;
  };
  const io = addMoon("sulphur", onMap(-41, 4, -72));
  const europa = addMoon("ice", onMap(-44, -15, -76));
  const addSight = ({ object, geometries: g, materials: m }: Sight, scale: number, at: [number, number, number]): Object3D => {
    geometries.push(...g);
    materials.push(...m);
    object.scale.setScalar(scale);
    object.position.set(...at);
    group.add(object);
    return object;
  };
  const blackHole = addSight(createBlackHole(sphere, clock), 9, onMap(54, 6, -80));
  blackHole.rotation.set(0.2, 0, -0.32);
  const galaxy = addSight(createGalaxy(createRandom(11), clock), 9, onMap(30, -31, -100));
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
  const ringMap = load("2k_saturn_ring_alpha.png");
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
      speed: range(0.01, 0.05) / Math.max(radius, 0.5),
    });
    group.add(rock);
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
  const rubbleHome: Vector3[] = [];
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
    rubbleHome.push(placer.position.clone());
  }
  rubble.castShadow = rubble.receiveShadow = true;
  rubble.frustumCulled = false;
  group.add(rubble);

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
  ): void => {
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
    group.add(new Points(...own(geometry, material)));
  };
  const starShift = new Vector2();
  const nearStars = createStars(
    1300,
    random,
    () => {
      const z = range(-160, -110);
      const view = halfViewAt(z);
      return { position: new Vector3(view.w * range(-1.9, 1.9), view.h * range(-1.9, 1.9), z), strength: 1 };
    },
    { shift: starShift, width: (DESIGN_WIDTH_CM / 2) * 1.9, height: (DESIGN_HEIGHT_CM / 2) * 1.9, eyeZ: DEFAULT_HEAD_Z_CM },
  );
  geometries.push(nearStars.geometry);
  materials.push(nearStars.material);
  group.add(nearStars.points);
  addPoints(300, 6, -70, 0.09, 0xc9b8a4, 0.35);

  const nebula = createNebula(renderer, software ? 1024 : 4096);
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
  }, null);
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
  const stops = [
    saturnStop,
    stop(jupiter, -19, 8, 6.4, -32),
    stop(earth, 17, 7, 5),
    stop(uranus, 6, 19, 4.6),
    stop(venus, -26, -7, 4.6),
    stop(neptune, -10, -15, 4.6),
    stop(moon, 8, -12, 3.6),
    stop(mars, 24, -8, 4.2),
    sunStop,
    stop(mercury, -23, 26, 4.2),
    stop(io, -41, 4, 4.4),
    stop(europa, -44, -15, 4.4),
    stop(comet, 34, 24, 1.8),
    stop(blackHole, 54, 6, 14, -34),
    stop(galaxy, 30, -31, 15, -40),
  ];
  const travel = createTravel(stops, heroAt);
  let arrangedX = heroAt.x;
  let arrangedY = heroAt.y;
  let arrangedZoom = 1;

  const arrange = (): void => {
    const { x, y } = travel.at;
    const { zoom } = travel;
    if (x === arrangedX && y === arrangedY && zoom === arrangedZoom) return;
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

  const moveRubble = (): void => {
    const movedX = travel.at.x - heroAt.x;
    // Going down, it must not climb over what you came to see.
    const movedY = Math.max(travel.at.y - heroAt.y, -8);
    // Room for a planet that has grown past the floor.
    const floorDrop = Math.max(travel.zoom - 1, 0) * 4;
    // The rubble slides along underneath drifting slowly even when you are still, and comes round again.
    for (let i = 0; i < rubble.count; i++) {
      const home = rubbleHome[i]!;
      const edge = halfViewAt(home.z).w * 1.3;
      const k = (DEFAULT_HEAD_Z_CM - home.z) / heroDistance;
      const slid = home.x + (clock.value * RUBBLE_DRIFT - movedX) * k + edge;
      rubble.instanceMatrix.array[i * 16 + 12] = slid - Math.floor(slid / (2 * edge)) * 2 * edge - edge;
      rubble.instanceMatrix.array[i * 16 + 13] = home.y - (movedY * 0.2 + floorDrop) * k;
    }
    rubble.instanceMatrix.needsUpdate = true;
  };

  const places: SoundPlaces = {
    planets: [jupiter, saturn, earth, uranus, venus, mars, neptune, moon],
    hero: saturn,
    rocks: nearRocks,
  };

  const grabbables: Grabbable[] = [
    { object: saturnSystem, loose: false, solid: saturn.scale.x, reach: 6, extra: ring },
    ...[jupiter, earth, uranus, venus, mars, neptune, moon, star.surface, mercury, io, europa].map((object) => ({
      object, loose: false, solid: 1, reach: 1.15,
    })),
    { object: nucleus, loose: false, solid: 1.2, reach: 3.5 },
    { object: blackHole, loose: false, solid: 0.45, reach: 0.75 },
    { object: galaxy, loose: false, solid: 0.35, reach: 0.6 },
    ...allRocks.map((object) => ({ object, loose: true, solid: 1, reach: 1.15 })),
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
    /** Fly to whatever this is, if it is a place on the map. */
    visit(object: Object3D): boolean {
      const place = stops.find((s) => s.object === object || (object === nucleus && s.object === comet));
      if (place) travel.visit(place);
      return place !== undefined;
    },
    travel,
    update(dt: number): void {
      clock.value += dt;
      meteors.update(dt);
      for (const s of spinning) s.object.rotateOnAxis(s.axis, s.speed * dt);
    },
    /** Pull space by a share of the screen, or zoom; left alone it glides to rest. */
    move(dt: number, camera: PerspectiveCamera, { space: pull, zoom, interrupted }: GrabEvents): void {
      const reach = heroDistance / group.scale.x / travel.zoom;
      if (interrupted) travel.halt();
      travel.updateZoom(dt, zoom);
      travel.update(dt, pull && {
        x: (pull.x * reach) / camera.projectionMatrix.elements[0]!,
        y: (pull.y * reach) / camera.projectionMatrix.elements[5]!,
        seen: pull.seen,
      });
      arrange();
      moveRubble();
    },
    dispose(): void {
      group.removeFromParent();
      sun.shadow.map?.dispose();
      rubble.dispose();
      nebula.dispose();
      for (const item of [...geometries, ...materials, ...textures]) item.dispose();
    },
  };
};

const SOUND_FADE_SECONDS = 1.8;

export const createSpaceWorld = (): SceneModule => {
  let ctx: AppContext | null = null;
  let scene: ReturnType<typeof createScene> | null = null;
  let sound: ReturnType<typeof createSpaceSound> | null = null;
  let grab: ReturnType<typeof createGrab> | null = null;
  let grabSwitch: ReturnType<typeof createGrabSwitch> | null = null;
  let presence = 0;
  let cameraSettled = false;

  return {
    init(context) {
      ctx = context;
      ctx.renderer.shadowMap.enabled = true;
      ctx.setBloom(spaceBloomProfile);
      scene = createScene(ctx.renderer, ctx.software);
      ctx.scene.add(scene.group);
      sound = createSpaceSound(scene.places);
      grab = createGrab(scene.grabbables);
      grabSwitch = createGrabSwitch();
      return scene.ready;
    },

    update(dt, { trackerStatus, hands, pointer = false, active = false, commands = [] }) {
      const done: Skill[] = [];
      scene?.update(dt);
      if (!cameraSettled && trackerStatus !== "idle" && trackerStatus !== "initializing") {
        cameraSettled = true;
        sound?.cameraSettled();
      }

      // Sound swells when you arrive and falls away when you leave.
      const here = trackerStatus !== "no-face" || active;
      presence = Math.min(1, Math.max(0, presence + (here ? dt : -dt) / SOUND_FADE_SECONDS));
      if (ctx && grab && grabSwitch) {
        const events = grab.update(dt, ctx.camera, hands ?? [], pointer ? "hold" : grabSwitch.mode, pointer);
        const { spin, grabbed, thrown } = events;
        const run = (command: Command): void => {
          if (!scene || !grab || !ctx) return;
          if (command.type === "visit") {
            const object = grab.at(command.x, command.y, ctx.camera);
            if (object && scene.visit(object)) done.push("visit");
          } else if (command.type === "hop") {
            scene.travel.hop(command.x, command.y);
            done.push("hop");
          } else if (command.type === "zoom") {
            scene.travel.zoomBy(command.by);
            done.push("zoom");
          } else scene.travel.home();
        };
        commands.forEach(run);
        scene?.move(dt, ctx.camera, events);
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

    resize(size) {
      const screen = physicalScreenCm(size);
      scene?.fit(screen.width, screen.height);
    },

    dispose() {
      scene?.dispose();
      sound?.dispose();
      grab?.dispose();
      grabSwitch?.dispose();
      ctx?.setBloom(null);
      if (ctx) ctx.renderer.domElement.style.cursor = "";
      scene = sound = grab = grabSwitch = ctx = null;
    },
  };
};
