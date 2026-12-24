import { AdditiveBlending, Group, type Material, Mesh, PlaneGeometry, type Scene, ShaderMaterial, Vector3 } from "three";
import { clamp, smooth } from "../shared/math";
import { addTelescope, createStock, SCOPE, scopeAt, tripod } from "./room-set";

/** How it comes to rest again after a push. */
const SPRING = 9;
const DRAG = 2.1;
/** Out of the window and up, across and in height, before anyone pushes it. */
const AIM = { turn: Math.atan2(4, 11.5), tilt: 0.33 };
/** Until you have touched it, light catches the glass this often. */
const GLINT_SECONDS = 1.1;
const GLINT_EVERY = 7;

/** His telescope by the window: a push sends it round, and it comes back to where Saturn is. */
export const createTelescope = (things: Material) => {
  const root = new Group();
  const [legs, barrel] = [createStock(), createStock()];
  tripod(legs);
  addTelescope(barrel);
  const stand = new Mesh(legs.finish(), things);
  const tube = new Mesh(barrel.finish(), things);
  tube.position.y = SCOPE.high;
  tube.rotation.order = "YXZ";
  root.add(stand, tube);
  for (const mesh of [stand, tube]) {
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
  }
  const shine = { value: 0 };
  const glint = new Mesh(new PlaneGeometry(5, 5), new ShaderMaterial({
    uniforms: { uShine: shine }, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    vertexShader: "varying vec2 vAt; void main() { vAt = position.xy / 2.5; gl_Position = projectionMatrix * (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0) + vec4(position.xy, 0.0, 0.0)); }",
    fragmentShader: /* glsl */ `
      uniform float uShine;
      varying vec2 vAt;
      void main() {
        // Four points, turning a little as it comes and goes.
        float c = cos(uShine * 0.5), s = sin(uShine * 0.5);
        vec2 p = abs(mat2(c, -s, s, c) * vAt);
        float star = 0.010 / (p.x * p.y * 18.0 + dot(p, p) * 2.0 + 0.006);
        gl_FragColor = vec4(vec3(1.0, 0.93, 0.78) * star * uShine * smoothstep(1.0, 0.3, length(vAt)), 1.0);
      }`,
  }));
  glint.frustumCulled = false;
  glint.renderOrder = 10;
  glint.visible = false;
  const push = { turn: 0, tilt: 0, vTurn: 0, vTilt: 0 };
  const eye = new Vector3();
  const middle = new Vector3();
  const [a, b] = [new Vector3(), new Vector3()];
  let next = 4;
  let shone = -1;
  /** How near counts as touching it. */
  let reach = 2;

  const settle = (): void => {
    tube.rotation.set(AIM.tilt + push.tilt, AIM.turn + push.turn, 0);
    root.updateMatrixWorld(true);
    tube.localToWorld(eye.set(0, 0, SCOPE.back));
    tube.getWorldPosition(middle);
    glint.position.copy(eye);
  };

  return {
    /** Where you put your eye, and the middle of it. */
    eye, middle,
    /** You have had a hand on it, this visit. */
    tried: false,
    addTo(casts: Scene, others: Group): void {
      casts.add(root);
      others.add(glint);
      settle();
    },
    /** Nearer the middle on a narrow screen, where it is small under a finger. */
    layOut(narrow: boolean): void {
      reach = narrow ? 3.8 : 2;
      root.position.set(scopeAt.x, 0, scopeAt.z);
      settle();
    },
    /** Light catches the glass. */
    gleam(): void {
      shone = 0;
    },
    swing(turn: number, tilt: number): void {
      push.vTurn += turn;
      push.vTilt += tilt;
    },
    find(from: Vector3, way: Vector3): { at: Vector3; far: number } | null {
      // Anywhere along the tube, or its stand down to about the knee.
      let best: { at: Vector3; far: number } | null = null;
      const near = (p: Vector3, r: number): void => {
        const far = b.copy(p).sub(from).dot(way);
        if (far > 0 && b.addScaledVector(way, -far).length() < r && (!best || far < best.far)) best = { at: p.clone(), far };
      };
      for (const k of [1, 0.72, 0.4, 0, -0.45, -0.8]) near(tube.localToWorld(a.set(0, 0, k > 0 ? k * SCOPE.back : -k * SCOPE.front)), reach);
      near(a.copy(middle).setY(middle.y - 3), reach * 0.9);
      return best;
    },
    get moving(): boolean {
      return Math.abs(push.vTurn) + Math.abs(push.vTilt) > 0.04;
    },
    /** `hushed` while they pray, read or sleep: then it keeps quite still. */
    update(dt: number, hushed: boolean): void {
      const stiff = hushed ? 0 : 1;
      push.vTurn = (push.vTurn - push.turn * SPRING * dt) * Math.exp(-DRAG * dt) * stiff;
      push.vTilt = (push.vTilt - push.tilt * SPRING * 1.6 * dt) * Math.exp(-DRAG * 1.3 * dt) * stiff;
      push.turn = clamp(push.turn + push.vTurn * dt, -0.9, 0.9);
      push.tilt = clamp(push.tilt + push.vTilt * dt, -0.32, 0.4);
      settle();
      next -= dt;
      if (next < 0 && !hushed && !this.tried) {
        shone = 0;
        next = GLINT_EVERY + 4 * Math.random();
      }
      if (shone >= 0) shone += dt;
      if (shone > GLINT_SECONDS) shone = -1;
      shine.value = shone < 0 ? 0 : smooth(0, 0.35, shone) * (1 - smooth(0.4, GLINT_SECONDS, shone));
      glint.visible = shine.value > 0.004;
    },
    dispose(): void {
      for (const mesh of [stand, tube, glint]) mesh.geometry.dispose();
      (glint.material as Material).dispose();
    },
  };
};
export type Telescope = ReturnType<typeof createTelescope>;
