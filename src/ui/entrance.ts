import { IS_TOUCH } from "../shared/device";

export type Choice = "camera" | "pointer";

/** The first page. Nothing asks for the camera, or makes a sound, until you choose. */
export const createEntrance = (parent: HTMLElement, gettingReady: string, onChoose: (choice: Choice) => void) => {
  const root = document.createElement("main");
  root.className = "entrance";
  const title = document.createElement("h1");
  title.textContent = "Funsies";
  const choices = document.createElement("div");
  choices.className = "entrance-choices";
  const button = (className: string, text: string, choice: Choice): HTMLButtonElement => {
    const element = document.createElement("button");
    element.type = "button";
    element.className = className;
    element.textContent = text;
    element.addEventListener("click", () => choose(choice));
    choices.appendChild(element);
    return element;
  };
  const look = button("entrance-look", "Look through", "camera");
  const other = button("entrance-other", IS_TOUCH ? "use my finger instead" : "use my mouse instead", "pointer");
  root.append(title, choices);
  parent.appendChild(root);
  document.body.classList.add("entering");

  const onKey = (event: KeyboardEvent): void => {
    if (event.key === "Enter" && !event.repeat && document.activeElement !== other && document.activeElement !== look) choose("camera");
  };
  window.addEventListener("keydown", onKey);

  let chosen = false;
  let slow = 0;
  const choose = (choice: Choice): void => {
    if (chosen) return;
    chosen = true;
    window.removeEventListener("keydown", onKey);
    (document.activeElement as HTMLElement | null)?.blur();
    root.inert = true;
    slow = window.setTimeout(() => {
      root.classList.add("waiting");
      look.textContent = gettingReady;
    }, 250);
    onChoose(choice);
  };

  return {
    /** Fly through it. */
    leave(): void {
      window.clearTimeout(slow);
      root.classList.add("leaving");
      window.setTimeout(() => root.remove(), 1200);
    },
    /** You're in: the usual buttons and tips can come back. */
    done(): void {
      document.body.classList.remove("entering");
    },
  };
};
