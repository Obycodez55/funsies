/**
 * Listening to you and saying it back. What you say is kept only until he has
 * said it, in this page's memory: it is never saved or sent anywhere.
 */

/**
 * How high each of them talks, whoever they are copying; how much smaller their
 * mouths are than a grown man's, which moves the vowels, so too much of it and
 * the words are lost; and how quickly they say it.
 */
const VOICES = {
  ade: { high: 340, mouth: 1.36, quick: 0.86 },
  ajoke: { high: 430, mouth: 1.46, quick: 0.88 },
} as const;
const LONGEST_SECONDS = 8;
/** This long a silence means you have finished. */
const PAUSE_SECONDS = 0.7;
/** Kept from before you were loud enough to notice, so the first letter isn't lost. */
const BEFORE_SECONDS = 0.25;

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

/** Runs beside the page, handing over sound as it comes in. */
const EAR = `registerProcessor("ear", class extends AudioWorkletProcessor {
  constructor() { super(); this.part = new Float32Array(1024); this.n = 0; }
  process([input]) {
    const from = input[0];
    if (!from) return true;
    for (let i = 0; i < from.length; i++) {
      this.part[this.n++] = from[i];
      if (this.n === 1024) { this.port.postMessage(this.part.slice()); this.n = 0; }
    }
    return true;
  }
});`;
const ready = new WeakSet<AudioContext>();

export const createEar = (context: AudioContext, heard: (sound: Float32Array) => void) => {
  let stream: MediaStream | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let node: AudioWorkletNode | null = null;
  let gone = false;
  let deaf = false;
  let parts: Float32Array[] = [];
  let speaking = false;
  let quietFor = 0;
  let loudFor = 0;
  let floor = 0.004;
  let level = 0;
  const { sampleRate } = context;

  const forget = (): void => {
    parts = [];
    speaking = false;
    quietFor = loudFor = 0;
  };
  const take = (part: Float32Array): void => {
    if (deaf) return;
    const seconds = part.length / sampleRate;
    let sum = 0;
    for (const s of part) sum += s * s;
    const now = Math.sqrt(sum / part.length);
    level += (Math.min(now * 9, 1) - level) * 0.45;
    if (!speaking) floor += (Math.min(now, 0.03) - floor) * (now < floor ? 0.2 : 0.01);
    const loud = now > Math.max(floor * 3.2, 0.010);
    parts.push(part);
    if (!speaking) {
      loudFor = loud ? loudFor + seconds : 0;
      while (parts.length * seconds > BEFORE_SECONDS + loudFor) parts.shift();
      if (loudFor > 0.07) {
        speaking = true;
        quietFor = 0;
      }
      return;
    }
    quietFor = loud ? 0 : quietFor + seconds;
    const length = parts.length * seconds;
    if (quietFor < PAUSE_SECONDS && length < LONGEST_SECONDS) return;
    const kept = parts.slice(0, Math.max(1, parts.length - Math.floor((quietFor - 0.12) / seconds)));
    forget();
    // A cough or a knock isn't talking.
    if (length - quietFor < 0.32) return;
    const whole = new Float32Array(kept.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of kept) {
      whole.set(p, at);
      at += p.length;
    }
    heard(whole);
  };
  const close = (): void => {
    for (const track of stream?.getTracks() ?? []) track.stop();
    source?.disconnect();
    node?.port.close();
    node?.disconnect();
    stream = source = node = null;
    level = 0;
    forget();
  };

  return {
    /** Asks for the microphone. False if you said no, or there isn't one. */
    async open(): Promise<boolean> {
      if (stream) return true;
      try {
        if (!ready.has(context)) {
          const url = URL.createObjectURL(new Blob([EAR], { type: "text/javascript" }));
          await context.audioWorklet.addModule(url);
          URL.revokeObjectURL(url);
          ready.add(context);
        }
        // He never listens while he talks, so there is no echo to take out.
        const got = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
        if (gone) {
          for (const track of got.getTracks()) track.stop();
          return false;
        }
        stream = got;
        source = context.createMediaStreamSource(got);
        node = new AudioWorkletNode(context, "ear", { numberOfOutputs: 0 });
        node.port.onmessage = ({ data }) => take(data as Float32Array);
        source.connect(node);
        return true;
      } catch {
        close();
        return false;
      }
    },
    close,
    get on(): boolean {
      return stream !== null;
    },
    get speaking(): boolean {
      return speaking;
    },
    get level(): number {
      return level;
    },
    set deaf(to: boolean) {
      if (to !== deaf) forget();
      deaf = to;
      if (to) level = 0;
    },
    /** For trying it out without a microphone. */
    take,
    dispose(): void {
      gone = true;
      close();
    },
  };
};
export type Ear = ReturnType<typeof createEar>;

/** The ways he gets it wrong. */
export const TRICKS = ["again", "faster", "giggles", "hiccup", "giant"] as const;
export type Trick = (typeof TRICKS)[number];
export interface Said {
  buffer: AudioBuffer;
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

/** Every small piece of a voice: where each beat of it falls, and how long until the next. Zero where it only hisses. */
const beatsOf = (sound: Float32Array, rate: number): { at: number[]; long: number[]; usual: number } => {
  const hop = Math.floor(rate * 0.008);
  const wide = Math.floor(rate * 0.030);
  const thin = Math.max(1, Math.round(rate / 12_000));
  const [least, most] = [Math.floor(rate / 480), Math.floor(rate / 70)];
  const periods: number[] = [];
  let peak = 0;
  for (let i = 0; i < sound.length; i += 3) peak = Math.max(peak, Math.abs(sound[i]!));
  for (let at = 0; at < sound.length; at += hop) {
    const from = Math.max(at - (wide >> 1), 0);
    let here = 0;
    for (let i = 0; i < wide; i += thin) here += (sound[from + i] ?? 0) ** 2;
    let best = 0;
    let score = 0;
    if (here * thin > wide * (peak * 0.02) ** 2) {
      for (let lag = least; lag < most; lag += thin) {
        let match = 0;
        let size = 1e-9;
        for (let i = 0; i < wide; i += thin) {
          const later = sound[from + i + lag] ?? 0;
          match += (sound[from + i] ?? 0) * later;
          size += later * later;
        }
        const fit = match / Math.sqrt(size * here + 1e-12);
        if (fit > score * 1.06) [score, best] = [fit, lag];
      }
    }
    periods.push(score > 0.55 ? best : 0);
  }
  const voiced = periods.filter((n) => n > 0).sort((a, b) => a - b);
  const usual = voiced[voiced.length >> 1] ?? rate / 160;
  // One wild guess among steady ones is a mistake.
  const steady = periods.map((n, i) => {
    if (n && (n > usual * 1.9 || n < usual * 0.53)) return 0;
    const near = [periods[i - 1] ?? 0, n, periods[i + 1] ?? 0].sort((a, b) => a - b);
    return near[1]!;
  });
  const at: number[] = [];
  const long: number[] = [];
  let spot = 0;
  while (spot < sound.length) {
    const period = steady[Math.min(Math.round(spot / hop), steady.length - 1)] ?? 0;
    if (!period) {
      at.push(spot);
      long.push(0);
      spot += Math.floor(rate * 0.005);
      continue;
    }
    // Each piece is centred on the loudest moment of its beat, so that they line up.
    let top = spot;
    const reach = long.at(-1) ? period * 0.2 : period * 0.5;
    for (let i = Math.max(Math.floor(spot - reach), 0); i < spot + reach; i++) if ((sound[i] ?? 0) > (sound[top] ?? 0)) top = i;
    if (at.length && top <= at.at(-1)!) top = spot;
    at.push(top);
    long.push(period);
    spot = top + period;
  }
  return { at, long, usual };
};

/** What you said, as one of them says it: high, bouncing, the same loudness however quietly you spoke, and not always right. */
export const chipmunk = (context: BaseAudioContext, sound: Float32Array, who: keyof typeof VOICES = "ade", trick: Trick | null = null): Said => {
  const { sampleRate } = context;
  const { high: aim, mouth, quick } = VOICES[who];
  const whole = sound.length;
  const beats = beatsOf(sound, sampleRate);
  // The same height whoever you are, and less of a change to a voice that is already small.
  const raise = Math.min(Math.max((aim * beats.usual) / sampleRate, 1.35), 3.2);
  const small = 1 + (mouth - 1) * Math.min(Math.max(1.35 - sampleRate / beats.usual / 420, 0.55), 1.1);

  const out = new Float32Array(Math.ceil(whole * 2.9 + sampleRate * 4));
  const weight = new Float32Array(out.length);
  const noises: Said["noises"] = [];
  let end = 0;
  /** Says part of it, `high` telling how much higher than usual at each point of the way, and `fast` how much quicker. */
  const say = (a: number, b: number, high: (k: number, t: number) => number, fast: (k: number) => number = () => 1, size = 1): void => {
    const began = end;
    let near = 0;
    let to = end;
    let from = a;
    while (from < b && to < out.length - sampleRate * 0.05) {
      while (near + 1 < beats.at.length && Math.abs(beats.at[near + 1]! - from) <= Math.abs(beats.at[near]! - from)) near++;
      const k = (from - a) / (b - a);
      const period = beats.long[near]!;
      const middle = period ? beats.at[near]! : from;
      const half = (period || sampleRate * 0.006) / (small * size);
      const gap = period ? period / (raise * high(k, (to - began) / sampleRate)) : half * 0.5;
      for (let i = Math.ceil(-half); i < half; i++) {
        const o = Math.floor(to) + i;
        if (o < began || o >= out.length) continue;
        const x = middle + (o - to) * small * size;
        const j = Math.floor(x);
        const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / half);
        out[o]! += w * ((sound[j] ?? 0) * (1 - x + j) + (sound[j + 1] ?? 0) * (x - j));
        weight[o]! += w;
      }
      to += gap;
      from += gap * quick * fast(k);
    }
    end = Math.min(Math.floor(to), out.length);
  };
  const pause = (seconds: number): void => void (end = Math.min(end + Math.floor(seconds * sampleRate), out.length));
  /** Up and down as he goes, with a squeak at the end. */
  const bounce = (k: number, t: number): number => 1 + 0.055 * Math.sin(t * 13) + 0.14 * Math.max(k - 0.84, 0) / 0.16;
  const short = whole < sampleRate * 0.7;

  if (trick === "again") {
    // The last word over again, more and more delighted with it.
    const word = short ? 0 : lull(sound, sampleRate, whole * 0.55, whole * 0.86);
    say(0, whole, bounce);
    for (const up of [1.12, 1.28, 1.5]) {
      pause(0.10);
      say(word, whole, (k, t) => up * bounce(k, t));
    }
  } else if (trick === "faster") {
    say(0, whole, (k, t) => (0.9 + 0.5 * k * k) * bounce(k, t), (k) => 0.95 + 0.95 * k * k);
    pause(0.12);
    noises.push({ at: end / sampleRate, what: "gasp" });
    pause(0.4);
  } else if (trick === "giggles") {
    // Halfway through, he can't.
    const half = lull(sound, sampleRate, whole * 0.35, whole * 0.65);
    say(0, half, (k, t) => bounce(k, t) + 0.12 * k * Math.sin(t * 44));
    noises.push({ at: end / sampleRate, what: "laugh" });
    pause(1.25);
    say(half, whole, (k, t) => bounce(k, t) + 0.14 * Math.sin(t * 47));
    noises.push({ at: end / sampleRate, what: "laugh" });
    pause(1.0);
  } else if (trick === "hiccup") {
    let at = 0;
    for (const [near, far] of [[0.22, 0.42], [0.58, 0.80]] as const) {
      const stop = lull(sound, sampleRate, whole * near, whole * far);
      say(at, stop, bounce);
      noises.push({ at: end / sampleRate + 0.03, what: "hiccup" });
      pause(0.42);
      at = stop;
    }
    say(at, whole, bounce);
  } else if (trick === "giant") {
    // It comes out in somebody else's voice altogether. He tries again.
    say(0, short ? whole : lull(sound, sampleRate, whole * 0.25, whole * 0.5), (k) => 0.36 - 0.06 * k, () => 0.85, 0.58);
    pause(0.15);
    noises.push({ at: end / sampleRate, what: "gasp" });
    pause(0.55);
    say(0, whole, (k, t) => 1.06 * bounce(k, t));
  } else say(0, whole, who === "ajoke" ? (k, t) => bounce(k, t) + 0.10 * k : bounce);

  // Pieces overlap more in some places than others. Then the quiet letters are brought up to meet the loud ones.
  let peak = 0;
  for (let i = 0; i < end; i++) {
    out[i]! /= Math.max(weight[i]!, 0.35);
    peak = Math.max(peak, Math.abs(out[i]!));
  }
  let loud = 0;
  let after = 0;
  for (let i = 0; i < end; i++) {
    const now = Math.abs(out[i]!) / Math.max(peak, 0.02);
    loud += (now - loud) * (now > loud ? 0.02 : 0.0006);
    out[i]! *= Math.min(Math.pow(Math.max(loud, 0.03), -0.4), 3);
    after = Math.max(after, Math.abs(out[i]!));
  }
  for (let i = 0; i < end; i++) out[i]! *= 0.8 / Math.max(after, 0.02);

  const buffer = context.createBuffer(1, Math.max(end, 1), sampleRate);
  buffer.getChannelData(0).set(out.subarray(0, end));
  const seconds = buffer.duration;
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
  return { buffer, seconds, loudness, noises };
};
