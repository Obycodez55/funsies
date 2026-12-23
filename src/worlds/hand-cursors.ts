/** A ring that follows each hand the camera sees, so you know where you are pointing. */
export const createHandCursors = () => {
  const cursors = [0, 1].map(() => {
    const cursor = document.createElement("div");
    cursor.className = "hand-cursor";
    document.body.appendChild(cursor);
    return cursor;
  });
  return {
    /** `near` says something is in reach of the active hand. */
    show(hands: ReadonlyArray<{ x: number; y: number; pinching: boolean } | null>, active: number, near: boolean, carrying = false, hint: (i: number) => string = () => ""): void {
      cursors.forEach((cursor, i) => {
        const at = hands[i];
        cursor.classList.toggle("visible", !!at);
        cursor.classList.toggle("near", !!at && i === active && near);
        cursor.classList.toggle("holding", !!at?.pinching);
        cursor.classList.toggle("carrying", !!at && i === active && carrying);
        if (at) cursor.style.translate = `${((at.x + 1) / 2) * window.innerWidth}px ${((1 - at.y) / 2) * window.innerHeight}px`;
        const text = hint(i);
        if (cursor.dataset.hint !== text) cursor.dataset.hint = text;
      });
    },
    dispose(): void {
      for (const cursor of cursors) cursor.remove();
    },
  };
};
