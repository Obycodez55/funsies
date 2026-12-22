import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { MEDIAPIPE_WASM_BASE_URI } from "../shared/constants";

const FACE_LANDMARKER_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

const LEFT_EYE_OUTER = 33;
const RIGHT_EYE_OUTER = 263;

export interface EyePoint {
  x: number;
  y: number;
  z: number;
}

/** What one camera frame says about who is looking. */
export interface FaceReading {
  faceCount: number;
  /** Outer eye corners of the first face, normalized to the frame. */
  eyes: { left: EyePoint; right: EyePoint } | null;
  detectMs: number;
}

export type DetectFace = (frame: ImageBitmap, timestampMs: number) => FaceReading;

/** Runs in the tracking worker, or on the page where workers can't do it. */
export const createFaceDetector = async (inWorker: boolean): Promise<DetectFace> => {
  // Module workers can't load MediaPipe's classic script, so ask for the ES one.
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE_URI, inWorker);
  const landmarker = await FaceLandmarker.createFromOptions(vision, {
    // Not the GPU: at 120 fps it is busy drawing, and detection waiting its turn
    // there drops from 30 readings a second to 20.
    baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL, delegate: "CPU" },
    runningMode: "VIDEO",
    // Asking for two would search the whole picture again on every frame.
    numFaces: 1,
  });

  return (frame, timestampMs) => {
    const startedAt = performance.now();
    const { faceLandmarks } = landmarker.detectForVideo(frame, timestampMs);
    const left = faceLandmarks[0]?.[LEFT_EYE_OUTER];
    const right = faceLandmarks[0]?.[RIGHT_EYE_OUTER];
    return {
      faceCount: faceLandmarks.length,
      eyes:
        left && right
          ? { left: { x: left.x, y: left.y, z: left.z }, right: { x: right.x, y: right.y, z: right.z } }
          : null,
      detectMs: performance.now() - startedAt,
    };
  };
};
