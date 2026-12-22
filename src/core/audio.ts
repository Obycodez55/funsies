import { IS_TOUCH } from "../shared/device";

interface Engine {
  dispose(): void;
}

/** One scene's sound. `playing` is null until there is something to hear it with. */
export interface Voice<E extends Engine> {
  readonly playing: E | null;
  /** Nobody can hear this one: when all of them rest, sound stops working altogether. */
  rest(on: boolean): void;
  dispose(): void;
}

/**
 * The one way out to the speakers, shared by every scene. Starts on the first key press or tap
 * browsers insist on; after `wait`, not before `begin`.
 */
export const createAudio = () => {
  let context: AudioContext | null = null;
  let waiting = false;
  const voices = new Set<{ make(context: AudioContext): Engine; engine: Engine | null; resting: boolean }>();

  const wanted = (): boolean => !document.hidden && [...voices].some((voice) => !voice.resting);
  const settle = (): void => {
    if (!context || context.state === "closed") return;
    void (wanted() ? context.resume() : context.suspend());
  };
  const close = (): void => {
    for (const voice of voices) {
      voice.engine?.dispose();
      voice.engine = null;
    }
    void context?.close();
    context = null;
  };
  const open = (): void => {
    // Phones get a bigger buffer: a moment's delay is far less noticeable than crackling.
    context = new AudioContext({ latencyHint: IS_TOUCH ? "playback" : "interactive" });
    for (const voice of voices) voice.engine = voice.make(context);
  };
  const unlock = (): void => {
    if (waiting) return;
    if (!context) open();
    if (context!.state !== "running") settle();
  };
  // Phones only accept the end of a touch, not the start.
  const gestures = ["keydown", "pointerdown", "pointerup"] as const;
  for (const type of gestures) window.addEventListener(type, unlock);
  document.addEventListener("visibilitychange", settle);

  return {
    add<E extends Engine>(make: (context: AudioContext) => E): Voice<E> {
      const voice = { make, engine: context ? make(context) : (null as Engine | null), resting: false };
      voices.add(voice);
      return {
        get playing() {
          return context?.state === "running" ? (voice.engine as E | null) : null;
        },
        rest(on) {
          if (voice.resting === on) return;
          voice.resting = on;
          settle();
        },
        dispose() {
          voice.engine?.dispose();
          voices.delete(voice);
          settle();
        },
      };
    },
    /** Stay silent, whatever is pressed, until `begin`. */
    wait(): void {
      waiting = true;
    },
    /** Call from inside a press, or the browser won't allow it. */
    begin(): void {
      waiting = false;
      unlock();
    },
    /**
     * Turning the camera on can change how a phone plays sound, which garbles
     * anything already running. Start again on the new settings.
     */
    cameraSettled(): void {
      if (!IS_TOUCH || !context) return;
      close();
      open();
      settle();
    },
    dispose(): void {
      for (const type of gestures) window.removeEventListener(type, unlock);
      document.removeEventListener("visibilitychange", settle);
      close();
    },
  };
};
export type Audio = ReturnType<typeof createAudio>;
