import { FilesetResolver, HandLandmarker, type Landmark } from "@mediapipe/tasks-vision";
import { MEDIAPIPE_WASM_BASE_URI } from "../shared/constants";

const HAND_LANDMARKER_MODEL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_TIP = 8;
const MIDDLE_KNUCKLE = 9;

/** With one hand in view, look for the other every so many frames. */
const SEARCH_EVERY = 5;
/** After losing one of two hands, keep looking for it on every frame this long. */
const BOTH_GRACE_MS = 500;

export interface HandSighting {
  /** Midway between thumb and index fingertip, normalized to the frame. */
  point: { x: number; y: number };
  /** Gap between those fingertips as a share of palm length: 0 is touching. */
  gap: number;
}

/** What one camera frame says about your hands. */
export interface HandReading {
  hands: HandSighting[];
  detectMs: number;
}

const distance = (a: Landmark, b: Landmark): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export const createHandDetector = async (
  inWorker: boolean,
): Promise<(frame: ImageBitmap, timestampMs: number) => HandReading> => {
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE_URI, inWorker);
  const response = await fetch(HAND_LANDMARKER_MODEL, { cache: "force-cache" });
  if (!response.ok) throw new Error(`Hand model download failed: ${response.status}`);
  const model = new Uint8Array(await response.arrayBuffer());
  const create = (numHands: number): Promise<HandLandmarker> =>
    HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetBuffer: model.slice(), delegate: "CPU" },
      runningMode: "VIDEO",
      numHands,
    });
  // Searching for a second hand nearly doubles the work of following one. So with
  // one hand in view, a detector that only wants one does most of the frames.
  const forBoth = await create(2);
  const forOne = await create(1);
  let seen = 0;
  let sinceSearch = 0;
  let lastBoth = -Infinity;

  return (frame, timestampMs) => {
    const startedAt = performance.now();
    const alone = seen === 1 && timestampMs - lastBoth > BOTH_GRACE_MS;
    const search = !alone || ++sinceSearch >= SEARCH_EVERY;
    if (search) sinceSearch = 0;
    const { landmarks, worldLandmarks } = (search ? forBoth : forOne).detectForVideo(frame, timestampMs);
    seen = landmarks.length;
    if (seen === 2) lastBoth = timestampMs;
    const hands = landmarks.map((flat, i): HandSighting => {
      // Measured in 3D, so a pinch counts whichever way the hand is facing.
      const solid = worldLandmarks[i]!;
      const thumb = flat[THUMB_TIP]!;
      const index = flat[INDEX_TIP]!;
      return {
        point: { x: (thumb.x + index.x) / 2, y: (thumb.y + index.y) / 2 },
        gap: distance(solid[THUMB_TIP]!, solid[INDEX_TIP]!) / distance(solid[WRIST]!, solid[MIDDLE_KNUCKLE]!),
      };
    });
    return { hands, detectMs: performance.now() - startedAt };
  };
};
