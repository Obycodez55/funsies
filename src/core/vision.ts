import type { Readings, VisionReply, VisionRequest } from "./vision-worker";

export interface Vision<K extends keyof Readings> {
  /** Takes ownership of the frame. Rejects if detection has stopped working. */
  read(frame: ImageBitmap, timestampMs: number): Promise<Readings[K]>;
  close(): void;
}

/** Looks for faces or hands off the page's own thread, so it never holds up drawing. */
export const startVisionWorker = <K extends keyof Readings>(kind: K): Promise<Vision<K>> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./vision-worker.ts", import.meta.url), { type: "module", name: kind });
    let waiting: { resolve(r: Readings[K]): void; reject(e: Error): void } | null = null;

    const fail = (message: string): void => {
      const error = new Error(`${kind} tracking worker: ${message}`);
      worker.terminate();
      reject(error); // no effect once ready
      waiting?.reject(error);
      waiting = null;
    };

    worker.onerror = (event) => fail(event.message || "could not start");
    worker.onmessage = ({ data }: MessageEvent<VisionReply>) => {
      if (data.type === "failed") return fail(data.message);
      if (data.type === "reading") {
        waiting?.resolve(data.reading as Readings[K]);
        waiting = null;
        return;
      }
      resolve({
        read: (frame, timestampMs) =>
          new Promise((res, rej) => {
            waiting = { resolve: res, reject: rej };
            const request: VisionRequest = { frame, timestampMs };
            worker.postMessage(request, [frame]);
          }),
        close: () => worker.terminate(),
      });
    };
  });

/**
 * Finds faces in a worker. Older browsers that can't run it there do it on the
 * page instead.
 */
export const startFaceTracking = async (): Promise<Vision<"face">> => {
  try {
    return await startVisionWorker("face");
  } catch (error) {
    console.warn("Tracking on the page instead; the picture may be less smooth.", error);
    const { createFaceDetector } = await import("./face-detector");
    const detect = await createFaceDetector(false);
    return {
      read: async (frame, timestampMs) => {
        try {
          return detect(frame, timestampMs);
        } finally {
          frame.close();
        }
      },
      close: () => {},
    };
  }
};
