import { Group, type Material, Mesh, type PerspectiveCamera, Scene, Vector3 } from "three";
import { physicalScreenCm } from "../core/camera";
import { createRoomVoice } from "../core/room-sound";
import type { Voice } from "../core/audio";
import { type Calls, createCalls } from "../core/calls";
import { createBreather } from "../shared/breathe";
import { IS_TOUCH } from "../shared/device";
import { find as found, hasFound, type Secret } from "../shared/finds";
import { jupiter, moveJupiter } from "../shared/jupiter";
import { clamp, lerp, smooth } from "../shared/math";
import type { AppContext, Command, FrameState, SceneModule, Skill, ViewportSize } from "../shared/types";
import { type Ade, createAde, type Part } from "./ade";
import { createFace, paintAdire } from "./ade-look";
import { BEATS } from "./fall-path";
import { createFidgets } from "./fidgets";
import { createGestures } from "./gestures";
import { createLife, HIDES_SECONDS, type Life } from "./ade-life";
import { ROOM_GUIDE } from "./guides";
import { createHandCursors } from "./hand-cursors";
import { createPush } from "./push";
import { realHour } from "../shared/clock";
import { harmattan } from "../shared/dates";
import { rainNow } from "../shared/weather";
import { createHours } from "./island-hours";
import { createRoomLight } from "./room-light";
import { shapeBodies } from "./bodies";
import { createRoomWashing } from "./room-washing";
import { createExtras, createSheet, type Extras, SHIFT, TENT } from "./room-extras";
import { createFeet } from "./ade-feet";
import { createMat, createPrayerSteps, createStool } from "./room-prayer";
import { createQuran } from "./room-quran";
import { createRoomGoat, createSecretsWall, type RoomGoat, type SecretsWall } from "./room-secrets";
import { drawIn, spots } from "./room-spots";
import { awayFrom, chooseVisit, leaveOff as remember, SOON_SECONDS, type Visit } from "./room-visits";
import { createCurtain, createSister, type Sister } from "./sister";
import { createTelescope, type Telescope } from "./room-telescope";
import { createThingsToHold, type Thing, type Things } from "./room-things";
import { addKite, BACK_WINDOW, buildLantern, DOOR, buildRoom, createFlame, createOutside, createPuppets, createStock, createThings, FLAME, FLOOR, KITE_AT, oddSandal, ROOM, SEAT, spot } from "./room-set";

/** The most of a frame spent on what they did while you were out. */
const CATCH_UP_MS = 6;
/** The lantern by night, with nobody up. */
const LOW = 0.26;
const ASKED_HOUR = new URLSearchParams(window.location.search).get("hour");
/** What has to fit: him, from side to side and top to toe. */
const FITS = { wide: 14.6, both: 19.5, tall: 32 };
const CLOSEST = 2.4;
const WINK_EVERY = 1.9;
/** How far past the closest you can come before you put your eye to the telescope. */
const PEER_NEEDED = Math.log(1.35);
/** One touch to swing it, and another once you have seen that. */
const SWING_SECONDS = 0.5;
/** What the light looks at, to throw everything's shadow. */
const MIDDLE = new Vector3(1, -5, -27);

export interface RoomWorld extends SceneModule {
  readonly hour: number;
  setHour(hour: number): void;
  /** Some of what happened while you were out, before you see it. */
  catchUp(): void;
  /** How close you have come: 1 is where you begin. */
  readonly zoom: number;
  /** Puts together a fresh visit, while nobody can see. */
  arrive(): void;
  /** Coming in: 0 as the curtain opens, 1 when you are there. */
  approach(way: number): void;
  /** The curtain going by, for the ear. */
  brush(): void;
  /** What he can make shadows of. */
  knows(animals: Parameters<Life["knows"]>[0]): void;
  /** Has everything ready to be drawn. */
  warm(): Promise<void>;
  /** You want to put your eye to the telescope. It may be a while before there is anything to see. */
  readonly peering: boolean;
  /** Now there is: come closer. */
  lookIn(): void;
  /** How brightly it is lit in there, 0 to 1, and whether you were the one to put the light out. */
  readonly alight: number;
  readonly darkened: boolean;
}

export const createRoom = (): RoomWorld => {
  let ctx: AppContext | null = null;
  let ade: Ade | null = null;
  let light: ReturnType<typeof createRoomLight> | null = null;
  let voice: Voice<ReturnType<typeof createRoomVoice>> | null = null;
  let life: Life | null = null;
  let toys: Things | null = null;
  let sister: Sister | null = null;
  let curtain: ReturnType<typeof createCurtain> | null = null;
  let visit: Visit | null = null;
  let extras: Extras | null = null;
  /** From a long way off. */
  let stray: Mesh | null = null;
  /** On the wall, until it has somewhere better to be. */
  let kite: Mesh | null = null;
  let scope: Telescope | null = null;
  let peering = false;
  /** On the way to the glass, and past changing your mind. */
  let looking = false;
  let winkAt = 0;
  let swungAt = -Infinity;
  const lean = createPush(PEER_NEEDED, true);
  /** How long you have been in here with what he lost. */
  let bringing = 0;
  let rescued: Awaited<ReturnType<typeof createRoomWashing>> | null = null;
  let calls: Voice<Calls> | null = null;
  let wall: SecretsWall | null = null;
  let goat: RoomGoat | null = null;
  /** The sheet on the wall you are pointing at, and how long they go on staring at the goat. */
  let sheet: Secret | null = null;
  let staring = 0;
  /** The bulb: how bright, whether there is power, and when that changes. */
  const power = { bright: 0, on: false, next: Infinity, tapped: false };
  /** A shower passing over. */
  const shower = { now: 0 };
  const wet = { value: 0 };
  /** Whether you have left the lantern burning. */
  let burning = true;
  /** Set by hand this visit, so the hour leaves it alone. */
  let byHand = false;
  /** How much of the room she takes up beside him. */
  let company = 0;
  let stool: Mesh | null = null;
  const puppets = createPuppets();
  const solid = new Scene();
  const still = new Group();
  const hours = createHours();
  let hour = ASKED_HOUR ? Number(ASKED_HOUR) : realHour();
  const breeze = { value: 0 };
  const lit = { value: 1 };
  const geometries: Array<{ dispose(): void }> = [];
  const lantern = new Group();
  const lampAt = new Vector3();
  /** How far the lantern has swung, across and towards you. */
  const swing = { x: 0.04, z: 0, vx: 0.2, vz: 0 };
  const gestures = createGestures();
  const cursors = createHandCursors();
  let time = 0;
  let fit = 1;
  let halfWide = 15;
  let narrow = false;
  let lift = 4;
  let size: ViewportSize = { width: 1, height: 1, dpr: 1 };
  /** Closer in, and where on the screen that is centred. */
  const zoom = { now: 1, want: 1, x: 0, y: 0.25, from: 1 };
  /** Looking round by dragging, for anyone without a camera. */
  const peek = { x: 0, y: 0, tx: 0, ty: 0 };
  type What = Part | "lantern" | "door" | "jar" | "mobile" | "gecko" | "bulb" | "goat" | "sheet" | "gap" | "telescope" | Thing;
  type Grip = { what: What | "room"; moved: number; since: number; up: number; took: boolean };
  let grip: Grip | null = null;
  let over: What | null = null;
  /** How fast your hand is going, in the room. */
  const pace = new Vector3();
  const lastHand = { x: 0, y: 0 };
  let point: Vector3 | null = null;
  let noticed = 0;
  let touchedAt = -1;
  let asleep = false;
  /** When you last went, and how much of their time there is to catch up on. */
  let left: { at: number; hour: number } | null = null;
  let behind = 0;
  let unheard = false;
  const calling = () => (unheard ? null : calls?.playing ?? null);
  const fidgets = createFidgets([
    () => {
      const left = wall?.unfinished();
      if (left) wall!.flutter(left);
      return Boolean(left);
    },
    () => {
      if (!goat?.here || goat.busy) return false;
      goat.bleat(0.35);
      return true;
    },
    () => {
      push(0.35 * (Math.random() < 0.5 ? -1 : 1));
      playing()?.say("creak", 0.25);
      return true;
    },
    () => {
      extras?.touch("mobile");
      return true;
    },
  ]);
  const playing = () => (unheard ? null : voice?.playing ?? null);
  /** Frames until the shadows are drawn again, on a machine that can't do it every time. */
  let shadowIn = 0;
  const [hisEyes, herEyes] = [new Vector3(), new Vector3()];
  /** How far in you are, from the curtain to where you begin. */
  let coming = 1;
  const eye = new Vector3();
  const ray = new Vector3();
  const spare = new Vector3();
  const spare2 = new Vector3();
  /** Whichever of them your hand is over. */
  let whose: Ade | null = null;

  const layOut = (): void => {
    const screen = physicalScreenCm(size);
    fit = Math.max(Math.min(screen.width / lerp(FITS.wide, FITS.both, company), screen.height / FITS.tall), screen.width / 2 / (ROOM.half - 0.4));
    halfWide = screen.width / 2 / fit;
    // Within reach of the edge on a narrow screen, and higher, clear of his head.
    narrow = halfWide < 14;
    lift = Math.max(screen.height / 2 / fit + FLOOR - 0.9, 0);
    drawIn(narrow);
    lantern.position.set(narrow ? SHIFT - halfWide * 0.62 : -13.5, narrow ? 15.6 : 14.2, narrow ? -4 : -7);
    spots.stage.set(narrow ? SHIFT - halfWide * 0.9 : -10, narrow ? 9 : 6.5, 0);
    toys?.layOut(halfWide);
    scope?.layOut(narrow);
    extras?.narrow(narrow, halfWide);
  };

  /** The room is modelled at its own size, so bring your eyes to it instead. */
  const lookIn = (camera: PerspectiveCamera, dt: number): void => {
    const ease = 1 - Math.exp(-dt / 0.12);
    zoom.now += (zoom.want - zoom.now) * ease;
    peek.x += (peek.tx - peek.x) * ease;
    peek.y += (peek.ty - peek.y) * ease;
    const m = camera.projectionMatrix.elements;
    const z = camera.position.z;
    camera.position.x += peek.x;
    camera.position.y += peek.y;
    m[8]! -= (peek.x * m[0]!) / z;
    m[9]! -= (peek.y * m[5]!) / z;
    // The room comes to meet you, but never so far back that you see past its walls.
    const k = zoom.now * Math.max(lerp(0.80, 1, coming), Math.min(halfWide / (ROOM.half - 0.5), 1));
    m[0]! *= k;
    m[5]! *= k;
    m[8] = m[8]! * k + zoom.x * (k - 1);
    m[9] = m[9]! * k + zoom.y * (k - 1);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.position.divideScalar(fit);
    // The floor is near the bottom of the glass, and what is left over is roof.
    camera.position.y += lift;
    if (narrow) camera.position.x += SHIFT;
    camera.updateMatrixWorld(true);
    eye.copy(camera.position);
  };
  const aim = (x: number, y: number): Vector3 => ray.set(x, y, 0.5).unproject(ctx!.camera).sub(eye).normalize();

  let sunny = 0;
  let dark = 0;
  const setLight = (): void => {
    if (!light) return;
    const u = light.uniforms;
    hours.set(hour, 0, 0, harmattan());
    const { uKey, uUp, uBand, uMid, uMoon, uKeyDir } = hours.uniforms;
    const day = hours.day;
    // By night the lantern; by day the sun, from whichever side it has got to.
    const flicker = 1 + 0.035 * Math.sin(time * 11.3) + 0.025 * Math.sin(time * 17.9 + 1) + 0.02 * Math.sin(time * 5.1);
    const cloud = 1 - 0.72 * shower.now;
    const lamp = lit.value * flicker;
    // With nothing burning, whatever moon there is comes in at the window.
    const moonlit = uMoon.value > 0.5 && lit.value < LOW + 0.1 && power.bright < 0.04;
    const sun = moonlit || (uMoon.value < 0.5 && uKey.value.length() * day > 0.25);
    sunny = sun && !moonlit ? day * cloud : 0;
    dark = (1 - Math.max(lit.value, power.bright)) * (1 - smooth(0.05, 0.4, day));
    if (sun) {
      const way = uKeyDir.value;
      const ahead = way.z < 0;
      // The house is turned so that the early sun comes straight in over your shoulder and across the far wall.
      const low = ahead ? 0 : 1 - smooth(0.42, 0.8, way.y);
      spare.set(way.x * (1 - 0.6 * low), way.y * (1 - 0.6 * low), way.z).normalize();
      u.uKey.value.set(spare.x, spare.y, spare.z, 0);
      if (ahead) u.uGate.value.set(BACK_WINDOW.x, BACK_WINDOW.y, BACK_WINDOW.half, BACK_WINDOW.high);
      else u.uGate.value.set(narrow ? SHIFT : 0, 1.5, Math.min(halfWide, 19), 13);
      u.uGateMore.value.set(ahead ? ROOM.back : 0.5, 1, 0);
      u.uKeyColour.value.setRGB(uKey.value.x, uKey.value.y, uKey.value.z).multiplyScalar(moonlit ? 0.85 * cloud : (ahead ? 1.5 : 0.92) * day * cloud);
      u.uLampAt.value.copy(lampAt);
      u.uLampColour.value.setRGB(1.0, 0.50, 0.19).multiplyScalar(lamp * (1 - 0.75 * day) * (moonlit ? 2.6 : 1.3));
    } else if (power.bright > lit.value * 0.5) {
      const { bulbAt } = extras!;
      u.uKey.value.set(bulbAt.x, bulbAt.y, bulbAt.z, 1);
      u.uGateMore.value.set(0, 0, 0);
      u.uKeyColour.value.setRGB(1.0, 0.72, 0.42).multiplyScalar(power.bright * 2.7);
      u.uLampAt.value.copy(lampAt);
      u.uLampColour.value.setRGB(1.0, 0.50, 0.19).multiplyScalar(lamp * 1.25);
    } else {
      u.uKey.value.set(lampAt.x, lampAt.y, lampAt.z, 1);
      u.uGateMore.value.set(0, 0, 0);
      u.uKeyColour.value.setRGB(1.0, 0.50, 0.19).multiplyScalar(lamp * 3.1);
      u.uLampColour.value.setRGB(0, 0, 0);
      if (visit?.name === "tent") {
        // A torch, in the tent with her.
        u.uLampAt.value.set(TENT.x - 1.2, FLOOR + 5.2, TENT.z + 4.2);
        u.uLampColour.value.setRGB(1.0, 0.70, 0.38).multiplyScalar(1.0);
      }
    }
    if (dark > 0.8 && extras) {
      // The jar is the only thing left alight.
      u.uLampAt.value.copy(extras.jarAt).setY(extras.jarAt.y + 1.5);
      u.uLampColour.value.setRGB(0.05, 0.55, 0.75).multiplyScalar((dark - 0.8) * 2.5 * (0.10 + 1.5 * extras.shaken));
    }
    u.uFront.value.setRGB(uUp.value.x * 0.50 + 0.012, uUp.value.y * 0.47 + 0.016, uUp.value.z * 0.43 + 0.026);
    // Your eyes get used to the dark.
    const used = dark * dark;
    u.uFront.value.r += 0.105 * used;
    u.uFront.value.g += 0.125 * used;
    u.uFront.value.b += 0.185 * used;
    u.uBack.value.setRGB(uMid.value.x + uBand.value.x, uMid.value.y + uBand.value.y, uMid.value.z + uBand.value.z).multiplyScalar(lerp(2.2, 0.9, day)).addScalar(0.02);
    u.uBackAt.value.set(BACK_WINDOW.x, BACK_WINDOW.y, ROOM.back);
    u.uBounce.value.setRGB(0.058 * lamp * (1 - day) + uUp.value.x * 0.16, 0.031 * lamp * (1 - day) + uUp.value.y * 0.15, 0.0155 * lamp * (1 - day) + uUp.value.z * 0.14);
    if (sun && !moonlit) {
      // What the sun strikes lights the rest, warmed by the boards and the mud walls.
      const warm = 0.30 * day * cloud;
      u.uBounce.value.r += warm * 1.5;
      u.uBounce.value.g += warm * 1.02;
      u.uBounce.value.b += warm * 0.62;
    }
    if (!sun && power.bright > lit.value * 0.5) {
      // The bulb hangs behind him, so his face gets what comes back off the walls.
      u.uFront.value.r += 0.21 * power.bright;
      u.uFront.value.g += 0.145 * power.bright;
      u.uFront.value.b += 0.085 * power.bright;
    }
    u.uTime.value = time;
  };

  const say: Parameters<typeof createAde>[3] = (what, strong) => playing()?.say(what, strong, 1.08 + 0.12 * Math.random());

  const build = async (context: AppContext): Promise<void> => {
    const breathe = createBreather();
    const face = createFace();
    light = createRoomLight(context.software, face);
    light.ready(context);
    const bodies = await shapeBodies(context.software ? "plain" : IS_TOUCH ? "touch" : "fine", breathe);
    // One piece of cloth, for whatever is cut from it.
    const adire = paintAdire();
    await breathe();
    ade = await createAde(light.uniforms, context.software, breathe, say, face, adire, bodies.ade);
    ade.root.position.copy(SEAT);
    solid.add(ade.root);
    const things = createThings(light.uniforms, puppets, adire, context.software);
    geometries.push(adire, things);
    // Nearest first, so nothing is worked out only to be painted over.
    const add = (mesh: Mesh, to: Group | Scene, order: number): void => {
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      geometries.push(mesh.geometry, mesh.material as Material);
      to.add(mesh);
    };
    const built = await buildRoom(breathe, true);
    add(new Mesh(built.walls, things), still, 2);
    add(new Mesh(built.things, things), solid, 1);
    stool = new Mesh(built.stool, things);
    add(stool, solid, 1);
    const mats = [createMat(things), createMat(things, 0.8)] as const;
    const quran = createQuran(things);
    curtain = createCurtain(things);
    solid.add(mats[0].mesh, mats[1].mesh, quran.root, curtain.mesh);
    geometries.push(...mats, quran, curtain);
    const hers: typeof say = (what, strong) => playing()?.say(what, strong * 0.8, 1.36 + 0.14 * Math.random());
    const small = await createAde(light.uniforms, context.software, breathe, hers, createFace(), adire, bodies.ade, bodies.sister);
    solid.add(small.root);
    const outside = createOutside({ ...hours.uniforms, uBreeze: breeze, uRain: wet } as never);
    add(outside, still, 3);
    const lamp = new Mesh(buildLantern(), things);
    geometries.push(lamp.geometry);
    lantern.add(lamp);
    const fire = createFlame(light.uniforms, lit);
    fire.glass.position.y = -7.4;
    fire.flame.position.y = FLAME;
    lantern.add(fire.glass, fire.flame);
    geometries.push(fire);
    still.add(lantern);
    await breathe();
    const more = await createExtras(things, light.uniforms, (what, strong) => playing()?.say(what, strong), breathe);
    const washing = await createRoomWashing(things, more.solid, () => playing()?.say("tick", 0.35), breathe);
    await breathe();
    extras = more;
    rescued = washing;
    rescued.refresh();
    const odd = createStock();
    oddSandal(odd, spot(27.6, FLOOR + 0.25, -23.6, 0, -0.7, 0));
    stray = new Mesh(odd.finish(), things);
    geometries.push(stray.geometry);
    extras.solid.add(stray);
    const sail = createStock();
    addKite(sail, KITE_AT);
    kite = new Mesh(sail.finish(), things);
    geometries.push(kite.geometry);
    extras.solid.add(kite);
    extras.addTo(solid, still);
    scope = createTelescope(things);
    scope.addTo(solid, still);
    geometries.push(scope);
    geometries.push(extras);
    await breathe();
    const held = createSheet(things);
    solid.add(held.mesh);
    geometries.push(held);
    await breathe();
    wall = createSecretsWall(things, (what, strong) => playing()?.say(what, strong));
    still.add(wall.root);
    goat = createRoomGoat(things, calling);
    goat.addTo(solid);
    geometries.push(wall, goat);
    await breathe();
    toys = createThingsToHold(things, stool.position, (what, hard) => {
      const play = playing();
      if (what === "glass") play?.say("tap", Math.min(hard + 0.4, 1));
      else if (what === "drum") play?.beat(0, 0.15, 0.1, hard * 0.5);
      else play?.say("thump", hard * (what === "ball" ? 0.35 : 0.2));
    });
    solid.add(toys.root);
    const [his, her] = [createFeet(ade, [SEAT.x, SEAT.z], "sit"), createFeet(small, [42, -27.7], "stand")];
    // They go round each other.
    his.avoid = () => ({ x: small.root.position.x, z: small.root.position.z, r: small.root.visible ? 4.4 : 0 });
    her.avoid = () => ({ x: ade!.root.position.x, z: ade!.root.position.z, r: ade!.base.stand ? 4.8 : 0 });
    sister = createSister(small, her, ade, mats[1], hers);
    life = createLife(ade, toys, { place: puppets.uPuppet.value, more: puppets.uPuppetMore.value }, {
      feet: his,
      stool: createStool(stool, ade),
      prayer: createPrayerSteps(ade, { mat: mats[0], on: spots.pray, kept: new Vector3(-25.2, FLOOR + 6.3, -34), keptTurn: Math.PI / 2, from: [-16.4, -34], face: -Math.PI / 2 }),
      quran, sister, sheet: held, bedding: extras.bedding,
      lantern: (on) => void (on !== burning && turnLantern()),
      goat: () => {
        found("room-goat");
        staring = 4.5;
        goat!.comeIn();
      },
      honk: () => hintAt("danfo"),
      // Say it in the dark, and it comes back.
      nepa: () => (visit?.outage && !power.on ? trip() : react(true)),
      secret: () => {
        const left = wall!.unfinished();
        if (!left) return null;
        hintAt(left);
        return wall!.at(left).clone();
      },
      gap: () => ({ at: extras!.gapAt(), filled: jupiter() === "hung" }),
      twirl: () => extras?.touch("mobile"),
      scope: () => ({ eye: scope!.eye, middle: scope!.middle, swing: (hard) => scope!.swing(hard, 0.3 * hard) }),
    }, playing);
    // His cap spends the night beside his pillow.
    for (const part of ade.cap.children as Mesh[]) {
      const off = new Mesh(part.geometry, part.material);
      off.frustumCulled = false;
      extras.bedding.kufi.add(off);
    }
    life.knows(["bird", "octopus", "whale", "saturn"]);
    ade.sights = small.sights = [lampAt, new Vector3(BACK_WINDOW.x, BACK_WINDOW.y, ROOM.back), extras.jarAt, toys.props.ball.mesh.position, toys.props.drum.mesh.position, new Vector3(ROOM.half, 0, (DOOR.near + DOOR.far) / 2)];
    arrive();
    solid.visible = still.visible = !asleep;
    context.scene.add(solid, still);
    setLight();
    if (!asleep) dress();
  };

  const dress = (): void => {
    ctx?.setBloom({ strength: 0.42, radius: 0.6, threshold: 1.05 });
    ctx?.setGrade({ grain: 0.018, vignette: 0.55, cold: 0.12, exposure: 1.12 });
  };
  /** A moment in the lives of both of them, and of whatever they are throwing about. */
  const live = (step: number): void => {
    if (!ade || !toys) return;
    life!.update(step, hour, lampNow());
    ade.cap.visible = !extras!.bedding.kufi.visible;
    // What each of them might look at: the other, anything flying about, and things that catch the eye.
    const small = sister!.child;
    const both = sister!.here && !sister!.abed;
    ade.beside = both ? hisEyes.setFromMatrixPosition(small.head.matrixWorld) : null;
    small.beside = herEyes.setFromMatrixPosition(ade.head.matrixWorld);
    small.watch = life!.spectacle;
    goat!.update(step, eye);
    if (life!.still || sister!.abed) goat!.leave();
    staring -= step;
    wall!.update(step);
    scope!.update(step, life!.still || sister!.abed);
    ade.watch = life!.spectacle ?? (staring > 0 && staring < 3.6 && goat!.here ? goat!.head : null) ?? (both && sister!.worthWatching ? hisEyes : null);
    ade.update(step, noticed > 0 ? point : null, eye);
    const h = ((hour % 24) + 24) % 24;
    sister!.update(step, noticed > 0 ? point : null, eye, h > 21.5 || h < 5.2);
    curtain!.update(step, sister!.here ? sister!.child.root.position : null);
    const want = sister!.beside ? 1 : 0;
    if (Math.abs(want - company) > 0.002) {
      company += (want - company) * (1 - Math.exp(-step * 1.6));
      layOut();
    }
    toys!.update(step);
  };
  /** You were only gone a moment: it all went on without you, and this is it going on, a little of it each frame. */
  const catchUp = (): void => {
    if (!life || behind <= 0) return;
    const from = performance.now();
    unheard = true;
    while (behind > 0 && performance.now() - from < CATCH_UP_MS) {
      behind -= 0.05;
      time += 0.05;
      tend(0.05);
      live(0.05);
    }
    unheard = false;
  };
  /** So that you can come back to it. */
  const leaveOff = (): void => {
    if (!life || !sister || !visit) return;
    const { what, into } = life.doing;
    left = { at: Date.now(), hour };
    remember({ hour, what: what ?? (visit.name === "tent" && sister.here ? "tent" : sister.here ? "draw" : "away"), into, sister: sister.here, prayed: life.prayed });
  };
  /** Back again. Whether it is soon enough to find it as you left it. */
  const resume = (): boolean => {
    if (!left) return false;
    const away = awayFrom(left, hour);
    left = null;
    if (away > SOON_SECONDS) return false;
    behind = away;
    return true;
  };
  /** Never found quite the same twice running. */
  const arrive = (): void => {
    wall?.refresh();
    peering = looking = false;
    if (scope) scope.tried = false;
    if (stray) stray.visible = hasFound("sandal");
    if (kite) kite.visible = jupiter() !== "hung";
    bringing = 0;
    const dripping = rescued?.refresh() ?? false;
    if (dripping) extras?.clearLine();
    if (!life || !sister || resume()) return;
    visit = chooseVisit(hour);
    behind = 0;
    sister.find(visit.sister);
    life.prayed = visit.prayed;
    life.find(visit.ade, hour, visit.into);
    company = sister.beside ? 1 : 0;
    extras?.set({ tent: visit.name === "tent", washing: visit.washing && !dripping, drawings: visit.drawings, bulb: visit.outage });
    goat?.put(visit.goat);
    power.on = visit.outage;
    power.bright = visit.outage ? 1 : 0;
    power.next = visit.outage ? time + 11 + 8 * Math.random() : Infinity;
    if (!byHand) burning = needed();
    lit.value = burning ? (life.abed ? LOW : 1) : 0;
    layOut();
  };

  /** Nobody burns oil by daylight. */
  const needed = (): boolean => {
    const h = ((hour % 24) + 24) % 24;
    return h > 17.9 || h < 6.7;
  };
  /** What they make of it. Nobody makes a sound about it while he prays. */
  const react = (on: boolean): void => {
    if (life?.still) return;
    if (life?.power(on) && on) found("nepa");
    sister?.power(on);
  };
  /** Off, for a moment, or back on. */
  const trip = (): void => {
    if (life?.still) return;
    power.tapped = power.on;
    power.next = Math.min(power.next, time + (power.on ? 1.3 : 0.2));
  };
  /** What changes by itself: the flame you left, the power, the weather. */
  const tend = (dt: number): void => {
    if (!byHand) burning = needed();
    // Turned right down while they sleep.
    lit.value += ((burning ? (life?.abed ? LOW : 1) : 0) - lit.value) * (1 - Math.exp(-dt / (burning ? 0.35 : 0.09)));
    if (lit.value < 0.004 && !burning) lit.value = 0;
    if (time > power.next) {
      power.on = !power.on;
      // Sooner the first time, so that you are still here for it.
      power.next = time + (power.on ? 120 + 60 * Math.random() : (power.tapped ? 4 : hasFound("nepa") ? 40 : 13) + 8 * Math.random());
      power.tapped = false;
      playing()?.say("pop", 0.7);
      react(power.on);
    }
    // It dips twice before it goes, as it does.
    const left = power.next - time;
    const dip = power.on && left < 1.3 ? 0.55 + 0.45 * Math.sign(Math.sin(left * 13)) : 1;
    power.bright += ((power.on ? dip : 0) - power.bright) * (1 - Math.exp(-dt / (power.on ? 0.05 : 0.10)));
    if (power.bright < 0.004) power.bright = 0;
    // The same shower as over the island.
    wet.value = shower.now = rainNow();
    playing()?.rain(shower.now);
    const asleepNow = sister?.abed ?? false;
    rescued?.update(dt, asleepNow || (life?.still ?? false));
    extras?.update(dt, {
      hour, asleep: asleepNow, under: sister?.under ?? 0, lamp: lit.value, lampAt, sunny, dark, bulb: power.bright, rain: shower.now,
      dot: (size.dpr * size.height) / 900,
    });
  };

  /** You have it with you: up it goes, once you are in and he is free to see it. */
  const giveBack = (dt: number): void => {
    if (jupiter() !== "yours" || !life || behind > 0 || coming < 1) return;
    bringing += dt;
    if (bringing < 1.8 || life.still || !life.rejoice()) return;
    extras!.hang(at3(0, -0.7, -3));
    moveJupiter("hung");
  };

  const blobs = (): void => {
    if (!light || !ade) return;
    const list = light.uniforms.uBlobs.value;
    const set = (i: number, name: string, y: number, z: number, r: number, side = 0): void => {
      ade!.bone(name).localToWorld(spare.set(side, y, z));
      list[i]!.set(spare.x, spare.y, spare.z, r);
    };
    set(0, "head", 3, 0.2, 3.4);
    set(1, "spine", 0.6, 0.2, 2.0);
    set(2, "chest", 1, 0, 1.9);
    // Standing, his shirt hangs where his lap was.
    const lap = ade.base.stand ? 0 : 1.3;
    set(3, "thighR", 0, 2.4, lap);
    set(4, "thighL", 0, 2.4, lap);
    set(5, "footR", -0.5, 1, 1.0);
    set(6, "footL", -0.5, 1, 1.0);
    list[7]!.set(SEAT.x + stool!.position.x, SEAT.y - 2.4, SEAT.z + stool!.position.z, 3.9);
    const small = sister!.child.root;
    const up = sister!.child.base.stand;
    list[8]!.set(small.position.x, up ? FLOOR + 0.9 : small.position.y + 1.5, small.position.z + (up ? 0.3 : 0.8), small.visible ? (up ? 1.7 : 3.1) : 0);
  };

  /** What is under a point on the screen. */
  const find = (x: number, y: number): { what: What; at: Vector3 } | null => {
    if (!ade) return null;
    const way = aim(x, y);
    spare.copy(lampAt).sub(eye);
    const near = spare.dot(way);
    const off = Math.sqrt(Math.max(spare.lengthSq() - near * near, 0));
    let met: { part: What; at: Vector3 } | null = ade.hit(eye, way);
    const her = sister?.child.hit(eye, way);
    whose = ade;
    if (her && (!met || her.at.distanceTo(eye) < met.at.distanceTo(eye))) {
      met = her;
      whose = sister!.child;
    }
    if (!met) {
      const k = (ROOM.half - eye.x) / Math.max(way.x, 0.001);
      spare2.copy(eye).addScaledVector(way, k);
      if (way.x > 0 && spare2.z < DOOR.near && spare2.z > DOOR.far && spare2.y < DOOR.high && spare2.y > FLOOR) met = { part: "door", at: spare2.clone() };
    }
    if (off < 2.6 && (!met || met.at.distanceTo(eye) > near)) return { what: "lantern", at: eye.clone().addScaledVector(way, near) };
    const toy = toys?.find(eye, way);
    const other = extras?.find(eye, way);
    const tube = scope?.find(eye, way);
    if (tube && (!met || tube.far < met.at.distanceTo(eye)) && (!toy || tube.far < toy.far) && (!other || tube.far < other.far)) return { what: "telescope", at: tube.at };
    if (other && (!met || other.far < met.at.distanceTo(eye)) && (!toy || other.far < toy.far)) return { what: other.what, at: other.at };
    const beast = goat?.find(eye, way);
    if (beast && (!met || beast.far < met.at.distanceTo(eye)) && (!toy || beast.far < toy.far)) return { what: "goat", at: beast.at };
    // On his lap, a thing still belongs to whichever is nearer.
    if (toy && (!met || toy.far < met.at.distanceTo(eye) + 0.6)) return { what: toy.name, at: toy.at };
    if (met) return { what: met.part, at: met.at };
    const paper = wall?.find(eye, way);
    if (!paper) return null;
    sheet = paper.of;
    return { what: "sheet", at: paper.at };
  };
  const push = (hard: number): void => {
    swing.vx += hard;
    swing.vz += (Math.random() - 0.5) * hard;
  };
  const isToy = (what: What | "room"): what is Thing => what === "drum" || what === "ball" || what === "orange" || what === "book";
  const turnLantern = (): void => {
    push(0.8 * (Math.random() < 0.5 ? -1 : 1));
    playing()?.say("creak", 0.6);
    playing()?.say(burning ? "huff" : "pop", 0.5);
    burning = !burning;
    byHand = true;
  };
  /** Its drawing stirs, and you hear a little of whatever it is. */
  const hintAt = (what: Secret): void => {
    wall?.flutter(what);
    const heard = calling();
    if (what === "danfo") heard?.horn(-0.4, 0.35);
    else if (what === "thief") heard?.pop(0.5, true);
    else if (what === "coconut-crab") playing()?.say("thump", 0.35);
    else if (what === "washing") playing()?.say("cloth", 0.7);
    else if (what === "sandal") heard?.burp(0.3, 0.3);
    else if (what === "sea-danfo") {
      heard?.horn(-0.6, 0.12);
      playing()?.say("slosh", 0.6);
    } else if (what === "nepa") {
      playing()?.say("pop", 0.6);
      if (visit?.outage && power.on) trip();
    } else if (what === "peekaboo") playing()?.say("giggle", 0.5);
    else if (what === "dizzy") playing()?.say("flutter", 0.7);
    else if (what === "jupiter") BEATS.forEach((beat, i) => playing()?.beat(beat, i % 2 ? 0.7 : 0.25, i % 2 ? 0.6 : 0.2, 0.55));
    else if (what === "pluto") playing()?.say("huff", 0.6);
    else if (what === "shutters") {
      playing()?.say("clack", 0.7);
      playing()?.say("creak", 0.5);
    }
    else heard?.bleat(what === "room-goat" ? -0.7 : 0.6, 0.3);
  };
  /** A touch sends it round, and he looks to see what you make of it. The next puts your eye to it. */
  const tryTelescope = (sure = false): void => {
    // By the real clock, or a second touch would go missing on something slow.
    const now = performance.now() / 1000;
    if (!scope || now - swungAt < SWING_SECONDS) return;
    if (sure || scope.tried) {
      peering = true;
      return;
    }
    swungAt = now;
    scope.tried = true;
    // It neither stirs nor creaks while they pray, read or sleep. The glass only catches the light.
    if (life?.still || sister?.abed) return scope.gleam();
    scope.swing(1.5 * (Math.random() < 0.5 ? -1 : 1), 0.5);
    playing()?.say("creak", 0.45);
    // No use in this weather, he thinks.
    if (shower.now > 0.3) return life?.scope(true);
    life?.scope();
  };
  const comeCloser = (): void => {
    if (!scope || !ctx || !peering || looking) return;
    looking = true;
    const at = spare.copy(scope.eye).project(ctx.camera);
    if (zoom.now < 1.05) [zoom.x, zoom.y] = [clamp(at.x, -1, 1), clamp(at.y, -1, 1)];
    zoom.want = CLOSEST;
  };
  /** Off doing something else while there was nothing to see yet. */
  const thinkAgain = (): void => {
    if (!looking) peering = false;
  };
  /** The glass keeps catching the light until there is something to see in it. */
  const wink = (dt: number): void => {
    if (!peering || looking) return void (winkAt = 0);
    if ((winkAt -= dt) > 0) return;
    winkAt = WINK_EVERY;
    scope?.gleam();
  };
  /** Where on the screen you are coming closer to. */
  const middleOf = (at: { x: number; y: number }): void => {
    // Kept in view as you come, however near the edge it is.
    const most = find(at.x, at.y)?.what === "telescope" ? 0.95 : 0.6;
    [zoom.x, zoom.y] = [clamp(at.x, -most, most), clamp(at.y, -most, most)];
  };
  /** What a tap does. */
  const touch = (what: What, at: Vector3): void => {
    life?.company(what === "ear");
    if (what === "telescope") return tryTelescope();
    thinkAgain();
    if (sister && whose !== sister.child && !["lantern", "jar", "mobile", "gecko", "bulb", "door", "goat", "sheet", "gap"].includes(what)) sister.slighted();
    if (what === "bulb") return void (life?.join() || trip());
    // Poking someone who is cheering is cheering.
    if (!isToy(what) && !["lantern", "door", "goat", "sheet", "jar", "mobile", "gecko", "gap"].includes(what) && life?.join()) return;
    if (isToy(what)) return void life?.take(what);
    if (what === "door") return life?.call();
    if (what === "gap") {
      extras?.touch("mobile");
      return life?.missing();
    }
    // Not a horn or a bleat to be heard while he prays, or sleeps.
    if (what === "sheet") return void (sheet && !life?.still && hintAt(sheet));
    if (what === "goat") {
      found("room-goat");
      staring = 4;
      return goat?.poke();
    }
    if (sister && whose === sister.child) {
      if (sister.abed && !life?.abed) return sister.wake();
      return void sister.poke(what === "ear" ? "head" : what as Part, at);
    }
    if (what === "ear") return life?.talkTo();
    if (what === "lantern") {
      turnLantern();
    } else if (what === "jar" || what === "mobile" || what === "gecko") extras?.touch(what);
    else ade?.poke(what, at);
  };

  const obey = (commands: readonly Command[], skills: Skill[]): void => {
    const centre = (part: Part): Vector3 => (part === "nose" ? ade!.head.localToWorld(new Vector3(0, -0.9, 3.4)) : ade!.root.localToWorld(new Vector3(0, 4, 2)));
    for (const command of commands) {
      if (command.type === "visit") {
        // A quick tap can be over before it is ever seen as a hand closing.
        const fresh = time - touchedAt > 0.4;
        const met = fresh ? find(command.x, command.y) : null;
        const was = grip ?? lastGrip;
        // Letting go of something you carried isn't a tap.
        if (was?.took) continue;
        if (fresh && !met) thinkAgain();
        if (!met && lampNow() > 0.4) {
          touchedAt = time;
          skills.push("touch");
          life?.show();
        } else if (met) {
          touchedAt = time;
          skills.push("touch");
          touch(met.what, met.at);
        }
      } else if (command.type === "zoom") {
        if (command.at && zoom.now < 1.05) middleOf(command.at);
        const past = Math.log((zoom.want * command.by) / CLOSEST);
        zoom.want = clamp(zoom.want * command.by, 1, CLOSEST);
        if (command.by < 1) thinkAgain();
        const { x, y } = command.at ?? zoom;
        if (command.by > 1) lean.nudge(past > 0 && find(x, y)?.what === "telescope" ? past : 0);
        skills.push("zoom");
      } else if (command.type === "home") {
        thinkAgain();
        zoom.want = 1;
        peek.tx = peek.ty = 0;
      } else if (command.type === "hop") {
        peek.tx = clamp(peek.tx + command.x * 7, -34, 34);
        peek.ty = clamp(peek.ty + command.y * 5, -12, 14);
        skills.push("around");
      } else if (command.type === "time") {
        hour += command.hours ?? (command.moment ?? 0) * 3;
        skills.push("day");
      } else if (command.type === "touch" && ade) {
        const { thing } = command;
        whose = ade;
        if (thing !== "telescope") thinkAgain();
        life?.company(thing === "ear");
        skills.push("touch");
        if (thing === "head") for (let i = 0; i < 24; i++) ade.stroke(centre("head").add(new Vector3(1.5, 0, 0)), 0.3, 0, 0.03);
        else if (thing === "tummy" || thing === "nose") ade.poke(thing, centre(thing));
        else if (thing === "hand") ade.poke(ade.offering === "L" ? "handL" : "handR", centre("handR"));
        else if (thing === "foot") ade.poke("footR", centre("footR"));
        else if (thing === "lantern") touch("lantern", lampAt);
        else if (thing === "ball" || thing === "orange" || thing === "drum" || thing === "book" || thing === "ear") touch(thing, lampAt);
        else if (thing === "shadow") life?.show();
        else if (thing === "door") life?.call();
        else if (thing === "water" || thing === "star") extras?.touch(thing === "water" ? "jar" : "mobile");
        else if (thing === "cap") ade.poke("cap", lampAt);
        else if (thing === "telescope") touch(thing, lampAt);
      }
    }
  };

  /** Hiding from them: out of the camera's sight, with your hand over a face, or off in another tab. */
  const hiding = { gone: 0, on: false, spent: false, left: 0, owed: 0, next: 0 };
  const hideAndSeek = (dt: number, state: FrameState): void => {
    if (!life || !sister) return;
    const palm = grip !== null && ["head", "cap", "nose"].includes(grip.what) && grip.moved < 0.05 && grip.since > 0.75;
    // Someone at the mouse hasn't gone anywhere.
    hiding.gone = state.trackerStatus === "no-face" && !state.pointer ? hiding.gone + dt : 0;
    hiding.owed = Math.max(hiding.owed - dt, 0);
    const away = palm || hiding.gone > 0.9 || hiding.owed > 0;
    if (!away) hiding.spent = false;
    if (!hiding.on) {
      if (!away || hiding.spent || life.still || behind > 0 || time < hiding.next) return;
      const his = life.hide(palm);
      const hers = sister.cover(HIDES_SECONDS);
      hiding.on = hiding.spent = his || hers;
      hiding.left = HIDES_SECONDS;
      // Neither of them could just now. Not worth asking every frame.
      if (!hiding.on) hiding.next = time + 0.5;
      return;
    }
    hiding.left -= dt;
    if (away && hiding.left > 0) return;
    hiding.on = false;
    // A camera that keeps losing you shouldn't set them off all day.
    hiding.next = time + (hiding.left > 0 ? 1.5 : 25);
    if (hiding.left <= 0) return;
    life.boo();
    sister.boo();
    found("peekaboo");
  };

  let lastAt: Vector3 | null = null;
  let lastGrip: Grip | null = null;
  /** How much of the light is the lantern's, so shadows can be thrown by hand. */
  const lampNow = (): number => (light && light.uniforms.uKey.value.w > 0.5 ? Math.max(lit.value, power.bright) : 0);
  /** A point under your hand, this far into the room. */
  const at3 = (x: number, y: number, z: number): Vector3 => {
    const way = aim(x, y);
    return eye.clone().addScaledVector(way, (z - eye.z) / Math.min(way.z, -0.1));
  };
  /** Your hand's shadow, wherever you are pointing on the walls. */
  const shadeHand = (dt: number, hand: { x: number; y: number } | null, shut: boolean): void => {
    const to = puppets.uHand.value;
    const want = hand && lampNow() > 0.4 && (over === null || over === "lantern" || over === "sheet") && !(grip && isToy(grip.what)) ? 0.9 : 0;
    to.w += (want - to.w) * (1 - Math.exp(-dt / 0.15));
    if (to.w < 0.015 && !want) to.w = 0;
    to.z += ((shut ? 1 : 0) - to.z) * (1 - Math.exp(-dt / 0.07));
    if (!hand || !want) return;
    const way = aim(hand.x, hand.y);
    const deep = (ROOM.back - eye.z) / Math.min(way.z, -0.05);
    const side = Math.abs(way.x) > 1e-4 ? (Math.sign(way.x) * ROOM.half - eye.x) / way.x : Infinity;
    const far = Math.min(deep, side);
    const x = side < deep ? Math.sign(way.x) * (ROOM.half + (eye.z + way.z * far) - ROOM.back) : eye.x + way.x * far;
    // A little further from the lantern than your hand is.
    to.x = x + 0.6;
    to.y = eye.y + way.y * far + 0.4;
  };
  const handle = (dt: number, state: FrameState, skills: Skill[]): void => {
    if (!ade || !ctx) return;
    const pointer = state.pointer === true;
    const g = gestures.update(dt, state.hands ?? [], size.width / Math.max(size.height, 1), "hold");
    if (g.zoom !== null) {
      zoom.want = clamp(zoom.from * g.zoom, 1, CLOSEST);
      if (g.middle && zoom.from < 1.05 && zoom.now < 1.05) middleOf(g.middle);
      const past = Math.log((zoom.from * g.zoom) / CLOSEST) - (zoom.from < CLOSEST * 0.95 ? 0.15 : 0);
      if (past > 0 && g.middle && find(g.middle.x, g.middle.y)?.what === "telescope") lean.hold(past);
      skills.push("zoom");
    } else zoom.from = zoom.want;

    const { hand } = g;
    const met = hand ? find(hand.x, hand.y) : null;
    over = met?.what ?? null;
    // What your hand is over, or else the air in front of him.
    noticed = hand && (Math.hypot(hand.stepX, hand.stepY) > 0.0006 || g.holding) ? 2.6 : noticed - dt;
    ade.handAt(eye, hand ? aim(hand.x, hand.y) : null);
    if (hand) {
      const way = aim(hand.x, hand.y);
      const far = met ? 0 : (SEAT.z + 5.5 - eye.z) / Math.min(way.z, -0.1);
      point = (point ?? new Vector3()).copy(met ? met.at : eye.clone().addScaledVector(way, far));
      if (met) point.z += 0.8;
    }

    if (hand && g.holding) {
      if (!grip) {
        grip = { what: over ?? "room", moved: 0, since: 0, up: 0, took: false };
        lastAt = null;
        if (over) {
          skills.push("touch");
          // His head waits to see whether this is a pat or a stroke.
          // A thing waits to see whether you mean to carry it.
          if (!isToy(over) && over !== "ear" && over !== "cap" && over !== "lantern") {
            touchedAt = time;
            touch(over, met!.at);
          }
        }
      }
      grip.since += dt;
      if (grip.what !== "telescope") thinkAgain();
      grip.moved += Math.hypot(hand.stepX, hand.stepY);
      const at = eye.clone().addScaledVector(aim(hand.x, hand.y), (SEAT.z + 2 - eye.z) / Math.min(aim(hand.x, hand.y).z, -0.1));
      grip.up += hand.stepY;
      life?.company();
      pace.lerp(spare.set(hand.stepX * halfWide, hand.stepY * halfWide * size.height / size.width, 0).multiplyScalar(1.25 / Math.max(dt, 0.004)), 0.35);
      if (isToy(grip.what)) {
        const toy = toys!.props[grip.what];
        if (!grip.took && grip.moved > 0.035) {
          grip.took = true;
          life!.yours(grip.what);
          skills.push("feed");
        }
        if (grip.took) {
          const to = at3(hand.x, hand.y, SEAT.z + 4.6);
          to.y = Math.max(to.y, FLOOR + toy.r);
          toy.mesh.position.lerp(to, 1 - Math.exp(-dt / 0.05));
          life!.tempt(toy.mesh.position);
          point = toy.mesh.position.clone();
          noticed = 2;
        }
      } else if (lastAt && (over === "head" || over === "cap" || over === "ear") && grip.what !== "room") whose?.stroke(at, at.x - lastAt.x, at.y - lastAt.y, dt);
      else if (grip.what === "room") {
        peek.tx = clamp(peek.tx - hand.stepX * 34, -34, 34);
        peek.ty = clamp(peek.ty - hand.stepY * 18, -12, 14);
        if (grip.moved > 0.1) skills.push("around");
      } else if (grip.what === "lantern") {
        swing.vx += hand.stepX * 9;
        swing.vz += hand.stepY * 3;
      }
      lastAt = at;
    } else {
      // A hand passing over his head without pressing still strokes it, a little.
      if (hand && (over === "head" || over === "cap") && !pointer) {
        const at = met!.at;
        if (lastAt) whose?.stroke(at, at.x - lastAt.x, at.y - lastAt.y, dt * 0.7);
        lastAt = at.clone();
      } else lastAt = null;
      if (grip) {
        if (grip.took && isToy(grip.what)) {
          const near = ade.hit(eye, aim(lastHand.x, lastHand.y));
          life!.given(grip.what, near?.part ?? null, spare.set(clamp(pace.x, -70, 70), clamp(pace.y, -40, 75), -6 - 0.35 * Math.max(pace.y, 0)));
        } else if ((isToy(grip.what) || grip.what === "ear" || grip.what === "cap" || grip.what === "lantern") && grip.moved < (grip.what === "ear" ? 0.09 : 0.035) && time - touchedAt > 0.4) {
          touchedAt = time;
          touch(grip.what, lampAt);
        }
      }
      lastGrip = grip;
      grip = null;
      pace.set(0, 0, 0);
    }
    if (hand) [lastHand.x, lastHand.y] = [hand.x, hand.y];
    shadeHand(dt, hand, g.holding);
    cursors.show(pointer ? [] : g.hands, g.active, over !== null);
    ctx.renderer.domElement.style.cursor = !pointer ? "" : grip?.what === "room" ? "grabbing" : grip?.took ? "grabbing" : over === "head" || over === "cap" || (over && isToy(over)) ? "grab" : over ? "pointer" : "";
  };

  /** Nobody listens to a page that isn't in front. */
  let goneAt = 0;
  const onHide = (): void => {
    if (asleep) return;
    if (document.hidden) {
      goneAt = Date.now();
      life?.hush();
      leaveOff();
    } else {
      arrive();
      if (Date.now() - goneAt > 4000) hiding.owed = 1.6;
    }
  };

  return {
    guide: ROOM_GUIDE,
    /** Praying, reading or asleep: not the time to be told whom to tickle. */
    get quiet() {
      return life?.still ?? false;
    },
    get hour() {
      return hour;
    },
    setHour(to) {
      hour = to;
    },
    get zoom() {
      return zoom.want;
    },
    arrive() {
      shadowIn = 0;
      arrive();
    },
    approach(way) {
      coming = way;
    },
    catchUp,
    brush() {
      voice?.rest(false);
      playing()?.say("cloth", 2.2);
    },
    knows(animals) {
      life?.knows(animals);
    },
    async warm() {
      if (!ctx || !light) return;
      await ctx.warm(solid);
      await ctx.warm(still);
      // And the shadows, which are drawn their own way.
      await light?.build(ctx, solid);
      if (!ctx) return;
      const [a, b] = [solid.visible, still.visible];
      solid.visible = true;
      light?.cast(ctx, solid, spare.copy(MIDDLE));
      [solid.visible, still.visible] = [a, b];
    },
    get peering() {
      return peering;
    },
    lookIn: comeCloser,
    get alight() {
      return Math.max(lit.value, power.bright);
    },
    get darkened() {
      return byHand && !burning && power.bright < 0.1;
    },
    get moving() {
      return (ade?.busy ?? false) || (sister?.here ? sister.child.busy : false) || (toys?.moving ?? false) || (extras?.moving ?? false) || (scope?.moving ?? false) || looking || (goat?.busy ?? false) || (wall?.busy ?? false) || puppets.uPuppetMore.value.y > 0;
    },
    init(context) {
      ctx = context;
      voice = context.audio.add(createRoomVoice);
      voice.rest(asleep);
      calls = context.audio.add(createCalls);
      calls.rest(asleep);
      document.addEventListener("visibilitychange", onHide);
      return build(context);
    },
    update(dt, state) {
      const skills: Skill[] = [];
      if (!ctx || !ade || !light || !life || !toys || asleep) return skills;
      const step = Math.min(dt, 0.05);
      time += step;
      hour += step / 3600;
      breeze.value = time;
      lookIn(ctx.camera, step);
      obey(state.commands ?? [], skills);

      // The lantern is a weight on a string.
      const pull = 5.2;
      swing.vx += (-swing.x * pull - swing.vx * 0.32 + 0.010 * Math.sin(time * 0.7)) * step;
      swing.vz += (-swing.z * pull - swing.vz * 0.32) * step;
      swing.x = clamp(swing.x + swing.vx * step, -0.6, 0.6);
      swing.z = clamp(swing.z + swing.vz * step, -0.5, 0.35);
      lantern.rotation.set(-swing.z, 0, swing.x);
      lantern.updateMatrixWorld(true);
      lantern.localToWorld(lampAt.set(0, FLAME, 0));

      handle(step, state, skills);
      hideAndSeek(step, state);
      if (lean.update(step) === 1 && !peering) {
        lean.reset();
        tryTelescope(true);
      }
      wink(step);
      fidgets.update(step, !state.active && behind <= 0 && !life.still && !life.listening && !(sister?.abed ?? false));
      tend(step);
      setLight();
      if (behind > 0) catchUp();
      live(step);
      giveBack(step);
      blobs();
      // With no graphics card, the shadows follow a little behind.
      if (!ctx.software || shadowIn-- <= 0) {
        shadowIn = 3;
        light.cast(ctx, solid, spare.copy(MIDDLE));
      }
      return skills;
    },
    resize(to) {
      size = { ...to };
      layOut();
    },
    sleep(on) {
      asleep = on;
      solid.visible = still.visible = !on;
      if (on) {
        life?.leave();
        leaveOff();
        if (ctx) ctx.renderer.domElement.style.cursor = "";
        cursors.show([], 0, false);
        grip = lastGrip = null;
        zoom.now = zoom.want = 1;
        peek.x = peek.y = peek.tx = peek.ty = 0;
        peering = looking = false;
        lean.reset();
      } else dress();
      voice?.rest(on);
      calls?.rest(on);
    },
    dispose() {
      document.removeEventListener("visibilitychange", onHide);
      life?.dispose();
      toys?.dispose();
      rescued?.dispose();
      voice?.dispose();
      calls?.dispose();
      sister?.child.dispose();
      ade?.dispose();
      light?.dispose();
      cursors.dispose();
      for (const thing of new Set(geometries)) thing.dispose();
      ctx?.scene.remove(solid, still);
      if (!asleep) {
        ctx?.setBloom(null);
        ctx?.setGrade(null);
        if (ctx) ctx.renderer.domElement.style.cursor = "";
      }
      ade = null;
    },
  };
};
