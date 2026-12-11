/**
 * The far cascade caster filter (PERF-16; M23 contract §5.2, ADR 0143): a render-object function
 * installed around the last shadow cascade's `renderShadow` only, which skips a caster whose world
 * bounding radius ({@link casterRadiusM}) is under {@link FarCasterFilter.minRadiusM}. Small
 * casters keep their shadow in the near cascade; in the far one they would cover a few texels.
 *
 * three 0.187's `ShadowNode.updateShadow` installs the shadow render-object function (the one
 * that tests `castShadow`) and then calls `renderShadow(frame)`. The wrapper reads that function,
 * installs its own filtering function for the call, forwards every kept object to it, and restores
 * it afterwards, so nothing in three changes and every other render sees no filter.
 *
 * - A mesh without a geometry bounding sphere is kept (never computed here: it would allocate).
 * - The largest instance scale of an instanced batch is `userData.toyartMaxInstanceScale`
 *   (written when its instance data is built); a mesh without it counts as 1.
 * - The world scale is the longest basis column of `matrixWorld`, read from its elements.
 * - With `minRadiusM` 0 (Quality `low`, one cascade, a texel setting of 0) the original
 *   `renderShadow` runs untouched.
 *
 * Allocation-free per Frame (I4): the wrapper and the filtering function are made once.
 *
 * @module
 */

import { casterRadiusM } from "../../shadows/caster_radius.ts";
import { MAX_INSTANCE_SCALE_KEY } from "../generated/instance_data.ts";

export { MAX_INSTANCE_SCALE_KEY };

/** The object fields the filter reads (a three.js `Object3D`, structurally). */
export interface FilteredCaster {
  readonly matrixWorld: { readonly elements: ArrayLike<number> };
  readonly userData: Record<string, unknown>;
}

/** The geometry fields the filter reads. */
export interface FilteredGeometry {
  readonly boundingSphere: { readonly radius: number } | null;
}

/** three 0.187's render-object function (`Renderer.setRenderObjectFunction`). */
export type RenderObjectFunction = (
  object: FilteredCaster,
  scene: unknown,
  camera: unknown,
  geometry: FilteredGeometry,
  material: unknown,
  group: unknown,
  lightsNode: unknown,
  clippingContext: unknown,
  passId: unknown,
) => void;

/** The renderer members the filter uses (three 0.187 `Renderer`). */
export interface RenderObjectHost {
  getRenderObjectFunction(): RenderObjectFunction | null;
  setRenderObjectFunction(fn: RenderObjectFunction | null): void;
}

/** A shadow node whose `renderShadow(frame)` the filter wraps (three 0.187 `ShadowNode`). */
export interface WrappableShadowNode {
  renderShadow(frame: { readonly renderer: RenderObjectHost }): void;
}

/** The world bounding radius of `object` drawn with `geometry`, or -1 when it has no sphere. */
export function casterWorldRadius(object: FilteredCaster, geometry: FilteredGeometry): number {
  const sphere = geometry?.boundingSphere;
  if (sphere === null || sphere === undefined) return -1;
  const e = object.matrixWorld.elements;
  const sx = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
  const sy = e[4] * e[4] + e[5] * e[5] + e[6] * e[6];
  const sz = e[8] * e[8] + e[9] * e[9] + e[10] * e[10];
  const instanceScale = object.userData[MAX_INSTANCE_SCALE_KEY];
  return casterRadiusM(
    sphere.radius,
    Math.sqrt(Math.max(sx, sy, sz)),
    typeof instanceScale === "number" ? instanceScale : 1,
  );
}

/** The filter of one cascade set (see the module doc). */
export class FarCasterFilter {
  /** Casters with a smaller world radius are skipped in the wrapped render; 0 filters nothing. */
  minRadiusM = 0;
  /** Casters skipped since the last {@link FarCasterFilter.resetCounts} (tests, debugging). */
  skipped = 0;
  /** Casters forwarded since the last {@link FarCasterFilter.resetCounts}. */
  kept = 0;
  /** The shadow render-object function of the wrapped call (null outside it). */
  #inner: RenderObjectFunction | null = null;
  readonly #filter: RenderObjectFunction;

  constructor() {
    this.#filter = (
      object,
      scene,
      camera,
      geometry,
      material,
      group,
      lightsNode,
      clippingContext,
      passId,
    ) => {
      const inner = this.#inner;
      if (inner === null) return;
      const radius = casterWorldRadius(object, geometry);
      if (radius >= 0 && radius < this.minRadiusM) {
        this.skipped++;
        return;
      }
      this.kept++;
      inner(object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId);
    };
  }

  /** Wraps `node.renderShadow` (once per node; the far cascade's node only). */
  install(node: WrappableShadowNode): void {
    const original = node.renderShadow;
    node.renderShadow = (frame) => {
      const renderer = frame.renderer;
      const inner = renderer.getRenderObjectFunction();
      if (!(this.minRadiusM > 0) || inner === null) {
        original.call(node, frame);
        return;
      }
      this.#inner = inner;
      renderer.setRenderObjectFunction(this.#filter);
      try {
        original.call(node, frame);
      } finally {
        renderer.setRenderObjectFunction(inner);
        this.#inner = null;
      }
    };
  }

  /** Zeroes {@link FarCasterFilter.skipped} and {@link FarCasterFilter.kept}. */
  resetCounts(): void {
    this.skipped = 0;
    this.kept = 0;
  }
}
