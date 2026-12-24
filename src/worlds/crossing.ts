import { Group, Quaternion, Vector3 } from "three";
import { hasFound, metGoat } from "../shared/finds";
import { jupiter } from "../shared/jupiter";
import type { Goat } from "./goat";
import type { createSpaceDanfo } from "./space-danfo";
import type { createSpaceKite } from "./space-kite";

/**
 * What goes across Saturn while you are at the telescope. Only ever something you have already
 * found, one at a time, and the very same one: while the goat is here it isn't on the Moon.
 */

/** How far off they pass, in front of Saturn; how fast; and where they set out from, well outside the circle. */
export const CROSSING_Z = -14;
const SPEED = 3.6;
const FROM = 30;
/** How far to the side the circle still shows them. */
const SHOWN = 15;
const GOAT_SIZE = 1.7;
/** How long the kite takes to come round the front and be gone again. */
const KITE_SECONDS = 15;

type Visitor = "danfo" | "goat" | "kite";

/** `goatHome` is where it stands on the Moon. `far` is how far across you can see with nothing round the edge. */
export const createCrossing = (danfo: ReturnType<typeof createSpaceDanfo>, goat: Goat, kite: ReturnType<typeof createSpaceKite>, far: number) => {
  const path = new Group();
  const goatHome = goat.root.parent!;
  const home = { position: goat.root.position.clone(), quaternion: goat.root.quaternion.clone(), scale: goat.root.scale.x };
  const [slow, turn] = [new Vector3(0.25, 0.3, 1).normalize(), new Quaternion()];
  let who: Visitor | null = null;
  let last: Visitor | null = null;
  let x = 0;
  let going = 1;
  let height = 0;
  let from = 0;
  let left = 0;

  const stop = (): void => {
    if (who === "danfo") danfo.leave();
    if (who === "goat") {
      goatHome.add(goat.root);
      goat.root.position.copy(home.position);
      goat.root.quaternion.copy(home.quaternion);
      goat.root.scale.setScalar(home.scale);
    }
    who = null;
  };

  return {
    /** What the goat hangs from while it is out here. */
    path,
    /** Something is still in the circle, or on its way there. */
    get showing(): boolean {
      return who === "kite" ? left > 0 : who !== null && x * going < SHOWN;
    },
    get goatOut(): boolean {
      return who === "goat";
    },
    /** In the dark, before you look: `late` is how many seconds longer the sky will take to clear. */
    begin(late: number, movedX: number): void {
      stop();
      const known: Visitor[] = [];
      if (hasFound("danfo")) known.push("danfo");
      if (metGoat()) known.push("goat");
      if (jupiter() === "hung") known.push("kite");
      const others = known.filter((one) => one !== last);
      const next = others.length ? others : known;
      who = next[Math.floor(Math.random() * next.length)] ?? null;
      if (!who) return;
      last = who;
      from = movedX;
      going = Math.random() < 0.5 ? 1 : -1;
      x = -going * (FROM + late * SPEED);
      height = 0.6 + (Math.random() - 0.5) * 3;
      if (who === "kite") {
        kite.cue(late);
        left = KITE_SECONDS + late;
      } else if (who === "danfo") danfo.cross(going);
      else {
        path.add(goat.root);
        goat.root.position.set(0, -0.8 * GOAT_SIZE, 0);
        goat.root.scale.setScalar(GOAT_SIZE);
        // Side on, and a little towards you.
        goat.root.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), going * 1.15);
        path.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), going * 0.3);
      }
    },
    stop,
    update(dt: number, movedX: number, dropY: number): void {
      if (!who) return;
      if (who === "kite") {
        if ((left -= dt) <= 0) stop();
        return;
      }
      x += going * SPEED * dt;
      if (x * going > far) return stop();
      const [atX, atY] = [x + from - movedX, height + 0.8 * Math.sin(x * 0.16) - dropY];
      if (who === "danfo") return void danfo.root.position.set(atX, atY, CROSSING_Z);
      path.position.set(atX, atY, CROSSING_Z);
      path.quaternion.premultiply(turn.setFromAxisAngle(slow, -going * 0.05 * dt));
    },
  };
};
