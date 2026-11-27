/**
 * @toyart/procgen: COSMETIC procedural generators that run on the client (often in Web Workers),
 * seeded from critical data.
 *
 * Responsibilities:
 * - Building blocks and meshes: kit pieces, rocks, plants and houses via simple grammars.
 * - Procedural textures and materials.
 * - sfxr-style SFX synth with toy presets (plinks, boings, felt thumps).
 * - Pattern-based generative music sequencer with style rules and adaptive layers.
 * - Seeded RNG helpers; output does not need to be bit-identical across clients.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const procgenInfo: PackageInfo = {
  name: "@toyart/procgen",
  version: "0.0.0",
  dependsOn: ["@toyart/core"],
};
