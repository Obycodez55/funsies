import {
  AdditiveBlending,
  BackSide,
  Camera,
  Color,
  Data3DTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RedFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderTarget,
  type MeshStandardMaterial,
  type PointsMaterial,
  type Texture,
  type WebGLRenderer,
} from "three";

/** Towards the sun. The camera never turns, so this holds in view space too. */
export const SUN_DIRECTION = new Vector3(-50, 40, 75).normalize();

/** Seconds, shared by everything here that moves. */
export type Clock = { value: number };

const NOISE_SIZE = 64;

/**
 * Random values on a repeating grid, looked up instead of worked out: every
 * surface here needs a dozen or more of them for each pixel. Anything using
 * `noise()` needs this as its `uNoise`.
 */
export const NOISE_MAP = {
  value: (() => {
    const values = new Uint16Array(NOISE_SIZE ** 3);
    let seed = 1;
    for (let i = 0; i < values.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      values[i] = DataUtils.toHalfFloat((seed >>> 8) / 0xffffff);
    }
    const texture = new Data3DTexture(values, NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
    texture.format = RedFormat;
    texture.type = HalfFloatType;
    texture.minFilter = texture.magFilter = LinearFilter;
    texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  })(),
};

const NOISE = /* glsl */ `
  uniform highp sampler3D uNoise;
  float hash31(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    return texture(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / NOISE_SIZE.0).r;
  }
  float fbm(vec3 p) {
    float sum = 0.0, size = 0.5;
    for (int i = 0; i < OCTAVES; i++) { sum += size * noise3(p); p = p * 2.03 + 17.1; size *= 0.5; }
    return sum;
  }
`;
export const noise = (octaves: number): string => NOISE.replace("OCTAVES", String(octaves)).replace("NOISE_SIZE", String(NOISE_SIZE));

const SHELL_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vCentre;
  varying float vRadius;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vCentre = modelMatrix[3].xyz;
    vRadius = length(modelMatrix[0].xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

export interface PlanetLook {
  /** Colour of the air, seen edge-on. */
  haze: number;
  hazeAmount: number;
  /** Fine grain the texture is too small to hold: stretched along the bands for gas giants. */
  grain: number;
  banded?: boolean;
  /** How far the clouds shear along their bands, as a share of the way round. */
  flow?: number;
  /** Earth only. */
  clouds?: Texture;
  lights?: Texture;
  /** Towards the sun, if it can change. */
  sun?: { value: Vector3 };
  /** 0 from space, up to 1 as the ground nears: brings in detail the pictures are too small for. */
  close?: { value: number };
  /** Brightens or fades the air around it. */
  air?: { value: number };
}

/** Adds air, fine detail, moving clouds and city lights to a planet's own material. */
export const dressPlanet = (material: MeshStandardMaterial, look: PlanetLook, clock: Clock): void => {
  const earth = look.clouds && look.lights;
  for (const texture of [material.map, look.clouds, look.lights]) if (texture) texture.wrapS = RepeatWrapping;
  material.customProgramCacheKey = () => `planet-${!!earth}-${!!look.banded}-${!!look.flow}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: clock,
      uNoise: NOISE_MAP,
      uHaze: { value: new Color(look.haze).multiplyScalar(look.hazeAmount) },
      uGrain: { value: look.grain },
      uFlow: { value: look.flow ?? 0 },
      uClouds: { value: look.clouds ?? null },
      uLights: { value: look.lights ?? null },
      uSun: look.sun ?? { value: SUN_DIRECTION },
      uClose: look.close ?? { value: 0 },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vUnit;\nvarying vec3 vSmooth;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvUnit = position;\nvSmooth = normalize(normalMatrix * normal);");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vUnit;
        varying vec3 vSmooth;
        uniform float uTime, uGrain, uFlow, uClose;
        uniform vec3 uHaze, uSun;
        uniform sampler2D uClouds, uLights;
        ${noise(3)}`,
      )
      .replace(
        "#include <map_fragment>",
        `
        ${look.flow ? `
        // Neighbouring bands blow opposite ways. Two copies half a beat apart
        // fade into each other, so they can drift for ever without smearing.
        float wind = sin(vMapUv.y * 44.0) * uFlow;
        float beat = uTime * 0.05;
        vec2 early = vMapUv + vec2(wind * (fract(beat) - 0.5), 0.0);
        vec2 late = vMapUv + vec2(wind * (fract(beat + 0.5) - 0.5), 0.0);
        vec4 surface = mix(texture2D(map, early), texture2D(map, late), abs(fract(beat) * 2.0 - 1.0));
        ` : "vec4 surface = texture2D(map, vMapUv);"}
        float speck = fbm(vUnit * ${look.banded ? "vec3(14.0, 90.0, 14.0)" : "70.0"}) - 0.44;
        surface.rgb *= 1.0 + speck * uGrain;
        ${earth ? `
        float ocean = smoothstep(0.015, 0.07, surface.b - surface.r * 1.15);
        surface.rgb = mix(surface.rgb * 1.15, vec3(0.003, 0.013, 0.031) + surface.rgb * 0.08, ocean);
        vec2 drift = vMapUv + vec2(uTime * 0.0007, 0.0);
        float wisp = 0.75 + 0.6 * fbm(vUnit * 38.0 + uTime * 0.01);
        float cloud = clamp(texture2D(uClouds, drift).r * wisp * 1.6 - 0.05, 0.0, 1.0);
        float shade = texture2D(uClouds, drift + vec2(-0.004, 0.003)).r;
        surface.rgb *= 1.0 - 0.55 * shade * (1.0 - cloud);
        surface.rgb = mix(surface.rgb, vec3(0.92, 0.95, 1.0), cloud);
        ` : ""}
        diffuseColor *= surface;
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        ${earth ? "roughnessFactor = mix(0.95, 0.5, ocean * (1.0 - cloud));" : ""}`,
      )
      .replace(
        "#include <opaque_fragment>",
        `
        vec3 smoothNormal = normalize(vSmooth);
        float height = dot(smoothNormal, uSun);
        float edge = 1.0 - max(dot(smoothNormal, normalize(vViewPosition)), 0.0);
        float day = smoothstep(-0.18, 0.4, height);
        // Low sun shines through more air, so it reddens before it goes.
        outgoingLight *= mix(vec3(1.0), vec3(1.3, 0.86, 0.62), exp(-height * height * 26.0) * min(uHaze.r + uHaze.b, 1.0));
        ${earth ? `
        vec3 city = texture2D(uLights, vMapUv).rgb;
        if (uClose > 0.0) {
          // Up close, each blur of light breaks into streets, and cloud shows by starlight.
          float streets = pow(noise3(vUnit * 900.0), 3.0) * 5.0 + pow(noise3(vUnit * 2300.0), 4.0) * 7.0;
          city *= mix(1.0, sqrt(streets), uClose * 0.85);
          float billow = fbm(vUnit * 130.0) + 0.5 * fbm(vUnit * 420.0);
          float veil = smoothstep(0.35, 0.95, cloud * 0.9 + billow - 0.30);
          outgoingLight += vec3(0.030, 0.038, 0.075) * veil * uClose * (0.4 + billow);
        }
        outgoingLight += city * city * vec3(3.4, 2.3, 1.1) * (1.0 - smoothstep(-0.16, 0.1, height)) * (1.0 - cloud * 0.85);
        ` : ""}
        outgoingLight += uHaze * (0.05 + pow(edge, 3.2)) * day;
        #include <opaque_fragment>`,
      );
  };
};

/**
 * The glow of air past a planet's edge. A slightly larger ball drawn inside out:
 * the planet covers its middle, leaving a thin ring that fades into space.
 */
export const createAtmosphere = (geometry: SphereGeometry, color: number, amount: number, thickness: number, sun = { value: SUN_DIRECTION }, glow = { value: 1 }): Mesh => {
  const material = new ShaderMaterial({
    side: BackSide,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: new Color(color).multiplyScalar(amount) },
      uThickness: { value: thickness },
      uSun: sun,
      uGlow: glow,
    },
    vertexShader: SHELL_VERTEX,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uSun;
      uniform float uThickness, uGlow;
      varying vec3 vWorld;
      varying vec3 vCentre;
      varying float vRadius;
      void main() {
        vec3 ray = normalize(vWorld - cameraPosition);
        vec3 nearest = cameraPosition + ray * dot(vCentre - cameraPosition, ray) - vCentre;
        float ground = vRadius / (1.0 + uThickness);
        float up = clamp((length(nearest) - ground) / (vRadius - ground), 0.0, 1.0);
        float lit = smoothstep(-0.3, 0.65, dot(normalize(nearest), uSun));
        gl_FragColor = vec4(uColor * uGlow * exp(-up * 4.5) * (1.0 - up) * lit, 1.0);
      }`,
  });
  const shell = new Mesh(geometry, material);
  shell.scale.setScalar(1 + thickness);
  return shell;
};

/** The Sun: a boiling surface, and a corona that reaches well past it. */
export const createSun = (geometry: SphereGeometry, map: Texture, clock: Clock): { surface: Mesh; corona: Mesh } => {
  map.wrapS = RepeatWrapping;
  const surface = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms: { uMap: { value: map }, uTime: clock, uNoise: NOISE_MAP },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vUnit;
        varying vec3 vSmooth;
        varying vec3 vToEye;
        void main() {
          vUv = uv;
          vUnit = position;
          vSmooth = normalize(normalMatrix * normal);
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vToEye = -view.xyz;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vUnit;
        varying vec3 vSmooth;
        varying vec3 vToEye;
        ${noise(4)}
        void main() {
          vec3 p = vUnit * 5.0;
          float slow = fbm(p + uTime * 0.05);
          float cells = fbm(p * 5.0 + slow * 3.0 - uTime * 0.12);
          vec3 base = texture2D(uMap, vUv + (slow - 0.5) * 0.012).rgb;
          float heat = dot(base, vec3(0.5, 0.4, 0.1)) * 1.1 + (cells - 0.45) * 1.0 + (slow - 0.45) * 0.9;
          vec3 color = mix(vec3(0.16, 0.014, 0.001), vec3(0.62, 0.13, 0.012), smoothstep(0.05, 0.55, heat));
          color = mix(color, vec3(1.0, 0.46, 0.10), smoothstep(0.5, 1.05, heat));
          float facing = max(dot(normalize(vSmooth), normalize(vToEye)), 0.0);
          color *= 0.5 + 0.55 * pow(facing, 0.6);
          color += vec3(0.6, 0.15, 0.02) * pow(1.0 - facing, 3.5);
          gl_FragColor = vec4(color, 1.0);
        }`,
    }),
  );
  const reach = 2.6;
  const corona = new Mesh(
    geometry,
    new ShaderMaterial({
      side: BackSide,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: clock, uNoise: NOISE_MAP },
      vertexShader: SHELL_VERTEX,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorld;
        varying vec3 vCentre;
        varying float vRadius;
        ${noise(4)}
        void main() {
          vec3 ray = normalize(vWorld - cameraPosition);
          vec3 nearest = cameraPosition + ray * dot(vCentre - cameraPosition, ray) - vCentre;
          float ground = vRadius / ${reach.toFixed(1)};
          float up = clamp((length(nearest) - ground) / (vRadius - ground), 0.0, 1.0);
          vec3 around = normalize(nearest);
          float streams = fbm(around * 5.0 + vec3(0.0, 0.0, uTime * 0.03 - up * 1.2));
          float fine = fbm(around * 17.0 - vec3(0.0, 0.0, uTime * 0.05 + up));
          float glow = exp(-up * (13.0 - 11.0 * streams)) * (0.55 + 0.9 * fine) + 0.10 * exp(-up * 3.0);
          float fade = (1.0 - up) * (1.0 - up);
          gl_FragColor = vec4(mix(vec3(0.62, 0.17, 0.03), vec3(0.42, 0.12, 0.025), up) * glow * fade, 1.0);
        }`,
    }),
  );
  corona.scale.setScalar(reach);
  surface.add(corona);
  return { surface, corona };
};

const SKY_MAPPING = /* glsl */ `
  const float PI = 3.14159265;
  vec3 toDirection(vec2 uv) {
    float across = (uv.x - 0.5) * PI * 0.72, up = (uv.y - 0.5) * PI * 0.5;
    return vec3(sin(across) * cos(up), sin(up), -cos(across) * cos(up));
  }
  vec2 toUv(vec3 d) { return vec2(atan(d.x, -d.z) / (PI * 0.72) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / (PI * 0.5) + 0.5); }
`;

/** Which way the Milky Way lies: at right angles to this. */
export const GALAXY_POLE = new Vector3(-0.42, 0.88, 0.2).normalize();

const SKY_STRIPS = 16;

/** The Milky Way: starlight too faint to tell apart, and the dust in front of it. Painted once at the start, so it costs nothing after. */
export const createNebula = (renderer: WebGLRenderer, width: number, light = { value: 1 }): { material: ShaderMaterial; painted: Promise<void>; dispose(): void } => {
  const height = width / 2;
  const target = new WebGLRenderTarget(width, height, {
    depthBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  });
  const paint = new ShaderMaterial({
    uniforms: { uNoise: NOISE_MAP },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      ${noise(6)}
      ${SKY_MAPPING}
      void main() {
        vec3 d = toDirection(vUv);
        vec3 q = d * 4.0 + 4.0;
        vec3 curl = vec3(fbm(q), fbm(q + 5.2), fbm(q + 9.7)) - 0.5;
        float off = dot(d, vec3(${GALAXY_POLE.toArray().map((v) => v.toFixed(4)).join(", ")})) + curl.x * 0.10;
        float band = exp(-off * off * 38.0);
        float core = exp(-off * off * 190.0);
        float clouds = fbm(q * 2.6 + curl * 1.6);
        float fine = fbm(q * 9.0 + curl * 3.0 + 3.0);
        float dust = smoothstep(0.42, 0.62, fbm(q * 3.4 + curl * 2.6 + 20.0) + core * 0.10);
        vec3 color = vec3(0.0011, 0.0014, 0.0024);
        color += vec3(0.020, 0.023, 0.032) * band * smoothstep(0.2, 0.75, clouds) * (0.5 + fine);
        color += vec3(0.058, 0.044, 0.032) * core * smoothstep(0.25, 0.7, clouds) * (0.4 + 1.2 * fine);
        // The odd glowing gas cloud.
        color += vec3(0.026, 0.007, 0.009) * band * smoothstep(0.60, 0.78, fbm(q * 7.5 + 31.0)) * (0.3 + fine);
        color *= 1.0 - 0.82 * dust * band;
        // Stored as a square root, with a little noise, so dark gradients don't band.
        gl_FragColor = vec4(sqrt(color) + (hash31(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0, 1.0);
      }`,
  });
  // Painting it all in one go can hang a weak graphics card, so it is prepared in
  // the background and then painted a strip at a time.
  let disposed = false;
  const canvas = new Mesh(new PlaneGeometry(2, 2), paint);
  canvas.frustumCulled = false;
  const easel = new Scene().add(canvas);
  const eye = new Camera();
  const withTarget = <T>(run: () => T): T => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    const result = run();
    renderer.setRenderTarget(before);
    return result;
  };
  const paintSky = async (): Promise<void> => {
    await withTarget(() => renderer.compileAsync(easel, eye));
    const strip = height / SKY_STRIPS;
    target.scissorTest = true;
    for (let i = 0; i < SKY_STRIPS && !disposed; i++) {
      target.scissor.set(0, i * strip, width, strip);
      withTarget(() => renderer.render(easel, eye));
      await new Promise((resolve) => setTimeout(resolve, 8));
    }
    canvas.geometry.dispose();
    paint.dispose();
  };

  return {
    material: new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { uSky: { value: target.texture }, uLight: light },
      vertexShader:
        "varying vec3 vDirection; void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform sampler2D uSky;
        uniform float uLight;
        varying vec3 vDirection;
        ${SKY_MAPPING}
        void main() {
          vec3 root = texture2D(uSky, toUv(normalize(vDirection))).rgb;
          gl_FragColor = vec4(root * root * uLight, 1.0);
        }`,
    }),
    painted: paintSky(),
    dispose: () => {
      disposed = true;
      target.dispose();
    },
  };
};

/** Stone in place of a stretched photo: mottled colour, grit, pits, and paler dust on top. */
export const dressRock = (material: MeshStandardMaterial, clock: Clock): void => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.uniforms.uNoise = NOISE_MAP;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
varying vec3 vStone;
varying float vTone;
varying float vHeat;
#ifdef USE_INSTANCING
  attribute float aHeat;
#endif
uniform float uTime;
// Small rubble tumbles by itself; the big rocks are turned from outside.
vec3 tumble(vec3 v, float seed) {
  float angle = uTime * (0.2 + 0.8 * fract(seed * 5.7));
  vec3 axis = normalize(vec3(fract(seed * 3.1), fract(seed * 7.9), fract(seed * 11.3)) - 0.5 + 0.001);
  return v * cos(angle) + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - cos(angle));
}`)
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        #ifdef USE_INSTANCING
          float seed = fract(float(gl_InstanceID) * 0.754877 + 0.31);
          objectNormal = tumble(objectNormal, seed);
        #endif`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vStone = position;
        vTone = fract(modelMatrix[0].x * 7.3 + modelMatrix[1].y * 3.1);
        vHeat = 0.0;
        #ifdef USE_INSTANCING
          vHeat = aHeat;
          vTone = seed;
          transformed = tumble(transformed, seed);
        #endif
        vStone += vTone * 9.0;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vStone;
        varying float vTone;
        varying float vHeat;
        ${noise(4)}
        float stoneHeight;`,
      )
      .replace(
        "#include <map_fragment>",
        `
        float patches = fbm(vStone * 2.1);
        float grit = fbm(vStone * 13.0);
        float pits = smoothstep(0.30, 0.42, noise3(vStone * 6.5));
        stoneHeight = patches * 0.10 + grit * 0.055 + pits * 0.03;
        vec3 stone = mix(vec3(0.115, 0.095, 0.085), vec3(0.34, 0.29, 0.245), smoothstep(0.28, 0.66, patches));
        stone = mix(stone, vec3(0.36, 0.20, 0.115), smoothstep(0.5, 0.68, fbm(vStone * 3.3 + 7.0)) * 0.55);
        stone *= (0.55 + 0.95 * grit) * (0.72 + 0.28 * pits) * (0.82 + 0.4 * vTone);
        diffuseColor.rgb *= stone * 1.05;
        `,
      )
      // Light bounced off everything around, so no rock is ever a black hole.
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * vec3(0.12, 0.135, 0.17) + vec3(1.9, 0.5, 0.09) * vHeat * (0.35 + 1.3 * grit);")
      .replace(
        "#include <normal_fragment_maps>",
        `
        {
          vec3 across = dFdx(vViewPosition), down = dFdy(vViewPosition);
          vec3 r1 = cross(down, normal), r2 = cross(normal, across);
          float area = dot(across, r1);
          // Keep the relief in proportion, whatever size the rock is.
          float scale = length(across) / max(length(dFdx(vStone)), 1e-6);
          vec3 slope = sign(area) * (dFdx(stoneHeight) * r1 + dFdy(stoneHeight) * r2) * min(scale, 20.0) * 1.15;
          normal = normalize(abs(area) * normal + slope);
        }`,
      );
  };
};

/** Lets motes wander instead of hanging still, and twinkle as they turn. */
export const driftPoints = (material: PointsMaterial, clock: Clock, wander: number): void => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying float vTwinkle;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec3 seed = fract(position * vec3(12.9, 78.2, 37.7)) * 6.283;
        transformed += sin(uTime * (0.08 + 0.1 * fract(seed.yzx)) + seed) * ${wander.toFixed(2)};
        vTwinkle = 0.65 + 0.35 * sin(uTime * (0.5 + fract(seed.x) * 1.3) + seed.y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vTwinkle;")
      .replace("#include <map_particle_fragment>", "#include <map_particle_fragment>\ndiffuseColor.a *= vTwinkle;");
  };
  material.customProgramCacheKey = () => `drift-${wander}`;
};
