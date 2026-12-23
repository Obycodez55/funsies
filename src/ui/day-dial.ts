import { clockText } from "../worlds/island-hours";

/** The day runs from before dawn to the small hours, so night is all in one piece. */
const FROM = 4;
const TO = 28;
const STAY_MS = 1600;
/** Longer when you first arrive, so you find it. */
const GREET_MS = 5000;

/** The time of day, as a strip of sky you can slide along. */
export const createDayDial = (parent: HTMLElement, onPick: (hour: number) => void) => {
  const dial = document.createElement("div");
  dial.className = "day-dial";
  const label = document.createElement("span");
  label.className = "day-dial-time";
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = String(FROM);
  slider.max = String(TO);
  slider.step = "0.05";
  slider.disabled = true;
  slider.setAttribute("aria-label", "Time of day");
  dial.append(label, slider);
  parent.appendChild(dial);

  let held = false;
  let timer = 0;
  slider.addEventListener("input", () => onPick(Number(slider.value)));
  slider.addEventListener("pointerdown", () => {
    held = true;
  });
  const letGo = (): void => {
    if (!held) return;
    held = false;
    slider.blur(); // so the arrow keys go back to the island
  };
  window.addEventListener("pointerup", letGo);
  window.addEventListener("pointercancel", letGo);
  // The slider answers these keys itself; the island shouldn't as well.
  slider.addEventListener("keydown", (event) => {
    if (/^(Arrow|Home|End|Page)/.test(event.key)) event.stopPropagation();
  });

  /** Stay in sight for a while, though the other buttons are hidden. */
  const stir = (ms = STAY_MS): void => {
    dial.classList.add("stirred");
    window.clearTimeout(timer);
    timer = window.setTimeout(() => dial.classList.remove("stirred"), ms);
  };

  return {
    show(on: boolean): void {
      if (on === !slider.disabled) return;
      if (on) stir(GREET_MS);
      dial.classList.toggle("visible", on);
      slider.disabled = !on;
    },
    set(hour: number): void {
      const text = clockText(hour);
      if (label.textContent === text) return;
      label.textContent = text;
      slider.setAttribute("aria-valuetext", text);
      if (!held) slider.value = String(((((hour - FROM) % 24) + 24) % 24) + FROM);
    },
    stir,
    dispose(): void {
      window.clearTimeout(timer);
      window.removeEventListener("pointerup", letGo);
      window.removeEventListener("pointercancel", letGo);
      dial.remove();
    },
  };
};
