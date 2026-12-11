/**
 * Two shadow cascades for the key light (REN-36; M21 contract §8.1): three's `CSMShadowNode`
 * assigned to `light.shadow.shadowNode`, with the practical split at `CASCADE_SPLIT_LAMBDA` over
 * `[near, SHADOW_FAR_M]`, texel-snapped cascades (three snaps each cascade's centre to its texel
 * grid) and a blend band between them (`fade`).
 *
 * three builds the cascades' placeholder lights at the node's first build, cloning the key light's
 * shadow. The subclass made by {@link createCascades} then gives every cascade the §8.1 bias (one
 * value per cascade, not three's `bias × (i + 1)`), the shadow filter (PCSS at `ultra`) and a far
 * plane that covers the light margin. Per Frame, {@link KeyLightCascades.update} copies the style's
 * shadow intensity and softness onto the cascades, sets each cascade's normal bias from its texel
 * size and recomputes the splits only when the camera's projection changed: uniforms and light
 * placement only, never a rebuild (§0.1).
 *
 * - Since M23 (§5.2, ADR 0143): the last cascade's ShadowNode renders through a
 *   {@link FarCasterFilter} that skips casters under `shadowFarCasterTexels` far-cascade texels
 *   (diameter); `update` sets its minimum radius from that cascade's ortho width and map size.
 *   With one cascade nothing is filtered.
 * - Implementation note (stream I): three's `fade` blends cascades over a margin it derives from
 *   the cascade depth (about 10–25 %), not exactly the 10 % band of §8.1; the band is not a
 *   parameter of `CSMShadowNode` in three 0.187.
 * - Implementation note (stream I): the cascades follow the camera the scene pass builds them with
 *   (the Game camera); an editor View Override sees the Game camera's cascades.
 *
 * @module
 */

import {
  cascadeSplits,
  SHADOW_CASCADES,
  SHADOW_DEPTH_BIAS,
  SHADOW_FAR_M,
  shadowNormalBias,
} from "../../shadows/shadow_mode.ts";
import { farCasterMinRadiusM } from "../../shadows/caster_radius.ts";
import type { CsmShadowNode, CsmShadowNodeConstructor } from "../three_types_post.ts";
import { FarCasterFilter, type WrappableShadowNode } from "./far_caster_filter.ts";

/** Metres the cascade lights stand back from the cascade bounds toward the light. */
export const CASCADE_LIGHT_MARGIN_M = 40;
/** Far plane of every cascade's shadow camera, metres (margin plus the deepest cascade). */
export const CASCADE_SHADOW_FAR_M = CASCADE_LIGHT_MARGIN_M + 2 * SHADOW_FAR_M + 40;

/** The key light's shadow fields the cascades copy every Frame. */
export interface KeyShadowView {
  readonly intensity: number;
  readonly radius: number;
}

/** The camera fields that change the cascade splits. */
interface ProjectionView {
  readonly fov?: number;
  readonly aspect?: number;
  readonly near?: number;
  readonly far?: number;
  readonly zoom?: number;
}

/** The private `CSMShadowNode` members the subclass extends (pinned to three 0.187). */
interface CsmInternals extends CsmShadowNode {
  _init(builder: unknown): void;
  readonly _shadowNodes: readonly ({ dispose(): void } & WrappableShadowNode)[];
}

/** The cascades of one key light (see the module doc). */
export interface KeyLightCascades {
  /** The node to assign to `light.shadow.shadowNode`. */
  readonly node: CsmShadowNode;
  /** The far cascade's caster filter (M23 §5.2); installed at the node's first build. */
  readonly farCasters: FarCasterFilter;
  /**
   * Per Frame after the key light is placed: style values, normal bias, splits, and the far
   * cascade's minimum caster radius from `farCasterTexels` (`QualitySettings.shadowFarCasterTexels`,
   * default 0: no filtering). Allocation-free.
   */
  update(keyShadow: KeyShadowView, farCasterTexels?: number): void;
}

/**
 * Creates the cascades of `light` with three's `CSMShadowNode` class and the shadow filter of the
 * Quality Preset (null: three's PCF).
 */
export function createCascades(
  Csm: CsmShadowNodeConstructor,
  light: unknown,
  filterNode: unknown | null,
): KeyLightCascades {
  const Base = Csm as unknown as new (light: unknown, data: unknown) => CsmInternals;
  let disposed = false;
  const farCasters = new FarCasterFilter();
  class ToyCascades extends Base {
    override _init(builder: unknown): void {
      super._init(builder);
      for (const cascade of this.lights) {
        const shadow = cascade.shadow;
        shadow.bias = SHADOW_DEPTH_BIAS;
        shadow.camera.far = CASCADE_SHADOW_FAR_M;
        if (filterNode !== null) shadow.filterNode = filterNode;
      }
      const nodes = this._shadowNodes;
      if (nodes.length > 1) farCasters.install(nodes[nodes.length - 1]); // M23 §5.2
    }

    override dispose(): void {
      if (disposed) return; // three disposes it with the light's shadow; so may a mode change
      disposed = true;
      for (const shadowNode of this._shadowNodes) shadowNode.dispose();
      super.dispose();
    }
  }
  const node = new ToyCascades(light, {
    cascades: SHADOW_CASCADES,
    maxFar: SHADOW_FAR_M,
    mode: "custom",
    lightMargin: CASCADE_LIGHT_MARGIN_M,
    customSplitsCallback: (count: number, near: number, far: number, breaks: number[]) => {
      cascadeSplits(count, near, far, breaks);
    },
  });
  node.fade = true;
  const seen = { fov: NaN, aspect: NaN, near: NaN, far: NaN, zoom: NaN };
  return {
    node,
    farCasters,
    update(keyShadow, farCasterTexels = 0) {
      const lights = node.lights;
      if (lights.length === 0) return; // not built yet
      const camera = node.camera as ProjectionView | null;
      if (camera !== null && projectionChanged(seen, camera)) node.updateFrustums();
      for (let index = 0; index < lights.length; index++) {
        const shadow = lights[index].shadow;
        shadow.intensity = keyShadow.intensity;
        shadow.radius = keyShadow.radius;
        shadow.normalBias = shadowNormalBias(
          shadow.camera.right - shadow.camera.left,
          shadow.mapSize.width,
        );
      }
      const far = lights[lights.length - 1].shadow;
      farCasters.minRadiusM = lights.length > 1
        ? farCasterMinRadiusM(
          farCasterTexels,
          far.camera.right - far.camera.left,
          far.mapSize.width,
        )
        : 0;
    },
  };
}

/** True (and remembered) when the camera's projection inputs changed since the last call. */
function projectionChanged(
  seen: { fov: number; aspect: number; near: number; far: number; zoom: number },
  camera: ProjectionView,
): boolean {
  const fov = camera.fov ?? 0;
  const aspect = camera.aspect ?? 0;
  const near = camera.near ?? 0;
  const far = camera.far ?? 0;
  const zoom = camera.zoom ?? 1;
  if (
    seen.fov === fov && seen.aspect === aspect && seen.near === near && seen.far === far &&
    seen.zoom === zoom
  ) return false;
  seen.fov = fov;
  seen.aspect = aspect;
  seen.near = near;
  seen.far = far;
  seen.zoom = zoom;
  return true;
}
