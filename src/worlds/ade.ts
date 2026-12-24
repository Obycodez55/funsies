import type { RoomSound } from "../core/room-sound";
import { type Bone, BufferAttribute, Group, type Material, Matrix4, Mesh, Object3D, PlaneGeometry, Quaternion, Skeleton, SkinnedMesh, SphereGeometry, type Texture, Vector3, Vector4 } from "three";
import { clamp, lerp, smooth } from "../shared/math";
import { type AdeParts, ARM, EYE_AT, HAND_REST, HEAD_AT, createBones, type SisterParts } from "./ade-body";
import { createAdeLook, type Face, paintKufi } from "./ade-look";
import type { Uniforms } from "./room-light";
import { FLOOR, SEAT } from "./room-set";

export type Part = "head" | "cap" | "nose" | "ear" | "tummy" | "handR" | "handL" | "footR" | "footL" | "arm" | "leg" | "chest";
export type Side = "R" | "L";
export type Act =
  | "idle" | "hello" | "nose" | "tummy" | "offer" | "five" | "tickle" | "sulk" | "listen" | "speak"
  | "drum" | "read" | "sleep" | "reach" | "kick" | "header" | "eat" | "bird" | "octopus" | "wow" | "shrug" | "wake" | "gaze" | "kufi" | "pray" | "recite" | "walk" | "clap" | "draw" | "call" | "abed" | "stir"
  | "whale" | "saturn" | "proud" | "beg" | "peekaboo" | "press" | "show" | "dance" | "boop" | "leap" | "freeze" | "mime" | "wince" | "giggle" | "look" | "squint" | "dribble" | "cheer" | "cover" | "boo";

/** Sounds he wants made: what, and how strongly. */
export type Say = (what: RoomSound, strong: number, high?: number) => void;

const REST = {
  lean: 0.05, sway: 0, twist: 0, shrug: 0, up: 0,
  headX: 0, headY: 0, headZ: 0,
  mouth: 0, smile: 0.24, purse: 0, jaw: 0, puff: 0, squeeze: 0, squash: 0,
  lidR: 0, lidL: 0, lower: 0, browR: 0.12, browL: 0.12, tilt: 0.42,
  shinR: 0, shinL: 0, thighR: 0, thighL: 0, footR: 0, footL: 0,
  capUp: 0, capX: 0, capZ: 0,
  turn: 0, tip: 0, drop: 0, kneel: 0, stand: 0, lie: 0,
  /** Weight on one leg, bent from the hips, forehead to the floor, and knees bent. */
  hip: 0, bow: 0, down: 0, crouch: 0, yaw: 0,
};
type Channel = keyof typeof REST;
type Pose = Record<Channel, number>;
/** How quickly each part answers, in swings a second, and how much it wobbles after (1 is not at all). */
const FEEL: Partial<Record<Channel, [number, number]>> = {
  lean: [2.6, 0.55], sway: [2.0, 0.6], twist: [2.2, 0.7], shrug: [5, 0.6], up: [3.4, 0.45],
  headX: [2.9, 0.62], headY: [2.6, 0.72], headZ: [2.3, 0.6],
  mouth: [9, 0.8], smile: [4, 0.8], purse: [7, 0.8], jaw: [5, 0.8], puff: [6, 0.6], squeeze: [6, 0.32], squash: [4.5, 0.35],
  lidR: [11, 1], lidL: [11, 1], lower: [7, 1], browR: [6, 0.6], browL: [6, 0.6], tilt: [5, 0.8],
  shinR: [2.4, 0.3], shinL: [2.4, 0.3], thighR: [3, 0.5], thighL: [3, 0.5], footR: [4, 0.4], footL: [4, 0.4],
  capUp: [4.5, 0.32], capX: [4, 0.3], capZ: [4, 0.3], turn: [2.0, 0.85], kneel: [1.7, 1], stand: [1.7, 1], lie: [1.1, 1], tip: [1.6, 0.62], drop: [1.8, 0.7],
  hip: [0.75, 0.85], bow: [1.0, 1], down: [0.95, 1], crouch: [2.6, 0.7], yaw: [2.2, 0.7],
};

interface ArmPose {
  at: Vector3;
  fingers: Vector3;
  palm: Vector3;
  curl: number;
  spread: number;
  /** Which way his elbow points. */
  elbow: Vector3;
  /** Each finger moving by itself, and one finger held out straight. */
  wiggle: number;
  point: number;
}
const armPose = (): ArmPose => ({ at: new Vector3(), fingers: new Vector3(), palm: new Vector3(), curl: 0.3, spread: 0, elbow: new Vector3(), wiggle: 0, point: 0 });

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const swing = (state: { x: number; v: number }, to: number, hertz: number, damp: number, dt: number): void => {
  const w = hertz * 6.2832;
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    state.v += ((to - state.x) * w * w - 2 * damp * w * state.v) * h;
    state.x += state.v * h;
  }
};
/** When each part of the prayer begins, in seconds. */
const SALAH = { bow: 9.5, rise: 13.2, kneel: 15.4, first: 17.0, sit: 21.6, second: 23.4, last: 28, right: 36.5, ask: 42 };
/** How fast the bird's wings beat, his hands and its shadow together. */
export const FLAP = 7.5;
/** 0 to 1 and back again, between two moments. */
const pulse = (t: number, from: number, peak: number, to: number): number => smooth(from, peak, t) * (1 - smooth(peak, to, t));
const between = (t: number, from: number, to: number, soft = 0.2): number => smooth(from, from + soft, t) * (1 - smooth(to - soft, to, t));

export const createAde = async (light: Uniforms, software: boolean, breathe: () => Promise<void>, say: Say, face: Face, adire: Texture, parts: AdeParts, hers: SisterParts | null = null) => {
  /** She is made on the same bones as he is, at a smaller size. */
  const scale = hers ? 0.8 : 1;
  const cloths = { adire, kufi: hers ? null : paintKufi() };
  await breathe();
  const look = createAdeLook(light, face, cloths, software);
  const frame = createBones();
  const bone = (name: string): Bone => frame.names.get(name)!;

  const root = new Group();
  root.add(bone("hips"));
  root.updateMatrixWorld(true);
  const skeleton = new Skeleton(frame.bones);
  const skinned = (geometry: SkinnedMesh["geometry"], material: Material): void => {
    const mesh = new SkinnedMesh(geometry, material);
    mesh.frustumCulled = false;
    root.add(mesh);
    mesh.bind(skeleton, new Matrix4());
  };
  for (const geometry of parts.skin) skinned(geometry, look.skin);
  if (hers) {
    skinned(hers.gown, look.gown);
    for (const geometry of hers.sleeves) skinned(geometry, look.gown);
    skinned(hers.veil, look.veil);
  } else {
    for (const geometry of parts.shirt) skinned(geometry, look.shirt);
    skinned(parts.trousers, look.trousers);
  }

  const head = new Group();
  head.position.set(...HEAD_AT).sub(frame.rest.get(bone("head"))!);
  bone("head").add(head);
  const put = (geometry: Mesh["geometry"], material: Material, to: Object3D = head): Mesh => {
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    to.add(mesh);
    return mesh;
  };
  // Told apart in the shadow pass, where his face has to move too.
  const mark = (geometry: Mesh["geometry"], how: number): void => void geometry.setAttribute("soft", new BufferAttribute(new Float32Array(geometry.getAttribute("position").count).fill(how), 1));
  if (!hers) mark(parts.head, 1);
  // His eyebrows would draw a line right across his forehead, so they throw no shadow.
  if (!hers) mark(parts.brow, 2);
  put(parts.head, look.head);
  if (!hers) put(parts.hair, look.hair);
  put(parts.teeth, look.teeth);
  put(parts.tongue, look.tongue);
  const cap = new Group();
  if (!hers) put(parts.cap, look.cap, cap);
  head.add(cap);
  const brows = [put(parts.brow, look.brow), put(parts.brow, look.brow)] as const;
  const ball = new SphereGeometry(1, 48, 32);
  const visor = new PlaneGeometry(1, 1, 36, 14);
  const eyes = ([1, -1] as const).map((side) => {
    const gaze = { value: new Vector3(0, 0, 1) };
    const lids = { value: new Vector4(0.5, -0.5, 0, 0) };
    const upper = { value: new Vector4(0.5, 0, 1, 0) };
    const lower = { value: new Vector4(-0.5, 0, -1, 0) };
    const group = new Group();
    group.position.set(EYE_AT[0] * side, EYE_AT[1], EYE_AT[2]);
    put(ball, look.eye(gaze, lids), group);
    put(visor, look.lid(upper), group);
    put(visor, look.lid(lower), group);
    head.add(group);
    return { side, group, gaze: gaze.value, lids: lids.value, upper: upper.value, lower: lower.value };
  });

  // Only once everything is on its bones, which are all measured at his size.
  root.scale.setScalar(scale);

  // ─── Where everything is ───────────────────────────────────────────────────

  const state = {} as Record<Channel, { x: number; v: number }>;
  const pose = { ...REST } as Pose;
  for (const key of Object.keys(REST) as Channel[]) state[key] = { x: REST[key], v: 0 };
  const arms = { R: armPose(), L: armPose() };
  const armNow = (["R", "L"] as const).map((side) => ({
    side, s: side === "R" ? 1 : -1,
    want: arms[side],
    at: [0, 1, 2].map(() => ({ x: 0, v: 0 })),
    fingers: new Vector3(side === "R" ? -0.2 : 0.2, -0.2, 1), palm: new Vector3(0, -1, 0), elbow: new Vector3(side === "R" ? 1 : -1, -0.4, -0.6),
    curl: { x: 0.3, v: 0 }, spread: { x: 0, v: 0 }, wiggle: 0, point: 0,
  }));

  const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
  /** How they are sitting, standing or walking, whatever else they do. */
  const base = { stand: 0, kneel: 0, turn: 0, lie: 0, /** On his side rather than his back. */ side: 0, bed: FLOOR, stride: 0, phase: 0, arms: "swing" as "swing" | "hold" | "down" | "up" | "push" | "sneak" | "run" | "hop", seat: SEAT.y, book: v(0, FLOOR + 2, -3) };
  /** Hands resting on his knees. */
  const lap = (side: Side): void => {
    const s = side === "R" ? 1 : -1;
    const arm = arms[side];
    arm.at.set(s * 2.35, 2.72, 2.5);
    arm.fingers.set(-s * 0.18, -0.22, 1);
    arm.palm.set(-s * 0.1, -1, -0.2);
    arm.elbow.set(s, -0.25, -0.75);
    arm.curl = 0.24;
    arm.spread = arm.wiggle = arm.point = 0;
  };
  const place = (side: Side, at: [number, number, number], fingers: [number, number, number], palm: [number, number, number], curl: number, elbow: [number, number, number] = [1, -0.5, -0.5], spread = 0): void => {
    const s = side === "R" ? 1 : -1;
    const arm = arms[side];
    arm.at.set(at[0] * s, at[1], at[2]);
    arm.fingers.set(fingers[0] * s, fingers[1], fingers[2]);
    arm.palm.set(palm[0] * s, palm[1], palm[2]);
    arm.elbow.set(elbow[0] * s, elbow[1], elbow[2]);
    arm.curl = curl;
    arm.spread = spread;
    arm.wiggle = arm.point = 0;
  };
  for (const arm of armNow) {
    lap(arm.side);
    arm.at.forEach((axis, i) => (axis.x = arm.want.at.getComponent(i)));
  }

  const one = new Quaternion();
  const two = new Quaternion();
  const [mA, mB] = [new Matrix4(), new Matrix4()];
  /** The turn that takes one pair of directions to another. */
  const turnTo = (from: Vector3, fromSide: Vector3, to: Vector3, toSide: Vector3, out: Quaternion): Quaternion => {
    const basis = (a: Vector3, b: Vector3, m: Matrix4): Matrix4 => {
      const x = a.clone().normalize();
      const z = x.clone().cross(b);
      if (z.lengthSq() < 1e-8) z.set(0, 0, 1);
      z.normalize();
      return m.makeBasis(x, z.clone().cross(x), z);
    };
    basis(from, fromSide, mA);
    basis(to, toSide, mB);
    return out.setFromRotationMatrix(mB.multiply(mA.transpose()));
  };
  /** A bone's place and turn, seen from his seat. */
  const locate = (of: Object3D, at: Vector3, turn: Quaternion): void => {
    at.set(0, 0, 0);
    turn.identity();
    for (let b: Object3D | null = of; b && b !== root; b = b.parent) {
      at.applyQuaternion(b.quaternion).add(b.position);
      turn.premultiply(b.quaternion);
    }
  };
  const setTurn = (of: Bone, turn: Quaternion): void => {
    locate(of.parent!, v(0, 0, 0), one);
    of.quaternion.copy(one.invert()).multiply(turn);
  };

  const FINGER_NAMES = ["thumb", "index", "middle", "ring", "little"];
  const bendArm = (arm: (typeof armNow)[number]): void => {
    const { side, s } = arm;
    const rest = HAND_REST(s as 1 | -1);
    const from = v(0, 0, 0);
    locate(bone(`upper${side}`), from, two);
    const to = v(arm.at[0]!.x, arm.at[1]!.x, arm.at[2]!.x).sub(from);
    const far = clamp(to.length(), 1.2, ARM.upper + ARM.fore - 0.04);
    to.normalize();
    const out = arm.elbow.clone().addScaledVector(to, -arm.elbow.dot(to));
    if (out.lengthSq() < 1e-4) out.set(s, 0, 0);
    out.normalize();
    const reach = (ARM.upper ** 2 - ARM.fore ** 2 + far * far) / (2 * far);
    const high = Math.sqrt(Math.max(ARM.upper ** 2 - reach * reach, 0));
    const upperWay = to.clone().multiplyScalar(reach).addScaledVector(out, high).normalize();
    const elbowAt = from.clone().addScaledVector(upperWay, ARM.upper);
    const foreWay = from.clone().addScaledVector(to, far).sub(elbowAt).normalize();
    const hinge = out.clone().cross(to);
    const restHinge = rest.fingers.clone().cross(v(0, 0, 1));
    const upperTurn = turnTo(rest.fingers, restHinge, upperWay, hinge, new Quaternion());
    setTurn(bone(`upper${side}`), upperTurn);
    // His wrist turns partly from the forearm, as it does in us.
    const foreTurn = turnTo(rest.fingers, restHinge, foreWay, hinge, new Quaternion());
    const palmNow = rest.palm.clone().applyQuaternion(foreTurn);
    const wanted = arm.palm.clone().addScaledVector(foreWay, -arm.palm.dot(foreWay));
    if (wanted.lengthSq() > 0.02) {
      wanted.normalize();
      const angle = Math.atan2(palmNow.clone().cross(wanted).dot(foreWay), palmNow.dot(wanted));
      foreTurn.premultiply(one.setFromAxisAngle(foreWay, clamp(angle, -2.2, 2.2) * 0.62));
    }
    setTurn(bone(`fore${side}`), foreTurn);
    setTurn(bone(`hand${side}`), turnTo(rest.fingers, rest.palm, arm.fingers, arm.palm, new Quaternion()));
    const curl = arm.curl.x;
    FINGER_NAMES.forEach((name, i) => {
      const thumb = i === 0;
      const each = (curl + arm.wiggle * Math.sin(time * 4.6 + i * 1.35 + s)) * (thumb ? 0.55 : 1 + 0.12 * (i - 2)) * (i === 1 ? 1 - arm.point : 1);
      for (const joint of [0, 1]) {
        const b = bone(`${name}${joint}${side}`);
        b.quaternion.setFromAxisAngle(AXIS.set(0, thumb ? 0.5 * s : 0, -s).normalize(), each * (joint ? 1.25 : 1.15));
        if (!joint && !thumb) b.quaternion.premultiply(one.setFromAxisAngle(rest.palm, s * arm.spread.x * (i - 2.4) * 0.16));
      }
    });
  };
  const AXIS = new Vector3();

  // ─── What he is doing ──────────────────────────────────────────────────────

  let time = 0;
  let act: Act = "hello";
  let since = 0;
  let beat = 0;
  let side: Side = "R";
  let strength = 1;
  let blinkIn = 1.5;
  let blinkFor = 1;
  let petted = 0;
  let petSide = 0;
  let hummed = 0;
  /** Where they mean to look this moment: at you, at the other one, straight ahead, at a place, or wherever takes their fancy. */
  let toward: "mind" | "you" | "peer" | "ahead" | "at" = "mind";
  const lookAt = v(0, 0, 0);
  const seeAt = (x: number, y: number, z: number): void => {
    toward = "at";
    root.localToWorld(lookAt.set(x, y, z));
  };
  /** What takes their fancy, and for how much longer. */
  let mind: "you" | "peer" | "room" = "you";
  let mindFor = 2;
  const roomSpot = v(0, 0, 0);
  const jitter = v(0, 0, 0);
  let jitterIn = 0;
  /** Where the head has settled, which the eyes leave long before it follows. */
  const settled = { yaw: 0, pitch: 0, wait: 0 };
  /** How far the line of your hand passes from the middle of his head and from an ear, in head-sized units. */
  const hand = { head: Infinity, ear: Infinity };
  /** How still he holds his head for a hand that has come close: he'd only turn his ear away by following it. */
  let still = 0;
  let peer: Vector3 | null = null;
  let watch: Vector3 | null = null;
  let sights: readonly Vector3[] = [];
  /** Small things done with nothing to do. */
  let fidget = "";
  let fidgetIn = 2;
  let fidgetT = 0;
  let mood = 0;
  let lastTurn = 0;
  let shoved = 0;
  let voiceLevel = 0;
  let sleepy = 0;
  let reachAt: Vector3 | null = null;
  const target = v(0, 8, 40);
  const seen = v(0, 8, 40);
  const once = new Set<string>();
  const cue = (name: string, at: number, run: () => void): void => {
    if (since < at || once.has(name)) return;
    once.add(name);
    run();
  };
  const start = (next: Act, on: Side = "R", strong = 1): void => {
    // Lying down, he only ever goes back to sleep.
    act = next === "idle" && base.lie ? "abed" : next;
    since = 0;
    beat = 0;
    side = on;
    strength = strong;
    once.clear();
  };

  /** On his right side with his hands under his cheek. */
  const curled = (p: Pose): void => {
    p.headZ = 0.10;
    p.headX = 0.10;
    place("L", [1.9, 5.1, 2.6], [-0.1, 1, 0.25], [-1, 0.1, 0], 0.15, [0.4, -0.8, 0.6]);
    place("R", [-0.6, 4.7, 3.1], [-0.5, 0.9, 0.1], [-0.9, 0, -0.4], 0.2, [0.7, -0.6, 0.5]);
  };

  let happy = 0;
  let crossed = 0;
  let headFree = 1;
  const fidgets = (p: Pose, dt: number): void => {
    fidgetIn -= dt;
    fidgetT += dt;
    if (fidgetIn < 0) {
      const from = base.stand ? ["hips", "behind", "elbow", "scratch", "", "sway"] : base.kneel ? ["", "lean", "scratch", "clasp"] : ["", "seat", "clasp", "tap", "scratch", "lean"];
      const could = from.filter((one) => one !== fidget);
      fidget = could[Math.floor(Math.random() * could.length)]!;
      fidgetT = 0;
      fidgetIn = fidget === "scratch" ? 1.9 : 4.5 + 6 * Math.random();
      mood = Math.random();
    }
    const s = leftish;
    const [one, two]: [Side, Side] = s > 0 ? ["R", "L"] : ["L", "R"];
    if (base.stand) p.hip = s * (0.75 + 0.2 * Math.sin(time * 0.4));
    if (fidget === "hips") {
      place(one, [2.75, 1.75, 0.5], [-0.75, -0.55, 0.45], [-0.6, 0.1, -0.7], 0.55, [1, 0.1, -0.5]);
      p.hip = s;
      p.headZ = -0.06 * s;
    } else if (fidget === "behind") {
      place(one, [0.5, 0.9, -2.0], [-0.9, -0.4, -0.1], [0, 0, 1], 0.5, [1, 0, -0.7]);
      place(two, [0.2, 0.6, -2.4], [-0.9, -0.4, -0.1], [0, 0, 1], 0.5, [1, 0, -0.7]);
      p.sway = 0.05 * Math.sin(time * 1.7);
      p.lean = 0;
    } else if (fidget === "elbow") {
      place(one, [-1.7, 2.7, 1.6], [-0.9, 0.1, -0.3], [0, 0, -1], 0.6, [1, -0.5, 0.2]);
    } else if (fidget === "scratch") {
      const go = between(fidgetT, 0, 1.7, 0.35);
      place(one, [lerp(2.6, 3.5, go), lerp(3, 8.3 + 0.25 * Math.sin(time * 19), go), lerp(2.4, 1.6, go)], [-0.35, 0.9, 0.1], [-1, 0, 0], 0.75, [1, -0.7, 0]);
      p.headZ = 0.13 * s * go;
      p[one === "R" ? "lidR" : "lidL"] = 0.4 * go;
    } else if (fidget === "sway") {
      p.hip = Math.sin(time * 1.5);
      p.sway = 0.05 * Math.sin(time * 1.5 + 0.5);
    } else if (fidget === "seat") {
      place(one, [3.1, 0.35, -0.6], [0.3, -0.4, 0.8], [0, -1, 0], 0.25, [1, 0, -0.8]);
      p.sway = -0.09 * s;
      p.lean = -0.04;
      p.hip = s * 0.5;
    } else if (fidget === "clasp") {
      place("R", [0.35, 2.15, 3.7], [-0.7, -0.35, 0.6], [-0.4, -0.2, -0.8], 0.65, [1, -0.1, -0.5]);
      place("L", [0.35, 2.45, 3.9], [-0.7, -0.35, 0.6], [-0.4, -0.2, -0.8], 0.65, [1, -0.1, -0.5]);
      p.lean = 0.16;
    } else if (fidget === "tap") {
      arms[one].wiggle = 0.4;
      arms[one].at.y += 0.10 * Math.max(Math.sin(time * 9), 0);
      p.headZ = 0.04 * Math.sin(time * 4.5);
    } else if (fidget === "lean") {
      place(one, [2.3, 2.55, 3.6], [-0.35, -0.5, 0.8], [0, -1, -0.2], 0.35, [1, 0.35, -0.3]);
      p.lean = 0.20;
      p.sway = 0.07 * s;
      p.twist = -0.08 * s;
    }
  };
  /** Which side they favour, which changes now and then. */
  let leftish = Math.random() < 0.5 ? 1 : -1;

  const HOW: Record<Act, (p: Pose, t: number, dt: number) => boolean> = {
    idle: (p, _t, dt) => {
      if (Math.random() < dt / 14) leftish = -leftish;
      fidgets(p, dt);
      return false;
    },
    look: (p, t, dt) => {
      // Taken up with something out there.
      const spot_ = watch ?? peer;
      if (spot_ && strength < 4) {
        // A look over his shoulder.
        toward = "at";
        lookAt.copy(spot_);
        const off = wrap(Math.atan2(spot_.x - root.position.x, spot_.z - root.position.z) - base.turn);
        p.turn = Math.sign(off) * clamp(Math.abs(off) - 1.3, 0, 1.1);
        p.browR = 0.7;
        p.browL = -0.1;
        p.purse = 0.3;
        return t > strength;
      }
      fidgets(p, dt);
      seeAt(6 * Math.sin(t * 0.23), 5 + 2 * Math.sin(t * 0.31), 60);
      p.smile = 0.2;
      return t > strength;
    },
    squint: (p, t) => {
      // One eye to the telescope and the other shut.
      const go = between(t, 0.1, strength - 0.3, 0.5);
      toward = "at";
      if (watch) lookAt.copy(watch);
      p.lean = 0.26 * go;
      p.headZ = -0.10 * go;
      p.lidL = 1.0 * go;
      p.browR = 0.6 * go;
      p.browL = -0.3 * go;
      p.smile = 0.3 + 0.5 * smooth(2, 2.6, t);
      p.mouth = 0.18 * between(t, 2, 3.2);
      place("R", [lerp(2.6, 2.0, go), lerp(3, 7.0, go), lerp(2.0, 4.6, go)], [-0.3, 0.6, 0.75], [-0.9, 0, 0.1], 0.6, [1, -0.6, -0.2]);
      p.shinL = 0.12 * Math.sin(t * 2.1);
      return t > strength;
    },
    hello: (p, t) => {
      const up = between(t, 0.5, 2.6, 0.35);
      if (up > 0.02) place("R", [lerp(3.4, 4.3, up), lerp(3, 6.3, up), 3.0], [0.25 + 0.55 * Math.sin(t * 11) * smooth(0.8, 1.1, t), 1, 0.1], [0, 0, 1], 0.08, [1, -0.7, -0.2], 0.8);
      cue("hey", 0.6, () => say("hey", 0.7));
      toward = "you";
      p.smile = 0.85;
      p.mouth = 0.42 * between(t, 0.6, 1.5);
      p.hip = 0.5;
      p.browR = p.browL = 0.7 * between(t, 0.3, 2);
      p.headZ = 0.12 * Math.sin(t * 3) * up;
      p.up = 0.25 * pulse(t, 0.4, 0.6, 0.9);
      return t > 2.8;
    },
    nose: (p, t) => {
      toward = "you";
      crossed = between(t, 0.02, 0.95, 0.12);
      headFree = 0.25;
      p.squeeze = 1 - smooth(0.05, 0.2, t);
      p.browR = p.browL = 0.8 * between(t, 0.05, 1.2);
      p.purse = 0.5 * between(t, 0.1, 0.9);
      p.smile = 0.1;
      // Ah… ah…
      const itch = smooth(0.8, 1.1, t) * (1 - smooth(2.28, 2.33, t));
      const gulp = 0.55 * pulse(t, 0.95, 1.35, 1.6) + smooth(1.6, 2.15, t) * (1 - smooth(2.28, 2.33, t));
      p.squeeze += 0.25 * itch * Math.sin(t * 30);
      p.headX = -0.42 * gulp;
      p.lean = 0.05 - 0.16 * gulp;
      p.up = 0.22 * gulp;
      p.mouth = 0.62 * gulp;
      p.lidR = p.lidL = 0.75 * smooth(1.0, 1.5, t) * (1 - smooth(2.3, 2.7, t)) + between(t, 2.24, 2.62, 0.06);
      p.tilt = 0.9 * itch;
      cue("ah", 0.98, () => say("sniff", 0.6));
      cue("ah2", 1.62, () => say("sniff", 1));
      cue("choo", 2.29, () => {
        say("sneeze", 1);
        state.capUp.v = 26;
        state.capX.v = -7;
        state.headX.v = 11;
        state.shinR.v = state.shinL.v = 9;
      });
      const out = between(t, 2.29, 2.62, 0.08);
      p.headX += 0.55 * out;
      p.lean += 0.42 * out;
      p.purse += 0.7 * out;
      p.mouth += 0.4 * out;
      p.squash = out;
      p.shrug = 0.6 * itch + out;
      // Then a wipe with the back of his hand, and a sheepish grin.
      const wipe = between(t, 2.95, 3.95, 0.3);
      if (wipe > 0.01) {
        const rub = 0.35 * Math.sin(t * 13);
        place("R", [lerp(2.4, 1.35 + rub, wipe), lerp(3.5, 7.95, wipe), lerp(3.2, 4.55, wipe)], [-1, 0.35, 0.05], [0, -0.3, 1], 0.75, [1, -0.7, 0.2]);
        p.headX += 0.12;
        p.lidR = p.lidL = Math.max(p.lidR, 0.6 * wipe);
      }
      cue("sniff", 3.2, () => say("sniff", 0.5));
      p.smile = lerp(p.smile, 0.95, smooth(3.6, 4.0, t));
      return t > 4.6;
    },
    tummy: (p, t) => {
      toward = "you";
      const go = 1 - smooth(1.1 + 0.5 * strength, 1.7 + 0.6 * strength, t);
      const shake = Math.sin(t * 47) * go;
      happy = go;
      p.lean = 0.05 + (0.30 + 0.14 * strength) * go + 0.03 * shake;
      p.headX = -0.10 * go + 0.07 * shake;
      p.headZ = 0.17 * petSideOf() * go;
      p.sway = -0.12 * petSideOf() * go;
      p.shrug = 0.75 * go + 0.35 * shake;
      p.mouth = (0.62 + 0.25 * Math.sin(t * 24)) * go;
      p.smile = 1.1;
      p.up = 0.10 * shake;
      p.thighR = p.thighL = -0.24 * go;
      p.shinR = -0.5 * go * (0.5 + 0.5 * Math.sin(t * 17));
      p.shinL = -0.5 * go * (0.5 - 0.5 * Math.sin(t * 17));
      const guard = smooth(0.12, 0.3, t) * go;
      if (guard > 0.05) {
        place("R", [0.95, 3.15, 3.05], [-1, -0.15, 0.1], [0, 0, -1], 0.25, [1, -0.2, 0.3]);
        place("L", [1.05, 2.45, 3.25], [-1, 0.05, 0.1], [0, 0, -1], 0.25, [1, -0.2, 0.3]);
      }
      cue("giggle", 0.05, () => say("giggle", 0.7 + 0.3 * strength));
      if (strength > 1.4) cue("more", 1.0, () => say("laugh", 0.8));
      return t > 1.9 + 0.6 * strength;
    },
    offer: (p, t) => {
      toward = t % 3.1 > 2.3 ? "at" : "you";
      if (toward === "at") seeAt((side === "R" ? 1 : -1) * 4.1, 6.5, 4.6);
      palmUp(1);
      p.browR = p.browL = 0.5;
      p.smile = 0.8;
      p.headZ = (side === "R" ? 0.12 : -0.12) * (1 + 0.3 * Math.sin(t * 3));
      p.up = 0.07 * Math.max(Math.sin(t * 5), 0);
      return t > 6;
    },
    five: (p, t) => {
      const back = pulse(t, 0, 0.07, 0.5);
      toward = "you";
      palmUp(1);
      arms[side].at.z -= 2.0 * back;
      arms[side].at.y += 0.3 * back;
      happy = between(t, 0.05, 1.1, 0.1);
      p.smile = 1.15;
      p.mouth = 0.7 * between(t, 0.05, 1.2, 0.1);
      p.browR = p.browL = 0.8;
      p.up = 0.34 * pulse(t, 0.1, 0.25, 0.5) + 0.22 * pulse(t, 0.5, 0.65, 0.9);
      p.lean = 0.05 - 0.12 * back;
      p.twist = (side === "R" ? -0.18 : 0.18) * back;
      // The other fist, in triumph.
      const pump = between(t, 0.3, 1.25, 0.2);
      if (pump > 0.05) place(side === "R" ? "L" : "R", [3.1, 4.3 + 1.1 * Math.abs(Math.sin(t * 8)), 3.0], [0, 1, 0.2], [-1, 0, 0], 1.25, [1, -1, -0.2]);
      cue("slap", 0, () => {
        say("slap", strength);
        state.shinR.v = 6;
        state.shinL.v = -6;
      });
      cue("laugh", 0.2, () => say("laugh", 0.75));
      return t > 1.7;
    },
    tickle: (p, t) => {
      const other: Side = side === "R" ? "L" : "R";
      const go = 1 - smooth(1.3, 1.7, t);
      toward = "you";
      happy = Math.max(go, between(t, 1.5, 4.4));
      p[`shin${side}`] = (-0.55 + 0.45 * Math.sin(t * 31)) * go;
      p[`foot${side}`] = 0.5 * Math.sin(t * 37) * go;
      p[`thigh${side}`] = -0.30 * go;
      p[`shin${other}`] = -0.25 * go;
      p.lean = -0.16 * go;
      p.mouth = 0.7 * go;
      p.smile = 1.1;
      p.shrug = 0.7 * go + 0.3 * Math.sin(t * 40) * go;
      p.headX = -0.18 * go;
      cue("laugh", 0.04, () => say("laugh", 0.9));
      if (go > 0.05) for (const s of ["R", "L"] as const) place(s, [3.5, 1.15, -0.4], [0.3, -0.4, 0.8], [0, -1, 0], 0.5, [1, 0.3, -1]);
      if (strength < 1.6) return t > 1.9;
      // Right off the back of the stool.
      const over = smooth(1.25, 1.7, t) * (1 - smooth(3.3, 4.1, t));
      p.tip = -1.45 * over;
      p.drop = 3.4 * over;
      if (over > 0.02) {
        p.shinR = -0.6 + 0.5 * Math.sin(t * 9);
        p.shinL = -0.6 - 0.5 * Math.sin(t * 9);
        p.mouth = 0.6 * Math.abs(Math.sin(t * 13));
        for (const s of ["R", "L"] as const) place(s, [4.4, 6.8, 1.6], [0.5, 1, 0.2], [0, 0, 1], 0.1, [1, -0.5, -0.5], 1);
      }
      cue("thump", 1.6, () => say("thump", 1));
      cue("again", 2.0, () => say("giggle", 1));
      cue("up", 3.7, () => say("huff", 0.4));
      return t > 4.8;
    },
    sulk: (p, t) => {
      const away = 1 - smooth(strength > 5 ? 1e6 : 5.5, 1e6, t);
      p.turn = 2.35 * away;
      p.smile = -0.55;
      p.tilt = -0.9;
      p.headX = 0.16;
      p.shrug = 0.5;
      headFree = t < 0.8 ? 0.6 : 0.2;
      seeAt(1.2, -4, 9);
      // Now and then, a look over his shoulder to see if you are still there.
      const peek = between(t % 4.2, 2.6, 3.7, 0.3);
      if (t > 2) {
        if (peek > 0.3) toward = "you";
        headFree = Math.max(peek, 0.2);
        p.twist = -0.3 * peek;
      }
      for (const s of ["R", "L"] as const) place(s, [-0.55, 3.75 + (s === "R" ? 0.5 : 0), 3.0], [-1, 0.25, -0.25], [0, 0, -1], 0.4, [1, -0.3, 0.5]);
      cue("huff", 0.1, () => say("huff", 1));
      return t > 9;
    },
    listen: (p, t) => {
      const up = smooth(0, 0.35, t);
      place("R", [lerp(2.6, 4.35, up), lerp(3, 9.6, up), 2.0], [-0.12, 1, 0.12], [-0.45, 0, 1], 0.4, [1, -1, 0]);
      p.headY = -0.30;
      p.headZ = -0.20;
      p.lean = 0.17;
      p.browR = 0.7;
      p.browL = 0.4;
      p.mouth = 0.06 + 0.10 * voiceLevel;
      p.smile = 0.3;
      toward = "you";
      headFree = 0.5;
      return false;
    },
    speak: (p, t) => {
      toward = peer && t % 5 > 3.6 ? "peer" : "you";
      p.mouth = clamp(voiceLevel * 1.1, 0, 0.95);
      p.smile = 0.6 - 0.4 * voiceLevel;
      p.purse = 0.35 * Math.max(Math.sin(t * 9), 0) * voiceLevel;
      p.headX = -0.10 * voiceLevel + 0.04 * Math.sin(t * 5);
      p.headZ = 0.10 * Math.sin(t * 2.6);
      p.browR = p.browL = 0.3 + 0.7 * voiceLevel;
      p.up = 0.08 * voiceLevel;
      const wave = 0.5 + 0.5 * Math.sin(t * 4.3);
      place("R", [3.3, 4.0 + 0.8 * wave, 3.6], [0.35, 0.5, 0.8], [-0.4, 0.8, 0.5], 0.35, [1, -0.8, -0.3], 0.4);
      place("L", [3.1, 3.8 + 0.8 * (1 - wave), 3.6], [0.35, 0.4, 0.8], [-0.4, 0.8, 0.5], 0.35, [1, -0.8, -0.3], 0.4);
      return false;
    },
    drum: (p, t) => {
      // The drum sits under his left arm; the bent stick is in his right hand.
      beat = Math.max(beat - 0.12, 0);
      place("L", [2.5, 3.1, 2.2], [-0.55, -0.3, 0.8], [-0.9, 0, -0.35], 0.75, [1, -0.1, -0.7]);
      const hit = struck;
      if (Math.sin(t * 0.8) < 0.25) {
        seeAt(-0.6, 3.2, 4.8);
        headFree = 0.75;
      } else toward = peer && Math.sin(t * 0.43) > 0 ? "peer" : "you";
      place("R", [0.9, 3.95 - 0.55 * hit, 4.5], [-0.75, -0.25 - 0.4 * hit, 0.5], [-0.3, -0.8, -0.5], 1.15, [1, 0.1, 0]);
      p.headZ = 0.12 * Math.sin(t * 5.2);
      p.headX = 0.03 + 0.10 * hit;
      p.sway = 0.06 * Math.sin(t * 5.2);
      p.smile = 0.5 + 0.3 * Math.sin(t * 0.7);
      p.squash = 0.2 * hit;
      p.shinR = 0.18 * Math.sin(t * 5.2);
      return false;
    },
    read: (p, t) => {
      place("R", [1.75, 3.35, 3.9], [-0.35, 0.75, 0.6], [-0.75, 0.2, -0.5], 0.55, [1, -0.7, -0.3]);
      place("L", [1.75, 3.35, 3.9], [-0.35, 0.75, 0.6], [-0.75, 0.2, -0.5], 0.55, [1, -0.7, -0.3]);
      p.lean = 0.16;
      p.headX = 0.34;
      p.headY = 0.05 * Math.sin(t * 0.9);
      // Along each line and back, and now and then up to tell her about it.
      seeAt(-0.9 + 1.8 * ((t * 0.42) % 1), 4.6 - 0.25 * (Math.floor(t * 0.42) % 6), 4.9);
      p.smile = 0.2 + 0.35 * smooth(0.5, 1, Math.sin(t * 0.31));
      p.mouth = 0.04 * Math.max(Math.sin(t * 6), 0) * smooth(0.2, 0.6, Math.sin(t * 0.8));
      headFree = 0;
      if (peer && t % 8.5 > 6.7) {
        toward = "peer";
        headFree = 0.9;
        p.headX = 0.05;
        p.mouth = 0.25 * Math.max(Math.sin(t * 11) * Math.sin(t * 4.1), 0);
        p.browR = p.browL = 0.6;
      }
      return false;
    },
    gaze: (p, t) => {
      // Round on his stool to look out at the sea.
      const away = smooth(0, 1.2, t) * (1 - smooth(9, 10.2, t));
      p.turn = -2.75 * away;
      p.smile = 0.45;
      if (away > 0.05) seeAt(5 * Math.sin(t * 0.4), 9, 60);
      p.headX = -0.03;
      p.headZ = 0.10 * Math.sin(t * 0.7);
      if (away > 0.3) for (const s of ["R", "L"] as const) place(s, [2.9, 1.7, 0.6], [0.35, -0.3, 0.8], [0, -1, 0], 0.4, [1, 0, -0.8]);
      p.shinR = 0.35 * Math.sin(t * 2.6);
      p.shinL = -0.35 * Math.sin(t * 2.6);
      return t > 10.6;
    },
    sleep: (p, t) => {
      const deep = smooth(0, 3, t);
      toward = "ahead";
      p.lidR = p.lidL = lerp(0.6 + 0.3 * Math.sin(t * 2), 1.05, deep);
      p.headX = 0.40 * deep + 0.05 * Math.sin(t * 1.5);
      p.headZ = 0.24 * deep;
      p.lean = 0.12 * deep + 0.03 * Math.sin(t * 1.5);
      p.mouth = 0.10 * deep * (0.5 + 0.5 * Math.sin(t * 1.5));
      p.smile = 0.15;
      p.shrug = 0.10 * Math.sin(t * 1.5);
      headFree = 0;
      if (Math.floor(t / 4.19) > beat) {
        beat = Math.floor(t / 4.19);
        say("snore", 0.5);
      }
      return false;
    },
    abed: (p, t) => {
      toward = "ahead";
      p.lidR = p.lidL = 1.05;
      p.smile = 0.24;
      p.mouth = 0.05 * (0.5 + 0.5 * Math.sin(t * 1.4));
      p.headY = 0.30;
      p.lean = 0;
      headFree = 0;
      if (base.side) curled(p);
      else for (const s of ["R", "L"] as const) place(s, [1.3, 3.0, 2.6], [-0.8, 0.3, 0.2], [0, 0, -1], 0.3, [1, -0.3, 0.1]);
      // Slow, and only now and then loud enough to hear.
      const deep = Math.sin(t * 1.4);
      p.shrug = 0.16 * deep;
      if (base.side && Math.floor(t / 4.488) > beat) {
        beat = Math.floor(t / 4.488);
        if (beat % 3) say("snore", 0.2);
      }
      return false;
    },
    stir: (p, t) => {
      // Someone touched him. Not awake, whatever it looks like.
      const up = between(t, 0.15, 3.0, 0.5);
      toward = "you";
      headFree = 0.25 * up;
      p.lidR = 1.05 - 0.5 * up * (strength === 2 ? 1 : 0.5);
      p.lidL = 1.05 - 0.5 * up * (strength === 2 ? 0 : 1);
      p.smile = 0.24 + (strength === 3 ? 0.6 * up : 0);
      p.browR = p.browL = 0.45 * up;
      p.headY = base.side ? 0 : 0.30;
      if (base.side) curled(p);
      else for (const s of ["R", "L"] as const) place(s, [1.3, 3.0, 2.6], [-0.8, 0.3, 0.2], [0, 0, -1], 0.3, [1, -0.3, 0.1]);
      p.headZ += 0.10 * up * Math.sin(t * 2.2);
      p.sway = 0.16 * between(t, 0.1, 1.2, 0.4);
      if (strength === 1) {
        p.mouth = 0.8 * between(t, 0.7, 2.0, 0.35);
        cue("yawn", 0.7, () => say("yawn", 0.45));
      } else if (strength === 2) {
        p.mouth = 0.22 * between(t, 0.5, 1.6, 0.2) * Math.abs(Math.sin(t * 9));
        cue("mumble", 0.5, () => say("hum", 0.5));
      } else cue("giggle", 0.6, () => say("giggle", 0.3));
      return t > 3.6;
    },
    wake: (p, t) => {
      const jump = pulse(t, 0, 0.12, 0.5);
      toward = "you";
      p.up = 0.5 * jump;
      p.browR = p.browL = 1.0 * (1 - smooth(0.8, 1.4, t));
      p.mouth = 0.4 * jump + 0.85 * between(t, 1.2, 2.5, 0.35);
      p.lidR = p.lidL = between(t, 1.1, 2.7, 0.3);
      p.headX = -0.25 * between(t, 1.2, 2.5, 0.35);
      const stretch = between(t, 1.0, 2.7, 0.45);
      if (stretch > 0.03) for (const s of ["R", "L"] as const) place(s, [3.7, 5.5 + 3.0 * stretch, 0.2], [0.3, 1, -0.1], [0, 0, 1], 1.1, [1, 0, -0.4]);
      cue("gasp", 0.02, () => say("gasp", 0.5));
      cue("yawn", 1.2, () => say("yawn", 0.6));
      return t > 3;
    },
    reach: (p, t) => {
      if (!reachAt) return t > 0.3;
      seeAt(reachAt.x, reachAt.y, reachAt.z);
      const s: Side = reachAt.x > 0 ? "R" : "L";
      for (const each of [s, s === "R" ? "L" : "R"] as const) {
        const sign = each === "R" ? 1 : -1;
        const arm = arms[each];
        arm.at.copy(reachAt).add(v(sign * 0.6, -1.2 + 0.35 * Math.sin(t * 9 + sign), -0.8));
        arm.fingers.set(-sign * 0.15, 1, 0.45);
        arm.palm.set(-sign * 0.3, -0.35, 1);
        arm.elbow.set(sign, -0.6, -0.3);
        arm.curl = 0.25 + 0.2 * Math.sin(t * 9);
        arm.spread = 0.8;
      }
      p.lean = 0.20;
      p.twist = clamp(reachAt.x * 0.05, -0.4, 0.4);
      p.up = 0.22 * Math.abs(Math.sin(t * 6));
      p.mouth = 0.35;
      p.smile = 0.7;
      p.browR = p.browL = 0.8;
      return false;
    },
    kick: (p, t) => {
      const back = between(t, 0, 0.24, 0.1);
      seeAt(1.5, t < 0.3 ? -3 : 4, t < 0.3 ? 8 : 30);
      const out = between(t, 0.2, 0.62, 0.06);
      if (base.stand) {
        p[`shin${side}`] = 3.2 * back - 0.2 * out;
        p[`thigh${side}`] = 0.7 * back - 1.7 * out;
        if (watch) {
          toward = "at";
          lookAt.copy(watch);
        }
      } else {
        p[`shin${side}`] = 0.55 * back - 1.5 * out;
        p[`thigh${side}`] = -0.22 * out;
      }
      p.lean = 0.05 - 0.22 * out;
      p.smile = 1;
      p.mouth = 0.5 * out;
      p.browR = p.browL = 0.6;
      if (t < 0.7) for (const s of ["R", "L"] as const) place(s, [3.5, 1.2, -0.3], [0.3, -0.4, 0.8], [0, -1, 0], 0.5, [1, 0.3, -1]);
      return t > 1.1;
    },
    header: (p, t) => {
      seeAt(0, 14, 8);
      headFree = 0.3;
      p.headX = -0.30 * between(t, 0, 0.16, 0.06) + 0.5 * between(t, 0.12, 0.38, 0.06);
      p.up = 0.4 * between(t, 0.05, 0.35, 0.1);
      p.lidR = p.lidL = between(t, 0.12, 0.3, 0.05);
      p.smile = 1;
      return t > 0.8;
    },
    eat: (p, t) => {
      const bite = t % 1.5;
      const near = between(bite, 0.05, 0.75, 0.2);
      // At the orange on its way up, and then at whoever is about.
      if (bite < 0.45 || bite > 1.35) {
        seeAt(-1.4, 6.4, 5.5);
        headFree = 0.5;
      }
      // With his right hand, which is on your left.
      place("L", [lerp(1.9, 1.05, near), lerp(6.2, 7.0, near), lerp(4.6, 4.35, near)], [-0.75, 0.55, 0.1], [-0.35, 0.3, -0.9], 0.62, [1, -0.8, 0]);
      const chew = 1 - smooth(0.4, 0.6, near);
      p.mouth = 0.8 * between(bite, 0.1, 0.5, 0.12) + 0.10 * chew * (0.5 + 0.5 * Math.sin(t * 17));
      p.jaw = 0.10 * chew * Math.sin(t * 8.5);
      p.puff = 0.55 * chew;
      p.smile = 0.6;
      happy = 0.8 * chew * smooth(1.2, 1.6, t);
      if (Math.floor((t + 1.05) / 1.5) > beat) {
        beat = Math.floor((t + 1.05) / 1.5);
        say("munch", 0.8);
      }
      return t > 6;
    },
    bird: (p, t) => {
      // Hands crossed at the wrists, palms to his chest, thumbs hooked: the fingers are the wings.
      const made = shaping(p, t, 5.2);
      const flap = Math.sin(t * FLAP);
      const loose = smooth(3.0, 3.35, t);
      for (const s of ["R", "L"] as const) {
        // Right hand out to the left, left hand out to the right.
        const y = lerp(4.2, 6.7 + 0.35 * Math.sin(t * 1.7) - 0.25 * flap, made);
        place(s, [lerp(-0.62, 3.0, loose), y + 2.0 * loose, s === "R" ? 5.2 : 5.65], [lerp(-0.95, 0.3, loose), lerp(0.10 + 0.62 * flap, 1, loose), 0.25 - 0.2 * flap], [0, lerp(0.1, 0, loose), lerp(-1, 0.6, loose)], 0.12 + 0.16 * (1 - flap) * (1 - loose), [1, -0.9, 0.15], 0.45);
      }
      return t > 6.6;
    },
    octopus: (p, t) => {
      // One hand hangs with its fingers dangling; the other, closed over the wrist, is its head.
      const made = shaping(p, t, 6.4);
      const bob = 0.35 * Math.sin(t * 2.4);
      place("L", [-0.25, lerp(4.2, 7.0 + bob, made), 4.9], [0.0, -1, 0.12], [0, 0.05, -1], 0.30 + 0.12 * Math.sin(t * 2.4), [1, 0.5, 0.15], 1.5);
      arms.L.wiggle = 0.42;
      place("R", [0.15, lerp(4.4, 8.1 + bob, made), 4.7], [-0.8, -0.45, 0.2], [-0.15, -0.8, -0.4], 1.15, [1, 0.1, 0.1]);
      return t > 7.2;
    },
    whale: (p, t) => {
      // Palms together, sailing along; the wrists are its tail.
      const made = shaping(p, t, 6.4);
      const roll = 0.35 * Math.sin(t * 1.7);
      const along = 1.1 * Math.sin(t * 0.85);
      place("R", [-0.4 + along, lerp(4.2, 7.2 + 0.5 * roll, made), 4.55], [-0.95, 0.2 + roll, 0.1], [0, 0, 1], 0.10, [1, -0.6, 0.1]);
      place("L", [-1.6 - along, lerp(4.2, 7.1 + 0.3 * roll, made), 5.05], [0.95, 0.1 + roll, 0.15], [0, 0, -1], 0.22, [1, -0.8, 0.1], 0.2);
      arms.L.wiggle = 0.14;
      return t > 7.6;
    },
    saturn: (p, t) => {
      // A fist for the planet, and a flat hand going round it.
      const made = shaping(p, t, 6.4);
      const round = t * 1.5;
      place("L", [0.3, lerp(4.2, 7.3, made), 4.6], [0.1, 1, 0.1], [0, 0, -1], 1.5, [1, -0.8, 0.1]);
      place("R", [0.35 + 1.0 * Math.cos(round), lerp(4.2, 7.0 + 0.4 * Math.sin(round), made), 5.6], [-1, 0.22 * Math.cos(round), 0], [0, -1, 0.1], 0.03, [1, -0.5, 0.2]);
      return t > 7.6;
    },
    mime: (p, t) => {
      // Hers: nobody could say what it is.
      const made = shaping(p, t, 5.5);
      place("R", [0.3, lerp(4.2, 7.4 + 0.3 * Math.sin(t * 5), made), 4.8], [-0.5, 0.8, 0.3 * Math.sin(t * 3)], [-0.4, 0, -1], 0.7, [1, -0.8, 0.1], 1.2);
      place("L", [0.8, lerp(4.2, 6.4 + 0.5 * Math.sin(t * 4 + 1), made), 4.8], [0.4 * Math.sin(t * 2), -0.3, 1], [-1, 0.2, 0], 1.0, [1, -0.4, 0.1], 1.0);
      arms.R.wiggle = arms.L.wiggle = 0.5;
      p.purse = 0.4 * between(t, 0.5, 5);
      p.browR = 0.7;
      p.browL = -0.2;
      return t > 6;
    },
    kufi: (p, t) => {
      // Sets it straight, and is pleased with it.
      const go = between(t, 0.05, 1.7, 0.35);
      const tug = Math.sin(t * 11) * between(t, 0.5, 1.4, 0.15);
      if (go > 0.03) for (const s of ["R", "L"] as const) place(s, [lerp(3, 3.75, go), lerp(3.5, 12.6, go) + 0.12 * tug, lerp(2.6, 1.5, go)], [-0.35, 1, 0.1], [-1, -0.2, 0.1], 0.35, [1, -0.7, 0.1]);
      state.capZ.v += tug * 0.5;
      if (t < 1.4) seeAt(0, 14, 7);
      else toward = "you";
      headFree = 0.5;
      p.headX = 0.12 * go;
      p.lidR = p.lidL = 0.1 * go;
      p.browR = p.browL = 0.6;
      p.smile = lerp(0.6, 1.1, smooth(1.2, 1.8, t));
      p.headZ = 0.12 * between(t, 1.6, 2.7);
      p.headX -= 0.14 * between(t, 1.6, 2.7);
      cue("cloth", 0.5, () => say("cloth", 0.7));
      return t > 2.8;
    },
    pray: (p, t) => {
      // One rak'ah from the beginning, then sitting, peace to either side, and asking with open hands.
      const L = SALAH;
      headFree = 0;
      p.smile = 0.3;
      p.lidR = p.lidL = 0.36;
      p.headX = 0.32;
      p.sway = 0;
      p.hip = 0;
      // Eyes on where the forehead goes.
      root.localToWorld(lookAt.set(0, 0, 12)).setY(FLOOR);
      toward = "at";
      const lower = smooth(L.kneel, L.kneel + 1.7, t);
      base.stand = 1 - lower;
      base.kneel = lower;
      p.lean = 0.02;
      const bowed = between(t, L.bow, L.rise, 1.1);
      const down = between(t, L.first, L.sit, 1.5) + between(t, L.second, L.last, 1.5);
      p.bow = bowed;
      p.down = down;
      p.headX = lerp(p.headX, 0.02, Math.max(bowed, down));
      // Hands to the ears at the start, and again on either side of bowing.
      const raise = between(t, 0.3, 2.3, 0.7) + 0.9 * between(t, L.bow - 1.1, L.bow + 0.35, 0.6) + 0.9 * between(t, L.rise - 0.3, L.rise + 1.3, 0.6);
      const folded = smooth(1.7, 2.7, t) * (1 - smooth(L.bow - 1.2, L.bow - 0.7, t));
      const at = (s: Side, mix: number, to: [number, number, number], fingers: [number, number, number], palm: [number, number, number], curl: number, elbow: [number, number, number]): void => {
        if (mix < 0.02) return;
        const arm = arms[s];
        const m = s === "R" ? 1 : -1;
        arm.at.lerp(scratch.set(to[0] * m, to[1], to[2]), mix);
        arm.fingers.lerp(scratch.set(fingers[0] * m, fingers[1], fingers[2]).normalize(), mix);
        arm.palm.lerp(scratch.set(palm[0] * m, palm[1], palm[2]).normalize(), mix);
        arm.elbow.lerp(scratch.set(elbow[0] * m, elbow[1], elbow[2]).normalize(), mix);
        arm.curl = lerp(arm.curl, curl, mix);
      };
      // Standing, at the sides; kneeling, on the thighs.
      for (const s of ["R", "L"] as const) {
        place(s, [2.75, 0.75, 0.5], [-0.05, -1, 0.12], [-1, 0, 0], 0.22, [0.7, 0, -1]);
        at(s, lower, [1.85, 1.75, 2.5], [-0.05, -0.42, 1], [0, -1, -0.42], 0.10, [1, -0.1, -0.8]);
      }
      // The right hand over the left, on the chest.
      at("R", folded, [-0.55, 4.35, 2.75], [-1, 0.10, 0.05], [0, 0, -1], 0.18, [1, -0.55, 0.1]);
      at("L", folded, [-0.35, 4.55, 3.2], [-1, -0.12, -0.05], [0, 0, -1], 0.35, [1, -0.55, 0.1]);
      for (const s of ["R", "L"] as const) {
        at(s, Math.min(raise, 1), [3.75, 9.2, 1.5], [-0.05, 1, 0.05], [-0.15, 0, 1], 0.06, [1, -0.8, -0.1]);
        // Flat on the thighs just over the knees, back level; then flat on the mat either side of the head.
        at(s, bowed, [1.75, -1.7, 1.7], [-0.05, -0.85, 0.5], [0, -0.35, -1], 0.25, [1, 0.1, -0.2]);
        at(s, down, [3.5, -1.35, 11.4], [-0.12, 0, 1], [0, -1, 0], 0.04, [1, 0.55, -0.4]);
      }
      // Sitting for the last time, one finger raised.
      const witness = between(t, L.last + 2.2, L.right, 0.7);
      if (witness > 0) {
        arms.L.curl = lerp(arms.L.curl, 0.95, witness);
        arms.L.point = witness;
        arms.L.at.y += 0.25 * witness;
      }
      // To the right first, then to the left.
      const salaam = between(t, L.right, L.right + 2.1, 0.6) - between(t, L.right + 2.4, L.right + 4.5, 0.6);
      p.headY -= 1.0 * salaam;
      p.headX -= 0.16 * Math.abs(salaam);
      if (Math.abs(salaam) > 0.3) seeAt(-20 * Math.sign(salaam), 6, 10);
      const ask = between(t, L.ask, L.ask + 7.6, 0.9);
      for (const s of ["R", "L"] as const) at(s, ask, [1.0, 4.5, 3.9], [-0.12, 0.72, 0.70], [-0.05, 0.70, -0.72], 0.22, [1, -0.8, -0.3]);
      if (ask > 0.5) seeAt(0, 4.6, 4.6);
      p.headX -= 0.06 * ask;
      p.mouth = 0.05 * Math.max(Math.sin(t * 7.3) * Math.sin(t * 2.9), 0) * (1 - Math.abs(salaam));
      if (t > L.ask + 8.2) {
        base.kneel = 1;
        base.stand = 0;
        return true;
      }
      return false;
    },
    recite: (p, t) => {
      // Reading under his breath, his right hand going along the line.
      headFree = 0;
      const line = (t % 5.2) / 5.2;
      const across = lerp(-1.15, 1.05, smooth(0.04, 0.9, line)) * (1 - smooth(0.92, 1, line)) - 1.15 * smooth(0.92, 1, line);
      p.lean = 0.24 + 0.03 * Math.sin(t * 1.25);
      p.headX = 0.40;
      p.headY = 0.10 * across;
      p.lidR = p.lidL = 0.24;
      p.smile = 0.36;
      p.mouth = 0.10 * Math.max(Math.sin(t * 6.1) * Math.sin(t * 2.3 + 1), 0) + 0.03 * (0.5 + 0.5 * Math.sin(t * 9.7));
      toward = "at";
      lookAt.copy(base.book);
      const page = root.worldToLocal(scratch.copy(base.book));
      place("L", [-page.x - across * 0.9, page.y + 0.95 - 0.10 * (Math.floor(t / 5.2) % 5), page.z - 1.75], [-0.1, -0.35, 1], [-0.1, -1, -0.3], 0.5, [1, -0.3, -0.6]);
      place("R", [1.9, 1.9, 2.5], [-0.1, -0.35, 1], [0, -1, -0.4], 0.15, [1, -0.1, -0.8]);
      return false;
    },
    walk: (p, t) => {
      // Where they are going, with a look about them on the way.
      headFree = 0.8;
      if (watch) {
        toward = "at";
        lookAt.copy(watch);
      } else if (base.arms !== "swing" || t % 3.4 < 2.2) seeAt(0, base.arms === "swing" ? 5 : 2, 26);
      p.smile = 0.3;
      const swing_ = Math.sin(base.phase) * Math.min(base.stride, 1.2);
      p.twist = 0.10 * swing_;
      p.sway += 0.05 * Math.cos(base.phase) * base.stride;
      p.lean = 0.05 + 0.10 * Math.max(base.stride - 0.8, 0);
      if (base.arms === "swing") {
        for (const s of ["R", "L"] as const) {
          const k = s === "R" ? swing_ : -swing_;
          place(s, [3.0 - 0.2 * k, 1.0 + 0.3 * k * k - 0.25 * k, 0.35 - 1.75 * k], [-0.1, -1, 0.3 - 0.45 * k], [-1, 0, -0.2], 0.42, [0.8, 0, -1]);
        }
      } else if (base.arms === "hold") {
        for (const s of ["R", "L"] as const) place(s, [1.7, 3.1, 3.3], [-0.5, -0.05, 1], [-0.3, 1, -0.2], 0.4, [1, -0.7, -0.4]);
        p.headX = 0.08;
      } else if (base.arms === "up") {
        const high = smooth(0, 0.4, t);
        for (const s of ["R", "L"] as const) place(s, [1.6, lerp(4, 8.6, high), 3.9], [-0.2, 0.8, 0.8], [-0.8, 0.2, 0], 0.4, [1, -0.8, 0]);
        p.headX = -0.35;
        p.up = 0.15;
      } else if (base.arms === "run") {
        // Flat out, arms anywhere.
        p.lean = 0.24;
        p.mouth = 0.45;
        p.smile = 0.95;
        for (const s of ["R", "L"] as const) {
          const k = s === "R" ? swing_ : -swing_;
          place(s, [3.6, 3.6 - 0.9 * k, 1.8 - 1.7 * k], [0.1, 0.5 - 0.5 * k, 1], [-1, 0.1, 0], 0.8, [1, -0.4, -0.9]);
        }
      } else if (base.arms === "hop") {
        p.up = 1.7 * Math.abs(Math.sin(base.phase));
        p.crouch = 0.35 * (1 - Math.abs(Math.sin(base.phase)));
        for (const s of ["R", "L"] as const) place(s, [4.3, 4.3 + 1.2 * Math.abs(Math.sin(base.phase)), 0.4], [1, 0.25, 0.1], [0, -1, 0], 0.15, [0.3, -0.6, -1], 0.7);
        p.mouth = 0.3;
        p.smile = 0.8;
        seeAt(0, -6, 12);
      } else if (base.arms === "sneak") {
        // On the tips of her toes, paws up.
        p.crouch = 0.55;
        p.lean = 0.34;
        p.shrug = 0.7;
        p.browR = p.browL = 0.7;
        p.smile = 0.75;
        p.headX = -0.18;
        for (const s of ["R", "L"] as const) {
          const k = s === "R" ? swing_ : -swing_;
          place(s, [1.7, 4.4 - 0.5 * k, 3.4 - 0.7 * k], [-0.1, 0.1, 1], [0, -1, 0.2], 1.0, [1, -0.6, -0.2]);
        }
      } else if (base.arms === "push") {
        p.lean = 0.42;
        for (const s of ["R", "L"] as const) place(s, [2.3, 1.7, 3.9], [-0.1, 0.15, 1], [-0.1, -1, 0.1], 0.35, [1, -0.1, -0.6]);
      } else {
        p.lean = 0.95;
        p.headX = 0.55;
        for (const s of ["R", "L"] as const) place(s, [1.5, 0.2, 4.4], [-0.1, -1, 0.35], [-0.3, 0, -1], 0.35, [1, 0.2, -0.6]);
      }
      return false;
    },
    clap: (p, t) => {
      const beat_ = Math.abs(Math.sin(t * 5.2));
      if (peer) toward = Math.sin(t * 0.5) > -0.5 ? "peer" : "you";
      for (const s of ["R", "L"] as const) place(s, [0.35 + 1.0 * beat_, 4.9, 3.7], [-0.25, 0.8, 0.6], [-1, 0, 0], 0.08, [1, -0.8, -0.2]);
      p.sway = 0.10 * Math.sin(t * 5.2 / 2);
      p.headZ = 0.14 * Math.sin(t * 5.2 / 2);
      p.up = 0.12 * (1 - beat_);
      p.smile = 0.95;
      p.mouth = 0.3;
      happy = 0.6 * smooth(0.3, 1, Math.sin(t * 0.9));
      p.hip = Math.sin(t * 2.6);
      if (Math.floor((t * 5.2) / Math.PI) > beat) {
        beat = Math.floor((t * 5.2) / Math.PI);
        say("slap", 0.18);
      }
      return false;
    },
    draw: (p, t) => {
      const go = smooth(-0.3, 0.2, Math.sin(t * 0.8));
      place("L", [-0.6 - 0.8 * Math.sin(t * 2.3) * go, 0.9 + 0.7 * (1 - go), 5.0 + 0.7 * Math.sin(t * 3.7) * go], [-0.35, -0.8, 0.7], [-0.6, -0.5, -0.4], 1.0, [1, -0.2, -0.5]);
      place("R", [2.0, 0.6, 4.4], [-0.35, -0.4, 1], [0, -1, 0], 0.1, [1, 0, -0.6]);
      p.lean = 0.52;
      p.headX = 0.42;
      p.headZ = 0.12 * Math.sin(t * 0.6);
      p.headY = 0.12 * Math.sin(t * 0.8);
      p.smile = 0.15;
      p.purse = 0.25 * smooth(0.2, 0.9, Math.sin(t * 0.5));
      p.browR = p.browL = -0.1;
      seeAt(-0.4, 0.4, 6);
      headFree = 0;
      // Up for a moment, to see it in her head.
      if (t % 6.4 > 5.3) {
        toward = "mind";
        headFree = 0.9;
        p.headX = 0;
      }
      return false;
    },
    call: (p, t) => {
      // A hand by his mouth, towards the door.
      const go = between(t, 0.1, 1.7, 0.3);
      if (go > 0.03) {
        place("R", [lerp(2.6, 1.75, go), lerp(3, 7.9, go), lerp(2.6, 3.9, go)], [-0.25, 1, 0.45], [-0.9, 0, 0.2], 0.3, [1, -0.7, 0]);
        place("L", [lerp(2.6, 1.75, go), lerp(3, 7.9, go), lerp(2.6, 3.9, go)], [-0.25, 1, 0.45], [-0.9, 0, 0.2], 0.3, [1, -0.7, 0]);
      }
      seeAt(6 * go, 7, 26);
      headFree = 0.5;
      p.turn = (base.stand ? 0.2 : 0.95) * go;
      p.headX = -0.10 * go;
      p.mouth = 0.75 * Math.max(between(t, 0.5, 0.95, 0.1), between(t, 1.05, 1.6, 0.1));
      p.browR = p.browL = 0.6 * go;
      cue("one", 0.5, () => say("hey", 1));
      cue("two", 1.02, () => say("hey", 0.9));
      return t > 2.1;
    },
    proud: (p, t) => {
      // Hands on hips, chin up, up and down on her toes.
      toward = t % 2.6 < 1.7 || !peer ? "you" : "peer";
      for (const s of ["R", "L"] as const) place(s, [2.7, 1.9, 0.6], [-0.7, -0.5, 0.5], [-0.6, 0.1, -0.7], 0.6, [1, 0.1, -0.4]);
      p.headX = -0.16;
      p.lean = -0.10;
      p.up = base.stand ? 0.32 * Math.max(Math.sin(t * 6), 0) : 0.1 * Math.max(Math.sin(t * 6), 0);
      p.smile = 1.0;
      p.lidR = p.lidL = 0.25;
      p.twist = 0.10 * Math.sin(t * 3);
      return t > strength;
    },
    beg: (p, t) => {
      // Please, please, please.
      toward = "peer";
      const hop = Math.abs(Math.sin(t * 5.5));
      for (const s of ["R", "L"] as const) place(s, [0.42, 5.0 + 0.4 * hop, 3.7], [-0.15, 0.95, 0.35], [-1, 0, 0], 0.55, [1, -0.8, -0.1]);
      p.up = 0.5 * hop;
      p.crouch = 0.25 * (1 - hop);
      p.browR = p.browL = 0.9;
      p.tilt = 1.0;
      p.mouth = 0.25 * hop;
      p.headZ = 0.14 * Math.sin(t * 2.7);
      if (Math.floor(t / 1.4) >= beat) {
        beat = Math.floor(t / 1.4) + 1;
        say("hey", 0.5, 1.2);
      }
      return t > strength;
    },
    peekaboo: (p, t) => {
      // Hands over her eyes, and then not.
      toward = "you";
      const k = t % 2.4;
      const shut = between(t < 7.2 ? k : 9, 0.1, 1.45, 0.2);
      for (const s of ["R", "L"] as const) place(s, [lerp(4.0, 1.25, shut), lerp(8.0, 9.35, shut), lerp(3.0, 4.2, shut)], [lerp(0.4, -0.35, shut), 1, 0.05], [0, 0, lerp(1, -1, shut)], 0.12, [1, -0.7, 0.1], lerp(1, 0.1, shut));
      p.lean = 0.12;
      p.mouth = 0.75 * (1 - shut) * between(k, 1.35, 2.3, 0.12);
      p.smile = 0.95;
      p.browR = p.browL = 0.8 * (1 - shut);
      p.crouch = 0.35 * shut;
      if (t < 7.2 && k > 1.42 && Math.floor(t / 2.4) >= beat) {
        beat = Math.floor(t / 2.4) + 1;
        say(beat === 3 ? "laugh" : "boop", 0.8);
      }
      return t > 7.6;
    },
    // If you can't see me, I can't see you. For as long as you are gone, with a look now and then to check.
    cover: (p, t) => {
      toward = "you";
      const shut = smooth(0, 0.35, t);
      const sly = t > 2 ? between((t - 2) % 3.4, 0, 1.3, 0.18) : 0;
      for (const s of ["R", "L"] as const) {
        const low = s === side ? 2.0 * sly : 0;
        place(s, [lerp(4.0, 1.75, shut) + 0.35 * low, lerp(8.0, 9.85, shut) - low, lerp(3.0, 4.3, shut)], [lerp(0.4, -0.12, shut), 1, 0.05], [0, 0, lerp(1, -1, shut)], 0.12, [1, -0.7, 0.1], lerp(1, 0.1, shut));
      }
      p.lean = 0.12;
      p.smile = 0.95;
      p.crouch = 0.35 * shut;
      p.headZ = (side === "R" ? -0.12 : 0.12) * sly + 0.05 * Math.sin(t * 2.2);
      p.browR = p.browL = 0.8 * sly;
      p.shrug = 0.12 * Math.sin(t * 26) * between(t, 0.5, 1.5);
      if (t > 1 && sly > 0.5 && Math.floor((t - 2) / 3.4) >= beat) {
        beat = Math.floor((t - 2) / 3.4) + 1;
        say("giggle", 0.35);
      }
      return t > strength;
    },
    /** There you are. */
    boo: (p, t) => {
      toward = "you";
      const go = between(t, 0, 1.7, 0.12);
      for (const s of ["R", "L"] as const) place(s, [lerp(2.6, 4.7, go), lerp(3.4, 8.8 + 0.25 * Math.sin(t * 17), go), lerp(3, 3.8, go)], [0.3, 1, 0.25], [0, 0, 1], 0, [1, -0.6, -0.1], 1);
      p.lean = 0.30 * between(t, 0, 0.9, 0.12) - 0.10 * between(t, 0.8, 2.3);
      p.up = 0.4 * pulse(t, 0.02, 0.18, 0.45);
      p.mouth = Math.max(0.95 * between(t, 0, 0.8, 0.08), 0.6 * between(t, 0.8, 2.3));
      p.browR = p.browL = go;
      p.smile = 1.1;
      p.shrug = 0.3 * Math.sin(t * 34) * between(t, 0.9, 2.3);
      happy = between(t, 0.85, 2.3);
      cue("boo", 0.03, () => say("boop", 1));
      cue("laugh", 0.8, () => say("laugh", 0.9));
      return t > 2.5;
    },
    press: (p, t) => {
      // Right up against the glass, looking out at you.
      toward = "you";
      const go = between(t, 0.1, strength - 0.2, 0.5);
      for (const s of ["R", "L"] as const) place(s, [lerp(2.6, 2.9, go), lerp(3, 7.6 + (s === "R" ? 0.5 : 0), go), lerp(2.4, 4.7, go)], [0.08, 1, 0.12], [0, 0, 1], 0.04, [1, -0.8, 0], 1.1);
      p.lean = 0.22 * go;
      p.squeeze = 0.35 * go;
      p.headZ = 0.16 * Math.sin(t * 0.9);
      p.browR = p.browL = 0.6;
      p.smile = 0.5 + 0.3 * smooth(1.5, 3, t);
      p.hip = Math.sin(t * 1.1);
      return t > strength;
    },
    show: (p, t) => {
      // Held up in both hands for you to see.
      const go = smooth(0, 0.6, t);
      toward = t % 4.2 < 3.1 ? "you" : "at";
      if (toward === "at") root.localToWorld(lookAt.set(0, 4.8, 4.6));
      for (const s of ["R", "L"] as const) place(s, [2.75, lerp(3.2, 4.1 + 0.12 * Math.sin(t * 3), go), lerp(3.2, 4.5, go)], [-0.35, 0.75, 0.55], [-0.85, 0, 0.3], 0.6, [1, -0.5, -0.4]);
      p.smile = 0.95;
      p.browR = p.browL = 0.8;
      p.mouth = 0.3 * between(t, 0.6, 1.6);
      p.up = 0.18 * Math.max(Math.sin(t * 6), 0) * between(t, 0.5, 3);
      p.hip = Math.sin(t * 1.4);
      return t > strength;
    },
    dance: (p, t) => {
      const b_ = t * 5.2;
      const turnAbout = Math.floor(t / 4.8) % 2;
      toward = Math.sin(t * 0.7) > -0.2 && peer ? "peer" : "you";
      p.hip = 1.5 * Math.sin(b_ / 2);
      p.crouch = 0.40 + 0.28 * Math.sin(b_);
      p.lean = 0.10 + 0.24 * turnAbout;
      p.twist = 0.22 * Math.sin(b_ / 2);
      p.headZ = -0.14 * Math.sin(b_ / 2);
      p.shrug = 0.4 * Math.max(Math.sin(b_), 0);
      p.smile = 1.0;
      p.mouth = 0.25;
      p.turn = 0.5 * Math.sin(b_ / 8);
      for (const s of ["R", "L"] as const) {
        const m = s === "R" ? 1 : -1;
        const k = Math.sin(b_ / 2 + (m > 0 ? 0 : Math.PI));
        if (turnAbout) place(s, [2.8, 3.4 + 0.8 * k, 3.0], [-0.1, 0, 1], [0, -1, 0], 0.7, [1, 0.3, -0.5]);
        else place(s, [3.7, 7.2 + 1.3 * k, 1.8], [-0.1, 1, 0.1], [-0.3, 0, 1], 0.35, [1, -0.7, 0]);
      }
      return false;
    },
    boop: (p, t) => {
      // Both hands over her nose. Then she gets you back.
      toward = "you";
      const cover = between(t, 0.03, 1.5, 0.15);
      const poke = between(t, 1.75, 2.5, 0.16);
      if (cover > 0.02) for (const s of ["R", "L"] as const) place(s, [lerp(2.4, 0.55, cover), lerp(4, 8.5, cover), lerp(3.2, 4.4, cover)], [-0.5, 0.85, 0], [0, 0, -1], 0.35, [1, -0.7, 0.1]);
      if (t > 1.6) {
        place("R", [lerp(2.4, 1.1, poke), lerp(5.2, 7.3, poke), lerp(2.2, 5.6, poke)], [-0.05, 0.15, 1], [-0.2, -1, 0], 1.3, [1, -0.6, -0.4]);
        arms.R.point = 1;
      }
      p.squeeze = 0.7 * cover;
      p.browR = p.browL = 0.9 * cover - 0.3 * poke;
      p.lean = 0.05 - 0.14 * cover + 0.30 * poke;
      p.smile = lerp(0.1, 1.05, smooth(1.4, 1.8, t));
      p.mouth = 0.5 * between(t, 2.0, 3.0);
      cue("boop", 2.0, () => say("boop", 0.9, 1.3));
      cue("ha", 2.25, () => say("giggle", 0.9));
      return t > 3.2;
    },
    leap: (p, t) => {
      // She has to jump for it.
      toward = "you";
      const wind = between(t, 0, 0.45, 0.2);
      const air = between(t, 0.38, 0.95, 0.18);
      p.crouch = 0.9 * wind + 0.6 * between(t, 0.9, 1.3, 0.15);
      p.up = 3.4 * air;
      place(side, [2.8, lerp(5, 10.4, air), 4.4], [0.05, 1, 0], [0, 0, 1], 0.02, [1, -0.8, -0.2], 1);
      place(side === "R" ? "L" : "R", [3.4, 3.2, -0.6], [0.3, -0.6, -0.4], [-1, 0, 0], 0.5, [1, 0, -0.8]);
      p.mouth = 0.7 * air;
      p.smile = 1.05;
      p.browR = p.browL = 0.8;
      cue("slap", 0.55, () => say("slap", 1));
      cue("laugh", 0.75, () => say("laugh", 0.8));
      return t > 1.8;
    },
    freeze: (p, t) => {
      // Who, me?
      seeAt(7 * Math.sin(t * 1.1), 15, 14);
      headFree = 0.7;
      p.purse = 0.75;
      p.mouth = 0.10;
      p.smile = 0;
      p.browR = p.browL = 0.8;
      p.sway = 0.05 * Math.sin(t * 3);
      for (const s of ["R", "L"] as const) place(s, [0.4, 0.8, -2.1], [-0.9, -0.4, -0.1], [0, 0, 1], 0.5, [1, 0, -0.7]);
      cue("whistle", 0.35, () => say("whistle", 0.6));
      return t > strength;
    },
    wince: (p, t) => {
      // Hands over his ears.
      const go = between(t, 0, strength, 0.2);
      toward = peer ? "peer" : "you";
      for (const s of ["R", "L"] as const) place(s, [lerp(2.6, 3.75, go), lerp(3, 9.6, go), lerp(2.4, 0.9, go)], [-0.2, 1, 0], [-1, 0, 0], 0.25, [1, -0.6, 0.1]);
      p.lidR = 1.0 * go;
      p.lidL = 0.55 * go;
      p.shrug = 0.9 * go;
      p.smile = -0.35 * go;
      p.mouth = 0.18 * go;
      p.tilt = 0.2;
      p.lean = 0.12;
      return t > strength;
    },
    giggle: (p, t) => {
      toward = peer && t > 0.5 ? "peer" : "you";
      const go = between(t, 0, 1.7, 0.15);
      p.shrug = 0.5 * go + 0.3 * Math.sin(t * 38) * go;
      p.lean = 0.05 + 0.18 * go;
      p.smile = 1.0;
      p.mouth = 0.3 * go;
      place("R", [0.7, lerp(4, 7.7, go), lerp(3.2, 4.3, go)], [-0.85, 0.5, 0], [0, 0, -1], 0.3, [1, -0.7, 0.1]);
      happy = 0.75 * go;
      cue("giggle", 0.05, () => say("giggle", 0.8));
      return t > 1.9;
    },
    dribble: (p, t) => {
      // On the spot, waiting for the ball to come back.
      if (watch) {
        toward = "at";
        lookAt.copy(watch);
      }
      p.crouch = 0.35 + 0.1 * Math.sin(t * 7);
      p.hip = Math.sin(t * 3.5);
      p.lean = 0.16;
      p.smile = 0.7;
      for (const s of ["R", "L"] as const) place(s, [3.5, 2.6, 1.5], [0.2, -0.3, 1], [-0.6, -0.7, 0], 0.4, [1, -0.1, -0.7], 0.4);
      return t > strength;
    },
    // Both arms straight up, and everything else goes with them. `strength` over 1 is with you joining in.
    cheer: (p, t) => {
      const long = 2.2 + 0.9 * strength;
      const go = between(t, 0.02, long - 0.35, 0.14);
      const pump = Math.abs(Math.sin(t * 7.4));
      if (peer) toward = strength <= 1 && Math.sin(t * 2.1) > 0.4 ? "peer" : "you";
      for (const s of ["R", "L"] as const) place(s, [lerp(2.6, 5.4 - 0.3 * pump, go), lerp(3.4, 10.4 + 1.4 * pump, go), lerp(3, 0.6, go)], [0.35, 1, 0.1], [0, 0, 1], 0.05, [1, -0.1, -0.4], 1);
      p.shrug = 0.9 * go;
      p.up = (0.35 + 0.35 * Math.min(strength, 1.6)) * pump * go;
      p.sway = 0.09 * Math.sin(t * 3.7) * go;
      p.headX = -0.12 * go;
      p.headZ = 0.12 * Math.sin(t * 3.7) * go;
      p.browR = p.browL = 0.8 * go;
      p.mouth = (0.55 + 0.3 * pump) * go;
      p.smile = 1.05;
      happy = go;
      cue("cheer", 0.05, () => say("cheer", Math.min(0.65 * strength, 1)));
      if (strength > 1) cue("laugh", 1.5, () => say("laugh", 0.8));
      return t > long;
    },
    wow: (p, t) => {
      const go = between(t, 0, 1.6, 0.15);
      if (watch) {
        toward = "at";
        lookAt.copy(watch);
      } else if (peer) toward = "peer";
      p.browR = p.browL = go;
      p.mouth = 0.5 * go;
      p.purse = 0.6 * go;
      p.lean = 0.05 - 0.15 * go;
      p.smile = 0.2;
      cue("gasp", 0.03, () => say("gasp", 0.7));
      return t > 1.8;
    },
    shrug: (p, t) => {
      const go = between(t, 0, 1.3, 0.25);
      toward = "you";
      p.shrug = 1.2 * go;
      p.headZ = 0.2 * go;
      p.browR = p.browL = 0.8 * go;
      p.smile = 0.1;
      if (go > 0.05) for (const s of ["R", "L"] as const) place(s, [4.2, 4.3, 2.6], [0.8, 0.2, 0.5], [-0.1, 1, 0.3], 0.15, [0.6, -1, -0.3]);
      return t > 1.5;
    },
  };
  let struck = 0;
  const petSideOf = (): number => (petSide >= 0 ? 1 : -1);
  const palmUp = (k: number): void => place(side, [lerp(3, 4.15, k), lerp(3, 6.5, k), 4.4], [0.12, 1, -0.04], [-0.06, 0.02, 1], 0.02, [1, -0.8, -0.25], 1);
  /** Turned to the lantern and the wall. Eyes on his hands while it takes shape, then on what they made, then on you to see what you think. */
  const shaping = (p: Pose, t: number, until: number): number => {
    const go = smooth(0.05, 0.8, t) * (1 - smooth(until, until + 0.7, t));
    if (base.stand < 0.5) p.turn = -1.6 * go;
    p.headX = 0.02;
    p.smile = 0.25 + 0.5 * smooth(1.6, 3, t);
    p.browR = p.browL = 0.45;
    if (t < 1.7) seeAt(0, 7.2, 5.6);
    else if (watch && t % 4.4 < 3.2) {
      toward = "at";
      lookAt.copy(watch);
      p.mouth = 0.12;
    } else toward = "you";
    return smooth(0.05, 0.6, t) * (1 - smooth(until, until + 0.7, t));
  };

  // ─── Things to touch ───────────────────────────────────────────────────────

  const spots: Array<{ part: Part; on: Object3D; at: Vector3; r: number }> = [];
  const spot = (part: Part, of: Object3D, at: Vector3, r: number): void => void spots.push({ part, on: of, at, r });
  const onBone = (part: Part, name: string, at: [number, number, number], r: number): void => spot(part, bone(name), v(...at).sub(frame.rest.get(bone(name))!), r);
  spot("nose", head, v(0, -0.85, 3.25), 0.72);
  spot("head", head, v(0, 0.2, 0), 3.35);
  spot("head", head, v(0, -1.4, 0.8), 2.35);
  const EARS = [v(3.4, -0.1, -0.2), v(-3.4, -0.1, -0.2)] as const;
  for (const ear of EARS) spot("ear", head, ear, 1.35);
  spot(hers ? "head" : "cap", cap, v(0.3, 3.4, -0.4), 2.95);
  onBone("tummy", "spine", [0, 2.75, 0.5], 1.95);
  onBone("chest", "chest", [0, 5.1, 0], 1.95);
  for (const s of ["R", "L"] as const) {
    const m = s === "R" ? 1 : -1;
    onBone(`hand${s}`, `hand${s}`, [7.3 * m, 1.35, 0], 1.45);
    onBone("arm", `upper${s}`, [3.3 * m, 4.9, 0], 1.25);
    onBone("arm", `fore${s}`, [5.2 * m, 3.2, 0], 0.95);
    onBone("leg", `thigh${s}`, [1.8 * m, 1.05, 3.6], 1.35);
    onBone("leg", `shin${s}`, [1.98 * m, -1.2, 4.9], 1.0);
    onBone(`foot${s}`, `foot${s}`, [2.15 * m, -3.9, 5.9], 1.25);
  }

  const quiet = (): boolean => act === "pray" || act === "recite";
  let pokes = 0;
  let gigglesFor = 0;
  let feetPokes = 0;

  const MIDDLE = v(0, 0, 0);
  let warmth = 0;
  /** How long something of yours has had their attention. It wears off, and comes back. */
  let noticing = 0;
  const eyeTarget = v(0, 0, 0);
  const scratch = v(0, 0, 0);
  const middle = v(0, 0, 0);
  const turn = new Quaternion();

  return {
    root,
    head,
    parts,
    base,
    scale,
    cap,
    face,
    bone,
    get act(): Act {
      return act;
    },
    get since(): number {
      return since;
    },
    /** Praying, or reading the Qur'an: not to be disturbed. */
    get quiet(): boolean {
      return quiet();
    },
    /** Already as they should be, with nothing left to swing into place. */
    settle(): void {
      for (const key of ["stand", "kneel", "turn", "lie"] as const) state[key] = { x: base[key], v: 0 };
      for (const key of ["bow", "down", "crouch"] as const) state[key] = { x: 0, v: 0 };
    },
    /** Busy with something, rather than just sitting there. */
    get busy(): boolean {
      return act !== "idle";
    },
    /** The other one's face, if they are here. */
    set beside(at: Vector3 | null) {
      peer = at;
    },
    /** Something worth watching, wherever it goes. */
    set watch(at: Vector3 | null) {
      watch = at;
    },
    /** Things about the room that catch the eye. */
    set sights(at: readonly Vector3[]) {
      sights = at;
    },
    /** Some way into it already. */
    skip(seconds: number): void {
      since = seconds;
    },
    set voice(level: number) {
      voiceLevel = level;
    },
    get offering(): Side | null {
      return act === "offer" ? side : null;
    },
    /** How far down he is, lying. */
    get lain(): number {
      return clamp(state.lie.x, 0, 1);
    },
    start,
    rest(): void {
      start("idle");
    },
    reachFor(at: Vector3 | null): void {
      reachAt = at;
      if (at && act !== "reach") start("reach");
    },
    /** The stick comes down. */
    strike(): void {
      struck = 1;
    },
    set drowsy(amount: number) {
      sleepy = amount;
    },

    /** Where your hand is pointing, or null when there is no hand. */
    handAt(from: Vector3, way: Vector3 | null): void {
      const off = (at: Vector3): number => {
        head.localToWorld(scratch.copy(at)).sub(from);
        return Math.sqrt(Math.max(scratch.lengthSq() - scratch.dot(way!) ** 2, 0)) / scale;
      };
      hand.head = way ? off(MIDDLE) : Infinity;
      hand.ear = way ? Math.min(off(EARS[0]), off(EARS[1])) : Infinity;
    },

    /** What a line of sight meets first. His nose and ears are small, so they are easier to touch than they look. */
    hit(from: Vector3, way: Vector3): { part: Part; at: Vector3 } | null {
      // Nobody bothers them while they pray or read the Qur'an.
      if (quiet() || !root.visible) return null;
      let best = Infinity;
      let found: { part: Part; at: Vector3 } | null = null;
      for (const { part, on: of, at, r: size } of spots) {
        scratch.copy(at);
        of.localToWorld(scratch).sub(from);
        const near = scratch.dot(way);
        const off = scratch.lengthSq() - near * near;
        const r = size * scale;
        if (near < 0 || off > r * r) continue;
        const t = near - Math.sqrt(r * r - off) - (part === "nose" || part === "ear" ? 1.2 : part.startsWith("hand") ? 0.4 : 0);
        if (t >= best) continue;
        best = t;
        found = { part, at: from.clone().addScaledVector(way, t) };
      }
      return found;
    },

    /** True when it was something he answers. */
    poke(part: Part, at: Vector3): boolean {
      if (quiet()) return false;
      if (act === "walk") {
        // On their way somewhere: a wobble and a laugh, and on they go.
        state.sway.v += at.x >= root.position.x ? -1.4 : 1.4;
        say("giggle", 0.4);
        return true;
      }
      const s: Side = part.endsWith("R") ? "R" : part.endsWith("L") ? "L" : at.x >= root.position.x ? "R" : "L";
      petSide = at.x - root.position.x;
      if (act === "abed" || act === "stir") {
        if (act === "abed" || since > 2) start("stir", s, 1 + Math.floor(Math.random() * 3));
        return true;
      }
      if (act === "sleep") {
        start("wake");
        return true;
      }
      if (act === "sulk") {
        // Only a kind hand on his head brings him round.
        if (part !== "head" && part !== "cap") say("huff", 0.6);
        return true;
      }
      pokes += part === "head" || part === "cap" || part.startsWith("hand") ? 0 : 1;
      if (pokes > 9) {
        pokes = 0;
        start("sulk");
        return true;
      }
      if (part === "nose") {
        say("boop", 0.8);
        state.squeeze.v = 14;
        if (act !== "nose" || since > 2.6) start("nose");
      } else if (part === "tummy" || part === "chest") {
        gigglesFor = act === "tummy" ? gigglesFor + 0.45 : 0.7;
        state.lean.v += 1.6;
        start("tummy", s, Math.min(gigglesFor, 2));
      } else if (part.startsWith("hand")) {
        if (act === "offer" && s === side) start("five", s);
        else start("offer", s);
      } else if (part.startsWith("foot") || part === "leg") {
        feetPokes = act === "tickle" ? feetPokes + 0.5 : 1;
        // Only someone up on a stool can fall off it.
        start("tickle", s, base.kneel || base.stand ? Math.min(feetPokes, 1.4) : feetPokes);
      } else if (part === "cap" && act !== "kufi") {
        start("kufi");
      } else if (part === "head" || part === "cap") {
        state.squash.v = 7;
        state.capUp.v = -3;
        blinkFor = 0;
        petted = Math.max(petted, 0.45);
      } else {
        state.sway.v += petSide > 0 ? 1.6 : -1.6;
        shoved = 1;
        if (act === "idle") say("hey", 0.35);
      }
      return true;
    },

    /** Your hand moving over his head. */
    stroke(at: Vector3, dx: number, dy: number, dt: number): void {
      if (quiet() || act === "walk") return;
      const speed = Math.hypot(dx, dy) / Math.max(dt, 0.001);
      petted = Math.min(petted + dt * clamp(speed / 7, 0, 2.4), 1.25);
      petSide = at.x - root.position.x;
      state.capZ.v -= dx * 0.8;
      state.capX.v -= dy * 0.5;
      if (petted > 0.55 && time > hummed && !["nose", "tummy", "tickle"].includes(act)) {
        hummed = time + 2.6;
        say("hum", clamp(petted, 0.4, 1));
      }
      if (petted > 0.9 && act === "sulk") {
        start("idle");
        say("giggle", 0.5);
        pokes = 0;
      }
      if (petted > 0.4 && (act === "offer" || act === "read")) start("idle");
    },

    /** `eyes` is what he looks at, if anything has caught his attention. `you` is where you are. */
    update(dt: number, eyesOn: Vector3 | null, you: Vector3): void {
      time += dt;
      since += dt;
      struck = Math.max(struck - dt * 7, 0);
      pokes = Math.max(pokes - dt * 0.55, 0);
      shoved = Math.max(shoved - dt, 0);
      petted = Math.max(petted - dt * 0.6, 0);
      Object.assign(pose, REST);
      happy = crossed = 0;
      headFree = 1;
      Object.assign(pose, { stand: base.stand, kneel: base.kneel, lie: base.lie, turn: 0 });
      lap("R");
      lap("L");

      // Breathing, legs that swing because they don't reach the floor, and never quite still.
      const breath = Math.sin(time * 1.75);
      pose.lean += 0.012 * breath;
      pose.shrug += 0.10 * breath;
      pose.sway += 0.035 * Math.sin(time * 0.37) + 0.02 * Math.sin(time * 0.83 + 1);
      const swinging = smooth(-0.1, 0.5, Math.sin(time * 0.29 + 0.6));
      pose.shinR = (0.05 + 0.26 * Math.sin(time * 2.9)) * swinging;
      pose.shinL = (0.08 - 0.20 * Math.sin(time * 2.9 + 0.5)) * swinging;
      pose.footR = 0.12 * Math.sin(time * 1.3);
      pose.footL = 0.12 * Math.sin(time * 1.1 + 2);
      pose.lidR = pose.lidL = 0.45 * sleepy;

      if (base.stand && act !== "walk") for (const s of ["R", "L"] as const) {
        const m = s === "R" ? 1 : -1;
        place(s, [2.95 + 0.12 * m * leftish, 0.85 - 0.15 * m * leftish, 0.55 + 0.25 * m * leftish], [-0.08, -1, 0.28], [-1, 0, -0.25], 0.36 + 0.06 * m, [0.8, 0, -1]);
      }
      toward = "mind" as typeof toward;
      if (HOW[act](pose, since, dt)) {
        const missed = act === "offer";
        start(missed ? "shrug" : "idle");
      }

      // A hand on his head is better than anything.
      still += ((hand.head < (still > 0.5 ? 9 : 7.5) ? 1 : 0) - still) * (1 - Math.exp(-dt / 0.08));
      const listening = still * smooth(3, 1.6, hand.ear);
      const bliss = smooth(0.15, 0.8, petted) * (act === "nose" || act === "sulk" ? 0.2 : 1);
      if (bliss > 0) {
        const s = clamp(petSide / 2.5, -1, 1);
        happy = Math.max(happy, bliss);
        pose.headZ += (-0.24 * s + 0.05 * Math.sin(time * 2.4)) * bliss * (1 - listening);
        pose.headX += -0.10 * bliss;
        pose.sway += 0.08 * s * bliss;
        pose.smile = Math.max(pose.smile, 0.5 + 0.55 * bliss);
        pose.shrug += 0.35 * bliss;
        pose.squash += 0.25 * bliss;
        pose.mouth *= 1 - 0.8 * bliss;
        headFree *= 1 - 0.75 * bliss;
      }

      // Where he looks: at whatever he is doing, or at what has caught his attention, or wherever his mind goes.
      mindFor -= dt;
      noticing = eyesOn ? noticing + dt : hers ? 1.4 : 0;
      if (mindFor < 0) {
        const k = Math.random();
        const was = mind;
        mind = peer && k < 0.36 ? "peer" : k < 0.68 ? "you" : "room";
        if (mind === was && mind !== "you") mind = "you";
        mindFor = mind === "you" ? 1.5 + 2.6 * Math.random() : mind === "peer" ? 1.2 + 2.2 * Math.random() : 0.8 + 1.7 * Math.random();
        const seenHere = sights.filter((at) => Math.abs(wrap(Math.atan2(at.x - root.position.x, at.z - root.position.z) - state.turn.x)) < 1.7);
        if (mind === "room" && seenHere.length && Math.random() < 0.7) roomSpot.copy(seenHere[Math.floor(Math.random() * seenHere.length)]!);
        else root.localToWorld(roomSpot.set((Math.random() - 0.5) * 44, -3 + Math.random() * 22, 24));
      }
      if (quiet() || toward !== "mind") {
        if (toward === "you") target.copy(you);
        else if (toward === "peer" && peer) target.copy(peer);
        else if (toward === "at") target.copy(lookAt);
        else root.localToWorld(target.set(0, 8, 40));
        if (eyesOn && !quiet() && toward === "you" && act !== "press") target.copy(eyesOn);
      } else if (eyesOn && noticing % 6 < 3.6) target.copy(eyesOn);
      else if (watch) target.copy(watch);
      else if (mind === "peer" && peer) target.copy(peer);
      else if (mind === "room") target.copy(roomSpot);
      else target.copy(you);
      head.getWorldPosition(scratch);
      // Nobody can look right behind them, so they don't try.
      const bearing = wrap(Math.atan2(target.x - scratch.x, target.z - scratch.z) - state.turn.x);
      if (Math.abs(bearing) > 2.0 && !quiet()) {
        mindFor = Math.min(mindFor, 0.2);
        const to = state.turn.x + 0.5 * Math.sign(bearing);
        target.set(scratch.x + 40 * Math.sin(to), scratch.y - 3, scratch.z + 40 * Math.cos(to));
      }
      // Eyes are never quite still, even on one thing.
      jitterIn -= dt;
      if (jitterIn < 0) {
        jitterIn = 0.35 + 0.9 * Math.random();
        const far = 0.016 * target.distanceTo(scratch);
        jitter.set((Math.random() - 0.5) * 2 * far, (Math.random() - 0.5) * 1.2 * far, 0);
      }
      if (!quiet()) target.add(jitter);
      // Eyes leap; they don't glide. A small move they follow.
      const gap = seen.distanceTo(target) / Math.max(target.distanceTo(scratch), 1);
      if (gap > 0.45 && blinkFor > 0.8 && Math.random() < 0.3) blinkFor = 0;
      seen.lerp(target, 1 - Math.exp(-dt / (gap > 0.25 ? 0.022 : 0.045)));

      const way = target.clone().sub(scratch);
      // With your hand right by his head he keeps his face to you, and only his eyes go to it.
      if (still > 0.5 && !quiet()) way.copy(you).sub(scratch);
      const yaw = wrap(Math.atan2(way.x, way.z) - state.turn.x);
      const pitch = -Math.atan2(way.y, Math.hypot(way.x, way.z));
      // The head comes after, and only for what the eyes can't manage comfortably by themselves.
      if (Math.abs(yaw - settled.yaw) > 0.24 || Math.abs(pitch - settled.pitch) > 0.17) {
        settled.wait += dt;
        if (settled.wait > 0.11) {
          settled.yaw = yaw * 0.90;
          settled.pitch = pitch * 0.80;
          settled.wait = 0;
        }
      } else settled.wait = 0;
      pose.headY += clamp(settled.yaw * 0.86, -1.12, 1.12) * headFree;
      pose.headX += clamp(settled.pitch * 0.75, -0.42, 0.46) * headFree;
      pose.headZ += -0.07 * clamp(settled.yaw, -1, 1) * headFree;
      // And for something well to one side, the shoulders come too.
      const beyond = Math.sign(settled.yaw) * Math.max(Math.abs(settled.yaw) - 0.45, 0);
      pose.twist += clamp(beyond * 0.42 + settled.yaw * 0.08, -0.5, 0.5) * headFree;
      // Meeting someone's eye brings a bit of a smile, and a lift of the brows.
      const meeting = act === "idle" && ((mind === "you" && !eyesOn) || mind === "peer" || eyesOn) ? 1 : 0;
      warmth += (meeting - warmth) * (1 - Math.exp(-dt / 0.5));
      if (act === "idle") {
        pose.smile += 0.26 * warmth + 0.14 * (mood - 0.5);
        pose.browR += 0.14 * warmth + 0.06 * Math.sin(time * 0.5);
        pose.browL += 0.10 * warmth + 0.06 * Math.sin(time * 0.43 + 1);
        pose.headZ += 0.05 * Math.sin(time * 0.31) + 0.05 * leftish * warmth;
        pose.purse += 0.10 * smooth(0.7, 1, Math.sin(time * 0.47)) * (1 - warmth);
      }

      // Blinking, and more after a big look.
      blinkIn -= dt;
      blinkFor += dt;
      if (blinkIn < 0) {
        blinkIn = Math.random() < 0.16 ? 0.24 : 1.6 + 3.8 * Math.random();
        blinkFor = 0;
      }
      const blink = between(blinkFor, 0, 0.19, 0.06);
      if (happy > 0) {
        // The eyes smile shut.
        pose.lidR = Math.max(pose.lidR, 0.93 * happy);
        pose.lidL = Math.max(pose.lidL, 0.93 * happy);
        pose.lower += 0.95 * happy;
        pose.browR += 0.35 * happy;
        pose.browL += 0.35 * happy;
      }
      pose.lower += 0.28 * Math.max(pose.smile - 0.4, 0);
      pose.lidR = Math.max(pose.lidR, blink * 1.1);
      pose.lidL = Math.max(pose.lidL, blink * 1.1);
      if (shoved > 0) pose.browR += 0.5 * shoved;

      pose.turn += base.turn;
      for (const key of Object.keys(REST) as Channel[]) {
        const [hertz, damp] = FEEL[key] ?? [3, 0.7];
        swing(state[key], pose[key], hertz, damp, dt);
      }
      const now = (key: Channel): number => state[key].x;

      // The body.
      const [kneel, stand] = [clamp(now("kneel"), 0, 1), clamp(now("stand"), 0, 1)];
      const sit = Math.max(1 - kneel - stand, 0);
      const [hip, bow, down, crouch] = [now("hip"), clamp(now("bow"), 0, 1), clamp(now("down"), 0, 1) * kneel, now("crouch") * stand];
      const { phase, stride } = base;
      // Folded at the hips, for bowing and for the forehead on the floor.
      const fold = 1.38 * bow * stand + 1.83 * down;
      const tilt = fold + now("lean") * 0.15;
      let legs = 0;
      const hipsAt = Math.cos(phase) * stride * stand;
      for (const s of ["R", "L"] as const) {
        const m = s === "R" ? 1 : -1;
        const step = Math.sin(phase) * m;
        // Whichever leg the weight is off bends a little.
        const free = clamp(-m * hip, 0, 1) * (1 - Math.min(stride, 1));
        const lifted = Math.max(Math.cos(phase + (m > 0 ? 0 : Math.PI)), 0) * stride;
        const thigh = now(`thigh${s}`) * (sit + 0.4 * kneel + 0.5 * stand) - now("lean") * 0.1 * sit + 0.42 * kneel + 1.06 * down
          + (1.53 - (0.34 * step + 0.05) * stride - 0.16 * lifted - 0.22 * free - 0.10 * bow) * stand - 0.62 * crouch;
        const shin = now(`shin${s}`) * (sit + 0.35 * stand) + 1.12 * kneel - 1.06 * down + (-1.53 + 0.85 * lifted + 0.44 * free) * stand + 1.24 * crouch;
        const flat = -(thigh + shin) * 0.85 * stand;
        bone(`thigh${s}`).rotation.x = thigh - tilt * (1 - sit) - now("lean") * 0.15 * sit;
        bone(`thigh${s}`).rotation.y = -m * (0.04 + 0.05 * kneel - 0.06 * crouch);
        bone(`shin${s}`).rotation.x = shin;
        bone(`foot${s}`).rotation.x = now(`foot${s}`) * sit + 1.0 * kneel + flat + (0.25 * lifted + 0.28 * free) * stand;
        // How high his hips are held by this leg, on its knee or on its foot.
        const knee = 4.8 * Math.sin(thigh) + 0.95;
        legs = Math.max(legs, knee, knee - 0.15 + 4.3 * Math.cos(thigh + shin));
      }
      const lain = clamp(now("lie"), 0, 1);
      root.rotation.set(now("tip") - (base.side ? 0 : 1.5 * lain), now("turn"), base.side ? 1.5 * lain : 0);
      root.position.y = lerp(FLOOR + (legs - 1.15) * scale, base.seat, clamp(sit, 0, 1));
      root.position.y = lerp(root.position.y, base.bed, clamp(now("lie"), 0, 1));
      const hips = bone("hips");
      hips.position.set(0.5 * hip * (stand + 0.4 * kneel + 0.2 * sit) + 0.12 * hipsAt, 1.0 + now("up") - now("drop") * 0.4, -now("drop") * 0.5 + 4.35 * down - 1.0 * bow * stand);
      const pelvis = -0.075 * hip * (stand + 0.6 * kneel + 0.4 * sit) - 0.03 * hipsAt;
      hips.rotation.set(tilt, -0.10 * Math.sin(phase) * stride * stand, now("sway") * 0.2 + pelvis);
      bone("spine").rotation.set(now("lean") * 0.55 + 0.10 * bow, now("twist") * 0.4 + 0.10 * Math.sin(phase) * stride * stand, now("sway") * 0.5 - 1.5 * pelvis);
      bone("chest").rotation.set(now("lean") * 0.5, now("twist") * 0.6, now("sway") * 0.5 - 0.35 * pelvis);
      bone("chest").scale.setScalar(1 + 0.010 * breath);
      const nod = now("headX") - now("lean") * 0.75 - 0.32 * down - 0.10 * bow;
      bone("neck").rotation.set(nod * 0.35, now("headY") * 0.38 - now("twist") * 0.25, now("headZ") * 0.4);
      bone("head").rotation.set(nod * 0.65, now("headY") * 0.62 - now("twist") * 0.45, now("headZ") * 0.6);
      for (const s of ["R", "L"] as const) {
        const m = s === "R" ? 1 : -1;
        bone(`shoulder${s}`).rotation.z = m * now("shrug") * 0.26 - 0.04 * hip;
      }
      const turned = clamp(wrap(state.turn.x - lastTurn) / Math.max(dt, 0.001), -8, 8);
      lastTurn = state.turn.x;
      const easy = act === "idle" || act === "look" || act === "walk";
      for (const arm of armNow) {
        const { want, s } = arm;
        const quick = act === "bird" || act === "drum" ? 6 : act === "cheer" || act === "boo" || act === "five" || act === "leap" || act === "boop" ? 7 : act === "dance" || act === "beg" || act === "peekaboo" || act === "cover" ? 5 : act === "pray" ? 2.2 : act === "walk" ? 4.2 : easy ? 1.9 + 0.35 * s * leftish : 3.1;
        const loose = act === "pray" || act === "recite" ? 0.95 : easy ? 0.6 : 0.7;
        // Left behind for a moment when he turns, and never held quite still.
        if (stand > 0.5 && !quiet()) arm.at[0]!.v -= turned * dt * 9;
        arm.at.forEach((axis, i) => swing(axis, want.at.getComponent(i) + (quiet() ? 0 : 0.07 * Math.sin(time * (0.9 + 0.23 * i) + i * 2 + s)), quick, loose, dt));
        const k = 1 - Math.exp(-dt * quick * 3.4);
        for (const key of ["fingers", "palm", "elbow"] as const) {
          arm[key].lerp(scratch.copy(want[key]).normalize(), k);
          if (arm[key].lengthSq() < 0.01) arm[key].copy(want[key]);
          arm[key].normalize();
        }
        swing(arm.curl, want.curl, 5, 0.8, dt);
        swing(arm.spread, want.spread, 5, 0.7, dt);
        arm.wiggle += (want.wiggle - arm.wiggle) * (1 - Math.exp(-dt * 8));
        arm.point += (want.point - arm.point) * (1 - Math.exp(-dt * 9));
        bendArm(arm);
      }

      // His face.
      face.uMouth.value.set(clamp(now("mouth"), 0, 1.1), now("smile"), now("purse"), now("jaw"));
      face.uPuff.value.set(now("puff"), clamp(now("squeeze"), -0.35, 1.1), now("squash"));
      brows.forEach((brow, i) => {
        const m = i ? -1 : 1;
        const up = now(i ? "browL" : "browR");
        brow.scale.x = m;
        // Turning about its own middle.
        const angle = -now("tilt") * 0.26 - up * 0.04;
        brow.rotation.z = m * angle;
        const [cx, cy] = [1.35, 1.62];
        brow.position.set(m * (cx - cx * Math.cos(angle) + cy * Math.sin(angle)), cy - cx * Math.sin(angle) - cy * Math.cos(angle) + 0.30 * up - 0.12 * Math.max(-now("tilt"), 0), 0.02 - 0.08 * Math.abs(up));
      });
      cap.position.set(0, clamp(now("capUp"), -0.1, 2.5), 0);
      cap.rotation.set(clamp(now("capX"), -0.35, 0.35) * 0.5, 0, clamp(now("capZ"), -0.4, 0.4) * 0.5);

      root.updateMatrixWorld(true);
      head.getWorldQuaternion(turn).invert();
      for (const eye of eyes) {
        eye.group.getWorldPosition(eyeTarget);
        // Close to, both eyes turning in looks cross, so they never turn in as far as they might.
        scratch.copy(seen).sub(head.getWorldPosition(middle));
        const near = scratch.length();
        if (near < 22) scratch.multiplyScalar(22 / Math.max(near, 0.5));
        scratch.add(middle).sub(eyeTarget).applyQuaternion(turn);
        // Both at the end of his nose.
        if (crossed > 0) scratch.normalize().lerp(eyeTarget.set(-eye.side * 0.78, -0.42, 1).normalize(), crossed);
        const flat = Math.hypot(scratch.x, scratch.z);
        const across = clamp(Math.atan2(scratch.x, Math.max(scratch.z, 0.01)), -0.62, 0.62);
        const up = clamp(Math.atan2(scratch.y, flat), -0.45, 0.36);
        eye.gaze.set(Math.sin(across) * Math.cos(up), Math.sin(up), Math.cos(across) * Math.cos(up));
        const shut = clamp(now(eye.side > 0 ? "lidR" : "lidL"), 0, 1.1);
        const wide = clamp(now(eye.side > 0 ? "browR" : "browL"), 0, 1.2);
        const low = clamp(now("lower"), 0, 1.2);
        const under = lerp(-0.60 + up * 0.35, -0.14, low);
        const over = lerp(0.60 + up * 0.70 + 0.12 * wide, under - 0.03, Math.min(shut, 1));
        const slant = -eye.side * (0.10 * now("tilt") + 0.05) * (1 - shut);
        const arch = 0.46 * low * smooth(0.3, 0.9, low);
        eye.upper.set(Math.max(over, under - 0.03) - 0.4 * arch, slant, 1, arch);
        // Smiling eyes curve upwards.
        eye.lower.set(under - 0.4 * arch, 0, -1, arch);
        eye.lids.set(eye.upper.x, under, 0, 0);
      }
    },

    /** Where his palm is, and how it is turned. */
    palmAt(on: Side, at: Vector3, how?: Quaternion): Vector3 {
      const m = on === "R" ? 1 : -1;
      const hand = bone(`hand${on}`);
      const rest = HAND_REST(m as 1 | -1);
      at.copy(rest.fingers).multiplyScalar(1.05).addScaledVector(rest.palm, 0.42);
      hand.localToWorld(at);
      if (how) hand.getWorldQuaternion(how);
      return at;
    },

    dispose(): void {
      const all = hers ? [hers.gown, ...hers.sleeves, hers.veil, ball, visor] : [...parts.skin, ...parts.shirt, parts.trousers, parts.head, parts.hair, parts.cap, parts.teeth, parts.tongue, parts.brow, ball, visor];
      for (const geometry of all) geometry.dispose();
      skeleton.dispose();
      look.dispose();
      cloths.kufi?.dispose();
    },
  };
};
export type Ade = Awaited<ReturnType<typeof createAde>>;
