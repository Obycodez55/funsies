import { BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector3 } from "three";
import { IS_TOUCH } from "../shared/device";
import { clamp, lerp, smooth, track } from "../shared/math";
import { createBus } from "./fish-bus";
import { DANFO_AT, DANFO_PLACE, floorAt } from "./sea-land";
import { WATER, WET, type Uniforms } from "./sea-look";
import { noise } from "./space-look";

/** Sergeant majors: yellow with black bars, like the danfo they live in. */
const COUNT = IS_TOUCH ? 24 : 46;
/** Above its roof, where they gather when they are not with you. */
const HOME = DANFO_AT.clone().add(new Vector3(-4.5, 6.6, 6));
/** Out in open water, where they wander now and then. */
const OUT = new Vector3(-10, -1.5, -21);
/** Head or hand slower than this, in centimetres a second, counts as keeping still. */
const STILL = 7;
/** Your head faster than this scares them. */
const STARTLING = 30;
/** Holding still this long brings all of them; the bravest come much sooner. */
const TRUST_SECONDS = 7;
const NEAR_GLASS = -3.4;

/** Half its height, from nose to the root of the tail. */
const tall = track([[0, 0.012], [0.05, 0.075], [0.15, 0.165], [0.35, 0.245], [0.52, 0.225], [0.70, 0.125], [0.82, 0.058], [0.88, 0.052]]);

/** Nose at x = 0, tail towards 1. aPart: 0 body, 1 fins, 2 the small ones at its sides. */
const buildFish = (): InstancedBufferGeometry => {
  const at: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  const grid = (across: number, along: number, put: (u: number, v: number) => [number, number, number], kind: number): void => {
    const from = part.length;
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) {
      at.push(...put(i / across, j / along));
      part.push(kind);
      if (i === across || j === along) continue;
      const a = from + j * (across + 1) + i;
      index.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
    }
  };
  grid(14, 20, (u, v) => {
    const s = v ** 1.25 * 0.88;
    const h = tall(s);
    const a = u * Math.PI * 2;
    return [s, Math.cos(a) * h - 0.01 * Math.sin(s * 3), Math.sin(a) * Math.min(h * 0.46, 0.082 + 0.02 * s) * (1 - 0.5 * smooth(0.55, 0.88, s))];
  }, 0);
  // Forked tail, then the fins along its back and belly.
  grid(8, 5, (u, v) => {
    const y = u * 2 - 1;
    return [0.85 + v * (0.11 + 0.17 * Math.abs(y) ** 1.4), y * lerp(0.05, 0.20, v ** 0.8), 0];
  }, 1);
  grid(10, 2, (u, v) => {
    const s = lerp(0.24, 0.80, u);
    return [s + v * 0.07, tall(s) * 0.96 + v * (0.055 + 0.075 * Math.sin(Math.PI * u ** 1.7)) * Math.min(1, (1 - u) * 6), 0];
  }, 1);
  grid(8, 2, (u, v) => {
    const s = lerp(0.52, 0.80, u);
    return [s + v * 0.07, -tall(s) * 0.96 - v * 0.10 * Math.sin(Math.PI * (0.15 + 0.85 * u ** 1.4)), 0];
  }, 1);
  for (const side of [-1, 1]) grid(3, 3, (u, v) => [0.29 + v * 0.15, -0.03 + (u - 0.5) * lerp(0.03, 0.12, v), side * (0.078 + v * 0.075)], 2);
  const flat = new BufferGeometry();
  flat.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  flat.setIndex(index);
  flat.computeVertexNormals();
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", flat.attributes.position!);
  geometry.setAttribute("normal", flat.attributes.normal!);
  geometry.setAttribute("aPart", new BufferAttribute(new Float32Array(part), 1));
  geometry.setIndex(index);
  return geometry;
};

interface Fish {
  at: Vector3; speed: Vector3; way: Vector3;
  size: number; phase: number; bend: number; fear: number;
  /** A fright on its way to this one, in seconds. */
  alarm: number; from: Vector3;
  /** 0 the bravest, 1 the shyest. */
  shy: number; side: number; seed: number; floor: number; coming: number;
  spread: Vector3;
}

export interface Company {
  eye: Vector3;
  /** Where the glass is that they come to: your hand if you hold one out, otherwise near your face. */
  toward: Vector3;
  /** How fast your head and your hand are moving, centimetres a second. */
  head: number; hand: number;
  /** What they swim round. */
  round: Array<{ body: Vector3; size: number }>;
  /** Something very large is about. */
  hide: boolean;
}

export const createFish = (shared: Uniforms) => {
  const root = new Group();
  const geometry = buildFish();
  const [places, ways] = [new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4), new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4)];
  const moves = new InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
  geometry.instanceCount = COUNT;
  geometry.setAttribute("aAt", places);
  geometry.setAttribute("aWay", ways);
  geometry.setAttribute("aMove", moves);
  const material = new ShaderMaterial({
    uniforms: shared, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aPart;
      attribute vec4 aAt, aWay;
      attribute vec3 aMove;
      varying vec3 vAt, vNormal, vOn;
      varying float vPart, vWet, vSeed;
      ${WET}
      void main() {
        vec3 p = position;
        vOn = p;
        vPart = aPart;
        vSeed = aAt.w;
        // It swims with its tail, and bends into its turns.
        float back = max(p.x - 0.22, 0.0);
        float swing = aMove.x * (0.16 * back + 0.20 * back * back);
        p.z += sin(aWay.w - p.x * 4.6) * swing + aMove.y * back * back;
        if (aPart > 1.5) p.z += sign(p.z) * max(p.x - 0.29, 0.0) * 0.45 * sin(aWay.w * 0.6 + sign(position.z));
        vec3 b = -normalize(aWay.xyz);
        vec3 side = normalize(cross(b, vec3(0.0, 1.0, 0.0)));
        vec3 up = cross(side, b);
        vAt = aAt.xyz + (b * (p.x - 0.4) + up * p.y + side * p.z) * aAt.w;
        vNormal = b * normal.x + up * normal.y + side * normal.z;
        vec4 world = modelMatrix * vec4(vAt, 1.0);
        vWet = wetTo(vAt, world);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uEye, uHero, uHeroGlow;
      varying vec3 vAt, vNormal, vOn;
      varying float vPart, vWet, vSeed;
      ${WATER}
      ${noise(2)}
      void main() {
        vec3 look = normalize(vAt - uEye);
        vec3 n = unit(vNormal);
        if (dot(n, look) > 0.0) n = -n;
        float s = vOn.x, y = vOn.y;
        // Silver below, danfo yellow above, and the bars.
        float high = smoothstep(-0.17, 0.02, y + 0.02 * sin(s * 9.0));
        vec3 base = mix(vec3(0.66, 0.74, 0.76), vec3(1.30, 0.66, 0.012), high);
        base = mix(base, vec3(0.34, 0.36, 0.30), smoothstep(0.17, 0.03, s) * 0.75);
        float at = (s - 0.235 + 0.035 * y) / 0.128;
        float bar = smoothstep(0.235, 0.165, abs(fract(at + 0.5) - 0.5)) * step(-0.5, at) * step(at, 4.5) * smoothstep(-0.20, -0.09, y);
        if (vPart > 0.5) {
          float ray = 0.75 + 0.25 * sin((s * 0.6 + abs(y)) * 190.0);
          base = mix(vec3(0.52, 0.46, 0.24), vec3(0.09, 0.10, 0.11), s > 0.84 ? smoothstep(0.09, 0.15, abs(y)) : bar * 0.8) * ray;
        } else {
          base = mix(base, vec3(0.014, 0.017, 0.024), bar);
          float scale = noise3(vec3(s * 62.0, y * 74.0, vSeed));
          base *= 0.82 + 0.36 * scale;
          // Its gill, and its eye.
          float gill = length(vec2(s - 0.10, (y + 0.02) * 0.8)) - 0.105;
          base *= 1.0 - 0.45 * smoothstep(0.012, 0.0, abs(gill)) * step(0.1, s);
          float e = length(vec2(s - 0.088, y - 0.030));
          base = mix(base, vec3(0.78, 0.70, 0.42), smoothstep(0.041, 0.036, e));
          base = mix(base, vec3(0.004), smoothstep(0.029, 0.025, e));
        }
        vec3 around = mix(uLow * 1.6 + uMid * 0.6, uHigh, 0.5 + 0.5 * n.y) * 1.3;
        around = mix(around, vec3(dot(around, vec3(0.3, 0.5, 0.2))) * vec3(1.40, 1.05, 0.70), 0.75);
        around *= 1.12;
        float reach = exp(-max(TOP - vAt.y, 0.0) * 0.020);
        vec3 direct = uBeam * reach * (max(dot(n, uSunIn) * 0.7 + 0.35, 0.0)) * (0.42 + 1.1 * net(vAt) + 0.7 * shaft(vAt));
        vec3 color = base * (around + direct);
        // Their sides are mirrors: they flash as they turn.
        vec3 shine = reflect(look, n);
        color += (uSky * 0.30 + uBeam * 0.35 + uHigh * 0.5) * pow(max(dot(shine, normalize(vec3(-0.15, 0.80, 0.55))), 0.0), 9.0) * (1.0 - 0.7 * bar) * (vPart > 0.5 ? 0.3 : 0.8);
        vec3 to = uHero - vAt;
        float d2 = dot(to, to);
        color += base * uHeroGlow * (0.35 + 0.65 * max(dot(n, to / sqrt(max(d2, 1e-4))), 0.0)) * 30.0 / (20.0 + d2);
        color += vec3(0.02, 0.26, 0.42) * uNight * pow(max(1.0 - abs(dot(n, look)), 0.0), 2.5) * 0.7;
        if (vPart < 0.5) color += smoothstep(0.011, 0.005, length(vec2(s - 0.081, y - 0.041))) * (uSky * 0.5 + 0.35);
        gl_FragColor = vec4(seen(color, look, vWet * 0.8), 1.0);
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  root.add(mesh);

  const fish: Fish[] = Array.from({ length: COUNT }, (_, i) => {
    const spread = new Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
    if (spread.lengthSq() > 1) spread.normalize();
    return {
      at: HOME.clone().addScaledVector(spread, 5), speed: new Vector3(), way: new Vector3(-1, 0, 0.2).normalize(), spread,
      size: 1.15 + 1.15 * Math.random() ** 1.6, phase: Math.random() * 9, bend: 0, fear: 0, alarm: -1, from: new Vector3(),
      shy: i / COUNT, side: Math.random() < 0.5 ? -1 : 1, seed: Math.random() * 100, floor: -99, coming: 0,
    };
  });
  let time = 0;
  let trust = 0;
  let tick = 0;
  let near = 0;
  let calm = 0;
  let hidden = 0;
  let event: "come" | "scatter" | null = null;
  let came = false;
  const bus = createBus(DANFO_PLACE);
  const [seat, ahead] = [new Vector3(), new Vector3()];
  const [goal, push, off, middle, face, wander] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];

  const scatter = (from: Vector3, within: number): void => {
    let hit = 0;
    for (const one of fish) {
      const far = one.at.distanceTo(from);
      if (far > within || one.fear > 0.5 || one.alarm >= 0) continue;
      // One takes fright from the next.
      bus.drop(fish.indexOf(one));
      one.alarm = far * 0.012 + Math.random() * 0.05;
      one.from.copy(from);
      hit++;
    }
    if (!hit) return;
    trust = Math.min(trust, 0.12);
    if (hit > COUNT * 0.1) event = "scatter";
    came = false;
  };

  return {
    root,
    scatter,
    /** They line up for the danfo. If they are in it already, they all get off. */
    board(): void {
      if (bus.running) bus.empty();
      else bus.call(fish.map(({ size }) => size));
    },
    bus,
    /** True while there are some at the glass, or all of them are fleeing. */
    get busy(): boolean {
      return near > 0.03 || calm > 0.1 || bus.running;
    },
    /** How many are with you, 0 to 1. */
    get with(): number {
      return near;
    },
    take(): "come" | "scatter" | null {
      const was = event;
      event = null;
      return was;
    },
    update(dt: number, { eye, toward, head, hand, round, hide }: Company): void {
      if (dt <= 0) return;
      time += dt;
      tick++;
      const moving = Math.max(head, hand * 0.5);
      trust = clamp(trust + (hide ? -dt * 0.6 : moving < STILL ? dt / TRUST_SECONDS : -dt * clamp((moving - STILL) / 16, 0, 2.2)), 0, 1);
      if (head > STARTLING) scatter(toward, 16);
      // Mostly at home; now and then all of them go out and back.
      hidden += ((hide ? 1 : 0) - hidden) * (1 - Math.exp(-dt / 0.6));
      const trip = smooth(0.25, 0.85, Math.sin(time * 0.105 - 0.9)) * (1 - hidden);
      middle.copy(HOME).lerp(OUT, trip);
      middle.x += 3.2 * Math.sin(time * 0.31);
      middle.y += 1.6 * Math.sin(time * 0.23 + 1);
      middle.z += 3.0 * Math.cos(time * 0.27);
      if (hide) bus.empty(true);
      bus.update(dt);
      let beside = 0;
      let flown = 0;
      for (let i = 0; i < COUNT; i++) {
        const one = fish[i]!;
        const { at, speed, way } = one;
        if (one.alarm >= 0 && (one.alarm -= dt) < 0) {
          one.fear = 1;
          off.copy(at).sub(one.from);
          off.z = -Math.abs(off.z) - 2.5;
          speed.addScaledVector(off.normalize(), 24 + 12 * Math.random());
        }
        one.fear *= Math.exp(-dt / 1.1);
        flown = Math.max(flown, one.fear);
        const ride = one.fear < 0.2 ? bus.guide(i, at, time, dt, seat, ahead) : null;
        const comes = !ride && trust > 0.22 + 0.70 * one.shy && one.fear < 0.2;
        one.coming += ((comes ? 1 : 0) - one.coming) * (1 - Math.exp(-dt / (comes ? 0.9 : 0.35)));
        const here = one.coming;
        // Each has its own place in the crowd, and changes its mind about it.
        wander.set(Math.sin(time * 0.37 + one.seed), Math.sin(time * 0.43 + one.seed * 1.7), Math.cos(time * 0.33 + one.seed * 2.3)).multiplyScalar(0.5).add(one.spread);
        goal.copy(middle).add(push.copy(wander).multiply(off.set(6.5, 3.0, 5.0)));
        if (here > 0.01) {
          // Near the glass they leave a gap in the middle, for your hand.
          const round_ = Math.hypot(wander.x, wander.y) || 1;
          const out = (2.0 + 2.6 * round_) / round_;
          // The bravest come right up to it.
          const bold = smooth(0.16, 0, one.shy);
          push.set(toward.x + wander.x * out * lerp(1.1, 0.75, bold), toward.y + wander.y * out * lerp(0.8, 0.6, bold), toward.z + lerp(NEAR_GLASS - 2.2 * (wander.z + 0.6) - 5 * one.shy, -1.7, bold));
          goal.lerp(push, here);
        }
        if (ride) goal.copy(seat);
        push.copy(goal).sub(at);
        const far = push.length();
        const fast = ride ? 13 : lerp(4.2, 8.5, here) * (1 + 0.4 * Math.sin(time * 0.8 + one.seed)) + 20 * one.fear;
        push.multiplyScalar(Math.min(far * (ride ? 2.4 : 0.9), fast) / (far || 1)).sub(speed).multiplyScalar(ride ? 6 : 1.9);
        // Not into each other, and roughly the same way.
        for (let j = 0; j < COUNT; j++) {
          if (j === i || ride) continue;
          const other = fish[j]!;
          off.copy(at).sub(other.at);
          const d2 = off.lengthSq();
          if (d2 > 9) continue;
          const room = (one.size + other.size) * 0.55;
          if (d2 < room * room) push.addScaledVector(off, (9 * (1 - Math.sqrt(d2) / room)) / (Math.sqrt(d2) + 0.1));
          if (here < 0.5) push.addScaledVector(off.copy(other.speed).sub(speed), 0.10);
        }
        // Round the jellyfish, not through them: they sting.
        for (const { body, size } of round) {
          const [x, z] = [at.x - body.x, at.z - body.z];
          const flat = Math.hypot(x, z);
          const room = size * 1.35 + 0.8;
          if (flat > room || at.y > body.y + size * 1.2 || at.y < body.y - size * 4) continue;
          const hard = (26 * (1 - flat / room)) / (flat + 0.1);
          push.x += x * hard;
          push.z += z * hard;
        }
        if ((tick + i) % 10 === 0 || one.floor < -98) one.floor = at.x > -4 ? floorAt(at.x, at.z) : -60;
        push.y += Math.max(one.floor + 1.5 - at.y, 0) * 14 - Math.max(at.y - 17, 0) * 6;
        push.z -= Math.max(at.z + 1.4, 0) * 40;
        speed.addScaledVector(push, dt);
        const pace = speed.length();
        if (pace > 34) speed.multiplyScalar(34 / pace);
        at.addScaledVector(speed, dt);
        if (at.z > -0.9) at.z = -0.9;
        // Packed in tight.
        if (ride && ride.hold === 1 && at.distanceTo(seat) < 0.6) at.lerp(seat, 1 - Math.exp(-dt / 0.12));
        // Swimming, it looks where it goes. Beside you, it turns to look at you, mostly with one eye.
        off.copy(speed);
        off.y *= 0.6;
        if (off.lengthSq() < 0.04) off.copy(way);
        off.normalize();
        const looks = here * smooth(7, 2.5, pace);
        if (looks > 0) {
          face.copy(eye).sub(at).normalize();
          const aside = one.side * (0.70 + 0.70 * Math.sin(time * 0.35 + one.seed * 3));
          const [c, s] = [Math.cos(aside), Math.sin(aside)];
          face.set(face.x * c + face.z * s, face.y * 0.7, face.z * c - face.x * s).normalize();
          off.lerp(face, looks).normalize();
        }
        if (ride && ride.hold > 0 && far < 1.2) off.lerp(ahead, ride.hold * 0.9).normalize();
        const turn = way.x * off.z - way.z * off.x;
        way.lerp(off, 1 - Math.exp(-dt / (one.fear > 0.3 ? 0.06 : 0.28))).normalize();
        one.bend = lerp(one.bend, clamp(-turn * 1.1, -0.6, 0.6), 1 - Math.exp(-dt / 0.12));
        one.phase += dt * (4.5 + pace * 1.15);
        if (here > 0.5 && at.z > -13) beside++;
        places.setXYZW(i, at.x, at.y, at.z, one.size);
        ways.setXYZW(i, way.x, way.y, way.z, one.phase % 6283.185307);
        moves.setXYZ(i, clamp(0.35 + pace * 0.09, 0, 1.3), one.bend, one.fear);
      }
      places.needsUpdate = ways.needsUpdate = moves.needsUpdate = true;
      near = beside / COUNT;
      calm = flown;
      if (!came && near > 0.12) {
        came = true;
        event = "come";
      }
      if (near < 0.02) came = false;
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
    },
  };
};
