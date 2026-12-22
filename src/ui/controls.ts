import { IS_TOUCH } from "../shared/device";
import { recall, remember } from "../shared/memory";
import type { Guide } from "../shared/types";

/** Buttons hide after this long without the mouse, a finger or a key. */
const IDLE_MS = 3500;

/** The corner buttons: hand control on or off (or the camera, if you came in without it), and a list of controls for when you forget. */
export const createControls = (parent: HTMLElement, onHands: (on: boolean) => void, onCamera: () => void) => {
  // Off on phones: you are holding it, and following hands is what heats it most.
  const saved = recall("hands");
  let hands = saved ? saved === "on" : !IS_TOUCH;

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
  let camera = true;
  const showHands = (): void => {
    document.body.classList.toggle("hands-off", !hands || !camera);
    if (!camera) {
      handsButton.textContent = "Use my camera";
      handsButton.removeAttribute("aria-pressed");
      return;
    }
    handsButton.textContent = hands ? "Hand control on" : "Hand control off";
    handsButton.setAttribute("aria-pressed", String(hands));
  };

  const panel = document.createElement("dl");
  panel.className = "help-panel";
  let guide: Guide | null = null;
  parent.append(panel, bar);

  const setHelp = (open: boolean): void => {
    panel.classList.toggle("visible", open);
    helpButton.setAttribute("aria-expanded", String(open));
  };
  const toggleHands = (): void => {
    if (!camera) return onCamera();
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
    // On the first page only its own buttons work, so nothing else can ask for the camera.
    if (document.body.classList.contains("entering")) return;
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
      return hands && camera;
    },
    setGuide(to: Guide): void {
      if (to === guide) return;
      guide = to;
      panel.replaceChildren(...to.keys.flatMap(([key, what]) => {
        const term = document.createElement("dt");
        term.textContent = key;
        const detail = document.createElement("dd");
        detail.textContent = what;
        return [term, detail];
      }));
    },
    /** Whether the camera is in use, or about to be. Without it there are no hands to follow. */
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
