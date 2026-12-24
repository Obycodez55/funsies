import { clamp } from "../shared/math";

/** The noises of things that shouldn't be there: a goat, a horn, something small being taken. */
export const createCalls = (context: AudioContext) => {
  const out = context.createGain();
  out.gain.value = 0.5;
  out.connect(context.destination);
  let gone = false;

  const strip = (side: number, loud: number, until: number): GainNode => {
    const pan = context.createStereoPanner();
    pan.pan.value = clamp(side, -0.9, 0.9);
    pan.connect(out);
    const level = context.createGain();
    level.gain.value = loud;
    level.connect(pan);
    window.setTimeout(() => pan.disconnect(), until * 1000 + 300);
    return level;
  };

  return {
    bleat(side = 0, loud = 1): void {
      if (gone) return;
      const now = context.currentTime + 0.01;
      const long = 0.75 + 0.25 * Math.random();
      const pitch = 330 + 50 * Math.random();
      const to = strip(side, loud * 0.5, long);
      // A nasal vowel that opens, over a voice that shakes.
      const shape = context.createGain();
      shape.gain.setValueAtTime(0, now);
      shape.gain.linearRampToValueAtTime(0.7, now + 0.05);
      shape.gain.setValueAtTime(0.7, now + long * 0.6);
      shape.gain.linearRampToValueAtTime(0, now + long);
      shape.connect(to);
      const voice = context.createOscillator();
      voice.type = "sawtooth";
      voice.frequency.setValueAtTime(pitch * 0.92, now);
      voice.frequency.linearRampToValueAtTime(pitch * 1.06, now + 0.12);
      voice.frequency.linearRampToValueAtTime(pitch * 0.86, now + long);
      const shake = context.createOscillator();
      shake.frequency.value = 8.5 + Math.random();
      const [bend, gate, gateBy] = [context.createGain(), context.createGain(), context.createGain()];
      bend.gain.value = 16;
      gate.gain.value = 0.6;
      gateBy.gain.value = 0.4;
      shake.connect(bend).connect(voice.frequency);
      shake.connect(gateBy).connect(gate.gain);
      for (const [from, open, level, narrow] of [[420, 760, 1, 4], [1500, 1850, 0.8, 7], [2700, 2700, 0.35, 8]] as const) {
        const filter = context.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = narrow;
        filter.frequency.setValueAtTime(from, now);
        filter.frequency.linearRampToValueAtTime(open, now + 0.12);
        const part = context.createGain();
        part.gain.value = level;
        voice.connect(filter).connect(part).connect(gate);
      }
      gate.connect(shape);
      for (const source of [voice, shake]) {
        source.start(now);
        source.stop(now + long + 0.05);
      }
    },
    /** Two short ones, from a horn that has seen better days. */
    horn(side = 0, loud = 1): void {
      if (gone) return;
      const now = context.currentTime + 0.01;
      const to = strip(side, loud * 0.30, 0.8);
      const soft = context.createBiquadFilter();
      soft.type = "lowpass";
      soft.frequency.value = 2100;
      soft.connect(to);
      for (const [from, long] of [[0, 0.13], [0.2, 0.34]] as const) {
        const shape = context.createGain();
        shape.gain.setValueAtTime(0, now + from);
        shape.gain.linearRampToValueAtTime(0.5, now + from + 0.012);
        shape.gain.setValueAtTime(0.5, now + from + long);
        shape.gain.linearRampToValueAtTime(0, now + from + long + 0.05);
        shape.connect(soft);
        for (const pitch of [415, 523]) {
          const note = context.createOscillator();
          note.type = "square";
          note.frequency.setValueAtTime(pitch, now + from);
          note.frequency.linearRampToValueAtTime(pitch * 0.985, now + from + long);
          note.connect(shape);
          note.start(now + from);
          note.stop(now + from + long + 0.06);
        }
      }
    },
    /** From somewhere very deep, and in no hurry. */
    /** Someone small who would rather be left alone. */
    sigh(side = 0, loud = 1): void {
      if (gone) return;
      const now = context.currentTime + 0.01;
      const long = 1.15;
      const to = strip(side, loud * 0.5, long);
      const shape = context.createGain();
      shape.gain.setValueAtTime(0, now);
      shape.gain.linearRampToValueAtTime(0.5, now + 0.12);
      shape.gain.linearRampToValueAtTime(0, now + long);
      shape.connect(to);
      const voice = context.createOscillator();
      voice.type = "triangle";
      voice.frequency.setValueAtTime(610, now);
      voice.frequency.linearRampToValueAtTime(690, now + 0.14);
      voice.frequency.exponentialRampToValueAtTime(290, now + long);
      voice.connect(shape);
      voice.start(now);
      voice.stop(now + long);
    },
    burp(side = 0, loud = 1): void {
      if (gone) return;
      const now = context.currentTime + 0.01;
      const long = 1.5;
      const to = strip(side, loud, long + 0.3);
      const shape = context.createGain();
      shape.gain.setValueAtTime(0, now);
      shape.gain.linearRampToValueAtTime(0.9, now + 0.05);
      shape.gain.linearRampToValueAtTime(0.7, now + long * 0.6);
      shape.gain.linearRampToValueAtTime(0, now + long);
      shape.connect(to);
      const voice = context.createOscillator();
      voice.type = "sawtooth";
      voice.frequency.setValueAtTime(74, now);
      voice.frequency.linearRampToValueAtTime(96, now + 0.22);
      voice.frequency.linearRampToValueAtTime(52, now + long);
      // It rattles, faster and then slower, on its way up.
      const rattle = context.createOscillator();
      rattle.frequency.setValueAtTime(19, now);
      rattle.frequency.linearRampToValueAtTime(27, now + 0.3);
      rattle.frequency.linearRampToValueAtTime(11, now + long);
      const [gate, gateBy] = [context.createGain(), context.createGain()];
      gate.gain.value = 0.6;
      gateBy.gain.value = 0.38;
      rattle.connect(gateBy).connect(gate.gain);
      for (const [from, open, shut, level, narrow] of [[260, 620, 240, 1.6, 3], [700, 1050, 620, 0.9, 5], [2200, 2400, 2100, 0.12, 6]] as const) {
        const filter = context.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = narrow;
        filter.frequency.setValueAtTime(from, now);
        filter.frequency.linearRampToValueAtTime(open, now + 0.25);
        filter.frequency.linearRampToValueAtTime(shut, now + long);
        const part = context.createGain();
        part.gain.value = level;
        voice.connect(filter).connect(part).connect(gate);
      }
      gate.connect(shape);
      for (const source of [voice, rattle]) {
        source.start(now);
        source.stop(now + long + 0.05);
      }
    },
    /** A soft pop, up when something is taken and down when it is given back. */
    pop(side = 0, up = true): void {
      if (gone) return;
      const now = context.currentTime + 0.01;
      const shape = context.createGain();
      shape.gain.setValueAtTime(0, now);
      shape.gain.linearRampToValueAtTime(0.5, now + 0.012);
      shape.gain.setTargetAtTime(0, now + 0.03, 0.035);
      shape.connect(strip(side, 0.5, 0.4));
      const note = context.createOscillator();
      const [from, to] = up ? [240, 640] : [560, 230];
      note.frequency.setValueAtTime(from, now);
      note.frequency.exponentialRampToValueAtTime(to, now + 0.09);
      note.connect(shape);
      note.start(now);
      note.stop(now + 0.35);
    },
    /** One stroke on a talking drum, from inside a house. `high` is 0 to 1. */
    drum(side = 0, loud = 1, high = 0.5): void {
      if (gone) return;
      const now = context.currentTime + 0.01;
      const soft = context.createBiquadFilter();
      soft.type = "lowpass";
      soft.frequency.value = 620;
      soft.connect(strip(side, loud, 0.6));
      const pitch = 105 * 2.2 ** high;
      for (const [times, part] of [[1, 0.8], [1.59, 0.3], [2.14, 0.16]] as const) {
        const skin = context.createOscillator();
        skin.frequency.setValueAtTime(pitch * times * 1.2, now);
        skin.frequency.exponentialRampToValueAtTime(pitch * times, now + 0.03);
        skin.frequency.linearRampToValueAtTime(pitch * times * 0.86, now + 0.4);
        const shape = context.createGain();
        shape.gain.setValueAtTime(0, now);
        shape.gain.linearRampToValueAtTime(part, now + 0.005);
        shape.gain.setTargetAtTime(0, now + 0.01, 0.1);
        shape.connect(soft);
        skin.connect(shape);
        skin.start(now);
        skin.stop(now + 0.55);
      }
    },
    /** Fireworks, a long way over the water. */
    boom(side = 0, loud = 1): void {
      if (gone) return;
      const now = context.currentTime + 0.01;
      const long = 1.4;
      const hiss = context.createBuffer(1, Math.ceil(context.sampleRate * long), context.sampleRate);
      const data = hiss.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const source = context.createBufferSource();
      source.buffer = hiss;
      const low = context.createBiquadFilter();
      low.type = "lowpass";
      low.frequency.setValueAtTime(420, now);
      low.frequency.exponentialRampToValueAtTime(90, now + long);
      const shape = context.createGain();
      shape.gain.setValueAtTime(0, now);
      shape.gain.linearRampToValueAtTime(1, now + 0.02);
      shape.gain.setTargetAtTime(0, now + 0.05, 0.26);
      source.connect(low).connect(shape).connect(strip(side, loud, long));
      source.start(now);
    },
    dispose(): void {
      gone = true;
      out.disconnect();
    },
  };
};
export type Calls = ReturnType<typeof createCalls>;
