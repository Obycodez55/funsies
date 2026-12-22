import type { FrameState } from "../shared/types";

interface OverlayApi {
  update(frameState: FrameState, fps: number): void;
  toggleDebug(): void;
  destroy(): void;
}

const formatNum = (value: number | undefined): string =>
  typeof value === "number" ? value.toFixed(2) : "-";

const NO_FACE_GRACE_MS = 1200;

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

  const setMessage = (message: string): void => {
    if (message === currentMessage) return;
    currentMessage = message;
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
        return "The window needs your eyes — allow camera access and reload.";
      case "error":
        return "Camera unavailable — add ?sim=mouse to the URL to explore with the pointer.";
      case "idle":
      case "initializing":
        return "Opening the window…";
      case "multi-face":
        return "Only one pair of eyes at a time 👀";
      case "no-face": {
        const now = performance.now();
        if (noFaceSince === 0) noFaceSince = now;
        return now - noFaceSince > NO_FACE_GRACE_MS ? "Waiting for you…" : currentMessage;
      }
      case "tracking":
        return (frameState.headPose?.confidence ?? 1) < 1 ? "Hold steady a moment…" : "";
    }
  };

  return {
    update(frameState, fps) {
      setMessage(messageFor(frameState));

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
