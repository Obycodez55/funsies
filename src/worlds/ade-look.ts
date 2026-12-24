import { CanvasTexture, DoubleSide, LinearMipmapLinearFilter, RepeatWrapping, ShaderMaterial, SRGBColorSpace, type Texture, Vector2, Vector3, Vector4 } from "three";
import { isEid } from "../shared/dates";
import { EYE_SIZE, MOUTH_AT } from "./ade-body";
import { lightOf, type Uniforms } from "./room-light";

/** What his face is doing. */
export const createFace = () => ({
  /** How open, how smiling, how pursed, and how far the jaw slides to a side. */
  uMouth: { value: new Vector4(0, 0.3, 0, 0) },
  /** Cheeks puffed out, nose squeezed, head squashed from above. */
  uPuff: { value: new Vector3() },
});
export type Face = ReturnType<typeof createFace>;

export const SHAPE = /* glsl */ `
  uniform vec4 uMouth;
  uniform vec3 uPuff;
  vec3 pull(vec3 p) {
    const float HALF = ${MOUTH_AT.half.toFixed(3)}, HIGH = ${MOUTH_AT.high.toFixed(3)};
    vec2 m = p.xy - vec2(0.0, ${MOUTH_AT.y.toFixed(3)});
    float side = sign(m.x), out_ = abs(m.x);
    float front = smoothstep(0.5, 1.7, p.z);
    float across = min(out_ / HALF, 1.0);
    float rest = HIGH * (1.0 - across * across);
    float wide = 1.0 - smoothstep(0.9, 1.9, out_);
    float open = uMouth.x;
    // Closing brings the lips together; opening drops the jaw.
    float up = clamp(m.y / max(rest, 0.02), 0.0, 1.0) * (1.0 - smoothstep(0.35, 1.05, m.y));
    float down = clamp(-m.y / max(rest, 0.02), 0.0, 1.0);
    float lift = rest * (open * 1.3 - 1.0) * up;
    float drop = rest * (1.0 - open * 4.2) * down * (1.0 - smoothstep(0.35, 1.6, -m.y));
    float jaw = -open * 0.42 * smoothstep(0.1, 0.7, -m.y) * smoothstep(-0.8, 1.2, p.z);
    vec3 q = p;
    q.y += (lift + drop) * front + jaw;
    q.z -= open * 0.12 * smoothstep(0.2, 1.0, -m.y) * front;
    // Smiling pulls the corners out and up, and lifts the cheeks.
    float smile = uMouth.y;
    float near = exp(-m.y * m.y / 0.9) * front;
    float corner = smoothstep(0.0, 1.15, out_) * (1.0 - smoothstep(1.1, 2.5, out_));
    q.y += smile * 0.33 * corner * near;
    q.x += side * smile * 0.24 * corner * near;
    q.z -= smile * 0.10 * corner * near;
    vec2 c = vec2(out_ - 1.75, p.y + 0.95);
    float cheek = exp(-dot(c, c) / 0.75) * front;
    q.y += max(smile, 0.0) * 0.20 * cheek;
    q.z += max(smile, 0.0) * 0.14 * cheek;
    // Pursed.
    float purse = uMouth.z;
    float ring = wide * near;
    q.x -= m.x * 0.42 * purse * ring;
    q.z += 0.24 * purse * ring * (1.0 - across * 0.5);
    q.x += uMouth.w * smoothstep(1.2, -1.0, m.y) * front;
    // Puffed.
    q += uPuff.x * vec3(side * 0.42, 0.0, 0.30) * exp(-dot(c - vec2(0.15, -0.35), c - vec2(0.15, -0.35)) / 0.8);
    vec2 s = p.xy - vec2(0.0, -0.85);
    float nose = exp(-dot(s, s) / 0.34) * smoothstep(2.2, 3.0, p.z);
    q.z -= uPuff.y * 0.45 * nose;
    q.x += p.x * uPuff.y * 0.28 * nose;
    q.y *= 1.0 - uPuff.z * 0.05;
    q.xz *= 1.0 + uPuff.z * 0.03;
    return q;
  }`;

const VARY = /* glsl */ `
  varying vec3 vPlace, vFacing, vRest, vAlong;
  varying vec4 vTint;
  varying vec2 vUv;`;

const body = (moves: "bones" | "face" | "none"): string => /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  attribute vec4 tint;
  ${VARY}
  ${moves === "face" ? SHAPE : ""}
  void main() {
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    ${moves === "face" ? /* glsl */ `
    transformed = pull(position);
    if (position.z > 0.0) {
      vec3 t = normalize(cross(normal, abs(normal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), b = cross(normal, t);
      vec3 turned = cross(pull(position + t * 0.04) - transformed, pull(position + b * 0.04) - transformed);
      objectNormal = dot(turned, turned) > 1e-12 ? normalize(turned) : normal;
      if (dot(objectNormal, normal) < 0.0) objectNormal = -objectNormal;
    }` : ""}
    vRest = position;
    vUv = uv;
    vTint = tint;
    vec4 world = modelMatrix * vec4(transformed, 1.0);
    vPlace = world.xyz;
    vFacing = mat3(modelMatrix) * objectNormal;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const START = /* glsl */ `
  vec3 facing = vFacing / max(length(vFacing), 0.0001);
  vec3 view = cameraPosition - vPlace;
  view /= max(length(view), 0.001);
  vec3 n = facing;`;

export const createAdeLook = (light: Uniforms, face: Face, cloths: { adire: Texture; kufi: Texture | null }, software: boolean) => {
  const made: ShaderMaterial[] = [];
  const kit = lightOf(software);
  const stuff = (moves: "bones" | "face" | "none", more: Uniforms, main: string, head = ""): ShaderMaterial => {
    const material = new ShaderMaterial({
      uniforms: { ...light, ...(moves === "face" ? face : {}), ...more },
      vertexShader: body(moves),
      fragmentShader: `${VARY}\n${kit}\n${head}\nvoid main() { ${START} ${main} }`,
    });
    made.push(material);
    return material;
  };

  const SKIN = /* glsl */ `
    // Brushed on by hand: faint mottling, and pores close to.
    float mottle = fbm(vRest * 1.3) - 0.44, pore = noise3(vRest * 13.0) + 0.5 * noise3(vRest * 27.0);
    vec3 colour = vTint.rgb * (1.0 + 0.34 * mottle);
    float wet = 0.0;
    float rough = 0.47 + 0.12 * mottle;`;
  const SKIN_LIT = /* glsl */ `
    n = bump(vPlace, n, pore * 0.0022);
    vec3 light = lightOn(vPlace, n, facing, view, colour, vec3(0.42, 0.20, 0.12), rough, 1.15 + wet, 0.10, vTint.a);
    gl_FragColor = vec4(light, 1.0);`;
  const skin = stuff("bones", {}, SKIN + SKIN_LIT);
  const head = stuff("face", {}, /* glsl */ `${SKIN}
    vec2 m = vRest.xy - vec2(0.0, ${MOUTH_AT.y.toFixed(3)});
    float far = abs(m.x) - 1.0;
    float mouth = far > 0.0 ? length(vec2(far, m.y)) : abs(m.y) - 0.17 * (1.0 - m.x * m.x);
    float inside = smoothstep(0.0, -0.05, mouth) * step(1.0, vRest.z);
    float lip = smoothstep(0.40, 0.22, mouth) * step(1.4, vRest.z) * (1.0 - inside) * smoothstep(1.35, 1.0, abs(m.x));
    wet = lip * 0.7 + inside;
    rough = mix(rough, 0.33, lip);
    // Fine lines down the lips.
    pore = mix(pore, 1.6 * noise3(vec3(vRest.x * 16.0, vRest.y * 2.5, 3.0)), lip);
    // The mouth is dark unless it is open to the light.
    colour *= mix(1.0, 0.25 + 0.75 * clamp(uMouth.x, 0.0, 1.0), inside);
    ${SKIN_LIT}`, "uniform vec4 uMouth;");

  const FUR = (colour: string, amount: string): string => /* glsl */ `
    float strand = noise3(vRest * vec3(19.0, 19.0, 19.0)) + 0.6 * noise3(vRest * 41.0);
    n = bump(vPlace, n, strand * ${amount});
    vec3 colour = ${colour} * (0.55 + 0.6 * strand);
    gl_FragColor = vec4(lightOn(vPlace, n, facing, view, colour, vec3(0.25), 0.62, 0.55, 1.6, max(vTint.a, 0.5)), 1.0);`;
  const hair = stuff("none", {}, FUR("vec3(0.020, 0.013, 0.010)", "0.05"));
  const brow = stuff("none", {}, FUR("vec3(0.016, 0.010, 0.008)", "0.04"));
  brow.side = DoubleSide;

  const mouthPart = (gloss: string): string => /* glsl */ `
    float lit = clamp(uMouth.x * 1.6, 0.0, 1.0);
    gl_FragColor = vec4(lightOn(vPlace, n, facing, view, vTint.rgb * (0.12 + 0.75 * lit) * smoothstep(1.2, 2.5, vRest.z + 0.4), vec3(0.4, 0.25, 0.2), 0.25, ${gloss} * lit, 0.0, 1.0), 1.0);`;
  const teeth = stuff("none", face, mouthPart("0.7"), "uniform vec4 uMouth;");
  const tongue = stuff("none", face, mouthPart("1.0"), "uniform vec4 uMouth;");

  // Woven: threads over and under, which fade out before they shimmer.
  const WEAVE = (scale: string): string => /* glsl */ `
    vec2 thread = vUv * ${scale};
    float fine = clamp(1.4 - 2.2 * max(length(dFdx(thread)), length(dFdy(thread))), 0.0, 1.0);
    float weave = fine * sin(thread.x * 3.1416) * sin(thread.y * 3.1416);
    float worn = fbm(vRest * 1.1) - 0.44;`;
  const CLOTH_LIT = /* glsl */ `
    gl_FragColor = vec4(lightOn(vPlace, n, facing, view, colour, vec3(0.16), 0.8, 0.35, 0.8, max(vTint.a, 0.5)), 1.0);`;
  // New clothes for Eid: white and gold for him, green and gold for her.
  const EID = isEid();
  const shirt = stuff("bones", { uMap: { value: cloths.adire } }, /* glsl */ `${WEAVE("13.0")}
    vec3 colour = texture2D(uMap, vUv * 0.165 + vec2(0.5, 0.06)).rgb;
    ${EID ? "colour = mix(vec3(0.60, 0.57, 0.50), vec3(0.58, 0.36, 0.09), 0.75 * smoothstep(0.10, 0.50, colour.r));" : ""}
    colour *= (1.0 + 0.5 * worn) * (1.0 + 0.16 * weave);
    n = bump(vPlace, n, weave * 0.018 + worn * 0.10);
    ${CLOTH_LIT}`, "uniform sampler2D uMap;");
  const trousers = stuff("bones", {}, /* glsl */ `
    vec3 yarn = vRest * vec3(16.0, 5.0, 16.0);
    float weave = (noise3(yarn) + noise3(vRest * vec3(5.0, 19.0, 5.0)) - 1.0) * clamp(1.4 - 1.6 * length(fwidth(yarn)), 0.0, 1.0);
    float worn = fbm(vRest * 1.1) - 0.44;
    vec3 colour = ${EID ? "vec3(0.36, 0.335, 0.29)" : "vec3(0.115, 0.145, 0.235)"} * (1.0 + 0.8 * worn) * (1.0 + 0.45 * weave);
    // A stitched hem.
    float hem = abs(vRest.y + 2.05);
    colour *= 1.0 + 0.9 * smoothstep(0.05, 0.02, hem) * step(0.35, fract(atan(vRest.z - 4.8, abs(vRest.x) - 2.0) * 7.0));
    n = bump(vPlace, n, weave * 0.012 + worn * 0.12);
    ${CLOTH_LIT}`);
  // His sister's: a wax print, and a soft plain hijab with a thread of gold along its edge.
  const gown = stuff("bones", { uMap: { value: cloths.adire } }, /* glsl */ `${WEAVE("8.0")}
    float drawn = smoothstep(0.05, 0.55, texture2D(uMap, vUv * 0.115 + vec2(0.13, 0.31)).r);
    vec3 colour = mix(${EID ? "vec3(0.012, 0.165, 0.085)" : "vec3(0.150, 0.020, 0.075)"}, vec3(0.62, 0.36, 0.13), drawn) * (1.0 + 0.5 * worn) * (1.0 + 0.12 * weave);
    n = bump(vPlace, n, weave * 0.014 + worn * 0.10);
    ${CLOTH_LIT}`, "uniform sampler2D uMap;");
  const veil = stuff("bones", {}, /* glsl */ `
    vec3 yarn = vRest * vec3(16.0, 5.0, 16.0);
    float weave = (noise3(yarn) + noise3(vRest * vec3(5.0, 19.0, 5.0)) - 1.0) * clamp(1.4 - 1.6 * length(fwidth(yarn)), 0.0, 1.0);
    float worn = fbm(vRest * 1.1) - 0.44;
    vec3 colour = ${EID ? "vec3(0.60, 0.50, 0.33)" : "vec3(0.46, 0.155, 0.165)"} * (1.0 + 0.45 * worn) * (1.0 + 0.22 * weave);
    n = bump(vPlace, n, weave * 0.010 + worn * 0.16);
    gl_FragColor = vec4(lightOn(vPlace, n, facing, view, colour, vec3(0.24, 0.16, 0.16), 0.72, 0.45, 0.9, max(vTint.a, 0.5)), 1.0);`);
  const cap = stuff("none", { uMap: { value: cloths.kufi } }, /* glsl */ `
    vec2 thread = vUv * vec2(150.0, 95.0);
    float fine = clamp(1.4 - 2.2 * max(length(dFdx(thread)), length(dFdy(thread))), 0.0, 1.0);
    float weave = fine * sin(thread.x * 3.1416) * sin(thread.y * 3.1416), worn = fbm(vRest * 1.1) - 0.44;
    vec4 cloth = texture2D(uMap, vUv);
    float sewn = clamp((1.0 - cloth.a) * 1.6, 0.0, 1.0);
    float gold = sewn * smoothstep(0.08, 0.25, cloth.r - cloth.b);
    vec3 colour = cloth.rgb * 0.78 * (1.0 + 0.25 * worn) * (1.0 + 0.10 * weave);
    // The thread stands up from the cotton, and shines.
    n = bump(vPlace, n, weave * 0.014 + worn * 0.05 + sewn * 0.05);
    gl_FragColor = vec4(lightOn(vPlace, n, facing, view, colour, vec3(0.20), mix(0.85, 0.45, sewn), mix(0.3, 1.6, gold), 0.7, max(vTint.a, 0.5)), 1.0);`, "uniform sampler2D uMap;");

  const eye = (gaze: { value: Vector3 }, lids: { value: Vector4 }): ShaderMaterial => {
    const material = new ShaderMaterial({
      uniforms: { ...light, uGaze: gaze, uLids: lids, uWindow: { value: new Vector2(0.34, 0.22) } },
      vertexShader: /* glsl */ `
        varying vec3 vPlace, vFacing, vRest;
        void main() {
          vRest = position;
          vec4 world = modelMatrix * vec4(position * ${(EYE_SIZE * 0.955).toFixed(4)}, 1.0);
          vPlace = world.xyz;
          vFacing = mat3(modelMatrix) * position;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPlace, vFacing, vRest;
        uniform vec3 uGaze;
        uniform vec4 uLids;
        uniform vec2 uWindow;
        ${kit}
        void main() {
          ${START}
          vec3 at = normalize(vRest);
          float middle = clamp(dot(at, uGaze), -1.0, 1.0);
          float off = acos(middle);
          vec3 flat_ = at - uGaze * middle;
          vec3 aside = normalize(cross(vec3(0.0, 1.0, 0.0), uGaze) + vec3(1e-5, 0.0, 0.0));
          float turn = atan(dot(flat_, cross(uGaze, aside)), dot(flat_, aside));
          const float IRIS = 0.64;
          float blur = fwidth(off) + 0.012;
          float iris = 1.0 - smoothstep(IRIS - blur, IRIS + blur, off);
          float r = off / IRIS;
          float ray = noise3(vec3(cos(turn) * 7.0, sin(turn) * 7.0, r * 1.6)) + 0.5 * noise3(vec3(cos(turn) * 17.0, sin(turn) * 17.0, r * 2.0));
          vec3 white = vec3(0.56, 0.52, 0.46) * (1.0 - 0.18 * smoothstep(0.7, 1.4, off));
          white = mix(white, vec3(0.55, 0.26, 0.19), 0.35 * smoothstep(0.75, 1.35, off) * noise3(at * 9.0));
          vec3 brown = mix(vec3(0.040, 0.014, 0.006), vec3(0.100, 0.036, 0.013), smoothstep(0.35, 0.8, ray) * smoothstep(1.0, 0.55, r));
          brown *= 1.0 - 0.75 * smoothstep(0.80, 1.0, r);
          brown *= smoothstep(0.47, 0.55, r);
          vec3 colour = mix(white, brown, iris);
          // The lids shade what is under them.
          float up = atan(at.y, max(at.z, 0.001));
          float under = smoothstep(uLids.x + 0.02, uLids.x - 0.42, up) * smoothstep(uLids.y - 0.10, uLids.y + 0.25, up);
          float ao = mix(0.18, 1.0, under) * smoothstep(0.15, 0.75, at.z);
          vec3 sum = lightOn(vPlace, n, facing, view, colour * ao, mix(vec3(0.30, 0.2, 0.16), vec3(0.5), iris), 0.5, 0.0, 0.0, 1.0);
          // Light gathers on the far side of the iris.
          float strength;
          vec3 l = keyWay(vPlace, strength);
          sum += iris * brown * uKeyColour * strength * 0.7 * smoothstep(0.1, 0.9, dot(normalize(flat_ + 1e-5), -l)) * ao;
          // Wet: the lantern, and the window you are looking in through.
          vec3 bounce = reflect(-view, n);
          sum += uKeyColour * strength * smoothstep(0.986, 0.994, dot(bounce, l)) * 1.7 * (uKey.w > 0.5 ? 1.0 : gate(vPlace));
          vec2 pane = bounce.xy / max(bounce.z, 0.05) - vec2(0.30, 0.42);
          vec2 square = smoothstep(uWindow + 0.03, uWindow - 0.03, abs(pane)) * smoothstep(0.012, 0.04, abs(pane));
          sum += (uFront * 1.5 + 0.02) * square.x * square.y * step(0.0, bounce.z);
          gl_FragColor = vec4(sum, 1.0);
        }`,
    });
    made.push(material);
    return material;
  };

  /** A lid: from its edge back over the eye. uLid is where the edge is, how it slants, which way it goes, and how it arches. */
  const lid = (edge: { value: Vector4 }): ShaderMaterial => {
    const material = new ShaderMaterial({
      uniforms: { ...light, uLid: edge },
      side: DoubleSide,
      vertexShader: /* glsl */ `
        uniform vec4 uLid;
        ${VARY}
        vec3 lidAt(vec2 at) {
          float a = (at.x - 0.5) * 3.10, back = at.y;
          float e = uLid.x + uLid.y * sin(a) + uLid.w * cos(a * 1.35) * (1.0 - back) + uLid.z * back * 1.9;
          // The edge is thick and turns in to meet the eye.
          float r = ${EYE_SIZE.toFixed(3)} * (0.965 + 0.075 * smoothstep(0.0, 0.05, back) - 0.02 * smoothstep(0.5, 1.0, back));
          return r * vec3(sin(a), cos(a) * sin(e), cos(a) * cos(e));
        }
        void main() {
          vec3 p = lidAt(uv);
          vec3 out_ = normalize(p);
          vec3 lean = vec3(0.0, -uLid.z * (1.0 - smoothstep(0.0, 0.07, uv.y)), 0.0);
          vRest = vec3(uv, 0.0);
          vUv = uv;
          vTint = vec4(1.0);
          vec4 world = modelMatrix * vec4(p, 1.0);
          vPlace = world.xyz;
          vFacing = mat3(modelMatrix) * normalize(out_ + lean);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: `${VARY}\n${kit}\nuniform vec4 uLid;\nvoid main() { ${START}
        float back = vUv.y;
        float pore = noise3(vec3(vUv * vec2(26.0, 30.0), uLid.z));
        vec3 colour = mix(vec3(0.200, 0.080, 0.038), vec3(0.265, 0.112, 0.052), smoothstep(0.05, 0.5, back));
        // Lashes, thick along the upper edge.
        colour = mix(vec3(0.012, 0.007, 0.006), colour, smoothstep(0.0, uLid.z > 0.0 ? 0.075 : 0.035, back));
        // A crease where it folds away.
        float crease = exp(-pow((back - 0.36) / 0.035, 2.0)) * step(0.0, uLid.z);
        colour *= 1.0 - 0.4 * crease;
        n = bump(vPlace, n, pore * 0.003);
        gl_FragColor = vec4(lightOn(vPlace, n, facing, view, colour, vec3(0.40, 0.19, 0.11), 0.45, 1.1, 0.1, 1.0 - 0.35 * crease), 1.0); }`,
    });
    made.push(material);
    return material;
  };

  return {
    skin, head, hair, brow, teeth, tongue, shirt, trousers, gown, veil, cap, eye, lid,
    dispose(): void {
      for (const material of made) material.dispose();
    },
  };
};

// ─── Cloth, painted ───────────────────────────────────────────────────────────

/** `reread` when `draw` looks at what it has painted, which is slow if the graphics card holds it. */
const canvas = (width: number, height: number, draw: (c: CanvasRenderingContext2D) => void, reread = false): CanvasTexture => {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  draw(element.getContext("2d", { willReadFrequently: reread })!);
  const texture = new CanvasTexture(element);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  texture.colorSpace = SRGBColorSpace;
  return texture;
};
const seeded = (seed: number) => (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
  return (seed >>> 8) / 0xffffff;
};

/** Adire eleko: patterns drawn in cassava paste, then dyed in indigo, so they stay pale. */
export const paintAdire = (): CanvasTexture => canvas(1024, 1024, (c) => {
  const r = seeded(12);
  c.fillStyle = "#1c2f6e";
  c.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 500; i++) {
    c.fillStyle = `rgba(${r() > 0.5 ? "70,104,186" : "8,14,46"},.10)`;
    c.beginPath();
    c.arc(r() * 1024, r() * 1024, 14 + r() * 60, 0, 7);
    c.fill();
  }
  c.strokeStyle = c.fillStyle = "#b9cdf0";
  c.lineCap = "round";
  const wobble = (): number => (r() - 0.5) * 3;
  const line = (points: Array<[number, number]>, width: number): void => {
    c.lineWidth = width;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x + wobble(), y + wobble()) : c.moveTo(x, y)));
    c.stroke();
  };
  const dot = (x: number, y: number, size: number): void => {
    c.beginPath();
    c.arc(x + wobble(), y + wobble(), size, 0, 7);
    c.fill();
  };
  const N = 4;
  const S = 1024 / N;
  for (let gy = 0; gy < N; gy++) for (let gx = 0; gx < N; gx++) {
    c.save();
    c.translate((gx + 0.5) * S, (gy + 0.5) * S);
    const kind = (gx + gy * 3) % 4;
    if (kind === 0) for (const size of [96, 74, 52, 30]) {
      c.lineWidth = 9;
      c.beginPath();
      for (let a = 0; a <= 40; a++) c.lineTo(Math.cos((a / 40) * 6.2832) * size + wobble(), Math.sin((a / 40) * 6.2832) * size + wobble());
      c.stroke();
    } else if (kind === 1) for (let a = 0; a < 8; a++) {
      c.rotate(Math.PI / 4);
      c.beginPath();
      c.ellipse(0, 58, 15, 40, 0, 0, 7);
      c.fill();
      dot(38, 92, 6);
    } else if (kind === 2) for (let row = -2; row <= 2; row++) {
      line(Array.from({ length: 9 }, (_, i): [number, number] => [(i - 4) * 24, row * 42 + (i % 2 ? 15 : -15)]), 9);
    } else for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
      if ((x + y) % 2 === 0) dot(x * 42, y * 42, 14);
      else line([[x * 42 - 12, y * 42], [x * 42 + 12, y * 42]], 8);
    }
    c.restore();
  }
  for (let i = 0; i <= N; i++) for (const side of [-7, 7]) {
    line(Array.from({ length: 25 }, (_, k): [number, number] => [(k / 24) * 1024, i * S + side]), 5);
    line(Array.from({ length: 25 }, (_, k): [number, number] => [i * S + side, (k / 24) * 1024]), 5);
  }
});

/** His kufi: white cotton, sewn by hand in indigo and gold. Where there is no thread, the alpha is full. */
export const paintKufi = (): CanvasTexture => {
  const [W, H] = [1024, 896];
  const texture = canvas(W, H, (c) => {
    c.fillStyle = "#e9dfca";
    c.fillRect(0, 0, W, H);
    c.lineCap = c.lineJoin = "round";
    // Measured up from the brim, in the texture's own height.
    const up = (v: number): number => H * (1 - v);
    const ring = (v: number, width: number, colour: string): void => {
      c.strokeStyle = colour;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(0, up(v));
      c.lineTo(W, up(v));
      c.stroke();
    };
    const [INDIGO, GOLD] = ["#1d2f66", "#b98526"];
    const wave = (v: number, high: number, count: number, width: number, colour: string, shift = 0): void => {
      c.strokeStyle = colour;
      c.lineWidth = width;
      c.beginPath();
      for (let i = -1; i <= count * 2 + 1; i++) c.lineTo(((i + shift) / (count * 2)) * W, up(v + (i % 2 ? high : -high)));
      c.stroke();
    };
    ring(0.10, 7, INDIGO);
    ring(0.235, 7, INDIGO);
    ring(0.118, 4, GOLD);
    ring(0.217, 4, GOLD);
    wave(0.168, 0.028, 12, 7, INDIGO);
    wave(0.168, 0.028, 12, 7, INDIGO, 1);
    // Eight-pointed stars round the side.
    for (let i = 0; i < 6; i++) {
      const [x, y] = [((i + 0.5) / 6) * W, up(0.365)];
      for (const [size, colour, width] of [[52, INDIGO, 8], [30, GOLD, 6]] as const) for (const turn of [0, Math.PI / 4]) {
        c.strokeStyle = colour;
        c.lineWidth = width;
        c.save();
        c.translate(x, y);
        c.rotate(turn);
        c.strokeRect(-size * 0.72, -size * 0.72, size * 1.44, size * 1.44);
        c.restore();
      }
      c.fillStyle = INDIGO;
      for (const dy of [-34, 0, 34]) {
        c.beginPath();
        c.arc((i / 6) * W, y + dy, dy ? 6 : 10, 0, 7);
        c.fill();
        if (i === 0) {
          c.beginPath();
          c.arc(W, y + dy, dy ? 6 : 10, 0, 7);
          c.fill();
        }
      }
    }
    ring(0.485, 6, GOLD);
    ring(0.545, 7, INDIGO);
    wave(0.66, 0.06, 8, 8, INDIGO);
    ring(0.77, 6, GOLD);
    wave(0.86, 0.04, 6, 8, INDIGO);
    // Mark the thread.
    const image = c.getImageData(0, 0, W, H);
    const { data } = image;
    for (let i = 0; i < data.length; i += 4) {
      const off = Math.abs(data[i]! - 0xe9) + Math.abs(data[i + 2]! - 0xca);
      data[i + 3] = 255 - Math.min(off * 2, 160);
    }
    c.putImageData(image, 0, 0);
  }, true);
  texture.premultiplyAlpha = false;
  return texture;
};
