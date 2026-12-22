import { IS_TOUCH } from "../shared/device";
import { recall, remember } from "../shared/memory";
import type { Skill } from "../shared/types";

/** In the order you'd want them. "look" waits for the camera, "feed" for the black hole. */
const HINTS: Array<{ skill: Skill; text: string }> = IS_TOUCH
  ? [
      { skill: "travel", text: "Drag to move through space" },
      { skill: "visit", text: "Tap a planet to fly to it" },
      { skill: "look", text: "Tilt your head to look around" },
      { skill: "zoom", text: "Pinch the screen to zoom" },
      { skill: "spin", text: "Drag a planet to spin it" },
      { skill: "feed", text: "A black hole. Tap it to feed it rocks" },
    ]
  : [
      { skill: "look", text: "Move your head to look around" },
      { skill: "travel", text: "Drag to move through space" },
      { skill: "visit", text: "Click a planet to fly to it" },
      { skill: "zoom", text: "Scroll to zoom" },
      { skill: "hop", text: "Arrow keys jump between planets" },
      { skill: "spin", text: "Drag a planet to spin it" },
      { skill: "feed", text: "A black hole. Click it to feed it rocks" },
    ];

const SHOW_SECONDS = 5;
/** A pause between hints, so it never feels like a tutorial. */
const REST_SECONDS = 5;
/** Only speak up once you have stopped to wonder. */
const QUIET_SECONDS = 1.5;
/** Ignored this many times, a hint gives up for good. */
const MAX_SHOWINGS = 2;

/** One short tip at a time, only for things you haven't done yet, on any visit. */
export const createHints = (parent: HTMLElement) => {
  const pill = document.createElement("div");
  pill.className = "hint-pill";
  pill.setAttribute("role", "status");
  parent.appendChild(pill);

  // Remembered as a count: how often it was shown, or MAX_SHOWINGS once learned.
  const shown = new Map(HINTS.map(({ skill }) => [skill, Number(recall(`hint-${skill}`)) || 0]));
  const set = (skill: Skill, count: number): void => {
    shown.set(skill, count);
    remember(`hint-${skill}`, String(count));
  };
  let current: Skill | null = null;
  let left = 0;
  let rest = 2.5;

  const hide = (): void => {
    current = null;
    rest = REST_SECONDS;
    pill.classList.remove("visible");
  };

  return {
    /** `quietFor` is seconds since you last did anything; `blocked` while something else needs saying. */
    update(dt: number, done: Skill[], quietFor: number, canLook: boolean, blocked: boolean, offers: Skill | null): void {
      for (const skill of done) {
        if ((shown.get(skill) ?? MAX_SHOWINGS) < MAX_SHOWINGS) set(skill, MAX_SHOWINGS);
        if (skill === current) hide();
      }
      if (current) {
        left -= dt;
        if (left <= 0 || blocked) hide();
        return;
      }
      if (blocked) return;
      rest -= dt;
      if (rest > 0 || quietFor < QUIET_SECONDS) return;
      const next = HINTS.filter((h) => shown.get(h.skill)! < MAX_SHOWINGS && (h.skill !== "look" || canLook) && (h.skill !== "feed" || offers === "feed"))
        // Anything not yet mentioned comes before repeating one.
        .sort((a, b) => Number(b.skill === offers) - Number(a.skill === offers) || shown.get(a.skill)! - shown.get(b.skill)!)[0];
      if (!next) return;
      current = next.skill;
      left = SHOW_SECONDS;
      set(next.skill, shown.get(next.skill)! + 1);
      pill.textContent = next.text;
      pill.classList.add("visible");
    },
    destroy(): void {
      pill.remove();
    },
  };
};
