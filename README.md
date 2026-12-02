# Funsies

Head-tracked 3D in the browser. Your webcam follows where your head is, and the scene on screen shifts as you move, as if the monitor were a window you are looking through. Move left, right, up or down and nearby objects shift more than distant ones, so the scene seems to have real depth behind the glass.

## How it works

- **Tracking:** MediaPipe Face Landmarker finds your face in each webcam frame, and the app estimates where your head is in front of the screen.
- **Projection:** Three.js moves the camera to match your head and skews the projection (an off-axis frustum) every frame, so the edges of the screen stay fixed like a window frame.
- **One viewer:** the illusion only works for one point of view. With no face, or two faces, in frame, the scene stops following and the overlay says `no-face` or `multi-face`.

Tracking runs in the browser and the webcam video is not sent anywhere. The only outside requests are for the MediaPipe WASM files (jsDelivr) and the face model (Google Cloud Storage).

## Try it

There is no hosted version yet, so run it locally. You need a webcam, Node.js 20.19+ or 22.12+, and pnpm.

```bash
git clone https://github.com/Obycodez55/funsies.git
cd funsies
pnpm install
pnpm dev
```

Open the address Vite prints (http://localhost:5173 by default), allow camera access, and move your head. The space scene loads first. Press `T` for the plain test world and `S` to go back, or open `?world=test-world` directly.

## Developer notes

Foundational implementation for Funsies using vanilla Vite, TypeScript, Three.js, and MediaPipe Face Landmarker.

## Stack

- Vite + TypeScript
- Three.js
- `@mediapipe/tasks-vision`
- Package manager: `pnpm`

## MediaPipe Asset Strategy

This project intentionally uses CDN-hosted MediaPipe WASM assets to reduce setup friction:

- API/types from npm package: `@mediapipe/tasks-vision`
- WASM delivery via `wasmFilesBaseUri`:
  `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.34/wasm`

## Development

```bash
pnpm install
pnpm dev
```

## Production Build

```bash
pnpm build
pnpm preview
```

## Foundation Modules

- `src/core/tracker.ts` — webcam + Face Landmarker pipeline, smoothing, and face-count gating
- `src/core/camera.ts` — per-frame off-axis frustum projection update
- `src/core/renderer.ts` — renderer bootstrap, resize handling, and RAF loop
- `src/worlds/test-world.ts` — minimal validation world
- `src/ui/overlay.ts` — tracker/FPS diagnostics overlay

## Projection Units and Calibration Assumption

Current off-axis projection uses physical screen dimensions in cm:

- width: `53.0 cm`
- height: `29.8 cm` (16:9)

Head pose is normalized into the same approximate cm space. This is a practical default for foundation testing; a per-device calibration step can be added later.

## Smoke Test Checklist

1. Start app with `pnpm dev`.
2. Grant camera permission.
3. Verify single-face tracking state:
   - overlay status is `tracking`
   - moving head left/right/up/down shifts perspective naturally
4. Verify no-face behavior:
   - leave frame
   - overlay status changes to `no-face`
5. Verify multi-face lock:
   - show two faces in frame
   - overlay status changes to `multi-face`
6. Verify resize resilience:
   - resize browser window
   - canvas remains stable and rendering continues
