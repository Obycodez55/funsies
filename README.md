# Funsies

Head-tracked 3D in the browser. Your webcam follows where your head is, and the scene on screen shifts as you move, as if the monitor were a window you are looking through. Move left, right, up or down and nearby objects shift more than distant ones, so the scene seems to have real depth behind the glass.

## How it works

- **Tracking:** MediaPipe Face Landmarker finds your face in each webcam frame, and the app estimates where your head is in front of the screen.
- **Projection:** Three.js moves the camera to match your head and skews the projection (an off-axis frustum) every frame, so the edges of the screen stay fixed like a window frame.
- **One viewer:** the illusion only works for one point of view. With several people in frame, it follows one of them. With nobody there, it stops following and rests.

Tracking runs in the browser and the webcam video is not sent anywhere. The only outside requests are for the MediaPipe WASM files (jsDelivr) and the face and hand models (Google Cloud Storage).

## Try it

Open **https://funsies.obycodez.com** on a computer with a webcam, press **Look through** and allow camera access. No webcam? Choose "use my mouse instead". The first visit downloads the tracking models, so it can take a minute on a slow connection.

To run it locally you need Node.js 20.19+ or 22.12+, and pnpm.

```bash
git clone https://github.com/Obycodez55/funsies.git
cd funsies
pnpm install
pnpm dev
```

Open the address Vite prints (http://localhost:5173 by default), press **Look through**, allow camera access, and move your head. `?start=1` skips the first page and goes straight into space. Press `T` for the plain test world and `S` to go back, or open `?world=test-world` directly.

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

The shapes of Ade and his sister are worked out ahead of time and kept in `src/kept`. After changing `src/worlds/ade-body.ts`, run `pnpm shapes` to make them again.

Pushing to `main` on GitHub puts the site live: Vercel builds it and serves it at funsies.obycodez.com.

## Foundation Modules

- `src/core/tracker.ts` — webcam to head position: calibrated pose estimation, 1-euro filtering, face-count gating
- `src/core/vision.ts` — runs face and hand detection in workers (`vision-worker.ts`), so they never hold up drawing
- `src/core/hand-tracker.ts` — webcam to hand position and pinch
- `src/worlds/grab.ts` — pinch to spin planets, throw asteroids and drag space itself
- `src/worlds/gestures.ts` — decides what your hands mean: one pinching holds, both pinching zoom. `G` switches between holding while you pinch and picking up with one pinch, dropping with the next
- `src/worlds/travel.ts` — where you have dragged space to, and which planet that brings forward
- `src/core/camera.ts` — puts the camera at your eyes and skews its view to the screen edges (the window illusion)
- `src/core/renderer.ts` — renderer bootstrap, resize handling, and RAF loop
- `src/worlds/space.ts` — the space world, a shallow box behind the screen
- `src/worlds/belt.ts` — the asteroid belt: it streams past, parts around your hand, and feeds the black hole
- `src/worlds/space-look.ts` — how space is painted: planet air and clouds, the Sun, rock, the Milky Way
- `src/worlds/island.ts` and the `island-*` files beside it — the island off Lagos that you fall to from Earth
- `src/worlds/island-photos.ts` — real sand, rock and bark for the island, a sharp set and a light one for phones. The photos are from [Poly Haven](https://polyhaven.com) (CC0): `coast_sand_01`, `damp_beach_sand`, `seaside_rock`, `mossy_rock`, `palm_bark`
- `src/worlds/island-models.ts` — boulders, driftwood, ferns, leaves, a shell, and the basket, game board and stools outside the house. The models are from [Poly Haven](https://polyhaven.com) (CC0), simplified and recoloured, with a lighter set for phones: `namaqualand_boulder_04`, `dead_tree_trunk`, `anthurium_botany_01`, `fern_02`, `wicker_basket_02`, `lambis_shell`, `sungka_board_02`, `wooden_stool_01`
- `src/core/island-sound.ts`, `src/core/island-recordings.ts` — the island's sound: a recorded sea, waterfall and birds, with generated ones standing in until they arrive, and everything else generated. The recordings are from [Freesound](https://freesound.org) (CC0): [Gentle Waves - Quiet Beach](https://freesound.org/people/amholma/sounds/376795/) by amholma, [Waterfall sound](https://freesound.org/people/Tom_Kaszuba/sounds/660259/) by Tom_Kaszuba, and [South Africa - St. Lucia Forest & Bird Ambience](https://freesound.org/people/EpicWizard/sounds/394291/) by EpicWizard. They have been filtered, looped and shortened
- `src/worlds/way-in.ts`, `src/worlds/curtain-glass.ts` — the way in through the lit window of the island house, and the curtain that blows across on the way
- `src/worlds/room.ts` and the `room-*` files beside it — Ade's room: its light, its things, and what you find on each visit
- `src/worlds/ade.ts` and the `ade-*` files, `src/worlds/sister.ts` — Ade and his little sister Ajoke: how they look, move and answer you. `src/worlds/bodies.ts` shapes them in a worker, so the island never stops for it
- `src/core/echo.ts`, `src/core/voices.ts` — Ade says back what you say in your own voice made high and small, and now and then gets it wrong. Ajoke copies him, higher still. The voices are made in a worker, so nothing stops for them. The microphone is off until you tap his ear and stops when you leave; nothing is saved, and nothing is sent unless you let him understand you
- `api/understand.ts`, `src/core/understand.ts`, `src/shared/asks.ts` — Ade does what you ask. If you agree, each thing you say goes through a small server function to Google's Gemini, which answers with one action from a fixed list. He copies you while he waits, and if no answer comes that is all he does. See "Letting Ade understand"
- `src/shared/clock.ts`, `src/shared/weather.ts` — the time of day follows your own clock until you move it, and one weather is shared by the island and the room. `src/worlds/island-rain.ts` draws the rain. What the children were doing is remembered on your device, so you find them still at it
- `src/worlds/prayers.ts`, `src/worlds/room-prayer.ts` — when the five prayers are, and how they are prayed
- `src/core/room-sound.ts` — the room's sound, generated apart from two recordings (both CC0): [R30-24-Rain on Roof and Concrete](https://freesound.org/people/craigsmith/sounds/486270/) by craigsmith, filtered and looped, and [The Adhan - Muslim Call to Prayer](https://commons.wikimedia.org/wiki/File:The_Adhan_-_Muslim_Call_to_Prayer_-_Aaqib_Azeez.mp3) recited by Aaqib Azeez, filtered but not cut
- `src/worlds/space-sights.ts` — stars, Io, Europa and Enceladus, the comet, black hole, galaxy and shooting stars
- `src/core/space-sound.ts` — generated sound for space, driven by head movement; phones get a lighter version
- `src/core/pointer.ts` — mouse, touch and keyboard, which take hold of things by the same rules as hands
- `src/shared/finds.ts` — the little surprises hidden in each place, and which ones you have found. Ajoke draws each one on the wall of the room (`src/worlds/room-secrets.ts`); the ones still to be found are a sheet with a single hint on it. Try a visit with the goat in it with `?visit=draw%2Bgoat`
- `src/worlds/goat.ts`, `src/worlds/space-danfo.ts`, `src/worlds/island-secrets.ts`, `src/worlds/thief.ts`, `src/worlds/fish-bus.ts`, `src/worlds/space-sandal.ts`, `src/shared/dizzy.ts` — the surprises themselves, with their sounds in `src/core/calls.ts`
- `src/shared/jupiter.ts`, `src/worlds/jupiter.ts`, `src/worlds/sea-jupiter.ts`, `src/worlds/space-kite.ts` — one small story that runs through every place. How far it has got is remembered on your device: to start it again, remove `funsies:jupiter` from the site's local storage
- `src/worlds/space-pluto.ts` — Pluto, a long way out
- `src/shared/dates.ts`, `src/worlds/island-fireworks.ts` — a few days of the year look different. Try one with `?date=2027-01-01T00:05&hour=0.1`
- `src/shared/washing.ts`, `src/worlds/island-washing.ts`, `src/worlds/room-washing.ts` — the washing line. What happens to each piece on the island is remembered, and the room shows it. Try it with `?rain=1`
- `src/worlds/fidgets.ts` — once you have gone quiet, one thing at a time stirs by itself, so you see there is something to try before any tip says so
- `src/ui/hints.ts`, `src/ui/controls.ts` — short tips that stop once you know them, and the corner buttons
- `src/worlds/test-world.ts` — minimal validation world
- `src/ui/tab-title.ts` — what the browser tab says while you are looking at another one
- `src/ui/overlay.ts` — tracker/FPS diagnostics overlay

## Letting Ade understand

It is on at funsies.obycodez.com, for grown-up friends who are sent the link. To turn it off, remove `ADE_UNDERSTANDS` and `GEMINI_API_KEY` in Vercel and deploy again. To use it on your own computer, copy `.env.example` to `.env.local`, put a Gemini key in it, and run `pnpm dev`. Then tap Ade's ear and choose "Let him understand". `/voice-test.html` counts how often he gets it right with your voice. `/voice-sound.html` plays your voice back at four heights, for choosing how Ade sounds.

Before sharing it any wider:

- **Gemini is for adults only.** [Google's terms](https://ai.google.dev/gemini-api/terms) don't allow it in anything people under 18 are likely to use, paid or not. That is fine for grown-up friends, not for everyone. For that, replace `askGemini` in `api/understand.ts`, the only place that knows about Gemini.
- Change the words in `src/ui/voice-choice.ts` to say who gets the recording and what they do with it.
- Add a rate limit for `/api/understand` in Vercel's firewall. The limits in the function are kept separately by each copy of it.
- Set a spending limit with whoever provides the AI.
- It needs the key and `ADE_UNDERSTANDS=1` in Vercel, set before deploying.

## Projection Model

World convention: 1 unit = 1 cm, the screen plane is z=0 with the viewport
rectangle centred on the origin, and scenes live mostly behind it (z < 0). Every frame
the camera is placed at the head's physical position and the frustum is skewed
so the near plane maps exactly onto the screen rectangle. The physical viewport
size is known for MacBook Pro screens and otherwise assumes 96 CSS px/inch (set
`?screencm=<screen width>` to correct it). `[` and `]` or `?strength=` change
how strongly the view reacts (1 = physically exact). The tracker calibrates its neutral
pose over the first ~0.7s of stable tracking, so sit naturally when granting
camera access.

## Mouse Simulation

Append `?sim=mouse` to drive the head pose with the pointer (wheel = lean
in/out) — useful for testing the projection without a webcam.

## Smoke Test Checklist

1. Start app with `pnpm dev`.
2. Grant camera permission.
3. Verify single-face tracking state:
   - overlay status is `tracking`
   - moving head left/right/up/down shifts perspective naturally
4. Verify no-face behavior:
   - leave frame
   - overlay status changes to `no-face`
5. Verify mouse, keyboard and touch:
   - drag space, click a planet, scroll, press the arrow keys
   - hand markers disappear while you use the mouse and come back after
6. Verify resize resilience:
   - resize browser window
   - canvas remains stable and rendering continues
