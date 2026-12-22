import { IS_TOUCH } from "../shared/device";
import type { FrameState } from "../shared/types";

interface OverlayApi {
  update(frameState: FrameState, fps: number): void;
  /** A message is on screen right now. */
  readonly busy: boolean;
  /** Something more pressing than the camera to say; null goes back to normal. */
  setNotice(message: string | null): void;
  toggleDebug(): void;
  destroy(): void;
}

const formatNum = (value: number | undefined): string =>
  typeof value === "number" ? value.toFixed(2) : "-";

const NO_FACE_GRACE_MS = 1200;
/** Say it once, then get out of the way. */
const MESSAGE_MS = 6000;

/**
 * Two layers: a minimal status toast the player actually sees, and a debug
 * panel (raw tracker numbers) hidden behind ?debug=1 or the "d" key.
 */
export const createOverlay = (parent: HTMLElement, debugVisible: boolean): OverlayApi => {
  const debugRoot = document.createElement("div");
  debugRoot.className = "debug-overlay";
  debugRoot.style.display = debugVisible ? "" : "none";
  parent.appendChild(debugRoot);

  const toast = document.createElement("div");
  toast.className = "hud-toast";
  parent.appendChild(toast);

  let showDebug = debugVisible;
  let noFaceSince = 0;
  let currentMessage = "";
  let hideAt = 0;
  let notice: string | null = null;

  const setMessage = (message: string): void => {
    if (message === currentMessage) {
      if (performance.now() > hideAt) toast.classList.remove("visible");
      return;
    }
    currentMessage = message;
    hideAt = performance.now() + MESSAGE_MS;
    if (message === "") {
      toast.classList.remove("visible");
    } else {
      toast.textContent = message;
      toast.classList.add("visible");
    }
  };

  const messageFor = (frameState: FrameState): string => {
    if (frameState.trackerStatus !== "no-face") noFaceSince = 0;
    switch (frameState.trackerStatus) {
      case "permission-denied":
        return IS_TOUCH
          ? "No camera, so drag to explore. Allow it and reload to look around with your head."
          : "No camera, so your mouse looks around. Allow it and reload to use your head.";
      case "error":
        return IS_TOUCH ? "Head tracking didn't start. Drag to explore." : "Head tracking didn't start. Your mouse looks around instead.";
      case "idle":
      case "initializing":
        return IS_TOUCH ? "Head tracking is loading. Drag to explore meanwhile." : "Head tracking is loading. Look around with your mouse meanwhile.";
      case "no-face": {
        const now = performance.now();
        if (noFaceSince === 0) noFaceSince = now;
        return now - noFaceSince > NO_FACE_GRACE_MS && !frameState.active ? "Waiting for you…" : currentMessage;
      }
      case "tracking":
        return (frameState.headPose?.confidence ?? 1) < 1 ? "Hold steady a moment…" : "";
    }
  };

  return {
    update(frameState, fps) {
      setMessage(notice ?? messageFor(frameState));

      if (!showDebug) return;
      const raw = frameState.rawHeadPose;
      const smooth = frameState.headPose;
      debugRoot.innerHTML = [
        `<div><strong>Status:</strong> ${frameState.trackerStatus}</div>`,
        `<div><strong>FPS:</strong> ${fps.toFixed(1)}</div>`,
        `<div><strong>Raw:</strong> x=${formatNum(raw?.x)} y=${formatNum(raw?.y)} z=${formatNum(raw?.z)} c=${formatNum(raw?.confidence)} faces=${raw?.faceCount ?? 0}</div>`,
        `<div><strong>Smooth:</strong> x=${formatNum(smooth?.x)} y=${formatNum(smooth?.y)} z=${formatNum(smooth?.z)} c=${formatNum(smooth?.confidence)} faces=${smooth?.faceCount ?? 0}</div>`,
      ].join("");
    },
    get busy() {
      return toast.classList.contains("visible");
    },
    setNotice(message) {
      notice = message;
    },
    toggleDebug() {
      showDebug = !showDebug;
      debugRoot.style.display = showDebug ? "" : "none";
    },
    destroy() {
      debugRoot.remove();
      toast.remove();
    },
  };
};
