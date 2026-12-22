import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, DoubleSide, Mesh, PlaneGeometry,
  ShaderMaterial, Vector3, type Material, type Object3D,
} from "three";
import { physicalScreenCm } from "../core/camera";
import { smooth } from "../shared/math";
import { spaceBloomProfile } from "../shared/postfx";
import type { AppContext, SceneModule } from "../shared/types";
import { blink, createRig, DUSK_TURN, LIGHT_AT, SCREEN_VERTEX, screenUniforms, SEA_Y } from "./fall-path";
import { noise, NOISE_MAP } from "./space-look";

/**
 * A stand-in for the island: dark land, one lit window, dusk and the sea. The
 * sea and sky are worked out per pixel, so they reach the horizon from any height.
 */

const DESIGN_WIDTH_CM = 30;
const ISLAND = { x: 1.5, z: -70, width: 15, depth: 10 };

const vec = (v: Vector3): string => `vec3(${v.toArray().map((n) => n.toFixed(4)).join(", ")})`;
const SKY = /* glsl */ `
  const vec3 DUSK = ${vec(new Vector3(-Math.sin(DUSK_TURN), 0, -Math.cos(DUSK_TURN)))};
  vec3 sky(vec3 d, bool clouds) {
    float h = max(d.y, 0.0);
    float toward = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), DUSK), 0.0), 5.0);
    vec3 color = mix(vec3(0.030, 0.048, 0.105), vec3(0.007, 0.013, 0.038), smoothstep(0.0, 0.5, h));
    color += vec3(0.22, 0.078, 0.095) * exp(-h * 9.0) * (0.25 + 0.75 * toward);
    color += vec3(0.70, 0.235, 0.055) * exp(-h * 26.0) * toward;
    if (clouds && h > 0.002) {
      vec2 p = d.xz / (h + 0.045);
      float n = fbm(vec3(p * vec2(0.55, 0.9), uTime * 0.012));
      float bank = smoothstep(0.42, 0.66, n) * smoothstep(0.0, 0.05, h);
      vec3 under = mix(vec3(0.42, 0.13, 0.075), vec3(0.020, 0.022, 0.046), smoothstep(0.02, 0.20, h)) * (0.35 + 0.65 * toward);
      color = mix(color, under * (0.55 + 0.9 * smoothstep(0.75, 0.45, n)), bank * 0.88);
    }
    return color;
  }`;

export interface IslandWorld extends SceneModule {
  root: Object3D;
  /** Part-way down to it, 0 to 1. */
  arrive(way: number, shake: { x: number; y: number }): void;
  sleep(asleep: boolean): void;
}

export const createIslandWorld = (): IslandWorld => {
  const rig = createRig();
  const clock = { value: 0 };
  const glow = { value: 1 };
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  let ctx: AppContext | null = null;

  /** Height of the land above the sea, in cm, across and along the island. */
  const land = (x: number, z: number): number => {
    const r = Math.hypot(x / ISLAND.width, z / ISLAND.depth);
    const hill = Math.exp(-Math.pow((x + 5) / 5.2, 2) - Math.pow(z / 5, 2)) * 4.6 + Math.exp(-Math.pow((x - 4) / 7, 2) - Math.pow(z / 6, 2)) * 1.7;
    const rough = Math.sin(x * 1.9 + z) * 0.16 + Math.sin(x * 3.7 - z * 2.3) * 0.1 + Math.sin(z * 4.1 + x * 0.7) * 0.08;
    return (hill + 0.9 + rough) * (1 - smooth(0.72, 1.02, r)) - 0.35;
  };

  const build = (context: AppContext): void => {
    const horizon = new ShaderMaterial({
      uniforms: { ...screenUniforms(rig, context.camera), uNoise: NOISE_MAP, uTime: clock, uGlow: glow },
      depthTest: false,
      depthWrite: false,
      vertexShader: SCREEN_VERTEX,
      fragmentShader: /* glsl */ `
        uniform vec3 uEye;
        uniform float uTime, uGlow;
        varying vec3 vRay;
        ${noise(4)}
        ${SKY}
        const vec3 LIGHT = ${vec(LIGHT_AT)};
        const float SEA = ${SEA_Y.toFixed(2)};
        float swell(vec2 p) {
          float t = uTime;
          return noise3(vec3(p * 0.16 + vec2(0.0, t * 0.10), t * 0.10)) * 1.5
            + noise3(vec3(p * vec2(0.42, 0.62) + vec2(t * 0.10, t * 0.2), t * 0.22)) * 0.55
            + noise3(vec3(p * vec2(1.3, 1.9) - vec2(t * 0.2, 0.0), t * 0.4)) * 0.16;
        }
        /** The island's outline, for its reflection. */
        float outline(float x) {
          x -= ${ISLAND.x.toFixed(1)};
          return (exp(-pow((x + 5.0) / 5.2, 2.0)) * 4.6 + exp(-pow((x - 4.0) / 7.0, 2.0)) * 1.7 + 0.7) * (1.0 - smoothstep(10.5, 15.0, abs(x)));
        }
        void main() {
          vec3 dir = normalize(vRay);
          vec3 color;
          if (dir.y > -0.0004) {
            color = sky(dir, true);
          } else {
            float far = (uEye.y - SEA) / -dir.y;
            vec3 p = uEye + dir * far;
            // Waves too small to see from here would only shimmer.
            float seen = 1.0 / (1.0 + far * far * 0.0000035);
            float e = 0.12 + far * 0.0016;
            float here = swell(p.xz);
            vec2 slope = vec2(swell(p.xz + vec2(e, 0.0)) - here, swell(p.xz + vec2(0.0, e)) - here) / e;
            vec3 up = normalize(vec3(-slope.x * 0.34 * seen, 1.0, -slope.y * 0.34 * seen));
            vec3 bounce = reflect(dir, up);
            bounce.y = abs(bounce.y);
            float facing = max(dot(up, -dir), 0.0);
            float shine = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
            vec3 mirrored = sky(bounce, false);
            float reach = (${ISLAND.z.toFixed(1)} - p.z) / min(bounce.z, -0.001);
            vec3 hit = p + bounce * reach;
            if (reach > 0.0) mirrored = mix(mirrored, vec3(0.004, 0.005, 0.009), 1.0 - smoothstep(-0.3, 0.3, hit.y - SEA - outline(hit.x)));
            color = vec3(0.0018, 0.0052, 0.0105) + mirrored * shine;
            // The window's path across the water.
            vec3 to = LIGHT - p;
            float path = pow(max(dot(bounce, normalize(to)), 0.0), 260.0);
            color += vec3(1.0, 0.46, 0.14) * path * (0.25 + 0.75 * uGlow) * 2.2 * min(shine * 6.0, 0.5) * smoothstep(ISLAND_FRONT, ISLAND_FRONT + 3.0, p.z);
            vec3 haze = sky(normalize(vec3(dir.x, 0.012, dir.z)), false);
            // Haze gathers towards the horizon; straight down the sea stays dark.
            float murk = 1.0 - exp(-far * 0.00055);
            color = mix(color, vec3(0.010, 0.014, 0.030), murk * 0.6);
            color = mix(color, haze, murk * pow(1.0 + dir.y, 7.0));
          }
          // From high up the window is smaller than a pixel, but you can still see it.
          vec3 there = LIGHT - uEye;
          float away = length(there);
          float off = length(cross(dir, there / away)) * 60.0;
          float beacon = exp(-off * off * 90.0) * 5.0 + 0.30 * exp(-off * 4.0) + 0.05 * exp(-off * 0.9);
          color += vec3(1.0, 0.50, 0.18) * beacon * (0.35 + 0.65 * uGlow) * smoothstep(110.0, 330.0, away) * step(0.0, dot(dir, there));
          gl_FragColor = vec4(color, 1.0);
        }`.replaceAll("ISLAND_FRONT", (ISLAND.z + 4).toFixed(1)),
    });
    const screen = new Mesh(new PlaneGeometry(2, 2), horizon);
    screen.frustumCulled = false;
    screen.renderOrder = -1000;
    rig.world.add(screen);
    materials.push(horizon);
    geometries.push(screen.geometry);

    const surface = (color: number): ShaderMaterial => {
      const material = new ShaderMaterial({
        side: DoubleSide,
        uniforms: { uColor: { value: new Color(color) }, uGlow: glow, uNoise: NOISE_MAP },
        vertexShader: /* glsl */ `
          varying vec3 vPlace;
          varying float vAway;
          uniform mat4 uPlace;
          void main() {
            vPlace = (uPlace * vec4(position, 1.0)).xyz;
            vec4 view = modelViewMatrix * vec4(position, 1.0);
            vAway = length(view.xyz);
            gl_Position = projectionMatrix * view;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uGlow;
          varying vec3 vPlace;
          varying float vAway;
          ${noise(3)}
          void main() {
            if (vPlace.y < ${SEA_Y.toFixed(2)}) discard;
            vec3 across = dFdx(vPlace), down = dFdy(vPlace);
            vec3 normal = normalize(cross(across, down));
            if (normal.z < 0.0) normal = -normal;
            float grain = 0.55 + 0.9 * fbm(vPlace * 2.6);
            vec3 light = vec3(0.045, 0.060, 0.115) * (0.45 + 0.55 * normal.y);
            light += vec3(0.42, 0.15, 0.06) * pow(1.0 - abs(normal.z), 2.0) * (0.4 + 0.6 * step(0.0, -normal.x)) * 0.6;
            vec3 to = ${vec(LIGHT_AT.clone().add(new Vector3(0, 0, 1.2)))} - vPlace;
            float near = length(to);
            light += vec3(1.0, 0.46, 0.15) * (0.4 + 0.6 * uGlow) * 1.7 * max(dot(normal, to / near) * 0.7 + 0.3, 0.0) / (1.0 + near * near * 0.55);
            vec3 color = uColor * light * grain;
            color = mix(color, vec3(0.005, 0.007, 0.016), 1.0 - exp(-vAway * 0.0012));
            gl_FragColor = vec4(color, 1.0);
          }`,
      });
      material.uniforms.uPlace = { value: null };
      materials.push(material);
      return material;
    };
    const place = (geometry: BufferGeometry, material: ShaderMaterial, x: number, y: number, z: number, turn = 0): Mesh => {
      // One material each, so each knows where it stands whatever the camera is doing.
      const own = material.clone();
      own.uniforms.uGlow = glow;
      own.uniforms.uNoise = NOISE_MAP;
      const mesh = new Mesh(geometry, own);
      mesh.position.set(x, y, z);
      mesh.rotation.y = turn;
      mesh.updateMatrix();
      own.uniforms.uPlace = { value: mesh.matrix };
      materials.push(own);
      if (!geometries.includes(geometry)) geometries.push(geometry);
      rig.world.add(mesh);
      return mesh;
    };

    const rock = surface(0x8a7f70);
    const leaf = surface(0x6d8266);
    const wall = surface(0xb9a58c);

    const ground = new PlaneGeometry(ISLAND.width * 2.1, ISLAND.depth * 2.1, 110, 70).rotateX(-Math.PI / 2);
    const at = ground.getAttribute("position");
    for (let i = 0; i < at.count; i++) at.setY(i, land(at.getX(i), at.getZ(i)));
    place(ground, rock, ISLAND.x, SEA_Y, ISLAND.z);

    // The house, with one window lit.
    const hut = { x: LIGHT_AT.x, z: LIGHT_AT.z - 1.02 };
    place(new BoxGeometry(2.7, 2.2, 2), wall, hut.x + 0.35, LIGHT_AT.y - 0.25, hut.z);
    place(new ConeGeometry(2.15, 1.15, 4, 1).rotateY(Math.PI / 4), rock, hut.x + 0.35, LIGHT_AT.y + 1.4, hut.z);
    const pane = new ShaderMaterial({
      uniforms: { uGlow: glow },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform float uGlow;
        varying vec2 vUv;
        void main() {
          vec2 bar = abs(vUv - 0.5);
          float frame = step(0.035, bar.x) * step(0.04, bar.y);
          gl_FragColor = vec4(vec3(1.0, 0.52, 0.19) * (0.12 + frame * (1.1 + 1.5 * uGlow) * (0.75 + 0.5 * vUv.y)), 1.0);
        }`,
    });
    materials.push(pane);
    const window = new Mesh(new PlaneGeometry(0.62, 0.78), pane);
    window.position.set(LIGHT_AT.x, LIGHT_AT.y, LIGHT_AT.z);
    geometries.push(window.geometry);
    rig.world.add(window);

    // Palms: a leaning trunk and drooping fronds.
    const palm = (tall: number, lean: number): BufferGeometry => {
      const points: number[] = [];
      const quad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3): void => {
        for (const p of [a, b, c, a, c, d]) points.push(p.x, p.y, p.z);
      };
      const spine = (k: number): Vector3 => new Vector3(lean * k * k, tall * k, 0);
      for (let i = 0; i < 7; i++) {
        const [a, b] = [spine(i / 7), spine((i + 1) / 7)];
        const [wa, wb] = [0.13 - 0.008 * i, 0.12 - 0.008 * i];
        quad(a.clone().setX(a.x - wa), a.clone().setX(a.x + wa), b.clone().setX(b.x + wb), b.clone().setX(b.x - wb));
      }
      const top = spine(1);
      for (let f = 0; f < 11; f++) {
        const turn = (f / 11) * Math.PI * 2 + 0.3;
        const long = tall * (0.36 + 0.09 * Math.sin(f * 4.7));
        const out = new Vector3(Math.cos(turn), 0, Math.sin(turn) * 0.8);
        const side = new Vector3(-out.z, 0, out.x);
        const along = (k: number): Vector3 => top.clone().addScaledVector(out, long * k).add(new Vector3(0, long * (0.55 * k - 1.05 * k * k), 0));
        for (let i = 0; i < 5; i++) {
          const [k0, k1] = [i / 5, (i + 1) / 5];
          const width = (k: number): number => 0.24 * Math.sin(Math.min(k * 1.05 + 0.12, 1) * Math.PI) * (long / 1.6);
          for (const s of [-1, 1]) {
            const edge = (k: number): Vector3 => along(k).addScaledVector(side, s * width(k)).add(new Vector3(0, -width(k) * 0.9, 0));
            quad(along(k0), along(k1), edge(k1), edge(k0));
          }
        }
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
      return geometry;
    };
    const palms: Array<[number, number, number, number, number]> = [
      [-2.6, 1.2, 4.9, 1.2, 0.2], [-1.2, -1, 4.1, -0.6, 1.1], [7.6, 1, 4.4, 1.3, 0.1], [9.2, -0.5, 3.4, 1.2, 0.4], [-9.4, 1.5, 3.1, -1.1, 0.3],
    ];
    for (const [x, z, tall, lean, turn] of palms) place(palm(tall, lean), leaf, ISLAND.x + x, SEA_Y + land(x, z) - 0.15, ISLAND.z + z, turn);
  };

  let way = 0;
  let shake = { x: 0, y: 0 };
  return {
    root: rig.root,

    init(context) {
      ctx = context;
      build(context);
      context.setBloom(spaceBloomProfile);
      context.scene.add(rig.root);
    },
    arrive(to, by) {
      way = to;
      shake = by;
    },
    update(dt) {
      clock.value += dt;
      glow.value = blink(clock.value);
      if (ctx) rig.place(way, ctx.camera, shake);
    },
    sleep(asleep) {
      rig.root.visible = !asleep;
    },
    resize(size) {
      const screen = physicalScreenCm(size);
      rig.fit(Math.max(screen.width, screen.height * 0.6) / DESIGN_WIDTH_CM);
    },
    dispose() {
      rig.root.removeFromParent();
      for (const item of [...geometries, ...materials]) item.dispose();
      ctx = null;
    },
  };
};
