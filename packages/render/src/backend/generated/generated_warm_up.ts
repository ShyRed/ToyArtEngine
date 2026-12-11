/**
 * Warm-up draws of the generated materials (M11 contract §11.8, invariant 6): generated content
 * appears Frames after its Level loaded, when the pool's results arrive, and the first draw of
 * each generated material variant compiles its programs on the main thread (hundreds of ms per
 * variant in SwiftShader), long after the Level prewarm. While a Level with `recipe` or `kitGrid`
 * Entities prewarms, render therefore adds one invisible draw per Material Family and variant
 * (`generated` on a `Mesh`, `generatedInstanced` on an `InstancedMesh`, both casting shadows), so
 * the prewarm compiles every program generated content can need before the Level counts as ready.
 *
 * Each draw is one degenerate triangle (zero area, no pixels) with the attribute layout of a real
 * generated draw, never frustum culled; all are removed when the prewarm settles.
 *
 * @module
 */

import { MATERIAL_FAMILIES } from "@toyart/style";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import { type ThreeWithExtras, withExtras } from "../particles/three_extras.ts";
import type { Scene, ThreeModule } from "../three_types.ts";
import { neutralToyDetail, TOY_DETAIL_ATTRIBUTE } from "../materials/toy_attributes.ts";
import {
  GENERATED_SWAY_ATTRIBUTE,
  INSTANCE_ORIGIN_ATTRIBUTE,
  INSTANCE_TINT_ATTRIBUTE,
} from "./generated_vertex.ts";
import { OWNER_STATE_ATTRIBUTE, OWNER_STATE_FLOATS } from "./generated_attributes.ts";

/** What the warm-up draws need from the backend. */
export interface GeneratedWarmUpContext {
  readonly three: ThreeModule;
  readonly scene: Scene;
  readonly materials: GeneratedMaterialSource;
}

/** The warm-up draws added to the scene; `remove()` takes them out and frees them. */
export interface GeneratedWarmUp {
  /** Draws added: one per Material Family and variant. */
  readonly draws: number;
  remove(): void;
}

/** One degenerate triangle with every attribute a generated draw has. */
function warmUpGeometry(three: ThreeWithExtras, instanced: boolean) {
  const geometry = new three.BufferGeometry();
  const T = three as unknown as {
    BufferAttribute: new (array: ArrayLike<number>, itemSize: number) => unknown;
    InstancedBufferAttribute: new (array: ArrayLike<number>, itemSize: number) => unknown;
  };
  const normal = new T.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3);
  geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(9), 3) as never);
  geometry.setAttribute("normal", normal as never);
  if (!instanced) {
    // The attribute layout of drawGeometry: instanced draws leave these out.
    geometry.setAttribute("outlineNormal", normal as never);
    geometry.setAttribute("uv", new T.BufferAttribute(new Float32Array(6), 2) as never);
    geometry.setAttribute(
      TOY_DETAIL_ATTRIBUTE,
      new T.BufferAttribute(neutralToyDetail(3), 4) as never,
    );
  }
  geometry.setAttribute("color", new T.BufferAttribute(new Float32Array(9), 3) as never);
  geometry.setAttribute(
    GENERATED_SWAY_ATTRIBUTE,
    new T.BufferAttribute(new Float32Array(3), 1) as never,
  );
  (geometry as unknown as { setIndex(index: unknown): void }).setIndex(
    new T.BufferAttribute(new Uint16Array([0, 1, 2]), 1),
  );
  if (instanced) {
    geometry.setAttribute(
      INSTANCE_TINT_ATTRIBUTE,
      new T.InstancedBufferAttribute(new Float32Array(2), 2) as never,
    );
    geometry.setAttribute(
      INSTANCE_ORIGIN_ATTRIBUTE,
      new T.InstancedBufferAttribute(new Float32Array(3), 3) as never,
    );
    geometry.setAttribute(
      OWNER_STATE_ATTRIBUTE,
      new T.InstancedBufferAttribute(
        new Float32Array(OWNER_STATE_FLOATS),
        OWNER_STATE_FLOATS,
      ) as never,
    );
  }
  return geometry;
}

/** Adds the warm-up draws of every Material Family to `scene`. */
export function addGeneratedWarmUp(context: GeneratedWarmUpContext): GeneratedWarmUp {
  const three = withExtras(context.three);
  const added: { mesh: { removeFromParent(): void }; dispose(): void }[] = [];
  for (const family of MATERIAL_FAMILIES) {
    for (const instanced of [false, true]) {
      const geometry = warmUpGeometry(three, instanced);
      // A warm-up draw binds no Texture Bake: it compiles pipelines and draws no pixel.
      const material = context.materials.acquire(family, instanced, null, "warmUp");
      const mesh = instanced
        ? new three.InstancedMesh(geometry, material, 1)
        : new three.Mesh(geometry, material);
      mesh.name = `generated:warmUp:${family}:${instanced ? "instanced" : "static"}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      (mesh as unknown as { frustumCulled: boolean }).frustumCulled = false;
      context.scene.add(mesh as never);
      added.push({
        mesh,
        dispose: () => {
          geometry.dispose();
          context.materials.release(material, "warmUp");
        },
      });
    }
  }
  return {
    draws: added.length,
    remove() {
      for (const item of added.splice(0)) {
        item.mesh.removeFromParent();
        item.dispose();
      }
    },
  };
}
