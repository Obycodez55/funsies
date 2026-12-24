import { Vector2, type Material, type Texture, type WebGLRenderer, type WebGLRenderTarget } from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { BLOOM_RESOLUTION_SCALE } from "../shared/constants";
import type { BloomProfile } from "../shared/types";

const ACROSS = new Vector2(1, 0);
const DOWN = new Vector2(0, 1);

/**
 * Three's bloom, stopped one step early. The stock pass blends its glow back
 * into the full-size multisampled scene, which costs more than the blur itself.
 * This leaves the glow in `texture` for the finishing pass to add.
 */
export const createBloom = () => {
  const pass = new UnrealBloomPass(new Vector2(1, 1), 0, 0, 1);
  // One broken pixel, not a number or endless, would be blurred across everything and turn the
  // whole screen black. Read its bits: a comparison may be optimised away.
  const bright = pass.materialHighPassFilter;
  const reads = "vec4 texel = texture2D( tDiffuse, vUv );";
  if (!bright.fragmentShader.includes(reads)) throw new Error("three's bloom has changed: broken pixels would get through");
  bright.fragmentShader = bright.fragmentShader.replace(reads, `${reads}
    if (any(equal(floatBitsToUint(texel) & 0x7f800000u, uvec4(0x7f800000u)))) texel = vec4(0.0);`);
  const quad = new FullScreenQuad();
  const output = pass.renderTargetsHorizontal[0]!;

  const draw = (renderer: WebGLRenderer, material: Material, target: WebGLRenderTarget): void => {
    quad.material = material;
    renderer.setRenderTarget(target);
    quad.render(renderer);
  };

  return {
    texture: output.texture,
    materials: [pass.materialHighPassFilter, ...pass.separableBlurMaterials, pass.compositeMaterial] as Material[],

    setProfile({ strength, radius, threshold }: BloomProfile): void {
      pass.compositeMaterial.uniforms.bloomStrength!.value = strength;
      pass.compositeMaterial.uniforms.bloomRadius!.value = radius;
      pass.materialHighPassFilter.uniforms.luminosityThreshold!.value = threshold;
    },

    /** Takes the scene's size in device pixels; a blur doesn't need all of them. */
    setSize(width: number, height: number): void {
      pass.setSize(
        Math.max(1, Math.floor(width * BLOOM_RESOLUTION_SCALE)),
        Math.max(1, Math.floor(height * BLOOM_RESOLUTION_SCALE)),
      );
    },

    render(renderer: WebGLRenderer, scene: Texture): void {
      pass.materialHighPassFilter.uniforms.tDiffuse!.value = scene;
      draw(renderer, pass.materialHighPassFilter, pass.renderTargetBright);

      let source = pass.renderTargetBright;
      pass.separableBlurMaterials.forEach((blur, i) => {
        const across = pass.renderTargetsHorizontal[i]!;
        const down = pass.renderTargetsVertical[i]!;
        blur.uniforms.colorTexture!.value = source.texture;
        blur.uniforms.direction!.value = ACROSS;
        draw(renderer, blur, across);
        blur.uniforms.colorTexture!.value = across.texture;
        blur.uniforms.direction!.value = DOWN;
        draw(renderer, blur, down);
        source = down;
      });

      draw(renderer, pass.compositeMaterial, output);
    },

    dispose(): void {
      pass.dispose();
      quad.dispose();
    },
  };
};
