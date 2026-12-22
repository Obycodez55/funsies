import {
  FaceLandmarker,
  FilesetResolver,
  type FaceLandmarkerResult,
} from "@mediapipe/tasks-vision";
import {
  DEFAULT_HEAD_Z_CM,
  HEAD_X_MAX_CM,
  HEAD_Y_MAX_CM,
  MAX_HEAD_Z_CM,
  MEDIAPIPE_WASM_BASE_URI,
  MIN_HEAD_Z_CM,
  ONE_EURO_BETA,
  ONE_EURO_D_CUTOFF,
  ONE_EURO_MIN_CUTOFF,
  TRACKER_CALIBRATION_FRAMES,
  TRACKER_TARGET_FPS,
  WEBCAM_HFOV_DEG,
} from "../shared/constants";
import type { FrameState, HeadPose, TrackerStatus } from "../shared/types";
import { clamp, OneEuroFilter } from "../shared/math";

const FACE_LANDMARKER_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

const LANDMARK_INDEX = {
  leftEyeOuter: 33,
  rightEyeOuter: 263,
} as const;

const createDefaultFrameState = (): FrameState => ({
  rawHeadPose: null,
  headPose: null,
  trackerStatus: "idle",
});

interface EyePoint {
  x: number;
  y: number;
  z: number;
}

/**
 * Distance between the eyes in units of frame width. Landmark x and z are
 * normalized by frame width but y by frame height, so y must be rescaled:
 * otherwise tilting your head stretches the distance and reads as leaning in.
 * Including z keeps it steady when you turn your head.
 */
export const measureEyeDistance = (left: EyePoint, right: EyePoint, videoAspect: number): number =>
  Math.hypot(right.x - left.x, (right.y - left.y) * videoAspect, right.z - left.z);

interface CalibrationSample {
  eyeDistance: number;
  midX: number;
  midY: number;
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
};

/**
 * Webcam → head position in physical cm, screen plane at z=0.
 *
 * Depth comes from apparent eye distance against a baseline captured during a
 * short calibration window (the first ~0.7s of stable tracking). The baseline
 * is FIXED after calibration — the old implementation drifted it toward the
 * current reading, which meant leaning in slowly decayed back to neutral.
 *
 * x/y are recovered with a pinhole model: the face's normalized offset from
 * its calibrated neutral position, scaled by the camera's view width at the
 * estimated depth. All three channels go through a 1-euro filter.
 */
export class HeadTracker {
  private videoElement: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private faceLandmarker: FaceLandmarker | null = null;
  private frameState: FrameState = createDefaultFrameState();
  private rafId = 0;
  private lastProcessTs = 0;
  private lastVideoTime = -1;

  private calibrationSamples: CalibrationSample[] = [];
  private baselineEyeDistance: number | null = null;
  private neutralMidX = 0.5;
  private neutralMidY = 0.5;

  private filterX = new OneEuroFilter(ONE_EURO_MIN_CUTOFF, ONE_EURO_BETA, ONE_EURO_D_CUTOFF);
  private filterY = new OneEuroFilter(ONE_EURO_MIN_CUTOFF, ONE_EURO_BETA, ONE_EURO_D_CUTOFF);
  private filterZ = new OneEuroFilter(ONE_EURO_MIN_CUTOFF, ONE_EURO_BETA, ONE_EURO_D_CUTOFF);
  private lastPoseTs = 0;

  /** Raw tracker timings, read by the dev measurement tool. */
  readonly diagnostics = { poseId: 0, detectMs: 0, rollDeg: 0, video: "" };

  async start(): Promise<void> {
    if (this.rafId !== 0) {
      return;
    }

    try {
      this.setStatus("initializing");
      await this.initVideo();
      await this.initLandmarker();
    } catch (error) {
      // dispose() resets the status, so work out what went wrong first.
      const denied = this.frameState.trackerStatus === "permission-denied";
      this.dispose();
      this.setStatus(denied ? "permission-denied" : "error");
      throw error;
    }

    const tick = (): void => {
      this.processFrame();
      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.rafId !== 0) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  dispose(): void {
    this.stop();
    this.faceLandmarker?.close();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.videoElement?.remove();
    this.faceLandmarker = null;
    this.stream = null;
    this.videoElement = null;
    this.calibrationSamples = [];
    this.baselineEyeDistance = null;
    this.lastProcessTs = 0;
    this.lastVideoTime = -1;
    this.resetFilters();
    this.frameState = createDefaultFrameState();
  }

  getFrameState(): FrameState {
    return this.frameState;
  }

  private resetFilters(): void {
    this.filterX.reset();
    this.filterY.reset();
    this.filterZ.reset();
    this.lastPoseTs = 0;
  }

  private setStatus(status: TrackerStatus): void {
    this.frameState = {
      ...this.frameState,
      trackerStatus: status,
    };
  }

  private async initVideo(): Promise<void> {
    const video = document.createElement("video");
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    video.style.position = "fixed";
    video.style.opacity = "0";
    video.style.pointerEvents = "none";
    video.style.width = "1px";
    video.style.height = "1px";
    document.body.appendChild(video);
    this.videoElement = video; // stored now so dispose() cleans up if a later step fails

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
    } catch (error) {
      // Anything else (no camera, camera in use) is not the user saying no.
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        this.setStatus("permission-denied");
      }
      throw error;
    }

    video.srcObject = this.stream;
    await video.play();
  }

  private async initLandmarker(): Promise<void> {
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE_URI);
    this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL,
      },
      runningMode: "VIDEO",
      numFaces: 2,
    });
  }

  private processFrame(): void {
    if (!this.videoElement || !this.faceLandmarker) {
      return;
    }

    const now = performance.now();
    const minInterval = 1000 / TRACKER_TARGET_FPS;
    const hasNewVideoFrame = this.videoElement.currentTime !== this.lastVideoTime;
    if (now - this.lastProcessTs < minInterval || !hasNewVideoFrame) {
      return;
    }

    this.lastProcessTs = now;
    this.lastVideoTime = this.videoElement.currentTime;

    const result = this.faceLandmarker.detectForVideo(this.videoElement, now);
    this.diagnostics.detectMs = performance.now() - now;
    this.diagnostics.poseId += 1;
    this.diagnostics.video = `${this.videoElement.videoWidth}x${this.videoElement.videoHeight}`;
    this.updateStateFromResult(result, now);
  }

  private clearFace(status: TrackerStatus): void {
    this.resetFilters();
    this.frameState = {
      rawHeadPose: null,
      headPose: null,
      trackerStatus: status,
    };
  }

  private updateStateFromResult(result: FaceLandmarkerResult, nowMs: number): void {
    const faceCount = result.faceLandmarks.length;

    if (faceCount === 0) {
      this.clearFace("no-face");
      return;
    }

    if (faceCount > 1) {
      this.clearFace("multi-face");
      return;
    }

    const landmarks = result.faceLandmarks[0];
    const leftEye = landmarks?.[LANDMARK_INDEX.leftEyeOuter];
    const rightEye = landmarks?.[LANDMARK_INDEX.rightEyeOuter];
    if (!leftEye || !rightEye) {
      this.clearFace("no-face");
      return;
    }

    const videoAspect =
      this.videoElement && this.videoElement.videoWidth > 0
        ? this.videoElement.videoHeight / this.videoElement.videoWidth
        : 0.5625;
    const eyeDistance = measureEyeDistance(leftEye, rightEye, videoAspect);
    this.diagnostics.rollDeg =
      (Math.atan2((rightEye.y - leftEye.y) * videoAspect, rightEye.x - leftEye.x) * 180) / Math.PI;
    if (eyeDistance <= 0.0001) {
      this.clearFace("no-face");
      return;
    }

    const midX = (leftEye.x + rightEye.x) / 2;
    const midY = (leftEye.y + rightEye.y) / 2;

    // Calibration window: user is assumed roughly centred at DEFAULT_HEAD_Z_CM.
    if (this.baselineEyeDistance === null) {
      this.calibrationSamples.push({ eyeDistance, midX, midY });
      if (this.calibrationSamples.length >= TRACKER_CALIBRATION_FRAMES) {
        this.baselineEyeDistance = median(this.calibrationSamples.map((s) => s.eyeDistance));
        this.neutralMidX = median(this.calibrationSamples.map((s) => s.midX));
        this.neutralMidY = median(this.calibrationSamples.map((s) => s.midY));
        this.calibrationSamples = [];
      }
      // Hold neutral while calibrating so there's no jump when tracking begins.
      const neutral: HeadPose = {
        x: 0,
        y: 0,
        z: DEFAULT_HEAD_Z_CM,
        confidence: 0.5,
        faceCount,
      };
      this.frameState = {
        rawHeadPose: neutral,
        headPose: neutral,
        trackerStatus: "tracking",
      };
      return;
    }

    // Depth: apparent size is inversely proportional to distance.
    const z = clamp(
      DEFAULT_HEAD_Z_CM * (this.baselineEyeDistance / eyeDistance),
      MIN_HEAD_Z_CM,
      MAX_HEAD_Z_CM,
    );

    // Pinhole model: normalized image offset → physical cm at the estimated depth.
    // The raw webcam image is unmirrored, so moving right decreases image x.
    const hfovRad = (WEBCAM_HFOV_DEG * Math.PI) / 180;
    const viewWidthCm = 2 * z * Math.tan(hfovRad / 2);
    const viewHeightCm = viewWidthCm * videoAspect;

    const x = clamp((this.neutralMidX - midX) * viewWidthCm, -HEAD_X_MAX_CM, HEAD_X_MAX_CM);
    const y = clamp((this.neutralMidY - midY) * viewHeightCm, -HEAD_Y_MAX_CM, HEAD_Y_MAX_CM);

    const rawPose: HeadPose = { x, y, z, confidence: 1, faceCount };

    const dt = this.lastPoseTs > 0 ? (nowMs - this.lastPoseTs) / 1000 : 0;
    this.lastPoseTs = nowMs;
    const filteredPose: HeadPose = {
      x: this.filterX.filter(x, dt),
      y: this.filterY.filter(y, dt),
      z: this.filterZ.filter(z, dt),
      confidence: 1,
      faceCount,
    };

    this.frameState = {
      rawHeadPose: rawPose,
      headPose: filteredPose,
      trackerStatus: "tracking",
    };
  }
}
