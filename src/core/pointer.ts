import type { Command, HandPose } from "../shared/types";

/** A press this short that barely moved is a click, not a drag. */
const CLICK_MS = 350;
const CLICK_PX = 9;
const KEY_ZOOM = 1.18;

interface Press {
  id: number;
  x: number;
  y: number;
  fromX: number;
  fromY: number;
  /** By the event's own clock: the first tap also builds the sound, which holds up whatever comes next. */
  at: number;
  moved: boolean;
  /** Hands are only believed to pinch once they have been seen open. */
  shown: boolean;
}

/**
 * Mouse, fingers and keyboard. A pressed mouse or finger stands in for a
 * pinching hand, so it takes hold of things by the same rules, and two fingers
 * zoom just as two hands do.
 */
export const createPointerControl = (surface: HTMLElement) => {
  // A finger keeps its place in this list while it is down, as hands do.
  const presses: Array<Press | null> = [null, null];
  let hover: { x: number; y: number } | null = null;
  let commands: Command[] = [];
  let usedAt = -Infinity;
  let pointedAt = -Infinity;

  const used = (pointing: boolean): void => {
    usedAt = performance.now();
    if (pointing) pointedAt = usedAt;
  };
  const toScreen = (x: number, y: number): { x: number; y: number } => ({
    x: (x / window.innerWidth) * 2 - 1,
    y: 1 - (y / window.innerHeight) * 2,
  });
  const slotOf = (event: PointerEvent): number => presses.findIndex((press) => press?.id === event.pointerId);

  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    used(true);
    const slot = presses.indexOf(null);
    if (slot < 0) return;
    surface.setPointerCapture(event.pointerId);
    const { clientX: x, clientY: y } = event;
    presses[slot] = { id: event.pointerId, x, y, fromX: x, fromY: y, at: event.timeStamp, moved: false, shown: false };
  };
  const onMove = (event: PointerEvent): void => {
    used(true);
    const press = presses[slotOf(event)];
    if (event.pointerType === "mouse") {
      hover = { x: event.clientX, y: event.clientY };
      // Some clicks, such as Control-click, never say when the button comes up.
      if (press && event.buttons === 0) presses[slotOf(event)] = null;
    }
    if (!press || event.buttons === 0) return;
    press.x = event.clientX;
    press.y = event.clientY;
    if (Math.hypot(press.x - press.fromX, press.y - press.fromY) > CLICK_PX) press.moved = true;
  };
  const onUp = (event: PointerEvent): void => {
    const slot = slotOf(event);
    const press = presses[slot];
    if (!press) return;
    used(true);
    presses[slot] = null;
    const alone = presses.every((other) => other === null);
    if (event.type === "pointerup" && alone && !press.moved && event.timeStamp - press.at < CLICK_MS) {
      commands.push({ type: "visit", ...toScreen(press.x, press.y) });
    }
  };
  const onLeave = (): void => {
    hover = null;
  };
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault(); // pinching a trackpad would zoom the page
    used(false);
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    commands.push({ type: "zoom", by: Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.0015)) });
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const command = ({
      ArrowLeft: { type: "hop", x: -1, y: 0 },
      ArrowRight: { type: "hop", x: 1, y: 0 },
      ArrowUp: { type: "hop", x: 0, y: 1 },
      ArrowDown: { type: "hop", x: 0, y: -1 },
      "+": { type: "zoom", by: KEY_ZOOM },
      "=": { type: "zoom", by: KEY_ZOOM },
      "-": { type: "zoom", by: 1 / KEY_ZOOM },
      "0": { type: "home" },
      Home: { type: "home" },
      Enter: { type: "enter" },
      Escape: { type: "back" },
      Backspace: { type: "back" },
    } as Record<string, Command>)[event.key];
    if (!command) return;
    event.preventDefault();
    used(false);
    // Holding an arrow would race across the whole map.
    if (command.type !== "hop" || !event.repeat) commands.push(command);
  };

  surface.addEventListener("pointerdown", onDown);
  surface.addEventListener("pointermove", onMove);
  surface.addEventListener("pointerup", onUp);
  surface.addEventListener("pointercancel", onUp);
  surface.addEventListener("pointerleave", onLeave);
  surface.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKey);

  return {
    /** Seconds since the mouse, a finger or a key last did anything. */
    idleFor: (): number => (performance.now() - usedAt) / 1000,
    /** Seconds since the mouse or a finger did; 0 while one is down. */
    pointerIdleFor: (): number => (presses.some(Boolean) ? 0 : (performance.now() - pointedAt) / 1000),

    hands(): Array<HandPose | null> {
      const hands = presses.map((press): HandPose | null => {
        if (!press) return null;
        const pinching = press.shown;
        press.shown = true;
        return { ...toScreen(press.x, press.y), pinching, seen: true };
      });
      if (hover && !hands[0]) hands[0] = { ...toScreen(hover.x, hover.y), pinching: false, seen: true };
      return hands;
    },

    takeCommands(): Command[] {
      const taken = commands;
      commands = [];
      return taken;
    },

    dispose(): void {
      surface.removeEventListener("pointerdown", onDown);
      surface.removeEventListener("pointermove", onMove);
      surface.removeEventListener("pointerup", onUp);
      surface.removeEventListener("pointercancel", onUp);
      surface.removeEventListener("pointerleave", onLeave);
      surface.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    },
  };
};
