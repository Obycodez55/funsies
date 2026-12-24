import { IS_TOUCH } from "../shared/device";
import type { Voice } from "./voices";
import { bring, RAIN } from "./fetched";

export type RoomSound =
  | "giggle" | "hum" | "sneeze" | "gasp" | "boop" | "slap" | "yawn" | "huff" | "laugh" | "hey" | "sniff" | "cloth"
  | "thump" | "munch" | "snore" | "drum" | "creak" | "tap" | "tick" | "slosh" | "clack" | "pop" | "flutter" | "roof" | "whistle" | "hiccup" | "squeak" | "raspberry" | "paper" | "cheer";

/** The first three resonances of a small mouth, saying each vowel. */
const VOWELS = {
  ee: [380, 2900, 3600], eh: [680, 2350, 3200], ah: [1020, 1650, 3100], oh: [600, 1050, 2950], oo: [420, 1000, 2900], mm: [300, 1150, 2500],
} as const;
type Vowel = keyof typeof VOWELS;

/** Real ones: rain on a roof, going round, and the call to prayer, whole. Fetched only when first wanted. */
const FILES = { rain: RAIN.path, adhan: "/sounds/room/adhan.mp3" } as const;

/** Ade's room: his voice, made from a buzz and a mouth, and the sounds of small things. */
export const createRoomVoice = (context: BaseAudioContext) => {
  const loud = IS_TOUCH ? 1.7 : 1;
  const out = context.createDynamicsCompressor();
  out.threshold.value = -12;
  out.ratio.value = 6;
  out.attack.value = 0.003;
  out.release.value = 0.2;
  out.connect(context.destination);
  const all = context.createGain();
  all.gain.value = 1.25 * loud;
  all.connect(out);

  const rate = context.sampleRate;
  const noise = context.createBuffer(1, rate * 2, rate);
  const hiss = noise.getChannelData(0);
  for (let i = 0; i < hiss.length; i++) hiss[i] = Math.random() * 2 - 1;

  // A small room with plaster walls and a bed in it.
  const room = context.createConvolver();
  const tail = context.createBuffer(2, Math.floor(rate * 0.42), rate);
  for (let channel = 0; channel < 2; channel++) {
    const data = tail.getChannelData(channel);
    let soft = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      soft += ((Math.random() * 2 - 1) - soft) * (0.55 - 0.4 * t);
      data[i] = soft * Math.exp(-t * 6.5) * Math.min(i / 60, 1);
    }
  }
  room.buffer = tail;
  const wet = context.createGain();
  wet.gain.value = 0.30;
  room.connect(wet).connect(all);
  const dry = context.createGain();
  dry.connect(all);
  dry.connect(room);

  /** Where a voice's loudness goes over time: pairs of seconds and level. */
  const shape = (param: AudioParam, from: number, points: ReadonlyArray<readonly [number, number]>, scale = 1): void => {
    param.setValueAtTime(Math.max(points[0]![1] * scale, 0.0001), from + points[0]![0]);
    for (const [t, value] of points.slice(1)) param.linearRampToValueAtTime(Math.max(value * scale, 0.0001), from + t);
  };

  /** His little sister has the same voice, from a smaller throat. */
  let small = 1;
  /** One sound from his throat: a pitch that moves, a mouth that changes, and some breath. */
  const utter = (
    at: number, seconds: number, pitch: ReadonlyArray<readonly [number, number]>, level: ReadonlyArray<readonly [number, number]>,
    from: Vowel, to: Vowel = from, breath = 0.12, wobble = 5,
  ): void => {
    const buzz = context.createOscillator();
    buzz.type = "sawtooth";
    shape(buzz.frequency, at, pitch, small);
    const quiver = context.createOscillator();
    quiver.frequency.value = wobble;
    const depth = context.createGain();
    depth.gain.value = pitch[0]![1] * 0.012;
    quiver.connect(depth).connect(buzz.frequency);
    const air = context.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    const airLevel = context.createGain();
    airLevel.gain.value = breath;
    const throat = context.createGain();
    throat.gain.value = 0;
    shape(throat.gain, at, level, 0.9);
    // A cord doesn't buzz as harshly as a saw.
    const soft = context.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 1500;
    soft.Q.value = 0.3;
    buzz.connect(soft).connect(throat);
    air.connect(airLevel).connect(throat);
    VOWELS[from].forEach((start, i) => {
      const ring = context.createBiquadFilter();
      ring.type = "bandpass";
      ring.Q.value = [6, 9, 10][i]!;
      ring.frequency.setValueAtTime(start * (1 + (small - 1) * 0.45), at);
      ring.frequency.linearRampToValueAtTime(VOWELS[to][i]! * (1 + (small - 1) * 0.45), at + seconds);
      const amount = context.createGain();
      amount.gain.value = [1.5, 0.9, 0.45][i]!;
      throat.connect(ring).connect(amount).connect(dry);
    });
    const low = context.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 520;
    const chest = context.createGain();
    chest.gain.value = 0.35;
    throat.connect(low).connect(chest).connect(dry);
    for (const source of [buzz, quiver]) {
      source.start(at);
      source.stop(at + seconds + 0.05);
    }
    air.start(at, Math.random());
    air.stop(at + seconds + 0.05);
    buzz.onended = () => {
      throat.disconnect();
      quiver.disconnect();
    };
  };
  /** A puff of noise through a filter. */
  const puff = (at: number, type: BiquadFilterType, frequency: ReadonlyArray<readonly [number, number]>, q: number, level: ReadonlyArray<readonly [number, number]>): void => {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    shape(filter.frequency, at, frequency);
    const gain = context.createGain();
    gain.gain.value = 0;
    shape(gain.gain, at, level);
    source.connect(filter).connect(gain).connect(dry);
    const seconds = level[level.length - 1]![0];
    source.start(at, Math.random());
    source.stop(at + seconds + 0.02);
    source.onended = () => gain.disconnect();
  };
  const knock = (at: number, from: number, to: number, seconds: number, level: number): void => {
    const body = context.createOscillator();
    body.frequency.setValueAtTime(from, at);
    body.frequency.exponentialRampToValueAtTime(to, at + seconds * 0.6);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0006, at + seconds);
    body.connect(gain).connect(dry);
    body.start(at);
    body.stop(at + seconds + 0.02);
    body.onended = () => gain.disconnect();
  };

  const vary = (by: number): number => 1 + (Math.random() - 0.5) * by;
  /** A run of short laughs, each a breath and then a note, falling as he runs out of air. */
  const laughs = (count: number, from: number, to: number, strong: number, gap: number, vowel: Vowel): void => {
    let at = context.currentTime + 0.02;
    for (let i = 0; i < count; i++) {
      const k = i / Math.max(count - 1, 1);
      const pitch = (from + (to - from) * k) * vary(0.10);
      const level = strong * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(k + 0.25, 1))) * 0.62;
      puff(at, "bandpass", [[0, 1900], [0.05, 1500]], 0.9, [[0, 0], [0.012, 0.13 * level], [0.05, 0.01]]);
      utter(at + 0.028, gap * 0.72, [[0, pitch * 0.92], [0.03, pitch * 1.09], [gap * 0.7, pitch * 0.88]], [[0, 0], [0.018, level], [gap * 0.38, level * 0.75], [gap * 0.7, 0]], vowel, vowel, 0.20);
      at += gap * vary(0.12) * (1 + 0.25 * k);
    }
    // And a breath in after.
    puff(at + 0.05, "bandpass", [[0, 1100], [0.24, 2100]], 1.2, [[0, 0], [0.12, 0.07 * strong], [0.26, 0]]);
  };

  /** What he is saying back to you just now. */
  let saying: { source: AudioBufferSourceNode; from: number; seconds: number; loudness: Float32Array } | null = null;

  /** One stroke on the talking drum. Squeezing its strings under his arm bends the note from one height to another. */
  const beat = (at: number, high: number, to: number, hard: number, seconds = 0.42): void => {
    const [from, end] = [high, to].map((k) => 105 * 2.45 ** k) as [number, number];
    const level = (0.35 + 0.65 * hard) * 0.62;
    ([[1, 1, 1], [1.593, 0.34, 0.5], [2.14, 0.20, 0.34], [2.65, 0.10, 0.22]] as const).forEach(([times, part, long]) => {
      const skin = context.createOscillator();
      skin.frequency.setValueAtTime(from * times * 1.22, at);
      skin.frequency.exponentialRampToValueAtTime(from * times, at + 0.022);
      skin.frequency.linearRampToValueAtTime(end * times, at + seconds * 0.7);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(level * part, at + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0005, at + seconds * long);
      skin.connect(gain).connect(dry);
      skin.start(at);
      skin.stop(at + seconds * long + 0.02);
      skin.onended = () => gain.disconnect();
    });
    // The bent stick, on goatskin.
    puff(at, "bandpass", [[0, 2600], [0.02, 1500]], 1.1, [[0, 0.34 * hard], [0.022, 0]]);
    knock(at, 88, 60, 0.2, 0.30 * hard);
  };

  // ─── From outside ──────────────────────────────────────────────────────────
  let gone = false;
  const start = async (path: string, loop: boolean, to: AudioNode): Promise<AudioBufferSourceNode | null> => {
    try {
      const buffer = await context.decodeAudioData((await bring(path)).slice(0));
      if (gone) return null;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(to);
      if (loop) {
        source.loop = true;
        source.loopStart = RAIN.lead;
        source.loopEnd = RAIN.lead + RAIN.seconds;
        source.start(0, RAIN.lead + Math.random() * RAIN.seconds);
      } else source.start();
      return source;
    } catch {
      return null;
    }
  };
  const roof = context.createGain();
  roof.gain.value = 0;
  roof.connect(all);
  // The tin sings a little above the rain.
  const tin = context.createBiquadFilter();
  tin.type = "peaking";
  tin.frequency.value = 1900;
  tin.Q.value = 1.3;
  tin.gain.value = 2;
  tin.connect(roof);
  let raining: "no" | "coming" | "yes" = "no";
  let rainSource: AudioBufferSourceNode | null = null;
  let dropAt = 0;
  // Over the roofs, from the mosque down the road.
  const far = context.createGain();
  far.gain.value = 0;
  const haze = context.createBiquadFilter();
  haze.type = "lowpass";
  haze.frequency.value = 1900;
  haze.Q.value = 0.2;
  far.connect(haze);
  haze.connect(all);
  const street = context.createDelay(1);
  street.delayTime.value = 0.29;
  const again = context.createGain();
  again.gain.value = 0.26;
  haze.connect(street).connect(again).connect(street);
  again.connect(all);
  let calling: AudioBufferSourceNode | null = null;
  let asked = false;

  return {
    context,
    /** How hard it is raining on the roof, 0 to 1. */
    rain(hard: number): void {
      if (hard > 0 && raining === "no") {
        raining = "coming";
        void start(FILES.rain, true, tin).then((source) => {
          rainSource = source;
          raining = "yes";
        });
      }
      if (raining === "no") return;
      roof.gain.setTargetAtTime(hard * hard * 0.10, context.currentTime, 0.2);
      // Single drops, before it is heavy and as it goes off.
      if (hard > 0.01 && context.currentTime > dropAt) {
        dropAt = context.currentTime + (0.03 + 0.22 * Math.random()) / (0.3 + hard);
        const s = 0.018 * Math.random() * (1.2 - 0.6 * hard);
        puff(context.currentTime + 0.01, "bandpass", [[0, 1700 + 1900 * Math.random()], [0.03, 1500]], 7, [[0, s * 3], [0.035, 0]]);
      }
      if (hard === 0 && raining === "yes") {
        rainSource?.stop(context.currentTime + 1);
        rainSource = null;
        raining = "no";
      }
    },
    /** The call to prayer, from a way off. It is only ever let finish, or let fade: never cut up. */
    adhan(): void {
      if (asked) return;
      asked = true;
      far.gain.setTargetAtTime(0.30, context.currentTime, 0.6);
      void start(FILES.adhan, false, far).then((source) => {
        calling = source;
        if (!source) asked = false;
        else source.onended = () => {
          calling = null;
          asked = false;
        };
      });
    },
    /** Where the rest of the room's sounds join in. */
    out: dry as AudioNode,
    beat(inSeconds: number, high: number, to: number, hard: number, seconds?: number): void {
      beat(context.currentTime + 0.01 + inSeconds, high, to, hard, seconds);
    },
    /** Says something recorded, and tells how long it will take. */
    speak({ samples, seconds, loudness }: Voice): number {
      const source = context.createBufferSource();
      const buffer = context.createBuffer(1, samples.length, context.sampleRate);
      buffer.copyToChannel(samples, 0);
      source.buffer = buffer;
      const bright = context.createBiquadFilter();
      bright.type = "highpass";
      bright.frequency.value = 230;
      const gain = context.createGain();
      gain.gain.value = 0.72;
      // Words need their edges, and less of the room's echo than other sounds.
      const crisp = context.createBiquadFilter();
      crisp.type = "peaking";
      crisp.frequency.value = 3000;
      crisp.Q.value = 0.7;
      crisp.gain.value = 3.5;
      const echo = context.createGain();
      echo.gain.value = 0.35;
      source.connect(bright).connect(crisp).connect(gain).connect(all);
      gain.connect(echo).connect(room);
      source.start(context.currentTime + 0.03);
      source.onended = () => {
        gain.disconnect();
        echo.disconnect();
        if (saying?.source === source) saying = null;
      };
      saying = { source, from: context.currentTime + 0.03, seconds, loudness };
      return seconds;
    },
    hush(): void {
      saying?.source.stop();
      saying = null;
    },
    /** How loudly he is talking just now, 0 to 1. */
    get level(): number {
      if (!saying) return 0;
      const at = (context.currentTime - saying.from) * 60;
      return saying.loudness[Math.max(0, Math.floor(at))] ?? 0;
    },
    say(what: RoomSound, strong: number, high = 1): void {
      small = high;
      const now = context.currentTime + 0.01;
      const s = strong;
      if (what === "giggle") laughs(5 + Math.round(3 * Math.random()), 560, 430, s, 0.128, Math.random() < 0.5 ? "ee" : "eh");
      else if (what === "laugh") laughs(4 + Math.round(2 * Math.random()), 470, 360, s, 0.165, "ah");
      else if (what === "hey") utter(now, 0.42, [[0, 330], [0.12, 420 * vary(0.1)], [0.42, 340]], [[0, 0], [0.04, 0.5 * s], [0.25, 0.42 * s], [0.42, 0]], "eh", "ee", 0.16);
      else if (what === "cheer") {
        // Up, NEPA!
        utter(now, 0.16, [[0, 430], [0.07, 520], [0.16, 500]], [[0, 0], [0.025, 0.5 * s], [0.11, 0.45 * s], [0.16, 0]], "ah", "ah", 0.2);
        utter(now + 0.24, 0.22, [[0, 560], [0.22, 590]], [[0, 0], [0.03, 0.5 * s], [0.17, 0.45 * s], [0.22, 0]], "eh", "eh", 0.16);
        utter(now + 0.48, 0.85, [[0, 640 * vary(0.05)], [0.2, 690], [0.85, 520]], [[0, 0], [0.03, 0.55 * s], [0.5, 0.45 * s], [0.85, 0]], "ah", "ah", 0.2, 6);
      } else if (what === "hum") utter(now, 1.5, [[0, 270], [0.35, 322], [0.8, 300], [1.5, 236]], [[0, 0], [0.16, 0.17 * s], [0.9, 0.15 * s], [1.5, 0]], "mm", "mm", 0.05, 5.5);
      else if (what === "gasp") puff(now, "bandpass", [[0, 900], [0.3, 2300]], 1.4, [[0, 0], [0.2, 0.22 * s], [0.32, 0]]);
      else if (what === "sniff") {
        puff(now, "bandpass", [[0, 1500], [0.24, 2700]], 1.8, [[0, 0], [0.15, 0.16 * s], [0.26, 0]]);
        if (s > 0.7) utter(now + 0.05, 0.42, [[0, 400], [0.42, 540]], [[0, 0], [0.2, 0.24 * s], [0.42, 0]], "ah", "ah", 0.5);
      } else if (what === "sneeze") {
        utter(now, 0.12, [[0, 560], [0.12, 420]], [[0, 0], [0.02, 0.6 * s], [0.12, 0.1]], "ah", "oo", 0.5);
        puff(now + 0.09, "bandpass", [[0, 4200], [0.09, 3100], [0.36, 1400]], 0.8, [[0, 0], [0.012, 0.75 * s], [0.10, 0.36 * s], [0.38, 0]]);
        utter(now + 0.13, 0.26, [[0, 470], [0.26, 290]], [[0, 0], [0.03, 0.55 * s], [0.26, 0]], "oo", "oo", 0.4);
      } else if (what === "boop") {
        knock(now, 760, 470, 0.13, 0.42 * s);
        knock(now + 0.01, 380, 240, 0.1, 0.14 * s);
      } else if (what === "slap") {
        puff(now, "bandpass", [[0, 2300], [0.05, 1300]], 0.7, [[0, 0.95 * s], [0.016, 0.5 * s], [0.075, 0]]);
        puff(now + 0.006, "highpass", [[0, 3500], [0.03, 3500]], 0.5, [[0, 0.4 * s], [0.028, 0]]);
        knock(now, 230, 120, 0.09, 0.35 * s);
      } else if (what === "yawn") utter(now, 1.35, [[0, 300], [0.45, 430], [1.35, 200]], [[0, 0], [0.4, 0.34 * s], [0.9, 0.26 * s], [1.35, 0]], "ah", "oh", 0.35);
      else if (what === "huff") puff(now, "bandpass", [[0, 1500], [0.35, 700]], 0.9, [[0, 0], [0.05, 0.28 * s], [0.38, 0]]);
      else if (what === "snore") puff(now, "lowpass", [[0, 380], [0.9, 620], [1.7, 300]], 2.2, [[0, 0], [0.7, 0.13 * s], [1.0, 0.03], [1.7, 0]]);
      else if (what === "thump") {
        knock(now, 120, 52, 0.26, 0.85 * s);
        puff(now, "lowpass", [[0, 700], [0.16, 200]], 0.8, [[0, 0.5 * s], [0.18, 0]]);
      } else if (what === "munch") {
        for (let i = 0; i < 4; i++) puff(now + i * 0.19 * vary(0.2), "bandpass", [[0, 1300 * vary(0.4)], [0.07, 700]], 1.6, [[0, 0], [0.01, 0.26 * s], [0.08, 0]]);
      } else if (what === "tap") {
        // Something soft against the glass, a hand's breadth from your face.
        knock(now, 210, 130, 0.12, 0.6 * s);
        puff(now, "bandpass", [[0, 1800], [0.05, 900]], 1.2, [[0, 0.3 * s], [0.05, 0]]);
      } else if (what === "cloth") puff(now, "bandpass", [[0, 900], [0.3, 1700]], 0.6, [[0, 0], [0.09, 0.10 * s], [0.32, 0]]);
      else if (what === "whistle") {
        // An innocent little tune, a bit breathy.
        const tune = [1180, 1480, 1320, 1760, 1570];
        tune.forEach((note, i) => {
          utter(now + i * 0.2, 0.17, [[0, note * 0.5], [0.05, note * 0.52], [0.17, note * 0.5]], [[0, 0], [0.03, 0.11 * s], [0.12, 0.09 * s], [0.17, 0]], "oo", "oo", 0.2, 6);
          puff(now + i * 0.2, "bandpass", [[0, note], [0.15, note * 1.02]], 24, [[0, 0], [0.03, 0.5 * s], [0.16, 0]]);
        });
      } else if (what === "hiccup") {
        utter(now, 0.13, [[0, 420], [0.06, 900], [0.13, 760]], [[0, 0], [0.012, 0.6 * s], [0.07, 0.4 * s], [0.13, 0]], "eh", "ee", 0.2);
        knock(now + 0.12, 300, 160, 0.05, 0.2 * s);
      } else if (what === "squeak") utter(now, 0.34, [[0, 620], [0.1, 1150], [0.2, 980], [0.34, 1420]], [[0, 0], [0.03, 0.42 * s], [0.22, 0.32 * s], [0.34, 0]], "ee", "ee", 0.1, 14);
      else if (what === "raspberry") {
        for (let i = 0; i < 15; i++) puff(now + i * 0.032 * vary(0.12), "lowpass", [[0, 520 - i * 14], [0.026, 210]], 1.2, [[0, 0], [0.005, 0.5 * s * (1 - i * 0.035)], [0.028, 0]]);
      } else if (what === "paper") {
        for (let i = 0; i < 5; i++) puff(now + i * 0.05 * vary(0.5), "highpass", [[0, 2600 * vary(0.4)], [0.05, 3600]], 0.7, [[0, 0], [0.008, 0.10 * s], [0.055, 0]]);
      } else if (what === "tick") puff(now, "bandpass", [[0, 3300], [0.012, 2600]], 5, [[0, 0.05 * s], [0.014, 0]]);
      else if (what === "roof") {
        knock(now, 940 * vary(0.3), 610, 0.05, 0.05 * s);
        puff(now, "bandpass", [[0, 2900 * vary(0.3)], [0.03, 2300]], 6, [[0, 0.10 * s], [0.035, 0]]);
      } else if (what === "pop") {
        puff(now, "bandpass", [[0, 2400], [0.02, 1200]], 1.5, [[0, 0.3 * s], [0.02, 0]]);
        knock(now, 190, 90, 0.08, 0.2 * s);
      } else if (what === "clack") {
        for (let i = 0; i < 5; i++) {
          const at = now + i * 0.085 * vary(0.5);
          knock(at, 620 * vary(0.5), 430, 0.07, 0.16 * s * (1 - i * 0.13));
          puff(at, "bandpass", [[0, 1500 * vary(0.4)], [0.02, 1100]], 4, [[0, 0.16 * s * (1 - i * 0.13)], [0.02, 0]]);
        }
      } else if (what === "slosh") {
        for (let i = 0; i < 4; i++) {
          puff(now + i * 0.17, "bandpass", [[0, 420 * vary(0.3)], [0.09, 1150 * vary(0.3)], [0.2, 520]], 2.6, [[0, 0], [0.05, 0.30 * s * (1 - i * 0.18)], [0.21, 0]]);
          knock(now + i * 0.17 + 0.04, 520 * vary(0.5), 880, 0.05, 0.05 * s);
        }
      } else if (what === "flutter") for (let i = 0; i < 6; i++) puff(now + i * 0.045, "bandpass", [[0, 1900], [0.02, 1500]], 1.5, [[0, 0], [0.008, 0.10 * s], [0.03, 0]]);
      else if (what === "creak") {
        for (let i = 0; i < 2; i++) utter(now + i * 0.34, 0.22, [[0, 640 + 90 * i], [0.22, 730 + 60 * i]], [[0, 0], [0.05, 0.2 * s], [0.22, 0]], "ee", "ee", 0.05, 31);
      }
    },
    dispose(): void {
      gone = true;
      rainSource?.stop();
      calling?.stop();
      out.disconnect();
    },
  };
};
