import { Group, Matrix4, Mesh, Vector3, type Material, type Object3D } from "three";
import { hasFound } from "../shared/finds";
import { smooth } from "../shared/math";
import { SEA_Y } from "./fall-path";
import { createGoat, forIsland } from "./goat";
import { buildShutter, HOUSE_AT, HOUSE_PLACE, HOUSE_SIZE, HOUSE_TURN, land } from "./island-land";
import { face, NOWHERE } from "./island-shapes";
import { passes, SLACK, type Pickable, type Ray } from "./island-touch";
import type { createCrabs, createPalms } from "./island-things";

/** What the island doesn't tell you about. */

type Surface = (place: Matrix4) => Material;

/** On the roof, or in the canoe. It is never seen to go from one to the other. */
export const createRoofGoat = (surface: Surface, world: Group, canoe: Object3D) => {
  const goat = createGoat(forIsland, surface, world);
  const { root } = goat;
  const roof = new Group();
  roof.matrixAutoUpdate = false;
  roof.matrix.copy(HOUSE_PLACE).multiply(new Matrix4().makeRotationY(1.35).setPosition(1.35, 4.36, 0));
  const hull = new Group();
  // Up on the seat, so the prow doesn't hide it.
  hull.position.set(0, 0.54, 0.1);
  hull.rotation.y = 1.0;
  const spots = [roof, hull];
  let which = 0;
  roof.add(root);
  root.scale.setScalar(1.05);
  let hop = Infinity;
  const at = new Vector3();
  const inverse = new Matrix4();
  const where = (spot: Group, to: Vector3): Vector3 => {
    spot.updateWorldMatrix(true, false);
    return to.setFromMatrixPosition(spot.matrixWorld).applyMatrix4(inverse.copy(world.matrixWorld).invert()).setY(to.y + 0.8);
  };
  const pick: Pickable = {
    thing: "goat",
    hit(ray) {
      where(spots[which]!, at);
      const far = Math.min(passes(ray, at.x, at.y, at.z, 0.62), passes(ray, at.x, at.y + 0.65, at.z, 0.42));
      // In front of the canoe it stands in.
      return far < Infinity ? { far: far - which * 4, which } : null;
    },
  };
  return {
    ...pick,
    goat,
    roof,
    canoe: hull,
    /** Where its head is, in the island's space. */
    get at(): Vector3 {
      return where(spots[which]!, at);
    },
    get aboard(): boolean {
      return which === 1;
    },
    get busy(): boolean {
      return hop < 0.7;
    },
    /** Both places, to see that neither is being looked at. */
    places: (): Vector3[] => spots.map((spot) => where(spot, new Vector3())),
    /** Nobody is looking. */
    move(): void {
      which = 1 - which;
      spots[which]!.add(root);
    },
    poke(): void {
      hop = 0;
      goat.bleat();
    },
    update(dt: number, looksAt: Vector3): void {
      hop += dt;
      root.position.y = hop < 0.42 ? 0.34 * Math.sin((hop / 0.42) * Math.PI) : 0;
      goat.update(dt, looksAt);
    },
    attach(hold: Object3D): void {
      hold.add(roof);
      canoe.add(hull);
    },
  };
};

const NUT = 0.21;
const CRAB = 0.66;
/** Lies there, shivers, stands up, has a look at you, and goes. */
const LIES = 1.5, SHIVERS = 0.7, STANDS = 0.3, LOOKS = 1.3;
const GOES_AT = LIES + SHIVERS + STANDS + LOOKS;

/** A coconut comes down on a crab, which leaves with it. */
export const createCoconutCrab = (palms: ReturnType<typeof createPalms>, crabs: ReturnType<typeof createCrabs>) => {
  const at = new Vector3();
  const to = new Vector3();
  let nut = -1;
  let since = Infinity;
  let fell = 0;
  /** 1 when all that shows is a coconut. */
  let down = 1;
  let hides = 0;
  let rests = 0;
  let turn = 0;
  let steps = 0;
  const [place, hat, spot] = [new Matrix4(), new Matrix4(), new Vector3()];
  const fromHouse = (x: number, z: number): number => Math.hypot(x - HOUSE_AT.x, z - HOUSE_AT.z);
  const dry = (x: number, z: number): boolean => land(x, z) > 0.12 && land(x, z) < 2.4;

  /** On the beach, where nothing grows and nothing hides it. */
  const open = (x: number, z: number): boolean => dry(x, z) && land(x, z) < 0.92 && fromHouse(x, z) > 4.6;

  const goOn = (eye: Vector3): void => {
    const [ex, ez] = [eye.x - at.x, eye.z - at.z];
    const far = Math.hypot(ex, ez) || 1;
    if (!open(at.x, at.z)) {
      // Out from under the bushes, straight for you if it can.
      for (const aside of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2]) {
        const [c, s] = [Math.cos(aside) / far, Math.sin(aside) / far];
        const [dx, dz] = [ex * c - ez * s, ex * s + ez * c];
        for (let long = 0.6; long < 13; long += 0.4) {
          const [x, z] = [at.x + dx * long, at.z + dz * long];
          if (!dry(x, z) || fromHouse(x, z) < Math.min(3.6, fromHouse(at.x, at.z))) break;
          if (!open(x, z)) continue;
          to.set(x + dx * 0.4, 0, z + dz * 0.4);
          return;
        }
      }
      // The house is in the way: get clear of it, then look again.
      const off = Math.max(fromHouse(at.x, at.z), 0.1);
      to.set(at.x + ((at.x - HOUSE_AT.x) / off) * 1.6, 0, at.z + ((at.z - HOUSE_AT.z) / off) * 1.6);
      return;
    }
    // Sideways, as you see it.
    const side = Math.random() < 0.5 ? 1 : -1;
    for (const [s, k] of [[side, 1], [-side, 1], [side, 0.5], [-side, 0.5]] as const) {
      const long = (1.6 + 2.2 * Math.random()) * k;
      const [x, z] = [at.x + (ez / far) * s * long, at.z - (ex / far) * s * long];
      if (![0.35, 0.7, 1].every((part) => open(at.x + (x - at.x) * part, at.z + (z - at.z) * part))) continue;
      to.set(x, 0, z);
      return;
    }
  };
  const pick: Pickable = {
    thing: "crab",
    hit(ray) {
      if (nut < 0 || since < LIES) return null;
      const far = passes(ray, at.x, SEA_Y + land(at.x, at.z) + 0.3, at.z, 0.42);
      return far < Infinity ? { far, which: -1 } : null;
    },
  };
  return {
    ...pick,
    at,
    get out(): boolean {
      return nut >= 0;
    },
    /** Up, and out where anyone could see it. */
    get plain(): boolean {
      return nut >= 0 && down < 0.1 && open(at.x, at.z);
    },
    /** It is just getting up. */
    get rising(): boolean {
      return since > LIES && since < GOES_AT + 3;
    },
    get busy(): boolean {
      return nut >= 0 && (since < GOES_AT + 1 || steps > 0 || hides > 0);
    },
    /** A coconut has come to rest on dry land. */
    rested(which: number, where: Vector3): void {
      if (nut >= 0 || !dry(where.x, where.z)) return;
      // The first is only a coconut. After that you begin to wonder.
      if (++fell < 2 || (hasFound("coconut-crab") && Math.random() < 0.6)) return;
      nut = which;
      at.copy(where).setY(0);
      to.copy(at);
      since = 0;
      down = 1;
    },
    /** Its palm wants the coconut back. */
    lost(which: number): void {
      if (which !== nut) return;
      nut = -1;
      crabs.guest(NOWHERE);
    },
    /** Only a coconut, honestly. */
    hide(): void {
      hides = 2.6;
    },
    /** True as it stands up. */
    update(dt: number, time: number, eye: Vector3): boolean {
      if (nut < 0) return false;
      const before = since;
      since += dt;
      hides = Math.max(hides - dt, 0);
      const up = since > LIES + SHIVERS && hides === 0;
      down += ((up ? 0 : 1) - down) * (1 - Math.exp(-dt / (up ? 0.12 : 0.05)));
      steps = 0;
      if (since > GOES_AT && down < 0.1) {
        const [dx, dz] = [to.x - at.x, to.z - at.z];
        const far = Math.hypot(dx, dz);
        if (far > 0.03) {
          steps = Math.min((open(at.x, at.z) ? 1.15 : 2.1) * dt, far);
          at.x += (dx / far) * steps;
          at.z += (dz / far) * steps;
          rests = open(to.x, to.z) ? 1.2 + 3.5 * Math.random() : 0;
        } else if ((rests -= dt) < 0) goOn(eye);
      }
      const shiver = since > LIES && since < LIES + SHIVERS ? 1 : 0;
      const facing = Math.atan2(eye.x - at.x, eye.z - at.z);
      turn = facing;
      const ground = SEA_Y + land(at.x, at.z);
      const bob = steps > 0 ? 0.025 * Math.abs(Math.sin(time * 26)) : 0;
      const lean = (steps > 0 ? 0.10 * Math.sin(time * 26) : 0) + shiver * 0.22 * Math.sin(time * 47) * smooth(0, 0.2, since - LIES);
      spot.set(at.x, ground - down * CRAB * 0.75 + bob, at.z);
      crabs.guest(down > 0.97 ? NOWHERE : face(place, spot, Math.sin(turn), 0, Math.cos(turn), CRAB, lean * 0.5));
      spot.set(at.x - Math.sin(turn) * 0.05, ground + NUT * 0.9 + (1 - down) * 0.30 + bob * 1.4, at.z - Math.cos(turn) * 0.05);
      palms.carry(nut, face(hat, spot, Math.sin(turn + 0.6), 0.18, Math.cos(turn + 0.6), NUT * 1.06, lean + 0.12));
      return before < GOES_AT - LOOKS && since >= GOES_AT - LOOKS;
    },
  };
};

/** The pair on the lit window. They hang loose, and whoever is in there can pull them to. */
export const createShutters = (surface: Surface, heard: (what: "bang" | "creak" | "peek") => void) => {
  const { window: opening, depth } = HOUSE_SIZE;
  const [turned, moved] = [new Matrix4(), new Matrix4()];
  const pair = [-1, 1].map((s) => {
    const place = new Matrix4();
    const mesh = new Mesh(buildShutter(s), surface(place));
    mesh.matrixAutoUpdate = false;
    // How far shut it is, and was when it began to open.
    return { s, place, mesh, shut: 0, from: 0 };
  });
  const HANGS = 0.42;
  const put = (swing: number): void => {
    for (const { s, place, mesh, shut } of pair) {
      const angle = HANGS + shut * (Math.PI - HANGS) + swing * (s > 0 ? 1 : 0.25);
      place.copy(HOUSE_PLACE).multiply(moved.makeTranslation(opening.x + s * (opening.width / 2 + 0.05), opening.y, depth / 2 + 0.03 + 0.07 * shut)).multiply(turned.makeRotationY(-s * angle));
      mesh.matrix.copy(place);
    }
  };
  put(0);
  let since = Infinity;
  /** Seconds since they were pulled to. After a while there is a look out, and then all is forgiven. */
  let pulled = Infinity;
  const [LOOKS, OPENS, OPEN] = [3, 5.2, 6];
  const passed = (was: number, at: number): boolean => was < at && pulled >= at;
  const [from, toward, unplace] = [new Vector3(), new Vector3(), new Matrix4()];
  const front = HOUSE_PLACE.clone().invert();

  return {
    thing: "shutters" as const,
    meshes: pair.map(({ mesh }) => mesh),
    turn: HOUSE_TURN,
    get busy(): boolean {
      return since < 1.4 || pulled < OPEN;
    },
    /** How much of the light they keep in, 0 to 1. */
    get dark(): number {
      return (pair[0]!.shut + pair[1]!.shut) / 2;
    },
    get closed(): boolean {
      return pulled < OPENS;
    },
    rattle(): void {
      if (pulled > OPEN) since = 0;
    },
    /** Bang, bang. */
    slam(): void {
      since = Infinity;
      pulled = 0;
    },
    /** There is someone to be let in, or something to be let out. */
    open(): void {
      if (pulled >= OPENS) return;
      pulled = OPENS;
      for (const one of pair) one.from = one.shut;
      heard("creak");
    },
    hit(ray: Ray) {
      // Not from behind the house.
      if (from.copy(ray.from).applyMatrix4(front).z < depth / 2) return null;
      let best: { far: number; which: number } | null = null;
      pair.forEach(({ s, place, shut }, which) => {
        unplace.copy(place).invert();
        from.copy(ray.from).applyMatrix4(unplace);
        toward.copy(ray.toward).transformDirection(unplace);
        const far = -from.z / toward.z;
        if (!(far > 0)) return;
        const slack = far * SLACK;
        const out = (from.x + toward.x * far) * s;
        // A finger that lands between them meant the window.
        const near = shut > 0.5 ? -slack : Math.min(slack, 0.26);
        if (out > near && out < 0.52 + slack && Math.abs(from.y + toward.y * far) < opening.height / 2 + slack && far < (best?.far ?? Infinity)) best = { far, which };
      });
      return best;
    },
    update(dt: number): void {
      if (pulled < OPEN) {
        const was = pulled;
        pulled += dt;
        if (was < OPENS && pulled >= OPENS) {
          for (const one of pair) one.from = one.shut;
          heard("creak");
        }
        pair.forEach((one, i) => {
          if (pulled >= OPENS) {
            one.shut = one.from * (1 - smooth(0, 0.75, pulled - OPENS));
            return;
          }
          // The right one first, and each jumps back a little from the wall.
          const t = (pulled - (i ? 0 : 0.13)) / 0.12;
          one.shut = t < 0 ? 0 : t < 1 ? t * t : 1 - 0.07 * Math.abs(Math.sin((t - 1) * 1.6)) * Math.exp(-(t - 1) * 0.9);
          if (i) one.shut -= 0.46 * smooth(LOOKS, LOOKS + 0.7, pulled);
        });
        if (passed(was, 0.12) || passed(was, 0.25)) heard("bang");
        if (passed(was, LOOKS)) heard("peek");
        put(0);
        return;
      }
      if (since > 1.6) return;
      since += dt;
      put(since > 1.5 ? 0 : 0.30 * Math.abs(Math.sin(since * 11)) * Math.exp(-since / 0.42));
    },
  };
};
