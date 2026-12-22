import { createFaceDetector, type DetectFace, type FaceReading } from "./face-detector";

export type FaceWorkerRequest = { frame: ImageBitmap; timestampMs: number };
export type FaceWorkerReply =
  | { type: "ready" }
  | { type: "failed"; message: string }
  | { type: "reading"; reading: FaceReading };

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

const reply = (message: FaceWorkerReply): void => self.postMessage(message);

let detect: DetectFace | null = null;

self.onmessage = ({ data }: MessageEvent<FaceWorkerRequest>): void => {
  try {
    if (detect) reply({ type: "reading", reading: detect(data.frame, data.timestampMs) });
  } catch (error) {
    reply({ type: "failed", message: String(error) });
  } finally {
    data.frame.close();
  }
};

createFaceDetector(true).then(
  (ready) => {
    detect = ready;
    reply({ type: "ready" });
  },
  (error: unknown) => reply({ type: "failed", message: String(error) }),
);
