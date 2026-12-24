import { Quaternion, type Object3D, Vector3 } from "three";

/** Pluto, who has not got over it. Come to see it and it turns its back; keep still long enough and it has a look at you. */

/** How long it puts up with you, how long it holds out, and how long it looks. */
const NOTICES = 1.6;
const HOLDS_OUT = 11;
const LOOKS = 7;
const SIDE = new Vector3(0, 1, 0);

export const createPluto = (planet: Object3D) => {
  const [heart, back] = [new Quaternion().setFromAxisAngle(SIDE, -0.12), new Quaternion().setFromAxisAngle(SIDE, Math.PI - 0.5)];
  const droop = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.3);
  back.premultiply(droop);
  planet.quaternion.copy(heart);
  let turned = false;
  let since = 0;

  return {
    /** Touched. That was all it needed. */
    poke(): void {
      if (!turned) since = NOTICES;
      else since = 0;
    },
    /** `near` is how close it is to the middle of your view. True as it turns away. */
    update(dt: number, near: number, held: boolean): boolean {
      let sulked = false;
      if (near < 0.5) {
        turned = false;
        since = 0;
      } else if (near > 0.9) since = held && !turned ? NOTICES + dt : since + dt;
      if (turned && held) since = 0;
      else if (turned && since > HOLDS_OUT) {
        turned = false;
        since = NOTICES - LOOKS;
      } else if (!turned && since > NOTICES) {
        turned = sulked = true;
        since = 0;
      }
      // Quick to take offence, slow to come round.
      if (!held) planet.quaternion.slerp(turned ? back : heart, 1 - Math.exp(-dt / (turned ? 0.45 : 1.5)));
      return sulked;
    },
  };
};
