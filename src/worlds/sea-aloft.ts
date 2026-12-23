import { BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Euler, Group, Matrix4, Mesh, Quaternion, ShaderMaterial, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { sheet } from "./sea-land";
import { LAMP_OVER, TOP, WATER, WET, type Uniforms } from "./sea-look";
import { noise } from "./space-look";

/** Where the canoe floats overhead, and the line of the jetty: from its end back towards the shore. */
const CANOE = new Vector3(15, TOP, -99);
const CANOE_TURN = 1.12;
const HALF = 15.5;
const JETTY = { from: new Vector3(31, TOP, -94), to: new Vector3(47, TOP, -150) };

/** Only what is under water. The canoe's own space has the surface at 0. */
const hull = (): BufferGeometry => sheet(18, 56, (u, v, to) => {
  const along = v * 2 - 1;
  const round = u * Math.PI;
  const end = Math.max(1 - along * along, 0);
  // Dug out of one trunk: full in the middle, drawn up to a point at each tip.
  to.set(-Math.cos(round) * 3.0 * end ** 0.62, -(Math.sin(round) ** 0.8) * 3.1 * end ** 0.5, along * HALF);
});
const posts = (): BufferGeometry => {
  const way = JETTY.to.clone().sub(JETTY.from);
  const side = new Vector3(-way.z, 0, way.x).normalize();
  const parts: BufferGeometry[] = [];
  /** A round timber from one point to another. */
  const beam = (a: Vector3, b: Vector3, wide: number): void => {
    const along = b.clone().sub(a);
    const log = new CylinderGeometry(wide, wide, along.length(), 8, 6);
    log.deleteAttribute("uv");
    parts.push(log.applyMatrix4(new Matrix4().compose(a.clone().lerp(b, 0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.normalize()), new Vector3(1, 1, 1))));
  };
  for (let i = 0; i < 5; i++) {
    const at = JETTY.from.clone().addScaledVector(way, i / 4);
    const [left, right] = [at.clone().addScaledVector(side, -4.2), at.clone().addScaledVector(side, 4.2)];
    beam(left.clone().setY(TOP - 2.6), right.clone().setY(TOP - 2.2), 0.26);
    beam(left.clone().setY(TOP - 11), right.clone().setY(TOP - 3.2), 0.2);
  }
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
    const at = JETTY.from.clone().addScaledVector(way, i / 4).addScaledVector(side, s * 4.2);
    const long = 46;
    const post = new CylinderGeometry(0.42, 0.56, long, 12, 24);
    post.deleteAttribute("uv");
    post.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(0.02 * s, 0, 0.035 * s + 0.01 * i))).translate(at.x, TOP - long / 2 + 0.1, at.z);
    parts.push(post);
  }
  return mergeGeometries(parts)!;
};
/** The same again upside down: the surface is a mirror from below. */
const mirrored = (geometry: BufferGeometry): BufferGeometry => {
  const { count } = geometry.attributes.position!;
  const twin = geometry.clone();
  geometry.setAttribute("aTwin", new BufferAttribute(new Float32Array(count), 1));
  twin.setAttribute("aTwin", new BufferAttribute(new Float32Array(count).fill(1), 1));
  const both = mergeGeometries([twin, geometry])!;
  geometry.dispose();
  twin.dispose();
  return both;
};

/** What floats and stands at the surface, seen from underneath: the canoe you left, and the jetty. */
export const createAloft = (shared: Uniforms) => {
  const root = new Group();
  const make = (geometry: BufferGeometry, place: Matrix4): Mesh<BufferGeometry, ShaderMaterial> => {
    const mesh = new Mesh(geometry, new ShaderMaterial({
      uniforms: { ...shared, uPlace: { value: place } }, side: DoubleSide, transparent: true,
      vertexShader: /* glsl */ `
        attribute float aTwin;
        uniform mat4 uPlace;
        uniform float uTime;
        varying vec3 vAt, vNormal, vOwn;
        varying float vTwin, vWet;
        ${WET}
        void main() {
          vOwn = position;
          vAt = (uPlace * vec4(position, 1.0)).xyz;
          vNormal = mat3(uPlace) * normal;
          vTwin = aTwin;
          float down = ${TOP.toFixed(1)} - vAt.y;
          vec3 p = vAt;
          if (aTwin > 0.5) {
            p.y = ${TOP.toFixed(1)} + down * 0.62;
            // Broken up by the waves, more the further it is from the thing itself.
            p.x += (sin(down * 1.9 + uTime * 1.5 + p.z * 0.2) * 0.42 + sin(down * 0.8 - uTime * 0.9) * 0.6) * min(down * 0.5, 1.5);
          }
          vec4 world = modelMatrix * vec4(p, 1.0);
          vWet = wetTo(p, world);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uEye;
        varying vec3 vAt, vNormal, vOwn;
        varying float vTwin, vWet;
        ${WATER}
        ${noise(3)}
        void main() {
          vec3 look = normalize(vAt - uEye);
          vec3 n = unit(vNormal);
          if (dot(n, look) > 0.0) n = -n;
          float down = max(TOP - vAt.y, -4.0);
          float grain = noise3(vOwn * vec3(3.0, 2.2, 0.35)), blot = fbm(vAt * 0.55);
          vec3 wood = mix(vec3(0.10, 0.060, 0.036), vec3(0.34, 0.21, 0.12), 0.25 * grain + 0.75 * blot);
          // Weed, thickest just under the surface.
          float weed = smoothstep(0.40, 0.62, blot + 0.22 * exp(-down * 0.7));
          wood = mix(wood, vec3(0.085, 0.16, 0.070) * (0.6 + grain), weed * 0.8);
          vec3 around = mix(uLow + uMid * 0.8, uHigh, 0.5 + 0.5 * n.y);
          vec3 color = wood * (around * 1.1 + uBeam * (0.10 + 1.1 * net(vAt)) * (0.35 + 0.65 * max(n.y + 0.5, 0.0)));
          // Round, with the light coming from the open water.
          color *= 0.45 + 0.75 * smoothstep(-0.9, 0.7, -n.x * 0.8 + n.z * 0.35);
          // Light creeping round its edge from above.
          color += (uHigh * 0.5 + uSky * 0.16) * exp(-down * 1.5);
          vec3 to = vec3(${LAMP_OVER.map((v) => v.toFixed(1)).join(", ")}) - vAt;
          color += wood * vec3(1.0, 0.52, 0.18) * uNight * 150.0 / (30.0 + dot(to, to));
          float whole = mix(1.0, 0.62 * exp(-down * 0.34) * smoothstep(0.30, 0.55, noise3(vec3(vAt.xz * 0.35, down * 0.9 - uTime * 0.6)) + 0.3), vTwin);
          gl_FragColor = vec4(seen(color, look, vWet * 0.72), whole);
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    root.add(mesh);
    return mesh;
  };
  const afloat = new Matrix4();
  const meshes = [make(mirrored(hull()), afloat), make(mirrored(posts()), new Matrix4())];
  let [rolling, tipping] = [false, false];
  const [turn, lean, at, one] = [new Quaternion(), new Euler(), new Vector3(), new Vector3(1, 1, 1)];
  return {
    root,
    /** Where the canoe is, for what you hear of it. */
    canoe: at,
    /** True once, each time it has rolled as far as it goes. */
    tipped(): boolean {
      const was = tipping;
      tipping = false;
      return was;
    },
    update(time: number): void {
      const way = Math.cos(time * 1.07) > 0;
      if (way !== rolling) tipping = true;
      rolling = way;
      // It still rides the waves up there, pulling at its rope.
      lean.set(0.018 * Math.sin(time * 0.8 + 1), CANOE_TURN + 0.05 * Math.sin(time * 0.23), 0.07 * Math.sin(time * 1.07));
      at.set(CANOE.x + 0.5 * Math.sin(time * 0.37), TOP + 0.22 * Math.sin(time * 0.9), CANOE.z + 0.4 * Math.sin(time * 0.29 + 1));
      afloat.compose(at, turn.setFromEuler(lean), one);
    },
    dispose(): void {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
};
