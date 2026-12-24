/**
 * Asked before anything you say leaves your device, the first time you tap Ade's
 * ear on each visit. True if he may understand you; false if he should only copy.
 */
let chosen: boolean | null = null;
let closeOpen: (() => void) | null = null;

export const askToUnderstand = (): Promise<boolean> => {
  if (chosen !== null) return Promise.resolve(chosen);
  closeOpen?.();
  return new Promise((done) => {
    const card = document.createElement("div");
    card.className = "voice-choice";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-labelledby", "voice-choice-title");
    card.setAttribute("aria-describedby", "voice-choice-text");
    const title = document.createElement("h2");
    title.id = "voice-choice-title";
    title.textContent = "Can Ade understand you?";
    const text = document.createElement("p");
    text.id = "voice-choice-text";
    text.textContent = "To work out what you mean, your voice is sent to Google's AI, Gemini. Google may keep it, and people there may listen to it. Funsies doesn't keep it. Or Ade can just copy you, and nothing is sent.";
    const buttons = document.createElement("div");
    const finish = (answer: boolean | null): void => {
      closeOpen = null;
      window.removeEventListener("keydown", onKey, true);
      card.remove();
      if (answer !== null) chosen = answer;
      done(answer ?? false);
    };
    const button = (label: string, answer: boolean): HTMLButtonElement => {
      const element = document.createElement("button");
      element.type = "button";
      element.textContent = label;
      element.addEventListener("click", () => finish(answer));
      buttons.append(element);
      return element;
    };
    const copy = button("Just copy me", false);
    button("Let him understand", true);
    // Keys go to the buttons, not to the room behind them.
    const onKey = (event: KeyboardEvent): void => {
      event.stopPropagation();
      if (event.key === "Escape") finish(false);
    };
    window.addEventListener("keydown", onKey, true);
    closeOpen = () => finish(null);
    card.append(title, text, buttons);
    document.body.append(card);
    copy.focus({ preventScroll: true });
  });
};

/** You turned to something else. It will ask again next time. */
export const stopAsking = (): void => closeOpen?.();
