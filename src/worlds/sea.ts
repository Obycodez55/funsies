import { Group, Matrix4, Mesh, PlaneGeometry, Quaternion, Euler, Vector3, type Object3D, type ShaderMaterial, type Texture } from "three";
import { physicalScreenCm, seeAsFarAs } from "../core/camera";
import type { Voice } from "../core/audio";
import { createCalls, type Calls } from "../core/calls";
import { createSeaEngine, type From } from "../core/sea-sound";
import { DEFAULT_HEAD_Z_CM } from "../shared/constants";
import { drawn } from "../shared/drawn";
import { find } from "../shared/finds";
import { jupiter, moveJupiter } from "../shared/jupiter";
import { clamp, lerp, smooth } from "../shared/math";
import { defaultGradeProfile } from "../shared/postfx";
import type { AppContext, ViewportSize } from "../shared/types";
import { blink, ROUND, SCREEN_VERTEX } from "./fall-path";
import { createJelly, createShapes, createSwarm, type Jelly } from "./jellyfish";
import { createAloft } from "./sea-aloft";
import { createFish } from "./fish";
import { createOctopus, type Octopus, OCTOPUS_AT } from "./octopus";
import { createSeaJupiter } from "./sea-jupiter";
import { createSeaHours } from "./sea-hours";
import { createSeaLand, DANFO_AT, meetsDanfo } from "./sea-land";
import { createBeams, createOpenWater, createSnow, createStirs, STIRS, TOP } from "./sea-look";
import { NOISE_MAP } from "./space-look";
import { createThief, type Loot } from "./thief";
import { createPass, createWhale } from "./whale";

const CLOSEST = 2.3;
/** Far enough round to see behind the hero, never so far that you are inside the rock. */
const TURN_LIMIT = 0.95;
const LOWEST = -0.20;
const HIGHEST = 0.24;
const FOLLOW_TAU = 0.2;
const SIGHT_CM = 900;
/** The jellyfish by the glass: what the view turns about. */
const HERO_AT = new Vector3(-1.4, 1.9, -11.5);
/** And the octopus on its rock, a little above and before it. */
const FRIEND_AT = OCTOPUS_AT.clone().add(new Vector3(0, 1.6, 1.5));
/** The big ones ring low and long. */
const ringOf = (jelly: Jelly): number => clamp((jelly.size - 1) / 3.7, 0, 1);
/** A flash runs from one to the next at this speed, centimetres a second. */
const NEWS_SPEED = 30;

/** How near the octopus a hand has to be, on the glass, to have its attention. */
const HAND_NEAR = 6.5;

/** A hand held still keeps the jellyfish near it this long; after that they lose interest. */
const HELD_SECONDS = 14;
/** How near the line of your hand they have to be, on the glass, to come. */
const BECKONS = 8.5;
/** The whale: this long after you first go under, then every few minutes. Sooner if you keep still. */
const FIRST_WHALE = 55;
const NEXT_WHALE = [170, 270] as const;
const AFTER_AWAY = 25;

/** The far side of the octopus, arms and all, and how far left the hero can go to let it in. */
const OCTOPUS_REACH = 14.2;
const MOST_ASIDE = 2.5;

export type SeaGrip = "surface" | "water" | "octopus";

export const createSeaWorld = () => {
  const root = new Group();
  root.visible = false;
  root.matrixAutoUpdate = false;
  const inverse = new Matrix4();
  const eye = new Vector3();
  const clock = { value: 0 };
  const hours = createSeaHours();
  const [ratio, tall, lamp] = [{ value: 1 }, { value: 1 }, { value: 1 }];
  const heroGlow = { value: new Vector3() };
  const stirs = createStirs();
  const pass = createPass();
  let nextStir = 0;
  let ctx: AppContext | null = null;
  let fit = 1;
  let glass = DEFAULT_HEAD_Z_CM;
  /** On a screen too narrow for both, how far everything moves left to make room for the octopus. */
  let aside = 0;
  /** friend: 0 to come closer to the hero, 1 to the octopus. */
  const now = { turn: 0, lift: 0, zoom: 1, friend: 0 };
  const wanted = { turn: 0, lift: 0, zoom: 1, friend: 0 };
  let restless = 0;
  let voice: Voice<ReturnType<typeof createSeaEngine>> | null = null;
  let made: { aloft: ReturnType<typeof createAloft>; fish: ReturnType<typeof createFish>; whale: ReturnType<typeof createWhale>; octopus: Octopus; ball: ReturnType<typeof createSeaJupiter>; land: Awaited<ReturnType<typeof createSeaLand>>; beams: ReturnType<typeof createBeams>; swarm: ReturnType<typeof createSwarm>; shapes: ReturnType<typeof createShapes>; jellies: Jelly[]; loose: Array<Mesh<PlaneGeometry, ShaderMaterial> | ReturnType<typeof createSnow>> } | null = null;
  /** Light on its way to the others. */
  let news: Array<{ jelly: Jelly; from: Vector3; in: number; which: number }> = [];
  /** Where each hand last was, in the water. */
  const hands: Array<{ x: number; y: number; at: Vector3 } | null> = [null, null];
  /** Where a hand is on the glass, if it is near the octopus or playing with it. */
  const finger = new Vector3();
  let fingerFor = 0;
  let playing = false;
  let met = false;
  const thief = createThief();
  /** What you have that it might like, and whether it is a good moment. */
  let offered: Loot | null = null;
  let safe = false;
  let calls: Voice<Calls> | null = null;
  const [mine, inScene] = [new Vector3(), new Vector3()];
  let trusted = false;
  /** A hand over the water, or the mouse: where on the glass, how fast, and how long it has kept still. */
  const held = { x: 0, y: 0, speed: 0, still: 0, gone: 9 };
  const lastHead = new Vector3();
  let headSpeed = 0;
  let quiet = 0;
  let whaleIn = FIRST_WHALE;
  const [company, meets] = [new Vector3(), new Vector3()];
  const [face, front] = [new Vector3(), new Vector3()];
  let screen = { width: 30, height: 17 };
  let stirring = 0;
  let stirSide = 0;
  let flicker = 1;
  let flickerIn = 3;
  /** Seconds left of flashing its lamp. */
  let honked = 0;
  const spin = new Quaternion();
  const angles = new Euler();
  const [away, way, spot] = [new Vector3(), new Vector3(), new Vector3()];
  const [scale, place, toEar] = [new Vector3(), new Vector3(), new Vector3()];

  /** The line of sight through a point on the screen. */
  const look = (x: number, y: number): Vector3 => {
    way.set(x, y, 0.5).applyMatrix4(ctx!.camera.projectionMatrixInverse).applyMatrix4(ctx!.camera.matrixWorld).applyMatrix4(inverse);
    return way.sub(eye).normalize();
  };
  /** Where a hand is in the water: level with the hero. */
  const reachTo = (x: number, y: number): Vector3 => {
    const toward = look(x, y);
    away.copy(HERO_AT).sub(eye);
    return spot.copy(eye).addScaledVector(toward, away.length() - 3.5);
  };
  /** Asked about its treasure, it shows it off. Asked again, it lets you have it. */
  const ask = (): void => {
    if (!made || made.whale.here || made.octopus.afraid > 0.3) return;
    made.octopus.delight();
    if (made.ball.ask()) {
      calls?.playing?.pop(from(made.ball.mesh.position).side, true);
      moveJupiter("yours");
      find("jupiter");
    } else voice?.playing?.octopus("notice", from(made.octopus.at));
  };
  /** A point of the glass itself, just inside. */
  const onGlass = (x: number, y: number, to: Vector3): Vector3 => to.set((x * screen.width) / 2, (y * screen.height) / 2, -0.35 * fit).applyMatrix4(inverse);
  /** Where you hear it from. Leaning in brings it nearer, and moving your head moves it across. */
  const from = (at: Vector3): From => {
    const far = clamp((at.distanceTo(eye) - 45) / 170, 0, 1);
    toEar.copy(at).applyMatrix4(root.matrixWorld);
    if (ctx) toEar.sub(ctx.camera.position);
    return { side: clamp(toEar.x / (Math.max(toEar.length(), 1) * 0.42), -0.9, 0.9), far };
  };

  const stirAt = (at: Vector3, strength: number): void => {
    const stir = stirs[nextStir++ % STIRS]!;
    stir.set(at.x, at.y, at.z, strength);
  };
  const startle = (jelly: Jelly, at: Vector3): void => {
    if (!made) return;
    jelly.touch(at);
    const first = Math.floor(Math.random() * 8);
    voice?.playing?.note(from(jelly.body), 1, 0, first, ringOf(jelly));
    made.swarm.flash(at);
    news = made.jellies.filter((other) => other !== jelly).map((other, i) => ({ jelly: other, from: at.clone(), in: other.body.distanceTo(at) / NEWS_SPEED, which: first + 2 + i * 2 }));
  };

  return {
    root: root as Object3D,

    async init(context: AppContext, waves: Texture, breathe: () => Promise<void>): Promise<void> {
      ctx = context;
      const shared = {
        uNoise: NOISE_MAP, uWaves: { value: waves }, uTime: clock, uEye: { value: eye }, uStirs: { value: stirs }, uPass: { value: pass }, uRatio: ratio, uTall: tall,
        uLampOn: lamp, uHeroGlow: heroGlow, ...hours.uniforms,
      };
      const overall = { ...shared, uFromScreen: { value: context.camera.projectionMatrixInverse }, uFromCamera: { value: inverse } };
      const open = new Mesh(new PlaneGeometry(2, 2), createOpenWater(overall, SCREEN_VERTEX));
      open.frustumCulled = false;
      open.renderOrder = -1000;
      const beams = createBeams(overall, SCREEN_VERTEX);
      beams.mesh.renderOrder = 4;
      await breathe();
      const shapes = createShapes();
      await breathe();
      // Warm against all that blue. The others are cooler and paler, so it keeps the stage.
      const hero = createJelly(shared, shapes, { size: 4.7, tint: [1.0, 0.60, 0.36], deep: [0.78, 0.16, 0.045], shine: [1.0, 0.36, 0.13], arms: 15, lines: 21, beat: 0.30 }, HERO_AT, 0.2, 10);
      const jellies = [
        hero,
        createJelly(shared, shapes, { size: 2.5, tint: [0.80, 0.84, 1.0], deep: [0.40, 0.20, 0.85], shine: [0.38, 0.30, 1.0], arms: 7.5, lines: 11, beat: 0.42 }, new Vector3(-15.5, 5.6, -27), 1.7, 9.4),
        createJelly(shared, shapes, { size: 3.0, tint: [1.0, 0.78, 0.86], deep: [0.90, 0.16, 0.42], shine: [1.0, 0.20, 0.52], arms: 9, lines: 14, beat: 0.36 }, new Vector3(12.5, 7.6, -38), 2.6, 9),
        createJelly(shared, shapes, { size: 1.35, tint: [0.85, 0.97, 1.0], deep: [0.25, 0.60, 0.90], shine: [0.10, 0.72, 1.0], arms: 3.6, lines: 6.5, beat: 0.62 }, new Vector3(9.2, -2.6, -12), 3.9, 9.8),
      ];
      await breathe();
      const land = await createSeaLand({ ...shared, uHero: { value: hero.body } }, context.software, breathe);
      await breathe();
      const aloft = createAloft(shared);
      const swarm = createSwarm(shared);
      await breathe();
      const octopus = await createOctopus(shared, breathe);
      await breathe();
      const ball = createSeaJupiter(shared);
      await breathe();
      const fish = createFish({ ...shared, uHero: { value: hero.body } });
      await breathe();
      const whale = createWhale({ ...shared, uHero: { value: hero.body } }, pass);
      await breathe();
      const snow = createSnow(shared);
      snow.renderOrder = 12;
      made = { aloft, fish, whale, octopus, ball, land, beams, swarm, shapes, jellies, loose: [open, snow] };
      root.add(open, land.root, aloft.root, octopus.root, ball.mesh, fish.root, whale.root, beams.mesh, swarm.root, ...jellies.map((jelly) => jelly.root), snow);
      voice = context.audio.add(createSeaEngine);
      voice.rest(true);
      calls = context.audio.add(createCalls);
      calls.rest(true);
      context.scene.add(root);
    },

    /** `under`: 0 just below the surface, 1 where you come to rest. */
    update(dt: number, under: number, hour: number, sound: { rush: number }): void {
      if (!ctx || !made) return;
      clock.value += dt;
      hours.set(hour);
      const { camera, renderer } = ctx;
      ratio.value = drawn.ratio;
      tall.value = drawn.height;
      const k = 1 - Math.exp(-dt / FOLLOW_TAU);
      const was = now.turn + now.lift + now.zoom;
      now.turn = lerp(now.turn, wanted.turn, k);
      now.lift = lerp(now.lift, wanted.lift, k);
      now.zoom = lerp(now.zoom, wanted.zoom, k);
      now.friend = lerp(now.friend, wanted.friend, k);
      restless = Math.abs(now.turn + now.lift + now.zoom - was);
      stirring *= Math.exp(-dt / 0.25);

      // The hero stays where it is behind the glass; everything else goes round it.
      spin.setFromEuler(angles.set(now.lift, 0, 0)).multiply(new Quaternion().setFromEuler(new Euler(0, -now.turn, 0)));
      place.copy(HERO_AT).applyQuaternion(spin).multiplyScalar(-now.zoom).add(HERO_AT);
      place.add(away.copy(FRIEND_AT).sub(HERO_AT).applyQuaternion(spin).multiplyScalar((1 - now.zoom) * now.friend));
      if (aside > 0) {
        // Whichever you come closer to comes to the middle, or it would grow past the edge.
        const middle = -lerp(HERO_AT.x, FRIEND_AT.x - 0.8, now.friend);
        place.x += lerp(-aside, middle, smooth(1, CLOSEST, now.zoom) * Math.min(aside, 1));
      }
      place.y -= (TOP - 3) * (1 - under);
      root.matrix.compose(place.multiplyScalar(fit), spin, scale.setScalar(fit * now.zoom));
      root.updateMatrixWorld(true);
      inverse.copy(root.matrixWorld).invert();
      eye.copy(camera.position).applyMatrix4(inverse);
      glass = DEFAULT_HEAD_Z_CM / fit / now.zoom;
      if (!root.visible) return;

      const night = hours.uniforms.uNight.value;
      const { fish, whale } = made;
      // How still you are keeping, and where they should come if they dare.
      if (dt > 0) headSpeed = lerp(headSpeed, under > 0.99 ? camera.position.distanceTo(lastHead) / dt : 0, 1 - Math.exp(-dt / 0.12));
      lastHead.copy(camera.position);
      held.gone += dt;
      if (held.gone > 0.1) held.speed = 0;
      held.still = held.speed < 4 ? held.still + dt : 0;
      // While the whale is here they keep their places, or the big one would drift across its eye.
      const holding = held.gone < 0.25 && held.still < HELD_SECONDS && !whale.here;
      quiet = clamp(quiet + (Math.max(headSpeed, held.speed * 0.5) < 7 ? dt / 6 : -dt * 0.8), 0, 1);

      whaleIn -= under > 0.99 ? dt * (1 + 0.7 * quiet) : 0;
      if (whaleIn < 0 && !whale.here) {
        whale.come();
        whaleIn = lerp(NEXT_WHALE[0], NEXT_WHALE[1], Math.random());
      }
      whale.update(Math.min(dt, 0.05), eye, quiet);
      for (const event of whale.take()) voice?.playing?.whale(event, event === "song" ? { side: whale.eyeAt.x < eye.x ? -0.7 : 0.7, far: 0.8 } : from(whale.eyeAt));
      // So large that it takes some of the light away.
      hours.uniforms.uBeam.value.multiplyScalar(1 - 0.30 * whale.near);
      hours.uniforms.uSky.value.multiplyScalar(1 - 0.20 * whale.near);

      for (const jelly of made.jellies) {
        if (whale.here) jelly.carry(whale.wake(jelly.body, away).multiplyScalar(dt * (jelly === made.jellies[0] ? 0.15 : 1)));
        let comes = false;
        if (holding && !playing) {
          // On the line of your hand, at its own depth.
          const toward = look(held.x, held.y);
          meets.copy(eye).addScaledVector(toward, (jelly.home.z - eye.z) / toward.z);
          comes = meets.distanceTo(jelly.home) * (glass / (glass - jelly.home.z)) < BECKONS;
        }
        jelly.beckon(comes ? meets.add(away.set(0, -jelly.size * 0.35, 0)) : null);
      }
      const hand = holding && held.speed < 30;
      const edge = clamp((screen.width / screen.height) * 0.30, 0.1, 0.46);
      onGlass(hand ? clamp(held.x, -0.78, 0.78) : clamp((camera.position.x / screen.width) * 1.2, -0.35, 0.35) - edge, hand ? clamp(held.y, -0.7, 0.7) : clamp((camera.position.y / screen.height) * 0.8, -0.3, 0.3) - 0.16, company);
      fish.update(Math.min(dt, 0.05), {
        eye, toward: company, head: headSpeed, hand: held.speed, hide: whale.near > 0.1,
        round: [...made.jellies, { body: made.octopus.at, size: 2.4 }],
      });
      const flock = fish.take();
      if (flock === "come") trusted = true;
      if (flock) voice?.playing?.fish(flock, { ...from(company), far: 0 });
      for (const jelly of made.jellies) {
        jelly.update(Math.min(dt, 0.05), 0.10 + 0.95 * night);
        if (!jelly.squeezed()) continue;
        const heard = from(jelly.body);
        if (heard.far < 0.25) voice?.playing?.pulse(heard, ringOf(jelly));
      }
      const hero = made.jellies[0]!;
      heroGlow.value.set(1.0, 0.42, 0.18).multiplyScalar(hero.light * (0.3 + 0.7 * night) * 1.6);
      for (const item of news) {
        item.in -= dt;
        if (item.in > 0) continue;
        item.jelly.glow(item.from);
        voice?.playing?.note(from(item.jelly.body), 0.55, 0, item.which, ringOf(item.jelly));
      }
      news = news.filter((item) => item.in > 0);
      made.swarm.update(dt);
      made.aloft.update(clock.value);
      if (made.aloft.tipped() && Math.random() < 0.3) voice?.playing?.hull(from(made.aloft.canoe), 0.5 + 0.5 * Math.random());
      const { octopus } = made;
      fingerFor -= dt;
      onGlass(clamp(camera.position.x / screen.width * 2, -0.9, 0.9), clamp(camera.position.y / screen.height * 2, -0.8, 0.8), face);
      front.set(0, 0, 1).transformDirection(inverse);
      const taken = thief.update(Math.min(dt, 0.05), {
        octopus, offered, at: held, finger: onGlass(held.x, held.y, mine), close: playing || fingerFor > 0, safe: safe && !whale.here,
        project: (point) => inScene.copy(point).applyMatrix4(root.matrixWorld).project(camera),
      });
      if (taken) calls?.playing?.pop(from(octopus.at).side, taken === "took");
      made.ball.update(Math.min(dt, 0.05), octopus, onGlass(0, -1.5, mine), night);
      octopus.update(Math.min(dt, 0.05), { keeps: made.ball.kept, carry: thief.carry, eye, distance: camera.position.z, closer: (now.zoom - 1) * 0.45, finger: playing || fingerFor > 0 ? finger : null, face, front, night });
      for (const event of octopus.take()) {
        if (event === "notice") met = true;
        if (event === "fright") for (let i = 0; i < 4; i++) stirAt(spot.copy(octopus.at).add(away.set(Math.random() * 3 - 2, 1 + Math.random() * 2, 1)), 1);
        voice?.playing?.octopus(event, from(octopus.at));
      }
      for (const stir of stirs) stir.w *= Math.exp(-dt / 0.9);
      // An old bulb: mostly steady, then it stutters.
      flickerIn -= dt;
      if (flickerIn < 0) {
        const low = flicker > 0.6 && Math.random() < 0.75;
        flicker = low ? 0.12 + 0.25 * Math.random() : 1;
        flickerIn = low ? 0.05 + 0.12 * Math.random() : Math.random() < 0.5 ? 0.08 : 2.5 + 6 * Math.random();
      }
      honked = Math.max(honked - dt, 0);
      const trip = made.fish.bus.take();
      if (trip && !whale.here) calls?.playing?.horn(from(DANFO_AT).side, 0.45);
      if (trip) honked = 0.5;
      // Full, it is steady for once.
      if (made.fish.bus.full) flicker = 1.25;
      if (honked > 0) flicker = Math.sin(honked * 34) > 0 ? 1.9 : 0.1;
      else if (flicker > 1.3) flicker = 1;
      // It has picked up a rhythm from somewhere.
      const signals = jupiter() === "sea" && honked === 0 && !made.fish.bus.full && clock.value % (ROUND * 3) < ROUND * 2;
      const bulb = signals ? lerp(0.08, 1.5, blink(clock.value)) : flicker;
      lamp.value += (bulb * (0.45 + 0.75 * night) - lamp.value) * (1 - Math.exp(-dt / 0.03));

      voice?.playing?.update(dt, { under: smooth(0, 0.5, under), rush: sound.rush, stir: Math.min(stirring, 1), side: stirSide, whale: whale.near, whaleSide: from(whale.eyeAt).side });
      seeAsFarAs(camera, SIGHT_CM);
      ctx.setBloom({ strength: lerp(0.34, 0.72, night), radius: 0.62, threshold: lerp(1.15, 0.62, night) });
      ctx.setGrade({ ...defaultGradeProfile, grain: 0.004, vignette: lerp(0.28, 0.46, night), cold: 0 });
      made.beams.draw(renderer, glass);
    },

    /** Draws once what isn't part of the scene, so that it is ready too. */
    async rehearse(): Promise<void> {
      if (!ctx || !made) return;
      await ctx.build(made.beams.quad);
      made?.beams.draw(ctx.renderer, glass);
    },
    /** On the way in, before there is anything to see. */
    listen(dt: number, under: number, rush: number, hour: number): void {
      hours.set(hour);
      voice?.rest(false);
      voice?.playing?.update(dt, { under, rush, stir: 0, side: 0, whale: 0, whaleSide: 0 });
    },
    quiet(): void {
      voice?.rest(true);
    },
    /** The colours of this hour, for the water on the glass. */
    lend(to: { uHigh: { value: Vector3 }; uMid: { value: Vector3 }; uFoam: { value: Vector3 }; uNight: { value: number } }): void {
      const { uHigh, uMid, uSky, uNight } = hours.uniforms;
      to.uHigh.value.copy(uHigh.value);
      to.uMid.value.copy(uMid.value);
      to.uFoam.value.copy(uSky.value).multiplyScalar(0.55).addScalar(0.03);
      to.uNight.value = uNight.value;
    },
    /** What there is for the octopus to take: nothing while you are busy. Null for `what` when you hold nothing out. */
    tempt(what: Loot | null, settled: boolean): void {
      offered = what;
      safe = settled;
    },
    /** What it has made off with. */
    get stolen(): Loot | null {
      return thief.has;
    },
    sleep(asleep: boolean): void {
      calls?.rest(asleep);
      thief.forget();
      if (!asleep) made?.octopus.forget();
      playing = false;
      fingerFor = 0;
      if (asleep) {
        made?.whale.go();
        whaleIn = Math.max(whaleIn, AFTER_AWAY);
      }
      quiet = 0;
      root.visible = !asleep;
      if (!asleep) voice?.rest(false);
      if (asleep) hands[0] = hands[1] = null;
    },
    /** As you first find it. */
    reset(): void {
      Object.assign(now, { turn: 0, lift: 0, zoom: 1, friend: 0 });
      Object.assign(wanted, now);
    },
    home(): void {
      Object.assign(wanted, { turn: 0, lift: 0, zoom: 1, friend: 0 });
    },
    swing(turn: number, lift: number): void {
      wanted.turn = clamp(wanted.turn + turn, -TURN_LIMIT, TURN_LIMIT);
      wanted.lift = clamp(wanted.lift + lift, LOWEST, HIGHEST);
    },
    get zoom(): number {
      return wanted.zoom;
    },
    /** Towards whichever of the two you point at, settled as you set off. */
    comeCloser(zoom: number, at?: { x: number; y: number } | null): void {
      if (made && at && zoom > wanted.zoom && wanted.zoom < 1.02) {
        const toward = look(at.x, at.y);
        const off = (point: Vector3): number => away.copy(point).sub(eye).normalize().dot(toward);
        wanted.friend = off(FRIEND_AT) > off(HERO_AT) ? 1 : 0;
      }
      wanted.zoom = clamp(zoom, 1, CLOSEST);
    },
    /** What is there: the bright surface, a jellyfish, or only water. */
    over(x: number, y: number): "surface" | "jelly" | "octopus" | "whale" | "danfo" | "water" {
      if (!ctx || !made) return "water";
      const toward = look(x, y).clone();
      if (made.ball.meets(eye, toward) || made.octopus.find(eye, toward)) return "octopus";
      const found = this.find(x, y);
      if (found?.jelly) return "jelly";
      if (made.whale.find(eye, toward)) return "whale";
      if (meetsDanfo(eye, toward)) return "danfo";
      if (found) return "jelly";
      return toward.y > 0.05 && (TOP - eye.y) / toward.y < 190 ? "surface" : "water";
    },
    find(x: number, y: number): { jelly: Jelly | null; at: Vector3 } | null {
      if (!ctx || !made) return null;
      const toward = look(x, y).clone();
      let best: { jelly: Jelly | null; at: Vector3 } | null = null;
      let nearest = Infinity;
      for (const jelly of made.jellies) {
        away.copy(jelly.body).sub(eye);
        const along = away.dot(toward);
        const miss = Math.sqrt(Math.max(away.lengthSq() - along * along, 0));
        const reach = jelly.size * 1.12;
        if (miss > reach || along > nearest) continue;
        nearest = along;
        best = { jelly, at: eye.clone().addScaledVector(toward, along - Math.sqrt(reach * reach - miss * miss)) };
      }
      if (best) return best;
      const far = made.swarm.find(eye, toward, clock.value, hours.uniforms.uRisen.value);
      return far && { jelly: null, at: far };
    },
    press(x: number, y: number): SeaGrip {
      const kind = this.over(x, y);
      if (kind === "surface") return "surface";
      if (kind === "octopus") {
        this.pet(x, y);
        return "octopus";
      }
      if (kind === "danfo") {
        this.honk();
        return "water";
      }
      // Whatever you touch, the little ones by your hand are off.
      if (made) made.fish.scatter(onGlass(x, y, place), 13);
      if (kind === "whale") {
        const at = made?.whale.find(eye, look(x, y).clone());
        if (at) made!.whale.touch(at);
        return "water";
      }
      const found = this.find(x, y);
      if (found?.jelly) startle(found.jelly, found.at);
      else if (found && made) {
        made.swarm.flash(found.at);
        voice?.playing?.note(from(found.at), 0.7, 0, undefined, 0);
        news = made.jellies.map((jelly, i) => ({ jelly, from: found.at, in: jelly.body.distanceTo(found.at) / NEWS_SPEED, which: i * 2 }));
      } else stirAt(reachTo(x, y), 1);
      return "water";
    },
    /** All aboard. With something that large about, only its lamp answers. */
    honk(): void {
      if (!made) return;
      honked = 1.1;
      if (made.whale.here) return;
      calls?.playing?.horn(from(DANFO_AT).side, 0.6);
      made.fish.board();
      find("sea-danfo");
    },
    pet(x: number, y: number): void {
      if (made?.ball.meets(eye, look(x, y))) return ask();
      const at = made?.octopus.find(eye, look(x, y));
      if (at) made!.octopus.touch(at);
    },
    /** Its own key: a hand held out to it. */
    call(): void {
      if (!made) return;
      if (made.ball.kept) ask();
      else made.octopus.touch(spot.copy(made.octopus.at).add(away.set(-0.4, 1.4, 1.2)).clone());
      onGlass(0.24, -0.2, finger);
      fingerFor = 2.6;
    },
    /** The octopus lifts its head for a look at you. Not while the whale is by. */
    peek: (): boolean => !!made && !made.whale.here && !thief.has && made.octopus.peek(),
    /** The whale's own key. */
    summon(): void {
      if (!made || made.whale.here) return;
      made.whale.come();
      whaleIn = NEXT_WHALE[0];
    },
    /** True once, when the little ones have come to you. */
    befriended(): boolean {
      const was = trusted;
      trusted = false;
      return was;
    },
    /** Playing: one arm follows your finger over the glass. */
    lead(x: number, y: number): void {
      onGlass(x, y, finger);
      playing = true;
    },
    letGo(): void {
      playing = false;
    },
    /** True once, when it has noticed you. */
    greeted(): boolean {
      const was = met;
      met = false;
      return was;
    },
    /** A key for each: the hero, or the next of the others. */
    touch(which: number): void {
      const jelly = made?.jellies[which % (made.jellies.length || 1)];
      if (jelly) startle(jelly, spot.copy(jelly.body).add(away.set((Math.random() - 0.5) * jelly.size, -0.2 * jelly.size, jelly.size * 0.8)).clone());
    },
    /** The water moves with your hands, whether or not they hold anything. */
    feel(dt: number, at: Array<{ x: number; y: number } | null>): void {
      if (!made || dt <= 0) return;
      const one = at[0] ?? at[1];
      if (one) {
        const moved = Math.hypot(((one.x - held.x) * screen.width) / 2, ((one.y - held.y) * screen.height) / 2);
        // The first sight of a hand is not a movement.
        held.speed = held.gone > 0.25 ? 0 : lerp(held.speed, moved / dt, 1 - Math.exp(-dt / 0.10));
        Object.assign(held, { x: one.x, y: one.y, gone: 0 });
        // A hand rushing at them scatters those it passes.
        if (held.speed > 18) made.fish.scatter(onGlass(one.x, one.y, place), 7);
      }
      for (let i = 0; i < 2; i++) {
        const hand = at[i];
        const last = hands[i];
        if (!hand) {
          hands[i] = null;
          continue;
        }
        if (last && last.x === hand.x && last.y === hand.y) continue;
        // Close by, it wants to know what you are holding out.
        onGlass(hand.x, hand.y, place);
        away.copy(made.octopus.at).sub(eye);
        const over = spot.copy(eye).addScaledVector(away, (place.z - eye.z) / away.z);
        if (!playing && over.distanceTo(place) < HAND_NEAR) {
          finger.copy(place);
          fingerFor = 1.4;
        }
        const to = reachTo(hand.x, hand.y).clone();
        if (!last) {
          hands[i] = { x: hand.x, y: hand.y, at: to };
          continue;
        }
        const moved = to.clone().sub(last.at);
        if (moved.length() < 0.8) continue;
        const speed = moved.length() / dt;
        const strength = clamp(speed / 60, 0.15, 1);
        stirAt(to, strength);
        stirring = Math.max(stirring, strength * 0.8);
        stirSide = clamp(hand.x, -0.9, 0.9);
        for (const jelly of made.jellies) {
          const near = Math.exp(-((jelly.body.distanceTo(to) / (jelly.size * 1.9)) ** 2));
          if (near > 0.02) jelly.carry(moved.clone().multiplyScalar(near * 0.10));
        }
        hands[i] = { x: hand.x, y: hand.y, at: to };
      }
    },
    get moving(): boolean {
      return restless > 0.0005 || (made?.octopus.busy ?? false) || (made?.fish.busy ?? false) || (made?.whale.here ?? false) || stirring > 0.05 || news.length > 0 || (made?.swarm.flashing ?? false);
    },
    resize(size: ViewportSize): void {
      screen = physicalScreenCm(size);
      fit = Math.max(screen.width, screen.height * 0.6) / 30;
      // An upright phone: first move over, and only then make everything smaller.
      const room = screen.width / 2 / fit;
      aside = clamp(OCTOPUS_REACH - room, 0, MOST_ASIDE);
      fit = Math.min(fit, screen.width / 2 / (OCTOPUS_REACH - MOST_ASIDE));
    },
    dispose(): void {
      ctx = null;
      root.removeFromParent();
      voice?.dispose();
      calls?.dispose();
      thief.dispose();
      if (!made) return;
      made.octopus.dispose();
      made.ball.dispose();
      made.fish.dispose();
      made.whale.dispose();
      made.land.dispose();
      made.aloft.dispose();
      made.beams.dispose();
      made.swarm.dispose();
      for (const jelly of made.jellies) jelly.dispose();
      for (const shape of Object.values(made.shapes)) shape.dispose();
      for (const item of made.loose) {
        item.geometry.dispose();
        (item.material as ShaderMaterial).dispose();
      }
      made = null;
    },
  };
};
export type SeaWorld = ReturnType<typeof createSeaWorld>;
