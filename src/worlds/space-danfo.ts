import { Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildDanfo, LONG, paintSign, WIDE } from "./sea-land";

/** A danfo, somehow, on its way through the belt with its hazard lights on. */

const SIZE = 0.3;
/** How far back it goes along. */
export const DANFO_Z = -27;
/** How long it takes to cross, how long before the first one, and between them. */
const CROSSING = 62;
const FIRST = 14;
const BETWEEN = [35, 70] as const;

const dressDanfo = (material: MeshStandardMaterial, sign: { value: unknown }): void => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSign = sign as never;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aKind;\nvarying float vKind;\nvarying vec3 vOwn;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvKind = aKind;\nvOwn = position + vec3(0.0, 2.4, 0.0);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uSign;\nvarying float vKind;\nvarying vec3 vOwn;")
      .replace("#include <color_fragment>", /* glsl */ `
        // The one the sea has is the same bus, forty years on.
        vec3 paint = vec3(0.93, 0.47, 0.018);
        float band = smoothstep(0.05, 0.0, abs(vOwn.y - 1.72) - 0.10) + smoothstep(0.05, 0.0, abs(vOwn.y - 2.10) - 0.10);
        paint = mix(paint, vec3(0.018), clamp(band, 0.0, 1.0));
        float flank = smoothstep(${(WIDE / 2 - 0.12).toFixed(2)}, ${(WIDE / 2 - 0.04).toFixed(2)}, abs(vOwn.z));
        vec2 word = vec2(0.5 - sign(-vOwn.z) * (vOwn.x - 0.35) / 4.3, (vOwn.y - 0.78) / 0.80);
        float lettered = flank * step(abs(word.x - 0.5), 0.5) * step(abs(word.y - 0.5), 0.5) * smoothstep(0.35, 0.65, texture2D(uSign, word).r);
        paint = mix(paint, vec3(0.50, 0.020, 0.012), lettered);
        float seam = 9.0;
        for (int i = 0; i < 4; i++) seam = min(seam, abs(vOwn.x - vec4(-2.52, 0.12, 2.55, 4.34)[i]));
        paint *= 1.0 - 0.8 * flank * smoothstep(0.045, 0.012, seam) * step(0.8, vOwn.y) * step(vOwn.y, 4.05);
        diffuseColor.rgb = vKind < 1.5 ? paint : vec3(0.030, 0.032, 0.036);`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nif (vKind > 2.5) totalEmissiveRadiance += vec3(5.0, 3.6, 1.8);");
  };
};

/** `view` is half of what can be seen at its depth. */
export const createSpaceDanfo = (view: { w: number; h: number }) => {
  /** Half as far again as that, so it is never seen to appear. */
  const far = view.w * 1.5 + 3;
  /** What drifts along; the bus itself is loose in it, so it can be taken hold of and thrown. */
  const root = new Group();
  const danfo = new Group();
  root.add(danfo);
  root.visible = false;
  const sign = paintSign();
  const paint = new MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 });
  dressDanfo(paint, { value: sign });
  const middle = new Matrix4().makeTranslation(0, -2.4, 0);
  const body = new Mesh(buildDanfo().applyMatrix4(middle), paint);
  body.castShadow = body.receiveShadow = true;
  const lamps = new Mesh(
    mergeGeometries([-1, 1].flatMap((s) => [[LONG / 2 + 0.02, 0.95], [-LONG / 2 - 0.02, 1.35]].map(([x, y]) => new SphereGeometry(0.24, 10, 8).applyMatrix4(new Matrix4().makeScale(0.6, 1, 1).setPosition(x!, y! - 2.4, s * 1.86)))))!,
    new MeshBasicMaterial(),
  );
  danfo.scale.setScalar(SIZE);
  danfo.add(body, lamps);
  const slow = new Vector3(0.35, 0.5, 1).normalize();
  const turn = new Quaternion();
  let time = 0;
  let wait = FIRST;
  let way = 0;
  let going = 1;
  let hurry = 0;

  let from = 0;

  /** Somebody else is saying where it goes. */
  let led = false;

  const set = (movedX: number, towards: number): void => {
    from = movedX;
    way = 0;
    going = towards;
    danfo.position.set(0, 0, 0);
    danfo.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), going > 0 ? -0.42 : Math.PI + 0.42);
    danfo.quaternion.multiply(turn.setFromAxisAngle(new Vector3(0, 0, 1), 0.18));
    root.visible = true;
  };

  return {
    root,
    object: danfo,
    /** Out of sight for now. */
    away: (): boolean => !root.visible,
    /** Across the telescope's view, wherever `root` is put, until told to leave. */
    cross(towards: number): void {
      set(0, towards);
      led = true;
    },
    leave(): void {
      led = root.visible = false;
      wait = BETWEEN[0];
    },
    /** It heard you. */
    hoot(): void {
      hurry = 2.4;
    },
    /** Where you have got to, and how far the belt has moved out of the way. */
    update(dt: number, movedX: number, dropY: number): void {
      time += dt;
      hurry -= dt;
      if (!root.visible) {
        if ((wait -= dt) < 0) set(movedX, Math.random() < 0.75 ? 1 : -1);
        return;
      }
      if (!led) way += dt / CROSSING;
      if (way > 1) {
        root.visible = false;
        wait = BETWEEN[0] + (BETWEEN[1] - BETWEEN[0]) * Math.random();
        return;
      }
      if (!led) root.position.set(going * far * (way * 2 - 1) + from - movedX, -view.h * 0.76 - dropY + 0.6 * Math.sin(way * 9), DANFO_Z);
      // It rolls over, very slowly, as if this were nothing out of the ordinary.
      danfo.quaternion.premultiply(turn.setFromAxisAngle(slow, 0.055 * dt));
      const beat = hurry > 0 ? 5 : 1.35;
      const on = (time * beat) % 1 < 0.5;
      (lamps.material as MeshBasicMaterial).color.setRGB(...(on ? [7, 2.3, 0.12] : [0.28, 0.075, 0.01]) as [number, number, number]);
    },
    dispose(): void {
      for (const mesh of [body, lamps]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      sign.dispose();
    },
  };
};
