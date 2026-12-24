import { IS_TOUCH } from "../shared/device";
import { smooth } from "../shared/math";
import { bring, RAIN } from "./fetched";
import type { Recordings } from "./island-recordings";

export interface IslandMix {
  /** How near you are to being there: silent up in the clouds, 1 once you have landed. */
  near: number;
  /** The time of day, 0 to 24. */
  hour: number;
  /** How far you lean in, 0 to 1. It is quiet until you do. */
  lean: number;
  /** Your head, left to right, about -1 to 1. */
  side: number;
  /** The same gust that is bending the palms, 0 to 1. */
  gust: number;
  /** A hand moving through the water, 0 to 1, and where it is from left to right. */
  stir: number;
  stirAt: number;
  /** The camp fire and the falls: how loud from here, 0 to about 1, and on which side. */
  fire: number;
  fireAt: number;
  falls: number;
  fallsAt: number;
  /** How hard it is raining, 0 to 1. */
  rain: number;
}

const between = (hour: number, from: number, full: number, fade: number, gone: number): number =>
  smooth(from, full, hour) * (1 - smooth(fade, gone, hour));

/** Who is singing at this hour. */
const chorus = (hour: number) => ({
  crickets: Math.max(smooth(18.1, 20, hour), 1 - smooth(4.6, 6.2, hour)),
  cicadas: Math.max(between(hour, 10.5, 12.5, 15.5, 17), 0.75 * between(hour, 17.3, 18.1, 18.6, 19.2)),
  /** Loudest at first light, never quite silent by day, and again before the sun goes. */
  birds: Math.max(between(hour, 5.3, 6.2, 8.5, 11), 0.62 * between(hour, 7, 9, 18.4, 19.1), 0.85 * between(hour, 15.5, 17.3, 18.5, 19.1)),
  /** Lagos, over the water. It carries best once the wind drops. */
  city: Math.max(smooth(17, 20, hour), 1 - smooth(4, 7.5, hour)) * 0.75 + 0.25,
});

/** Seconds for the real sea and birds to take over from the generated ones. */
const HANDOVER = 3;
/** How loud each recording plays. */
const [SEA, FALLS, BIRDS] = [0.18, 0.22, 0.4];

/**
 * The island: small waves, wind in the palms, whatever sings at that hour, and a far-off city.
 * The sea, the falls and the birds are recordings once those arrive. Everything else is generated.
 */
export const createIslandEngine = (context: BaseAudioContext, recordings?: Recordings) => {
  const seconds = 5;
  const buffer = context.createBuffer(2, context.sampleRate * seconds, context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const loud = IS_TOUCH ? 1.5 : 1;
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.ratio.value = 10;
  limiter.connect(context.destination);
  const master = context.createGain();
  master.gain.value = 0;
  master.connect(limiter);
  /** Leaning in opens this up. What you touch is always clear. */
  const hood = context.createBiquadFilter();
  hood.type = "lowpass";
  hood.frequency.value = 6500;
  hood.connect(master);
  /** Birds are never muffled. */
  const trees = context.createGain();
  trees.connect(master);

  const sources: AudioScheduledSourceNode[] = [];
  const panned = (to: AudioNode, at = 0): StereoPannerNode => {
    const pan = context.createStereoPanner();
    pan.pan.value = at;
    pan.connect(to);
    return pan;
  };
  const layer = (type: BiquadFilterType, frequency: number, q: number, speed: number, to: AudioNode, at = 0) => {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = speed;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const level = context.createGain();
    level.gain.value = 0;
    const pan = panned(to, at);
    source.connect(filter).connect(level).connect(pan);
    source.start(0, Math.random() * seconds);
    sources.push(source);
    return { source, filter, level: level.gain, pan: pan.pan };
  };

  const deep = layer("lowpass", 380, 0.4, 0.6, hood);
  // Three stretches of beach, each with waves of its own.
  const shores = [-0.7, 0.1, 0.75].map((at, i) => ({
    at, wash: layer("bandpass", 620 + 90 * i, 0.5, 0.8 + 0.07 * i, hood, at), fizz: layer("highpass", 3000, 0.4, 1 + 0.05 * i, hood, at), pace: 0.112 + 0.017 * i, off: i * 0.37,
  }));
  const palms = [-0.55, 0.45].map((at, i) => layer("bandpass", 3100 + 900 * i, 0.8, 1, hood, at));
  const cicadas = [-0.8, 0.5].map((at, i) => layer("bandpass", 5200 + 700 * i, 9, 1, hood, at));
  // Laptop speakers have nothing below 100 Hz, so the hum sits above it.
  const city = layer("bandpass", 210, 1.1, 0.4, hood, 0.6);
  const stirred = layer("bandpass", 700, 0.7, 0.9, master);
  const flames = layer("bandpass", 480, 0.5, 0.7, hood);
  const pour = layer("bandpass", 900, 0.35, 1.1, hood);
  const spatter = layer("highpass", 2600, 0.4, 1, hood);

  const crickets = [[4150, -0.6, 0.62], [4560, 0.35, 0.47], [3780, 0.85, 1.13]].map(([pitch, at, every]) => {
    const osc = context.createOscillator();
    osc.frequency.value = pitch!;
    const level = context.createGain();
    level.gain.value = 0;
    osc.connect(level).connect(panned(hood, at!));
    osc.start();
    sources.push(osc);
    return { level: level.gain, every: every!, next: 0 };
  });

  /** A note that slides from one pitch to another and dies away. */
  const note = (at: number, from: number, to: number, length: number, level: number, side: number, out: AudioNode = master, type: OscillatorType = "sine"): void => {
    const osc = context.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level * loud, at + Math.min(0.006, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    const pan = panned(out, side);
    osc.connect(gain).connect(pan);
    osc.onended = () => pan.disconnect();
    osc.start(at);
    osc.stop(at + length + 0.02);
  };
  /** A burst of noise, for splashes and knocks. */
  const burst = (at: number, type: BiquadFilterType, frequency: number, q: number, length: number, level: number, side: number): void => {
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(frequency, at);
    filter.frequency.exponentialRampToValueAtTime(frequency * 0.6, at + length);
    filter.Q.value = q;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level * loud, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    const pan = panned(master, side);
    source.connect(filter).connect(gain).connect(pan);
    source.onended = () => pan.disconnect();
    source.start(at, Math.random() * (seconds - 1));
    source.stop(at + length + 0.02);
  };
  /** A bubble closing: what makes water sound like water. */
  const drip = (at: number, level: number, side: number, out: AudioNode = master): void => {
    const pitch = 420 + 900 * Math.random() * Math.random();
    note(at, pitch, pitch * (1.5 + 0.6 * Math.random()), 0.05 + 0.06 * Math.random(), level, side, out);
  };

  /** The recordings, once they are playing, and how far they have taken over. */
  let real: { sea: { level: AudioParam; pan: AudioParam; at: number }[]; falls: { level: AudioParam; pan: AudioParam }; birds: AudioParam[] } | null = null;
  let taken = 0;
  let asked = false;
  let done = false;
  let gone = false;
  const bringIn = async (): Promise<void> => {
    asked = true;
    const loops = await recordings?.open(context);
    if (!loops || gone) return;
    const track = (name: Parameters<typeof loops.play>[0], from: number, speed: number, to: AudioNode, at: number) => {
      const level = context.createGain();
      level.gain.value = 0;
      const pan = panned(to, at);
      sources.push(loops.play(name, from, speed, level));
      level.connect(pan);
      return { level: level.gain, pan: pan.pan, at };
    };
    // The same beach heard twice, far apart in time and at different speeds, so waves come in along the whole shore and never repeat.
    const start = Math.random();
    real = {
      sea: [track("waves", start, 1, hood, -0.4), track("waves", start + 0.45, 0.93, hood, 0.45)],
      falls: track("falls", start, 1, hood, 0),
      birds: [track("birds", start, 1, trees, -0.3), track("birds", start + 0.4, 1.05, trees, 0.5)].map(({ level }) => level),
    };
  };
  /** What the recordings replace. Stopped once nobody can hear it, to save the work. */
  const standIns = [deep, pour, spatter, ...shores.flatMap(({ wash, fizz }) => [wash, fizz])];

  /** Rain on leaves and open water: softer than on the tin, and all around. */
  const wet = context.createGain();
  wet.gain.value = 0;
  const leaves = context.createBiquadFilter();
  leaves.type = "lowpass";
  leaves.frequency.value = 5200;
  const thin = context.createBiquadFilter();
  thin.type = "highpass";
  thin.frequency.value = 420;
  wet.connect(thin).connect(leaves).connect(hood);
  let shower: AudioBufferSourceNode | null = null;
  let fetching = false;
  const bringRain = async (): Promise<void> => {
    fetching = true;
    try {
      const recorded = await context.decodeAudioData((await bring(RAIN.path)).slice(0));
      if (gone) return;
      shower = context.createBufferSource();
      shower.buffer = recorded;
      shower.loop = true;
      shower.loopStart = RAIN.lead;
      shower.loopEnd = RAIN.lead + RAIN.seconds;
      shower.playbackRate.value = 0.94;
      shower.connect(wet);
      shower.start(0, RAIN.lead + Math.random() * RAIN.seconds);
    } catch {
      // It falls without a sound.
    }
    fetching = false;
  };
  const endRain = (): void => {
    shower?.stop();
    shower?.disconnect();
    shower = null;
  };

  let time = Math.random() * 100;
  let dripIn = 0;
  let crackIn = 0;
  let lapIn = 1;
  /** Four birds that live here, each with a voice, a place and songs of its own. When each next sings. */
  const singers = [
    { pitch: 3400, at: -0.55, next: 0, song: "chatter" }, { pitch: 2700, at: 0.4, next: 1.5, song: "whistle" },
    { pitch: 4100, at: 0.75, next: 3, song: "trill" }, { pitch: 3000, at: -0.15, next: 5, song: "whistle" },
  ];
  const sing = ({ pitch, at, song }: (typeof singers)[number], from: number, level: number): number => {
    const own = pitch * (0.96 + 0.08 * Math.random());
    let t = from;
    if (song === "chatter") {
      // Weavers: quick, uneven chips, ending in a wheeze.
      const count = 4 + Math.floor(Math.random() * 6);
      for (let i = 0; i < count; i++) {
        const p = own * (0.86 + 0.32 * Math.random());
        note(t, p * 1.25, p * 0.82, 0.045 + 0.02 * Math.random(), level * (0.6 + 0.4 * Math.random()), at, trees);
        t += 0.075 + 0.05 * Math.random();
      }
      if (Math.random() < 0.4) for (let i = 0; i < 7; i++, t += 0.022) note(t, own * (0.95 - 0.03 * i), own * 0.72, 0.022, level * 0.6, at, trees, "triangle");
    } else if (song === "trill") {
      const count = 9 + Math.floor(Math.random() * 10);
      for (let i = 0; i < count; i++, t += 0.052) note(t, own * (i % 2 ? 1.10 : 1), own * (i % 2 ? 0.98 : 1.12), 0.045, level * 0.65 * Math.sin(((i + 1) / (count + 1)) * Math.PI) ** 0.5, at, trees);
    } else {
      // A clear phrase: two or three notes that go somewhere.
      const tune = [[1, 1.12, 0.84], [0.84, 1.12, 1], [1, 1, 1.26], [1.12, 0.94, 0.75]][Math.floor(Math.random() * 4)]!;
      for (const step of tune) {
        note(t, own * step * 0.94, own * step * 1.05, 0.13, level * 0.9, at, trees);
        t += 0.17 + 0.03 * Math.random();
      }
    }
    return t;
  };

  return {
    update(dt: number, { near, hour, lean, side, gust, stir, stirAt, fire, fireAt, falls, fallsAt, rain }: IslandMix): void {
      time += dt;
      const now = context.currentTime;
      const to = (param: AudioParam, value: number, tau = 0.25): void => {
        param.setTargetAtTime(value, now, tau);
      };
      const sings = chorus(hour);
      // Everything that sings sits it out.
      const quiet = 1 - 0.85 * rain;
      sings.birds *= quiet;
      sings.cicadas *= quiet;
      sings.crickets *= quiet;
      if (rain > 0 && !shower && !fetching) void bringRain();
      if (rain === 0 && shower) endRain();
      to(wet.gain, rain * rain * 0.085, 0.4);
      const open = 0.62 + 0.38 * lean;
      if (!asked && recordings) void bringIn();
      if (real && taken < 1) {
        taken = Math.min(taken + dt / HANDOVER, 1);
        if (taken === 1) for (const { source } of standIns) source.stop(now + 1.5);
      }
      /** The stand-ins were turned right down last time round. */
      const replaced = done;
      done = taken === 1;
      const made = Math.cos((taken * Math.PI) / 2);
      if (real) {
        const played = Math.sin((taken * Math.PI) / 2);
        for (const { level, pan, at } of real.sea) {
          to(level, SEA * open * played);
          to(pan, Math.max(-1, Math.min(1, at - side * 0.35)));
        }
        to(real.falls.level, FALLS * falls * played);
        to(real.falls.pan, fallsAt * 0.7);
        real.birds.forEach((level, i) => to(level, BIRDS * (i ? 0.5 : 1) * sings.birds ** 0.7 * open * played, 0.6));
      }
      to(master.gain, near * loud, 0.15);
      to(hood.frequency, 6500 + 6500 * lean);
      if (!replaced) to(deep.level, 0.012 * open * made);
      if (!replaced) for (const { at, wash, fizz, pace, off } of shores) {
        // It gathers, breaks, and slides back slower than it came.
        const phase = (time * pace + off + 0.09 * Math.sin(time * 0.19 + off * 9)) % 1;
        const swell = phase < 0.3 ? smooth(0, 0.3, phase) : Math.pow(1 - (phase - 0.3) / 0.7, 1.7);
        const back = phase < 0.24 ? 0 : Math.exp(-(phase - 0.24) * 6) * smooth(0.24, 0.32, phase);
        to(wash.level, (0.010 + 0.092 * swell) * open * made, 0.12);
        // Bright as it breaks: it is the hiss that says water, not the rumble.
        to(wash.filter.frequency, 620 + 900 * swell, 0.12);
        to(fizz.level, (0.003 + 0.046 * back) * open * made, 0.1);
        to(wash.pan, Math.max(-1, Math.min(1, at - side * 0.35)));
        to(fizz.pan, Math.max(-1, Math.min(1, at - side * 0.35)));
      }
      palms.forEach((palm, i) => to(palm.level, (0.002 + 0.013 * gust * gust * (0.8 + 0.2 * Math.sin(time * (2.3 + i) + i))) * open));
      cicadas.forEach((cicada, i) => {
        // They start up together, swell and stop.
        const surge = Math.pow(0.5 + 0.5 * Math.sin(time * (0.21 + 0.05 * i) + i * 2), 1.5);
        to(cicada.level, sings.cicadas * (0.006 + 0.030 * surge) * (0.75 + 0.25 * Math.sin(time * 23 + i)) * open, 0.03);
      });
      to(city.level, 0.008 * sings.city * open * (0.85 + 0.15 * Math.sin(time * 0.31)), 0.6);

      for (const cricket of crickets) {
        if (sings.crickets < 0.02 || near < 0.1) continue;
        if (cricket.next > now + 0.12) continue;
        // Three quick strokes of the wing, then a rest.
        let at = Math.max(cricket.next, now + 0.02);
        const level = 0.027 * sings.crickets * open * (0.7 + 0.3 * Math.random());
        for (let i = 0; i < 3; i++, at += 0.036) {
          cricket.level.setValueAtTime(0, at);
          cricket.level.linearRampToValueAtTime(level, at + 0.010);
          cricket.level.linearRampToValueAtTime(0, at + 0.027);
        }
        cricket.next = at + cricket.every * (0.85 + 0.3 * Math.random()) + (Math.random() < 0.05 ? 2.5 : 0);
      }
      if (sings.birds > 0.02 && near > 0.5 && taken < 0.5) {
        for (const singer of singers) {
          if (now < singer.next) continue;
          const end = sing(singer, now + 0.04, 0.052 * sings.birds ** 0.5 * (0.6 + 0.4 * Math.random()) * open);
          singer.next = end + (1.6 + 5.5 * Math.random()) / sings.birds ** 0.7;
        }
      }
      // Small water under the jetty and round the rocks, between the waves.
      lapIn -= dt;
      if (lapIn < 0 && near > 0.5 && taken < 0.5) {
        const where = Math.random() * 1.6 - 0.8;
        const count = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) drip(now + 0.02 + i * (0.07 + 0.09 * Math.random()), (0.012 + 0.016 * Math.random()) * open, where, hood);
        lapIn = 0.35 + 1.5 * Math.random();
      }
      to(flames.level, 0.016 * fire * (0.8 + 0.2 * Math.sin(time * 7)));
      to(flames.pan, fireAt);
      crackIn -= dt * fire;
      if (fire > 0.05 && crackIn < 0) {
        burst(now, "highpass", 1500 + 2500 * Math.random(), 0.8, 0.012 + 0.02 * Math.random(), (0.05 + 0.13 * Math.random() ** 3) * Math.min(fire, 1), fireAt);
        crackIn = Math.random() < 0.3 ? 0.03 : 0.1 + 0.55 * Math.random();
      }
      if (!replaced) {
        to(pour.level, 0.085 * falls * made * (0.92 + 0.08 * Math.sin(time * 5.1)));
        to(spatter.level, 0.034 * falls * made);
        to(pour.pan, fallsAt * 0.7);
        to(spatter.pan, fallsAt * 0.7);
      }

      to(stirred.level, 0.16 * stir, 0.06);
      to(stirred.filter.frequency, 420 + 900 * stir, 0.06);
      to(stirred.pan, stirAt, 0.05);
      dripIn -= dt * stir;
      if (stir > 0.05 && dripIn < 0) {
        drip(now, 0.05 + 0.05 * Math.random(), stirAt);
        dripIn = 0.03 + 0.08 * Math.random();
      }
    },
    splash(side: number, strength = 1): void {
      const now = context.currentTime;
      burst(now, "bandpass", 1300, 0.6, 0.28, 0.16 * strength, side);
      for (let i = 0; i < 6; i++) drip(now + 0.03 + 0.4 * Math.random() ** 1.5, 0.09 * strength * (1 - i * 0.1), side);
    },
    /** A palm against the side of a wooden boat. */
    thump(side: number, strength = 1): void {
      const now = context.currentTime;
      note(now, 172, 118, 0.34, 0.34 * strength, side);
      note(now, 311, 268, 0.17, 0.17 * strength, side, master, "triangle");
      burst(now, "lowpass", 900, 0.7, 0.07, 0.3 * strength, side);
      drip(now + 0.16, 0.06 * strength, side);
      drip(now + 0.27, 0.05 * strength, side);
    },
    /** The rope pulling tight. */
    creak(side: number, strength = 1): void {
      const now = context.currentTime;
      for (let i = 0; i < 5; i++) note(now + i * 0.045 + 0.02 * Math.random(), 205 + 16 * i, 190 + 14 * i, 0.05, 0.05 * strength, side, master, "sawtooth");
    },
    /** Two knuckles on a small pane of glass. */
    knock(side: number): void {
      const now = context.currentTime;
      for (const [i, wait] of [0, 0.15].entries()) {
        note(now + wait, 1480 - 40 * i, 1390, 0.09, 0.11, side);
        note(now + wait, 3350, 3200, 0.045, 0.05, side);
        burst(now + wait, "bandpass", 620, 2.5, 0.06, 0.4, side);
      }
    },
    /** Wings going up, and a few cross words. */
    flutter(side: number, count: number, strength = 1): void {
      const now = context.currentTime;
      for (let b = 0; b < Math.min(count, 5); b++) {
        const from = now + b * 0.05 + 0.04 * Math.random();
        for (let i = 0; i < 9; i++) burst(from + i * (0.062 + 0.006 * b), "bandpass", 850 + 500 * Math.random(), 0.8, 0.05, 0.10 * strength * (1 - i / 10), side * (1 + 0.04 * i));
      }
      for (let i = 0; i < Math.min(2 + count, 7); i++) {
        const pitch = 3300 + 1400 * Math.random();
        note(now + 0.05 + 0.5 * Math.random(), pitch, pitch * 0.74, 0.06, 0.045 * strength, side + 0.3 * (Math.random() - 0.5), trees);
      }
    },
    /** Palm leaves shaken. */
    rustle(side: number, strength = 1): void {
      const now = context.currentTime;
      for (let i = 0; i < 8; i++) burst(now + i * 0.075 + 0.03 * Math.random(), "bandpass", 3000 + 2600 * Math.random(), 0.6, 0.12, 0.10 * strength * (1 - i / 9), side);
    },
    /** Dry cane creaking as a lid comes off, and the small knock as it is put down. */
    lid(side: number, strength = 1): void {
      const now = context.currentTime;
      for (let i = 0; i < 11; i++) burst(now + i * 0.03 + 0.02 * Math.random(), "bandpass", 1700 + 1500 * Math.random(), 5, 0.02, 0.20 * strength * (1 - i / 14), side);
      note(now + 0.66, 330, 210, 0.07, 0.09 * strength, side, master, "triangle");
      burst(now + 0.66, "bandpass", 900, 1.2, 0.06, 0.24 * strength, side);
    },
    /** Seeds jumping in the cups of a wooden board, then settling. */
    seeds(side: number, strength = 1): void {
      const now = context.currentTime;
      note(now, 240, 170, 0.10, 0.12 * strength, side, master, "triangle");
      for (let i = 0; i < 26; i++) {
        const t = now + 0.02 + 1.0 * (i / 26) ** 1.5 + 0.02 * Math.random();
        const pitch = 1500 + 1300 * Math.random();
        note(t, pitch, pitch * 0.86, 0.028, 0.050 * strength * (1 - i / 30), side + 0.12 * (Math.random() - 0.5), master, "triangle");
        burst(t, "bandpass", 3100 + 1500 * Math.random(), 4, 0.012, 0.13 * strength * (1 - i / 30), side);
      }
    },
    /** A coconut on sand. */
    thud(side: number, strength = 1): void {
      const now = context.currentTime;
      note(now, 190, 96, 0.16, 0.34 * strength, side);
      burst(now, "lowpass", 700, 0.6, 0.09, 0.30 * strength, side);
    },
    /** Many small hard feet. */
    skitter(side: number, strength = 1): void {
      const now = context.currentTime;
      for (let i = 0; i < 16; i++) burst(now + i * 0.034 + 0.012 * Math.random(), "bandpass", 3600 + 1800 * Math.random(), 3, 0.012, 0.17 * strength * (1 - i / 18), side);
    },
    /** Dolphins talking, just before you see them. */
    whistle(side: number, strength = 1): void {
      const now = context.currentTime;
      for (let i = 0; i < 2; i++) {
        const t = now + i * 0.24;
        note(t, 5200 + 700 * i, 8200, 0.13, 0.030 * strength, side, trees);
        note(t + 0.12, 8200, 6100, 0.11, 0.024 * strength, side, trees);
      }
      for (let i = 0; i < 9; i++) burst(now + 0.46 + i * 0.026, "highpass", 5000, 1, 0.006, 0.05 * strength, side);
    },
    /** One comes up with a breath, or goes back in. */
    breach(side: number, strength: number, leaving: boolean): void {
      const now = context.currentTime;
      if (leaving) burst(now + 0.08, "bandpass", 1900, 0.7, 0.24, 0.16 * strength, side);
      burst(now, "bandpass", leaving ? 1500 : 850, 0.5, leaving ? 0.3 : 0.6, (leaving ? 0.12 : 0.22) * strength, side);
      if (!leaving) for (let i = 0; i < 7; i++) drip(now + 0.1 + 0.6 * Math.random(), 0.06 * strength, side);
    },
    /** The camp fire catching, or going out with a hiss. */
    fire(side: number, lit: boolean): void {
      const now = context.currentTime;
      if (lit) {
        burst(now, "bandpass", 520, 0.6, 0.5, 0.26, side);
        for (let i = 0; i < 6; i++) burst(now + 0.1 + 0.6 * Math.random(), "highpass", 2500, 0.8, 0.02, 0.12, side);
      } else burst(now, "highpass", 3200, 0.5, 0.7, 0.10, side);
    },
    click(side: number): void {
      const now = context.currentTime;
      note(now, 2300, 1900, 0.03, 0.09, side, master, "triangle");
      burst(now, "bandpass", 2600, 2, 0.02, 0.2, side);
    },
    /** A shooting star makes no sound. This is what it feels like. */
    shimmer(side: number): void {
      const now = context.currentTime;
      [2637, 2093, 1760, 1319].forEach((pitch, i) => note(now + i * 0.085, pitch, pitch * 0.998, 0.9 - 0.1 * i, 0.022, side * (1 - i * 0.2)));
    },
    /** Under the sea none of it carries, however suddenly you went. The next update brings it back. */
    hush(): void {
      master.gain.setTargetAtTime(0, context.currentTime, 0.08);
    },
    dispose(): void {
      gone = true;
      for (const source of sources) source.stop();
      endRain();
      limiter.disconnect();
    },
  };
};
