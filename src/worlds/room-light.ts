import { type Object3D, type SkinnedMesh, Color, DepthTexture, LessEqualCompare, LinearFilter, Matrix4, OrthographicCamera, PerspectiveCamera, type Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget } from "three";
import type { AppContext } from "../shared/types";
import { IS_TOUCH } from "../shared/device";
import { type Face, SHAPE } from "./ade-look";
import { NOISE_MAP, noise } from "./space-look";

export type Uniforms = Record<string, { value: unknown }>;

/** How many round shapes darken the corners near them. */
export const BLOBS = 9;

/**
 * The room's light. One light at a time throws shadows, the lantern or the sun;
 * the rest is worked out softly. Everything is in the room's own centimetres.
 */
export const LIGHT = /* glsl */ `
  uniform vec4 uKey;        // where it is, or (w = 0) which way it lies
  uniform vec3 uKeyColour;
  uniform vec3 uLampAt, uLampColour;  // the lantern, when it isn't the key
  uniform vec3 uFront;      // through the window you look in at
  uniform vec3 uBack, uBackAt; // through the window behind
  uniform vec3 uBounce;     // off the floor and the walls
  uniform vec4 uGate;       // the opening the sun comes through: middle and half size
  uniform vec3 uGateMore;   // how deep it is, whether there is one, and the holes in the roof
  uniform highp sampler2DShadow uShade;
  uniform mat4 uShadeFrom;
  uniform vec4 uBlobs[${BLOBS}];
  uniform float uTime;

  float grainy(vec2 at) { return fract(52.9829189 * fract(dot(at, vec2(0.06711056, 0.00583715)))); }

  float gate(vec3 p) {
    if (uGateMore.y < 0.5) return 1.0;
    vec3 dir = uKey.xyz;
    float t = (uGateMore.x - p.z) / (abs(dir.z) < 0.001 ? 0.001 : dir.z);
    vec2 q = p.xy + dir.xy * t - uGate.xy;
    float soft = 0.05 + 0.012 * abs(t);
    vec2 edge = smoothstep(vec2(soft), vec2(-soft), abs(q) - uGate.zw);
    vec2 bars = smoothstep(vec2(0.16 - soft), vec2(0.16 + soft), abs(q));
    return edge.x * edge.y * mix(1.0, bars.x * bars.y, 0.85);
  }

  float shade(vec3 p, vec3 n) {
    float far = uKey.w > 0.5 ? distance(uKey.xyz, p) : 34.0;
    vec4 at = uShadeFrom * vec4(p + n * (LIFT + 0.004 * far), 1.0);
    if (at.w <= 0.0) return 1.0;
    vec3 q = at.xyz / at.w * 0.5 + 0.5;
    if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 1.0;
    q.z -= 0.0006;
    float spread = uKey.w > 0.5 ? 0.0042 + 0.0040 * smoothstep(9.0, 50.0, far) : 0.0014;
    float turn = grainy(gl_FragCoord.xy) * 6.2832;
    float sum = 0.0;
    for (int i = 0; i < TAPS; i++) {
      float r = sqrt((float(i) + 0.5) / float(TAPS)), a = turn + float(i) * 2.39996;
      sum += texture(uShade, vec3(q.xy + r * spread * vec2(cos(a), sin(a)), q.z));
    }
    return sum / float(TAPS);
  }

  /** How open to the room a point is, with Ade and the furniture near it. */
  float open(vec3 p, vec3 n) {
    float clear = 1.0;
    for (int i = 0; i < NEAR_ONES; i++) {
      vec4 blob = uBlobs[i];
      if (blob.w <= 0.0) continue;
      vec3 to = blob.xyz - p;
      float d = max(length(to), blob.w * 1.001);
      float s = blob.w / d;
      // Inside one is inside clothes, not in its shade.
      float within = smoothstep(0.55, 1.0, length(to) / blob.w);
      clear *= 1.0 - 0.8 * clamp(dot(n, to) / d * 0.75 + 0.25, 0.0, 1.0) * s * s * within;
    }
    return clear;
  }

  vec3 keyWay(vec3 p, out float strength) {
    if (uKey.w < 0.5) { strength = 1.0; return uKey.xyz; }
    vec3 to = uKey.xyz - p;
    float d = max(length(to), 0.6);
    strength = 470.0 / (420.0 + d * d);
    return to / d;
  }

  float gloss(vec3 n, vec3 l, vec3 v, float rough) {
    vec3 h = l + v;
    h /= max(length(h), 0.001);
    float nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 0.03), nl = max(dot(n, l), 0.0);
    float a = rough * rough, a2 = a * a;
    float d = nh * nh * (a2 - 1.0) + 1.0;
    float k = a * 0.5 + 0.02;
    float f = 0.04 + 0.96 * pow(1.0 - clamp(dot(v, h), 0.0, 1.0), 5.0);
    return a2 / max(3.1416 * d * d, 0.0001) * f / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)) * nl;
  }

  /** Everything the light does to a surface. wrap lets it soak in; fuzz catches it at the edges, as cloth does. */
  vec3 lightOn(vec3 p, vec3 n, vec3 facing, vec3 v, vec3 colour, vec3 wrap, float rough, float shine, float fuzz, float ao) {
    float strength;
    vec3 l = keyWay(p, strength);
    float through = gate(p);
    float sh = strength > 0.0 && through > 0.0 ? shade(p, facing) * through : 0.0;
    float nl = dot(n, l);
    // Coarse shadows leak on the side turned away.
    if (PLAIN) sh *= smoothstep(-0.02, 0.16, dot(facing, l));
    vec3 soak = clamp((nl + wrap) / (1.0 + wrap), 0.0, 1.0);
    // Light that has come through skin goes red at the edge of a shadow.
    vec3 lit = soak * mix(vec3(sh), pow(vec3(max(sh, 0.0001)), 1.0 / (1.0 + 2.2 * wrap)), step(0.0001, sh));
    vec3 key = uKeyColour * strength;
    vec3 sum = colour * key * lit;
    vec3 shining = key * sh * gloss(n, l, v, rough) * shine;
    // Stretched cloth can be facing you while its normals are not: that is no edge.
    float nv = clamp(dot(n, v), 0.0, 1.0);
    if (!PLAIN) {
      vec3 flat_ = cross(dFdx(p), dFdy(p));
      nv = max(nv, 0.85 * clamp(abs(dot(flat_, v)) / max(length(flat_), 1e-9), 0.0, 1.0));
    }
    float rim = pow(1.0 - nv, 3.0);
    sum += colour * key * sh * fuzz * rim * smoothstep(-0.3, 0.6, nl) * 1.6;

    float clear = ao * open(p, facing);
    vec3 lamp = uLampAt - p;
    float ld = max(length(lamp), 0.6);
    sum += colour * uLampColour * 330.0 / (180.0 + ld * ld) * clamp((dot(n, lamp / ld) + wrap) / (1.0 + wrap), 0.0, 1.0) * clear;

    vec3 back = uBackAt - p;
    float bd = max(length(back), 1.0);
    back /= bd;
    float fall = 1150.0 / (650.0 + bd * bd);
    float nb = dot(n, back);
    vec3 round = uFront * (0.5 + 0.5 * n.z) * (0.75 + 0.25 * n.y) * smoothstep(-74.0, 0.0, p.z)
      + uBack * fall * clamp((nb + 0.35) / 1.35, 0.0, 1.0)
      + uBounce * (0.75 - 0.25 * n.y);
    sum += colour * round * clear * (1.0 + fuzz * rim);
    // The far window draws a bright edge round everything.
    shining += uBack * fall * rim * smoothstep(-0.35, 0.55, nb) * (0.5 + 0.6 * fuzz) * clear * (0.25 + 0.75 * shine) * 1.6;
    shining += uFront * gloss(n, normalize(vec3(0.25, 0.45, 1.0)), v, max(rough, 0.35)) * shine * clear;
    return sum + shining;
  }

  /** Tips a surface by a height drawn on it. */
  vec3 bump(vec3 p, vec3 n, float height) {
    if (PLAIN) return n;
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec3 a = cross(dy, n), b = cross(n, dx);
    float det = dot(dx, a);
    vec3 slope = sign(det) * (dFdx(height) * a + dFdy(height) * b);
    vec3 m = abs(det) * n - slope;
    return dot(m, m) > 1e-14 ? normalize(m) : n;
  }
`;
export const lightOf = (software: boolean): string => LIGHT
  .replaceAll("TAPS", software ? "2" : IS_TOUCH ? "6" : "14")
  .replaceAll("NEAR_ONES", software ? "4" : `${BLOBS}`)
  .replaceAll("PLAIN", String(software))
  // A coarser shadow needs more room to be clear of what throws it.
  .replaceAll("LIFT", software ? "0.34" : "0.10") + noise(software ? 2 : 3);

export const createRoomLight = (software: boolean, face: Face) => {
  const uniforms = {
    uKey: { value: new Vector4(-8, 5, -4, 1) },
    uKeyColour: { value: new Color(1, 0.6, 0.3) },
    uLampAt: { value: new Vector3() },
    uLampColour: { value: new Color(0, 0, 0) },
    uFront: { value: new Color() },
    uBack: { value: new Color() },
    uBackAt: { value: new Vector3(9, 6, -34) },
    uBounce: { value: new Color() },
    uGate: { value: new Vector4(0, 0, 10, 10) },
    uGateMore: { value: new Vector3() },
    uShade: { value: null as DepthTexture | null },
    uShadeFrom: { value: new Matrix4() },
    uBlobs: { value: Array.from({ length: BLOBS }, () => new Vector4()) },
    uTime: { value: 0 },
    uNoise: NOISE_MAP,
    /** Drawn pixels to a room centimetre, near him. */
    uDots: { value: 40 },
    uSpot: { value: new Vector2() },
  };
  const size = software ? 512 : IS_TOUCH ? 1024 : 2048;
  const target = new WebGLRenderTarget(size, size);
  target.depthTexture = new DepthTexture(size, size);
  target.depthTexture.compareFunction = LessEqualCompare;
  target.depthTexture.minFilter = target.depthTexture.magFilter = LinearFilter;
  uniforms.uShade.value = target.depthTexture;
  const near = new PerspectiveCamera(112, 1, 1.6, 100);
  const far = new OrthographicCamera(-40, 40, 40, -40, 1, 170);
  /** Only how far things are, bent as the bones bend them. */
  const depth = new ShaderMaterial({
    uniforms: { ...face },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      attribute float soft;
      ${SHAPE}
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <begin_vertex>
        if (soft > 0.5 && soft < 1.5) transformed = pull(position);
        #include <skinning_vertex>
        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
        if (soft > 1.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: "void main() { gl_FragColor = vec4(1.0); }",
  });
  depth.side = 2;
  const aim = new Vector3();

  return {
    uniforms,
    ready(context: AppContext): void {
      context.renderer.initRenderTarget(target);
    },
    /** Builds what the shadows are drawn with: one kind for what has bones, one for the rest. */
    async build(context: AppContext, solid: Object3D): Promise<void> {
      let boned: SkinnedMesh | null = null;
      solid.traverse((object) => {
        if ((object as SkinnedMesh).isSkinnedMesh) boned ??= (object as SkinnedMesh).clone(false);
      });
      if (boned) (boned as SkinnedMesh).material = depth;
      await context.build(depth, ...(boned ? [boned] : []));
    },
    /** Draws whatever throws a shadow, as the light sees it. */
    cast({ renderer }: AppContext, solid: Scene, at: Vector3): void {
      const key = uniforms.uKey.value;
      const camera = key.w > 0.5 ? near : far;
      if (key.w > 0.5) camera.position.set(key.x, key.y, key.z);
      else camera.position.set(at.x + key.x * 80, at.y + key.y * 80, at.z + key.z * 80);
      camera.up.set(0, 1, 0);
      camera.lookAt(aim.copy(at));
      camera.updateMatrixWorld();
      uniforms.uShadeFrom.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const before = renderer.getRenderTarget();
      solid.overrideMaterial = depth;
      renderer.setRenderTarget(target);
      renderer.render(solid, camera);
      renderer.setRenderTarget(before);
      solid.overrideMaterial = null;
    },
    dispose(): void {
      target.depthTexture?.dispose();
      target.dispose();
      depth.dispose();
    },
  };
};
export type RoomLight = ReturnType<typeof createRoomLight>;
