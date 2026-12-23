import {
  HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, ShaderMaterial, Vector4, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from "three";
import { clamp } from "../shared/math";
import { LAND_MAP } from "./island-land";

/**
 * Water that answers to touch. A square of the bay is worked out as real
 * ripples, which spread, cross each other and die at the shore. Alongside them
 * goes the light of the tiny creatures that glow when the sea is disturbed.
 */

/** How many points the water is worked out at, however much of it is in view. */
const POINTS = 108000;
const STEP_SECONDS = 1 / 60;
const MOST_STEPS = 3;
/** Ripples are gone by now, so the work stops until the next touch. */
const SETTLE_SECONDS = 9;
const FADE_SECONDS = 2;
const TOUCHES = 4;

export interface Touch {
  /** From here to there, across the water. */
  x0: number; z0: number; x1: number; z1: number;
  reach: number;
  push: number;
  /** How much light it wakes. */
  light: number;
}

export const createStir = (land: Texture, software: boolean) => {
  const makeTarget = (): WebGLRenderTarget => new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  let [now, next] = [makeTarget(), makeTarget()];
  /** What the sea needs to know: the ripples, where they lie, and how much they count for. */
  const uniforms = {
    uPool: { value: now.texture },
    /** Its corner, then its size. */
    uPoolAt: { value: new Vector4(-20, -32, 40, 40) },
    uStirred: { value: 0 },
  };
  const paths = Array.from({ length: TOUCHES }, () => new Vector4());
  const strengths = Array.from({ length: TOUCHES }, () => new Vector4());
  const material = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { uWas: { value: now.texture }, uLand: { value: land }, uPoolAt: uniforms.uPoolAt, uPaths: { value: paths }, uStrengths: { value: strengths } },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uWas, uLand;
      uniform vec4 uPoolAt, uPaths[${TOUCHES}], uStrengths[${TOUCHES}];
      varying vec2 vAt;
      void main() {
        vec2 dot1 = 1.0 / vec2(textureSize(uWas, 0));
        vec4 was = texture2D(uWas, vAt);
        vec4 beside = texture2D(uWas, vAt + vec2(dot1.x, 0.0)) + texture2D(uWas, vAt - vec2(dot1.x, 0.0))
          + texture2D(uWas, vAt + vec2(0.0, dot1.y)) + texture2D(uWas, vAt - vec2(0.0, dot1.y));
        vec4 across = texture2D(uWas, vAt + dot1) + texture2D(uWas, vAt - dot1)
          + texture2D(uWas, vAt + vec2(dot1.x, -dot1.y)) + texture2D(uWas, vAt - vec2(dot1.x, -dot1.y));
        vec4 around = beside / 6.0 + across / 12.0;
        // Height, how fast it is changing, and light.
        float speed = was.g + (around.r - was.r) * 1.15;
        // The smallest ripples die first.
        speed = mix(speed, around.g, 0.045) * 0.9925;
        float height = (was.r + speed) * 0.9985;
        float light = mix(was.b, around.b, 0.10) * 0.981;

        vec2 p = uPoolAt.xy + vAt * uPoolAt.zw;
        for (int i = 0; i < ${TOUCHES}; i++) {
          vec4 path = uPaths[i], how = uStrengths[i];
          if (how.x <= 0.0) continue;
          vec2 along = path.zw - path.xy, off = p - path.xy;
          off -= along * clamp(dot(off, along) / max(dot(along, along), 1e-5), 0.0, 1.0);
          float d = dot(off, off) / (how.x * how.x);
          // Pressed down in the middle, and what it pushes aside stands up around it.
          speed -= how.y * (1.0 - d) * exp(-d);
          light += how.z * exp(-d * 0.9);
        }
        light = min(light + min(max(abs(speed) - 0.045, 0.0) * 0.16, 0.03), 1.6);

        float ground = texture2D(uLand, (p - vec2(${LAND_MAP.x.toFixed(1)}, ${LAND_MAP.z.toFixed(1)})) / vec2(${LAND_MAP.width.toFixed(1)}, ${LAND_MAP.depth.toFixed(1)})).r;
        vec2 inside = min(vAt, 1.0 - vAt) / dot1;
        float free = smoothstep(0.02, -0.10, ground) * mix(0.86, 1.0, smoothstep(0.0, 14.0, min(inside.x, inside.y)));
        gl_FragColor = vec4(clamp(vec2(height, speed) * free, -2.0, 2.0), light * smoothstep(0.02, -0.02, ground), 1.0);
      }`,
  });
  const sheet = new Mesh(new PlaneGeometry(2, 2), material);
  sheet.frustumCulled = false;
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let waiting: Touch[] = [];
  let calm = Infinity;
  let owed = 0;
  let clean = false;
  /** The water in front of you when you arrive. Touch anywhere else and the square moves there. */
  const home = new Vector4();
  /** How much bigger than usual the ripples are, out there. */
  let grown = 1;

  let moved = false;
  const covers = (x: number, z: number): boolean => {
    const { x: left, y: far, z: width, w: depth } = uniforms.uPoolAt.value;
    return x > left && x < left + width && z > far && z < far + depth;
  };

  const wipe = (renderer: WebGLRenderer): void => {
    for (const target of [now, next]) {
      renderer.setRenderTarget(target);
      renderer.clear();
    }
    clean = true;
  };

  return {
    uniforms,
    /** For getting ready ahead of time. */
    sheet,
    get busy(): boolean {
      return calm < SETTLE_SECONDS;
    },
    /** On a tall screen the sea comes much nearer than it does on a wide one. Half the width in view, then its near edge. */
    fit(half: number, near: number): void {
      const [wide, back] = [clamp(half * 1.35 + 3, 14, 20), near > 25 ? -20 : -32];
      const [width, depth] = [wide * 2, Math.max(near + 10, 10) - back];
      home.set(-wide, back, width, depth);
      uniforms.uPoolAt.value.copy(home);
      grown = 1;
      const grain = Math.sqrt((width * depth) / POINTS) * (software ? 2 : 1);
      const [w, h] = [Math.round(width / grain), Math.round(depth / grain)];
      if (now.width === w && now.height === h) return;
      now.setSize(w, h);
      next.setSize(w, h);
      clean = false;
      calm = Infinity;
    },
    covers,
    /**
     * Makes sure the water at a place can ripple, seen from so far away. Far off
     * the ripples have to be bigger to be seen. Says how much bigger.
     */
    reachTo(x: number, z: number, far: number): number {
      const size = clamp(far / 75, 0.5, 5);
      if (covers(x, z) && size / grown < 1.7 && grown / size < 1.7) return grown;
      const atHome = size > 0.6 && size < 1.7 && x > home.x + 2 && x < home.x + home.z - 2 && z > home.y + 2 && z < home.y + home.w - 2;
      grown = atHome ? 1 : size;
      if (atHome) uniforms.uPoolAt.value.copy(home);
      else uniforms.uPoolAt.value.set(x - (home.z * grown) / 2, z - (home.w * grown) / 2, home.z * grown, home.w * grown);
      moved = true;
      return grown;
    },
    add(touch: Touch): void {
      if (!covers(touch.x1, touch.z1)) return;
      // Not the light: a drifting hull goes on without waking everything for ever.
      if (touch.push > 0.002) calm = 0;
      waiting.push(touch);
      if (waiting.length > TOUCHES) waiting.shift();
    },
    update(dt: number, renderer: WebGLRenderer): void {
      calm += dt;
      if (calm > SETTLE_SECONDS) {
        waiting = [];
        uniforms.uStirred.value = 0;
        if (clean) return;
      }
      const before = renderer.getRenderTarget();
      if (moved) wipe(renderer);
      moved = false;
      if (calm > SETTLE_SECONDS) {
        wipe(renderer);
        renderer.setRenderTarget(before);
        return;
      }
      uniforms.uStirred.value = Math.min(1, (SETTLE_SECONDS - calm) / FADE_SECONDS);
      owed = Math.min(owed + dt, MOST_STEPS * STEP_SECONDS);
      const oldClear = renderer.autoClear;
      renderer.autoClear = false;
      while (owed >= STEP_SECONDS * 0.5) {
        owed -= STEP_SECONDS;
        for (let i = 0; i < TOUCHES; i++) {
          const touch = waiting[i];
          strengths[i]!.set(touch?.reach ?? 0, touch?.push ?? 0, touch?.light ?? 0, 0);
          if (touch) paths[i]!.set(touch.x0, touch.z0, touch.x1, touch.z1);
        }
        waiting = [];
        material.uniforms.uWas!.value = now.texture;
        renderer.setRenderTarget(next);
        renderer.render(sheet, flat);
        [now, next] = [next, now];
        clean = false;
      }
      renderer.autoClear = oldClear;
      renderer.setRenderTarget(before);
      uniforms.uPool.value = now.texture;
    },
    dispose(): void {
      now.dispose();
      next.dispose();
      material.dispose();
      sheet.geometry.dispose();
    },
  };
};
export type Stir = ReturnType<typeof createStir>;
