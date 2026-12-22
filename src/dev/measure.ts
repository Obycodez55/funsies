import type { HeadTracker } from "../core/tracker";
import type { RendererRuntime } from "../core/renderer";
import type { FrameState } from "../shared/types";

/**
 * Dev-only guided measurement (?measure=1). Prompts you through a set of head
 * movements, logs numbers for every frame, and hands them to the dev server,
 * which writes .measure/latest.json. Numbers only: no camera images are kept.
 */
const STEPS = [
  { id: "settle", seconds: 3, text: "Sit normally and look at the screen" },
  { id: "still", seconds: 6, text: "Stay still" },
  { id: "tilt-left", seconds: 4, text: "Tilt your head to the left and hold" },
  { id: "tilt-right", seconds: 4, text: "Tilt your head to the right and hold" },
  { id: "upright", seconds: 3, text: "Head straight again" },
  { id: "lean-in", seconds: 5, text: "Lean in close and hold" },
  { id: "lean-back", seconds: 5, text: "Lean back and hold" },
  { id: "sway-slow", seconds: 8, text: "Sway slowly left and right" },
  { id: "sway-fast", seconds: 5, text: "Now sway quickly" },
] as const;

const COLUMNS = [
  "step", "t", "dtMs", "cpuMs", "dpr", "tracking", "poseId", "detectMs", "rollDeg",
  "rawX", "rawY", "rawZ", "x", "y", "z", "camX", "camZ",
] as const;

const round = (v: number | undefined | null): number | null =>
  typeof v === "number" ? Math.round(v * 1000) / 1000 : null;

export const createMeasurement = (runtime: RendererRuntime, tracker: HeadTracker) => {
  const prompt = document.createElement("div");
  prompt.className = "hud-toast visible";
  prompt.style.cssText = "bottom:auto;top:28px;font-size:20px;max-width:90vw";
  prompt.textContent = "Measurement starts once your face is found";
  document.body.appendChild(prompt);

  const rows: Array<Array<number | string | null>> = [];
  let step = -1;
  let stepLeft = 0;
  let t = 0;
  let done = false;

  import.meta.hot?.on("funsies:measure-saved", (r: { ok: boolean }) => {
    prompt.textContent = r.ok
      ? "All done. The numbers are saved, so you can relax."
      : "Finished, but saving failed. Check the dev server's output.";
  });

  const finish = (): void => {
    done = true;
    prompt.textContent = "Saving…";
    const gl = runtime.ctx.renderer.getContext();
    const gpu = gl.getExtension("WEBGL_debug_renderer_info");
    import.meta.hot?.send("funsies:measure", {
      recordedAt: new Date().toISOString(),
      userAgent: navigator.userAgent,
      gpu: gpu ? String(gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL)) : null,
      viewport: { ...runtime.size, deviceDpr: window.devicePixelRatio },
      video: tracker.diagnostics.video,
      columns: COLUMNS,
      rows,
    });
  };

  return {
    /** Call once per rendered frame, after the camera has been placed. */
    update(dt: number, state: FrameState): void {
      if (done) return;
      if (step < 0 && (state.headPose?.confidence ?? 0) < 1) return;

      stepLeft -= dt;
      if (stepLeft <= 0) {
        step += 1;
        const next = STEPS[step];
        if (!next) {
          finish();
          return;
        }
        stepLeft = next.seconds;
        prompt.textContent = next.text;
      }

      t += dt;
      const { rawHeadPose: raw, headPose: pose } = state;
      const d = tracker.diagnostics;
      const cam = runtime.ctx.camera.position;
      rows.push([
        STEPS[step]!.id, round(t), round(dt * 1000), round(runtime.stats.cpuMs), runtime.size.dpr,
        state.trackerStatus === "tracking" ? 1 : 0, d.poseId, round(d.detectMs), round(d.rollDeg),
        round(raw?.x), round(raw?.y), round(raw?.z), round(pose?.x), round(pose?.y), round(pose?.z),
        round(cam.x), round(cam.z),
      ]);
    },
  };
};
