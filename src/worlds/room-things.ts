import { BufferAttribute, CylinderGeometry, Group, Mesh, PlaneGeometry, Quaternion, type ShaderMaterial, SphereGeometry, Vector3 } from "three";
import { lerp, smooth } from "../shared/math";
import { BED_AT, CHEST_AT, createStock, DESK_AT, FLOOR, HERS, KIND, ROOM, SEAT, spot, tube, turned } from "./room-set";

export type Thing = "drum" | "ball" | "orange" | "book";
/** Slow, as things fall in a film where a hand moves them. */
const GRAVITY = 95;

const drumShape = () => {
  const stock = createStock();
  // Two cups joined at the waist, lying along x.
  const along = spot(0, 0, 0, 0, 0, -Math.PI / 2);
  stock.add(turned([[1.32, -1.95], [1.42, -1.8], [1.28, -1.3], [0.86, -0.55], [0.74, 0], [0.86, 0.55], [1.28, 1.3], [1.42, 1.8], [1.32, 1.95]], 44), along, 0x5e3519, KIND.wood);
  for (const end of [-1, 1]) {
    stock.add(new CylinderGeometry(1.36, 1.36, 0.06, 40), spot(end * 1.98, 0, 0, 0, 0, -Math.PI / 2), 0xd9bf90, KIND.paper, (p) => 0.75 + 0.25 * Math.min(1, Math.hypot(p.y, p.z)));
    stock.add(turned([[1.36, -0.13], [1.52, -0.1], [1.56, 0], [1.52, 0.1], [1.36, 0.13]], 44), spot(end * 1.9, 0, 0, 0, 0, -Math.PI / 2), 0x7a1f1a, KIND.cloth);
  }
  // The strings that change its note when he squeezes them.
  for (let i = 0; i < 26; i++) {
    const [a, b] = [(i / 26) * 6.2832, ((i + 0.5) / 26) * 6.2832];
    stock.add(tube([[-1.88, Math.cos(a) * 1.5, Math.sin(a) * 1.5], [0, Math.cos(b) * 1.24, Math.sin(b) * 1.24], [1.88, Math.cos(b) * 1.5, Math.sin(b) * 1.5]], 0.042, 8, 5), null, 0xcdb27c, KIND.cloth);
  }
  // Small bells, and a strap.
  for (let i = 0; i < 7; i++) stock.add(new SphereGeometry(0.16, 10, 8), spot(1.7, Math.cos(i * 0.32 + 2.2) * 1.66, Math.sin(i * 0.32 + 2.2) * 1.66), 0xc9983f, KIND.brass);
  return stock.finish();
};
const stickShape = () => {
  const stock = createStock();
  stock.add(tube([[0, 0, -0.5], [0, 0.05, 0.6], [0, 0.42, 1.35], [0, 0.40, 1.95], [0, 0.02, 2.2]], 0.10, 24, 8), null, 0x4a2a15, KIND.wood);
  stock.add(new CylinderGeometry(0.26, 0.26, 0.08, 14), spot(0, -0.05, 2.22), 0x3a2010, KIND.cloth);
  return stock.finish();
};
const ballShape = () => {
  const stock = createStock();
  const ball = new SphereGeometry(1.15, 40, 28);
  stock.add(ball, null, 0xffffff, KIND.cloth);
  const shape = stock.finish();
  // Sewn from six pieces of old cloth.
  const colours = [[0.55, 0.06, 0.05], [0.72, 0.42, 0.08], [0.06, 0.13, 0.36], [0.62, 0.52, 0.38], [0.05, 0.25, 0.18], [0.72, 0.42, 0.08]];
  const tint = shape.getAttribute("tint") as BufferAttribute;
  const at = shape.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const turn = ((Math.atan2(at.getZ(i), at.getX(i)) / 6.2832 + 1.001) % 1) * 6;
    const seam = Math.abs(turn - Math.round(turn));
    const c = Math.abs(at.getY(i)) > 1.05 ? colours[3]! : colours[Math.floor(turn) % 6]!;
    tint.setXYZW(i, c[0]!, c[1]!, c[2]!, seam < 0.03 ? 0.4 : 1);
  }
  return shape;
};
const orangeShape = () => {
  const stock = createStock();
  stock.add(new SphereGeometry(0.72, 32, 24), spot(0, 0, 0, 0, 0, 0, [1, 0.93, 1]), 0xe8780f, KIND.clay);
  stock.add(new CylinderGeometry(0.06, 0.09, 0.12, 8), spot(0, 0.69, 0), 0x3a4a17, KIND.wood);
  const leaf = new PlaneGeometry(0.75, 0.36, 8, 4);
  const p = leaf.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const k = p.getX(i) / 0.75 + 0.5;
    p.setXYZ(i, p.getX(i) + 0.38, p.getY(i) * Math.sin(Math.PI * Math.min(k * 0.95 + 0.04, 1)), -0.22 * k * k + 0.12 * Math.abs(p.getY(i)));
  }
  leaf.computeVertexNormals();
  stock.add(leaf, spot(0, 0.74, 0, -Math.PI / 2, 0, 0.4), 0x2c6a1e, KIND.paper);
  return stock.finish();
};
/** Open, its back to you. The middle of the spine is at the origin. */
const bookShape = () => {
  const stock = createStock();
  for (const side of [-1, 1]) {
    const turn = side * 0.36;
    const cover = spot(side * 1.02, 0, -0.38, 0, turn, 0);
    const slab = (w: number, h: number, d: number, z: number, tone: number, kind: 0 | 6): void => {
      const face = new PlaneGeometry(w, h);
      stock.add(face, cover.clone().multiply(spot(0, 0, z + d)), tone, kind as 6);
      const back = new PlaneGeometry(w, h);
      stock.add(back, cover.clone().multiply(spot(0, 0, z, 0, Math.PI, 0)), tone, kind as 6);
    };
    slab(2.12, 2.95, 0.1, 0, 0xa33a1e, 6);
    slab(1.98, 2.75, 0.02, -0.12, 0xe6dcc0, 6);
  }
  // A fish on the front.
  stock.add(new SphereGeometry(0.42, 18, 12), spot(-1.0, 0.1, -0.22, 0, -0.36, 0, [1.3, 0.8, 0.06]), 0xe0b045, KIND.paper);
  return stock.finish();
};

interface Prop {
  name: Thing;
  mesh: Group;
  /** Half its size, for resting on things. */
  r: number;
  bounce: number;
  mode: "home" | "yours" | "fly" | "his" | "loose";
  v: Vector3;
  spin: Vector3;
  home: { at: Vector3; how: Quaternion };
  /** A flight from one place to another. */
  from: Vector3; fromHow: Quaternion;
  to: () => { at: Vector3; how: Quaternion };
  t: number; seconds: number; high: number;
  then: (() => void) | null;
  restless: number;
}

export type Things = ReturnType<typeof createThingsToHold>;
export const createThingsToHold = (material: ShaderMaterial, stool: Vector3, hit: (what: Thing | "glass", hard: number) => void) => {
  const root = new Group();
  const shapes = { drum: drumShape(), ball: ballShape(), orange: orangeShape(), book: bookShape() };
  const stickMesh = new Mesh(stickShape(), material);
  stickMesh.frustumCulled = false;
  stickMesh.visible = false;
  root.add(stickMesh);
  const props = {} as Record<Thing, Prop>;
  const none = new Quaternion();
  for (const [name, r, bounce] of [["drum", 1.5, 0.25], ["ball", 1.15, 0.72], ["orange", 0.7, 0.38], ["book", 0.4, 0.1]] as const) {
    const mesh = new Group();
    const body = new Mesh(shapes[name], material);
    body.frustumCulled = false;
    body.renderOrder = 1;
    mesh.add(body);
    root.add(mesh);
    props[name] = {
      name, mesh, r, bounce, mode: "home", v: new Vector3(), spin: new Vector3(), home: { at: new Vector3(), how: new Quaternion() },
      from: new Vector3(), fromHow: new Quaternion(), to: () => ({ at: mesh.position, how: none }), t: 0, seconds: 1, high: 0, then: null, restless: 0,
    };
  }
  const every = Object.values(props);
  const spare = new Vector3();
  const turn = new Quaternion();
  /** The orange lives on the stool, and goes with it. */
  const perch = new Vector3();
  const setHome = (name: Thing, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => {
    const { home, mode, mesh } = props[name];
    spot(x, y, z, rx, ry, rz).decompose(home.at, home.how, spare);
    if (mode === "home") {
      mesh.position.copy(home.at);
      mesh.quaternion.copy(home.how);
    }
  };
  const fly = (name: Thing, to: Prop["to"], seconds: number, high: number, then: (() => void) | null = null): void => {
    const p = props[name];
    p.mode = "fly";
    p.from.copy(p.mesh.position);
    p.fromHow.copy(p.mesh.quaternion);
    Object.assign(p, { to, seconds, high, then, t: 0 });
  };

  return {
    root, props,
    stick: stickMesh,
    /** Where things live, for a room this wide. */
    layOut(half: number): void {
      const narrow = half < 14;
      const aside = narrow ? Math.max(half * 0.7, 4.7) : 9.6;
      setHome("drum", SEAT.x + aside, FLOOR + 2.0, narrow ? -6 : -11, 0.05, 0.4, Math.PI / 2);
      // Out of the way of anyone kneeling, when there are two of them.
      setHome("ball", narrow ? SEAT.x - aside * 0.9 : -17.5, FLOOR + 1.15, narrow ? -3.4 : -5, 0.3, 0.5, 0.2);
      setHome("orange", SEAT.x + 4.0, SEAT.y + 0.62, SEAT.z + 1.6, 0, 0.6, 0.12);
      perch.copy(props.orange.home.at);
      setHome("book", narrow ? SEAT.x - 3.5 : DESK_AT.x - 2.6, narrow ? FLOOR + 1.4 : FLOOR + 10.0, narrow ? -16 : DESK_AT.z + 1.2, -0.25, 0.35, 0);
    },
    fly,
    goHome(name: Thing, seconds = 0.9): void {
      const p = props[name];
      if (p.mode === "home") return;
      fly(name, () => p.home, seconds, 3, () => {
        p.mode = "home";
        hit(name, 0.25);
      });
    },
    drop(name: Thing, v: Vector3): void {
      const p = props[name];
      p.mode = "loose";
      p.v.copy(v);
      p.spin.set(v.z, 0, -v.x).multiplyScalar(0.7 / p.r);
      p.restless = 0;
    },
    /** What a line of sight meets first, and how far off. */
    find(from: Vector3, way: Vector3): { name: Thing; far: number; at: Vector3 } | null {
      let best: { name: Thing; far: number; at: Vector3 } | null = null;
      for (const p of every) {
        if (p.mode === "his" || !p.mesh.visible) continue;
        spare.copy(p.mesh.position).sub(from);
        const far = spare.dot(way);
        const reach = p.name === "drum" ? 2.0 : p.r + 0.55;
        if (far > 0 && spare.lengthSq() - far * far < reach * reach && (!best || far < best.far)) best = { name: p.name, far, at: from.clone().addScaledVector(way, far - p.r) };
      }
      return best;
    },
    update(dt: number): void {
      props.orange.home.at.copy(perch).add(stool);
      if (props.orange.mode === "home") props.orange.mesh.position.copy(props.orange.home.at);
      for (const p of every) {
        const { mesh, v } = p;
        if (p.mode === "fly") {
          p.t = Math.min(p.t + dt / p.seconds, 1);
          const k = smooth(0, 1, p.t);
          const { at, how } = p.to();
          mesh.position.lerpVectors(p.from, at, k);
          mesh.position.y += p.high * Math.sin(Math.PI * k);
          mesh.quaternion.slerpQuaternions(p.fromHow, how, k);
          if (p.t === 1) {
            p.mode = "his";
            p.then?.();
          }
        } else if (p.mode === "his") {
          const { at, how } = p.to();
          mesh.position.copy(at);
          mesh.quaternion.copy(how);
        } else if (p.mode === "loose") {
          v.y -= GRAVITY * dt;
          mesh.position.addScaledVector(v, dt);
          const at = mesh.position;
          const rest = FLOOR + (p.name === "drum" ? 1.5 : p.r);
          const speed = v.length();
          if (at.y < rest) {
            at.y = rest;
            if (v.y < -6) hit(p.name, Math.min(-v.y / 45, 1));
            v.y = v.y < -6 ? -v.y * p.bounce : 0;
            v.x *= 1 - Math.min(dt * 1.1 + 0.02, 1);
            v.z *= 1 - Math.min(dt * 1.1 + 0.02, 1);
            p.spin.set(v.z / p.r, 0, -v.x / p.r);
          }
          if (at.z > -p.r - 0.2) {
            at.z = -p.r - 0.2;
            if (v.z > 5) hit("glass", Math.min(v.z / 60, 1));
            v.z *= -0.5;
          }
          if (at.z < ROOM.back + p.r + 1) {
            at.z = ROOM.back + p.r + 1;
            v.z = Math.abs(v.z) * 0.5;
          }
          if (Math.abs(at.x) > ROOM.half - p.r) {
            at.x = Math.sign(at.x) * (ROOM.half - p.r);
            v.x *= -0.5;
          }
          // The stool is in the way.
          const [dx, dz] = [at.x - SEAT.x - stool.x, at.z - SEAT.z - stool.z];
          const [ox, oz] = [4.7 + p.r - Math.abs(dx), 3.3 + p.r - Math.abs(dz)];
          if (ox > 0 && oz > 0 && at.y < SEAT.y + p.r * 0.8) {
            if (at.y > SEAT.y - 0.3 && v.y < 0) {
              at.y = SEAT.y + p.r * 0.8;
              v.y = v.y < -6 ? -v.y * p.bounce : 0;
              v.x += (dx > 0 ? 9 : -9) * dt * 4;
            } else if (oz < ox) {
              at.z += Math.sign(dz) * oz;
              v.z = Math.abs(v.z) * Math.sign(dz) * 0.5;
            } else {
              at.x += Math.sign(dx) * ox;
              v.x = Math.abs(v.x) * Math.sign(dx) * 0.5;
            }
          }
          // Nothing gets lost under the bed or the desk.
          for (const [x, z, wide, deep] of [BED_AT, DESK_AT, CHEST_AT, { x: HERS.x, z: HERS.z + 5, wide: 4.6, long: 2.9 }].map((one) => [one.x, one.z, one.wide, one.long] as const)) {
            const [ax, az] = [at.x - x, at.z - z];
            const [bx, bz] = [wide + p.r - Math.abs(ax), deep + p.r - Math.abs(az)];
            if (bx <= 0 || bz <= 0 || at.y > FLOOR + 6) continue;
            if (bz < bx) {
              at.z = z + deep + p.r;
              v.z = Math.abs(v.z) * 0.5;
            } else {
              at.x = x - Math.sign(x) * (wide + p.r);
              v.x = -Math.sign(x) * Math.abs(v.x) * 0.5;
            }
          }
          const roll = p.spin.length();
          if (roll > 0.01) mesh.quaternion.premultiply(turn.setFromAxisAngle(spare.copy(p.spin).divideScalar(roll), roll * dt));
          p.restless = speed < 3 ? p.restless + dt : 0;
        }
      }
    },
    /** Something is on its way somewhere. */
    get moving(): boolean {
      return every.some((p) => p.mode === "fly" || p.mode === "yours" || (p.mode === "loose" && p.restless < 0.4));
    },
    dispose(): void {
      for (const shape of Object.values(shapes)) shape.dispose();
      stickMesh.geometry.dispose();
    },
  };
};
