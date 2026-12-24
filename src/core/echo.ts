import { type Beat, make, type Speaker, type Trick, type Voice, type VoiceReply, type VoiceRequest } from "./voices";

/**
 * Listening to you and saying it back. What you say is kept only until he has
 * said it, in this page's memory. It leaves your device only if you have said
 * that he may understand you: see understand.ts.
 */

const LONGEST_SECONDS = 8;
/** This long a silence means you have finished. */
const PAUSE_SECONDS = 0.55;
/** Kept from before you were loud enough to notice, so the first letter isn't lost. */
const BEFORE_SECONDS = 0.25;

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
  let loudness = 0;
  const { sampleRate } = context;

  const forget = (): void => {
    parts = [];
    speaking = false;
    quietFor = loudFor = 0;
  };
  const take = (part: Float32Array): void => {
    const seconds = part.length / sampleRate;
    let sum = 0;
    for (const s of part) sum += s * s;
    const now = Math.sqrt(sum / part.length);
    loudness += (Math.min(now * 9, 1) - loudness) * 0.45;
    if (deaf) return;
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
    level = loudness = 0;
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
    /** How loud it is, even while nothing said is being listened to. */
    get loud(): number {
      return loudness;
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

/** Their voices, made beside the page so that nothing stops while he thinks of what to say. */
type Wanted = VoiceRequest extends infer R ? (R extends VoiceRequest ? Omit<R, "id"> : never) : never;

export const createMimic = () => {
  const waiting = new Map<number, { one: VoiceRequest; done: (made: VoiceReply["made"]) => void }>();
  let worker: Worker | null = null;
  let last = 0;
  try {
    worker = new Worker(new URL("./voices-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<VoiceReply>) => {
      waiting.get(data.id)?.done(data.made);
      waiting.delete(data.id);
    };
    // Without it the work is done here: a short stop is better than silence.
    worker.onerror = () => {
      worker?.terminate();
      worker = null;
      for (const { one, done } of waiting.values()) done(make(one));
      waiting.clear();
    };
  } catch {
    worker = null;
  }
  /** One at a time, in the order asked for. */
  const ask = <T extends VoiceReply["made"]>(wanted: Wanted): Promise<T> => new Promise((done) => {
    const one = { ...wanted, id: ++last } as VoiceRequest;
    if (!worker) return done(make(one) as T);
    waiting.set(one.id, { one, done: done as (made: VoiceReply["made"]) => void });
    worker.postMessage(one);
  });
  return {
    voice: (sound: Float32Array, rate: number, who: Speaker, trick: Trick | null = null) => ask<Voice>({ make: "voice", sound, rate, who, trick }),
    tune: (sound: Float32Array, rate: number) => ask<Beat[]>({ make: "tune", sound, rate }),
    wav: (sound: Float32Array, rate: number) => ask<ArrayBuffer>({ make: "wav", sound, rate }),
    dispose(): void {
      worker?.terminate();
      waiting.clear();
    },
  };
};
export type Mimic = ReturnType<typeof createMimic>;
