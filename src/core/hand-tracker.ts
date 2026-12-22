import { OneEuroFilter } from "../shared/math";
import type { HandPose } from "../shared/types";
import type { HandSighting } from "./hand-detector";
import { startVisionWorker, type Vision } from "./vision";

/** The middle of the camera's view covers the whole screen, so you needn't reach. */
const REACH = 1.4;
/** Two limits, so a pinch that is only just closed doesn't flicker. */
const PINCH_CLOSED = 0.32;
const PINCH_OPEN = 0.5;
/** Fast hands blur and vanish for a frame or two; hold on that long. */
const LOST_GRACE_MS = 250;

/** Two sightings closer than this, as a share of the frame, are one hand seen twice. */
const SAME_HAND = 0.06;

interface Slot {
  hand: HandPose | null;
  lastSeen: number;
  filterX: OneEuroFilter;
  filterY: OneEuroFilter;
}

/** Follows both hands on the head tracker's camera. */
export class HandTracker {
  private vision: Vision<"hand"> | null = null;
  /** Each hand keeps its place in this list for as long as it stays in view. */
  private slots: Slot[] = [0, 1].map(() => ({
    hand: null,
    lastSeen: 0,
    filterX: new OneEuroFilter(1.5, 2, 1),
    filterY: new OneEuroFilter(1.5, 2, 1),
  }));
  private rafId = 0;
  private reading = false;
  private lastVideoTime = -1;
  private stopped = false;

  readonly diagnostics = { readings: 0, detectMs: 0, gap: 1 };

  async start(video: HTMLVideoElement): Promise<void> {
    // Unlike faces, there is no fallback on the page: hands are a bonus, and
    // not worth making the picture stutter for.
    const vision = await startVisionWorker("hand");
    if (this.stopped) return vision.close();
    this.vision = vision;
    const tick = (): void => {
      this.rafId = window.requestAnimationFrame(tick);
      void this.processFrame(video);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  getHands(): Array<HandPose | null> {
    return this.slots.map((slot) => slot.hand);
  }

  dispose(): void {
    this.stopped = true;
    window.cancelAnimationFrame(this.rafId);
    this.vision?.close();
    this.vision = null;
    for (const slot of this.slots) slot.hand = null;
  }

  private async processFrame(video: HTMLVideoElement): Promise<void> {
    if (!this.vision || this.reading || video.readyState < 2 || video.currentTime === this.lastVideoTime) return;
    this.reading = true;
    this.lastVideoTime = video.currentTime;
    const capturedAt = performance.now();
    try {
      const { hands, detectMs } = await this.vision.read(await createImageBitmap(video), capturedAt);
      this.diagnostics.readings += 1;
      this.diagnostics.detectMs = detectMs;
      this.diagnostics.gap = hands[0]?.gap ?? 1;
      this.updateHands(hands, capturedAt);
      this.reading = false;
    } catch (error) {
      if (this.stopped) return;
      console.warn("Hand tracking stopped.", error);
      this.dispose();
    }
  }

  private updateHands(sightings: HandSighting[], at: number): void {
    const [a, b] = sightings;
    const doubled = a && b && Math.hypot(a.point.x - b.point.x, a.point.y - b.point.y) < SAME_HAND;
    const found = (doubled ? [a] : sightings).map(({ point, gap }) => ({
      // Mirrored, so your right hand is on the right of the screen.
      x: (0.5 - point.x) * 2 * REACH,
      y: (0.5 - point.y) * 2 * REACH,
      gap,
    }));

    // Match each hand to whichever it was closest to last time, best pairing first.
    const from = (slot: Slot, i: number): number =>
      slot.hand && found[i] ? Math.hypot(slot.hand.x - found[i].x, slot.hand.y - found[i].y) : found[i] ? 10 : 100;
    const [first, second] = [this.slots[0]!, this.slots[1]!];
    const swapped = from(first, 1) + from(second, 0) < from(first, 0) + from(second, 1);
    this.updateSlot(first, found[swapped ? 1 : 0], at);
    this.updateSlot(second, found[swapped ? 0 : 1], at);
  }

  private updateSlot(slot: Slot, found: { x: number; y: number; gap: number } | undefined, at: number): void {
    if (!found) {
      if (slot.hand && at - slot.lastSeen > LOST_GRACE_MS) slot.hand = null;
      else if (slot.hand) slot.hand = { ...slot.hand, seen: false };
      return;
    }
    if (!slot.hand) {
      slot.filterX.reset();
      slot.filterY.reset();
    }
    const dt = (at - slot.lastSeen) / 1000;
    slot.lastSeen = at;
    slot.hand = {
      x: slot.filterX.filter(found.x, dt),
      y: slot.filterY.filter(found.y, dt),
      pinching: found.gap < (slot.hand?.pinching ? PINCH_OPEN : PINCH_CLOSED),
      seen: true,
    };
  }
}
