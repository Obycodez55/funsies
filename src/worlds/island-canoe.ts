import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, Vector3 } from "three";
import { clamp } from "../shared/math";
import { SEA_Y } from "./fall-path";
import { CANOE_AT, JETTY, KIND } from "./island-land";

/** Half its length, and where the rope is tied near its far tip. */
export const HALF_LONG = 4.7;
const BOW = { y: 1.2, z: -4.45 };
const POST = new Vector3(JETTY.to.x - 0.72, SEA_Y + 1.05, JETTY.to.z + 0.1);
/** It may drift this far from where it was left, before the jetty, the glass or the shore turns it back. */
const ROOM = { left: -5.5, right: 0.9, back: -3.2, front: 1.1 };
const MOST_TURN = 0.6;
const ROPE_LENGTH = 3.1;
const ALONG = 18;
const ROUND = 5;
const THICK = 0.042;

/** The canoe at its mooring: it bobs, drifts when you push it, and the rope brings it back. */
export const createMooring = () => {
  const body = new Group();
  body.matrixAutoUpdate = false;
  const at = { x: 0, z: 0, turn: 0, roll: 0, pitch: 0 };
  const going = { x: 0, z: 0, turn: 0, roll: 0, pitch: 0 };
  /** Where a hand has hold of it, along its length, and where that hand is. */
  let grip: { along: number; x: number; z: number } | null = null;
  let taut = false;
  let tugged = 0;
  const bow = new Vector3();

  const rope = new BufferGeometry();
  const count = (ALONG + 1) * ROUND;
  const [points, normals] = [new BufferAttribute(new Float32Array(count * 3), 3), new BufferAttribute(new Float32Array(count * 3), 3)];
  points.setUsage(DynamicDrawUsage);
  normals.setUsage(DynamicDrawUsage);
  const colour = new Color(0xb79f78);
  rope.setAttribute("position", points);
  rope.setAttribute("normal", normals);
  rope.setAttribute("aColor", new BufferAttribute(new Float32Array(Array.from({ length: count }, () => colour.toArray()).flat()), 3));
  rope.setAttribute("aKind", new BufferAttribute(new Float32Array(Array.from({ length: count }, () => [KIND.plain, 0]).flat()), 2));
  const index: number[] = [];
  for (let i = 0; i < ALONG; i++) {
    for (let j = 0; j < ROUND; j++) {
      const [a, b] = [i * ROUND + j, i * ROUND + ((j + 1) % ROUND)];
      index.push(a, b, a + ROUND, b, b + ROUND, a + ROUND);
    }
  }
  rope.setIndex(index);

  const hang = (): void => {
    bow.set(0, BOW.y, BOW.z).applyMatrix4(body.matrix);
    const across = Math.hypot(bow.x - POST.x, bow.z - POST.z);
    // Whatever length isn't needed hangs down in the middle.
    const sag = Math.min(Math.sqrt(Math.max(0.375 * across * (ROPE_LENGTH - across), 0.002)), 1.05);
    const [sx, sz] = [-(bow.z - POST.z) / across, (bow.x - POST.x) / across];
    for (let i = 0; i <= ALONG; i++) {
      const k = i / ALONG;
      const x = POST.x + (bow.x - POST.x) * k;
      const y = Math.max(POST.y + (bow.y - POST.y) * k - sag * 4 * k * (1 - k), SEA_Y - 0.12);
      const z = POST.z + (bow.z - POST.z) * k;
      for (let j = 0; j < ROUND; j++) {
        const turn = (j / ROUND) * Math.PI * 2;
        const [side, up] = [Math.cos(turn), Math.sin(turn)];
        points.setXYZ(i * ROUND + j, x + sx * side * THICK, y + up * THICK, z + sz * side * THICK);
        normals.setXYZ(i * ROUND + j, sx * side, up, sz * side);
      }
    }
    points.needsUpdate = normals.needsUpdate = true;
  };

  /** Push on it `along` its length: off-centre pushes swing it round. */
  const shove = (x: number, z: number, along: number): void => {
    const turn = CANOE_AT.turn + at.turn;
    going.x += x;
    going.z += z;
    going.turn += (along * Math.cos(turn) * x - along * Math.sin(turn) * z) * 0.075;
    // Pushed one way, it leans the other.
    const across = x * Math.cos(turn) - z * Math.sin(turn);
    going.roll += across * 0.30;
    going.pitch += (z * Math.cos(turn) + x * Math.sin(turn)) * 0.03;
  };

  return {
    body,
    rope,
    /** How fast it moves through the water. */
    get speed(): number {
      return Math.hypot(going.x, going.z) + Math.abs(going.turn) * 2.5;
    },
    shove,
    hold(along: number, x: number, z: number): void {
      grip = { along, x, z };
    },
    letGo(): void {
      grip = null;
    },
    /** 1 on the frame the rope pulls tight, by how hard. */
    get tug(): number {
      return tugged;
    },
    update(dt: number, time: number): void {
      tugged = 0;
      const steps = Math.max(1, Math.ceil(dt / 0.02));
      const h = Math.min(dt, 0.12) / steps;
      for (let i = 0; i < steps && h > 0; i++) {
        const turn = CANOE_AT.turn + at.turn;
        if (grip) {
          const x = CANOE_AT.x + at.x + Math.sin(turn) * grip.along;
          const z = CANOE_AT.z + at.z + Math.cos(turn) * grip.along;
          const [dx, dz] = [grip.x - x, grip.z - z];
          const pull = Math.min(1, 3.2 / Math.max(Math.hypot(dx, dz), 0.01)) * 5.5 * h;
          shove(dx * pull, dz * pull, grip.along);
        }
        // The lazy pull of the rope's own weight, then the hard edges of its room.
        going.x += (-0.30 * at.x - 9 * (Math.max(at.x - ROOM.right, 0) + Math.min(at.x - ROOM.left, 0))) * h;
        going.z += (-0.30 * at.z - 9 * (Math.max(at.z - ROOM.front, 0) + Math.min(at.z - ROOM.back, 0))) * h;
        going.turn += (-0.42 * at.turn - 9 * (at.turn - clamp(at.turn, -MOST_TURN, MOST_TURN))) * h;
        const [bx, bz] = [CANOE_AT.x + at.x + Math.sin(turn) * BOW.z - POST.x, CANOE_AT.z + at.z + Math.cos(turn) * BOW.z - POST.z];
        const over = Math.hypot(bx, bz) - ROPE_LENGTH;
        if (over > 0) {
          const away = Math.hypot(bx, bz);
          const speed = (going.x * bx + going.z * bz) / away;
          if (!taut && speed > 0.25) tugged = Math.min(1, speed / 1.6);
          const pull = Math.min(over * 14, 14) * h;
          shove((-bx / away) * pull, (-bz / away) * pull, BOW.z);
        }
        taut = over > -0.05;
        going.roll += -11 * at.roll * h;
        going.pitch += -14 * at.pitch * h;
        for (const [name, drag] of [["x", 0.75], ["z", 0.6], ["turn", 0.9], ["roll", 1.1], ["pitch", 1.6]] as const) {
          going[name] *= Math.exp(-drag * h);
          at[name] += going[name] * h;
        }
      }
      going.roll = clamp(going.roll, -0.9, 0.9);
      const t = time;
      body.position.set(CANOE_AT.x + at.x + 0.10 * Math.sin(t * 0.37), SEA_Y + 0.02 + 0.06 * Math.sin(t * 0.9), CANOE_AT.z + at.z + 0.08 * Math.sin(t * 0.29 + 1));
      body.rotation.set(0.018 * Math.sin(t * 0.8 + 1) + at.pitch, CANOE_AT.turn + at.turn + 0.03 * Math.sin(t * 0.23), 0.035 * Math.sin(t * 1.07) + clamp(at.roll, -0.3, 0.3));
      body.updateMatrix();
      hang();
    },
  };
};
export type Mooring = ReturnType<typeof createMooring>;
