/**
 * Applies the key light's shadow mode (REN-36; M21 contract §8.1) at the three moments it may
 * change: at start, on a Quality switch (step 2, before the new graphs build) and in the Level
 * warm-up when the Level's rig class differs. Never mid-play: a camera rig change during play keeps
 * the mode until the next Level load or Quality switch.
 *
 * The rig class is the rig that rendered the last Frame, or `openWorld` while the current Level
 * (the `level` Resource's document) has `settings.openWorld`.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { CameraRigName } from "../../camera/rig_defaults.ts";
import type { QualitySettings } from "../../quality.ts";
import { type ShadowMode, shadowMode, shadowRigOf } from "../../shadows/shadow_mode.ts";
import type { LightingRig, ShadowNodeFactories } from "../lighting_rig.ts";
import type { ThreeModule } from "../three_types.ts";
import type { CsmShadowNodeConstructor } from "../three_types_post.ts";
import { isOpenWorldLevel } from "../level_view.ts";
import { createPcssFilter } from "./pcss_filter.ts";

/** What the control reads. */
export interface ShadowModeControlOptions {
  readonly three: ThreeModule;
  readonly world: World;
  readonly lighting: LightingRig;
  readonly backend: "webgpu" | "webgl2";
  /** `CSMShadowNode`, or null (cascades then fall back to one fitted map). */
  readonly csm: CsmShadowNodeConstructor | null;
  /** The rig that rendered the last Frame. */
  readonly rig: () => CameraRigName;
}

/** The shadow mode control of one backend (see the module doc). */
export class ShadowModeControl {
  readonly #options: ShadowModeControlOptions;
  #pcss: unknown = null;
  readonly #factories: ShadowNodeFactories;

  constructor(options: ShadowModeControlOptions) {
    this.#options = options;
    this.#factories = {
      csm: options.csm,
      pcss: () => this.#pcss ??= createPcssFilter(options.three),
    };
  }

  /** The mode the settings ask for with the current rig class. */
  modeFor(settings: QualitySettings): ShadowMode {
    const { world, rig, backend } = this.#options;
    return shadowMode(settings, shadowRigOf(rig(), isOpenWorldLevel(world)), backend);
  }

  /** Applies the mode for `settings`; true when it changed (lit materials rebuild once). */
  apply(settings: QualitySettings): boolean {
    return this.#options.lighting.setShadowMode(this.modeFor(settings), this.#factories);
  }
}
