/**
 * The eight Bake Recipe graphs by id (M21 §11.1, §11.2): one fixed TSL graph each; seed, params
 * and the feature count are uniforms.
 *
 * @module
 */

import type { BakeRecipeId } from "@toyart/procgen";
import type { BakeRecipeGraph } from "./bake_noise.ts";
import { glazeGraph } from "./glaze.ts";
import { grainGraph } from "./grain.ts";
import { layerLinesGraph } from "./layer_lines.ts";
import { lumpsGraph } from "./lumps.ts";
import { paintedStrokesGraph } from "./painted_strokes.ts";
import { ripplesGraph } from "./ripples.ts";
import { speckleGraph } from "./speckle.ts";
import { stitchingGraph } from "./stitching.ts";

/** Every Bake Recipe's graph builder. */
export const BAKE_RECIPE_GRAPHS: Readonly<Record<BakeRecipeId, BakeRecipeGraph>> =
  /* @__PURE__ */ Object.freeze({
    stitching: stitchingGraph,
    grain: grainGraph,
    ripples: ripplesGraph,
    layerLines: layerLinesGraph,
    glaze: glazeGraph,
    paintedStrokes: paintedStrokesGraph,
    speckle: speckleGraph,
    lumps: lumpsGraph,
  });
