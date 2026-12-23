import { recall, remember } from "../shared/memory";
import type { Guide, Skill } from "../shared/types";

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
  let guide: Guide | null = null;
  let shown = new Map<Skill, number>();
  const set = (skill: Skill, count: number): void => {
    shown.set(skill, count);
    remember(`hint-${guide!.name}${skill}`, String(count));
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
    update(dt: number, here: Guide, done: Skill[], quietFor: number, canLook: boolean, blocked: boolean, offers: Skill | null): void {
      if (here !== guide) {
        if (current) hide();
        guide = here;
        shown = new Map(here.hints.map(({ skill }) => [skill, Number(recall(`hint-${here.name}${skill}`)) || 0]));
      }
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
      // What is right here now goes first. The way down says so once, then waits its turn.
      const first = (skill: Skill): boolean => skill === offers && (skill !== "dive" || !shown.get(skill));
      const next = here.hints.filter((h) => shown.get(h.skill)! < MAX_SHOWINGS && (h.skill !== "look" || canLook) && ((h.skill !== "feed" && h.skill !== "dive") || offers === h.skill))
        // Anything not yet mentioned comes before repeating one.
        .sort((a, b) => Number(first(b.skill)) - Number(first(a.skill)) || shown.get(a.skill)! - shown.get(b.skill)!)[0];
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
