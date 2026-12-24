import { Mesh, ShaderMaterial, Vector3 } from "three";
import { jupiter } from "../shared/jupiter";
import { smooth } from "../shared/math";
import { addJupiter } from "./jupiter";
import { OCTOPUS_AT, type Octopus } from "./octopus";
import { createStock } from "./room-set";
import { floorAt } from "./sea-land";
import { WATER, WET, type Uniforms } from "./sea-look";

/** What the octopus found, and is very proud of. */

const R = 1.0;
/** Beside it on the rock, on the side you can see. */
const REST = new Vector3(OCTOPUS_AT.x - 2.5, 0, OCTOPUS_AT.z + 1.5);
REST.y = floorAt(REST.x, REST.z) + R + 0.1;
/** Ask twice within this long and it is yours. */
const SHOWS_FOR = 8;
const TAKING = 1.2;

export const createSeaJupiter = (shared: Uniforms) => {
  const stock = createStock();
  addJupiter(stock, R);
  const lit = { value: 0 };
  const paint = new ShaderMaterial({
    vertexShader: /* glsl */ `
      uniform mat4 uPlace;
      attribute vec4 tint;
      varying vec3 vAt, vFacing, vTint;
      varying float vWet;
      ${WET}
      void main() {
        vTint = tint.rgb;
        vAt = (uPlace * vec4(position, 1.0)).xyz;
        vFacing = mat3(uPlace) * normal;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWet = wetTo(vAt, world);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uEye;
      uniform float uLit;
      varying vec3 vAt, vFacing, vTint;
      varying float vWet;
      ${WATER}
      void main() {
        vec3 look = normalize(vAt - uEye);
        vec3 n = unit(vFacing);
        vec3 light = mix(uMid, uHigh, 0.5 + 0.5 * n.y) * 1.5 + uBeam * max(dot(n, uSunIn), 0.0) * (0.30 + 0.9 * net(vAt)) + 0.05;
        // Bright paint: it looks warm even with all that blue over it, and shines once it is dark.
        light = light * vec3(1.25, 0.92, 0.72) + vec3(0.30, 0.17, 0.07) * (0.5 + 0.5 * n.y);
        light += vec3(0.42, 0.34, 0.26) * uLit * (0.6 + 0.4 * max(-dot(n, look), 0.0));
        gl_FragColor = vec4(seen(vTint * light, look, vWet), 1.0);
      }`,
  });
  const mesh = new Mesh(stock.finish(), paint);
  paint.uniforms = { ...shared, uLit: lit, uPlace: { value: mesh.matrix } };
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.position.copy(REST);
  const kept = { at: mesh.position, r: R };
  const [want, from, to] = [new Vector3(), new Vector3(), new Vector3()];
  let time = 0;
  let shows = 0;
  /** Seconds since you took it. */
  let taken = -1;

  return {
    mesh,
    /** What it has its arm round, if it still has it. */
    get kept(): typeof kept | null {
      return jupiter() === "sea" ? kept : null;
    },
    meets(eye: Vector3, toward: Vector3): boolean {
      if (jupiter() !== "sea") return false;
      to.copy(mesh.position).sub(eye);
      const along = to.dot(toward);
      return to.lengthSq() - along * along < (R * 1.7) ** 2;
    },
    /** True when it lets you have it. */
    ask(): boolean {
      if (shows > 0 && shows < SHOWS_FOR - 0.6) {
        taken = 0;
        shows = 0;
        from.copy(mesh.position);
        return true;
      }
      if (shows <= 0) shows = SHOWS_FOR;
      return false;
    },
    /** `pocket` is where it goes when it is yours: just out of sight, below. */
    update(dt: number, { at, awake, afraid }: Octopus, pocket: Vector3, night: number): void {
      time += dt;
      mesh.visible = jupiter() === "sea" || taken >= 0;
      if (!mesh.visible) return;
      lit.value = night;
      if (taken >= 0) {
        taken += dt;
        const k = smooth(0, 1, taken / TAKING);
        mesh.position.lerpVectors(from, pocket, k);
        mesh.position.y += 2.2 * Math.sin(k * Math.PI);
        if (taken > TAKING) taken = -1;
      } else {
        shows = Math.max(shows - dt, 0);
        const held = shows > 0 ? 1 : 0;
        // It lifts it with itself, holds it out to you when asked, and hugs it when frightened.
        want.copy(at).add(to.set(-2.05 - 0.45 * held, 0.7 + 0.9 * held, 1.2 + 1.3 * held));
        want.lerp(REST, 1 - Math.max(smooth(0.1, 0.7, awake), held)).lerp(to.copy(at).add(from.set(-1.0, 0.1, 0.9)), 0.7 * afraid);
        want.y = Math.max(want.y + 0.12 * held * Math.sin(time * 5), floorAt(want.x, want.z) + R);
        want.z = Math.min(want.z, -R - 0.5);
        mesh.position.lerp(want, 1 - Math.exp(-dt / 0.28));
      }
      mesh.rotation.set(0.12, 0.35 * Math.sin(time * 0.5) + taken, -0.18 + 0.08 * Math.sin(time * 0.8));
      mesh.updateMatrix();
    },
    dispose(): void {
      mesh.geometry.dispose();
      paint.dispose();
    },
  };
};
