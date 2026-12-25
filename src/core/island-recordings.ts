import { IS_TOUCH } from "../shared/device";
import { fileAt } from "../shared/files";

/** Real places, recorded: a quiet beach, a small waterfall, and morning in a South African forest. */
const NAMES = ["waves", "falls", "birds"] as const;
type Name = (typeof NAMES)[number];
/** How long each goes on before it comes round again. */
const SECONDS: Record<Name, number> = IS_TOUCH ? { waves: 30, falls: 12, birds: 36 } : { waves: 60, falls: 20, birds: 54 };
/**
 * Each file carries on a little past both ends of its loop, so the silence that MP3 adds
 * at the ends is never heard, however much of it a browser leaves in.
 */
const LEAD = 0.12;

export interface Recordings {
  /** Fetches the files, `after` whatever matters more. They stay packed up until there is something to play them on. */
  load(after: Promise<unknown>): void;
  /** Waits for them, then unpacks them for this way out to the speakers. Null if they never came: the generated sounds do instead. */
  open(context: BaseAudioContext): Promise<Loops | null>;
}
export interface Loops {
  /** Starts one going round, from a share of the way through it. Never quite the same twice at a different speed. */
  play(name: Name, from: number, speed: number, to: AudioNode): AudioBufferSourceNode;
}

export const createRecordings = (): Recordings => {
  let coming: Promise<ArrayBuffer[]> | null = null;
  return {
    load(after) {
      coming = after.then(() => Promise.all(NAMES.map(async (name) => {
        const reply = await fetch(fileAt(`/sounds/island/${IS_TOUCH ? "light/" : ""}${name}.mp3`));
        if (!reply.ok) throw new Error(reply.statusText);
        return reply.arrayBuffer();
      })));
      // The generated sea and birds carry on.
      coming.catch(() => undefined);
    },
    async open(context) {
      try {
        const files = await coming;
        if (!files) return null;
        // Unpacking uses up what it is given, and a phone may have to do it again.
        const buffers = await Promise.all(files.map((file) => context.decodeAudioData(file.slice(0))));
        return {
          play(name, from, speed, to) {
            const source = context.createBufferSource();
            source.buffer = buffers[NAMES.indexOf(name)]!;
            source.loop = true;
            source.loopStart = LEAD;
            source.loopEnd = LEAD + SECONDS[name];
            source.playbackRate.value = speed;
            source.connect(to);
            source.start(0, LEAD + (from % 1) * SECONDS[name]);
            return source;
          },
        };
      } catch {
        return null;
      }
    },
  };
};
