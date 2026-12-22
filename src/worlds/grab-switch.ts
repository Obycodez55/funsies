import type { GrabMode } from "./gestures";

const STORAGE_KEY = "funsies:grab-mode";

const LABELS: Record<GrabMode, string> = {
  hold: "Pinch and hold",
  click: "Pinch to pick up, pinch to drop",
};

/** The button (and G key) that chooses how pinching works, remembered between visits. */
export const createGrabSwitch = () => {
  let mode: GrabMode = "hold";
  try {
    if (localStorage.getItem(STORAGE_KEY) === "click") mode = "click";
  } catch {
    // Storage can be blocked; the choice then lasts until you leave.
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className = "grab-switch";
  const key = document.createElement("kbd");
  key.textContent = "G";
  const label = document.createElement("span");
  button.append(label, key);
  const show = (): void => {
    label.textContent = LABELS[mode];
  };

  const toggle = (): void => {
    mode = mode === "hold" ? "click" : "hold";
    show();
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // As above.
    }
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key.toLowerCase() === "g" && !event.repeat && !event.metaKey && !event.ctrlKey) toggle();
  };

  button.addEventListener("click", () => {
    toggle();
    button.blur(); // so a later Space or Enter doesn't press it again
  });
  // With ?sim=mouse, a press anywhere else is a pinch.
  button.addEventListener("pointerdown", (event) => event.stopPropagation());
  window.addEventListener("keydown", onKey);
  show();
  document.body.appendChild(button);

  return {
    get mode(): GrabMode {
      return mode;
    },
    dispose(): void {
      window.removeEventListener("keydown", onKey);
      button.remove();
    },
  };
};
