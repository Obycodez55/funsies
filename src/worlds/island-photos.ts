import { ImageBitmapLoader, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture, type WebGLRenderer } from "three";
import { IS_TOUCH } from "../shared/device";
import { clamp } from "../shared/math";

/**
 * Real sand, rock and bark, from Poly Haven (CC0). Each is two pictures: how
 * light or dark every grain is, and which way it faces. The colours stay with
 * the island, so the hour still lights everything alike.
 *
 * They come after the island is built and fade in over the drawn ones, so
 * nothing waits for them. If they never come, the drawn ones stay.
 */

const NAMES = ["Sand", "Damp", "Stone", "Cliff", "Bark"] as const;
/** The average brightness every picture was made to have. See `tone` in the shader. */
const MIDDLE = 0.22;
const FADE_SECONDS = 1.2;
/** Phones and small machines get pictures half as wide, a quarter of the memory. */
export const LIGHT_SET = IS_TOUCH || ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;

export const PHOTOS = /* glsl */ `
  uniform float uReal;
  ${NAMES.map((name) => `uniform sampler2D u${name}Tone, u${name}Bump;`).join("\n  ")}
  /** One picture laid flat. "along" and "down" are how far a pixel reaches, worked out before any branching. */
  #define TONE(map, at, along, down) (textureGrad(map, at, along, down).rgb * ${(1 / MIDDLE).toFixed(4)})
  #define BUMP(map, at, along, down) (textureGrad(map, at, along, down).rg * 2.0 - 1.0)
  /** One picture wrapped round a solid shape from three sides. "lean" is what to add to its normal. */
  void wrap(sampler2D tones, sampler2D bumps, vec3 at, vec3 along, vec3 down, vec3 normal, out vec3 tone, out vec3 lean) {
    vec3 side = pow(abs(normal), vec3(8.0));
    side = max(side / (side.x + side.y + side.z) - 0.16, 0.0);
    side /= side.x + side.y + side.z;
    tone = lean = vec3(0.0);
    const vec2 UP = vec2(1.0, -1.0);
    if (side.x > 0.0) {
      vec2 bump = BUMP(bumps, at.zy * UP, along.zy * UP, down.zy * UP);
      tone += side.x * TONE(tones, at.zy * UP, along.zy * UP, down.zy * UP);
      lean += side.x * vec3(0.0, bump.y, bump.x);
    }
    if (side.y > 0.0) {
      vec2 bump = BUMP(bumps, at.xz, along.xz, down.xz);
      tone += side.y * TONE(tones, at.xz, along.xz, down.xz);
      lean += side.y * vec3(bump.x, 0.0, -bump.y);
    }
    if (side.z > 0.0) {
      vec2 bump = BUMP(bumps, at.xy * UP, along.xy * UP, down.xy * UP);
      tone += side.z * TONE(tones, at.xy * UP, along.xy * UP, down.xy * UP);
      lean += side.z * vec3(bump, 0.0);
    }
  }`;

export interface Photos {
  uniforms: Record<string, { value: unknown }>;
  /** Fetches them, and hands them to the graphics chip one a frame. */
  load(renderer: WebGLRenderer): Promise<void>;
  /** Fades them in once they are all here. */
  tick(dt: number, seen: boolean): void;
  dispose(): void;
}

export const createPhotos = (): Photos => {
  const real = { value: 0 };
  const uniforms: Photos["uniforms"] = { uReal: real };
  const textures = NAMES.flatMap((name) => (["Tone", "Bump"] as const).map((part) => {
    const texture = new Texture();
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.colorSpace = part === "Tone" ? SRGBColorSpace : NoColorSpace;
    // Sand is seen at a slant; rock mostly face on.
    texture.anisotropy = name === "Sand" || name === "Damp" ? (LIGHT_SET ? 2 : 4) : 1;
    texture.flipY = false;
    uniforms[`u${name}${part}`] = { value: texture };
    return { texture, file: `/textures/island/${LIGHT_SET ? "light/" : ""}${name}-${part}.webp`.toLowerCase() };
  }));
  let here = false;
  let gone = false;

  const drop = (texture: Texture): void => {
    (texture.image as ImageBitmap | null)?.close?.();
    texture.dispose();
  };

  return {
    uniforms,
    async load(renderer) {
      const loader = new ImageBitmapLoader();
      // Exactly the numbers in the file: these are measurements as much as pictures.
      loader.setOptions({ colorSpaceConversion: "none", premultiplyAlpha: "none" });
      try {
        await Promise.all(textures.map(async ({ texture, file }) => {
          texture.image = await loader.loadAsync(file);
        }));
        for (const { texture } of textures) {
          if (gone) break;
          texture.needsUpdate = true;
          renderer.initTexture(texture);
          await new Promise((resolve) => window.setTimeout(resolve, 20));
        }
        here = true;
      } catch {
        // The drawn sand and rock do instead.
      }
      if (gone) for (const { texture } of textures) drop(texture);
    },
    tick(dt, seen) {
      if (here && real.value < 1) real.value = seen ? clamp(real.value + dt / FADE_SECONDS, 0, 1) : 1;
    },
    dispose() {
      gone = true;
      for (const { texture } of textures) drop(texture);
    },
  };
};
