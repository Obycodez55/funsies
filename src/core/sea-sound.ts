import { IS_TOUCH } from "../shared/device";
import { clamp } from "../shared/math";

export interface SeaMix {
  /** How far under you are, 0 to 1. */
  under: number;
  /** Bubbles rushing past, as you break through. */
  rush: number;
  /** A hand moving through the water. */
  stir: number;
  side: number;
  /** 0 by day, 1 at night. */
  night: number;
}

/** Notes that sit well together, however they fall. */
const NOTES = [220, 246.9, 293.7, 329.6, 370, 440, 493.9, 587.3];

/** Under water: a soft wide hush, the small crackle of a reef, bubbles, and a quiet note from each jellyfish. */
export const createSeaEngine = (context: BaseAudioContext) => {
  const seconds = 6;
  const buffer = context.createBuffer(2, context.sampleRate * seconds, context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let soft = 0;
    for (let i = 0; i < data.length; i++) {
      soft = soft * 0.96 + (Math.random() * 2 - 1) * 0.04;
      data[i] = soft * 6;
    }
    // Joined end to start, so it never ticks as it goes round.
    const blend = context.sampleRate / 4;
    for (let i = 0; i < blend; i++) data[data.length - blend + i] = data[data.length - blend + i]! * (1 - i / blend) + data[0]! * (i / blend);
  }
  const out = context.createDynamicsCompressor();
  out.threshold.value = -12;
  out.connect(context.destination);
  const all = context.createGain();
  all.gain.value = 0;
  all.connect(out);
  // Everything down here seems to come from all round.
  const echo = context.createDelay(1);
  echo.delayTime.value = 0.31;
  const again = context.createGain();
  again.gain.value = 0.42;
  const dull = context.createBiquadFilter();
  dull.type = "lowpass";
  dull.frequency.value = 1400;
  echo.connect(dull).connect(again).connect(echo);
  dull.connect(all);

  const sources: AudioScheduledSourceNode[] = [];
  const layer = (type: BiquadFilterType, frequency: number, q: number, speed: number, to: AudioNode) => {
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
    source.start(0, Math.random() * seconds);
    sources.push(source);
    return { filter, level, pan };
  };
  const hush = layer("lowpass", 420, 0.3, 0.7, all);
  const swell = layer("bandpass", 260, 0.6, 0.5, all);
  const hand = layer("bandpass", 520, 0.9, 1, all);
  const rushing = layer("lowpass", 900, 0.6, 1.4, out);
  /** Full and a little hollow, for the whale. */
  const throat = context.createPeriodicWave(new Float32Array(8), new Float32Array([0, 1, 0.42, 0.30, 0.10, 0.09, 0.03, 0.02]));
  let time = 0;
  let crackleIn = 1;
  let bubbleIn = 0;

  const ping = (at: number, frequency: number, to: number, long: number, loud: number, side: number, wet: number, type: OscillatorType = "sine", target: AudioNode = all): void => {
    const tone = context.createOscillator();
    tone.type = type;
    tone.frequency.setValueAtTime(frequency, at);
    tone.frequency.exponentialRampToValueAtTime(to, at + long);
    const level = context.createGain();
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(loud, at + Math.min(long * 0.15, 0.03));
    level.gain.exponentialRampToValueAtTime(0.0001, at + long);
    const pan = context.createStereoPanner();
    pan.pan.value = side;
    tone.connect(level).connect(pan).connect(target);
    if (wet) {
      const send = context.createGain();
      send.gain.value = wet;
      pan.connect(send).connect(echo);
    }
    tone.start(at);
    tone.stop(at + long + 0.05);
    tone.onended = () => pan.disconnect();
  };
  const bubble = (side: number, loud: number, target: AudioNode = all): void => {
    const pitch = 260 + 900 * Math.random() ** 2;
    ping(context.currentTime + Math.random() * 0.03, pitch, pitch * (1.5 + Math.random()), 0.05 + 0.08 * Math.random(), loud, side, 0.2, "sine", target);
  };

  return {
    update(dt: number, { under, rush, stir, side, night }: SeaMix): void {
      time += dt;
      const now = context.currentTime;
      const to = (param: AudioParam, value: number, tau = 0.12): void => void param.setTargetAtTime(value, now, tau);
      const loud = IS_TOUCH ? 1.6 : 1;
      to(all.gain, under * loud);
      to(hush.level.gain, 0.16);
      to(swell.level.gain, 0.12 + 0.07 * Math.sin(time * 0.42) + 0.04 * Math.sin(time * 0.17));
      to(hand.level.gain, 0.5 * stir);
      to(hand.filter.frequency, 380 + 420 * stir);
      to(hand.pan.pan, side);
      to(rushing.level.gain, rush * rush * 1.3 * loud, 0.05);
      to(rushing.filter.frequency, 380 + 1500 * rush, 0.05);
      crackleIn -= dt;
      if (crackleIn < 0 && under > 0.6) {
        crackleIn = 0.10 + 0.55 * Math.random() ** 2;
        const pitch = 2200 + 2600 * Math.random();
        ping(now, pitch, pitch * 0.7, 0.012, 0.010 * (0.5 + 0.5 * night) * Math.random(), Math.random() * 1.8 - 0.9, 0);
      }
      bubbleIn -= dt * (rush * 26 + stir * 7 + 0.05);
      if (bubbleIn < 0) {
        bubbleIn = 0.4 + Math.random();
        bubble(rush > 0.1 ? Math.random() * 1.6 - 0.8 : side, 0.05 + 0.07 * rush, rush > 0.1 ? out : all);
      }
    },
    /** A jellyfish answering, `late` seconds from now. */
    note(side: number, loud: number, late = 0, which = Math.floor(Math.random() * NOTES.length)): void {
      const pitch = NOTES[which % NOTES.length]!;
      const at = context.currentTime + late;
      ping(at, pitch, pitch * 1.002, 2.6, 0.075 * loud, side, 0.6);
      ping(at, pitch * 2, pitch * 2.004, 1.3, 0.020 * loud, side, 0.5);
      ping(at, pitch * 3.01, pitch * 3, 0.5, 0.008 * loud, side, 0.4);
    },
    /** The octopus: a low curious bubble, suckers taking hold and letting go, a rush of ink. */
    octopus(what: "notice" | "hold" | "loose" | "fright" | "touch", side: number): void {
      const at = context.currentTime;
      if (what === "notice") {
        ping(at, 150, 235, 0.20, 0.10, side, 0.4);
        ping(at + 0.24, 190, 330, 0.24, 0.09, side, 0.5);
      } else if (what === "touch") {
        ping(at, 260, 170, 0.16, 0.10, side, 0.4);
        ping(at + 0.13, 220, 392, 0.26, 0.07, side, 0.5);
      } else if (what === "hold") for (let i = 0; i < 5; i++) ping(at + i * 0.055 + Math.random() * 0.02, 520 - i * 40, 210, 0.035, 0.05, side, 0.15);
      else if (what === "loose") for (let i = 0; i < 5; i++) ping(at + i * 0.045 + Math.random() * 0.02, 260 + i * 60, 760 + i * 70, 0.030, 0.05, side, 0.15);
      else {
        ping(at, 210, 62, 0.42, 0.22, side, 0.3);
        for (let i = 0; i < 9; i++) bubble(side, 0.07);
      }
    },
    /** Little fish: a patter as they gather, a flurry as they go. */
    fish(what: "come" | "scatter", side: number): void {
      const at = context.currentTime;
      const many = what === "come" ? 7 : 16;
      for (let i = 0; i < many; i++) {
        const pitch = what === "come" ? 900 + 700 * Math.random() : 420 + 900 * Math.random();
        const late = what === "come" ? i * 0.09 + Math.random() * 0.06 : 0.02 * i * Math.random() + 0.008 * i;
        ping(at + late, pitch, pitch * (what === "come" ? 1.35 : 0.55), 0.03 + 0.03 * Math.random(), what === "come" ? 0.018 : 0.036, clamp(side + Math.random() * 0.6 - 0.3, -1, 1), 0.25);
      }
    },
    /** A humpback a long way off, or right behind the glass: slow cries that bend, and the weight of its tail. */
    whale(what: "song" | "near" | "tail" | "answer", side: number): void {
      const at = context.currentTime + 0.05;
      const cry = (late: number, long: number, loud: number, line: number[]): void => {
        const voice = context.createOscillator();
        voice.setPeriodicWave(throat);
        voice.frequency.setValueCurveAtTime(new Float32Array(line), at + late, long);
        const shake = context.createOscillator();
        shake.frequency.value = 5.2;
        const depth = context.createGain();
        depth.gain.value = line[0]! * 0.012;
        shake.connect(depth).connect(voice.frequency);
        const soft = context.createBiquadFilter();
        soft.type = "lowpass";
        soft.frequency.value = what === "song" ? 620 : 1100;
        const level = context.createGain();
        level.gain.setValueAtTime(0, at + late);
        level.gain.linearRampToValueAtTime(loud, at + late + long * 0.28);
        level.gain.setValueAtTime(loud, at + late + long * 0.6);
        level.gain.linearRampToValueAtTime(0, at + late + long);
        const pan = context.createStereoPanner();
        pan.pan.value = side * 0.7;
        const send = context.createGain();
        send.gain.value = 0.9;
        voice.connect(soft).connect(level).connect(pan).connect(all);
        pan.connect(send).connect(echo);
        for (const node of [voice, shake]) {
          node.start(at + late);
          node.stop(at + late + long + 0.05);
        }
        voice.onended = () => pan.disconnect();
      };
      if (what === "song") {
        cry(0, 2.6, 0.075, [185, 172, 210, 262, 240, 196]);
        cry(3.1, 1.9, 0.060, [330, 392, 415, 370, 294]);
        cry(5.4, 3.0, 0.070, [220, 196, 165, 147, 156, 139]);
      } else if (what === "near") {
        cry(0.3, 2.8, 0.080, [139, 131, 156, 175, 165, 131]);
      } else if (what === "answer") {
        cry(0, 1.3, 0.095, [208, 262, 349, 330]);
        cry(1.5, 2.0, 0.085, [294, 277, 220, 175, 165]);
      } else {
        for (let i = 0; i < 14; i++) ping(at + i * 0.09, 210 - i * 6, 90, 0.35, 0.030, side, 0.2);
        for (let i = 0; i < 8; i++) bubble(side, 0.05);
      }
    },
    dispose(): void {
      for (const source of sources) source.stop();
      out.disconnect();
    },
  };
};
