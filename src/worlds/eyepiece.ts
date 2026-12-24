import { type PerspectiveCamera, ShaderMaterial, Vector2, Vector3, Vector4 } from "three";
import { DEFAULT_HEAD_Z_CM } from "../shared/constants";
import { drawn } from "../shared/drawn";
import { clamp, lerp, smooth } from "../shared/math";
import type { FrameState } from "../shared/types";
import type { Gestures } from "./gestures";
import { createPassage } from "./passage";
import { createPush } from "./push";

/** From the eyepiece until you are out there. */
const OPEN_SECONDS = 3;
const LIGHT_SECONDS = 1.1;
/** Until the daylight or the cloud has gone from in front of it, and how much sooner if you are waiting to go. */
export const CLEAR_SECONDS = 3.2;
const HURRY = 2.5;
const SHUT_SECONDS = 0.45;
/** How far off Saturn looks through it, in cm. */
const FAR_OFF = 210;
/** Lengths across the glass are in halves of its height, so the top is at 1. */
const CIRCLE = 0.56;
/** On an upright screen, this much of its width. */
const CIRCLE_ACROSS = 0.72;
/** How much of the circle the rings reach across, and the most of its real size Saturn may be before you go through. */
const FILLS = 0.8;
const BIGGEST = 0.92;
/** Where Saturn hangs in space, and how far its rings reach, before space is made to fit the screen. */
const SATURN = { x: -1.2, y: 0.6, z: -26, rings: 10.5 };
const BLUR = 0.034;
/** How far Saturn moves in the circle for each cm of your head, and for each arrow key. */
const PER_CM = 0.034;
const PER_KEY = 0.11;
const IN_NEEDED = Math.log(1.3);
const OUT_NEEDED = Math.log(1.45);
const TURN_NEEDED = Math.log(1.25);

/** What is between the telescope and Saturn just now. */
export interface Air {
  colour: Vector3;
  day: number;
  rain: number;
}

const createGlass = () => {
  const uniforms = {
    tScene: { value: null }, uAspect: { value: 1 },
    uMiddle: { value: new Vector2() }, uRadius: { value: CIRCLE },
    /** How far the light is spread, how much of it there is, and how much of a tube is round it. */
    uBlur: { value: 0 }, uLight: { value: 0 }, uTube: { value: 1 },
    /** What is in the way: its colour, how much of it is left, how much of that is cloud, and how far it has drifted. */
    uSky: { value: new Vector3() }, uVeil: { value: 0 }, uCloud: { value: 0 }, uDrift: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform float uAspect, uRadius, uBlur, uLight, uTube;
      uniform vec2 uMiddle;
      uniform vec3 uSky;
      uniform float uVeil, uCloud, uDrift;
      varying vec2 vUv;
      void main() {
        vec2 at = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0) - uMiddle;
        float out_ = length(at) / uRadius;
        // Most of the screen, at first. It costs nothing.
        if (out_ >= 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        vec3 seen = texture2D(tScene, vUv).rgb;
        if (uBlur > 0.0008) {
          // A dozen looks round about, each covering the same share of the spread. Turned differently at each pixel, or bright stars would show as twelve.
          float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          for (int i = 0; i < 11; i++) {
            float far = sqrt((float(i) + 1.0) / 11.0), way = turn + float(i) * 2.3999632;
            seen += min(texture2D(tScene, vUv + vec2(cos(way) / uAspect, sin(way)) * far * uBlur * 0.5).rgb, vec3(4.0));
          }
          seen /= 12.0;
        }
        if (uVeil > 0.001) {
          // Cloud parts from the middle. Daylight only drains away.
          vec2 p = at * 3.0 + vec2(uDrift, uDrift * 0.3);
          float puff = 0.5 + 0.25 * sin(p.x * 1.7 + 1.3 * sin(p.y * 1.9 + uDrift)) + 0.25 * sin(p.y * 2.3 + 1.6 * sin(p.x * 1.3 - uDrift * 0.7));
          float gap = smoothstep(0.0, 0.7, uVeil * 1.9 - 0.9 + 0.75 * out_ * uVeil + 0.5 * (puff - 0.5));
          seen = mix(seen, uSky * mix(1.0, 0.55 + 0.75 * puff, uCloud), mix(uVeil, gap * smoothstep(0.0, 0.15, uVeil), uCloud));
        }
        // Dimmer towards the edge, where the tube gets in the way.
        float edge = smoothstep(1.0, 0.975, out_) * mix(1.0, 1.0 - 0.6 * out_ * out_ * out_, uTube);
        gl_FragColor = vec4(seen * edge * uLight, 1.0);
      }`,
  });
  return { material, uniforms };
};

/**
 * Looking at Saturn through the telescope, and on through it into space. Saturn finds
 * the middle and sharpens by itself; your head, hand or keys only help it along, so
 * there is no way to get it wrong. Your head only ever aims: going through takes a press or a push.
 */
export const createEyepiece = () => {
  const { material, uniforms } = createGlass();
  let passage = createPassage(OPEN_SECONDS, 0.5);
  const [into, out] = [createPush(IN_NEEDED), createPush(OUT_NEEDED)];
  /** The part of the screen with anything on it, from 0 to 1: left, bottom, width, height. */
  const part = new Vector4(0, 0, 1, 1);
  let state: "off" | "looking" | "leaving" = "off";
  let time = 0;
  let light = 0;
  let steady = 0;
  /** How far the sky has cleared. */
  let clear = 1;
  let thick = 0;
  let asked = false;
  let turnPull = 0;
  /** Where Saturn is from the middle, and where it is still being pushed. */
  const at = { x: 0, y: 0 };
  const pushed = { x: 0, y: 0 };
  let eye: { x: number; y: number } | null = null;

  const move = (x: number, y: number, radius: number): void => {
    // Towards the middle it goes as you do. Away from it, only half-heartedly.
    const helps = x * at.x + y * at.y < 0;
    at.x += x * (helps ? 1 : 0.4);
    at.y += y * (helps ? 1 : 0.4);
    const far = Math.hypot(at.x, at.y) / (0.8 * radius);
    if (far > 1) {
      at.x /= far;
      at.y /= far;
    }
  };

  return {
    material,
    part,
    get on(): boolean {
      return state !== "off";
    },
    /** Nothing but Saturn hanging still, so it needn't be drawn as often. */
    get resting(): boolean {
      return state === "looking" && light === 1 && clear === 1 && steady > 0.97 && !passage.travelling;
    },
    /** For space: how far off everything is, and how brightly it shines. */
    get away(): number {
      const { way, fades } = passage;
      return FAR_OFF * (fades ? (way < 0.5 ? 1 : 0) : Math.pow(1 - smooth(0, 1, way), 2));
    },
    get glow(): number {
      return lerp(0.35, 1, Math.max(steady, passage.way));
    },

    /** Put your eye to it, in the dark. By day the sky is in the way for a moment, and in the rain a cloud. */
    look({ colour, day, rain }: Air): void {
      uniforms.uSky.value.copy(colour);
      uniforms.uCloud.value = rain > 0.05 ? 1 : 0;
      clear = Math.max(day, rain) > 0.05 ? 0 : 1;
      thick = rain > 0.05 ? 1 : smooth(0.05, 0.5, day);
      passage.dispose();
      passage = createPassage(OPEN_SECONDS, 0.5);
      const turn = Math.random() * Math.PI * 2;
      at.x = Math.cos(turn) * CIRCLE;
      at.y = Math.sin(turn) * CIRCLE * 0.8;
      pushed.x = pushed.y = 0;
      state = "looking";
      light = steady = turnPull = 0;
      asked = false;
      eye = null;
      into.reset();
      out.reset();
    },

    /** Says when you have gone through, or taken your eye away. After the camera is placed, and before the picture. */
    update(dt: number, camera: PerspectiveCamera, size: number, { commands = [] }: FrameState, { hand, holding, zoom }: Gestures): "through" | "left" | null {
      if (state === "off") return null;
      time += dt;
      const aspect = drawn.width / Math.max(drawn.height, 1);
      const circle = Math.min(CIRCLE, CIRCLE_ACROSS * aspect);
      const opening = passage.way > 0 || passage.travelling;

      let back = false;
      for (const command of commands) {
        if (command.type === "back") back = true;
        else if (command.type === "enter" || command.type === "visit") asked = true;
        else if (command.type === "zoom") {
          const by = Math.log(command.by);
          if (opening) turnPull += by;
          else if (by > 0) into.nudge(by);
          else out.nudge(-by);
        } else if (command.type === "hop") {
          // The sky goes the way you point.
          pushed.x += command.x * PER_KEY * (command.again ? 0.3 : 1);
          pushed.y += command.y * PER_KEY * (command.again ? 0.3 : 1);
        }
      }
      if (zoom !== null) {
        const by = Math.log(zoom);
        if (opening) turnPull = by;
        else if (by > 0) into.hold(by);
        else out.hold(-by);
      } else turnPull *= Math.exp(-dt / 0.35);
      if (into.update(dt) === 1) asked = true;
      if (out.update(dt) === 1) back = true;
      if (opening) {
        if (back || turnPull < -TURN_NEEDED) passage.go(-1);
        else if (asked || turnPull > TURN_NEEDED) passage.go(1);
        asked = false;
      } else if (back) state = "leaving";

      // ── Finding it ──
      const { x: headX, y: headY } = camera.position;
      eye ??= { x: headX, y: headY };
      const ease = 1 - Math.exp(-dt / 0.1);
      let [dx, dy] = [(headX - eye.x) * PER_CM + pushed.x * ease, (headY - eye.y) * PER_CM + pushed.y * ease];
      pushed.x -= pushed.x * ease;
      pushed.y -= pushed.y * ease;
      eye = { x: headX, y: headY };
      if (holding && hand) {
        dx += hand.stepX * aspect;
        dy += hand.stepY;
      }
      if (!opening) move(dx, dy, circle);
      const near = 1 - smooth(0.12, 0.6, Math.hypot(at.x, at.y) / circle);
      const settling = Math.exp(-dt * (asked || opening ? 4.5 : lerp(0.45, 1.1, steady)));
      at.x *= settling;
      at.y *= settling;
      const rush = dt > 0 ? Math.min(Math.hypot(dx, dy) / dt, 1) : 0;
      const gaining = asked || opening ? 1.6 : 0.1 + 0.32 * near - 0.45 * rush;
      steady = clamp(steady + gaining * lerp(0.3, 1, clear) * dt, Math.min(steady, 0.25), 1);
      if (light > 0.6) clear = Math.min(clear + (dt / CLEAR_SECONDS) * (asked ? HURRY : 1), 1);
      light = clamp(light + (state === "leaving" ? -dt / SHUT_SECONDS : dt / LIGHT_SECONDS), 0, 1);
      if (state === "leaving" && light === 0) {
        state = "off";
        return "left";
      }
      if (asked && !opening && steady > 0.9 && light === 1 && clear === 1) {
        passage.go(1);
        asked = false;
      }
      passage.update(dt);
      const { way, fades } = passage;
      passage.cover(passage.fade);

      // ── Showing it ──
      const open = fades ? (way < 0.5 ? 0 : 1) : way;
      // Your hand on the tube, calmer as you settle.
      const shaky = fades ? 0 : (1 - open) * lerp(1, 0.16, steady);
      const trembleX = shaky * (0.012 * Math.sin(time * 9.7) + 0.009 * Math.sin(time * 15.1 + 1) + 0.045 * Math.sin(time * 1.3));
      const trembleY = shaky * (0.012 * Math.sin(time * 11.3 + 2) + 0.008 * Math.sin(time * 17.9) + 0.040 * Math.sin(time * 1.7 + 1));
      const whole = Math.hypot(aspect, 1) * 1.05;
      const radius = lerp(circle, whole, Math.pow(smooth(0, 0.92, open), 1.6));
      uniforms.uAspect.value = aspect;
      uniforms.uRadius.value = radius;
      uniforms.uMiddle.value.set(trembleX * 0.25, trembleY * 0.25);
      uniforms.uBlur.value = BLUR * Math.pow(1 - steady, 1.4) * (1 - open);
      uniforms.uVeil.value = thick * (1 - smooth(0, 1, clear));
      uniforms.uDrift.value = time * 0.35;
      uniforms.uLight.value = smooth(0, 1, light);
      uniforms.uTube.value = 1 - smooth(0.2, 0.9, open);

      const [left, bottom] = [Math.max(0.5 - radius / aspect / 2 - 0.02, 0), Math.max(0.5 - radius / 2 - 0.02, 0)];
      part.set(left, bottom, 1 - 2 * left, 1 - 2 * bottom);

      // With one eye to a tube there is no window to look round, until it opens.
      const loose = smooth(0.25, 1, open);
      const m = camera.projectionMatrix.elements;
      const far = camera.position.z - SATURN.z * size;
      const own = (DEFAULT_HEAD_Z_CM - SATURN.z) / (DEFAULT_HEAD_Z_CM - SATURN.z + this.away);
      const [saturnX, saturnY] = [SATURN.x * own * size, SATURN.y * own * size];
      // Where it would be through a plain window, and where it is in the glass.
      const plainX = (m[0]! * (saturnX - headX)) / far - m[8]!;
      const plainY = (m[5]! * (saturnY - headY)) / far - m[9]!;
      const x = lerp((at.x + trembleX) / aspect, plainX, loose);
      const y = lerp(at.y + trembleY, plainY, loose);
      // Being so far off makes it small and flat; the glass makes it big again.
      const inGlass = Math.min((FILLS * circle * far) / (SATURN.rings * size * m[5]!), BIGGEST);
      const bigger = lerp(inGlass, 1, smooth(0, 1, open)) / own;
      m[0]! *= bigger;
      m[5]! *= bigger;
      camera.position.x *= loose;
      camera.position.y *= loose;
      m[8] = (m[0]! * (saturnX - camera.position.x)) / far - x;
      m[9] = (m[5]! * (saturnY - camera.position.y)) / far - y;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      if (way < 1 || passage.travelling) return null;
      state = "off";
      return "through";
    },

    dispose(): void {
      passage.dispose();
      material.dispose();
    },
  };
};
export type Eyepiece = ReturnType<typeof createEyepiece>;
