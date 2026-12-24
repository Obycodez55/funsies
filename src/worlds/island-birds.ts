import { BufferAttribute, BufferGeometry, Color, Matrix4, Vector3, type InstancedMesh, type Material } from "three";
import { clamp, smooth } from "../shared/math";
import { SEA_Y } from "./fall-path";
import { CROWNS, createSolid, HOUSE_AT, HOUSE_TURN, JETTY, KIND, land } from "./island-land";
import { addBall, addRod, createHerd, createRandom, face, NOWHERE } from "./island-shapes";
import { passes, type Pickable, type Ray } from "./island-touch";

/**
 * Birds you can startle: yellow weavers in the palms and on the roof, and white
 * egrets along the water's edge. They fly up, go round, and settle again.
 */

const WEAVERS = 26;
const EGRETS = 8;

interface Kind {
  size: number;
  speed: number;
  /** Wing beats a second. */
  beat: number;
  /** How far a fright spreads. */
  shy: number;
  height: number;
  wide: number;
}
const WEAVER: Kind = { size: 0.46, speed: 11, beat: 8.5, shy: 6.5, height: 6, wide: 9 };
const EGRET: Kind = { size: 1.0, speed: 7.5, beat: 2.3, shy: 5, height: 6.5, wide: 15 };

/** A wing reaching out along +x, 1 long, a little curved. */
const makeWing = (colour: number, tip: number, broad: number): BufferGeometry => {
  const points: number[] = [];
  const colours: number[] = [];
  const index: number[] = [];
  const [near, far, tint] = [new Color(colour), new Color(tip), new Color()];
  const rows = 6;
  for (let i = 0; i <= rows; i++) {
    const k = i / rows;
    const front = 0.16 + 0.10 * Math.sin(k * Math.PI) - 0.22 * k * k;
    const back = front - broad * (1 - 0.25 * k) * Math.sqrt(1 - k ** 3 * 0.96);
    for (const [j, z] of [front, (front + back) / 2, back].entries()) {
      points.push(k, 0.10 * Math.sin(k * 2.4) + (j === 1 ? 0.03 : 0), z);
      tint.copy(near).lerp(far, Math.max(k * k, j === 2 ? 0.5 : 0));
      colours.push(tint.r, tint.g, tint.b);
    }
    if (i === rows) continue;
    const a = i * 3;
    for (const b of [a, a + 1]) index.push(b, b + 3, b + 1, b + 1, b + 3, b + 4);
  }
  const wing = new BufferGeometry();
  wing.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  wing.setIndex(index);
  wing.computeVertexNormals();
  wing.setAttribute("aColor", new BufferAttribute(new Float32Array(colours), 3));
  wing.setAttribute("aKind", new BufferAttribute(new Float32Array(points.length / 3 * 2).fill(KIND.plain), 2));
  return wing;
};

/** 1 long, its feet at 0. */
const makeWeaver = (): BufferGeometry => {
  const solid = createSolid();
  addBall(solid, [0, 0.30, -0.02], [0.17, 0.18, 0.30], 0xf0b818);
  addBall(solid, [0, 0.47, 0.25], [0.135, 0.13, 0.15], 0xf3bf1e);
  addBall(solid, [0, 0.45, 0.31], [0.112, 0.10, 0.115], 0x1c1512, 8);
  for (const s of [-1, 1]) addBall(solid, [s * 0.125, 0.33, -0.10], [0.062, 0.12, 0.25], 0x55521f, 8);
  addRod(solid, [0, 0.45, 0.39], [0, 0.43, 0.54], 0.05, 0.004, 0x2a211c);
  addRod(solid, [0, 0.31, -0.24], [0, 0.22, -0.56], 0.075, 0.06, 0x6b6424, 5);
  for (const s of [-1, 1]) addRod(solid, [s * 0.06, 0.16, 0], [s * 0.07, -0.02, 0.05], 0.014, 0.012, 0x7a5038, 4);
  return solid.finish();
};
/** Standing it is 1 high; in the air the neck folds back and the legs trail. */
const makeEgret = (flying: boolean): BufferGeometry => {
  const solid = createSolid();
  const white = 0xf4f1e6;
  if (flying) {
    addBall(solid, [0, 0, -0.04], [0.11, 0.11, 0.30], white);
    addBall(solid, [0, 0.03, 0.27], [0.075, 0.09, 0.12], white);
    addBall(solid, [0, 0.08, 0.36], [0.05, 0.05, 0.075], white, 8);
    addRod(solid, [0, 0.08, 0.41], [0, 0.06, 0.60], 0.022, 0.004, 0xe9a92a);
    for (const s of [-1, 1]) addRod(solid, [s * 0.03, -0.04, -0.26], [s * 0.03, -0.05, -0.68], 0.014, 0.010, 0x23201d, 4);
  } else {
    addBall(solid, [0, 0.50, -0.03], [0.11, 0.125, 0.25], white);
    addRod(solid, [0, 0.50, -0.20], [0, 0.39, -0.38], 0.08, 0.03, white);
    // An S of a neck.
    const neck: Array<[number, number, number]> = [[0, 0.56, 0.14], [0, 0.66, 0.20], [0, 0.76, 0.16], [0, 0.86, 0.13], [0, 0.95, 0.17]];
    neck.slice(1).forEach((to, i) => addRod(solid, neck[i]!, to, 0.052 - i * 0.006, 0.046 - i * 0.006, white));
    for (const at of neck) addBall(solid, at, [0.042, 0.042, 0.042], white, 7);
    addBall(solid, [0, 0.965, 0.20], [0.045, 0.045, 0.07], white, 8);
    addRod(solid, [0, 0.96, 0.25], [0, 0.93, 0.43], 0.022, 0.004, 0xe9a92a);
    for (const s of [-1, 1]) {
      addBall(solid, [s * 0.085, 0.51, -0.06], [0.035, 0.10, 0.22], 0xe6e2d4, 8);
      addRod(solid, [s * 0.04, 0.42, 0], [s * 0.045, -0.02, 0.01], 0.015, 0.012, 0x23201d, 4);
    }
  }
  return solid.finish();
};

/** The first dry spot walking from out at sea towards the middle. */
const shoreFrom = (x: number, z: number, toX: number, toZ: number, height = 0.03): Vector3 | null => {
  for (let k = 0; k < 1; k += 0.004) {
    const [px, pz] = [x + (toX - x) * k, z + (toZ - z) * k];
    const h = land(px, pz);
    if (h > height) return new Vector3(px, SEA_Y + h, pz);
  }
  return null;
};

/** Everywhere a small bird likes to sit. */
const weaverPerches = (): Vector3[] => {
  const up = new Vector3(0, 1, 0);
  const all: Vector3[] = [];
  for (let i = 0; i < 9; i++) all.push(new Vector3(-2.9 + i * 0.72, 4.46, 0).applyAxisAngle(up, HOUSE_TURN).add(HOUSE_AT));
  const random = createRandom(19);
  for (const [i, crown] of CROWNS.entries()) {
    if (i === 5) continue;
    for (let j = 0; j < 4; j++) {
      const turn = random() * Math.PI * 2;
      const out = 0.35 + 1.1 * random();
      all.push(crown.clone().add(new Vector3(Math.cos(turn) * out, 0.45 + 0.32 * out, Math.sin(turn) * out)));
    }
  }
  // On the jetty's boards, and pecking about in front of the house.
  for (const k of [0.25, 0.5, 0.62, 0.85]) all.push(JETTY.from.clone().lerp(JETTY.to, k).add(new Vector3(0.5 * Math.sin(k * 40), SEA_Y + 0.08, 0)));
  for (let i = 0; i < 9; i++) {
    const [x, z] = [-4 + 9 * random(), -20.8 + 1.8 * random()];
    all.push(new Vector3(x, SEA_Y + land(x, z), z));
  }
  return all;
};
const egretPerches = (): Vector3[] => {
  const walks: Array<[number, number, number, number]> = [
    [-3.5, -6, -2, -24], [-7, -8, -6, -24], [12, -10, 9, -26], [-6, -12, -20, -12], [-8, -3, -20, -7], [18, -26, 6, -28],
    [-36, -16, -20, -18], [-32, -30, -20, -26], [24, -36, 8, -36], [-40, -46, -20, -48], [16, -56, 0, -48], [-4, -72, -4, -56], [-24, -72, -22, -56], [30, -48, 26, -60],
  ];
  const all = walks.map(([x, z, tx, tz], i) => shoreFrom(x, z, tx, tz, i % 3 ? 0.02 : 0.16)).filter((at): at is Vector3 => at !== null);
  all.push(new Vector3(JETTY.to.x - 0.5, SEA_Y + JETTY.to.y + 0.06, JETTY.to.z + 0.4));
  return all;
};

interface Bird {
  kind: Kind;
  at: Vector3;
  going: Vector3;
  perch: number;
  /** Seconds left in the air, before it looks for its perch. 0 while sitting. */
  aloft: number;
  sitting: boolean;
  /** Before it reacts, when a fright spreads. */
  wait: number;
  turn: number;
  wanted: number;
  next: number;
  own: number;
  bank: number;
  round: number;
}

export interface Birds extends Pickable {
  herds: InstancedMesh[];
  readonly busy: boolean;
  /** Something frightened everything near here. Says how many flew up. */
  startle(at: Vector3, reach?: number): number;
  /** The nearest sitting bird to what is in front of you. */
  nearest(to: Vector3): Vector3 | null;
  where(which: number): Vector3;
  /** The whole world went round, for this many seconds. */
  dizzy(seconds: number): void;
  readonly giddy: boolean;
  /** Whether any of them passes. */
  some(test: (at: Vector3) => boolean): boolean;
  update(dt: number, time: number, dark: number, eye: Vector3): void;
}

export const createBirds = (surface: Material): Birds => {
  const random = createRandom(77);
  const perches = [weaverPerches(), egretPerches()];
  const taken = perches.map(() => new Set<number>());
  const pickPerch = (flock: number, from?: Vector3): number => {
    const all = perches[flock]!;
    let best = 0;
    let least = Infinity;
    for (let tries = 0; tries < 9; tries++) {
      const i = Math.floor(random() * all.length);
      if (taken[flock]!.has(i)) continue;
      // Not the other side of the island every time.
      const cost = (from ? from.distanceTo(all[i]!) : 0) * random();
      if (cost < least) [best, least] = [i, cost];
    }
    taken[flock]!.add(best);
    return best;
  };
  const birds: Bird[] = Array.from({ length: WEAVERS + EGRETS }, (_, i) => {
    const flock = i < WEAVERS ? 0 : 1;
    // The first egrets stand where you can see them when you arrive.
    const perch = flock ? i - WEAVERS : pickPerch(0);
    taken[flock]!.add(perch);
    const turn = random() * Math.PI * 2;
    return {
      kind: flock ? EGRET : WEAVER, at: perches[flock]![perch]!.clone(), going: new Vector3(), perch, aloft: 0, sitting: true, wait: -1,
      turn, wanted: turn, next: random() * 5, own: random(), bank: 0, round: random() * 6.28,
    };
  });
  const weavers = createHerd(makeWeaver(), surface, WEAVERS);
  const weaverWings = createHerd(makeWing(0x7d7a2c, 0x241f16, 0.42), surface, WEAVERS * 2);
  const standing = createHerd(makeEgret(false), surface, EGRETS);
  const flying = createHerd(makeEgret(true), surface, EGRETS);
  const egretWings = createHerd(makeWing(0xf4f1e6, 0xe2dfd2, 0.36), surface, EGRETS * 2);
  const [body, wing, part] = [new Matrix4(), new Matrix4(), new Matrix4()];
  const [to, middle] = [new Vector3(), new Vector3()];
  let ambient = 6;
  let up = 0;
  let giddy = 0;
  const dazed = new Vector3();

  const flockOf = (i: number): number => (i < WEAVERS ? 0 : 1);
  const leave = (bird: Bird, i: number, from: Vector3, seconds: number): void => {
    if (!bird.sitting) {
      bird.aloft = Math.max(bird.aloft, seconds * 0.7);
      return;
    }
    const flock = flockOf(i);
    taken[flock]!.delete(bird.perch);
    bird.sitting = false;
    bird.aloft = seconds;
    to.copy(bird.at).sub(from).setY(0);
    if (to.lengthSq() < 0.01) to.set(random() - 0.5, 0, random() - 0.5);
    to.normalize();
    bird.going.set(to.x + 0.7 * (random() - 0.5), 1.0 + 0.6 * random(), to.z + 0.7 * (random() - 0.5)).multiplyScalar(bird.kind.speed * 0.6);
    bird.round = Math.atan2(to.z, to.x);
    bird.perch = pickPerch(flock, bird.at);
  };

  return {
    thing: "birds",
    herds: [weavers, weaverWings, standing, flying, egretWings],
    get busy() {
      return up > 0 || giddy > 0;
    },
    get giddy() {
      return giddy > 0;
    },
    some: (test) => birds.some(({ at }) => test(at)),
    dizzy(seconds) {
      giddy = seconds;
      // The small ones think the air will be steadier. It isn't.
      for (const [i, bird] of birds.entries()) {
        if (i >= WEAVERS) continue;
        if (bird.sitting) bird.wait = 0.8 * random();
        else bird.aloft = seconds;
      }
    },
    hit(ray: Ray) {
      let best: { far: number; which: number } | null = null;
      birds.forEach(({ at, kind, sitting }, which) => {
        const tall = kind === EGRET ? 0.5 : 0.15;
        const far = passes(ray, at.x, at.y + (sitting ? tall : 0), at.z, kind === EGRET ? 0.42 : 0.24);
        if (far < (best?.far ?? Infinity)) best = { far, which };
      });
      return best;
    },
    where: (which) => birds[which]!.at.clone(),
    nearest(from) {
      let [best, least] = [null as Vector3 | null, Infinity];
      for (const { at, sitting } of birds) {
        const far = at.distanceTo(from);
        if (sitting && far < least) [best, least] = [at, far];
      }
      return best?.clone() ?? null;
    },
    startle(at, reach = 1) {
      let count = 0;
      for (const bird of birds) {
        const far = bird.at.distanceTo(at);
        if (far > bird.kind.shy * reach || !bird.sitting || bird.wait >= 0) continue;
        // The fright runs outwards.
        bird.wait = far * 0.045 + 0.10 * random();
        count++;
      }
      return count;
    },
    update(dt, time, dark, eye) {
      up = 0;
      giddy = Math.max(giddy - dt, 0);
      const woozy = smooth(0, 2.5, giddy);
      ambient -= dt;
      if (ambient < 0 && dt > 0) {
        // Every so often one or two change places of their own accord. Less so at night.
        ambient = (3 + 7 * random()) * (1 + 4 * dark);
        const start = Math.floor(random() * birds.length);
        for (let j = 0; j < (start < WEAVERS ? 3 : 1); j++) {
          const i = (start + j) % birds.length;
          if (birds[i]!.sitting) leave(birds[i]!, i, birds[i]!.at.clone().add(new Vector3(random() - 0.5, 0, random() - 0.5)), 0.8 + 3 * random());
        }
      }
      for (const [i, bird] of birds.entries()) {
        const { kind, at, going } = bird;
        const flock = flockOf(i);
        if (bird.wait >= 0) {
          bird.wait -= dt;
          if (bird.wait < 0) leave(bird, i, at.clone().sub(to.set(random() - 0.5, 0, random() - 0.5)), Math.max(giddy - 1, 0) + 4 + 5 * random());
        }
        let nod = 0;
        if (bird.sitting) {
          bird.next -= dt;
          if (bird.next < 0) {
            bird.next = 0.6 + 5 * random() * (1 + 2 * dark);
            bird.wanted = bird.turn + (random() - 0.5) * 2.4;
          }
          bird.turn += (bird.wanted - bird.turn) * (1 - Math.exp(-dt / (flock ? 0.5 : 0.06)));
          // Pecking, or looking for fish.
          nod = Math.max(Math.sin(time * (flock ? 0.5 : 1.3) + bird.own * 40) - (flock ? 0.86 : 0.75), 0) * (flock ? 3.4 : 3.2) * (1 - 0.8 * dark);
          if (woozy > 0) {
            // Round and round on the spot, and not quite on the spot either.
            bird.wanted = bird.turn += dt * (bird.own > 0.5 ? 1 : -1) * (3 + 3 * bird.own) * woozy;
            const sway = time * (2.2 + bird.own) + bird.own * 20;
            dazed.set(Math.cos(sway), 0, Math.sin(sway)).multiplyScalar(0.3 * kind.size * woozy).add(at);
            face(body, dazed, Math.sin(bird.turn), -nod, Math.cos(bird.turn), kind.size, 0.42 * Math.sin(time * 4.5 + bird.own * 30) * woozy);
          } else face(body, at, Math.sin(bird.turn), -nod, Math.cos(bird.turn), kind.size);
        } else {
          up++;
          bird.aloft -= dt;
          const perch = perches[flock]![bird.perch]!;
          const landing = bird.aloft < 0;
          if (landing) to.copy(perch);
          else {
            // Round over the house and the bay.
            bird.round += dt * (kind.speed / kind.wide) * 0.9;
            const wide = kind.wide * (0.8 + 0.4 * bird.own);
            middle.copy(perch).lerp(eye, 0.12);
            to.set(middle.x + Math.cos(bird.round) * wide, 0, middle.z + Math.sin(bird.round) * wide * 0.7);
            to.y = SEA_Y + Math.max(land(to.x, to.z), 0) + kind.height + 2.5 * bird.own + Math.sin(time * 0.9 + bird.own * 20);
            if (woozy > 0 && !flock) {
              // Round and round the house, like stars round a bumped head.
              const turn = time * 2.1 + (i / WEAVERS) * Math.PI * 2;
              dazed.set(HOUSE_AT.x + Math.cos(turn) * 4.4, HOUSE_AT.y + 6.4 + 0.5 * Math.sin(turn * 2 + time) + 0.3 * Math.sin(time * 5 + i), HOUSE_AT.z + Math.sin(turn) * 4.4);
              to.lerp(dazed, woozy);
            }
          }
          to.sub(at);
          const far = to.length();
          const speed = landing ? clamp(far * 1.7, 1.2, kind.speed) : kind.speed;
          to.multiplyScalar(speed / Math.max(far, 0.001));
          const before = Math.atan2(going.x, going.z);
          going.lerp(to, 1 - Math.exp(-dt / (landing && far < 5 ? 0.16 : 0.42)));
          at.addScaledVector(going, dt);
          // Over the hill, not into it.
          if (!landing || far > 4) at.y = Math.max(at.y, SEA_Y + Math.max(land(at.x, at.z), 0) + 1.2);
          let swing = Math.atan2(going.x, going.z) - before;
          swing -= Math.round(swing / (Math.PI * 2)) * Math.PI * 2;
          if (dt > 0) bird.bank += (clamp((-swing / dt) * 0.28, -0.8, 0.8) - bird.bank) * (1 - Math.exp(-dt / 0.15));
          if (landing && far < 0.12) {
            bird.sitting = true;
            at.copy(perch);
            bird.turn = bird.wanted = Math.atan2(going.x, going.z);
            bird.bank = 0;
          }
          const level = Math.max(Math.hypot(going.x, going.z), 0.8);
          const tip = landing && far < 3 ? 0.5 * (1 - far / 3) : 0;
          face(body, at, going.x + (Math.hypot(going.x, going.z) < 0.01 ? 0.01 : 0), clamp(going.y, -level, level) * 0.7 + tip * level, going.z, kind.size * (flock ? 1 : 1 + 0.5 * woozy), bird.bank);
        }
        const [herd, wings, own] = flock ? [flying, egretWings, i - WEAVERS] : [weavers, weaverWings, i];
        if (flock) standing.setMatrixAt(own, bird.sitting ? body : NOWHERE);
        herd.setMatrixAt(own, flock && bird.sitting ? NOWHERE : body);
        // Small birds beat in bursts and drop between them; big ones row steadily.
        const climbing = clamp(going.y / kind.speed + 0.55, 0, 1);
        const burst = flock ? 1 : Math.max(climbing, Math.sin(time * 5.2 + bird.own * 30) > -0.35 ? 1 : 0);
        const beat = Math.sin(time * kind.beat * 6.283 * (0.9 + 0.2 * bird.own) + bird.own * 9);
        for (const [j, s] of [-1, 1].entries()) {
          if (bird.sitting) {
            // Folded: they are part of the body then.
            wing.copy(NOWHERE);
          } else {
            const lift = flock ? 0.12 + 0.62 * beat * (0.35 + 0.65 * climbing) : (0.15 + 0.95 * beat) * burst - 0.2 * (1 - burst);
            const long = flock ? 0.95 : 0.80 * (0.35 + 0.65 * burst);
            wing.copy(body).multiply(part.makeTranslation(s * 0.08, flock ? 0.05 : 0.36, 0)).multiply(part.makeRotationZ(s * lift)).multiply(part.makeScale(s * long, 1, 1));
          }
          wings.setMatrixAt(own * 2 + j, wing);
        }
      }
      for (const herd of [weavers, weaverWings, standing, flying, egretWings]) herd.instanceMatrix.needsUpdate = true;
    },
  };
};
