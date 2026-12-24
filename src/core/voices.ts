/** What is done to a voice: made into one of theirs, its tune picked out, or packed up small. Slow work, so it is done beside the page. */

/**
 * How much higher and smaller they sound than whoever they are copying. The tune
 * and the size of the mouth move together, as they do when a tape runs fast, but
 * it is still said at your speed. That is the whole trick: it stays your voice.
 */
const VOICES = { ade: 1.6, ajoke: 2 } as const;
export type Speaker = keyof typeof VOICES;
const WAV_RATE = 16_000;

export interface Beat {
  /** Seconds from the start, how high (0 to 1), and how hard. */
  at: number;
  high: number;
  hard: number;
}

/** The tune in what you said: a beat for each syllable, as high or low as your voice was on it. */
export const tuneOf = (sound: Float32Array, rate: number): Beat[] => {
  const hop = Math.floor(rate * 0.012);
  const wide = Math.floor(rate * 0.036);
  const thin = Math.max(1, Math.round(rate / 11_000));
  const loud: number[] = [];
  const pitch: number[] = [];
  for (let at = 0; at + wide * 2 < sound.length; at += hop) {
    let sum = 0;
    for (let i = 0; i < wide; i += thin) sum += sound[at + i]! ** 2;
    loud.push(Math.sqrt((sum * thin) / wide));
    let best = 0;
    let most = 0;
    for (let lag = Math.floor(rate / 480); lag < rate / 75; lag += thin) {
      let match = 0;
      let size = 1e-9;
      for (let i = 0; i < wide; i += thin * 2) {
        match += sound[at + i]! * sound[at + i + lag]!;
        size += sound[at + i + lag]! ** 2;
      }
      const score = match / Math.sqrt(size * (sum / 2 + 1e-9));
      // The first good fit is the note; later ones are the same note counted twice.
      if (score > most * 1.06) [most, best] = [score, lag];
    }
    pitch.push(most > 0.5 ? rate / best : 0);
  }
  const peak = Math.max(...loud, 1e-6);
  const beats: Beat[] = [];
  let dip = 0;
  let last = 160;
  for (let i = 1; i < loud.length - 1; i++) {
    const now = loud[i]!;
    dip = Math.min(dip, now);
    if (now < peak * 0.16 || now < loud[i - 1]! || now < loud[i + 1]! || now < dip * 1.35) continue;
    const at = (i * hop) / rate;
    if (beats.length && at - beats.at(-1)!.at < 0.11) continue;
    const near = pitch.slice(Math.max(i - 3, 0), i + 6).filter((hz) => hz > 0).sort((a, b) => a - b);
    const hz = near[near.length >> 1];
    if (hz) last = hz;
    beats.push({ at, high: last, hard: Math.min(now / peak, 1) });
    dip = now;
  }
  // From your lowest note to your highest, however deep your voice is.
  const low = Math.min(...beats.map(({ high }) => high));
  const top = Math.max(...beats.map(({ high }) => high), low * 1.3);
  return beats.slice(0, 26).map((beat) => ({ ...beat, high: Math.log(beat.high / low) / Math.log(top / low) }));
};

/** The ways he gets it wrong. */
export const TRICKS = ["again", "faster", "giggles", "hiccup", "giant"] as const;
export type Trick = (typeof TRICKS)[number];
export interface Voice {
  samples: Float32Array<ArrayBuffer>;
  seconds: number;
  /** How open the mouth is, sixty times a second. */
  loudness: Float32Array;
  /** Other noises made on the way, and when. */
  noises: Array<{ at: number; what: "laugh" | "hiccup" | "gasp" }>;
}

/** Where the quietest moment is between two points, so nothing is cut through the middle of a sound. */
const lull = (sound: Float32Array, rate: number, from: number, to: number): number => {
  const wide = Math.floor(rate * 0.03);
  let best = Math.floor((from + to) / 2);
  let least = Infinity;
  for (let at = Math.floor(from); at + wide < to; at += wide >> 1) {
    let sum = 0;
    for (let i = 0; i < wide; i += 3) sum += sound[at + i]! ** 2;
    if (sum < least) [least, best] = [sum, at + (wide >> 1)];
  }
  return best;
};

/**
 * The same sound lasting longer or shorter, at the same height. Overlapping
 * pieces are laid down one after another, each taken from wherever nearby best
 * carries on from the last, so the waves run into each other without a join.
 * `stretch` says how many times longer at each point of the way, and `at` is
 * where in the sound each moment of the result came from.
 */
const stretched = (sound: Float32Array, rate: number, stretch: (k: number) => number): { made: Float32Array; at: (i: number) => number } => {
  const hop = Math.round(rate * 0.014);
  const wide = hop * 2;
  const reach = Math.round(rate * 0.0085);
  const thin = Math.max(1, Math.round(rate / 12_000));
  const starts: number[] = [];
  for (let from = 0; from < sound.length; from += hop / stretch(from / sound.length)) starts.push(from);
  const made = new Float32Array((starts.length + 1) * hop);
  const fade = Float32Array.from({ length: wide }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / hop));
  /** How well what is at `spot` would carry on from `next`. */
  const fit = (next: number, spot: number, every: number): number => {
    let match = 0;
    let size = 1e-6;
    for (let i = 0; i < wide; i += every) {
      const one = sound[spot + i] ?? 0;
      match += one * (sound[next + i] ?? 0);
      size += one * one;
    }
    return match / Math.sqrt(size);
  };
  let last = -hop;
  starts.forEach((start, n) => {
    const next = last + hop;
    const aim = Math.round(start);
    let best = aim;
    if (n && Math.abs(next - aim) <= reach) best = next;
    else if (n) {
      let most = -Infinity;
      for (let spot = aim - reach; spot <= aim + reach; spot += thin) {
        const score = fit(next, spot, thin);
        if (score > most) [most, best] = [score, spot];
      }
      // Then to the very sample.
      const about = best;
      for (let spot = about - thin + 1; spot < about + thin; spot++) {
        const score = fit(next, spot, 2);
        if (score > most) [most, best] = [score, spot];
      }
    }
    for (let i = 0; i < wide; i++) {
      // Nothing comes before the first piece, so it starts at full strength.
      made[n * hop + i]! += (sound[best + i] ?? 0) * (n || i >= hop ? fade[i]! : 1);
    }
    last = best;
  });
  return { made, at: (i) => starts[Math.min(Math.floor(i / hop), starts.length - 1)]! };
};

/** How much each neighbour counts towards the sound between two samples, by how far off it is: 8 steps out, 256 points a step. */
const NEAR = Float32Array.from({ length: 8 * 256 + 2 }, (_, i) => {
  const d = (Math.PI * i) / 256;
  return i > 8 * 256 ? 0 : (i ? Math.sin(d) / d : 1) * (0.5 + 0.5 * Math.cos(d / 8));
});
/** What the sound is between two samples, leaving out whatever is too high to survive being played `speed` times faster. */
const between = (sound: Float32Array, x: number, speed: number): number => {
  const keep = Math.min(0.94 / speed, 1);
  const half = 8 / keep;
  let sum = 0;
  let all = 0;
  for (let i = Math.ceil(x - half); i <= x + half; i++) {
    const w = NEAR[Math.round(Math.abs(x - i) * keep * 256)]!;
    sum += w * (sound[i] ?? 0);
    all += w;
  }
  return sum / all;
};

/** What you said, as one of them says it: yours, but high and small, and just as loud however quietly you spoke. With a trick, not quite right. */
export const chipmunk = (sound: Float32Array, sampleRate: number, who: Speaker = "ade", trick: Trick | null = null, up: number = VOICES[who]): Voice => {
  const whole = sound.length;
  const out = new Float32Array(Math.ceil(whole * 4.2 + sampleRate * 4));
  const noises: Voice["noises"] = [];
  let end = 0;
  /** Says part of it, `high` telling how much higher than usual at each point of the way, and `fast` how much quicker. */
  const say = (a: number, b: number, high: (k: number, t: number) => number = () => 1, fast: (k: number) => number = () => 1): void => {
    const part = sound.subarray(Math.floor(a), Math.floor(b));
    if (!part.length) return;
    // Made longer by as much as playing it higher will shorten it. The wobble is too small to allow for.
    const { made, at } = stretched(part, sampleRate, (k) => (up * high(k, 0)) / fast(k));
    const began = end;
    const soft = Math.round(sampleRate * 0.006);
    for (let x = 0; x < made.length - 1 && end < out.length; end++) {
      const speed = up * high(at(x) / part.length, (end - began) / sampleRate);
      const near = Math.min((end - began) / soft, (made.length - 1 - x) / speed / soft, 1);
      out[end] = between(made, x, speed) * near;
      x += speed;
    }
  };
  const pause = (seconds: number): void => void (end = Math.min(end + Math.floor(seconds * sampleRate), out.length));
  const short = whole < sampleRate * 0.7;

  if (trick === "again") {
    // The last word over again, more and more delighted with it.
    const word = short ? 0 : lull(sound, sampleRate, whole * 0.55, whole * 0.86);
    say(0, whole);
    for (const more of [1.08, 1.18, 1.3]) {
      pause(0.10);
      say(word, whole, () => more);
    }
  } else if (trick === "faster") {
    say(0, whole, (k) => 0.95 + 0.35 * k * k, (k) => 1 + 0.9 * k * k);
    pause(0.12);
    noises.push({ at: end / sampleRate, what: "gasp" });
    pause(0.4);
  } else if (trick === "giggles") {
    // Halfway through, he can't.
    const half = lull(sound, sampleRate, whole * 0.35, whole * 0.65);
    say(0, half, (k, t) => 1 + 0.08 * k * Math.sin(t * 40));
    noises.push({ at: end / sampleRate, what: "laugh" });
    pause(1.25);
    say(half, whole, (_, t) => 1 + 0.09 * Math.sin(t * 42));
    noises.push({ at: end / sampleRate, what: "laugh" });
    pause(1.0);
  } else if (trick === "hiccup") {
    let at = 0;
    for (const [near, far] of [[0.22, 0.42], [0.58, 0.80]] as const) {
      const stop = lull(sound, sampleRate, whole * near, whole * far);
      say(at, stop);
      noises.push({ at: end / sampleRate + 0.03, what: "hiccup" });
      pause(0.42);
      at = stop;
    }
    say(at, whole);
  } else if (trick === "giant") {
    // It comes out in somebody else's voice altogether. He tries again.
    say(0, short ? whole : lull(sound, sampleRate, whole * 0.25, whole * 0.5), (k) => (0.72 - 0.08 * k) / up, () => 0.85);
    pause(0.15);
    noises.push({ at: end / sampleRate, what: "gasp" });
    pause(0.55);
    say(0, whole);
  } else say(0, whole);

  // Quiet words are brought up to meet the loud ones, slowly enough that it can't be heard happening.
  let peak = 0;
  for (let i = 0; i < end; i++) peak = Math.max(peak, Math.abs(out[i]!));
  const [quick, slow] = [1 - Math.exp(-1 / (sampleRate * 0.012)), 1 - Math.exp(-1 / (sampleRate * 0.18))];
  const scale = 1 / Math.max(peak, 0.02);
  let loud = 0;
  let after = 0;
  for (let i = 0; i < end; i++) {
    const now = Math.abs(out[i]! * scale);
    loud += (now - loud) * (now > loud ? quick : slow);
    out[i]! *= Math.max(loud, 0.08) ** -0.35;
    after = Math.max(after, Math.abs(out[i]!));
  }
  for (let i = 0; i < end; i++) out[i]! *= 0.8 / Math.max(after, 0.02);

  const samples = out.slice(0, Math.max(end, 1));
  const seconds = samples.length / sampleRate;
  const loudness = new Float32Array(Math.ceil(seconds * 60) + 1);
  const each = end / loudness.length;
  let most = 1e-4;
  for (let i = 0; i < loudness.length; i++) {
    let sum = 0;
    let n = 0;
    for (let k = Math.floor(i * each); k < (i + 1) * each && k < end; k += 4) {
      sum += out[k]! ** 2;
      n++;
    }
    loudness[i] = Math.sqrt(sum / Math.max(n, 1));
    most = Math.max(most, loudness[i]!);
  }
  for (let i = 0; i < loudness.length; i++) loudness[i] = Math.min((loudness[i]! / most) * 1.25, 1);
  return { samples, seconds, loudness, noises };
};

/** As much of it as is needed to make out the words, as a small sound file: 16,000 samples a second, two bytes each. */
export const wavOf = (sound: Float32Array, rate: number): ArrayBuffer => {
  const step = Math.max(rate / WAV_RATE, 1);
  const kept = Math.min(rate, WAV_RATE);
  const length = Math.floor(sound.length / step);
  const file = new ArrayBuffer(44 + length * 2);
  const view = new DataView(file);
  const word = (at: number, text: string): void => {
    for (let i = 0; i < 4; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  word(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  word(8, "WAVE");
  word(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, kept, true);
  view.setUint32(28, kept * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, length * 2, true);
  for (let i = 0; i < length; i++) {
    const from = Math.floor(i * step);
    const to = Math.max(Math.floor((i + 1) * step), from + 1);
    let sum = 0;
    for (let k = from; k < to; k++) sum += sound[k] ?? 0;
    view.setInt16(44 + i * 2, Math.round(Math.min(Math.max(sum / (to - from), -1), 1) * 32767), true);
  }
  return file;
};

export type VoiceRequest = { id: number; sound: Float32Array; rate: number } & ({ make: "voice"; who: Speaker; trick: Trick | null } | { make: "tune" } | { make: "wav" });
export type VoiceReply = { id: number; made: Voice | Beat[] | ArrayBuffer };

/** Does one of the things a voice can have done to it. */
export const make = (one: VoiceRequest): VoiceReply["made"] =>
  one.make === "voice" ? chipmunk(one.sound, one.rate, one.who, one.trick) : one.make === "tune" ? tuneOf(one.sound, one.rate) : wavOf(one.sound, one.rate);
