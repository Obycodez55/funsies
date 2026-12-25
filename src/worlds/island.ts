import {
  Color, Euler, Quaternion, DepthTexture, Group, HalfFloatType, type InstancedMesh, LessEqualCompare, LinearFilter, Matrix4, Mesh, OrthographicCamera, PerspectiveCamera,
  PlaneGeometry, Points, Vector3, WebGLRenderTarget, type BufferGeometry, type Material, type Object3D, type Texture, type WebGLRenderer,
} from "three";
import { createBreather } from "../shared/breathe";
import { drawn } from "../shared/drawn";
import { physicalScreenCm, seeAsFarAs } from "../core/camera";
import { DEFAULT_HEAD_Z_CM } from "../shared/constants";
import { IS_TOUCH } from "../shared/device";
import { takeDizzy } from "../shared/dizzy";
import { find, hasFound } from "../shared/finds";
import { clamp, lerp, smooth } from "../shared/math";
import { defaultGradeProfile, spaceBloomProfile } from "../shared/postfx";
import { createCalls, type Calls } from "../core/calls";
import { afterTheFirst } from "../core/deliveries";
import { createRecordings } from "../core/island-recordings";
import { createIslandEngine } from "../core/island-sound";
import type { Voice } from "../core/audio";
import type { AppContext, SceneModule, Touchable } from "../shared/types";
import { createDayDial } from "../ui/day-dial";
import { beatIn, blink, createRig, HOME_FOCUS, LIGHT_AT, ROUND, screenUniforms, SEA_Y } from "./fall-path";
import { createAround, floorAt } from "./island-around";
import { createBirds, type Birds } from "./island-birds";
import { plantIsland, thin } from "./island-green";
import { realHour } from "../shared/clock";
import { harmattan } from "../shared/dates";
import { bowNow, rainNow, turnWeather } from "../shared/weather";
import { createRain } from "./island-rain";
import { ARRIVE_AT, CLOUD_HOUR, createHours } from "./island-hours";
import { createMooring, HALF_LONG } from "./island-canoe";
import { buildCanoe, buildIsland, CROWNS, FALLS, FIRE_AT, HOUSE_FRONT, HOUSE_TURN, KIND, land, LANTERN_AT } from "./island-land";
import { createCoconutCrab, createRoofGoat, createShutters } from "./island-secrets";
import { createFidgets } from "./fidgets";
import { createFireworks } from "./island-fireworks";
import { createFireflies, createGulls } from "./island-life";
import { createLure } from "./island-lure";
import { createFarLights, createFlare, createHorizon, createPane, createSurface, makeLandMap, makeWaves, PANE } from "./island-look";
import { createSpray, type Spray } from "./island-spray";
import { createWashing, type Washing } from "./island-washing";
import { createStir, type Stir } from "./island-stir";
import { createCrabs, createDolphins, createFalls, createFire, createLantern, createPalms, createStar, FALLS_FOOT } from "./island-things";
import { BASKET_AT, BOARD_AT, createModels, type Models } from "./island-models";
import { createPhotos } from "./island-photos";
import { createPicker, type Hit, type Pickable, type Place } from "./island-touch";
import { isDeep, prayerAt } from "./prayers";
import { NOISE_MAP } from "./space-look";

/** An island off Lagos at whatever hour you like: a bay, a hill, one lit window, and the sea right up to the glass. */

const SIGHT_CM = 4000;
const DESIGN_WIDTH_CM = 30;
/** Start at any time with ?hour=0 to 24. */
const ASKED_HOUR = new URLSearchParams(window.location.search).get("hour");
/** Where the up and down keys stop: dawn, morning, noon, late sun, sunset, dusk, moonlight. */
const STOPS = [6.4, 8.5, 12.5, 17.3, ARRIVE_AT, 18.9, 22];
/** How closely the light follows your hand. */
const FOLLOW_TAU = 0.16;
/** What the shadows cover: a ball around the island. */
const SHADOW_CENTRE = new Vector3(-1, -3, -31);
const SHADOW_REACH = 38;
/** The shadows are drawn over this many frames. */
const SHADOW_BITS = 3;
/** Reflections are drawn this many times smaller: the waves break them up anyway. */
const MIRROR_SHRINK = 2;
/**
 * While you hold nearly still, they are drawn every other frame. Only the palms swaying could give that away, and not in
 * this time. Once you move further than this from where they were drawn, by the island's own measure, they'd trail behind.
 */
const MIRROR_KEEPS = { seconds: 0.06, eye: 0.1 };

/** He drums for two rounds of his rhythm out of every so many. */
const DRUMS_EVERY = 9;
const PITCHES = [0.6, 0.6, 0.15, 0.95];

/** After a tap on the window: the light dips, then someone comes to look. */
const DIP_SECONDS = 1.7;
const VISIT_SECONDS = 5.2;
/** Where on the screen a key stirs the water: wherever there is some, near enough to see it well. */
const STIR_SPOTS = [[-0.1, -0.72], [-0.42, -0.6], [0.2, -0.55], [0.5, -0.66], [-0.65, -0.45], [0.7, -0.35], [0, -0.3]] as const;
/** Dolphins only come where it is this far off, and this deep. */
const DOLPHINS_FROM = 62;
const DOLPHINS_DEEP = -1.0;

/** It is the time where you are, unless you have moved it on or back by this many hours. That lasts until you go. */
let shift = ASKED_HOUR === null ? 0 : (Number(ASKED_HOUR) || 0) - realHour();

/** Off the end of the jetty, where the sand drops away. */
const DIVE_AT = new Vector3(11.5, SEA_Y, -5);
const DEEP_ENOUGH = -1.2;


/** What a press takes hold of: something, the island itself, or the sky with its time of day. */
export type Grip = "thing" | "island" | "sky";

export interface IslandWorld extends SceneModule {
  root: Object3D;
  /** Has the graphics card get everything ready, which it would otherwise stop for on the way down. */
  rehearse(): Promise<void>;
  /** Part-way down to it, 0 to 1. */
  arrive(way: number, shake: { x: number; y: number }): void;
  /** Lowered into the water by so many centimetres of the screen, 0 for not at all, and how muffled it sounds. */
  sink(by: number, muffled: number): void;
  sleep(asleep: boolean): void;
  /** You are under the sea: draw nothing up here, but keep the time, and your place. */
  under(on: boolean): void;
  /** The hour just now. */
  readonly hour: number;
  readonly waves: Texture | null;
  /** Where the water meets the glass before you sink at all, in centimetres up from the middle of the screen. */
  waterline(): number;
  /** The water at that point on the screen, or the nearest place deep enough to go into. */
  waterAt(x: number, y: number): Vector3 | null;
  /** Goes down to the water there, or off the jetty. Call what it gives you to go back to where you were. */
  leanOver(at: Vector3 | null): () => void;
  /** Lights the glow in the water by the jetty, once there is something down there. */
  lure(on: boolean): void;
  /** Where the jellyfish at that point on the screen is, if there is one: the way down. */
  lureAt(x: number, y: number): Vector3 | null;
  /** They gather round a hand over the water. */
  tempt(at: { x: number; y: number } | null): void;
  /** Whether any of them can be seen from here. */
  readonly luring: boolean;
  /** Move the time on or back, by so many hours. */
  turn(hours: number): void;
  /** To the next of the day's best moments, or the one before. */
  skip(way: number): void;
  /** Back to where you arrived, and the light you arrived in. */
  home(): void;
  /** You have knocked, and someone is coming to see. */
  readonly answering: boolean;
  /** You are close to the window, and looking at it. */
  readonly facingWindow: boolean;
  /** Someone comes to the window without being knocked for. */
  expect(): void;
  /** The light in the window is out, or back on. */
  darken(on: boolean): void;
  /** Up to the lit window from wherever you are, until it fills the glass at 1. At 0 you are back where you were. */
  nearWindow(way: number): void;
  /** Round the island and up or down, in radians. */
  swing(turn: number, lift: number): void;
  /** How close you have come: 1 is where you arrive. */
  readonly zoom: number;
  /** Come so close, towards what is at that point on the screen. */
  comeCloser(zoom: number, at?: { x: number; y: number }): void;
  /** What a hand or the mouse is over. */
  /** Whether you have touched the sky since you last asked. */
  wished(): boolean;
  over(x: number, y: number): { thing: Touchable | null; place: Place };
  /** Touches whatever is there, and says what dragging from there will do. */
  press(x: number, y: number): Grip;
  /** The hand has moved on, still holding. */
  drag(x: number, y: number): void;
  /** Let go. `still` if the hand never moved. */
  release(still: boolean): void;
  /** The same without pointing, for the keyboard. */
  touch(thing: Touchable): void;
}

export const createIslandWorld = (): IslandWorld => {
  /** How near the lit window you have flown, 0 to 1, and where you set out from. */
  let near = 0;
  let setOut: { at: Vector3; turn: number; lift: number; zoom: number; back: () => void } | null = null;
  // Right up at the glass you are lower than the roof, and closer than you could stand.
  const rig = createRig((x, z) => floorAt(x, z) - 9 * smooth(0.05, 0.5, near));
  const around = createAround();
  rig.root.visible = false;
  const clock = { value: 0 };
  const glow = { value: 1 };
  const hours = createHours();
  const looker = { value: new Vector3() };
  const ratio = { value: 1 };
  const flare = { value: 0 };
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const textures: Texture[] = [];
  const planted: InstancedMesh[] = [];
  let ctx: AppContext | null = null;
  let wanted = realHour() + shift;
  let hour = wanted;
  const choose = (to: number): void => {
    wanted = to;
    shift = to - realHour();
    dial.stir();
  };
  const dial = createDayDial(document.body, (to) => {
    // The short way round, not back through the whole day.
    choose(to + 24 * Math.round((wanted - to) / 24));
  });

  /** What the water reflects. */
  const solid = new Group();
  rig.world.add(solid);
  const mooring = createMooring();
  const canoe = mooring.body;
  const mirror = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
  const below = new PerspectiveCamera();
  below.matrixAutoUpdate = below.matrixWorldAutoUpdate = false;
  const flip = new Matrix4();
  const turned = new Matrix4();
  const oldClear = new Color();
  /** The view the reflections were last drawn from, when and where that was, and whether they have sat out a frame since. */
  const mirrorFrom = { value: new Matrix4() };
  const mirroredEye = new Vector3();
  let [mirroredAt, mirrorRested] = [-Infinity, false];

  const casting = { value: 0 };
  const shadow: { value: DepthTexture | null } = { value: null };
  const shadowFrom = { value: new Matrix4() };
  const sun = new OrthographicCamera(-SHADOW_REACH, SHADOW_REACH, SHADOW_REACH, -SHADOW_REACH, 5, 125);
  let shade: WebGLRenderTarget | null = null;
  /** The next shadows are drawn here bit by bit, seen from `castFrom`, so no one frame has them all to draw. */
  let coming: WebGLRenderTarget | null = null;
  let castFrom = new Matrix4();
  let [bit, castAt] = [0, 0];
  const bits = Array.from({ length: SHADOW_BITS }, () => 0);
  /** Stands in for it while it is being drawn: it can't be read then. */
  let blank: WebGLRenderTarget | null = null;
  let pane: Mesh | null = null;
  let stir: Stir | null = null;
  /** Everything alive, or that you can set going. Made with the rest. */
  let life: {
    goat: ReturnType<typeof createRoofGoat>; wearer: ReturnType<typeof createCoconutCrab>; shutters: ReturnType<typeof createShutters>; washing: Washing;
    birds: Birds; palms: ReturnType<typeof createPalms>; crabs: ReturnType<typeof createCrabs>; dolphins: ReturnType<typeof createDolphins>;
    fire: ReturnType<typeof createFire>; lamp: ReturnType<typeof createLantern>; star: ReturnType<typeof createStar>; works: ReturnType<typeof createFireworks>; falls: ReturnType<typeof createFalls>; spray: Spray;
  } | null = null;
  let models: Models | null = null;
  let rain: ReturnType<typeof createRain> | null = null;
  const pickable: Pickable[] = [];
  const picker = createPicker(rig, () => pane, canoe, pickable);
  const [blaze, lantern, shaking, tall] = [{ value: 0 }, { value: 1 }, { value: new Vector3() }, { value: 1 }];
  const forward = new Vector3(0, 0, -1);
  const spotted = new Vector3();
  let voice: Voice<ReturnType<typeof createIslandEngine>> | null = null;
  let calls: Voice<Calls> | null = null;
  /** Half the width of sea in view at the glass, and how near to you it comes. */
  let view = { half: 15, near: 0 };
  /** As close as you have to be for the window to fill the glass. */
  let atWindow = 50;
  /** What a hand has hold of, and where it last was. */
  let held: { thing: "water" | "canoe" | "window" | "sky" | "falls" | "washing"; at: { x: number; y: number }; x: number; z: number; along: number } | null = null;
  /** Where a press landed on plain ground. */
  let tapped: Vector3 | null = null;
  let stirring = 0;
  let stirAt = 0;
  let spot = 0;
  const dip = { value: 0 };
  const someone = { value: new Vector3(2, 0, 0) };
  /** Nobody has a light on in there. */
  const darkness = { now: 0, to: 0 };
  let dipped = Infinity;
  let visited = Infinity;
  /** From left to right across the view, for the ear. */
  const sideOf = (x: number, z: number): number => {
    if (!ctx) return 0;
    spotted.set(x, SEA_Y, z).applyMatrix4(rig.world.matrixWorld).sub(ctx.camera.position);
    return clamp((spotted.x / Math.max(Math.abs(spotted.z), 5)) * 3.2, -0.9, 0.9);
  };
  /** Quieter the further off it is. */
  const loudAt = (at: { x: number; z: number }): number => clamp(75 / Math.max(Math.hypot(at.x - rig.eye.x, at.z - rig.eye.z), 1), 0.15, 1.5);
  /** Fingers on a phone cover more of the scene. */
  const reach = (): number => (view.near > 25 ? 0.95 : 0.5);

  const splash = (x: number, z: number, strength = 1): void => {
    const grown = stir?.reachTo(x, z, Math.hypot(x - rig.eye.x, z - rig.eye.z)) ?? 1;
    stir?.add({ x0: x, z0: z, x1: x, z1: z, reach: reach() * grown, push: 0.30 * strength * Math.min(grown, 2.5), light: 0.8 * strength });
    life?.spray.splash({ x, y: SEA_Y, z }, 0.32 * strength * Math.min(grown, 3), 7);
    voice?.playing?.splash(sideOf(x, z), strength * Math.min(loudAt({ x, z }) * grown, 1));
  };
  /** Something heavy going in or coming out. It doesn't take the ripples away from your hand. */
  const plunge = (at: Vector3, strength: number): void => {
    if (!stir || !life) return;
    if (!stir.busy || stir.covers(at.x, at.z)) {
      const grown = stir.reachTo(at.x, at.z, at.distanceTo(rig.eye));
      stir.add({ x0: at.x, z0: at.z, x1: at.x, z1: at.z, reach: 0.9 * Math.max(grown, 1), push: 0.34 * strength, light: 0.7 * strength });
    }
    life.spray.splash({ x: at.x, y: SEA_Y, z: at.z }, strength, 20);
  };
  const startle = (at: Vector3, reachOut = 1): void => {
    const count = life?.birds.startle(at, reachOut) ?? 0;
    if (count) voice?.playing?.flutter(sideOf(at.x, at.z), count, loudAt(at));
  };
  const shakePalm = (which: number): void => {
    const crown = CROWNS[which];
    if (!life || !crown) return;
    life.palms.rustle(crown.x, crown.z, 1);
    life.palms.drop(which);
    if (Math.random() < 0.4) life.palms.drop(which);
    voice?.playing?.rustle(sideOf(crown.x, crown.z), loudAt(crown));
    startle(crown, 0.7);
  };
  const scare = (x: number, z: number, far: number): void => {
    if (life?.crabs.scare(x, z, far)) voice?.playing?.skitter(sideOf(x, z), loudAt({ x, z }));
  };
  const leap = (near: Vector3): boolean => {
    if (!life?.dolphins.leap(near, rig.eye)) return false;
    voice?.playing?.whistle(sideOf(near.x, near.z), loudAt(near));
    return true;
  };
  /** Brings them up wherever there is open water in view, the nearer the better. */
  const callDolphins = (): void => {
    if (!ctx) return;
    const spots: Vector3[] = [];
    for (let i = 0; i < 40; i++) {
      const { hit, place, at } = picker.look((Math.random() - 0.5) * 1.8, -0.03 - 0.4 * Math.random(), ctx.camera);
      if (place === "sea" && at && (!hit || hit.thing === "water") && at.distanceTo(rig.eye) > DOLPHINS_FROM && land(at.x, at.z) < DOLPHINS_DEEP) spots.push(at.clone());
    }
    spots.sort((a, b) => a.distanceTo(rig.eye) - b.distanceTo(rig.eye)).some(leap);
  };
  const lightFire = (): void => {
    if (life) voice?.playing?.fire(sideOf(FIRE_AT.x, FIRE_AT.z), life.fire.toggle());
  };
  const switchLantern = (): void => {
    life?.lamp.toggle();
    voice?.playing?.click(sideOf(LANTERN_AT.x, LANTERN_AT.z));
  };
  let wished = false;
  const wish = (toward: Vector3): void => {
    if (!life) return;
    wished = true;
    // There are no stars by day, or in the rain: then it is the weather that turns.
    if (hours.star.value < 0.12) return turnWeather();
    toward.y = Math.max(toward.y, 0.05);
    life.star.fall(toward.normalize());
    voice?.playing?.shimmer(clamp(toward.dot(forward.clone().cross(new Vector3(0, 1, 0))) * 3, -0.8, 0.8));
  };
  const partFalls = (at: Vector3, seconds?: number): void => {
    life?.falls.part(at, seconds);
    voice?.playing?.splash(sideOf(at.x, at.z), 0.7);
  };
  const liftLid = (): void => {
    if (!models) return;
    models.lift();
    voice?.playing?.lid(sideOf(BASKET_AT.x, BASKET_AT.z), loudAt(BASKET_AT));
  };
  const rattleSeeds = (): void => {
    models?.rattle();
    voice?.playing?.seeds(sideOf(BOARD_AT.x, BOARD_AT.z), loudAt(BOARD_AT));
  };
  const closeTo = (at: Vector3): boolean => around.seen.zoom > 2.5 && around.seen.focus.distanceTo(at) < 7 && forward.z < 0;
  /** Small things are gone up to first. True once you are there. */
  const isNear = (at: Vector3): boolean => {
    if (closeTo(at)) return true;
    // From a little above, to see into it.
    around.visit(at.clone().setY(at.y - 0.5), 0.1, 0.40, 6);
    return false;
  };
  /** Too small to mean from the water, where a finger covers the window behind them as well. */
  const whenNear = (small: Pickable, at: Vector3): Pickable => ({ thing: small.thing, hit: (ray) => (closeTo(at) ? small.hit(ray) : null) });
  /** Things that answer to one touch. Dragging on from them moves you round. */
  const greet = ({ thing, at, which }: Hit): void => {
    if (!life) return;
    if (thing === "goat") pokeGoat();
    else if (thing === "crab" && which < 0) {
      life.wearer.hide();
      voice?.playing?.skitter(sideOf(at.x, at.z), loudAt(at));
    } else if (thing === "birds") startle(life.birds.where(which));
    else if (thing === "palm") shakePalm(which);
    else if (thing === "crab") scare(at.x, at.z, 3.2);
    else if (thing === "fire") lightFire();
    else if (thing === "lantern") switchLantern();
    else if (thing === "falls") partFalls(at);
    else if (thing === "basket") liftLid();
    else if (thing === "board") rattleSeeds();
    else if (thing === "washing") pullDown(which);
    else if (thing === "shutters") bother();
  };
  const pullDown = (which: number): void => {
    if (!life || which < 0) return;
    const at = life.washing.where(which);
    const did = life.washing.pull(which);
    if (did === "saved") calls?.playing?.pop(sideOf(at.x, at.z), true);
    if (did === "soaked") voice?.playing?.splash(sideOf(at.x, at.z), 0.35 * loudAt(at));
    else voice?.playing?.rustle(sideOf(at.x, at.z), 0.8 * loudAt(at));
  };
  /** Someone in the house is waiting to grab it. */
  const throughWindow = (): void => {
    life?.shutters.open();
    life?.shutters.rattle();
    voice?.playing?.click(sideOf(LIGHT_AT.x, LIGHT_AT.z));
  };
  /** Up close the goat is met by looking. Then it is somewhere else as soon as you look away. */
  let goatMet = false;
  let goatSeen = 0;
  const onSand = new Vector3();
  const inView = (at: Vector3, edge = 1): boolean => {
    if (!ctx) return false;
    const { x, y, z } = spotted.copy(at).applyMatrix4(rig.world.matrixWorld).project(ctx.camera);
    return Math.abs(x) < edge && Math.abs(y) < edge && z < 1;
  };
  const meetGoat = (): void => {
    goatMet = true;
    find("island-goat");
  };
  const pokeGoat = (loud = 1): void => {
    if (!life) return;
    const { x, z } = life.goat.at;
    if (loud === 1) {
      life.goat.poke();
      meetGoat();
      // It is a small canoe for a goat.
      if (life.goat.aboard) mooring.shove(0.5, -0.4, 1.35);
    } else life.goat.goat.bleat();
    calls?.playing?.bleat(sideOf(x, z), loud * loudAt({ x, z }));
  };
  const moveGoat = (): void => {
    goatMet = false;
    goatSeen = 0;
    life?.goat.move();
  };
  const watchGoat = (dt: number): void => {
    if (!life || !ctx) return;
    const { goat, wearer } = life;
    const { at } = goat;
    if (at.distanceTo(rig.eye) < 34 && inView(at, 0.75)) goatSeen += dt;
    if (goatSeen > 2 && !goatMet) meetGoat();
    if (goatMet && !goat.places().some((place) => inView(place, 1.15))) moveGoat();
    // Even a goat has to look at that.
    goat.update(dt, wearer.rising ? onSand.copy(wearer.at).setY(SEA_Y + 0.4).applyMatrix4(rig.world.matrixWorld) : ctx.camera.position);
  };
  const fidgets = createFidgets([
    () => {
      if (!life || !inView(LIGHT_AT, 0.9)) return false;
      life.shutters.rattle();
      voice?.playing?.click(sideOf(LIGHT_AT.x, LIGHT_AT.z));
      window.setTimeout(() => voice?.playing?.click(sideOf(LIGHT_AT.x, LIGHT_AT.z)), 280);
      return true;
    },
    () => {
      const near = CROWNS.filter((crown) => inView(crown, 0.8)).sort((a, b) => a.distanceTo(rig.eye) - b.distanceTo(rig.eye))[0];
      if (!life || !near) return false;
      life.palms.rustle(near.x, near.z, 0.45);
      voice?.playing?.rustle(sideOf(near.x, near.z), 0.35 * loudAt(near));
      return true;
    },
    () => {
      if (!life || goatMet || !inView(life.goat.at, 0.95)) return false;
      pokeGoat(0.4);
      return true;
    },
  ]);
  const knock = (): void => {
    if (dipped < 0.4) return;
    dipped = 0;
    life?.shutters.open();
    if (visited > VISIT_SECONDS) visited = 0;
    voice?.playing?.knock(sideOf(LIGHT_AT.x, LIGHT_AT.z));
  };
  /** Whoever is in there likes their shutters where they are. Once shut, a tap on them is a knock. */
  const bother = (): void => {
    if (!life) return;
    if (life.shutters.closed) return knock();
    life.shutters.slam();
    find("shutters");
  };
  const shutterHeard = (what: "bang" | "creak" | "peek"): void => {
    const side = sideOf(LIGHT_AT.x, LIGHT_AT.z);
    const loud = loudAt(LIGHT_AT);
    if (what === "bang") {
      voice?.playing?.thud(side, 0.9 * loud);
      voice?.playing?.click(side);
      return;
    }
    voice?.playing?.creak(side, 0.6 * loud);
    // Has it gone?
    if (what === "peek") visited = 0.9;
  };
  /** Everything here went round with the Earth, and hasn't stopped yet. */
  let reeling = -1;
  const reel = (dt: number): void => {
    if (!life || way < 1) return;
    if (reeling < 0) {
      if (dt > 0 && takeDizzy()) reeling = 0;
      return;
    }
    const was = reeling;
    reeling += dt;
    const now = (at: number): boolean => was < at && reeling >= at;
    if (now(0.7)) {
      life.birds.dizzy(17);
      voice?.playing?.flutter(0, 12, 1);
      mooring.shove(1.1, 0.9, 1.5);
    }
    // It was only standing there.
    if ((now(1.6) || now(6)) && !life.goat.aboard) pokeGoat(0.7);
    CROWNS.forEach((crown, i) => {
      if (!now(0.5 + i * 0.23)) return;
      life!.palms.rustle(crown.x, crown.z, 1);
      life!.palms.drop(i);
      life!.palms.drop(i);
      voice?.playing?.rustle(sideOf(crown.x, crown.z), 0.7 * loudAt(crown));
    });
    if (reeling > 2.5 && life.birds.some((at) => inView(at, 0.85))) find("dizzy");
    if (reeling > 18) reeling = -1;
  };
  const nudge = (x: number, z: number, along: number): void => {
    mooring.shove(x, z, along);
    voice?.playing?.thump(sideOf(canoe.position.x, canoe.position.z), clamp(Math.hypot(x, z) / 1.6, 0.3, 1));
  };
  /** The hull pushes water aside as it goes. */
  const wake = (dt: number): void => {
    const { speed } = mooring;
    if (!stir || speed < 0.12 || dt <= 0) return;
    if (!stir.busy) stir.reachTo(canoe.position.x, canoe.position.z, canoe.position.distanceTo(rig.eye));
    const push = Math.min(speed * 0.028, 0.07);
    for (const k of [-0.62, 0.05, 0.62]) {
      const x = canoe.position.x + Math.sin(canoe.rotation.y) * HALF_LONG * k;
      const z = canoe.position.z + Math.cos(canoe.rotation.y) * HALF_LONG * k;
      stir.add({ x0: x, z0: z, x1: x, z1: z, reach: 1.0, push, light: push * 0.7 });
    }
  };
  /** Someone in there is drumming, in time with the light. Never at prayer, nor while they sleep. */
  const drum = (dt: number, raining: number): void => {
    if (way < 1 || sunk > 0 || dt <= 0 || raining > 0.4) return;
    const round = Math.floor(clock.value / ROUND) % DRUMS_EVERY;
    if (round !== 1 && round !== 2) return;
    const beat = beatIn(clock.value, dt);
    if (beat < 0 || prayerAt(hour) !== null || isDeep(hour)) return;
    calls?.playing?.drum(sideOf(LIGHT_AT.x, LIGHT_AT.z), 0.55 * Math.min(loudAt(LIGHT_AT), 1.2), PITCHES[beat]!);
  };
  /** The light behind the curtain, and who comes to see. */
  const answer = (dt: number): void => {
    dipped += dt;
    visited += dt;
    const back = clamp(dipped / DIP_SECONDS, 0, 1);
    dip.value = back >= 1 ? 0 : smooth(0, 0.08, back) * (1 - smooth(0.42, 1, back)) * (0.82 + 0.18 * Math.sin(dipped * 41));
    glow.value = lerp(glow.value, -0.55, dip.value);
    darkness.now += (darkness.to - darkness.now) * (1 - Math.exp(-dt / 0.3));
    dip.value = Math.max(dip.value, darkness.now);
    glow.value = lerp(glow.value, -0.66, Math.max(darkness.now, life?.shutters.dark ?? 0));
    // In from the right, a look out past the curtain, and away to the left.
    const t = visited - 0.5;
    const x = t < 1.5 ? lerp(0.95, 0.36, smooth(0, 1.4, t)) : lerp(0.36, -1.05, smooth(3.0, 4.6, t));
    someone.value.set(x + 0.012 * Math.sin(visited * 2.1), smooth(1.2, 1.7, t) * (1 - smooth(2.7, 3.2, t)), visited > VISIT_SECONDS ? 0 : 1);
  };
  let waves: Texture | null = null;
  const lure = createLure();
  let shadedAt = -1;

  const photos = createPhotos();

  const depthOnly = (renderer: WebGLRenderer, size: number): WebGLRenderTarget => {
    const target = new WebGLRenderTarget(size, size);
    target.depthTexture = new DepthTexture(size, size);
    target.depthTexture.compareFunction = LessEqualCompare;
    target.depthTexture.minFilter = target.depthTexture.magFilter = LinearFilter;
    renderer.initRenderTarget(target);
    return target;
  };
  const drop = (target: WebGLRenderTarget | null): void => {
    target?.depthTexture?.dispose();
    target?.dispose();
  };

  /** What stands on the island is also drawn throwing its shadow, and in the water. */
  const practise = async (things: Object3D): Promise<void> => {
    if (!ctx) return;
    const [dark, wet] = [depthOnly(ctx.renderer, 4), new WebGLRenderTarget(4, 4, { type: HalfFloatType })];
    await ctx.warm(things, dark, wet);
    drop(dark);
    drop(wet);
  };

  const build = async (context: AppContext): Promise<void> => {
    const shared = { uNoise: NOISE_MAP, uTime: clock, uGlow: glow, uLooker: looker, uShadow: shadow, uShadowFrom: shadowFrom, uCasting: casting, uGlass: rig.glass, uBlaze: blaze, uLantern: lantern, uShake: shaking, ...photos.uniforms, ...hours.uniforms };
    const shadowSize = context.software ? 512 : IS_TOUCH ? 1024 : 2048;
    shade = depthOnly(context.renderer, shadowSize);
    // With no graphics card they are hardly ever drawn, so one is enough.
    coming = context.software ? null : depthOnly(context.renderer, shadowSize);
    blank = depthOnly(context.renderer, 1);
    shadow.value = shade.depthTexture;
    const breathe = createBreather();
    waves = await makeWaves(breathe);
    const landMap = await makeLandMap(breathe);
    textures.push(waves, landMap);
    stir = createStir(landMap, context.software);
    stir.fit(view.half, view.near);
    await context.warm(stir.sheet);
    const uniforms = {
      ...shared, ...screenUniforms(rig, context.camera),
      uWaves: { value: waves }, uLand: { value: landMap }, uMirror: { value: mirror.texture }, uMirrorFrom: mirrorFrom,
      ...stir.uniforms, ...lure.uniforms,
    };
    const add = (mesh: Mesh | Points, to: Object3D): void => {
      geometries.push(mesh.geometry);
      materials.push(mesh.material as Material);
      to.add(mesh);
    };
    const horizon = new Mesh(new PlaneGeometry(2, 2), createHorizon(uniforms));
    horizon.frustumCulled = false;
    // After everything solid, which hides most of it. What you can see through still comes later.
    horizon.renderOrder = 1000;
    add(horizon, rig.world);
    const far = createFarLights({ ...shared, uEye: { value: rig.eye }, uRatio: ratio });
    const lights = new Points(far.geometry, far.material);
    lights.frustumCulled = false;
    add(lights, rig.world);

    const above = createFlare({ uGlow: glow, uRatio: ratio, uFlare: flare });
    const beacon = new Points(above.geometry, above.material);
    beacon.renderOrder = 900;
    beacon.frustumCulled = false;
    add(beacon, rig.world);

    const surface = createSurface(shared, new Matrix4());
    // Most of what there is to draw is leaves. Then palms, and whatever moves about.
    const leaves = createSurface(shared, new Matrix4(), [KIND.leaf]);
    const living = createSurface(shared, new Matrix4(), [KIND.leaf, KIND.bark, KIND.plain]);
    const built = await buildIsland(breathe, context.software);
    const ground = new Mesh(built.ground, surface);
    // The far islands are always in it, so it is never out of sight.
    ground.frustumCulled = false;
    ground.userData.still = true;
    add(ground, solid);
    const standIns = new Mesh(built.standIns, surface);
    standIns.frustumCulled = false;
    add(standIns, solid);
    models = createModels(shared, living, standIns, rig.eye);
    for (const plants of await plantIsland(leaves, living, context.software, breathe)) {
      add(plants, solid);
      planted.push(plants);
    }
    add(createGulls(shared), rig.world);
    add(createFireflies({ ...shared, uRatio: ratio }), rig.world);
    await breathe();
    canoe.add(new Mesh(buildCanoe(), createSurface(shared, canoe.matrix)));
    const hull = canoe.children[0] as Mesh;
    geometries.push(hull.geometry);
    materials.push(hull.material as Material);
    solid.add(canoe);
    const rope = new Mesh(mooring.rope, surface);
    rope.frustumCulled = false;
    add(rope, solid);

    await breathe();
    const air = { ...uniforms, uRatio: ratio, uTall: tall };
    const spray = createSpray(air);
    add(spray.points, rig.world);
    rain = createRain({ ...air, uEye: { value: rig.eye } }, context.software);
    add(rain.mesh, rig.world);
    const birds = createBirds(living);
    await breathe();
    const palms = createPalms(living, shaking, {
      land(at, hard, wet) {
        if (wet) plunge(at, 0.35 + 0.4 * hard);
        else for (let i = 0; i < 6; i++) spray.throw({ x: at.x, y: at.y - 0.1, z: at.z, vx: (Math.random() - 0.5) * 2.4, vy: 0.4 + 0.9 * Math.random(), vz: (Math.random() - 0.5) * 2.4, life: 0.8, size: 0.16 + 0.14 * Math.random(), weight: 0 });
        if (wet) voice?.playing?.splash(sideOf(at.x, at.z), 0.8 * hard * loudAt(at));
        else voice?.playing?.thud(sideOf(at.x, at.z), hard * loudAt(at));
        if (hard > 0.3) {
          scare(at.x, at.z, 2.5);
          startle(at, 0.6);
        }
      },
      rest: (which, at) => life?.wearer.rested(which, at),
      reuse: (which) => life?.wearer.lost(which),
    });
    const crabs = createCrabs(living);
    const wearer = createCoconutCrab(palms, crabs);
    // What moves on its own needs a surface that knows where it is.
    const apart = (place: Matrix4): Material => {
      const own = createSurface(shared, place, [KIND.plain]);
      materials.push(own);
      return own;
    };
    const goat = createRoofGoat(apart, rig.world, canoe);
    goat.attach(solid);
    const shutters = createShutters(apart, shutterHeard);
    const washing = createWashing(apart(new Matrix4()), spray, {
      caught() {
        if (visited > VISIT_SECONDS) visited = 0;
        throughWindow();
        const { x, z } = washing.where(2);
        voice?.playing?.rustle(sideOf(x, z), 0.9 * loudAt({ x, z }));
      },
      saved: () => find("washing"),
      home(all) {
        throughWindow();
        if (all) visited = 0.4;
      },
    });
    for (const mesh of [...shutters.meshes, washing.mesh]) solid.add(mesh);
    for (const mesh of [...goat.goat.meshes, ...shutters.meshes, washing.mesh]) {
      mesh.frustumCulled = false;
      geometries.push(mesh.geometry);
    }
    await breathe();
    await breathe();
    const dolphins = createDolphins(living, (at, strength, leaving) => {
      plunge(at, strength);
      voice?.playing?.breach(sideOf(at.x, at.z), strength * Math.min(loudAt(at), 1), leaving);
    });
    const fire = createFire(air, spray);
    const lamp = createLantern(lantern);
    const star = createStar(air);
    const works = createFireworks(air, (loud) => way === 1 && calls?.playing?.boom(sideOf(1000, -3900), loud));
    const falls = createFalls(air, spray);
    for (const herd of [...birds.herds, palms.herd, crabs.herd, dolphins.herd]) {
      add(herd, solid);
      planted.push(herd);
    }
    for (const mesh of [fire.flames, star.mesh, works.mesh, ...falls.meshes]) add(mesh, rig.world);
    pickable.push(goat, wearer, birds, palms, crabs, fire, lamp, falls, whenNear(models.basket, BASKET_AT), whenNear(models.board, BOARD_AT), washing, shutters);
    life = { goat, wearer, shutters, washing, birds, palms, crabs, dolphins, fire, lamp, star, works, falls, spray };
    await breathe();

    pane = new Mesh(new PlaneGeometry(PANE.width, PANE.height), createPane({ ...shared, uDip: dip, uSomeone: someone }));
    pane.position.copy(LIGHT_AT);
    pane.rotation.y = HOUSE_TURN;
    pane.updateMatrix();
    add(pane, solid);
  };

  /** Draws only the plants that show: not those behind the hill from in front, nor `coarse`ly, the grass. */
  const showPlants = (coarse: boolean): void => {
    const { x, y, z } = rig.eye;
    const inFront = way === 1 && y - SEA_Y < 18 && z + 53 > 2.5 * Math.abs(x + 14) && z > -20;
    for (const plants of planted) {
      const { behind = false, fine = false, far = false } = plants.userData as { behind?: boolean; fine?: boolean; far?: boolean };
      plants.visible = !(inFront && (behind || (far && (coarse || ctx?.software)))) && !(fine && coarse);
      thin(plants.geometry, coarse);
    }
  };

  /**
   * Shares out what throws a shadow, by how many points it has. What stands still can be a
   * few frames old when it shows; anything that gets about is drawn last, just before.
   */
  const shareOut = (): void => {
    solid.traverse((object) => {
      const { isMesh, isInstancedMesh, geometry, count } = object as InstancedMesh;
      if (!isMesh || object.layers.mask !== 1) return;
      const { still = false, behind = false, far = false, fine = false } = object.userData as { still?: boolean; behind?: boolean; far?: boolean; fine?: boolean };
      const to = still ? bits.indexOf(Math.min(...bits)) : SHADOW_BITS - 1;
      const { fewer } = geometry.userData as { fewer?: number };
      if (!behind && !far && !fine) bits[to]! += (fewer ? fewer / 1.5 : geometry.getAttribute("position").count) * (isInstancedMesh ? count : 1);
      object.layers.enable(to + 1);
    });
  };

  /** Draws the island as the sun sees it, for the shadows. */
  const castShadows = ({ renderer, software }: AppContext): void => {
    if (!shade || !blank || !pane) return;
    // While the day is being turned they can't wait. Otherwise the trees sway slowly enough for a new one every few frames.
    const atOnce = Math.abs(shadedAt - hour) > (software ? 0.3 : 0.004);
    if (!coming && !atOnce) return;
    const target = coming ?? shade;
    if (atOnce) bit = 0;
    if (bit === 0) {
      if (!atOnce) shareOut();
      castAt = hour;
      sun.position.copy(SHADOW_CENTRE).addScaledVector(hours.keyDir, 65);
      sun.lookAt(SHADOW_CENTRE);
      sun.updateMatrixWorld();
      castFrom.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse);
    }
    const before = renderer.getRenderTarget();
    const shownFrom = shadowFrom.value;
    shadowFrom.value = castFrom;
    casting.value = 1;
    shadow.value = blank.depthTexture;
    pane.visible = false;
    sun.layers.set(atOnce ? 0 : bit + 1);
    renderer.autoClear = bit === 0;
    renderer.setRenderTarget(target);
    renderer.render(solid, sun);
    renderer.setRenderTarget(before);
    renderer.autoClear = true;
    pane.visible = true;
    casting.value = 0;
    if (atOnce || ++bit === SHADOW_BITS) {
      bit = 0;
      shadedAt = castAt;
      castFrom = shownFrom;
      if (coming) [shade, coming] = [coming, shade];
    } else shadowFrom.value = shownFrom;
    shadow.value = shade.depthTexture;
  };

  /** Draws the island upside down, as the still water would show it. */
  const reflect = ({ renderer, camera, software }: AppContext): void => {
    tall.value = drawn.height;
    ratio.value = drawn.ratio;
    const shrink = software ? 4 : MIRROR_SHRINK;
    const [width, height] = [Math.ceil(drawn.width / shrink), Math.ceil(drawn.height / shrink)];
    const fits = mirror.width === width && mirror.height === height;
    const still = clock.value - mirroredAt < MIRROR_KEEPS.seconds && mirroredEye.distanceTo(rig.eye) < MIRROR_KEEPS.eye;
    // With no graphics card, every other frame has to do even while you move.
    mirrorRested = !mirrorRested && fits && (still || software);
    if (mirrorRested) return;
    mirroredAt = clock.value;
    mirroredEye.copy(rig.eye);
    if (!fits) mirror.setSize(width, height);

    // There and back through the rig, turned over at the water in between.
    flip.makeScale(1, -1, 1).setPosition(0, 2 * SEA_Y, 0);
    turned.copy(rig.world.matrixWorld).multiply(flip).multiply(rig.inverse);
    camera.updateMatrixWorld();
    below.matrixWorld.multiplyMatrices(turned, camera.matrixWorld);
    below.matrixWorldInverse.copy(below.matrixWorld).invert();
    below.projectionMatrix.copy(camera.projectionMatrix);
    below.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirrorFrom.value.multiplyMatrices(below.projectionMatrix, below.matrixWorldInverse).multiply(rig.world.matrixWorld);
    looker.value.copy(rig.eye);
    looker.value.y = 2 * SEA_Y - looker.value.y;

    const before = renderer.getRenderTarget();
    renderer.getClearColor(oldClear);
    const oldAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(mirror);
    renderer.render(solid, below);
    renderer.setRenderTarget(before);
    renderer.setClearColor(oldClear, oldAlpha);
    looker.value.copy(rig.eye);
  };

  /** How the island is turned when you look from there. */
  const lookingFrom = (turn: number, lift: number): Quaternion => new Quaternion().setFromEuler(new Euler(lift, 0, 0)).multiply(new Quaternion().setFromEuler(new Euler(0, -turn, 0)));
  let way = 0;
  let shake = { x: 0, y: 0 };
  let sunk = 0;
  let muffled = 0;
  let beneath = false;
  const up = new Vector3();
  let [lookedAt, lureSeen] = [-Infinity, false];
  /** Which of the jellyfish is there, with nothing in the way. */
  const lured = (x: number, y: number): number => {
    if (!ctx || !lure.on) return -1;
    const { hit, place } = picker.look(x, y, ctx.camera);
    if (place !== "sea" || (hit && hit.thing !== "water")) return -1;
    return lure.find({ from: rig.eye, toward: picker.way(x, y, ctx.camera) });
  };
  return {
    root: rig.root,

    async init(context) {
      ctx = context;
      await build(context);
      // With no graphics card they would cost more than they add.
      const pictures = ctx && !context.software ? photos.load(context.renderer) : afterTheFirst();
      if (!context.software) void pictures.then(() => ctx && models?.load(ctx, practise));
      if (!ctx) return;
      const recordings = createRecordings();
      // You see that the sand is only drawn before you hear that the sea is only made up.
      recordings.load(pictures);
      voice = context.audio.add((out) => createIslandEngine(out, recordings));
      calls = context.audio.add(createCalls);
      voice.rest(true);
      context.scene.add(rig.root);
    },
    async rehearse() {
      await ctx?.warm(rig.root);
      await practise(solid);
    },
    arrive(to, by) {
      way = to;
      shake = by;
    },
    sink(by, dull) {
      sunk = by;
      muffled = dull;
    },
    under(on) {
      beneath = on;
      rig.root.visible = !on;
      if (on) voice?.playing?.hush();
      voice?.rest(on);
      calls?.rest(on);
      if (on) held = null;
      if (on && goatMet) moveGoat();
      if (on) life?.washing.leave();
    },
    get hour() {
      return hour;
    },
    get waves() {
      return waves;
    },
    waterline() {
      if (!ctx) return 0;
      // Before any sinking: that is only a shift, so take it off again.
      up.set(0, 1, 0).transformDirection(rig.world.matrixWorld);
      spotted.set(rig.eye.x, SEA_Y, rig.eye.z).applyMatrix4(rig.world.matrixWorld);
      return spotted.dot(up) / up.y - sunk;
    },
    waterAt(x, y) {
      if (!ctx) return null;
      const { hit, place, at } = picker.look(x, y, ctx.camera);
      if (place !== "sea" || !at || (hit && hit.thing !== "water")) return null;
      // Too shallow to go under right there: off the jetty, then.
      return land(at.x, at.z) < DEEP_ENOUGH ? at.clone() : DIVE_AT.clone();
    },
    leanOver(at) {
      const back = around.keep();
      around.visit(at ?? DIVE_AT.clone(), around.seen.turn, 0.10, Math.max(at ? around.zoom : 0, 2.4));
      return back;
    },
    lure(on) {
      lure.on = on;
    },
    lureAt(x, y) {
      const which = lured(x, y);
      return which < 0 ? null : lure.at[which]!.clone();
    },
    tempt(to) {
      if (!ctx || !to || !lure.on) return lure.tempt(null);
      const { hit, place, at } = picker.look(to.x, to.y, ctx.camera);
      lure.tempt(place === "sea" && at && (!hit || hit.thing === "water") ? at : null);
    },
    get luring() {
      if (!ctx || !lure.on || lure.uniforms.uLure.value < 0.6 || !rig.root.visible) return false;
      // Asked every frame, but it hardly changes.
      if (Math.abs(clock.value - lookedAt) < 0.5) return lureSeen;
      lookedAt = clock.value;
      const { camera } = ctx;
      return lureSeen = lure.at.some((spot) => {
        const seen = spotted.copy(spot).applyMatrix4(rig.world.matrixWorld).project(camera);
        return Math.abs(seen.x) < 0.92 && Math.abs(seen.y) < 0.92 && seen.z < 1 && lured(seen.x, seen.y) >= 0;
      });
    },
    update(dt, { active = false }) {
      clock.value += dt;
      lure.update(dt, clock.value, rig.eye);
      photos.tick(dt, way > 0 && rig.root.visible);
      models?.tick(dt, way > 0 && rig.root.visible);
      glow.value = blink(clock.value);
      wanted = realHour() + shift;
      hour += (wanted - hour) * (1 - Math.exp(-dt / FOLLOW_TAU));
      // Up by the clouds it is always dusk; the hour turns as you fall.
      const dusk = CLOUD_HOUR + 24 * Math.round((hour - CLOUD_HOUR) / 24);
      // The clouds you come down through are painted for clear weather.
      const raining = rainNow() * smooth(0.60, 0.92, way);
      hours.set(lerp(dusk, hour, smooth(0.53, 0.80, way)), raining, bowNow() * smooth(0.60, 0.92, way), harmattan() * smooth(0.60, 0.92, way));
      dial.set(wanted);
      dial.show(way === 1 && (rig.root.visible || beneath));
      flare.value = smooth(0.52, 0.60, way) * (1 - smooth(0.72, 0.90, way));
      if (!ctx) return;
      answer(dt);
      mooring.update(dt, clock.value);
      if (mooring.tug > 0) voice?.playing?.creak(sideOf(canoe.position.x, canoe.position.z), mooring.tug);
      around.update(dt);
      rig.root.position.y = 0;
      rig.place(way, ctx.camera, shake, around.seen);
      if (sunk > 0) {
        rig.root.position.y = sunk;
        rig.root.updateMatrixWorld(true);
        rig.eye.copy(ctx.camera.position).applyMatrix4(rig.inverse.copy(rig.world.matrixWorld).invert());
      }
      if (!rig.root.visible) return;
      forward.set(0, 0, -1).transformDirection(rig.inverse);
      rain?.update(rig.eye, forward, rig.glass.value, raining);
      const fallsNear = smooth(-108, -48, -FALLS_FOOT.distanceTo(rig.eye));
      if (life) {
        const time = clock.value;
        const clockHour = ((hour % 24) + 24) % 24;
        life.birds.update(dt, time, hours.uniforms.uLamp.value * (1 - hours.day), rig.eye);
        life.palms.update(dt, time);
        life.crabs.update(dt, time);
        if (life.dolphins.update(dt) && way === 1) callDolphins();
        life.fire.update(dt, time, clockHour, 1 - 0.5 * raining);
        life.lamp.update(dt);
        if (life.wearer.update(dt, time, rig.eye)) {
          voice?.playing?.skitter(sideOf(life.wearer.at.x, life.wearer.at.z), 1.2 * loudAt(life.wearer.at));
        }
        if (life.wearer.plain && !hasFound("coconut-crab") && inView(onSand.copy(life.wearer.at).setY(SEA_Y + 0.5))) find("coconut-crab");
        life.shutters.update(dt);
        reel(dt);
        life.washing.update(dt, raining, way === 1);
        watchGoat(dt);
        life.star.update(dt, way === 1 ? hours.star.value : 0, forward);
        life.works.update(dt, way === 1 ? hours.star.value : 0, forward);
        life.falls.update(dt, fallsNear);
      }
      drum(dt, raining);
      fidgets.update(dt, way === 1 && !active && !held && near === 0 && sunk === 0);
      wake(dt);
      stir?.update(dt, ctx.renderer);
      stirring *= Math.exp(-dt / 0.12);
      const { x: headX, z: headZ } = ctx.camera.position;
      voice?.playing?.update(dt, {
        near: smooth(0.7, 1, way) * (1 - muffled),
        hour: ((hour % 24) + 24) % 24,
        lean: 1 - smooth(38, 61, headZ),
        side: clamp(headX / 14, -1, 1),
        gust: 0.55 + 0.45 * Math.sin(clock.value * 0.31),
        stir: Math.min(stirring, 1),
        stirAt,
        fire: Math.min(blaze.value, 1) * Math.min(loudAt(FIRE_AT), 1.2),
        fireAt: sideOf(FIRE_AT.x, FIRE_AT.z),
        falls: fallsNear,
        fallsAt: sideOf(FALLS.x, FALLS.lip),
        rain: raining,
      });
      // From up by the clouds the island is further off than anything in space.
      seeAsFarAs(ctx.camera, SIGHT_CM);
      // Broad daylight shouldn't glow all over, only the sun and what glitters.
      ctx.setBloom({
        strength: lerp(spaceBloomProfile.strength, 0.38, hours.day),
        radius: spaceBloomProfile.radius,
        threshold: lerp(spaceBloomProfile.threshold, 1.9, hours.day),
      });
      // Film grain and dark corners suit space. On a bright sky they are only dirt.
      ctx.setGrade({ ...defaultGradeProfile, grain: lerp(defaultGradeProfile.grain, 0.004, smooth(0.47, 0.62, way)), vignette: lerp(defaultGradeProfile.vignette, lerp(0.42, 0.2, hours.day), smooth(0.47, 0.62, way)) });
      showPlants(true);
      castShadows(ctx);
      reflect(ctx);
      showPlants(false);
    },
    sleep(asleep) {
      rig.root.visible = !asleep;
      voice?.rest(asleep);
      calls?.rest(asleep);
      if (asleep) held = null;
      if (asleep && goatMet) moveGoat();
      if (asleep) life?.washing.leave();
      if (!asleep) return;
      beneath = false;
      near = 0;
      setOut = null;
      sunk = muffled = 0;
      around.reset();
      dial.show(false);
      ctx?.setBloom(spaceBloomProfile);
      ctx?.setGrade(null);
    },
    turn(by) {
      choose(wanted + by);
    },
    skip(to) {
      const day = Math.floor(wanted / 24) * 24;
      const all = [-24, 0, 24].flatMap((other) => STOPS.map((stop) => day + other + stop));
      choose(to > 0 ? all.find((stop) => stop > wanted + 0.05)! : all.reverse().find((stop) => stop < wanted - 0.05)!);
    },
    home() {
      around.home();
      // Back to now, the short way round.
      const now = realHour();
      choose(now + 24 * Math.round((wanted - now) / 24));
    },
    swing: around.swing,
    get zoom() {
      return around.zoom;
    },
    comeCloser(zoom, at) {
      around.comeCloser(zoom, at && ctx ? picker.towards(at.x, at.y, ctx.camera) : null);
    },
    get answering() {
      return visited < VISIT_SECONDS + 3;
    },
    get facingWindow() {
      if (!ctx || around.zoom < 2.5) return false;
      const { x, y, z } = spotted.copy(LIGHT_AT).applyMatrix4(rig.world.matrixWorld).project(ctx.camera);
      return Math.abs(x) < 0.55 && Math.abs(y) < 0.6 && z < 1 && forward.dot(HOUSE_FRONT) < -0.3;
    },
    expect() {
      visited = 0;
    },
    darken(on) {
      darkness.to = on ? 1 : 0;
    },
    nearWindow(k) {
      near = clamp(k, 0, 1);
      if (near === 0) {
        setOut?.back();
        setOut = null;
        return;
      }
      life?.shutters.open();
      if (!setOut) {
        const { focus, turn, lift, zoom } = around.wanted;
        setOut = { at: LIGHT_AT.clone().sub(focus).applyQuaternion(lookingFrom(turn, lift)).multiplyScalar(zoom), turn, lift, zoom, back: around.keep() };
      }
      // Turn to face it first, then in, keeping it in sight all the way.
      const facing = HOUSE_TURN + Math.PI * 2 * Math.round((setOut.turn - HOUSE_TURN) / (Math.PI * 2));
      const turn = lerp(setOut.turn, facing, smooth(0, 0.62, near));
      const lift = lerp(setOut.lift, 0, smooth(0, 0.62, near));
      const zoom = Math.exp(lerp(Math.log(setOut.zoom), Math.log(atWindow), smooth(0.04, 1, near)));
      const off = spotted.set(-HOME_FOCUS.x, -HOME_FOCUS.y, 0).sub(setOut.at).multiplyScalar(smooth(0, 0.6, near)).add(setOut.at).divideScalar(zoom);
      off.applyQuaternion(lookingFrom(turn, lift).invert());
      around.visit(LIGHT_AT.clone().sub(off), turn, lift, zoom);
    },
    get moving() {
      const lively = life !== null && (life.birds.busy || life.palms.busy || life.crabs.busy || life.dolphins.busy || life.star.busy || life.falls.busy || life.spray.busy || (models?.busy ?? false) || life.wearer.busy || life.goat.busy || life.shutters.busy || life.washing.busy);
      return lively || around.moving || (stir?.busy ?? false) || mooring.speed > 0.05 || visited < VISIT_SECONDS;
    },
    wished: () => wished && !(wished = false),
    over(x, y) {
      if (!ctx) return { thing: null, place: "sky" };
      const { hit, place } = picker.look(x, y, ctx.camera);
      return { thing: hit?.thing ?? null, place };
    },
    press(x, y) {
      if (!ctx) return "sky";
      const { hit, place, at: ground } = picker.look(x, y, ctx.camera);
      held = null;
      tapped = null;
      if (!hit) {
        // Sand, leaves, a wall: it all gives a little.
        if (place === "land") tapped = ground;
        if (place === "sky") held = { thing: "sky", at: { x, y }, x: 0, z: 0, along: 0 };
        return place === "sky" ? "sky" : "island";
      }
      const { thing, at } = hit;
      if (thing !== "water" && thing !== "canoe" && thing !== "window") {
        // Whatever else your hand passes on the way comes in too.
        if (thing === "washing" && life?.washing.urgent) held = { thing, at: { x, y }, x: at.x, z: at.z, along: 0 };
        greet(hit);
        if (held) return "thing";
        if (thing === "falls") {
          // Kept in the water for as long as you hold it there.
          held = { thing, at: { x, y }, x: at.x, z: at.z, along: 0 };
          life?.falls.hold(true);
          return "thing";
        }
        return "island";
      }
      const along = clamp((at.x - canoe.position.x) * Math.sin(canoe.rotation.y) + (at.z - canoe.position.z) * Math.cos(canoe.rotation.y), -HALF_LONG, HALF_LONG);
      held = { thing, at: { x, y }, x: at.x, z: at.z, along };
      if (thing === "water") {
        splash(at.x, at.z);
        const which = lured(x, y);
        if (which >= 0) lure.flash(which);
        else if (at.distanceTo(rig.eye) > DOLPHINS_FROM && land(at.x, at.z) < DOLPHINS_DEEP) leap(at);
      }
      else if (thing === "window") knock();
      // A touch alone sets it rocking, away from you.
      else nudge(-0.25 * Math.sign(at.x - canoe.position.x || 1), -0.75, along);
      return "thing";
    },
    drag(x, y) {
      if (!ctx || !held || held.thing === "window" || held.thing === "sky") return;
      if (held.thing === "washing") {
        const { hit } = picker.look(x, y, ctx.camera);
        if (hit?.thing === "washing" && life?.washing.savable(hit.which)) pullDown(hit.which);
        return;
      }
      if (held.thing === "falls") {
        const { hit } = picker.look(x, y, ctx.camera);
        if (hit?.thing !== "falls") return;
        const quick = clamp(Math.hypot(x - held.at.x, y - held.at.y) * 12, 0, 1);
        life?.falls.part(hit.at);
        stirring = Math.max(stirring, 0.3 + 0.7 * quick);
        stirAt = sideOf(hit.at.x, hit.at.z);
        held.at = { x, y };
        return;
      }
      const at = picker.follow(x, y, ctx.camera, held.thing === "canoe" ? 0.6 : 0);
      if (!at) return;
      const far = Math.hypot(at.x - held.x, at.z - held.z);
      if (held.thing === "canoe") {
        // Only once it is really pulled, so a tap stays a nudge.
        if (far > 0.5) mooring.hold(held.along, at.x, at.z);
        return;
      }
      const grown = stir?.reachTo(at.x, at.z, at.distanceTo(rig.eye)) ?? 1;
      if (far < 0.04 * grown) return;
      const quick = clamp(far / (0.6 * grown), 0, 1);
      stir?.add({ x0: held.x, z0: held.z, x1: at.x, z1: at.z, reach: reach() * grown, push: (0.05 + 0.10 * quick) * Math.min(grown, 2.5), light: 0.10 + 0.22 * quick });
      stirring = Math.max(stirring, 0.25 + 0.75 * quick);
      stirAt = sideOf(at.x, at.z);
      if (quick > 0.5 && Math.random() < 0.5) life?.spray.splash({ x: at.x, y: SEA_Y, z: at.z }, 0.16 * grown, 2);
      held.x = at.x;
      held.z = at.z;
    },
    release(still) {
      // A tap on the night sky.
      if (still && held?.thing === "sky" && ctx) wish(picker.way(held.at.x, held.at.y, ctx.camera));
      if (still && tapped) {
        const { x, y, z } = tapped;
        for (let i = 0; i < 5; i++) life?.spray.throw({ x, y: y + 0.05, z, vx: (Math.random() - 0.5) * 1.6, vy: 0.5 + 0.7 * Math.random(), vz: (Math.random() - 0.5) * 1.6, life: 0.6, size: 0.10 + 0.10 * Math.random(), weight: 0 });
        voice?.playing?.thud(sideOf(x, z), 0.14 * loudAt({ x, z }));
      }
      tapped = null;
      held = null;
      life?.falls.hold(false);
      mooring.letGo();
    },
    touch(thing) {
      if (thing === "window") knock();
      else if (thing === "canoe") nudge(-0.9, -0.9, spot++ % 2 ? -2 : 2.4);
      else if (!ctx || !life) return;
      else if (thing === "dolphin") callDolphins();
      else if (thing === "water") {
        const jitter = (): number => (Math.random() - 0.5) * 0.12;
        for (let i = 0; i < 14; i++) {
          const [x, y] = STIR_SPOTS[spot++ % STIR_SPOTS.length]!;
          const { place, at } = picker.look(x + jitter(), y + jitter() * 0.3, ctx.camera);
          if (place === "sea" && at) return splash(at.x, at.z, 1.15);
        }
      } else if (thing === "birds") {
        const at = life.birds.nearest(around.seen.focus);
        if (at) startle(at, 1.2);
      } else if (thing === "crab") {
        const at = life.crabs.where(life.crabs.nearest(around.seen.focus));
        scare(at.x, at.z, 3.2);
      } else if (thing === "palm") {
        // One of those in view, a different one each time.
        const seen = CROWNS.map((crown, i) => ({ i, at: crown.clone().applyMatrix4(rig.world.matrixWorld).project(ctx!.camera) })).filter(({ at }) => Math.abs(at.x) < 0.95 && Math.abs(at.y) < 1.1 && at.z < 1);
        if (seen.length) shakePalm(seen[spot++ % seen.length]!.i);
      } else if (thing === "goat") pokeGoat();
      else if (thing === "fire") lightFire();
      else if (thing === "lantern") switchLantern();
      else if (thing === "washing") pullDown(life.washing.next());
      else if (thing === "shutters") bother();
      else if (thing === "basket") {
        if (isNear(BASKET_AT)) liftLid();
      } else if (thing === "board") {
        if (isNear(BOARD_AT)) rattleSeeds();
      } else if (thing === "star") wish(picker.way((Math.random() - 0.5) * 1.1, 0.35 + 0.45 * Math.random(), ctx.camera));
      else {
        // The falls are round the back, so go there first.
        const middle = new Vector3(FALLS.x, life.falls.middle, FALLS.lip - 1.5);
        if (FALLS_FOOT.distanceTo(rig.eye) > 80 || forward.z < 0) around.visit(middle.setY(middle.y - 2), Math.PI, 0.02, 1.65);
        else partFalls(middle.add(new Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.3) * 2, 0)), 1.8);
      }
    },
    resize(size) {
      const screenCm = physicalScreenCm(size);
      const fit = Math.max(screenCm.width, screenCm.height * 0.6) / DESIGN_WIDTH_CM;
      const eye = DEFAULT_HEAD_Z_CM / fit;
      const [wide, tall_] = [screenCm.width / fit, screenCm.height / fit];
      atWindow = (1.3 * Math.max(wide / PANE.width, tall_ / PANE.height) * (eye - HOME_FOCUS.z)) / eye;
      view = { half: screenCm.width / 2 / fit, near: eye + (SEA_Y * eye) / (screenCm.height / 2 / fit) };
      stir?.fit(view.half, view.near);
      lure.fit(eye, view.near);
      rig.fit(fit);
    },
    dispose() {
      ctx = null;
      rig.root.removeFromParent();
      for (const item of [...geometries, ...materials, ...textures]) item.dispose();
      for (const plants of planted) plants.dispose();
      photos.dispose();
      models?.dispose();
      mirror.dispose();
      stir?.dispose();
      voice?.dispose();
      calls?.dispose();
      drop(shade);
      drop(coming);
      drop(blank);
      dial.dispose();
    },
  };
};
