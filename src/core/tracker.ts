import {
  DEFAULT_HEAD_Z_CM,
  HEAD_X_MAX_CM,
  HEAD_Y_MAX_CM,
  MAX_HEAD_Z_CM,
  MIN_HEAD_Z_CM,
  ONE_EURO_BETA,
  ONE_EURO_D_CUTOFF,
  ONE_EURO_MIN_CUTOFF,
  TRACKER_CALIBRATION_FRAMES,
  WEBCAM_HFOV_DEG,
} from "../shared/constants";
import type { FrameState, HeadPose, TrackerStatus } from "../shared/types";
import { clamp, OneEuroFilter } from "../shared/math";
import type { EyePoint, FaceReading } from "./face-detector";
import { startFaceTracking, type Vision } from "./vision";

const createDefaultFrameState = (): FrameState => ({
  rawHeadPose: null,
  headPose: null,
  trackerStatus: "idle",
});

/**
 * Distance between the eyes in units of frame width. Landmark x and z are
 * normalized by frame width but y by frame height, so y must be rescaled:
 * otherwise tilting your head stretches the distance and reads as leaning in.
 * Including z keeps it steady when you turn your head.
 */
export const measureEyeDistance = (left: EyePoint, right: EyePoint, videoAspect: number): number =>
  Math.hypot(right.x - left.x, (right.y - left.y) * videoAspect, right.z - left.z);

/** With nobody there, look this often until someone comes back. */
const SEARCH_MS = 250;
const SEARCH_AFTER_MS = 3000;
/** While you sit still, every other camera picture will do. */
const CALM_MS = 55;
/** Always rest a little between readings, however slow the device. */
const REST_FACTOR = 1.3;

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
  private faces: Vision<"face"> | null = null;
  private reading = false;
  private frameState: FrameState = createDefaultFrameState();
  private rafId = 0;
  private lastVideoTime = -1;
  private nextReadAt = 0;
  private faceSeenAt = 0;
  /** Set while nothing is moving, to look half as often. */
  calm = false;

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
      this.faces = await startFaceTracking();
    } catch (error) {
      // dispose() resets the status, so work out what went wrong first.
      const denied = this.frameState.trackerStatus === "permission-denied";
      this.dispose();
      this.setStatus(denied ? "permission-denied" : "error");
      throw error;
    }

    const tick = (): void => {
      this.rafId = window.requestAnimationFrame(tick);
      void this.processFrame();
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
    this.faces?.close();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.videoElement?.remove();
    this.faces = null;
    this.reading = false;
    this.stream = null;
    this.videoElement = null;
    this.calibrationSamples = [];
    this.baselineEyeDistance = null;
    this.lastVideoTime = -1;
    this.resetFilters();
    this.frameState = createDefaultFrameState();
  }

  /** The live camera, once started, for anything else that needs to look. */
  get video(): HTMLVideoElement | null {
    return this.videoElement;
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
        // Small on purpose: detection shrinks the picture anyway.
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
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

  private async processFrame(): Promise<void> {
    const { videoElement: video, faces } = this;
    // One frame at a time. If detection falls behind, it skips to the newest.
    if (!video || !faces || this.reading || video.currentTime === this.lastVideoTime) {
      return;
    }
    if (performance.now() < this.nextReadAt) return;

    this.reading = true;
    this.lastVideoTime = video.currentTime;
    const capturedAt = performance.now();
    try {
      const frame = await createImageBitmap(video);
      const reading = await faces.read(frame, capturedAt);
      if (this.faces !== faces) return; // stopped while we waited
      this.diagnostics.detectMs = reading.detectMs;
      this.diagnostics.poseId += 1;
      this.diagnostics.video = `${video.videoWidth}x${video.videoHeight}`;
      this.updateStateFromReading(reading, capturedAt);
      if (reading.eyes) this.faceSeenAt = capturedAt;
      const searching = capturedAt - this.faceSeenAt > SEARCH_AFTER_MS;
      this.nextReadAt = capturedAt + (searching ? SEARCH_MS : Math.max(this.calm ? CALM_MS : 0, reading.detectMs * REST_FACTOR));
      this.reading = false;
    } catch (error) {
      if (this.faces !== faces) return;
      console.error(error);
      this.dispose();
      this.setStatus("error");
    }
  }

  private clearFace(status: TrackerStatus): void {
    this.resetFilters();
    this.frameState = {
      rawHeadPose: null,
      headPose: null,
      trackerStatus: status,
    };
  }

  private updateStateFromReading({ faceCount, eyes }: FaceReading, nowMs: number): void {
    if (faceCount === 0) {
      this.clearFace("no-face");
      return;
    }

    if (!eyes) {
      this.clearFace("no-face");
      return;
    }

    const { left: leftEye, right: rightEye } = eyes;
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
