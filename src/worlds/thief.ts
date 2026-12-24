import { Vector3 } from "three";
import { find } from "../shared/finds";
import { clamp, lerp, smooth } from "../shared/math";
import type { Octopus } from "./octopus";

/** What it could take from you: your mouse pointer, or, where there is none, your fingerprint. */
export type Loot = "arrow" | "print";

/** It has to have had hold of you this long, all told. It doesn't snatch. */
const TEMPTED = 0.9;
/** Off to its eye, a good look, and back. */
const AWAY = 0.8, LOOKS = 3.1, BACK = 1.0;
const AGAIN = [40, 90] as const;

const ARROW = `<svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 2v17l4.6-4.3 2.9 6.7 3-1.3-2.9-6.6H17z" stroke-width="1.5" stroke-linejoin="round" fill="FILL" stroke="EDGE"/></svg>`;
/** Rounds within rounds, each broken in its own places. */
const PRINT = `<svg viewBox="-20 -25 40 50" width="40" height="50" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" opacity=".85">${
  [[2.5, "9 5"], [5.6, "22 5 6 4"], [8.7, "31 6 13 5"], [11.8, "18 5 38 7"], [14.9, "52 6 21 8"], [18, "30 7 58 12"]]
    .map(([r, gaps], i) => `<ellipse cy="${3 - i * 0.6}" rx="${r}" ry="${Number(r) * 1.28}" stroke-dasharray="${gaps}" stroke-dashoffset="${i * 17}"/>`).join("")
}</svg>`;

/** Lets the octopus make off with your pointer, and brings it back. */
export const createThief = () => {
  const loot = document.createElement("div");
  loot.className = "loot";
  loot.hidden = true;
  let made: Loot | null = null;
  let has: Loot | null = null;
  let since = 0;
  let tempted = 0;
  let restFor = 0;
  let side: -1 | 1 = -1;
  /** On the screen, in shares of it, for the moment it changes hands. */
  const from = { x: 0, y: 0 };
  const [aim, tip, carry, near] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];

  const put = (what: Loot): void => {
    if (made !== what) {
      const mac = /Mac/.test(navigator.platform);
      loot.innerHTML = what === "print" ? PRINT : ARROW.replace("FILL", mac ? "#000" : "#fff").replace("EDGE", mac ? "#fff" : "#000");
      made = what;
    }
    loot.dataset.what = what;
    document.body.appendChild(loot);
    loot.hidden = false;
  };
  const drop = (): void => {
    has = null;
    loot.hidden = true;
    tempted = 0;
    restFor = lerp(AGAIN[0], AGAIN[1], Math.random());
  };

  return {
    get has(): Loot | null {
      return has;
    },
    /** `offered`: what there is to take, where, and whether that is by its arm. `safe`: nothing else is going on. Says what it just did. */
    update(dt: number, { octopus, offered, at, finger, close, safe, project }: {
      octopus: Octopus; offered: Loot | null; at: { x: number; y: number }; finger: Vector3; close: boolean; safe: boolean; project: (point: Vector3) => { x: number; y: number };
    }): "took" | "gave" | null {
      const holds = octopus.grip(tip);
      if (!has) {
        restFor -= dt;
        if (!safe || !offered || !close || !holds || restFor > 0) {
          if (!offered) tempted = 0;
          return null;
        }
        tempted += dt;
        if (tempted < TEMPTED) return null;
        has = offered;
        since = 0;
        side = holds;
        aim.copy(finger);
        Object.assign(from, at);
        put(has);
        octopus.delight();
        find("thief");
      } else {
        since += dt;
        // A mouse that leaves, or presses, wants its pointer at once.
        if (!safe || (has === "arrow" && offered !== "arrow") || holds === null) {
          drop();
          return "gave";
        }
      }
      // A fingerprint has nowhere to go back to unless the finger is still there.
      if (offered) Object.assign(from, since < 0.3 ? from : at);
      const over = since - AWAY - LOOKS;
      const look = smooth(0, AWAY, since) * (1 - smooth(0, BACK, over));
      if (over > 0) aim.lerp(finger, 1 - Math.exp(-dt / 0.2));
      // Held up beside its eye, and turned about.
      const t = since * 2.1;
      const eye = tip.copy(octopus.at).add(near.set(side * (3.5 + 0.3 * Math.sin(t)), 2.3 + 0.4 * Math.sin(t * 1.6), 1.9));
      carry.copy(aim).lerp(eye, look);

      octopus.grip(tip);
      const end = project(tip);
      const mine = Math.max(1 - smooth(0, 0.22, since), smooth(BACK * 0.55, BACK, over));
      const [x, y] = [lerp(end.x, from.x, mine), lerp(end.y, from.y, mine)];
      const turn = look * (18 * Math.sin(t * 1.3) - side * 14 + (since > AWAY + 1.3 && since < AWAY + 2.1 ? 180 * smooth(0, 0.35, since - AWAY - 1.3) * (1 - smooth(0.45, 0.8, since - AWAY - 1.3)) : 0));
      loot.style.translate = `${((clamp(x, -1, 1) + 1) / 2) * window.innerWidth}px ${((1 - clamp(y, -1, 1)) / 2) * window.innerHeight}px`;
      loot.style.rotate = `${turn}deg`;
      loot.style.scale = `${1 + look * (has === "arrow" ? 1.1 : 0.4)}`;
      loot.style.opacity = has === "print" ? `${1 - (offered ? 0 : smooth(0, BACK, over))}` : "1";
      if (since === 0) return "took";
      if (over < BACK) return null;
      drop();
      octopus.delight();
      return "gave";
    },
    /** Where it is taking it. */
    get carry(): Vector3 | null {
      return has ? carry : null;
    },
    forget(): void {
      if (has) drop();
    },
    dispose(): void {
      loot.remove();
    },
  };
};
