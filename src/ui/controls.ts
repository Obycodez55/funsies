import { IS_TOUCH } from "../shared/device";
import { recall, remember } from "../shared/memory";

const KEYS: Array<[string, string]> = IS_TOUCH
  ? [
      ["Drag", "Move through space"],
      ["Tap a planet", "Fly to it"],
      ["Drag a planet", "Spin it"],
      ["Two fingers", "Zoom"],
      ["Your head", "Look around"],
    ]
  : [
      ["Drag", "Move through space"],
      ["Click a planet", "Fly to it"],
      ["Drag a planet", "Spin it"],
      ["Scroll", "Zoom"],
      ["Arrow keys", "Jump between planets"],
      ["+  −", "Zoom"],
      ["0", "Back to the start"],
      ["[  ]", "Depth strength"],
      ["Your head", "Look around"],
      ["Your hands", "Pinch to grab, both to zoom"],
    ];

/** Buttons hide after this long without the mouse, a finger or a key. */
const IDLE_MS = 3500;

/** The corner buttons: hand control on or off, and a list of controls for when you forget. */
export const createControls = (parent: HTMLElement, onHands: (on: boolean) => void) => {
  // Off on phones: you are holding it, and following hands is what heats it most.
  const saved = recall("hands");
  let hands = saved ? saved === "on" : !IS_TOUCH;
  let camera = true;

  const bar = document.createElement("div");
  bar.className = "controls-bar";
  const button = (className: string): HTMLButtonElement => {
    const element = document.createElement("button");
    element.type = "button";
    element.className = className;
    bar.appendChild(element);
    return element;
  };
  const helpButton = button("round-button");
  helpButton.textContent = "?";
  helpButton.setAttribute("aria-label", "Controls");
  const handsButton = button("hands-button");
  const showHands = (): void => {
    handsButton.textContent = !camera ? "Hand control needs your camera" : hands ? "Hand control on" : "Hand control off";
    handsButton.disabled = !camera;
    handsButton.setAttribute("aria-pressed", String(hands && camera));
    document.body.classList.toggle("hands-off", !hands || !camera);
  };

  const panel = document.createElement("dl");
  panel.className = "help-panel";
  for (const [key, what] of KEYS) {
    const term = document.createElement("dt");
    term.textContent = key;
    const detail = document.createElement("dd");
    detail.textContent = what;
    panel.append(term, detail);
  }
  parent.append(panel, bar);

  const setHelp = (open: boolean): void => {
    panel.classList.toggle("visible", open);
    helpButton.setAttribute("aria-expanded", String(open));
  };
  const toggleHands = (): void => {
    if (!camera) return;
    hands = !hands;
    remember("hands", hands ? "on" : "off");
    showHands();
    onHands(hands);
  };
  helpButton.addEventListener("click", () => {
    setHelp(!panel.classList.contains("visible"));
    helpButton.blur(); // so a later Space or Enter doesn't press it again
  });
  handsButton.addEventListener("click", () => {
    toggleHands();
    handsButton.blur();
  });

  let timer = 0;
  const wake = (): void => {
    document.body.classList.remove("idle");
    window.clearTimeout(timer);
    timer = window.setTimeout(() => document.body.classList.add("idle"), IDLE_MS);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.repeat) return;
    if (event.key === "?") setHelp(!panel.classList.contains("visible"));
    else if (event.key === "Escape") setHelp(false);
    else if (event.key.toLowerCase() === "h") toggleHands();
  };
  const onPress = (event: PointerEvent): void => {
    if (!bar.contains(event.target as Node)) setHelp(false);
  };
  const wakers = ["pointermove", "pointerdown", "keydown"] as const;
  for (const type of wakers) window.addEventListener(type, wake);
  window.addEventListener("keydown", onKey);
  window.addEventListener("pointerdown", onPress);
  showHands();
  wake();

  return {
    get hands(): boolean {
      return hands;
    },
    /** Without a camera there are no hands to follow. */
    setCamera(available: boolean): void {
      if (available === camera) return;
      camera = available;
      showHands();
    },
    destroy(): void {
      window.clearTimeout(timer);
      for (const type of wakers) window.removeEventListener(type, wake);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress);
      bar.remove();
      panel.remove();
    },
  };
};
