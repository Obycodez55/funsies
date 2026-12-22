import { createFaceDetector, type FaceReading } from "./face-detector";
import { createHandDetector, type HandReading } from "./hand-detector";

export interface Readings {
  face: FaceReading;
  hand: HandReading;
}

export type VisionRequest = { frame: ImageBitmap; timestampMs: number };
export type VisionReply =
  | { type: "ready" }
  | { type: "failed"; message: string }
  | { type: "reading"; reading: Readings[keyof Readings] };

// Two gaps in MediaPipe 0.10.34's support for module workers: it loads its engine
// through `self.import`, which no browser provides, and the engine logs through
// a helper that only exists in non-strict scripts.
Object.assign(self, {
  import: async (url: string): Promise<void> => {
    const engine = await import(/* @vite-ignore */ url);
    Object.assign(self, { ModuleFactory: engine.default });
  },
  custom_dbg: (message: string) => console.debug(message),
});

const reply = (message: VisionReply): void => self.postMessage(message);

let detect: ((frame: ImageBitmap, timestampMs: number) => Readings[keyof Readings]) | null = null;

self.onmessage = ({ data }: MessageEvent<VisionRequest>): void => {
  try {
    if (detect) reply({ type: "reading", reading: detect(data.frame, data.timestampMs) });
  } catch (error) {
    reply({ type: "failed", message: String(error) });
  } finally {
    data.frame.close();
  }
};

// The worker is named after what it looks for.
(self.name === "hand" ? createHandDetector : createFaceDetector)(true).then(
  (ready) => {
    detect = ready;
    reply({ type: "ready" });
  },
  (error: unknown) => reply({ type: "failed", message: String(error) }),
);
