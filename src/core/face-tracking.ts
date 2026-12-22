import type { FaceReading } from "./face-detector";
import type { FaceWorkerReply, FaceWorkerRequest } from "./face-worker";

export interface FaceTracking {
  /** Takes ownership of the frame. Rejects if detection has stopped working. */
  read(frame: ImageBitmap, timestampMs: number): Promise<FaceReading>;
  close(): void;
}

const startWorker = (): Promise<FaceTracking> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./face-worker.ts", import.meta.url), { type: "module" });
    let waiting: { resolve(r: FaceReading): void; reject(e: Error): void } | null = null;

    const fail = (message: string): void => {
      const error = new Error(`Face tracking worker: ${message}`);
      worker.terminate();
      reject(error); // no effect once ready
      waiting?.reject(error);
      waiting = null;
    };

    worker.onerror = (event) => fail(event.message || "could not start");
    worker.onmessage = ({ data }: MessageEvent<FaceWorkerReply>) => {
      if (data.type === "failed") return fail(data.message);
      if (data.type === "reading") {
        waiting?.resolve(data.reading);
        waiting = null;
        return;
      }
      resolve({
        read: (frame, timestampMs) =>
          new Promise((res, rej) => {
            waiting = { resolve: res, reject: rej };
            const request: FaceWorkerRequest = { frame, timestampMs };
            worker.postMessage(request, [frame]);
          }),
        close: () => worker.terminate(),
      });
    };
  });

/**
 * Finds faces off the page's own thread, so it never holds up drawing. Older
 * browsers that can't run it in a worker do it on the page instead.
 */
export const startFaceTracking = async (): Promise<FaceTracking> => {
  try {
    return await startWorker();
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
