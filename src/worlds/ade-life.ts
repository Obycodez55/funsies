import { Quaternion, Vector3, type Vector4 } from "three";
import { createEar, createMimic, type Ear, type Mimic } from "../core/echo";
import type { createRoomVoice } from "../core/room-sound";
import { CAN_UNDERSTAND, understand } from "../core/understand";
import { type Beat, type Trick, TRICKS } from "../core/voices";
import type { Ask } from "../shared/asks";
import { clamp, lerp, smooth } from "../shared/math";
import { askToUnderstand, stopAsking } from "../ui/voice-choice";
import { type Act, type Ade, FLAP, type Part } from "./ade";
import { BACK_WINDOW, ROOM, SEAT } from "./room-set";
import type { Feet } from "./ade-feet";
import { isDay, isDeep, prayerAt } from "./prayers";
import { QIBLA, type PrayerSteps, type Stool } from "./room-prayer";
import type { Bedding, Sheet } from "./room-extras";
import type { Quran } from "./room-quran";
import { spots } from "./room-spots";
import type { VisitName } from "./room-visits";
import type { Sister } from "./sister";
import type { Thing, Things } from "./room-things";

export type Animal = "bird" | "octopus" | "whale" | "saturn" | "hers";
type Playing = ReturnType<typeof createRoomVoice>;

/** How loud you have to be to count as cheering, 0 to 1. */
const LOUD = 0.3;
/** His own is over by then, so it can't be that. */
const HIS_SHOUT = 1.7;
/** Give up listening after this long with nothing said. */
const PATIENCE_SECONDS = 25;
const OUT_TO_SEA = new Vector3(BACK_WINDOW.x, BACK_WINDOW.y, ROOM.back);
/** Left alone this long, he finds something to do. */
const BORED_SECONDS = 9;
/** Something you asked for that takes longer than this ends the conversation. */
const DEED_SECONDS = 45;
/** He gives up hiding after this long, if you don't come back. */
export const HIDES_SECONDS = 11;
/** Nothing he would mind leaving. */
const FREE: readonly Act[] = ["idle", "hello", "look", "gaze", "clap", "shrug", "kufi", "giggle", "wow", "cheer"];
/** What he is doing while he has each of these. */
const USES: Record<Thing, readonly Act[]> = { drum: ["drum", "listen", "speak"], ball: ["kick", "header"], orange: ["eat"], book: ["read"] };
/** A bell pattern out of twelve, and how high the drum answers on each. */
const TIMELINE: ReadonlyArray<readonly [number, number, number]> = [[0, 0.1, 1], [2, 0.75, 0.6], [4, 0.55, 0.7], [5, 0.95, 0.5], [7, 0.3, 0.9], [9, 0.8, 0.6], [11, 0.5, 0.5]];
const TWELFTH = 0.145;

const KIND: Record<Animal, number> = { bird: 1, octopus: 2, whale: 3, saturn: 4, hers: 5 };

/** What Ade does with himself: what he is given, what he hears, and what he gets up to when you leave him be. */
export const createLife = (ade: Ade, things: Things, puppet: { place: Vector4; more: Vector4 }, home: { feet: Feet; stool: Stool; prayer: PrayerSteps; quran: Quran; sister: Sister; sheet: Sheet; bedding: Bedding; lantern: (lit: boolean) => void; goat: () => void; honk: () => void; nepa: () => void; secret: () => Vector3 | null; gap: () => { at: Vector3; filled: boolean }; twirl: () => void; scope: () => { eye: Vector3; middle: Vector3; swing: (hard: number) => void } }, voice: () => Playing | null) => {
  const { feet, stool, prayer, quran, sister, bedding } = home;
  const later: Array<{ at: number; run: () => void }> = [];
  let time = 0;
  let alone = 0;
  let boredAt = BORED_SECONDS;
  let last: string | null = null;
  let held: Thing | null = null;
  let bites = 0;
  let eatenAt = -1;
  let known: Animal[] = ["bird"];
  let next = 0;
  let animal: { kind: Animal; t: number; seconds: number } | null = null;
  let dark = 0;
  let clock = 0;
  let lamp = 0;
  let ear: Ear | null = null;
  let earOf: Playing | null = null;
  let mimic: Mimic | null = null;
  let talk: { step: "asking" | "listening" | "thinking" | "saying" | "hers" | "drumming" | "doing"; since: number } | null = null;
  /** Whether what you say may be sent off to be understood. */
  let mayUnderstand = false;
  /** What you asked for, until there is a gap to do it in, and what stops the asking. */
  let wish: Ask | null = null;
  /** Something he wants you to look at. */
  let glance: Vector3 | null = null;
  let asking: AbortController | null = null;
  /** How often he has said something back, and how he last got it wrong. */
  let said = 0;
  let trick: Trick | null = null;
  let prayed: number | null = null;
  /** What he is in the middle of that nothing interrupts. */
  let rite: "praying" | "reading" | null = null;
  let readFor = 0;
  let callIn = Infinity;
  /** On his mattress for the night, or on the way there or back. */
  let bed: "in" | "moving" | null = null;
  const occupied = (): boolean => bed !== null || feet.busy || ade.quiet || rite !== null || ade.base.stand > 0 || sister.gaming;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const r = new Quaternion();

  const after = (seconds: number, run: () => void): void => void later.push({ at: time + seconds, run });
  /** A place on him, turned with him. */
  const onHim = (x: number, y: number, z: number, how: Quaternion) => (): { at: Vector3; how: Quaternion } =>
    ({ at: ade.root.localToWorld(a.set(x, y, z)), how: r.copy(ade.root.quaternion).multiply(how) });
  const facing = (from: Vector3, to: Vector3): Quaternion => new Quaternion().setFromUnitVectors(from, to.normalize());
  const LAP = {
    // Under his left arm, its near end towards his right hand.
    drum: onHim(-1.9, 2.75, 3.5, facing(new Vector3(1, 0, 0), new Vector3(0.86, 0.16, 0.48))),
    book: onHim(0, 4.05, 4.75, facing(new Vector3(0, 0, 1), new Vector3(0, -0.42, 1))),
  };
  /** Between his finger ends, not hidden behind them. */
  const pinch = (): { at: Vector3; how: Quaternion } => {
    ade.palmAt("L", a, r);
    ade.head.localToWorld(b.set(-0.1, -1.9, 4.3));
    return { at: a.lerp(b, 0.45).setZ(Math.max(a.z, b.z - 0.3)), how: r };
  };
  const foot = (): { at: Vector3; how: Quaternion } => ({ at: ade.bone("footR").getWorldPosition(a).add(b.set(0, -0.6, 2.3)), how: r.identity() });
  const crown = (): { at: Vector3; how: Quaternion } => ({ at: ade.head.localToWorld(a.set(0, 5.6, 0.6)), how: r.identity() });

  /** Anything you do near a sleeper only makes him turn over. */
  const disturbed = (): boolean => {
    if (bed === "in") ade.poke("chest", ade.root.position);
    return bed === "in";
  };
  /** Whether you have cheered with them this time. */
  let joined = false;
  const join = (): boolean => {
    if (joined || ade.act !== "cheer" || ade.since < 0.5) return false;
    joined = true;
    ade.start("cheer", "R", 1.7);
    sister.cheer();
    after(3.9, () => ade.act === "idle" && !talk && ade.start("offer"));
    return true;
  };
  const putDown = (): void => {
    if (!held) return;
    if (held === "orange") {
      if (bites < 4) things.goHome("orange");
      things.props.orange.mesh.scale.setScalar(1);
      if (bites >= 4) {
        things.props.orange.mesh.visible = false;
        eatenAt = time;
      }
    } else if (held !== "ball") things.goHome(held);
    held = null;
  };
  /** He takes something, wherever it is, and does what he does with it. */
  const take = (what: Thing, high = false): void => {
    if (held === what && things.props[what].mode === "his") {
      if (what === "drum") drumOnce();
      return;
    }
    if (disturbed()) return;
    if (ade.act === "sulk" || occupied()) return;
    if (!things.props[what].mesh.visible) return;
    if (ade.act === "sleep") {
      ade.start("wake");
      return;
    }
    hush();
    putDown();
    held = what;
    if (what === "ball") {
      const up = high;
      things.fly("ball", up ? crown : foot, 0.42, up ? 3 : 0.6, () => {
        const across = (Math.random() - 0.5) * 14;
        things.drop("ball", up ? a.set(across, 34, 21) : a.set(across, 58, 15));
        voice()?.say("thump", 0.45);
        voice()?.say("laugh", 0.5);
        held = null;
      });
      ade.start("reach");
      ade.reachFor(null);
      after(up ? 0.27 : 0.17, () => ade.start(up ? "header" : "kick"));
    } else if (what === "orange") {
      bites = 0;
      things.fly("orange", pinch, 0.45, 1.5);
      ade.start("eat");
    } else if (what === "book") {
      things.fly("book", LAP.book, 0.75, 3);
      ade.start("read");
    } else {
      things.fly("drum", LAP.drum, 0.6, 3);
      ade.start("drum");
      after(0.75, () => rhythm(3));
    }
  };

  const stroke = (inSeconds: number, high: number, to: number, hard: number, seconds?: number): void => {
    after(Math.max(inSeconds - 0.045, 0), () => ade.act === "drum" && ade.strike());
    after(inSeconds, () => ade.act === "drum" && voice()?.beat(0, high, to, hard, seconds));
  };
  const drumOnce = (): void => {
    if (ade.act !== "drum") ade.start("drum");
    const from = Math.random();
    stroke(0.05, from, clamp(from + (Math.random() - 0.4) * 0.9, 0, 1), 0.9, 0.55);
  };
  const rhythm = (rounds: number): void => {
    if (ade.act !== "drum" || held !== "drum") return;
    const turn = Math.random() * 0.3 - 0.15;
    for (let i = 0; i < rounds; i++) for (const [n, high, hard] of TIMELINE) {
      const bend = (n === 4 || n === 11) && i % 2 ? 0.45 : 0;
      stroke((i * 12 + n) * TWELFTH, clamp(high + turn, 0, 1), clamp(high + turn - bend, 0, 1), hard * (0.85 + 0.15 * Math.random()));
    }
    const end = rounds * 12 * TWELFTH;
    // One long note, squeezed up and let go.
    stroke(end, 0.15, 1, 1, 0.75);
    after(end + 1.3, () => {
      if (ade.act !== "drum") return;
      ade.rest();
      voice()?.say("giggle", 0.35);
    });
  };

  // ─── Talking ───────────────────────────────────────────────────────────────

  const forgetWish = (): void => {
    wish = null;
    asking?.abort();
    asking = null;
  };
  function hush(): void {
    if (!talk) return;
    talk = null;
    forgetWish();
    stopAsking();
    ear?.close();
    voice()?.hush();
    if (ade.act === "listen" || ade.act === "speak") ade.rest();
    if (sister.child.act === "speak") sister.child.rest();
  }
  const listen = (): void => {
    talk = { step: "listening", since: time };
    ade.start("listen");
  };
  /** What he keeps looking at, where it might have got to, and who might have it. */
  let miming = false;
  const mime = (): void => {
    miming = true;
    const { at, filled } = home.gap();
    glance = at;
    ade.start("look", "R", filled ? 2.6 : 2);
    if (filled) {
      home.twirl();
      return after(2.7, () => {
        glance = null;
        miming = false;
        if (ade.act === "idle" || ade.act === "look") ade.start("proud");
      });
    }
    after(2.1, () => {
      glance = null;
      if (ade.act !== "idle" && ade.act !== "look") return;
      glance = OUT_TO_SEA;
      ade.start("look", "L", 2.2);
    });
    after(4.4, () => {
      glance = null;
      miming = false;
      if (ade.act !== "idle" && ade.act !== "look") return;
      const talking = talk;
      talk = null;
      show("octopus");
      if (talking) talk = { step: "doing", since: time };
    });
  };
  /** She draws you, as soon as she has a moment. */
  const portrait = (tries: number): void => {
    if (!home.sheet.sitting) return;
    if (!sister.here) sister.come();
    else if (!sister.abed && !occupied()) sister.play("show");
    if (tries > 0) after(2, () => portrait(tries - 1));
  };
  /** What he does about each thing you can ask for. Prayer and the Qur'an are never among them. */
  const DEEDS: Record<Ask, () => void> = {
    drum: () => {
      if (held !== "drum") return take("drum");
      ade.start("drum");
      rhythm(3);
    },
    ball: () => take("ball"),
    orange: () => take("orange"),
    book: () => take("book"),
    bird: () => show("bird"),
    octopus: () => show("octopus"),
    whale: () => show("whale"),
    saturn: () => show("saturn"),
    sister: () => call(),
    draw: () => {
      if (!sister.here || sister.abed) return call();
      // She's already busy with something of her own.
      if (!sister.play("show")) ade.start("shrug");
    },
    five: () => ade.start("offer"),
    hello: () => ade.start("hello"),
    laugh: () => {
      ade.start("giggle");
      voice()?.say("giggle", 0.6);
    },
    sulk: () => ade.start("sulk"),
    sleep: () => ade.start("sleep"),
    light: () => home.lantern(true),
    dark: () => home.lantern(false),
    // He hasn't seen one. It is right behind him.
    goat: () => {
      ade.start("shrug");
      home.goat();
    },
    danfo: () => {
      ade.start("giggle");
      home.honk();
    },
    nepa: () => home.nepa(),
    missing: mime,
    secret: () => {
      glance = home.secret();
      if (!glance) return ade.start("proud");
      ade.start("look", "R", 3.5);
      after(3.6, () => (glance = null));
    },
  };
  /** Does what you asked, then listens again. */
  const grant = (ask: Ask): void => {
    forgetWish();
    // Not a conversation while he sets about it, so that starting it doesn't end one.
    talk = null;
    ade.rest();
    DEEDS[ask]();
    // Nobody talks through a story, or in his sleep.
    if (ask === "book" || ask === "sleep") return ear?.close();
    talk = { step: "doing", since: time };
  };
  /** What you asked for comes before anything else he might do next. */
  const unlessAsked = (otherwise: () => void): void => (wish ? grant(wish) : otherwise());

  const heard = async (sound: Float32Array): Promise<void> => {
    const play = voice();
    if (!talk || talk.step !== "listening" || !play || !mimic) return;
    // Nearly always just as you said it. Now and then, to be silly, not.
    const wrong = TRICKS.filter((one) => one !== trick);
    const now = said++ && Math.random() < 0.15 ? wrong[Math.floor(Math.random() * wrong.length)]! : null;
    trick = now ?? trick;
    forgetWish();
    const thinking = { step: "thinking" as const, since: time };
    talk = thinking;
    const rate = play.context.sampleRate;
    // His own voice first, then what is needed after it, while he is already talking.
    const making = mimic.voice(sound, rate, "ade", now);
    if (mayUnderstand) {
      const stop = asking = new AbortController();
      void mimic.wav(sound, rate).then((wav) => (stop.signal.aborted ? null : understand(wav, stop.signal))).then((ask) => {
        if (!stop.signal.aborted) wish = ask;
      });
    }
    const tuning = mimic.tune(sound, rate);
    const hersToo = Math.random() < 0.7 ? mimic.voice(sound, rate, "ajoke") : null;
    const his = await making;
    if (talk !== thinking) return;
    talk = { step: "saying", since: time };
    ade.start("speak");
    const mine = talk;
    const seconds = play.speak(his);
    for (const { at, what } of his.noises) after(at, () => talk === mine && play.say(what, 0.7, 1.15));
    after(seconds + 0.25, async () => {
      if (talk !== mine) return;
      if (wish) return grant(wish);
      const [tune, hers] = await Promise.all([tuning, hersToo]);
      if (talk !== mine) return;
      // Then his sister has a go, higher still.
      if (!hers || !sister.echo(hers.seconds)) return beatIt(tune);
      talk = { step: "hers", since: time };
      const turn = talk;
      ade.start("giggle");
      play.speak(hers);
      after(hers.seconds + 0.9, () => talk === turn && unlessAsked(() => (Math.random() < 0.5 ? beatIt(tune) : listen())));
    });
  };
  /** The same again on the drum, which can talk as well as he can. */
  const beatIt = (tune: Beat[]): void => {
    if (tune.length < 2) return listen();
    talk = { step: "drumming", since: time };
    const now = talk;
    const ready = held === "drum" ? 0.3 : 0.8;
    if (held !== "drum") {
      putDown();
      held = "drum";
      things.fly("drum", LAP.drum, 0.6, 3);
    }
    ade.start("drum");
    const first = tune[0]!.at;
    tune.forEach((beat, i) => {
      const on = tune[i + 1];
      stroke(ready + (beat.at - first) * 1.12, beat.high, on ? lerp(beat.high, on.high, 0.45) : beat.high * 0.6, beat.hard, on ? clamp((on.at - beat.at) * 1.5, 0.22, 0.6) : 0.7);
    });
    after(ready + (tune.at(-1)!.at - first) * 1.12 + 0.9, () => talk === now && unlessAsked(listen));
  };
  /** Tapping his ear: he listens until you tap it again, or go. The only thing that ever turns the microphone on. */
  const askEar = async (): Promise<void> => {
    if (talk) return hush();
    const play = voice();
    if (!play || disturbed()) return;
    if (ade.act === "sulk" || occupied()) return;
    if (ade.act === "sleep") return ade.start("wake");
    if (held !== "drum") putDown();
    if (!ear || earOf !== play) {
      ear?.dispose();
      ear = createEar(play.context as AudioContext, (sound) => void heard(sound));
      earOf = play;
    }
    mimic ??= createMimic();
    const starting = { step: "asking" as const, since: time };
    talk = starting;
    ade.start("listen");
    const mine = ear;
    mayUnderstand = CAN_UNDERSTAND && await askToUnderstand();
    if (talk !== starting) return;
    const on = await mine.open();
    if (talk !== starting) {
      if (!talk) mine.close();
      return;
    }
    if (on) return listen();
    talk = null;
    ade.start("shrug");
  };

  // ─── Shadows on the wall ───────────────────────────────────────────────────

  const show = (kind?: Animal): void => {
    if (kind === "hers") {
      animal = { kind, t: 0, seconds: 6.2 };
      return;
    }
    if (ade.act === "sulk" || occupied()) return;
    if (ade.act === "sleep") return ade.start("wake");
    // There is no shadow without a light.
    if (lamp < 0.4) return ade.start("shrug");
    hush();
    putDown();
    const which = kind ?? known[next++ % known.length]!;
    ade.start(which as Act);
    animal = { kind: which, t: 0, seconds: which === "bird" ? 11.5 : which === "octopus" ? 8.4 : 10 };
    voice()?.say("cloth", 0.7);
  };
  /** The clear stretch of wall beside him, where a shadow is best seen. */
  const { stage } = spots;
  /** Where the shadow is in the room, for them to watch. */
  const seen = new Vector3(0, -99, 0);
  const follow = (x: number, y: number, _reach: number): void => {
    const off = Math.abs(x) - ROOM.half;
    seen.set(clamp(x, -ROOM.half, ROOM.half), y, off > 0 ? Math.min(ROOM.back + off, 2) : ROOM.back);
  };
  /** Along the walls laid flat: past the corner is the side wall, coming towards you. */
  const lead = (dt: number): void => {
    seen.set(0, -99, 0);
    dark += ((animal ? 1 : 0) - dark) * (1 - Math.exp(-dt / 0.35));
    if (!animal) {
      puppet.more.y = dark < 0.02 ? 0 : dark * lamp;
      return;
    }
    animal.t += dt;
    if (lamp < 0.15) {
      // Someone has put the light out.
      if (animal.kind !== "hers") ade.start("shrug");
      animal = null;
      return;
    }
    const { kind, seconds } = animal;
    const t = animal.t;
    const k = clamp(t / seconds, 0, 1);
    const start = smooth(0, 0.8, t);
    let [x, y, big, face, tilt, go, fade] = [0, 5, 5, 1, 0, t * 7.5, 1];
    const reach = ROOM.half - ROOM.back;
    if (kind === "bird") {
      // Round the left of the room, out of sight past the glass, and back by the right to the window.
      if (k < 0.52) {
        const along = smooth(0.27, 0.56, k);
        x = lerp(stage.x, -reach + 6, along) + 0.8 * Math.sin(t * 1.3) * (1 - along);
        y = stage.y + 1.1 * Math.sin(t * 1.9) + 6 * along;
        face = -1;
      } else {
        const along = smooth(0.5, 0.97, k);
        x = lerp(reach - 6, BACK_WINDOW.x + 0.2, along);
        y = lerp(9.5, BACK_WINDOW.y + 0.3, smooth(0.3, 1, along)) + 1.4 * Math.sin(k * 14) * (1 - along);
        big = lerp(5, 1.7, smooth(0.72, 1, along));
        face = -1;
        fade = 1 - smooth(0.965, 1, k);
      }
      tilt = 0.16 * Math.sin(t * 2.1);
      // Its wings are his fingers, as long as it is on his hands.
      go = ade.act === "bird" ? ade.since * FLAP : go * (FLAP / 7.5);
      big *= 0.82;
    } else if (kind === "octopus") {
      x = stage.x - 1.6 * Math.sin(k * 5);
      y = lerp(-0.5, 7, smooth(0.1, 1, k)) + 0.9 * Math.sin(t * 2.4);
      tilt = 0.18 * Math.sin(t * 1.1);
      go = t * 2.4 + Math.sin(t * 2.4) * 0.5;
      big = 5.4;
    } else if (kind === "hers") {
      x = stage.x + 0.9 * Math.sin(t * 1.3);
      y = stage.y - 1 + 0.5 * Math.abs(Math.sin(t * 5));
      tilt = 0.12 * Math.sin(t * 3);
      go = t * 6;
      big = 5;
    } else if (kind === "whale") {
      x = lerp(-reach * 0.55, reach * 0.5, k);
      y = 4.2 + 1.6 * Math.sin(k * 5);
      tilt = -0.14 * Math.cos(k * 5);
      go = t * 1.7;
      big = 8.6;
    } else {
      x = stage.x + lerp(-2.2, 1.6, smooth(0, 1, k));
      y = 1 + 3.5 * Math.sin(Math.PI * k * 0.75);
      tilt = 0.25 * Math.sin(t * 0.5);
      go = t * 2.2;
      big = 5.2;
    }
    if (kind !== "bird") fade = 1 - smooth(0.9, 1, k);
    puppet.place.set(x, y, big * lerp(0.4, 1, start), go);
    follow(x, y, reach);
    puppet.more.set(KIND[kind], dark * start * fade * lamp, face, tilt);
    if (k >= 1) animal = null;
  };

  // ─── Prayer, and the Qur'an ────────────────────────────────────────────────

  const greet = (): void => ade.start("hello");

  // ─── The night ─────────────────────────────────────────────────────────────

  const lieDown = (): void => {
    bed = "in";
    Object.assign(ade.base, { side: 1, lie: 1, bed: bedding.high, stand: 1, kneel: 0 });
    ade.start("abed");
  };
  const goToBed = (): void => {
    hush();
    putDown();
    bed = "moving";
    sister.toBed();
    feet.plan([
      ...stool.leave(spots.narrow), { go: spots.bed, pace: 11 }, { face: 0 }, { as: "kneel" },
      { wait: 1.2, arms: "push", run: () => voice()?.say("cloth", 0.8), during: (k) => bedding.lay(k) },
      { wait: 1.5, arms: "up", run: () => voice()?.say("yawn", 0.6) },
    ], lieDown);
  };
  const getUp = (then: () => void): void => {
    bed = "moving";
    Object.assign(ade.base, { lie: 0, stand: 0, kneel: 1 });
    feet.plan([
      { as: "kneel" }, { wait: 1.6, arms: "up", run: () => voice()?.say("yawn", 0.7) },
      { wait: 1.0, arms: "push", run: () => voice()?.say("cloth", 0.8), during: (k) => bedding.lay(1 - k) }, { as: "stand" },
    ], () => {
      bed = null;
      ade.base.side = 0;
      then();
    });
  };

  const finishPrayer = (): void => {
    rite = null;
    feet.plan([...prayer.up(), ...stool.fetch()], greet);
  };
  const pray = (): void => {
    putDown();
    // Before dawn the call has words of its own, which this recording hasn't.
    if ((prayed ?? 0) % 5 !== 0) voice()?.adhan();
    rite = "praying";
    sister.pray();
    feet.plan([...stool.leave(spots.narrow), ...prayer.down()], () => ade.start("pray"));
  };
  const recite = (seconds: number): void => {
    rite = "reading";
    readFor = seconds;
    ade.base.book.copy(spots.book).y += 2.3;
    ade.start("recite");
  };
  const openQuran = (): void => {
    putDown();
    feet.plan([...stool.leave(spots.narrow), ...quran.fetch(ade)], () => recite(30));
  };
  const closeQuran = (): void => {
    rite = null;
    sister.done();
    feet.plan([...quran.away(ade), ...stool.fetch()], greet);
  };
  const call = (): void => {
    callIn = Infinity;
    if (occupied() || ade.act === "sulk") return;
    if (ade.act === "sleep") return ade.start("wake");
    if (sister.here) return sister.hello();
    hush();
    putDown();
    ade.start("call");
    after(1.5, () => sister.come());
  };

  /** He never sits still for long. */
  const wander = (late: boolean): void => {
    alone = 0;
    boredAt = BORED_SECONDS * (0.7 + 0.9 * Math.random());
    if (isDeep(clock)) return goToBed();
    if (late && Math.random() < 0.7) return ade.start("sleep");
    if (!sister.here && Math.random() < 0.4) return call();
    const could = ["read", "drum", "glass", "quran", ...(spots.narrow ? ["gaze"] : ["window", "scope"]), ...(lamp > 0.6 ? ["shadow", "shadow"] : ["ball"])].filter((one) => one !== last);
    last = could[Math.floor(Math.random() * could.length)]!;
    if (last === "read") take("book");
    else if (last === "drum") take("drum");
    else if (last === "ball") take("ball");
    else if (last === "quran") openQuran();
    else if (last === "gaze") ade.start("gaze");
    else if (last === "glass") {
      // Right up to you, to see who you are.
      feet.plan([...stool.leave(false), { go: spots.glass, pace: 17 }, { face: -0.06 }], () => {
        ade.start("press", "R", 4.4);
        voice()?.say("tap", 0.5);
        after(4.5, () => ade.base.stand && ade.start("hello"));
        after(6.5, () => ade.base.stand && !feet.busy && feet.plan(stool.fetch()));
      });
    } else if (last === "scope") {
      // Whatever he sees through it, he likes.
      const { eye, middle } = home.scope();
      const way = Math.atan2(middle.x - eye.x, middle.z - eye.z);
      feet.plan([...stool.leave(false), { go: [eye.x - Math.sin(way) * 3.6, eye.z - Math.cos(way) * 3.6] }, { face: way }], () => {
        glance = middle;
        ade.start("squint", "R", 6);
        after(2.2, () => ade.act === "squint" && voice()?.say("gasp", 0.35));
        after(6.1, () => {
          glance = null;
          if (ade.base.stand && !feet.busy) feet.plan(stool.fetch());
        });
      });
    } else if (last === "window") {
      feet.plan([...stool.leave(false), { go: spots.window }, { face: Math.PI }], () => {
        ade.start("look", "R", 6);
        after(6.1, () => ade.base.stand && !feet.busy && feet.plan(stool.fetch()));
      });
    }
    else show();
  };

  sister.join({
    ...home, things,
    free: () => !feet.busy && !ade.quiet && rite === null && !talk && held === null && FREE.includes(ade.act),
    lit: () => lamp > 0.4 && !animal,
    cast: () => show("hers"),
    eaten: () => {
      things.props.orange.mesh.visible = false;
      eatenAt = time;
    },
  });

  return {
    take, show, call, stage,
    /** You pointed at the string with nothing on it. */
    missing(): void {
      if (rite !== null || bed !== null || miming || disturbed()) return;
      // He comes to it when he has finished what he is up to.
      const start = (tries: number): void => {
        if (!occupied() && !talk && !["sulk", "sleep", "wake"].includes(ade.act)) {
          putDown();
          return mime();
        }
        miming = tries > 0;
        if (miming) after(1, () => start(tries - 1));
      };
      start(14);
    },
    /** You have sent his telescope round. In the rain he sighs. */
    scope(rain = false): void {
      if (occupied() || talk || glance || !FREE.includes(ade.act)) return;
      putDown();
      glance = home.scope().middle;
      ade.start("look", "R", 2.6);
      if (rain) after(1, () => voice()?.say("huff", 0.4));
      after(2.7, () => (glance = null));
    },
    /** You have brought it back. False if this isn't a good moment. */
    rejoice(): boolean {
      if (occupied() || talk || ["sulk", "sleep", "wake"].includes(ade.act)) return false;
      putDown();
      glance = home.gap().at;
      ade.start("wow");
      voice()?.say("gasp", 0.6);
      after(1.7, () => {
        ade.start("cheer", "R", 2.2);
        sister.cheer();
      });
      after(4.1, () => {
        glance = null;
        if (ade.act === "idle" || ade.act === "cheer") ade.start("dance");
      });
      home.sheet.sitFor();
      after(8, () => portrait(20));
      return true;
    },
    get abed(): boolean {
      return bed === "in";
    },
    /** Nothing here to tell you what to touch just now. */
    get still(): boolean {
      return bed !== null || rite !== null;
    },
    /** What there is to watch: a shadow on the wall, or something in the air. */
    get spectacle(): Vector3 | null {
      if (seen.y > -90) return seen;
      if (glance) return glance;
      for (const what of ["ball", "orange"] as const) {
        const { mode, mesh } = things.props[what];
        if (mesh.visible && (mode === "fly" || mode === "loose" || (sister.gaming && mode === "his"))) return mesh.position;
      }
      return null;
    },
    /** The electricity came back, or went. */
    power(on: boolean): boolean {
      if (occupied() || ade.act === "sulk" || ade.act === "sleep" || (talk && !(on && ["listening", "doing"].includes(talk.step)))) return false;
      if (on) {
        // If he was listening he still is, and he'd like you to join in.
        if (talk) talk = { step: "doing", since: time };
        putDown();
        joined = false;
        ade.start("cheer");
      } else {
        voice()?.say("huff", 0.8);
        if (ade.act === "idle") ade.start("shrug");
      }
      return true;
    },
    /** You have hidden, so he does too. `sure` when it was your hand over his face, and not only a camera that lost you. */
    hide(sure: boolean): boolean {
      if (occupied() || talk || (sure ? ["sulk", "sleep", "wake"].includes(ade.act) : held !== null || !FREE.includes(ade.act))) return false;
      putDown();
      alone = 0;
      ade.start("cover", Math.random() < 0.5 ? "R" : "L", HIDES_SECONDS);
      return true;
    },
    /** And there you are. */
    boo(): void {
      if (ade.act === "cover") ade.start("boo");
    },
    /** You cheered too, or poked someone who was cheering. True if that made it louder. */
    join,
    /** How you find him. */
    find(how: "praying" | "reading" | "teaching" | "book" | "drum" | "idle" | "asleep" | "abed", hour: number, into = 3 + 9 * Math.random()): void {
      later.length = 0;
      glance = null;
      miming = false;
      hush();
      putDown();
      ade.start("idle");
      feet.put([SEAT.x, SEAT.z], "sit");
      stool.put(false);
      quran.store();
      prayer.store();
      rite = null;
      callIn = Infinity;
      bed = null;
      ade.base.side = ade.base.lie = 0;
      bedding.lay(0);
      if (how === "praying") {
        prayed = prayerAt(hour);
        stool.put(spots.narrow);
        prayer.ready();
        feet.put(prayer.on, "stand", QIBLA);
        rite = "praying";
        ade.start("pray");
        ade.skip(into);
        // She keeps half a moment behind him.
        if (sister.child.act === "pray") sister.child.skip(Math.max(into - 0.55, 0));
      } else if (how === "reading" || how === "teaching") {
        stool.put(spots.narrow);
        quran.ready();
        if (how === "teaching") feet.put(spots.teach, "kneel", -0.34);
        else feet.put(spots.read, "kneel");
        recite(22 + 8 * Math.random());
      } else if (how === "abed") {
        stool.put(spots.narrow);
        bedding.lay(1);
        feet.put(spots.bed, "stand");
        lieDown();
        ade.settle();
        ade.skip(6 * Math.random());
        return;
      } else if (how === "asleep") ade.start("sleep");
      else if (how === "book") take("book");
      else if (how === "drum") take("drum");
      else ade.start("hello");
      if (!sister.here) callIn = 16 + 14 * Math.random();
    },
    talkTo: (): void => void askEar(),
    /** The microphone goes off, whatever he was in the middle of. */
    hush,
    get listening(): boolean {
      return talk !== null;
    },
    /** Whether he is already playing with it. */
    has: (what: Thing): boolean => held === what,
    /** What he has seen on the way here. */
    knows(animals: Animal[]): void {
      known = animals;
      next = Math.max(animals.length - 1, 0);
    },
    /** You picked something up. */
    yours(what: Thing): void {
      if (held === what) {
        held = null;
        ade.rest();
      }
      things.props[what].mode = "yours";
    },
    /** You let go of it. `near` is the part of him it was over. */
    given(what: Thing, near: Part | null, v: Vector3): void {
      ade.reachFor(null);
      if (ade.act === "reach") ade.rest();
      things.drop(what, v);
      if (near && !occupied()) take(what, near === "head" || near === "cap" || near === "nose" || near === "ear");
      else if (what !== "ball" || near) after(2.6, () => things.props[what].mode === "loose" && things.goHome(what, 0.9));
    },
    /** Something of his, or that he wants, held out where he can see it. */
    tempt(at: Vector3 | null): void {
      if (!at) {
        ade.reachFor(null);
        if (ade.act === "reach") ade.rest();
        return;
      }
      if (["idle", "reach", "hello", "offer", "read", "gaze"].includes(ade.act)) ade.reachFor(ade.root.worldToLocal(b.copy(at)));
    },
    /** You touched him or anything else, so he has company. It ends a conversation he was busy in, unless `ear`, which does that itself. */
    company(ear = false): void {
      alone = 0;
      if (!ear && talk?.step === "doing") hush();
    },
    update(dt: number, hour: number, lampNow: number): void {
      time += dt;
      clock = hour;
      lamp = lampNow;
      for (let i = 0; i < later.length; i++) {
        if (later[i]!.at > time) continue;
        later.splice(i--, 1)[0]!.run();
      }
      // Whatever he was holding goes back once he is doing something else.
      if (held && held !== "ball" && !USES[held].includes(ade.act)) putDown();
      if (held === "orange") {
        const bite = Math.floor((ade.since + 1.05) / 1.5);
        bites = Math.max(bites, Math.min(bite, 4));
        things.props.orange.mesh.scale.setScalar(lerp(1, 0.5, bites / 4));
        if (bites === 4 && ade.since > 5.2) things.props.orange.mesh.visible = false;
      }
      if (eatenAt > 0 && time > eatenAt + 6) {
        const { mesh } = things.props.orange;
        if (!mesh.visible) things.props.orange.mode = "home";
        mesh.visible = true;
        mesh.position.copy(things.props.orange.home.at);
        mesh.quaternion.copy(things.props.orange.home.how);
        const grown = smooth(0, 0.5, time - eatenAt - 6);
        mesh.scale.setScalar(Math.max(grown, 0.01));
        if (grown === 1) eatenAt = -1;
      }

      // The stick is only out while he drums.
      const drumming = held === "drum" && things.props.drum.mode === "his" && ade.act === "drum";
      things.stick.visible = drumming;
      if (drumming) {
        ade.palmAt("R", things.stick.position);
        const head = ade.root.localToWorld(b.set(0.15, 3.15, 4.75));
        things.stick.quaternion.setFromUnitVectors(c.set(0, 0, 1), head.sub(things.stick.position).normalize());
      }

      if (ear) ear.deaf = talk?.step !== "listening";
      if (talk?.step === "doing" && ade.act === "cheer" && ade.since > HIS_SHOUT && (ear?.loud ?? 0) > LOUD) join();
      if (talk) {
        const { step } = talk;
        if (ear?.speaking) talk.since = time;
        // The answer came after everyone had finished.
        if (step === "listening" && wish && !ear?.speaking) grant(wish);
        else if (step === "doing") {
          const busy = ade.act !== "idle" || occupied() || animal !== null;
          if (time - talk.since > DEED_SECONDS) hush();
          else if (time - talk.since > 0.8 && !busy) listen();
        }
      }
      if (talk && talk.step !== "doing") {
        const doing = { asking: "listen", listening: "listen", thinking: "listen", saying: "speak", hers: null, drumming: "drum" }[talk.step];
        // Poked, handed something, or bored of waiting: the microphone goes off with it.
        if ((doing ? ade.act !== doing : ade.act !== "giggle" && ade.act !== "idle") || (talk.step === "listening" && time - talk.since > PATIENCE_SECONDS)) hush();
      }
      const aloud = voice()?.level ?? 0;
      ade.voice = talk?.step === "listening" ? ear?.level ?? 0 : talk?.step === "hers" ? 0 : aloud;
      sister.child.voice = talk?.step === "hers" ? aloud : 0;

      lead(dt);
      const late = ((hour % 24) + 24) % 24 > 22.4 || ((hour % 24) + 24) % 24 < 5.2;
      ade.drowsy = late ? 0.7 : 0;
      // At prayer times he puts everything down, once for each.
      const due = prayerAt(hour);
      if (due !== null && due !== prayed && !talk) {
        if (ade.act === "sleep") ade.start("wake");
        else if (bed === "in") {
          prayed = due;
          getUp(pray);
        } else if (!occupied() && ["idle", "read", "gaze", "hello"].includes(ade.act) && !later.length) {
          prayed = due;
          pray();
        }
      }
      if (bed === "in" && isDay(hour)) {
        getUp(() => feet.plan(stool.fetch(), greet));
        after(1.5, () => sister.wake());
      }
      feet.update(dt);
      bedding.under(bed ? ade.lain : 0);
      if (rite === "praying" && !feet.busy && ade.act === "idle") finishPrayer();
      if (rite === "reading" && ade.act === "recite" && ade.since > readFor) closeQuran();
      callIn -= dt;
      if (callIn < 0 && ade.act === "idle") call();
      alone = ade.act === "idle" && !occupied() ? alone + dt : 0;
      if (alone > boredAt) wander(late);
      // He looks up from his book in the end.
      if (ade.act === "read" && ade.since > 26) ade.rest();
    },
    /** You left: nothing is listening once you have gone. */
    leave(): void {
      hush();
      ear?.close();
    },
    /** What they are in the middle of, and how far into it. */
    get doing(): { what: VisitName | null; into: number } {
      const into = ade.act === "pray" ? ade.since : 0;
      if (rite) return { what: rite === "praying" ? "pray" : sister.child.act === "recite" ? "teach" : "quran", into };
      if (bed || sister.abed || sister.child.act === "sleep") return { what: "asleep", into };
      if (ade.act === "read") return { what: "story", into };
      return { what: ade.act === "drum" ? "clap" : null, into };
    },
    /** The last of the prayers he has prayed. */
    get prayed(): number | null {
      return prayed;
    },
    set prayed(which: number | null) {
      prayed = which;
    },
    dispose(): void {
      talk = null;
      forgetWish();
      stopAsking();
      ear?.dispose();
      mimic?.dispose();
    },
  };
};
export type Life = ReturnType<typeof createLife>;
