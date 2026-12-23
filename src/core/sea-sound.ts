import { IS_TOUCH } from "../shared/device";
import { clamp, lerp, smooth } from "../shared/math";

export interface SeaMix {
  /** How far under you are, 0 to 1. */
  under: number;
  /** Bubbles rushing past, as you break through. */
  rush: number;
  /** A hand moving through the water. */
  stir: number;
  side: number;
  /** The whale's great body going by: 0 far off, 1 right behind the glass. */
  whale: number;
  whaleSide: number;
}

/** Where a sound comes from: left to right, -1 to 1, and 0 at the glass to 1 far off in the blue. */
export interface From {
  side: number;
  far: number;
}

/** Notes that sit well together, however they fall. The water moves slowly from one set to the next. */
const CHORDS = [
  [220, 246.9, 293.7, 329.6, 370, 440, 493.9, 587.3],
  [196, 246.9, 293.7, 370, 392, 440, 493.9, 587.3],
  [185, 246.9, 277.2, 329.6, 370, 440, 493.9, 554.4],
  [220, 246.9, 293.7, 329.6, 392, 440, 493.9, 659.3],
];
const CHORD_SECONDS = 47;

/** What a humpback says, as pitches in hertz: it repeats itself, never quite the same way twice. */
const PHRASES: Array<Array<{ line: number[]; long: number; rest: number; rough: number }>> = [
  [
    { line: [196, 185, 208, 262, 311, 294, 247], long: 2.7, rest: 0.7, rough: 0.12 },
    { line: [392, 466, 523, 494, 415, 349], long: 1.7, rest: 0.9, rough: 0 },
    { line: [175, 165, 156, 147, 139, 131], long: 2.4, rest: 0.5, rough: 0.5 },
  ],
  [
    { line: [147, 156, 175, 220, 294, 415, 440], long: 2.3, rest: 0.6, rough: 0.25 },
    { line: [147, 156, 185, 233, 330, 494, 523], long: 2.1, rest: 1.0, rough: 0.15 },
    { line: [330, 311, 262, 208, 175, 165], long: 3.0, rest: 0.5, rough: 0.1 },
  ],
  [
    { line: [262, 294, 349, 330, 262, 233], long: 2.0, rest: 0.5, rough: 0 },
    { line: [139, 131, 139, 147, 139, 123], long: 1.6, rest: 0.4, rough: 0.7 },
    { line: [233, 277, 349, 466, 554, 523, 415], long: 2.6, rest: 0.6, rough: 0.05 },
  ],
];

const [BED, SWELL] = [0.055, 0.085];
/** How loud the whale is, far off and beside you. */
const [SONG, VOICE] = [0.16, 0.12];

/** Noise that goes round without a seam: its end runs on into its own beginning. */
const noiseLoop = (context: BaseAudioContext, seconds: number, softness: number): AudioBuffer => {
  const rate = context.sampleRate;
  const [length, lap] = [Math.floor(rate * seconds), Math.floor(rate / 2)];
  const buffer = context.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel++) {
    const raw = new Float32Array(length + lap);
    let soft = 0;
    const gain = Math.sqrt((1 + softness) / (1 - softness)) * 0.4;
    for (let i = 0; i < raw.length; i++) {
      soft = soft * softness + (Math.random() * 2 - 1) * (1 - softness);
      raw[i] = soft * gain;
    }
    const data = buffer.getChannelData(channel);
    data.set(raw.subarray(0, length));
    for (let i = 0; i < lap; i++) data[i] = raw[i]! * Math.sqrt(i / lap) + raw[length + i]! * Math.sqrt(1 - i / lap);
  }
  return buffer;
};

/** The size of the sea: what comes back to you from the surface, the drop and the far blue. */
const spaceAround = (context: BaseAudioContext, seconds: number): AudioBuffer => {
  const rate = context.sampleRate;
  const length = Math.floor(rate * seconds);
  const buffer = context.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let soft = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Water takes the high sounds first.
      soft += ((Math.random() * 2 - 1) - soft) * (0.02 + 0.42 * Math.exp(-t * 7));
      data[i] = soft * Math.exp(-t * 5.2) * Math.min(i / (rate * 0.018), 1);
    }
  }
  return buffer;
};

/** Under water: a quiet deep, the waves overhead, and a voice for everything that moves. */
export const createSeaEngine = (context: BaseAudioContext) => {
  const noise = noiseLoop(context, 7, 0.9);

  const loud = IS_TOUCH ? 1.6 : 1;
  const out = context.createDynamicsCompressor();
  out.threshold.value = -14;
  out.knee.value = 12;
  out.ratio.value = 8;
  out.attack.value = 0.004;
  out.release.value = 0.3;
  out.connect(context.destination);
  const all = context.createGain();
  all.gain.value = 0;
  all.connect(out);
  // Everything down here comes from all round.
  const space = context.createConvolver();
  space.buffer = spaceAround(context, IS_TOUCH ? 1.8 : 3.4);
  const wet = context.createGain();
  wet.gain.value = 1.3;
  space.connect(wet).connect(all);

  const sources: AudioScheduledSourceNode[] = [];
  const layer = (buffer: AudioBuffer, type: BiquadFilterType, frequency: number, q: number, speed: number, to: AudioNode) => {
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
    const pan = context.createStereoPanner();
    source.connect(filter).connect(level).connect(pan).connect(to);
    source.start(0, Math.random() * buffer.duration);
    sources.push(source);
    return { filter: filter.frequency, level: level.gain, pan: pan.pan };
  };
  const deep = layer(noise, "bandpass", 190, 0.4, 0.8, all);
  // The surface overhead: each wave as it passes over, dulled by the water.
  const waves = [-0.6, 0.55].map((at, i) => ({ at, pace: 0.105 + 0.027 * i, off: i * 0.43, wash: layer(noise, "bandpass", 420, 0.6, 0.9 + 0.12 * i, all) }));
  const hand = layer(noise, "bandpass", 520, 0.9, 1, all);
  const rushing = layer(noise, "lowpass", 900, 0.5, 1.4, out);
  const body = layer(noise, "bandpass", 150, 0.7, 0.7, all);
  for (const { at, wash } of waves) wash.pan.value = at;

  /** Full and a little hollow, for the whale. */
  const throat = context.createPeriodicWave(new Float32Array(10), new Float32Array([0, 1, 0.62, 0.45, 0.30, 0.22, 0.12, 0.09, 0.05, 0.03]));
  const between = (a: number, b: number): number => lerp(a, b, Math.random());
  let time = Math.random() * 100;
  let bubbleIn = 1;
  let phrase = Math.floor(Math.random() * PHRASES.length);
  let deepest = 0;
  let broke = false;

  /** A way in for one sound. The further off, the duller, the fainter, and the more the sea round it is heard. */
  const place = ({ side, far }: From, echo = 1): { into: AudioNode; done(): void } => {
    const dull = context.createBiquadFilter();
    dull.type = "lowpass";
    dull.frequency.value = 9000 * Math.exp(-2.4 * far);
    const near = context.createGain();
    near.gain.value = 1 / (1 + 1.6 * far);
    const pan = context.createStereoPanner();
    pan.pan.value = clamp(side, -1, 1) * (1 - 0.35 * far);
    const send = context.createGain();
    send.gain.value = echo * (0.30 + 0.45 * far);
    dull.connect(near).connect(pan).connect(all);
    dull.connect(send).connect(space);
    return {
      into: dull,
      done() {
        pan.disconnect();
        send.disconnect();
      },
    };
  };
  /** Swells to `level`, then dies away. */
  const shape = (param: AudioParam, at: number, rise: number, level: number, long: number): void => {
    param.setValueAtTime(0, at);
    param.linearRampToValueAtTime(level, at + rise);
    param.setTargetAtTime(0, at + rise, (long - rise) / 5);
  };
  const tone = (at: number, from: number, to: number, rise: number, long: number, level: number, into: AudioNode, type: OscillatorType = "sine"): AudioScheduledSourceNode => {
    const osc = context.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + long);
    const gain = context.createGain();
    shape(gain.gain, at, rise, level, long);
    osc.connect(gain).connect(into);
    osc.start(at);
    osc.stop(at + long + 0.05);
    return osc;
  };
  const breath = (at: number, from: number, to: number, q: number, rise: number, long: number, level: number, into: AudioNode): AudioScheduledSourceNode => {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.playbackRate.value = 1.3;
    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + long);
    const gain = context.createGain();
    shape(gain.gain, at, rise, level, long);
    source.connect(filter).connect(gain).connect(into);
    source.start(at, Math.random() * 5);
    source.stop(at + long + 0.05);
    return source;
  };
  /** Lets go of a place once its last sound is over. */
  const after = (last: AudioScheduledSourceNode, spot: { done(): void }): void => {
    last.onended = () => spot.done();
  };
  /** A bubble rings like a tiny bell, rising as it nears the surface. Small ones are higher and shorter. */
  const bubble = (at: number, size: number, level: number, into: AudioNode): AudioScheduledSourceNode => {
    const pitch = lerp(1900, 330, size) * between(0.85, 1.15);
    return tone(at, pitch, pitch * between(1.12, 1.45), 0.003, lerp(0.05, 0.19, size), level, into);
  };
  const bubbles = (at: number, many: number, over: number, level: number, from: From): void => {
    const spot = place(from, 0.7);
    let [last, latest] = [null as AudioScheduledSourceNode | null, 0];
    for (let i = 0; i < many; i++) {
      const late = over * (i / many) ** 1.4 * between(0.85, 1.15);
      const one = bubble(at + late, Math.random() ** 1.6 * (1 - 0.5 * (i / many)), level * between(0.35, 1), spot.into);
      if (late >= latest) [last, latest] = [one, late + 0.2];
    }
    if (last) after(last, spot);
  };

  const cry = (at: number, long: number, level: number, line: number[], rough: number, from: From): void => {
    const spot = place(from, 2.2);
    const curve = new Float32Array(line);
    const voice = context.createOscillator();
    voice.setPeriodicWave(throat);
    voice.frequency.setValueCurveAtTime(curve, at, long);
    const waver = context.createOscillator();
    waver.frequency.value = between(4.4, 5.6);
    const depth = context.createGain();
    depth.gain.setValueAtTime(0, at);
    depth.gain.linearRampToValueAtTime(line[0]! * 0.016, at + long * 0.7);
    waver.connect(depth).connect(voice.frequency);
    // A growl is the same voice, shaken quickly.
    const growl = context.createOscillator();
    growl.frequency.value = between(27, 34);
    const grit = context.createGain();
    grit.gain.value = rough * 0.5;
    const whole = context.createGain();
    whole.gain.value = 1 - rough * 0.4;
    growl.connect(grit).connect(whole.gain);
    // The hollows of its head, opening as the cry goes up.
    const swell = context.createGain();
    shapeCry(swell.gain, at, long, level);
    for (const [times, q, share] of [[1.1, 0.9, 1], [2.9, 3.5, 0.75], [5.2, 5, 0.35]] as const) {
      const hollow = context.createBiquadFilter();
      hollow.type = "bandpass";
      hollow.Q.value = q;
      hollow.frequency.setValueCurveAtTime(curve.map((f) => 90 + f * times), at, long);
      const part = context.createGain();
      part.gain.value = share;
      voice.connect(hollow).connect(part).connect(whole);
    }
    whole.connect(swell).connect(spot.into);
    breath(at, line[0]! * 3, line[line.length - 1]! * 3, 1.2, long * 0.3, long, level * 0.16, spot.into);
    for (const node of [voice, waver, growl]) {
      node.start(at);
      node.stop(at + long + 0.05);
    }
    after(voice, spot);
  };
  const shapeCry = (param: AudioParam, at: number, long: number, level: number): void => {
    param.setValueAtTime(0, at);
    param.linearRampToValueAtTime(level * 0.7, at + long * 0.12);
    param.linearRampToValueAtTime(level, at + long * 0.5);
    param.linearRampToValueAtTime(level * 0.55, at + long * 0.8);
    param.linearRampToValueAtTime(0, at + long);
  };

  return {
    update(dt: number, { under, rush, stir, side, whale, whaleSide }: SeaMix): void {
      time += dt;
      const now = context.currentTime;
      const to = (param: AudioParam, value: number, tau = 0.12): void => void param.setTargetAtTime(value, now, tau);
      to(all.gain, under * loud);
      // The deep breathes, very slowly, and makes room for the whale.
      to(deep.level, BED * (0.8 + 0.2 * Math.sin(time * 0.21)) * (1 - 0.3 * whale));
      for (const { wash, pace, off } of waves) {
        const turn = (time * pace + off) % 1;
        const size = 0.55 + 0.45 * Math.sin(time * 0.071 + off * 9);
        const over = smooth(0, 0.32, turn) * (1 - smooth(0.36, 0.95, turn));
        to(wash.level, SWELL * size * over, 0.2);
        to(wash.filter, 260 + 420 * over * size, 0.2);
      }
      to(hand.level, 0.55 * stir);
      to(hand.filter, 340 + 520 * stir);
      to(hand.pan, side);
      to(rushing.level, rush * rush * 0.55 * loud, 0.05);
      to(rushing.filter, 300 + 2100 * rush, 0.05);
      // So much water moved aside. Small speakers have nothing below 100 Hz, so it sits above that.
      to(body.level, 0.45 * whale * whale * (0.75 + 0.25 * Math.sin(time * 1.3)), 0.4);
      to(body.filter, 130 + 90 * whale, 0.4);
      to(body.pan, whaleSide * 0.6, 0.3);

      // Going through the surface: the slap and the weight of it, then everything closes over.
      deepest = under > deepest ? under : Math.max(under, deepest - dt * 0.5);
      if (rush > 0.45 && !broke) {
        broke = true;
        const down = under < 0.5 && deepest <= under + 0.01;
        const hit = context.createGain();
        hit.gain.value = loud;
        hit.connect(out);
        if (down) {
          tone(now, 170, 62, 0.012, 0.75, 0.42, hit);
          breath(now, 2600, 260, 0.5, 0.01, 0.8, 0.55, hit);
        } else {
          breath(now, 380, 3200, 0.5, 0.12, 0.7, 0.42, hit);
          for (let i = 0; i < 9; i++) bubble(now + 0.5 + 0.14 * i * between(0.8, 1.3), between(0, 0.35), 0.05 * (1 - i / 11), hit);
        }
        const last = tone(now + 2.2, 100, 100, 0.01, 0.02, 0, hit);
        last.onended = () => hit.disconnect();
      }
      if (rush < 0.05) broke = false;

      bubbleIn -= dt * (rush * 26 + stir * 6 + 0.07);
      if (bubbleIn < 0) {
        bubbleIn = 0.4 + Math.random();
        const fast = rush > 0.1;
        // One at a time as you go through, a little string of them when you stir.
        bubbles(now, fast ? 2 : 1 + Math.floor(Math.random() * 4), fast ? 0.05 : 0.35, 0.05 + 0.05 * rush, { side: fast ? between(-0.8, 0.8) : stir > 0.05 ? side : between(-0.8, 0.8), far: fast || stir > 0.05 ? 0 : between(0.2, 0.7) });
      }
    },
    /** A jellyfish answering, `late` seconds from now: a glass bowl under water. The big ones ring lower and longer. */
    note(from: From, strength: number, late = 0, which = Math.floor(Math.random() * 8), size = 0.4): void {
      const at = context.currentTime + late;
      const chord = CHORDS[Math.floor(time / CHORD_SECONDS) % CHORDS.length]!;
      const pitch = chord[which % chord.length]!;
      const spot = place(from, 1.5);
      const long = 3.2 + 2.2 * size;
      const level = 0.08 * strength;
      // Two that nearly agree, so that it shimmers.
      const last = tone(at, pitch * 0.9985, pitch * 0.9985, 0.022, long, level, spot.into);
      tone(at, pitch * 1.0022, pitch * 1.0022, 0.035, long * 0.9, level * 0.7, spot.into);
      tone(at, pitch / 2, pitch / 2, 0.09, long * 0.8, level * 0.75 * size, spot.into);
      tone(at, pitch * 2.004, pitch * 2.004, 0.012, long * 0.5, level * 0.26, spot.into);
      tone(at, pitch * 2.76, pitch * 2.755, 0.004, long * 0.22, level * 0.15, spot.into);
      tone(at, pitch * 5.4, pitch * 5.37, 0.002, long * 0.09, level * 0.07, spot.into);
      after(last, spot);
    },
    /** One squeeze of a bell, close enough to hear: a soft push of water. */
    pulse(from: From, size: number): void {
      const spot = place(from, 0.5);
      after(breath(context.currentTime, lerp(420, 230, size), lerp(230, 120, size), 1.1, 0.22, 1.1, 0.10 + 0.14 * size, spot.into), spot);
    },
    /** The octopus: a low curious bubble, suckers taking hold and letting go, a rush of ink. */
    octopus(what: "notice" | "hold" | "loose" | "fright" | "touch", from: From): void {
      const at = context.currentTime;
      const spot = place(from);
      if (what === "notice" || what === "touch") {
        // Something soft gathering itself up, then a question.
        breath(at, 240, 520, 1.6, 0.12, 0.5, 0.16, spot.into);
        const [first, second] = what === "notice" ? [[150, 236], [188, 335]] : [[262, 176], [218, 396]];
        for (const [i, [start, to]] of [first!, second!].entries()) {
          tone(at + 0.10 + i * 0.25, start!, to!, 0.03, 0.30, 0.20, spot.into);
          tone(at + 0.10 + i * 0.25, start! * 2.02, to! * 2.02, 0.03, 0.22, 0.05, spot.into);
        }
        after(tone(at + 1, 100, 100, 0.01, 0.02, 0, spot.into), spot);
      } else if (what === "hold" || what === "loose") {
        // One small wet kiss for each sucker, along the arm.
        for (let i = 0; i < 9; i++) {
          const late = i * between(0.032, 0.058);
          const pitch = what === "hold" ? 620 - i * 32 : 330 + i * 52;
          tone(at + late, pitch, what === "hold" ? pitch * 0.42 : pitch * 2.3, 0.002, 0.045, 0.10 * between(0.5, 1), spot.into);
          breath(at + late, 1500, what === "hold" ? 700 : 2600, 2.2, 0.002, 0.03, 0.22 * between(0.4, 1), spot.into);
        }
        after(tone(at + 0.8, 100, 100, 0.01, 0.02, 0, spot.into), spot);
      } else {
        // A jet of water, the thump of it leaving, and the cloud hanging there.
        tone(at, 215, 64, 0.008, 0.45, 0.36, spot.into);
        breath(at, 1900, 240, 0.7, 0.015, 0.75, 0.75, spot.into);
        const cloud = breath(at + 0.15, 420, 170, 0.8, 0.4, 2.8, 0.18, spot.into);
        after(cloud, spot);
        bubbles(at + 0.05, 16, 1.1, 0.09, from);
      }
    },
    /** Little fish: a patter as they gather, a flurry as they go. */
    fish(what: "come" | "scatter", from: From): void {
      const at = context.currentTime;
      const spot = place(from, 0.6);
      const many = what === "come" ? 12 : 22;
      for (let i = 0; i < many; i++) {
        const late = what === "come" ? i * 0.085 * between(0.7, 1.3) : 0.013 * i * between(0.5, 1.5);
        // Each a flick of a tail, not a note.
        breath(at + late, between(700, 1500), between(260, 520), 1.5, 0.004, what === "come" ? 0.07 : 0.10, (what === "come" ? 0.24 : 0.34) * between(0.4, 1), spot.into);
        if (what === "come" && i % 3 === 0) tone(at + late, between(620, 980), between(1000, 1300), 0.004, 0.06, 0.06, spot.into);
      }
      if (what === "scatter") breath(at, 320, 900, 0.8, 0.05, 0.6, 0.30, spot.into);
      after(tone(at + 2, 100, 100, 0.01, 0.02, 0, spot.into), spot);
    },
    /** The canoe overhead, as the water lifts it: a soft slap under the hull. */
    hull(from: From, strength: number): void {
      const at = context.currentTime;
      const spot = place(from, 0.9);
      after(breath(at, 420, 190, 0.9, 0.09, 0.7, 0.20 * strength, spot.into), spot);
    },
    /** A humpback a long way off, or right behind the glass, and the weight of its tail. */
    whale(what: "song" | "near" | "tail" | "answer", from: From): void {
      const at = context.currentTime + 0.05;
      if (what === "song") {
        // The same tune as last time, a little changed; then it moves on to another.
        const higher = between(0.94, 1.06);
        let late = 0;
        for (const { line, long, rest, rough } of PHRASES[phrase % PHRASES.length]!) {
          const slow = between(0.95, 1.2);
          cry(at + late, long * slow, SONG, line.map((f) => f * higher), rough, { ...from, far: Math.max(from.far, 0.6) });
          late += long * slow + rest * slow;
        }
        if (Math.random() < 0.5) phrase++;
      } else if (what === "near") cry(at + 0.3, 3.2, VOICE, [139, 131, 147, 175, 165, 139, 123], 0.35, from);
      else if (what === "answer") {
        cry(at, 1.4, VOICE, [208, 262, 370, 440, 392], 0.05, from);
        cry(at + 1.6, 2.3, VOICE * 0.9, [330, 294, 233, 185, 165, 156], 0.2, from);
      } else {
        const spot = place(from, 1.4);
        tone(at + 0.35, 118, 66, 0.10, 1.5, 0.30, spot.into);
        after(breath(at, 170, 620, 0.7, 0.75, 2.6, 0.85, spot.into), spot);
        bubbles(at + 0.7, 26, 2.2, 0.06, from);
      }
    },
    dispose(): void {
      for (const source of sources) source.stop();
      out.disconnect();
    },
  };
};
