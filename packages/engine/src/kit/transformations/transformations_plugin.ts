/**
 * Plugin "kitTransformations" (M16 contract §15): World Transformation Events: the transformations Resource and the stage player.
 *
 * Seeded with the feature's Components and events; stream B adds its Resources and Systems
 * (System names `kitTransformations.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { TransformationFinished, TransformationStarted } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitTransformations": World Transformation Events: the transformations Resource and the stage player. */
export function createTransformationsPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitTransformations",
    doc: "World Transformation Events: the transformations Resource and the stage player.",
    events: [TransformationStarted, TransformationFinished],
  });
}
